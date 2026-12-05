import { For, Match, Show, Switch } from "solid-js";
import { DIR_DELTA } from "../../engine/geometry";
import {
  BOARD_PAD,
  buildEnergyBoltPath,
  buildStandingWavePath,
  clamp01,
  dirAngleDeg,
  easeInOutQuad,
  easeOutCubic,
  lerp,
  PALETTE,
  quadBezierPoint,
} from "../svgHelpers";
import {
  buildCircularArcPath,
  CARDINAL_ANGLES,
  CHAMBER_R,
  CLASH_DART_DEGS,
  CLASH_LIGHTNING_DEGS,
  CLASH_SHARD_ANGLES,
  OVERFLOW_DROPLET_DELAYS,
} from "./pcbTypes";
import type {
  BeatFxItem,
  ClashBurstItem,
  FlowSplitFxItem,
  ReactiveArcFxItem,
  ResonatorWaveFxItem,
} from "./pcbTypes";

export interface PcbBeatFxLayerProps {
  vb: { width: number; height: number; viewBox: string };
  flowSplitFx: readonly FlowSplitFxItem[];
  beatFxItems: readonly BeatFxItem[];
  clashBursts: readonly ClashBurstItem[];
  reactiveArcFx: readonly ReactiveArcFxItem[];
  resonatorWaveFx: readonly ResonatorWaveFxItem[];
}

