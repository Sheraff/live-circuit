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
  /** Symmetric round-up split on emit: `ceil(v/2)` out BOTH outputs (`3 → 2/2`, `1 → 1/1`). */
  | "splitter"
  /** Two independent orthogonal conduits on one cell (lane A & lane B never clash). */
  | "crossover"
  /** Booster transformer: adds a flat `delta` to every orb. */
  | "adder"
  /** Dynamo: consumes any orb and banks `+manaGain` mana for the owner's next action phase. */
  | "mana_sink"
  /** Latch on a multi-tile piece: emits only when EVERY `sync_gate` cell of its piece is loaded and unfrozen. */
  | "sync_gate"
  /** Inductive producer: emits the sum of its wing cells' resting orbs (without consuming them). */
  | "resonator"
  /** Produces an orb worth the HP lost (`damage_taken`) or shield wasted (`shield_wasted`) this tick. */
  | "reactive_producer"
  /** Skim pipe: peels `skimAmount` off every orb `v > skimAmount` out a side port, `v - skimAmount` goes on. */
  | "skimmer"
  /** Wormhole entrance: warps an arriving orb straight into the matching `portal_out` (same channel). */
  | "portal_in"
  /** Wormhole exit: holds warped orbs and emits them on the next tick. */
  | "portal_out"
  /** Producer whose output alternates between two ports (producer + alternator). */
  | "rotary_producer"
  /** Momentum rail: adds `+1`, `+2`, `+3`… across consecutive momentum tiles (streak). */
  | "momentum"
  /** Multi-input transformer: simultaneous arrivals are summed into one orb instead of clashing. */
  | "combiner"
  /** Wrapping bracket entry cap: feeds a 1-tile open socket and receives single-pass echoes from `wrapper_out`. */
  | "wrapper_in"
  /** Wrapping bracket exit cap: loops first-pass orbs back to `wrapper_in` once, then lets second-pass orbs exit. */
  | "wrapper_out"
  /** Paired harmonic transformer: equal-value orbs arriving on all `harmonic` cells of the piece on the same tick both double. */
  | "harmonic"
  /** 2-tile sliding doubler: one emerald 2× cartridge sits on lane 0 or 1, doubles the orb crossing it, and slides to the other lane. */
  | "shuttle_doubler"
  /** Siphon sink: fires a beam down the shared column that steals the first resting opposing orb whole and stages it here. */
  | "siphon_sink"
  /** Optical mirror: bounces incoming Cryo and Siphon beams back along their column (one bounce max, never freezes). */
  | "reflector";

export type SinkKind = "damage_sink" | "shield_sink" | "slow_sink" | "mana_sink" | "siphon_sink";

