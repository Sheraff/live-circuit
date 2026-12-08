import {
  cellKey,
  DIRECTIONS,
  DIR_DELTA,
  flipPose,
  getFootprint,
  getPieceCells,
  inBounds,
  isPoseEquivalent,
  opposite,
} from "../../engine/geometry";
import { getBoardCellMap } from "../../engine/simulation";
import type { BoardCellRef } from "../../engine/simulation";
import type { BoardState, CellRuntimeState, Direction, Orb, PieceDefs, PlacedPiece, ScriptedChange, TickEvent } from "../../engine/types";
import {
  buildPolyominoSlabPath,
  CELL_SIZE,
  cellBorderPoint,
  cellCenter,
  cellOrigin,
  clamp01,
  crossoverDualOrbSeat,
  dirAngleDeg,
  easeInOutQuad,
  easeOutBack,
  easeOutCubic,
  GUTTER,
  isCellOutputPowered,
  isMachineTile,
  lerp,
} from "../svgHelpers";
import type { BoardSeamAnalysis, JoinedSeam, MismatchSeam } from "../svgHelpers";
import {
  isOffensePhaseFor,
  offensePhasePassed,
  offensePhaseProgress,
  phasePassed,
  phaseReached,
} from "../uiTypes";
import type { OrbBreadcrumbTrail, PcbBoardProps, TickAnimationState } from "../uiTypes";
import {
  BEAM_TIMING,
  cellsBoundingBox,
  MACHINE_ORB_R,
  manaGainPhase,
  ORB_R,
  shiftRotationEase,
  shortestRotationDeltaDeg,
} from "./pcbTypes";
import type {
  ComponentActionAnim,
  GhostFootprintData,
  IntroElbowCue,
  LiveShieldPhaseInfo,
  MomentumDecayInfo,
  MomentumTickMeta,
  RemovedShiftPiece,
  RenderedPieceEntry,
  RenderOrb,
  RenderPieceGroup,
  ShiftFxItem,
  ShiftPortVisual,
  SnapBridge,
} from "./pcbTypes";

export interface AccumulatorLedState {
  /** Whether the TR fuse LED bar and countdown/OUT label should be shown. */
  visible: boolean;
  /** Whether the capacitor chamber and container should stay visually lit/warm. */
  lit: boolean;
  /** Whether a released orb is sitting on the tile ready to exit next tick (full bright LEDs). */
  ready: boolean;
  /** Total LED segments (matches `releaseEvery`, at least 1). */
  total: number;
  /** Number of lit LED segments: `0` when idle, `1..total-1` while charging, `total` when released orb sits on tile. */
  filled: number;
  /** Compact TR corner label: `"2t"` / `"1t"` while charging, `"OUT"` while released orb sits on tile, or `null` when idle. */
  remainingLabel: string | null;
}

/**
 * Pure display projection for a Capacitor's LED bar and warm chamber state.
 *
 * Maps the real simulation lifecycle onto N-1 elapsed fuse LEDs plus a full
 * `total/total` ("OUT") beat while the released orb sits on the tile before exiting:
 *   - Idle (`storedValue === 0, orb === null`) -> `0/3`, hidden
 *   - Tick 1 (`storedValue > 0, countdown = 2`) -> `1/3`, `"2t"`
 *   - Tick 2 (`storedValue > 0, countdown = 1`) -> `2/3`, `"1t"`
 *   - Tick 3 (`storedValue === 0, orb !== null`) -> `3/3`, `"OUT"`, `ready = true`
 *   - Tick 4 (`storedValue === 0, orb === null`) -> `0/3`, hidden
 */
export function computeAccumulatorLedState(
  cellState: Pick<CellRuntimeState, "storedValue" | "countdown" | "orb">,
  releaseEvery: number,
  frozen = false,
): AccumulatorLedState {
  const total = Math.max(1, Math.floor(releaseEvery));
  const hasOrb = cellState.orb !== null;
  const hasCharge = cellState.storedValue > 0;
  const lit = hasCharge || hasOrb;
  const visible = lit && !frozen;
  const ready = hasOrb && !frozen;

  if (hasOrb) {
    return {
      visible,
      lit,
      ready,
      total,
      filled: total,
      remainingLabel: "OUT",
    };
  }

  if (hasCharge) {
    const cd = Math.max(1, Math.min(total, cellState.countdown || total));
    const filled = Math.max(1, Math.min(total - 1, total - cd));
    return {
      visible,
      lit,
      ready: false,
      total,
      filled,
      remainingLabel: `${cd}t`,
    };
  }

  return {
    visible: false,
    lit: false,
    ready: false,
    total,
    filled: 0,
    remainingLabel: null,
  };
}

export function computeNewlyFrozenHitTime(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
  vbHeight: number,
): Map<string, { phaseSide: "player" | "enemy"; hitAt: number }> {
  const map = new Map<string, { phaseSide: "player" | "enemy"; hitAt: number }>();
  if (!anim) return map;
  const entryY = side === "player" ? 0 : vbHeight;
  const dirSign = side === "player" ? 1 : -1;
  const cryoReflectByCol = new Map<number, Extract<TickEvent, { type: "beam_reflect" }>>();
  // Group per piercing shot so each tile's hatched ice rim locks on right as the sweeping beam reaches it
  const shots = new Map<string, Array<Extract<TickEvent, { type: "slow_hit" }>>>();
  for (const ev of anim.events) {
    if (ev.type === "beam_reflect" && ev.beamKind === "cryo" && ev.reflectorSide === side) {
      cryoReflectByCol.set(ev.column, ev);
    } else if (ev.type === "slow_hit" && ev.targetSide === side) {
      const shotKey = `${ev.sourceSide}:${ev.fromX}:${ev.fromY}:${ev.targetX}:${ev.reflected ? "r" : "d"}`;
      const list = shots.get(shotKey);
      if (list) list.push(ev);
      else shots.set(shotKey, [ev]);
    }
  }
  for (const list of shots.values()) {
    const sorted = [...list].sort((a, b) => (side === "player" ? a.targetY - b.targetY : b.targetY - a.targetY));
    const last = sorted[sorted.length - 1];
    const isReflected = Boolean(last.reflected);
    const refl = !isReflected ? cryoReflectByCol.get(last.targetX) : undefined;
    const phaseSide: "player" | "enemy" = isReflected ? last.targetSide : last.sourceSide;
    const sweepStart = isReflected
      ? BEAM_TIMING.reflectedCryo.bounceInStart
      : refl
        ? BEAM_TIMING.reflectedCryo.inSweepStart
        : BEAM_TIMING.normalCryo.inSweepStart;
    const sweepDur = isReflected
      ? BEAM_TIMING.reflectedCryo.bounceInSweepDur
      : refl
        ? BEAM_TIMING.reflectedCryo.inSweepDur
        : BEAM_TIMING.normalCryo.inSweepDur;
    const stoppedByArmor = Boolean(last.stoppedByArmor);
    const piercedThrough = Boolean(last.piercedThrough);
    const lastCenterY = cellCenter(last.targetX, last.targetY).y;
    const endY = refl
      ? cellCenter(refl.reflectorX, refl.reflectorY).y - dirSign * (CELL_SIZE / 2 - 8)
      : stoppedByArmor
        ? lastCenterY - dirSign * (CELL_SIZE / 2 - 6)
        : isReflected && !piercedThrough
          ? lastCenterY
          : side === "player"
            ? vbHeight + 18
            : -18;
    const span = Math.max(1, Math.abs(endY - entryY));
    for (const hit of sorted) {
      const cy = cellCenter(hit.targetX, hit.targetY).y;
      const reachFrac = hit.stoppedByArmor ? 0.92 : clamp01(Math.abs(cy - entryY) / span);
      const uReach = 1 - Math.cbrt(Math.max(0, 1 - reachFrac));
      const hitAt = sweepStart + sweepDur * uReach;
      const k = cellKey(hit.targetX, hit.targetY);
      const prev = map.get(k);
      if (prev === undefined || hitAt < prev.hitAt) map.set(k, { phaseSide, hitAt });
    }
  }
  return map;
}

