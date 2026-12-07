import { describe, expect, it } from "vitest";
import { ARC1_ENCOUNTERS, METRONOME, WORKBENCH } from "../content/encounters";
import { PIECE_DEFS } from "../content/pieces";
import { flipPiece, movePiece, placePiece, resetTurn, rotatePiece, undoAction } from "./actions";
import { cellKey } from "./geometry";
import {
  LAST_ENCOUNTER_STORAGE_KEY,
  SAVED_STATES_STORAGE_KEY,
  clearEncounterState,
  encounterSignature,
  hasSavedEncounterState,
  loadEncounterState,
  loadLastEncounterId,
  resetPersistenceMemoryCache,
  saveEncounterState,
  saveLastEncounterId,
  validateSavedCombatState,
} from "./persistence";
import type { StorageLike } from "./persistence";
import { createCombatState, getBoardCellMap, stepTick } from "./simulation";
import type { ActionResult, CombatState, EncounterDefinition, PiecePlacementSpec } from "./types";

const DEFS = PIECE_DEFS;

function makeMemoryStorage(maxBytes?: number): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      if (maxBytes !== undefined && value.length > maxBytes) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

function makeQuotaThrowingStorage(): StorageLike {
  return {
    getItem() {
      return null;
    },
    setItem() {
      const err = new Error("QuotaExceededError");
      err.name = "QuotaExceededError";
      throw err;
    },
    removeItem() {
      const err = new Error("QuotaExceededError");
      err.name = "QuotaExceededError";
      throw err;
    },
  };
}

function ok(result: ActionResult): CombatState {
  if (!result.ok) throw new Error(`Expected action ok, got: ${result.reason}`);
  return result.state;
}

function trayIdOf(state: CombatState, defId: string): string {
  const item = state.tray.find((t) => t.defId === defId);
  if (!item) throw new Error(`Missing tray item ${defId}`);
  return item.trayId;
}

function makeCustomEncounter(overrides: Partial<EncounterDefinition> = {}): EncounterDefinition {
  return {
    id: "persist-lab",
    name: "Persistence Lab",
    subtitle: "Full runtime state coverage",
    difficulty: 1,
    description: "Exercises every cell runtime feature.",
    boardWidth: 6,
    boardHeight: 6,
    playerMaxHp: 40,
    enemyMaxHp: 40,
    playerMaxMana: 6,
    playerStarterPieces: [],
    playerTrayDefIds: ["elbow_pipe", "momentum_elbow", "capacitor", "aegis_clamp"],
    enemyInitialPieces: [],
    scriptedEvents: [],
    ...overrides,
  };
}

describe("encounterSignature", () => {
  it("is deterministic and sensitive to mechanical encounter changes", () => {
    const baseSig = encounterSignature(METRONOME);
    expect(baseSig).toBe(encounterSignature({ ...METRONOME }));
    expect(encounterSignature({ ...METRONOME, enemyMaxHp: METRONOME.enemyMaxHp + 1 })).not.toBe(baseSig);
    expect(encounterSignature({ ...METRONOME, playerMaxHp: METRONOME.playerMaxHp - 2 })).not.toBe(baseSig);
    expect(encounterSignature({ ...METRONOME, playerMaxMana: METRONOME.playerMaxMana + 1 })).not.toBe(baseSig);
    expect(encounterSignature({ ...METRONOME, boardWidth: 6 })).not.toBe(baseSig);
    expect(
      encounterSignature({
        ...METRONOME,
        playerTrayDefIds: [...METRONOME.playerTrayDefIds, "straight_pipe"],
      }),
    ).not.toBe(baseSig);
    expect(
      encounterSignature({
        ...METRONOME,
        playerStarterPieces: METRONOME.playerStarterPieces.map((p, idx) =>
          idx === 0 ? { ...p, x: p.x - 1 } : p,
        ),
      }),
    ).not.toBe(baseSig);
    expect(encounterSignature({ ...METRONOME, mirrorPlayerFromTurn: 1 })).not.toBe(baseSig);
    expect(encounterSignature({ ...METRONOME, mirrorPlayerFromTurn: 1, mirrorPlayerLag: 1 })).not.toBe(
      encounterSignature({ ...METRONOME, mirrorPlayerFromTurn: 1 }),
    );
    expect(encounterSignature({ ...METRONOME, mirrorPlayerBelowHp: 20 })).not.toBe(baseSig);
    expect(encounterSignature({ ...METRONOME, mirrorPlayerBelowHp: 15 })).not.toBe(
      encounterSignature({ ...METRONOME, mirrorPlayerBelowHp: 20 }),
    );
  });
});

