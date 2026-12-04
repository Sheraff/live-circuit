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
  rotateDir,
} from "../engine/geometry";
import type { FootprintCell } from "../engine/geometry";
import type { Direction } from "../engine/types";
import {
  alternatorArmAngle,
  buildCellTracks,
  buildPolyominoSlabPath,
  dirAngleDeg,
  isMachineTile,
  machineTintFill,
  PALETTE,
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

export function PieceMiniSvg(props: PieceMiniSvgProps) {
  const rotation = () => props.rotation ?? 0;
  const size = () => props.size ?? 68;

  const layout = createMemo(() => {
    const cells = getFootprint(props.def, 0, 0, rotation());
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
      for (let i = 0; i < syncCells.length - 1; i++) {
        const a = syncCells[i];
        const b = syncCells[i + 1];
        const oa = originFn(a.x, a.y);
        const ob = originFn(b.x, b.y);
        const x1 = oa.x + MINI_CELL / 2;
        const y1 = oa.y + MINI_CELL / 2;
        const x2 = ob.x + MINI_CELL / 2;
        const y2 = ob.y + MINI_CELL / 2;
        syncBridges.push({
          key: `msb-${i}`,
          x1,
          y1,
          x2,
          y2,
          midX: (x1 + x2) / 2,
          midY: (y1 + y2) / 2,
          angleDeg: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
          dist: Math.hypot(x2 - x1, y2 - y1),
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

      {/* Spacer cells get a quiet warm-recessed fill inside the slab */}
      <For each={layout().cells} keyed={(c) => `sp-${c.x},${c.y}`}>
        {(cell) => {
          const orig = () => layout().originFn(cell().x, cell().y);
          return (
            <Show when={cell().cellDef.kind === "spacer"}>
              <rect
                x={orig().x + 3}
                y={orig().y + 3}
                width={MINI_CELL - 6}
                height={MINI_CELL - 6}
                rx={3}
                fill={PALETTE.slabSpacer}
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
                altIndex: 0,
              },
            );
          const crossoverOverAngle = () => {
            if (kind() !== "crossover") return 0;
            const cfg = getCrossoverConfig(cell().cellDef);
            return dirAngleDeg(rotateDir(cfg.laneA.out, rotation()));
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
            const mainDir = rotateDir(cfg.primaryDir, rotation());
            const skimDir = rotateDir(cfg.skimDir, rotation());
            return { mainDir, skimDir, amount: cfg.skimAmount };
          };
          return (
            <g>
              <For each={tracks().segments} keyed={(seg) => seg.key}>
                {(seg) => (
                  <>
                    <Show when={seg().bridgeOver}>
                      <g
                        transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${crossoverOverAngle()})`}
                      >
                        <line
                          x1={-9}
                          y1={0}
                          x2={9}
                          y2={0}
                          stroke={PALETTE.slab}
                          stroke-width={8}
                          stroke-linecap="butt"
                        />
                        <line
                          x1={-7}
                          y1={-4}
                          x2={7}
                          y2={-4}
                          stroke={PALETTE.ink2}
                          stroke-width={1}
                          stroke-linecap="round"
                          opacity={0.75}
                        />
                        <line
                          x1={-7}
                          y1={4}
                          x2={7}
                          y2={4}
                          stroke={PALETTE.ink2}
                          stroke-width={1}
                          stroke-linecap="round"
                          opacity={0.75}
                        />
                      </g>
                    </Show>
                    <Show when={kind() === "momentum"}>
                      <path
                        d={seg().d}
                        fill="none"
                        stroke="#FDE68A"
                        stroke-width={8.5}
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </Show>
                    <path
                      d={seg().d}
                      fill="none"
                      stroke={
                        seg().skimSpur
                          ? PALETTE.skimmer
                          : kind() === "momentum"
                            ? PALETTE.momentum
                            : seg().inactive
                              ? PALETTE.ink3
                              : PALETTE.ink
                      }
                      stroke-width={seg().skimSpur ? 2.2 : seg().inactive ? 2.4 : 3.4}
                      stroke-dasharray={seg().inactive ? "3 2.5" : undefined}
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      opacity={seg().inactive ? 0.6 : 1}
                    />
                  </>
                )}
              </For>
              {/* Momentum Rail: copper-amber directional induction coil chevrons */}
              <Show when={momentumAngles()}>
                {(ma) => (
                  <Show
                    when={ma().straight}
                    fallback={
                      <g>
                        {/* Entry copper chevron */}
                        <g
                          transform={`translate(${(cx() + DIR_DELTA[ma().inDir].dx * 9).toFixed(1)}, ${(cy() + DIR_DELTA[ma().inDir].dy * 9).toFixed(1)}) rotate(${dirAngleDeg(opposite(ma().inDir))})`}
                        >
                          <polyline
                            points="-2.4,-5.4 2.4,0 -2.4,5.4"
                            fill="none"
                            stroke={PALETTE.momentum}
                            stroke-width={1.7}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </g>
                        {/* Exit copper chevron */}
                        <g
                          transform={`translate(${(cx() + DIR_DELTA[ma().outDir].dx * 9).toFixed(1)}, ${(cy() + DIR_DELTA[ma().outDir].dy * 9).toFixed(1)}) rotate(${dirAngleDeg(ma().outDir)})`}
                        >
                          <polyline
                            points="-2.4,-5.4 2.4,0 -2.4,5.4"
                            fill="none"
                            stroke={PALETTE.momentum}
                            stroke-width={1.7}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </g>
                      </g>
                    }
                  >
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${dirAngleDeg(ma().outDir)})`}>
                      <polyline
                        points="-10.5,-5.8 -5.5,0 -10.5,5.8"
                        fill="none"
                        stroke={PALETTE.momentum}
                        stroke-width={1.6}
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                      <polyline
                        points="-2.5,-6.2 2.8,0 -2.5,6.2"
                        fill="none"
                        stroke={PALETTE.momentum}
                        stroke-width={1.8}
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                      <polyline
                        points="5.5,-5.8 10.5,0 5.5,5.8"
                        fill="none"
                        stroke={PALETTE.momentum}
                        stroke-width={1.6}
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </g>
                  </Show>
                )}
              </Show>
              {/* Skimmer: brass siphon collar + crisp '1' tap mark beside the side-tap spur */}
              <Show when={skimmerMeta()}>
                {(sm) => {
                  const dSkim = () => DIR_DELTA[sm().skimDir];
                  const dMain = () => DIR_DELTA[sm().mainDir];
                  const badgeX = () => cx() + dSkim().dx * 11 - dMain().dx * 8.5;
                  const badgeY = () => cy() + dSkim().dy * 11 - dMain().dy * 8.5;
                  return (
                    <g>
                      <circle
                        cx={cx()}
                        cy={cy()}
                        r={4.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.skimmer}
                        stroke-width={1.6}
                      />
                      <circle cx={cx()} cy={cy()} r={1.6} fill={PALETTE.skimmer} />
                      <rect
                        x={badgeX() - 4.8}
                        y={badgeY() - 4.8}
                        width={9.6}
                        height={9.6}
                        rx={2}
                        fill={PALETTE.skimmer}
                      />
                      <text
                        x={badgeX()}
                        y={badgeY() + 0.4}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-mono)"
                        font-size="6.8"
                        font-weight={800}
                      >
                        {sm().amount}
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
            {/* Twin parallel copper bus bars spanning into central resonator */}
            <line x1={5} y1={-3.5} x2={coil().dist - 14} y2={-3.5} stroke={PALETTE.resonator} stroke-width={2} stroke-linecap="round" />
            <line x1={5} y1={3.5} x2={coil().dist - 14} y2={3.5} stroke={PALETTE.resonator} stroke-width={2} stroke-linecap="round" />
            {/* Coil windings across gutter */}
            <line x1={coil().dist * 0.44} y1={-6} x2={coil().dist * 0.44} y2={6} stroke={PALETTE.momentum} stroke-width={1.6} stroke-linecap="round" />
            <line x1={coil().dist * 0.54} y1={-6} x2={coil().dist * 0.54} y2={6} stroke={PALETTE.momentum} stroke-width={1.6} stroke-linecap="round" />
          </g>
        )}
      </For>

      {/* Enlarged Machined Chamber Housings (~68% of tile) with Circular Chamber Window */}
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
              {/* PRODUCER: framed chamber + dark recessed mould + value + cadence ticks */}
              <Match when={kind() === "producer"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("producer")}
                    stroke={PALETTE.ink}
                    stroke-width={1.6}
                  />
                  {/* Dark recessed circular mould */}
                  <circle cx={0} cy={-1} r={9} fill="#2B2926" stroke={PALETTE.ink} stroke-width={1.2} />
                  <text
                    x={0}
                    y={-0.6}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-sans)"
                    font-size="11.5"
                    font-weight={800}
                  >
                    {cell().cellDef.producer?.value ?? 2}
                  </text>
                  <For each={cadenceTicks()} keyed={false}>
                    {(idx) => {
                      const total = () => cadenceTicks().length;
                      const w = 4.2;
                      const gap = 2;
                      const startX = () => -(total() * w + (total() - 1) * gap) / 2;
                      return (
                        <rect
                          x={startX() + idx() * (w + gap)}
                          y={10.2}
                          width={w}
                          height={2.8}
                          rx={0.6}
                          fill={PALETTE.ink2}
                        />
                      );
                    }}
                  </For>
                </g>
              </Match>

              {/* MULTIPLIER: clean bold emerald 2× chamber — ZERO overheat/cap clutter */}
              <Match when={kind() === "multiplier"}>
                {(() => {
                  const multCfg = () => getMultiplierConfig(cell().cellDef);
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                      <rect
                        x={-15}
                        y={-15}
                        width={30}
                        height={30}
                        rx={5}
                        fill={machineTintFill("multiplier")}
                        stroke={PALETTE.mult}
                        stroke-width={1.7}
                      />
                      <circle
                        cx={0}
                        cy={0}
                        r={10.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.mult}
                        stroke-width={1.1}
                        stroke-opacity={0.45}
                      />
                      <text
                        x={0}
                        y={0.6}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.mult}
                        font-family="var(--font-sans)"
                        font-size="12"
                        font-weight={800}
                      >
                        {`${multCfg().factor}×`}
                      </text>
                    </g>
                  );
                })()}
              </Match>

              {/* ADDER (+2): teal-emerald booster coil chamber */}
              <Match when={kind() === "adder"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("adder")}
                    stroke={PALETTE.adder}
                    stroke-width={1.7}
                  />
                  {/* Side coil ribs */}
                  <line x1={-13} y1={-6} x2={-10.5} y2={-6} stroke={PALETTE.adder} stroke-width={1.4} stroke-linecap="round" />
                  <line x1={-13} y1={6} x2={-10.5} y2={6} stroke={PALETTE.adder} stroke-width={1.4} stroke-linecap="round" />
                  <line x1={10.5} y1={-6} x2={13} y2={-6} stroke={PALETTE.adder} stroke-width={1.4} stroke-linecap="round" />
                  <line x1={10.5} y1={6} x2={13} y2={6} stroke={PALETTE.adder} stroke-width={1.4} stroke-linecap="round" />
                  <circle
                    cx={0}
                    cy={0}
                    r={9.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.adder}
                    stroke-width={1.1}
                    stroke-opacity={0.45}
                  />
                  <text
                    x={0}
                    y={0.6}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.adder}
                    font-family="var(--font-sans)"
                    font-size="11.5"
                    font-weight={800}
                  >
                    {`+${getAdderConfig(cell().cellDef).delta}`}
                  </text>
                </g>
              </Match>

              {/* ACCUMULATOR: amber-ochre reservoir chamber + Σ + cadence ticks */}
              <Match when={kind() === "accumulator"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("accumulator")}
                    stroke={PALETTE.acc}
                    stroke-width={1.7}
                  />
                  <rect
                    x={-12.5}
                    y={2}
                    width={25}
                    height={10.5}
                    rx={2.5}
                    fill={PALETTE.acc}
                    fill-opacity={0.22}
                  />
                  <circle
                    cx={0}
                    cy={-1}
                    r={9}
                    fill={PALETTE.slab}
                    stroke={PALETTE.acc}
                    stroke-width={1.2}
                    stroke-opacity={0.55}
                  />
                  <text
                    x={0}
                    y={-0.6}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.acc}
                    font-family="var(--font-sans)"
                    font-size="11.5"
                    font-weight={800}
                  >
                    Σ
                  </text>
                  <For each={cadenceTicks()} keyed={false}>
                    {(idx) => {
                      const total = () => cadenceTicks().length;
                      const w = 4;
                      const gap = 2;
                      const startX = () => -(total() * w + (total() - 1) * gap) / 2;
                      return (
                        <rect
                          x={startX() + idx() * (w + gap)}
                          y={10.2}
                          width={w}
                          height={2.6}
                          rx={0.5}
                          fill={PALETTE.acc}
                        />
                      );
                    }}
                  </For>
                </g>
              </Match>

              {/* DAMAGE SINK: vermilion cannon chamber with directional barrel muzzle */}
              <Match when={kind() === "damage_sink"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                  <rect
                    x={-15}
                    y={-14}
                    width={30}
                    height={28}
                    rx={5}
                    fill={machineTintFill("damage_sink")}
                    stroke={PALETTE.dmg}
                    stroke-width={1.7}
                  />
                  {/* Directional barrel muzzle on front rim */}
                  <rect x={-4.5} y={-19} width={9} height={7} rx={1.5} fill={PALETTE.dmg} />
                  <circle
                    cx={0}
                    cy={1}
                    r={9}
                    fill={PALETTE.slab}
                    stroke={PALETTE.dmg}
                    stroke-width={1.2}
                    stroke-opacity={0.5}
                  />
                  <polyline
                    points="-4.5,3 0,-2 4.5,3"
                    fill="none"
                    stroke={PALETTE.dmg}
                    stroke-width={2}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </g>
              </Match>

              {/* SHIELD SINK: cobalt Aegis chamber + shield projector rim */}
              <Match when={kind() === "shield_sink"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("shield_sink")}
                    stroke={PALETTE.shield}
                    stroke-width={1.7}
                  />
                  {/* Front cobalt projector bar */}
                  <rect x={-10} y={-17.2} width={20} height={4} rx={1.5} fill={PALETTE.shield} />
                  <circle
                    cx={0}
                    cy={0.5}
                    r={9.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.shield}
                    stroke-width={1.2}
                    stroke-opacity={0.5}
                  />
                  <polygon
                    points="0,-5.5 5,-2.8 4.2,2.8 0,5.8 -4.2,2.8 -5,-2.8"
                    fill="#E8EFFC"
                    stroke={PALETTE.shield}
                    stroke-width={1.5}
                    stroke-linejoin="round"
                  />
                </g>
              </Match>

              {/* SLOW SINK: violet cryo chamber + emitter prongs */}
              <Match when={kind() === "slow_sink"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("slow_sink")}
                    stroke={PALETTE.slow}
                    stroke-width={1.7}
                  />
                  {/* Front cryo emitter prongs */}
                  <rect x={-7} y={-18} width={3.2} height={4.5} rx={1} fill={PALETTE.slow} />
                  <rect x={3.8} y={-18} width={3.2} height={4.5} rx={1} fill={PALETTE.slow} />
                  <circle
                    cx={0}
                    cy={0.5}
                    r={9.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.slow}
                    stroke-width={1.2}
                    stroke-opacity={0.5}
                  />
                  <line x1={0} y1={-5.5} x2={0} y2={6.5} stroke={PALETTE.slow} stroke-width={1.7} stroke-linecap="round" />
                  <line x1={-5.2} y1={-2.5} x2={5.2} y2={3.5} stroke={PALETTE.slow} stroke-width={1.5} stroke-linecap="round" />
                  <line x1={5.2} y1={-2.5} x2={-5.2} y2={3.5} stroke={PALETTE.slow} stroke-width={1.5} stroke-linecap="round" />
                </g>
              </Match>

              {/* ALTERNATOR: framed steel switchgate chamber + hinged mechanical diverter pointer */}
              <Match when={kind() === "alternator"}>
                {(() => {
                  const armAngle = () =>
                    alternatorArmAngle(getAlternatorOutputs(cell().cellDef), rotation(), 0);
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                      <rect
                        x={-15}
                        y={-15}
                        width={30}
                        height={30}
                        rx={5}
                        fill={machineTintFill("alternator")}
                        stroke={PALETTE.alt}
                        stroke-width={1.6}
                      />
                      <circle
                        cx={0}
                        cy={0}
                        r={9.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.alt}
                        stroke-width={1.2}
                        stroke-opacity={0.55}
                      />
                      <g transform={`rotate(${armAngle()})`}>
                        <polygon points="-2.5,-2.6 10.5,-1.5 14,0 10.5,1.5 -2.5,2.6" fill={PALETTE.ink} />
                        <line x1={-0.5} y1={0} x2={9} y2={0} stroke={PALETTE.slab} stroke-width={0.9} stroke-linecap="round" />
                      </g>
                      <rect
                        x={-2.5}
                        y={-2.5}
                        width={5}
                        height={5}
                        rx={1.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.alt}
                        stroke-width={1.3}
                      />
                    </g>
                  );
                })()}
              </Match>

              {/* SPLITTER: framed prism chamber + crisp Y-bifurcation wedge facing incoming port */}
              <Match when={kind() === "splitter"}>
                {(() => {
                  const inDir = () => DIRECTIONS.find((d) => cell().ports[d] === "input") ?? "S";
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${dirAngleDeg(inDir())})`}>
                      <rect
                        x={-15}
                        y={-15}
                        width={30}
                        height={30}
                        rx={5}
                        fill={machineTintFill("splitter")}
                        stroke={PALETTE.split}
                        stroke-width={1.6}
                      />
                      <circle
                        cx={0}
                        cy={0}
                        r={9.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.split}
                        stroke-width={1.2}
                        stroke-opacity={0.5}
                      />
                      <polygon
                        points="8,0 -5.5,-6.8 -2.2,0 -5.5,6.8"
                        fill={PALETTE.split}
                        stroke={PALETTE.slab}
                        stroke-width={0.8}
                        stroke-linejoin="round"
                      />
                    </g>
                  );
                })()}
              </Match>

              {/* ROTARY PRODUCER: dark producer mould + hinged switchgate arm */}
              <Match when={kind() === "rotary_producer"}>
                {(() => {
                  const armAngle = () =>
                    alternatorArmAngle(getAlternatorOutputs(cell().cellDef), rotation(), 0);
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                      <rect
                        x={-15}
                        y={-15}
                        width={30}
                        height={30}
                        rx={5}
                        fill={machineTintFill("rotary_producer")}
                        stroke={PALETTE.ink}
                        stroke-width={1.6}
                      />
                      <circle cx={0} cy={-1} r={8.6} fill="#2B2926" stroke={PALETTE.ink} stroke-width={1.2} />
                      <text
                        x={0}
                        y={-0.6}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-sans)"
                        font-size="11"
                        font-weight={800}
                      >
                        {cell().cellDef.producer?.value ?? 2}
                      </text>
                      {/* Hinged switchgate collar pointer */}
                      <g transform={`rotate(${armAngle()})`}>
                        <polygon
                          points="9,-3 16,0 9,3 10.6,0"
                          fill={PALETTE.ink}
                          stroke={PALETTE.slab}
                          stroke-width={0.6}
                        />
                      </g>
                      <For each={cadenceTicks()} keyed={false}>
                        {(idx) => {
                          const total = () => cadenceTicks().length;
                          const w = 4.2;
                          const gap = 2;
                          const startX = () => -(total() * w + (total() - 1) * gap) / 2;
                          return (
                            <rect
                              x={startX() + idx() * (w + gap)}
                              y={10.2}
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

              {/* MANA SINK (Dynamo): electric teal-gold machined chamber + lightning bolt & battery segment */}
              <Match when={kind() === "mana_sink"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${sinkAngle()})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("mana_sink")}
                    stroke={PALETTE.mana}
                    stroke-width={1.7}
                  />
                  {/* Twin electric dynamo terminal posts */}
                  <rect x={-7.5} y={-18} width={4} height={4} rx={1} fill={PALETTE.mana} />
                  <rect x={3.5} y={-18} width={4} height={4} rx={1} fill={PALETTE.mana} />
                  <circle
                    cx={0}
                    cy={0.5}
                    r={9.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.mana}
                    stroke-width={1.2}
                    stroke-opacity={0.55}
                  />
                  {/* Crisp geometric lightning bolt */}
                  <polygon
                    points="1.2,-6.4 -4.6,0.8 -0.4,0.8 -1.8,6.8 4.6,-0.8 0.4,-0.8"
                    fill={PALETTE.mana}
                  />
                </g>
              </Match>

              {/* SYNC GATE: machined steel chamber (bridged by physical latch bar below) */}
              <Match when={kind() === "sync_gate"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("sync_gate")}
                    stroke={PALETTE.sync}
                    stroke-width={1.7}
                  />
                  <circle
                    cx={0}
                    cy={0}
                    r={9}
                    fill={PALETTE.slab}
                    stroke={PALETTE.sync}
                    stroke-width={1.2}
                    stroke-opacity={0.6}
                  />
                  <line x1={-4.5} y1={-4.5} x2={-4.5} y2={4.5} stroke={PALETTE.sync} stroke-width={1.8} stroke-linecap="round" />
                  <line x1={4.5} y1={-4.5} x2={4.5} y2={4.5} stroke={PALETTE.sync} stroke-width={1.8} stroke-linecap="round" />
                  <line x1={-4.5} y1={0} x2={4.5} y2={0} stroke={PALETTE.momentum} stroke-width={1.6} stroke-linecap="round" />
                </g>
              </Match>

              {/* RESONATOR: copper inductive core chamber */}
              <Match when={kind() === "resonator"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("resonator")}
                    stroke={PALETTE.resonator}
                    stroke-width={1.8}
                  />
                  <circle cx={0} cy={0} r={9.2} fill="#3A281A" stroke={PALETTE.resonator} stroke-width={1.4} />
                  <circle cx={0} cy={0} r={5.4} fill="none" stroke="#FDE68A" stroke-width={1.2} stroke-dasharray="2.5 2" />
                  <line x1={-3.5} y1={0} x2={3.5} y2={0} stroke={PALETTE.slab} stroke-width={1.8} stroke-linecap="round" />
                  <line x1={0} y1={-3.5} x2={0} y2={3.5} stroke={PALETTE.slab} stroke-width={1.8} stroke-linecap="round" />
                </g>
              </Match>

              {/* REACTIVE PRODUCER: Retaliation Core (vermilion) or Overflow Core (cobalt) */}
              <Match when={kind() === "reactive_producer"}>
                {(() => {
                  const isOverflow = () => getReactiveProducerConfig(cell().cellDef).trigger === "shield_wasted";
                  const accent = () => (isOverflow() ? PALETTE.shield : PALETTE.dmg);
                  const tint = () => (isOverflow() ? "#E8EFFC" : "#FCEAE7");
                  const mouldFill = () => (isOverflow() ? "#1E2942" : "#2B2926");
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                      <rect
                        x={-15}
                        y={-15}
                        width={30}
                        height={30}
                        rx={5}
                        fill={tint()}
                        stroke={accent()}
                        stroke-width={1.8}
                      />
                      <circle cx={0} cy={0} r={9.5} fill={mouldFill()} stroke={accent()} stroke-width={1.4} />
                      <Show
                        when={isOverflow()}
                        fallback={
                          /* Retaliation: inward-impact counter chevron + spark */
                          <g>
                            <polyline
                              points="-4.8,-2.8 0,2.2 4.8,-2.8"
                              fill="none"
                              stroke="#FCA5A5"
                              stroke-width={1.8}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                            />
                            <polygon points="0,-6.2 2.4,-2.4 -2.4,-2.4" fill={PALETTE.slab} />
                            <line x1={-3.8} y1={4.6} x2={3.8} y2={4.6} stroke={PALETTE.dmg} stroke-width={1.6} stroke-linecap="round" />
                          </g>
                        }
                      >
                        {/* Overflow: shield recycle emblem */}
                        <g>
                          <polygon
                            points="0,-5.4 4.8,-2.8 4,2.6 0,5.4 -4,2.6 -4.8,-2.8"
                            fill="none"
                            stroke="#BFDBFE"
                            stroke-width={1.5}
                            stroke-linejoin="round"
                          />
                          <path
                            d="M -2.2,0.5 A 2.4,2.4 0 1,1 2.2,0.5"
                            fill="none"
                            stroke={PALETTE.slab}
                            stroke-width={1.3}
                            stroke-linecap="round"
                          />
                        </g>
                      </Show>
                    </g>
                  );
                })()}
              </Match>

              {/* PORTAL IN: magenta-plum inward converging vortex chamber */}
              <Match when={kind() === "portal_in"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("portal_in")}
                    stroke={PALETTE.portal}
                    stroke-width={1.7}
                  />
                  <circle cx={0} cy={0} r={10} fill={PALETTE.slab} stroke={PALETTE.portal} stroke-width={1.4} />
                  {/* Inward converging spiral arcs */}
                  <path d="M -7,-2 A 7.2,7.2 0 0,1 5,-5.2" fill="none" stroke={PALETTE.portal} stroke-width={1.6} stroke-linecap="round" />
                  <path d="M 7,2 A 7.2,7.2 0 0,1 -5,5.2" fill="none" stroke={PALETTE.portal} stroke-width={1.6} stroke-linecap="round" />
                  <path d="M -3.5,2.5 A 4.2,4.2 0 0,1 3.5,-2.5" fill="none" stroke={PALETTE.portal} stroke-width={1.4} stroke-linecap="round" opacity={0.8} />
                  <circle cx={0} cy={0} r={2.4} fill={PALETTE.portal} />
                </g>
              </Match>

              {/* PORTAL OUT: magenta-plum outward expanding rings chamber */}
              <Match when={kind() === "portal_out"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("portal_out")}
                    stroke={PALETTE.portal}
                    stroke-width={1.7}
                  />
                  <circle cx={0} cy={0} r={10} fill={PALETTE.slab} stroke={PALETTE.portal} stroke-width={1.4} />
                  <circle cx={0} cy={0} r={6.4} fill="none" stroke={PALETTE.portal} stroke-width={1.4} stroke-dasharray="3.2 2" />
                  <circle cx={0} cy={0} r={3} fill="none" stroke={PALETTE.portal} stroke-width={1.5} />
                  {/* Outward expansion ticks */}
                  <polygon points="0,-13 2,-10 -2,-10" fill={PALETTE.portal} />
                  <polygon points="13,0 10,2 10,-2" fill={PALETTE.portal} />
                  <polygon points="-13,0 -10,2 -10,-2" fill={PALETTE.portal} />
                </g>
              </Match>

              {/* COMBINER: emerald-teal framed fusion chamber (+) */}
              <Match when={kind() === "combiner"}>
                <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                  <rect
                    x={-15}
                    y={-15}
                    width={30}
                    height={30}
                    rx={5}
                    fill={machineTintFill("combiner")}
                    stroke={PALETTE.combiner}
                    stroke-width={1.7}
                  />
                  <circle
                    cx={0}
                    cy={0}
                    r={9.5}
                    fill={PALETTE.slab}
                    stroke={PALETTE.combiner}
                    stroke-width={1.2}
                    stroke-opacity={0.55}
                  />
                  <line x1={-5.2} y1={0} x2={5.2} y2={0} stroke={PALETTE.combiner} stroke-width={2.4} stroke-linecap="round" />
                  <line x1={0} y1={-5.2} x2={0} y2={5.2} stroke={PALETTE.combiner} stroke-width={2.4} stroke-linecap="round" />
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

      {/* Physical horizontal steel latch bar bridging side-by-side Sync Gate chambers */}
      <For each={layout().syncBridges} keyed={(sb) => sb.key}>
        {(sb) => (
          <g transform={`translate(${sb().midX.toFixed(1)}, ${sb().midY.toFixed(1)}) rotate(${sb().angleDeg.toFixed(1)})`}>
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
          </g>
        )}
      </For>
    </svg>
  );
}
