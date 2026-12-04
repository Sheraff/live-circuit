import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { soundEngine, STAGGER_RIVAL_START } from "./audio/soundEngine";
import type { AudioEventLike } from "./audio/soundEngine";
import { ENCOUNTERS, PIECE_DEFS } from "./content";
import {
  addRotation,
  canMovePiece,
  canPlacePiece,
  canRemovePiece,
  canRotatePiece,
  canUndo,
  cellKey,
  createCombatState,
  getBoardCellMap,
  movePiece,
  placePiece,
  removePiece,
  resetTurn,
  rotatePiece,
  simulateAhead,
  stepTick,
  undoAction,
} from "./engine";
import type { BoardState, CombatState, Rotation, ScriptedChange, Side, TickDelta, TickEvent, TickResult } from "./engine";
import { EngagementBus } from "./ui/EngagementBus";
import { boardPieceTooltip, dockPieceTooltip, FloatingTooltip } from "./ui/FloatingTooltip";
import type { TooltipAnchor, TooltipContent } from "./ui/FloatingTooltip";
import { HelpModal } from "./ui/HelpModal";
import { PcbBoard } from "./ui/PcbBoard";
import { DOCK_HOTKEY_SLOTS, PieceDock } from "./ui/PieceDock";
import type { DockHoverInfo } from "./ui/PieceDock";
import { PieceMiniSvg } from "./ui/PieceMiniSvg";
import { cellOrigin, CELL_SIZE, clamp01, svgPointToCell } from "./ui/svgHelpers";
import { scriptColumn, scriptShortLabel, TimeSpine, turnTag } from "./ui/TimeSpine";
import type { OutcomeChip, ScrubStep } from "./ui/TimeSpine";
import { STAGGER_LOCAL_BEATS } from "./ui/uiTypes";
import type {
  GhostFootprint,
  LastTickRecord,
  RotatingHint,
  ShieldBanner,
  TickAnimationPhase,
  TickAnimationState,
} from "./ui/uiTypes";

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

type Speed = 1 | 2;

/** Total 3-beat tick duration per speed. */
const TICK_MS: Record<Speed, number> = { 1: 720, 2: 360 };
/** Total 4-beat tick duration per speed (ticks ending in a scripted rival `shift`). */
const SHIFT_TICK_MS: Record<Speed, number> = { 1: 1040, 2: 540 };
/** Hit-stop held at the impact mark on heavy hits. */
const HIT_STOP_MS: Record<Speed, number> = { 1: 45, 2: 30 };
/** Audio phrase stretch so cues land on the visual beats. */
const AUDIO_TIME_SCALE: Record<Speed, number> = { 1: 2.1, 2: 1.05 };
/** Staggered (you, then rival) tick duration per speed. */
const STAGGER_TICK_MS: Record<Speed, number> = { 1: 940, 2: 470 };
/** Staggered tick ending in a scripted rival `shift`. */
const STAGGER_SHIFT_TICK_MS: Record<Speed, number> = { 1: 1220, 2: 610 };
/** `▶▶ Auto`: pause between the end of one tick and the next STEP. */
const AUTO_GAP_MS = 180;

/** Normalized beat marks. `shiftAt === null` → plain 3-beat tick. */
interface TickBeats {
  flowEnd: number;
  impactAt: number;
  shiftAt: number | null;
}

/** flow 0..0.32 · resolve ..0.62 · impact ..1 */
const BEATS_3: TickBeats = { flowEnd: 0.32, impactAt: 0.62, shiftAt: null };
/** flow 0..0.24 · resolve ..0.46 · impact ..0.72 · shift ..1 */
const BEATS_4: TickBeats = { flowEnd: 0.24, impactAt: 0.46, shiftAt: 0.72 };

/**
 * Staggered windows (normalized global progress). Each side runs its own local
 * `flow 0..0.38 · resolve ..0.68 · impact ..1` inside its window.
 */
interface StaggerWindows {
  player: readonly [number, number];
  enemy: readonly [number, number];
  shiftAt: number | null;
}

/** You `0 → 0.48`, rival `0.48 → 1`. */
const STAGGER_3: StaggerWindows = { player: [0, 0.48], enemy: [0.48, 1], shiftAt: null };
/** You `0 → 0.38`, rival `0.38 → 0.76`, rival shift `0.76 → 1`. */
const STAGGER_4: StaggerWindows = { player: [0, 0.38], enemy: [0.38, 0.76], shiftAt: 0.76 };

function staggerWindows(hasShift: boolean): StaggerWindows {
  return hasShift ? STAGGER_4 : STAGGER_3;
}

function windowLocal(progress: number, win: readonly [number, number]): number {
  return clamp01((progress - win[0]) / Math.max(1e-6, win[1] - win[0]));
}

/** Global progress of a side's local impact mark. */
function windowImpactAt(win: readonly [number, number]): number {
  return win[0] + (win[1] - win[0]) * STAGGER_LOCAL_BEATS.impactAt;
}

function localPhaseFor(local: number): TickAnimationPhase {
  if (local < STAGGER_LOCAL_BEATS.flowEnd) return "flow";
  if (local < STAGGER_LOCAL_BEATS.impactAt) return "resolve";
  return "impact";
}

const HEAVY_HIT = 4;
const OUTCOME_CUE_AT = 0.92;
const IMPACT_FX_MS = 260;
const TOAST_MS = 1700;
const SNAP_MS = 220;
const ROTATE_HINT_MS = 160;
const DOCK_DRAG_THRESHOLD = 5;
const BOARD_DRAG_THRESHOLD = 6;
const GHOST_SIZE = 76;
const FORECAST_STEPS = 3;

interface CellPos {
  x: number;
  y: number;
}

interface DockGesture {
  source: "dock";
  trayId: string;
  defId: string;
  rotation: Rotation;
  startX: number;
  startY: number;
  dragging: boolean;
}

interface BoardGesture {
  source: "board";
  instanceId: string;
  defId: string;
  origX: number;
  origY: number;
  origRotation: Rotation;
  rotation: Rotation;
  grabDx: number;
  grabDy: number;
  startX: number;
  startY: number;
  dragging: boolean;
}

type Gesture = DockGesture | BoardGesture;

interface PickedTray {
  trayId: string;
  defId: string;
  rotation: Rotation;
}

type HoverTarget =
  | { kind: "cell"; side: Side; x: number; y: number }
  | { kind: "dock"; trayId: string; defId: string; rect: TooltipAnchor };

interface DragTarget {
  cell: CellPos | null;
  overBoard: boolean;
}

interface Toast {
  id: number;
  text: string;
  tone: "error" | "info";
}

interface Hypothetical {
  ghost: GhostFootprint | null;
  cost: number;
  /** State the forecast is simulated from (live hypothetical while carrying a part). */
  base: CombatState;
  ticks: TickResult[];
}

interface ImpactFx {
  enemyShake: boolean;
  playerShake: boolean;
  enemyFlash: boolean;
  playerFlash: boolean;
}

interface TickPlayback {
  prevState: CombatState;
  nextState: CombatState;
  events: TickEvent[];
  delta: TickResult["delta"];
}

const NO_TARGET: DragTarget = { cell: null, overBoard: false };

/** Adapts engine tick events to the sound engine's loose event vocabulary. */
function toAudioEvents(events: readonly TickEvent[]): AudioEventLike[] {
  return events.map((ev): AudioEventLike => {
    switch (ev.type) {
      case "damage":
        return { type: "damage", hpLoss: ev.hpLoss, blocked: ev.blocked, isPlayerHit: ev.targetSide === "player" };
      case "slow_hit":
        return { type: "slow", hit: true, side: ev.sourceSide };
      case "slow_miss":
        return { type: "slow", hit: false, side: ev.sourceSide };
      case "orb_blocked":
        return { type: "orb_blocked", value: ev.value, side: ev.side };
      case "split":
        return { type: "split", value: ev.inputValue, side: ev.side };
      case "alt_flip":
        return { type: "alt_flip", side: ev.side };
      default:
        return ev;
    }
  });
}

function phaseFor(progress: number, beats: TickBeats): TickAnimationPhase {
  if (progress < beats.flowEnd) return "flow";
  if (progress < beats.impactAt) return "resolve";
  if (beats.shiftAt === null || progress < beats.shiftAt) return "impact";
  return "shift";
}

/** Every scripted rival change applied at the end of a tick. */
function scriptedChangesOf(events: readonly TickEvent[]): ScriptedChange[] {
  return events.flatMap((e) => (e.type === "script_event" ? (e.actions ?? []) : []));
}

/** Shield raised by `side` on a tick, with what it blocked and what was aimed at it. */
function shieldBannerFor(delta: TickDelta, side: Side, mode: ShieldBanner["mode"]): ShieldBanner | null {
  const isPlayer = side === "player";
  const amount = isPlayer ? delta.playerShieldGained : delta.enemyShieldGained;
  if (amount <= 0) return null;
  return {
    amount,
    blocked: isPlayer ? delta.playerDamageBlocked : delta.enemyDamageBlocked,
    incomingRaw: isPlayer ? delta.enemyRawDamageDealt : delta.playerRawDamageDealt,
    mode,
  };
}