describe("persistence round-trip: mid-fight actions & special runtime cells", () => {
  it("preserves full mid-fight state across place, move, rotate, flip, ticks, and hint count", () => {
    const storage = makeMemoryStorage();
    let state = createCombatState(METRONOME, DEFS);

    // Place a Momentum Bar and Momentum Elbow, rotate, flip, and move pieces across turns.
    const barTray = trayIdOf(state, "momentum_bar");
    state = ok(placePiece(state, DEFS, barTray, 0, 4, 0));
    const placedBarId = state.player.board.pieces.at(-1)!.instanceId;
    state = ok(rotatePiece(state, DEFS, placedBarId, 1));
    state = ok(movePiece(state, DEFS, placedBarId, 0, 2, 0));

    // Step 3 ticks so both fighters take damage, orbs travel, and momentum/timers advance.
    for (let i = 0; i < 3; i++) {
      state = stepTick(state, DEFS, METRONOME).nextState;
    }

    // Perform mid-turn edits (place + flip an asymmetric elbow) BEFORE saving, so turnEdits + actionHistory are populated.
    const elbowTray = trayIdOf(state, "momentum_elbow");
    state = ok(placePiece(state, DEFS, elbowTray, 4, 4, 0));
    const elbowId = state.player.board.pieces.at(-1)!.instanceId;
    state = ok(flipPiece(state, DEFS, elbowId));
    state = ok(rotatePiece(state, DEFS, "starter-pipe", 1));

    expect(state.turn).toBe(4);
    expect(state.outcome).toBe("ongoing");
    expect(state.player.hp).toBeLessThan(state.player.maxHp);
    expect(state.enemy.hp).toBeLessThan(state.enemy.maxHp);
    expect(Object.keys(state.turnEdits).length).toBeGreaterThanOrEqual(2);
    expect(state.actionHistory.length).toBeGreaterThanOrEqual(3);

    // Save with revealedHintCount = 2.
    const saved = saveEncounterState(METRONOME, state, { revealedHintCount: 2 }, storage);
    expect(saved).toBe(true);
    expect(hasSavedEncounterState(METRONOME.id, storage)).toBe(true);

    // Simulate a fresh session reading ONLY from persisted JSON (new storage wrapper over same backing Map).
    const reloadedStorage: StorageLike = {
      getItem: (k) => storage.data.get(k) ?? null,
      setItem: (k, v) => {
        storage.data.set(k, v);
      },
      removeItem: (k) => {
        storage.data.delete(k);
      },
    };

    const loaded = loadEncounterState(METRONOME, DEFS, reloadedStorage);
    expect(loaded).not.toBeNull();
    expect(loaded!.revealedHintCount).toBe(2);
    expect(loaded!.state).toEqual(state);

    // Deep-clone isolation: mutating loaded state must not affect subsequent loads.
    loaded!.state.player.hp = 1;
    loaded!.state.player.board.pieces[0].x = 0;
    const loadedAgain = loadEncounterState(METRONOME, DEFS, reloadedStorage);
    expect(loadedAgain!.state).toEqual(state);

    // Undo and resetTurn behave identically on the restored state.
    expect(undoAction(loadedAgain!.state)).toEqual(undoAction(state));
    expect(resetTurn(loadedAgain!.state)).toEqual(resetTurn(state));

    // Continuing simulation produces bit-for-bit identical ticks to the unsaved run.
    let unsavedCur = state;
    let restoredCur = loadedAgain!.state;
    for (let i = 0; i < 4; i++) {
      const a = stepTick(unsavedCur, DEFS, METRONOME);
      const b = stepTick(restoredCur, DEFS, METRONOME);
      expect(b).toEqual(a);
      unsavedCur = a.nextState;
      restoredCur = b.nextState;
    }
  });

  it("preserves Momentum streak, Capacitor storedValue/countdown, Sync Gate holding, Alternator altIndex, Echo Frame tags, Crossover secondaryOrb, and frozenTurns", () => {
    // Build a custom lab board that naturally generates EVERY special runtime cell state via real ticks!
    const playerPieces: PiecePlacementSpec[] = [
      // Column 0: Pulse Core -> Momentum Bar -> Capacitor (builds momentumStreak, then charges Capacitor storedValue + countdown)
      { instanceId: "p-core-mom", defId: "pulse_core", x: 0, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "p-mom-bar", defId: "momentum_bar", x: 0, y: 4, rotation: 0 }, // cells (0,4) and (0,3)
      { instanceId: "p-cap", defId: "capacitor", x: 0, y: 2, rotation: 0 },
      // Column 1-2: Sync Gate with only left lane fed -> holds resting orb in left sync_gate cell!
      { instanceId: "p-core-sync", defId: "pulse_core", x: 1, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "p-sync", defId: "sync_gate", x: 1, y: 4, rotation: 0 }, // cells (1,4) & (2,4)
      // Column 3: Alternator Gate fed by Pulse Core -> flips altIndex 0 -> 1 after first emit!
      { instanceId: "p-core-alt", defId: "pulse_core", x: 3, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "p-alt", defId: "alternator_gate", x: 3, y: 4, rotation: 0 },
      // Column 4: Echo Frame wrapping a Capacitor -> echoes orb back with echoedFromPieceId & storedEchoFromPieceId!
      { instanceId: "p-core-echo", defId: "pulse_core", x: 4, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "p-echo", defId: "echo_frame", x: 4, y: 4, rotation: 0 }, // wrapper_in (4,4), wrapper_out (4,2)
      { instanceId: "p-echo-cap", defId: "capacitor", x: 4, y: 3, rotation: 0 }, // sits inside echo socket
      // Crossover bridge at (5,3) with lane A fed from S and lane B fed from W (via rotated core)
      { instanceId: "p-cross", defId: "crossover_bridge", x: 5, y: 1, rotation: 0 },
      { instanceId: "p-core-xa", defId: "pulse_core", x: 5, y: 2, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "p-core-xb", defId: "pulse_core", x: 4, y: 1, rotation: 1, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    ];
    // Enemy Cryo firing down column 0 to freeze player tiles too!
    const enemyPieces: PiecePlacementSpec[] = [
      { instanceId: "e-core-cryo", defId: "enemy_emitter", x: 0, y: 0, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
      { instanceId: "e-cryo", defId: "enemy_boost_cryo", x: 0, y: 1, rotation: 0 },
    ];

    const enc = makeCustomEncounter({
      playerStarterPieces: playerPieces,
      enemyInitialPieces: enemyPieces,
    });
    let state = createCombatState(enc, DEFS);

    // Step 1: orb enters momentum (0,4) [streak=1], sync_gate (1,4) [holding], alt (3,4), wrapper_in (4,4), crossover (5,1) [orb + secondaryOrb]
    state = stepTick(state, DEFS, enc).nextState;

    const mapAfter1 = getBoardCellMap(state.player.board, DEFS);
    expect(mapAfter1.get(cellKey(0, 4))!.state.orb?.momentumStreak).toBe(1);
    expect(mapAfter1.get(cellKey(1, 4))!.state.orb?.value).toBe(2); // Sync Gate holding
    expect(mapAfter1.get(cellKey(5, 1))!.state.orb?.value).toBe(2); // Crossover lane A
    expect(mapAfter1.get(cellKey(5, 1))!.state.secondaryOrb?.value).toBe(2); // Crossover lane B

    // Save & verify after tick 1 (momentumStreak + crossover secondaryOrb + sync holding)
    const storage = makeMemoryStorage();
    saveEncounterState(enc, state, { revealedHintCount: 3 }, storage);
    const loaded1 = loadEncounterState(enc, DEFS, storage);
    expect(loaded1!.state).toEqual(state);
    expect(loaded1!.revealedHintCount).toBe(3);

    // Advance several more ticks to hit Alternator flip, Capacitor storedValue/countdown, Echo Frame echoedFromPieceId, and frozenTurns!
    let sawEchoTag = false;
    let sawCapCharge = false;
    let sawAltFlip = false;
    let sawFrozen = false;

    for (let t = 0; t < 8; t++) {
      state = stepTick(state, DEFS, enc).nextState;
      const map = getBoardCellMap(state.player.board, DEFS);
      if (map.get(cellKey(3, 4))!.state.altIndex === 1) sawAltFlip = true;
      if (map.get(cellKey(4, 3))!.state.storedValue > 0 && map.get(cellKey(4, 3))!.state.countdown > 0) {
        sawCapCharge = true;
      }
      if (
        map.get(cellKey(4, 4))!.state.orb?.echoedFromPieceId === "p-echo" ||
        map.get(cellKey(4, 3))!.state.storedEchoFromPieceId === "p-echo"
      ) {
        sawEchoTag = true;
      }
      if (state.player.board.pieces.some((p) => p.cellStates.some((c) => c.frozenTurns > 0))) {
        sawFrozen = true;
      }

      // Every single tick must round-trip with zero data loss and identical next tick!
      saveEncounterState(enc, state, { revealedHintCount: 1 }, storage);
      const reloaded = loadEncounterState(enc, DEFS, storage)!;
      expect(reloaded.state).toEqual(state);
      expect(stepTick(reloaded.state, DEFS, enc)).toEqual(stepTick(state, DEFS, enc));
    }

    expect(sawAltFlip).toBe(true);
    expect(sawCapCharge).toBe(true);
    expect(sawEchoTag).toBe(true);
    expect(sawFrozen).toBe(true);
  });

  it("preserves heldSinkTrigger on a frozen Siphon across save/load and fires identically on thaw", () => {
    const enc = makeCustomEncounter({
      id: "held-siphon-trigger",
      playerStarterPieces: [
        { instanceId: "p-trig", defId: "straight_pipe", x: 1, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "p-siph", defId: "siphon", x: 1, y: 2, rotation: 0 },
        { instanceId: "p-east", defId: "straight_pipe", x: 2, y: 2, rotation: 1 },
      ],
      enemyInitialPieces: [
        { instanceId: "e-core", defId: "enemy_emitter", x: 1, y: 1, rotation: 0 },
        { instanceId: "e-pipe", defId: "enemy_conduit", x: 1, y: 2, rotation: 0 },
      ],
    });
    const initial = createCombatState(enc, DEFS);
    const siph = initial.player.board.pieces.find((p) => p.instanceId === "p-siph")!;
    siph.cellStates[0].frozenTurns = 1;

    // Tick 1: trigger orb lands on frozen Siphon and is held with heldSinkTrigger: true.
    const afterFreeze = stepTick(initial, DEFS, enc).nextState;
    const heldCell = getBoardCellMap(afterFreeze.player.board, DEFS).get(cellKey(1, 2))!.state;
    expect(heldCell.orb?.value).toBe(3);
    expect(heldCell.heldSinkTrigger).toBe(true);

    const storage = makeMemoryStorage();
    saveEncounterState(enc, afterFreeze, { revealedHintCount: 1 }, storage);
    const reloaded = loadEncounterState(enc, DEFS, storage)!;
    expect(reloaded.state).toEqual(afterFreeze);
    expect(getBoardCellMap(reloaded.state.player.board, DEFS).get(cellKey(1, 2))!.state.heldSinkTrigger).toBe(true);
    const thawed = stepTick(reloaded.state, DEFS, enc);
    expect(thawed).toEqual(stepTick(afterFreeze, DEFS, enc));
    expect(thawed.events.some((e) => e.type === "siphon_tap")).toBe(true);
  });
});

describe("persistence round-trip: victory and defeat outcomes", () => {
  it("saves and restores a victory state and preserves post-victory determinism", () => {
    const enc = makeCustomEncounter({
      id: "quick-win",
      playerMaxHp: 20,
      enemyMaxHp: 4,
      playerStarterPieces: [
        { instanceId: "p-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "p-dmg", defId: "rail_cannon", x: 2, y: 3, rotation: 0 },
      ],
      enemyInitialPieces: [
        { instanceId: "e-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "e-dmg", defId: "enemy_cannon", x: 1, y: 1, rotation: 0 },
      ],
    });

    let state = createCombatState(enc, DEFS);
    while (state.outcome === "ongoing" && state.turn < 10) {
      state = stepTick(state, DEFS, enc).nextState;
    }
    expect(state.outcome).toBe("victory");
    expect(state.enemy.hp).toBe(0);

    const storage = makeMemoryStorage();
    saveEncounterState(enc, state, { revealedHintCount: 2 }, storage);

    const loaded = loadEncounterState(enc, DEFS, storage);
    expect(loaded).not.toBeNull();
    expect(loaded!.state).toEqual(state);
    expect(loaded!.state.outcome).toBe("victory");
    expect(loaded!.state.enemy.hp).toBe(0);
    expect(loaded!.revealedHintCount).toBe(2);

    // Normal stepTick remains frozen identically; freeRun (victory lap) continues identically.
    expect(stepTick(loaded!.state, DEFS, enc)).toEqual(stepTick(state, DEFS, enc));
    expect(stepTick(loaded!.state, DEFS, enc, { freeRun: true })).toEqual(
      stepTick(state, DEFS, enc, { freeRun: true }),
    );
  });

  it("saves and restores a defeat state identically", () => {
    const enc = makeCustomEncounter({
      id: "quick-loss",
      playerMaxHp: 4,
      enemyMaxHp: 30,
      playerStarterPieces: [
        { instanceId: "p-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "p-pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
      ],
      enemyInitialPieces: [
        { instanceId: "e-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "e-dmg", defId: "enemy_cannon", x: 1, y: 1, rotation: 0 },
      ],
    });

    let state = createCombatState(enc, DEFS);
    while (state.outcome === "ongoing" && state.turn < 10) {
      state = stepTick(state, DEFS, enc).nextState;
    }
    expect(state.outcome).toBe("defeat");
    expect(state.player.hp).toBe(0);

    const storage = makeMemoryStorage();
    saveEncounterState(enc, state, undefined, storage);

    const loaded = loadEncounterState(enc, DEFS, storage);
    expect(loaded).not.toBeNull();
    expect(loaded!.state).toEqual(state);
    expect(loaded!.state.outcome).toBe("defeat");
    expect(loaded!.state.player.hp).toBe(0);
    expect(stepTick(loaded!.state, DEFS, enc)).toEqual(stepTick(state, DEFS, enc));
  });

  it("supports sandbox encounters with infiniteHp", () => {
    const storage = makeMemoryStorage();
    let state = createCombatState(WORKBENCH, DEFS);
    state = stepTick(state, DEFS, WORKBENCH).nextState;
    saveEncounterState(WORKBENCH, state, { revealedHintCount: 1 }, storage);
    const loaded = loadEncounterState(WORKBENCH, DEFS, storage);
    expect(loaded).not.toBeNull();
    expect(loaded!.state).toEqual(state);
    expect(loaded!.state.player.infiniteHp).toBe(true);
    expect(loaded!.state.enemy.infiniteHp).toBe(true);
  });
});

describe("clearEncounterState & multi-encounter storage", () => {
  it("clears one encounter on restart while preserving other saved encounters", () => {
    const storage = makeMemoryStorage();
    const encA = ARC1_ENCOUNTERS[0];
    const encB = ARC1_ENCOUNTERS[1];

    const stateA = stepTick(createCombatState(encA, DEFS), DEFS, encA).nextState;
    const stateB = stepTick(createCombatState(encB, DEFS), DEFS, encB).nextState;

    saveEncounterState(encA, stateA, { revealedHintCount: 2 }, storage);
    saveEncounterState(encB, stateB, { revealedHintCount: 1 }, storage);

    expect(hasSavedEncounterState(encA.id, storage)).toBe(true);
    expect(hasSavedEncounterState(encB.id, storage)).toBe(true);

    clearEncounterState(encA.id, storage);
    expect(hasSavedEncounterState(encA.id, storage)).toBe(false);
    expect(loadEncounterState(encA, DEFS, storage)).toBeNull();

    expect(hasSavedEncounterState(encB.id, storage)).toBe(true);
    expect(loadEncounterState(encB, DEFS, storage)!.state).toEqual(stateB);

    clearEncounterState(encB.id, storage);
    expect(hasSavedEncounterState(encB.id, storage)).toBe(false);
    expect(storage.data.has(SAVED_STATES_STORAGE_KEY)).toBe(false);
  });

  it("preserves previously persisted encounters when saving another encounter after a page reload", () => {
    const backing = new Map<string, string>();
    const makeSessionStorage = (): StorageLike => ({
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      },
      removeItem: (k) => {
        backing.delete(k);
      },
    });

    const encA = ARC1_ENCOUNTERS[0];
    const encB = ARC1_ENCOUNTERS[1];
    const stateA = stepTick(createCombatState(encA, DEFS), DEFS, encA).nextState;
    const stateB = stepTick(createCombatState(encB, DEFS), DEFS, encB).nextState;

    // Session 1 saves encA
    saveEncounterState(encA, stateA, { revealedHintCount: 2 }, makeSessionStorage());

    // Session 2 (fresh storage reference / fresh memory cache) saves encB
    const session2 = makeSessionStorage();
    saveEncounterState(encB, stateB, { revealedHintCount: 3 }, session2);

    // Session 3 loads BOTH encA and encB cleanly
    const session3 = makeSessionStorage();
    expect(loadEncounterState(encA, DEFS, session3)!.state).toEqual(stateA);
    expect(loadEncounterState(encB, DEFS, session3)!.state).toEqual(stateB);
  });

  it("saves and loads lastEncounterId cleanly", () => {
    const storage = makeMemoryStorage();
    expect(loadLastEncounterId(storage)).toBeNull();
    saveLastEncounterId(ARC1_ENCOUNTERS[2].id, storage);
    expect(storage.data.get(LAST_ENCOUNTER_STORAGE_KEY)).toBe(ARC1_ENCOUNTERS[2].id);
    expect(loadLastEncounterId(storage)).toBe(ARC1_ENCOUNTERS[2].id);

    // Also works via in-memory fallback if storage throws
    const broken = makeQuotaThrowingStorage();
    saveLastEncounterId(METRONOME.id, broken);
    expect(loadLastEncounterId(broken)).toBe(METRONOME.id);
  });
});

describe("validation & corruption resilience", () => {
  it("returns null on corrupted JSON or non-object payloads without throwing", () => {
    const storage = makeMemoryStorage();
    storage.setItem(SAVED_STATES_STORAGE_KEY, "{not valid json!!!");
    expect(loadEncounterState(METRONOME, DEFS, storage)).toBeNull();
    expect(hasSavedEncounterState(METRONOME.id, storage)).toBe(false);

    storage.setItem(SAVED_STATES_STORAGE_KEY, JSON.stringify({ version: 99, entries: {} }));
    expect(loadEncounterState(METRONOME, DEFS, storage)).toBeNull();

    expect(validateSavedCombatState(null, METRONOME, DEFS)).toBeNull();
    expect(validateSavedCombatState("garbage", METRONOME, DEFS)).toBeNull();
    expect(validateSavedCombatState({}, METRONOME, DEFS)).toBeNull();
  });

  it("invalidates saves when the encounter signature changes (e.g. enemyMaxHp tweaked)", () => {
    const storage = makeMemoryStorage();
    const state = stepTick(createCombatState(METRONOME, DEFS), DEFS, METRONOME).nextState;
    saveEncounterState(METRONOME, state, { revealedHintCount: 1 }, storage);

    const tweaked: EncounterDefinition = { ...METRONOME, enemyMaxHp: METRONOME.enemyMaxHp + 5 };
    expect(loadEncounterState(tweaked, DEFS, storage)).toBeNull();

    // Even if maxHp is unchanged, changing tray or starter placement invalidates via signature.
    const movedStarter: EncounterDefinition = {
      ...METRONOME,
      playerTrayDefIds: [...METRONOME.playerTrayDefIds.slice(1)],
    };
    expect(loadEncounterState(movedStarter, DEFS, storage)).toBeNull();
  });

  it("rejects unknown defIds, mismatched cellStates length, invalid coordinates, bad outcome/turn, or missing fields", () => {
    const base = createCombatState(METRONOME, DEFS);

    // Unknown piece defId on board
    const badDef = structuredClone(base);
    badDef.player.board.pieces[0].defId = "nonexistent_piece";
    expect(validateSavedCombatState(badDef, METRONOME, DEFS)).toBeNull();

    // Unknown piece defId in tray
    const badTray = structuredClone(base);
    badTray.tray[0].defId = "nonexistent_tray_piece";
    expect(validateSavedCombatState(badTray, METRONOME, DEFS)).toBeNull();

    // Mismatched cellStates length
    const badCells = structuredClone(base);
    badCells.player.board.pieces[0].cellStates.push({ ...badCells.player.board.pieces[0].cellStates[0] });
    expect(validateSavedCombatState(badCells, METRONOME, DEFS)).toBeNull();

    // Out-of-bounds piece
    const outOfBounds = structuredClone(base);
    outOfBounds.player.board.pieces[0].x = 99;
    expect(validateSavedCombatState(outOfBounds, METRONOME, DEFS)).toBeNull();

    // Overlapping pieces on board
    const overlapping = structuredClone(base);
    overlapping.player.board.pieces[1].x = overlapping.player.board.pieces[0].x;
    overlapping.player.board.pieces[1].y = overlapping.player.board.pieces[0].y;
    expect(validateSavedCombatState(overlapping, METRONOME, DEFS)).toBeNull();

    // Invalid outcome
    const badOutcome = structuredClone(base) as unknown as Record<string, unknown>;
    badOutcome.outcome = "exploded";
    expect(validateSavedCombatState(badOutcome, METRONOME, DEFS)).toBeNull();

    // Invalid turn (< 1 / NaN)
    const badTurn = structuredClone(base);
    badTurn.turn = 0;
    expect(validateSavedCombatState(badTurn, METRONOME, DEFS)).toBeNull();

    // Missing turnStartSnapshot
    const missingBaseline = structuredClone(base) as unknown as Record<string, unknown>;
    delete missingBaseline.turnStartSnapshot;
    expect(validateSavedCombatState(missingBaseline, METRONOME, DEFS)).toBeNull();

    // Invalid rotation
    const badRot = structuredClone(base) as unknown as { player: { board: { pieces: Array<{ rotation: number }> } } };
    badRot.player.board.pieces[0].rotation = 5;
    expect(validateSavedCombatState(badRot, METRONOME, DEFS)).toBeNull();
  });
});

describe("QuotaExceededError and in-memory cache fallback", () => {
  it("falls back to in-memory cache seamlessly when StorageLike.setItem always throws QuotaExceededError", () => {
    const quotaStorage = makeQuotaThrowingStorage();
    const state = stepTick(createCombatState(METRONOME, DEFS), DEFS, METRONOME).nextState;

    const persisted = saveEncounterState(METRONOME, state, { revealedHintCount: 3 }, quotaStorage);
    expect(persisted).toBe(false);
    expect(hasSavedEncounterState(METRONOME.id, quotaStorage)).toBe(true);

    const loaded = loadEncounterState(METRONOME, DEFS, quotaStorage);
    expect(loaded).not.toBeNull();
    expect(loaded!.state).toEqual(state);
    expect(loaded!.revealedHintCount).toBe(3);

    // Clearing removes from in-memory fallback too.
    clearEncounterState(METRONOME.id, quotaStorage);
    expect(hasSavedEncounterState(METRONOME.id, quotaStorage)).toBe(false);
    expect(loadEncounterState(METRONOME, DEFS, quotaStorage)).toBeNull();
  });

  it("compacts actionHistory and evicts oldest encounters when storage hits a tight byte quota", () => {
    // First measure a single compact entry size so we can pick a tight byte limit that rejects
    // multi-entry or verbose actionHistory payloads but accepts a compacted single entry.
    const encA = ARC1_ENCOUNTERS[0];
    const encB = ARC1_ENCOUNTERS[1];
    let stateA = createCombatState(encA, DEFS);
    let stateB = createCombatState(encB, DEFS);

    // Generate several actionHistory snapshots on stateB (rotate an unlocked piece or place from tray)
    const unlocked = stateB.player.board.pieces.find((p) => !p.locked);
    const targetId = unlocked
      ? unlocked.instanceId
      : (() => {
          stateB = ok(placePiece(stateB, DEFS, stateB.tray[0].trayId, 0, 0, 0));
          return stateB.player.board.pieces.at(-1)!.instanceId;
        })();
    for (let i = 0; i < 6; i++) {
      stateB = ok(rotatePiece(stateB, DEFS, targetId, 1));
    }
    stateA = stepTick(stateA, DEFS, encA).nextState;

    const probe = makeMemoryStorage();
    saveEncounterState(encB, stateB, { revealedHintCount: 1 }, probe);
    const fullBSize = probe.data.get(SAVED_STATES_STORAGE_KEY)!.length;

    const compactProbe = makeMemoryStorage();
    saveEncounterState(encB, { ...stateB, actionHistory: [] }, { revealedHintCount: 1 }, compactProbe);
    const compactBSize = compactProbe.data.get(SAVED_STATES_STORAGE_KEY)!.length;

    expect(compactBSize).toBeLessThan(fullBSize);

    // Pick a quota cap strictly between compactBSize and fullBSize
    const tightQuota = Math.floor((compactBSize + fullBSize) / 2);
    const tightStorage = makeMemoryStorage(tightQuota);

    saveEncounterState(encA, stateA, { revealedHintCount: 1 }, tightStorage);
    const okB = saveEncounterState(encB, stateB, { revealedHintCount: 2 }, tightStorage);
    expect(okB).toBe(true);

    // Reloading from raw storage (bypassing memory cache) succeeds for encB with turnStartSnapshot intact!
    const freshView: StorageLike = {
      getItem: (k) => tightStorage.data.get(k) ?? null,
      setItem: (k, v) => tightStorage.setItem(k, v),
      removeItem: (k) => tightStorage.removeItem(k),
    };
    const loadedB = loadEncounterState(encB, DEFS, freshView);
    expect(loadedB).not.toBeNull();
    expect(loadedB!.revealedHintCount).toBe(2);
    expect(loadedB!.state.turnStartSnapshot).toEqual(stateB.turnStartSnapshot);
    expect(loadedB!.state.player.board).toEqual(stateB.player.board);
    expect(loadedB!.state.actionHistory).toEqual([]);
  });

  it("isolates memory caches across separate storage instances and supports resetPersistenceMemoryCache", () => {
    const s1 = makeQuotaThrowingStorage();
    const s2 = makeQuotaThrowingStorage();
    const state = stepTick(createCombatState(METRONOME, DEFS), DEFS, METRONOME).nextState;

    saveEncounterState(METRONOME, state, { revealedHintCount: 1 }, s1);
    expect(loadEncounterState(METRONOME, DEFS, s1)).not.toBeNull();
    expect(loadEncounterState(METRONOME, DEFS, s2)).toBeNull();

    resetPersistenceMemoryCache(s1);
    expect(loadEncounterState(METRONOME, DEFS, s1)).toBeNull();
  });

  it("preserves mirrorActive across save/load round-trips and rejects invalid mirrorActive values", () => {
    const enc = makeCustomEncounter({
      mirrorPlayerBelowHp: 38,
      mirrorPlayerLag: 1,
      playerStarterPieces: [
        { instanceId: "p-pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "p-gun", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
      ],
    });
    const storage = makeMemoryStorage();
    const s0 = createCombatState(enc, DEFS);
    const s1 = stepTick(s0, DEFS, enc).nextState;
    expect(s1.mirrorActive).toBe(true);

    expect(saveEncounterState(enc, s1, { revealedHintCount: 1 }, storage)).toBe(true);
    const freshView: StorageLike = {
      getItem: (k) => storage.data.get(k) ?? null,
      setItem: (k, v) => storage.setItem(k, v),
      removeItem: (k) => storage.removeItem(k),
    };
    const loaded = loadEncounterState(enc, DEFS, freshView);
    expect(loaded).not.toBeNull();
    expect(loaded!.state.mirrorActive).toBe(true);
    expect(loaded!.state).toEqual(s1);

    const corrupt = { ...JSON.parse(JSON.stringify(s1)), mirrorActive: "yes" };
    expect(validateSavedCombatState(corrupt, enc, DEFS)).toBeNull();
  });
});
