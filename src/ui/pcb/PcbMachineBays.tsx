import { For, Match, Show, Switch } from "solid-js";
import {
  cellKey,
  DIRECTIONS,
  getAccumulatorConfig,
  getAdderConfig,
  getAlternatorOutputs,
  getManaSinkConfig,
  getMultiplierConfig,
  getReactiveProducerConfig,
} from "../../engine/geometry";
import type { BoardCellRef } from "../../engine/simulation";
import {
  alternatorArmAngle,
  CELL_SIZE,
  cellCenter,
  cellOrigin,
  clamp01,
  dirAngleDeg,
  easeInOutQuad,
  easeOutBack,
  lerp,
  PALETTE,
} from "../svgHelpers";
import type { computeCellForecasts } from "../svgHelpers";
import type { CellEcho, TickAnimationState } from "../uiTypes";
import { computeAccumulatorLedState } from "./pcbBoardCompute";
import { CHAMBER_R, CHASSIS_RIVETS } from "./pcbTypes";
import type {
  ActiveAltFlipInfo,
  ComponentActionAnim,
  RenderPieceGroup,
  RetaliationChargeState,
} from "./pcbTypes";
import { CornerChip } from "./PcbPrimitives";

export interface PcbMachineBaysProps {
  side: "player" | "enemy";
  isForecastScrub?: boolean;
  idPrefix: string;
  animNow: TickAnimationState | null;
  grp: RenderPieceGroup;
  isShiftAnimated: boolean;
  isHovered: boolean;
  isCellVisiblyFrozen: (ref: BoardCellRef) => boolean;
  orbOccupiedCells: ReadonlySet<string>;
  transformingCellKeys: ReadonlySet<string>;
  combiningCellKeys: ReadonlySet<string>;
  resonatorFlashKeys: ReadonlySet<string>;
  retaliationChargeState: RetaliationChargeState;
  activeAltFlipMap: ReadonlyMap<string, ActiveAltFlipInfo>;
  componentActionAnim: ComponentActionAnim;
  cellEchoes: ReadonlyMap<string, CellEcho>;
  cellForecasts: ReturnType<typeof computeCellForecasts>;
  allowRotateBadge: boolean;
  sinkFacingAngle: number;
  counterRotTransform: (cx?: number, cy?: number) => string | undefined;
}

