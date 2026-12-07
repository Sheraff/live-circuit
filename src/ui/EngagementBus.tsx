import { createMemo, For, Show } from "solid-js";
import type { PieceDefinition, PieceDefs, ScriptedChange, Side, TickEvent } from "../engine/types";
import {
  BOARD_PAD,
  BUS_HEIGHT,
  busViewBox,
  clamp01,
  columnCenterX,
  easeInOutQuad,
  easeOutCubic,
  lerp,
  orbColorProfile,
  PALETTE,
} from "./svgHelpers";
import { offensePhaseProgress } from "./uiTypes";
import type { EngagementBusProps, TickAnimationState } from "./uiTypes";
import { BEAM_TIMING } from "./pcb/pcbTypes";

interface CryoBeamItem {
  id: string;
  column: number;
  /** Direction this bus crossing travels (`sourceSide` → opposing side). */
  sourceSide: Side;
  /** Which offense phase owns this crossing (original shooter!). */
  phaseSide: Side;
  hit: boolean;
  duration: number;
  hitCount: number;
  stoppedByArmor: boolean;
  reflected: boolean;
  /** True for Beat-1 inbound legs that strike a Reflector on the opposing board. */
  isInboundToReflector?: boolean;
}

interface SiphonBeamItem {
  id: string;
  column: number;
  /** Direction the outbound beam travels across the bus (`beamFromSide` → opposite). */
  beamFromSide: Side;
  /** Which offense phase owns this crossing (original shooter!). */
  phaseSide: Side;
  hit: boolean;
  value: number;
  receiverSide: Side;
  stoppedByArmor: boolean;
  reflected: boolean;
  /** True for Beat-1 inbound legs that strike a Reflector on the opposing board. */
  isInboundToReflector?: boolean;
  /** True when a reflected Siphon bounce ends in a miss / Armor deflection (2-beat schedule). */
  isReflectedMiss?: boolean;
}

/**
 * Deduplicates piercing Cryo `slow_hit` / `slow_miss` / `beam_reflect` events to at most ONE beam per
 * `(sourceSide, column, reflected)` across the EngagementBus, keeping the maximum freeze duration.
 */
