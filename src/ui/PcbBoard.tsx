import { createMemo, For, Match, Show, Switch } from "solid-js";
import {
  cellKey,
  DIRECTIONS,
  DIR_DELTA,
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
  opposite,
  rotateDir,
} from "../engine/geometry";
import { getBoardCellMap } from "../engine/simulation";
import type { BoardCellRef } from "../engine/simulation";
import type { BoardState, Direction, Orb, PieceDefs, PlacedPiece, Rotation, ScriptedChange, TickEvent } from "../engine/types";
import {
  alternatorArmAngle,
  BOARD_PAD,
  boardViewBox,
  buildBreadcrumbPath,
  buildCellTracks,
  buildPolyominoSlabPath,
  buildPortalArcPath,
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
  crossoverLaneKey,
  dirAngleDeg,
  easeInOutQuad,
  easeOutBack,
  easeOutCubic,
  echoToneColors,
  GUTTER,
  isMachineTile,
  lerp,
  machineTintFill,
  orbColorProfile,
  PALETTE,
  quadBezierPoint,
  tileAccentColor,
} from "./svgHelpers";
import type { JoinedSeam, OrbHeadingForecast, Point } from "./svgHelpers";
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
  { key: "tr", dx: 26, dy: -26 },
  { key: "bl", dx: -26, dy: 26 },
  { key: "br", dx: 26, dy: 26 },
];

/** Full-size track orb radius (conduits & crossovers). */
const ORB_R = 19;
/** Nested orb radius inside an active machine's `r = 21` circular chamber window. */
const MACHINE_ORB_R = 15.5;
/** Compact radius for two orbs simultaneously crossing a crossover bridge. */
const DUAL_ORB_R = 14;
const DUAL_ORB_OFFSET = 22;
/** Machine chassis half-size (`66×66` = ~68% of `100×100` cell) and chamber window radius. */
const MACHINE_HALF = 33;
const CHAMBER_R = 21;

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
}

interface BeatFxItem {
  id: string;
  kind:
    | "transform"
    | "momentum_boost"
    | "combine"
    | "mana_spark"
    | "sync_snap"
    | "skim_tap"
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
  accent?: string;
  label?: string;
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

interface CausalBeamFxItem {
  id: string;
  kind: "shield_beam" | "cryo_out" | "cryo_in" | "cryo_miss_pass";
  x: number;
  y: number;
  sweepT: number;
  flareT: number;
  opacity: number;
  label?: string;
  hit?: boolean;
}

interface ImpactFxItem {
  id: string;
  kind: "damage" | "shield";
  x: number;
  y: number;
  t: number;
  label?: string;
}

interface ForecastBeamItem {
  id: string;
  kind: "shield" | "damage" | "cryo_out" | "cryo_in";
  x: number;
  y: number;
  label?: string;
  hit?: boolean;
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
  arcStartDeg?: number;
  arcEndDeg?: number;
  arcCurrentDeg?: number;
  arcCcw?: boolean;
  slabPath?: string;
  ringT: number;
  fadeOp: number;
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
        if (ev.side === "enemy") {
          consumedCells.add(cellKey(ev.fromX, ev.fromY));
          arrivedByCell.set(cellKey(ev.toX, ev.toY), { id: ev.orbId, value: ev.value });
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

/** Smooth ingestion/ejection radius curve between conduits (`19`) and machine chambers (`15.5`). */
function flowOrbRadius(fromMachine: boolean, toMachine: boolean, rawT: number): number {
  if (fromMachine && !toMachine) {
    return lerp(MACHINE_ORB_R, ORB_R, easeOutCubic(clamp01(rawT / 0.55)));
  }
  if (!fromMachine && toMachine) {
    return lerp(ORB_R, MACHINE_ORB_R, easeInOutQuad(clamp01((rawT - 0.45) / 0.55)));
  }
  if (fromMachine && toMachine) {
    return MACHINE_ORB_R + Math.sin(clamp01(rawT) * Math.PI) * 2.6;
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
}) {
  const profile = () => orbColorProfile(props.value);
  const scale = () => props.scale ?? 1;
  const baseOpacity = () => props.opacity ?? 1;
  const contentOpacity = () => (props.forecastScrub ? 0.8 : 1);
  const r = () => props.radius ?? ORB_R;
  const compact = () => r() <= 16;
  const notchReach = () => (compact() ? 5.4 : 7.5);
  const notchHalf = () => (compact() ? 4.2 : 5.5);
  const fontSize = () => {
    if (r() < 12) return props.value >= 10 ? "9.5" : "11";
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

      <g opacity={contentOpacity()}>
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

export function PcbBoard(props: PcbBoardProps) {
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

  const newlyFrozenKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim) return set;
    for (const ev of anim.events) {
      if (ev.type === "slow_hit" && ev.targetSide === props.side) {
        set.add(cellKey(ev.targetX, ev.targetY));
      }
    }
    return set;
  });

  /** Delays newly-applied Cryo freeze border until the opposing side's frost lance actually hits! */
  const isCellVisiblyFrozen = (ref: BoardCellRef): boolean => {
    if (ref.state.frozenTurns <= 0) return false;
    const anim = animNow();
    if (!anim) return true;
    const k = cellKey(ref.x, ref.y);
    if (prevFrozenKeys().has(k)) return true;
    if (!newlyFrozenKeys().has(k)) return true;
    const opposingSide = props.side === "player" ? "enemy" : "player";
    if (offensePhasePassed(anim, opposingSide)) return true;
    const opT = offensePhaseProgress(anim, opposingSide);
    return opT >= 0.45;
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
        else if (ev.type === "portal_warp" && ev.side === side) portalWarpIds.add(ev.orbId);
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
        } else if (ev.type === "portal_warp" && ev.side === side && (!machineStarted || (anim.phase === "machine" && anim.phaseProgress < 0.44))) {
          set.add(cellKey(ev.fromX, ev.fromY));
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

  // Transform, Combine, Momentum & Resonator cells flashing during the `machine` beat
  const transformingCellKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "transform" && ev.side === props.side) {
        set.add(cellKey(ev.x, ev.y));
      }
    }
    return set;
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

