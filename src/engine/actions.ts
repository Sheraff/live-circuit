import { addRotation, createCellStates, flipPose, getAccumulatorConfig, getFootprint, isPoseEquivalent, validateFootprint } from "./geometry";
import { cloneCellState, takeSnapshot } from "./simulation";
import type {
  ActionResult,
  CellRuntimeState,
  CombatState,
  PieceDefinition,
  PieceDefs,
  PlacedPiece,
  Rotation,
  TurnPieceEdit,
} from "./types";

export const ROTATE_COST = 1;
export const MOVE_COST = 1;
export const FLIP_COST = 1;
export const REMOVE_COST = 0;

type Fail = { ok: false; reason: string };

function fail(reason: string): Fail {
  return { ok: false, reason };
}

function findPlayerPiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
): { ok: true; piece: PlacedPiece; index: number; def: PieceDefinition } | Fail {
  const index = state.player.board.pieces.findIndex((p) => p.instanceId === instanceId);
  if (index < 0) return fail(`No player piece "${instanceId}"`);
  const piece = state.player.board.pieces[index];
  const def = pieceDefs[piece.defId];
  if (!def) return fail(`Unknown piece definition "${piece.defId}"`);
  return { ok: true, piece, index, def };
}

function statusBlock(piece: PlacedPiece): string | null {
  if (piece.cellStates.some((c) => c.frozenTurns > 0)) return "Piece is frozen";
  return null;
}

function checkOngoing(state: CombatState): Fail | null {
  return state.outcome === "ongoing" ? null : fail("Combat is over");
}

/** Wraps a state transition: pushes the pre-action snapshot onto `actionHistory`. */
function commit(prev: CombatState, next: Omit<CombatState, "actionHistory">): CombatState {
  return { ...next, actionHistory: [...prev.actionHistory, takeSnapshot(prev)] };
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const { [key]: _dropped, ...rest } = record;
  return rest;
}

/**
 * Mana ceiling for the current action phase: `maxMana`, or the turn-start mana when Dynamo bonus
 * mana pushed it above the cap (so refunds and free edits never shave the bonus off).
 */
function manaCeiling(state: CombatState): number {
  return Math.max(state.player.maxMana, state.turnStartSnapshot?.player.mana ?? 0);
}

/** Applies `cost` (negative = refund) to the player's mana, clamped at the turn's mana ceiling. */
function withPlayerPieces(state: CombatState, pieces: PlacedPiece[], cost: number) {
  return {
    ...state,
    player: {
      ...state.player,
      mana: Math.min(manaCeiling(state), state.player.mana - cost),
      board: { ...state.player.board, pieces },
    },
  };
}

/** `piece` in pose `(rotation, flipped)`; `flipped` is omitted when `false` to keep snapshots tidy. */
function withPose(piece: PlacedPiece, rotation: Rotation, flipped: boolean): PlacedPiece {
  const { flipped: _old, ...rest } = piece;
  return flipped ? { ...rest, rotation, flipped: true } : { ...rest, rotation };
}

function needMana(state: CombatState, cost: number): Fail | null {
  return cost > 0 && state.player.mana < cost ? fail(`Not enough mana (need ${cost}, have ${state.player.mana})`) : null;
}

/** Turn-edit bookkeeping an action resolves to: keep, set or delete the piece's entry. */
type EditUpdate = { op: "keep" } | { op: "set"; edit: TurnPieceEdit } | { op: "delete" };

function applyEditUpdate(edits: Record<string, TurnPieceEdit>, instanceId: string, update: EditUpdate) {
  if (update.op === "keep") return edits;
  if (update.op === "delete") return withoutKey(edits, instanceId);
  return { ...edits, [instanceId]: update.edit };
}

/**
 * Clones a piece's turn-start `cellStates` from `turnStartSnapshot`. Used when returning a moved
 * piece to its exact turn-start cell and pose (refunding mana), so a move-and-return undo never
 * doubles as a free reset of switch/shuttle state (`altIndex`), resting orbs, or charge.
 */