export interface Orb {
  id: number;
  value: number;
  /**
   * Consecutive momentum tiles this orb just crossed (absent = `0`). Set by `momentum` cells and
   * dropped as soon as the orb enters any other tile.
   */
  momentumStreak?: number;
  /**
   * Instance id of the wrapping bracket (`echo_frame`) that just echoed this orb back for its
   * second pass through the wrapped socket. Cleared when the orb reaches `wrapper_out` a second time.
   */
  echoedFromPieceId?: string;
  /**
   * World-frame port side through which this orb entered its current bidirectional tile
   * (`conduit`, `adder`, `momentum`). Absent on directional tiles and on pre-placed initial orbs
   * (which fall back to the cell's canonical `"output"` port).
   */
  enteredFrom?: Direction;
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
  /** The two output directions; both receive an identical `ceil(v/2)` orb (order is cosmetic). */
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

export interface ManaSinkConfig {
  /** Bonus mana banked per consumed orb (whatever its value). */
  manaGain: number;
}

export interface ResonatorConfig {
  /** Indices (into the piece's `cells`) of the wing cells whose resting orbs are summed. */
  wingCellIndices: number[];
}

export type ReactiveTrigger = "damage_taken" | "shield_wasted";

export interface ReactiveProducerConfig {
  trigger: ReactiveTrigger;
}

export interface SkimmerConfig {
  /** Local-frame output carrying `v - skimAmount`. */
  primaryDir: Direction;
  /** Local-frame output carrying the skimmed `skimAmount`. */
  skimDir: Direction;
  /** Defaults to `1`. */
  skimAmount?: number;
}

export interface PortalConfig {
  /** `portal_in` cells warp into the first `portal_out` on the same board with the same channel. */
  channel: number;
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
  /** Defaults: `manaGain: 1`. */
  manaSink?: Partial<ManaSinkConfig>;
  /** Defaults to every other cell of the piece. */
  resonator?: ResonatorConfig;
  /** Required on `reactive_producer` cells (defaults to `damage_taken`). */
  reactiveProducer?: ReactiveProducerConfig;
  /** Defaults: `primaryDir: "N"`, `skimDir: "E"`, `skimAmount: 1`. */
  skimmer?: SkimmerConfig;
  /** Defaults: `channel: 0`. */
  portal?: PortalConfig;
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
  /** Number of orbs ingested by an accumulator since its last release. Omitted when `0`. */
  storedCount?: number;
  /**
   * Socket-scoped wrapper echo tag banked by an accumulator while sitting inside an Echo Frame's
   * socket, so a second-pass orb exits cleanly instead of looping infinitely.
   */
  storedEchoFromPieceId?: string;
  /** Alternator switch position: index of the active output. Preserved on rotation, reset on move. */
  altIndex: 0 | 1;
  /** Orb travelling on a crossover's lane B. Always `null` for other kinds. */
  secondaryOrb: Orb | null;
  /**
   * `true` when `orb` is a trigger orb caught while this sink was frozen (as opposed to stolen
   * Siphon loot sitting on a `siphon_sink` waiting to exit its output port). Omitted otherwise.
   */
  heldSinkTrigger?: boolean;
}

export interface PlacedPiece {
  instanceId: string;
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  /**
   * Horizontal mirror, applied in local space before `rotation` (`dx → -dx`, `E ↔ W`).
   * Omitted when `false`.
   */
  flipped?: boolean;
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
  /**
   * Mana banked by Dynamos (`mana_sink`) during the current tick: added on top of `maxMana` at the
   * end-of-tick mana refresh, then reset to `0`.
   */
  bonusManaNextTurn: number;
  board: BoardState;
  /**
   * Sandbox immortality (e.g. the Workbench): damage still resolves, is blocked by shields and is
   * reported in deltas/events, but `hp` never drops and this fighter can never lose. Omitted = `false`.
   */
  infiniteHp?: boolean;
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
  /** Horizontal mirror applied before `rotation` (see {@link PlacedPiece.flipped}). Defaults to `false`. */
  flipped?: boolean;
  initialOrbs?: InitialOrb[];
  locked?: boolean;
}

export type ScriptedEnemyAction =
  | {
      type: "rotate_piece";
      instanceId: string;
      rotation: Rotation;
      /** New mirror state; omitted keeps the piece's current `flipped`. */
      flipped?: boolean;
    }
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
      /** Mirror state before / after (omitted when `false`). */
      fromFlipped?: boolean;
      toFlipped?: boolean;
    }
  | { kind: "place"; instanceId: string; defId: string; x: number; y: number; rotation: Rotation; flipped?: boolean }
  | { kind: "remove"; instanceId: string; defId: string; x: number; y: number; rotation: Rotation; flipped?: boolean };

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
  /** `0` = sandbox (no campaign difficulty). */
  difficulty: 1 | 2 | 3 | 4 | 5 | 0;
  /** Free-play playground (e.g. the Workbench): not part of the campaign ramp. Defaults to `false`. */
  isSandbox?: boolean;
  /** Both fighters are immortal (see {@link FighterState.infiniteHp}): combat never ends. Defaults to `false`. */
  infiniteHp?: boolean;
  /** Campaign arc this encounter belongs to (e.g. `"arc-1"`). Absent for non-campaign encounters. */
  arcId?: string;
  /** 1-based position of this encounter within its arc (e.g. `1..10`). */
  levelIndex?: number;
  /** Role of this encounter in its arc's pacing. */
  levelKind?: "intro" | "mid" | "boss";
  /** Legacy prototype encounter, grouped under Sandbox / Lab rather than the campaign. Defaults to `false`. */
  isLegacyTest?: boolean;
  /** Optional progressive hints shown on demand via the in-game Hint button (gentle nudge → strategy → concrete setup). */
  hints?: readonly string[];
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
  /** When set, starting at this turn (inclusive), the rival board continuously mirrors every player piece across the center divider while preserving runtime state on unchanged pieces. */
  mirrorPlayerFromTurn?: number;
  /** Delay in turns before player board edits mirror onto the rival. 0 (default) = instant live mirror during the same turn; 1 = boss copies your Turn T board at the end of Tick T (entering Turn T+1). */
  mirrorPlayerLag?: number;
  /** When set, as soon as combat is still ongoing after a tick and enemy HP <= this value, mirror mode activates (wiping the Phase 1 rival rig) and stays active for the rest of the fight. No artificial damage cap: a lethal burst from above the threshold wins cleanly. */
  mirrorPlayerBelowHp?: number;
  /** Optional banner announcement emitted when HP-triggered mirror mode activates. */
  mirrorAnnouncement?: string;
}

