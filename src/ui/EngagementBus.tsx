import { createMemo, For, Show } from "solid-js";
import type { Side } from "../engine/types";
import {
  BOARD_PAD,
  BUS_HEIGHT,
  busViewBox,
  clamp01,
  columnCenterX,
  easeOutCubic,
  lerp,
  PALETTE,
} from "./svgHelpers";
import { animBeats, sideAnim } from "./uiTypes";
import type { EngagementBusProps } from "./uiTypes";

interface CryoBeamItem {
  id: string;
  column: number;
  sourceSide: Side;
  hit: boolean;
  duration: number;
}

interface DamageScorchPip {
  id: string;
  column: number;
  sourceSide: Side;
  raw: number;
}

export function EngagementBus(props: EngagementBusProps) {
  const cols = () => Math.max(1, props.width || 5);
  const colIndices = createMemo(() => Array.from({ length: cols() }, (_, i) => i));
  const vb = createMemo(() => busViewBox(cols()));

  const forecastCryoBeams = createMemo<CryoBeamItem[]>(() => {
    const tick = props.nextTickPreview;
    if (!tick) return [];
    const out: CryoBeamItem[] = [];
    tick.events.forEach((ev, idx) => {
      if (ev.type === "slow_hit") {
        out.push({
          id: `fc-${idx}`,
          column: ev.targetX,
          sourceSide: ev.sourceSide,
          hit: true,
          duration: ev.duration,
        });
      } else if (ev.type === "slow_miss") {
        out.push({
          id: `fm-${idx}`,
          column: ev.column,
          sourceSide: ev.sourceSide,
          hit: false,
          duration: 0,
        });
      }
    });
    return out;
  });

  const liveCryoBeams = createMemo<CryoBeamItem[]>(() => {
    const anim = props.animation;
    if (!anim) return [];
    const out: CryoBeamItem[] = [];
    anim.events.forEach((ev, idx) => {
      if (ev.type === "slow_hit") {
        out.push({
          id: `lc-${idx}`,
          column: ev.targetX,
          sourceSide: ev.sourceSide,
          hit: true,
          duration: ev.duration,
        });
      } else if (ev.type === "slow_miss") {
        out.push({
          id: `lm-${idx}`,
          column: ev.column,
          sourceSide: ev.sourceSide,
          hit: false,
          duration: 0,
        });
      }
    });
    return out;
  });

  const liveDamagePips = createMemo<DamageScorchPip[]>(() => {
    const anim = props.animation;
    if (!anim) return [];
    const out: DamageScorchPip[] = [];
    anim.events.forEach((ev, idx) => {
      if (ev.type === "damage") {
        out.push({
          id: `ld-${idx}`,
          column: ev.x,
          sourceSide: ev.sourceSide,
          raw: ev.raw,
        });
      }
    });
    return out;
  });

  const isAnimating = () => Boolean(props.animation);
  /**
   * Raw impact-beat progress of the shots fired by `source` (`-1` outside its impact beat). In
   * staggered mode each side fires inside its own sub-window; in `Sync` both share the global beat.
   */
  const impactRawT = (source: Side) => {
    const anim = sideAnim(props.animation, source);
    if (!anim || (anim.phase !== "impact" && anim.phase !== "shift")) return -1;
    const { impactStart, impactSpan } = animBeats(anim);
    return (anim.progress - impactStart) / impactSpan;
  };

  // Impact beat runs cleanly across [impactStart, impactStart + impactSpan] on 3-beat, 4-beat and staggered ticks
  const beamSweepT = (source: Side) => easeOutCubic(clamp01(impactRawT(source) / 0.4));
  const impactBurstT = (source: Side) => clamp01((impactRawT(source) - 0.3) / 0.7);
  const beamOpacity = (source: Side) => {
    const t = impactRawT(source);
    if (t < 0 || t >= 1) return 0;
    if (t < 0.06) return clamp01(t / 0.06);
    if (t > 0.74) return clamp01((1 - t) / 0.26);
    return 1;
  };
  const scorchOpacity = (source: Side) => {
    const t = impactRawT(source);
    if (t < 0.06 || t >= 1) return 0;
    if (t > 0.76) return clamp01((1 - t) / 0.24);
    return clamp01((t - 0.06) / 0.18);
  };
  const anyBeam = () => beamOpacity("player") > 0 || beamOpacity("enemy") > 0;
  const anyScorch = () => scorchOpacity("player") > 0 || scorchOpacity("enemy") > 0;

  return (
    <div class="engagement-bus" role="presentation">
      <svg class="engagement-bus-svg" viewBox={vb().viewBox} aria-label="Column alignment bus">
        <defs>
          <pattern
            id="bus-script-hatch"
            width={6}
            height={6}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width={6} height={6} fill="#EFEAFB" />
            <line x1={0} y1={0} x2={0} y2={6} stroke={PALETTE.slow} stroke-width={1.6} stroke-opacity={0.45} />
          </pattern>
        </defs>

        {/* Quiet horizontal architectural centerline */}
        <line
          x1={BOARD_PAD}
          y1={BUS_HEIGHT / 2}
          x2={vb().width - BOARD_PAD}
          y2={BUS_HEIGHT / 2}
          stroke={PALETTE.hairline}
          stroke-width={1.2}
        />

        {/* Column alignment ticks & labels C1..C5 */}
        <For each={colIndices()} keyed={false}>
          {(col) => {
            const cx = () => columnCenterX(col());
            const isHovered = () => props.hoveredColumn === col();
            const isHighlighted = () => Boolean(props.highlightedColumns?.has(col()));
            const active = () => isHovered() || isHighlighted();
            const tickColor = () => (isHighlighted() ? PALETTE.slow : isHovered() ? PALETTE.ink : PALETTE.matMark);
            return (
              <g>
                {/* Top & bottom ruler marks facing rival and player boards */}
                <line
                  x1={cx()}
                  y1={2}
                  x2={cx()}
                  y2={8}
                  stroke={tickColor()}
                  stroke-width={active() ? 2 : 1.3}
                  stroke-linecap="round"
                />
                <line
                  x1={cx()}
                  y1={BUS_HEIGHT - 8}
                  x2={cx()}
                  y2={BUS_HEIGHT - 2}
                  stroke={tickColor()}
                  stroke-width={active() ? 2 : 1.3}
                  stroke-linecap="round"
                />

                {/* Paper mask behind column label */}
                <rect
                  x={cx() - 15}
                  y={BUS_HEIGHT / 2 - 8}
                  width={30}
                  height={16}
                  rx={3}
                  fill={isHighlighted() ? "#EFEAFB" : PALETTE.paper}
                  stroke={isHighlighted() ? PALETTE.slow : "none"}
                  stroke-width={isHighlighted() ? 1.1 : 0}
                />
                <text
                  x={cx()}
                  y={BUS_HEIGHT / 2 + 0.5}
                  text-anchor="middle"
                  dominant-baseline="central"
                  fill={isHighlighted() ? PALETTE.slow : isHovered() ? PALETTE.ink : PALETTE.ink3}
                  font-family="var(--font-mono)"
                  font-size="10"
                  font-weight={700}
                >
                  {`C${col() + 1}`}
                </text>
              </g>
            );
          }}
        </For>

        {/* Optional upcoming scripted column shift indicator */}
        <Show when={props.scriptedColumn}>
          {(sc) => {
            const cx = () => columnCenterX(sc().column);
            return (
              <g pointer-events="none">
                <rect
                  x={cx() - 24}
                  y={3}
                  width={48}
                  height={12}
                  rx={2.5}
                  fill="url(#bus-script-hatch)"
                  stroke={PALETTE.slow}
                  stroke-width={1.1}
                />
                <text
                  x={cx()}
                  y={9.4}
                  text-anchor="middle"
                  dominant-baseline="central"
                  fill={PALETTE.slow}
                  font-family="var(--font-mono)"
                  font-size="8.5"
                  font-weight={700}
                >
                  {sc().label ?? "↻"}
                </text>
              </g>
            );
          }}
        </Show>

        {/* Forecasted Cryo Column Beams (single upcoming tick, crisp violet dashed line) */}
        <Show when={!isAnimating()}>
          <For each={forecastCryoBeams()} keyed={(b) => b.id}>
            {(beam) => {
              const cx = () => columnCenterX(beam().column);
              const goingUp = () => beam().sourceSide === "player";
              const yStart = () => (goingUp() ? BUS_HEIGHT - 1 : 1);
              const yEnd = () => (goingUp() ? 3 : BUS_HEIGHT - 3);
              const dirSign = () => (goingUp() ? -1 : 1);
              const strokeCol = () => (beam().hit ? PALETTE.slow : PALETTE.ink3);

              return (
                <g pointer-events="none">
                  <line
                    x1={cx()}
                    y1={yStart()}
                    x2={cx()}
                    y2={yEnd()}
                    stroke={strokeCol()}
                    stroke-width={beam().hit ? 2.6 : 1.8}
                    stroke-dasharray={beam().hit ? "4 3" : "2.5 3.5"}
                    stroke-linecap="round"
                    class="pcb-cryo-ghost"
                  />
                  <polygon
                    points={`${cx()},${yEnd()} ${cx() - 4.5},${yEnd() - dirSign() * 6} ${cx() + 4.5},${yEnd() - dirSign() * 6}`}
                    fill={strokeCol()}
                  />
                  <rect
                    x={cx() - (beam().hit ? 20 : 19)}
                    y={BUS_HEIGHT / 2 - 8.5}
                    width={beam().hit ? 40 : 38}
                    height={17}
                    rx={3}
                    fill={beam().hit ? "#EFEAFB" : PALETTE.surface}
                    stroke={strokeCol()}
                    stroke-width={1.3}
                  />
                  <text
                    x={cx()}
                    y={BUS_HEIGHT / 2 + 0.5}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={beam().hit ? PALETTE.slow : PALETTE.ink2}
                    font-family="var(--font-mono)"
                    font-size="9.5"
                    font-weight={700}
                  >
                    {beam().hit ? `❄${beam().duration}` : "❄⊘"}
                  </text>
                </g>
              );
            }}
          </For>
        </Show>

        {/* Live Animated Cryo Column Beams (Impact Beat) */}
        <Show when={isAnimating() && anyBeam()}>
          <For each={liveCryoBeams()} keyed={(b) => b.id}>
            {(beam) => {
              const cx = () => columnCenterX(beam().column);
              const goingUp = () => beam().sourceSide === "player";
              const yFrom = () => (goingUp() ? BUS_HEIGHT : 0);
              const yTo = () => (goingUp() ? 0 : BUS_HEIGHT);
              const headY = () => lerp(yFrom(), yTo(), beamSweepT(beam().sourceSide));
              const burstT = () => impactBurstT(beam().sourceSide);
              const burstSize = () => 5 + burstT() * 11;
              const burstOp = () => (1 - burstT()) * 0.95;

              return (
                <g opacity={beamOpacity(beam().sourceSide)} pointer-events="none">
                  {/* Soft violet-ice halo */}
                  <line
                    x1={cx()}
                    y1={yFrom()}
                    x2={cx()}
                    y2={headY()}
                    stroke={PALETTE.ice}
                    stroke-width={9}
                    stroke-opacity={0.32}
                    stroke-linecap="round"
                  />
                  {/* Crisp violet beam */}
                  <line
                    x1={cx()}
                    y1={yFrom()}
                    x2={cx()}
                    y2={headY()}
                    stroke={PALETTE.slow}
                    stroke-width={3.8}
                    stroke-linecap="round"
                  />
                  {/* Bright ice core */}
                  <line
                    x1={cx()}
                    y1={yFrom()}
                    x2={cx()}
                    y2={headY()}
                    stroke={PALETTE.slab}
                    stroke-width={1.4}
                    stroke-linecap="round"
                  />
                  {/* Crystalline diamond burst at target edge */}
                  <Show when={beam().hit && burstT() > 0}>
                    <polygon
                      points={`${cx()},${yTo() - burstSize()} ${cx() + burstSize()},${yTo()} ${cx()},${yTo() + burstSize()} ${cx() - burstSize()},${yTo()}`}
                      fill={PALETTE.ice}
                      fill-opacity={0.28}
                      stroke={PALETTE.slow}
                      stroke-width={1.8}
                      opacity={burstOp()}
                    />
                  </Show>
                  <Show when={!beam().hit && burstT() > 0}>
                    <rect
                      x={cx() - 19}
                      y={BUS_HEIGHT / 2 - 8}
                      width={38}
                      height={16}
                      rx={3}
                      fill={PALETTE.slab}
                      stroke={PALETTE.ink3}
                      stroke-width={1.2}
                    />
                    <text
                      x={cx()}
                      y={BUS_HEIGHT / 2 + 0.5}
                      text-anchor="middle"
                      dominant-baseline="central"
                      fill={PALETTE.ink2}
                      font-family="var(--font-mono)"
                      font-size="9.5"
                      font-weight={700}
                    >
                      ❄⊘
                    </text>
                  </Show>
                </g>
              );
            }}
          </For>
        </Show>

        {/* Subtle Damage Impact Scorch Pips on Struck Front Edge during Impact Beat */}
        <Show when={isAnimating() && anyScorch()}>
          <For each={liveDamagePips()} keyed={(pip) => pip.id}>
            {(pip) => {
              const cx = () => columnCenterX(pip().column);
              const strikingRival = () => pip().sourceSide === "player";
              const edgeY = () => (strikingRival() ? 10 : BUS_HEIGHT - 10);
              return (
                <g opacity={scorchOpacity(pip().sourceSide)} pointer-events="none">
                  {/* Scorch bar right against the struck front edge */}
                  <line
                    x1={cx() - 18}
                    y1={strikingRival() ? 1.5 : BUS_HEIGHT - 1.5}
                    x2={cx() + 18}
                    y2={strikingRival() ? 1.5 : BUS_HEIGHT - 1.5}
                    stroke={PALETTE.dmg}
                    stroke-width={3}
                    stroke-linecap="round"
                  />
                  <rect
                    x={cx() - 16}
                    y={edgeY() - 8}
                    width={32}
                    height={16}
                    rx={3}
                    fill={PALETTE.dmg}
                  />
                  <text
                    x={cx()}
                    y={edgeY() + 0.5}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-sans)"
                    font-size="10.5"
                    font-weight={800}
                  >
                    {`−${pip().raw}`}
                  </text>
                </g>
              );
            }}
          </For>
        </Show>
      </svg>
    </div>
  );
}