function turnStartCellStates(state: CombatState, instanceId: string): CellRuntimeState[] | null {
  const orig = state.turnStartSnapshot?.player.board.pieces.find((p) => p.instanceId === instanceId);
  return orig ? orig.cellStates.map(cloneCellState) : null;
}

// ---------------------------------------------------------------------------
// Place
// ---------------------------------------------------------------------------

export function canPlacePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  trayId: string,
  x: number,
  y: number,
  rotation: Rotation,
  flipped = false,
): { ok: true; cost: number } | Fail {
  const over = checkOngoing(state);
  if (over) return over;
  const item = state.tray.find((t) => t.trayId === trayId);
  if (!item) return fail(`No tray item "${trayId}"`);
  const def = pieceDefs[item.defId];
  if (!def) return fail(`Unknown piece definition "${item.defId}"`);
  if (def.owner === "enemy") return fail("Enemy pieces cannot be placed by the player");
  if (state.player.mana < def.cost) return fail(`Not enough mana (need ${def.cost}, have ${state.player.mana})`);
  const fit = validateFootprint(state.player.board, pieceDefs, getFootprint(def, x, y, rotation, flipped));
  if (!fit.ok) return fit;
  return { ok: true, cost: def.cost };
}

export function placePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  trayId: string,
  x: number,
  y: number,
  rotation: Rotation,
  flipped = false,
): ActionResult {
  const check = canPlacePiece(state, pieceDefs, trayId, x, y, rotation, flipped);
  if (!check.ok) return { ok: false, reason: check.reason, state };
  const item = state.tray.find((t) => t.trayId === trayId)!;
  const def = pieceDefs[item.defId];
  const piece: PlacedPiece = {
    instanceId: `player-${state.nextInstanceId}`,
    defId: def.id,
    x,
    y,
    rotation,
    ...(flipped ? { flipped: true } : {}),
    cellStates: createCellStates(def),
  };
  const next = withPlayerPieces(state, [...state.player.board.pieces, piece], check.cost);
  return {
    ok: true,
    state: commit(state, {
      ...next,
      tray: state.tray.filter((t) => t.trayId !== trayId),
      nextInstanceId: state.nextInstanceId + 1,
      turnEdits: { ...state.turnEdits, [piece.instanceId]: { kind: "placed", paidCost: check.cost } },
    }),
  };
}

// ---------------------------------------------------------------------------
// Rotate / flip (preserve all cell runtime state: resting orbs, crossover lanes, alternator switch)
// ---------------------------------------------------------------------------

/**
 * Economy of an in-place orientation edit (rotate or flip) to pose `(nextRotation, nextFlipped)`.
 * `firstCost` is what the edit costs on a piece untouched this turn.
 */
function orientEconomy(
  edit: TurnPieceEdit | undefined,
  piece: PlacedPiece,
  def: PieceDefinition,
  nextRotation: Rotation,
  nextFlipped: boolean,
  firstCost: number,
): { cost: number; update: EditUpdate } {
  if (!edit) {
    const origFlipped = Boolean(piece.flipped);
    return {
      cost: firstCost,
      update: {
        op: "set",
        edit: { kind: "rotated", origRotation: piece.rotation, ...(origFlipped ? { origFlipped } : {}), paidCost: firstCost },
      },
    };
  }
  if (edit.kind === "placed") return { cost: 0, update: { op: "keep" } };
  const homePose = isPoseEquivalent(def, nextRotation, nextFlipped, edit.origRotation, Boolean(edit.origFlipped));
  const home = edit.kind === "rotated" ? homePose : piece.x === edit.origX && piece.y === edit.origY && homePose;
  return home ? { cost: -edit.paidCost, update: { op: "delete" } } : { cost: 0, update: { op: "keep" } };
}

type OrientCheck = { ok: true; cost: number; nextRotation: Rotation; nextFlipped: boolean } | Fail;

function canOrientPiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
  pose: (piece: PlacedPiece) => { rotation: Rotation; flipped: boolean },
  firstCost: number,
  rejectSymmetric: boolean,
): OrientCheck {
  const over = checkOngoing(state);
  if (over) return over;
  const found = findPlayerPiece(state, pieceDefs, instanceId);
  if (!found.ok) return found;
  const { piece, def } = found;
  if (piece.locked) return fail("Piece is locked");
  const blocked = statusBlock(piece);
  if (blocked) return fail(blocked);
  const { rotation: nextRotation, flipped: nextFlipped } = pose(piece);
  if (rejectSymmetric && isPoseEquivalent(def, piece.rotation, Boolean(piece.flipped), nextRotation, nextFlipped)) {
    return fail("Piece is symmetric");
  }
  const { cost } = orientEconomy(state.turnEdits[instanceId], piece, def, nextRotation, nextFlipped, firstCost);
  const broke = needMana(state, cost);
  if (broke) return broke;
  const fit = validateFootprint(
    state.player.board,
    pieceDefs,
    getFootprint(def, piece.x, piece.y, nextRotation, nextFlipped),
    instanceId,
  );
  if (!fit.ok) return fit;
  return { ok: true, cost, nextRotation, nextFlipped };
}

function orientPiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
  check: OrientCheck,
  firstCost: number,
): ActionResult {
  if (!check.ok) return { ok: false, reason: check.reason, state };
  const found = state.player.board.pieces.find((p) => p.instanceId === instanceId)!;
  const def = pieceDefs[found.defId];
  const edit = state.turnEdits[instanceId];
  const { update } = orientEconomy(edit, found, def, check.nextRotation, check.nextFlipped, firstCost);
  const restoredCells = update.op === "delete" && edit?.kind === "moved" ? turnStartCellStates(state, instanceId) : null;
  const pieces = state.player.board.pieces.map((p) =>
    p.instanceId === instanceId
      ? { ...withPose(p, check.nextRotation, check.nextFlipped), ...(restoredCells ? { cellStates: restoredCells } : {}) }
      : p,
  );
  return {
    ok: true,
    state: commit(state, {
      ...withPlayerPieces(state, pieces, check.cost),
      turnEdits: applyEditUpdate(state.turnEdits, instanceId, update),
    }),
  };
}

/**
 * Unified per-piece edit economy (see {@link TurnPieceEdit}): the first rotation of an untouched
 * piece costs {@link ROTATE_COST}; rotating a piece already placed, rotated, flipped or moved this
 * turn is free (even at 0 mana), and rotating it back to (a pose equivalent to) its turn-start pose
 * refunds the paid mana (`cost < 0`). The piece's mirror state is preserved.
 */
export function canRotatePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
  deltaSteps: 1 | 3 = 1,
): { ok: true; cost: number; nextRotation: Rotation } | Fail {
  const check = rotateCheck(state, pieceDefs, instanceId, deltaSteps);
  return check.ok ? { ok: true, cost: check.cost, nextRotation: check.nextRotation } : check;
}

function rotateCheck(state: CombatState, pieceDefs: PieceDefs, instanceId: string, deltaSteps: 1 | 3): OrientCheck {
  return canOrientPiece(
    state,
    pieceDefs,
    instanceId,
    (p) => ({ rotation: addRotation(p.rotation, deltaSteps), flipped: Boolean(p.flipped) }),
    ROTATE_COST,
    false,
  );
}

export function rotatePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
  deltaSteps: 1 | 3 = 1,
): ActionResult {
  return orientPiece(state, pieceDefs, instanceId, rotateCheck(state, pieceDefs, instanceId, deltaSteps), ROTATE_COST);
}

/**
 * Mirrors a piece horizontally on screen (see {@link flipPose}), with the same unified per-piece
 * economy as rotation: {@link FLIP_COST} on an untouched piece, free on a piece already edited
 * this turn, refunded when the piece returns to its turn-start pose. Fails on a mirror-symmetric
 * piece (the flip would be a no-op).
 */
