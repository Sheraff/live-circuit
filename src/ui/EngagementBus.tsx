import { createMemo, For, Show } from "solid-js";
import type { PieceDefinition, PieceDefs, ScriptedChange, Side, TickEvent } from "../engine/types";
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
import { offensePhaseProgress } from "./uiTypes";
import type { EngagementBusProps, TickAnimationState } from "./uiTypes";

interface CryoBeamItem {
  id: string;
  column: number;
  sourceSide: Side;
  hit: boolean;
  duration: number;
  hitCount: number;
  stoppedByArmor: boolean;
}

/**
 * Deduplicates piercing Cryo `slow_hit` / `slow_miss` events to at most ONE beam per
 * `(sourceSide, column)` across the EngagementBus, keeping the maximum freeze duration.
 */
function collectCryoBeams(events: readonly TickEvent[], prefix: string): CryoBeamItem[] {
  const byKey = new Map<string, CryoBeamItem>();
  for (const ev of events) {
    if (ev.type === "slow_hit") {
      const key = `${ev.sourceSide}:${ev.targetX}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.hit = true;
        existing.duration = Math.max(existing.duration, ev.duration);
        existing.hitCount += 1;
        if (ev.stoppedByArmor) existing.stoppedByArmor = true;
      } else {
        byKey.set(key, {
          id: `${prefix}-${key}`,
          column: ev.targetX,
          sourceSide: ev.sourceSide,
          hit: true,
          duration: ev.duration,
          hitCount: 1,
          stoppedByArmor: Boolean(ev.stoppedByArmor),
        });
      }
    } else if (ev.type === "slow_miss") {
      const key = `${ev.sourceSide}:${ev.column}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          id: `${prefix}-${key}`,
          column: ev.column,
          sourceSide: ev.sourceSide,
          hit: false,
          duration: 0,
          hitCount: 0,
          stoppedByArmor: false,
        });
      }
    }
  }
  return Array.from(byKey.values());
}

interface DamageBeamItem {
  id: string;
  column: number;
  sourceSide: Side;
  raw: number;
}

interface ShiftBannerInfo {
  icon: string;
  headline: string;
  opacity: number;
}

function pickPrimaryPlacedDef(changes: readonly ScriptedChange[], pieceDefs?: PieceDefs): PieceDefinition | null {
  if (!pieceDefs) return null;
  let fallback: PieceDefinition | null = null;
  for (const ch of changes) {
    if (ch.kind !== "place") continue;
    const def = pieceDefs[ch.defId];
    if (!def) continue;
    if (!fallback) fallback = def;
    const isPlain =
      def.cells.length === 1 && (def.cells[0].kind === "conduit" || def.cells[0].kind === "damage_sink");
    if (!isPlain) return def;
  }
  return fallback;
}

function formatShiftHeadline(
  announcement: string,
  changes: readonly ScriptedChange[],
  pieceDefs?: PieceDefs,
): string {
  const clean = announcement.trim();

  // 1. Classic ALL-CAPS colon header (e.g. "METRONOME OVERCLOCK: Left rail boosted")
  const capsColon = /^([A-Z0-9][A-Z0-9\s\-]{2,28}):/.exec(clean);
  if (capsColon) {
    return capsColon[1].trim();
  }

  // 2. Placed / upgraded hardware (e.g. "RESONATOR ONLINE", "BOOSTER COIL ONLINE")
  const placedDef = pickPrimaryPlacedDef(changes, pieceDefs);
  if (placedDef) {
    return `${placedDef.name.toUpperCase()} ONLINE`;
  }

  // 3. Rotated / flipped hardware
  const rotChange = changes.find((c): c is Extract<ScriptedChange, { kind: "rotate" }> => c.kind === "rotate");
  if (rotChange) {
    const isFlip = Boolean(rotChange.fromFlipped) !== Boolean(rotChange.toFlipped);
    const dashParts = clean.split(/[—–]/);
    if (dashParts.length >= 2) {
      const rhs = dashParts[dashParts.length - 1].replace(/[!.]+$/, "").trim();
      if (rhs.length > 0 && rhs.length <= 30) {
        return rhs.toUpperCase();
      }
    }
    const def = pieceDefs?.[rotChange.defId];
    if (def) {
      return `${def.name.toUpperCase()} ${isFlip ? "FLIPPED" : "ROTATED"}`;
    }
    return isFlip ? "CIRCUIT FLIPPED" : "CIRCUIT ROTATED";
  }

  // 4. Concise fallback from announcement text
  if (clean.length > 0) {
    const stripped = clean.replace(/[!.]+$/, "").trim();
    return (stripped.length > 34 ? `${stripped.slice(0, 33).trimEnd()}…` : stripped).toUpperCase();
  }

  return "BOARD REWIRED";
}

