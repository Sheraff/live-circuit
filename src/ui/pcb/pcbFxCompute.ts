import {
  cellKey,
  DIRECTIONS,
  DIR_DELTA,
  getAdderConfig,
  getFootprint,
  getMultiplierConfig,
  getPieceCells,
  getPortalChannel,
  getResonatorWings,
} from "../../engine/geometry";
import { getBoardCellMap } from "../../engine/simulation";
import type { BoardCellRef } from "../../engine/simulation";
import type { PieceDefs, TickEvent } from "../../engine/types";
import {
  BOARD_PAD,
  buildCausalArcPath,
  buildPortalArcPath,
  CELL_SIZE,
  cellBorderPoint,
  cellCenter,
  clamp01,
  columnCenterX,
  easeOutCubic,
  PALETTE,
} from "../svgHelpers";
import type { Point } from "../svgHelpers";
import { isOffensePhaseFor, offensePhaseProgress, phaseIncluded } from "../uiTypes";
import type { PcbBoardProps, TickAnimationState } from "../uiTypes";
import { formatClashCallout, formatClashForecastLabel, manaGainPhase } from "./pcbTypes";
import type {
  BeatFxItem,
  CausalBeamFxItem,
  ClashBurstItem,
  CryoHitTarget,
  FloatingCallout,
  FlowSplitFxItem,
  ForecastBeamItem,
  ForecastClashCell,
  ImpactFxItem,
  IncomingDamageFxItem,
  MomentumTickMeta,
  PortalTetherItem,
  ReactiveArcFxItem,
  ResonatorWaveFxItem,
} from "./pcbTypes";

export function computePortalTethers(params: {
  anim: TickAnimationState | null;
  side: "player" | "enemy";
  cellMap: () => ReadonlyMap<string, BoardCellRef>;
  hiddenInstanceId: string | null | undefined;
  hoveredInstanceId: string | null | undefined;
  hoveredCell: { x: number; y: number } | null | undefined;
  ghostFootprint: PcbBoardProps["ghostFootprint"];
  pieceDefs: PieceDefs;
}): PortalTetherItem[] {
  const { anim, side, cellMap, hiddenInstanceId: hiddenId, hoveredInstanceId: hoveredId, hoveredCell, ghostFootprint: ghost, pieceDefs } = params;
  const out: PortalTetherItem[] = [];
  const map = cellMap();

  // Track actively warping pairs during `machine` beat so we don't duplicate an idle arc beneath them
  const warpedPairKeys = new Set<string>();
  if (anim && anim.phase === "machine") {
    const mt = clamp01(anim.phaseProgress);
    anim.events.forEach((ev, idx) => {
      if (ev.type === "portal_warp" && ev.side === side) {
        const from = cellCenter(ev.fromX, ev.fromY);
        const to = cellCenter(ev.toX, ev.toY);
        const arc = buildPortalArcPath(from, to);
        warpedPairKeys.add(`${ev.fromX},${ev.fromY}->${ev.toX},${ev.toY}`);
        out.push({
          id: `pt-warp-${idx}`,
          from,
          to,
          ...arc,
          mode: "warp",
          warpT: mt,
        });
      }
    });
  }

  // Collect all channels on the board (+ valid ghost placement when idle) for subtle persistent links
  // and bright hover/ghost links, supporting multi-entrance funnel fan-in to one exit.
  const activeChannels = new Set<number>();
  const ghostPortals: Array<{ kind: "portal_in" | "portal_out"; x: number; y: number; channel: number }> = [];

  if (!anim) {
    if (hoveredId) {
      for (const ref of map.values()) {
        if (ref.piece.instanceId === hoveredId && (ref.cellDef.kind === "portal_in" || ref.cellDef.kind === "portal_out")) {
          activeChannels.add(getPortalChannel(ref.cellDef));
        }
      }
    }
    if (hoveredCell) {
      const href = map.get(cellKey(hoveredCell.x, hoveredCell.y));
      if (href && (href.cellDef.kind === "portal_in" || href.cellDef.kind === "portal_out")) {
        activeChannels.add(getPortalChannel(href.cellDef));
      }
    }
    if (ghost && ghost.valid) {
      const def = pieceDefs[ghost.defId];
      if (def) {
        for (const c of getFootprint(def, ghost.x, ghost.y, ghost.rotation, Boolean(ghost.flipped))) {
          if (c.cellDef.kind === "portal_in" || c.cellDef.kind === "portal_out") {
            const ch = getPortalChannel(c.cellDef);
            activeChannels.add(ch);
            ghostPortals.push({ kind: c.cellDef.kind, x: c.x, y: c.y, channel: ch });
          }
        }
      }
    }
  }

  const channelEntries = new Map<
    number,
    { ins: Array<{ x: number; y: number; pt: Point }>; outs: Array<{ x: number; y: number; pt: Point }> }
  >();
  const getChannelBucket = (ch: number) => {
    let bucket = channelEntries.get(ch);
    if (!bucket) {
      bucket = { ins: [], outs: [] };
      channelEntries.set(ch, bucket);
    }
    return bucket;
  };

  for (const ref of map.values()) {
    if (ref.piece.instanceId === hiddenId) continue;
    if (ref.cellDef.kind === "portal_in") {
      getChannelBucket(getPortalChannel(ref.cellDef)).ins.push({ x: ref.x, y: ref.y, pt: cellCenter(ref.x, ref.y) });
    } else if (ref.cellDef.kind === "portal_out") {
      getChannelBucket(getPortalChannel(ref.cellDef)).outs.push({ x: ref.x, y: ref.y, pt: cellCenter(ref.x, ref.y) });
    }
  }
  for (const gp of ghostPortals) {
    const bucket = getChannelBucket(gp.channel);
    if (gp.kind === "portal_in") bucket.ins.push({ x: gp.x, y: gp.y, pt: cellCenter(gp.x, gp.y) });
    else bucket.outs.push({ x: gp.x, y: gp.y, pt: cellCenter(gp.x, gp.y) });
  }

  for (const [ch, bucket] of channelEntries) {
    const primaryExit = bucket.outs[0];
    if (!primaryExit || bucket.ins.length === 0) continue;
    const isHighlighted = !anim && activeChannels.has(ch);
    bucket.ins.forEach((pIn) => {
      const pairKey = `${pIn.x},${pIn.y}->${primaryExit.x},${primaryExit.y}`;
      if (warpedPairKeys.has(pairKey)) return;
      const arc = buildPortalArcPath(pIn.pt, primaryExit.pt);
      out.push({
        id: `pt-link-${ch}-${pairKey}`,
        from: pIn.pt,
        to: primaryExit.pt,
        ...arc,
        mode: isHighlighted ? "hover" : "idle",
        warpT: 0,
      });
    });
  }

  return out;
}

