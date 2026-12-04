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
          const showQuietTick = () => !isMachineTile(kind());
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
                    <path
                      d={seg().d}
                      fill="none"
                      stroke={seg().inactive ? PALETTE.ink3 : PALETTE.ink}
                      stroke-width={seg().inactive ? 2.4 : 3.4}
                      stroke-dasharray={seg().inactive ? "3 2.5" : undefined}
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      opacity={seg().inactive ? 0.6 : 1}
                    />
                  </>
                )}
              </For>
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
              kind() === "producer"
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
    </svg>
  );
}