export function computeForecastActiveCells(
  spotlightForecast: boolean | undefined,
  anim: TickAnimationState | null,
  side: "player" | "enemy",
  preview: PcbBoardProps["nextTickPreview"],
  scrubTrails: readonly OrbBreadcrumbTrail[] | null | undefined,
): Set<string> {
  const set = new Set<string>();
  if (!spotlightForecast || anim) return set;
  if (preview) {
    for (const ev of preview.events) {
      switch (ev.type) {
        case "orb_move":
        case "orb_blocked":
          if (ev.side === side) {
            set.add(cellKey(ev.fromX, ev.fromY));
            set.add(cellKey(ev.toX, ev.toY));
          }
          break;
        case "orb_spill":
          if (ev.side === side) set.add(cellKey(ev.fromX, ev.fromY));
          break;
        case "orb_clash":
        case "shield":
        case "transform":
        case "accumulate_charge":
        case "accumulate_release":
        case "produce":
        case "alt_flip":
        case "split":
        case "mana_gain":
        case "skim":
        case "combine":
          if (ev.side === side) set.add(cellKey(ev.x, ev.y));
          break;
        case "sync_release":
          if (ev.side === side) {
            for (const cell of ev.cells) set.add(cellKey(cell.x, cell.y));
          }
          break;
        case "portal_warp":
        case "wrapper_echo":
          if (ev.side === side) {
            set.add(cellKey(ev.fromX, ev.fromY));
            set.add(cellKey(ev.toX, ev.toY));
          }
          break;
        case "harmonic_resonate":
          if (ev.side === side) {
            for (const cell of ev.cells) set.add(cellKey(cell.x, cell.y));
          }
          break;
        case "shuttle_slide":
          if (ev.side === side) {
            set.add(cellKey(ev.fromX, ev.fromY));
            set.add(cellKey(ev.toX, ev.toY));
          }
          break;
        case "damage":
          if (ev.sourceSide === side) set.add(cellKey(ev.x, ev.y));
          break;
        case "slow_hit":
          if (ev.sourceSide === side) set.add(cellKey(ev.fromX, ev.fromY));
          if (ev.targetSide === side) set.add(cellKey(ev.targetX, ev.targetY));
          break;
        case "slow_miss":
          if (ev.sourceSide === side && !ev.reflected) set.add(cellKey(ev.fromX, ev.fromY));
          break;
        case "beam_reflect":
          if (ev.sourceSide === side) set.add(cellKey(ev.fromX, ev.fromY));
          if (ev.reflectorSide === side) set.add(cellKey(ev.reflectorX, ev.reflectorY));
          break;
        case "siphon_tap":
          if (ev.sourceSide === side) set.add(cellKey(ev.fromX, ev.fromY));
          if (ev.targetSide === side) set.add(cellKey(ev.targetX, ev.targetY));
          if (ev.receiverSide === side) set.add(cellKey(ev.receiverX, ev.receiverY));
          break;
        case "siphon_miss":
          if (ev.sourceSide === side) set.add(cellKey(ev.fromX, ev.fromY));
          if (ev.targetSide === side && ev.stopX !== undefined && ev.stopY !== undefined) {
            set.add(cellKey(ev.stopX, ev.stopY));
          }
          break;
        case "script_event":
          if (side === "enemy" && ev.actions) {
            for (const act of ev.actions) set.add(cellKey(act.x, act.y));
          }
          break;
        default:
          break;
      }
    }
  }
  if (scrubTrails) {
    for (const tr of scrubTrails) {
      for (const pt of tr.points) set.add(cellKey(pt.x, pt.y));
    }
  }
  return set;
}