export function computeFlowSplitFx(anim: TickAnimationState | null, side: "player" | "enemy"): FlowSplitFxItem[] {
  if (!anim || anim.phase !== "flow") return [];
  const rawT = clamp01(anim.phaseProgress);
  if (rawT < 0.24 || rawT > 0.95) return [];
  const t = clamp01((rawT - 0.24) / 0.71);
  const items: FlowSplitFxItem[] = [];
  anim.events.forEach((ev, idx) => {
    if (ev.type === "split" && ev.side === side) {
      const c = cellCenter(ev.x, ev.y);
      items.push({
        id: `fl-sp-${idx}`,
        x: c.x,
        y: c.y,
        primaryDir: ev.primaryDir,
        secondaryDir: ev.secondaryDir,
        t,
      });
    }
  });
  return items;
}

export function computeBeatFxItems(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
  map: ReadonlyMap<string, BoardCellRef>,
  momentumTickMeta: () => MomentumTickMeta,
): BeatFxItem[] {
  if (!anim) return [];
  const items: BeatFxItem[] = [];

  if (anim.phase === "flow") {
    // Sync Gate hydraulic latch release twin launch brackets & forward speed-streaks [0.0..0.78]
    if (anim.phaseProgress <= 0.78) {
      const st = clamp01(anim.phaseProgress / 0.78);
      anim.events.forEach((ev, idx) => {
        if (ev.type === "sync_release" && ev.side === side) {
          ev.cells.forEach((cell, ci) => {
            const c = cellCenter(cell.x, cell.y);
            const ref = map.get(cellKey(cell.x, cell.y));
            const outDir = ref ? DIRECTIONS.find((d) => ref.ports[d] === "output") : undefined;
            items.push({ id: `fx-sy-${idx}-${ci}`, kind: "sync_snap", x: c.x, y: c.y, outDir, t: st });
          });
        }
      });
    }
    // Skimmer Layer-6 brass shear blade sweep across seam between main orb & peeling '1'-orb [0.10..0.85]
    if (anim.phaseProgress >= 0.1 && anim.phaseProgress <= 0.85) {
      const skt = clamp01((anim.phaseProgress - 0.1) / 0.75);
      anim.events.forEach((ev, idx) => {
        if (ev.type === "skim" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({
            id: `fx-sk-${idx}`,
            kind: "skim_tap",
            x: c.x,
            y: c.y,
            dir: ev.skimDir,
            outDir: ev.mainDir,
            t: skt,
          });
        }
      });
    }
    // Alternator & Rotary Core mechanical toggle-arm snap sweep [0.20..0.85]
    if (anim.phaseProgress >= 0.2 && anim.phaseProgress <= 0.85) {
      const at = clamp01((anim.phaseProgress - 0.2) / 0.65);
      anim.events.forEach((ev, idx) => {
        if (ev.type === "alt_flip" && ev.side === side) {
          const c = cellCenter(ev.x, ev.y);
          items.push({
            id: `fx-alt-${idx}`,
            kind: "alt_snap",
            x: c.x,
            y: c.y,
            fromDir: ev.firedDir,
            dir: ev.nextDir,
            t: at,
          });
        }
      });
    }
    if (anim.phaseProgress >= 0.58) {
      const t = clamp01((anim.phaseProgress - 0.58) / 0.42);
      anim.events.forEach((ev, idx) => {
        if (ev.type === "orb_spill" && ev.side === side) {
          const edge = cellBorderPoint(ev.fromX, ev.fromY, ev.dir);
          items.push({ id: `fx-sp-${idx}`, kind: "spill", x: edge.x, y: edge.y, dir: ev.dir, t });
        } else if (ev.type === "orb_blocked" && ev.side === side) {
          const c = cellCenter(ev.toX, ev.toY);
          items.push({ id: `fx-bl-${idx}`, kind: "blocked", x: c.x, y: c.y, t });
        }
      });
    }
    // If this tick has no `machine` beat (pure flow/coasting tick), play Momentum coast/expire feedback right on landing!
    if (!phaseIncluded(anim, "machine") && anim.phaseProgress >= 0.68) {
      const dt = clamp01((anim.phaseProgress - 0.68) / 0.32);
      for (const decay of momentumTickMeta().decayEvents) {
        items.push({
          id: `fx-${decay.id}`,
          kind: decay.nextStreak === 0 ? "momentum_expire" : "momentum_coast",
          x: decay.x,
          y: decay.y,
          prevStreak: decay.prevStreak,
          streak: decay.nextStreak,
          t: dt,
        });
      }
    }
  } else if (anim.phase === "shields") {
    const t = clamp01(anim.phaseProgress);
    anim.events.forEach((ev, idx) => {
      if (ev.type === "shield" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `fx-sf-sh-${idx}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.shield, t });
      }
    });
  } else if (isOffensePhaseFor(anim, side)) {
    const t = clamp01(anim.phaseProgress);
    const seenSlowSources = new Set<string>();
    anim.events.forEach((ev, idx) => {
      if (ev.type === "damage" && ev.sourceSide === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `fx-sf-dm-${idx}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.dmg, t });
      } else if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === side) {
        const srcKey = cellKey(ev.fromX, ev.fromY);
        if (!seenSlowSources.has(srcKey)) {
          seenSlowSources.add(srcKey);
          const c = cellCenter(ev.fromX, ev.fromY);
          items.push({ id: `fx-sf-sl-${srcKey}`, kind: "sink_flash", x: c.x, y: c.y, accent: PALETTE.slow, t });
        }
      }
    });
  }

  // Dynamo (mana_sink) upward teal-gold energy spark during its resolved beat
  if (anim.phase === manaGainPhase(anim)) {
    const mt = clamp01(anim.phaseProgress);
    anim.events.forEach((ev, idx) => {
      if (ev.type === "mana_gain" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({
          id: `fx-mn-${idx}`,
          kind: "mana_spark",
          x: c.x,
          y: c.y,
          accent: PALETTE.mana,
          t: mt,
        });
      }
    });
  }

  if (anim.phase === "machine") {
    const t = clamp01(anim.phaseProgress);
    anim.events.forEach((ev, idx) => {
      if (ev.type === "transform" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        const ref = map.get(cellKey(ev.x, ev.y));
        if (ev.momentumStreak != null) {
          const outDir = ref ? DIRECTIONS.find((d) => ref.ports[d] === "output") : "N";
          items.push({
            id: `fx-mom-${idx}`,
            kind: "momentum_boost",
            x: c.x,
            y: c.y,
            outDir,
            accent: PALETTE.momentum,
            streak: ev.momentumStreak,
            t,
          });
        } else if (ref?.cellDef.kind === "adder") {
          items.push({
            id: `fx-add-${idx}`,
            kind: "adder_surge",
            x: c.x,
            y: c.y,
            accent: PALETTE.adder,
            t,
          });
        } else {
          items.push({
            id: `fx-mul-${idx}`,
            kind: "multiplier_flash",
            x: c.x,
            y: c.y,
            accent: PALETTE.mult,
            t,
          });
        }
      } else if (ev.type === "combine" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        const ref = map.get(cellKey(ev.x, ev.y));
        const inputDirs = ref ? DIRECTIONS.filter((d) => ref.ports[d] === "input") : (["S", "E"] as const);
        items.push({
          id: `fx-cmb-${idx}`,
          kind: "combine",
          x: c.x,
          y: c.y,
          inputDirs,
          accent: PALETTE.combiner,
          t,
        });
      } else if (ev.type === "produce" && ev.side === side) {
        // Retaliation, Overflow, and Resonator have their own dedicated causal FX memos (ZERO generic ripple!)
        if (ev.source === "retaliation" || ev.source === "overflow" || ev.source === "resonator") {
          return;
        }
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `fx-pr-${idx}`, kind: "produce", x: c.x, y: c.y, accent: PALETTE.orb, t });
      } else if (ev.type === "accumulate_charge" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `fx-ac-${idx}`, kind: "accumulate_charge", x: c.x, y: c.y, t });
      } else if (ev.type === "accumulate_release" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `fx-ar-${idx}`, kind: "accumulate_release", x: c.x, y: c.y, t });
      }
    });

    // Momentum decay (coasting »3→»2→»1) & expiration (»1→0) feedback synchronized to tile resolution!
    for (const decay of momentumTickMeta().decayEvents) {
      const startT =
        decay.source === "portal"
          ? 0.52
          : decay.source === "echo"
            ? 0.76
            : decay.source === "echo_merge"
              ? 0.74
              : 0.18;
      if (t >= startT) {
        const dt = clamp01((t - startT) / (1 - startT));
        items.push({
          id: `fx-${decay.id}`,
          kind: decay.nextStreak === 0 ? "momentum_expire" : "momentum_coast",
          x: decay.x,
          y: decay.y,
          prevStreak: decay.prevStreak,
          streak: decay.nextStreak,
          t: dt,
        });
      }
    }
  }

  return items;
}

