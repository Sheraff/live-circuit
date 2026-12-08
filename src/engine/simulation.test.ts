import { describe, expect, it } from "vitest";
import { PIECE_DEFS } from "../content/pieces";
import { canMovePiece, canRemovePiece, canRotatePiece, flipPiece, removePiece, rotatePiece } from "./actions";
import {
  addRotation,
  cellKey,
  flipDirX,
  flipPose,
  getFootprint,
  isPoseEquivalent,
  isSinkKind,
  normalizeRotation,
  ports,
  rotateDir,
  rotateOffset,
  rotatePorts,
  transformDir,
  transformOffset,
  transformCellDef,
  transformPorts,
} from "./geometry";
import { validateSavedCombatState } from "./persistence";
import { CRUCIBLE, METRONOME } from "../content/encounters";
import { createCombatState, getBoardCellMap, simulateAhead, stepTick } from "./simulation";
import type {
  CombatState,
  Rotation,
  EncounterDefinition,
  PieceDefs,
  PiecePlacementSpec,
  Side,
  TickEvent,
  TickResult,
} from "./types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFS: PieceDefs = {
  ...PIECE_DEFS,
  // Test-only: a conduit with two inputs, to force collisions.
  merge_pipe: {
    id: "merge_pipe",
    name: "Merge Pipe",
    shortLabel: "MRG",
    description: "test",
    cost: 1,
    owner: "both",
    cells: [{ dx: 0, dy: 0, kind: "conduit", ports: ports({ W: "input", E: "input", N: "output" }) }],
  },
  // Test-only: an enemy-flowing (N → S) pipe that is player placeable.
  down_pipe: {
    id: "down_pipe",
    name: "Down Pipe",
    shortLabel: "DWN",
    description: "test",
    cost: 1,
    owner: "both",
    cells: [{ dx: 0, dy: 0, kind: "conduit", ports: ports({ N: "input", S: "output" }) }],
  },
};

interface Setup {
  player?: PiecePlacementSpec[];
  enemy?: PiecePlacementSpec[];
  playerHp?: number;
  enemyHp?: number;
  mana?: number;
  scripted?: EncounterDefinition["scriptedEvents"];
  width?: number;
  height?: number;
  playerBlocked?: Array<{ x: number; y: number }>;
  enemyBlocked?: Array<{ x: number; y: number }>;
  infiniteHp?: boolean;
}

function makeEncounter(setup: Setup): EncounterDefinition {
  return {
    id: "test",
    name: "Test",
    subtitle: "",
    difficulty: 1,
    description: "",
    boardWidth: setup.width ?? 5,
    boardHeight: setup.height ?? 5,
    ...(setup.playerBlocked ? { playerBlockedCells: setup.playerBlocked } : {}),
    ...(setup.enemyBlocked ? { enemyBlockedCells: setup.enemyBlocked } : {}),
    ...(setup.infiniteHp ? { infiniteHp: true } : {}),
    playerMaxHp: setup.playerHp ?? 100,
    enemyMaxHp: setup.enemyHp ?? 100,
    playerMaxMana: setup.mana ?? 3,
    playerStarterPieces: setup.player ?? [],
    playerTrayDefIds: [],
    enemyInitialPieces: setup.enemy ?? [],
    scriptedEvents: setup.scripted ?? [],
  };
}

function makeState(setup: Setup): CombatState {
  return createCombatState(makeEncounter(setup), DEFS);
}

function cell(state: CombatState, side: Side, x: number, y: number) {
  const ref = getBoardCellMap(state[side].board, DEFS).get(cellKey(x, y));
  if (!ref) throw new Error(`no cell at ${side} (${x}, ${y})`);
  return ref.state;
}

function orbValue(state: CombatState, side: Side, x: number, y: number): number | null {
  return cell(state, side, x, y).orb?.value ?? null;
}

function run(state: CombatState, n: number, encounter?: EncounterDefinition): { state: CombatState; results: TickResult[] } {
  const results: TickResult[] = [];
  let s = state;
  for (let i = 0; i < n; i++) {
    const r = stepTick(s, DEFS, encounter);
    results.push(r);
    s = r.nextState;
  }
  return { state: s, results };
}

function ofType<T extends TickEvent["type"]>(events: TickEvent[], type: T): Extract<TickEvent, { type: T }>[] {
  return events.filter((e): e is Extract<TickEvent, { type: T }> => e.type === type);
}

function setPlayerOrb(state: CombatState, instanceId: string, value: number): CombatState {
  return {
    ...state,
    nextOrbId: state.nextOrbId + 1,
    player: {
      ...state.player,
      board: {
        ...state.player.board,
        pieces: state.player.board.pieces.map((p) =>
          p.instanceId === instanceId
            ? { ...p, cellStates: p.cellStates.map((c, i) => (i === 0 ? { ...c, orb: { id: state.nextOrbId, value } } : c)) }
            : p,
        ),
      },
    },
  };
}

