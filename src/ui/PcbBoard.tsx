import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch, untrack } from "solid-js";
import {
  cellKey,
  DIRECTIONS,
  DIR_DELTA,
  flipPose,
  getAccumulatorConfig,
  getAdderConfig,
  getAlternatorOutputs,
  getCrossoverConfig,
  getFootprint,
  getManaSinkConfig,
  getMultiplierConfig,
  getPieceCells,
  getPortalChannel,
  getReactiveProducerConfig,
  getResonatorWings,
  getSkimmerConfig,
  inBounds,
  isPoseEquivalent,
  opposite,
  transformDir,
} from "../engine/geometry";
import { getBoardCellMap } from "../engine/simulation";
import type { BoardCellRef } from "../engine/simulation";
import type { BoardState, Direction, Orb, PieceDefs, PlacedPiece, Rotation, ScriptedChange, TickEvent } from "../engine/types";
import {
  alternatorArmAngle,
  BOARD_PAD,
  boardViewBox,
  buildBreadcrumbPath,
  buildCausalArcPath,
  buildCellTracks,
  buildEnergyBoltPath,
  buildMomentumElbowGeometry,
  buildPolyominoSlabPath,
  buildPortalArcPath,
  buildStandingWavePath,
  CELL_SIZE,
  CELL_STRIDE,
  cellBorderPoint,
  cellCenter,
  cellOrigin,
  clamp01,
  columnCenterX,
  computeBoardSeams,
  computeCellEchoes,
  computeCellForecasts,
  computePoweredCells,
  crossoverDualOrbSeat,
  crossoverLaneKey,
  dirAngleDeg,
  easeInOutQuad,
  easeOutBack,
  easeOutCubic,
  echoToneColors,
  GUTTER,
  hasTintedSurface,
  isCellOutputPowered,
  isMachineTile,
  lerp,
  machineTintFill,
  orbColorProfile,
  PALETTE,
  quadBezierPoint,
  tileAccentColor,
} from "./svgHelpers";
import type { JoinedSeam, MismatchSeam, OrbHeadingForecast, Point, Rect } from "./svgHelpers";
import {
  isOffensePhaseFor,
  offensePhasePassed,
  offensePhaseProgress,
  offensePhaseReached,
  phaseIncluded,
  phasePassed,
  phaseReached,
} from "./uiTypes";
import type { CellEcho, OrbBreadcrumbTrail, PcbBoardProps, TickAnimationPhase, TickAnimationState } from "./uiTypes";

const CLASH_SHARD_ANGLES: readonly number[] = [
  Math.PI * 0.25,
  Math.PI * 0.75,
  Math.PI * 1.25,
  Math.PI * 1.75,
];

/** 8 radial spark angles for the orb clash impact burst: 4 diagonal lightning ticks + 4 cardinal darts. */
const CLASH_LIGHTNING_DEGS: readonly number[] = [45, 135, 225, 315];
const CLASH_DART_DEGS: readonly number[] = [0, 90, 180, 270];

function formatClashCallout(cancelledValues: readonly number[]): string {
  if (cancelledValues.length === 0) return "✕ CLASH";
  const vals = cancelledValues.join("+");
  return vals.length <= 7 ? `✕ CLASH ${vals}` : "✕ CLASH";
}

function formatClashForecastLabel(cancelledValues: readonly number[]): string {
  if (cancelledValues.length === 0) return "✕ CLASH";
  const vals = cancelledValues.join("+");
  return vals.length <= 7 ? `✕ ${vals}` : "✕ CLASH";
}

const CARDINAL_ANGLES: readonly number[] = [0, 90, 180, 270];
const MOMENTUM_CHEVRON_XS: readonly number[] = [-20, 0, 20];
const OVERFLOW_DROPLET_DELAYS: readonly number[] = [0, 0.11, 0.22];

const CRYO_LOCK_CORNERS: ReadonlyArray<{ key: string; sx: number; sy: number }> = [
  { key: "tl", sx: -1, sy: -1 },
  { key: "tr", sx: 1, sy: -1 },
  { key: "br", sx: 1, sy: 1 },
  { key: "bl", sx: -1, sy: 1 },
];

const PYLON_SCREWS: ReadonlyArray<{ key: string; dx: number; dy: number }> = [
  { key: "tl", dx: 12, dy: 12 },
  { key: "tr", dx: CELL_SIZE - 12, dy: 12 },
  { key: "bl", dx: 12, dy: CELL_SIZE - 12 },
  { key: "br", dx: CELL_SIZE - 12, dy: CELL_SIZE - 12 },
];

const CHASSIS_RIVETS: ReadonlyArray<{ key: string; dx: number; dy: number }> = [
  { key: "tr", dx: 38, dy: -38 },
  { key: "bl", dx: -38, dy: 38 },
  { key: "br", dx: 38, dy: 38 },
];

/** Full-size track orb radius (conduits & single-orb crossovers). */
const ORB_R = 19;
/** Spacious orb radius inside a full-bleed machine's `r = 24` central orb bay. */
const MACHINE_ORB_R = 18;
/** Full-bleed tile container half-size (`92×92` flush inside `100×100` ceramic slab) and generous orb bay radius. */
const MACHINE_HALF = 46;
const CHAMBER_R = 24;

interface RenderPieceGroup {
  instanceId: string;
  piece: PlacedPiece;
  cells: BoardCellRef[];
  slabPath: string;
  anchorCenter: Point;
  centroid: Point;
  canRotate: boolean;
  opacity: number;
  highlighted: boolean;
}

interface RenderOrb {
  key: string;
  cellKeyStr: string;
  x: number;
  y: number;
  value: number;
  radius: number;
  scale: number;
  opacity: number;
  headings: readonly OrbHeadingForecast[] | null;
  layer?: "overpass" | "underpass";
  momentumStreak?: number;
  /** Direction of travel in degrees (0°=E, 90°=S, -90°=N, 180°=W) for moving Momentum speed wakes. */
  motionAngleDeg?: number;
  /** Normalized 0..1 visibility envelope for moving Momentum speed wake. */
  motionWakeAlpha?: number;
}

interface MomentumDecayInfo {
  id: string;
  orbId: number;
  x: number;
  y: number;
  prevStreak: number;
  nextStreak: number;
  source: "machine" | "portal" | "echo" | "echo_merge";
}

interface BeatFxItem {
  id: string;
  kind:
    | "multiplier_flash"
    | "adder_surge"
    | "momentum_boost"
    | "momentum_coast"
    | "momentum_expire"
    | "combine"
    | "mana_spark"
    | "sync_snap"
    | "skim_tap"
    | "alt_snap"
    | "clash"
    | "spill"
    | "blocked"
    | "produce"
    | "accumulate_charge"
    | "accumulate_release"
    | "sink_flash";
  x: number;
  y: number;
  t: number;
  dir?: Direction;
  fromDir?: Direction;
  outDir?: Direction;
  inputDirs?: readonly Direction[];
  accent?: string;
  label?: string;
  streak?: number;
  prevStreak?: number;
}

interface ReactiveArcFxItem {
  id: string;
  kind: "retaliation_arc" | "overflow_siphon";
  from: Point;
  to: Point;
  d: string;
  ctrl: Point;
  secondaryArcs?: Array<{ id: string; from: Point; d: string; ctrl: Point }>;
  t: number;
  value: number;
  impactAmount?: number;
}

interface ResonatorWaveFxItem {
  id: string;
  cx: number;
  cy: number;
  value: number;
  t: number;
  axisAngleDeg: number;
  wings: Array<{ key: string; wx: number; wy: number; hasOrb: boolean }>;
}

interface PortalTetherItem {
  id: string;
  from: Point;
  to: Point;
  d: string;
  ctrl: Point;
  mid: Point;
  angleDeg: number;
  mode: "hover" | "warp";
  warpT: number;
}

interface FlowSplitFxItem {
  id: string;
  x: number;
  y: number;
  primaryDir: Direction;
  secondaryDir: Direction;
  t: number;
}

interface CryoHitTarget {
  key: string;
  x: number;
  y: number;
  stoppedByArmor: boolean;
  flareT: number;
}

interface CausalBeamFxItem {
  id: string;
  kind: "shield_beam" | "damage_out" | "cryo_out" | "cryo_in" | "cryo_miss_pass";
  x: number;
  y: number;
  sweepT: number;
  flareT: number;
  opacity: number;
  hit?: boolean;
  endY?: number;
  piercedThrough?: boolean;
  stoppedByArmor?: boolean;
  targets?: CryoHitTarget[];
}

interface IncomingDamageFxItem {
  id: string;
  x: number;
  sweepT: number;
  flareT: number;
  opacity: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface FloatingCallout {
  id: string;
  x: number;
  y: number;
  text: string;
  bg: string;
  border: string;
  color: string;
  scale?: number;
  variant?: "default" | "clash";
  delayMs?: number;
}

interface ClashBurstItem {
  id: string;
  x: number;
  y: number;
  delayMs: number;
}

interface ImpactFxItem {
  id: string;
  kind: "shield";
  x: number;
  y: number;
  t: number;
}

interface ForecastBeamItem {
  id: string;
  kind: "shield" | "damage" | "cryo_out" | "cryo_in" | "clash";
  x: number;
  y: number;
  label?: string;
  hit?: boolean;
  endY?: number;
  piercedThrough?: boolean;
  stoppedByArmor?: boolean;
  targets?: CryoHitTarget[];
}

interface RemovedShiftPiece {
  instanceId: string;
  piece: PlacedPiece;
  slabPath: string;
  anchorCenter: Point;
  centroid: Point;
  cells: BoardCellRef[];
  replaced: boolean;
}

interface ShiftPortVisual {
  key: string;
  kind: "open_out" | "open_in";
  dir: Direction;
  cx: number;
  cy: number;
  powered: boolean;
  opacity: number;
}

interface ShiftFxItem {
  id: string;
  kind: "rotate" | "place" | "upgrade" | "remove";
  x: number;
  y: number;
  bbox: Rect;
  reticlePad: number;
  badgeText: string;
  arcStartDeg?: number;
  arcEndDeg?: number;
  arcCurrentDeg?: number;
  arcCcw?: boolean;
  isFlip?: boolean;
  hasRotation?: boolean;
  slabPath?: string;
  ringT: number;
  fadeOp: number;
  rewireOp: number;
  pulse: number;
  showLabel?: boolean;
}

interface RecentShiftItem {
  id: string;
  slabPath: string;
  bbox: Rect;
  tag: string;
  cellKeys: string[];
}

interface IntroElbowCue {
  key: string;
  instanceId: string;
  label: string;
  clickable: boolean;
  x: number;
  y: number;
  width: number;
}

interface SnapBridge {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  midX: number;
  midY: number;
}

/** Which beat animates `mana_gain` (Dynamo): prefers `machine`, falling back cleanly if skipped. */
function manaGainPhase(anim: TickAnimationState): TickAnimationPhase {
  if (phaseIncluded(anim, "machine")) return "machine";
  if (phaseIncluded(anim, "shields")) return "shields";
  if (phaseIncluded(anim, "offense_player")) return "offense_player";
  return "flow";
}

/**
 * Keeps the rival board's pre-script piece geometry until `shift` beat while
 * merging post-tick runtime `cellStates` for surviving pieces AND reconstructing
 * surviving orbs on soon-to-be-removed pieces from `events` so zero orbs vanish
 * before the `shift` unplug animation.
 */
function buildPreShiftEnemyBoard(
  prevBoard: BoardState,
  nextBoard: BoardState,
  events: readonly TickEvent[],
  pieceDefs: PieceDefs,
): BoardState {
  const nextById = new Map(nextBoard.pieces.map((p) => [p.instanceId, p]));

  const consumedCells = new Set<string>();
  const movedOutOrbIds = new Set<number>();
  const arrivedByCell = new Map<string, Orb>();
  const producedByCell = new Map<string, Orb>();
  const transformToValue = new Map<number, number>();
  const newlyFrozenCells = new Set<string>();

  for (const ev of events) {
    switch (ev.type) {
      case "damage":
        if (ev.sourceSide === "enemy") consumedCells.add(cellKey(ev.x, ev.y));
        break;
      case "shield":
        if (ev.side === "enemy") consumedCells.add(cellKey(ev.x, ev.y));
        break;
      case "slow_hit":
        if (ev.sourceSide === "enemy") consumedCells.add(cellKey(ev.fromX, ev.fromY));
        if (ev.targetSide === "enemy") newlyFrozenCells.add(cellKey(ev.targetX, ev.targetY));
        break;
      case "slow_miss":
        if (ev.sourceSide === "enemy") consumedCells.add(cellKey(ev.fromX, ev.fromY));
        break;
      case "orb_clash":
      case "accumulate_charge":
      case "overheat":
      case "mana_gain":
        if (ev.side === "enemy") consumedCells.add(cellKey(ev.x, ev.y));
        break;
      case "portal_warp":
      case "wrapper_echo":
        if (ev.side === "enemy") {
          consumedCells.add(cellKey(ev.fromX, ev.fromY));
          arrivedByCell.set(cellKey(ev.toX, ev.toY), { id: ev.orbId, value: ev.value });
        }
        break;
      case "harmonic_resonate":
        if (ev.side === "enemy") {
          for (const cell of ev.cells) {
            arrivedByCell.set(cellKey(cell.x, cell.y), { id: cell.orbId, value: cell.toValue });
          }
        }
        break;
      case "shuttle_slide":
        if (ev.side === "enemy") {
          arrivedByCell.set(cellKey(ev.fromX, ev.fromY), { id: ev.orbId, value: ev.toValue });
        }
        break;
      case "combine":
        if (ev.side === "enemy") {
          arrivedByCell.set(cellKey(ev.x, ev.y), { id: ev.orbId, value: ev.outputValue });
        }
        break;
      case "orb_move":
        if (ev.side === "enemy") {
          movedOutOrbIds.add(ev.orbId);
          arrivedByCell.set(cellKey(ev.toX, ev.toY), { id: ev.orbId, value: ev.value });
        }
        break;
      case "orb_spill":
      case "orb_blocked":
      case "split":
      case "skim":
        if (ev.side === "enemy") movedOutOrbIds.add(ev.orbId);
        break;
      case "produce":
      case "accumulate_release":
        if (ev.side === "enemy") producedByCell.set(cellKey(ev.x, ev.y), { id: ev.orbId, value: ev.value });
        break;
      case "transform":
        if (ev.side === "enemy") transformToValue.set(ev.orbId, ev.toValue);
        break;
      default:
        break;
    }
  }

  const withTransform = (orb: Orb): Orb => {
    const v = transformToValue.get(orb.id);
    return v !== undefined ? { id: orb.id, value: v } : orb;
  };

  const pieces: PlacedPiece[] = prevBoard.pieces.map((prevPiece) => {
    const nextPiece = nextById.get(prevPiece.instanceId);
    if (nextPiece) {
      return {
        ...prevPiece,
        cellStates: nextPiece.cellStates,
      };
    }
    const def = pieceDefs[prevPiece.defId];
    const footprint = def ? getPieceCells(prevPiece, def) : [];
    return {
      ...prevPiece,
      cellStates: prevPiece.cellStates.map((cs, ci) => {
        const fp = footprint[ci];
        if (!fp) return { ...cs, orb: null, secondaryOrb: null };
        const k = cellKey(fp.x, fp.y);
        let orb: Orb | null = null;
        const produced = producedByCell.get(k);
        if (produced) {
          orb = withTransform(produced);
        } else if (!consumedCells.has(k)) {
          const arrived = arrivedByCell.get(k);
          if (arrived) {
            orb = withTransform(arrived);
          } else if (cs.orb && !movedOutOrbIds.has(cs.orb.id)) {
            orb = withTransform(cs.orb);
          }
        }
        const frozenTurns =
          cs.frozenTurns > 0 && !newlyFrozenCells.has(k) ? Math.max(0, cs.frozenTurns - 1) : cs.frozenTurns;
        return {
          ...cs,
          orb,
          secondaryOrb: null,
          frozenTurns,
        };
      }),
    };
  });

  return {
    ...nextBoard,
    pieces,
  };
}

/** Smooth rotation curve: silk easeInOutQuad with a tiny mechanical detent settle. */
function shiftRotationEase(u: number): number {
  const c = clamp01(u);
  if (c <= 0) return 0;
  if (c >= 1) return 1;
  if (c < 0.86) return easeInOutQuad(c / 0.86) * 1.025;
  return lerp(1.025, 1, easeOutCubic((c - 0.86) / 0.14));
}

/** Builds an SVG circular arc path from `startDeg` to `endDeg` around `(cx, cy)` with radius `r`. */
function buildCircularArcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number, ccw: boolean): string {
  const sRad = (startDeg * Math.PI) / 180;
  const eRad = (endDeg * Math.PI) / 180;
  const x1 = cx + r * Math.cos(sRad);
  const y1 = cy + r * Math.sin(sRad);
  const x2 = cx + r * Math.cos(eRad);
  const y2 = cy + r * Math.sin(eRad);
  const span = Math.abs(endDeg - startDeg);
  const largeArc = span > 180 ? 1 : 0;
  const sweepFlag = ccw ? 0 : 1;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${largeArc} ${sweepFlag} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/** Shortest signed rotation delta in degrees from `from` to `to` (e.g. `3 → 0` is `+90°`, `0 → 3` is `-90°`). */
function shortestRotationDeltaDeg(from: Rotation, to: Rotation): number {
  const rawSteps = (((to - from) % 4) + 4) % 4;
  const signedSteps = rawSteps === 3 ? -1 : rawSteps;
  return signedSteps * 90;
}

function headingNotchColor(kind: OrbHeadingForecast["kind"], secondary?: boolean): string {
  switch (kind) {
    case "spill":
      return PALETTE.dmg;
    case "clash":
      return PALETTE.orbHot;
    case "blocked":
      return PALETTE.ice;
    case "hold":
      return PALETTE.sync;
    case "move":
    default:
      return secondary ? PALETTE.skimmer : PALETTE.ink;
  }
}

function trailAccentColor(kind: OrbBreadcrumbTrail["kind"]): string {
  switch (kind) {
    case "dmg":
      return PALETTE.dmg;
    case "shd":
      return PALETTE.shield;
    case "ice":
      return PALETTE.slow;
    case "spill":
      return PALETTE.orbHot;
    case "move":
    default:
      return PALETTE.orb;
  }
}

/** Smooth ingestion/ejection radius curve between conduits (`19`) and full-bleed machine bays (`18`). */
function flowOrbRadius(fromMachine: boolean, toMachine: boolean, rawT: number): number {
  if (fromMachine && !toMachine) {
    return lerp(MACHINE_ORB_R, ORB_R, easeOutCubic(clamp01(rawT / 0.55)));
  }
  if (!fromMachine && toMachine) {
    return lerp(ORB_R, MACHINE_ORB_R, easeInOutQuad(clamp01((rawT - 0.45) / 0.55)));
  }
  if (fromMachine && toMachine) {
    return MACHINE_ORB_R + Math.sin(clamp01(rawT) * Math.PI) * 1.4;
  }
  return ORB_R;
}

function OrbNode(props: {
  x: number;
  y: number;
  value: number;
  radius?: number;
  scale?: number;
  opacity?: number;
  headings?: readonly OrbHeadingForecast[] | null;
  forecastScrub?: boolean;
  counterRotateDeg?: number;
  layer?: "overpass" | "underpass";
  momentumStreak?: number;
  motionAngleDeg?: number;
  motionWakeAlpha?: number;
}) {
  const profile = () => orbColorProfile(props.value);
  const scale = () => props.scale ?? 1;
  const baseOpacity = () => props.opacity ?? 1;
  const contentOpacity = () => (props.forecastScrub ? 0.8 : 1);
  const r = () => props.radius ?? ORB_R;
  const compact = () => r() <= 16.5;
  const notchReach = () => (compact() ? 5.2 : 7.5);
  const notchHalf = () => (compact() ? 4.0 : 5.5);
  const streak = () => props.momentumStreak ?? 0;
  const showMomentum = () => streak() > 0 && r() >= 9.5;
  const compactBadge = () => r() < 13.5;
  const streakRimColor = () => (streak() >= 3 ? "#C2410C" : streak() === 2 ? "#EA580C" : PALETTE.momentum);
  const streakBadgeFill = () => (streak() >= 3 ? "#9A3412" : streak() === 2 ? "#C2410C" : PALETTE.momentum);
  const streakHaloFill = () =>
    streak() >= 3 ? "rgba(234, 88, 12, 0.24)" : streak() === 2 ? "rgba(234, 88, 12, 0.20)" : "rgba(234, 88, 12, 0.16)";
  const streakHaloR = () => r() + (streak() >= 3 ? 6.6 : streak() === 2 ? 5.2 : 4.2);
  const streakLabel = () => `»${streak()}`;
  const streakPillH = () => (compactBadge() ? 13 : 15);
  const streakPillW = () =>
    compactBadge()
      ? Math.max(17.5, streakLabel().length * 5.6 + 6.5)
      : Math.max(21, streakLabel().length * 6.5 + 8);
  const streakFontSize = () => (compactBadge() ? "8.2" : "9.5");
  const fontSize = () => {
    if (r() < 12) return props.value >= 10 ? "9.5" : "11";
    if (r() <= 13.5) return props.value >= 10 ? "10.5" : "12";
    if (compact()) return props.value >= 10 ? "12" : "13.5";
    return props.value >= 10 ? "15" : "17";
  };

  return (
    <g
      transform={`translate(${props.x.toFixed(1)}, ${props.y.toFixed(1)}) scale(${scale().toFixed(3)})`}
      opacity={baseOpacity()}
      pointer-events="none"
    >
      {/* Opaque slab underlay beneath projected forecast orbs so tracks NEVER bleed through */}
      <Show when={props.forecastScrub}>
        <circle cx={0} cy={0} r={r()} fill={PALETTE.slab} opacity={1} />
      </Show>

      {/* Dual-crossover overpass elevation shadow + crisp white halo lifting Lane A above the bridge */}
      <Show when={props.layer === "overpass"}>
        <circle cx={0} cy={2.6} r={r() + 0.8} fill="rgba(29, 28, 26, 0.28)" />
        <circle cx={0} cy={0} r={r() + 2.1} fill={PALETTE.slab} opacity={0.95} />
      </Show>

      {/* Dual-crossover underpass subtle recessed rim grounding Lane B inside the tunnel mouth */}
      <Show when={props.layer === "underpass"}>
        <circle cx={0} cy={0} r={r() + 1.8} fill="none" stroke="rgba(29, 28, 26, 0.28)" stroke-width={2} />
      </Show>

      <g opacity={contentOpacity()}>
        {/* Crisp 1–2 chevron copper speed wake + subtle slipstream afterimage when streaking orb is in motion */}
        <Show when={showMomentum() && props.motionAngleDeg != null && (props.motionWakeAlpha ?? 0) > 0.02}>
          {(() => {
            const wakeOp = () => clamp01(props.motionWakeAlpha ?? 0);
            const chev1X = () => -(r() + 4.5);
            const chev2X = () => -(r() + 10.2);
            const chevH1 = () => Math.max(4.4, r() * 0.36);
            const chevD1 = () => Math.max(3.4, r() * 0.27);
            const chevH2 = () => Math.max(3.6, r() * 0.29);
            const chevD2 = () => Math.max(2.8, r() * 0.22);
            return (
              <g transform={`rotate(${(props.motionAngleDeg ?? 0).toFixed(1)})`}>
                <circle
                  cx={-(r() * 0.36)}
                  cy={0}
                  r={r() * 0.88}
                  fill={streakHaloFill()}
                  opacity={wakeOp() * 0.85}
                />
                <polyline
                  points={`${(chev1X() - chevD1()).toFixed(1)},${(-chevH1()).toFixed(1)} ${chev1X().toFixed(1)},0 ${(chev1X() - chevD1()).toFixed(1)},${chevH1().toFixed(1)}`}
                  fill="none"
                  stroke={streak() >= 3 ? "#F59E0B" : streakRimColor()}
                  stroke-width={streak() >= 2 ? 2.4 : 2.0}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  opacity={wakeOp() * (streak() >= 2 ? 0.92 : 0.78)}
                />
                <Show when={streak() >= 2}>
                  <polyline
                    points={`${(chev2X() - chevD2()).toFixed(1)},${(-chevH2()).toFixed(1)} ${chev2X().toFixed(1)},0 ${(chev2X() - chevD2()).toFixed(1)},${chevH2().toFixed(1)}`}
                    fill="none"
                    stroke={streakRimColor()}
                    stroke-width={streak() >= 3 ? 2.1 : 1.75}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    opacity={wakeOp() * (streak() >= 3 ? 0.68 : 0.52)}
                  />
                </Show>
              </g>
            );
          })()}
        </Show>

        {/* Warm amber-copper halo + tiered copper speed rim: »1 dashed, »2 solid, »3+ bold double-stroke hot copper */}
        <Show when={showMomentum()}>
          <circle cx={0} cy={0} r={streakHaloR()} fill={streakHaloFill()} />
          <circle
            cx={0}
            cy={0}
            r={r() + (streak() >= 3 ? 2.7 : 2.9)}
            fill="none"
            stroke={streakRimColor()}
            stroke-width={streak() >= 3 ? 2.7 : streak() === 2 ? 2.5 : 2.1}
            stroke-dasharray={streak() === 1 ? "5.2 2.6" : undefined}
            stroke-linecap={streak() === 1 ? "round" : undefined}
            opacity={0.98}
          />
          <Show when={streak() >= 3}>
            <circle
              cx={0}
              cy={0}
              r={r() + 5.6}
              fill="none"
              stroke="#F59E0B"
              stroke-width={1.7}
              opacity={0.94}
            />
          </Show>
        </Show>

        {/* Crisp Heading Notch(es), Flat Latch-Hold Bar (sync_gate), or Ice-Blue Stop Bar (⊤) on orb rim */}
        <Show when={props.headings && props.headings.length > 0}>
          <For each={props.headings ?? []} keyed={(h) => `${h.dir}-${h.kind}`}>
            {(h) => {
              const angle = () => dirAngleDeg(h().dir);
              const col = () => headingNotchColor(h().kind, h().secondary);
              const nReach = () => (h().secondary ? notchReach() * 0.72 : notchReach());
              const nHalf = () => (h().secondary ? notchHalf() * 0.72 : notchHalf());
              return (
                <g transform={`rotate(${angle()})`}>
                  <Switch>
                    <Match when={h().kind === "blocked"}>
                      {/* Crisp bold perpendicular ice-blue stop bar (⊤) across the heading edge */}
                      <g stroke-linecap="round" stroke-linejoin="round">
                        <line x1={r() - 1} y1={0} x2={r() + 5.5} y2={0} stroke={PALETTE.slab} stroke-width={5.6} />
                        <line x1={r() + 5.5} y1={-7.5} x2={r() + 5.5} y2={7.5} stroke={PALETTE.slab} stroke-width={6.2} />
                        <line x1={r() - 1} y1={0} x2={r() + 5.5} y2={0} stroke={PALETTE.ice} stroke-width={3.2} />
                        <line x1={r() + 5.5} y1={-7.5} x2={r() + 5.5} y2={7.5} stroke={PALETTE.ice} stroke-width={3.6} />
                      </g>
                    </Match>
                    <Match when={h().kind === "hold"}>
                      {/* Crisp flat machined steel-amber latch-hold bar (waiting for sync partner) */}
                      <g stroke-linecap="round">
                        <line x1={r() + 3.5} y1={-7} x2={r() + 3.5} y2={7} stroke={PALETTE.slab} stroke-width={5.6} />
                        <line x1={r() + 3.5} y1={-7} x2={r() + 3.5} y2={7} stroke={PALETTE.sync} stroke-width={3.2} />
                        <circle cx={r() + 3.5} cy={0} r={2} fill="#F59E0B" />
                      </g>
                    </Match>
                    <Match when={true}>
                      <>
                        <polygon
                          points={`${r() - 1},${-nHalf()} ${r() + nReach()},0 ${r() - 1},${nHalf()}`}
                          fill={col()}
                          stroke={PALETTE.slab}
                          stroke-width={h().secondary ? 1.1 : 1.4}
                          stroke-linejoin="round"
                        />
                        <Show when={h().kind === "clash"}>
                          <polyline
                            points={`${r() + nReach() - 1},${-nHalf()} ${r() + nReach() + 4.5},0 ${r() + nReach() - 1},${nHalf()}`}
                            fill="none"
                            stroke={col()}
                            stroke-width={2}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </Show>
                      </>
                    </Match>
                  </Switch>
                </g>
              );
            }}
          </For>
        </Show>

        {/* Solid flat orb body */}
        <circle
          cx={0}
          cy={0}
          r={r()}
          fill={profile().fill}
          stroke={profile().stroke}
          stroke-width={compact() ? 1.8 : 2}
          stroke-dasharray={props.forecastScrub ? "3.5 2.5" : undefined}
        />

        {/* Crisp centered Archivo 800 numeral (counter-rotated during tile spin for crisp legibility) */}
        <text
          x={0}
          y={0.7}
          text-anchor="middle"
          dominant-baseline="central"
          fill={profile().text}
          font-family="var(--font-sans)"
          font-size={fontSize()}
          font-weight={800}
          letter-spacing="-0.02em"
          transform={
            props.counterRotateDeg && Math.abs(props.counterRotateDeg) > 0.05
              ? `rotate(${props.counterRotateDeg.toFixed(2)})`
              : undefined
          }
        >
          {props.value}
        </text>

        {/* Crisp high-contrast Momentum streak pill tucked cleanly on NE diagonal rim (always visible down to r>=9.5) */}
        <Show when={showMomentum()}>
          <g
            transform={`translate(${(r() * 0.72).toFixed(1)}, ${(-r() * 0.74).toFixed(1)})${
              props.counterRotateDeg && Math.abs(props.counterRotateDeg) > 0.05
                ? ` rotate(${props.counterRotateDeg.toFixed(2)})`
                : ""
            }`}
          >
            <rect
              x={-streakPillW() / 2}
              y={-streakPillH() / 2}
              width={streakPillW()}
              height={streakPillH()}
              rx={streakPillH() / 2}
              fill={streakBadgeFill()}
              stroke={PALETTE.slab}
              stroke-width={compactBadge() ? 1.5 : 1.8}
            />
            <text
              x={0}
              y={0.4}
              text-anchor="middle"
              dominant-baseline="central"
              fill={streak() >= 3 ? "#FDE68A" : "#FFFFFF"}
              font-family="var(--font-mono)"
              font-size={streakFontSize()}
              font-weight={800}
              letter-spacing="-0.02em"
            >
              {streakLabel()}
            </text>
          </g>
        </Show>
      </g>
    </g>
  );
}

function CornerChip(props: { x: number; y: number; align: "left" | "right"; chip: CellEcho; past?: boolean }) {
  const colors = () =>
    props.past && props.chip.tone === "neutral"
      ? { bg: "#EFECE4", stroke: PALETTE.hairline, text: PALETTE.ink2 }
      : echoToneColors(props.chip.tone);

  const width = () => {
    const len = props.chip.text.length;
    return Math.min(46, Math.max(20, len * 6.4 + 9));
  };

  const rx = () => (props.align === "left" ? props.x : props.x - width());

  return (
    <g pointer-events="none">
      <rect
        x={rx()}
        y={props.y}
        width={width()}
        height={16}
        rx={3}
        fill={colors().bg}
        stroke={colors().stroke}
        stroke-width={1.1}
      />
      <text
        x={rx() + width() / 2}
        y={props.y + 8.5}
        text-anchor="middle"
        dominant-baseline="central"
        fill={colors().text}
        font-family="var(--font-mono)"
        font-size="9.5"
        font-weight={700}
      >
        {props.chip.text}
      </text>
    </g>
  );
}

/** Exact SVG bounding box enclosing a set of grid cells. */
function cellsBoundingBox(cells: ReadonlyArray<{ x: number; y: number }>, fallbackCell?: { x: number; y: number }): Rect {
  if (cells.length === 0) {
    const o = cellOrigin(fallbackCell?.x ?? 0, fallbackCell?.y ?? 0);
    return { x: o.x, y: o.y, width: CELL_SIZE, height: CELL_SIZE };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of cells) {
    const o = cellOrigin(c.x, c.y);
    if (o.x < minX) minX = o.x;
    if (o.y < minY) minY = o.y;
    if (o.x + CELL_SIZE > maxX) maxX = o.x + CELL_SIZE;
    if (o.y + CELL_SIZE > maxY) maxY = o.y + CELL_SIZE;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Unified polarity-mismatch seam warning glyph rendered identically on placed boards (Layer 5.5)
 * and live placement ghosts (Layer 7):
 * - `out_out` (`▶ ✕ ◀`): opposing vermilion stub nozzles + bold vermilion seam bar + circular `✕` badge.
 * - `in_in` (`∪ ✕ ∩`): opposing blush socket arcs + amber-vermilion hatched bar + rounded diamond `✕` badge.
 */
function MismatchSeamGlyph(props: { seam: MismatchSeam; opacity?: number }) {
  const angle = () => (props.seam.orientation === "vertical" ? 90 : 0);
  const op = () => props.opacity ?? 1;

  return (
    <g
      transform={`translate(${props.seam.x.toFixed(1)}, ${props.seam.y.toFixed(1)}) rotate(${angle()})`}
      opacity={op()}
      pointer-events="none"
    >
      <Show
        when={props.seam.kind === "out_out"}
        fallback={
          <g>
            {/* Facing tightened dead input socket rims (∪ ∩) flanking the gutter */}
            <path
              d="M -3.2,-9 A 7.6,7.6 0 0,0 -3.2,9"
              fill="#FCEAE7"
              stroke="#D9462F"
              stroke-width={2}
              stroke-linecap="round"
            />
            <path
              d="M 3.2,-9 A 7.6,7.6 0 0,1 3.2,9"
              fill="#FCEAE7"
              stroke="#D9462F"
              stroke-width={2}
              stroke-linecap="round"
            />
            {/* Warm vermilion-amber hatched conflict seam bar along the gutter */}
            <line
              x1={0}
              y1={-22}
              x2={0}
              y2={22}
              stroke={PALETTE.slab}
              stroke-width={6.2}
              stroke-linecap="round"
              opacity={0.94}
            />
            <line
              x1={0}
              y1={-21}
              x2={0}
              y2={21}
              stroke="#E68A1E"
              stroke-width={3.2}
              stroke-linecap="round"
            />
            <line
              x1={0}
              y1={-21}
              x2={0}
              y2={21}
              stroke="#D9462F"
              stroke-width={3.2}
              stroke-dasharray="4 4"
              stroke-linecap="butt"
            />
            {/* Crisp rounded-diamond warning badge with razor-sharp vermilion ✕ */}
            <rect
              x={-8.2}
              y={-8.2}
              width={16.4}
              height={16.4}
              rx={3}
              transform="rotate(45)"
              fill={PALETTE.slab}
            />
            <rect
              x={-6.8}
              y={-6.8}
              width={13.6}
              height={13.6}
              rx={2.5}
              transform="rotate(45)"
              fill="#FEF2F0"
              stroke="#D9462F"
              stroke-width={1.8}
            />
            <path
              d="M -3.2,-3.2 L 3.2,3.2 M 3.2,-3.2 L -3.2,3.2"
              fill="none"
              stroke="#D9462F"
              stroke-width={2.1}
              stroke-linecap="round"
            />
          </g>
        }
      >
        <g class={{ "pcb-mismatch-pulse": props.seam.powered }}>
          {/* Two tightened opposing vermilion output stubs (▶ ◀) pointing head-on into the conflict */}
          <polygon
            points="-13,-5.8 -6,-4.4 -3.2,-2.2 -3.2,2.2 -6,4.4 -13,5.8"
            fill={PALETTE.dmg}
            stroke={PALETTE.slab}
            stroke-width={1.1}
            stroke-linejoin="round"
          />
          <polygon
            points="13,-5.8 6,-4.4 3.2,-2.2 3.2,2.2 6,4.4 13,5.8"
            fill={PALETTE.dmg}
            stroke={PALETTE.slab}
            stroke-width={1.1}
            stroke-linejoin="round"
          />
          {/* Bold vermilion conflict seam bar across the gutter */}
          <line
            x1={0}
            y1={-23}
            x2={0}
            y2={23}
            stroke={PALETTE.slab}
            stroke-width={6.8}
            stroke-linecap="round"
            opacity={0.94}
          />
          <line
            x1={0}
            y1={-22}
            x2={0}
            y2={22}
            stroke={PALETTE.dmg}
            stroke-width={3.6}
            stroke-linecap="round"
          />
          {/* Subtle powered conflict halo ring */}
          <Show when={props.seam.powered}>
            <circle
              cx={0}
              cy={0}
              r={12}
              fill="none"
              stroke={PALETTE.dmg}
              stroke-width={1.8}
              opacity={0.45}
            />
          </Show>
          {/* Crisp circular vermilion ✕ warning badge (r = 8.5, white ✕) */}
          <circle cx={0} cy={0} r={10.3} fill={PALETTE.slab} />
          <circle cx={0} cy={0} r={8.5} fill={PALETTE.dmg} stroke="#9E2213" stroke-width={1.2} />
          <path
            d="M -3.5,-3.5 L 3.5,3.5 M 3.5,-3.5 L -3.5,3.5"
            fill="none"
            stroke="#FBFAF6"
            stroke-width={2.2}
            stroke-linecap="round"
          />
        </g>
      </Show>
    </g>
  );
}

export function PcbBoard(
  props: PcbBoardProps & {
    onFlipPiece?: (instanceId: string) => void;
    recentShiftById?: ReadonlyMap<string, "place" | "rotate" | "flip"> | null;
  },
) {
  const cols = () => props.board.width;
  const rows = () => props.board.height;
  const vb = createMemo(() => boardViewBox(cols(), rows()));
  const idPrefix = () => `mat-${props.side}`;
  const animNow = () => props.animation ?? null;

  // Grid cells for hit targets & crosshairs
  const gridCells = createMemo(() => {
    const out: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < rows(); y++) {
      for (let x = 0; x < cols(); x++) {
        out.push({ x, y });
      }
    }
    return out;
  });

  // Cutting-mat '+' intersection crosshairs at every grid corner
  const crosshairs = createMemo(() => {
    const pts: Array<{ key: string; x: number; y: number }> = [];
    const cCount = cols();
    const rCount = rows();
    for (let iy = 0; iy <= rCount; iy++) {
      const y = BOARD_PAD + iy * CELL_STRIDE - GUTTER / 2;
      for (let ix = 0; ix <= cCount; ix++) {
        const x = BOARD_PAD + ix * CELL_STRIDE - GUTTER / 2;
        pts.push({ key: `${ix},${iy}`, x, y });
      }
    }
    return pts;
  });

  // Reconstructed pre-script enemy board (preserves soon-to-be-removed pieces + their surviving orbs!)
  const preShiftEnemyBoard = createMemo<BoardState | null>(() => {
    const anim = animNow();
    if (!anim || props.side !== "enemy" || !anim.hasShift) return null;
    return buildPreShiftEnemyBoard(anim.prevState.enemy.board, anim.nextState.enemy.board, anim.events, props.pieceDefs);
  });

  // Switch displayed board to nextState once `flow` finishes, preserving pre-script enemy pieces until `shift`
  const displayBoard = createMemo(() => {
    const anim = animNow();
    if (!anim) return props.board;
    if (anim.phase === "flow") return anim.prevState[props.side].board;
    if (props.side === "enemy" && anim.hasShift && anim.phase !== "shift") {
      return preShiftEnemyBoard() ?? anim.nextState.enemy.board;
    }
    return anim.nextState[props.side].board;
  });

  const cellMap = createMemo(() => getBoardCellMap(displayBoard(), props.pieceDefs));

  const prevFrozenKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim) return set;
    const prevMap = getBoardCellMap(anim.prevState[props.side].board, props.pieceDefs);
    for (const ref of prevMap.values()) {
      if (ref.state.frozenTurns > 0) set.add(cellKey(ref.x, ref.y));
    }
    return set;
  });

  const newlyFrozenHitTime = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, number>();
    if (!anim) return map;
    const side = props.side;
    const entryY = side === "player" ? 0 : vb().height;
    const dirSign = side === "player" ? 1 : -1;
    // Group per piercing shot so each tile's hatched ice rim locks on right as the sweeping beam reaches it
    const shots = new Map<string, Array<Extract<TickEvent, { type: "slow_hit" }>>>();
    for (const ev of anim.events) {
      if (ev.type === "slow_hit" && ev.targetSide === side) {
        const shotKey = `${ev.sourceSide}:${ev.fromX}:${ev.fromY}:${ev.targetX}`;
        const list = shots.get(shotKey);
        if (list) list.push(ev);
        else shots.set(shotKey, [ev]);
      }
    }
    for (const list of shots.values()) {
      const sorted = [...list].sort((a, b) => (side === "player" ? a.targetY - b.targetY : b.targetY - a.targetY));
      const last = sorted[sorted.length - 1];
      const stoppedByArmor = Boolean(last.stoppedByArmor);
      const endY = stoppedByArmor
        ? cellCenter(last.targetX, last.targetY).y - dirSign * (CELL_SIZE / 2 - 6)
        : side === "player"
          ? vb().height + 18
          : -18;
      const span = Math.max(1, Math.abs(endY - entryY));
      for (const hit of sorted) {
        const cy = cellCenter(hit.targetX, hit.targetY).y;
        const reachFrac = hit.stoppedByArmor ? 0.92 : clamp01(Math.abs(cy - entryY) / span);
        const uReach = 1 - Math.cbrt(Math.max(0, 1 - reachFrac));
        const hitAtT = 0.26 + 0.36 * uReach;
        const k = cellKey(hit.targetX, hit.targetY);
        const prev = map.get(k);
        if (prev === undefined || hitAtT < prev) map.set(k, hitAtT);
      }
    }
    return map;
  });

  /** Delays newly-applied Cryo freeze border until the opposing side's frost lance actually reaches each tile! */
  const isCellVisiblyFrozen = (ref: BoardCellRef): boolean => {
    if (ref.state.frozenTurns <= 0) return false;
    const anim = animNow();
    if (!anim) return true;
    const k = cellKey(ref.x, ref.y);
    if (prevFrozenKeys().has(k)) return true;
    const hitAt = newlyFrozenHitTime().get(k);
    if (hitAt === undefined) return true;
    const opposingSide = props.side === "player" ? "enemy" : "player";
    if (offensePhasePassed(anim, opposingSide)) return true;
    const opT = offensePhaseProgress(anim, opposingSide);
    return opT >= hitAt;
  };

  const blockedSet = createMemo(() => {
    const s = new Set<string>();
    for (const c of displayBoard().blockedCells ?? []) s.add(cellKey(c.x, c.y));
    return s;
  });

  const blockedList = createMemo(() => displayBoard().blockedCells ?? []);

  // Powered vs unpowered circuit topology (BFS from producers)
  const poweredCells = createMemo(() =>
    computePoweredCells(displayBoard(), props.pieceDefs, props.hiddenInstanceId),
  );

  // Seam-based rendering (each seam classified ONCE)
  const seamAnalysis = createMemo(() =>
    computeBoardSeams(displayBoard(), props.pieceDefs, poweredCells(), props.hiddenInstanceId),
  );

  // Past (BL) echoes & Next-tick (BR + orb headings) forecasts
  const cellEchoes = createMemo(() => computeCellEchoes(props.lastTickEvents, props.side));
  const cellForecasts = createMemo(() => computeCellForecasts(props.nextTickPreview, props.side));

  // Provenance highlighting helper (non-null Set — even empty — activates cross-board dimming)
  const hasHighlight = () => props.highlightedCells != null;
  const isCellHighlighted = (key: string) => Boolean(props.highlightedCells?.has(key));

  // Forecast Spotlight active cells (when hovering/pinning +1 / +2 / +3)
  const forecastActiveCells = createMemo<Set<string>>(() => {
    const set = new Set<string>();
    if (!props.spotlightForecast || animNow()) return set;
    const side = props.side;
    const preview = props.nextTickPreview;
    if (preview) {
      for (const ev of preview.events) {
        switch (ev.type) {
          case "orb_move":
          case "orb_blocked":
            if (ev.side === side) {
              set.add(cellKey(ev.fromX, ev.fromY));
              set.add(cellKey(ev.toX, ev.toY));
            }
            break;
          case "orb_spill":
            if (ev.side === side) set.add(cellKey(ev.fromX, ev.fromY));
            break;
          case "orb_clash":
          case "shield":
          case "transform":
          case "accumulate_charge":
          case "accumulate_release":
          case "produce":
          case "alt_flip":
          case "split":
          case "mana_gain":
          case "skim":
          case "combine":
            if (ev.side === side) set.add(cellKey(ev.x, ev.y));
            break;
          case "sync_release":
            if (ev.side === side) {
              for (const cell of ev.cells) set.add(cellKey(cell.x, cell.y));
            }
            break;
          case "portal_warp":
          case "wrapper_echo":
            if (ev.side === side) {
              set.add(cellKey(ev.fromX, ev.fromY));
              set.add(cellKey(ev.toX, ev.toY));
            }
            break;
          case "harmonic_resonate":
            if (ev.side === side) {
              for (const cell of ev.cells) set.add(cellKey(cell.x, cell.y));
            }
            break;
          case "shuttle_slide":
            if (ev.side === side) {
              set.add(cellKey(ev.fromX, ev.fromY));
              set.add(cellKey(ev.toX, ev.toY));
            }
            break;
          case "damage":
            if (ev.sourceSide === side) set.add(cellKey(ev.x, ev.y));
            break;
          case "slow_hit":
            if (ev.sourceSide === side) set.add(cellKey(ev.fromX, ev.fromY));
            if (ev.targetSide === side) set.add(cellKey(ev.targetX, ev.targetY));
            break;
          case "slow_miss":
            if (ev.sourceSide === side) set.add(cellKey(ev.fromX, ev.fromY));
            break;
          case "script_event":
            if (side === "enemy" && ev.actions) {
              for (const act of ev.actions) set.add(cellKey(act.x, act.y));
            }
            break;
          default:
            break;
        }
      }
    }
    if (props.scrubTrails) {
      for (const tr of props.scrubTrails) {
        for (const pt of tr.points) set.add(cellKey(pt.x, pt.y));
      }
    }
    return set;
  });

  // Compute opacity factor for a cell under hover provenance or forecast spotlight (ALWAYS 1 during animations!)
  const cellDimOpacity = (k: string): number => {
    if (animNow()) return 1;
    if (hasHighlight()) return isCellHighlighted(k) ? 1 : 0.3;
    if (props.spotlightForecast) {
      return forecastActiveCells().has(k) ? 1 : 0.52;
    }
    return 1;
  };

  // Cells that currently have an orb sitting inside/on top of them (used to fade quiet empty-chamber watermarks)
  const orbOccupiedCells = createMemo(() => {
    const set = new Set<string>();
    const anim = animNow();
    const side = props.side;
    if (anim) {
      if (anim.phase === "flow") return set;
      const activeMap = cellMap();
      const producedIds = new Set<number>();
      const accumRelIds = new Set<number>();
      const portalWarpIds = new Set<number>();
      for (const ev of anim.events) {
        if (ev.type === "produce" && ev.side === side) producedIds.add(ev.orbId);
        else if (ev.type === "accumulate_release" && ev.side === side) accumRelIds.add(ev.orbId);
        else if ((ev.type === "portal_warp" || ev.type === "wrapper_echo") && ev.side === side) portalWarpIds.add(ev.orbId);
      }
      const machineStarted = phaseReached(anim, "machine");
      const machineFinished = phasePassed(anim, "machine");
      for (const ref of activeMap.values()) {
        const hasA =
          ref.state.orb &&
          (machineStarted || (!producedIds.has(ref.state.orb.id) && !accumRelIds.has(ref.state.orb.id))) &&
          (machineFinished || !portalWarpIds.has(ref.state.orb.id) || (anim.phase === "machine" && anim.phaseProgress >= 0.52));
        const hasB = Boolean(ref.state.secondaryOrb);
        if (hasA || hasB) set.add(cellKey(ref.x, ref.y));
      }
      const mgPhase = manaGainPhase(anim);
      // Also mark cells holding orbs chambered in sinks/accumulators/portals before their beat
      for (const ev of anim.events) {
        if (ev.type === "damage" && ev.sourceSide === side && !offensePhasePassed(anim, side)) {
          set.add(cellKey(ev.x, ev.y));
        } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === side && !offensePhasePassed(anim, side)) {
          set.add(cellKey(ev.fromX, ev.fromY));
        } else if (ev.type === "shield" && ev.side === side && anim.phase === "shields") {
          set.add(cellKey(ev.x, ev.y));
        } else if (ev.type === "mana_gain" && ev.side === side && !phasePassed(anim, mgPhase)) {
          set.add(cellKey(ev.x, ev.y));
        } else if ((ev.type === "portal_warp" || ev.type === "wrapper_echo") && ev.side === side && (!machineStarted || (anim.phase === "machine" && anim.phaseProgress < 0.44))) {
          set.add(cellKey(ev.fromX, ev.fromY));
        } else if (ev.type === "wrapper_echo" && ev.side === side) {
          // Keep +IN marked occupied whenever a fresh orb is waiting there to merge with the incoming hop!
          const toKey = cellKey(ev.toX, ev.toY);
          const hasFreshMove = anim.events.some(
            (m) => m.type === "orb_move" && m.side === side && m.toX === ev.toX && m.toY === ev.toY,
          );
          if (hasFreshMove) set.add(toKey);
        } else if (ev.type === "accumulate_charge" && ev.side === side && !phasePassed(anim, "machine")) {
          set.add(cellKey(ev.x, ev.y));
        }
      }
      return set;
    }
    for (const ref of cellMap().values()) {
      if (ref.piece.instanceId === props.hiddenInstanceId) continue;
      if (ref.state.orb || ref.state.secondaryOrb) set.add(cellKey(ref.x, ref.y));
    }
    return set;
  });

  // Transform, Combine, Momentum, Harmonic & Resonator cells flashing during the `machine` beat
  const transformingCellKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "transform" && ev.side === props.side) {
        set.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "harmonic_resonate" && ev.side === props.side) {
        for (const cell of ev.cells) set.add(cellKey(cell.x, cell.y));
      } else if (ev.type === "shuttle_slide" && ev.side === props.side) {
        set.add(cellKey(ev.fromX, ev.fromY));
      }
    }
    return set;
  });

  const harmonicResonatingIds = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "harmonic_resonate" && ev.side === props.side) {
        set.add(ev.instanceId);
      }
    }
    return set;
  });

  const wrapperEchoPairs = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, number>();
    if (!anim || anim.phase !== "machine") return map;
    const mt = clamp01(anim.phaseProgress);
    for (const ev of anim.events) {
      if (ev.type === "wrapper_echo" && ev.side === props.side) {
        map.set(`${ev.fromX},${ev.fromY}->${ev.toX},${ev.toY}`, mt);
      }
    }
    return map;
  });

  const shuttleSlideByPiece = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, { fromLane: 0 | 1; toLane: 0 | 1; t: number }>();
    if (!anim) return map;
    const inMachine = anim.phase === "machine";
    const beforeMachine = !phaseReached(anim, "machine");
    const t = inMachine ? clamp01(anim.phaseProgress) : beforeMachine ? 0 : 1;
    for (const ev of anim.events) {
      if (ev.type === "shuttle_slide" && ev.side === props.side) {
        const fromLane: 0 | 1 = ev.toLane === 0 ? 1 : 0;
        map.set(ev.instanceId, { fromLane, toLane: ev.toLane, t });
      }
    }
    return map;
  });

  const combiningCellKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "combine" && ev.side === props.side) {
        set.add(cellKey(ev.x, ev.y));
      }
    }
    return set;
  });

  const momentumFlashMap = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, { t: number; streak: number }>();
    if (!anim || anim.phase !== "machine") return map;
    const t = clamp01(anim.phaseProgress);
    for (const ev of anim.events) {
      if (ev.type === "transform" && ev.side === props.side && ev.momentumStreak != null) {
        map.set(cellKey(ev.x, ev.y), { t, streak: ev.momentumStreak });
      }
    }
    return map;
  });

  const momentumFlashKeys = createMemo(() => new Set(momentumFlashMap().keys()));

  const momentumTickKey = createMemo(() => {
    const anim = animNow();
    return anim ? `${anim.tickId}:${props.side}` : "";
  });

  // Per-tick Momentum streak transitions (computed once per tick): tracks carried prevStreak,
  // post-tile nextStreak, coasting orbs (prev > next > 0), and expired orbs (prev > 0 -> 0).
  const momentumTickMeta = createMemo(() => {
    const prevStreakByOrbId = new Map<number, number>();
    const nextStreakByOrbId = new Map<number, number>();
    const coastingOrbIds = new Set<number>();
    const decayEvents: MomentumDecayInfo[] = [];

    if (!momentumTickKey()) {
      return { prevStreakByOrbId, nextStreakByOrbId, coastingOrbIds, decayEvents };
    }
    const anim = untrack(animNow);
    if (!anim) {
      return { prevStreakByOrbId, nextStreakByOrbId, coastingOrbIds, decayEvents };
    }

    const side = props.side;
    const prevBoard = anim.prevState[side].board;
    const nextBoard = anim.nextState[side].board;
    const events = anim.events;
    const prevMap = getBoardCellMap(prevBoard, props.pieceDefs);
    const nextMap = getBoardCellMap(nextBoard, props.pieceDefs);

    for (const ref of prevMap.values()) {
      if (ref.state.orb?.momentumStreak) prevStreakByOrbId.set(ref.state.orb.id, ref.state.orb.momentumStreak);
      if (ref.state.secondaryOrb?.momentumStreak) {
        prevStreakByOrbId.set(ref.state.secondaryOrb.id, ref.state.secondaryOrb.momentumStreak);
      }
    }

    const portalWarpIds = new Set<number>();
    const wrapperEchoIds = new Set<number>();
    const wrapperEchoDestCells = new Set<string>();
    const combineCells = new Map<string, number>();

    for (const ev of events) {
      if (ev.type === "split" && ev.side === side) {
        const parentStreak = prevStreakByOrbId.get(ev.orbId);
        if (parentStreak) prevStreakByOrbId.set(ev.secondaryOrbId, parentStreak);
      } else if (ev.type === "portal_warp" && ev.side === side) {
        portalWarpIds.add(ev.orbId);
      } else if (ev.type === "wrapper_echo" && ev.side === side) {
        wrapperEchoIds.add(ev.orbId);
        wrapperEchoDestCells.add(cellKey(ev.toX, ev.toY));
      } else if (ev.type === "combine" && ev.side === side) {
        combineCells.set(cellKey(ev.x, ev.y), ev.orbId);
      }
    }

    const wrapperEchoMergeCells = new Set<string>();
    for (const k of combineCells.keys()) {
      if (wrapperEchoDestCells.has(k)) wrapperEchoMergeCells.add(k);
    }

    const recordedCombineCells = new Set<string>();
    const recordSurvivingOrb = (ref: BoardCellRef, orb: Orb, posX: number, posY: number, slotTag: string) => {
      const k = cellKey(ref.x, ref.y);
      const nextStreak = orb.momentumStreak ?? 0;
      if (nextStreak > 0) nextStreakByOrbId.set(orb.id, nextStreak);
      const prevStreak = prevStreakByOrbId.get(orb.id) ?? 0;
      if (prevStreak > nextStreak) {
        if (nextStreak > 0) coastingOrbIds.add(orb.id);
        const source: MomentumDecayInfo["source"] = portalWarpIds.has(orb.id)
          ? "portal"
          : wrapperEchoIds.has(orb.id)
            ? wrapperEchoMergeCells.has(k)
              ? "echo_merge"
              : "echo"
            : "machine";
        decayEvents.push({
          id: `md-${orb.id}-${k}-${slotTag}`,
          orbId: orb.id,
          x: posX,
          y: posY,
          prevStreak,
          nextStreak,
          source,
        });
        if (combineCells.has(k)) recordedCombineCells.add(k);
      }
    };

    for (const ref of nextMap.values()) {
      const orbA = ref.state.orb;
      const orbB = ref.cellDef.kind === "crossover" ? ref.state.secondaryOrb : null;
      const c = cellCenter(ref.x, ref.y);
      if (orbA && orbB) {
        const seatA = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "A", Boolean(ref.piece.flipped));
        const seatB = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "B", Boolean(ref.piece.flipped));
        recordSurvivingOrb(ref, orbA, seatA.x, seatA.y, "A");
        recordSurvivingOrb(ref, orbB, seatB.x, seatB.y, "B");
      } else {
        const single = orbA ?? orbB;
        if (single) recordSurvivingOrb(ref, single, c.x, c.y, "S");
      }
    }

    // Also catch merges where an absorbed orb carried Momentum and expired on combine
    for (const ev of events) {
      if (ev.type !== "combine" || ev.side !== side) continue;
      const k = cellKey(ev.x, ev.y);
      if (recordedCombineCells.has(k)) continue;
      let maxPrev = 0;
      for (const mv of events) {
        if (mv.type === "orb_move" && mv.side === side && mv.toX === ev.x && mv.toY === ev.y) {
          maxPrev = Math.max(maxPrev, prevStreakByOrbId.get(mv.orbId) ?? 0);
        } else if (mv.type === "wrapper_echo" && mv.side === side && mv.toX === ev.x && mv.toY === ev.y) {
          maxPrev = Math.max(maxPrev, prevStreakByOrbId.get(mv.orbId) ?? 0);
        }
      }
      if (maxPrev > 0) {
        const c = cellCenter(ev.x, ev.y);
        decayEvents.push({
          id: `md-cmb-${ev.orbId}-${k}`,
          orbId: ev.orbId,
          x: c.x,
          y: c.y,
          prevStreak: maxPrev,
          nextStreak: 0,
          source: wrapperEchoMergeCells.has(k) ? "echo_merge" : "machine",
        });
        recordedCombineCells.add(k);
      }
    }

    return { prevStreakByOrbId, nextStreakByOrbId, coastingOrbIds, decayEvents };
  });

  const resonatorFlashKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "produce" && ev.side === props.side && ev.source === "resonator") {
        set.add(cellKey(ev.x, ev.y));
      }
    }
    return set;
  });

  // Retaliation Core real-time charging glow & shudder during opposing offense phase when HP loss hits this side
  const retaliationChargeState = createMemo(() => {
    const anim = animNow();
    if (!anim) return { active: false, t: 0, hpLoss: 0 };
    const opposingSide = props.side === "player" ? "enemy" : "player";
    const oppOffT = offensePhaseProgress(anim, opposingSide);
    if (oppOffT < 0) return { active: false, t: 0, hpLoss: 0 };
    let totalHpLoss = 0;
    for (const ev of anim.events) {
      if (ev.type === "damage" && ev.targetSide === props.side && ev.hpLoss > 0) {
        totalHpLoss += ev.hpLoss;
      }
    }
    if (totalHpLoss <= 0) return { active: false, t: 0, hpLoss: 0 };
    return { active: true, t: oppOffT, hpLoss: totalHpLoss };
  });

  // Skim Pipe pivoting brass slicer vane state during `flow` [0.10..0.85]
  const activeSkimMap = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, { t: number; swing: number; skimDir: Direction; mainDir: Direction }>();
    if (!anim || anim.phase !== "flow") return map;
    const rawT = clamp01(anim.phaseProgress);
    if (rawT < 0.1 || rawT > 0.85) return map;
    const t = clamp01((rawT - 0.1) / 0.75);
    const swing = Math.sin(t * Math.PI);
    for (const ev of anim.events) {
      if (ev.type === "skim" && ev.side === props.side) {
        map.set(cellKey(ev.x, ev.y), { t, swing, skimDir: ev.skimDir, mainDir: ev.mainDir });
      }
    }
    return map;
  });

  // Alternator & Rotary Core mechanical toggle-arm snap state during `flow` [0.22..0.82]
  const activeAltFlipMap = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, { fromIndex: 0 | 1; toIndex: 0 | 1; firedDir: Direction; nextDir: Direction; t: number }>();
    if (!anim || anim.phase !== "flow") return map;
    const rawT = clamp01(anim.phaseProgress);
    const t = clamp01((rawT - 0.22) / 0.6);
    for (const ev of anim.events) {
      if (ev.type === "alt_flip" && ev.side === props.side) {
        map.set(cellKey(ev.x, ev.y), {
          fromIndex: ev.fromIndex,
          toIndex: ev.toIndex,
          firedDir: ev.firedDir,
          nextDir: ev.nextDir,
          t,
        });
      }
    }
    return map;
  });

  // Per-component mechanical action states aligned to true engine-order beats
  const componentActionAnim = createMemo(() => {
    const anim = animNow();
    const side = props.side;
    const producerStampKeys = new Set<string>();
    const accumChargeKeys = new Set<string>();
    const firingSinkKeys = new Set<string>();
    const splitterSqueezeKeys = new Set<string>();
    const syncReleaseIds = new Set<string>();
    const syncReleaseCellKeys = new Set<string>();

    if (!anim) {
      return {
        producerStampScale: 1,
        accumPulse: 0,
        sinkRecoilOffset: 0,
        splitterScale: 1,
        splitterFlash: 0,
        syncSnapT: 0,
        producerStampKeys,
        accumChargeKeys,
        firingSinkKeys,
        splitterSqueezeKeys,
        syncReleaseIds,
        syncReleaseCellKeys,
      };
    }

    // 1. Splitter Squeeze & Sync Gate Full-Flow Hydraulic Latch Release during `flow` [0.0..1.0]
    let splitterScale = 1;
    let splitterFlash = 0;
    let syncSnapT = 0;
    if (anim.phase === "flow") {
      const t = clamp01(anim.phaseProgress);
      syncSnapT = t;
      if (t < 0.3) {
        const u = easeInOutQuad(t / 0.3);
        splitterScale = lerp(1.0, 0.9, u);
        splitterFlash = u;
      } else if (t < 0.62) {
        const u = easeOutCubic((t - 0.3) / 0.32);
        splitterScale = lerp(0.9, 1.07, u);
        splitterFlash = 1 - u * 0.45;
      } else {
        const u = easeOutCubic((t - 0.62) / 0.38);
        splitterScale = lerp(1.07, 1.0, u);
        splitterFlash = (1 - u) * 0.55;
      }
      for (const ev of anim.events) {
        if (ev.type === "split" && ev.side === side) {
          splitterSqueezeKeys.add(cellKey(ev.x, ev.y));
        } else if (ev.type === "sync_release" && ev.side === side) {
          syncReleaseIds.add(ev.instanceId);
          for (const cell of ev.cells) syncReleaseCellKeys.add(cellKey(cell.x, cell.y));
        }
      }
    }

    // 2. Sink Recoil: Shield Sinks during `shields`; Damage & Cryo Sinks during `offense_*`; Dynamo during manaGainPhase
    let sinkRecoilMag = 0;
    const recoilCurve = (t: number) => {
      if (t <= 0 || t >= 0.82) return 0;
      if (t < 0.28) return easeOutCubic(t / 0.28);
      return 1 - easeOutCubic((t - 0.28) / 0.54);
    };

    if (anim.phase === "shields") {
      sinkRecoilMag = recoilCurve(anim.phaseProgress);
      if (sinkRecoilMag > 0.01) {
        for (const ev of anim.events) {
          if (ev.type === "shield" && ev.side === side) {
            firingSinkKeys.add(cellKey(ev.x, ev.y));
          }
        }
      }
    } else if (isOffensePhaseFor(anim, side)) {
      sinkRecoilMag = recoilCurve(anim.phaseProgress);
      if (sinkRecoilMag > 0.01) {
        for (const ev of anim.events) {
          if (ev.type === "damage" && ev.sourceSide === side) {
            firingSinkKeys.add(cellKey(ev.x, ev.y));
          } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === side) {
            firingSinkKeys.add(cellKey(ev.fromX, ev.fromY));
          }
        }
      }
    }

    if (anim.phase === manaGainPhase(anim)) {
      const mRecoil = recoilCurve(anim.phaseProgress);
      if (mRecoil > 0.01) {
        sinkRecoilMag = Math.max(sinkRecoilMag, mRecoil);
        for (const ev of anim.events) {
          if (ev.type === "mana_gain" && ev.side === side) {
            firingSinkKeys.add(cellKey(ev.x, ev.y));
          }
        }
      }
    }

    const recoilSign = side === "player" ? 1 : -1;
    const sinkRecoilOffset = recoilSign * 4 * sinkRecoilMag;

    // 3. Producer mould-stamp recoil & Capacitor fill-bar surge during `machine`
    let producerStampScale = 1;
    let accumPulse = 0;
    if (anim.phase === "machine") {
      const mt = clamp01(anim.phaseProgress);
      if (mt < 0.24) {
        producerStampScale = lerp(1.0, 0.88, easeOutCubic(mt / 0.24));
      } else if (mt < 0.62) {
        producerStampScale = lerp(0.88, 1.05, easeOutCubic((mt - 0.24) / 0.38));
      } else {
        producerStampScale = lerp(1.05, 1.0, easeOutCubic((mt - 0.62) / 0.38));
      }
      accumPulse = Math.sin(clamp01(mt / 0.85) * Math.PI);

      for (const ev of anim.events) {
        if (ev.type === "produce" && ev.side === side) {
          producerStampKeys.add(cellKey(ev.x, ev.y));
        } else if (ev.type === "accumulate_charge" && ev.side === side) {
          accumChargeKeys.add(cellKey(ev.x, ev.y));
        }
      }
    }

    return {
      producerStampScale,
      accumPulse,
      sinkRecoilOffset,
      splitterScale,
      splitterFlash,
      syncSnapT,
      producerStampKeys,
      accumChargeKeys,
      firingSinkKeys,
      splitterSqueezeKeys,
      syncReleaseIds,
      syncReleaseCellKeys,
    };
  });

  // Shift beat metadata on the rival board when scriptedChanges animate
  const activeShiftChanges = createMemo<ScriptedChange[]>(() => {
    const anim = animNow();
    if (!anim || props.side !== "enemy" || !anim.hasShift || anim.phase !== "shift") return [];
    return anim.scriptedChanges ?? [];
  });

  const shiftProgress = () => {
    const anim = animNow();
    return anim && anim.phase === "shift" ? clamp01(anim.phaseProgress) : 0;
  };

  /** Gently softens non-shifting rival hardware ONLY during the `shift` beat so shifting piece(s) pop! */
  const shiftSpotlightDim = () => {
    if (props.side !== "enemy" || activeShiftChanges().length === 0) return 1;
    const sp = shiftProgress();
    const fadeIn = clamp01(sp / 0.08);
    const fadeOut = sp > 0.9 ? clamp01((1 - sp) / 0.1) : 1;
    return lerp(1, 0.52, fadeIn * fadeOut);
  };

  const shiftChangeById = createMemo(() => {
    const map = new Map<string, { change: ScriptedChange; isUpgrade: boolean }>();
    const changes = activeShiftChanges();
    for (const ch of changes) {
      if (ch.kind === "rotate") {
        map.set(ch.instanceId, { change: ch, isUpgrade: false });
      } else if (ch.kind === "place") {
        const isUpgrade = changes.some((c) => c.kind === "remove" && c.x === ch.x && c.y === ch.y);
        map.set(ch.instanceId, { change: ch, isUpgrade });
      }
    }
    return map;
  });

  const shiftPieceCellOwnership = createMemo(() => {
    const map = new Map<string, string>();
    for (const ch of activeShiftChanges()) {
      if (ch.kind !== "rotate" && ch.kind !== "place") continue;
      const def = props.pieceDefs[ch.defId];
      if (!def) continue;
      const rot = ch.kind === "rotate" ? ch.toRotation : ch.rotation;
      const flipped = ch.kind === "rotate" ? Boolean(ch.toFlipped) : Boolean(ch.flipped);
      for (const c of getFootprint(def, ch.x, ch.y, rot, flipped)) {
        map.set(cellKey(c.x, c.y), ch.instanceId);
      }
    }
    return map;
  });

  const shiftTouchedCellKeys = createMemo(() => new Set(shiftPieceCellOwnership().keys()));

  const preShiftEnemyPowered = createMemo(() => {
    const b = preShiftEnemyBoard();
    if (!b) return new Set<string>();
    return computePoweredCells(b, props.pieceDefs, null);
  });

  const shiftRemovedPieces = createMemo<RemovedShiftPiece[]>(() => {
    const anim = animNow();
    const changes = activeShiftChanges();
    if (!anim || changes.length === 0) return [];
    const preBoard = preShiftEnemyBoard() ?? anim.prevState.enemy.board;
    const preMap = getBoardCellMap(preBoard, props.pieceDefs);
    const out: RemovedShiftPiece[] = [];
    for (const ch of changes) {
      if (ch.kind !== "remove") continue;
      const piece = preBoard.pieces.find((p) => p.instanceId === ch.instanceId);
      if (!piece) continue;
      const def = props.pieceDefs[piece.defId];
      if (!def) continue;
      const footprint = getPieceCells(piece, def);
      const refs: BoardCellRef[] = [];
      let sumX = 0;
      let sumY = 0;
      for (const fp of footprint) {
        const ref = preMap.get(cellKey(fp.x, fp.y));
        if (ref) {
          refs.push(ref);
          const cc = cellCenter(fp.x, fp.y);
          sumX += cc.x;
          sumY += cc.y;
        }
      }
      if (refs.length === 0) continue;
      const replaced = changes.some((c) => {
        if (c.kind !== "place") return false;
        const pDef = props.pieceDefs[c.defId];
        if (!pDef) return c.x === ch.x && c.y === ch.y;
        return getFootprint(pDef, c.x, c.y, c.rotation, Boolean(c.flipped)).some((fc) => fc.x === ch.x && fc.y === ch.y);
      });
      out.push({
        instanceId: piece.instanceId,
        piece,
        slabPath: buildPolyominoSlabPath(refs, cellOrigin, CELL_SIZE, GUTTER, 7),
        anchorCenter: cellCenter(piece.x, piece.y),
        centroid: { x: sumX / refs.length, y: sumY / refs.length },
        cells: refs,
        replaced,
      });
    }
    return out;
  });

  const shiftFxItems = createMemo<ShiftFxItem[]>(() => {
    const changes = activeShiftChanges();
    if (changes.length === 0) return [];
    const sp = shiftProgress();
    const rewireIn = clamp01(sp / 0.08);
    const rewireOut = sp > 0.9 ? clamp01((1 - sp) / 0.1) : 1;
    const rewireOp = rewireIn * rewireOut;
    const pulse = 0.5 + 0.5 * Math.sin(sp * Math.PI * 5.5);
    const reticleLockT = easeOutBack(clamp01(sp / 0.2), 1.35);
    const reticlePad = Math.max(3, lerp(18, 5.5, reticleLockT)) + pulse * 1.4;
    let labeled = false;
    const out: ShiftFxItem[] = [];
    for (const ch of changes) {
      if (ch.kind === "rotate") {
        const def = props.pieceDefs[ch.defId];
        const fp = def ? getFootprint(def, ch.x, ch.y, ch.toRotation, Boolean(ch.toFlipped)) : [];
        let sumX = 0;
        let sumY = 0;
        for (const cell of fp) {
          const cc = cellCenter(cell.x, cell.y);
          sumX += cc.x;
          sumY += cc.y;
        }
        const cx = fp.length > 0 ? sumX / fp.length : cellCenter(ch.x, ch.y).x;
        const cy = fp.length > 0 ? sumY / fp.length : cellCenter(ch.x, ch.y).y;
        const slabPath = fp.length > 0 ? buildPolyominoSlabPath(fp, cellOrigin, CELL_SIZE, GUTTER, 7) : undefined;
        const bbox = cellsBoundingBox(fp, { x: ch.x, y: ch.y });
        let endDir: Direction = "S";
        outer: for (const cell of fp) {
          for (const d of DIRECTIONS) {
            if (cell.ports[d] === "output") {
              endDir = d;
              break outer;
            }
          }
        }
        const isFlip = Boolean(ch.fromFlipped) !== Boolean(ch.toFlipped);
        const pureMirror = flipPose(ch.fromRotation, Boolean(ch.fromFlipped));
        const deltaDeg = isFlip
          ? shortestRotationDeltaDeg(pureMirror.rotation, ch.toRotation)
          : shortestRotationDeltaDeg(ch.fromRotation, ch.toRotation);
        const hasRotation = Math.abs(deltaDeg) > 0;
        const endDeg = dirAngleDeg(endDir);
        const startDeg = endDeg - deltaDeg;
        const rotT = shiftRotationEase(clamp01((sp - 0.1) / 0.72));
        const curDeg = lerp(startDeg, endDeg, rotT);
        const fadeIn = clamp01(sp / 0.1);
        const fadeOut = sp > 0.86 ? clamp01((1 - sp) / 0.14) : 1;
        const showLabel = !labeled;
        labeled = true;
        out.push({
          id: `sh-rot-${ch.instanceId}`,
          kind: "rotate",
          x: cx,
          y: cy,
          bbox,
          reticlePad,
          badgeText: isFlip ? "⇄ FLIP" : "↻ TURN",
          arcStartDeg: startDeg,
          arcEndDeg: endDeg,
          arcCurrentDeg: curDeg,
          arcCcw: deltaDeg < 0,
          isFlip,
          hasRotation,
          slabPath,
          ringT: rotT,
          fadeOp: fadeIn * fadeOut,
          rewireOp,
          pulse,
          showLabel,
        });
      } else if (ch.kind === "place") {
        const def = props.pieceDefs[ch.defId];
        const fp = def ? getFootprint(def, ch.x, ch.y, ch.rotation, Boolean(ch.flipped)) : [];
        let sumX = 0;
        let sumY = 0;
        for (const cell of fp) {
          const cc = cellCenter(cell.x, cell.y);
          sumX += cc.x;
          sumY += cc.y;
        }
        const cx = fp.length > 0 ? sumX / fp.length : cellCenter(ch.x, ch.y).x;
        const cy = fp.length > 0 ? sumY / fp.length : cellCenter(ch.x, ch.y).y;
        const slabPath = fp.length > 0 ? buildPolyominoSlabPath(fp, cellOrigin, CELL_SIZE, GUTTER, 7) : undefined;
        const bbox = cellsBoundingBox(fp, { x: ch.x, y: ch.y });
        const settleT = clamp01((sp - 0.74) / 0.26);
        const isUpgrade = changes.some((other) => other.kind === "remove" && other.x === ch.x && other.y === ch.y);
        const showLabel = !labeled;
        labeled = true;
        out.push({
          id: `sh-pl-${ch.instanceId}`,
          kind: isUpgrade ? "upgrade" : "place",
          x: cx,
          y: cy,
          bbox,
          reticlePad,
          badgeText: isUpgrade ? "＋ SWAP" : "＋ NEW",
          slabPath,
          ringT: settleT,
          fadeOp: sp >= 0.74 ? (1 - settleT) * 0.78 : 0,
          rewireOp,
          pulse,
          showLabel,
        });
      } else if (ch.kind === "remove") {
        const replaced = changes.some((other) => {
          if (other.kind !== "place") return false;
          const pDef = props.pieceDefs[other.defId];
          if (!pDef) return other.x === ch.x && other.y === ch.y;
          return getFootprint(pDef, other.x, other.y, other.rotation, Boolean(other.flipped)).some((fc) => fc.x === ch.x && fc.y === ch.y);
        });
        if (!replaced) {
          const def = props.pieceDefs[ch.defId];
          const fp = def ? getFootprint(def, ch.x, ch.y, ch.rotation, Boolean(ch.flipped)) : [];
          const c = cellCenter(ch.x, ch.y);
          const bbox = cellsBoundingBox(fp, { x: ch.x, y: ch.y });
          const rmT = clamp01((sp - 0.08) / 0.48);
          const showLabel = !labeled;
          labeled = true;
          out.push({
            id: `sh-rm-${ch.instanceId}`,
            kind: "remove",
            x: c.x,
            y: c.y,
            bbox,
            reticlePad,
            badgeText: "− OUT",
            ringT: rmT,
            fadeOp: (1 - rmT) * 0.65,
            rewireOp,
            pulse,
            showLabel,
          });
        }
      }
    }
    return out;
  });

  // Group cells per PlacedPiece into merged ceramic slabs
  const pieceGroups = createMemo<RenderPieceGroup[]>(() => {
    const map = cellMap();
    const hlActive = hasHighlight();
    const groups: RenderPieceGroup[] = [];

    for (const piece of displayBoard().pieces) {
      const def = props.pieceDefs[piece.defId];
      if (!def) continue;
      const footprint = getPieceCells(piece, def);
      const refs: BoardCellRef[] = [];
      let sumX = 0;
      let sumY = 0;
      let anyFrozen = false;
      let anyHighlighted = false;
      let bestOpacity = 0;

      for (const fp of footprint) {
        const k = cellKey(fp.x, fp.y);
        const ref = map.get(k);
        if (!ref) continue;
        refs.push(ref);
        const c = cellCenter(fp.x, fp.y);
        sumX += c.x;
        sumY += c.y;
        if (ref.state.frozenTurns > 0) anyFrozen = true;
        if (hlActive && isCellHighlighted(k)) anyHighlighted = true;
        const op = cellDimOpacity(k);
        if (op > bestOpacity) bestOpacity = op;
      }

      if (refs.length === 0) continue;

      groups.push({
        instanceId: piece.instanceId,
        piece,
        cells: refs,
        slabPath: buildPolyominoSlabPath(refs, cellOrigin, CELL_SIZE, GUTTER, 7),
        anchorCenter: cellCenter(piece.x, piece.y),
        centroid: { x: sumX / refs.length, y: sumY / refs.length },
        canRotate: !piece.locked && !anyFrozen,
        opacity: bestOpacity || 1,
        highlighted: hlActive && anyHighlighted,
      });
    }

    return groups;
  });

  const visiblePieceGroups = createMemo(() =>
    pieceGroups().filter((g) => g.instanceId !== props.hiddenInstanceId),
  );

  interface RenderedPieceEntry {
    key: string;
    grp: RenderPieceGroup;
    preFlipGrp?: RenderPieceGroup;
    shiftRole: "static" | "remove" | "rotate" | "place";
    change?: ScriptedChange;
  }

  /**
   * Unified piece list for Layer 3: static pieces first, then removed pieces lifting out,
   * then rotating/placing pieces on top — every piece renders its COMPLETE assembly
   * (slab + tracks + nozzles + machine chambers + resting orbs) inside ONE `<g>`.
   */
  const renderedPieces = createMemo<RenderedPieceEntry[]>(() => {
    const shifting = shiftChangeById();
    const removed = shiftRemovedPieces();
    const base = visiblePieceGroups();
    if (shifting.size === 0 && removed.length === 0) {
      return base.map((grp) => ({ key: grp.instanceId, grp, shiftRole: "static" }));
    }
    const statics: RenderedPieceEntry[] = [];
    const animated: RenderedPieceEntry[] = [];
    for (const grp of base) {
      const entry = shifting.get(grp.instanceId);
      if (entry && (entry.change.kind === "rotate" || entry.change.kind === "place")) {
        let preFlipGrp: RenderPieceGroup | undefined;
        if (
          entry.change.kind === "rotate" &&
          Boolean(entry.change.fromFlipped) !== Boolean(entry.change.toFlipped)
        ) {
          const ch = entry.change;
          const def = props.pieceDefs[grp.piece.defId];
          if (def) {
            const prePiece: PlacedPiece = {
              ...grp.piece,
              rotation: ch.fromRotation,
              flipped: Boolean(ch.fromFlipped),
            };
            const footprint = getPieceCells(prePiece, def);
            const preRefs: BoardCellRef[] = [];
            let sumX = 0;
            let sumY = 0;
            const pieceIndex = grp.cells[0]?.pieceIndex ?? 0;
            for (const fp of footprint) {
              const state = prePiece.cellStates[fp.cellIndex];
              if (!state) continue;
              preRefs.push({
                x: fp.x,
                y: fp.y,
                piece: prePiece,
                pieceIndex,
                def,
                cellIndex: fp.cellIndex,
                cellDef: fp.cellDef,
                ports: fp.ports,
                state,
              });
              const c = cellCenter(fp.x, fp.y);
              sumX += c.x;
              sumY += c.y;
            }
            if (preRefs.length > 0) {
              preFlipGrp = {
                ...grp,
                piece: prePiece,
                cells: preRefs,
                slabPath: buildPolyominoSlabPath(preRefs, cellOrigin, CELL_SIZE, GUTTER, 7),
                anchorCenter: cellCenter(prePiece.x, prePiece.y),
                centroid: { x: sumX / preRefs.length, y: sumY / preRefs.length },
              };
            }
          }
        }
        animated.push({
          key: grp.instanceId,
          grp,
          preFlipGrp,
          shiftRole: entry.change.kind,
          change: entry.change,
        });
      } else {
        statics.push({ key: grp.instanceId, grp, shiftRole: "static" });
      }
    }
    const removedEntries: RenderedPieceEntry[] = removed.map((rp) => ({
      key: `rm-${rp.instanceId}`,
      grp: {
        instanceId: rp.instanceId,
        piece: rp.piece,
        cells: rp.cells,
        slabPath: rp.slabPath,
        anchorCenter: rp.anchorCenter,
        centroid: rp.centroid,
        canRotate: false,
        opacity: 1,
        highlighted: false,
      },
      shiftRole: "remove",
    }));
    return [...statics, ...removedEntries, ...animated];
  });

  // Static Layer 4 seams & ports: exclude ports/intra-seams owned by shift-animated pieces
  const staticJoinedSeams = createMemo(() => {
    const owners = shiftPieceCellOwnership();
    if (owners.size === 0) return seamAnalysis().joined;
    return seamAnalysis().joined.filter((s) => {
      const a = owners.get(s.fromKey);
      const b = owners.get(s.toKey);
      return !(a && a === b);
    });
  });

  const staticOpenOuts = createMemo(() => {
    const touched = shiftTouchedCellKeys();
    if (touched.size === 0) return seamAnalysis().openOuts;
    return seamAnalysis().openOuts.filter((s) => !touched.has(s.cellKey));
  });

  const staticOpenIns = createMemo(() => {
    const touched = shiftTouchedCellKeys();
    if (touched.size === 0) return seamAnalysis().openIns;
    return seamAnalysis().openIns.filter((s) => !touched.has(s.cellKey));
  });

  const staticMismatches = createMemo(() => seamAnalysis().mismatches);

  /** Lingering subtle highlight on rival pieces just placed/rotated/flipped last tick (until next STEP). */
  const recentShiftItems = createMemo<RecentShiftItem[]>(() => {
    if (props.side !== "enemy" || animNow() || props.isForecastScrub) return [];
    const map = props.recentShiftById;
    if (!map || map.size === 0) return [];
    const out: RecentShiftItem[] = [];
    for (const grp of visiblePieceGroups()) {
      const kind = map.get(grp.instanceId);
      if (!kind) continue;
      out.push({
        id: `rs-${grp.instanceId}`,
        slabPath: grp.slabPath,
        bbox: cellsBoundingBox(grp.cells, { x: grp.piece.x, y: grp.piece.y }),
        tag: kind === "place" ? "NEW" : kind === "flip" ? "⇄" : "↻",
        cellKeys: grp.cells.map((c) => cellKey(c.x, c.y)),
      });
    }
    return out;
  });

  /** Contextual intro orientation chips for L2 (`arc1-02-right-turn`) and L3 (`arc1-03-left-hand`). */
  const introElbowCues = createMemo<IntroElbowCue[]>(() => {
    if (props.side !== "player" || animNow() || props.isForecastScrub || props.ghostFootprint) return [];
    const encId = props.encounterId;
    if (encId !== "arc1-02-right-turn" && encId !== "arc1-03-left-hand") return [];
    const seams = seamAnalysis();
    const bounds = vb();
    const out: IntroElbowCue[] = [];

    for (const piece of displayBoard().pieces) {
      if (piece.defId !== "elbow_pipe" || piece.locked) continue;
      if (piece.cellStates.some((c) => c.frozenTurns > 0)) continue;
      const def = props.pieceDefs[piece.defId];
      if (!def) continue;
      const k = cellKey(piece.x, piece.y);
      const openOuts = seams.openOutDirsByCell.get(k);
      const openIns = seams.openInDirsByCell.get(k);
      const hasOpenPort = Boolean((openOuts && openOuts.size > 0) || (openIns && openIns.size > 0));
      if (!hasOpenPort) continue;

      if (encId === "arc1-03-left-hand") {
        // Once mirrored (`flipped: true`), don't nudge the player to un-flip it.
        if (piece.flipped) continue;
        const nextPose = flipPose(piece.rotation, Boolean(piece.flipped));
        if (isPoseEquivalent(def, piece.rotation, Boolean(piece.flipped), nextPose.rotation, nextPose.flipped)) {
          continue;
        }
      }

      const c = cellCenter(piece.x, piece.y);
      const clickable = encId === "arc1-03-left-hand";
      const label = clickable ? "F ⇄" : "Click ↻ / R";
      const width = clickable ? 48 : 84;
      const halfW = width / 2;
      const cx = Math.min(Math.max(halfW + 6, c.x), bounds.width - halfW - 6);
      const hasNorthOut = Boolean(openOuts?.has("N"));
      const placeBelow = hasNorthOut || c.y - 58 < 16;
      const rawY = placeBelow ? c.y + 58 : c.y - 58;
      const cy = Math.min(Math.max(15, rawY), bounds.height - 15);
      out.push({
        key: `cue-${piece.instanceId}`,
        instanceId: piece.instanceId,
        label,
        clickable,
        x: cx,
        y: cy,
        width,
      });
    }
    return out;
  });

  /** Computes intra-piece seams, external nozzles/cups, and resting orbs for ONE unified shift-animated piece. */
  const buildShiftPieceExtras = (
    cells: readonly BoardCellRef[],
    role: "remove" | "rotate" | "place",
    poweredSet: ReadonlySet<string>,
    dockFade: number,
  ): { intraSeams: JoinedSeam[]; ports: ShiftPortVisual[]; orbs: RenderOrb[] } => {
    const cellMapLocal = new Map<string, BoardCellRef>();
    for (const ref of cells) cellMapLocal.set(cellKey(ref.x, ref.y), ref);

    const intraSeams: JoinedSeam[] = [];
    const ports: ShiftPortVisual[] = [];
    const orbs: RenderOrb[] = [];
    const nextSeams = seamAnalysis();

    for (const ref of cells) {
      const k = cellKey(ref.x, ref.y);
      const c = cellCenter(ref.x, ref.y);
      const isPowered = poweredSet.has(k);

      for (const dir of DIRECTIONS) {
        const mode = ref.ports[dir];
        if (mode === "closed") continue;
        const d = DIR_DELTA[dir];
        const nk = cellKey(ref.x + d.dx, ref.y + d.dy);
        const intraNeighbor = cellMapLocal.get(nk);

        if (intraNeighbor) {
          if (mode === "output" && intraNeighbor.ports[opposite(dir)] === "input") {
            const p1 = cellBorderPoint(ref.x, ref.y, dir);
            const p2 = cellBorderPoint(intraNeighbor.x, intraNeighbor.y, opposite(dir));
            intraSeams.push({
              kind: "joined",
              key: `ish-${k}-${dir}`,
              fromKey: k,
              toKey: nk,
              dir,
              x1: p1.x - d.dx * 2,
              y1: p1.y - d.dy * 2,
              x2: p2.x + d.dx * 2,
              y2: p2.y + d.dy * 2,
              powered: isPowered,
              flowActive: isPowered && ref.state.frozenTurns === 0 && intraNeighbor.state.frozenTurns === 0,
            });
          }
          continue;
        }

        if (mode === "output") {
          const isOpen = role === "remove" ? true : Boolean(nextSeams.openOutDirsByCell.get(k)?.has(dir));
          const op = isOpen ? 1 : dockFade;
          if (op > 0.01) {
            ports.push({
              key: `shp-o-${k}-${dir}`,
              kind: "open_out",
              dir,
              cx: c.x,
              cy: c.y,
              powered: role !== "remove" && isOpen && isPowered,
              opacity: op,
            });
          }
        } else if (mode === "input") {
          const isOpen = role === "remove" ? true : Boolean(nextSeams.openInDirsByCell.get(k)?.has(dir));
          const op = isOpen ? 1 : dockFade;
          if (op > 0.01) {
            ports.push({
              key: `shp-i-${k}-${dir}`,
              kind: "open_in",
              dir,
              cx: c.x,
              cy: c.y,
              powered: false,
              opacity: op,
            });
          }
        }
      }

      // Collect resting orb(s) on this piece so they rotate / lift / descend WITH the tile!
      const orbA = ref.state.orb;
      const orbB = ref.cellDef.kind === "crossover" ? ref.state.secondaryOrb : null;
      if (orbA && orbB) {
        const seatB = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "B", Boolean(ref.piece.flipped));
        const seatA = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "A", Boolean(ref.piece.flipped));
        orbs.push({
          key: `sho-${orbB.id}-${k}-B`,
          cellKeyStr: k,
          x: seatB.x,
          y: seatB.y,
          value: orbB.value,
          radius: seatB.radius,
          scale: 1,
          opacity: 1,
          headings: null,
          layer: "underpass",
          momentumStreak: orbB.momentumStreak,
        });
        orbs.push({
          key: `sho-${orbA.id}-${k}-A`,
          cellKeyStr: k,
          x: seatA.x,
          y: seatA.y,
          value: orbA.value,
          radius: seatA.radius,
          scale: 1,
          opacity: 1,
          headings: null,
          layer: "overpass",
          momentumStreak: orbA.momentumStreak,
        });
      } else {
        const single = orbA ?? orbB;
        if (single) {
          orbs.push({
            key: `sho-${single.id}-${k}`,
            cellKeyStr: k,
            x: c.x,
            y: c.y,
            value: single.value,
            radius: isMachineTile(ref.cellDef.kind) ? MACHINE_ORB_R : ORB_R,
            scale: 1,
            opacity: 1,
            headings: null,
            momentumStreak: single.momentumStreak,
          });
        }
      }
    }

    return { intraSeams, ports, orbs };
  };

  const hiddenPieceGroup = createMemo(() => {
    const hid = props.hiddenInstanceId;
    if (!hid) return null;
    return pieceGroups().find((g) => g.instanceId === hid) ?? null;
  });

  // Live Orbs: r=18 inside spacious full-bleed machine bays, r=19 on tracks, distinct over/under seats on dual crossovers
  const renderOrbs = createMemo<RenderOrb[]>(() => {
    const anim = animNow();
    const hiddenId = props.hiddenInstanceId;
    const side = props.side;

    const pushRefOrbs = (
      out: RenderOrb[],
      ref: BoardCellRef,
      prefix: string,
      opts: {
        opacity: number;
        skipIds?: ReadonlySet<number>;
        scaleForId?: (id: number) => number;
        radiusForId?: (id: number, defaultR: number) => number;
        valueForId?: (id: number, defaultVal: number) => number;
        streakForId?: (id: number, defaultStreak: number | undefined) => number | undefined;
        opacityForId?: (id: number, defaultOp: number) => number;
        cellHeadings?: ReadonlyMap<string, OrbHeadingForecast[]>;
        idHeadings?: ReadonlyMap<number, OrbHeadingForecast[]>;
      },
    ) => {
      const k = cellKey(ref.x, ref.y);
      const c = cellCenter(ref.x, ref.y);
      const orbA = ref.state.orb && !opts.skipIds?.has(ref.state.orb.id) ? ref.state.orb : null;
      const orbB =
        ref.cellDef.kind === "crossover" &&
        ref.state.secondaryOrb &&
        !opts.skipIds?.has(ref.state.secondaryOrb.id)
          ? ref.state.secondaryOrb
          : null;

      if (orbA && orbB) {
        const seatB = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "B", Boolean(ref.piece.flipped));
        const seatA = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "A", Boolean(ref.piece.flipped));
        // Render Lane B (underpass) first, then Lane A (elevated overpass) on top!
        out.push({
          key: `${prefix}-${orbB.id}-${k}-B`,
          cellKeyStr: k,
          x: seatB.x,
          y: seatB.y,
          value: opts.valueForId?.(orbB.id, orbB.value) ?? orbB.value,
          radius: opts.radiusForId?.(orbB.id, seatB.radius) ?? seatB.radius,
          scale: opts.scaleForId?.(orbB.id) ?? 1,
          opacity: opts.opacityForId?.(orbB.id, opts.opacity) ?? opts.opacity,
          headings: opts.idHeadings?.get(orbB.id) ?? null,
          layer: "underpass",
          momentumStreak: opts.streakForId ? opts.streakForId(orbB.id, orbB.momentumStreak) : orbB.momentumStreak,
        });
        out.push({
          key: `${prefix}-${orbA.id}-${k}-A`,
          cellKeyStr: k,
          x: seatA.x,
          y: seatA.y,
          value: opts.valueForId?.(orbA.id, orbA.value) ?? orbA.value,
          radius: opts.radiusForId?.(orbA.id, seatA.radius) ?? seatA.radius,
          scale: opts.scaleForId?.(orbA.id) ?? 1,
          opacity: opts.opacityForId?.(orbA.id, opts.opacity) ?? opts.opacity,
          headings: opts.idHeadings?.get(orbA.id) ?? null,
          layer: "overpass",
          momentumStreak: opts.streakForId ? opts.streakForId(orbA.id, orbA.momentumStreak) : orbA.momentumStreak,
        });
        return;
      }

      const single = orbA ?? orbB;
      if (!single) return;
      const baseR = isMachineTile(ref.cellDef.kind) ? MACHINE_ORB_R : ORB_R;
      const headings =
        ref.cellDef.kind === "crossover"
          ? opts.idHeadings?.get(single.id) ?? null
          : opts.cellHeadings?.get(k) ?? opts.idHeadings?.get(single.id) ?? null;
      out.push({
        key: `${prefix}-${single.id}-${k}`,
        cellKeyStr: k,
        x: c.x,
        y: c.y,
        value: opts.valueForId?.(single.id, single.value) ?? single.value,
        radius: opts.radiusForId?.(single.id, baseR) ?? baseR,
        scale: opts.scaleForId?.(single.id) ?? 1,
        opacity: opts.opacityForId?.(single.id, opts.opacity) ?? opts.opacity,
        headings,
        momentumStreak: opts.streakForId ? opts.streakForId(single.id, single.momentumStreak) : single.momentumStreak,
      });
    };

    // Static / Forecast Scrub board
    if (!anim) {
      const forecasts = cellForecasts();
      const orbs: RenderOrb[] = [];
      for (const ref of cellMap().values()) {
        if (ref.piece.instanceId === hiddenId) continue;
        if (!ref.state.orb && !ref.state.secondaryOrb) continue;
        const k = cellKey(ref.x, ref.y);

        // Sync Gate holding an orb while waiting on its partner: show crisp flat latch-hold bar!
        if (ref.cellDef.kind === "sync_gate" && ref.state.orb && ref.state.frozenTurns === 0) {
          const gates = ref.def.cells.flatMap((c, i) => (c.kind === "sync_gate" ? [i] : []));
          const allReady = gates.every((i) => {
            const st = ref.piece.cellStates[i];
            return st && st.orb !== null && st.frozenTurns === 0;
          });
          if (!allReady) {
            const outDir = DIRECTIONS.find((d) => ref.ports[d] === "output") ?? "N";
            const c = cellCenter(ref.x, ref.y);
            orbs.push({
              key: `orb-${ref.state.orb.id}-${k}`,
              cellKeyStr: k,
              x: c.x,
              y: c.y,
              value: ref.state.orb.value,
              radius: MACHINE_ORB_R,
              scale: 1,
              opacity: cellDimOpacity(k),
              headings: [{ dir: outDir, kind: "hold" }],
              momentumStreak: ref.state.orb.momentumStreak,
            });
            continue;
          }
        }

        pushRefOrbs(orbs, ref, "orb", {
          opacity: cellDimOpacity(k),
          cellHeadings: forecasts.orbHeadings,
          idHeadings: forecasts.orbHeadingsById,
        });
      }
      return orbs;
    }

    // =========================================================================
    // PHASE 1: FLOW — Orbs glide 1 tile (ingest/eject radii + Splitter burst + Skimmer peel)
    // =========================================================================
    if (anim.phase === "flow") {
      const rawT = clamp01(anim.phaseProgress);
      const moveT = easeInOutQuad(rawT);
      const orbs: RenderOrb[] = [];
      const movedOrbIds = new Set<number>();
      const prevMap = getBoardCellMap(anim.prevState[side].board, props.pieceDefs);
      const nextMap = getBoardCellMap(anim.nextState[side].board, props.pieceDefs);
      const { prevStreakByOrbId, nextStreakByOrbId } = momentumTickMeta();
      const hasMachinePhase = phaseIncluded(anim, "machine");

      const startInfoForOrb = (
        fromX: number,
        fromY: number,
        orbId: number,
      ): { x: number; y: number; fromMachine: boolean; fromDualR: number | null; layer?: "overpass" | "underpass" } => {
        const c = cellCenter(fromX, fromY);
        const ref = prevMap.get(cellKey(fromX, fromY));
        const fromMachine = ref ? isMachineTile(ref.cellDef.kind) : false;
        if (ref && ref.cellDef.kind === "crossover" && ref.state.orb && ref.state.secondaryOrb) {
          const isA = ref.state.orb.id === orbId;
          const seat = crossoverDualOrbSeat(
            c.x,
            c.y,
            ref.cellDef,
            ref.piece.rotation,
            isA ? "A" : "B",
            Boolean(ref.piece.flipped),
          );
          return {
            x: seat.x,
            y: seat.y,
            fromMachine: false,
            fromDualR: seat.radius,
            layer: isA ? "overpass" : "underpass",
          };
        }
        return { x: c.x, y: c.y, fromMachine, fromDualR: null };
      };

      const destInfoForOrb = (
        toX: number,
        toY: number,
        orbId: number,
      ): { x: number; y: number; toMachine: boolean; toDualR: number | null; layer?: "overpass" | "underpass" } => {
        const c = cellCenter(toX, toY);
        const nextRef = nextMap.get(cellKey(toX, toY));
        const ref = prevMap.get(cellKey(toX, toY)) ?? nextRef;
        const toMachine = ref ? isMachineTile(ref.cellDef.kind) : false;
        if (nextRef && nextRef.cellDef.kind === "crossover" && nextRef.state.orb && nextRef.state.secondaryOrb) {
          if (nextRef.state.orb.id === orbId) {
            const seat = crossoverDualOrbSeat(
              c.x,
              c.y,
              nextRef.cellDef,
              nextRef.piece.rotation,
              "A",
              Boolean(nextRef.piece.flipped),
            );
            return { x: seat.x, y: seat.y, toMachine: false, toDualR: seat.radius, layer: "overpass" };
          }
          if (nextRef.state.secondaryOrb.id === orbId) {
            const seat = crossoverDualOrbSeat(
              c.x,
              c.y,
              nextRef.cellDef,
              nextRef.piece.rotation,
              "B",
              Boolean(nextRef.piece.flipped),
            );
            return { x: seat.x, y: seat.y, toMachine: false, toDualR: seat.radius, layer: "underpass" };
          }
        }
        return { x: c.x, y: c.y, toMachine, toDualR: null };
      };

      // Track splitters firing this tick: squeeze original orb [0..0.30], then dual-burst [0.30..1.0]!
      const splitOrbIds = new Set<number>();
      const splitSqueezePhase = rawT < 0.3;
      const splitBurstRawT = clamp01((rawT - 0.3) / 0.7);
      const splitBurstMoveT = easeOutCubic(splitBurstRawT);

      // Track skimmers peeling a side-tap orb [0.18..1.0] while main orb keeps gliding straight!
      const skimSideOrbIds = new Set<number>();
      const skimPeelRawT = clamp01((rawT - 0.18) / 0.82);
      const skimPeelMoveT = easeOutCubic(skimPeelRawT);

      // Track flow-beat clash destinations so colliding orbs slam into center [0..0.46] then pop & vaporize [0.46..0.68]
      const flowClashCells = new Set<string>();
      const laneFlowClashCells = new Set<string>();
      const portalWarpDests = new Set<string>();
      const flowMoveDests = new Set<string>();
      for (const ev of anim.events) {
        if ((ev.type === "portal_warp" || ev.type === "wrapper_echo") && ev.side === side) {
          portalWarpDests.add(cellKey(ev.toX, ev.toY));
        } else if (ev.type === "orb_move" && ev.side === side) {
          flowMoveDests.add(cellKey(ev.toX, ev.toY));
        }
      }
      for (const ev of anim.events) {
        if (ev.type === "orb_clash" && ev.side === side) {
          const ck = cellKey(ev.x, ev.y);
          if (flowMoveDests.has(ck) || !portalWarpDests.has(ck)) {
            flowClashCells.add(ck);
            if (ev.lane) laneFlowClashCells.add(ck);
          }
        }
      }
      const survivingClashLaneOrbIds = new Set<number>();
      if (laneFlowClashCells.size > 0) {
        for (const nr of nextMap.values()) {
          if (nr.state.orb) survivingClashLaneOrbIds.add(nr.state.orb.id);
          if (nr.state.secondaryOrb) survivingClashLaneOrbIds.add(nr.state.secondaryOrb.id);
        }
      }
      const clashImpactRawT = clamp01((rawT - 0.46) / 0.22);
      const clashOrbScale =
        rawT < 0.46
          ? 1
          : clashImpactRawT < 0.35
            ? lerp(1, 1.18, clashImpactRawT / 0.35)
            : lerp(1.18, 0.3, (clashImpactRawT - 0.35) / 0.65);
      const clashOrbOpacity = rawT < 0.46 ? 1 : 1 - easeOutCubic(clashImpactRawT);

      anim.events.forEach((ev, idx) => {
        if (ev.type === "split" && ev.side === side) {
          splitOrbIds.add(ev.orbId);
          splitOrbIds.add(ev.secondaryOrbId);
          movedOrbIds.add(ev.orbId);
          if (splitSqueezePhase) {
            const c = cellCenter(ev.x, ev.y);
            const sqT = easeInOutQuad(clamp01(rawT / 0.3));
            orbs.push({
              key: `spl-in-${ev.orbId}-${idx}`,
              cellKeyStr: cellKey(ev.x, ev.y),
              x: c.x,
              y: c.y,
              value: ev.inputValue,
              radius: lerp(MACHINE_ORB_R, 11.5, sqT),
              scale: 1,
              opacity: 1,
              headings: null,
              momentumStreak: prevStreakByOrbId.get(ev.orbId),
            });
          }
        } else if (ev.type === "skim" && ev.side === side) {
          skimSideOrbIds.add(ev.skimOrbId);
        }
      });

      const movingOrbs: RenderOrb[] = [];
      anim.events.forEach((ev, idx) => {
        if (ev.type === "orb_move" && ev.side === side) {
          const fk = cellKey(ev.fromX, ev.fromY);
          const tk = cellKey(ev.toX, ev.toY);
          movedOrbIds.add(ev.orbId);
          const isSplitChild = splitOrbIds.has(ev.orbId);
          if (isSplitChild && splitSqueezePhase) return;
          const isSkimChild = skimSideOrbIds.has(ev.orbId);
          if (isSkimChild && rawT < 0.18) return;

          const isClashingOrb =
            flowClashCells.has(tk) && (!laneFlowClashCells.has(tk) || !survivingClashLaneOrbIds.has(ev.orbId));
          if (isClashingOrb && rawT >= 0.68) return;

          const a = startInfoForOrb(ev.fromX, ev.fromY, ev.orbId);
          const b = destInfoForOrb(ev.toX, ev.toY, ev.orbId);
          const toMachine = b.toMachine;
          const targetR = b.toDualR ?? (toMachine ? MACHINE_ORB_R : ORB_R);

          const baseMoveT = isSplitChild ? splitBurstMoveT : isSkimChild ? skimPeelMoveT : moveT;
          const tMove = isClashingOrb ? easeInOutQuad(clamp01(rawT / 0.46)) : baseMoveT;
          let radius: number;
          if (isSplitChild) {
            const burstGrow = lerp(11.5, ORB_R, easeOutCubic(clamp01(splitBurstRawT / 0.45)));
            radius =
              b.toDualR !== null || toMachine
                ? lerp(burstGrow, targetR, easeInOutQuad(clamp01((splitBurstRawT - 0.5) / 0.5)))
                : burstGrow;
          } else if (isSkimChild) {
            const peelGrow = lerp(9.5, ORB_R, easeOutCubic(clamp01(skimPeelRawT / 0.45)));
            radius =
              b.toDualR !== null || toMachine
                ? lerp(peelGrow, targetR, easeInOutQuad(clamp01((skimPeelRawT - 0.5) / 0.5)))
                : peelGrow;
          } else if (a.fromDualR !== null || b.toDualR !== null) {
            const startR = a.fromDualR ?? (a.fromMachine ? MACHINE_ORB_R : ORB_R);
            radius = lerp(startR, targetR, tMove);
          } else {
            radius = flowOrbRadius(a.fromMachine, toMachine, rawT);
          }

          const baseOpacity = isSkimChild ? clamp01(skimPeelRawT / 0.2) : 1;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          const motionAngleDeg = dist > 1 ? (Math.atan2(dy, dx) * 180) / Math.PI : undefined;
          const motionWakeAlpha = dist > 1 ? Math.sin(tMove * Math.PI) : undefined;
          const prevS = prevStreakByOrbId.get(ev.orbId);
          const nextS = nextStreakByOrbId.get(ev.orbId);
          const resolvedOnFlowLanding =
            !hasMachinePhase && rawT >= 0.74 && prevS !== undefined && (nextS ?? 0) < prevS;
          const shownStreak = resolvedOnFlowLanding ? (nextS && nextS > 0 ? nextS : undefined) : prevS;
          movingOrbs.push({
            key: `mv-${ev.orbId}-${idx}`,
            cellKeyStr: fk,
            x: lerp(a.x, b.x, tMove),
            y: lerp(a.y, b.y, tMove),
            value: ev.value,
            radius,
            scale: isClashingOrb ? clashOrbScale : 1,
            opacity: isClashingOrb ? baseOpacity * clashOrbOpacity : baseOpacity,
            headings: null,
            layer: b.layer ?? (moveT < 0.4 ? a.layer : undefined),
            momentumStreak: shownStreak,
            motionAngleDeg,
            motionWakeAlpha,
          });
        } else if (ev.type === "orb_spill" && ev.side === side) {
          const fk = cellKey(ev.fromX, ev.fromY);
          movedOrbIds.add(ev.orbId);
          const isSplitChild = splitOrbIds.has(ev.orbId);
          if (isSplitChild && splitSqueezePhase) return;
          const isSkimChild = skimSideOrbIds.has(ev.orbId);
          if (isSkimChild && rawT < 0.18) return;

          const a = startInfoForOrb(ev.fromX, ev.fromY, ev.orbId);
          const d = DIR_DELTA[ev.dir];
          const tMove = isSplitChild ? splitBurstMoveT : isSkimChild ? skimPeelMoveT : moveT;
          const baseR = isSplitChild
            ? lerp(11.5, ORB_R, easeOutCubic(clamp01(splitBurstRawT / 0.4)))
            : isSkimChild
              ? lerp(9.5, ORB_R, easeOutCubic(clamp01(skimPeelRawT / 0.4)))
              : a.fromDualR ?? (a.fromMachine ? MACHINE_ORB_R : ORB_R);
          movingOrbs.push({
            key: `sp-${ev.orbId}-${idx}`,
            cellKeyStr: fk,
            x: a.x + d.dx * lerp(0, 46, tMove),
            y: a.y + d.dy * lerp(0, 46, tMove),
            value: ev.value,
            radius: baseR,
            scale: lerp(1, 0.45, tMove),
            opacity: lerp(1, 0, tMove),
            headings: null,
            momentumStreak: prevStreakByOrbId.get(ev.orbId),
            motionAngleDeg: dirAngleDeg(ev.dir),
            motionWakeAlpha: (1 - tMove) * 0.85,
          });
        } else if (ev.type === "orb_blocked" && ev.side === side) {
          const fk = cellKey(ev.fromX, ev.fromY);
          movedOrbIds.add(ev.orbId);
          const isSplitChild = splitOrbIds.has(ev.orbId);
          if (isSplitChild && splitSqueezePhase) return;
          const isSkimChild = skimSideOrbIds.has(ev.orbId);
          if (isSkimChild && rawT < 0.18) return;

          const a = startInfoForOrb(ev.fromX, ev.fromY, ev.orbId);
          const b = cellCenter(ev.toX, ev.toY);
          const tMove = isSplitChild ? splitBurstMoveT : isSkimChild ? skimPeelMoveT : moveT;
          const approach = clamp01(tMove / 0.65);
          const shake = tMove > 0.65 ? Math.sin((tMove - 0.65) * Math.PI * 6) * 4 : 0;
          const fade = clamp01((tMove - 0.72) / 0.28);
          movingOrbs.push({
            key: `bl-${ev.orbId}-${idx}`,
            cellKeyStr: fk,
            x: lerp(a.x, lerp(a.x, b.x, 0.56), approach) + shake,
            y: lerp(a.y, lerp(a.y, b.y, 0.56), approach),
            value: ev.value,
            radius: a.fromDualR ?? (a.fromMachine ? MACHINE_ORB_R : ORB_R),
            scale: lerp(1, 0.5, fade),
            opacity: 1 - fade,
            headings: null,
            momentumStreak: prevStreakByOrbId.get(ev.orbId),
          });
        }
      });

      // Ensure overpass orbs always paint above underpass orbs during flow!
      for (const mo of movingOrbs) {
        if (mo.layer !== "overpass") orbs.push(mo);
      }
      for (const mo of movingOrbs) {
        if (mo.layer === "overpass") orbs.push(mo);
      }

      for (const ref of prevMap.values()) {
        if (!ref.state.orb && !ref.state.secondaryOrb) continue;
        const rk = cellKey(ref.x, ref.y);
        if (flowClashCells.has(rk)) {
          const isLaneClash = laneFlowClashCells.has(rk);
          if (!isLaneClash && rawT >= 0.68) continue;
          pushRefOrbs(orbs, ref, "st", {
            opacity: 1,
            skipIds: movedOrbIds,
            scaleForId: (id) => (!isLaneClash || !survivingClashLaneOrbIds.has(id) ? clashOrbScale : 1),
            opacityForId: (id, defOp) => {
              if (isLaneClash && survivingClashLaneOrbIds.has(id)) return defOp;
              return rawT >= 0.68 ? 0 : defOp * clashOrbOpacity;
            },
          });
          continue;
        }
        pushRefOrbs(orbs, ref, "st", {
          opacity: 1,
          skipIds: movedOrbIds,
          streakForId:
            !hasMachinePhase && rawT >= 0.74
              ? (id, defStreak) => {
                  const nextS = nextStreakByOrbId.get(id);
                  return nextS && nextS > 0 ? nextS : defStreak && prevStreakByOrbId.has(id) ? undefined : defStreak;
                }
              : undefined,
        });
      }

      return orbs;
    }

    // =========================================================================
    // PHASES 2..6: SHIELDS → OFFENSE_PLAYER → OFFENSE_RIVAL → MACHINE → SHIFT
    // =========================================================================
    const producedIds = new Set<number>();
    const producedSourceById = new Map<number, "producer" | "resonator" | "retaliation" | "overflow">();
    const accumReleaseById = new Map<number, string>();
    const accumChargeCellKeys = new Set<string>();
    const shieldSinkCellKeys = new Set<string>();
    const offenseSinkCellKeys = new Set<string>();
    const manaSinkCellKeys = new Set<string>();
    const combineOrbIds = new Set<number>();
    const portalWarps: Array<{
      id: number;
      value: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      idx: number;
    }> = [];
    const wrapperEchoAnims: Array<{
      id: number;
      value: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      idx: number;
    }> = [];
    const portalWarpOrbIds = new Set<number>();
    const transformByOrbId = new Map<number, { fromValue: number; toValue: number; momentumStreak?: number }>();

    anim.events.forEach((ev, idx) => {
      if (ev.type === "produce" && ev.side === side) {
        producedIds.add(ev.orbId);
        producedSourceById.set(ev.orbId, ev.source ?? "producer");
      } else if (ev.type === "accumulate_charge" && ev.side === side) {
        accumChargeCellKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "accumulate_release" && ev.side === side) {
        accumReleaseById.set(ev.orbId, cellKey(ev.x, ev.y));
      } else if (ev.type === "transform" && ev.side === side) {
        transformByOrbId.set(ev.orbId, {
          fromValue: ev.fromValue,
          toValue: ev.toValue,
          momentumStreak: ev.momentumStreak,
        });
      } else if (ev.type === "harmonic_resonate" && ev.side === side) {
        for (const cell of ev.cells) {
          transformByOrbId.set(cell.orbId, { fromValue: cell.fromValue, toValue: cell.toValue });
        }
      } else if (ev.type === "shuttle_slide" && ev.side === side) {
        transformByOrbId.set(ev.orbId, { fromValue: ev.fromValue, toValue: ev.toValue });
      } else if (ev.type === "combine" && ev.side === side) {
        combineOrbIds.add(ev.orbId);
      } else if (ev.type === "portal_warp" && ev.side === side) {
        portalWarpOrbIds.add(ev.orbId);
        portalWarps.push({
          id: ev.orbId,
          value: ev.value,
          fromX: ev.fromX,
          fromY: ev.fromY,
          toX: ev.toX,
          toY: ev.toY,
          idx,
        });
      } else if (ev.type === "wrapper_echo" && ev.side === side) {
        portalWarpOrbIds.add(ev.orbId);
        wrapperEchoAnims.push({
          id: ev.orbId,
          value: ev.value,
          fromX: ev.fromX,
          fromY: ev.fromY,
          toX: ev.toX,
          toY: ev.toY,
          idx,
        });
      } else if (ev.type === "mana_gain" && ev.side === side) {
        manaSinkCellKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "shield" && ev.side === side) {
        shieldSinkCellKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "damage" && ev.sourceSide === side) {
        offenseSinkCellKeys.add(cellKey(ev.x, ev.y));
      } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === side) {
        offenseSinkCellKeys.add(cellKey(ev.fromX, ev.fromY));
      }
    });

    const inMachine = anim.phase === "machine";
    const hasMachinePhase = phaseIncluded(anim, "machine");
    const machineStarted = phaseReached(anim, "machine");
    const machineFinished = phasePassed(anim, "machine");
    const machineT = inMachine ? clamp01(anim.phaseProgress) : machineStarted ? 1 : 0;
    const { prevStreakByOrbId, coastingOrbIds } = momentumTickMeta();

    // Hide newly produced / capacitor-released orbs until `machine` beat begins;
    // hide portal-warped orbs from normal `portal_out` until `machine` finishes so our vortex anim owns them!
    const skipBeforeMachine = new Set<number>();
    if (!machineStarted) {
      for (const id of producedIds) skipBeforeMachine.add(id);
      for (const id of accumReleaseById.keys()) skipBeforeMachine.add(id);
    }
    if (!machineFinished) {
      for (const id of portalWarpOrbIds) skipBeforeMachine.add(id);
    }

    const producedLocalT = (id: number): number => {
      const src = producedSourceById.get(id);
      if (src === "retaliation" || src === "overflow") {
        // Condense right as the causal counter-arc / shield siphon arrives at the core!
        return clamp01((machineT - 0.34) / 0.58);
      }
      if (src === "resonator") {
        // Materialize as dual wing induction pulses converge in the center core!
        return clamp01((machineT - 0.28) / 0.62);
      }
      return clamp01(machineT / 0.75);
    };

    const radiusForId = (id: number, defaultR: number): number => {
      if (producedIds.has(id) && inMachine) {
        const pt = producedLocalT(id);
        if (pt <= 0) return 0.1;
        return lerp(5, MACHINE_ORB_R, easeOutBack(pt, 1.9));
      }
      const relCell = accumReleaseById.get(id);
      if (relCell !== undefined && inMachine) {
        const relT = accumChargeCellKeys.has(relCell) ? clamp01((machineT - 0.25) / 0.75) : machineT;
        if (relT <= 0) return 0.1;
        return lerp(5, MACHINE_ORB_R, easeOutBack(clamp01(relT / 0.78), 2.1));
      }
      return defaultR;
    };

    const scaleForId = (id: number): number => {
      if (combineOrbIds.has(id) && inMachine) {
        if (machineT < 0.32) return lerp(0.76, 1.34, easeOutCubic(machineT / 0.32));
        return lerp(1.34, 1, easeOutCubic(clamp01((machineT - 0.32) / 0.68)));
      }
      if (transformByOrbId.has(id) && inMachine) {
        if (machineT < 0.22) return lerp(1, 0.88, easeOutCubic(machineT / 0.22));
        return lerp(1.3, 1, easeOutCubic(clamp01((machineT - 0.22) / 0.78)));
      }
      if (coastingOrbIds.has(id) && inMachine && machineT >= 0.18 && machineT <= 0.5) {
        // Subtle tactile settle dip when Momentum steps down a notch (»3→»2 or »2→»1)
        const settleT = clamp01((machineT - 0.18) / 0.32);
        return 1 - 0.055 * Math.sin(settleT * Math.PI);
      }
      return 1;
    };

    const valueForId = (id: number, defaultVal: number): number => {
      const tr = transformByOrbId.get(id);
      if (!tr) return defaultVal;
      if (!machineStarted || (inMachine && machineT < 0.22)) return tr.fromValue;
      return tr.toValue;
    };

    const streakForId = (id: number, defaultStreak: number | undefined): number | undefined => {
      const tr = transformByOrbId.get(id);
      if (tr?.momentumStreak != null) {
        if (!machineStarted || (inMachine && machineT < 0.22)) {
          return tr.momentumStreak > 1 ? tr.momentumStreak - 1 : undefined;
        }
        return tr.momentumStreak;
      }
      // Keep carried prevStreak until tile resolves at machineT = 0.22 (zero jump-cut on coast/expire!)
      if (hasMachinePhase && (!machineStarted || (inMachine && machineT < 0.22))) {
        const prev = prevStreakByOrbId.get(id);
        if (prev && prev > 0) return prev;
      }
      return defaultStreak;
    };

    const opacityForId = (id: number, defaultOp: number): number => {
      if (producedIds.has(id) && inMachine) {
        const pt = producedLocalT(id);
        if (pt <= 0) return 0;
        return defaultOp * clamp01(pt / 0.24);
      }
      const relCell = accumReleaseById.get(id);
      if (relCell !== undefined && inMachine) {
        const relT = accumChargeCellKeys.has(relCell) ? clamp01((machineT - 0.25) / 0.75) : machineT;
        return defaultOp * clamp01(relT / 0.22);
      }
      return defaultOp;
    };

    const activeMap = cellMap();
    const excludeShiftCells = anim.phase === "shift" ? shiftTouchedCellKeys() : null;
    const shiftOrbDim = anim.phase === "shift" ? shiftSpotlightDim() : 1;
    const orbs: RenderOrb[] = [];
    for (const ref of activeMap.values()) {
      if (!ref.state.orb && !ref.state.secondaryOrb) continue;
      const k = cellKey(ref.x, ref.y);
      if (excludeShiftCells?.has(k)) continue;
      pushRefOrbs(orbs, ref, "nx", {
        opacity: cellDimOpacity(k) * shiftOrbDim,
        skipIds: skipBeforeMachine,
        radiusForId,
        scaleForId,
        valueForId,
        streakForId,
        opacityForId,
      });
    }

    // Chambered / diving orbs consumed by Shield Sinks (`shields`), Damage/Cryo Sinks (`offense_*`), and Capacitors (`machine`)
    const sinkBreechDive = (
      t: number,
    ): { radius: number; opacity: number } | null => {
      const diveT = clamp01(t / 0.48);
      if (diveT >= 1) return null;
      // r: 15.5 -> 9 -> 0 as orb dives deep into breech!
      const radius =
        diveT < 0.45
          ? lerp(MACHINE_ORB_R, 9, easeOutCubic(diveT / 0.45))
          : lerp(9, 0.5, easeInOutQuad((diveT - 0.45) / 0.55));
      const opacity = diveT < 0.65 ? 1 : clamp01((1 - diveT) / 0.35);
      return { radius, opacity };
    };

    const offT = offensePhaseProgress(anim, side);
    const offStarted = offensePhaseReached(anim, side);

    anim.events.forEach((ev, idx) => {
      if (ev.type !== "orb_move" || ev.side !== side) return;
      const destKey = cellKey(ev.toX, ev.toY);
      const c = cellCenter(ev.toX, ev.toY);
      const dimOp = cellDimOpacity(destKey);
      const carriedStreak = prevStreakByOrbId.get(ev.orbId);

      // 1. Shield Sink breech consumption during `shields` phase
      if (shieldSinkCellKeys.has(destKey) && anim.phase === "shields") {
        const dive = sinkBreechDive(anim.phaseProgress);
        if (dive) {
          orbs.push({
            key: `sh-dive-${ev.orbId}-${idx}`,
            cellKeyStr: destKey,
            x: c.x,
            y: c.y,
            value: ev.value,
            radius: dive.radius,
            scale: 1,
            opacity: dive.opacity * dimOp,
            headings: null,
            momentumStreak: carriedStreak,
          });
        }
        return;
      }

      // 2. Damage / Cryo Sink breech: waits visibly chambered until side's offense beat, then dives in!
      if (offenseSinkCellKeys.has(destKey)) {
        if (!offStarted) {
          orbs.push({
            key: `off-wait-${ev.orbId}-${idx}`,
            cellKeyStr: destKey,
            x: c.x,
            y: c.y,
            value: ev.value,
            radius: MACHINE_ORB_R,
            scale: 1,
            opacity: dimOp,
            headings: null,
            momentumStreak: carriedStreak,
          });
        } else if (offT >= 0) {
          const dive = sinkBreechDive(offT);
          if (dive) {
            orbs.push({
              key: `off-dive-${ev.orbId}-${idx}`,
              cellKeyStr: destKey,
              x: c.x,
              y: c.y,
              value: ev.value,
              radius: dive.radius,
              scale: 1,
              opacity: dive.opacity * dimOp,
              headings: null,
              momentumStreak: carriedStreak,
            });
          }
        }
        return;
      }

      // 3. Dynamo (mana_sink) breech consumption during manaGainPhase!
      if (manaSinkCellKeys.has(destKey)) {
        const mgPhase = manaGainPhase(anim);
        if (!phaseReached(anim, mgPhase)) {
          orbs.push({
            key: `mn-wait-${ev.orbId}-${idx}`,
            cellKeyStr: destKey,
            x: c.x,
            y: c.y,
            value: ev.value,
            radius: MACHINE_ORB_R,
            scale: 1,
            opacity: dimOp,
            headings: null,
            momentumStreak: carriedStreak,
          });
        } else if (anim.phase === mgPhase) {
          const dive = sinkBreechDive(anim.phaseProgress);
          if (dive) {
            orbs.push({
              key: `mn-dive-${ev.orbId}-${idx}`,
              cellKeyStr: destKey,
              x: c.x,
              y: c.y,
              value: ev.value,
              radius: dive.radius,
              scale: 1,
              opacity: dive.opacity * dimOp,
              headings: null,
              momentumStreak: carriedStreak,
            });
          }
        }
        return;
      }

      // 4. Capacitor absorption: waits in chamber until `machine` beat, then drains into reservoir!
      if (accumChargeCellKeys.has(destKey)) {
        if (!machineStarted) {
          orbs.push({
            key: `ac-wait-${ev.orbId}-${idx}`,
            cellKeyStr: destKey,
            x: c.x,
            y: c.y,
            value: ev.value,
            radius: MACHINE_ORB_R,
            scale: 1,
            opacity: dimOp,
            headings: null,
            momentumStreak: carriedStreak,
          });
        } else if (inMachine) {
          const drainT = clamp01(machineT / 0.48);
          if (drainT < 1) {
            orbs.push({
              key: `ac-drain-${ev.orbId}-${idx}`,
              cellKeyStr: destKey,
              x: c.x,
              y: c.y,
              value: ev.value,
              radius: lerp(MACHINE_ORB_R, 4, easeOutCubic(drainT)),
              scale: 1,
              opacity: (1 - drainT) * dimOp,
              headings: null,
              momentumStreak: carriedStreak,
            });
          }
        }
      }
    });

    // 5. Portal Warp orb vortex: shrinks into portal_in [0..0.44], expands out of portal_out [0.52..1.0]!
    if (!machineFinished && portalWarps.length > 0) {
      for (const pw of portalWarps) {
        const fromC = cellCenter(pw.fromX, pw.fromY);
        const toC = cellCenter(pw.toX, pw.toY);
        const fromKey = cellKey(pw.fromX, pw.fromY);
        const toKey = cellKey(pw.toX, pw.toY);
        if (!machineStarted) {
          orbs.push({
            key: `pw-wait-${pw.id}-${pw.idx}`,
            cellKeyStr: fromKey,
            x: fromC.x,
            y: fromC.y,
            value: pw.value,
            radius: MACHINE_ORB_R,
            scale: 1,
            opacity: cellDimOpacity(fromKey),
            headings: null,
            momentumStreak: prevStreakByOrbId.get(pw.id),
          });
        } else if (inMachine) {
          if (machineT < 0.44) {
            const shrinkT = easeInOutQuad(clamp01(machineT / 0.44));
            orbs.push({
              key: `pw-in-${pw.id}-${pw.idx}`,
              cellKeyStr: fromKey,
              x: fromC.x,
              y: fromC.y,
              value: pw.value,
              radius: MACHINE_ORB_R,
              scale: lerp(1, 0.2, shrinkT),
              opacity: lerp(1, 0.2, clamp01((machineT - 0.26) / 0.18)) * cellDimOpacity(fromKey),
              headings: null,
              momentumStreak: prevStreakByOrbId.get(pw.id),
            });
          } else if (machineT >= 0.52) {
            // Check whether orb survived at exit (no clash)
            const exitRef = activeMap.get(toKey);
            if (exitRef?.state.orb?.id === pw.id) {
              const growT = clamp01((machineT - 0.52) / 0.48);
              orbs.push({
                key: `pw-out-${pw.id}-${pw.idx}`,
                cellKeyStr: toKey,
                x: toC.x,
                y: toC.y,
                value: pw.value,
                radius: MACHINE_ORB_R,
                scale: lerp(0.2, 1, easeOutBack(growT, 1.5)),
                opacity: clamp01(growT / 0.22) * cellDimOpacity(toKey),
                headings: null,
                momentumStreak: exitRef.state.orb.momentumStreak,
              });
            }
          }
        }
      }
    }

    // 5b. Echo Frame Jump-Back Arc: orb visibly hops from Exit → +IN; if a fresh orb also
    //     arrived at +IN during `flow`, keep that fresh orb visibly seated in +IN until the
    //     hopping orb touches down at machineT = 0.80, then bloom into the merged sum (ZERO jump cut!).
    if (!machineFinished && wrapperEchoAnims.length > 0) {
      for (const we of wrapperEchoAnims) {
        const fromC = cellCenter(we.fromX, we.fromY);
        const toC = cellCenter(we.toX, we.toY);
        const fromKey = cellKey(we.fromX, we.fromY);
        const toKey = cellKey(we.toX, we.toY);
        // Check whether a fresh orb moved into +IN during this tick's `flow` phase and merged here
        const freshMove = anim.events.find(
          (ev): ev is Extract<TickEvent, { type: "orb_move" }> =>
            ev.type === "orb_move" && ev.side === side && ev.toX === we.toX && ev.toY === we.toY,
        );
        const mergeEv = anim.events.find(
          (ev): ev is Extract<TickEvent, { type: "combine" }> =>
            ev.type === "combine" && ev.side === side && ev.x === we.toX && ev.y === we.toY && ev.orbId === we.id,
        );

        const echoPrevStreak = prevStreakByOrbId.get(we.id);
        const echoLandingRef = activeMap.get(toKey);
        const echoNextStreak =
          echoLandingRef?.state.orb?.id === we.id ? echoLandingRef.state.orb.momentumStreak : undefined;

        if (!machineStarted) {
          // Echo orb waits visibly in Exit cap
          orbs.push({
            key: `we-wait-${we.id}-${we.idx}`,
            cellKeyStr: fromKey,
            x: fromC.x,
            y: fromC.y,
            value: we.value,
            radius: MACHINE_ORB_R,
            scale: 1,
            opacity: cellDimOpacity(fromKey),
            headings: null,
            momentumStreak: echoPrevStreak,
          });
          // Fresh orb stays visibly seated in +IN (no premature disappearance!)
          if (freshMove) {
            orbs.push({
              key: `we-fresh-wait-${freshMove.orbId}-${we.idx}`,
              cellKeyStr: toKey,
              x: toC.x,
              y: toC.y,
              value: freshMove.value,
              radius: MACHINE_ORB_R,
              scale: 1,
              opacity: cellDimOpacity(toKey),
              headings: null,
              momentumStreak: prevStreakByOrbId.get(freshMove.orbId),
            });
          }
        } else if (inMachine) {
          const hopEnd = mergeEv ? 0.78 : 1.0;
          if (machineT < hopEnd) {
            // Keep fresh orb seated in +IN until touchdown, smoothly folding in right as the hopper lands
            if (freshMove) {
              const absorbT = clamp01((machineT - (hopEnd - 0.16)) / 0.16);
              orbs.push({
                key: `we-fresh-hold-${freshMove.orbId}-${we.idx}`,
                cellKeyStr: toKey,
                x: toC.x,
                y: toC.y,
                value: freshMove.value,
                radius: MACHINE_ORB_R,
                scale: lerp(1, 0.55, easeInOutQuad(absorbT)),
                opacity: (1 - absorbT) * cellDimOpacity(toKey),
                headings: null,
                momentumStreak: prevStreakByOrbId.get(freshMove.orbId),
              });
            }
            // Tight crisp hop right over the middle tile
            const dx = fromC.x - toC.x;
            const dy = fromC.y - toC.y;
            const dist = Math.hypot(dx, dy) || 1;
            const nx = dy / dist;
            const ny = -dx / dist;
            const ctrlX = (fromC.x + toC.x) / 2 + nx * 46;
            const ctrlY = (fromC.y + toC.y) / 2 + ny * 46;
            const u = easeInOutQuad(clamp01(machineT / hopEnd));
            const inv = 1 - u;
            const arcX = inv * inv * fromC.x + 2 * inv * u * ctrlX + u * u * toC.x;
            const arcY = inv * inv * fromC.y + 2 * inv * u * ctrlY + u * u * toC.y;
            const tanX = 2 * inv * (ctrlX - fromC.x) + 2 * u * (toC.x - ctrlX);
            const tanY = 2 * inv * (ctrlY - fromC.y) + 2 * u * (toC.y - ctrlY);
            const hopAngleDeg = Math.hypot(tanX, tanY) > 0.5 ? (Math.atan2(tanY, tanX) * 180) / Math.PI : undefined;
            const hopWakeAlpha = Math.sin(u * Math.PI);
            const hopScale = 1 + 0.18 * Math.sin(Math.PI * u);
            const survived = echoLandingRef?.state.orb?.id === we.id;
            const op = survived ? 1 : 1 - clamp01((machineT - 0.78) / 0.22);
            const hopStreak = !mergeEv && u >= 0.86 ? echoNextStreak : echoPrevStreak;
            orbs.push({
              key: `we-hop-${we.id}-${we.idx}`,
              cellKeyStr: u < 0.5 ? fromKey : toKey,
              x: arcX,
              y: arcY,
              value: we.value,
              radius: MACHINE_ORB_R,
              scale: hopScale,
              opacity: op * Math.max(cellDimOpacity(fromKey), cellDimOpacity(toKey)),
              headings: null,
              momentumStreak: hopStreak,
              motionAngleDeg: hopAngleDeg,
              motionWakeAlpha: hopWakeAlpha,
            });
          } else if (mergeEv) {
            // Touchdown! Bloom smoothly into the single merged orb with the summed value!
            const popT = clamp01((machineT - hopEnd) / (1 - hopEnd));
            orbs.push({
              key: `we-merged-${we.id}-${we.idx}`,
              cellKeyStr: toKey,
              x: toC.x,
              y: toC.y,
              value: mergeEv.outputValue,
              radius: MACHINE_ORB_R,
              scale: lerp(1.3, 1, easeOutCubic(popT)),
              opacity: cellDimOpacity(toKey),
              headings: null,
            });
          }
        }
      }
    }

    return orbs;
  });

  // Curved magenta wormhole tether arcs: visible on portal hover, ghost portal placement, OR live `portal_warp`!
  const portalTethers = createMemo<PortalTetherItem[]>(() => {
    const anim = animNow();
    const side = props.side;
    const out: PortalTetherItem[] = [];

    // 1. Live warp arcs during `machine` beat
    if (anim && anim.phase === "machine") {
      const mt = clamp01(anim.phaseProgress);
      anim.events.forEach((ev, idx) => {
        if (ev.type === "portal_warp" && ev.side === side) {
          const from = cellCenter(ev.fromX, ev.fromY);
          const to = cellCenter(ev.toX, ev.toY);
          const arc = buildPortalArcPath(from, to);
          out.push({
            id: `pt-warp-${idx}`,
            from,
            to,
            ...arc,
            mode: "warp",
            warpT: mt,
          });
        }
      });
      return out;
    }

    if (anim) return out;

    // 2. Hover or ghost portal tether
    const map = cellMap();
    const hiddenId = props.hiddenInstanceId;
    const hoveredId = props.hoveredInstanceId;
    const hoveredCell = props.hoveredCell;

    const activeChannels = new Set<number>();
    if (hoveredId) {
      for (const ref of map.values()) {
        if (ref.piece.instanceId === hoveredId && (ref.cellDef.kind === "portal_in" || ref.cellDef.kind === "portal_out")) {
          activeChannels.add(getPortalChannel(ref.cellDef));
        }
      }
    }
    if (hoveredCell) {
      const href = map.get(cellKey(hoveredCell.x, hoveredCell.y));
      if (href && (href.cellDef.kind === "portal_in" || href.cellDef.kind === "portal_out")) {
        activeChannels.add(getPortalChannel(href.cellDef));
      }
    }

    // Also inspect ghost placement/move for portal_in / portal_out
    const ghost = props.ghostFootprint;
    const ghostPortals: Array<{ kind: "portal_in" | "portal_out"; x: number; y: number; channel: number }> = [];
    if (ghost && ghost.valid) {
      const def = props.pieceDefs[ghost.defId];
      if (def) {
        for (const c of getFootprint(def, ghost.x, ghost.y, ghost.rotation, Boolean(ghost.flipped))) {
          if (c.cellDef.kind === "portal_in" || c.cellDef.kind === "portal_out") {
            const ch = getPortalChannel(c.cellDef);
            activeChannels.add(ch);
            ghostPortals.push({ kind: c.cellDef.kind, x: c.x, y: c.y, channel: ch });
          }
        }
      }
    }

    if (activeChannels.size === 0) return out;

    for (const ch of activeChannels) {
      const ins: Point[] = [];
      const outs: Point[] = [];
      for (const ref of map.values()) {
        if (ref.piece.instanceId === hiddenId) continue;
        if (ref.cellDef.kind === "portal_in" && getPortalChannel(ref.cellDef) === ch) {
          ins.push(cellCenter(ref.x, ref.y));
        } else if (ref.cellDef.kind === "portal_out" && getPortalChannel(ref.cellDef) === ch) {
          outs.push(cellCenter(ref.x, ref.y));
        }
      }
      for (const gp of ghostPortals) {
        if (gp.channel !== ch) continue;
        if (gp.kind === "portal_in") ins.push(cellCenter(gp.x, gp.y));
        else outs.push(cellCenter(gp.x, gp.y));
      }
      const primaryExit = outs[0];
      if (!primaryExit) continue;
      ins.forEach((pIn, idx) => {
        const arc = buildPortalArcPath(pIn, primaryExit);
        out.push({
          id: `pt-hov-${ch}-${idx}`,
          from: pIn,
          to: primaryExit,
          ...arc,
          mode: "hover",
          warpT: 0,
        });
      });
    }

    return out;
  });

  // Flow beat — Enhanced Splitter Prism Squeeze & Amber-Violet Dual Burst Rays
  const flowSplitFx = createMemo<FlowSplitFxItem[]>(() => {
    const anim = animNow();
    if (!anim || anim.phase !== "flow") return [];
    const rawT = clamp01(anim.phaseProgress);
    if (rawT < 0.24 || rawT > 0.95) return [];
    const t = clamp01((rawT - 0.24) / 0.71);
    const items: FlowSplitFxItem[] = [];
    anim.events.forEach((ev, idx) => {
      if (ev.type === "split" && ev.side === props.side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({
          id: `fl-sp-${idx}`,
          x: c.x,
          y: c.y,
          primaryDir: ev.primaryDir,
          secondaryDir: ev.secondaryDir,
          t,
        });
      }
    });
    return items;
  });

  // Beat-synchronized chamber & flow event FX (dedicated bespoke signatures for every tile — ZERO generic ripples!)
  const beatFxItems = createMemo<BeatFxItem[]>(() => {
    const anim = animNow();
    if (!anim) return [];
    const side = props.side;
    const map = cellMap();
    const items: BeatFxItem[] = [];

    if (anim.phase === "flow") {
      // Sync Gate hydraulic latch release twin launch brackets & forward speed-streaks [0.0..0.78]
      if (anim.phaseProgress <= 0.78) {
        const st = clamp01(anim.phaseProgress / 0.78);
        anim.events.forEach((ev, idx) => {
          if (ev.type === "sync_release" && ev.side === side) {
            ev.cells.forEach((cell, ci) => {
              const c = cellCenter(cell.x, cell.y);
              const ref = map.get(cellKey(cell.x, cell.y));
              const outDir = ref ? DIRECTIONS.find((d) => ref.ports[d] === "output") : undefined;
              items.push({ id: `fx-sy-${idx}-${ci}`, kind: "sync_snap", x: c.x, y: c.y, outDir, t: st });
            });
          }
        });
      }
      // Skimmer Layer-6 brass shear blade sweep across seam between main orb & peeling '1'-orb [0.10..0.85]
      if (anim.phaseProgress >= 0.1 && anim.phaseProgress <= 0.85) {
        const skt = clamp01((anim.phaseProgress - 0.1) / 0.75);
        anim.events.forEach((ev, idx) => {
          if (ev.type === "skim" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            items.push({
              id: `fx-sk-${idx}`,
              kind: "skim_tap",
              x: c.x,
              y: c.y,
              dir: ev.skimDir,
              outDir: ev.mainDir,
              t: skt,
            });
          }
        });
      }
      // Alternator & Rotary Core mechanical toggle-arm snap sweep [0.20..0.85]
      if (anim.phaseProgress >= 0.2 && anim.phaseProgress <= 0.85) {
        const at = clamp01((anim.phaseProgress - 0.2) / 0.65);
        anim.events.forEach((ev, idx) => {
          if (ev.type === "alt_flip" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            items.push({
              id: `fx-alt-${idx}`,
              kind: "alt_snap",
              x: c.x,
              y: c.y,
              fromDir: ev.firedDir,
              dir: ev.nextDir,
              t: at,
            });
          }
        });
      }
      if (anim.phaseProgress >= 0.58) {
        const t = clamp01((anim.phaseProgress - 0.58) / 0.42);
        anim.events.forEach((ev, idx) => {
          if (ev.type === "orb_spill" && ev.side === side) {
            const edge = cellBorderPoint(ev.fromX, ev.fromY, ev.dir);
            items.push({ id: `fx-sp-${idx}`, kind: "spill", x: edge.x, y: edge.y, dir: ev.dir, t });
          } else if (ev.type === "orb_blocked" && ev.side === side) {
            const c = cellCenter(ev.toX, ev.toY);
            items.push({ id: `fx-bl-${idx}`, kind: "blocked", x: c.x, y: c.y, t });
          }
        });
      }
      // If this tick has no `machine` beat (pure flow/coasting tick), play Momentum coast/expire feedback right on landing!
      if (!phaseIncluded(anim, "machine") && anim.phaseProgress >= 0.68) {
        const dt = clamp01((anim.phaseProgress - 0.68) / 0.32);
        for (const decay of momentumTickMeta().decayEvents) {
          items.push({
            id: `fx-${decay.id}`,
            kind: decay.nextStreak === 0 ? "momentum_expire" : "momentum_coast",
            x: decay.x,
            y: decay.y,
            prevStreak: decay.prevStreak,
            streak: decay.nextStreak,
            t: dt,
          });
        }
      }
    } else if (anim.phase === "shields") {
      const t = clamp01(anim.phaseProgress);
      anim.events.forEach((ev, idx) => {
        if (ev.type === "shield" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `fx-sf-sh-${idx}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.shield, t });
        }
      });
    } else if (isOffensePhaseFor(anim, side)) {
      const t = clamp01(anim.phaseProgress);
      const seenSlowSources = new Set<string>();
      anim.events.forEach((ev, idx) => {
        if (ev.type === "damage" && ev.sourceSide === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `fx-sf-dm-${idx}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.dmg, t });
        } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === side) {
          const srcKey = cellKey(ev.fromX, ev.fromY);
          if (!seenSlowSources.has(srcKey)) {
            seenSlowSources.add(srcKey);
            const c = cellCenter(ev.fromX, ev.fromY);
            items.push({ id: `fx-sf-sl-${srcKey}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.slow, t });
          }
        }
      });
    }

    // Dynamo (mana_sink) upward teal-gold energy spark during its resolved beat
    if (anim.phase === manaGainPhase(anim)) {
      const mt = clamp01(anim.phaseProgress);
      anim.events.forEach((ev, idx) => {
        if (ev.type === "mana_gain" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({
            id: `fx-mn-${idx}`,
            kind: "mana_spark",
            x: c.x,
            y: c.y,
            accent: PALETTE.mana,
            t: mt,
          });
        }
      });
    }

    if (anim.phase === "machine") {
      const t = clamp01(anim.phaseProgress);
      anim.events.forEach((ev, idx) => {
        if (ev.type === "transform" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          const ref = map.get(cellKey(ev.x, ev.y));
          if (ev.momentumStreak != null) {
            const outDir = ref ? DIRECTIONS.find((d) => ref.ports[d] === "output") : "N";
            items.push({
              id: `fx-mom-${idx}`,
              kind: "momentum_boost",
              x: c.x,
              y: c.y,
              outDir,
              accent: PALETTE.momentum,
              streak: ev.momentumStreak,
              t,
            });
          } else if (ref?.cellDef.kind === "adder") {
            items.push({
              id: `fx-add-${idx}`,
              kind: "adder_surge",
              x: c.x,
              y: c.y,
              accent: PALETTE.adder,
              t,
            });
          } else {
            items.push({
              id: `fx-mul-${idx}`,
              kind: "multiplier_flash",
              x: c.x,
              y: c.y,
              accent: PALETTE.mult,
              t,
            });
          }
        } else if (ev.type === "combine" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          const ref = map.get(cellKey(ev.x, ev.y));
          const inputDirs = ref ? DIRECTIONS.filter((d) => ref.ports[d] === "input") : (["S", "E"] as const);
          items.push({
            id: `fx-cmb-${idx}`,
            kind: "combine",
            x: c.x,
            y: c.y,
            inputDirs,
            accent: PALETTE.combiner,
            t,
          });
        } else if (ev.type === "produce" && ev.side === side) {
          // Retaliation, Overflow, and Resonator have their own dedicated causal FX memos (ZERO generic ripple!)
          if (ev.source === "retaliation" || ev.source === "overflow" || ev.source === "resonator") {
            return;
          }
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `fx-pr-${idx}`, kind: "produce", x: c.x, y: c.y, accent: PALETTE.orb, t });
        } else if (ev.type === "accumulate_charge" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `fx-ac-${idx}`, kind: "accumulate_charge", x: c.x, y: c.y, t });
        } else if (ev.type === "accumulate_release" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `fx-ar-${idx}`, kind: "accumulate_release", x: c.x, y: c.y, t });
        }
      });

      // Momentum decay (coasting »3→»2→»1) & expiration (»1→0) feedback synchronized to tile resolution!
      for (const decay of momentumTickMeta().decayEvents) {
        const startT =
          decay.source === "portal"
            ? 0.52
            : decay.source === "echo"
              ? 0.76
              : decay.source === "echo_merge"
                ? 0.74
                : 0.18;
        if (t >= startT) {
          const dt = clamp01((t - startT) / (1 - startT));
          items.push({
            id: `fx-${decay.id}`,
            kind: decay.nextStreak === 0 ? "momentum_expire" : "momentum_coast",
            x: decay.x,
            y: decay.y,
            prevStreak: decay.prevStreak,
            streak: decay.nextStreak,
            t: dt,
          });
        }
      }
    }

    return items;
  });

  // Causal Reactive Core FX: Retaliation Counter-Arc (from struck front edge) & Overflow Siphon (from Shield Barrier)
  const reactiveArcFx = createMemo<ReactiveArcFxItem[]>(() => {
    const anim = animNow();
    if (!anim || anim.phase !== "machine") return [];
    const side = props.side;
    const t = clamp01(anim.phaseProgress);
    const out: ReactiveArcFxItem[] = [];
    const frontY = side === "player" ? 4 : vb().height - 4;
    const barrierY = side === "player" ? BOARD_PAD - 5 : vb().height - BOARD_PAD + 5;
    const boardMidX = vb().width / 2;

    const dmgHits = anim.events.filter(
      (e): e is Extract<TickEvent, { type: "damage" }> =>
        e.type === "damage" && e.targetSide === side && e.hpLoss > 0,
    );
    const shieldCols = anim.events
      .filter((e): e is Extract<TickEvent, { type: "shield" }> => e.type === "shield" && e.side === side)
      .map((e) => e.x);

    anim.events.forEach((ev, idx) => {
      if (ev.type !== "produce" || ev.side !== side) return;
      if (ev.source === "retaliation") {
        const to = cellCenter(ev.x, ev.y);
        // Primary struck column: highest hpLoss (tie-break: closest to core), or board center fallback
        let primaryHit = dmgHits[0];
        for (const h of dmgHits) {
          if (
            !primaryHit ||
            h.hpLoss > primaryHit.hpLoss ||
            (h.hpLoss === primaryHit.hpLoss && Math.abs(h.x - ev.x) < Math.abs(primaryHit.x - ev.x))
          ) {
            primaryHit = h;
          }
        }
        const totalHpLoss = dmgHits.reduce((sum, h) => sum + h.hpLoss, 0) || ev.value;
        const from: Point = {
          x: primaryHit ? columnCenterX(primaryHit.x) : boardMidX,
          y: frontY,
        };
        const bowSign = to.x >= from.x ? (side === "player" ? -1 : 1) : side === "player" ? 1 : -1;
        const mainArc = buildCausalArcPath(from, to, bowSign);
        const secondaryArcs: Array<{ id: string; from: Point; d: string; ctrl: Point }> = [];
        const seenCols = new Set<number>(primaryHit ? [primaryHit.x] : []);
        dmgHits.forEach((h, hi) => {
          if (seenCols.has(h.x)) return;
          seenCols.add(h.x);
          const sFrom: Point = { x: columnCenterX(h.x), y: frontY };
          const sBow = to.x >= sFrom.x ? (side === "player" ? -1 : 1) : side === "player" ? 1 : -1;
          const sArc = buildCausalArcPath(sFrom, to, sBow);
          secondaryArcs.push({ id: `ret-sec-${idx}-${hi}`, from: sFrom, d: sArc.d, ctrl: sArc.ctrl });
        });
        out.push({
          id: `fx-ret-${idx}`,
          kind: "retaliation_arc",
          from,
          to,
          d: mainArc.d,
          ctrl: mainArc.ctrl,
          secondaryArcs: secondaryArcs.length > 0 ? secondaryArcs : undefined,
          t,
          value: ev.value,
          impactAmount: totalHpLoss,
        });
      } else if (ev.source === "overflow") {
        const to = cellCenter(ev.x, ev.y);
        let originCol = ev.x;
        if (shieldCols.length > 0) {
          let bestDist = Infinity;
          for (const sc of shieldCols) {
            const dist = Math.abs(sc - ev.x);
            if (dist < bestDist) {
              bestDist = dist;
              originCol = sc;
            }
          }
        }
        const from: Point = { x: columnCenterX(originCol), y: barrierY };
        const bowSign = to.x >= from.x ? (side === "player" ? 1 : -1) : side === "player" ? -1 : 1;
        const arc = buildCausalArcPath(from, to, bowSign);
        out.push({
          id: `fx-ovf-${idx}`,
          kind: "overflow_siphon",
          from,
          to,
          d: arc.d,
          ctrl: arc.ctrl,
          t,
          value: ev.value,
        });
      }
    });

    return out;
  });

  // Resonator True Harmonic Standing-Wave FX during `machine`
  const resonatorWaveFx = createMemo<ResonatorWaveFxItem[]>(() => {
    const anim = animNow();
    if (!anim || anim.phase !== "machine") return [];
    const side = props.side;
    const t = clamp01(anim.phaseProgress);
    const map = cellMap();
    const out: ResonatorWaveFxItem[] = [];

    anim.events.forEach((ev, idx) => {
      if (ev.type !== "produce" || ev.side !== side || ev.source !== "resonator") return;
      const ref = map.get(cellKey(ev.x, ev.y));
      if (!ref) return;
      const rc = cellCenter(ref.x, ref.y);
      const footprint = getPieceCells(ref.piece, ref.def);
      const wingIndices = getResonatorWings(ref.def, ref.cellIndex);
      const wings: Array<{ key: string; wx: number; wy: number; hasOrb: boolean }> = [];
      let axisAngleDeg = 0;

      for (const wi of wingIndices) {
        const fp = footprint[wi];
        if (!fp) continue;
        const wc = cellCenter(fp.x, fp.y);
        const wingRef = map.get(cellKey(fp.x, fp.y));
        const hasOrb = Boolean(wingRef?.state.orb != null && wingRef.state.orb.value > 0);
        if (wings.length === 0) {
          axisAngleDeg = (Math.atan2(rc.y - wc.y, rc.x - wc.x) * 180) / Math.PI;
        }
        wings.push({ key: `rw-${idx}-${wi}`, wx: wc.x, wy: wc.y, hasOrb });
      }

      out.push({
        id: `fx-res-${idx}`,
        cx: rc.x,
        cy: rc.y,
        value: ev.value,
        t,
        axisAngleDeg,
        wings,
      });
    });

    return out;
  });

  // Direct Causal Beams:
  // - Shield Sinks → Front-Edge Shield Barrier during `"shields"`
  // - Cryo Rail → Board Edge (`cryo_out`) during own offense beat
  // - Board Edge → Frozen Target Tile (`cryo_in`) during opposing offense beat
  const causalBeamsFx = createMemo<CausalBeamFxItem[]>(() => {
    const anim = animNow();
    if (!anim) return [];
    const side = props.side;
    const out: CausalBeamFxItem[] = [];

    // 1. Shield Sink -> Barrier cobalt beam during `shields` beat
    if (anim.phase === "shields") {
      const u = clamp01(anim.phaseProgress);
      const sweepT = easeOutCubic(clamp01(u / 0.36));
      const flareT = clamp01((u - 0.26) / 0.74);
      const opacity = u < 0.08 ? clamp01(u / 0.08) : u > 0.78 ? clamp01((1 - u) / 0.22) : 1;
      anim.events.forEach((ev, idx) => {
        if (ev.type === "shield" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          out.push({
            id: `cb-sh-${idx}`,
            kind: "shield_beam",
            x: c.x,
            y: c.y,
            sweepT,
            flareT,
            opacity,
          });
        }
      });
    }

    // 2. Outgoing Rail Cannon & Cryo Frost Lance on THIS board during own offense beat
    const ownOffT = offensePhaseProgress(anim, side);
    if (ownOffT >= 0) {
      const dmgSweepT = easeOutCubic(clamp01(ownOffT / 0.24));
      const dmgFlareT = clamp01((ownOffT - 0.16) / 0.84);
      const dmgOpacity = ownOffT < 0.05 ? clamp01(ownOffT / 0.05) : ownOffT > 0.78 ? clamp01((1 - ownOffT) / 0.22) : 1;
      const sweepT = easeOutCubic(clamp01(ownOffT / 0.28));
      const flareT = clamp01((ownOffT - 0.22) / 0.78);
      const opacity = ownOffT < 0.06 ? clamp01(ownOffT / 0.06) : ownOffT > 0.78 ? clamp01((1 - ownOffT) / 0.22) : 1;
      const seenCryoOut = new Set<string>();
      anim.events.forEach((ev, idx) => {
        if (ev.type === "damage" && ev.sourceSide === side) {
          const c = cellCenter(ev.x, ev.y);
          out.push({
            id: `cb-do-${idx}`,
            kind: "damage_out",
            x: c.x,
            y: c.y,
            sweepT: dmgSweepT,
            flareT: dmgFlareT,
            opacity: dmgOpacity,
          });
        } else if (ev.type === "slow_hit" && ev.sourceSide === side) {
          const srcKey = cellKey(ev.fromX, ev.fromY);
          if (!seenCryoOut.has(srcKey)) {
            seenCryoOut.add(srcKey);
            const c = cellCenter(ev.fromX, ev.fromY);
            out.push({
              id: `cb-co-h-${srcKey}`,
              kind: "cryo_out",
              x: c.x,
              y: c.y,
              sweepT,
              flareT,
              opacity,
              hit: true,
            });
          }
        } else if (ev.type === "slow_miss" && ev.sourceSide === side) {
          const srcKey = cellKey(ev.fromX, ev.fromY);
          if (!seenCryoOut.has(srcKey)) {
            seenCryoOut.add(srcKey);
            const c = cellCenter(ev.fromX, ev.fromY);
            out.push({
              id: `cb-co-m-${srcKey}`,
              kind: "cryo_out",
              x: c.x,
              y: c.y,
              sweepT,
              flareT,
              opacity,
              hit: false,
            });
          }
        }
      });
    }

    // 3. Incoming Cryo Frost Lance on THIS board during OPPOSING side's offense beat (synced with EngagementBus!)
    const opposingSide = side === "player" ? "enemy" : "player";
    const oppOffT = offensePhaseProgress(anim, opposingSide);
    if (oppOffT >= 0.24 && oppOffT < 1) {
      // Hits (`slow_hit`): group per piercing shot into ONE continuous column beam!
      if (oppOffT >= 0.26) {
        const sweepT = easeOutCubic(clamp01((oppOffT - 0.26) / 0.36));
        const tailT = clamp01((oppOffT - 0.54) / 0.46);
        const opacity = oppOffT < 0.32 ? clamp01((oppOffT - 0.26) / 0.06) : oppOffT > 0.8 ? clamp01((1 - oppOffT) / 0.2) : 1;
        const entryY = side === "player" ? 0 : vb().height;
        const dirSign = side === "player" ? 1 : -1;

        const shotGroups = new Map<string, Array<Extract<TickEvent, { type: "slow_hit" }>>>();
        for (const ev of anim.events) {
          if (ev.type === "slow_hit" && ev.targetSide === side) {
            const shotKey = `${ev.sourceSide}:${ev.fromX}:${ev.fromY}:${ev.targetX}`;
            const list = shotGroups.get(shotKey);
            if (list) list.push(ev);
            else shotGroups.set(shotKey, [ev]);
          }
        }

        for (const [shotKey, list] of shotGroups) {
          const sorted = [...list].sort((a, b) => (side === "player" ? a.targetY - b.targetY : b.targetY - a.targetY));
          const last = sorted[sorted.length - 1];
          const stoppedByArmor = Boolean(last.stoppedByArmor);
          const piercedThrough = !stoppedByArmor;
          const bx = columnCenterX(last.targetX);
          const lastCenterY = cellCenter(last.targetX, last.targetY).y;
          const endY = stoppedByArmor
            ? lastCenterY - dirSign * (CELL_SIZE / 2 - 6)
            : side === "player"
              ? vb().height + 18
              : -18;
          const span = Math.max(1, Math.abs(endY - entryY));
          const targets: CryoHitTarget[] = sorted.map((hit) => {
            const c = cellCenter(hit.targetX, hit.targetY);
            const reachFrac = hit.stoppedByArmor ? 0.92 : clamp01(Math.abs(c.y - entryY) / span);
            const uReach = 1 - Math.cbrt(Math.max(0, 1 - reachFrac));
            const hitAtT = 0.26 + 0.36 * uReach;
            const tileFlareT = clamp01((oppOffT - hitAtT) / Math.max(0.24, 1 - hitAtT));
            return {
              key: cellKey(hit.targetX, hit.targetY),
              x: c.x,
              y: c.y,
              stoppedByArmor: Boolean(hit.stoppedByArmor),
              flareT: tileFlareT,
            };
          });
          const armorFlareT = stoppedByArmor ? targets[targets.length - 1]?.flareT ?? 0 : tailT;
          out.push({
            id: `cb-ci-${shotKey}`,
            kind: "cryo_in",
            x: bx,
            y: lastCenterY,
            endY,
            sweepT,
            flareT: armorFlareT,
            opacity,
            hit: true,
            piercedThrough,
            stoppedByArmor,
            targets,
          });
        }
      }

      // Misses (`slow_miss`): sweep ALL THE WAY across the empty column & cleanly off the far back edge!
      const missSweepT = easeOutCubic(clamp01((oppOffT - 0.24) / 0.48));
      const missTailT = clamp01((oppOffT - 0.48) / 0.52);
      const missOpacity =
        oppOffT < 0.3 ? clamp01((oppOffT - 0.24) / 0.06) : oppOffT > 0.74 ? clamp01((1 - oppOffT) / 0.26) : 1;
      anim.events.forEach((ev, idx) => {
        if (ev.type === "slow_miss" && ev.targetSide === side) {
          out.push({
            id: `cb-cmp-${idx}`,
            kind: "cryo_miss_pass",
            x: columnCenterX(ev.column),
            y: 0,
            sweepT: missSweepT,
            flareT: missTailT,
            opacity: missOpacity,
            hit: false,
          });
        }
      });
    }

    return out;
  });

  // Incoming Rail Cannon Damage Rays terminating cleanly AT `shieldBarrierY()` with 3 outcome-specific impact animations!
  const incomingDamageFx = createMemo<IncomingDamageFxItem[]>(() => {
    const anim = animNow();
    if (!anim) return [];
    const side = props.side;
    const opposingSide = side === "player" ? "enemy" : "player";
    const oppOffT = offensePhaseProgress(anim, opposingSide);
    if (oppOffT < 0.24 || oppOffT >= 1) return [];
    const sweepT = easeOutCubic(clamp01((oppOffT - 0.24) / 0.14));
    const flareT = clamp01((oppOffT - 0.3) / 0.7);
    const opacity =
      oppOffT < 0.29 ? clamp01((oppOffT - 0.24) / 0.05) : oppOffT > 0.82 ? clamp01((1 - oppOffT) / 0.18) : 1;
    const out: IncomingDamageFxItem[] = [];
    anim.events.forEach((ev, idx) => {
      if (ev.type === "damage" && ev.targetSide === side) {
        out.push({
          id: `dmg-in-${idx}`,
          x: columnCenterX(ev.x),
          sweepT,
          flareT,
          opacity,
          raw: ev.raw,
          blocked: ev.blocked,
          hpLoss: ev.hpLoss,
        });
      }
    });
    return out;
  });

  // Impact FX: Shield Sink wave ring during `shields` (damage lances & lingering callouts live in Layer 6C/6D!)
  const impactFxItems = createMemo<ImpactFxItem[]>(() => {
    const anim = animNow();
    if (!anim) return [];
    const side = props.side;
    const items: ImpactFxItem[] = [];

    if (anim.phase === "shields") {
      const t = clamp01(anim.phaseProgress);
      anim.events.forEach((ev, idx) => {
        if (ev.type === "shield" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `i-sh-${idx}`, kind: "shield", x: c.x, y: c.y, t });
        }
      });
    }

    return items;
  });

  // Next-tick clash warning cells (subtle dashed tile-outline in idle planning; amplified in Time Spine spotlight)
  const forecastClashCells = createMemo<Array<{ id: string; x: number; y: number; label: string }>>(() => {
    if (animNow() || !props.nextTickPreview) return [];
    const side = props.side;
    const seen = new Set<string>();
    const out: Array<{ id: string; x: number; y: number; label: string }> = [];
    props.nextTickPreview.events.forEach((ev, idx) => {
      if (ev.type === "orb_clash" && ev.side === side) {
        const k = cellKey(ev.x, ev.y);
        if (seen.has(k)) return;
        seen.add(k);
        const c = cellCenter(ev.x, ev.y);
        out.push({ id: `fc-cl-${k}-${idx}`, x: c.x, y: c.y, label: formatClashForecastLabel(ev.cancelledValues) });
      }
    });
    return out;
  });

  // Forecast Spotlight Causal Preview Beams (active when hovering/pinning +1, +2, or +3!)
  const forecastBeams = createMemo<ForecastBeamItem[]>(() => {
    if (!props.spotlightForecast || animNow() || !props.nextTickPreview) return [];
    const side = props.side;
    const dirSign = side === "player" ? 1 : -1;
    const out: ForecastBeamItem[] = [];
    const seenCryoOut = new Set<string>();
    const cryoInShots = new Map<string, Array<Extract<TickEvent, { type: "slow_hit" }>>>();

    props.nextTickPreview.events.forEach((ev, idx) => {
      if (ev.type === "shield" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        out.push({ id: `fb-sh-${idx}`, kind: "shield", x: c.x, y: c.y, label: `+${ev.value}` });
      } else if (ev.type === "damage" && ev.sourceSide === side) {
        const c = cellCenter(ev.x, ev.y);
        out.push({ id: `fb-dm-${idx}`, kind: "damage", x: c.x, y: c.y, label: `−${ev.raw}` });
      } else if (ev.type === "orb_clash" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        out.push({
          id: `fb-cl-${idx}`,
          kind: "clash",
          x: c.x,
          y: c.y,
          label: formatClashForecastLabel(ev.cancelledValues),
        });
      } else if (ev.type === "slow_hit" && ev.sourceSide === side) {
        const srcKey = cellKey(ev.fromX, ev.fromY);
        if (!seenCryoOut.has(srcKey)) {
          seenCryoOut.add(srcKey);
          const c = cellCenter(ev.fromX, ev.fromY);
          out.push({ id: `fb-co-${srcKey}`, kind: "cryo_out", x: c.x, y: c.y, hit: true });
        }
      } else if (ev.type === "slow_miss" && ev.sourceSide === side) {
        const srcKey = cellKey(ev.fromX, ev.fromY);
        if (!seenCryoOut.has(srcKey)) {
          seenCryoOut.add(srcKey);
          const c = cellCenter(ev.fromX, ev.fromY);
          out.push({ id: `fb-cm-${srcKey}`, kind: "cryo_out", x: c.x, y: c.y, hit: false });
        }
      } else if (ev.type === "slow_hit" && ev.targetSide === side) {
        const shotKey = `${ev.sourceSide}:${ev.fromX}:${ev.fromY}:${ev.targetX}`;
        const list = cryoInShots.get(shotKey);
        if (list) list.push(ev);
        else cryoInShots.set(shotKey, [ev]);
      }
    });

    for (const [shotKey, list] of cryoInShots) {
      const sorted = [...list].sort((a, b) => (side === "player" ? a.targetY - b.targetY : b.targetY - a.targetY));
      const last = sorted[sorted.length - 1];
      const stoppedByArmor = Boolean(last.stoppedByArmor);
      const piercedThrough = !stoppedByArmor;
      const lastCenterY = cellCenter(last.targetX, last.targetY).y;
      const endY = stoppedByArmor
        ? lastCenterY - dirSign * (CELL_SIZE / 2 - 6)
        : side === "player"
          ? vb().height - 4
          : 4;
      const targets: CryoHitTarget[] = sorted.map((hit) => {
        const c = cellCenter(hit.targetX, hit.targetY);
        return {
          key: cellKey(hit.targetX, hit.targetY),
          x: c.x,
          y: c.y,
          stoppedByArmor: Boolean(hit.stoppedByArmor),
          flareT: 1,
        };
      });
      out.push({
        id: `fb-ci-${shotKey}`,
        kind: "cryo_in",
        x: columnCenterX(last.targetX),
        y: lastCenterY,
        endY,
        label: `❄${last.duration}`,
        hit: true,
        piercedThrough,
        stoppedByArmor,
        targets,
      });
    }

    return out;
  });

  // Ghost placement / move footprint preview with glowing magnetic snap-bridges
  const ghostFootprintData = createMemo(() => {
    const ghost = props.ghostFootprint;
    if (!ghost) return null;
    const def = props.pieceDefs[ghost.defId];
    if (!def) return null;
    const cells = getFootprint(def, ghost.x, ghost.y, ghost.rotation, Boolean(ghost.flipped));
    const slabPath = buildPolyominoSlabPath(cells, cellOrigin, CELL_SIZE, GUTTER, 7);
    const map = cellMap();
    const hiddenId = props.hiddenInstanceId;
    const ghostCellKeys = new Set(cells.map((c) => cellKey(c.x, c.y)));

    const snapBridges: SnapBridge[] = [];
    const ghostMismatches: MismatchSeam[] = [];
    const matedPorts = new Set<string>();
    const powered = poweredCells();

    for (const c of cells) {
      if (!inBounds(displayBoard(), c.x, c.y)) continue;
      for (const dir of DIRECTIONS) {
        const mode = c.ports[dir];
        if (mode === "closed") continue;
        const nx = c.x + DIR_DELTA[dir].dx;
        const ny = c.y + DIR_DELTA[dir].dy;
        if (ghostCellKeys.has(cellKey(nx, ny))) continue;
        const neighbor = map.get(cellKey(nx, ny));
        if (!neighbor || neighbor.piece.instanceId === hiddenId) continue;
        const oppMode = neighbor.ports[opposite(dir)];
        if ((mode === "output" && oppMode === "input") || (mode === "input" && oppMode === "output")) {
          const p1 = cellBorderPoint(c.x, c.y, dir);
          const p2 = cellBorderPoint(nx, ny, opposite(dir));
          const d = DIR_DELTA[dir];
          matedPorts.add(`${c.x},${c.y}-${dir}`);
          snapBridges.push({
            key: `sb-${c.x},${c.y}-${dir}`,
            x1: p1.x - d.dx * 11,
            y1: p1.y - d.dy * 11,
            x2: p2.x + d.dx * 11,
            y2: p2.y + d.dy * 11,
            midX: (p1.x + p2.x) / 2,
            midY: (p1.y + p2.y) / 2,
          });
        } else if ((mode === "output" && oppMode === "output") || (mode === "input" && oppMode === "input")) {
          const p1 = cellBorderPoint(c.x, c.y, dir);
          const p2 = cellBorderPoint(nx, ny, opposite(dir));
          matedPorts.add(`${c.x},${c.y}-${dir}`);
          ghostMismatches.push({
            kind: mode === "output" ? "out_out" : "in_in",
            key: `gm-${c.x},${c.y}-${dir}`,
            cellKeyA: cellKey(c.x, c.y),
            cellKeyB: cellKey(nx, ny),
            x: (p1.x + p2.x) / 2,
            y: (p1.y + p2.y) / 2,
            orientation: dir === "E" || dir === "W" ? "horizontal" : "vertical",
            powered: mode === "output" ? isCellOutputPowered(neighbor, opposite(dir), powered) : false,
          });
        }
      }
    }

    const anchorCenter = cellCenter(ghost.x, ghost.y);
    return {
      ghost,
      cells,
      slabPath,
      snapBridges,
      ghostMismatches,
      matedPorts,
      tooltipX: Math.max(88, Math.min(vb().width - 88, anchorCenter.x)),
      tooltipY: Math.max(24, anchorCenter.y - 54),
    };
  });

  const sinkFacingAngle = () => (props.side === "enemy" ? 180 : 0);
  const frontEdgeY = () => (props.side === "player" ? 4 : vb().height - 4);
  const boardEdgeY = () => (props.side === "player" ? 0 : vb().height);
  const shieldBarrierY = () => (props.side === "player" ? BOARD_PAD - 5 : vb().height - BOARD_PAD + 5);
  const shiftSeamFactor = (k: string) =>
    shiftTouchedCellKeys().has(k) ? clamp01((shiftProgress() - 0.82) / 0.12) : 1;
  const allowRotateBadge = () =>
    (props.showRotateAffordance ?? true) &&
    props.side === "player" &&
    !props.ghostFootprint &&
    !props.hiddenInstanceId &&
    !animNow() &&
    !props.isForecastScrub;

  // Front-edge live shield barrier state driven by true engine order:
  // - Planning & `flow` (before `shields`): `solidT = 0` (dashed preview stays visible — ZERO blink on STEP!)
  // - `shields`: seamlessly solidifies (`solidT: 0 → 1`) right as the cobalt beam lands on the barrier!
  // - Opposing `offense_*`: flashes & shimmers cleanly when blocking incoming railgun fire!
  // - `machine` / `shift`: softly fades out if unused (`blocked === 0`) or during shift!
  const liveShieldPhaseInfo = createMemo(() => {
    const anim = animNow();
    if (!anim) return { solidT: 0, lockPulseT: 0, deflectT: 0, unusedFadeT: 0 };
    const opposingSide = props.side === "player" ? "enemy" : "player";
    if (!phaseReached(anim, "shields")) {
      return { solidT: 0, lockPulseT: 0, deflectT: 0, unusedFadeT: 0 };
    }
    if (anim.phase === "shields") {
      const t = clamp01(anim.phaseProgress);
      return {
        solidT: easeOutCubic(clamp01((t - 0.22) / 0.23)),
        lockPulseT: clamp01((t - 0.22) / 0.78),
        deflectT: 0,
        unusedFadeT: 0,
      };
    }
    const oppOffT = offensePhaseProgress(anim, opposingSide);
    if (oppOffT >= 0) {
      return {
        solidT: 1,
        lockPulseT: 0,
        deflectT: oppOffT,
        unusedFadeT: 0,
      };
    }
    if (anim.phase === "machine") {
      return {
        solidT: 1,
        lockPulseT: 0,
        deflectT: 0,
        unusedFadeT: clamp01(anim.phaseProgress),
      };
    }
    if (phasePassed(anim, "machine")) {
      return { solidT: 1, lockPulseT: 0, deflectT: 0, unusedFadeT: 1 };
    }
    return { solidT: 1, lockPulseT: 0, deflectT: 0, unusedFadeT: 0 };
  });

  // ---------------------------------------------------------------------------
  // Persistent Floating Callout Badges & Clash Impact Bursts (Decoupled from Short Tick Beats!)
  // NEVER read `callouts()` or `clashBursts()` inside any memo (zero EFFECT_RELAY_TEAR!).
  // ---------------------------------------------------------------------------
  const [callouts, setCallouts] = createSignal<FloatingCallout[]>([]);
  const [clashBursts, setClashBursts] = createSignal<ClashBurstItem[]>([]);
  let calloutSeq = 0;
  let clashBurstSeq = 0;
  let lastCalloutSpawnKey = "";
  const calloutTimers = new Set<ReturnType<typeof setTimeout>>();

  const clearAllCallouts = () => {
    for (const timer of calloutTimers) clearTimeout(timer);
    calloutTimers.clear();
    lastCalloutSpawnKey = "";
    setCallouts([]);
    setClashBursts([]);
  };

  const spawnCallouts = (batch: Array<Omit<FloatingCallout, "id">>) => {
    if (batch.length === 0) return;
    const spawned: FloatingCallout[] = batch.map((item) => ({
      ...item,
      id: `fc-${props.side}-${++calloutSeq}`,
    }));
    const idSet = new Set(spawned.map((c) => c.id));
    const maxDelay = spawned.reduce((m, c) => Math.max(m, c.delayMs ?? 0), 0);
    const hasClash = spawned.some((c) => c.variant === "clash");
    setCallouts((prev) => [...prev, ...spawned]);
    const timer = setTimeout(() => {
      calloutTimers.delete(timer);
      setCallouts((prev) => prev.filter((c) => !idSet.has(c.id)));
    }, (hasClash ? 1420 : 1320) + maxDelay);
    calloutTimers.add(timer);
  };

  const spawnClashBursts = (batch: Array<Omit<ClashBurstItem, "id">>) => {
    if (batch.length === 0) return;
    const spawned: ClashBurstItem[] = batch.map((item) => ({
      ...item,
      id: `cb-${props.side}-${++clashBurstSeq}`,
    }));
    const idSet = new Set(spawned.map((b) => b.id));
    const maxDelay = spawned.reduce((m, b) => Math.max(m, b.delayMs), 0);
    setClashBursts((prev) => [...prev, ...spawned]);
    const timer = setTimeout(() => {
      calloutTimers.delete(timer);
      setClashBursts((prev) => prev.filter((b) => !idSet.has(b.id)));
    }, 720 + maxDelay);
    calloutTimers.add(timer);
  };

  onSettled(() => () => {
    for (const timer of calloutTimers) clearTimeout(timer);
    calloutTimers.clear();
  });

  // Clear callouts & clash bursts whenever switching encounter or resetting cleanly to Turn 1 idle
  createEffect(
    () => `${props.encounterId ?? ""}:${props.turn === 1 && !animNow() ? "1" : "0"}`,
    (curr, prev) => {
      if (prev === undefined) return;
      const [encNow, resetNow] = curr.split(":");
      const [encPrev, resetPrev] = prev.split(":");
      if (encNow !== encPrev || (resetNow === "1" && resetPrev !== "1")) {
        clearAllCallouts();
      }
    },
  );

  // Spawn readable 1.25s floating callouts & clash impact bursts ONCE per `(tickId, phase)` transition
  createEffect(
    () => {
      const anim = animNow();
      return anim ? `${anim.tickId}:${anim.phase}` : "";
    },
    (spawnKey) => {
      if (!spawnKey || spawnKey === lastCalloutSpawnKey) return;
      const snap = untrack(() => ({
        anim: props.animation,
        side: props.side,
        pieceDefs: props.pieceDefs,
        width: vb().width,
        barrierY: shieldBarrierY(),
      }));
      const anim = snap.anim;
      if (!anim) return;
      lastCalloutSpawnKey = spawnKey;

      const side = snap.side;
      const opposingSide = side === "player" ? "enemy" : "player";
      const phase = anim.phase;
      const w = snap.width;
      const clampX = (x: number, halfW = 30) => Math.max(halfW, Math.min(w - halfW, x));
      const batch: Array<Omit<FloatingCallout, "id">> = [];
      const burstBatch: Array<Omit<ClashBurstItem, "id">> = [];

      const portalWarpDestKeys = new Set<string>();
      const flowMoveDestKeys = new Set<string>();
      for (const ev of anim.events) {
        if ((ev.type === "portal_warp" || ev.type === "wrapper_echo") && ev.side === side) {
          portalWarpDestKeys.add(cellKey(ev.toX, ev.toY));
        } else if (ev.type === "orb_move" && ev.side === side) {
          flowMoveDestKeys.add(cellKey(ev.toX, ev.toY));
        }
      }

      const pushClashFx = (x: number, y: number, cancelledValues: readonly number[], delayMs: number, stackIndex: number) => {
        const c = cellCenter(x, y);
        if (stackIndex === 0) {
          burstBatch.push({ x: c.x, y: c.y, delayMs });
        }
        const text = formatClashCallout(cancelledValues);
        const halfW = Math.max(36, Math.round((text.length * 7.8 + 20) / 2)) + 4;
        batch.push({
          x: clampX(c.x, halfW),
          y: Math.max(24, c.y - 28 - stackIndex * 24),
          text,
          bg: PALETTE.ink,
          border: PALETTE.dmg,
          color: PALETTE.slab,
          variant: "clash",
          delayMs,
        });
      };

      if (phase === "flow") {
        const clashCountByCell = new Map<string, number>();
        for (const ev of anim.events) {
          if (ev.type === "skim" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            const d = DIR_DELTA[ev.skimDir];
            batch.push({
              x: clampX(c.x + d.dx * 24),
              y: c.y + d.dy * 20 - 14,
              text: `${ev.skimValue}`,
              bg: PALETTE.skimmer,
              border: "#FDE68A",
              color: "#FEF3C7",
            });
          } else if (ev.type === "orb_clash" && ev.side === side) {
            const k = cellKey(ev.x, ev.y);
            if (flowMoveDestKeys.has(k) || !portalWarpDestKeys.has(k)) {
              const stackIdx = clashCountByCell.get(k) ?? 0;
              clashCountByCell.set(k, stackIdx + 1);
              pushClashFx(ev.x, ev.y, ev.cancelledValues, 65, stackIdx);
            }
          }
        }
      } else if (phase === "shields") {
        for (const ev of anim.events) {
          if (ev.type === "shield" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            batch.push({
              x: clampX(c.x),
              y: c.y - 24,
              text: `+${ev.value}`,
              bg: PALETTE.shield,
              border: PALETTE.slab,
              color: PALETTE.slab,
            });
          }
        }
      } else if (isOffensePhaseFor(anim, opposingSide)) {
        const bY = snap.barrierY + (side === "player" ? 12 : -12);
        const colHits = new Map<number, number>();
        for (const ev of anim.events) {
          if (ev.type === "damage" && ev.targetSide === side) {
            const count = colHits.get(ev.x) ?? 0;
            colHits.set(ev.x, count + 1);
            const staggerY = count * (side === "player" ? 22 : -22);
            const cx = clampX(columnCenterX(ev.x));
            if (ev.blocked > 0 && ev.hpLoss === 0) {
              batch.push({
                x: cx,
                y: bY + staggerY,
                text: `⛨−${ev.blocked}`,
                bg: PALETTE.shield,
                border: PALETTE.slab,
                color: PALETTE.slab,
              });
            } else if (ev.blocked === 0 && ev.hpLoss > 0) {
              batch.push({
                x: cx,
                y: bY + staggerY,
                text: `−${ev.hpLoss}`,
                bg: PALETTE.dmg,
                border: PALETTE.slab,
                color: PALETTE.slab,
              });
            } else if (ev.blocked > 0 && ev.hpLoss > 0) {
              batch.push({
                x: clampX(cx - 26),
                y: bY + staggerY,
                text: `⛨−${ev.blocked}`,
                bg: PALETTE.shield,
                border: PALETTE.slab,
                color: PALETTE.slab,
              });
              batch.push({
                x: clampX(cx + 26),
                y: bY + staggerY,
                text: `−${ev.hpLoss}`,
                bg: PALETTE.dmg,
                border: PALETTE.slab,
                color: PALETTE.slab,
              });
            }
          } else if (ev.type === "slow_hit" && ev.targetSide === side) {
            const c = cellCenter(ev.targetX, ev.targetY);
            batch.push({
              x: clampX(c.x),
              y: c.y - 24,
              text: ev.stoppedByArmor ? `🛡❄${ev.duration}` : `❄${ev.duration}`,
              bg: ev.stoppedByArmor ? "#334155" : PALETTE.slow,
              border: ev.stoppedByArmor ? PALETTE.ice : PALETTE.slab,
              color: PALETTE.slab,
            });
          }
        }
      }

      if (phase === manaGainPhase(anim)) {
        for (const ev of anim.events) {
          if (ev.type === "mana_gain" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            batch.push({
              x: clampX(c.x),
              y: c.y - 24,
              text: `+${ev.amount}▮`,
              bg: PALETTE.mana,
              border: PALETTE.slab,
              color: "#FDE68A",
            });
          }
        }
      }

      if (phase === "machine") {
        const nextMap = getBoardCellMap(anim.nextState[side].board, snap.pieceDefs);
        const prevMap = getBoardCellMap(anim.prevState[side].board, snap.pieceDefs);
        for (const ev of anim.events) {
          if (ev.type === "transform" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            const ref = nextMap.get(cellKey(ev.x, ev.y)) ?? prevMap.get(cellKey(ev.x, ev.y));
            if (ev.momentumStreak != null) {
              const s = ev.momentumStreak;
              batch.push({
                x: clampX(c.x),
                y: c.y - 24,
                text: `+${s}`,
                bg: s >= 3 ? "#C2410C" : s === 2 ? "#EA580C" : PALETTE.momentum,
                border: s >= 2 ? "#FDE68A" : PALETTE.slab,
                color: s >= 3 ? "#FEF3C7" : PALETTE.slab,
                scale: s >= 3 ? 1.12 : s === 2 ? 1.06 : 1,
              });
            } else if (ref?.cellDef.kind === "adder") {
              batch.push({
                x: clampX(c.x),
                y: c.y - 24,
                text: `+${getAdderConfig(ref.cellDef).delta}`,
                bg: PALETTE.adder,
                border: PALETTE.slab,
                color: PALETTE.slab,
              });
            } else {
              const factor = ref ? getMultiplierConfig(ref.cellDef).factor : 2;
              batch.push({
                x: clampX(c.x),
                y: c.y - 24,
                text: `×${factor}`,
                bg: PALETTE.mult,
                border: PALETTE.slab,
                color: PALETTE.slab,
              });
            }
          } else if (ev.type === "wrapper_echo" && ev.side === side) {
            const mx = (cellCenter(ev.fromX, ev.fromY).x + cellCenter(ev.toX, ev.toY).x) / 2;
            const my = (cellCenter(ev.fromX, ev.fromY).y + cellCenter(ev.toX, ev.toY).y) / 2;
            batch.push({
              x: clampX(mx),
              y: Math.max(22, my - 30),
              text: `⟲ ${ev.value}`,
              bg: PALETTE.wrapper,
              border: "#BAE6FD",
              color: PALETTE.slab,
            });
          } else if (ev.type === "harmonic_resonate" && ev.side === side) {
            const first = ev.cells[0];
            const last = ev.cells[ev.cells.length - 1];
            const mx = (cellCenter(first.x, first.y).x + cellCenter(last.x, last.y).x) / 2;
            const my = (cellCenter(first.x, first.y).y + cellCenter(last.x, last.y).y) / 2;
            batch.push({
              x: clampX(mx),
              y: Math.max(22, my - 30),
              text: `≈ 2× → ${first.toValue}`,
              bg: PALETTE.harmonic,
              border: "#FBCFE8",
              color: PALETTE.slab,
              scale: 1.08,
            });
          } else if (ev.type === "shuttle_slide" && ev.side === side) {
            const c = cellCenter(ev.fromX, ev.fromY);
            batch.push({
              x: clampX(c.x),
              y: Math.max(22, c.y - 26),
              text: `×2 → ${ev.toValue}`,
              bg: PALETTE.mult,
              border: PALETTE.slab,
              color: PALETTE.slab,
            });
          } else if (ev.type === "combine" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            const fromEcho = anim.events.some(
              (we) => we.type === "wrapper_echo" && we.side === side && we.toX === ev.x && we.toY === ev.y,
            );
            batch.push({
              x: clampX(c.x),
              y: c.y - 24,
              text: fromEcho ? `${ev.inputValues.join("+")}→${ev.outputValue}` : `+${ev.outputValue}`,
              bg: fromEcho ? PALETTE.wrapper : PALETTE.combiner,
              border: fromEcho ? "#BAE6FD" : PALETTE.slab,
              color: PALETTE.slab,
              ...(fromEcho ? { delayMs: 135 } : {}),
            });
          } else if (ev.type === "produce" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            if (ev.source === "retaliation") {
              batch.push({
                x: clampX(c.x),
                y: c.y - 24,
                text: `+${ev.value}`,
                bg: PALETTE.dmg,
                border: "#FDE68A",
                color: "#FEF3C7",
              });
            } else if (ev.source === "overflow") {
              batch.push({
                x: clampX(c.x),
                y: c.y - 24,
                text: `+${ev.value}`,
                bg: PALETTE.shield,
                border: "#FDE68A",
                color: "#FEF3C7",
              });
            } else if (ev.source === "resonator") {
              batch.push({
                x: clampX(c.x),
                y: c.y - 24,
                text: `+${ev.value}`,
                bg: PALETTE.resonator,
                border: "#FDE68A",
                color: "#FEF3C7",
              });
            }
          } else if (ev.type === "accumulate_release" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            batch.push({
              x: clampX(c.x),
              y: c.y - 24,
              text: `+${ev.value}`,
              bg: PALETTE.acc,
              border: "#FDE68A",
              color: "#FEF3C7",
            });
          } else if (ev.type === "orb_clash" && ev.side === side) {
            const k = cellKey(ev.x, ev.y);
            if (portalWarpDestKeys.has(k) && !flowMoveDestKeys.has(k)) {
              pushClashFx(ev.x, ev.y, ev.cancelledValues, 95, 0);
            }
          }
        }
      }

      spawnClashBursts(burstBatch);
      spawnCallouts(batch);
    },
  );

  const matFill = () => (props.side === "player" ? PALETTE.mat : PALETTE.matRival);

  return (
    <svg
      class="pcb-board-svg"
      viewBox={vb().viewBox}
      onPointerLeave={() => props.onBoardLeave?.()}
      role="grid"
      aria-label={props.side === "player" ? "Player circuit board" : "Opponent circuit board"}
    >
      <defs>
        {/* 45° Ice-Blue Frozen Inner Rim Hatch */}
        <pattern
          id={`${idPrefix()}-ice-hatch`}
          width={8}
          height={8}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width={8} height={8} fill="#E4F2FA" />
          <line x1={0} y1={0} x2={0} y2={8} stroke={PALETTE.ice} stroke-width={2.6} />
        </pattern>

        {/* 45° Machined Anodized Structural Pylon Cross-Hatch */}
        <pattern
          id={`${idPrefix()}-pylon-hatch`}
          width={9}
          height={9}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width={9} height={9} fill="#CBC3B2" />
          <line x1={0} y1={0} x2={0} y2={9} stroke="#BDB4A1" stroke-width={2.6} />
          <line x1={0} y1={0} x2={9} y2={0} stroke="#BDB4A1" stroke-width={1.2} stroke-opacity={0.65} />
        </pattern>
      </defs>

      {/* =====================================================================
          LAYER 1: Flat Cutting-Mat Bed & Subtle '+' Intersection Crosshairs
         ===================================================================== */}
      <g>
        <rect x={0} y={0} width={vb().width} height={vb().height} rx={6} fill={matFill()} />

        {/* Quiet front-edge orientation hairline facing the rival (yields to active cobalt shield barrier) */}
        <Show when={!props.shieldBanner}>
          <line
            x1={BOARD_PAD}
            y1={frontEdgeY()}
            x2={vb().width - BOARD_PAD}
            y2={frontEdgeY()}
            stroke={props.side === "player" ? PALETTE.ink : PALETTE.dmg}
            stroke-width={2}
            stroke-opacity={props.side === "player" ? 0.22 : 0.35}
            stroke-linecap="round"
          />
        </Show>

        {/* Whisper-quiet hovered column guide */}
        <Show when={!props.isForecastScrub ? props.hoveredCell : null}>
          {(hc) => (
            <rect
              x={BOARD_PAD + hc().x * CELL_STRIDE - 2}
              y={BOARD_PAD - 2}
              width={CELL_SIZE + 4}
              height={rows() * CELL_SIZE + Math.max(0, rows() - 1) * GUTTER + 4}
              rx={4}
              fill="rgba(29, 28, 26, 0.035)"
              pointer-events="none"
            />
          )}
        </Show>

        {/* Subtle 8px '+' cutting-mat intersection crosshairs */}
        <g stroke={PALETTE.matMark} stroke-width={1.2} stroke-linecap="round" pointer-events="none">
          <For each={crosshairs()} keyed={(pt) => pt.key}>
            {(pt) => (
              <g>
                <line x1={pt().x - 4} y1={pt().y} x2={pt().x + 4} y2={pt().y} />
                <line x1={pt().x} y1={pt().y - 4} x2={pt().x} y2={pt().y + 4} />
              </g>
            )}
          </For>
        </g>

        {/* Machined Anodized Structural Pylons (blocked impassable cells) */}
        <For each={blockedList()} keyed={(bc) => cellKey(bc.x, bc.y)}>
          {(bc) => {
            const o = () => cellOrigin(bc().x, bc().y);
            const c = () => cellCenter(bc().x, bc().y);
            return (
              <g pointer-events="none">
                <rect
                  x={o().x + 2}
                  y={o().y + 3.5}
                  width={CELL_SIZE - 4}
                  height={CELL_SIZE - 4}
                  rx={6}
                  fill="#ADA491"
                />
                <rect
                  x={o().x + 3}
                  y={o().y + 3}
                  width={CELL_SIZE - 6}
                  height={CELL_SIZE - 6}
                  rx={5.5}
                  fill={`url(#${idPrefix()}-pylon-hatch)`}
                  stroke="#8A8272"
                  stroke-width={1.8}
                />
                <rect
                  x={o().x + 11}
                  y={o().y + 11}
                  width={CELL_SIZE - 22}
                  height={CELL_SIZE - 22}
                  rx={3}
                  fill="none"
                  stroke="#9C9482"
                  stroke-width={1.2}
                />
                <line
                  x1={c().x - 13}
                  y1={c().y - 13}
                  x2={c().x + 13}
                  y2={c().y + 13}
                  stroke="#8A8272"
                  stroke-width={2.2}
                  stroke-linecap="round"
                  stroke-opacity={0.62}
                />
                <line
                  x1={c().x + 13}
                  y1={c().y - 13}
                  x2={c().x - 13}
                  y2={c().y + 13}
                  stroke="#8A8272"
                  stroke-width={2.2}
                  stroke-linecap="round"
                  stroke-opacity={0.62}
                />
                <For each={PYLON_SCREWS} keyed={(s) => s.key}>
                  {(s) => (
                    <rect
                      x={o().x + s().dx - 2}
                      y={o().y + s().dy - 2}
                      width={4}
                      height={4}
                      rx={1}
                      fill="#5C584F"
                    />
                  )}
                </For>
              </g>
            );
          }}
        </For>
      </g>

      {/* =====================================================================
          LAYER 2: Dashed Footprint of Currently Dragged Board Piece
         ===================================================================== */}
      <Show when={hiddenPieceGroup()}>
        {(hg) => (
          <path
            d={hg().slabPath}
            fill="rgba(251, 250, 246, 0.32)"
            stroke={PALETTE.ink3}
            stroke-width={1.6}
            stroke-dasharray="6 5"
            pointer-events="none"
          />
        )}
      </Show>

      {/* =====================================================================
          LAYER 3: Merged Polyomino Ceramic Slabs + Enlarged Machine Chambers
          (Unified animated assemblies for `shift` rotate / lift-out / seat-down!)
         ===================================================================== */}
      <g>
        <For each={renderedPieces()} keyed={(entry) => entry.key}>
          {(entry) => {
            const shiftRole = () => entry().shiftRole;
            const isShiftAnimated = () => shiftRole() !== "static";
            const isShiftFlip = () => {
              const ch = entry().change;
              return shiftRole() === "rotate" && ch?.kind === "rotate" && Boolean(ch.fromFlipped) !== Boolean(ch.toFlipped);
            };
            const shiftRotEased = () => shiftRotationEase(clamp01((shiftProgress() - 0.32) / 0.54));
            const flipSwapped = () => shiftRotEased() >= 0.5;
            const grp = () => (isShiftFlip() && !flipSwapped() && entry().preFlipGrp ? entry().preFlipGrp! : entry().grp);
            const piecePoweredSet = () =>
              shiftRole() === "remove" ? preShiftEnemyPowered() : poweredCells();
            const isHovered = () => !isShiftAnimated() && props.hoveredInstanceId === grp().instanceId;
            const isJustPlaced = () => !isShiftAnimated() && props.justPlacedId === grp().instanceId;
            const flipClass = () => {
              if (isShiftAnimated()) return undefined;
              if (props.justFlippedId !== grp().instanceId) return undefined;
              const parity = (props.justFlippedSeq ?? 0) % 2 === 0 ? "a" : "b";
              return `pcb-piece-just-flipped pcb-piece-just-flipped-${parity}`;
            };
            const twistClass = () => {
              if (isShiftAnimated()) return undefined;
              const hint = props.rotatingHint;
              if (!hint || hint.instanceId !== grp().instanceId) return undefined;
              const parity = hint.seq % 2 === 0 ? "a" : "b";
              return hint.deltaSteps === 1 ? `pcb-twist-cw-${parity}` : `pcb-twist-ccw-${parity}`;
            };
            const animOrigin = () => {
              if (twistClass()) {
                return `${grp().anchorCenter.x.toFixed(1)}px ${grp().anchorCenter.y.toFixed(1)}px`;
              }
              return `${grp().centroid.x.toFixed(1)}px ${grp().centroid.y.toFixed(1)}px`;
            };

            const shiftFlipResidualDelta = () => {
              const ch = entry().change;
              if (!isShiftFlip() || !ch || ch.kind !== "rotate") return 0;
              const pureMirror = flipPose(ch.fromRotation, Boolean(ch.fromFlipped));
              return shortestRotationDeltaDeg(pureMirror.rotation, ch.toRotation);
            };

            const shiftAngleDeg = () => {
              const ch = entry().change;
              if (shiftRole() !== "rotate" || !ch || ch.kind !== "rotate") return 0;
              const t = shiftRotEased();
              if (isShiftFlip()) {
                const residual = shiftFlipResidualDelta();
                if (residual === 0) return 0;
                return flipSwapped() ? residual * (t - 1) : residual * t;
              }
              const deltaDeg = shortestRotationDeltaDeg(ch.fromRotation, ch.toRotation);
              return lerp(-deltaDeg, 0, t);
            };

            const counterRotDeg = () => -shiftAngleDeg();
            const counterRotTransform = (cx = 0, cy = 0) => {
              const d = counterRotDeg();
              return Math.abs(d) > 0.05 ? `rotate(${d.toFixed(2)}, ${cx}, ${cy})` : undefined;
            };

            const shiftTransform = () => {
              const role = shiftRole();
              if (role === "static") return undefined;
              const sp = shiftProgress();
              if (role === "rotate") {
                const ax = entry().grp.anchorCenter.x;
                const ay = entry().grp.anchorCenter.y;
                if (isShiftFlip()) {
                  const eased = shiftRotEased();
                  const scaleX = Math.max(0.06, Math.abs(Math.cos(Math.PI * eased)));
                  const residual = shiftFlipResidualDelta();
                  if (residual === 0) {
                    return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) scale(${scaleX.toFixed(4)}, 1) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
                  }
                  const rot = residual * eased;
                  if (!flipSwapped()) {
                    return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${rot.toFixed(2)}) scale(${scaleX.toFixed(4)}, 1) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
                  }
                  return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${rot.toFixed(2)}) scale(${scaleX.toFixed(4)}, 1) rotate(${(-residual).toFixed(2)}) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
                }
                const angle = shiftAngleDeg();
                return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${angle.toFixed(2)}) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
              }
              if (role === "remove") {
                const cx = grp().centroid.x;
                const cy = grp().centroid.y;
                const t = easeInOutQuad(clamp01((sp - 0.3) / 0.26));
                const dy = lerp(0, -10, t);
                const s = lerp(1, 0.82, t);
                return `translate(${cx.toFixed(1)}, ${(cy + dy).toFixed(2)}) scale(${s.toFixed(4)}) translate(${(-cx).toFixed(1)}, ${(-cy).toFixed(1)})`;
              }
              if (role === "place") {
                const cx = grp().centroid.x;
                const cy = grp().centroid.y;
                const t = easeOutCubic(clamp01((sp - 0.48) / 0.36));
                const dy = lerp(-14, 0, t);
                const s = lerp(1.08, 1.0, t);
                return `translate(${cx.toFixed(1)}, ${(cy + dy).toFixed(2)}) scale(${s.toFixed(4)}) translate(${(-cx).toFixed(1)}, ${(-cy).toFixed(1)})`;
              }
              return undefined;
            };

            const shadowOffsetY = () => {
              const role = shiftRole();
              const sp = shiftProgress();
              if (role === "remove") return lerp(3, 7, easeInOutQuad(clamp01((sp - 0.3) / 0.26)));
              if (role === "place") return lerp(7, 3, easeOutCubic(clamp01((sp - 0.48) / 0.36)));
              return 3;
            };

            const groupOpacity = () => {
              const role = shiftRole();
              const sp = shiftProgress();
              if (role === "remove") {
                if (sp >= 0.56) return 0;
                return lerp(1, 0, clamp01((sp - 0.3) / 0.26));
              }
              if (role === "place") {
                if (sp < 0.48) return 0;
                return clamp01((sp - 0.48) / 0.12);
              }
              if (role === "rotate") return 1;
              return grp().opacity * shiftSpotlightDim();
            };

            const shiftExtras = () => {
              const role = shiftRole();
              if (role === "static") return null;
              const sp = shiftProgress();
              const dockFade =
                role === "remove"
                  ? 1
                  : role === "rotate"
                    ? 1 - clamp01((sp - 0.84) / 0.1)
                    : 1 - clamp01((sp - 0.84) / 0.1);
              return buildShiftPieceExtras(grp().cells, role, piecePoweredSet(), dockFade);
            };

            const resonatorCoils = () => {
              const out: Array<{
                key: string;
                fromX: number;
                fromY: number;
                dist: number;
                angleDeg: number;
                energized: boolean;
                flashing: boolean;
              }> = [];
              const inMachine = animNow()?.phase === "machine";
              for (const ref of grp().cells) {
                if (ref.cellDef.kind !== "resonator") continue;
                const rk = cellKey(ref.x, ref.y);
                const rc = cellCenter(ref.x, ref.y);
                const isCoreFlashing = resonatorFlashKeys().has(rk);
                for (const wi of getResonatorWings(ref.def, ref.cellIndex)) {
                  const wing = grp().cells.find((w) => w.cellIndex === wi);
                  if (!wing) continue;
                  const wc = cellCenter(wing.x, wing.y);
                  const wingOrb = inMachine
                    ? Boolean(wing.state.orb != null && wing.state.orb.value > 0)
                    : orbOccupiedCells().has(cellKey(wing.x, wing.y));
                  out.push({
                    key: `rc-${rk}-${wi}`,
                    fromX: wc.x,
                    fromY: wc.y,
                    dist: Math.hypot(rc.x - wc.x, rc.y - wc.y),
                    angleDeg: (Math.atan2(rc.y - wc.y, rc.x - wc.x) * 180) / Math.PI,
                    energized: wingOrb,
                    flashing: isCoreFlashing && wingOrb,
                  });
                }
              }
              return out;
            };

            const syncBridges = () => {
              const syncCells = grp().cells.filter((c) => c.cellDef.kind === "sync_gate");
              if (syncCells.length < 2) return [];
              const releasing = componentActionAnim().syncReleaseIds.has(grp().instanceId);
              const snapT = releasing ? componentActionAnim().syncSnapT : 0;
              const out: Array<{
                key: string;
                midX: number;
                midY: number;
                dist: number;
                angleDeg: number;
                loadedA: boolean;
                loadedB: boolean;
                bothReady: boolean;
                releasing: boolean;
                snapT: number;
              }> = [];
              for (let i = 0; i < syncCells.length - 1; i++) {
                const a = syncCells[i];
                const b = syncCells[i + 1];
                const ca = cellCenter(a.x, a.y);
                const cb = cellCenter(b.x, b.y);
                const loadedA = Boolean(a.state.orb);
                const loadedB = Boolean(b.state.orb);
                const bothReady = loadedA && loadedB && a.state.frozenTurns === 0 && b.state.frozenTurns === 0;
                out.push({
                  key: `sb-${grp().instanceId}-${i}`,
                  midX: (ca.x + cb.x) / 2,
                  midY: (ca.y + cb.y) / 2,
                  dist: Math.hypot(cb.x - ca.x, cb.y - ca.y),
                  angleDeg: (Math.atan2(cb.y - ca.y, cb.x - ca.x) * 180) / Math.PI,
                  loadedA,
                  loadedB,
                  bothReady,
                  releasing,
                  snapT,
                });
              }
              return out;
            };

            const wrapperBridges = () => {
              const wIn = grp().cells.find((c) => c.cellDef.kind === "wrapper_in");
              const wOut = grp().cells.find((c) => c.cellDef.kind === "wrapper_out");
              if (!wIn || !wOut) return [];
              const ca = cellCenter(wIn.x, wIn.y);
              const cb = cellCenter(wOut.x, wOut.y);
              const echoKey = `${wOut.x},${wOut.y}->${wIn.x},${wIn.y}`;
              const echoT = wrapperEchoPairs().get(echoKey) ?? null;
              const midCellX = Math.round((wIn.x + wOut.x) / 2);
              const midCellY = Math.round((wIn.y + wOut.y) / 2);
              const socketOccupied = cellMap().has(cellKey(midCellX, midCellY));
              return [
                {
                  key: `wb-${grp().instanceId}`,
                  midX: (ca.x + cb.x) / 2,
                  midY: (ca.y + cb.y) / 2,
                  dist: Math.hypot(cb.x - ca.x, cb.y - ca.y),
                  angleDeg: (Math.atan2(cb.y - ca.y, cb.x - ca.x) * 180) / Math.PI,
                  echoT,
                  socketOccupied,
                },
              ];
            };

            const harmonicBridges = () => {
              const hCells = grp().cells.filter((c) => c.cellDef.kind === "harmonic");
              if (hCells.length < 2) return [];
              const resonating = harmonicResonatingIds().has(grp().instanceId);
              const anim = animNow();
              const resT = resonating && anim && anim.phase === "machine" ? clamp01(anim.phaseProgress) : 0;
              const out: Array<{
                key: string;
                midX: number;
                midY: number;
                dist: number;
                angleDeg: number;
                resonating: boolean;
                resT: number;
                syncedIdle: boolean;
              }> = [];
              for (let i = 0; i < hCells.length - 1; i++) {
                const a = hCells[i];
                const b = hCells[i + 1];
                const ca = cellCenter(a.x, a.y);
                const cb = cellCenter(b.x, b.y);
                const syncedIdle =
                  a.state.orb !== null && b.state.orb !== null && a.state.orb.value === b.state.orb.value;
                out.push({
                  key: `hb-${grp().instanceId}-${i}`,
                  midX: (ca.x + cb.x) / 2,
                  midY: (ca.y + cb.y) / 2,
                  dist: Math.hypot(cb.x - ca.x, cb.y - ca.y),
                  angleDeg: (Math.atan2(cb.y - ca.y, cb.x - ca.x) * 180) / Math.PI,
                  resonating,
                  resT,
                  syncedIdle,
                });
              }
              return out;
            };

            const shuttleBridges = () => {
              const sCells = grp().cells.filter((c) => c.cellDef.kind === "shuttle_doubler");
              if (sCells.length < 2) return [];
              const c0 = cellCenter(sCells[0].x, sCells[0].y);
              const c1 = cellCenter(sCells[1].x, sCells[1].y);
              const slide = shuttleSlideByPiece().get(grp().instanceId);
              const activeLane: 0 | 1 = grp().piece.cellStates[0]?.altIndex ?? 0;
              // Slide smoothly from fromLane → toLane during machine beat (starts at 0.25 after orb doubles!)
              let pos = activeLane === 0 ? 0 : 1;
              let sliding = false;
              let slideProgress = 0;
              if (slide) {
                const raw = clamp01((slide.t - 0.18) / 0.72);
                const eased = easeOutBack(raw, 1.35);
                pos = lerp(slide.fromLane, slide.toLane, eased);
                sliding = slide.t > 0 && slide.t < 1;
                slideProgress = raw;
              }
              return [
                {
                  key: `sh-${grp().instanceId}`,
                  x0: c0.x,
                  y0: c0.y,
                  x1: c1.x,
                  y1: c1.y,
                  midX: (c0.x + c1.x) / 2,
                  midY: (c0.y + c1.y) / 2,
                  dist: Math.hypot(c1.x - c0.x, c1.y - c0.y),
                  angleDeg: (Math.atan2(c1.y - c0.y, c1.x - c0.x) * 180) / Math.PI,
                  headX: lerp(c0.x, c1.x, pos),
                  headY: lerp(c0.y, c1.y, pos),
                  sliding,
                  slideProgress,
                },
              ];
            };

            const lockedBolts = () => {
              if (props.side !== "player" || !grp().piece.locked) return [];
              const owned = new Set(grp().cells.map((c) => cellKey(c.x, c.y)));
              const out: Array<{ key: string; x: number; y: number }> = [];
              for (const ref of grp().cells) {
                const o = cellOrigin(ref.x, ref.y);
                const corners: Array<{ k: string; dx: number; dy: number; x: number; y: number }> = [
                  { k: "tl", dx: -1, dy: -1, x: o.x + 5.5, y: o.y + 5.5 },
                  { k: "tr", dx: 1, dy: -1, x: o.x + CELL_SIZE - 5.5, y: o.y + 5.5 },
                  { k: "bl", dx: -1, dy: 1, x: o.x + 5.5, y: o.y + CELL_SIZE - 5.5 },
                  { k: "br", dx: 1, dy: 1, x: o.x + CELL_SIZE - 5.5, y: o.y + CELL_SIZE - 5.5 },
                ];
                for (const cn of corners) {
                  if (!owned.has(cellKey(ref.x + cn.dx, ref.y)) && !owned.has(cellKey(ref.x, ref.y + cn.dy))) {
                    out.push({ key: `bolt-${ref.x},${ref.y}-${cn.k}`, x: cn.x, y: cn.y });
                  }
                }
              }
              return out;
            };

            return (
              <Show when={groupOpacity() > 0.005}>
              <g
                class={[
                  "pcb-piece-group",
                  twistClass(),
                  flipClass(),
                  {
                    "pcb-snap-pop": isJustPlaced() && !twistClass() && !flipClass(),
                  },
                ]}
                transform={shiftTransform()}
                opacity={groupOpacity()}
                style={
                  isShiftAnimated()
                    ? { transition: "none" }
                    : {
                        "transform-origin": animOrigin(),
                        "transform-box": "view-box",
                      }
                }
              >
                {/* Hard crisp bottom drop shadow (elevates gently during lift-out / seat-down) */}
                <path
                  d={grp().slabPath}
                  fill={PALETTE.slabEdge}
                  transform={`translate(0, ${shadowOffsetY().toFixed(2)})`}
                />

                {/* Merged flat bone-white ceramic slab body */}
                <path
                  d={grp().slabPath}
                  fill={PALETTE.slab}
                  stroke={PALETTE.ink}
                  stroke-width={isShiftAnimated() ? 1.9 : grp().highlighted || (isHovered() && !grp().piece.locked) ? 2.2 : 1.5}
                  stroke-linejoin="round"
                />

                {/* Per-cell full-bleed surfaces: spacer recess & full-bleed 92×92 tinted machine containers (ZERO floating inner box!) */}
                <For each={grp().cells} keyed={(ref) => `surf-${cellKey(ref.x, ref.y)}`}>
                  {(ref) => {
                    const k = () => cellKey(ref().x, ref().y);
                    const o = () => cellOrigin(ref().x, ref().y);
                    const c = () => cellCenter(ref().x, ref().y);
                    const kind = () => ref().cellDef.kind;
                    const frozen = () => isCellVisiblyFrozen(ref());
                    const isTransformFlash = () => transformingCellKeys().has(k());
                    const isCombineFlash = () => combiningCellKeys().has(k());
                    const isResFlash = () => resonatorFlashKeys().has(k());
                    const isStamp = () =>
                      (kind() === "producer" ||
                        kind() === "rotary_producer" ||
                        kind() === "resonator" ||
                        kind() === "reactive_producer") &&
                      componentActionAnim().producerStampKeys.has(k());
                    const isAccumCharging = () =>
                      kind() === "accumulator" && componentActionAnim().accumChargeKeys.has(k());
                    const isSplitterFlash = () =>
                      kind() === "splitter" && componentActionAnim().splitterSqueezeKeys.has(k()) && componentActionAnim().splitterFlash > 0.08;
                    const isRetalCharging = () =>
                      kind() === "reactive_producer" &&
                      !frozen() &&
                      getReactiveProducerConfig(ref().cellDef).trigger === "damage_taken" &&
                      retaliationChargeState().active;
                    const isSyncWaiting = () => {
                      if (kind() !== "sync_gate" || !ref().state.orb || frozen()) return false;
                      const gates = ref().def.cells.flatMap((cd, i) => (cd.kind === "sync_gate" ? [i] : []));
                      return !gates.every((i) => {
                        const st = ref().piece.cellStates[i];
                        return st && st.orb !== null && st.frozenTurns === 0;
                      });
                    };
                    const isSyncArmed = () => {
                      if (kind() !== "sync_gate" || !ref().state.orb || frozen()) return false;
                      if (componentActionAnim().syncReleaseCellKeys.has(k())) return false;
                      const gates = ref().def.cells.flatMap((cd, i) => (cd.kind === "sync_gate" ? [i] : []));
                      return gates.every((i) => {
                        const st = ref().piece.cellStates[i];
                        return st && st.orb !== null && st.frozenTurns === 0;
                      });
                    };
                    const isSyncReleasing = () =>
                      kind() === "sync_gate" && componentActionAnim().syncReleaseCellKeys.has(k());
                    const isSkimSlicing = () => kind() === "skimmer" && activeSkimMap().has(k());
                    const isMomentumFlash = () => kind() === "momentum" && momentumFlashKeys().has(k());

                    const containerFill = () => {
                      const kd = kind();
                      if (kd === "producer" || kd === "rotary_producer") {
                        return isStamp() ? "#FDECC8" : machineTintFill(kd);
                      }
                      if (kd === "multiplier" || kd === "shuttle_doubler") return isTransformFlash() ? "#C9EED8" : machineTintFill(kd);
                      if (kd === "adder") return isTransformFlash() ? "#C3ECE4" : machineTintFill(kd);
                      if (kd === "harmonic") return isTransformFlash() ? "#FBCFE8" : machineTintFill(kd);
                      if (kd === "combiner") return isCombineFlash() ? "#CCFBF1" : machineTintFill(kd);
                      if (kd === "wrapper_in") return isCombineFlash() ? "#BAE6FD" : machineTintFill(kd);
                      if (kd === "accumulator") return isAccumCharging() ? "#FDF2D8" : machineTintFill(kd);
                      if (kd === "splitter") return isSplitterFlash() ? "#F6ECFD" : machineTintFill(kd);
                      if (kd === "resonator") return isResFlash() ? "#FEF3C7" : machineTintFill(kd);
                      if (kd === "sync_gate") {
                        if (isSyncReleasing()) return "#FEF3C7";
                        if (isSyncArmed()) return "#E6F5EC";
                        return isSyncWaiting() ? "#FEF7E6" : machineTintFill(kd);
                      }
                      if (kd === "skimmer") return isSkimSlicing() ? "#FEF1DA" : machineTintFill(kd);
                      if (kd === "momentum") return isMomentumFlash() ? "#FEEBD2" : machineTintFill(kd);
                      if (kd === "reactive_producer") {
                        const isOverflow = getReactiveProducerConfig(ref().cellDef).trigger === "shield_wasted";
                        if (isOverflow) return isStamp() ? "#DBEAFE" : "#E8EFFC";
                        if (isRetalCharging()) return "#FCD6D2";
                        return isStamp() ? "#FEE2E2" : "#FCEAE7";
                      }
                      return machineTintFill(kd);
                    };

                    const containerAccent = () => {
                      const kd = kind();
                      if (kd === "reactive_producer") {
                        return getReactiveProducerConfig(ref().cellDef).trigger === "shield_wasted"
                          ? PALETTE.shield
                          : PALETTE.dmg;
                      }
                      if (kd === "sync_gate") {
                        if (isSyncReleasing()) return "#F59E0B";
                        if (isSyncArmed()) return PALETTE.mult;
                        if (isSyncWaiting()) return PALETTE.momentum;
                      }
                      if (kd === "resonator" && isResFlash()) return "#F59E0B";
                      if (kd === "splitter" && isSplitterFlash()) return PALETTE.slow;
                      if (kd === "accumulator" && isAccumCharging()) return PALETTE.orb;
                      return tileAccentColor(kd);
                    };

                    const isHot = () =>
                      isTransformFlash() ||
                      isCombineFlash() ||
                      isResFlash() ||
                      isStamp() ||
                      isAccumCharging() ||
                      isSplitterFlash() ||
                      isRetalCharging() ||
                      isSyncWaiting() ||
                      isSyncArmed() ||
                      isSyncReleasing() ||
                      isSkimSlicing() ||
                      isMomentumFlash();

                    const accumFillH = () => {
                      if (kind() !== "accumulator") return 0;
                      const pulseBoost = isAccumCharging() ? componentActionAnim().accumPulse * 10 : 0;
                      return Math.min(86, 14 + ref().state.storedValue * 6.2 + pulseBoost);
                    };
                    const isAccumReady = () =>
                      kind() === "accumulator" && ref().state.countdown <= 1 && ref().state.storedValue > 0 && !frozen();

                    return (
                      <g pointer-events="none">
                        <Show when={kind() === "spacer"}>
                          <rect
                            x={o().x + 4}
                            y={o().y + 4}
                            width={CELL_SIZE - 8}
                            height={CELL_SIZE - 8}
                            rx={5}
                            fill={PALETTE.slabSpacer}
                            stroke={PALETTE.slabEdge}
                            stroke-width={1.2}
                          />
                        </Show>

                        {/* Full-bleed 92×92 tinted ceramic container sitting flush inside ceramic slab border */}
                        <Show when={hasTintedSurface(kind())}>
                          <rect
                            x={c().x - MACHINE_HALF}
                            y={c().y - MACHINE_HALF}
                            width={MACHINE_HALF * 2}
                            height={MACHINE_HALF * 2}
                            rx={5}
                            fill={containerFill()}
                            stroke={containerAccent()}
                            stroke-width={isHot() ? 1.8 : 1.2}
                            stroke-opacity={isHot() ? 0.92 : 0.44}
                          />
                          {/* Accumulator full-bleed rising amber reservoir fill gauge */}
                          <Show when={kind() === "accumulator" && (ref().state.storedValue > 0 || isAccumCharging())}>
                            <rect
                              x={c().x - MACHINE_HALF + 2}
                              y={c().y + MACHINE_HALF - 2 - accumFillH()}
                              width={(MACHINE_HALF - 2) * 2}
                              height={accumFillH()}
                              rx={4}
                              fill={
                                isAccumCharging()
                                  ? "rgba(245, 166, 0, 0.34)"
                                  : isAccumReady()
                                    ? "rgba(180, 83, 9, 0.26)"
                                    : "rgba(180, 83, 9, 0.14)"
                              }
                            />
                          </Show>
                          {/* Retaliation Core real-time warm vermilion charging glow when hit during opposing offense */}
                          <Show when={isRetalCharging()}>
                            <rect
                              x={c().x - MACHINE_HALF + 1}
                              y={c().y - MACHINE_HALF + 1}
                              width={(MACHINE_HALF - 1) * 2}
                              height={(MACHINE_HALF - 1) * 2}
                              rx={5}
                              fill={PALETTE.dmg}
                              fill-opacity={0.14 + Math.sin(retaliationChargeState().t * Math.PI) * 0.22}
                              stroke={PALETTE.dmg}
                              stroke-width={2.2}
                              stroke-opacity={0.55 + Math.sin(retaliationChargeState().t * Math.PI) * 0.45}
                            />
                          </Show>
                        </Show>
                      </g>
                    );
                  }}
                </For>

                {/* Internal cell tracks (powered = bold ink + luminous golden flow beads; sculpted Momentum Rail, Skimmer Slicer, Over/Under Crossover!) */}
                <For each={grp().cells} keyed={(ref) => `trk-${cellKey(ref.x, ref.y)}`}>
                  {(ref) => {
                    const k = () => cellKey(ref().x, ref().y);
                    const c = () => cellCenter(ref().x, ref().y);
                    const frozen = () => isCellVisiblyFrozen(ref());
                    const kind = () => ref().cellDef.kind;
                    const tracks = () =>
                      buildCellTracks(
                        c().x,
                        c().y,
                        ref().ports,
                        isShiftAnimated() ? undefined : seamAnalysis().openOutDirsByCell.get(k()),
                        isShiftAnimated() ? undefined : seamAnalysis().openInDirsByCell.get(k()),
                        CELL_SIZE,
                        {
                          kind: kind(),
                          cellDef: ref().cellDef,
                          rotation: ref().piece.rotation,
                          flipped: Boolean(ref().piece.flipped),
                          altIndex: ref().state.altIndex,
                        },
                      );
                    const isSegPowered = (lane?: "A" | "B") =>
                      lane
                        ? piecePoweredSet().has(crossoverLaneKey(ref().x, ref().y, lane))
                        : piecePoweredSet().has(k());
                    const crossoverMeta = () => {
                      if (kind() !== "crossover") return null;
                      const cfg = getCrossoverConfig(ref().cellDef);
                      const flipped = Boolean(ref().piece.flipped);
                      return {
                        overAngle: dirAngleDeg(transformDir(cfg.laneA.out, ref().piece.rotation, flipped)),
                        underAngle: dirAngleDeg(transformDir(cfg.laneB.out, ref().piece.rotation, flipped)),
                      };
                    };
                    // Show quiet directional tick ONLY on unpowered plain conduits/crossovers (zero arrow soup!)
                    const allowUnpoweredTick = () =>
                      !isMachineTile(kind()) &&
                      kind() !== "momentum" &&
                      kind() !== "skimmer" &&
                      !orbOccupiedCells().has(k()) &&
                      !animNow();
                    const momentumMeta = () => {
                      if (kind() !== "momentum") return null;
                      const inDir = DIRECTIONS.find((d) => ref().ports[d] === "input") ?? "S";
                      const outDir = DIRECTIONS.find((d) => ref().ports[d] === "output") ?? "N";
                      const straight = opposite(inDir) === outDir;
                      const pulse = momentumFlashMap().get(k());
                      const orbStreak = ref().state.orb?.momentumStreak ?? 0;
                      const streak = pulse ? pulse.streak : orbStreak;
                      return { inDir, outDir, straight, pulse, streak };
                    };
                    const skimmerMeta = () => {
                      if (kind() !== "skimmer") return null;
                      const cfg = getSkimmerConfig(ref().cellDef);
                      const flipped = Boolean(ref().piece.flipped);
                      const mainDir = transformDir(cfg.primaryDir, ref().piece.rotation, flipped);
                      const skimDir = transformDir(cfg.skimDir, ref().piece.rotation, flipped);
                      const active = activeSkimMap().get(k());
                      return { mainDir, skimDir, amount: cfg.skimAmount, active };
                    };

                    return (
                      <g pointer-events="none">
                        {/* Crossover Lane B recessed underpass tunnel bed & tunnel-mouth arch brackets */}
                        <Show when={crossoverMeta()}>
                          {(xm) => (
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${xm().underAngle})`}>
                              {/* Recessed warm stone tunnel trough */}
                              <rect x={-44} y={-11} width={88} height={22} rx={3.5} fill="#E5DFD2" stroke="#CEC5B3" stroke-width={1} />
                              {/* Subtle tunnel-mouth shadow recesses flanking the overpass */}
                              <rect x={-19} y={-10.5} width={6} height={21} fill="rgba(29, 28, 26, 0.14)" />
                              <rect x={13} y={-10.5} width={6} height={21} fill="rgba(29, 28, 26, 0.14)" />
                              {/* Crisp tunnel-mouth arch brackets */}
                              <polyline points="-22,-13 -16,-11 -16,11 -22,13" fill="none" stroke={PALETTE.ink2} stroke-width={1.7} stroke-linecap="round" stroke-linejoin="round" opacity={0.72} />
                              <polyline points="22,-13 16,-11 16,11 22,13" fill="none" stroke={PALETTE.ink2} stroke-width={1.7} stroke-linecap="round" stroke-linejoin="round" opacity={0.72} />
                            </g>
                          )}
                        </Show>

                        <For each={tracks().segments} keyed={(seg) => seg.key}>
                          {(seg) => {
                            const segPowered = () => isSegPowered(seg().lane);
                            const inactive = () => Boolean(seg().inactive);
                            const isSkimSpur = () => Boolean(seg().skimSpur);
                            const strokeCol = () =>
                              isSkimSpur()
                                ? segPowered()
                                  ? PALETTE.skimmer
                                  : "#A6825A"
                                : inactive()
                                  ? PALETTE.ink3
                                  : segPowered()
                                    ? PALETTE.ink
                                    : PALETTE.ink3;
                            const strokeW = () =>
                              isSkimSpur()
                                ? segPowered()
                                  ? 4.4
                                  : 3.4
                                : inactive()
                                  ? 4.4
                                  : segPowered()
                                    ? 6.5
                                    : 5;
                            const segOp = () => (inactive() ? 0.52 : segPowered() ? 1 : 0.56);
                            const flowOn = () => segPowered() && !inactive() && !frozen();
                            return (
                              <g>
                                {/* Crossover Lane A elevated ceramic overpass bridge deck + cast drop-shadow onto Lane B! */}
                                <Show when={seg().bridgeOver && crossoverMeta()}>
                                  <g
                                    transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${crossoverMeta()!.overAngle})`}
                                  >
                                    {/* Cast drop shadow beneath elevated bridge onto Lane B underpass */}
                                    <rect
                                      x={-22}
                                      y={-9}
                                      width={44}
                                      height={22.5}
                                      rx={2.5}
                                      fill="rgba(29, 28, 26, 0.22)"
                                    />
                                    {/* Elevated ceramic bridge deck */}
                                    <rect
                                      x={-23}
                                      y={-10.5}
                                      width={46}
                                      height={21}
                                      rx={2.5}
                                      fill={PALETTE.slab}
                                    />
                                    {/* Sculpted parapet curbs / guardrails */}
                                    <line
                                      x1={-22}
                                      y1={-10.5}
                                      x2={22}
                                      y2={-10.5}
                                      stroke={PALETTE.ink}
                                      stroke-width={2}
                                      stroke-linecap="round"
                                      opacity={0.82}
                                    />
                                    <line
                                      x1={-22}
                                      y1={10.5}
                                      x2={22}
                                      y2={10.5}
                                      stroke={PALETTE.ink}
                                      stroke-width={2}
                                      stroke-linecap="round"
                                      opacity={0.82}
                                    />
                                    {/* Subtle bridge deck inner flange hairlines */}
                                    <line x1={-20} y1={-7.5} x2={20} y2={-7.5} stroke={PALETTE.hairline} stroke-width={1} />
                                    <line x1={-20} y1={7.5} x2={20} y2={7.5} stroke={PALETTE.hairline} stroke-width={1} />
                                  </g>
                                </Show>

                                <path
                                  d={seg().d}
                                  fill="none"
                                  stroke={strokeCol()}
                                  stroke-width={strokeW()}
                                  stroke-dasharray={inactive() ? "5 5" : undefined}
                                  stroke-linecap="round"
                                  stroke-linejoin="round"
                                  opacity={segOp()}
                                />

                                {/* Crisp drifting luminous golden flow-beads along powered tracks */}
                                <Show when={flowOn()}>
                                  <path d={seg().d} class="pcb-track-flow" />
                                </Show>
                              </g>
                            );
                          }}
                        </For>

                        {/* Momentum Rail: Braun ceramic fine-line copper induction coils, 3 flanking copper chevrons & '+↗' corner crest */}
                        <Show when={momentumMeta()}>
                          {(mm) => {
                            const powered = () => isSegPowered();
                            const railColor = () =>
                              mm().pulse
                                ? "#EA580C"
                                : mm().streak > 0
                                  ? "#EA580C"
                                  : powered()
                                    ? PALETTE.momentum
                                    : "#B98A63";
                            const coilColor = () => (mm().pulse || mm().streak > 0 ? "#F59E0B" : railColor());
                            const chevronState = (idx: number) => {
                              const p = mm().pulse;
                              if (p) {
                                // Sequential cascade: chevrons 0 → 1 → 2 flash crisply in travel order!
                                const peak = 0.18 + idx * 0.24;
                                const dist = Math.abs(p.t - peak);
                                const wave = clamp01(1 - dist / 0.24);
                                return {
                                  color: wave > 0.35 ? "#F59E0B" : "#EA580C",
                                  width: lerp(2.0, 3.2, wave),
                                  opacity: lerp(0.58, 1, wave),
                                };
                              }
                              const hot = mm().streak > idx;
                              return {
                                color: hot ? "#EA580C" : powered() ? PALETTE.momentum : "#C29570",
                                width: hot ? 2.5 : 1.9,
                                opacity: hot ? 1 : powered() ? 0.88 : 0.58,
                              };
                            };
                            // Place crisp '+↗' corner crest in a guaranteed open corner (TL for straight; outer bend corner for 90° bend)
                            const crestPos = () => {
                              if (mm().straight) {
                                return { x: c().x - 31.5, y: c().y - 35.5 };
                              }
                              const dIn = DIR_DELTA[mm().inDir];
                              const dOut = DIR_DELTA[mm().outDir];
                              const ox = -(dIn.dx + dOut.dx);
                              const oy = -(dIn.dy + dOut.dy);
                              return {
                                x: c().x + ox * 31.5,
                                y: c().y + oy * 35.5,
                              };
                            };
                            return (
                              <g>
                                <Show
                                  when={mm().straight}
                                  fallback={(() => {
                                    const geom = () => buildMomentumElbowGeometry(c().x, c().y, mm().inDir, mm().outDir, 1);
                                    return (
                                      <g>
                                        {/* Precision curved fine-line copper induction rails flanking the standard ink track */}
                                        <path
                                          d={geom().outerRail}
                                          fill="none"
                                          stroke={railColor()}
                                          stroke-width={mm().pulse ? 2.1 : 1.65}
                                          stroke-linecap="round"
                                          stroke-linejoin="round"
                                          opacity={powered() || mm().pulse ? 0.92 : 0.65}
                                        />
                                        <path
                                          d={geom().innerRail}
                                          fill="none"
                                          stroke={railColor()}
                                          stroke-width={mm().pulse ? 2.1 : 1.65}
                                          stroke-linecap="round"
                                          stroke-linejoin="round"
                                          opacity={powered() || mm().pulse ? 0.92 : 0.65}
                                        />
                                        {/* Entry & exit precision copper coil ribs */}
                                        <g transform={`translate(${geom().inFin.x.toFixed(1)}, ${geom().inFin.y.toFixed(1)}) rotate(${geom().inFin.angle.toFixed(1)})`}>
                                          <line x1={0} y1={-19.5} x2={0} y2={-14.5} stroke={coilColor()} stroke-width={1.7} stroke-linecap="round" />
                                          <line x1={0} y1={14.5} x2={0} y2={19.5} stroke={coilColor()} stroke-width={1.7} stroke-linecap="round" />
                                        </g>
                                        <g transform={`translate(${geom().outFin.x.toFixed(1)}, ${geom().outFin.y.toFixed(1)}) rotate(${geom().outFin.angle.toFixed(1)})`}>
                                          <line x1={0} y1={-19.5} x2={0} y2={-14.5} stroke={coilColor()} stroke-width={1.7} stroke-linecap="round" />
                                          <line x1={0} y1={14.5} x2={0} y2={19.5} stroke={coilColor()} stroke-width={1.7} stroke-linecap="round" />
                                        </g>
                                        {/* 3 sleek paired copper accelerator chevrons flanking the curved ink track */}
                                        <For each={geom().chevrons} keyed={(ch) => ch.idx}>
                                          {(ch) => {
                                            const st = () => chevronState(ch().idx);
                                            return (
                                              <g transform={`translate(${ch().x.toFixed(1)}, ${ch().y.toFixed(1)}) rotate(${ch().angle.toFixed(1)})`}>
                                                <polyline
                                                  points="-4.2,-12 3.4,-6.8"
                                                  fill="none"
                                                  stroke={st().color}
                                                  stroke-width={st().width}
                                                  stroke-linecap="round"
                                                  opacity={st().opacity}
                                                />
                                                <polyline
                                                  points="-4.2,12 3.4,6.8"
                                                  fill="none"
                                                  stroke={st().color}
                                                  stroke-width={st().width}
                                                  stroke-linecap="round"
                                                  opacity={st().opacity}
                                                />
                                              </g>
                                            );
                                          }}
                                        </For>
                                      </g>
                                    );
                                  })()}
                                >
                                  <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${dirAngleDeg(mm().outDir)})`}>
                                    {/* Twin fine-line copper induction rails flanking the standard dark-ink track */}
                                    <line x1={-42} y1={-14} x2={42} y2={-14} stroke={railColor()} stroke-width={mm().pulse ? 2.1 : 1.65} stroke-linecap="round" opacity={powered() || mm().pulse ? 0.92 : 0.65} />
                                    <line x1={-42} y1={14} x2={42} y2={14} stroke={railColor()} stroke-width={mm().pulse ? 2.1 : 1.65} stroke-linecap="round" opacity={powered() || mm().pulse ? 0.92 : 0.65} />
                                    {/* Precision copper induction coil ribs along both sides */}
                                    <line x1={-32} y1={-19.5} x2={-32} y2={-14} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                    <line x1={-32} y1={14} x2={-32} y2={19.5} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                    <line x1={0} y1={-19.5} x2={0} y2={-14} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                    <line x1={0} y1={14} x2={0} y2={19.5} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                    <line x1={32} y1={-19.5} x2={32} y2={-14} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                    <line x1={32} y1={14} x2={32} y2={19.5} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                    {/* 3 sleek paired copper accelerator chevrons flanking the ink track (travel order!) */}
                                    <For each={MOMENTUM_CHEVRON_XS} keyed={false}>
                                      {(xPos, i) => {
                                        const st = () => chevronState(i);
                                        return (
                                          <g>
                                            <polyline
                                              points={`${xPos() - 4.4},-12 ${xPos() + 3.4},-6.8`}
                                              fill="none"
                                              stroke={st().color}
                                              stroke-width={st().width}
                                              stroke-linecap="round"
                                              opacity={st().opacity}
                                            />
                                            <polyline
                                              points={`${xPos() - 4.4},12 ${xPos() + 3.4},6.8`}
                                              fill="none"
                                              stroke={st().color}
                                              stroke-width={st().width}
                                              stroke-linecap="round"
                                              opacity={st().opacity}
                                            />
                                          </g>
                                        );
                                      }}
                                    </For>
                                  </g>
                                </Show>

                                {/* Crisp copper '+↗' corner crest (always readable even beneath a resting orb!) */}
                                <rect
                                  x={crestPos().x - 11.5}
                                  y={crestPos().y - 7.5}
                                  width={23}
                                  height={15}
                                  rx={3.5}
                                  fill={mm().pulse ? "#EA580C" : PALETTE.momentum}
                                />
                                <text
                                  x={crestPos().x}
                                  y={crestPos().y + 0.4}
                                  text-anchor="middle"
                                  dominant-baseline="central"
                                  fill={PALETTE.slab}
                                  font-family="var(--font-mono)"
                                  font-size="9.5"
                                  font-weight={800}
                                >
                                  +↗
                                </text>
                              </g>
                            );
                          }}
                        </Show>

                        {/* Skimmer: external brass peeler chisel & collar ON SIDE SPUR SHOULDER (+22..+38px, NEVER hidden under orb!) + open-corner '−1' badge */}
                        <Show when={skimmerMeta()}>
                          {(sm) => {
                            const dSkim = () => DIR_DELTA[sm().skimDir];
                            const dMain = () => DIR_DELTA[sm().mainDir];
                            const badgeX = () => c().x - dSkim().dx * 31.5 + dMain().dx * 31.5;
                            const badgeY = () => c().y - dSkim().dy * 31.5 + dMain().dy * 31.5;
                            const slicing = () => Boolean(sm().active);
                            const chiselSwing = () => (sm().active ? sm().active!.swing * 22 : 0);
                            return (
                              <g>
                                {/* External brass peeler collar & diverter chisel mounted cleanly on side spur shoulder (+22..+38px along skimDir!) */}
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${dirAngleDeg(sm().skimDir)})`}>
                                  {/* Machined brass spur sleeve collar */}
                                  <rect
                                    x={23}
                                    y={-9}
                                    width={15}
                                    height={18}
                                    rx={3}
                                    fill={slicing() ? "#FEF3C7" : "#FBF1E0"}
                                    stroke={slicing() ? "#F59E0B" : PALETTE.skimmer}
                                    stroke-width={slicing() ? 2.2 : 1.7}
                                  />
                                  {/* Side-tap extraction chevron inside collar */}
                                  <polyline
                                    points="28.5,-4.5 34,0 28.5,4.5"
                                    fill="none"
                                    stroke={slicing() ? "#D97706" : PALETTE.skimmer}
                                    stroke-width={2}
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                  />
                                  {/* Angled brass peeler chisel jaws mounted on the shoulder (pivots cleanly on skim!) */}
                                  <g transform={`translate(23, 0) rotate(${(-chiselSwing()).toFixed(1)})`}>
                                    <polygon
                                      points="-3,-13.5 5.5,-8.5 5.5,-4 -1.5,-7.5"
                                      fill={slicing() ? "#F59E0B" : PALETTE.skimmer}
                                      stroke={PALETTE.slab}
                                      stroke-width={0.9}
                                      stroke-linejoin="round"
                                    />
                                  </g>
                                  <g transform={`translate(23, 0) rotate(${chiselSwing().toFixed(1)})`}>
                                    <polygon
                                      points="-3,13.5 5.5,8.5 5.5,4 -1.5,7.5"
                                      fill={slicing() ? "#F59E0B" : PALETTE.skimmer}
                                      stroke={PALETTE.slab}
                                      stroke-width={0.9}
                                      stroke-linejoin="round"
                                    />
                                  </g>
                                  {/* Shoulder pivot rivets */}
                                  <circle cx={25.5} cy={-6.5} r={1.6} fill={PALETTE.slab} stroke={PALETTE.skimmer} stroke-width={1} />
                                  <circle cx={25.5} cy={6.5} r={1.6} fill={PALETTE.slab} stroke={PALETTE.skimmer} stroke-width={1} />
                                </g>
                                {/* Crisp '−1' brass corner badge in open corner opposite skimDir (always legible even under orb!) */}
                                <rect
                                  x={badgeX() - 11.5}
                                  y={badgeY() - 7.5}
                                  width={23}
                                  height={15}
                                  rx={3.5}
                                  fill={slicing() ? "#D97706" : PALETTE.skimmer}
                                />
                                <text
                                  x={badgeX()}
                                  y={badgeY() + 0.4}
                                  text-anchor="middle"
                                  dominant-baseline="central"
                                  fill={PALETTE.slab}
                                  font-family="var(--font-mono)"
                                  font-size="9.5"
                                  font-weight={800}
                                >
                                  {`−${sm().amount}`}
                                </text>
                              </g>
                            );
                          }}
                        </Show>

                        {/* ONE quiet directional tick on UNPOWERED conduits/crossovers so disconnected pipes still read clearly */}
                        <Show when={allowUnpoweredTick()}>
                          <For each={tracks().outputChevrons} keyed={(ch) => ch.dir}>
                            {(ch) => (
                              <Show when={!isSegPowered(ch().lane)}>
                                <polygon
                                  points="-2.8,-3.8 3.8,0 -2.8,3.8"
                                  fill={PALETTE.ink2}
                                  stroke={PALETTE.slab}
                                  stroke-width={1}
                                  stroke-linejoin="round"
                                  opacity={0.62}
                                  transform={`translate(${ch().x.toFixed(1)}, ${ch().y.toFixed(1)}) rotate(${ch().angle})`}
                                />
                              </Show>
                            )}
                          </For>
                        </Show>
                      </g>
                    );
                  }}
                </For>

                {/* Intra-piece joined seams for multi-tile shift-animated modules (e.g. 2-tile Boost Cannon) */}
                <Show when={shiftExtras() && shiftExtras()!.intraSeams.length > 0}>
                  <g pointer-events="none">
                    <For each={shiftExtras()!.intraSeams} keyed={(s) => s.key}>
                      {(seam) => (
                        <g>
                          <line
                            x1={seam().x1}
                            y1={seam().y1}
                            x2={seam().x2}
                            y2={seam().y2}
                            stroke={seam().powered ? PALETTE.ink : PALETTE.ink3}
                            stroke-width={seam().powered ? 6.5 : 5}
                            stroke-linecap="butt"
                            opacity={seam().powered ? 1 : 0.48}
                          />
                          <Show when={seam().flowActive}>
                            <line
                              x1={seam().x1}
                              y1={seam().y1}
                              x2={seam().x2}
                              y2={seam().y2}
                              class="pcb-track-flow"
                            />
                          </Show>
                        </g>
                      )}
                    </For>
                  </g>
                </Show>

                {/* Resonator copper inductive coils bridging both wings across internal gutters into central orb bay */}
                <Show when={resonatorCoils().length > 0}>
                  <g pointer-events="none">
                    <For each={resonatorCoils()} keyed={(coil) => coil.key}>
                      {(coil) => {
                        const wireCol = () => (coil().flashing ? "#F59E0B" : coil().energized ? PALETTE.momentum : PALETTE.resonator);
                        const coilFill = () => (coil().flashing ? "#FEF3C7" : "#FAF0E2");
                        return (
                          <g transform={`translate(${coil().fromX.toFixed(1)}, ${coil().fromY.toFixed(1)}) rotate(${coil().angleDeg.toFixed(1)})`}>
                            {/* Inductive pickup yoke flanking wing conduit track */}
                            <rect
                              x={-13}
                              y={-21}
                              width={26}
                              height={42}
                              rx={6}
                              fill={coilFill()}
                              fill-opacity={coil().flashing ? 0.92 : 0.72}
                              stroke={wireCol()}
                              stroke-width={coil().flashing ? 2.6 : 1.8}
                            />
                            {/* Twin parallel copper bus bars spanning across internal gutter right into central bay */}
                            <line x1={13} y1={-9} x2={coil().dist - CHAMBER_R - 1} y2={-9} stroke={wireCol()} stroke-width={coil().flashing ? 4.4 : 3.2} stroke-linecap="round" />
                            <line x1={13} y1={9} x2={coil().dist - CHAMBER_R - 1} y2={9} stroke={wireCol()} stroke-width={coil().flashing ? 4.4 : 3.2} stroke-linecap="round" />
                            {/* Copper inductive coil windings over the gutter bridge */}
                            <line x1={coil().dist * 0.44} y1={-14} x2={coil().dist * 0.44} y2={14} stroke={coil().flashing ? "#FDE68A" : PALETTE.momentum} stroke-width={coil().flashing ? 3.2 : 2.4} stroke-linecap="round" />
                            <line x1={coil().dist * 0.5} y1={-15} x2={coil().dist * 0.5} y2={15} stroke={wireCol()} stroke-width={coil().flashing ? 3.2 : 2.4} stroke-linecap="round" />
                            <line x1={coil().dist * 0.56} y1={-14} x2={coil().dist * 0.56} y2={14} stroke={coil().flashing ? "#FDE68A" : PALETTE.momentum} stroke-width={coil().flashing ? 3.2 : 2.4} stroke-linecap="round" />
                          </g>
                        );
                      }}
                    </For>
                  </g>
                </Show>

                {/* Bolted-down corner hardware for locked player pieces (4 machined dark-steel hex anchors) */}
                <Show when={lockedBolts().length > 0}>
                  <g pointer-events="none">
                    <For each={lockedBolts()} keyed={(b) => b.key}>
                      {(bolt) => (
                        <g transform={`translate(${bolt().x.toFixed(1)}, ${bolt().y.toFixed(1)})`}>
                          <circle cx={0} cy={0} r={3.25} fill="rgba(29, 28, 26, 0.1)" />
                          <polygon
                            points="0,-2.6 2.25,-1.3 2.25,1.3 0,2.6 -2.25,1.3 -2.25,-1.3"
                            fill="#3B4047"
                            stroke={PALETTE.ink}
                            stroke-width={0.6}
                            stroke-linejoin="round"
                          />
                          <circle cx={-0.65} cy={-0.65} r={0.8} fill="#D4DAE2" opacity={0.85} />
                        </g>
                      )}
                    </For>
                  </g>
                </Show>

                {/* =============================================================
                    FULL-BLEED MACHINE ORB BAYS (Single r=24 Bay, ZERO Nested Boxes/Circles!)
                    & Full-Bleed Corner Badges / Status / Echo / Forecast Chips
                   ============================================================= */}
                <For each={grp().cells} keyed={(ref) => `ns-${cellKey(ref.x, ref.y)}`}>
                  {(ref) => {
                    const k = () => cellKey(ref().x, ref().y);
                    const o = () => cellOrigin(ref().x, ref().y);
                    const c = () => cellCenter(ref().x, ref().y);
                    const kind = () => ref().cellDef.kind;
                    const frozen = () => isCellVisiblyFrozen(ref());
                    const hasOrbHere = () =>
                      isShiftAnimated()
                        ? Boolean(ref().state.orb || ref().state.secondaryOrb)
                        : orbOccupiedCells().has(k());
                    const isTransformFlash = () => transformingCellKeys().has(k());
                    const isCombineFlash = () => combiningCellKeys().has(k());

                    const accumCfg = () => getAccumulatorConfig(ref().cellDef);
                    const isProducerReady = () =>
                      (kind() === "producer" || kind() === "rotary_producer") && ref().state.countdown <= 1 && !frozen();

                    const cadenceSegments = () => {
                      const total =
                        kind() === "producer" || kind() === "rotary_producer"
                          ? (ref().cellDef.producer?.cadence ?? 2)
                          : kind() === "accumulator"
                            ? accumCfg().releaseEvery
                            : 0;
                      if (total <= 0) return [];
                      const cd = Math.max(1, Math.min(total, ref().state.countdown || total));
                      const filled = total - cd + 1;
                      return Array.from({ length: total }, (_, i) => ({
                        idx: i,
                        filled: i < filled,
                        ready: cd <= 1 && (kind() === "producer" || kind() === "rotary_producer" || ref().state.storedValue > 0),
                      }));
                    };

                    const blEcho = () => (!animNow() && !props.isForecastScrub ? cellEchoes().get(k()) : undefined);
                    const brForecast = () => (!animNow() ? cellForecasts().brChips.get(k()) : undefined);
                    const statusInset = () => (frozen() ? 2.5 : 0);
                    const showRotate = () =>
                      allowRotateBadge() &&
                      isHovered() &&
                      grp().canRotate &&
                      ref().x === grp().piece.x &&
                      ref().y === grp().piece.y;

                    const isProducerStamping = () =>
                      (kind() === "producer" ||
                        kind() === "rotary_producer" ||
                        kind() === "resonator" ||
                        kind() === "reactive_producer") &&
                      componentActionAnim().producerStampKeys.has(k());
                    const isAccumCharging = () =>
                      kind() === "accumulator" && componentActionAnim().accumChargeKeys.has(k());
                    const isSplitterSqueezing = () =>
                      kind() === "splitter" && componentActionAnim().splitterSqueezeKeys.has(k());
                    const sinkRecoilY = () =>
                      componentActionAnim().firingSinkKeys.has(k()) ? componentActionAnim().sinkRecoilOffset : 0;

                    const liveAltArmAngle = () => {
                      const outputs = getAlternatorOutputs(ref().cellDef);
                      const flipped = Boolean(ref().piece.flipped);
                      const flip = activeAltFlipMap().get(k());
                      if (flip) {
                        const aFrom = alternatorArmAngle(outputs, ref().piece.rotation, flip.fromIndex, flipped);
                        const aTo = alternatorArmAngle(outputs, ref().piece.rotation, flip.toIndex, flipped);
                        return lerp(aFrom, aTo, easeOutBack(flip.t, 1.8));
                      }
                      return alternatorArmAngle(outputs, ref().piece.rotation, ref().state.altIndex, flipped);
                    };

                    return (
                      <g pointer-events="none">
                        {/* ---------------------------------------------------
                            SINGLE GENEROUS CENTRAL ORB BAY (r=24) + FULL-BLEED CORNER BADGES (±42)
                           --------------------------------------------------- */}
                        <Switch>
                          {/* PRODUCER: dark recessed central orb bay (r=24, single crisp ring) + full-bleed TL/TR badges */}
                          <Match when={kind() === "producer"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <g
                                transform={`scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                              >
                                <g class={{ "pcb-plunger-armed": isProducerReady() && !hasOrbHere() && !animNow() }}>
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill="#2B2926"
                                    stroke={isProducerReady() ? PALETTE.orb : PALETTE.ink}
                                    stroke-width={isProducerReady() ? 2.4 : 1.8}
                                  />
                                  <Show when={!hasOrbHere()}>
                                    <text
                                      x={0}
                                      y={0.8}
                                      text-anchor="middle"
                                      dominant-baseline="central"
                                      fill="rgba(251, 250, 246, 0.78)"
                                      font-family="var(--font-sans)"
                                      font-size="18"
                                      font-weight={800}
                                      transform={counterRotTransform(0, 0)}
                                    >
                                      {ref().cellDef.producer?.value ?? 2}
                                    </text>
                                  </Show>
                                </g>
                              </g>
                              {/* TL Corner: Permanent +N rating stamp */}
                              <rect x={-43} y={-43} width={22} height={15} rx={3.5} fill={PALETTE.ink} />
                              <text
                                x={-32}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9.5"
                                font-weight={800}
                                transform={counterRotTransform(-32, -35.2)}
                              >
                                {`+${ref().cellDef.producer?.value ?? 2}`}
                              </text>
                              {/* TR Corner: Segmented rectangular cadence ticks */}
                              <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                                {(seg) => {
                                  const total = () => cadenceSegments().length;
                                  const w = 6;
                                  const gap = 2;
                                  const startX = () => 42 - (total() * w + (total() - 1) * gap);
                                  return (
                                    <rect
                                      x={startX() + seg().idx * (w + gap)}
                                      y={-41}
                                      width={w}
                                      height={7}
                                      rx={1.2}
                                      fill={
                                        seg().ready && !frozen()
                                          ? PALETTE.orb
                                          : seg().filled
                                            ? PALETTE.ink
                                            : PALETTE.slab
                                      }
                                      stroke={PALETTE.ink}
                                      stroke-width={1.1}
                                    />
                                  );
                                }}
                              </For>
                            </g>
                          </Match>

                          {/* MULTIPLIER: Clean spacious emerald 2× bay inside full-bleed emerald tile */}
                          <Match when={kind() === "multiplier"}>
                            {(() => {
                              const multCfg = () => getMultiplierConfig(ref().cellDef);
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                  <g transform={`scale(${isTransformFlash() ? "1.07" : "1"})`}>
                                    <circle
                                      cx={0}
                                      cy={0}
                                      r={CHAMBER_R}
                                      fill={PALETTE.slab}
                                      stroke={PALETTE.mult}
                                      stroke-width={isTransformFlash() ? 2.8 : 1.9}
                                      stroke-opacity={isTransformFlash() ? 1 : 0.72}
                                    />
                                    <Show when={!hasOrbHere()}>
                                      <text
                                        x={0}
                                        y={0.8}
                                        text-anchor="middle"
                                        dominant-baseline="central"
                                        fill={PALETTE.mult}
                                        font-family="var(--font-sans)"
                                        font-size="18"
                                        font-weight={800}
                                        opacity={0.82}
                                        transform={counterRotTransform(0, 0)}
                                      >
                                        {`${multCfg().factor}×`}
                                      </text>
                                    </Show>
                                  </g>
                                  {/* TL Corner: Bold emerald 2× stamp */}
                                  <rect x={-43} y={-43} width={23} height={15} rx={3.5} fill={PALETTE.mult} />
                                  <text
                                    x={-31.5}
                                    y={-35.2}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-sans)"
                                    font-size="10"
                                    font-weight={800}
                                    transform={counterRotTransform(-31.5, -35.2)}
                                  >
                                    {`${multCfg().factor}×`}
                                  </text>
                                </g>
                              );
                            })()}
                          </Match>

                          {/* ADDER (+2): Full-bleed teal booster coil + side ribs + spacious bay */}
                          <Match when={kind() === "adder"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              {/* Side booster coil ribs flanking the central orb bay */}
                              <line x1={-37} y1={-12} x2={-30} y2={-12} stroke={PALETTE.adder} stroke-width={2.4} stroke-linecap="round" opacity={isTransformFlash() ? 1 : 0.65} />
                              <line x1={-37} y1={12} x2={-30} y2={12} stroke={PALETTE.adder} stroke-width={2.4} stroke-linecap="round" opacity={isTransformFlash() ? 1 : 0.65} />
                              <line x1={30} y1={-12} x2={37} y2={-12} stroke={PALETTE.adder} stroke-width={2.4} stroke-linecap="round" opacity={isTransformFlash() ? 1 : 0.65} />
                              <line x1={30} y1={12} x2={37} y2={12} stroke={PALETTE.adder} stroke-width={2.4} stroke-linecap="round" opacity={isTransformFlash() ? 1 : 0.65} />
                              <g transform={`scale(${isTransformFlash() ? "1.07" : "1"})`}>
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.adder}
                                  stroke-width={isTransformFlash() ? 2.8 : 1.9}
                                  stroke-opacity={isTransformFlash() ? 1 : 0.72}
                                />
                                <Show when={!hasOrbHere()}>
                                  <text
                                    x={0}
                                    y={0.8}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.adder}
                                    font-family="var(--font-sans)"
                                    font-size="17.5"
                                    font-weight={800}
                                    opacity={0.82}
                                    transform={counterRotTransform(0, 0)}
                                  >
                                    {`+${getAdderConfig(ref().cellDef).delta}`}
                                  </text>
                                </Show>
                              </g>
                              {/* TL Corner: Bold teal +2 stamp */}
                              <rect x={-43} y={-43} width={23} height={15} rx={3.5} fill={PALETTE.adder} />
                              <text
                                x={-31.5}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-sans)"
                                font-size="10"
                                font-weight={800}
                                transform={counterRotTransform(-31.5, -35.2)}
                              >
                                {`+${getAdderConfig(ref().cellDef).delta}`}
                              </text>
                            </g>
                          </Match>

                          {/* ACCUMULATOR: Full-bleed amber reservoir + central Σ bay + corner cadence ticks */}
                          <Match when={kind() === "accumulator"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={isAccumCharging() ? PALETTE.orb : PALETTE.acc}
                                stroke-width={isAccumCharging() ? 2.5 : 1.9}
                                stroke-opacity={0.82}
                              />
                              <Show when={!hasOrbHere()}>
                                <text
                                  x={0}
                                  y={0.8}
                                  text-anchor="middle"
                                  dominant-baseline="central"
                                  fill={PALETTE.acc}
                                  font-family="var(--font-sans)"
                                  font-size={ref().state.storedValue >= 10 ? "15.5" : "18"}
                                  font-weight={800}
                                  transform={counterRotTransform(0, 0)}
                                >
                                  {ref().state.storedValue > 0 ? ref().state.storedValue : "Σ"}
                                </text>
                              </Show>
                              {/* TL Corner: Permanent Σ / ΣN stamp */}
                              <rect
                                x={-43}
                                y={-43}
                                width={ref().state.storedValue > 0 ? 28 : 21}
                                height={15}
                                rx={3.5}
                                fill={PALETTE.acc}
                              />
                              <text
                                x={ref().state.storedValue > 0 ? -29 : -32.5}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9.5"
                                font-weight={700}
                              >
                                {ref().state.storedValue > 0 ? `Σ${ref().state.storedValue}` : "Σ"}
                              </text>
                              {/* TR Corner: Cadence ticks */}
                              <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                                {(seg) => {
                                  const total = () => cadenceSegments().length;
                                  const w = 6;
                                  const gap = 2;
                                  const startX = () => 42 - (total() * w + (total() - 1) * gap);
                                  return (
                                    <rect
                                      x={startX() + seg().idx * (w + gap)}
                                      y={-41}
                                      width={w}
                                      height={6.5}
                                      rx={1.2}
                                      fill={seg().filled ? PALETTE.acc : PALETTE.slab}
                                      stroke={PALETTE.acc}
                                      stroke-width={1.1}
                                    />
                                  );
                                }}
                              </For>
                            </g>
                          </Match>

                          {/* ALTERNATOR: Full-bleed steel switchgate + hinged mechanical toggle-arm */}
                          <Match when={kind() === "alternator"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <For each={CHASSIS_RIVETS} keyed={(rv) => rv.key}>
                                {(rv) => (
                                  <rect
                                    x={rv().dx - 1.6}
                                    y={rv().dy - 1.6}
                                    width={3.2}
                                    height={3.2}
                                    rx={0.7}
                                    fill={PALETTE.alt}
                                    fill-opacity={0.42}
                                  />
                                )}
                              </For>
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={PALETTE.alt}
                                stroke-width={1.9}
                                stroke-opacity={0.78}
                              />
                              {/* Hinged mechanical toggle-arm riding on the bay collar (animates crisply on alt_flip!) */}
                              <g
                                class={activeAltFlipMap().has(k()) ? undefined : "pcb-alt-arm"}
                                style={{ transform: `rotate(${liveAltArmAngle().toFixed(2)}deg)` }}
                              >
                                <Show when={!hasOrbHere()}>
                                  <line
                                    x1={-9}
                                    y1={0}
                                    x2={21}
                                    y2={0}
                                    stroke={PALETTE.alt}
                                    stroke-width={2.6}
                                    stroke-linecap="round"
                                    opacity={0.45}
                                  />
                                  <rect
                                    x={-4.5}
                                    y={-4.5}
                                    width={9}
                                    height={9}
                                    rx={2}
                                    fill={PALETTE.slab}
                                    stroke={PALETTE.alt}
                                    stroke-width={1.8}
                                  />
                                </Show>
                                <polygon
                                  points="22,-6 37,0 22,6 25,0"
                                  fill={PALETTE.ink}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.1}
                                  stroke-linejoin="round"
                                />
                              </g>
                              {/* TL Corner: ⤻ stamp */}
                              <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.alt} />
                              <text
                                x={-33}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="10.5"
                                font-weight={700}
                              >
                                ⤻
                              </text>
                            </g>
                          </Match>

                          {/* SPLITTER: Full-bleed prism tile + squeeze & amber-violet flash during dual burst! */}
                          <Match when={kind() === "splitter"}>
                            {(() => {
                              const inDir = () =>
                                DIRECTIONS.find((d) => ref().ports[d] === "input") ?? "S";
                              const squeezing = () => isSplitterSqueezing();
                              const spScale = () => (squeezing() ? componentActionAnim().splitterScale : 1);
                              const spFlash = () => (squeezing() ? componentActionAnim().splitterFlash : 0);
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                  <g transform={`scale(${spScale().toFixed(3)})`}>
                                    <circle
                                      cx={0}
                                      cy={0}
                                      r={CHAMBER_R}
                                      fill={PALETTE.slab}
                                      stroke={spFlash() > 0.1 ? PALETTE.orb : PALETTE.split}
                                      stroke-width={spFlash() > 0.1 ? 2.8 : 1.9}
                                      stroke-opacity={spFlash() > 0.1 ? 1 : 0.75}
                                    />
                                    <g transform={`rotate(${dirAngleDeg(inDir())})`}>
                                      <polygon
                                        points="25,0 35.5,-5.5 33,0 35.5,5.5"
                                        fill={spFlash() > 0.1 ? PALETTE.slow : PALETTE.split}
                                      />
                                      <Show when={!hasOrbHere()}>
                                        <polygon
                                          points="13.5,0 -10,-11.5 -3.8,0 -10,11.5"
                                          fill={PALETTE.split}
                                          fill-opacity={0.8}
                                          stroke={PALETTE.slab}
                                          stroke-width={1}
                                          stroke-linejoin="round"
                                        />
                                        <line
                                          x1={9.5}
                                          y1={0}
                                          x2={-3.8}
                                          y2={0}
                                          stroke={PALETTE.slab}
                                          stroke-width={1.6}
                                          stroke-linecap="round"
                                        />
                                      </Show>
                                    </g>
                                  </g>
                                  {/* TL Corner: ½ stamp */}
                                  <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={spFlash() > 0.1 ? PALETTE.slow : PALETTE.split} />
                                  <text
                                    x={-33}
                                    y={-35.2}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-sans)"
                                    font-size="10.5"
                                    font-weight={800}
                                  >
                                    ½
                                  </text>
                                </g>
                              );
                            })()}
                          </Match>

                          {/* DAMAGE SINK: Full-bleed vermilion rail cannon + front barrel muzzle + recoil */}
                          <Match when={kind() === "damage_sink"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <g transform={`translate(0, ${sinkRecoilY().toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                                {/* Protruding directional cannon barrel muzzle on front rim */}
                                <rect x={-8.5} y={-49} width={17} height={12} rx={2.5} fill={PALETTE.dmg} />
                                <rect x={-5} y={-46.5} width={10} height={3.2} rx={1} fill={PALETTE.slab} fill-opacity={0.48} />
                                {/* Central r=24 breech bay */}
                                <circle
                                  cx={0}
                                  cy={1}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.dmg}
                                  stroke-width={2}
                                  stroke-opacity={0.82}
                                />
                                <Show when={!hasOrbHere()}>
                                  <polyline
                                    points="-9.5,5.5 0,-4.5 9.5,5.5"
                                    fill="none"
                                    stroke={PALETTE.dmg}
                                    stroke-width={2.8}
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    opacity={0.86}
                                  />
                                  <polyline
                                    points="-6,11.5 0,5.5 6,11.5"
                                    fill="none"
                                    stroke={PALETTE.dmg}
                                    stroke-width={2}
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    opacity={0.5}
                                  />
                                </Show>
                              </g>
                              {/* TL Corner: Vermilion cannon crest */}
                              <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.dmg} />
                              <polygon
                                points={props.side === "enemy" ? "-33,-32 -28.5,-39 -37.5,-39" : "-33,-39 -28.5,-32 -37.5,-32"}
                                fill={PALETTE.slab}
                              />
                            </g>
                          </Match>

                          {/* SHIELD SINK: Full-bleed cobalt Aegis + front projector plate + recoil */}
                          <Match when={kind() === "shield_sink"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <g transform={`translate(0, ${sinkRecoilY().toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                                <polygon points="-19,-48 19,-48 23,-42 -23,-42" fill={PALETTE.shield} />
                                <circle
                                  cx={0}
                                  cy={0.5}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.shield}
                                  stroke-width={2}
                                  stroke-opacity={0.82}
                                />
                                <Show when={!hasOrbHere()}>
                                  <polygon
                                    points="0,-13 12,-6.8 10.2,6.2 0,13.5 -10.2,6.2 -12,-6.8"
                                    fill="#E8EFFC"
                                    stroke={PALETTE.shield}
                                    stroke-width={2.2}
                                    stroke-linejoin="round"
                                    opacity={0.88}
                                  />
                                </Show>
                              </g>
                              {/* TL Corner: Cobalt ⛨ crest */}
                              <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.shield} />
                              <text
                                x={-33}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-sans)"
                                font-size="10"
                                font-weight={800}
                              >
                                ⛨
                              </text>
                            </g>
                          </Match>

                          {/* SLOW SINK: Full-bleed violet Cryo Rail + twin front emitter prongs + recoil */}
                          <Match when={kind() === "slow_sink"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <g transform={`translate(0, ${sinkRecoilY().toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                                <rect x={-15} y={-49} width={6.5} height={9.5} rx={1.8} fill={PALETTE.slow} />
                                <rect x={8.5} y={-49} width={6.5} height={9.5} rx={1.8} fill={PALETTE.slow} />
                                <circle
                                  cx={0}
                                  cy={0.5}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.slow}
                                  stroke-width={2}
                                  stroke-opacity={0.82}
                                />
                                <Show when={!hasOrbHere()}>
                                  <g opacity={0.88}>
                                    <line x1={0} y1={-12.5} x2={0} y2={12.5} stroke={PALETTE.slow} stroke-width={2.4} stroke-linecap="round" />
                                    <line x1={-10.8} y1={-6.2} x2={10.8} y2={6.2} stroke={PALETTE.slow} stroke-width={2.1} stroke-linecap="round" />
                                    <line x1={10.8} y1={-6.2} x2={-10.8} y2={6.2} stroke={PALETTE.slow} stroke-width={2.1} stroke-linecap="round" />
                                    <rect x={-3.6} y={-3.6} width={7.2} height={7.2} rx={1.2} fill={PALETTE.slab} stroke={PALETTE.ice} stroke-width={1.6} />
                                  </g>
                                </Show>
                              </g>
                              {/* TL Corner: Violet ❄ crest */}
                              <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.slow} />
                              <text
                                x={-33}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="10"
                                font-weight={700}
                              >
                                ❄
                              </text>
                            </g>
                          </Match>

                          {/* ROTARY PRODUCER: dark recessed bay (single ring) + animated switchgate arm + corner badges */}
                          <Match when={kind() === "rotary_producer"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <g
                                transform={`scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                              >
                                <g class={{ "pcb-plunger-armed": isProducerReady() && !hasOrbHere() && !animNow() }}>
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill="#2B2926"
                                    stroke={isProducerReady() ? PALETTE.orb : PALETTE.ink}
                                    stroke-width={isProducerReady() ? 2.4 : 1.8}
                                  />
                                  <Show when={!hasOrbHere()}>
                                    <text
                                      x={0}
                                      y={0.8}
                                      text-anchor="middle"
                                      dominant-baseline="central"
                                      fill="rgba(251, 250, 246, 0.78)"
                                      font-family="var(--font-sans)"
                                      font-size="18"
                                      font-weight={800}
                                      transform={counterRotTransform(0, 0)}
                                    >
                                      {ref().cellDef.producer?.value ?? 2}
                                    </text>
                                  </Show>
                                </g>
                              </g>
                              {/* Hinged swinging switchgate pointer riding on the bay collar */}
                              <g
                                class={activeAltFlipMap().has(k()) ? undefined : "pcb-alt-arm"}
                                style={{ transform: `rotate(${liveAltArmAngle().toFixed(2)}deg)` }}
                              >
                                <polygon
                                  points="22,-6 37,0 22,6 25,0"
                                  fill={PALETTE.ink}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.1}
                                  stroke-linejoin="round"
                                />
                              </g>
                              {/* TL Corner: Permanent +N⤻ stamp */}
                              <rect x={-43} y={-43} width={26} height={15} rx={3.5} fill={PALETTE.ink} />
                              <text
                                x={-30}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="8.8"
                                font-weight={800}
                                transform={counterRotTransform(-30, -35.2)}
                              >
                                {`+${ref().cellDef.producer?.value ?? 2}⤻`}
                              </text>
                              {/* TR Corner: Cadence ticks */}
                              <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                                {(seg) => {
                                  const total = () => cadenceSegments().length;
                                  const w = 6;
                                  const gap = 2;
                                  const startX = () => 42 - (total() * w + (total() - 1) * gap);
                                  return (
                                    <rect
                                      x={startX() + seg().idx * (w + gap)}
                                      y={-41}
                                      width={w}
                                      height={7}
                                      rx={1.2}
                                      fill={
                                        seg().ready && !frozen()
                                          ? PALETTE.orb
                                          : seg().filled
                                            ? PALETTE.ink
                                            : PALETTE.slab
                                      }
                                      stroke={PALETTE.ink}
                                      stroke-width={1.1}
                                    />
                                  );
                                }}
                              </For>
                            </g>
                          </Match>

                          {/* MANA SINK (Dynamo): Full-bleed electric teal + front terminal posts + lightning bay */}
                          <Match when={kind() === "mana_sink"}>
                            {(() => {
                              const manaGain = () => getManaSinkConfig(ref().cellDef).manaGain;
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                  <g transform={`translate(0, ${sinkRecoilY().toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                                    <rect x={-16} y={-48.5} width={8} height={7.5} rx={1.8} fill={PALETTE.mana} />
                                    <rect x={8} y={-48.5} width={8} height={7.5} rx={1.8} fill={PALETTE.mana} />
                                    <line x1={-8} y1={-45} x2={8} y2={-45} stroke="#D97706" stroke-width={2.2} stroke-linecap="round" />
                                    <circle
                                      cx={0}
                                      cy={0.5}
                                      r={CHAMBER_R}
                                      fill={PALETTE.slab}
                                      stroke={PALETTE.mana}
                                      stroke-width={2}
                                      stroke-opacity={0.82}
                                    />
                                    <Show when={!hasOrbHere()}>
                                      <polygon
                                        points="2.8,-14 -10.5,1.8 -1.2,1.8 -3.8,14.5 10.5,-1.8 1.2,-1.8"
                                        fill={PALETTE.mana}
                                        stroke="#14B8A6"
                                        stroke-width={0.9}
                                        stroke-linejoin="round"
                                        opacity={0.92}
                                      />
                                    </Show>
                                  </g>
                                  {/* TL Corner: +1▮ stamp */}
                                  <rect x={-43} y={-43} width={26} height={15} rx={3.5} fill={PALETTE.mana} />
                                  <text
                                    x={-33}
                                    y={-35.2}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-mono)"
                                    font-size="9"
                                    font-weight={800}
                                  >
                                    {`+${manaGain()}`}
                                  </text>
                                  <rect x={-23.5} y={-39.5} width={4.2} height={8} rx={0.9} fill="#FDE68A" />
                                </g>
                              );
                            })()}
                          </Match>

                          {/* SYNC GATE: Full-bleed steel bay + active mechanical clamp jaws (amber waiting, emerald armed, big smooth hydraulic release & re-close!) */}
                          <Match when={kind() === "sync_gate"}>
                            {(() => {
                              const gates = () => ref().def.cells.flatMap((cd, i) => (cd.kind === "sync_gate" ? [i] : []));
                              const loaded = () => Boolean(ref().state.orb);
                              const partnerReady = () =>
                                gates().every((i) => {
                                  const st = ref().piece.cellStates[i];
                                  return st && st.orb !== null && st.frozenTurns === 0;
                                });
                              const waiting = () => loaded() && !partnerReady() && !frozen();
                              const bothReady = () => loaded() && partnerReady() && !frozen();
                              const releasing = () => componentActionAnim().syncReleaseCellKeys.has(k());
                              const rt = () => (releasing() ? componentActionAnim().syncSnapT : 0);
                              const outDir = () => DIRECTIONS.find((d) => ref().ports[d] === "output") ?? "N";
                              const outAngle = () => dirAngleDeg(outDir()) + 90;
                              // 3-stage smooth hydraulic jaw choreography across full flow [0..1]:
                              // [0..0.30]: slam wide open (±19.5 → ±34, 0° → 38°); [0.30..0.68]: hold wide open; [0.68..1.0]: smooth pneumatic re-close (ZERO jump cut!)
                              const jawSpread = () => {
                                if (!releasing()) return 19.5;
                                const t = rt();
                                if (t < 0.3) return lerp(19.5, 34, easeOutBack(clamp01(t / 0.3), 1.5));
                                if (t < 0.68) return 34;
                                return lerp(34, 24, easeInOutQuad(clamp01((t - 0.68) / 0.32)));
                              };
                              const jawRot = () => {
                                if (!releasing()) return 0;
                                const t = rt();
                                if (t < 0.3) return lerp(0, 38, easeOutBack(clamp01(t / 0.3), 1.5));
                                if (t < 0.68) return 38;
                                return lerp(38, 0, easeInOutQuad(clamp01((t - 0.68) / 0.32)));
                              };
                              const jawOpacity = () => {
                                if (!releasing()) return 1;
                                const t = rt();
                                return t < 0.68 ? 1 : lerp(1, 0, easeInOutQuad(clamp01((t - 0.68) / 0.32)));
                              };
                              const jawColor = () =>
                                releasing()
                                  ? "#F59E0B"
                                  : bothReady()
                                    ? PALETTE.mult
                                    : waiting()
                                      ? PALETTE.momentum
                                      : PALETTE.sync;
                              const ringColor = () =>
                                releasing()
                                  ? "#F59E0B"
                                  : bothReady()
                                    ? PALETTE.mult
                                    : waiting()
                                      ? PALETTE.momentum
                                      : PALETTE.sync;
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                  <For each={CHASSIS_RIVETS} keyed={(rv) => rv.key}>
                                    {(rv) => (
                                      <rect
                                        x={rv().dx - 1.6}
                                        y={rv().dy - 1.6}
                                        width={3.2}
                                        height={3.2}
                                        rx={0.7}
                                        fill={PALETTE.sync}
                                        fill-opacity={0.45}
                                      />
                                    )}
                                  </For>
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill={PALETTE.slab}
                                    stroke={ringColor()}
                                    stroke-width={waiting() || bothReady() || releasing() ? 2.5 : 1.9}
                                    stroke-opacity={0.88}
                                  />
                                  <Show when={!hasOrbHere()}>
                                    <g opacity={0.72}>
                                      <line x1={-9} y1={-10} x2={-9} y2={10} stroke={PALETTE.sync} stroke-width={2.6} stroke-linecap="round" />
                                      <line x1={9} y1={-10} x2={9} y2={10} stroke={PALETTE.sync} stroke-width={2.6} stroke-linecap="round" />
                                      <line x1={-9} y1={0} x2={9} y2={0} stroke={PALETTE.momentum} stroke-width={2.4} stroke-linecap="round" />
                                    </g>
                                  </Show>
                                  {/* Twin angled mechanical clamp jaws: amber waiting, emerald armed, big golden hydraulic throw & smooth re-close! */}
                                  <Show when={waiting() || bothReady() || releasing()}>
                                    <g transform={`rotate(${outAngle()})`} opacity={jawOpacity()}>
                                      {/* Left clamp jaw */}
                                      <g transform={`translate(${(-jawSpread()).toFixed(1)}, 0) rotate(${(-jawRot()).toFixed(1)})`}>
                                        <path
                                          d="M -6,-13.5 L 3.5,-8.5 L 3.5,8.5 L -6,13.5 L -9.5,9.5 L -2,6.2 L -2,-6.2 L -9.5,-9.5 Z"
                                          fill={jawColor()}
                                          stroke={PALETTE.slab}
                                          stroke-width={1.15}
                                          stroke-linejoin="round"
                                        />
                                      </g>
                                      {/* Right clamp jaw */}
                                      <g transform={`translate(${jawSpread().toFixed(1)}, 0) rotate(${jawRot().toFixed(1)})`}>
                                        <path
                                          d="M 6,-13.5 L -3.5,-8.5 L -3.5,8.5 L 6,13.5 L 9.5,9.5 L 2,6.2 L 2,-6.2 L 9.5,-9.5 Z"
                                          fill={jawColor()}
                                          stroke={PALETTE.slab}
                                          stroke-width={1.15}
                                          stroke-linejoin="round"
                                        />
                                      </g>
                                    </g>
                                  </Show>
                                  {/* TL Corner: ⇶ latch crest */}
                                  <rect
                                    x={-43}
                                    y={-43}
                                    width={20}
                                    height={15}
                                    rx={3.5}
                                    fill={releasing() ? "#F59E0B" : bothReady() ? PALETTE.mult : waiting() ? PALETTE.momentum : PALETTE.sync}
                                  />
                                  <text
                                    x={-33}
                                    y={-35.2}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-mono)"
                                    font-size="10"
                                    font-weight={800}
                                  >
                                    ⇶
                                  </text>
                                </g>
                              );
                            })()}
                          </Match>

                          {/* RESONATOR: Full-bleed copper core + single dark bronze orb bay + tuning-fork vibration! */}
                          <Match when={kind() === "resonator"}>
                            {(() => {
                              const flashing = () => resonatorFlashKeys().has(k());
                              const vibOffset = () => {
                                if (!flashing() || !animNow()) return { dx: 0, dy: 0 };
                                const mt = clamp01(animNow()!.phaseProgress);
                                const bt = clamp01((mt - 0.25) / 0.75);
                                const amp = Math.sin(bt * Math.PI * 12) * (1 - bt) * 3.2;
                                // Vibrate cleanly along the piece's wing axis
                                const rot = ref().piece.rotation;
                                const horizontal = rot === 0 || rot === 2;
                                return horizontal ? { dx: amp, dy: 0 } : { dx: 0, dy: amp };
                              };
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                  <g
                                    transform={`translate(${vibOffset().dx.toFixed(2)}, ${vibOffset().dy.toFixed(2)}) scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                                  >
                                    <circle
                                      cx={0}
                                      cy={0}
                                      r={CHAMBER_R}
                                      fill="#3A281A"
                                      stroke={flashing() ? "#F59E0B" : PALETTE.resonator}
                                      stroke-width={flashing() ? 2.8 : 2}
                                    />
                                    <Show when={!hasOrbHere()}>
                                      <g>
                                        <line x1={-8.5} y1={0} x2={8.5} y2={0} stroke="#FDE68A" stroke-width={2.8} stroke-linecap="round" opacity={0.86} />
                                        <line x1={0} y1={-8.5} x2={0} y2={8.5} stroke="#FDE68A" stroke-width={2.8} stroke-linecap="round" opacity={0.86} />
                                      </g>
                                    </Show>
                                  </g>
                                  {/* TL Corner: ∿ inductive crest */}
                                  <rect x={-43} y={-43} width={21} height={15} rx={3.5} fill={PALETTE.resonator} />
                                  <text
                                    x={-32.5}
                                    y={-35.2}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-mono)"
                                    font-size="11"
                                    font-weight={800}
                                  >
                                    ∿
                                  </text>
                                </g>
                              );
                            })()}
                          </Match>

                          {/* REACTIVE PRODUCER: Retaliation Core (vermilion + real-time damage shudder!) or Overflow Core (cobalt) */}
                          <Match when={kind() === "reactive_producer"}>
                            {(() => {
                              const isOverflow = () => getReactiveProducerConfig(ref().cellDef).trigger === "shield_wasted";
                              const accent = () => (isOverflow() ? PALETTE.shield : PALETTE.dmg);
                              const mouldFill = () => (isOverflow() ? "#1E2942" : "#2B2926");
                              const retalCharging = () => !isOverflow() && !frozen() && retaliationChargeState().active;
                              const shudderX = () => {
                                if (!retalCharging()) return 0;
                                const t = retaliationChargeState().t;
                                return Math.sin(t * Math.PI * 10) * 2.2 * (1 - t * 0.35);
                              };
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                  <g
                                    transform={`translate(${shudderX().toFixed(2)}, 0) scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                                  >
                                    {/* Real-time vermilion charging pulse ring when taking damage during opposing offense */}
                                    <Show when={retalCharging()}>
                                      <circle
                                        cx={0}
                                        cy={0}
                                        r={CHAMBER_R + 4 + Math.sin(retaliationChargeState().t * Math.PI) * 5}
                                        fill="none"
                                        stroke={PALETTE.dmg}
                                        stroke-width={2.6}
                                        stroke-opacity={0.75}
                                      />
                                    </Show>
                                    <circle
                                      cx={0}
                                      cy={0}
                                      r={CHAMBER_R}
                                      fill={mouldFill()}
                                      stroke={accent()}
                                      stroke-width={retalCharging() || isProducerStamping() ? 2.8 : 2.1}
                                    />
                                    <Show when={!hasOrbHere()}>
                                      <Show
                                        when={isOverflow()}
                                        fallback={
                                          /* Retaliation: inward-impact cracked chevron + counter spark */
                                          <g>
                                            <polyline
                                              points="-11,-5.5 0,5.5 11,-5.5"
                                              fill="none"
                                              stroke={retalCharging() ? "#FEE2E2" : "#FCA5A5"}
                                              stroke-width={2.8}
                                              stroke-linecap="round"
                                              stroke-linejoin="round"
                                            />
                                            <polygon points="0,-14.5 5.4,-6 -5.4,-6" fill={PALETTE.slab} />
                                            <line x1={-9} y1={11} x2={9} y2={11} stroke={PALETTE.dmg} stroke-width={2.6} stroke-linecap="round" />
                                          </g>
                                        }
                                      >
                                        {/* Overflow: shield-recycle emblem */}
                                        <g>
                                          <polygon
                                            points="0,-12.5 10.8,-6.2 9,5.6 0,12.5 -9,5.6 -10.8,-6.2"
                                            fill="none"
                                            stroke="#BFDBFE"
                                            stroke-width={2.2}
                                            stroke-linejoin="round"
                                          />
                                          <path
                                            d="M -4.8,1.8 A 5.4,5.4 0 1,1 4.8,1.8"
                                            fill="none"
                                            stroke={PALETTE.slab}
                                            stroke-width={2}
                                            stroke-linecap="round"
                                          />
                                          <polygon points="5,4 7.6,-0.5 2.4,0.6" fill={PALETTE.slab} />
                                        </g>
                                      </Show>
                                    </Show>
                                  </g>
                                  {/* TL Corner: Reactive crest */}
                                  <rect x={-43} y={-43} width={23} height={15} rx={3.5} fill={accent()} />
                                  <text
                                    x={-31.5}
                                    y={-35.2}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-sans)"
                                    font-size="9.5"
                                    font-weight={800}
                                  >
                                    {isOverflow() ? "⛨↻" : "⚡↩"}
                                  </text>
                                </g>
                              );
                            })()}
                          </Match>

                          {/* PORTAL IN: Full-bleed magenta tile + single r=24 aperture bay */}
                          <Match when={kind() === "portal_in"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={PALETTE.portal}
                                stroke-width={2.1}
                              />
                              <Show when={!hasOrbHere()}>
                                <g class="pcb-portal-swirl">
                                  <path d="M -16,-4 A 16.5,16.5 0 0,1 12,-12" fill="none" stroke={PALETTE.portal} stroke-width={2.4} stroke-linecap="round" />
                                  <path d="M 16,4 A 16.5,16.5 0 0,1 -12,12" fill="none" stroke={PALETTE.portal} stroke-width={2.4} stroke-linecap="round" />
                                  <path d="M -8,6 A 10,10 0 0,1 8,-6" fill="none" stroke={PALETTE.portal} stroke-width={2} stroke-linecap="round" opacity={0.78} />
                                </g>
                                <circle cx={0} cy={0} r={4.5} fill={PALETTE.portal} />
                              </Show>
                              {/* Subtle inward aperture arrows outside the bay */}
                              <polygon points="0,-27.5 3.8,-33.5 -3.8,-33.5" fill={PALETTE.portal} />
                              <polygon points="27.5,0 33.5,3.8 33.5,-3.8" fill={PALETTE.portal} />
                              <polygon points="-27.5,0 -33.5,3.8 -33.5,-3.8" fill={PALETTE.portal} />
                              {/* TL Corner: →◎ crest */}
                              <rect x={-43} y={-43} width={22} height={15} rx={3.5} fill={PALETTE.portal} />
                              <text
                                x={-32}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9.5"
                                font-weight={800}
                              >
                                →◎
                              </text>
                            </g>
                          </Match>

                          {/* PORTAL OUT: Full-bleed magenta tile + single r=24 aperture bay */}
                          <Match when={kind() === "portal_out"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={PALETTE.portal}
                                stroke-width={2.1}
                              />
                              <Show when={!hasOrbHere()}>
                                <circle cx={0} cy={0} r={13} fill="none" stroke={PALETTE.portal} stroke-width={2} stroke-dasharray="6 4" opacity={0.85} />
                                <circle cx={0} cy={0} r={4} fill={PALETTE.portal} fill-opacity={0.35} stroke={PALETTE.portal} stroke-width={1.6} />
                              </Show>
                              {/* Outward aperture arrows outside the bay */}
                              <polygon points="0,-34 3.8,-28 -3.8,-28" fill={PALETTE.portal} />
                              <polygon points="34,0 28,3.8 28,-3.8" fill={PALETTE.portal} />
                              <polygon points="-34,0 -28,3.8 -28,-3.8" fill={PALETTE.portal} />
                              {/* TL Corner: ◎→ crest */}
                              <rect x={-43} y={-43} width={22} height={15} rx={3.5} fill={PALETTE.portal} />
                              <text
                                x={-32}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9.5"
                                font-weight={800}
                              >
                                ◎→
                              </text>
                            </g>
                          </Match>

                          {/* WRAPPER IN: cerulean Echo Frame merge-entry cap (+ nested inside return-catch ring!) */}
                          <Match when={kind() === "wrapper_in"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              {/* Subtle corner fusion ticks (echoing Combiner visual grammar) */}
                              <polyline points="32,-37 37,-32" stroke={PALETTE.wrapper} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                              <polyline points="-37,32 -32,37" stroke={PALETTE.wrapper} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                              <polyline points="32,37 37,32" stroke={PALETTE.wrapper} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                              <g transform={`scale(${isCombineFlash() ? "1.08" : "1"})`}>
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.wrapper}
                                  stroke-width={isCombineFlash() ? 3 : 2.1}
                                />
                                {/* Bold merge cross (+) inside return-catch arc so summing is clear at a glance */}
                                <Show when={!hasOrbHere()}>
                                  <path
                                    d="M -13.5,8.5 A 16,16 0 1,1 14.5,6"
                                    fill="none"
                                    stroke={PALETTE.wrapper}
                                    stroke-width={2}
                                    stroke-linecap="round"
                                    opacity={0.55}
                                  />
                                  <polygon points="14,10.5 17.5,2.5 9.5,5.5" fill={PALETTE.wrapper} opacity={0.7} />
                                  <line x1={-9.5} y1={0} x2={9.5} y2={0} stroke={PALETTE.wrapper} stroke-width={3.6} stroke-linecap="round" />
                                  <line x1={0} y1={-9.5} x2={0} y2={9.5} stroke={PALETTE.wrapper} stroke-width={3.6} stroke-linecap="round" />
                                </Show>
                              </g>
                              <rect x={-43} y={-43} width={28} height={15} rx={3.5} fill={PALETTE.wrapper} />
                              <text
                                x={-29}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9"
                                font-weight={800}
                              >
                                +IN
                              </text>
                            </g>
                          </Match>

                          {/* WRAPPER OUT: cerulean Echo Frame exit cap (loops first pass back to Entry) */}
                          <Match when={kind() === "wrapper_out"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={PALETTE.wrapper}
                                stroke-width={2.1}
                              />
                              <Show when={!hasOrbHere()}>
                                <path
                                  d="M 9.5,-6.2 A 12,12 0 1,1 -10.4,-4.4"
                                  fill="none"
                                  stroke={PALETTE.wrapper}
                                  stroke-width={2.8}
                                  stroke-linecap="round"
                                />
                                <polygon points="-10.2,-9.2 -14.4,0.8 -4.4,-3.2" fill={PALETTE.wrapper} />
                              </Show>
                              <rect x={-43} y={-43} width={26} height={15} rx={3.5} fill={PALETTE.wrapper} />
                              <text
                                x={-30}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9"
                                font-weight={800}
                              >
                                ⟲×2
                              </text>
                            </g>
                          </Match>

                          {/* HARMONIC RESONATOR: rose-magenta twin wave (≈) doubling bay */}
                          <Match when={kind() === "harmonic"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <g transform={`scale(${isTransformFlash() ? "1.09" : "1"})`}>
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.harmonic}
                                  stroke-width={isTransformFlash() ? 3 : 2.1}
                                />
                                <Show when={!hasOrbHere()}>
                                  <path
                                    d="M -13,-4.8 Q -6.5,-12.5 0,-4.8 T 13,-4.8"
                                    fill="none"
                                    stroke={PALETTE.harmonic}
                                    stroke-width={3.1}
                                    stroke-linecap="round"
                                  />
                                  <path
                                    d="M -13,5.2 Q -6.5,-2.5 0,5.2 T 13,5.2"
                                    fill="none"
                                    stroke={PALETTE.harmonic}
                                    stroke-width={3.1}
                                    stroke-linecap="round"
                                  />
                                </Show>
                              </g>
                              <rect x={-43} y={-43} width={24} height={15} rx={3.5} fill={PALETTE.harmonic} />
                              <text
                                x={-31}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9.5"
                                font-weight={800}
                              >
                                ≈2×
                              </text>
                            </g>
                          </Match>

                          {/* SHUTTLE DOUBLER: clean recessed track dock (physical sliding 2× head renders on shuttleBridges!) */}
                          <Match when={kind() === "shuttle_doubler"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={PALETTE.mult}
                                stroke-width={1.6}
                                stroke-dasharray="6 4"
                                stroke-opacity={0.55}
                              />
                            </g>
                          </Match>

                          {/* COMBINER: Full-bleed teal fusion tile + single r=24 aperture bay */}
                          <Match when={kind() === "combiner"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <polyline points="32,-37 37,-32" stroke={PALETTE.combiner} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                              <polyline points="-37,32 -32,37" stroke={PALETTE.combiner} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                              <polyline points="32,37 37,32" stroke={PALETTE.combiner} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                              <g transform={`scale(${isCombineFlash() ? "1.08" : "1"})`}>
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.combiner}
                                  stroke-width={isCombineFlash() ? 2.8 : 2}
                                  stroke-opacity={isCombineFlash() ? 1 : 0.8}
                                />
                                <Show when={!hasOrbHere()}>
                                  <g opacity={0.88}>
                                    <line x1={-11} y1={0} x2={11} y2={0} stroke={PALETTE.combiner} stroke-width={3.8} stroke-linecap="round" />
                                    <line x1={0} y1={-11} x2={0} y2={11} stroke={PALETTE.combiner} stroke-width={3.8} stroke-linecap="round" />
                                  </g>
                                </Show>
                              </g>
                              {/* TL Corner: + crest */}
                              <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.combiner} />
                              <text
                                x={-33}
                                y={-35.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-sans)"
                                font-size="12"
                                font-weight={800}
                              >
                                +
                              </text>
                            </g>
                          </Match>

                          {/* SPACER (Armor Plate): quiet machined bevel, corner rivets & etched shield crest */}
                          <Match when={kind() === "spacer"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              {/* Four tiny machined corner armor rivets */}
                              <circle cx={-34} cy={-34} r={2.2} fill={PALETTE.slabEdge} stroke={PALETTE.ink3} stroke-width={0.7} />
                              <circle cx={34} cy={-34} r={2.2} fill={PALETTE.slabEdge} stroke={PALETTE.ink3} stroke-width={0.7} />
                              <circle cx={-34} cy={34} r={2.2} fill={PALETTE.slabEdge} stroke={PALETTE.ink3} stroke-width={0.7} />
                              <circle cx={34} cy={34} r={2.2} fill={PALETTE.slabEdge} stroke={PALETTE.ink3} stroke-width={0.7} />
                              {/* Subtle etched armor shield silhouette around the cross-dimple */}
                              <polygon
                                points="0,-20 17,-11 14,9 0,21 -14,9 -17,-11"
                                fill="none"
                                stroke={PALETTE.ink3}
                                stroke-width={1.5}
                                stroke-linejoin="round"
                                opacity={0.62}
                              />
                              <line x1={-7.5} y1={0} x2={7.5} y2={0} stroke={PALETTE.ink3} stroke-width={1.9} stroke-linecap="round" />
                              <line x1={0} y1={-7.5} x2={0} y2={7.5} stroke={PALETTE.ink3} stroke-width={1.9} stroke-linecap="round" />
                            </g>
                          </Match>
                        </Switch>

                        {/* Frozen 45° ice-blue hatched inner rim (rendered above full-bleed surface so freeze is unmistakable!) */}
                        <Show when={frozen()}>
                          <rect
                            x={o().x + 2.5}
                            y={o().y + 2.5}
                            width={CELL_SIZE - 5}
                            height={CELL_SIZE - 5}
                            rx={5}
                            fill="none"
                            stroke={`url(#${idPrefix()}-ice-hatch)`}
                            stroke-width={4}
                          />
                          <rect
                            x={o().x + 4.5}
                            y={o().y + 4.5}
                            width={CELL_SIZE - 9}
                            height={CELL_SIZE - 9}
                            rx={3.5}
                            fill="none"
                            stroke={PALETTE.ice}
                            stroke-width={1.1}
                            stroke-opacity={0.78}
                          />
                        </Show>

                        {/* ---------------------------------------------------
                            ZONE TOP-RIGHT (TR): Status (Frozen) or Hover ↻
                           --------------------------------------------------- */}
                        <Switch>
                          <Match when={frozen()}>
                            <g>
                              <rect
                                x={o().x + CELL_SIZE - 33 - 2.5}
                                y={o().y + 7.5}
                                width={27}
                                height={16}
                                rx={3.5}
                                fill={PALETTE.ice}
                              />
                              <text
                                x={o().x + CELL_SIZE - 19.5 - 2.5}
                                y={o().y + 16}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9.5"
                                font-weight={700}
                              >
                                {`❄${ref().state.frozenTurns}`}
                              </text>
                            </g>
                          </Match>

                          <Match when={showRotate()}>
                            <g>
                              <rect
                                x={o().x + CELL_SIZE - 26}
                                y={o().y + 6.5}
                                width={19}
                                height={19}
                                rx={3.5}
                                fill={PALETTE.ink}
                              />
                              <text
                                x={o().x + CELL_SIZE - 16.5}
                                y={o().y + 16.5}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-sans)"
                                font-size="12.5"
                                font-weight={700}
                              >
                                ↻
                              </text>
                            </g>
                          </Match>
                        </Switch>

                        {/* ---------------------------------------------------
                            ZONE BOTTOM-LEFT (BL): PAST Last-Tick Echo (Grey)
                           --------------------------------------------------- */}
                        <Show when={blEcho()}>
                          {(echo) => (
                            <CornerChip
                              x={o().x + 6 + statusInset()}
                              y={o().y + CELL_SIZE - 22 - statusInset()}
                              align="left"
                              chip={echo()}
                              past
                            />
                          )}
                        </Show>

                        {/* ---------------------------------------------------
                            ZONE BOTTOM-RIGHT (BR): FUTURE Next-Tick Forecast
                           --------------------------------------------------- */}
                        <Show when={brForecast()}>
                          {(chip) => (
                            <CornerChip
                              x={o().x + CELL_SIZE - 6 - statusInset()}
                              y={o().y + CELL_SIZE - 22 - statusInset()}
                              align="right"
                              chip={chip()}
                            />
                          )}
                        </Show>
                      </g>
                    );
                  }}
                </For>

                {/* Sync Gate Physical Horizontal Machined Steel Latch Bar spanning internal gutter! */}
                <Show when={syncBridges().length > 0}>
                  <g pointer-events="none">
                    <For each={syncBridges()} keyed={(sb) => sb.key}>
                      {(sb) => {
                        const halfSpan = () => sb().dist * 0.34;
                        const waitingTension = () => !sb().releasing && sb().loadedA !== sb().loadedB;
                        // Full-flow [0.0..1.0] hydraulic release:
                        // [0..0.30]: slam wide apart (0 → 20px) + readable molten gold surge & lock-pop [0..0.58]
                        // [0.30..0.68]: hold wide open (20px)
                        // [0.68..1.0]: smooth pneumatic re-close (20 → 0px) — ZERO jump cut!
                        const rt = () => sb().snapT;
                        const popT = () => clamp01(rt() / 0.58);
                        const splitGap = () => {
                          if (!sb().releasing) return 0;
                          const t = rt();
                          if (t < 0.3) return lerp(0, 20, easeOutBack(clamp01(t / 0.3), 1.45));
                          if (t < 0.68) return 20;
                          return lerp(20, 0, easeInOutQuad(clamp01((t - 0.68) / 0.32)));
                        };
                        const recloseClaspOp = () =>
                          sb().releasing ? easeInOutQuad(clamp01((rt() - 0.78) / 0.22)) : 0;
                        const pinColorA = () =>
                          sb().releasing
                            ? rt() < 0.72
                              ? "#F59E0B"
                              : PALETTE.slab
                            : sb().bothReady
                              ? PALETTE.mult
                              : sb().loadedA
                                ? "#F59E0B"
                                : PALETTE.slab;
                        const pinColorB = () =>
                          sb().releasing
                            ? rt() < 0.72
                              ? "#F59E0B"
                              : PALETTE.slab
                            : sb().bothReady
                              ? PALETTE.mult
                              : sb().loadedB
                                ? "#F59E0B"
                                : PALETTE.slab;
                        const lockDia = () => lerp(7, 28, easeOutCubic(popT()));
                        const shockRingR = () => lerp(8, 34, easeOutCubic(popT()));
                        return (
                          <g transform={`translate(${sb().midX.toFixed(1)}, ${sb().midY.toFixed(1)}) rotate(${sb().angleDeg.toFixed(1)})`}>
                            <Show
                              when={sb().releasing}
                              fallback={
                                /* Solidly closed horizontal machined steel latch bar (taut pulsing amber tension wire when 1 orb waiting!) */
                                <g>
                                  <rect
                                    x={-halfSpan()}
                                    y={-5.8}
                                    width={halfSpan() * 2}
                                    height={11.6}
                                    rx={3.2}
                                    fill={waitingTension() ? "#334155" : PALETTE.sync}
                                    stroke={waitingTension() ? "#F59E0B" : sb().bothReady ? PALETTE.mult : PALETTE.slab}
                                    stroke-width={waitingTension() || sb().bothReady ? 1.8 : 1.4}
                                  />
                                  {/* Taut pulsing amber tension wire stretching across the bridge toward waiting twin */}
                                  <Show
                                    when={waitingTension()}
                                    fallback={
                                      <line
                                        x1={-halfSpan() + 7}
                                        y1={0}
                                        x2={halfSpan() - 7}
                                        y2={0}
                                        stroke={sb().bothReady ? "#6EE7B7" : PALETTE.slab}
                                        stroke-width={sb().bothReady ? 2.4 : 1.9}
                                        stroke-linecap="round"
                                        opacity={sb().bothReady ? 0.95 : 0.82}
                                      />
                                    }
                                  >
                                    <line
                                      x1={-halfSpan() + 6}
                                      y1={0}
                                      x2={halfSpan() - 6}
                                      y2={0}
                                      stroke="#F59E0B"
                                      stroke-width={3.6}
                                      stroke-opacity={0.35}
                                      stroke-linecap="round"
                                    />
                                    <line
                                      x1={-halfSpan() + 6}
                                      y1={0}
                                      x2={halfSpan() - 6}
                                      y2={0}
                                      stroke="#FDE68A"
                                      stroke-width={2.2}
                                      stroke-dasharray="6 4"
                                      stroke-linecap="round"
                                      class="pcb-sync-tension"
                                    />
                                  </Show>
                                  {/* Center lock clasp */}
                                  <rect
                                    x={-6}
                                    y={-7.5}
                                    width={12}
                                    height={15}
                                    rx={2.5}
                                    fill={sb().bothReady ? PALETTE.mult : waitingTension() ? PALETTE.momentum : "#334155"}
                                    stroke={PALETTE.slab}
                                    stroke-width={1.2}
                                  />
                                  <Show when={waitingTension() || sb().bothReady}>
                                    <circle cx={0} cy={0} r={2.4} fill={sb().bothReady ? "#D1FAE5" : "#FEF3C7"} />
                                  </Show>
                                </g>
                              }
                            >
                              {/* Big hydraulic unclamp [0..0.30] → hold wide open [0.30..0.68] → smooth pneumatic re-close [0.68..1.0]! */}
                              <g>
                                {/* Molten gold bridge surge + expanding central lock-pop diamond & shock ring [0..0.58] (~200ms readable!) */}
                                <Show when={popT() < 1}>
                                  <line
                                    x1={-halfSpan() - 8}
                                    y1={0}
                                    x2={halfSpan() + 8}
                                    y2={0}
                                    stroke="#F59E0B"
                                    stroke-width={lerp(18, 4, easeOutCubic(popT()))}
                                    stroke-opacity={(1 - popT()) * 0.62}
                                    stroke-linecap="round"
                                  />
                                  <line
                                    x1={-halfSpan() - 2}
                                    y1={0}
                                    x2={halfSpan() + 2}
                                    y2={0}
                                    stroke="#FEF3C7"
                                    stroke-width={lerp(7, 1.5, easeOutCubic(popT()))}
                                    stroke-opacity={1 - popT()}
                                    stroke-linecap="round"
                                  />
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={shockRingR()}
                                    fill="none"
                                    stroke="#F59E0B"
                                    stroke-width={lerp(3.2, 1, popT())}
                                    stroke-opacity={(1 - popT()) * 0.85}
                                  />
                                  <polygon
                                    points={`0,${-lockDia()} ${lockDia() * 0.92},0 0,${lockDia()} ${-lockDia() * 0.92},0`}
                                    fill="#FEF3C7"
                                    fill-opacity={(1 - popT()) * 0.78}
                                    stroke="#F59E0B"
                                    stroke-width={lerp(3.4, 1.2, popT())}
                                    stroke-linejoin="round"
                                    opacity={1 - popT()}
                                  />
                                </Show>
                                {/* Retracting & smoothly re-closing twin steel latch halves (symmetric around center!) */}
                                <rect
                                  x={-halfSpan() - splitGap() * 0.35}
                                  y={-5.8}
                                  width={Math.max(11, halfSpan() - splitGap() * 0.65)}
                                  height={11.6}
                                  rx={3}
                                  fill={popT() < 0.72 ? "#D97706" : PALETTE.sync}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.3}
                                />
                                <rect
                                  x={splitGap()}
                                  y={-5.8}
                                  width={Math.max(11, halfSpan() - splitGap() * 0.65)}
                                  height={11.6}
                                  rx={3}
                                  fill={popT() < 0.72 ? "#D97706" : PALETTE.sync}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.3}
                                />
                                {/* Center lock clasp smoothly fades back in as the halves re-seat [0.78..1.0] */}
                                <Show when={recloseClaspOp() > 0.01}>
                                  <rect
                                    x={-6}
                                    y={-7.5}
                                    width={12}
                                    height={15}
                                    rx={2.5}
                                    fill="#334155"
                                    stroke={PALETTE.slab}
                                    stroke-width={1.2}
                                    opacity={recloseClaspOp()}
                                  />
                                </Show>
                              </g>
                            </Show>
                            {/* Left & Right Chamber Lock Pins */}
                            <circle
                              cx={-halfSpan() + 5}
                              cy={0}
                              r={4.2}
                              fill={pinColorA()}
                              stroke={waitingTension() && !sb().loadedA ? "#F59E0B" : PALETTE.sync}
                              stroke-width={1.5}
                            />
                            <circle
                              cx={halfSpan() - 5}
                              cy={0}
                              r={4.2}
                              fill={pinColorB()}
                              stroke={waitingTension() && !sb().loadedB ? "#F59E0B" : PALETTE.sync}
                              stroke-width={1.5}
                            />
                          </g>
                        );
                      }}
                    </For>
                  </g>
                </Show>

                {/* Echo Frame Empty-Socket Corner Brackets + Live Jump-Back Launch/Catch Rings (ZERO cluttered cables!) */}
                <Show when={wrapperBridges().length > 0}>
                  <g pointer-events="none">
                    <For each={wrapperBridges()} keyed={(wb) => wb.key}>
                      {(wb) => {
                        const half = () => wb().dist / 2;
                        const echoing = () => wb().echoT !== null;
                        const et = () => wb().echoT ?? 0;
                        const u = () => easeInOutQuad(et());
                        const inv = () => 1 - u();
                        const landT = () => clamp01((et() - 0.65) / 0.35);
                        const sock = CELL_SIZE / 2 - 8;
                        const tick = 14;
                        return (
                          <g transform={`translate(${wb().midX.toFixed(1)}, ${wb().midY.toFixed(1)}) rotate(${wb().angleDeg.toFixed(1)})`}>
                            {/* Empty-socket corner brackets ONLY when the middle cell is vacant */}
                            <Show when={!wb().socketOccupied}>
                              <g stroke={PALETTE.wrapper} stroke-width={2} stroke-linecap="round" fill="none" opacity={0.68}>
                                <path d={`M ${-sock} ${-sock + tick} L ${-sock} ${-sock} L ${-sock + tick} ${-sock}`} />
                                <path d={`M ${sock - tick} ${-sock} L ${sock} ${-sock} L ${sock} ${-sock + tick}`} />
                                <path d={`M ${-sock} ${sock - tick} L ${-sock} ${sock} L ${-sock + tick} ${sock}`} />
                                <path d={`M ${sock - tick} ${sock} L ${sock} ${sock} L ${sock} ${sock - tick}`} />
                              </g>
                            </Show>

                            {/* Launch ring on Exit [0..0.45] and catch ring on Entry [0.65..1.0] during jump-back */}
                            <Show when={echoing() && et() < 0.45}>
                              <circle
                                cx={half()}
                                cy={0}
                                r={lerp(16, 36, easeOutCubic(clamp01(et() / 0.45)))}
                                fill="none"
                                stroke="#0EA5E9"
                                stroke-width={2.6}
                                stroke-opacity={(1 - clamp01(et() / 0.45)) * 0.85}
                              />
                            </Show>
                            <Show when={echoing() && landT() > 0}>
                              <circle
                                cx={-half()}
                                cy={0}
                                r={lerp(34, 18, easeOutCubic(landT()))}
                                fill="none"
                                stroke="#0EA5E9"
                                stroke-width={3}
                                stroke-opacity={(1 - landT() * 0.7) * 0.9}
                              />
                            </Show>
                            {/* Subtle soft shadow dot sliding under the jumping orb */}
                            <Show when={echoing()}>
                              <ellipse
                                cx={inv() * inv() * half() + u() * u() * -half()}
                                cy={6}
                                rx={lerp(10, 16, Math.sin(Math.PI * u()))}
                                ry={lerp(4, 6, Math.sin(Math.PI * u()))}
                                fill={PALETTE.ink}
                                fill-opacity={0.14 * Math.sin(Math.PI * u())}
                              />
                            </Show>
                          </g>
                        );
                      }}
                    </For>
                  </g>
                </Show>

                {/* Shuttle 2× Machined Steel Slider Rail + Physical Sliding Emerald 2× Cartridge */}
                <Show when={shuttleBridges().length > 0}>
                  <g pointer-events="none">
                    <For each={shuttleBridges()} keyed={(sh) => sh.key}>
                      {(sh) => (
                        <g>
                          {/* Machined horizontal guide rail bridging both tracks across the gutter */}
                          <g transform={`translate(${sh().midX.toFixed(1)}, ${sh().midY.toFixed(1)}) rotate(${sh().angleDeg.toFixed(1)})`}>
                            <rect
                              x={-sh().dist * 0.5}
                              y={-5}
                              width={sh().dist}
                              height={10}
                              rx={5}
                              fill="#334155"
                              stroke={PALETTE.slab}
                              stroke-width={1.6}
                            />
                            <line
                              x1={-sh().dist * 0.42}
                              y1={0}
                              x2={sh().dist * 0.42}
                              y2={0}
                              stroke="#CBD5E1"
                              stroke-width={2}
                              stroke-linecap="round"
                              opacity={0.78}
                            />
                            {/* Rail end-stops */}
                            <circle cx={-sh().dist * 0.44} cy={0} r={3} fill="#94A3B8" />
                            <circle cx={sh().dist * 0.44} cy={0} r={3} fill="#94A3B8" />
                          </g>

                          {/* Physical sliding emerald 2× cartridge (stays upright & crisp regardless of board rotation!) */}
                          <g transform={`translate(${sh().headX.toFixed(1)}, ${sh().headY.toFixed(1)})`}>
                            {/* Crisp emerald housing frame */}
                            <rect
                              x={-28}
                              y={-28}
                              width={56}
                              height={56}
                              rx={10}
                              fill={PALETTE.mult}
                              fill-opacity={sh().sliding ? 0.96 : 0.9}
                              stroke={PALETTE.slab}
                              stroke-width={2.4}
                            />
                            {/* Inner machined bevel ring */}
                            <rect
                              x={-22}
                              y={-22}
                              width={44}
                              height={44}
                              rx={7}
                              fill="none"
                              stroke="#A7F3D0"
                              stroke-width={1.4}
                              stroke-opacity={sh().sliding ? 0.9 : 0.55}
                            />
                            {/* Bold 2× badge */}
                            <text
                              x={0}
                              y={1}
                              text-anchor="middle"
                              dominant-baseline="central"
                              fill={PALETTE.slab}
                              font-family="var(--font-mono)"
                              font-size="18"
                              font-weight={800}
                              letter-spacing="-0.03em"
                            >
                              2×
                            </text>
                          </g>
                        </g>
                      )}
                    </For>
                  </g>
                </Show>

                {/* Harmonic Resonator Tuning-Fork Wave Bridge spanning its twin cells */}
                <Show when={harmonicBridges().length > 0}>
                  <g pointer-events="none">
                    <For each={harmonicBridges()} keyed={(hb) => hb.key}>
                      {(hb) => {
                        const halfSpan = () => hb().dist * 0.34;
                        const active = () => hb().resonating;
                        const rt = () => hb().resT;
                        return (
                          <g transform={`translate(${hb().midX.toFixed(1)}, ${hb().midY.toFixed(1)}) rotate(${hb().angleDeg.toFixed(1)})`}>
                            <Show when={active()}>
                              <line
                                x1={-halfSpan() - 12}
                                y1={0}
                                x2={halfSpan() + 12}
                                y2={0}
                                stroke="#F472B6"
                                stroke-width={lerp(24, 6, easeOutCubic(rt()))}
                                stroke-opacity={(1 - rt()) * 0.7}
                                stroke-linecap="round"
                              />
                              <circle
                                cx={0}
                                cy={0}
                                r={lerp(10, 42, easeOutCubic(rt()))}
                                fill="none"
                                stroke={PALETTE.harmonic}
                                stroke-width={lerp(3.5, 1, rt())}
                                stroke-opacity={(1 - rt()) * 0.85}
                              />
                            </Show>
                            <rect
                              x={-halfSpan()}
                              y={-6.5}
                              width={halfSpan() * 2}
                              height={13}
                              rx={6.5}
                              fill={active() ? "#F472B6" : hb().syncedIdle ? PALETTE.harmonic : "#9D174D"}
                              stroke={active() ? "#FCE7F3" : PALETTE.slab}
                              stroke-width={active() ? 2 : 1.5}
                            />
                            <path
                              d="M -20,0 Q -10,-5.5 0,0 T 20,0"
                              fill="none"
                              stroke={PALETTE.slab}
                              stroke-width={2.1}
                              stroke-linecap="round"
                            />
                            <circle cx={-halfSpan() + 6} cy={0} r={3.6} fill={active() || hb().syncedIdle ? "#FCE7F3" : PALETTE.slab} stroke={PALETTE.harmonic} stroke-width={1.2} />
                            <circle cx={halfSpan() - 6} cy={0} r={3.6} fill={active() || hb().syncedIdle ? "#FCE7F3" : PALETTE.slab} stroke={PALETTE.harmonic} stroke-width={1.2} />
                          </g>
                        );
                      }}
                    </For>
                  </g>
                </Show>

                {/* Piece-owned external output nozzles & input sockets during `shift` (rotate / lift / seat WITH tile!) */}
                <Show when={shiftExtras() && shiftExtras()!.ports.length > 0}>
                  <g pointer-events="none">
                    <For each={shiftExtras()!.ports} keyed={(sp) => sp.key}>
                      {(sp) => {
                        const angle = () => dirAngleDeg(sp().dir);
                        return (
                          <g
                            transform={`translate(${sp().cx.toFixed(1)}, ${sp().cy.toFixed(1)}) rotate(${angle()})`}
                            opacity={sp().opacity}
                          >
                            <Show
                              when={sp().kind === "open_out"}
                              fallback={
                                <>
                                  <path
                                    d="M 51.2,-8.5 L 49.6,-8.5 A 8.5,8.5 0 0,0 49.6,8.5 L 51.2,8.5 Z"
                                    fill={matFill()}
                                  />
                                  <path
                                    d="M 49.2,-6.2 A 6.2,6.2 0 0,0 49.2,6.2"
                                    fill="none"
                                    stroke={PALETTE.slabEdge}
                                    stroke-width={1.2}
                                    opacity={0.75}
                                  />
                                  <path
                                    d="M 50,-8.5 A 8.5,8.5 0 0,0 50,8.5"
                                    fill="none"
                                    stroke={PALETTE.ink2}
                                    stroke-width={2.2}
                                    stroke-linecap="round"
                                  />
                                </>
                              }
                            >
                              <polygon
                                points="43,-6.2 50,-5.3 54.4,-3.1 54.4,3.1 50,5.3 43,6.2"
                                fill={sp().powered ? PALETTE.dmg : PALETTE.ink}
                                stroke={PALETTE.slab}
                                stroke-width={1.1}
                                stroke-linejoin="round"
                              />
                              <line
                                x1={46}
                                y1={0}
                                x2={52.2}
                                y2={0}
                                stroke={PALETTE.slab}
                                stroke-width={1.5}
                                stroke-linecap="round"
                              />
                            </Show>
                          </g>
                        );
                      }}
                    </For>
                  </g>
                </Show>

                {/* Resting orbs riding INSIDE unified shift-animated piece (rotate / lift / seat seamlessly!) */}
                <Show when={shiftExtras() && shiftExtras()!.orbs.length > 0}>
                  <g pointer-events="none">
                    <For each={shiftExtras()!.orbs} keyed={(orb) => orb.key}>
                      {(orb) => (
                        <OrbNode
                          x={orb().x}
                          y={orb().y}
                          value={orb().value}
                          radius={orb().radius}
                          scale={orb().scale}
                          opacity={orb().opacity}
                          counterRotateDeg={counterRotDeg()}
                          layer={orb().layer}
                          momentumStreak={orb().momentumStreak}
                        />
                      )}
                    </For>
                  </g>
                </Show>
              </g>
              </Show>
            );
          }}
        </For>
      </g>

      {/* =====================================================================
          LAYER 4: Tactile Socket-and-Nozzle Port Grammar & Joined Seams
         ===================================================================== */}
      <g pointer-events="none">
        {/* Joined Seams: ONE uninterrupted track stroke across the gutter + luminous golden flow-beads */}
        <For each={staticJoinedSeams()} keyed={(s) => s.key}>
          {(seam) => {
            const dimFactor = () => Math.max(cellDimOpacity(seam().fromKey), cellDimOpacity(seam().toKey));
            const shiftFactor = () =>
              Math.min(shiftSeamFactor(seam().fromKey), shiftSeamFactor(seam().toKey));
            const spotDim = () =>
              shiftTouchedCellKeys().has(seam().fromKey) || shiftTouchedCellKeys().has(seam().toKey)
                ? 1
                : shiftSpotlightDim();
            const baseOp = () => (seam().powered ? 1 : 0.48);
            return (
              <g>
                <line
                  x1={seam().x1}
                  y1={seam().y1}
                  x2={seam().x2}
                  y2={seam().y2}
                  stroke={seam().powered ? PALETTE.ink : PALETTE.ink3}
                  stroke-width={seam().powered ? 6.5 : 5}
                  stroke-linecap="butt"
                  opacity={baseOp() * dimFactor() * shiftFactor() * spotDim()}
                />
                <Show when={seam().flowActive}>
                  <line
                    x1={seam().x1}
                    y1={seam().y1}
                    x2={seam().x2}
                    y2={seam().y2}
                    class="pcb-track-flow"
                    opacity={dimFactor() * shiftFactor() * spotDim()}
                  />
                </Show>
              </g>
            );
          }}
        </For>

        {/* Open Outputs: Protruding tapered nozzle / spout (ink when unpowered, vermilion when powered & leaking) */}
        <For each={staticOpenOuts()} keyed={(s) => s.key}>
          {(seam) => {
            const dimFactor = () => cellDimOpacity(seam().cellKey);
            const angle = () => dirAngleDeg(seam().dir);
            const isSpillingNext = () =>
              !animNow() && cellForecasts().spillingPorts.has(`${seam().cellKey}-${seam().dir}`);
            const isLeaking = () => seam().powered || isSpillingNext();
            return (
              <g
                transform={`translate(${seam().cx.toFixed(1)}, ${seam().cy.toFixed(1)}) rotate(${angle()})`}
                opacity={dimFactor() * shiftSeamFactor(seam().cellKey) * shiftSpotlightDim()}
              >
                <g class={{ "pcb-spill-pulse": isSpillingNext() }}>
                  {/* Protruding tapered mechanical spout extending neatly into the gutter */}
                  <polygon
                    points="43,-6.2 50,-5.3 54.4,-3.1 54.4,3.1 50,5.3 43,6.2"
                    fill={isLeaking() ? PALETTE.dmg : PALETTE.ink}
                    stroke={PALETTE.slab}
                    stroke-width={1.1}
                    stroke-linejoin="round"
                  />
                  {/* Crisp hollow nozzle bore center line */}
                  <line
                    x1={46}
                    y1={0}
                    x2={52.2}
                    y2={0}
                    stroke={PALETTE.slab}
                    stroke-width={1.5}
                    stroke-linecap="round"
                  />
                </g>
              </g>
            );
          }}
        </For>

        {/* Open Inputs: Crisp recessed semicircular receiver cup (∪) cut/molded into the ceramic slab edge */}
        <For each={staticOpenIns()} keyed={(s) => s.key}>
          {(seam) => {
            const dimFactor = () => cellDimOpacity(seam().cellKey);
            const angle = () => dirAngleDeg(seam().dir);
            return (
              <g
                transform={`translate(${seam().cx.toFixed(1)}, ${seam().cy.toFixed(1)}) rotate(${angle()})`}
                opacity={dimFactor() * shiftSeamFactor(seam().cellKey) * shiftSpotlightDim()}
              >
                {/* Warm recessed cutout breaking the outer slab border cleanly */}
                <path
                  d="M 51.2,-8.5 L 49.6,-8.5 A 8.5,8.5 0 0,0 49.6,8.5 L 51.2,8.5 Z"
                  fill={matFill()}
                />
                {/* Subtle inner machined cup lip depth */}
                <path
                  d="M 49.2,-6.2 A 6.2,6.2 0 0,0 49.2,6.2"
                  fill="none"
                  stroke={PALETTE.slabEdge}
                  stroke-width={1.2}
                  opacity={0.75}
                />
                {/* Crisp semicircular ∪ socket rim */}
                <path
                  d="M 50,-8.5 A 8.5,8.5 0 0,0 50,8.5"
                  fill="none"
                  stroke={PALETTE.ink2}
                  stroke-width={2.2}
                  stroke-linecap="round"
                />
              </g>
            );
          }}
        </For>
      </g>

      {/* =====================================================================
          LAYER 4B: Forecast Scrub Journey Breadcrumbs (NOW → +2 / +3 Paths)
         ===================================================================== */}
      <Show when={!animNow() && props.scrubTrails && props.scrubTrails.length > 0}>
        <g pointer-events="none">
          <For each={props.scrubTrails ?? []} keyed={(tr) => `tr-${tr.orbId}-${tr.kind}`}>
            {(tr) => {
              const d = () => buildBreadcrumbPath(tr().points);
              const color = () => trailAccentColor(tr().kind);
              const startPt = () => (tr().points.length > 0 ? cellCenter(tr().points[0].x, tr().points[0].y) : null);
              const midPts = () =>
                tr().points.length > 2
                  ? tr()
                      .points.slice(1, -1)
                      .map((pt, i) => ({ key: `${i}-${pt.x},${pt.y}`, ...cellCenter(pt.x, pt.y) }))
                  : [];
              const endArrow = () => {
                const pts = tr().points;
                if (pts.length < 2) return null;
                const prev = cellCenter(pts[pts.length - 2].x, pts[pts.length - 2].y);
                const last = cellCenter(pts[pts.length - 1].x, pts[pts.length - 1].y);
                const angle = (Math.atan2(last.y - prev.y, last.x - prev.x) * 180) / Math.PI;
                const dist = Math.hypot(last.x - prev.x, last.y - prev.y) || 1;
                const pull = Math.min(20, dist * 0.35);
                return {
                  x: last.x - ((last.x - prev.x) / dist) * pull,
                  y: last.y - ((last.y - prev.y) / dist) * pull,
                  angle,
                };
              };
              return (
                <Show when={d().length > 0}>
                  <g>
                    {/* Crisp ceramic-white underlay so dashed journey stays razor sharp over black tracks */}
                    <path
                      d={d()}
                      fill="none"
                      stroke={PALETTE.slab}
                      stroke-width={6.2}
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      opacity={0.82}
                    />
                    {/* Animated dashed journey path */}
                    <path
                      d={d()}
                      fill="none"
                      stroke={color()}
                      stroke-width={3}
                      stroke-dasharray="6 4.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      class="pcb-cryo-ghost"
                    />
                    {/* Origin ring at NOW starting cell */}
                    <Show when={startPt()}>
                      {(sp) => (
                        <circle
                          cx={sp().x}
                          cy={sp().y}
                          r={5.5}
                          fill={PALETTE.slab}
                          stroke={color()}
                          stroke-width={2.4}
                        />
                      )}
                    </Show>
                    {/* Intermediate step dots (•) */}
                    <For each={midPts()} keyed={(mp) => mp.key}>
                      {(mp) => (
                        <circle
                          cx={mp().x}
                          cy={mp().y}
                          r={4.2}
                          fill={color()}
                          stroke={PALETTE.slab}
                          stroke-width={1.6}
                        />
                      )}
                    </For>
                    {/* Directional head approaching projected cell */}
                    <Show when={endArrow()}>
                      {(ea) => (
                        <polygon
                          points="-4.5,-4.2 5,0 -4.5,4.2"
                          fill={color()}
                          stroke={PALETTE.slab}
                          stroke-width={1.2}
                          stroke-linejoin="round"
                          transform={`translate(${ea().x.toFixed(1)}, ${ea().y.toFixed(1)}) rotate(${ea().angle.toFixed(1)})`}
                        />
                      )}
                    </Show>
                  </g>
                </Show>
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 4C: Curved Magenta Wormhole Tether Arcs (Hover / Ghost / Live Warp!)
         ===================================================================== */}
      <Show when={portalTethers().length > 0}>
        <g pointer-events="none">
          <For each={portalTethers()} keyed={(pt) => pt.id}>
            {(pt) => {
              const isWarp = () => pt().mode === "warp";
              const wt = () => pt().warpT;
              const arcOpacity = () => {
                if (!isWarp()) return 0.92;
                const fadeIn = clamp01((wt() - 0.12) / 0.16);
                const fadeOut = wt() > 0.78 ? clamp01((1 - wt()) / 0.22) : 1;
                return fadeIn * fadeOut;
              };
              const pulseU = () => easeInOutQuad(clamp01((wt() - 0.22) / 0.56));
              const pulsePt = () => quadBezierPoint(pt().from, pt().ctrl, pt().to, pulseU());
              const showPulse = () => isWarp() && wt() >= 0.2 && wt() <= 0.84;
              return (
                <g>
                  {/* Crisp white halo under curved magenta tether arc */}
                  <path
                    d={pt().d}
                    fill="none"
                    stroke={PALETTE.slab}
                    stroke-width={isWarp() ? 8 : 5.6}
                    stroke-linecap="round"
                    opacity={arcOpacity() * 0.82}
                  />
                  {/* Curved magenta dashed tether arc */}
                  <path
                    d={pt().d}
                    fill="none"
                    stroke={PALETTE.portal}
                    stroke-width={isWarp() ? 3.8 : 2.8}
                    stroke-dasharray={isWarp() ? "8 5" : "6 4.5"}
                    stroke-linecap="round"
                    class="pcb-cryo-ghost"
                    opacity={arcOpacity()}
                  />
                  {/* Soft luminous warp glow along arc during live portal_warp */}
                  <Show when={isWarp() && arcOpacity() > 0.05}>
                    <path
                      d={pt().d}
                      fill="none"
                      stroke="#E879F9"
                      stroke-width={8}
                      stroke-opacity={0.3 * arcOpacity()}
                      stroke-linecap="round"
                    />
                  </Show>
                  {/* Midpoint directional chevron */}
                  <polygon
                    points="-5,-4.4 6,0 -5,4.4 -2.2,0"
                    fill={PALETTE.portal}
                    stroke={PALETTE.slab}
                    stroke-width={1.1}
                    stroke-linejoin="round"
                    opacity={arcOpacity()}
                    transform={`translate(${pt().mid.x.toFixed(1)}, ${pt().mid.y.toFixed(1)}) rotate(${pt().angleDeg.toFixed(1)})`}
                  />
                  {/* Live travelling luminous warp pulse spark */}
                  <Show when={showPulse()}>
                    <g>
                      <circle cx={pulsePt().x} cy={pulsePt().y} r={12} fill="#E879F9" fill-opacity={0.38} />
                      <circle cx={pulsePt().x} cy={pulsePt().y} r={6.5} fill={PALETTE.portal} stroke={PALETTE.slab} stroke-width={1.8} />
                    </g>
                  </Show>
                  {/* Twisting contracting violet aperture vortex rings at portal_in [0..0.50] */}
                  <Show when={isWarp() && wt() < 0.52}>
                    {(() => {
                      const vt = () => clamp01(wt() / 0.5);
                      const spin = () => vt() * 210;
                      const rOut = () => lerp(34, 7, easeOutCubic(vt()));
                      const rIn = () => lerp(22, 4, easeOutCubic(vt()));
                      return (
                        <g
                          transform={`translate(${pt().from.x.toFixed(1)}, ${pt().from.y.toFixed(1)}) rotate(${spin().toFixed(1)})`}
                          opacity={1 - vt() * 0.72}
                        >
                          <circle
                            cx={0}
                            cy={0}
                            r={rOut()}
                            fill="none"
                            stroke={PALETTE.portal}
                            stroke-width={2.8}
                            stroke-dasharray="11 7"
                            stroke-linecap="round"
                          />
                          <circle
                            cx={0}
                            cy={0}
                            r={rIn()}
                            fill="none"
                            stroke="#E879F9"
                            stroke-width={2.2}
                            stroke-dasharray="7 6"
                            stroke-linecap="round"
                            transform={`rotate(${(-spin() * 1.4).toFixed(1)})`}
                          />
                        </g>
                      );
                    })()}
                  </Show>
                  {/* Twisting expanding violet aperture rings at portal_out [0.46..1.0] */}
                  <Show when={isWarp() && wt() >= 0.46}>
                    {(() => {
                      const ot = () => clamp01((wt() - 0.46) / 0.54);
                      const spin = () => -ot() * 180;
                      const rOut = () => lerp(10, 42, easeOutCubic(ot()));
                      const rIn = () => lerp(6, 28, easeOutCubic(ot()));
                      return (
                        <g
                          transform={`translate(${pt().to.x.toFixed(1)}, ${pt().to.y.toFixed(1)}) rotate(${spin().toFixed(1)})`}
                          opacity={1 - ot()}
                        >
                          <circle
                            cx={0}
                            cy={0}
                            r={rOut()}
                            fill="#E879F9"
                            fill-opacity={(1 - ot()) * 0.22}
                            stroke={PALETTE.portal}
                            stroke-width={lerp(3.4, 1.2, ot())}
                            stroke-dasharray="14 7"
                            stroke-linecap="round"
                          />
                          <circle
                            cx={0}
                            cy={0}
                            r={rIn()}
                            fill="none"
                            stroke="#F0ABFC"
                            stroke-width={2.2}
                            stroke-dasharray="8 6"
                            stroke-linecap="round"
                            transform={`rotate(${(-spin() * 1.5).toFixed(1)})`}
                          />
                        </g>
                      );
                    })()}
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 5: Live Orbs (r=19 on tracks, r=18 inside Full-Bleed Machine Bays!)
         ===================================================================== */}
      <g pointer-events="none">
        <For each={renderOrbs()} keyed={(orb) => orb.key}>
          {(orb) => (
            <OrbNode
              x={orb().x}
              y={orb().y}
              value={orb().value}
              radius={orb().radius}
              scale={orb().scale}
              opacity={orb().opacity}
              headings={orb().headings}
              forecastScrub={props.isForecastScrub}
              layer={orb().layer}
              momentumStreak={orb().momentumStreak}
              motionAngleDeg={orb().motionAngleDeg}
              motionWakeAlpha={orb().motionWakeAlpha}
            />
          )}
        </For>
      </g>

      {/* =====================================================================
          LAYER 5.5: Obvious Port Polarity Mismatch Seams (▶✕◀ & ∪✕∩)
         ===================================================================== */}
      <Show when={staticMismatches().length > 0}>
        <g pointer-events="none">
          <For each={staticMismatches()} keyed={(m) => m.key}>
            {(m) => {
              const dimFactor = () => Math.max(cellDimOpacity(m().cellKeyA), cellDimOpacity(m().cellKeyB));
              const shiftFactor = () =>
                Math.min(shiftSeamFactor(m().cellKeyA), shiftSeamFactor(m().cellKeyB));
              const spotDim = () =>
                shiftTouchedCellKeys().has(m().cellKeyA) || shiftTouchedCellKeys().has(m().cellKeyB)
                  ? 1
                  : shiftSpotlightDim();
              const sideScale = () => (props.side === "player" ? 1 : 0.82);
              return (
                <MismatchSeamGlyph
                  seam={m()}
                  opacity={dimFactor() * shiftFactor() * spotDim() * sideScale()}
                />
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 5.6: Lingering "SHIFTED / NEW" Highlight on Recently Changed Rival Pieces
         ===================================================================== */}
      <Show when={recentShiftItems().length > 0}>
        <g pointer-events="none">
          <For each={recentShiftItems()} keyed={(item) => item.id}>
            {(item) => {
              const dimFactor = () => {
                let best = 0;
                for (const ck of item().cellKeys) {
                  const op = cellDimOpacity(ck);
                  if (op > best) best = op;
                }
                return best || 1;
              };
              const x0 = () => item().bbox.x - 2.5;
              const y0 = () => item().bbox.y - 2.5;
              const x1 = () => item().bbox.x + item().bbox.width + 2.5;
              const y1 = () => item().bbox.y + item().bbox.height + 2.5;
              const arm = 13;
              const tagW = () => (item().tag.length > 2 ? 32 : 22);
              const tagX = () => Math.min(vb().width - tagW() - 2, x1() - tagW() + 1);
              const tagY = () => Math.max(2, y0() - 6);
              return (
                <g opacity={dimFactor()}>
                  {/* Subtle calm violet-amber shimmer outline around the changed rival slab */}
                  <path
                    d={item().slabPath}
                    fill="none"
                    stroke="#F59E0B"
                    stroke-width={4}
                    stroke-linejoin="round"
                    class="pcb-recent-shift-glow"
                  />
                  <path
                    d={item().slabPath}
                    fill="none"
                    stroke={PALETTE.slow}
                    stroke-width={1.6}
                    stroke-dasharray="5 3"
                    stroke-linejoin="round"
                    opacity={0.78}
                  />
                  {/* Crisp 4-corner delicate violet-amber brackets */}
                  <g fill="none" stroke={PALETTE.slow} stroke-width={2.2} stroke-linecap="round" stroke-linejoin="round" opacity={0.9}>
                    <path d={`M ${x0().toFixed(1)} ${(y0() + arm).toFixed(1)} L ${x0().toFixed(1)} ${y0().toFixed(1)} L ${(x0() + arm).toFixed(1)} ${y0().toFixed(1)}`} />
                    <path d={`M ${(x1() - arm).toFixed(1)} ${y0().toFixed(1)} L ${x1().toFixed(1)} ${y0().toFixed(1)} L ${x1().toFixed(1)} ${(y0() + arm).toFixed(1)}`} />
                    <path d={`M ${x1().toFixed(1)} ${(y1() - arm).toFixed(1)} L ${x1().toFixed(1)} ${y1().toFixed(1)} L ${(x1() - arm).toFixed(1)} ${y1().toFixed(1)}`} />
                    <path d={`M ${(x0() + arm).toFixed(1)} ${y1().toFixed(1)} L ${x0().toFixed(1)} ${y1().toFixed(1)} L ${x0().toFixed(1)} ${(y1() - arm).toFixed(1)}`} />
                  </g>
                  {/* Crisp compact NEW / ⇄ / ↻ tag */}
                  <g>
                    <rect
                      x={tagX()}
                      y={tagY()}
                      width={tagW()}
                      height={14}
                      rx={3}
                      fill="#231F2C"
                      stroke="#F59E0B"
                      stroke-width={1.2}
                    />
                    <text
                      x={tagX() + tagW() / 2}
                      y={tagY() + 7.4}
                      text-anchor="middle"
                      dominant-baseline="central"
                      fill="#FBFAF6"
                      font-family="var(--font-mono)"
                      font-size="8.5"
                      font-weight={800}
                      letter-spacing="0.04em"
                    >
                      {item().tag}
                    </text>
                  </g>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 5B: Forecast Spotlight Dashed Causal Preview Beams (+1/+2/+3)
         ===================================================================== */}
      <Show when={forecastBeams().length > 0}>
        <g pointer-events="none">
          <For each={forecastBeams()} keyed={(fb) => fb.id}>
            {(fb) => {
              const bx = () => fb().x;
              const by = () => fb().y;
              const upSign = () => (props.side === "player" ? -1 : 1);
              return (
                <Switch>
                  {/* Shield Clamp -> Front-Edge Shield Barrier dashed cobalt preview beam */}
                  <Match when={fb().kind === "shield"}>
                    {(() => {
                      const ty = () => shieldBarrierY();
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={ty()}
                            stroke={PALETTE.slab}
                            stroke-width={6}
                            stroke-linecap="round"
                            opacity={0.72}
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={ty()}
                            stroke={PALETTE.shield}
                            stroke-width={3.2}
                            stroke-dasharray="6 4.5"
                            stroke-linecap="round"
                            class="pcb-cryo-ghost"
                          />
                          <polygon
                            points={`${bx()},${ty()} ${bx() - 5},${ty() - upSign() * 7} ${bx() + 5},${ty() - upSign() * 7}`}
                            fill={PALETTE.shield}
                          />
                        </g>
                      );
                    })()}
                  </Match>

                  {/* Rail Cannon -> Front Edge dashed vermilion firing vector + bold −N tag */}
                  <Match when={fb().kind === "damage"}>
                    {(() => {
                      const ty = () => frontEdgeY();
                      const tagY = () => (props.side === "player" ? ty() + 14 : ty() - 14);
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={ty()}
                            stroke={PALETTE.slab}
                            stroke-width={6.2}
                            stroke-linecap="round"
                            opacity={0.72}
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={ty()}
                            stroke={PALETTE.dmg}
                            stroke-width={3.4}
                            stroke-dasharray="6 4.5"
                            stroke-linecap="round"
                            class="pcb-cryo-ghost"
                          />
                          <polygon
                            points={`${bx()},${ty()} ${bx() - 5.5},${ty() - upSign() * 8} ${bx() + 5.5},${ty() - upSign() * 8}`}
                            fill={PALETTE.dmg}
                          />
                          <Show when={fb().label}>
                            <rect
                              x={bx() - 19}
                              y={tagY() - 9.5}
                              width={38}
                              height={19}
                              rx={4}
                              fill={PALETTE.dmg}
                              stroke={PALETTE.slab}
                              stroke-width={1.5}
                            />
                            <text
                              x={bx()}
                              y={tagY() + 0.6}
                              text-anchor="middle"
                              dominant-baseline="central"
                              fill={PALETTE.slab}
                              font-family="var(--font-sans)"
                              font-size="11.5"
                              font-weight={800}
                            >
                              {fb().label}
                            </text>
                          </Show>
                        </g>
                      );
                    })()}
                  </Match>

                  {/* Cryo Rail -> Board Edge dashed violet-ice lance */}
                  <Match when={fb().kind === "cryo_out"}>
                    {(() => {
                      const ty = () => boardEdgeY();
                      const strokeCol = () => (fb().hit ? PALETTE.slow : PALETTE.ink3);
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={ty()}
                            stroke={PALETTE.slab}
                            stroke-width={5.8}
                            stroke-linecap="round"
                            opacity={0.7}
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={ty()}
                            stroke={strokeCol()}
                            stroke-width={3.2}
                            stroke-dasharray="5 4"
                            stroke-linecap="round"
                            class="pcb-cryo-ghost"
                          />
                          <polygon
                            points={`${bx()},${ty()} ${bx() - 5},${ty() - upSign() * 7} ${bx() + 5},${ty() - upSign() * 7}`}
                            fill={strokeCol()}
                          />
                        </g>
                      );
                    })()}
                  </Match>

                  {/* Incoming Piercing Cryo Forecast: full-column dashed violet-ice lance + every struck tile + Armor stop plate */}
                  <Match when={fb().kind === "cryo_in"}>
                    {(() => {
                      const ey = () => boardEdgeY();
                      const ty = () => fb().endY ?? by();
                      const dirSign = () => (props.side === "player" ? 1 : -1);
                      const targets = () => fb().targets ?? [];
                      return (
                        <g>
                          {/* Single continuous dashed beam from front edge to Armor front face (or far back edge if pierced!) */}
                          <line
                            x1={bx()}
                            y1={ey()}
                            x2={bx()}
                            y2={ty()}
                            stroke={PALETTE.slab}
                            stroke-width={5.8}
                            stroke-linecap="round"
                            opacity={0.72}
                          />
                          <line
                            x1={bx()}
                            y1={ey()}
                            x2={bx()}
                            y2={ty()}
                            stroke={PALETTE.slow}
                            stroke-width={3}
                            stroke-dasharray="5 4"
                            stroke-linecap="round"
                            class="pcb-cryo-ghost"
                          />

                          {/* Pierced through to far back edge: sleek piercing arrowhead */}
                          <Show when={fb().piercedThrough}>
                            <polygon
                              points={`${bx()},${ty() + dirSign() * 4} ${bx() - 5.5},${ty() - dirSign() * 6} ${bx() + 5.5},${ty() - dirSign() * 6}`}
                              fill={PALETTE.slow}
                            />
                          </Show>

                          {/* Highlight EVERY tile in the column that will freeze */}
                          <For each={targets()} keyed={(t) => t.key}>
                            {(tgt) => (
                              <g>
                                <polygon
                                  points={`${tgt().x},${tgt().y - 18} ${tgt().x + 18},${tgt().y} ${tgt().x},${tgt().y + 18} ${tgt().x - 18},${tgt().y}`}
                                  fill={PALETTE.ice}
                                  fill-opacity={tgt().stoppedByArmor ? 0.24 : 0.16}
                                  stroke={tgt().stoppedByArmor ? PALETTE.ice : PALETTE.slow}
                                  stroke-width={tgt().stoppedByArmor ? 2 : 1.7}
                                  stroke-dasharray="4 3"
                                />
                              </g>
                            )}
                          </For>

                          {/* Stopped by Armor: crisp icy shield-deflection barrier bar across the Armor tile's front face! */}
                          <Show when={fb().stoppedByArmor}>
                            <g>
                              <path
                                d={`M ${(bx() - 32).toFixed(1)} ${(ty() + dirSign() * 4).toFixed(1)} Q ${bx().toFixed(1)} ${(ty() - dirSign() * 5).toFixed(1)} ${(bx() + 32).toFixed(1)} ${(ty() + dirSign() * 4).toFixed(1)}`}
                                fill="none"
                                stroke={PALETTE.slab}
                                stroke-width={6.5}
                                stroke-linecap="round"
                                opacity={0.85}
                              />
                              <path
                                d={`M ${(bx() - 32).toFixed(1)} ${(ty() + dirSign() * 4).toFixed(1)} Q ${bx().toFixed(1)} ${(ty() - dirSign() * 5).toFixed(1)} ${(bx() + 32).toFixed(1)} ${(ty() + dirSign() * 4).toFixed(1)}`}
                                fill="none"
                                stroke={PALETTE.ice}
                                stroke-width={3.2}
                                stroke-linecap="round"
                              />
                              <circle
                                cx={bx()}
                                cy={ty() - dirSign() * 1}
                                r={4.2}
                                fill={PALETTE.slab}
                                stroke={PALETTE.slow}
                                stroke-width={1.6}
                              />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Match>

                  {/* Predicted Orb Clash: crisp vermilion target reticle, crossed ✕ emblem & cancelled values tag */}
                  <Match when={fb().kind === "clash"}>
                    {(() => {
                      const label = () => fb().label ?? "✕ CLASH";
                      const tagW = () => Math.max(46, Math.round(label().length * 7.2 + 14));
                      const tagY = () => by() - 32;
                      return (
                        <g>
                          {/* Dashed vermilion cell outline */}
                          <rect
                            x={bx() - 44}
                            y={by() - 44}
                            width={88}
                            height={88}
                            rx={6}
                            fill="rgba(222, 59, 38, 0.1)"
                            stroke={PALETTE.dmg}
                            stroke-width={2.6}
                            stroke-dasharray="7 4"
                            class="pcb-clash-preview"
                          />
                          {/* Crisp target ring */}
                          <circle
                            cx={bx()}
                            cy={by()}
                            r={23}
                            fill="rgba(245, 166, 0, 0.14)"
                            stroke={PALETTE.dmg}
                            stroke-width={2}
                            stroke-dasharray="5 3.5"
                          />
                          {/* Bold bone-haloed vermilion crossed ✕ mark */}
                          <g stroke-linecap="round">
                            <line x1={bx() - 11} y1={by() - 11} x2={bx() + 11} y2={by() + 11} stroke={PALETTE.slab} stroke-width={6.8} />
                            <line x1={bx() + 11} y1={by() - 11} x2={bx() - 11} y2={by() + 11} stroke={PALETTE.slab} stroke-width={6.8} />
                            <line x1={bx() - 11} y1={by() - 11} x2={bx() + 11} y2={by() + 11} stroke={PALETTE.dmg} stroke-width={3.4} />
                            <line x1={bx() + 11} y1={by() - 11} x2={bx() - 11} y2={by() + 11} stroke={PALETTE.dmg} stroke-width={3.4} />
                          </g>
                          {/* Compact dark-pill cancelled values tag */}
                          <rect
                            x={bx() - tagW() / 2}
                            y={tagY() - 9.5}
                            width={tagW()}
                            height={19}
                            rx={4}
                            fill={PALETTE.ink}
                            stroke={PALETTE.dmg}
                            stroke-width={1.6}
                          />
                          <text
                            x={bx()}
                            y={tagY() + 0.6}
                            text-anchor="middle"
                            dominant-baseline="central"
                            fill={PALETTE.slab}
                            font-family="var(--font-mono)"
                            font-size="10.5"
                            font-weight={800}
                          >
                            {label()}
                          </text>
                        </g>
                      );
                    })()}
                  </Match>
                </Switch>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Idle Planning Next-Tick Clash Warning Outline (unobtrusive dashed vermilion frame on both boards) */}
      <Show when={!animNow() && !props.spotlightForecast && forecastClashCells().length > 0}>
        <g pointer-events="none">
          <For each={forecastClashCells()} keyed={(c) => c.id}>
            {(cl) => (
              <g>
                <rect
                  x={cl().x - 45}
                  y={cl().y - 45}
                  width={90}
                  height={90}
                  rx={6.5}
                  fill="rgba(222, 59, 38, 0.08)"
                  stroke={PALETTE.dmg}
                  stroke-width={2.4}
                  stroke-dasharray="7 4.5"
                  class="pcb-clash-preview"
                />
              </g>
            )}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 6: True Engine-Order Choreography FX
         ===================================================================== */}

      {/* Flow — Enhanced Splitter Diverging Wedge-Cleave Arcs & Prism Burst */}
      <Show when={flowSplitFx().length > 0}>
        <g pointer-events="none">
          <For each={flowSplitFx()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const fade = () => 1 - easeOutCubic(t());
              const dirs = () => [fx().primaryDir, fx().secondaryDir] as const;
              const reach = () => lerp(14, 44, easeOutCubic(t()));
              const prismSize = () => lerp(11, 26, easeOutCubic(t()));
              return (
                <g opacity={fade()}>
                  {/* Amber-violet center cleave shock diamond */}
                  <polygon
                    points={`${fx().x},${fx().y - prismSize()} ${fx().x + prismSize()},${fx().y} ${fx().x},${fx().y + prismSize()} ${fx().x - prismSize()},${fx().y}`}
                    fill={PALETTE.orb}
                    fill-opacity={0.25}
                    stroke={PALETTE.slow}
                    stroke-width={2.4}
                    stroke-linejoin="round"
                  />
                  {/* Diverging wedge-cleave arcs + directional chevron wakes toward BOTH outputs */}
                  <For each={dirs()} keyed={(d) => d}>
                    {(dir) => {
                      const angle = () => dirAngleDeg(dir());
                      const rOut = () => reach();
                      const arcR = () => lerp(15, 36, easeOutCubic(t()));
                      return (
                        <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${angle()})`}>
                          {/* Curved wedge-cleave arc fanning symmetrically across output */}
                          <path
                            d={`M ${(arcR() * 0.55).toFixed(1)},${(-arcR() * 0.62).toFixed(1)} Q ${(arcR() * 1.12).toFixed(1)},0 ${(arcR() * 0.55).toFixed(1)},${(arcR() * 0.62).toFixed(1)}`}
                            fill="none"
                            stroke={PALETTE.slow}
                            stroke-width={3.2}
                            stroke-linecap="round"
                            opacity={0.85}
                          />
                          <path
                            d={`M ${(arcR() * 0.42).toFixed(1)},${(-arcR() * 0.44).toFixed(1)} Q ${(arcR() * 0.92).toFixed(1)},0 ${(arcR() * 0.42).toFixed(1)},${(arcR() * 0.44).toFixed(1)}`}
                            fill="none"
                            stroke={PALETTE.orb}
                            stroke-width={2.4}
                            stroke-linecap="round"
                          />
                          {/* Crisp directional split launch ray */}
                          <line x1={8} y1={0} x2={rOut()} y2={0} stroke={PALETTE.orb} stroke-width={3} stroke-linecap="round" />
                        </g>
                      );
                    }}
                  </For>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Beat-Scoped Bespoke Signature FX (ZERO generic ripples!) */}
      <Show when={beatFxItems().length > 0}>
        <g pointer-events="none">
          <For each={beatFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const fade = () => 1 - clamp01((t() - 0.55) / 0.45);
              return (
                <g opacity={fade()}>
                  {/* Classic Producer: machined press-stamp detent collar + 4 corner ticks */}
                  <Show when={fx().kind === "produce"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const half = () => lerp(22, 38, e());
                      const tickIn = () => lerp(25, 36, e());
                      const tickOut = () => lerp(31, 43, e());
                      return (
                        <g opacity={1 - e()}>
                          <rect
                            x={fx().x - half()}
                            y={fx().y - half()}
                            width={half() * 2}
                            height={half() * 2}
                            rx={lerp(18, 8, e())}
                            fill="none"
                            stroke={fx().accent ?? PALETTE.orb}
                            stroke-width={lerp(3.2, 1.1, e())}
                          />
                          <g stroke={PALETTE.ink} stroke-width={2.2} stroke-linecap="round">
                            <For each={CLASH_SHARD_ANGLES} keyed={false}>
                              {(ang) => (
                                <line
                                  x1={fx().x + Math.cos(ang()) * tickIn()}
                                  y1={fx().y + Math.sin(ang()) * tickIn()}
                                  x2={fx().x + Math.cos(ang()) * tickOut()}
                                  y2={fx().y + Math.sin(ang()) * tickOut()}
                                />
                              )}
                            </For>
                          </g>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Multiplier (2×): bold emerald expanding diamond + twin-prism flash */}
                  <Show when={fx().kind === "multiplier_flash"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const dia = () => lerp(20, 44, e());
                      const inner = () => lerp(14, 30, e());
                      return (
                        <g>
                          {/* Outer emerald prism diamond */}
                          <polygon
                            points={`${fx().x},${fx().y - dia()} ${fx().x + dia()},${fx().y} ${fx().x},${fx().y + dia()} ${fx().x - dia()},${fx().y}`}
                            fill="rgba(20, 143, 78, 0.14)"
                            stroke={PALETTE.mult}
                            stroke-width={lerp(3.4, 1.1, e())}
                            stroke-linejoin="round"
                            opacity={1 - e()}
                          />
                          {/* Inner counter-rotated emerald prism square */}
                          <rect
                            x={fx().x - inner()}
                            y={fx().y - inner()}
                            width={inner() * 2}
                            height={inner() * 2}
                            rx={3}
                            fill="none"
                            stroke="#34D399"
                            stroke-width={2.2}
                            opacity={(1 - e()) * 0.9}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Adder (+2): teal coil-arc side surge waves */}
                  <Show when={fx().kind === "adder_surge"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const spread = () => lerp(16, 40, e());
                      const arcH = () => lerp(14, 24, e());
                      return (
                        <g fill="none" stroke-linecap="round" opacity={1 - e()}>
                          <path
                            d={`M ${(fx().x - spread() * 0.7).toFixed(1)},${(fx().y - arcH()).toFixed(1)} Q ${(fx().x - spread() * 1.15).toFixed(1)},${fx().y.toFixed(1)} ${(fx().x - spread() * 0.7).toFixed(1)},${(fx().y + arcH()).toFixed(1)}`}
                            stroke={PALETTE.adder}
                            stroke-width={lerp(3.6, 1.3, e())}
                          />
                          <path
                            d={`M ${(fx().x + spread() * 0.7).toFixed(1)},${(fx().y - arcH()).toFixed(1)} Q ${(fx().x + spread() * 1.15).toFixed(1)},${fx().y.toFixed(1)} ${(fx().x + spread() * 0.7).toFixed(1)},${(fx().y + arcH()).toFixed(1)}`}
                            stroke={PALETTE.adder}
                            stroke-width={lerp(3.6, 1.3, e())}
                          />
                          <path
                            d={`M ${(fx().x - spread() * 0.48).toFixed(1)},${(fx().y - arcH() * 0.72).toFixed(1)} Q ${(fx().x - spread() * 0.85).toFixed(1)},${fx().y.toFixed(1)} ${(fx().x - spread() * 0.48).toFixed(1)},${(fx().y + arcH() * 0.72).toFixed(1)}`}
                            stroke="#5EEAD4"
                            stroke-width={2}
                          />
                          <path
                            d={`M ${(fx().x + spread() * 0.48).toFixed(1)},${(fx().y - arcH() * 0.72).toFixed(1)} Q ${(fx().x + spread() * 0.85).toFixed(1)},${fx().y.toFixed(1)} ${(fx().x + spread() * 0.48).toFixed(1)},${(fx().y + arcH() * 0.72).toFixed(1)}`}
                            stroke="#5EEAD4"
                            stroke-width={2}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Combiner (CMB): converging twin fusion arcs snapping inward → forged center star burst! */}
                  <Show when={fx().kind === "combine"}>
                    {(() => {
                      const inT = () => clamp01(t() / 0.4);
                      const burstT = () => clamp01((t() - 0.3) / 0.7);
                      const eB = () => easeOutCubic(burstT());
                      const starR = () => lerp(8, 36, eB());
                      const diaR = () => lerp(14, 40, eB());
                      return (
                        <g>
                          {/* Phase A [0..0.40]: Converging fusion arcs snapping inward from input ports */}
                          <Show when={inT() < 1}>
                            <For each={fx().inputDirs ?? []} keyed={(d) => d}>
                              {(dir) => {
                                const ang = () => dirAngleDeg(dir());
                                const rDist = () => lerp(40, 10, easeInOutQuad(inT()));
                                return (
                                  <g
                                    transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${ang()})`}
                                    opacity={1 - inT() * 0.4}
                                  >
                                    <path
                                      d={`M ${(rDist() + 5).toFixed(1)},-12 Q ${(rDist() - 4).toFixed(1)},0 ${(rDist() + 5).toFixed(1)},12`}
                                      fill="none"
                                      stroke="#5EEAD4"
                                      stroke-width={3.2}
                                      stroke-linecap="round"
                                    />
                                    <line
                                      x1={rDist() + 8}
                                      y1={0}
                                      x2={Math.max(4, rDist() - 6)}
                                      y2={0}
                                      stroke={PALETTE.combiner}
                                      stroke-width={3.6}
                                      stroke-linecap="round"
                                    />
                                  </g>
                                );
                              }}
                            </For>
                          </Show>
                          {/* Phase B [0.30..1.0]: Forged teal-gold center star & shock-diamond burst */}
                          <Show when={burstT() > 0}>
                            <g opacity={1 - eB()}>
                              <polygon
                                points={`${fx().x},${fx().y - diaR()} ${fx().x + diaR()},${fx().y} ${fx().x},${fx().y + diaR()} ${fx().x - diaR()},${fx().y}`}
                                fill="rgba(13, 148, 136, 0.16)"
                                stroke={PALETTE.combiner}
                                stroke-width={lerp(3.4, 1.1, eB())}
                              />
                              {/* Crisp forged 4-point fusion cross flare */}
                              <line x1={fx().x - starR()} y1={fx().y} x2={fx().x + starR()} y2={fx().y} stroke="#5EEAD4" stroke-width={lerp(4, 1.2, eB())} stroke-linecap="round" />
                              <line x1={fx().x} y1={fx().y - starR()} x2={fx().x} y2={fx().y + starR()} stroke="#5EEAD4" stroke-width={lerp(4, 1.2, eB())} stroke-linecap="round" />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Alternator & Rotary Core: curved mechanical sweep arc from firedDir → nextDir + detent click spark! */}
                  <Show when={fx().kind === "alt_snap"}>
                    {(() => {
                      const a0 = () => dirAngleDeg(fx().fromDir ?? "N");
                      const a1Raw = () => dirAngleDeg(fx().dir ?? "E");
                      const diff = () => ((((a1Raw() - a0() + 540) % 360) + 360) % 360) - 180;
                      const aEnd = () => a0() + diff();
                      const curAng = () => lerp(a0(), aEnd(), easeOutCubic(clamp01(t() / 0.72)));
                      const ccw = () => diff() < 0;
                      const arcPath = () => buildCircularArcPath(fx().x, fx().y, 33, a0(), curAng(), ccw());
                      const clickT = () => clamp01((t() - 0.55) / 0.45);
                      const nextRad = () => (aEnd() * Math.PI) / 180;
                      const sparkX = () => fx().x + Math.cos(nextRad()) * 37;
                      const sparkY = () => fx().y + Math.sin(nextRad()) * 37;
                      return (
                        <g>
                          <path
                            d={arcPath()}
                            fill="none"
                            stroke={PALETTE.orb}
                            stroke-width={3.2}
                            stroke-linecap="round"
                            opacity={1 - t() * 0.7}
                          />
                          {/* Crisp directional click spark as toggle-arm seats into nextDir detent */}
                          <Show when={clickT() > 0}>
                            <g
                              transform={`translate(${sparkX().toFixed(1)}, ${sparkY().toFixed(1)}) rotate(${aEnd().toFixed(1)})`}
                              opacity={1 - clickT()}
                            >
                              <line x1={0} y1={0} x2={lerp(4, 13, clickT())} y2={0} stroke={PALETTE.orb} stroke-width={2.6} stroke-linecap="round" />
                              <line x1={0} y1={-3} x2={lerp(3, 10, clickT())} y2={lerp(-5, -10, clickT())} stroke={PALETTE.ink} stroke-width={2} stroke-linecap="round" />
                              <line x1={0} y1={3} x2={lerp(3, 10, clickT())} y2={lerp(5, 10, clickT())} stroke={PALETTE.ink} stroke-width={2} stroke-linecap="round" />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Dynamo (mana_sink): upward teal-gold energy spark burst */}
                  <Show when={fx().kind === "mana_spark"}>
                    {(() => {
                      const rise = () => easeOutCubic(t());
                      return (
                        <g>
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={lerp(CHAMBER_R, 42, rise())}
                            fill={PALETTE.mana}
                            fill-opacity={(1 - rise()) * 0.22}
                            stroke={PALETTE.mana}
                            stroke-width={lerp(3.2, 1.2, rise())}
                          />
                          <line x1={fx().x} y1={fx().y - 12} x2={fx().x} y2={fx().y - 26 - rise() * 18} stroke="#F59E0B" stroke-width={3} stroke-linecap="round" />
                          <line x1={fx().x - 10} y1={fx().y - 10} x2={fx().x - 16 - rise() * 8} y2={fx().y - 22 - rise() * 14} stroke={PALETTE.mana} stroke-width={2.4} stroke-linecap="round" />
                          <line x1={fx().x + 10} y1={fx().y - 10} x2={fx().x + 16 + rise() * 8} y2={fx().y - 22 - rise() * 14} stroke={PALETTE.mana} stroke-width={2.4} stroke-linecap="round" />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Momentum Rail boost: hot ignition ring + sleek copper speed-ticks racing along the track */}
                  <Show when={fx().kind === "momentum_boost"}>
                    {(() => {
                      const rise = () => easeOutCubic(t());
                      const angle = () => dirAngleDeg(fx().outDir ?? "N");
                      const streakHead = () => lerp(-18, 44, rise());
                      const streakTail = () => lerp(-38, 12, rise());
                      const boostStreak = () => fx().streak ?? 1;
                      const ringR = () => lerp(19, boostStreak() >= 3 ? 38 : 34, rise());
                      return (
                        <g>
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={ringR()}
                            fill="rgba(245, 158, 11, 0.14)"
                            fill-opacity={(1 - rise()) * 0.9}
                            stroke={boostStreak() >= 3 ? "#F59E0B" : "#EA580C"}
                            stroke-width={lerp(boostStreak() >= 3 ? 3.4 : 2.8, 0.9, rise())}
                            opacity={1 - rise()}
                          />
                          <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${angle()})`} opacity={1 - rise() * 0.88}>
                            <line x1={streakTail()} y1={-12} x2={streakHead()} y2={-12} stroke="#EA580C" stroke-width={2.4} stroke-linecap="round" />
                            <line x1={streakTail() + 6} y1={0} x2={streakHead() + 6} y2={0} stroke="#F59E0B" stroke-width={2.8} stroke-linecap="round" />
                            <line x1={streakTail()} y1={12} x2={streakHead()} y2={12} stroke="#EA580C" stroke-width={2.4} stroke-linecap="round" />
                          </g>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Momentum Coasting (»3→»2 or »2→»1): subtle cooling bronze-copper ring pulse distinct from hot boost */}
                  <Show when={fx().kind === "momentum_coast"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const outerR = () => lerp(21, 31, e());
                      const innerR = () => lerp(24.5, 20.5, e());
                      return (
                        <g pointer-events="none">
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={outerR()}
                            fill="none"
                            stroke="#C27B43"
                            stroke-width={lerp(2.4, 0.9, e())}
                            stroke-dasharray="6 4"
                            stroke-linecap="round"
                            opacity={(1 - e()) * 0.84}
                          />
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={innerR()}
                            fill="none"
                            stroke="#D97706"
                            stroke-width={1.25}
                            opacity={(1 - e()) * 0.5}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Momentum Expired (»1→0 or reset on merge): expanding broken copper ring + radial dissolve ticks + fading '-»' puff */}
                  <Show when={fx().kind === "momentum_expire"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const ringR = () => lerp(21, 35, e());
                      const segPeriod = () => (Math.PI * ringR()) / 2;
                      const dashLen = () => Math.max(2.5, lerp(16, 4.5, e()));
                      const gapLen = () => Math.max(4, segPeriod() - dashLen());
                      const tickR0 = () => lerp(22, 33, e());
                      const tickR1 = () => lerp(27, 36.5, e());
                      const puffY = () => fx().y - 16 - lerp(0, 10, e());
                      const puffOp = () => (1 - easeInOutQuad(clamp01((t() - 0.14) / 0.86))) * 0.94;
                      const diagAngles = [45, 135, 225, 315] as const;
                      return (
                        <g pointer-events="none">
                          {/* Expanding 4-arc broken copper ring that fractures and fades cleanly */}
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={ringR()}
                            fill="none"
                            stroke={PALETTE.momentum}
                            stroke-width={lerp(2.7, 0.9, e())}
                            stroke-dasharray={`${dashLen().toFixed(1)} ${gapLen().toFixed(1)}`}
                            stroke-dashoffset={(segPeriod() * 0.18).toFixed(1)}
                            stroke-linecap="round"
                            opacity={(1 - e()) * 0.92}
                          />
                          {/* 4 crisp diagonal radial copper dissolve ticks */}
                          <For each={diagAngles} keyed={(deg) => deg}>
                            {(deg) => {
                              const rad = () => (deg() * Math.PI) / 180;
                              return (
                                <line
                                  x1={(fx().x + Math.cos(rad()) * tickR0()).toFixed(1)}
                                  y1={(fx().y + Math.sin(rad()) * tickR0()).toFixed(1)}
                                  x2={(fx().x + Math.cos(rad()) * tickR1()).toFixed(1)}
                                  y2={(fx().y + Math.sin(rad()) * tickR1()).toFixed(1)}
                                  stroke="#B46934"
                                  stroke-width={lerp(2.0, 0.8, e())}
                                  stroke-linecap="round"
                                  opacity={(1 - e()) * 0.78}
                                />
                              );
                            }}
                          </For>
                          {/* Subtle dashed '-»' dissolve puff lifting cleanly out of the NE badge corner */}
                          <g transform={`translate(${(fx().x + 15).toFixed(1)}, ${puffY().toFixed(1)})`} opacity={puffOp()}>
                            <rect
                              x={-10.5}
                              y={-6.75}
                              width={21}
                              height={13.5}
                              rx={6.75}
                              fill={PALETTE.surface}
                              stroke={PALETTE.momentum}
                              stroke-width={1.25}
                              stroke-dasharray="3.2 2"
                            />
                            <text
                              x={0}
                              y={0.4}
                              text-anchor="middle"
                              dominant-baseline="central"
                              fill={PALETTE.momentum}
                              font-family="var(--font-mono)"
                              font-size="8.6"
                              font-weight={800}
                            >
                              -»
                            </text>
                          </g>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Sync Gate: BIG bilateral golden launch brackets + triple forward hydraulic speed-streaks propelling both orbs out in lockstep! */}
                  <Show when={fx().kind === "sync_snap"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const outAng = () => dirAngleDeg(fx().outDir ?? "N");
                      const bSpread = () => lerp(22, 43, e());
                      const launchHead = () => lerp(14, 54, e());
                      const launchTail = () => lerp(4, 30, e());
                      return (
                        <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${outAng()})`} opacity={1 - e()}>
                          {/* Bold bilateral golden launch brackets snapping outward */}
                          <polyline
                            points={`-15,${(-bSpread() + 5).toFixed(1)} 0,${(-bSpread()).toFixed(1)} 15,${(-bSpread() + 5).toFixed(1)}`}
                            fill="none"
                            stroke="#F59E0B"
                            stroke-width={3.8}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                          <polyline
                            points={`-15,${(bSpread() - 5).toFixed(1)} 0,${bSpread().toFixed(1)} 15,${(bSpread() - 5).toFixed(1)}`}
                            fill="none"
                            stroke="#F59E0B"
                            stroke-width={3.8}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                          {/* Triple forward hydraulic launch speed-streaks shooting out the output! */}
                          <line x1={launchTail()} y1={-10} x2={launchHead()} y2={-10} stroke="#F59E0B" stroke-width={3.4} stroke-linecap="round" />
                          <line x1={launchTail()} y1={10} x2={launchHead()} y2={10} stroke="#F59E0B" stroke-width={3.4} stroke-linecap="round" />
                          <line x1={launchTail() + 5} y1={0} x2={launchHead() + 6} y2={0} stroke="#FEF3C7" stroke-width={3} stroke-linecap="round" />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Skimmer (LAYER 6 — ABOVE ALL ORBS!): bright angled brass shear blade sweeping cleanly across the seam between main orb & peeling '1'-orb + golden spur sparks! */}
                  <Show when={fx().kind === "skim_tap"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const skimAng = () => dirAngleDeg(fx().dir ?? "E");
                      const dSkim = () => DIR_DELTA[fx().dir ?? "E"];
                      const dMain = () => DIR_DELTA[fx().outDir ?? "N"];
                      // Seam between departing main orb and peeling '1'-orb along skimDir
                      const seamX = () => fx().x + dSkim().dx * lerp(14, 24, e()) + dMain().dx * lerp(2, 12, e());
                      const seamY = () => fx().y + dSkim().dy * lerp(14, 24, e()) + dMain().dy * lerp(2, 12, e());
                      const sliceSweep = () => easeInOutQuad(clamp01(t() / 0.65));
                      const bladeRot = () => lerp(-36, 36, sliceSweep());
                      const bladeFade = () => 1 - clamp01((t() - 0.55) / 0.45);
                      const sp1 = () => lerp(16, 40, e());
                      const sp2 = () => lerp(22, 48, e());
                      return (
                        <g>
                          {/* Bright angled brass shear blade sweeping cleanly across the gap/seam (painted ABOVE orbs!) */}
                          <g
                            transform={`translate(${seamX().toFixed(1)}, ${seamY().toFixed(1)}) rotate(${skimAng()})`}
                            opacity={bladeFade()}
                          >
                            {/* Luminous golden cleave arc */}
                            <path
                              d={`M -4,-22 Q 11,0 -4,22`}
                              fill="none"
                              stroke="#FEF3C7"
                              stroke-width={lerp(5.5, 1.5, e())}
                              stroke-linecap="round"
                              opacity={1 - e() * 0.85}
                            />
                            <path
                              d={`M -4,-22 Q 11,0 -4,22`}
                              fill="none"
                              stroke="#F59E0B"
                              stroke-width={lerp(3.2, 1, e())}
                              stroke-linecap="round"
                              opacity={1 - e() * 0.85}
                            />
                            {/* Sweeping metallic brass shear chisel blade */}
                            <g transform={`rotate(${bladeRot().toFixed(1)})`}>
                              <polygon
                                points="-6,-18 4,-12 7,0 4,12 -6,18 -2,0"
                                fill="#F59E0B"
                                stroke="#FEF3C7"
                                stroke-width={1.4}
                                stroke-linejoin="round"
                              />
                              <line x1={-1} y1={-13} x2={3.5} y2={0} stroke="#FFFBEB" stroke-width={1.6} stroke-linecap="round" />
                              <line x1={-1} y1={13} x2={3.5} y2={0} stroke="#FFFBEB" stroke-width={1.6} stroke-linecap="round" />
                            </g>
                          </g>
                          {/* Crisp golden sparks & twin chevrons shooting cleanly down the side spur! */}
                          <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${skimAng()})`}>
                            <line x1={sp1() - 6} y1={-5} x2={sp1() + 6} y2={-9} stroke="#F59E0B" stroke-width={2.6} stroke-linecap="round" opacity={1 - e()} />
                            <line x1={sp1() - 6} y1={5} x2={sp1() + 6} y2={9} stroke="#F59E0B" stroke-width={2.6} stroke-linecap="round" opacity={1 - e()} />
                            <line x1={sp1() - 4} y1={0} x2={sp2()} y2={0} stroke="#FEF3C7" stroke-width={2.8} stroke-linecap="round" opacity={1 - e()} />
                            <polyline
                              points={`${(sp2() - 6).toFixed(1)},-7.5 ${sp2().toFixed(1)},0 ${(sp2() - 6).toFixed(1)},7.5`}
                              fill="none"
                              stroke="#F59E0B"
                              stroke-width={2.6}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              opacity={1 - e() * 0.85}
                            />
                          </g>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Capacitor absorbs: inward-drawing warm amber charge brackets */}
                  <Show when={fx().kind === "accumulate_charge"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const half = () => lerp(34, 22, e());
                      return (
                        <rect
                          x={fx().x - half()}
                          y={fx().y - half()}
                          width={half() * 2}
                          height={half() * 2}
                          rx={6}
                          fill="rgba(245, 166, 0, 0.16)"
                          stroke={PALETTE.orb}
                          stroke-width={2.6}
                          opacity={1 - e()}
                        />
                      );
                    })()}
                  </Show>

                  {/* Capacitor releases: crisp hydraulic amber-ochre discharge diamond + burst */}
                  <Show when={fx().kind === "accumulate_release"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const dia = () => lerp(16, 44, e());
                      return (
                        <g opacity={1 - e()}>
                          <polygon
                            points={`${fx().x},${fx().y - dia()} ${fx().x + dia()},${fx().y} ${fx().x},${fx().y + dia()} ${fx().x - dia()},${fx().y}`}
                            fill="rgba(245, 166, 0, 0.16)"
                            stroke={PALETTE.orb}
                            stroke-width={lerp(3.6, 1.2, e())}
                          />
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={lerp(16, 36, e())}
                            fill="none"
                            stroke={PALETTE.acc}
                            stroke-width={2}
                            stroke-dasharray="7 5"
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Sink chamber breech ignition flash */}
                  <Show when={fx().kind === "sink_flash"}>
                    {(() => {
                      const flashT = () => clamp01(t() / 0.55);
                      return (
                        <Show when={flashT() < 1}>
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={lerp(CHAMBER_R, 38, easeOutCubic(flashT()))}
                            fill={fx().accent ?? PALETTE.dmg}
                            fill-opacity={(1 - flashT()) * 0.28}
                            stroke={fx().accent ?? PALETTE.dmg}
                            stroke-width={lerp(3.2, 1.2, flashT())}
                            opacity={1 - flashT()}
                          />
                        </Show>
                      );
                    })()}
                  </Show>

                  {/* Spill: crisp amber blot + vermilion cross at leaking nozzle */}
                  <Show when={fx().kind === "spill"}>
                    <g>
                      <circle cx={fx().x} cy={fx().y} r={6 + easeOutCubic(t()) * 8} fill={PALETTE.orb} fill-opacity={0.35} stroke={PALETTE.dmg} stroke-width={2} />
                      <line x1={fx().x - 5} y1={fx().y - 5} x2={fx().x + 5} y2={fx().y + 5} stroke={PALETTE.dmg} stroke-width={2.2} stroke-linecap="round" />
                      <line x1={fx().x + 5} y1={fx().y - 5} x2={fx().x - 5} y2={fx().y + 5} stroke={PALETTE.dmg} stroke-width={2.2} stroke-linecap="round" />
                    </g>
                  </Show>

                  {/* Blocked: crisp ice-blue shock square against frozen sink */}
                  <Show when={fx().kind === "blocked"}>
                    <rect
                      x={fx().x - 24 - easeOutCubic(t()) * 6}
                      y={fx().y - 24 - easeOutCubic(t()) * 6}
                      width={48 + easeOutCubic(t()) * 12}
                      height={48 + easeOutCubic(t()) * 12}
                      rx={6}
                      fill="none"
                      stroke={PALETTE.ice}
                      stroke-width={2.5}
                    />
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Unmistakable Orb Clash Collision Impact Burst (decoupled ~620ms CSS burst — works at 1× & 2×!) */}
      <Show when={clashBursts().length > 0}>
        <g pointer-events="none">
          <For each={clashBursts()} keyed={(b) => b.id}>
            {(cb) => {
              const delayStyle = () => ({ "animation-delay": `${cb().delayMs}ms` });
              return (
                <g transform={`translate(${cb().x.toFixed(1)}, ${cb().y.toFixed(1)})`}>
                  {/* 1. Struck cell vermilion tile-outline flare */}
                  <g class="pcb-clash-frame" style={delayStyle()}>
                    <rect
                      x={-46}
                      y={-46}
                      width={92}
                      height={92}
                      rx={7}
                      fill="rgba(222, 59, 38, 0.24)"
                      stroke={PALETTE.dmg}
                      stroke-width={4}
                    />
                    <rect
                      x={-42}
                      y={-42}
                      width={84}
                      height={84}
                      rx={5}
                      fill="none"
                      stroke={PALETTE.orb}
                      stroke-width={1.6}
                      opacity={0.85}
                    />
                  </g>

                  {/* 2. Vermilion-amber radial flash rings */}
                  <g class="pcb-clash-ring-inner" style={delayStyle()}>
                    <circle
                      cx={0}
                      cy={0}
                      r={22}
                      fill="rgba(245, 166, 0, 0.44)"
                      stroke={PALETTE.orb}
                      stroke-width={3}
                    />
                  </g>
                  <g class="pcb-clash-ring-outer" style={delayStyle()}>
                    <circle
                      cx={0}
                      cy={0}
                      r={26}
                      fill="none"
                      stroke={PALETTE.dmg}
                      stroke-width={3.8}
                    />
                  </g>

                  {/* 3. 8 sharp electric spark shards (4 jagged vermilion lightning ticks + 4 cardinal amber darts) */}
                  <g class="pcb-clash-shards" style={delayStyle()}>
                    <For each={CLASH_LIGHTNING_DEGS} keyed={false}>
                      {(deg) => (
                        <g transform={`rotate(${deg()})`} stroke-linecap="round" stroke-linejoin="round" fill="none">
                          <polyline points="12,0 21,-4.6 29,3.8 43,0" stroke={PALETTE.slab} stroke-width={5.4} />
                          <polyline points="12,0 21,-4.6 29,3.8 43,0" stroke={PALETTE.dmg} stroke-width={2.8} />
                        </g>
                      )}
                    </For>
                    <For each={CLASH_DART_DEGS} keyed={false}>
                      {(deg) => (
                        <g transform={`rotate(${deg()})`}>
                          <polygon
                            points="15,-2.8 40,0 15,2.8 19,0"
                            fill={PALETTE.orb}
                            stroke={PALETTE.dmg}
                            stroke-width={1.2}
                            stroke-linejoin="round"
                          />
                        </g>
                      )}
                    </For>
                  </g>

                  {/* 4. Bold crossed cancellation glyph (✕) at collision center */}
                  <g class="pcb-clash-cross" style={delayStyle()} stroke-linecap="round">
                    <line x1={-15} y1={-15} x2={15} y2={15} stroke={PALETTE.slab} stroke-width={9.5} />
                    <line x1={15} y1={-15} x2={-15} y2={15} stroke={PALETTE.slab} stroke-width={9.5} />
                    <line x1={-15} y1={-15} x2={15} y2={15} stroke={PALETTE.ink} stroke-width={6.6} />
                    <line x1={15} y1={-15} x2={-15} y2={15} stroke={PALETTE.ink} stroke-width={6.6} />
                    <line x1={-15} y1={-15} x2={15} y2={15} stroke={PALETTE.dmg} stroke-width={3.8} />
                    <line x1={15} y1={-15} x2={-15} y2={15} stroke={PALETTE.dmg} stroke-width={3.8} />
                    <polygon points="0,-4.5 4.5,0 0,4.5 -4.5,0" fill="#FEF3C7" />
                  </g>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Causal Reactive Arc FX: Retaliation Counter-Arc (from Struck Front Edge) & Overflow Siphon (from Shield Barrier) */}
      <Show when={reactiveArcFx().length > 0}>
        <g pointer-events="none">
          <For each={reactiveArcFx()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              return (
                <Switch>
                  {/* RETALIATION CORE: Vermilion Counter-Arc sweeping from struck front edge → core! */}
                  <Match when={fx().kind === "retaliation_arc"}>
                    {(() => {
                      const arcSweep = () => easeInOutQuad(clamp01(t() / 0.44));
                      const arcTail = () => easeInOutQuad(clamp01((t() - 0.14) / 0.42));
                      const arcFade = () => 1 - clamp01((t() - 0.5) / 0.25);
                      const igniteT = () => clamp01((t() - 0.36) / 0.64);
                      const eIg = () => easeOutCubic(igniteT());
                      const boltPath = () =>
                        arcFade() > 0.01
                          ? buildEnergyBoltPath(fx().from, fx().ctrl, fx().to, arcTail(), arcSweep(), t(), 6.5, 14)
                          : "";
                      const headPt = () => quadBezierPoint(fx().from, fx().ctrl, fx().to, arcSweep());
                      const impactFade = () => 1 - clamp01((t() - 0.34) / 0.24);
                      const chevReach = () => lerp(22, 43, eIg());
                      return (
                        <g>
                          {/* Subtle curved vermilion trajectory guide */}
                          <Show when={arcFade() > 0.01}>
                            <path
                              d={fx().d}
                              fill="none"
                              stroke={PALETTE.dmg}
                              stroke-width={2.4}
                              stroke-dasharray="5 4"
                              stroke-opacity={0.34 * arcFade()}
                              stroke-linecap="round"
                            />
                            {/* Secondary feeder arcs if multiple columns dealt damage */}
                            <For each={fx().secondaryArcs ?? []} keyed={(sa) => sa.id}>
                              {(sa) => {
                                const sBolt = () =>
                                  buildEnergyBoltPath(sa().from, sa().ctrl, fx().to, arcTail(), arcSweep(), t() + 0.3, 4.5, 10);
                                return (
                                  <Show when={sBolt().length > 0}>
                                    <path
                                      d={sBolt()}
                                      fill="none"
                                      stroke={PALETTE.dmg}
                                      stroke-width={2.6}
                                      stroke-opacity={0.72 * arcFade()}
                                      stroke-linecap="round"
                                      stroke-linejoin="round"
                                    />
                                  </Show>
                                );
                              }}
                            </For>
                            {/* Luminous jagged vermilion counter-energy bolt */}
                            <Show when={boltPath().length > 0}>
                              <path
                                d={boltPath()}
                                fill="none"
                                stroke={PALETTE.dmg}
                                stroke-width={9.5}
                                stroke-opacity={0.28 * arcFade()}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                              <path
                                d={boltPath()}
                                fill="none"
                                stroke={PALETTE.dmg}
                                stroke-width={4}
                                stroke-opacity={arcFade()}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                              <path
                                d={boltPath()}
                                fill="none"
                                stroke="#FEF3C7"
                                stroke-width={1.7}
                                stroke-opacity={arcFade()}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                            </Show>
                            {/* Leading energy head spark */}
                            <Show when={t() <= 0.48}>
                              <polygon
                                points={`${headPt().x},${headPt().y - 8} ${headPt().x + 8},${headPt().y} ${headPt().x},${headPt().y + 8} ${headPt().x - 8},${headPt().y}`}
                                fill="#FEF3C7"
                                stroke={PALETTE.dmg}
                                stroke-width={2.2}
                              />
                            </Show>
                          </Show>

                          {/* Front-edge impact flare at struck column */}
                          <Show when={impactFade() > 0.02}>
                            <g opacity={impactFade()}>
                              <line
                                x1={Math.max(BOARD_PAD, fx().from.x - lerp(12, 46, easeOutCubic(clamp01(t() / 0.4))))}
                                y1={fx().from.y}
                                x2={Math.min(vb().width - BOARD_PAD, fx().from.x + lerp(12, 46, easeOutCubic(clamp01(t() / 0.4))))}
                                y2={fx().from.y}
                                stroke={PALETTE.dmg}
                                stroke-width={lerp(7, 2.5, clamp01(t() / 0.45))}
                                stroke-linecap="round"
                                stroke-opacity={0.75}
                              />
                            </g>
                          </Show>

                          {/* Core ignition [0.36..1.0]: 4 outward vermilion counter-chevrons */}
                          <Show when={igniteT() > 0}>
                            <g opacity={1 - clamp01((igniteT() - 0.55) / 0.45)}>
                              <circle
                                cx={fx().to.x}
                                cy={fx().to.y}
                                r={lerp(20, 38, eIg())}
                                fill="rgba(222, 59, 38, 0.16)"
                                stroke={PALETTE.dmg}
                                stroke-width={lerp(3.4, 1.1, eIg())}
                                opacity={1 - eIg()}
                              />
                              {/* 4 crisp outward-pointing vermilion counter-chevrons */}
                              <For each={CARDINAL_ANGLES} keyed={false}>
                                {(ang) => (
                                  <g
                                    transform={`translate(${fx().to.x.toFixed(1)}, ${fx().to.y.toFixed(1)}) rotate(${ang()})`}
                                    opacity={1 - eIg()}
                                  >
                                    <polyline
                                      points={`${(chevReach() - 7).toFixed(1)},-7.5 ${chevReach().toFixed(1)},0 ${(chevReach() - 7).toFixed(1)},7.5`}
                                      fill="none"
                                      stroke={PALETTE.dmg}
                                      stroke-width={3}
                                      stroke-linecap="round"
                                      stroke-linejoin="round"
                                    />
                                  </g>
                                )}
                              </For>
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Match>

                  {/* OVERFLOW CORE: Luminous Cobalt Siphon draining from Unused Shield Barrier → Core! */}
                  <Match when={fx().kind === "overflow_siphon"}>
                    {(() => {
                      const drainT = () => clamp01(t() / 0.45);
                      const arcFade = () => 1 - clamp01((t() - 0.5) / 0.25);
                      const spinT = () => clamp01((t() - 0.35) / 0.65);
                      const eSp = () => easeOutCubic(spinT());
                      const barrierSpan = () => lerp(14, 54, easeOutCubic(drainT()));
                      const spinDeg = () => spinT() * 210;
                      const arcR = () => lerp(24, 34, eSp());
                      return (
                        <g>
                          {/* Glowing cobalt flare along front-edge Shield Barrier + curved siphon ribbon & droplets [0..0.45] */}
                          <Show when={arcFade() > 0.01}>
                            <g opacity={arcFade()}>
                              {/* Shield barrier drain flare */}
                              <line
                                x1={Math.max(BOARD_PAD, fx().from.x - barrierSpan())}
                                y1={fx().from.y}
                                x2={Math.min(vb().width - BOARD_PAD, fx().from.x + barrierSpan())}
                                y2={fx().from.y}
                                stroke={PALETTE.shield}
                                stroke-width={lerp(9, 3, drainT())}
                                stroke-opacity={0.55}
                                stroke-linecap="round"
                              />
                              <polygon
                                points={`${fx().from.x},${fx().from.y - 6} ${fx().from.x + 8},${fx().from.y} ${fx().from.x},${fx().from.y + 6} ${fx().from.x - 8},${fx().from.y}`}
                                fill="#DBEAFE"
                                stroke={PALETTE.shield}
                                stroke-width={1.8}
                              />
                              {/* Luminous cobalt siphon ribbon */}
                              <path
                                d={fx().d}
                                fill="none"
                                stroke={PALETTE.shield}
                                stroke-width={8.5}
                                stroke-opacity={0.22}
                                stroke-linecap="round"
                              />
                              <path
                                d={fx().d}
                                fill="none"
                                stroke={PALETTE.shield}
                                stroke-width={3.4}
                                stroke-dasharray="9 6"
                                stroke-linecap="round"
                                class="pcb-cryo-ghost"
                              />
                              {/* 3 staggered luminous cobalt siphon droplets draining down the curve */}
                              <For each={OVERFLOW_DROPLET_DELAYS} keyed={false}>
                                {(delay) => {
                                  const u = () => easeInOutQuad(clamp01((t() - delay()) / 0.36));
                                  const visible = () => t() >= delay() && t() <= delay() + 0.38;
                                  const pt = () => quadBezierPoint(fx().from, fx().ctrl, fx().to, u());
                                  return (
                                    <Show when={visible()}>
                                      <g>
                                        <circle cx={pt().x} cy={pt().y} r={8.5} fill="#60A5FA" fill-opacity={0.38} />
                                        <circle cx={pt().x} cy={pt().y} r={4.8} fill="#DBEAFE" stroke={PALETTE.shield} stroke-width={1.8} />
                                      </g>
                                    </Show>
                                  );
                                }}
                              </For>
                            </g>
                          </Show>

                          {/* Core condensation [0.35..1.0]: twin spinning cobalt recycling arcs */}
                          <Show when={spinT() > 0}>
                            <g opacity={1 - clamp01((spinT() - 0.55) / 0.45)}>
                              <g transform={`translate(${fx().to.x.toFixed(1)}, ${fx().to.y.toFixed(1)}) rotate(${spinDeg().toFixed(1)})`} opacity={1 - eSp() * 0.8}>
                                {/* Recycling Arc 1 (0° → 120°) */}
                                <path
                                  d={buildCircularArcPath(0, 0, arcR(), -15, 115, false)}
                                  fill="none"
                                  stroke={PALETTE.shield}
                                  stroke-width={3.2}
                                  stroke-linecap="round"
                                />
                                <path
                                  d={buildCircularArcPath(0, 0, arcR(), -15, 115, false)}
                                  fill="none"
                                  stroke="#93C5FD"
                                  stroke-width={1.4}
                                  stroke-linecap="round"
                                />
                                {/* Recycling Arc 2 (165° → 295°) */}
                                <path
                                  d={buildCircularArcPath(0, 0, arcR(), 165, 295, false)}
                                  fill="none"
                                  stroke={PALETTE.shield}
                                  stroke-width={3.2}
                                  stroke-linecap="round"
                                />
                                <path
                                  d={buildCircularArcPath(0, 0, arcR(), 165, 295, false)}
                                  fill="none"
                                  stroke="#93C5FD"
                                  stroke-width={1.4}
                                  stroke-linecap="round"
                                />
                              </g>
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Match>
                </Switch>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Resonator True Harmonic Standing-Wave FX: ONLY on wing(s) that ACTUALLY have an orb! */}
      <Show when={resonatorWaveFx().length > 0}>
        <g pointer-events="none">
          <For each={resonatorWaveFx()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const env = () => Math.sin(t() * Math.PI);
              const osc = () => Math.sin(t() * Math.PI * 10);
              const pulseU = () => easeInOutQuad(clamp01(t() / 0.45));
              const bloomT = () => clamp01((t() - 0.3) / 0.7);
              const eBl = () => easeOutCubic(bloomT());
              return (
                <g>
                  {/* Animated sinusoidal standing waves + inward golden induction pulses ONLY on occupied wing(s)! */}
                  <For each={fx().wings} keyed={(w) => w.key}>
                    {(wing) => {
                      const fromPt = () => {
                        const dx = fx().cx - wing().wx;
                        const dy = fx().cy - wing().wy;
                        const len = Math.hypot(dx, dy) || 1;
                        return { x: wing().wx + (dx / len) * 14, y: wing().wy + (dy / len) * 14 };
                      };
                      const toPt = () => {
                        const dx = fx().cx - wing().wx;
                        const dy = fx().cy - wing().wy;
                        const len = Math.hypot(dx, dy) || 1;
                        return { x: fx().cx - (dx / len) * 20, y: fx().cy - (dy / len) * 20 };
                      };
                      const wavePrimary = () => buildStandingWavePath(fromPt(), toPt(), 11 * env() * osc(), 3, 22);
                      const waveCounter = () => buildStandingWavePath(fromPt(), toPt(), -8.5 * env() * osc(), 3, 22);
                      const pulseX = () => lerp(wing().wx, fx().cx, pulseU());
                      const pulseY = () => lerp(wing().wy, fx().cy, pulseU());
                      return (
                        <Show when={wing().hasOrb}>
                          <g>
                            {/* Primary & counter-phase standing wave oscillations along copper bridge */}
                            <path
                              d={wavePrimary()}
                              fill="none"
                              stroke="#F59E0B"
                              stroke-width={3.2}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              opacity={env() * 0.95}
                            />
                            <path
                              d={waveCounter()}
                              fill="none"
                              stroke="#FDE68A"
                              stroke-width={2}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              opacity={env() * 0.85}
                            />
                            {/* Contributing wing orb harmonic shimmer ring + inward golden induction pulse [0..0.45] */}
                            <circle
                              cx={wing().wx}
                              cy={wing().wy}
                              r={lerp(20, 31, env())}
                              fill="rgba(245, 166, 0, 0.14)"
                              stroke="#F59E0B"
                              stroke-width={2.6}
                              opacity={env() * 0.9}
                            />
                            <Show when={t() <= 0.48}>
                              <g opacity={1 - clamp01((t() - 0.36) / 0.12)}>
                                <circle cx={pulseX()} cy={pulseY()} r={10} fill="#FDE68A" fill-opacity={0.45} />
                                <circle cx={pulseX()} cy={pulseY()} r={5.2} fill="#F59E0B" stroke={PALETTE.slab} stroke-width={1.5} />
                              </g>
                            </Show>
                          </g>
                        </Show>
                      );
                    }}
                  </For>

                  {/* Center Core Harmonic Bloom [0.30..1.0]: twin elliptical wave-rings */}
                  <Show when={bloomT() > 0}>
                    <g
                      transform={`translate(${fx().cx.toFixed(1)}, ${fx().cy.toFixed(1)}) rotate(${fx().axisAngleDeg.toFixed(1)})`}
                      opacity={1 - eBl()}
                    >
                      <ellipse
                        cx={0}
                        cy={0}
                        rx={lerp(22, 48, eBl())}
                        ry={lerp(15, 32, eBl())}
                        fill="rgba(245, 158, 11, 0.14)"
                        stroke="#F59E0B"
                        stroke-width={lerp(3.4, 1.1, eBl())}
                      />
                      <ellipse
                        cx={0}
                        cy={0}
                        rx={lerp(14, 34, eBl())}
                        ry={lerp(10, 22, eBl())}
                        fill="none"
                        stroke="#FDE68A"
                        stroke-width={2.2}
                      />
                    </g>
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Direct Causal Beams: Shield Sink -> Barrier (`shields`) & Cryo Rail -> Bus -> Target (`offense_*`) */}
      <Show when={causalBeamsFx().length > 0}>
        <g pointer-events="none">
          <For each={causalBeamsFx()} keyed={(beam) => beam.id}>
            {(beam) => {
              const bx = () => beam().x;
              const by = () => beam().y;
              const op = () => beam().opacity;
              return (
                <g opacity={op()}>
                  <Show when={beam().kind === "shield_beam"}>
                    {(() => {
                      const targetY = () => shieldBarrierY();
                      const headY = () => lerp(by(), targetY(), beam().sweepT);
                      const ft = () => beam().flareT;
                      const flareSpan = () => lerp(14, 62, easeOutCubic(ft()));
                      const flareDiamond = () => lerp(7, 14, easeOutCubic(ft()));
                      const flareOp = () => (ft() > 0 ? 1 - clamp01((ft() - 0.55) / 0.45) : 0);
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.shield}
                            stroke-width={10}
                            stroke-opacity={0.28}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.shield}
                            stroke-width={4.2}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.5}
                            stroke-linecap="round"
                          />
                          <Show when={flareOp() > 0.01}>
                            <g opacity={flareOp()}>
                              <line
                                x1={Math.max(BOARD_PAD, bx() - flareSpan())}
                                y1={targetY()}
                                x2={Math.min(vb().width - BOARD_PAD, bx() + flareSpan())}
                                y2={targetY()}
                                stroke={PALETTE.shield}
                                stroke-width={lerp(10, 4, easeOutCubic(ft()))}
                                stroke-opacity={0.48}
                                stroke-linecap="round"
                              />
                              <polygon
                                points={`${bx()},${targetY() - flareDiamond()} ${bx() + flareDiamond() * 1.45},${targetY()} ${bx()},${targetY() + flareDiamond()} ${bx() - flareDiamond() * 1.45},${targetY()}`}
                                fill={PALETTE.slab}
                                stroke={PALETTE.shield}
                                stroke-width={2}
                              />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Outgoing Rail Cannon Vermilion Lance sweeping cleanly from firing cannon to `boardEdgeY()` (into EngagementBus!) */}
                  <Show when={beam().kind === "damage_out"}>
                    {(() => {
                      const edgeY = () => boardEdgeY();
                      const headY = () => lerp(by(), edgeY(), beam().sweepT);
                      const muzzleR = () => lerp(16, 28, easeOutCubic(beam().sweepT));
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.dmg}
                            stroke-width={10}
                            stroke-opacity={0.28}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.dmg}
                            stroke-width={4.2}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.6}
                            stroke-linecap="round"
                          />
                          <circle
                            cx={bx()}
                            cy={by()}
                            r={muzzleR()}
                            fill="none"
                            stroke={PALETTE.dmg}
                            stroke-width={2.4}
                            opacity={1 - clamp01(beam().flareT)}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  <Show when={beam().kind === "cryo_out"}>
                    {(() => {
                      const edgeY = () => boardEdgeY();
                      const headY = () => lerp(by(), edgeY(), beam().sweepT);
                      const muzzleR = () => lerp(16, 26, easeOutCubic(beam().sweepT));
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.ice}
                            stroke-width={9}
                            stroke-opacity={0.32}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slow}
                            stroke-width={3.8}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.4}
                            stroke-linecap="round"
                          />
                          <circle
                            cx={bx()}
                            cy={by()}
                            r={muzzleR()}
                            fill="none"
                            stroke={PALETTE.slow}
                            stroke-width={2.2}
                            opacity={1 - clamp01(beam().flareT)}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Incoming Piercing Cryo Beam: ONE continuous column lance locking ice brackets onto EVERY struck tile,
                      sweeping off the far back edge when piercedThrough OR deflecting cleanly off Armor's front plate! */}
                  <Show when={beam().kind === "cryo_in"}>
                    {(() => {
                      const entryY = () => boardEdgeY();
                      const endY = () => beam().endY ?? by();
                      const dirSign = () => (props.side === "player" ? 1 : -1);
                      const headY = () => lerp(entryY(), endY(), beam().sweepT);
                      const pierced = () => Boolean(beam().piercedThrough);
                      const stopped = () => Boolean(beam().stoppedByArmor);
                      const tailY = () =>
                        pierced() ? lerp(entryY(), endY(), easeInOutQuad(beam().flareT) * 0.42) : entryY();
                      const headWisp = () =>
                        pierced() ? 1 - clamp01((beam().sweepT - 0.78) / 0.22) * 0.3 : 1;
                      const armorFt = () => beam().flareT;
                      const sparkSpread = () => lerp(14, 42, easeOutCubic(armorFt()));
                      const sparkRise = () => lerp(2, 16, easeOutCubic(armorFt()));
                      const sparkFade = () => clamp01(1 - armorFt() * 0.9);
                      const targets = () => beam().targets ?? [];
                      return (
                        <g>
                          {/* Soft violet-ice outer beam halo */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.ice}
                            stroke-width={9.5}
                            stroke-opacity={0.32 * headWisp()}
                            stroke-linecap="round"
                          />
                          {/* Crisp violet core lance */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slow}
                            stroke-width={3.8}
                            stroke-linecap="round"
                          />
                          {/* Bright crystalline white filament */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.45}
                            stroke-opacity={0.9 * headWisp()}
                            stroke-linecap="round"
                          />

                          {/* Pierced-through travelling crystalline spearhead sailing cleanly off the far back edge */}
                          <Show when={pierced()}>
                            <polygon
                              points={`${bx()},${headY() + dirSign() * 11} ${bx() + 5.5},${headY() - dirSign() * 3} ${bx()},${headY() + dirSign() * 1} ${bx() - 5.5},${headY() - dirSign() * 3}`}
                              fill={PALETTE.slow}
                              stroke={PALETTE.slab}
                              stroke-width={1}
                              stroke-linejoin="round"
                              opacity={0.94 * headWisp()}
                            />
                          </Show>

                          {/* Sequential per-tile ice burst + locking corner brackets on EVERY struck tile */}
                          <For each={targets()} keyed={(t) => t.key}>
                            {(tgt) => {
                              const ft = () => tgt().flareT;
                              const burstSize = () => lerp(13, 32, easeOutCubic(ft()));
                              const bracketOffset = () => lerp(34, 22, easeOutBack(clamp01(ft() / 0.55)));
                              return (
                                <Show when={ft() > 0}>
                                  <g>
                                    <polygon
                                      points={`${tgt().x},${tgt().y - burstSize()} ${tgt().x + burstSize()},${tgt().y} ${tgt().x},${tgt().y + burstSize()} ${tgt().x - burstSize()},${tgt().y}`}
                                      fill={PALETTE.ice}
                                      fill-opacity={(1 - ft()) * 0.34}
                                      stroke={PALETTE.slow}
                                      stroke-width={2.1}
                                      opacity={1 - ft() * 0.85}
                                    />
                                    <g
                                      stroke={PALETTE.ice}
                                      stroke-width={2.8}
                                      stroke-linecap="round"
                                      stroke-linejoin="round"
                                      fill="none"
                                    >
                                      <For each={CRYO_LOCK_CORNERS} keyed={(cn) => cn.key}>
                                        {(cn) => {
                                          const cxp = () => tgt().x + cn().sx * bracketOffset();
                                          const cyp = () => tgt().y + cn().sy * bracketOffset();
                                          const arm = 9;
                                          return (
                                            <polyline
                                              points={`${cxp() - cn().sx * arm},${cyp()} ${cxp()},${cyp()} ${cxp()},${cyp() - cn().sy * arm}`}
                                            />
                                          );
                                        }}
                                      </For>
                                    </g>
                                  </g>
                                </Show>
                              );
                            }}
                          </For>

                          {/* Armor Deflection Shield Glint & Lateral Frost Sparks on the stopping Armor cell's front face! */}
                          <Show when={stopped() && armorFt() > 0}>
                            <g opacity={sparkFade()}>
                              {/* Luminous arched deflection barrier spanning the Armor tile's front edge */}
                              <path
                                d={`M ${(bx() - 36).toFixed(1)} ${(endY() + dirSign() * 5).toFixed(1)} Q ${bx().toFixed(1)} ${(endY() - dirSign() * 7).toFixed(1)} ${(bx() + 36).toFixed(1)} ${(endY() + dirSign() * 5).toFixed(1)}`}
                                fill="none"
                                stroke={PALETTE.ice}
                                stroke-width={7.5}
                                stroke-opacity={0.42}
                                stroke-linecap="round"
                              />
                              <path
                                d={`M ${(bx() - 34).toFixed(1)} ${(endY() + dirSign() * 4).toFixed(1)} Q ${bx().toFixed(1)} ${(endY() - dirSign() * 6).toFixed(1)} ${(bx() + 34).toFixed(1)} ${(endY() + dirSign() * 4).toFixed(1)}`}
                                fill="none"
                                stroke="#1E293B"
                                stroke-width={3.6}
                                stroke-linecap="round"
                              />
                              <path
                                d={`M ${(bx() - 32).toFixed(1)} ${(endY() + dirSign() * 3.5).toFixed(1)} Q ${bx().toFixed(1)} ${(endY() - dirSign() * 5.5).toFixed(1)} ${(bx() + 32).toFixed(1)} ${(endY() + dirSign() * 3.5).toFixed(1)}`}
                                fill="none"
                                stroke={PALETTE.slab}
                                stroke-width={1.7}
                                stroke-linecap="round"
                              />
                              {/* Bilateral frost-deflection sparks glancing cleanly off the Armor plate */}
                              <line
                                x1={bx() - 8}
                                y1={endY() - dirSign() * 2}
                                x2={bx() - sparkSpread()}
                                y2={endY() - dirSign() * sparkRise()}
                                stroke={PALETTE.ice}
                                stroke-width={2.6}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() + 8}
                                y1={endY() - dirSign() * 2}
                                x2={bx() + sparkSpread()}
                                y2={endY() - dirSign() * sparkRise()}
                                stroke={PALETTE.ice}
                                stroke-width={2.6}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() - 12}
                                y1={endY() - dirSign() * 1}
                                x2={bx() - sparkSpread() * 0.78}
                                y2={endY() - dirSign() * (sparkRise() * 1.45)}
                                stroke={PALETTE.slab}
                                stroke-width={1.5}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() + 12}
                                y1={endY() - dirSign() * 1}
                                x2={bx() + sparkSpread() * 0.78}
                                y2={endY() - dirSign() * (sparkRise() * 1.45)}
                                stroke={PALETTE.slab}
                                stroke-width={1.5}
                                stroke-linecap="round"
                              />
                              {/* Crisp crystalline shield glint star right at the impact point */}
                              <polygon
                                points={`${bx()},${endY() - 10} ${bx() + 3.2},${endY() - 3.2} ${bx() + 10},${endY()} ${bx() + 3.2},${endY() + 3.2} ${bx()},${endY() + 10} ${bx() - 3.2},${endY() + 3.2} ${bx() - 10},${endY()} ${bx() - 3.2},${endY() - 3.2}`}
                                fill={PALETTE.slab}
                                stroke={PALETTE.ice}
                                stroke-width={1.2}
                              />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Cryo Miss Pass-Through: sweeps ALL THE WAY across empty column & cleanly off far back edge — ZERO impact flare! */}
                  <Show when={beam().kind === "cryo_miss_pass"}>
                    {(() => {
                      const entryY = () => boardEdgeY();
                      const exitY = () => (props.side === "player" ? vb().height + 18 : -18);
                      const dirSign = () => (props.side === "player" ? 1 : -1);
                      const headY = () => lerp(entryY(), exitY(), beam().sweepT);
                      const tailY = () => lerp(entryY(), exitY(), easeInOutQuad(beam().flareT) * 0.58);
                      const gradId = () => `${idPrefix()}-${beam().id}-pass`;
                      const headWisp = () => 1 - clamp01((beam().sweepT - 0.72) / 0.28) * 0.35;
                      return (
                        <g>
                          <defs>
                            <linearGradient
                              id={gradId()}
                              gradientUnits="userSpaceOnUse"
                              x1={bx()}
                              y1={tailY()}
                              x2={bx()}
                              y2={headY()}
                            >
                              <stop offset="0%" stop-color={PALETTE.slow} stop-opacity={0.28} />
                              <stop offset="52%" stop-color={PALETTE.slow} stop-opacity={0.94} />
                              <stop offset="88%" stop-color={PALETTE.ice} stop-opacity={0.85} />
                              <stop offset="100%" stop-color={PALETTE.ice} stop-opacity={0.45} />
                            </linearGradient>
                          </defs>
                          {/* Soft wispy violet-ice outer trail */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.ice}
                            stroke-width={8.5}
                            stroke-opacity={0.24 * headWisp()}
                            stroke-linecap="round"
                          />
                          {/* Tapered fading violet-ice beam */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={`url(#${gradId()})`}
                            stroke-width={3.6}
                            stroke-linecap="round"
                          />
                          {/* Bright crystalline inner filament */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.3}
                            stroke-opacity={0.72 * headWisp()}
                            stroke-linecap="round"
                          />
                          {/* Sleek travelling spearhead tip sailing past the far back edge (NO impact flare!) */}
                          <polygon
                            points={`${bx()},${headY() + dirSign() * 11} ${bx() + 5.2},${headY() - dirSign() * 3} ${bx()},${headY() + dirSign() * 1} ${bx() - 5.2},${headY() - dirSign() * 3}`}
                            fill={PALETTE.slow}
                            stroke={PALETTE.slab}
                            stroke-width={1}
                            stroke-linejoin="round"
                            opacity={0.92 * headWisp()}
                          />
                        </g>
                      );
                    })()}
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Impact FX: Shield Plate Wave (`shields`) */}
      <Show when={impactFxItems().length > 0}>
        <g pointer-events="none">
          <For each={impactFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const fade = () => 1 - clamp01((t() - 0.65) / 0.35);
              return (
                <g opacity={fade()}>
                  <Show when={fx().kind === "shield"}>
                    <rect
                      x={fx().x - 26 - easeOutCubic(t()) * 14}
                      y={fx().y - 26 - easeOutCubic(t()) * 14}
                      width={52 + easeOutCubic(t()) * 28}
                      height={52 + easeOutCubic(t()) * 28}
                      rx={8}
                      fill="rgba(36, 86, 214, 0.12)"
                      stroke={PALETTE.shield}
                      stroke-width={2.6}
                    />
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Shift FX: Expanding Corner Reticle Brackets, Violet-Amber Schematic Halo, Flip Arrows & Rotation Arc */}
      <Show when={shiftFxItems().length > 0}>
        <g pointer-events="none">
          <For each={shiftFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              const pad = () => fx().reticlePad;
              const rx0 = () => Math.max(2, fx().bbox.x - pad());
              const ry0 = () => Math.max(2, fx().bbox.y - pad());
              const rx1 = () => Math.min(vb().width - 2, fx().bbox.x + fx().bbox.width + pad());
              const ry1 = () => Math.min(vb().height - 2, fx().bbox.y + fx().bbox.height + pad());
              const arm = 18;
              const badgeW = () => Math.max(48, fx().badgeText.length * 6.4 + 14);
              const badgeX = () => Math.min(Math.max(4, rx1() - badgeW()), vb().width - badgeW() - 4);
              const badgeY = () => (ry0() - 10 < 4 ? Math.min(vb().height - 20, ry1() - 8) : ry0() - 10);
              return (
                <g>
                  {/* Pulsing violet-amber schematic halo around the shifting rival polyomino */}
                  <Show when={fx().rewireOp > 0.01 && fx().slabPath}>
                    <g opacity={fx().rewireOp}>
                      <path
                        d={fx().slabPath!}
                        fill="#F59E0B"
                        fill-opacity={lerp(0.05, 0.14, fx().pulse)}
                        stroke="#F59E0B"
                        stroke-width={lerp(6, 10.5, fx().pulse)}
                        stroke-linejoin="round"
                        stroke-opacity={lerp(0.36, 0.68, fx().pulse)}
                      />
                      <path
                        d={fx().slabPath!}
                        fill="none"
                        stroke={PALETTE.slow}
                        stroke-width={3}
                        stroke-linejoin="round"
                        opacity={0.95}
                      />
                    </g>
                  </Show>

                  {/* Expanding / Locking 4-Corner Reticle Brackets (┏ ┓ ┗ ┛) around full polyomino bbox */}
                  <Show when={fx().rewireOp > 0.01}>
                    <g opacity={fx().rewireOp}>
                      {/* Bone-white cutout backing for razor-sharp figure-ground contrast */}
                      <g
                        fill="none"
                        stroke={PALETTE.slab}
                        stroke-width={6}
                        stroke-linecap="square"
                        stroke-linejoin="miter"
                        opacity={0.9}
                      >
                        <path d={`M ${rx0().toFixed(1)} ${(ry0() + arm).toFixed(1)} L ${rx0().toFixed(1)} ${ry0().toFixed(1)} L ${(rx0() + arm).toFixed(1)} ${ry0().toFixed(1)}`} />
                        <path d={`M ${(rx1() - arm).toFixed(1)} ${ry0().toFixed(1)} L ${rx1().toFixed(1)} ${ry0().toFixed(1)} L ${rx1().toFixed(1)} ${(ry0() + arm).toFixed(1)}`} />
                        <path d={`M ${rx1().toFixed(1)} ${(ry1() - arm).toFixed(1)} L ${rx1().toFixed(1)} ${ry1().toFixed(1)} L ${(rx1() - arm).toFixed(1)} ${ry1().toFixed(1)}`} />
                        <path d={`M ${(rx0() + arm).toFixed(1)} ${ry1().toFixed(1)} L ${rx0().toFixed(1)} ${ry1().toFixed(1)} L ${rx0().toFixed(1)} ${(ry1() - arm).toFixed(1)}`} />
                      </g>
                      {/* Bold Braun violet + amber locking reticle brackets */}
                      <g
                        fill="none"
                        stroke={PALETTE.slow}
                        stroke-width={3.2}
                        stroke-linecap="square"
                        stroke-linejoin="miter"
                      >
                        <path d={`M ${rx0().toFixed(1)} ${(ry0() + arm).toFixed(1)} L ${rx0().toFixed(1)} ${ry0().toFixed(1)} L ${(rx0() + arm).toFixed(1)} ${ry0().toFixed(1)}`} />
                        <path d={`M ${(rx1() - arm).toFixed(1)} ${ry0().toFixed(1)} L ${rx1().toFixed(1)} ${ry0().toFixed(1)} L ${rx1().toFixed(1)} ${(ry0() + arm).toFixed(1)}`} />
                        <path d={`M ${rx1().toFixed(1)} ${(ry1() - arm).toFixed(1)} L ${rx1().toFixed(1)} ${ry1().toFixed(1)} L ${(rx1() - arm).toFixed(1)} ${ry1().toFixed(1)}`} />
                        <path d={`M ${(rx0() + arm).toFixed(1)} ${ry1().toFixed(1)} L ${rx0().toFixed(1)} ${ry1().toFixed(1)} L ${rx0().toFixed(1)} ${(ry1() - arm).toFixed(1)}`} />
                      </g>
                      {/* Warm amber corner detent nodes */}
                      <circle cx={rx0()} cy={ry0()} r={2.8} fill="#F59E0B" stroke="#231F2C" stroke-width={0.9} />
                      <circle cx={rx1()} cy={ry0()} r={2.8} fill="#F59E0B" stroke="#231F2C" stroke-width={0.9} />
                      <circle cx={rx1()} cy={ry1()} r={2.8} fill="#F59E0B" stroke="#231F2C" stroke-width={0.9} />
                      <circle cx={rx0()} cy={ry1()} r={2.8} fill="#F59E0B" stroke="#231F2C" stroke-width={0.9} />
                    </g>
                  </Show>

                  <Switch>
                    {/* Tile Rotation & Horizontal Mirror-Flip Cues */}
                    <Match when={fx().kind === "rotate"}>
                      {(() => {
                        const arcR = 72;
                        const startDeg = () => fx().arcStartDeg ?? 180;
                        const endDeg = () => fx().arcEndDeg ?? 90;
                        const ccw = () => Boolean(fx().arcCcw);
                        const headDeg = () => {
                          const cur = fx().arcCurrentDeg ?? endDeg();
                          const s = startDeg();
                          // Ensure a crisp minimum 16° visible arc span even near start of turn
                          if (Math.abs(cur - s) < 16) return s + (ccw() ? -16 : 16);
                          return cur;
                        };
                        const guidePath = () => buildCircularArcPath(fx().x, fx().y, arcR, startDeg(), endDeg(), ccw());
                        const activePath = () => buildCircularArcPath(fx().x, fx().y, arcR, startDeg(), headDeg(), ccw());
                        const headPos = () => {
                          const rad = (headDeg() * Math.PI) / 180;
                          return {
                            x: fx().x + arcR * Math.cos(rad),
                            y: fx().y + arcR * Math.sin(rad),
                            tangentDeg: headDeg() + (ccw() ? -90 : 90),
                          };
                        };
                        return (
                          <Show when={fx().fadeOp > 0.01}>
                            <g opacity={fx().fadeOp}>
                              {/* Pure / combined rotation sweep arc (only when rotation actually changed) */}
                              <Show when={fx().hasRotation}>
                                {/* Subtle dashed full-sweep guide arc */}
                                <path
                                  d={guidePath()}
                                  fill="none"
                                  stroke={PALETTE.ink2}
                                  stroke-width={1.6}
                                  stroke-dasharray="4 3.5"
                                  stroke-linecap="round"
                                  opacity={0.42}
                                />
                                {/* Crisp bone-white halo beneath directional sweep arc */}
                                <path
                                  d={activePath()}
                                  fill="none"
                                  stroke={PALETTE.slab}
                                  stroke-width={5.4}
                                  stroke-linecap="round"
                                  opacity={0.85}
                                />
                                {/* Bold Braun ink directional rotation arc */}
                                <path
                                  d={activePath()}
                                  fill="none"
                                  stroke={PALETTE.ink}
                                  stroke-width={2.6}
                                  stroke-linecap="round"
                                />
                                {/* Razor-sharp directional arrowhead tangent to leading end of turn */}
                                <polygon
                                  points="-5.5,-4.4 6,0 -5.5,4.4 -2.8,0"
                                  fill={PALETTE.ink}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.1}
                                  stroke-linejoin="round"
                                  transform={`translate(${headPos().x.toFixed(1)}, ${headPos().y.toFixed(1)}) rotate(${headPos().tangentDeg.toFixed(1)})`}
                                />
                              </Show>

                              {/* Crisp horizontal mirror-flip cue (`⇄`) when rival flips a tile */}
                              <Show when={fx().isFlip}>
                                <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)})`}>
                                  <line
                                    x1={-22}
                                    y1={0}
                                    x2={22}
                                    y2={0}
                                    stroke={PALETTE.slab}
                                    stroke-width={5.4}
                                    stroke-linecap="round"
                                    opacity={0.88}
                                  />
                                  <line
                                    x1={-22}
                                    y1={0}
                                    x2={22}
                                    y2={0}
                                    stroke={PALETTE.slow}
                                    stroke-width={2.6}
                                    stroke-linecap="round"
                                  />
                                  <polygon
                                    points="-28,0 -18,-5.2 -20.5,0 -18,5.2"
                                    fill={PALETTE.slow}
                                    stroke={PALETTE.slab}
                                    stroke-width={1.1}
                                    stroke-linejoin="round"
                                  />
                                  <polygon
                                    points="28,0 18,-5.2 20.5,0 18,5.2"
                                    fill={PALETTE.slow}
                                    stroke={PALETTE.slab}
                                    stroke-width={1.1}
                                    stroke-linejoin="round"
                                  />
                                </g>
                              </Show>
                            </g>
                          </Show>
                        );
                      })()}
                    </Match>

                    {/* Newly Placed / Upgraded Module: crisp subtle mechanical settle halo tracing its exact slab */}
                    <Match when={fx().kind === "place" || fx().kind === "upgrade"}>
                      {(() => {
                        const s = () => lerp(1.0, 1.055, easeOutCubic(fx().ringT));
                        const sw = () => lerp(4.6, 1.2, easeOutCubic(fx().ringT));
                        return (
                          <Show when={fx().fadeOp > 0.01 && fx().slabPath}>
                            <path
                              d={fx().slabPath!}
                              fill="none"
                              stroke={PALETTE.ink}
                              stroke-width={sw()}
                              stroke-linejoin="round"
                              opacity={fx().fadeOp}
                              transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) scale(${s().toFixed(4)}) translate(${(-fx().x).toFixed(1)}, ${(-fx().y).toFixed(1)})`}
                            />
                          </Show>
                        );
                      })()}
                    </Match>

                    {/* Standalone removal: quiet fading ring */}
                    <Match when={fx().kind === "remove"}>
                      <Show when={fx().fadeOp > 0.01}>
                        <circle
                          cx={fx().x}
                          cy={fx().y}
                          r={lerp(24, 52, easeOutCubic(fx().ringT))}
                          fill="none"
                          stroke={PALETTE.ink2}
                          stroke-width={2}
                          stroke-dasharray="5 4"
                          opacity={fx().fadeOp}
                        />
                      </Show>
                    </Match>
                  </Switch>

                  {/* Crisp compact reticle action tag (＋ NEW / ＋ SWAP / ⇄ FLIP / ↻ TURN) */}
                  <Show when={fx().rewireOp > 0.02}>
                    <g opacity={fx().rewireOp}>
                      <rect
                        x={badgeX()}
                        y={badgeY()}
                        width={badgeW()}
                        height={18}
                        rx={3.5}
                        fill="#231F2C"
                        stroke="#F59E0B"
                        stroke-width={1.4}
                      />
                      <text
                        x={badgeX() + badgeW() / 2}
                        y={badgeY() + 9.4}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-mono)"
                        font-size="9"
                        font-weight={800}
                        letter-spacing="0.04em"
                      >
                        {fx().badgeText}
                      </text>
                    </g>
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 6B: Unified Front-Edge Cobalt Shield Barrier
          - Preview (planning & `flow` before `shields`): ALWAYS crisp DASHED cobalt barrier on BOTH boards!
          - Live (`shields` onward): seamlessly solidifies into BOLD SOLID chamfered cobalt armor plate on BOTH boards (even if unused!), flashing on block!
         ===================================================================== */}
      <Show when={props.shieldBanner}>
        {(banner) => {
          const isContested = () => banner().blocked > 0 || banner().incomingRaw > 0;
          const isLive = () => banner().mode === "live";
          const cx = () => vb().width / 2;
          const by = () => shieldBarrierY();
          const barW = () => vb().width - BOARD_PAD * 2;
          const barX0 = () => cx() - barW() / 2;
          const barX1 = () => cx() + barW() / 2;
          const barH = 5.5;
          const chamfer = 3.5;
          const solidPlatePath = () =>
            `M ${(barX0() + chamfer).toFixed(1)} ${(by() - barH / 2).toFixed(1)} ` +
            `L ${(barX1() - chamfer).toFixed(1)} ${(by() - barH / 2).toFixed(1)} ` +
            `L ${barX1().toFixed(1)} ${by().toFixed(1)} ` +
            `L ${(barX1() - chamfer).toFixed(1)} ${(by() + barH / 2).toFixed(1)} ` +
            `L ${(barX0() + chamfer).toFixed(1)} ${(by() + barH / 2).toFixed(1)} ` +
            `L ${barX0().toFixed(1)} ${by().toFixed(1)} Z`;

          const outSign = () => (props.side === "player" ? -1 : 1);
          const spInfo = () => liveShieldPhaseInfo();
          const inShift = () => Boolean(animNow()?.hasShift && animNow()?.phase === "shift");
          const shiftFade = () => (inShift() ? 1 - clamp01(shiftProgress() / 0.28) : 1);
          const solidT = () => (isLive() ? spInfo().solidT : 0);

          const groupOpacity = () => {
            if (!isLive()) return 1;
            const info = spInfo();
            if (!isContested() && info.unusedFadeT > 0) {
              return lerp(1, 0.22, easeOutCubic(info.unusedFadeT)) * shiftFade();
            }
            return shiftFade();
          };

          const previewLabelText = () => {
            const b = banner();
            return isContested() ? `⛨ ${b.amount}` : `⛨ ${b.amount} ⊘`;
          };
          const liveLabelText = () => `⛨ ${banner().amount}`;

          const ariaText = () => {
            const b = banner();
            if (isContested()) {
              return b.blocked < b.incomingRaw
                ? `Shield ${b.amount} blocks ${b.blocked} of ${b.incomingRaw} damage`
                : `Shield ${b.amount} blocks ${b.blocked} damage`;
            }
            return `Shield ${b.amount} uncontested`;
          };

          const previewPillW = () => Math.max(52, Math.min(barW() - 16, Math.round(previewLabelText().length * 8.4 + 22)));
          const livePillW = () => Math.max(52, Math.min(barW() - 16, Math.round(liveLabelText().length * 8.4 + 22)));
          const hitShimmer = () => spInfo().deflectT > 0 && banner().blocked > 0;

          return (
            <Show when={groupOpacity() > 0.01}>
              <g pointer-events="none" opacity={groupOpacity()} aria-label={ariaText()}>
                {/* DASHED PREVIEW LAYER (planning & `flow`; cross-fades cleanly out as solid barrier locks in!) */}
                <Show when={solidT() < 0.99}>
                  <g opacity={1 - solidT()}>
                    <rect
                      x={barX0()}
                      y={by() - 3}
                      width={barW()}
                      height={6}
                      rx={1.5}
                      fill="rgba(36, 86, 214, 0.09)"
                      stroke={PALETTE.shield}
                      stroke-width={1.6}
                      stroke-dasharray="7 5"
                      stroke-opacity={0.86}
                    />
                    <rect
                      x={cx() - previewPillW() / 2}
                      y={by() - 10}
                      width={previewPillW()}
                      height={20}
                      rx={4}
                      fill="#F4F6FC"
                      stroke={PALETTE.shield}
                      stroke-width={1.5}
                      stroke-dasharray="4.5 3"
                      stroke-opacity={0.92}
                    />
                    <text
                      x={cx()}
                      y={by() + 0.6}
                      text-anchor="middle"
                      dominant-baseline="central"
                      fill="#2B52B8"
                      font-family="var(--font-sans)"
                      font-size="11.5"
                      font-weight={800}
                      letter-spacing="0.02em"
                    >
                      {previewLabelText()}
                    </text>
                  </g>
                </Show>

                {/* SOLID APPLIED LAYER (locks in SOLID during `shields` for BOTH Player & Rival, even if unused!) */}
                <Show when={solidT() > 0.01}>
                  <g opacity={solidT()}>
                    {/* Live lock-in glow (`shields`) & impact deflection shimmer (opposing `offense_*`) */}
                    <line
                      x1={barX0() + 4}
                      y1={by()}
                      x2={barX1() - 4}
                      y2={by()}
                      stroke={hitShimmer() ? "#60A5FA" : PALETTE.shield}
                      stroke-width={
                        hitShimmer()
                          ? lerp(16, 8, easeOutCubic(spInfo().deflectT))
                          : spInfo().lockPulseT > 0
                            ? lerp(16, 9, easeOutCubic(spInfo().lockPulseT))
                            : 9
                      }
                      stroke-opacity={
                        hitShimmer()
                          ? lerp(0.58, 0.2, spInfo().deflectT)
                          : spInfo().lockPulseT > 0
                            ? lerp(0.54, 0.24, spInfo().lockPulseT)
                            : 0.22
                      }
                      stroke-linecap="round"
                    />
                    <Show when={hitShimmer() && spInfo().deflectT < 1}>
                      <line
                        x1={cx() - (barW() * lerp(0.55, 1.06, easeOutCubic(spInfo().deflectT))) / 2}
                        y1={by() + outSign() * lerp(3, 15, easeOutCubic(spInfo().deflectT))}
                        x2={cx() + (barW() * lerp(0.55, 1.06, easeOutCubic(spInfo().deflectT))) / 2}
                        y2={by() + outSign() * lerp(3, 15, easeOutCubic(spInfo().deflectT))}
                        stroke="#93C5FD"
                        stroke-width={lerp(3, 1, easeOutCubic(spInfo().deflectT))}
                        stroke-opacity={(1 - spInfo().deflectT) * 0.88}
                        stroke-linecap="round"
                      />
                    </Show>

                    <path
                      d={solidPlatePath()}
                      fill={PALETTE.shield}
                      stroke={hitShimmer() ? "#DBEAFE" : PALETTE.slab}
                      stroke-width={hitShimmer() ? 1.4 : 1}
                      stroke-linejoin="round"
                    />
                    <rect
                      x={cx() - livePillW() / 2}
                      y={by() - 10}
                      width={livePillW()}
                      height={20}
                      rx={4}
                      fill={PALETTE.shield}
                      stroke={PALETTE.slab}
                      stroke-width={1.6}
                    />
                    <text
                      x={cx()}
                      y={by() + 0.6}
                      text-anchor="middle"
                      dominant-baseline="central"
                      fill={PALETTE.slab}
                      font-family="var(--font-sans)"
                      font-size="11.5"
                      font-weight={800}
                      letter-spacing="0.02em"
                    >
                      {liveLabelText()}
                    </text>
                  </g>
                </Show>
              </g>
            </Show>
          );
        }}
      </Show>

      {/* =====================================================================
          LAYER 6C: Incoming Rail Cannon Damage Rays Ending AT `shieldBarrierY()`
          with 3 Outcome-Specific Impact Animations (Blocked / Direct Hit / Partial Block)!
         ===================================================================== */}
      <Show when={incomingDamageFx().length > 0}>
        <g pointer-events="none">
          <For each={incomingDamageFx()} keyed={(fx) => fx.id}>
            {(fx) => {
              const bx = () => fx().x;
              const edgeY = () => boardEdgeY();
              const barrierY = () => shieldBarrierY();
              // Points INWARD into this board from `boardEdgeY()` past `shieldBarrierY()`
              const inSign = () => (props.side === "player" ? 1 : -1);
              const outSign = () => -inSign();
              const isFullBlock = () => fx().blocked > 0 && fx().hpLoss === 0;
              const isPartial = () => fx().blocked > 0 && fx().hpLoss > 0;
              const isDirectHit = () => fx().blocked === 0 && fx().hpLoss > 0;
              const ft = () => fx().flareT;
              const eF = () => easeOutCubic(ft());
              const headY = () => lerp(edgeY(), barrierY(), fx().sweepT);
              const impactFade = () => 1 - clamp01((ft() - 0.58) / 0.42);
              return (
                <g opacity={fx().opacity}>
                  {/* Incoming crimson railgun lance entering from EngagementBus cleanly to `shieldBarrierY()` */}
                  <line
                    x1={bx()}
                    y1={edgeY()}
                    x2={bx()}
                    y2={headY()}
                    stroke={PALETTE.dmg}
                    stroke-width={10}
                    stroke-opacity={0.28}
                    stroke-linecap="round"
                  />
                  <line
                    x1={bx()}
                    y1={edgeY()}
                    x2={bx()}
                    y2={headY()}
                    stroke={PALETTE.dmg}
                    stroke-width={4.2}
                    stroke-linecap="round"
                  />
                  <line
                    x1={bx()}
                    y1={edgeY()}
                    x2={bx()}
                    y2={headY()}
                    stroke={PALETTE.slab}
                    stroke-width={1.6}
                    stroke-linecap="round"
                  />

                  <Show when={ft() > 0}>
                    <g opacity={impactFade()}>
                      {/* 1. FULLY BLOCKED: beam stops dead AT `shieldBarrierY()`, wide glowing cobalt deflection arc + twin horizontal ricochet sparks! */}
                      <Show when={isFullBlock()}>
                        {(() => {
                          const arcW = () => lerp(18, 48, eF());
                          const skidStart = () => lerp(8, 28, eF());
                          const skidEnd = () => lerp(22, 56, eF());
                          return (
                            <g>
                              {/* Wide glowing cobalt deflection arc bowing against the incoming lance */}
                              <path
                                d={`M ${(bx() - arcW()).toFixed(1)},${(barrierY() + inSign() * 3).toFixed(1)} Q ${bx().toFixed(1)},${(barrierY() + outSign() * lerp(8, 16, eF())).toFixed(1)} ${(bx() + arcW()).toFixed(1)},${(barrierY() + inSign() * 3).toFixed(1)}`}
                                fill="none"
                                stroke={PALETTE.shield}
                                stroke-width={lerp(7, 2.2, eF())}
                                stroke-opacity={0.78}
                                stroke-linecap="round"
                              />
                              <path
                                d={`M ${(bx() - arcW() * 0.78).toFixed(1)},${(barrierY() + inSign() * 1.5).toFixed(1)} Q ${bx().toFixed(1)},${(barrierY() + outSign() * lerp(6, 12, eF())).toFixed(1)} ${(bx() + arcW() * 0.78).toFixed(1)},${(barrierY() + inSign() * 1.5).toFixed(1)}`}
                                fill="none"
                                stroke="#DBEAFE"
                                stroke-width={lerp(3, 1, eF())}
                                stroke-linecap="round"
                              />
                              {/* Twin horizontal cobalt-white ricochet sparks skidding sideways along the shield barrier */}
                              <line
                                x1={Math.max(BOARD_PAD, bx() - skidStart())}
                                y1={barrierY()}
                                x2={Math.max(BOARD_PAD, bx() - skidEnd())}
                                y2={barrierY()}
                                stroke="#93C5FD"
                                stroke-width={3.2}
                                stroke-linecap="round"
                              />
                              <line
                                x1={Math.min(vb().width - BOARD_PAD, bx() + skidStart())}
                                y1={barrierY()}
                                x2={Math.min(vb().width - BOARD_PAD, bx() + skidEnd())}
                                y2={barrierY()}
                                stroke="#93C5FD"
                                stroke-width={3.2}
                                stroke-linecap="round"
                              />
                              {/* Glancing angled sparks deflecting back out */}
                              <line
                                x1={bx() - 8}
                                y1={barrierY()}
                                x2={bx() - lerp(14, 30, eF())}
                                y2={barrierY() + outSign() * lerp(4, 13, eF())}
                                stroke={PALETTE.slab}
                                stroke-width={2}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() + 8}
                                y1={barrierY()}
                                x2={bx() + lerp(14, 30, eF())}
                                y2={barrierY() + outSign() * lerp(4, 13, eF())}
                                stroke={PALETTE.slab}
                                stroke-width={2}
                                stroke-linecap="round"
                              />
                              {/* Crisp white-cobalt impact anchor diamond */}
                              <polygon
                                points={`${bx()},${barrierY() - 7} ${bx() + 9},${barrierY()} ${bx()},${barrierY() + 7} ${bx() - 9},${barrierY()}`}
                                fill="#EFF6FF"
                                stroke={PALETTE.shield}
                                stroke-width={2}
                              />
                            </g>
                          );
                        })()}
                      </Show>

                      {/* 2. DIRECT UNBLOCKED HIT: sharp vermilion impact shock-cone + radial crimson flare & front-edge hull hit pulse! */}
                      <Show when={isDirectHit()}>
                        {(() => {
                          const barSpan = () => lerp(14, 54, eF());
                          const spikeLen = () => lerp(10, 28, eF());
                          const dia = () => lerp(8, 22, eF());
                          return (
                            <g>
                              {/* Front-edge hull hit pulse bar along `shieldBarrierY()` */}
                              <line
                                x1={Math.max(BOARD_PAD, bx() - barSpan())}
                                y1={barrierY()}
                                x2={Math.min(vb().width - BOARD_PAD, bx() + barSpan())}
                                y2={barrierY()}
                                stroke={PALETTE.dmg}
                                stroke-width={lerp(8.5, 2.5, eF())}
                                stroke-opacity={0.75}
                                stroke-linecap="round"
                              />
                              {/* Sharp vermilion inward shock-cone arc */}
                              <path
                                d={`M ${(bx() - lerp(12, 34, eF())).toFixed(1)},${(barrierY() + inSign() * 3).toFixed(1)} Q ${bx().toFixed(1)},${(barrierY() + inSign() * lerp(14, 30, eF())).toFixed(1)} ${(bx() + lerp(12, 34, eF())).toFixed(1)},${(barrierY() + inSign() * 3).toFixed(1)}`}
                                fill="rgba(222, 59, 38, 0.2)"
                                stroke={PALETTE.dmg}
                                stroke-width={lerp(3.6, 1.2, eF())}
                                stroke-linecap="round"
                              />
                              {/* 3 diverging crimson impact shock spikes punching inward */}
                              <line x1={bx()} y1={barrierY()} x2={bx()} y2={barrierY() + inSign() * spikeLen()} stroke="#FEF3C7" stroke-width={2.6} stroke-linecap="round" />
                              <line x1={bx()} y1={barrierY()} x2={bx() - spikeLen() * 0.72} y2={barrierY() + inSign() * spikeLen() * 0.78} stroke={PALETTE.dmg} stroke-width={2.8} stroke-linecap="round" />
                              <line x1={bx()} y1={barrierY()} x2={bx() + spikeLen() * 0.72} y2={barrierY() + inSign() * spikeLen() * 0.78} stroke={PALETTE.dmg} stroke-width={2.8} stroke-linecap="round" />
                              {/* Radial crimson shock diamond */}
                              <polygon
                                points={`${bx()},${barrierY() - dia() * 0.65} ${bx() + dia()},${barrierY()} ${bx()},${barrierY() + dia() * 0.85} ${bx() - dia()},${barrierY()}`}
                                fill="#FEE2E2"
                                fill-opacity={0.72 * (1 - eF() * 0.5)}
                                stroke={PALETTE.dmg}
                                stroke-width={2.2}
                              />
                            </g>
                          );
                        })()}
                      </Show>

                      {/* 3. PARTIAL BLOCK ("a bit of both"): cobalt shield-shatter crack + flying blue shards AT `shieldBarrierY()` AND narrowed vermilion breakthrough lance piercing +14px inward! */}
                      <Show when={isPartial()}>
                        {(() => {
                          const shardSpread = () => lerp(12, 44, eF());
                          const pierceY = () => barrierY() + inSign() * lerp(4, 15, easeOutCubic(clamp01(ft() / 0.45)));
                          const redBurst = () => lerp(7, 20, eF());
                          return (
                            <g>
                              {/* Cobalt shield-shatter crack lines flanking impact at `shieldBarrierY()` */}
                              <polyline
                                points={`${(bx() - 28).toFixed(1)},${(barrierY() + outSign() * 3).toFixed(1)} ${(bx() - 15).toFixed(1)},${(barrierY() + inSign() * 4).toFixed(1)} ${(bx() - 6).toFixed(1)},${barrierY().toFixed(1)}`}
                                fill="none"
                                stroke="#93C5FD"
                                stroke-width={2.6}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                              <polyline
                                points={`${(bx() + 28).toFixed(1)},${(barrierY() + outSign() * 3).toFixed(1)} ${(bx() + 15).toFixed(1)},${(barrierY() + inSign() * 4).toFixed(1)} ${(bx() + 6).toFixed(1)},${barrierY().toFixed(1)}`}
                                fill="none"
                                stroke="#93C5FD"
                                stroke-width={2.6}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                              {/* Deflecting blue barrier diamond shards scattering sideways */}
                              <polygon
                                points={`${bx() - shardSpread()},${barrierY() - 5} ${bx() - shardSpread() + 5},${barrierY()} ${bx() - shardSpread()},${barrierY() + 5} ${bx() - shardSpread() - 5},${barrierY()}`}
                                fill="#DBEAFE"
                                stroke={PALETTE.shield}
                                stroke-width={1.5}
                              />
                              <polygon
                                points={`${bx() + shardSpread()},${barrierY() - 5} ${bx() + shardSpread() + 5},${barrierY()} ${bx() + shardSpread()},${barrierY() + 5} ${bx() + shardSpread() - 5},${barrierY()}`}
                                fill="#DBEAFE"
                                stroke={PALETTE.shield}
                                stroke-width={1.5}
                              />
                              <line
                                x1={bx() - shardSpread() * 0.65}
                                y1={barrierY() + outSign() * 2}
                                x2={bx() - shardSpread() * 1.05}
                                y2={barrierY() + outSign() * lerp(5, 14, eF())}
                                stroke={PALETTE.shield}
                                stroke-width={2.4}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() + shardSpread() * 0.65}
                                y1={barrierY() + outSign() * 2}
                                x2={bx() + shardSpread() * 1.05}
                                y2={barrierY() + outSign() * lerp(5, 14, eF())}
                                stroke={PALETTE.shield}
                                stroke-width={2.4}
                                stroke-linecap="round"
                              />
                              {/* Narrowed high-intensity vermilion breakthrough lance piercing slightly past cracked barrier (+14px inward!) */}
                              <line
                                x1={bx()}
                                y1={barrierY()}
                                x2={bx()}
                                y2={pierceY()}
                                stroke={PALETTE.dmg}
                                stroke-width={5.6}
                                stroke-opacity={0.45}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx()}
                                y1={barrierY()}
                                x2={bx()}
                                y2={pierceY()}
                                stroke={PALETTE.dmg}
                                stroke-width={2.8}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx()}
                                y1={barrierY()}
                                x2={bx()}
                                y2={pierceY()}
                                stroke="#FFFBEB"
                                stroke-width={1.2}
                                stroke-linecap="round"
                              />
                              {/* Sharp red breakthrough impact burst at tip */}
                              <polygon
                                points={`${bx()},${pierceY() - redBurst() * 0.55} ${bx() + redBurst() * 0.85},${pierceY()} ${bx()},${pierceY() + redBurst() * 0.7} ${bx() - redBurst() * 0.85},${pierceY()}`}
                                fill="#FEE2E2"
                                fill-opacity={0.78 * (1 - eF() * 0.45)}
                                stroke={PALETTE.dmg}
                                stroke-width={2}
                              />
                            </g>
                          );
                        })()}
                      </Show>
                    </g>
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 6D: Lingering, Readable Floating Callout Badges (1.25s CSS Float)
         ===================================================================== */}
      <Show when={callouts().length > 0}>
        <g pointer-events="none">
          <For each={callouts()} keyed={(c) => c.id}>
            {(co) => {
              const isClash = () => co().variant === "clash";
              const pillW = () =>
                isClash()
                  ? Math.max(66, Math.round(co().text.length * 7.8 + 20))
                  : Math.max(30, Math.round(co().text.length * 7.8 + 16));
              const pillH = () => (isClash() ? 24 : 21);
              const sc = () => co().scale ?? 1;
              const delayStyle = () => (co().delayMs ? { "animation-delay": `${co().delayMs}ms` } : undefined);
              return (
                <g transform={`translate(${co().x.toFixed(1)}, ${co().y.toFixed(1)})`}>
                  <g class={["pcb-callout", { "pcb-callout--clash": isClash() }]} style={delayStyle()}>
                    <g transform={sc() !== 1 ? `scale(${sc().toFixed(2)})` : undefined}>
                      <Show when={isClash()}>
                        <rect
                          x={-pillW() / 2}
                          y={-pillH() / 2 + 2.2}
                          width={pillW()}
                          height={pillH()}
                          rx={5}
                          fill="rgba(29, 28, 26, 0.28)"
                        />
                        <rect
                          x={-pillW() / 2}
                          y={-pillH() / 2}
                          width={pillW()}
                          height={pillH()}
                          rx={5}
                          fill="none"
                          stroke={PALETTE.slab}
                          stroke-width={4.2}
                        />
                      </Show>
                      <rect
                        x={-pillW() / 2}
                        y={-pillH() / 2}
                        width={pillW()}
                        height={pillH()}
                        rx={isClash() ? 5 : 4.5}
                        fill={co().bg}
                        stroke={co().border}
                        stroke-width={isClash() ? 2 : 1.5}
                      />
                      <text
                        x={0}
                        y={0.6}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={co().color}
                        font-family="var(--font-mono)"
                        font-size="11.5"
                        font-weight={800}
                        letter-spacing={isClash() ? "0.03em" : undefined}
                      >
                        <Show when={isClash() && co().text.startsWith("✕")} fallback={co().text}>
                          <tspan fill="#FF6B57">✕</tspan>
                          {co().text.slice(1)}
                        </Show>
                      </text>
                    </g>
                  </g>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 7: Ghost Placement / Move Footprint + Glowing Magnetic Snap-Bridges
         ===================================================================== */}
      <Show when={ghostFootprintData()}>
        {(gd) => {
          const valid = () => gd().ghost.valid;
          return (
            <g pointer-events="none">
              <path
                d={gd().slabPath}
                fill={valid() ? "rgba(251, 250, 246, 0.86)" : "rgba(252, 234, 231, 0.86)"}
                stroke={valid() ? PALETTE.mult : PALETTE.dmg}
                stroke-width={2.4}
                stroke-dasharray={valid() ? undefined : "6 4"}
                stroke-linejoin="round"
              />

              {/* Ghost tracks + open socket/nozzle preview so orientation is instant while dragging */}
              <For each={gd().cells} keyed={(c) => `gp-${c.x},${c.y}`}>
                {(cell) => {
                  const c = () => cellCenter(cell().x, cell().y);
                  const kind = () => cell().cellDef.kind;
                  const tracks = () =>
                    buildCellTracks(c().x, c().y, cell().ports, undefined, undefined, CELL_SIZE, {
                      kind: kind(),
                      cellDef: cell().cellDef,
                      rotation: gd().ghost.rotation,
                      flipped: Boolean(gd().ghost.flipped),
                      altIndex: 0,
                    });
                  const crossoverOverAngle = () => {
                    if (kind() !== "crossover") return 0;
                    const cfg = getCrossoverConfig(cell().cellDef);
                    return dirAngleDeg(transformDir(cfg.laneA.out, gd().ghost.rotation, Boolean(gd().ghost.flipped)));
                  };
                  const openPorts = () => {
                    const out: Array<{ key: string; dir: Direction; mode: "input" | "output" }> = [];
                    for (const dir of DIRECTIONS) {
                      const mode = cell().ports[dir];
                      if (mode === "closed") continue;
                      if (gd().matedPorts.has(`${cell().x},${cell().y}-${dir}`)) continue;
                      out.push({ key: `${dir}-${mode}`, dir, mode });
                    }
                    return out;
                  };
                  const ghostAccent = () => {
                    if (!valid()) return PALETTE.dmg;
                    if (kind() === "reactive_producer") {
                      return getReactiveProducerConfig(cell().cellDef).trigger === "shield_wasted"
                        ? PALETTE.shield
                        : PALETTE.dmg;
                    }
                    return tileAccentColor(kind());
                  };
                  const ghostFill = () => {
                    if (kind() === "reactive_producer") {
                      return getReactiveProducerConfig(cell().cellDef).trigger === "shield_wasted"
                        ? "#E8EFFC"
                        : "#FCEAE7";
                    }
                    return machineTintFill(kind());
                  };
                  return (
                    <g opacity={0.84}>
                      {/* Full-bleed tinted ceramic surface beneath ghost tracks */}
                      <Show when={hasTintedSurface(kind())}>
                        <rect
                          x={c().x - MACHINE_HALF}
                          y={c().y - MACHINE_HALF}
                          width={MACHINE_HALF * 2}
                          height={MACHINE_HALF * 2}
                          rx={5}
                          fill={ghostFill()}
                          fill-opacity={0.78}
                          stroke={ghostAccent()}
                          stroke-width={1.2}
                          stroke-opacity={0.55}
                        />
                      </Show>
                      <For each={tracks().segments} keyed={(seg) => seg.key}>
                        {(seg) => (
                          <>
                            <Show when={seg().bridgeOver}>
                              <g
                                transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${crossoverOverAngle()})`}
                              >
                                <line x1={-18} y1={0} x2={18} y2={0} stroke={PALETTE.slab} stroke-width={13} />
                              </g>
                            </Show>
                            <path
                              d={seg().d}
                              fill="none"
                              stroke={
                                !valid()
                                  ? PALETTE.dmg
                                  : seg().skimSpur
                                    ? PALETTE.skimmer
                                    : PALETTE.ink
                              }
                              stroke-width={seg().skimSpur ? 3.8 : seg().inactive ? 3.8 : 5.5}
                              stroke-dasharray={seg().inactive ? "5 5" : undefined}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              opacity={seg().inactive ? 0.55 : 1}
                            />
                          </>
                        )}
                      </For>
                      {/* Ghost open port socket/nozzle cues */}
                      <For each={openPorts()} keyed={(op) => op.key}>
                        {(op) => (
                          <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${dirAngleDeg(op().dir)})`}>
                            <Show
                              when={op().mode === "output"}
                              fallback={
                                <path
                                  d="M 50,-7.5 A 7.5,7.5 0 0,0 50,7.5"
                                  fill="none"
                                  stroke={valid() ? PALETTE.ink2 : PALETTE.dmg}
                                  stroke-width={2}
                                  stroke-linecap="round"
                                />
                              }
                            >
                              <polygon
                                points="44,-5.4 50,-4.6 53.8,-2.6 53.8,2.6 50,4.6 44,5.4"
                                fill={valid() ? PALETTE.ink : PALETTE.dmg}
                              />
                            </Show>
                          </g>
                        )}
                      </For>
                      {/* Central orb bay ring above ghost tracks */}
                      <Show when={isMachineTile(kind())}>
                        <circle
                          cx={c().x}
                          cy={c().y}
                          r={CHAMBER_R}
                          fill={PALETTE.slab}
                          fill-opacity={0.88}
                          stroke={ghostAccent()}
                          stroke-width={1.7}
                        />
                      </Show>
                    </g>
                  );
                }}
              </For>

              {/* Glowing Emerald/Amber Magnetic Snap-Bridges across every mated out↔in seam! */}
              <Show when={valid() && gd().snapBridges.length > 0}>
                <For each={gd().snapBridges} keyed={(sb) => sb.key}>
                  {(sb) => (
                    <g>
                      {/* Soft luminous emerald halo */}
                      <line
                        x1={sb().x1}
                        y1={sb().y1}
                        x2={sb().x2}
                        y2={sb().y2}
                        stroke={PALETTE.mult}
                        stroke-width={14}
                        stroke-opacity={0.32}
                        stroke-linecap="round"
                        class="pcb-snap-bridge-glow"
                      />
                      {/* Crisp 7px emerald magnetic bridge */}
                      <line
                        x1={sb().x1}
                        y1={sb().y1}
                        x2={sb().x2}
                        y2={sb().y2}
                        stroke={PALETTE.mult}
                        stroke-width={7}
                        stroke-linecap="round"
                      />
                      {/* Bright warm amber-gold inner filament */}
                      <line
                        x1={sb().x1}
                        y1={sb().y1}
                        x2={sb().x2}
                        y2={sb().y2}
                        stroke="#FFD166"
                        stroke-width={2.6}
                        stroke-linecap="round"
                      />
                      {/* Glowing center magnetic snap pin */}
                      <polygon
                        points={`${sb().midX},${sb().midY - 6} ${sb().midX + 6},${sb().midY} ${sb().midX},${sb().midY + 6} ${sb().midX - 6},${sb().midY}`}
                        fill="#FFFDF5"
                        stroke={PALETTE.mult}
                        stroke-width={1.8}
                        stroke-linejoin="round"
                      />
                    </g>
                  )}
                </For>
              </Show>

              {/* Live Polarity Mismatch Warnings (▶✕◀ / ∪✕∩) right on the Ghost seam before drop! */}
              <Show when={valid() && gd().ghostMismatches.length > 0}>
                <For each={gd().ghostMismatches} keyed={(m) => m.key}>
                  {(m) => <MismatchSeamGlyph seam={m()} />}
                </For>
              </Show>

              {/* Invalid reason stamp */}
              <Show when={!valid() && gd().ghost.reason}>
                {(reason) => (
                  <g>
                    <rect
                      x={gd().tooltipX - 82}
                      y={gd().tooltipY - 12}
                      width={164}
                      height={24}
                      rx={4}
                      fill={PALETTE.ink}
                    />
                    <text
                      x={gd().tooltipX}
                      y={gd().tooltipY + 0.5}
                      text-anchor="middle"
                      dominant-baseline="central"
                      fill={PALETTE.slab}
                      font-family="var(--font-mono)"
                      font-size="10.5"
                      font-weight={700}
                    >
                      {reason()}
                    </text>
                  </g>
                )}
              </Show>
            </g>
          );
        }}
      </Show>

      {/* =====================================================================
          LAYER 8: Interactive Pointer Hit Targets (Seamless Across Gutters)
         ===================================================================== */}
      <g>
        <For each={gridCells()} keyed={(cell) => cellKey(cell.x, cell.y)}>
          {(cell) => {
            const orig = () => cellOrigin(cell().x, cell().y);
            const hasDraggablePiece = () => {
              if (props.side !== "player" || props.ghostFootprint || props.isForecastScrub) return false;
              const ref = cellMap().get(cellKey(cell().x, cell().y));
              return Boolean(ref && !ref.piece.locked);
            };
            const isLockedPiece = () => {
              if (props.side !== "player" || props.ghostFootprint || props.isForecastScrub) return false;
              const ref = cellMap().get(cellKey(cell().x, cell().y));
              return Boolean(ref && ref.piece.locked);
            };
            const isBlocked = () => blockedSet().has(cellKey(cell().x, cell().y));
            return (
              <rect
                class={[
                  "pcb-hit-cell",
                  {
                    "pcb-hit-cell--grab": hasDraggablePiece(),
                    "pcb-hit-cell--locked": isLockedPiece(),
                    "pcb-hit-cell--blocked": isBlocked(),
                  },
                ]}
                x={orig().x - GUTTER / 2}
                y={orig().y - GUTTER / 2}
                width={CELL_STRIDE}
                height={CELL_STRIDE}
                fill="transparent"
                onPointerDown={(e) => props.onCellPointerDown?.(cell().x, cell().y, e)}
                onPointerEnter={(e) => props.onCellPointerEnter?.(cell().x, cell().y, e)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  props.onCellContextMenu?.(cell().x, cell().y, e);
                }}
              />
            );
          }}
        </For>
      </g>

      {/* =====================================================================
          LAYER 9: Contextual Intro Orientation Key-Chips (L2 Rotate / L3 Flip)
         ===================================================================== */}
      <Show when={introElbowCues().length > 0}>
        <g>
          <For each={introElbowCues()} keyed={(cue) => cue.key}>
            {(cue) => (
              <g
                class={["pcb-cue-chip", { "pcb-cue-chip--interactive": cue().clickable }]}
                transform={`translate(${cue().x.toFixed(1)}, ${cue().y.toFixed(1)})`}
                pointer-events={cue().clickable ? "auto" : "none"}
                role={cue().clickable ? "button" : undefined}
                tabindex={cue().clickable ? 0 : undefined}
                aria-label={cue().clickable ? "Flip elbow pipe (F)" : undefined}
                onPointerDown={(e) => {
                  if (!cue().clickable) return;
                  e.stopPropagation();
                  e.preventDefault();
                  props.onFlipPiece?.(cue().instanceId);
                }}
                onClick={(e) => {
                  if (cue().clickable) e.stopPropagation();
                }}
                onKeyDown={(e) => {
                  if (!cue().clickable) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    props.onFlipPiece?.(cue().instanceId);
                  }
                }}
              >
                <rect
                  class="pcb-cue-chip-shadow"
                  x={-cue().width / 2}
                  y={-9}
                  width={cue().width}
                  height={21}
                  rx={4}
                />
                <rect
                  class="pcb-cue-chip-bg"
                  x={-cue().width / 2}
                  y={-11}
                  width={cue().width}
                  height={21}
                  rx={4}
                />
                <text
                  class="pcb-cue-chip-text"
                  x={0}
                  y={0}
                  text-anchor="middle"
                  dominant-baseline="central"
                >
                  {cue().label}
                </text>
              </g>
            )}
          </For>
        </g>
      </Show>
    </svg>
  );
}
