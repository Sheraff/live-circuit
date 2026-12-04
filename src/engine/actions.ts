import { addRotation, createCellStates, getFootprint, validateFootprint } from "./geometry";
import { takeSnapshot } from "./simulation";
import type {
  ActionResult,
  CombatState,
  PieceDefinition,
  PieceDefs,
  PlacedPiece,
  Rotation,
  TurnPieceEdit,
} from "./types";

export const ROTATE_COST = 1;
export const MOVE_COST = 1;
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
): { ok: true; cost: number } | Fail {
  const over = checkOngoing(state);
  if (over) return over;
  const item = state.tray.find((t) => t.trayId === trayId);
  if (!item) return fail(`No tray item "${trayId}"`);
  const def = pieceDefs[item.defId];
  if (!def) return fail(`Unknown piece definition "${item.defId}"`);
  if (def.owner === "enemy") return fail("Enemy pieces cannot be placed by the player");
  if (state.player.mana < def.cost) return fail(`Not enough mana (need ${def.cost}, have ${state.player.mana})`);
  const fit = validateFootprint(state.player.board, pieceDefs, getFootprint(def, x, y, rotation));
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
): ActionResult {
  const check = canPlacePiece(state, pieceDefs, trayId, x, y, rotation);
  if (!check.ok) return { ok: false, reason: check.reason, state };
  const item = state.tray.find((t) => t.trayId === trayId)!;
  const def = pieceDefs[item.defId];
  const piece: PlacedPiece = {
    instanceId: `player-${state.nextInstanceId}`,
    defId: def.id,
    x,
    y,
    rotation,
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
// Rotate (preserves all cell runtime state: resting orbs, crossover lanes, alternator switch)
// ---------------------------------------------------------------------------

function rotateEconomy(
  edit: TurnPieceEdit | undefined,
  piece: PlacedPiece,
  nextRotation: Rotation,
): { cost: number; update: EditUpdate } {
  if (!edit) {
    return {
      cost: ROTATE_COST,
      update: { op: "set", edit: { kind: "rotated", origRotation: piece.rotation, paidCost: ROTATE_COST } },
    };
  }
  if (edit.kind === "placed") return { cost: 0, update: { op: "keep" } };
  const home =
    edit.kind === "rotated"
      ? nextRotation === edit.origRotation
      : piece.x === edit.origX && piece.y === edit.origY && nextRotation === edit.origRotation;
  return home ? { cost: -edit.paidCost, update: { op: "delete" } } : { cost: 0, update: { op: "keep" } };
}

/**
 * Unified per-piece edit economy (see {@link TurnPieceEdit}): the first rotation of an untouched
 * piece costs {@link ROTATE_COST}; rotating a piece already placed, rotated or moved this turn is
 * free (even at 0 mana), and rotating it back to its turn-start pose refunds the paid mana
 * (`cost < 0`).
 */
export function canRotatePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
  deltaSteps: 1 | 3 = 1,
): { ok: true; cost: number; nextRotation: Rotation } | Fail {
  const over = checkOngoing(state);
  if (over) return over;
  const found = findPlayerPiece(state, pieceDefs, instanceId);
  if (!found.ok) return found;
  if (found.piece.locked) return fail("Piece is locked");
  const blocked = statusBlock(found.piece);
  if (blocked) return fail(blocked);
  const nextRotation = addRotation(found.piece.rotation, deltaSteps);
  const { cost } = rotateEconomy(state.turnEdits[instanceId], found.piece, nextRotation);
  const broke = needMana(state, cost);
  if (broke) return broke;
  const fit = validateFootprint(
    state.player.board,
    pieceDefs,
    getFootprint(found.def, found.piece.x, found.piece.y, nextRotation),
    instanceId,
  );
  if (!fit.ok) return fit;
  return { ok: true, cost, nextRotation };
}

export function rotatePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
  deltaSteps: 1 | 3 = 1,
): ActionResult {
  const check = canRotatePiece(state, pieceDefs, instanceId, deltaSteps);
  if (!check.ok) return { ok: false, reason: check.reason, state };
  const found = state.player.board.pieces.find((p) => p.instanceId === instanceId)!;
  const { update } = rotateEconomy(state.turnEdits[instanceId], found, check.nextRotation);
  const pieces = state.player.board.pieces.map((p) =>
    p.instanceId === instanceId ? { ...p, rotation: check.nextRotation } : p,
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
// Move (drops resting orbs, accumulator charge, and resets alternator switches)
// ---------------------------------------------------------------------------

function moveEconomy(
  edit: TurnPieceEdit | undefined,
  piece: PlacedPiece,
  toX: number,
  toY: number,
  nextRotation: Rotation,
): { cost: number; update: EditUpdate } {
  if (!edit) {
    return {
      cost: MOVE_COST,
      update: {
        op: "set",
        edit: { kind: "moved", origX: piece.x, origY: piece.y, origRotation: piece.rotation, paidCost: MOVE_COST },
      },
    };
  }
  if (edit.kind === "placed") return { cost: 0, update: { op: "keep" } };
  if (edit.kind === "rotated") {
    // A "move" that only restores the turn-start pose is an undo: refund.
    if (toX === piece.x && toY === piece.y && nextRotation === edit.origRotation) {
      return { cost: -edit.paidCost, update: { op: "delete" } };
    }
    // Rotate-then-move costs the same single edit as move-then-rotate.
    return {
      cost: 0,
      update: {
        op: "set",
        edit: { kind: "moved", origX: piece.x, origY: piece.y, origRotation: edit.origRotation, paidCost: edit.paidCost },
      },
    };
  }
  const home = toX === edit.origX && toY === edit.origY && nextRotation === edit.origRotation;
  return home ? { cost: -edit.paidCost, update: { op: "delete" } } : { cost: 0, update: { op: "keep" } };
}

export function canMovePiece(
  state: CombatState,
  pieceDefs: PieceDefs,
  instanceId: string,
  toX: number,
  toY: number,
  rotation?: Rotation,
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
  if (toX === piece.x && toY === piece.y && nextRotation === piece.rotation) return fail("Piece is already there");
  const { cost } = moveEconomy(state.turnEdits[instanceId], piece, toX, toY, nextRotation);
  const broke = needMana(state, cost);
  if (broke) return broke;
  const fit = validateFootprint(state.player.board, pieceDefs, getFootprint(def, toX, toY, nextRotation), instanceId);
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
): ActionResult {
  const check = canMovePiece(state, pieceDefs, instanceId, toX, toY, rotation);
  if (!check.ok) return { ok: false, reason: check.reason, state };
  const found = state.player.board.pieces.find((p) => p.instanceId === instanceId)!;
  const { update } = moveEconomy(state.turnEdits[instanceId], found, toX, toY, rotation ?? found.rotation);
  const pieces = state.player.board.pieces.map((p) =>
    p.instanceId === instanceId
      ? {
          ...p,
          x: toX,
          y: toY,
          rotation: rotation ?? p.rotation,
          cellStates: p.cellStates.map((c) => ({ ...c, orb: null, secondaryOrb: null, storedValue: 0, altIndex: 0 as const })),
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