function patchPlayerCell(
  state: CombatState,
  instanceId: string,
  patch: Partial<CombatState["player"]["board"]["pieces"][number]["cellStates"][number]>,
  cellIndex = 0,
): CombatState {
  return {
    ...state,
    player: {
      ...state.player,
      board: {
        ...state.player.board,
        pieces: state.player.board.pieces.map((p) =>
          p.instanceId === instanceId
            ? { ...p, cellStates: p.cellStates.map((c, i) => (i === cellIndex ? { ...c, ...patch } : c)) }
            : p,
        ),
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

describe("geometry", () => {
  it("rotates directions clockwise", () => {
    expect(rotateDir("N", 1)).toBe("E");
    expect(rotateDir("E", 1)).toBe("S");
    expect(rotateDir("S", 1)).toBe("W");
    expect(rotateDir("W", 1)).toBe("N");
    expect(rotateDir("S", 3)).toBe("E");
    expect(rotateDir("N", 0)).toBe("N");
    expect(addRotation(3, 1)).toBe(0);
    expect(addRotation(0, 3)).toBe(3);
    expect(normalizeRotation(-1)).toBe(3);
  });

  it("rotates ports with the piece", () => {
    const elbow = ports({ S: "input", E: "output" });
    expect(rotatePorts(elbow, 0)).toEqual(elbow);
    expect(rotatePorts(elbow, 1)).toEqual(ports({ W: "input", S: "output" }));
    expect(rotatePorts(elbow, 2)).toEqual(ports({ N: "input", W: "output" }));
    expect(rotatePorts(elbow, 3)).toEqual(ports({ E: "input", N: "output" }));
  });

  it("rotates cell offsets (dx, dy) → (-dy, dx)", () => {
    expect(rotateOffset(1, 0, 1)).toEqual({ dx: 0, dy: 1 });
    expect(rotateOffset(1, 0, 2)).toEqual({ dx: -1, dy: 0 });
    expect(rotateOffset(1, 0, 3)).toEqual({ dx: 0, dy: -1 });
    expect(rotateOffset(0, -1, 1)).toEqual({ dx: 1, dy: 0 });
    expect(rotateOffset(0, 0, 3)).toEqual({ dx: 0, dy: 0 });
  });

  it("rotates a polyomino footprint around its anchor", () => {
    const elbow = DEFS.boost_elbow;
    const r0 = getFootprint(elbow, 2, 2, 0).map((c) => [c.x, c.y, c.cellDef.kind]);
    expect(r0).toEqual([
      [2, 2, "adder"],
      [2, 1, "conduit"],
    ]);
    const r3 = getFootprint(elbow, 2, 2, 3);
    expect(r3.map((c) => [c.x, c.y])).toEqual([
      [2, 2],
      [1, 2],
    ]);
    // Adder (local S → N) at rotation 3 → E → W.
    expect(r3[0].ports).toEqual(ports({ E: "input", W: "output" }));
    // Conduit (local S → E) at rotation 3 → E → N.
    expect(r3[1].ports).toEqual(ports({ E: "input", N: "output" }));
  });

  it("getBoardCellMap indexes every occupied cell with world ports", () => {
    const state = makeState({ player: [{ instanceId: "be", defId: "boost_elbow", x: 2, y: 2, rotation: 1 }] });
    const map = getBoardCellMap(state.player.board, DEFS);
    expect([...map.keys()].sort()).toEqual(["2,2", "3,2"]);
    expect(map.get("3,2")?.cellDef.kind).toBe("conduit");
    expect(map.get("3,2")?.ports).toEqual(ports({ W: "input", S: "output" }));
  });
});

// ---------------------------------------------------------------------------
// Orb stepping
// ---------------------------------------------------------------------------

describe("orb stepping", () => {
  it("moves orbs one cell per tick along connected ports", () => {
    let state = makeState({
      player: [
        { instanceId: "a", defId: "straight_pipe", x: 0, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "b", defId: "straight_pipe", x: 0, y: 3, rotation: 0 },
        { instanceId: "c", defId: "straight_pipe", x: 0, y: 2, rotation: 0 },
      ],
    });
    const r1 = stepTick(state, DEFS);
    state = r1.nextState;
    expect(orbValue(state, "player", 0, 4)).toBeNull();
    expect(orbValue(state, "player", 0, 3)).toBe(3);
    const moves = ofType(r1.events, "orb_move");
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ side: "player", fromX: 0, fromY: 4, toX: 0, toY: 3, dir: "N", value: 3 });
    state = stepTick(state, DEFS).nextState;
    expect(orbValue(state, "player", 0, 2)).toBe(3);
    // Next step leaves the pipe into empty space and spills.
    const r3 = stepTick(state, DEFS);
    expect(ofType(r3.events, "orb_spill")).toEqual([
      expect.objectContaining({ fromX: 0, fromY: 2, dir: "N", reason: "empty", value: 3 }),
    ]);
    expect(orbValue(r3.nextState, "player", 0, 2)).toBeNull();
  });

  it("spills out of bounds and on port mismatch", () => {
    const state = makeState({
      player: [
        { instanceId: "edge", defId: "straight_pipe", x: 1, y: 0, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        // Elbow S→E aimed into the side of a straight pipe (whose W port is closed).
        { instanceId: "elbow", defId: "elbow_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 5 }] },
        { instanceId: "side", defId: "straight_pipe", x: 3, y: 3, rotation: 0 },
      ],
    });
    const { events } = stepTick(state, DEFS);
    const spills = ofType(events, "orb_spill");
    expect(spills).toContainEqual(expect.objectContaining({ fromX: 1, fromY: 0, reason: "bounds", value: 2 }));
    expect(spills).toContainEqual(expect.objectContaining({ fromX: 2, fromY: 3, dir: "E", reason: "port_mismatch", value: 5 }));
  });

  it("cancels all orbs that collide in the same cell", () => {
    const withEast = makeState({
      player: [
        // Elbow S→E feeding the merge from the west.
        { instanceId: "w", defId: "elbow_pipe", x: 1, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "m", defId: "merge_pipe", x: 2, y: 3, rotation: 0 },
        // Elbow rotated 2 (N→W) feeding the merge from the east.
        { instanceId: "e", defId: "elbow_pipe", x: 3, y: 3, rotation: 2, initialOrbs: [{ cellIndex: 0, value: 7 }] },
      ],
    });
    const { nextState, events } = stepTick(withEast, DEFS);
    const clash = ofType(events, "orb_clash");
    expect(clash).toHaveLength(1);
    expect(clash[0]).toMatchObject({ side: "player", x: 2, y: 3 });
    expect([...clash[0].cancelledValues].sort((a, b) => a - b)).toEqual([2, 7]);
    expect(orbValue(nextState, "player", 2, 3)).toBeNull();
  });

  it("lets accumulators sum simultaneous inputs and release on their countdown", () => {
    // Capacitor at (2,2) takes S and W. Feed both on tick 1.
    let state = makeState({
      player: [
        { instanceId: "cap", defId: "capacitor", x: 2, y: 2, rotation: 0 },
        { instanceId: "s", defId: "straight_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "w", defId: "elbow_pipe", x: 1, y: 2, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "out", defId: "straight_pipe", x: 2, y: 1, rotation: 0 },
      ],
    });
    expect(cell(state, "player", 2, 2).countdown).toBe(3);
    const r1 = stepTick(state, DEFS);
    state = r1.nextState;
    expect(ofType(r1.events, "orb_clash")).toHaveLength(0);
    expect(ofType(r1.events, "accumulate_charge")).toEqual([
      expect.objectContaining({ addedValue: 7, storedValue: 7 }),
    ]);
    expect(cell(state, "player", 2, 2)).toMatchObject({ storedValue: 7, countdown: 2, orb: null });
    state = stepTick(state, DEFS).nextState; // countdown → 1
    expect(cell(state, "player", 2, 2)).toMatchObject({ storedValue: 7, countdown: 1 });
    const r3 = stepTick(state, DEFS);
    state = r3.nextState;
    expect(ofType(r3.events, "accumulate_release")).toEqual([expect.objectContaining({ value: 7 })]);
    expect(cell(state, "player", 2, 2)).toMatchObject({ storedValue: 0, countdown: 3 });
    expect(orbValue(state, "player", 2, 2)).toBe(7);
    state = stepTick(state, DEFS).nextState;
    expect(orbValue(state, "player", 2, 1)).toBe(7);
  });

  it("a frozen accumulator absorbs arrivals without leaking or clashing, then releases the full sum", () => {
    let state = makeState({
      player: [
        { instanceId: "cap", defId: "capacitor", x: 2, y: 2, rotation: 0 },
        { instanceId: "s", defId: "straight_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "w", defId: "elbow_pipe", x: 1, y: 2, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "out", defId: "straight_pipe", x: 2, y: 1, rotation: 0 },
      ],
    });
    // Armed (countdown 1) but frozen for 2 ticks, as if hit by a boosted cryo.
    const cap = state.player.board.pieces.find((p) => p.instanceId === "cap")!;
    cap.cellStates[0] = { ...cap.cellStates[0], countdown: 1, frozenTurns: 2 };

    // Tick 1: two simultaneous arrivals into the frozen accumulator → summed, no clash, no release.
    const r1 = stepTick(state, DEFS);
    state = r1.nextState;
    expect(ofType(r1.events, "orb_clash")).toHaveLength(0);
    expect(ofType(r1.events, "accumulate_release")).toHaveLength(0);
    expect(ofType(r1.events, "accumulate_charge")).toEqual([expect.objectContaining({ addedValue: 7, storedValue: 7 })]);
    expect(cell(state, "player", 2, 2)).toMatchObject({ storedValue: 7, countdown: 1, frozenTurns: 1, orb: null });

    // Tick 2: still frozen → another arrival is absorbed; nothing leaks out.
    state = setPlayerOrb(state, "s", 5);
    const r2 = stepTick(state, DEFS);
    state = r2.nextState;
    expect(ofType(r2.events, "orb_clash")).toHaveLength(0);
    expect(ofType(r2.events, "accumulate_release")).toHaveLength(0);
    expect(cell(state, "player", 2, 2)).toMatchObject({ storedValue: 12, countdown: 1, frozenTurns: 0, orb: null });
    expect(orbValue(state, "player", 2, 1)).toBeNull();

    // Tick 3: thawed → releases the full accumulated sum.
    const r3 = stepTick(state, DEFS);
    state = r3.nextState;
    expect(ofType(r3.events, "accumulate_release")).toEqual([expect.objectContaining({ value: 12 })]);
    expect(cell(state, "player", 2, 2)).toMatchObject({ storedValue: 0, countdown: 3 });
    expect(orbValue(state, "player", 2, 2)).toBe(12);
    state = stepTick(state, DEFS).nextState;
    expect(orbValue(state, "player", 2, 1)).toBe(12);
  });

  it("holds countdown at releaseEvery while empty; lights on first charge, releases on 3rd unfrozen tick, release-tick arrivals join the blast", () => {
    // Empty Capacitor stays inert at countdown 3 forever.
    let idle = makeState({ player: [{ instanceId: "cap", defId: "capacitor", x: 2, y: 2, rotation: 0 }] });
    idle = run(idle, 5).state;
    expect(cell(idle, "player", 2, 2)).toMatchObject({ countdown: 3, storedValue: 0, orb: null });

    // Waiting 2 empty ticks then charging on tick 3 lights the fuse on tick 3 and releases on tick 5;
    // a second orb arriving on tick 5 joins the departing blast.
    let state = makeState({
      player: [
        { instanceId: "cap", defId: "capacitor", x: 2, y: 2, rotation: 0 },
        { instanceId: "s", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
        { instanceId: "w", defId: "elbow_pipe", x: 1, y: 2, rotation: 0 },
        { instanceId: "out", defId: "straight_pipe", x: 2, y: 1, rotation: 0 },
      ],
    });
    // Ticks 1-2: empty → stays at countdown 3.
    state = run(state, 2).state;
    expect(cell(state, "player", 2, 2)).toMatchObject({ countdown: 3, storedValue: 0, orb: null });
    // Tick 3: first arrival (3) lights the 3-tick fuse (consumes 1 count → countdown 2).
    state = setPlayerOrb(state, "s", 3);
    const t3 = stepTick(state, DEFS);
    state = t3.nextState;
    expect(ofType(t3.events, "accumulate_charge")).toEqual([expect.objectContaining({ addedValue: 3, storedValue: 3 })]);
    expect(ofType(t3.events, "accumulate_release")).toEqual([]);
    expect(cell(state, "player", 2, 2)).toMatchObject({ countdown: 2, storedValue: 3, orb: null });
    // Tick 4: 2nd unfrozen tick → countdown 1.
    const t4 = stepTick(state, DEFS);
    state = t4.nextState;
    expect(ofType(t4.events, "accumulate_release")).toEqual([]);
    expect(cell(state, "player", 2, 2)).toMatchObject({ countdown: 1, storedValue: 3, orb: null });
    // Tick 5: 3rd unfrozen tick — arrival (4) from W joins the blast (3 + 4 = 7)!
    state = setPlayerOrb(state, "w", 4);
    const t5 = stepTick(state, DEFS);
    state = t5.nextState;
    expect(ofType(t5.events, "accumulate_charge")).toEqual([expect.objectContaining({ addedValue: 4, storedValue: 7 })]);
    expect(ofType(t5.events, "accumulate_release")).toEqual([expect.objectContaining({ value: 7 })]);
    expect(cell(state, "player", 2, 2)).toMatchObject({ countdown: 3, storedValue: 0 });
    expect(orbValue(state, "player", 2, 2)).toBe(7);
    // Tick 6: blast leaves North; Capacitor stays empty and inert at countdown 3.
    const t6 = stepTick(state, DEFS);
    expect(orbValue(t6.nextState, "player", 2, 1)).toBe(7);
    expect(cell(t6.nextState, "player", 2, 2)).toMatchObject({ countdown: 3, storedValue: 0, orb: null });
  });

  it("producers fire on their countdown and keep their cadence", () => {
    let state = makeState({ player: [{ instanceId: "core", defId: "pulse_core", x: 0, y: 4, rotation: 0 }] });
    const produced: number[] = [];
    for (let t = 1; t <= 7; t++) {
      const r = stepTick(state, DEFS);
      if (ofType(r.events, "produce").length) produced.push(t);
      state = r.nextState;
    }
    // pulse_core: initialCountdown 2, cadence 2.
    expect(produced).toEqual([2, 4, 6]);
  });

  it("never mutates the input state", () => {
    const state = makeState({
      player: [
        { instanceId: "a", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "b", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
        { instanceId: "c", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
      ],
      enemy: [{ instanceId: "e", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 }],
    });
    const before = JSON.stringify(state);
    const results = simulateAhead(state, DEFS, undefined, 6);
    expect(results).toHaveLength(6);
    expect(JSON.stringify(state)).toBe(before);
    // Deterministic: running again yields identical output.
    expect(JSON.stringify(simulateAhead(state, DEFS, undefined, 6))).toBe(JSON.stringify(results));
  });

  it("refreshes mana, advances the turn, and clears action history", () => {
    const state = makeState({ mana: 3 });
    const spent: CombatState = { ...state, player: { ...state.player, mana: 0 }, actionHistory: [state.turnStartSnapshot] };
    const { nextState } = stepTick(spent, DEFS);
    expect(nextState.turn).toBe(2);
    expect(nextState.player.mana).toBe(3);
    expect(nextState.actionHistory).toEqual([]);
    expect(nextState.turnStartSnapshot.player).toBe(nextState.player);
  });
});

// ---------------------------------------------------------------------------
// Consumers
// ---------------------------------------------------------------------------

describe("consumers", () => {
  it("applies shields before damage within the same tick", () => {
    const state = makeState({
      player: [
        // Player shield of 3 lands the same tick as the enemy's 5 damage.
        { instanceId: "shieldfeed", defId: "straight_pipe", x: 0, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "aegis", defId: "aegis_clamp", x: 0, y: 3, rotation: 0 },
      ],
      enemy: [
        { instanceId: "feed", defId: "enemy_conduit", x: 4, y: 0, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 5 }] },
        { instanceId: "cannon", defId: "enemy_cannon", x: 4, y: 1, rotation: 0 },
      ],
      playerHp: 20,
    });
    const { nextState, events, delta } = stepTick(state, DEFS);
    expect(ofType(events, "shield")).toEqual([expect.objectContaining({ side: "player", value: 3, totalShield: 3 })]);
    expect(ofType(events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "enemy", targetSide: "player", raw: 5, blocked: 3, hpLoss: 2 }),
    ]);
    expect(nextState.player.hp).toBe(18);
    expect(nextState.player.shield).toBe(0);
    expect(delta).toMatchObject({
      playerHpDelta: -2,
      playerShieldGained: 3,
      playerDamageBlocked: 3,
      enemyRawDamageDealt: 5,
    });
    // Shield decays at the start of the next tick.
    const shielded = { ...nextState, player: { ...nextState.player, shield: 4 } };
    expect(ofType(stepTick(shielded, DEFS).events, "shield_decay")).toEqual([
      { type: "shield_decay", side: "player", amount: 4 },
    ]);
  });

  it("resolves victory, defeat, PvE tie-win and freezes finished combats", () => {
    const dmg = (value: number) => ({
      player: [
        { instanceId: "p", defId: "straight_pipe", x: 0, y: 4, rotation: 0 as const, initialOrbs: [{ cellIndex: 0, value }] },
        { instanceId: "pc", defId: "rail_cannon", x: 0, y: 3, rotation: 0 as const },
      ],
    });
    const enemyDmg = (value: number) => [
      { instanceId: "e", defId: "enemy_conduit", x: 4, y: 0, rotation: 0 as const, initialOrbs: [{ cellIndex: 0, value }] },
      { instanceId: "ec", defId: "enemy_cannon", x: 4, y: 1, rotation: 0 as const },
    ];
    const victory = stepTick(makeState({ ...dmg(5), enemyHp: 5 }), DEFS).nextState;
    expect(victory.outcome).toBe("victory");
    expect(victory.enemy.hp).toBe(0);
    const defeat = stepTick(makeState({ enemy: enemyDmg(9), playerHp: 4 }), DEFS).nextState;
    expect(defeat.outcome).toBe("defeat");
    expect(defeat.player.hp).toBe(0);
    // Simultaneous lethal tick: player damage resolves first, so the player wins.
    const tie = stepTick(makeState({ ...dmg(5), enemyHp: 5, enemy: enemyDmg(5), playerHp: 5 }), DEFS);
    expect(tie.nextState.outcome).toBe("victory");
    expect(tie.nextState.enemy.hp).toBe(0);
    expect(tie.nextState.player.hp).toBe(0);
    const damageOrder = ofType(tie.events, "damage").map((e) => e.sourceSide);
    expect(damageOrder).toEqual(["player", "enemy"]);
    const after = stepTick(victory, DEFS);
    expect(after.nextState).toBe(victory);
    expect(after.events).toEqual([]);
    expect(after.delta.enemyHpDelta).toBe(0);
  });

  it("free-runs a finished combat as a victory lap without touching HP or outcome", () => {
    const base = makeState({
      player: [
        { instanceId: "gen", defId: "pulse_core", x: 0, y: 4, rotation: 0 },
        { instanceId: "p", defId: "straight_pipe", x: 0, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "pc", defId: "rail_cannon", x: 0, y: 2, rotation: 0 },
      ],
      enemy: [
        { instanceId: "e", defId: "enemy_conduit", x: 4, y: 0, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "ec", defId: "enemy_cannon", x: 4, y: 1, rotation: 0 },
      ],
      playerHp: 10,
      enemyHp: 4,
    });
    const won = stepTick(base, DEFS).nextState;
    expect(won.outcome).toBe("victory");
    expect(won.enemy.hp).toBe(0);
    expect(won.player.hp).toBe(7);
    // Frozen without freeRun.
    expect(stepTick(won, DEFS).nextState).toBe(won);

    let s = won;
    const allEvents: TickEvent[] = [];
    for (let i = 0; i < 4; i++) {
      const r = stepTick(s, DEFS, undefined, { freeRun: true });
      expect(r.nextState).not.toBe(s);
      expect(r.nextState.turn).toBe(s.turn + 1);
      expect(r.nextState.outcome).toBe("victory");
      expect(r.nextState.player.hp).toBe(7);
      expect(r.nextState.enemy.hp).toBe(0);
      expect(r.delta.playerHpDelta).toBe(0);
      expect(r.delta.enemyHpDelta).toBe(0);
      allEvents.push(...r.events);
      s = r.nextState;
    }
    // The machine keeps producing and firing.
    expect(ofType(allEvents, "produce").length).toBeGreaterThan(0);
    expect(ofType(allEvents, "orb_move").length).toBeGreaterThan(0);
    // The input state was not mutated.
    expect(won.outcome).toBe("victory");
    expect(won.enemy.hp).toBe(0);
  });

  it("in freeRun watch mode, a 0-HP loser still reports full unblocked hpLoss and triggers Retaliation Core", () => {
    const base = makeState({
      player: [
        { instanceId: "p-pipe", defId: "straight_pipe", x: 1, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "p-gun", defId: "rail_cannon", x: 1, y: 2, rotation: 0 },
      ],
      enemy: [
        { instanceId: "e-ret", defId: "enemy_retaliation_core", x: 3, y: 1, rotation: 0 },
        { instanceId: "e-gun", defId: "enemy_cannon", x: 3, y: 2, rotation: 0 },
      ],
      playerHp: 20,
      enemyHp: 4,
    });
    // Tick 1: player kills rival (4 -> 0 HP).
    const won = stepTick(base, DEFS).nextState;
    expect(won.outcome).toBe("victory");
    expect(won.enemy.hp).toBe(0);

    // Stage another 5-orb on player's pipe and step in freeRun Watch Mode while enemy sits at 0 HP.
    const staged: CombatState = {
      ...won,
      player: {
        ...won.player,
        board: {
          ...won.player.board,
          pieces: won.player.board.pieces.map((p) =>
            p.instanceId === "p-pipe"
              ? { ...p, cellStates: [{ ...p.cellStates[0], orb: { id: 901, value: 5 } }] }
              : p,
          ),
        },
      },
      enemy: {
        ...won.enemy,
        board: {
          ...won.enemy.board,
          pieces: won.enemy.board.pieces.map((p) =>
            p.instanceId === "e-ret" ? { ...p, cellStates: [{ ...p.cellStates[0], orb: null }] } : p,
          ),
        },
      },
    };
    const lap = stepTick(staged, DEFS, undefined, { freeRun: true });
    expect(lap.nextState.outcome).toBe("victory");
    expect(lap.nextState.enemy.hp).toBe(0);
    expect(lap.delta.enemyHpDelta).toBe(0);

    // Cannon impact event reports full unblocked hpLoss=5 for VFX/audio.
    const dmg = ofType(lap.events, "damage").find((e) => e.targetSide === "enemy");
    expect(dmg).toBeDefined();
    expect(dmg?.hpLoss).toBe(5);

    // 0-HP rival's Retaliation Core still triggers with the 5-orb!
    const retProd = ofType(lap.events, "produce").find((e) => e.side === "enemy" && e.source === "retaliation");
    expect(retProd).toBeDefined();
    expect(retProd?.value).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Valve loop & mega combos
// ---------------------------------------------------------------------------

/**
 * Pure-primitive 2× valve loop on the player board:
 *   (1,1) elbow A (S→E)   →E→  (2,1) doubler (W→E)   →E→  (3,1) elbow C (W→S)
 *        ↑N                                                      ↓S
 *   (1,2) combiner (S&E→N) ←W←  (2,2) pipe (E↔W)     ←W←  (3,2) elbow D (N→W)
 * plus a rail cannon at (3,0) facing S, which elbow C reaches once rotated to W↔N (rot 2).
 */
function valveState(): CombatState {
  return makeState({
    player: [
      { instanceId: "comb", defId: "combiner", x: 1, y: 2, rotation: 0 },
      { instanceId: "elbowA", defId: "elbow_pipe", x: 1, y: 1, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "dbl", defId: "doubler", x: 2, y: 1, rotation: 1 },
      { instanceId: "elbowC", defId: "elbow_pipe", x: 3, y: 1, rotation: 1 },
      { instanceId: "elbowD", defId: "elbow_pipe", x: 3, y: 2, rotation: 2 },
      { instanceId: "pipe", defId: "straight_pipe", x: 2, y: 2, rotation: 1 },
      { instanceId: "cannon", defId: "rail_cannon", x: 3, y: 0, rotation: 0 },
    ],
    mana: 3,
  });
}

describe("valve loop", () => {
  it("doubles each lap 2 → 4 → 8 → 16, then a mid-flight rotation opens the valve", () => {
    let state = valveState();
    const transforms: number[] = [];
    for (let t = 1; t <= 14; t++) {
      const r = stepTick(state, DEFS);
      for (const e of ofType(r.events, "transform")) transforms.push(e.toValue);
      expect(ofType(r.events, "orb_spill")).toHaveLength(0);
      state = r.nextState;
    }
    expect(transforms).toEqual([4, 8, 16]);
    // After tick 14 the 16-orb rests in elbow C.
    expect(orbValue(state, "player", 3, 1)).toBe(16);
    const countdownBefore = cell(state, "player", 3, 1).countdown;

    // Open the valve: rotate elbow C clockwise (W↔S becomes W↔N). The orb stays put.
    const rotated = rotatePiece(state, DEFS, "elbowC", 1);
    expect(rotated.ok).toBe(true);
    state = rotated.state;
    expect(state.player.mana).toBe(2);
    expect(state.player.board.pieces.find((p) => p.instanceId === "elbowC")?.rotation).toBe(2);
    expect(cell(state, "player", 3, 1).orb).toMatchObject({ value: 16 });
    expect(cell(state, "player", 3, 1).countdown).toBe(countdownBefore);

    const r15 = stepTick(state, DEFS);
    expect(ofType(r15.events, "orb_move")).toEqual([
      expect.objectContaining({ fromX: 3, fromY: 1, toX: 3, toY: 0, dir: "N", value: 16 }),
    ]);
    expect(ofType(r15.events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", raw: 16, hpLoss: 16 }),
    ]);
    expect(r15.nextState.enemy.hp).toBe(84);
  });

  it("mega combo: keeps doubling past 16 (8 → 16 → 32 → 64) without ever locking or losing the orb", () => {
    let state = run(valveState(), 18).state; // 16 now rests in elbow A
    expect(orbValue(state, "player", 1, 1)).toBe(16);
    const r19 = stepTick(state, DEFS);
    state = r19.nextState;
    expect(ofType(r19.events, "transform")).toEqual([
      expect.objectContaining({ x: 2, y: 1, fromValue: 16, toValue: 32 }),
    ]);
    expect(ofType(r19.events, "overheat")).toEqual([]);
    const mult = cell(state, "player", 2, 1);
    expect(mult.orb).toMatchObject({ value: 32 });
    expect(mult.overheatTurns).toBe(0);
    // The doubler stays fully editable mid-combo.
    expect(canRotatePiece(state, DEFS, "dbl", 3).ok).toBe(true);
    expect(canMovePiece(state, DEFS, "dbl", 1, 3).ok).toBe(true);
    expect(canRemovePiece(state, DEFS, "dbl").ok).toBe(true);

    // One more lap: 32 → 64, still no spill, clash or lockout.
    const lap = run(state, 6);
    state = lap.state;
    expect(lap.results.flatMap((r) => ofType(r.events, "transform")).map((e) => [e.fromValue, e.toValue])).toEqual([[32, 64]]);
    for (const r of lap.results) {
      expect(ofType(r.events, "orb_spill")).toEqual([]);
      expect(ofType(r.events, "orb_clash")).toEqual([]);
      expect(ofType(r.events, "overheat")).toEqual([]);
    }
    expect(orbValue(state, "player", 2, 1)).toBe(64);

    // Step it into elbow C and open the valve: a 64-damage mega shot.
    state = run(state, 1).state;
    expect(orbValue(state, "player", 3, 1)).toBe(64);
    state = rotatePiece(state, DEFS, "elbowC", 1).state;
    const shot = stepTick(state, DEFS);
    expect(ofType(shot.events, "damage")).toEqual([expect.objectContaining({ raw: 64, hpLoss: 64 })]);
    expect(shot.nextState.enemy.hp).toBe(36);
  });
});

// ---------------------------------------------------------------------------
// Slow sinks
// ---------------------------------------------------------------------------

/** Player cryo rail at (0,1) fed by a pipe at (0,2) holding an orb of `value`. */
function playerCryo(value: number): PiecePlacementSpec[] {
  return [
    { instanceId: "cryo", defId: "cryo_rail", x: 0, y: 1, rotation: 0 },
    { instanceId: "cryofeed", defId: "straight_pipe", x: 0, y: 2, rotation: 0, initialOrbs: [{ cellIndex: 0, value }] },
  ];
}

describe("slow sinks", () => {
  it("player cryo pierces EVERY occupied enemy tile in its column, front to back (no armor → piercedThrough)", () => {
    const state = makeState({
      player: playerCryo(2),
      enemy: [
        { instanceId: "back", defId: "enemy_conduit", x: 0, y: 1, rotation: 0 },
        { instanceId: "front", defId: "enemy_conduit", x: 0, y: 3, rotation: 0 },
        { instanceId: "other", defId: "enemy_conduit", x: 1, y: 4, rotation: 0 },
      ],
    });
    const { nextState, events } = stepTick(state, DEFS);
    const beam = { sourceSide: "player", targetSide: "enemy", fromX: 0, fromY: 1, duration: 1, orbValue: 2, piercedThrough: true };
    expect(ofType(events, "slow_hit")).toEqual([
      { type: "slow_hit", ...beam, targetX: 0, targetY: 3 },
      { type: "slow_hit", ...beam, targetX: 0, targetY: 1 },
    ]);
    expect(ofType(events, "slow_hit").some((e) => e.stoppedByArmor)).toBe(false);
    // Newly frozen cells do not decay on the tick they were frozen.
    expect(cell(nextState, "enemy", 0, 3).frozenTurns).toBe(1);
    expect(cell(nextState, "enemy", 0, 1).frozenTurns).toBe(1);
    expect(cell(nextState, "enemy", 1, 4).frozenTurns).toBe(0);
    const after = stepTick(nextState, DEFS).nextState;
    expect(cell(after, "enemy", 0, 3).frozenTurns).toBe(0);
    expect(cell(after, "enemy", 0, 1).frozenTurns).toBe(0);
  });

  it("enemy cryo pierces EVERY occupied player tile in its column, front to back", () => {
    const state = makeState({
      player: [
        at("core", "pulse_core", 2, 4),
        at("pipe", "straight_pipe", 2, 2),
        at("cannon", "rail_cannon", 2, 0),
        at("side", "straight_pipe", 3, 0),
      ],
      enemy: [primed("feed", "enemy_conduit", 2, 3, 4), at("cryo", "enemy_cryo", 2, 4)],
    });
    const { nextState, events } = stepTick(state, DEFS);
    expect(ofType(events, "slow_hit").map((e) => [e.targetX, e.targetY, e.duration, e.piercedThrough, e.stoppedByArmor])).toEqual([
      [2, 0, 2, true, undefined],
      [2, 2, 2, true, undefined],
      [2, 4, 2, true, undefined],
    ]);
    for (const y of [0, 2, 4]) expect(cell(nextState, "player", 2, y).frozenTurns).toBe(2);
    expect(cell(nextState, "player", 3, 0).frozenTurns).toBe(0);
  });

  it("an Armor Block freezes in the beam's place (stoppedByArmor) and shields every tile behind it", () => {
    const state = makeState({
      player: playerCryo(2),
      enemy: [
        { instanceId: "back", defId: "enemy_conduit", x: 0, y: 0, rotation: 0 },
        { instanceId: "core", defId: "enemy_emitter", x: 0, y: 2, rotation: 0 },
        { instanceId: "armor", defId: "enemy_spacer", x: 0, y: 3, rotation: 0 },
        { instanceId: "front", defId: "enemy_conduit", x: 0, y: 4, rotation: 0 },
      ],
    });
    const { nextState, events } = stepTick(state, DEFS);
    expect(ofType(events, "slow_hit").map((e) => [e.targetX, e.targetY, e.stoppedByArmor, e.piercedThrough])).toEqual([
      [0, 4, undefined, undefined],
      [0, 3, true, undefined],
    ]);
    // Zero hits behind the armor: the core and the back conduit stay live.
    expect(cell(nextState, "enemy", 0, 4).frozenTurns).toBe(1);
    expect(cell(nextState, "enemy", 0, 3).frozenTurns).toBe(1);
    expect(cell(nextState, "enemy", 0, 2).frozenTurns).toBe(0);
    expect(cell(nextState, "enemy", 0, 0).frozenTurns).toBe(0);
    expect(ofType(events, "produce").some((e) => e.side === "enemy" && e.x === 0 && e.y === 2)).toBe(true);

    // A player Armor Block on the front row soaks a rival beam alone.
    const decoy = stepTick(
      makeState({
        player: [at("armor", "armor_block", 1, 0), at("cannon", "rail_cannon", 1, 1), at("core", "pulse_core", 1, 3)],
        enemy: [primed("feed", "enemy_conduit", 1, 3, 2), at("cryo", "enemy_cryo", 1, 4)],
      }),
      DEFS,
    );
    expect(ofType(decoy.events, "slow_hit")).toEqual([
      expect.objectContaining({ sourceSide: "enemy", targetX: 1, targetY: 0, stoppedByArmor: true }),
    ]);
    expect(cell(decoy.nextState, "player", 1, 1).frozenTurns).toBe(0);
    expect(cell(decoy.nextState, "player", 1, 3).frozenTurns).toBe(0);
  });

  it("an Armor Block stops a rival beam and keeps a Doubler, Combiner and core behind it live", () => {
    const setup = (withArmor: boolean) =>
      makeState({
        player: [
          ...(withArmor ? [at("armor", "armor_block", 1, 0)] : []),
          at("dbl", "doubler", 1, 1),
          at("join", "combiner", 1, 2),
          { instanceId: "core", defId: "pulse_core", x: 1, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        ],
        enemy: [primed("feed", "enemy_conduit", 1, 3, 4), at("cryo", "enemy_cryo", 1, 4)],
      });
    const r = stepTick(setup(true), DEFS);
    expect(ofType(r.events, "slow_hit")).toEqual([
      {
        type: "slow_hit",
        sourceSide: "enemy",
        targetSide: "player",
        fromX: 1,
        fromY: 4,
        targetX: 1,
        targetY: 0,
        duration: 2,
        orbValue: 4,
        stoppedByArmor: true,
      },
    ]);
    expect(cell(r.nextState, "player", 1, 0).frozenTurns).toBe(2);
    for (const y of [1, 2, 3]) expect(cell(r.nextState, "player", 1, y).frozenTurns).toBe(0);
    // The engine behind the Armor Block keeps running: the core's 2 is doubled at (1,1).
    const after = run(r.nextState, 2);
    expect(after.results.flatMap((x) => ofType(x.events, "transform")).map((t) => [t.x, t.y, t.toValue])).toEqual([[1, 1, 4]]);
    // Without the Armor Block, the very same beam pierces the whole lane.
    const bare = stepTick(setup(false), DEFS);
    expect(ofType(bare.events, "slow_hit").map((e) => [e.targetY, e.piercedThrough])).toEqual([
      [1, true],
      [2, true],
      [3, true],
    ]);
  });

  it("freezes for 2 turns at value >= 4 and misses an empty column", () => {
    const hit = stepTick(
      makeState({ player: playerCryo(4), enemy: [{ instanceId: "t", defId: "enemy_conduit", x: 0, y: 0, rotation: 0 }] }),
      DEFS,
    );
    expect(ofType(hit.events, "slow_hit")[0]).toMatchObject({ targetX: 0, targetY: 0, duration: 2 });
    expect(cell(hit.nextState, "enemy", 0, 0).frozenTurns).toBe(2);

    const miss = stepTick(makeState({ player: playerCryo(4), enemy: [{ instanceId: "t", defId: "enemy_conduit", x: 1, y: 4, rotation: 0 }] }), DEFS);
    expect(ofType(miss.events, "slow_miss")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", column: 0 }),
    ]);
  });

  it("enemy cryo fires down and is stopped by an Armor Block; a frozen multi-tile piece cannot rotate", () => {
    const state = makeState({
      player: [at("armor", "armor_block", 1, 1), at("dbl", "doubler", 1, 2)],
      enemy: [
        { instanceId: "feed", defId: "enemy_conduit", x: 1, y: 0, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "cryo", defId: "enemy_cryo", x: 1, y: 1, rotation: 0 },
      ],
    });
    const { nextState, events } = stepTick(state, DEFS);
    expect(ofType(events, "slow_hit")).toEqual([
      expect.objectContaining({ sourceSide: "enemy", targetSide: "player", targetX: 1, targetY: 1, duration: 1, stoppedByArmor: true }),
    ]);
    expect(cell(nextState, "player", 1, 1).frozenTurns).toBe(1);
    expect(cell(nextState, "player", 1, 2).frozenTurns).toBe(0);
    // Any frozen cell on a piece locks the whole piece's actions.
    const multi = stepTick(
      makeState({
        player: [at("sg", "split_guard", 1, 2)],
        enemy: [primed("feed", "enemy_conduit", 1, 0, 2), at("cryo", "enemy_cryo", 1, 1)],
      }),
      DEFS,
    );
    expect(canRotatePiece(multi.nextState, DEFS, "sg")).toEqual({ ok: false, reason: "Piece is frozen" });
  });

  it("a frozen tile skips its tick, holds its orb, and clashes with the next arrival", () => {
    // The feed lane runs down column 1 (out of the beam) and turns West into the front tile (0,3):
    // a merge pipe rotated 180° (inputs E & W → out S).
    const state = makeState({
      player: playerCryo(4),
      enemy: [
        { instanceId: "emit", defId: "enemy_emitter", x: 1, y: 2, rotation: 0 },
        { instanceId: "turn", defId: "enemy_elbow", x: 1, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "front", defId: "merge_pipe", x: 0, y: 3, rotation: 2 },
      ],
    });
    // Tick 1: the 3-orb enters (0,3) as the player's cryo freezes it for 2 → it is caught.
    const r1 = stepTick(state, DEFS);
    let s = r1.nextState;
    expect(ofType(r1.events, "slow_hit")).toEqual([
      expect.objectContaining({ targetX: 0, targetY: 3, duration: 2, piercedThrough: true }),
    ]);
    expect(orbValue(s, "enemy", 0, 3)).toBe(3);
    expect(cell(s, "enemy", 0, 3).frozenTurns).toBe(2);
    // Tick 2: frozen → the orb does not move; the emitter's 2 rounds the corner.
    const r2 = stepTick(s, DEFS);
    s = r2.nextState;
    expect(ofType(r2.events, "orb_move").some((e) => e.fromX === 0 && e.fromY === 3)).toBe(false);
    expect(orbValue(s, "enemy", 0, 3)).toBe(3);
    expect(orbValue(s, "enemy", 1, 3)).toBe(2);
    expect(cell(s, "enemy", 0, 3).frozenTurns).toBe(1);
    // Tick 3: the emitter's orb enters the still-frozen, occupied tile → clash.
    const r3 = stepTick(s, DEFS);
    s = r3.nextState;
    expect(ofType(r3.events, "orb_clash")).toEqual([
      expect.objectContaining({ side: "enemy", x: 0, y: 3, cancelledValues: [3, 2] }),
    ]);
    expect(orbValue(s, "enemy", 0, 3)).toBeNull();
    expect(cell(s, "enemy", 0, 3).frozenTurns).toBe(0);
  });

  it("frozen sinks hold incoming orbs until thaw and frozen producers skip their countdown", () => {
    const state = makeState({
      player: [
        { instanceId: "core", defId: "pulse_core", x: 3, y: 0, rotation: 0 },
        // Fed from column 1 (out of the column-2 beam) through the cannon's rotated W input.
        { instanceId: "feed", defId: "straight_pipe", x: 1, y: 0, rotation: 1, initialOrbs: [{ cellIndex: 0, value: 5 }] },
        { instanceId: "cannon", defId: "rail_cannon", x: 2, y: 0, rotation: 1 },
      ],
      enemy: [
        { instanceId: "e1", defId: "enemy_conduit", x: 2, y: 0, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "c1", defId: "enemy_cryo", x: 2, y: 1, rotation: 0 },
        { instanceId: "e2", defId: "enemy_conduit", x: 3, y: 0, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "c2", defId: "enemy_cryo", x: 3, y: 1, rotation: 0 },
      ],
    });
    // Tick 1: player's 5 hits the cannon (not yet frozen); both enemy cryos freeze for 2.
    const r1 = stepTick(state, DEFS);
    expect(ofType(r1.events, "damage")[0]).toMatchObject({ raw: 5 });
    const s1 = r1.nextState;
    expect(cell(s1, "player", 2, 0).frozenTurns).toBe(2);
    expect(cell(s1, "player", 3, 0).frozenTurns).toBe(2);
    const coreCountdown = cell(s1, "player", 3, 0).countdown;
    // Tick 2: send an orb into the frozen cannon → moves in and is held (no orb_blocked, no damage yet).
    const s1b = setPlayerOrb(s1, "feed", 6);
    const r2 = stepTick(s1b, DEFS);
    expect(ofType(r2.events, "orb_blocked")).toEqual([]);
    expect(ofType(r2.events, "orb_move")).toContainEqual(
      expect.objectContaining({ side: "player", fromX: 1, fromY: 0, toX: 2, toY: 0, value: 6 }),
    );
    expect(ofType(r2.events, "damage")).toHaveLength(0);
    expect(orbValue(r2.nextState, "player", 2, 0)).toBe(6);
    expect(cell(r2.nextState, "player", 2, 0).frozenTurns).toBe(1);
    expect(cell(r2.nextState, "player", 3, 0).countdown).toBe(coreCountdown);
    expect(ofType(r2.events, "produce")).toHaveLength(0);

    // Tick 3: still frozen (1 → 0) — held orb waits on the cannon, does not fire yet.
    const r3 = stepTick(r2.nextState, DEFS);
    expect(ofType(r3.events, "damage")).toHaveLength(0);
    expect(orbValue(r3.nextState, "player", 2, 0)).toBe(6);
    expect(cell(r3.nextState, "player", 2, 0).frozenTurns).toBe(0);

    // Tick 4 (thaw tick): cannon fires the held 6 automatically and clears its slot.
    const r4 = stepTick(r3.nextState, DEFS);
    expect(ofType(r4.events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "player", x: 2, y: 0, raw: 6 }),
    ]);
    expect(orbValue(r4.nextState, "player", 2, 0)).toBeNull();
  });

  it("frozen Cannon is strictly single-fire on thaw: clashes if a fresh orb arrives while frozen or on thaw, fires cleanly on cadence 2+", () => {
    // Scenario A: second orb arrives while Cannon is still frozen → orb_clash cancels both.
    let sClash = makeState({
      player: [
        primed("feed", "straight_pipe", 2, 3, 6),
        at("cannon", "rail_cannon", 2, 2),
      ],
    });
    sClash = patchPlayerCell(sClash, "cannon", { frozenTurns: 2 });
    const a1 = stepTick(sClash, DEFS);
    expect(orbValue(a1.nextState, "player", 2, 2)).toBe(6);
    expect(cell(a1.nextState, "player", 2, 2).frozenTurns).toBe(1);
    expect(ofType(a1.events, "damage")).toHaveLength(0);

    // Send a second orb while still frozen (frozenTurns = 1).
    const a2 = stepTick(setPlayerOrb(a1.nextState, "feed", 3), DEFS);
    expect(ofType(a2.events, "orb_clash")).toEqual([
      expect.objectContaining({ side: "player", x: 2, y: 2, cancelledValues: [6, 3] }),
    ]);
    expect(ofType(a2.events, "damage")).toHaveLength(0);
    expect(orbValue(a2.nextState, "player", 2, 2)).toBeNull();
    // On the next (thaw) tick nothing remains to fire.
    const a3 = stepTick(a2.nextState, DEFS);
    expect(ofType(a3.events, "damage")).toHaveLength(0);

    // Scenario B: second orb arrives ON the thaw tick while held orb 6 is still occupying Cannon →
    // single-fire rule: orb_clash cancels both rather than firing one Cannon twice in one tick!
    let sThawClash = makeState({
      player: [
        primed("feed", "straight_pipe", 2, 3, 6),
        at("cannon", "rail_cannon", 2, 2),
      ],
    });
    sThawClash = patchPlayerCell(sThawClash, "cannon", { frozenTurns: 1 });
    const b1 = stepTick(sThawClash, DEFS);
    expect(orbValue(b1.nextState, "player", 2, 2)).toBe(6);
    expect(cell(b1.nextState, "player", 2, 2).frozenTurns).toBe(0);
    expect(ofType(b1.events, "damage")).toHaveLength(0);

    // Thaw tick: cannon holds 6 (frozenTurns 0), while a fresh 3 arrives from feed → clash!
    const b2 = stepTick(setPlayerOrb(b1.nextState, "feed", 3), DEFS);
    expect(ofType(b2.events, "orb_clash")).toEqual([
      expect.objectContaining({ side: "player", x: 2, y: 2, cancelledValues: [6, 3] }),
    ]);
    expect(ofType(b2.events, "damage")).toEqual([]);
    expect(b2.delta.playerRawDamageDealt).toBe(0);
    expect(orbValue(b2.nextState, "player", 2, 2)).toBeNull();

    // Scenario C: cadence-2+ (no fresh orb arrives on the thaw tick) → held 6 fires cleanly once,
    // then a fresh 3 arriving the next tick fires cleanly too.
    const c2 = stepTick(b1.nextState, DEFS);
    expect(ofType(c2.events, "orb_clash")).toEqual([]);
    expect(ofType(c2.events, "damage").map((e) => e.raw)).toEqual([6]);
    expect(orbValue(c2.nextState, "player", 2, 2)).toBeNull();

    const c3 = stepTick(setPlayerOrb(c2.nextState, "feed", 3), DEFS);
    expect(ofType(c3.events, "damage").map((e) => e.raw)).toEqual([3]);
    expect(orbValue(c3.nextState, "player", 2, 2)).toBeNull();
  });

  it("frozen Aegis Clamp and frozen Cryo Rail hold their orb while frozen and fire cleanly on thaw", () => {
    let state = makeState({
      player: [
        primed("feed-shd", "straight_pipe", 1, 3, 4),
        at("clamp", "aegis_clamp", 1, 2),
        primed("feed-cryo", "straight_pipe", 3, 3, 5),
        at("cryo", "cryo_rail", 3, 2),
      ],
      enemy: [at("e-pipe", "enemy_conduit", 3, 4)],
    });
    state = patchPlayerCell(state, "clamp", { frozenTurns: 1 });
    state = patchPlayerCell(state, "cryo", { frozenTurns: 1 });

    // Tick 1 (frozen): both orbs move in and pause on the frozen sinks.
    const r1 = stepTick(state, DEFS);
    expect(ofType(r1.events, "orb_blocked")).toEqual([]);
    expect(ofType(r1.events, "shield")).toEqual([]);
    expect(ofType(r1.events, "slow_hit")).toEqual([]);
    expect(orbValue(r1.nextState, "player", 1, 2)).toBe(4);
    expect(orbValue(r1.nextState, "player", 3, 2)).toBe(5);
    expect(cell(r1.nextState, "player", 1, 2).frozenTurns).toBe(0);
    expect(cell(r1.nextState, "player", 3, 2).frozenTurns).toBe(0);
    expect(cell(r1.nextState, "enemy", 3, 4).frozenTurns).toBe(0);

    // Tick 2 (thaw): both fire cleanly!
    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "shield")).toEqual([
      expect.objectContaining({ side: "player", x: 1, y: 2, value: 4, totalShield: 4 }),
    ]);
    expect(r2.nextState.player.shield).toBe(4);
    expect(ofType(r2.events, "slow_hit")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", fromX: 3, fromY: 2, targetX: 3, targetY: 4, duration: 2, orbValue: 5 }),
    ]);
    expect(cell(r2.nextState, "enemy", 3, 4).frozenTurns).toBe(2);
    expect(orbValue(r2.nextState, "player", 1, 2)).toBeNull();
    expect(orbValue(r2.nextState, "player", 3, 2)).toBeNull();
  });

  it("uniform end-of-tick Cryo: Booster, Doubler, Producer, and Retaliation Core finish Tick T normally, then freeze for exact d ticks", () => {
    const verifyForDuration = (cryoOrbValue: number, expectedFreeze: 1 | 2) => {
      // Column 1: Booster (+2), fed from col 0 via rotated booster (W -> E).
      // Column 2: Doubler (2x), fed from col 3 via rotated doubler (E -> W) — wait: keep feeds out of beam cols!
      // Instead, test each tile in its own column fed from an adjacent non-frozen column:
      //   Col 0: Booster (rot 1: W->E? No, rot 3: E->W, fed from col 1 pipe? Keep it super clean:
      //          feed at (1, 1) rot 3 (out W) → Booster at (0, 1) rot 3 (in E → out W)
      //          feed at (1, 3) rot 1 (out E) → Doubler at (2, 3) rot 1 (in W → out E)
      //          Pulse Core at (3, 4) (countdown = 1 → produces on Tick 1)
      //          Retaliation Core at (4, 4) (enemy cannon hits player for 3 on Tick 1 → reacts on Tick 1!)
      // Enemy fires Cryo down cols 0, 2, 3, 4 on Tick 1 (with `cryoOrbValue`), and cannon in col 1 (deals 3 dmg).
      let state = makeState({
        player: [
          at("boost", "booster_coil", 0, 1, 3), // in E, out W
          primed("f-boost", "straight_pipe", 1, 1, 3, 3), // out W → (0,1)
          primed("f-dbl", "straight_pipe", 1, 3, 3, 1), // out E → (2,3)
          at("dbl", "doubler", 2, 3, 1), // in W, out E
          at("core", "pulse_core", 3, 4, 0),
          at("ret", "retaliation_core", 4, 4, 0),
        ],
        enemy: [
          primed("ec0", "enemy_conduit", 0, 3, cryoOrbValue),
          at("cryo0", "enemy_cryo", 0, 4),
          primed("edmg", "enemy_conduit", 1, 3, 3),
          at("ecannon", "enemy_cannon", 1, 4),
          primed("ec2", "enemy_conduit", 2, 3, cryoOrbValue),
          at("cryo2", "enemy_cryo", 2, 4),
          primed("ec3", "enemy_conduit", 3, 3, cryoOrbValue),
          at("cryo3", "enemy_cryo", 3, 4),
          primed("ec4", "enemy_conduit", 4, 3, cryoOrbValue),
          at("cryo4", "enemy_cryo", 4, 4),
        ],
      });
      state = patchPlayerCell(state, "core", { countdown: 1 });

      // Tick 1 (impact tick): ALL four unfrozen player tiles finish Tick 1 normally, then freeze for `expectedFreeze`.
      const t1 = stepTick(state, DEFS);
      expect(ofType(t1.events, "transform")).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ side: "player", x: 0, y: 1, fromValue: 3, toValue: 5 }),
          expect.objectContaining({ side: "player", x: 2, y: 3, fromValue: 3, toValue: 6 }),
        ]),
      );
      expect(ofType(t1.events, "produce")).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ side: "player", x: 3, y: 4, value: 2 }),
          expect.objectContaining({ side: "player", x: 4, y: 4, value: 3, source: "retaliation" }),
        ]),
      );
      expect(orbValue(t1.nextState, "player", 0, 1)).toBe(5);
      expect(orbValue(t1.nextState, "player", 2, 3)).toBe(6);
      expect(orbValue(t1.nextState, "player", 3, 4)).toBe(2);
      expect(orbValue(t1.nextState, "player", 4, 4)).toBe(3);
      for (const [x, y] of [[0, 1], [2, 3], [3, 4], [4, 4]] as const) {
        expect(cell(t1.nextState, "player", x, y).frozenTurns).toBe(expectedFreeze);
      }

      // Next `expectedFreeze` ticks: ALL four tiles stay frozen — orbs do not exit, core countdown stays 2,
      // and new damage does not trigger Retaliation Core.
      let cur = t1.nextState;
      for (let f = 0; f < expectedFreeze; f++) {
        // Clear orbs on Booster & Doubler before the last frozen tick? Better: keep them resting and verify they stay frozen!
        // Also deal damage on frozen tick to verify Retaliation Core stays frozen (even if empty).
        if (f === 0) {
          cur = patchPlayerCell(cur, "ret", { orb: null });
          cell(cur, "enemy", 1, 3).orb = { id: 950 + f, value: 2 };
        }
        const rf = stepTick(cur, DEFS);
        expect(ofType(rf.events, "produce").filter((e) => e.side === "player")).toEqual([]);
        expect(orbValue(rf.nextState, "player", 0, 1)).toBe(5);
        expect(orbValue(rf.nextState, "player", 2, 3)).toBe(6);
        expect(orbValue(rf.nextState, "player", 3, 4)).toBe(2);
        expect(orbValue(rf.nextState, "player", 4, 4)).toBeNull();
        expect(cell(rf.nextState, "player", 3, 4).countdown).toBe(2);
        const rem = expectedFreeze - 1 - f;
        for (const [x, y] of [[0, 1], [2, 3], [3, 4], [4, 4]] as const) {
          expect(cell(rf.nextState, "player", x, y).frozenTurns).toBe(rem);
        }
        cur = rf.nextState;
      }

      // Tick T + 1 + d (thaw tick): ALL four tiles are active again!
      // Feed fresh 3-orbs into Booster & Doubler, and deal 4 dmg to trigger Retaliation Core.
      cur = setPlayerOrb(cur, "f-boost", 3);
      cur = setPlayerOrb(cur, "f-dbl", 3);
      cell(cur, "enemy", 1, 3).orb = { id: 999, value: 4 };
      const rThaw = stepTick(cur, DEFS);
      expect(ofType(rThaw.events, "transform")).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ side: "player", x: 0, y: 1, fromValue: 3, toValue: 5 }),
          expect.objectContaining({ side: "player", x: 2, y: 3, fromValue: 3, toValue: 6 }),
        ]),
      );
      expect(cell(rThaw.nextState, "player", 3, 4).countdown).toBe(1);
      expect(ofType(rThaw.events, "produce")).toContainEqual(
        expect.objectContaining({ side: "player", x: 4, y: 4, value: 4, source: "retaliation" }),
      );
    };

    verifyForDuration(2, 1);
    verifyForDuration(4, 2);
  });

  it("cadence-2 Pulse Core (1, 3, 5, 7) hit by Cryo on Tick 1 shifts cleanly by +1 (base) or +2 (boosted)", () => {
    const productionTicks = (cryoOrbValue: number | null, totalTicks: number): number[] => {
      let state = makeState({
        player: [at("core", "pulse_core", 2, 4)],
        enemy:
          cryoOrbValue !== null
            ? [primed("ec", "enemy_conduit", 2, 3, cryoOrbValue), at("cryo", "enemy_cryo", 2, 4)]
            : [],
      });
      state = patchPlayerCell(state, "core", { countdown: 1 });
      const ticks: number[] = [];
      for (let t = 1; t <= totalTicks; t++) {
        const res = stepTick(state, DEFS);
        if (ofType(res.events, "produce").some((e) => e.side === "player" && e.x === 2 && e.y === 4)) {
          ticks.push(t);
        }
        state = res.nextState;
      }
      return ticks;
    };

    // Baseline (no Cryo): emits on 1, 3, 5, 7
    expect(productionTicks(null, 8)).toEqual([1, 3, 5, 7]);
    // Base Cryo (d = 1) on Tick 1: still emits Tick 1, pauses Tick 2, ticks 2→1 Tick 3, emits 4, 6, 8 (+1 shift!)
    expect(productionTicks(2, 8)).toEqual([1, 4, 6, 8]);
    // Boosted Cryo (d = 2) on Tick 1: still emits Tick 1, pauses Ticks 2 & 3, ticks 2→1 Tick 4, emits 5, 7, 9 (+2 shift!)
    expect(productionTicks(4, 9)).toEqual([1, 5, 7, 9]);
  });
});

