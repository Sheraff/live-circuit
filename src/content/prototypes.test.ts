import { describe, expect, it } from "vitest";
import { placePiece, removePiece, rotatePiece } from "../engine/actions";
import { createCombatState, stepTick } from "../engine/simulation";
import type { CombatState, EncounterDefinition, TickEvent } from "../engine/types";
import { PIECE_DEFS } from "./pieces";
import { PROTO_SHUTTLE_LOOP, PROTO_SHUTTLE_PINGPONG, PROTO_WRAPPER, PROTOTYPE_ENCOUNTERS } from "./prototypes";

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

  it("Proto 1 (Shuttle 2× Loop): slides left ↔ right continuously, escalates past 100, and pops with 1 CW click", () => {
    const { allEvents } = runTicks(PROTO_SHUTTLE_LOOP, 48);
    const slides = allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "shuttle_slide" }> => e.type === "shuttle_slide" && e.side === "player")
        .map((e) => ({ tick: t.tick, toLane: e.toLane, toValue: e.toValue })),
    );
    expect(slides.length).toBeGreaterThanOrEqual(8);
    // Alternates strictly 1 → 0 → 1 → 0…
    for (let i = 1; i < slides.length; i++) {
      expect(slides[i].toLane).not.toBe(slides[i - 1].toLane);
    }
    // Orbs climb cleanly past 100!
    const maxVal = Math.max(...slides.map((s) => s.toValue));
    expect(maxVal).toBeGreaterThanOrEqual(100);

    // Find a turn when a large orb (>= 60) sits in valve (1,0), pop with 1 CW click, verify cannon fires!
    let popTurn = -1;
    let s = createCombatState(PROTO_SHUTTLE_LOOP, PIECE_DEFS);
    for (let t = 1; t <= 50; t++) {
      const valveOrb = s.player.board.pieces.find((p) => p.instanceId === "p1-valve")?.cellStates[0].orb;
      if (valveOrb && valveOrb.value >= 60) {
        popTurn = t;
        break;
      }
      s = stepTick(s, PIECE_DEFS, PROTO_SHUTTLE_LOOP).nextState;
    }
    expect(popTurn).toBeGreaterThan(0);
    const pop = runTicks(PROTO_SHUTTLE_LOOP, popTurn + 1, (st) => {
      if (st.turn !== popTurn) return st;
      const res = rotatePiece(st, PIECE_DEFS, "p1-valve", 1);
      expect(res.ok).toBe(true);
      return res.ok ? res.state : st;
    });
    const hits = pop.allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage" && e.sourceSide === "player"),
    );
    expect(hits.some((h) => h.raw >= 60)).toBe(true);
  });

  it("Proto 2 (Shuttle 2× Ping-Pong): 1 Heavy Core doubles BOTH 6-dmg cannon AND ⛨ 4 shield blocking 100% of rival hits", () => {
    const { state, allEvents } = runTicks(PROTO_SHUTTLE_PINGPONG, 20);
    const slides = allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "shuttle_slide" }> => e.type === "shuttle_slide" && e.side === "player")
        .map((e) => ({ tick: t.tick, toLane: e.toLane, from: e.fromValue, to: e.toValue })),
    );
    // Tick 3: attack 3 → 6 (slides to lane 1); Tick 4: shield 2 → 4 (slides back to lane 0)!
    expect(slides.slice(0, 4)).toEqual([
      { tick: 3, toLane: 1, from: 3, to: 6 },
      { tick: 4, toLane: 0, from: 2, to: 4 },
      { tick: 6, toLane: 1, from: 3, to: 6 },
      { tick: 7, toLane: 0, from: 2, to: 4 },
    ]);
    // Zero HP lost! Every rival 4-hit is 100% blocked by the doubled ⛨ 4 shield!
    expect(state.player.hp).toBe(PROTO_SHUTTLE_PINGPONG.playerMaxHp);
  });

  it("Proto 3 (3-Tile Wrapper): echoes through slotted 2× twice (4×/lap) → fires 6, 18, 42, 90 hands-free", () => {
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
    expect(hits).toContain(6);
    expect(hits).toContain(18);
    expect(hits).toContain(42);
    expect(hits).toContain(90);
  });

  it("Proto 3 (3-Tile Wrapper): hot-swapping socket to Momentum Rail obeys decaying momentum (+1, hop −1 → 0, +1 = +2)", () => {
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
    expect(transforms[0]).toEqual({ tick: 3, from: 3, to: 4, streak: 1 });
    expect(transforms[1]).toEqual({ tick: 5, from: 4, to: 5, streak: 1 });
  });

  it("Proto 3 (3-Tile Wrapper): side-exiting Alternator Gate or Skim Pipe in socket never leaks echoedFromPieceId", () => {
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
    expect(skims.map((e) => [e.inputValue, e.mainValue, e.skimValue])).toEqual([
      [3, 2, 1],
      [2, 1, 1],
      [3, 2, 1],
    ]);
    for (const p of skimRun.state.player.board.pieces) {
      if (p.x === 2 && p.y === 2) continue;
      if (p.x === 3 && p.y === 2) continue;
      for (const cs of p.cellStates) {
        if (cs.orb) expect(cs.orb.echoedFromPieceId).toBeUndefined();
      }
    }
  });

  it("Proto 3 (3-Tile Wrapper): Pulse Core feeding Echo Frame merges returning echo with fresh 2-orb at +IN (zero clash!)", () => {
    // Build a second lane along the open top row y=0 (flowing East, rot 1):
    // Pulse Core (0,0) → Echo Frame +IN (1,0) / ⟲×2 (3,0) wrapping Doubler (2,0) → Cannon (4,0)
    const run = runTicks(PROTO_WRAPPER, 14, (s) => {
      if (s.turn !== 1) return s;
      let st = s;
      const drop = (defId: string, x: number, y: number) => {
        const item = st.tray.find((t) => t.defId === defId)!;
        const r = placePiece(st, PIECE_DEFS, item.trayId, x, y, 1, false);
        expect(r.ok, `place ${defId} at (${x},${y})`).toBe(true);
        if (r.ok) st = r.state;
      };
      drop("pulse_core", 0, 0);
      drop("echo_frame", 1, 0);
      drop("doubler", 2, 0);
      drop("rail_cannon", 4, 0);
      return st;
    });
    // Zero clashes on the board!
    const clashes = run.allEvents.flatMap((t) =>
      t.events.filter((e) => e.type === "orb_clash" && e.side === "player"),
    );
    expect(clashes).toHaveLength(0);
    // +IN at (1,0) merges fresh 2 + echoed 4 → 6!
    const mergesAtIn = run.allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "combine" }> =>
          e.type === "combine" && e.side === "player" && e.x === 1 && e.y === 0,
      ),
    );
    expect(mergesAtIn.length).toBeGreaterThanOrEqual(2);
    expect(mergesAtIn[0]).toMatchObject({ inputValues: [2, 4], outputValue: 6 });
    // Merged 6 runs Doubler one more time → 12, then exits cleanly into Cannon (4,0)!
    const topHits = run.allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "damage" }> =>
          e.type === "damage" && e.sourceSide === "player" && e.x === 4 && e.y === 0,
      ),
    );
    expect(topHits.map((h) => h.raw)).toEqual([12, 12]);
  });
});
