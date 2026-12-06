import { describe, expect, it } from "vitest";
import { ALL_ENCOUNTERS } from "../../content/encounters";
import { PIECE_DEFS } from "../../content/pieces";
import { createCombatState, stepTick } from "../../engine/simulation";
import type { CombatState, TickResult } from "../../engine/types";
import { TICK_PHASE_ORDER } from "../uiTypes";
import type { PhaseWindow, TickAnimationPhase, TickAnimationState } from "../uiTypes";
import { SceneAdapter } from "./sceneAdapter";
import type { SceneFrame } from "./sceneAdapter";

/** A tick's animation at `progress`, every beat it plays getting an equal window. */
function animAt(tick: TickResult, prev: CombatState, progress: number, tickId: number): TickAnimationState {
  const has = (p: TickAnimationPhase): boolean => {
    switch (p) {
      case "flow":
        return true;
      case "shields":
        return tick.events.some((e) => e.type === "shield");
      case "offense_player":
        return tick.events.some((e) => (e.type === "damage" || e.type === "slow_hit" || e.type === "slow_miss") && e.sourceSide === "player");
      case "offense_rival":
        return tick.events.some((e) => (e.type === "damage" || e.type === "slow_hit" || e.type === "slow_miss") && e.sourceSide === "enemy");
      case "machine":
        return tick.events.some((e) => ["produce", "transform", "shuttle_slide", "combine", "accumulate_charge", "accumulate_release", "mana_gain", "portal_warp", "harmonic_resonate"].includes(e.type));
      case "shift":
        return tick.events.some((e) => e.type === "script_event" && e.actions.length > 0);
    }
  };
  const phases = TICK_PHASE_ORDER.filter(has);
  const windows: Partial<Record<TickAnimationPhase, PhaseWindow>> = {};
  phases.forEach((p, i) => (windows[p] = { start: i / phases.length, end: (i + 1) / phases.length }));
  let phase = phases[0], phaseProgress = 0;
  for (const p of phases) if (progress >= windows[p]!.start) { phase = p; phaseProgress = Math.min(1, (progress - windows[p]!.start) / (windows[p]!.end - windows[p]!.start)); }
  return {
    tickId, prevState: prev, nextState: tick.nextState, events: tick.events, delta: tick.delta, progress, phase, phaseProgress,
    staggered: true, hasShift: windows.shift !== undefined, phaseWindows: windows, durationMs: 250 * phases.length,
  };
}

function checkFrame(f: SceneFrame, label: string): void {
  const ids = new Set(f.tiles.map((t) => t.id));
  expect(ids.size, `${label}: unique tile ids`).toBe(f.tiles.length);
  for (const o of f.orbs) {
    for (const v of [o.x, o.y, o.z, o.radiusScale ?? 1, o.opacity ?? 1]) expect(Number.isFinite(v), `${label}: finite orb ${JSON.stringify(o)}`).toBe(true);
    expect(o.y, `${label}: orb above the board`).toBeGreaterThan(0.02);
    expect(o.y, `${label}: orb below the arches`).toBeLessThan(0.4);
    const q = o.quaternion!;
    expect(Math.abs(Math.hypot(q[0], q[1], q[2], q[3]) - 1), `${label}: unit quaternion`).toBeLessThan(1e-6);
  }
  for (const [id, st] of f.mechanisms) {
    expect(ids.has(id), `${label}: mechanism ${id} on a placed tile`).toBe(true);
    for (const v of Object.values(st)) if (typeof v === "number") expect(Number.isFinite(v), `${label}: ${st.kind}`).toBe(true);
  }
}

describe("SceneAdapter", () => {
  it("drives every encounter through a few ticks without a single bad frame", () => {
    let frames = 0, orbsSeen = 0;
    for (const enc of ALL_ENCOUNTERS) {
      const adapter = new SceneAdapter();
      let state = createCombatState(enc, PIECE_DEFS);
      for (let n = 0; n < 6 && state.outcome === "ongoing"; n++) {
        const tick = stepTick(state, PIECE_DEFS, enc);
        for (const p of [0, 0.05, 0.12, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95, 1]) {
          const anim = animAt(tick, state, p, n + 1);
          const f = adapter.frame({
            size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
            boards: { player: state.player.board, enemy: state.enemy.board }, shields: { player: 0, enemy: 0 }, anim, time: n + p,
          });
          checkFrame(f, `${enc.id} t${n} p${p}`);
          frames++;
          orbsSeen += f.orbs.length;
        }
        state = tick.nextState;
        const idle = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board }, shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: null, lastTickEvents: tick.events, time: n + 1,
        });
        checkFrame(idle, `${enc.id} idle ${n}`);
        expect(idle.animating).toBe(false);
      }
    }
    expect(frames).toBeGreaterThan(500);
    expect(orbsSeen).toBeGreaterThan(100);
  });

  it("keeps the placement list identity while the layout does not change", () => {
    const enc = ALL_ENCOUNTERS[0];
    const state = createCombatState(enc, PIECE_DEFS);
    const adapter = new SceneAdapter();
    const input = { size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS, boards: { player: state.player.board, enemy: state.enemy.board }, shields: { player: 0, enemy: 0 }, anim: null, time: 0 };
    const a = adapter.frame(input), b = adapter.frame({ ...input, time: 1 });
    expect(b.tiles).toBe(a.tiles);
    expect(b.tilesKey).toBe(a.tilesKey);
  });

  it("parks resting orbs on their tile's station and moves them continuously through flow", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.levelIndex === 1) ?? ALL_ENCOUNTERS[0];
    let state = createCombatState(enc, PIECE_DEFS);
    const adapter = new SceneAdapter();
    // run until a tick moves an orb
    for (let n = 0; n < 8; n++) {
      const tick = stepTick(state, PIECE_DEFS, enc);
      const move = tick.events.find((e) => e.type === "orb_move");
      if (move && move.type === "orb_move") {
        let last: { x: number; z: number } | null = null, maxJump = 0;
        for (let i = 0; i <= 60; i++) {
          const anim = animAt(tick, state, i / 60, n + 1);
          if (anim.phase !== "flow") break;
          const f = adapter.frame({ size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS, boards: { player: state.player.board, enemy: state.enemy.board }, shields: { player: 0, enemy: 0 }, anim, time: 0 });
          const badge = f.orbBadges.find((b) => b.key === `${move.side}:${move.orbId}`);
          expect(badge, "the moving orb is drawn").toBeDefined();
          if (last && badge) maxJump = Math.max(maxJump, Math.hypot(badge.x - last.x, badge.z - last.z));
          if (badge) last = { x: badge.x, z: badge.z };
        }
        expect(maxJump, "no teleport between frames").toBeLessThan(0.15);
        return;
      }
      state = tick.nextState;
    }
    throw new Error("no orb moved");
  });
});