// ---------------------------------------------------------------------------
// Scripted events
// ---------------------------------------------------------------------------

describe("scripted events", () => {
  it("fire when the new turn matches, only with the encounter provided", () => {
    const encounter = makeEncounter({
      enemy: [{ instanceId: "pipe", defId: "enemy_conduit", x: 0, y: 0, rotation: 0 }],
      scripted: [
        { turn: 3, announcement: "SHIFT", action: { type: "rotate_piece", instanceId: "pipe", rotation: 1 } },
        {
          turn: 3,
          announcement: "SHIFT",
          action: { type: "place_piece", piece: { instanceId: "new", defId: "enemy_cannon", x: 4, y: 4, rotation: 0 } },
        },
        { turn: 4, announcement: "GONE", action: { type: "remove_piece", instanceId: "new" } },
      ],
    });
    let state = createCombatState(encounter, DEFS);
    const r1 = stepTick(state, DEFS, encounter);
    expect(ofType(r1.events, "script_event")).toHaveLength(0);
    const r2 = stepTick(r1.nextState, DEFS, encounter);
    expect(r2.nextState.turn).toBe(3);
    expect(ofType(r2.events, "script_event")).toEqual([
      {
        type: "script_event",
        turn: 3,
        announcement: "SHIFT",
        actions: [
          { kind: "rotate", instanceId: "pipe", defId: "enemy_conduit", x: 0, y: 0, fromRotation: 0, toRotation: 1 },
          { kind: "place", instanceId: "new", defId: "enemy_cannon", x: 4, y: 4, rotation: 0 },
        ],
      },
    ]);
    expect(r2.nextState.lastAnnouncement).toBe("SHIFT");
    expect(r2.nextState.enemy.board.pieces.map((p) => [p.instanceId, p.rotation])).toEqual([
      ["pipe", 1],
      ["new", 0],
    ]);
    expect(r2.nextState.turnStartSnapshot.enemy).toBe(r2.nextState.enemy);
    state = stepTick(r2.nextState, DEFS, encounter).nextState;
    expect(state.enemy.board.pieces.map((p) => p.instanceId)).toEqual(["pipe"]);
    expect(state.lastAnnouncement).toBe("GONE");
    // Without an encounter, scripts are skipped.
    const noScript = run(createCombatState(encounter, DEFS), 3).state;
    expect(noScript.enemy.board.pieces.map((p) => [p.instanceId, p.rotation])).toEqual([["pipe", 0]]);
  });

  it("attach spatial ScriptedChange metadata for the real encounters", () => {
    // Crucible turn 4: the standby core swings from W (rot 1) down onto the column-3 Boost Cryo (rot 0).
    const frost = simulateAhead(createCombatState(CRUCIBLE, DEFS), DEFS, CRUCIBLE, 3);
    const frostScripts = frost.flatMap((r) => ofType(r.events, "script_event"));
    expect(frostScripts).toHaveLength(1);
    expect(frostScripts[0]).toMatchObject({ turn: 4, announcement: "CRYO ARRAY SHIFT: Column C4 targeted" });
    expect(frostScripts[0].actions).toEqual([
      {
        kind: "rotate",
        instanceId: "c-standby-emitter",
        defId: "enemy_emitter",
        x: 3,
        y: 3,
        fromRotation: 1,
        toRotation: 0,
      },
    ]);

    // Metronome turn 5: one announcement, two removes + a multi-tile Boost Cannon place, grouped in order.
    const metro = simulateAhead(createCombatState(METRONOME, DEFS), DEFS, METRONOME, 4);
    const metroScripts = metro.flatMap((r) => ofType(r.events, "script_event"));
    expect(metroScripts).toHaveLength(1);
    expect(metroScripts[0].turn).toBe(5);
    expect(metroScripts[0].actions).toEqual([
      { kind: "remove", instanceId: "m-left-pipe", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
      { kind: "remove", instanceId: "m-left-cannon", defId: "enemy_cannon", x: 1, y: 2, rotation: 0 },
      { kind: "place", instanceId: "m-left-boost", defId: "enemy_boost_cannon", x: 1, y: 1, rotation: 0 },
    ]);
  });

  it("stay silent when the scripted action cannot apply", () => {
    const encounter = makeEncounter({
      enemy: [{ instanceId: "pipe", defId: "enemy_conduit", x: 0, y: 0, rotation: 0 }],
      scripted: [{ turn: 2, announcement: "PHANTOM", action: { type: "remove_piece", instanceId: "missing" } }],
    });
    const r = stepTick(createCombatState(encounter, DEFS), DEFS, encounter);
    expect(ofType(r.events, "script_event")).toHaveLength(0);
    expect(r.nextState.lastAnnouncement).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Automation primitives
// ---------------------------------------------------------------------------

describe("alternator", () => {
  // Pulse core → alternator (N: cannon, E: shield clamp rotated to take input from W).
  const setup = (): CombatState =>
    makeState({
      player: [
        { instanceId: "core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "alt", defId: "alternator_gate", x: 2, y: 3, rotation: 0 },
        { instanceId: "cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
        { instanceId: "clamp", defId: "aegis_clamp", x: 3, y: 3, rotation: 1 },
      ],
    });

  it("starts on output A and toggles to the other port after every emitted orb", () => {
    const state = setup();
    expect(cell(state, "player", 2, 3).altIndex).toBe(0);
    const { results, state: end } = run(state, 8);
    const flips = results.map((r) => ofType(r.events, "alt_flip"));
    expect(flips.map((f) => f.length)).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
    expect(flips[1][0]).toMatchObject({ side: "player", x: 2, y: 3, firedDir: "N", nextDir: "E", fromIndex: 0, toIndex: 1 });
    expect(flips[3][0]).toMatchObject({ firedDir: "E", nextDir: "N", fromIndex: 1, toIndex: 0 });
    // Exactly one departure per emitted orb — never a copy out the inactive port.
    for (const t of [1, 3, 5, 7]) {
      const moves = ofType(results[t].events, "orb_move").filter((m) => m.fromX === 2 && m.fromY === 3);
      expect(moves).toHaveLength(1);
    }
    // Ticks 2, 6 → cannon; ticks 4, 8 → shield clamp.
    const dmgTicks = results.flatMap((r, i) => (ofType(r.events, "damage").length ? [i + 1] : []));
    const shdTicks = results.flatMap((r, i) => (ofType(r.events, "shield").length ? [i + 1] : []));
    expect(dmgTicks).toEqual([2, 6]);
    expect(shdTicks).toEqual([4, 8]);
    expect(cell(end, "player", 2, 3).altIndex).toBe(0);
  });

  it("keeps its switch position through rotation and fires the rotated active port", () => {
    let state = run(setup(), 2).state; // fired N once → now aiming E
    expect(cell(state, "player", 2, 3).altIndex).toBe(1);
    const rotated = rotatePiece(state, DEFS, "alt", 1);
    if (!rotated.ok) throw new Error(rotated.reason);
    state = rotated.state;
    expect(cell(state, "player", 2, 3).altIndex).toBe(1);
    // Rotation 1: outputs [N, E] → world [E, S]. Index 1 → South.
    state = patchPlayerCell(state, "alt", { orb: { id: 900, value: 7 } });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "alt_flip")[0]).toMatchObject({ orbId: 900, firedDir: "S", nextDir: "E", toIndex: 0 });
    const moves = ofType(r.events, "orb_move").filter((m) => m.orbId === 900);
    expect(moves).toEqual([]); // (2,4) is the core: no input on that side → spill
    expect(ofType(r.events, "orb_spill").find((e) => e.orbId === 900)).toMatchObject({ dir: "S", reason: "port_mismatch" });
  });

  it("does not fire or flip while frozen", () => {
    let state = setup();
    state = patchPlayerCell(state, "alt", { orb: { id: 901, value: 2 }, frozenTurns: 2 });
    state = patchPlayerCell(state, "core", { orb: null });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "alt_flip")).toEqual([]);
    expect(cell(r.nextState, "player", 2, 3)).toMatchObject({ altIndex: 0, orb: { id: 901, value: 2 } });
  });
});

describe("splitter", () => {
  // Splitter (out W → cannon facing E, out E → clamp facing W). Both outputs get ⌈v/2⌉.
  const setup = (rotation: 0 | 2 = 0): CombatState =>
    makeState({
      player: [
        { instanceId: "split", defId: "splitter_wedge", x: 2, y: 2, rotation },
        { instanceId: "cannon", defId: "rail_cannon", x: 1, y: 2, rotation: 3 },
        { instanceId: "clamp", defId: "aegis_clamp", x: 3, y: 2, rotation: 1 },
      ],
    });

  it("splits v into ⌈v/2⌉ out BOTH outputs with two distinct orb ids", () => {
    const state = patchPlayerCell(setup(), "split", { orb: { id: 500, value: 5 } });
    const r = stepTick({ ...state, nextOrbId: 600 }, DEFS);
    const [split] = ofType(r.events, "split");
    expect(split).toEqual({
      type: "split",
      side: "player",
      x: 2,
      y: 2,
      orbId: 500,
      secondaryOrbId: 600,
      inputValue: 5,
      primaryValue: 3,
      secondaryValue: 3,
      primaryDir: "W",
      secondaryDir: "E",
    });
    const moves = ofType(r.events, "orb_move");
    expect(moves.map((m) => [m.orbId, m.value, m.dir])).toEqual([
      [500, 3, "W"],
      [600, 3, "E"],
    ]);
    expect(ofType(r.events, "damage")[0]).toMatchObject({ raw: 3 });
    expect(ofType(r.events, "shield")[0]).toMatchObject({ value: 3 });
    expect(r.nextState.nextOrbId).toBe(601);
  });

  it.each([
    [1, 1, 1],
    [2, 1, 1],
    [3, 2, 2],
    [4, 2, 2],
    [5, 3, 3],
    [6, 3, 3],
    [7, 4, 4],
  ])("splits %i into %i + %i (symmetric round-up)", (value, high, low) => {
    const r = stepTick(patchPlayerCell(setup(), "split", { orb: { id: 500, value } }), DEFS);
    expect(ofType(r.events, "split")[0]).toMatchObject({ primaryValue: high, secondaryValue: low });
  });

  it("splits a 1-orb into 1 + 1 out both ports", () => {
    const state = patchPlayerCell(setup(), "split", { orb: { id: 500, value: 1 } });
    const r = stepTick({ ...state, nextOrbId: 600 }, DEFS);
    expect(ofType(r.events, "split")[0]).toMatchObject({
      inputValue: 1,
      primaryValue: 1,
      secondaryValue: 1,
      orbId: 500,
      secondaryOrbId: 600,
    });
    expect(ofType(r.events, "orb_move").map((m) => [m.orbId, m.value, m.dir])).toEqual([
      [500, 1, "W"],
      [600, 1, "E"],
    ]);
    expect(ofType(r.events, "damage")[0]).toMatchObject({ raw: 1 });
    expect(ofType(r.events, "shield")[0]).toMatchObject({ value: 1 });
  });

  it("holds a single orb at rest and redirects both halves when rotated mid-flight", () => {
    // Rotation 2: input N, primary E, secondary W.
    const r = stepTick(patchPlayerCell(setup(2), "split", { orb: { id: 500, value: 5 } }), DEFS);
    expect(ofType(r.events, "split")[0]).toMatchObject({ primaryDir: "E", secondaryDir: "W" });
    expect(ofType(r.events, "shield")[0]).toMatchObject({ value: 3 });
    expect(ofType(r.events, "damage")[0]).toMatchObject({ raw: 3 });
  });

  it("catches arriving orbs whole (the split happens on emit)", () => {
    const state = makeState({
      player: [
        { instanceId: "pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 6 }] },
        { instanceId: "split", defId: "splitter_wedge", x: 2, y: 2, rotation: 0 },
      ],
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "split")).toEqual([]);
    expect(orbValue(r.nextState, "player", 2, 2)).toBe(6);
  });
});

describe("crossover", () => {
  // Lane A: pipe (2,3) → X (2,2) → cannon (2,1). Lane B: elbow (1,2) → X (2,2) → clamp (3,2).
  const setup = (a: number | null, b: number | null): CombatState =>
    makeState({
      player: [
        {
          instanceId: "pipe",
          defId: "straight_pipe",
          x: 2,
          y: 3,
          rotation: 0,
          ...(a !== null ? { initialOrbs: [{ cellIndex: 0, value: a }] } : {}),
        },
        {
          instanceId: "elbow",
          defId: "elbow_pipe",
          x: 1,
          y: 2,
          rotation: 0,
          ...(b !== null ? { initialOrbs: [{ cellIndex: 0, value: b }] } : {}),
        },
        { instanceId: "x", defId: "crossover_bridge", x: 2, y: 2, rotation: 0 },
        { instanceId: "cannon", defId: "rail_cannon", x: 2, y: 1, rotation: 0 },
        { instanceId: "clamp", defId: "aegis_clamp", x: 3, y: 2, rotation: 1 },
      ],
    });

  it("carries two simultaneous orthogonal orbs without clashing", () => {
    const { results, state } = run(setup(3, 5), 2);
    expect(ofType(results[0].events, "orb_clash")).toEqual([]);
    const mid = results[0].nextState;
    expect(cell(mid, "player", 2, 2).orb?.value).toBe(3);
    expect(cell(mid, "player", 2, 2).secondaryOrb?.value).toBe(5);
    // Tick 2: lane A exits N into the cannon, lane B exits E into the clamp.
    const moves = ofType(results[1].events, "orb_move").filter((m) => m.fromX === 2 && m.fromY === 2);
    expect(moves.map((m) => [m.value, m.dir])).toEqual([
      [3, "N"],
      [5, "E"],
    ]);
    expect(ofType(results[1].events, "damage")[0]).toMatchObject({ raw: 3 });
    expect(ofType(results[1].events, "shield")[0]).toMatchObject({ value: 5 });
    expect(cell(state, "player", 2, 2)).toMatchObject({ orb: null, secondaryOrb: null });
  });

  it("collides orbs on the SAME lane while the other lane passes cleanly", () => {
    let state = setup(3, 5);
    // Frozen crossover already holding a lane-A orb: the incoming A orb clashes, B is caught.
    state = patchPlayerCell(state, "x", { orb: { id: 700, value: 9 }, frozenTurns: 2 });
    const r = stepTick(state, DEFS);
    const clashes = ofType(r.events, "orb_clash");
    expect(clashes).toEqual([{ type: "orb_clash", side: "player", x: 2, y: 2, cancelledValues: [9, 3], lane: "A" }]);
    expect(cell(r.nextState, "player", 2, 2)).toMatchObject({ orb: null, secondaryOrb: { value: 5 } });
  });

  it("follows its rotation: lanes re-map and wrong-side entries spill", () => {
    // Rotation 1: lane A W → E, lane B N → S. The pipe from the south now hits lane B's output side.
    const state = makeState({
      player: [
        { instanceId: "pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "elbow", defId: "elbow_pipe", x: 1, y: 2, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 6 }] },
        { instanceId: "x", defId: "crossover_bridge", x: 2, y: 2, rotation: 1 },
      ],
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "orb_spill").map((e) => [e.value, e.reason])).toEqual([[4, "port_mismatch"]]);
    // The W entry is now lane A (the main `orb` slot).
    expect(cell(r.nextState, "player", 2, 2)).toMatchObject({ orb: { value: 6 }, secondaryOrb: null });
  });

  it("is frozen as a whole: both lanes hold their orbs", () => {
    let state = setup(null, null);
    state = patchPlayerCell(state, "x", { orb: { id: 1, value: 2 }, secondaryOrb: { id: 2, value: 3 }, frozenTurns: 1 });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "orb_move")).toEqual([]);
    expect(cell(r.nextState, "player", 2, 2)).toMatchObject({ orb: { value: 2 }, secondaryOrb: { value: 3 } });
    // Thawed on the next tick: both lanes depart.
    const r2 = stepTick(r.nextState, DEFS);
    expect(ofType(r2.events, "orb_move").map((m) => m.dir)).toEqual(["N", "E"]);
  });
});

describe("adder", () => {
  it("adds +2 to every orb without ever overheating", () => {
    const state = makeState({
      player: [
        { instanceId: "pipe", defId: "straight_pipe", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 16 }] },
        { instanceId: "boost", defId: "booster_coil", x: 2, y: 3, rotation: 0 },
        { instanceId: "boost2", defId: "booster_coil", x: 2, y: 2, rotation: 0 },
        { instanceId: "cannon", defId: "rail_cannon", x: 2, y: 1, rotation: 0 },
      ],
    });
    const { results, state: end } = run(state, 3);
    expect(ofType(results[0].events, "transform")[0]).toMatchObject({ x: 2, y: 3, fromValue: 16, toValue: 18 });
    expect(ofType(results[1].events, "transform")[0]).toMatchObject({ x: 2, y: 2, fromValue: 18, toValue: 20 });
    expect(results.flatMap((r) => ofType(r.events, "overheat"))).toEqual([]);
    expect(ofType(results[2].events, "damage")[0]).toMatchObject({ raw: 20 });
    expect(cell(end, "player", 2, 3).overheatTurns).toBe(0);
  });

  it("boost_elbow boosts +2 straight through and bends 90° east (or west when flipped)", () => {
    const state = makeState({
      player: [
        { instanceId: "pipe", defId: "straight_pipe", x: 1, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "be", defId: "boost_elbow", x: 1, y: 3, rotation: 0 },
        { instanceId: "cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 1 },
      ],
    });
    const { results } = run(state, 3);
    expect(ofType(results[0].events, "transform")[0]).toMatchObject({ toValue: 5 });
    expect(ofType(results[2].events, "damage")[0]).toMatchObject({ x: 2, y: 2, raw: 5 });
  });

  it("a frozen adder catches the orb untouched", () => {
    let state = makeState({
      player: [
        { instanceId: "pipe", defId: "straight_pipe", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "boost", defId: "booster_coil", x: 2, y: 3, rotation: 0 },
      ],
    });
    state = patchPlayerCell(state, "boost", { frozenTurns: 2 });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "transform")).toEqual([]);
    expect(orbValue(r.nextState, "player", 2, 3)).toBe(3);
  });
});

describe("t_regulator", () => {
  it("welds an alternator to a shield sink: every second orb shields automatically", () => {
    const state = makeState({
      player: [
        { instanceId: "core", defId: "pulse_core", x: 1, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "treg", defId: "t_regulator", x: 1, y: 3, rotation: 0 },
        { instanceId: "cannon", defId: "rail_cannon", x: 1, y: 2, rotation: 0 },
      ],
    });
    const { results } = run(state, 4);
    expect(ofType(results[1].events, "damage")).toHaveLength(1);
    expect(ofType(results[3].events, "shield")[0]).toMatchObject({ x: 2, y: 3, value: 2 });
  });
});

// ---------------------------------------------------------------------------
// Board shapes & obstacles
// ---------------------------------------------------------------------------

