import { For, Match, Show, Switch } from "solid-js";
import { clamp01, dirAngleDeg, echoToneColors, orbColorProfile, PALETTE } from "../svgHelpers";
import type { MismatchSeam, OrbHeadingForecast } from "../svgHelpers";
import type { CellEcho } from "../uiTypes";
import { headingNotchColor, ORB_R } from "./pcbTypes";

export function OrbNode(props: {
  x: number;
  y: number;
  value: number;
  radius?: number;
  scale?: number;
  opacity?: number;
  headings?: readonly OrbHeadingForecast[] | null;
  forecastScrub?: boolean;
  counterRotateDeg?: number;
  layer?: "overpass" | "underpass";
  momentumStreak?: number;
  motionAngleDeg?: number;
  motionWakeAlpha?: number;
}) {
  const profile = () => orbColorProfile(props.value);
  const scale = () => props.scale ?? 1;
  const baseOpacity = () => props.opacity ?? 1;
  const contentOpacity = () => (props.forecastScrub ? 0.8 : 1);
  const r = () => props.radius ?? ORB_R;
  const compact = () => r() <= 16.5;
  const notchReach = () => (compact() ? 5.2 : 7.5);
  const notchHalf = () => (compact() ? 4.0 : 5.5);
  const streak = () => props.momentumStreak ?? 0;
  const showMomentum = () => streak() > 0 && r() >= 9.5;
  const compactBadge = () => r() < 13.5;
  const streakRimColor = () => (streak() >= 3 ? "#C2410C" : streak() === 2 ? "#EA580C" : PALETTE.momentum);
  const streakBadgeFill = () => (streak() >= 3 ? "#9A3412" : streak() === 2 ? "#C2410C" : PALETTE.momentum);
  const streakHaloFill = () =>
    streak() >= 3 ? "rgba(234, 88, 12, 0.24)" : streak() === 2 ? "rgba(234, 88, 12, 0.20)" : "rgba(234, 88, 12, 0.16)";
  const streakHaloR = () => r() + (streak() >= 3 ? 6.6 : streak() === 2 ? 5.2 : 4.2);
  const streakLabel = () => `»${streak()}`;
  const streakPillH = () => (compactBadge() ? 13 : 15);
  const streakPillW = () =>
    compactBadge()
      ? Math.max(17.5, streakLabel().length * 5.6 + 6.5)
      : Math.max(21, streakLabel().length * 6.5 + 8);
  const streakFontSize = () => (compactBadge() ? "8.2" : "9.5");
  const fontSize = () => {
    if (r() < 12) return props.value >= 10 ? "9.5" : "11";
    if (r() <= 13.5) return props.value >= 10 ? "10.5" : "12";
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

      {/* Dual-crossover overpass elevation shadow + crisp white halo lifting Lane A above the bridge */}
      <Show when={props.layer === "overpass"}>
        <circle cx={0} cy={2.6} r={r() + 0.8} fill="rgba(29, 28, 26, 0.28)" />
        <circle cx={0} cy={0} r={r() + 2.1} fill={PALETTE.slab} opacity={0.95} />
      </Show>

      {/* Dual-crossover underpass subtle recessed rim grounding Lane B inside the tunnel mouth */}
      <Show when={props.layer === "underpass"}>
        <circle cx={0} cy={0} r={r() + 1.8} fill="none" stroke="rgba(29, 28, 26, 0.28)" stroke-width={2} />
      </Show>

      <g opacity={contentOpacity()}>
        {/* Crisp 1–2 chevron copper speed wake + subtle slipstream afterimage when streaking orb is in motion */}
        <Show when={showMomentum() && props.motionAngleDeg != null && (props.motionWakeAlpha ?? 0) > 0.02}>
          {(() => {
            const wakeOp = () => clamp01(props.motionWakeAlpha ?? 0);
            const chev1X = () => -(r() + 4.5);
            const chev2X = () => -(r() + 10.2);
            const chevH1 = () => Math.max(4.4, r() * 0.36);
            const chevD1 = () => Math.max(3.4, r() * 0.27);
            const chevH2 = () => Math.max(3.6, r() * 0.29);
            const chevD2 = () => Math.max(2.8, r() * 0.22);
            return (
              <g transform={`rotate(${(props.motionAngleDeg ?? 0).toFixed(1)})`}>
                <circle
                  cx={-(r() * 0.36)}
                  cy={0}
                  r={r() * 0.88}
                  fill={streakHaloFill()}
                  opacity={wakeOp() * 0.85}
                />
                <polyline
                  points={`${(chev1X() - chevD1()).toFixed(1)},${(-chevH1()).toFixed(1)} ${chev1X().toFixed(1)},0 ${(chev1X() - chevD1()).toFixed(1)},${chevH1().toFixed(1)}`}
                  fill="none"
                  stroke={streak() >= 3 ? "#F59E0B" : streakRimColor()}
                  stroke-width={streak() >= 2 ? 2.4 : 2.0}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  opacity={wakeOp() * (streak() >= 2 ? 0.92 : 0.78)}
                />
                <Show when={streak() >= 2}>
                  <polyline
                    points={`${(chev2X() - chevD2()).toFixed(1)},${(-chevH2()).toFixed(1)} ${chev2X().toFixed(1)},0 ${(chev2X() - chevD2()).toFixed(1)},${chevH2().toFixed(1)}`}
                    fill="none"
                    stroke={streakRimColor()}
                    stroke-width={streak() >= 3 ? 2.1 : 1.75}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    opacity={wakeOp() * (streak() >= 3 ? 0.68 : 0.52)}
                  />
                </Show>
              </g>
            );
          })()}
        </Show>

        {/* Warm amber-copper halo + tiered copper speed rim: »1 dashed, »2 solid, »3+ bold double-stroke hot copper */}
        <Show when={showMomentum()}>
          <circle cx={0} cy={0} r={streakHaloR()} fill={streakHaloFill()} />
          <circle
            cx={0}
            cy={0}
            r={r() + (streak() >= 3 ? 2.7 : 2.9)}
            fill="none"
            stroke={streakRimColor()}
            stroke-width={streak() >= 3 ? 2.7 : streak() === 2 ? 2.5 : 2.1}
            stroke-dasharray={streak() === 1 ? "5.2 2.6" : undefined}
            stroke-linecap={streak() === 1 ? "round" : undefined}
            opacity={0.98}
          />
          <Show when={streak() >= 3}>
            <circle
              cx={0}
              cy={0}
              r={r() + 5.6}
              fill="none"
              stroke="#F59E0B"
              stroke-width={1.7}
              opacity={0.94}
            />
          </Show>
        </Show>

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
                        <line x1={r() + 3.5} y1={-8} x2={r() + 3.5} y2={8} stroke={PALETTE.slab} stroke-width={5.8} />
                        <line x1={r() + 3.5} y1={-8} x2={r() + 3.5} y2={8} stroke={PALETTE.sync} stroke-width={3.4} />
                        <circle cx={r() + 3.5} cy={0} r={2.5} fill="#F59E0B" stroke={PALETTE.slab} stroke-width={0.9} />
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

        {/* Crisp high-contrast Momentum streak pill tucked cleanly on NE diagonal rim (always visible down to r>=9.5) */}
        <Show when={showMomentum()}>
          <g
            transform={`translate(${(r() * 0.72).toFixed(1)}, ${(-r() * 0.74).toFixed(1)})${
              props.counterRotateDeg && Math.abs(props.counterRotateDeg) > 0.05
                ? ` rotate(${props.counterRotateDeg.toFixed(2)})`
                : ""
            }`}
          >
            <rect
              x={-streakPillW() / 2}
              y={-streakPillH() / 2}
              width={streakPillW()}
              height={streakPillH()}
              rx={streakPillH() / 2}
              fill={streakBadgeFill()}
              stroke={PALETTE.slab}
              stroke-width={compactBadge() ? 1.5 : 1.8}
            />
            <text
              x={0}
              y={0.4}
              text-anchor="middle"
              dominant-baseline="central"
              fill={streak() >= 3 ? "#FDE68A" : "#FFFFFF"}
              font-family="var(--font-mono)"
              font-size={streakFontSize()}
              font-weight={800}
              letter-spacing="-0.02em"
            >
              {streakLabel()}
            </text>
          </g>
        </Show>
      </g>
    </g>
  );
}