export function computeReactiveArcFx(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
  vbWidth: number,
  vbHeight: number,
): ReactiveArcFxItem[] {
  if (!anim || anim.phase !== "machine") return [];
  const t = clamp01(anim.phaseProgress);
  const out: ReactiveArcFxItem[] = [];
  const frontY = side === "player" ? 4 : vbHeight - 4;
  const barrierY = side === "player" ? BOARD_PAD - 5 : vbHeight - BOARD_PAD + 5;
  const boardMidX = vbWidth / 2;

  const dmgHits = anim.events.filter(
    (e): e is Extract<TickEvent, { type: "damage" }> =>
      e.type === "damage" && e.targetSide === side && e.hpLoss > 0,
  );
  const shieldCols = anim.events
    .filter((e): e is Extract<TickEvent, { type: "shield" }> => e.type === "shield" && e.side === side)
    .map((e) => e.x);

  anim.events.forEach((ev, idx) => {
    if (ev.type !== "produce" || ev.side !== side) return;
    if (ev.source === "retaliation") {
      const to = cellCenter(ev.x, ev.y);
      // Primary struck column: highest hpLoss (tie-break: closest to core), or board center fallback
      let primaryHit = dmgHits[0];
      for (const h of dmgHits) {
        if (
          !primaryHit ||
          h.hpLoss > primaryHit.hpLoss ||
          (h.hpLoss === primaryHit.hpLoss && Math.abs(h.x - ev.x) < Math.abs(primaryHit.x - ev.x))
        ) {
          primaryHit = h;
        }
      }
      const totalHpLoss = dmgHits.reduce((sum, h) => sum + h.hpLoss, 0) || ev.value;
      const from: Point = {
        x: primaryHit ? columnCenterX(primaryHit.x) : boardMidX,
        y: frontY,
      };
      const bowSign = to.x >= from.x ? (side === "player" ? -1 : 1) : side === "player" ? 1 : -1;
      const mainArc = buildCausalArcPath(from, to, bowSign);
      const secondaryArcs: Array<{ id: string; from: Point; d: string; ctrl: Point }> = [];
      const seenCols = new Set<number>(primaryHit ? [primaryHit.x] : []);
      dmgHits.forEach((h, hi) => {
        if (seenCols.has(h.x)) return;
        seenCols.add(h.x);
        const sFrom: Point = { x: columnCenterX(h.x), y: frontY };
        const sBow = to.x >= sFrom.x ? (side === "player" ? -1 : 1) : side === "player" ? 1 : -1;
        const sArc = buildCausalArcPath(sFrom, to, sBow);
        secondaryArcs.push({ id: `ret-sec-${idx}-${hi}`, from: sFrom, d: sArc.d, ctrl: sArc.ctrl });
      });
      out.push({
        id: `fx-ret-${idx}`,
        kind: "retaliation_arc",
        from,
        to,
        d: mainArc.d,
        ctrl: mainArc.ctrl,
        secondaryArcs: secondaryArcs.length > 0 ? secondaryArcs : undefined,
        t,
        value: ev.value,
        impactAmount: totalHpLoss,
      });
    } else if (ev.source === "overflow") {
      const to = cellCenter(ev.x, ev.y);
      let originCol = ev.x;
      if (shieldCols.length > 0) {
        let bestDist = Infinity;
        for (const sc of shieldCols) {
          const dist = Math.abs(sc - ev.x);
          if (dist < bestDist) {
            bestDist = dist;
            originCol = sc;
          }
        }
      }
      const from: Point = { x: columnCenterX(originCol), y: barrierY };
      const bowSign = to.x >= from.x ? (side === "player" ? 1 : -1) : side === "player" ? -1 : 1;
      const arc = buildCausalArcPath(from, to, bowSign);
      out.push({
        id: `fx-ovf-${idx}`,
        kind: "overflow_siphon",
        from,
        to,
        d: arc.d,
        ctrl: arc.ctrl,
        t,
        value: ev.value,
      });
    }
  });

  return out;
}