describe("non-square boards & blocked cells", () => {
  it.each([
    [6, 4],
    [4, 6],
    [6, 5],
  ])("respects %i×%i bounds for orbs and cryo targeting", (width, height) => {
    const state = makeState({
      width,
      height,
      player: [
        // East edge pipe turning east → spills out of bounds.
        { instanceId: "edge", defId: "elbow_pipe", x: width - 1, y: height - 1, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        // Cryo on the last column, fed by a pipe.
        { instanceId: "feed", defId: "straight_pipe", x: width - 1, y: 1, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "cryo", defId: "cryo_rail", x: width - 1, y: 0, rotation: 0 },
      ],
      enemy: [
        { instanceId: "back", defId: "enemy_conduit", x: width - 1, y: 0, rotation: 0 },
        { instanceId: "front", defId: "enemy_spacer", x: width - 1, y: height - 1, rotation: 0 },
      ],
    });
    expect(state.player.board).toMatchObject({ width, height });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "orb_spill")).toEqual([
      expect.objectContaining({ fromX: width - 1, fromY: height - 1, dir: "E", reason: "bounds" }),
    ]);
    // The enemy's front row is y = height - 1.
    expect(ofType(r.events, "slow_hit")[0]).toMatchObject({ targetX: width - 1, targetY: height - 1 });
  });

  it("wires encounter obstacles into both boards and rejects pieces on them", () => {
    const blocked = [{ x: 2, y: 1 }];
    const state = makeState({ width: 6, height: 4, playerBlocked: blocked, enemyBlocked: [{ x: 3, y: 2 }] });
    expect(state.player.board.blockedCells).toEqual(blocked);
    expect(state.enemy.board.blockedCells).toEqual([{ x: 3, y: 2 }]);
    expect(() =>
      makeState({
        width: 6,
        height: 4,
        playerBlocked: blocked,
        player: [{ instanceId: "p", defId: "straight_pipe", x: 2, y: 1, rotation: 0 }],
      }),
    ).toThrow(/blocked/);
    expect(() => makeState({ width: 6, height: 4, playerBlocked: [{ x: 6, y: 0 }] })).toThrow(/out of bounds/);
  });

  it("scripted placements cannot land on enemy obstacles", () => {
    const encounter = makeEncounter({
      width: 6,
      height: 4,
      enemyBlocked: [{ x: 1, y: 1 }],
      scripted: [
        {
          turn: 2,
          announcement: "BLOCKED",
          action: { type: "place_piece", piece: { instanceId: "nope", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 } },
        },
      ],
    });
    const r = stepTick(createCombatState(encounter, DEFS), DEFS, encounter);
    expect(ofType(r.events, "script_event")).toEqual([]);
    expect(r.nextState.enemy.board.pieces).toEqual([]);
    expect(r.nextState.enemy.board.blockedCells).toEqual([{ x: 1, y: 1 }]);
  });

  it("orbs flowing into an obstacle spill as empty", () => {
    const state = makeState({
      width: 6,
      height: 4,
      playerBlocked: [{ x: 2, y: 1 }],
      player: [{ instanceId: "p", defId: "straight_pipe", x: 2, y: 2, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] }],
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "orb_spill")[0]).toMatchObject({ reason: "empty", dir: "N" });
  });
});

// ---------------------------------------------------------------------------
// Automation primitives (Wave 1)
// ---------------------------------------------------------------------------

const primed = (instanceId: string, defId: string, x: number, y: number, value: number, rotation: 0 | 1 | 2 | 3 = 0): PiecePlacementSpec => ({
  instanceId,
  defId,
  x,
  y,
  rotation,
  initialOrbs: [{ cellIndex: 0, value }],
});
const at = (instanceId: string, defId: string, x: number, y: number, rotation: 0 | 1 | 2 | 3 = 0): PiecePlacementSpec => ({
  instanceId,
  defId,
  x,
  y,
  rotation,
});
/** Rival lane: a primed conduit at (x, 3) feeding a cannon on the rival front row (x, 4) → hits on tick 1. */
const rivalShot = (x: number, value: number): PiecePlacementSpec[] => [
  primed(`r-pipe-${x}`, "enemy_conduit", x, 3, value),
  at(`r-cannon-${x}`, "enemy_cannon", x, 4),
];
const ticksOf = (results: TickResult[], pred: (e: TickEvent) => boolean) =>
  results.flatMap((r, i) => (r.events.some(pred) ? [i + 1] : []));

describe("mana_sink (Dynamo)", () => {
  it("consumes any orb and grants +1 bonus mana on the next turn only", () => {
    const state = makeState({ mana: 3, player: [primed("feed", "straight_pipe", 2, 3, 3), at("dyn", "mana_sink", 2, 2)] });
    expect(state.player.bonusManaNextTurn).toBe(0);
    const r1 = stepTick(state, DEFS);
    expect(ofType(r1.events, "mana_gain")).toEqual([{ type: "mana_gain", side: "player", x: 2, y: 2, amount: 1, orbValue: 3 }]);
    expect(r1.delta.playerManaGained).toBe(1);
    expect(r1.nextState.player).toMatchObject({ mana: 4, maxMana: 3, bonusManaNextTurn: 0 });
    expect(cell(r1.nextState, "player", 2, 2).orb).toBeNull();
    // Reset after the next tick: back to the plain cap.
    const r2 = stepTick(r1.nextState, DEFS);
    expect(r2.delta.playerManaGained).toBe(0);
    expect(r2.nextState.player).toMatchObject({ mana: 3, bonusManaNextTurn: 0 });
  });

  it("stacks: two Dynamos fed on the same tick grant +2", () => {
    const state = makeState({
      mana: 3,
      player: [
        primed("feed-a", "straight_pipe", 1, 3, 1),
        at("dyn-a", "mana_sink", 1, 2),
        primed("feed-b", "straight_pipe", 3, 3, 8),
        at("dyn-b", "mana_sink", 3, 2),
      ],
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "mana_gain").map((e) => e.orbValue)).toEqual([1, 8]);
    expect(r.delta.playerManaGained).toBe(2);
    expect(r.nextState.player.mana).toBe(5);
  });

  it("is a sink: a frozen Dynamo holds the orb while frozen and grants mana on thaw (clashing if a second arrives while frozen)", () => {
    let state = makeState({ mana: 3, player: [primed("feed", "straight_pipe", 2, 3, 3), at("dyn", "mana_sink", 2, 2)] });
    state = patchPlayerCell(state, "dyn", { frozenTurns: 2 });
    // Tick 1 (frozenTurns 2 → 1): orb moves in and rests on Dynamo, no mana yet.
    const r1 = stepTick(state, DEFS);
    expect(ofType(r1.events, "orb_blocked")).toEqual([]);
    expect(ofType(r1.events, "mana_gain")).toEqual([]);
    expect(orbValue(r1.nextState, "player", 2, 2)).toBe(3);
    expect(r1.nextState.player.mana).toBe(3);

    // Branch A: second orb arriving while still frozen clashes and grants nothing.
    const rClash = stepTick(setPlayerOrb(r1.nextState, "feed", 4), DEFS);
    expect(ofType(rClash.events, "orb_clash")).toEqual([
      expect.objectContaining({ side: "player", x: 2, y: 2, cancelledValues: [3, 4] }),
    ]);
    expect(ofType(rClash.events, "mana_gain")).toEqual([]);
    expect(orbValue(rClash.nextState, "player", 2, 2)).toBeNull();

    // Branch B: wait out freeze, then Dynamo fires automatically on thaw.
    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "mana_gain")).toEqual([]);
    expect(orbValue(r2.nextState, "player", 2, 2)).toBe(3);
    expect(cell(r2.nextState, "player", 2, 2).frozenTurns).toBe(0);

    const r3 = stepTick(r2.nextState, DEFS);
    expect(ofType(r3.events, "mana_gain")).toEqual([
      expect.objectContaining({ side: "player", x: 2, y: 2, amount: 1, orbValue: 3 }),
    ]);
    expect(r3.delta.playerManaGained).toBe(1);
    expect(r3.nextState.player.mana).toBe(4);
    expect(orbValue(r3.nextState, "player", 2, 2)).toBeNull();
  });
});

describe("sync_gate", () => {
  // Gate piece at (1,2)-(2,2). Lane A: primed pipe right below (1,3). Lane B: two pipes (2,4) → (2,3).
  const setup = () =>
    makeState({
      player: [
        at("sync", "sync_gate", 1, 2),
        primed("lane-a", "straight_pipe", 1, 3, 2),
        primed("lane-b0", "straight_pipe", 2, 4, 5),
        at("lane-b1", "straight_pipe", 2, 3),
        at("cannon-a", "rail_cannon", 1, 1),
        at("cannon-b", "rail_cannon", 2, 1),
      ],
    });

  it("holds lane A until lane B arrives, then releases both together on the next tick", () => {
    const { results, state } = run(setup(), 3);
    // Tick 1: A latched. Tick 2: A still held while B latches. Tick 3: both fire.
    expect(orbValue(results[0].nextState, "player", 1, 2)).toBe(2);
    expect(orbValue(results[1].nextState, "player", 1, 2)).toBe(2);
    expect(orbValue(results[1].nextState, "player", 2, 2)).toBe(5);
    expect(ofType(results[1].events, "orb_move").filter((m) => m.fromY === 2)).toEqual([]);
    expect(ticksOf(results, (e) => e.type === "sync_release")).toEqual([3]);
    expect(ofType(results[2].events, "sync_release")[0]).toEqual({
      type: "sync_release",
      side: "player",
      instanceId: "sync",
      cells: [
        { x: 1, y: 2, value: 2 },
        { x: 2, y: 2, value: 5 },
      ],
    });
    expect(ofType(results[2].events, "damage").map((d) => [d.x, d.raw])).toEqual([
      [1, 2],
      [2, 5],
    ]);
    expect(orbValue(state, "player", 1, 2)).toBeNull();
    expect(orbValue(state, "player", 2, 2)).toBeNull();
  });

  it("clashes when a second orb arrives on an already-waiting gate", () => {
    let state = makeState({ player: [at("sync", "sync_gate", 1, 2), primed("lane-a", "straight_pipe", 1, 3, 3)] });
    state = patchPlayerCell(state, "sync", { orb: { id: 900, value: 2 } }, 0);
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "sync_release")).toEqual([]);
    expect(ofType(r.events, "orb_clash")).toEqual([{ type: "orb_clash", side: "player", x: 1, y: 2, cancelledValues: [2, 3] }]);
    expect(orbValue(r.nextState, "player", 1, 2)).toBeNull();
  });

  it("does not release while a loaded sibling is frozen", () => {
    let state = makeState({ player: [at("sync", "sync_gate", 1, 2)] });
    state = patchPlayerCell(state, "sync", { orb: { id: 900, value: 2 } }, 0);
    state = patchPlayerCell(state, "sync", { orb: { id: 901, value: 4 }, frozenTurns: 1 }, 1);
    const r1 = stepTick(state, DEFS);
    expect(ofType(r1.events, "sync_release")).toEqual([]);
    expect(orbValue(r1.nextState, "player", 1, 2)).toBe(2);
    // Thawed: both leave together on the following tick.
    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "sync_release")).toHaveLength(1);
    expect(ofType(r2.events, "orb_spill").map((e) => e.value)).toEqual([2, 4]);
  });
});

describe("resonator", () => {
  // Resonator at (2,2): wings (1,2) & (3,2), core (2,2). Cannons above all three.
  const setup = (left: number | null, right: number | null) =>
    makeState({
      player: [
        at("res", "resonator", 2, 2),
        ...(left !== null ? [primed("feed-l", "straight_pipe", 1, 3, left)] : []),
        ...(right !== null ? [primed("feed-r", "straight_pipe", 3, 3, right)] : []),
        at("c1", "rail_cannon", 1, 1),
        at("c2", "rail_cannon", 2, 1),
        at("c3", "rail_cannon", 3, 1),
      ],
    });

  it("produces the sum of both wings without consuming the wing orbs", () => {
    const r1 = stepTick(setup(2, 3), DEFS);
    const produced = ofType(r1.events, "produce");
    expect(produced).toEqual([expect.objectContaining({ side: "player", x: 2, y: 2, value: 5, source: "resonator" })]);
    expect(orbValue(r1.nextState, "player", 1, 2)).toBe(2);
    expect(orbValue(r1.nextState, "player", 3, 2)).toBe(3);
    expect(orbValue(r1.nextState, "player", 2, 2)).toBe(5);
    // Tick 2: wings carry on and the induced orb fires alongside them.
    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "damage").map((d) => [d.x, d.raw]).sort((a, b) => a[0] - b[0])).toEqual([
      [1, 2],
      [2, 5],
      [3, 3],
    ]);
    expect(ofType(r2.events, "produce")).toEqual([]);
  });

  it("resonates off a single wing and stays silent when both wings are empty", () => {
    const one = stepTick(setup(4, null), DEFS);
    expect(ofType(one.events, "produce").map((e) => e.value)).toEqual([4]);
    const { results } = run(setup(null, null), 4);
    expect(results.flatMap((r) => ofType(r.events, "produce"))).toEqual([]);
  });
});

describe("reactive producers", () => {
  it("retaliation_core emits the HP actually lost, after shields", () => {
    const state = makeState({
      player: [at("ret", "retaliation_core", 0, 3), primed("feed", "straight_pipe", 4, 3, 2), at("clamp", "aegis_clamp", 4, 2)],
      enemy: rivalShot(2, 5),
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "damage")[0]).toMatchObject({ raw: 5, blocked: 2, hpLoss: 3 });
    expect(ofType(r.events, "produce")).toEqual([
      expect.objectContaining({ side: "player", x: 0, y: 3, value: 3, source: "retaliation" }),
    ]);
    expect(orbValue(r.nextState, "player", 0, 3)).toBe(3);
  });

  it("retaliation_core stays silent when the hit is fully blocked", () => {
    const state = makeState({
      player: [at("ret", "retaliation_core", 0, 3), primed("feed", "straight_pipe", 4, 3, 3), at("clamp", "aegis_clamp", 4, 2)],
      enemy: rivalShot(2, 2),
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "damage")[0]).toMatchObject({ raw: 2, blocked: 2, hpLoss: 0 });
    expect(ofType(r.events, "produce")).toEqual([]);
  });

  it("overflow_core emits the shield left unused this tick", () => {
    const state = makeState({
      player: [at("ovf", "overflow_core", 0, 3), primed("feed", "straight_pipe", 4, 3, 5), at("clamp", "aegis_clamp", 4, 2)],
      enemy: rivalShot(2, 2),
    });
    const r = stepTick(state, DEFS);
    expect(r.delta).toMatchObject({ playerShieldGained: 5, playerDamageBlocked: 2 });
    expect(ofType(r.events, "produce")).toEqual([
      expect.objectContaining({ side: "player", x: 0, y: 3, value: 3, source: "overflow" }),
    ]);
  });

  it("overflow_core stays silent when the shield was fully consumed by damage", () => {
    const state = makeState({
      player: [at("ovf", "overflow_core", 0, 3), primed("feed", "straight_pipe", 4, 3, 2), at("clamp", "aegis_clamp", 4, 2)],
      enemy: rivalShot(2, 5),
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "produce")).toEqual([]);
  });

  it("classic producers keep emitting plain produce events (no source)", () => {
    const state = makeState({ player: [at("core", "pulse_core", 2, 4)] });
    const { results } = run(state, 2);
    expect(ofType(results[1].events, "produce")[0]).not.toHaveProperty("source");
  });

  it("freezing an enemy Retaliation Core on Tick 1 and dealing damage on Tick 2 emits reactive_suppressed with zero produce", () => {
    // Tick 1: player Cryo in col 2 freezes enemy_retaliation_core at (2, 3) for 1 turn (takes effect after Tick 1).
    //         Meanwhile a 5-orb travels along col 0 straight_pipe (0, 2) -> (0, 1) -> rail_cannon (0, 0) on Tick 2!
    const state = makeState({
      player: [
        primed("cryo-feed", "straight_pipe", 2, 1, 2),
        at("cryo", "cryo_rail", 2, 0),
        primed("dmg-feed-1", "straight_pipe", 0, 2, 5),
        at("dmg-feed-2", "straight_pipe", 0, 1),
        at("cannon", "rail_cannon", 0, 0),
      ],
      enemy: [at("e-ret", "enemy_retaliation_core", 2, 3)],
    });

    // Tick 1: Cryo hits enemy Retaliation Core at (2, 3); no damage dealt yet.
    const t1 = stepTick(state, DEFS);
    expect(ofType(t1.events, "slow_hit")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", targetX: 2, targetY: 3, duration: 1 }),
    ]);
    expect(cell(t1.nextState, "enemy", 2, 3).frozenTurns).toBe(1);
    expect(ofType(t1.events, "reactive_suppressed")).toEqual([]);
    expect(ofType(t1.events, "produce")).toEqual([]);

    // Tick 2: 5 damage lands on enemy while Retaliation Core at (2, 3) is frozen → silenced!
    const t2 = stepTick(t1.nextState, DEFS);
    expect(ofType(t2.events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", raw: 5, hpLoss: 5 }),
    ]);
    expect(ofType(t2.events, "produce")).toEqual([]);
    expect(ofType(t2.events, "reactive_suppressed")).toEqual([
      {
        type: "reactive_suppressed",
        side: "enemy",
        x: 2,
        y: 3,
        trigger: "damage_taken",
        suppressedValue: 5,
      },
    ]);
    expect(orbValue(t2.nextState, "enemy", 2, 3)).toBeNull();
    expect(cell(t2.nextState, "enemy", 2, 3).frozenTurns).toBe(0);
  });

  it("freezing an enemy Overflow Core emits reactive_suppressed (unused_shield) when rival raises unused shield", () => {
    const state = makeState({
      player: [primed("cryo-feed", "straight_pipe", 2, 1, 2), at("cryo", "cryo_rail", 2, 0)],
      enemy: [
        at("e-ovf", "enemy_overflow_core", 2, 3),
        primed("e-shd-feed-1", "enemy_conduit", 4, 2, 4),
        at("e-shd-feed-2", "enemy_conduit", 4, 3),
        at("e-shd", "enemy_barrier", 4, 4),
      ],
    });

    const t1 = stepTick(state, DEFS);
    expect(cell(t1.nextState, "enemy", 2, 3).frozenTurns).toBe(1);
    expect(ofType(t1.events, "reactive_suppressed")).toEqual([]);

    const t2 = stepTick(t1.nextState, DEFS);
    expect(t2.delta).toMatchObject({ enemyShieldGained: 4, enemyDamageBlocked: 0 });
    expect(ofType(t2.events, "produce")).toEqual([]);
    expect(ofType(t2.events, "reactive_suppressed")).toEqual([
      {
        type: "reactive_suppressed",
        side: "enemy",
        x: 2,
        y: 3,
        trigger: "unused_shield",
        suppressedValue: 4,
      },
    ]);
    expect(orbValue(t2.nextState, "enemy", 2, 3)).toBeNull();
    // Persistence validates CombatState carrying reactive_suppressed in lastTickEvents.
    const enc = makeEncounter({
      player: [primed("cryo-feed", "straight_pipe", 2, 1, 2), at("cryo", "cryo_rail", 2, 0)],
      enemy: [
        at("e-ovf", "enemy_overflow_core", 2, 3),
        primed("e-shd-feed-1", "enemy_conduit", 4, 2, 4),
        at("e-shd-feed-2", "enemy_conduit", 4, 3),
        at("e-shd", "enemy_barrier", 4, 4),
      ],
    });
    expect(validateSavedCombatState(t2.nextState, enc, DEFS)).not.toBeNull();
  });
});

describe("skimmer (Skim Pipe)", () => {
  // Skim pipe at (2,2): main N → cannon (2,1), skim E → clamp (3,2) facing W.
  const setup = (value: number) =>
    patchPlayerCell(
      makeState({ player: [at("skim", "skim_pipe", 2, 2), at("cannon", "rail_cannon", 2, 1), at("clamp", "aegis_clamp", 3, 2, 1)] }),
      "skim",
      { orb: { id: 500, value } },
    );

  it("peels a 1 out East and sends v - 1 on North", () => {
    const r = stepTick({ ...setup(5), nextOrbId: 600 }, DEFS);
    expect(ofType(r.events, "skim")).toEqual([
      {
        type: "skim",
        side: "player",
        x: 2,
        y: 2,
        orbId: 500,
        skimOrbId: 600,
        inputValue: 5,
        mainValue: 4,
        skimValue: 1,
        mainDir: "N",
        skimDir: "E",
      },
    ]);
    expect(ofType(r.events, "damage").map((d) => d.raw)).toEqual([4]);
    expect(ofType(r.events, "shield").map((s) => s.value)).toEqual([1]);
  });

  it("passes a 1-orb straight North (no 0-orb)", () => {
    const r = stepTick(setup(1), DEFS);
    expect(ofType(r.events, "skim")).toEqual([]);
    expect(ofType(r.events, "damage").map((d) => d.raw)).toEqual([1]);
    expect(ofType(r.events, "shield")).toEqual([]);
  });

  it("re-aims both outputs with its rotation", () => {
    let state = makeState({ player: [at("skim", "skim_pipe", 2, 2, 1)] });
    state = patchPlayerCell(state, "skim", { orb: { id: 500, value: 3 } });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "skim")[0]).toMatchObject({ mainDir: "E", skimDir: "S", mainValue: 2, skimValue: 1 });
  });
});

describe("portals", () => {
  it("warps an orb across the board, ignoring obstacles and tracks, and it exits next tick", () => {
    const state = makeState({
      playerBlocked: [
        { x: 2, y: 2 },
        { x: 2, y: 3 },
      ],
      player: [
        primed("feed", "straight_pipe", 0, 4, 4),
        at("in", "portal_in", 0, 3),
        at("out", "portal_out", 4, 1),
        at("cannon", "rail_cannon", 4, 0),
      ],
    });
    const r1 = stepTick(state, DEFS);
    const warp = ofType(r1.events, "portal_warp");
    expect(warp).toEqual([
      { type: "portal_warp", side: "player", orbId: warp[0].orbId, value: 4, fromX: 0, fromY: 3, toX: 4, toY: 1, channel: 0 },
    ]);
    expect(orbValue(r1.nextState, "player", 0, 3)).toBeNull();
    expect(orbValue(r1.nextState, "player", 4, 1)).toBe(4);
    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "damage").map((d) => d.raw)).toEqual([4]);
  });

  it("spills the orb when no Portal Out exists", () => {
    const state = makeState({ player: [primed("feed", "straight_pipe", 0, 4, 4), at("in", "portal_in", 0, 3)] });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "portal_warp")).toEqual([]);
    expect(ofType(r.events, "orb_spill")).toEqual([
      expect.objectContaining({ side: "player", value: 4, fromX: 0, fromY: 3, dir: "N", reason: "empty" }),
    ]);
  });

  it("two simultaneous warps into one exit clash there", () => {
    const state = makeState({
      player: [
        primed("feed-a", "straight_pipe", 0, 4, 2),
        at("in-a", "portal_in", 0, 3),
        primed("feed-b", "straight_pipe", 1, 4, 3),
        at("in-b", "portal_in", 1, 3),
        at("out", "portal_out", 4, 1),
      ],
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "portal_warp")).toHaveLength(2);
    expect(ofType(r.events, "orb_clash")).toEqual([{ type: "orb_clash", side: "player", x: 4, y: 1, cancelledValues: [2, 3] }]);
    expect(orbValue(r.nextState, "player", 4, 1)).toBeNull();
  });
});

describe("rotary_producer (Rotary Core)", () => {
  it("produces on cadence and alternates North and East on successive beats", () => {
    const state = makeState({
      player: [at("rot", "rotary_core", 2, 3), at("cannon", "rail_cannon", 2, 2), at("clamp", "aegis_clamp", 3, 3, 1)],
    });
    const { results } = run(state, 8);
    expect(ticksOf(results, (e) => e.type === "produce")).toEqual([2, 4, 6, 8]);
    expect(results.flatMap((r) => ofType(r.events, "alt_flip").map((f) => f.firedDir))).toEqual(["N", "E", "N"]);
    expect(ticksOf(results, (e) => e.type === "damage")).toEqual([3, 7]);
    expect(ticksOf(results, (e) => e.type === "shield")).toEqual([5]);
  });
});

describe("momentum rails", () => {
  it("accelerate a streak: +1, +2, +3 across three rails (2 → 3 → 5 → 8)", () => {
    const state = makeState({
      player: [
        primed("feed", "straight_pipe", 2, 4, 2),
        at("m1", "momentum_straight", 2, 3),
        at("m2", "momentum_straight", 2, 2),
        at("m3", "momentum_straight", 2, 1),
        at("cannon", "rail_cannon", 2, 0),
      ],
    });
    const { results } = run(state, 4);
    expect(results.flatMap((r) => ofType(r.events, "transform")).map((t) => [t.fromValue, t.toValue, t.momentumStreak])).toEqual([
      [2, 3, 1],
      [3, 5, 2],
      [5, 8, 3],
    ]);
    expect(cell(results[2].nextState, "player", 2, 1).orb).toMatchObject({ value: 8, momentumStreak: 3 });
    expect(ofType(results[3].events, "damage").map((d) => d.raw)).toEqual([8]);
  });

  it("reset to +1 after passing through a regular pipe", () => {
    const state = makeState({
      player: [
        primed("feed", "straight_pipe", 2, 4, 2),
        at("m1", "momentum_straight", 2, 3),
        at("pipe", "straight_pipe", 2, 2),
        at("m2", "momentum_straight", 2, 1),
        at("cannon", "rail_cannon", 2, 0),
      ],
    });
    const { results } = run(state, 4);
    expect(cell(results[1].nextState, "player", 2, 2).orb).toEqual({ id: expect.any(Number), value: 3, enteredFrom: "S" });
    expect(results.flatMap((r) => ofType(r.events, "transform")).map((t) => [t.fromValue, t.toValue, t.momentumStreak])).toEqual([
      [2, 3, 1],
      [3, 4, 1],
    ]);
    expect(ofType(results[3].events, "damage").map((d) => d.raw)).toEqual([4]);
  });

  it("decays momentum by 1 on every non-momentum tile: »1 fades to 0, »2 coasts across 1 tile, »3 coasts across 2", () => {
    // 2 rails (»2) → plain pipe (coasts to »1) → rail (»2, +2!) → cannon
    const coast1 = makeState({
      width: 5,
      height: 6,
      player: [
        primed("feed", "straight_pipe", 1, 5, 2),
        at("m1", "momentum_straight", 1, 4), // 2 → 3 (»1)
        at("m2", "momentum_straight", 1, 3), // 3 → 5 (»2)
        at("pipe", "straight_pipe", 1, 2), // coasts: 5 (»1)
        at("m3", "momentum_straight", 1, 1), // 5 → 7 (»2)
        at("cannon", "rail_cannon", 1, 0),
      ],
    });
    const r1 = run(coast1, 5);
    expect(cell(r1.results[2].nextState, "player", 1, 2).orb).toMatchObject({ value: 5, momentumStreak: 1 });
    expect(r1.results.flatMap((r) => ofType(r.events, "transform")).map((t) => [t.fromValue, t.toValue, t.momentumStreak])).toEqual([
      [2, 3, 1],
      [3, 5, 2],
      [5, 7, 2],
    ]);
    expect(ofType(r1.results[4].events, "damage").map((d) => d.raw)).toEqual([7]);

    // 3 rails (»3) → 2 plain pipes (»2 → »1) → rail (»2, +2)
    const coast2 = makeState({
      width: 7,
      height: 7,
      player: [
        primed("feed", "straight_pipe", 1, 6, 2),
        at("m1", "momentum_straight", 1, 5), // 3 (»1)
        at("m2", "momentum_straight", 1, 4), // 5 (»2)
        at("m3", "momentum_straight", 1, 3), // 8 (»3)
        at("p1", "straight_pipe", 1, 2), // 8 (»2)
        at("p2", "straight_pipe", 1, 1), // 8 (»1)
        at("m4", "momentum_straight", 1, 0), // 10 (»2)
      ],
    });
    const r2 = run(coast2, 6);
    expect(cell(r2.results[3].nextState, "player", 1, 2).orb).toMatchObject({ value: 8, momentumStreak: 2 });
    expect(cell(r2.results[4].nextState, "player", 1, 1).orb).toMatchObject({ value: 8, momentumStreak: 1 });
    expect(cell(r2.results[5].nextState, "player", 1, 0).orb).toMatchObject({ value: 10, momentumStreak: 2 });
  });

  it("Echo Frame obeys decaying momentum (no special exception): »2 coasts across +IN and hop", () => {
    // 2 rails (»2) → Echo Frame[Rail]: +IN decays 2→1, pass 1 gives 1→2 (+2), hop decays 2→1, pass 2 gives 1→2 (+2)
    const state = makeState({
      width: 7,
      height: 4,
      player: [
        primed("feed", "straight_pipe", 0, 2, 3, 1),
        at("m1", "momentum_straight", 1, 2, 1), // 3 → 4 (»1)
        at("m2", "momentum_straight", 2, 2, 1), // 4 → 6 (»2)
        at("echo", "echo_frame", 3, 2, 1), // +IN (3,2) decays »2→»1; ⟲×2 (5,2) hop decays »2→»1
        at("sock", "momentum_straight", 4, 2, 1), // pass 1: 6→8 (»2); pass 2: 8→10 (»2)
        at("cannon", "rail_cannon", 6, 2, 1),
      ],
    });
    const { results } = run(state, 9);
    const transforms = results.flatMap((r) =>
      ofType(r.events, "transform").map((t) => [t.x, t.fromValue, t.toValue, t.momentumStreak]),
    );
    expect(transforms).toEqual([
      [1, 3, 4, 1],
      [2, 4, 6, 2],
      [4, 6, 8, 2],
      [4, 8, 10, 2],
    ]);
    expect(ofType(results[7].events, "damage").map((d) => d.raw)).toEqual([10]);
  });

  it("keep the streak around a Momentum Bend", () => {
    const state = makeState({
      player: [
        primed("feed", "straight_pipe", 1, 4, 2),
        at("m1", "momentum_straight", 1, 3),
        at("bend", "momentum_elbow", 1, 2),
        at("m2", "momentum_straight", 2, 2, 1),
        at("cannon", "rail_cannon", 3, 2, 1),
      ],
    });
    const { results } = run(state, 4);
    expect(ofType(results[3].events, "damage").map((d) => d.raw)).toEqual([8]);
  });
});

