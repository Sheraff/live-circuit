import { For, Match, Show, Switch } from "solid-js";
import {
  DIRECTIONS,
  getCrossoverConfig,
  getReactiveProducerConfig,
  transformDir,
} from "../../engine/geometry";
import type { Direction } from "../../engine/types";
import {
  BOARD_PAD,
  buildBreadcrumbPath,
  buildCellTracks,
  CELL_SIZE,
  CELL_STRIDE,
  cellCenter,
  clamp01,
  columnCenterX,
  dirAngleDeg,
  easeInOutQuad,
  easeOutCubic,
  hasTintedSurface,
  isMachineTile,
  lerp,
  machineTintFill,
  PALETTE,
  quadBezierPoint,
  tileAccentColor,
} from "../svgHelpers";
import type { computeCellForecasts, JoinedSeam, MismatchSeam, OpenInSeam, OpenOutSeam } from "../svgHelpers";
import type { ColumnThreatKind, OrbBreadcrumbTrail, TickAnimationState } from "../uiTypes";
import { CHAMBER_R, MACHINE_HALF, trailAccentColor } from "./pcbTypes";
import type {
  ForecastBeamItem,
  ForecastClashCell,
  GhostFootprintData,
  IntroElbowCue,
  PortalTetherItem,
  RecentShiftItem,
} from "./pcbTypes";
import { MismatchSeamGlyph } from "./PcbPrimitives";

export interface PcbPreOrbOverlaysLayerProps {
  side: "player" | "enemy";
  cols: number;
  vb: { width: number; height: number; viewBox: string };
  highlightColumn?: number | null;
  threatColumns?: ReadonlyMap<number, ColumnThreatKind> | null;
  animNow: TickAnimationState | null;
  scrubTrails?: readonly OrbBreadcrumbTrail[] | null;
  cellForecasts: ReturnType<typeof computeCellForecasts>;
  cellDimOpacity: (key: string) => number;
  shiftSpotlightDim: number;
  shiftTouchedCellKeys: ReadonlySet<string>;
  staticJoinedSeams: readonly JoinedSeam[];
  staticOpenOuts: readonly OpenOutSeam[];
  staticOpenIns: readonly OpenInSeam[];
  portalTethers: readonly PortalTetherItem[];
  shiftSeamFactor: (key: string) => number;
  matFill: string;
}