export function computeResonatorWaveFx(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
  map: ReadonlyMap<string, BoardCellRef>,
): ResonatorWaveFxItem[] {
  if (!anim || anim.phase !== "machine") return [];
  const t = clamp01(anim.phaseProgress);
  const out: ResonatorWaveFxItem[] = [];

  anim.events.forEach((ev, idx) => {
    if (ev.type !== "produce" || ev.side !== side || ev.source !== "resonator") return;
    const ref = map.get(cellKey(ev.x, ev.y));
    if (!ref) return;
    const rc = cellCenter(ref.x, ref.y);
    const footprint = getPieceCells(ref.piece, ref.def);
    const wingIndices = getResonatorWings(ref.def, ref.cellIndex);
    const wings: Array<{ key: string; wx: number; wy: number; hasOrb: boolean }> = [];
    let axisAngleDeg = 0;

    for (const wi of wingIndices) {
      const fp = footprint[wi];
      if (!fp) continue;
      const wc = cellCenter(fp.x, fp.y);
      const wingRef = map.get(cellKey(fp.x, fp.y));
      const hasOrb = Boolean(wingRef?.state.orb != null && wingRef.state.orb.value > 0);
      if (wings.length === 0) {
        axisAngleDeg = (Math.atan2(rc.y - wc.y, rc.x - wc.x) * 180) / Math.PI;
      }
      wings.push({ key: `rw-${idx}-${wi}`, wx: wc.x, wy: wc.y, hasOrb });
    }

    out.push({
      id: `fx-res-${idx}`,
      cx: rc.x,
      cy: rc.y,
      value: ev.value,
      t,
      axisAngleDeg,
      wings,
    });
  });

  return out;
}

