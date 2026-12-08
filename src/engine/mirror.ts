import {
  DIRECTIONS,
  createCellState,
  createCellStates,
  getAlternatorOutputs,
  getCrossoverConfig,
  getFootprint,
  getSkimmerConfig,
  getSplitterOutputs,
  transformDir,
  transformOffset,
  validateFootprint,
} from "./geometry";
import type {
  BoardState,
  CellRuntimeState,
  CombatState,
  Direction,
  EncounterDefinition,
  Orb,
  PieceCellDef,
  PieceDefs,
  PlacedPiece,
  Ports,
  Rotation,
} from "./types";

export const MIRROR_PREFIX = "mirror:";

export function mirrorInstanceId(playerInstanceId: string): string {
  return `${MIRROR_PREFIX}${playerInstanceId}`;
}

/** Delay in turns before player board edits mirror onto the rival (`0` = instant live mirror). */
export function getMirrorLag(encounter?: EncounterDefinition): number {
  return encounter?.mirrorPlayerLag ?? 0;
}

/**
 * Returns `true` when live-mirror mode is active for `state` — either because HP-threshold mirror
 * mode already activated (`state.mirrorActive === true`) or because `encounter.mirrorPlayerFromTurn`
 * has been reached (`state.turn >= encounter.mirrorPlayerFromTurn`).
 */
export function isMirrorModeActive(
  state: Pick<CombatState, "turn" | "mirrorActive">,
  encounter?: EncounterDefinition,
): boolean {
  return (
    state.mirrorActive === true ||
    (encounter?.mirrorPlayerFromTurn !== undefined && state.turn >= encounter.mirrorPlayerFromTurn)
  );
}

/**
 * Explicit mapping from every player piece in `src/content/pieces.ts` that has an honest rival twin.
 * Note: `capacitor` maps to `enemy_capacitor` (true 180° twin, NOT legacy W/E `enemy_accumulator`).
 * Player pieces without a dedicated rival twin fall back to using their own `defId`.
 */
export const PLAYER_TO_ENEMY_TWIN: Readonly<Record<string, string>> = {
  pulse_core: "enemy_emitter",
  heavy_core: "enemy_heavy_emitter",
  straight_pipe: "enemy_conduit",
  elbow_pipe: "enemy_elbow",
  overclock_arm: "enemy_overclock_arm",
  capacitor: "enemy_capacitor",
  rail_cannon: "enemy_cannon",
  aegis_clamp: "enemy_barrier",
  cryo_rail: "enemy_cryo",
  siphon: "enemy_siphon",
  reflector: "enemy_reflector",
  alternator_gate: "enemy_alternator",
  splitter_wedge: "enemy_splitter",
  crossover_bridge: "enemy_crossover",
  booster_coil: "enemy_adder",
  doubler: "enemy_multiplier",
  echo_frame: "enemy_echo_frame",
  shuttle_doubler: "enemy_shuttle_doubler",
  t_regulator: "enemy_t_shield",
  boost_cannon: "enemy_boost_cannon",
  split_guard: "enemy_split_guard",
  armor_block: "enemy_spacer",
  combiner: "enemy_combiner",
  sync_gate: "enemy_sync_gate",
  resonator: "enemy_resonator",
  retaliation_core: "enemy_retaliation_core",
  overflow_core: "enemy_overflow_core",
  skim_pipe: "enemy_skim_pipe",
  portal_in: "enemy_portal_in",
  portal_out: "enemy_portal_out",
  rotary_core: "enemy_rotary_core",
  momentum_straight: "enemy_momentum_straight",
  momentum_elbow: "enemy_momentum_elbow",
  momentum_bar: "enemy_rail_spur",
  flywheel_base: "enemy_flywheel_base",
  pingpong_shuttle: "enemy_pingpong_shuttle",
  fuse_cannon: "enemy_fuse_cannon",
  tuning_fork: "enemy_tuning_fork",
  hijack_cannon: "enemy_hijack_cannon",
  lightning_rod: "enemy_lightning_rod",
};

/** Reflects a direction vertically across the center divider (`N ↔ S`, `E → E`, `W → W`). */
export function flipDirY(dir: Direction): Direction {
  return dir === "N" ? "S" : dir === "S" ? "N" : dir;
}

/** Reflects a world-frame port map vertically (`N ↔ S`, `E → E`, `W → W`). */
export function flipPortsY(p: Ports): Ports {
  return { N: p.S, E: p.E, S: p.N, W: p.W };
}

function portsEqual(a: Ports, b: Ports): boolean {
  return DIRECTIONS.every((d) => a[d] === b[d]);
}

