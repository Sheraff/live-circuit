import { For, Show } from "solid-js";
import {
  cellKey,
  DIRECTIONS,
  DIR_DELTA,
  flipPose,
  getAccumulatorConfig,
  getCrossoverConfig,
  getReactiveProducerConfig,
  getResonatorWings,
  getSkimmerConfig,
  opposite,
  transformDir,
} from "../../engine/geometry";
import type { BoardCellRef } from "../../engine/simulation";
import {
  buildCellTracks,
  buildMomentumElbowGeometry,
  CELL_SIZE,
  cellCenter,
  cellOrigin,
  clamp01,
  crossoverLaneKey,
  dirAngleDeg,
  easeInOutQuad,
  easeOutCubic,
  hasTintedSurface,
  isMachineTile,
  lerp,
  machineTintFill,
  PALETTE,
  tileAccentColor,
} from "../svgHelpers";
import type { BoardSeamAnalysis, computeCellForecasts } from "../svgHelpers";
import type { CellEcho, PcbBoardProps, TickAnimationState } from "../uiTypes";
import { buildShiftPieceExtras, computeAccumulatorLedState } from "./pcbBoardCompute";
import {
  CHAMBER_R,
  MACHINE_HALF,
  MOMENTUM_CHEVRON_XS,
  shiftRotationEase,
  shortestRotationDeltaDeg,
} from "./pcbTypes";
import type {
  ActiveAltFlipInfo,
  ActiveSkimInfo,
  ComponentActionAnim,
  RenderedPieceEntry,
  RetaliationChargeState,
  ShuttleSlideInfo,
} from "./pcbTypes";
import { PcbMachineBays } from "./PcbMachineBays";
import { PcbPieceBridges } from "./PcbPieceBridges";
import { OrbNode } from "./PcbPrimitives";

export interface PcbPieceLayerProps {
  side: "player" | "enemy";
  isForecastScrub?: boolean;
  idPrefix: string;
  hoveredInstanceId?: string | null;
  justPlacedId?: string | null;
  justFlippedId?: string | null;
  justFlippedSeq?: number;
  rotatingHint?: PcbBoardProps["rotatingHint"];
  animNow: TickAnimationState | null;
  cellMap: ReadonlyMap<string, BoardCellRef>;
  isCellVisiblyFrozen: (ref: BoardCellRef) => boolean;
  poweredCells: ReadonlySet<string>;
  seamAnalysis: BoardSeamAnalysis;
  orbOccupiedCells: ReadonlySet<string>;
  transformingCellKeys: ReadonlySet<string>;
  harmonicResonatingIds: ReadonlySet<string>;
  wrapperEchoPairs: ReadonlyMap<string, number>;
  shuttleSlideByPiece: ReadonlyMap<string, ShuttleSlideInfo>;
  combiningCellKeys: ReadonlySet<string>;
  momentumFlashMap: ReadonlyMap<string, { t: number; streak: number }>;
  momentumFlashKeys: ReadonlySet<string>;
  resonatorFlashKeys: ReadonlySet<string>;
  retaliationChargeState: RetaliationChargeState;
  activeSkimMap: ReadonlyMap<string, ActiveSkimInfo>;
  activeAltFlipMap: ReadonlyMap<string, ActiveAltFlipInfo>;
  componentActionAnim: ComponentActionAnim;
  shiftProgress: number;
  shiftSpotlightDim: number;
  preShiftEnemyPowered: ReadonlySet<string>;
  renderedPieces: readonly RenderedPieceEntry[];
  cellEchoes: ReadonlyMap<string, CellEcho>;
  cellForecasts: ReturnType<typeof computeCellForecasts>;
  allowRotateBadge: boolean;
  sinkFacingAngle: number;
  matFill: string;
}

