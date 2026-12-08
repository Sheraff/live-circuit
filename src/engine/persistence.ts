import { cellKey, getFootprint, inBounds } from "./geometry";
import { cloneFighter } from "./simulation";
import type {
  BoardState,
  CellRuntimeState,
  CombatOutcome,
  CombatSnapshot,
  CombatState,
  EncounterDefinition,
  FighterState,
  Orb,
  PieceDefs,
  PlacedPiece,
  Rotation,
  TickEvent,
  TickEventType,
  TrayItem,
  TurnPieceEdit,
} from "./types";

export const SAVED_STATES_STORAGE_KEY = "live-circuit:saved-states-v1";
export const LAST_ENCOUNTER_STORAGE_KEY = "live-circuit:last-encounter-v1";

const STORE_VERSION = 1 as const;
const MAX_PERSISTED_ACTION_HISTORY = 32;
const MAX_PERSISTED_TICK_EVENTS = 120;
const COMPACT_TICK_EVENTS = 60;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SavedEncounterMeta {
  revealedHintCount?: number;
}

export interface SavedEncounterEntry {
  version: typeof STORE_VERSION;
  signature: string;
  savedAt: number;
  state: CombatState;
  revealedHintCount: number;
}

export interface EncounterStateStore {
  version: typeof STORE_VERSION;
  entries: Record<string, SavedEncounterEntry>;
}

export interface LoadedEncounterState {
  state: CombatState;
  revealedHintCount: number;
}

const VALID_OUTCOMES: ReadonlySet<CombatOutcome> = new Set(["ongoing", "victory", "defeat", "draw"]);

const VALID_TICK_EVENT_TYPES: ReadonlySet<TickEventType> = new Set([
  "shield_decay",
  "orb_move",
  "orb_spill",
  "orb_blocked",
  "orb_clash",
  "shield",
  "damage",
  "slow_hit",
  "slow_miss",
  "beam_reflect",
  "siphon_tap",
  "siphon_miss",
  "transform",
  "overheat",
  "accumulate_charge",
  "accumulate_release",
  "produce",
  "reactive_suppressed",
  "mana_gain",
  "sync_release",
  "skim",
  "portal_warp",
  "wrapper_echo",
  "harmonic_resonate",
  "shuttle_slide",
  "combine",
  "alt_flip",
  "split",
  "script_event",
]);

// ---------------------------------------------------------------------------
// Deep cloning
// ---------------------------------------------------------------------------

function deepCloneJsonValue<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => deepCloneJsonValue(item)) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) out[k] = deepCloneJsonValue(v);
  }
  return out as T;
}

function cloneTurnEdits(edits: Record<string, TurnPieceEdit>): Record<string, TurnPieceEdit> {
  const out: Record<string, TurnPieceEdit> = {};
  for (const [id, edit] of Object.entries(edits)) {
    out[id] = { ...edit };
  }
  return out;
}

export function cloneSnapshot(snapshot: CombatSnapshot): CombatSnapshot {
  return {
    player: cloneFighter(snapshot.player),
    enemy: cloneFighter(snapshot.enemy),
    tray: snapshot.tray.map((t) => ({ trayId: t.trayId, defId: t.defId })),
    nextOrbId: snapshot.nextOrbId,
    nextInstanceId: snapshot.nextInstanceId,
    turnEdits: cloneTurnEdits(snapshot.turnEdits),
  };
}

export function cloneCombatState(state: CombatState): CombatState {
  return {
    encounterId: state.encounterId,
    turn: state.turn,
    outcome: state.outcome,
    nextOrbId: state.nextOrbId,
    nextInstanceId: state.nextInstanceId,
    player: cloneFighter(state.player),
    enemy: cloneFighter(state.enemy),
    tray: state.tray.map((t) => ({ trayId: t.trayId, defId: t.defId })),
    turnEdits: cloneTurnEdits(state.turnEdits),
    lastTickEvents: state.lastTickEvents.map((ev) => deepCloneJsonValue(ev)),
    lastAnnouncement: state.lastAnnouncement,
    ...(state.mirrorActive ? { mirrorActive: true } : {}),
    actionHistory: state.actionHistory.map(cloneSnapshot),
    turnStartSnapshot: cloneSnapshot(state.turnStartSnapshot),
  };
}