describe("combiner", () => {
  // Two feeds reach (2,2) on tick 1: from S (3) and from E (4, a pipe at (3,2) rotated to flow W).
  const setup = () =>
    makeState({
      player: [
        at("join", "combiner", 2, 2),
        primed("feed-s", "straight_pipe", 2, 3, 3),
        primed("feed-e", "straight_pipe", 3, 2, 4, 3),
        at("cannon", "rail_cannon", 2, 1),
      ],
    });

  it("sums simultaneous arrivals (3 + 4 → 7)", () => {
    const { results } = run(setup(), 2);
    expect(ofType(results[0].events, "orb_clash")).toEqual([]);
    expect(ofType(results[0].events, "combine")).toEqual([
      { type: "combine", side: "player", x: 2, y: 2, orbId: expect.any(Number), inputValues: [3, 4], outputValue: 7 },
    ]);
    expect(orbValue(results[0].nextState, "player", 2, 2)).toBe(7);
    expect(ofType(results[1].events, "damage").map((d) => d.raw)).toEqual([7]);
  });

  it("passes a lone orb straight through like a regular pipe (closing a loop)", () => {
    const state = makeState({
      player: [at("join", "combiner", 2, 2), primed("feed-e", "straight_pipe", 3, 2, 4, 3), at("cannon", "rail_cannon", 2, 1)],
    });
    const { results } = run(state, 2);
    expect(results.flatMap((r) => ofType(r.events, "combine"))).toEqual([]);
    expect(ofType(results[1].events, "damage").map((d) => d.raw)).toEqual([4]);
  });

  it("a frozen Combiner holding an orb still clashes", () => {
    let state = setup();
    state = patchPlayerCell(state, "join", { orb: { id: 900, value: 1 }, frozenTurns: 2 });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "combine")).toEqual([]);
    expect(ofType(r.events, "orb_clash")[0]).toMatchObject({ x: 2, y: 2, cancelledValues: [1, 3, 4] });
  });
});

describe("infinite HP (sandbox)", () => {
  const playerShot = (value: number): PiecePlacementSpec[] => [
    primed("p-pipe", "straight_pipe", 0, 4, value),
    at("p-cannon", "rail_cannon", 0, 3),
  ];

  it("marks both fighters only when the encounter opts in", () => {
    const inf = makeState({ infiniteHp: true });
    expect(inf.player.infiniteHp).toBe(true);
    expect(inf.enemy.infiniteHp).toBe(true);
    const plain = makeState({});
    expect(plain.player).not.toHaveProperty("infiniteHp");
    expect(plain.enemy).not.toHaveProperty("infiniteHp");
  });

  it("absorbs massive damage on both sides without losing HP or ending combat", () => {
    const state = makeState({ infiniteHp: true, playerHp: 10, enemyHp: 10, player: playerShot(9999), enemy: rivalShot(2, 9999) });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", raw: 9999, blocked: 0, hpLoss: 9999 }),
      expect.objectContaining({ sourceSide: "enemy", targetSide: "player", raw: 9999, blocked: 0, hpLoss: 9999 }),
    ]);
    expect(r.delta).toMatchObject({
      playerHpDelta: -9999,
      enemyHpDelta: -9999,
      playerRawDamageDealt: 9999,
      enemyRawDamageDealt: 9999,
    });
    expect(r.nextState.player.hp).toBe(10);
    expect(r.nextState.enemy.hp).toBe(10);
    expect(r.nextState.outcome).toBe("ongoing");
    // Still playing next tick (no freeze).
    expect(stepTick(r.nextState, DEFS).nextState.outcome).toBe("ongoing");
  });

  it("lets shields absorb cleanly and reports the exact unblocked hpLoss", () => {
    const state = makeState({
      infiniteHp: true,
      player: [primed("feed", "straight_pipe", 4, 3, 4), at("clamp", "aegis_clamp", 4, 2)],
      enemy: rivalShot(2, 7),
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "damage")[0]).toMatchObject({ raw: 7, blocked: 4, hpLoss: 3 });
    expect(r.delta).toMatchObject({ playerHpDelta: -3, playerDamageBlocked: 4 });
    expect(r.nextState.player.hp).toBe(r.nextState.player.maxHp);
    expect(r.nextState.player.shield).toBe(0);
  });

  it("still feeds a Retaliation Core with the exact unblocked damage taken that tick", () => {
    const state = makeState({
      infiniteHp: true,
      playerHp: 5,
      player: [at("ret", "retaliation_core", 0, 3), primed("feed", "straight_pipe", 4, 3, 2), at("clamp", "aegis_clamp", 4, 2)],
      enemy: rivalShot(2, 50),
    });
    const r = stepTick(state, DEFS);
    // 50 raw − 2 shield = 48 unblocked, far more than the 5 HP pool — never clamped.
    expect(ofType(r.events, "damage")[0]).toMatchObject({ raw: 50, blocked: 2, hpLoss: 48 });
    expect(ofType(r.events, "produce")).toEqual([
      expect.objectContaining({ side: "player", x: 0, y: 3, value: 48, source: "retaliation" }),
    ]);
    expect(orbValue(r.nextState, "player", 0, 3)).toBe(48);
    expect(r.nextState.player.hp).toBe(5);
    expect(r.nextState.outcome).toBe("ongoing");
  });
});

// ---------------------------------------------------------------------------
// Horizontal flip (mirror in local space, then rotate)
// ---------------------------------------------------------------------------

const ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];

/** `at(...)` mirrored horizontally. */
const flippedAt = (instanceId: string, defId: string, x: number, y: number, rotation: Rotation = 0): PiecePlacementSpec => ({
  ...at(instanceId, defId, x, y, rotation),
  flipped: true,
});

describe("flip geometry", () => {
  it("mirrors directions, offsets and ports before rotating", () => {
    expect(["N", "E", "S", "W"].map((d) => flipDirX(d as "N"))).toEqual(["N", "W", "S", "E"]);
    expect(transformDir("E", 0, true)).toBe("W");
    expect(transformDir("E", 1, true)).toBe("N"); // E → W (mirror) → N (one CW turn)
    expect(transformDir("W", 1, true)).toBe("S");
    expect(transformDir("N", 1, true)).toBe("E");
    for (const r of ROTATIONS) {
      for (const d of ["N", "E", "S", "W"] as const) expect(transformDir(d, r, false)).toBe(rotateDir(d, r));
    }
    expect(transformOffset(1, 0, 0, true)).toEqual({ dx: -1, dy: 0 });
    expect(transformOffset(0, 0, 2, true)).toEqual({ dx: 0, dy: 0 });
    expect(transformOffset(0, -1, 0, true)).toEqual({ dx: 0, dy: -1 });
    expect(transformOffset(1, 0, 1, true)).toEqual({ dx: 0, dy: -1 });
    const elbow = ports({ S: "input", E: "output" });
    expect(transformPorts(elbow, 0, true)).toEqual(ports({ S: "input", W: "output" }));
    expect(transformPorts(elbow, 1, false)).toEqual(rotatePorts(elbow, 1));
  });

  it("flipPose is an involution and CW rotation after a flip keeps the mirror", () => {
    for (const r of ROTATIONS) {
      for (const f of [false, true]) {
        const once = flipPose(r, f);
        expect(once.flipped).toBe(!f);
        expect(flipPose(once.rotation, once.flipped)).toEqual({ rotation: r, flipped: f });
      }
    }
    // Screen-space mirror (x → -x) of every local direction, for every pose.
    const screenMirror = (d: "N" | "E" | "S" | "W") => flipDirX(d);
    for (const r of ROTATIONS) {
      for (const f of [false, true]) {
        const m = flipPose(r, f);
        for (const d of ["N", "E", "S", "W"] as const) {
          expect(transformDir(d, m.rotation, m.flipped)).toBe(screenMirror(transformDir(d, r, f)));
          // Rotating CW on screen after a flip is plain `addRotation(r, 1)` with the same mirror.
          expect(transformDir(d, addRotation(m.rotation, 1), m.flipped)).toBe(rotateDir(transformDir(d, m.rotation, m.flipped), 1));
        }
        for (const [dx, dy] of [[1, 0], [0, -1], [-1, 2]]) {
          const a = transformOffset(dx, dy, r, f);
          expect(transformOffset(dx, dy, m.rotation, m.flipped)).toEqual({ dx: -a.dx + 0, dy: a.dy });
        }
      }
    }
  });

  it("mirrors an Elbow Pipe at rotation 1 (W → S) into E → S", () => {
    const m = flipPose(1, false);
    expect(m).toEqual({ rotation: 3, flipped: true });
    expect(transformDir("S", 3, true)).toBe("E");
    expect(transformDir("E", 3, true)).toBe("S");
    const [c] = getFootprint(DEFS.elbow_pipe, 0, 0, m.rotation, m.flipped);
    expect(c.ports).toEqual(ports({ E: "input", S: "output" }));
  });

  it("mirrors multi-tile footprints and router configs (Split Guard, Boost Elbow, Sync Gate)", () => {
    const guard = getFootprint(DEFS.split_guard, 2, 2, 0, true);
    expect(guard.map((c) => [c.x, c.y, c.cellDef.kind])).toEqual([
      [2, 2, "splitter"],
      [1, 2, "shield_sink"],
    ]);
    expect(guard[0].ports).toEqual(ports({ S: "input", E: "output", W: "output" }));
    expect(guard[1].ports).toEqual(ports({ E: "input" }));
    const elbow = getFootprint(DEFS.boost_elbow, 2, 2, 0, true);
    expect(elbow.map((c) => [c.x, c.y, c.cellDef.kind])).toEqual([
      [2, 2, "adder"],
      [2, 1, "conduit"],
    ]);
    expect(elbow[0].ports).toEqual(ports({ S: "input", N: "output" }));
    expect(elbow[1].ports).toEqual(ports({ S: "input", W: "output" }));
    // Unflipped default stays identical to the plain rotation.
    expect(getFootprint(DEFS.boost_elbow, 2, 2, 3)).toEqual(getFootprint(DEFS.boost_elbow, 2, 2, 3, false));
    expect(getFootprint(DEFS.sync_gate, 2, 2, 0, true).map((c) => [c.x, c.y])).toEqual([
      [2, 2],
      [1, 2],
    ]);
  });

  const SYMMETRIC = [
    "straight_pipe",
    "pulse_core",
    "heavy_core",
    "rail_cannon",
    "aegis_clamp",
    "cryo_rail",
    "armor_block",
    "mana_sink",
    "retaliation_core",
    "overflow_core",
    "portal_in",
    "portal_out",
    "momentum_straight",
    "momentum_bar",
    "booster_coil",
    "boost_cannon",
    "overflow_cannon",
    "resonator",
    // Both outputs carry identical ⌈v/2⌉ orbs, so an upright Splitter mirrors onto itself.
    "splitter_wedge",
  ];
  const CHIRAL = [
    "elbow_pipe",
    "momentum_elbow",
    "skim_pipe",
    "combiner",
    "capacitor",
    "alternator_gate",
    "rotary_core",
    "crossover_bridge",
    "t_regulator",
    "split_guard",
    "boost_elbow",
    "core_elbow",
    "cap_elbow",
    "skim_dynamo",
    "forge_junction",
    "retaliation_elbow",
    "sync_gate",
  ];

  it.each(SYMMETRIC)("%s is mirror-symmetric when upright (rotation 0 / 2)", (id) => {
    for (const r of [0, 2] as const) {
      for (const f of [false, true]) {
        const m = flipPose(r, f);
        expect(isPoseEquivalent(DEFS[id], r, f, m.rotation, m.flipped)).toBe(true);
      }
    }
  });

  it("a sideways directional piece still flips for real while bidirectional symmetric pipes stay equivalent", () => {
    // Doubler at rotation 1 flows W → E; its screen mirror flows E → W (same as rotating 180°).
    const m = flipPose(1, false);
    expect(isPoseEquivalent(DEFS.doubler, 1, false, m.rotation, m.flipped)).toBe(false);
    expect(isPoseEquivalent(DEFS.doubler, m.rotation, m.flipped, 3, false)).toBe(true);
    // Bidirectional Straight Pipe is equivalent across 180° reversal and horizontal mirror.
    expect(isPoseEquivalent(DEFS.straight_pipe, 1, false, m.rotation, m.flipped)).toBe(true);
    expect(isPoseEquivalent(DEFS.straight_pipe, 0, false, 2, false)).toBe(true);
    // A port-less spacer is symmetric in every pose.
    for (const r of ROTATIONS) {
      const n = flipPose(r, false);
      expect(isPoseEquivalent(DEFS.armor_block, r, false, n.rotation, n.flipped)).toBe(true);
    }
  });

  it.each(CHIRAL)("%s is chiral: flipping changes it in every pose", (id) => {
    for (const r of ROTATIONS) {
      for (const f of [false, true]) {
        const m = flipPose(r, f);
        expect(isPoseEquivalent(DEFS[id], r, f, m.rotation, m.flipped)).toBe(false);
      }
    }
  });

  it("isPoseEquivalent: identical poses match, distinct rotations of a directed piece do not", () => {
    expect(isPoseEquivalent(DEFS.elbow_pipe, 2, true, 2, true)).toBe(true);
    expect(isPoseEquivalent(DEFS.doubler, 0, false, 2, false)).toBe(false);
    expect(isPoseEquivalent(DEFS.armor_block, 0, false, 3, true)).toBe(true);
    // Bidirectional elbow_pipe loses chirality: (rot 1, flipped) = W↔N matches unflipped rot 2 (N↔W).
    expect(isPoseEquivalent(DEFS.elbow_pipe, 1, true, 2, false)).toBe(true);
    // A genuinely chiral piece (alternator_gate) differs from every unflipped pose when flipped.
    for (const r of ROTATIONS) expect(isPoseEquivalent(DEFS.alternator_gate, 0, true, r, false)).toBe(false);
  });

  it("isPoseEquivalent compares splitter outputs as an unordered pair", () => {
    // Upright Splitter (in S, out W & E): the flip swaps W/E, which is indistinguishable.
    expect(isPoseEquivalent(DEFS.splitter_wedge, 0, false, 0, true)).toBe(true);
    expect(isPoseEquivalent(DEFS.splitter_wedge, 2, false, 2, true)).toBe(true);
    // Every pose is mirror-identical in its local frame (same rotation, either flip)...
    for (const r of ROTATIONS) expect(isPoseEquivalent(DEFS.splitter_wedge, r, false, r, true)).toBe(true);
    // ...but sideways (in W, out N & S) the screen mirror moves the input to E: a real change.
    const m = flipPose(1, false);
    expect(isPoseEquivalent(DEFS.splitter_wedge, 1, false, m.rotation, m.flipped)).toBe(false);
    // Split Guard's welded clamp on E keeps it chiral.
    expect(isPoseEquivalent(DEFS.split_guard, 0, false, 0, true)).toBe(false);
  });
});

