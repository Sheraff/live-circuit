import { describe, expect, it } from "vitest";
import { PIECE_DEFS } from "../../content/pieces";
import { cellKey, getAccumulatorConfig } from "../../engine/geometry";
import { createCombatState, getBoardCellMap, stepTick } from "../../engine/simulation";
import type { CombatState, EncounterDefinition, PiecePlacementSpec } from "../../engine/types";
import { pieceStats } from "../FloatingTooltip";
import { computeAccumulatorLedState, computeIntroElbowCues } from "./pcbBoardCompute";
import { computeBoardSeams } from "../svgHelpers";

function makeState(player: PiecePlacementSpec[]): CombatState {
  const encounter: EncounterDefinition = {
    id: "capacitor-led-test",
    name: "Capacitor LED Test",
    subtitle: "",
    difficulty: 1,
    description: "",
    boardWidth: 5,
    boardHeight: 5,
    playerMaxHp: 100,
    enemyMaxHp: 100,
    playerMaxMana: 3,
    playerStarterPieces: player,
    playerTrayDefIds: [],
    enemyInitialPieces: [],
    scriptedEvents: [],
  };
  return createCombatState(encounter, PIECE_DEFS);
}

function getCapRef(state: CombatState, x: number, y: number) {
  const ref = getBoardCellMap(state.player.board, PIECE_DEFS).get(cellKey(x, y));
  if (!ref) throw new Error(`No cell at (${x}, ${y})`);
  return ref;
}

describe("computeAccumulatorLedState", () => {
  it("tracks the real stepTick capacitor lifecycle as 0 -> 1/3 -> 2/3 -> 3/3 (ready) -> 0", () => {
    let state = makeState([
      { instanceId: "cap", defId: "capacitor", x: 2, y: 2, rotation: 0 },
      { instanceId: "in", defId: "straight_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
      { instanceId: "out", defId: "straight_pipe", x: 2, y: 1, rotation: 0 },
    ]);

    const readLed = () => {
      const ref = getCapRef(state, 2, 2);
      return computeAccumulatorLedState(
        ref.state,
        getAccumulatorConfig(ref.cellDef).releaseEvery,
        ref.state.frozenTurns > 0,
      );
    };

    const readTooltipLabels = () => {
      const ref = getCapRef(state, 2, 2);
      return pieceStats(ref.piece, ref.def).map((s) => s.label);
    };

    // Idle before any orb enters: 0/3, hidden, not lit.
    expect(readLed()).toEqual({
      visible: false,
      lit: false,
      ready: false,
      total: 3,
      filled: 0,
      remainingLabel: null,
    });
    expect(readTooltipLabels()).toEqual(["Idle until charged"]);

    // Tick 1: orb enters capacitor & lights fuse (storedValue=3, countdown=2, orb=null) -> 1/3 LEDs.
    state = stepTick(state, PIECE_DEFS).nextState;
    expect(getCapRef(state, 2, 2).state).toMatchObject({ storedValue: 3, countdown: 2, orb: null });
    expect(readLed()).toEqual({
      visible: true,
      lit: true,
      ready: false,
      total: 3,
      filled: 1,
      remainingLabel: "2t",
    });
    expect(readTooltipLabels()).toEqual(["Charge 3", "Fuse 2t"]);

    // Tick 2: fuse ticks down (storedValue=3, countdown=1, orb=null) -> 2/3 LEDs.
    state = stepTick(state, PIECE_DEFS).nextState;
    expect(getCapRef(state, 2, 2).state).toMatchObject({ storedValue: 3, countdown: 1, orb: null });
    expect(readLed()).toEqual({
      visible: true,
      lit: true,
      ready: false,
      total: 3,
      filled: 2,
      remainingLabel: "1t",
    });
    expect(readTooltipLabels()).toEqual(["Charge 3", "Releases next tick"]);

    // Tick 3: release tick — orb sits ON the capacitor tile waiting to exit next tick -> 3/3 LEDs, ready, "OUT".
    state = stepTick(state, PIECE_DEFS).nextState;
    expect(getCapRef(state, 2, 2).state).toMatchObject({ storedValue: 0, countdown: 3 });
    expect(getCapRef(state, 2, 2).state.orb?.value).toBe(3);
    expect(readLed()).toEqual({
      visible: true,
      lit: true,
      ready: true,
      total: 3,
      filled: 3,
      remainingLabel: "OUT",
    });
    expect(readTooltipLabels()).toEqual(["Orb 3", "Released · exits next tick"]);

    // Tick 4: released orb moves out onto the north pipe -> back to 0/3, hidden, idle.
    state = stepTick(state, PIECE_DEFS).nextState;
    expect(getCapRef(state, 2, 1).state.orb?.value).toBe(3);
    expect(getCapRef(state, 2, 2).state).toMatchObject({ storedValue: 0, countdown: 3, orb: null });
    expect(readLed()).toEqual({
      visible: false,
      lit: false,
      ready: false,
      total: 3,
      filled: 0,
      remainingLabel: null,
    });
    expect(readTooltipLabels()).toEqual(["Idle until charged"]);
  });

  it("transitions smoothly from 3/3 ready directly to 1/3 if a new orb enters as the released orb exits", () => {
    let state = makeState([
      { instanceId: "cap", defId: "capacitor", x: 3, y: 2, rotation: 0 },
      // First orb enters S input on Tick 1.
      { instanceId: "s1", defId: "straight_pipe", x: 3, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      // Second orb travels 4 hops (0,3) -> (0,2) -> (1,2) -> (2,2) -> W input of (3,2) on Tick 4.
      { instanceId: "w4", defId: "straight_pipe", x: 0, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 5 }] },
      { instanceId: "w3", defId: "elbow_pipe", x: 0, y: 2, rotation: 0 },
      { instanceId: "w2", defId: "straight_pipe", x: 1, y: 2, rotation: 1 },
      { instanceId: "w1", defId: "straight_pipe", x: 2, y: 2, rotation: 1 },
      { instanceId: "out", defId: "straight_pipe", x: 3, y: 1, rotation: 0 },
    ]);

    const readLed = () => {
      const ref = getCapRef(state, 3, 2);
      return computeAccumulatorLedState(ref.state, getAccumulatorConfig(ref.cellDef).releaseEvery, false);
    };

    // Tick 1: first orb (2) enters -> 1/3
    state = stepTick(state, PIECE_DEFS).nextState;
    expect(readLed().filled).toBe(1);
    // Tick 2 -> 2/3
    state = stepTick(state, PIECE_DEFS).nextState;
    expect(readLed().filled).toBe(2);
    // Tick 3: orb 2 released onto capacitor tile -> 3/3 ready
    state = stepTick(state, PIECE_DEFS).nextState;
    expect(readLed()).toMatchObject({ filled: 3, ready: true, remainingLabel: "OUT" });
    // Tick 4: orb 2 exits north while orb 5 arrives from west -> immediately 1/3, "2t"
    state = stepTick(state, PIECE_DEFS).nextState;
    expect(getCapRef(state, 3, 1).state.orb?.value).toBe(2);
    expect(getCapRef(state, 3, 2).state).toMatchObject({ storedValue: 5, countdown: 2, orb: null });
    expect(readLed()).toEqual({
      visible: true,
      lit: true,
      ready: false,
      total: 3,
      filled: 1,
      remainingLabel: "2t",
    });
  });

  it("hides LEDs and suppresses ready when frozen while preserving lit warmth", () => {
    const chargedFrozen = computeAccumulatorLedState({ storedValue: 4, countdown: 2, orb: null }, 3, true);
    expect(chargedFrozen).toEqual({
      visible: false,
      lit: true,
      ready: false,
      total: 3,
      filled: 1,
      remainingLabel: "2t",
    });

    const releasedFrozen = computeAccumulatorLedState(
      { storedValue: 0, countdown: 3, orb: { id: 9, value: 4 } },
      3,
      true,
    );
    expect(releasedFrozen).toEqual({
      visible: false,
      lit: true,
      ready: false,
      total: 3,
      filled: 3,
      remainingLabel: "OUT",
    });
  });

  it("clamps cleanly for releaseEvery === 1", () => {
    expect(computeAccumulatorLedState({ storedValue: 2, countdown: 1, orb: null }, 1, false)).toEqual({
      visible: true,
      lit: true,
      ready: false,
      total: 1,
      filled: 1,
      remainingLabel: "1t",
    });

    expect(
      computeAccumulatorLedState({ storedValue: 0, countdown: 1, orb: { id: 1, value: 2 } }, 1, false),
    ).toEqual({
      visible: true,
      lit: true,
      ready: true,
      total: 1,
      filled: 1,
      remainingLabel: "OUT",
    });
  });
});

