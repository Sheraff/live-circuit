import { createMemo, createSignal, For, lazy, Loading, onSettled, Show } from "solid-js";
import { soundEngine } from "./audio/soundEngine";
import type { AudioEventLike } from "./audio/soundEngine";
import {
  ARC1_ENCOUNTERS,
  CAMPAIGN_ARCS,
  ENCOUNTERS_BY_ID,
  LEGACY_TEST_ENCOUNTERS,
  PIECE_DEFS,
  PROTOTYPE_ENCOUNTERS,
  WORKBENCH,
} from "./content";
import {
  addRotation,
  canMovePiece,
  canPlacePiece,
  canRemovePiece,
  canRotatePiece,
  canUndo,
  cellKey,
  clearEncounterState,
  createCombatState,
  flipPiece,
  flipPose,
  getBoardCellMap,
  isPoseEquivalent,
  loadEncounterState,
  loadLastEncounterId,
  movePiece,
  placePiece,
  removePiece,
  resetTurn,
  rotatePiece,
  saveEncounterState,
  saveLastEncounterId,
  simulateAhead,
  stepTick,
  suggestSmartPose,
  undoAction,
} from "./engine";
import type {
  BoardState,
  CombatState,
  EncounterDefinition,
  PieceDefinition,
  Rotation,
  ScriptedChange,
  Side,
  TickDelta,
  TickEvent,
  TickResult,
} from "./engine";
import type { Board3DHostApi } from "./ui/board3d/Board3DStage";
import { CampaignModal } from "./ui/CampaignModal";
import { EngagementBus } from "./ui/EngagementBus";
import { boardPieceTooltip, dockPieceTooltip, FloatingTooltip } from "./ui/FloatingTooltip";
import type { TooltipAnchor, TooltipContent } from "./ui/FloatingTooltip";
import { HelpModal } from "./ui/HelpModal";
import { PcbBoard } from "./ui/PcbBoard";
import { DOCK_HOTKEY_SLOTS, PieceDock } from "./ui/PieceDock";
import type { DockHoverInfo } from "./ui/PieceDock";
import { PieceMiniSvg } from "./ui/PieceMiniSvg";
import { cellOrigin, CELL_SIZE, clamp01, computeBoardSeams, computePoweredCells, svgPointToCell } from "./ui/svgHelpers";
import { computeScrubTrails, scriptColumn, scriptShortLabel, TimeSpine, turnTag } from "./ui/TimeSpine";
import type { OutcomeChip, ScrubStep } from "./ui/TimeSpine";
import { offensePhaseReached, phaseReached } from "./ui/uiTypes";
import type {
  GhostFootprint,
  LastTickRecord,
  OrbBreadcrumbTrail,
  RotatingHint,
  ShieldBanner,
  TickAnimationPhase,
  TickAnimationState,
} from "./ui/uiTypes";

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

/** Length (ms) of each engine-order beat (1× speed). Beats with no events are skipped. */
const PHASE_MS: Record<TickAnimationPhase, number> = {
  flow: 250,
  shields: 240,
  offense_player: 290,
  offense_rival: 290,
  machine: 220,
  shift: 1380,
};
/** Lone `flow` beat used when a tick has nothing at all to animate. */
const EMPTY_TICK_MS = 180;
/** Hit-stop held at the start of a heavy offense impact. */
const HIT_STOP_MS = 45;
/** `▶▶ Auto` / victory lap: pause between the end of one tick and the next. */
const AUTO_GAP_MS = 180;
/** Beat between the deciding tick and the first post-game Watch tick. */
const VICTORY_LAP_DELAY_MS = 350;

/** One engine-order beat: `[start, end)` in normalized tick progress. */
interface PhaseSpan {
  phase: TickAnimationPhase;
  start: number;
  end: number;
}

/** Dynamic per-tick beat timeline (only beats that have something to show). */
interface PhaseTimeline {
  spans: readonly PhaseSpan[];
  durationMs: number;
  windows: Partial<Record<TickAnimationPhase, { start: number; end: number }>>;
  /** Absolute start (ms) of every included beat, for the audio scheduler. */
  startsMs: Partial<Record<TickAnimationPhase, number>>;
}

const FLOW_EVENT_TYPES: ReadonlySet<TickEvent["type"]> = new Set([
  "orb_move",
  "split",
  "orb_spill",
  "orb_clash",
  "orb_blocked",
  "alt_flip",
  "skim",
  "sync_release",
]);
const MACHINE_EVENT_TYPES: ReadonlySet<TickEvent["type"]> = new Set([
  "transform",
  "accumulate_charge",
  "accumulate_release",
  "produce",
  "mana_gain",
  "portal_warp",
  "wrapper_echo",
  "harmonic_resonate",
  "shuttle_slide",
  "combine",
]);

/** Side whose offense fires `ev` (`damage` / `slow_hit` / `slow_miss`), else `null`. */
function offenseSource(ev: TickEvent): Side | null {
  if (ev.type === "damage" || ev.type === "slow_hit" || ev.type === "slow_miss") return ev.sourceSide;
  return null;
}

/** Engine-order beats this tick actually needs (zero dead air, always staggered). */
function includedPhases(events: readonly TickEvent[]): TickAnimationPhase[] {
  let flow = false;
  let shields = false;
  let playerOffense = false;
  let rivalOffense = false;
  let machine = false;
  let shift = false;
  for (const ev of events) {
    if (FLOW_EVENT_TYPES.has(ev.type)) flow = true;
    else if (ev.type === "shield") shields = true;
    else if (MACHINE_EVENT_TYPES.has(ev.type)) machine = true;
    else if (ev.type === "script_event" && (ev.actions?.length ?? 0) > 0) shift = true;
    const src = offenseSource(ev);
    if (src === "player") playerOffense = true;
    else if (src === "enemy") rivalOffense = true;
  }
  const out: TickAnimationPhase[] = [];
  if (flow) out.push("flow");
  if (shields) out.push("shields");
  if (playerOffense) out.push("offense_player");
  if (rivalOffense) out.push("offense_rival");
  if (machine) out.push("machine");
  if (shift) out.push("shift");
  return out;
}

function buildPhaseTimeline(events: readonly TickEvent[]): PhaseTimeline {
  const phases = includedPhases(events);
  const beats: Array<{ phase: TickAnimationPhase; ms: number }> =
    phases.length > 0
      ? phases.map((phase) => ({ phase, ms: PHASE_MS[phase] }))
      : [{ phase: "flow", ms: EMPTY_TICK_MS }];
  const durationMs = beats.reduce((sum, b) => sum + b.ms, 0);
  const spans: PhaseSpan[] = [];
  const windows: PhaseTimeline["windows"] = {};
  const startsMs: PhaseTimeline["startsMs"] = {};
  let cursor = 0;
  beats.forEach((b, i) => {
    const start = cursor / durationMs;
    cursor += b.ms;
    const end = i === beats.length - 1 ? 1 : cursor / durationMs;
    spans.push({ phase: b.phase, start, end });
    windows[b.phase] = { start, end };
    startsMs[b.phase] = cursor - b.ms;
  });
  return { spans, durationMs, windows, startsMs };
}

/** Active beat and its normalized local progress at global `progress`. */
function phaseAt(schedule: readonly PhaseSpan[], progress: number): { phase: TickAnimationPhase; phaseProgress: number } {
  let span = schedule[0];
  for (const s of schedule) {
    if (progress >= s.start) span = s;
  }
  return { phase: span.phase, phaseProgress: clamp01((progress - span.start) / Math.max(1e-6, span.end - span.start)) };
}

function phaseStart(schedule: readonly PhaseSpan[], phase: TickAnimationPhase): number | null {
  return schedule.find((s) => s.phase === phase)?.start ?? null;
}