export function computeOrbOccupiedCells(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
  activeMap: ReadonlyMap<string, BoardCellRef>,
  hiddenInstanceId: string | null | undefined,
): Set<string> {
  const set = new Set<string>();
  if (anim) {
    if (anim.phase === "flow") return set;
    const producedIds = new Set<number>();
    const accumRelIds = new Set<number>();
    const portalWarpIds = new Set<number>();
    const pendingSiphonReceivers = new Set<string>();
    for (const ev of anim.events) {
      if (ev.type === "produce" && ev.side === side) producedIds.add(ev.orbId);
      else if (ev.type === "accumulate_release" && ev.side === side) accumRelIds.add(ev.orbId);
      else if ((ev.type === "portal_warp" || ev.type === "wrapper_echo") && ev.side === side) portalWarpIds.add(ev.orbId);
      else if (ev.type === "siphon_tap" && ev.receiverSide === side) {
        const arriveAt = ev.reflected
          ? BEAM_TIMING.reflectedSiphonTap.orbArriveEnd
          : BEAM_TIMING.normalSiphon.orbArriveEnd;
        const passed = offensePhasePassed(anim, ev.sourceSide);
        const curT = offensePhaseProgress(anim, ev.sourceSide);
        if (!passed && (curT < 0 || curT < arriveAt)) {
          pendingSiphonReceivers.add(cellKey(ev.receiverX, ev.receiverY));
        }
      }
    }
    const machineStarted = phaseReached(anim, "machine");
    const machineFinished = phasePassed(anim, "machine");
    for (const ref of activeMap.values()) {
      const k = cellKey(ref.x, ref.y);
      const hasA =
        ref.state.orb &&
        !pendingSiphonReceivers.has(k) &&
        (machineStarted || (!producedIds.has(ref.state.orb.id) && !accumRelIds.has(ref.state.orb.id))) &&
        (machineFinished || !portalWarpIds.has(ref.state.orb.id) || (anim.phase === "machine" && anim.phaseProgress >= 0.52));
      const hasB = Boolean(ref.state.secondaryOrb);
      if (hasA || hasB) set.add(k);
    }
    const mgPhase = manaGainPhase(anim);
    // Also mark cells holding orbs chambered in sinks/accumulators/portals before their beat
    for (const ev of anim.events) {
      if (ev.type === "damage" && ev.sourceSide === side && !offensePhasePassed(anim, side)) {
        set.add(cellKey(ev.x, ev.y));
      } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && !ev.reflected && ev.sourceSide === side && !offensePhasePassed(anim, side)) {
        set.add(cellKey(ev.fromX, ev.fromY));
      } else if (ev.type === "beam_reflect" && ev.sourceSide === side && !offensePhasePassed(anim, side)) {
        set.add(cellKey(ev.fromX, ev.fromY));
      } else if ((ev.type === "siphon_tap" || ev.type === "siphon_miss") && ev.sourceSide === side && !offensePhasePassed(anim, side)) {
        set.add(cellKey(ev.fromX, ev.fromY));
      }
      // Separate `if` (not `else if`): on reflected Siphon, `sourceSide === targetSide === side`!
      if (ev.type === "siphon_tap" && ev.targetSide === side) {
        const pullStart = ev.reflected
          ? BEAM_TIMING.reflectedSiphonTap.orbPullStart
          : BEAM_TIMING.normalSiphon.orbPullStart;
        const curT = offensePhaseProgress(anim, ev.sourceSide);
        if (!offensePhasePassed(anim, ev.sourceSide) && (curT < 0 || curT < pullStart)) {
          set.add(cellKey(ev.targetX, ev.targetY));
        }
      } else if (ev.type === "shield" && ev.side === side && anim.phase === "shields") {
        set.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "mana_gain" && ev.side === side && !phasePassed(anim, mgPhase)) {
        set.add(cellKey(ev.x, ev.y));
      } else if ((ev.type === "portal_warp" || ev.type === "wrapper_echo") && ev.side === side && (!machineStarted || (anim.phase === "machine" && anim.phaseProgress < 0.44))) {
        set.add(cellKey(ev.fromX, ev.fromY));
      } else if (ev.type === "wrapper_echo" && ev.side === side) {
        // Keep +IN marked occupied whenever a fresh orb is waiting there to merge with the incoming hop!
        const toKey = cellKey(ev.toX, ev.toY);
        const hasFreshMove = anim.events.some(
          (m) => m.type === "orb_move" && m.side === side && m.toX === ev.toX && m.toY === ev.toY,
        );
        if (hasFreshMove) set.add(toKey);
      } else if (ev.type === "accumulate_charge" && ev.side === side && !phasePassed(anim, "machine")) {
        set.add(cellKey(ev.x, ev.y));
      }
    }
    return set;
  }
  for (const ref of activeMap.values()) {
    if (ref.piece.instanceId === hiddenInstanceId) continue;
    if (ref.state.orb || ref.state.secondaryOrb) set.add(cellKey(ref.x, ref.y));
  }
  return set;
}

export function computeMomentumTickMeta(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
  pieceDefs: PieceDefs,
): MomentumTickMeta {
  const prevStreakByOrbId = new Map<number, number>();
  const nextStreakByOrbId = new Map<number, number>();
  const coastingOrbIds = new Set<number>();
  const decayEvents: MomentumDecayInfo[] = [];

  if (!anim) {
    return { prevStreakByOrbId, nextStreakByOrbId, coastingOrbIds, decayEvents };
  }

  const prevBoard = anim.prevState[side].board;
  const nextBoard = anim.nextState[side].board;
  const events = anim.events;
  const prevMap = getBoardCellMap(prevBoard, pieceDefs);
  const nextMap = getBoardCellMap(nextBoard, pieceDefs);

  for (const ref of prevMap.values()) {
    if (ref.state.orb?.momentumStreak) prevStreakByOrbId.set(ref.state.orb.id, ref.state.orb.momentumStreak);
    if (ref.state.secondaryOrb?.momentumStreak) {
      prevStreakByOrbId.set(ref.state.secondaryOrb.id, ref.state.secondaryOrb.momentumStreak);
    }
  }

  const portalWarpIds = new Set<number>();
  const wrapperEchoIds = new Set<number>();
  const wrapperEchoDestCells = new Set<string>();
  const combineCells = new Map<string, number>();

  for (const ev of events) {
    if (ev.type === "split" && ev.side === side) {
      const parentStreak = prevStreakByOrbId.get(ev.orbId);
      if (parentStreak) prevStreakByOrbId.set(ev.secondaryOrbId, parentStreak);
    } else if (ev.type === "portal_warp" && ev.side === side) {
      portalWarpIds.add(ev.orbId);
    } else if (ev.type === "wrapper_echo" && ev.side === side) {
      wrapperEchoIds.add(ev.orbId);
      wrapperEchoDestCells.add(cellKey(ev.toX, ev.toY));
    } else if (ev.type === "combine" && ev.side === side) {
      combineCells.set(cellKey(ev.x, ev.y), ev.orbId);
    }
  }

  const wrapperEchoMergeCells = new Set<string>();
  for (const k of combineCells.keys()) {
    if (wrapperEchoDestCells.has(k)) wrapperEchoMergeCells.add(k);
  }

  const recordedCombineCells = new Set<string>();
  const recordSurvivingOrb = (ref: BoardCellRef, orb: Orb, posX: number, posY: number, slotTag: string) => {
    const k = cellKey(ref.x, ref.y);
    const nextStreak = orb.momentumStreak ?? 0;
    if (nextStreak > 0) nextStreakByOrbId.set(orb.id, nextStreak);
    const prevStreak = prevStreakByOrbId.get(orb.id) ?? 0;
    if (prevStreak > nextStreak) {
      if (nextStreak > 0) coastingOrbIds.add(orb.id);
      const source: MomentumDecayInfo["source"] = portalWarpIds.has(orb.id)
        ? "portal"
        : wrapperEchoIds.has(orb.id)
          ? wrapperEchoMergeCells.has(k)
            ? "echo_merge"
            : "echo"
          : "machine";
      decayEvents.push({
        id: `md-${orb.id}-${k}-${slotTag}`,
        orbId: orb.id,
        x: posX,
        y: posY,
        prevStreak,
        nextStreak,
        source,
      });
      if (combineCells.has(k)) recordedCombineCells.add(k);
    }
  };

  for (const ref of nextMap.values()) {
    const orbA = ref.state.orb;
    const orbB = ref.cellDef.kind === "crossover" ? ref.state.secondaryOrb : null;
    const c = cellCenter(ref.x, ref.y);
    if (orbA && orbB) {
      const seatA = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "A", Boolean(ref.piece.flipped));
      const seatB = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "B", Boolean(ref.piece.flipped));
      recordSurvivingOrb(ref, orbA, seatA.x, seatA.y, "A");
      recordSurvivingOrb(ref, orbB, seatB.x, seatB.y, "B");
    } else {
      const single = orbA ?? orbB;
      if (single) recordSurvivingOrb(ref, single, c.x, c.y, "S");
    }
  }

  // Also catch merges where an absorbed orb carried Momentum and expired on combine
  for (const ev of events) {
    if (ev.type !== "combine" || ev.side !== side) continue;
    const k = cellKey(ev.x, ev.y);
    if (recordedCombineCells.has(k)) continue;
    let maxPrev = 0;
    for (const mv of events) {
      if (mv.type === "orb_move" && mv.side === side && mv.toX === ev.x && mv.toY === ev.y) {
        maxPrev = Math.max(maxPrev, prevStreakByOrbId.get(mv.orbId) ?? 0);
      } else if (mv.type === "wrapper_echo" && mv.side === side && mv.toX === ev.x && mv.toY === ev.y) {
        maxPrev = Math.max(maxPrev, prevStreakByOrbId.get(mv.orbId) ?? 0);
      }
    }
    if (maxPrev > 0) {
      const c = cellCenter(ev.x, ev.y);
      decayEvents.push({
        id: `md-cmb-${ev.orbId}-${k}`,
        orbId: ev.orbId,
        x: c.x,
        y: c.y,
        prevStreak: maxPrev,
        nextStreak: 0,
        source: wrapperEchoMergeCells.has(k) ? "echo_merge" : "machine",
      });
      recordedCombineCells.add(k);
    }
  }

  return { prevStreakByOrbId, nextStreakByOrbId, coastingOrbIds, decayEvents };
}