function cloneEntry(entry: SavedEncounterEntry): SavedEncounterEntry {
  return {
    version: STORE_VERSION,
    signature: entry.signature,
    savedAt: entry.savedAt,
    state: cloneCombatState(entry.state),
    revealedHintCount: entry.revealedHintCount,
  };
}

// ---------------------------------------------------------------------------
// Deterministic encounter signature
// ---------------------------------------------------------------------------

function fnv1a32(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Deterministic fingerprint of an encounter's mechanical layout and balance parameters.
 * Any change to board dimensions, HP/mana caps, blocked cells, starter/enemy pieces, tray pieces,
 * or scripted actions changes the signature so stale saves invalidate cleanly.
 */
export function encounterSignature(enc: EncounterDefinition): string {
  const canonical = JSON.stringify({
    id: enc.id,
    boardWidth: enc.boardWidth,
    boardHeight: enc.boardHeight,
    playerMaxHp: enc.playerMaxHp,
    enemyMaxHp: enc.enemyMaxHp,
    playerMaxMana: enc.playerMaxMana,
    infiniteHp: Boolean(enc.infiniteHp),
    playerBlockedCells: (enc.playerBlockedCells ?? []).map((c) => [c.x, c.y]),
    enemyBlockedCells: (enc.enemyBlockedCells ?? []).map((c) => [c.x, c.y]),
    playerStarterPieces: enc.playerStarterPieces.map((p) => ({
      instanceId: p.instanceId,
      defId: p.defId,
      x: p.x,
      y: p.y,
      rotation: p.rotation,
      flipped: Boolean(p.flipped),
      locked: Boolean(p.locked),
      initialOrbs: (p.initialOrbs ?? []).map((o) => [o.cellIndex, o.value]),
    })),
    enemyInitialPieces: enc.enemyInitialPieces.map((p) => ({
      instanceId: p.instanceId,
      defId: p.defId,
      x: p.x,
      y: p.y,
      rotation: p.rotation,
      flipped: Boolean(p.flipped),
      locked: Boolean(p.locked),
      initialOrbs: (p.initialOrbs ?? []).map((o) => [o.cellIndex, o.value]),
    })),
    playerTrayDefIds: enc.playerTrayDefIds,
    scriptedEvents: enc.scriptedEvents.map((e) => ({
      turn: e.turn,
      action: e.action,
    })),
    ...(enc.mirrorPlayerFromTurn !== undefined ? { mirrorPlayerFromTurn: enc.mirrorPlayerFromTurn } : {}),
    ...(enc.mirrorPlayerLag !== undefined ? { mirrorPlayerLag: enc.mirrorPlayerLag } : {}),
    ...(enc.mirrorPlayerBelowHp !== undefined ? { mirrorPlayerBelowHp: enc.mirrorPlayerBelowHp } : {}),
  });
  const h1 = fnv1a32(canonical, 0x811c9dc5);
  const h2 = fnv1a32(canonical, 0x9e3779b9);
  return `${enc.id}:${h1}${h2}`;
}

// ---------------------------------------------------------------------------
// Deep validation
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isFiniteNonNegNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isFiniteInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isFiniteNonNegInt(value: unknown): value is number {
  return isFiniteInt(value) && value >= 0;
}

function isPositiveInt(value: unknown): value is number {
  return isFiniteInt(value) && value >= 1;
}

function isRotation(value: unknown): value is Rotation {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function isAltIndex(value: unknown): value is 0 | 1 {
  return value === 0 || value === 1;
}

function hasOwnDef(defs: PieceDefs, defId: string): boolean {
  return Object.prototype.hasOwnProperty.call(defs, defId);
}

function validateOrb(raw: unknown): Orb | null | undefined {
  if (raw === null) return null;
  if (!isRecord(raw)) return undefined;
  if (!isPositiveInt(raw.id) || !isFiniteNonNegNumber(raw.value)) return undefined;
  if (raw.momentumStreak !== undefined && !isFiniteNonNegInt(raw.momentumStreak)) return undefined;
  if (raw.echoedFromPieceId !== undefined && !isNonEmptyString(raw.echoedFromPieceId)) return undefined;
  if (
    raw.enteredFrom !== undefined &&
    raw.enteredFrom !== "N" &&
    raw.enteredFrom !== "E" &&
    raw.enteredFrom !== "S" &&
    raw.enteredFrom !== "W"
  ) {
    return undefined;
  }
  const orb: Orb = { id: raw.id, value: raw.value };
  if (typeof raw.momentumStreak === "number" && raw.momentumStreak > 0) {
    orb.momentumStreak = raw.momentumStreak;
  }
  if (typeof raw.echoedFromPieceId === "string") {
    orb.echoedFromPieceId = raw.echoedFromPieceId;
  }
  if (raw.enteredFrom !== undefined) {
    orb.enteredFrom = raw.enteredFrom;
  }
  return orb;
}

function validateCellState(raw: unknown): CellRuntimeState | null {
  if (!isRecord(raw)) return null;
  const orb = validateOrb(raw.orb);
  if (orb === undefined) return null;
  const secondaryOrb = validateOrb(raw.secondaryOrb);
  if (secondaryOrb === undefined) return null;
  if (
    !isFiniteNonNegInt(raw.frozenTurns) ||
    !isFiniteNonNegInt(raw.overheatTurns) ||
    !isFiniteNonNegInt(raw.countdown) ||
    !isFiniteNonNegNumber(raw.storedValue) ||
    !isAltIndex(raw.altIndex)
  ) {
    return null;
  }
  if (raw.storedCount !== undefined && !isFiniteNonNegInt(raw.storedCount)) {
    return null;
  }
  if (raw.storedEchoFromPieceId !== undefined && !isNonEmptyString(raw.storedEchoFromPieceId)) {
    return null;
  }
  if (raw.heldSinkTrigger !== undefined && typeof raw.heldSinkTrigger !== "boolean") {
    return null;
  }
  const cell: CellRuntimeState = {
    orb,
    frozenTurns: raw.frozenTurns,
    overheatTurns: raw.overheatTurns,
    countdown: raw.countdown,
    storedValue: raw.storedValue,
    altIndex: raw.altIndex,
    secondaryOrb,
  };
  if (typeof raw.storedCount === "number" && raw.storedCount > 0) {
    cell.storedCount = raw.storedCount;
  }
  if (typeof raw.storedEchoFromPieceId === "string") {
    cell.storedEchoFromPieceId = raw.storedEchoFromPieceId;
  }
  if (raw.heldSinkTrigger === true) {
    cell.heldSinkTrigger = true;
  }
  return cell;
}

function validateBoard(raw: unknown, enc: EncounterDefinition, defs: PieceDefs): BoardState | null {
  if (!isRecord(raw)) return null;
  if (raw.width !== enc.boardWidth || raw.height !== enc.boardHeight) return null;
  if (!Array.isArray(raw.pieces)) return null;

  const boardDims = { width: enc.boardWidth, height: enc.boardHeight };
  let blockedCells: Array<{ x: number; y: number }> | undefined;
  const blockedKeys = new Set<string>();
  if (raw.blockedCells !== undefined) {
    if (!Array.isArray(raw.blockedCells)) return null;
    blockedCells = [];
    for (const c of raw.blockedCells) {
      if (!isRecord(c) || !isFiniteInt(c.x) || !isFiniteInt(c.y) || !inBounds(boardDims, c.x, c.y)) {
        return null;
      }
      blockedCells.push({ x: c.x, y: c.y });
      blockedKeys.add(cellKey(c.x, c.y));
    }
  }

  const pieces: PlacedPiece[] = [];
  const seenInstanceIds = new Set<string>();
  const occupiedKeys = new Set<string>();

  for (const rawPiece of raw.pieces) {
    if (!isRecord(rawPiece)) return null;
    if (!isNonEmptyString(rawPiece.instanceId) || seenInstanceIds.has(rawPiece.instanceId)) return null;
    if (!isNonEmptyString(rawPiece.defId) || !hasOwnDef(defs, rawPiece.defId)) return null;
    if (!isFiniteInt(rawPiece.x) || !isFiniteInt(rawPiece.y) || !isRotation(rawPiece.rotation)) return null;
    if (rawPiece.flipped !== undefined && typeof rawPiece.flipped !== "boolean") return null;
    if (rawPiece.locked !== undefined && typeof rawPiece.locked !== "boolean") return null;

    const def = defs[rawPiece.defId];
    if (!Array.isArray(rawPiece.cellStates) || rawPiece.cellStates.length !== def.cells.length) return null;

    const cellStates: CellRuntimeState[] = [];
    for (const rawCell of rawPiece.cellStates) {
      const cell = validateCellState(rawCell);
      if (!cell) return null;
      cellStates.push(cell);
    }

    const flipped = Boolean(rawPiece.flipped);
    const footprint = getFootprint(def, rawPiece.x, rawPiece.y, rawPiece.rotation, flipped);
    for (const f of footprint) {
      if (!inBounds(boardDims, f.x, f.y)) return null;
      const key = cellKey(f.x, f.y);
      if (blockedKeys.has(key) || occupiedKeys.has(key)) return null;
      occupiedKeys.add(key);
    }

    seenInstanceIds.add(rawPiece.instanceId);
    const piece: PlacedPiece = {
      instanceId: rawPiece.instanceId,
      defId: rawPiece.defId,
      x: rawPiece.x,
      y: rawPiece.y,
      rotation: rawPiece.rotation,
      ...(flipped ? { flipped: true } : {}),
      ...(rawPiece.locked ? { locked: true } : {}),
      cellStates,
    };
    pieces.push(piece);
  }

  return {
    width: enc.boardWidth,
    height: enc.boardHeight,
    pieces,
    ...(blockedCells && blockedCells.length > 0 ? { blockedCells } : {}),
  };
}

function validateFighter(
  raw: unknown,
  enc: EncounterDefinition,
  defs: PieceDefs,
  side: "player" | "enemy",
): FighterState | null {
  if (!isRecord(raw)) return null;
  const expectedMaxHp = side === "player" ? enc.playerMaxHp : enc.enemyMaxHp;
  if (raw.maxHp !== expectedMaxHp || !isFiniteNonNegNumber(raw.hp) || raw.hp > expectedMaxHp) return null;
  if (!isFiniteNonNegNumber(raw.shield)) return null;
  if (!isFiniteNonNegNumber(raw.mana) || !isFiniteNonNegNumber(raw.maxMana)) return null;
  if (side === "player" && raw.maxMana !== enc.playerMaxMana) return null;
  if (!isFiniteNonNegNumber(raw.bonusManaNextTurn)) return null;
  if (raw.infiniteHp !== undefined && typeof raw.infiniteHp !== "boolean") return null;
  if (Boolean(raw.infiniteHp) !== Boolean(enc.infiniteHp)) return null;

  const board = validateBoard(raw.board, enc, defs);
  if (!board) return null;

  return {
    hp: raw.hp,
    maxHp: raw.maxHp,
    shield: raw.shield,
    mana: raw.mana,
    maxMana: raw.maxMana,
    bonusManaNextTurn: raw.bonusManaNextTurn,
    board,
    ...(raw.infiniteHp ? { infiniteHp: true } : {}),
  };
}

function validateTray(raw: unknown, defs: PieceDefs): TrayItem[] | null {
  if (!Array.isArray(raw)) return null;
  const out: TrayItem[] = [];
  const seenTrayIds = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item)) return null;
    if (!isNonEmptyString(item.trayId) || seenTrayIds.has(item.trayId)) return null;
    if (!isNonEmptyString(item.defId) || !hasOwnDef(defs, item.defId)) return null;
    seenTrayIds.add(item.trayId);
    out.push({ trayId: item.trayId, defId: item.defId });
  }
  return out;
}

