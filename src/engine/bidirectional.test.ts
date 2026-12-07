import { describe, expect, it } from "vitest";
import { PIECE_DEFS } from "../content/pieces";
import { computeBoardSeams, computePoweredCells } from "../ui/svgHelpers";
import { canEnterPort, getBidirectionalExit, isBidirectionalCell, isPoseEquivalent } from "./geometry";
import { loadEncounterState, saveEncounterState } from "./persistence";
import type { StorageLike } from "./persistence";
import { createCombatState, stepTick } from "./simulation";
import type { CombatState, EncounterDefinition, PiecePlacementSpec, TickEvent } from "./types";

function makeEncounter(pieces: PiecePlacementSpec[], width = 5, height = 5): EncounterDefinition {
  return {
    id: "bidir-test",
    name: "Bidirectional Test",
    subtitle: "",
    difficulty: 0,
    description: "",
    boardWidth: width,
    boardHeight: height,
    playerMaxHp: 20,
    enemyMaxHp: 40,
    playerMaxMana: 10,
    playerStarterPieces: pieces,
    playerTrayDefIds: [],
    enemyInitialPieces: [],
    scriptedEvents: [],
  };
}

function stepN(state: CombatState, n: number): { state: CombatState; events: TickEvent[] } {
  let cur = state;
  const events: TickEvent[] = [];
  for (let i = 0; i < n; i++) {
    const res = stepTick(cur, PIECE_DEFS);
    events.push(...res.events);
    cur = res.nextState;
  }
  return { state: cur, events };
}

function memStorage(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
}