export function PcbPreOrbOverlaysLayer(props: PcbPreOrbOverlaysLayerProps) {
  const animNow = () => props.animNow;
  const cellForecasts = () => props.cellForecasts;
  const cellDimOpacity = (k: string) => props.cellDimOpacity(k);
  const shiftSpotlightDim = () => props.shiftSpotlightDim;
  const shiftTouchedCellKeys = () => props.shiftTouchedCellKeys;
  const staticJoinedSeams = () => props.staticJoinedSeams;
  const staticOpenOuts = () => props.staticOpenOuts;
  const staticOpenIns = () => props.staticOpenIns;
  const portalTethers = () => props.portalTethers;
  const shiftSeamFactor = (k: string) => props.shiftSeamFactor(k);
  const matFill = () => props.matFill;

  const threatEntries = () => {
    if (props.side !== "player" || animNow()) return [];
    const map = props.threatColumns;
    if (!map || map.size === 0) return [];
    const out: Array<{ col: number; kind: ColumnThreatKind }> = [];
    for (const [col, kind] of map.entries()) {
      if (col >= 0 && col < props.cols) out.push({ col, kind });
    }
    return out;
  };

  const activeGuideCol = () => {
    if (animNow()) return null;
    const col = props.highlightColumn;
    if (col == null || col < 0 || col >= props.cols) return null;
    return col;
  };

  return (
    <>
      {/* =====================================================================
          LAYER 3.8: Faint Rival-Beam Threat Columns (Player Board) & Cross-Divider Column Guide
         ===================================================================== */}
      <Show when={threatEntries().length > 0}>
        <g pointer-events="none">
          <For each={threatEntries()} keyed={(t) => `thr-${t.col}`}>
            {(entry) => {
              const colX = () => BOARD_PAD + entry().col * CELL_STRIDE;
              const cx = () => columnCenterX(entry().col);
              const tintFill = () => {
                const k = entry().kind;
                if (k === "cryo") return "rgba(60, 153, 204, 0.045)";
                if (k === "siphon") return "rgba(192, 38, 211, 0.04)";
                return "rgba(147, 51, 234, 0.045)";
              };
              return (
                <g>
                  <rect
                    x={colX()}
                    y={BOARD_PAD}
                    width={CELL_SIZE}
                    height={props.vb.height - BOARD_PAD * 2}
                    rx={4}
                    fill={tintFill()}
                  />
                  <Switch>
                    <Match when={entry().kind === "cryo"}>
                      <line
                        x1={cx() - 26}
                        y1={2.5}
                        x2={cx() + 26}
                        y2={2.5}
                        stroke={PALETTE.ice}
                        stroke-width={2.4}
                        stroke-linecap="round"
                        opacity={0.78}
                      />
                      <polygon
                        points={`${cx() - 4.2},3.8 ${cx() + 4.2},3.8 ${cx()},8.2`}
                        fill={PALETTE.slow}
                        opacity={0.75}
                      />
                    </Match>
                    <Match when={entry().kind === "siphon"}>
                      <line
                        x1={cx() - 26}
                        y1={2.5}
                        x2={cx() + 26}
                        y2={2.5}
                        stroke={PALETTE.siphon}
                        stroke-width={2.4}
                        stroke-linecap="round"
                        opacity={0.78}
                      />
                      <polygon
                        points={`${cx() - 4.2},8.2 ${cx() + 4.2},8.2 ${cx()},3.6`}
                        fill={PALETTE.siphon}
                        opacity={0.75}
                      />
                    </Match>
                    <Match when={entry().kind === "both"}>
                      <line
                        x1={cx() - 26}
                        y1={2.5}
                        x2={cx() - 2}
                        y2={2.5}
                        stroke={PALETTE.ice}
                        stroke-width={2.4}
                        stroke-linecap="round"
                        opacity={0.8}
                      />
                      <line
                        x1={cx() + 2}
                        y1={2.5}
                        x2={cx() + 26}
                        y2={2.5}
                        stroke={PALETTE.siphon}
                        stroke-width={2.4}
                        stroke-linecap="round"
                        opacity={0.8}
                      />
                      <polygon
                        points={`${cx()},1.2 ${cx() + 3.8},5 ${cx()},8.8 ${cx() - 3.8},5`}
                        fill={PALETTE.slow}
                        opacity={0.82}
                      />
                    </Match>
                  </Switch>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      <Show when={activeGuideCol() !== null}>
        {(() => {
          const gx = () => BOARD_PAD + activeGuideCol()! * CELL_STRIDE - 2;
          const gw = CELL_SIZE + 4;
          const topOp = () => (props.side === "player" ? 0.52 : 0.26);
          const botOp = () => (props.side === "enemy" ? 0.52 : 0.26);
          const topW = () => (props.side === "player" ? 1.8 : 1.2);
          const botW = () => (props.side === "enemy" ? 1.8 : 1.2);
          return (
            <g pointer-events="none">
              <rect
                x={gx()}
                y={2}
                width={gw}
                height={props.vb.height - 4}
                rx={3}
                fill="rgba(14, 165, 233, 0.06)"
              />
              <line
                x1={gx() + 6}
                y1={2}
                x2={gx() + gw - 6}
                y2={2}
                stroke="#0EA5E9"
                stroke-width={topW()}
                stroke-opacity={topOp()}
                stroke-linecap="round"
              />
              <line
                x1={gx() + 6}
                y1={props.vb.height - 2}
                x2={gx() + gw - 6}
                y2={props.vb.height - 2}
                stroke="#0EA5E9"
                stroke-width={botW()}
                stroke-opacity={botOp()}
                stroke-linecap="round"
              />
            </g>
          );
        })()}
      </Show>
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
          LAYER 4C: Curved Magenta Wormhole Tether Arcs (Subtle Persistent / Hover / Ghost / Live Warp!)
         ===================================================================== */}
      <Show when={portalTethers().length > 0}>
        <g pointer-events="none">
          <For each={portalTethers()} keyed={(pt) => pt.id}>
            {(pt) => {
              const isWarp = () => pt().mode === "warp";
              const isIdle = () => pt().mode === "idle";
              const wt = () => pt().warpT;
              const arcOpacity = () => {
                if (isIdle()) return 0.22;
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
                    stroke-width={isWarp() ? 8 : isIdle() ? 3.4 : 5.6}
                    stroke-linecap="round"
                    opacity={isIdle() ? 0.24 : arcOpacity() * 0.82}
                  />
                  {/* Curved magenta dashed tether arc (calm static whisper when idle; animated on hover/warp) */}
                  <path
                    d={pt().d}
                    fill="none"
                    stroke={PALETTE.portal}
                    stroke-width={isWarp() ? 3.8 : isIdle() ? 1.9 : 2.8}
                    stroke-dasharray={isWarp() ? "8 5" : isIdle() ? "5 6" : "6 4.5"}
                    stroke-linecap="round"
                    class={isIdle() ? undefined : "pcb-cryo-ghost"}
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
                    stroke-width={isIdle() ? 0.8 : 1.1}
                    stroke-linejoin="round"
                    opacity={isIdle() ? 0.3 : arcOpacity()}
                    transform={`translate(${pt().mid.x.toFixed(1)}, ${pt().mid.y.toFixed(1)}) rotate(${pt().angleDeg.toFixed(1)})${isIdle() ? " scale(0.76)" : ""}`}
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

    </>
  );
}

export interface PcbPostOrbOverlaysLayerProps {
  side: "player" | "enemy";
  spotlightForecast?: boolean;
  vb: { width: number; height: number; viewBox: string };
  animNow: TickAnimationState | null;
  cellDimOpacity: (key: string) => number;
  shiftSpotlightDim: number;
  shiftTouchedCellKeys: ReadonlySet<string>;
  staticMismatches: readonly MismatchSeam[];
  recentShiftItems: readonly RecentShiftItem[];
  forecastClashCells: readonly ForecastClashCell[];
  forecastBeams: readonly ForecastBeamItem[];
  frontEdgeY: number;
  boardEdgeY: number;
  shieldBarrierY: number;
  shiftSeamFactor: (key: string) => number;
}

export function PcbPostOrbOverlaysLayer(props: PcbPostOrbOverlaysLayerProps) {
  const vb = () => props.vb;
  const animNow = () => props.animNow;
  const cellDimOpacity = (k: string) => props.cellDimOpacity(k);
  const shiftSpotlightDim = () => props.shiftSpotlightDim;
  const shiftTouchedCellKeys = () => props.shiftTouchedCellKeys;
  const staticMismatches = () => props.staticMismatches;
  const recentShiftItems = () => props.recentShiftItems;
  const forecastClashCells = () => props.forecastClashCells;
  const forecastBeams = () => props.forecastBeams;
  const frontEdgeY = () => props.frontEdgeY;
  const boardEdgeY = () => props.boardEdgeY;
  const shieldBarrierY = () => props.shieldBarrierY;
  const shiftSeamFactor = (k: string) => props.shiftSeamFactor(k);

  return (
    <>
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

                  {/* Siphon -> Board Edge dashed electric-magenta tractor preview */}
                  <Match when={fb().kind === "siphon_out"}>
                    {(() => {
                      const ty = () => boardEdgeY();
                      const strokeCol = () => (fb().hit ? PALETTE.siphon : PALETTE.ink3);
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
                            opacity={0.72}
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={ty()}
                            stroke={strokeCol()}
                            stroke-width={3.2}
                            stroke-dasharray="6 4"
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

                  {/* Incoming Siphon Forecast: dashed magenta tractor beam targeting victim orb (or stopping at Armor) */}
                  <Match when={fb().kind === "siphon_in"}>
                    {(() => {
                      const ey = () => boardEdgeY();
                      const ty = () => fb().endY ?? by();
                      const strokeCol = () => (fb().hit ? PALETTE.siphon : PALETTE.ink2);
                      return (
                        <g>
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
                            stroke={strokeCol()}
                            stroke-width={3.1}
                            stroke-dasharray="6 4"
                            stroke-linecap="round"
                            class="pcb-cryo-ghost"
                          />
                          <Show when={fb().hit}>
                            <circle
                              cx={bx()}
                              cy={ty()}
                              r={23}
                              fill="#E879F9"
                              fill-opacity={0.18}
                              stroke={PALETTE.siphon}
                              stroke-width={2.2}
                              stroke-dasharray="5 3"
                            />
                          </Show>
                        </g>
                      );
                    })()}
                  </Match>

                  {/* Reflector Mirror Bounce Forecast: silver-cyan prism indicator at mirror plate */}
                  <Match when={fb().kind === "reflect"}>
                    {(() => {
                      const ey = () => boardEdgeY();
                      const my = () => fb().endY ?? by();
                      const strokeCol = () => (fb().beamKind === "siphon" ? PALETTE.siphon : PALETTE.slow);
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={ey()}
                            x2={bx()}
                            y2={my()}
                            stroke={PALETTE.slab}
                            stroke-width={6}
                            stroke-linecap="round"
                            opacity={0.72}
                          />
                          <line
                            x1={bx()}
                            y1={ey()}
                            x2={bx()}
                            y2={my()}
                            stroke={PALETTE.reflector}
                            stroke-width={3.2}
                            stroke-dasharray="5 4"
                            stroke-linecap="round"
                            class="pcb-cryo-ghost"
                          />
                          <line
                            x1={bx() - 26}
                            y1={my()}
                            x2={bx() + 26}
                            y2={my()}
                            stroke={PALETTE.reflector}
                            stroke-width={4}
                            stroke-linecap="round"
                          />
                          <circle cx={bx()} cy={my()} r={6} fill="#FFFFFF" stroke={strokeCol()} stroke-width={2} />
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

    </>
  );
}

export interface PcbGhostOverlayLayerProps {
  ghostFootprintData: GhostFootprintData | null;
}

export function PcbGhostOverlayLayer(props: PcbGhostOverlayLayerProps) {
  const ghostFootprintData = () => props.ghostFootprintData;

  return (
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

  );
}

export interface PcbIntroCuesLayerProps {
  introElbowCues: readonly IntroElbowCue[];
  onFlipPiece?: (instanceId: string) => void;
}

export function PcbIntroCuesLayer(props: PcbIntroCuesLayerProps) {
  const introElbowCues = () => props.introElbowCues;

  return (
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
  );
}