export function PcbBeatFxLayer(props: PcbBeatFxLayerProps) {
  const vb = () => props.vb;
  const flowSplitFx = () => props.flowSplitFx;
  const beatFxItems = () => props.beatFxItems;
  const clashBursts = () => props.clashBursts;
  const reactiveArcFx = () => props.reactiveArcFx;
  const resonatorWaveFx = () => props.resonatorWaveFx;

  return (
    <>
      {/* Flow — Enhanced Splitter Diverging Wedge-Cleave Arcs & Prism Burst */}
      <Show when={flowSplitFx().length > 0}>
        <g pointer-events="none">
          <For each={flowSplitFx()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const fade = () => 1 - easeOutCubic(t());
              const dirs = () => [fx().primaryDir, fx().secondaryDir] as const;
              const reach = () => lerp(14, 44, easeOutCubic(t()));
              const prismSize = () => lerp(11, 26, easeOutCubic(t()));
              return (
                <g opacity={fade()}>
                  {/* Amber-violet center cleave shock diamond */}
                  <polygon
                    points={`${fx().x},${fx().y - prismSize()} ${fx().x + prismSize()},${fx().y} ${fx().x},${fx().y + prismSize()} ${fx().x - prismSize()},${fx().y}`}
                    fill={PALETTE.orb}
                    fill-opacity={0.25}
                    stroke={PALETTE.slow}
                    stroke-width={2.4}
                    stroke-linejoin="round"
                  />
                  {/* Diverging wedge-cleave arcs + directional chevron wakes toward BOTH outputs */}
                  <For each={dirs()} keyed={(d) => d}>
                    {(dir) => {
                      const angle = () => dirAngleDeg(dir());
                      const rOut = () => reach();
                      const arcR = () => lerp(15, 36, easeOutCubic(t()));
                      return (
                        <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${angle()})`}>
                          {/* Curved wedge-cleave arc fanning symmetrically across output */}
                          <path
                            d={`M ${(arcR() * 0.55).toFixed(1)},${(-arcR() * 0.62).toFixed(1)} Q ${(arcR() * 1.12).toFixed(1)},0 ${(arcR() * 0.55).toFixed(1)},${(arcR() * 0.62).toFixed(1)}`}
                            fill="none"
                            stroke={PALETTE.slow}
                            stroke-width={3.2}
                            stroke-linecap="round"
                            opacity={0.85}
                          />
                          <path
                            d={`M ${(arcR() * 0.42).toFixed(1)},${(-arcR() * 0.44).toFixed(1)} Q ${(arcR() * 0.92).toFixed(1)},0 ${(arcR() * 0.42).toFixed(1)},${(arcR() * 0.44).toFixed(1)}`}
                            fill="none"
                            stroke={PALETTE.orb}
                            stroke-width={2.4}
                            stroke-linecap="round"
                          />
                          {/* Crisp directional split launch ray */}
                          <line x1={8} y1={0} x2={rOut()} y2={0} stroke={PALETTE.orb} stroke-width={3} stroke-linecap="round" />
                        </g>
                      );
                    }}
                  </For>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Beat-Scoped Bespoke Signature FX (ZERO generic ripples!) */}
      <Show when={beatFxItems().length > 0}>
        <g pointer-events="none">
          <For each={beatFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const fade = () => 1 - clamp01((t() - 0.55) / 0.45);
              return (
                <g opacity={fade()}>
                  {/* Classic Producer: machined press-stamp detent collar + 4 corner ticks */}
                  <Show when={fx().kind === "produce"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const half = () => lerp(22, 38, e());
                      const tickIn = () => lerp(25, 36, e());
                      const tickOut = () => lerp(31, 43, e());
                      return (
                        <g opacity={1 - e()}>
                          <rect
                            x={fx().x - half()}
                            y={fx().y - half()}
                            width={half() * 2}
                            height={half() * 2}
                            rx={lerp(18, 8, e())}
                            fill="none"
                            stroke={fx().accent ?? PALETTE.orb}
                            stroke-width={lerp(3.2, 1.1, e())}
                          />
                          <g stroke={PALETTE.ink} stroke-width={2.2} stroke-linecap="round">
                            <For each={CLASH_SHARD_ANGLES} keyed={false}>
                              {(ang) => (
                                <line
                                  x1={fx().x + Math.cos(ang()) * tickIn()}
                                  y1={fx().y + Math.sin(ang()) * tickIn()}
                                  x2={fx().x + Math.cos(ang()) * tickOut()}
                                  y2={fx().y + Math.sin(ang()) * tickOut()}
                                />
                              )}
                            </For>
                          </g>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Multiplier (2×): bold emerald expanding diamond + twin-prism flash */}
                  <Show when={fx().kind === "multiplier_flash"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const dia = () => lerp(20, 44, e());
                      const inner = () => lerp(14, 30, e());
                      return (
                        <g>
                          {/* Outer emerald prism diamond */}
                          <polygon
                            points={`${fx().x},${fx().y - dia()} ${fx().x + dia()},${fx().y} ${fx().x},${fx().y + dia()} ${fx().x - dia()},${fx().y}`}
                            fill="rgba(20, 143, 78, 0.14)"
                            stroke={PALETTE.mult}
                            stroke-width={lerp(3.4, 1.1, e())}
                            stroke-linejoin="round"
                            opacity={1 - e()}
                          />
                          {/* Inner counter-rotated emerald prism square */}
                          <rect
                            x={fx().x - inner()}
                            y={fx().y - inner()}
                            width={inner() * 2}
                            height={inner() * 2}
                            rx={3}
                            fill="none"
                            stroke="#34D399"
                            stroke-width={2.2}
                            opacity={(1 - e()) * 0.9}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Adder (+2): teal coil-arc side surge waves */}
                  <Show when={fx().kind === "adder_surge"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const spread = () => lerp(16, 40, e());
                      const arcH = () => lerp(14, 24, e());
                      return (
                        <g fill="none" stroke-linecap="round" opacity={1 - e()}>
                          <path
                            d={`M ${(fx().x - spread() * 0.7).toFixed(1)},${(fx().y - arcH()).toFixed(1)} Q ${(fx().x - spread() * 1.15).toFixed(1)},${fx().y.toFixed(1)} ${(fx().x - spread() * 0.7).toFixed(1)},${(fx().y + arcH()).toFixed(1)}`}
                            stroke={PALETTE.adder}
                            stroke-width={lerp(3.6, 1.3, e())}
                          />
                          <path
                            d={`M ${(fx().x + spread() * 0.7).toFixed(1)},${(fx().y - arcH()).toFixed(1)} Q ${(fx().x + spread() * 1.15).toFixed(1)},${fx().y.toFixed(1)} ${(fx().x + spread() * 0.7).toFixed(1)},${(fx().y + arcH()).toFixed(1)}`}
                            stroke={PALETTE.adder}
                            stroke-width={lerp(3.6, 1.3, e())}
                          />
                          <path
                            d={`M ${(fx().x - spread() * 0.48).toFixed(1)},${(fx().y - arcH() * 0.72).toFixed(1)} Q ${(fx().x - spread() * 0.85).toFixed(1)},${fx().y.toFixed(1)} ${(fx().x - spread() * 0.48).toFixed(1)},${(fx().y + arcH() * 0.72).toFixed(1)}`}
                            stroke="#5EEAD4"
                            stroke-width={2}
                          />
                          <path
                            d={`M ${(fx().x + spread() * 0.48).toFixed(1)},${(fx().y - arcH() * 0.72).toFixed(1)} Q ${(fx().x + spread() * 0.85).toFixed(1)},${fx().y.toFixed(1)} ${(fx().x + spread() * 0.48).toFixed(1)},${(fx().y + arcH() * 0.72).toFixed(1)}`}
                            stroke="#5EEAD4"
                            stroke-width={2}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Combiner (CMB): converging twin fusion arcs snapping inward → forged center star burst! */}
                  <Show when={fx().kind === "combine"}>
                    {(() => {
                      const inT = () => clamp01(t() / 0.4);
                      const burstT = () => clamp01((t() - 0.3) / 0.7);
                      const eB = () => easeOutCubic(burstT());
                      const starR = () => lerp(8, 36, eB());
                      const diaR = () => lerp(14, 40, eB());
                      return (
                        <g>
                          {/* Phase A [0..0.40]: Converging fusion arcs snapping inward from input ports */}
                          <Show when={inT() < 1}>
                            <For each={fx().inputDirs ?? []} keyed={(d) => d}>
                              {(dir) => {
                                const ang = () => dirAngleDeg(dir());
                                const rDist = () => lerp(40, 10, easeInOutQuad(inT()));
                                return (
                                  <g
                                    transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${ang()})`}
                                    opacity={1 - inT() * 0.4}
                                  >
                                    <path
                                      d={`M ${(rDist() + 5).toFixed(1)},-12 Q ${(rDist() - 4).toFixed(1)},0 ${(rDist() + 5).toFixed(1)},12`}
                                      fill="none"
                                      stroke="#5EEAD4"
                                      stroke-width={3.2}
                                      stroke-linecap="round"
                                    />
                                    <line
                                      x1={rDist() + 8}
                                      y1={0}
                                      x2={Math.max(4, rDist() - 6)}
                                      y2={0}
                                      stroke={PALETTE.combiner}
                                      stroke-width={3.6}
                                      stroke-linecap="round"
                                    />
                                  </g>
                                );
                              }}
                            </For>
                          </Show>
                          {/* Phase B [0.30..1.0]: Forged teal-gold center star & shock-diamond burst */}
                          <Show when={burstT() > 0}>
                            <g opacity={1 - eB()}>
                              <polygon
                                points={`${fx().x},${fx().y - diaR()} ${fx().x + diaR()},${fx().y} ${fx().x},${fx().y + diaR()} ${fx().x - diaR()},${fx().y}`}
                                fill="rgba(13, 148, 136, 0.16)"
                                stroke={PALETTE.combiner}
                                stroke-width={lerp(3.4, 1.1, eB())}
                              />
                              {/* Crisp forged 4-point fusion cross flare */}
                              <line x1={fx().x - starR()} y1={fx().y} x2={fx().x + starR()} y2={fx().y} stroke="#5EEAD4" stroke-width={lerp(4, 1.2, eB())} stroke-linecap="round" />
                              <line x1={fx().x} y1={fx().y - starR()} x2={fx().x} y2={fx().y + starR()} stroke="#5EEAD4" stroke-width={lerp(4, 1.2, eB())} stroke-linecap="round" />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Alternator & Rotary Core: curved mechanical sweep arc from firedDir → nextDir + detent click spark! */}
                  <Show when={fx().kind === "alt_snap"}>
                    {(() => {
                      const a0 = () => dirAngleDeg(fx().fromDir ?? "N");
                      const a1Raw = () => dirAngleDeg(fx().dir ?? "E");
                      const diff = () => ((((a1Raw() - a0() + 540) % 360) + 360) % 360) - 180;
                      const aEnd = () => a0() + diff();
                      const curAng = () => lerp(a0(), aEnd(), easeOutCubic(clamp01(t() / 0.72)));
                      const ccw = () => diff() < 0;
                      const arcPath = () => buildCircularArcPath(fx().x, fx().y, 33, a0(), curAng(), ccw());
                      const clickT = () => clamp01((t() - 0.55) / 0.45);
                      const nextRad = () => (aEnd() * Math.PI) / 180;
                      const sparkX = () => fx().x + Math.cos(nextRad()) * 37;
                      const sparkY = () => fx().y + Math.sin(nextRad()) * 37;
                      return (
                        <g>
                          <path
                            d={arcPath()}
                            fill="none"
                            stroke={PALETTE.orb}
                            stroke-width={3.2}
                            stroke-linecap="round"
                            opacity={1 - t() * 0.7}
                          />
                          {/* Crisp directional click spark as toggle-arm seats into nextDir detent */}
                          <Show when={clickT() > 0}>
                            <g
                              transform={`translate(${sparkX().toFixed(1)}, ${sparkY().toFixed(1)}) rotate(${aEnd().toFixed(1)})`}
                              opacity={1 - clickT()}
                            >
                              <line x1={0} y1={0} x2={lerp(4, 13, clickT())} y2={0} stroke={PALETTE.orb} stroke-width={2.6} stroke-linecap="round" />
                              <line x1={0} y1={-3} x2={lerp(3, 10, clickT())} y2={lerp(-5, -10, clickT())} stroke={PALETTE.ink} stroke-width={2} stroke-linecap="round" />
                              <line x1={0} y1={3} x2={lerp(3, 10, clickT())} y2={lerp(5, 10, clickT())} stroke={PALETTE.ink} stroke-width={2} stroke-linecap="round" />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Dynamo (mana_sink): upward teal-gold energy spark burst */}
                  <Show when={fx().kind === "mana_spark"}>
                    {(() => {
                      const rise = () => easeOutCubic(t());
                      return (
                        <g>
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={lerp(CHAMBER_R, 42, rise())}
                            fill={PALETTE.mana}
                            fill-opacity={(1 - rise()) * 0.22}
                            stroke={PALETTE.mana}
                            stroke-width={lerp(3.2, 1.2, rise())}
                          />
                          <line x1={fx().x} y1={fx().y - 12} x2={fx().x} y2={fx().y - 26 - rise() * 18} stroke="#F59E0B" stroke-width={3} stroke-linecap="round" />
                          <line x1={fx().x - 10} y1={fx().y - 10} x2={fx().x - 16 - rise() * 8} y2={fx().y - 22 - rise() * 14} stroke={PALETTE.mana} stroke-width={2.4} stroke-linecap="round" />
                          <line x1={fx().x + 10} y1={fx().y - 10} x2={fx().x + 16 + rise() * 8} y2={fx().y - 22 - rise() * 14} stroke={PALETTE.mana} stroke-width={2.4} stroke-linecap="round" />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Momentum Rail boost: hot ignition ring + sleek copper speed-ticks racing along the track */}
                  <Show when={fx().kind === "momentum_boost"}>
                    {(() => {
                      const rise = () => easeOutCubic(t());
                      const angle = () => dirAngleDeg(fx().outDir ?? "N");
                      const streakHead = () => lerp(-18, 44, rise());
                      const streakTail = () => lerp(-38, 12, rise());
                      const boostStreak = () => fx().streak ?? 1;
                      const ringR = () => lerp(19, boostStreak() >= 3 ? 38 : 34, rise());
                      return (
                        <g>
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={ringR()}
                            fill="rgba(245, 158, 11, 0.14)"
                            fill-opacity={(1 - rise()) * 0.9}
                            stroke={boostStreak() >= 3 ? "#F59E0B" : "#EA580C"}
                            stroke-width={lerp(boostStreak() >= 3 ? 3.4 : 2.8, 0.9, rise())}
                            opacity={1 - rise()}
                          />
                          <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${angle()})`} opacity={1 - rise() * 0.88}>
                            <line x1={streakTail()} y1={-12} x2={streakHead()} y2={-12} stroke="#EA580C" stroke-width={2.4} stroke-linecap="round" />
                            <line x1={streakTail() + 6} y1={0} x2={streakHead() + 6} y2={0} stroke="#F59E0B" stroke-width={2.8} stroke-linecap="round" />
                            <line x1={streakTail()} y1={12} x2={streakHead()} y2={12} stroke="#EA580C" stroke-width={2.4} stroke-linecap="round" />
                          </g>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Momentum Coasting (»3→»2 or »2→»1): subtle cooling bronze-copper ring pulse distinct from hot boost */}
                  <Show when={fx().kind === "momentum_coast"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const outerR = () => lerp(21, 31, e());
                      const innerR = () => lerp(24.5, 20.5, e());
                      return (
                        <g pointer-events="none">
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={outerR()}
                            fill="none"
                            stroke="#C27B43"
                            stroke-width={lerp(2.4, 0.9, e())}
                            stroke-dasharray="6 4"
                            stroke-linecap="round"
                            opacity={(1 - e()) * 0.84}
                          />
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={innerR()}
                            fill="none"
                            stroke="#D97706"
                            stroke-width={1.25}
                            opacity={(1 - e()) * 0.5}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Momentum Expired (»1→0 or reset on merge): expanding broken copper ring + radial dissolve ticks + fading '-»' puff */}
                  <Show when={fx().kind === "momentum_expire"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const ringR = () => lerp(21, 35, e());
                      const segPeriod = () => (Math.PI * ringR()) / 2;
                      const dashLen = () => Math.max(2.5, lerp(16, 4.5, e()));
                      const gapLen = () => Math.max(4, segPeriod() - dashLen());
                      const tickR0 = () => lerp(22, 33, e());
                      const tickR1 = () => lerp(27, 36.5, e());
                      const puffY = () => fx().y - 16 - lerp(0, 10, e());
                      const puffOp = () => (1 - easeInOutQuad(clamp01((t() - 0.14) / 0.86))) * 0.94;
                      const diagAngles = [45, 135, 225, 315] as const;
                      return (
                        <g pointer-events="none">
                          {/* Expanding 4-arc broken copper ring that fractures and fades cleanly */}
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={ringR()}
                            fill="none"
                            stroke={PALETTE.momentum}
                            stroke-width={lerp(2.7, 0.9, e())}
                            stroke-dasharray={`${dashLen().toFixed(1)} ${gapLen().toFixed(1)}`}
                            stroke-dashoffset={(segPeriod() * 0.18).toFixed(1)}
                            stroke-linecap="round"
                            opacity={(1 - e()) * 0.92}
                          />
                          {/* 4 crisp diagonal radial copper dissolve ticks */}
                          <For each={diagAngles} keyed={(deg) => deg}>
                            {(deg) => {
                              const rad = () => (deg() * Math.PI) / 180;
                              return (
                                <line
                                  x1={(fx().x + Math.cos(rad()) * tickR0()).toFixed(1)}
                                  y1={(fx().y + Math.sin(rad()) * tickR0()).toFixed(1)}
                                  x2={(fx().x + Math.cos(rad()) * tickR1()).toFixed(1)}
                                  y2={(fx().y + Math.sin(rad()) * tickR1()).toFixed(1)}
                                  stroke="#B46934"
                                  stroke-width={lerp(2.0, 0.8, e())}
                                  stroke-linecap="round"
                                  opacity={(1 - e()) * 0.78}
                                />
                              );
                            }}
                          </For>
                          {/* Subtle dashed '-»' dissolve puff lifting cleanly out of the NE badge corner */}
                          <g transform={`translate(${(fx().x + 15).toFixed(1)}, ${puffY().toFixed(1)})`} opacity={puffOp()}>
                            <rect
                              x={-10.5}
                              y={-6.75}
                              width={21}
                              height={13.5}
                              rx={6.75}
                              fill={PALETTE.surface}
                              stroke={PALETTE.momentum}
                              stroke-width={1.25}
                              stroke-dasharray="3.2 2"
                            />
                            <text
                              x={0}
                              y={0.4}
                              text-anchor="middle"
                              dominant-baseline="central"
                              fill={PALETTE.momentum}
                              font-family="var(--font-mono)"
                              font-size="8.6"
                              font-weight={800}
                            >
                              -»
                            </text>
                          </g>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Sync Gate: BIG bilateral golden launch brackets + triple forward hydraulic speed-streaks propelling both orbs out in lockstep! */}
                  <Show when={fx().kind === "sync_snap"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const outAng = () => dirAngleDeg(fx().outDir ?? "N");
                      const bSpread = () => lerp(22, 43, e());
                      const launchHead = () => lerp(14, 54, e());
                      const launchTail = () => lerp(4, 30, e());
                      return (
                        <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${outAng()})`} opacity={1 - e()}>
                          {/* Bold bilateral golden launch brackets snapping outward */}
                          <polyline
                            points={`-15,${(-bSpread() + 5).toFixed(1)} 0,${(-bSpread()).toFixed(1)} 15,${(-bSpread() + 5).toFixed(1)}`}
                            fill="none"
                            stroke="#F59E0B"
                            stroke-width={3.8}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                          <polyline
                            points={`-15,${(bSpread() - 5).toFixed(1)} 0,${bSpread().toFixed(1)} 15,${(bSpread() - 5).toFixed(1)}`}
                            fill="none"
                            stroke="#F59E0B"
                            stroke-width={3.8}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                          {/* Triple forward hydraulic launch speed-streaks shooting out the output! */}
                          <line x1={launchTail()} y1={-10} x2={launchHead()} y2={-10} stroke="#F59E0B" stroke-width={3.4} stroke-linecap="round" />
                          <line x1={launchTail()} y1={10} x2={launchHead()} y2={10} stroke="#F59E0B" stroke-width={3.4} stroke-linecap="round" />
                          <line x1={launchTail() + 5} y1={0} x2={launchHead() + 6} y2={0} stroke="#FEF3C7" stroke-width={3} stroke-linecap="round" />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Skimmer (LAYER 6 — ABOVE ALL ORBS!): bright angled brass shear blade sweeping cleanly across the seam between main orb & peeling '1'-orb + golden spur sparks! */}
                  <Show when={fx().kind === "skim_tap"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const skimAng = () => dirAngleDeg(fx().dir ?? "E");
                      const dSkim = () => DIR_DELTA[fx().dir ?? "E"];
                      const dMain = () => DIR_DELTA[fx().outDir ?? "N"];
                      // Seam between departing main orb and peeling '1'-orb along skimDir
                      const seamX = () => fx().x + dSkim().dx * lerp(14, 24, e()) + dMain().dx * lerp(2, 12, e());
                      const seamY = () => fx().y + dSkim().dy * lerp(14, 24, e()) + dMain().dy * lerp(2, 12, e());
                      const sliceSweep = () => easeInOutQuad(clamp01(t() / 0.65));
                      const bladeRot = () => lerp(-36, 36, sliceSweep());
                      const bladeFade = () => 1 - clamp01((t() - 0.55) / 0.45);
                      const sp1 = () => lerp(16, 40, e());
                      const sp2 = () => lerp(22, 48, e());
                      return (
                        <g>
                          {/* Bright angled brass shear blade sweeping cleanly across the gap/seam (painted ABOVE orbs!) */}
                          <g
                            transform={`translate(${seamX().toFixed(1)}, ${seamY().toFixed(1)}) rotate(${skimAng()})`}
                            opacity={bladeFade()}
                          >
                            {/* Luminous golden cleave arc */}
                            <path
                              d={`M -4,-22 Q 11,0 -4,22`}
                              fill="none"
                              stroke="#FEF3C7"
                              stroke-width={lerp(5.5, 1.5, e())}
                              stroke-linecap="round"
                              opacity={1 - e() * 0.85}
                            />
                            <path
                              d={`M -4,-22 Q 11,0 -4,22`}
                              fill="none"
                              stroke="#F59E0B"
                              stroke-width={lerp(3.2, 1, e())}
                              stroke-linecap="round"
                              opacity={1 - e() * 0.85}
                            />
                            {/* Sweeping metallic brass shear chisel blade */}
                            <g transform={`rotate(${bladeRot().toFixed(1)})`}>
                              <polygon
                                points="-6,-18 4,-12 7,0 4,12 -6,18 -2,0"
                                fill="#F59E0B"
                                stroke="#FEF3C7"
                                stroke-width={1.4}
                                stroke-linejoin="round"
                              />
                              <line x1={-1} y1={-13} x2={3.5} y2={0} stroke="#FFFBEB" stroke-width={1.6} stroke-linecap="round" />
                              <line x1={-1} y1={13} x2={3.5} y2={0} stroke="#FFFBEB" stroke-width={1.6} stroke-linecap="round" />
                            </g>
                          </g>
                          {/* Crisp golden sparks & twin chevrons shooting cleanly down the side spur! */}
                          <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) rotate(${skimAng()})`}>
                            <line x1={sp1() - 6} y1={-5} x2={sp1() + 6} y2={-9} stroke="#F59E0B" stroke-width={2.6} stroke-linecap="round" opacity={1 - e()} />
                            <line x1={sp1() - 6} y1={5} x2={sp1() + 6} y2={9} stroke="#F59E0B" stroke-width={2.6} stroke-linecap="round" opacity={1 - e()} />
                            <line x1={sp1() - 4} y1={0} x2={sp2()} y2={0} stroke="#FEF3C7" stroke-width={2.8} stroke-linecap="round" opacity={1 - e()} />
                            <polyline
                              points={`${(sp2() - 6).toFixed(1)},-7.5 ${sp2().toFixed(1)},0 ${(sp2() - 6).toFixed(1)},7.5`}
                              fill="none"
                              stroke="#F59E0B"
                              stroke-width={2.6}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              opacity={1 - e() * 0.85}
                            />
                          </g>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Capacitor absorbs: inward-drawing warm amber charge brackets */}
                  <Show when={fx().kind === "accumulate_charge"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const half = () => lerp(34, 22, e());
                      return (
                        <rect
                          x={fx().x - half()}
                          y={fx().y - half()}
                          width={half() * 2}
                          height={half() * 2}
                          rx={6}
                          fill="rgba(245, 166, 0, 0.16)"
                          stroke={PALETTE.orb}
                          stroke-width={2.6}
                          opacity={1 - e()}
                        />
                      );
                    })()}
                  </Show>

                  {/* Capacitor releases: crisp hydraulic amber-ochre discharge diamond + burst */}
                  <Show when={fx().kind === "accumulate_release"}>
                    {(() => {
                      const e = () => easeOutCubic(t());
                      const dia = () => lerp(16, 44, e());
                      return (
                        <g opacity={1 - e()}>
                          <polygon
                            points={`${fx().x},${fx().y - dia()} ${fx().x + dia()},${fx().y} ${fx().x},${fx().y + dia()} ${fx().x - dia()},${fx().y}`}
                            fill="rgba(245, 166, 0, 0.16)"
                            stroke={PALETTE.orb}
                            stroke-width={lerp(3.6, 1.2, e())}
                          />
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={lerp(16, 36, e())}
                            fill="none"
                            stroke={PALETTE.acc}
                            stroke-width={2}
                            stroke-dasharray="7 5"
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Sink chamber breech ignition flash */}
                  <Show when={fx().kind === "sink_flash"}>
                    {(() => {
                      const flashT = () => clamp01(t() / 0.55);
                      return (
                        <Show when={flashT() < 1}>
                          <circle
                            cx={fx().x}
                            cy={fx().y}
                            r={lerp(CHAMBER_R, 38, easeOutCubic(flashT()))}
                            fill={fx().accent ?? PALETTE.dmg}
                            fill-opacity={(1 - flashT()) * 0.28}
                            stroke={fx().accent ?? PALETTE.dmg}
                            stroke-width={lerp(3.2, 1.2, flashT())}
                            opacity={1 - flashT()}
                          />
                        </Show>
                      );
                    })()}
                  </Show>

                  {/* Spill: crisp amber blot + vermilion cross at leaking nozzle */}
                  <Show when={fx().kind === "spill"}>
                    <g>
                      <circle cx={fx().x} cy={fx().y} r={6 + easeOutCubic(t()) * 8} fill={PALETTE.orb} fill-opacity={0.35} stroke={PALETTE.dmg} stroke-width={2} />
                      <line x1={fx().x - 5} y1={fx().y - 5} x2={fx().x + 5} y2={fx().y + 5} stroke={PALETTE.dmg} stroke-width={2.2} stroke-linecap="round" />
                      <line x1={fx().x + 5} y1={fx().y - 5} x2={fx().x - 5} y2={fx().y + 5} stroke={PALETTE.dmg} stroke-width={2.2} stroke-linecap="round" />
                    </g>
                  </Show>

                  {/* Blocked: crisp ice-blue shock square against frozen sink */}
                  <Show when={fx().kind === "blocked"}>
                    <rect
                      x={fx().x - 24 - easeOutCubic(t()) * 6}
                      y={fx().y - 24 - easeOutCubic(t()) * 6}
                      width={48 + easeOutCubic(t()) * 12}
                      height={48 + easeOutCubic(t()) * 12}
                      rx={6}
                      fill="none"
                      stroke={PALETTE.ice}
                      stroke-width={2.5}
                    />
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Unmistakable Orb Clash Collision Impact Burst (decoupled ~620ms CSS burst — works at 1× & 2×!) */}
      <Show when={clashBursts().length > 0}>
        <g pointer-events="none">
          <For each={clashBursts()} keyed={(b) => b.id}>
            {(cb) => {
              const delayStyle = () => ({ "animation-delay": `${cb().delayMs}ms` });
              return (
                <g transform={`translate(${cb().x.toFixed(1)}, ${cb().y.toFixed(1)})`}>
                  {/* 1. Struck cell vermilion tile-outline flare */}
                  <g class="pcb-clash-frame" style={delayStyle()}>
                    <rect
                      x={-46}
                      y={-46}
                      width={92}
                      height={92}
                      rx={7}
                      fill="rgba(222, 59, 38, 0.24)"
                      stroke={PALETTE.dmg}
                      stroke-width={4}
                    />
                    <rect
                      x={-42}
                      y={-42}
                      width={84}
                      height={84}
                      rx={5}
                      fill="none"
                      stroke={PALETTE.orb}
                      stroke-width={1.6}
                      opacity={0.85}
                    />
                  </g>

                  {/* 2. Vermilion-amber radial flash rings */}
                  <g class="pcb-clash-ring-inner" style={delayStyle()}>
                    <circle
                      cx={0}
                      cy={0}
                      r={22}
                      fill="rgba(245, 166, 0, 0.44)"
                      stroke={PALETTE.orb}
                      stroke-width={3}
                    />
                  </g>
                  <g class="pcb-clash-ring-outer" style={delayStyle()}>
                    <circle
                      cx={0}
                      cy={0}
                      r={26}
                      fill="none"
                      stroke={PALETTE.dmg}
                      stroke-width={3.8}
                    />
                  </g>

                  {/* 3. 8 sharp electric spark shards (4 jagged vermilion lightning ticks + 4 cardinal amber darts) */}
                  <g class="pcb-clash-shards" style={delayStyle()}>
                    <For each={CLASH_LIGHTNING_DEGS} keyed={false}>
                      {(deg) => (
                        <g transform={`rotate(${deg()})`} stroke-linecap="round" stroke-linejoin="round" fill="none">
                          <polyline points="12,0 21,-4.6 29,3.8 43,0" stroke={PALETTE.slab} stroke-width={5.4} />
                          <polyline points="12,0 21,-4.6 29,3.8 43,0" stroke={PALETTE.dmg} stroke-width={2.8} />
                        </g>
                      )}
                    </For>
                    <For each={CLASH_DART_DEGS} keyed={false}>
                      {(deg) => (
                        <g transform={`rotate(${deg()})`}>
                          <polygon
                            points="15,-2.8 40,0 15,2.8 19,0"
                            fill={PALETTE.orb}
                            stroke={PALETTE.dmg}
                            stroke-width={1.2}
                            stroke-linejoin="round"
                          />
                        </g>
                      )}
                    </For>
                  </g>

                  {/* 4. Bold crossed cancellation glyph (✕) at collision center */}
                  <g class="pcb-clash-cross" style={delayStyle()} stroke-linecap="round">
                    <line x1={-15} y1={-15} x2={15} y2={15} stroke={PALETTE.slab} stroke-width={9.5} />
                    <line x1={15} y1={-15} x2={-15} y2={15} stroke={PALETTE.slab} stroke-width={9.5} />
                    <line x1={-15} y1={-15} x2={15} y2={15} stroke={PALETTE.ink} stroke-width={6.6} />
                    <line x1={15} y1={-15} x2={-15} y2={15} stroke={PALETTE.ink} stroke-width={6.6} />
                    <line x1={-15} y1={-15} x2={15} y2={15} stroke={PALETTE.dmg} stroke-width={3.8} />
                    <line x1={15} y1={-15} x2={-15} y2={15} stroke={PALETTE.dmg} stroke-width={3.8} />
                    <polygon points="0,-4.5 4.5,0 0,4.5 -4.5,0" fill="#FEF3C7" />
                  </g>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Causal Reactive Arc FX: Retaliation Counter-Arc (from Struck Front Edge) & Overflow Siphon (from Shield Barrier) */}
      <Show when={reactiveArcFx().length > 0}>
        <g pointer-events="none">
          <For each={reactiveArcFx()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              return (
                <Switch>
                  {/* RETALIATION CORE: Vermilion Counter-Arc sweeping from struck front edge → core! */}
                  <Match when={fx().kind === "retaliation_arc"}>
                    {(() => {
                      const arcSweep = () => easeInOutQuad(clamp01(t() / 0.44));
                      const arcTail = () => easeInOutQuad(clamp01((t() - 0.14) / 0.42));
                      const arcFade = () => 1 - clamp01((t() - 0.5) / 0.25);
                      const igniteT = () => clamp01((t() - 0.36) / 0.64);
                      const eIg = () => easeOutCubic(igniteT());
                      const boltPath = () =>
                        arcFade() > 0.01
                          ? buildEnergyBoltPath(fx().from, fx().ctrl, fx().to, arcTail(), arcSweep(), t(), 6.5, 14)
                          : "";
                      const headPt = () => quadBezierPoint(fx().from, fx().ctrl, fx().to, arcSweep());
                      const impactFade = () => 1 - clamp01((t() - 0.34) / 0.24);
                      const chevReach = () => lerp(22, 43, eIg());
                      return (
                        <g>
                          {/* Subtle curved vermilion trajectory guide */}
                          <Show when={arcFade() > 0.01}>
                            <path
                              d={fx().d}
                              fill="none"
                              stroke={PALETTE.dmg}
                              stroke-width={2.4}
                              stroke-dasharray="5 4"
                              stroke-opacity={0.34 * arcFade()}
                              stroke-linecap="round"
                            />
                            {/* Secondary feeder arcs if multiple columns dealt damage */}
                            <For each={fx().secondaryArcs ?? []} keyed={(sa) => sa.id}>
                              {(sa) => {
                                const sBolt = () =>
                                  buildEnergyBoltPath(sa().from, sa().ctrl, fx().to, arcTail(), arcSweep(), t() + 0.3, 4.5, 10);
                                return (
                                  <Show when={sBolt().length > 0}>
                                    <path
                                      d={sBolt()}
                                      fill="none"
                                      stroke={PALETTE.dmg}
                                      stroke-width={2.6}
                                      stroke-opacity={0.72 * arcFade()}
                                      stroke-linecap="round"
                                      stroke-linejoin="round"
                                    />
                                  </Show>
                                );
                              }}
                            </For>
                            {/* Luminous jagged vermilion counter-energy bolt */}
                            <Show when={boltPath().length > 0}>
                              <path
                                d={boltPath()}
                                fill="none"
                                stroke={PALETTE.dmg}
                                stroke-width={9.5}
                                stroke-opacity={0.28 * arcFade()}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                              <path
                                d={boltPath()}
                                fill="none"
                                stroke={PALETTE.dmg}
                                stroke-width={4}
                                stroke-opacity={arcFade()}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                              <path
                                d={boltPath()}
                                fill="none"
                                stroke="#FEF3C7"
                                stroke-width={1.7}
                                stroke-opacity={arcFade()}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                            </Show>
                            {/* Leading energy head spark */}
                            <Show when={t() <= 0.48}>
                              <polygon
                                points={`${headPt().x},${headPt().y - 8} ${headPt().x + 8},${headPt().y} ${headPt().x},${headPt().y + 8} ${headPt().x - 8},${headPt().y}`}
                                fill="#FEF3C7"
                                stroke={PALETTE.dmg}
                                stroke-width={2.2}
                              />
                            </Show>
                          </Show>

                          {/* Front-edge impact flare at struck column */}
                          <Show when={impactFade() > 0.02}>
                            <g opacity={impactFade()}>
                              <line
                                x1={Math.max(BOARD_PAD, fx().from.x - lerp(12, 46, easeOutCubic(clamp01(t() / 0.4))))}
                                y1={fx().from.y}
                                x2={Math.min(vb().width - BOARD_PAD, fx().from.x + lerp(12, 46, easeOutCubic(clamp01(t() / 0.4))))}
                                y2={fx().from.y}
                                stroke={PALETTE.dmg}
                                stroke-width={lerp(7, 2.5, clamp01(t() / 0.45))}
                                stroke-linecap="round"
                                stroke-opacity={0.75}
                              />
                            </g>
                          </Show>

                          {/* Core ignition [0.36..1.0]: 4 outward vermilion counter-chevrons */}
                          <Show when={igniteT() > 0}>
                            <g opacity={1 - clamp01((igniteT() - 0.55) / 0.45)}>
                              <circle
                                cx={fx().to.x}
                                cy={fx().to.y}
                                r={lerp(20, 38, eIg())}
                                fill="rgba(222, 59, 38, 0.16)"
                                stroke={PALETTE.dmg}
                                stroke-width={lerp(3.4, 1.1, eIg())}
                                opacity={1 - eIg()}
                              />
                              {/* 4 crisp outward-pointing vermilion counter-chevrons */}
                              <For each={CARDINAL_ANGLES} keyed={false}>
                                {(ang) => (
                                  <g
                                    transform={`translate(${fx().to.x.toFixed(1)}, ${fx().to.y.toFixed(1)}) rotate(${ang()})`}
                                    opacity={1 - eIg()}
                                  >
                                    <polyline
                                      points={`${(chevReach() - 7).toFixed(1)},-7.5 ${chevReach().toFixed(1)},0 ${(chevReach() - 7).toFixed(1)},7.5`}
                                      fill="none"
                                      stroke={PALETTE.dmg}
                                      stroke-width={3}
                                      stroke-linecap="round"
                                      stroke-linejoin="round"
                                    />
                                  </g>
                                )}
                              </For>
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Match>

                  {/* OVERFLOW CORE: Luminous Cobalt Siphon draining from Unused Shield Barrier → Core! */}
                  <Match when={fx().kind === "overflow_siphon"}>
                    {(() => {
                      const drainT = () => clamp01(t() / 0.45);
                      const arcFade = () => 1 - clamp01((t() - 0.5) / 0.25);
                      const spinT = () => clamp01((t() - 0.35) / 0.65);
                      const eSp = () => easeOutCubic(spinT());
                      const barrierSpan = () => lerp(14, 54, easeOutCubic(drainT()));
                      const spinDeg = () => spinT() * 210;
                      const arcR = () => lerp(24, 34, eSp());
                      return (
                        <g>
                          {/* Glowing cobalt flare along front-edge Shield Barrier + curved siphon ribbon & droplets [0..0.45] */}
                          <Show when={arcFade() > 0.01}>
                            <g opacity={arcFade()}>
                              {/* Shield barrier drain flare */}
                              <line
                                x1={Math.max(BOARD_PAD, fx().from.x - barrierSpan())}
                                y1={fx().from.y}
                                x2={Math.min(vb().width - BOARD_PAD, fx().from.x + barrierSpan())}
                                y2={fx().from.y}
                                stroke={PALETTE.shield}
                                stroke-width={lerp(9, 3, drainT())}
                                stroke-opacity={0.55}
                                stroke-linecap="round"
                              />
                              <polygon
                                points={`${fx().from.x},${fx().from.y - 6} ${fx().from.x + 8},${fx().from.y} ${fx().from.x},${fx().from.y + 6} ${fx().from.x - 8},${fx().from.y}`}
                                fill="#DBEAFE"
                                stroke={PALETTE.shield}
                                stroke-width={1.8}
                              />
                              {/* Luminous cobalt siphon ribbon */}
                              <path
                                d={fx().d}
                                fill="none"
                                stroke={PALETTE.shield}
                                stroke-width={8.5}
                                stroke-opacity={0.22}
                                stroke-linecap="round"
                              />
                              <path
                                d={fx().d}
                                fill="none"
                                stroke={PALETTE.shield}
                                stroke-width={3.4}
                                stroke-dasharray="9 6"
                                stroke-linecap="round"
                                class="pcb-cryo-ghost"
                              />
                              {/* 3 staggered luminous cobalt siphon droplets draining down the curve */}
                              <For each={OVERFLOW_DROPLET_DELAYS} keyed={false}>
                                {(delay) => {
                                  const u = () => easeInOutQuad(clamp01((t() - delay()) / 0.36));
                                  const visible = () => t() >= delay() && t() <= delay() + 0.38;
                                  const pt = () => quadBezierPoint(fx().from, fx().ctrl, fx().to, u());
                                  return (
                                    <Show when={visible()}>
                                      <g>
                                        <circle cx={pt().x} cy={pt().y} r={8.5} fill="#60A5FA" fill-opacity={0.38} />
                                        <circle cx={pt().x} cy={pt().y} r={4.8} fill="#DBEAFE" stroke={PALETTE.shield} stroke-width={1.8} />
                                      </g>
                                    </Show>
                                  );
                                }}
                              </For>
                            </g>
                          </Show>

                          {/* Core condensation [0.35..1.0]: twin spinning cobalt recycling arcs */}
                          <Show when={spinT() > 0}>
                            <g opacity={1 - clamp01((spinT() - 0.55) / 0.45)}>
                              <g transform={`translate(${fx().to.x.toFixed(1)}, ${fx().to.y.toFixed(1)}) rotate(${spinDeg().toFixed(1)})`} opacity={1 - eSp() * 0.8}>
                                {/* Recycling Arc 1 (0° → 120°) */}
                                <path
                                  d={buildCircularArcPath(0, 0, arcR(), -15, 115, false)}
                                  fill="none"
                                  stroke={PALETTE.shield}
                                  stroke-width={3.2}
                                  stroke-linecap="round"
                                />
                                <path
                                  d={buildCircularArcPath(0, 0, arcR(), -15, 115, false)}
                                  fill="none"
                                  stroke="#93C5FD"
                                  stroke-width={1.4}
                                  stroke-linecap="round"
                                />
                                {/* Recycling Arc 2 (165° → 295°) */}
                                <path
                                  d={buildCircularArcPath(0, 0, arcR(), 165, 295, false)}
                                  fill="none"
                                  stroke={PALETTE.shield}
                                  stroke-width={3.2}
                                  stroke-linecap="round"
                                />
                                <path
                                  d={buildCircularArcPath(0, 0, arcR(), 165, 295, false)}
                                  fill="none"
                                  stroke="#93C5FD"
                                  stroke-width={1.4}
                                  stroke-linecap="round"
                                />
                              </g>
                            </g>
                          </Show>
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

      {/* Resonator True Harmonic Standing-Wave FX: ONLY on wing(s) that ACTUALLY have an orb! */}
      <Show when={resonatorWaveFx().length > 0}>
        <g pointer-events="none">
          <For each={resonatorWaveFx()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const env = () => Math.sin(t() * Math.PI);
              const osc = () => Math.sin(t() * Math.PI * 10);
              const pulseU = () => easeInOutQuad(clamp01(t() / 0.45));
              const bloomT = () => clamp01((t() - 0.3) / 0.7);
              const eBl = () => easeOutCubic(bloomT());
              return (
                <g>
                  {/* Animated sinusoidal standing waves + inward golden induction pulses ONLY on occupied wing(s)! */}
                  <For each={fx().wings} keyed={(w) => w.key}>
                    {(wing) => {
                      const fromPt = () => {
                        const dx = fx().cx - wing().wx;
                        const dy = fx().cy - wing().wy;
                        const len = Math.hypot(dx, dy) || 1;
                        return { x: wing().wx + (dx / len) * 14, y: wing().wy + (dy / len) * 14 };
                      };
                      const toPt = () => {
                        const dx = fx().cx - wing().wx;
                        const dy = fx().cy - wing().wy;
                        const len = Math.hypot(dx, dy) || 1;
                        return { x: fx().cx - (dx / len) * 20, y: fx().cy - (dy / len) * 20 };
                      };
                      const wavePrimary = () => buildStandingWavePath(fromPt(), toPt(), 11 * env() * osc(), 3, 22);
                      const waveCounter = () => buildStandingWavePath(fromPt(), toPt(), -8.5 * env() * osc(), 3, 22);
                      const pulseX = () => lerp(wing().wx, fx().cx, pulseU());
                      const pulseY = () => lerp(wing().wy, fx().cy, pulseU());
                      return (
                        <Show when={wing().hasOrb}>
                          <g>
                            {/* Primary & counter-phase standing wave oscillations along copper bridge */}
                            <path
                              d={wavePrimary()}
                              fill="none"
                              stroke="#F59E0B"
                              stroke-width={3.2}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              opacity={env() * 0.95}
                            />
                            <path
                              d={waveCounter()}
                              fill="none"
                              stroke="#FDE68A"
                              stroke-width={2}
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              opacity={env() * 0.85}
                            />
                            {/* Contributing wing orb harmonic shimmer ring + inward golden induction pulse [0..0.45] */}
                            <circle
                              cx={wing().wx}
                              cy={wing().wy}
                              r={lerp(20, 31, env())}
                              fill="rgba(245, 166, 0, 0.14)"
                              stroke="#F59E0B"
                              stroke-width={2.6}
                              opacity={env() * 0.9}
                            />
                            <Show when={t() <= 0.48}>
                              <g opacity={1 - clamp01((t() - 0.36) / 0.12)}>
                                <circle cx={pulseX()} cy={pulseY()} r={10} fill="#FDE68A" fill-opacity={0.45} />
                                <circle cx={pulseX()} cy={pulseY()} r={5.2} fill="#F59E0B" stroke={PALETTE.slab} stroke-width={1.5} />
                              </g>
                            </Show>
                          </g>
                        </Show>
                      );
                    }}
                  </For>

                  {/* Center Core Harmonic Bloom [0.30..1.0]: twin elliptical wave-rings */}
                  <Show when={bloomT() > 0}>
                    <g
                      transform={`translate(${fx().cx.toFixed(1)}, ${fx().cy.toFixed(1)}) rotate(${fx().axisAngleDeg.toFixed(1)})`}
                      opacity={1 - eBl()}
                    >
                      <ellipse
                        cx={0}
                        cy={0}
                        rx={lerp(22, 48, eBl())}
                        ry={lerp(15, 32, eBl())}
                        fill="rgba(245, 158, 11, 0.14)"
                        stroke="#F59E0B"
                        stroke-width={lerp(3.4, 1.1, eBl())}
                      />
                      <ellipse
                        cx={0}
                        cy={0}
                        rx={lerp(14, 34, eBl())}
                        ry={lerp(10, 22, eBl())}
                        fill="none"
                        stroke="#FDE68A"
                        stroke-width={2.2}
                      />
                    </g>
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
