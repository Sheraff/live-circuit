import type {
  BoardState,
  CombatState,
  PieceDefinition,
  PieceDefs,
  Rotation,
  ScriptedChange,
  Side,
  TickDelta,
  TickEvent,
  TickResult,
} from "../engine/types";

export interface GhostFootprint {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped?: boolean;
  valid: boolean;
  reason?: string;
  mode: "place" | "move";
}

export interface RotatingHint {
  instanceId: string;
  deltaSteps: 1 | 3;
  seq: number;
}

/**
 * True engine-order tick animation beats.
 * Shields ALWAYS resolve & lock into place BEFORE damage in both `Sync` and `Stag` modes.
 *
 * - `Sync` (`!staggered`): `flow` → `shields` → `offense_player` (both sides fire) → `machine` → (`shift`?)
 * - `Stag` (`staggered`):  `flow` → `shields` → `offense_player` → `offense_rival` → `machine` → (`shift`?)
 *
 * The timeline is built per tick from its events: any beat with nothing to show is skipped
 * (see {@link TickAnimationState.phaseWindows}), so ticks never pause on an empty beat.
 */
export type TickAnimationPhase =
  | "flow" // Orbs glide 1 tile along tracks (and splitters burst, switchgates flip)
  | "shields" // BOTH sides' Shield Sinks fire cobalt beams & lock Shield Barriers FIRST!
  | "offense_player" // Player Cannons & Cryo fire (in Sync mode, Rival offense fires here too!)
  | "offense_rival" // Stag mode only: Rival Cannons & Cryo fire cleanly after Player!
  | "machine" // Multipliers (×2), Boosters (+2), Capacitors (Σ), and Producers animate!
  | "shift"; // Scripted rival piece rotations/additions animate!

export const TICK_PHASE_ORDER: readonly TickAnimationPhase[] = [
  "flow",
  "shields",
  "offense_player",
  "offense_rival",
  "machine",
  "shift",
] as const;

export interface TickAnimationState {
  /** Monotonic per-playback sequence id (unique even on Replays) for triggering one-shot callouts. */
  tickId: number;
  prevState: CombatState;
  nextState: CombatState;
  events: TickEvent[];
  delta: TickDelta;
  /** Overall normalized animation progress in `[0, 1]`. */
  progress: number;
  /** Active engine-order animation beat. */
  phase: TickAnimationPhase;
  /** Normalized progress in `[0, 1]` within the current `phase`. */
  phaseProgress: number;
  /** `true` in `Stag` mode (player offense before rival offense), `false` in `Sync` mode. */
  staggered: boolean;
  isReplay?: boolean;
  /** True when this tick ends with a `shift` beat animating scripted rival changes. */
  hasShift?: boolean;
  /** Every scripted rival change applied at the end of this tick (from `script_event.actions`). */
  scriptedChanges?: ScriptedChange[];
  /** True when stepping in post-victory free-run / victory-lap mode. */
  freeRun?: boolean;
  /**
   * Normalized `[start, end)` window (in overall `progress`) of every beat this tick actually
   * plays. Beats with zero events are skipped entirely (absent here) — zero dead air.
   */
  phaseWindows: Partial<Record<TickAnimationPhase, PhaseWindow>>;
  /** Total length of this tick's beats in milliseconds (excluding hit-stops). */
  durationMs: number;
}

/** Normalized `[start, end)` window of one beat within a tick's overall `progress`. */
export interface PhaseWindow {
  start: number;
  end: number;
}

/** Zero-based index of a beat in engine order (`flow = 0 ... shift = 5`). */
export function phaseIndex(phase: TickAnimationPhase): number {
  return TICK_PHASE_ORDER.indexOf(phase);
}

/** True when `targetPhase` actually plays on this tick (it had events and was not skipped). */
export function phaseIncluded(
  anim: TickAnimationState | null | undefined,
  targetPhase: TickAnimationPhase,
): boolean {
  return anim?.phaseWindows?.[targetPhase] !== undefined;
}

/**
 * True once `anim` has entered `targetPhase` — currently in it or in any later beat. Works when
 * `targetPhase` was skipped (no events): it counts as reached as soon as the current beat sits at
 * or past its engine-order index.
 */
export function phaseReached(
  anim: TickAnimationState | null | undefined,
  targetPhase: TickAnimationPhase,
): boolean {
  if (!anim) return false;
  return phaseIndex(anim.phase) >= phaseIndex(targetPhase);
}

/**
 * True strictly after `anim` has finished `targetPhase` (currently in a later beat). A skipped
 * `targetPhase` counts as passed once the current beat sits past its engine-order index.
 */
export function phasePassed(
  anim: TickAnimationState | null | undefined,
  targetPhase: TickAnimationPhase,
): boolean {
  if (!anim) return false;
  return phaseIndex(anim.phase) > phaseIndex(targetPhase);
}

/** Which offense phase fires `source`'s Cannons & Cryo Rails in `anim`. */
export function offensePhaseFor(anim: TickAnimationState, source: Side): TickAnimationPhase {
  return source === "enemy" && anim.staggered ? "offense_rival" : "offense_player";
}