function buildShiftBanner(anim: TickAnimationState | null | undefined, pieceDefs?: PieceDefs): ShiftBannerInfo | null {
  if (!anim || !anim.hasShift || anim.phase !== "shift") return null;
  const changes = anim.scriptedChanges ?? [];
  let icon = "⇄";
  if (changes.some((c) => c.kind === "rotate" && Boolean(c.fromFlipped) !== Boolean(c.toFlipped))) {
    icon = "⇄";
  } else if (changes.some((c) => c.kind === "rotate")) {
    icon = "↻";
  } else if (changes.some((c) => c.kind === "place")) {
    icon = "＋";
  } else if (changes.some((c) => c.kind === "remove")) {
    icon = "−";
  }

  let announcement = "";
  for (const ev of anim.events) {
    if (ev.type === "script_event" && ev.announcement.trim().length > 0) {
      announcement = ev.announcement;
      break;
    }
  }

  const sp = clamp01(anim.phaseProgress);
  const fadeIn = clamp01(sp / 0.07);
  const fadeOut = sp > 0.9 ? clamp01((1 - sp) / 0.1) : 1;
  const opacity = fadeIn * fadeOut;

  return {
    icon,
    headline: formatShiftHeadline(announcement, changes, pieceDefs),
    opacity,
  };
}