export function computeCausalBeamsFx(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
  vbHeight: number,
): CausalBeamFxItem[] {
  if (!anim) return [];
  const out: CausalBeamFxItem[] = [];

  // 1. Shield Sink -> Barrier cobalt beam during `shields` beat
  if (anim.phase === "shields") {
    const u = clamp01(anim.phaseProgress);
    const sweepT = easeOutCubic(clamp01(u / 0.36));
    const flareT = clamp01((u - 0.26) / 0.74);
    const opacity = u < 0.08 ? clamp01(u / 0.08) : u > 0.78 ? clamp01((1 - u) / 0.22) : 1;
    anim.events.forEach((ev, idx) => {
      if (ev.type === "shield" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        out.push({
          id: `cb-sh-${idx}`,
          kind: "shield_beam",
          x: c.x,
          y: c.y,
          sweepT,
          flareT,
          opacity,
        });
      }
    });
  }

  // 2. Outgoing Rail Cannon & Cryo Frost Lance on THIS board during own offense beat
  const ownOffT = offensePhaseProgress(anim, side);
  if (ownOffT >= 0) {
    const dmgSweepT = easeOutCubic(clamp01(ownOffT / 0.24));
    const dmgFlareT = clamp01((ownOffT - 0.16) / 0.84);
    const dmgOpacity = ownOffT < 0.05 ? clamp01(ownOffT / 0.05) : ownOffT > 0.78 ? clamp01((1 - ownOffT) / 0.22) : 1;
    const sweepT = easeOutCubic(clamp01(ownOffT / 0.28));
    const flareT = clamp01((ownOffT - 0.22) / 0.78);
    const opacity = ownOffT < 0.06 ? clamp01(ownOffT / 0.06) : ownOffT > 0.78 ? clamp01((1 - ownOffT) / 0.22) : 1;
    const seenCryoOut = new Set<string>();
    anim.events.forEach((ev, idx) => {
      if (ev.type === "damage" && ev.sourceSide === side) {
        const c = cellCenter(ev.x, ev.y);
        out.push({
          id: `cb-do-${idx}`,
          kind: "damage_out",
          x: c.x,
          y: c.y,
          sweepT: dmgSweepT,
          flareT: dmgFlareT,
          opacity: dmgOpacity,
        });
      } else if (ev.type === "slow_hit" && ev.sourceSide === side) {
        const srcKey = cellKey(ev.fromX, ev.fromY);
        if (!seenCryoOut.has(srcKey)) {
          seenCryoOut.add(srcKey);
          const c = cellCenter(ev.fromX, ev.fromY);
          out.push({
            id: `cb-co-h-${srcKey}`,
            kind: "cryo_out",
            x: c.x,
            y: c.y,
            sweepT,
            flareT,
            opacity,
            hit: true,
          });
        }
      } else if (ev.type === "slow_miss" && ev.sourceSide === side) {
        const srcKey = cellKey(ev.fromX, ev.fromY);
        if (!seenCryoOut.has(srcKey)) {
          seenCryoOut.add(srcKey);
          const c = cellCenter(ev.fromX, ev.fromY);
          out.push({
            id: `cb-co-m-${srcKey}`,
            kind: "cryo_out",
            x: c.x,
            y: c.y,
            sweepT,
            flareT,
            opacity,
            hit: false,
          });
        }
      }
    });
  }

  // 3. Incoming Cryo Frost Lance on THIS board during OPPOSING side's offense beat (synced with EngagementBus!)
  const opposingSide = side === "player" ? "enemy" : "player";
  const oppOffT = offensePhaseProgress(anim, opposingSide);
  if (oppOffT >= 0.24 && oppOffT < 1) {
    // Hits (`slow_hit`): group per piercing shot into ONE continuous column beam!
    if (oppOffT >= 0.26) {
      const sweepT = easeOutCubic(clamp01((oppOffT - 0.26) / 0.36));
      const tailT = clamp01((oppOffT - 0.54) / 0.46);
      const opacity = oppOffT < 0.32 ? clamp01((oppOffT - 0.26) / 0.06) : oppOffT > 0.8 ? clamp01((1 - oppOffT) / 0.2) : 1;
      const entryY = side === "player" ? 0 : vbHeight;
      const dirSign = side === "player" ? 1 : -1;

      const shotGroups = new Map<string, Array<Extract<TickEvent, { type: "slow_hit" }>>>();
      for (const ev of anim.events) {
        if (ev.type === "slow_hit" && ev.targetSide === side) {
          const shotKey = `${ev.sourceSide}:${ev.fromX}:${ev.fromY}:${ev.targetX}`;
          const list = shotGroups.get(shotKey);
          if (list) list.push(ev);
          else shotGroups.set(shotKey, [ev]);
        }
      }

      for (const [shotKey, list] of shotGroups) {
        const sorted = [...list].sort((a, b) => (side === "player" ? a.targetY - b.targetY : b.targetY - a.targetY));
        const last = sorted[sorted.length - 1];
        const stoppedByArmor = Boolean(last.stoppedByArmor);
        const piercedThrough = !stoppedByArmor;
        const bx = columnCenterX(last.targetX);
        const lastCenterY = cellCenter(last.targetX, last.targetY).y;
        const endY = stoppedByArmor
          ? lastCenterY - dirSign * (CELL_SIZE / 2 - 6)
          : side === "player"
            ? vbHeight + 18
            : -18;
        const span = Math.max(1, Math.abs(endY - entryY));
        const targets: CryoHitTarget[] = sorted.map((hit) => {
          const c = cellCenter(hit.targetX, hit.targetY);
          const reachFrac = hit.stoppedByArmor ? 0.92 : clamp01(Math.abs(c.y - entryY) / span);
          const uReach = 1 - Math.cbrt(Math.max(0, 1 - reachFrac));
          const hitAtT = 0.26 + 0.36 * uReach;
          const tileFlareT = clamp01((oppOffT - hitAtT) / Math.max(0.24, 1 - hitAtT));
          return {
            key: cellKey(hit.targetX, hit.targetY),
            x: c.x,
            y: c.y,
            stoppedByArmor: Boolean(hit.stoppedByArmor),
            flareT: tileFlareT,
          };
        });
        const armorFlareT = stoppedByArmor ? targets[targets.length - 1]?.flareT ?? 0 : tailT;
        out.push({
          id: `cb-ci-${shotKey}`,
          kind: "cryo_in",
          x: bx,
          y: lastCenterY,
          endY,
          sweepT,
          flareT: armorFlareT,
          opacity,
          hit: true,
          piercedThrough,
          stoppedByArmor,
          targets,
        });
      }
    }

    // Misses (`slow_miss`): sweep ALL THE WAY across the empty column & cleanly off the far back edge!
    const missSweepT = easeOutCubic(clamp01((oppOffT - 0.24) / 0.48));
    const missTailT = clamp01((oppOffT - 0.48) / 0.52);
    const missOpacity =
      oppOffT < 0.3 ? clamp01((oppOffT - 0.24) / 0.06) : oppOffT > 0.74 ? clamp01((1 - oppOffT) / 0.26) : 1;
    anim.events.forEach((ev, idx) => {
      if (ev.type === "slow_miss" && ev.targetSide === side) {
        out.push({
          id: `cb-cmp-${idx}`,
          kind: "cryo_miss_pass",
          x: columnCenterX(ev.column),
          y: 0,
          sweepT: missSweepT,
          flareT: missTailT,
          opacity: missOpacity,
          hit: false,
        });
      }
    });
  }

  return out;
}