describe("flipped pieces in simulation", () => {
  it("a flipped Elbow Pipe turns S → W", () => {
    const state = makeState({
      player: [primed("feed", "straight_pipe", 2, 3, 3), flippedAt("elbow", "elbow_pipe", 2, 2), at("cannon", "rail_cannon", 1, 2, 3)],
    });
    expect(state.player.board.pieces.find((p) => p.instanceId === "elbow")).toMatchObject({ rotation: 0, flipped: true });
    expect("flipped" in state.player.board.pieces.find((p) => p.instanceId === "feed")!).toBe(false);
    const { results } = run(state, 2);
    expect(ofType(results[1].events, "orb_move").find((m) => m.fromX === 2 && m.fromY === 2)).toMatchObject({ dir: "W" });
    expect(ofType(results[1].events, "damage").map((d) => d.raw)).toEqual([3]);
  });

  it("a flipped Momentum Bend turns S → W and keeps the streak", () => {
    const state = makeState({
      player: [
        primed("feed", "straight_pipe", 2, 4, 2),
        at("m1", "momentum_straight", 2, 3),
        flippedAt("bend", "momentum_elbow", 2, 2),
        at("m2", "momentum_straight", 1, 2, 3),
        at("cannon", "rail_cannon", 0, 2, 3),
      ],
    });
    const { results } = run(state, 4);
    expect(ofType(results[2].events, "orb_move").find((m) => m.fromX === 2 && m.fromY === 2)).toMatchObject({ dir: "W" });
    expect(ofType(results[3].events, "damage").map((d) => d.raw)).toEqual([8]);
  });

  it("a flipped Skim Pipe peels its skim out West", () => {
    let state = makeState({
      player: [flippedAt("skim", "skim_pipe", 2, 2), at("cannon", "rail_cannon", 2, 1), at("clamp", "aegis_clamp", 1, 2, 3)],
    });
    state = patchPlayerCell(state, "skim", { orb: { id: 500, value: 5 } });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "skim")[0]).toMatchObject({ mainDir: "N", skimDir: "W", mainValue: 4, skimValue: 1 });
    expect(ofType(r.events, "damage").map((d) => d.raw)).toEqual([4]);
    expect(ofType(r.events, "shield").map((s) => s.value)).toEqual([1]);
  });

  it("a flipped Combiner merges S + W → N", () => {
    const state = makeState({
      player: [
        flippedAt("join", "combiner", 2, 2),
        primed("feed-s", "straight_pipe", 2, 3, 3),
        primed("feed-w", "straight_pipe", 1, 2, 4, 1),
        at("cannon", "rail_cannon", 2, 1),
      ],
    });
    const { results } = run(state, 2);
    expect(ofType(results[0].events, "orb_clash")).toEqual([]);
    expect(ofType(results[0].events, "combine")[0]).toMatchObject({ x: 2, y: 2, outputValue: 7 });
    expect(ofType(results[1].events, "damage").map((d) => d.raw)).toEqual([7]);
  });

  it("a flipped Alternator Gate alternates N / W", () => {
    const state = makeState({
      player: [
        { instanceId: "core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        flippedAt("alt", "alternator_gate", 2, 3),
        at("cannon", "rail_cannon", 2, 2),
        at("clamp", "aegis_clamp", 1, 3, 3),
      ],
    });
    const { results } = run(state, 8);
    const flips = results.flatMap((r) => ofType(r.events, "alt_flip"));
    expect(flips.map((f) => [f.firedDir, f.nextDir])).toEqual([
      ["N", "W"],
      ["W", "N"],
      ["N", "W"],
      ["W", "N"],
    ]);
    const dmgTicks = results.flatMap((r, i) => (ofType(r.events, "damage").length ? [i + 1] : []));
    const shdTicks = results.flatMap((r, i) => (ofType(r.events, "shield").length ? [i + 1] : []));
    expect(dmgTicks).toEqual([2, 6]);
    expect(shdTicks).toEqual([4, 8]);
  });

  it("a flipped Splitter sends ⌈v/2⌉ out both East and West", () => {
    const state = makeState({
      player: [
        primed("feed", "straight_pipe", 2, 3, 5),
        flippedAt("split", "splitter_wedge", 2, 2),
        at("cannon", "rail_cannon", 1, 2, 3),
        at("clamp", "aegis_clamp", 3, 2, 1),
      ],
    });
    const { results } = run(state, 2);
    expect(orbValue(results[0].nextState, "player", 2, 2)).toBe(5);
    expect(ofType(results[1].events, "split")[0]).toMatchObject({ primaryDir: "E", secondaryDir: "W", primaryValue: 3, secondaryValue: 3 });
    expect(ofType(results[1].events, "shield").map((s) => s.value)).toEqual([3]);
    expect(ofType(results[1].events, "damage").map((d) => d.raw)).toEqual([3]);
  });

  it("a flipped Crossover runs lane B East → West", () => {
    const state = makeState({
      player: [
        primed("pipe", "straight_pipe", 2, 3, 3),
        primed("east", "straight_pipe", 3, 2, 5, 3),
        flippedAt("x", "crossover_bridge", 2, 2),
        at("cannon", "rail_cannon", 2, 1),
        at("clamp", "aegis_clamp", 1, 2, 3),
      ],
    });
    const { results } = run(state, 2);
    expect(ofType(results[0].events, "orb_clash")).toEqual([]);
    expect(cell(results[0].nextState, "player", 2, 2)).toMatchObject({ orb: { value: 3 }, secondaryOrb: { value: 5 } });
    const moves = ofType(results[1].events, "orb_move").filter((m) => m.fromX === 2 && m.fromY === 2);
    expect(moves.map((m) => [m.value, m.dir])).toEqual([
      [3, "N"],
      [5, "W"],
    ]);
    expect(ofType(results[1].events, "damage")[0]).toMatchObject({ raw: 3 });
    expect(ofType(results[1].events, "shield")[0]).toMatchObject({ value: 5 });
  });

  it("a flipped Crossover rejects the old West entry of lane B", () => {
    const state = makeState({
      player: [primed("elbow", "elbow_pipe", 1, 2, 6), flippedAt("x", "crossover_bridge", 2, 2)],
    });
    const r = stepTick(state, DEFS);
    expect(ofType(r.events, "orb_spill").map((e) => [e.value, e.reason])).toEqual([[6, "port_mismatch"]]);
  });

  it("a flipped Boost Elbow boosts +2 and turns left (S → N → W)", () => {
    const state = makeState({
      player: [
        primed("feed", "straight_pipe", 2, 4, 3),
        flippedAt("be", "boost_elbow", 2, 3),
        at("cannon", "rail_cannon", 1, 2, 3),
      ],
    });
    const { results } = run(state, 3);
    const fromElbow = results.flatMap((r) => ofType(r.events, "orb_move")).filter((m) => m.fromX === 2 && m.fromY === 2);
    expect(fromElbow.map((m) => [m.value, m.dir])).toEqual([[5, "W"]]);
    const dmg = results.flatMap((r) => ofType(r.events, "damage")).map((d) => d.raw);
    expect(dmg).toEqual([5]);
  });

  it("scripted rotations keep the mirror; scripted placements and rotations report it", () => {
    const encounter = makeEncounter({
      enemy: [{ ...at("e-elbow", "elbow_pipe", 2, 2), flipped: true }],
      scripted: [
        { turn: 2, announcement: "spin", action: { type: "rotate_piece", instanceId: "e-elbow", rotation: 1 } },
        { turn: 2, announcement: "drop", action: { type: "place_piece", piece: flippedAt("e-new", "elbow_pipe", 0, 0) } },
        { turn: 3, announcement: "unflip", action: { type: "rotate_piece", instanceId: "e-elbow", rotation: 1, flipped: false } },
      ],
    });
    const s0 = createCombatState(encounter, DEFS);
    const r1 = stepTick(s0, DEFS, encounter);
    const elbow1 = r1.nextState.enemy.board.pieces.find((p) => p.instanceId === "e-elbow")!;
    expect(elbow1).toMatchObject({ rotation: 1, flipped: true });
    const changes1 = ofType(r1.events, "script_event").flatMap((e) => e.actions);
    expect(changes1).toEqual([
      expect.objectContaining({ kind: "rotate", fromRotation: 0, toRotation: 1, fromFlipped: true, toFlipped: true }),
      expect.objectContaining({ kind: "place", instanceId: "e-new", flipped: true }),
    ]);
    const r2 = stepTick(r1.nextState, DEFS, encounter);
    const elbow2 = r2.nextState.enemy.board.pieces.find((p) => p.instanceId === "e-elbow")!;
    expect(elbow2.rotation).toBe(1);
    expect("flipped" in elbow2).toBe(false);
    const [change2] = ofType(r2.events, "script_event").flatMap((e) => e.actions);
    expect(change2).toMatchObject({ kind: "rotate", fromFlipped: true });
    expect("toFlipped" in change2).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Flywheel Base (Arc 2)
// ---------------------------------------------------------------------------

/** Flywheel Base at (1,3): Combiner (1,3) + reversed Splitter (2,3); core feed (1,4), cannon exit (3,3). */
const flywheelRig = (top: PiecePlacementSpec[]) =>
  makeState({
    player: [
      at("fw", "flywheel_base", 1, 3),
      ...top,
      { instanceId: "core", defId: "pulse_core", x: 1, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      at("cannon", "rail_cannon", 3, 3, 1),
    ],
  });
const RUNAWAY_TOP = [
  at("dbl", "doubler", 1, 2, 0),
  at("e1", "elbow_pipe", 1, 1, 0),
  at("e2", "elbow_pipe", 2, 1, 1),
  at("p", "straight_pipe", 2, 2, 0),
];
const GEAR_TOP = [at("b1", "momentum_elbow", 1, 2, 0), at("b2", "momentum_elbow", 2, 2, 1)];

describe("flywheel_base (Flywheel Base)", () => {
  const portsAt = (specs: PiecePlacementSpec[]) =>
    new Map(
      specs.flatMap((p) =>
        getFootprint(DEFS[p.defId], p.x, p.y, p.rotation, p.flipped).map((c) => [cellKey(c.x, c.y), { kind: c.cellDef.kind, ports: c.ports }]),
      ),
    );

  it("caps cleanly with a Doubler loop: Doubler over Combiner, pipe over Splitter, feed & exit left open", () => {
    const cells = portsAt([at("fw", "flywheel_base", 1, 3), ...RUNAWAY_TOP]);
    expect(cells.size).toBe(6); // no overlap
    const k = (x: number, y: number) => cells.get(cellKey(x, y))!;
    expect(k(1, 3)).toMatchObject({ kind: "combiner", ports: { S: "input", E: "input", N: "output" } });
    expect(k(2, 3)).toMatchObject({ kind: "splitter", ports: { N: "input", W: "output", E: "output" } });
    expect(k(1, 2)).toMatchObject({ kind: "multiplier", ports: { S: "input", N: "output" } }); // over the Combiner's N out
    expect(k(2, 2)).toMatchObject({ kind: "conduit", ports: { S: "input", N: "output" } }); // bidirectional over Splitter's N in
    // (1,4) stays open for a core into the Combiner's S; (3,3) for the cannon on the Splitter's E.
    expect(cells.has(cellKey(1, 4))).toBe(false);
    expect(cells.has(cellKey(3, 3))).toBe(false);
  });

  it("closes a 2×2 Momentum ring with two Momentum Bends (r0 over the Combiner, r1 over the Splitter)", () => {
    const cells = portsAt([at("fw", "flywheel_base", 1, 3), ...GEAR_TOP]);
    expect(cells.get(cellKey(1, 2))).toMatchObject({ kind: "momentum", ports: { S: "input", E: "output" } });
    expect(cells.get(cellKey(2, 2))).toMatchObject({ kind: "momentum", ports: { W: "input", S: "output" } });
  });

  it("Runaway Reactor: Flywheel Base + Doubler loop runs cleanly, doubling and bleeding half out East each lap", () => {
    const { results } = run(flywheelRig(RUNAWAY_TOP), 14);
    for (const r of results) {
      expect(ofType(r.events, "orb_spill")).toEqual([]);
      expect(ofType(r.events, "orb_clash")).toEqual([]);
    }
    const dmg = results.flatMap((r, i) => ofType(r.events, "damage").map((d) => [i + 1, d.x, d.raw]));
    expect(dmg).toEqual([
      [7, 3, 2],
      [9, 3, 2],
      [11, 3, 2],
      [13, 3, 4],
    ]);
    // Splitter recycles ⌈v/2⌉ West into the Combiner, which fuses it with fresh core orbs.
    const fused = results.flatMap((r, i) => ofType(r.events, "combine").map((c) => [i + 1, c.inputValues, c.outputValue]));
    expect(fused).toEqual([
      [7, [2, 2], 4],
      [9, [2, 2], 4],
      [11, [2, 2], 4],
      [13, [4, 2], 6],
    ]);
    expect(results.flatMap((r) => ofType(r.events, "split")).every((s) => s.primaryDir !== s.secondaryDir)).toBe(true);
  });

  it("Gear Ratio: Flywheel Base + two Momentum Bends spin a streaking ring cleanly", () => {
    const { results } = run(flywheelRig(GEAR_TOP), 12);
    for (const r of results) {
      expect(ofType(r.events, "orb_spill")).toEqual([]);
      expect(ofType(r.events, "orb_clash")).toEqual([]);
    }
    // 2 → +1 → +2 = 5 on the first lap.
    expect(ofType(results[2].events, "transform")).toEqual([
      expect.objectContaining({ x: 2, y: 2, fromValue: 3, toValue: 5, momentumStreak: 2 }),
    ]);
    expect(results.flatMap((r) => ofType(r.events, "damage").map((d) => d.raw))).toEqual([3, 3, 4, 4]);
  });
});

// ---------------------------------------------------------------------------
// Arc 2 rival twins
// ---------------------------------------------------------------------------

describe("Arc 2 rival twins", () => {
  const TWINS: Array<[string, string]> = [
    ["momentum_straight", "enemy_momentum_straight"],
    ["momentum_elbow", "enemy_momentum_elbow"],
    ["skim_pipe", "enemy_skim_pipe"],
    ["combiner", "enemy_combiner"],
    ["capacitor", "enemy_capacitor"],
    ["flywheel_base", "enemy_flywheel_base"],
    ["rotary_core", "enemy_rotary_core"],
  ];
  const ROTATIONS: Rotation[] = [0, 1, 2, 3];
  const routing = (c: ReturnType<typeof transformCellDef>) => ({
    dx: c.dx,
    dy: c.dy,
    kind: c.kind,
    ports: c.ports,
    splitter: c.splitter,
    alternator: c.alternator,
    skimmer: c.skimmer,
    accumulator: c.accumulator,
  });

  it("are honest 180° twins: every rotated/flipped pose routes exactly like the player module turned 180° more", () => {
    for (const [playerId, rivalId] of TWINS) {
      const base = DEFS[playerId];
      const twin = DEFS[rivalId];
      expect(twin).toMatchObject({ name: base.name, shortLabel: base.shortLabel, owner: "enemy", cost: 0 });
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const twinCells = twin.cells.map((c) => routing(transformCellDef(c, rotation, flipped)));
          const baseCells = base.cells.map((c) => routing(transformCellDef(c, addRotation(rotation, 2), flipped)));
          expect(twinCells, `${rivalId} r${rotation}${flipped ? " flipped" : ""}`).toEqual(baseCells);
        }
      }
    }
    // The legacy rival Capacitor keeps its W/E feeds; the honest twin takes N & E.
    expect(DEFS.enemy_accumulator.cells[0].ports).toMatchObject({ W: "input", E: "input", S: "output" });
    expect(DEFS.enemy_capacitor.cells[0].ports).toMatchObject({ N: "input", E: "input", S: "output", W: "closed" });
  });

  it("Rotary Core twin fires on tick 1 and alternates South / West", () => {
    const state = makeState({
      enemy: [at("rot", "enemy_rotary_core", 2, 0), at("cannon", "enemy_cannon", 2, 1), at("clamp", "enemy_barrier", 1, 0, 1)],
    });
    const { results } = run(state, 6);
    expect(ticksOf(results, (e) => e.type === "produce" && e.side === "enemy")).toEqual([1, 3, 5]);
    expect(results.flatMap((r) => ofType(r.events, "alt_flip").map((f) => f.firedDir))).toEqual(["S", "W", "S"]);
    expect(ticksOf(results, (e) => e.type === "damage" && e.sourceSide === "enemy")).toEqual([2, 6]);
    expect(ticksOf(results, (e) => e.type === "shield" && e.side === "enemy")).toEqual([4]);
  });

  it("Combiner twin (flipped) merges N + E → S; Skim Pipe twin peels West; Momentum twins streak and turn West", () => {
    const fused = run(
      makeState({
        enemy: [
          flippedAt("join", "enemy_combiner", 2, 1),
          primed("feed-n", "enemy_conduit", 2, 0, 3),
          primed("feed-e", "enemy_conduit", 3, 1, 4, 1),
          at("cannon", "enemy_cannon", 2, 2),
        ],
      }),
      2,
    ).results;
    expect(ofType(fused[0].events, "orb_clash")).toEqual([]);
    expect(ofType(fused[0].events, "combine")[0]).toMatchObject({ side: "enemy", x: 2, y: 1, outputValue: 7 });
    expect(ofType(fused[1].events, "damage").map((d) => d.raw)).toEqual([7]);

    const skim = run(
      makeState({
        enemy: [
          primed("feed", "enemy_conduit", 2, 0, 5),
          at("skim", "enemy_skim_pipe", 2, 1),
          at("cannon", "enemy_cannon", 2, 2),
          at("clamp", "enemy_barrier", 1, 1, 1),
        ],
      }),
      2,
    ).results;
    expect(ofType(skim[1].events, "skim")[0]).toMatchObject({ mainDir: "S", skimDir: "W", mainValue: 4, skimValue: 1 });
    expect(ofType(skim[1].events, "damage").map((d) => d.raw)).toEqual([4]);
    expect(ofType(skim[1].events, "shield").map((s) => s.value)).toEqual([1]);

    const streak = run(
      makeState({
        enemy: [
          primed("feed", "enemy_conduit", 2, 0, 2),
          at("m1", "enemy_momentum_straight", 2, 1),
          at("m2", "enemy_momentum_straight", 2, 2),
          at("bend", "enemy_momentum_elbow", 2, 3),
          at("cannon", "enemy_cannon", 1, 3, 1),
        ],
      }),
      4,
    ).results;
    expect(streak.flatMap((r) => ofType(r.events, "transform")).map((t) => [t.toValue, t.momentumStreak])).toEqual([
      [3, 1],
      [5, 2],
      [8, 3],
    ]);
    expect(ofType(streak[3].events, "damage").map((d) => d.raw)).toEqual([8]);
  });

  it("Capacitor twin banks N & E feeds and releases South", () => {
    const { results } = run(
      makeState({
        enemy: [
          primed("feed-n", "enemy_conduit", 2, 0, 2),
          primed("feed-e", "enemy_conduit", 3, 1, 3, 1),
          at("cap", "enemy_capacitor", 2, 1),
          at("cannon", "enemy_cannon", 2, 2),
        ],
      }),
      5,
    );
    expect(ofType(results[0].events, "accumulate_charge")).toEqual([
      expect.objectContaining({ side: "enemy", x: 2, y: 1, addedValue: 5, storedValue: 5 }),
    ]);
    expect(results.flatMap((r) => ofType(r.events, "orb_spill"))).toEqual([]);
    expect(results.flatMap((r) => ofType(r.events, "damage").map((d) => d.raw))).toEqual([5]);
  });

  it("Flywheel Base twin closes a rival Runaway Reactor with a rival Doubler loop", () => {
    // The player's Runaway Reactor turned 180°: Combiner (2,1) + Splitter (1,1); doubler (2,2),
    // elbows (2,3) & (1,3), conduit (1,2); rival core (2,0) feeds the Combiner; cannon exit (0,1).
    const { results } = run(
      makeState({
        enemy: [
          at("fw", "enemy_flywheel_base", 2, 1),
          at("dbl", "enemy_multiplier", 2, 2, 0),
          at("e1", "enemy_elbow", 2, 3, 0),
          at("e2", "enemy_elbow", 1, 3, 1),
          at("p", "enemy_conduit", 1, 2, 0),
          at("core", "enemy_emitter", 2, 0),
          at("cannon", "enemy_cannon", 0, 1, 1),
        ],
      }),
      14,
    );
    for (const r of results) {
      expect(ofType(r.events, "orb_spill")).toEqual([]);
      expect(ofType(r.events, "orb_clash")).toEqual([]);
    }
    const splits = results.flatMap((r) => ofType(r.events, "split"));
    expect(splits.length).toBeGreaterThan(0);
    for (const s of splits) expect([s.primaryDir, s.secondaryDir].sort()).toEqual(["E", "W"]);
    expect(results.flatMap((r) => ofType(r.events, "combine")).length).toBeGreaterThan(0);
    const dmg = results.flatMap((r) => ofType(r.events, "damage").map((d) => d.raw));
    expect(dmg.length).toBeGreaterThan(0);
    expect(dmg).toEqual([...dmg].sort((a, b) => a - b));
  });
});

describe("re-orienting loaded momentum tiles", () => {
  it("breaks an orb's momentum streak (while preserving its value) when its tile is rotated or flipped before stepping", () => {
    // Primed core (2,4) → Rail A (2,3) → Momentum Elbow B (2,2, S↔E) → Rail C (3,2, E↔W) & Rail D (1,2, E↔W).
    let s = makeState({
      player: [
        primed("core", "straight_pipe", 2, 4, 2),
        at("r1", "momentum_straight", 2, 3),
        at("r2", "momentum_elbow", 2, 2),
        at("r3", "momentum_straight", 1, 2, 1),
      ],
    });
    // Tick 1: orb 2 enters r1 → 3 (streak 1).
    s = stepTick(s, DEFS).nextState;
    expect(orbValue(s, "player", 2, 3)).toBe(3);
    // Tick 2: orb 3 enters r2 (S↔E) → 5 (streak 2).
    s = stepTick(s, DEFS).nextState;
    expect(orbValue(s, "player", 2, 2)).toBe(5);
    // Rotate loaded r2 CW (S↔E → W↔S) so it re-aims West into r3, AND rotate r3 before stepping!
    let a = rotatePiece(s, DEFS, "r2", 1);
    expect(a.ok).toBe(true);
    // Tick 3: r2 was re-oriented so its orb's streak reset to 0 before entering r3 (so r3 boosts +1 to 6, not +3 to 8!).
    const t3 = stepTick(a.state, DEFS);
    expect(orbValue(t3.nextState, "player", 1, 2)).toBe(6);
    expect(ofType(t3.events, "transform")).toEqual([
      expect.objectContaining({ side: "player", x: 1, y: 2, fromValue: 5, toValue: 6, momentumStreak: 1 }),
    ]);
  });

  it("preserves the momentum streak if the player rotates a loaded tile and rotates it back before stepping", () => {
    let s = makeState({
      player: [
        primed("core", "straight_pipe", 2, 4, 2),
        at("r1", "momentum_straight", 2, 3),
        at("r2", "momentum_straight", 2, 2),
      ],
    });
    s = stepTick(s, DEFS).nextState; // orb at r1: value 3, streak 1
    // Rotate r1 CW then CCW back to its turn-start pose (refunded, turnEdits cleared).
    let a = rotatePiece(s, DEFS, "r1", 1);
    a = rotatePiece(a.state, DEFS, "r1", 3);
    expect(a.ok).toBe(true);
    const t2 = stepTick(a.state, DEFS);
    // Streak stays alive: 3 → 5 (+2, streak 2)!
    expect(orbValue(t2.nextState, "player", 2, 2)).toBe(5);
    expect(ofType(t2.events, "transform")).toEqual([
      expect.objectContaining({ side: "player", x: 2, y: 2, fromValue: 3, toValue: 5, momentumStreak: 2 }),
    ]);
  });

  it("breaks an orb's momentum streak on a loaded horizontal flip (F) while preserving value", () => {
    let s = makeState({
      player: [
        primed("core", "straight_pipe", 2, 4, 2),
        at("b1", "momentum_elbow", 2, 3), // S → E
        at("rW", "momentum_straight", 1, 3, 3), // E → W
      ],
    });
    s = stepTick(s, DEFS).nextState; // orb at b1: value 3, streak 1
    const flipped = flipPiece(s, DEFS, "b1"); // S → W
    expect(flipped.ok).toBe(true);
    const t2 = stepTick(flipped.state, DEFS);
    // Entering rW restarts streak at +1 (3 → 4, NOT 3 → 5)!
    expect(orbValue(t2.nextState, "player", 1, 3)).toBe(4);
    expect(ofType(t2.events, "transform")).toEqual([
      expect.objectContaining({ side: "player", x: 1, y: 3, fromValue: 3, toValue: 4, momentumStreak: 1 }),
    ]);
  });
});

// ---------------------------------------------------------------------------
// Arc 3 ("Clockwork"): Capacitor fuse rule, Echo/Portal scoping, new welds & rival twins
// ---------------------------------------------------------------------------

describe("Arc 3 Capacitor fuse rule & Echo/Portal scoping", () => {
  it("Pulse Core → Capacitor acts as a 2:1 reduction gear (releases 4 on t5, t9, t13…)", () => {
    const state = makeState({
      player: [
        at("core", "pulse_core", 2, 3),
        at("cap", "capacitor", 2, 2),
        at("cannon", "rail_cannon", 2, 1),
      ],
    });
    const { results } = run(state, 14);
    const releases = results.flatMap((r, i) => ofType(r.events, "accumulate_release").map((e) => [i + 1, e.value]));
    expect(releases).toEqual([
      [5, 4],
      [9, 4],
      [13, 4],
    ]);
    const hits = results.flatMap((r, i) => ofType(r.events, "damage").map((e) => [i + 1, e.raw]));
    expect(hits).toEqual([
      [6, 4],
      [10, 4],
      [14, 4],
    ]);
  });

  it("Echo Frame [Capacitor] preserves socket-scoped echo tag across the fuse and exits cleanly on pass 2 (no infinite loop)", () => {
    const state = makeState({
      player: [
        primed("feed", "straight_pipe", 2, 4, 2),
        at("frame", "echo_frame", 2, 3), // +IN at (2,3), socket at (2,2), ⟲×2 at (2,1)
        at("cap", "capacitor", 2, 2),
        at("cannon", "rail_cannon", 2, 0),
      ],
    });
    const { results, state: end } = run(state, 14);
    // Pass 1: enters cap on t2, releases t4, echoes at wrapper_out on t5 → back to +IN.
    // Pass 2: enters cap on t6 (banking echo tag), releases t8 with echo tag, exits wrapper_out cleanly on t9, hits cannon on t10.
    expect(ticksOf(results, (e) => e.type === "wrapper_echo")).toEqual([5]);
    const releases = results.flatMap((r, i) => ofType(r.events, "accumulate_release").map((e) => [i + 1, e.value]));
    expect(releases).toEqual([
      [4, 2],
      [8, 2],
    ]);
    const hits = results.flatMap((r, i) => ofType(r.events, "damage").map((e) => [i + 1, e.raw]));
    expect(hits).toEqual([[10, 2]]);
    expect(cell(end, "player", 2, 2)).toMatchObject({ storedValue: 0, countdown: 3, orb: null });
    expect(cell(end, "player", 2, 2).storedEchoFromPieceId).toBeUndefined();
  });

  it("Echo Frame [Capacitor] clears banked storedEchoFromPieceId if the Echo Frame is removed mid-fuse", () => {
    let state = makeState({
      player: [
        primed("feed", "straight_pipe", 2, 4, 2),
        at("frame", "echo_frame", 2, 3),
        at("cap", "capacitor", 2, 2),
      ],
    });
    // Run 6 ticks: pass 2 orb has just entered cap on t6 with storedEchoFromPieceId = "frame".
    state = run(state, 6).state;
    expect(cell(state, "player", 2, 2).storedEchoFromPieceId).toBe("frame");
    expect(cell(state, "player", 2, 2).storedValue).toBe(2);
    // Remove the Echo Frame mid-fuse!
    const removed = removePiece(state, DEFS, "frame");
    expect(removed.ok).toBe(true);
    state = removed.state;
    // Tick 7 re-validates and clears the stale storedEchoFromPieceId; tick 8 releases an untagged orb.
    state = stepTick(state, DEFS).nextState;
    expect(cell(state, "player", 2, 2).storedEchoFromPieceId).toBeUndefined();
    const t8 = stepTick(state, DEFS);
    expect(ofType(t8.events, "accumulate_release")).toEqual([expect.objectContaining({ value: 2 })]);
    expect(cell(t8.nextState, "player", 2, 2).orb).toEqual(expect.objectContaining({ value: 2 }));
    expect(cell(t8.nextState, "player", 2, 2).orb?.echoedFromPieceId).toBeUndefined();
  });

  it("Portal landing strips stale echoedFromPieceId when an orb warps out of an Echo Frame socket", () => {
    let state = makeState({
      player: [
        at("frame", "echo_frame", 1, 3), // +IN at (1,3), socket at (1,2), ⟲×2 at (1,1)
        at("pin", "portal_in", 1, 2),
        at("pout", "portal_out", 4, 2),
      ],
    });
    // Seat an orb with an active echo tag on wrapper_in (1,3) so it enters portal_in at (1,2) and warps to (4,2).
    state = patchPlayerCell(state, "frame", { orb: { id: 777, value: 3, echoedFromPieceId: "frame" } }, 0);
    const t1 = stepTick(state, DEFS);
    expect(ofType(t1.events, "portal_warp")).toEqual([
      expect.objectContaining({ fromX: 1, fromY: 2, toX: 4, toY: 2, value: 3 }),
    ]);
    const landed = cell(t1.nextState, "player", 4, 2).orb;
    expect(landed).toMatchObject({ id: 777, value: 3 });
    expect(landed?.echoedFromPieceId).toBeUndefined();
  });

  it("rival portal channels are isolated per board: player and enemy portals on channel 0 never cross boards", () => {
    const state = makeState({
      player: [
        primed("p-feed", "straight_pipe", 0, 4, 3),
        at("p-in", "portal_in", 0, 3),
        at("p-out", "portal_out", 4, 1),
        at("p-cannon", "rail_cannon", 4, 0),
      ],
      enemy: [
        primed("e-feed", "enemy_conduit", 4, 0, 5),
        at("e-in", "enemy_portal_in", 4, 1),
        at("e-out", "enemy_portal_out", 0, 3),
        at("e-cannon", "enemy_cannon", 0, 4),
      ],
    });
    const { results } = run(state, 2);
    expect(ofType(results[0].events, "portal_warp")).toEqual([
      expect.objectContaining({ side: "player", fromX: 0, fromY: 3, toX: 4, toY: 1, value: 3, channel: 0 }),
      expect.objectContaining({ side: "enemy", fromX: 4, fromY: 1, toX: 0, toY: 3, value: 5, channel: 0 }),
    ]);
    expect(ofType(results[0].events, "orb_clash")).toEqual([]);
    expect(orbValue(results[0].nextState, "player", 4, 1)).toBe(3);
    expect(orbValue(results[0].nextState, "enemy", 0, 3)).toBe(5);
    expect(ofType(results[1].events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "player", x: 4, y: 0, raw: 3 }),
      expect.objectContaining({ sourceSide: "enemy", x: 0, y: 4, raw: 5 }),
    ]);
  });
});

describe("Arc 3 welds (Fuse Cannon, Tuning Fork) & rival twins", () => {
  it("Fuse Cannon banks S and W inputs on a 3-tick fuse and fires one blast into its welded Rail Cannon", () => {
    const state = makeState({
      player: [
        primed("south", "straight_pipe", 2, 4, 3),
        primed("west", "elbow_pipe", 1, 3, 2),
        at("fc", "fuse_cannon", 2, 3), // accumulator at (2,3), damage_sink at (2,2)
      ],
    });
    const { results } = run(state, 5);
    // Tick 1: S(3) + W(2) bank 5, countdown 3 → 2. Tick 2: 2 → 1. Tick 3: releases 5. Tick 4: hits for 5.
    expect(ofType(results[0].events, "accumulate_charge")).toEqual([expect.objectContaining({ addedValue: 5, storedValue: 5 })]);
    expect(ticksOf(results, (e) => e.type === "accumulate_release")).toEqual([3]);
    const hits = results.flatMap((r, i) => ofType(r.events, "damage").map((e) => [i + 1, e.x, e.y, e.raw]));
    expect(hits).toEqual([[4, 2, 2, 5]]);
  });

  it("Tuning Fork latches asymmetric lanes and fires a synchronized a | a+b | b triple volley worth 2(a + b)", () => {
    // Tuning Fork anchored at (2,2):
    //   wings (1,2) & (3,2), core (2,2), tines (1,3) & (3,3).
    // Left lane arrives at tine (1,3) on t1 (value 2); right lane arrives at tine (3,3) on t2 (value 3).
    const rig = makeState({
      width: 5,
      height: 6,
      player: [
        at("fork", "tuning_fork", 2, 2),
        primed("left", "straight_pipe", 1, 4, 2), // enters tine (1,3) on t1
        primed("right-a", "straight_pipe", 3, 5, 3), // t1 → (3,4)
        at("right-b", "straight_pipe", 3, 4), // t2 → tine (3,3)
        at("c1", "rail_cannon", 1, 1),
        at("c2", "rail_cannon", 2, 1),
        at("c3", "rail_cannon", 3, 1),
      ],
    });
    const { results } = run(rig, 5);
    // t1: left(2) latches in tine (1,3), right(3) steps to (3,4). No sync release yet.
    expect(ofType(results[0].events, "sync_release")).toEqual([]);
    expect(orbValue(results[0].nextState, "player", 1, 3)).toBe(2);
    // t2: right(3) arrives at tine (3,3). Both tines are now loaded at end of t2.
    expect(ofType(results[1].events, "sync_release")).toEqual([]);
    expect(orbValue(results[1].nextState, "player", 1, 3)).toBe(2);
    expect(orbValue(results[1].nextState, "player", 3, 3)).toBe(3);
    // t3: both tines fire together into wings (1,2)=2 & (3,2)=3, and resonator core (2,2) rings 5 on the same tick!
    expect(ofType(results[2].events, "sync_release")).toHaveLength(1);
    expect(ofType(results[2].events, "produce")).toEqual([
      expect.objectContaining({ side: "player", x: 2, y: 2, value: 5, source: "resonator" }),
    ]);
    expect([
      orbValue(results[2].nextState, "player", 1, 2),
      orbValue(results[2].nextState, "player", 2, 2),
      orbValue(results[2].nextState, "player", 3, 2),
    ]).toEqual([2, 5, 3]);
    // t4: all three orbs hit the three cannons simultaneously: 2 | 5 | 3 = 10 = 2(2 + 3)!
    const volley = ofType(results[3].events, "damage")
      .map((d) => [d.x, d.raw])
      .sort((a, b) => a[0] - b[0]);
    expect(volley).toEqual([
      [1, 2],
      [2, 5],
      [3, 3],
    ]);
    expect(results[3].delta.playerRawDamageDealt).toBe(10);
  });

  it("Arc 3 rival twins are honest 180° twins across all rotations and flips, and enemy_tuning_fork fires a 3-column volley South", () => {
    const ARC3_TWINS: Array<[string, string]> = [
      ["sync_gate", "enemy_sync_gate"],
      ["portal_in", "enemy_portal_in"],
      ["portal_out", "enemy_portal_out"],
      ["retaliation_core", "enemy_retaliation_core"],
      ["overflow_core", "enemy_overflow_core"],
      ["fuse_cannon", "enemy_fuse_cannon"],
      ["tuning_fork", "enemy_tuning_fork"],
    ];
    const ROTATIONS: Rotation[] = [0, 1, 2, 3];
    const shape = (c: ReturnType<typeof transformCellDef>) => ({
      dx: c.dx,
      dy: c.dy,
      kind: c.kind,
      ports: c.ports,
      accumulator: c.accumulator,
      portal: c.portal,
      resonator: c.resonator,
      reactiveProducer: c.reactiveProducer,
    });
    for (const [playerId, rivalId] of ARC3_TWINS) {
      const base = DEFS[playerId];
      const twin = DEFS[rivalId];
      expect(twin).toMatchObject({ name: base.name, shortLabel: base.shortLabel, owner: "enemy", cost: 0 });
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const twinCells = twin.cells.map((c) => shape(transformCellDef(c, rotation, flipped)));
          const baseCells = base.cells.map((c) => shape(transformCellDef(c, addRotation(rotation, 2), flipped)));
          expect(twinCells, `${rivalId} r${rotation}${flipped ? " flipped" : ""}`).toEqual(baseCells);
        }
      }
    }

    // Functional check: enemy_tuning_fork anchored at (2,2) has tines at (3,1) and (1,1), wings at (3,2) and (1,2), core at (2,2).
    const rivalFork = makeState({
      enemy: [
        at("efork", "enemy_tuning_fork", 2, 2),
        primed("e-left", "enemy_conduit", 1, 0, 2),
        primed("e-right", "enemy_conduit", 3, 0, 4),
        at("ec1", "enemy_cannon", 1, 3),
        at("ec2", "enemy_cannon", 2, 3),
        at("ec3", "enemy_cannon", 3, 3),
      ],
    });
    const { results } = run(rivalFork, 3);
    // t1: both orbs enter tines; t2: sync release into wings + core rings 6; t3: 2 | 6 | 4 = 12 hits player.
    const hits = ofType(results[2].events, "damage")
      .map((d) => [d.x, d.raw])
      .sort((a, b) => a[0] - b[0]);
    expect(hits).toEqual([
      [1, 2],
      [2, 6],
      [3, 4],
    ]);
    expect(results[2].delta.enemyRawDamageDealt).toBe(12);
  });
});

