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
  getMultiplierConfig,
  getPieceCells,
  inBounds,
  opposite,
  rotateDir,
} from "../engine/geometry";
import { getBoardCellMap } from "../engine/simulation";
import type { BoardCellRef } from "../engine/simulation";
import type { BoardState, Direction, PlacedPiece, Rotation, ScriptedChange } from "../engine/types";
import {
  alternatorArmAngle,
  BOARD_PAD,
  boardViewBox,
  buildCellTracks,
  buildPolyominoSlabPath,
  CELL_SIZE,
  CELL_STRIDE,
  cellBorderPoint,
  cellCenter,
  cellOrigin,
  clamp01,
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
  lerp,
  orbColorProfile,
  PALETTE,
  tileAccentColor,
} from "./svgHelpers";
import type { OrbHeadingForecast, Point } from "./svgHelpers";
import { animBeats, sideAnim } from "./uiTypes";
import type { CellEcho, PcbBoardProps, TickAnimationState } from "./uiTypes";

const CLASH_SHARD_ANGLES: readonly number[] = [
  Math.PI * 0.25,
  Math.PI * 0.75,
  Math.PI * 1.25,
  Math.PI * 1.75,
];

const OVERHEAT_SPARK_ANGLES: readonly number[] = [
  0,
  Math.PI * 0.25,
  Math.PI * 0.5,
  Math.PI * 0.75,
  Math.PI,
  Math.PI * 1.25,
  Math.PI * 1.5,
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

const ALT_RIVETS: ReadonlyArray<{ key: string; dx: number; dy: number }> = [
  { key: "tl", dx: -11, dy: -11 },
  { key: "tr", dx: 11, dy: -11 },
  { key: "bl", dx: -11, dy: 11 },
  { key: "br", dx: 11, dy: 11 },
];

interface RenderPieceGroup {
  instanceId: string;
  piece: PlacedPiece;
  cells: BoardCellRef[];
  slabPath: string;
  anchorCenter: Point;
  centroid: Point;
  canRotate: boolean;
  dimmed: boolean;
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

interface ResolveFxItem {
  id: string;
  kind:
    | "transform"
    | "clash"
    | "spill"
    | "blocked"
    | "overheat"
    | "produce"
    | "accumulate_charge"
    | "accumulate_release"
    | "sink_flash";
  x: number;
  y: number;
  dir?: Direction;
  accent?: string;
  attemptedValue?: number;
  threshold?: number;
}

interface FlowSplitFxItem {
  id: string;
  x: number;
  y: number;
  primaryDir: Direction;
  secondaryDir: Direction;
}

interface CausalBeamFxItem {
  id: string;
  kind: "shield_beam" | "cryo_out" | "cryo_in";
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
  label?: string;
}

interface RemovedShiftPiece {
  instanceId: string;
  slabPath: string;
  anchorCenter: Point;
  cells: BoardCellRef[];
  replaced: boolean;
}

interface ShiftFxItem {
  id: string;
  kind: "rotate" | "place" | "upgrade" | "remove";
  x: number;
  y: number;
  label: string;
  ringT: number;
  pillT: number;
}

/**
 * Beat marks matching App.tsx's choreographies: 3-beat / 4-beat `Sync` ticks, or this board's
 * own local sub-window in a staggered tick (the animation is already per-side, see `sideAnim`).
 */
function tickBeats(anim: TickAnimationState) {
  return animBeats(anim);
}

/**
 * Keeps the rival board's pre-script piece geometry during `resolve` and `impact`
 * while merging post-tick runtime `cellStates` for surviving pieces.
 */
function buildPreShiftEnemyBoard(prevBoard: BoardState, nextBoard: BoardState): BoardState {
  const nextById = new Map(nextBoard.pieces.map((p) => [p.instanceId, p]));
  const pieces: PlacedPiece[] = prevBoard.pieces.map((prevPiece) => {
    const nextPiece = nextById.get(prevPiece.instanceId);
    if (nextPiece) {
      return {
        ...prevPiece,
        cellStates: nextPiece.cellStates,
      };
    }
    return {
      ...prevPiece,
      cellStates: prevPiece.cellStates.map((cs) => ({ ...cs, orb: null, secondaryOrb: null })),
    };
  });
  return {
    ...nextBoard,
    pieces,
  };
}

/** Shortest signed rotation delta in degrees from `from` to `to` (e.g. `3 → 0` is `+90°`, `0 → 3` is `-90°`). */
function shortestRotationDeltaDeg(from: Rotation, to: Rotation): number {
  const rawSteps = (((to - from) % 4) + 4) % 4;
  const signedSteps = rawSteps === 3 ? -1 : rawSteps;
  return signedSteps * 90;
}

function headingNotchColor(kind: OrbHeadingForecast["kind"]): string {
  switch (kind) {
    case "spill":
    case "overheat":
      return PALETTE.dmg;
    case "clash":
      return PALETTE.orbHot;
    case "blocked":
      return PALETTE.ice;
    case "move":
    default:
      return PALETTE.ink;
  }
}

const ORB_R = 19;
const DUAL_ORB_R = 14;
const DUAL_ORB_OFFSET = 22;

function OrbNode(props: {
  x: number;
  y: number;
  value: number;
  radius?: number;
  scale?: number;
  opacity?: number;
  headings?: readonly OrbHeadingForecast[] | null;
  forecastScrub?: boolean;
}) {
  const profile = () => orbColorProfile(props.value);
  const scale = () => props.scale ?? 1;
  const baseOpacity = () => props.opacity ?? 1;
  const contentOpacity = () => (props.forecastScrub ? 0.78 : 1);
  const r = () => props.radius ?? ORB_R;
  const compact = () => r() <= 15;
  const notchReach = () => (compact() ? 5.6 : 7.5);
  const notchHalf = () => (compact() ? 4.4 : 5.5);
  const fontSize = () => {
    if (compact()) return props.value >= 10 ? "11.5" : "13";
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
        {/* Crisp Heading Notch(es) or Bold Ice-Blue Stop Bar (⊤) on orb rim */}
        <Show when={props.headings && props.headings.length > 0}>
          <For each={props.headings ?? []} keyed={(h) => h.dir}>
            {(h) => {
              const angle = () => dirAngleDeg(h().dir);
              const col = () => headingNotchColor(h().kind);
              return (
                <g transform={`rotate(${angle()})`}>
                  <Show
                    when={h().kind === "blocked"}
                    fallback={
                      <>
                        <g class={{ "pcb-overheat-pulse": h().kind === "overheat" }}>
                          <polygon
                            points={`${r() - 1},${-notchHalf()} ${r() + notchReach()},0 ${r() - 1},${notchHalf()}`}
                            fill={col()}
                            stroke={PALETTE.slab}
                            stroke-width={1.4}
                            stroke-linejoin="round"
                          />
                          <Show when={h().kind === "overheat"}>
                            <g transform={`translate(${(r() + notchReach() + 6.5).toFixed(1)}, 0) rotate(${-angle()})`}>
                              <rect
                                x={-5.5}
                                y={-6}
                                width={11}
                                height={12}
                                rx={2.5}
                                fill={PALETTE.dmg}
                                stroke={PALETTE.slab}
                                stroke-width={1.2}
                              />
                              <text
                                x={0}
                                y={0.6}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-sans)"
                                font-size="9.5"
                                font-weight={900}
                              >
                                !
                              </text>
                            </g>
                          </Show>
                        </g>
                        <Show when={h().kind === "clash"}>
                          <polyline
                            points={`${r() + notchReach() - 1},${-notchHalf()} ${r() + notchReach() + 4.5},0 ${r() + notchReach() - 1},${notchHalf()}`}
                            fill="none"
                            stroke={col()}
                            stroke-width={2}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </Show>
                      </>
                    }
                  >
                    {/* Crisp bold perpendicular ice-blue stop bar (⊤) across the heading edge */}
                    <g stroke-linecap="round" stroke-linejoin="round">
                      <line x1={r() - 1} y1={0} x2={r() + 5.5} y2={0} stroke={PALETTE.slab} stroke-width={5.6} />
                      <line x1={r() + 5.5} y1={-7.5} x2={r() + 5.5} y2={7.5} stroke={PALETTE.slab} stroke-width={6.2} />
                      <line x1={r() - 1} y1={0} x2={r() + 5.5} y2={0} stroke={PALETTE.ice} stroke-width={3.2} />
                      <line x1={r() + 5.5} y1={-7.5} x2={r() + 5.5} y2={7.5} stroke={PALETTE.ice} stroke-width={3.6} />
                    </g>
                  </Show>
                </g>
              );
            }}
          </For>
        </Show>

        {/* Solid flat orb body (ONLY live orbs are circles!) */}
        <circle
          cx={0}
          cy={0}
          r={r()}
          fill={profile().fill}
          stroke={profile().stroke}
          stroke-width={compact() ? 1.8 : 2}
          stroke-dasharray={props.forecastScrub ? "3.5 2.5" : undefined}
        />

        {/* Crisp centered Archivo 800 numeral */}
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
  /** This board's view of the tick: its own local progress & phase in staggered mode. */
  const sideAnimation = createMemo(() => sideAnim(props.animation, props.side));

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

  // Switch displayed board to nextState once flow beat finishes, preserving pre-script enemy pieces until shift
  const displayBoard = createMemo(() => {
    const anim = sideAnimation();
    if (!anim) return props.board;
    const { flowEnd } = tickBeats(anim);
    if (anim.progress < flowEnd) return anim.prevState[props.side].board;
    if (props.side === "enemy" && anim.hasShift && anim.phase !== "shift") {
      return buildPreShiftEnemyBoard(anim.prevState.enemy.board, anim.nextState.enemy.board);
    }
    return anim.nextState[props.side].board;
  });

  const cellMap = createMemo(() => getBoardCellMap(displayBoard(), props.pieceDefs));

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

  // Cells that currently have an orb covering their center (so component glyph yields cleanly)
  const orbOccupiedCells = createMemo(() => {
    const set = new Set<string>();
    const anim = sideAnimation();
    if (anim) {
      const { flowEnd } = tickBeats(anim);
      if (anim.progress >= flowEnd) {
        const nextMap = getBoardCellMap(anim.nextState[props.side].board, props.pieceDefs);
        for (const ref of nextMap.values()) {
          if (ref.state.orb || ref.state.secondaryOrb) set.add(cellKey(ref.x, ref.y));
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

  // Transform cells flashing during the Resolve beat
  const transformingCellKeys = createMemo(() => {
    const anim = sideAnimation();
    const set = new Set<string>();
    if (!anim) return set;
    const { flowEnd, impactStart, impactSpan } = tickBeats(anim);
    if (anim.progress < flowEnd || anim.progress > impactStart + impactSpan * 0.35) return set;
    for (const ev of anim.events) {
      if (ev.type === "transform" && ev.side === props.side) {
        set.add(cellKey(ev.x, ev.y));
      }
    }
    return set;
  });

  // Per-component mechanical action states during resolve / early impact
  const componentActionAnim = createMemo(() => {
    const anim = sideAnimation();
    const producerStampKeys = new Set<string>();
    const accumChargeKeys = new Set<string>();
    const firingSinkKeys = new Set<string>();
    if (!anim) {
      return {
        resolveT: -1,
        producerStampScale: 1,
        accumPulse: 0,
        sinkRecoilOffset: 0,
        producerStampKeys,
        accumChargeKeys,
        firingSinkKeys,
      };
    }
    const { flowEnd, impactStart, impactSpan } = tickBeats(anim);
    const resolveSpan = Math.max(0.05, impactStart - flowEnd);
    const inResolve = anim.progress >= flowEnd && anim.progress < impactStart;
    const resolveT = inResolve ? clamp01((anim.progress - flowEnd) / resolveSpan) : -1;

    // Producer mould-stamp recoil: dips to 0.84 as it stamps out the orb, rebounds to 1.05, settles to 1.0
    let producerStampScale = 1;
    if (inResolve) {
      if (resolveT < 0.25) {
        producerStampScale = lerp(1.0, 0.84, easeOutCubic(resolveT / 0.25));
      } else if (resolveT < 0.62) {
        producerStampScale = lerp(0.84, 1.05, easeOutCubic((resolveT - 0.25) / 0.37));
      } else {
        producerStampScale = lerp(1.05, 1.0, easeOutCubic((resolveT - 0.62) / 0.38));
      }
    }

    // Capacitor fill-bar surge pulse during resolve
    const accumPulse = inResolve ? Math.sin(clamp01(resolveT / 0.85) * Math.PI) : 0;

    // Sink icon recoil (3.5 units opposite firing direction) as chamber fires into cannon / shield / cryo beam
    let sinkRecoilMag = 0;
    const recoilStart = flowEnd + resolveSpan * 0.25;
    const recoilPeak = flowEnd + resolveSpan * 0.62;
    const recoilEnd = impactStart + impactSpan * 0.42;
    if (anim.progress >= recoilStart && anim.progress <= recoilEnd) {
      if (anim.progress <= recoilPeak) {
        sinkRecoilMag = easeOutCubic(clamp01((anim.progress - recoilStart) / Math.max(0.02, recoilPeak - recoilStart)));
      } else {
        sinkRecoilMag = 1 - easeOutCubic(clamp01((anim.progress - recoilPeak) / Math.max(0.02, recoilEnd - recoilPeak)));
      }
    }
    const recoilSign = props.side === "player" ? 1 : -1;
    const sinkRecoilOffset = recoilSign * 3.5 * sinkRecoilMag;

    for (const ev of anim.events) {
      if (ev.type === "produce" && ev.side === props.side && inResolve) {
        producerStampKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "accumulate_charge" && ev.side === props.side && inResolve) {
        accumChargeKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "damage" && ev.sourceSide === props.side && sinkRecoilMag > 0.01) {
        firingSinkKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "shield" && ev.side === props.side && sinkRecoilMag > 0.01) {
        firingSinkKeys.add(cellKey(ev.x, ev.y));
      } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === props.side && sinkRecoilMag > 0.01) {
        firingSinkKeys.add(cellKey(ev.fromX, ev.fromY));
      }
    }

    return {
      resolveT,
      producerStampScale,
      accumPulse,
      sinkRecoilOffset,
      producerStampKeys,
      accumChargeKeys,
      firingSinkKeys,
    };
  });

  // Beat 4 (Shift) metadata on the rival board when scriptedChanges animate
  const activeShiftChanges = createMemo<ScriptedChange[]>(() => {
    const anim = sideAnimation();
    if (!anim || props.side !== "enemy" || !anim.hasShift || anim.phase !== "shift") return [];
    return anim.scriptedChanges ?? [];
  });

  const shiftProgress = () => sideAnimation()?.shiftProgress ?? 0;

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

  // Cells belonging to actively rotating/stamping pieces so static Layer 4 seams fade in after the motion settles
  const shiftTouchedCellKeys = createMemo(() => {
    const set = new Set<string>();
    for (const ch of activeShiftChanges()) {
      if (ch.kind !== "rotate" && ch.kind !== "place") continue;
      const def = props.pieceDefs[ch.defId];
      if (!def) continue;
      const rot = ch.kind === "rotate" ? ch.toRotation : ch.rotation;
      for (const c of getFootprint(def, ch.x, ch.y, rot)) {
        set.add(cellKey(c.x, c.y));
      }
    }
    return set;
  });

  // Removed rival pieces shrinking & fading out during early Beat 4 (`shift`)
  const shiftRemovedPieces = createMemo<RemovedShiftPiece[]>(() => {
    const anim = sideAnimation();
    const changes = activeShiftChanges();
    if (!anim || changes.length === 0) return [];
    const prevBoard = anim.prevState.enemy.board;
    const prevMap = getBoardCellMap(prevBoard, props.pieceDefs);
    const out: RemovedShiftPiece[] = [];
    for (const ch of changes) {
      if (ch.kind !== "remove") continue;
      const piece = prevBoard.pieces.find((p) => p.instanceId === ch.instanceId);
      if (!piece) continue;
      const def = props.pieceDefs[piece.defId];
      if (!def) continue;
      const footprint = getPieceCells(piece, def);
      const refs: BoardCellRef[] = [];
      for (const fp of footprint) {
        const ref = prevMap.get(cellKey(fp.x, fp.y));
        if (ref) refs.push(ref);
      }
      if (refs.length === 0) continue;
      const replaced = changes.some((c) => c.kind === "place" && c.x === ch.x && c.y === ch.y);
      out.push({
        instanceId: piece.instanceId,
        slabPath: buildPolyominoSlabPath(refs, cellOrigin, CELL_SIZE, GUTTER, 7),
        anchorCenter: cellCenter(piece.x, piece.y),
        cells: refs,
        replaced,
      });
    }
    return out;
  });

  // Mechanical ring pulses & vermilion stamp badges during Beat 4 (`shift`) — icon-only!
  const shiftFxItems = createMemo<ShiftFxItem[]>(() => {
    const changes = activeShiftChanges();
    if (changes.length === 0) return [];
    const sp = shiftProgress();
    const out: ShiftFxItem[] = [];
    for (const ch of changes) {
      const c = cellCenter(ch.x, ch.y);
      if (ch.kind === "rotate") {
        out.push({
          id: `sh-rot-${ch.instanceId}`,
          kind: "rotate",
          x: c.x,
          y: c.y,
          label: "↻",
          ringT: clamp01((sp - 0.08) / 0.84),
          pillT: clamp01((sp - 0.08) / 0.92),
        });
      } else if (ch.kind === "place") {
        const isUpgrade = changes.some((other) => other.kind === "remove" && other.x === ch.x && other.y === ch.y);
        out.push({
          id: `sh-pl-${ch.instanceId}`,
          kind: isUpgrade ? "upgrade" : "place",
          x: c.x,
          y: c.y,
          label: "+",
          ringT: clamp01((sp - 0.18) / 0.78),
          pillT: clamp01((sp - 0.18) / 0.82),
        });
      } else if (ch.kind === "remove") {
        const replaced = changes.some((other) => other.kind === "place" && other.x === ch.x && other.y === ch.y);
        if (!replaced) {
          out.push({
            id: `sh-rm-${ch.instanceId}`,
            kind: "remove",
            x: c.x,
            y: c.y,
            label: "−",
            ringT: clamp01(sp / 0.68),
            pillT: clamp01(sp / 0.82),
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
      let anyStatusLock = false;
      let anyHighlighted = false;

      for (const fp of footprint) {
        const k = cellKey(fp.x, fp.y);
        const ref = map.get(k);
        if (!ref) continue;
        refs.push(ref);
        const c = cellCenter(fp.x, fp.y);
        sumX += c.x;
        sumY += c.y;
        if (ref.state.frozenTurns > 0 || ref.state.overheatTurns > 0) anyStatusLock = true;
        if (hlActive && isCellHighlighted(k)) anyHighlighted = true;
      }

      if (refs.length === 0) continue;

      groups.push({
        instanceId: piece.instanceId,
        piece,
        cells: refs,
        slabPath: buildPolyominoSlabPath(refs, cellOrigin, CELL_SIZE, GUTTER, 7),
        anchorCenter: cellCenter(piece.x, piece.y),
        centroid: { x: sumX / refs.length, y: sumY / refs.length },
        canRotate: !piece.locked && !anyStatusLock,
        dimmed: hlActive && !anyHighlighted,
        highlighted: hlActive && anyHighlighted,
      });
    }

    return groups;
  });

  const visiblePieceGroups = createMemo(() =>
    pieceGroups().filter((g) => g.instanceId !== props.hiddenInstanceId),
  );

  const hiddenPieceGroup = createMemo(() => {
    const hid = props.hiddenInstanceId;
    if (!hid) return null;
    return pieceGroups().find((g) => g.instanceId === hid) ?? null;
  });

  // Live Orbs (static with Heading Notches OR 3/4-beat animated choreography; dual orbs on crossovers)
  const renderOrbs = createMemo<RenderOrb[]>(() => {
    const anim = sideAnimation();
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
        // Render Lane B (underpass) first, Lane A (overpass) on top, offset along respective lanes with zero overlap
        out.push({
          key: `${prefix}-${orbB.id}-${k}-B`,
          cellKeyStr: k,
          x: c.x + dB.dx * DUAL_ORB_OFFSET,
          y: c.y + dB.dy * DUAL_ORB_OFFSET,
          value: orbB.value,
          radius: DUAL_ORB_R,
          scale: opts.scaleForId?.(orbB.id) ?? 1,
          opacity: opts.opacity,
          headings: opts.idHeadings?.get(orbB.id) ?? null,
        });
        out.push({
          key: `${prefix}-${orbA.id}-${k}-A`,
          cellKeyStr: k,
          x: c.x + dA.dx * DUAL_ORB_OFFSET,
          y: c.y + dA.dy * DUAL_ORB_OFFSET,
          value: orbA.value,
          radius: DUAL_ORB_R,
          scale: opts.scaleForId?.(orbA.id) ?? 1,
          opacity: opts.opacity,
          headings: opts.idHeadings?.get(orbA.id) ?? null,
        });
        return;
      }

      const single = orbA ?? orbB;
      if (!single) return;
      const headings =
        ref.cellDef.kind === "crossover"
          ? opts.idHeadings?.get(single.id) ?? null
          : opts.cellHeadings?.get(k) ?? opts.idHeadings?.get(single.id) ?? null;
      out.push({
        key: `${prefix}-${single.id}-${k}`,
        cellKeyStr: k,
        x: c.x,
        y: c.y,
        value: single.value,
        radius: ORB_R,
        scale: opts.scaleForId?.(single.id) ?? 1,
        opacity: opts.opacity,
        headings,
      });
    };

    if (!anim) {
      const forecasts = cellForecasts();
      const hlActive = hasHighlight();
      const orbs: RenderOrb[] = [];
      for (const ref of cellMap().values()) {
        if (ref.piece.instanceId === hiddenId) continue;
        if (!ref.state.orb && !ref.state.secondaryOrb) continue;
        const k = cellKey(ref.x, ref.y);
        pushRefOrbs(orbs, ref, "orb", {
          opacity: hlActive && !isCellHighlighted(k) ? 0.3 : 1,
          cellHeadings: forecasts.orbHeadings,
          idHeadings: forecasts.orbHeadingsById,
        });
      }
      return orbs;
    }

    const p = anim.progress;
    const { flowEnd, impactStart } = tickBeats(anim);

    // Beat 1 — Flow (0..flowEnd): slide orbs smoothly along ink tracks
    if (p < flowEnd) {
      const rawT = clamp01(p / flowEnd);
      const moveT = easeInOutQuad(rawT);
      const orbs: RenderOrb[] = [];
      const movedOrbIds = new Set<number>();
      const prevMap = getBoardCellMap(anim.prevState[side].board, props.pieceDefs);

      const startPosForOrb = (fromX: number, fromY: number, orbId: number): { x: number; y: number; radius: number } => {
        const c = cellCenter(fromX, fromY);
        const ref = prevMap.get(cellKey(fromX, fromY));
        if (ref && ref.cellDef.kind === "crossover" && ref.state.orb && ref.state.secondaryOrb) {
          const cfg = getCrossoverConfig(ref.cellDef);
          const isA = ref.state.orb.id === orbId;
          const dir = rotateDir(isA ? cfg.laneA.out : cfg.laneB.out, ref.piece.rotation);
          const d = DIR_DELTA[dir];
          return {
            x: c.x + d.dx * DUAL_ORB_OFFSET,
            y: c.y + d.dy * DUAL_ORB_OFFSET,
            radius: lerp(DUAL_ORB_R, ORB_R, moveT),
          };
        }
        return { x: c.x, y: c.y, radius: ORB_R };
      };

      const splitOrbIds = new Set<number>();
      for (const ev of anim.events) {
        if (ev.type === "split" && ev.side === side) {
          splitOrbIds.add(ev.orbId);
          splitOrbIds.add(ev.secondaryOrbId);
        }
      }
      const splitPopScale = lerp(0.65, 1, easeOutBack(clamp01(rawT / 0.38)));

      anim.events.forEach((ev, idx) => {
        if (ev.type === "orb_move" && ev.side === side) {
          const fk = cellKey(ev.fromX, ev.fromY);
          movedOrbIds.add(ev.orbId);
          const a = startPosForOrb(ev.fromX, ev.fromY, ev.orbId);
          const b = cellCenter(ev.toX, ev.toY);
          orbs.push({
            key: `mv-${ev.orbId}-${idx}`,
            cellKeyStr: fk,
            x: lerp(a.x, b.x, moveT),
            y: lerp(a.y, b.y, moveT),
            value: ev.value,
            radius: a.radius,
            scale: splitOrbIds.has(ev.orbId) ? splitPopScale : 1,
            opacity: 1,
            headings: null,
          });
        } else if (ev.type === "orb_spill" && ev.side === side) {
          const fk = cellKey(ev.fromX, ev.fromY);
          movedOrbIds.add(ev.orbId);
          const a = startPosForOrb(ev.fromX, ev.fromY, ev.orbId);
          const d = DIR_DELTA[ev.dir];
          orbs.push({
            key: `sp-${ev.orbId}-${idx}`,
            cellKeyStr: fk,
            x: a.x + d.dx * lerp(0, 44, moveT),
            y: a.y + d.dy * lerp(0, 44, moveT),
            value: ev.value,
            radius: a.radius,
            scale: lerp(1, 0.45, moveT),
            opacity: lerp(1, 0, moveT),
            headings: null,
          });
        } else if (ev.type === "orb_blocked" && ev.side === side) {
          const fk = cellKey(ev.fromX, ev.fromY);
          movedOrbIds.add(ev.orbId);
          const a = startPosForOrb(ev.fromX, ev.fromY, ev.orbId);
          const b = cellCenter(ev.toX, ev.toY);
          // Slide toward frozen sink edge, then shudder cleanly against it
          const approach = clamp01(moveT / 0.65);
          const shake = moveT > 0.65 ? Math.sin((moveT - 0.65) * Math.PI * 6) * 4 : 0;
          const fade = clamp01((moveT - 0.72) / 0.28);
          orbs.push({
            key: `bl-${ev.orbId}-${idx}`,
            cellKeyStr: fk,
            x: lerp(a.x, lerp(a.x, b.x, 0.56), approach) + shake,
            y: lerp(a.y, lerp(a.y, b.y, 0.56), approach),
            value: ev.value,
            radius: a.radius,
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

    // Beat 2+ — Resolve, Impact & Shift: producer pops (0.25→1.24→1.0), capacitor drain/burst, sink chamber compress, overheat shatter
    const resolveSpan = Math.max(0.05, impactStart - flowEnd);
    const resolveT = clamp01((p - flowEnd) / resolveSpan);
    const inResolve = p < impactStart;

    const producedIds = new Set<number>();
    const accumReleaseById = new Map<number, string>();
    const accumChargeCellKeys = new Set<string>();
    const sinkConsumeCellKeys = new Set<string>();
    const transformedIds = new Set<number>();
    const overheatByCell = new Map<string, { orbId: number; value: number }>();
    const moveValueByOrbId = new Map<number, number>();

    for (const ev of anim.events) {
      if (ev.type === "orb_move" && ev.side === side) {
        moveValueByOrbId.set(ev.orbId, ev.value);
      } else if (ev.type === "produce" && ev.side === side) {
        producedIds.add(ev.orbId);
      } else if (ev.type === "accumulate_charge" && ev.side === side) {
        accumChargeCellKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "accumulate_release" && ev.side === side) {
        accumReleaseById.set(ev.orbId, cellKey(ev.x, ev.y));
      } else if (ev.type === "transform" && ev.side === side) {
        transformedIds.add(ev.orbId);
      } else if (ev.type === "damage" && ev.sourceSide === side) {
        sinkConsumeCellKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "shield" && ev.side === side) {
        sinkConsumeCellKeys.add(cellKey(ev.x, ev.y));
      } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === side) {
        sinkConsumeCellKeys.add(cellKey(ev.fromX, ev.fromY));
      } else if (ev.type === "overheat" && ev.side === side) {
        overheatByCell.set(cellKey(ev.x, ev.y), {
          orbId: ev.orbId,
          value: moveValueByOrbId.get(ev.orbId) ?? Math.max(1, Math.round(ev.attemptedValue / 2)),
        });
      }
    }

    const scaleForId = (id: number) => {
      if (producedIds.has(id)) {
        // 0.25 -> 1.24 -> 1.0 with easeOutBack
        return lerp(0.25, 1, easeOutBack(resolveT, 3.6));
      }
      const relCell = accumReleaseById.get(id);
      if (relCell !== undefined) {
        // If capacitor absorbed an orb on the same tick, pop burst right after drain starts
        const relT = accumChargeCellKeys.has(relCell) ? clamp01((resolveT - 0.26) / 0.74) : resolveT;
        if (relT <= 0) return 0.01;
        // 0.30 -> 1.22 -> 1.0 with easeOutBack
        return lerp(0.3, 1, easeOutBack(relT, 3.5));
      }
      if (transformedIds.has(id)) return lerp(1.3, 1, easeOutCubic(resolveT));
      return 1;
    };

    const nextMap = getBoardCellMap(anim.nextState[side].board, props.pieceDefs);
    const orbs: RenderOrb[] = [];
    for (const ref of nextMap.values()) {
      if (!ref.state.orb && !ref.state.secondaryOrb) continue;
      pushRefOrbs(orbs, ref, "nx", {
        opacity: 1,
        scaleForId,
      });
    }

    // Transient draining / compressing / shattering orbs during early Resolve
    if (inResolve) {
      const drainT = clamp01(resolveT / 0.52);
      const compT = clamp01(resolveT / 0.5);
      const shatT = clamp01(resolveT / 0.38);

      anim.events.forEach((ev, idx) => {
        if (ev.type === "orb_move" && ev.side === side) {
          const destKey = cellKey(ev.toX, ev.toY);
          // Capacitor absorbs incoming orb: shrink & drain into center (scale 1.0 -> 0.2, opacity 1 -> 0)
          if (accumChargeCellKeys.has(destKey) && drainT < 1) {
            const c = cellCenter(ev.toX, ev.toY);
            orbs.push({
              key: `ac-drain-${ev.orbId}-${idx}`,
              cellKeyStr: destKey,
              x: c.x,
              y: c.y,
              value: ev.value,
              radius: ORB_R,
              scale: lerp(1.0, 0.2, easeOutCubic(drainT)),
              opacity: 1 - drainT,
              headings: null,
            });
          } else if (sinkConsumeCellKeys.has(destKey) && compT < 1) {
            // Sink consumes incoming orb: compress & flash inside chamber (scale 1.0 -> 1.28 -> 0)
            const c = cellCenter(ev.toX, ev.toY);
            const s =
              compT < 0.36
                ? lerp(1.0, 1.28, easeOutCubic(compT / 0.36))
                : lerp(1.28, 0.0, easeInOutQuad((compT - 0.36) / 0.64));
            const op = compT < 0.72 ? 1 : clamp01((1 - compT) / 0.28);
            orbs.push({
              key: `sk-comp-${ev.orbId}-${idx}`,
              cellKeyStr: destKey,
              x: c.x,
              y: c.y,
              value: ev.value,
              radius: ORB_R,
              scale: s,
              opacity: op,
              headings: null,
            });
          }
        }
      });

      if (shatT < 1) {
        overheatByCell.forEach((info, k) => {
          const [xs, ys] = k.split(",");
          const c = cellCenter(Number(xs), Number(ys));
          const s =
            shatT < 0.42
              ? lerp(1.0, 1.32, easeOutCubic(shatT / 0.42))
              : lerp(1.32, 0.0, easeInOutQuad((shatT - 0.42) / 0.58));
          const op = shatT < 0.65 ? 1 : clamp01((1 - shatT) / 0.35);
          orbs.push({
            key: `oh-shat-${info.orbId}-${k}`,
            cellKeyStr: k,
            x: c.x,
            y: c.y,
            value: info.value,
            radius: ORB_R,
            scale: s,
            opacity: op,
            headings: null,
          });
        });
      }
    }

    return orbs;
  });

  // Beat 1 — Splitter Y-Wedge Prism Flash during Flow
  const flowSplitFx = createMemo<{ items: FlowSplitFxItem[]; t: number }>(() => {
    const anim = sideAnimation();
    if (!anim) return { items: [], t: 0 };
    const { flowEnd } = tickBeats(anim);
    if (anim.progress >= flowEnd) return { items: [], t: 0 };
    const rawT = clamp01(anim.progress / Math.max(0.05, flowEnd));
    if (rawT > 0.78) return { items: [], t: 0 };
    const t = clamp01(rawT / 0.78);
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
        });
      }
    });
    return { items, t };
  });

  // Beat 2 — Resolve FX
  const resolveFx = createMemo<{ items: ResolveFxItem[]; t: number }>(() => {
    const anim = sideAnimation();
    if (!anim) return { items: [], t: 0 };
    const { flowEnd, impactStart, impactSpan } = tickBeats(anim);
    const end = impactStart + impactSpan * 0.45;
    if (anim.progress < flowEnd || anim.progress > end) return { items: [], t: 0 };
    const t = clamp01((anim.progress - flowEnd) / Math.max(0.05, end - flowEnd));
    const side = props.side;
    const map = cellMap();
    const items: ResolveFxItem[] = [];

    anim.events.forEach((ev, idx) => {
      if (ev.type === "transform" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        const ref = map.get(cellKey(ev.x, ev.y));
        const accent = ref?.cellDef.kind === "adder" ? PALETTE.adder : PALETTE.mult;
        items.push({ id: `r-tr-${idx}`, kind: "transform", x: c.x, y: c.y, accent });
      } else if (ev.type === "produce" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `r-pr-${idx}`, kind: "produce", x: c.x, y: c.y });
      } else if (ev.type === "accumulate_charge" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `r-ac-${idx}`, kind: "accumulate_charge", x: c.x, y: c.y });
      } else if (ev.type === "accumulate_release" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `r-ar-${idx}`, kind: "accumulate_release", x: c.x, y: c.y });
      } else if (ev.type === "damage" && ev.sourceSide === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `r-sf-dm-${idx}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.dmg });
      } else if (ev.type === "shield" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `r-sf-sh-${idx}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.shield });
      } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === side) {
        const c = cellCenter(ev.fromX, ev.fromY);
        items.push({ id: `r-sf-sl-${idx}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.slow });
      } else if (ev.type === "orb_clash" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `r-cl-${idx}`, kind: "clash", x: c.x, y: c.y });
      } else if (ev.type === "orb_spill" && ev.side === side) {
        const edge = cellBorderPoint(ev.fromX, ev.fromY, ev.dir);
        items.push({ id: `r-sp-${idx}`, kind: "spill", x: edge.x, y: edge.y, dir: ev.dir });
      } else if (ev.type === "orb_blocked" && ev.side === side) {
        const c = cellCenter(ev.toX, ev.toY);
        items.push({ id: `r-bl-${idx}`, kind: "blocked", x: c.x, y: c.y });
      } else if (ev.type === "overheat" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({
          id: `r-oh-${idx}`,
          kind: "overheat",
          x: c.x,
          y: c.y,
          attemptedValue: ev.attemptedValue,
          threshold: ev.threshold,
        });
      }
    });

    return { items, t };
  });

  // Direct Causal Beams: Shield Sink -> Barrier & Cryo Rail -> Bus -> Frozen Target Tile
  const causalBeamsFx = createMemo<CausalBeamFxItem[]>(() => {
    const rawAnim = props.animation;
    if (!rawAnim) return [];
    const side = props.side;
    const ownAnim = sideAnimation();
    const out: CausalBeamFxItem[] = [];

    // 1. Outgoing Shield Beam & Outgoing Cryo Frost Lance on THIS board (driven by ownAnim)
    if (ownAnim && !(ownAnim.hasShift && ownAnim.phase === "shift")) {
      const { flowEnd, impactStart, impactSpan } = tickBeats(ownAnim);
      const resolveSpan = Math.max(0.05, impactStart - flowEnd);
      const launchStart = flowEnd + resolveSpan * 0.42;
      const launchEnd = impactStart + impactSpan;
      if (ownAnim.progress >= launchStart && ownAnim.progress < launchEnd) {
        const u = clamp01((ownAnim.progress - launchStart) / Math.max(0.05, launchEnd - launchStart));
        const sweepT = easeOutCubic(clamp01(u / 0.34));
        const flareT = clamp01((u - 0.24) / 0.76);
        const opacity = u < 0.08 ? clamp01(u / 0.08) : u > 0.76 ? clamp01((1 - u) / 0.24) : 1;

        ownAnim.events.forEach((ev, idx) => {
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
          } else if (ev.type === "slow_hit" && ev.sourceSide === side) {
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
    }

    // 2. Incoming Cryo Frost Lance on THIS board (driven by the FIRING side's window so it syncs with EngagementBus!)
    const opposingSide = side === "player" ? "enemy" : "player";
    const srcAnim = sideAnim(rawAnim, opposingSide);
    if (srcAnim && !(srcAnim.hasShift && srcAnim.phase === "shift")) {
      const { impactStart, impactSpan } = tickBeats(srcAnim);
      const impT = (srcAnim.progress - impactStart) / Math.max(0.05, impactSpan);
      if (impT >= 0.24 && impT < 1) {
        const sweepT = easeOutCubic(clamp01((impT - 0.24) / 0.36));
        const flareT = clamp01((impT - 0.46) / 0.54);
        const opacity = impT < 0.3 ? clamp01((impT - 0.24) / 0.06) : impT > 0.78 ? clamp01((1 - impT) / 0.22) : 1;

        srcAnim.events.forEach((ev, idx) => {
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
    }

    return out;
  });

  // Beat 3 — Impact FX (runs accurately on both 3-beat and 4-beat ticks)
  const impactFx = createMemo<{ items: ImpactFxItem[]; t: number }>(() => {
    const anim = sideAnimation();
    if (!anim) return { items: [], t: 0 };
    const { impactStart, impactSpan } = tickBeats(anim);
    if (anim.progress < impactStart || anim.progress >= impactStart + impactSpan || (anim.hasShift && anim.phase === "shift")) {
      return { items: [], t: 0 };
    }
    const t = clamp01((anim.progress - impactStart) / impactSpan);
    const side = props.side;
    const items: ImpactFxItem[] = [];

    anim.events.forEach((ev, idx) => {
      if (ev.type === "damage" && ev.sourceSide === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `i-dm-${idx}`, kind: "damage", x: c.x, y: c.y, label: `−${ev.raw}` });
      } else if (ev.type === "shield" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `i-sh-${idx}`, kind: "shield", x: c.x, y: c.y, label: `+${ev.value}` });
      }
    });

    return { items, t };
  });

  // Ghost placement / move footprint preview
  const ghostFootprintData = createMemo(() => {
    const ghost = props.ghostFootprint;
    if (!ghost) return null;
    const def = props.pieceDefs[ghost.defId];
    if (!def) return null;
    const cells = getFootprint(def, ghost.x, ghost.y, ghost.rotation);
    const slabPath = buildPolyominoSlabPath(cells, cellOrigin, CELL_SIZE, GUTTER, 7);
    const map = cellMap();
    const hiddenId = props.hiddenInstanceId;

    const snapPoints: Array<Point & { key: string }> = [];
    for (const c of cells) {
      if (!inBounds(displayBoard(), c.x, c.y)) continue;
      for (const dir of DIRECTIONS) {
        const mode = c.ports[dir];
        if (mode === "closed") continue;
        const nx = c.x + DIR_DELTA[dir].dx;
        const ny = c.y + DIR_DELTA[dir].dy;
        const neighbor = map.get(cellKey(nx, ny));
        if (!neighbor || neighbor.piece.instanceId === hiddenId) continue;
        const oppMode = neighbor.ports[opposite(dir)];
        if ((mode === "output" && oppMode === "input") || (mode === "input" && oppMode === "output")) {
          const p = cellBorderPoint(c.x, c.y, dir);
          const d = DIR_DELTA[dir];
          snapPoints.push({
            x: p.x + d.dx * (GUTTER / 2),
            y: p.y + d.dy * (GUTTER / 2),
            key: `${c.x},${c.y}-${dir}`,
          });
        }
      }
    }

    const anchorCenter = cellCenter(ghost.x, ghost.y);
    return {
      ghost,
      cells,
      slabPath,
      snapPoints,
      tooltipX: Math.max(88, Math.min(vb().width - 88, anchorCenter.x)),
      tooltipY: Math.max(24, anchorCenter.y - 54),
    };
  });

  const sinkFacingAngle = () => (props.side === "enemy" ? 180 : 0);
  const frontEdgeY = () => (props.side === "player" ? 4 : vb().height - 4);
  const boardEdgeY = () => (props.side === "player" ? 0 : vb().height);
  const shieldBarrierY = () => (props.side === "player" ? BOARD_PAD - 5 : vb().height - BOARD_PAD + 5);
  const shiftSeamFactor = (k: string) =>
    shiftTouchedCellKeys().has(k) ? clamp01((shiftProgress() - 0.72) / 0.2) : 1;
  const allowRotateBadge = () =>
    (props.showRotateAffordance ?? true) &&
    props.side === "player" &&
    !props.ghostFootprint &&
    !props.hiddenInstanceId &&
    !sideAnimation() &&
    !props.isForecastScrub;

  // Normalized impact beat progress in [0, 1] for live front-edge shield animations
  const liveShieldImpactT = () => {
    const anim = sideAnimation();
    if (!anim) return 0;
    const { impactStart, impactSpan } = tickBeats(anim);
    if (anim.progress < impactStart) return 0;
    return clamp01((anim.progress - impactStart) / impactSpan);
  };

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

        {/* -45° Vermilion Overheat Inner Rim Hatch */}
        <pattern
          id={`${idPrefix()}-hot-hatch`}
          width={8}
          height={8}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-45)"
        >
          <rect width={8} height={8} fill="#FCEAE7" />
          <line x1={0} y1={0} x2={0} y2={8} stroke={PALETTE.dmg} stroke-width={2.6} />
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

        {/* Subtle 8px '+' cutting-mat intersection crosshairs (ZERO empty cell boxes!) */}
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
                {/* Recessed bolted socket shadow */}
                <rect
                  x={o().x + 2}
                  y={o().y + 3.5}
                  width={CELL_SIZE - 4}
                  height={CELL_SIZE - 4}
                  rx={6}
                  fill="#ADA491"
                />
                {/* Matte anodized slate-stone pylon body with 45° diagonal cross-hatch */}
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
                {/* Machined inner bevel collar */}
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
                {/* Subtle structural X-brace */}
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
                {/* 4 tiny dark machined corner screw bolts */}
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
          LAYER 3: Merged Polyomino Ceramic Slabs (Flat White + Hard 3px Shadow)
         ===================================================================== */}
      <g>
        {/* Outgoing removed rival pieces shrinking & fading cleanly during Beat 4 (`shift`) */}
        <Show when={shiftRemovedPieces().length > 0}>
          <For each={shiftRemovedPieces()} keyed={(rp) => rp.instanceId}>
            {(rp) => {
              const fadeSpan = () => (rp().replaced ? 0.32 : 0.55);
              const t = () => clamp01(shiftProgress() / fadeSpan());
              const opacity = () => 1 - easeOutCubic(t());
              const scale = () => lerp(1, rp().replaced ? 0.62 : 0.72, easeOutCubic(t()));
              const ax = () => rp().anchorCenter.x;
              const ay = () => rp().anchorCenter.y;
              return (
                <Show when={opacity() > 0.01}>
                  <g
                    pointer-events="none"
                    opacity={opacity()}
                    transform={`translate(${ax().toFixed(1)}, ${ay().toFixed(1)}) scale(${scale().toFixed(4)}) translate(${(-ax()).toFixed(1)}, ${(-ay()).toFixed(1)})`}
                  >
                    <path d={rp().slabPath} fill={PALETTE.slabEdge} transform="translate(0, 3)" />
                    <path
                      d={rp().slabPath}
                      fill={PALETTE.slab}
                      stroke={PALETTE.dmg}
                      stroke-width={1.8}
                      stroke-linejoin="round"
                    />
                    <For each={rp().cells} keyed={(ref) => `rm-trk-${cellKey(ref.x, ref.y)}`}>
                      {(ref) => {
                        const c = () => cellCenter(ref().x, ref().y);
                        const tracks = () =>
                          buildCellTracks(c().x, c().y, ref().ports, undefined, undefined, CELL_SIZE, {
                            kind: ref().cellDef.kind,
                            cellDef: ref().cellDef,
                            rotation: ref().piece.rotation,
                            altIndex: ref().state.altIndex,
                          });
                        return (
                          <g opacity={0.6}>
                            <For each={tracks().paths} keyed={false}>
                              {(d) => (
                                <path
                                  d={d()}
                                  fill="none"
                                  stroke={PALETTE.ink3}
                                  stroke-width={5.5}
                                  stroke-linecap="round"
                                  stroke-linejoin="round"
                                />
                              )}
                            </For>
                          </g>
                        );
                      }}
                    </For>
                  </g>
                </Show>
              );
            }}
          </For>
        </Show>

        <For each={visiblePieceGroups()} keyed={(grp) => grp.instanceId}>
          {(grp) => {
            const isHovered = () => props.hoveredInstanceId === grp().instanceId;
            const isJustPlaced = () => props.justPlacedId === grp().instanceId;
            const twistClass = () => {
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

            const shiftEntry = () => shiftChangeById().get(grp().instanceId);
            const shiftTransform = () => {
              const entry = shiftEntry();
              if (!entry) return undefined;
              const sp = shiftProgress();
              const ax = grp().anchorCenter.x;
              const ay = grp().anchorCenter.y;
              if (entry.change.kind === "rotate") {
                const t = clamp01((sp - 0.08) / 0.74);
                const deltaDeg = shortestRotationDeltaDeg(entry.change.fromRotation, entry.change.toRotation);
                const angle = lerp(-deltaDeg, 0, easeOutBack(t));
                return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${angle.toFixed(2)}) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
              }
              if (entry.change.kind === "place") {
                const t = clamp01((sp - 0.18) / 0.64);
                const s = sp < 0.18 ? 1.32 : lerp(1.32, 1.0, easeOutBack(t));
                return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) scale(${s.toFixed(4)}) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
              }
              return undefined;
            };
            const groupOpacity = () => {
              const entry = shiftEntry();
              if (entry && entry.change.kind === "place") {
                const sp = shiftProgress();
                if (sp < 0.18) return 0;
                const t = clamp01((sp - 0.18) / 0.64);
                return clamp01(t / 0.25);
              }
              return grp().dimmed ? 0.3 : 1;
            };

            return (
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
                style={{
                  "transform-origin": animOrigin(),
                  "transform-box": "view-box",
                  transition: shiftEntry() ? "none" : undefined,
                }}
              >
                {/* Hard crisp 3px bottom drop shadow (ZERO blur!) */}
                <path d={grp().slabPath} fill={PALETTE.slabEdge} transform="translate(0, 3)" />

                {/* Merged flat bone-white ceramic slab body */}
                <path
                  d={grp().slabPath}
                  fill={PALETTE.slab}
                  stroke={shiftEntry() ? PALETTE.dmg : PALETTE.ink}
                  stroke-width={shiftEntry() ? 2.4 : grp().highlighted || isHovered() ? 2.2 : 1.5}
                  stroke-linejoin="round"
                />

                {/* Per-cell subtle surface markers: spacer recess, frozen/overheat 3px inner rim */}
                <For each={grp().cells} keyed={(ref) => `surf-${cellKey(ref.x, ref.y)}`}>
                  {(ref) => {
                    const o = () => cellOrigin(ref().x, ref().y);
                    const kind = () => ref().cellDef.kind;
                    const frozen = () => ref().state.frozenTurns > 0;
                    const overheated = () => ref().state.overheatTurns > 0;
                    const hasFunctionalAccent = () =>
                      kind() === "damage_sink" ||
                      kind() === "shield_sink" ||
                      kind() === "slow_sink" ||
                      kind() === "multiplier" ||
                      kind() === "adder" ||
                      kind() === "accumulator" ||
                      kind() === "alternator" ||
                      kind() === "splitter";

                    return (
                      <g pointer-events="none">
                        {/* Dead spacer counterweight cell gets quiet recessed warm tint */}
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

                        {/* Crisp 3px functional color accent bar on TL edge (keeps slab 97% pure white) */}
                        <Show when={hasFunctionalAccent() && !frozen() && !overheated()}>
                          <rect
                            x={o().x + 2}
                            y={o().y + 6}
                            width={3}
                            height={16}
                            rx={1}
                            fill={tileAccentColor(kind())}
                          />
                        </Show>

                        {/* Frozen 45° ice-blue hatched 3.5px inner rim */}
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

                        {/* Overheated vermilion hatched 3.5px inner rim */}
                        <Show when={overheated()}>
                          <rect
                            x={o().x + 2.5}
                            y={o().y + 2.5}
                            width={CELL_SIZE - 5}
                            height={CELL_SIZE - 5}
                            rx={5}
                            fill="none"
                            stroke={`url(#${idPrefix()}-hot-hatch)`}
                            stroke-width={4}
                          />
                          <rect
                            x={o().x + 4.5}
                            y={o().y + 4.5}
                            width={CELL_SIZE - 9}
                            height={CELL_SIZE - 9}
                            rx={3.5}
                            fill="none"
                            stroke={PALETTE.dmg}
                            stroke-width={1.2}
                            stroke-opacity={0.8}
                          />
                        </Show>
                      </g>
                    );
                  }}
                </For>

                {/* Internal cell tracks (powered = bold ink + directional shimmer, unpowered = quiet muted ink-3) */}
                <For each={grp().cells} keyed={(ref) => `trk-${cellKey(ref.x, ref.y)}`}>
                  {(ref) => {
                    const k = () => cellKey(ref().x, ref().y);
                    const c = () => cellCenter(ref().x, ref().y);
                    const frozen = () => ref().state.frozenTurns > 0;
                    const overheated = () => ref().state.overheatTurns > 0;
                    const kind = () => ref().cellDef.kind;
                    const tracks = () =>
                      buildCellTracks(
                        c().x,
                        c().y,
                        ref().ports,
                        seamAnalysis().openOutDirsByCell.get(k()),
                        seamAnalysis().openInDirsByCell.get(k()),
                        CELL_SIZE,
                        {
                          kind: kind(),
                          cellDef: ref().cellDef,
                          rotation: ref().piece.rotation,
                          altIndex: ref().state.altIndex,
                        },
                      );
                    const isSegPowered = (lane?: "A" | "B") =>
                      lane ? poweredCells().has(crossoverLaneKey(ref().x, ref().y, lane)) : poweredCells().has(k());
                    const crossoverOverAngle = () => {
                      if (kind() !== "crossover") return 0;
                      const cfg = getCrossoverConfig(ref().cellDef);
                      return dirAngleDeg(rotateDir(cfg.laneA.out, ref().piece.rotation));
                    };
                    const showChevron = () => !orbOccupiedCells().has(k()) && !sideAnimation();

                    return (
                      <g pointer-events="none">
                        <For each={tracks().segments} keyed={(seg) => seg.key}>
                          {(seg) => {
                            const segPowered = () => isSegPowered(seg().lane);
                            const inactive = () => Boolean(seg().inactive);
                            const strokeCol = () =>
                              inactive() ? PALETTE.ink3 : segPowered() ? PALETTE.ink : PALETTE.ink3;
                            const strokeW = () => (inactive() ? 4.4 : segPowered() ? 6.5 : 5);
                            const segOp = () => (inactive() ? 0.52 : segPowered() ? 1 : 0.45);
                            const shimmerOn = () =>
                              segPowered() && !inactive() && !frozen() && !overheated();
                            return (
                              <g>
                                {/* Crossover Lane A overpass: subtle bone-white bridge-clearance halo & side rails over Lane B */}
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

                                {/* Subtle calm directional flow shimmer on powered, active, unfrozen tracks */}
                                <Show when={shimmerOn()}>
                                  <path d={seg().d} class="pcb-track-flow" />
                                </Show>
                              </g>
                            );
                          }}
                        </For>

                        {/* ONE crisp directional chevron inside the output port band (shortened on open outputs) */}
                        <Show when={showChevron()}>
                          <For each={tracks().outputChevrons} keyed={(ch) => ch.dir}>
                            {(ch) => {
                              const chPowered = () => isSegPowered(ch().lane);
                              const chInactive = () => Boolean(ch().inactive);
                              const chCol = () =>
                                chInactive() ? PALETTE.ink3 : chPowered() ? PALETTE.ink : PALETTE.ink3;
                              const chOp = () => (chInactive() ? 0.5 : chPowered() ? 1 : 0.45);
                              return (
                                <polygon
                                  points={ch().open ? "-2.6,-3.8 3.2,0 -2.6,3.8" : "-3.2,-4.4 4.4,0 -3.2,4.4"}
                                  fill={chCol()}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.1}
                                  stroke-linejoin="round"
                                  opacity={chOp()}
                                  transform={`translate(${ch().x.toFixed(1)}, ${ch().y.toFixed(1)}) rotate(${ch().angle})`}
                                />
                              );
                            }}
                          </For>
                        </Show>
                      </g>
                    );
                  }}
                </For>

                {/* =============================================================
                    STRICT NINE-SLICE CELL ZONES (Center, TL, TR, BL, BR)
                   ============================================================= */}
                <For each={grp().cells} keyed={(ref) => `ns-${cellKey(ref.x, ref.y)}`}>
                  {(ref) => {
                    const k = () => cellKey(ref().x, ref().y);
                    const o = () => cellOrigin(ref().x, ref().y);
                    const c = () => cellCenter(ref().x, ref().y);
                    const kind = () => ref().cellDef.kind;
                    const frozen = () => ref().state.frozenTurns > 0;
                    const overheated = () => ref().state.overheatTurns > 0;
                    const hasOrbHere = () => orbOccupiedCells().has(k());
                    const isTransformFlash = () => transformingCellKeys().has(k());

                    const accumCfg = () => getAccumulatorConfig(ref().cellDef);
                    const isProducerReady = () =>
                      kind() === "producer" && ref().state.countdown <= 1 && !frozen() && !overheated();
                    const isAccumReady = () =>
                      kind() === "accumulator" &&
                      ref().state.countdown <= 1 &&
                      ref().state.storedValue > 0 &&
                      !frozen() &&
                      !overheated();

                    // Rectangular cadence segments (NO circles! Iron Law #1)
                    const cadenceSegments = () => {
                      const total =
                        kind() === "producer"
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
                        ready: cd <= 1 && (kind() === "producer" || ref().state.storedValue > 0),
                      }));
                    };

                    const blEcho = () => (!sideAnimation() && !props.isForecastScrub ? cellEchoes().get(k()) : undefined);
                    const brForecast = () => (!sideAnimation() ? cellForecasts().brChips.get(k()) : undefined);
                    const isOverheatForecast = () =>
                      !sideAnimation() && !overheated() && cellForecasts().overheatCells.has(k());
                    // Extra corner inset when frozen/overheated inner hatch border is present
                    const statusInset = () => (frozen() || overheated() ? 3 : 0);
                    const tlInset = () => (frozen() || overheated() ? 2 : 0);
                    const showRotate = () =>
                      allowRotateBadge() &&
                      isHovered() &&
                      grp().canRotate &&
                      ref().x === grp().piece.x &&
                      ref().y === grp().piece.y;

                    const isProducerStamping = () =>
                      kind() === "producer" && componentActionAnim().producerStampKeys.has(k());
                    const isAccumCharging = () =>
                      kind() === "accumulator" && componentActionAnim().accumChargeKeys.has(k());
                    const sinkRecoilY = () =>
                      componentActionAnim().firingSinkKeys.has(k()) ? componentActionAnim().sinkRecoilOffset : 0;

                    return (
                      <g pointer-events="none">
                        {/* Imminent Overheat Forecast: crisp pulsing vermilion dashed hazard outline BEFORE stepping */}
                        <Show when={isOverheatForecast()}>
                          <rect
                            class="pcb-overheat-pulse"
                            x={o().x + 3}
                            y={o().y + 3}
                            width={CELL_SIZE - 6}
                            height={CELL_SIZE - 6}
                            rx={5}
                            fill="rgba(222, 59, 38, 0.06)"
                            stroke={PALETTE.dmg}
                            stroke-width={2.2}
                            stroke-dasharray="6 4"
                          />
                        </Show>

                        {/* Producer mechanical mould-stamp recoil rendered behind popping orb during Resolve */}
                        <Show when={isProducerStamping()}>
                          <g
                            transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) scale(${componentActionAnim().producerStampScale.toFixed(3)})`}
                          >
                            <rect
                              x={-16}
                              y={-16}
                              width={32}
                              height={32}
                              rx={6}
                              fill="#FDECC8"
                              stroke={PALETTE.ink}
                              stroke-width={2.2}
                            />
                          </g>
                        </Show>

                        {/* ---------------------------------------------------
                            ZONE CENTER (50, 50): Machined Component Glyph
                            (Yields completely whenever a live orb sits here!)
                           --------------------------------------------------- */}
                        <Show when={!hasOrbHere()}>
                          <Switch>
                            {/* PRODUCER: hollow ink rounded square mould + emission value + armed plunger pulse */}
                            <Match when={kind() === "producer"}>
                              <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                <g class={{ "pcb-plunger-armed": isProducerReady() }}>
                                  <rect
                                    x={-16}
                                    y={-16}
                                    width={32}
                                    height={32}
                                    rx={6}
                                    fill={isProducerReady() ? "#FDECC8" : PALETTE.slab}
                                    stroke={PALETTE.ink}
                                    stroke-width={2.2}
                                  />
                                  <text
                                    x={0}
                                    y={0.8}
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    fill={PALETTE.ink}
                                    font-family="var(--font-sans)"
                                    font-size="17"
                                    font-weight={800}
                                  >
                                    {ref().cellDef.producer?.value ?? 2}
                                  </text>
                                </g>
                              </g>
                            </Match>

                            {/* MULTIPLIER: emerald machined 2× block + permanent ≤16 rating stamp */}
                            <Match when={kind() === "multiplier"}>
                              {(() => {
                                const multCfg = () => getMultiplierConfig(ref().cellDef);
                                const hotTone = () => overheated() || isOverheatForecast();
                                return (
                                  <g>
                                    <rect
                                      x={c().x - 19}
                                      y={c().y - 19}
                                      width={38}
                                      height={38}
                                      rx={5}
                                      fill={hotTone() ? "#FCEAE7" : "#E6F5EC"}
                                      stroke={hotTone() ? PALETTE.dmg : PALETTE.mult}
                                      stroke-width={2.2}
                                    />
                                    <text
                                      x={c().x}
                                      y={c().y - 5.2}
                                      text-anchor="middle"
                                      dominant-baseline="central"
                                      fill={hotTone() ? PALETTE.dmg : PALETTE.mult}
                                      font-family="var(--font-sans)"
                                      font-size="14.5"
                                      font-weight={800}
                                    >
                                      {`${multCfg().factor}×`}
                                    </text>
                                    <text
                                      x={c().x}
                                      y={c().y + 10}
                                      text-anchor="middle"
                                      dominant-baseline="central"
                                      fill={hotTone() ? PALETTE.dmg : PALETTE.mult}
                                      font-family="var(--font-mono)"
                                      font-size="9"
                                      font-weight={700}
                                      opacity={0.92}
                                    >
                                      {`≤${multCfg().overheatThreshold}`}
                                    </text>
                                  </g>
                                );
                              })()}
                            </Match>

                            {/* ADDER (+2): crisp machined teal-emerald booster coil block */}
                            <Match when={kind() === "adder"}>
                              <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                                <rect
                                  x={-17}
                                  y={-15}
                                  width={34}
                                  height={30}
                                  rx={5}
                                  fill="#E2F5F1"
                                  stroke={PALETTE.adder}
                                  stroke-width={2.2}
                                />
                                {/* Subtle side coil ribs distinguishing +2 booster from ×2 multiplier */}
                                <line x1={-14} y1={-6} x2={-11} y2={-6} stroke={PALETTE.adder} stroke-width={1.6} stroke-linecap="round" />
                                <line x1={-14} y1={6} x2={-11} y2={6} stroke={PALETTE.adder} stroke-width={1.6} stroke-linecap="round" />
                                <line x1={11} y1={-6} x2={14} y2={-6} stroke={PALETTE.adder} stroke-width={1.6} stroke-linecap="round" />
                                <line x1={11} y1={6} x2={14} y2={6} stroke={PALETTE.adder} stroke-width={1.6} stroke-linecap="round" />
                                <text
                                  x={0}
                                  y={0.8}
                                  text-anchor="middle"
                                  dominant-baseline="central"
                                  fill={PALETTE.adder}
                                  font-family="var(--font-sans)"
                                  font-size="15.5"
                                  font-weight={800}
                                >
                                  {`+${getAdderConfig(ref().cellDef).delta}`}
                                </text>
                              </g>
                            </Match>

                            {/* ALTERNATOR: machined pivot housing + hinged mechanical diverter arm */}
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
                                    {/* Machined anodized pivot housing */}
                                    <rect
                                      x={-16}
                                      y={-16}
                                      width={32}
                                      height={32}
                                      rx={6}
                                      fill="#EDF1F6"
                                      stroke={PALETTE.alt}
                                      stroke-width={2.1}
                                    />
                                    {/* Corner rivets */}
                                    <For each={ALT_RIVETS} keyed={(rv) => rv.key}>
                                      {(rv) => (
                                        <rect
                                          x={rv().dx - 1.2}
                                          y={rv().dy - 1.2}
                                          width={2.4}
                                          height={2.4}
                                          rx={0.5}
                                          fill={PALETTE.alt}
                                          fill-opacity={0.55}
                                        />
                                      )}
                                    </For>
                                    {/* Hinged mechanical diverter arm smoothly pointing at active output */}
                                    <g
                                      class="pcb-alt-arm"
                                      style={{ transform: `rotate(${armAngle()}deg)` }}
                                    >
                                      <polygon
                                        points="-5,-4.4 13.5,-2.3 20,0 13.5,2.3 -5,4.4"
                                        fill={PALETTE.ink}
                                        stroke={PALETTE.slab}
                                        stroke-width={1}
                                        stroke-linejoin="round"
                                      />
                                      <line
                                        x1={-1}
                                        y1={0}
                                        x2={12}
                                        y2={0}
                                        stroke={PALETTE.slab}
                                        stroke-width={1.5}
                                        stroke-linecap="round"
                                      />
                                    </g>
                                    {/* Chamfered square pivot pin (non-circular per Iron Law #1) */}
                                    <rect
                                      x={-4.5}
                                      y={-4.5}
                                      width={9}
                                      height={9}
                                      rx={2}
                                      fill={PALETTE.slab}
                                      stroke={PALETTE.alt}
                                      stroke-width={2}
                                    />
                                  </g>
                                );
                              })()}
                            </Match>

                            {/* SPLITTER: machined Y-bifurcation wedge facing incoming port */}
                            <Match when={kind() === "splitter"}>
                              {(() => {
                                const inDir = () =>
                                  DIRECTIONS.find((d) => ref().ports[d] === "input") ?? "S";
                                return (
                                  <g
                                    transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${dirAngleDeg(inDir())})`}
                                  >
                                    <rect
                                      x={-16}
                                      y={-16}
                                      width={32}
                                      height={32}
                                      rx={5.5}
                                      fill="#EEF2F6"
                                      stroke={PALETTE.split}
                                      stroke-width={2.1}
                                    />
                                    {/* Crisp triangular Y-bifurcation prism prow pointing directly into the incoming orb */}
                                    <polygon
                                      points="12.5,0 -9.5,-11.5 -4,0 -9.5,11.5"
                                      fill={PALETTE.split}
                                      stroke={PALETTE.slab}
                                      stroke-width={1.2}
                                      stroke-linejoin="round"
                                    />
                                    {/* Internal machined split seam */}
                                    <line
                                      x1={9}
                                      y1={0}
                                      x2={-4}
                                      y2={0}
                                      stroke={PALETTE.slab}
                                      stroke-width={1.6}
                                      stroke-linecap="round"
                                    />
                                  </g>
                                );
                              })()}
                            </Match>

                            {/* ACCUMULATOR: vertical amber-brown reservoir gauge + stored numeral + charge surge pulse */}
                            <Match when={kind() === "accumulator"}>
                              {(() => {
                                const pulseBoost = () => (isAccumCharging() ? componentActionAnim().accumPulse * 5 : 0);
                                const fillH = () => Math.min(28, 7 + ref().state.storedValue * 2.4 + pulseBoost());
                                return (
                                  <g>
                                    <rect
                                      x={c().x - 14}
                                      y={c().y - 17}
                                      width={28}
                                      height={34}
                                      rx={4}
                                      fill={isAccumCharging() ? "#FDF5E4" : PALETTE.slab}
                                      stroke={isAccumCharging() ? PALETTE.orb : PALETTE.acc}
                                      stroke-width={isAccumCharging() ? 2.6 : 2.2}
                                    />
                                    <Show when={ref().state.storedValue > 0 || isAccumCharging()}>
                                      <rect
                                        x={c().x - 11}
                                        y={c().y + 14 - fillH()}
                                        width={22}
                                        height={fillH()}
                                        rx={2}
                                        fill={
                                          isAccumCharging()
                                            ? "rgba(245, 166, 0, 0.48)"
                                            : isAccumReady()
                                              ? "rgba(180, 83, 9, 0.34)"
                                              : "rgba(180, 83, 9, 0.2)"
                                        }
                                      />
                                    </Show>
                                    <text
                                      x={c().x}
                                      y={c().y + 0.8}
                                      text-anchor="middle"
                                      dominant-baseline="central"
                                      fill={PALETTE.acc}
                                      font-family="var(--font-sans)"
                                      font-size={ref().state.storedValue >= 10 ? "13.5" : "15.5"}
                                      font-weight={800}
                                    >
                                      {ref().state.storedValue > 0 ? ref().state.storedValue : "Σ"}
                                    </text>
                                  </g>
                                );
                              })()}
                            </Match>

                            {/* DAMAGE SINK: vermilion cannon block with directional barrel stub + firing recoil */}
                            <Match when={kind() === "damage_sink"}>
                              <g transform={`translate(${c().x}, ${(c().y + sinkRecoilY()).toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                                <rect
                                  x={-16}
                                  y={-8}
                                  width={32}
                                  height={22}
                                  rx={4}
                                  fill="#FCEAE7"
                                  stroke={PALETTE.dmg}
                                  stroke-width={2.2}
                                />
                                <rect x={-5.5} y={-20} width={11} height={13} rx={2} fill={PALETTE.dmg} />
                                <polyline
                                  points="-7.5,6.5 0,-1.5 7.5,6.5"
                                  fill="none"
                                  stroke={PALETTE.dmg}
                                  stroke-width={2.4}
                                  stroke-linecap="round"
                                  stroke-linejoin="round"
                                />
                              </g>
                            </Match>

                            {/* SHIELD SINK: cobalt geometric shield plate + firing recoil */}
                            <Match when={kind() === "shield_sink"}>
                              <g transform={`translate(0, ${sinkRecoilY().toFixed(2)})`}>
                                <polygon
                                  points={`${c().x},${c().y - 18} ${c().x + 17},${c().y - 9.5} ${c().x + 14.5},${c().y + 8.5} ${c().x},${c().y + 18.5} ${c().x - 14.5},${c().y + 8.5} ${c().x - 17},${c().y - 9.5}`}
                                  fill="#E8EFFC"
                                  stroke={PALETTE.shield}
                                  stroke-width={2.2}
                                  stroke-linejoin="round"
                                />
                                <polyline
                                  points={`${c().x - 7},${c().y + 1.5} ${c().x},${c().y - 5.5} ${c().x + 7},${c().y + 1.5}`}
                                  fill="none"
                                  stroke={PALETTE.shield}
                                  stroke-width={2.3}
                                  stroke-linecap="round"
                                  stroke-linejoin="round"
                                />
                              </g>
                            </Match>

                            {/* SLOW SINK: violet 3-loop cryo coil housing + firing recoil */}
                            <Match when={kind() === "slow_sink"}>
                              <g transform={`translate(${c().x}, ${(c().y + sinkRecoilY()).toFixed(2)})`}>
                                <rect
                                  x={-16.5}
                                  y={-16.5}
                                  width={33}
                                  height={33}
                                  rx={5}
                                  fill="#EFEAFB"
                                  stroke={PALETTE.slow}
                                  stroke-width={2.2}
                                />
                                <line x1={0} y1={-11.5} x2={0} y2={11.5} stroke={PALETTE.slow} stroke-width={2.3} stroke-linecap="round" />
                                <line x1={-10} y1={-5.8} x2={10} y2={5.8} stroke={PALETTE.slow} stroke-width={2} stroke-linecap="round" />
                                <line x1={10} y1={-5.8} x2={-10} y2={5.8} stroke={PALETTE.slow} stroke-width={2} stroke-linecap="round" />
                                <rect
                                  x={-3.5}
                                  y={-3.5}
                                  width={7}
                                  height={7}
                                  rx={1}
                                  fill={PALETTE.slab}
                                  stroke={PALETTE.ice}
                                  stroke-width={1.6}
                                />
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
                        </Show>

                        {/* ---------------------------------------------------
                            ZONE TOP-LEFT (TL): Permanent Identity & Cadence
                            (Always legible even when a live orb sits in center!)
                           --------------------------------------------------- */}
                        <Switch>
                          <Match when={kind() === "multiplier"}>
                            {(() => {
                              const multCfg = () => getMultiplierConfig(ref().cellDef);
                              const hotTone = () => overheated() || isOverheatForecast();
                              return (
                                <g>
                                  <g
                                    transform={
                                      isTransformFlash()
                                        ? `translate(${o().x + 19 + tlInset()}, ${o().y + 14 + tlInset()}) scale(1.18) translate(${-(o().x + 19 + tlInset())}, ${-(o().y + 14 + tlInset())})`
                                        : undefined
                                    }
                                  >
                                    <rect
                                      x={o().x + 7 + tlInset()}
                                      y={o().y + 6 + tlInset()}
                                      width={24}
                                      height={16}
                                      rx={3}
                                      fill={isTransformFlash() ? PALETTE.mult : hotTone() ? "#FCEAE7" : "#E6F5EC"}
                                      stroke={hotTone() ? PALETTE.dmg : PALETTE.mult}
                                      stroke-width={1.2}
                                    />
                                    <text
                                      x={o().x + 19 + tlInset()}
                                      y={o().y + 14.5 + tlInset()}
                                      text-anchor="middle"
                                      dominant-baseline="central"
                                      fill={isTransformFlash() ? PALETTE.slab : hotTone() ? PALETTE.dmg : PALETTE.mult}
                                      font-family="var(--font-sans)"
                                      font-size="10.5"
                                      font-weight={800}
                                    >
                                      {`×${multCfg().factor}`}
                                    </text>
                                  </g>
                                  <Show when={hasOrbHere()}>
                                    <text
                                      x={o().x + 19 + tlInset()}
                                      y={o().y + 28.5 + tlInset()}
                                      text-anchor="middle"
                                      dominant-baseline="central"
                                      fill={hotTone() ? PALETTE.dmg : PALETTE.mult}
                                      font-family="var(--font-mono)"
                                      font-size="8.2"
                                      font-weight={700}
                                    >
                                      {`≤${multCfg().overheatThreshold}`}
                                    </text>
                                  </Show>
                                </g>
                              );
                            })()}
                          </Match>

                          <Match when={kind() === "adder"}>
                            <g
                              transform={
                                isTransformFlash()
                                  ? `translate(${o().x + 19 + tlInset()}, ${o().y + 14 + tlInset()}) scale(1.18) translate(${-(o().x + 19 + tlInset())}, ${-(o().y + 14 + tlInset())})`
                                  : undefined
                              }
                            >
                              <rect
                                x={o().x + 7 + tlInset()}
                                y={o().y + 6 + tlInset()}
                                width={24}
                                height={16}
                                rx={3}
                                fill={isTransformFlash() ? PALETTE.adder : "#E2F5F1"}
                                stroke={PALETTE.adder}
                                stroke-width={1.2}
                              />
                              <text
                                x={o().x + 19 + tlInset()}
                                y={o().y + 14.5 + tlInset()}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={isTransformFlash() ? PALETTE.slab : PALETTE.adder}
                                font-family="var(--font-sans)"
                                font-size="10.5"
                                font-weight={800}
                              >
                                {`+${getAdderConfig(ref().cellDef).delta}`}
                              </text>
                            </g>
                          </Match>

                          <Match when={kind() === "alternator" && hasOrbHere()}>
                            <g>
                              <rect
                                x={o().x + 7 + tlInset()}
                                y={o().y + 6 + tlInset()}
                                width={20}
                                height={15}
                                rx={3}
                                fill="#EDF1F6"
                                stroke={PALETTE.alt}
                                stroke-width={1.1}
                              />
                              <text
                                x={o().x + 17 + tlInset()}
                                y={o().y + 13.8 + tlInset()}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.alt}
                                font-family="var(--font-mono)"
                                font-size="10"
                                font-weight={700}
                              >
                                ⤻
                              </text>
                            </g>
                          </Match>

                          <Match when={kind() === "splitter" && hasOrbHere()}>
                            <g>
                              <rect
                                x={o().x + 7 + tlInset()}
                                y={o().y + 6 + tlInset()}
                                width={20}
                                height={15}
                                rx={3}
                                fill="#EEF2F6"
                                stroke={PALETTE.split}
                                stroke-width={1.1}
                              />
                              <text
                                x={o().x + 17 + tlInset()}
                                y={o().y + 14 + tlInset()}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.split}
                                font-family="var(--font-sans)"
                                font-size="10"
                                font-weight={800}
                              >
                                ½
                              </text>
                            </g>
                          </Match>

                          <Match when={kind() === "producer"}>
                            <g>
                              {/* Crisp segmented rectangular cadence bar (NO circles!) */}
                              <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                                {(seg) => (
                                  <rect
                                    x={o().x + 7 + tlInset() + seg().idx * 9}
                                    y={o().y + 8 + tlInset()}
                                    width={7}
                                    height={7}
                                    rx={1.2}
                                    fill={
                                      seg().ready && !frozen()
                                        ? PALETTE.orb
                                        : seg().filled
                                          ? PALETTE.ink
                                          : "transparent"
                                    }
                                    stroke={PALETTE.ink}
                                    stroke-width={1.2}
                                  />
                                )}
                              </For>
                              <Show when={hasOrbHere()}>
                                <text
                                  x={o().x + 8 + tlInset()}
                                  y={o().y + 25.5 + tlInset()}
                                  fill={PALETTE.ink2}
                                  font-family="var(--font-mono)"
                                  font-size="8.5"
                                  font-weight={700}
                                >
                                  {`+${ref().cellDef.producer?.value ?? 2}`}
                                </text>
                              </Show>
                            </g>
                          </Match>

                          <Match when={kind() === "accumulator"}>
                            <g>
                              <rect
                                x={o().x + 7 + tlInset()}
                                y={o().y + 6 + tlInset()}
                                width={26}
                                height={15}
                                rx={3}
                                fill="#FBF1E3"
                                stroke={PALETTE.acc}
                                stroke-width={1.1}
                              />
                              <text
                                x={o().x + 20 + tlInset()}
                                y={o().y + 14 + tlInset()}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.acc}
                                font-family="var(--font-mono)"
                                font-size="9.5"
                                font-weight={700}
                              >
                                {`Σ${ref().state.storedValue}`}
                              </text>
                              <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                                {(seg) => (
                                  <rect
                                    x={o().x + 7 + tlInset() + seg().idx * 8}
                                    y={o().y + 23.5 + tlInset()}
                                    width={6}
                                    height={3.5}
                                    rx={0.8}
                                    fill={seg().filled ? PALETTE.acc : "transparent"}
                                    stroke={PALETTE.acc}
                                    stroke-width={1}
                                  />
                                )}
                              </For>
                            </g>
                          </Match>

                          <Match when={kind() === "damage_sink" && hasOrbHere()}>
                            <g>
                              <rect
                                x={o().x + 7 + tlInset()}
                                y={o().y + 6 + tlInset()}
                                width={20}
                                height={15}
                                rx={3}
                                fill="#FCEAE7"
                                stroke={PALETTE.dmg}
                                stroke-width={1.1}
                              />
                              <polygon
                                points={`${o().x + 17 + tlInset()},${o().y + 9.5 + tlInset()} ${o().x + 21 + tlInset()},${o().y + 17 + tlInset()} ${o().x + 13 + tlInset()},${o().y + 17 + tlInset()}`}
                                fill={PALETTE.dmg}
                              />
                            </g>
                          </Match>

                          <Match when={kind() === "shield_sink" && hasOrbHere()}>
                            <g>
                              <rect
                                x={o().x + 7 + tlInset()}
                                y={o().y + 6 + tlInset()}
                                width={20}
                                height={15}
                                rx={3}
                                fill="#E8EFFC"
                                stroke={PALETTE.shield}
                                stroke-width={1.1}
                              />
                              <text
                                x={o().x + 17 + tlInset()}
                                y={o().y + 14 + tlInset()}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.shield}
                                font-family="var(--font-sans)"
                                font-size="10"
                                font-weight={800}
                              >
                                ⛨
                              </text>
                            </g>
                          </Match>

                          <Match when={kind() === "slow_sink" && hasOrbHere()}>
                            <g>
                              <rect
                                x={o().x + 7 + tlInset()}
                                y={o().y + 6 + tlInset()}
                                width={20}
                                height={15}
                                rx={3}
                                fill="#EFEAFB"
                                stroke={PALETTE.slow}
                                stroke-width={1.1}
                              />
                              <text
                                x={o().x + 17 + tlInset()}
                                y={o().y + 14 + tlInset()}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slow}
                                font-family="var(--font-mono)"
                                font-size="10"
                                font-weight={700}
                              >
                                ❄
                              </text>
                            </g>
                          </Match>
                        </Switch>

                        {/* ---------------------------------------------------
                            ZONE TOP-RIGHT (TR): Status (Frozen / HOT) or Hover ↻
                           --------------------------------------------------- */}
                        <Switch>
                          <Match when={overheated()}>
                            <g>
                              <rect
                                x={o().x + CELL_SIZE - 33 - 2.5}
                                y={o().y + 8.5}
                                width={27}
                                height={16}
                                rx={3}
                                fill={PALETTE.dmg}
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
                                {`🔥${ref().state.overheatTurns}`}
                              </text>
                            </g>
                          </Match>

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
              </g>
            );
          }}
        </For>
      </g>

      {/* =====================================================================
          LAYER 4: Seam-Based Tracks & Open Port Caps (Classified ONCE Per Seam)
         ===================================================================== */}
      <g pointer-events="none">
        {/* Joined Seams: ONE uninterrupted track stroke straight across the gutter + kinetic flow shimmer */}
        <For each={seamAnalysis().joined} keyed={(s) => s.key}>
          {(seam) => {
            const dimmed = () =>
              hasHighlight() && !isCellHighlighted(seam().fromKey) && !isCellHighlighted(seam().toKey);
            const shiftFactor = () =>
              Math.min(shiftSeamFactor(seam().fromKey), shiftSeamFactor(seam().toKey));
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
                  opacity={(dimmed() ? 0.25 : seam().powered ? 1 : 0.45) * shiftFactor()}
                />
                <Show when={seam().flowActive}>
                  <line
                    x1={seam().x1}
                    y1={seam().y1}
                    x2={seam().x2}
                    y2={seam().y2}
                    class="pcb-track-flow"
                    opacity={(dimmed() ? 0.25 : 1) * shiftFactor()}
                  />
                </Show>
              </g>
            );
          }}
        </For>

        {/* Open Outputs: Vermilion open-end leak cap (⊐) + crisp × when powered */}
        <For each={seamAnalysis().openOuts} keyed={(s) => s.key}>
          {(seam) => {
            const dimmed = () => hasHighlight() && !isCellHighlighted(seam().cellKey);
            const angle = () => dirAngleDeg(seam().dir);
            const isSpillingNext = () =>
              !sideAnimation() && cellForecasts().spillingPorts.has(`${seam().cellKey}-${seam().dir}`);
            return (
              <g
                transform={`translate(${seam().cx.toFixed(1)}, ${seam().cy.toFixed(1)}) rotate(${angle()})`}
                opacity={(dimmed() ? 0.25 : 1) * shiftSeamFactor(seam().cellKey)}
              >
                {/* Open-end bracket sitting cleanly inside the slab with room for inset × */}
                <polyline
                  points="33,-6.5 38,-6.5 38,6.5 33,6.5"
                  fill="none"
                  stroke={seam().powered || isSpillingNext() ? PALETTE.dmg : PALETTE.ink3}
                  stroke-width={seam().powered || isSpillingNext() ? 2.2 : 1.7}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                {/* Crisp vermilion × leak risk indicator wholly inside the slab silhouette */}
                <Show when={seam().powered || isSpillingNext()}>
                  <g
                    class={{ "pcb-spill-pulse": isSpillingNext() }}
                    stroke={PALETTE.dmg}
                    stroke-width={isSpillingNext() ? 2.1 : 1.7}
                    stroke-linecap="round"
                  >
                    <line x1={41.5} y1={-2.5} x2={46.3} y2={2.5} />
                    <line x1={46.3} y1={-2.5} x2={41.5} y2={2.5} />
                  </g>
                </Show>
              </g>
            );
          }}
        </For>

        {/* Open Inputs: ONE crisp quiet inward V-notch at the slab edge */}
        <For each={seamAnalysis().openIns} keyed={(s) => s.key}>
          {(seam) => {
            const dimmed = () => hasHighlight() && !isCellHighlighted(seam().cellKey);
            const angle = () => dirAngleDeg(seam().dir);
            return (
              <g
                transform={`translate(${seam().cx.toFixed(1)}, ${seam().cy.toFixed(1)}) rotate(${angle()})`}
                opacity={(dimmed() ? 0.25 : 1) * shiftSeamFactor(seam().cellKey)}
              >
                <polyline
                  points="49.5,-6.5 43.5,0 49.5,6.5"
                  fill="none"
                  stroke={PALETTE.ink3}
                  stroke-width={2}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </g>
            );
          }}
        </For>
      </g>

      {/* =====================================================================
          LAYER 5: Live Orbs (Solid Flat Circles + Rim Heading Notches)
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
          LAYER 6: Explanatory Beat Choreography FX (Flow Split, Resolve, Causal Beams & Impact)
         ===================================================================== */}

      {/* Beat 1 — Splitter Y-Wedge Prism Flash as orb splits into two diverging orbs */}
      <Show when={flowSplitFx().items.length > 0}>
        <g pointer-events="none">
          <For each={flowSplitFx().items} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => flowSplitFx().t;
              const fade = () => 1 - easeOutCubic(t());
              const d1 = () => DIR_DELTA[fx().primaryDir];
              const d2 = () => DIR_DELTA[fx().secondaryDir];
              const reach = () => lerp(10, 34, easeOutCubic(t()));
              const prismSize = () => lerp(10, 22, easeOutCubic(t()));
              return (
                <g opacity={fade()}>
                  {/* Bright prism diamond flash right on the Y-wedge */}
                  <polygon
                    points={`${fx().x},${fx().y - prismSize()} ${fx().x + prismSize()},${fx().y} ${fx().x},${fx().y + prismSize()} ${fx().x - prismSize()},${fx().y}`}
                    fill={PALETTE.slab}
                    fill-opacity={0.78}
                    stroke={PALETTE.split}
                    stroke-width={2.2}
                    stroke-linejoin="round"
                  />
                  {/* Diverging prism rays along both splitter outputs */}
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

      {/* Beat 2 — Resolve FX */}
      <Show when={resolveFx().items.length > 0}>
        <g pointer-events="none">
          <For each={resolveFx().items} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => resolveFx().t;
              const fade = () => 1 - clamp01((t() - 0.52) / 0.48);
              return (
                <g opacity={fade()}>
                  {/* Producer: crisp amber pressure ring expanding around core */}
                  <Show when={fx().kind === "produce"}>
                    <g>
                      <circle
                        cx={fx().x}
                        cy={fx().y}
                        r={lerp(16, 38, easeOutCubic(t()))}
                        fill="none"
                        stroke={PALETTE.orb}
                        stroke-width={lerp(3.2, 1.0, easeOutCubic(t()))}
                        stroke-opacity={1 - easeOutCubic(t())}
                      />
                    </g>
                  </Show>

                  {/* Capacitor absorbs: brief amber charge flash around reservoir */}
                  <Show when={fx().kind === "accumulate_charge"}>
                    <rect
                      x={fx().x - 19 - easeOutCubic(t()) * 5}
                      y={fx().y - 21 - easeOutCubic(t()) * 5}
                      width={38 + easeOutCubic(t()) * 10}
                      height={42 + easeOutCubic(t()) * 10}
                      rx={5}
                      fill="rgba(245, 166, 0, 0.16)"
                      stroke={PALETTE.orb}
                      stroke-width={2.4}
                      opacity={1 - easeOutCubic(t())}
                    />
                  </Show>

                  {/* Capacitor releases: bright amber discharge ring expanding outward */}
                  <Show when={fx().kind === "accumulate_release"}>
                    <g>
                      <circle
                        cx={fx().x}
                        cy={fx().y}
                        r={lerp(14, 44, easeOutCubic(t()))}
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

                  {/* Sink chamber compression flash as orb ignites cannon / shield / cryo rail */}
                  <Show when={fx().kind === "sink_flash"}>
                    {(() => {
                      const flashT = () => clamp01(t() / 0.55);
                      return (
                        <Show when={flashT() < 1}>
                          <rect
                            x={fx().x - 16 - easeOutCubic(flashT()) * 10}
                            y={fx().y - 16 - easeOutCubic(flashT()) * 10}
                            width={32 + easeOutCubic(flashT()) * 20}
                            height={32 + easeOutCubic(flashT()) * 20}
                            rx={6}
                            fill={fx().accent ?? PALETTE.dmg}
                            fill-opacity={(1 - flashT()) * 0.28}
                            stroke={fx().accent ?? PALETTE.dmg}
                            stroke-width={lerp(3, 1.2, flashT())}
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

                  {/* Spill: crisp amber blot + vermilion cross at the open port */}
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
                      rx={5}
                      fill="none"
                      stroke={PALETTE.ice}
                      stroke-width={2.5}
                    />
                  </Show>

                  {/* Overheat Blowout: thermal burst + 8-ray crimson sparks + bold attempted>threshold pill */}
                  <Show when={fx().kind === "overheat"}>
                    {(() => {
                      const label = () => `${fx().attemptedValue ?? ""}>${fx().threshold ?? 16}`;
                      const pillW = () => Math.max(46, label().length * 7.8 + 14);
                      const pillScale = () => lerp(0.7, 1.0, easeOutBack(clamp01(t() / 0.36)));
                      return (
                        <g>
                          <rect
                            x={fx().x - 24 - easeOutCubic(t()) * 14}
                            y={fx().y - 24 - easeOutCubic(t()) * 14}
                            width={48 + easeOutCubic(t()) * 28}
                            height={48 + easeOutCubic(t()) * 28}
                            rx={6}
                            fill="rgba(222, 59, 38, 0.22)"
                            stroke={PALETTE.dmg}
                            stroke-width={2.8}
                          />
                          {/* 8-ray crimson thermal sparks */}
                          <g stroke={PALETTE.dmg} stroke-width={2.6} stroke-linecap="round">
                            <For each={OVERHEAT_SPARK_ANGLES} keyed={false}>
                              {(angle) => {
                                const r1 = () => 12 + easeOutCubic(t()) * 14;
                                const r2 = () => 24 + easeOutCubic(t()) * 24;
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
                          {/* Bold vermilion thermal blowout readout pill (e.g. 20>16) */}
                          <g
                            transform={`translate(${fx().x.toFixed(1)}, ${(fx().y - easeOutCubic(t()) * 10).toFixed(1)}) scale(${pillScale().toFixed(3)})`}
                          >
                            <rect
                              x={-pillW() / 2}
                              y={-12}
                              width={pillW()}
                              height={24}
                              rx={4}
                              fill={PALETTE.dmg}
                              stroke={PALETTE.slab}
                              stroke-width={1.8}
                            />
                            <text
                              x={0}
                              y={0.8}
                              text-anchor="middle"
                              dominant-baseline="central"
                              fill={PALETTE.slab}
                              font-family="var(--font-mono)"
                              font-size="11.5"
                              font-weight={800}
                            >
                              {label()}
                            </text>
                          </g>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Transform: crisp emerald / teal-emerald pulse square */}
                  <Show when={fx().kind === "transform"}>
                    <rect
                      x={fx().x - 22 - easeOutCubic(t()) * 7}
                      y={fx().y - 22 - easeOutCubic(t()) * 7}
                      width={44 + easeOutCubic(t()) * 14}
                      height={44 + easeOutCubic(t()) * 14}
                      rx={5}
                      fill="none"
                      stroke={fx().accent ?? PALETTE.mult}
                      stroke-width={2.4}
                    />
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Direct Causal Beams: Shield Sink -> Barrier & Cryo Rail -> Bus -> Frozen Target Tile */}
      <Show when={causalBeamsFx().length > 0}>
        <g pointer-events="none">
          <For each={causalBeamsFx()} keyed={(beam) => beam.id}>
            {(beam) => {
              const bx = () => beam().x;
              const by = () => beam().y;
              const op = () => beam().opacity;
              return (
                <g opacity={op()}>
                  {/* Shield Sink -> Front-Edge Shield Barrier: crisp cobalt energy ribbon + barrier connection flare */}
                  <Show when={beam().kind === "shield_beam"}>
                    {(() => {
                      const targetY = () => shieldBarrierY();
                      const headY = () => lerp(by(), targetY(), beam().sweepT);
                      const ft = () => beam().flareT;
                      const flareSpan = () => lerp(14, 58, easeOutCubic(ft()));
                      const flareDiamond = () => lerp(7, 14, easeOutCubic(ft()));
                      const flareOp = () => (ft() > 0 ? 1 - clamp01((ft() - 0.55) / 0.45) : 0);
                      return (
                        <g>
                          {/* Soft cobalt aura */}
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
                          {/* Crisp cobalt energy ribbon */}
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.shield}
                            stroke-width={4.2}
                            stroke-linecap="round"
                          />
                          {/* Bright bone-white center filament */}
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.5}
                            stroke-linecap="round"
                          />
                          {/* Glowing cobalt connection flare right on the front-edge Shield Barrier */}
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

                  {/* Firing Board Cryo Rail -> Front Edge Frost Lance (aligned pixel-for-pixel with EngagementBus) */}
                  <Show when={beam().kind === "cryo_out"}>
                    {(() => {
                      const edgeY = () => boardEdgeY();
                      const headY = () => lerp(by(), edgeY(), beam().sweepT);
                      const muzzleR = () => lerp(14, 24, easeOutCubic(beam().sweepT));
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
                          {/* Violet-ice muzzle flare at Cryo Rail core */}
                          <rect
                            x={bx() - muzzleR()}
                            y={by() - muzzleR()}
                            width={muzzleR() * 2}
                            height={muzzleR() * 2}
                            rx={5}
                            fill="none"
                            stroke={PALETTE.slow}
                            stroke-width={2.2}
                            opacity={1 - clamp01(beam().flareT)}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Receiving Board Front Edge -> Frozen Target Tile Frost Lance + Crystalline Lock-On Burst */}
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
                          {/* Incoming frost lance from board edge straight into target tile */}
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
                          {/* Crisp crystalline lock-on burst right on the frozen tile */}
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
                              {/* 4 snapping crystalline corner lock-on brackets */}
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
                              {/* Crisp ❄N frost lock pill */}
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
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Beat 3 — Impact FX: Cannon Pulse Bolt & +N Shield Badge */}
      <Show when={impactFx().items.length > 0}>
        <g pointer-events="none">
          <For each={impactFx().items} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => impactFx().t;
              const fade = () => 1 - clamp01((t() - 0.65) / 0.35);
              const floatY = () => fx().y - 20 - easeOutCubic(t()) * 18;
              return (
                <g opacity={fade()}>
                  {/* Damage Cannon: vermilion flash + crisp pulse bolt toward front edge + bold -N badge */}
                  <Show when={fx().kind === "damage"}>
                    <g>
                      <line
                        x1={fx().x}
                        y1={fx().y}
                        x2={fx().x}
                        y2={lerp(fx().y, frontEdgeY(), easeOutCubic(clamp01(t() * 1.4)))}
                        stroke={PALETTE.dmg}
                        stroke-width={5}
                        stroke-linecap="round"
                        stroke-opacity={0.35}
                      />
                      <line
                        x1={fx().x}
                        y1={lerp(fx().y, frontEdgeY(), easeOutCubic(clamp01(t() * 1.4 - 0.35)))}
                        x2={fx().x}
                        y2={lerp(fx().y, frontEdgeY(), easeOutCubic(clamp01(t() * 1.4)))}
                        stroke={PALETTE.dmg}
                        stroke-width={3.2}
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

                  {/* Shield Plate: crisp expanding cobalt plate wave + +N badge */}
                  <Show when={fx().kind === "shield"}>
                    <g>
                      <rect
                        x={fx().x - 22 - easeOutCubic(t()) * 16}
                        y={fx().y - 22 - easeOutCubic(t()) * 16}
                        width={44 + easeOutCubic(t()) * 32}
                        height={44 + easeOutCubic(t()) * 32}
                        rx={6}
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

      {/* Beat 4 — Shift FX: Expanding Vermilion Mechanical Rings + Bold Icon Stamp Emblems */}
      <Show when={shiftFxItems().length > 0}>
        <g pointer-events="none">
          <For each={shiftFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              const ringR = () => lerp(22, 66, easeOutCubic(fx().ringT));
              const ringOp = () => (fx().ringT > 0 ? (1 - fx().ringT) * 0.92 : 0);
              const innerR = () => lerp(16, 48, easeOutCubic(fx().ringT));
              const innerOp = () => (fx().ringT > 0 ? (1 - fx().ringT) * 0.52 : 0);
              const stampSize = 28;
              const stampX = () =>
                Math.max(stampSize / 2 + 6, Math.min(vb().width - stampSize / 2 - 6, fx().x));
              const stampY = () => Math.max(18, fx().y - 22 - easeOutCubic(fx().pillT) * 24);
              const stampOp = () => {
                const pt = fx().pillT;
                if (pt <= 0) return 0;
                if (pt < 0.14) return pt / 0.14;
                if (pt > 0.78) return clamp01((1 - pt) / 0.22);
                return 1;
              };
              const stampScale = () => lerp(0.76, 1, easeOutBack(clamp01(fx().pillT / 0.35)));
              return (
                <g>
                  <Show when={ringOp() > 0.01}>
                    <circle
                      cx={fx().x}
                      cy={fx().y}
                      r={ringR()}
                      fill="none"
                      stroke={PALETTE.dmg}
                      stroke-width={2.8}
                      opacity={ringOp()}
                    />
                    <circle
                      cx={fx().x}
                      cy={fx().y}
                      r={innerR()}
                      fill="none"
                      stroke={PALETTE.dmg}
                      stroke-width={1.5}
                      stroke-dasharray="5 4"
                      opacity={innerOp()}
                    />
                  </Show>
                  <Show when={stampOp() > 0.01}>
                    <g
                      opacity={stampOp()}
                      transform={`translate(${stampX().toFixed(1)}, ${stampY().toFixed(1)}) scale(${stampScale().toFixed(3)})`}
                    >
                      {/* Crisp vermilion mechanical stamp emblem */}
                      <rect
                        x={-stampSize / 2}
                        y={-stampSize / 2}
                        width={stampSize}
                        height={stampSize}
                        rx={5}
                        fill={PALETTE.dmg}
                        stroke={PALETTE.slab}
                        stroke-width={1.8}
                      />
                      <rect
                        x={-stampSize / 2 + 3}
                        y={-stampSize / 2 + 3}
                        width={stampSize - 6}
                        height={stampSize - 6}
                        rx={2.5}
                        fill="none"
                        stroke={PALETTE.slab}
                        stroke-width={0.9}
                        stroke-opacity={0.45}
                      />
                      <text
                        x={0}
                        y={0.8}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-sans)"
                        font-size="16"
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

      {/* =====================================================================
          LAYER 6B: Unmistakable Front-Edge Cobalt Shield Barrier (Pure Icon + Number)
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
          const impT = () => liveShieldImpactT();
          const inShift = () => Boolean(sideAnimation()?.hasShift && sideAnimation()?.phase === "shift");
          const shiftFade = () => (inShift() ? 1 - clamp01(shiftProgress() / 0.28) : 1);

          // Unused live shield visibly fades out over impact (1 -> 0.25) so player sees it expire empty
          const groupOpacity = () => {
            if (!isLive()) return 1;
            if (!isActive()) {
              return lerp(1, 0.25, easeOutCubic(impT())) * shiftFade();
            }
            return shiftFade();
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
                    /* Unused / Off-Beat Shield: dashed hollow cobalt barrier bar + dashed bone-white pill */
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
                  {/* Active / Blocking Shield: bold solid chamfered cobalt plate + solid pill */}
                  <g>
                    {/* Live resolve/impact pulse glow & expanding deflection ripple */}
                    <Show when={isLive()}>
                      <line
                        x1={barX0() + 4}
                        y1={by()}
                        x2={barX1() - 4}
                        y2={by()}
                        stroke={PALETTE.shield}
                        stroke-width={impT() > 0 ? lerp(13, 7, easeOutCubic(impT())) : 10}
                        stroke-opacity={impT() > 0 ? lerp(0.42, 0.14, impT()) : 0.28}
                        stroke-linecap="round"
                      />
                      <Show when={impT() > 0 && impT() < 1}>
                        <line
                          x1={cx() - (barW() * lerp(0.55, 1.08, easeOutCubic(impT()))) / 2}
                          y1={by() + outSign() * lerp(3, 16, easeOutCubic(impT()))}
                          x2={cx() + (barW() * lerp(0.55, 1.08, easeOutCubic(impT()))) / 2}
                          y2={by() + outSign() * lerp(3, 16, easeOutCubic(impT()))}
                          stroke={PALETTE.shield}
                          stroke-width={lerp(2.8, 1.0, easeOutCubic(impT()))}
                          stroke-opacity={(1 - impT()) * 0.8}
                          stroke-linecap="round"
                        />
                      </Show>
                    </Show>

                    {/* Solid bold chamfered cobalt barrier plate */}
                    <path
                      d={solidPlatePath()}
                      fill={PALETTE.shield}
                      stroke={PALETTE.slab}
                      stroke-width={1}
                      stroke-linejoin="round"
                    />

                    {/* Centered solid cobalt pill */}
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
          LAYER 7: Ghost Placement / Move Footprint Preview
         ===================================================================== */}
      <Show when={ghostFootprintData()}>
        {(gd) => {
          const valid = () => gd().ghost.valid;
          return (
            <g pointer-events="none">
              <path
                d={gd().slabPath}
                fill={valid() ? "rgba(251, 250, 246, 0.84)" : "rgba(252, 234, 231, 0.84)"}
                stroke={valid() ? PALETTE.mult : PALETTE.dmg}
                stroke-width={2.4}
                stroke-dasharray={valid() ? undefined : "6 4"}
                stroke-linejoin="round"
              />

              {/* Ghost tracks preview so rotation orientation is immediately obvious */}
              <For each={gd().cells} keyed={(c) => `gp-${c.x},${c.y}`}>
                {(cell) => {
                  const c = () => cellCenter(cell().x, cell().y);
                  const tracks = () =>
                    buildCellTracks(c().x, c().y, cell().ports, undefined, undefined, CELL_SIZE, {
                      kind: cell().cellDef.kind,
                      cellDef: cell().cellDef,
                      rotation: gd().ghost.rotation,
                      altIndex: 0,
                    });
                  const crossoverOverAngle = () => {
                    if (cell().cellDef.kind !== "crossover") return 0;
                    const cfg = getCrossoverConfig(cell().cellDef);
                    return dirAngleDeg(rotateDir(cfg.laneA.out, gd().ghost.rotation));
                  };
                  return (
                    <g opacity={0.78}>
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
                              stroke={valid() ? PALETTE.ink : PALETTE.dmg}
                              stroke-width={seg().inactive ? 3.8 : 5.5}
                              stroke-dasharray={seg().inactive ? "5 5" : undefined}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              opacity={seg().inactive ? 0.55 : 1}
                            />
                          </>
                        )}
                      </For>
                      <For each={tracks().outputChevrons} keyed={(ch) => ch.dir}>
                        {(ch) => (
                          <polygon
                            points="-3.2,-4.4 4.4,0 -3.2,4.4"
                            fill={valid() ? PALETTE.ink : PALETTE.dmg}
                            opacity={ch().inactive ? 0.5 : 1}
                            transform={`translate(${ch().x.toFixed(1)}, ${ch().y.toFixed(1)}) rotate(${ch().angle})`}
                          />
                        )}
                      </For>
                    </g>
                  );
                }}
              </For>

              {/* Crisp emerald square snap indicators where ghost ports join existing neighbors */}
              <Show when={valid()}>
                <For each={gd().snapPoints} keyed={(sp) => sp.key}>
                  {(sp) => (
                    <rect
                      x={sp().x - 5}
                      y={sp().y - 5}
                      width={10}
                      height={10}
                      rx={1.5}
                      fill={PALETTE.mult}
                      stroke={PALETTE.slab}
                      stroke-width={1.5}
                    />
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