/** True while `source`'s Cannons & Cryo Rails are actively firing in the current beat. */
export function isOffensePhaseFor(anim: TickAnimationState | null | undefined, source: Side): boolean {
  if (!anim) return false;
  return anim.phase === offensePhaseFor(anim, source);
}

/** Normalized `[0, 1]` progress of `source`'s offensive beat, or `-1` outside that beat. */
export function offensePhaseProgress(anim: TickAnimationState | null | undefined, source: Side): number {
  if (!anim || !isOffensePhaseFor(anim, source)) return -1;
  return anim.phaseProgress;
}

/** True once `source`'s offense beat has started (active or already finished). */
export function offensePhaseReached(anim: TickAnimationState | null | undefined, source: Side): boolean {
  if (!anim) return false;
  return phaseReached(anim, offensePhaseFor(anim, source));
}

/** True strictly after `source`'s offense beat has completed. */
export function offensePhasePassed(anim: TickAnimationState | null | undefined, source: Side): boolean {
  if (!anim) return false;
  return phasePassed(anim, offensePhaseFor(anim, source));
}

/** Front-edge shield barrier drawn on a board for its owner's shield on the upcoming / live tick. */
export interface ShieldBanner {
  /** Shield raised this tick. */
  amount: number;
  /** Incoming damage the shield absorbs (`0` → the shield goes unused). */
  blocked: number;
  /** Raw incoming damage aimed at this board's owner this tick (before shields). */
  incomingRaw: number;
  mode: "preview" | "live";
}

/** Multi-turn projected orb journey from `NOW` to `+2`/`+3` when scrubbing future boards. */
export interface OrbBreadcrumbTrail {
  orbId: number;
  points: Array<{ x: number; y: number }>;
  finalValue: number;
  kind: "move" | "dmg" | "shd" | "ice" | "siphon" | "spill";
}

export interface LastTickRecord {
  turn: number;
  prevState: CombatState;
  nextState: CombatState;
  events: TickEvent[];
  delta: TickDelta;
}

export interface CellEcho {
  text: string;
  tone: "neutral" | "dmg" | "shd" | "ice" | "mult" | "warn";
}

export type ColumnThreatKind = "cryo" | "siphon" | "both";

export interface PcbBoardProps {
  side: Side;
  board: BoardState;
  pieceDefs: PieceDefs;
  hoveredInstanceId?: string | null;
  hiddenInstanceId?: string | null;
  justPlacedId?: string | null;
  justFlippedId?: string | null;
  justFlippedSeq?: number;
  rotatingHint?: RotatingHint | null;
  hoveredCell?: { x: number; y: number } | null;
  /** Shared cross-divider active column (hovered or drag-targeted on either board). */
  highlightColumn?: number | null;
  /** Rival beam threat columns mapped to their incoming beam kind (player board only). */
  threatColumns?: ReadonlyMap<number, ColumnThreatKind> | null;
  ghostFootprint?: GhostFootprint | null;
  /** Single upcoming tick forecast from the currently displayed board (never stacked multi-turn ghosts). */
  nextTickPreview?: TickResult | null;
  /** Persistent last-tick events rendered as quiet grey BL echo chips until next STEP. */
  lastTickEvents?: TickEvent[];
  /** Causal provenance cell keys (`"x,y"`) to keep crisp while dimming unrelated cells. */
  highlightedCells?: ReadonlySet<string> | null;
  /** True when scrubbing a projected future board (`+2` / `+3`). */
  isForecastScrub?: boolean;
  /** Active whenever hovering/pinning `+1`, `+2`, or `+3` — softens idle tiles & draws causal preview beams. */
  spotlightForecast?: boolean;
  /** Projected orb journey breadcrumb paths from `NOW` → `+2`/`+3`. */
  scrubTrails?: readonly OrbBreadcrumbTrail[];
  animation?: TickAnimationState | null;
  showRotateAffordance?: boolean;
  /** Shield raised by this board's owner on the upcoming (preview) or animating (live) tick. */
  shieldBanner?: ShieldBanner | null;
  /** Encounter id & turn number so lingering floating callouts clear cleanly on encounter switch/reset. */
  encounterId?: string;
  turn?: number;
  onCellPointerDown?: (x: number, y: number, e: PointerEvent) => void;
  onCellPointerEnter?: (x: number, y: number, e: PointerEvent) => void;
  onCellContextMenu?: (x: number, y: number, e: MouseEvent) => void;
  onBoardLeave?: () => void;
}

export interface EngagementBusProps {
  width: number;
  nextTickPreview?: TickResult | null;
  animation?: TickAnimationState | null;
  /** Shared cross-divider active column (hovered or drag-targeted on either board). */
  highlightColumn?: number | null;
  hoveredColumn?: number | null;
  highlightedColumns?: ReadonlySet<number> | null;
  /** Optional upcoming scripted column indicator (e.g. Frost Jammer shifting onto a column). */
  scriptedColumn?: { column: number; label?: string } | null;
}

export interface PieceMiniSvgProps {
  def: PieceDefinition;
  rotation?: Rotation;
  flipped?: boolean;
  size?: number;
}