export function PcbPieceLayer(props: PcbPieceLayerProps) {
  const animNow = () => props.animNow;
  const cellMap = () => props.cellMap;
  const isCellVisiblyFrozen = (ref: BoardCellRef) => props.isCellVisiblyFrozen(ref);
  const poweredCells = () => props.poweredCells;
  const seamAnalysis = () => props.seamAnalysis;
  const orbOccupiedCells = () => props.orbOccupiedCells;
  const transformingCellKeys = () => props.transformingCellKeys;
  const harmonicResonatingIds = () => props.harmonicResonatingIds;
  const wrapperEchoPairs = () => props.wrapperEchoPairs;
  const shuttleSlideByPiece = () => props.shuttleSlideByPiece;
  const combiningCellKeys = () => props.combiningCellKeys;
  const momentumFlashMap = () => props.momentumFlashMap;
  const momentumFlashKeys = () => props.momentumFlashKeys;
  const resonatorFlashKeys = () => props.resonatorFlashKeys;
  const retaliationChargeState = () => props.retaliationChargeState;
  const activeSkimMap = () => props.activeSkimMap;
  const componentActionAnim = () => props.componentActionAnim;
  const shiftProgress = () => props.shiftProgress;
  const shiftSpotlightDim = () => props.shiftSpotlightDim;
  const preShiftEnemyPowered = () => props.preShiftEnemyPowered;
  const renderedPieces = () => props.renderedPieces;
  const matFill = () => props.matFill;
  const buildShiftPieceExtrasLocal = (
    cells: readonly BoardCellRef[],
    role: "remove" | "rotate" | "place",
    poweredSet: ReadonlySet<string>,
    dockFade: number,
  ) => buildShiftPieceExtras(cells, role, poweredSet, dockFade, seamAnalysis());

  return (
    <g>
      <For each={renderedPieces()} keyed={(entry) => entry.key}>
        {(entry) => {
          const shiftRole = () => entry().shiftRole;
          const isShiftAnimated = () => shiftRole() !== "static";
          const isShiftFlip = () => {
            const ch = entry().change;
            return shiftRole() === "rotate" && ch?.kind === "rotate" && Boolean(ch.fromFlipped) !== Boolean(ch.toFlipped);
          };
          const shiftRotEased = () => shiftRotationEase(clamp01((shiftProgress() - 0.32) / 0.54));
          const flipSwapped = () => shiftRotEased() >= 0.5;
          const grp = () => (isShiftFlip() && !flipSwapped() && entry().preFlipGrp ? entry().preFlipGrp! : entry().grp);
          const piecePoweredSet = () =>
            shiftRole() === "remove" ? preShiftEnemyPowered() : poweredCells();
          const isHovered = () => !isShiftAnimated() && props.hoveredInstanceId === grp().instanceId;
          const isJustPlaced = () => !isShiftAnimated() && props.justPlacedId === grp().instanceId;
          const flipClass = () => {
            if (isShiftAnimated()) return undefined;
            if (props.justFlippedId !== grp().instanceId) return undefined;
            const parity = (props.justFlippedSeq ?? 0) % 2 === 0 ? "a" : "b";
            return `pcb-piece-just-flipped pcb-piece-just-flipped-${parity}`;
          };
          const twistClass = () => {
            if (isShiftAnimated()) return undefined;
            const hint = props.rotatingHint;
            if (!hint || hint.instanceId !== grp().instanceId) return undefined;
            const parity = hint.seq % 2 === 0 ? "a" : "b";
            return hint.deltaSteps === 1 ? `pcb-twist-cw-${parity}` : `pcb-twist-ccw-${parity}`;
          };
          const animOrigin = () => {
            if (twistClass()) {
              return `${grp().anchorCenter.x.toFixed(1)}px ${grp().anchorCenter.y.toFixed(1)}px`;
            }
            return `${grp().centroid.x.toFixed(1)}px ${grp().centroid.y.toFixed(1)}px`;
          };

          const shiftFlipResidualDelta = () => {
            const ch = entry().change;
            if (!isShiftFlip() || !ch || ch.kind !== "rotate") return 0;
            const pureMirror = flipPose(ch.fromRotation, Boolean(ch.fromFlipped));
            return shortestRotationDeltaDeg(pureMirror.rotation, ch.toRotation);
          };

          const shiftAngleDeg = () => {
            const ch = entry().change;
            if (shiftRole() !== "rotate" || !ch || ch.kind !== "rotate") return 0;
            const t = shiftRotEased();
            if (isShiftFlip()) {
              const residual = shiftFlipResidualDelta();
              if (residual === 0) return 0;
              return flipSwapped() ? residual * (t - 1) : residual * t;
            }
            const deltaDeg = shortestRotationDeltaDeg(ch.fromRotation, ch.toRotation);
            return lerp(-deltaDeg, 0, t);
          };

          const counterRotDeg = () => -shiftAngleDeg();
          const counterRotTransform = (cx = 0, cy = 0) => {
            const d = counterRotDeg();
            return Math.abs(d) > 0.05 ? `rotate(${d.toFixed(2)}, ${cx}, ${cy})` : undefined;
          };

          const shiftTransform = () => {
            const role = shiftRole();
            if (role === "static") return undefined;
            const sp = shiftProgress();
            if (role === "rotate") {
              const ax = entry().grp.anchorCenter.x;
              const ay = entry().grp.anchorCenter.y;
              if (isShiftFlip()) {
                const eased = shiftRotEased();
                const scaleX = Math.max(0.06, Math.abs(Math.cos(Math.PI * eased)));
                const residual = shiftFlipResidualDelta();
                if (residual === 0) {
                  return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) scale(${scaleX.toFixed(4)}, 1) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
                }
                const rot = residual * eased;
                if (!flipSwapped()) {
                  return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${rot.toFixed(2)}) scale(${scaleX.toFixed(4)}, 1) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
                }
                return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${rot.toFixed(2)}) scale(${scaleX.toFixed(4)}, 1) rotate(${(-residual).toFixed(2)}) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
              }
              const angle = shiftAngleDeg();
              return `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${angle.toFixed(2)}) translate(${(-ax).toFixed(1)}, ${(-ay).toFixed(1)})`;
            }
            if (role === "remove") {
              const cx = grp().centroid.x;
              const cy = grp().centroid.y;
              const t = easeInOutQuad(clamp01((sp - 0.3) / 0.26));
              const dy = lerp(0, -10, t);
              const s = lerp(1, 0.82, t);
              return `translate(${cx.toFixed(1)}, ${(cy + dy).toFixed(2)}) scale(${s.toFixed(4)}) translate(${(-cx).toFixed(1)}, ${(-cy).toFixed(1)})`;
            }
            if (role === "place") {
              const cx = grp().centroid.x;
              const cy = grp().centroid.y;
              const t = easeOutCubic(clamp01((sp - 0.48) / 0.36));
              const dy = lerp(-14, 0, t);
              const s = lerp(1.08, 1.0, t);
              return `translate(${cx.toFixed(1)}, ${(cy + dy).toFixed(2)}) scale(${s.toFixed(4)}) translate(${(-cx).toFixed(1)}, ${(-cy).toFixed(1)})`;
            }
            return undefined;
          };

          const shadowOffsetY = () => {
            const role = shiftRole();
            const sp = shiftProgress();
            if (role === "remove") return lerp(3, 7, easeInOutQuad(clamp01((sp - 0.3) / 0.26)));
            if (role === "place") return lerp(7, 3, easeOutCubic(clamp01((sp - 0.48) / 0.36)));
            return 3;
          };

          const groupOpacity = () => {
            const role = shiftRole();
            const sp = shiftProgress();
            if (role === "remove") {
              if (sp >= 0.56) return 0;
              return lerp(1, 0, clamp01((sp - 0.3) / 0.26));
            }
            if (role === "place") {
              if (sp < 0.48) return 0;
              return clamp01((sp - 0.48) / 0.12);
            }
            if (role === "rotate") return 1;
            return grp().opacity * shiftSpotlightDim();
          };

          const shiftExtras = () => {
            const role = shiftRole();
            if (role === "static") return null;
            const sp = shiftProgress();
            const dockFade =
              role === "remove"
                ? 1
                : role === "rotate"
                  ? 1 - clamp01((sp - 0.84) / 0.1)
                  : 1 - clamp01((sp - 0.84) / 0.1);
            return buildShiftPieceExtrasLocal(grp().cells, role, piecePoweredSet(), dockFade);
          };

          const resonatorCoils = () => {
            const out: Array<{
              key: string;
              fromX: number;
              fromY: number;
              dist: number;
              angleDeg: number;
              energized: boolean;
              flashing: boolean;
            }> = [];
            const inMachine = animNow()?.phase === "machine";
            for (const ref of grp().cells) {
              if (ref.cellDef.kind !== "resonator") continue;
              const rk = cellKey(ref.x, ref.y);
              const rc = cellCenter(ref.x, ref.y);
              const isCoreFlashing = resonatorFlashKeys().has(rk);
              for (const wi of getResonatorWings(ref.def, ref.cellIndex)) {
                const wing = grp().cells.find((w) => w.cellIndex === wi);
                if (!wing) continue;
                const wc = cellCenter(wing.x, wing.y);
                const wingOrb = inMachine
                  ? Boolean(wing.state.orb != null && wing.state.orb.value > 0)
                  : orbOccupiedCells().has(cellKey(wing.x, wing.y));
                out.push({
                  key: `rc-${rk}-${wi}`,
                  fromX: wc.x,
                  fromY: wc.y,
                  dist: Math.hypot(rc.x - wc.x, rc.y - wc.y),
                  angleDeg: (Math.atan2(rc.y - wc.y, rc.x - wc.x) * 180) / Math.PI,
                  energized: wingOrb,
                  flashing: isCoreFlashing && wingOrb,
                });
              }
            }
            return out;
          };

          const lockedBolts = () => {
            if (props.side !== "player" || !grp().piece.locked) return [];
            const owned = new Set(grp().cells.map((c) => cellKey(c.x, c.y)));
            const out: Array<{ key: string; x: number; y: number }> = [];
            for (const ref of grp().cells) {
              const o = cellOrigin(ref.x, ref.y);
              const corners: Array<{ k: string; dx: number; dy: number; x: number; y: number }> = [
                { k: "tl", dx: -1, dy: -1, x: o.x + 5.5, y: o.y + 5.5 },
                { k: "tr", dx: 1, dy: -1, x: o.x + CELL_SIZE - 5.5, y: o.y + 5.5 },
                { k: "bl", dx: -1, dy: 1, x: o.x + 5.5, y: o.y + CELL_SIZE - 5.5 },
                { k: "br", dx: 1, dy: 1, x: o.x + CELL_SIZE - 5.5, y: o.y + CELL_SIZE - 5.5 },
              ];
              for (const cn of corners) {
                if (!owned.has(cellKey(ref.x + cn.dx, ref.y)) && !owned.has(cellKey(ref.x, ref.y + cn.dy))) {
                  out.push({ key: `bolt-${ref.x},${ref.y}-${cn.k}`, x: cn.x, y: cn.y });
                }
              }
            }
            return out;
          };

          return (
            <Show when={groupOpacity() > 0.005}>
            <g
              class={[
                "pcb-piece-group",
                twistClass(),
                flipClass(),
                {
                  "pcb-snap-pop": isJustPlaced() && !twistClass() && !flipClass(),
                },
              ]}
              transform={shiftTransform()}
              opacity={groupOpacity()}
              style={
                isShiftAnimated()
                  ? { transition: "none" }
                  : {
                      "transform-origin": animOrigin(),
                      "transform-box": "view-box",
                    }
              }
            >
              {/* Hard crisp bottom drop shadow (elevates gently during lift-out / seat-down) */}
              <path
                d={grp().slabPath}
                fill={PALETTE.slabEdge}
                transform={`translate(0, ${shadowOffsetY().toFixed(2)})`}
              />

              {/* Merged flat bone-white ceramic slab body */}
              <path
                d={grp().slabPath}
                fill={PALETTE.slab}
                stroke={PALETTE.ink}
                stroke-width={isShiftAnimated() ? 1.9 : grp().highlighted || (isHovered() && !grp().piece.locked) ? 2.2 : 1.5}
                stroke-linejoin="round"
              />

              {/* Per-cell full-bleed surfaces: spacer recess & full-bleed 92×92 tinted machine containers (ZERO floating inner box!) */}
              <For each={grp().cells} keyed={(ref) => `surf-${cellKey(ref.x, ref.y)}`}>
                {(ref) => {
                  const k = () => cellKey(ref().x, ref().y);
                  const o = () => cellOrigin(ref().x, ref().y);
                  const c = () => cellCenter(ref().x, ref().y);
                  const kind = () => ref().cellDef.kind;
                  const frozen = () => isCellVisiblyFrozen(ref());
                  const isTransformFlash = () => transformingCellKeys().has(k());
                  const isCombineFlash = () => combiningCellKeys().has(k());
                  const isResFlash = () => resonatorFlashKeys().has(k());
                  const isStamp = () =>
                    (kind() === "producer" ||
                      kind() === "rotary_producer" ||
                      kind() === "resonator" ||
                      kind() === "reactive_producer") &&
                    componentActionAnim().producerStampKeys.has(k());
                  const isAccumCharging = () =>
                    kind() === "accumulator" && componentActionAnim().accumChargeKeys.has(k());
                  const accumLed = () =>
                    kind() === "accumulator"
                      ? computeAccumulatorLedState(ref().state, getAccumulatorConfig(ref().cellDef).releaseEvery, frozen())
                      : null;
                  const isAccumLit = () =>
                    kind() === "accumulator" && (Boolean(accumLed()?.lit) || isAccumCharging());
                  const isAccumReady = () =>
                    kind() === "accumulator" && Boolean(accumLed()?.ready);
                  const isSplitterFlash = () =>
                    kind() === "splitter" && componentActionAnim().splitterSqueezeKeys.has(k()) && componentActionAnim().splitterFlash > 0.08;
                  const isRetalCharging = () =>
                    kind() === "reactive_producer" &&
                    !frozen() &&
                    getReactiveProducerConfig(ref().cellDef).trigger === "damage_taken" &&
                    retaliationChargeState().active;
                  const isSyncWaiting = () => {
                    if (kind() !== "sync_gate" || !ref().state.orb || frozen()) return false;
                    const gates = ref().def.cells.flatMap((cd, i) => (cd.kind === "sync_gate" ? [i] : []));
                    return !gates.every((i) => {
                      const st = ref().piece.cellStates[i];
                      return st && st.orb !== null && st.frozenTurns === 0;
                    });
                  };
                  const isSyncArmed = () => {
                    if (kind() !== "sync_gate" || !ref().state.orb || frozen()) return false;
                    if (componentActionAnim().syncReleaseCellKeys.has(k())) return false;
                    const gates = ref().def.cells.flatMap((cd, i) => (cd.kind === "sync_gate" ? [i] : []));
                    return gates.every((i) => {
                      const st = ref().piece.cellStates[i];
                      return st && st.orb !== null && st.frozenTurns === 0;
                    });
                  };
                  const isSyncReleasing = () =>
                    kind() === "sync_gate" && componentActionAnim().syncReleaseCellKeys.has(k());
                  const isSkimSlicing = () => kind() === "skimmer" && activeSkimMap().has(k());
                  const isMomentumFlash = () => kind() === "momentum" && momentumFlashKeys().has(k());

                  const containerFill = () => {
                    const kd = kind();
                    if (kd === "producer" || kd === "rotary_producer") {
                      return isStamp() ? "#FDECC8" : machineTintFill(kd);
                    }
                    if (kd === "multiplier" || kd === "shuttle_doubler") return isTransformFlash() ? "#C9EED8" : machineTintFill(kd);
                    if (kd === "adder") return isTransformFlash() ? "#C3ECE4" : machineTintFill(kd);
                    if (kd === "harmonic") return isTransformFlash() ? "#FBCFE8" : machineTintFill(kd);
                    if (kd === "combiner") return isCombineFlash() ? "#CCFBF1" : machineTintFill(kd);
                    if (kd === "wrapper_in") return isCombineFlash() ? "#BAE6FD" : machineTintFill(kd);
                    if (kd === "accumulator") {
                      if (isAccumCharging()) return "#FDF2D8";
                      if (isAccumReady()) return "#FDF0D2";
                      return isAccumLit() ? machineTintFill(kd) : "#F5F2EA";
                    }
                    if (kd === "splitter") return isSplitterFlash() ? "#F6ECFD" : machineTintFill(kd);
                    if (kd === "resonator") return isResFlash() ? "#FEF3C7" : machineTintFill(kd);
                    if (kd === "sync_gate") {
                      if (isSyncReleasing()) return "#FEF3C7";
                      if (isSyncArmed()) return "#E6F5EC";
                      return isSyncWaiting() ? "#FEF7E6" : machineTintFill(kd);
                    }
                    if (kd === "skimmer") return isSkimSlicing() ? "#FEF1DA" : machineTintFill(kd);
                    if (kd === "momentum") return isMomentumFlash() ? "#FEEBD2" : machineTintFill(kd);
                    if (kd === "reactive_producer") {
                      const isOverflow = getReactiveProducerConfig(ref().cellDef).trigger === "shield_wasted";
                      if (isOverflow) return isStamp() ? "#DBEAFE" : "#E8EFFC";
                      if (isRetalCharging()) return "#FCD6D2";
                      return isStamp() ? "#FEE2E2" : "#FCEAE7";
                    }
                    return machineTintFill(kd);
                  };

                  const containerAccent = () => {
                    const kd = kind();
                    if (kd === "reactive_producer") {
                      return getReactiveProducerConfig(ref().cellDef).trigger === "shield_wasted"
                        ? PALETTE.shield
                        : PALETTE.dmg;
                    }
                    if (kd === "sync_gate") {
                      if (isSyncReleasing()) return "#F59E0B";
                      if (isSyncArmed()) return PALETTE.mult;
                      if (isSyncWaiting()) return PALETTE.momentum;
                    }
                    if (kd === "resonator" && isResFlash()) return "#F59E0B";
                    if (kd === "splitter" && isSplitterFlash()) return PALETTE.slow;
                    if (kd === "accumulator") {
                      if (isAccumCharging() || isAccumReady()) return PALETTE.orb;
                      return isAccumLit() ? PALETTE.acc : PALETTE.ink3;
                    }
                    return tileAccentColor(kd);
                  };

                  const isHot = () =>
                    isTransformFlash() ||
                    isCombineFlash() ||
                    isResFlash() ||
                    isStamp() ||
                    isAccumLit() ||
                    isSplitterFlash() ||
                    isRetalCharging() ||
                    isSyncWaiting() ||
                    isSyncArmed() ||
                    isSyncReleasing() ||
                    isSkimSlicing() ||
                    isMomentumFlash();

                  const accumFillH = () => {
                    if (kind() !== "accumulator") return 0;
                    const pulseBoost = isAccumCharging() ? componentActionAnim().accumPulse * 10 : 0;
                    return Math.min(86, 14 + ref().state.storedValue * 6.2 + pulseBoost);
                  };

                  return (
                    <g pointer-events="none">
                      <Show when={kind() === "spacer"}>
                        <rect
                          x={o().x + 4}
                          y={o().y + 4}
                          width={CELL_SIZE - 8}
                          height={CELL_SIZE - 8}
                          rx={5}
                          fill={PALETTE.slabSpacer}
                          stroke={PALETTE.slabEdge}
                          stroke-width={1.2}
                        />
                      </Show>

                      {/* Full-bleed 92×92 tinted ceramic container sitting flush inside ceramic slab border */}
                      <Show when={hasTintedSurface(kind())}>
                        <rect
                          x={c().x - MACHINE_HALF}
                          y={c().y - MACHINE_HALF}
                          width={MACHINE_HALF * 2}
                          height={MACHINE_HALF * 2}
                          rx={5}
                          fill={containerFill()}
                          stroke={containerAccent()}
                          stroke-width={isHot() ? 1.8 : 1.2}
                          stroke-opacity={isHot() ? 0.92 : 0.44}
                        />
                        {/* Accumulator full-bleed rising amber reservoir fill gauge */}
                        <Show when={kind() === "accumulator" && (ref().state.storedValue > 0 || isAccumCharging())}>
                          <rect
                            x={c().x - MACHINE_HALF + 2}
                            y={c().y + MACHINE_HALF - 2 - accumFillH()}
                            width={(MACHINE_HALF - 2) * 2}
                            height={accumFillH()}
                            rx={4}
                            fill={
                              isAccumCharging()
                                ? "rgba(245, 166, 0, 0.34)"
                                : isAccumReady()
                                  ? "rgba(180, 83, 9, 0.26)"
                                  : "rgba(180, 83, 9, 0.14)"
                            }
                          />
                        </Show>
                        {/* Retaliation Core real-time warm vermilion charging glow when hit during opposing offense */}
                        <Show when={isRetalCharging()}>
                          <rect
                            x={c().x - MACHINE_HALF + 1}
                            y={c().y - MACHINE_HALF + 1}
                            width={(MACHINE_HALF - 1) * 2}
                            height={(MACHINE_HALF - 1) * 2}
                            rx={5}
                            fill={PALETTE.dmg}
                            fill-opacity={0.14 + Math.sin(retaliationChargeState().t * Math.PI) * 0.22}
                            stroke={PALETTE.dmg}
                            stroke-width={2.2}
                            stroke-opacity={0.55 + Math.sin(retaliationChargeState().t * Math.PI) * 0.45}
                          />
                        </Show>
                      </Show>
                    </g>
                  );
                }}
              </For>

              {/* Internal cell tracks (powered = bold ink + luminous golden flow beads; sculpted Momentum Rail, Skimmer Slicer, Over/Under Crossover!) */}
              <For each={grp().cells} keyed={(ref) => `trk-${cellKey(ref.x, ref.y)}`}>
                {(ref) => {
                  const k = () => cellKey(ref().x, ref().y);
                  const c = () => cellCenter(ref().x, ref().y);
                  const frozen = () => isCellVisiblyFrozen(ref());
                  const kind = () => ref().cellDef.kind;
                  const tracks = () =>
                    buildCellTracks(
                      c().x,
                      c().y,
                      ref().ports,
                      isShiftAnimated() ? undefined : seamAnalysis().openOutDirsByCell.get(k()),
                      isShiftAnimated() ? undefined : seamAnalysis().openInDirsByCell.get(k()),
                      CELL_SIZE,
                      {
                        kind: kind(),
                        cellDef: ref().cellDef,
                        rotation: ref().piece.rotation,
                        flipped: Boolean(ref().piece.flipped),
                        altIndex: ref().state.altIndex,
                      },
                    );
                  const isSegPowered = (lane?: "A" | "B") =>
                    lane
                      ? piecePoweredSet().has(crossoverLaneKey(ref().x, ref().y, lane))
                      : piecePoweredSet().has(k());
                  const crossoverMeta = () => {
                    if (kind() !== "crossover") return null;
                    const cfg = getCrossoverConfig(ref().cellDef);
                    const flipped = Boolean(ref().piece.flipped);
                    return {
                      overAngle: dirAngleDeg(transformDir(cfg.laneA.out, ref().piece.rotation, flipped)),
                      underAngle: dirAngleDeg(transformDir(cfg.laneB.out, ref().piece.rotation, flipped)),
                    };
                  };
                  // Show quiet directional tick ONLY on unpowered plain conduits/crossovers (zero arrow soup!)
                  const allowUnpoweredTick = () =>
                    !isMachineTile(kind()) &&
                    kind() !== "momentum" &&
                    kind() !== "skimmer" &&
                    !orbOccupiedCells().has(k()) &&
                    !animNow();
                  const momentumMeta = () => {
                    if (kind() !== "momentum") return null;
                    const inDir = DIRECTIONS.find((d) => ref().ports[d] === "input") ?? "S";
                    const outDir = DIRECTIONS.find((d) => ref().ports[d] === "output") ?? "N";
                    const straight = opposite(inDir) === outDir;
                    const pulse = momentumFlashMap().get(k());
                    const orbStreak = ref().state.orb?.momentumStreak ?? 0;
                    const streak = pulse ? pulse.streak : orbStreak;
                    return { inDir, outDir, straight, pulse, streak };
                  };
                  const skimmerMeta = () => {
                    if (kind() !== "skimmer") return null;
                    const cfg = getSkimmerConfig(ref().cellDef);
                    const flipped = Boolean(ref().piece.flipped);
                    const mainDir = transformDir(cfg.primaryDir, ref().piece.rotation, flipped);
                    const skimDir = transformDir(cfg.skimDir, ref().piece.rotation, flipped);
                    const active = activeSkimMap().get(k());
                    return { mainDir, skimDir, amount: cfg.skimAmount, active };
                  };

                  return (
                    <g pointer-events="none">
                      {/* Crossover Lane B recessed underpass tunnel bed & tunnel-mouth arch brackets */}
                      <Show when={crossoverMeta()}>
                        {(xm) => (
                          <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${xm().underAngle})`}>
                            {/* Recessed warm stone tunnel trough */}
                            <rect x={-44} y={-11} width={88} height={22} rx={3.5} fill="#E5DFD2" stroke="#CEC5B3" stroke-width={1} />
                            {/* Subtle tunnel-mouth shadow recesses flanking the overpass */}
                            <rect x={-19} y={-10.5} width={6} height={21} fill="rgba(29, 28, 26, 0.14)" />
                            <rect x={13} y={-10.5} width={6} height={21} fill="rgba(29, 28, 26, 0.14)" />
                            {/* Crisp tunnel-mouth arch brackets */}
                            <polyline points="-22,-13 -16,-11 -16,11 -22,13" fill="none" stroke={PALETTE.ink2} stroke-width={1.7} stroke-linecap="round" stroke-linejoin="round" opacity={0.72} />
                            <polyline points="22,-13 16,-11 16,11 22,13" fill="none" stroke={PALETTE.ink2} stroke-width={1.7} stroke-linecap="round" stroke-linejoin="round" opacity={0.72} />
                          </g>
                        )}
                      </Show>

                      <For each={tracks().segments} keyed={(seg) => seg.key}>
                        {(seg) => {
                          const segPowered = () => isSegPowered(seg().lane);
                          const inactive = () => Boolean(seg().inactive);
                          const isSkimSpur = () => Boolean(seg().skimSpur);
                          const strokeCol = () =>
                            isSkimSpur()
                              ? segPowered()
                                ? PALETTE.skimmer
                                : "#A6825A"
                              : inactive()
                                ? PALETTE.ink3
                                : segPowered()
                                  ? PALETTE.ink
                                  : PALETTE.ink3;
                          const strokeW = () =>
                            isSkimSpur()
                              ? segPowered()
                                ? 4.4
                                : 3.4
                              : inactive()
                                ? 4.4
                                : segPowered()
                                  ? 6.5
                                  : 5;
                          const segOp = () => (inactive() ? 0.52 : segPowered() ? 1 : 0.56);
                          const flowOn = () => segPowered() && !inactive() && !frozen();
                          return (
                            <g>
                              {/* Crossover Lane A elevated ceramic overpass bridge deck + cast drop-shadow onto Lane B! */}
                              <Show when={seg().bridgeOver && crossoverMeta()}>
                                <g
                                  transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${crossoverMeta()!.overAngle})`}
                                >
                                  {/* Cast drop shadow beneath elevated bridge onto Lane B underpass */}
                                  <rect
                                    x={-22}
                                    y={-9}
                                    width={44}
                                    height={22.5}
                                    rx={2.5}
                                    fill="rgba(29, 28, 26, 0.22)"
                                  />
                                  {/* Elevated ceramic bridge deck */}
                                  <rect
                                    x={-23}
                                    y={-10.5}
                                    width={46}
                                    height={21}
                                    rx={2.5}
                                    fill={PALETTE.slab}
                                  />
                                  {/* Sculpted parapet curbs / guardrails */}
                                  <line
                                    x1={-22}
                                    y1={-10.5}
                                    x2={22}
                                    y2={-10.5}
                                    stroke={PALETTE.ink}
                                    stroke-width={2}
                                    stroke-linecap="round"
                                    opacity={0.82}
                                  />
                                  <line
                                    x1={-22}
                                    y1={10.5}
                                    x2={22}
                                    y2={10.5}
                                    stroke={PALETTE.ink}
                                    stroke-width={2}
                                    stroke-linecap="round"
                                    opacity={0.82}
                                  />
                                  {/* Subtle bridge deck inner flange hairlines */}
                                  <line x1={-20} y1={-7.5} x2={20} y2={-7.5} stroke={PALETTE.hairline} stroke-width={1} />
                                  <line x1={-20} y1={7.5} x2={20} y2={7.5} stroke={PALETTE.hairline} stroke-width={1} />
                                </g>
                              </Show>

                              <path
                                d={seg().d}
                                fill="none"
                                stroke={strokeCol()}
                                stroke-width={strokeW()}
                                stroke-dasharray={inactive() ? "5 5" : undefined}
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                opacity={segOp()}
                              />

                              {/* Crisp drifting luminous golden flow-beads along powered tracks */}
                              <Show when={flowOn()}>
                                <path d={seg().d} class="pcb-track-flow" />
                              </Show>
                            </g>
                          );
                        }}
                      </For>

                      {/* Momentum Rail: Braun ceramic fine-line copper induction coils, 3 flanking copper chevrons & '+↗' corner crest */}
                      <Show when={momentumMeta()}>
                        {(mm) => {
                          const powered = () => isSegPowered();
                          const railColor = () =>
                            mm().pulse
                              ? "#EA580C"
                              : mm().streak > 0
                                ? "#EA580C"
                                : powered()
                                  ? PALETTE.momentum
                                  : "#B98A63";
                          const coilColor = () => (mm().pulse || mm().streak > 0 ? "#F59E0B" : railColor());
                          const chevronState = (idx: number) => {
                            const p = mm().pulse;
                            if (p) {
                              // Sequential cascade: chevrons 0 → 1 → 2 flash crisply in travel order!
                              const peak = 0.18 + idx * 0.24;
                              const dist = Math.abs(p.t - peak);
                              const wave = clamp01(1 - dist / 0.24);
                              return {
                                color: wave > 0.35 ? "#F59E0B" : "#EA580C",
                                width: lerp(2.0, 3.2, wave),
                                opacity: lerp(0.58, 1, wave),
                              };
                            }
                            const hot = mm().streak > idx;
                            return {
                              color: hot ? "#EA580C" : powered() ? PALETTE.momentum : "#C29570",
                              width: hot ? 2.5 : 1.9,
                              opacity: hot ? 1 : powered() ? 0.88 : 0.58,
                            };
                          };
                          // Place crisp '+↗' corner crest in a guaranteed open corner (TL for straight; outer bend corner for 90° bend)
                          const crestPos = () => {
                            if (mm().straight) {
                              return { x: c().x - 31.5, y: c().y - 35.5 };
                            }
                            const dIn = DIR_DELTA[mm().inDir];
                            const dOut = DIR_DELTA[mm().outDir];
                            const ox = -(dIn.dx + dOut.dx);
                            const oy = -(dIn.dy + dOut.dy);
                            return {
                              x: c().x + ox * 31.5,
                              y: c().y + oy * 35.5,
                            };
                          };
                          return (
                            <g>
                              <Show
                                when={mm().straight}
                                fallback={(() => {
                                  const geom = () => buildMomentumElbowGeometry(c().x, c().y, mm().inDir, mm().outDir, 1);
                                  return (
                                    <g>
                                      {/* Precision curved fine-line copper induction rails flanking the standard ink track */}
                                      <path
                                        d={geom().outerRail}
                                        fill="none"
                                        stroke={railColor()}
                                        stroke-width={mm().pulse ? 2.1 : 1.65}
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                        opacity={powered() || mm().pulse ? 0.92 : 0.65}
                                      />
                                      <path
                                        d={geom().innerRail}
                                        fill="none"
                                        stroke={railColor()}
                                        stroke-width={mm().pulse ? 2.1 : 1.65}
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                        opacity={powered() || mm().pulse ? 0.92 : 0.65}
                                      />
                                      {/* Entry & exit precision copper coil ribs */}
                                      <g transform={`translate(${geom().inFin.x.toFixed(1)}, ${geom().inFin.y.toFixed(1)}) rotate(${geom().inFin.angle.toFixed(1)})`}>
                                        <line x1={0} y1={-19.5} x2={0} y2={-14.5} stroke={coilColor()} stroke-width={1.7} stroke-linecap="round" />
                                        <line x1={0} y1={14.5} x2={0} y2={19.5} stroke={coilColor()} stroke-width={1.7} stroke-linecap="round" />
                                      </g>
                                      <g transform={`translate(${geom().outFin.x.toFixed(1)}, ${geom().outFin.y.toFixed(1)}) rotate(${geom().outFin.angle.toFixed(1)})`}>
                                        <line x1={0} y1={-19.5} x2={0} y2={-14.5} stroke={coilColor()} stroke-width={1.7} stroke-linecap="round" />
                                        <line x1={0} y1={14.5} x2={0} y2={19.5} stroke={coilColor()} stroke-width={1.7} stroke-linecap="round" />
                                      </g>
                                      {/* 3 sleek paired copper accelerator chevrons flanking the curved ink track */}
                                      <For each={geom().chevrons} keyed={(ch) => ch.idx}>
                                        {(ch) => {
                                          const st = () => chevronState(ch().idx);
                                          return (
                                            <g transform={`translate(${ch().x.toFixed(1)}, ${ch().y.toFixed(1)}) rotate(${ch().angle.toFixed(1)})`}>
                                              <polyline
                                                points="-4.2,-12 3.4,-6.8"
                                                fill="none"
                                                stroke={st().color}
                                                stroke-width={st().width}
                                                stroke-linecap="round"
                                                opacity={st().opacity}
                                              />
                                              <polyline
                                                points="-4.2,12 3.4,6.8"
                                                fill="none"
                                                stroke={st().color}
                                                stroke-width={st().width}
                                                stroke-linecap="round"
                                                opacity={st().opacity}
                                              />
                                            </g>
                                          );
                                        }}
                                      </For>
                                    </g>
                                  );
                                })()}
                              >
                                <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${dirAngleDeg(mm().outDir)})`}>
                                  {/* Twin fine-line copper induction rails flanking the standard dark-ink track */}
                                  <line x1={-42} y1={-14} x2={42} y2={-14} stroke={railColor()} stroke-width={mm().pulse ? 2.1 : 1.65} stroke-linecap="round" opacity={powered() || mm().pulse ? 0.92 : 0.65} />
                                  <line x1={-42} y1={14} x2={42} y2={14} stroke={railColor()} stroke-width={mm().pulse ? 2.1 : 1.65} stroke-linecap="round" opacity={powered() || mm().pulse ? 0.92 : 0.65} />
                                  {/* Precision copper induction coil ribs along both sides */}
                                  <line x1={-32} y1={-19.5} x2={-32} y2={-14} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                  <line x1={-32} y1={14} x2={-32} y2={19.5} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                  <line x1={0} y1={-19.5} x2={0} y2={-14} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                  <line x1={0} y1={14} x2={0} y2={19.5} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                  <line x1={32} y1={-19.5} x2={32} y2={-14} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                  <line x1={32} y1={14} x2={32} y2={19.5} stroke={coilColor()} stroke-width={1.65} stroke-linecap="round" opacity={0.8} />
                                  {/* 3 sleek paired copper accelerator chevrons flanking the ink track (travel order!) */}
                                  <For each={MOMENTUM_CHEVRON_XS} keyed={false}>
                                    {(xPos, i) => {
                                      const st = () => chevronState(i);
                                      return (
                                        <g>
                                          <polyline
                                            points={`${xPos() - 4.4},-12 ${xPos() + 3.4},-6.8`}
                                            fill="none"
                                            stroke={st().color}
                                            stroke-width={st().width}
                                            stroke-linecap="round"
                                            opacity={st().opacity}
                                          />
                                          <polyline
                                            points={`${xPos() - 4.4},12 ${xPos() + 3.4},6.8`}
                                            fill="none"
                                            stroke={st().color}
                                            stroke-width={st().width}
                                            stroke-linecap="round"
                                            opacity={st().opacity}
                                          />
                                        </g>
                                      );
                                    }}
                                  </For>
                                </g>
                              </Show>

                              {/* Crisp copper '+↗' corner crest (always readable even beneath a resting orb!) */}
                              <rect
                                x={crestPos().x - 11.5}
                                y={crestPos().y - 7.5}
                                width={23}
                                height={15}
                                rx={3.5}
                                fill={mm().pulse ? "#EA580C" : PALETTE.momentum}
                              />
                              <text
                                x={crestPos().x}
                                y={crestPos().y + 0.4}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9.5"
                                font-weight={800}
                              >
                                +↗
                              </text>
                            </g>
                          );
                        }}
                      </Show>

                      {/* Skimmer: external brass peeler chisel & collar ON SIDE SPUR SHOULDER (+22..+38px, NEVER hidden under orb!) + open-corner '−1' badge */}
                      <Show when={skimmerMeta()}>
                        {(sm) => {
                          const dSkim = () => DIR_DELTA[sm().skimDir];
                          const dMain = () => DIR_DELTA[sm().mainDir];
                          const badgeX = () => c().x - dSkim().dx * 31.5 + dMain().dx * 31.5;
                          const badgeY = () => c().y - dSkim().dy * 31.5 + dMain().dy * 31.5;
                          const slicing = () => Boolean(sm().active);
                          const chiselSwing = () => (sm().active ? sm().active!.swing * 22 : 0);
                          return (
                            <g>
                              {/* External brass peeler collar & diverter chisel mounted cleanly on side spur shoulder (+22..+38px along skimDir!) */}
                              <g transform={`translate(${c().x.toFixed(1)}, ${c().y.toFixed(1)}) rotate(${dirAngleDeg(sm().skimDir)})`}>
                                {/* Machined brass spur sleeve collar */}
                                <rect
                                  x={23}
                                  y={-9}
                                  width={15}
                                  height={18}
                                  rx={3}
                                  fill={slicing() ? "#FEF3C7" : "#FBF1E0"}
                                  stroke={slicing() ? "#F59E0B" : PALETTE.skimmer}
                                  stroke-width={slicing() ? 2.2 : 1.7}
                                />
                                {/* Side-tap extraction chevron inside collar */}
                                <polyline
                                  points="28.5,-4.5 34,0 28.5,4.5"
                                  fill="none"
                                  stroke={slicing() ? "#D97706" : PALETTE.skimmer}
                                  stroke-width={2}
                                  stroke-linecap="round"
                                  stroke-linejoin="round"
                                />
                                {/* Angled brass peeler chisel jaws mounted on the shoulder (pivots cleanly on skim!) */}
                                <g transform={`translate(23, 0) rotate(${(-chiselSwing()).toFixed(1)})`}>
                                  <polygon
                                    points="-3,-13.5 5.5,-8.5 5.5,-4 -1.5,-7.5"
                                    fill={slicing() ? "#F59E0B" : PALETTE.skimmer}
                                    stroke={PALETTE.slab}
                                    stroke-width={0.9}
                                    stroke-linejoin="round"
                                  />
                                </g>
                                <g transform={`translate(23, 0) rotate(${chiselSwing().toFixed(1)})`}>
                                  <polygon
                                    points="-3,13.5 5.5,8.5 5.5,4 -1.5,7.5"
                                    fill={slicing() ? "#F59E0B" : PALETTE.skimmer}
                                    stroke={PALETTE.slab}
                                    stroke-width={0.9}
                                    stroke-linejoin="round"
                                  />
                                </g>
                                {/* Shoulder pivot rivets */}
                                <circle cx={25.5} cy={-6.5} r={1.6} fill={PALETTE.slab} stroke={PALETTE.skimmer} stroke-width={1} />
                                <circle cx={25.5} cy={6.5} r={1.6} fill={PALETTE.slab} stroke={PALETTE.skimmer} stroke-width={1} />
                              </g>
                              {/* Crisp '−1' brass corner badge in open corner opposite skimDir (always legible even under orb!) */}
                              <rect
                                x={badgeX() - 11.5}
                                y={badgeY() - 7.5}
                                width={23}
                                height={15}
                                rx={3.5}
                                fill={slicing() ? "#D97706" : PALETTE.skimmer}
                              />
                              <text
                                x={badgeX()}
                                y={badgeY() + 0.4}
                                text-anchor="middle"
                                dominant-baseline="central"
                                fill={PALETTE.slab}
                                font-family="var(--font-mono)"
                                font-size="9.5"
                                font-weight={800}
                              >
                                {`−${sm().amount}`}
                              </text>
                            </g>
                          );
                        }}
                      </Show>

                      {/* ONE quiet directional tick on UNPOWERED conduits/crossovers so disconnected pipes still read clearly */}
                      <Show when={allowUnpoweredTick()}>
                        <For each={tracks().outputChevrons} keyed={(ch) => ch.dir}>
                          {(ch) => (
                            <Show when={!isSegPowered(ch().lane)}>
                              <polygon
                                points="-2.8,-3.8 3.8,0 -2.8,3.8"
                                fill={PALETTE.ink2}
                                stroke={PALETTE.slab}
                                stroke-width={1}
                                stroke-linejoin="round"
                                opacity={0.62}
                                transform={`translate(${ch().x.toFixed(1)}, ${ch().y.toFixed(1)}) rotate(${ch().angle})`}
                              />
                            </Show>
                          )}
                        </For>
                      </Show>
                    </g>
                  );
                }}
              </For>

              {/* Intra-piece joined seams for multi-tile shift-animated modules (e.g. 2-tile Boost Cannon) */}
              <Show when={shiftExtras() && shiftExtras()!.intraSeams.length > 0}>
                <g pointer-events="none">
                  <For each={shiftExtras()!.intraSeams} keyed={(s) => s.key}>
                    {(seam) => (
                      <g>
                        <line
                          x1={seam().x1}
                          y1={seam().y1}
                          x2={seam().x2}
                          y2={seam().y2}
                          stroke={seam().powered ? PALETTE.ink : PALETTE.ink3}
                          stroke-width={seam().powered ? 6.5 : 5}
                          stroke-linecap="butt"
                          opacity={seam().powered ? 1 : 0.48}
                        />
                        <Show when={seam().flowActive}>
                          <line
                            x1={seam().x1}
                            y1={seam().y1}
                            x2={seam().x2}
                            y2={seam().y2}
                            class="pcb-track-flow"
                          />
                        </Show>
                      </g>
                    )}
                  </For>
                </g>
              </Show>

              {/* Resonator copper inductive coils bridging both wings across internal gutters into central orb bay */}
              <Show when={resonatorCoils().length > 0}>
                <g pointer-events="none">
                  <For each={resonatorCoils()} keyed={(coil) => coil.key}>
                    {(coil) => {
                      const wireCol = () => (coil().flashing ? "#F59E0B" : coil().energized ? PALETTE.momentum : PALETTE.resonator);
                      const coilFill = () => (coil().flashing ? "#FEF3C7" : "#FAF0E2");
                      return (
                        <g transform={`translate(${coil().fromX.toFixed(1)}, ${coil().fromY.toFixed(1)}) rotate(${coil().angleDeg.toFixed(1)})`}>
                          {/* Inductive pickup yoke flanking wing conduit track */}
                          <rect
                            x={-13}
                            y={-21}
                            width={26}
                            height={42}
                            rx={6}
                            fill={coilFill()}
                            fill-opacity={coil().flashing ? 0.92 : 0.72}
                            stroke={wireCol()}
                            stroke-width={coil().flashing ? 2.6 : 1.8}
                          />
                          {/* Twin parallel copper bus bars spanning across internal gutter right into central bay */}
                          <line x1={13} y1={-9} x2={coil().dist - CHAMBER_R - 1} y2={-9} stroke={wireCol()} stroke-width={coil().flashing ? 4.4 : 3.2} stroke-linecap="round" />
                          <line x1={13} y1={9} x2={coil().dist - CHAMBER_R - 1} y2={9} stroke={wireCol()} stroke-width={coil().flashing ? 4.4 : 3.2} stroke-linecap="round" />
                          {/* Copper inductive coil windings over the gutter bridge */}
                          <line x1={coil().dist * 0.44} y1={-14} x2={coil().dist * 0.44} y2={14} stroke={coil().flashing ? "#FDE68A" : PALETTE.momentum} stroke-width={coil().flashing ? 3.2 : 2.4} stroke-linecap="round" />
                          <line x1={coil().dist * 0.5} y1={-15} x2={coil().dist * 0.5} y2={15} stroke={wireCol()} stroke-width={coil().flashing ? 3.2 : 2.4} stroke-linecap="round" />
                          <line x1={coil().dist * 0.56} y1={-14} x2={coil().dist * 0.56} y2={14} stroke={coil().flashing ? "#FDE68A" : PALETTE.momentum} stroke-width={coil().flashing ? 3.2 : 2.4} stroke-linecap="round" />
                        </g>
                      );
                    }}
                  </For>
                </g>
              </Show>

              {/* Bolted-down corner hardware for locked player pieces (4 machined dark-steel hex anchors) */}
              <Show when={lockedBolts().length > 0}>
                <g pointer-events="none">
                  <For each={lockedBolts()} keyed={(b) => b.key}>
                    {(bolt) => (
                      <g transform={`translate(${bolt().x.toFixed(1)}, ${bolt().y.toFixed(1)})`}>
                        <circle cx={0} cy={0} r={3.25} fill="rgba(29, 28, 26, 0.1)" />
                        <polygon
                          points="0,-2.6 2.25,-1.3 2.25,1.3 0,2.6 -2.25,1.3 -2.25,-1.3"
                          fill="#3B4047"
                          stroke={PALETTE.ink}
                          stroke-width={0.6}
                          stroke-linejoin="round"
                        />
                        <circle cx={-0.65} cy={-0.65} r={0.8} fill="#D4DAE2" opacity={0.85} />
                      </g>
                    )}
                  </For>
                </g>
              </Show>


              {/* =============================================================
                  FULL-BLEED MACHINE ORB BAYS (Single r=24 Bay, ZERO Nested Boxes/Circles!)
                  & Full-Bleed Corner Badges / Status / Echo / Forecast Chips
                 ============================================================= */}
              <PcbMachineBays
                side={props.side}
                isForecastScrub={props.isForecastScrub}
                idPrefix={props.idPrefix}
                animNow={animNow()}
                grp={grp()}
                isShiftAnimated={isShiftAnimated()}
                isHovered={isHovered()}
                isCellVisiblyFrozen={isCellVisiblyFrozen}
                orbOccupiedCells={orbOccupiedCells()}
                transformingCellKeys={transformingCellKeys()}
                combiningCellKeys={combiningCellKeys()}
                resonatorFlashKeys={resonatorFlashKeys()}
                retaliationChargeState={retaliationChargeState()}
                activeAltFlipMap={props.activeAltFlipMap}
                componentActionAnim={componentActionAnim()}
                cellEchoes={props.cellEchoes}
                cellForecasts={props.cellForecasts}
                allowRotateBadge={props.allowRotateBadge}
                sinkFacingAngle={props.sinkFacingAngle}
                counterRotTransform={counterRotTransform}
              />


              <PcbPieceBridges
                grp={grp()}
                animNow={animNow()}
                cellMap={cellMap()}
                componentActionAnim={componentActionAnim()}
                wrapperEchoPairs={wrapperEchoPairs()}
                harmonicResonatingIds={harmonicResonatingIds()}
                shuttleSlideByPiece={shuttleSlideByPiece()}
              />

              {/* Piece-owned external output nozzles & input sockets during `shift` (rotate / lift / seat WITH tile!) */}
              <Show when={shiftExtras() && shiftExtras()!.ports.length > 0}>
                <g pointer-events="none">
                  <For each={shiftExtras()!.ports} keyed={(sp) => sp.key}>
                    {(sp) => {
                      const angle = () => dirAngleDeg(sp().dir);
                      return (
                        <g
                          transform={`translate(${sp().cx.toFixed(1)}, ${sp().cy.toFixed(1)}) rotate(${angle()})`}
                          opacity={sp().opacity}
                        >
                          <Show
                            when={sp().kind === "open_out"}
                            fallback={
                              <>
                                <path
                                  d="M 51.2,-8.5 L 49.6,-8.5 A 8.5,8.5 0 0,0 49.6,8.5 L 51.2,8.5 Z"
                                  fill={matFill()}
                                />
                                <path
                                  d="M 49.2,-6.2 A 6.2,6.2 0 0,0 49.2,6.2"
                                  fill="none"
                                  stroke={PALETTE.slabEdge}
                                  stroke-width={1.2}
                                  opacity={0.75}
                                />
                                <path
                                  d="M 50,-8.5 A 8.5,8.5 0 0,0 50,8.5"
                                  fill="none"
                                  stroke={PALETTE.ink2}
                                  stroke-width={2.2}
                                  stroke-linecap="round"
                                />
                              </>
                            }
                          >
                            <polygon
                              points="43,-6.2 50,-5.3 54.4,-3.1 54.4,3.1 50,5.3 43,6.2"
                              fill={sp().powered ? PALETTE.dmg : PALETTE.ink}
                              stroke={PALETTE.slab}
                              stroke-width={1.1}
                              stroke-linejoin="round"
                            />
                            <line
                              x1={46}
                              y1={0}
                              x2={52.2}
                              y2={0}
                              stroke={PALETTE.slab}
                              stroke-width={1.5}
                              stroke-linecap="round"
                            />
                          </Show>
                        </g>
                      );
                    }}
                  </For>
                </g>
              </Show>

              {/* Resting orbs riding INSIDE unified shift-animated piece (rotate / lift / seat seamlessly!) */}
              <Show when={shiftExtras() && shiftExtras()!.orbs.length > 0}>
                <g pointer-events="none">
                  <For each={shiftExtras()!.orbs} keyed={(orb) => orb.key}>
                    {(orb) => (
                      <OrbNode
                        x={orb().x}
                        y={orb().y}
                        value={orb().value}
                        radius={orb().radius}
                        scale={orb().scale}
                        opacity={orb().opacity}
                        counterRotateDeg={counterRotDeg()}
                        layer={orb().layer}
                        momentumStreak={orb().momentumStreak}
                      />
                    )}
                  </For>
                </g>
              </Show>
            </g>
            </Show>
          );
        }}
      </For>
    </g>

  );
}