export function computeComponentActionAnim(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
): ComponentActionAnim {
  const producerStampKeys = new Set<string>();
  const accumChargeKeys = new Set<string>();
  const firingSinkKeys = new Set<string>();
  const splitterSqueezeKeys = new Set<string>();
  const syncReleaseIds = new Set<string>();
  const syncReleaseCellKeys = new Set<string>();

  if (!anim) {
    return {
      producerStampScale: 1,
      accumPulse: 0,
      sinkRecoilOffset: 0,
      splitterScale: 1,
      splitterFlash: 0,
      syncSnapT: 0,
      producerStampKeys,
      accumChargeKeys,
      firingSinkKeys,
      splitterSqueezeKeys,
      syncReleaseIds,
      syncReleaseCellKeys,
    };
  }

  // 1. Splitter Squeeze & Sync Gate Full-Flow Hydraulic Latch Release during `flow` [0.0..1.0]
  let splitterScale = 1;
  let splitterFlash = 0;
  let syncSnapT = 0;
  if (anim.phase === "flow") {
    const t = clamp01(anim.phaseProgress);
    syncSnapT = t;
    if (t < 0.3) {
      const u = easeInOutQuad(t / 0.3);
      splitterScale = lerp(1.0, 0.9, u);
      splitterFlash = u;
    } else if (t < 0.62) {
      const u = easeOutCubic((t - 0.3) / 0.32);
      splitterScale = lerp(0.9, 1.07, u);
      splitterFlash = 1 - u * 0.45;
    } else {
      const u = easeOutCubic((t - 0.62) / 0.38);
      splitterScale = lerp(1.07, 1.0, u);
      splitterFlash = (1 - u) * 0.55;
    }
    for (const ev of anim.events) {
      if (ev.type === "split" && ev.side === side) {
        splitterSqueezeKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "sync_release" && ev.side === side) {
        syncReleaseIds.add(ev.instanceId);
        for (const cell of ev.cells) syncReleaseCellKeys.add(cellKey(cell.x, cell.y));
      }
    }
  }

  // 2. Sink Recoil: Shield Sinks during `shields`; Damage & Cryo Sinks during `offense_*`; Dynamo during manaGainPhase
  let sinkRecoilMag = 0;
  const recoilCurve = (t: number) => {
    if (t <= 0 || t >= 0.82) return 0;
    if (t < 0.28) return easeOutCubic(t / 0.28);
    return 1 - easeOutCubic((t - 0.28) / 0.54);
  };

  if (anim.phase === "shields") {
    sinkRecoilMag = recoilCurve(anim.phaseProgress);
    if (sinkRecoilMag > 0.01) {
      for (const ev of anim.events) {
        if (ev.type === "shield" && ev.side === side) {
          firingSinkKeys.add(cellKey(ev.x, ev.y));
        }
      }
    }
  } else if (isOffensePhaseFor(anim, side)) {
    sinkRecoilMag = recoilCurve(anim.phaseProgress);
    if (sinkRecoilMag > 0.01) {
      for (const ev of anim.events) {
        if (ev.type === "damage" && ev.sourceSide === side) {
          firingSinkKeys.add(cellKey(ev.x, ev.y));
        } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && !ev.reflected && ev.sourceSide === side) {
          firingSinkKeys.add(cellKey(ev.fromX, ev.fromY));
        } else if (
          (ev.type === "beam_reflect" || ev.type === "siphon_tap" || ev.type === "siphon_miss") &&
          ev.sourceSide === side
        ) {
          firingSinkKeys.add(cellKey(ev.fromX, ev.fromY));
        }
      }
    }
  }

  if (anim.phase === manaGainPhase(anim)) {
    const mRecoil = recoilCurve(anim.phaseProgress);
    if (mRecoil > 0.01) {
      sinkRecoilMag = Math.max(sinkRecoilMag, mRecoil);
      for (const ev of anim.events) {
        if (ev.type === "mana_gain" && ev.side === side) {
          firingSinkKeys.add(cellKey(ev.x, ev.y));
        }
      }
    }
  }

  const recoilSign = side === "player" ? 1 : -1;
  const sinkRecoilOffset = recoilSign * 4 * sinkRecoilMag;

  // 3. Producer mould-stamp recoil & Capacitor fill-bar surge during `machine`
  let producerStampScale = 1;
  let accumPulse = 0;
  if (anim.phase === "machine") {
    const mt = clamp01(anim.phaseProgress);
    if (mt < 0.24) {
      producerStampScale = lerp(1.0, 0.88, easeOutCubic(mt / 0.24));
    } else if (mt < 0.62) {
      producerStampScale = lerp(0.88, 1.05, easeOutCubic((mt - 0.24) / 0.38));
    } else {
      producerStampScale = lerp(1.05, 1.0, easeOutCubic((mt - 0.62) / 0.38));
    }
    accumPulse = Math.sin(clamp01(mt / 0.85) * Math.PI);

    for (const ev of anim.events) {
      if (ev.type === "produce" && ev.side === side) {
        producerStampKeys.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "accumulate_charge" && ev.side === side) {
        accumChargeKeys.add(cellKey(ev.x, ev.y));
      }
    }
  }

  return {
    producerStampScale,
    accumPulse,
    sinkRecoilOffset,
    splitterScale,
    splitterFlash,
    syncSnapT,
    producerStampKeys,
    accumChargeKeys,
    firingSinkKeys,
    splitterSqueezeKeys,
    syncReleaseIds,
    syncReleaseCellKeys,
  };
}