function sameCell(a: CellPos | null, b: CellPos | null): boolean {
  if (a === null || b === null) return a === b;
  return a.x === b.x && a.y === b.y;
}

function boardSvg(wrap: HTMLElement | undefined): SVGSVGElement | null {
  return (wrap?.querySelector("svg") as SVGSVGElement | null) ?? null;
}

/** A signal paired with a synchronous mirror, so event handlers always read the latest write. */
function createMirror<T>(initial: T): [get: () => T, now: () => T, set: (next: T) => void] {
  let current = initial;
  const [get, set] = createSignal<T>(initial as Exclude<T, Function>);
  return [
    get,
    () => current,
    (next: T) => {
      current = next;
      set(() => next as Exclude<T, Function>);
    },
  ];
}

// ---------------------------------------------------------------------------
// Fighter HP strip
// ---------------------------------------------------------------------------

interface FighterStripProps {
  variant: "rival" | "player";
  name: string;
  turnLabel?: string;
  hp: number;
  maxHp: number;
  /** HP lost on the last resolved tick (>= 0), shown as a grey echo. */
  lastLoss: number;
  /** HP the next forecast tick would remove (>= 0). */
  previewLoss: number;
  /** Shield raised on the upcoming (forecast) or animating (live) tick. */
  shield: ShieldBanner | null;
  flash: boolean;
  provenanceTone?: "dmg" | "shd" | null;
}

