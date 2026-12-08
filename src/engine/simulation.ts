import {
  DIRECTIONS,
  DIR_DELTA,
  canEnterPort,
  cellKey,
  createCellStates,
  crossoverLaneForEntry,
  getAccumulatorConfig,
  getAdderConfig,
  getAlternatorOutputs,
  getBidirectionalExit,
  getCrossoverConfig,
  getManaSinkConfig,
  getPortalChannel,
  getReactiveProducerConfig,
  getResonatorWings,
  getSkimmerConfig,
  momentumStep,
  skimValue,
  getSplitterOutputs,
  getMultiplierConfig,
  getPieceCells,
  inBounds,
  isBidirectionalCell,
  isSinkKind,
  opposingSide,
  opposite,
  transformDir,
  slowFreezeDuration,
  splitValue,
  getFootprint,
  validateFootprint,
} from "./geometry";
import { getMirrorLag, isMirrorModeActive, syncMirroredEnemyBoard } from "./mirror";
import type {
  BoardState,
  CellRuntimeState,
  CombatOutcome,
  CombatSnapshot,
  CombatState,
  CrossoverLaneId,
  Direction,
  EncounterDefinition,
  FighterState,
  Orb,
  PieceCellDef,
  PieceDefinition,
  PieceDefs,
  PiecePlacementSpec,
  PlacedPiece,
  Ports,
  ScriptedChange,
  ScriptedEnemyAction,
  Side,
  TickDelta,
  TickEvent,
  TickResult,
  TrayItem,
} from "./types";

const SIDES: readonly Side[] = ["player", "enemy"];

// ---------------------------------------------------------------------------
// Board lookup
// ---------------------------------------------------------------------------

export interface BoardCellRef {
  x: number;
  y: number;
  piece: PlacedPiece;
  pieceIndex: number;
  cellIndex: number;
  def: PieceDefinition;
  cellDef: PieceCellDef;
  /** World-frame ports (pose — flip then rotation — applied). */
  ports: Ports;
  /** Live reference to `piece.cellStates[cellIndex]`. Treat as read-only outside the engine. */
  state: CellRuntimeState;
}

/**
 * Builds a `"x,y" → cell` lookup for a board. Iteration order is deterministic
 * (piece order, then cell order). Pieces whose definition is unknown are skipped.
 */
export function getBoardCellMap(board: BoardState, pieceDefs: PieceDefs): Map<string, BoardCellRef> {
  const map = new Map<string, BoardCellRef>();
  board.pieces.forEach((piece, pieceIndex) => {
    const def = pieceDefs[piece.defId];
    if (!def) return;
    for (const cell of getPieceCells(piece, def)) {
      map.set(cellKey(cell.x, cell.y), {
        x: cell.x,
        y: cell.y,
        piece,
        pieceIndex,
        cellIndex: cell.cellIndex,
        def,
        cellDef: cell.cellDef,
        ports: cell.ports,
        state: piece.cellStates[cell.cellIndex],
      });
    }
  });
  return map;
}

// ---------------------------------------------------------------------------
// Cloning & snapshots
// ---------------------------------------------------------------------------

export function cloneCellState(cell: CellRuntimeState): CellRuntimeState {
  return {
    ...cell,
    orb: cell.orb ? { ...cell.orb } : null,
    secondaryOrb: cell.secondaryOrb ? { ...cell.secondaryOrb } : null,
  };
}

export function clonePiece(piece: PlacedPiece): PlacedPiece {
  return { ...piece, cellStates: piece.cellStates.map(cloneCellState) };
}

export function cloneBoard(board: BoardState): BoardState {
  return {
    ...board,
    pieces: board.pieces.map(clonePiece),
    ...(board.blockedCells ? { blockedCells: board.blockedCells.map((c) => ({ ...c })) } : {}),
  };
}

export function cloneFighter(fighter: FighterState): FighterState {
  return { ...fighter, board: cloneBoard(fighter.board) };
}

export function takeSnapshot(state: CombatState | CombatSnapshot): CombatSnapshot {
  return {
    player: state.player,
    enemy: state.enemy,
    tray: state.tray,
    nextOrbId: state.nextOrbId,
    nextInstanceId: state.nextInstanceId,
    turnEdits: Object.fromEntries(Object.entries(state.turnEdits).map(([k, v]) => [k, { ...v }])),
  };
}

export function zeroDelta(): TickDelta {
  return {
    playerHpDelta: 0,
    enemyHpDelta: 0,
    playerShieldGained: 0,
    enemyShieldGained: 0,
    playerDamageBlocked: 0,
    enemyDamageBlocked: 0,
    playerRawDamageDealt: 0,
    enemyRawDamageDealt: 0,
    playerManaGained: 0,
    enemyManaGained: 0,
  };
}

/** Strips `momentumStreak` completely (used for re-oriented loaded tiles and unsettled leapfrogs). */
function plainOrb(orb: Orb): Orb {
  return orb.echoedFromPieceId
    ? { id: orb.id, value: orb.value, echoedFromPieceId: orb.echoedFromPieceId }
    : { id: orb.id, value: orb.value };
}

/**
 * Decaying momentum: every non-momentum tile ticks an orb's momentum streak down by 1
 * (`m → max(0, m − 1)`). Zero arbitrary exceptions — fast orbs coast further than slow ones.
 * Preserves any active `echoedFromPieceId` tag.
 */
function coastOrb(orb: Orb, value = orb.value): Orb {
  const nextStreak = (orb.momentumStreak ?? 0) - 1;
  return {
    id: orb.id,
    value,
    ...(nextStreak > 0 ? { momentumStreak: nextStreak } : {}),
    ...(orb.echoedFromPieceId ? { echoedFromPieceId: orb.echoedFromPieceId } : {}),
  };
}

/** Preserves an active single-pass wrapper echo tag across a single-tile transform. */
function carryEcho(src: Orb, out: Orb): Orb {
  return src.echoedFromPieceId ? { ...out, echoedFromPieceId: src.echoedFromPieceId } : out;
}

/** Strips an active wrapper echo tag once the orb finishes its second pass through `wrapper_out`. */
function stripEcho(orb: Orb): Orb {
  if (!orb.echoedFromPieceId) return orb;
  const { echoedFromPieceId: _dropped, ...rest } = orb;
  return rest;
}

/** How a frozen cell catches an orb untouched: momentum tiles hold the streak; all other tiles decay it by 1. */
function settleOrb(kind: PieceCellDef["kind"], orb: Orb): Orb {
  return kind === "momentum" ? orb : coastOrb(orb);
}

/** Strips per-cell bidirectional entry direction when an orb leaves its cell or lands on a directional cell. */
function stripEntryDir(orb: Orb): Orb {
  if (!orb.enteredFrom) return orb;
  const { enteredFrom: _dropped, ...rest } = orb;
  return rest;
}

