import { cellKey, getPieceCells } from "../../engine/geometry";
import type { BoardCellRef } from "../../engine/simulation";
import type { BoardState, Direction, Orb, PieceDefs, PlacedPiece, Rotation, ScriptedChange, TickEvent } from "../../engine/types";
import {
  CELL_SIZE,
  cellOrigin,
  clamp01,
  easeInOutQuad,
  easeOutCubic,
  lerp,
  PALETTE,
} from "../svgHelpers";
import type { MismatchSeam, OrbHeadingForecast, Point, Rect } from "../svgHelpers";
import { phaseIncluded } from "../uiTypes";
import type { OrbBreadcrumbTrail, PcbBoardProps, TickAnimationPhase, TickAnimationState } from "../uiTypes";

export const CLASH_SHARD_ANGLES: readonly number[] = [
  Math.PI * 0.25,
  Math.PI * 0.75,
  Math.PI * 1.25,
  Math.PI * 1.75,
];

/** 8 radial spark angles for the orb clash impact burst: 4 diagonal lightning ticks + 4 cardinal darts. */
export const CLASH_LIGHTNING_DEGS: readonly number[] = [45, 135, 225, 315];
export const CLASH_DART_DEGS: readonly number[] = [0, 90, 180, 270];

export function formatClashCallout(cancelledValues: readonly number[]): string {
  if (cancelledValues.length === 0) return "✕ CLASH";
  const vals = cancelledValues.join("+");
  return vals.length <= 7 ? `✕ CLASH ${vals}` : "✕ CLASH";
}

export function formatClashForecastLabel(cancelledValues: readonly number[]): string {
  if (cancelledValues.length === 0) return "✕ CLASH";
  const vals = cancelledValues.join("+");
  return vals.length <= 7 ? `✕ ${vals}` : "✕ CLASH";
}

export const CARDINAL_ANGLES: readonly number[] = [0, 90, 180, 270];
export const MOMENTUM_CHEVRON_XS: readonly number[] = [-20, 0, 20];
export const OVERFLOW_DROPLET_DELAYS: readonly number[] = [0, 0.11, 0.22];

export const CRYO_LOCK_CORNERS: ReadonlyArray<{ key: string; sx: number; sy: number }> = [
  { key: "tl", sx: -1, sy: -1 },
  { key: "tr", sx: 1, sy: -1 },
  { key: "br", sx: 1, sy: 1 },
  { key: "bl", sx: -1, sy: 1 },
];

export const PYLON_SCREWS: ReadonlyArray<{ key: string; dx: number; dy: number }> = [
  { key: "tl", dx: 12, dy: 12 },
  { key: "tr", dx: CELL_SIZE - 12, dy: 12 },
  { key: "bl", dx: 12, dy: CELL_SIZE - 12 },
  { key: "br", dx: CELL_SIZE - 12, dy: CELL_SIZE - 12 },
];

export const CHASSIS_RIVETS: ReadonlyArray<{ key: string; dx: number; dy: number }> = [
  { key: "tr", dx: 38, dy: -38 },
  { key: "bl", dx: -38, dy: 38 },
  { key: "br", dx: 38, dy: 38 },
];

/** Full-size track orb radius (conduits & single-orb crossovers). */
export const ORB_R = 19;
/** Spacious orb radius inside a full-bleed machine's `r = 24` central orb bay. */
export const MACHINE_ORB_R = 18;
/** Full-bleed tile container half-size (`92×92` flush inside `100×100` ceramic slab) and generous orb bay radius. */
export const MACHINE_HALF = 46;
export const CHAMBER_R = 24;

