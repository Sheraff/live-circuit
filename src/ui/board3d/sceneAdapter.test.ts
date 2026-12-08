import { describe, expect, it } from "vitest";
import { ALL_ENCOUNTERS } from "../../content/encounters";
import { PIECE_DEFS } from "../../content/pieces";
import { createCombatState, stepTick } from "../../engine/simulation";
import type { CombatState, TickEvent, TickResult } from "../../engine/types";
import { TICK_PHASE_ORDER } from "../uiTypes";
import type { PhaseWindow, TickAnimationPhase, TickAnimationState } from "../uiTypes";
import { KIT_SPEC, tileMeta } from "./assetMeta";
import { cellToWorld } from "./boardCoords";
import { SceneAdapter, valueScale } from "./sceneAdapter";
import type { SceneFrame } from "./sceneAdapter";
import { rideZ } from "./trackMath";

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
        return tick.events.some((e) => ["produce", "transform", "shuttle_slide", "combine", "accumulate_charge", "accumulate_release", "mana_gain", "portal_warp", "wrapper_echo", "harmonic_resonate"].includes(e.type));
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
    expect(o.y, `${label}: orb within vertical play envelope`).toBeLessThan(0.95);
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

  it("steps Pulse Core charge bars smoothly 1 -> 2 -> 1 without blinking off", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-01-first-light")!;
    let state = createCombatState(enc, PIECE_DEFS);
    const adapter = new SceneAdapter();
    const seenCounts = new Set<number>();
    for (let n = 0; n < 6 && state.outcome === "ongoing"; n++) {
      const idle = adapter.frame({
        size: { width: enc.boardWidth, height: enc.boardHeight }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: state.player.shield, enemy: state.enemy.shield }, anim: null, time: n,
      });
      for (const st of idle.mechanisms.values()) {
        if (st.kind === "pulse_core" && st.bars) seenCounts.add(st.bars.filter((v) => v >= 0.5).length);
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
          if (st.kind === "pulse_core" && st.bars) expect(st.bars[0], `t${n + 1} p=${i / 20}: bar 0 stays lit`).toBeGreaterThanOrEqual(0.95);
        }
      }
      state = tick.nextState;
    }
    expect(seenCounts).toEqual(new Set([1, 2]));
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
      "arc2-04-head-swap",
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
            return { charge: c, plunger: px / 0.046, b0: st.bars?.[0] ?? 0, b1: st.bars?.[1] ?? 0 };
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
          case "skim_pipe": { const ph = since(st.sinceSkim); return { glint: ph >= 0 ? 0.26 * Math.exp(-ph / 0.80) : 0 }; }
          case "alternator_gate": return { f: st.f, turns: st.turns ?? st.f };
          case "momentum_bend": {
            const ex = since(st.sinceExit), u = ex / 0.55;
            return {
              c3: st.pulse[3],
              ribbon: st.lead ? smooth((st.lead.rush - 0.12) / 0.50) * (st.lead.opacity ?? 1) : 0,
              streak: ex >= 0 && u < 1 ? 1 - smooth((u - 0.30) / 0.70) : 0,
            };
          }
          case "momentum_rail": {
            const ex = since(st.sinceExit), u = ex / 0.55;
            return {
              c2: st.pulse[2],
              ribbon: st.lead ? smooth((st.lead.rush - 0.12) / 0.50) * (st.lead.opacity ?? 1) : 0,
              streak: ex >= 0 && u < 1 ? 1 - smooth((u - 0.30) / 0.70) : 0,
            };
          }
          case "echo_frame": return { charge: st.charge, launch: st.launch, land: st.land, tie: st.tie, merge: st.merge };
          case "resonator": return { c0: st.coupler[0], c1: st.coupler[1], ring: st.ring, charge: st.charge ?? 0 };
          case "shuttle_2x": return { f: st.f, flare: st.flare ?? 0 };
          case "combiner": return { flash: st.flash, warm: st.warm, react: st.react / 2, fill: st.fill };
          case "capacitor": return { t0: st.ticks[0], t1: st.ticks[1], t2: st.ticks[2], charge: st.charge, flare: st.flare, size: st.size, m0: st.motes[0], m1: st.motes[1], m2: st.motes[2] };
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

  it("drives Combiner fusion plasma, borosilicate tube height (axisZ), single-orb warm glow, and 0 fps idle settle", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-01-first-light")!;
    const base = createCombatState(enc, PIECE_DEFS);
    const axisZ = tileMeta("combiner").anchors.axisZ;
    const emptyState = () => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 1, storedValue: 0, altIndex: 0 as const, secondaryOrb: null });

    // Two cores feeding a combiner (S & E -> N) simultaneously at (1,1):
    // Core A at (1,2, rot 0 -> out N) feeds combiner's S input; Core B at (2,1, rot 3 -> out W) feeds combiner's E input.
    const state: CombatState = {
      ...base,
      player: {
        ...base.player,
        board: {
          width: 4,
          height: 4,
          pieces: [
            { instanceId: "c1", defId: "pulse_core", x: 1, y: 2, rotation: 0 as const, cellStates: [{ ...emptyState(), orb: { id: 101, value: 2 }, countdown: 2 }] },
            { instanceId: "c2", defId: "pulse_core", x: 2, y: 1, rotation: 3 as const, cellStates: [{ ...emptyState(), orb: { id: 102, value: 3 }, countdown: 2 }] },
            { instanceId: "cmb", defId: "combiner", x: 1, y: 1, rotation: 0 as const, cellStates: [emptyState()] },
          ],
        },
      },
      enemy: { ...base.enemy, board: { width: 4, height: 4, pieces: [] } },
    };

    const tick = stepTick(state, PIECE_DEFS);
    expect(tick.events.some((e) => e.type === "combine" && e.side === "player" && e.outputValue === 5)).toBe(true);

    const adapter = new SceneAdapter();
    let clock = 0;
    let peakReact = 0, peakFill = 0, peakFlash = 0;
    const steps = 40;
    const a0 = animAt(tick, state, 0, 1);
    for (let i = 0; i <= steps; i++) {
      const p = i / steps;
      const anim = animAt(tick, state, p, 1);
      clock += (a0.durationMs / 1000) / steps;
      const f = adapter.frame({
        size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: 0, enemy: 0 }, anim, time: clock,
      });
      checkFrame(f, `comb p=${p}`);
      const st = f.mechanisms.get("player:cmb:0");
      expect(st?.kind).toBe("combiner");
      if (st?.kind === "combiner") {
        peakReact = Math.max(peakReact, st.react);
        peakFill = Math.max(peakFill, st.fill);
        peakFlash = Math.max(peakFlash, st.flash);
      }
    }
    expect(peakReact).toBeGreaterThan(1.0);
    expect(peakFill).toBeGreaterThan(0.8);
    expect(peakFlash).toBeGreaterThan(0.4);

    // Post-tick idle: orb rests at axisZ inside the borosilicate glass tube; tail settles cleanly to 0 fps idle!
    const nextState = tick.nextState;
    let idle = adapter.frame({
      size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
      boards: { player: nextState.player.board, enemy: nextState.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
    });
    expect(idle.animating).toBe(true); // active condensation/cool-down tail
    for (let s = 0; s < 60 && idle.animating; s++) {
      clock += 1 / 60;
      idle = adapter.frame({
        size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
        boards: { player: nextState.player.board, enemy: nextState.enemy.board },
        shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
      });
    }
    expect(idle.animating).toBe(false);
    // The resting merged orb sits centered inside the glass tube at axisZ and gives gentle warm glass glow
    const mergedBadge = idle.orbBadges.find((b) => b.value === 5);
    expect(mergedBadge).toBeDefined();
    expect(mergedBadge!.y).toBeCloseTo(axisZ, 4);
    const settledCmb = idle.mechanisms.get("player:cmb:0");
    expect(settledCmb?.kind).toBe("combiner");
    if (settledCmb?.kind === "combiner") {
      expect(settledCmb.react).toBe(0);
      expect(settledCmb.flash).toBe(0);
      expect(settledCmb.fill).toBe(0);
      expect(settledCmb.warm).toBeGreaterThan(0.1);
      expect(settledCmb.warm).toBeLessThanOrEqual(0.4);
    }
  });

  it("drives Capacitor 3-tick charge -> release lifecycle, dome charge badge, blocked-release state, and 0 fps idle with storedValue > 0", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-01-first-light")!;
    const base = createCombatState(enc, PIECE_DEFS);
    const domeZ = tileMeta("capacitor").anchors.dome[2];
    const emptyState = () => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 3, storedValue: 0, altIndex: 0 as const, secondaryOrb: null });

    // Pulse Core at (1,2, out N) -> Capacitor at (1,1, in S & W -> out N) -> Straight Pipe at (1,0)
    // Start core with an orb on tick 0 so tick 1 immediately feeds the capacitor!
    let state: CombatState = {
      ...base,
      player: {
        ...base.player,
        board: {
          width: 4,
          height: 4,
          pieces: [
            { instanceId: "c1", defId: "pulse_core", x: 1, y: 2, rotation: 0 as const, cellStates: [{ ...emptyState(), orb: { id: 201, value: 2 }, countdown: 2 }] },
            { instanceId: "cap", defId: "capacitor", x: 1, y: 1, rotation: 0 as const, cellStates: [emptyState()] },
            { instanceId: "p1", defId: "straight_pipe", x: 1, y: 0, rotation: 0 as const, cellStates: [{ ...emptyState(), countdown: 0 }] },
          ],
        },
      },
      enemy: { ...base.enemy, board: { width: 4, height: 4, pieces: [] } },
    };

    const adapter = new SceneAdapter();
    let clock = 0;

    // Initial empty idle state: 0 ticks lit, no dome badge, 0 fps idle.
    const f0 = adapter.frame({
      size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null, time: clock,
    });
    expect(f0.animating).toBe(false);
    expect(f0.orbBadges.find((b) => b.key === "player:cap:1,1")).toBeUndefined();
    const cap0 = f0.mechanisms.get("player:cap:0");
    expect(cap0?.kind).toBe("capacitor");
    if (cap0?.kind === "capacitor") {
      expect(cap0.ticks).toEqual([0, 0, 0]);
      expect(cap0.motes).toEqual([0, 0, 0]);
      expect(cap0.size).toBe(0);
      expect(cap0.charge).toBe(0);
    }

    const runTickAndSettle = (tickId: number) => {
      const tick = stepTick(state, PIECE_DEFS);
      const a0 = animAt(tick, state, 0, tickId);
      const steps = 36;
      let peakFlare = 0;
      let maxTick2 = 0;
      for (let i = 0; i <= steps; i++) {
        const p = i / steps;
        const anim = animAt(tick, state, p, tickId);
        clock += (a0.durationMs / 1000) / steps;
        const f = adapter.frame({
          size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: 0, enemy: 0 }, anim, time: clock,
        });
        checkFrame(f, `cap t${tickId} p=${p}`);
        const st = f.mechanisms.get("player:cap:0");
        if (st?.kind === "capacitor") {
          peakFlare = Math.max(peakFlare, st.flare);
          maxTick2 = Math.max(maxTick2, st.ticks[2]);
        }
      }
      state = tick.nextState;
      let idle = adapter.frame({
        size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
      });
      for (let s = 0; s < 60 && idle.animating; s++) {
        clock += 1 / 60;
        idle = adapter.frame({
          size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
        });
      }
      expect(idle.animating, `t${tickId} settles to 0 fps`).toBe(false);
      return { tick, idle, peakFlare, maxTick2 };
    };

    // Tick 1: first orb enters -> 1 tick lit, size 0.56, banked dome badge = 2, idle freezes angle at 0 fps!
    const r1 = runTickAndSettle(1);
    expect(r1.tick.events.some((e) => e.type === "accumulate_charge")).toBe(true);
    const cap1 = r1.idle.mechanisms.get("player:cap:0");
    expect(cap1?.kind).toBe("capacitor");
    if (cap1?.kind === "capacitor") {
      expect(cap1.ticks).toEqual([1, 0, 0]);
      expect(cap1.motes).toEqual([1, 0, 0]);
      expect(cap1.size).toBeCloseTo(0.56, 4);
      expect(cap1.charge).toBeCloseTo(1 / 3, 4);
      expect(cap1.flare).toBe(0);
      // Verify 0 fps idle holds angle frozen even as wall-clock advances while storedValue > 0!
      const idleLater = adapter.frame({
        size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: 0, enemy: 0 }, anim: null, time: clock + 0.5,
      });
      expect(idleLater.animating).toBe(false);
      const capLater = idleLater.mechanisms.get("player:cap:0");
      if (capLater?.kind === "capacitor") expect(capLater.angle).toBe(cap1.angle);
    }
    const domeBadge1 = r1.idle.orbBadges.find((b) => b.key === "player:cap:1,1");
    expect(domeBadge1).toBeDefined();
    expect(domeBadge1!.value).toBe(2);
    expect(domeBadge1!.y).toBeCloseTo(domeZ, 4);

    // Tick 2: fuse counts down with 0 new orbs -> leg ticks advance to 2, while globe motes/size STAY at tier 1!
    const r2 = runTickAndSettle(2);
    const cap2 = r2.idle.mechanisms.get("player:cap:0");
    expect(cap2?.kind).toBe("capacitor");
    if (cap2?.kind === "capacitor") {
      expect(cap2.ticks).toEqual([1, 1, 0]);
      expect(cap2.motes).toEqual([1, 0, 0]);
      expect(cap2.size).toBeCloseTo(0.56, 4);
      expect(cap2.charge).toBeCloseTo(1 / 3, 4);
    }
    expect(r2.idle.orbBadges.find((b) => b.key === "player:cap:1,1")?.value).toBe(2);

    // Tick 3: release tick! accumulate_release fires (core also delivers a 2nd orb) -> all 3 ticks flash, dome flares, motes collapse -> 0 ticks idle!
    const r3 = runTickAndSettle(3);
    expect(r3.tick.events.some((e) => e.type === "accumulate_release")).toBe(true);
    expect(r3.peakFlare).toBeGreaterThan(0.4);
    expect(r3.maxTick2).toBeGreaterThan(0.8);
    const cap3 = r3.idle.mechanisms.get("player:cap:0");
    expect(cap3?.kind).toBe("capacitor");
    if (cap3?.kind === "capacitor") {
      expect(cap3.ticks).toEqual([0, 0, 0]);
      expect(cap3.motes).toEqual([0, 0, 0]);
      expect(cap3.size).toBe(0);
      expect(cap3.flare).toBe(0);
    }
    // Released orb has its own orb badge; no duplicate dome badge on top of it!
    expect(r3.idle.orbBadges.find((b) => b.key === "player:cap:1,1")).toBeUndefined();
    expect(r3.idle.orbBadges.some((b) => b.value >= 2)).toBe(true);

    // Blocked release state (storedValue > 0 && st.orb !== null): shows all 3 ticks ready while motes reflect storedCount (fallback 1 if omitted), 0 fps idle, no duplicate dome badge.
    const blockedBoard = {
      width: 4,
      height: 4,
      pieces: [
        {
          instanceId: "cap",
          defId: "capacitor",
          x: 1,
          y: 1,
          rotation: 0 as const,
          cellStates: [{ ...emptyState(), orb: { id: 999, value: 4 }, storedValue: 6, storedCount: 2, countdown: 1 }],
        },
      ],
    };
    const blockedFrame = adapter.frame({
      size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
      boards: { player: blockedBoard, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null, settled: true, time: clock + 2,
    });
    expect(blockedFrame.animating).toBe(false);
    const capBlocked = blockedFrame.mechanisms.get("player:cap:0");
    expect(capBlocked?.kind).toBe("capacitor");
    if (capBlocked?.kind === "capacitor") {
      expect(capBlocked.ticks).toEqual([1, 1, 1]);
      expect(capBlocked.motes).toEqual([1, 1, 0]);
      expect(capBlocked.size).toBeCloseTo(0.80, 4);
    }
    expect(blockedFrame.orbBadges.find((b) => b.key === "player:cap:1,1")).toBeUndefined();
  });

  it("decouples Capacitor leg ticks (turn fuse) from dome motes/vortex (ingested orb count) across 1-orb, 2-orb, and simultaneous arrivals", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-01-first-light")!;
    const base = createCombatState(enc, PIECE_DEFS);
    const emptyState = () => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 3, storedValue: 0, altIndex: 0 as const, secondaryOrb: null });

    const runScenario = (pieces: CombatState["player"]["board"]["pieces"]) => {
      let state: CombatState = {
        ...base,
        player: { ...base.player, board: { width: 4, height: 4, pieces } },
        enemy: { ...base.enemy, board: { width: 4, height: 4, pieces: [] } },
      };
      const adapter = new SceneAdapter();
      let clock = 0;

      const step = (tickId: number) => {
        const tick = stepTick(state, PIECE_DEFS);
        const a0 = animAt(tick, state, 0, tickId);
        const steps = 36;
        const maxMotes = [0, 0, 0];
        const maxTicks = [0, 0, 0];
        let peakFlare = 0;
        let maxSize = 0;
        const record = (f: ReturnType<SceneAdapter["frame"]>) => {
          const st = f.mechanisms.get("player:cap:0");
          if (st?.kind === "capacitor") {
            for (let j = 0; j < 3; j++) {
              maxMotes[j] = Math.max(maxMotes[j], st.motes[j]);
              maxTicks[j] = Math.max(maxTicks[j], st.ticks[j]);
            }
            peakFlare = Math.max(peakFlare, st.flare);
            maxSize = Math.max(maxSize, st.size);
          }
        };
        for (let i = 0; i <= steps; i++) {
          const p = i / steps;
          const anim = animAt(tick, state, p, tickId);
          clock += (a0.durationMs / 1000) / steps;
          const f = adapter.frame({
            size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
            boards: { player: state.player.board, enemy: state.enemy.board },
            shields: { player: 0, enemy: 0 }, anim, time: clock,
          });
          checkFrame(f, `cap-decouple t${tickId} p=${p}`);
          record(f);
        }
        state = tick.nextState;
        let idle = adapter.frame({
          size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
        });
        record(idle);
        for (let s = 0; s < 60 && idle.animating; s++) {
          clock += 1 / 60;
          idle = adapter.frame({
            size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
            boards: { player: state.player.board, enemy: state.enemy.board },
            shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
          });
          record(idle);
        }
        expect(idle.animating, `t${tickId} settles to 0 fps`).toBe(false);
        const cap = idle.mechanisms.get("player:cap:0");
        if (!cap || cap.kind !== "capacitor") throw new Error("Expected capacitor mechanism state");
        return { tick, idle, cap, maxMotes, maxTicks, peakFlare, maxSize, state };
      };
      return { step };
    };

    // Scenario A: 1 orb on Turn 1, 0 orbs on Turn 2, 0 orbs on Turn 3 release.
    {
      const sc = runScenario([
        { instanceId: "feed", defId: "straight_pipe", x: 1, y: 2, rotation: 0 as const, cellStates: [{ ...emptyState(), countdown: 0, orb: { id: 301, value: 3 } }] },
        { instanceId: "cap", defId: "capacitor", x: 1, y: 1, rotation: 0 as const, cellStates: [emptyState()] },
        { instanceId: "out", defId: "straight_pipe", x: 1, y: 0, rotation: 0 as const, cellStates: [{ ...emptyState(), countdown: 0 }] },
      ]);

      // Turn 1: 1 orb ingested -> leg ticks = 1, dome motes = tier 1 ([1, 0, 0], size 0.56).
      const t1 = sc.step(1);
      expect(t1.state.player.board.pieces.find((p) => p.instanceId === "cap")!.cellStates[0].storedCount).toBe(1);
      expect(t1.cap.ticks).toEqual([1, 0, 0]);
      expect(t1.cap.motes).toEqual([1, 0, 0]);
      expect(t1.cap.size).toBeCloseTo(0.56, 4);
      expect(t1.maxMotes[1]).toBe(0);
      expect(t1.maxMotes[2]).toBe(0);

      // Turn 2: 0 orbs ingested -> leg ticks advance to 2 ([1, 1, 0]), dome motes STAY at tier 1 ([1, 0, 0], size 0.56, zero false swell!).
      const t2 = sc.step(2);
      expect(t2.tick.events.some((e) => e.type === "accumulate_charge")).toBe(false);
      expect(t2.cap.ticks).toEqual([1, 1, 0]);
      expect(t2.cap.motes).toEqual([1, 0, 0]);
      expect(t2.cap.size).toBeCloseTo(0.56, 4);
      expect(t2.maxSize).toBeCloseTo(0.56, 4);
      expect(t2.maxMotes[1]).toBe(0);
      expect(t2.maxMotes[2]).toBe(0);

      // Turn 3: release with 0 new orbs -> leg ticks flash all 3, dome flares & collapses from tier 1 (tier 2 and tier 3 motes NEVER appear!).
      const t3 = sc.step(3);
      expect(t3.tick.events.some((e) => e.type === "accumulate_release")).toBe(true);
      expect(t3.state.player.board.pieces.find((p) => p.instanceId === "cap")!.cellStates[0].storedCount).toBeUndefined();
      expect(t3.maxTicks[2]).toBeGreaterThan(0.8);
      expect(t3.peakFlare).toBeGreaterThan(0.4);
      expect(t3.maxMotes[0]).toBeGreaterThan(0.9);
      expect(t3.maxMotes[1]).toBe(0);
      expect(t3.maxMotes[2]).toBe(0);
      expect(t3.cap.ticks).toEqual([0, 0, 0]);
      expect(t3.cap.motes).toEqual([0, 0, 0]);
      expect(t3.cap.size).toBe(0);
    }

    // Scenario B: 1 orb on Turn 1, 1 orb on Turn 2, 0 orbs on Turn 3 release.
    {
      const sc = runScenario([
        { instanceId: "feed2", defId: "straight_pipe", x: 1, y: 3, rotation: 0 as const, cellStates: [{ ...emptyState(), countdown: 0, orb: { id: 402, value: 2 } }] },
        { instanceId: "feed1", defId: "straight_pipe", x: 1, y: 2, rotation: 0 as const, cellStates: [{ ...emptyState(), countdown: 0, orb: { id: 401, value: 2 } }] },
        { instanceId: "cap", defId: "capacitor", x: 1, y: 1, rotation: 0 as const, cellStates: [emptyState()] },
        { instanceId: "out", defId: "straight_pipe", x: 1, y: 0, rotation: 0 as const, cellStates: [{ ...emptyState(), countdown: 0 }] },
      ]);

      // Turn 1: 1st orb ingested -> ticks 1, motes tier 1.
      const t1 = sc.step(1);
      expect(t1.cap.ticks).toEqual([1, 0, 0]);
      expect(t1.cap.motes).toEqual([1, 0, 0]);
      expect(t1.cap.size).toBeCloseTo(0.56, 4);

      // Turn 2: 2nd orb ingested -> ticks 2, motes tier 2.
      const t2 = sc.step(2);
      expect(t2.state.player.board.pieces.find((p) => p.instanceId === "cap")!.cellStates[0].storedCount).toBe(2);
      expect(t2.cap.ticks).toEqual([1, 1, 0]);
      expect(t2.cap.motes).toEqual([1, 1, 0]);
      expect(t2.cap.size).toBeCloseTo(0.80, 4);
      expect(t2.maxMotes[2]).toBe(0);

      // Turn 3: release with 0 new orbs -> ticks flash all 3, dome collapses from tier 2 (tier 3 motes NEVER appear!).
      const t3 = sc.step(3);
      expect(t3.tick.events.some((e) => e.type === "accumulate_release")).toBe(true);
      expect(t3.maxTicks[2]).toBeGreaterThan(0.8);
      expect(t3.peakFlare).toBeGreaterThan(0.4);
      expect(t3.maxMotes[0]).toBeGreaterThan(0.9);
      expect(t3.maxMotes[1]).toBeGreaterThan(0.9);
      expect(t3.maxMotes[2]).toBe(0);
      expect(t3.cap.ticks).toEqual([0, 0, 0]);
      expect(t3.cap.motes).toEqual([0, 0, 0]);
      expect(t3.cap.size).toBe(0);
    }

    // Scenario C: Simultaneous 2-orb arrival from S and W on Turn 1 -> leg ticks = 1, dome jumps directly to tier 2 ([1, 1, 0], size 0.80).
    {
      const sc = runScenario([
        { instanceId: "feedS", defId: "straight_pipe", x: 1, y: 2, rotation: 0 as const, cellStates: [{ ...emptyState(), countdown: 0, orb: { id: 501, value: 2 } }] },
        { instanceId: "feedW", defId: "straight_pipe", x: 0, y: 1, rotation: 1 as const, cellStates: [{ ...emptyState(), countdown: 0, orb: { id: 502, value: 3 } }] },
        { instanceId: "cap", defId: "capacitor", x: 1, y: 1, rotation: 0 as const, cellStates: [emptyState()] },
        { instanceId: "out", defId: "straight_pipe", x: 1, y: 0, rotation: 0 as const, cellStates: [{ ...emptyState(), countdown: 0 }] },
      ]);

      const t1 = sc.step(1);
      const capCell = t1.state.player.board.pieces.find((p) => p.instanceId === "cap")!.cellStates[0];
      expect(capCell.storedValue).toBe(5);
      expect(capCell.storedCount).toBe(2);
      expect(t1.cap.ticks).toEqual([1, 0, 0]);
      expect(t1.cap.motes).toEqual([1, 1, 0]);
      expect(t1.cap.size).toBeCloseTo(0.80, 4);
      expect(t1.cap.charge).toBeCloseTo(2 / 3, 4);
      expect(t1.maxTicks[1]).toBe(0);
      expect(t1.maxMotes[2]).toBe(0);
    }
  });

  it("drives Momentum Rail 3-coil pulse, reversible lead ribbon, exit streak, and 0 fps idle settle", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-01-first-light")!;
    const base = createCombatState(enc, PIECE_DEFS);
    const emptyState = () => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 1, storedValue: 0, altIndex: 0 as const, secondaryOrb: null });

    // Forward rail at (1,2) (rot 0: S -> N) + reversed rail at (1,1) (rot 2: canonical N -> S, traversed S -> N!) -> straight_pipe at (1,0)
    let state: CombatState = {
      ...base,
      player: {
        ...base.player,
        board: {
          width: 4,
          height: 4,
          pieces: [
            { instanceId: "feed", defId: "straight_pipe", x: 1, y: 3, rotation: 0 as const, cellStates: [{ ...emptyState(), orb: { id: 601, value: 2 } }] },
            { instanceId: "m_fwd", defId: "momentum_straight", x: 1, y: 2, rotation: 0 as const, cellStates: [emptyState()] },
            { instanceId: "m_rev", defId: "momentum_straight", x: 1, y: 1, rotation: 2 as const, cellStates: [emptyState()] },
            { instanceId: "out", defId: "straight_pipe", x: 1, y: 0, rotation: 0 as const, cellStates: [emptyState()] },
          ],
        },
      },
      enemy: { ...base.enemy, board: { width: 4, height: 4, pieces: [] } },
    };

    const adapter = new SceneAdapter();
    let clock = 0;
    const fwdMaxPulse = [0, 0, 0];
    const revMaxPulse = [0, 0, 0];
    let fwdSawLead = false, fwdSawExit = false;
    let revSawLeadReversed = false, revSawExitReversed = false;

    for (let tickId = 1; tickId <= 3; tickId++) {
      const tick = stepTick(state, PIECE_DEFS);
      const a0 = animAt(tick, state, 0, tickId);
      const steps = 36;
      for (let i = 0; i <= steps; i++) {
        const p = i / steps;
        const anim = animAt(tick, state, p, tickId);
        clock += (a0.durationMs / 1000) / steps;
        const f = adapter.frame({
          size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: 0, enemy: 0 }, anim, time: clock,
        });
        checkFrame(f, `mom_rail t${tickId} p=${p}`);
        const fwd = f.mechanisms.get("player:m_fwd:0");
        const rev = f.mechanisms.get("player:m_rev:0");
        expect(fwd?.kind).toBe("momentum_rail");
        expect(rev?.kind).toBe("momentum_rail");
        if (fwd?.kind === "momentum_rail") {
          expect(fwd.pulse).toHaveLength(3);
          for (let c = 0; c < 3; c++) fwdMaxPulse[c] = Math.max(fwdMaxPulse[c], fwd.pulse[c]);
          if (fwd.lead && !fwd.reverse) fwdSawLead = true;
          if (fwd.sinceExit !== undefined && !fwd.reverse) fwdSawExit = true;
        }
        if (rev?.kind === "momentum_rail") {
          expect(rev.pulse).toHaveLength(3);
          for (let c = 0; c < 3; c++) revMaxPulse[c] = Math.max(revMaxPulse[c], rev.pulse[c]);
          if (rev.lead && rev.reverse) revSawLeadReversed = true;
          if (rev.sinceExit !== undefined && rev.reverse) revSawExitReversed = true;
        }
      }
      state = tick.nextState;
      let idle = adapter.frame({
        size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
      });
      for (let s = 0; s < 80 && idle.animating; s++) {
        clock += 1 / 60;
        idle = adapter.frame({
          size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
          boards: { player: state.player.board, enemy: state.enemy.board },
          shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
        });
      }
      expect(idle.animating, `mom_rail t${tickId} settles to 0 fps`).toBe(false);
    }

    for (let c = 0; c < 3; c++) {
      expect(fwdMaxPulse[c], `fwd coil ${c}`).toBeGreaterThan(0.5);
      expect(revMaxPulse[c], `rev coil ${c}`).toBeGreaterThan(0.5);
    }
    expect(fwdSawLead).toBe(true);
    expect(fwdSawExit).toBe(true);
    expect(revSawLeadReversed).toBe(true);
    expect(revSawExitReversed).toBe(true);
  });

  it("drives Echo Frame parabolic wrapper_echo flight over the open socket with zero jump-cuts and 0 fps idle settle", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-01-first-light")!;
    const base = createCombatState(enc, PIECE_DEFS);
    const emptyState = () => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 1, storedValue: 0, altIndex: 0 as const, secondaryOrb: null });
    const apex = tileMeta("echo_frame").anchors.flight.apex;

    // echo_frame at (1,3) rot 0: wrapper_in (1,3), open socket (1,2) holding booster_coil, wrapper_out (1,1)
    // Start orb on booster_coil at (1,2) so tick 1 immediately enters wrapper_out (1,1) and echoes back to wrapper_in (1,3)!
    const state: CombatState = {
      ...base,
      player: {
        ...base.player,
        board: {
          width: 4,
          height: 4,
          pieces: [
            { instanceId: "ef", defId: "echo_frame", x: 1, y: 3, rotation: 0 as const, cellStates: [emptyState(), emptyState()] },
            { instanceId: "sock", defId: "booster_coil", x: 1, y: 2, rotation: 0 as const, cellStates: [{ ...emptyState(), orb: { id: 701, value: 4 } }] },
            { instanceId: "can", defId: "rail_cannon", x: 1, y: 0, rotation: 0 as const, cellStates: [emptyState()] },
          ],
        },
      },
      enemy: { ...base.enemy, board: { width: 4, height: 4, pieces: [] } },
    };

    const tick = stepTick(state, PIECE_DEFS);
    const echoEv = tick.events.find((e) => e.type === "wrapper_echo" && e.side === "player");
    expect(echoEv).toBeDefined();

    const adapter = new SceneAdapter();
    let clock = 0;
    const a0 = animAt(tick, state, 0, 1);
    const mw = a0.phaseWindows.machine!;
    expect(mw).toBeDefined();

    const socketWorld = cellToWorld({ width: 4, height: 4 }, "player", 1, 2);
    const expectedApexY = rideZ(KIT_SPEC, KIT_SPEC.marbleR * valueScale(4)) + apex;

    let peakOrbY = 0, peakBadgeY = 0;
    let apexXZErr = Infinity;
    let peakCharge = 0, peakLaunch = 0, peakTie = 0, peakNear = 0, peakLand = 0, maxU = -1;
    let prevMetrics: { phase: string; vals: Record<string, number> } | null = null;

    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const p = i / steps;
      const anim = animAt(tick, state, p, 1);
      clock += (a0.durationMs / 1000) / steps;
      const f = adapter.frame({
        size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: 0, enemy: 0 }, anim, time: clock,
      });
      checkFrame(f, `echo p=${p}`);

      // Exactly 1 orb (never duplicated or missing during flight or landing!)
      expect(f.orbs.length, `echo orb count p=${p}`).toBe(1);
      const orb = f.orbs[0];
      const badge = f.orbBadges.find((b) => b.key === "player:701");
      expect(badge, `echo badge present p=${p}`).toBeDefined();
      if (orb.y > peakOrbY) {
        peakOrbY = orb.y;
        apexXZErr = Math.hypot(orb.x - socketWorld.x, orb.z - socketWorld.z);
      }
      if (badge) {
        expect(badge.y, `badge rides at exact orb parabolic height p=${p}`).toBeCloseTo(orb.y, 5);
        peakBadgeY = Math.max(peakBadgeY, badge.y);
      }

      const ef = f.mechanisms.get("player:ef:0");
      expect(ef?.kind).toBe("echo_frame");
      if (ef?.kind === "echo_frame") {
        peakCharge = Math.max(peakCharge, ef.charge);
        peakLaunch = Math.max(peakLaunch, ef.launch);
        peakTie = Math.max(peakTie, ef.tie);
        peakNear = Math.max(peakNear, ef.near);
        peakLand = Math.max(peakLand, ef.land);
        maxU = Math.max(maxU, ef.u);
        expect(ef.merge).toBe(0);

        const vals = { charge: ef.charge, launch: ef.launch, land: ef.land, tie: ef.tie, merge: ef.merge };
        if (prevMetrics && prevMetrics.phase !== anim.phase) {
          for (const k of Object.keys(vals) as (keyof typeof vals)[]) {
            expect(Math.abs(vals[k] - prevMetrics.vals[k]), `echo boundary ${prevMetrics.phase}->${anim.phase} ${k}`).toBeLessThan(0.15);
          }
        }
        prevMetrics = { phase: anim.phase, vals };
      }
    }

    // Reaches parabolic apex height directly over the open middle socket cell
    expect(peakOrbY).toBeCloseTo(expectedApexY, 2);
    expect(peakBadgeY).toBeCloseTo(expectedApexY, 2);
    expect(apexXZErr).toBeLessThan(0.1);
    expect(peakCharge).toBeGreaterThan(0.7);
    expect(peakLaunch).toBeGreaterThan(0.6);
    expect(peakTie).toBeGreaterThan(0.95);
    expect(peakNear).toBeGreaterThan(0.8);
    expect(peakLand).toBeGreaterThan(0.5);
    expect(maxU).toBeGreaterThan(1.0);

    // Post-tick idle handoff has zero jump-cut and settles cleanly to 0 fps idle
    const nextState = tick.nextState;
    let idle = adapter.frame({
      size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
      boards: { player: nextState.player.board, enemy: nextState.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
    });
    const efHandoff = idle.mechanisms.get("player:ef:0");
    if (efHandoff?.kind === "echo_frame" && prevMetrics) {
      expect(Math.abs(efHandoff.land - prevMetrics.vals.land)).toBeLessThan(0.05);
      expect(Math.abs(efHandoff.tie - prevMetrics.vals.tie)).toBeLessThan(0.05);
    }
    expect(idle.animating).toBe(true);
    for (let s = 0; s < 60 && idle.animating; s++) {
      clock += 1 / 60;
      idle = adapter.frame({
        size: { width: 4, height: 4 }, pieceDefs: PIECE_DEFS,
        boards: { player: nextState.player.board, enemy: nextState.enemy.board },
        shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
      });
    }
    expect(idle.animating).toBe(false);
    const settledEf = idle.mechanisms.get("player:ef:0");
    expect(settledEf?.kind).toBe("echo_frame");
    if (settledEf?.kind === "echo_frame") {
      expect(settledEf.u).toBe(-1);
      expect(settledEf.land).toBe(0);
      expect(settledEf.tie).toBe(0);
      expect(settledEf.launch).toBe(0);
      expect(settledEf.charge).toBe(0);
      expect(settledEf.merge).toBe(0);
    }
  });

  it("handles wrapper_echo + combine merge at wrapper_in: fresh orb stays visible during flow and flight, merges cleanly on landing with merge > 0", () => {
    const enc = ALL_ENCOUNTERS.find((e) => e.id === "arc1-01-first-light")!;
    const base = createCombatState(enc, PIECE_DEFS);
    const emptyState = () => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 1, storedValue: 0, altIndex: 0 as const, secondaryOrb: null });

    // Pipe at (1,4) holds fresh orb (val 2, id 802) entering wrapper_in (1,3);
    // Socket booster_coil at (1,2) holds echoing orb (val 4, id 801) entering wrapper_out (1,1) and echoing to wrapper_in (1,3)!
    // Both arrive on tick 1 -> wrapper_echo (val 4) + combine (2 + 4 = 6) at (1,3)!
    const state: CombatState = {
      ...base,
      player: {
        ...base.player,
        board: {
          width: 4,
          height: 5,
          pieces: [
            { instanceId: "feed", defId: "straight_pipe", x: 1, y: 4, rotation: 0 as const, cellStates: [{ ...emptyState(), orb: { id: 802, value: 2 } }] },
            { instanceId: "ef", defId: "echo_frame", x: 1, y: 3, rotation: 0 as const, cellStates: [emptyState(), emptyState()] },
            { instanceId: "sock", defId: "booster_coil", x: 1, y: 2, rotation: 0 as const, cellStates: [{ ...emptyState(), orb: { id: 801, value: 4 } }] },
            { instanceId: "can", defId: "rail_cannon", x: 1, y: 0, rotation: 0 as const, cellStates: [emptyState()] },
          ],
        },
      },
      enemy: { ...base.enemy, board: { width: 4, height: 5, pieces: [] } },
    };

    const tick = stepTick(state, PIECE_DEFS);
    expect(tick.events.some((e) => e.type === "wrapper_echo" && e.side === "player" && e.value === 4)).toBe(true);
    expect(tick.events.some((e) => e.type === "combine" && e.side === "player" && e.x === 1 && e.y === 3 && e.outputValue === 6)).toBe(true);

    const adapter = new SceneAdapter();
    const a0 = animAt(tick, state, 0, 1);
    const fw = a0.phaseWindows.flow!;
    const mw = a0.phaseWindows.machine!;

    // 1. Late in flow (raw = 0.95): fresh orb entering wrapper_in MUST remain fully visible (opacity === 1, NOT Combiner-shrunk!)
    const lateFlow = adapter.frame({
      size: { width: 4, height: 5 }, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 },
      anim: animAt(tick, state, fw.start + 0.95 * (fw.end - fw.start), 1),
      time: 0.2,
    });
    const freshFlowBadge = lateFlow.orbBadges.find((b) => b.key === "player:802");
    expect(freshFlowBadge).toBeDefined();
    expect(freshFlowBadge!.opacity).toBe(1);
    expect(freshFlowBadge!.value).toBe(2);

    // 2. Mid parabolic flight (mt = 0.47 -> u = 0.5): BOTH the waiting fresh orb (2) on wrapper_in AND the flying echo orb (4) overhead are visible!
    const midFlight = adapter.frame({
      size: { width: 4, height: 5 }, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 },
      anim: animAt(tick, state, mw.start + 0.47 * (mw.end - mw.start), 1),
      time: 0.4,
    });
    checkFrame(midFlight, "echo merge mid-flight");
    expect(midFlight.orbs).toHaveLength(2);
    const freshWait = midFlight.orbBadges.find((b) => b.value === 2);
    const flyingEcho = midFlight.orbBadges.find((b) => b.value === 4);
    expect(freshWait, "fresh orb waiting on wrapper_in").toBeDefined();
    expect(flyingEcho, "echoing orb flying overhead").toBeDefined();
    expect(flyingEcho!.y).toBeGreaterThan(freshWait!.y + 0.55);

    // 3. After landing (mt = 0.90 -> u >= 1): EXACTLY ONE merged orb (value 6) at wrapper_in, zero duplicates, merge > 0!
    const afterLand = adapter.frame({
      size: { width: 4, height: 5 }, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 },
      anim: animAt(tick, state, mw.start + 0.90 * (mw.end - mw.start), 1),
      time: 0.5,
    });
    checkFrame(afterLand, "echo merge landed");
    expect(afterLand.orbs).toHaveLength(1);
    expect(afterLand.orbBadges).toHaveLength(1);
    expect(afterLand.orbBadges[0].value).toBe(6);
    const efMerged = afterLand.mechanisms.get("player:ef:0");
    expect(efMerged?.kind).toBe("echo_frame");
    if (efMerged?.kind === "echo_frame") {
      expect(efMerged.merge).toBeGreaterThan(0.3);
      expect(efMerged.land).toBeGreaterThan(0.3);
    }

    // 4. Settles cleanly to 0 fps idle
    let clock = 0.5;
    let idle = adapter.frame({
      size: { width: 4, height: 5 }, pieceDefs: PIECE_DEFS,
      boards: { player: tick.nextState.player.board, enemy: tick.nextState.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
    });
    for (let s = 0; s < 60 && idle.animating; s++) {
      clock += 1 / 60;
      idle = adapter.frame({
        size: { width: 4, height: 5 }, pieceDefs: PIECE_DEFS,
        boards: { player: tick.nextState.player.board, enemy: tick.nextState.enemy.board },
        shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
      });
    }
    expect(idle.animating).toBe(false);
    expect(idle.orbs).toHaveLength(1);
    expect(idle.orbBadges[0].value).toBe(6);
    const settledEf = idle.mechanisms.get("player:ef:0");
    if (settledEf?.kind === "echo_frame") {
      expect(settledEf.u).toBe(-1);
      expect(settledEf.merge).toBe(0);
    }
  });

  it("Skim Pipe: pares main orb at blade hit, launches skimmed 1-orb from hit along S curve, flashes blade spark with settle tail to 0 fps idle, and keeps zero jump-cuts", () => {
    const emptyState = () => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 0, storedValue: 0, altIndex: 0 as const, secondaryOrb: null });
    const base = createCombatState(ALL_ENCOUNTERS[0], PIECE_DEFS);
    const size = { width: 5, height: 5 };
    // skim_pipe at (2,2) rot 0: in S, primary N -> (2,1), skim E -> (3,2). Pre-loaded with a 4-orb.
    const state: CombatState = {
      ...base,
      player: {
        ...base.player,
        board: {
          ...size,
          pieces: [
            { instanceId: "skm", defId: "skim_pipe", x: 2, y: 2, rotation: 0 as const, cellStates: [{ ...emptyState(), orb: { id: 901, value: 4 } }] },
            { instanceId: "mainOut", defId: "straight_pipe", x: 2, y: 1, rotation: 0 as const, cellStates: [emptyState()] },
            { instanceId: "skimOut", defId: "straight_pipe", x: 3, y: 2, rotation: 1 as const, cellStates: [emptyState()] },
          ],
        },
      },
      enemy: { ...base.enemy, board: { ...size, pieces: [] } },
    };

    const tick = stepTick(state, PIECE_DEFS);
    const skimEv = tick.events.find((e): e is Extract<typeof e, { type: "skim" }> => e.type === "skim" && e.side === "player");
    expect(skimEv).toBeDefined();
    expect(skimEv!.inputValue).toBe(4);
    expect(skimEv!.mainValue).toBe(3);
    expect(skimEv!.skimValue).toBe(1);
    expect(skimEv!.mainDir).toBe("N");
    expect(skimEv!.skimDir).toBe("E");

    const adapter = new SceneAdapter();
    const a0 = animAt(tick, state, 0, 1);
    const fw = a0.phaseWindows.flow!;
    const hitOffset = 0.5 + tileMeta("skim_pipe").anchors.hit[0]; // ~0.4116 along W -> E (here S -> N)

    // 1. Before paring blade (raw = 0.10 < 0.24): only pre-skim 4-orb is visible, blade spark is dark
    const pre = adapter.frame({
      size, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 },
      anim: animAt(tick, state, fw.start + 0.10 * (fw.end - fw.start), 1),
      time: 0.04,
    });
    checkFrame(pre, "skim pre-blade");
    expect(pre.orbs).toHaveLength(1);
    expect(pre.orbBadges).toHaveLength(1);
    expect(pre.orbBadges[0].value).toBe(4);
    expect(pre.orbs[0].radiusScale).toBeCloseTo(valueScale(4), 4);
    const preSkm = pre.mechanisms.get("player:skm:0");
    expect(preSkm?.kind).toBe("skim_pipe");
    if (preSkm?.kind === "skim_pipe") expect(preSkm.sinceSkim).toBeUndefined();

    // 2. Just past paring blade (raw = 0.28 > 0.24): main orb pared to 3, skimmed 1-orb emerges near blade hit swelling from childScale, spark fires!
    const post = adapter.frame({
      size, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 },
      anim: animAt(tick, state, fw.start + 0.28 * (fw.end - fw.start), 1),
      time: 0.12,
    });
    checkFrame(post, "skim post-blade");
    expect(post.orbs).toHaveLength(2);
    const mainIdx = post.orbBadges.findIndex((b) => b.key === `player:${skimEv!.orbId}`);
    const childIdx = post.orbBadges.findIndex((b) => b.key === `player:${skimEv!.skimOrbId}`);
    expect(mainIdx).toBeGreaterThanOrEqual(0);
    expect(childIdx).toBeGreaterThanOrEqual(0);
    expect(post.orbBadges[mainIdx].value).toBe(3);
    expect(post.orbs[mainIdx].radiusScale).toBeCloseTo(valueScale(3), 4);
    expect(post.orbBadges[childIdx].value).toBe(1);
    expect(post.orbs[childIdx].radiusScale!).toBeLessThan(valueScale(1));
    expect(post.orbs[childIdx].radiusScale!).toBeGreaterThanOrEqual(valueScale(1) * tileMeta("skim_pipe").anchors.childScale - 1e-4);
    expect(post.orbs[childIdx].opacity!).toBeGreaterThan(0.2);
    expect(post.orbs[childIdx].opacity!).toBeLessThan(0.6);
    // Skim child starts near the blade hit point and moves east toward (3,2)
    const hitWorld = cellToWorld(size, "player", 2, 2 + (0.5 - hitOffset), 0, 0, 0);
    const skimOutWorld = cellToWorld(size, "player", 3, 2, 0, 0, 0);
    expect(post.orbs[childIdx].x).toBeGreaterThan(hitWorld.x);
    expect(post.orbs[childIdx].x).toBeLessThan(skimOutWorld.x);
    const postSkm = post.mechanisms.get("player:skm:0");
    expect(postSkm?.kind).toBe("skim_pipe");
    if (postSkm?.kind === "skim_pipe") {
      expect(postSkm.sinceSkim).toBeDefined();
      expect(postSkm.sinceSkim!).toBeGreaterThanOrEqual(0);
    }

    // 3. Dense sweep across the entire tick + settle tail: verify zero jump-cuts on glint across phase & tick-end boundaries, and clean 0 fps idle!
    const adapter2 = new SceneAdapter();
    let clock = 0;
    const steps = Math.max(24, Math.round(a0.durationMs / 16.67));
    let lastPhase = "idle";
    let lastGlint = 0;
    const glintOf = (st: import("./types").TileMechanismState | undefined): number => {
      if (st?.kind !== "skim_pipe") return 0;
      const ph = st.sinceSkim === undefined ? -1 : st.sinceSkim;
      return ph >= 0 ? 0.26 * Math.exp(-ph / 0.80) : 0;
    };
    const init = adapter2.frame({
      size, pieceDefs: PIECE_DEFS,
      boards: { player: state.player.board, enemy: state.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null, time: clock,
    });
    lastGlint = glintOf(init.mechanisms.get("player:skm:0"));
    for (let i = 0; i <= steps; i++) {
      const anim = animAt(tick, state, i / steps, 1);
      clock += (a0.durationMs / 1000) / steps;
      const f = adapter2.frame({
        size, pieceDefs: PIECE_DEFS,
        boards: { player: state.player.board, enemy: state.enemy.board },
        shields: { player: 0, enemy: 0 }, anim, time: clock,
      });
      const g = glintOf(f.mechanisms.get("player:skm:0"));
      if (anim.phase !== lastPhase) {
        expect(Math.abs(g - lastGlint), `skim glint ${lastPhase}->${anim.phase}`).toBeLessThan(0.05);
      }
      lastPhase = anim.phase;
      lastGlint = g;
    }

    // Transition to idle: blade spark tail continues smoothly without snapping, then settles to 0 fps idle
    let idle = adapter2.frame({
      size, pieceDefs: PIECE_DEFS,
      boards: { player: tick.nextState.player.board, enemy: tick.nextState.enemy.board },
      shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
    });
    expect(Math.abs(glintOf(idle.mechanisms.get("player:skm:0")) - lastGlint), "skim glint tick->idle").toBeLessThan(0.05);
    expect(idle.animating).toBe(true);
    expect(idle.orbs).toHaveLength(2);

    let settleSteps = 0;
    while (idle.animating && settleSteps < 80) {
      clock += 1 / 60;
      settleSteps++;
      idle = adapter2.frame({
        size, pieceDefs: PIECE_DEFS,
        boards: { player: tick.nextState.player.board, enemy: tick.nextState.enemy.board },
        shields: { player: 0, enemy: 0 }, anim: null, lastTickEvents: tick.events, time: clock,
      });
    }
    expect(idle.animating).toBe(false);
    const settledSkm = idle.mechanisms.get("player:skm:0");
    expect(settledSkm?.kind).toBe("skim_pipe");
    if (settledSkm?.kind === "skim_pipe") expect(settledSkm.sinceSkim).toBeUndefined();

    // 4. Value-1 orb passes straight through whole without skimming or firing the blade spark
    const state1: CombatState = {
      ...state,
      player: {
        ...state.player,
        board: {
          ...size,
          pieces: [
            { instanceId: "skm", defId: "skim_pipe", x: 2, y: 2, rotation: 0 as const, cellStates: [{ ...emptyState(), orb: { id: 902, value: 1 } }] },
            { instanceId: "mainOut", defId: "straight_pipe", x: 2, y: 1, rotation: 0 as const, cellStates: [emptyState()] },
            { instanceId: "skimOut", defId: "straight_pipe", x: 3, y: 2, rotation: 1 as const, cellStates: [emptyState()] },
          ],
        },
      },
    };
    const tick1 = stepTick(state1, PIECE_DEFS);
    expect(tick1.events.some((e) => e.type === "skim")).toBe(false);
    const adapter3 = new SceneAdapter();
    const a1 = animAt(tick1, state1, 0, 1);
    const fw1 = a1.phaseWindows.flow!;
    const mid1 = adapter3.frame({
      size, pieceDefs: PIECE_DEFS,
      boards: { player: state1.player.board, enemy: state1.enemy.board },
      shields: { player: 0, enemy: 0 },
      anim: animAt(tick1, state1, fw1.start + 0.5 * (fw1.end - fw1.start), 1),
      time: 0.2,
    });
    expect(mid1.orbs).toHaveLength(1);
    expect(mid1.orbBadges[0].value).toBe(1);
    const skm1 = mid1.mechanisms.get("player:skm:0");
    if (skm1?.kind === "skim_pipe") expect(skm1.sinceSkim).toBeUndefined();
  });
});