function validateTurnEdits(raw: unknown): Record<string, TurnPieceEdit> | null {
  if (!isRecord(raw)) return null;
  const out: Record<string, TurnPieceEdit> = {};
  for (const [instanceId, value] of Object.entries(raw)) {
    if (!isNonEmptyString(instanceId) || !isRecord(value)) return null;
    if (!isFiniteNonNegNumber(value.paidCost)) return null;
    if (value.kind === "placed") {
      out[instanceId] = { kind: "placed", paidCost: value.paidCost };
    } else if (value.kind === "rotated") {
      if (!isRotation(value.origRotation)) return null;
      if (value.origFlipped !== undefined && typeof value.origFlipped !== "boolean") return null;
      out[instanceId] = {
        kind: "rotated",
        origRotation: value.origRotation,
        ...(value.origFlipped ? { origFlipped: true } : {}),
        paidCost: value.paidCost,
      };
    } else if (value.kind === "moved") {
      if (!isFiniteInt(value.origX) || !isFiniteInt(value.origY) || !isRotation(value.origRotation)) return null;
      if (value.origFlipped !== undefined && typeof value.origFlipped !== "boolean") return null;
      out[instanceId] = {
        kind: "moved",
        origX: value.origX,
        origY: value.origY,
        origRotation: value.origRotation,
        ...(value.origFlipped ? { origFlipped: true } : {}),
        paidCost: value.paidCost,
      };
    } else {
      return null;
    }
  }
  return out;
}

