import { createMemo, For, Match, Show, Switch } from "solid-js";
import {
  cellKey,
  DIRECTIONS,
  DIR_DELTA,
  getAdderConfig,
  getAlternatorOutputs,
  getCrossoverConfig,
  getFootprint,
  getMultiplierConfig,
  getReactiveProducerConfig,
  getResonatorWings,
  getSkimmerConfig,
  opposite,
  transformDir,
} from "../engine/geometry";
import type { FootprintCell } from "../engine/geometry";
import type { Direction } from "../engine/types";
import {
  alternatorArmAngle,
  buildCellTracks,
  buildMomentumElbowGeometry,
  buildPolyominoSlabPath,
  dirAngleDeg,
  hasTintedSurface,
  isMachineTile,
  machineTintFill,
  PALETTE,
  tileAccentColor,
} from "./svgHelpers";
import type { PieceMiniSvgProps } from "./uiTypes";

const MINI_CELL = 44;
const MINI_GUTTER = 3;
const MINI_STRIDE = MINI_CELL + MINI_GUTTER;
const MINI_PAD = 7;

interface MiniJoinedLink {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface MiniPortConnector {
  key: string;
  cx: number;
  cy: number;
  dir: Direction;
  mode: "input" | "output";
}

interface MiniSyncBridge {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  midX: number;
  midY: number;
  angleDeg: number;
  dist: number;
  gapped: boolean;
  archSign: 1 | -1;
}

interface MiniResonatorCoil {
  key: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  angleDeg: number;
  dist: number;
}

interface MiniWrapperBridge {
  key: string;
  midX: number;
  midY: number;
  angleDeg: number;
  dist: number;
}

interface MiniHarmonicBridge {
  key: string;
  midX: number;
  midY: number;
  angleDeg: number;
  dist: number;
}

interface MiniShuttleBridge {
  key: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  midX: number;
  midY: number;
  angleDeg: number;
  dist: number;
}

export function PieceMiniSvg(props: PieceMiniSvgProps) {
  const rotation = () => props.rotation ?? 0;
  const flipped = () => Boolean(props.flipped);
  const size = () => props.size ?? 68;

  const layout = createMemo(() => {
    const cells = getFootprint(props.def, 0, 0, rotation(), flipped());
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of cells) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
    }
    const cols = Math.max(1, maxX - minX + 1);
    const rows = Math.max(1, maxY - minY + 1);
    const spanW = cols * MINI_CELL + Math.max(0, cols - 1) * MINI_GUTTER;
    const spanH = rows * MINI_CELL + Math.max(0, rows - 1) * MINI_GUTTER;
    const span = Math.max(spanW, spanH);
    const viewSize = span + MINI_PAD * 2;
    const baseOffsetX = MINI_PAD + (span - spanW) / 2 - minX * MINI_STRIDE;
    const baseOffsetY = MINI_PAD + (span - spanH) / 2 - minY * MINI_STRIDE;

    const originFn = (x: number, y: number) => ({
      x: baseOffsetX + x * MINI_STRIDE,
      y: baseOffsetY + y * MINI_STRIDE,
    });

    const slabPath = buildPolyominoSlabPath(cells, originFn, MINI_CELL, MINI_GUTTER, 5);

    const cellByKey = new Map<string, FootprintCell>();
    for (const c of cells) cellByKey.set(cellKey(c.x, c.y), c);

    const joinedLinks: MiniJoinedLink[] = [];
    const openInByCell = new Map<string, Set<Direction>>();
    const openOutByCell = new Map<string, Set<Direction>>();
    const portConnectors: MiniPortConnector[] = [];

    for (const c of cells) {
      const k = cellKey(c.x, c.y);
      const orig = originFn(c.x, c.y);
      const cx = orig.x + MINI_CELL / 2;
      const cy = orig.y + MINI_CELL / 2;

      for (const dir of DIRECTIONS) {
        const mode = c.ports[dir];
        if (mode === "closed") continue;
        const nx = c.x + DIR_DELTA[dir].dx;
        const ny = c.y + DIR_DELTA[dir].dy;
        const neighbor = cellByKey.get(cellKey(nx, ny));
        const oppMode = neighbor?.ports[opposite(dir)] ?? "closed";

        const isJoined =
          (mode === "output" && oppMode === "input") || (mode === "input" && oppMode === "output");

        if (isJoined) {
          if (mode === "output" && neighbor) {
            const nOrig = originFn(nx, ny);
            const ncx = nOrig.x + MINI_CELL / 2;
            const ncy = nOrig.y + MINI_CELL / 2;
            const d = DIR_DELTA[dir];
            const half = MINI_CELL / 2;
            joinedLinks.push({
              key: `mj-${k}-${dir}`,
              x1: cx + d.dx * (half - 1.5),
              y1: cy + d.dy * (half - 1.5),
              x2: ncx - d.dx * (half - 1.5),
              y2: ncy - d.dy * (half - 1.5),
            });
          }
        } else if (mode === "input") {
          let s = openInByCell.get(k);
          if (!s) {
            s = new Set();
            openInByCell.set(k, s);
          }
          s.add(dir);
          portConnectors.push({ key: `in-${k}-${dir}`, cx, cy, dir, mode: "input" });
        } else if (mode === "output") {
          let s = openOutByCell.get(k);
          if (!s) {
            s = new Set();
            openOutByCell.set(k, s);
          }
          s.add(dir);
          portConnectors.push({ key: `out-${k}-${dir}`, cx, cy, dir, mode: "output" });
        }
      }
    }

    const syncBridges: MiniSyncBridge[] = [];
    const syncCells = cells.filter((c) => c.cellDef.kind === "sync_gate");
    if (syncCells.length >= 2) {
      const spineCells = cells.filter((c) => c.cellDef.kind === "resonator");
      const fallbackSpine = spineCells.length > 0 ? spineCells : cells.filter((c) => c.cellDef.kind !== "sync_gate");
      for (let i = 0; i < syncCells.length - 1; i++) {
        const a = syncCells[i];
        const b = syncCells[i + 1];
        const oa = originFn(a.x, a.y);
        const ob = originFn(b.x, b.y);
        const x1 = oa.x + MINI_CELL / 2;
        const y1 = oa.y + MINI_CELL / 2;
        const x2 = ob.x + MINI_CELL / 2;
        const y2 = ob.y + MINI_CELL / 2;
        const midX = (x1 + x2) / 2;
        const midY = (y1 + y2) / 2;
        const dist = Math.hypot(x2 - x1, y2 - y1);
        const gapped = Math.hypot(b.x - a.x, b.y - a.y) > 1.4;
        let archSign: 1 | -1 = -1;
        if (gapped && fallbackSpine.length > 0) {
          let sx = 0;
          let sy = 0;
          for (const sc of fallbackSpine) {
            const os = originFn(sc.x, sc.y);
            sx += os.x + MINI_CELL / 2;
            sy += os.y + MINI_CELL / 2;
          }
          sx /= fallbackSpine.length;
          sy /= fallbackSpine.length;
          const ux = (x2 - x1) / (dist || 1);
          const uy = (y2 - y1) / (dist || 1);
          const dot = (sx - midX) * -uy + (sy - midY) * ux;
          archSign = dot >= 0 ? 1 : -1;
        }
        syncBridges.push({
          key: `msb-${i}`,
          x1,
          y1,
          x2,
          y2,
          midX,
          midY,
          angleDeg: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
          dist,
          gapped,
          archSign,
        });
      }
    }

    const resonatorCoils: MiniResonatorCoil[] = [];
    for (const c of cells) {
      if (c.cellDef.kind !== "resonator") continue;
      const oc = originFn(c.x, c.y);
      const cx = oc.x + MINI_CELL / 2;
      const cy = oc.y + MINI_CELL / 2;
      for (const wi of getResonatorWings(props.def, c.cellIndex)) {
        const wing = cells.find((w) => w.cellIndex === wi);
        if (!wing) continue;
        const ow = originFn(wing.x, wing.y);
        const wx = ow.x + MINI_CELL / 2;
        const wy = ow.y + MINI_CELL / 2;
        resonatorCoils.push({
          key: `mrc-${c.cellIndex}-${wi}`,
          fromX: wx,
          fromY: wy,
          toX: cx,
          toY: cy,
          angleDeg: (Math.atan2(cy - wy, cx - wx) * 180) / Math.PI,
          dist: Math.hypot(cx - wx, cy - wy),
        });
      }
    }

    const wrapperBridges: MiniWrapperBridge[] = [];
    const wIn = cells.find((c) => c.cellDef.kind === "wrapper_in");
    const wOut = cells.find((c) => c.cellDef.kind === "wrapper_out");
    if (wIn && wOut) {
      const oa = originFn(wIn.x, wIn.y);
      const ob = originFn(wOut.x, wOut.y);
      const x1 = oa.x + MINI_CELL / 2;
      const y1 = oa.y + MINI_CELL / 2;
      const x2 = ob.x + MINI_CELL / 2;
      const y2 = ob.y + MINI_CELL / 2;
      wrapperBridges.push({
        key: "mwb-0",
        midX: (x1 + x2) / 2,
        midY: (y1 + y2) / 2,
        angleDeg: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
        dist: Math.hypot(x2 - x1, y2 - y1),
      });
    }

    const harmonicBridges: MiniHarmonicBridge[] = [];
    const hCells = cells.filter((c) => c.cellDef.kind === "harmonic");
    if (hCells.length >= 2) {
      for (let i = 0; i < hCells.length - 1; i++) {
        const a = hCells[i];
        const b = hCells[i + 1];
        const oa = originFn(a.x, a.y);
        const ob = originFn(b.x, b.y);
        const x1 = oa.x + MINI_CELL / 2;
        const y1 = oa.y + MINI_CELL / 2;
        const x2 = ob.x + MINI_CELL / 2;
        const y2 = ob.y + MINI_CELL / 2;
        harmonicBridges.push({
          key: `mhb-${i}`,
          midX: (x1 + x2) / 2,
          midY: (y1 + y2) / 2,
          angleDeg: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
          dist: Math.hypot(x2 - x1, y2 - y1),
        });
      }
    }

    const shuttleBridges: MiniShuttleBridge[] = [];
    const sCells = cells.filter((c) => c.cellDef.kind === "shuttle_doubler");
    if (sCells.length >= 2) {
      const a = sCells[0];
      const b = sCells[1];
      const oa = originFn(a.x, a.y);
      const ob = originFn(b.x, b.y);
      const x0 = oa.x + MINI_CELL / 2;
      const y0 = oa.y + MINI_CELL / 2;
      const x1 = ob.x + MINI_CELL / 2;
      const y1 = ob.y + MINI_CELL / 2;
      shuttleBridges.push({
        key: "msh-0",
        x0,
        y0,
        x1,
        y1,
        midX: (x0 + x1) / 2,
        midY: (y0 + y1) / 2,
        angleDeg: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI,
        dist: Math.hypot(x1 - x0, y1 - y0),
      });
    }

    return {
      cells,
      viewSize,
      viewBox: `0 0 ${viewSize} ${viewSize}`,
      originFn,
      slabPath,
      joinedLinks,
      openInByCell,
      openOutByCell,
      portConnectors,
      syncBridges,
      resonatorCoils,
      wrapperBridges,
      harmonicBridges,
      shuttleBridges,
    };
  });

  const isEnemy = () => props.def.owner === "enemy";

  return (
    <svg
      width={size()}
      height={size()}
      viewBox={layout().viewBox}
      style={{ display: "block", overflow: "visible" }}
      aria-hidden="true"
    >
      {/* Unified hard drop shadow beneath the merged ceramic slab */}
      <path d={layout().slabPath} fill={PALETTE.slabEdge} transform="translate(0, 2.5)" />

      {/* Unified flat bone-white ceramic slab body */}
      <path
        d={layout().slabPath}
        fill={PALETTE.slab}
        stroke={PALETTE.ink}
        stroke-width={1.5}
        stroke-linejoin="round"
      />

      {/* Full-bleed tile surfaces: quiet recessed spacer & full-bleed tinted machine containers (ZERO inner floating box!) */}
      <For each={layout().cells} keyed={(c) => `sp-${c.x},${c.y}`}>
        {(cell) => {
          const orig = () => layout().originFn(cell().x, cell().y);
          const kind = () => cell().cellDef.kind;
          const fill = () => {
            if (kind() === "spacer") return PALETTE.slabSpacer;
            if (kind() === "reactive_producer") {
              return getReactiveProducerConfig(cell().cellDef).trigger === "shield_wasted"
                ? "#E8EFFC"
                : "#FCEAE7";
            }
            return machineTintFill(kind());
          };
          const accent = () => {
            if (kind() === "reactive_producer") {
              return getReactiveProducerConfig(cell().cellDef).trigger === "shield_wasted"
                ? PALETTE.shield
                : PALETTE.dmg;
            }
            return tileAccentColor(kind());
          };
          return (
            <Show when={kind() === "spacer" || hasTintedSurface(kind())}>
              <rect
                x={orig().x + 2}
                y={orig().y + 2}
                width={MINI_CELL - 4}
                height={MINI_CELL - 4}
                rx={3.5}
                fill={fill()}
                stroke={hasTintedSurface(kind()) ? accent() : "none"}
                stroke-width={hasTintedSurface(kind()) ? 0.95 : 0}
                stroke-opacity={0.48}
              />
            </Show>
          );
        }}
      </For>

      {/* Internal tracks & continuous joined bridges */}
      <For each={layout().cells} keyed={(c) => `tr-${c.x},${c.y}`}>
        {(cell) => {
          const k = () => cellKey(cell().x, cell().y);
          const orig = () => layout().originFn(cell().x, cell().y);
          const cx = () => orig().x + MINI_CELL / 2;
          const cy = () => orig().y + MINI_CELL / 2;
          const kind = () => cell().cellDef.kind;
          const tracks = () =>
            buildCellTracks(
              cx(),
              cy(),
              cell().ports,
              layout().openOutByCell.get(k()),
              layout().openInByCell.get(k()),
              MINI_CELL,
              {
                kind: kind(),
                cellDef: cell().cellDef,
                rotation: rotation(),
                flipped: flipped(),
                altIndex: 0,
              },
            );
          const crossoverMeta = () => {
            if (kind() !== "crossover") return null;
            const cfg = getCrossoverConfig(cell().cellDef);
            return {
              overAngle: dirAngleDeg(transformDir(cfg.laneA.out, rotation(), flipped())),
              underAngle: dirAngleDeg(transformDir(cfg.laneB.out, rotation(), flipped())),
            };
          };
          const showQuietTick = () => !isMachineTile(kind()) && kind() !== "momentum" && kind() !== "skimmer";
          const momentumAngles = () => {
            if (kind() !== "momentum") return null;
            const inDir = DIRECTIONS.find((d) => cell().ports[d] === "input") ?? "S";
            const outDir = DIRECTIONS.find((d) => cell().ports[d] === "output") ?? "N";
            const straight = opposite(inDir) === outDir;
            return { inDir, outDir, straight };
          };
          const skimmerMeta = () => {
            if (kind() !== "skimmer") return null;
            const cfg = getSkimmerConfig(cell().cellDef);
            const mainDir = transformDir(cfg.primaryDir, rotation(), flipped());
            const skimDir = transformDir(cfg.skimDir, rotation(), flipped());
            return { mainDir, skimDir, amount: cfg.skimAmount };
          };
          return (
            <g>
              {/* Crossover Lane B recessed underpass tunnel bed */}
              <Show when={crossoverMeta()}>
                {(xm) => (
                  <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${xm().underAngle})`}>
                    <rect x={-19} y={-4.6} width={38} height={9.2} rx={1.6} fill="#E4DDD0" />
                    <line x1={-7.5} y1={-5.2} x2={-7.5} y2={5.2} stroke={PALETTE.ink2} stroke-width={1.1} stroke-linecap="round" opacity={0.62} />
                    <line x1={7.5} y1={-5.2} x2={7.5} y2={5.2} stroke={PALETTE.ink2} stroke-width={1.1} stroke-linecap="round" opacity={0.62} />
                  </g>
                )}
              </Show>

              <For each={tracks().segments} keyed={(seg) => seg.key}>
                {(seg) => (
                  <>
                    <Show when={seg().bridgeOver && crossoverMeta()}>
                      <g
                        transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${crossoverMeta()!.overAngle})`}
                      >
                        {/* Elevated overpass cast drop-shadow onto Lane B tunnel */}
                        <rect x={-9.5} y={-4.5} width={19} height={10.5} rx={1.2} fill="rgba(29, 28, 26, 0.2)" />
                        {/* Elevated ceramic bridge deck */}
                        <line
                          x1={-10}
                          y1={0}
                          x2={10}
                          y2={0}
                          stroke={PALETTE.slab}
                          stroke-width={8.6}
                          stroke-linecap="butt"
                        />
                        {/* Guardrail parapet curbs */}
                        <line
                          x1={-9.5}
                          y1={-4.5}
                          x2={9.5}
                          y2={-4.5}
                          stroke={PALETTE.ink}
                          stroke-width={1.15}
                          stroke-linecap="round"
                          opacity={0.78}
                        />
                        <line
                          x1={-9.5}
                          y1={4.5}
                          x2={9.5}
                          y2={4.5}
                          stroke={PALETTE.ink}
                          stroke-width={1.15}
                          stroke-linecap="round"
                          opacity={0.78}
                        />
                      </g>
                    </Show>
                    <path
                      d={seg().d}
                      fill="none"
                      stroke={
                        seg().skimSpur
                          ? PALETTE.skimmer
                          : seg().inactive
                            ? PALETTE.ink3
                            : PALETTE.ink
                      }
                      stroke-width={
                        seg().skimSpur
                          ? 2.4
                          : seg().inactive
                            ? 2.4
                            : 3.4
                      }
                      stroke-dasharray={seg().inactive ? "3 2.5" : undefined}
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      opacity={seg().inactive ? 0.6 : 1}
                    />
                  </>
                )}
              </For>
              {/* Momentum Rail: precision Braun ceramic fine-line copper induction coils & flanking chevrons */}
              <Show when={momentumAngles()}>
                {(ma) => (
                  <Show
                    when={ma().straight}
                    fallback={(() => {
                      const geom = () =>
                        buildMomentumElbowGeometry(cx(), cy(), ma().inDir, ma().outDir, MINI_CELL / 100);
                      return (
                        <g>
                          <path
                            d={geom().outerRail}
                            fill="none"
                            stroke={PALETTE.momentum}
                            stroke-width={1.15}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            opacity={0.85}
                          />
                          <path
                            d={geom().innerRail}
                            fill="none"
                            stroke={PALETTE.momentum}
                            stroke-width={1.15}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            opacity={0.85}
                          />
                          <For each={geom().chevrons} keyed={(ch) => ch.idx}>
                            {(ch) => (
                              <g transform={`translate(${ch().x.toFixed(1)}, ${ch().y.toFixed(1)}) rotate(${ch().angle.toFixed(1)})`}>
                                <polyline
                                  points="-1.8,-5.5 1.8,-3.1"
                                  fill="none"
                                  stroke={PALETTE.momentum}
                                  stroke-width={1.35}
                                  stroke-linecap="round"
                                />
                                <polyline
                                  points="-1.8,5.5 1.8,3.1"
                                  fill="none"
                                  stroke={PALETTE.momentum}
                                  stroke-width={1.35}
                                  stroke-linecap="round"
                                />
                              </g>
                            )}
                          </For>
                        </g>
                      );
                    })()}
                  >
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${dirAngleDeg(ma().outDir)})`}>
                      {/* Twin fine-line copper induction hairlines flanking the standard ink track */}
                      <line x1={-18} y1={-6.2} x2={18} y2={-6.2} stroke={PALETTE.momentum} stroke-width={1.15} stroke-linecap="round" opacity={0.85} />
                      <line x1={-18} y1={6.2} x2={18} y2={6.2} stroke={PALETTE.momentum} stroke-width={1.15} stroke-linecap="round" opacity={0.85} />
                      {/* Precision copper coil ticks */}
                      <line x1={-13} y1={-8.4} x2={-13} y2={-6.2} stroke={PALETTE.momentum} stroke-width={1.05} stroke-linecap="round" opacity={0.72} />
                      <line x1={-13} y1={6.2} x2={-13} y2={8.4} stroke={PALETTE.momentum} stroke-width={1.05} stroke-linecap="round" opacity={0.72} />
                      <line x1={0} y1={-8.4} x2={0} y2={-6.2} stroke={PALETTE.momentum} stroke-width={1.05} stroke-linecap="round" opacity={0.72} />
                      <line x1={0} y1={6.2} x2={0} y2={8.4} stroke={PALETTE.momentum} stroke-width={1.05} stroke-linecap="round" opacity={0.72} />
                      <line x1={13} y1={-8.4} x2={13} y2={-6.2} stroke={PALETTE.momentum} stroke-width={1.05} stroke-linecap="round" opacity={0.72} />
                      <line x1={13} y1={6.2} x2={13} y2={8.4} stroke={PALETTE.momentum} stroke-width={1.05} stroke-linecap="round" opacity={0.72} />
                      {/* 3 sleek paired copper accelerator chevrons flanking the ink track */}
                      <polyline points="-11,-5.4 -7.4,-3" fill="none" stroke={PALETTE.momentum} stroke-width={1.35} stroke-linecap="round" />
                      <polyline points="-11,5.4 -7.4,3" fill="none" stroke={PALETTE.momentum} stroke-width={1.35} stroke-linecap="round" />
                      <polyline points="-1.8,-5.6 2,-3" fill="none" stroke={PALETTE.momentum} stroke-width={1.45} stroke-linecap="round" />
                      <polyline points="-1.8,5.6 2,3" fill="none" stroke={PALETTE.momentum} stroke-width={1.45} stroke-linecap="round" />
                      <polyline points="7.4,-5.4 11,-3" fill="none" stroke={PALETTE.momentum} stroke-width={1.35} stroke-linecap="round" />
                      <polyline points="7.4,5.4 11,3" fill="none" stroke={PALETTE.momentum} stroke-width={1.35} stroke-linecap="round" />
                    </g>
                  </Show>
                )}
              </Show>
              {/* Skimmer: external brass peeler chisel & collar on the side spur shoulder + open-corner '-1' brass badge */}
              <Show when={skimmerMeta()}>
                {(sm) => {
                  const dSkim = () => DIR_DELTA[sm().skimDir];
                  const dMain = () => DIR_DELTA[sm().mainDir];
                  const badgeX = () => cx() - dSkim().dx * 12.2 + dMain().dx * 12.2;
                  const badgeY = () => cy() - dSkim().dy * 12.2 + dMain().dy * 12.2;
                  return (
                    <g>
                      {/* External brass peeler collar & chisel mounted cleanly on side spur shoulder */}
                      <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${dirAngleDeg(sm().skimDir)})`}>
                        <rect
                          x={9.5}
                          y={-4}
                          width={7.5}
                          height={8}
                          rx={1.5}
                          fill="#FBF1E0"
                          stroke={PALETTE.skimmer}
                          stroke-width={1.2}
                        />
                        <polygon
                          points="8.5,-5.8 14.2,-1.5 14.2,1.5 8.5,5.8 7.5,3.2 11.4,0 7.5,-3.2"
                          fill={PALETTE.skimmer}
                          stroke={PALETTE.slab}
                          stroke-width={0.5}
                          stroke-linejoin="round"
                        />
                      </g>
                      {/* Crisp '-1' brass corner badge in open corner opposite skimDir */}
                      <rect
                        x={badgeX() - 6.2}
                        y={badgeY() - 4.6}
                        width={12.4}
                        height={9.2}
                        rx={2}
                        fill={PALETTE.skimmer}
                      />
                      <text
                        x={badgeX()}
                        y={badgeY() + 0.3}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-mono)"
                        font-size="6.4"
                        font-weight={800}
                      >
                        {`-${sm().amount}`}
                      </text>
                    </g>
                  );
                }}
              </Show>
              {/* Quiet directional tick on conduits/crossovers so disconnected pipe direction is instant */}
              <Show when={showQuietTick()}>
                <For each={tracks().outputChevrons} keyed={(ch) => ch.dir}>
                  {(ch) => (
                    <polygon
                      points="-2.2,-2.8 3.2,0 -2.2,2.8"
                      fill={PALETTE.ink}
                      stroke={PALETTE.slab}
                      stroke-width={0.6}
                      transform={`translate(${ch().x.toFixed(1)}, ${ch().y.toFixed(1)}) rotate(${ch().angle})`}
                    />
                  )}
                </For>
              </Show>
            </g>
          );
        }}
      </For>

      <For each={layout().joinedLinks} keyed={(lnk) => lnk.key}>
        {(lnk) => (
          <line
            x1={lnk().x1}
            y1={lnk().y1}
            x2={lnk().x2}
            y2={lnk().y2}
            stroke={PALETTE.ink}
            stroke-width={3.4}
            stroke-linecap="round"
          />
        )}
      </For>

      {/* Tactile Socket-and-Nozzle Port Connectors: recessed ∪ receiver cup for inputs, protruding nozzle for outputs */}
      <For each={layout().portConnectors} keyed={(p) => p.key}>
        {(p) => {
          const angle = () => dirAngleDeg(p().dir);
          return (
            <g transform={`translate(${p().cx.toFixed(1)}, ${p().cy.toFixed(1)}) rotate(${angle()})`}>
              <Switch>
                <Match when={p().mode === "input"}>
                  {/* Recessed semicircular receiver cup (∪) cut into the slab edge */}
                  <path
                    d="M 22.8,-4.3 L 21.8,-4.3 A 4.3,4.3 0 0,0 21.8,4.3 L 22.8,4.3 Z"
                    fill={PALETTE.mat}
                  />
                  <path
                    d="M 22,-4.3 A 4.3,4.3 0 0,0 22,4.3"
                    fill="none"
                    stroke={PALETTE.ink2}
                    stroke-width={1.6}
                    stroke-linecap="round"
                  />
                </Match>
                <Match when={p().mode === "output"}>
                  {/* Protruding tapered nozzle / spout */}
                  <polygon
                    points="18.2,-3.4 22,-2.9 25,-1.6 25,1.6 22,2.9 18.2,3.4"
                    fill={PALETTE.ink}
                    stroke={PALETTE.slab}
                    stroke-width={0.7}
                    stroke-linejoin="round"
                  />
                  <line
                    x1={20.2}
                    y1={0}
                    x2={23.6}
                    y2={0}
                    stroke={PALETTE.slab}
                    stroke-width={0.9}
                    stroke-linecap="round"
                  />
                </Match>
              </Switch>
            </g>
          );
        }}
      </For>

      {/* Resonator copper inductive coils bridging wings across internal gutters into central core */}
      <For each={layout().resonatorCoils} keyed={(coil) => coil.key}>
        {(coil) => (
          <g transform={`translate(${coil().fromX.toFixed(1)}, ${coil().fromY.toFixed(1)}) rotate(${coil().angleDeg.toFixed(1)})`}>
            {/* Wing inductive pickup collar */}
            <rect
              x={-5}
              y={-7.5}
              width={10}
              height={15}
              rx={2.5}
              fill="#FAF0E2"
              stroke={PALETTE.resonator}
              stroke-width={1.5}
            />
            {/* Twin parallel copper bus bars spanning into central resonator orb bay */}
            <line x1={5} y1={-3.5} x2={coil().dist - 12} y2={-3.5} stroke={PALETTE.resonator} stroke-width={2} stroke-linecap="round" />
            <line x1={5} y1={3.5} x2={coil().dist - 12} y2={3.5} stroke={PALETTE.resonator} stroke-width={2} stroke-linecap="round" />
            {/* Coil windings across gutter */}
            <line x1={coil().dist * 0.44} y1={-6} x2={coil().dist * 0.44} y2={6} stroke={PALETTE.momentum} stroke-width={1.6} stroke-linecap="round" />
            <line x1={coil().dist * 0.54} y1={-6} x2={coil().dist * 0.54} y2={6} stroke={PALETTE.momentum} stroke-width={1.6} stroke-linecap="round" />
          </g>
        )}
      </For>

      {/* Generous Single-Ring Central Orb Bays inside Full-Bleed Tile Containers (ZERO nested boxes!) */}
      <For each={layout().cells} keyed={(c) => `gl-${c.x},${c.y}`}>
        {(cell) => {
          const orig = () => layout().originFn(cell().x, cell().y);
          const cx = () => orig().x + MINI_CELL / 2;
          const cy = () => orig().y + MINI_CELL / 2;
          const kind = () => cell().cellDef.kind;
          const sinkAngle = () => (isEnemy() ? 180 : 0);
          const cadenceTicks = () => {
            const count =
              kind() === "producer" || kind() === "rotary_producer"
                ? (cell().cellDef.producer?.cadence ?? 2)
                : kind() === "accumulator"
                  ? (cell().cellDef.accumulator?.releaseEvery ?? 3)
                  : 0;
            return Array.from({ length: count }, (_, i) => i);
          };

          return (
            <Switch>
              {/* PRODUCER: dark recessed circular orb bay + value + corner cadence pips */}
              <Match when={kind() === "producer"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle cx={0} cy={-0.5} r={11.2} fill="#2B2926" stroke={PALETTE.ink} stroke-width={1.3} />
                  <text
                    x={0}
                    y={-0.1}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-sans)"
                    font-size="13"
                    font-weight={800}
                  >
                    {cell().cellDef.producer?.value ?? 2}
                  </text>
                  <For each={cadenceTicks()} keyed={false}>
                    {(idx) => {
                      const total = () => cadenceTicks().length;
                      const w = 4.6;
                      const gap = 2;
                      const startX = () => -(total() * w + (total() - 1) * gap) / 2;
                      return (
                        <rect
                          x={startX() + idx() * (w + gap)}
                          y={14}
                          width={w}
                          height={3}
                          rx={0.7}
                          fill={PALETTE.ink2}
                        />
                      );
                    }}
                  </For>
                </g>
              </Match>

              {/* MULTIPLIER: spacious emerald 2× orb bay */}
              <Match when={kind() === "multiplier"}>
                {(() => {
                  const multCfg = () => getMultiplierConfig(cell().cellDef);
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                      <circle
                        cx={0}
                        cy={0}
                        r={12}
                        fill={PALETTE.slab}
                        stroke={PALETTE.mult}
                        stroke-width={1.5}
                      />
                      <text
                        x={0}
                        y={0.6}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.mult}
                        font-family="var(--font-sans)"
                        font-size="13.5"
                        font-weight={800}
                      >
                        {`${multCfg().factor}×`}
                      </text>
                    </g>
                  );
                })()}
              </Match>

              {/* ADDER (+2): spacious teal booster coil orb bay + side ribs */}
              <Match when={kind() === "adder"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <line x1={-17.5} y1={-6.5} x2={-14} y2={-6.5} stroke={PALETTE.adder} stroke-width={1.6} stroke-linecap="round" />
                  <line x1={-17.5} y1={6.5} x2={-14} y2={6.5} stroke={PALETTE.adder} stroke-width={1.6} stroke-linecap="round" />
                  <line x1={14} y1={-6.5} x2={17.5} y2={-6.5} stroke={PALETTE.adder} stroke-width={1.6} stroke-linecap="round" />
                  <line x1={14} y1={6.5} x2={17.5} y2={6.5} stroke={PALETTE.adder} stroke-width={1.6} stroke-linecap="round" />
                  <circle
                    cx={0}
                    cy={0}
                    r={11.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.adder}
                    stroke-width={1.5}
                  />
                  <text
                    x={0}
                    y={0.6}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.adder}
                    font-family="var(--font-sans)"
                    font-size="13"
                    font-weight={800}
                  >
                    {`+${getAdderConfig(cell().cellDef).delta}`}
                  </text>
                </g>
              </Match>

              {/* ACCUMULATOR: full-bleed amber reservoir fill + Σ orb bay + cadence ticks */}
              <Match when={kind() === "accumulator"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <rect
                    x={-18.5}
                    y={4}
                    width={37}
                    height={14.5}
                    rx={2.5}
                    fill={PALETTE.acc}
                    fill-opacity={0.22}
                  />
                  <circle
                    cx={0}
                    cy={-0.5}
                    r={11.2}
                    fill={PALETTE.slab}
                    stroke={PALETTE.acc}
                    stroke-width={1.5}
                  />
                  <text
                    x={0}
                    y={-0.1}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.acc}
                    font-family="var(--font-sans)"
                    font-size="13"
                    font-weight={800}
                  >
                    Σ
                  </text>
                  <For each={cadenceTicks()} keyed={false}>
                    {(idx) => {
                      const total = () => cadenceTicks().length;
                      const w = 4.4;
                      const gap = 2;
                      const startX = () => -(total() * w + (total() - 1) * gap) / 2;
                      return (
                        <rect
                          x={startX() + idx() * (w + gap)}
                          y={14}
                          width={w}
                          height={2.8}
                          rx={0.6}
                          fill={PALETTE.acc}
                        />
                      );
                    }}
                  </For>
                </g>
              </Match>

              {/* DAMAGE SINK: full-bleed vermilion cannon + front barrel muzzle + single breech bay */}
              <Match when={kind() === "damage_sink"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                  <rect x={-5} y={-22} width={10} height={7} rx={1.6} fill={PALETTE.dmg} />
                  <circle
                    cx={0}
                    cy={1}
                    r={11.2}
                    fill={PALETTE.slab}
                    stroke={PALETTE.dmg}
                    stroke-width={1.5}
                  />
                  <polyline
                    points="-5.2,3.5 0,-2.5 5.2,3.5"
                    fill="none"
                    stroke={PALETTE.dmg}
                    stroke-width={2.2}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </g>
              </Match>

              {/* SHIELD SINK: full-bleed cobalt Aegis + front projector bar + single bay */}
              <Match when={kind() === "shield_sink"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                  <rect x={-12} y={-21} width={24} height={4.2} rx={1.5} fill={PALETTE.shield} />
                  <circle
                    cx={0}
                    cy={0.8}
                    r={11.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.shield}
                    stroke-width={1.5}
                  />
                  <polygon
                    points="0,-6.2 5.6,-3.2 4.8,3.2 0,6.5 -4.8,3.2 -5.6,-3.2"
                    fill="#E8EFFC"
                    stroke={PALETTE.shield}
                    stroke-width={1.6}
                    stroke-linejoin="round"
                  />
                </g>
              </Match>

              {/* SLOW SINK: full-bleed violet cryo + front emitter prongs + single bay */}
              <Match when={kind() === "slow_sink"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                  <rect x={-8.5} y={-21.5} width={3.6} height={5} rx={1.1} fill={PALETTE.slow} />
                  <rect x={4.9} y={-21.5} width={3.6} height={5} rx={1.1} fill={PALETTE.slow} />
                  <circle
                    cx={0}
                    cy={0.8}
                    r={11.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.slow}
                    stroke-width={1.5}
                  />
                  <line x1={0} y1={-6} x2={0} y2={7.2} stroke={PALETTE.slow} stroke-width={1.8} stroke-linecap="round" />
                  <line x1={-5.8} y1={-2.8} x2={5.8} y2={4} stroke={PALETTE.slow} stroke-width={1.6} stroke-linecap="round" />
                  <line x1={5.8} y1={-2.8} x2={-5.8} y2={4} stroke={PALETTE.slow} stroke-width={1.6} stroke-linecap="round" />
                </g>
              </Match>

              {/* SIPHON SINK: electric-magenta parabolic tractor dish (twin horns when a port crosses the front rim, e.g. Hijack Cannon) + magnetic pickup bay */}
              <Match when={kind() === "siphon_sink"}>
                {(() => {
                  const frontDir = (): Direction => (isEnemy() ? "S" : "N");
                  const hasFrontPort = () => cell().ports[frontDir()] !== "closed";
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                      <Show
                        when={hasFrontPort()}
                        fallback={
                          <path
                            d="M -11,-21.5 L -8,-21.5 Q 0,-16.5 8,-21.5 L 11,-21.5 L 9.5,-17.5 Q 0,-13 -9.5,-17.5 Z"
                            fill={PALETTE.siphon}
                          />
                        }
                      >
                        <>
                          <path
                            d="M -12,-21.5 L -9,-21.5 Q -6.8,-18 -4.8,-17 L -4.8,-14.2 Q -8.8,-15.5 -10.8,-18.2 Z"
                            fill={PALETTE.siphon}
                          />
                          <path
                            d="M 12,-21.5 L 9,-21.5 Q 6.8,-18 4.8,-17 L 4.8,-14.2 Q 8.8,-15.5 10.8,-18.2 Z"
                            fill={PALETTE.siphon}
                          />
                        </>
                      </Show>
                      <circle
                        cx={0}
                        cy={1}
                        r={11.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.siphon}
                        stroke-width={1.6}
                      />
                      <polyline
                        points="-4.8,-3.5 0,1.2 4.8,-3.5"
                        fill="none"
                        stroke={PALETTE.siphon}
                        stroke-width={2}
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                      <circle cx={0} cy={5.4} r={1.6} fill={PALETTE.siphon} />
                    </g>
                  );
                })()}
              </Match>

              {/* REFLECTOR: polished metallic silver-cyan front mirror plate + prism bay */}
              <Match when={kind() === "reflector"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                  <polygon points="-14,-21.5 14,-21.5 11.5,-16 -11.5,-16" fill="#334155" />
                  <polygon
                    points="-12.5,-20.8 12.5,-20.8 10.6,-17.4 -10.6,-17.4"
                    fill="#A5F3FC"
                    stroke={PALETTE.reflector}
                    stroke-width={0.9}
                  />
                  <line x1={-8} y1={-20.3} x2={-3} y2={-17.8} stroke="#FFFFFF" stroke-width={1.5} stroke-linecap="round" />
                  <circle
                    cx={0}
                    cy={1.2}
                    r={11.2}
                    fill="#F8FAFC"
                    stroke={PALETTE.reflector}
                    stroke-width={1.6}
                  />
                  <line x1={-5.8} y1={-4.5} x2={5.8} y2={-4.5} stroke={PALETTE.reflector} stroke-width={1.8} stroke-linecap="round" />
                  <polyline
                    points="-4.2,5.5 0,-1.5 4.2,5.5"
                    fill="none"
                    stroke="#475569"
                    stroke-width={1.6}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </g>
              </Match>

              {/* ALTERNATOR: single bay + bold mechanical diverter pointer */}
              <Match when={kind() === "alternator"}>
                {(() => {
                  const armAngle = () =>
                    alternatorArmAngle(getAlternatorOutputs(cell().cellDef), rotation(), 0, flipped());
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                      <circle
                        cx={0}
                        cy={0}
                        r={11.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.alt}
                        stroke-width={1.5}
                      />
                      <g transform={`rotate(${armAngle()})`}>
                        <polygon points="-2.5,-2.8 11.5,-1.6 16.5,0 11.5,1.6 -2.5,2.8" fill={PALETTE.ink} />
                        <line x1={-0.5} y1={0} x2={10.5} y2={0} stroke={PALETTE.slab} stroke-width={1} stroke-linecap="round" />
                      </g>
                      <rect
                        x={-2.6}
                        y={-2.6}
                        width={5.2}
                        height={5.2}
                        rx={1.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.alt}
                        stroke-width={1.3}
                      />
                    </g>
                  );
                })()}
              </Match>

              {/* SPLITTER: single prism bay + crisp Y-bifurcation wedge */}
              <Match when={kind() === "splitter"}>
                {(() => {
                  const inDir = () => DIRECTIONS.find((d) => cell().ports[d] === "input") ?? "S";
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${dirAngleDeg(inDir())})`}>
                      <circle
                        cx={0}
                        cy={0}
                        r={11.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.split}
                        stroke-width={1.5}
                      />
                      <polygon
                        points="9,0 -6.2,-7.6 -2.4,0 -6.2,7.6"
                        fill={PALETTE.split}
                        stroke={PALETTE.slab}
                        stroke-width={0.8}
                        stroke-linejoin="round"
                      />
                    </g>
                  );
                })()}
              </Match>

              {/* ROTARY PRODUCER: dark recessed orb bay + hinged switchgate arm + cadence ticks */}
              <Match when={kind() === "rotary_producer"}>
                {(() => {
                  const armAngle = () =>
                    alternatorArmAngle(getAlternatorOutputs(cell().cellDef), rotation(), 0, flipped());
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                      <circle cx={0} cy={-0.5} r={10.8} fill="#2B2926" stroke={PALETTE.ink} stroke-width={1.3} />
                      <text
                        x={0}
                        y={-0.1}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-sans)"
                        font-size="12.5"
                        font-weight={800}
                      >
                        {cell().cellDef.producer?.value ?? 2}
                      </text>
                      <g transform={`rotate(${armAngle()})`}>
                        <polygon
                          points="10.5,-3.4 18.2,0 10.5,3.4 12.2,0"
                          fill={PALETTE.ink}
                          stroke={PALETTE.slab}
                          stroke-width={0.6}
                        />
                      </g>
                      <For each={cadenceTicks()} keyed={false}>
                        {(idx) => {
                          const total = () => cadenceTicks().length;
                          const w = 4.6;
                          const gap = 2;
                          const startX = () => -(total() * w + (total() - 1) * gap) / 2;
                          return (
                            <rect
                              x={startX() + idx() * (w + gap)}
                              y={14}
                              width={w}
                              height={2.8}
                              rx={0.6}
                              fill={PALETTE.ink2}
                            />
                          );
                        }}
                      </For>
                    </g>
                  );
                })()}
              </Match>

              {/* MANA SINK (Dynamo): full-bleed electric teal + front terminal posts + lightning bay */}
              <Match when={kind() === "mana_sink"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                  <rect x={-9} y={-21.5} width={4.6} height={4.6} rx={1.1} fill={PALETTE.mana} />
                  <rect x={4.4} y={-21.5} width={4.6} height={4.6} rx={1.1} fill={PALETTE.mana} />
                  <circle
                    cx={0}
                    cy={0.8}
                    r={11.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.mana}
                    stroke-width={1.5}
                  />
                  <polygon
                    points="1.4,-7.2 -5.2,1 -0.4,1 -2,7.6 5.2,-1 0.4,-1"
                    fill={PALETTE.mana}
                  />
                </g>
              </Match>

              {/* SYNC GATE: single bay + mechanical clamp jaws */}
              <Match when={kind() === "sync_gate"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={11.2}
                    fill={PALETTE.slab}
                    stroke={PALETTE.sync}
                    stroke-width={1.5}
                  />
                  <line x1={-5.2} y1={-5.2} x2={-5.2} y2={5.2} stroke={PALETTE.sync} stroke-width={2} stroke-linecap="round" />
                  <line x1={5.2} y1={-5.2} x2={5.2} y2={5.2} stroke={PALETTE.sync} stroke-width={2} stroke-linecap="round" />
                  <line x1={-5.2} y1={0} x2={5.2} y2={0} stroke={PALETTE.momentum} stroke-width={1.8} stroke-linecap="round" />
                </g>
              </Match>

              {/* RESONATOR: single dark bronze inductive bay (ZERO nested dashed circle!) */}
              <Match when={kind() === "resonator"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle cx={0} cy={0} r={11.5} fill="#3A281A" stroke={PALETTE.resonator} stroke-width={1.6} />
                  <line x1={-4.6} y1={0} x2={4.6} y2={0} stroke="#FDE68A" stroke-width={2.1} stroke-linecap="round" />
                  <line x1={0} y1={-4.6} x2={0} y2={4.6} stroke="#FDE68A" stroke-width={2.1} stroke-linecap="round" />
                </g>
              </Match>

              {/* REACTIVE PRODUCER: Retaliation Core (vermilion) or Overflow Core (cobalt) */}
              <Match when={kind() === "reactive_producer"}>
                {(() => {
                  const isOverflow = () => getReactiveProducerConfig(cell().cellDef).trigger === "shield_wasted";
                  const accent = () => (isOverflow() ? PALETTE.shield : PALETTE.dmg);
                  const mouldFill = () => (isOverflow() ? "#1E2942" : "#2B2926");
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                      <circle cx={0} cy={0} r={11.5} fill={mouldFill()} stroke={accent()} stroke-width={1.6} />
                      <Show
                        when={isOverflow()}
                        fallback={
                          <g>
                            <polyline
                              points="-5.5,-3 0,2.5 5.5,-3"
                              fill="none"
                              stroke="#FCA5A5"
                              stroke-width={2}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                            />
                            <polygon points="0,-7 2.8,-2.8 -2.8,-2.8" fill={PALETTE.slab} />
                            <line x1={-4.5} y1={5.4} x2={4.5} y2={5.4} stroke={PALETTE.dmg} stroke-width={1.8} stroke-linecap="round" />
                          </g>
                        }
                      >
                        <g>
                          <polygon
                            points="0,-6.2 5.4,-3.2 4.6,3 0,6.2 -4.6,3 -5.4,-3.2"
                            fill="none"
                            stroke="#BFDBFE"
                            stroke-width={1.6}
                            stroke-linejoin="round"
                          />
                          <path
                            d="M -2.5,0.6 A 2.8,2.8 0 1,1 2.5,0.6"
                            fill="none"
                            stroke={PALETTE.slab}
                            stroke-width={1.4}
                            stroke-linecap="round"
                          />
                        </g>
                      </Show>
                    </g>
                  );
                })()}
              </Match>

              {/* PORTAL IN: single magenta aperture bay + converging spiral arcs */}
              <Match when={kind() === "portal_in"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle cx={0} cy={0} r={11.5} fill={PALETTE.slab} stroke={PALETTE.portal} stroke-width={1.6} />
                  <path d="M -7.5,-2.2 A 7.8,7.8 0 0,1 5.5,-5.8" fill="none" stroke={PALETTE.portal} stroke-width={1.7} stroke-linecap="round" />
                  <path d="M 7.5,2.2 A 7.8,7.8 0 0,1 -5.5,5.8" fill="none" stroke={PALETTE.portal} stroke-width={1.7} stroke-linecap="round" />
                  <circle cx={0} cy={0} r={2.8} fill={PALETTE.portal} />
                </g>
              </Match>

              {/* PORTAL OUT: single magenta aperture bay + outward expansion ticks */}
              <Match when={kind() === "portal_out"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle cx={0} cy={0} r={11.5} fill={PALETTE.slab} stroke={PALETTE.portal} stroke-width={1.6} />
                  <circle cx={0} cy={0} r={5.4} fill="none" stroke={PALETTE.portal} stroke-width={1.6} stroke-dasharray="3.5 2.2" />
                  <polygon points="0,-16.5 2.4,-13 -2.4,-13" fill={PALETTE.portal} />
                  <polygon points="16.5,0 13,2.4 13,-2.4" fill={PALETTE.portal} />
                  <polygon points="-16.5,0 -13,2.4 -13,-2.4" fill={PALETTE.portal} />
                </g>
              </Match>

              {/* WRAPPER IN: cerulean Echo Frame merge-entry cap (+ nested inside return ring) */}
              <Match when={kind() === "wrapper_in"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle cx={0} cy={0} r={11.5} fill={PALETTE.slab} stroke={PALETTE.wrapper} stroke-width={1.6} />
                  {/* Bold merge cross (+) at center so merging on return is unmistakable */}
                  <line x1={-4.6} y1={0} x2={4.6} y2={0} stroke={PALETTE.wrapper} stroke-width={2.2} stroke-linecap="round" />
                  <line x1={0} y1={-4.6} x2={0} y2={4.6} stroke={PALETTE.wrapper} stroke-width={2.2} stroke-linecap="round" />
                  {/* Outer return-catch arc around the bay */}
                  <path
                    d="M -9.2,-10.5 A 14,14 0 0,1 10.5,-9.2"
                    fill="none"
                    stroke={PALETTE.wrapper}
                    stroke-width={1.6}
                    stroke-linecap="round"
                  />
                  <polygon points="-11.5,-8.5 -10.5,-13.4 -6.6,-10.2" fill={PALETTE.wrapper} />
                </g>
              </Match>

              <Match when={kind() === "wrapper_out"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle cx={0} cy={0} r={11.5} fill={PALETTE.slab} stroke={PALETTE.wrapper} stroke-width={1.6} />
                  <path
                    d="M 4.8,-3.2 A 6,6 0 1,1 -5.2,-2.2"
                    fill="none"
                    stroke={PALETTE.wrapper}
                    stroke-width={2}
                    stroke-linecap="round"
                  />
                  <polygon points="-5.4,-4.8 -7.5,0.5 -2.2,-1.6" fill={PALETTE.wrapper} />
                </g>
              </Match>

              {/* HARMONIC RESONATOR: rose-magenta twin wave (≈) bay */}
              <Match when={kind() === "harmonic"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle cx={0} cy={0} r={11.5} fill={PALETTE.slab} stroke={PALETTE.harmonic} stroke-width={1.6} />
                  <path
                    d="M -6.5,-2.4 Q -3.2,-6.2 0,-2.4 T 6.5,-2.4"
                    fill="none"
                    stroke={PALETTE.harmonic}
                    stroke-width={2}
                    stroke-linecap="round"
                  />
                  <path
                    d="M -6.5,2.8 Q -3.2,-1 0,2.8 T 6.5,2.8"
                    fill="none"
                    stroke={PALETTE.harmonic}
                    stroke-width={2}
                    stroke-linecap="round"
                  />
                </g>
              </Match>

              {/* SHUTTLE DOUBLER: recessed track dock (active 2× cartridge rendered on shuttleBridges!) */}
              <Match when={kind() === "shuttle_doubler"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={11.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.mult}
                    stroke-width={1.2}
                    stroke-dasharray="3.2 2.4"
                    opacity={0.72}
                  />
                </g>
              </Match>

              {/* COMBINER: single teal fusion bay (+) */}
              <Match when={kind() === "combiner"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={11.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.combiner}
                    stroke-width={1.5}
                  />
                  <line x1={-5.8} y1={0} x2={5.8} y2={0} stroke={PALETTE.combiner} stroke-width={2.6} stroke-linecap="round" />
                  <line x1={0} y1={-5.8} x2={0} y2={5.8} stroke={PALETTE.combiner} stroke-width={2.6} stroke-linecap="round" />
                </g>
              </Match>

              {/* SPACER: quiet machined cross-dimple */}
              <Match when={kind() === "spacer"}>
                <g>
                  <line
                    x1={cx() - 5}
                    y1={cy()}
                    x2={cx() + 5}
                    y2={cy()}
                    stroke={PALETTE.ink3}
                    stroke-width={1.6}
                    stroke-linecap="round"
                  />
                  <line
                    x1={cx()}
                    y1={cy() - 5}
                    x2={cx()}
                    y2={cy() + 5}
                    stroke={PALETTE.ink3}
                    stroke-width={1.6}
                    stroke-linecap="round"
                  />
                </g>
              </Match>
            </Switch>
          );
        }}
      </For>

      {/* Physical machined steel latch bar (straight for adjacent Sync Gate; U-arch around open notch for Tuning Fork) */}
      <For each={layout().syncBridges} keyed={(sb) => sb.key}>
        {(sb) => {
          const archEdgeX = MINI_CELL / 2 + MINI_GUTTER + 3;
          const archY = () => sb().archSign * (MINI_CELL / 2 + MINI_GUTTER + 2.5);
          const cr = 4.5;
          const archPath = () => {
            const s = sb().archSign;
            const ay = archY();
            return `M ${-archEdgeX},0 L ${-archEdgeX},${ay - s * cr} Q ${-archEdgeX},${ay} ${-archEdgeX + cr},${ay} L ${archEdgeX - cr},${ay} Q ${archEdgeX},${ay} ${archEdgeX},${ay - s * cr} L ${archEdgeX},0`;
          };
          return (
            <g transform={`translate(${sb().midX.toFixed(1)}, ${sb().midY.toFixed(1)}) rotate(${sb().angleDeg.toFixed(1)})`}>
              <Show
                when={sb().gapped}
                fallback={
                  <>
                    <rect
                      x={-sb().dist * 0.34}
                      y={-3.2}
                      width={sb().dist * 0.68}
                      height={6.4}
                      rx={2}
                      fill={PALETTE.sync}
                      stroke={PALETTE.slab}
                      stroke-width={0.9}
                    />
                    <line
                      x1={-sb().dist * 0.24}
                      y1={0}
                      x2={sb().dist * 0.24}
                      y2={0}
                      stroke={PALETTE.slab}
                      stroke-width={1.1}
                      stroke-linecap="round"
                      opacity={0.75}
                    />
                    <circle cx={-sb().dist * 0.26} cy={0} r={2} fill="#F59E0B" stroke={PALETTE.sync} stroke-width={0.8} />
                    <circle cx={sb().dist * 0.26} cy={0} r={2} fill="#F59E0B" stroke={PALETTE.sync} stroke-width={0.8} />
                  </>
                }
              >
                <g fill="none" stroke-linecap="round" stroke-linejoin="round">
                  <path d={archPath()} stroke={PALETTE.slab} stroke-width={5.6} />
                  <path d={archPath()} stroke={PALETTE.sync} stroke-width={3.8} />
                  <path d={archPath()} stroke={PALETTE.slab} stroke-width={1} opacity={0.78} />
                  <rect
                    x={-3.2}
                    y={archY() - 3.4}
                    width={6.4}
                    height={6.8}
                    rx={1.4}
                    fill="#334155"
                    stroke={PALETTE.slab}
                    stroke-width={0.7}
                  />
                  <circle cx={-archEdgeX} cy={0} r={2.3} fill="#F59E0B" stroke={PALETTE.sync} stroke-width={0.9} />
                  <circle cx={archEdgeX} cy={0} r={2.3} fill="#F59E0B" stroke={PALETTE.sync} stroke-width={0.9} />
                </g>
              </Show>
            </g>
          );
        }}
      </For>
      {/* Clean empty-socket corner brackets for Echo Frame in Parts Bin (no cluttered overhead arc) */}
      <For each={layout().wrapperBridges} keyed={(wb) => wb.key}>
        {(wb) => {
          const sockHalf = MINI_CELL * 0.36;
          const tick = 6;
          return (
            <g transform={`translate(${wb().midX.toFixed(1)}, ${wb().midY.toFixed(1)}) rotate(${wb().angleDeg.toFixed(1)})`}>
              <g stroke={PALETTE.wrapper} stroke-width={1.4} stroke-linecap="round" fill="none" opacity={0.78}>
                <path d={`M ${-sockHalf} ${-sockHalf + tick} L ${-sockHalf} ${-sockHalf} L ${-sockHalf + tick} ${-sockHalf}`} />
                <path d={`M ${sockHalf - tick} ${-sockHalf} L ${sockHalf} ${-sockHalf} L ${sockHalf} ${-sockHalf + tick}`} />
                <path d={`M ${-sockHalf} ${sockHalf - tick} L ${-sockHalf} ${sockHalf} L ${-sockHalf + tick} ${sockHalf}`} />
                <path d={`M ${sockHalf - tick} ${sockHalf} L ${sockHalf} ${sockHalf} L ${sockHalf} ${sockHalf - tick}`} />
              </g>
            </g>
          );
        }}
      </For>

      {/* Shuttle 2× machined slider rail + chunky emerald 2× cartridge seated on Track 0 */}
      <For each={layout().shuttleBridges} keyed={(sh) => sh.key}>
        {(sh) => (
          <g>
            {/* Horizontal steel guide rail connecting both tracks */}
            <g transform={`translate(${sh().midX.toFixed(1)}, ${sh().midY.toFixed(1)}) rotate(${sh().angleDeg.toFixed(1)})`}>
              <rect
                x={-sh().dist * 0.48}
                y={-2.6}
                width={sh().dist * 0.96}
                height={5.2}
                rx={2.6}
                fill="#475569"
                stroke={PALETTE.slab}
                stroke-width={0.9}
              />
              <line
                x1={-sh().dist * 0.36}
                y1={0}
                x2={sh().dist * 0.36}
                y2={0}
                stroke="#CBD5E1"
                stroke-width={1.1}
                stroke-linecap="round"
              />
            </g>
            {/* Emerald 2× cartridge seated on cell 0 */}
            <g transform={`translate(${sh().x0.toFixed(1)}, ${sh().y0.toFixed(1)})`}>
              <rect
                x={-13}
                y={-12}
                width={26}
                height={24}
                rx={5}
                fill={PALETTE.mult}
                stroke={PALETTE.slab}
                stroke-width={1.4}
              />
              <text
                x={0}
                y={0.6}
                text-anchor="middle"
                dominant-baseline="central"
                fill={PALETTE.slab}
                font-family="var(--font-mono)"
                font-size="11"
                font-weight={800}
              >
                2×
              </text>
            </g>
          </g>
        )}
      </For>

      {/* Rose-magenta tuning bridge spanning side-by-side Harmonic Resonator chambers */}
      <For each={layout().harmonicBridges} keyed={(hb) => hb.key}>
        {(hb) => (
          <g transform={`translate(${hb().midX.toFixed(1)}, ${hb().midY.toFixed(1)}) rotate(${hb().angleDeg.toFixed(1)})`}>
            <rect
              x={-hb().dist * 0.32}
              y={-3.4}
              width={hb().dist * 0.64}
              height={6.8}
              rx={3.4}
              fill={PALETTE.harmonic}
              stroke={PALETTE.slab}
              stroke-width={0.9}
            />
            <path
              d="M -8,0 Q -4,-3.5 0,0 T 8,0"
              fill="none"
              stroke={PALETTE.slab}
              stroke-width={1.3}
              stroke-linecap="round"
            />
          </g>
        )}
      </For>
    </svg>
  );
}