export function computeShiftRemovedPieces(
  anim: TickAnimationState | null,
  changes: readonly ScriptedChange[],
  preShiftEnemyBoard: BoardState | null,
  pieceDefs: PieceDefs,
): RemovedShiftPiece[] {
  if (!anim || changes.length === 0) return [];
  const preBoard = preShiftEnemyBoard ?? anim.prevState.enemy.board;
  const preMap = getBoardCellMap(preBoard, pieceDefs);
  const out: RemovedShiftPiece[] = [];
  for (const ch of changes) {
    if (ch.kind !== "remove") continue;
    const piece = preBoard.pieces.find((p) => p.instanceId === ch.instanceId);
    if (!piece) continue;
    const def = pieceDefs[piece.defId];
    if (!def) continue;
    const footprint = getPieceCells(piece, def);
    const refs: BoardCellRef[] = [];
    let sumX = 0;
    let sumY = 0;
    for (const fp of footprint) {
      const ref = preMap.get(cellKey(fp.x, fp.y));
      if (ref) {
        refs.push(ref);
        const cc = cellCenter(fp.x, fp.y);
        sumX += cc.x;
        sumY += cc.y;
      }
    }
    if (refs.length === 0) continue;
    const replaced = changes.some((c) => {
      if (c.kind !== "place") return false;
      const pDef = pieceDefs[c.defId];
      if (!pDef) return c.x === ch.x && c.y === ch.y;
      return getFootprint(pDef, c.x, c.y, c.rotation, Boolean(c.flipped)).some((fc) => fc.x === ch.x && fc.y === ch.y);
    });
    out.push({
      instanceId: piece.instanceId,
      piece,
      slabPath: buildPolyominoSlabPath(refs, cellOrigin, CELL_SIZE, GUTTER, 7),
      anchorCenter: cellCenter(piece.x, piece.y),
      centroid: { x: sumX / refs.length, y: sumY / refs.length },
      cells: refs,
      replaced,
    });
  }
  return out;
}

export function computeShiftFxItems(
  changes: readonly ScriptedChange[],
  sp: number,
  pieceDefs: PieceDefs,
): ShiftFxItem[] {
  if (changes.length === 0) return [];
  const rewireIn = clamp01(sp / 0.08);
  const rewireOut = sp > 0.9 ? clamp01((1 - sp) / 0.1) : 1;
  const rewireOp = rewireIn * rewireOut;
  const pulse = 0.5 + 0.5 * Math.sin(sp * Math.PI * 5.5);
  const reticleLockT = easeOutBack(clamp01(sp / 0.2), 1.35);
  const reticlePad = Math.max(3, lerp(18, 5.5, reticleLockT)) + pulse * 1.4;
  let labeled = false;
  const out: ShiftFxItem[] = [];
  for (const ch of changes) {
    if (ch.kind === "rotate") {
      const def = pieceDefs[ch.defId];
      const fp = def ? getFootprint(def, ch.x, ch.y, ch.toRotation, Boolean(ch.toFlipped)) : [];
      let sumX = 0;
      let sumY = 0;
      for (const cell of fp) {
        const cc = cellCenter(cell.x, cell.y);
        sumX += cc.x;
        sumY += cc.y;
      }
      const cx = fp.length > 0 ? sumX / fp.length : cellCenter(ch.x, ch.y).x;
      const cy = fp.length > 0 ? sumY / fp.length : cellCenter(ch.x, ch.y).y;
      const slabPath = fp.length > 0 ? buildPolyominoSlabPath(fp, cellOrigin, CELL_SIZE, GUTTER, 7) : undefined;
      const bbox = cellsBoundingBox(fp, { x: ch.x, y: ch.y });
      let endDir: Direction = "S";
      outer: for (const cell of fp) {
        for (const d of DIRECTIONS) {
          if (cell.ports[d] === "output") {
            endDir = d;
            break outer;
          }
        }
      }
      const isFlip = Boolean(ch.fromFlipped) !== Boolean(ch.toFlipped);
      const pureMirror = flipPose(ch.fromRotation, Boolean(ch.fromFlipped));
      const deltaDeg = isFlip
        ? shortestRotationDeltaDeg(pureMirror.rotation, ch.toRotation)
        : shortestRotationDeltaDeg(ch.fromRotation, ch.toRotation);
      const hasRotation = Math.abs(deltaDeg) > 0;
      const endDeg = dirAngleDeg(endDir);
      const startDeg = endDeg - deltaDeg;
      const rotT = shiftRotationEase(clamp01((sp - 0.1) / 0.72));
      const curDeg = lerp(startDeg, endDeg, rotT);
      const fadeIn = clamp01(sp / 0.1);
      const fadeOut = sp > 0.86 ? clamp01((1 - sp) / 0.14) : 1;
      const showLabel = !labeled;
      labeled = true;
      out.push({
        id: `sh-rot-${ch.instanceId}`,
        kind: "rotate",
        x: cx,
        y: cy,
        bbox,
        reticlePad,
        badgeText: isFlip ? "⇄ FLIP" : "↻ TURN",
        arcStartDeg: startDeg,
        arcEndDeg: endDeg,
        arcCurrentDeg: curDeg,
        arcCcw: deltaDeg < 0,
        isFlip,
        hasRotation,
        slabPath,
        ringT: rotT,
        fadeOp: fadeIn * fadeOut,
        rewireOp,
        pulse,
        showLabel,
      });
    } else if (ch.kind === "place") {
      const def = pieceDefs[ch.defId];
      const fp = def ? getFootprint(def, ch.x, ch.y, ch.rotation, Boolean(ch.flipped)) : [];
      let sumX = 0;
      let sumY = 0;
      for (const cell of fp) {
        const cc = cellCenter(cell.x, cell.y);
        sumX += cc.x;
        sumY += cc.y;
      }
      const cx = fp.length > 0 ? sumX / fp.length : cellCenter(ch.x, ch.y).x;
      const cy = fp.length > 0 ? sumY / fp.length : cellCenter(ch.x, ch.y).y;
      const slabPath = fp.length > 0 ? buildPolyominoSlabPath(fp, cellOrigin, CELL_SIZE, GUTTER, 7) : undefined;
      const bbox = cellsBoundingBox(fp, { x: ch.x, y: ch.y });
      const settleT = clamp01((sp - 0.74) / 0.26);
      const isUpgrade = changes.some((other) => other.kind === "remove" && other.x === ch.x && other.y === ch.y);
      const showLabel = !labeled;
      labeled = true;
      out.push({
        id: `sh-pl-${ch.instanceId}`,
        kind: isUpgrade ? "upgrade" : "place",
        x: cx,
        y: cy,
        bbox,
        reticlePad,
        badgeText: isUpgrade ? "＋ SWAP" : "＋ NEW",
        slabPath,
        ringT: settleT,
        fadeOp: sp >= 0.74 ? (1 - settleT) * 0.78 : 0,
        rewireOp,
        pulse,
        showLabel,
      });
    } else if (ch.kind === "remove") {
      const replaced = changes.some((other) => {
        if (other.kind !== "place") return false;
        const pDef = pieceDefs[other.defId];
        if (!pDef) return other.x === ch.x && other.y === ch.y;
        return getFootprint(pDef, other.x, other.y, other.rotation, Boolean(other.flipped)).some((fc) => fc.x === ch.x && fc.y === ch.y);
      });
      if (!replaced) {
        const def = pieceDefs[ch.defId];
        const fp = def ? getFootprint(def, ch.x, ch.y, ch.rotation, Boolean(ch.flipped)) : [];
        const c = cellCenter(ch.x, ch.y);
        const bbox = cellsBoundingBox(fp, { x: ch.x, y: ch.y });
        const rmT = clamp01((sp - 0.08) / 0.48);
        const showLabel = !labeled;
        labeled = true;
        out.push({
          id: `sh-rm-${ch.instanceId}`,
          kind: "remove",
          x: c.x,
          y: c.y,
          bbox,
          reticlePad,
          badgeText: "− OUT",
          ringT: rmT,
          fadeOp: (1 - rmT) * 0.65,
          rewireOp,
          pulse,
          showLabel,
        });
      }
    }
  }
  return out;
}