function validateSnapshot(raw: unknown, enc: EncounterDefinition, defs: PieceDefs): CombatSnapshot | null {
  if (!isRecord(raw)) return null;
  if (!isPositiveInt(raw.nextOrbId) || !isPositiveInt(raw.nextInstanceId)) return null;
  const player = validateFighter(raw.player, enc, defs, "player");
  if (!player) return null;
  const enemy = validateFighter(raw.enemy, enc, defs, "enemy");
  if (!enemy) return null;
  const tray = validateTray(raw.tray, defs);
  if (!tray) return null;
  const turnEdits = validateTurnEdits(raw.turnEdits);
  if (!turnEdits) return null;
  return {
    player,
    enemy,
    tray,
    nextOrbId: raw.nextOrbId,
    nextInstanceId: raw.nextInstanceId,
    turnEdits,
  };
}

function validateTickEvents(raw: unknown): TickEvent[] | null {
  if (!Array.isArray(raw)) return null;
  const out: TickEvent[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.type !== "string" || !VALID_TICK_EVENT_TYPES.has(item.type as TickEventType)) {
      return null;
    }
    out.push(deepCloneJsonValue(item) as unknown as TickEvent);
  }
  return out;
}

/**
 * Deep-validates a raw persisted `CombatState` (or `SavedEncounterEntry`) against the encounter
 * definition and piece registry. Returns a clean, deep-cloned `CombatState`, or `null` if invalid
 * or stale.
 */