export interface RenderPieceGroup {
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

export interface RenderedPieceEntry {
  key: string;
  grp: RenderPieceGroup;
  preFlipGrp?: RenderPieceGroup;
  shiftRole: "static" | "remove" | "rotate" | "place";
  change?: ScriptedChange;
}

export interface RenderOrb {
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

export interface MomentumDecayInfo {
  id: string;
  orbId: number;
  x: number;
  y: number;
  prevStreak: number;
  nextStreak: number;
  source: "machine" | "portal" | "echo" | "echo_merge";
}

export interface MomentumTickMeta {
  prevStreakByOrbId: Map<number, number>;
  nextStreakByOrbId: Map<number, number>;
  coastingOrbIds: Set<number>;
  decayEvents: MomentumDecayInfo[];
}

export interface RetaliationChargeState {
  active: boolean;
  t: number;
  hpLoss: number;
}

export interface ActiveSkimInfo {
  t: number;
  swing: number;
  skimDir: Direction;
  mainDir: Direction;
}

export interface ActiveAltFlipInfo {
  fromIndex: 0 | 1;
  toIndex: 0 | 1;
  firedDir: Direction;
  nextDir: Direction;
  t: number;
}

export interface ShuttleSlideInfo {
  fromLane: 0 | 1;
  toLane: 0 | 1;
  t: number;
}

export interface ComponentActionAnim {
  producerStampScale: number;
  accumPulse: number;
  sinkRecoilOffset: number;
  splitterScale: number;
  splitterFlash: number;
  syncSnapT: number;
  producerStampKeys: Set<string>;
  accumChargeKeys: Set<string>;
  firingSinkKeys: Set<string>;
  splitterSqueezeKeys: Set<string>;
  syncReleaseIds: Set<string>;
  syncReleaseCellKeys: Set<string>;
}

export interface LiveShieldPhaseInfo {
  solidT: number;
  lockPulseT: number;
  deflectT: number;
  unusedFadeT: number;
}

export interface BeatFxItem {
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

export interface ReactiveArcFxItem {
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

export interface ResonatorWaveFxItem {
  id: string;
  cx: number;
  cy: number;
  value: number;
  t: number;
  axisAngleDeg: number;
  wings: Array<{ key: string; wx: number; wy: number; hasOrb: boolean }>;
}

export interface PortalTetherItem {
  id: string;
  from: Point;
  to: Point;
  d: string;
  ctrl: Point;
  mid: Point;
  angleDeg: number;
  mode: "idle" | "hover" | "warp";
  warpT: number;
}

export interface FlowSplitFxItem {
  id: string;
  x: number;
  y: number;
  primaryDir: Direction;
  secondaryDir: Direction;
  t: number;
}

export interface CryoHitTarget {
  key: string;
  x: number;
  y: number;
  stoppedByArmor: boolean;
  flareT: number;
}

export interface CausalBeamFxItem {
  id: string;
  kind:
    | "shield_beam"
    | "damage_out"
    | "cryo_out"
    | "cryo_in"
    | "cryo_miss_pass"
    | "siphon_out"
    | "siphon_in"
    | "reflect_flash";
  x: number;
  y: number;
  sweepT: number;
  flareT: number;
  opacity: number;
  hit?: boolean;
  endY?: number;
  piercedThrough?: boolean;
  stoppedByArmor?: boolean;
  reflected?: boolean;
  beamKind?: "cryo" | "siphon";
  pullT?: number;
  stolenValue?: number;
  targets?: CryoHitTarget[];
}

export interface IncomingDamageFxItem {
  id: string;
  x: number;
  sweepT: number;
  flareT: number;
  opacity: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

export interface FloatingCallout {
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

export interface ClashBurstItem {
  id: string;
  x: number;
  y: number;
  delayMs: number;
}

export interface ImpactFxItem {
  id: string;
  kind: "shield";
  x: number;
  y: number;
  t: number;
}

export interface ForecastClashCell {
  id: string;
  x: number;
  y: number;
  label: string;
}

export interface ForecastBeamItem {
  id: string;
  kind: "shield" | "damage" | "cryo_out" | "cryo_in" | "siphon_out" | "siphon_in" | "reflect" | "clash";
  x: number;
  y: number;
  label?: string;
  hit?: boolean;
  endY?: number;
  piercedThrough?: boolean;
  stoppedByArmor?: boolean;
  beamKind?: "cryo" | "siphon";
  targets?: CryoHitTarget[];
}

export interface RemovedShiftPiece {
  instanceId: string;
  piece: PlacedPiece;
  slabPath: string;
  anchorCenter: Point;
  centroid: Point;
  cells: BoardCellRef[];
  replaced: boolean;
}

export interface ShiftPortVisual {
  key: string;
  kind: "open_out" | "open_in";
  dir: Direction;
  cx: number;
  cy: number;
  powered: boolean;
  opacity: number;
}

export interface ShiftFxItem {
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

export interface RecentShiftItem {
  id: string;
  slabPath: string;
  bbox: Rect;
  tag: string;
  cellKeys: string[];
}

export interface IntroElbowCue {
  key: string;
  instanceId: string;
  label: string;
  clickable: boolean;
  x: number;
  y: number;
  width: number;
}

export interface SnapBridge {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  midX: number;
  midY: number;
}

export interface GhostFootprintData {
  ghost: NonNullable<PcbBoardProps["ghostFootprint"]>;
  cells: ReturnType<typeof import("../../engine/geometry").getFootprint>;
  slabPath: string;
  snapBridges: SnapBridge[];
  ghostMismatches: MismatchSeam[];
  matedPorts: Set<string>;
  tooltipX: number;
  tooltipY: number;
}

/** Which beat animates `mana_gain` (Dynamo): prefers `machine`, falling back cleanly if skipped. */
export function manaGainPhase(anim: TickAnimationState): TickAnimationPhase {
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
export function buildPreShiftEnemyBoard(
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
        if (ev.sourceSide === "enemy" && !ev.reflected) consumedCells.add(cellKey(ev.fromX, ev.fromY));
        if (ev.targetSide === "enemy") newlyFrozenCells.add(cellKey(ev.targetX, ev.targetY));
        break;
      case "slow_miss":
        if (ev.sourceSide === "enemy" && !ev.reflected) consumedCells.add(cellKey(ev.fromX, ev.fromY));
        break;
      case "beam_reflect":
        if (ev.sourceSide === "enemy") consumedCells.add(cellKey(ev.fromX, ev.fromY));
        break;
      case "siphon_tap":
        if (ev.sourceSide === "enemy") consumedCells.add(cellKey(ev.fromX, ev.fromY));
        if (ev.targetSide === "enemy") consumedCells.add(cellKey(ev.targetX, ev.targetY));
        if (ev.receiverSide === "enemy") {
          arrivedByCell.set(cellKey(ev.receiverX, ev.receiverY), { id: -1, value: ev.value });
        }
        break;
      case "siphon_miss":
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
export function shiftRotationEase(u: number): number {
  const c = clamp01(u);
  if (c <= 0) return 0;
  if (c >= 1) return 1;
  if (c < 0.86) return easeInOutQuad(c / 0.86) * 1.025;
  return lerp(1.025, 1, easeOutCubic((c - 0.86) / 0.14));
}

/** Builds an SVG circular arc path from `startDeg` to `endDeg` around `(cx, cy)` with radius `r`. */
export function buildCircularArcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  ccw: boolean,
): string {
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
export function shortestRotationDeltaDeg(from: Rotation, to: Rotation): number {
  const rawSteps = (((to - from) % 4) + 4) % 4;
  const signedSteps = rawSteps === 3 ? -1 : rawSteps;
  return signedSteps * 90;
}

export function headingNotchColor(kind: OrbHeadingForecast["kind"], secondary?: boolean): string {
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

export function trailAccentColor(kind: OrbBreadcrumbTrail["kind"]): string {
  switch (kind) {
    case "dmg":
      return PALETTE.dmg;
    case "shd":
      return PALETTE.shield;
    case "ice":
      return PALETTE.slow;
    case "siphon":
      return PALETTE.siphon;
    case "spill":
      return PALETTE.orbHot;
    case "move":
    default:
      return PALETTE.orb;
  }
}

/** Smooth ingestion/ejection radius curve between conduits (`19`) and full-bleed machine bays (`18`). */
export function flowOrbRadius(fromMachine: boolean, toMachine: boolean, rawT: number): number {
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

/** Exact SVG bounding box enclosing a set of grid cells. */
export function cellsBoundingBox(cells: ReadonlyArray<{ x: number; y: number }>, fallbackCell?: { x: number; y: number }): Rect {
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
 * Shared normalized `[0, 1]` offense-phase beat windows for Cryo, Siphon, and Reflected beams.
 * Consumed by `pcbFxCompute.ts`, `pcbOrbs.ts`, `pcbBoardCompute.ts`, and `EngagementBus.tsx`
 * so attacker board, center bus, and defender board stay frame-locked across every leg.
 */
export const BEAM_TIMING = {
  /**
   * Reflected Siphon Tap — 3 sequential beats (~720ms):
   *   Beat 1 [0.00, 0.34]: Inbound strike → mirror flash (peak 0.24..0.38)
   *   Beat 2 [0.34, 0.66]: Reflected tractor bounce → lock-on pulse (peak 0.60..0.68)
   *   Beat 3 [0.66, 1.00]: Stolen orb lift-off → bus crossing → settle on Reflector (>= 0.98)
   */
  reflectedSiphonTap: {
    outSweepStart: 0.0,
    outSweepDur: 0.12,
    busInStart: 0.08,
    busInSweepDur: 0.1,
    inSweepStart: 0.16,
    inSweepDur: 0.12,
    inboundFadeStart: 0.34,
    inboundFadeEnd: 0.44,
    flashStart: 0.24,
    flashDur: 0.2,

    bounceOutStart: 0.34,
    bounceOutSweepDur: 0.1,
    busBounceStart: 0.42,
    busBounceSweepDur: 0.08,
    bounceInStart: 0.48,
    bounceInSweepDur: 0.13,
    lockFlareStart: 0.59,
    lockFlareDur: 0.15,

    orbPullStart: 0.66,
    orbPullEnd: 0.78,
    orbBusStart: 0.76,
    orbBusEnd: 0.88,
    orbArriveStart: 0.86,
    orbArriveEnd: 0.98,
    bounceInFadeStart: 0.82,
    bounceInFadeEnd: 0.94,
    busBounceFadeStart: 0.92,
    bounceOutFadeStart: 0.94,
    bounceOutPullStart: 0.84,
    bounceOutPullDur: 0.14,
  },

  /**
   * Reflected Siphon Miss — 2 sequential beats:
   *   Beat 1 [0.00, 0.42]: Inbound strike hits mirror
   *   Beat 2 [0.42, 1.00]: Bounced tractor beam misses or hits Armor
   */
  reflectedSiphonMiss: {
    outSweepStart: 0.0,
    outSweepDur: 0.14,
    busInStart: 0.1,
    busInSweepDur: 0.12,
    inSweepStart: 0.2,
    inSweepDur: 0.14,
    inboundFadeStart: 0.42,
    inboundFadeEnd: 0.52,
    flashStart: 0.3,
    flashDur: 0.22,

    bounceOutStart: 0.42,
    bounceOutSweepDur: 0.12,
    busBounceStart: 0.52,
    busBounceSweepDur: 0.12,
    bounceInStart: 0.62,
    bounceInSweepDur: 0.22,
    armorFlareStart: 0.78,
    armorFlareDur: 0.22,
    bounceFadeStart: 0.86,
  },

  /**
   * Reflected Cryo — 2 sequential beats (~560ms):
   *   Beat 1 [0.00, 0.46]: Inbound Cryo freezes front tiles → mirror flash (peak 0.36..0.52)
   *   Beat 2 [0.46, 1.00]: Bounced Cryo crosses bus & freezes attacker tiles (t >= 0.62)
   */
  reflectedCryo: {
    outSweepStart: 0.0,
    outSweepDur: 0.14,
    busInStart: 0.1,
    busInSweepDur: 0.12,
    inSweepStart: 0.2,
    inSweepDur: 0.2,
    inboundFadeStart: 0.46,
    inboundFadeEnd: 0.58,
    flashStart: 0.36,
    flashDur: 0.22,

    bounceOutStart: 0.46,
    bounceOutSweepDur: 0.12,
    busBounceStart: 0.54,
    busBounceSweepDur: 0.11,
    busBounceBurstStart: 0.64,
    bounceInStart: 0.62,
    bounceInSweepDur: 0.24,
    bounceFadeStart: 0.86,
    bounceInFadeStart: 0.88,
  },

  /**
   * Normal (non-reflected) Siphon — clean 2-step:
   *   Beat 1 [0.00, 0.50]: Tractor beam extends & locks on
   *   Beat 2 [0.50, 1.00]: Stolen orb pulls home across the divider
   */
  normalSiphon: {
    outSweepDur: 0.16,
    missOutSweepDur: 0.18,
    busStart: 0.12,
    busSweepDur: 0.14,
    inSweepStart: 0.22,
    inSweepDur: 0.22,
    missInSweepDur: 0.3,
    lockFlareStart: 0.42,
    lockFlareDur: 0.16,
    orbPullStart: 0.5,
    orbPullEnd: 0.66,
    orbBusStart: 0.64,
    orbBusEnd: 0.8,
    orbArriveStart: 0.78,
    orbArriveEnd: 0.94,
    inFadeStart: 0.84,
    inFadeEnd: 0.96,
    busFadeStart: 0.9,
    outFadeStart: 0.92,
    outPullStart: 0.76,
    outPullDur: 0.2,
    missFadeStart: 0.76,
  },

  /** Normal (non-reflected) Cryo — crisp & snappy */
  normalCryo: {
    outSweepDur: 0.28,
    busStart: 0.14,
    busSweepDur: 0.22,
    busBurstStart: 0.34,
    inSweepStart: 0.26,
    inSweepDur: 0.36,
    missSweepStart: 0.24,
    missSweepDur: 0.48,
    fadeStart: 0.78,
    inFadeStart: 0.8,
    missFadeStart: 0.74,
  },
} as const;