// ---------------------------------------------------------------------------
// Siphon & Reflector
// ---------------------------------------------------------------------------

describe("Siphon & Reflector", () => {
  it("defines siphon / enemy_siphon and reflector / enemy_reflector as honest 180° twins across all 8 poses", () => {
    expect(isSinkKind("siphon_sink")).toBe(true);
    expect(isSinkKind("reflector")).toBe(false);
    expect(DEFS.siphon).toMatchObject({ name: "Siphon", shortLabel: "SPH", cost: 3, owner: "player" });
    expect(DEFS.siphon.cells[0]).toMatchObject({ kind: "siphon_sink", ports: ports({ S: "input", E: "output" }) });
    expect(DEFS.reflector).toMatchObject({ name: "Reflector", shortLabel: "RFL", cost: 3, owner: "player" });
    expect(DEFS.reflector.cells[0]).toMatchObject({ kind: "reflector", ports: ports({ E: "output" }) });

    const TWINS: Array<[string, string]> = [
      ["siphon", "enemy_siphon"],
      ["reflector", "enemy_reflector"],
    ];
    const ROTATIONS: Rotation[] = [0, 1, 2, 3];
    for (const [playerId, rivalId] of TWINS) {
      const base = DEFS[playerId];
      const twin = DEFS[rivalId];
      expect(twin).toMatchObject({ name: base.name, shortLabel: base.shortLabel, owner: "enemy", cost: 0 });
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const twinCells = twin.cells.map((c) => {
            const t = transformCellDef(c, rotation, flipped);
            return { dx: t.dx, dy: t.dy, kind: t.kind, ports: t.ports };
          });
          const baseCells = base.cells.map((c) => {
            const t = transformCellDef(c, addRotation(rotation, 2), flipped);
            return { dx: t.dx, dy: t.dy, kind: t.kind, ports: t.ports };
          });
          expect(twinCells, `${rivalId} r${rotation}${flipped ? " flipped" : ""}`).toEqual(baseCells);
        }
      }
    }
  });

  it("Siphon steals the first resting opposing orb WHOLE (uncapped), passes through empty tiles, and emits it out E next tick", () => {
    // Player Siphon at (1,2) triggered by a 1-orb from (1,3), routed East into Rail Cannon at (2,2) rot 3 (W in).
    // Enemy column 1 has an empty conduit at (1,4), an orb-holding conduit (value 32) at (1,2), and another (value 5) at (1,0).
    const state = makeState({
      player: [
        primed("trig", "straight_pipe", 1, 3, 1),
        at("siph", "siphon", 1, 2),
        at("cannon", "rail_cannon", 2, 2, 1), // S → W input when rotated 90° CW
      ],
      enemy: [
        at("e-front-empty", "enemy_conduit", 1, 4),
        primed("e-mid", "enemy_conduit", 1, 1, 32), // moves to (1,2) in Step 2!
        at("e-mid-dest", "enemy_conduit", 1, 2),
        at("e-back", "enemy_emitter", 1, 0), // produces a 2-orb in Step 6
      ],
    });
    const r1 = stepTick(state, DEFS);
    // Step 2 moves enemy's 32-orb from (1,1) → (1,2); Step 6 produces 2 at (1,0).
    // Step 6b scans enemy col 1 front-to-back: (1,4) empty → (1,2) has 32 → STEAL whole 32!
    expect(ofType(r1.events, "siphon_tap")).toEqual([
      {
        type: "siphon_tap",
        sourceSide: "player",
        targetSide: "enemy",
        receiverSide: "player",
        fromX: 1,
        fromY: 2,
        targetX: 1,
        targetY: 2,
        receiverX: 1,
        receiverY: 2,
        value: 32,
        triggerValue: 1,
        column: 1,
      },
    ]);
    expect(orbValue(r1.nextState, "enemy", 1, 2)).toBeNull();
    expect(orbValue(r1.nextState, "enemy", 1, 0)).toBe(2); // behind the stolen orb: untouched
    expect(orbValue(r1.nextState, "player", 1, 2)).toBe(32);

    // Tick 2: stolen 32-orb departs Siphon's E port into the Rail Cannon for 32 damage!
    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", x: 2, y: 2, raw: 32 }),
    ]);
    expect(orbValue(r2.nextState, "player", 1, 2)).toBeNull();
  });

  it("stolen orb gets a fresh orb ID clean of momentumStreak and echoedFromPieceId", () => {
    const state = makeState({
      player: [primed("trig", "straight_pipe", 1, 3, 1), at("siph", "siphon", 1, 2)],
      enemy: [
        primed("e-mom-feed", "enemy_conduit", 1, 1, 4),
        at("e-mom", "enemy_momentum_straight", 1, 2),
      ],
    });
    const r1 = stepTick(state, DEFS);
    // Enemy 4-orb entered momentum rail at (1,2) → became 5 with momentumStreak 1, then stolen by Siphon.
    expect(ofType(r1.events, "siphon_tap")).toEqual([
      expect.objectContaining({ value: 5, targetX: 1, targetY: 2 }),
    ]);
    const stolenOrb = cell(r1.nextState, "player", 1, 2).orb;
    expect(stolenOrb).toEqual({ id: expect.any(Number), value: 5 });
    expect(stolenOrb?.momentumStreak).toBeUndefined();
    expect(stolenOrb?.echoedFromPieceId).toBeUndefined();
  });

  it("enemy Siphon steals a player orb whole and emits it out W next tick", () => {
    // Put a resting 11-orb on player col 2 (step 2 moves it from (2,4) to (2,3))
    const rig = makeState({
      player: [primed("p-feed", "straight_pipe", 2, 4, 11), at("p-mid", "straight_pipe", 2, 3)],
      enemy: [
        primed("e-trig", "enemy_conduit", 2, 1, 2),
        at("e-siph", "enemy_siphon", 2, 2), // N in, W out
        at("e-cannon", "enemy_cannon", 1, 2, 1), // N rotated 90° CW → E input!
      ],
    });
    const r1 = stepTick(rig, DEFS);
    expect(ofType(r1.events, "siphon_tap")).toEqual([
      {
        type: "siphon_tap",
        sourceSide: "enemy",
        targetSide: "player",
        receiverSide: "enemy",
        fromX: 2,
        fromY: 2,
        targetX: 2,
        targetY: 3,
        receiverX: 2,
        receiverY: 2,
        value: 11,
        triggerValue: 2,
        column: 2,
      },
    ]);
    expect(orbValue(r1.nextState, "player", 2, 3)).toBeNull();
    expect(orbValue(r1.nextState, "enemy", 2, 2)).toBe(11);

    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "enemy", targetSide: "player", x: 1, y: 2, raw: 11 }),
    ]);
  });

  it("Capacitor vault immunity: Siphon NEVER steals storedValue, but CAN steal a Capacitor's released orb", () => {
    // Enemy Capacitor at (0,3) (N & E in, S out, releaseEvery 3).
    // Tick 1: 5-orb enters Capacitor → storedValue = 5, orb = null, countdown 3 → 2.
    //   Player Siphon fires on Tick 1 → passes right through Capacitor and misses (no orb behind it).
    // Tick 2: Capacitor counts 2 → 1 (storedValue = 5, orb = null).
    // Tick 3: Capacitor releases 5 into state.orb! Player Siphon fires on Tick 3 → steals the released 5!
    const state = makeState({
      player: [
        primed("p-feed1", "straight_pipe", 0, 2, 1), // fires Siphon on tick 1
        at("p-siph", "siphon", 0, 1),
        at("p-wait1", "straight_pipe", 0, 3),
        primed("p-feed3", "straight_pipe", 0, 4, 1), // t1→(0,3), t2→(0,2), t3→Siphon!
      ],
      enemy: [
        primed("e-cap-feed", "enemy_conduit", 0, 2, 5), // enters Capacitor on tick 1
        at("e-cap", "enemy_capacitor", 0, 3), // N/E in, S out
      ],
    });
    const { results } = run(state, 3);

    // Tick 1: Capacitor banks 5 (vaulted); Siphon misses and storedValue stays 5!
    expect(ofType(results[0].events, "accumulate_charge")).toEqual([
      expect.objectContaining({ side: "enemy", x: 0, y: 3, storedValue: 5 }),
    ]);
    expect(ofType(results[0].events, "siphon_miss")).toEqual([
      { type: "siphon_miss", sourceSide: "player", targetSide: "enemy", fromX: 0, fromY: 1, column: 0 },
    ]);
    expect(cell(results[0].nextState, "enemy", 0, 3).storedValue).toBe(5);
    expect(orbValue(results[0].nextState, "enemy", 0, 3)).toBeNull();

    // Tick 2: still vaulted (storedValue = 5).
    expect(cell(results[1].nextState, "enemy", 0, 3).storedValue).toBe(5);

    // Tick 3: Capacitor releases 5 into state.orb (Step 5), and Siphon steals it whole (Step 6b)!
    expect(ofType(results[2].events, "accumulate_release")).toEqual([
      expect.objectContaining({ side: "enemy", x: 0, y: 3, value: 5 }),
    ]);
    expect(ofType(results[2].events, "siphon_tap")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", targetX: 0, targetY: 3, value: 5 }),
    ]);
    expect(orbValue(results[2].nextState, "enemy", 0, 3)).toBeNull();
    expect(orbValue(results[2].nextState, "player", 0, 1)).toBe(5);
  });

  it("Siphon can fire EVERY consecutive tick with zero self-clash (departing loot clears before trigger arrives)", () => {
    const state = makeState({
      player: [
        primed("f1", "straight_pipe", 1, 2, 1), // arrives tick 1
        primed("f2", "straight_pipe", 1, 3, 1), // t1→(1,2), arrives tick 2
        primed("f3", "straight_pipe", 1, 4, 1), // t1→(1,3), t2→(1,2), arrives tick 3
        at("siph", "siphon", 1, 1),
        at("cannon", "rail_cannon", 2, 1, 1), // W input
      ],
      enemy: [
        // Three enemy orbs staged in col 1 so one rests on (1,3) on each of ticks 1, 2, 3.
        primed("e1", "enemy_conduit", 1, 2, 4), // t1→(1,3) stolen t1
        primed("e2", "enemy_conduit", 1, 1, 6), // t1→(1,2), t2→(1,3) stolen t2
        primed("e3", "enemy_conduit", 1, 0, 8), // t1→(1,1), t2→(1,2), t3→(1,3) stolen t3
        at("e-catch", "enemy_conduit", 1, 3),
      ],
    });
    const { results } = run(state, 4);
    expect(results.flatMap((r) => ofType(r.events, "orb_clash"))).toEqual([]);
    expect(results.map((r) => ofType(r.events, "siphon_tap").map((e) => e.value))).toEqual([[4], [6], [8], []]);
    expect(results.map((r) => ofType(r.events, "damage").map((e) => e.raw))).toEqual([[], [4], [6], [8]]);
  });

  it("Armor stops Siphon beams (stoppedByArmor) and protects orbs behind it, while orbs in front are still stolen", () => {
    const blocked = stepTick(
      makeState({
        player: [primed("trig", "straight_pipe", 0, 2, 2), at("siph", "siphon", 0, 1)],
        enemy: [
          at("e-armor", "enemy_spacer", 0, 3),
          at("e-core", "enemy_emitter", 0, 1), // produces 2 behind Armor on tick 1
        ],
      }),
      DEFS,
    );
    expect(ofType(blocked.events, "siphon_tap")).toEqual([]);
    expect(ofType(blocked.events, "siphon_miss")).toEqual([
      {
        type: "siphon_miss",
        sourceSide: "player",
        targetSide: "enemy",
        fromX: 0,
        fromY: 1,
        column: 0,
        stoppedByArmor: true,
        stopX: 0,
        stopY: 3,
      },
    ]);
    expect(orbValue(blocked.nextState, "enemy", 0, 1)).toBe(2);

    // An orb IN FRONT of Armor is stolen before the beam reaches the Armor.
    const inFront = stepTick(
      makeState({
        player: [primed("trig", "straight_pipe", 0, 2, 2), at("siph", "siphon", 0, 1)],
        enemy: [
          at("e-armor", "enemy_spacer", 0, 2),
          at("e-front", "enemy_emitter", 0, 4), // produces 2 in front of Armor
        ],
      }),
      DEFS,
    );
    expect(ofType(inFront.events, "siphon_tap")).toEqual([
      expect.objectContaining({ targetX: 0, targetY: 4, value: 2 }),
    ]);
    expect(ofType(inFront.events, "siphon_miss")).toEqual([]);
    expect(orbValue(inFront.nextState, "player", 0, 1)).toBe(2);
  });

  it("Siphon checks Crossover lane A first, then lane B (and two Siphons can drain both lanes cleanly)", () => {
    // Enemy Crossover at (1,2): lane A N→S, lane B E→W.
    // Tick 1: 3 enters lane A from N (1,1); 7 enters lane B from E (2,2).
    const oneSiphon = stepTick(
      makeState({
        player: [primed("trig", "straight_pipe", 1, 2, 1), at("siph", "siphon", 1, 1)],
        enemy: [
          primed("e-north", "enemy_conduit", 1, 1, 3),
          primed("e-east", "enemy_conduit", 2, 2, 7, 1), // S rotated 90° CW → W output!
          at("e-xov", "enemy_crossover", 1, 2),
        ],
      }),
      DEFS,
    );
    expect(ofType(oneSiphon.events, "siphon_tap")).toEqual([
      expect.objectContaining({ targetX: 1, targetY: 2, value: 3 }),
    ]);
    expect(cell(oneSiphon.nextState, "enemy", 1, 2).orb).toBeNull();
    expect(cell(oneSiphon.nextState, "enemy", 1, 2).secondaryOrb?.value).toBe(7);

    // Only lane B populated → Siphon steals lane B directly.
    const laneBOnly = stepTick(
      makeState({
        player: [primed("trig", "straight_pipe", 1, 2, 1), at("siph", "siphon", 1, 1)],
        enemy: [
          primed("e-east", "enemy_conduit", 2, 2, 7, 1),
          at("e-xov", "enemy_crossover", 1, 2),
        ],
      }),
      DEFS,
    );
    expect(ofType(laneBOnly.events, "siphon_tap")).toEqual([
      expect.objectContaining({ targetX: 1, targetY: 2, value: 7 }),
    ]);
    expect(cell(laneBOnly.nextState, "enemy", 1, 2).secondaryOrb).toBeNull();

    // Two player Siphons in column 1 drain BOTH lane A (3) and lane B (7) on the same tick!
    const twoSiphons = stepTick(
      makeState({
        player: [
          primed("trig1", "straight_pipe", 1, 1, 1),
          at("siph1", "siphon", 1, 0),
          primed("trig2", "straight_pipe", 1, 4, 1),
          at("siph2", "siphon", 1, 3),
        ],
        enemy: [
          primed("e-north", "enemy_conduit", 1, 1, 3),
          primed("e-east", "enemy_conduit", 2, 2, 7, 1),
          at("e-xov", "enemy_crossover", 1, 2),
        ],
      }),
      DEFS,
    );
    expect(ofType(twoSiphons.events, "siphon_tap").map((e) => [e.receiverY, e.value])).toEqual([
      [0, 3],
      [3, 7],
    ]);
    expect(orbValue(twoSiphons.nextState, "player", 1, 0)).toBe(3);
    expect(orbValue(twoSiphons.nextState, "player", 1, 3)).toBe(7);
    expect(cell(twoSiphons.nextState, "enemy", 1, 2).orb).toBeNull();
    expect(cell(twoSiphons.nextState, "enemy", 1, 2).secondaryOrb).toBeNull();
  });

  it("simultaneous Siphon vs. Siphon settles from ONE shared post-step-6 snapshot (never steals freshly delivered loot)", () => {
    // Only Enemy has a resting 9-orb in col 2 (Player has no resting orb).
    // Both sides fire Siphon in col 2 on Tick 1.
    // Player steals 9; Enemy MUST miss rather than stealing the 9 just delivered to Player's Siphon!
    const oneSided = stepTick(
      makeState({
        player: [primed("p-trig", "straight_pipe", 2, 3, 1), at("p-siph", "siphon", 2, 2)],
        enemy: [
          primed("e-trig", "enemy_conduit", 2, 2, 1),
          at("e-siph", "enemy_siphon", 2, 3),
          primed("e-orb-src", "enemy_conduit", 2, 0, 9),
          at("e-orb-dst", "enemy_conduit", 2, 1),
        ],
      }),
      DEFS,
    );
    expect(ofType(oneSided.events, "siphon_tap")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", receiverSide: "player", value: 9 }),
    ]);
    expect(ofType(oneSided.events, "siphon_miss")).toEqual([
      expect.objectContaining({ sourceSide: "enemy", targetSide: "player", column: 2 }),
    ]);
    expect(orbValue(oneSided.nextState, "player", 2, 2)).toBe(9);
    expect(orbValue(oneSided.nextState, "enemy", 2, 3)).toBeNull();

    // Both sides have a resting orb → clean swap!
    const swap = stepTick(
      makeState({
        player: [
          primed("p-trig", "straight_pipe", 2, 2, 1),
          at("p-siph", "siphon", 2, 1),
          primed("p-orb-src", "straight_pipe", 2, 4, 5),
          at("p-orb-dst", "straight_pipe", 2, 3),
        ],
        enemy: [
          primed("e-trig", "enemy_conduit", 2, 2, 1),
          at("e-siph", "enemy_siphon", 2, 3),
          primed("e-orb-src", "enemy_conduit", 2, 0, 7),
          at("e-orb-dst", "enemy_conduit", 2, 1),
        ],
      }),
      DEFS,
    );
    expect(ofType(swap.events, "siphon_tap").map((e) => [e.sourceSide, e.targetSide, e.value])).toEqual([
      ["player", "enemy", 7],
      ["enemy", "player", 5],
    ]);
    expect(orbValue(swap.nextState, "player", 2, 1)).toBe(7);
    expect(orbValue(swap.nextState, "enemy", 2, 3)).toBe(5);
  });

  it("frozen Siphon holds incoming trigger orb (heldSinkTrigger) and fires its beam on thaw without leaking out East", () => {
    const state = makeState({
      player: [
        primed("p-trig", "straight_pipe", 0, 3, 2),
        at("p-siph", "siphon", 0, 2),
        at("p-east", "straight_pipe", 1, 2, 1), // E-facing pipe receiving from Siphon's E output
      ],
      enemy: [
        at("e-core", "enemy_emitter", 0, 1),
        at("e-pipe", "enemy_conduit", 0, 2),
      ],
    });
    // Pre-freeze the Siphon for 1 turn.
    cell(state, "player", 0, 2).frozenTurns = 1;
    // Tick 1 (frozen): trigger orb moves into Siphon and is held; Siphon does not fire yet.
    const r1 = stepTick(state, DEFS);
    expect(ofType(r1.events, "orb_blocked")).toEqual([]);
    expect(ofType(r1.events, "siphon_tap")).toEqual([]);
    expect(ofType(r1.events, "siphon_miss")).toEqual([]);
    expect(orbValue(r1.nextState, "player", 0, 2)).toBe(2);
    expect(cell(r1.nextState, "player", 0, 2).heldSinkTrigger).toBe(true);
    expect(cell(r1.nextState, "player", 0, 2).frozenTurns).toBe(0);
    expect(orbValue(r1.nextState, "enemy", 0, 1)).toBe(2); // enemy emitter produced 2

    // Tick 2 (thaw): enemy 2 advances to (0, 2); held trigger fires Siphon beam (does NOT exit East!), stealing it!
    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "orb_move").filter((e) => e.side === "player" && e.fromX === 0 && e.fromY === 2)).toEqual([]);
    expect(ofType(r2.events, "siphon_tap")).toEqual([
      expect.objectContaining({
        sourceSide: "player",
        targetSide: "enemy",
        receiverSide: "player",
        fromX: 0,
        fromY: 2,
        targetX: 0,
        targetY: 2,
        value: 2,
        triggerValue: 2,
      }),
    ]);
    // Stolen loot 2 now sits on the Siphon WITHOUT heldSinkTrigger, ready to exit East next tick!
    expect(orbValue(r2.nextState, "player", 0, 2)).toBe(2);
    expect(cell(r2.nextState, "player", 0, 2).heldSinkTrigger).toBeUndefined();
    expect(orbValue(r2.nextState, "player", 1, 2)).toBeNull();

    // Tick 3: stolen loot exits East into p-east cleanly.
    const r3 = stepTick(r2.nextState, DEFS);
    expect(ofType(r3.events, "orb_move")).toContainEqual(
      expect.objectContaining({ side: "player", fromX: 0, fromY: 2, toX: 1, toY: 2, value: 2 }),
    );
    expect(orbValue(r3.nextState, "player", 1, 2)).toBe(2);
  });

  it("frozen Siphon distinguishes stolen loot (exits East on thaw) from trigger orbs, and clashes if a trigger hits frozen stolen loot", () => {
    // Stage stolen loot (value 7, no heldSinkTrigger) on a frozen Siphon.
    let base = makeState({
      player: [
        at("p-trig", "straight_pipe", 0, 3),
        at("p-siph", "siphon", 0, 2),
        at("p-east", "straight_pipe", 1, 2, 1),
      ],
      enemy: [at("e-pipe", "enemy_conduit", 0, 4)],
    });
    base = patchPlayerCell(base, "p-siph", { orb: { id: 901, value: 7 }, frozenTurns: 1 });
    cell(base, "enemy", 0, 4).orb = { id: 902, value: 5 };

    // Case 1: no trigger arrives → loot stays paused while frozen, then exits East on thaw (never fires a beam).
    const c1t1 = stepTick(base, DEFS);
    expect(orbValue(c1t1.nextState, "player", 0, 2)).toBe(7);
    expect(cell(c1t1.nextState, "player", 0, 2).frozenTurns).toBe(0);
    expect(ofType(c1t1.events, "siphon_tap")).toEqual([]);
    expect(ofType(c1t1.events, "siphon_miss")).toEqual([]);

    const c1t2 = stepTick(c1t1.nextState, DEFS);
    expect(ofType(c1t2.events, "siphon_tap")).toEqual([]);
    expect(ofType(c1t2.events, "siphon_miss")).toEqual([]);
    expect(ofType(c1t2.events, "orb_move")).toContainEqual(
      expect.objectContaining({ side: "player", fromX: 0, fromY: 2, toX: 1, toY: 2, value: 7 }),
    );
    expect(orbValue(c1t2.nextState, "player", 1, 2)).toBe(7);
    expect(orbValue(c1t2.nextState, "player", 0, 2)).toBeNull();

    // Case 2: trigger orb arrives while stolen loot 7 is sitting frozen on the Siphon → orb_clash cancels both!
    const withTrigger = setPlayerOrb(base, "p-trig", 3);
    const c2 = stepTick(withTrigger, DEFS);
    expect(ofType(c2.events, "orb_clash")).toEqual([
      expect.objectContaining({ side: "player", x: 0, y: 2, cancelledValues: [7, 3] }),
    ]);
    expect(ofType(c2.events, "siphon_tap")).toEqual([]);
    expect(ofType(c2.events, "siphon_miss")).toEqual([]);
    expect(orbValue(c2.nextState, "player", 0, 2)).toBeNull();
    expect(cell(c2.nextState, "player", 0, 2).heldSinkTrigger).toBeUndefined();

    // Case 3: stolen loot (no heldSinkTrigger) exits East on the thaw tick, so a fresh trigger
    // arriving on that same thaw tick enters cleanly and fires the Siphon!
    const c3Start = setPlayerOrb(c1t1.nextState, "p-trig", 3);
    cell(c3Start, "enemy", 0, 4).orb = { id: 905, value: 5 };
    // Freeze the enemy conduit so its 5-orb stays at (0, 4) for the Siphon to steal.
    cell(c3Start, "enemy", 0, 4).frozenTurns = 1;
    const c3 = stepTick(c3Start, DEFS);
    expect(ofType(c3.events, "orb_clash")).toEqual([]);
    expect(ofType(c3.events, "orb_move")).toContainEqual(
      expect.objectContaining({ side: "player", fromX: 0, fromY: 2, toX: 1, toY: 2, value: 7 }),
    );
    expect(orbValue(c3.nextState, "player", 1, 2)).toBe(7);
    expect(ofType(c3.events, "siphon_tap")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", targetX: 0, targetY: 4, value: 5, triggerValue: 3 }),
    ]);
    expect(orbValue(c3.nextState, "player", 0, 2)).toBe(5);
    expect(cell(c3.nextState, "player", 0, 2).heldSinkTrigger).toBeUndefined();

    // Case 4: held trigger orb (`heldSinkTrigger: true`) on thaw + fresh trigger arriving on thaw →
    // single-fire rule: orb_clash cancels both rather than firing one Siphon twice!
    let heldTrig = patchPlayerCell(c1t1.nextState, "p-siph", { orb: { id: 910, value: 4 }, heldSinkTrigger: true });
    heldTrig = setPlayerOrb(heldTrig, "p-trig", 3);
    const c4 = stepTick(heldTrig, DEFS);
    expect(ofType(c4.events, "orb_clash")).toEqual([
      expect.objectContaining({ side: "player", x: 0, y: 2, cancelledValues: [4, 3] }),
    ]);
    expect(ofType(c4.events, "siphon_tap")).toEqual([]);
    expect(ofType(c4.events, "siphon_miss")).toEqual([]);
    expect(orbValue(c4.nextState, "player", 0, 2)).toBeNull();
    expect(cell(c4.nextState, "player", 0, 2).heldSinkTrigger).toBeUndefined();
  });

  it("rival Siphon can steal a held trigger orb off a frozen sink and clears heldSinkTrigger", () => {
    let state = makeState({
      player: [
        primed("p-trig", "straight_pipe", 2, 3, 6),
        at("p-siph", "siphon", 2, 2),
      ],
      enemy: [
        at("e-trig", "enemy_conduit", 2, 1),
        at("e-siph", "enemy_siphon", 2, 2),
      ],
    });
    // Freeze player Siphon for 1 turn; trigger 6 arrives on tick 1 and is held.
    state = patchPlayerCell(state, "p-siph", { frozenTurns: 1 });
    // Enemy Siphon fires on tick 1 (Step 6b runs after Step 3 catches player's 6 on the frozen Siphon!).
    cell(state, "enemy", 2, 1).orb = { id: 801, value: 1 };

    const r1 = stepTick(state, DEFS);
    expect(ofType(r1.events, "siphon_tap")).toEqual([
      expect.objectContaining({
        sourceSide: "enemy",
        targetSide: "player",
        targetX: 2,
        targetY: 2,
        value: 6,
      }),
    ]);
    expect(orbValue(r1.nextState, "player", 2, 2)).toBeNull();
    expect(cell(r1.nextState, "player", 2, 2).heldSinkTrigger).toBeUndefined();
    expect(orbValue(r1.nextState, "enemy", 2, 2)).toBe(6);

    // Tick 2 (thaw): player Siphon has nothing left to fire.
    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "siphon_tap")).toEqual([]);
    expect(ofType(r2.events, "siphon_miss")).toEqual([]);
  });

  it("Reflector bounces Cryo back onto the sender: front enemy tiles freeze, Reflector & tiles behind never freeze, sender's column freezes", () => {
    // Player fires boosted Cryo (value 4 → 2-tick freeze) up col 1.
    // Enemy col 1: conduit at (1,4) IN FRONT of Reflector at (1,2), emitter at (1,0) BEHIND Reflector.
    // Player col 1: pipe at (1,0), Cryo at (1,2), feed pipe at (1,3).
    const state = makeState({
      player: [
        at("p-front", "straight_pipe", 1, 0),
        at("p-cryo", "cryo_rail", 1, 2),
        primed("p-feed", "straight_pipe", 1, 3, 4),
      ],
      enemy: [
        at("e-front", "enemy_conduit", 1, 4),
        at("e-refl", "enemy_reflector", 1, 2),
        at("e-back", "enemy_emitter", 1, 0),
      ],
    });
    const r = stepTick(state, DEFS);

    // 1. Enemy front tile freezes (no piercedThrough); Reflector & back emitter do NOT freeze!
    expect(cell(r.nextState, "enemy", 1, 4).frozenTurns).toBe(2);
    expect(cell(r.nextState, "enemy", 1, 2).frozenTurns).toBe(0);
    expect(cell(r.nextState, "enemy", 1, 0).frozenTurns).toBe(0);
    expect(orbValue(r.nextState, "enemy", 1, 0)).toBe(2); // back emitter stayed live and produced!

    // 2. beam_reflect emitted for Cryo
    expect(ofType(r.events, "beam_reflect")).toEqual([
      {
        type: "beam_reflect",
        beamKind: "cryo",
        sourceSide: "player",
        reflectorSide: "enemy",
        fromX: 1,
        fromY: 2,
        reflectorX: 1,
        reflectorY: 2,
        column: 1,
      },
    ]);

    // 3. Player's own column freezes front-to-back (including the Cryo Rail and feed pipe!) with duration 2
    for (const y of [0, 2, 3]) expect(cell(r.nextState, "player", 1, y).frozenTurns).toBe(2);

    expect(ofType(r.events, "slow_hit")).toEqual([
      {
        type: "slow_hit",
        sourceSide: "player",
        targetSide: "enemy",
        fromX: 1,
        fromY: 2,
        targetX: 1,
        targetY: 4,
        duration: 2,
        orbValue: 4,
      },
      {
        type: "slow_hit",
        sourceSide: "enemy",
        targetSide: "player",
        fromX: 1,
        fromY: 2,
        targetX: 1,
        targetY: 0,
        duration: 2,
        orbValue: 4,
        piercedThrough: true,
        reflected: true,
        reflectorX: 1,
        reflectorY: 2,
      },
      {
        type: "slow_hit",
        sourceSide: "enemy",
        targetSide: "player",
        fromX: 1,
        fromY: 2,
        targetX: 1,
        targetY: 2,
        duration: 2,
        orbValue: 4,
        piercedThrough: true,
        reflected: true,
        reflectorX: 1,
        reflectorY: 2,
      },
      {
        type: "slow_hit",
        sourceSide: "enemy",
        targetSide: "player",
        fromX: 1,
        fromY: 2,
        targetX: 1,
        targetY: 3,
        duration: 2,
        orbValue: 4,
        piercedThrough: true,
        reflected: true,
        reflectorX: 1,
        reflectorY: 2,
      },
    ]);
  });

  it("Reflector vs. Cryo: 1-bounce max (second Reflector stops without freezing or bouncing) and Armor stops bounced Cryo", () => {
    // Two Reflectors facing each other in col 0: Player Reflector at (0,0) in front of Player Cryo at (0,2),
    // Enemy Reflector at (0,4).
    const doubleMirror = stepTick(
      makeState({
        player: [
          at("p-refl", "reflector", 0, 0),
          at("p-cryo", "cryo_rail", 0, 2),
          primed("p-feed", "straight_pipe", 0, 3, 2),
        ],
        enemy: [at("e-refl", "enemy_reflector", 0, 4)],
      }),
      DEFS,
    );
    // Only ONE beam_reflect; NEITHER reflector freezes; Player Cryo behind Player Reflector stays unfrozen!
    expect(ofType(doubleMirror.events, "beam_reflect")).toHaveLength(1);
    expect(ofType(doubleMirror.events, "slow_hit")).toEqual([]);
    expect(ofType(doubleMirror.events, "slow_miss")).toEqual([
      {
        type: "slow_miss",
        sourceSide: "enemy",
        targetSide: "player",
        fromX: 0,
        fromY: 4,
        column: 0,
        reflected: true,
        reflectorX: 0,
        reflectorY: 4,
      },
    ]);
    expect(cell(doubleMirror.nextState, "enemy", 0, 4).frozenTurns).toBe(0);
    expect(cell(doubleMirror.nextState, "player", 0, 0).frozenTurns).toBe(0);
    expect(cell(doubleMirror.nextState, "player", 0, 2).frozenTurns).toBe(0);

    // Enemy Cryo bounced off Player Reflector is stopped by Enemy Armor in front of Enemy Cryo.
    const armorStop = stepTick(
      makeState({
        player: [at("p-refl", "reflector", 2, 0)],
        enemy: [
          primed("e-feed", "enemy_conduit", 2, 1, 2),
          at("e-cryo", "enemy_cryo", 2, 2),
          at("e-armor", "enemy_spacer", 2, 4),
        ],
      }),
      DEFS,
    );
    expect(ofType(armorStop.events, "beam_reflect")).toEqual([
      expect.objectContaining({ beamKind: "cryo", sourceSide: "enemy", reflectorSide: "player", reflectorX: 2, reflectorY: 0 }),
    ]);
    expect(ofType(armorStop.events, "slow_hit")).toEqual([
      expect.objectContaining({
        sourceSide: "player",
        targetSide: "enemy",
        targetX: 2,
        targetY: 4,
        stoppedByArmor: true,
        reflected: true,
        reflectorX: 2,
        reflectorY: 0,
      }),
    ]);
    expect(cell(armorStop.nextState, "enemy", 2, 4).frozenTurns).toBe(1);
    expect(cell(armorStop.nextState, "enemy", 2, 2).frozenTurns).toBe(0); // shielded behind armor
    expect(cell(armorStop.nextState, "player", 2, 0).frozenTurns).toBe(0);
  });

  it("Reflector bounces Siphon back onto sender, steals sender's resting orb, and emits it out Reflector's side port next tick", () => {
    // Player fires Siphon at (2,1) with a resting 12-orb at (2,3) behind it.
    // Enemy has Reflector at (2,3) (W out) feeding Enemy Rail Cannon at (1,3) (E in = rot 1).
    const state = makeState({
      player: [
        primed("p-trig", "straight_pipe", 2, 2, 2),
        at("p-siph", "siphon", 2, 1),
        primed("p-orb-src", "straight_pipe", 2, 4, 12),
        at("p-orb-dst", "straight_pipe", 2, 3), // holds 12 after Step 2!
      ],
      enemy: [
        at("e-refl", "enemy_reflector", 2, 3), // W output
        at("e-cannon", "enemy_cannon", 1, 3, 1), // N rotated 90° CW → E input
        at("e-back", "enemy_emitter", 2, 0), // behind Reflector: protected!
      ],
    });
    const r1 = stepTick(state, DEFS);
    expect(ofType(r1.events, "beam_reflect")).toEqual([
      {
        type: "beam_reflect",
        beamKind: "siphon",
        sourceSide: "player",
        reflectorSide: "enemy",
        fromX: 2,
        fromY: 1,
        reflectorX: 2,
        reflectorY: 3,
        column: 2,
      },
    ]);
    expect(ofType(r1.events, "siphon_tap")).toEqual([
      {
        type: "siphon_tap",
        sourceSide: "player",
        targetSide: "player",
        receiverSide: "enemy",
        fromX: 2,
        fromY: 1,
        targetX: 2,
        targetY: 3,
        receiverX: 2,
        receiverY: 3,
        value: 12,
        triggerValue: 2,
        column: 2,
        reflected: true,
        reflectorX: 2,
        reflectorY: 3,
      },
    ]);
    // Player lost the 12-orb; Enemy Reflector now holds it; Enemy emitter behind Reflector kept its 2-orb!
    expect(orbValue(r1.nextState, "player", 2, 3)).toBeNull();
    expect(orbValue(r1.nextState, "player", 2, 1)).toBeNull();
    expect(orbValue(r1.nextState, "enemy", 2, 3)).toBe(12);
    expect(orbValue(r1.nextState, "enemy", 2, 0)).toBe(2);

    // Tick 2: Enemy Reflector emits the stolen 12-orb West into Enemy Rail Cannon → 12 dmg to Player!
    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "enemy", targetSide: "player", x: 1, y: 3, raw: 12 }),
    ]);
    expect(orbValue(r2.nextState, "enemy", 2, 3)).toBeNull();
  });

  it("Player Reflector bounces Enemy Siphon and delivers stolen enemy orb out East next tick", () => {
    const state = makeState({
      player: [
        at("p-refl", "reflector", 1, 1), // E output
        at("p-cannon", "rail_cannon", 2, 1, 1), // S rotated 90° CW → W input
      ],
      enemy: [
        primed("e-trig", "enemy_conduit", 1, 2, 1),
        at("e-siph", "enemy_siphon", 1, 3),
        at("e-core", "enemy_emitter", 1, 0), // produces 2 in Step 6
      ],
    });
    const r1 = stepTick(state, DEFS);
    expect(ofType(r1.events, "beam_reflect")).toEqual([
      expect.objectContaining({ beamKind: "siphon", sourceSide: "enemy", reflectorSide: "player", reflectorX: 1, reflectorY: 1 }),
    ]);
    expect(ofType(r1.events, "siphon_tap")).toEqual([
      expect.objectContaining({
        sourceSide: "enemy",
        targetSide: "enemy",
        receiverSide: "player",
        targetX: 1,
        targetY: 0,
        receiverX: 1,
        receiverY: 1,
        value: 2,
        reflected: true,
      }),
    ]);
    expect(orbValue(r1.nextState, "player", 1, 1)).toBe(2);

    const r2 = stepTick(r1.nextState, DEFS);
    expect(ofType(r2.events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", x: 2, y: 1, raw: 2 }),
    ]);
  });

  it("Reflector vs. Siphon edge cases: 1-bounce max, sender Armor stop, orb in front of Reflector, and double reflected delivery clash", () => {
    // 1. 1-bounce max: Player Siphon hits Enemy Reflector, bounces back, hits Player Reflector → stops with siphon_miss (no second bounce).
    const doubleMirror = stepTick(
      makeState({
        player: [
          at("p-refl", "reflector", 0, 0),
          at("p-siph", "siphon", 0, 2),
          primed("p-trig", "straight_pipe", 0, 3, 1),
          at("p-core", "pulse_core", 0, 4), // behind player reflector (would be safe even if it had an orb)
        ],
        enemy: [at("e-refl", "enemy_reflector", 0, 4)],
      }),
      DEFS,
    );
    expect(ofType(doubleMirror.events, "beam_reflect")).toHaveLength(1);
    expect(ofType(doubleMirror.events, "siphon_tap")).toEqual([]);
    expect(ofType(doubleMirror.events, "siphon_miss")).toEqual([
      {
        type: "siphon_miss",
        sourceSide: "player",
        targetSide: "player",
        fromX: 0,
        fromY: 2,
        column: 0,
        stopX: 0,
        stopY: 0,
        reflected: true,
        reflectorX: 0,
        reflectorY: 4,
      },
    ]);

    // 2. Sender Armor stops bounced Siphon and protects sender's resting orb behind it.
    const senderArmor = stepTick(
      makeState({
        player: [
          at("p-armor", "armor_block", 1, 0),
          at("p-siph", "siphon", 1, 1),
          primed("p-trig", "straight_pipe", 1, 2, 1),
          primed("p-orb-src", "straight_pipe", 1, 4, 8),
          at("p-orb-dst", "straight_pipe", 1, 3),
        ],
        enemy: [at("e-refl", "enemy_reflector", 1, 4)],
      }),
      DEFS,
    );
    expect(ofType(senderArmor.events, "siphon_miss")).toEqual([
      expect.objectContaining({
        sourceSide: "player",
        targetSide: "player",
        stoppedByArmor: true,
        stopX: 1,
        stopY: 0,
        reflected: true,
        reflectorX: 1,
        reflectorY: 4,
      }),
    ]);
    expect(orbValue(senderArmor.nextState, "player", 1, 3)).toBe(8);

    // 3. Orb IN FRONT of Reflector is stolen normally without reflecting.
    const inFront = stepTick(
      makeState({
        player: [primed("p-trig", "straight_pipe", 1, 2, 1), at("p-siph", "siphon", 1, 1)],
        enemy: [
          at("e-refl", "enemy_reflector", 1, 2),
          at("e-front", "enemy_emitter", 1, 4), // produces 2 in front of Reflector
        ],
      }),
      DEFS,
    );
    expect(ofType(inFront.events, "beam_reflect")).toEqual([]);
    expect(ofType(inFront.events, "siphon_tap")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", receiverSide: "player", value: 2 }),
    ]);

    // 4. Two player Siphons in col 1 both reflect off ONE Enemy Reflector and steal two distinct player orbs → clash on the Enemy Reflector!
    const clashRig = stepTick(
      makeState({
        height: 6,
        player: [
          primed("t1", "straight_pipe", 1, 1, 1),
          at("s1", "siphon", 1, 0),
          primed("t2", "straight_pipe", 1, 3, 1),
          at("s2", "siphon", 1, 2),
          primed("orbA-src", "straight_pipe", 1, 5, 3),
          at("xov", "crossover_bridge", 1, 4), // lane A S→N gets 3; lane B W→E gets 5
          primed("orbB-src", "straight_pipe", 0, 4, 5, 1), // S→N rotated 90° CW → W→E!
        ],
        enemy: [at("e-refl", "enemy_reflector", 1, 5)],
      }),
      DEFS,
    );
    expect(ofType(clashRig.events, "siphon_tap").map((e) => e.value)).toEqual([3, 5]);
    expect(ofType(clashRig.events, "orb_clash")).toEqual([
      { type: "orb_clash", side: "enemy", x: 1, y: 5, cancelledValues: [3, 5] },
    ]);
    expect(orbValue(clashRig.nextState, "enemy", 1, 5)).toBeNull();
  });

  it("persists and re-validates CombatState containing Siphon, Reflector, and their new TickEvents", () => {
    const enc: EncounterDefinition = {
      id: "test-siphon-persist",
      name: "Siphon Persist",
      subtitle: "",
      difficulty: 1,
      description: "",
      boardWidth: 5,
      boardHeight: 5,
      playerMaxHp: 20,
      enemyMaxHp: 20,
      playerMaxMana: 3,
      playerStarterPieces: [
        primed("p-trig", "straight_pipe", 2, 2, 2),
        at("p-siph", "siphon", 2, 1),
        primed("p-orb-src", "straight_pipe", 2, 4, 7),
        at("p-orb-dst", "straight_pipe", 2, 3),
      ],
      playerTrayDefIds: ["siphon", "reflector"],
      enemyInitialPieces: [at("e-refl", "enemy_reflector", 2, 3)],
      scriptedEvents: [],
    };
    const start = createCombatState(enc, DEFS);
    const { nextState } = stepTick(start, DEFS, enc);
    expect(nextState.lastTickEvents.some((e) => e.type === "beam_reflect")).toBe(true);
    expect(nextState.lastTickEvents.some((e) => e.type === "siphon_tap")).toBe(true);
    const roundTripped = validateSavedCombatState(JSON.parse(JSON.stringify(nextState)), enc, DEFS);
    expect(roundTripped).not.toBeNull();
    expect(roundTripped?.lastTickEvents).toEqual(nextState.lastTickEvents);
  });
});