export function computePieceGroups(
  displayBoard: BoardState,
  pieceDefs: PieceDefs,
  map: ReadonlyMap<string, BoardCellRef>,
  hlActive: boolean,
  isCellHighlighted: (key: string) => boolean,
  cellDimOpacity: (key: string) => number,
): RenderPieceGroup[] {
  const groups: RenderPieceGroup[] = [];

  for (const piece of displayBoard.pieces) {
    const def = pieceDefs[piece.defId];
    if (!def) continue;
    const footprint = getPieceCells(piece, def);
    const refs: BoardCellRef[] = [];
    let sumX = 0;
    let sumY = 0;
    let anyFrozen = false;
    let anyHighlighted = false;
    let bestOpacity = 0;

    for (const fp of footprint) {
      const k = cellKey(fp.x, fp.y);
      const ref = map.get(k);
      if (!ref) continue;
      refs.push(ref);
      const c = cellCenter(fp.x, fp.y);
      sumX += c.x;
      sumY += c.y;
      if (ref.state.frozenTurns > 0) anyFrozen = true;
      if (hlActive && isCellHighlighted(k)) anyHighlighted = true;
      const op = cellDimOpacity(k);
      if (op > bestOpacity) bestOpacity = op;
    }

    if (refs.length === 0) continue;

    groups.push({
      instanceId: piece.instanceId,
      piece,
      cells: refs,
      slabPath: buildPolyominoSlabPath(refs, cellOrigin, CELL_SIZE, GUTTER, 7),
      anchorCenter: cellCenter(piece.x, piece.y),
      centroid: { x: sumX / refs.length, y: sumY / refs.length },
      canRotate: !piece.locked && !anyFrozen,
      opacity: bestOpacity || 1,
      highlighted: hlActive && anyHighlighted,
    });
  }

  return groups;
}

export function computeRenderedPieces(
  base: readonly RenderPieceGroup[],
  shifting: ReadonlyMap<string, { change: ScriptedChange; isUpgrade: boolean }>,
  removed: readonly RemovedShiftPiece[],
  pieceDefs: PieceDefs,
): RenderedPieceEntry[] {
  if (shifting.size === 0 && removed.length === 0) {
    return base.map((grp) => ({ key: grp.instanceId, grp, shiftRole: "static" }));
  }
  const statics: RenderedPieceEntry[] = [];
  const animated: RenderedPieceEntry[] = [];
  for (const grp of base) {
    const entry = shifting.get(grp.instanceId);
    if (entry && (entry.change.kind === "rotate" || entry.change.kind === "place")) {
      let preFlipGrp: RenderPieceGroup | undefined;
      if (
        entry.change.kind === "rotate" &&
        Boolean(entry.change.fromFlipped) !== Boolean(entry.change.toFlipped)
      ) {
        const ch = entry.change;
        const def = pieceDefs[grp.piece.defId];
        if (def) {
          const prePiece: PlacedPiece = {
            ...grp.piece,
            rotation: ch.fromRotation,
            flipped: Boolean(ch.fromFlipped),
          };
          const footprint = getPieceCells(prePiece, def);
          const preRefs: BoardCellRef[] = [];
          let sumX = 0;
          let sumY = 0;
          const pieceIndex = grp.cells[0]?.pieceIndex ?? 0;
          for (const fp of footprint) {
            const state = prePiece.cellStates[fp.cellIndex];
            if (!state) continue;
            preRefs.push({
              x: fp.x,
              y: fp.y,
              piece: prePiece,
              pieceIndex,
              def,
              cellIndex: fp.cellIndex,
              cellDef: fp.cellDef,
              ports: fp.ports,
              state,
            });
            const c = cellCenter(fp.x, fp.y);
            sumX += c.x;
            sumY += c.y;
          }
          if (preRefs.length > 0) {
            preFlipGrp = {
              ...grp,
              piece: prePiece,
              cells: preRefs,
              slabPath: buildPolyominoSlabPath(preRefs, cellOrigin, CELL_SIZE, GUTTER, 7),
              anchorCenter: cellCenter(prePiece.x, prePiece.y),
              centroid: { x: sumX / preRefs.length, y: sumY / preRefs.length },
            };
          }
        }
      }
      animated.push({
        key: grp.instanceId,
        grp,
        preFlipGrp,
        shiftRole: entry.change.kind,
        change: entry.change,
      });
    } else {
      statics.push({ key: grp.instanceId, grp, shiftRole: "static" });
    }
  }
  const removedEntries: RenderedPieceEntry[] = removed.map((rp) => ({
    key: `rm-${rp.instanceId}`,
    grp: {
      instanceId: rp.instanceId,
      piece: rp.piece,
      cells: rp.cells,
      slabPath: rp.slabPath,
      anchorCenter: rp.anchorCenter,
      centroid: rp.centroid,
      canRotate: false,
      opacity: 1,
      highlighted: false,
    },
    shiftRole: "remove",
  }));
  return [...statics, ...removedEntries, ...animated];
}