export function canFlipPiece(state: CombatState, pieceDefs: PieceDefs, instanceId: string): OrientCheck {
  return canOrientPiece(
    state,
    pieceDefs,
    instanceId,
    (p) => flipPose(p.rotation, Boolean(p.flipped)),
    FLIP_COST,
    true,
  );
}

export function flipPiece(state: CombatState, pieceDefs: PieceDefs, instanceId: string): ActionResult {
  return orientPiece(state, pieceDefs, instanceId, canFlipPiece(state, pieceDefs, instanceId), FLIP_COST);
}

// ---------------------------------------------------------------------------
// Move (drops resting orbs, accumulator charge, and resets alternator switches)
// ---------------------------------------------------------------------------

function moveEconomy(
  edit: TurnPieceEdit | undefined,
  piece: PlacedPiece,
  def: PieceDefinition,
  toX: number,
  toY: number,
  nextRotation: Rotation,
  nextFlipped: boolean,
): { cost: number; update: EditUpdate } {
  if (!edit) {
    const origFlipped = Boolean(piece.flipped);
    return {
      cost: MOVE_COST,
      update: {
        op: "set",
        edit: {
          kind: "moved",
          origX: piece.x,
          origY: piece.y,
          origRotation: piece.rotation,
          ...(origFlipped ? { origFlipped } : {}),
          paidCost: MOVE_COST,
        },
      },
    };
  }
  if (edit.kind === "placed") return { cost: 0, update: { op: "keep" } };
  const homePose = isPoseEquivalent(def, nextRotation, nextFlipped, edit.origRotation, Boolean(edit.origFlipped));
  if (edit.kind === "rotated") {
    // A "move" that only restores the turn-start pose is an undo: refund.
    if (toX === piece.x && toY === piece.y && homePose) {
      return { cost: -edit.paidCost, update: { op: "delete" } };
    }
    // Rotate/flip-then-move costs the same single edit as move-then-rotate.
    return {
      cost: 0,
      update: {
        op: "set",
        edit: {
          kind: "moved",
          origX: piece.x,
          origY: piece.y,
          origRotation: edit.origRotation,
          ...(edit.origFlipped ? { origFlipped: true } : {}),
          paidCost: edit.paidCost,
        },
      },
    };
  }
  const home = toX === edit.origX && toY === edit.origY && homePose;
  return home ? { cost: -edit.paidCost, update: { op: "delete" } } : { cost: 0, update: { op: "keep" } };
}

export function canMovePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
  toX: number,
  toY: number,
  rotation?: Rotation,
  flipped?: boolean,
): { ok: true; cost: number } | Fail {
  const over = checkOngoing(state);
  if (over) return over;
  const found = findPlayerPiece(state, pieceDefs, instanceId);
  if (!found.ok) return found;
  const { piece, def } = found;
  if (piece.locked) return fail("Piece is locked");
  const blocked = statusBlock(piece);
  if (blocked) return fail(blocked);
  const nextRotation = rotation ?? piece.rotation;
  const nextFlipped = flipped ?? Boolean(piece.flipped);
  if (toX === piece.x && toY === piece.y && nextRotation === piece.rotation && nextFlipped === Boolean(piece.flipped)) {
    return fail("Piece is already there");
  }
  const { cost } = moveEconomy(state.turnEdits[instanceId], piece, def, toX, toY, nextRotation, nextFlipped);
  const broke = needMana(state, cost);
  if (broke) return broke;
  const fit = validateFootprint(
    state.player.board,
    pieceDefs,
    getFootprint(def, toX, toY, nextRotation, nextFlipped),
    instanceId,
  );
  if (!fit.ok) return fit;
  return { ok: true, cost };
}

