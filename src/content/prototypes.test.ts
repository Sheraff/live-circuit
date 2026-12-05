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
