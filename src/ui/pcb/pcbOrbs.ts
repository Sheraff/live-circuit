import { cellKey, DIRECTIONS, DIR_DELTA, isSinkKind } from "../../engine/geometry";
import { getBoardCellMap } from "../../engine/simulation";
import type { BoardCellRef } from "../../engine/simulation";
import type { PieceDefs, TickEvent } from "../../engine/types";
import {
  boardSvgHeight,
  cellCenter,
  clamp01,
  crossoverDualOrbSeat,
  dirAngleDeg,
  easeInOutQuad,
  easeOutBack,
  easeOutCubic,
  isMachineTile,
  lerp,
} from "../svgHelpers";
import type { OrbHeadingForecast } from "../svgHelpers";
import {
  offensePhasePassed,
  offensePhaseProgress,
  offensePhaseReached,
  phaseIncluded,
  phasePassed,
  phaseReached,
} from "../uiTypes";
import type { TickAnimationState } from "../uiTypes";
import {
  BEAM_TIMING,
  flowOrbRadius,
  MACHINE_ORB_R,
  manaGainPhase,
  ORB_R,
} from "./pcbTypes";
import type { MomentumTickMeta, RenderOrb } from "./pcbTypes";

export interface ComputeRenderOrbsParams {
  anim: TickAnimationState | null;
  hiddenInstanceId: string | null | undefined;
  side: "player" | "enemy";
  pieceDefs: PieceDefs;
  cellMap: ReadonlyMap<string, BoardCellRef>;
  cellForecasts: {
    orbHeadings: ReadonlyMap<string, OrbHeadingForecast[]>;
    orbHeadingsById: ReadonlyMap<number, OrbHeadingForecast[]>;
  };
  cellDimOpacity: (k: string) => number;
  momentumTickMeta: () => MomentumTickMeta;
  shiftTouchedCellKeys: () => ReadonlySet<string>;
  shiftSpotlightDim: () => number;
}

/**
 * Live Orbs: r=18 inside spacious full-bleed machine bays, r=19 on tracks,
 * distinct over/under seats on dual crossovers.
 */