export function movePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
  toX: number,
  toY: number,
  rotation?: Rotation,
  flipped?: boolean,
): ActionResult {
  const check = canMovePiece(state, pieceDefs, instanceId, toX, toY, rotation, flipped);
  if (!check.ok) return { ok: false, reason: check.reason, state };
  const found = state.player.board.pieces.find((p) => p.instanceId === instanceId)!;
  const def = pieceDefs[found.defId];
  const nextRotation = rotation ?? found.rotation;
  const nextFlipped = flipped ?? Boolean(found.flipped);
  const { update } = moveEconomy(state.turnEdits[instanceId], found, def, toX, toY, nextRotation, nextFlipped);
  const restoredCells = update.op === "delete" ? turnStartCellStates(state, instanceId) : null;
  const pieces = state.player.board.pieces.map((p) =>
    p.instanceId === instanceId
      ? {
          ...withPose(p, nextRotation, nextFlipped),
          x: toX,
          y: toY,
          cellStates:
            restoredCells ??
            p.cellStates.map((c, i) => {
              const cellDef = def.cells[i];
              const { storedCount: _droppedCount, storedEchoFromPieceId: _droppedEcho, heldSinkTrigger: _droppedHeld, ...rest } = c;
              return {
                ...rest,
                orb: null,
                secondaryOrb: null,
                storedValue: 0,
                altIndex: 0 as const,
                ...(cellDef?.kind === "accumulator" ? { countdown: getAccumulatorConfig(cellDef).releaseEvery } : {}),
              };
            }),
        }
      : p,
  );
  return {
    ok: true,
    state: commit(state, {
      ...withPlayerPieces(state, pieces, check.cost),
      turnEdits: applyEditUpdate(state.turnEdits, instanceId, update),
    }),
  };
}

// ---------------------------------------------------------------------------
// Remove (returns the piece to the tray; drops resting orbs)
// ---------------------------------------------------------------------------

/**
 * Removing an untouched piece is free ({@link REMOVE_COST}); removing a piece edited this turn
 * refunds whatever it cost this turn (`cost === -paidCost`): the full placement cost for a piece
 * placed this turn, or the 1M paid to rotate/move it.
 */
export function canRemovePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
): { ok: true; cost: number } | Fail {
  const over = checkOngoing(state);
  if (over) return over;
  const found = findPlayerPiece(state, pieceDefs, instanceId);
  if (!found.ok) return found;
  if (found.piece.locked) return fail("Piece is locked");
  const blocked = statusBlock(found.piece);
  if (blocked) return fail(blocked);
  const edit = state.turnEdits[instanceId];
  return { ok: true, cost: edit ? -edit.paidCost : REMOVE_COST };
}

export function removePiece(state: CombatState, pieceDefs: PieceDefs, instanceId: string): ActionResult {
  const check = canRemovePiece(state, pieceDefs, instanceId);
  if (!check.ok) return { ok: false, reason: check.reason, state };
  const piece = state.player.board.pieces.find((p) => p.instanceId === instanceId)!;
  const next = withPlayerPieces(
    state,
    state.player.board.pieces.filter((p) => p.instanceId !== instanceId),
    check.cost,
  );
  return {
    ok: true,
    state: commit(state, {
      ...next,
      tray: [...state.tray, { trayId: `tray-${state.nextInstanceId}`, defId: piece.defId }],
      nextInstanceId: state.nextInstanceId + 1,
      turnEdits: withoutKey(state.turnEdits, instanceId),
    }),
  };
}

// ---------------------------------------------------------------------------
// Undo / reset (free)
// ---------------------------------------------------------------------------

/** Pops the latest action snapshot. Free. Returns `state` unchanged if there is nothing to undo. */
export function undoAction(state: CombatState): CombatState {
  if (state.actionHistory.length === 0) return state;
  const snapshot = state.actionHistory[state.actionHistory.length - 1];
  return { ...state, ...snapshot, actionHistory: state.actionHistory.slice(0, -1) };
}

/** Restores the state captured at the start of the action phase. Free. */
export function resetTurn(state: CombatState): CombatState {
  if (state.actionHistory.length === 0) return state;
  return { ...state, ...state.turnStartSnapshot, actionHistory: [] };
}

export function canUndo(state: CombatState): boolean {
  return state.actionHistory.length > 0;
}
