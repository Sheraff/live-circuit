/**
 * LIVE CIRCUIT — core data model.
 *
 * Coordinates: every fighter owns its own board, indexed `(x, y)` with `x` growing
 * to the right and `y` growing downwards. `N` is `(0, -1)`, `S` is `(0, 1)`.
 *
 * Orientation on screen: the enemy board sits on TOP (its `y = height - 1` row is the
 * front edge facing the player), the player board sits at the BOTTOM (its `y = 0`
 * row is the front edge facing the enemy). Columns are shared: column `x` on the
 * player board faces column `x` on the enemy board.
 */

export type Direction = "N" | "E" | "S" | "W";

/** Number of 90° clockwise steps. `N→E→S→W`, relative cell `(dx, dy) → (-dy, dx)`. */
export type Rotation = 0 | 1 | 2 | 3;

export type PortMode = "closed" | "input" | "output";

export type Ports = Record<Direction, PortMode>;

export type Side = "player" | "enemy";

export type TileKind =
  | "conduit"
  | "producer"
  | "multiplier"
  | "accumulator"
  | "damage_sink"
  | "shield_sink"
  | "slow_sink"
  | "spacer"
  /** Switchgate: 1 input, 2 outputs, alternates between them on every orb it emits. */
  | "alternator"
  /** Splits an orb `v >= 2` into `ceil(v/2)` (primary) + `floor(v/2)` (secondary) on emit. */
  | "splitter"
  /** Two independent orthogonal conduits on one cell (lane A & lane B never clash). */
  | "crossover"
  /** Booster transformer: adds a flat `delta` to every orb. */
  | "adder";

export type SinkKind = "damage_sink" | "shield_sink" | "slow_sink";

export interface Orb {
  id: number;
  value: number;
}

export interface ProducerConfig {
  /** Ticks between productions once the producer has fired. */
  cadence: number;
  value: number;
  /** Countdown when the piece enters the board. Defaults to `1` (fires on the first tick). */
  initialCountdown?: number;
}

export interface MultiplierConfig {
  factor: number;
  /** @deprecated Multipliers no longer overheat; ignored by the engine (kept for UI compatibility). */
  overheatThreshold: number;
  /** @deprecated Multipliers no longer overheat; ignored by the engine (kept for UI compatibility). */
  overheatLockTurns: number;
}

export interface AccumulatorConfig {
  releaseEvery: number;
  /** Countdown when the piece enters the board. Defaults to `releaseEvery`. */
  initialCountdown?: number;
}

export interface SlowSinkConfig {
  baseFreezeTurns: number;
  boostedThreshold: number;
  boostedFreezeTurns: number;
}

/** Two output directions in the cell's local (rotation 0) frame. */
export type DirectionPair = readonly [Direction, Direction];

export interface AlternatorConfig {
  /** `outputs[altIndex]` is the active output; flips after every emitted orb. */
  outputs: DirectionPair;
}

export interface SplitterConfig {
  /** `[primary, secondary]`: primary receives `ceil(v/2)` (or the whole `1`), secondary `floor(v/2)`. */
  outputs: DirectionPair;
}

export interface CrossoverLane {
  in: Direction;
  out: Direction;
}

export interface CrossoverConfig {
  /** Lane A carries the cell's `orb`. */
  laneA: CrossoverLane;
  /** Lane B carries the cell's `secondaryOrb`. */
  laneB: CrossoverLane;
}

export interface AdderConfig {
  delta: number;
}

/** Which conduit of a crossover cell an orb travels on (`A` → `orb`, `B` → `secondaryOrb`). */
export type CrossoverLaneId = "A" | "B";

export interface PieceCellDef {
  /** Offset from the anchor cell, which is always `(0, 0)`. */
  dx: number;
  dy: number;
  kind: TileKind;
  /** Ports in the piece's local (rotation 0) frame. */
  ports: Ports;
  producer?: ProducerConfig;
  /** Defaults: `factor: 2`. Multipliers never overheat: every lap keeps scaling. */
  multiplier?: Partial<MultiplierConfig>;
  accumulator?: AccumulatorConfig;
  /** Defaults: `baseFreezeTurns: 1`, `boostedThreshold: 4`, `boostedFreezeTurns: 2`. */
  slowSink?: Partial<SlowSinkConfig>;
  /** Defaults to the cell's output ports in `N, E, S, W` order. */
  alternator?: AlternatorConfig;
  /** Defaults to the cell's output ports in `N, E, S, W` order. */
  splitter?: SplitterConfig;
  /** Defaults: lane A `S → N`, lane B `W → E`. */
  crossover?: CrossoverConfig;
  /** Defaults: `delta: 2`. */
  adder?: AdderConfig;
}