// ---------------------------------------------------------------------------
// Arc 4 Welds: Hijack Cannon & Lightning Rod
// ---------------------------------------------------------------------------

describe("Arc 4 welds (Hijack Cannon, Lightning Rod) & rival twins", () => {
  it("defines hijack_cannon / enemy_hijack_cannon and lightning_rod / enemy_lightning_rod as honest 180° twins across all 8 poses", () => {
    expect(DEFS.hijack_cannon).toMatchObject({ name: "Hijack Cannon", shortLabel: "H-SPH", cost: 4, owner: "player" });
    expect(DEFS.lightning_rod).toMatchObject({ name: "Lightning Rod", shortLabel: "L-ROD", cost: 4, owner: "player" });

    const ARC4_TWINS: Array<[string, string]> = [
      ["hijack_cannon", "enemy_hijack_cannon"],
      ["lightning_rod", "enemy_lightning_rod"],
    ];
    const ROTATIONS: Rotation[] = [0, 1, 2, 3];
    const shape = (c: ReturnType<typeof transformCellDef>) => ({
      dx: c.dx,
      dy: c.dy,
      kind: c.kind,
      ports: c.ports,
      slowSink: c.slowSink,
      reactiveProducer: c.reactiveProducer,
    });
    for (const [playerId, rivalId] of ARC4_TWINS) {
      const base = DEFS[playerId];
      const twin = DEFS[rivalId];
      expect(twin).toMatchObject({ name: base.name, shortLabel: base.shortLabel, owner: "enemy", cost: 0 });
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const twinCells = twin.cells.map((c) => shape(transformCellDef(c, rotation, flipped)));
          const baseCells = base.cells.map((c) => shape(transformCellDef(c, addRotation(rotation, 2), flipped)));
          expect(twinCells, `${rivalId} r${rotation}${flipped ? " flipped" : ""}`).toEqual(baseCells);
        }
      }
    }
  });

  it("Hijack Cannon steals a rival orb on Tick T and fires it East out its welded Rail Cannon on Tick T+1", () => {
    const state = makeState({
      player: [
        primed("p-trig", "straight_pipe", 2, 3, 2),
        at("p-hijack", "hijack_cannon", 2, 2), // siphon_sink at (2,2), damage_sink at (3,2)
      ],
      enemy: [
        primed("e-src", "enemy_conduit", 2, 1, 6),
        at("e-dst", "enemy_conduit", 2, 2),
      ],
    });
    const { results } = run(state, 2);

    // Tick 1: trigger enters siphon_sink (2,2), steals enemy 6-orb from (2,2), stages 6 on (2,2).
    expect(ofType(results[0].events, "siphon_tap")).toEqual([
      expect.objectContaining({
        sourceSide: "player",
        targetSide: "enemy",
        receiverSide: "player",
        receiverX: 2,
        receiverY: 2,
        value: 6,
      }),
    ]);
    expect(orbValue(results[0].nextState, "player", 2, 2)).toBe(6);
    expect(orbValue(results[0].nextState, "enemy", 2, 2)).toBeNull();
    expect(ofType(results[0].events, "damage")).toEqual([]);

    // Tick 2: stolen 6-orb exits East from (2,2) into welded Rail Cannon (3,2) and hits for 6!
    expect(ofType(results[1].events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", x: 3, y: 2, raw: 6, hpLoss: 6 }),
    ]);
    expect(results[1].nextState.enemy.hp).toBe(94);
  });

  it("enemy_hijack_cannon steals a player orb on Tick T and fires it West out its welded Rail Cannon on Tick T+1", () => {
    const state = makeState({
      player: [
        primed("p-src", "straight_pipe", 2, 3, 5),
        at("p-dst", "straight_pipe", 2, 2),
      ],
      enemy: [
        primed("e-trig", "enemy_conduit", 2, 0, 2),
        at("e-hijack", "enemy_hijack_cannon", 2, 1), // siphon_sink at (2,1), damage_sink at (1,1)
      ],
    });
    const { results } = run(state, 2);

    expect(ofType(results[0].events, "siphon_tap")).toEqual([
      expect.objectContaining({
        sourceSide: "enemy",
        targetSide: "player",
        receiverSide: "enemy",
        receiverX: 2,
        receiverY: 1,
        value: 5,
      }),
    ]);
    expect(orbValue(results[0].nextState, "enemy", 2, 1)).toBe(5);
    expect(orbValue(results[0].nextState, "player", 2, 2)).toBeNull();

    // Tick 2: stolen 5-orb exits West into welded enemy_cannon (1,1) and hits player for 5!
    expect(ofType(results[1].events, "damage")).toEqual([
      expect.objectContaining({ sourceSide: "enemy", targetSide: "player", x: 1, y: 1, raw: 5, hpLoss: 5 }),
    ]);
    expect(results[1].nextState.player.hp).toBe(95);
  });

  it("Lightning Rod converts unblocked HP loss on T into Cryo on T+1 that freezes the rival column on T+2", () => {
    const state = makeState({
      player: [at("p-rod", "lightning_rod", 2, 1)], // slow_sink (2,1), reactive_producer (2,2)
      enemy: [
        primed("e-src", "enemy_conduit", 2, 2, 3),
        at("e-gun", "enemy_cannon", 2, 3),
        at("e-back", "enemy_emitter", 2, 0),
      ],
    });
    const { results } = run(state, 3);

    // Tick 1: rival deals 3 unblocked HP -> reactive_producer (2,2) emits a 3-orb on T1.
    expect(ofType(results[0].events, "produce")).toContainEqual(
      expect.objectContaining({ side: "player", x: 2, y: 2, value: 3, source: "retaliation" }),
    );
    expect(orbValue(results[0].nextState, "player", 2, 2)).toBe(3);

    // Tick 2: 3-orb moves into slow_sink (2,1) -> 1-tick Cryo beam pierces col 2 on enemy board!
    const hits = ofType(results[1].events, "slow_hit");
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits.every((h) => h.sourceSide === "player" && h.targetSide === "enemy" && h.targetX === 2 && h.duration === 1)).toBe(
      true,
    );
    expect(cell(results[1].nextState, "enemy", 2, 3).frozenTurns).toBe(1);
    expect(cell(results[1].nextState, "enemy", 2, 0).frozenTurns).toBe(1);

    // Tick 3: enemy col 2 was frozen during Tick 3 (emitter did NOT produce, timers decrement 1 -> 0).
    expect(ofType(results[2].events, "produce").filter((e) => e.side === "enemy")).toEqual([]);
    expect(cell(results[2].nextState, "enemy", 2, 3).frozenTurns).toBe(0);
  });

  it("Lightning Rod sums simultaneous multi-hit damage >= 4 into a boosted 2-tick freeze, and enemy_lightning_rod mirrors it South", () => {
    // Two rival cannons deal 2 + 2 = 4 unblocked HP on the same tick -> boosted 2-tick freeze!
    const multiHit = makeState({
      player: [at("p-rod", "lightning_rod", 2, 1)],
      enemy: [
        primed("e-s1", "enemy_conduit", 1, 2, 2),
        at("e-g1", "enemy_cannon", 1, 3),
        primed("e-s2", "enemy_conduit", 3, 2, 2),
        at("e-g2", "enemy_cannon", 3, 3),
        at("e-target", "enemy_conduit", 2, 3),
      ],
    });
    const { results } = run(multiHit, 3);
    expect(ofType(results[0].events, "produce")).toContainEqual(
      expect.objectContaining({ side: "player", x: 2, y: 2, value: 4, source: "retaliation" }),
    );
    expect(ofType(results[1].events, "slow_hit")).toEqual([
      expect.objectContaining({ sourceSide: "player", targetSide: "enemy", targetX: 2, targetY: 3, duration: 2, orbValue: 4 }),
    ]);
    // Still frozen entering Tick 3 (2 -> 1 at end of Tick 3)!
    expect(cell(results[1].nextState, "enemy", 2, 3).frozenTurns).toBe(2);
    expect(cell(results[2].nextState, "enemy", 2, 3).frozenTurns).toBe(1);

    // Honest rival twin: enemy_lightning_rod anchored at (2,2) -> slow_sink (2,2), reactive_producer (2,1).
    const rivalRod = makeState({
      player: [
        primed("p-src", "straight_pipe", 1, 3, 4),
        at("p-gun", "rail_cannon", 1, 2),
        at("p-target", "straight_pipe", 2, 0),
      ],
      enemy: [at("e-rod", "enemy_lightning_rod", 2, 2)],
    });
    const rivalRes = run(rivalRod, 2).results;
    expect(ofType(rivalRes[0].events, "produce")).toContainEqual(
      expect.objectContaining({ side: "enemy", x: 2, y: 1, value: 4, source: "retaliation" }),
    );
    expect(ofType(rivalRes[1].events, "slow_hit")).toEqual([
      expect.objectContaining({ sourceSide: "enemy", targetSide: "player", targetX: 2, targetY: 0, duration: 2, orbValue: 4 }),
    ]);
    expect(cell(rivalRes[1].nextState, "player", 2, 0).frozenTurns).toBe(2);
  });

  it("Lightning Rod does not fire a follow-up Cryo shot if the triggering hit is lethal", () => {
    const state = makeState({
      playerHp: 4,
      player: [at("p-rod", "lightning_rod", 2, 1)],
      enemy: [
        primed("e-src", "enemy_conduit", 2, 2, 4),
        at("e-gun", "enemy_cannon", 2, 3),
      ],
    });
    const t1 = stepTick(state, DEFS);
    expect(t1.nextState.outcome).toBe("defeat");
    expect(t1.nextState.player.hp).toBe(0);

    // Subsequent stepTick is a no-op because combat already ended — no Cryo shot fires!
    const t2 = stepTick(t1.nextState, DEFS);
    expect(t2.events).toEqual([]);
    expect(ofType(t2.events, "slow_hit")).toEqual([]);
    expect(cell(t2.nextState, "enemy", 2, 3).frozenTurns).toBe(0);
  });
});