export function validateSavedCombatState(
  raw: unknown,
  enc: EncounterDefinition,
  defs: PieceDefs,
): CombatState | null {
  if (!isRecord(raw)) return null;

  // Accept either a wrapped SavedEncounterEntry or a bare CombatState.
  let stateRaw: unknown = raw;
  if ("signature" in raw && "state" in raw) {
    if (raw.version !== STORE_VERSION) return null;
    if (raw.signature !== encounterSignature(enc)) return null;
    stateRaw = raw.state;
  }

  if (!isRecord(stateRaw)) return null;
  if (stateRaw.encounterId !== enc.id) return null;
  if (!isPositiveInt(stateRaw.turn)) return null;
  if (typeof stateRaw.outcome !== "string" || !VALID_OUTCOMES.has(stateRaw.outcome as CombatOutcome)) return null;
  if (!isPositiveInt(stateRaw.nextOrbId) || !isPositiveInt(stateRaw.nextInstanceId)) return null;
  if (stateRaw.lastAnnouncement !== null && typeof stateRaw.lastAnnouncement !== "string") return null;
  if (stateRaw.mirrorActive !== undefined && typeof stateRaw.mirrorActive !== "boolean") return null;

  const player = validateFighter(stateRaw.player, enc, defs, "player");
  if (!player) return null;
  const enemy = validateFighter(stateRaw.enemy, enc, defs, "enemy");
  if (!enemy) return null;
  const tray = validateTray(stateRaw.tray, defs);
  if (!tray) return null;
  const turnEdits = validateTurnEdits(stateRaw.turnEdits);
  if (!turnEdits) return null;
  const lastTickEvents = validateTickEvents(stateRaw.lastTickEvents);
  if (!lastTickEvents) return null;
  const turnStartSnapshot = validateSnapshot(stateRaw.turnStartSnapshot, enc, defs);
  if (!turnStartSnapshot) return null;

  if (!Array.isArray(stateRaw.actionHistory)) return null;
  const actionHistory: CombatSnapshot[] = [];
  for (const snapRaw of stateRaw.actionHistory) {
    const snap = validateSnapshot(snapRaw, enc, defs);
    if (!snap) return null;
    actionHistory.push(snap);
  }

  return {
    encounterId: enc.id,
    turn: stateRaw.turn,
    outcome: stateRaw.outcome as CombatOutcome,
    nextOrbId: stateRaw.nextOrbId,
    nextInstanceId: stateRaw.nextInstanceId,
    player,
    enemy,
    tray,
    turnEdits,
    lastTickEvents,
    lastAnnouncement: stateRaw.lastAnnouncement,
    ...(stateRaw.mirrorActive ? { mirrorActive: true } : {}),
    actionHistory,
    turnStartSnapshot,
  };
}