export function computeIntroElbowCues(params: {
  side: "player" | "enemy";
  anim: TickAnimationState | null;
  isForecastScrub: boolean | undefined;
  ghostFootprint: PcbBoardProps["ghostFootprint"];
  encounterId: string | null | undefined;
  displayBoard: BoardState;
  pieceDefs: PieceDefs;
  seams: BoardSeamAnalysis;
  bounds: { width: number; height: number };
}): IntroElbowCue[] {
  const { side, anim, isForecastScrub, ghostFootprint, encounterId: encId, displayBoard, pieceDefs, seams, bounds } = params;
  if (side !== "player" || anim || isForecastScrub || ghostFootprint) return [];
  if (encId !== "arc1-02-right-turn" && encId !== "arc1-03-left-hand") return [];
  const out: IntroElbowCue[] = [];

  for (const piece of displayBoard.pieces) {
    if (piece.locked) continue;
    if (encId === "arc1-02-right-turn" && piece.defId !== "elbow_pipe") continue;
    if (encId === "arc1-03-left-hand" && piece.defId !== "core_elbow") continue;
    if (piece.cellStates.some((c) => c.frozenTurns > 0)) continue;
    const def = pieceDefs[piece.defId];
    if (!def) continue;
    const cells = getPieceCells(piece, def);
    let hasOpenPort = false;
    let hasNorthOut = false;
    let sumX = 0;
    let sumY = 0;
    for (const cell of cells) {
      const k = cellKey(cell.x, cell.y);
      const openOuts = seams.openOutDirsByCell.get(k);
      const openIns = seams.openInDirsByCell.get(k);
      if ((openOuts && openOuts.size > 0) || (openIns && openIns.size > 0)) hasOpenPort = true;
      if (openOuts?.has("N")) hasNorthOut = true;
      const cc = cellCenter(cell.x, cell.y);
      sumX += cc.x;
      sumY += cc.y;
    }
    if (!hasOpenPort) continue;

    if (encId === "arc1-03-left-hand") {
      // Once mirrored (`flipped: true`), don't nudge the player to un-flip it.
      if (piece.flipped) continue;
      const nextPose = flipPose(piece.rotation, Boolean(piece.flipped));
      if (isPoseEquivalent(def, piece.rotation, Boolean(piece.flipped), nextPose.rotation, nextPose.flipped)) {
        continue;
      }
    }

    const c = { x: sumX / cells.length, y: sumY / cells.length };
    const clickable = encId === "arc1-03-left-hand";
    const label = clickable ? "F ⇄" : "Click ↻ / R";
    const width = clickable ? 48 : 84;
    const halfW = width / 2;
    const cx = Math.min(Math.max(halfW + 6, c.x), bounds.width - halfW - 6);
    const placeBelow = hasNorthOut || c.y - 58 < 16;
    const rawY = placeBelow ? c.y + 58 : c.y - 58;
    const cy = Math.min(Math.max(15, rawY), bounds.height - 15);
    out.push({
      key: `cue-${piece.instanceId}`,
      instanceId: piece.instanceId,
      label,
      clickable,
      x: cx,
      y: cy,
      width,
    });
  }
  return out;
}

/** Computes intra-piece seams, external nozzles/cups, and resting orbs for ONE unified shift-animated piece. */
export function buildShiftPieceExtras(
  cells: readonly BoardCellRef[],
  role: "remove" | "rotate" | "place",
  poweredSet: ReadonlySet<string>,
  dockFade: number,
  nextSeams: BoardSeamAnalysis,
): { intraSeams: JoinedSeam[]; ports: ShiftPortVisual[]; orbs: RenderOrb[] } {
  const cellMapLocal = new Map<string, BoardCellRef>();
  for (const ref of cells) cellMapLocal.set(cellKey(ref.x, ref.y), ref);

  const intraSeams: JoinedSeam[] = [];
  const ports: ShiftPortVisual[] = [];
  const orbs: RenderOrb[] = [];

  for (const ref of cells) {
    const k = cellKey(ref.x, ref.y);
    const c = cellCenter(ref.x, ref.y);
    const isPowered = poweredSet.has(k);

    for (const dir of DIRECTIONS) {
      const mode = ref.ports[dir];
      if (mode === "closed") continue;
      const d = DIR_DELTA[dir];
      const nk = cellKey(ref.x + d.dx, ref.y + d.dy);
      const intraNeighbor = cellMapLocal.get(nk);

      if (intraNeighbor) {
        if (mode === "output" && intraNeighbor.ports[opposite(dir)] === "input") {
          const p1 = cellBorderPoint(ref.x, ref.y, dir);
          const p2 = cellBorderPoint(intraNeighbor.x, intraNeighbor.y, opposite(dir));
          intraSeams.push({
            kind: "joined",
            key: `ish-${k}-${dir}`,
            fromKey: k,
            toKey: nk,
            dir,
            x1: p1.x - d.dx * 2,
            y1: p1.y - d.dy * 2,
            x2: p2.x + d.dx * 2,
            y2: p2.y + d.dy * 2,
            powered: isPowered,
            flowActive: isPowered && ref.state.frozenTurns === 0 && intraNeighbor.state.frozenTurns === 0,
          });
        }
        continue;
      }

      if (mode === "output") {
        const isOpen = role === "remove" ? true : Boolean(nextSeams.openOutDirsByCell.get(k)?.has(dir));
        const op = isOpen ? 1 : dockFade;
        if (op > 0.01) {
          ports.push({
            key: `shp-o-${k}-${dir}`,
            kind: "open_out",
            dir,
            cx: c.x,
            cy: c.y,
            powered: role !== "remove" && isOpen && isPowered,
            opacity: op,
          });
        }
      } else if (mode === "input") {
        const isOpen = role === "remove" ? true : Boolean(nextSeams.openInDirsByCell.get(k)?.has(dir));
        const op = isOpen ? 1 : dockFade;
        if (op > 0.01) {
          ports.push({
            key: `shp-i-${k}-${dir}`,
            kind: "open_in",
            dir,
            cx: c.x,
            cy: c.y,
            powered: false,
            opacity: op,
          });
        }
      }
    }

    // Collect resting orb(s) on this piece so they rotate / lift / descend WITH the tile!
    const orbA = ref.state.orb;
    const orbB = ref.cellDef.kind === "crossover" ? ref.state.secondaryOrb : null;
    if (orbA && orbB) {
      const seatB = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "B", Boolean(ref.piece.flipped));
      const seatA = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "A", Boolean(ref.piece.flipped));
      orbs.push({
        key: `sho-${orbB.id}-${k}-B`,
        cellKeyStr: k,
        x: seatB.x,
        y: seatB.y,
        value: orbB.value,
        radius: seatB.radius,
        scale: 1,
        opacity: 1,
        headings: null,
        layer: "underpass",
        momentumStreak: orbB.momentumStreak,
      });
      orbs.push({
        key: `sho-${orbA.id}-${k}-A`,
        cellKeyStr: k,
        x: seatA.x,
        y: seatA.y,
        value: orbA.value,
        radius: seatA.radius,
        scale: 1,
        opacity: 1,
        headings: null,
        layer: "overpass",
        momentumStreak: orbA.momentumStreak,
      });
    } else {
      const single = orbA ?? orbB;
      if (single) {
        orbs.push({
          key: `sho-${single.id}-${k}`,
          cellKeyStr: k,
          x: c.x,
          y: c.y,
          value: single.value,
          radius: isMachineTile(ref.cellDef.kind) ? MACHINE_ORB_R : ORB_R,
          scale: 1,
          opacity: 1,
          headings: null,
          momentumStreak: single.momentumStreak,
        });
      }
    }
  }

  return { intraSeams, ports, orbs };
}