export function computeRenderOrbs(params: ComputeRenderOrbsParams): RenderOrb[] {
  const {
    anim,
    hiddenInstanceId: hiddenId,
    side,
    pieceDefs,
    cellMap,
    cellForecasts,
    cellDimOpacity,
    momentumTickMeta,
    shiftTouchedCellKeys,
    shiftSpotlightDim,
  } = params;

  const pushRefOrbs = (
    out: RenderOrb[],
    ref: BoardCellRef,
    prefix: string,
    opts: {
      opacity: number;
      skipIds?: ReadonlySet<number>;
      scaleForId?: (id: number) => number;
      radiusForId?: (id: number, defaultR: number) => number;
      valueForId?: (id: number, defaultVal: number) => number;
      streakForId?: (id: number, defaultStreak: number | undefined) => number | undefined;
      opacityForId?: (id: number, defaultOp: number) => number;
      cellHeadings?: ReadonlyMap<string, OrbHeadingForecast[]>;
      idHeadings?: ReadonlyMap<number, OrbHeadingForecast[]>;
    },
  ) => {
    const k = cellKey(ref.x, ref.y);
    const c = cellCenter(ref.x, ref.y);
    const orbA = ref.state.orb && !opts.skipIds?.has(ref.state.orb.id) ? ref.state.orb : null;
    const orbB =
      ref.cellDef.kind === "crossover" &&
      ref.state.secondaryOrb &&
      !opts.skipIds?.has(ref.state.secondaryOrb.id)
        ? ref.state.secondaryOrb
        : null;

    if (orbA && orbB) {
      const seatB = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "B", Boolean(ref.piece.flipped));
      const seatA = crossoverDualOrbSeat(c.x, c.y, ref.cellDef, ref.piece.rotation, "A", Boolean(ref.piece.flipped));
      // Render Lane B (underpass) first, then Lane A (elevated overpass) on top!
      out.push({
        key: `${prefix}-${orbB.id}-${k}-B`,
        cellKeyStr: k,
        x: seatB.x,
        y: seatB.y,
        value: opts.valueForId?.(orbB.id, orbB.value) ?? orbB.value,
        radius: opts.radiusForId?.(orbB.id, seatB.radius) ?? seatB.radius,
        scale: opts.scaleForId?.(orbB.id) ?? 1,
        opacity: opts.opacityForId?.(orbB.id, opts.opacity) ?? opts.opacity,
        headings: opts.idHeadings?.get(orbB.id) ?? null,
        layer: "underpass",
        momentumStreak: opts.streakForId ? opts.streakForId(orbB.id, orbB.momentumStreak) : orbB.momentumStreak,
      });
      out.push({
        key: `${prefix}-${orbA.id}-${k}-A`,
        cellKeyStr: k,
        x: seatA.x,
        y: seatA.y,
        value: opts.valueForId?.(orbA.id, orbA.value) ?? orbA.value,
        radius: opts.radiusForId?.(orbA.id, seatA.radius) ?? seatA.radius,
        scale: opts.scaleForId?.(orbA.id) ?? 1,
        opacity: opts.opacityForId?.(orbA.id, opts.opacity) ?? opts.opacity,
        headings: opts.idHeadings?.get(orbA.id) ?? null,
        layer: "overpass",
        momentumStreak: opts.streakForId ? opts.streakForId(orbA.id, orbA.momentumStreak) : orbA.momentumStreak,
      });
      return;
    }

    const single = orbA ?? orbB;
    if (!single) return;
    const baseR = isMachineTile(ref.cellDef.kind) ? MACHINE_ORB_R : ORB_R;
    const headings =
      ref.cellDef.kind === "crossover"
        ? opts.idHeadings?.get(single.id) ?? null
        : opts.cellHeadings?.get(k) ?? opts.idHeadings?.get(single.id) ?? null;
    out.push({
      key: `${prefix}-${single.id}-${k}`,
      cellKeyStr: k,
      x: c.x,
      y: c.y,
      value: opts.valueForId?.(single.id, single.value) ?? single.value,
      radius: opts.radiusForId?.(single.id, baseR) ?? baseR,
      scale: opts.scaleForId?.(single.id) ?? 1,
      opacity: opts.opacityForId?.(single.id, opts.opacity) ?? opts.opacity,
      headings,
      momentumStreak: opts.streakForId ? opts.streakForId(single.id, single.momentumStreak) : single.momentumStreak,
    });
  };

  // Static / Forecast Scrub board
  if (!anim) {
    const orbs: RenderOrb[] = [];
    for (const ref of cellMap.values()) {
      if (ref.piece.instanceId === hiddenId) continue;
      if (!ref.state.orb && !ref.state.secondaryOrb) continue;
      const k = cellKey(ref.x, ref.y);

      // Sync Gate holding an orb while waiting on its partner: show crisp flat latch-hold bar!
      if (ref.cellDef.kind === "sync_gate" && ref.state.orb && ref.state.frozenTurns === 0) {
        const gates = ref.def.cells.flatMap((c, i) => (c.kind === "sync_gate" ? [i] : []));
        const allReady = gates.every((i) => {
          const st = ref.piece.cellStates[i];
          return st && st.orb !== null && st.frozenTurns === 0;
        });
        if (!allReady) {
          const outDir = DIRECTIONS.find((d) => ref.ports[d] === "output") ?? "N";
          const c = cellCenter(ref.x, ref.y);
          orbs.push({
            key: `orb-${ref.state.orb.id}-${k}`,
            cellKeyStr: k,
            x: c.x,
            y: c.y,
            value: ref.state.orb.value,
            radius: MACHINE_ORB_R,
            scale: 1,
            opacity: cellDimOpacity(k),
            headings: [{ dir: outDir, kind: "hold" }],
            momentumStreak: ref.state.orb.momentumStreak,
          });
          continue;
        }
      }

      pushRefOrbs(orbs, ref, "orb", {
        opacity: cellDimOpacity(k),
        cellHeadings: cellForecasts.orbHeadings,
        idHeadings: cellForecasts.orbHeadingsById,
      });
    }
    return orbs;
  }

  // =========================================================================
  // PHASE 1: FLOW — Orbs glide 1 tile (ingest/eject radii + Splitter burst + Skimmer peel)
  // =========================================================================
  if (anim.phase === "flow") {
    const rawT = clamp01(anim.phaseProgress);
    const moveT = easeInOutQuad(rawT);
    const orbs: RenderOrb[] = [];
    const movedOrbIds = new Set<number>();
    const prevMap = getBoardCellMap(anim.prevState[side].board, pieceDefs);
    const nextMap = getBoardCellMap(anim.nextState[side].board, pieceDefs);
    const { prevStreakByOrbId, nextStreakByOrbId } = momentumTickMeta();
    const hasMachinePhase = phaseIncluded(anim, "machine");

    const startInfoForOrb = (
      fromX: number,
      fromY: number,
      orbId: number,
    ): { x: number; y: number; fromMachine: boolean; fromDualR: number | null; layer?: "overpass" | "underpass" } => {
      const c = cellCenter(fromX, fromY);
      const ref = prevMap.get(cellKey(fromX, fromY));
      const fromMachine = ref ? isMachineTile(ref.cellDef.kind) : false;
      if (ref && ref.cellDef.kind === "crossover" && ref.state.orb && ref.state.secondaryOrb) {
        const isA = ref.state.orb.id === orbId;
        const seat = crossoverDualOrbSeat(
          c.x,
          c.y,
          ref.cellDef,
          ref.piece.rotation,
          isA ? "A" : "B",
          Boolean(ref.piece.flipped),
        );
        return {
          x: seat.x,
          y: seat.y,
          fromMachine: false,
          fromDualR: seat.radius,
          layer: isA ? "overpass" : "underpass",
        };
      }
      return { x: c.x, y: c.y, fromMachine, fromDualR: null };
    };

    const destInfoForOrb = (
      toX: number,
      toY: number,
      orbId: number,
    ): { x: number; y: number; toMachine: boolean; toDualR: number | null; layer?: "overpass" | "underpass" } => {
      const c = cellCenter(toX, toY);
      const nextRef = nextMap.get(cellKey(toX, toY));
      const ref = prevMap.get(cellKey(toX, toY)) ?? nextRef;
      const toMachine = ref ? isMachineTile(ref.cellDef.kind) : false;
      if (nextRef && nextRef.cellDef.kind === "crossover" && nextRef.state.orb && nextRef.state.secondaryOrb) {
        if (nextRef.state.orb.id === orbId) {
          const seat = crossoverDualOrbSeat(
            c.x,
            c.y,
            nextRef.cellDef,
            nextRef.piece.rotation,
            "A",
            Boolean(nextRef.piece.flipped),
          );
          return { x: seat.x, y: seat.y, toMachine: false, toDualR: seat.radius, layer: "overpass" };
        }
        if (nextRef.state.secondaryOrb.id === orbId) {
          const seat = crossoverDualOrbSeat(
            c.x,
            c.y,
            nextRef.cellDef,
            nextRef.piece.rotation,
            "B",
            Boolean(nextRef.piece.flipped),
          );
          return { x: seat.x, y: seat.y, toMachine: false, toDualR: seat.radius, layer: "underpass" };
        }
      }
      return { x: c.x, y: c.y, toMachine, toDualR: null };
    };

    // Track splitters firing this tick: squeeze original orb [0..0.30], then dual-burst [0.30..1.0]!
    const splitOrbIds = new Set<number>();
    const splitSqueezePhase = rawT < 0.3;
    const splitBurstRawT = clamp01((rawT - 0.3) / 0.7);
    const splitBurstMoveT = easeOutCubic(splitBurstRawT);

    // Track skimmers peeling a side-tap orb [0.18..1.0] while main orb keeps gliding straight!
    const skimSideOrbIds = new Set<number>();
    const skimPeelRawT = clamp01((rawT - 0.18) / 0.82);
    const skimPeelMoveT = easeOutCubic(skimPeelRawT);

    // Track flow-beat clash destinations so colliding orbs slam into center [0..0.46] then pop & vaporize [0.46..0.68]
    const flowClashCells = new Set<string>();
    const laneFlowClashCells = new Set<string>();
    const portalWarpDests = new Set<string>();
    const flowMoveDests = new Set<string>();
    for (const ev of anim.events) {
      if ((ev.type === "portal_warp" || ev.type === "wrapper_echo") && ev.side === side) {
        portalWarpDests.add(cellKey(ev.toX, ev.toY));
      } else if (ev.type === "orb_move" && ev.side === side) {
        flowMoveDests.add(cellKey(ev.toX, ev.toY));
      }
    }
    for (const ev of anim.events) {
      if (ev.type === "orb_clash" && ev.side === side) {
        const ck = cellKey(ev.x, ev.y);
        if (flowMoveDests.has(ck) || !portalWarpDests.has(ck)) {
          flowClashCells.add(ck);
          if (ev.lane) laneFlowClashCells.add(ck);
        }
      }
    }
    const survivingClashLaneOrbIds = new Set<number>();
    if (laneFlowClashCells.size > 0) {
      for (const nr of nextMap.values()) {
        if (nr.state.orb) survivingClashLaneOrbIds.add(nr.state.orb.id);
        if (nr.state.secondaryOrb) survivingClashLaneOrbIds.add(nr.state.secondaryOrb.id);
      }
    }
    const clashImpactRawT = clamp01((rawT - 0.46) / 0.22);
    const clashOrbScale =
      rawT < 0.46
        ? 1
        : clashImpactRawT < 0.35
          ? lerp(1, 1.18, clashImpactRawT / 0.35)
          : lerp(1.18, 0.3, (clashImpactRawT - 0.35) / 0.65);
    const clashOrbOpacity = rawT < 0.46 ? 1 : 1 - easeOutCubic(clashImpactRawT);

    anim.events.forEach((ev, idx) => {
      if (ev.type === "split" && ev.side === side) {
        splitOrbIds.add(ev.orbId);
        splitOrbIds.add(ev.secondaryOrbId);
        movedOrbIds.add(ev.orbId);
        if (splitSqueezePhase) {
          const c = cellCenter(ev.x, ev.y);
          const sqT = easeInOutQuad(clamp01(rawT / 0.3));
          orbs.push({
            key: `spl-in-${ev.orbId}-${idx}`,
            cellKeyStr: cellKey(ev.x, ev.y),
            x: c.x,
            y: c.y,
            value: ev.inputValue,
            radius: lerp(MACHINE_ORB_R, 11.5, sqT),
            scale: 1,
            opacity: 1,
            headings: null,
            momentumStreak: prevStreakByOrbId.get(ev.orbId),
          });
        }
      } else if (ev.type === "skim" && ev.side === side) {
        skimSideOrbIds.add(ev.skimOrbId);
      }
    });

    const movingOrbs: RenderOrb[] = [];
    anim.events.forEach((ev, idx) => {
      if (ev.type === "orb_move" && ev.side === side) {
        const fk = cellKey(ev.fromX, ev.fromY);
        const tk = cellKey(ev.toX, ev.toY);
        movedOrbIds.add(ev.orbId);
        const isSplitChild = splitOrbIds.has(ev.orbId);
        if (isSplitChild && splitSqueezePhase) return;
        const isSkimChild = skimSideOrbIds.has(ev.orbId);
        if (isSkimChild && rawT < 0.18) return;

        const isClashingOrb =
          flowClashCells.has(tk) && (!laneFlowClashCells.has(tk) || !survivingClashLaneOrbIds.has(ev.orbId));
        if (isClashingOrb && rawT >= 0.68) return;

        const a = startInfoForOrb(ev.fromX, ev.fromY, ev.orbId);
        const b = destInfoForOrb(ev.toX, ev.toY, ev.orbId);
        const toMachine = b.toMachine;
        const targetR = b.toDualR ?? (toMachine ? MACHINE_ORB_R : ORB_R);

        const baseMoveT = isSplitChild ? splitBurstMoveT : isSkimChild ? skimPeelMoveT : moveT;
        const tMove = isClashingOrb ? easeInOutQuad(clamp01(rawT / 0.46)) : baseMoveT;
        let radius: number;
        if (isSplitChild) {
          const burstGrow = lerp(11.5, ORB_R, easeOutCubic(clamp01(splitBurstRawT / 0.45)));
          radius =
            b.toDualR !== null || toMachine
              ? lerp(burstGrow, targetR, easeInOutQuad(clamp01((splitBurstRawT - 0.5) / 0.5)))
              : burstGrow;
        } else if (isSkimChild) {
          const peelGrow = lerp(9.5, ORB_R, easeOutCubic(clamp01(skimPeelRawT / 0.45)));
          radius =
            b.toDualR !== null || toMachine
              ? lerp(peelGrow, targetR, easeInOutQuad(clamp01((skimPeelRawT - 0.5) / 0.5)))
              : peelGrow;
        } else if (a.fromDualR !== null || b.toDualR !== null) {
          const startR = a.fromDualR ?? (a.fromMachine ? MACHINE_ORB_R : ORB_R);
          radius = lerp(startR, targetR, tMove);
        } else {
          radius = flowOrbRadius(a.fromMachine, toMachine, rawT);
        }

        const baseOpacity = isSkimChild ? clamp01(skimPeelRawT / 0.2) : 1;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const motionAngleDeg = dist > 1 ? (Math.atan2(dy, dx) * 180) / Math.PI : undefined;
        const motionWakeAlpha = dist > 1 ? Math.sin(tMove * Math.PI) : undefined;
        const prevS = prevStreakByOrbId.get(ev.orbId);
        const nextS = nextStreakByOrbId.get(ev.orbId);
        const resolvedOnFlowLanding =
          !hasMachinePhase && rawT >= 0.74 && prevS !== undefined && (nextS ?? 0) < prevS;
        const shownStreak = resolvedOnFlowLanding ? (nextS && nextS > 0 ? nextS : undefined) : prevS;
        movingOrbs.push({
          key: `mv-${ev.orbId}-${idx}`,
          cellKeyStr: fk,
          x: lerp(a.x, b.x, tMove),
          y: lerp(a.y, b.y, tMove),
          value: ev.value,
          radius,
          scale: isClashingOrb ? clashOrbScale : 1,
          opacity: isClashingOrb ? baseOpacity * clashOrbOpacity : baseOpacity,
          headings: null,
          layer: b.layer ?? (moveT < 0.4 ? a.layer : undefined),
          momentumStreak: shownStreak,
          motionAngleDeg,
          motionWakeAlpha,
        });
      } else if (ev.type === "orb_spill" && ev.side === side) {
        const fk = cellKey(ev.fromX, ev.fromY);
        movedOrbIds.add(ev.orbId);
        const isSplitChild = splitOrbIds.has(ev.orbId);
        if (isSplitChild && splitSqueezePhase) return;
        const isSkimChild = skimSideOrbIds.has(ev.orbId);
        if (isSkimChild && rawT < 0.18) return;

        const a = startInfoForOrb(ev.fromX, ev.fromY, ev.orbId);
        const d = DIR_DELTA[ev.dir];
        const tMove = isSplitChild ? splitBurstMoveT : isSkimChild ? skimPeelMoveT : moveT;
        const baseR = isSplitChild
          ? lerp(11.5, ORB_R, easeOutCubic(clamp01(splitBurstRawT / 0.4)))
          : isSkimChild
            ? lerp(9.5, ORB_R, easeOutCubic(clamp01(skimPeelRawT / 0.4)))
            : a.fromDualR ?? (a.fromMachine ? MACHINE_ORB_R : ORB_R);
        movingOrbs.push({
          key: `sp-${ev.orbId}-${idx}`,
          cellKeyStr: fk,
          x: a.x + d.dx * lerp(0, 46, tMove),
          y: a.y + d.dy * lerp(0, 46, tMove),
          value: ev.value,
          radius: baseR,
          scale: lerp(1, 0.45, tMove),
          opacity: lerp(1, 0, tMove),
          headings: null,
          momentumStreak: prevStreakByOrbId.get(ev.orbId),
          motionAngleDeg: dirAngleDeg(ev.dir),
          motionWakeAlpha: (1 - tMove) * 0.85,
        });
      } else if (ev.type === "orb_blocked" && ev.side === side) {
        const fk = cellKey(ev.fromX, ev.fromY);
        movedOrbIds.add(ev.orbId);
        const isSplitChild = splitOrbIds.has(ev.orbId);
        if (isSplitChild && splitSqueezePhase) return;
        const isSkimChild = skimSideOrbIds.has(ev.orbId);
        if (isSkimChild && rawT < 0.18) return;

        const a = startInfoForOrb(ev.fromX, ev.fromY, ev.orbId);
        const b = cellCenter(ev.toX, ev.toY);
        const tMove = isSplitChild ? splitBurstMoveT : isSkimChild ? skimPeelMoveT : moveT;
        const approach = clamp01(tMove / 0.65);
        const shake = tMove > 0.65 ? Math.sin((tMove - 0.65) * Math.PI * 6) * 4 : 0;
        const fade = clamp01((tMove - 0.72) / 0.28);
        movingOrbs.push({
          key: `bl-${ev.orbId}-${idx}`,
          cellKeyStr: fk,
          x: lerp(a.x, lerp(a.x, b.x, 0.56), approach) + shake,
          y: lerp(a.y, lerp(a.y, b.y, 0.56), approach),
          value: ev.value,
          radius: a.fromDualR ?? (a.fromMachine ? MACHINE_ORB_R : ORB_R),
          scale: lerp(1, 0.5, fade),
          opacity: 1 - fade,
          headings: null,
          momentumStreak: prevStreakByOrbId.get(ev.orbId),
        });
      }
    });

    // Ensure overpass orbs always paint above underpass orbs during flow!
    for (const mo of movingOrbs) {
      if (mo.layer !== "overpass") orbs.push(mo);
    }
    for (const mo of movingOrbs) {
      if (mo.layer === "overpass") orbs.push(mo);
    }

    for (const ref of prevMap.values()) {
      if (!ref.state.orb && !ref.state.secondaryOrb) continue;
      const rk = cellKey(ref.x, ref.y);
      if (flowClashCells.has(rk)) {
        const isLaneClash = laneFlowClashCells.has(rk);
        if (!isLaneClash && rawT >= 0.68) continue;
        pushRefOrbs(orbs, ref, "st", {
          opacity: 1,
          skipIds: movedOrbIds,
          scaleForId: (id) => (!isLaneClash || !survivingClashLaneOrbIds.has(id) ? clashOrbScale : 1),
          opacityForId: (id, defOp) => {
            if (isLaneClash && survivingClashLaneOrbIds.has(id)) return defOp;
            return rawT >= 0.68 ? 0 : defOp * clashOrbOpacity;
          },
        });
        continue;
      }
      pushRefOrbs(orbs, ref, "st", {
        opacity: 1,
        skipIds: movedOrbIds,
        streakForId:
          !hasMachinePhase && rawT >= 0.74
            ? (id, defStreak) => {
                const nextS = nextStreakByOrbId.get(id);
                return nextS && nextS > 0 ? nextS : defStreak && prevStreakByOrbId.has(id) ? undefined : defStreak;
              }
            : undefined,
      });
    }

    return orbs;
  }

  // =========================================================================
  // PHASES 2..6: SHIELDS → OFFENSE_PLAYER → OFFENSE_RIVAL → MACHINE → SHIFT
  // =========================================================================
  const producedIds = new Set<number>();
  const producedSourceById = new Map<number, "producer" | "resonator" | "retaliation" | "overflow">();
  const accumReleaseById = new Map<number, string>();
  const accumChargeCellKeys = new Set<string>();
  const shieldSinkCellKeys = new Set<string>();
  const offenseSinkCellKeys = new Set<string>();
  const manaSinkCellKeys = new Set<string>();
  const combineOrbIds = new Set<number>();
  const portalWarps: Array<{
    id: number;
    value: number;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    idx: number;
  }> = [];
  const wrapperEchoAnims: Array<{
    id: number;
    value: number;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    idx: number;
  }> = [];
  const portalWarpOrbIds = new Set<number>();
  const transformByOrbId = new Map<number, { fromValue: number; toValue: number; momentumStreak?: number }>();

  anim.events.forEach((ev, idx) => {
    if (ev.type === "produce" && ev.side === side) {
      producedIds.add(ev.orbId);
      producedSourceById.set(ev.orbId, ev.source ?? "producer");
    } else if (ev.type === "accumulate_charge" && ev.side === side) {
      accumChargeCellKeys.add(cellKey(ev.x, ev.y));
    } else if (ev.type === "accumulate_release" && ev.side === side) {
      accumReleaseById.set(ev.orbId, cellKey(ev.x, ev.y));
    } else if (ev.type === "transform" && ev.side === side) {
      transformByOrbId.set(ev.orbId, {
        fromValue: ev.fromValue,
        toValue: ev.toValue,
        momentumStreak: ev.momentumStreak,
      });
    } else if (ev.type === "harmonic_resonate" && ev.side === side) {
      for (const cell of ev.cells) {
        transformByOrbId.set(cell.orbId, { fromValue: cell.fromValue, toValue: cell.toValue });
      }
    } else if (ev.type === "shuttle_slide" && ev.side === side) {
      transformByOrbId.set(ev.orbId, { fromValue: ev.fromValue, toValue: ev.toValue });
    } else if (ev.type === "combine" && ev.side === side) {
      combineOrbIds.add(ev.orbId);
    } else if (ev.type === "portal_warp" && ev.side === side) {
      portalWarpOrbIds.add(ev.orbId);
      portalWarps.push({
        id: ev.orbId,
        value: ev.value,
        fromX: ev.fromX,
        fromY: ev.fromY,
        toX: ev.toX,
        toY: ev.toY,
        idx,
      });
    } else if (ev.type === "wrapper_echo" && ev.side === side) {
      portalWarpOrbIds.add(ev.orbId);
      wrapperEchoAnims.push({
        id: ev.orbId,
        value: ev.value,
        fromX: ev.fromX,
        fromY: ev.fromY,
        toX: ev.toX,
        toY: ev.toY,
        idx,
      });
    } else if (ev.type === "mana_gain" && ev.side === side) {
      manaSinkCellKeys.add(cellKey(ev.x, ev.y));
    } else if (ev.type === "shield" && ev.side === side) {
      shieldSinkCellKeys.add(cellKey(ev.x, ev.y));
    } else if (ev.type === "damage" && ev.sourceSide === side) {
      offenseSinkCellKeys.add(cellKey(ev.x, ev.y));
    } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && !ev.reflected && ev.sourceSide === side) {
      offenseSinkCellKeys.add(cellKey(ev.fromX, ev.fromY));
    } else if (
      (ev.type === "beam_reflect" || ev.type === "siphon_tap" || ev.type === "siphon_miss") &&
      ev.sourceSide === side
    ) {
      offenseSinkCellKeys.add(cellKey(ev.fromX, ev.fromY));
    }
  });

  const inMachine = anim.phase === "machine";
  const hasMachinePhase = phaseIncluded(anim, "machine");
  const machineStarted = phaseReached(anim, "machine");
  const machineFinished = phasePassed(anim, "machine");
  const machineT = inMachine ? clamp01(anim.phaseProgress) : machineStarted ? 1 : 0;
  const { prevStreakByOrbId, coastingOrbIds } = momentumTickMeta();

  // Hide newly produced / capacitor-released orbs until `machine` beat begins;
  // hide portal-warped orbs from normal `portal_out` until `machine` finishes so our vortex anim owns them!
  // Also hide Siphon-delivered stolen orbs until their tractor pull-back finishes!
  const skipBeforeMachine = new Set<number>();
  if (!machineStarted) {
    for (const id of producedIds) skipBeforeMachine.add(id);
    for (const id of accumReleaseById.keys()) skipBeforeMachine.add(id);
  }
  if (!machineFinished) {
    for (const id of portalWarpOrbIds) skipBeforeMachine.add(id);
  }
  const activeSiphonDeliveries: Array<{
    ev: Extract<TickEvent, { type: "siphon_tap" }>;
    idx: number;
    orbId: number | null;
  }> = [];
  const activeSiphonVictims: Array<{
    ev: Extract<TickEvent, { type: "siphon_tap" }>;
    idx: number;
  }> = [];
  anim.events.forEach((ev, idx) => {
    if (ev.type !== "siphon_tap") return;
    if (ev.receiverSide === side) {
      const rRef = cellMap.get(cellKey(ev.receiverX, ev.receiverY));
      const deliveredId = rRef?.state.orb?.id ?? null;
      if (!offensePhasePassed(anim, ev.sourceSide)) {
        if (deliveredId !== null) skipBeforeMachine.add(deliveredId);
        activeSiphonDeliveries.push({ ev, idx, orbId: deliveredId });
      }
    }
    if (ev.targetSide === side && !offensePhasePassed(anim, ev.sourceSide)) {
      activeSiphonVictims.push({ ev, idx });
    }
  });

  const producedLocalT = (id: number): number => {
    const src = producedSourceById.get(id);
    if (src === "retaliation" || src === "overflow") {
      // Condense right as the causal counter-arc / shield siphon arrives at the core!
      return clamp01((machineT - 0.34) / 0.58);
    }
    if (src === "resonator") {
      // Materialize as dual wing induction pulses converge in the center core!
      return clamp01((machineT - 0.28) / 0.62);
    }
    return clamp01(machineT / 0.75);
  };

  const radiusForId = (id: number, defaultR: number): number => {
    if (producedIds.has(id) && inMachine) {
      const pt = producedLocalT(id);
      if (pt <= 0) return 0.1;
      return lerp(5, MACHINE_ORB_R, easeOutBack(pt, 1.9));
    }
    const relCell = accumReleaseById.get(id);
    if (relCell !== undefined && inMachine) {
      const relT = accumChargeCellKeys.has(relCell) ? clamp01((machineT - 0.25) / 0.75) : machineT;
      if (relT <= 0) return 0.1;
      return lerp(5, MACHINE_ORB_R, easeOutBack(clamp01(relT / 0.78), 2.1));
    }
    return defaultR;
  };

  const scaleForId = (id: number): number => {
    if (combineOrbIds.has(id) && inMachine) {
      if (machineT < 0.32) return lerp(0.76, 1.34, easeOutCubic(machineT / 0.32));
      return lerp(1.34, 1, easeOutCubic(clamp01((machineT - 0.32) / 0.68)));
    }
    if (transformByOrbId.has(id) && inMachine) {
      if (machineT < 0.22) return lerp(1, 0.88, easeOutCubic(machineT / 0.22));
      return lerp(1.3, 1, easeOutCubic(clamp01((machineT - 0.22) / 0.78)));
    }
    if (coastingOrbIds.has(id) && inMachine && machineT >= 0.18 && machineT <= 0.5) {
      // Subtle tactile settle dip when Momentum steps down a notch (»3→»2 or »2→»1)
      const settleT = clamp01((machineT - 0.18) / 0.32);
      return 1 - 0.055 * Math.sin(settleT * Math.PI);
    }
    return 1;
  };

  const valueForId = (id: number, defaultVal: number): number => {
    const tr = transformByOrbId.get(id);
    if (!tr) return defaultVal;
    if (!machineStarted || (inMachine && machineT < 0.22)) return tr.fromValue;
    return tr.toValue;
  };

  const streakForId = (id: number, defaultStreak: number | undefined): number | undefined => {
    const tr = transformByOrbId.get(id);
    if (tr?.momentumStreak != null) {
      if (!machineStarted || (inMachine && machineT < 0.22)) {
        return tr.momentumStreak > 1 ? tr.momentumStreak - 1 : undefined;
      }
      return tr.momentumStreak;
    }
    // Keep carried prevStreak until tile resolves at machineT = 0.22 (zero jump-cut on coast/expire!)
    if (hasMachinePhase && (!machineStarted || (inMachine && machineT < 0.22))) {
      const prev = prevStreakByOrbId.get(id);
      if (prev && prev > 0) return prev;
    }
    return defaultStreak;
  };

  const opacityForId = (id: number, defaultOp: number): number => {
    if (producedIds.has(id) && inMachine) {
      const pt = producedLocalT(id);
      if (pt <= 0) return 0;
      return defaultOp * clamp01(pt / 0.24);
    }
    const relCell = accumReleaseById.get(id);
    if (relCell !== undefined && inMachine) {
      const relT = accumChargeCellKeys.has(relCell) ? clamp01((machineT - 0.25) / 0.75) : machineT;
      return defaultOp * clamp01(relT / 0.22);
    }
    return defaultOp;
  };

  const excludeShiftCells = anim.phase === "shift" ? shiftTouchedCellKeys() : null;
  const shiftOrbDim = anim.phase === "shift" ? shiftSpotlightDim() : 1;
  const orbs: RenderOrb[] = [];
  for (const ref of cellMap.values()) {
    if (!ref.state.orb && !ref.state.secondaryOrb) continue;
    const k = cellKey(ref.x, ref.y);
    if (excludeShiftCells?.has(k)) continue;
    pushRefOrbs(orbs, ref, "nx", {
      opacity: cellDimOpacity(k) * shiftOrbDim,
      skipIds: skipBeforeMachine,
      radiusForId,
      scaleForId,
      valueForId,
      streakForId,
      opacityForId,
    });
  }

  // Chambered / diving orbs consumed by Shield Sinks (`shields`), Damage/Cryo Sinks (`offense_*`), and Capacitors (`machine`)
  const sinkBreechDive = (
    t: number,
  ): { radius: number; opacity: number } | null => {
    const diveT = clamp01(t / 0.48);
    if (diveT >= 1) return null;
    // r: 15.5 -> 9 -> 0 as orb dives deep into breech!
    const radius =
      diveT < 0.45
        ? lerp(MACHINE_ORB_R, 9, easeOutCubic(diveT / 0.45))
        : lerp(9, 0.5, easeInOutQuad((diveT - 0.45) / 0.55));
    const opacity = diveT < 0.65 ? 1 : clamp01((1 - diveT) / 0.35);
    return { radius, opacity };
  };

  const offT = offensePhaseProgress(anim, side);
  const offStarted = offensePhaseReached(anim, side);

  const pushSinkChamberOrb = (
    destKey: string,
    x: number,
    y: number,
    orbId: number,
    value: number,
    tagKey: string,
  ): boolean => {
    const c = cellCenter(x, y);
    const dimOp = cellDimOpacity(destKey);
    const carriedStreak = prevStreakByOrbId.get(orbId);

    // 1. Shield Sink breech consumption during `shields` phase
    if (shieldSinkCellKeys.has(destKey)) {
      if (anim.phase === "shields") {
        const dive = sinkBreechDive(anim.phaseProgress);
        if (dive) {
          orbs.push({
            key: `sh-dive-${tagKey}`,
            cellKeyStr: destKey,
            x: c.x,
            y: c.y,
            value,
            radius: dive.radius,
            scale: 1,
            opacity: dive.opacity * dimOp,
            headings: null,
            momentumStreak: carriedStreak,
          });
        }
      }
      return true;
    }

    // 2. Damage / Cryo / Siphon Sink breech: waits visibly chambered until side's offense beat, then dives in!
    if (offenseSinkCellKeys.has(destKey)) {
      if (!offStarted) {
        orbs.push({
          key: `off-wait-${tagKey}`,
          cellKeyStr: destKey,
          x: c.x,
          y: c.y,
          value,
          radius: MACHINE_ORB_R,
          scale: 1,
          opacity: dimOp,
          headings: null,
          momentumStreak: carriedStreak,
        });
      } else if (offT >= 0) {
        const dive = sinkBreechDive(offT);
        if (dive) {
          orbs.push({
            key: `off-dive-${tagKey}`,
            cellKeyStr: destKey,
            x: c.x,
            y: c.y,
            value,
            radius: dive.radius,
            scale: 1,
            opacity: dive.opacity * dimOp,
            headings: null,
            momentumStreak: carriedStreak,
          });
        }
      }
      return true;
    }

    // 3. Dynamo (mana_sink) breech consumption during manaGainPhase!
    if (manaSinkCellKeys.has(destKey)) {
      const mgPhase = manaGainPhase(anim);
      if (!phaseReached(anim, mgPhase)) {
        orbs.push({
          key: `mn-wait-${tagKey}`,
          cellKeyStr: destKey,
          x: c.x,
          y: c.y,
          value,
          radius: MACHINE_ORB_R,
          scale: 1,
          opacity: dimOp,
          headings: null,
          momentumStreak: carriedStreak,
        });
      } else if (anim.phase === mgPhase) {
        const dive = sinkBreechDive(anim.phaseProgress);
        if (dive) {
          orbs.push({
            key: `mn-dive-${tagKey}`,
            cellKeyStr: destKey,
            x: c.x,
            y: c.y,
            value,
            radius: dive.radius,
            scale: 1,
            opacity: dive.opacity * dimOp,
            headings: null,
            momentumStreak: carriedStreak,
          });
        }
      }
      return true;
    }

    return false;
  };

  const freshSinkMoveKeys = new Set<string>();
  anim.events.forEach((ev, idx) => {
    if (ev.type !== "orb_move" || ev.side !== side) return;
    const destKey = cellKey(ev.toX, ev.toY);

    if (pushSinkChamberOrb(destKey, ev.toX, ev.toY, ev.orbId, ev.value, `${ev.orbId}-${idx}`)) {
      freshSinkMoveKeys.add(destKey);
      return;
    }

    // 4. Capacitor absorption: waits in chamber until `machine` beat, then drains into reservoir!
    if (accumChargeCellKeys.has(destKey)) {
      const c = cellCenter(ev.toX, ev.toY);
      const dimOp = cellDimOpacity(destKey);
      const carriedStreak = prevStreakByOrbId.get(ev.orbId);
      if (!machineStarted) {
        orbs.push({
          key: `ac-wait-${ev.orbId}-${idx}`,
          cellKeyStr: destKey,
          x: c.x,
          y: c.y,
          value: ev.value,
          radius: MACHINE_ORB_R,
          scale: 1,
          opacity: dimOp,
          headings: null,
          momentumStreak: carriedStreak,
        });
      } else if (inMachine) {
        const drainT = clamp01(machineT / 0.48);
        if (drainT < 1) {
          orbs.push({
            key: `ac-drain-${ev.orbId}-${idx}`,
            cellKeyStr: destKey,
            x: c.x,
            y: c.y,
            value: ev.value,
            radius: lerp(MACHINE_ORB_R, 4, easeOutCubic(drainT)),
            scale: 1,
            opacity: (1 - drainT) * dimOp,
            headings: null,
            momentumStreak: carriedStreak,
          });
        }
      }
    }
  });

  // Thawed held sink triggers: orbs that rested on a frozen sink and fire immediately upon thaw
  // have no `orb_move` this tick, so chamber/dive them from `prevState` cleanly.
  if (shieldSinkCellKeys.size > 0 || offenseSinkCellKeys.size > 0 || manaSinkCellKeys.size > 0) {
    const prevMap = getBoardCellMap(anim.prevState[side].board, pieceDefs);
    for (const ref of prevMap.values()) {
      if (!ref.state.orb || ref.state.frozenTurns > 0) continue;
      if (!isSinkKind(ref.cellDef.kind)) continue;
      if (ref.cellDef.kind === "siphon_sink" && !ref.state.heldSinkTrigger) continue;
      const k = cellKey(ref.x, ref.y);
      if (freshSinkMoveKeys.has(k)) continue;
      pushSinkChamberOrb(k, ref.x, ref.y, ref.state.orb.id, ref.state.orb.value, `thaw-${ref.state.orb.id}`);
    }
  }

  // 5. Portal Warp orb vortex: shrinks into portal_in [0..0.44], expands out of portal_out [0.52..1.0]!
  if (!machineFinished && portalWarps.length > 0) {
    for (const pw of portalWarps) {
      const fromC = cellCenter(pw.fromX, pw.fromY);
      const toC = cellCenter(pw.toX, pw.toY);
      const fromKey = cellKey(pw.fromX, pw.fromY);
      const toKey = cellKey(pw.toX, pw.toY);
      if (!machineStarted) {
        orbs.push({
          key: `pw-wait-${pw.id}-${pw.idx}`,
          cellKeyStr: fromKey,
          x: fromC.x,
          y: fromC.y,
          value: pw.value,
          radius: MACHINE_ORB_R,
          scale: 1,
          opacity: cellDimOpacity(fromKey),
          headings: null,
          momentumStreak: prevStreakByOrbId.get(pw.id),
        });
      } else if (inMachine) {
        if (machineT < 0.44) {
          const shrinkT = easeInOutQuad(clamp01(machineT / 0.44));
          orbs.push({
            key: `pw-in-${pw.id}-${pw.idx}`,
            cellKeyStr: fromKey,
            x: fromC.x,
            y: fromC.y,
            value: pw.value,
            radius: MACHINE_ORB_R,
            scale: lerp(1, 0.2, shrinkT),
            opacity: lerp(1, 0.2, clamp01((machineT - 0.26) / 0.18)) * cellDimOpacity(fromKey),
            headings: null,
            momentumStreak: prevStreakByOrbId.get(pw.id),
          });
        } else if (machineT >= 0.52) {
          // Check whether orb survived at exit (no clash)
          const exitRef = cellMap.get(toKey);
          if (exitRef?.state.orb?.id === pw.id) {
            const growT = clamp01((machineT - 0.52) / 0.48);
            orbs.push({
              key: `pw-out-${pw.id}-${pw.idx}`,
              cellKeyStr: toKey,
              x: toC.x,
              y: toC.y,
              value: pw.value,
              radius: MACHINE_ORB_R,
              scale: lerp(0.2, 1, easeOutBack(growT, 1.5)),
              opacity: clamp01(growT / 0.22) * cellDimOpacity(toKey),
              headings: null,
              momentumStreak: exitRef.state.orb.momentumStreak,
            });
          }
        }
      }
    }
  }

  // 5b. Echo Frame Jump-Back Arc: orb visibly hops from Exit → +IN; if a fresh orb also
  //     arrived at +IN during `flow`, keep that fresh orb visibly seated in +IN until the
  //     hopping orb touches down at machineT = 0.80, then bloom into the merged sum (ZERO jump cut!).
  if (!machineFinished && wrapperEchoAnims.length > 0) {
    for (const we of wrapperEchoAnims) {
      const fromC = cellCenter(we.fromX, we.fromY);
      const toC = cellCenter(we.toX, we.toY);
      const fromKey = cellKey(we.fromX, we.fromY);
      const toKey = cellKey(we.toX, we.toY);
      // Check whether a fresh orb moved into +IN during this tick's `flow` phase and merged here
      const freshMove = anim.events.find(
        (ev): ev is Extract<TickEvent, { type: "orb_move" }> =>
          ev.type === "orb_move" && ev.side === side && ev.toX === we.toX && ev.toY === we.toY,
      );
      const mergeEv = anim.events.find(
        (ev): ev is Extract<TickEvent, { type: "combine" }> =>
          ev.type === "combine" && ev.side === side && ev.x === we.toX && ev.y === we.toY && ev.orbId === we.id,
      );

      const echoPrevStreak = prevStreakByOrbId.get(we.id);
      const echoLandingRef = cellMap.get(toKey);
      const echoNextStreak =
        echoLandingRef?.state.orb?.id === we.id ? echoLandingRef.state.orb.momentumStreak : undefined;

      if (!machineStarted) {
        // Echo orb waits visibly in Exit cap
        orbs.push({
          key: `we-wait-${we.id}-${we.idx}`,
          cellKeyStr: fromKey,
          x: fromC.x,
          y: fromC.y,
          value: we.value,
          radius: MACHINE_ORB_R,
          scale: 1,
          opacity: cellDimOpacity(fromKey),
          headings: null,
          momentumStreak: echoPrevStreak,
        });
        // Fresh orb stays visibly seated in +IN (no premature disappearance!)
        if (freshMove) {
          orbs.push({
            key: `we-fresh-wait-${freshMove.orbId}-${we.idx}`,
            cellKeyStr: toKey,
            x: toC.x,
            y: toC.y,
            value: freshMove.value,
            radius: MACHINE_ORB_R,
            scale: 1,
            opacity: cellDimOpacity(toKey),
            headings: null,
            momentumStreak: prevStreakByOrbId.get(freshMove.orbId),
          });
        }
      } else if (inMachine) {
        const hopEnd = mergeEv ? 0.78 : 1.0;
        if (machineT < hopEnd) {
          // Keep fresh orb seated in +IN until touchdown, smoothly folding in right as the hopper lands
          if (freshMove) {
            const absorbT = clamp01((machineT - (hopEnd - 0.16)) / 0.16);
            orbs.push({
              key: `we-fresh-hold-${freshMove.orbId}-${we.idx}`,
              cellKeyStr: toKey,
              x: toC.x,
              y: toC.y,
              value: freshMove.value,
              radius: MACHINE_ORB_R,
              scale: lerp(1, 0.55, easeInOutQuad(absorbT)),
              opacity: (1 - absorbT) * cellDimOpacity(toKey),
              headings: null,
              momentumStreak: prevStreakByOrbId.get(freshMove.orbId),
            });
          }
          // Tight crisp hop right over the middle tile
          const dx = fromC.x - toC.x;
          const dy = fromC.y - toC.y;
          const dist = Math.hypot(dx, dy) || 1;
          const nx = dy / dist;
          const ny = -dx / dist;
          const ctrlX = (fromC.x + toC.x) / 2 + nx * 46;
          const ctrlY = (fromC.y + toC.y) / 2 + ny * 46;
          const u = easeInOutQuad(clamp01(machineT / hopEnd));
          const inv = 1 - u;
          const arcX = inv * inv * fromC.x + 2 * inv * u * ctrlX + u * u * toC.x;
          const arcY = inv * inv * fromC.y + 2 * inv * u * ctrlY + u * u * toC.y;
          const tanX = 2 * inv * (ctrlX - fromC.x) + 2 * u * (toC.x - ctrlX);
          const tanY = 2 * inv * (ctrlY - fromC.y) + 2 * u * (toC.y - ctrlY);
          const hopAngleDeg = Math.hypot(tanX, tanY) > 0.5 ? (Math.atan2(tanY, tanX) * 180) / Math.PI : undefined;
          const hopWakeAlpha = Math.sin(u * Math.PI);
          const hopScale = 1 + 0.18 * Math.sin(Math.PI * u);
          const survived = echoLandingRef?.state.orb?.id === we.id;
          const op = survived ? 1 : 1 - clamp01((machineT - 0.78) / 0.22);
          const hopStreak = !mergeEv && u >= 0.86 ? echoNextStreak : echoPrevStreak;
          orbs.push({
            key: `we-hop-${we.id}-${we.idx}`,
            cellKeyStr: u < 0.5 ? fromKey : toKey,
            x: arcX,
            y: arcY,
            value: we.value,
            radius: MACHINE_ORB_R,
            scale: hopScale,
            opacity: op * Math.max(cellDimOpacity(fromKey), cellDimOpacity(toKey)),
            headings: null,
            momentumStreak: hopStreak,
            motionAngleDeg: hopAngleDeg,
            motionWakeAlpha: hopWakeAlpha,
          });
        } else if (mergeEv) {
          // Touchdown! Bloom smoothly into the single merged orb with the summed value!
          const popT = clamp01((machineT - hopEnd) / (1 - hopEnd));
          orbs.push({
            key: `we-merged-${we.id}-${we.idx}`,
            cellKeyStr: toKey,
            x: toC.x,
            y: toC.y,
            value: mergeEv.outputValue,
            radius: MACHINE_ORB_R,
            scale: lerp(1.3, 1, easeOutCubic(popT)),
            opacity: cellDimOpacity(toKey),
            headings: null,
          });
        }
      }
    }
  }

  // 6. Siphon Victim Pull-Out & Receiver Pull-In along the column tractor beam!
  if (activeSiphonVictims.length > 0 || activeSiphonDeliveries.length > 0) {
    const edgeY = side === "player" ? 0 : boardSvgHeight(anim.nextState[side].board.height);

    // 6a. Victim orb: stays visibly seated until tractor beam locks on, then pulls smoothly to board edge!
    for (const { ev, idx } of activeSiphonVictims) {
      const srcOffT = offensePhaseProgress(anim, ev.sourceSide);
      const srcReached = offensePhaseReached(anim, ev.sourceSide);
      const pullStart = ev.reflected
        ? BEAM_TIMING.reflectedSiphonTap.orbPullStart
        : BEAM_TIMING.normalSiphon.orbPullStart;
      const pullEnd = ev.reflected
        ? BEAM_TIMING.reflectedSiphonTap.orbPullEnd
        : BEAM_TIMING.normalSiphon.orbPullEnd;
      const c = cellCenter(ev.targetX, ev.targetY);
      const tk = cellKey(ev.targetX, ev.targetY);
      const ref = cellMap.get(tk);
      const baseR = ref && isMachineTile(ref.cellDef.kind) ? MACHINE_ORB_R : ORB_R;

      if (!srcReached || (srcOffT >= 0 && srcOffT < pullStart)) {
        orbs.push({
          key: `sph-vic-hold-${idx}`,
          cellKeyStr: tk,
          x: c.x,
          y: c.y,
          value: ev.value,
          radius: baseR,
          scale: 1,
          opacity: cellDimOpacity(tk),
          headings: null,
        });
      } else if (srcOffT >= pullStart && srcOffT <= pullEnd) {
        const u = clamp01((srcOffT - pullStart) / (pullEnd - pullStart));
        const eased = easeInOutQuad(u);
        const fade = u > 0.86 ? clamp01((1 - u) / 0.14) : 1;
        const liftPop = u < 0.18 ? lerp(1, 1.12, u / 0.18) : lerp(1.12, 0.86, (u - 0.18) / 0.82);
        orbs.push({
          key: `sph-vic-pull-${idx}`,
          cellKeyStr: tk,
          x: c.x,
          y: lerp(c.y, edgeY, eased),
          value: ev.value,
          radius: baseR,
          scale: liftPop,
          opacity: fade * cellDimOpacity(tk),
          headings: null,
        });
      }
    }

    // 6b. Receiver orb: glides smoothly from board edge into Siphon / Reflector bay, then settles with a crisp pop!
    for (const { ev, idx, orbId } of activeSiphonDeliveries) {
      if (orbId === null) continue;
      const srcOffT = offensePhaseProgress(anim, ev.sourceSide);
      if (srcOffT < 0) continue;
      const arriveStart = ev.reflected
        ? BEAM_TIMING.reflectedSiphonTap.orbArriveStart
        : BEAM_TIMING.normalSiphon.orbArriveStart;
      const arriveEnd = ev.reflected
        ? BEAM_TIMING.reflectedSiphonTap.orbArriveEnd
        : BEAM_TIMING.normalSiphon.orbArriveEnd;
      if (srcOffT < arriveStart) continue;
      const c = cellCenter(ev.receiverX, ev.receiverY);
      const rk = cellKey(ev.receiverX, ev.receiverY);
      if (srcOffT < arriveEnd) {
        const u = clamp01((srcOffT - arriveStart) / (arriveEnd - arriveStart));
        const eased = easeOutCubic(u);
        orbs.push({
          key: `sph-rcv-in-${idx}`,
          cellKeyStr: rk,
          x: c.x,
          y: lerp(edgeY, c.y, eased),
          value: ev.value,
          radius: MACHINE_ORB_R,
          scale: lerp(0.86, 1.08, eased),
          opacity: clamp01(u / 0.16) * cellDimOpacity(rk),
          headings: null,
        });
      } else {
        const settleT = clamp01((srcOffT - arriveEnd) / Math.max(0.02, 1 - arriveEnd));
        orbs.push({
          key: `sph-rcv-settle-${idx}`,
          cellKeyStr: rk,
          x: c.x,
          y: c.y,
          value: ev.value,
          radius: MACHINE_ORB_R,
          scale: lerp(1.14, 1, easeOutCubic(settleT)),
          opacity: cellDimOpacity(rk),
          headings: null,
        });
      }
    }
  }

  return orbs;
}