function cellRoutingMatches(
  playerCell: PieceCellDef,
  pRot: Rotation,
  pFlip: boolean,
  enemyCell: PieceCellDef,
  eRot: Rotation,
  eFlip: boolean,
  strictSplitterOrder: boolean,
): boolean {
  const pWorld = (d: Direction) => flipDirY(transformDir(d, pRot, pFlip));
  const eWorld = (d: Direction) => transformDir(d, eRot, eFlip);

  switch (playerCell.kind) {
    case "alternator":
    case "rotary_producer": {
      const [p0, p1] = getAlternatorOutputs(playerCell);
      const [e0, e1] = getAlternatorOutputs(enemyCell);
      return eWorld(e0) === pWorld(p0) && eWorld(e1) === pWorld(p1);
    }
    case "splitter": {
      const [p0, p1] = getSplitterOutputs(playerCell);
      const [e0, e1] = getSplitterOutputs(enemyCell);
      const tp0 = pWorld(p0);
      const tp1 = pWorld(p1);
      const te0 = eWorld(e0);
      const te1 = eWorld(e1);
      if (te0 === tp0 && te1 === tp1) return true;
      return !strictSplitterOrder && te0 === tp1 && te1 === tp0;
    }
    case "skimmer": {
      const pCfg = getSkimmerConfig(playerCell);
      const eCfg = getSkimmerConfig(enemyCell);
      return eWorld(eCfg.primaryDir) === pWorld(pCfg.primaryDir) && eWorld(eCfg.skimDir) === pWorld(pCfg.skimDir);
    }
    case "crossover": {
      const pCfg = getCrossoverConfig(playerCell);
      const eCfg = getCrossoverConfig(enemyCell);
      return (
        eWorld(eCfg.laneA.in) === pWorld(pCfg.laneA.in) &&
        eWorld(eCfg.laneA.out) === pWorld(pCfg.laneA.out) &&
        eWorld(eCfg.laneB.in) === pWorld(pCfg.laneB.in) &&
        eWorld(eCfg.laneB.out) === pWorld(pCfg.laneB.out)
      );
    }
    default:
      return true;
  }
}

export interface MirroredPlacement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

const ALL_ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];
const ALL_FLIPS: readonly boolean[] = [false, true];

/**
 * Computes the exact vertical reflection of `playerPiece` across the center divider
 * (`x` unchanged, `y → boardHeight - 1 - y`, ports & routing reflected `N ↔ S`).
 *
 * Geometrically searches all 8 poses `(rotation, flipped)` of the rival twin so every
 * occupied cell (preserving `cellIndex` ordering), every port direction, and every
 * router config (alternator pair, splitter pair, skimmer dirs, crossover lanes A & B)
 * matches the exact vertical reflection — regardless of whether the rival twin was
 * pre-rotated 180°, 90° (`enemy_overclock_arm`), or hand-authored.
 */
export function mirrorPiecePlacement(
  playerPiece: Pick<PlacedPiece, "defId" | "x" | "y" | "rotation" | "flipped">,
  pieceDefs: PieceDefs,
  boardHeight: number,
): MirroredPlacement | null {
  const playerDef = pieceDefs[playerPiece.defId];
  if (!playerDef || playerDef.cells.length === 0) return null;

  const mappedTwin = PLAYER_TO_ENEMY_TWIN[playerPiece.defId];
  const enemyDefId = mappedTwin && pieceDefs[mappedTwin] ? mappedTwin : playerPiece.defId;
  const enemyDef = pieceDefs[enemyDefId];
  if (!enemyDef || enemyDef.cells.length !== playerDef.cells.length) return null;

  const pRot = playerPiece.rotation;
  const pFlip = Boolean(playerPiece.flipped);
  const playerCells = getFootprint(playerDef, playerPiece.x, playerPiece.y, pRot, pFlip);
  const targetCells = playerCells.map((pc) => ({
    x: pc.x,
    y: boardHeight - 1 - pc.y,
    ports: flipPortsY(pc.ports),
    cellDef: pc.cellDef,
  }));

  for (const strictSplitterOrder of [true, false]) {
    for (const eFlip of ALL_FLIPS) {
      for (const eRot of ALL_ROTATIONS) {
        const off0 = transformOffset(enemyDef.cells[0].dx, enemyDef.cells[0].dy, eRot, eFlip);
        const enemyX = targetCells[0].x - off0.dx;
        const enemyY = targetCells[0].y - off0.dy;
        const enemyCells = getFootprint(enemyDef, enemyX, enemyY, eRot, eFlip);

        let allMatch = true;
        for (let i = 0; i < enemyCells.length; i++) {
          const ec = enemyCells[i];
          const tc = targetCells[i];
          if (
            ec.x !== tc.x ||
            ec.y !== tc.y ||
            ec.cellDef.kind !== tc.cellDef.kind ||
            !portsEqual(ec.ports, tc.ports) ||
            !cellRoutingMatches(tc.cellDef, pRot, pFlip, ec.cellDef, eRot, eFlip, strictSplitterOrder)
          ) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          return { defId: enemyDefId, x: enemyX, y: enemyY, rotation: eRot, flipped: eFlip };
        }
      }
    }
  }

  return null;
}