export function computeIncomingDamageFx(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
): IncomingDamageFxItem[] {
  if (!anim) return [];
  const opposingSide = side === "player" ? "enemy" : "player";
  const oppOffT = offensePhaseProgress(anim, opposingSide);
  if (oppOffT < 0.24 || oppOffT >= 1) return [];
  const sweepT = easeOutCubic(clamp01((oppOffT - 0.24) / 0.14));
  const flareT = clamp01((oppOffT - 0.3) / 0.7);
  const opacity =
    oppOffT < 0.29 ? clamp01((oppOffT - 0.24) / 0.05) : oppOffT > 0.82 ? clamp01((1 - oppOffT) / 0.18) : 1;
  const out: IncomingDamageFxItem[] = [];
  anim.events.forEach((ev, idx) => {
    if (ev.type === "damage" && ev.targetSide === side) {
      out.push({
        id: `dmg-in-${idx}`,
        x: columnCenterX(ev.x),
        sweepT,
        flareT,
        opacity,
        raw: ev.raw,
        blocked: ev.blocked,
        hpLoss: ev.hpLoss,
      });
    }
  });
  return out;
}

export function computeImpactFxItems(
  anim: TickAnimationState | null,
  side: "player" | "enemy",
): ImpactFxItem[] {
  if (!anim) return [];
  const items: ImpactFxItem[] = [];
  if (anim.phase === "shields") {
    const t = clamp01(anim.phaseProgress);
    anim.events.forEach((ev, idx) => {
      if (ev.type === "shield" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        items.push({ id: `i-sh-${idx}`, kind: "shield", x: c.x, y: c.y, t });
      }
    });
  }
  return items;
}

export function computeForecastClashCells(
  anim: TickAnimationState | null,
  nextTickPreview: PcbBoardProps["nextTickPreview"],
  side: "player" | "enemy",
): ForecastClashCell[] {
  if (anim || !nextTickPreview) return [];
  const seen = new Set<string>();
  const out: ForecastClashCell[] = [];
  nextTickPreview.events.forEach((ev, idx) => {
    if (ev.type === "orb_clash" && ev.side === side) {
      const k = cellKey(ev.x, ev.y);
      if (seen.has(k)) return;
      seen.add(k);
      const c = cellCenter(ev.x, ev.y);
      out.push({ id: `fc-cl-${k}-${idx}`, x: c.x, y: c.y, label: formatClashForecastLabel(ev.cancelledValues) });
    }
  });
  return out;
}

export function computeForecastBeams(
  spotlightForecast: boolean | undefined,
  anim: TickAnimationState | null,
  nextTickPreview: PcbBoardProps["nextTickPreview"],
  side: "player" | "enemy",
  vbHeight: number,
): ForecastBeamItem[] {
  if (!spotlightForecast || anim || !nextTickPreview) return [];
  const dirSign = side === "player" ? 1 : -1;
  const out: ForecastBeamItem[] = [];
  const seenCryoOut = new Set<string>();
  const cryoInShots = new Map<string, Array<Extract<TickEvent, { type: "slow_hit" }>>>();

  nextTickPreview.events.forEach((ev, idx) => {
    if (ev.type === "shield" && ev.side === side) {
      const c = cellCenter(ev.x, ev.y);
      out.push({ id: `fb-sh-${idx}`, kind: "shield", x: c.x, y: c.y, label: `+${ev.value}` });
    } else if (ev.type === "damage" && ev.sourceSide === side) {
      const c = cellCenter(ev.x, ev.y);
      out.push({ id: `fb-dm-${idx}`, kind: "damage", x: c.x, y: c.y, label: `−${ev.raw}` });
    } else if (ev.type === "orb_clash" && ev.side === side) {
      const c = cellCenter(ev.x, ev.y);
      out.push({
        id: `fb-cl-${idx}`,
        kind: "clash",
        x: c.x,
        y: c.y,
        label: formatClashForecastLabel(ev.cancelledValues),
      });
    } else if (ev.type === "slow_hit" && ev.sourceSide === side) {
      const srcKey = cellKey(ev.fromX, ev.fromY);
      if (!seenCryoOut.has(srcKey)) {
        seenCryoOut.add(srcKey);
        const c = cellCenter(ev.fromX, ev.fromY);
        out.push({ id: `fb-co-${srcKey}`, kind: "cryo_out", x: c.x, y: c.y, hit: true });
      }
    } else if (ev.type === "slow_miss" && ev.sourceSide === side) {
      const srcKey = cellKey(ev.fromX, ev.fromY);
      if (!seenCryoOut.has(srcKey)) {
        seenCryoOut.add(srcKey);
        const c = cellCenter(ev.fromX, ev.fromY);
        out.push({ id: `fb-cm-${srcKey}`, kind: "cryo_out", x: c.x, y: c.y, hit: false });
      }
    } else if (ev.type === "slow_hit" && ev.targetSide === side) {
      const shotKey = `${ev.sourceSide}:${ev.fromX}:${ev.fromY}:${ev.targetX}`;
      const list = cryoInShots.get(shotKey);
      if (list) list.push(ev);
      else cryoInShots.set(shotKey, [ev]);
    }
  });

  for (const [shotKey, list] of cryoInShots) {
    const sorted = [...list].sort((a, b) => (side === "player" ? a.targetY - b.targetY : b.targetY - a.targetY));
    const last = sorted[sorted.length - 1];
    const stoppedByArmor = Boolean(last.stoppedByArmor);
    const piercedThrough = !stoppedByArmor;
    const lastCenterY = cellCenter(last.targetX, last.targetY).y;
    const endY = stoppedByArmor
      ? lastCenterY - dirSign * (CELL_SIZE / 2 - 6)
      : side === "player"
        ? vbHeight - 4
        : 4;
    const targets: CryoHitTarget[] = sorted.map((hit) => {
      const c = cellCenter(hit.targetX, hit.targetY);
      return {
        key: cellKey(hit.targetX, hit.targetY),
        x: c.x,
        y: c.y,
        stoppedByArmor: Boolean(hit.stoppedByArmor),
        flareT: 1,
      };
    });
    out.push({
      id: `fb-ci-${shotKey}`,
      kind: "cryo_in",
      x: columnCenterX(last.targetX),
      y: lastCenterY,
      endY,
      label: `❄${last.duration}`,
      hit: true,
      piercedThrough,
      stoppedByArmor,
      targets,
    });
  }

  return out;
}