export function validateSavedEncounterEntry(
  raw: unknown,
  enc: EncounterDefinition,
  defs: PieceDefs,
): LoadedEncounterState | null {
  if (!isRecord(raw)) return null;
  if (raw.version !== STORE_VERSION) return null;
  if (raw.signature !== encounterSignature(enc)) return null;
  const state = validateSavedCombatState(raw.state, enc, defs);
  if (!state) return null;
  const revealedHintCount = isFiniteNonNegInt(raw.revealedHintCount) ? raw.revealedHintCount : 1;
  return { state, revealedHintCount };
}

// ---------------------------------------------------------------------------
// Storage adapter + per-storage in-memory fallback cache
// ---------------------------------------------------------------------------

interface CacheBucket {
  entries: Map<string, SavedEncounterEntry>;
  deletedIds: Set<string>;
  lastEncounterId: string | null;
  storageWriteFailed: boolean;
  lastWrittenRaw: string | null;
  lastEncounterWriteFailed: boolean;
  lastWrittenEncounterId: string | null;
}

function createBucket(): CacheBucket {
  return {
    entries: new Map(),
    deletedIds: new Set(),
    lastEncounterId: null,
    storageWriteFailed: false,
    lastWrittenRaw: null,
    lastEncounterWriteFailed: false,
    lastWrittenEncounterId: null,
  };
}

const storageBuckets = new WeakMap<StorageLike, CacheBucket>();
let noStorageBucket = createBucket();

function getBucket(storage: StorageLike | null): CacheBucket {
  if (!storage) return noStorageBucket;
  let bucket = storageBuckets.get(storage);
  if (!bucket) {
    bucket = createBucket();
    storageBuckets.set(storage, bucket);
  }
  return bucket;
}

/** Clears the in-memory fallback cache (primarily for tests). */
export function resetPersistenceMemoryCache(storage?: StorageLike): void {
  if (storage) {
    storageBuckets.delete(storage);
  } else {
    noStorageBucket = createBucket();
    const defaultStorage = resolveStorage();
    if (defaultStorage) storageBuckets.delete(defaultStorage);
  }
}

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Private browsing or blocked storage access.
  }
  return null;
}

function readRawStoreEntriesFromStorage(storage: StorageLike | null): Record<string, unknown> | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(SAVED_STATES_STORAGE_KEY);
  } catch {
    return null;
  }

  if (raw === null) return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== STORE_VERSION || !isRecord(parsed.entries)) {
      return {};
    }
    return parsed.entries;
  } catch {
    return {};
  }
}

function storageWasExternallyModified(storage: StorageLike | null, bucket: CacheBucket): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(SAVED_STATES_STORAGE_KEY) !== bucket.lastWrittenRaw;
  } catch {
    return false;
  }
}

function trimStateForStorage(state: CombatState, maxActionHistory: number, maxTickEvents: number): CombatState {
  const cloned = cloneCombatState(state);
  if (cloned.actionHistory.length > maxActionHistory) {
    cloned.actionHistory = maxActionHistory <= 0 ? [] : cloned.actionHistory.slice(-maxActionHistory);
  }
  if (cloned.lastTickEvents.length > maxTickEvents) {
    cloned.lastTickEvents = maxTickEvents <= 0 ? [] : cloned.lastTickEvents.slice(-maxTickEvents);
  }
  return cloned;
}

function compactEntry(entry: SavedEncounterEntry): SavedEncounterEntry {
  return {
    version: STORE_VERSION,
    signature: entry.signature,
    savedAt: entry.savedAt,
    revealedHintCount: entry.revealedHintCount,
    state: trimStateForStorage(entry.state, 0, COMPACT_TICK_EVENTS),
  };
}

function tryWriteStore(
  storage: StorageLike,
  entries: Record<string, unknown>,
  bucket: CacheBucket,
): boolean {
  const payload: { version: typeof STORE_VERSION; entries: Record<string, unknown> } = {
    version: STORE_VERSION,
    entries,
  };
  try {
    const serialized = JSON.stringify(payload);
    storage.setItem(SAVED_STATES_STORAGE_KEY, serialized);
    bucket.lastWrittenRaw = serialized;
    bucket.storageWriteFailed = false;
    bucket.deletedIds.clear();
    return true;
  } catch {
    return false;
  }
}

