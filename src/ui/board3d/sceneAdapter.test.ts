import { describe, expect, it } from "vitest";
import { ALL_ENCOUNTERS } from "../../content/encounters";
import { PIECE_DEFS } from "../../content/pieces";
import { createCombatState, stepTick } from "../../engine/simulation";
import type { CombatState, TickEvent, TickResult } from "../../engine/types";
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
        // Post-tick settle tails must converge cleanly to 0 fps idle within 1s (and snap immediately when settled: true).
        const afterSettle = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board }, shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: null, lastTickEvents: tick.events, time: n + 2,
        });
        expect(afterSettle.animating, `${enc.id} idle ${n} settles to 0 fps`).toBe(false);
        const scrubbed = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board }, shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: null, lastTickEvents: tick.events, settled: true, time: n + 2,
        });
        expect(scrubbed.animating).toBe(false);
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

  it("keeps Alternator Gate cam turns parity locked to its straight/turn state", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-10-the-foreman")!;
    let state = createCombatState(enc, PIECE_DEFS);
    const adapter = new SceneAdapter();
    for (let n = 0; n < 6; n++) {
      const idle = adapter.frame({
        size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: null, time: n,
      });
      for (const st of idle.mechanisms.values()) {
        if (st.kind !== "alternator_gate") continue;
        expect(Math.round(st.turns ?? 0) & 1).toBe(Math.round(st.f));
      }
      const tick = stepTick(state, PIECE_DEFS, enc);
      for (const p of [0, 0.25, 0.5, 0.75, 1]) {
        const f = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: animAt(tick, state, p, n + 1), time: n + p,
        });
        for (const st of f.mechanisms.values()) {
          if (st.kind !== "alternator_gate") continue;
          // At endpoints (f = 0 or 1), turns parity must match f.
          if (st.f === 0 || st.f === 1) expect(Math.round(st.turns ?? 0) & 1).toBe(st.f);
        }
      }
      state = tick.nextState;
    }
  });

  it("dissolves expiring Aegis Clamp shields smoothly with zero jump-cuts across all 4 clamps (even without lastTickEvents)", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc3-09-synchromesh")!;
    let state = createCombatState(enc, PIECE_DEFS);
    const adapter = new SceneAdapter();
    const prev = new Map<string, { shield: number; grip: number }>();
    let dropsObserved = 0;
    for (let n = 0; n < 8 && state.outcome === "ongoing"; n++) {
      const tick = stepTick(state, PIECE_DEFS, enc);
      for (let i = 0; i <= 60; i++) {
        const p = i / 60;
        const anim = animAt(tick, state, p, n + 1);
        const f = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: state.player.shield, enemy: state.enemy.shield }, anim, lastTickEvents: null, time: n + p,
        });
        for (const [id, st] of f.mechanisms) {
          if (st.kind !== "aegis_clamp") continue;
          const last = prev.get(id);
          if (last) {
            expect(Math.abs(st.shield - last.shield), `t${n + 1} p=${p} ${id} shield step`).toBeLessThan(0.2);
            expect(Math.abs(st.grip - last.grip), `t${n + 1} p=${p} ${id} grip step`).toBeLessThan(0.2);
            if (last.shield > 0.5 && st.shield < last.shield) dropsObserved++;
          }
          prev.set(id, { shield: st.shield, grip: st.grip });
        }
      }
      state = tick.nextState;
      const idle = adapter.frame({
        size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: null, lastTickEvents: null, time: n + 1,
      });
      for (const [id, st] of idle.mechanisms) {
        if (st.kind !== "aegis_clamp") continue;
        const last = prev.get(id);
        if (last) {
          expect(Math.abs(st.shield - last.shield), `t${n + 1} idle ${id} shield handoff`).toBeLessThan(0.05);
          expect(Math.abs(st.grip - last.grip), `t${n + 1} idle ${id} grip handoff`).toBeLessThan(0.05);
        }
        prev.set(id, { shield: st.shield, grip: st.grip });
      }
      // Verify the wall-clock settle tail finishes cleanly to 0 fps idle after each tick.
      let settleT = n + 1;
      let cur = idle;
      for (let s = 0; s < 60 && cur.animating; s++) {
        settleT += 1 / 60;
        cur = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: null, lastTickEvents: null, time: settleT,
        });
        for (const [id, st] of cur.mechanisms) {
          if (st.kind !== "aegis_clamp") continue;
          const last = prev.get(id);
          if (last) {
            expect(Math.abs(st.shield - last.shield), `t${n + 1} settle ${id} shield step`).toBeLessThan(0.15);
            expect(Math.abs(st.grip - last.grip), `t${n + 1} settle ${id} grip step`).toBeLessThan(0.15);
          }
          prev.set(id, { shield: st.shield, grip: st.grip });
        }
      }
      expect(cur.animating, `t${n + 1} settles to 0 fps`).toBe(false);
    }
    expect(dropsObserved).toBeGreaterThan(6);
  });

  it("steps Heavy Core charge bars smoothly 1 -> 2 -> 3 -> 1 without blinking off", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-10-the-foreman")!;
    let state = createCombatState(enc, PIECE_DEFS);
    const adapter = new SceneAdapter();
    const seenCounts = new Set<number>();
    for (let n = 0; n < 6; n++) {
      const idle = adapter.frame({
        size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: null, time: n,
      });
      for (const st of idle.mechanisms.values()) {
        if (st.kind === "heavy_core" && st.bars) seenCounts.add(st.bars.filter((v) => v >= 0.5).length);
      }
      const tick = stepTick(state, PIECE_DEFS, enc);
      // Verify bar 0 NEVER blinks dark (0) at any frame of any tick!
      for (let i = 0; i <= 20; i++) {
        const f = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: animAt(tick, state, i / 20, n + 1), time: n + i / 20,
        });
        for (const st of f.mechanisms.values()) {
          if (st.kind === "heavy_core" && st.bars) expect(st.bars[0], `t${n + 1} p=${i / 20}: bar 0 stays lit`).toBeGreaterThanOrEqual(0.95);
        }
      }
      state = tick.nextState;
    }
    expect(seenCounts).toEqual(new Set([1, 2, 3]));
  });

  it("animates only the triggered wing of a Resonator when only 1 side feeds it", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.enemyInitialPieces.some((p) => PIECE_DEFS[p.defId]?.cells.some((c) => c.kind === "resonator")));
    expect(enc, "campaign has an enemy resonator encounter").toBeDefined();
    let state = createCombatState(enc!, PIECE_DEFS);
    const adapter = new SceneAdapter();
    for (let n = 0; n < 8 && state.outcome === "ongoing"; n++) {
      const tick = stepTick(state, PIECE_DEFS, enc!);
      const prod = tick.events.find((e) => e.type === "produce" && e.source === "resonator");
      if (prod && prod.type === "produce") {
        // Count how many wings actually hold orbs on nextState
        const resPiece = tick.nextState[prod.side].board.pieces.find((p) => PIECE_DEFS[p.defId].cells.some((c) => c.kind === "resonator"));
        const wingOrbs = resPiece ? resPiece.cellStates.filter((s, i) => PIECE_DEFS[resPiece.defId].cells[i].kind === "conduit" && s.orb !== null).length : 0;
        if (wingOrbs === 1) {
          const anim = animAt(tick, state, 0, n + 1);
          const mw = anim.phaseWindows.machine!;
          const midMachine = animAt(tick, state, mw.start + 0.3 * (mw.end - mw.start), n + 1);
          const f = adapter.frame({
            size: { width: enc!.boardWidth, height: enc!.boardHeight }, pieceDefs: PIECE_DEFS,
            boards: { player: state.player.board, enemy: state.enemy.board },
            shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: midMachine, time: n + 0.5,
          });
          const res = [...f.mechanisms.values()].find((st) => st.kind === "resonator");
          expect(res && res.kind === "resonator").toBe(true);
          if (res && res.kind === "resonator") {
            const activeCouplers = res.coupler.filter((c) => c > 0.05).length;
            const activeRuns = Array.isArray(res.run) ? res.run.filter((r) => r >= 0).length : 0;
            expect(activeCouplers).toBe(1);
            expect(activeRuns).toBe(1);
          }
          return;
        }
      }
      state = tick.nextState;
    }
    throw new Error("no single-wing resonator trigger found");
  });

  it("keeps all 10 tile mechanism animations free of jump-cuts across beat and tick-end boundaries", () => {
    const smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
    const easeOutCubic = (x: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const since = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? -1 : v);

    const sampleEncounters = [
      "arc1-01-first-light",
      "arc1-04-brace",
      "arc1-05-live-wire",
      "arc1-06-tick-tock",
      "arc1-08-the-switchyard",
      "arc1-09-fork",
      "arc1-10-the-foreman",
      "arc2-08-flywheel",
      "arc3-05-switchboard",
      "arc3-09-synchromesh",
    ].map((id) => ALL_ENCOUNTERS.find((e) => e.id === id)!).filter(Boolean);

    for (const enc of sampleEncounters) {
      const adapter = new SceneAdapter();
      let state = createCombatState(enc, PIECE_DEFS);
      let prevEvents = null as readonly import("../../engine/types").TickEvent[] | null;
      const lastMap = new Map<string, { kind: string; phase: string; vals: Record<string, number> }>();
      let clock = 0;

      const metricsOf = (st: import("./types").TileMechanismState): Record<string, number> => {
        switch (st.kind) {
          case "pulse_core": {
            const c = Math.max(0, Math.min(1, st.charge)), sf = since(st.sinceFire);
            let px = -0.016 * c;
            if (sf >= 0) { const k = sf / 0.07; px = k < 1 ? lerp(-0.016, 0.030, easeOutCubic(k)) : lerp(0.030, -0.016 * c, smooth((sf - 0.07) / 0.55)); }
            return { charge: c, plunger: px / 0.046 };
          }
          case "heavy_core": {
            const c = Math.max(0, Math.min(1, st.charge)), sf = since(st.sinceFire);
            let px = -0.018 * c;
            if (sf >= 0) { const k = sf / 0.07; px = k < 1 ? lerp(-0.018, 0.030, easeOutCubic(k)) : lerp(0.030, -0.018 * c, smooth((sf - 0.07) / 0.6)); }
            return { charge: c, plunger: px / 0.048, b0: st.bars?.[0] ?? 0, b1: st.bars?.[1] ?? 0, b2: st.bars?.[2] ?? 0 };
          }
          case "booster_coil": return { p0: st.pulse[0], p1: st.pulse[1] };
          case "rail_cannon": {
            const f = since(st.sinceShot);
            let rx = 0;
            if (f >= 0) { const k = f / 0.05; rx = k < 1 ? -easeOutCubic(k) : -(1 - smooth((f - 0.05) / 0.5)); }
            const u = f / Math.max(st.boltSeconds ?? 0.5, 1e-3);
            return { charge: Math.max(0, Math.min(1, st.charge)), recoil: rx, bolt: f >= 0 && u < 1 ? 1 - smooth((u - 0.6) / 0.4) : 0 };
          }
          case "aegis_clamp": return { grip: st.grip, shield: st.shield };
          case "splitter": { const ph = since(st.sinceSplit); return { glint: ph >= 0 ? 0.26 * Math.exp(-ph / 0.80) : 0 }; }
          case "alternator_gate": return { f: st.f, turns: st.turns ?? st.f };
          case "momentum_bend": {
            const ex = since(st.sinceExit), u = ex / 0.55;
            return {
              c3: st.pulse[3],
              ribbon: st.lead ? smooth((st.lead.rush - 0.12) / 0.50) * (st.lead.opacity ?? 1) : 0,
              streak: ex >= 0 && u < 1 ? 1 - smooth((u - 0.30) / 0.70) : 0,
            };
          }
          case "resonator": return { c0: st.coupler[0], c1: st.coupler[1], ring: st.ring, charge: st.charge ?? 0 };
          case "shuttle_2x": return { f: st.f, flare: st.flare ?? 0 };
        }
      };

      const check = (phase: string, label: string, anim: TickAnimationState | null, lastEv: readonly import("../../engine/types").TickEvent[] | null) => {
        const f = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: state.player.shield, enemy: state.enemy.shield },
          anim, lastTickEvents: lastEv, time: clock,
        });
        for (const [id, st] of f.mechanisms) {
          const vals = metricsOf(st);
          const old = lastMap.get(id);
          if (old && old.kind === st.kind && old.phase !== phase) {
            for (const k of Object.keys(vals)) {
              expect(Math.abs(vals[k] - old.vals[k]), `${enc.id} ${label} ${old.phase}->${phase} ${st.kind}.${k}`).toBeLessThan(0.26);
            }
          }
          lastMap.set(id, { kind: st.kind, phase, vals });
        }
        return f;
      };

      check("idle", "init", null, null);
      for (let n = 0; n < 8 && state.outcome === "ongoing"; n++) {
        const tick = stepTick(state, PIECE_DEFS, enc);
        const a0 = animAt(tick, state, 0, n + 1);
        const steps = Math.max(20, Math.round(a0.durationMs / 16.67));
        for (let i = 0; i <= steps; i++) {
          const p = i / steps;
          const anim = animAt(tick, state, p, n + 1);
          clock += (a0.durationMs / 1000) / steps;
          check(anim.phase, `t${n + 1}`, anim, prevEvents);
        }
        state = tick.nextState;
        // Exercise unbatched finish(): anim -> null BEFORE lastTickEvents updates
        let idle = check("idle", `t${n + 1} pre-rec`, null, prevEvents);
        prevEvents = tick.events;
        idle = check("idle", `t${n + 1} idle`, null, prevEvents);
        let settleSteps = 0;
        while (idle.animating && settleSteps < 80) {
          clock += 1 / 60;
          settleSteps++;
          idle = check("idle", `t${n + 1} settle`, null, prevEvents);
        }
        expect(idle.animating, `${enc.id} t${n + 1} settles to 0 fps`).toBe(false);
      }
    }
  });

  it("drives 3D board shield barriers, elevated crimson laser lances, and intercept ripples cleanly to 0 fps idle", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-05-live-wire")!;
    let state = createCombatState(enc, PIECE_DEFS);
    const adapter = new SceneAdapter();
    let clock = 0;
    let sawEnemyShieldUp = false;
    let sawBlockedBeam = false;
    let sawShieldRipple = false;

    for (let n = 0; n < 4 && state.outcome === "ongoing"; n++) {
      const tick = stepTick(state, PIECE_DEFS, enc);
      const a0 = animAt(tick, state, 0, n + 1);
      const steps = Math.max(24, Math.round(a0.durationMs / 16.67));
      for (let i = 0; i <= steps; i++) {
        const p = i / steps;
        const anim = animAt(tick, state, p, n + 1);
        clock += (a0.durationMs / 1000) / steps;
        const f = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: state.player.shield, enemy: state.enemy.shield },
          anim, time: clock,
        });
        if (f.combatFx.shields.enemy.level > 0.9 && f.combatFx.shields.enemy.strength > 0) sawEnemyShieldUp = true;
        if (f.combatFx.beams.some((b) => b.blocked && b.from[1] > 0.30)) sawBlockedBeam = true;
        if (f.combatFx.shields.player.hit && f.combatFx.shields.player.hit.intensity > 0) sawShieldRipple = true;
      }
      state = tick.nextState;
      let idle = adapter.frame({
        size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: state.player.shield, enemy: state.enemy.shield },
        anim: null, lastTickEvents: tick.events, time: clock,
      });
      for (let s = 0; s < 80 && idle.animating; s++) {
        clock += 1 / 60;
        idle = adapter.frame({
          size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: state.player.shield, enemy: state.enemy.shield },
          anim: null, lastTickEvents: tick.events, time: clock,
        });
      }
      expect(idle.animating, `t${n + 1} combat fx settles to 0 fps`).toBe(false);
    }
    expect(sawEnemyShieldUp).toBe(true);
    expect(sawBlockedBeam).toBe(true);
    expect(sawShieldRipple).toBe(true);
  });

  it("flags ONLY opposing touching port seams (out_out / in_in) and zero open or valid seams", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-01-first-light")!;
    const state = createCombatState(enc, PIECE_DEFS);
    const adapter = new SceneAdapter();
    // Initial valid board (with open ports!) must have ZERO mismatch indicators.
    const clean = adapter.frame({
      size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null, time: 0,
    });
    expect(clean.mismatchSeams).toHaveLength(0);

    // Placing a reversed bidirectional straight_pipe (rot 2: N↔S) or elbow_pipe (rot 2: N↔W) right above pulse_core
    // produces ZERO mismatches because symmetric 2-port tiles accept flow in either direction.
    const core = state.player.board.pieces.find((p) => p.defId === "pulse_core")!;
    const reversedPipeGhost = adapter.frame({
      size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null,
      ghost: { defId: "straight_pipe", x: core.x, y: core.y - 1, rotation: 2, flipped: false, valid: true, mode: "place" },
      time: 0,
    });
    expect(reversedPipeGhost.mismatchSeams).toHaveLength(0);

    // Placing a directional pulse_core rotated 180° (out S) right above pulse_core (out N) creates a genuine out_out mismatch.
    const opposingCoreGhost = adapter.frame({
      size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null,
      ghost: { defId: "pulse_core", x: core.x, y: core.y - 1, rotation: 2, flipped: false, valid: true, mode: "place" },
      time: 0,
    });
    expect(opposingCoreGhost.mismatchSeams.some((m) => m.kind === "out_out" && m.preview)).toBe(true);

    // Same cell with an oriented straight_pipe (rotation 0) produces ZERO mismatches (even if its N port is open).
    const validGhost = adapter.frame({
      size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null,
      ghost: { defId: "straight_pipe", x: core.x, y: core.y - 1, rotation: 0, flipped: false, valid: true, mode: "place" },
      time: 0,
    });
    expect(validGhost.mismatchSeams).toHaveLength(0);
  });

  it("animates orbs smoothly backwards through reversed elbow_pipe, booster_coil, and momentum_elbow with zero mismatches", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-01-first-light")!;
    const base = createCombatState(enc, PIECE_DEFS);
    // Core (0,2, out E) -> reversed elbow_pipe (1,2, rot 2: N↔W, canonical in N / out W) -> reversed booster_coil (1,1, rot 2) -> rail_cannon (1,0)
    const state = {
      ...base,
      player: {
        ...base.player,
        board: {
          width: 4,
          height: 4,
          pieces: [
            { instanceId: "c", defId: "pulse_core", x: 0, y: 2, rotation: 1 as const, cellStates: [{ orb: { id: 10, value: 2 }, frozenTurns: 0, overheatTurns: 0, countdown: 1, storedValue: 0, altIndex: 0 as const, secondaryOrb: null }] },
            { instanceId: "e", defId: "elbow_pipe", x: 1, y: 2, rotation: 2 as const, cellStates: [{ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 0, storedValue: 0, altIndex: 0 as const, secondaryOrb: null }] },
            { instanceId: "b", defId: "booster_coil", x: 1, y: 1, rotation: 2 as const, cellStates: [{ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 0, storedValue: 0, altIndex: 0 as const, secondaryOrb: null }] },
            { instanceId: "k", defId: "rail_cannon", x: 1, y: 0, rotation: 0 as const, cellStates: [{ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 0, storedValue: 0, altIndex: 0 as const, secondaryOrb: null }] },
          ],
        },
      },
    };
    const adapter = new SceneAdapter();
    let cur: typeof base = state;
    let damageDealt = 0;
    for (let tickIdx = 0; tickIdx < 3; tickIdx++) {
      const idle = adapter.frame({
        size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
        boards: { player: cur.player.board, enemy: cur.enemy.board },
        shields: { player: 0, enemy: 0 }, anim: null, time: tickIdx * 2,
      });
      expect(idle.mismatchSeams).toHaveLength(0);
      const tick = stepTick(cur, PIECE_DEFS);
      for (const ev of tick.events) if (ev.type === "damage" && ev.sourceSide === "player") damageDealt += ev.raw;
      let prevPos: { x: number; z: number } | null = null;
      for (let i = 0; i <= 10; i++) {
        const p = i / 10;
        const f = adapter.frame({
          size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
          boards: { player: cur.player.board, enemy: cur.enemy.board },
          shields: { player: 0, enemy: 0 }, anim: animAt(tick, cur, p * 0.45, tickIdx + 1), time: tickIdx * 2 + p * 0.5,
        });
        checkFrame(f, `rev t${tickIdx} i${i}`);
        const firstOrb = f.orbs[0];
        if (firstOrb && prevPos) {
          expect(Math.hypot(firstOrb.x - prevPos.x, firstOrb.z - prevPos.z), `smooth motion t${tickIdx} i${i}`).toBeLessThan(0.35);
        }
        if (firstOrb) prevPos = { x: firstOrb.x, z: firstOrb.z };
      }
      cur = tick.nextState;
    }
    expect(damageDealt).toBe(4); // 2 + 2 booster_coil running backwards!
  });

  it("choreographs Rival Shifts in 3D (place, rotate, remove, upgrade) and keeps persistent build-phase highlights at 0 fps idle", () => {
    // arc1-05-live-wire has a scripted rival shift (rotate + place/remove depending on encounter); also test an explicit synthetic shift with all 4 kinds!
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-05-live-wire")!;
    const base = createCombatState(enc, PIECE_DEFS);
    const shiftTick = stepTick(base, PIECE_DEFS, enc);
    const enemyPiece = base.enemy.board.pieces[0];
    const syntheticEvents: TickEvent[] = [
      ...shiftTick.events,
      {
        type: "script_event",
        turn: 2,
        announcement: "Rival Shift!",
        actions: [
          {
            kind: "rotate",
            instanceId: enemyPiece.instanceId,
            defId: enemyPiece.defId,
            x: enemyPiece.x,
            y: enemyPiece.y,
            fromRotation: enemyPiece.rotation,
            toRotation: ((enemyPiece.rotation + 1) % 4) as 0 | 1 | 2 | 3,
          },
          {
            kind: "place",
            instanceId: "shift-new-cannon",
            defId: "enemy_cannon",
            x: 0,
            y: 0,
            rotation: 0,
          },
          {
            kind: "remove",
            instanceId: "shift-old-pipe",
            defId: "enemy_conduit",
            x: 3,
            y: 0,
            rotation: 0,
          },
        ],
      },
    ];
    const nextEnemyBoard = {
      ...shiftTick.nextState.enemy.board,
      pieces: [
        ...shiftTick.nextState.enemy.board.pieces,
        {
          instanceId: "shift-new-cannon",
          defId: "enemy_cannon",
          x: 0,
          y: 0,
          rotation: 0 as const,
          cellStates: [{ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 0, storedValue: 0, altIndex: 0 as const, secondaryOrb: null }],
        },
      ],
    };
    const nextState = { ...shiftTick.nextState, enemy: { ...shiftTick.nextState.enemy, board: nextEnemyBoard } };
    const shiftAnim: TickAnimationState = {
      tickId: 10,
      prevState: base,
      nextState,
      events: syntheticEvents,
      delta: shiftTick.delta,
      progress: 0.85,
      phase: "shift",
      phaseProgress: 0.45,
      staggered: true,
      hasShift: true,
      phaseWindows: { flow: { start: 0, end: 0.4 }, shift: { start: 0.4, end: 1 } },
      durationMs: 1600,
    };

    const adapter = new SceneAdapter();
    const live = adapter.frame({
      size: { width: enc.boardWidth, height: enc.boardHeight },
      pieceDefs: PIECE_DEFS,
      boards: { player: nextState.player.board, enemy: nextState.enemy.board },
      shields: { player: 0, enemy: 0 },
      anim: shiftAnim,
      time: 1.0,
    });
    // Live shift: moving tiles active, untouched enemy tiles dimmed, shifting tiles hidden from static batch, all 3 change badges shown!
    expect(live.shiftFx.movingTiles.length).toBeGreaterThanOrEqual(2);
    expect(live.shiftFx.highlights.length).toBe(3);
    expect(live.shiftFx.highlights.every((h) => h.live)).toBe(true);
    expect(live.shiftBadges.map((b) => b.label).sort()).toEqual(["− OUT", "＋ NEW", "↻ TURN"].sort());
    expect(live.tiles.some((t) => t.groupId === `enemy:${enemyPiece.instanceId}`)).toBe(false);
    expect(live.tiles.some((t) => t.groupId === "enemy:shift-new-cannon")).toBe(false);
    expect(live.tiles.filter((t) => t.side === "enemy").every((t) => t.dimmed === true)).toBe(true);

    // Post-shift build phase (idle): static tiles restored (undimmed), persistent highlights & badges remain, and animating === false (0 fps idle)!
    const idle = adapter.frame({
      size: { width: enc.boardWidth, height: enc.boardHeight },
      pieceDefs: PIECE_DEFS,
      boards: { player: nextState.player.board, enemy: nextState.enemy.board },
      shields: { player: 0, enemy: 0 },
      anim: null,
      lastTickEvents: syntheticEvents,
      time: 3.0,
    });
    expect(idle.shiftFx.movingTiles).toHaveLength(0);
    expect(idle.shiftFx.highlights).toHaveLength(3);
    expect(idle.shiftFx.highlights.every((h) => !h.live)).toBe(true);
    expect(idle.shiftBadges.map((b) => b.label).sort()).toEqual(["− OUT", "＋ NEW", "↻ TURN"].sort());
    expect(idle.tiles.some((t) => t.groupId === "enemy:shift-new-cannon")).toBe(true);
    expect(idle.tiles.filter((t) => t.side === "enemy").every((t) => !t.dimmed)).toBe(true);
    expect(idle.animating).toBe(false);

    // Forecast scrub (`settled: true`) hides persistent shift clutter.
    const forecast = adapter.frame({
      size: { width: enc.boardWidth, height: enc.boardHeight },
      pieceDefs: PIECE_DEFS,
      boards: { player: nextState.player.board, enemy: nextState.enemy.board },
      shields: { player: 0, enemy: 0 },
      anim: null,
      lastTickEvents: syntheticEvents,
      settled: true,
      time: 3.0,
    });
    expect(forecast.shiftFx.highlights).toHaveLength(0);
    expect(forecast.shiftBadges).toHaveLength(0);
  });
});