const HEAVY_HIT = 4;
const OUTCOME_CUE_AT = 0.92;
const IMPACT_FX_MS = 260;
const TOAST_MS = 1700;
const SNAP_MS = 220;
const ROTATE_HINT_MS = 160;
const FLIP_HINT_MS = 190;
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
  flipped: boolean;
  manualPoseOverride: boolean;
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
  origFlipped: boolean;
  rotation: Rotation;
  flipped: boolean;
  manualPoseOverride: boolean;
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
  flipped: boolean;
  manualPoseOverride: boolean;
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
  const seenCryoShots = new Set<string>();
  const out: AudioEventLike[] = [];
  for (const ev of events) {
    switch (ev.type) {
      case "damage":
        out.push({ type: "damage", hpLoss: ev.hpLoss, blocked: ev.blocked, isPlayerHit: ev.targetSide === "player" });
        break;
      case "slow_hit": {
        const shotKey = `${ev.sourceSide}:${ev.fromX}:${ev.fromY}`;
        if (!seenCryoShots.has(shotKey)) {
          seenCryoShots.add(shotKey);
          out.push({ type: "slow", hit: true, side: ev.sourceSide });
        }
        break;
      }
      case "slow_miss":
        out.push({ type: "slow", hit: false, side: ev.sourceSide });
        break;
      case "orb_blocked":
        out.push({ type: "orb_blocked", value: ev.value, side: ev.side });
        break;
      case "split":
        out.push({ type: "split", value: ev.inputValue, side: ev.side });
        break;
      case "alt_flip":
        out.push({ type: "alt_flip", side: ev.side });
        break;
      case "mana_gain":
        out.push({ type: "mana_gain", amount: ev.amount, value: ev.orbValue, side: ev.side });
        break;
      case "portal_warp":
        out.push({ type: "portal_warp", value: ev.value, side: ev.side });
        break;
      case "wrapper_echo":
        out.push({ type: "wrapper_echo", value: ev.value, side: ev.side });
        break;
      case "shuttle_slide":
        out.push({ type: "shuttle_slide", toValue: ev.toValue, value: ev.toValue, side: ev.side });
        break;
      case "harmonic_resonate":
        if (ev.cells.length > 0) {
          out.push({
            type: "transform",
            toValue: ev.cells[0].toValue,
            value: ev.cells[0].toValue,
            side: ev.side,
          });
        }
        break;
      case "skim":
        out.push({ type: "skim", value: ev.inputValue, side: ev.side });
        break;
      case "combine":
        out.push({ type: "combine", outputValue: ev.outputValue, value: ev.outputValue, side: ev.side });
        break;
      case "sync_release":
        out.push({ type: "sync_release", side: ev.side });
        break;
      default:
        out.push(ev);
        break;
    }
  }
  return out;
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

function poseChangesOnFlip(def: PieceDefinition, rotation: Rotation, flipped: boolean): boolean {
  const next = flipPose(rotation, flipped);
  return !isPoseEquivalent(def, rotation, flipped, next.rotation, next.flipped);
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
  /** Sandbox immortality: readout shows `∞`, bar stays full, but `−N` badges still report hits. */
  infiniteHp?: boolean;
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
  const infinite = () => props.infiniteHp === true;
  const preview = () => (infinite() ? Math.max(0, props.previewLoss) : Math.min(hp(), Math.max(0, props.previewLoss)));
  const last = () =>
    infinite() ? Math.max(0, props.lastLoss) : Math.max(0, Math.min(props.lastLoss, props.maxHp - hp()));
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
              class={[
                "shield-tag",
                {
                  "shield-tag--preview": sh().mode === "preview",
                  "shield-tag--unused": sh().mode === "preview" && sh().blocked <= 0,
                },
              ]}
              title={
                sh().blocked > 0
                  ? `Shield ${sh().amount} · blocks ${sh().blocked} of ${sh().incomingRaw}`
                  : `Shield ${sh().amount} · nothing to block`
              }
            >
              {sh().mode === "live" || sh().blocked > 0 ? `⛨ ${sh().amount}` : `⛨ ${sh().amount} ⊘`}
            </span>
          )}
        </Show>
      </span>
      <span class="fighter-hp-readout">
        <Show when={!infinite()} fallback={<span class="fighter-hp-num" title="Infinite HP">∞</span>}>
          <span class="fighter-hp-num">{hp()}</span>
          <span class="fighter-hp-max">/{props.maxHp}</span>
        </Show>
      </span>
    </div>
  );
  const track = () => (
    <div class="hp-track" title={infinite() ? "Infinite HP" : `${hp()} / ${props.maxHp} HP`}>
      <div
        class={["hp-fill", `hp-fill--${props.variant}`, { "hp-fill--flash": props.flash }]}
        style={{ width: infinite() ? "100%" : pct(hp()) }}
      />
      <Show when={!infinite() && last() > 0}>
        <div class="hp-last-loss" style={{ left: pct(hp()), width: pct(last()) }} />
      </Show>
      <Show when={!infinite() && preview() > 0}>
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

const COMPLETED_STORAGE_KEY = "live-circuit:completed-v1";
const VIEW_MODE_STORAGE_KEY = "live-circuit:view-mode-v1";

/** Center stage: the 2D PCB boards (default) or the 3D board (three.js, in its own lazy chunk). */
type ViewMode = "2d" | "3d";

/** Code-split: 2D players never download three.js or the 3D tile assets. */
const Board3DStage = lazy(() => import("./ui/board3d/Board3DStage"));

function loadViewMode(): ViewMode {
  try {
    const param = new URLSearchParams(window.location.search).get("view");
    if (param === "2d" || param === "3d") return param;
    return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "3d" ? "3d" : "2d";
  } catch {
    return "2d";
  }
}

function saveViewMode(mode: ViewMode): void {
  try {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors (private browsing, quota, etc.)
  }
}

function loadCompletedIds(): ReadonlySet<string> {
  try {
    const raw = window.localStorage.getItem(COMPLETED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === "string"));
  } catch {
    return new Set();
  }
}

function saveCompletedIds(ids: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(COMPLETED_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Ignore storage errors (private browsing, quota, etc.)
  }
}

function resolveInitialEncounter(): EncounterDefinition {
  try {
    const param = new URLSearchParams(window.location.search).get("level");
    if (param && Object.prototype.hasOwnProperty.call(ENCOUNTERS_BY_ID, param)) {
      return ENCOUNTERS_BY_ID[param];
    }
  } catch {
    // Fallback cleanly outside a browser URL context
  }
  const lastId = loadLastEncounterId();
  if (lastId && Object.prototype.hasOwnProperty.call(ENCOUNTERS_BY_ID, lastId)) {
    return ENCOUNTERS_BY_ID[lastId];
  }
  return ARC1_ENCOUNTERS[0];
}

interface EncounterNav {
  prevId: string | null;
  nextId: string | null;
  prefix: string;
  title: string;
  isSandbox: boolean;
}