function FighterStrip(props: FighterStripProps) {
  const hp = () => Math.max(0, props.hp);
  const pct = (v: number) => `${(clamp01(v / Math.max(1, props.maxHp)) * 100).toFixed(2)}%`;
  const preview = () => Math.min(hp(), Math.max(0, props.previewLoss));
  const last = () => Math.max(0, Math.min(props.lastLoss, props.maxHp - hp()));
  const row = () => (
    <div class="fighter-row">
      <span class="fighter-identity">
        <span class="fighter-name">{props.name}</span>
        <Show when={props.turnLabel !== undefined}>
          <span class="fighter-turn">{props.turnLabel}</span>
        </Show>
      </span>
      <span class="fighter-badges">
        <Show when={last() > 0}>
          <span class="hp-echo" title="Lost last tick">
            −{last()}
          </span>
        </Show>
        <Show when={preview() > 0}>
          <span class="hp-preview-delta" title="Next tick forecast">
            −{preview()}
          </span>
        </Show>
        <Show when={props.shield}>
          {(sh) => (
            <span
              class={["shield-tag", { "shield-tag--unused": sh().blocked <= 0 }]}
              title={
                sh().blocked > 0
                  ? `Shield ${sh().amount} · blocks ${sh().blocked} of ${sh().incomingRaw}`
                  : `Shield ${sh().amount} · nothing to block`
              }
            >
              {sh().blocked > 0 ? `⛨ ${sh().amount}` : `⛨ ${sh().amount} ⊘`}
            </span>
          )}
        </Show>
      </span>
      <span class="fighter-hp-readout">
        <span class="fighter-hp-num">{hp()}</span>
        <span class="fighter-hp-max">/{props.maxHp}</span>
      </span>
    </div>
  );
  const track = () => (
    <div class="hp-track" title={`${hp()} / ${props.maxHp} HP`}>
      <div
        class={["hp-fill", `hp-fill--${props.variant}`, { "hp-fill--flash": props.flash }]}
        style={{ width: pct(hp()) }}
      />
      <Show when={last() > 0}>
        <div class="hp-last-loss" style={{ left: pct(hp()), width: pct(last()) }} />
      </Show>
      <Show when={preview() > 0}>
        <div class="hp-preview-loss" style={{ left: pct(hp() - preview()), width: pct(preview()) }} />
      </Show>
    </div>
  );
  return (
    <div
      class={[
        "fighter-strip",
        `fighter-strip--${props.variant}`,
        {
          "fighter-strip--provenance": props.provenanceTone != null,
          "fighter-strip--provenance-shd": props.provenanceTone === "shd",
        },
      ]}
    >
      <Show when={props.variant === "rival"}>{row()}</Show>
      {track()}
      <Show when={props.variant === "player"}>{row()}</Show>
    </div>
  );
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export function App() {
  // -------------------------------------------------------------------------
  // Core state
  // -------------------------------------------------------------------------
  const [encounterIndex, setEncounterIndex] = createSignal(0);
  const encounter = createMemo(() => ENCOUNTERS[encounterIndex()]);
  const [combatState, stateNow, setState] = createMirror<CombatState>(createCombatState(ENCOUNTERS[0], PIECE_DEFS));
  const [animation, setAnimation] = createSignal<TickAnimationState | null>(null);
  const [lastTickRecord, lastTickNow, setLastTickRecord] = createMirror<LastTickRecord | null>(null);
  const [speed, speedNow, setSpeed] = createMirror<Speed>(1);
  /** Staggered turn choreography (you, then rival) vs. simultaneous `Sync`. */
  const [staggered, staggeredNow, setStaggered] = createMirror(true);
  /** `▶▶ Auto` clockwork mode: keeps stepping until paused or the combat ends. */
  const [autoRun, autoRunNow, setAutoRun] = createMirror(false);
  let animating = false;
  let finishActiveTick: (() => void) | null = null;

  // Interaction state
  const [gesture, gestureNow, setGesture] = createMirror<Gesture | null>(null);
  const [pickedTray, pickNow, setPickedTray] = createMirror<PickedTray | null>(null);
  const [hover, hoverNow, setHover] = createMirror<HoverTarget | null>(null);
  const [dragTarget, dragTargetNow, setDragTarget] = createMirror<DragTarget>(NO_TARGET);
  const [pointer, setPointer] = createSignal<CellPos>({ x: 0, y: 0 });
  const [justPlacedId, setJustPlacedId] = createSignal<string | null>(null);
  const [rotatingHint, setRotatingHint] = createSignal<RotatingHint | null>(null);
  const [impactFx, setImpactFx] = createSignal<ImpactFx | null>(null);

  // Time Spine: scrubbing & provenance
  const [pinnedScrub, pinnedScrubNow, setPinnedScrub] = createMirror<ScrubStep>(0);
  const [hoverScrub, hoverScrubNow, setHoverScrub] = createMirror<ScrubStep | null>(null);
  const [tabPeek, tabPeekNow, setTabPeek] = createMirror(false);
  const [hoverProv, setHoverProv] = createSignal<OutcomeChip | null>(null);
  const [pinnedProv, pinnedProvNow, setPinnedProv] = createMirror<OutcomeChip | null>(null);

  // Chrome
  const [helpOpen, helpOpenNow, setHelpOpen] = createMirror(false);
  const [muted, setMuted] = createSignal(soundEngine.isMuted());
  const [toast, setToast] = createSignal<Toast | null>(null);

  let rafId = 0;
  let toastSeq = 0;
  let rotSeq = 0;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let snapTimer: ReturnType<typeof setTimeout> | undefined;
  let rotateTimer: ReturnType<typeof setTimeout> | undefined;
  let impactTimer: ReturnType<typeof setTimeout> | undefined;
  let autoTimer: ReturnType<typeof setTimeout> | undefined;
  let playerWrapEl: HTMLDivElement | undefined;
  let enemyWrapEl: HTMLDivElement | undefined;

  /** Boolean gate on the 60fps animation signal: memos reading this only rerun at tick start/end. */
  const isAnimating = createMemo(() => animation() !== null);
  /** Stable per-tick reference (unchanged across animation frames). */
  const animTarget = createMemo(() => animation()?.nextState ?? null);
  const isReplaying = createMemo(() => animation()?.isReplay ?? false);
  const isDragging = createMemo(() => gesture()?.dragging ?? false);
  const isBoardDrag = createMemo(() => {
    const g = gesture();
    return g !== null && g.source === "board" && g.dragging;
  });
  const isCarrying = createMemo(() => isDragging() || pickedTray() !== null);
  const locked = createMemo(() => isAnimating() || combatState().outcome !== "ongoing");

  /** Staggered mid-tick state: the rival already took your hit, you haven't taken theirs yet. */
  let midCache: { prev: CombatState; next: CombatState; state: CombatState } | null = null;
  function staggerMidState(prev: CombatState, next: CombatState): CombatState {
    if (midCache && midCache.prev === prev && midCache.next === next) return midCache.state;
    const state: CombatState = { ...prev, enemy: { ...prev.enemy, hp: next.enemy.hp } };
    midCache = { prev, next, state };
    return state;
  }

  /**
   * On-screen live state. `Sync`: flips prev → next at the impact mark. Staggered: the rival's
   * HP drops at your impact, yours at the rival's impact.
   */
  const liveState = createMemo<CombatState>(() => {
    const anim = animation();
    if (!anim) return combatState();
    if (anim.staggered) {
      const win = staggerWindows(anim.hasShift ?? false);
      if (anim.progress >= windowImpactAt(win.enemy)) return anim.nextState;
      if (anim.progress >= windowImpactAt(win.player)) return staggerMidState(anim.prevState, anim.nextState);
      return anim.prevState;
    }
    const impactAt = (anim.hasShift ? BEATS_4 : BEATS_3).impactAt;
    return anim.progress >= impactAt ? anim.nextState : anim.prevState;
  });
  /** Stable per-tick delta (same reference across frames). */
  const animDelta = createMemo(() => animation()?.delta ?? null);
  /**
   * Which live shields are up. Shields rise on their owner's resolve beat (`Sync`: the shared one).
   * Staggered: a rival shield that blocks your hit is already up at your impact.
   */
  const shieldsUp = createMemo<Record<Side, boolean>>(
    () => {
      const anim = animation();
      if (!anim) return { player: false, enemy: false };
      if (!anim.staggered) {
        const up = anim.phase !== "flow";
        return { player: up, enemy: up };
      }
      const playerUp = (anim.playerPhase ?? "flow") !== "flow";
      const enemyUp =
        (anim.enemyPhase ?? "flow") !== "flow" || (anim.delta.enemyDamageBlocked > 0 && anim.playerPhase === "impact");
      return { player: playerUp, enemy: enemyUp };
    },
    { equals: (a, b) => a.player === b.player && a.enemy === b.enemy },
  );

  const playerCellMap = createMemo(() => getBoardCellMap(combatState().player.board, PIECE_DEFS));
  const enemyCellMap = createMemo(() => getBoardCellMap(combatState().enemy.board, PIECE_DEFS));

  const playerHoverCell = createMemo<CellPos | null>(
    () => {
      const h = hover();
      return h && h.kind === "cell" && h.side === "player" ? { x: h.x, y: h.y } : null;
    },
    { equals: sameCell },
  );
  const enemyHoverCell = createMemo<CellPos | null>(
    () => {
      const h = hover();
      return h && h.kind === "cell" && h.side === "enemy" ? { x: h.x, y: h.y } : null;
    },
    { equals: sameCell },
  );
  const hoveredPlayerPieceId = createMemo(() => {
    const c = playerHoverCell();
    if (!c) return null;
    return playerCellMap().get(cellKey(c.x, c.y))?.piece.instanceId ?? null;
  });
  const hoveredEnemyPieceId = createMemo(() => {
    const c = enemyHoverCell();
    if (!c) return null;
    return enemyCellMap().get(cellKey(c.x, c.y))?.piece.instanceId ?? null;
  });

  // -------------------------------------------------------------------------
  // Live hypothetical forecast (never recomputed per animation frame)
  // -------------------------------------------------------------------------
  const hypothetical = createMemo<Hypothetical>(() => {
    const target = animTarget();
    if (target) {
      return {
        ghost: null,
        cost: 0,
        base: target,
        ticks: target.outcome === "ongoing" ? simulateAhead(target, PIECE_DEFS, encounter(), FORECAST_STEPS) : [],
      };
    }
    const state = combatState();
    if (state.outcome !== "ongoing") return { ghost: null, cost: 0, base: state, ticks: [] };

    let ghost: GhostFootprint | null = null;
    let previewState = state;
    let cost = 0;

    const previewPlace = (trayId: string, defId: string, at: CellPos, rotation: Rotation) => {
      const check = canPlacePiece(state, PIECE_DEFS, trayId, at.x, at.y, rotation);
      ghost = {
        defId,
        x: at.x,
        y: at.y,
        rotation,
        valid: check.ok,
        reason: check.ok ? undefined : check.reason,
        mode: "place",
      };
      if (check.ok) {
        const res = placePiece(state, PIECE_DEFS, trayId, at.x, at.y, rotation);
        if (res.ok) {
          previewState = res.state;
          cost = check.cost;
        }
      }
    };

    const g = gesture();
    if (g && g.dragging) {
      const target = dragTarget();
      if (g.source === "dock") {
        if (target.cell) previewPlace(g.trayId, g.defId, target.cell, g.rotation);
      } else if (target.cell) {
        const toX = target.cell.x - g.grabDx;
        const toY = target.cell.y - g.grabDy;
        if (toX === g.origX && toY === g.origY && g.rotation === g.origRotation) {
          ghost = { defId: g.defId, x: toX, y: toY, rotation: g.rotation, valid: true, mode: "move" };
        } else {
          const check = canMovePiece(state, PIECE_DEFS, g.instanceId, toX, toY, g.rotation);
          ghost = {
            defId: g.defId,
            x: toX,
            y: toY,
            rotation: g.rotation,
            valid: check.ok,
            reason: check.ok ? undefined : check.reason,
            mode: "move",
          };
          if (check.ok) {
            const res = movePiece(state, PIECE_DEFS, g.instanceId, toX, toY, g.rotation);
            if (res.ok) {
              previewState = res.state;
              cost = check.cost;
            }
          }
        }
      } else if (!target.overBoard) {
        // Over the parts bin / outside: preview the return (free, or a refund of this turn's edits).
        const res = removePiece(state, PIECE_DEFS, g.instanceId);
        if (res.ok) {
          previewState = res.state;
          const check = canRemovePiece(state, PIECE_DEFS, g.instanceId);
          if (check.ok) cost = check.cost;
        }
      }
    } else if (!g) {
      const pick = pickedTray();
      const at = pick ? playerHoverCell() : null;
      if (pick && at) previewPlace(pick.trayId, pick.defId, at, pick.rotation);
    }

    const ticks =
      previewState.outcome === "ongoing" ? simulateAhead(previewState, PIECE_DEFS, encounter(), FORECAST_STEPS) : [];
    return { ghost, cost, base: previewState, ticks };
  });

  const forecast = () => hypothetical().ticks;

  // -------------------------------------------------------------------------
  // Scrubbing (+2 / +3 projected boards)
  // -------------------------------------------------------------------------
  /** Requested scrub step from current inputs (synchronous, for event handlers). */
  function requestedScrub(tab: boolean, hovered: ScrubStep | null, pinned: ScrubStep): ScrubStep {
    if (tab) return 3;
    return hovered ?? pinned;
  }

  const scrubStep = createMemo<ScrubStep>(() => {
    if (isAnimating() || isCarrying()) return 0;
    let step = requestedScrub(tabPeek(), hoverScrub(), pinnedScrub());
    const ticks = forecast();
    // Projecting to +k needs the tick that ends at +(k-1).
    while (step >= 2 && !ticks[step - 2]) step = (step - 1) as ScrubStep;
    return step;
  });

  const isScrubbing = createMemo(() => scrubStep() >= 2);

  /** Board state projected for the current scrub step (or `null` at NOW). */
  const projectedState = createMemo<CombatState | null>(() => {
    const step = scrubStep();
    if (step < 2) return null;
    return forecast()[step - 2]?.nextState ?? null;
  });

  /** The single upcoming tick forecast drawn on the shown boards. */
  const previewTick = createMemo<TickResult | null>(() => {
    if (isAnimating()) return null;
    const step = scrubStep();
    return forecast()[step >= 2 ? step - 1 : 0] ?? null;
  });

  /** HP strip state: live (anim-aware) or the projected forecast. */
  const viewState = createMemo<CombatState>(() => projectedState() ?? liveState());

  function exitScrub() {
    setPinnedScrub(0);
    setHoverScrub(null);
  }

  function clearProvenance() {
    setHoverProv(null);
    setPinnedProv(null);
  }

  /** Any edit returns the spine to NOW and drops the pinned provenance highlight. */
  function afterEdit() {
    exitScrub();
    clearProvenance();
  }

  const scrubActiveNow = () => {
    if (animating || gestureNow() || pickNow()) return false;
    return requestedScrub(tabPeekNow(), hoverScrubNow(), pinnedScrubNow()) >= 2;
  };

  // -------------------------------------------------------------------------
  // Provenance focus
  // -------------------------------------------------------------------------
  const focusedProv = createMemo<OutcomeChip | null>(() => {
    if (isScrubbing()) return null;
    return hoverProv() ?? pinnedProv();
  });

  const provHighlightActive = createMemo(() => {
    const p = focusedProv();
    return p !== null && (p.playerCells.size > 0 || p.enemyCells.size > 0);
  });

  const fighterProvTone = (side: Side): "dmg" | "shd" | null => {
    const p = focusedProv();
    if (!p || !p.affectedFighter) return null;
    if (p.affectedFighter !== side && p.affectedFighter !== "both") return null;
    return p.tone === "shd" || p.tone === "shd-idle" ? "shd" : "dmg";
  };

  const rivalTurnLabel = () => {
    const t = viewState().turn;
    return isScrubbing() ? `${turnTag(t)}→${turnTag(t + 1)}` : turnTag(t);
  };

  // -------------------------------------------------------------------------
  // Derived view data
  // -------------------------------------------------------------------------
  /** Exact mana cost of the hovered / carried action. */
  const manaPreviewCost = createMemo(() => {
    if (isAnimating()) return 0;
    const state = combatState();
    const g = gesture();
    // Refunds (negative costs) never dim the battery.
    if (g && g.dragging) return g.source === "dock" ? (PIECE_DEFS[g.defId]?.cost ?? 0) : Math.max(0, hypothetical().cost);
    const pick = pickedTray();
    if (pick) return PIECE_DEFS[pick.defId]?.cost ?? 0;
    const h = hover();
    if (h && h.kind === "dock") {
      const cost = PIECE_DEFS[h.defId]?.cost ?? 0;
      return cost <= state.player.mana ? cost : 0;
    }
    const id = hoveredPlayerPieceId();
    if (id && !isScrubbing()) {
      // Follow-up edits this turn are free (or refund): dim nothing.
      const check = canRotatePiece(state, PIECE_DEFS, id, 1);
      if (check.ok) return Math.max(0, check.cost);
    }
    return 0;
  });

  /** Engine cost of dropping the dragged board piece back into the bin (`< 0` = refund). */
  const dragRemoveCost = createMemo(() => {
    const g = gesture();
    if (!g || g.source !== "board" || !g.dragging) return 0;
    const check = canRemovePiece(combatState(), PIECE_DEFS, g.instanceId);
    return check.ok ? check.cost : 0;
  });

  const lastLoss = createMemo(() => {
    const rec = lastTickRecord();
    if (!rec || isAnimating() || isScrubbing()) return { player: 0, enemy: 0 };
    return { player: -rec.delta.playerHpDelta, enemy: -rec.delta.enemyHpDelta };
  });

  const previewLoss = createMemo(() => {
    const t = previewTick();
    return { player: t ? -t.delta.playerHpDelta : 0, enemy: t ? -t.delta.enemyHpDelta : 0 };
  });

  /** Shield pills / board barriers: live during a tick (from the resolve beat), else the next-tick forecast. */
  const shieldBanners = createMemo<Record<Side, ShieldBanner | null>>(() => {
    const live = animDelta();
    if (live) {
      const up = shieldsUp();
      return {
        player: up.player ? shieldBannerFor(live, "player", "live") : null,
        enemy: up.enemy ? shieldBannerFor(live, "enemy", "live") : null,
      };
    }
    const t = previewTick();
    if (!t) return { player: null, enemy: null };
    return { player: shieldBannerFor(t.delta, "player", "forecast"), enemy: shieldBannerFor(t.delta, "enemy", "forecast") };
  });

  /** Upcoming scripted column event 1–2 turns away, flagged on the EngagementBus. */
  const scriptedColumn = createMemo<{ column: number; label?: string } | null>(() => {
    const turn = combatState().turn;
    let best: { column: number; label: string; turn: number } | null = null;
    for (const ev of encounter().scriptedEvents) {
      const n = ev.turn - turn;
      if (n < 1 || n > 2) continue;
      const column = scriptColumn(ev.announcement);
      if (column === null) continue;
      if (!best || ev.turn < best.turn) {
        best = { column, label: `${turnTag(ev.turn)} ${scriptShortLabel(ev.announcement, false)}`, turn: ev.turn };
      }
    }
    return best ? { column: best.column, label: best.label } : null;
  });

  const enemyShake = () => impactFx()?.enemyShake ?? false;
  const playerShake = () => impactFx()?.playerShake ?? false;
  const showOutcome = () => combatState().outcome !== "ongoing" && !isAnimating();
  const isLastEncounter = () => encounterIndex() >= ENCOUNTERS.length - 1;
  const canReplay = () => lastTickRecord() !== null && !isAnimating();

  // -------------------------------------------------------------------------
  // Pointer ↔ board geometry (exact SVG CTM, gutter-aware hit-testing)
  // -------------------------------------------------------------------------
  function clientPointToPlayerCell(clientX: number, clientY: number): CellPos | null {
    const svg = boardSvg(playerWrapEl);
    const ctm = svg?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    const board = stateNow().player.board;
    return svgPointToCell(p.x, p.y, board.width, board.height);
  }

  function pointOverPlayerBoard(clientX: number, clientY: number): boolean {
    const r = playerWrapEl?.getBoundingClientRect();
    if (!r) return false;
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }

  /** Screen rect of a board cell, for anchoring the tooltip right beside it. */
  function cellClientRect(side: Side, x: number, y: number): TooltipAnchor | null {
    const svg = boardSvg(side === "player" ? playerWrapEl : enemyWrapEl);
    const ctm = svg?.getScreenCTM();
    if (!ctm) return null;
    const o = cellOrigin(x, y);
    const a = new DOMPoint(o.x, o.y).matrixTransform(ctm);
    const b = new DOMPoint(o.x + CELL_SIZE, o.y + CELL_SIZE).matrixTransform(ctm);
    return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
  }

  function updateDragTarget(clientX: number, clientY: number) {
    const cell = clientPointToPlayerCell(clientX, clientY);
    const overBoard = cell !== null || pointOverPlayerBoard(clientX, clientY);
    const cur = dragTargetNow();
    if (cur.overBoard === overBoard && sameCell(cur.cell, cell)) return;
    setDragTarget({ cell, overBoard });
  }

  const tooltip = createMemo<{ content: TooltipContent; anchor: TooltipAnchor } | null>(() => {
    if (helpOpen() || isAnimating() || isDragging() || showOutcome()) return null;
    const h = hover();
    if (!h) return null;
    const state = combatState();
    if (h.kind === "dock") {
      const def = PIECE_DEFS[h.defId];
      if (!def) return null;
      return { content: dockPieceTooltip(h.trayId, def, state.player.mana), anchor: h.rect };
    }
    if (pickedTray()) return null;
    const shown = projectedState() ?? state;
    const ref = getBoardCellMap(shown[h.side].board, PIECE_DEFS).get(cellKey(h.x, h.y));
    const def = ref ? PIECE_DEFS[ref.piece.defId] : undefined;
    if (!ref || !def) return null;
    const anchor = cellClientRect(h.side, h.x, h.y);
    if (!anchor) return null;
    let rotateCost = 1;
    let removeCost = 0;
    if (h.side === "player" && !projectedState()) {
      const check = canRotatePiece(state, PIECE_DEFS, ref.piece.instanceId, 1);
      if (check.ok) rotateCost = check.cost;
      const drop = canRemovePiece(state, PIECE_DEFS, ref.piece.instanceId);
      if (drop.ok) removeCost = drop.cost;
    }
    return { content: boardPieceTooltip(h.side, ref.piece, def, rotateCost, removeCost), anchor };
  });

  const dragGhost = createMemo(() => {
    if (isAnimating()) return null;
    const g = gesture();
    const pick = pickedTray();
    let defId: string;
    let rotation: Rotation;
    let overCell: boolean;
    if (g && g.dragging) {
      defId = g.defId;
      rotation = g.rotation;
      overCell = dragTarget().cell !== null;
    } else if (!g && pick) {
      // Click-pick mode: carry the part with the cursor until it hovers the board.
      if (playerHoverCell()) return null;
      defId = pick.defId;
      rotation = pick.rotation;
      overCell = false;
    } else {
      return null;
    }
    const def = PIECE_DEFS[defId];
    if (!def) return null;
    const ghost = hypothetical().ghost;
    return { def, rotation, overCell, invalid: overCell && ghost !== null && !ghost.valid };
  });

  // -------------------------------------------------------------------------
  // Feedback helpers
  // -------------------------------------------------------------------------
  function showToast(text: string, tone: Toast["tone"] = "error") {
    toastSeq += 1;
    const id = toastSeq;
    setToast({ id, text, tone });
    if (toastTimer !== undefined) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = undefined;
      setToast(null);
    }, TOAST_MS);
  }

  function reject(reason: string) {
    soundEngine.playInvalid();
    showToast(reason);
  }

  function snapBounce(instanceId: string) {
    setJustPlacedId(instanceId);
    if (snapTimer !== undefined) clearTimeout(snapTimer);
    snapTimer = setTimeout(() => {
      snapTimer = undefined;
      setJustPlacedId(null);
    }, SNAP_MS);
  }

  function springRotate(instanceId: string, deltaSteps: 1 | 3) {
    rotSeq += 1;
    setRotatingHint({ instanceId, deltaSteps, seq: rotSeq });
    if (rotateTimer !== undefined) clearTimeout(rotateTimer);
    rotateTimer = setTimeout(() => {
      rotateTimer = undefined;
      setRotatingHint(null);
    }, ROTATE_HINT_MS);
  }

  function cancelInteraction() {
    setGesture(null);
    setPickedTray(null);
    setDragTarget(NO_TARGET);
  }

  const busy = () => animating || stateNow().outcome !== "ongoing";

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  function commitEdit(next: CombatState) {
    stopAuto();
    setState(next);
    afterEdit();
  }

  function tryPlace(trayId: string, x: number, y: number, rotation: Rotation): boolean {
    const res = placePiece(stateNow(), PIECE_DEFS, trayId, x, y, rotation);
    if (!res.ok) {
      reject(res.reason);
      return false;
    }
    const pieces = res.state.player.board.pieces;
    commitEdit(res.state);
    soundEngine.playPlace();
    const placed = pieces[pieces.length - 1];
    if (placed) snapBounce(placed.instanceId);
    return true;
  }

  function tryMove(instanceId: string, toX: number, toY: number, rotation: Rotation) {
    const res = movePiece(stateNow(), PIECE_DEFS, instanceId, toX, toY, rotation);
    if (!res.ok) {
      reject(res.reason);
      return;
    }
    commitEdit(res.state);
    soundEngine.playMove();
    snapBounce(instanceId);
  }

  function tryRemove(instanceId: string) {
    const res = removePiece(stateNow(), PIECE_DEFS, instanceId);
    if (!res.ok) {
      reject(res.reason);
      return;
    }
    commitEdit(res.state);
    soundEngine.playRemove();
  }

  function tryRotate(instanceId: string, deltaSteps: 1 | 3) {
    const res = rotatePiece(stateNow(), PIECE_DEFS, instanceId, deltaSteps);
    if (!res.ok) {
      reject(res.reason);
      return;
    }
    commitEdit(res.state);
    soundEngine.playRotate();
    springRotate(instanceId, deltaSteps);
  }

  /** Rotates whatever is being carried (drag or click-pick). Returns `false` if nothing is carried. */
  function rotateCarried(delta: 1 | 3): boolean {
    const g = gestureNow();
    if (g && (g.dragging || g.source === "dock")) {
      setGesture({ ...g, rotation: addRotation(g.rotation, delta) });
      soundEngine.playRotate();
      return true;
    }
    const pick = pickNow();
    if (pick && !g) {
      setPickedTray({ ...pick, rotation: addRotation(pick.rotation, delta) });
      soundEngine.playRotate();
      return true;
    }
    return false;
  }

  function hoveredPlayerPieceNow() {
    const h = hoverNow();
    if (!h || h.kind !== "cell" || h.side !== "player") return null;
    return getBoardCellMap(stateNow().player.board, PIECE_DEFS).get(cellKey(h.x, h.y))?.piece ?? null;
  }

  function rotateCommand(delta: 1 | 3) {
    if (busy()) return;
    if (rotateCarried(delta)) return;
    if (gestureNow()) return;
    const piece = hoveredPlayerPieceNow();
    if (piece) tryRotate(piece.instanceId, delta);
  }

  function removeHovered() {
    if (busy() || gestureNow() || pickNow()) return;
    const piece = hoveredPlayerPieceNow();
    if (piece) tryRemove(piece.instanceId);
  }

  function togglePick(trayId: string, defId: string, rotation: Rotation = 0) {
    if (busy()) return;
    const cur = pickNow();
    if (cur && cur.trayId === trayId) {
      setPickedTray(null);
      soundEngine.playHover();
      return;
    }
    const def = PIECE_DEFS[defId];
    if (!def) return;
    const mana = stateNow().player.mana;
    if (def.cost > mana) {
      reject(`Not enough mana — ${def.name} costs ${def.cost}, you have ${mana}`);
      return;
    }
    exitScrub();
    setPickedTray({ trayId, defId, rotation });
    soundEngine.playPickup();
  }

  function pickSlot(index: number) {
    const item = stateNow().tray[index];
    if (item) togglePick(item.trayId, item.defId);
  }

  function undo() {
    stopAuto();
    if (busy()) return;
    const state = stateNow();
    cancelInteraction();
    if (!canUndo(state)) {
      showToast("Nothing to undo this turn", "info");
      return;
    }
    commitEdit(undoAction(state));
    soundEngine.playUndo();
  }

  function resetTurnAction() {
    stopAuto();
    if (busy()) return;
    const state = stateNow();
    cancelInteraction();
    if (!canUndo(state)) {
      showToast("Turn already pristine", "info");
      return;
    }
    commitEdit(resetTurn(state));
    soundEngine.playUndo();
  }

  function stopTickAnimation() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    animating = false;
    finishActiveTick = null;
    setAnimation(null);
  }

  function loadEncounter(index: number) {
    const enc = ENCOUNTERS[index];
    if (!enc) return;
    stopAuto();
    stopTickAnimation();
    setImpactFx(null);
    cancelInteraction();
    setHover(null);
    setLastTickRecord(null);
    setTabPeek(false);
    afterEdit();
    setEncounterIndex(index);
    setState(createCombatState(enc, PIECE_DEFS));
    soundEngine.playUndo();
  }

  function toggleSpeed() {
    setSpeed(speedNow() === 1 ? 2 : 1);
    soundEngine.playHover();
  }

  function toggleStagger() {
    setStaggered(!staggeredNow());
    soundEngine.playHover();
  }

  // -------------------------------------------------------------------------
  // ▶▶ Auto clockwork mode
  // -------------------------------------------------------------------------
  function clearAutoTimer() {
    if (autoTimer !== undefined) clearTimeout(autoTimer);
    autoTimer = undefined;
  }

  /** Pauses auto-run (no-op when it is not running). */
  function stopAuto() {
    clearAutoTimer();
    if (autoRunNow()) setAutoRun(false);
  }

  /** Called when a live tick finishes: queue the next STEP, or stop on a decided combat. */
  function scheduleAutoStep(outcome: CombatState["outcome"]) {
    if (!autoRunNow()) return;
    if (outcome !== "ongoing") {
      stopAuto();
      return;
    }
    clearAutoTimer();
    autoTimer = setTimeout(() => {
      autoTimer = undefined;
      if (autoRunNow() && !animating && stateNow().outcome === "ongoing") step();
    }, AUTO_GAP_MS);
  }

  function toggleAuto() {
    if (autoRunNow()) {
      stopAuto();
      soundEngine.playHover();
      return;
    }
    if (stateNow().outcome !== "ongoing") return;
    cancelInteraction();
    setAutoRun(true);
    soundEngine.playHover();
    // A tick already playing chains on when it finishes; otherwise start right away.
    if (!animating) step();
  }

  /** Space / STEP slab: pauses auto-run if it is running, else steps (or skips the playing tick). */
  function stepCommand() {
    if (autoRunNow()) {
      stopAuto();
      soundEngine.playHover();
      return;
    }
    step();
  }

  // -------------------------------------------------------------------------
  // Tick choreography: flow → resolve → impact (+ hit-stop on heavy hits), plus a 4th
  // `shift` beat when the tick ends with a scripted rival board change.
  // -------------------------------------------------------------------------
  /** Shake / flash the struck fighters (`Sync`: both at once; staggered: one per impact). */
  function triggerImpact(delta: TickResult["delta"], struck: Side | "both" = "both") {
    const enemy = struck !== "player";
    const player = struck !== "enemy";
    setImpactFx({
      enemyShake: enemy && delta.enemyHpDelta <= -HEAVY_HIT,
      playerShake: player && delta.playerHpDelta <= -HEAVY_HIT,
      enemyFlash: enemy && delta.enemyHpDelta < 0,
      playerFlash: player && delta.playerHpDelta < 0,
    });
    if (impactTimer !== undefined) clearTimeout(impactTimer);
    impactTimer = setTimeout(() => {
      impactTimer = undefined;
      setImpactFx(null);
    }, IMPACT_FX_MS);
  }

  function playTick(tick: TickPlayback, isReplay: boolean) {
    const sp = speedNow();
    const isStaggered = staggeredNow();
    const scriptedChanges = scriptedChangesOf(tick.events);
    const hasShift = scriptedChanges.length > 0;
    const beats = hasShift ? BEATS_4 : BEATS_3;
    const windows = staggerWindows(hasShift);
    const durationMs = isStaggered
      ? (hasShift ? STAGGER_SHIFT_TICK_MS : STAGGER_TICK_MS)[sp]
      : hasShift
        ? SHIFT_TICK_MS[sp]
        : TICK_MS[sp];

    if (isStaggered) {
      // One base phrase per side window: the rival half starts exactly where the rival window
      // does, and each half's impact cue lands on its local impact beat (≈ 0.68).
      const windowSec = ((windows.player[1] - windows.player[0]) * durationMs) / 1000;
      soundEngine.playTickBatch(toAudioEvents(tick.events), {
        timeScale: windowSec / STAGGER_RIVAL_START,
        staggered: true,
      });
    } else {
      // Same audio stretch for both choreographies: the impact (0.46 × 1040 ≈ 0.62 × 720) and the
      // `shift` cue (TICK_BEATS.shift × 2.1 ≈ 0.72 × 1040) land on their visual beats.
      soundEngine.playTickBatch(toAudioEvents(tick.events), { timeScale: AUDIO_TIME_SCALE[sp] });
    }
    if (!isReplay) {
      const outcome = tick.nextState.outcome;
      const at = (durationMs / 1000) * OUTCOME_CUE_AT;
      if (outcome === "victory") soundEngine.playVictory(at);
      else if (outcome === "defeat" || outcome === "draw") soundEngine.playDefeat(at);
    }

    // Impact marks (each fired once) and hit-stops held on heavy hits.
    const playerImpactAt = windowImpactAt(windows.player);
    const enemyImpactAt = windowImpactAt(windows.enemy);
    const impacts: Array<{ at: number; struck: Side | "both" }> = isStaggered
      ? [
          { at: playerImpactAt, struck: "enemy" },
          { at: enemyImpactAt, struck: "player" },
        ]
      : [{ at: beats.impactAt, struck: "both" }];
    const stopMs = HIT_STOP_MS[sp];
    const stops: Array<{ at: number; ms: number }> = [];
    if (isStaggered) {
      if (tick.delta.enemyHpDelta <= -HEAVY_HIT) stops.push({ at: playerImpactAt, ms: stopMs });
      if (tick.delta.playerHpDelta <= -HEAVY_HIT) stops.push({ at: enemyImpactAt, ms: stopMs });
    } else if (tick.delta.enemyHpDelta <= -HEAVY_HIT || tick.delta.playerHpDelta <= -HEAVY_HIT) {
      stops.push({ at: beats.impactAt, ms: stopMs });
    }
    const totalMs = durationMs + stops.reduce((sum, st) => sum + st.ms, 0);
    const progressAt = (elapsed: number) => {
      let held = 0;
      for (const st of stops) {
        const markMs = st.at * durationMs + held;
        if (elapsed < markMs) break;
        if (elapsed < markMs + st.ms) return st.at;
        held += st.ms;
      }
      return (elapsed - held) / durationMs;
    };

    const frameState = (progress: number): TickAnimationState => {
      const base = {
        prevState: tick.prevState,
        nextState: tick.nextState,
        events: tick.events,
        delta: tick.delta,
        progress,
        isReplay,
        hasShift,
        scriptedChanges,
      };
      if (!isStaggered) {
        return {
          ...base,
          phase: phaseFor(progress, beats),
          shiftProgress:
            beats.shiftAt === null ? 0 : clamp01((progress - beats.shiftAt) / Math.max(1e-6, 1 - beats.shiftAt)),
        };
      }
      const playerProgress = windowLocal(progress, windows.player);
      const enemyProgress = windowLocal(progress, windows.enemy);
      const inShift = windows.shiftAt !== null && progress >= windows.shiftAt;
      const playerPhase = localPhaseFor(playerProgress);
      const enemyPhase: TickAnimationPhase = inShift ? "shift" : localPhaseFor(enemyProgress);
      return {
        ...base,
        phase: inShift ? "shift" : progress < windows.enemy[0] ? playerPhase : enemyPhase,
        shiftProgress:
          windows.shiftAt === null ? 0 : clamp01((progress - windows.shiftAt) / Math.max(1e-6, 1 - windows.shiftAt)),
        staggered: true,
        playerProgress,
        enemyProgress,
        playerPhase,
        enemyPhase,
      };
    };

    const finish = () => {
      if (finishActiveTick !== finish) return;
      stopTickAnimation();
      if (!isReplay) {
        setState(tick.nextState);
        setLastTickRecord({
          turn: tick.prevState.turn,
          prevState: tick.prevState,
          nextState: tick.nextState,
          events: tick.events,
          delta: tick.delta,
        });
        scheduleAutoStep(tick.nextState.outcome);
      }
    };

    let impactsFired = 0;
    const start = performance.now();
    const frame = (now: number) => {
      const elapsed = now - start;
      if (elapsed >= totalMs) {
        finish();
        return;
      }
      const progress = clamp01(progressAt(elapsed));
      while (impactsFired < impacts.length && progress >= impacts[impactsFired].at) {
        triggerImpact(tick.delta, impacts[impactsFired].struck);
        impactsFired += 1;
      }
      setAnimation(frameState(progress));
      rafId = requestAnimationFrame(frame);
    };

    animating = true;
    finishActiveTick = finish;
    setAnimation(frameState(0));
    rafId = requestAnimationFrame(frame);
  }

  /** Space / STEP: advance one tick, or fast-forward the tick currently playing. */
  function step() {
    if (animating) {
      finishActiveTick?.();
      return;
    }
    const prevState = stateNow();
    if (prevState.outcome !== "ongoing") return;
    cancelInteraction();
    setTabPeek(false);
    afterEdit();
    const result = stepTick(prevState, PIECE_DEFS, encounter());
    playTick({ prevState, nextState: result.nextState, events: result.events, delta: result.delta }, false);
  }

  /** P / ↺ Replay: re-run the last tick's 3 beats and audio without touching combat state. */
  function replayLastTick() {
    if (animating) return;
    stopAuto();
    const rec = lastTickNow();
    if (!rec) return;
    cancelInteraction();
    exitScrub();
    playTick(rec, true);
  }

  // -------------------------------------------------------------------------
  // Gesture entry points
  // -------------------------------------------------------------------------
  function onDockPointerDown(trayId: string, defId: string, e: PointerEvent) {
    soundEngine.unlock();
    if (e.button !== 0) return;
    stopAuto();
    if (busy()) return;
    const def = PIECE_DEFS[defId];
    if (!def) return;
    const mana = stateNow().player.mana;
    if (def.cost > mana) {
      reject(`Not enough mana — ${def.name} costs ${def.cost}, you have ${mana}`);
      return;
    }
    exitScrub();
    const pick = pickNow();
    setPointer({ x: e.clientX, y: e.clientY });
    setDragTarget(NO_TARGET);
    setGesture({
      source: "dock",
      trayId,
      defId,
      rotation: pick && pick.trayId === trayId ? pick.rotation : 0,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    });
  }

  function onPlayerCellPointerDown(x: number, y: number, e: PointerEvent) {
    soundEngine.unlock();
    if (e.button !== 0) return;
    stopAuto();
    if (busy()) return;
    if (scrubActiveNow()) {
      // Clicking a projected board snaps back to the editable NOW board.
      exitScrub();
      soundEngine.playHover();
      return;
    }
    const pick = pickNow();
    if (pick) {
      if (tryPlace(pick.trayId, x, y, pick.rotation)) setPickedTray(null);
      return;
    }
    const piece = getBoardCellMap(stateNow().player.board, PIECE_DEFS).get(cellKey(x, y))?.piece;
    if (!piece) return;
    setPointer({ x: e.clientX, y: e.clientY });
    setDragTarget(NO_TARGET);
    setGesture({
      source: "board",
      instanceId: piece.instanceId,
      defId: piece.defId,
      origX: piece.x,
      origY: piece.y,
      origRotation: piece.rotation,
      rotation: piece.rotation,
      grabDx: x - piece.x,
      grabDy: y - piece.y,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    });
  }

  function onPlayerCellContextMenu(x: number, y: number, e: MouseEvent) {
    e.preventDefault();
    stopAuto();
    // Carried pieces are rotated by the window-level contextmenu listener.
    if (busy() || gestureNow() || pickNow() || scrubActiveNow()) return;
    const piece = getBoardCellMap(stateNow().player.board, PIECE_DEFS).get(cellKey(x, y))?.piece;
    if (piece) tryRotate(piece.instanceId, 3);
  }

  function finishGesture(e: PointerEvent) {
    const g = gestureNow();
    if (!g) return;
    setGesture(null);
    setDragTarget(NO_TARGET);
    if (busy()) return;

    if (g.source === "dock") {
      if (g.dragging) {
        const cell = clientPointToPlayerCell(e.clientX, e.clientY);
        if (cell) tryPlace(g.trayId, cell.x, cell.y, g.rotation);
      } else {
        togglePick(g.trayId, g.defId, g.rotation);
      }
      return;
    }

    if (!g.dragging) {
      // Crisp click on a placed piece: instant 90° CW rotate.
      tryRotate(g.instanceId, 1);
      return;
    }
    const cell = clientPointToPlayerCell(e.clientX, e.clientY);
    if (!cell) {
      // Released on the board's own rim: cancel. Anywhere else (parts bin / outside): free return.
      if (pointOverPlayerBoard(e.clientX, e.clientY)) return;
      tryRemove(g.instanceId);
      return;
    }
    const toX = cell.x - g.grabDx;
    const toY = cell.y - g.grabDy;
    if (toX === g.origX && toY === g.origY && g.rotation === g.origRotation) return;
    tryMove(g.instanceId, toX, toY, g.rotation);
  }

  function handleEscape() {
    if (autoRunNow()) {
      stopAuto();
      soundEngine.playHover();
      return;
    }
    if (helpOpenNow()) {
      setHelpOpen(false);
      return;
    }
    if (gestureNow() || pickNow()) {
      cancelInteraction();
      soundEngine.playHover();
      return;
    }
    if (pinnedScrubNow() !== 0 || hoverScrubNow() !== null || pinnedProvNow()) {
      exitScrub();
      clearProvenance();
      soundEngine.playHover();
    }
  }

  // -------------------------------------------------------------------------
  // Time Spine callbacks
  // -------------------------------------------------------------------------
  function onScrubHover(stepValue: ScrubStep | null) {
    if (animating || gestureNow() || pickNow()) return;
    setHoverScrub(stepValue);
  }

  function onScrubPin(stepValue: ScrubStep) {
    if (animating || gestureNow() || pickNow()) return;
    const next: ScrubStep = pinnedScrubNow() === stepValue ? 0 : stepValue;
    setPinnedScrub(next);
    // Clicking also commits the hover so leaving the row keeps the choice.
    setHoverScrub(null);
    soundEngine.playHover();
  }

  function onChipPin(chip: OutcomeChip) {
    const cur = pinnedProvNow();
    setPinnedProv(cur && cur.key === chip.key ? null : chip);
    soundEngine.playHover();
  }

  // -------------------------------------------------------------------------
  // Global listeners
  // -------------------------------------------------------------------------
  onSettled(() => {
    const onPointerMove = (e: PointerEvent) => {
      const g = gestureNow();
      if (!g) {
        if (pickNow()) setPointer({ x: e.clientX, y: e.clientY });
        return;
      }
      if (!g.dragging) {
        const dist = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
        const threshold = g.source === "dock" ? DOCK_DRAG_THRESHOLD : BOARD_DRAG_THRESHOLD;
        if (dist <= threshold || busy()) return;
        if (g.source === "dock") setPickedTray(null);
        exitScrub();
        setGesture({ ...g, dragging: true });
        soundEngine.playPickup();
      }
      setPointer({ x: e.clientX, y: e.clientY });
      updateDragTarget(e.clientX, e.clientY);
    };
    const onPointerUp = (e: PointerEvent) => {
      // Releasing a secondary button mid-drag must not drop the carried piece.
      if (e.button !== 0) return;
      finishGesture(e);
    };
    const onPointerCancel = () => {
      setGesture(null);
      setDragTarget(NO_TARGET);
    };
    const onPointerDown = () => {
      soundEngine.unlock();
    };
    const onContextMenu = (e: MouseEvent) => {
      if (gestureNow()?.dragging || pickNow()) {
        e.preventDefault();
        if (!busy()) rotateCarried(1);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      soundEngine.unlock();
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;

      const key = e.key;
      if (key === "?") {
        e.preventDefault();
        setHelpOpen(!helpOpenNow());
        return;
      }
      if (key === "Escape") {
        e.preventDefault();
        handleEscape();
        return;
      }
      const isSpace = key === " " || e.code === "Space";
      if (helpOpenNow()) {
        if (isSpace || key === "Tab") e.preventDefault();
        return;
      }
      if (key === "Tab") {
        e.preventDefault();
        if (!e.repeat && !gestureNow() && !pickNow()) setTabPeek(true);
        return;
      }
      if (isSpace) {
        e.preventDefault();
        if (e.repeat) return;
        stepCommand();
        return;
      }
      const lower = key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && lower === "z") {
        e.preventDefault();
        if (!e.repeat) undo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;

      switch (lower) {
        case "p":
          replayLastTick();
          return;
        case "a":
          toggleAuto();
          return;
        case "r":
          rotateCommand(1);
          return;
        case "q":
          rotateCommand(3);
          return;
        case "delete":
        case "backspace":
          e.preventDefault();
          removeHovered();
          return;
        case "z":
          undo();
          return;
        case "x":
          resetTurnAction();
          return;
        default:
          if (/^[1-8]$/.test(key)) {
            const slot = Number(key) - 1;
            if (slot < DOCK_HOTKEY_SLOTS && !gestureNow()) pickSlot(slot);
          }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Tab") setTabPeek(false);
      // Stop Space from also "clicking" a focused button on release.
      if (e.key === " " || e.code === "Space") e.preventDefault();
    };
    const onBlur = () => {
      setTabPeek(false);
      setGesture(null);
      setDragTarget(NO_TARGET);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      if (rafId) cancelAnimationFrame(rafId);
      for (const t of [toastTimer, snapTimer, rotateTimer, impactTimer, autoTimer]) {
        if (t !== undefined) clearTimeout(t);
      }
    };
  });

  // -------------------------------------------------------------------------
  // View
  // -------------------------------------------------------------------------
  const shownBoard = (side: Side): BoardState => {
    const anim = animation();
    if (anim) return anim.prevState[side].board;
    return (projectedState() ?? combatState())[side].board;
  };
  const hiddenInstanceId = createMemo(() => {
    const g = gesture();
    return g && g.source === "board" && g.dragging ? g.instanceId : null;
  });
  const lastEvents = () => (isScrubbing() ? undefined : lastTickRecord()?.events);
  const busHoverColumn = () =>
    isDragging() ? (dragTarget().cell?.x ?? null) : (playerHoverCell()?.x ?? enemyHoverCell()?.x ?? null);
  const draggingTrayId = createMemo(() => {
    const g = gesture();
    return g && g.source === "dock" && g.dragging ? g.trayId : null;
  });
  const carriedRotation = createMemo<Rotation>(() => {
    const g = gesture();
    if (g && g.source === "dock") return g.rotation;
    return pickedTray()?.rotation ?? 0;
  });

  return (
    <div class="workbench">
      <header class="topbar">
        <div class="topbar-brand">
          <span class="topbar-mark" aria-hidden="true" />
          <h1 class="topbar-title">Live Circuit</h1>
        </div>
        <nav class="encounter-tabs" aria-label="Rivals">
          <For each={ENCOUNTERS} keyed={(enc) => enc.id}>
            {(enc, i) => (
              <button
                type="button"
                class={["encounter-tab", { "encounter-tab--active": encounterIndex() === i() }]}
                title={enc().subtitle}
                aria-current={encounterIndex() === i() ? "page" : undefined}
                onClick={() => loadEncounter(i())}
              >
                {enc().name}
              </button>
            )}
          </For>
        </nav>
        <div class="topbar-actions">
          <button
            type="button"
            class="icon-btn"
            title="Restart rival"
            aria-label="Restart rival"
            onClick={() => loadEncounter(encounterIndex())}
          >
            ↺
          </button>
          <button
            type="button"
            class={["icon-btn", { "icon-btn--active": muted() }]}
            title={muted() ? "Unmute" : "Mute"}
            aria-label={muted() ? "Unmute" : "Mute"}
            onClick={() => setMuted(soundEngine.toggleMute())}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M2.5 6h2.5l3.5-3v10l-3.5-3H2.5z" fill="currentColor" />
              <Show
                when={muted()}
                fallback={
                  <path
                    d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.6a6 6 0 0 1 0 8.8"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                }
              >
                <path d="M11 6l3.5 4M14.5 6L11 10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </Show>
            </svg>
          </button>
          <button
            type="button"
            class={["icon-btn", { "icon-btn--active": helpOpen() }]}
            title="Quick reference (?)"
            aria-label="Quick reference"
            onClick={() => setHelpOpen(!helpOpenNow())}
          >
            ?
          </button>
        </div>
      </header>

      <main class="workspace">
        {/* Col 1 — Left Parts Bin */}
        <PieceDock
          tray={liveState().tray}
          pieceDefs={PIECE_DEFS}
          mana={liveState().player.mana}
          maxMana={liveState().player.maxMana}
          previewCost={manaPreviewCost()}
          pickedTrayId={pickedTray()?.trayId ?? null}
          draggingTrayId={draggingTrayId()}
          carriedRotation={carriedRotation()}
          removeZone={isBoardDrag()}
          removeCost={dragRemoveCost()}
          locked={locked()}
          onItemPointerDown={(trayId, defId, e) => onDockPointerDown(trayId, defId, e)}
          onItemHover={(info: DockHoverInfo | null) => {
            if (info) {
              setHover({ kind: "dock", trayId: info.trayId, defId: info.defId, rect: info.rect });
              return;
            }
            const h = hoverNow();
            if (h && h.kind === "dock") setHover(null);
          }}
        />

        {/* Col 2 — Arena */}
        <section class="arena-column" aria-label="Arena">
          <div
            class="arena-inner"
            style={{
              "--board-cols": String(encounter().boardWidth),
              "--board-rows": String(encounter().boardHeight),
            }}
          >
            <FighterStrip
              variant="rival"
              name={encounter().name}
              turnLabel={rivalTurnLabel()}
              hp={viewState().enemy.hp}
              maxHp={viewState().enemy.maxHp}
              lastLoss={lastLoss().enemy}
              previewLoss={previewLoss().enemy}
              shield={shieldBanners().enemy}
              flash={impactFx()?.enemyFlash ?? false}
              provenanceTone={fighterProvTone("enemy")}
            />

            <div
              class={[
                "board-mat",
                "board-mat--rival",
                { "board-mat--shake": enemyShake(), "board-mat--forecast": isScrubbing() },
              ]}
            >
              <div
                class="board-svg-wrap"
                ref={(el) => {
                  enemyWrapEl = el;
                }}
              >
                <PcbBoard
                  side="enemy"
                  board={shownBoard("enemy")}
                  pieceDefs={PIECE_DEFS}
                  hoveredInstanceId={isCarrying() || isScrubbing() ? null : hoveredEnemyPieceId()}
                  hoveredCell={isCarrying() ? null : enemyHoverCell()}
                  nextTickPreview={previewTick()}
                  lastTickEvents={lastEvents()}
                  highlightedCells={provHighlightActive() ? focusedProv()!.enemyCells : null}
                  isForecastScrub={isScrubbing()}
                  animation={animation()}
                  shieldBanner={shieldBanners().enemy}
                  showRotateAffordance={false}
                  onCellPointerDown={(_x, _y, e) => {
                    if (e.button !== 0) return;
                    stopAuto();
                    if (scrubActiveNow()) exitScrub();
                  }}
                  onCellPointerEnter={(x, y) => setHover({ kind: "cell", side: "enemy", x, y })}
                  onBoardLeave={() => {
                    const h = hoverNow();
                    if (h && h.kind === "cell" && h.side === "enemy") setHover(null);
                  }}
                />
              </div>
            </div>

            <div class="bus-strip">
              <EngagementBus
                width={combatState().player.board.width}
                nextTickPreview={previewTick()}
                animation={animation()}
                hoveredColumn={busHoverColumn()}
                highlightedColumns={focusedProv()?.columns ?? null}
                scriptedColumn={isScrubbing() ? null : scriptedColumn()}
              />
            </div>

            <div
              class={[
                "board-mat",
                "board-mat--player",
                { "board-mat--shake": playerShake(), "board-mat--forecast": isScrubbing() },
              ]}
            >
              <Show when={isScrubbing()}>
                <div class="forecast-banner" title="Forecast · click the board to edit">
                  +{scrubStep()} · {turnTag(viewState().turn)}→{turnTag(viewState().turn + 1)}
                </div>
              </Show>
              <div
                class="board-svg-wrap"
                ref={(el) => {
                  playerWrapEl = el;
                }}
              >
                <PcbBoard
                  side="player"
                  board={shownBoard("player")}
                  pieceDefs={PIECE_DEFS}
                  hoveredInstanceId={isCarrying() || isScrubbing() ? null : hoveredPlayerPieceId()}
                  hiddenInstanceId={hiddenInstanceId()}
                  justPlacedId={justPlacedId()}
                  rotatingHint={rotatingHint()}
                  hoveredCell={isDragging() ? dragTarget().cell : playerHoverCell()}
                  ghostFootprint={hypothetical().ghost}
                  nextTickPreview={previewTick()}
                  lastTickEvents={lastEvents()}
                  highlightedCells={provHighlightActive() ? focusedProv()!.playerCells : null}
                  isForecastScrub={isScrubbing()}
                  animation={animation()}
                  shieldBanner={shieldBanners().player}
                  showRotateAffordance={!locked()}
                  onCellPointerDown={(x, y, e) => onPlayerCellPointerDown(x, y, e)}
                  onCellPointerEnter={(x, y) => setHover({ kind: "cell", side: "player", x, y })}
                  onCellContextMenu={(x, y, e) => onPlayerCellContextMenu(x, y, e)}
                  onBoardLeave={() => {
                    const h = hoverNow();
                    if (h && h.kind === "cell" && h.side === "player") setHover(null);
                  }}
                />
              </div>
            </div>

            <FighterStrip
              variant="player"
              name="You"
              hp={viewState().player.hp}
              maxHp={viewState().player.maxHp}
              lastLoss={lastLoss().player}
              previewLoss={previewLoss().player}
              shield={shieldBanners().player}
              flash={impactFx()?.playerFlash ?? false}
              provenanceTone={fighterProvTone("player")}
            />
          </div>
        </section>

        {/* Col 3 — Time Spine + fixed transport */}
        <aside class="time-rail" aria-label="Time spine">
          <TimeSpine
            lastTickRecord={lastTickRecord()}
            baseState={hypothetical().base}
            forecast={forecast()}
            pieceDefs={PIECE_DEFS}
            scriptedEvents={encounter().scriptedEvents}
            scrubStep={scrubStep()}
            pinnedScrub={pinnedScrub()}
            canReplay={canReplay()}
            focusedKey={hoverProv()?.key ?? null}
            pinnedKey={pinnedProv()?.key ?? null}
            onReplay={() => replayLastTick()}
            onScrubHover={(s) => onScrubHover(s)}
            onScrubPin={(s) => onScrubPin(s)}
            onChipHover={(chip) => setHoverProv(chip)}
            onChipPin={(chip) => onChipPin(chip)}
          />

          <div class="transport-dock">
            <div class="transport-aux">
              <button
                type="button"
                class="aux-btn"
                disabled={locked() || !canUndo(combatState())}
                title="Undo last action (Z) · free"
                onClick={() => undo()}
              >
                Undo <span class="kbd">Z</span>
              </button>
              <button
                type="button"
                class="aux-btn"
                disabled={locked() || !canUndo(combatState())}
                title="Reset this turn (X) · free"
                onClick={() => resetTurnAction()}
              >
                Reset <span class="kbd">X</span>
              </button>
              <button
                type="button"
                class={["aux-btn", "speed-btn", { "speed-btn--fast": speed() === 2 }]}
                title={`Tick speed: ${(staggered() ? STAGGER_TICK_MS : TICK_MS)[speed()]} ms`}
                aria-label={`Tick speed ${speed()}×`}
                onClick={() => toggleSpeed()}
              >
                {speed()}×
              </button>
              <button
                type="button"
                class={["aux-btn", "speed-btn", { "aux-btn--active": !staggered() }]}
                title={staggered() ? "Staggered: you, then rival · click for Sync" : "Sync: both at once · click for Staggered"}
                aria-label={staggered() ? "Staggered turns" : "Synchronized turns"}
                aria-pressed={staggered() ? "false" : "true"}
                onClick={() => toggleStagger()}
              >
                {staggered() ? "Stag" : "Sync"}
              </button>
            </div>
            <div class="transport-step-row">
              <button
                type="button"
                class="step-slab"
                disabled={!isAnimating() && combatState().outcome !== "ongoing"}
                title={autoRun() ? "Pause auto-run (Space)" : isAnimating() ? "Skip animation (Space)" : "Advance one tick (Space)"}
                onClick={() => stepCommand()}
              >
                <span class="step-slab-label">
                  {autoRun() ? "❚❚ Pause" : isAnimating() ? (isReplaying() ? "↺ Skip" : "▶▶ Skip") : "▶ Step"}
                </span>
                <span class="step-slab-kbd">Space</span>
              </button>
              <button
                type="button"
                class={["auto-btn", { "auto-btn--running": autoRun() }]}
                disabled={!autoRun() && combatState().outcome !== "ongoing"}
                title={autoRun() ? "Pause auto-run (A)" : "Auto-run ticks (A)"}
                aria-label={autoRun() ? "Pause auto-run" : "Auto-run"}
                aria-pressed={autoRun() ? "true" : "false"}
                onClick={() => toggleAuto()}
              >
                <span class="auto-btn-dot" aria-hidden="true" />
                ▶▶
              </button>
            </div>
          </div>
        </aside>
      </main>

      <Show when={dragGhost()}>
        {(gh) => (
          <div
            class={["drag-ghost", { "drag-ghost--invalid": gh().invalid }]}
            style={{
              transform: `translate(${pointer().x - GHOST_SIZE / 2}px, ${pointer().y - GHOST_SIZE / 2}px) scale(${gh().overCell ? 0.84 : 1})`,
              opacity: gh().overCell ? 0.24 : 1,
            }}
          >
            <PieceMiniSvg def={gh().def} rotation={gh().rotation} size={GHOST_SIZE} />
          </div>
        )}
      </Show>

      <FloatingTooltip content={tooltip()?.content ?? null} anchor={tooltip()?.anchor ?? null} placement="side" />

      <Show when={showOutcome()}>
        <div class="outcome-overlay">
          <div
            class={[
              "outcome-card",
              combatState().outcome === "victory"
                ? "outcome-card--victory"
                : combatState().outcome === "defeat"
                  ? "outcome-card--defeat"
                  : "outcome-card--draw",
            ]}
            role="dialog"
            aria-label="Combat outcome"
          >
            <span class="badge badge--accent">{encounter().name}</span>
            <Switch>
              <Match when={combatState().outcome === "victory"}>
                <h2 class="outcome-title">Victory</h2>
                <p class="outcome-sub">Rival board offline.</p>
              </Match>
              <Match when={combatState().outcome === "defeat"}>
                <h2 class="outcome-title">Defeat</h2>
                <p class="outcome-sub">Your board went dark.</p>
              </Match>
              <Match when={combatState().outcome === "draw"}>
                <h2 class="outcome-title">Draw</h2>
                <p class="outcome-sub">Both boards burned out on the same beat.</p>
              </Match>
            </Switch>
            <p class="outcome-sub">
              {combatState().turn - 1} tick{combatState().turn - 1 === 1 ? "" : "s"} · You{" "}
              {Math.max(0, combatState().player.hp)} HP · Rival {Math.max(0, combatState().enemy.hp)} HP
            </p>
            <div class="outcome-actions">
              <button type="button" class="btn" onClick={() => loadEncounter(encounterIndex())}>
                ↺ Restart
              </button>
              <Show when={!isLastEncounter()}>
                <button type="button" class="btn btn--primary" onClick={() => loadEncounter(encounterIndex() + 1)}>
                  Next Rival ▶
                </button>
              </Show>
            </div>
          </div>
        </div>
      </Show>

      <Show when={helpOpen()}>
        <HelpModal onClose={() => setHelpOpen(false)} />
      </Show>

      <Show when={toast()}>
        {(t) => <div class={["toast", { "toast--info": t().tone === "info" }]}>{t().text}</div>}
      </Show>
    </div>
  );
}
