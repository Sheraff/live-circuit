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
  PALETTE,
} from "./svgHelpers";
import type { PieceMiniSvgProps } from "./uiTypes";

const MINI_CELL = 44;
const MINI_GUTTER = 3;
const MINI_STRIDE = MINI_CELL + MINI_GUTTER;
const MINI_PAD = 6;

interface MiniJoinedLink {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface MiniPortNotch {
  key: string;
  cx: number;
  cy: number;
  dir: Direction;
  mode: "input" | "output";
}

export function PieceMiniSvg(props: PieceMiniSvgProps) {
  const rotation = () => props.rotation ?? 0;
  const size = () => props.size ?? 44;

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
    const portNotches: MiniPortNotch[] = [];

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
          portNotches.push({ key: `in-${k}-${dir}`, cx, cy, dir, mode: "input" });
        } else if (mode === "output") {
          let s = openOutByCell.get(k);
          if (!s) {
            s = new Set();
            openOutByCell.set(k, s);
          }
          s.add(dir);
          portNotches.push({ key: `out-${k}-${dir}`, cx, cy, dir, mode: "output" });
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
      portNotches,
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
          const tracks = () =>
            buildCellTracks(
              cx(),
              cy(),
              cell().ports,
              layout().openOutByCell.get(k()),
              layout().openInByCell.get(k()),
              MINI_CELL,
              {
                kind: cell().cellDef.kind,
                cellDef: cell().cellDef,
                rotation: rotation(),
                altIndex: 0,
              },
            );
          const crossoverOverAngle = () => {
            if (cell().cellDef.kind !== "crossover") return 0;
            const cfg = getCrossoverConfig(cell().cellDef);
            return dirAngleDeg(rotateDir(cfg.laneA.out, rotation()));
          };
          return (
            <g>
              <For each={tracks().segments} keyed={(seg) => seg.key}>
                {(seg) => (
                  <>
                    <Show when={seg().bridgeOver}>
                      <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${crossoverOverAngle()})`}>
                        <line x1={-9} y1={0} x2={9} y2={0} stroke={PALETTE.slab} stroke-width={8} stroke-linecap="butt" />
                        <line x1={-7} y1={-4} x2={7} y2={-4} stroke={PALETTE.ink2} stroke-width={1} stroke-linecap="round" opacity={0.75} />
                        <line x1={-7} y1={4} x2={7} y2={4} stroke={PALETTE.ink2} stroke-width={1} stroke-linecap="round" opacity={0.75} />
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
              <For each={tracks().outputChevrons} keyed={(ch) => ch.dir}>
                {(ch) => (
                  <polygon
                    points="-2.6,-3.2 3.8,0 -2.6,3.2"
                    fill={ch().inactive ? PALETTE.ink3 : PALETTE.ink}
                    opacity={ch().inactive ? 0.55 : 1}
                    transform={`translate(${ch().x.toFixed(1)}, ${ch().y.toFixed(1)}) rotate(${ch().angle})`}
                  />
                )}
              </For>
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

      {/* Open port edge marks: quiet inward V-notch for inputs, crisp ink end-cap for outputs */}
      <For each={layout().portNotches} keyed={(p) => p.key}>
        {(p) => {
          const angle = () => dirAngleDeg(p().dir);
          const edge = MINI_CELL / 2;
          const d = () => DIR_DELTA[p().dir];
          const ex = () => p().cx + d().dx * edge;
          const ey = () => p().cy + d().dy * edge;
          return (
            <Switch>
              <Match when={p().mode === "input"}>
                <polyline
                  points="0,-4.2 -4.2,0 0,4.2"
                  fill="none"
                  stroke={PALETTE.ink3}
                  stroke-width={1.5}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  transform={`translate(${ex().toFixed(1)}, ${ey().toFixed(1)}) rotate(${angle()})`}
                />
              </Match>
              <Match when={p().mode === "output"}>
                <polyline
                  points="-5.2,-4 -2.2,-4 -2.2,4 -5.2,4"
                  fill="none"
                  stroke={PALETTE.ink2}
                  stroke-width={1.5}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  transform={`translate(${ex().toFixed(1)}, ${ey().toFixed(1)}) rotate(${angle()})`}
                />
              </Match>
            </Switch>
          );
        }}
      </For>

      {/* Crisp Flat Machined Component Glyphs */}
      <For each={layout().cells} keyed={(c) => `gl-${c.x},${c.y}`}>
        {(cell) => {
          const orig = () => layout().originFn(cell().x, cell().y);
          const cx = () => orig().x + MINI_CELL / 2;
          const cy = () => orig().y + MINI_CELL / 2;
          const sinkAngle = () => (isEnemy() ? 180 : 0);
          const cadenceTicks = () => {
            const count =
              cell().cellDef.kind === "producer"
                ? (cell().cellDef.producer?.cadence ?? 2)
                : cell().cellDef.kind === "accumulator"
                  ? (cell().cellDef.accumulator?.releaseEvery ?? 3)
                  : 0;
            return Array.from({ length: count }, (_, i) => i);
          };

          return (
            <Switch>
              {/* PRODUCER: hollow ink rounded mould + emission value + rectangular cadence ticks */}
              <Match when={cell().cellDef.kind === "producer"}>
                <g>
                  <rect
                    x={cx() - 9.5}
                    y={cy() - 10.5}
                    width={19}
                    height={19}
                    rx={4}
                    fill={PALETTE.slab}
                    stroke={PALETTE.ink}
                    stroke-width={1.7}
                  />
                  <text
                    x={cx()}
                    y={cy() - 0.6}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.ink}
                    font-family="var(--font-sans)"
                    font-size="12"
                    font-weight={800}
                  >
                    {cell().cellDef.producer?.value ?? 2}
                  </text>
                  <For each={cadenceTicks()} keyed={false}>
                    {(idx) => {
                      const total = () => cadenceTicks().length;
                      const w = 4;
                      const gap = 2;
                      const startX = () => cx() - (total() * w + (total() - 1) * gap) / 2;
                      return (
                        <rect
                          x={startX() + idx() * (w + gap)}
                          y={orig().y + MINI_CELL - 6.5}
                          width={w}
                          height={3}
                          rx={0.6}
                          fill={PALETTE.ink2}
                        />
                      );
                    }}
                  </For>
                </g>
              </Match>

              {/* MULTIPLIER: crisp emerald machined block + 2× & ≤16 cap */}
              <Match when={cell().cellDef.kind === "multiplier"}>
                {(() => {
                  const multCfg = () => getMultiplierConfig(cell().cellDef);
                  return (
                    <g>
                      <rect
                        x={cx() - 12}
                        y={cy() - 11.5}
                        width={24}
                        height={23}
                        rx={3.5}
                        fill="#E6F5EC"
                        stroke={PALETTE.mult}
                        stroke-width={1.6}
                      />
                      <text
                        x={cx()}
                        y={cy() - 3.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.mult}
                        font-family="var(--font-sans)"
                        font-size="9.5"
                        font-weight={800}
                      >
                        {`${multCfg().factor}×`}
                      </text>
                      <text
                        x={cx()}
                        y={cy() + 6.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.mult}
                        font-family="var(--font-mono)"
                        font-size="6.8"
                        font-weight={700}
                        opacity={0.92}
                      >
                        {`≤${multCfg().overheatThreshold}`}
                      </text>
                    </g>
                  );
                })()}
              </Match>

              {/* ACCUMULATOR: vertical amber-brown reservoir gauge + rectangular ticks */}
              <Match when={cell().cellDef.kind === "accumulator"}>
                <g>
                  <rect
                    x={cx() - 8.5}
                    y={cy() - 10.5}
                    width={17}
                    height={19}
                    rx={3}
                    fill={PALETTE.slab}
                    stroke={PALETTE.acc}
                    stroke-width={1.7}
                  />
                  <rect
                    x={cx() - 6}
                    y={cy() - 1}
                    width={12}
                    height={7}
                    rx={1}
                    fill={PALETTE.acc}
                    fill-opacity={0.28}
                  />
                  <text
                    x={cx()}
                    y={cy() - 1}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.acc}
                    font-family="var(--font-sans)"
                    font-size="10.5"
                    font-weight={800}
                  >
                    Σ
                  </text>
                </g>
              </Match>

              {/* DAMAGE SINK: bold vermilion cannon block with directional barrel stub */}
              <Match when={cell().cellDef.kind === "damage_sink"}>
                <g transform={`translate(${cx()}, ${cy()}) rotate(${sinkAngle()})`}>
                  <rect
                    x={-9}
                    y={-5}
                    width={18}
                    height={13}
                    rx={2.5}
                    fill="#FCEAE7"
                    stroke={PALETTE.dmg}
                    stroke-width={1.8}
                  />
                  <rect x={-3.4} y={-12} width={6.8} height={8} rx={1.2} fill={PALETTE.dmg} />
                  <polyline
                    points="-4.5,3.5 0,-1.5 4.5,3.5"
                    fill="none"
                    stroke={PALETTE.dmg}
                    stroke-width={1.9}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </g>
              </Match>

              {/* SHIELD SINK: bold cobalt shield plate */}
              <Match when={cell().cellDef.kind === "shield_sink"}>
                <g>
                  <polygon
                    points={`${cx()},${cy() - 10.5} ${cx() + 9.5},${cy() - 5.5} ${cx() + 8},${cy() + 5} ${cx()},${cy() + 10.5} ${cx() - 8},${cy() + 5} ${cx() - 9.5},${cy() - 5.5}`}
                    fill="#E8EFFC"
                    stroke={PALETTE.shield}
                    stroke-width={1.8}
                    stroke-linejoin="round"
                  />
                  <polyline
                    points={`${cx() - 4},${cy() + 0.5} ${cx()},${cy() - 3.5} ${cx() + 4},${cy() + 0.5}`}
                    fill="none"
                    stroke={PALETTE.shield}
                    stroke-width={1.8}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </g>
              </Match>

              {/* SLOW SINK: bold violet 3-loop cryo coil */}
              <Match when={cell().cellDef.kind === "slow_sink"}>
                <g transform={`translate(${cx()}, ${cy()})`}>
                  <rect
                    x={-9.5}
                    y={-9.5}
                    width={19}
                    height={19}
                    rx={3.5}
                    fill="#EFEAFB"
                    stroke={PALETTE.slow}
                    stroke-width={1.7}
                  />
                  <line x1={0} y1={-6.5} x2={0} y2={6.5} stroke={PALETTE.slow} stroke-width={1.8} stroke-linecap="round" />
                  <line x1={-5.6} y1={-3.2} x2={5.6} y2={3.2} stroke={PALETTE.slow} stroke-width={1.6} stroke-linecap="round" />
                  <line x1={5.6} y1={-3.2} x2={-5.6} y2={3.2} stroke={PALETTE.slow} stroke-width={1.6} stroke-linecap="round" />
                </g>
              </Match>

              {/* ADDER (+2): crisp teal-emerald machined booster coil block */}
              <Match when={cell().cellDef.kind === "adder"}>
                <g>
                  <rect
                    x={cx() - 10.5}
                    y={cy() - 9.5}
                    width={21}
                    height={19}
                    rx={3.5}
                    fill="#E2F5F1"
                    stroke={PALETTE.adder}
                    stroke-width={1.7}
                  />
                  <text
                    x={cx()}
                    y={cy() + 0.5}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.adder}
                    font-family="var(--font-sans)"
                    font-size="10.5"
                    font-weight={800}
                  >
                    {`+${getAdderConfig(cell().cellDef).delta}`}
                  </text>
                </g>
              </Match>

              {/* ALTERNATOR: machined pivot housing + hinged mechanical diverter arm */}
              <Match when={cell().cellDef.kind === "alternator"}>
                {(() => {
                  const armAngle = () =>
                    alternatorArmAngle(getAlternatorOutputs(cell().cellDef), rotation(), 0);
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)})`}>
                      <rect
                        x={-8.5}
                        y={-8.5}
                        width={17}
                        height={17}
                        rx={3.5}
                        fill="#EDF1F6"
                        stroke={PALETTE.alt}
                        stroke-width={1.6}
                      />
                      <g transform={`rotate(${armAngle()})`}>
                        <polygon points="-2.5,-2.6 8,-1.3 10.8,0 8,1.3 -2.5,2.6" fill={PALETTE.ink} />
                        <line x1={-0.5} y1={0} x2={6.8} y2={0} stroke={PALETTE.slab} stroke-width={0.9} stroke-linecap="round" />
                      </g>
                      <rect
                        x={-2.4}
                        y={-2.4}
                        width={4.8}
                        height={4.8}
                        rx={1.2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.alt}
                        stroke-width={1.3}
                      />
                    </g>
                  );
                })()}
              </Match>

              {/* SPLITTER: crisp machined Y-bifurcation wedge facing incoming port */}
              <Match when={cell().cellDef.kind === "splitter"}>
                {(() => {
                  const inDir = () => DIRECTIONS.find((d) => cell().ports[d] === "input") ?? "S";
                  return (
                    <g transform={`translate(${cx().toFixed(1)}, ${cy().toFixed(1)}) rotate(${dirAngleDeg(inDir())})`}>
                      <rect
                        x={-8.5}
                        y={-8.5}
                        width={17}
                        height={17}
                        rx={3.5}
                        fill="#EEF2F6"
                        stroke={PALETTE.split}
                        stroke-width={1.6}
                      />
                      <polygon
                        points="7.2,0 -5.2,-6.4 -2.2,0 -5.2,6.4"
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
              <Match when={cell().cellDef.kind === "spacer"}>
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
