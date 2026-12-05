import { describe, expect, it } from "vitest";
import { placePiece, removePiece, rotatePiece } from "../engine/actions";
import { createCombatState, stepTick } from "../engine/simulation";
import type { CombatState, EncounterDefinition, TickEvent } from "../engine/types";
import { PIECE_DEFS } from "./pieces";
import { PROTO_DOUBLER, PROTO_HARMONIC, PROTO_WRAPPER, PROTOTYPE_ENCOUNTERS } from "./prototypes";

function runTicks(enc: EncounterDefinition, ticks: number, onTurn?: (s: CombatState) => CombatState) {
  let s = createCombatState(enc, PIECE_DEFS);
  const allEvents: Array<{ tick: number; events: TickEvent[] }> = [];
  for (let t = 1; t <= ticks && s.outcome === "ongoing"; t++) {
    if (onTurn) s = onTurn(s);
    const res = stepTick(s, PIECE_DEFS, enc);
    allEvents.push({ tick: t, events: res.events });
    s = res.nextState;
  }
  return { state: s, allEvents };
}

describe("Loop Prototype Lab", () => {
  it("instantiates all 3 prototype encounters cleanly with valid footprints and zero clashes", () => {
    for (const enc of PROTOTYPE_ENCOUNTERS) {
      const { allEvents } = runTicks(enc, 30);
      const clashes = allEvents.flatMap((t) =>
        t.events.filter((e) => e.type === "orb_clash" && e.side === "player"),
      );
      expect(clashes, `${enc.id} should run clash-free`).toHaveLength(0);
      const spills = allEvents.flatMap((t) =>
        t.events.filter((e) => e.type === "orb_spill" && e.side === "player"),
      );
      expect(spills, `${enc.id} should not spill`).toHaveLength(0);
    }
  });

  it("Proto 1 (1-Tile Doubler): climbs 4 → 12 → 28 → 60 → 124 and pops with 1 CW click", () => {
    const { allEvents } = runTicks(PROTO_DOUBLER, 30);
    const doublerOutputs = allEvents
      .flatMap((t) =>
        t.events
          .filter((e): e is Extract<TickEvent, { type: "transform" }> => e.type === "transform" && e.side === "player")
          .map((e) => ({ tick: t.tick, to: e.toValue })),
      );
    // Train A doubles at ticks 2, 8, 14, 20, 26 → 4, 12, 28, 60, 124
    expect(doublerOutputs.filter((d) => d.tick === 2)[0]?.to).toBe(4);
    expect(doublerOutputs.filter((d) => d.tick === 8)[0]?.to).toBe(12);
    expect(doublerOutputs.filter((d) => d.tick === 14)[0]?.to).toBe(28);
    expect(doublerOutputs.filter((d) => d.tick === 20)[0]?.to).toBe(60);
    expect(doublerOutputs.filter((d) => d.tick === 26)[0]?.to).toBe(124);

    // Pop valve on turn 28 (when 124 orb rests in valve (2,1) after tick 27) with ONE CW click!
    const pop = runTicks(PROTO_DOUBLER, 30, (s) => {
      if (s.turn !== 28) return s;
      const res = rotatePiece(s, PIECE_DEFS, "p1-valve", 1);
      expect(res.ok).toBe(true);
      return res.ok ? res.state : s;
    });
    const hits = pop.allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage" && e.sourceSide === "player"),
    );
    expect(hits.some((h) => h.raw === 124)).toBe(true);
  });

  it("Proto 2 (3-Tile Wrapper): echoes through slotted 2× twice (4×/lap) → fires 6, 18, 42, 90 hands-free", () => {
    const { allEvents } = runTicks(PROTO_WRAPPER, 46);
    const echoes = allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "wrapper_echo" }> => e.type === "wrapper_echo" && e.side === "player"),
    );
    expect(echoes.length).toBeGreaterThan(0);
    expect(echoes[0]).toMatchObject({ fromX: 4, fromY: 2, toX: 2, toY: 2, value: 6 });

    const hits = allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage" && e.sourceSide === "player")
        .map((e) => e.raw),
    );
    // Hands-free hits from train 1/2/3/4: 6s on lap 1, 18s on lap 2, 42s on lap 3, 90 on lap 4
    expect(hits).toContain(6);
    expect(hits).toContain(18);
    expect(hits).toContain(42);
    expect(hits).toContain(90);
  });

  it("Proto 2 (3-Tile Wrapper): hot-swapping socket to Momentum Rail preserves streak (+1 then +2 = +3)", () => {
    const res = runTicks(PROTO_WRAPPER, 14, (s) => {
      if (s.turn !== 1) return s;
      const rm = removePiece(s, PIECE_DEFS, "p2-socket-doubler");
      expect(rm.ok).toBe(true);
      if (!rm.ok) return s;
      const momItem = rm.state.tray.find((t) => t.defId === "momentum_straight")!;
      const pl = placePiece(rm.state, PIECE_DEFS, momItem.trayId, 3, 2, 1, false);
      expect(pl.ok).toBe(true);
      return pl.ok ? pl.state : s;
    });
    const transforms = res.allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "transform" }> => e.type === "transform" && e.side === "player")
        .map((e) => ({ tick: t.tick, from: e.fromValue, to: e.toValue, streak: e.momentumStreak })),
    );
    // Orb 1 (3) enters Momentum Rail at (3,2) on tick 3 (+1 → 4, streak 1), echoes at tick 4, re-enters at tick 5 (+2 → 6, streak 2)!
    expect(transforms[0]).toEqual({ tick: 3, from: 3, to: 4, streak: 1 });
    expect(transforms[1]).toEqual({ tick: 5, from: 4, to: 6, streak: 2 });
  });

  it("Proto 2 (3-Tile Wrapper): side-exiting Alternator Gate or Skim Pipe in socket never leaks echoedFromPieceId", () => {
    // Swap middle socket (3,2) to Alternator Gate (rot 1: in W → out E [pass 1] / out S [pass 2])
    // and catch the sideways exit on (3,3) (which already has a Straight Pipe) by adding a pipe/conduit at (3,1) or checking (3,3).
    // Note: (3,3) is rot 3 (in E → out W), so let's flip the Alternator (rot 1, flipped: in W → out E / out N) and place Straight Pipe at (3,1) rot 0 (in S → out N)!
    const altRun = runTicks(PROTO_WRAPPER, 8, (s) => {
      if (s.turn !== 1) return s;
      const rm = removePiece(s, PIECE_DEFS, "p2-socket-doubler");
      expect(rm.ok).toBe(true);
      if (!rm.ok) return s;
      const altItem = rm.state.tray.find((t) => t.defId === "alternator_gate")!;
      const pl1 = placePiece(rm.state, PIECE_DEFS, altItem.trayId, 3, 2, 1, true);
      expect(pl1.ok).toBe(true);
      if (!pl1.ok) return s;
      const pipeItem = pl1.state.tray.find((t) => t.defId === "straight_pipe")!;
      const pl2 = placePiece(pl1.state, PIECE_DEFS, pipeItem.trayId, 3, 1, 0, false);
      expect(pl2.ok).toBe(true);
      return pl2.ok ? pl2.state : s;
    });
    // Tick 1: CMB(1,2) → Tick 2: IN(2,2) → Tick 3: ALT(3,2) → Tick 4: OUT(4,2) echoes to IN(2,2) (tagged!)
    // → Tick 5: ALT(3,2) (tagged!) → Tick 6: ALT flips and exits NORTH into pipe(3,1) — echo tag MUST be stripped!
    const pipeAt31 = altRun.state.player.board.pieces.find((p) => p.x === 3 && p.y === 1);
    expect(pipeAt31).toBeDefined();
    // Verify at tick 6 specifically
    const tick6 = runTicks(PROTO_WRAPPER, 6, (s) => {
      if (s.turn !== 1) return s;
      const rm = removePiece(s, PIECE_DEFS, "p2-socket-doubler");
      if (!rm.ok) return s;
      const altItem = rm.state.tray.find((t) => t.defId === "alternator_gate")!;
      const pl1 = placePiece(rm.state, PIECE_DEFS, altItem.trayId, 3, 2, 1, true);
      if (!pl1.ok) return s;
      const pipeItem = pl1.state.tray.find((t) => t.defId === "straight_pipe")!;
      const pl2 = placePiece(pl1.state, PIECE_DEFS, pipeItem.trayId, 3, 1, 0, false);
      return pl2.ok ? pl2.state : s;
    });
    const caught = tick6.state.player.board.pieces.find((p) => p.x === 3 && p.y === 1)?.cellStates[0].orb;
    expect(caught?.value).toBe(3);
    expect(caught?.echoedFromPieceId).toBeUndefined();

    // Skim Pipe in socket (rot 1, flipped: in W → main E, skim N): peels 1 on pass 1 AND 1 on pass 2!
    const skimRun = runTicks(PROTO_WRAPPER, 7, (s) => {
      if (s.turn !== 1) return s;
      const rm = removePiece(s, PIECE_DEFS, "p2-socket-doubler");
      if (!rm.ok) return s;
      const skimItem = rm.state.tray.find((t) => t.defId === "skim_pipe")!;
      const pl1 = placePiece(rm.state, PIECE_DEFS, skimItem.trayId, 3, 2, 1, true);
      if (!pl1.ok) return s;
      const pipeItem = pl1.state.tray.find((t) => t.defId === "straight_pipe")!;
      const pl2 = placePiece(pl1.state, PIECE_DEFS, pipeItem.trayId, 3, 1, 0, false);
      return pl2.ok ? pl2.state : s;
    });
    const skims = skimRun.allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "skim" }> => e.type === "skim" && e.side === "player"),
    );
    // Orb 1 pass 1 (tick 4): 3 → 2 + 1; Orb 1 pass 2 (tick 6): 2 → 1 + 1; Orb 2 pass 1 (tick 7): 3 → 2 + 1!
    expect(skims.map((e) => [e.inputValue, e.mainValue, e.skimValue])).toEqual([
      [3, 2, 1],
      [2, 1, 1],
      [3, 2, 1],
    ]);
    // Every orb resting outside the wrapper has no lingering echoedFromPieceId
    for (const p of skimRun.state.player.board.pieces) {
      if (p.x === 2 && p.y === 2) continue;
      if (p.x === 3 && p.y === 2) continue;
      for (const cs of p.cellStates) {
        if (cs.orb) expect(cs.orb.echoedFromPieceId).toBeUndefined();
      }
    }
  });

  it("Proto 3 (2-Tile Harmonic Resonator): mirrored butterfly resonates 4 → 12 → 28 → 60 → 124 and pops with 1 CW click", () => {
    const { allEvents } = runTicks(PROTO_HARMONIC, 30);
    const resonances = allEvents.flatMap((t) =>
      t.events
        .filter(
          (e): e is Extract<TickEvent, { type: "harmonic_resonate" }> =>
            e.type === "harmonic_resonate" && e.side === "player",
        )
        .map((e) => ({ tick: t.tick, to: e.cells[0].toValue })),
    );
    expect(resonances.find((r) => r.tick === 2)?.to).toBe(4);
    expect(resonances.find((r) => r.tick === 8)?.to).toBe(12);
    expect(resonances.find((r) => r.tick === 14)?.to).toBe(28);
    expect(resonances.find((r) => r.tick === 20)?.to).toBe(60);
    expect(resonances.find((r) => r.tick === 26)?.to).toBe(124);

    // Pop left valve on turn 28 with ONE CW click → fires 124 straight North into Rail Cannon!
    const pop = runTicks(PROTO_HARMONIC, 30, (s) => {
      if (s.turn !== 28) return s;
      const res = rotatePiece(s, PIECE_DEFS, "p3-valve-l", 1);
      expect(res.ok).toBe(true);
      return res.ok ? res.state : s;
    });
    const hits = pop.allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage" && e.sourceSide === "player"),
    );
    expect(hits.some((h) => h.raw === 124)).toBe(true);
  });
});