export function computePhaseCalloutsAndBursts(snap: {
  anim: TickAnimationState;
  side: "player" | "enemy";
  pieceDefs: PieceDefs;
  width: number;
  barrierY: number;
}): {
  batch: Array<Omit<FloatingCallout, "id">>;
  burstBatch: Array<Omit<ClashBurstItem, "id">>;
} {
  const { anim, side, width: w, barrierY } = snap;
  const opposingSide = side === "player" ? "enemy" : "player";
  const phase = anim.phase;
  const clampX = (x: number, halfW = 30) => Math.max(halfW, Math.min(w - halfW, x));
  const batch: Array<Omit<FloatingCallout, "id">> = [];
  const burstBatch: Array<Omit<ClashBurstItem, "id">> = [];

  const portalWarpDestKeys = new Set<string>();
  const flowMoveDestKeys = new Set<string>();
  for (const ev of anim.events) {
    if ((ev.type === "portal_warp" || ev.type === "wrapper_echo") && ev.side === side) {
      portalWarpDestKeys.add(cellKey(ev.toX, ev.toY));
    } else if (ev.type === "orb_move" && ev.side === side) {
      flowMoveDestKeys.add(cellKey(ev.toX, ev.toY));
    }
  }

  const pushClashFx = (x: number, y: number, cancelledValues: readonly number[], delayMs: number, stackIndex: number) => {
    const c = cellCenter(x, y);
    if (stackIndex === 0) {
      burstBatch.push({ x: c.x, y: c.y, delayMs });
    }
    const text = formatClashCallout(cancelledValues);
    const halfW = Math.max(36, Math.round((text.length * 7.8 + 20) / 2)) + 4;
    batch.push({
      x: clampX(c.x, halfW),
      y: Math.max(24, c.y - 28 - stackIndex * 24),
      text,
      bg: PALETTE.ink,
      border: PALETTE.dmg,
      color: PALETTE.slab,
      variant: "clash",
      delayMs,
    });
  };

  if (phase === "flow") {
    const clashCountByCell = new Map<string, number>();
    for (const ev of anim.events) {
      if (ev.type === "skim" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        const d = DIR_DELTA[ev.skimDir];
        batch.push({
          x: clampX(c.x + d.dx * 24),
          y: c.y + d.dy * 20 - 14,
          text: `${ev.skimValue}`,
          bg: PALETTE.skimmer,
          border: "#FDE68A",
          color: "#FEF3C7",
        });
      } else if (ev.type === "orb_clash" && ev.side === side) {
        const k = cellKey(ev.x, ev.y);
        if (flowMoveDestKeys.has(k) || !portalWarpDestKeys.has(k)) {
          const stackIdx = clashCountByCell.get(k) ?? 0;
          clashCountByCell.set(k, stackIdx + 1);
          pushClashFx(ev.x, ev.y, ev.cancelledValues, 65, stackIdx);
        }
      }
    }
  } else if (phase === "shields") {
    for (const ev of anim.events) {
      if (ev.type === "shield" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        batch.push({
          x: clampX(c.x),
          y: c.y - 24,
          text: `+${ev.value}`,
          bg: PALETTE.shield,
          border: PALETTE.slab,
          color: PALETTE.slab,
        });
      }
    }
  } else if (isOffensePhaseFor(anim, opposingSide)) {
    const bY = barrierY + (side === "player" ? 12 : -12);
    const colHits = new Map<number, number>();
    for (const ev of anim.events) {
      if (ev.type === "damage" && ev.targetSide === side) {
        const count = colHits.get(ev.x) ?? 0;
        colHits.set(ev.x, count + 1);
        const staggerY = count * (side === "player" ? 22 : -22);
        const cx = clampX(columnCenterX(ev.x));
        if (ev.blocked > 0 && ev.hpLoss === 0) {
          batch.push({
            x: cx,
            y: bY + staggerY,
            text: `⛨−${ev.blocked}`,
            bg: PALETTE.shield,
            border: PALETTE.slab,
            color: PALETTE.slab,
          });
        } else if (ev.blocked === 0 && ev.hpLoss > 0) {
          batch.push({
            x: cx,
            y: bY + staggerY,
            text: `−${ev.hpLoss}`,
            bg: PALETTE.dmg,
            border: PALETTE.slab,
            color: PALETTE.slab,
          });
        } else if (ev.blocked > 0 && ev.hpLoss > 0) {
          batch.push({
            x: clampX(cx - 26),
            y: bY + staggerY,
            text: `⛨−${ev.blocked}`,
            bg: PALETTE.shield,
            border: PALETTE.slab,
            color: PALETTE.slab,
          });
          batch.push({
            x: clampX(cx + 26),
            y: bY + staggerY,
            text: `−${ev.hpLoss}`,
            bg: PALETTE.dmg,
            border: PALETTE.slab,
            color: PALETTE.slab,
          });
        }
      } else if (ev.type === "slow_hit" && ev.targetSide === side) {
        const c = cellCenter(ev.targetX, ev.targetY);
        batch.push({
          x: clampX(c.x),
          y: c.y - 24,
          text: ev.stoppedByArmor ? `🛡❄${ev.duration}` : `❄${ev.duration}`,
          bg: ev.stoppedByArmor ? "#334155" : PALETTE.slow,
          border: ev.stoppedByArmor ? PALETTE.ice : PALETTE.slab,
          color: PALETTE.slab,
        });
      }
    }
  }

  if (phase === manaGainPhase(anim)) {
    for (const ev of anim.events) {
      if (ev.type === "mana_gain" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        batch.push({
          x: clampX(c.x),
          y: c.y - 24,
          text: `+${ev.amount}▮`,
          bg: PALETTE.mana,
          border: PALETTE.slab,
          color: "#FDE68A",
        });
      }
    }
  }

  if (phase === "machine") {
    const nextMap = getBoardCellMap(anim.nextState[side].board, snap.pieceDefs);
    const prevMap = getBoardCellMap(anim.prevState[side].board, snap.pieceDefs);
    for (const ev of anim.events) {
      if (ev.type === "transform" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        const ref = nextMap.get(cellKey(ev.x, ev.y)) ?? prevMap.get(cellKey(ev.x, ev.y));
        if (ev.momentumStreak != null) {
          const s = ev.momentumStreak;
          batch.push({
            x: clampX(c.x),
            y: c.y - 24,
            text: `+${s}`,
            bg: s >= 3 ? "#C2410C" : s === 2 ? "#EA580C" : PALETTE.momentum,
            border: s >= 2 ? "#FDE68A" : PALETTE.slab,
            color: s >= 3 ? "#FEF3C7" : PALETTE.slab,
            scale: s >= 3 ? 1.12 : s === 2 ? 1.06 : 1,
          });
        } else if (ref?.cellDef.kind === "adder") {
          batch.push({
            x: clampX(c.x),
            y: c.y - 24,
            text: `+${getAdderConfig(ref.cellDef).delta}`,
            bg: PALETTE.adder,
            border: PALETTE.slab,
            color: PALETTE.slab,
          });
        } else {
          const factor = ref ? getMultiplierConfig(ref.cellDef).factor : 2;
          batch.push({
            x: clampX(c.x),
            y: c.y - 24,
            text: `×${factor}`,
            bg: PALETTE.mult,
            border: PALETTE.slab,
            color: PALETTE.slab,
          });
        }
      } else if (ev.type === "wrapper_echo" && ev.side === side) {
        const mx = (cellCenter(ev.fromX, ev.fromY).x + cellCenter(ev.toX, ev.toY).x) / 2;
        const my = (cellCenter(ev.fromX, ev.fromY).y + cellCenter(ev.toX, ev.toY).y) / 2;
        batch.push({
          x: clampX(mx),
          y: Math.max(22, my - 30),
          text: `⟲ ${ev.value}`,
          bg: PALETTE.wrapper,
          border: "#BAE6FD",
          color: PALETTE.slab,
        });
      } else if (ev.type === "harmonic_resonate" && ev.side === side) {
        const first = ev.cells[0];
        const last = ev.cells[ev.cells.length - 1];
        const mx = (cellCenter(first.x, first.y).x + cellCenter(last.x, last.y).x) / 2;
        const my = (cellCenter(first.x, first.y).y + cellCenter(last.x, last.y).y) / 2;
        batch.push({
          x: clampX(mx),
          y: Math.max(22, my - 30),
          text: `≈ 2× → ${first.toValue}`,
          bg: PALETTE.harmonic,
          border: "#FBCFE8",
          color: PALETTE.slab,
          scale: 1.08,
        });
      } else if (ev.type === "shuttle_slide" && ev.side === side) {
        const c = cellCenter(ev.fromX, ev.fromY);
        batch.push({
          x: clampX(c.x),
          y: Math.max(22, c.y - 26),
          text: `×2 → ${ev.toValue}`,
          bg: PALETTE.mult,
          border: PALETTE.slab,
          color: PALETTE.slab,
        });
      } else if (ev.type === "combine" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        const fromEcho = anim.events.some(
          (we) => we.type === "wrapper_echo" && we.side === side && we.toX === ev.x && we.toY === ev.y,
        );
        batch.push({
          x: clampX(c.x),
          y: c.y - 24,
          text: fromEcho ? `${ev.inputValues.join("+")}→${ev.outputValue}` : `+${ev.outputValue}`,
          bg: fromEcho ? PALETTE.wrapper : PALETTE.combiner,
          border: fromEcho ? "#BAE6FD" : PALETTE.slab,
          color: PALETTE.slab,
          ...(fromEcho ? { delayMs: 135 } : {}),
        });
      } else if (ev.type === "produce" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        if (ev.source === "retaliation") {
          batch.push({
            x: clampX(c.x),
            y: c.y - 24,
            text: `+${ev.value}`,
            bg: PALETTE.dmg,
            border: "#FDE68A",
            color: "#FEF3C7",
          });
        } else if (ev.source === "overflow") {
          batch.push({
            x: clampX(c.x),
            y: c.y - 24,
            text: `+${ev.value}`,
            bg: PALETTE.shield,
            border: "#FDE68A",
            color: "#FEF3C7",
          });
        } else if (ev.source === "resonator") {
          batch.push({
            x: clampX(c.x),
            y: c.y - 24,
            text: `+${ev.value}`,
            bg: PALETTE.resonator,
            border: "#FDE68A",
            color: "#FEF3C7",
          });
        }
      } else if (ev.type === "accumulate_release" && ev.side === side) {
        const c = cellCenter(ev.x, ev.y);
        batch.push({
          x: clampX(c.x),
          y: c.y - 24,
          text: `+${ev.value}`,
          bg: PALETTE.acc,
          border: "#FDE68A",
          color: "#FEF3C7",
        });
      } else if (ev.type === "orb_clash" && ev.side === side) {
        const k = cellKey(ev.x, ev.y);
        if (portalWarpDestKeys.has(k) && !flowMoveDestKeys.has(k)) {
          pushClashFx(ev.x, ev.y, ev.cancelledValues, 95, 0);
        }
      }
    }
  }

  return { batch, burstBatch };
}