export function CornerChip(props: { x: number; y: number; align: "left" | "right"; chip: CellEcho; past?: boolean }) {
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

/**
 * Unified polarity-mismatch seam warning glyph rendered identically on placed boards (Layer 5.5)
 * and live placement ghosts (Layer 7):
 * - `out_out` (`▶ ✕ ◀`): opposing vermilion stub nozzles + bold vermilion seam bar + circular `✕` badge.
 * - `in_in` (`∪ ✕ ∩`): opposing blush socket arcs + amber-vermilion hatched bar + rounded diamond `✕` badge.
 */
export function MismatchSeamGlyph(props: { seam: MismatchSeam; opacity?: number }) {
  const angle = () => (props.seam.orientation === "vertical" ? 90 : 0);
  const op = () => props.opacity ?? 1;

  return (
    <g
      transform={`translate(${props.seam.x.toFixed(1)}, ${props.seam.y.toFixed(1)}) rotate(${angle()})`}
      opacity={op()}
      pointer-events="none"
    >
      <Show
        when={props.seam.kind === "out_out"}
        fallback={
          <g>
            {/* Facing tightened dead input socket rims (∪ ∩) flanking the gutter */}
            <path
              d="M -3.2,-9 A 7.6,7.6 0 0,0 -3.2,9"
              fill="#FCEAE7"
              stroke="#D9462F"
              stroke-width={2}
              stroke-linecap="round"
            />
            <path
              d="M 3.2,-9 A 7.6,7.6 0 0,1 3.2,9"
              fill="#FCEAE7"
              stroke="#D9462F"
              stroke-width={2}
              stroke-linecap="round"
            />
            {/* Warm vermilion-amber hatched conflict seam bar along the gutter */}
            <line
              x1={0}
              y1={-22}
              x2={0}
              y2={22}
              stroke={PALETTE.slab}
              stroke-width={6.2}
              stroke-linecap="round"
              opacity={0.94}
            />
            <line
              x1={0}
              y1={-21}
              x2={0}
              y2={21}
              stroke="#E68A1E"
              stroke-width={3.2}
              stroke-linecap="round"
            />
            <line
              x1={0}
              y1={-21}
              x2={0}
              y2={21}
              stroke="#D9462F"
              stroke-width={3.2}
              stroke-dasharray="4 4"
              stroke-linecap="butt"
            />
            {/* Crisp rounded-diamond warning badge with razor-sharp vermilion ✕ */}
            <rect
              x={-8.2}
              y={-8.2}
              width={16.4}
              height={16.4}
              rx={3}
              transform="rotate(45)"
              fill={PALETTE.slab}
            />
            <rect
              x={-6.8}
              y={-6.8}
              width={13.6}
              height={13.6}
              rx={2.5}
              transform="rotate(45)"
              fill="#FEF2F0"
              stroke="#D9462F"
              stroke-width={1.8}
            />
            <path
              d="M -3.2,-3.2 L 3.2,3.2 M 3.2,-3.2 L -3.2,3.2"
              fill="none"
              stroke="#D9462F"
              stroke-width={2.1}
              stroke-linecap="round"
            />
          </g>
        }
      >
        <g class={{ "pcb-mismatch-pulse": props.seam.powered }}>
          {/* Two tightened opposing vermilion output stubs (▶ ◀) pointing head-on into the conflict */}
          <polygon
            points="-13,-5.8 -6,-4.4 -3.2,-2.2 -3.2,2.2 -6,4.4 -13,5.8"
            fill={PALETTE.dmg}
            stroke={PALETTE.slab}
            stroke-width={1.1}
            stroke-linejoin="round"
          />
          <polygon
            points="13,-5.8 6,-4.4 3.2,-2.2 3.2,2.2 6,4.4 13,5.8"
            fill={PALETTE.dmg}
            stroke={PALETTE.slab}
            stroke-width={1.1}
            stroke-linejoin="round"
          />
          {/* Bold vermilion conflict seam bar across the gutter */}
          <line
            x1={0}
            y1={-23}
            x2={0}
            y2={23}
            stroke={PALETTE.slab}
            stroke-width={6.8}
            stroke-linecap="round"
            opacity={0.94}
          />
          <line
            x1={0}
            y1={-22}
            x2={0}
            y2={22}
            stroke={PALETTE.dmg}
            stroke-width={3.6}
            stroke-linecap="round"
          />
          {/* Subtle powered conflict halo ring */}
          <Show when={props.seam.powered}>
            <circle
              cx={0}
              cy={0}
              r={12}
              fill="none"
              stroke={PALETTE.dmg}
              stroke-width={1.8}
              opacity={0.45}
            />
          </Show>
          {/* Crisp circular vermilion ✕ warning badge (r = 8.5, white ✕) */}
          <circle cx={0} cy={0} r={10.3} fill={PALETTE.slab} />
          <circle cx={0} cy={0} r={8.5} fill={PALETTE.dmg} stroke="#9E2213" stroke-width={1.2} />
          <path
            d="M -3.5,-3.5 L 3.5,3.5 M 3.5,-3.5 L -3.5,3.5"
            fill="none"
            stroke="#FBFAF6"
            stroke-width={2.2}
            stroke-linecap="round"
          />
        </g>
      </Show>
    </g>
  );
}