  const momentumFlashKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "transform" && ev.side === props.side && ev.momentumStreak != null) {
        set.add(cellKey(ev.x, ev.y));
      }
    }
    return set;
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

  // Per-component mechanical action states aligned to true engine-order beats
  const componentActionAnim = createMemo(() => {
    const anim = animNow();
    const side = props.side;
    const producerStampKeys = new Set<string>();
    const accumChargeKeys = new Set<string>();
    const firingSinkKeys = new Set<string>();
    const splitterSqueezeKeys = new Set<string>();
    const syncReleaseIds = new Set<string>();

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
      };
    }

    // 1. Splitter Squeeze & Sync Gate Latch Snap during `flow`
    let splitterScale = 1;
    let splitterFlash = 0;
    let syncSnapT = 0;
    if (anim.phase === "flow") {
      const t = clamp01(anim.phaseProgress);
      syncSnapT = easeOutCubic(clamp01(t / 0.4));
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
      for (const c of getFootprint(def, ch.x, ch.y, rot)) {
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
        return getFootprint(pDef, c.x, c.y, c.rotation).some((fc) => fc.x === ch.x && fc.y === ch.y);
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
    const out: ShiftFxItem[] = [];
    for (const ch of changes) {
      if (ch.kind === "rotate") {
        const c = cellCenter(ch.x, ch.y);
        const def = props.pieceDefs[ch.defId];
        const fp = def ? getFootprint(def, ch.x, ch.y, ch.toRotation) : [];
        let endDir: Direction = "S";
        outer: for (const cell of fp) {
          for (const d of DIRECTIONS) {
            if (cell.ports[d] === "output") {
              endDir = d;
              break outer;
            }
          }
        }
        const deltaDeg = shortestRotationDeltaDeg(ch.fromRotation, ch.toRotation);
        const endDeg = dirAngleDeg(endDir);
        const startDeg = endDeg - deltaDeg;
        const rotT = shiftRotationEase(clamp01((sp - 0.05) / 0.83));
        const curDeg = lerp(startDeg, endDeg, rotT);
        const fadeIn = clamp01(sp / 0.12);
        const fadeOut = sp > 0.82 ? clamp01((1 - sp) / 0.18) : 1;
        out.push({
          id: `sh-rot-${ch.instanceId}`,
          kind: "rotate",
          x: c.x,
          y: c.y,
          arcStartDeg: startDeg,
          arcEndDeg: endDeg,
          arcCurrentDeg: curDeg,
          arcCcw: deltaDeg < 0,
          ringT: rotT,
          fadeOp: fadeIn * fadeOut,
        });
      } else if (ch.kind === "place") {
        const def = props.pieceDefs[ch.defId];
        const fp = def ? getFootprint(def, ch.x, ch.y, ch.rotation) : [];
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
        const settleT = clamp01((sp - 0.72) / 0.28);
        const isUpgrade = changes.some((other) => other.kind === "remove" && other.x === ch.x && other.y === ch.y);
        out.push({
          id: `sh-pl-${ch.instanceId}`,
          kind: isUpgrade ? "upgrade" : "place",
          x: cx,
          y: cy,
          slabPath,
          ringT: settleT,
          fadeOp: sp >= 0.72 ? (1 - settleT) * 0.72 : 0,
        });
      } else if (ch.kind === "remove") {
        const replaced = changes.some((other) => {
          if (other.kind !== "place") return false;
          const pDef = props.pieceDefs[other.defId];
          if (!pDef) return other.x === ch.x && other.y === ch.y;
          return getFootprint(pDef, other.x, other.y, other.rotation).some((fc) => fc.x === ch.x && fc.y === ch.y);
        });
        if (!replaced) {
          const c = cellCenter(ch.x, ch.y);
          const rmT = clamp01(sp / 0.56);
          out.push({
            id: `sh-rm-${ch.instanceId}`,
            kind: "remove",
            x: c.x,
            y: c.y,
            ringT: rmT,
            fadeOp: (1 - rmT) * 0.6,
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
        animated.push({ key: grp.instanceId, grp, shiftRole: entry.change.kind, change: entry.change });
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
        const cfg = getCrossoverConfig(ref.cellDef);
        const dA = DIR_DELTA[rotateDir(cfg.laneA.out, ref.piece.rotation)];
        const dB = DIR_DELTA[rotateDir(cfg.laneB.out, ref.piece.rotation)];
        orbs.push({
          key: `sho-${orbB.id}-${k}-B`,
          cellKeyStr: k,
          x: c.x + dB.dx * DUAL_ORB_OFFSET,
          y: c.y + dB.dy * DUAL_ORB_OFFSET,
          value: orbB.value,
          radius: DUAL_ORB_R,
          scale: 1,
          opacity: 1,
          headings: null,
        });
        orbs.push({
          key: `sho-${orbA.id}-${k}-A`,
          cellKeyStr: k,
          x: c.x + dA.dx * DUAL_ORB_OFFSET,
          y: c.y + dA.dy * DUAL_ORB_OFFSET,
          value: orbA.value,
          radius: DUAL_ORB_R,
          scale: 1,
          opacity: 1,
          headings: null,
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

  // Live Orbs: nested at r=15.5 inside machines, full r=19 on tracks, with true engine-order choreography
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
        const cfg = getCrossoverConfig(ref.cellDef);
        const aDir = rotateDir(cfg.laneA.out, ref.piece.rotation);
        const bDir = rotateDir(cfg.laneB.out, ref.piece.rotation);
        const dA = DIR_DELTA[aDir];
        const dB = DIR_DELTA[bDir];
        out.push({
          key: `${prefix}-${orbB.id}-${k}-B`,
          cellKeyStr: k,
          x: c.x + dB.dx * DUAL_ORB_OFFSET,
          y: c.y + dB.dy * DUAL_ORB_OFFSET,
          value: opts.valueForId?.(orbB.id, orbB.value) ?? orbB.value,
          radius: opts.radiusForId?.(orbB.id, DUAL_ORB_R) ?? DUAL_ORB_R,
          scale: opts.scaleForId?.(orbB.id) ?? 1,
          opacity: opts.opacityForId?.(orbB.id, opts.opacity) ?? opts.opacity,
          headings: opts.idHeadings?.get(orbB.id) ?? null,
        });
        out.push({
          key: `${prefix}-${orbA.id}-${k}-A`,
          cellKeyStr: k,
          x: c.x + dA.dx * DUAL_ORB_OFFSET,
          y: c.y + dA.dy * DUAL_ORB_OFFSET,
          value: opts.valueForId?.(orbA.id, orbA.value) ?? orbA.value,
          radius: opts.radiusForId?.(orbA.id, DUAL_ORB_R) ?? DUAL_ORB_R,
          scale: opts.scaleForId?.(orbA.id) ?? 1,
          opacity: opts.opacityForId?.(orbA.id, opts.opacity) ?? opts.opacity,
          headings: opts.idHeadings?.get(orbA.id) ?? null,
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

      const startInfoForOrb = (
        fromX: number,
        fromY: number,
        orbId: number,
      ): { x: number; y: number; fromMachine: boolean; fromDual: boolean } => {
        const c = cellCenter(fromX, fromY);
        const ref = prevMap.get(cellKey(fromX, fromY));
        const fromMachine = ref ? isMachineTile(ref.cellDef.kind) : false;
        if (ref && ref.cellDef.kind === "crossover" && ref.state.orb && ref.state.secondaryOrb) {
          const cfg = getCrossoverConfig(ref.cellDef);
          const isA = ref.state.orb.id === orbId;
          const dir = rotateDir(isA ? cfg.laneA.out : cfg.laneB.out, ref.piece.rotation);
          const d = DIR_DELTA[dir];
          return {
            x: c.x + d.dx * DUAL_ORB_OFFSET,
            y: c.y + d.dy * DUAL_ORB_OFFSET,
            fromMachine: false,
            fromDual: true,
          };
        }
        return { x: c.x, y: c.y, fromMachine, fromDual: false };
      };

      const isDestMachine = (toX: number, toY: number): boolean => {
        const ref = prevMap.get(cellKey(toX, toY)) ?? nextMap.get(cellKey(toX, toY));
        return ref ? isMachineTile(ref.cellDef.kind) : false;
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
              radius: lerp(MACHINE_ORB_R, 10.5, sqT),
              scale: 1,
              opacity: 1,
              headings: null,
            });
          }
        } else if (ev.type === "skim" && ev.side === side) {
          skimSideOrbIds.add(ev.skimOrbId);
        }
      });

      anim.events.forEach((ev, idx) => {
        if (ev.type === "orb_move" && ev.side === side) {
          const fk = cellKey(ev.fromX, ev.fromY);
          movedOrbIds.add(ev.orbId);
          const isSplitChild = splitOrbIds.has(ev.orbId);
          if (isSplitChild && splitSqueezePhase) return;
          const isSkimChild = skimSideOrbIds.has(ev.orbId);
          if (isSkimChild && rawT < 0.18) return;

          const a = startInfoForOrb(ev.fromX, ev.fromY, ev.orbId);
          const b = cellCenter(ev.toX, ev.toY);
          const toMachine = isDestMachine(ev.toX, ev.toY);

          const tMove = isSplitChild ? splitBurstMoveT : isSkimChild ? skimPeelMoveT : moveT;
          let radius: number;
          if (isSplitChild) {
            // Freshly split orb bursts out from r=11 -> 19 (or 11 -> 18.5 -> 15.5 into a machine)
            const burstGrow = lerp(11, ORB_R, easeOutCubic(clamp01(splitBurstRawT / 0.45)));
            radius = toMachine
              ? lerp(burstGrow, MACHINE_ORB_R, easeInOutQuad(clamp01((splitBurstRawT - 0.5) / 0.5)))
              : burstGrow;
          } else if (isSkimChild) {
            // Skimmed 1-orb peels smoothly out the brass side spur from r=9 -> ORB_R / MACHINE_ORB_R
            const peelGrow = lerp(9, ORB_R, easeOutCubic(clamp01(skimPeelRawT / 0.45)));
            radius = toMachine
              ? lerp(peelGrow, MACHINE_ORB_R, easeInOutQuad(clamp01((skimPeelRawT - 0.5) / 0.5)))
              : peelGrow;
          } else if (a.fromDual) {
            radius = lerp(DUAL_ORB_R, toMachine ? MACHINE_ORB_R : ORB_R, moveT);
          } else {
            radius = flowOrbRadius(a.fromMachine, toMachine, rawT);
          }

          orbs.push({
            key: `mv-${ev.orbId}-${idx}`,
            cellKeyStr: fk,
            x: lerp(a.x, b.x, tMove),
            y: lerp(a.y, b.y, tMove),
            value: ev.value,
            radius,
            scale: 1,
            opacity: isSkimChild ? clamp01(skimPeelRawT / 0.2) : 1,
            headings: null,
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
            ? lerp(11, ORB_R, easeOutCubic(clamp01(splitBurstRawT / 0.4)))
            : isSkimChild
              ? lerp(9, ORB_R, easeOutCubic(clamp01(skimPeelRawT / 0.4)))
              : a.fromMachine
                ? MACHINE_ORB_R
                : ORB_R;
          orbs.push({
            key: `sp-${ev.orbId}-${idx}`,
            cellKeyStr: fk,
            x: a.x + d.dx * lerp(0, 46, tMove),
            y: a.y + d.dy * lerp(0, 46, tMove),
            value: ev.value,
            radius: baseR,
            scale: lerp(1, 0.45, tMove),
            opacity: lerp(1, 0, tMove),
            headings: null,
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
          orbs.push({
            key: `bl-${ev.orbId}-${idx}`,
            cellKeyStr: fk,
            x: lerp(a.x, lerp(a.x, b.x, 0.56), approach) + shake,
            y: lerp(a.y, lerp(a.y, b.y, 0.56), approach),
            value: ev.value,
            radius: a.fromMachine ? MACHINE_ORB_R : ORB_R,
            scale: lerp(1, 0.5, fade),
            opacity: 1 - fade,
            headings: null,
          });
        }
      });

      for (const ref of prevMap.values()) {
        if (!ref.state.orb && !ref.state.secondaryOrb) continue;
        pushRefOrbs(orbs, ref, "st", {
          opacity: 1,
          skipIds: movedOrbIds,
        });
      }

      return orbs;
    }

    // =========================================================================
    // PHASES 2..6: SHIELDS → OFFENSE_PLAYER → OFFENSE_RIVAL → MACHINE → SHIFT
    // =========================================================================
    const producedIds = new Set<number>();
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
    const portalWarpOrbIds = new Set<number>();
    const transformByOrbId = new Map<number, { fromValue: number; toValue: number }>();

    anim.events.forEach((ev, idx) => {
      if (ev.type === "produce" && ev.side === side) {
        producedIds.add(ev.orbId);
      } else if (ev.type === "accumulate_charge" && ev.side === side) {
        accumChargeCellKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "accumulate_release" && ev.side === side) {
        accumReleaseById.set(ev.orbId, cellKey(ev.x, ev.y));
      } else if (ev.type === "transform" && ev.side === side) {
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
    const machineStarted = phaseReached(anim, "machine");
    const machineFinished = phasePassed(anim, "machine");
    const machineT = inMachine ? clamp01(anim.phaseProgress) : machineStarted ? 1 : 0;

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

    const radiusForId = (id: number, defaultR: number): number => {
      if (producedIds.has(id) && inMachine) {
        // Producer / Resonator / Reactive Launch: newly produced orb visibly rises out of dark mould (r: 5 -> 15.5)
        return lerp(5, MACHINE_ORB_R, easeOutBack(clamp01(machineT / 0.75), 1.9));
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
        if (machineT < 0.24) return lerp(0.84, 1.32, easeOutCubic(machineT / 0.24));
        return lerp(1.32, 1, easeOutCubic(clamp01((machineT - 0.24) / 0.76)));
      }
      if (transformByOrbId.has(id) && inMachine) {
        if (machineT < 0.22) return lerp(1, 0.88, easeOutCubic(machineT / 0.22));
        return lerp(1.3, 1, easeOutCubic(clamp01((machineT - 0.22) / 0.78)));
      }
      return 1;
    };

    const valueForId = (id: number, defaultVal: number): number => {
      const tr = transformByOrbId.get(id);
      if (!tr) return defaultVal;
      if (!machineStarted || (inMachine && machineT < 0.22)) return tr.fromValue;
      return tr.toValue;
    };

    const opacityForId = (id: number, defaultOp: number): number => {
      if (producedIds.has(id) && inMachine) {
        return defaultOp * clamp01(machineT / 0.22);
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
    const orbs: RenderOrb[] = [];
    for (const ref of activeMap.values()) {
      if (!ref.state.orb && !ref.state.secondaryOrb) continue;
      const k = cellKey(ref.x, ref.y);
      if (excludeShiftCells?.has(k)) continue;
      pushRefOrbs(orbs, ref, "nx", {
        opacity: cellDimOpacity(k),
        skipIds: skipBeforeMachine,
        radiusForId,
        scaleForId,
        valueForId,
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
              });
            }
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
        for (const c of getFootprint(def, ghost.x, ghost.y, ghost.rotation)) {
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

  // Beat-synchronized chamber & flow event FX (clashes/spills in `flow`, shields in `shields`, offense in `offense_*`, machines in `machine`)
  const beatFxItems = createMemo<BeatFxItem[]>(() => {
    const anim = animNow();
    if (!anim) return [];
    const side = props.side;
    const map = cellMap();
    const items: BeatFxItem[] = [];

    if (anim.phase === "flow") {
      // Sync Gate latch snap flash at start of flow [0..0.48]
      if (anim.phaseProgress <= 0.48) {
        const st = clamp01(anim.phaseProgress / 0.48);
        anim.events.forEach((ev, idx) => {
          if (ev.type === "sync_release" && ev.side === side) {
            ev.cells.forEach((cell, ci) => {
              const c = cellCenter(cell.x, cell.y);
              items.push({ id: `fx-sy-${idx}-${ci}`, kind: "sync_snap", x: c.x, y: c.y, t: st });
            });
          }
        });
      }
      // Skimmer side-tap brass spark [0.15..0.8]
      if (anim.phaseProgress >= 0.15 && anim.phaseProgress <= 0.85) {
        const skt = clamp01((anim.phaseProgress - 0.15) / 0.7);
        anim.events.forEach((ev, idx) => {
          if (ev.type === "skim" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            items.push({ id: `fx-sk-${idx}`, kind: "skim_tap", x: c.x, y: c.y, dir: ev.skimDir, t: skt });
          }
        });
      }
      if (anim.phaseProgress >= 0.58) {
        const t = clamp01((anim.phaseProgress - 0.58) / 0.42);
        anim.events.forEach((ev, idx) => {
          if (ev.type === "orb_clash" && ev.side === side) {
            const c = cellCenter(ev.x, ev.y);
            items.push({ id: `fx-cl-${idx}`, kind: "clash", x: c.x, y: c.y, t });
          } else if (ev.type === "orb_spill" && ev.side === side) {
            const edge = cellBorderPoint(ev.fromX, ev.fromY, ev.dir);
            items.push({ id: `fx-sp-${idx}`, kind: "spill", x: edge.x, y: edge.y, dir: ev.dir, t });
          } else if (ev.type === "orb_blocked" && ev.side === side) {
            const c = cellCenter(ev.toX, ev.toY);
            items.push({ id: `fx-bl-${idx}`, kind: "blocked", x: c.x, y: c.y, t });
          }
        });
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
      anim.events.forEach((ev, idx) => {
        if (ev.type === "damage" && ev.sourceSide === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `fx-sf-dm-${idx}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.dmg, t });
        } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === side) {
          const c = cellCenter(ev.fromX, ev.fromY);
          items.push({ id: `fx-sf-sl-${idx}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.slow, t });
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
            label: `+${ev.amount}▮`,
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
          if (ev.momentumStreak != null) {
            items.push({
              id: `fx-mom-${idx}`,
              kind: "momentum_boost",
              x: c.x,
              y: c.y,
              accent: PALETTE.momentum,
              label: `+${ev.momentumStreak}`,
              t,
            });
          } else {
            const ref = map.get(cellKey(ev.x, ev.y));
            const accent = ref?.cellDef.kind === "adder" ? PALETTE.adder : PALETTE.mult;
            items.push({ id: `fx-tr-${idx}`, kind: "transform", x: c.x, y: c.y, accent, t });
          }
        } else if (ev.type === "combine" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `fx-cmb-${idx}`, kind: "combine", x: c.x, y: c.y, accent: PALETTE.combiner, t });
        } else if (ev.type === "produce" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          const accent =
            ev.source === "retaliation"
              ? PALETTE.dmg
              : ev.source === "overflow"
                ? PALETTE.shield
                : ev.source === "resonator"
                  ? PALETTE.resonator
                  : PALETTE.orb;
          items.push({ id: `fx-pr-${idx}`, kind: "produce", x: c.x, y: c.y, accent, t });
        } else if (ev.type === "accumulate_charge" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `fx-ac-${idx}`, kind: "accumulate_charge", x: c.x, y: c.y, t });
        } else if (ev.type === "accumulate_release" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `fx-ar-${idx}`, kind: "accumulate_release", x: c.x, y: c.y, t });
        }
      });
    }

    return items;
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

    // 2. Outgoing Cryo Frost Lance on THIS board during own offense beat
    const ownOffT = offensePhaseProgress(anim, side);
    if (ownOffT >= 0) {
      const sweepT = easeOutCubic(clamp01(ownOffT / 0.28));
      const flareT = clamp01((ownOffT - 0.22) / 0.78);
      const opacity = ownOffT < 0.06 ? clamp01(ownOffT / 0.06) : ownOffT > 0.78 ? clamp01((1 - ownOffT) / 0.22) : 1;
      anim.events.forEach((ev, idx) => {
        if (ev.type === "slow_hit" && ev.sourceSide === side) {
          const c = cellCenter(ev.fromX, ev.fromY);
          out.push({
            id: `cb-co-h-${idx}`,
            kind: "cryo_out",
            x: c.x,
            y: c.y,
            sweepT,
            flareT,
            opacity,
            hit: true,
          });
        } else if (ev.type === "slow_miss" && ev.sourceSide === side) {
          const c = cellCenter(ev.fromX, ev.fromY);
          out.push({
            id: `cb-co-m-${idx}`,
            kind: "cryo_out",
            x: c.x,
            y: c.y,
            sweepT,
            flareT,
            opacity,
            hit: false,
          });
        }
      });
    }

    // 3. Incoming Cryo Frost Lance on THIS board during OPPOSING side's offense beat (synced with EngagementBus!)
    const opposingSide = side === "player" ? "enemy" : "player";
    const oppOffT = offensePhaseProgress(anim, opposingSide);
    if (oppOffT >= 0.24 && oppOffT < 1) {
      // Hits (`slow_hit`): sweep from board edge to struck tile & lock ice brackets
      if (oppOffT >= 0.26) {
        const sweepT = easeOutCubic(clamp01((oppOffT - 0.26) / 0.28));
        const flareT = clamp01((oppOffT - 0.44) / 0.56);
        const opacity = oppOffT < 0.32 ? clamp01((oppOffT - 0.26) / 0.06) : oppOffT > 0.8 ? clamp01((1 - oppOffT) / 0.2) : 1;
        anim.events.forEach((ev, idx) => {
          if (ev.type === "slow_hit" && ev.targetSide === side) {
            const c = cellCenter(ev.targetX, ev.targetY);
            out.push({
              id: `cb-ci-${idx}`,
              kind: "cryo_in",
              x: c.x,
              y: c.y,
              sweepT,
              flareT,
              opacity,
              label: `❄${ev.duration}`,
              hit: true,
            });
          }
        });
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

  // Impact FX: Shield wave & +N badge during `shields`; Cannon bolt & −N badge during own offense beat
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
          items.push({ id: `i-sh-${idx}`, kind: "shield", x: c.x, y: c.y, t, label: `+${ev.value}` });
        }
      });
    }

    const ownOffT = offensePhaseProgress(anim, side);
    if (ownOffT >= 0) {
      anim.events.forEach((ev, idx) => {
        if (ev.type === "damage" && ev.sourceSide === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({ id: `i-dm-${idx}`, kind: "damage", x: c.x, y: c.y, t: ownOffT, label: `−${ev.raw}` });
        }
      });
    }

    return items;
  });

  // Forecast Spotlight Causal Preview Beams (active when hovering/pinning +1, +2, or +3!)
  const forecastBeams = createMemo<ForecastBeamItem[]>(() => {
    if (!props.spotlightForecast || animNow() || !props.nextTickPreview) return [];
    const side = props.side;
    const out: ForecastBeamItem[] = [];
    props.nextTickPreview.events.forEach((ev, idx) => {
      if (ev.type === "shield" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        out.push({ id: `fb-sh-${idx}`, kind: "shield", x: c.x, y: c.y, label: `+${ev.value}` });
      } else if (ev.type === "damage" && ev.sourceSide === side) {
        const c = cellCenter(ev.x, ev.y);
        out.push({ id: `fb-dm-${idx}`, kind: "damage", x: c.x, y: c.y, label: `−${ev.raw}` });
      } else if (ev.type === "slow_hit" && ev.sourceSide === side) {
        const c = cellCenter(ev.fromX, ev.fromY);
        out.push({ id: `fb-co-${idx}`, kind: "cryo_out", x: c.x, y: c.y, hit: true });
      } else if (ev.type === "slow_miss" && ev.sourceSide === side) {
        const c = cellCenter(ev.fromX, ev.fromY);
        out.push({ id: `fb-cm-${idx}`, kind: "cryo_out", x: c.x, y: c.y, hit: false });
      } else if (ev.type === "slow_hit" && ev.targetSide === side) {
        const c = cellCenter(ev.targetX, ev.targetY);
        out.push({ id: `fb-ci-${idx}`, kind: "cryo_in", x: c.x, y: c.y, label: `❄${ev.duration}`, hit: true });
      }
    });
    return out;
  });

  // Ghost placement / move footprint preview with glowing magnetic snap-bridges
  const ghostFootprintData = createMemo(() => {
    const ghost = props.ghostFootprint;
    if (!ghost) return null;
    const def = props.pieceDefs[ghost.defId];
    if (!def) return null;
    const cells = getFootprint(def, ghost.x, ghost.y, ghost.rotation);
    const slabPath = buildPolyominoSlabPath(cells, cellOrigin, CELL_SIZE, GUTTER, 7);
    const map = cellMap();
    const hiddenId = props.hiddenInstanceId;
    const ghostCellKeys = new Set(cells.map((c) => cellKey(c.x, c.y)));

    const snapBridges: SnapBridge[] = [];
    const matedPorts = new Set<string>();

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
        }
      }
    }

    const anchorCenter = cellCenter(ghost.x, ghost.y);
    return {
      ghost,
      cells,
      slabPath,
      snapBridges,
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
    shiftTouchedCellKeys().has(k) ? clamp01((shiftProgress() - 0.8) / 0.15) : 1;
  const allowRotateBadge = () =>
    (props.showRotateAffordance ?? true) &&
    props.side === "player" &&
    !props.ghostFootprint &&
    !props.hiddenInstanceId &&
    !animNow() &&
    !props.isForecastScrub;

  // Front-edge live shield barrier state driven by true engine order (`shields` lock-in → opposing `offense` deflection → `machine` fade if unused)
  const liveShieldPhaseInfo = createMemo(() => {
    const anim = animNow();
    if (!anim) return { visible: true, lockPulseT: 0, deflectT: 0, unusedFadeT: 0 };
    const opposingSide = props.side === "player" ? "enemy" : "player";
    if (!phaseReached(anim, "shields")) {
      return { visible: false, lockPulseT: 0, deflectT: 0, unusedFadeT: 0 };
    }
    if (anim.phase === "shields") {
      const t = clamp01(anim.phaseProgress);
      return {
        visible: t >= 0.22,
        lockPulseT: clamp01((t - 0.22) / 0.78),
        deflectT: 0,
        unusedFadeT: 0,
      };
    }
    const oppOffT = offensePhaseProgress(anim, opposingSide);
    if (oppOffT >= 0) {
      return {
        visible: true,
        lockPulseT: 0,
        deflectT: oppOffT,
        unusedFadeT: 0,
      };
    }
    if (anim.phase === "machine") {
      return {
        visible: true,
        lockPulseT: 0,
        deflectT: 0,
        unusedFadeT: clamp01(anim.phaseProgress),
      };
    }
    if (phasePassed(anim, "machine")) {
      return { visible: true, lockPulseT: 0, deflectT: 0, unusedFadeT: 1 };
    }
    return { visible: true, lockPulseT: 0, deflectT: 0, unusedFadeT: 0 };
  });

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
            const grp = () => entry().grp;
            const shiftRole = () => entry().shiftRole;
            const isShiftAnimated = () => shiftRole() !== "static";
            const piecePoweredSet = () =>
              shiftRole() === "remove" ? preShiftEnemyPowered() : poweredCells();
            const isHovered = () => !isShiftAnimated() && props.hoveredInstanceId === grp().instanceId;
            const isJustPlaced = () => !isShiftAnimated() && props.justPlacedId === grp().instanceId;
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

            const shiftAngleDeg = () => {
              const ch = entry().change;
              if (shiftRole() !== "rotate" || !ch || ch.kind !== "rotate") return 0;
              const sp = shiftProgress();
              const t = shiftRotationEase(clamp01((sp - 0.05) / 0.83));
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
                const ax = grp().anchorCenter.x;
                const ay = grp().anchorCenter.y;
                const angle = shiftAngleDeg();
                return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${angle.toFixed(2)}) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
              }
              if (role === "remove") {
                const cx = grp().centroid.x;
                const cy = grp().centroid.y;
                const t = easeInOutQuad(clamp01(sp / 0.46));
                const dy = lerp(0, -10, t);
                const s = lerp(1, 0.82, t);
                return `translate(${cx.toFixed(1)}, ${(cy + dy).toFixed(2)}) scale(${s.toFixed(4)}) translate(${(-cx).toFixed(1)}, ${(-cy).toFixed(1)})`;
              }
              if (role === "place") {
                const cx = grp().centroid.x;
                const cy = grp().centroid.y;
                const t = easeOutCubic(clamp01((sp - 0.34) / 0.58));
                const dy = lerp(-14, 0, t);
                const s = lerp(1.08, 1.0, t);
                return `translate(${cx.toFixed(1)}, ${(cy + dy).toFixed(2)}) scale(${s.toFixed(4)}) translate(${(-cx).toFixed(1)}, ${(-cy).toFixed(1)})`;
              }
              return undefined;
            };

            const shadowOffsetY = () => {
              const role = shiftRole();
              const sp = shiftProgress();
              if (role === "remove") return lerp(3, 7, easeInOutQuad(clamp01(sp / 0.46)));
              if (role === "place") return lerp(7, 3, easeOutCubic(clamp01((sp - 0.34) / 0.58)));
              return 3;
            };

            const groupOpacity = () => {
              const role = shiftRole();
              const sp = shiftProgress();
              if (role === "remove") {
                if (sp >= 0.46) return 0;
                return lerp(1, 0, clamp01((sp - 0.06) / 0.4));
              }
              if (role === "place") {
                if (sp < 0.34) return 0;
                return clamp01((sp - 0.34) / 0.16);
              }
              if (role === "rotate") return 1;
              return grp().opacity;
            };

            const shiftExtras = () => {
              const role = shiftRole();
              if (role === "static") return null;
              const sp = shiftProgress();
              const dockFade =
                role === "remove"
                  ? 1
                  : role === "rotate"
                    ? 1 - clamp01((sp - 0.78) / 0.14)
                    : 1 - clamp01((sp - 0.8) / 0.14);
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
              for (const ref of grp().cells) {
                if (ref.cellDef.kind !== "resonator") continue;
                const rk = cellKey(ref.x, ref.y);
                const rc = cellCenter(ref.x, ref.y);
                const flashing = resonatorFlashKeys().has(rk);
                for (const wi of getResonatorWings(ref.def, ref.cellIndex)) {
                  const wing = grp().cells.find((w) => w.cellIndex === wi);
                  if (!wing) continue;
                  const wc = cellCenter(wing.x, wing.y);
                  const wingOrb = orbOccupiedCells().has(cellKey(wing.x, wing.y));
                  out.push({
                    key: `rc-${rk}-${wi}`,
                    fromX: wc.x,
                    fromY: wc.y,
                    dist: Math.hypot(rc.x - wc.x, rc.y - wc.y),
                    angleDeg: (Math.atan2(rc.y - wc.y, rc.x - wc.x) * 180) / Math.PI,
                    energized: wingOrb || flashing,
                    flashing,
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

            return (
              <Show when={groupOpacity() > 0.005}>
              <g
                class={[
                  "pcb-piece-group",
                  twistClass(),
                  {
                    "pcb-snap-pop": isJustPlaced() && !twistClass(),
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
                  stroke-width={isShiftAnimated() ? 1.9 : grp().highlighted || isHovered() ? 2.2 : 1.5}
                  stroke-linejoin="round"
                />

                {/* Per-cell surface markers: spacer recess & frozen inner rim */}
                <For each={grp().cells} keyed={(ref) => `surf-${cellKey(ref.x, ref.y)}`}>
                  {(ref) => {
                    const o = () => cellOrigin(ref().x, ref().y);
                    const kind = () => ref().cellDef.kind;
                    const frozen = () => isCellVisiblyFrozen(ref());

                    return (
                      <g pointer-events="none">
                        <Show when={kind() === "spacer"}>
                          <rect
                            x={o().x + 3}
                            y={o().y + 3}
                            width={CELL_SIZE - 6}
                            height={CELL_SIZE - 6}
                            rx={4}
                            fill={PALETTE.slabSpacer}
                          />
                        </Show>

                        {/* Frozen 45° ice-blue hatched inner rim */}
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
                            stroke-opacity={0.75}
                          />
                        </Show>
                      </g>
                    );
                  }}
                </For>

                {/* Internal cell tracks (powered = bold ink + luminous golden flow beads; quiet directional tick ONLY on unpowered conduits!) */}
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
                          altIndex: ref().state.altIndex,
                        },
                      );
                    const isSegPowered = (lane?: "A" | "B") =>
                      lane
                        ? piecePoweredSet().has(crossoverLaneKey(ref().x, ref().y, lane))
                        : piecePoweredSet().has(k());
                    const crossoverOverAngle = () => {
                      if (kind() !== "crossover") return 0;
                      const cfg = getCrossoverConfig(ref().cellDef);
                      return dirAngleDeg(rotateDir(cfg.laneA.out, ref().piece.rotation));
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
                      const flashing = momentumFlashKeys().has(k());
                      const streakHot = Boolean(ref().state.orb?.momentumStreak);
                      return { inDir, outDir, straight, flashing, streakHot };
                    };
                    const skimmerMeta = () => {
                      if (kind() !== "skimmer") return null;
                      const cfg = getSkimmerConfig(ref().cellDef);
                      const mainDir = rotateDir(cfg.primaryDir, ref().piece.rotation);
                      const skimDir = rotateDir(cfg.skimDir, ref().piece.rotation);
                      return { mainDir, skimDir, amount: cfg.skimAmount };
                    };

                    return (
                      <g pointer-events="none">
                        <For each={tracks().segments} keyed={(seg) => seg.key}>
                          {(seg) => {
                            const segPowered = () => isSegPowered(seg().lane);
                            const inactive = () => Boolean(seg().inactive);
                            const isSkimSpur = () => Boolean(seg().skimSpur);
                            const isMomentum = () => kind() === "momentum";
                            const momFlash = () => isMomentum() && momentumFlashKeys().has(k());
                            const strokeCol = () =>
                              isSkimSpur()
                                ? segPowered()
                                  ? PALETTE.skimmer
                                  : "#9A8268"
                                : isMomentum()
                                  ? momFlash()
                                    ? "#F59E0B"
                                    : segPowered()
                                      ? PALETTE.momentum
                                      : "#B88A52"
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
                                {/* Crossover Lane A overpass bridge-clearance halo & rails */}
                                <Show when={seg().bridgeOver}>
                                  <g
                                    transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${crossoverOverAngle()})`}
                                  >
                                    <line
                                      x1={-19}
                                      y1={0}
                                      x2={19}
                                      y2={0}
                                      stroke={PALETTE.slab}
                                      stroke-width={15}
                                      stroke-linecap="butt"
                                    />
                                    <line
                                      x1={-15}
                                      y1={-8}
                                      x2={15}
                                      y2={-8}
                                      stroke={PALETTE.ink2}
                                      stroke-width={1.6}
                                      stroke-linecap="round"
                                      opacity={0.72}
                                    />
                                    <line
                                      x1={-15}
                                      y1={8}
                                      x2={15}
                                      y2={8}
                                      stroke={PALETTE.ink2}
                                      stroke-width={1.6}
                                      stroke-linecap="round"
                                      opacity={0.72}
                                    />
                                  </g>
                                </Show>

                                {/* Momentum Rail copper-amber induction bed */}
                                <Show when={isMomentum()}>
                                  <path
                                    d={seg().d}
                                    fill="none"
                                    stroke={momFlash() ? "#FDE68A" : "#FCECC8"}
                                    stroke-width={momFlash() ? 22 : 18}
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                  />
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

                        {/* Momentum Rail: sleek copper-amber angled parallel induction-coil chevrons */}
                        <Show when={momentumMeta()}>
                          {(mm) => {
                            const coilColor = () => (mm().flashing ? "#F59E0B" : PALETTE.momentum);
                            const coilOp = () => (mm().flashing || mm().streakHot ? 1 : isSegPowered() ? 0.92 : 0.55);
                            return (
                              <Show
                                when={mm().straight}
                                fallback={
                                  <g opacity={coilOp()}>
                                    {/* Entry copper induction chevron */}
                                    <g
                                      transform={`translate(${(c().x + DIR_DELTA[mm().inDir].dx * 22).toFixed(1)}, ${(c().y + DIR_DELTA[mm().inDir].dy * 22).toFixed(1)}) rotate(${dirAngleDeg(opposite(mm().inDir))})`}
                                    >
                                      <polyline
                                        points="-5,-13 4.5,0 -5,13"
                                        fill="none"
                                        stroke={coilColor()}
                                        stroke-width={mm().flashing ? 3.2 : 2.5}
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                      />
                                      <polyline
                                        points="-12,-11 -3.5,0 -12,11"
                                        fill="none"
                                        stroke={coilColor()}
                                        stroke-width={2}
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                        opacity={0.72}
                                      />
                                    </g>
                                    {/* Exit copper induction chevron */}
                                    <g
                                      transform={`translate(${(c().x + DIR_DELTA[mm().outDir].dx * 22).toFixed(1)}, ${(c().y + DIR_DELTA[mm().outDir].dy * 22).toFixed(1)}) rotate(${dirAngleDeg(mm().outDir)})`}
                                    >
                                      <polyline
                                        points="-5,-13 4.5,0 -5,13"
                                        fill="none"
                                        stroke={coilColor()}
                                        stroke-width={mm().flashing ? 3.2 : 2.5}
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                      />
                                      <polyline
                                        points="3,-11 11.5,0 3,11"
                                        fill="none"
                                        stroke={coilColor()}
                                        stroke-width={2}
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                        opacity={0.72}
                                      />
                                    </g>
                                  </g>
                                }
                              >
                                <g
                                  transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${dirAngleDeg(mm().outDir)})`}
                                  opacity={coilOp()}
                                >
                                  <line x1={-32} y1={-13} x2={32} y2={-13} stroke={coilColor()} stroke-width={1.5} stroke-dasharray="6 4" opacity={0.65} />
                                  <line x1={-32} y1={13} x2={32} y2={13} stroke={coilColor()} stroke-width={1.5} stroke-dasharray="6 4" opacity={0.65} />
                                  <polyline
                                    points="-24,-12 -14,0 -24,12"
                                    fill="none"
                                    stroke={coilColor()}
                                    stroke-width={mm().flashing ? 3.2 : 2.4}
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                  />
                                  <polyline
                                    points="-5,-13.5 6,0 -5,13.5"
                                    fill="none"
                                    stroke={coilColor()}
                                    stroke-width={mm().flashing ? 3.4 : 2.7}
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                  />
                                  <polyline
                                    points="14,-12 24,0 14,12"
                                    fill="none"
                                    stroke={coilColor()}
                                    stroke-width={mm().flashing ? 3.2 : 2.4}
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                  />
                                </g>
                              </Show>
                            );
                          }}
                        </Show>

                        {/* Skimmer: brass side-tap siphon collar + crisp '1' tap mark on the side nozzle */}
                        <Show when={skimmerMeta()}>
                          {(sm) => {
                            const dSkim = () => DIR_DELTA[sm().skimDir];
                            const dMain = () => DIR_DELTA[sm().mainDir];
                            const tapX = () => c().x + dSkim().dx * 26 - dMain().dx * 16;
                            const tapY = () => c().y + dSkim().dy * 26 - dMain().dy * 16;
                            const valveX = () => c().x + dSkim().dx * 14;
                            const valveY = () => c().y + dSkim().dy * 14;
                            return (
                              <g>
                                <circle
                                  cx={c().x}
                                  cy={c().y}
                                  r={9}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.skimmer}
                                  stroke-width={2.4}
                                />
                                <circle cx={c().x} cy={c().y} r={3.4} fill={PALETTE.skimmer} />
                                <rect
                                  x={valveX() - 4}
                                  y={valveY() - 4}
                                  width={8}
                                  height={8}
                                  rx={2}
                                  fill="#FEF3C7"
                                  stroke={PALETTE.skimmer}
                                  stroke-width={1.6}
                                />
                                <rect
                                  x={tapX() - 8.5}
                                  y={tapY() - 8.5}
                                  width={17}
                                  height={17}
                                  rx={3.5}
                                  fill={PALETTE.skimmer}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.1}
                                />
                                <text
                                  x={tapX()}
                                  y={tapY() + 0.5}
                                  text-anchor="middle"
                                  dominant-baseline="central"
                                  fill={PALETTE.slab}
                                  font-family="var(--font-mono)"
                                  font-size="10.5"
                                  font-weight={800}
                                >
                                  {sm().amount}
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

                {/* Resonator copper inductive coils bridging both wings across internal gutters into central core */}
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
                            {/* Twin parallel copper bus bars spanning across internal gutter into central chamber */}
                            <line x1={13} y1={-9} x2={coil().dist - MACHINE_HALF + 2} y2={-9} stroke={wireCol()} stroke-width={coil().flashing ? 4.4 : 3.2} stroke-linecap="round" />
                            <line x1={13} y1={9} x2={coil().dist - MACHINE_HALF + 2} y2={9} stroke={wireCol()} stroke-width={coil().flashing ? 4.4 : 3.2} stroke-linecap="round" />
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

                {/* =============================================================
                    EXPERIMENTAL MACHINE CHAMBERS (~68% Housing + r=21 Window)
                    & Corner Status / Echo / Forecast Chips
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
                    const isAccumReady = () =>
                      kind() === "accumulator" &&
                      ref().state.countdown <= 1 &&
                      ref().state.storedValue > 0 &&
                      !frozen();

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
                    const statusInset = () => (frozen() ? 3 : 0);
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

                    return (
                      <g pointer-events="none">
                        {/* ---------------------------------------------------
                            MACHINE CHAMBER HOUSING (Always rendered behind Layer 5 orbs!)
                            66×66 framed chassis + r=21 circular chamber window + bezel emblems
                           --------------------------------------------------- */}
                        <Switch>
                          {/* PRODUCER: framed chassis + dark central mould (r=21) + bezel cadence & value stamp */}
                          <Match when={kind() === "producer"}>
                            <g
                              transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                            >
                              <rect
                                x={-MACHINE_HALF}
                                y={-MACHINE_HALF}
                                width={MACHINE_HALF * 2}
                                height={MACHINE_HALF * 2}
                                rx={10}
                                fill={isProducerStamping() ? "#FDECC8" : machineTintFill("producer")}
                                stroke={PALETTE.ink}
                                stroke-width={2}
                              />
                              {/* Dark recessed circular mould chamber */}
                              <g class={{ "pcb-plunger-armed": isProducerReady() && !hasOrbHere() && !animNow() }}>
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={CHAMBER_R}
                                  fill="#2B2926"
                                  stroke={isProducerReady() ? PALETTE.orb : PALETTE.ink}
                                  stroke-width={isProducerReady() ? 2.2 : 1.8}
                                />
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={17.5}
                                  fill="none"
                                  stroke="rgba(251, 250, 246, 0.2)"
                                  stroke-width={1.1}
                                  stroke-dasharray="4 3"
                                />
                                <Show when={!hasOrbHere()}>
                                  <text
                                    x={0}
                                    y={0.8}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill="rgba(251, 250, 246, 0.72)"
                                    font-family="var(--font-sans)"
                                    font-size="16"
                                    font-weight={800}
                                    transform={counterRotTransform(0, 0)}
                                  >
                                    {ref().cellDef.producer?.value ?? 2}
                                  </text>
                                </Show>
                              </g>
                              {/* TL Bezel: Permanent +N mould rating stamp */}
                              <rect
                                x={-32}
                                y={-32}
                                width={21}
                                height={14}
                                rx={3}
                                fill={PALETTE.ink}
                              />
                              <text
                                x={-21.5}
                                y={-24.6}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9"
                                font-weight={800}
                                transform={counterRotTransform(-21.5, -24.6)}
                              >
                                {`+${ref().cellDef.producer?.value ?? 2}`}
                              </text>
                              {/* TR Bezel: Segmented rectangular cadence ticks */}
                              <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                                {(seg) => {
                                  const total = () => cadenceSegments().length;
                                  const w = 5.5;
                                  const gap = 2;
                                  const startX = () => 31 - (total() * w + (total() - 1) * gap);
                                  return (
                                    <rect
                                      x={startX() + seg().idx * (w + gap)}
                                      y={-30}
                                      width={w}
                                      height={6.5}
                                      rx={1}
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

                          {/* MULTIPLIER: Clean, bold, joyful emerald 2× chamber (ZERO overheat/≤16!) */}
                          <Match when={kind() === "multiplier"}>
                            {(() => {
                              const multCfg = () => getMultiplierConfig(ref().cellDef);
                              return (
                                <g
                                  transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) scale(${isTransformFlash() ? "1.05" : "1"})`}
                                >
                                  <rect
                                    x={-MACHINE_HALF}
                                    y={-MACHINE_HALF}
                                    width={MACHINE_HALF * 2}
                                    height={MACHINE_HALF * 2}
                                    rx={10}
                                    fill={isTransformFlash() ? "#C9EED8" : machineTintFill("multiplier")}
                                    stroke={PALETTE.mult}
                                    stroke-width={isTransformFlash() ? 2.8 : 2.1}
                                  />
                                  {/* Central r=21 circular chamber window */}
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill={PALETTE.slab}
                                    stroke={PALETTE.mult}
                                    stroke-width={isTransformFlash() ? 2.6 : 1.6}
                                    stroke-opacity={isTransformFlash() ? 1 : 0.6}
                                  />
                                  {/* Quiet centered watermark when chamber is empty */}
                                  <Show when={!hasOrbHere()}>
                                    <text
                                      x={0}
                                      y={0.8}
                                      text-anchor="middle"
                                      dominant-baseline="central"
                                      fill={PALETTE.mult}
                                      font-family="var(--font-sans)"
                                      font-size="16.5"
                                      font-weight={800}
                                      opacity={0.78}
                                      transform={counterRotTransform(0, 0)}
                                    >
                                      {`${multCfg().factor}×`}
                                    </text>
                                  </Show>
                                  {/* Permanent bold emerald 2× bezel crest on TL (never collides with chamber orb!) */}
                                  <rect
                                    x={-32}
                                    y={-32}
                                    width={23}
                                    height={15}
                                    rx={3.5}
                                    fill={PALETTE.mult}
                                  />
                                  <text
                                    x={-20.5}
                                    y={-24.2}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-sans)"
                                    font-size="10"
                                    font-weight={800}
                                    transform={counterRotTransform(-20.5, -24.2)}
                                  >
                                    {`${multCfg().factor}×`}
                                  </text>
                                </g>
                              );
                            })()}
                          </Match>

                          {/* ADDER (+2): Teal-emerald booster coil chamber + side ribs + bezel crest */}
                          <Match when={kind() === "adder"}>
                            <g
                              transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) scale(${isTransformFlash() ? "1.05" : "1"})`}
                            >
                              <rect
                                x={-MACHINE_HALF}
                                y={-MACHINE_HALF}
                                width={MACHINE_HALF * 2}
                                height={MACHINE_HALF * 2}
                                rx={10}
                                fill={isTransformFlash() ? "#C3ECE4" : machineTintFill("adder")}
                                stroke={PALETTE.adder}
                                stroke-width={isTransformFlash() ? 2.8 : 2.1}
                              />
                              {/* Diagonal coil rib accents distinguishing +2 booster from 2× multiplier */}
                              <line x1={23} y1={-27} x2={28} y2={-22} stroke={PALETTE.adder} stroke-width={2} stroke-linecap="round" opacity={0.65} />
                              <line x1={-28} y1={22} x2={-23} y2={27} stroke={PALETTE.adder} stroke-width={2} stroke-linecap="round" opacity={0.65} />
                              <line x1={23} y1={27} x2={28} y2={22} stroke={PALETTE.adder} stroke-width={2} stroke-linecap="round" opacity={0.65} />
                              {/* Central r=21 circular chamber window */}
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={PALETTE.adder}
                                stroke-width={isTransformFlash() ? 2.6 : 1.6}
                                stroke-opacity={isTransformFlash() ? 1 : 0.6}
                              />
                              <Show when={!hasOrbHere()}>
                                <text
                                  x={0}
                                  y={0.8}
                                  text-anchor="middle"
                                  dominant-baseline="central"
                                  fill={PALETTE.adder}
                                  font-family="var(--font-sans)"
                                  font-size="16"
                                  font-weight={800}
                                  opacity={0.78}
                                  transform={counterRotTransform(0, 0)}
                                >
                                  {`+${getAdderConfig(ref().cellDef).delta}`}
                                </text>
                              </Show>
                              {/* Permanent bold teal +2 bezel crest on TL */}
                              <rect
                                x={-32}
                                y={-32}
                                width={23}
                                height={15}
                                rx={3.5}
                                fill={PALETTE.adder}
                              />
                              <text
                                x={-20.5}
                                y={-24.2}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-sans)"
                                font-size="10"
                                font-weight={800}
                                transform={counterRotTransform(-20.5, -24.2)}
                              >
                                {`+${getAdderConfig(ref().cellDef).delta}`}
                              </text>
                            </g>
                          </Match>

                          {/* ACCUMULATOR: Amber-ochre reservoir chamber + rising charge level + Σ bezel crest */}
                          <Match when={kind() === "accumulator"}>
                            {(() => {
                              const pulseBoost = () => (isAccumCharging() ? componentActionAnim().accumPulse * 8 : 0);
                              const fillH = () => Math.min(58, 10 + ref().state.storedValue * 4.5 + pulseBoost());
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                  <rect
                                    x={-MACHINE_HALF}
                                    y={-MACHINE_HALF}
                                    width={MACHINE_HALF * 2}
                                    height={MACHINE_HALF * 2}
                                    rx={10}
                                    fill={isAccumCharging() ? "#FDF2D8" : machineTintFill("accumulator")}
                                    stroke={isAccumCharging() ? PALETTE.orb : PALETTE.acc}
                                    stroke-width={isAccumCharging() ? 2.6 : 2.1}
                                  />
                                  {/* Rising reservoir fill gauge inside the chassis */}
                                  <Show when={ref().state.storedValue > 0 || isAccumCharging()}>
                                    <rect
                                      x={-MACHINE_HALF + 3}
                                      y={MACHINE_HALF - 3 - fillH()}
                                      width={(MACHINE_HALF - 3) * 2}
                                      height={fillH()}
                                      rx={7}
                                      fill={
                                        isAccumCharging()
                                          ? "rgba(245, 166, 0, 0.36)"
                                          : isAccumReady()
                                            ? "rgba(180, 83, 9, 0.28)"
                                            : "rgba(180, 83, 9, 0.16)"
                                      }
                                    />
                                  </Show>
                                  {/* Central r=21 circular chamber window */}
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill={PALETTE.slab}
                                    stroke={isAccumCharging() ? PALETTE.orb : PALETTE.acc}
                                    stroke-width={1.7}
                                    stroke-opacity={0.72}
                                  />
                                  <Show when={!hasOrbHere()}>
                                    <text
                                      x={0}
                                      y={0.8}
                                      text-anchor="middle"
                                      dominant-baseline="central"
                                      fill={PALETTE.acc}
                                      font-family="var(--font-sans)"
                                      font-size={ref().state.storedValue >= 10 ? "14" : "16"}
                                      font-weight={800}
                                      transform={counterRotTransform(0, 0)}
                                    >
                                      {ref().state.storedValue > 0 ? ref().state.storedValue : "Σ"}
                                    </text>
                                  </Show>
                                  {/* Permanent Σ / ΣN bezel crest on TL */}
                                  <rect
                                    x={-32}
                                    y={-32}
                                    width={ref().state.storedValue > 0 ? 27 : 21}
                                    height={15}
                                    rx={3.5}
                                    fill={PALETTE.acc}
                                  />
                                  <text
                                    x={ref().state.storedValue > 0 ? -18.5 : -21.5}
                                    y={-24.2}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-mono)"
                                    font-size="9.5"
                                    font-weight={700}
                                  >
                                    {ref().state.storedValue > 0 ? `Σ${ref().state.storedValue}` : "Σ"}
                                  </text>
                                  {/* TR Bezel: Cadence ticks */}
                                  <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                                    {(seg) => {
                                      const total = () => cadenceSegments().length;
                                      const w = 5.5;
                                      const gap = 2;
                                      const startX = () => 31 - (total() * w + (total() - 1) * gap);
                                      return (
                                        <rect
                                          x={startX() + seg().idx * (w + gap)}
                                          y={-30}
                                          width={w}
                                          height={5.5}
                                          rx={1}
                                          fill={seg().filled ? PALETTE.acc : PALETTE.slab}
                                          stroke={PALETTE.acc}
                                          stroke-width={1.1}
                                        />
                                      );
                                    }}
                                  </For>
                                </g>
                              );
                            })()}
                          </Match>

                          {/* ALTERNATOR: Framed steel chamber + bezel-mounted hinged mechanical diverter gate */}
                          <Match when={kind() === "alternator"}>
                            {(() => {
                              const armAngle = () =>
                                alternatorArmAngle(
                                  getAlternatorOutputs(ref().cellDef),
                                  ref().piece.rotation,
                                  ref().state.altIndex,
                                );
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                  <rect
                                    x={-MACHINE_HALF}
                                    y={-MACHINE_HALF}
                                    width={MACHINE_HALF * 2}
                                    height={MACHINE_HALF * 2}
                                    rx={10}
                                    fill={machineTintFill("alternator")}
                                    stroke={PALETTE.alt}
                                    stroke-width={2.1}
                                  />
                                  {/* Machined chassis rivets */}
                                  <For each={CHASSIS_RIVETS} keyed={(rv) => rv.key}>
                                    {(rv) => (
                                      <rect
                                        x={rv().dx - 1.5}
                                        y={rv().dy - 1.5}
                                        width={3}
                                        height={3}
                                        rx={0.6}
                                        fill={PALETTE.alt}
                                        fill-opacity={0.45}
                                      />
                                    )}
                                  </For>
                                  {/* Central r=21 circular chamber window */}
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill={PALETTE.slab}
                                    stroke={PALETTE.alt}
                                    stroke-width={1.7}
                                    stroke-opacity={0.68}
                                  />
                                  {/* Bezel-mounted hinged mechanical diverter pointer (ALWAYS visible around orb!) */}
                                  <g
                                    class="pcb-alt-arm"
                                    style={{ transform: `rotate(${armAngle()}deg)` }}
                                  >
                                    {/* Subtle internal pivot bar when chamber is empty */}
                                    <Show when={!hasOrbHere()}>
                                      <line
                                        x1={-8}
                                        y1={0}
                                        x2={18}
                                        y2={0}
                                        stroke={PALETTE.alt}
                                        stroke-width={2.4}
                                        stroke-linecap="round"
                                        opacity={0.45}
                                      />
                                      <rect
                                        x={-4}
                                        y={-4}
                                        width={8}
                                        height={8}
                                        rx={2}
                                        fill={PALETTE.slab}
                                        stroke={PALETTE.alt}
                                        stroke-width={1.8}
                                      />
                                    </Show>
                                    {/* Bold mechanical gate pointer riding on the outer bezel collar (r = 21..33) */}
                                    <polygon
                                      points="19.5,-5.5 32.5,0 19.5,5.5 22,0"
                                      fill={PALETTE.ink}
                                      stroke={PALETTE.slab}
                                      stroke-width={1.1}
                                      stroke-linejoin="round"
                                    />
                                  </g>
                                  {/* Permanent ⤻ switch bezel crest on TL */}
                                  <rect
                                    x={-32}
                                    y={-32}
                                    width={20}
                                    height={15}
                                    rx={3.5}
                                    fill={PALETTE.alt}
                                  />
                                  <text
                                    x={-22}
                                    y={-24.2}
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
                              );
                            })()}
                          </Match>

                          {/* SPLITTER: Framed prism chamber + squeeze & warm amber-violet flash during dual burst! */}
                          <Match when={kind() === "splitter"}>
                            {(() => {
                              const inDir = () =>
                                DIRECTIONS.find((d) => ref().ports[d] === "input") ?? "S";
                              const squeezing = () => isSplitterSqueezing();
                              const spScale = () => (squeezing() ? componentActionAnim().splitterScale : 1);
                              const spFlash = () => (squeezing() ? componentActionAnim().splitterFlash : 0);
                              return (
                                <g
                                  transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) scale(${spScale().toFixed(3)})`}
                                >
                                  <rect
                                    x={-MACHINE_HALF}
                                    y={-MACHINE_HALF}
                                    width={MACHINE_HALF * 2}
                                    height={MACHINE_HALF * 2}
                                    rx={10}
                                    fill={spFlash() > 0.1 ? "#F6ECFD" : machineTintFill("splitter")}
                                    stroke={spFlash() > 0.1 ? PALETTE.slow : PALETTE.split}
                                    stroke-width={spFlash() > 0.1 ? 2.6 : 2.1}
                                  />
                                  {/* Warm amber-violet squeeze glow inside chassis */}
                                  <Show when={spFlash() > 0.05}>
                                    <rect
                                      x={-MACHINE_HALF + 2}
                                      y={-MACHINE_HALF + 2}
                                      width={(MACHINE_HALF - 2) * 2}
                                      height={(MACHINE_HALF - 2) * 2}
                                      rx={8}
                                      fill={PALETTE.orb}
                                      fill-opacity={spFlash() * 0.24}
                                    />
                                  </Show>
                                  {/* Central r=21 circular prism chamber window */}
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill={PALETTE.slab}
                                    stroke={spFlash() > 0.1 ? PALETTE.orb : PALETTE.split}
                                    stroke-width={spFlash() > 0.1 ? 2.4 : 1.7}
                                    stroke-opacity={spFlash() > 0.1 ? 0.95 : 0.65}
                                  />
                                  {/* Oriented Y-wedge prism collar & subtle internal prism */}
                                  <g transform={`rotate(${dirAngleDeg(inDir())})`}>
                                    {/* Bezel prow marker facing incoming port */}
                                    <polygon
                                      points="31,0 22,-5 24,0 22,5"
                                      fill={spFlash() > 0.1 ? PALETTE.slow : PALETTE.split}
                                    />
                                    <Show when={!hasOrbHere()}>
                                      <polygon
                                        points="12,0 -9,-10.5 -3.5,0 -9,10.5"
                                        fill={PALETTE.split}
                                        fill-opacity={0.78}
                                        stroke={PALETTE.slab}
                                        stroke-width={1}
                                        stroke-linejoin="round"
                                      />
                                      <line
                                        x1={8.5}
                                        y1={0}
                                        x2={-3.5}
                                        y2={0}
                                        stroke={PALETTE.slab}
                                        stroke-width={1.5}
                                        stroke-linecap="round"
                                      />
                                    </Show>
                                  </g>
                                  {/* Permanent ½ bezel crest on TL */}
                                  <rect
                                    x={-32}
                                    y={-32}
                                    width={20}
                                    height={15}
                                    rx={3.5}
                                    fill={spFlash() > 0.1 ? PALETTE.slow : PALETTE.split}
                                  />
                                  <text
                                    x={-22}
                                    y={-24.2}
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

                          {/* DAMAGE SINK: Vermilion rail cannon chamber + protruding front muzzle + recoil */}
                          <Match when={kind() === "damage_sink"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${(c().y + sinkRecoilY()).toFixed(2)})`}>
                              <g transform={`rotate(${sinkFacingAngle()})`}>
                                <rect
                                  x={-MACHINE_HALF}
                                  y={-MACHINE_HALF}
                                  width={MACHINE_HALF * 2}
                                  height={MACHINE_HALF * 2}
                                  rx={10}
                                  fill={machineTintFill("damage_sink")}
                                  stroke={PALETTE.dmg}
                                  stroke-width={2.2}
                                />
                                {/* Protruding directional cannon barrel muzzle on front bezel */}
                                <rect x={-7.5} y={-41} width={15} height={11} rx={2.5} fill={PALETTE.dmg} />
                                <rect x={-4.5} y={-39} width={9} height={3} rx={1} fill={PALETTE.slab} fill-opacity={0.45} />
                                {/* Central r=21 breech chamber window */}
                                <circle
                                  cx={0}
                                  cy={1}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.dmg}
                                  stroke-width={1.8}
                                  stroke-opacity={0.72}
                                />
                                <Show when={!hasOrbHere()}>
                                  <polyline
                                    points="-8,5 0,-3.5 8,5"
                                    fill="none"
                                    stroke={PALETTE.dmg}
                                    stroke-width={2.6}
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    opacity={0.82}
                                  />
                                  <polyline
                                    points="-5,10 0,5 5,10"
                                    fill="none"
                                    stroke={PALETTE.dmg}
                                    stroke-width={1.8}
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    opacity={0.48}
                                  />
                                </Show>
                              </g>
                              {/* Permanent vermilion cannon crest on TL bezel */}
                              <rect x={-32} y={-32} width={20} height={15} rx={3.5} fill={PALETTE.dmg} />
                              <polygon
                                points={props.side === "enemy" ? "-22,-21 -17.5,-28 -26.5,-28" : "-22,-28 -17.5,-21 -26.5,-21"}
                                fill={PALETTE.slab}
                              />
                            </g>
                          </Match>

                          {/* SHIELD SINK: Cobalt Aegis chamber + front shield projector bar + recoil */}
                          <Match when={kind() === "shield_sink"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${(c().y + sinkRecoilY()).toFixed(2)})`}>
                              <g transform={`rotate(${sinkFacingAngle()})`}>
                                <rect
                                  x={-MACHINE_HALF}
                                  y={-MACHINE_HALF}
                                  width={MACHINE_HALF * 2}
                                  height={MACHINE_HALF * 2}
                                  rx={10}
                                  fill={machineTintFill("shield_sink")}
                                  stroke={PALETTE.shield}
                                  stroke-width={2.2}
                                />
                                {/* Front chamfered cobalt shield projector plate */}
                                <polygon
                                  points="-18,-37 18,-37 22,-32 -22,-32"
                                  fill={PALETTE.shield}
                                />
                                {/* Central r=21 Aegis chamber window */}
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.shield}
                                  stroke-width={1.8}
                                  stroke-opacity={0.72}
                                />
                                <Show when={!hasOrbHere()}>
                                  <polygon
                                    points="0,-11.5 10.5,-6 9,5.5 0,12 -9,5.5 -10.5,-6"
                                    fill="#E8EFFC"
                                    stroke={PALETTE.shield}
                                    stroke-width={2}
                                    stroke-linejoin="round"
                                    opacity={0.85}
                                  />
                                </Show>
                              </g>
                              {/* Permanent cobalt ⛨ bezel crest on TL */}
                              <rect x={-32} y={-32} width={20} height={15} rx={3.5} fill={PALETTE.shield} />
                              <text
                                x={-22}
                                y={-24.2}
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

                          {/* SLOW SINK: Violet Cryo Rail chamber + twin front emitter prongs + recoil */}
                          <Match when={kind() === "slow_sink"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${(c().y + sinkRecoilY()).toFixed(2)})`}>
                              <g transform={`rotate(${sinkFacingAngle()})`}>
                                <rect
                                  x={-MACHINE_HALF}
                                  y={-MACHINE_HALF}
                                  width={MACHINE_HALF * 2}
                                  height={MACHINE_HALF * 2}
                                  rx={10}
                                  fill={machineTintFill("slow_sink")}
                                  stroke={PALETTE.slow}
                                  stroke-width={2.2}
                                />
                                {/* Twin violet cryo emitter prongs on front rim */}
                                <rect x={-14} y={-39.5} width={6} height={8.5} rx={1.8} fill={PALETTE.slow} />
                                <rect x={8} y={-39.5} width={6} height={8.5} rx={1.8} fill={PALETTE.slow} />
                                {/* Central r=21 cryo chamber window */}
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={CHAMBER_R}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.slow}
                                  stroke-width={1.8}
                                  stroke-opacity={0.72}
                                />
                                <Show when={!hasOrbHere()}>
                                  <g opacity={0.85}>
                                    <line x1={0} y1={-11} x2={0} y2={11} stroke={PALETTE.slow} stroke-width={2.2} stroke-linecap="round" />
                                    <line x1={-9.5} y1={-5.5} x2={9.5} y2={5.5} stroke={PALETTE.slow} stroke-width={2} stroke-linecap="round" />
                                    <line x1={9.5} y1={-5.5} x2={-9.5} y2={5.5} stroke={PALETTE.slow} stroke-width={2} stroke-linecap="round" />
                                    <rect x={-3.2} y={-3.2} width={6.4} height={6.4} rx={1} fill={PALETTE.slab} stroke={PALETTE.ice} stroke-width={1.5} />
                                  </g>
                                </Show>
                              </g>
                              {/* Permanent violet ❄ bezel crest on TL */}
                              <rect x={-32} y={-32} width={20} height={15} rx={3.5} fill={PALETTE.slow} />
                              <text
                                x={-22}
                                y={-24.2}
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

                          {/* ROTARY PRODUCER: dark central producer mould + swinging switchgate arm collar */}
                          <Match when={kind() === "rotary_producer"}>
                            {(() => {
                              const armAngle = () =>
                                alternatorArmAngle(
                                  getAlternatorOutputs(ref().cellDef),
                                  ref().piece.rotation,
                                  ref().state.altIndex,
                                );
                              return (
                                <g
                                  transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                                >
                                  <rect
                                    x={-MACHINE_HALF}
                                    y={-MACHINE_HALF}
                                    width={MACHINE_HALF * 2}
                                    height={MACHINE_HALF * 2}
                                    rx={10}
                                    fill={isProducerStamping() ? "#FDECC8" : machineTintFill("rotary_producer")}
                                    stroke={PALETTE.ink}
                                    stroke-width={2}
                                  />
                                  {/* Dark recessed circular mould chamber */}
                                  <g class={{ "pcb-plunger-armed": isProducerReady() && !hasOrbHere() && !animNow() }}>
                                    <circle
                                      cx={0}
                                      cy={0}
                                      r={CHAMBER_R}
                                      fill="#2B2926"
                                      stroke={isProducerReady() ? PALETTE.orb : PALETTE.ink}
                                      stroke-width={isProducerReady() ? 2.2 : 1.8}
                                    />
                                    <circle
                                      cx={0}
                                      cy={0}
                                      r={17.5}
                                      fill="none"
                                      stroke="rgba(251, 250, 246, 0.2)"
                                      stroke-width={1.1}
                                      stroke-dasharray="4 3"
                                    />
                                    <Show when={!hasOrbHere()}>
                                      <text
                                        x={0}
                                        y={0.8}
                                        text-anchor="middle"
                                        dominant-baseline="central"
                                        fill="rgba(251, 250, 246, 0.72)"
                                        font-family="var(--font-sans)"
                                        font-size="16"
                                        font-weight={800}
                                        transform={counterRotTransform(0, 0)}
                                      >
                                        {ref().cellDef.producer?.value ?? 2}
                                      </text>
                                    </Show>
                                  </g>
                                  {/* Hinged swinging switchgate pointer riding on the outer bezel collar */}
                                  <g class="pcb-alt-arm" style={{ transform: `rotate(${armAngle()}deg)` }}>
                                    <polygon
                                      points="19.5,-5.5 33,0 19.5,5.5 22.2,0"
                                      fill={PALETTE.ink}
                                      stroke={PALETTE.slab}
                                      stroke-width={1.1}
                                      stroke-linejoin="round"
                                    />
                                  </g>
                                  {/* TL Bezel: Permanent +N⤻ stamp */}
                                  <rect x={-32} y={-32} width={25} height={14} rx={3} fill={PALETTE.ink} />
                                  <text
                                    x={-19.5}
                                    y={-24.6}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-mono)"
                                    font-size="8.5"
                                    font-weight={800}
                                    transform={counterRotTransform(-19.5, -24.6)}
                                  >
                                    {`+${ref().cellDef.producer?.value ?? 2}⤻`}
                                  </text>
                                  {/* TR Bezel: Segmented rectangular cadence ticks */}
                                  <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                                    {(seg) => {
                                      const total = () => cadenceSegments().length;
                                      const w = 5.5;
                                      const gap = 2;
                                      const startX = () => 31 - (total() * w + (total() - 1) * gap);
                                      return (
                                        <rect
                                          x={startX() + seg().idx * (w + gap)}
                                          y={-30}
                                          width={w}
                                          height={6.5}
                                          rx={1}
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
                              );
                            })()}
                          </Match>

                          {/* MANA SINK (Dynamo): Electric teal-gold machined chamber + lightning bolt / battery icon */}
                          <Match when={kind() === "mana_sink"}>
                            {(() => {
                              const manaGain = () => getManaSinkConfig(ref().cellDef).manaGain;
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${(c().y + sinkRecoilY()).toFixed(2)})`}>
                                  <g transform={`rotate(${sinkFacingAngle()})`}>
                                    <rect
                                      x={-MACHINE_HALF}
                                      y={-MACHINE_HALF}
                                      width={MACHINE_HALF * 2}
                                      height={MACHINE_HALF * 2}
                                      rx={10}
                                      fill={machineTintFill("mana_sink")}
                                      stroke={PALETTE.mana}
                                      stroke-width={2.2}
                                    />
                                    {/* Twin teal-gold dynamo terminal posts on front rim */}
                                    <rect x={-16} y={-38.5} width={8} height={7} rx={1.8} fill={PALETTE.mana} />
                                    <rect x={8} y={-38.5} width={8} height={7} rx={1.8} fill={PALETTE.mana} />
                                    <line x1={-8} y1={-35} x2={8} y2={-35} stroke="#D97706" stroke-width={2} stroke-linecap="round" />
                                    {/* Central r=21 chamber window */}
                                    <circle
                                      cx={0}
                                      cy={0}
                                      r={CHAMBER_R}
                                      fill={PALETTE.slab}
                                      stroke={PALETTE.mana}
                                      stroke-width={1.8}
                                      stroke-opacity={0.75}
                                    />
                                    <Show when={!hasOrbHere()}>
                                      {/* Crisp geometric lightning bolt */}
                                      <polygon
                                        points="2.5,-13 -9.5,1.5 -1,1.5 -3.5,13.5 9.5,-1.5 1,-1.5"
                                        fill={PALETTE.mana}
                                        stroke="#14B8A6"
                                        stroke-width={0.9}
                                        stroke-linejoin="round"
                                        opacity={0.9}
                                      />
                                    </Show>
                                  </g>
                                  {/* Permanent electric teal +1▮ bezel crest on TL */}
                                  <rect x={-32} y={-32} width={25} height={15} rx={3.5} fill={PALETTE.mana} />
                                  <text
                                    x={-22.5}
                                    y={-24.2}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.slab}
                                    font-family="var(--font-mono)"
                                    font-size="9"
                                    font-weight={800}
                                  >
                                    {`+${manaGain()}`}
                                  </text>
                                  {/* Tiny rectangular battery segment bar inside crest */}
                                  <rect x={-13.5} y={-28.5} width={4.2} height={8} rx={0.9} fill="#FDE68A" />
                                </g>
                              );
                            })()}
                          </Match>

                          {/* SYNC GATE: Machined slate-steel chamber (bridged by physical horizontal steel latch bar) */}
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
                              return (
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                  <rect
                                    x={-MACHINE_HALF}
                                    y={-MACHINE_HALF}
                                    width={MACHINE_HALF * 2}
                                    height={MACHINE_HALF * 2}
                                    rx={10}
                                    fill={waiting() ? "#FEF7E6" : machineTintFill("sync_gate")}
                                    stroke={waiting() ? PALETTE.momentum : PALETTE.sync}
                                    stroke-width={waiting() ? 2.3 : 2.1}
                                  />
                                  <For each={CHASSIS_RIVETS} keyed={(rv) => rv.key}>
                                    {(rv) => (
                                      <rect
                                        x={rv().dx - 1.5}
                                        y={rv().dy - 1.5}
                                        width={3}
                                        height={3}
                                        rx={0.6}
                                        fill={PALETTE.sync}
                                        fill-opacity={0.5}
                                      />
                                    )}
                                  </For>
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill={PALETTE.slab}
                                    stroke={waiting() ? PALETTE.momentum : PALETTE.sync}
                                    stroke-width={1.8}
                                    stroke-opacity={0.78}
                                  />
                                  <Show when={!hasOrbHere()}>
                                    <g opacity={0.75}>
                                      <line x1={-8} y1={-9} x2={-8} y2={9} stroke={PALETTE.sync} stroke-width={2.6} stroke-linecap="round" />
                                      <line x1={8} y1={-9} x2={8} y2={9} stroke={PALETTE.sync} stroke-width={2.6} stroke-linecap="round" />
                                      <line x1={-8} y1={0} x2={8} y2={0} stroke={PALETTE.momentum} stroke-width={2.4} stroke-linecap="round" />
                                    </g>
                                  </Show>
                                  {/* TL latch crest */}
                                  <rect x={-32} y={-32} width={20} height={15} rx={3.5} fill={waiting() ? PALETTE.momentum : PALETTE.sync} />
                                  <text
                                    x={-22}
                                    y={-24.2}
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

                          {/* RESONATOR: Central copper inductive core flanked by bridged wing pickup coils */}
                          <Match when={kind() === "resonator"}>
                            {(() => {
                              const flashing = () => resonatorFlashKeys().has(k());
                              return (
                                <g
                                  transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                                >
                                  <rect
                                    x={-MACHINE_HALF}
                                    y={-MACHINE_HALF}
                                    width={MACHINE_HALF * 2}
                                    height={MACHINE_HALF * 2}
                                    rx={10}
                                    fill={flashing() ? "#FEF3C7" : machineTintFill("resonator")}
                                    stroke={flashing() ? "#F59E0B" : PALETTE.resonator}
                                    stroke-width={flashing() ? 2.8 : 2.2}
                                  />
                                  {/* Dark bronze recessed inductive mould */}
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill="#3A281A"
                                    stroke={flashing() ? "#F59E0B" : PALETTE.resonator}
                                    stroke-width={flashing() ? 2.6 : 1.9}
                                  />
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={15.5}
                                    fill="none"
                                    stroke={flashing() ? "#FDE68A" : "rgba(253, 230, 138, 0.45)"}
                                    stroke-width={1.4}
                                    stroke-dasharray="4 3"
                                  />
                                  <Show when={!hasOrbHere()}>
                                    <g>
                                      <line x1={-7.5} y1={0} x2={7.5} y2={0} stroke={PALETTE.slab} stroke-width={2.6} stroke-linecap="round" opacity={0.82} />
                                      <line x1={0} y1={-7.5} x2={0} y2={7.5} stroke={PALETTE.slab} stroke-width={2.6} stroke-linecap="round" opacity={0.82} />
                                    </g>
                                  </Show>
                                  {/* TL inductive coil crest */}
                                  <rect x={-32} y={-32} width={21} height={15} rx={3.5} fill={PALETTE.resonator} />
                                  <text
                                    x={-21.5}
                                    y={-24.2}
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

                          {/* REACTIVE PRODUCER: Retaliation Core (vermilion) or Overflow Core (cobalt) */}
                          <Match when={kind() === "reactive_producer"}>
                            {(() => {
                              const isOverflow = () => getReactiveProducerConfig(ref().cellDef).trigger === "shield_wasted";
                              const accent = () => (isOverflow() ? PALETTE.shield : PALETTE.dmg);
                              const tint = () => (isOverflow() ? "#E8EFFC" : "#FCEAE7");
                              const flashTint = () => (isOverflow() ? "#DBEAFE" : "#FEE2E2");
                              const mouldFill = () => (isOverflow() ? "#1E2942" : "#2B2926");
                              return (
                                <g
                                  transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                                >
                                  <rect
                                    x={-MACHINE_HALF}
                                    y={-MACHINE_HALF}
                                    width={MACHINE_HALF * 2}
                                    height={MACHINE_HALF * 2}
                                    rx={10}
                                    fill={isProducerStamping() ? flashTint() : tint()}
                                    stroke={accent()}
                                    stroke-width={isProducerStamping() ? 2.8 : 2.2}
                                  />
                                  {/* Dark recessed reactive producer mould */}
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={CHAMBER_R}
                                    fill={mouldFill()}
                                    stroke={accent()}
                                    stroke-width={2}
                                  />
                                  <Show when={!hasOrbHere()}>
                                    <Show
                                      when={isOverflow()}
                                      fallback={
                                        /* Retaliation: inward-impact cracked chevron + counter spark */
                                        <g>
                                          <polyline
                                            points="-10,-5 0,5 10,-5"
                                            fill="none"
                                            stroke="#FCA5A5"
                                            stroke-width={2.6}
                                            stroke-linecap="round"
                                            stroke-linejoin="round"
                                          />
                                          <polygon points="0,-13 4.8,-5.5 -4.8,-5.5" fill={PALETTE.slab} />
                                          <line x1={-8} y1={10} x2={8} y2={10} stroke={PALETTE.dmg} stroke-width={2.4} stroke-linecap="round" />
                                        </g>
                                      }
                                    >
                                      {/* Overflow: shield-recycle circular emblem */}
                                      <g>
                                        <polygon
                                          points="0,-11 9.5,-5.5 8,5 0,11 -8,5 -9.5,-5.5"
                                          fill="none"
                                          stroke="#BFDBFE"
                                          stroke-width={2.1}
                                          stroke-linejoin="round"
                                        />
                                        <path
                                          d="M -4.2,1.5 A 4.8,4.8 0 1,1 4.2,1.5"
                                          fill="none"
                                          stroke={PALETTE.slab}
                                          stroke-width={1.9}
                                          stroke-linecap="round"
                                        />
                                        <polygon points="4.5,3.5 6.8,-0.5 2.2,0.5" fill={PALETTE.slab} />
                                      </g>
                                    </Show>
                                  </Show>
                                  {/* TL Bezel Crest */}
                                  <rect x={-32} y={-32} width={23} height={15} rx={3.5} fill={accent()} />
                                  <text
                                    x={-20.5}
                                    y={-24.2}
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

                          {/* PORTAL IN: Magenta-plum concentric inward converging vortex chamber */}
                          <Match when={kind() === "portal_in"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <rect
                                x={-MACHINE_HALF}
                                y={-MACHINE_HALF}
                                width={MACHINE_HALF * 2}
                                height={MACHINE_HALF * 2}
                                rx={10}
                                fill={machineTintFill("portal_in")}
                                stroke={PALETTE.portal}
                                stroke-width={2.2}
                              />
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={PALETTE.portal}
                                stroke-width={2}
                              />
                              {/* Inward converging spiral arcs */}
                              <g class="pcb-portal-swirl">
                                <path d="M -15,-4 A 15.5,15.5 0 0,1 11,-11" fill="none" stroke={PALETTE.portal} stroke-width={2.4} stroke-linecap="round" />
                                <path d="M 15,4 A 15.5,15.5 0 0,1 -11,11" fill="none" stroke={PALETTE.portal} stroke-width={2.4} stroke-linecap="round" />
                                <path d="M -8,6 A 9.8,9.8 0 0,1 8,-6" fill="none" stroke={PALETTE.portal} stroke-width={2} stroke-linecap="round" opacity={0.78} />
                                <path d="M 8,-6 A 9.8,9.8 0 0,1 -8,6" fill="none" stroke={PALETTE.portal} stroke-width={1.6} stroke-dasharray="4 4" stroke-linecap="round" opacity={0.55} />
                              </g>
                              <Show when={!hasOrbHere()}>
                                <circle cx={0} cy={0} r={4.5} fill={PALETTE.portal} />
                              </Show>
                              {/* Inward bezel arrows */}
                              <polygon points="0,-24 3.6,-29.5 -3.6,-29.5" fill={PALETTE.portal} />
                              <polygon points="24,0 29.5,3.6 29.5,-3.6" fill={PALETTE.portal} />
                              <polygon points="-24,0 -29.5,3.6 -29.5,-3.6" fill={PALETTE.portal} />
                              {/* TL Bezel Crest */}
                              <rect x={-32} y={-32} width={22} height={15} rx={3.5} fill={PALETTE.portal} />
                              <text
                                x={-21}
                                y={-24.2}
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

                          {/* PORTAL OUT: Magenta-plum concentric outward expanding rings chamber */}
                          <Match when={kind() === "portal_out"}>
                            <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                              <rect
                                x={-MACHINE_HALF}
                                y={-MACHINE_HALF}
                                width={MACHINE_HALF * 2}
                                height={MACHINE_HALF * 2}
                                rx={10}
                                fill={machineTintFill("portal_out")}
                                stroke={PALETTE.portal}
                                stroke-width={2.2}
                              />
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={PALETTE.portal}
                                stroke-width={2}
                              />
                              {/* Outward expanding concentric rings */}
                              <circle cx={0} cy={0} r={14.5} fill="none" stroke={PALETTE.portal} stroke-width={2} stroke-dasharray="6 4" opacity={0.85} />
                              <circle cx={0} cy={0} r={8.2} fill="none" stroke={PALETTE.portal} stroke-width={2.1} opacity={0.9} />
                              <Show when={!hasOrbHere()}>
                                <circle cx={0} cy={0} r={3} fill={PALETTE.portal} fill-opacity={0.4} stroke={PALETTE.portal} stroke-width={1.4} />
                              </Show>
                              {/* Outward bezel arrows */}
                              <polygon points="0,-30.5 3.6,-25 -3.6,-25" fill={PALETTE.portal} />
                              <polygon points="30.5,0 25,3.6 25,-3.6" fill={PALETTE.portal} />
                              <polygon points="-30.5,0 -25,3.6 -25,-3.6" fill={PALETTE.portal} />
                              {/* TL Bezel Crest */}
                              <rect x={-32} y={-32} width={22} height={15} rx={3.5} fill={PALETTE.portal} />
                              <text
                                x={-21}
                                y={-24.2}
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

                          {/* COMBINER: Clean emerald-teal framed fusion chamber (+) */}
                          <Match when={kind() === "combiner"}>
                            <g
                              transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) scale(${isCombineFlash() ? "1.06" : "1"})`}
                            >
                              <rect
                                x={-MACHINE_HALF}
                                y={-MACHINE_HALF}
                                width={MACHINE_HALF * 2}
                                height={MACHINE_HALF * 2}
                                rx={10}
                                fill={isCombineFlash() ? "#CCFBF1" : machineTintFill("combiner")}
                                stroke={PALETTE.combiner}
                                stroke-width={isCombineFlash() ? 2.8 : 2.1}
                              />
                              {/* Subtle corner convergence ticks */}
                              <polyline points="23,-27 27,-23" stroke={PALETTE.combiner} stroke-width={2} stroke-linecap="round" opacity={0.6} />
                              <polyline points="-27,23 -23,27" stroke={PALETTE.combiner} stroke-width={2} stroke-linecap="round" opacity={0.6} />
                              <polyline points="23,27 27,23" stroke={PALETTE.combiner} stroke-width={2} stroke-linecap="round" opacity={0.6} />
                              {/* Central r=21 fusion aperture */}
                              <circle
                                cx={0}
                                cy={0}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                stroke={PALETTE.combiner}
                                stroke-width={isCombineFlash() ? 2.6 : 1.7}
                                stroke-opacity={isCombineFlash() ? 1 : 0.72}
                              />
                              <Show when={!hasOrbHere()}>
                                <g opacity={0.85}>
                                  <line x1={-10} y1={0} x2={10} y2={0} stroke={PALETTE.combiner} stroke-width={3.6} stroke-linecap="round" />
                                  <line x1={0} y1={-10} x2={0} y2={10} stroke={PALETTE.combiner} stroke-width={3.6} stroke-linecap="round" />
                                </g>
                              </Show>
                              {/* Permanent emerald-teal + bezel crest on TL */}
                              <rect x={-32} y={-32} width={20} height={15} rx={3.5} fill={PALETTE.combiner} />
                              <text
                                x={-22}
                                y={-24.2}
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

                          {/* SPACER: quiet machined cross-dimple */}
                          <Match when={kind() === "spacer"}>
                            <g>
                              <line
                                x1={c().x - 9}
                                y1={c().y}
                                x2={c().x + 9}
                                y2={c().y}
                                stroke={PALETTE.ink3}
                                stroke-width={2}
                                stroke-linecap="round"
                              />
                              <line
                                x1={c().x}
                                y1={c().y - 9}
                                x2={c().x}
                                y2={c().y + 9}
                                stroke={PALETTE.ink3}
                                stroke-width={2}
                                stroke-linecap="round"
                              />
                            </g>
                          </Match>
                        </Switch>

                        {/* ---------------------------------------------------
                            ZONE TOP-RIGHT (TR): Status (Frozen) or Hover ↻
                           --------------------------------------------------- */}
                        <Switch>
                          <Match when={frozen()}>
                            <g>
                              <rect
                                x={o().x + CELL_SIZE - 33 - 2.5}
                                y={o().y + 8.5}
                                width={27}
                                height={16}
                                rx={3}
                                fill={PALETTE.ice}
                              />
                              <text
                                x={o().x + CELL_SIZE - 19.5 - 2.5}
                                y={o().y + 17}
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
                                x={o().x + CELL_SIZE - 25}
                                y={o().y + 6}
                                width={19}
                                height={19}
                                rx={3.5}
                                fill={PALETTE.ink}
                              />
                              <text
                                x={o().x + CELL_SIZE - 15.5}
                                y={o().y + 16}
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
                              x={o().x + 5 + statusInset()}
                              y={o().y + CELL_SIZE - 21 - statusInset()}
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
                              x={o().x + CELL_SIZE - 5 - statusInset()}
                              y={o().y + CELL_SIZE - 21 - statusInset()}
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
                        const splitGap = () => (sb().releasing ? lerp(0, 14, sb().snapT) : 0);
                        const pinColorA = () =>
                          sb().releasing || sb().bothReady
                            ? PALETTE.mult
                            : sb().loadedA
                              ? "#F59E0B"
                              : PALETTE.slab;
                        const pinColorB = () =>
                          sb().releasing || sb().bothReady
                            ? PALETTE.mult
                            : sb().loadedB
                              ? "#F59E0B"
                              : PALETTE.slab;
                        return (
                          <g transform={`translate(${sb().midX.toFixed(1)}, ${sb().midY.toFixed(1)}) rotate(${sb().angleDeg.toFixed(1)})`}>
                            <Show
                              when={sb().releasing}
                              fallback={
                                /* Solidly closed horizontal machined steel latch bar */
                                <g>
                                  <rect
                                    x={-halfSpan()}
                                    y={-5.5}
                                    width={halfSpan() * 2}
                                    height={11}
                                    rx={3.2}
                                    fill={PALETTE.sync}
                                    stroke={PALETTE.slab}
                                    stroke-width={1.4}
                                  />
                                  <line
                                    x1={-halfSpan() + 7}
                                    y1={0}
                                    x2={halfSpan() - 7}
                                    y2={0}
                                    stroke={sb().bothReady ? "#6EE7B7" : PALETTE.slab}
                                    stroke-width={1.8}
                                    stroke-linecap="round"
                                    opacity={0.8}
                                  />
                                  {/* Center lock clasp */}
                                  <rect
                                    x={-5.5}
                                    y={-7}
                                    width={11}
                                    height={14}
                                    rx={2.5}
                                    fill={sb().bothReady ? PALETTE.mult : "#334155"}
                                    stroke={PALETTE.slab}
                                    stroke-width={1.2}
                                  />
                                </g>
                              }
                            >
                              {/* Snapped-open twin retracting steel latch halves + bright release flash */}
                              <g>
                                <rect
                                  x={-halfSpan() - splitGap() * 0.35}
                                  y={-5.5}
                                  width={Math.max(10, halfSpan() - splitGap() * 0.5)}
                                  height={11}
                                  rx={3}
                                  fill={PALETTE.sync}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.3}
                                />
                                <rect
                                  x={splitGap() * 0.85}
                                  y={-5.5}
                                  width={Math.max(10, halfSpan() - splitGap() * 0.5)}
                                  height={11}
                                  rx={3}
                                  fill={PALETTE.sync}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.3}
                                />
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={lerp(6, 18, sb().snapT)}
                                  fill="#FDE68A"
                                  fill-opacity={(1 - sb().snapT) * 0.65}
                                  stroke="#F59E0B"
                                  stroke-width={2}
                                  opacity={1 - sb().snapT}
                                />
                              </g>
                            </Show>
                            {/* Left & Right Chamber Lock Pins (light up amber when that half holds a waiting orb!) */}
                            <circle
                              cx={-halfSpan() + 5}
                              cy={0}
                              r={3.8}
                              fill={pinColorA()}
                              stroke={PALETTE.sync}
                              stroke-width={1.4}
                            />
                            <circle
                              cx={halfSpan() - 5}
                              cy={0}
                              r={3.8}
                              fill={pinColorB()}
                              stroke={PALETTE.sync}
                              stroke-width={1.4}
                            />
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
                  opacity={baseOp() * dimFactor() * shiftFactor()}
                />
                <Show when={seam().flowActive}>
                  <line
                    x1={seam().x1}
                    y1={seam().y1}
                    x2={seam().x2}
                    y2={seam().y2}
                    class="pcb-track-flow"
                    opacity={dimFactor() * shiftFactor()}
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
                opacity={dimFactor() * shiftSeamFactor(seam().cellKey)}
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
                opacity={dimFactor() * shiftSeamFactor(seam().cellKey)}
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
              const inVortexT = () => clamp01(wt() / 0.48);
              const outBurstT = () => clamp01((wt() - 0.5) / 0.5);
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
                  {/* Contracting vortex ring at portal_in during shrink */}
                  <Show when={isWarp() && wt() < 0.5}>
                    <circle
                      cx={pt().from.x}
                      cy={pt().from.y}
                      r={lerp(30, 8, easeOutCubic(inVortexT()))}
                      fill="none"
                      stroke={PALETTE.portal}
                      stroke-width={2.6}
                      stroke-dasharray="6 4"
                      opacity={1 - inVortexT() * 0.75}
                    />
                  </Show>
                  {/* Expanding exit ring at portal_out during expansion */}
                  <Show when={isWarp() && wt() >= 0.48}>
                    <circle
                      cx={pt().to.x}
                      cy={pt().to.y}
                      r={lerp(10, 40, easeOutCubic(outBurstT()))}
                      fill="#E879F9"
                      fill-opacity={(1 - outBurstT()) * 0.2}
                      stroke={PALETTE.portal}
                      stroke-width={lerp(3.2, 1.2, outBurstT())}
                      opacity={1 - outBurstT()}
                    />
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 5: Live Orbs (r=19 on tracks, r=15.5 nested INSIDE Machine Chambers!)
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
            />
          )}
        </For>
      </g>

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

                  {/* Incoming Board Edge -> Frozen Target Tile dashed violet-ice lance */}
                  <Match when={fb().kind === "cryo_in"}>
                    {(() => {
                      const ey = () => boardEdgeY();
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={ey()}
                            x2={bx()}
                            y2={by()}
                            stroke={PALETTE.slab}
                            stroke-width={5.8}
                            stroke-linecap="round"
                            opacity={0.7}
                          />
                          <line
                            x1={bx()}
                            y1={ey()}
                            x2={bx()}
                            y2={by()}
                            stroke={PALETTE.slow}
                            stroke-width={3}
                            stroke-dasharray="5 4"
                            stroke-linecap="round"
                            class="pcb-cryo-ghost"
                          />
                          <polygon
                            points={`${bx()},${by() - 18} ${bx() + 18},${by()} ${bx()},${by() + 18} ${bx() - 18},${by()}`}
                            fill={PALETTE.ice}
                            fill-opacity={0.18}
                            stroke={PALETTE.slow}
                            stroke-width={1.8}
                            stroke-dasharray="4 3"
                          />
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

      {/* =====================================================================
          LAYER 6: True Engine-Order Choreography FX
         ===================================================================== */}

      {/* Flow — Enhanced Splitter Warm Amber-Violet Prism Burst & Diverging Rays */}
      <Show when={flowSplitFx().length > 0}>
        <g pointer-events="none">
          <For each={flowSplitFx()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const fade = () => 1 - easeOutCubic(t());
              const d1 = () => DIR_DELTA[fx().primaryDir];
              const d2 = () => DIR_DELTA[fx().secondaryDir];
              const reach = () => lerp(12, 42, easeOutCubic(t()));
              const prismSize = () => lerp(12, 28, easeOutCubic(t()));
              return (
                <g opacity={fade()}>
                  {/* Amber-violet prism shock diamond */}
                  <polygon
                    points={`${fx().x},${fx().y - prismSize()} ${fx().x + prismSize()},${fx().y} ${fx().x},${fx().y + prismSize()} ${fx().x - prismSize()},${fx().y}`}
                    fill={PALETTE.orb}
                    fill-opacity={0.28}
                    stroke={PALETTE.slow}
                    stroke-width={2.4}
                    stroke-linejoin="round"
                  />
                  {/* Crisp diverging dual burst rays along both output nozzles */}
                  <line
                    x1={fx().x + d1().dx * 6}
                    y1={fx().y + d1().dy * 6}
                    x2={fx().x + d1().dx * reach()}
                    y2={fx().y + d1().dy * reach()}
                    stroke={PALETTE.slow}
                    stroke-width={6}
                    stroke-opacity={0.35}
                    stroke-linecap="round"
                  />
                  <line
                    x1={fx().x + d1().dx * 6}
                    y1={fx().y + d1().dy * 6}
                    x2={fx().x + d1().dx * reach()}
                    y2={fx().y + d1().dy * reach()}
                    stroke={PALETTE.orb}
                    stroke-width={3}
                    stroke-linecap="round"
                  />
                  <line
                    x1={fx().x + d2().dx * 6}
                    y1={fx().y + d2().dy * 6}
                    x2={fx().x + d2().dx * reach()}
                    y2={fx().y + d2().dy * reach()}
                    stroke={PALETTE.slow}
                    stroke-width={6}
                    stroke-opacity={0.35}
                    stroke-linecap="round"
                  />
                  <line
                    x1={fx().x + d2().dx * 6}
                    y1={fx().y + d2().dy * 6}
                    x2={fx().x + d2().dx * reach()}
                    y2={fx().y + d2().dy * reach()}
                    stroke={PALETTE.orb}
                    stroke-width={3}
                    stroke-linecap="round"
                  />
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Beat-Scoped Chamber & Event FX (Flow Clash/Spill/Block, Sink Chamber Flash, Machine Transform/Produce/Accumulate) */}
      <Show when={beatFxItems().length > 0}>
        <g pointer-events="none">
          <For each={beatFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const fade = () => 1 - clamp01((t() - 0.5) / 0.5);
              return (
                <g opacity={fade()}>
                  {/* Producer / Resonator / Reactive: crisp pressure ring expanding around dark mould */}
                  <Show when={fx().kind === "produce"}>
                    <circle
                      cx={fx().x}
                      cy={fx().y}
                      r={lerp(16, 40, easeOutCubic(t()))}
                      fill="none"
                      stroke={fx().accent ?? PALETTE.orb}
                      stroke-width={lerp(3.4, 1.0, easeOutCubic(t()))}
                      stroke-opacity={1 - easeOutCubic(t())}
                    />
                  </Show>

                  {/* Dynamo (mana_sink): upward teal-gold energy spark burst + floating +1▮ badge */}
                  <Show when={fx().kind === "mana_spark"}>
                    {(() => {
                      const rise = () => easeOutCubic(t());
                      const floatY = () => fx().y - 18 - rise() * 22;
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
                          {/* Upward electric teal-gold spark rays */}
                          <line
                            x1={fx().x}
                            y1={fx().y - 12}
                            x2={fx().x}
                            y2={fx().y - 26 - rise() * 18}
                            stroke="#F59E0B"
                            stroke-width={3}
                            stroke-linecap="round"
                          />
                          <line
                            x1={fx().x - 10}
                            y1={fx().y - 10}
                            x2={fx().x - 16 - rise() * 8}
                            y2={fx().y - 22 - rise() * 14}
                            stroke={PALETTE.mana}
                            stroke-width={2.4}
                            stroke-linecap="round"
                          />
                          <line
                            x1={fx().x + 10}
                            y1={fx().y - 10}
                            x2={fx().x + 16 + rise() * 8}
                            y2={fx().y - 22 - rise() * 14}
                            stroke={PALETTE.mana}
                            stroke-width={2.4}
                            stroke-linecap="round"
                          />
                          <Show when={fx().label}>
                            <rect
                              x={fx().x - 21}
                              y={floatY() - 10}
                              width={42}
                              height={20}
                              rx={4}
                              fill={PALETTE.mana}
                              stroke={PALETTE.slab}
                              stroke-width={1.4}
                            />
                            <text
                              x={fx().x}
                              y={floatY() + 0.6}
                              text-anchor="middle"
                              dominant-baseline="central"
                              fill="#FDE68A"
                              font-family="var(--font-mono)"
                              font-size="11.5"
                              font-weight={800}
                            >
                              {fx().label}
                            </text>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Combiner: bright emerald-teal double fusion ring expanding around aperture */}
                  <Show when={fx().kind === "combine"}>
                    <g>
                      <circle
                        cx={fx().x}
                        cy={fx().y}
                        r={lerp(CHAMBER_R, 44, easeOutCubic(t()))}
                        fill="rgba(13, 148, 136, 0.16)"
                        stroke={PALETTE.combiner}
                        stroke-width={lerp(3.6, 1.2, easeOutCubic(t()))}
                        stroke-opacity={1 - easeOutCubic(t())}
                      />
                      <circle
                        cx={fx().x}
                        cy={fx().y}
                        r={lerp(12, 30, easeOutCubic(t()))}
                        fill="none"
                        stroke="#5EEAD4"
                        stroke-width={2.2}
                        stroke-opacity={(1 - easeOutCubic(t())) * 0.9}
                      />
                    </g>
                  </Show>

                  {/* Momentum Rail: bright gold induction flash + crisp floating +streak pop! */}
                  <Show when={fx().kind === "momentum_boost"}>
                    {(() => {
                      const rise = () => easeOutCubic(t());
                      const floatY = () => fx().y - 16 - rise() * 20;
                      return (
                        <g>
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={lerp(18, 38, rise())}
                            fill="rgba(245, 158, 11, 0.16)"
                            stroke="#F59E0B"
                            stroke-width={lerp(3.2, 1.2, rise())}
                          />
                          <Show when={fx().label}>
                            <rect
                              x={fx().x - 16}
                              y={floatY() - 9.5}
                              width={32}
                              height={19}
                              rx={4}
                              fill={PALETTE.momentum}
                              stroke={PALETTE.slab}
                              stroke-width={1.3}
                            />
                            <text
                              x={fx().x}
                              y={floatY() + 0.6}
                              text-anchor="middle"
                              dominant-baseline="central"
                              fill={PALETTE.slab}
                              font-family="var(--font-mono)"
                              font-size="11.5"
                              font-weight={800}
                            >
                              {fx().label}
                            </text>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Sync Gate latch snap release flash */}
                  <Show when={fx().kind === "sync_snap"}>
                    <rect
                      x={fx().x - 24 - easeOutCubic(t()) * 10}
                      y={fx().y - 24 - easeOutCubic(t()) * 10}
                      width={48 + easeOutCubic(t()) * 20}
                      height={48 + easeOutCubic(t()) * 20}
                      rx={8}
                      fill="rgba(245, 158, 11, 0.16)"
                      stroke="#F59E0B"
                      stroke-width={2.4}
                    />
                  </Show>

                  {/* Skimmer brass siphon tap spark */}
                  <Show when={fx().kind === "skim_tap"}>
                    {(() => {
                      const d = () => DIR_DELTA[fx().dir ?? "E"];
                      const reach = () => lerp(8, 32, easeOutCubic(t()));
                      return (
                        <g>
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={lerp(8, 18, easeOutCubic(t()))}
                            fill="none"
                            stroke={PALETTE.skimmer}
                            stroke-width={2.2}
                          />
                          <line
                            x1={fx().x + d().dx * 6}
                            y1={fx().y + d().dy * 6}
                            x2={fx().x + d().dx * reach()}
                            y2={fx().y + d().dy * reach()}
                            stroke="#F59E0B"
                            stroke-width={3}
                            stroke-linecap="round"
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Capacitor absorbs: warm amber charge flash */}
                  <Show when={fx().kind === "accumulate_charge"}>
                    <rect
                      x={fx().x - 24 - easeOutCubic(t()) * 6}
                      y={fx().y - 24 - easeOutCubic(t()) * 6}
                      width={48 + easeOutCubic(t()) * 12}
                      height={48 + easeOutCubic(t()) * 12}
                      rx={8}
                      fill="rgba(245, 166, 0, 0.16)"
                      stroke={PALETTE.orb}
                      stroke-width={2.5}
                      opacity={1 - easeOutCubic(t())}
                    />
                  </Show>

                  {/* Capacitor releases: bright amber discharge ring */}
                  <Show when={fx().kind === "accumulate_release"}>
                    <g>
                      <circle
                        cx={fx().x}
                        cy={fx().y}
                        r={lerp(15, 44, easeOutCubic(t()))}
                        fill="rgba(245, 166, 0, 0.12)"
                        stroke={PALETTE.orb}
                        stroke-width={lerp(3.6, 1.2, easeOutCubic(t()))}
                        stroke-opacity={1 - easeOutCubic(t())}
                      />
                      <circle
                        cx={fx().x}
                        cy={fx().y}
                        r={lerp(10, 30, easeOutCubic(t()))}
                        fill="none"
                        stroke={PALETTE.acc}
                        stroke-width={1.8}
                        stroke-dasharray="5 4"
                        stroke-opacity={(1 - easeOutCubic(t())) * 0.8}
                      />
                    </g>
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
                            r={lerp(CHAMBER_R, 36, easeOutCubic(flashT()))}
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

                  {/* Clash: 4 crisp geometric diagonal shards */}
                  <Show when={fx().kind === "clash"}>
                    <g stroke={PALETTE.dmg} stroke-width={2.6} stroke-linecap="round">
                      <For each={CLASH_SHARD_ANGLES} keyed={false}>
                        {(angle) => {
                          const r1 = () => 8 + easeOutCubic(t()) * 10;
                          const r2 = () => 18 + easeOutCubic(t()) * 16;
                          return (
                            <line
                              x1={fx().x + Math.cos(angle()) * r1()}
                              y1={fx().y + Math.sin(angle()) * r1()}
                              x2={fx().x + Math.cos(angle()) * r2()}
                              y2={fx().y + Math.sin(angle()) * r2()}
                            />
                          );
                        }}
                      </For>
                    </g>
                  </Show>

                  {/* Spill: crisp amber blot + vermilion cross at leaking nozzle */}
                  <Show when={fx().kind === "spill"}>
                    <g>
                      <circle
                        cx={fx().x}
                        cy={fx().y}
                        r={6 + easeOutCubic(t()) * 8}
                        fill={PALETTE.orb}
                        fill-opacity={0.35}
                        stroke={PALETTE.dmg}
                        stroke-width={2}
                      />
                      <line
                        x1={fx().x - 5}
                        y1={fx().y - 5}
                        x2={fx().x + 5}
                        y2={fx().y + 5}
                        stroke={PALETTE.dmg}
                        stroke-width={2.2}
                        stroke-linecap="round"
                      />
                      <line
                        x1={fx().x + 5}
                        y1={fx().y - 5}
                        x2={fx().x - 5}
                        y2={fx().y + 5}
                        stroke={PALETTE.dmg}
                        stroke-width={2.2}
                        stroke-linecap="round"
                      />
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

                  {/* Transform: crisp emerald / teal-emerald ring expanding around machine chamber */}
                  <Show when={fx().kind === "transform"}>
                    <circle
                      cx={fx().x}
                      cy={fx().y}
                      r={lerp(CHAMBER_R, 38, easeOutCubic(t()))}
                      fill="none"
                      stroke={fx().accent ?? PALETTE.mult}
                      stroke-width={2.6}
                    />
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

                  <Show when={beam().kind === "cryo_in"}>
                    {(() => {
                      const edgeY = () => boardEdgeY();
                      const headY = () => lerp(edgeY(), by(), beam().sweepT);
                      const ft = () => beam().flareT;
                      const burstSize = () => lerp(14, 34, easeOutCubic(ft()));
                      const bracketOffset = () => lerp(34, 22, easeOutBack(clamp01(ft() / 0.55)));
                      const floatY = () => by() - 22 - easeOutCubic(ft()) * 16;
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={edgeY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.ice}
                            stroke-width={9}
                            stroke-opacity={0.32}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={edgeY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slow}
                            stroke-width={3.8}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={edgeY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.4}
                            stroke-linecap="round"
                          />
                          <Show when={ft() > 0}>
                            <g>
                              <polygon
                                points={`${bx()},${by() - burstSize()} ${bx() + burstSize()},${by()} ${bx()},${by() + burstSize()} ${bx() - burstSize()},${by()}`}
                                fill={PALETTE.ice}
                                fill-opacity={(1 - ft()) * 0.34}
                                stroke={PALETTE.slow}
                                stroke-width={2.2}
                                opacity={1 - ft() * 0.85}
                              />
                              <g stroke={PALETTE.ice} stroke-width={2.8} stroke-linecap="round" stroke-linejoin="round" fill="none">
                                <For each={CRYO_LOCK_CORNERS} keyed={(cn) => cn.key}>
                                  {(cn) => {
                                    const cxp = () => bx() + cn().sx * bracketOffset();
                                    const cyp = () => by() + cn().sy * bracketOffset();
                                    const arm = 9;
                                    return (
                                      <polyline
                                        points={`${cxp() - cn().sx * arm},${cyp()} ${cxp()},${cyp()} ${cxp()},${cyp() - cn().sy * arm}`}
                                      />
                                    );
                                  }}
                                </For>
                              </g>
                              <Show when={beam().label}>
                                <rect
                                  x={bx() - 20}
                                  y={floatY() - 10}
                                  width={40}
                                  height={20}
                                  rx={4}
                                  fill={PALETTE.ice}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.4}
                                />
                                <text
                                  x={bx()}
                                  y={floatY() + 0.8}
                                  text-anchor="middle"
                                  dominant-baseline="central"
                                  fill={PALETTE.slab}
                                  font-family="var(--font-mono)"
                                  font-size="11.5"
                                  font-weight={700}
                                >
                                  {beam().label}
                                </text>
                              </Show>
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

      {/* Impact FX: Shield Plate Wave (`shields`) & Cannon Pulse Bolt (`offense_*`) */}
      <Show when={impactFxItems().length > 0}>
        <g pointer-events="none">
          <For each={impactFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const fade = () => 1 - clamp01((t() - 0.65) / 0.35);
              const floatY = () => fx().y - 20 - easeOutCubic(t()) * 18;
              return (
                <g opacity={fade()}>
                  <Show when={fx().kind === "damage"}>
                    <g>
                      <line
                        x1={fx().x}
                        y1={fx().y}
                        x2={fx().x}
                        y2={lerp(fx().y, frontEdgeY(), easeOutCubic(clamp01(t() * 1.45)))}
                        stroke={PALETTE.dmg}
                        stroke-width={5.5}
                        stroke-linecap="round"
                        stroke-opacity={0.35}
                      />
                      <line
                        x1={fx().x}
                        y1={lerp(fx().y, frontEdgeY(), easeOutCubic(clamp01(t() * 1.45 - 0.35)))}
                        x2={fx().x}
                        y2={lerp(fx().y, frontEdgeY(), easeOutCubic(clamp01(t() * 1.45)))}
                        stroke={PALETTE.dmg}
                        stroke-width={3.4}
                        stroke-linecap="round"
                      />
                      <rect
                        x={fx().x - 22}
                        y={floatY() - 11}
                        width={44}
                        height={22}
                        rx={4}
                        fill={PALETTE.dmg}
                      />
                      <text
                        x={fx().x}
                        y={floatY() + 0.8}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-sans)"
                        font-size="13"
                        font-weight={800}
                      >
                        {fx().label}
                      </text>
                    </g>
                  </Show>

                  <Show when={fx().kind === "shield"}>
                    <g>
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
                      <rect
                        x={fx().x - 21}
                        y={floatY() - 11}
                        width={42}
                        height={22}
                        rx={4}
                        fill={PALETTE.shield}
                      />
                      <text
                        x={fx().x}
                        y={floatY() + 0.8}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-sans)"
                        font-size="13"
                        font-weight={800}
                      >
                        {fx().label}
                      </text>
                    </g>
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Shift FX: Subtle Curved Rotation Arc (`rotate`) & Crisp Mechanical Settle Halo (`place`/`upgrade`) */}
      <Show when={shiftFxItems().length > 0}>
        <g pointer-events="none">
          <For each={shiftFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              return (
                <Switch>
                  {/* Pure Tile Rotation: sleek curved directional rotation arc + crisp arrowhead (ZERO red replacement flash!) */}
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
                          </g>
                        </Show>
                      );
                    })()}
                  </Match>

                  {/* Newly Placed / Upgraded Module: crisp subtle mechanical settle halo tracing its exact slab */}
                  <Match when={fx().kind === "place" || fx().kind === "upgrade"}>
                    {(() => {
                      const s = () => lerp(1.0, 1.045, easeOutCubic(fx().ringT));
                      const sw = () => lerp(4.2, 1.2, easeOutCubic(fx().ringT));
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
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 6B: Front-Edge Cobalt Shield Barrier (Locks in during `shields`!)
         ===================================================================== */}
      <Show when={props.shieldBanner}>
        {(banner) => {
          const isActive = () => banner().blocked > 0 || banner().incomingRaw > 0;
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

          const groupOpacity = () => {
            if (!isLive()) return 1;
            const info = spInfo();
            if (!info.visible) return 0;
            const lockIn = info.lockPulseT > 0 ? clamp01(info.lockPulseT / 0.28) : 1;
            if (!isActive() && info.unusedFadeT > 0) {
              return lerp(1, 0.25, easeOutCubic(info.unusedFadeT)) * shiftFade();
            }
            return lockIn * shiftFade();
          };

          const labelText = () => {
            const b = banner();
            if (isActive()) {
              if (b.mode === "live") return `⛨ ${b.blocked}`;
              return b.blocked < b.incomingRaw
                ? `⛨ ${b.blocked}/${b.incomingRaw}`
                : `⛨ ${b.blocked}`;
            }
            return `⛨ ${b.amount} ⊘`;
          };

          const ariaText = () => {
            const b = banner();
            if (isActive()) {
              return b.blocked < b.incomingRaw
                ? `Shield blocks ${b.blocked} of ${b.incomingRaw} damage`
                : `Shield blocks ${b.blocked} damage`;
            }
            return `Shield ${b.amount} unused`;
          };

          const pillW = () => Math.max(54, Math.min(barW() - 16, Math.round(labelText().length * 8.4 + 22)));
          const pillLeft = () => cx() - pillW() / 2;

          return (
            <Show when={groupOpacity() > 0.01}>
              <g pointer-events="none" opacity={groupOpacity()} aria-label={ariaText()}>
                <Show
                  when={isActive()}
                  fallback={
                    <g>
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
                        stroke-opacity={0.82}
                      />
                      <rect
                        x={pillLeft()}
                        y={by() - 10}
                        width={pillW()}
                        height={20}
                        rx={4}
                        fill="#F4F6FC"
                        stroke={PALETTE.shield}
                        stroke-width={1.5}
                        stroke-dasharray="4.5 3"
                        stroke-opacity={0.88}
                      />
                      <text
                        x={cx()}
                        y={by() + 0.6}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill="#3B5EA6"
                        font-family="var(--font-sans)"
                        font-size="11.5"
                        font-weight={800}
                        letter-spacing="0.02em"
                      >
                        {labelText()}
                      </text>
                    </g>
                  }
                >
                  <g>
                    {/* Live lock-in glow (`shields`) & deflection ripple (opposing `offense_*`) */}
                    <Show when={isLive()}>
                      <line
                        x1={barX0() + 4}
                        y1={by()}
                        x2={barX1() - 4}
                        y2={by()}
                        stroke={PALETTE.shield}
                        stroke-width={
                          spInfo().deflectT > 0
                            ? lerp(14, 7, easeOutCubic(spInfo().deflectT))
                            : spInfo().lockPulseT > 0
                              ? lerp(15, 9, easeOutCubic(spInfo().lockPulseT))
                              : 9
                        }
                        stroke-opacity={
                          spInfo().deflectT > 0
                            ? lerp(0.46, 0.16, spInfo().deflectT)
                            : spInfo().lockPulseT > 0
                              ? lerp(0.5, 0.24, spInfo().lockPulseT)
                              : 0.24
                        }
                        stroke-linecap="round"
                      />
                      <Show when={spInfo().deflectT > 0 && spInfo().deflectT < 1}>
                        <line
                          x1={cx() - (barW() * lerp(0.55, 1.08, easeOutCubic(spInfo().deflectT))) / 2}
                          y1={by() + outSign() * lerp(3, 16, easeOutCubic(spInfo().deflectT))}
                          x2={cx() + (barW() * lerp(0.55, 1.08, easeOutCubic(spInfo().deflectT))) / 2}
                          y2={by() + outSign() * lerp(3, 16, easeOutCubic(spInfo().deflectT))}
                          stroke={PALETTE.shield}
                          stroke-width={lerp(2.8, 1.0, easeOutCubic(spInfo().deflectT))}
                          stroke-opacity={(1 - spInfo().deflectT) * 0.82}
                          stroke-linecap="round"
                        />
                      </Show>
                    </Show>

                    <path
                      d={solidPlatePath()}
                      fill={PALETTE.shield}
                      stroke={PALETTE.slab}
                      stroke-width={1}
                      stroke-linejoin="round"
                    />
                    <rect
                      x={pillLeft()}
                      y={by() - 10}
                      width={pillW()}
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
                      {labelText()}
                    </text>
                  </g>
                </Show>
              </g>
            </Show>
          );
        }}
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
                      altIndex: 0,
                    });
                  const crossoverOverAngle = () => {
                    if (kind() !== "crossover") return 0;
                    const cfg = getCrossoverConfig(cell().cellDef);
                    return dirAngleDeg(rotateDir(cfg.laneA.out, gd().ghost.rotation));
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
                  return (
                    <g opacity={0.82}>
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
                                    : kind() === "momentum"
                                      ? PALETTE.momentum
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
                      {/* Subtle chamber outline on ghost machines */}
                      <Show when={isMachineTile(kind())}>
                        {(() => {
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
                            <>
                              <rect
                                x={c().x - MACHINE_HALF}
                                y={c().y - MACHINE_HALF}
                                width={MACHINE_HALF * 2}
                                height={MACHINE_HALF * 2}
                                rx={10}
                                fill={ghostFill()}
                                fill-opacity={0.75}
                                stroke={ghostAccent()}
                                stroke-width={2}
                              />
                              <circle
                                cx={c().x}
                                cy={c().y}
                                r={CHAMBER_R}
                                fill={PALETTE.slab}
                                fill-opacity={0.85}
                                stroke={ghostAccent()}
                                stroke-width={1.5}
                              />
                            </>
                          );
                        })()}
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
            const isBlocked = () => blockedSet().has(cellKey(cell().x, cell().y));
            return (
              <rect
                class={[
                  "pcb-hit-cell",
                  {
                    "pcb-hit-cell--grab": hasDraggablePiece(),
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
    </svg>
  );
}