function stripMomentumStreak(orb: Orb): Orb {
  if (!orb.momentumStreak) return { ...orb };
  const { momentumStreak: _dropped, ...rest } = orb;
  return rest;
}

function cloneCellStateForReorient(cell: CellRuntimeState): CellRuntimeState {
  return {
    ...cell,
    orb: cell.orb ? stripMomentumStreak(cell.orb) : null,
    secondaryOrb: cell.secondaryOrb ? stripMomentumStreak(cell.secondaryOrb) : null,
  };
}

function cloneCellStateVerbatim(cell: CellRuntimeState): CellRuntimeState {
  return {
    ...cell,
    orb: cell.orb ? { ...cell.orb } : null,
    secondaryOrb: cell.secondaryOrb ? { ...cell.secondaryOrb } : null,
  };
}

function cloneMirroredOrb(orb: Orb, allocOrbId: () => number): Orb {
  return {
    ...orb,
    id: allocOrbId(),
    ...(orb.enteredFrom ? { enteredFrom: flipDirY(orb.enteredFrom) } : {}),
    ...(orb.echoedFromPieceId ? { echoedFromPieceId: mirrorInstanceId(orb.echoedFromPieceId) } : {}),
  };
}

export interface SyncMirrorOptions {
  /**
   * When `true` (used on Turn-1 initialization), any resting orbs on freshly created mirrored
   * pieces are copied from the corresponding player starter piece so Turn 1 starts symmetrically primed.
   */
  copyPlayerOrbsOnFresh?: boolean;
  /**
   * Optional player board snapshot from which to copy runtime `cellStates` (`countdown`,
   * `altIndex`, `storedValue`, and resting orbs) onto freshly created mirrored pieces.
   * Used when mirror mode activates mid-fight (e.g. `state.player.board` when `mirrorPlayerLag > 0`
   * so every rival core, router, capacitor, and orb starts strictly 1 turn behind the player).
   */
  copyRuntimeFromBoard?: BoardState;
}

/**
 * Purely synchronizes `state.enemy.board` to be the exact vertical mirror of `state.player.board`
 * when mirror mode is active (`isMirrorModeActive(state, encounter)`).
 *
 * Runtime preservation rules:
 * - Unchanged piece (`defId`, `x`, `y`, `rotation`, `flipped` match): kept untouched (orbs,
 *   countdowns, capacitor charge, alternator/shuttle state, freeze timers preserved).
 * - In-place rotated/flipped piece (`defId`, `x`, `y` match): pose updated, `cellStates` preserved
 *   (stripping `momentumStreak` on resting orbs, matching `rotatePiece`).
 * - New or moved piece: created fresh with producer countdown parity taken from the player's
 *   piece definition (so newly placed rival emitters tick in sync with newly placed player cores).
 * - Any enemy piece without a corresponding current player piece is removed.
 */
