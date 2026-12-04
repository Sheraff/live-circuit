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
 * Tick beats (`Sync` mode). Plain ticks run 3 beats (`flow 0..0.32`, `resolve ..0.62`, `impact ..1`). Ticks
 * that end with a scripted rival change run 4 beats (`flow 0..0.24`, `resolve ..0.46`,
 * `impact ..0.72`, `shift ..1`): during `flow`/`resolve`/`impact` the rival board keeps its
 * pre-script layout; during `shift` the board animates the scripted rotate / place / remove.
 */
export type TickAnimationPhase = "flow" | "resolve" | "impact" | "shift";

export interface TickAnimationState {
  prevState: CombatState;
  nextState: CombatState;
  events: TickEvent[];
  delta: TickDelta;
  /** Normalized animation progress in `[0, 1]`. */
  progress: number;
  phase: TickAnimationPhase;
  isReplay?: boolean;
  /** True when this tick runs the 4-beat choreography ending in a `shift` beat. */
  hasShift?: boolean;
  /** Normalized progress inside the `shift` beat in `[0, 1]` (`0` before it starts). */
  shiftProgress?: number;
  /** Every scripted rival change applied at the end of this tick (from `script_event.actions`). */
  scriptedChanges?: ScriptedChange[];
  /**
   * Staggered turn choreography: the player's machine runs its own `flow → resolve → impact`
   * sub-window first, then the rival's (then the rival `shift`, if any). Each board reads its own
   * side's {@link playerProgress} / {@link enemyProgress} and phase (see {@link sideAnim}).
   */
  staggered?: boolean;
  /** `0..1` over the player's local `flow → resolve → impact` sub-window (staggered only). */
  playerProgress?: number;
  /** `0..1` over the rival's local `flow → resolve → impact` sub-window (staggered only). */
  enemyProgress?: number;
  playerPhase?: TickAnimationPhase;
  enemyPhase?: TickAnimationPhase;
}

/** Local beat marks of one side's sub-window in a staggered tick: `flow 0..0.38 · resolve ..0.68 · impact ..1`. */
export const STAGGER_LOCAL_BEATS = { flowEnd: 0.38, impactAt: 0.68 } as const;

/**
 * The animation as one board sees it. In `Sync` mode this is `anim` itself; in staggered mode the
 * side's local progress & phase replace the global ones, so every beat-driven effect on that
 * board runs inside its own sub-window.
 */
export function sideAnim(anim: TickAnimationState | null | undefined, side: Side): TickAnimationState | null {
  if (!anim) return null;
  if (!anim.staggered) return anim;
  const isPlayer = side === "player";
  return {
    ...anim,
    progress: (isPlayer ? anim.playerProgress : anim.enemyProgress) ?? anim.progress,
    phase: (isPlayer ? anim.playerPhase : anim.enemyPhase) ?? anim.phase,
  };
}

/**
 * Normalized beat marks of `anim` as passed to a board (already through {@link sideAnim}):
 * staggered local sub-window, 4-beat shift tick, or plain 3-beat tick.
 */
export function animBeats(anim: TickAnimationState): {
  flowEnd: number;
  impactStart: number;
  impactSpan: number;
  shiftStart: number;
} {
  if (anim.staggered) {
    const { flowEnd, impactAt } = STAGGER_LOCAL_BEATS;
    return { flowEnd, impactStart: impactAt, impactSpan: 1 - impactAt, shiftStart: 1.0 };
  }
  if (anim.hasShift) {
    return { flowEnd: 0.24, impactStart: 0.46, impactSpan: 0.26, shiftStart: 0.72 };
  }
  return { flowEnd: 0.32, impactStart: 0.62, impactSpan: 0.38, shiftStart: 1.0 };
}

/** Front-edge shield barrier drawn on a board for its owner's shield on the upcoming / live tick. */
export interface ShieldBanner {
  /** Shield raised this tick. */
  amount: number;
  /** Incoming damage the shield absorbs (`0` → the shield goes unused). */
  blocked: number;
  /** Raw incoming damage aimed at this board's owner this tick (before shields). */
  incomingRaw: number;
  mode: "forecast" | "live";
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

export interface PcbBoardProps {
  side: Side;
  board: BoardState;
  pieceDefs: PieceDefs;
  hoveredInstanceId?: string | null;
  hiddenInstanceId?: string | null;
  justPlacedId?: string | null;
  rotatingHint?: RotatingHint | null;
  hoveredCell?: { x: number; y: number } | null;
  ghostFootprint?: GhostFootprint | null;
  /** Single upcoming tick forecast from the currently displayed board (never stacked multi-turn ghosts). */
  nextTickPreview?: TickResult | null;
  /** Persistent last-tick events rendered as quiet grey BL echo chips until next STEP. */
  lastTickEvents?: TickEvent[];
  /** Causal provenance cell keys (`"x,y"`) to keep crisp while dimming unrelated cells. */
  highlightedCells?: ReadonlySet<string> | null;
  /** True when scrubbing a projected future board (`+2` / `+3`). */
  isForecastScrub?: boolean;
  animation?: TickAnimationState | null;
  showRotateAffordance?: boolean;
  /** Shield raised by this board's owner on the upcoming (forecast) or animating (live) tick. */
  shieldBanner?: ShieldBanner | null;
  onCellPointerDown?: (x: number, y: number, e: PointerEvent) => void;
  onCellPointerEnter?: (x: number, y: number, e: PointerEvent) => void;
  onCellContextMenu?: (x: number, y: number, e: MouseEvent) => void;
  onBoardLeave?: () => void;
}

export interface EngagementBusProps {
  width: number;
  nextTickPreview?: TickResult | null;
  animation?: TickAnimationState | null;
  hoveredColumn?: number | null;
  highlightedColumns?: ReadonlySet<number> | null;
  /** Optional upcoming scripted column indicator (e.g. Frost Jammer shifting onto a column). */
  scriptedColumn?: { column: number; label?: string } | null;
}

export interface PieceMiniSvgProps {
  def: PieceDefinition;
  rotation?: Rotation;
  size?: number;
}