/** Records the world-frame entry port when an orb lands on a bidirectional 2-port tile. */
function withEntryDir(orb: Orb, cellDef: PieceCellDef, entrySide: Direction): Orb {
  return isBidirectionalCell(cellDef) ? { ...orb, enteredFrom: entrySide } : stripEntryDir(orb);
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

/**
 * Builds a placed piece from a placement spec, validating its footprint against `board`.
 * Returns `null` (with a reason) when the placement is invalid.
 */
export function instantiatePlacement(
  board: BoardState,
  pieceDefs: PieceDefs,
  spec: PiecePlacementSpec,
  nextOrbId: number,
): { ok: true; piece: PlacedPiece; nextOrbId: number } | { ok: false; reason: string } {
  const def = pieceDefs[spec.defId];
  if (!def) return { ok: false, reason: `Unknown piece definition "${spec.defId}"` };
  if (board.pieces.some((p) => p.instanceId === spec.instanceId)) {
    return { ok: false, reason: `Duplicate instance id "${spec.instanceId}"` };
  }
  const fit = validateFootprint(board, pieceDefs, getFootprint(def, spec.x, spec.y, spec.rotation, Boolean(spec.flipped)));
  if (!fit.ok) return fit;
  const cellStates = createCellStates(def);
  let orbId = nextOrbId;
  for (const init of spec.initialOrbs ?? []) {
    const cell = cellStates[init.cellIndex];
    if (!cell) return { ok: false, reason: `Invalid initial orb cell index ${init.cellIndex}` };
    cell.orb = { id: orbId++, value: init.value };
  }
  const piece: PlacedPiece = {
    instanceId: spec.instanceId,
    defId: spec.defId,
    x: spec.x,
    y: spec.y,
    rotation: spec.rotation,
    ...(spec.flipped ? { flipped: true } : {}),
    cellStates,
  };
  if (spec.locked) piece.locked = true;
  return { ok: true, piece, nextOrbId: orbId };
}

/** Creates the initial combat state for an encounter. Throws if the encounter's layout is invalid. */
export function createCombatState(encounter: EncounterDefinition, pieceDefs: PieceDefs): CombatState {
  let nextOrbId = 1;
  const buildBoard = (
    specs: PiecePlacementSpec[],
    label: string,
    blocked: ReadonlyArray<{ x: number; y: number }> | undefined,
  ): BoardState => {
    const board: BoardState = { width: encounter.boardWidth, height: encounter.boardHeight, pieces: [] };
    if (blocked && blocked.length > 0) {
      for (const c of blocked) {
        if (!inBounds(board, c.x, c.y)) {
          throw new Error(`Encounter "${encounter.id}" ${label} blocked cell (${c.x}, ${c.y}) is out of bounds`);
        }
      }
      board.blockedCells = blocked.map((c) => ({ x: c.x, y: c.y }));
    }
    for (const spec of specs) {
      const res = instantiatePlacement(board, pieceDefs, spec, nextOrbId);
      if (!res.ok) throw new Error(`Encounter "${encounter.id}" ${label} piece "${spec.instanceId}": ${res.reason}`);
      board.pieces.push(res.piece);
      nextOrbId = res.nextOrbId;
    }
    return board;
  };
  const playerBoard = buildBoard(encounter.playerStarterPieces, "player", encounter.playerBlockedCells);
  const enemyBoard = buildBoard(encounter.enemyInitialPieces, "enemy", encounter.enemyBlockedCells);
  let nextInstanceId = 1;
  const tray: TrayItem[] = encounter.playerTrayDefIds.map((defId) => {
    if (!pieceDefs[defId]) throw new Error(`Encounter "${encounter.id}" tray: unknown piece "${defId}"`);
    return { trayId: `tray-${nextInstanceId++}`, defId };
  });
  const player: FighterState = {
    hp: encounter.playerMaxHp,
    maxHp: encounter.playerMaxHp,
    shield: 0,
    mana: encounter.playerMaxMana,
    maxMana: encounter.playerMaxMana,
    bonusManaNextTurn: 0,
    board: playerBoard,
  };
  const enemy: FighterState = {
    hp: encounter.enemyMaxHp,
    maxHp: encounter.enemyMaxHp,
    shield: 0,
    mana: 0,
    maxMana: 0,
    bonusManaNextTurn: 0,
    board: enemyBoard,
  };
  if (encounter.infiniteHp) {
    player.infiniteHp = true;
    enemy.infiniteHp = true;
  }
  const base = { player, enemy, tray, nextOrbId, nextInstanceId, turnEdits: {} };
  const state: CombatState = {
    encounterId: encounter.id,
    turn: 1,
    outcome: "ongoing",
    ...base,
    lastTickEvents: [],
    lastAnnouncement: null,
    actionHistory: [],
    turnStartSnapshot: takeSnapshot(base),
  };
  // Scripted events for turn 1 (if any) fire before the first action phase.
  let initialState = applyScriptsForTurn(state, pieceDefs, encounter, 1, []).state;
  if (encounter.mirrorPlayerFromTurn !== undefined && encounter.mirrorPlayerFromTurn <= 1) {
    initialState = syncMirroredEnemyBoard(initialState, pieceDefs, encounter, { copyPlayerOrbsOnFresh: true });
    initialState.turnStartSnapshot = takeSnapshot(initialState);
  }
  return initialState;
}

// ---------------------------------------------------------------------------
// Scripted enemy events
// ---------------------------------------------------------------------------

function applyScriptedAction(
  board: BoardState,
  pieceDefs: PieceDefs,
  action: ScriptedEnemyAction,
  nextOrbId: number,
): { board: BoardState; nextOrbId: number; change: ScriptedChange | null } {
  const noop = { board, nextOrbId, change: null };
  switch (action.type) {
    case "rotate_piece": {
      const idx = board.pieces.findIndex((p) => p.instanceId === action.instanceId);
      if (idx < 0) return noop;
      const piece = board.pieces[idx];
      const def = pieceDefs[piece.defId];
      if (!def) return noop;
      const fromFlipped = Boolean(piece.flipped);
      const toFlipped = action.flipped ?? fromFlipped;
      const fit = validateFootprint(
        board,
        pieceDefs,
        getFootprint(def, piece.x, piece.y, action.rotation, toFlipped),
        piece.instanceId,
      );
      if (!fit.ok) return noop;
      const pieces = board.pieces.slice();
      const { flipped: _wasFlipped, ...rest } = piece;
      pieces[idx] = { ...rest, rotation: action.rotation, ...(toFlipped ? { flipped: true } : {}) };
      return {
        board: { ...board, pieces },
        nextOrbId,
        change: {
          kind: "rotate",
          instanceId: piece.instanceId,
          defId: piece.defId,
          x: piece.x,
          y: piece.y,
          fromRotation: piece.rotation,
          toRotation: action.rotation,
          ...(fromFlipped ? { fromFlipped: true } : {}),
          ...(toFlipped ? { toFlipped: true } : {}),
        },
      };
    }
    case "place_piece": {
      const res = instantiatePlacement(board, pieceDefs, action.piece, nextOrbId);
      if (!res.ok) return noop;
      const { instanceId, defId, x, y, rotation, flipped } = res.piece;
      return {
        board: { ...board, pieces: [...board.pieces, res.piece] },
        nextOrbId: res.nextOrbId,
        change: { kind: "place", instanceId, defId, x, y, rotation, ...(flipped ? { flipped: true } : {}) },
      };
    }
    case "remove_piece": {
      const piece = board.pieces.find((p) => p.instanceId === action.instanceId);
      if (!piece) return noop;
      return {
        board: { ...board, pieces: board.pieces.filter((p) => p.instanceId !== action.instanceId) },
        nextOrbId,
        change: {
          kind: "remove",
          instanceId: piece.instanceId,
          defId: piece.defId,
          x: piece.x,
          y: piece.y,
          rotation: piece.rotation,
          ...(piece.flipped ? { flipped: true } : {}),
        },
      };
    }
  }
}

function applyScriptsForTurn(
  state: CombatState,
  pieceDefs: PieceDefs,
  encounter: EncounterDefinition | undefined,
  turn: number,
  events: TickEvent[],
): { state: CombatState; fired: boolean } {
  const scripted = encounter?.scriptedEvents.filter((e) => e.turn === turn) ?? [];
  if (scripted.length === 0) return { state, fired: false };
  let board = state.enemy.board;
  let nextOrbId = state.nextOrbId;
  let lastAnnouncement = state.lastAnnouncement;
  // One `script_event` per distinct announcement, carrying every change applied under it.
  const announced = new Map<string, Extract<TickEvent, { type: "script_event" }>>();
  let anyApplied = false;
  for (const ev of scripted) {
    const res = applyScriptedAction(board, pieceDefs, ev.action, nextOrbId);
    // A no-op (invalid rotation/placement, missing piece) stays silent.
    if (!res.change) continue;
    anyApplied = true;
    board = res.board;
    nextOrbId = res.nextOrbId;
    let scriptEvent = announced.get(ev.announcement);
    if (!scriptEvent) {
      scriptEvent = { type: "script_event", turn, announcement: ev.announcement, actions: [] };
      announced.set(ev.announcement, scriptEvent);
      events.push(scriptEvent);
    }
    scriptEvent.actions.push(res.change);
    lastAnnouncement = ev.announcement;
  }
  if (!anyApplied) return { state, fired: false };
  const enemy = { ...state.enemy, board };
  const next: CombatState = { ...state, enemy, nextOrbId, lastAnnouncement };
  next.turnStartSnapshot = takeSnapshot(next);
  return { state: next, fired: true };
}

// ---------------------------------------------------------------------------
// Tick
// ---------------------------------------------------------------------------

interface Arrival {
  orb: Orb;
  fromX: number;
  fromY: number;
  dir: Direction;
  /** Crossover lane the orb joins (only set when the destination is a crossover). */
  lane?: CrossoverLaneId;
}

interface Exit {
  orb: Orb;
  /** World-frame direction the orb leaves through. */
  dir: Direction;
}

/**
 * Step-1 departures of one cell: removes the resting orb(s) from `st` and returns where each
 * departing orb goes. Emits routing events (alternator flips, splits) into `events`.
 */
function collectExits(
  ref: BoardCellRef,
  side: Side,
  events: TickEvent[],
  allocOrbId: () => number,
  syncReady: ReadonlySet<PlacedPiece>,
): Exit[] {
  const st = ref.state;
  const cellDef = ref.cellDef;
  const rot = ref.piece.rotation;
  const flipped = Boolean(ref.piece.flipped);
  /** Local → world direction for this piece's pose. */
  const toWorld = (dir: Direction) => transformDir(dir, rot, flipped);
  if (cellDef.kind === "crossover") {
    const cfg = getCrossoverConfig(cellDef);
    const exits: Exit[] = [];
    if (st.orb !== null) {
      exits.push({ orb: st.orb, dir: toWorld(cfg.laneA.out) });
      st.orb = null;
    }
    if (st.secondaryOrb !== null) {
      exits.push({ orb: st.secondaryOrb, dir: toWorld(cfg.laneB.out) });
      st.secondaryOrb = null;
    }
    return exits;
  }
  if (st.orb === null) return [];
  // A sync gate holds its orb until every sync gate of its piece is loaded (and unfrozen).
  if (cellDef.kind === "sync_gate" && !syncReady.has(ref.piece)) return [];
  // Bidirectional 2-port tiles (conduit, adder, momentum) exit through the opposite open port from entry.
  if (isBidirectionalCell(cellDef)) {
    const exitDir = getBidirectionalExit(cellDef, ref.ports, st.orb.enteredFrom);
    if (!exitDir) return [];
    const orb = stripEntryDir(st.orb);
    st.orb = null;
    return [{ orb, dir: exitDir }];
  }
  const outputs = DIRECTIONS.filter((d) => ref.ports[d] === "output");
  if (outputs.length === 0) return []; // nowhere to go: rests
  const orb = st.orb;
  st.orb = null;
  switch (cellDef.kind) {
    case "alternator":
    case "rotary_producer": {
      const pair = getAlternatorOutputs(cellDef);
      const fromIndex = st.altIndex;
      const toIndex: 0 | 1 = fromIndex === 0 ? 1 : 0;
      const firedDir = toWorld(pair[fromIndex]);
      const nextDir = toWorld(pair[toIndex]);
      st.altIndex = toIndex;
      events.push({ type: "alt_flip", side, x: ref.x, y: ref.y, orbId: orb.id, firedDir, nextDir, fromIndex, toIndex });
      return [{ orb, dir: firedDir }];
    }
    case "splitter": {
      const [primary, secondary] = getSplitterOutputs(cellDef);
      const primaryDir = toWorld(primary);
      const [high, low] = splitValue(orb.value);
      if (low <= 0) return [{ orb, dir: primaryDir }];
      const secondaryDir = toWorld(secondary);
      const keepStreak = orb.momentumStreak ? { momentumStreak: orb.momentumStreak } : {};
      const lowOrb: Orb = { id: allocOrbId(), value: low, ...keepStreak };
      events.push({
        type: "split",
        side,
        x: ref.x,
        y: ref.y,
        orbId: orb.id,
        secondaryOrbId: lowOrb.id,
        inputValue: orb.value,
        primaryValue: high,
        secondaryValue: low,
        primaryDir,
        secondaryDir,
      });
      return [
        { orb: carryEcho(orb, { id: orb.id, value: high, ...keepStreak }), dir: primaryDir },
        { orb: lowOrb, dir: secondaryDir },
      ];
    }
    case "skimmer": {
      const cfg = getSkimmerConfig(cellDef);
      const mainDir = toWorld(cfg.primaryDir);
      const [mainValue, skimmed] = skimValue(orb.value, cfg.skimAmount);
      if (skimmed <= 0) return [{ orb, dir: mainDir }];
      const skimDir = toWorld(cfg.skimDir);
      const skimOrb: Orb = { id: allocOrbId(), value: skimmed };
      events.push({
        type: "skim",
        side,
        x: ref.x,
        y: ref.y,
        orbId: orb.id,
        skimOrbId: skimOrb.id,
        inputValue: orb.value,
        mainValue,
        skimValue: skimmed,
        mainDir,
        skimDir,
      });
      return [
        {
          orb: carryEcho(orb, {
            id: orb.id,
            value: mainValue,
            ...(orb.momentumStreak ? { momentumStreak: orb.momentumStreak } : {}),
          }),
          dir: mainDir,
        },
        { orb: skimOrb, dir: skimDir },
      ];
    }
    default:
      // Extra outputs on a generic cell split the orb into copies with fresh ids.
      return outputs.map((dir, i) => ({ orb: i === 0 ? orb : { id: allocOrbId(), value: orb.value }, dir }));
  }
}

/**
 * PvE tie-win: player Damage Sinks resolve before rival Damage Sinks, so when both boards
 * reach `0` HP on the same tick the player wins.
 */
function resolveOutcome(player: FighterState, enemy: FighterState): CombatOutcome {
  if (!enemy.infiniteHp && enemy.hp <= 0) return "victory";
  if (!player.infiniteHp && player.hp <= 0) return "defeat";
  return "ongoing";
}

export interface StepTickOptions {
  /**
   * Victory-lap / watch mode: keeps simulating a finished combat (orbs move, split, transform,
   * charge, produce; sinks fire and emit events) while preserving both fighters' HP and the
   * existing `outcome`. Scripted rival events are skipped.
   */
  freeRun?: boolean;
}

/**
 * Advances the combat by one tick. Pure: never mutates `state`.
 *
 * `encounter` is optional; when provided, its scripted enemy events for the new turn fire
 * at the end of the tick. Without it, scripted events are skipped.
 *
 * A finished combat (`outcome !== "ongoing"`) is frozen unless `options.freeRun` is set.
 */
export function stepTick(
  state: CombatState,
  pieceDefs: PieceDefs,
  encounter?: EncounterDefinition,
  options?: StepTickOptions,
): TickResult {
  const freeRun = options?.freeRun === true;
  if (!freeRun && state.outcome !== "ongoing") {
    return { nextState: state, events: [], delta: zeroDelta() };
  }

  // Sync any pending player edits onto the rival board when instant live-mirror mode (lag === 0) is active.
  const syncedState =
    !freeRun && getMirrorLag(encounter) === 0 && isMirrorModeActive(state, encounter)
      ? syncMirroredEnemyBoard(state, pieceDefs, encounter)
      : state;

  const fighters: Record<Side, FighterState> = {
    player: cloneFighter(syncedState.player),
    enemy: cloneFighter(syncedState.enemy),
  };
  const maps: Record<Side, Map<string, BoardCellRef>> = {
    player: getBoardCellMap(fighters.player.board, pieceDefs),
    enemy: getBoardCellMap(fighters.enemy.board, pieceDefs),
  };
  const events: TickEvent[] = [];
  const delta = zeroDelta();
  let nextOrbId = syncedState.nextOrbId;
  const newlyFrozen = new Set<string>();
  const tag = (side: Side, key: string) => `${side}|${key}`;

  // 0. Re-orienting a loaded piece breaks any momentum streak on orbs resting on it (value is kept).
  //    Also identify player Momentum pieces that were moved, re-oriented, or re-seated after a
  //    turn-start Momentum removal this turn: entering an unsettled Momentum tile acts as a plain
  //    conduit (+0, resets streak) for this tick so leapfrog / ping-pong micro cannot farm streaks.
  const unsettledMomentumIds = new Set<string>();
  const turnStartBoard = state.turnStartSnapshot?.player.board;
  let removedTurnStartMomentum = false;
  if (turnStartBoard) {
    const survivingIds = new Set(fighters.player.board.pieces.map((p) => p.instanceId));
    for (const startPiece of turnStartBoard.pieces) {
      if (survivingIds.has(startPiece.instanceId)) continue;
      const def = pieceDefs[startPiece.defId];
      if (def?.cells.some((c) => c.kind === "momentum")) {
        removedTurnStartMomentum = true;
        break;
      }
    }
  }
  for (const piece of fighters.player.board.pieces) {
    const edit = state.turnEdits[piece.instanceId];
    if (!edit) continue;
    if (edit.kind === "rotated") {
      for (const cell of piece.cellStates) {
        if (cell.orb?.momentumStreak) {
          const { momentumStreak: _dropped, ...rest } = cell.orb;
          cell.orb = rest;
        }
        if (cell.secondaryOrb?.momentumStreak) cell.secondaryOrb = plainOrb(cell.secondaryOrb);
      }
      unsettledMomentumIds.add(piece.instanceId);
    } else if (edit.kind === "moved" || (edit.kind === "placed" && removedTurnStartMomentum)) {
      unsettledMomentumIds.add(piece.instanceId);
    }
  }

  // 1. Shield decay.
  for (const side of SIDES) {
    const f = fighters[side];
    if (f.shield > 0) {
      events.push({ type: "shield_decay", side, amount: f.shield });
      f.shield = 0;
    }
  }

  // 2. Orb step — both boards move simultaneously.
  const arrivals: Record<Side, Map<string, Arrival[]>> = { player: new Map(), enemy: new Map() };
  for (const side of SIDES) {
    const map = maps[side];
    const board = fighters[side].board;
    const allocOrbId = () => nextOrbId++;
    // Sync gates: decided before any departure so every gate of a piece sees the same snapshot.
    const syncReady = new Set<PlacedPiece>();
    for (const piece of board.pieces) {
      const def = pieceDefs[piece.defId];
      if (!def) continue;
      const gates = def.cells.flatMap((c, i) => (c.kind === "sync_gate" ? [i] : []));
      if (gates.length === 0) continue;
      if (!gates.every((i) => piece.cellStates[i].orb !== null && piece.cellStates[i].frozenTurns === 0)) continue;
      syncReady.add(piece);
      const footprint = getPieceCells(piece, def);
      events.push({
        type: "sync_release",
        side,
        instanceId: piece.instanceId,
        cells: gates.map((i) => ({ x: footprint[i].x, y: footprint[i].y, value: piece.cellStates[i].orb!.value })),
      });
    }
    for (const ref of map.values()) {
      const st = ref.state;
      if (st.frozenTurns > 0) continue;
      if (
        st.orb !== null &&
        isSinkKind(ref.cellDef.kind) &&
        (ref.cellDef.kind !== "siphon_sink" || st.heldSinkTrigger)
      ) {
        // Leave thawed held sink triggers in `st.orb` through Step 3 so a fresh arrival on
        // the thaw tick clashes rather than double-firing one sink in a single tick.
        continue;
      }
      for (const { orb: moving, dir } of collectExits(ref, side, events, allocOrbId, syncReady)) {
        const nx = ref.x + DIR_DELTA[dir].dx;
        const ny = ref.y + DIR_DELTA[dir].dy;
        const spill = (reason: "bounds" | "empty" | "port_mismatch") =>
          events.push({
            type: "orb_spill",
            side,
            orbId: moving.id,
            value: moving.value,
            fromX: ref.x,
            fromY: ref.y,
            dir,
            reason,
          });
        if (!inBounds(board, nx, ny)) {
          spill("bounds");
          continue;
        }
        const key = cellKey(nx, ny);
        const dest = map.get(key);
        if (!dest) {
          spill("empty");
          continue;
        }
        const entrySide = opposite(dir);
        if (!canEnterPort(dest.cellDef, dest.ports, entrySide)) {
          spill("port_mismatch");
          continue;
        }
        let lane: CrossoverLaneId | undefined;
        if (dest.cellDef.kind === "crossover") {
          lane = crossoverLaneForEntry(dest.cellDef, dest.piece.rotation, entrySide, Boolean(dest.piece.flipped)) ?? undefined;
          if (!lane) {
            spill("port_mismatch");
            continue;
          }
        }
        const list = arrivals[side].get(key);
        const arrival: Arrival = { orb: moving, fromX: ref.x, fromY: ref.y, dir, ...(lane ? { lane } : {}) };
        if (list) list.push(arrival);
        else arrivals[side].set(key, [arrival]);
        events.push({
          type: "orb_move",
          side,
          orbId: moving.id,
          value: moving.value,
          fromX: ref.x,
          fromY: ref.y,
          toX: nx,
          toY: ny,
          dir,
        });
      }
    }
  }

  // 3. Collision resolution.
  for (const side of SIDES) {
    for (const [key, list] of [...arrivals[side]]) {
      const ref = maps[side].get(key) as BoardCellRef;
      const st = ref.state;
      // Accumulators never clash: every arrival (frozen or not) is summed into storage in step 5.
      if (ref.cellDef.kind === "accumulator") continue;
      // A live, empty combiner merges simultaneous arrivals in step 5 instead of clashing.
      if (ref.cellDef.kind === "combiner" && st.frozenTurns === 0 && st.orb === null) continue;
      if (ref.cellDef.kind === "crossover") {
        // Each lane is an independent conduit: lane A ↔ `orb`, lane B ↔ `secondaryOrb`.
        // Orbs on different lanes cross cleanly; only a lane's own traffic can clash.
        for (const lane of ["A", "B"] as const) {
          const laneList = list.filter((a) => a.lane === lane);
          if (laneList.length === 0) continue;
          const slot = lane === "A" ? "orb" : "secondaryOrb";
          const resting = st[slot];
          if (laneList.length + (resting !== null ? 1 : 0) >= 2) {
            const cancelledValues = [...(resting ? [resting.value] : []), ...laneList.map((a) => a.orb.value)];
            st[slot] = null;
            events.push({ type: "orb_clash", side, x: ref.x, y: ref.y, cancelledValues, lane });
            continue;
          }
          st[slot] = coastOrb(laneList[0].orb);
        }
        arrivals[side].delete(key);
        continue;
      }
      const total = list.length + (st.orb !== null ? 1 : 0);
      if (total >= 2) {
        const cancelledValues = [...(st.orb ? [st.orb.value] : []), ...list.map((a) => a.orb.value)];
        st.orb = null;
        delete st.heldSinkTrigger;
        arrivals[side].delete(key);
        events.push({ type: "orb_clash", side, x: ref.x, y: ref.y, cancelledValues });
        continue;
      }
      if (st.frozenTurns > 0) {
        // A frozen cell (conduit, transformer, or sink) catches the orb and holds it untouched.
        st.orb = withEntryDir(settleOrb(ref.cellDef.kind, list[0].orb), ref.cellDef, opposite(list[0].dir));
        if (ref.cellDef.kind === "siphon_sink") st.heldSinkTrigger = true;
        arrivals[side].delete(key);
      }
    }
  }

  const arrivalsOfKind = (side: Side, kind: PieceCellDef["kind"]) =>
    [...arrivals[side]]
      .map(([key, list]) => ({ key, list, ref: maps[side].get(key) as BoardCellRef }))
      .filter((a) => a.ref.cellDef.kind === kind);

  const sinkTriggersOfKind = (side: Side, kind: PieceCellDef["kind"]): Array<{ ref: BoardCellRef; orb: Orb }> => {
    const triggers: Array<{ ref: BoardCellRef; orb: Orb }> = [];
    for (const ref of maps[side].values()) {
      if (ref.cellDef.kind !== kind) continue;
      const st = ref.state;
      if (st.frozenTurns > 0 || st.orb === null) continue;
      if (kind === "siphon_sink" && !st.heldSinkTrigger) continue;
      const held = st.orb;
      st.orb = null;
      delete st.heldSinkTrigger;
      triggers.push({ ref, orb: held });
    }
    for (const { ref, list } of arrivalsOfKind(side, kind)) {
      triggers.push({ ref, orb: list[0].orb });
    }
    return triggers;
  };

  // 4a. Shield sinks (both sides).
  for (const side of SIDES) {
    for (const { ref, orb } of sinkTriggersOfKind(side, "shield_sink")) {
      const value = orb.value;
      const f = fighters[side];
      f.shield += value;
      delta[side === "player" ? "playerShieldGained" : "enemyShieldGained"] += value;
      events.push({ type: "shield", side, x: ref.x, y: ref.y, value, totalShield: f.shield });
    }
  }

  // 4b. Damage sinks — player hits resolve strictly before rival hits (PvE tie-win).
  for (const side of ["player", "enemy"] as const satisfies readonly Side[]) {
    const targetSide = opposingSide(side);
    for (const { ref, orb } of sinkTriggersOfKind(side, "damage_sink")) {
      const raw = orb.value;
      const target = fighters[targetSide];
      const blocked = Math.min(target.shield, raw);
      target.shield -= blocked;
      const unblocked = raw - blocked;
      // Infinite-HP fighters (sandbox) and post-game Watch Mode (`freeRun`) still report the full
      // unblocked hit so Retaliation Cores, impact beams, `-N` echoes and audio keep exact numbers
      // even when a defeated fighter sits at 0 HP — while displayed HP stays frozen.
      let hpLoss: number;
      if (target.infiniteHp || freeRun) {
        hpLoss = unblocked;
      } else {
        hpLoss = Math.min(target.hp, unblocked);
        target.hp -= hpLoss;
      }
      if (targetSide === "player") {
        delta.playerHpDelta -= hpLoss;
        delta.playerDamageBlocked += blocked;
        delta.enemyRawDamageDealt += raw;
      } else {
        delta.enemyHpDelta -= hpLoss;
        delta.enemyDamageBlocked += blocked;
        delta.playerRawDamageDealt += raw;
      }
      events.push({ type: "damage", sourceSide: side, targetSide, x: ref.x, y: ref.y, raw, blocked, hpLoss });
    }
  }

  // 4c. Slow sinks (both sides) — piercing Cryo beam fired along the shared column into the
  // opposing board, from its front edge (the edge facing the center gap) to its back edge. Every
  // occupied tile on the way freezes; an Armor (`spacer`) tile freezes too but stops the beam,
  // shielding every tile behind it. A Reflector (`reflector`) never freezes — it bounces the
  // remaining beam back along the same column once (stopping on Armor or a second Reflector).
  const frontToBackY = (board: BoardState, boardSide: Side, step: number): number =>
    boardSide === "player" ? step : board.height - 1 - step;
  const pendingFreezes: Array<{ side: Side; key: string; ref: BoardCellRef; duration: number }> = [];

  for (const side of SIDES) {
    const targetSide = opposingSide(side);
    const targetBoard = fighters[targetSide].board;
    const targetMap = maps[targetSide];
    const ownBoard = fighters[side].board;
    const ownMap = maps[side];
    for (const { ref, orb } of sinkTriggersOfKind(side, "slow_sink")) {
      const orbValue = orb.value;
      const column = ref.x;
      const duration = slowFreezeDuration(ref.cellDef, orbValue);
      const hits: BoardCellRef[] = [];
      let stoppedByArmor = false;
      let reflector: BoardCellRef | null = null;
      if (column >= 0 && column < targetBoard.width) {
        for (let i = 0; i < targetBoard.height; i++) {
          const y = frontToBackY(targetBoard, targetSide, i);
          const candidate = targetMap.get(cellKey(column, y));
          if (!candidate) continue;
          if (candidate.cellDef.kind === "reflector") {
            reflector = candidate;
            break;
          }
          hits.push(candidate);
          if (candidate.cellDef.kind === "spacer") {
            stoppedByArmor = true;
            break;
          }
        }
      }
      if (hits.length === 0 && !reflector) {
        events.push({ type: "slow_miss", sourceSide: side, targetSide, fromX: ref.x, fromY: ref.y, column });
        continue;
      }
      const inboundStopped = stoppedByArmor || reflector !== null;
      for (const hit of hits) {
        pendingFreezes.push({ side: targetSide, key: cellKey(hit.x, hit.y), ref: hit, duration });
        const stoppedHere = stoppedByArmor && hit === hits[hits.length - 1];
        events.push({
          type: "slow_hit",
          sourceSide: side,
          targetSide,
          fromX: ref.x,
          fromY: ref.y,
          targetX: hit.x,
          targetY: hit.y,
          duration,
          orbValue,
          ...(stoppedHere ? { stoppedByArmor: true } : {}),
          ...(inboundStopped ? {} : { piercedThrough: true }),
        });
      }
      if (reflector) {
        events.push({
          type: "beam_reflect",
          beamKind: "cryo",
          sourceSide: side,
          reflectorSide: targetSide,
          fromX: ref.x,
          fromY: ref.y,
          reflectorX: reflector.x,
          reflectorY: reflector.y,
          column,
        });
        const bounceHits: BoardCellRef[] = [];
        let bounceStoppedByArmor = false;
        let bounceStoppedByReflector = false;
        if (column >= 0 && column < ownBoard.width) {
          for (let i = 0; i < ownBoard.height; i++) {
            const y = frontToBackY(ownBoard, side, i);
            const candidate = ownMap.get(cellKey(column, y));
            if (!candidate) continue;
            if (candidate.cellDef.kind === "reflector") {
              bounceStoppedByReflector = true;
              break;
            }
            bounceHits.push(candidate);
            if (candidate.cellDef.kind === "spacer") {
              bounceStoppedByArmor = true;
              break;
            }
          }
        }
        if (bounceHits.length === 0) {
          events.push({
            type: "slow_miss",
            sourceSide: targetSide,
            targetSide: side,
            fromX: reflector.x,
            fromY: reflector.y,
            column,
            reflected: true,
            reflectorX: reflector.x,
            reflectorY: reflector.y,
          });
        } else {
          const bounceStopped = bounceStoppedByArmor || bounceStoppedByReflector;
          for (const hit of bounceHits) {
            pendingFreezes.push({ side, key: cellKey(hit.x, hit.y), ref: hit, duration });
            const stoppedHere = bounceStoppedByArmor && hit === bounceHits[bounceHits.length - 1];
            events.push({
              type: "slow_hit",
              sourceSide: targetSide,
              targetSide: side,
              fromX: reflector.x,
              fromY: reflector.y,
              targetX: hit.x,
              targetY: hit.y,
              duration,
              orbValue,
              ...(stoppedHere ? { stoppedByArmor: true } : {}),
              ...(bounceStopped ? {} : { piercedThrough: true }),
              reflected: true,
              reflectorX: reflector.x,
              reflectorY: reflector.y,
            });
          }
        }
      }
    }
  }

  // 4d. Dynamos (mana sinks): bank bonus mana for the owner's next action phase.
  for (const side of SIDES) {
    for (const { ref, orb } of sinkTriggersOfKind(side, "mana_sink")) {
      const orbValue = orb.value;
      if (orbValue < 1) continue;
      const amount = getManaSinkConfig(ref.cellDef).manaGain;
      fighters[side].bonusManaNextTurn = (fighters[side].bonusManaNextTurn ?? 0) + amount;
      delta[side === "player" ? "playerManaGained" : "enemyManaGained"] += amount;
      events.push({ type: "mana_gain", side, x: ref.x, y: ref.y, amount, orbValue });
    }
  }

  // 4e. Queue Siphon triggers (consumed now; settled in Step 6b against the post-step-6 board).
  const pendingSiphons: Array<{ side: Side; ref: BoardCellRef; triggerValue: number }> = [];
  for (const side of SIDES) {
    for (const { ref, orb } of sinkTriggersOfKind(side, "siphon_sink")) {
      pendingSiphons.push({ side, ref, triggerValue: orb.value });
    }
  }

  // 5. Conduits, routers, transformers (multipliers, adders, momentum rails, combiners), portals
  // & accumulators.
  for (const side of SIDES) {
    // Wormholes: every portal_in warps into the first portal_out (piece order) of its channel.
    const portalExits = new Map<number, BoardCellRef>();
    for (const ref of maps[side].values()) {
      if (ref.cellDef.kind !== "portal_out") continue;
      const channel = getPortalChannel(ref.cellDef);
      if (!portalExits.has(channel)) portalExits.set(channel, ref);
    }
    const warps = new Map<string, Array<{ orb: Orb; from: BoardCellRef }>>();
    const wrapperInByPiece = new Map<string, BoardCellRef>();
    const wrapperSocketKeyByPiece = new Map<string, string>();
    for (const ref of maps[side].values()) {
      if (ref.cellDef.kind === "wrapper_in") {
        wrapperInByPiece.set(ref.piece.instanceId, ref);
      }
    }
    for (const ref of maps[side].values()) {
      if (ref.cellDef.kind === "wrapper_out") {
        const entry = wrapperInByPiece.get(ref.piece.instanceId);
        if (entry) {
          wrapperSocketKeyByPiece.set(
            ref.piece.instanceId,
            cellKey(Math.round((entry.x + ref.x) / 2), Math.round((entry.y + ref.y) / 2)),
          );
        }
      }
    }
    /** Keeps `echoedFromPieceId` ONLY while the orb sits inside its wrapper's entry or middle socket cell. */
    const scopeEchoToCell = (orb: Orb, targetKey: string): Orb => {
      if (!orb.echoedFromPieceId) return orb;
      const entry = wrapperInByPiece.get(orb.echoedFromPieceId);
      const socketKey = wrapperSocketKeyByPiece.get(orb.echoedFromPieceId);
      if ((entry && cellKey(entry.x, entry.y) === targetKey) || socketKey === targetKey) {
        return orb;
      }
      return stripEcho(orb);
    };
    const wrapperEchoes = new Map<string, Array<{ orb: Orb; from: BoardCellRef }>>();
    const harmonicArrivals = new Map<string, BoardCellRef[]>();
    // Snapshot each Shuttle 2× piece's active lane (`altIndex` on cell 0) before Step 5 so simultaneous
    // arrivals on both lanes cannot double twice on the same tick.
    const shuttleActiveLane = new Map<string, 0 | 1>();
    const shuttleCellsByPiece = new Map<string, BoardCellRef[]>();
    for (const ref of maps[side].values()) {
      if (ref.cellDef.kind === "shuttle_doubler") {
        if (!shuttleActiveLane.has(ref.piece.instanceId)) {
          shuttleActiveLane.set(ref.piece.instanceId, ref.piece.cellStates[0]?.altIndex ?? 0);
        }
        const siblings = shuttleCellsByPiece.get(ref.piece.instanceId);
        if (siblings) siblings.push(ref);
        else shuttleCellsByPiece.set(ref.piece.instanceId, [ref]);
      }
    }

    for (const [key, ref] of maps[side]) {
      const st = ref.state;
      const kind = ref.cellDef.kind;
      const list = arrivals[side].get(key);
      switch (kind) {
        case "conduit":
        case "alternator":
        case "splitter":
        case "skimmer":
        case "sync_gate":
        case "adder":
        case "multiplier":
        case "momentum":
        case "combiner":
        case "wrapper_in":
        case "harmonic":
        case "shuttle_doubler": {
          if (!list) continue;
          if (kind === "combiner" && list.length >= 2) {
            // Simultaneous arrivals merge into one orb (the first arrival's id carries on).
            const inputValues = list.map((a) => a.orb.value);
            const outputValue = inputValues.reduce((sum, v) => sum + v, 0);
            const orbId = list[0].orb.id;
            const echoTag = list.find((a) => a.orb.echoedFromPieceId)?.orb.echoedFromPieceId;
            st.orb = scopeEchoToCell(
              echoTag ? { id: orbId, value: outputValue, echoedFromPieceId: echoTag } : { id: orbId, value: outputValue },
              key,
            );
            events.push({ type: "combine", side, x: ref.x, y: ref.y, orbId, inputValues, outputValue });
            continue;
          }
          const entrySide = opposite(list[0].dir);
          if (st.frozenTurns > 0) {
            // Frozen cell catches the orb untouched.
            st.orb = withEntryDir(scopeEchoToCell(settleOrb(kind, list[0].orb), key), ref.cellDef, entrySide);
            continue;
          }
          const orb = scopeEchoToCell(list[0].orb, key);
          if (kind === "adder") {
            const nextVal = orb.value + getAdderConfig(ref.cellDef).delta;
            st.orb = withEntryDir(coastOrb(orb, nextVal), ref.cellDef, entrySide);
            events.push({ type: "transform", side, x: ref.x, y: ref.y, orbId: orb.id, fromValue: orb.value, toValue: nextVal });
          } else if (kind === "multiplier") {
            // Multipliers never overheat: mega combos (1 → 2 → 4 → … → 64) are the reward for a tight loop.
            const nextVal = orb.value * getMultiplierConfig(ref.cellDef).factor;
            st.orb = coastOrb(orb, nextVal);
            events.push({ type: "transform", side, x: ref.x, y: ref.y, orbId: orb.id, fromValue: orb.value, toValue: nextVal });
          } else if (kind === "momentum") {
            if (side === "player" && unsettledMomentumIds.has(ref.piece.instanceId)) {
              // Unsettled Momentum tile (moved, rotated, or re-seated this turn): +0 and breaks streak.
              st.orb = withEntryDir(plainOrb(orb), ref.cellDef, entrySide);
            } else {
              // Each momentum tile increments momentum by +1 and boosts the orb by +momentum.
              const step = momentumStep(orb.value, orb.momentumStreak ?? 0);
              st.orb = withEntryDir(carryEcho(orb, { id: orb.id, value: step.value, momentumStreak: step.streak }), ref.cellDef, entrySide);
              events.push({
                type: "transform",
                side,
                x: ref.x,
                y: ref.y,
                orbId: orb.id,
                fromValue: orb.value,
                toValue: step.value,
                momentumStreak: step.streak,
              });
            }
          } else if (kind === "wrapper_in") {
            // Non-momentum tile: ticks momentum down by 1 like every other tile.
            st.orb = coastOrb(orb);
          } else if (kind === "harmonic") {
            st.orb = coastOrb(orb);
            const arrived = harmonicArrivals.get(ref.piece.instanceId);
            if (arrived) arrived.push(ref);
            else harmonicArrivals.set(ref.piece.instanceId, [ref]);
          } else if (kind === "shuttle_doubler") {
            const activeLane = shuttleActiveLane.get(ref.piece.instanceId) ?? 0;
            if (ref.cellIndex === activeLane) {
              const factor = getMultiplierConfig(ref.cellDef).factor;
              const nextVal = orb.value * factor;
              const nextLane: 0 | 1 = activeLane === 0 ? 1 : 0;
              ref.piece.cellStates[0].altIndex = nextLane;
              st.orb = coastOrb(orb, nextVal);
              const siblings = shuttleCellsByPiece.get(ref.piece.instanceId) ?? [];
              const destCell = siblings.find((s) => s.cellIndex === nextLane) ?? ref;
              events.push({
                type: "shuttle_slide",
                side,
                instanceId: ref.piece.instanceId,
                fromX: ref.x,
                fromY: ref.y,
                toX: destCell.x,
                toY: destCell.y,
                orbId: orb.id,
                fromValue: orb.value,
                toValue: nextVal,
                toLane: nextLane,
              });
            } else {
              st.orb = coastOrb(orb);
            }
          } else {
            // Conduits & routers act on emit (step 2), so they simply coast the orb here (−1 momentum).
            st.orb = withEntryDir(coastOrb(orb), ref.cellDef, entrySide);
          }
          continue;
        }
        case "wrapper_out": {
          if (!list) continue;
          const orb = list[0].orb;
          if (st.frozenTurns > 0) {
            st.orb = coastOrb(orb);
            continue;
          }
          if (orb.echoedFromPieceId === ref.piece.instanceId) {
            // Second pass through this wrapper's socket: strip echo tag, tick momentum down by 1, emit next tick.
            st.orb = stripEcho(coastOrb(orb));
            continue;
          }
          const entry = wrapperInByPiece.get(ref.piece.instanceId);
          if (!entry) {
            st.orb = coastOrb(orb);
            continue;
          }
          const entryKey = cellKey(entry.x, entry.y);
          // First-pass hop back to +IN takes 1 tick, decaying momentum by 1.
          const echoedOrb: Orb = { ...coastOrb(orb), echoedFromPieceId: ref.piece.instanceId };
          const pending = wrapperEchoes.get(entryKey);
          const echo = { orb: echoedOrb, from: ref };
          if (pending) pending.push(echo);
          else wrapperEchoes.set(entryKey, [echo]);
          continue;
        }
        case "portal_in": {
          let incoming: Orb | null = null;
          if (list) {
            if (st.frozenTurns > 0) {
              st.orb = coastOrb(list[0].orb);
              continue;
            }
            incoming = list[0].orb;
          } else if (st.orb !== null && st.frozenTurns === 0) {
            // An orb caught while the portal was frozen warps as soon as it thaws.
            incoming = st.orb;
            st.orb = null;
          }
          if (!incoming) continue;
          const exit = portalExits.get(getPortalChannel(ref.cellDef));
          if (!exit) {
            const inSide = DIRECTIONS.find((d) => ref.ports[d] === "input") ?? "S";
            events.push({
              type: "orb_spill",
              side,
              orbId: incoming.id,
              value: incoming.value,
              fromX: ref.x,
              fromY: ref.y,
              dir: list?.[0].dir ?? opposite(inSide),
              reason: "empty",
            });
            continue;
          }
          const exitKey = cellKey(exit.x, exit.y);
          const pending = warps.get(exitKey);
          const warp = { orb: coastOrb(incoming), from: ref };
          if (pending) pending.push(warp);
          else warps.set(exitKey, [warp]);
          continue;
        }
        case "accumulator": {
          // Re-validate any banked wrapper echo tag against the current board layout.
          if (st.storedEchoFromPieceId && wrapperSocketKeyByPiece.get(st.storedEchoFromPieceId) !== key) {
            delete st.storedEchoFromPieceId;
          }
          if (list) {
            const added = list.reduce((sum, a) => sum + a.orb.value, 0);
            st.storedValue += added;
            st.storedCount = (st.storedCount ?? 0) + list.length;
            for (const a of list) {
              if (!a.orb.echoedFromPieceId) continue;
              const tagged = scopeEchoToCell(a.orb, key);
              if (tagged.echoedFromPieceId) {
                st.storedEchoFromPieceId = tagged.echoedFromPieceId;
                break;
              }
            }
            events.push({
              type: "accumulate_charge",
              side,
              x: ref.x,
              y: ref.y,
              addedValue: added,
              storedValue: st.storedValue,
              countdown: st.countdown,
            });
          }
          if (st.frozenTurns > 0) continue;
          const releaseEvery = getAccumulatorConfig(ref.cellDef).releaseEvery;
          // Lit-fuse rule: an empty accumulator stays inert and never ticks down.
          if (st.storedValue <= 0) {
            st.countdown = releaseEvery;
            delete st.storedCount;
            delete st.storedEchoFromPieceId;
            continue;
          }
          if (st.countdown <= 1) {
            if (st.orb === null) {
              const orbId = nextOrbId++;
              const validEcho =
                st.storedEchoFromPieceId && wrapperSocketKeyByPiece.get(st.storedEchoFromPieceId) === key
                  ? st.storedEchoFromPieceId
                  : undefined;
              st.orb = validEcho
                ? { id: orbId, value: st.storedValue, echoedFromPieceId: validEcho }
                : { id: orbId, value: st.storedValue };
              events.push({ type: "accumulate_release", side, x: ref.x, y: ref.y, orbId, value: st.storedValue });
              st.storedValue = 0;
              delete st.storedCount;
              delete st.storedEchoFromPieceId;
              st.countdown = releaseEvery;
            } else {
              st.countdown = 1;
            }
          } else {
            st.countdown -= 1;
          }
          continue;
        }
        default:
          continue;
      }
    }

    // Resolve wormhole landings: two warps into one exit (or into an exit still holding a frozen
    // orb) cancel at the exit, exactly like a conduit clash.
    for (const [exitKey, landing] of warps) {
      const exit = maps[side].get(exitKey) as BoardCellRef;
      const channel = getPortalChannel(exit.cellDef);
      for (const { orb, from } of landing) {
        events.push({
          type: "portal_warp",
          side,
          orbId: orb.id,
          value: orb.value,
          fromX: from.x,
          fromY: from.y,
          toX: exit.x,
          toY: exit.y,
          channel,
        });
      }
      const resting = exit.state.orb;
      if (landing.length + (resting !== null ? 1 : 0) >= 2) {
        const cancelledValues = [...(resting ? [resting.value] : []), ...landing.map((w) => w.orb.value)];
        exit.state.orb = null;
        events.push({ type: "orb_clash", side, x: exit.x, y: exit.y, cancelledValues });
        continue;
      }
      exit.state.orb = scopeEchoToCell(landing[0].orb, exitKey);
    }

    // Resolve wrapping-bracket echoes back into `wrapper_in`.
    // When `wrapper_in` is unfrozen, a returning echo MERGES (sum of values) with any fresh orb
    // arriving on the same tick instead of clashing, keeping `echoedFromPieceId` so the merged
    // orb runs the socket one more time and then exits cleanly.
    for (const [entryKey, landing] of wrapperEchoes) {
      const entry = maps[side].get(entryKey) as BoardCellRef;
      for (const { orb, from } of landing) {
        events.push({
          type: "wrapper_echo",
          side,
          orbId: orb.id,
          value: orb.value,
          fromX: from.x,
          fromY: from.y,
          toX: entry.x,
          toY: entry.y,
        });
      }
      const resting = entry.state.orb;
      if (landing.length + (resting !== null ? 1 : 0) >= 2) {
        if (entry.state.frozenTurns > 0) {
          const cancelledValues = [...(resting ? [resting.value] : []), ...landing.map((w) => w.orb.value)];
          entry.state.orb = null;
          events.push({ type: "orb_clash", side, x: entry.x, y: entry.y, cancelledValues });
          continue;
        }
        const inputValues = [...(resting ? [resting.value] : []), ...landing.map((w) => w.orb.value)];
        const outputValue = inputValues.reduce((sum, v) => sum + v, 0);
        const primaryEcho = landing[0].orb;
        const orbId = primaryEcho.id;
        entry.state.orb = {
          id: orbId,
          value: outputValue,
          ...(primaryEcho.echoedFromPieceId ? { echoedFromPieceId: primaryEcho.echoedFromPieceId } : {}),
        };
        events.push({ type: "combine", side, x: entry.x, y: entry.y, orbId, inputValues, outputValue });
        continue;
      }
      entry.state.orb = landing[0].orb;
    }

    // Resolve paired Harmonic Resonators: if every harmonic cell of a piece received an equal-value
    // orb on this tick (and none are frozen), all of them double together.
    for (const [instanceId, arrivedRefs] of harmonicArrivals) {
      const totalHarmonic = arrivedRefs[0].def.cells.filter((c) => c.kind === "harmonic").length;
      if (totalHarmonic < 2 || arrivedRefs.length !== totalHarmonic) continue;
      const firstVal = arrivedRefs[0].state.orb?.value;
      if (firstVal === undefined) continue;
      if (!arrivedRefs.every((r) => r.state.orb !== null && r.state.orb.value === firstVal)) continue;
      const doubled = firstVal * 2;
      for (const r of arrivedRefs) {
        r.state.orb = { ...r.state.orb!, value: doubled };
      }
      events.push({
        type: "harmonic_resonate",
        side,
        instanceId,
        cells: arrivedRefs.map((r) => ({
          x: r.x,
          y: r.y,
          orbId: r.state.orb!.id,
          fromValue: firstVal,
          toValue: doubled,
        })),
      });
    }
  }

  // 6. Producers (classic & rotary cores), resonators and reactive cores. Runs after every
  // consumer and transformer, so wing orbs are staged and this tick's damage/shield are final.
  for (const side of SIDES) {
    for (const ref of maps[side].values()) {
      const kind = ref.cellDef.kind;
      const st = ref.state;
      if (st.frozenTurns > 0) {
        if (kind === "reactive_producer" && st.orb === null) {
          const { trigger } = getReactiveProducerConfig(ref.cellDef);
          const isPlayer = side === "player";
          const value =
            trigger === "damage_taken"
              ? -(isPlayer ? delta.playerHpDelta : delta.enemyHpDelta)
              : Math.max(
                  0,
                  isPlayer
                    ? delta.playerShieldGained - delta.playerDamageBlocked
                    : delta.enemyShieldGained - delta.enemyDamageBlocked,
                );
          if (value > 0) {
            events.push({
              type: "reactive_suppressed",
              side,
              x: ref.x,
              y: ref.y,
              trigger: trigger === "damage_taken" ? "damage_taken" : "unused_shield",
              suppressedValue: value,
            });
          }
        }
        continue;
      }
      if (kind === "resonator") {
        if (st.orb !== null) continue;
        const sum = getResonatorWings(ref.def, ref.cellIndex).reduce(
          (total, i) => total + (ref.piece.cellStates[i]?.orb?.value ?? 0),
          0,
        );
        if (sum <= 0) continue;
        const orbId = nextOrbId++;
        st.orb = { id: orbId, value: sum };
        events.push({ type: "produce", side, x: ref.x, y: ref.y, orbId, value: sum, source: "resonator" });
        continue;
      }
      if (kind === "reactive_producer") {
        if (st.orb !== null) continue;
        const { trigger } = getReactiveProducerConfig(ref.cellDef);
        const isPlayer = side === "player";
        const value =
          trigger === "damage_taken"
            ? -(isPlayer ? delta.playerHpDelta : delta.enemyHpDelta)
            : Math.max(
                0,
                isPlayer
                  ? delta.playerShieldGained - delta.playerDamageBlocked
                  : delta.enemyShieldGained - delta.enemyDamageBlocked,
              );
        if (value <= 0) continue;
        const orbId = nextOrbId++;
        st.orb = { id: orbId, value };
        const source = trigger === "damage_taken" ? "retaliation" : "overflow";
        events.push({ type: "produce", side, x: ref.x, y: ref.y, orbId, value, source });
        continue;
      }
      const cfg = ref.cellDef.producer;
      if ((kind !== "producer" && kind !== "rotary_producer") || !cfg) continue;
      if (st.countdown <= 1) {
        if (st.orb === null) {
          const orbId = nextOrbId++;
          st.orb = { id: orbId, value: cfg.value };
          events.push({ type: "produce", side, x: ref.x, y: ref.y, orbId, value: cfg.value });
          st.countdown = cfg.cadence;
        } else {
          st.countdown = 1;
        }
      } else {
        st.countdown -= 1;
      }
    }
  }

  // 6b. Siphons — settle all queued Siphons against ONE shared post-step-6 snapshot before
  // writing newly stolen orbs into receivers' `state.orb`, so simultaneous Siphons cannot steal
  // freshly-delivered loot on the same tick.
  if (pendingSiphons.length > 0) {
    const deliveriesByReceiver = new Map<string, { side: Side; ref: BoardCellRef; values: number[] }>();
    const queueDelivery = (receiverSide: Side, receiverRef: BoardCellRef, value: number) => {
      const rKey = tag(receiverSide, cellKey(receiverRef.x, receiverRef.y));
      const existing = deliveriesByReceiver.get(rKey);
      if (existing) existing.values.push(value);
      else deliveriesByReceiver.set(rKey, { side: receiverSide, ref: receiverRef, values: [value] });
    };

    const claimRestingOrb = (candidate: BoardCellRef): Orb | null => {
      if (candidate.state.orb !== null) {
        const stolen = candidate.state.orb;
        candidate.state.orb = null;
        delete candidate.state.heldSinkTrigger;
        return stolen;
      }
      if (candidate.cellDef.kind === "crossover" && candidate.state.secondaryOrb !== null) {
        const stolen = candidate.state.secondaryOrb;
        candidate.state.secondaryOrb = null;
        return stolen;
      }
      return null;
    };

    for (const { side, ref, triggerValue } of pendingSiphons) {
      const oppSide = opposingSide(side);
      const column = ref.x;

      const scanColumn = (
        scanSide: Side,
        allowReflect: boolean,
      ):
        | { kind: "hit"; target: BoardCellRef; orb: Orb }
        | { kind: "reflect"; reflector: BoardCellRef }
        | { kind: "armor"; stop: BoardCellRef }
        | { kind: "second_reflector"; stop: BoardCellRef }
        | { kind: "miss" } => {
        const scanBoard = fighters[scanSide].board;
        const scanMap = maps[scanSide];
        if (column < 0 || column >= scanBoard.width) return { kind: "miss" };
        for (let i = 0; i < scanBoard.height; i++) {
          const y = frontToBackY(scanBoard, scanSide, i);
          const candidate = scanMap.get(cellKey(column, y));
          if (!candidate) continue;
          if (candidate.cellDef.kind === "spacer") {
            return { kind: "armor", stop: candidate };
          }
          if (candidate.cellDef.kind === "reflector") {
            return allowReflect
              ? { kind: "reflect", reflector: candidate }
              : { kind: "second_reflector", stop: candidate };
          }
          const stolen = claimRestingOrb(candidate);
          if (stolen !== null) {
            return { kind: "hit", target: candidate, orb: stolen };
          }
        }
        return { kind: "miss" };
      };

      const first = scanColumn(oppSide, true);
      if (first.kind === "hit") {
        queueDelivery(side, ref, first.orb.value);
        events.push({
          type: "siphon_tap",
          sourceSide: side,
          targetSide: oppSide,
          receiverSide: side,
          fromX: ref.x,
          fromY: ref.y,
          targetX: first.target.x,
          targetY: first.target.y,
          receiverX: ref.x,
          receiverY: ref.y,
          value: first.orb.value,
          triggerValue,
          column,
        });
      } else if (first.kind === "armor") {
        events.push({
          type: "siphon_miss",
          sourceSide: side,
          targetSide: oppSide,
          fromX: ref.x,
          fromY: ref.y,
          column,
          stoppedByArmor: true,
          stopX: first.stop.x,
          stopY: first.stop.y,
        });
      } else if (first.kind === "miss") {
        events.push({
          type: "siphon_miss",
          sourceSide: side,
          targetSide: oppSide,
          fromX: ref.x,
          fromY: ref.y,
          column,
        });
      } else if (first.kind === "reflect") {
        const reflector = first.reflector;
        events.push({
          type: "beam_reflect",
          beamKind: "siphon",
          sourceSide: side,
          reflectorSide: oppSide,
          fromX: ref.x,
          fromY: ref.y,
          reflectorX: reflector.x,
          reflectorY: reflector.y,
          column,
        });
        const bounce = scanColumn(side, false);
        if (bounce.kind === "hit") {
          queueDelivery(oppSide, reflector, bounce.orb.value);
          events.push({
            type: "siphon_tap",
            sourceSide: side,
            targetSide: side,
            receiverSide: oppSide,
            fromX: ref.x,
            fromY: ref.y,
            targetX: bounce.target.x,
            targetY: bounce.target.y,
            receiverX: reflector.x,
            receiverY: reflector.y,
            value: bounce.orb.value,
            triggerValue,
            column,
            reflected: true,
            reflectorX: reflector.x,
            reflectorY: reflector.y,
          });
        } else if (bounce.kind === "armor") {
          events.push({
            type: "siphon_miss",
            sourceSide: side,
            targetSide: side,
            fromX: ref.x,
            fromY: ref.y,
            column,
            stoppedByArmor: true,
            stopX: bounce.stop.x,
            stopY: bounce.stop.y,
            reflected: true,
            reflectorX: reflector.x,
            reflectorY: reflector.y,
          });
        } else if (bounce.kind === "second_reflector") {
          events.push({
            type: "siphon_miss",
            sourceSide: side,
            targetSide: side,
            fromX: ref.x,
            fromY: ref.y,
            column,
            stopX: bounce.stop.x,
            stopY: bounce.stop.y,
            reflected: true,
            reflectorX: reflector.x,
            reflectorY: reflector.y,
          });
        } else {
          events.push({
            type: "siphon_miss",
            sourceSide: side,
            targetSide: side,
            fromX: ref.x,
            fromY: ref.y,
            column,
            reflected: true,
            reflectorX: reflector.x,
            reflectorY: reflector.y,
          });
        }
      }
    }

    for (const { side: receiverSide, ref: receiverRef, values } of deliveriesByReceiver.values()) {
      const existing = receiverRef.state.orb;
      const total = values.length + (existing !== null ? 1 : 0);
      if (total === 1 && existing === null) {
        receiverRef.state.orb = { id: nextOrbId++, value: values[0] };
        delete receiverRef.state.heldSinkTrigger;
      } else if (total >= 2) {
        const cancelledValues = [...(existing ? [existing.value] : []), ...values];
        receiverRef.state.orb = null;
        delete receiverRef.state.heldSinkTrigger;
        events.push({
          type: "orb_clash",
          side: receiverSide,
          x: receiverRef.x,
          y: receiverRef.y,
          cancelledValues,
        });
      }
    }
  }

  // 6c. Apply Cryo freezes queued in Step 4c at end-of-tick so every tile that started this
  // tick unfrozen completes the entire tick normally, then freezes for exactly `duration` full
  // ticks starting next tick.
  for (const { side, key, ref, duration } of pendingFreezes) {
    ref.state.frozenTurns = Math.max(ref.state.frozenTurns, duration);
    newlyFrozen.add(tag(side, key));
  }

  // 7. Status timers, outcome, turn advance, scripts, mana refresh.
  for (const side of SIDES) {
    for (const [key, ref] of maps[side]) {
      const st = ref.state;
      if (st.frozenTurns > 0 && !newlyFrozen.has(tag(side, key))) st.frozenTurns -= 1;
    }
  }

  if (freeRun) {
    // Victory lap: the machine keeps running, but the fight is already decided.
    fighters.player.hp = state.player.hp;
    fighters.enemy.hp = state.enemy.hp;
    delta.playerHpDelta = 0;
    delta.enemyHpDelta = 0;
  }
  const outcome = freeRun ? state.outcome : resolveOutcome(fighters.player, fighters.enemy);
  const turn = state.turn + 1;
  // Mana refresh: Dynamo bonuses banked this tick ride on top of the cap for one action phase.
  fighters.player.mana = fighters.player.maxMana + (fighters.player.bonusManaNextTurn ?? 0);
  fighters.player.bonusManaNextTurn = 0;
  fighters.enemy.bonusManaNextTurn = 0;

  let nextState: CombatState = {
    ...state,
    turn,
    outcome,
    nextOrbId,
    player: fighters.player,
    enemy: fighters.enemy,
    lastTickEvents: events,
    lastAnnouncement: null,
    turnEdits: {},
    actionHistory: [],
    turnStartSnapshot: state.turnStartSnapshot, // replaced below
  };
  nextState.turnStartSnapshot = takeSnapshot(nextState);
  if (outcome === "ongoing" && !freeRun) {
    nextState = applyScriptsForTurn(nextState, pieceDefs, encounter, turn, events).state;

    // HP-threshold Phase 2 Mirror Trigger: activates only while combat is still ongoing
    // (no artificial damage cap — a lethal burst from above the threshold to 0 HP wins cleanly).
    const wasMirrorBeforeTick = isMirrorModeActive(state, encounter);
    let hpMirrorJustActivated = false;
    if (
      !nextState.mirrorActive &&
      encounter?.mirrorPlayerBelowHp !== undefined &&
      !fighters.enemy.infiniteHp &&
      fighters.enemy.hp > 0 &&
      fighters.enemy.hp <= encounter.mirrorPlayerBelowHp
    ) {
      hpMirrorJustActivated = true;
      nextState = { ...nextState, mirrorActive: true };
    }

    if (isMirrorModeActive(nextState, encounter)) {
      const beforePieces = nextState.enemy.board.pieces;
      const mirrorJustActivated = hpMirrorJustActivated || !wasMirrorBeforeTick;
      const mirrored = syncMirroredEnemyBoard(
        nextState,
        pieceDefs,
        encounter,
        mirrorJustActivated
          ? { copyRuntimeFromBoard: getMirrorLag(encounter) > 0 ? state.player.board : nextState.player.board }
          : undefined,
      );
      if (hpMirrorJustActivated) {
        const announcement =
          encounter?.mirrorAnnouncement ?? "The Reflection activates! Copying your machine 1 turn behind.";
        const afterPieces = mirrored.enemy.board.pieces;
        const afterIds = new Set(afterPieces.map((p) => p.instanceId));
        const beforeIds = new Set(beforePieces.map((p) => p.instanceId));
        const actions: ScriptedChange[] = [
          ...beforePieces
            .filter((p) => !afterIds.has(p.instanceId))
            .map((p) => ({
              kind: "remove" as const,
              instanceId: p.instanceId,
              defId: p.defId,
              x: p.x,
              y: p.y,
              rotation: p.rotation,
              ...(p.flipped ? { flipped: true } : {}),
            })),
          ...afterPieces
            .filter((p) => !beforeIds.has(p.instanceId))
            .map((p) => ({
              kind: "place" as const,
              instanceId: p.instanceId,
              defId: p.defId,
              x: p.x,
              y: p.y,
              rotation: p.rotation,
              ...(p.flipped ? { flipped: true } : {}),
            })),
        ];
        events.push({ type: "script_event", turn, announcement, actions });
        nextState = { ...mirrored, lastAnnouncement: announcement };
        nextState.turnStartSnapshot = takeSnapshot(nextState);
      } else if (mirrored !== nextState) {
        nextState = mirrored;
        nextState.turnStartSnapshot = takeSnapshot(nextState);
      }
    }
  }
  nextState.lastTickEvents = events;

  return { nextState, events, delta };
}

/**
 * Simulates up to `steps` ticks ahead without touching `state`. Stops early once the
 * combat is decided (the deciding tick is included).
 */
export function simulateAhead(
  state: CombatState,
  pieceDefs: PieceDefs,
  encounter: EncounterDefinition | undefined,
  steps: number,
): TickResult[] {
  const results: TickResult[] = [];
  let current = state;
  for (let i = 0; i < steps; i++) {
    if (current.outcome !== "ongoing") break;
    const res = stepTick(current, pieceDefs, encounter);
    results.push(res);
    current = res.nextState;
  }
  return results;
}