/** Origin of a `produce` event: absent means a classic producer. */
export type ProduceSource = "producer" | "resonator" | "retaliation" | "overflow";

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
      /**
       * Piercing Cryo: one `slow_hit` per frozen tile, front-to-back. `true` on the Armor
       * (`spacer`) tile that froze and stopped the beam, shielding every tile behind it.
       */
      stoppedByArmor?: boolean;
      /** `true` on every hit of a shot that no Armor stopped (the beam pierced out the back edge). */
      piercedThrough?: boolean;
      /** `true` when this leg was bounced back off a `reflector`. */
      reflected?: boolean;
      reflectorX?: number;
      reflectorY?: number;
    }
  | {
      type: "slow_miss";
      sourceSide: Side;
      targetSide: Side;
      fromX: number;
      fromY: number;
      column: number;
      /** `true` when this leg was bounced back off a `reflector`. */
      reflected?: boolean;
      reflectorX?: number;
      reflectorY?: number;
    }
  | {
      /** A Cryo or Siphon beam struck a `reflector` and bounced back along the shared column. */
      type: "beam_reflect";
      beamKind: "cryo" | "siphon";
      /** Side that originally fired the beam. */
      sourceSide: Side;
      /** Side hosting the Reflector that bounced the beam. */
      reflectorSide: Side;
      fromX: number;
      fromY: number;
      reflectorX: number;
      reflectorY: number;
      column: number;
    }
  | {
      /** A Siphon stole a resting orb whole and queued it onto its receiver cell. */
      type: "siphon_tap";
      /** Side that fired the original Siphon trigger. */
      sourceSide: Side;
      /** Side whose resting orb was stolen. */
      targetSide: Side;
      /** Side receiving the stolen orb (`sourceSide` normally; `reflectorSide` when reflected). */
      receiverSide: Side;
      fromX: number;
      fromY: number;
      targetX: number;
      targetY: number;
      /** Cell receiving the stolen orb (the firing Siphon normally; the Reflector when reflected). */
      receiverX: number;
      receiverY: number;
      /** Value of the stolen orb (uncapped — whole orb). */
      value: number;
      /** Value of the trigger orb that fired the Siphon. */
      triggerValue: number;
      column: number;
      reflected?: boolean;
      reflectorX?: number;
      reflectorY?: number;
    }
  | {
      /** A Siphon beam found no resting orb (or was stopped by Armor / a second Reflector). */
      type: "siphon_miss";
      /** Side that fired the original Siphon trigger. */
      sourceSide: Side;
      /** Side whose column was scanned on this leg. */
      targetSide: Side;
      fromX: number;
      fromY: number;
      column: number;
      stoppedByArmor?: boolean;
      /** Tile that stopped the beam (Armor `spacer`, or a second `reflector` on a bounced leg). */
      stopX?: number;
      stopY?: number;
      reflected?: boolean;
      reflectorX?: number;
      reflectorY?: number;
    }
  | {
      type: "transform";
      side: Side;
      x: number;
      y: number;
      orbId: number;
      fromValue: number;
      toValue: number;
      /** Set by momentum rails: the orb's streak after this rail (`toValue = fromValue + momentumStreak`). */
      momentumStreak?: number;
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
  | {
      type: "produce";
      side: Side;
      x: number;
      y: number;
      orbId: number;
      value: number;
      /** What made the orb. Absent for classic (and rotary) producers. */
      source?: ProduceSource;
    }
  | {
      /** A frozen reactive core (`Retaliation Core` / `Overflow Core`) would have fired, but Cryo silenced it. */
      type: "reactive_suppressed";
      side: Side;
      x: number;
      y: number;
      trigger: "damage_taken" | "unused_shield";
      suppressedValue: number;
    }
  | {
      /** A Dynamo consumed an orb and banked `amount` mana for its owner's next turn. */
      type: "mana_gain";
      side: Side;
      x: number;
      y: number;
      amount: number;
      orbValue: number;
    }
  | {
      /** Every sync gate of one piece was loaded: all of them emit together this tick. */
      type: "sync_release";
      side: Side;
      instanceId: string;
      cells: Array<{ x: number; y: number; value: number }>;
    }
  | {
      /** A skim pipe peeled `skimValue` off `inputValue`. */
      type: "skim";
      side: Side;
      x: number;
      y: number;
      orbId: number;
      skimOrbId: number;
      inputValue: number;
      mainValue: number;
      skimValue: number;
      /** World-frame directions. */
      mainDir: Direction;
      skimDir: Direction;
    }
  | {
      /** An orb entered a portal_in and was warped into a portal_out of the same channel. */
      type: "portal_warp";
      side: Side;
      orbId: number;
      value: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      channel: number;
    }
  | {
      /** A wrapping bracket's exit cap looped an orb back to its entry cap for a second pass through the socket. */
      type: "wrapper_echo";
      side: Side;
      orbId: number;
      value: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
    }
  | {
      /** Equal-value orbs arrived on all harmonic cells of one piece on the same tick and doubled together. */
      type: "harmonic_resonate";
      side: Side;
      instanceId: string;
      cells: Array<{ x: number; y: number; orbId: number; fromValue: number; toValue: number }>;
    }
  | {
      /** Shuttle 2× doubled an orb on its active lane and slid its 2× cartridge onto the sibling lane. */
      type: "shuttle_slide";
      side: Side;
      instanceId: string;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      orbId: number;
      fromValue: number;
      toValue: number;
      toLane: 0 | 1;
    }
  | {
      /** A combiner merged simultaneous arrivals into one orb. */
      type: "combine";
      side: Side;
      x: number;
      y: number;
      orbId: number;
      inputValues: number[];
      outputValue: number;
    }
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
  /** Bonus mana banked by the player's Dynamos this tick (already added to the refreshed mana). */
  playerManaGained: number;
  /** Bonus mana banked by the rival's Dynamos this tick. */
  enemyManaGained: number;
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
  /** In-place orientation edit (rotate and/or flip); `origFlipped` omitted = `false`. */
  | { kind: "rotated"; origRotation: Rotation; origFlipped?: boolean; paidCost: number }
  | { kind: "moved"; origX: number; origY: number; origRotation: Rotation; origFlipped?: boolean; paidCost: number };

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
  /** Set to `true` once HP-threshold mirror mode (`mirrorPlayerBelowHp`) activates; stays active for the rest of the fight. */
  mirrorActive?: boolean;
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
