import { For, Match, Show, Switch } from "solid-js";
import {
  BOARD_PAD,
  clamp01,
  easeInOutQuad,
  easeOutBack,
  easeOutCubic,
  lerp,
  PALETTE,
} from "../svgHelpers";
import type { PcbBoardProps, TickAnimationState } from "../uiTypes";
import { buildCircularArcPath, CRYO_LOCK_CORNERS } from "./pcbTypes";
import type {
  CausalBeamFxItem,
  FloatingCallout,
  ImpactFxItem,
  IncomingDamageFxItem,
  LiveShieldPhaseInfo,
  ShiftFxItem,
} from "./pcbTypes";

export interface PcbCombatFxLayerProps {
  side: "player" | "enemy";
  shieldBanner?: PcbBoardProps["shieldBanner"];
  vb: { width: number; height: number; viewBox: string };
  idPrefix: string;
  animNow: TickAnimationState | null;
  shiftProgress: number;
  shiftFxItems: readonly ShiftFxItem[];
  causalBeamsFx: readonly CausalBeamFxItem[];
  incomingDamageFx: readonly IncomingDamageFxItem[];
  impactFxItems: readonly ImpactFxItem[];
  boardEdgeY: number;
  shieldBarrierY: number;
  liveShieldPhaseInfo: LiveShieldPhaseInfo;
  callouts: readonly FloatingCallout[];
}