export interface PieceDefinition {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  cost: number;
  owner: Side | "both";
  cells: PieceCellDef[];
}

export type PieceDefs = Record<string, PieceDefinition>;

export interface CellRuntimeState {
  orb: Orb | null;
  frozenTurns: number;
  /** @deprecated Overheat was removed: always `0` (kept for UI compatibility). */
  overheatTurns: number;
  /** `1` means the cell fires/triggers on the upcoming tick. */
  countdown: number;
  /** Charge held by accumulators. */
  storedValue: number;
  /** Alternator switch position: index of the active output. Preserved on rotation, reset on move. */
  altIndex: 0 | 1;
  /** Orb travelling on a crossover's lane B. Always `null` for other kinds. */
  secondaryOrb: Orb | null;
}

export interface PlacedPiece {
  instanceId: string;
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  locked?: boolean;
  /** Indexed 1:1 with `def.cells`. */
  cellStates: CellRuntimeState[];
}

export interface BoardState {
  width: number;
  height: number;
  pieces: PlacedPiece[];
  blockedCells?: Array<{ x: number; y: number }>;
}

export interface FighterState {
  hp: number;
  maxHp: number;
  shield: number;
  mana: number;
  maxMana: number;
  board: BoardState;
}

export interface TrayItem {
  trayId: string;
  defId: string;
}

export interface InitialOrb {
  cellIndex: number;
  value: number;
}

export interface PiecePlacementSpec {
  instanceId: string;
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  initialOrbs?: InitialOrb[];
  locked?: boolean;
}

export type ScriptedEnemyAction =
  | { type: "rotate_piece"; instanceId: string; rotation: Rotation }
  | { type: "place_piece"; piece: PiecePlacementSpec }
  | { type: "remove_piece"; instanceId: string };

/** Concrete, spatially-resolved change a scripted rival event applied to the rival board. */
export type ScriptedChange =
  | {
      kind: "rotate";
      instanceId: string;
      defId: string;
      x: number;
      y: number;
      fromRotation: Rotation;
      toRotation: Rotation;
    }
  | { kind: "place"; instanceId: string; defId: string; x: number; y: number; rotation: Rotation }
  | { kind: "remove"; instanceId: string; defId: string; x: number; y: number; rotation: Rotation };

export interface ScriptedEnemyEvent {
  /** Fires when the combat reaches this turn number (i.e. right after tick `turn - 1`). */
  turn: number;
  announcement: string;
  action: ScriptedEnemyAction;
}

export interface EncounterDefinition {
  id: string;
  name: string;
  subtitle: string;
  difficulty: 1 | 2 | 3 | 4;
  description: string;
  boardWidth: number;
  boardHeight: number;
  playerMaxHp: number;
  enemyMaxHp: number;
  playerMaxMana: number;
  /** Obstacles on the player board (no piece may cover them). */
  playerBlockedCells?: Array<{ x: number; y: number }>;
  /** Obstacles on the rival board. */
  enemyBlockedCells?: Array<{ x: number; y: number }>;
  playerStarterPieces: PiecePlacementSpec[];
  playerTrayDefIds: string[];
  enemyInitialPieces: PiecePlacementSpec[];
  scriptedEvents: ScriptedEnemyEvent[];
}

/** `overheated` is deprecated: the engine never emits it (overheat was removed). */
export type SpillReason = "bounds" | "empty" | "port_mismatch" | "overheated";