export function computeGhostFootprintData(params: {
  ghost: PcbBoardProps["ghostFootprint"];
  pieceDefs: PieceDefs;
  displayBoard: BoardState;
  cellMap: ReadonlyMap<string, BoardCellRef>;
  hiddenInstanceId: string | null | undefined;
  poweredCells: ReadonlySet<string>;
  vbWidth: number;
}): GhostFootprintData | null {
  const { ghost, pieceDefs, displayBoard, cellMap: map, hiddenInstanceId: hiddenId, poweredCells: powered, vbWidth } = params;
  if (!ghost) return null;
  const def = pieceDefs[ghost.defId];
  if (!def) return null;
  const cells = getFootprint(def, ghost.x, ghost.y, ghost.rotation, Boolean(ghost.flipped));
  const slabPath = buildPolyominoSlabPath(cells, cellOrigin, CELL_SIZE, GUTTER, 7);
  const ghostCellKeys = new Set(cells.map((c) => cellKey(c.x, c.y)));

  const snapBridges: SnapBridge[] = [];
  const ghostMismatches: MismatchSeam[] = [];
  const matedPorts = new Set<string>();

  for (const c of cells) {
    if (!inBounds(displayBoard, c.x, c.y)) continue;
    for (const dir of DIRECTIONS) {
      const mode = c.ports[dir];
      if (mode === "closed") continue;
      const nx = c.x + DIR_DELTA[dir].dx;
      const ny = c.y + DIR_DELTA[dir].dy;
      if (ghostCellKeys.has(cellKey(nx, ny))) continue;
      const neighbor = map.get(cellKey(nx, ny));
      if (!neighbor || neighbor.piece.instanceId === hiddenId) continue;
      const oppMode = neighbor.ports[opposite(dir)];
      if ((mode === "output" && oppMode === "input") || (mode === "input" && oppMode === "output")) {
        const p1 = cellBorderPoint(c.x, c.y, dir);
        const p2 = cellBorderPoint(nx, ny, opposite(dir));
        const d = DIR_DELTA[dir];
        matedPorts.add(`${c.x},${c.y}-${dir}`);
        snapBridges.push({
          key: `sb-${c.x},${c.y}-${dir}`,
          x1: p1.x - d.dx * 11,
          y1: p1.y - d.dy * 11,
          x2: p2.x + d.dx * 11,
          y2: p2.y + d.dy * 11,
          midX: (p1.x + p2.x) / 2,
          midY: (p1.y + p2.y) / 2,
        });
      } else if ((mode === "output" && oppMode === "output") || (mode === "input" && oppMode === "input")) {
        const p1 = cellBorderPoint(c.x, c.y, dir);
        const p2 = cellBorderPoint(nx, ny, opposite(dir));
        matedPorts.add(`${c.x},${c.y}-${dir}`);
        ghostMismatches.push({
          kind: mode === "output" ? "out_out" : "in_in",
          key: `gm-${c.x},${c.y}-${dir}`,
          cellKeyA: cellKey(c.x, c.y),
          cellKeyB: cellKey(nx, ny),
          x: (p1.x + p2.x) / 2,
          y: (p1.y + p2.y) / 2,
          orientation: dir === "E" || dir === "W" ? "horizontal" : "vertical",
          powered: mode === "output" ? isCellOutputPowered(neighbor, opposite(dir), powered) : false,
        });
      }
    }
  }

  const anchorCenter = cellCenter(ghost.x, ghost.y);
  return {
    ghost,
    cells,
    slabPath,
    snapBridges,
    ghostMismatches,
    matedPorts,
    tooltipX: Math.max(88, Math.min(vbWidth - 88, anchorCenter.x)),
    tooltipY: Math.max(24, anchorCenter.y - 54),
  };
}

export function computeLiveShieldPhaseInfo(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
): LiveShieldPhaseInfo {
  if (!anim) return { solidT: 0, lockPulseT: 0, deflectT: 0, unusedFadeT: 0 };
  const opposingSide = side === "player" ? "enemy" : "player";
  if (!phaseReached(anim, "shields")) {
    return { solidT: 0, lockPulseT: 0, deflectT: 0, unusedFadeT: 0 };
  }
  if (anim.phase === "shields") {
    const t = clamp01(anim.phaseProgress);
    return {
      solidT: easeOutCubic(clamp01((t - 0.22) / 0.23)),
      lockPulseT: clamp01((t - 0.22) / 0.78),
      deflectT: 0,
      unusedFadeT: 0,
    };
  }
  const oppOffT = offensePhaseProgress(anim, opposingSide);
  if (oppOffT >= 0) {
    return {
      solidT: 1,
      lockPulseT: 0,
      deflectT: oppOffT,
      unusedFadeT: 0,
    };
  }
  if (anim.phase === "machine") {
    return {
      solidT: 1,
      lockPulseT: 0,
      deflectT: 0,
      unusedFadeT: clamp01(anim.phaseProgress),
    };
  }
  if (phasePassed(anim, "machine")) {
    return { solidT: 1, lockPulseT: 0, deflectT: 0, unusedFadeT: 1 };
  }
  return { solidT: 1, lockPulseT: 0, deflectT: 0, unusedFadeT: 0 };
}