export function PcbMachineBays(props: PcbMachineBaysProps) {
  const idPrefix = () => props.idPrefix;
  const animNow = () => props.animNow;
  const grp = () => props.grp;
  const isShiftAnimated = () => props.isShiftAnimated;
  const isHovered = () => props.isHovered;
  const isCellVisiblyFrozen = (ref: BoardCellRef) => props.isCellVisiblyFrozen(ref);
  const orbOccupiedCells = () => props.orbOccupiedCells;
  const transformingCellKeys = () => props.transformingCellKeys;
  const combiningCellKeys = () => props.combiningCellKeys;
  const resonatorFlashKeys = () => props.resonatorFlashKeys;
  const retaliationChargeState = () => props.retaliationChargeState;
  const activeAltFlipMap = () => props.activeAltFlipMap;
  const componentActionAnim = () => props.componentActionAnim;
  const cellEchoes = () => props.cellEchoes;
  const cellForecasts = () => props.cellForecasts;
  const allowRotateBadge = () => props.allowRotateBadge;
  const sinkFacingAngle = () => props.sinkFacingAngle;
  const counterRotTransform = (cx = 0, cy = 0) => props.counterRotTransform(cx, cy);

  return (
    <For each={grp().cells} keyed={(ref) => `ns-${cellKey(ref.x, ref.y)}`}>
      {(ref) => {
        const k = () => cellKey(ref().x, ref().y);
        const o = () => cellOrigin(ref().x, ref().y);
        const c = () => cellCenter(ref().x, ref().y);
        const kind = () => ref().cellDef.kind;
        const frozen = () => isCellVisiblyFrozen(ref());
        const hasOrbHere = () =>
          isShiftAnimated()
            ? Boolean(ref().state.orb || ref().state.secondaryOrb)
            : orbOccupiedCells().has(k());
        const isTransformFlash = () => transformingCellKeys().has(k());
        const isCombineFlash = () => combiningCellKeys().has(k());

        const accumCfg = () => getAccumulatorConfig(ref().cellDef);
        const accumLed = () => computeAccumulatorLedState(ref().state, accumCfg().releaseEvery, frozen());
        const isProducerReady = () =>
          (kind() === "producer" || kind() === "rotary_producer") && ref().state.countdown <= 1 && !frozen();

        const cadenceSegments = () => {
          if (kind() === "accumulator") {
            const led = accumLed();
            if (!led.visible || led.total <= 0) return [];
            return Array.from({ length: led.total }, (_, i) => ({
              idx: i,
              filled: i < led.filled,
              ready: led.ready,
            }));
          }
          const total =
            kind() === "producer" || kind() === "rotary_producer"
              ? (ref().cellDef.producer?.cadence ?? 2)
              : 0;
          if (total <= 0) return [];
          const cd = Math.max(1, Math.min(total, ref().state.countdown || total));
          const filled = total - cd + 1;
          return Array.from({ length: total }, (_, i) => ({
            idx: i,
            filled: i < filled,
            ready: cd <= 1,
          }));
        };

        const blEcho = () => (!animNow() && !props.isForecastScrub ? cellEchoes().get(k()) : undefined);
        const brForecast = () => (!animNow() ? cellForecasts().brChips.get(k()) : undefined);
        const statusInset = () => (frozen() ? 2.5 : 0);
        const showRotate = () =>
          allowRotateBadge() &&
          isHovered() &&
          grp().canRotate &&
          ref().x === grp().piece.x &&
          ref().y === grp().piece.y;

        const isProducerStamping = () =>
          (kind() === "producer" ||
            kind() === "rotary_producer" ||
            kind() === "resonator" ||
            kind() === "reactive_producer") &&
          componentActionAnim().producerStampKeys.has(k());
        const isAccumCharging = () =>
          kind() === "accumulator" && componentActionAnim().accumChargeKeys.has(k());
        const isSplitterSqueezing = () =>
          kind() === "splitter" && componentActionAnim().splitterSqueezeKeys.has(k());
        const sinkRecoilY = () =>
          componentActionAnim().firingSinkKeys.has(k()) ? componentActionAnim().sinkRecoilOffset : 0;

        const liveAltArmAngle = () => {
          const outputs = getAlternatorOutputs(ref().cellDef);
          const flipped = Boolean(ref().piece.flipped);
          const flip = activeAltFlipMap().get(k());
          if (flip) {
            const aFrom = alternatorArmAngle(outputs, ref().piece.rotation, flip.fromIndex, flipped);
            const aTo = alternatorArmAngle(outputs, ref().piece.rotation, flip.toIndex, flipped);
            return lerp(aFrom, aTo, easeOutBack(flip.t, 1.8));
          }
          return alternatorArmAngle(outputs, ref().piece.rotation, ref().state.altIndex, flipped);
        };

        return (
          <g pointer-events="none">
            {/* ---------------------------------------------------
                SINGLE GENEROUS CENTRAL ORB BAY (r=24) + FULL-BLEED CORNER BADGES (±42)
               --------------------------------------------------- */}
            <Switch>
              {/* PRODUCER: dark recessed central orb bay (r=24, single crisp ring) + full-bleed TL/TR badges */}
              <Match when={kind() === "producer"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <g
                    transform={`scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                  >
                    <g class={{ "pcb-plunger-armed": isProducerReady() && !hasOrbHere() && !animNow() }}>
                      <circle
                        cx={0}
                        cy={0}
                        r={CHAMBER_R}
                        fill={frozen() ? "#253340" : "#2B2926"}
                        stroke={frozen() ? PALETTE.ice : isProducerReady() ? PALETTE.orb : PALETTE.ink}
                        stroke-width={frozen() ? 2.2 : isProducerReady() ? 2.4 : 1.8}
                        stroke-dasharray={frozen() ? "5 3.5" : undefined}
                      />
                      <Show when={!hasOrbHere()}>
                        <text
                          x={0}
                          y={0.8}
                          text-anchor="middle"
                          dominant-baseline="central"
                          fill={frozen() ? "rgba(224, 242, 254, 0.78)" : "rgba(251, 250, 246, 0.78)"}
                          font-family="var(--font-sans)"
                          font-size="18"
                          font-weight={800}
                          transform={counterRotTransform(0, 0)}
                        >
                          {ref().cellDef.producer?.value ?? 2}
                        </text>
                      </Show>
                    </g>
                  </g>
                  {/* TL Corner: Permanent +N rating stamp */}
                  <rect x={-43} y={-43} width={22} height={15} rx={3.5} fill={PALETTE.ink} />
                  <text
                    x={-32}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="9.5"
                    font-weight={800}
                    transform={counterRotTransform(-32, -35.2)}
                  >
                    {`+${ref().cellDef.producer?.value ?? 2}`}
                  </text>
                  {/* TR Corner: Segmented rectangular cadence ticks (tucked cleanly in ice tint below ❄N when frozen) */}
                  <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                    {(seg) => {
                      const total = () => cadenceSegments().length;
                      const w = () => (frozen() ? 5.5 : 6);
                      const gap = 2;
                      const rightEdge = () => (frozen() ? 40.5 : 42);
                      const startX = () => rightEdge() - (total() * w() + (total() - 1) * gap);
                      return (
                        <rect
                          x={startX() + seg().idx * (w() + gap)}
                          y={frozen() ? -24 : -41}
                          width={w()}
                          height={frozen() ? 5.5 : 7}
                          rx={1.2}
                          fill={
                            frozen()
                              ? seg().filled
                                ? PALETTE.ice
                                : "#E4F2FA"
                              : seg().ready
                                ? PALETTE.orb
                                : seg().filled
                                  ? PALETTE.ink
                                  : PALETTE.slab
                          }
                          stroke={frozen() ? PALETTE.ice : PALETTE.ink}
                          stroke-width={1.1}
                          opacity={frozen() ? 0.92 : 1}
                        />
                      );
                    }}
                  </For>
                </g>
              </Match>

              {/* MULTIPLIER: Clean spacious emerald 2× bay inside full-bleed emerald tile */}
              <Match when={kind() === "multiplier"}>
                {(() => {
                  const multCfg = () => getMultiplierConfig(ref().cellDef);
                  return (
                    <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                      <g transform={`scale(${isTransformFlash() ? "1.07" : "1"})`}>
                        <circle
                          cx={0}
                          cy={0}
                          r={CHAMBER_R}
                          fill={PALETTE.slab}
                          stroke={PALETTE.mult}
                          stroke-width={isTransformFlash() ? 2.8 : 1.9}
                          stroke-opacity={isTransformFlash() ? 1 : 0.72}
                        />
                        <Show when={!hasOrbHere()}>
                          <text
                            x={0}
                            y={0.8}
                            text-anchor="middle"
                            dominant-baseline="central"
                            fill={PALETTE.mult}
                            font-family="var(--font-sans)"
                            font-size="18"
                            font-weight={800}
                            opacity={0.82}
                            transform={counterRotTransform(0, 0)}
                          >
                            {`${multCfg().factor}×`}
                          </text>
                        </Show>
                      </g>
                      {/* TL Corner: Bold emerald 2× stamp */}
                      <rect x={-43} y={-43} width={23} height={15} rx={3.5} fill={PALETTE.mult} />
                      <text
                        x={-31.5}
                        y={-35.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-sans)"
                        font-size="10"
                        font-weight={800}
                        transform={counterRotTransform(-31.5, -35.2)}
                      >
                        {`${multCfg().factor}×`}
                      </text>
                    </g>
                  );
                })()}
              </Match>

              {/* ADDER (+2): Full-bleed teal booster coil + side ribs + spacious bay */}
              <Match when={kind() === "adder"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  {/* Side booster coil ribs flanking the central orb bay */}
                  <line x1={-37} y1={-12} x2={-30} y2={-12} stroke={PALETTE.adder} stroke-width={2.4} stroke-linecap="round" opacity={isTransformFlash() ? 1 : 0.65} />
                  <line x1={-37} y1={12} x2={-30} y2={12} stroke={PALETTE.adder} stroke-width={2.4} stroke-linecap="round" opacity={isTransformFlash() ? 1 : 0.65} />
                  <line x1={30} y1={-12} x2={37} y2={-12} stroke={PALETTE.adder} stroke-width={2.4} stroke-linecap="round" opacity={isTransformFlash() ? 1 : 0.65} />
                  <line x1={30} y1={12} x2={37} y2={12} stroke={PALETTE.adder} stroke-width={2.4} stroke-linecap="round" opacity={isTransformFlash() ? 1 : 0.65} />
                  <g transform={`scale(${isTransformFlash() ? "1.07" : "1"})`}>
                    <circle
                      cx={0}
                      cy={0}
                      r={CHAMBER_R}
                      fill={PALETTE.slab}
                      stroke={PALETTE.adder}
                      stroke-width={isTransformFlash() ? 2.8 : 1.9}
                      stroke-opacity={isTransformFlash() ? 1 : 0.72}
                    />
                    <Show when={!hasOrbHere()}>
                      <text
                        x={0}
                        y={0.8}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.adder}
                        font-family="var(--font-sans)"
                        font-size="17.5"
                        font-weight={800}
                        opacity={0.82}
                        transform={counterRotTransform(0, 0)}
                      >
                        {`+${getAdderConfig(ref().cellDef).delta}`}
                      </text>
                    </Show>
                  </g>
                  {/* TL Corner: Bold teal +2 stamp */}
                  <rect x={-43} y={-43} width={23} height={15} rx={3.5} fill={PALETTE.adder} />
                  <text
                    x={-31.5}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-sans)"
                    font-size="10"
                    font-weight={800}
                    transform={counterRotTransform(-31.5, -35.2)}
                  >
                    {`+${getAdderConfig(ref().cellDef).delta}`}
                  </text>
                </g>
              </Match>

              {/* ACCUMULATOR: Dormant inert chamber until first charge lights the warm amber 3-tick fuse */}
              <Match when={kind() === "accumulator"}>
                {(() => {
                  const stored = () => ref().state.storedValue;
                  const led = () => accumLed();
                  const lit = () => led().lit || isAccumCharging();
                  const ready = () => led().ready;
                  const releasingNext = () => stored() > 0 && ref().state.countdown <= 1 && !frozen();
                  return (
                    <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                      <g class={{ "pcb-plunger-armed": ready() && !hasOrbHere() && !animNow() }}>
                        <circle
                          cx={0}
                          cy={0}
                          r={CHAMBER_R}
                          fill={lit() ? "#FFFDF7" : PALETTE.slab}
                          stroke={isAccumCharging() || ready() ? PALETTE.orb : PALETTE.acc}
                          stroke-width={isAccumCharging() || ready() ? 2.6 : lit() ? 2.1 : 1.6}
                          stroke-opacity={lit() ? 0.96 : 0.44}
                          stroke-dasharray={lit() ? undefined : "4.5 3.5"}
                        />
                        <Show when={!hasOrbHere()}>
                          <Show
                            when={stored() > 0}
                            fallback={
                              <g>
                                <text
                                  x={0}
                                  y={-3.5}
                                  text-anchor="middle"
                                  dominant-baseline="central"
                                  fill={PALETTE.acc}
                                  font-family="var(--font-sans)"
                                  font-size="15.5"
                                  font-weight={800}
                                  opacity={0.48}
                                  transform={counterRotTransform(0, -3.5)}
                                >
                                  Σ
                                </text>
                                <text
                                  x={0}
                                  y={10.8}
                                  text-anchor="middle"
                                  dominant-baseline="central"
                                  fill={PALETTE.ink3}
                                  font-family="var(--font-mono)"
                                  font-size="7.5"
                                  font-weight={700}
                                  letter-spacing="0.06em"
                                  opacity={0.85}
                                  transform={counterRotTransform(0, 10.8)}
                                >
                                  IDLE
                                </text>
                              </g>
                            }
                          >
                            <text
                              x={0}
                              y={0.8}
                              text-anchor="middle"
                              dominant-baseline="central"
                              fill={releasingNext() ? PALETTE.orbHot : PALETTE.acc}
                              font-family="var(--font-sans)"
                              font-size={stored() >= 10 ? "15.5" : "18.5"}
                              font-weight={800}
                              transform={counterRotTransform(0, 0)}
                            >
                              {stored()}
                            </text>
                          </Show>
                        </Show>
                      </g>
                      {/* TL Corner: Quiet hollow Σ when inert; bold warm amber ΣN (or Σ on release) stamp while lit */}
                      <rect
                        x={-43}
                        y={-43}
                        width={stored() >= 10 ? 31 : stored() > 0 ? 28 : 21}
                        height={15}
                        rx={3.5}
                        fill={
                          stored() > 0
                            ? releasingNext()
                              ? "#D97706"
                              : PALETTE.acc
                            : ready()
                              ? "#D97706"
                              : PALETTE.slab
                        }
                        stroke={stored() > 0 || ready() ? "none" : PALETTE.acc}
                        stroke-width={stored() > 0 || ready() ? 0 : 1.2}
                        stroke-opacity={stored() > 0 || ready() ? 1 : 0.52}
                      />
                      <text
                        x={stored() >= 10 ? -27.5 : stored() > 0 ? -29 : -32.5}
                        y={-35.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={stored() > 0 || ready() ? PALETTE.slab : PALETTE.acc}
                        opacity={stored() > 0 || ready() ? 1 : 0.65}
                        font-family="var(--font-mono)"
                        font-size="9.5"
                        font-weight={700}
                      >
                        {stored() > 0 ? `Σ${stored()}` : "Σ"}
                      </text>
                      {/* TR Corner: Lit fuse progress ticks + remaining ticks/OUT while charged or holding released orb */}
                      <Show when={led().visible && !showRotate()}>
                        <g>
                          <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                            {(seg) => {
                              const total = () => cadenceSegments().length;
                              const w = 6;
                              const gap = 2;
                              const startX = () => 42 - (total() * w + (total() - 1) * gap);
                              return (
                                <rect
                                  x={startX() + seg().idx * (w + gap)}
                                  y={-42}
                                  width={w}
                                  height={5.5}
                                  rx={1.2}
                                  fill={
                                    seg().ready
                                      ? PALETTE.orb
                                      : seg().filled
                                        ? PALETTE.acc
                                        : "#FDF3DC"
                                  }
                                  stroke={seg().ready ? PALETTE.orbHot : PALETTE.acc}
                                  stroke-width={1.1}
                                />
                              );
                            }}
                          </For>
                          <circle
                            cx={ready() ? 21.5 : 25.5}
                            cy={-31.5}
                            r={2}
                            fill={ready() || releasingNext() ? PALETTE.orbHot : PALETTE.orb}
                          />
                          <text
                            x={42}
                            y={-31.3}
                            text-anchor="end"
                            dominant-baseline="central"
                            fill={ready() || releasingNext() ? PALETTE.orbHot : PALETTE.acc}
                            font-family="var(--font-mono)"
                            font-size={ready() ? "8.2" : "8.6"}
                            font-weight={800}
                            transform={counterRotTransform(ready() ? 34.5 : 36, -31.3)}
                          >
                            {led().remainingLabel}
                          </text>
                        </g>
                      </Show>
                    </g>
                  );
                })()}
              </Match>

              {/* ALTERNATOR: Full-bleed steel switchgate + hinged mechanical toggle-arm */}
              <Match when={kind() === "alternator"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <For each={CHASSIS_RIVETS} keyed={(rv) => rv.key}>
                    {(rv) => (
                      <rect
                        x={rv().dx - 1.6}
                        y={rv().dy - 1.6}
                        width={3.2}
                        height={3.2}
                        rx={0.7}
                        fill={PALETTE.alt}
                        fill-opacity={0.42}
                      />
                    )}
                  </For>
                  <circle
                    cx={0}
                    cy={0}
                    r={CHAMBER_R}
                    fill={PALETTE.slab}
                    stroke={PALETTE.alt}
                    stroke-width={1.9}
                    stroke-opacity={0.78}
                  />
                  {/* Hinged mechanical toggle-arm riding on the bay collar (animates crisply on alt_flip!) */}
                  <g
                    class={activeAltFlipMap().has(k()) ? undefined : "pcb-alt-arm"}
                    style={{ transform: `rotate(${liveAltArmAngle().toFixed(2)}deg)` }}
                  >
                    <Show when={!hasOrbHere()}>
                      <line
                        x1={-9}
                        y1={0}
                        x2={21}
                        y2={0}
                        stroke={PALETTE.alt}
                        stroke-width={2.6}
                        stroke-linecap="round"
                        opacity={0.45}
                      />
                      <rect
                        x={-4.5}
                        y={-4.5}
                        width={9}
                        height={9}
                        rx={2}
                        fill={PALETTE.slab}
                        stroke={PALETTE.alt}
                        stroke-width={1.8}
                      />
                    </Show>
                    <polygon
                      points="22,-6 37,0 22,6 25,0"
                      fill={PALETTE.ink}
                      stroke={PALETTE.slab}
                      stroke-width={1.1}
                      stroke-linejoin="round"
                    />
                  </g>
                  {/* TL Corner: ⤻ stamp */}
                  <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.alt} />
                  <text
                    x={-33}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="10.5"
                    font-weight={700}
                  >
                    ⤻
                  </text>
                </g>
              </Match>

              {/* SPLITTER: Full-bleed prism tile + squeeze & amber-violet flash during dual burst! */}
              <Match when={kind() === "splitter"}>
                {(() => {
                  const inDir = () =>
                    DIRECTIONS.find((d) => ref().ports[d] === "input") ?? "S";
                  const squeezing = () => isSplitterSqueezing();
                  const spScale = () => (squeezing() ? componentActionAnim().splitterScale : 1);
                  const spFlash = () => (squeezing() ? componentActionAnim().splitterFlash : 0);
                  return (
                    <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                      <g transform={`scale(${spScale().toFixed(3)})`}>
                        <circle
                          cx={0}
                          cy={0}
                          r={CHAMBER_R}
                          fill={PALETTE.slab}
                          stroke={spFlash() > 0.1 ? PALETTE.orb : PALETTE.split}
                          stroke-width={spFlash() > 0.1 ? 2.8 : 1.9}
                          stroke-opacity={spFlash() > 0.1 ? 1 : 0.75}
                        />
                        <g transform={`rotate(${dirAngleDeg(inDir())})`}>
                          <polygon
                            points="25,0 35.5,-5.5 33,0 35.5,5.5"
                            fill={spFlash() > 0.1 ? PALETTE.slow : PALETTE.split}
                          />
                          <Show when={!hasOrbHere()}>
                            <polygon
                              points="13.5,0 -10,-11.5 -3.8,0 -10,11.5"
                              fill={PALETTE.split}
                              fill-opacity={0.8}
                              stroke={PALETTE.slab}
                              stroke-width={1}
                              stroke-linejoin="round"
                            />
                            <line
                              x1={9.5}
                              y1={0}
                              x2={-3.8}
                              y2={0}
                              stroke={PALETTE.slab}
                              stroke-width={1.6}
                              stroke-linecap="round"
                            />
                          </Show>
                        </g>
                      </g>
                      {/* TL Corner: ½ stamp */}
                      <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={spFlash() > 0.1 ? PALETTE.slow : PALETTE.split} />
                      <text
                        x={-33}
                        y={-35.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-sans)"
                        font-size="10.5"
                        font-weight={800}
                      >
                        ½
                      </text>
                    </g>
                  );
                })()}
              </Match>

              {/* DAMAGE SINK: Full-bleed vermilion rail cannon + front barrel muzzle + recoil */}
              <Match when={kind() === "damage_sink"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <g transform={`translate(0, ${sinkRecoilY().toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                    {/* Protruding directional cannon barrel muzzle on front rim */}
                    <rect x={-8.5} y={-49} width={17} height={12} rx={2.5} fill={PALETTE.dmg} />
                    <rect x={-5} y={-46.5} width={10} height={3.2} rx={1} fill={PALETTE.slab} fill-opacity={0.48} />
                    {/* Central r=24 breech bay */}
                    <circle
                      cx={0}
                      cy={1}
                      r={CHAMBER_R}
                      fill={PALETTE.slab}
                      stroke={PALETTE.dmg}
                      stroke-width={2}
                      stroke-opacity={0.82}
                    />
                    <Show when={!hasOrbHere()}>
                      <polyline
                        points="-9.5,5.5 0,-4.5 9.5,5.5"
                        fill="none"
                        stroke={PALETTE.dmg}
                        stroke-width={2.8}
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        opacity={0.86}
                      />
                      <polyline
                        points="-6,11.5 0,5.5 6,11.5"
                        fill="none"
                        stroke={PALETTE.dmg}
                        stroke-width={2}
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        opacity={0.5}
                      />
                    </Show>
                  </g>
                  {/* TL Corner: Vermilion cannon crest */}
                  <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.dmg} />
                  <polygon
                    points={props.side === "enemy" ? "-33,-32 -28.5,-39 -37.5,-39" : "-33,-39 -28.5,-32 -37.5,-32"}
                    fill={PALETTE.slab}
                  />
                </g>
              </Match>

              {/* SHIELD SINK: Full-bleed cobalt Aegis + front projector plate + recoil */}
              <Match when={kind() === "shield_sink"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <g transform={`translate(0, ${sinkRecoilY().toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                    <polygon points="-19,-48 19,-48 23,-42 -23,-42" fill={PALETTE.shield} />
                    <circle
                      cx={0}
                      cy={0.5}
                      r={CHAMBER_R}
                      fill={PALETTE.slab}
                      stroke={PALETTE.shield}
                      stroke-width={2}
                      stroke-opacity={0.82}
                    />
                    <Show when={!hasOrbHere()}>
                      <polygon
                        points="0,-13 12,-6.8 10.2,6.2 0,13.5 -10.2,6.2 -12,-6.8"
                        fill="#E8EFFC"
                        stroke={PALETTE.shield}
                        stroke-width={2.2}
                        stroke-linejoin="round"
                        opacity={0.88}
                      />
                    </Show>
                  </g>
                  {/* TL Corner: Cobalt ⛨ crest */}
                  <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.shield} />
                  <text
                    x={-33}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-sans)"
                    font-size="10"
                    font-weight={800}
                  >
                    ⛨
                  </text>
                </g>
              </Match>

              {/* SLOW SINK: Full-bleed violet Cryo Rail + twin front emitter prongs + recoil */}
              <Match when={kind() === "slow_sink"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <g transform={`translate(0, ${sinkRecoilY().toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                    <rect x={-15} y={-49} width={6.5} height={9.5} rx={1.8} fill={PALETTE.slow} />
                    <rect x={8.5} y={-49} width={6.5} height={9.5} rx={1.8} fill={PALETTE.slow} />
                    <circle
                      cx={0}
                      cy={0.5}
                      r={CHAMBER_R}
                      fill={PALETTE.slab}
                      stroke={PALETTE.slow}
                      stroke-width={2}
                      stroke-opacity={0.82}
                    />
                    <Show when={!hasOrbHere()}>
                      <g opacity={0.88}>
                        <line x1={0} y1={-12.5} x2={0} y2={12.5} stroke={PALETTE.slow} stroke-width={2.4} stroke-linecap="round" />
                        <line x1={-10.8} y1={-6.2} x2={10.8} y2={6.2} stroke={PALETTE.slow} stroke-width={2.1} stroke-linecap="round" />
                        <line x1={10.8} y1={-6.2} x2={-10.8} y2={6.2} stroke={PALETTE.slow} stroke-width={2.1} stroke-linecap="round" />
                        <rect x={-3.6} y={-3.6} width={7.2} height={7.2} rx={1.2} fill={PALETTE.slab} stroke={PALETTE.ice} stroke-width={1.6} />
                      </g>
                    </Show>
                  </g>
                  {/* TL Corner: Violet ❄ crest */}
                  <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.slow} />
                  <text
                    x={-33}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="10"
                    font-weight={700}
                  >
                    ❄
                  </text>
                </g>
              </Match>

              {/* SIPHON SINK: Electric-magenta parabolic tractor dish + magnetic pickup bay + side loot chevron */}
              <Match when={kind() === "siphon_sink"}>
                {(() => {
                  const outDir = () => DIRECTIONS.find((d) => ref().ports[d] === "output") ?? "E";
                  const frontDir = () => (props.side === "enemy" ? "S" : "N");
                  const hasFrontPort = () => ref().ports[frontDir()] !== "closed";
                  return (
                    <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                      {/* Clear output port chevron showing where stolen loot exits */}
                      <g transform={`rotate(${dirAngleDeg(outDir())})`}>
                        <polygon
                          points="27.5,-5.5 38.5,0 27.5,5.5 30.2,0"
                          fill={PALETTE.siphon}
                          stroke={PALETTE.slab}
                          stroke-width={0.9}
                          stroke-linejoin="round"
                        />
                      </g>
                      <g transform={`translate(0, ${sinkRecoilY().toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                        {/* Parabolic magnetic tractor emitter dish (splits into twin horns when a port crosses the front rim, e.g. Hijack Cannon) */}
                        <Show
                          when={hasFrontPort()}
                          fallback={
                            <>
                              <path
                                d="M -21,-48.5 L -15.5,-48.5 Q 0,-39.5 15.5,-48.5 L 21,-48.5 L 18.5,-41 Q 0,-32.5 -18.5,-41 Z"
                                fill={PALETTE.siphon}
                              />
                              <path
                                d="M -14,-44.5 Q 0,-37 14,-44.5"
                                fill="none"
                                stroke="#F5D0FE"
                                stroke-width={2.1}
                                stroke-linecap="round"
                              />
                              <rect x={-22} y={-49} width={5} height={7} rx={1.4} fill="#86198F" />
                              <rect x={17} y={-49} width={5} height={7} rx={1.4} fill="#86198F" />
                            </>
                          }
                        >
                          <>
                            <path
                              d="M -23,-48.5 L -17.5,-48.5 Q -13,-42 -9.5,-39.5 L -9.5,-34 Q -17,-36 -21,-42 Z"
                              fill={PALETTE.siphon}
                            />
                            <path
                              d="M 23,-48.5 L 17.5,-48.5 Q 13,-42 9.5,-39.5 L 9.5,-34 Q 17,-36 21,-42 Z"
                              fill={PALETTE.siphon}
                            />
                            <path
                              d="M -17.5,-45 Q -13.5,-40 -10.5,-38"
                              fill="none"
                              stroke="#F5D0FE"
                              stroke-width={1.9}
                              stroke-linecap="round"
                            />
                            <path
                              d="M 17.5,-45 Q 13.5,-40 10.5,-38"
                              fill="none"
                              stroke="#F5D0FE"
                              stroke-width={1.9}
                              stroke-linecap="round"
                            />
                            <rect x={-24} y={-49} width={5} height={7} rx={1.4} fill="#86198F" />
                            <rect x={19} y={-49} width={5} height={7} rx={1.4} fill="#86198F" />
                          </>
                        </Show>
                        {/* Central r=24 magnetic capture bay */}
                        <circle
                          cx={0}
                          cy={1}
                          r={CHAMBER_R}
                          fill={PALETTE.slab}
                          stroke={PALETTE.siphon}
                          stroke-width={2.1}
                          stroke-opacity={0.88}
                        />
                        <Show when={!hasOrbHere()}>
                          <circle
                            cx={0}
                            cy={1}
                            r={16.5}
                            fill="none"
                            stroke="#E879F9"
                            stroke-width={1.4}
                            stroke-dasharray="4.5 3.5"
                            opacity={0.85}
                          />
                          {/* Inward tractor-pull double chevrons + center magnet dot */}
                          <polyline
                            points="-8.5,-8.5 0,-1 8.5,-8.5"
                            fill="none"
                            stroke={PALETTE.siphon}
                            stroke-width={2.7}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                          <polyline
                            points="-6,0.5 0,6.5 6,0.5"
                            fill="none"
                            stroke="#D946EF"
                            stroke-width={2.2}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            opacity={0.82}
                          />
                          <circle cx={0} cy={12} r={2.4} fill={PALETTE.siphon} />
                        </Show>
                      </g>
                      {/* TL Corner: Electric magenta ⤒ crest */}
                      <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.siphon} />
                      <text
                        x={-33}
                        y={-35.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-mono)"
                        font-size="10.5"
                        font-weight={800}
                      >
                        ⤒
                      </text>
                    </g>
                  );
                })()}
              </Match>

              {/* REFLECTOR: Polished metallic silver-cyan prism mirror plate facing the divider + loot output port */}
              <Match when={kind() === "reflector"}>
                {(() => {
                  const outDir = () => DIRECTIONS.find((d) => ref().ports[d] === "output") ?? "E";
                  return (
                    <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                      {/* Clear side output port chevron for reflected Siphon loot */}
                      <g transform={`rotate(${dirAngleDeg(outDir())})`}>
                        <polygon
                          points="27.5,-5.5 38.5,0 27.5,5.5 30.2,0"
                          fill={PALETTE.reflector}
                          stroke={PALETTE.slab}
                          stroke-width={0.9}
                          stroke-linejoin="round"
                        />
                      </g>
                      <g transform={`rotate(${sinkFacingAngle()})`}>
                        {/* Heavy machined mirror housing & polished silver-cyan front reflective prism plate */}
                        <polygon
                          points="-30,-48.5 30,-48.5 25,-37.5 -25,-37.5"
                          fill="#334155"
                        />
                        <polygon
                          points="-27,-47.5 27,-47.5 23.2,-40.5 -23.2,-40.5"
                          fill="#A5F3FC"
                          stroke={PALETTE.reflector}
                          stroke-width={1.4}
                          stroke-linejoin="round"
                        />
                        {/* Crisp specular white mirror sheen bars */}
                        <line x1={-19} y1={-46.5} x2={-11} y2={-41.5} stroke="#FFFFFF" stroke-width={2.6} stroke-linecap="round" />
                        <line x1={-6} y1={-46.5} x2={4} y2={-41.5} stroke="#FFFFFF" stroke-width={2} stroke-linecap="round" opacity={0.85} />
                        <line x1={12} y1={-46.5} x2={18} y2={-41.5} stroke="#FFFFFF" stroke-width={1.6} stroke-linecap="round" opacity={0.75} />
                        {/* Central r=24 optical prism bay (holds reflected stolen orb cleanly) */}
                        <circle
                          cx={0}
                          cy={2}
                          r={CHAMBER_R}
                          fill="#F8FAFC"
                          stroke={PALETTE.reflector}
                          stroke-width={2.1}
                          stroke-opacity={0.9}
                        />
                        <Show when={!hasOrbHere()}>
                          {/* Subtle diagonal glass sheen + crisp optical bounce chevron */}
                          <line x1={-12} y1={-10} x2={12} y2={-10} stroke={PALETTE.reflector} stroke-width={2.6} stroke-linecap="round" />
                          <polyline
                            points="-7.5,8 0,-4.5 7.5,8"
                            fill="none"
                            stroke="#475569"
                            stroke-width={2.2}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            opacity={0.72}
                          />
                          <polygon points="0,-16.5 4.8,-10.5 -4.8,-10.5" fill={PALETTE.reflector} />
                          <line x1={-9} y1={13} x2={9} y2={13} stroke="#67E8F9" stroke-width={2} stroke-linecap="round" />
                        </Show>
                      </g>
                      {/* TL Corner: Silver-cyan ⇄ crest */}
                      <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.reflector} />
                      <text
                        x={-33}
                        y={-35.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-mono)"
                        font-size="10.5"
                        font-weight={800}
                      >
                        ⇄
                      </text>
                    </g>
                  );
                })()}
              </Match>

              {/* ROTARY PRODUCER: dark recessed bay (single ring) + animated switchgate arm + corner badges */}
              <Match when={kind() === "rotary_producer"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <g
                    transform={`scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                  >
                    <g class={{ "pcb-plunger-armed": isProducerReady() && !hasOrbHere() && !animNow() }}>
                      <circle
                        cx={0}
                        cy={0}
                        r={CHAMBER_R}
                        fill={frozen() ? "#253340" : "#2B2926"}
                        stroke={frozen() ? PALETTE.ice : isProducerReady() ? PALETTE.orb : PALETTE.ink}
                        stroke-width={frozen() ? 2.2 : isProducerReady() ? 2.4 : 1.8}
                        stroke-dasharray={frozen() ? "5 3.5" : undefined}
                      />
                      <Show when={!hasOrbHere()}>
                        <text
                          x={0}
                          y={0.8}
                          text-anchor="middle"
                          dominant-baseline="central"
                          fill={frozen() ? "rgba(224, 242, 254, 0.78)" : "rgba(251, 250, 246, 0.78)"}
                          font-family="var(--font-sans)"
                          font-size="18"
                          font-weight={800}
                          transform={counterRotTransform(0, 0)}
                        >
                          {ref().cellDef.producer?.value ?? 2}
                        </text>
                      </Show>
                    </g>
                  </g>
                  {/* Hinged swinging switchgate pointer riding on the bay collar */}
                  <g
                    class={activeAltFlipMap().has(k()) ? undefined : "pcb-alt-arm"}
                    style={{ transform: `rotate(${liveAltArmAngle().toFixed(2)}deg)` }}
                  >
                    <polygon
                      points="22,-6 37,0 22,6 25,0"
                      fill={PALETTE.ink}
                      stroke={PALETTE.slab}
                      stroke-width={1.1}
                      stroke-linejoin="round"
                    />
                  </g>
                  {/* TL Corner: Permanent +N⤻ stamp */}
                  <rect x={-43} y={-43} width={26} height={15} rx={3.5} fill={PALETTE.ink} />
                  <text
                    x={-30}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="8.8"
                    font-weight={800}
                    transform={counterRotTransform(-30, -35.2)}
                  >
                    {`+${ref().cellDef.producer?.value ?? 2}⤻`}
                  </text>
                  {/* TR Corner: Cadence ticks (tucked cleanly in ice tint below ❄N when frozen) */}
                  <For each={cadenceSegments()} keyed={(seg) => seg.idx}>
                    {(seg) => {
                      const total = () => cadenceSegments().length;
                      const w = () => (frozen() ? 5.5 : 6);
                      const gap = 2;
                      const rightEdge = () => (frozen() ? 40.5 : 42);
                      const startX = () => rightEdge() - (total() * w() + (total() - 1) * gap);
                      return (
                        <rect
                          x={startX() + seg().idx * (w() + gap)}
                          y={frozen() ? -24 : -41}
                          width={w()}
                          height={frozen() ? 5.5 : 7}
                          rx={1.2}
                          fill={
                            frozen()
                              ? seg().filled
                                ? PALETTE.ice
                                : "#E4F2FA"
                              : seg().ready
                                ? PALETTE.orb
                                : seg().filled
                                  ? PALETTE.ink
                                  : PALETTE.slab
                          }
                          stroke={frozen() ? PALETTE.ice : PALETTE.ink}
                          stroke-width={1.1}
                          opacity={frozen() ? 0.92 : 1}
                        />
                      );
                    }}
                  </For>
                </g>
              </Match>

              {/* MANA SINK (Dynamo): Full-bleed electric teal + front terminal posts + lightning bay */}
              <Match when={kind() === "mana_sink"}>
                {(() => {
                  const manaGain = () => getManaSinkConfig(ref().cellDef).manaGain;
                  return (
                    <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                      <g transform={`translate(0, ${sinkRecoilY().toFixed(2)}) rotate(${sinkFacingAngle()})`}>
                        <rect x={-16} y={-48.5} width={8} height={7.5} rx={1.8} fill={PALETTE.mana} />
                        <rect x={8} y={-48.5} width={8} height={7.5} rx={1.8} fill={PALETTE.mana} />
                        <line x1={-8} y1={-45} x2={8} y2={-45} stroke="#D97706" stroke-width={2.2} stroke-linecap="round" />
                        <circle
                          cx={0}
                          cy={0.5}
                          r={CHAMBER_R}
                          fill={PALETTE.slab}
                          stroke={PALETTE.mana}
                          stroke-width={2}
                          stroke-opacity={0.82}
                        />
                        <Show when={!hasOrbHere()}>
                          <polygon
                            points="2.8,-14 -10.5,1.8 -1.2,1.8 -3.8,14.5 10.5,-1.8 1.2,-1.8"
                            fill={PALETTE.mana}
                            stroke="#14B8A6"
                            stroke-width={0.9}
                            stroke-linejoin="round"
                            opacity={0.92}
                          />
                        </Show>
                      </g>
                      {/* TL Corner: +1▮ stamp */}
                      <rect x={-43} y={-43} width={26} height={15} rx={3.5} fill={PALETTE.mana} />
                      <text
                        x={-33}
                        y={-35.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-mono)"
                        font-size="9"
                        font-weight={800}
                      >
                        {`+${manaGain()}`}
                      </text>
                      <rect x={-23.5} y={-39.5} width={4.2} height={8} rx={0.9} fill="#FDE68A" />
                    </g>
                  );
                })()}
              </Match>

              {/* SYNC GATE: Full-bleed steel bay + active mechanical clamp jaws (amber waiting, emerald armed, big smooth hydraulic release & re-close!) */}
              <Match when={kind() === "sync_gate"}>
                {(() => {
                  const gates = () => ref().def.cells.flatMap((cd, i) => (cd.kind === "sync_gate" ? [i] : []));
                  const loaded = () => Boolean(ref().state.orb);
                  const partnerReady = () =>
                    gates().every((i) => {
                      const st = ref().piece.cellStates[i];
                      return st && st.orb !== null && st.frozenTurns === 0;
                    });
                  const anySiblingLoaded = () =>
                    gates().some((i) => {
                      const st = ref().piece.cellStates[i];
                      return st && st.orb !== null && st.frozenTurns === 0;
                    });
                  const waiting = () => loaded() && !partnerReady() && !frozen();
                  const bothReady = () => loaded() && partnerReady() && !frozen();
                  const releasing = () => componentActionAnim().syncReleaseCellKeys.has(k());
                  const awaitingMe = () => !loaded() && anySiblingLoaded() && !frozen() && !releasing();
                  const rt = () => (releasing() ? componentActionAnim().syncSnapT : 0);
                  const outDir = () => DIRECTIONS.find((d) => ref().ports[d] === "output") ?? "N";
                  const outAngle = () => dirAngleDeg(outDir()) + 90;
                  // 3-stage smooth hydraulic jaw choreography across full flow [0..1]:
                  // [0..0.30]: slam wide open (±19.5 → ±34, 0° → 38°); [0.30..0.68]: hold wide open; [0.68..1.0]: smooth pneumatic re-close (ZERO jump cut!)
                  const jawSpread = () => {
                    if (!releasing()) return 19.5;
                    const t = rt();
                    if (t < 0.3) return lerp(19.5, 34, easeOutBack(clamp01(t / 0.3), 1.5));
                    if (t < 0.68) return 34;
                    return lerp(34, 24, easeInOutQuad(clamp01((t - 0.68) / 0.32)));
                  };
                  const jawRot = () => {
                    if (!releasing()) return 0;
                    const t = rt();
                    if (t < 0.3) return lerp(0, 38, easeOutBack(clamp01(t / 0.3), 1.5));
                    if (t < 0.68) return 38;
                    return lerp(38, 0, easeInOutQuad(clamp01((t - 0.68) / 0.32)));
                  };
                  const jawOpacity = () => {
                    if (!releasing()) return 1;
                    const t = rt();
                    return t < 0.68 ? 1 : lerp(1, 0, easeInOutQuad(clamp01((t - 0.68) / 0.32)));
                  };
                  const jawColor = () =>
                    releasing()
                      ? "#F59E0B"
                      : bothReady()
                        ? PALETTE.mult
                        : waiting()
                          ? PALETTE.momentum
                          : PALETTE.sync;
                  const ringColor = () =>
                    releasing()
                      ? "#F59E0B"
                      : bothReady()
                        ? PALETTE.mult
                        : waiting()
                          ? PALETTE.momentum
                          : PALETTE.sync;
                  return (
                    <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                      <For each={CHASSIS_RIVETS} keyed={(rv) => rv.key}>
                        {(rv) => (
                          <rect
                            x={rv().dx - 1.6}
                            y={rv().dy - 1.6}
                            width={3.2}
                            height={3.2}
                            rx={0.7}
                            fill={PALETTE.sync}
                            fill-opacity={0.45}
                          />
                        )}
                      </For>
                      {/* Subtle pulsing amber partner-target ring on the empty tine while its sibling holds */}
                      <Show when={awaitingMe()}>
                        <circle
                          cx={0}
                          cy={0}
                          r={CHAMBER_R + 3.5}
                          fill="none"
                          stroke="#F59E0B"
                          stroke-width={2}
                          stroke-dasharray="5.5 4"
                          stroke-linecap="round"
                          class="pcb-sync-tension"
                        />
                      </Show>
                      <circle
                        cx={0}
                        cy={0}
                        r={CHAMBER_R}
                        fill={PALETTE.slab}
                        stroke={awaitingMe() ? "#D97706" : ringColor()}
                        stroke-width={waiting() || bothReady() || releasing() ? 2.5 : awaitingMe() ? 2.1 : 1.9}
                        stroke-opacity={0.88}
                      />
                      <Show when={!hasOrbHere()}>
                        <g opacity={0.72}>
                          <line x1={-9} y1={-10} x2={-9} y2={10} stroke={PALETTE.sync} stroke-width={2.6} stroke-linecap="round" />
                          <line x1={9} y1={-10} x2={9} y2={10} stroke={PALETTE.sync} stroke-width={2.6} stroke-linecap="round" />
                          <line x1={-9} y1={0} x2={9} y2={0} stroke={PALETTE.momentum} stroke-width={2.4} stroke-linecap="round" />
                        </g>
                      </Show>
                      {/* Twin angled mechanical clamp jaws: amber waiting, emerald armed, big golden hydraulic throw & smooth re-close! */}
                      <Show when={waiting() || bothReady() || releasing()}>
                        <g transform={`rotate(${outAngle()})`} opacity={jawOpacity()}>
                          {/* Left clamp jaw */}
                          <g transform={`translate(${(-jawSpread()).toFixed(1)}, 0) rotate(${(-jawRot()).toFixed(1)})`}>
                            <path
                              d="M -6,-13.5 L 3.5,-8.5 L 3.5,8.5 L -6,13.5 L -9.5,9.5 L -2,6.2 L -2,-6.2 L -9.5,-9.5 Z"
                              fill={jawColor()}
                              stroke={PALETTE.slab}
                              stroke-width={1.15}
                              stroke-linejoin="round"
                            />
                          </g>
                          {/* Right clamp jaw */}
                          <g transform={`translate(${jawSpread().toFixed(1)}, 0) rotate(${jawRot().toFixed(1)})`}>
                            <path
                              d="M 6,-13.5 L -3.5,-8.5 L -3.5,8.5 L 6,13.5 L 9.5,9.5 L 2,6.2 L 2,-6.2 L 9.5,-9.5 Z"
                              fill={jawColor()}
                              stroke={PALETTE.slab}
                              stroke-width={1.15}
                              stroke-linejoin="round"
                            />
                          </g>
                        </g>
                      </Show>
                      {/* TL Corner: ⇶ latch crest */}
                      <rect
                        x={-43}
                        y={-43}
                        width={20}
                        height={15}
                        rx={3.5}
                        fill={releasing() ? "#F59E0B" : bothReady() ? PALETTE.mult : waiting() ? PALETTE.momentum : PALETTE.sync}
                      />
                      <text
                        x={-33}
                        y={-35.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-mono)"
                        font-size="10"
                        font-weight={800}
                      >
                        ⇶
                      </text>
                      {/* TR Corner: Crisp amber HOLD cue when this tine is holding for its partner */}
                      <Show when={waiting() && !releasing() && !showRotate()}>
                        <g>
                          <rect
                            x={16}
                            y={-43}
                            width={27}
                            height={14}
                            rx={3}
                            fill="#FEF3C7"
                            stroke={PALETTE.momentum}
                            stroke-width={1.15}
                          />
                          <text
                            x={29.5}
                            y={-35.7}
                            text-anchor="middle"
                            dominant-baseline="central"
                            fill={PALETTE.momentum}
                            font-family="var(--font-mono)"
                            font-size="7.8"
                            font-weight={800}
                            letter-spacing="0.03em"
                            transform={counterRotTransform(29.5, -35.7)}
                          >
                            HOLD
                          </text>
                        </g>
                      </Show>
                    </g>
                  );
                })()}
              </Match>

              {/* RESONATOR: Full-bleed copper core + single dark bronze orb bay + tuning-fork vibration! */}
              <Match when={kind() === "resonator"}>
                {(() => {
                  const flashing = () => resonatorFlashKeys().has(k());
                  const vibOffset = () => {
                    if (!flashing() || !animNow()) return { dx: 0, dy: 0 };
                    const mt = clamp01(animNow()!.phaseProgress);
                    const bt = clamp01((mt - 0.25) / 0.75);
                    const amp = Math.sin(bt * Math.PI * 12) * (1 - bt) * 3.2;
                    // Vibrate cleanly along the piece's wing axis
                    const rot = ref().piece.rotation;
                    const horizontal = rot === 0 || rot === 2;
                    return horizontal ? { dx: amp, dy: 0 } : { dx: 0, dy: amp };
                  };
                  return (
                    <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                      <g
                        transform={`translate(${vibOffset().dx.toFixed(2)}, ${vibOffset().dy.toFixed(2)}) scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={CHAMBER_R}
                          fill="#3A281A"
                          stroke={flashing() ? "#F59E0B" : PALETTE.resonator}
                          stroke-width={flashing() ? 2.8 : 2}
                        />
                        <Show when={!hasOrbHere()}>
                          <g>
                            <line x1={-8.5} y1={0} x2={8.5} y2={0} stroke="#FDE68A" stroke-width={2.8} stroke-linecap="round" opacity={0.86} />
                            <line x1={0} y1={-8.5} x2={0} y2={8.5} stroke="#FDE68A" stroke-width={2.8} stroke-linecap="round" opacity={0.86} />
                          </g>
                        </Show>
                      </g>
                      {/* TL Corner: ∿ inductive crest */}
                      <rect x={-43} y={-43} width={21} height={15} rx={3.5} fill={PALETTE.resonator} />
                      <text
                        x={-32.5}
                        y={-35.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-mono)"
                        font-size="11"
                        font-weight={800}
                      >
                        ∿
                      </text>
                    </g>
                  );
                })()}
              </Match>

              {/* REACTIVE PRODUCER: Retaliation Core (vermilion + real-time damage shudder!) or Overflow Core (cobalt) */}
              <Match when={kind() === "reactive_producer"}>
                {(() => {
                  const isOverflow = () => getReactiveProducerConfig(ref().cellDef).trigger === "shield_wasted";
                  const accent = () => (isOverflow() ? PALETTE.shield : PALETTE.dmg);
                  const mouldFill = () => (isOverflow() ? "#1E2942" : "#2B2926");
                  const retalCharging = () => !isOverflow() && !frozen() && retaliationChargeState().active;
                  const shudderX = () => {
                    if (!retalCharging()) return 0;
                    const t = retaliationChargeState().t;
                    return Math.sin(t * Math.PI * 10) * 2.2 * (1 - t * 0.35);
                  };
                  return (
                    <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                      <g
                        transform={`translate(${shudderX().toFixed(2)}, 0) scale(${(isProducerStamping() ? componentActionAnim().producerStampScale : 1).toFixed(3)})`}
                      >
                        {/* Real-time vermilion charging pulse ring when taking damage during opposing offense */}
                        <Show when={retalCharging()}>
                          <circle
                            cx={0}
                            cy={0}
                            r={CHAMBER_R + 4 + Math.sin(retaliationChargeState().t * Math.PI) * 5}
                            fill="none"
                            stroke={PALETTE.dmg}
                            stroke-width={2.6}
                            stroke-opacity={0.75}
                          />
                        </Show>
                        <circle
                          cx={0}
                          cy={0}
                          r={CHAMBER_R}
                          fill={mouldFill()}
                          stroke={accent()}
                          stroke-width={retalCharging() || isProducerStamping() ? 2.8 : 2.1}
                        />
                        <Show when={!hasOrbHere()}>
                          <Show
                            when={isOverflow()}
                            fallback={
                              /* Retaliation: inward-impact cracked chevron + counter spark */
                              <g>
                                <polyline
                                  points="-11,-5.5 0,5.5 11,-5.5"
                                  fill="none"
                                  stroke={retalCharging() ? "#FEE2E2" : "#FCA5A5"}
                                  stroke-width={2.8}
                                  stroke-linecap="round"
                                  stroke-linejoin="round"
                                />
                                <polygon points="0,-14.5 5.4,-6 -5.4,-6" fill={PALETTE.slab} />
                                <line x1={-9} y1={11} x2={9} y2={11} stroke={PALETTE.dmg} stroke-width={2.6} stroke-linecap="round" />
                              </g>
                            }
                          >
                            {/* Overflow: shield-recycle emblem */}
                            <g>
                              <polygon
                                points="0,-12.5 10.8,-6.2 9,5.6 0,12.5 -9,5.6 -10.8,-6.2"
                                fill="none"
                                stroke="#BFDBFE"
                                stroke-width={2.2}
                                stroke-linejoin="round"
                              />
                              <path
                                d="M -4.8,1.8 A 5.4,5.4 0 1,1 4.8,1.8"
                                fill="none"
                                stroke={PALETTE.slab}
                                stroke-width={2}
                                stroke-linecap="round"
                              />
                              <polygon points="5,4 7.6,-0.5 2.4,0.6" fill={PALETTE.slab} />
                            </g>
                          </Show>
                        </Show>
                      </g>
                      {/* TL Corner: Reactive crest */}
                      <rect x={-43} y={-43} width={23} height={15} rx={3.5} fill={accent()} />
                      <text
                        x={-31.5}
                        y={-35.2}
                        text-anchor="middle"
                        dominant-baseline="central"
                        fill={PALETTE.slab}
                        font-family="var(--font-sans)"
                        font-size="9.5"
                        font-weight={800}
                      >
                        {isOverflow() ? "⛨↻" : "⚡↩"}
                      </text>
                    </g>
                  );
                })()}
              </Match>

              {/* PORTAL IN: Full-bleed magenta tile + single r=24 aperture bay */}
              <Match when={kind() === "portal_in"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={CHAMBER_R}
                    fill={PALETTE.slab}
                    stroke={PALETTE.portal}
                    stroke-width={2.1}
                  />
                  <Show when={!hasOrbHere()}>
                    <g class="pcb-portal-swirl">
                      <path d="M -16,-4 A 16.5,16.5 0 0,1 12,-12" fill="none" stroke={PALETTE.portal} stroke-width={2.4} stroke-linecap="round" />
                      <path d="M 16,4 A 16.5,16.5 0 0,1 -12,12" fill="none" stroke={PALETTE.portal} stroke-width={2.4} stroke-linecap="round" />
                      <path d="M -8,6 A 10,10 0 0,1 8,-6" fill="none" stroke={PALETTE.portal} stroke-width={2} stroke-linecap="round" opacity={0.78} />
                    </g>
                    <circle cx={0} cy={0} r={4.5} fill={PALETTE.portal} />
                  </Show>
                  {/* Subtle inward aperture arrows outside the bay */}
                  <polygon points="0,-27.5 3.8,-33.5 -3.8,-33.5" fill={PALETTE.portal} />
                  <polygon points="27.5,0 33.5,3.8 33.5,-3.8" fill={PALETTE.portal} />
                  <polygon points="-27.5,0 -33.5,3.8 -33.5,-3.8" fill={PALETTE.portal} />
                  {/* TL Corner: →◎ crest */}
                  <rect x={-43} y={-43} width={22} height={15} rx={3.5} fill={PALETTE.portal} />
                  <text
                    x={-32}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="9.5"
                    font-weight={800}
                  >
                    →◎
                  </text>
                </g>
              </Match>

              {/* PORTAL OUT: Full-bleed magenta tile + single r=24 aperture bay */}
              <Match when={kind() === "portal_out"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={CHAMBER_R}
                    fill={PALETTE.slab}
                    stroke={PALETTE.portal}
                    stroke-width={2.1}
                  />
                  <Show when={!hasOrbHere()}>
                    <circle cx={0} cy={0} r={13} fill="none" stroke={PALETTE.portal} stroke-width={2} stroke-dasharray="6 4" opacity={0.85} />
                    <circle cx={0} cy={0} r={4} fill={PALETTE.portal} fill-opacity={0.35} stroke={PALETTE.portal} stroke-width={1.6} />
                  </Show>
                  {/* Outward aperture arrows outside the bay */}
                  <polygon points="0,-34 3.8,-28 -3.8,-28" fill={PALETTE.portal} />
                  <polygon points="34,0 28,3.8 28,-3.8" fill={PALETTE.portal} />
                  <polygon points="-34,0 -28,3.8 -28,-3.8" fill={PALETTE.portal} />
                  {/* TL Corner: ◎→ crest */}
                  <rect x={-43} y={-43} width={22} height={15} rx={3.5} fill={PALETTE.portal} />
                  <text
                    x={-32}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="9.5"
                    font-weight={800}
                  >
                    ◎→
                  </text>
                </g>
              </Match>

              {/* WRAPPER IN: cerulean Echo Frame merge-entry cap (+ nested inside return-catch ring!) */}
              <Match when={kind() === "wrapper_in"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  {/* Subtle corner fusion ticks (echoing Combiner visual grammar) */}
                  <polyline points="32,-37 37,-32" stroke={PALETTE.wrapper} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                  <polyline points="-37,32 -32,37" stroke={PALETTE.wrapper} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                  <polyline points="32,37 37,32" stroke={PALETTE.wrapper} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                  <g transform={`scale(${isCombineFlash() ? "1.08" : "1"})`}>
                    <circle
                      cx={0}
                      cy={0}
                      r={CHAMBER_R}
                      fill={PALETTE.slab}
                      stroke={PALETTE.wrapper}
                      stroke-width={isCombineFlash() ? 3 : 2.1}
                    />
                    {/* Bold merge cross (+) inside return-catch arc so summing is clear at a glance */}
                    <Show when={!hasOrbHere()}>
                      <path
                        d="M -13.5,8.5 A 16,16 0 1,1 14.5,6"
                        fill="none"
                        stroke={PALETTE.wrapper}
                        stroke-width={2}
                        stroke-linecap="round"
                        opacity={0.55}
                      />
                      <polygon points="14,10.5 17.5,2.5 9.5,5.5" fill={PALETTE.wrapper} opacity={0.7} />
                      <line x1={-9.5} y1={0} x2={9.5} y2={0} stroke={PALETTE.wrapper} stroke-width={3.6} stroke-linecap="round" />
                      <line x1={0} y1={-9.5} x2={0} y2={9.5} stroke={PALETTE.wrapper} stroke-width={3.6} stroke-linecap="round" />
                    </Show>
                  </g>
                  <rect x={-43} y={-43} width={28} height={15} rx={3.5} fill={PALETTE.wrapper} />
                  <text
                    x={-29}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="9"
                    font-weight={800}
                  >
                    +IN
                  </text>
                </g>
              </Match>

              {/* WRAPPER OUT: cerulean Echo Frame exit cap (loops first pass back to Entry) */}
              <Match when={kind() === "wrapper_out"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={CHAMBER_R}
                    fill={PALETTE.slab}
                    stroke={PALETTE.wrapper}
                    stroke-width={2.1}
                  />
                  <Show when={!hasOrbHere()}>
                    <path
                      d="M 9.5,-6.2 A 12,12 0 1,1 -10.4,-4.4"
                      fill="none"
                      stroke={PALETTE.wrapper}
                      stroke-width={2.8}
                      stroke-linecap="round"
                    />
                    <polygon points="-10.2,-9.2 -14.4,0.8 -4.4,-3.2" fill={PALETTE.wrapper} />
                  </Show>
                  <rect x={-43} y={-43} width={26} height={15} rx={3.5} fill={PALETTE.wrapper} />
                  <text
                    x={-30}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="9"
                    font-weight={800}
                  >
                    ⟲×2
                  </text>
                </g>
              </Match>

              {/* HARMONIC RESONATOR: rose-magenta twin wave (≈) doubling bay */}
              <Match when={kind() === "harmonic"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <g transform={`scale(${isTransformFlash() ? "1.09" : "1"})`}>
                    <circle
                      cx={0}
                      cy={0}
                      r={CHAMBER_R}
                      fill={PALETTE.slab}
                      stroke={PALETTE.harmonic}
                      stroke-width={isTransformFlash() ? 3 : 2.1}
                    />
                    <Show when={!hasOrbHere()}>
                      <path
                        d="M -13,-4.8 Q -6.5,-12.5 0,-4.8 T 13,-4.8"
                        fill="none"
                        stroke={PALETTE.harmonic}
                        stroke-width={3.1}
                        stroke-linecap="round"
                      />
                      <path
                        d="M -13,5.2 Q -6.5,-2.5 0,5.2 T 13,5.2"
                        fill="none"
                        stroke={PALETTE.harmonic}
                        stroke-width={3.1}
                        stroke-linecap="round"
                      />
                    </Show>
                  </g>
                  <rect x={-43} y={-43} width={24} height={15} rx={3.5} fill={PALETTE.harmonic} />
                  <text
                    x={-31}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="9.5"
                    font-weight={800}
                  >
                    ≈2×
                  </text>
                </g>
              </Match>

              {/* SHUTTLE DOUBLER: clean recessed track dock (physical sliding 2× head renders on shuttleBridges!) */}
              <Match when={kind() === "shuttle_doubler"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={CHAMBER_R}
                    fill={PALETTE.slab}
                    stroke={PALETTE.mult}
                    stroke-width={1.6}
                    stroke-dasharray="6 4"
                    stroke-opacity={0.55}
                  />
                </g>
              </Match>

              {/* COMBINER: Full-bleed teal fusion tile + single r=24 aperture bay */}
              <Match when={kind() === "combiner"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  <polyline points="32,-37 37,-32" stroke={PALETTE.combiner} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                  <polyline points="-37,32 -32,37" stroke={PALETTE.combiner} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                  <polyline points="32,37 37,32" stroke={PALETTE.combiner} stroke-width={2} stroke-linecap="round" opacity={0.55} />
                  <g transform={`scale(${isCombineFlash() ? "1.08" : "1"})`}>
                    <circle
                      cx={0}
                      cy={0}
                      r={CHAMBER_R}
                      fill={PALETTE.slab}
                      stroke={PALETTE.combiner}
                      stroke-width={isCombineFlash() ? 2.8 : 2}
                      stroke-opacity={isCombineFlash() ? 1 : 0.8}
                    />
                    <Show when={!hasOrbHere()}>
                      <g opacity={0.88}>
                        <line x1={-11} y1={0} x2={11} y2={0} stroke={PALETTE.combiner} stroke-width={3.8} stroke-linecap="round" />
                        <line x1={0} y1={-11} x2={0} y2={11} stroke={PALETTE.combiner} stroke-width={3.8} stroke-linecap="round" />
                      </g>
                    </Show>
                  </g>
                  {/* TL Corner: + crest */}
                  <rect x={-43} y={-43} width={20} height={15} rx={3.5} fill={PALETTE.combiner} />
                  <text
                    x={-33}
                    y={-35.2}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-sans)"
                    font-size="12"
                    font-weight={800}
                  >
                    +
                  </text>
                </g>
              </Match>

              {/* SPACER (Armor Plate): quiet machined bevel, corner rivets & etched shield crest */}
              <Match when={kind() === "spacer"}>
                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)})`}>
                  {/* Four tiny machined corner armor rivets */}
                  <circle cx={-34} cy={-34} r={2.2} fill={PALETTE.slabEdge} stroke={PALETTE.ink3} stroke-width={0.7} />
                  <circle cx={34} cy={-34} r={2.2} fill={PALETTE.slabEdge} stroke={PALETTE.ink3} stroke-width={0.7} />
                  <circle cx={-34} cy={34} r={2.2} fill={PALETTE.slabEdge} stroke={PALETTE.ink3} stroke-width={0.7} />
                  <circle cx={34} cy={34} r={2.2} fill={PALETTE.slabEdge} stroke={PALETTE.ink3} stroke-width={0.7} />
                  {/* Subtle etched armor shield silhouette around the cross-dimple */}
                  <polygon
                    points="0,-20 17,-11 14,9 0,21 -14,9 -17,-11"
                    fill="none"
                    stroke={PALETTE.ink3}
                    stroke-width={1.5}
                    stroke-linejoin="round"
                    opacity={0.62}
                  />
                  <line x1={-7.5} y1={0} x2={7.5} y2={0} stroke={PALETTE.ink3} stroke-width={1.9} stroke-linecap="round" />
                  <line x1={0} y1={-7.5} x2={0} y2={7.5} stroke={PALETTE.ink3} stroke-width={1.9} stroke-linecap="round" />
                </g>
              </Match>
            </Switch>

            {/* Frozen 45° ice-blue hatched inner rim (rendered above full-bleed surface so freeze is unmistakable!) */}
            <Show when={frozen()}>
              <rect
                x={o().x + 2.5}
                y={o().y + 2.5}
                width={CELL_SIZE - 5}
                height={CELL_SIZE - 5}
                rx={5}
                fill="none"
                stroke={`url(#${idPrefix()}-ice-hatch)`}
                stroke-width={4}
              />
              <rect
                x={o().x + 4.5}
                y={o().y + 4.5}
                width={CELL_SIZE - 9}
                height={CELL_SIZE - 9}
                rx={3.5}
                fill="none"
                stroke={PALETTE.ice}
                stroke-width={1.1}
                stroke-opacity={0.78}
              />
            </Show>

            {/* ---------------------------------------------------
                ZONE TOP-RIGHT (TR): Status (Frozen) or Hover ↻
               --------------------------------------------------- */}
            <Switch>
              <Match when={frozen()}>
                <g>
                  <rect
                    x={o().x + CELL_SIZE - 33 - 2.5}
                    y={o().y + 7.5}
                    width={27}
                    height={16}
                    rx={3.5}
                    fill={PALETTE.ice}
                  />
                  <text
                    x={o().x + CELL_SIZE - 19.5 - 2.5}
                    y={o().y + 16}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="9.5"
                    font-weight={700}
                  >
                    {`❄${ref().state.frozenTurns}`}
                  </text>
                </g>
              </Match>

              <Match when={showRotate()}>
                <g>
                  <rect
                    x={o().x + CELL_SIZE - 26}
                    y={o().y + 6.5}
                    width={19}
                    height={19}
                    rx={3.5}
                    fill={PALETTE.ink}
                  />
                  <text
                    x={o().x + CELL_SIZE - 16.5}
                    y={o().y + 16.5}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-sans)"
                    font-size="12.5"
                    font-weight={700}
                  >
                    ↻
                  </text>
                </g>
              </Match>
            </Switch>

            {/* ---------------------------------------------------
                ZONE BOTTOM-LEFT (BL): PAST Last-Tick Echo (Grey)
               --------------------------------------------------- */}
            <Show when={blEcho()}>
              {(echo) => (
                <CornerChip
                  x={o().x + 6 + statusInset()}
                  y={o().y + CELL_SIZE - 22 - statusInset()}
                  align="left"
                  chip={echo()}
                  past
                />
              )}
            </Show>

            {/* ---------------------------------------------------
                ZONE BOTTOM-RIGHT (BR): FUTURE Next-Tick Forecast
               --------------------------------------------------- */}
            <Show when={brForecast()}>
              {(chip) => (
                <CornerChip
                  x={o().x + CELL_SIZE - 6 - statusInset()}
                  y={o().y + CELL_SIZE - 22 - statusInset()}
                  align="right"
                  chip={chip()}
                />
              )}
            </Show>
          </g>
        );
      }}
    </For>
  );
}