export function syncMirroredEnemyBoard(
  state: CombatState,
  pieceDefs: PieceDefs,
  encounter?: EncounterDefinition,
  options?: SyncMirrorOptions,
): CombatState {
  if (!isMirrorModeActive(state, encounter)) {
    return state;
  }

  const existingById = new Map<string, PlacedPiece>(state.enemy.board.pieces.map((p) => [p.instanceId, p]));
  const turnStartById = new Map<string, PlacedPiece>(
    (state.turnStartSnapshot?.enemy.board.pieces ?? []).map((p) => [p.instanceId, p]),
  );
  const runtimeSourceById = options?.copyRuntimeFromBoard
    ? new Map<string, PlacedPiece>(options.copyRuntimeFromBoard.pieces.map((p) => [p.instanceId, p]))
    : null;

  const nextEnemyBoard: BoardState = {
    width: state.enemy.board.width,
    height: state.enemy.board.height,
    pieces: [],
    ...(state.enemy.board.blockedCells ? { blockedCells: state.enemy.board.blockedCells } : {}),
  };

  let nextOrbId = state.nextOrbId;
  let changed = false;

  for (const playerPiece of state.player.board.pieces) {
    const mirrored = mirrorPiecePlacement(playerPiece, pieceDefs, nextEnemyBoard.height);
    if (!mirrored) continue;

    const enemyDef = pieceDefs[mirrored.defId];
    const playerDef = pieceDefs[playerPiece.defId];
    if (!enemyDef || !playerDef) continue;

    const footprint = getFootprint(enemyDef, mirrored.x, mirrored.y, mirrored.rotation, mirrored.flipped);
    const fit = validateFootprint(nextEnemyBoard, pieceDefs, footprint);
    if (!fit.ok) continue;

    const id = mirrorInstanceId(playerPiece.instanceId);
    const existing = existingById.get(id);

    if (
      existing &&
      existing.defId === mirrored.defId &&
      existing.x === mirrored.x &&
      existing.y === mirrored.y &&
      existing.rotation === mirrored.rotation &&
      Boolean(existing.flipped) === mirrored.flipped
    ) {
      nextEnemyBoard.pieces.push(existing);
      continue;
    }

    changed = true;

    if (existing && existing.defId === mirrored.defId && existing.x === mirrored.x && existing.y === mirrored.y) {
      const { flipped: _oldFlipped, ...rest } = existing;
      nextEnemyBoard.pieces.push({
        ...rest,
        rotation: mirrored.rotation,
        ...(mirrored.flipped ? { flipped: true } : {}),
        cellStates: existing.cellStates.map(cloneCellStateForReorient),
      });
      continue;
    }

    // If the player returned a moved piece back to its exact turn-start cell & pose (receiving a
    // full refund and restoring its turn-start cellStates), restore the rival's turn-start piece too.
    const turnStartPiece = !(playerPiece.instanceId in state.turnEdits) ? turnStartById.get(id) : undefined;
    if (
      turnStartPiece &&
      turnStartPiece.defId === mirrored.defId &&
      turnStartPiece.x === mirrored.x &&
      turnStartPiece.y === mirrored.y &&
      turnStartPiece.rotation === mirrored.rotation &&
      Boolean(turnStartPiece.flipped) === mirrored.flipped
    ) {
      nextEnemyBoard.pieces.push({
        ...turnStartPiece,
        cellStates: turnStartPiece.cellStates.map(cloneCellStateVerbatim),
      });
      continue;
    }

    const cellStates = createCellStates(enemyDef);
    const runtimeSource = runtimeSourceById?.get(playerPiece.instanceId);
    for (let i = 0; i < cellStates.length; i++) {
      const pCellDef = playerDef.cells[i];
      const srcCell = runtimeSource?.cellStates[i];
      if (srcCell && pCellDef) {
        if ((pCellDef.kind === "producer" || pCellDef.kind === "rotary_producer") && pCellDef.producer) {
          cellStates[i].countdown = srcCell.countdown;
        }
        if (
          pCellDef.kind === "alternator" ||
          pCellDef.kind === "rotary_producer" ||
          pCellDef.kind === "shuttle_doubler"
        ) {
          cellStates[i].altIndex = srcCell.altIndex;
        }
        continue;
      }
      if (pCellDef && (pCellDef.kind === "producer" || pCellDef.kind === "rotary_producer") && pCellDef.producer) {
        cellStates[i].countdown = createCellState(pCellDef).countdown;
      }
      if (options?.copyPlayerOrbsOnFresh) {
        const pCellState = playerPiece.cellStates[i];
        if (pCellState?.orb) {
          cellStates[i].orb = cloneMirroredOrb(pCellState.orb, () => nextOrbId++);
        }
        if (pCellState?.secondaryOrb) {
          cellStates[i].secondaryOrb = cloneMirroredOrb(pCellState.secondaryOrb, () => nextOrbId++);
        }
      }
    }

    nextEnemyBoard.pieces.push({
      instanceId: id,
      defId: mirrored.defId,
      x: mirrored.x,
      y: mirrored.y,
      rotation: mirrored.rotation,
      ...(mirrored.flipped ? { flipped: true } : {}),
      cellStates,
    });
  }

  if (
    !changed &&
    nextEnemyBoard.pieces.length === state.enemy.board.pieces.length &&
    nextEnemyBoard.pieces.every((piece, idx) => piece === state.enemy.board.pieces[idx])
  ) {
    return state;
  }

  return {
    ...state,
    nextOrbId,
    enemy: {
      ...state.enemy,
      board: nextEnemyBoard,
    },
  };
}
