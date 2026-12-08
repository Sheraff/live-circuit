import { describe, expect, it } from "vitest";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../content/pieces";
import { flipPiece, movePiece, placePiece, removePiece, resetTurn, rotatePiece, undoAction } from "./actions";
import {
  getAlternatorOutputs,
  getCrossoverConfig,
  getPieceCells,
  getSkimmerConfig,
  getSplitterOutputs,
  transformDir,
} from "./geometry";
import {
  PLAYER_TO_ENEMY_TWIN,
  flipDirY,
  flipPortsY,
  getMirrorLag,
  isMirrorModeActive,
  mirrorInstanceId,
  mirrorPiecePlacement,
  syncMirroredEnemyBoard,
} from "./mirror";
import { createCombatState, stepTick } from "./simulation";
import type { EncounterDefinition, PlacedPiece, Rotation } from "./types";

const ALL_ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];
const ALL_FLIPS: readonly boolean[] = [false, true];

const ENEMY_ONLY_IDS = new Set([
  "enemy_slow_emitter",
  "enemy_accumulator",
  "enemy_boost_cryo",
  "enemy_core_doubler",
]);

function makeMirrorEncounter(overrides: Partial<EncounterDefinition> = {}): EncounterDefinition {
  return {
    id: "test-live-mirror",
    name: "Test Live Mirror",
    subtitle: "Mirror unit test",
    difficulty: 1,
    description: "Test encounter for live mirror engine",
    boardWidth: 5,
    boardHeight: 5,
    playerMaxHp: 40,
    enemyMaxHp: 50,
    playerMaxMana: 16,
    playerStarterPieces: [
      { instanceId: "p-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
      { instanceId: "p-pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
      { instanceId: "p-cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
    ],
    playerTrayDefIds: [
      "pulse_core",
      "heavy_core",
      "rotary_core",
      "elbow_pipe",
      "capacitor",
      "alternator_gate",
      "cryo_rail",
      "siphon",
      "reflector",
      "armor_block",
      "momentum_straight",
    ],
    enemyInitialPieces: [],
    scriptedEvents: [],
    mirrorPlayerFromTurn: 1,
    ...overrides,
  };
}

describe("PLAYER_TO_ENEMY_TWIN", () => {
  it("maps every required player piece to its honest rival twin (and capacitor to enemy_capacitor, not legacy enemy_accumulator)", () => {
    expect(PLAYER_TO_ENEMY_TWIN.capacitor).toBe("enemy_capacitor");
    expect(PLAYER_TO_ENEMY_TWIN.capacitor).not.toBe("enemy_accumulator");
    expect(PLAYER_TO_ENEMY_TWIN.armor_block).toBe("enemy_spacer");
    expect(PLAYER_TO_ENEMY_TWIN.pulse_core).toBe("enemy_emitter");
    expect(PLAYER_TO_ENEMY_TWIN.heavy_core).toBe("enemy_heavy_emitter");
    expect(PLAYER_TO_ENEMY_TWIN.rail_cannon).toBe("enemy_cannon");
    expect(PLAYER_TO_ENEMY_TWIN.aegis_clamp).toBe("enemy_barrier");
    expect(PLAYER_TO_ENEMY_TWIN.cryo_rail).toBe("enemy_cryo");
    expect(PLAYER_TO_ENEMY_TWIN.siphon).toBe("enemy_siphon");
    expect(PLAYER_TO_ENEMY_TWIN.reflector).toBe("enemy_reflector");
    expect(PLAYER_TO_ENEMY_TWIN.hijack_cannon).toBe("enemy_hijack_cannon");
    expect(PLAYER_TO_ENEMY_TWIN.lightning_rod).toBe("enemy_lightning_rod");
    expect(PLAYER_TO_ENEMY_TWIN.split_guard).toBe("enemy_split_guard");
    expect(PLAYER_TO_ENEMY_TWIN.shuttle_doubler).toBe("enemy_shuttle_doubler");
    expect(PLAYER_TO_ENEMY_TWIN.echo_frame).toBe("enemy_echo_frame");

    const mappedTargets = new Set<string>();
    for (const [playerId, enemyId] of Object.entries(PLAYER_TO_ENEMY_TWIN)) {
      expect(PIECE_DEFS[playerId], `unknown player def ${playerId}`).toBeDefined();
      expect(PIECE_DEFS[enemyId], `unknown enemy def ${enemyId}`).toBeDefined();
      expect(PIECE_DEFS[enemyId].owner).toBe("enemy");
      mappedTargets.add(enemyId);
    }

    // Every non-legacy/non-enemy-only rival piece in ENEMY_PIECES must be mapped.
    for (const enemyDef of ENEMY_PIECES) {
      if (ENEMY_ONLY_IDS.has(enemyDef.id)) continue;
      expect(mappedTargets.has(enemyDef.id), `rival twin ${enemyDef.id} should be in PLAYER_TO_ENEMY_TWIN`).toBe(true);
    }
  });
});

describe("mirrorPiecePlacement geometry", () => {
  it("reflects every occupied cell, port, and router direction vertically across all 8 poses for every player piece", () => {
    const boardHeight = 7;
    const anchorX = 3;
    const anchorY = 4;

    for (const playerDef of PLAYER_PIECES) {
      for (const flipped of ALL_FLIPS) {
        for (const rotation of ALL_ROTATIONS) {
          const playerPiece: PlacedPiece = {
            instanceId: `test-${playerDef.id}`,
            defId: playerDef.id,
            x: anchorX,
            y: anchorY,
            rotation,
            ...(flipped ? { flipped: true } : {}),
            cellStates: [],
          };

          const mirrored = mirrorPiecePlacement(playerPiece, PIECE_DEFS, boardHeight);
          expect(
            mirrored,
            `${playerDef.id} (rot=${rotation}, flipped=${flipped}) must produce a mirrored placement`,
          ).not.toBeNull();
          if (!mirrored) continue;

          const expectedDefId = PLAYER_TO_ENEMY_TWIN[playerDef.id] ?? playerDef.id;
          expect(mirrored.defId).toBe(expectedDefId);

          const enemyDef = PIECE_DEFS[mirrored.defId];
          const enemyPiece: PlacedPiece = {
            instanceId: mirrorInstanceId(playerPiece.instanceId),
            defId: mirrored.defId,
            x: mirrored.x,
            y: mirrored.y,
            rotation: mirrored.rotation,
            ...(mirrored.flipped ? { flipped: true } : {}),
            cellStates: [],
          };

          const pCells = getPieceCells(playerPiece, playerDef);
          const eCells = getPieceCells(enemyPiece, enemyDef);
          expect(eCells.length).toBe(pCells.length);

          for (let i = 0; i < pCells.length; i++) {
            const pc = pCells[i];
            const ec = eCells[i];
            const label = `${playerDef.id}[${i}] rot=${rotation} flip=${flipped} -> ${mirrored.defId} rot=${mirrored.rotation} flip=${mirrored.flipped}`;

            // Exact cell coordinates & cellIndex ordering
            expect({ x: ec.x, y: ec.y }, `${label} coords`).toEqual({ x: pc.x, y: boardHeight - 1 - pc.y });
            expect(ec.cellDef.kind, `${label} kind`).toBe(pc.cellDef.kind);

            // Exact vertical reflection of ports (N <-> S, E -> E, W -> W)
            expect(ec.ports, `${label} ports`).toEqual(flipPortsY(pc.ports));

            // Router direction parity
            const pWorld = (d: "N" | "E" | "S" | "W") => flipDirY(transformDir(d, rotation, flipped));
            const eWorld = (d: "N" | "E" | "S" | "W") => transformDir(d, mirrored.rotation, mirrored.flipped);

            if (pc.cellDef.kind === "alternator" || pc.cellDef.kind === "rotary_producer") {
              const [p0, p1] = getAlternatorOutputs(pc.cellDef);
              const [e0, e1] = getAlternatorOutputs(ec.cellDef);
              expect([eWorld(e0), eWorld(e1)], `${label} alternator outputs`).toEqual([pWorld(p0), pWorld(p1)]);
            } else if (pc.cellDef.kind === "splitter") {
              const [p0, p1] = getSplitterOutputs(pc.cellDef);
              const [e0, e1] = getSplitterOutputs(ec.cellDef);
              expect([eWorld(e0), eWorld(e1)], `${label} splitter outputs`).toEqual([pWorld(p0), pWorld(p1)]);
            } else if (pc.cellDef.kind === "skimmer") {
              const pCfg = getSkimmerConfig(pc.cellDef);
              const eCfg = getSkimmerConfig(ec.cellDef);
              expect(eWorld(eCfg.primaryDir), `${label} skimmer primary`).toBe(pWorld(pCfg.primaryDir));
              expect(eWorld(eCfg.skimDir), `${label} skimmer skim`).toBe(pWorld(pCfg.skimDir));
            } else if (pc.cellDef.kind === "crossover") {
              const pCfg = getCrossoverConfig(pc.cellDef);
              const eCfg = getCrossoverConfig(ec.cellDef);
              expect(
                {
                  laneA: { in: eWorld(eCfg.laneA.in), out: eWorld(eCfg.laneA.out) },
                  laneB: { in: eWorld(eCfg.laneB.in), out: eWorld(eCfg.laneB.out) },
                },
                `${label} crossover lanes`,
              ).toEqual({
                laneA: { in: pWorld(pCfg.laneA.in), out: pWorld(pCfg.laneA.out) },
                laneB: { in: pWorld(pCfg.laneB.in), out: pWorld(pCfg.laneB.out) },
              });
            }
          }
        }
      }
    }
  });

  it("handles key chiral and multi-tile pieces explicitly across all 8 poses", () => {
    const spotlight = [
      "elbow_pipe",
      "splitter_wedge",
      "alternator_gate",
      "skim_pipe",
      "siphon",
      "reflector",
      "combiner",
      "sync_gate",
      "shuttle_doubler",
      "capacitor",
      "split_guard",
      "echo_frame",
      "resonator",
      "pingpong_shuttle",
      "tuning_fork",
      "hijack_cannon",
      "lightning_rod",
    ];
    for (const id of spotlight) {
      expect(PLAYER_TO_ENEMY_TWIN[id], `${id} has rival twin`).toBeDefined();
      for (const flipped of ALL_FLIPS) {
        for (const rotation of ALL_ROTATIONS) {
          const m = mirrorPiecePlacement({ defId: id, x: 2, y: 3, rotation, flipped }, PIECE_DEFS, 6);
          expect(m, `${id} rot=${rotation} flip=${flipped}`).not.toBeNull();
        }
      }
    }
    // Chiral weld without a dedicated enemy twin: falls back to itself and mirrors across all 8 poses.
    for (const flipped of ALL_FLIPS) {
      for (const rotation of ALL_ROTATIONS) {
        const m = mirrorPiecePlacement({ defId: "boost_elbow", x: 2, y: 3, rotation, flipped }, PIECE_DEFS, 6);
        expect(m, `boost_elbow rot=${rotation} flip=${flipped}`).not.toBeNull();
        expect(m?.defId).toBe("boost_elbow");
      }
    }
  });
});

describe("syncMirroredEnemyBoard", () => {
  it("returns state unchanged when mirrorPlayerFromTurn is unset or not yet reached", () => {
    const noMirror = makeMirrorEncounter({ mirrorPlayerFromTurn: undefined });
    const s0 = createCombatState(noMirror, PIECE_DEFS);
    expect(syncMirroredEnemyBoard(s0, PIECE_DEFS, noMirror)).toBe(s0);

    const delayed = makeMirrorEncounter({
      mirrorPlayerFromTurn: 3,
      enemyInitialPieces: [{ instanceId: "e-orig", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 }],
    });
    const s1 = createCombatState(delayed, PIECE_DEFS);
    expect(s1.enemy.board.pieces.map((p) => p.instanceId)).toEqual(["e-orig"]);
    expect(syncMirroredEnemyBoard(s1, PIECE_DEFS, delayed)).toBe(s1);
  });

  it("mirrors Turn-1 starters symmetrically including initialOrbs and producer countdown parity", () => {
    const enc = makeMirrorEncounter();
    const state = createCombatState(enc, PIECE_DEFS);

    const core = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-core");
    const pipe = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-pipe");
    const cannon = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-cannon");

    expect(core).toMatchObject({ defId: "enemy_emitter", x: 2, y: 0, rotation: 0 });
    expect(core?.cellStates[0].orb?.value).toBe(2);
    expect(core?.cellStates[0].countdown).toBe(2);

    expect(pipe).toMatchObject({ defId: "enemy_conduit", x: 2, y: 1, rotation: 0 });
    expect(cannon).toMatchObject({ defId: "enemy_cannon", x: 2, y: 2, rotation: 0 });
  });

  it("preserves orbs, countdowns, capacitor charge, alternator index, and freeze timers on untouched pieces", () => {
    const enc = makeMirrorEncounter();
    let state = createCombatState(enc, PIECE_DEFS);

    // Place a capacitor and an alternator on Turn 1, then sync.
    const capItem = state.tray.find((t) => t.defId === "capacitor")!;
    const p1 = placePiece(state, PIECE_DEFS, capItem.trayId, 0, 4, 0, false);
    expect(p1.ok).toBe(true);
    state = syncMirroredEnemyBoard(p1.state, PIECE_DEFS, enc);

    const altItem = state.tray.find((t) => t.defId === "alternator_gate")!;
    const p2 = placePiece(state, PIECE_DEFS, altItem.trayId, 1, 4, 0, false);
    expect(p2.ok).toBe(true);
    state = syncMirroredEnemyBoard(p2.state, PIECE_DEFS, enc);

    // Inject non-default runtime state onto the rival's pieces.
    const enemyCore = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-core")!;
    const enemyCap = state.enemy.board.pieces.find((p) => p.defId === "enemy_capacitor")!;
    const enemyAlt = state.enemy.board.pieces.find((p) => p.defId === "enemy_alternator")!;
    enemyCore.cellStates[0].countdown = 1;
    enemyCore.cellStates[0].frozenTurns = 2;
    enemyCore.cellStates[0].orb = { id: 999, value: 7 };
    enemyCap.cellStates[0].storedValue = 5;
    enemyCap.cellStates[0].countdown = 1;
    enemyAlt.cellStates[0].altIndex = 1;

    // Place a brand-new elbow elsewhere on the player board and re-sync.
    const elbItem = state.tray.find((t) => t.defId === "elbow_pipe")!;
    const p3 = placePiece(state, PIECE_DEFS, elbItem.trayId, 4, 4, 0, false);
    expect(p3.ok).toBe(true);
    const synced = syncMirroredEnemyBoard(p3.state, PIECE_DEFS, enc);

    const coreAfter = synced.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-core")!;
    const capAfter = synced.enemy.board.pieces.find((p) => p.defId === "enemy_capacitor")!;
    const altAfter = synced.enemy.board.pieces.find((p) => p.defId === "enemy_alternator")!;
    expect(coreAfter.cellStates[0].countdown).toBe(1);
    expect(coreAfter.cellStates[0].frozenTurns).toBe(2);
    expect(coreAfter.cellStates[0].orb).toEqual({ id: 999, value: 7 });
    expect(capAfter.cellStates[0].storedValue).toBe(5);
    expect(capAfter.cellStates[0].countdown).toBe(1);
    expect(altAfter.cellStates[0].altIndex).toBe(1);
    expect(synced.enemy.board.pieces.some((p) => p.defId === "enemy_elbow" && p.x === 4 && p.y === 0)).toBe(true);
  });

  it("preserves cellStates (and strips momentumStreak) on in-place rotate and flip", () => {
    const enc = makeMirrorEncounter();
    let state = createCombatState(enc, PIECE_DEFS);

    const elbItem = state.tray.find((t) => t.defId === "elbow_pipe")!;
    const placed = placePiece(state, PIECE_DEFS, elbItem.trayId, 0, 3, 0, false);
    expect(placed.ok).toBe(true);
    state = syncMirroredEnemyBoard(placed.state, PIECE_DEFS, enc);

    const playerElb = state.player.board.pieces.find((p) => p.defId === "elbow_pipe")!;
    const enemyElb = state.enemy.board.pieces.find((p) => p.instanceId === mirrorInstanceId(playerElb.instanceId))!;
    enemyElb.cellStates[0].orb = { id: 500, value: 6, momentumStreak: 3 };
    enemyElb.cellStates[0].frozenTurns = 2;

    // Rotate in place
    const rot = rotatePiece(state, PIECE_DEFS, playerElb.instanceId, 1);
    expect(rot.ok).toBe(true);
    const afterRot = syncMirroredEnemyBoard(rot.state, PIECE_DEFS, enc);
    const enemyAfterRot = afterRot.enemy.board.pieces.find(
      (p) => p.instanceId === mirrorInstanceId(playerElb.instanceId),
    )!;
    expect(enemyAfterRot.cellStates[0].orb).toEqual({ id: 500, value: 6 });
    expect(enemyAfterRot.cellStates[0].orb?.momentumStreak).toBeUndefined();
    expect(enemyAfterRot.cellStates[0].frozenTurns).toBe(2);

    // Flip in place
    enemyAfterRot.cellStates[0].orb = { id: 501, value: 4, momentumStreak: 2 };
    const flp = flipPiece(afterRot, PIECE_DEFS, playerElb.instanceId);
    expect(flp.ok).toBe(true);
    const afterFlip = syncMirroredEnemyBoard(flp.state, PIECE_DEFS, enc);
    const enemyAfterFlip = afterFlip.enemy.board.pieces.find(
      (p) => p.instanceId === mirrorInstanceId(playerElb.instanceId),
    )!;
    expect(enemyAfterFlip.cellStates[0].orb).toEqual({ id: 501, value: 4 });
    expect(enemyAfterFlip.cellStates[0].orb?.momentumStreak).toBeUndefined();
    expect(enemyAfterFlip.cellStates[0].frozenTurns).toBe(2);
  });

  it("initializes freshly placed mirrored producers with the player piece's countdown parity", () => {
    const enc = makeMirrorEncounter();
    let state = createCombatState(enc, PIECE_DEFS);

    for (const [defId, x, expectedCountdown] of [
      ["pulse_core", 0, 2],
      ["heavy_core", 1, 3],
      ["rotary_core", 3, 2],
    ] as const) {
      const item = state.tray.find((t) => t.defId === defId)!;
      const res = placePiece(state, PIECE_DEFS, item.trayId, x, 4, 0, false);
      expect(res.ok).toBe(true);
      state = syncMirroredEnemyBoard(res.state, PIECE_DEFS, enc);
      const placed = state.player.board.pieces[state.player.board.pieces.length - 1];
      const mirrored = state.enemy.board.pieces.find((p) => p.instanceId === mirrorInstanceId(placed.instanceId))!;
      expect(mirrored.cellStates[0].countdown, `${defId} countdown parity`).toBe(expectedCountdown);
    }
  });

  it("removes mirrored pieces when player removes them, and restores enemy state on undo/resetTurn", () => {
    const enc = makeMirrorEncounter();
    const initial = createCombatState(enc, PIECE_DEFS);

    const rm = removePiece(initial, PIECE_DEFS, "p-pipe");
    expect(rm.ok).toBe(true);
    const afterRemove = syncMirroredEnemyBoard(rm.state, PIECE_DEFS, enc);
    expect(afterRemove.enemy.board.pieces.some((p) => p.instanceId === "mirror:p-pipe")).toBe(false);

    const undone = syncMirroredEnemyBoard(undoAction(afterRemove), PIECE_DEFS, enc);
    expect(undone.enemy.board.pieces.some((p) => p.instanceId === "mirror:p-pipe")).toBe(true);

    // Move a piece away, then move it back or resetTurn -> rival piece restored cleanly
    const mv = movePiece(initial, PIECE_DEFS, "p-core", 1, 4, 0, false);
    expect(mv.ok).toBe(true);
    const afterMove = syncMirroredEnemyBoard(mv.state, PIECE_DEFS, enc);
    expect(afterMove.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-core")).toMatchObject({
      x: 1,
      y: 0,
    });
    expect(afterMove.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-core")?.cellStates[0].orb).toBeNull();

    const reset = syncMirroredEnemyBoard(resetTurn(afterMove), PIECE_DEFS, enc);
    expect(reset.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-core")).toMatchObject({
      x: 2,
      y: 0,
    });
    expect(reset.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-core")?.cellStates[0].orb?.value).toBe(2);
  });

  it("activates mid-fight when mirrorPlayerFromTurn > 1, replacing pre-existing rival pieces on entry", () => {
    const enc = makeMirrorEncounter({
      mirrorPlayerFromTurn: 3,
      enemyInitialPieces: [{ instanceId: "e-old", defId: "enemy_spacer", x: 0, y: 0, rotation: 0 }],
    });
    let state = createCombatState(enc, PIECE_DEFS);
    expect(state.enemy.board.pieces.map((p) => p.instanceId)).toEqual(["e-old"]);

    // Tick 1 -> turn 2 (still before mirrorPlayerFromTurn)
    state = stepTick(state, PIECE_DEFS, enc).nextState;
    expect(state.turn).toBe(2);
    expect(state.enemy.board.pieces.map((p) => p.instanceId)).toEqual(["e-old"]);

    // Tick 2 -> turn 3 (mirror activates immediately at start of turn 3!)
    state = stepTick(state, PIECE_DEFS, enc).nextState;
    expect(state.turn).toBe(3);
    expect(state.enemy.board.pieces.some((p) => p.instanceId === "e-old")).toBe(false);
    expect(state.enemy.board.pieces.map((p) => p.instanceId)).toEqual([
      "mirror:p-core",
      "mirror:p-pipe",
      "mirror:p-cannon",
    ]);
  });

  it("skips mirrored pieces that would collide with asymmetric enemy blockedCells", () => {
    const enc = makeMirrorEncounter({
      enemyBlockedCells: [{ x: 2, y: 1 }],
    });
    const state = createCombatState(enc, PIECE_DEFS);
    expect(state.enemy.board.pieces.some((p) => p.instanceId === "mirror:p-core")).toBe(true);
    // p-pipe at (2,3) mirrors to (2,1), which is blocked on enemy board -> safely skipped.
    expect(state.enemy.board.pieces.some((p) => p.instanceId === "mirror:p-pipe")).toBe(false);
    expect(state.enemy.board.pieces.some((p) => p.instanceId === "mirror:p-cannon")).toBe(true);
  });
});

describe("1-turn mirror lag (mirrorPlayerLag: 1)", () => {
  it("getMirrorLag defaults to 0 and returns configured mirrorPlayerLag", () => {
    expect(getMirrorLag(undefined)).toBe(0);
    expect(getMirrorLag(makeMirrorEncounter())).toBe(0);
    expect(getMirrorLag(makeMirrorEncounter({ mirrorPlayerLag: 1 }))).toBe(1);
  });

  it("syncs Turn-1 starters on init, holds Turn-1 edits off the boss during Tick 1, and mirrors them on entry to Turn 2", () => {
    const enc = makeMirrorEncounter({ mirrorPlayerLag: 1 });
    let state = createCombatState(enc, PIECE_DEFS);

    // Turn 1 starts symmetrically primed with starters.
    expect(state.enemy.board.pieces.map((p) => p.instanceId)).toEqual([
      "mirror:p-core",
      "mirror:p-pipe",
      "mirror:p-cannon",
    ]);

    // Turn 1 edits: place an elbow, rotate + flip it, and remove p-cannon.
    const elbItem = state.tray.find((t) => t.defId === "elbow_pipe")!;
    const placed = placePiece(state, PIECE_DEFS, elbItem.trayId, 0, 3, 0, false);
    expect(placed.ok).toBe(true);
    state = placed.state;
    const playerElb = state.player.board.pieces.find((p) => p.defId === "elbow_pipe")!;

    const rot = rotatePiece(state, PIECE_DEFS, playerElb.instanceId, 1);
    expect(rot.ok).toBe(true);
    state = rot.state;

    const flp = flipPiece(state, PIECE_DEFS, playerElb.instanceId);
    expect(flp.ok).toBe(true);
    state = flp.state;

    const rm = removePiece(state, PIECE_DEFS, "p-cannon");
    expect(rm.ok).toBe(true);
    state = rm.state;

    // Before Tick 1, boss still has its Turn-1 board (no elbow yet, still has mirror:p-cannon).
    expect(state.enemy.board.pieces.some((p) => p.instanceId === mirrorInstanceId(playerElb.instanceId))).toBe(false);
    expect(state.enemy.board.pieces.some((p) => p.instanceId === "mirror:p-cannon")).toBe(true);

    // Tick 1 resolves with the boss still using its Turn-1 board (no early sync!).
    // Then at the end of Tick 1 (entering Turn 2), Turn 1's edits mirror onto the boss.
    const tick1 = stepTick(state, PIECE_DEFS, enc);
    state = tick1.nextState;
    expect(state.turn).toBe(2);

    const expectedMirrorElb = mirrorPiecePlacement(
      state.player.board.pieces.find((p) => p.instanceId === playerElb.instanceId)!,
      PIECE_DEFS,
      enc.boardHeight,
    )!;
    const enemyElb = state.enemy.board.pieces.find((p) => p.instanceId === mirrorInstanceId(playerElb.instanceId));
    expect(enemyElb).toMatchObject({
      defId: expectedMirrorElb.defId,
      x: expectedMirrorElb.x,
      y: expectedMirrorElb.y,
      rotation: expectedMirrorElb.rotation,
    });
    expect(Boolean(enemyElb?.flipped)).toBe(expectedMirrorElb.flipped);
    expect(state.enemy.board.pieces.some((p) => p.instanceId === "mirror:p-cannon")).toBe(false);

    // Also verify Tick 1 did NOT have the boss's Cryo fire when player placed Cryo on Turn 1!
    let cryoState = createCombatState(enc, PIECE_DEFS);
    // Replace p-cannon with cryo_rail on Turn 1; tick 1 has starter 2-orb step onto pipe (not firing yet),
    // so let's advance 1 tick first so starter 2-orb sits on pipe, then swap cannon -> cryo on Turn 2.
    cryoState = stepTick(cryoState, PIECE_DEFS, enc).nextState; // Turn 2, 2-orb rests on pipe (2,3) & (2,1)
    const rmC = removePiece(cryoState, PIECE_DEFS, "p-cannon");
    expect(rmC.ok).toBe(true);
    const cryoItem = rmC.state.tray.find((t) => t.defId === "cryo_rail")!;
    const plC = placePiece(rmC.state, PIECE_DEFS, cryoItem.trayId, 2, 2, 0, false);
    expect(plC.ok).toBe(true);

    // Tick 2: player fires Cryo (freezes boss col 2!), while boss STILL has enemy_cannon and deals 2 dmg (does NOT fire Cryo!).
    const tick2 = stepTick(plC.state, PIECE_DEFS, enc);
    expect(tick2.events.some((e) => e.type === "slow_hit" && e.sourceSide === "player")).toBe(true);
    expect(tick2.events.some((e) => e.type === "slow_hit" && e.sourceSide === "enemy")).toBe(false);
    expect(tick2.events.some((e) => e.type === "damage" && e.sourceSide === "enemy" && e.raw === 2)).toBe(true);
    // Entering Turn 3, boss now has mirror:cryo_rail instead of mirror:p-cannon!
    expect(tick2.nextState.enemy.board.pieces.some((p) => p.defId === "enemy_cryo")).toBe(true);
    expect(tick2.nextState.enemy.board.pieces.some((p) => p.instanceId === "mirror:p-cannon")).toBe(false);
  });

  it("keeps a freshly placed pulse_core (and heavy_core) 1 beat ahead of the boss's Turn-2 copy", () => {
    const enc = makeMirrorEncounter({ mirrorPlayerLag: 1 });
    let state = createCombatState(enc, PIECE_DEFS);

    const pulseItem = state.tray.find((t) => t.defId === "pulse_core")!;
    const heavyItem = state.tray.find((t) => t.defId === "heavy_core")!;
    const p1 = placePiece(state, PIECE_DEFS, pulseItem.trayId, 0, 4, 0, false);
    expect(p1.ok).toBe(true);
    const p2 = placePiece(p1.state, PIECE_DEFS, heavyItem.trayId, 1, 4, 0, false);
    expect(p2.ok).toBe(true);
    state = p2.state;

    const playerPulseId = state.player.board.pieces.find((p) => p.x === 0 && p.y === 4)!.instanceId;
    const playerHeavyId = state.player.board.pieces.find((p) => p.x === 1 && p.y === 4)!.instanceId;

    // Tick 1: player cores tick down (2->1, 3->2); boss doesn't have copies until end of Tick 1.
    const t1 = stepTick(state, PIECE_DEFS, enc);
    state = t1.nextState;
    expect(state.player.board.pieces.find((p) => p.instanceId === playerPulseId)?.cellStates[0].countdown).toBe(1);
    expect(state.player.board.pieces.find((p) => p.instanceId === playerHeavyId)?.cellStates[0].countdown).toBe(2);

    // Boss's freshly mirrored copies MUST start at fresh countdowns (2 and 3), NOT copied from player's ticked-down values!
    const bossPulse = state.enemy.board.pieces.find((p) => p.instanceId === mirrorInstanceId(playerPulseId))!;
    const bossHeavy = state.enemy.board.pieces.find((p) => p.instanceId === mirrorInstanceId(playerHeavyId))!;
    expect(bossPulse.cellStates[0].countdown).toBe(2);
    expect(bossPulse.cellStates[0].orb).toBeNull();
    expect(bossHeavy.cellStates[0].countdown).toBe(3);
    expect(bossHeavy.cellStates[0].orb).toBeNull();

    // Tick 2: player pulse_core produces; boss copy ticks 2->1 (does NOT produce yet).
    const t2 = stepTick(state, PIECE_DEFS, enc);
    expect(t2.events.some((e) => e.type === "produce" && e.side === "player" && e.x === 0 && e.y === 4)).toBe(true);
    expect(t2.events.some((e) => e.type === "produce" && e.side === "enemy" && e.x === 0 && e.y === 0)).toBe(false);

    // Tick 3: boss pulse_core produces (1 beat behind!), while player heavy_core produces 1 beat before boss heavy_core.
    const t3 = stepTick(t2.nextState, PIECE_DEFS, enc);
    expect(t3.events.some((e) => e.type === "produce" && e.side === "enemy" && e.x === 0 && e.y === 0)).toBe(true);
    expect(t3.events.some((e) => e.type === "produce" && e.side === "player" && e.x === 1 && e.y === 4)).toBe(true);
    expect(t3.events.some((e) => e.type === "produce" && e.side === "enemy" && e.x === 1 && e.y === 0)).toBe(false);

    // Tick 4: boss heavy_core produces (1 beat behind player heavy_core).
    const t4 = stepTick(t3.nextState, PIECE_DEFS, enc);
    expect(t4.events.some((e) => e.type === "produce" && e.side === "enemy" && e.x === 1 && e.y === 0)).toBe(true);
  });

  it("preserves orbs, countdowns, capacitor charge, and freeze timers on untouched pieces across lagged syncs", () => {
    const enc = makeMirrorEncounter({ mirrorPlayerLag: 1 });
    let state = createCombatState(enc, PIECE_DEFS);

    // Place a capacitor on Turn 1 -> mirrors onto boss at end of Tick 1 (entering Turn 2).
    const capItem = state.tray.find((t) => t.defId === "capacitor")!;
    const p1 = placePiece(state, PIECE_DEFS, capItem.trayId, 0, 4, 0, false);
    expect(p1.ok).toBe(true);
    state = stepTick(p1.state, PIECE_DEFS, enc).nextState;
    expect(state.turn).toBe(2);

    // Inject non-default runtime state onto untouched boss pieces on Turn 2.
    const bossPipe = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-pipe")!;
    const bossCore = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-core")!;
    const bossCap = state.enemy.board.pieces.find((p) => p.defId === "enemy_capacitor")!;
    expect(bossPipe.cellStates[0].orb?.value).toBe(2);
    bossPipe.cellStates[0].frozenTurns = 2; // stays frozen through Tick 2 (holds its 2-orb, decrements 2->1)
    bossCap.cellStates[0].storedValue = 5;
    bossCap.cellStates[0].countdown = 2; // ticks 2->1 during Tick 2 (keeps storedValue=5)

    // Edit elsewhere on Turn 2 (place an elbow at (4,4)).
    const elbItem = state.tray.find((t) => t.defId === "elbow_pipe")!;
    const p2 = placePiece(state, PIECE_DEFS, elbItem.trayId, 4, 4, 0, false);
    expect(p2.ok).toBe(true);
    state = stepTick(p2.state, PIECE_DEFS, enc).nextState;
    expect(state.turn).toBe(3);

    // Boss now has the mirrored elbow at (4,0), AND untouched pieces kept their live state across the sync!
    expect(state.enemy.board.pieces.some((p) => p.defId === "enemy_elbow" && p.x === 4 && p.y === 0)).toBe(true);
    const bossPipeAfter = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-pipe")!;
    const bossCapAfter = state.enemy.board.pieces.find((p) => p.defId === "enemy_capacitor")!;
    const bossCoreAfter = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-core")!;
    expect(bossPipeAfter.cellStates[0].orb?.value).toBe(2);
    expect(bossPipeAfter.cellStates[0].frozenTurns).toBe(1);
    expect(bossCapAfter.cellStates[0].storedValue).toBe(5);
    expect(bossCapAfter.cellStates[0].countdown).toBe(1);
    expect(bossCoreAfter.cellStates[0].countdown).toBe(bossCore.cellStates[0].countdown === 1 ? 2 : 1);
  });

  it("activates cleanly mid-fight with mirrorPlayerFromTurn: 3, mirrorPlayerLag: 1", () => {
    const enc = makeMirrorEncounter({
      mirrorPlayerFromTurn: 3,
      mirrorPlayerLag: 1,
      enemyInitialPieces: [{ instanceId: "e-old", defId: "enemy_spacer", x: 0, y: 0, rotation: 0 }],
    });
    let state = createCombatState(enc, PIECE_DEFS);
    expect(state.enemy.board.pieces.map((p) => p.instanceId)).toEqual(["e-old"]);

    // Tick 1 -> Turn 2: still unmirrored.
    state = stepTick(state, PIECE_DEFS, enc).nextState;
    expect(state.turn).toBe(2);
    expect(state.enemy.board.pieces.map((p) => p.instanceId)).toEqual(["e-old"]);

    // Turn 2: player places an elbow; Tick 2 -> Turn 3 activates mirror (copying Turn 2's player board!).
    const elbItem = state.tray.find((t) => t.defId === "elbow_pipe")!;
    const p1 = placePiece(state, PIECE_DEFS, elbItem.trayId, 4, 4, 0, false);
    expect(p1.ok).toBe(true);
    state = stepTick(p1.state, PIECE_DEFS, enc).nextState;
    expect(state.turn).toBe(3);
    expect(state.enemy.board.pieces.some((p) => p.instanceId === "e-old")).toBe(false);
    expect(state.enemy.board.pieces.some((p) => p.defId === "enemy_elbow" && p.x === 4 && p.y === 0)).toBe(true);

    // Turn 3: player places armor_block; because lag === 1, it does NOT mirror during Tick 3, only on entry to Turn 4.
    const armItem = state.tray.find((t) => t.defId === "armor_block")!;
    const p2 = placePiece(state, PIECE_DEFS, armItem.trayId, 0, 0, 0, false);
    expect(p2.ok).toBe(true);
    expect(p2.state.enemy.board.pieces.some((p) => p.defId === "enemy_spacer")).toBe(false);

    state = stepTick(p2.state, PIECE_DEFS, enc).nextState;
    expect(state.turn).toBe(4);
    expect(state.enemy.board.pieces.some((p) => p.defId === "enemy_spacer" && p.x === 0 && p.y === 4)).toBe(true);
  });
});

describe("HP-threshold Phase 2 Mirror Trigger (mirrorPlayerBelowHp)", () => {
  it("exact crossing (enemy.hp === mirrorPlayerBelowHp) activates mirrorActive, emits announcement, wipes Phase 1 rig, mirrors player board, and continues with 1-turn lag", () => {
    const enc = makeMirrorEncounter({
      mirrorPlayerFromTurn: undefined,
      mirrorPlayerBelowHp: 20,
      mirrorPlayerLag: 1,
      mirrorAnnouncement: "PHASE 2: Mirror lattice online!",
      enemyMaxHp: 22,
      playerStarterPieces: [
        { instanceId: "p-pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "p-cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
      ],
      enemyInitialPieces: [
        { instanceId: "p1-rig-armor", defId: "enemy_spacer", x: 0, y: 4, rotation: 0 },
        { instanceId: "p1-rig-cannon", defId: "enemy_cannon", x: 4, y: 4, rotation: 0 },
      ],
    });
    let state = createCombatState(enc, PIECE_DEFS);
    expect(state.mirrorActive).toBeUndefined();
    expect(isMirrorModeActive(state, enc)).toBe(false);
    expect(state.enemy.board.pieces.map((p) => p.instanceId)).toEqual(["p1-rig-armor", "p1-rig-cannon"]);

    // Tick 1: player deals 2 dmg -> enemy HP drops from 22 to exact threshold 20!
    const t1 = stepTick(state, PIECE_DEFS, enc);
    state = t1.nextState;
    expect(state.outcome).toBe("ongoing");
    expect(state.enemy.hp).toBe(20);
    expect(state.mirrorActive).toBe(true);
    expect(isMirrorModeActive(state, enc)).toBe(true);
    expect(state.lastAnnouncement).toBe("PHASE 2: Mirror lattice online!");

    // Emits script_event announcing Phase 2 with spatial remove/place diff.
    const scriptEvents = t1.events.filter((e) => e.type === "script_event");
    expect(scriptEvents).toHaveLength(1);
    expect(scriptEvents[0]).toMatchObject({
      type: "script_event",
      turn: 2,
      announcement: "PHASE 2: Mirror lattice online!",
    });
    if (scriptEvents[0].type === "script_event") {
      expect(scriptEvents[0].actions.filter((a) => a.kind === "remove").map((a) => a.instanceId)).toEqual([
        "p1-rig-armor",
        "p1-rig-cannon",
      ]);
      expect(scriptEvents[0].actions.filter((a) => a.kind === "place").map((a) => a.instanceId)).toEqual([
        "mirror:p-pipe",
        "mirror:p-cannon",
      ]);
    }

    // Phase 1 rig is wiped and replaced with the mirrored player board!
    expect(state.enemy.board.pieces.map((p) => p.instanceId)).toEqual(["mirror:p-pipe", "mirror:p-cannon"]);

    // Turn 2: player places an armor_block at (0,0). Because lag === 1, boss does NOT copy it during Turn 2 or Tick 2,
    // only at the end of Tick 2 (entering Turn 3), and the Phase 2 announcement does NOT fire a second time!
    const armItem = state.tray.find((t) => t.defId === "armor_block")!;
    const placed = placePiece(state, PIECE_DEFS, armItem.trayId, 0, 0, 0, false);
    expect(placed.ok).toBe(true);
    expect(placed.state.enemy.board.pieces.some((p) => p.defId === "enemy_spacer")).toBe(false);

    const t2 = stepTick(placed.state, PIECE_DEFS, enc);
    expect(t2.events.filter((e) => e.type === "script_event")).toHaveLength(0);
    expect(t2.nextState.mirrorActive).toBe(true);
    expect(t2.nextState.enemy.board.pieces.some((p) => p.defId === "enemy_spacer" && p.x === 0 && p.y === 4)).toBe(true);
  });

  it("lethal overrun from above threshold straight to 0 HP wins cleanly in Phase 1 with NO artificial HP cap", () => {
    const enc = makeMirrorEncounter({
      mirrorPlayerFromTurn: undefined,
      mirrorPlayerBelowHp: 10,
      mirrorPlayerLag: 1,
      enemyMaxHp: 12,
      playerStarterPieces: [
        { instanceId: "p-pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 15 }] },
        { instanceId: "p-cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
      ],
      enemyInitialPieces: [{ instanceId: "p1-only", defId: "enemy_spacer", x: 0, y: 4, rotation: 0 }],
    });
    const start = createCombatState(enc, PIECE_DEFS);
    const t1 = stepTick(start, PIECE_DEFS, enc);

    expect(t1.nextState.outcome).toBe("victory");
    expect(t1.nextState.enemy.hp).toBe(0);
    expect(t1.nextState.mirrorActive).toBeFalsy();
    expect(t1.events.some((e) => e.type === "script_event")).toBe(false);
    // Phase 1 board stayed intact (never wiped/mirrored because fight already ended).
    expect(t1.nextState.enemy.board.pieces.map((p) => p.instanceId)).toEqual(["p1-only"]);
  });

  it("multi-cannon crossing on the same tick activates Phase 2 cleanly once while boss stays alive", () => {
    const enc = makeMirrorEncounter({
      mirrorPlayerFromTurn: undefined,
      mirrorPlayerBelowHp: 20,
      mirrorPlayerLag: 1,
      enemyMaxHp: 25,
      playerStarterPieces: [
        { instanceId: "p-s1", defId: "straight_pipe", x: 1, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
        { instanceId: "p-g1", defId: "rail_cannon", x: 1, y: 2, rotation: 0 },
        { instanceId: "p-s2", defId: "straight_pipe", x: 3, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 5 }] },
        { instanceId: "p-g2", defId: "rail_cannon", x: 3, y: 2, rotation: 0 },
      ],
      enemyInitialPieces: [{ instanceId: "p1-rig", defId: "enemy_spacer", x: 2, y: 4, rotation: 0 }],
    });
    const start = createCombatState(enc, PIECE_DEFS);
    // Tick 1: 4 + 5 = 9 dmg -> enemy HP drops 25 -> 16 (<= 20, still alive).
    const t1 = stepTick(start, PIECE_DEFS, enc);
    expect(t1.nextState.outcome).toBe("ongoing");
    expect(t1.nextState.enemy.hp).toBe(16);
    expect(t1.nextState.mirrorActive).toBe(true);
    // Exactly ONE script_event with default fallback announcement!
    const scripts = t1.events.filter((e) => e.type === "script_event");
    expect(scripts).toHaveLength(1);
    expect(t1.nextState.lastAnnouncement).toBe("The Reflection activates! Copying your machine 1 turn behind.");
    expect(t1.nextState.enemy.board.pieces.map((p) => p.instanceId)).toEqual([
      "mirror:p-s1",
      "mirror:p-g1",
      "mirror:p-s2",
      "mirror:p-g2",
    ]);
  });

  it("syncs Phase 2 producer countdowns & alternator phase strictly 1 turn behind on HP-threshold activation", () => {
    // Reproduces the exact L10 scenario: player runs BOTH a Heavy Core (cadence 3) and a Pulse Core
    // (cadence 2) plus an Alternator while crossing mirrorPlayerBelowHp mid-fight.
    const enc = makeMirrorEncounter({
      mirrorPlayerFromTurn: undefined,
      mirrorPlayerBelowHp: 20,
      mirrorPlayerLag: 1,
      enemyMaxHp: 22,
      playerStarterPieces: [
        { instanceId: "p-heavy", defId: "heavy_core", x: 0, y: 4, rotation: 0 },
        { instanceId: "p-pulse", defId: "pulse_core", x: 1, y: 4, rotation: 0 },
        { instanceId: "p-alt", defId: "alternator_gate", x: 1, y: 3, rotation: 0 },
        { instanceId: "p-pipe", defId: "straight_pipe", x: 3, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "p-cannon", defId: "rail_cannon", x: 3, y: 2, rotation: 0 },
      ],
      enemyInitialPieces: [{ instanceId: "p1-rig", defId: "enemy_spacer", x: 4, y: 4, rotation: 0 }],
    });

    // Advance 1 tick so Pulse Core ticks 2->1 and Heavy Core ticks 3->2 BEFORE crossing the HP gate!
    let state = createCombatState({ ...enc, enemyMaxHp: 24 }, PIECE_DEFS);
    // Tick 1: 2 dmg -> 22 HP (above 20). Player cores now: Heavy cd=2, Pulse cd=1.
    state = stepTick(state, PIECE_DEFS, { ...enc, enemyMaxHp: 24 }).nextState;
    expect(state.mirrorActive).toBeFalsy();
    const preHeavyCd = state.player.board.pieces.find((p) => p.instanceId === "p-heavy")!.cellStates[0].countdown;
    const prePulseCd = state.player.board.pieces.find((p) => p.instanceId === "p-pulse")!.cellStates[0].countdown;
    expect(preHeavyCd).toBe(2);
    expect(prePulseCd).toBe(1);

    // Stage a 2-orb on p-pipe so Tick 2 crosses 22 -> 20 HP while Pulse emits (1->2) and Heavy ticks (2->1)!
    const staged = {
      ...state,
      player: {
        ...state.player,
        board: {
          ...state.player.board,
          pieces: state.player.board.pieces.map((p) =>
            p.instanceId === "p-pipe" ? { ...p, cellStates: [{ ...p.cellStates[0], orb: { id: 900, value: 2 } }] } : p,
          ),
        },
      },
    };
    const t2 = stepTick(staged, PIECE_DEFS, enc);
    const p2Start = t2.nextState;
    expect(p2Start.mirrorActive).toBe(true);

    // On Phase 2 entry:
    //   Player Heavy cd = 1 (pre-tick was 2) -> Boss Heavy cd MUST be 2 (1 turn behind!).
    //   Player Pulse cd = 2 (pre-tick was 1, just emitted!) -> Boss Pulse cd MUST be 1 (1 turn behind, NOT 2!).
    const pHeavy = p2Start.player.board.pieces.find((p) => p.instanceId === "p-heavy")!;
    const eHeavy = p2Start.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-heavy")!;
    const pPulse = p2Start.player.board.pieces.find((p) => p.instanceId === "p-pulse")!;
    const ePulse = p2Start.enemy.board.pieces.find((p) => p.instanceId === "mirror:p-pulse")!;
    expect(pHeavy.cellStates[0].countdown).toBe(1);
    expect(eHeavy.cellStates[0].countdown).toBe(2);
    expect(pPulse.cellStates[0].countdown).toBe(2);
    expect(ePulse.cellStates[0].countdown).toBe(1);

    // Verify next tick: Player Heavy emits on Tick 3 (Boss Heavy ticks 2->1); Boss Pulse emits on Tick 3 (1 tick after Player Pulse!).
    const t3 = stepTick(p2Start, PIECE_DEFS, enc);
    expect(t3.events.some((e) => e.type === "produce" && e.side === "player" && e.x === 0 && e.y === 4)).toBe(true);
    expect(t3.events.some((e) => e.type === "produce" && e.side === "enemy" && e.x === 0 && e.y === 0)).toBe(false);
    expect(t3.events.some((e) => e.type === "produce" && e.side === "enemy" && e.x === 1 && e.y === 0)).toBe(true);

    // Tick 4: Boss Heavy emits (strictly 1 tick after Player Heavy!).
    const t4 = stepTick(t3.nextState, PIECE_DEFS, enc);
    expect(t4.events.some((e) => e.type === "produce" && e.side === "enemy" && e.x === 0 && e.y === 0)).toBe(true);
  });
});