function describeEncounterNav(enc: EncounterDefinition): EncounterNav {
  for (const arc of CAMPAIGN_ARCS) {
    const idx = arc.levels.findIndex((e) => e.id === enc.id);
    if (idx !== -1) {
      const num = String(idx + 1).padStart(2, "0");
      const total = String(arc.levels.length).padStart(2, "0");
      return {
        prevId: idx > 0 ? arc.levels[idx - 1].id : null,
        nextId: idx + 1 < arc.levels.length ? arc.levels[idx + 1].id : null,
        prefix: `ARC ${arc.index} · ${num}/${total}`,
        title: enc.name,
        isSandbox: false,
      };
    }
  }
  const protoIdx = PROTOTYPE_ENCOUNTERS.findIndex((e) => e.id === enc.id);
  if (protoIdx !== -1) {
    return {
      prevId: protoIdx > 0 ? PROTOTYPE_ENCOUNTERS[protoIdx - 1].id : null,
      nextId: protoIdx + 1 < PROTOTYPE_ENCOUNTERS.length ? PROTOTYPE_ENCOUNTERS[protoIdx + 1].id : null,
      prefix: `PROTO ${protoIdx + 1}/${PROTOTYPE_ENCOUNTERS.length}`,
      title: enc.name,
      isSandbox: false,
    };
  }
  const legacyIdx = LEGACY_TEST_ENCOUNTERS.findIndex((e) => e.id === enc.id);
  if (legacyIdx !== -1) {
    return {
      prevId: legacyIdx > 0 ? LEGACY_TEST_ENCOUNTERS[legacyIdx - 1].id : null,
      nextId: legacyIdx + 1 < LEGACY_TEST_ENCOUNTERS.length ? LEGACY_TEST_ENCOUNTERS[legacyIdx + 1].id : null,
      prefix: "TEST LAB",
      title: enc.name,
      isSandbox: false,
    };
  }
  return {
    prevId: null,
    nextId: null,
    prefix: enc.name.toUpperCase(),
    title: "",
    isSandbox: true,
  };
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export function App() {
  // -------------------------------------------------------------------------
  // Core state
  // -------------------------------------------------------------------------
  const initialEncounter = resolveInitialEncounter();
  const initialLoaded = loadEncounterState(initialEncounter, PIECE_DEFS);
  const initialCombatState = initialLoaded?.state ?? createCombatState(initialEncounter, PIECE_DEFS);
  const initialHintCount = initialLoaded ? Math.max(1, initialLoaded.revealedHintCount) : 1;
  const [encounterId, encounterIdNow, setEncounterId] = createMirror<string>(initialEncounter.id);
  const [lastNonSandboxId, lastNonSandboxIdNow, setLastNonSandboxId] = createMirror<string>(
    initialEncounter.isSandbox ? ARC1_ENCOUNTERS[0].id : initialEncounter.id,
  );
  const encounter = createMemo<EncounterDefinition>(() => ENCOUNTERS_BY_ID[encounterId()] ?? ARC1_ENCOUNTERS[0]);
  const encounterNav = createMemo<EncounterNav>(() => describeEncounterNav(encounter()));
  const [completedIds, setCompletedIds] = createSignal<ReadonlySet<string>>(loadCompletedIds());
  const [combatState, stateNow, setState] = createMirror<CombatState>(initialCombatState);
  const [animation, setAnimation] = createSignal<TickAnimationState | null>(null);
  const [lastTickRecord, lastTickNow, setLastTickRecord] = createMirror<LastTickRecord | null>(null);
  /** `▶▶ Auto` clockwork mode: keeps stepping until paused or the combat ends. */
  const [autoRun, autoRunNow, setAutoRun] = createMirror(false);
  /** Opus-Magnum-style victory lap: the finished machine keeps running (`freeRun`) with muffled audio. */
  const [victoryLap, victoryLapNow, setVictoryLap] = createMirror(false);
  /** Victory-lap autoplay paused from the outcome banner. */
  const [lapPaused, lapPausedNow, setLapPaused] = createMirror(false);
  let animating = false;
  let finishActiveTick: (() => void) | null = null;
  /** Target state of a normal (non-replay, non-freeRun) tick currently animating, so leaving mid-tick doesn't drop it. */
  let pendingTickState: CombatState | null = null;
  /** Exact deciding-tick state once combat ends, so post-victory/defeat `freeRun` lap ticks never clobber the saved result. */
  let decidedState: CombatState | null = initialCombatState.outcome !== "ongoing" ? initialCombatState : null;

  // Interaction state
  const [gesture, gestureNow, setGesture] = createMirror<Gesture | null>(null);
  const [pickedTray, pickNow, setPickedTray] = createMirror<PickedTray | null>(null);
  const [hover, hoverNow, setHover] = createMirror<HoverTarget | null>(null);
  const [dragTarget, dragTargetNow, setDragTarget] = createMirror<DragTarget>(NO_TARGET);
  const [pointer, setPointer] = createSignal<CellPos>({ x: 0, y: 0 });
  const [justPlacedId, setJustPlacedId] = createSignal<string | null>(null);
  const [justFlippedId, setJustFlippedId] = createSignal<string | null>(null);
  const [justFlippedSeq, setJustFlippedSeq] = createSignal(0);
  const [rotatingHint, setRotatingHint] = createSignal<RotatingHint | null>(null);
  const [impactFx, setImpactFx] = createSignal<ImpactFx | null>(null);
  /** Rival pieces placed/rotated/flipped on the previous resolved tick (lingering highlight until next STEP). */
  const [recentShiftById, setRecentShiftById] = createSignal<ReadonlyMap<string, "place" | "rotate" | "flip">>(
    new Map(),
  );

  // Time Spine: scrubbing & provenance
  const [pinnedScrub, pinnedScrubNow, setPinnedScrub] = createMirror<ScrubStep>(0);
  const [hoverScrub, hoverScrubNow, setHoverScrub] = createMirror<ScrubStep | null>(null);
  const [tabPeek, tabPeekNow, setTabPeek] = createMirror(false);
  const [hoverProv, setHoverProv] = createSignal<OutcomeChip | null>(null);
  const [pinnedProv, pinnedProvNow, setPinnedProv] = createMirror<OutcomeChip | null>(null);

  // Chrome
  const [helpOpen, helpOpenNow, setHelpOpen] = createMirror(false);
  const [campaignOpen, campaignOpenNow, setCampaignOpen] = createMirror(false);
  const [hintOpen, hintOpenNow, setHintOpen] = createMirror(false);
  const [revealedHintCount, revealedHintCountNow, setRevealedHintCount] = createMirror<number>(initialHintCount);
  const [muted, setMuted] = createSignal(soundEngine.isMuted());
  const [viewMode, viewModeNow, setViewModeRaw] = createMirror<ViewMode>(loadViewMode());
  /** Pointer geometry of the 3D stage once its engine is up (null in 2D or while it loads). */
  let board3d: Board3DHostApi | null = null;
  const [board3dReady, setBoard3dReady] = createSignal<Board3DHostApi | null>(null);
  function setViewMode(mode: ViewMode) {
    if (mode === viewModeNow()) return;
    setHover(null);
    setViewModeRaw(mode);
    saveViewMode(mode);
  }
  const [toast, setToast] = createSignal<Toast | null>(null);

  const encounterHints = createMemo<readonly string[]>(() => encounter().hints ?? []);
  const hintSteps = createMemo(() => encounterHints().map((_, idx) => ({ idx })));
  const visibleHints = createMemo(() =>
    encounterHints()
      .slice(0, Math.min(revealedHintCount(), encounterHints().length))
      .map((text, index) => ({ index, text })),
  );

  let rafId = 0;
  let tickSeq = 0;
  let toastSeq = 0;
  let rotSeq = 0;
  let flipSeq = 0;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let snapTimer: ReturnType<typeof setTimeout> | undefined;
  let flipTimer: ReturnType<typeof setTimeout> | undefined;
  let rotateTimer: ReturnType<typeof setTimeout> | undefined;
  let impactTimer: ReturnType<typeof setTimeout> | undefined;
  let autoTimer: ReturnType<typeof setTimeout> | undefined;
  let lapTimer: ReturnType<typeof setTimeout> | undefined;
  let playerWrapEl: HTMLDivElement | undefined;
  let enemyWrapEl: HTMLDivElement | undefined;
  let hintBtnEl: HTMLButtonElement | undefined;
  let hintPopoverEl: HTMLDivElement | undefined;

  /** Boolean gate on the 60fps animation signal: memos reading this only rerun at tick start/end. */
  const isAnimating = createMemo(() => animation() !== null);
  /** Stable per-tick reference (unchanged across animation frames). */
  const animTarget = createMemo(() => animation()?.nextState ?? null);
  const isReplaying = createMemo(() => animation()?.isReplay ?? false);
  /** A victory-lap (`freeRun`) tick is playing: boards stay hover-inspectable. */
  const isLapTick = createMemo(() => animation()?.freeRun ?? false);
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

  /** Engine-order HP beats: the rival's HP drops once your offense fires, yours once the rival's does. */
  const hpBeat = createMemo<"none" | "enemy" | "both">(() => {
    const anim = animation();
    if (!anim) return "none";
    const enemyHit = offensePhaseReached(anim, "player");
    const playerHit = offensePhaseReached(anim, "enemy");
    if (enemyHit && playerHit) return "both";
    return enemyHit ? "enemy" : "none";
  });

  /** On-screen live state: HP strips follow the staggered offense beats. */
  const liveState = createMemo<CombatState>(() => {
    const beat = hpBeat();
    const anim = animation();
    if (!anim) return combatState();
    if (beat === "both") return anim.nextState;
    if (beat === "enemy") return staggerMidState(anim.prevState, anim.nextState);
    return anim.prevState;
  });
  /** Stable per-tick delta (same reference across frames). */
  const animDelta = createMemo(() => animation()?.delta ?? null);
  /** Shield Barriers lock in on the `shields` beat — always BEFORE any damage lands. */
  const shieldsUp = createMemo(() => phaseReached(animation(), "shields"));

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

    const previewPlace = (trayId: string, defId: string, at: CellPos, rotation: Rotation, flipped: boolean) => {
      const check = canPlacePiece(state, PIECE_DEFS, trayId, at.x, at.y, rotation, flipped);
      ghost = {
        defId,
        x: at.x,
        y: at.y,
        rotation,
        flipped,
        valid: check.ok,
        reason: check.ok ? undefined : check.reason,
        mode: "place",
      };
      if (check.ok) {
        const res = placePiece(state, PIECE_DEFS, trayId, at.x, at.y, rotation, flipped);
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
        if (target.cell) previewPlace(g.trayId, g.defId, target.cell, g.rotation, g.flipped);
      } else if (target.cell) {
        const toX = target.cell.x - g.grabDx;
        const toY = target.cell.y - g.grabDy;
        if (toX === g.origX && toY === g.origY && g.rotation === g.origRotation && g.flipped === g.origFlipped) {
          ghost = { defId: g.defId, x: toX, y: toY, rotation: g.rotation, flipped: g.flipped, valid: true, mode: "move" };
        } else {
          const check = canMovePiece(state, PIECE_DEFS, g.instanceId, toX, toY, g.rotation, g.flipped);
          ghost = {
            defId: g.defId,
            x: toX,
            y: toY,
            rotation: g.rotation,
            flipped: g.flipped,
            valid: check.ok,
            reason: check.ok ? undefined : check.reason,
            mode: "move",
          };
          if (check.ok) {
            const res = movePiece(state, PIECE_DEFS, g.instanceId, toX, toY, g.rotation, g.flipped);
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
      if (pick && at) previewPlace(pick.trayId, pick.defId, at, pick.rotation, pick.flipped);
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

  /** Active spine step (`0` NOW, `1` hovering / pinning `+1`, `2`/`3` projected boards, or held `Tab`). */
  const activeScrubStep = () => scrubStep();
  /** Impact Spotlight: dims idle tiles & draws causal preview beams for `+1`, `+2` and `+3`. */
  const spotlightForecast = createMemo(() => !isAnimating() && activeScrubStep() >= 1 && previewTick() !== null);

  /** Journey breadcrumbs from `NOW` to the `+2` / `+3` projected boards. */
  const scrubTrails = createMemo<{ player: OrbBreadcrumbTrail[]; enemy: OrbBreadcrumbTrail[] }>(() => {
    const step = activeScrubStep();
    if (isAnimating() || step < 2) return { player: [], enemy: [] };
    const ticks = forecast();
    return {
      player: computeScrubTrails(ticks, step, "player", PIECE_DEFS),
      enemy: computeScrubTrails(ticks, step, "enemy", PIECE_DEFS),
    };
  });
  const playerTrails = () => scrubTrails().player;
  const enemyTrails = () => scrubTrails().enemy;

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

  /**
   * Shield pills / board barriers:
   * - Planning & `flow` beat BEFORE `shields` fires → `"preview"` (clean dashed barrier — zero blink on STEP!).
   * - Starting the instant `shields` fires → `"live"` (seamlessly solidifies into bold cobalt armor plate!).
   */
  const shieldBanners = createMemo<Record<Side, ShieldBanner | null>>(() => {
    const live = animDelta();
    if (live) {
      const mode: ShieldBanner["mode"] = shieldsUp() ? "live" : "preview";
      return {
        player: shieldBannerFor(live, "player", mode),
        enemy: shieldBannerFor(live, "enemy", mode),
      };
    }
    const t = previewTick();
    if (!t) return { player: null, enemy: null };
    return {
      player: shieldBannerFor(t.delta, "player", "preview"),
      enemy: shieldBannerFor(t.delta, "enemy", "preview"),
    };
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
  /** Combat decided: the right-rail transport slot becomes the outcome dock (boards never shift). */
  const isDecided = () => combatState().outcome !== "ongoing";
  /** Post-game Watch autoplay is actively running (not paused). */
  const lapRunning = () => victoryLap() && !lapPaused();
  /** Ticks it took to decide the combat (stable through the victory lap). */
  const decidedTicks = () => lastTickRecord()?.turn ?? Math.max(0, combatState().turn - 1);
  const canReplay = () => lastTickRecord() !== null && !isAnimating();

  // -------------------------------------------------------------------------
  // Pointer ↔ board geometry (exact SVG CTM, gutter-aware hit-testing)
  // -------------------------------------------------------------------------
  function clientPointToPlayerCell(clientX: number, clientY: number): CellPos | null {
    if (viewModeNow() === "3d") {
      if (document.elementFromPoint(clientX, clientY)?.closest(".parts-rail, .time-rail, .topbar, .fighter-strip")) {
        return null;
      }
      const hit = board3d?.pickCell(clientX, clientY) ?? null;
      return hit && hit.side === "player" ? { x: hit.x, y: hit.y } : null;
    }
    const svg = boardSvg(playerWrapEl);
    const ctm = svg?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    const board = stateNow().player.board;
    return svgPointToCell(p.x, p.y, board.width, board.height);
  }

  function pointOverPlayerBoard(clientX: number, clientY: number): boolean {
    if (viewModeNow() === "3d") {
      if (document.elementFromPoint(clientX, clientY)?.closest(".parts-rail, .time-rail, .topbar, .fighter-strip")) {
        return false;
      }
      const hit = board3d?.pickCell(clientX, clientY) ?? null;
      return hit !== null && hit.side === "player";
    }
    const r = playerWrapEl?.getBoundingClientRect();
    if (!r) return false;
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }

  /** Screen rect of a board cell, for anchoring the tooltip right beside it. */
  function cellClientRect(side: Side, x: number, y: number): TooltipAnchor | null {
    if (viewModeNow() === "3d") return board3d?.cellClientRect(side, x, y) ?? null;
    const svg = boardSvg(side === "player" ? playerWrapEl : enemyWrapEl);
    const ctm = svg?.getScreenCTM();
    if (!ctm) return null;
    const o = cellOrigin(x, y);
    const a = new DOMPoint(o.x, o.y).matrixTransform(ctm);
    const b = new DOMPoint(o.x + CELL_SIZE, o.y + CELL_SIZE).matrixTransform(ctm);
    return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
  }

  function applySmartPoseForGesture(cell: CellPos) {
    const g = gestureNow();
    if (!g || !g.dragging || g.manualPoseOverride) return;
    if (g.source === "dock") {
      const suggestion = suggestSmartPose(
        stateNow(),
        PIECE_DEFS,
        g.defId,
        cell.x,
        cell.y,
        g.rotation,
        g.flipped,
      );
      if (suggestion.matched && (suggestion.rotation !== g.rotation || suggestion.flipped !== g.flipped)) {
        setGesture({ ...g, rotation: suggestion.rotation, flipped: suggestion.flipped });
      }
      return;
    }
    const toX = cell.x - g.grabDx;
    const toY = cell.y - g.grabDy;
    // Lifting and dropping in place must never accidentally rotate the piece.
    if (toX === g.origX && toY === g.origY) {
      if (g.rotation !== g.origRotation || g.flipped !== g.origFlipped) {
        setGesture({ ...g, rotation: g.origRotation, flipped: g.origFlipped });
      }
      return;
    }
    const suggestion = suggestSmartPose(
      stateNow(),
      PIECE_DEFS,
      g.defId,
      toX,
      toY,
      g.rotation,
      g.flipped,
      g.instanceId,
    );
    if (suggestion.matched && (suggestion.rotation !== g.rotation || suggestion.flipped !== g.flipped)) {
      setGesture({ ...g, rotation: suggestion.rotation, flipped: suggestion.flipped });
    }
  }

  function applySmartPoseForPicked(x: number, y: number) {
    if (gestureNow()) return;
    const pick = pickNow();
    if (!pick || pick.manualPoseOverride) return;
    const suggestion = suggestSmartPose(
      stateNow(),
      PIECE_DEFS,
      pick.defId,
      x,
      y,
      pick.rotation,
      pick.flipped,
    );
    if (suggestion.matched && (suggestion.rotation !== pick.rotation || suggestion.flipped !== pick.flipped)) {
      setPickedTray({ ...pick, rotation: suggestion.rotation, flipped: suggestion.flipped });
    }
  }

  function updateDragTarget(clientX: number, clientY: number) {
    const cell = clientPointToPlayerCell(clientX, clientY);
    const overBoard = cell !== null || pointOverPlayerBoard(clientX, clientY);
    const cur = dragTargetNow();
    if (cur.overBoard === overBoard && sameCell(cur.cell, cell)) return;
    setDragTarget({ cell, overBoard });
    if (cell) applySmartPoseForGesture(cell);
  }

  const tooltip = createMemo<{ content: TooltipContent; anchor: TooltipAnchor } | null>(() => {
    if (helpOpen() || campaignOpen() || (isAnimating() && !isLapTick()) || isDragging()) return null;
    const h = hover();
    if (!h) return null;
    const state = combatState();
    if (h.kind === "dock") {
      const def = PIECE_DEFS[h.defId];
      if (!def) return null;
      const tip = dockPieceTooltip(h.trayId, def, state.player.mana);
      const pick = pickedTray();
      const rot: Rotation = pick && pick.trayId === h.trayId ? pick.rotation : 0;
      const flipped = pick && pick.trayId === h.trayId ? pick.flipped : false;
      const canFlipPose = poseChangesOnFlip(def, rot, flipped);
      const hint = def.cost <= state.player.mana && canFlipPose ? `${tip.hint} · F flip` : tip.hint;
      return { content: { ...tip, hint }, anchor: h.rect };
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
    const tip = boardPieceTooltip(h.side, ref.piece, def, rotateCost, removeCost, ref.cellDef.kind);
    const isEditablePlayerPiece =
      h.side === "player" &&
      !projectedState() &&
      !ref.piece.locked &&
      ref.piece.cellStates.every((c) => c.frozenTurns === 0);
    const canShowFlipHint =
      isEditablePlayerPiece && poseChangesOnFlip(def, ref.piece.rotation, Boolean(ref.piece.flipped));
    const hint = canShowFlipHint ? `${tip.hint} · F flip` : tip.hint;
    const note = isEditablePlayerPiece ? tip.note : undefined;
    return { content: { ...tip, hint, note }, anchor };
  });

  const dragGhost = createMemo(() => {
    if (isAnimating()) return null;
    const g = gesture();
    const pick = pickedTray();
    let defId: string;
    let rotation: Rotation;
    let flipped: boolean;
    let overCell: boolean;
    if (g && g.dragging) {
      defId = g.defId;
      rotation = g.rotation;
      flipped = g.flipped;
      overCell = dragTarget().cell !== null;
    } else if (!g && pick) {
      // Click-pick mode: carry the part with the cursor until it hovers the board.
      if (playerHoverCell()) return null;
      defId = pick.defId;
      rotation = pick.rotation;
      flipped = pick.flipped;
      overCell = false;
    } else {
      return null;
    }
    const def = PIECE_DEFS[defId];
    if (!def) return null;
    const ghost = hypothetical().ghost;
    return { def, rotation, flipped, overCell, invalid: overCell && ghost !== null && !ghost.valid };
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

  function flipPulse(instanceId: string) {
    flipSeq += 1;
    setJustFlippedSeq(flipSeq);
    setJustFlippedId(instanceId);
    if (flipTimer !== undefined) clearTimeout(flipTimer);
    flipTimer = setTimeout(() => {
      flipTimer = undefined;
      setJustFlippedId(null);
    }, FLIP_HINT_MS);
  }

  function cancelInteraction() {
    setGesture(null);
    setPickedTray(null);
    setDragTarget(NO_TARGET);
  }

  const busy = () => animating || stateNow().outcome !== "ongoing";

  function persistCurrentEncounter() {
    const cur = ENCOUNTERS_BY_ID[encounterIdNow()];
    if (!cur) return;
    const stateToSave = decidedState ?? pendingTickState ?? stateNow();
    if (stateToSave.outcome === "victory") markCompleted(cur.id);
    saveEncounterState(cur, stateToSave, { revealedHintCount: revealedHintCountNow() });
  }

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  function commitEdit(next: CombatState) {
    stopAuto();
    setState(next);
    afterEdit();
    persistCurrentEncounter();
  }

  function tryPlace(trayId: string, x: number, y: number, rotation: Rotation, flipped = false): boolean {
    const res = placePiece(stateNow(), PIECE_DEFS, trayId, x, y, rotation, flipped);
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

  function tryMove(instanceId: string, toX: number, toY: number, rotation: Rotation, flipped?: boolean) {
    const res = movePiece(stateNow(), PIECE_DEFS, instanceId, toX, toY, rotation, flipped);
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

  function tryFlip(instanceId: string) {
    const res = flipPiece(stateNow(), PIECE_DEFS, instanceId);
    if (!res.ok) {
      reject(res.reason);
      return;
    }
    commitEdit(res.state);
    soundEngine.playRotate();
    flipPulse(instanceId);
  }

  /** Rotates whatever is being carried (drag or click-pick). Returns `false` if nothing is carried. */
  function rotateCarried(delta: 1 | 3): boolean {
    const g = gestureNow();
    if (g && (g.dragging || g.source === "dock")) {
      setGesture({ ...g, rotation: addRotation(g.rotation, delta), manualPoseOverride: true });
      soundEngine.playRotate();
      return true;
    }
    const pick = pickNow();
    if (pick && !g) {
      setPickedTray({ ...pick, rotation: addRotation(pick.rotation, delta), manualPoseOverride: true });
      soundEngine.playRotate();
      return true;
    }
    return false;
  }

  /** Horizontally mirrors whatever is being carried (drag or click-pick). Returns `false` if nothing is carried. */
  function flipCarried(): boolean {
    const g = gestureNow();
    if (g && (g.dragging || g.source === "dock")) {
      const next = flipPose(g.rotation, g.flipped);
      const def = PIECE_DEFS[g.defId];
      if (def && isPoseEquivalent(def, g.rotation, g.flipped, next.rotation, next.flipped)) {
        soundEngine.playHover();
        return true;
      }
      setGesture({ ...g, rotation: next.rotation, flipped: next.flipped, manualPoseOverride: true });
      soundEngine.playRotate();
      return true;
    }
    const pick = pickNow();
    if (pick && !g) {
      const next = flipPose(pick.rotation, pick.flipped);
      const def = PIECE_DEFS[pick.defId];
      if (def && isPoseEquivalent(def, pick.rotation, pick.flipped, next.rotation, next.flipped)) {
        soundEngine.playHover();
        return true;
      }
      setPickedTray({ ...pick, rotation: next.rotation, flipped: next.flipped, manualPoseOverride: true });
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

  function flipCommand() {
    if (busy()) return;
    if (flipCarried()) return;
    if (gestureNow()) return;
    const piece = hoveredPlayerPieceNow();
    if (piece) tryFlip(piece.instanceId);
  }

  function removeHovered() {
    if (busy() || gestureNow() || pickNow()) return;
    const piece = hoveredPlayerPieceNow();
    if (piece) tryRemove(piece.instanceId);
  }

  function togglePick(
    trayId: string,
    defId: string,
    rotation: Rotation = 0,
    flipped = false,
    manualPoseOverride = false,
  ) {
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
    setPickedTray({ trayId, defId, rotation, flipped, manualPoseOverride });
    const h = hoverNow();
    if (!manualPoseOverride && h && h.kind === "cell" && h.side === "player") {
      applySmartPoseForPicked(h.x, h.y);
    }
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
    pendingTickState = null;
    setAnimation(null);
  }

  function markCompleted(id: string) {
    const current = completedIds();
    if (current.has(id)) return;
    const next = new Set(current);
    next.add(id);
    setCompletedIds(next);
    saveCompletedIds(next);
  }

  function toggleHelp() {
    const next = !helpOpenNow();
    if (next) {
      setCampaignOpen(false);
      setHintOpen(false);
    }
    setHelpOpen(next);
  }

  function toggleCampaign() {
    const next = !campaignOpenNow();
    if (next) {
      setHelpOpen(false);
      setHintOpen(false);
    }
    setCampaignOpen(next);
  }

  function toggleHint() {
    if (encounterHints().length === 0) return;
    const next = !hintOpenNow();
    if (next) {
      setHelpOpen(false);
      setCampaignOpen(false);
    }
    setHintOpen(next);
    soundEngine.playHover();
  }

  function revealNextHint() {
    const total = encounterHints().length;
    setRevealedHintCount(Math.min(total, revealedHintCountNow() + 1));
    persistCurrentEncounter();
    soundEngine.playHover();
  }

  function loadEncounter(id: string, options?: { fresh?: boolean }) {
    const enc = ENCOUNTERS_BY_ID[id];
    if (!enc) return;
    const fresh = options?.fresh === true;
    const isSame = enc.id === encounterIdNow();
    if (isSame && !fresh) return;

    if (!fresh) {
      persistCurrentEncounter();
    } else {
      clearEncounterState(enc.id);
    }

    stopAuto();
    stopVictoryLap();
    stopTickAnimation();
    setImpactFx(null);
    cancelInteraction();
    setHover(null);
    setLastTickRecord(null);
    setRecentShiftById(new Map());
    setTabPeek(false);
    setHintOpen(false);
    afterEdit();

    const restored = fresh ? null : loadEncounterState(enc, PIECE_DEFS);
    const nextState = restored?.state ?? createCombatState(enc, PIECE_DEFS);
    const nextHintCount = restored ? Math.max(1, restored.revealedHintCount) : 1;

    decidedState = nextState.outcome !== "ongoing" ? nextState : null;
    setEncounterId(enc.id);
    if (!enc.isSandbox) setLastNonSandboxId(enc.id);
    setRevealedHintCount(nextHintCount);
    setState(nextState);
    saveLastEncounterId(enc.id);
    soundEngine.playUndo();
  }

  function toggleWorkbench() {
    if (encounterIdNow() === WORKBENCH.id) {
      loadEncounter(lastNonSandboxIdNow());
    } else {
      loadEncounter(WORKBENCH.id);
    }
  }

  // -------------------------------------------------------------------------
  // Victory lap (post-combat `freeRun` autoplay with muffled distant audio)
  // -------------------------------------------------------------------------
  function clearLapTimer() {
    if (lapTimer !== undefined) clearTimeout(lapTimer);
    lapTimer = undefined;
  }

  /** Ends the victory lap entirely and restores the bright, full mix. */
  function stopVictoryLap() {
    clearLapTimer();
    setVictoryLap(false);
    setLapPaused(false);
    soundEngine.setDistantMode(false);
  }

  /** Queues the next victory-lap tick (no-op unless the lap is running and nothing is playing). */
  function scheduleLapStep(delayMs: number = AUTO_GAP_MS) {
    clearLapTimer();
    if (!victoryLapNow() || lapPausedNow()) return;
    lapTimer = setTimeout(() => {
      lapTimer = undefined;
      if (!victoryLapNow() || lapPausedNow() || animating) return;
      const prevState = stateNow();
      if (prevState.outcome === "ongoing") return;
      const result = stepTick(prevState, PIECE_DEFS, encounter(), { freeRun: true });
      playTick({ prevState, nextState: result.nextState, events: result.events, delta: result.delta }, false, true);
    }, delayMs);
  }

  /** Starts (or resumes) the victory lap after `delayMs`. */
  function startVictoryLap(delayMs: number) {
    if (stateNow().outcome === "ongoing") return;
    setVictoryLap(true);
    setLapPaused(false);
    soundEngine.setDistantMode(true);
    scheduleLapStep(delayMs);
  }

  /** Banner `❚❚ Pause` / `▶ Watch` toggle. */
  function toggleLap() {
    soundEngine.playHover();
    if (victoryLapNow() && !lapPausedNow()) {
      setLapPaused(true);
      clearLapTimer();
      return;
    }
    startVictoryLap(0);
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
  // Tick choreography in true engine order: flow → shields → player offense → rival offense
  // → machine (→ shift when the tick ends with a scripted rival board change), with a crisp
  // hit-stop at the start of heavy offense impacts.
  // -------------------------------------------------------------------------
  /** Shake / flash the struck fighter on its staggered offense beat. */
  function triggerImpact(delta: TickResult["delta"], struck: Side) {
    const enemy = struck === "enemy";
    const player = struck === "player";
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

  function playTick(tick: TickPlayback, isReplay: boolean, freeRun = false) {
    const scriptedChanges = scriptedChangesOf(tick.events);
    // Dynamic engine-order timeline: only beats with something to show (zero dead air).
    const timeline = buildPhaseTimeline(tick.events);
    const schedule = timeline.spans;
    const durationMs = timeline.durationMs;
    const hasShift = timeline.windows.shift !== undefined;

    // Audio locks onto the exact same millisecond beat starts (shields always before impacts).
    soundEngine.playTickBatch(toAudioEvents(tick.events), {
      durationMs,
      staggered: true,
      timeScale: 1,
      phaseTimingsMs: timeline.startsMs,
    });
    if (!isReplay && !freeRun) {
      const outcome = tick.nextState.outcome;
      const at = (durationMs / 1000) * OUTCOME_CUE_AT;
      if (outcome === "victory") soundEngine.playVictory(at);
      else if (outcome === "defeat" || outcome === "draw") soundEngine.playDefeat(at);
    }

    // Offense impacts (each fired once, at the start of its offense beat; skipped beats fire nothing).
    const playerOffenseAt = phaseStart(schedule, "offense_player");
    const rivalOffenseAt = phaseStart(schedule, "offense_rival");
    const impacts: Array<{ at: number; struck: Side }> = [];
    if (playerOffenseAt !== null) impacts.push({ at: playerOffenseAt, struck: "enemy" });
    if (rivalOffenseAt !== null) impacts.push({ at: rivalOffenseAt, struck: "player" });
    // Crisp hit-stop at the start of heavy damage offense impacts.
    const stops: Array<{ at: number; ms: number }> = [];
    const heavyOnEnemy = tick.delta.enemyHpDelta <= -HEAVY_HIT;
    const heavyOnPlayer = tick.delta.playerHpDelta <= -HEAVY_HIT;
    if (heavyOnEnemy && playerOffenseAt !== null) stops.push({ at: playerOffenseAt, ms: HIT_STOP_MS });
    if (heavyOnPlayer && rivalOffenseAt !== null) stops.push({ at: rivalOffenseAt, ms: HIT_STOP_MS });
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

    const tickId = ++tickSeq;
    const frameState = (progress: number): TickAnimationState => ({
      tickId,
      prevState: tick.prevState,
      nextState: tick.nextState,
      events: tick.events,
      delta: tick.delta,
      progress,
      ...phaseAt(schedule, progress),
      staggered: true,
      isReplay,
      hasShift,
      scriptedChanges,
      freeRun,
      phaseWindows: timeline.windows,
      durationMs,
    });

    const finish = () => {
      if (finishActiveTick !== finish) return;
      // Commit the new state BEFORE clearing the animation so the Time Spine base never
      // dips back to the previous turn for a frame (which would replay the conveyor slide).
      if (!isReplay) setState(tick.nextState);
      stopTickAnimation();
      if (isReplay) {
        // A replay mid-lap hands control back to the running post-game Watch.
        if (victoryLapNow()) scheduleLapStep();
        return;
      }
      if (freeRun) {
        scheduleLapStep();
        return;
      }
      if (tick.nextState.outcome !== "ongoing") {
        decidedState = tick.nextState;
      }
      persistCurrentEncounter();
      setLastTickRecord({
        turn: tick.prevState.turn,
        prevState: tick.prevState,
        nextState: tick.nextState,
        events: tick.events,
        delta: tick.delta,
      });
      const nextShifted = new Map<string, "place" | "rotate" | "flip">();
      for (const ch of scriptedChanges) {
        if (ch.kind === "place") {
          nextShifted.set(ch.instanceId, "place");
        } else if (ch.kind === "rotate") {
          nextShifted.set(ch.instanceId, Boolean(ch.fromFlipped) !== Boolean(ch.toFlipped) ? "flip" : "rotate");
        }
      }
      setRecentShiftById(nextShifted);
      if (tick.nextState.outcome === "victory") {
        markCompleted(encounterIdNow());
      }
      scheduleAutoStep(tick.nextState.outcome);
      // Post-game Watch starts by itself on BOTH victory and defeat (after a short beat).
      if (tick.nextState.outcome !== "ongoing") startVictoryLap(VICTORY_LAP_DELAY_MS);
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
    pendingTickState = !isReplay && !freeRun ? tick.nextState : null;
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
    setRecentShiftById(new Map());
    setTabPeek(false);
    afterEdit();
    const result = stepTick(prevState, PIECE_DEFS, encounter());
    playTick({ prevState, nextState: result.nextState, events: result.events, delta: result.delta }, false);
  }

  /** P / ↺ Replay: re-run the last tick's 3 beats and audio without touching combat state. */
  function replayLastTick() {
    if (animating) return;
    stopAuto();
    clearLapTimer();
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
    const samePicked = pick !== null && pick.trayId === trayId;
    setPointer({ x: e.clientX, y: e.clientY });
    setDragTarget(NO_TARGET);
    setGesture({
      source: "dock",
      trayId,
      defId,
      rotation: samePicked ? pick.rotation : 0,
      flipped: samePicked ? pick.flipped : false,
      manualPoseOverride: samePicked ? pick.manualPoseOverride : false,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    });
  }

  function onPlayerCellPointerDown(x: number, y: number, e: PointerEvent) {
    soundEngine.unlock();
    if (e.button !== 0) return;
    stopAuto();
    if (stateNow().outcome !== "ongoing") {
      // Post-game: clicking a board tile pauses / resumes Watch.
      toggleLap();
      return;
    }
    if (busy()) return;
    if (scrubActiveNow()) {
      // Clicking a projected board snaps back to the editable NOW board.
      exitScrub();
      soundEngine.playHover();
      return;
    }
    const pick = pickNow();
    if (pick) {
      if (tryPlace(pick.trayId, x, y, pick.rotation, pick.flipped)) setPickedTray(null);
      return;
    }
    const piece = getBoardCellMap(stateNow().player.board, PIECE_DEFS).get(cellKey(x, y))?.piece;
    if (!piece || piece.locked) return;
    setPointer({ x: e.clientX, y: e.clientY });
    setDragTarget(NO_TARGET);
    setGesture({
      source: "board",
      instanceId: piece.instanceId,
      defId: piece.defId,
      origX: piece.x,
      origY: piece.y,
      origRotation: piece.rotation,
      origFlipped: Boolean(piece.flipped),
      rotation: piece.rotation,
      flipped: Boolean(piece.flipped),
      manualPoseOverride: false,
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
        if (cell) tryPlace(g.trayId, cell.x, cell.y, g.rotation, g.flipped);
      } else {
        togglePick(g.trayId, g.defId, g.rotation, g.flipped, g.manualPoseOverride);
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
    if (toX === g.origX && toY === g.origY && g.rotation === g.origRotation && g.flipped === g.origFlipped) return;
    tryMove(g.instanceId, toX, toY, g.rotation, g.flipped);
  }

  function handleEscape() {
    if (autoRunNow()) {
      stopAuto();
      soundEngine.playHover();
      return;
    }
    if (campaignOpenNow()) {
      setCampaignOpen(false);
      return;
    }
    if (helpOpenNow()) {
      setHelpOpen(false);
      return;
    }
    if (hintOpenNow()) {
      setHintOpen(false);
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
    const onPointerDown = (e: PointerEvent) => {
      soundEngine.unlock();
      if (hintOpenNow()) {
        const target = e.target as Node | null;
        if (target && !hintBtnEl?.contains(target) && !hintPopoverEl?.contains(target)) {
          setHintOpen(false);
        }
      }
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
        toggleHelp();
        return;
      }
      if (key === "Escape") {
        e.preventDefault();
        handleEscape();
        return;
      }
      const isSpace = key === " " || e.code === "Space";
      if (helpOpenNow() || campaignOpenNow()) {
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
        // Post-game: Space pauses / resumes Watch.
        if (stateNow().outcome !== "ongoing") toggleLap();
        else stepCommand();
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
        case "f":
          flipCommand();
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
        case "h":
          if (encounterHints().length > 0) toggleHint();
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
    const onPageHide = () => {
      persistCurrentEncounter();
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onPageHide);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onPageHide);
      if (rafId) cancelAnimationFrame(rafId);
      for (const t of [toastTimer, snapTimer, flipTimer, rotateTimer, impactTimer, autoTimer, lapTimer]) {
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
  /** The cell frame on the 3D board: the drop cell while dragging, else the hovered cell (never while carrying). */
  const board3dHoverCell = createMemo<{ side: Side; x: number; y: number } | null>(() => {
    if (isDragging()) {
      const c = dragTarget().cell;
      return c ? { side: "player", x: c.x, y: c.y } : null;
    }
    const h = hover();
    if (!h || h.kind !== "cell" || isScrubbing()) return null;
    if (isCarrying() && h.side !== "player") return null;
    return { side: h.side, x: h.x, y: h.y };
  });
  // Last-tick echoes go quiet once the victory lap has moved the machine past the deciding tick.
  const lastEvents = () => (isScrubbing() || victoryLap() ? undefined : lastTickRecord()?.events);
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
  const carriedFlipped = createMemo<boolean>(() => {
    const g = gesture();
    if (g && g.source === "dock") return g.flipped;
    return pickedTray()?.flipped ?? false;
  });

  /** Intro orientation cue for `arc1-01-first-light`: gentle breath on ▶ STEP once the pipe connects cleanly. */
  const pulseStepCue = createMemo(() => {
    if (encounter().id !== "arc1-01-first-light") return false;
    if (isAnimating() || autoRun() || isDecided()) return false;
    const state = combatState();
    if (state.turn !== 1) return false;
    const board = state.player.board;
    if (!board.pieces.some((p) => !p.locked)) return false;
    const powered = computePoweredCells(board, PIECE_DEFS, null);
    const seams = computeBoardSeams(board, PIECE_DEFS, powered, null);
    return seams.openOuts.length === 0 && seams.mismatches.length === 0;
  });

  return (
    <div class={["workbench", { "workbench--3d": viewMode() === "3d" }]}>
      <header class="topbar">
        <div class="topbar-brand">
          <span class="topbar-mark" aria-hidden="true" />
          <h1 class="topbar-title">Live Circuit</h1>
        </div>
        <nav class="level-nav" aria-label="Level navigation">
          <div class="level-switcher">
            <button
              type="button"
              class="level-step-btn"
              disabled={encounterNav().prevId === null}
              title={
                encounterNav().prevId
                  ? `Previous: ${ENCOUNTERS_BY_ID[encounterNav().prevId!]?.name ?? ""}`
                  : "First level in group"
              }
              aria-label="Previous level"
              onClick={() => {
                const id = encounterNav().prevId;
                if (id) loadEncounter(id);
              }}
            >
              ‹
            </button>
            <button
              type="button"
              class={[
                "level-pill",
                { "level-pill--open": campaignOpen(), "level-pill--sandbox": encounterNav().isSandbox },
              ]}
              aria-haspopup="dialog"
              aria-expanded={campaignOpen() ? "true" : "false"}
              title="Open campaign & level selector"
              onClick={() => toggleCampaign()}
            >
              <span class="level-pill-prefix">{encounterNav().prefix}</span>
              <Show when={encounterNav().title.length > 0}>
                <span class="level-pill-title">{encounterNav().title}</span>
              </Show>
              <Show when={completedIds().has(encounter().id)}>
                <span class="level-pill-check" aria-label="Completed" title="Completed">
                  ✓
                </span>
              </Show>
              <span class="level-pill-caret" aria-hidden="true">▾</span>
            </button>
            <button
              type="button"
              class="level-step-btn"
              disabled={encounterNav().nextId === null}
              title={
                encounterNav().nextId
                  ? `Next: ${ENCOUNTERS_BY_ID[encounterNav().nextId!]?.name ?? ""}`
                  : "Last level in group"
              }
              aria-label="Next level"
              onClick={() => {
                const id = encounterNav().nextId;
                if (id) loadEncounter(id);
              }}
            >
              ›
            </button>
          </div>
          <span class="level-nav-sep" aria-hidden="true" />
          <button
            type="button"
            class={["workbench-toggle", { "workbench-toggle--active": encounter().id === WORKBENCH.id }]}
            aria-pressed={encounter().id === WORKBENCH.id ? "true" : "false"}
            title={
              encounter().id === WORKBENCH.id
                ? `Return to ${ENCOUNTERS_BY_ID[lastNonSandboxId()]?.name ?? "campaign"}`
                : "Jump to Workbench sandbox"
            }
            onClick={() => toggleWorkbench()}
          >
            Workbench
          </button>
        </nav>
        <div class="topbar-actions">
          <Show when={encounterHints().length > 0}>
            <button
              ref={hintBtnEl}
              type="button"
              class={["icon-btn", "icon-btn--hint", { "icon-btn--active": hintOpen() }]}
              aria-expanded={hintOpen() ? "true" : "false"}
              aria-controls="hint-popover"
              title="Show a hint for this level (H)"
              onClick={() => toggleHint()}
            >
              <svg class="hint-btn-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M8 2.2a3.8 3.8 0 0 0-2.3 6.82c.46.36.75.88.8 1.48h3c.05-.6.34-1.12.8-1.48A3.8 3.8 0 0 0 8 2.2Z"
                  stroke="currentColor"
                  stroke-width="1.45"
                  stroke-linejoin="round"
                />
                <path
                  d="M6.4 12.2h3.2M6.9 13.8h2.2"
                  stroke="currentColor"
                  stroke-width="1.45"
                  stroke-linecap="round"
                />
              </svg>
              <span>Hint</span>
            </button>
          </Show>
          <div class="view-toggle" role="group" aria-label="Board view">
            <button
              type="button"
              class={["view-toggle-btn", { "view-toggle-btn--on": viewMode() === "2d" }]}
              aria-pressed={viewMode() === "2d" ? "true" : "false"}
              title="Flat circuit board"
              onClick={() => setViewMode("2d")}
            >
              2D
            </button>
            <button
              type="button"
              class={["view-toggle-btn", { "view-toggle-btn--on": viewMode() === "3d" }]}
              aria-pressed={viewMode() === "3d" ? "true" : "false"}
              title="3D marble board (Shift+drag to orbit)"
              onClick={() => setViewMode("3d")}
            >
              3D
            </button>
          </div>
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
            onClick={() => toggleHelp()}
          >
            ?
          </button>

          <Show when={hintOpen() && encounterHints().length > 0}>
            <div
              ref={hintPopoverEl}
              id="hint-popover"
              class="hint-popover"
              role="dialog"
              aria-label={`Hints for ${encounter().name}`}
            >
              <header class="hint-popover-header">
                <div class="hint-popover-heading">
                  <span class="hint-popover-kicker">
                    HINT {Math.min(revealedHintCount(), encounterHints().length)} OF {encounterHints().length}
                  </span>
                  <div class="hint-step-pips" aria-hidden="true">
                    <For each={hintSteps()} keyed={(s) => s.idx}>
                      {(step) => (
                        <span
                          class={[
                            "hint-step-pip",
                            {
                              "hint-step-pip--shown": step().idx < revealedHintCount(),
                              "hint-step-pip--current": step().idx === Math.min(revealedHintCount(), encounterHints().length) - 1,
                            },
                          ]}
                        />
                      )}
                    </For>
                  </div>
                </div>
                <button
                  type="button"
                  class="hint-close-btn"
                  title="Close hints (Esc)"
                  aria-label="Close hints"
                  onClick={() => setHintOpen(false)}
                >
                  ✕
                </button>
              </header>

              <ol class="hint-list">
                <For each={visibleHints()} keyed={(h) => `${encounter().id}-${h.index}`}>
                  {(item) => {
                    const isLatest = () => item().index === visibleHints().length - 1;
                    return (
                      <li class={["hint-item", { "hint-item--latest": isLatest() }]}>
                        <span class="hint-step-tag" aria-hidden="true">
                          {String(item().index + 1).padStart(2, "0")}
                        </span>
                        <p class="hint-text">{item().text}</p>
                      </li>
                    );
                  }}
                </For>
              </ol>

              <footer class="hint-popover-footer">
                <span class="hint-footer-meta">
                  <Show
                    when={revealedHintCount() < encounterHints().length}
                    fallback="All hints shown"
                  >
                    {encounterHints().length - revealedHintCount() === 1
                      ? "1 more hint"
                      : `${encounterHints().length - revealedHintCount()} more hints`}
                  </Show>
                </span>
                <Show
                  when={revealedHintCount() < encounterHints().length}
                  fallback={
                    <button
                      type="button"
                      class="hint-done-btn"
                      onClick={() => setHintOpen(false)}
                    >
                      Got it
                    </button>
                  }
                >
                  <button
                    type="button"
                    class="hint-next-btn"
                    onClick={() => revealNextHint()}
                  >
                    Next hint →
                  </button>
                </Show>
              </footer>
            </div>
          </Show>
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
          carriedFlipped={carriedFlipped()}
          removeZone={isBoardDrag()}
          removeCost={dragRemoveCost()}
          locked={locked()}
          renderIcon={
            viewMode() === "3d" && board3dReady()
              ? (def, rot, flip) => board3dReady()!.renderPieceThumbnail(def, rot, flip)
              : undefined
          }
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
            class={["arena-inner", { "arena-inner--3d": viewMode() === "3d" }]}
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
              infiniteHp={viewState().enemy.infiniteHp}
              lastLoss={lastLoss().enemy}
              previewLoss={previewLoss().enemy}
              shield={shieldBanners().enemy}
              flash={impactFx()?.enemyFlash ?? false}
              provenanceTone={fighterProvTone("enemy")}
            />

            <Show
              when={viewMode() === "3d"}
              fallback={
                <>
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
                      spotlightForecast={spotlightForecast()}
                      scrubTrails={enemyTrails()}
                      animation={animation()}
                      recentShiftById={isScrubbing() || victoryLap() ? null : recentShiftById()}
                      shieldBanner={shieldBanners().enemy}
                      encounterId={encounter().id}
                      turn={combatState().turn}
                      showRotateAffordance={false}
                      onCellPointerDown={(_x, _y, e) => {
                        if (e.button !== 0) return;
                        stopAuto();
                        if (stateNow().outcome !== "ongoing") {
                          toggleLap();
                          return;
                        }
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
                    pieceDefs={PIECE_DEFS}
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
                      justFlippedId={justFlippedId()}
                      justFlippedSeq={justFlippedSeq()}
                      rotatingHint={rotatingHint()}
                      hoveredCell={isDragging() ? dragTarget().cell : playerHoverCell()}
                      ghostFootprint={hypothetical().ghost}
                      nextTickPreview={previewTick()}
                      lastTickEvents={lastEvents()}
                      highlightedCells={provHighlightActive() ? focusedProv()!.playerCells : null}
                      isForecastScrub={isScrubbing()}
                      spotlightForecast={spotlightForecast()}
                      scrubTrails={playerTrails()}
                      animation={animation()}
                      shieldBanner={shieldBanners().player}
                      encounterId={encounter().id}
                      turn={combatState().turn}
                      showRotateAffordance={!locked()}
                      onCellPointerDown={(x, y, e) => onPlayerCellPointerDown(x, y, e)}
                      onCellPointerEnter={(x, y) => {
                        setHover({ kind: "cell", side: "player", x, y });
                        applySmartPoseForPicked(x, y);
                      }}
                      onCellContextMenu={(x, y, e) => onPlayerCellContextMenu(x, y, e)}
                      onFlipPiece={(instanceId) => {
                        if (!busy()) tryFlip(instanceId);
                      }}
                      onBoardLeave={() => {
                        const h = hoverNow();
                        if (h && h.kind === "cell" && h.side === "player") setHover(null);
                      }}
                    />
                  </div>
                </div>
                </>
              }
            >
              <Loading fallback={<div class="board3d-loading">Loading 3D board…</div>}>
                <Board3DStage
                  width={encounter().boardWidth}
                  height={encounter().boardHeight}
                  pieceDefs={PIECE_DEFS}
                  boards={{ player: shownBoard("player"), enemy: shownBoard("enemy") }}
                  shields={{ player: viewState().player.shield, enemy: viewState().enemy.shield }}
                  animation={animation()}
                  previewTick={previewTick()}
                  lastTickEvents={lastEvents() ?? null}
                  hiddenInstanceId={hiddenInstanceId()}
                  ghost={hypothetical().ghost}
                  hoverCell={board3dHoverCell()}
                  forecast={isScrubbing() ? `+${scrubStep()}` : null}
                  onCellPointerDown={(side, x, y, e) => {
                    if (side === "player") {
                      onPlayerCellPointerDown(x, y, e);
                      return;
                    }
                    if (e.button !== 0) return;
                    soundEngine.unlock();
                    stopAuto();
                    if (stateNow().outcome !== "ongoing") {
                      toggleLap();
                      return;
                    }
                    if (scrubActiveNow()) exitScrub();
                  }}
                  onCellHover={(cell) => {
                    if (cell) {
                      setHover({ kind: "cell", side: cell.side, x: cell.x, y: cell.y });
                      if (cell.side === "player") applySmartPoseForPicked(cell.x, cell.y);
                      return;
                    }
                    const h = hoverNow();
                    if (h && h.kind === "cell") setHover(null);
                  }}
                  onCellContextMenu={(side, x, y, e) => {
                    if (side === "player") onPlayerCellContextMenu(x, y, e);
                    else e.preventDefault();
                  }}
                  onReady={(api) => {
                    board3d = api;
                    setBoard3dReady(api);
                  }}
                  onFallback2D={() => setViewMode("2d")}
                />
              </Loading>
            </Show>

            <FighterStrip
              variant="player"
              name="You"
              hp={viewState().player.hp}
              maxHp={viewState().player.maxHp}
              infiniteHp={viewState().player.infiniteHp}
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

          <Show
            when={isDecided()}
            fallback={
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
                    class="aux-btn aux-btn--restart"
                    title="Restart level"
                    aria-label="Restart level"
                    onClick={() => loadEncounter(encounter().id, { fresh: true })}
                  >
                    <span class="aux-btn-glyph" aria-hidden="true">↺</span>
                    <span>Restart</span>
                  </button>
                </div>
                <div class="transport-step-row">
                  <button
                    type="button"
                    class={["step-slab", { "step-slab--pulse": pulseStepCue() }]}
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
            }
          >
            <div
              class={["outcome-dock", `outcome-dock--${combatState().outcome}`]}
              role="status"
              aria-label="Combat outcome"
            >
              <div class="outcome-dock-header">
                <span class="outcome-dock-badge">
                  {combatState().outcome === "victory" ? "★ VICTORY" : combatState().outcome === "defeat" ? "✕ DEFEAT" : "= DRAW"}
                </span>
                <span class="outcome-dock-sub">
                  {decidedTicks()}t · You {Math.max(0, combatState().player.hp)} · Rival {Math.max(0, combatState().enemy.hp)}
                </span>
              </div>
              <button
                type="button"
                class={["outcome-dock-watch", { "outcome-dock-watch--paused": !lapRunning() }]}
                title={lapRunning() ? "Pause Watch (Space)" : "Watch your machine keep running (Space)"}
                aria-pressed={lapRunning() ? "true" : "false"}
                onClick={() => toggleLap()}
              >
                <span class="outcome-dock-watch-label">{lapRunning() ? "❚❚ Pause" : "▶ Watch"}</span>
                <kbd class="outcome-dock-kbd">Space</kbd>
              </button>
              <div class="outcome-dock-actions">
                <button type="button" class="outcome-dock-btn" onClick={() => loadEncounter(encounter().id, { fresh: true })}>
                  ↺ Restart
                </button>
                <Show
                  when={encounterNav().nextId}
                  fallback={
                    <button
                      type="button"
                      class={["outcome-dock-btn", "outcome-dock-btn--primary"]}
                      onClick={() => toggleCampaign()}
                    >
                      Levels
                    </button>
                  }
                >
                  {(nextId) => (
                    <button
                      type="button"
                      class={["outcome-dock-btn", "outcome-dock-btn--primary"]}
                      onClick={() => loadEncounter(nextId())}
                    >
                      Next →
                    </button>
                  )}
                </Show>
              </div>
            </div>
          </Show>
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
            <Show
              when={viewMode() === "3d" ? board3dReady()?.renderPieceThumbnail(gh().def, gh().rotation, gh().flipped) ?? null : null}
              fallback={<PieceMiniSvg def={gh().def} rotation={gh().rotation} flipped={gh().flipped} size={GHOST_SIZE} />}
            >
              {(url) => <img class="drag-ghost-thumb3d" src={url()} alt="" draggable={false} />}
            </Show>
          </div>
        )}
      </Show>

      <FloatingTooltip content={tooltip()?.content ?? null} anchor={tooltip()?.anchor ?? null} placement="side" />

      <Show when={campaignOpen()}>
        <CampaignModal
          arcs={CAMPAIGN_ARCS}
          prototypeLevels={PROTOTYPE_ENCOUNTERS}
          legacyLevels={LEGACY_TEST_ENCOUNTERS}
          workbench={WORKBENCH}
          currentEncounterId={encounter().id}
          completedIds={completedIds()}
          onSelect={(id) => {
            loadEncounter(id);
            setCampaignOpen(false);
          }}
          onClose={() => setCampaignOpen(false)}
        />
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