function collectCryoBeams(events: readonly TickEvent[], prefix: string): CryoBeamItem[] {
  const byKey = new Map<string, CryoBeamItem>();
  for (const ev of events) {
    if (ev.type === "beam_reflect" && ev.beamKind === "cryo") {
      // Inbound leg from original shooter to reflector's board (may already exist if front tiles froze!)
      const key = `${ev.sourceSide}:${ev.column}:d`;
      const existing = byKey.get(key);
      if (existing) {
        existing.isInboundToReflector = true;
      } else {
        byKey.set(key, {
          id: `${prefix}-${key}`,
          column: ev.column,
          sourceSide: ev.sourceSide,
          phaseSide: ev.sourceSide,
          hit: true,
          duration: 0,
          hitCount: 0,
          stoppedByArmor: false,
          reflected: false,
          isInboundToReflector: true,
        });
      }
    } else if (ev.type === "slow_hit") {
      const isRef = Boolean(ev.reflected);
      const phaseSide: Side = isRef ? ev.targetSide : ev.sourceSide;
      const key = `${ev.sourceSide}:${ev.targetX}:${isRef ? "r" : "d"}`;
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
          phaseSide,
          hit: true,
          duration: ev.duration,
          hitCount: 1,
          stoppedByArmor: Boolean(ev.stoppedByArmor),
          reflected: isRef,
        });
      }
    } else if (ev.type === "slow_miss") {
      const isRef = Boolean(ev.reflected);
      const phaseSide: Side = isRef ? ev.targetSide : ev.sourceSide;
      const key = `${ev.sourceSide}:${ev.column}:${isRef ? "r" : "d"}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          id: `${prefix}-${key}`,
          column: ev.column,
          sourceSide: ev.sourceSide,
          phaseSide,
          hit: false,
          duration: 0,
          hitCount: 0,
          stoppedByArmor: false,
          reflected: isRef,
        });
      }
    }
  }
  return Array.from(byKey.values());
}

/** Collects Siphon tractor beams crossing EngagementBus (direct outbound + reflected bounce legs). */
function collectSiphonBeams(events: readonly TickEvent[], prefix: string): SiphonBeamItem[] {
  const byKey = new Map<string, SiphonBeamItem>();
  for (const ev of events) {
    if (ev.type === "beam_reflect" && ev.beamKind === "siphon") {
      // Inbound leg from original shooter to reflector's board
      const key = `${ev.sourceSide}:${ev.column}:d`;
      const existing = byKey.get(key);
      if (existing) {
        existing.isInboundToReflector = true;
      } else {
        byKey.set(key, {
          id: `${prefix}-sp-${key}`,
          column: ev.column,
          beamFromSide: ev.sourceSide,
          phaseSide: ev.sourceSide,
          hit: false,
          value: 0,
          receiverSide: ev.sourceSide,
          stoppedByArmor: false,
          reflected: false,
          isInboundToReflector: true,
        });
      }
    } else if (ev.type === "siphon_tap") {
      const isRef = Boolean(ev.reflected);
      const beamFromSide: Side = isRef ? ev.receiverSide : ev.sourceSide;
      const key = `${beamFromSide}:${ev.column}:${isRef ? "r" : "d"}`;
      byKey.set(key, {
        id: `${prefix}-sp-${key}`,
        column: ev.column,
        beamFromSide,
        phaseSide: ev.sourceSide,
        hit: true,
        value: ev.value,
        receiverSide: ev.receiverSide,
        stoppedByArmor: false,
        reflected: isRef,
        isReflectedMiss: false,
      });
      if (isRef) {
        const inbound = byKey.get(`${ev.sourceSide}:${ev.column}:d`);
        if (inbound) inbound.isReflectedMiss = false;
      }
    } else if (ev.type === "siphon_miss") {
      const isRef = Boolean(ev.reflected);
      const beamFromSide: Side = isRef ? (ev.sourceSide === "player" ? "enemy" : "player") : ev.sourceSide;
      const key = `${beamFromSide}:${ev.column}:${isRef ? "r" : "d"}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          id: `${prefix}-sp-${key}`,
          column: ev.column,
          beamFromSide,
          phaseSide: ev.sourceSide,
          hit: false,
          value: 0,
          receiverSide: beamFromSide,
          stoppedByArmor: Boolean(ev.stoppedByArmor),
          reflected: isRef,
          isReflectedMiss: isRef,
        });
      }
      if (isRef) {
        const inbound = byKey.get(`${ev.sourceSide}:${ev.column}:d`);
        if (inbound && inbound.isReflectedMiss === undefined) inbound.isReflectedMiss = true;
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

  const forecastSiphonBeams = createMemo<SiphonBeamItem[]>(() => {
    const tick = props.nextTickPreview;
    if (!tick) return [];
    return collectSiphonBeams(tick.events, "fs");
  });

  const liveSiphonBeams = createMemo<SiphonBeamItem[]>(() => {
    const anim = props.animation;
    if (!anim) return [];
    return collectSiphonBeams(anim.events, "ls");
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

  // Cryo frost lance sweeps smoothly across EngagementBus (direct, inbound-to-reflector & reflected bounce legs)
  const beamSweepT = (beam: CryoBeamItem) => {
    const t = offenseRawT(beam.phaseSide);
    const rc = BEAM_TIMING.reflectedCryo;
    const nc = BEAM_TIMING.normalCryo;
    if (beam.reflected) {
      return easeOutCubic(clamp01((t - rc.busBounceStart) / rc.busBounceSweepDur));
    }
    if (beam.isInboundToReflector) {
      return easeOutCubic(clamp01((t - rc.busInStart) / rc.busInSweepDur));
    }
    return easeOutCubic(clamp01((t - nc.busStart) / nc.busSweepDur));
  };
  const impactBurstT = (beam: CryoBeamItem) => {
    const t = offenseRawT(beam.phaseSide);
    const rc = BEAM_TIMING.reflectedCryo;
    const nc = BEAM_TIMING.normalCryo;
    if (beam.reflected) {
      return clamp01((t - rc.busBounceBurstStart) / (1 - rc.busBounceBurstStart));
    }
    if (beam.isInboundToReflector) {
      return beam.hitCount > 0 ? clamp01((t - 0.2) / 0.26) : 0;
    }
    return clamp01((t - nc.busBurstStart) / (1 - nc.busBurstStart));
  };
  const beamOpacity = (beam: CryoBeamItem) => {
    const t = offenseRawT(beam.phaseSide);
    const rc = BEAM_TIMING.reflectedCryo;
    const nc = BEAM_TIMING.normalCryo;
    if (beam.reflected) {
      if (t < rc.busBounceStart || t >= 1) return 0;
      if (t < rc.busBounceStart + 0.03) return clamp01((t - rc.busBounceStart) / 0.03);
      if (t > rc.bounceFadeStart) return clamp01((1 - t) / (1 - rc.bounceFadeStart));
      return 1;
    }
    if (beam.isInboundToReflector) {
      if (t < rc.busInStart || t >= rc.inboundFadeEnd) return 0;
      if (t < rc.busInStart + 0.03) return clamp01((t - rc.busInStart) / 0.03);
      if (t > rc.inboundFadeStart) {
        return clamp01((rc.inboundFadeEnd - t) / (rc.inboundFadeEnd - rc.inboundFadeStart));
      }
      return 1;
    }
    if (t < nc.busStart || t >= 1) return 0;
    if (t < nc.busStart + 0.06) return clamp01((t - nc.busStart) / 0.06);
    if (t > nc.fadeStart) return clamp01((1 - t) / (1 - nc.fadeStart));
    return 1;
  };
  // Siphon tractor beam sweeps across EngagementBus (+ returning stolen orb pull-back!)
  const siphonSweepT = (beam: SiphonBeamItem) => {
    const t = offenseRawT(beam.phaseSide);
    const rst = BEAM_TIMING.reflectedSiphonTap;
    const rsm = BEAM_TIMING.reflectedSiphonMiss;
    const ns = BEAM_TIMING.normalSiphon;
    if (beam.reflected) {
      const st = beam.isReflectedMiss ? rsm : rst;
      return easeOutCubic(clamp01((t - st.busBounceStart) / st.busBounceSweepDur));
    }
    if (beam.isInboundToReflector) {
      const st = beam.isReflectedMiss ? rsm : rst;
      return easeOutCubic(clamp01((t - st.busInStart) / st.busInSweepDur));
    }
    return easeOutCubic(clamp01((t - ns.busStart) / ns.busSweepDur));
  };
  const siphonOpacity = (beam: SiphonBeamItem) => {
    const t = offenseRawT(beam.phaseSide);
    const rst = BEAM_TIMING.reflectedSiphonTap;
    const rsm = BEAM_TIMING.reflectedSiphonMiss;
    const ns = BEAM_TIMING.normalSiphon;
    if (beam.reflected) {
      const st = beam.isReflectedMiss ? rsm : rst;
      const fadeStart = beam.isReflectedMiss ? rsm.bounceFadeStart : rst.busBounceFadeStart;
      if (t < st.busBounceStart || t >= 1) return 0;
      if (t < st.busBounceStart + 0.03) return clamp01((t - st.busBounceStart) / 0.03);
      if (t > fadeStart) return clamp01((1 - t) / (1 - fadeStart));
      return 1;
    }
    if (beam.isInboundToReflector) {
      const st = beam.isReflectedMiss ? rsm : rst;
      if (t < st.busInStart || t >= st.inboundFadeEnd) return 0;
      if (t < st.busInStart + 0.03) return clamp01((t - st.busInStart) / 0.03);
      if (t > st.inboundFadeStart) {
        return clamp01((st.inboundFadeEnd - t) / (st.inboundFadeEnd - st.inboundFadeStart));
      }
      return 1;
    }
    const fadeStart = beam.hit ? ns.busFadeStart : ns.missFadeStart;
    if (t < ns.busStart || t >= 1) return 0;
    if (t < ns.busStart + 0.04) return clamp01((t - ns.busStart) / 0.04);
    if (t > fadeStart) return clamp01((1 - t) / (1 - fadeStart));
    return 1;
  };
  const siphonOrbPullT = (beam: SiphonBeamItem): number => {
    if (!beam.hit) return -1;
    const t = offenseRawT(beam.phaseSide);
    const rst = BEAM_TIMING.reflectedSiphonTap;
    const ns = BEAM_TIMING.normalSiphon;
    if (beam.reflected) {
      if (t < rst.orbBusStart || t > rst.orbBusEnd) return -1;
      return easeInOutQuad(clamp01((t - rst.orbBusStart) / (rst.orbBusEnd - rst.orbBusStart)));
    }
    if (t < ns.orbBusStart || t > ns.orbBusEnd) return -1;
    return easeInOutQuad(clamp01((t - ns.orbBusStart) / (ns.orbBusEnd - ns.orbBusStart)));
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
  const anyBeam = () => liveCryoBeams().some((b) => beamOpacity(b) > 0.01);
  const anySiphonBeam = () => liveSiphonBeams().some((b) => siphonOpacity(b) > 0.01);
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
            const isHovered = () => (props.highlightColumn ?? props.hoveredColumn) === col();
            const isHighlighted = () => Boolean(props.highlightedColumns?.has(col()));
            const active = () => isHovered() || isHighlighted();
            const tickColor = () =>
              isHighlighted() ? PALETTE.slow : isHovered() ? "#0284C7" : PALETTE.matMark;
            return (
              <g>
                {/* Top & bottom ruler marks facing rival and player boards */}
                <line
                  x1={cx()}
                  y1={2}
                  x2={cx()}
                  y2={8}
                  stroke={tickColor()}
                  stroke-width={active() ? 2.1 : 1.3}
                  stroke-linecap="round"
                />
                <line
                  x1={cx()}
                  y1={BUS_HEIGHT - 8}
                  x2={cx()}
                  y2={BUS_HEIGHT - 2}
                  stroke={tickColor()}
                  stroke-width={active() ? 2.1 : 1.3}
                  stroke-linecap="round"
                />

                {/* Paper mask behind column label */}
                <rect
                  x={cx() - 15}
                  y={BUS_HEIGHT / 2 - 8}
                  width={30}
                  height={16}
                  rx={3}
                  fill={isHighlighted() ? "#EFEAFB" : isHovered() ? "#E0F2FE" : PALETTE.paper}
                  stroke={isHighlighted() ? PALETTE.slow : isHovered() ? "#0284C7" : "none"}
                  stroke-width={active() ? 1.15 : 0}
                />
                <text
                  x={cx()}
                  y={BUS_HEIGHT / 2 + 0.5}
                  text-anchor="middle"
                  dominant-baseline="central"
                  fill={isHighlighted() ? PALETTE.slow : isHovered() ? "#0369A1" : PALETTE.ink3}
                  font-family="var(--font-mono)"
                  font-size="10"
                  font-weight={active() ? 800 : 700}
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
              const strokeCol = () =>
                beam().reflected ? PALETTE.reflector : beam().hit ? PALETTE.slow : PALETTE.ink3;
              const badgeText = () =>
                beam().reflected
                  ? beam().hit
                    ? `⇄❄${beam().duration}`
                    : "⇄❄⊘"
                  : beam().hit
                    ? beam().duration > 0
                      ? `❄${beam().duration}`
                      : "❄⇄"
                    : "❄⊘";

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
                    x={cx() - (beam().reflected ? 23 : 20)}
                    y={BUS_HEIGHT / 2 - 8.5}
                    width={beam().reflected ? 46 : 40}
                    height={17}
                    rx={3}
                    fill={beam().reflected ? "#ECFEFF" : beam().hit ? "#EFEAFB" : PALETTE.surface}
                    stroke={strokeCol()}
                    stroke-width={1.3}
                  />
                  <text
                    x={cx()}
                    y={BUS_HEIGHT / 2 + 0.5}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={beam().reflected ? PALETTE.reflector : beam().hit ? PALETTE.slow : PALETTE.ink2}
                    font-family="var(--font-mono)"
                    font-size="9.2"
                    font-weight={700}
                  >
                    {badgeText()}
                  </text>
                </g>
              );
            }}
          </For>

          {/* Forecasted Siphon Tractor Beams */}
          <For each={forecastSiphonBeams()} keyed={(b) => b.id}>
            {(beam) => {
              // Skip redundant inbound leg if the reflected bounce leg already renders the outcome on the same column
              const hasReflectedSibling = () =>
                !beam().reflected &&
                forecastSiphonBeams().some((other) => other.reflected && other.column === beam().column);
              const cx = () => columnCenterX(beam().column);
              const pullUp = () => beam().receiverSide === "enemy";
              const yStart = () => (pullUp() ? BUS_HEIGHT - 1 : 1);
              const yEnd = () => (pullUp() ? 3 : BUS_HEIGHT - 3);
              const dirSign = () => (pullUp() ? -1 : 1);
              const strokeCol = () => (beam().hit ? PALETTE.siphon : PALETTE.ink3);
              const badgeText = () =>
                beam().hit
                  ? beam().reflected
                    ? `⇄⤒${beam().value}`
                    : `⤒${beam().value}`
                  : beam().stoppedByArmor
                    ? "🛡⤒"
                    : "⤒⊘";

              return (
                <Show when={!hasReflectedSibling()}>
                  <g pointer-events="none">
                    <line
                      x1={cx()}
                      y1={yStart()}
                      x2={cx()}
                      y2={yEnd()}
                      stroke={strokeCol()}
                      stroke-width={beam().hit ? 2.6 : 1.8}
                      stroke-dasharray={beam().hit ? "5 3" : "2.5 3.5"}
                      stroke-linecap="round"
                      class="pcb-cryo-ghost"
                    />
                    <polygon
                      points={`${cx()},${yEnd()} ${cx() - 4.5},${yEnd() - dirSign() * 6} ${cx() + 4.5},${yEnd() - dirSign() * 6}`}
                      fill={strokeCol()}
                    />
                    <rect
                      x={cx() - (beam().reflected ? 23 : 20)}
                      y={BUS_HEIGHT / 2 - 8.5}
                      width={beam().reflected ? 46 : 40}
                      height={17}
                      rx={3}
                      fill={beam().hit ? "#FAE8FF" : PALETTE.surface}
                      stroke={strokeCol()}
                      stroke-width={1.3}
                    />
                    <text
                      x={cx()}
                      y={BUS_HEIGHT / 2 + 0.5}
                      text-anchor="middle"
                      dominant-baseline="central"
                      fill={beam().hit ? PALETTE.siphon : PALETTE.ink2}
                      font-family="var(--font-mono)"
                      font-size="9.2"
                      font-weight={700}
                    >
                      {badgeText()}
                    </text>
                  </g>
                </Show>
              );
            }}
          </For>
        </Show>

        {/* Live Animated Cryo Column Beams (Direct + Reflected Return Leg) */}
        <Show when={isAnimating() && anyBeam()}>
          <For each={liveCryoBeams()} keyed={(b) => b.id}>
            {(beam) => {
              const cx = () => columnCenterX(beam().column);
              const goingUp = () => beam().sourceSide === "player";
              const yFrom = () => (goingUp() ? BUS_HEIGHT : 0);
              const yTo = () => (goingUp() ? 0 : BUS_HEIGHT);
              const op = () => beamOpacity(beam());
              const headY = () => lerp(yFrom(), yTo(), beamSweepT(beam()));
              const burstT = () => impactBurstT(beam());
              const burstSize = () => 5 + burstT() * 11;
              const burstOp = () => (1 - burstT()) * 0.95;

              return (
                <Show when={op() > 0.01}>
                  <g opacity={op()} pointer-events="none">
                    {/* Soft violet-ice (or optical cyan on reflected leg!) halo */}
                    <line
                      x1={cx()}
                      y1={yFrom()}
                      x2={cx()}
                      y2={headY()}
                      stroke={beam().reflected ? "#67E8F9" : PALETTE.ice}
                      stroke-width={beam().reflected ? 10 : 9}
                      stroke-opacity={0.36}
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
                        fill={beam().reflected ? "#A5F3FC" : PALETTE.ice}
                        fill-opacity={0.32}
                        stroke={beam().reflected ? PALETTE.reflector : PALETTE.slow}
                        stroke-width={1.8}
                        opacity={burstOp()}
                      />
                    </Show>
                  </g>
                </Show>
              );
            }}
          </For>
        </Show>

        {/* Live Animated Siphon Tractor Beams + Returning Stolen Orb Crossing the Divider */}
        <Show when={isAnimating() && anySiphonBeam()}>
          <For each={liveSiphonBeams()} keyed={(b) => b.id}>
            {(beam) => {
              const cx = () => columnCenterX(beam().column);
              const goingUp = () => beam().beamFromSide === "player";
              const yFrom = () => (goingUp() ? BUS_HEIGHT : 0);
              const yTo = () => (goingUp() ? 0 : BUS_HEIGHT);
              const op = () => siphonOpacity(beam());
              const headY = () => lerp(yFrom(), yTo(), siphonSweepT(beam()));
              const orbT = () => siphonOrbPullT(beam());
              const orbY = () => lerp(yTo(), yFrom(), orbT());
              const orbProf = () => orbColorProfile(beam().value || 1);

              return (
                <Show when={op() > 0.01}>
                  <g opacity={op()} pointer-events="none">
                    {/* Soft electric-magenta tractor halo */}
                    <line
                      x1={cx()}
                      y1={yFrom()}
                      x2={cx()}
                      y2={headY()}
                      stroke={beam().reflected ? "#67E8F9" : "#E879F9"}
                      stroke-width={10.5}
                      stroke-opacity={0.34}
                      stroke-linecap="round"
                    />
                    {/* Crisp electric-magenta tractor lance */}
                    <line
                      x1={cx()}
                      y1={yFrom()}
                      x2={cx()}
                      y2={headY()}
                      stroke={PALETTE.siphon}
                      stroke-width={3.8}
                      stroke-dasharray="7 4"
                      stroke-linecap="round"
                    />
                    {/* Bright core filament */}
                    <line
                      x1={cx()}
                      y1={yFrom()}
                      x2={cx()}
                      y2={headY()}
                      stroke="#F5D0FE"
                      stroke-width={1.5}
                      stroke-linecap="round"
                    />
                    {/* Stolen orb visibly riding the tractor beam back across the divider! */}
                    <Show when={orbT() >= 0}>
                      <g transform={`translate(${cx().toFixed(1)}, ${orbY().toFixed(1)})`}>
                        <circle
                          cx={0}
                          cy={0}
                          r={15}
                          fill={beam().reflected ? "#67E8F9" : "#E879F9"}
                          fill-opacity={beam().reflected ? 0.36 : 0.38}
                        />
                        <circle
                          cx={0}
                          cy={0}
                          r={11.2}
                          fill={orbProf().fill}
                          stroke={PALETTE.siphon}
                          stroke-width={2}
                        />
                        <text
                          x={0}
                          y={0.6}
                          text-anchor="middle"
                          dominant-baseline="central"
                          fill={orbProf().text}
                          font-family="var(--font-sans)"
                          font-size={beam().value >= 10 ? "9.5" : "11"}
                          font-weight={800}
                        >
                          {beam().value}
                        </text>
                      </g>
                    </Show>
                  </g>
                </Show>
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