function entrySavedAt(raw: unknown): number {
  if (isRecord(raw) && typeof raw.savedAt === "number" && Number.isFinite(raw.savedAt)) {
    return raw.savedAt;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Public persistence API
// ---------------------------------------------------------------------------

/**
 * Persists the current combat state (and optional UI metadata like revealed hint count) for an
 * encounter. Always caches a deep clone in memory so level switching works even when storage is
 * unavailable or exceeds quota. Returns `true` if persisted to `storage`, `false` if memory-only.
 */
export function saveEncounterState(
  enc: EncounterDefinition,
  state: CombatState,
  meta?: SavedEncounterMeta,
  storage?: StorageLike,
): boolean {
  const targetStorage = resolveStorage(storage);
  const bucket = getBucket(targetStorage);
  const revealedHintCount =
    meta?.revealedHintCount !== undefined && isFiniteNonNegInt(meta.revealedHintCount) ? meta.revealedHintCount : 1;

  const memoryEntry: SavedEncounterEntry = {
    version: STORE_VERSION,
    signature: encounterSignature(enc),
    savedAt: Date.now(),
    state: cloneCombatState(state),
    revealedHintCount,
  };

  // Update in-memory cache first with a full deep clone.
  bucket.entries.set(enc.id, memoryEntry);
  bucket.deletedIds.delete(enc.id);

  if (!targetStorage) {
    bucket.storageWriteFailed = true;
    return false;
  }

  // Merge with any existing entries already persisted in storage so other encounters survive reloads.
  const existing = readRawStoreEntriesFromStorage(targetStorage);
  const merged: Record<string, unknown> = existing ? { ...existing } : {};
  for (const deletedId of bucket.deletedIds) {
    delete merged[deletedId];
  }
  for (const [id, cached] of bucket.entries) {
    merged[id] = {
      ...cached,
      state: trimStateForStorage(cached.state, MAX_PERSISTED_ACTION_HISTORY, MAX_PERSISTED_TICK_EVENTS),
    };
  }

  if (tryWriteStore(targetStorage, merged, bucket)) {
    return true;
  }

  // Quota fallback 1: drop mid-turn actionHistory (turnStartSnapshot stays intact) & trim tick events.
  const compacted: Record<string, unknown> = {};
  for (const [id, rawEntry] of Object.entries(merged)) {
    const cached = bucket.entries.get(id);
    if (cached) {
      compacted[id] = compactEntry(cached);
    } else if (isRecord(rawEntry) && isRecord(rawEntry.state)) {
      const events = Array.isArray(rawEntry.state.lastTickEvents)
        ? rawEntry.state.lastTickEvents.slice(-COMPACT_TICK_EVENTS)
        : rawEntry.state.lastTickEvents;
      compacted[id] = {
        ...rawEntry,
        state: { ...rawEntry.state, actionHistory: [], lastTickEvents: events },
      };
    } else {
      compacted[id] = rawEntry;
    }
  }
  if (tryWriteStore(targetStorage, compacted, bucket)) {
    return true;
  }

  // Quota fallback 2: evict oldest other encounters until it fits.
  const otherIds = Object.keys(compacted)
    .filter((id) => id !== enc.id)
    .sort((a, b) => entrySavedAt(compacted[a]) - entrySavedAt(compacted[b]));
  for (const evictId of otherIds) {
    delete compacted[evictId];
    if (tryWriteStore(targetStorage, compacted, bucket)) {
      return true;
    }
  }

  bucket.storageWriteFailed = true;
  return false;
}

/**
 * Loads and validates the saved state for `enc`. Returns `{ state, revealedHintCount }` (freshly
 * deep-cloned) or `null` if no valid, signature-matching save exists.
 */
export function loadEncounterState(
  enc: EncounterDefinition,
  defs: PieceDefs,
  storage?: StorageLike,
): LoadedEncounterState | null {
  const targetStorage = resolveStorage(storage);
  const bucket = getBucket(targetStorage);
  const preferMemory = bucket.storageWriteFailed && !storageWasExternallyModified(targetStorage, bucket);

  if (preferMemory) {
    if (bucket.deletedIds.has(enc.id)) return null;
    const cached = bucket.entries.get(enc.id);
    if (cached) {
      return validateSavedEncounterEntry(cached, enc, defs);
    }
  }

  const storageEntries = readRawStoreEntriesFromStorage(targetStorage);
  if (storageEntries !== null) {
    const rawEntry = storageEntries[enc.id];
    if (rawEntry === undefined) return null;
    return validateSavedEncounterEntry(rawEntry, enc, defs);
  }

  if (bucket.deletedIds.has(enc.id)) return null;
  const cached = bucket.entries.get(enc.id);
  if (!cached) return null;
  return validateSavedEncounterEntry(cached, enc, defs);
}

/** Removes the saved state for `encounterId` (e.g. on Restart / Play Again). */
export function clearEncounterState(encounterId: string, storage?: StorageLike): void {
  const targetStorage = resolveStorage(storage);
  const bucket = getBucket(targetStorage);
  bucket.entries.delete(encounterId);
  bucket.deletedIds.add(encounterId);

  if (!targetStorage) return;

  const existing = readRawStoreEntriesFromStorage(targetStorage);
  const next: Record<string, unknown> = existing ? { ...existing } : {};
  for (const deletedId of bucket.deletedIds) {
    delete next[deletedId];
  }
  for (const [id, cached] of bucket.entries) {
    next[id] = cached;
  }

  if (Object.keys(next).length === 0) {
    try {
      targetStorage.removeItem(SAVED_STATES_STORAGE_KEY);
      bucket.lastWrittenRaw = null;
      bucket.storageWriteFailed = false;
      bucket.deletedIds.clear();
    } catch {
      bucket.storageWriteFailed = true;
    }
    return;
  }

  if (!tryWriteStore(targetStorage, next, bucket)) {
    bucket.storageWriteFailed = true;
  }
}

/** Returns `true` if a saved entry currently exists for `encounterId`. */
export function hasSavedEncounterState(encounterId: string, storage?: StorageLike): boolean {
  const targetStorage = resolveStorage(storage);
  const bucket = getBucket(targetStorage);
  const preferMemory = bucket.storageWriteFailed && !storageWasExternallyModified(targetStorage, bucket);

  if (preferMemory) {
    if (bucket.deletedIds.has(encounterId)) return false;
    if (bucket.entries.has(encounterId)) return true;
  }

  const storageEntries = readRawStoreEntriesFromStorage(targetStorage);
  if (storageEntries !== null) {
    const entry = storageEntries[encounterId];
    return isRecord(entry) && entry.version === STORE_VERSION && isRecord(entry.state);
  }

  return !bucket.deletedIds.has(encounterId) && bucket.entries.has(encounterId);
}

/** Remembers the last visited encounter ID. */
export function saveLastEncounterId(encounterId: string, storage?: StorageLike): void {
  if (!isNonEmptyString(encounterId)) return;
  const targetStorage = resolveStorage(storage);
  const bucket = getBucket(targetStorage);
  bucket.lastEncounterId = encounterId;

  if (!targetStorage) {
    bucket.lastEncounterWriteFailed = true;
    return;
  }

  try {
    targetStorage.setItem(LAST_ENCOUNTER_STORAGE_KEY, encounterId);
    bucket.lastWrittenEncounterId = encounterId;
    bucket.lastEncounterWriteFailed = false;
  } catch {
    bucket.lastEncounterWriteFailed = true;
  }
}

/** Loads the last visited encounter ID, or `null` if none is saved. */
export function loadLastEncounterId(storage?: StorageLike): string | null {
  const targetStorage = resolveStorage(storage);
  const bucket = getBucket(targetStorage);

  if (!targetStorage) {
    return bucket.lastEncounterId;
  }

  let raw: string | null;
  try {
    raw = targetStorage.getItem(LAST_ENCOUNTER_STORAGE_KEY);
  } catch {
    return bucket.lastEncounterId;
  }

  if (bucket.lastEncounterWriteFailed && raw === bucket.lastWrittenEncounterId) {
    return bucket.lastEncounterId;
  }

  return isNonEmptyString(raw) ? raw : null;
}

/** Snapshot helper returning a clean deep copy of all currently cached encounter entries (for diagnostics/tests). */
export function getMemoryCachedEntry(encounterId: string, storage?: StorageLike): SavedEncounterEntry | null {
  const targetStorage = resolveStorage(storage);
  const bucket = getBucket(targetStorage);
  const entry = bucket.entries.get(encounterId);
  return entry ? cloneEntry(entry) : null;
}