export function PcbCombatFxLayer(props: PcbCombatFxLayerProps) {
  const vb = () => props.vb;
  const idPrefix = () => props.idPrefix;
  const animNow = () => props.animNow;
  const shiftProgress = () => props.shiftProgress;
  const shiftFxItems = () => props.shiftFxItems;
  const causalBeamsFx = () => props.causalBeamsFx;
  const incomingDamageFx = () => props.incomingDamageFx;
  const impactFxItems = () => props.impactFxItems;
  const boardEdgeY = () => props.boardEdgeY;
  const shieldBarrierY = () => props.shieldBarrierY;
  const liveShieldPhaseInfo = () => props.liveShieldPhaseInfo;
  const callouts = () => props.callouts;

  return (
    <>
      {/* Direct Causal Beams: Shield Sink -> Barrier (`shields`) & Cryo Rail -> Bus -> Target (`offense_*`) */}
      <Show when={causalBeamsFx().length > 0}>
        <g pointer-events="none">
          <For each={causalBeamsFx()} keyed={(beam) => beam.id}>
            {(beam) => {
              const bx = () => beam().x;
              const by = () => beam().y;
              const op = () => beam().opacity;
              return (
                <g opacity={op()}>
                  <Show when={beam().kind === "shield_beam"}>
                    {(() => {
                      const targetY = () => shieldBarrierY();
                      const headY = () => lerp(by(), targetY(), beam().sweepT);
                      const ft = () => beam().flareT;
                      const flareSpan = () => lerp(14, 62, easeOutCubic(ft()));
                      const flareDiamond = () => lerp(7, 14, easeOutCubic(ft()));
                      const flareOp = () => (ft() > 0 ? 1 - clamp01((ft() - 0.55) / 0.45) : 0);
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.shield}
                            stroke-width={10}
                            stroke-opacity={0.28}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.shield}
                            stroke-width={4.2}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.5}
                            stroke-linecap="round"
                          />
                          <Show when={flareOp() > 0.01}>
                            <g opacity={flareOp()}>
                              <line
                                x1={Math.max(BOARD_PAD, bx() - flareSpan())}
                                y1={targetY()}
                                x2={Math.min(vb().width - BOARD_PAD, bx() + flareSpan())}
                                y2={targetY()}
                                stroke={PALETTE.shield}
                                stroke-width={lerp(10, 4, easeOutCubic(ft()))}
                                stroke-opacity={0.48}
                                stroke-linecap="round"
                              />
                              <polygon
                                points={`${bx()},${targetY() - flareDiamond()} ${bx() + flareDiamond() * 1.45},${targetY()} ${bx()},${targetY() + flareDiamond()} ${bx() - flareDiamond() * 1.45},${targetY()}`}
                                fill={PALETTE.slab}
                                stroke={PALETTE.shield}
                                stroke-width={2}
                              />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Outgoing Rail Cannon Vermilion Lance sweeping cleanly from firing cannon to `boardEdgeY()` (into EngagementBus!) */}
                  <Show when={beam().kind === "damage_out"}>
                    {(() => {
                      const edgeY = () => boardEdgeY();
                      const headY = () => lerp(by(), edgeY(), beam().sweepT);
                      const muzzleR = () => lerp(16, 28, easeOutCubic(beam().sweepT));
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.dmg}
                            stroke-width={10}
                            stroke-opacity={0.28}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.dmg}
                            stroke-width={4.2}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.6}
                            stroke-linecap="round"
                          />
                          <circle
                            cx={bx()}
                            cy={by()}
                            r={muzzleR()}
                            fill="none"
                            stroke={PALETTE.dmg}
                            stroke-width={2.4}
                            opacity={1 - clamp01(beam().flareT)}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  <Show when={beam().kind === "cryo_out"}>
                    {(() => {
                      const edgeY = () => boardEdgeY();
                      const headY = () => lerp(by(), edgeY(), beam().sweepT);
                      const muzzleR = () => lerp(16, 26, easeOutCubic(beam().sweepT));
                      return (
                        <g>
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={beam().reflected ? "#67E8F9" : PALETTE.ice}
                            stroke-width={beam().reflected ? 10 : 9}
                            stroke-opacity={beam().reflected ? 0.38 : 0.32}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slow}
                            stroke-width={3.8}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.4}
                            stroke-linecap="round"
                          />
                          <circle
                            cx={bx()}
                            cy={by()}
                            r={muzzleR()}
                            fill="none"
                            stroke={beam().reflected ? PALETTE.reflector : PALETTE.slow}
                            stroke-width={2.2}
                            opacity={1 - clamp01(beam().flareT)}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Incoming Piercing Cryo Beam: ONE continuous column lance locking ice brackets onto EVERY struck tile,
                      sweeping off the far back edge when piercedThrough OR deflecting cleanly off Armor's front plate! */}
                  <Show when={beam().kind === "cryo_in"}>
                    {(() => {
                      const entryY = () => boardEdgeY();
                      const endY = () => beam().endY ?? by();
                      const dirSign = () => (props.side === "player" ? 1 : -1);
                      const headY = () => lerp(entryY(), endY(), beam().sweepT);
                      const pierced = () => Boolean(beam().piercedThrough);
                      const stopped = () => Boolean(beam().stoppedByArmor);
                      const tailY = () =>
                        pierced() ? lerp(entryY(), endY(), easeInOutQuad(beam().flareT) * 0.42) : entryY();
                      const headWisp = () =>
                        pierced() ? 1 - clamp01((beam().sweepT - 0.78) / 0.22) * 0.3 : 1;
                      const armorFt = () => beam().flareT;
                      const sparkSpread = () => lerp(14, 42, easeOutCubic(armorFt()));
                      const sparkRise = () => lerp(2, 16, easeOutCubic(armorFt()));
                      const sparkFade = () => clamp01(1 - armorFt() * 0.9);
                      const targets = () => beam().targets ?? [];
                      return (
                        <g>
                          {/* Soft violet-ice (or optical cyan on reflected bounce!) outer beam halo */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={beam().reflected ? "#67E8F9" : PALETTE.ice}
                            stroke-width={beam().reflected ? 10.5 : 9.5}
                            stroke-opacity={(beam().reflected ? 0.38 : 0.32) * headWisp()}
                            stroke-linecap="round"
                          />
                          {/* Crisp violet core lance */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slow}
                            stroke-width={3.8}
                            stroke-linecap="round"
                          />
                          {/* Bright crystalline white filament */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.45}
                            stroke-opacity={0.9 * headWisp()}
                            stroke-linecap="round"
                          />

                          {/* Pierced-through travelling crystalline spearhead sailing cleanly off the far back edge */}
                          <Show when={pierced()}>
                            <polygon
                              points={`${bx()},${headY() + dirSign() * 11} ${bx() + 5.5},${headY() - dirSign() * 3} ${bx()},${headY() + dirSign() * 1} ${bx() - 5.5},${headY() - dirSign() * 3}`}
                              fill={PALETTE.slow}
                              stroke={PALETTE.slab}
                              stroke-width={1}
                              stroke-linejoin="round"
                              opacity={0.94 * headWisp()}
                            />
                          </Show>

                          {/* Sequential per-tile ice burst + locking corner brackets on EVERY struck tile */}
                          <For each={targets()} keyed={(t) => t.key}>
                            {(tgt) => {
                              const ft = () => tgt().flareT;
                              const burstSize = () => lerp(13, 32, easeOutCubic(ft()));
                              const bracketOffset = () => lerp(34, 22, easeOutBack(clamp01(ft() / 0.55)));
                              return (
                                <Show when={ft() > 0}>
                                  <g>
                                    <polygon
                                      points={`${tgt().x},${tgt().y - burstSize()} ${tgt().x + burstSize()},${tgt().y} ${tgt().x},${tgt().y + burstSize()} ${tgt().x - burstSize()},${tgt().y}`}
                                      fill={PALETTE.ice}
                                      fill-opacity={(1 - ft()) * 0.34}
                                      stroke={PALETTE.slow}
                                      stroke-width={2.1}
                                      opacity={1 - ft() * 0.85}
                                    />
                                    <g
                                      stroke={PALETTE.ice}
                                      stroke-width={2.8}
                                      stroke-linecap="round"
                                      stroke-linejoin="round"
                                      fill="none"
                                    >
                                      <For each={CRYO_LOCK_CORNERS} keyed={(cn) => cn.key}>
                                        {(cn) => {
                                          const cxp = () => tgt().x + cn().sx * bracketOffset();
                                          const cyp = () => tgt().y + cn().sy * bracketOffset();
                                          const arm = 9;
                                          return (
                                            <polyline
                                              points={`${cxp() - cn().sx * arm},${cyp()} ${cxp()},${cyp()} ${cxp()},${cyp() - cn().sy * arm}`}
                                            />
                                          );
                                        }}
                                      </For>
                                    </g>
                                  </g>
                                </Show>
                              );
                            }}
                          </For>

                          {/* Armor Deflection Shield Glint & Lateral Frost Sparks on the stopping Armor cell's front face! */}
                          <Show when={stopped() && armorFt() > 0}>
                            <g opacity={sparkFade()}>
                              {/* Luminous arched deflection barrier spanning the Armor tile's front edge */}
                              <path
                                d={`M ${(bx() - 36).toFixed(1)} ${(endY() + dirSign() * 5).toFixed(1)} Q ${bx().toFixed(1)} ${(endY() - dirSign() * 7).toFixed(1)} ${(bx() + 36).toFixed(1)} ${(endY() + dirSign() * 5).toFixed(1)}`}
                                fill="none"
                                stroke={PALETTE.ice}
                                stroke-width={7.5}
                                stroke-opacity={0.42}
                                stroke-linecap="round"
                              />
                              <path
                                d={`M ${(bx() - 34).toFixed(1)} ${(endY() + dirSign() * 4).toFixed(1)} Q ${bx().toFixed(1)} ${(endY() - dirSign() * 6).toFixed(1)} ${(bx() + 34).toFixed(1)} ${(endY() + dirSign() * 4).toFixed(1)}`}
                                fill="none"
                                stroke="#1E293B"
                                stroke-width={3.6}
                                stroke-linecap="round"
                              />
                              <path
                                d={`M ${(bx() - 32).toFixed(1)} ${(endY() + dirSign() * 3.5).toFixed(1)} Q ${bx().toFixed(1)} ${(endY() - dirSign() * 5.5).toFixed(1)} ${(bx() + 32).toFixed(1)} ${(endY() + dirSign() * 3.5).toFixed(1)}`}
                                fill="none"
                                stroke={PALETTE.slab}
                                stroke-width={1.7}
                                stroke-linecap="round"
                              />
                              {/* Bilateral frost-deflection sparks glancing cleanly off the Armor plate */}
                              <line
                                x1={bx() - 8}
                                y1={endY() - dirSign() * 2}
                                x2={bx() - sparkSpread()}
                                y2={endY() - dirSign() * sparkRise()}
                                stroke={PALETTE.ice}
                                stroke-width={2.6}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() + 8}
                                y1={endY() - dirSign() * 2}
                                x2={bx() + sparkSpread()}
                                y2={endY() - dirSign() * sparkRise()}
                                stroke={PALETTE.ice}
                                stroke-width={2.6}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() - 12}
                                y1={endY() - dirSign() * 1}
                                x2={bx() - sparkSpread() * 0.78}
                                y2={endY() - dirSign() * (sparkRise() * 1.45)}
                                stroke={PALETTE.slab}
                                stroke-width={1.5}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() + 12}
                                y1={endY() - dirSign() * 1}
                                x2={bx() + sparkSpread() * 0.78}
                                y2={endY() - dirSign() * (sparkRise() * 1.45)}
                                stroke={PALETTE.slab}
                                stroke-width={1.5}
                                stroke-linecap="round"
                              />
                              {/* Crisp crystalline shield glint star right at the impact point */}
                              <polygon
                                points={`${bx()},${endY() - 10} ${bx() + 3.2},${endY() - 3.2} ${bx() + 10},${endY()} ${bx() + 3.2},${endY() + 3.2} ${bx()},${endY() + 10} ${bx() - 3.2},${endY() + 3.2} ${bx() - 10},${endY()} ${bx() - 3.2},${endY() - 3.2}`}
                                fill={PALETTE.slab}
                                stroke={PALETTE.ice}
                                stroke-width={1.2}
                              />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Cryo Miss Pass-Through: sweeps ALL THE WAY across empty column & cleanly off far back edge — ZERO impact flare! */}
                  <Show when={beam().kind === "cryo_miss_pass"}>
                    {(() => {
                      const entryY = () => boardEdgeY();
                      const exitY = () => (props.side === "player" ? vb().height + 18 : -18);
                      const dirSign = () => (props.side === "player" ? 1 : -1);
                      const headY = () => lerp(entryY(), exitY(), beam().sweepT);
                      const tailY = () => lerp(entryY(), exitY(), easeInOutQuad(beam().flareT) * 0.58);
                      const gradId = () => `${idPrefix()}-${beam().id}-pass`;
                      const headWisp = () => 1 - clamp01((beam().sweepT - 0.72) / 0.28) * 0.35;
                      return (
                        <g>
                          <defs>
                            <linearGradient
                              id={gradId()}
                              gradientUnits="userSpaceOnUse"
                              x1={bx()}
                              y1={tailY()}
                              x2={bx()}
                              y2={headY()}
                            >
                              <stop offset="0%" stop-color={PALETTE.slow} stop-opacity={0.28} />
                              <stop offset="52%" stop-color={PALETTE.slow} stop-opacity={0.94} />
                              <stop offset="88%" stop-color={PALETTE.ice} stop-opacity={0.85} />
                              <stop offset="100%" stop-color={PALETTE.ice} stop-opacity={0.45} />
                            </linearGradient>
                          </defs>
                          {/* Soft wispy violet-ice outer trail */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.ice}
                            stroke-width={8.5}
                            stroke-opacity={0.24 * headWisp()}
                            stroke-linecap="round"
                          />
                          {/* Tapered fading violet-ice beam */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={`url(#${gradId()})`}
                            stroke-width={3.6}
                            stroke-linecap="round"
                          />
                          {/* Bright crystalline inner filament */}
                          <line
                            x1={bx()}
                            y1={tailY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.slab}
                            stroke-width={1.3}
                            stroke-opacity={0.72 * headWisp()}
                            stroke-linecap="round"
                          />
                          {/* Sleek travelling spearhead tip sailing past the far back edge (NO impact flare!) */}
                          <polygon
                            points={`${bx()},${headY() + dirSign() * 11} ${bx() + 5.2},${headY() - dirSign() * 3} ${bx()},${headY() + dirSign() * 1} ${bx() - 5.2},${headY() - dirSign() * 3}`}
                            fill={PALETTE.slow}
                            stroke={PALETTE.slab}
                            stroke-width={1}
                            stroke-linejoin="round"
                            opacity={0.92 * headWisp()}
                          />
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Outgoing Siphon Tractor Beam: electric-magenta magnetic column beam + inward pull-back chevrons */}
                  <Show when={beam().kind === "siphon_out"}>
                    {(() => {
                      const edgeY = () => boardEdgeY();
                      const headY = () => lerp(by(), edgeY(), beam().sweepT);
                      const dirSign = () => (props.side === "player" ? -1 : 1);
                      const muzzleR = () => lerp(16, 28, easeOutCubic(beam().sweepT));
                      const pullT = () => beam().pullT ?? 0;
                      const showPullChev = () => Boolean(beam().hit) && pullT() > 0 && pullT() < 1;
                      const chevY = () => lerp(edgeY(), by(), easeInOutQuad(pullT()));
                      return (
                        <g>
                          {/* Soft electric-magenta (or optical cyan on reflected bounce!) tractor halo */}
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={beam().reflected ? "#67E8F9" : "#E879F9"}
                            stroke-width={11}
                            stroke-opacity={beam().reflected ? 0.38 : 0.32}
                            stroke-linecap="round"
                          />
                          {/* Crisp electric-magenta tractor beam */}
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.siphon}
                            stroke-width={4}
                            stroke-dasharray="9 5"
                            stroke-linecap="round"
                          />
                          {/* Luminous center filament */}
                          <line
                            x1={bx()}
                            y1={by()}
                            x2={bx()}
                            y2={headY()}
                            stroke="#F5D0FE"
                            stroke-width={1.6}
                            stroke-linecap="round"
                          />
                          {/* Dish emission ring */}
                          <circle
                            cx={bx()}
                            cy={by()}
                            r={muzzleR()}
                            fill="none"
                            stroke={beam().reflected ? PALETTE.reflector : PALETTE.siphon}
                            stroke-width={2.3}
                            opacity={1 - clamp01(beam().flareT)}
                          />
                          {/* Returning magnetic pull chevron riding along the beam into the receiver */}
                          <Show when={showPullChev()}>
                            <g opacity={Math.sin(pullT() * Math.PI)}>
                              <polyline
                                points={`${bx() - 10},${chevY() + dirSign() * 7} ${bx()},${chevY() - dirSign() * 4} ${bx() + 10},${chevY() + dirSign() * 7}`}
                                fill="none"
                                stroke={PALETTE.siphon}
                                stroke-width={3}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                              <polyline
                                points={`${bx() - 7},${chevY() + dirSign() * 14} ${bx()},${chevY() + dirSign() * 4} ${bx() + 7},${chevY() + dirSign() * 14}`}
                                fill="none"
                                stroke="#F5D0FE"
                                stroke-width={2}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Incoming Siphon Tractor Beam: sweeps down target column, locks magnetic ring on victim orb, or deflects off Armor */}
                  <Show when={beam().kind === "siphon_in"}>
                    {(() => {
                      const entryY = () => boardEdgeY();
                      const endY = () => beam().endY ?? by();
                      const dirSign = () => (props.side === "player" ? 1 : -1);
                      const headY = () => lerp(entryY(), endY(), beam().sweepT);
                      const hit = () => Boolean(beam().hit);
                      const stopped = () => Boolean(beam().stoppedByArmor);
                      const ft = () => beam().flareT;
                      const lockR = () => lerp(35, 20, easeOutBack(clamp01(ft() / 0.55)));
                      const pulseR = () => lerp(16, 38, easeOutCubic(ft()));
                      const lockBracket = () => lerp(34, 22, easeOutBack(clamp01(ft() / 0.5)));
                      const sparkSpread = () => lerp(14, 40, easeOutCubic(ft()));
                      const sparkRise = () => lerp(2, 15, easeOutCubic(ft()));
                      const pullT = () => beam().pullT ?? 0;
                      const pullRingY = () => lerp(endY(), entryY(), easeInOutQuad(pullT()));
                      return (
                        <g>
                          {/* Soft electric-magenta (or optical cyan on reflected bounce!) outer halo */}
                          <line
                            x1={bx()}
                            y1={entryY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={beam().reflected ? "#67E8F9" : "#E879F9"}
                            stroke-width={10.5}
                            stroke-opacity={hit() ? (beam().reflected ? 0.4 : 0.34) : 0.24}
                            stroke-linecap="round"
                          />
                          {/* Crisp electric-magenta tractor beam */}
                          <line
                            x1={bx()}
                            y1={entryY()}
                            x2={bx()}
                            y2={headY()}
                            stroke={PALETTE.siphon}
                            stroke-width={hit() ? 4 : 3.2}
                            stroke-dasharray="9 5"
                            stroke-linecap="round"
                          />
                          {/* Bright magenta-white inner filament */}
                          <line
                            x1={bx()}
                            y1={entryY()}
                            x2={bx()}
                            y2={headY()}
                            stroke="#F5D0FE"
                            stroke-width={1.5}
                            stroke-linecap="round"
                          />
                          {/* Crisp magnetic tractor lock-on & pickup pulse at victim orb! */}
                          <Show when={hit() && ft() > 0}>
                            <g opacity={clamp01(1 - ft() * 0.78)}>
                              {/* Expanding bright pickup flash ring */}
                              <circle
                                cx={bx()}
                                cy={endY()}
                                r={pulseR()}
                                fill="none"
                                stroke="#F5D0FE"
                                stroke-width={lerp(4.2, 1.2, easeOutCubic(ft()))}
                                opacity={clamp01(1 - ft() * 0.95)}
                              />
                              {/* Contracting magnetic tractor capture ring */}
                              <circle
                                cx={bx()}
                                cy={endY()}
                                r={lockR()}
                                fill="#E879F9"
                                fill-opacity={0.22}
                                stroke={PALETTE.siphon}
                                stroke-width={2.8}
                                stroke-dasharray="10 5"
                              />
                              {/* 4 snapping corner lock-on reticle brackets */}
                              <g
                                stroke={beam().reflected ? "#67E8F9" : "#F5D0FE"}
                                stroke-width={2.4}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                fill="none"
                              >
                                <For each={CRYO_LOCK_CORNERS} keyed={(cn) => cn.key}>
                                  {(cn) => {
                                    const cxp = () => bx() + cn().sx * lockBracket();
                                    const cyp = () => endY() + cn().sy * lockBracket();
                                    const arm = 7.5;
                                    return (
                                      <polyline
                                        points={`${cxp() - cn().sx * arm},${cyp()} ${cxp()},${cyp()} ${cxp()},${cyp() - cn().sy * arm}`}
                                      />
                                    );
                                  }}
                                </For>
                              </g>
                            </g>
                          </Show>
                          {/* Tractor-pull glow trailing behind the lifted victim orb */}
                          <Show when={hit() && pullT() > 0 && pullT() < 1}>
                            <circle
                              cx={bx()}
                              cy={pullRingY()}
                              r={23}
                              fill="#E879F9"
                              fill-opacity={0.28 * Math.sin(pullT() * Math.PI)}
                              stroke={PALETTE.siphon}
                              stroke-width={2.2}
                              opacity={Math.sin(pullT() * Math.PI)}
                            />
                          </Show>
                          {/* Armor deflection barrier glint on stopped Siphon */}
                          <Show when={stopped() && ft() > 0}>
                            <g opacity={clamp01(1 - ft() * 0.9)}>
                              <path
                                d={`M ${(bx() - 34).toFixed(1)} ${(endY() + dirSign() * 4).toFixed(1)} Q ${bx().toFixed(1)} ${(endY() - dirSign() * 6).toFixed(1)} ${(bx() + 34).toFixed(1)} ${(endY() + dirSign() * 4).toFixed(1)}`}
                                fill="none"
                                stroke="#E879F9"
                                stroke-width={7}
                                stroke-opacity={0.42}
                                stroke-linecap="round"
                              />
                              <path
                                d={`M ${(bx() - 32).toFixed(1)} ${(endY() + dirSign() * 3.5).toFixed(1)} Q ${bx().toFixed(1)} ${(endY() - dirSign() * 5.5).toFixed(1)} ${(bx() + 32).toFixed(1)} ${(endY() + dirSign() * 3.5).toFixed(1)}`}
                                fill="none"
                                stroke="#1E293B"
                                stroke-width={3.4}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() - 8}
                                y1={endY() - dirSign() * 2}
                                x2={bx() - sparkSpread()}
                                y2={endY() - dirSign() * sparkRise()}
                                stroke="#E879F9"
                                stroke-width={2.4}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() + 8}
                                y1={endY() - dirSign() * 2}
                                x2={bx() + sparkSpread()}
                                y2={endY() - dirSign() * sparkRise()}
                                stroke="#E879F9"
                                stroke-width={2.4}
                                stroke-linecap="round"
                              />
                            </g>
                          </Show>
                        </g>
                      );
                    })()}
                  </Show>

                  {/* Reflector Mirror-Spark Flash: crisp polished silver-cyan optical prism ring, star & glancing sparks */}
                  <Show when={beam().kind === "reflect_flash"}>
                    {(() => {
                      const ft = () => beam().flareT;
                      const dirSign = () => (props.side === "player" ? 1 : -1);
                      const ringR = () => lerp(10, 34, easeOutCubic(ft()));
                      const starR = () => lerp(10, 26, easeOutCubic(ft()));
                      const spread = () => lerp(16, 48, easeOutCubic(ft()));
                      const rise = () => lerp(3, 22, easeOutCubic(ft()));
                      const accent = () => (beam().beamKind === "siphon" ? PALETTE.siphon : PALETTE.slow);
                      return (
                        <g>
                          {/* Expanding silver-cyan optical prism ring on the mirror impact point */}
                          <circle
                            cx={bx()}
                            cy={by()}
                            r={ringR()}
                            fill="#A5F3FC"
                            fill-opacity={(1 - ft()) * 0.24}
                            stroke="#67E8F9"
                            stroke-width={lerp(4.4, 1.4, easeOutCubic(ft()))}
                            opacity={clamp01(1 - ft() * 0.85)}
                          />
                          <circle
                            cx={bx()}
                            cy={by()}
                            r={ringR() * 0.72}
                            fill="none"
                            stroke="#FFFFFF"
                            stroke-width={lerp(2.2, 0.8, easeOutCubic(ft()))}
                            opacity={clamp01(1 - ft() * 0.92)}
                          />
                          {/* Mirror surface sheen flare */}
                          <line
                            x1={bx() - lerp(20, 42, easeOutCubic(ft()))}
                            y1={by()}
                            x2={bx() + lerp(20, 42, easeOutCubic(ft()))}
                            y2={by()}
                            stroke="#67E8F9"
                            stroke-width={lerp(8, 2.6, ft())}
                            stroke-opacity={0.86}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx() - 30}
                            y1={by()}
                            x2={bx() + 30}
                            y2={by()}
                            stroke="#FFFFFF"
                            stroke-width={2.6}
                            stroke-linecap="round"
                          />
                          {/* Bilateral optical prism reflection rays */}
                          <line
                            x1={bx() - 6}
                            y1={by()}
                            x2={bx() - spread()}
                            y2={by() - dirSign() * rise()}
                            stroke={PALETTE.reflector}
                            stroke-width={2.8}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx() + 6}
                            y1={by()}
                            x2={bx() + spread()}
                            y2={by() - dirSign() * rise()}
                            stroke={PALETTE.reflector}
                            stroke-width={2.8}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx() - 10}
                            y1={by()}
                            x2={bx() - spread() * 0.72}
                            y2={by() - dirSign() * rise() * 1.45}
                            stroke={accent()}
                            stroke-width={2}
                            stroke-linecap="round"
                          />
                          <line
                            x1={bx() + 10}
                            y1={by()}
                            x2={bx() + spread() * 0.72}
                            y2={by() - dirSign() * rise() * 1.45}
                            stroke={accent()}
                            stroke-width={2}
                            stroke-linecap="round"
                          />
                          {/* Crisp 4-point optical specular star right on the mirror face */}
                          <polygon
                            points={`${bx()},${by() - starR()} ${bx() + starR() * 0.28},${by() - starR() * 0.28} ${bx() + starR()},${by()} ${bx() + starR() * 0.28},${by() + starR() * 0.28} ${bx()},${by() + starR()} ${bx() - starR() * 0.28},${by() + starR() * 0.28} ${bx() - starR()},${by()} ${bx() - starR() * 0.28},${by() - starR() * 0.28}`}
                            fill="#FFFFFF"
                            stroke={PALETTE.reflector}
                            stroke-width={1.7}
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

      {/* Impact FX: Shield Plate Wave (`shields`) */}
      <Show when={impactFxItems().length > 0}>
        <g pointer-events="none">
          <For each={impactFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              const t = () => fx().t;
              const fade = () => 1 - clamp01((t() - 0.65) / 0.35);
              return (
                <g opacity={fade()}>
                  <Show when={fx().kind === "shield"}>
                    <rect
                      x={fx().x - 26 - easeOutCubic(t()) * 14}
                      y={fx().y - 26 - easeOutCubic(t()) * 14}
                      width={52 + easeOutCubic(t()) * 28}
                      height={52 + easeOutCubic(t()) * 28}
                      rx={8}
                      fill="rgba(36, 86, 214, 0.12)"
                      stroke={PALETTE.shield}
                      stroke-width={2.6}
                    />
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Shift FX: Expanding Corner Reticle Brackets, Violet-Amber Schematic Halo, Flip Arrows & Rotation Arc */}
      <Show when={shiftFxItems().length > 0}>
        <g pointer-events="none">
          <For each={shiftFxItems()} keyed={(fx) => fx.id}>
            {(fx) => {
              const pad = () => fx().reticlePad;
              const rx0 = () => Math.max(2, fx().bbox.x - pad());
              const ry0 = () => Math.max(2, fx().bbox.y - pad());
              const rx1 = () => Math.min(vb().width - 2, fx().bbox.x + fx().bbox.width + pad());
              const ry1 = () => Math.min(vb().height - 2, fx().bbox.y + fx().bbox.height + pad());
              const arm = 18;
              const badgeW = () => Math.max(48, fx().badgeText.length * 6.4 + 14);
              const badgeX = () => Math.min(Math.max(4, rx1() - badgeW()), vb().width - badgeW() - 4);
              const badgeY = () => (ry0() - 10 < 4 ? Math.min(vb().height - 20, ry1() - 8) : ry0() - 10);
              return (
                <g>
                  {/* Pulsing violet-amber schematic halo around the shifting rival polyomino */}
                  <Show when={fx().rewireOp > 0.01 && fx().slabPath}>
                    <g opacity={fx().rewireOp}>
                      <path
                        d={fx().slabPath!}
                        fill="#F59E0B"
                        fill-opacity={lerp(0.05, 0.14, fx().pulse)}
                        stroke="#F59E0B"
                        stroke-width={lerp(6, 10.5, fx().pulse)}
                        stroke-linejoin="round"
                        stroke-opacity={lerp(0.36, 0.68, fx().pulse)}
                      />
                      <path
                        d={fx().slabPath!}
                        fill="none"
                        stroke={PALETTE.slow}
                        stroke-width={3}
                        stroke-linejoin="round"
                        opacity={0.95}
                      />
                    </g>
                  </Show>

                  {/* Expanding / Locking 4-Corner Reticle Brackets (┏ ┓ ┗ ┛) around full polyomino bbox */}
                  <Show when={fx().rewireOp > 0.01}>
                    <g opacity={fx().rewireOp}>
                      {/* Bone-white cutout backing for razor-sharp figure-ground contrast */}
                      <g
                        fill="none"
                        stroke={PALETTE.slab}
                        stroke-width={6}
                        stroke-linecap="square"
                        stroke-linejoin="miter"
                        opacity={0.9}
                      >
                        <path d={`M ${rx0().toFixed(1)} ${(ry0() + arm).toFixed(1)} L ${rx0().toFixed(1)} ${ry0().toFixed(1)} L ${(rx0() + arm).toFixed(1)} ${ry0().toFixed(1)}`} />
                        <path d={`M ${(rx1() - arm).toFixed(1)} ${ry0().toFixed(1)} L ${rx1().toFixed(1)} ${ry0().toFixed(1)} L ${rx1().toFixed(1)} ${(ry0() + arm).toFixed(1)}`} />
                        <path d={`M ${rx1().toFixed(1)} ${(ry1() - arm).toFixed(1)} L ${rx1().toFixed(1)} ${ry1().toFixed(1)} L ${(rx1() - arm).toFixed(1)} ${ry1().toFixed(1)}`} />
                        <path d={`M ${(rx0() + arm).toFixed(1)} ${ry1().toFixed(1)} L ${rx0().toFixed(1)} ${ry1().toFixed(1)} L ${rx0().toFixed(1)} ${(ry1() - arm).toFixed(1)}`} />
                      </g>
                      {/* Bold Braun violet + amber locking reticle brackets */}
                      <g
                        fill="none"
                        stroke={PALETTE.slow}
                        stroke-width={3.2}
                        stroke-linecap="square"
                        stroke-linejoin="miter"
                      >
                        <path d={`M ${rx0().toFixed(1)} ${(ry0() + arm).toFixed(1)} L ${rx0().toFixed(1)} ${ry0().toFixed(1)} L ${(rx0() + arm).toFixed(1)} ${ry0().toFixed(1)}`} />
                        <path d={`M ${(rx1() - arm).toFixed(1)} ${ry0().toFixed(1)} L ${rx1().toFixed(1)} ${ry0().toFixed(1)} L ${rx1().toFixed(1)} ${(ry0() + arm).toFixed(1)}`} />
                        <path d={`M ${rx1().toFixed(1)} ${(ry1() - arm).toFixed(1)} L ${rx1().toFixed(1)} ${ry1().toFixed(1)} L ${(rx1() - arm).toFixed(1)} ${ry1().toFixed(1)}`} />
                        <path d={`M ${(rx0() + arm).toFixed(1)} ${ry1().toFixed(1)} L ${rx0().toFixed(1)} ${ry1().toFixed(1)} L ${rx0().toFixed(1)} ${(ry1() - arm).toFixed(1)}`} />
                      </g>
                      {/* Warm amber corner detent nodes */}
                      <circle cx={rx0()} cy={ry0()} r={2.8} fill="#F59E0B" stroke="#231F2C" stroke-width={0.9} />
                      <circle cx={rx1()} cy={ry0()} r={2.8} fill="#F59E0B" stroke="#231F2C" stroke-width={0.9} />
                      <circle cx={rx1()} cy={ry1()} r={2.8} fill="#F59E0B" stroke="#231F2C" stroke-width={0.9} />
                      <circle cx={rx0()} cy={ry1()} r={2.8} fill="#F59E0B" stroke="#231F2C" stroke-width={0.9} />
                    </g>
                  </Show>

                  <Switch>
                    {/* Tile Rotation & Horizontal Mirror-Flip Cues */}
                    <Match when={fx().kind === "rotate"}>
                      {(() => {
                        const arcR = 72;
                        const startDeg = () => fx().arcStartDeg ?? 180;
                        const endDeg = () => fx().arcEndDeg ?? 90;
                        const ccw = () => Boolean(fx().arcCcw);
                        const headDeg = () => {
                          const cur = fx().arcCurrentDeg ?? endDeg();
                          const s = startDeg();
                          // Ensure a crisp minimum 16° visible arc span even near start of turn
                          if (Math.abs(cur - s) < 16) return s + (ccw() ? -16 : 16);
                          return cur;
                        };
                        const guidePath = () => buildCircularArcPath(fx().x, fx().y, arcR, startDeg(), endDeg(), ccw());
                        const activePath = () => buildCircularArcPath(fx().x, fx().y, arcR, startDeg(), headDeg(), ccw());
                        const headPos = () => {
                          const rad = (headDeg() * Math.PI) / 180;
                          return {
                            x: fx().x + arcR * Math.cos(rad),
                            y: fx().y + arcR * Math.sin(rad),
                            tangentDeg: headDeg() + (ccw() ? -90 : 90),
                          };
                        };
                        return (
                          <Show when={fx().fadeOp > 0.01}>
                            <g opacity={fx().fadeOp}>
                              {/* Pure / combined rotation sweep arc (only when rotation actually changed) */}
                              <Show when={fx().hasRotation}>
                                {/* Subtle dashed full-sweep guide arc */}
                                <path
                                  d={guidePath()}
                                  fill="none"
                                  stroke={PALETTE.ink2}
                                  stroke-width={1.6}
                                  stroke-dasharray="4 3.5"
                                  stroke-linecap="round"
                                  opacity={0.42}
                                />
                                {/* Crisp bone-white halo beneath directional sweep arc */}
                                <path
                                  d={activePath()}
                                  fill="none"
                                  stroke={PALETTE.slab}
                                  stroke-width={5.4}
                                  stroke-linecap="round"
                                  opacity={0.85}
                                />
                                {/* Bold Braun ink directional rotation arc */}
                                <path
                                  d={activePath()}
                                  fill="none"
                                  stroke={PALETTE.ink}
                                  stroke-width={2.6}
                                  stroke-linecap="round"
                                />
                                {/* Razor-sharp directional arrowhead tangent to leading end of turn */}
                                <polygon
                                  points="-5.5,-4.4 6,0 -5.5,4.4 -2.8,0"
                                  fill={PALETTE.ink}
                                  stroke={PALETTE.slab}
                                  stroke-width={1.1}
                                  stroke-linejoin="round"
                                  transform={`translate(${headPos().x.toFixed(1)}, ${headPos().y.toFixed(1)}) rotate(${headPos().tangentDeg.toFixed(1)})`}
                                />
                              </Show>

                              {/* Crisp horizontal mirror-flip cue (`⇄`) when rival flips a tile */}
                              <Show when={fx().isFlip}>
                                <g transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)})`}>
                                  <line
                                    x1={-22}
                                    y1={0}
                                    x2={22}
                                    y2={0}
                                    stroke={PALETTE.slab}
                                    stroke-width={5.4}
                                    stroke-linecap="round"
                                    opacity={0.88}
                                  />
                                  <line
                                    x1={-22}
                                    y1={0}
                                    x2={22}
                                    y2={0}
                                    stroke={PALETTE.slow}
                                    stroke-width={2.6}
                                    stroke-linecap="round"
                                  />
                                  <polygon
                                    points="-28,0 -18,-5.2 -20.5,0 -18,5.2"
                                    fill={PALETTE.slow}
                                    stroke={PALETTE.slab}
                                    stroke-width={1.1}
                                    stroke-linejoin="round"
                                  />
                                  <polygon
                                    points="28,0 18,-5.2 20.5,0 18,5.2"
                                    fill={PALETTE.slow}
                                    stroke={PALETTE.slab}
                                    stroke-width={1.1}
                                    stroke-linejoin="round"
                                  />
                                </g>
                              </Show>
                            </g>
                          </Show>
                        );
                      })()}
                    </Match>

                    {/* Newly Placed / Upgraded Module: crisp subtle mechanical settle halo tracing its exact slab */}
                    <Match when={fx().kind === "place" || fx().kind === "upgrade"}>
                      {(() => {
                        const s = () => lerp(1.0, 1.055, easeOutCubic(fx().ringT));
                        const sw = () => lerp(4.6, 1.2, easeOutCubic(fx().ringT));
                        return (
                          <Show when={fx().fadeOp > 0.01 && fx().slabPath}>
                            <path
                              d={fx().slabPath!}
                              fill="none"
                              stroke={PALETTE.ink}
                              stroke-width={sw()}
                              stroke-linejoin="round"
                              opacity={fx().fadeOp}
                              transform={`translate(${fx().x.toFixed(1)}, ${fx().y.toFixed(1)}) scale(${s().toFixed(4)}) translate(${(-fx().x).toFixed(1)}, ${(-fx().y).toFixed(1)})`}
                            />
                          </Show>
                        );
                      })()}
                    </Match>

                    {/* Standalone removal: quiet fading ring */}
                    <Match when={fx().kind === "remove"}>
                      <Show when={fx().fadeOp > 0.01}>
                        <circle
                          cx={fx().x}
                          cy={fx().y}
                          r={lerp(24, 52, easeOutCubic(fx().ringT))}
                          fill="none"
                          stroke={PALETTE.ink2}
                          stroke-width={2}
                          stroke-dasharray="5 4"
                          opacity={fx().fadeOp}
                        />
                      </Show>
                    </Match>
                  </Switch>

                  {/* Crisp compact reticle action tag (＋ NEW / ＋ SWAP / ⇄ FLIP / ↻ TURN) */}
                  <Show when={fx().rewireOp > 0.02}>
                    <g opacity={fx().rewireOp}>
                      <rect
                        x={badgeX()}
                        y={badgeY()}
                        width={badgeW()}
                        height={18}
                        rx={3.5}
                        fill="#231F2C"
                        stroke="#F59E0B"
                        stroke-width={1.4}
                      />
                      <text
                        x={badgeX() + badgeW() / 2}
                        y={badgeY() + 9.4}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-mono)"
                        font-size="9"
                        font-weight={800}
                        letter-spacing="0.04em"
                      >
                        {fx().badgeText}
                      </text>
                    </g>
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 6B: Unified Front-Edge Cobalt Shield Barrier
          - Preview (planning & `flow` before `shields`): ALWAYS crisp DASHED cobalt barrier on BOTH boards!
          - Live (`shields` onward): seamlessly solidifies into BOLD SOLID chamfered cobalt armor plate on BOTH boards (even if unused!), flashing on block!
         ===================================================================== */}
      <Show when={props.shieldBanner}>
        {(banner) => {
          const isContested = () => banner().blocked > 0 || banner().incomingRaw > 0;
          const isLive = () => banner().mode === "live";
          const cx = () => vb().width / 2;
          const by = () => shieldBarrierY();
          const barW = () => vb().width - BOARD_PAD * 2;
          const barX0 = () => cx() - barW() / 2;
          const barX1 = () => cx() + barW() / 2;
          const barH = 5.5;
          const chamfer = 3.5;
          const solidPlatePath = () =>
            `M ${(barX0() + chamfer).toFixed(1)} ${(by() - barH / 2).toFixed(1)} ` +
            `L ${(barX1() - chamfer).toFixed(1)} ${(by() - barH / 2).toFixed(1)} ` +
            `L ${barX1().toFixed(1)} ${by().toFixed(1)} ` +
            `L ${(barX1() - chamfer).toFixed(1)} ${(by() + barH / 2).toFixed(1)} ` +
            `L ${(barX0() + chamfer).toFixed(1)} ${(by() + barH / 2).toFixed(1)} ` +
            `L ${barX0().toFixed(1)} ${by().toFixed(1)} Z`;

          const outSign = () => (props.side === "player" ? -1 : 1);
          const spInfo = () => liveShieldPhaseInfo();
          const inShift = () => Boolean(animNow()?.hasShift && animNow()?.phase === "shift");
          const shiftFade = () => (inShift() ? 1 - clamp01(shiftProgress() / 0.28) : 1);
          const solidT = () => (isLive() ? spInfo().solidT : 0);

          const groupOpacity = () => {
            if (!isLive()) return 1;
            const info = spInfo();
            if (!isContested() && info.unusedFadeT > 0) {
              return lerp(1, 0.22, easeOutCubic(info.unusedFadeT)) * shiftFade();
            }
            return shiftFade();
          };

          const previewLabelText = () => {
            const b = banner();
            return isContested() ? `⛨ ${b.amount}` : `⛨ ${b.amount} ⊘`;
          };
          const liveLabelText = () => `⛨ ${banner().amount}`;

          const ariaText = () => {
            const b = banner();
            if (isContested()) {
              return b.blocked < b.incomingRaw
                ? `Shield ${b.amount} blocks ${b.blocked} of ${b.incomingRaw} damage`
                : `Shield ${b.amount} blocks ${b.blocked} damage`;
            }
            return `Shield ${b.amount} uncontested`;
          };

          const previewPillW = () => Math.max(52, Math.min(barW() - 16, Math.round(previewLabelText().length * 8.4 + 22)));
          const livePillW = () => Math.max(52, Math.min(barW() - 16, Math.round(liveLabelText().length * 8.4 + 22)));
          const hitShimmer = () => spInfo().deflectT > 0 && banner().blocked > 0;

          return (
            <Show when={groupOpacity() > 0.01}>
              <g pointer-events="none" opacity={groupOpacity()} aria-label={ariaText()}>
                {/* DASHED PREVIEW LAYER (planning & `flow`; cross-fades cleanly out as solid barrier locks in!) */}
                <Show when={solidT() < 0.99}>
                  <g opacity={1 - solidT()}>
                    <rect
                      x={barX0()}
                      y={by() - 3}
                      width={barW()}
                      height={6}
                      rx={1.5}
                      fill="rgba(36, 86, 214, 0.09)"
                      stroke={PALETTE.shield}
                      stroke-width={1.6}
                      stroke-dasharray="7 5"
                      stroke-opacity={0.86}
                    />
                    <rect
                      x={cx() - previewPillW() / 2}
                      y={by() - 10}
                      width={previewPillW()}
                      height={20}
                      rx={4}
                      fill="#F4F6FC"
                      stroke={PALETTE.shield}
                      stroke-width={1.5}
                      stroke-dasharray="4.5 3"
                      stroke-opacity={0.92}
                    />
                    <text
                      x={cx()}
                      y={by() + 0.6}
                      text-anchor="middle"
                      dominant-baseline="central"
                      fill="#2B52B8"
                      font-family="var(--font-sans)"
                      font-size="11.5"
                      font-weight={800}
                      letter-spacing="0.02em"
                    >
                      {previewLabelText()}
                    </text>
                  </g>
                </Show>

                {/* SOLID APPLIED LAYER (locks in SOLID during `shields` for BOTH Player & Rival, even if unused!) */}
                <Show when={solidT() > 0.01}>
                  <g opacity={solidT()}>
                    {/* Live lock-in glow (`shields`) & impact deflection shimmer (opposing `offense_*`) */}
                    <line
                      x1={barX0() + 4}
                      y1={by()}
                      x2={barX1() - 4}
                      y2={by()}
                      stroke={hitShimmer() ? "#60A5FA" : PALETTE.shield}
                      stroke-width={
                        hitShimmer()
                          ? lerp(16, 8, easeOutCubic(spInfo().deflectT))
                          : spInfo().lockPulseT > 0
                            ? lerp(16, 9, easeOutCubic(spInfo().lockPulseT))
                            : 9
                      }
                      stroke-opacity={
                        hitShimmer()
                          ? lerp(0.58, 0.2, spInfo().deflectT)
                          : spInfo().lockPulseT > 0
                            ? lerp(0.54, 0.24, spInfo().lockPulseT)
                            : 0.22
                      }
                      stroke-linecap="round"
                    />
                    <Show when={hitShimmer() && spInfo().deflectT < 1}>
                      <line
                        x1={cx() - (barW() * lerp(0.55, 1.06, easeOutCubic(spInfo().deflectT))) / 2}
                        y1={by() + outSign() * lerp(3, 15, easeOutCubic(spInfo().deflectT))}
                        x2={cx() + (barW() * lerp(0.55, 1.06, easeOutCubic(spInfo().deflectT))) / 2}
                        y2={by() + outSign() * lerp(3, 15, easeOutCubic(spInfo().deflectT))}
                        stroke="#93C5FD"
                        stroke-width={lerp(3, 1, easeOutCubic(spInfo().deflectT))}
                        stroke-opacity={(1 - spInfo().deflectT) * 0.88}
                        stroke-linecap="round"
                      />
                    </Show>

                    <path
                      d={solidPlatePath()}
                      fill={PALETTE.shield}
                      stroke={hitShimmer() ? "#DBEAFE" : PALETTE.slab}
                      stroke-width={hitShimmer() ? 1.4 : 1}
                      stroke-linejoin="round"
                    />
                    <rect
                      x={cx() - livePillW() / 2}
                      y={by() - 10}
                      width={livePillW()}
                      height={20}
                      rx={4}
                      fill={PALETTE.shield}
                      stroke={PALETTE.slab}
                      stroke-width={1.6}
                    />
                    <text
                      x={cx()}
                      y={by() + 0.6}
                      text-anchor="middle"
                      dominant-baseline="central"
                      fill={PALETTE.slab}
                      font-family="var(--font-sans)"
                      font-size="11.5"
                      font-weight={800}
                      letter-spacing="0.02em"
                    >
                      {liveLabelText()}
                    </text>
                  </g>
                </Show>
              </g>
            </Show>
          );
        }}
      </Show>

      {/* =====================================================================
          LAYER 6C: Incoming Rail Cannon Damage Rays Ending AT `shieldBarrierY()`
          with 3 Outcome-Specific Impact Animations (Blocked / Direct Hit / Partial Block)!
         ===================================================================== */}
      <Show when={incomingDamageFx().length > 0}>
        <g pointer-events="none">
          <For each={incomingDamageFx()} keyed={(fx) => fx.id}>
            {(fx) => {
              const bx = () => fx().x;
              const edgeY = () => boardEdgeY();
              const barrierY = () => shieldBarrierY();
              // Points INWARD into this board from `boardEdgeY()` past `shieldBarrierY()`
              const inSign = () => (props.side === "player" ? 1 : -1);
              const outSign = () => -inSign();
              const isFullBlock = () => fx().blocked > 0 && fx().hpLoss === 0;
              const isPartial = () => fx().blocked > 0 && fx().hpLoss > 0;
              const isDirectHit = () => fx().blocked === 0 && fx().hpLoss > 0;
              const ft = () => fx().flareT;
              const eF = () => easeOutCubic(ft());
              const headY = () => lerp(edgeY(), barrierY(), fx().sweepT);
              const impactFade = () => 1 - clamp01((ft() - 0.58) / 0.42);
              return (
                <g opacity={fx().opacity}>
                  {/* Incoming crimson railgun lance entering from EngagementBus cleanly to `shieldBarrierY()` */}
                  <line
                    x1={bx()}
                    y1={edgeY()}
                    x2={bx()}
                    y2={headY()}
                    stroke={PALETTE.dmg}
                    stroke-width={10}
                    stroke-opacity={0.28}
                    stroke-linecap="round"
                  />
                  <line
                    x1={bx()}
                    y1={edgeY()}
                    x2={bx()}
                    y2={headY()}
                    stroke={PALETTE.dmg}
                    stroke-width={4.2}
                    stroke-linecap="round"
                  />
                  <line
                    x1={bx()}
                    y1={edgeY()}
                    x2={bx()}
                    y2={headY()}
                    stroke={PALETTE.slab}
                    stroke-width={1.6}
                    stroke-linecap="round"
                  />

                  <Show when={ft() > 0}>
                    <g opacity={impactFade()}>
                      {/* 1. FULLY BLOCKED: beam stops dead AT `shieldBarrierY()`, wide glowing cobalt deflection arc + twin horizontal ricochet sparks! */}
                      <Show when={isFullBlock()}>
                        {(() => {
                          const arcW = () => lerp(18, 48, eF());
                          const skidStart = () => lerp(8, 28, eF());
                          const skidEnd = () => lerp(22, 56, eF());
                          return (
                            <g>
                              {/* Wide glowing cobalt deflection arc bowing against the incoming lance */}
                              <path
                                d={`M ${(bx() - arcW()).toFixed(1)},${(barrierY() + inSign() * 3).toFixed(1)} Q ${bx().toFixed(1)},${(barrierY() + outSign() * lerp(8, 16, eF())).toFixed(1)} ${(bx() + arcW()).toFixed(1)},${(barrierY() + inSign() * 3).toFixed(1)}`}
                                fill="none"
                                stroke={PALETTE.shield}
                                stroke-width={lerp(7, 2.2, eF())}
                                stroke-opacity={0.78}
                                stroke-linecap="round"
                              />
                              <path
                                d={`M ${(bx() - arcW() * 0.78).toFixed(1)},${(barrierY() + inSign() * 1.5).toFixed(1)} Q ${bx().toFixed(1)},${(barrierY() + outSign() * lerp(6, 12, eF())).toFixed(1)} ${(bx() + arcW() * 0.78).toFixed(1)},${(barrierY() + inSign() * 1.5).toFixed(1)}`}
                                fill="none"
                                stroke="#DBEAFE"
                                stroke-width={lerp(3, 1, eF())}
                                stroke-linecap="round"
                              />
                              {/* Twin horizontal cobalt-white ricochet sparks skidding sideways along the shield barrier */}
                              <line
                                x1={Math.max(BOARD_PAD, bx() - skidStart())}
                                y1={barrierY()}
                                x2={Math.max(BOARD_PAD, bx() - skidEnd())}
                                y2={barrierY()}
                                stroke="#93C5FD"
                                stroke-width={3.2}
                                stroke-linecap="round"
                              />
                              <line
                                x1={Math.min(vb().width - BOARD_PAD, bx() + skidStart())}
                                y1={barrierY()}
                                x2={Math.min(vb().width - BOARD_PAD, bx() + skidEnd())}
                                y2={barrierY()}
                                stroke="#93C5FD"
                                stroke-width={3.2}
                                stroke-linecap="round"
                              />
                              {/* Glancing angled sparks deflecting back out */}
                              <line
                                x1={bx() - 8}
                                y1={barrierY()}
                                x2={bx() - lerp(14, 30, eF())}
                                y2={barrierY() + outSign() * lerp(4, 13, eF())}
                                stroke={PALETTE.slab}
                                stroke-width={2}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() + 8}
                                y1={barrierY()}
                                x2={bx() + lerp(14, 30, eF())}
                                y2={barrierY() + outSign() * lerp(4, 13, eF())}
                                stroke={PALETTE.slab}
                                stroke-width={2}
                                stroke-linecap="round"
                              />
                              {/* Crisp white-cobalt impact anchor diamond */}
                              <polygon
                                points={`${bx()},${barrierY() - 7} ${bx() + 9},${barrierY()} ${bx()},${barrierY() + 7} ${bx() - 9},${barrierY()}`}
                                fill="#EFF6FF"
                                stroke={PALETTE.shield}
                                stroke-width={2}
                              />
                            </g>
                          );
                        })()}
                      </Show>

                      {/* 2. DIRECT UNBLOCKED HIT: sharp vermilion impact shock-cone + radial crimson flare & front-edge hull hit pulse! */}
                      <Show when={isDirectHit()}>
                        {(() => {
                          const barSpan = () => lerp(14, 54, eF());
                          const spikeLen = () => lerp(10, 28, eF());
                          const dia = () => lerp(8, 22, eF());
                          return (
                            <g>
                              {/* Front-edge hull hit pulse bar along `shieldBarrierY()` */}
                              <line
                                x1={Math.max(BOARD_PAD, bx() - barSpan())}
                                y1={barrierY()}
                                x2={Math.min(vb().width - BOARD_PAD, bx() + barSpan())}
                                y2={barrierY()}
                                stroke={PALETTE.dmg}
                                stroke-width={lerp(8.5, 2.5, eF())}
                                stroke-opacity={0.75}
                                stroke-linecap="round"
                              />
                              {/* Sharp vermilion inward shock-cone arc */}
                              <path
                                d={`M ${(bx() - lerp(12, 34, eF())).toFixed(1)},${(barrierY() + inSign() * 3).toFixed(1)} Q ${bx().toFixed(1)},${(barrierY() + inSign() * lerp(14, 30, eF())).toFixed(1)} ${(bx() + lerp(12, 34, eF())).toFixed(1)},${(barrierY() + inSign() * 3).toFixed(1)}`}
                                fill="rgba(222, 59, 38, 0.2)"
                                stroke={PALETTE.dmg}
                                stroke-width={lerp(3.6, 1.2, eF())}
                                stroke-linecap="round"
                              />
                              {/* 3 diverging crimson impact shock spikes punching inward */}
                              <line x1={bx()} y1={barrierY()} x2={bx()} y2={barrierY() + inSign() * spikeLen()} stroke="#FEF3C7" stroke-width={2.6} stroke-linecap="round" />
                              <line x1={bx()} y1={barrierY()} x2={bx() - spikeLen() * 0.72} y2={barrierY() + inSign() * spikeLen() * 0.78} stroke={PALETTE.dmg} stroke-width={2.8} stroke-linecap="round" />
                              <line x1={bx()} y1={barrierY()} x2={bx() + spikeLen() * 0.72} y2={barrierY() + inSign() * spikeLen() * 0.78} stroke={PALETTE.dmg} stroke-width={2.8} stroke-linecap="round" />
                              {/* Radial crimson shock diamond */}
                              <polygon
                                points={`${bx()},${barrierY() - dia() * 0.65} ${bx() + dia()},${barrierY()} ${bx()},${barrierY() + dia() * 0.85} ${bx() - dia()},${barrierY()}`}
                                fill="#FEE2E2"
                                fill-opacity={0.72 * (1 - eF() * 0.5)}
                                stroke={PALETTE.dmg}
                                stroke-width={2.2}
                              />
                            </g>
                          );
                        })()}
                      </Show>

                      {/* 3. PARTIAL BLOCK ("a bit of both"): cobalt shield-shatter crack + flying blue shards AT `shieldBarrierY()` AND narrowed vermilion breakthrough lance piercing +14px inward! */}
                      <Show when={isPartial()}>
                        {(() => {
                          const shardSpread = () => lerp(12, 44, eF());
                          const pierceY = () => barrierY() + inSign() * lerp(4, 15, easeOutCubic(clamp01(ft() / 0.45)));
                          const redBurst = () => lerp(7, 20, eF());
                          return (
                            <g>
                              {/* Cobalt shield-shatter crack lines flanking impact at `shieldBarrierY()` */}
                              <polyline
                                points={`${(bx() - 28).toFixed(1)},${(barrierY() + outSign() * 3).toFixed(1)} ${(bx() - 15).toFixed(1)},${(barrierY() + inSign() * 4).toFixed(1)} ${(bx() - 6).toFixed(1)},${barrierY().toFixed(1)}`}
                                fill="none"
                                stroke="#93C5FD"
                                stroke-width={2.6}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                              <polyline
                                points={`${(bx() + 28).toFixed(1)},${(barrierY() + outSign() * 3).toFixed(1)} ${(bx() + 15).toFixed(1)},${(barrierY() + inSign() * 4).toFixed(1)} ${(bx() + 6).toFixed(1)},${barrierY().toFixed(1)}`}
                                fill="none"
                                stroke="#93C5FD"
                                stroke-width={2.6}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                              {/* Deflecting blue barrier diamond shards scattering sideways */}
                              <polygon
                                points={`${bx() - shardSpread()},${barrierY() - 5} ${bx() - shardSpread() + 5},${barrierY()} ${bx() - shardSpread()},${barrierY() + 5} ${bx() - shardSpread() - 5},${barrierY()}`}
                                fill="#DBEAFE"
                                stroke={PALETTE.shield}
                                stroke-width={1.5}
                              />
                              <polygon
                                points={`${bx() + shardSpread()},${barrierY() - 5} ${bx() + shardSpread() + 5},${barrierY()} ${bx() + shardSpread()},${barrierY() + 5} ${bx() + shardSpread() - 5},${barrierY()}`}
                                fill="#DBEAFE"
                                stroke={PALETTE.shield}
                                stroke-width={1.5}
                              />
                              <line
                                x1={bx() - shardSpread() * 0.65}
                                y1={barrierY() + outSign() * 2}
                                x2={bx() - shardSpread() * 1.05}
                                y2={barrierY() + outSign() * lerp(5, 14, eF())}
                                stroke={PALETTE.shield}
                                stroke-width={2.4}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx() + shardSpread() * 0.65}
                                y1={barrierY() + outSign() * 2}
                                x2={bx() + shardSpread() * 1.05}
                                y2={barrierY() + outSign() * lerp(5, 14, eF())}
                                stroke={PALETTE.shield}
                                stroke-width={2.4}
                                stroke-linecap="round"
                              />
                              {/* Narrowed high-intensity vermilion breakthrough lance piercing slightly past cracked barrier (+14px inward!) */}
                              <line
                                x1={bx()}
                                y1={barrierY()}
                                x2={bx()}
                                y2={pierceY()}
                                stroke={PALETTE.dmg}
                                stroke-width={5.6}
                                stroke-opacity={0.45}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx()}
                                y1={barrierY()}
                                x2={bx()}
                                y2={pierceY()}
                                stroke={PALETTE.dmg}
                                stroke-width={2.8}
                                stroke-linecap="round"
                              />
                              <line
                                x1={bx()}
                                y1={barrierY()}
                                x2={bx()}
                                y2={pierceY()}
                                stroke="#FFFBEB"
                                stroke-width={1.2}
                                stroke-linecap="round"
                              />
                              {/* Sharp red breakthrough impact burst at tip */}
                              <polygon
                                points={`${bx()},${pierceY() - redBurst() * 0.55} ${bx() + redBurst() * 0.85},${pierceY()} ${bx()},${pierceY() + redBurst() * 0.7} ${bx() - redBurst() * 0.85},${pierceY()}`}
                                fill="#FEE2E2"
                                fill-opacity={0.78 * (1 - eF() * 0.45)}
                                stroke={PALETTE.dmg}
                                stroke-width={2}
                              />
                            </g>
                          );
                        })()}
                      </Show>
                    </g>
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* =====================================================================
          LAYER 6D: Lingering, Readable Floating Callout Badges (1.25s CSS Float)
         ===================================================================== */}
      <Show when={callouts().length > 0}>
        <g pointer-events="none">
          <For each={callouts()} keyed={(c) => c.id}>
            {(co) => {
              const isClash = () => co().variant === "clash";
              const pillW = () =>
                isClash()
                  ? Math.max(66, Math.round(co().text.length * 7.8 + 20))
                  : Math.max(30, Math.round(co().text.length * 7.8 + 16));
              const pillH = () => (isClash() ? 24 : 21);
              const sc = () => co().scale ?? 1;
              const delayStyle = () => (co().delayMs ? { "animation-delay": `${co().delayMs}ms` } : undefined);
              return (
                <g transform={`translate(${co().x.toFixed(1)}, ${co().y.toFixed(1)})`}>
                  <g class={["pcb-callout", { "pcb-callout--clash": isClash() }]} style={delayStyle()}>
                    <g transform={sc() !== 1 ? `scale(${sc().toFixed(2)})` : undefined}>
                      <Show when={isClash()}>
                        <rect
                          x={-pillW() / 2}
                          y={-pillH() / 2 + 2.2}
                          width={pillW()}
                          height={pillH()}
                          rx={5}
                          fill="rgba(29, 28, 26, 0.28)"
                        />
                        <rect
                          x={-pillW() / 2}
                          y={-pillH() / 2}
                          width={pillW()}
                          height={pillH()}
                          rx={5}
                          fill="none"
                          stroke={PALETTE.slab}
                          stroke-width={4.2}
                        />
                      </Show>
                      <rect
                        x={-pillW() / 2}
                        y={-pillH() / 2}
                        width={pillW()}
                        height={pillH()}
                        rx={isClash() ? 5 : 4.5}
                        fill={co().bg}
                        stroke={co().border}
                        stroke-width={isClash() ? 2 : 1.5}
                      />
                      <text
                        x={0}
                        y={0.6}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={co().color}
                        font-family="var(--font-mono)"
                        font-size="11.5"
                        font-weight={800}
                        letter-spacing={isClash() ? "0.03em" : undefined}
                      >
                        <Show when={isClash() && co().text.startsWith("✕")} fallback={co().text}>
                          <tspan fill="#FF6B57">✕</tspan>
                          {co().text.slice(1)}
                        </Show>
                      </text>
                    </g>
                  </g>
                </g>
              );
            }}
          </For>
        </g>
      </Show>
    </>
  );
}