describe("bidirectional symmetric 2-port tiles", () => {
  it("classifies conduit, adder, and momentum 2-port cells as bidirectional and directional tiles as non-bidirectional", () => {
    for (const id of ["straight_pipe", "elbow_pipe", "booster_coil", "momentum_straight", "momentum_elbow"]) {
      expect(isBidirectionalCell(PIECE_DEFS[id].cells[0]), id).toBe(true);
    }
    for (const id of ["pulse_core", "rail_cannon", "aegis_clamp", "splitter_wedge", "alternator_gate", "doubler", "combiner", "capacitor"]) {
      expect(isBidirectionalCell(PIECE_DEFS[id].cells[0]), id).toBe(false);
    }
    expect(isPoseEquivalent(PIECE_DEFS.straight_pipe, 0, false, 2, false)).toBe(true);
    expect(isPoseEquivalent(PIECE_DEFS.booster_coil, 0, false, 2, false)).toBe(true);
    expect(isPoseEquivalent(PIECE_DEFS.elbow_pipe, 2, false, 1, true)).toBe(true);
    expect(isPoseEquivalent(PIECE_DEFS.momentum_elbow, 2, false, 1, true)).toBe(true);
    expect(canEnterPort(PIECE_DEFS.elbow_pipe.cells[0], { N: "input", E: "closed", S: "closed", W: "output" }, "W")).toBe(true);
    expect(getBidirectionalExit(PIECE_DEFS.elbow_pipe.cells[0], { N: "input", E: "closed", S: "closed", W: "output" }, "W")).toBe("N");
  });

  it("routes orbs through reversed straight_pipe, elbow_pipe, and booster_coil cleanly", () => {
    // Core (0,3, out E) -> reversed straight_pipe (1,3, rot 3: E->W) -> unflipped elbow (2,3, rot 2: N->W)
    // -> reversed booster_coil (2,2, rot 2: N->S) -> rail_cannon (2,1, in S)
    const enc = makeEncounter([
      { instanceId: "core", defId: "pulse_core", x: 0, y: 3, rotation: 1, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "pipe", defId: "straight_pipe", x: 1, y: 3, rotation: 3 },
      { instanceId: "elbow", defId: "elbow_pipe", x: 2, y: 3, rotation: 2 },
      { instanceId: "boost", defId: "booster_coil", x: 2, y: 2, rotation: 2 },
      { instanceId: "cannon", defId: "rail_cannon", x: 2, y: 1, rotation: 0 },
    ]);
    const s0 = createCombatState(enc, PIECE_DEFS);
    // 2D seams & power propagation see zero mismatches and power all the way to the cannon!
    const powered = computePoweredCells(s0.player.board, PIECE_DEFS);
    expect(powered.has("2,1")).toBe(true);
    const seams = computeBoardSeams(s0.player.board, PIECE_DEFS, powered);
    expect(seams.mismatches).toEqual([]);

    const { events } = stepN(s0, 4);
    expect(events.filter((e) => e.type === "orb_spill")).toEqual([]);
    const hits = events.filter((e) => e.type === "damage" && e.sourceSide === "player");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ raw: 4 }); // 2 + 2 from reversed booster_coil
  });

  it("builds full momentum streak (+1, +2, +3) across mixed forward and reversed momentum tiles", () => {
    // Core (1,4, out N) -> reversed momentum_straight (1,3, rot 2) -> reversed momentum_elbow (1,2, rot 1: W->S, entered from S -> exits W? Wait: rot 0 is S->E, rot 3 is E->N, rot 2 is N->W, rot 1 is W->S)
    // Let's go North then East: (1,3) rot 2 (N↔S), (1,2) rot 0 (S↔E) or flipped rot 3 (E↔S = reversed S↔E!), (2,2) rot 3 (E↔W reversed!), cannon (3,2, in W = rot 1)
    const enc = makeEncounter([
      { instanceId: "core", defId: "pulse_core", x: 1, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "m1", defId: "momentum_straight", x: 1, y: 3, rotation: 2 }, // reversed N↔S
      { instanceId: "m2", defId: "momentum_elbow", x: 1, y: 2, rotation: 3, flipped: true }, // reversed E->S (entered from S -> exits E!)
      { instanceId: "m3", defId: "momentum_straight", x: 2, y: 2, rotation: 3 }, // reversed E->W (entered from W -> exits E!)
      { instanceId: "cannon", defId: "rail_cannon", x: 3, y: 2, rotation: 1 }, // in W
    ]);
    const { events } = stepN(createCombatState(enc, PIECE_DEFS), 4);
    expect(events.filter((e) => e.type === "orb_spill")).toEqual([]);
    const transforms = events.filter(
      (e): e is Extract<TickEvent, { type: "transform" }> => e.type === "transform" && e.orbId === 1,
    );
    expect(transforms.map((t) => [t.fromValue, t.toValue, t.momentumStreak])).toEqual([
      [2, 3, 1],
      [3, 5, 2],
      [5, 8, 3],
    ]);
    expect(events.filter((e) => e.type === "damage")).toEqual([expect.objectContaining({ raw: 8 })]);
  });

  it("preserves enteredFrom on a frozen bidirectional tile and exits the opposite port on thaw", () => {
    const enc = makeEncounter([
      { instanceId: "core", defId: "pulse_core", x: 1, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "pipe", defId: "straight_pipe", x: 1, y: 2, rotation: 2 }, // reversed N↔S
      { instanceId: "cannon", defId: "rail_cannon", x: 1, y: 1, rotation: 0 },
    ]);
    const s0 = createCombatState(enc, PIECE_DEFS);
    // Freeze the reversed pipe for 1 tick before the orb arrives.
    const pipe = s0.player.board.pieces.find((p) => p.instanceId === "pipe")!;
    pipe.cellStates[0].frozenTurns = 1;
    const t1 = stepTick(s0, PIECE_DEFS);
    const loadedPipe = t1.nextState.player.board.pieces.find((p) => p.instanceId === "pipe")!;
    expect(loadedPipe.cellStates[0].orb).toMatchObject({ value: 2, enteredFrom: "S" });
    expect(loadedPipe.cellStates[0].frozenTurns).toBe(0);

    // Persistence round-trip keeps enteredFrom intact!
    const storage = memStorage();
    saveEncounterState(enc, t1.nextState, undefined, storage);
    const loaded = loadEncounterState(enc, PIECE_DEFS, storage);
    expect(loaded).not.toBeNull();
    const reloadedPipe = loaded!.state.player.board.pieces.find((p) => p.instanceId === "pipe")!;
    expect(reloadedPipe.cellStates[0].orb).toMatchObject({ value: 2, enteredFrom: "S" });

    // On thaw tick, the orb exits North into the cannon (NOT South back into the core!).
    const t2 = stepTick(loaded!.state, PIECE_DEFS);
    expect(t2.events.filter((e) => e.type === "damage")).toEqual([expect.objectContaining({ raw: 2 })]);
  });

  it("falls back to canonical output port when an initial orb starts on a bidirectional tile with no enteredFrom", () => {
    const enc = makeEncounter([
      { instanceId: "pipe", defId: "straight_pipe", x: 1, y: 2, rotation: 2, initialOrbs: [{ cellIndex: 0, value: 3 }] }, // canonical output S
      { instanceId: "cannon", defId: "rail_cannon", x: 1, y: 3, rotation: 2 }, // in N
    ]);
    const t1 = stepTick(createCombatState(enc, PIECE_DEFS), PIECE_DEFS);
    expect(t1.events.filter((e) => e.type === "damage")).toEqual([expect.objectContaining({ raw: 3 })]);
  });
});