export type TickEvent =
  | { type: "shield_decay"; side: Side; amount: number }
  | {
      type: "orb_move";
      side: Side;
      orbId: number;
      value: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      dir: Direction;
    }
  | {
      type: "orb_spill";
      side: Side;
      orbId: number;
      value: number;
      fromX: number;
      fromY: number;
      dir: Direction;
      reason: SpillReason;
    }
  | {
      type: "orb_blocked";
      side: Side;
      orbId: number;
      value: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      reason: "frozen_sink";
    }
  | {
      type: "orb_clash";
      side: Side;
      x: number;
      y: number;
      cancelledValues: number[];
      /** Set when the clash happened on one lane of a crossover. */
      lane?: CrossoverLaneId;
    }
  | { type: "shield"; side: Side; x: number; y: number; value: number; totalShield: number }
  | {
      type: "damage";
      sourceSide: Side;
      targetSide: Side;
      x: number;
      y: number;
      raw: number;
      blocked: number;
      hpLoss: number;
    }
  | {
      type: "slow_hit";
      sourceSide: Side;
      targetSide: Side;
      fromX: number;
      fromY: number;
      targetX: number;
      targetY: number;
      duration: number;
      orbValue: number;
    }
  | {
      type: "slow_miss";
      sourceSide: Side;
      targetSide: Side;
      fromX: number;
      fromY: number;
      column: number;
    }
  | {
      type: "transform";
      side: Side;
      x: number;
      y: number;
      orbId: number;
      fromValue: number;
      toValue: number;
    }
  | {
      /** @deprecated Overheat was removed: the engine never emits this event (kept for UI compatibility). */
      type: "overheat";
      side: Side;
      x: number;
      y: number;
      orbId: number;
      attemptedValue: number;
      threshold: number;
      lockTurns: number;
    }
  | {
      type: "accumulate_charge";
      side: Side;
      x: number;
      y: number;
      addedValue: number;
      storedValue: number;
      countdown: number;
    }
  | { type: "accumulate_release"; side: Side; x: number; y: number; orbId: number; value: number }
  | { type: "produce"; side: Side; x: number; y: number; orbId: number; value: number }
  | {
      /** An alternator emitted `orbId` out `firedDir` and flipped its switch to aim at `nextDir`. */
      type: "alt_flip";
      side: Side;
      x: number;
      y: number;
      orbId: number;
      /** World-frame direction the orb just left through. */
      firedDir: Direction;
      /** World-frame direction the next orb will leave through. */
      nextDir: Direction;
      fromIndex: 0 | 1;
      toIndex: 0 | 1;
    }
  | {
      /** A splitter divided `inputValue` into two departing orbs. */
      type: "split";
      side: Side;
      x: number;
      y: number;
      orbId: number;
      secondaryOrbId: number;
      inputValue: number;
      primaryValue: number;
      secondaryValue: number;
      /** World-frame directions. */
      primaryDir: Direction;
      secondaryDir: Direction;
    }
  | { type: "script_event"; turn: number; announcement: string; actions: ScriptedChange[] };

export type TickEventType = TickEvent["type"];

export interface TickDelta {
  /** HP change of the player this tick (`<= 0`). */
  playerHpDelta: number;
  /** HP change of the enemy this tick (`<= 0`). */
  enemyHpDelta: number;
  playerShieldGained: number;
  enemyShieldGained: number;
  /** Incoming damage absorbed by the player's shield. */
  playerDamageBlocked: number;
  /** Incoming damage absorbed by the enemy's shield. */
  enemyDamageBlocked: number;
  /** Raw damage emitted by the player's damage sinks (before shields). */
  playerRawDamageDealt: number;
  /** Raw damage emitted by the enemy's damage sinks (before shields). */
  enemyRawDamageDealt: number;
}

export type CombatOutcome = "ongoing" | "victory" | "defeat" | "draw";

/**
 * What the player already did to a piece during the current action phase (and what it cost).
 * Drives the unified per-piece edit economy: one paid edit per piece per turn, follow-up edits
 * are free, and undoing the edit (returning the piece to its turn-start pose, or removing a piece
 * placed this turn) refunds `paidCost`.
 */
export type TurnPieceEdit =
  | { kind: "placed"; paidCost: number }
  | { kind: "rotated"; origRotation: Rotation; paidCost: number }
  | { kind: "moved"; origX: number; origY: number; origRotation: Rotation; paidCost: number };

/** Mutable action-phase state, captured without circular history references. */
export interface CombatSnapshot {
  player: FighterState;
  enemy: FighterState;
  tray: TrayItem[];
  nextOrbId: number;
  nextInstanceId: number;
  /** `instanceId → edit made this turn` (see {@link CombatState.turnEdits}). */
  turnEdits: Record<string, TurnPieceEdit>;
}

export interface CombatState {
  encounterId: string;
  /** Current turn number, starting at `1`. Tick `n` advances turn `n` to `n + 1`. */
  turn: number;
  outcome: CombatOutcome;
  nextOrbId: number;
  nextInstanceId: number;
  player: FighterState;
  enemy: FighterState;
  tray: TrayItem[];
  /**
   * Player pieces edited during the current action phase (placed, rotated or moved), with their
   * turn-start pose and the mana paid. Follow-up edits of the same piece are free; returning it to
   * its turn-start pose (or removing a piece placed this turn) refunds the mana. Cleared every tick.
   */
  turnEdits: Record<string, TurnPieceEdit>;
  lastTickEvents: TickEvent[];
  lastAnnouncement: string | null;
  actionHistory: CombatSnapshot[];
  turnStartSnapshot: CombatSnapshot;
}

export interface TickResult {
  nextState: CombatState;
  events: TickEvent[];
  delta: TickDelta;
}

export type ActionResult =
  | { ok: true; state: CombatState }
  | { ok: false; reason: string; state: CombatState };

export type ValidationResult<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; reason: string };