export function EngagementBus(props: EngagementBusProps & { pieceDefs?: PieceDefs }) {
  const cols = () => Math.max(1, props.width || 5);
  const colIndices = createMemo(() => Array.from({ length: cols() }, (_, i) => i));
  const vb = createMemo(() => busViewBox(cols()));

  const forecastCryoBeams = createMemo<CryoBeamItem[]>(() => {
    const tick = props.nextTickPreview;
    if (!tick) return [];
    return collectCryoBeams(tick.events, "fc");
  });

  const liveCryoBeams = createMemo<CryoBeamItem[]>(() => {
    const anim = props.animation;
    if (!anim) return [];
    return collectCryoBeams(anim.events, "lc");
  });

  const liveDamageBeams = createMemo<DamageBeamItem[]>(() => {
    const anim = props.animation;
    if (!anim) return [];
    const out: DamageBeamItem[] = [];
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
   * Normalized `[0, 1]` progress of `source`'s offensive firing beat (`-1` outside that beat).
   * - `Sync` (`!staggered`): both sides fire together during `"offense_player"`.
   * - `Stag` (`staggered`): player fires during `"offense_player"`, rival fires during `"offense_rival"`.
   */
  const offenseRawT = (source: Side) => offensePhaseProgress(props.animation, source);

  // Cryo frost lance sweeps smoothly across EngagementBus right after leaving the firing Cryo Rail
  const beamSweepT = (source: Side) => easeOutCubic(clamp01((offenseRawT(source) - 0.14) / 0.22));
  const impactBurstT = (source: Side) => clamp01((offenseRawT(source) - 0.34) / 0.66);
  const beamOpacity = (source: Side) => {
    const t = offenseRawT(source);
    if (t < 0.14 || t >= 1) return 0;
    if (t < 0.2) return clamp01((t - 0.14) / 0.06);
    if (t > 0.78) return clamp01((1 - t) / 0.22);
    return 1;
  };
  // Continuous crimson railgun beam sweeps smoothly across EngagementBus right after leaving the firing Rail Cannon
  const dmgSweepT = (source: Side) => easeOutCubic(clamp01((offenseRawT(source) - 0.14) / 0.18));
  const dmgBeamOpacity = (source: Side) => {
    const t = offenseRawT(source);
    if (t < 0.14 || t >= 1) return 0;
    if (t < 0.19) return clamp01((t - 0.14) / 0.05);
    if (t > 0.78) return clamp01((1 - t) / 0.22);
    return 1;
  };
  const anyBeam = () => beamOpacity("player") > 0 || beamOpacity("enemy") > 0;
  const anyDmgBeam = () => dmgBeamOpacity("player") > 0 || dmgBeamOpacity("enemy") > 0;
  const shiftBanner = createMemo(() => buildShiftBanner(props.animation, props.pieceDefs));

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

        {/* Active Rival Shift schematic rail glow spanning the bus centerline */}
        <Show when={shiftBanner()}>
          {(banner) => (
            <g opacity={banner().opacity} pointer-events="none">
              <line
                x1={BOARD_PAD}
                y1={BUS_HEIGHT / 2}
                x2={vb().width - BOARD_PAD}
                y2={BUS_HEIGHT / 2}
                stroke="#F59E0B"
                stroke-width={6}
                stroke-opacity={0.28}
                stroke-linecap="round"
              />
              <line
                x1={BOARD_PAD}
                y1={BUS_HEIGHT / 2}
                x2={vb().width - BOARD_PAD}
                y2={BUS_HEIGHT / 2}
                stroke={PALETTE.slow}
                stroke-width={2.2}
                stroke-linecap="round"
              />
            </g>
          )}
        </Show>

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
                  {/* Crystalline diamond burst at target edge (hits only — misses sail cleanly past!) */}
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
                </g>
              );
            }}
          </For>
        </Show>

        {/* Live Continuous Vermilion Railgun Beams crossing EngagementBus into Opponent's Shield Barrier */}
        <Show when={isAnimating() && anyDmgBeam()}>
          <For each={liveDamageBeams()} keyed={(beam) => beam.id}>
            {(beam) => {
              const cx = () => columnCenterX(beam().column);
              const goingUp = () => beam().sourceSide === "player";
              const yFrom = () => (goingUp() ? BUS_HEIGHT : 0);
              const yTo = () => (goingUp() ? 0 : BUS_HEIGHT);
              const headY = () => lerp(yFrom(), yTo(), dmgSweepT(beam().sourceSide));
              return (
                <g opacity={dmgBeamOpacity(beam().sourceSide)} pointer-events="none">
                  {/* Outer vermilion railgun glow */}
                  <line
                    x1={cx()}
                    y1={yFrom()}
                    x2={cx()}
                    y2={headY()}
                    stroke={PALETTE.dmg}
                    stroke-width={10}
                    stroke-opacity={0.28}
                    stroke-linecap="round"
                  />
                  {/* Crisp crimson core lance */}
                  <line
                    x1={cx()}
                    y1={yFrom()}
                    x2={cx()}
                    y2={headY()}
                    stroke={PALETTE.dmg}
                    stroke-width={4.2}
                    stroke-linecap="round"
                  />
                  {/* White-hot center filament */}
                  <line
                    x1={cx()}
                    y1={yFrom()}
                    x2={cx()}
                    y2={headY()}
                    stroke={PALETTE.slab}
                    stroke-width={1.6}
                    stroke-linecap="round"
                  />
                </g>
              );
            }}
          </For>
        </Show>
      </svg>

      {/* Center-gap Braun Schematic Shift Alert Banner (zero layout shift!) */}
      <Show when={shiftBanner()}>
        {(banner) => (
          <div
            class="bus-shift-banner-wrap"
            style={{ opacity: String(banner().opacity) }}
            role="status"
            aria-live="polite"
          >
            <div class="bus-shift-banner">
              <span class="bus-shift-led" aria-hidden="true" />
              <span class="bus-shift-icon" aria-hidden="true">
                {banner().icon}
              </span>
              <span class="bus-shift-tag">RIVAL SHIFT</span>
              <span class="bus-shift-sep" aria-hidden="true">
                ·
              </span>
              <span class="bus-shift-text">{banner().headline}</span>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
}