describe("computeIntroElbowCues", () => {
  it("shows clickable F ⇄ cue on an unflipped chiral core_elbow in arc1-03-left-hand and hides it once flipped", () => {
    const unflippedState = makeState([
      { instanceId: "cannon", defId: "rail_cannon", x: 1, y: 0, rotation: 0, locked: true },
      { instanceId: "ce-unflipped", defId: "core_elbow", x: 1, y: 1, rotation: 0, flipped: false },
    ]);
    const unflippedCues = computeIntroElbowCues({
      side: "player",
      anim: null,
      isForecastScrub: false,
      ghostFootprint: null,
      encounterId: "arc1-03-left-hand",
      displayBoard: unflippedState.player.board,
      pieceDefs: PIECE_DEFS,
      seams: computeBoardSeams(unflippedState.player.board, PIECE_DEFS, new Set()),
      bounds: { width: 420, height: 420 },
    });
    expect(unflippedCues).toHaveLength(1);
    expect(unflippedCues[0]).toMatchObject({
      instanceId: "ce-unflipped",
      label: "F ⇄",
      clickable: true,
    });

    const flippedState = makeState([
      { instanceId: "cannon", defId: "rail_cannon", x: 1, y: 0, rotation: 0, locked: true },
      { instanceId: "ce-flipped", defId: "core_elbow", x: 2, y: 1, rotation: 0, flipped: true },
    ]);
    const flippedCues = computeIntroElbowCues({
      side: "player",
      anim: null,
      isForecastScrub: false,
      ghostFootprint: null,
      encounterId: "arc1-03-left-hand",
      displayBoard: flippedState.player.board,
      pieceDefs: PIECE_DEFS,
      seams: computeBoardSeams(flippedState.player.board, PIECE_DEFS, new Set()),
      bounds: { width: 420, height: 420 },
    });
    expect(flippedCues).toEqual([]);
  });

  it("keeps the rotate cue on elbow_pipe in arc1-02-right-turn", () => {
    const state = makeState([{ instanceId: "elb", defId: "elbow_pipe", x: 1, y: 2, rotation: 0 }]);
    const cues = computeIntroElbowCues({
      side: "player",
      anim: null,
      isForecastScrub: false,
      ghostFootprint: null,
      encounterId: "arc1-02-right-turn",
      displayBoard: state.player.board,
      pieceDefs: PIECE_DEFS,
      seams: computeBoardSeams(state.player.board, PIECE_DEFS, new Set()),
      bounds: { width: 420, height: 420 },
    });
    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({
      instanceId: "elb",
      label: "Click ↻ / R",
      clickable: false,
    });
  });
});
