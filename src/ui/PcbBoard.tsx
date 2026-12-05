import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import { cellKey, getFootprint } from "../engine/geometry";
import { getBoardCellMap } from "../engine/simulation";
import type { BoardCellRef } from "../engine/simulation";
import type { BoardState, ScriptedChange } from "../engine/types";
import {
  BOARD_PAD,
  boardViewBox,
  CELL_SIZE,
  CELL_STRIDE,
  cellCenter,
  cellOrigin,
  clamp01,
  computeBoardSeams,
  computeCellEchoes,
  computeCellForecasts,
  computePoweredCells,
  GUTTER,
  lerp,
  PALETTE,
} from "./svgHelpers";
import { offensePhasePassed, offensePhaseProgress, phaseReached } from "./uiTypes";
import type { PcbBoardProps } from "./uiTypes";
import {
  computeComponentActionAnim,
  computeForecastActiveCells,
  computeGhostFootprintData,
  computeIntroElbowCues,
  computeLiveShieldPhaseInfo,
  computeMomentumTickMeta,
  computeNewlyFrozenHitTime,
  computeOrbOccupiedCells,
  computePieceGroups,
  computeRenderedPieces,
  computeShiftFxItems,
  computeShiftRemovedPieces,
} from "./pcb/pcbBoardCompute";
import {
  computeBeatFxItems,
  computeCausalBeamsFx,
  computeFlowSplitFx,
  computeForecastBeams,
  computeForecastClashCells,
  computeImpactFxItems,
  computeIncomingDamageFx,
  computePhaseCalloutsAndBursts,
  computePortalTethers,
  computeReactiveArcFx,
  computeResonatorWaveFx,
} from "./pcb/pcbFxCompute";
import { computeRenderOrbs } from "./pcb/pcbOrbs";
import { buildPreShiftEnemyBoard, cellsBoundingBox, PYLON_SCREWS } from "./pcb/pcbTypes";
import type {
  ActiveAltFlipInfo,
  ActiveSkimInfo,
  BeatFxItem,
  CausalBeamFxItem,
  ClashBurstItem,
  FloatingCallout,
  FlowSplitFxItem,
  ForecastBeamItem,
  ForecastClashCell,
  ImpactFxItem,
  IncomingDamageFxItem,
  IntroElbowCue,
  PortalTetherItem,
  ReactiveArcFxItem,
  RecentShiftItem,
  RemovedShiftPiece,
  RenderedPieceEntry,
  RenderOrb,
  RenderPieceGroup,
  ResonatorWaveFxItem,
  RetaliationChargeState,
  ShiftFxItem,
  ShuttleSlideInfo,
} from "./pcb/pcbTypes";
import { PcbBeatFxLayer } from "./pcb/PcbBeatFxLayer";
import { PcbCombatFxLayer } from "./pcb/PcbCombatFxLayer";
import {
  PcbGhostOverlayLayer,
  PcbIntroCuesLayer,
  PcbPostOrbOverlaysLayer,
  PcbPreOrbOverlaysLayer,
} from "./pcb/PcbOverlaysLayer";
import { PcbPieceLayer } from "./pcb/PcbPieceLayer";
import { OrbNode } from "./pcb/PcbPrimitives";

export function PcbBoard(
  props: PcbBoardProps & {
    onFlipPiece?: (instanceId: string) => void;
    recentShiftById?: ReadonlyMap<string, "place" | "rotate" | "flip"> | null;
  },
) {
  const cols = () => props.board.width;
  const rows = () => props.board.height;
  const vb = createMemo(() => boardViewBox(cols(), rows()));
  const idPrefix = () => `mat-${props.side}`;
  const animNow = () => props.animation ?? null;

  // Grid cells for hit targets & crosshairs
  const gridCells = createMemo(() => {
    const out: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < rows(); y++) {
      for (let x = 0; x < cols(); x++) {
        out.push({ x, y });
      }
    }
    return out;
  });

  // Cutting-mat '+' intersection crosshairs at every grid corner
  const crosshairs = createMemo(() => {
    const pts: Array<{ key: string; x: number; y: number }> = [];
    const cCount = cols();
    const rCount = rows();
    for (let iy = 0; iy <= rCount; iy++) {
      const y = BOARD_PAD + iy * CELL_STRIDE - GUTTER / 2;
      for (let ix = 0; ix <= cCount; ix++) {
        const x = BOARD_PAD + ix * CELL_STRIDE - GUTTER / 2;
        pts.push({ key: `${ix},${iy}`, x, y });
      }
    }
    return pts;
  });

  // Reconstructed pre-script enemy board (preserves soon-to-be-removed pieces + their surviving orbs!)
  const preShiftEnemyBoard = createMemo<BoardState | null>(() => {
    const anim = animNow();
    if (!anim || props.side !== "enemy" || !anim.hasShift) return null;
    return buildPreShiftEnemyBoard(anim.prevState.enemy.board, anim.nextState.enemy.board, anim.events, props.pieceDefs);
  });

  // Switch displayed board to nextState once `flow` finishes, preserving pre-script enemy pieces until `shift`
  const displayBoard = createMemo(() => {
    const anim = animNow();
    if (!anim) return props.board;
    if (anim.phase === "flow") return anim.prevState[props.side].board;
    if (props.side === "enemy" && anim.hasShift && anim.phase !== "shift") {
      return preShiftEnemyBoard() ?? anim.nextState.enemy.board;
    }
    return anim.nextState[props.side].board;
  });

  const cellMap = createMemo(() => getBoardCellMap(displayBoard(), props.pieceDefs));

  const prevFrozenKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim) return set;
    const prevMap = getBoardCellMap(anim.prevState[props.side].board, props.pieceDefs);
    for (const ref of prevMap.values()) {
      if (ref.state.frozenTurns > 0) set.add(cellKey(ref.x, ref.y));
    }
    return set;
  });

  const newlyFrozenHitTime = createMemo(() => computeNewlyFrozenHitTime(animNow(), props.side, vb().height));

  /** Delays newly-applied Cryo freeze border until the opposing side's frost lance actually reaches each tile! */
  const isCellVisiblyFrozen = (ref: BoardCellRef): boolean => {
    if (ref.state.frozenTurns <= 0) return false;
    const anim = animNow();
    if (!anim) return true;
    const k = cellKey(ref.x, ref.y);
    if (prevFrozenKeys().has(k)) return true;
    const hitAt = newlyFrozenHitTime().get(k);
    if (hitAt === undefined) return true;
    const opposingSide = props.side === "player" ? "enemy" : "player";
    if (offensePhasePassed(anim, opposingSide)) return true;
    const opT = offensePhaseProgress(anim, opposingSide);
    return opT >= hitAt;
  };

  const blockedSet = createMemo(() => {
    const s = new Set<string>();
    for (const c of displayBoard().blockedCells ?? []) s.add(cellKey(c.x, c.y));
    return s;
  });

  const blockedList = createMemo(() => displayBoard().blockedCells ?? []);

  // Powered vs unpowered circuit topology (BFS from producers)
  const poweredCells = createMemo(() =>
    computePoweredCells(displayBoard(), props.pieceDefs, props.hiddenInstanceId),
  );

  // Seam-based rendering (each seam classified ONCE)
  const seamAnalysis = createMemo(() =>
    computeBoardSeams(displayBoard(), props.pieceDefs, poweredCells(), props.hiddenInstanceId),
  );

  // Past (BL) echoes & Next-tick (BR + orb headings) forecasts
  const cellEchoes = createMemo(() => computeCellEchoes(props.lastTickEvents, props.side));
  const cellForecasts = createMemo(() => computeCellForecasts(props.nextTickPreview, props.side));

  // Provenance highlighting helper (non-null Set — even empty — activates cross-board dimming)
  const hasHighlight = () => props.highlightedCells != null;
  const isCellHighlighted = (key: string) => Boolean(props.highlightedCells?.has(key));

  // Forecast Spotlight active cells (when hovering/pinning +1 / +2 / +3)
  const forecastActiveCells = createMemo<Set<string>>(() =>
    computeForecastActiveCells(props.spotlightForecast, animNow(), props.side, props.nextTickPreview, props.scrubTrails),
  );

  // Compute opacity factor for a cell under hover provenance or forecast spotlight (ALWAYS 1 during animations!)
  const cellDimOpacity = (k: string): number => {
    if (animNow()) return 1;
    if (hasHighlight()) return isCellHighlighted(k) ? 1 : 0.3;
    if (props.spotlightForecast) {
      return forecastActiveCells().has(k) ? 1 : 0.52;
    }
    return 1;
  };

  // Cells that currently have an orb sitting inside/on top of them (used to fade quiet empty-chamber watermarks)
  const orbOccupiedCells = createMemo(() =>
    computeOrbOccupiedCells(animNow(), props.side, cellMap(), props.hiddenInstanceId),
  );

  // Transform, Combine, Momentum, Harmonic & Resonator cells flashing during the `machine` beat
  const transformingCellKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "transform" && ev.side === props.side) {
        set.add(cellKey(ev.x, ev.y));
      } else if (ev.type === "harmonic_resonate" && ev.side === props.side) {
        for (const cell of ev.cells) set.add(cellKey(cell.x, cell.y));
      } else if (ev.type === "shuttle_slide" && ev.side === props.side) {
        set.add(cellKey(ev.fromX, ev.fromY));
      }
    }
    return set;
  });

  const harmonicResonatingIds = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "harmonic_resonate" && ev.side === props.side) {
        set.add(ev.instanceId);
      }
    }
    return set;
  });

  const wrapperEchoPairs = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, number>();
    if (!anim || anim.phase !== "machine") return map;
    const mt = clamp01(anim.phaseProgress);
    for (const ev of anim.events) {
      if (ev.type === "wrapper_echo" && ev.side === props.side) {
        map.set(`${ev.fromX},${ev.fromY}->${ev.toX},${ev.toY}`, mt);
      }
    }
    return map;
  });

  const shuttleSlideByPiece = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, ShuttleSlideInfo>();
    if (!anim) return map;
    const inMachine = anim.phase === "machine";
    const beforeMachine = !phaseReached(anim, "machine");
    const t = inMachine ? clamp01(anim.phaseProgress) : beforeMachine ? 0 : 1;
    for (const ev of anim.events) {
      if (ev.type === "shuttle_slide" && ev.side === props.side) {
        const fromLane: 0 | 1 = ev.toLane === 0 ? 1 : 0;
        map.set(ev.instanceId, { fromLane, toLane: ev.toLane, t });
      }
    }
    return map;
  });

  const combiningCellKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "combine" && ev.side === props.side) {
        set.add(cellKey(ev.x, ev.y));
      }
    }
    return set;
  });

  const momentumFlashMap = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, { t: number; streak: number }>();
    if (!anim || anim.phase !== "machine") return map;
    const t = clamp01(anim.phaseProgress);
    for (const ev of anim.events) {
      if (ev.type === "transform" && ev.side === props.side && ev.momentumStreak != null) {
        map.set(cellKey(ev.x, ev.y), { t, streak: ev.momentumStreak });
      }
    }
    return map;
  });

  const momentumFlashKeys = createMemo(() => new Set(momentumFlashMap().keys()));

  const momentumTickKey = createMemo(() => {
    const anim = animNow();
    return anim ? `${anim.tickId}:${props.side}` : "";
  });

  // Per-tick Momentum streak transitions (computed once per tick): tracks carried prevStreak,
  // post-tile nextStreak, coasting orbs (prev > next > 0), and expired orbs (prev > 0 -> 0).
  const momentumTickMeta = createMemo(() => {
    if (!momentumTickKey()) {
      return computeMomentumTickMeta(null, props.side, props.pieceDefs);
    }
    const anim = untrack(animNow);
    return computeMomentumTickMeta(anim, props.side, props.pieceDefs);
  });

  const resonatorFlashKeys = createMemo(() => {
    const anim = animNow();
    const set = new Set<string>();
    if (!anim || anim.phase !== "machine") return set;
    for (const ev of anim.events) {
      if (ev.type === "produce" && ev.side === props.side && ev.source === "resonator") {
        set.add(cellKey(ev.x, ev.y));
      }
    }
    return set;
  });

  // Retaliation Core real-time charging glow & shudder during opposing offense phase when HP loss hits this side
  const retaliationChargeState = createMemo<RetaliationChargeState>(() => {
    const anim = animNow();
    if (!anim) return { active: false, t: 0, hpLoss: 0 };
    const opposingSide = props.side === "player" ? "enemy" : "player";
    const oppOffT = offensePhaseProgress(anim, opposingSide);
    if (oppOffT < 0) return { active: false, t: 0, hpLoss: 0 };
    let totalHpLoss = 0;
    for (const ev of anim.events) {
      if (ev.type === "damage" && ev.targetSide === props.side && ev.hpLoss > 0) {
        totalHpLoss += ev.hpLoss;
      }
    }
    if (totalHpLoss <= 0) return { active: false, t: 0, hpLoss: 0 };
    return { active: true, t: oppOffT, hpLoss: totalHpLoss };
  });

  // Skim Pipe pivoting brass slicer vane state during `flow` [0.10..0.85]
  const activeSkimMap = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, ActiveSkimInfo>();
    if (!anim || anim.phase !== "flow") return map;
    const rawT = clamp01(anim.phaseProgress);
    if (rawT < 0.1 || rawT > 0.85) return map;
    const t = clamp01((rawT - 0.1) / 0.75);
    const swing = Math.sin(t * Math.PI);
    for (const ev of anim.events) {
      if (ev.type === "skim" && ev.side === props.side) {
        map.set(cellKey(ev.x, ev.y), { t, swing, skimDir: ev.skimDir, mainDir: ev.mainDir });
      }
    }
    return map;
  });

  // Alternator & Rotary Core mechanical toggle-arm snap state during `flow` [0.22..0.82]
  const activeAltFlipMap = createMemo(() => {
    const anim = animNow();
    const map = new Map<string, ActiveAltFlipInfo>();
    if (!anim || anim.phase !== "flow") return map;
    const rawT = clamp01(anim.phaseProgress);
    const t = clamp01((rawT - 0.22) / 0.6);
    for (const ev of anim.events) {
      if (ev.type === "alt_flip" && ev.side === props.side) {
        map.set(cellKey(ev.x, ev.y), {
          fromIndex: ev.fromIndex,
          toIndex: ev.toIndex,
          firedDir: ev.firedDir,
          nextDir: ev.nextDir,
          t,
        });
      }
    }
    return map;
  });

  // Per-component mechanical action states aligned to true engine-order beats
  const componentActionAnim = createMemo(() => computeComponentActionAnim(animNow(), props.side));

  // Shift beat metadata on the rival board when scriptedChanges animate
  const activeShiftChanges = createMemo<ScriptedChange[]>(() => {
    const anim = animNow();
    if (!anim || props.side !== "enemy" || !anim.hasShift || anim.phase !== "shift") return [];
    return anim.scriptedChanges ?? [];
  });

  const shiftProgress = () => {
    const anim = animNow();
    return anim && anim.phase === "shift" ? clamp01(anim.phaseProgress) : 0;
  };

  /** Gently softens non-shifting rival hardware ONLY during the `shift` beat so shifting piece(s) pop! */
  const shiftSpotlightDim = () => {
    if (props.side !== "enemy" || activeShiftChanges().length === 0) return 1;
    const sp = shiftProgress();
    const fadeIn = clamp01(sp / 0.08);
    const fadeOut = sp > 0.9 ? clamp01((1 - sp) / 0.1) : 1;
    return lerp(1, 0.52, fadeIn * fadeOut);
  };

  const shiftChangeById = createMemo(() => {
    const map = new Map<string, { change: ScriptedChange; isUpgrade: boolean }>();
    const changes = activeShiftChanges();
    for (const ch of changes) {
      if (ch.kind === "rotate") {
        map.set(ch.instanceId, { change: ch, isUpgrade: false });
      } else if (ch.kind === "place") {
        const isUpgrade = changes.some((c) => c.kind === "remove" && c.x === ch.x && c.y === ch.y);
        map.set(ch.instanceId, { change: ch, isUpgrade });
      }
    }
    return map;
  });

  const shiftPieceCellOwnership = createMemo(() => {
    const map = new Map<string, string>();
    for (const ch of activeShiftChanges()) {
      if (ch.kind !== "rotate" && ch.kind !== "place") continue;
      const def = props.pieceDefs[ch.defId];
      if (!def) continue;
      const rot = ch.kind === "rotate" ? ch.toRotation : ch.rotation;
      const flipped = ch.kind === "rotate" ? Boolean(ch.toFlipped) : Boolean(ch.flipped);
      for (const c of getFootprint(def, ch.x, ch.y, rot, flipped)) {
        map.set(cellKey(c.x, c.y), ch.instanceId);
      }
    }
    return map;
  });

  const shiftTouchedCellKeys = createMemo(() => new Set(shiftPieceCellOwnership().keys()));

  const preShiftEnemyPowered = createMemo(() => {
    const b = preShiftEnemyBoard();
    if (!b) return new Set<string>();
    return computePoweredCells(b, props.pieceDefs, null);
  });

  const shiftRemovedPieces = createMemo<RemovedShiftPiece[]>(() =>
    computeShiftRemovedPieces(animNow(), activeShiftChanges(), preShiftEnemyBoard(), props.pieceDefs),
  );

  const shiftFxItems = createMemo<ShiftFxItem[]>(() =>
    computeShiftFxItems(activeShiftChanges(), shiftProgress(), props.pieceDefs),
  );

  // Group cells per PlacedPiece into merged ceramic slabs
  const pieceGroups = createMemo<RenderPieceGroup[]>(() =>
    computePieceGroups(displayBoard(), props.pieceDefs, cellMap(), hasHighlight(), isCellHighlighted, cellDimOpacity),
  );

  const visiblePieceGroups = createMemo(() =>
    pieceGroups().filter((g) => g.instanceId !== props.hiddenInstanceId),
  );

  /**
   * Unified piece list for Layer 3: static pieces first, then removed pieces lifting out,
   * then rotating/placing pieces on top — every piece renders its COMPLETE assembly
   * (slab + tracks + nozzles + machine chambers + resting orbs) inside ONE `<g>`.
   */
  const renderedPieces = createMemo<RenderedPieceEntry[]>(() =>
    computeRenderedPieces(visiblePieceGroups(), shiftChangeById(), shiftRemovedPieces(), props.pieceDefs),
  );

  // Static Layer 4 seams & ports: exclude ports/intra-seams owned by shift-animated pieces
  const staticJoinedSeams = createMemo(() => {
    const owners = shiftPieceCellOwnership();
    if (owners.size === 0) return seamAnalysis().joined;
    return seamAnalysis().joined.filter((s) => {
      const a = owners.get(s.fromKey);
      const b = owners.get(s.toKey);
      return !(a && a === b);
    });
  });

  const staticOpenOuts = createMemo(() => {
    const touched = shiftTouchedCellKeys();
    if (touched.size === 0) return seamAnalysis().openOuts;
    return seamAnalysis().openOuts.filter((s) => !touched.has(s.cellKey));
  });

  const staticOpenIns = createMemo(() => {
    const touched = shiftTouchedCellKeys();
    if (touched.size === 0) return seamAnalysis().openIns;
    return seamAnalysis().openIns.filter((s) => !touched.has(s.cellKey));
  });

  const staticMismatches = createMemo(() => seamAnalysis().mismatches);

  /** Lingering subtle highlight on rival pieces just placed/rotated/flipped last tick (until next STEP). */
  const recentShiftItems = createMemo<RecentShiftItem[]>(() => {
    if (props.side !== "enemy" || animNow() || props.isForecastScrub) return [];
    const map = props.recentShiftById;
    if (!map || map.size === 0) return [];
    const out: RecentShiftItem[] = [];
    for (const grp of visiblePieceGroups()) {
      const kind = map.get(grp.instanceId);
      if (!kind) continue;
      out.push({
        id: `rs-${grp.instanceId}`,
        slabPath: grp.slabPath,
        bbox: cellsBoundingBox(grp.cells, { x: grp.piece.x, y: grp.piece.y }),
        tag: kind === "place" ? "NEW" : kind === "flip" ? "⇄" : "↻",
        cellKeys: grp.cells.map((c) => cellKey(c.x, c.y)),
      });
    }
    return out;
  });

  /** Contextual intro orientation chips for L2 (`arc1-02-right-turn`) and L3 (`arc1-03-left-hand`). */
  const introElbowCues = createMemo<IntroElbowCue[]>(() =>
    computeIntroElbowCues({
      side: props.side,
      anim: animNow(),
      isForecastScrub: props.isForecastScrub,
      ghostFootprint: props.ghostFootprint,
      encounterId: props.encounterId,
      displayBoard: displayBoard(),
      pieceDefs: props.pieceDefs,
      seams: seamAnalysis(),
      bounds: vb(),
    }),
  );

  const hiddenPieceGroup = createMemo(() => {
    const hid = props.hiddenInstanceId;
    if (!hid) return null;
    return pieceGroups().find((g) => g.instanceId === hid) ?? null;
  });

  // Live Orbs: r=18 inside spacious full-bleed machine bays, r=19 on tracks, distinct over/under seats on dual crossovers
  const renderOrbs = createMemo<RenderOrb[]>(() =>
    computeRenderOrbs({
      anim: animNow(),
      hiddenInstanceId: props.hiddenInstanceId,
      side: props.side,
      pieceDefs: props.pieceDefs,
      cellMap: cellMap(),
      cellForecasts: cellForecasts(),
      cellDimOpacity,
      momentumTickMeta,
      shiftTouchedCellKeys,
      shiftSpotlightDim,
    }),
  );

  // Curved magenta wormhole tether arcs: visible on portal hover, ghost portal placement, OR live `portal_warp`!
  const portalTethers = createMemo<PortalTetherItem[]>(() =>
    computePortalTethers({
      anim: animNow(),
      side: props.side,
      cellMap,
      hiddenInstanceId: props.hiddenInstanceId,
      hoveredInstanceId: props.hoveredInstanceId,
      hoveredCell: props.hoveredCell,
      ghostFootprint: props.ghostFootprint,
      pieceDefs: props.pieceDefs,
    }),
  );

  // Flow beat — Enhanced Splitter Prism Squeeze & Amber-Violet Dual Burst Rays
  const flowSplitFx = createMemo<FlowSplitFxItem[]>(() => computeFlowSplitFx(animNow(), props.side));

  // Beat-synchronized chamber & flow event FX (dedicated bespoke signatures for every tile — ZERO generic ripples!)
  const beatFxItems = createMemo<BeatFxItem[]>(() =>
    computeBeatFxItems(animNow(), props.side, cellMap(), momentumTickMeta),
  );

  // Causal Reactive Core FX: Retaliation Counter-Arc (from struck front edge) & Overflow Siphon (from Shield Barrier)
  const reactiveArcFx = createMemo<ReactiveArcFxItem[]>(() =>
    computeReactiveArcFx(animNow(), props.side, vb().width, vb().height),
  );

  // Resonator True Harmonic Standing-Wave FX during `machine`
  const resonatorWaveFx = createMemo<ResonatorWaveFxItem[]>(() =>
    computeResonatorWaveFx(animNow(), props.side, cellMap()),
  );

  // Direct Causal Beams: Shield Sinks -> Barrier & Cryo Rail -> Bus -> Target
  const causalBeamsFx = createMemo<CausalBeamFxItem[]>(() =>
    computeCausalBeamsFx(animNow(), props.side, vb().height),
  );

  // Incoming Rail Cannon Damage Rays terminating cleanly AT `shieldBarrierY()`
  const incomingDamageFx = createMemo<IncomingDamageFxItem[]>(() => computeIncomingDamageFx(animNow(), props.side));

  // Impact FX: Shield Sink wave ring during `shields`
  const impactFxItems = createMemo<ImpactFxItem[]>(() => computeImpactFxItems(animNow(), props.side));

  // Next-tick clash warning cells (subtle dashed tile-outline in idle planning; amplified in Time Spine spotlight)
  const forecastClashCells = createMemo<ForecastClashCell[]>(() =>
    computeForecastClashCells(animNow(), props.nextTickPreview, props.side),
  );

  // Forecast Spotlight Causal Preview Beams (active when hovering/pinning +1, +2, or +3!)
  const forecastBeams = createMemo<ForecastBeamItem[]>(() =>
    computeForecastBeams(props.spotlightForecast, animNow(), props.nextTickPreview, props.side, vb().height),
  );

  // Ghost placement / move footprint preview with glowing magnetic snap-bridges
  const ghostFootprintData = createMemo(() =>
    computeGhostFootprintData({
      ghost: props.ghostFootprint,
      pieceDefs: props.pieceDefs,
      displayBoard: displayBoard(),
      cellMap: cellMap(),
      hiddenInstanceId: props.hiddenInstanceId,
      poweredCells: poweredCells(),
      vbWidth: vb().width,
    }),
  );

  const sinkFacingAngle = () => (props.side === "enemy" ? 180 : 0);
  const frontEdgeY = () => (props.side === "player" ? 4 : vb().height - 4);
  const boardEdgeY = () => (props.side === "player" ? 0 : vb().height);
  const shieldBarrierY = () => (props.side === "player" ? BOARD_PAD - 5 : vb().height - BOARD_PAD + 5);
  const shiftSeamFactor = (k: string) =>
    shiftTouchedCellKeys().has(k) ? clamp01((shiftProgress() - 0.82) / 0.12) : 1;
  const allowRotateBadge = () =>
    (props.showRotateAffordance ?? true) &&
    props.side === "player" &&
    !props.ghostFootprint &&
    !props.hiddenInstanceId &&
    !animNow() &&
    !props.isForecastScrub;

  // Front-edge live shield barrier state driven by true engine order
  const liveShieldPhaseInfo = createMemo(() => computeLiveShieldPhaseInfo(animNow(), props.side));

  // ---------------------------------------------------------------------------
  // Persistent Floating Callout Badges & Clash Impact Bursts (Decoupled from Short Tick Beats!)
  // NEVER read `callouts()` or `clashBursts()` inside any memo (zero EFFECT_RELAY_TEAR!).
  // ---------------------------------------------------------------------------
  const [callouts, setCallouts] = createSignal<FloatingCallout[]>([]);
  const [clashBursts, setClashBursts] = createSignal<ClashBurstItem[]>([]);
  let calloutSeq = 0;
  let clashBurstSeq = 0;
  let lastCalloutSpawnKey = "";
  const calloutTimers = new Set<ReturnType<typeof setTimeout>>();

  const clearAllCallouts = () => {
    for (const timer of calloutTimers) clearTimeout(timer);
    calloutTimers.clear();
    lastCalloutSpawnKey = "";
    setCallouts([]);
    setClashBursts([]);
  };

  const spawnCallouts = (batch: Array<Omit<FloatingCallout, "id">>) => {
    if (batch.length === 0) return;
    const spawned: FloatingCallout[] = batch.map((item) => ({
      ...item,
      id: `fc-${props.side}-${++calloutSeq}`,
    }));
    const idSet = new Set(spawned.map((c) => c.id));
    const maxDelay = spawned.reduce((m, c) => Math.max(m, c.delayMs ?? 0), 0);
    const hasClash = spawned.some((c) => c.variant === "clash");
    setCallouts((prev) => [...prev, ...spawned]);
    const timer = setTimeout(() => {
      calloutTimers.delete(timer);
      setCallouts((prev) => prev.filter((c) => !idSet.has(c.id)));
    }, (hasClash ? 1420 : 1320) + maxDelay);
    calloutTimers.add(timer);
  };

  const spawnClashBursts = (batch: Array<Omit<ClashBurstItem, "id">>) => {
    if (batch.length === 0) return;
    const spawned: ClashBurstItem[] = batch.map((item) => ({
      ...item,
      id: `cb-${props.side}-${++clashBurstSeq}`,
    }));
    const idSet = new Set(spawned.map((b) => b.id));
    const maxDelay = spawned.reduce((m, b) => Math.max(m, b.delayMs), 0);
    setClashBursts((prev) => [...prev, ...spawned]);
    const timer = setTimeout(() => {
      calloutTimers.delete(timer);
      setClashBursts((prev) => prev.filter((b) => !idSet.has(b.id)));
    }, 720 + maxDelay);
    calloutTimers.add(timer);
  };

  onSettled(() => () => {
    for (const timer of calloutTimers) clearTimeout(timer);
    calloutTimers.clear();
  });

  // Clear callouts & clash bursts whenever switching encounter or resetting cleanly to Turn 1 idle
  createEffect(
    () => `${props.encounterId ?? ""}:${props.turn === 1 && !animNow() ? "1" : "0"}`,
    (curr, prev) => {
      if (prev === undefined) return;
      const [encNow, resetNow] = curr.split(":");
      const [encPrev, resetPrev] = prev.split(":");
      if (encNow !== encPrev || (resetNow === "1" && resetPrev !== "1")) {
        clearAllCallouts();
      }
    },
  );

  // Spawn readable 1.25s floating callouts & clash impact bursts ONCE per `(tickId, phase)` transition
  createEffect(
    () => {
      const anim = animNow();
      return anim ? `${anim.tickId}:${anim.phase}` : "";
    },
    (spawnKey) => {
      if (!spawnKey || spawnKey === lastCalloutSpawnKey) return;
      const snap = untrack(() => ({
        anim: props.animation,
        side: props.side,
        pieceDefs: props.pieceDefs,
        width: vb().width,
        barrierY: shieldBarrierY(),
      }));
      const anim = snap.anim;
      if (!anim) return;
      lastCalloutSpawnKey = spawnKey;

      const { batch, burstBatch } = computePhaseCalloutsAndBursts({
        anim,
        side: snap.side,
        pieceDefs: snap.pieceDefs,
        width: snap.width,
        barrierY: snap.barrierY,
      });

      spawnClashBursts(burstBatch);
      spawnCallouts(batch);
    },
  );

  const matFill = () => (props.side === "player" ? PALETTE.mat : PALETTE.matRival);

  return (
    <svg
      class="pcb-board-svg"
      viewBox={vb().viewBox}
      onPointerLeave={() => props.onBoardLeave?.()}
      role="grid"
      aria-label={props.side === "player" ? "Player circuit board" : "Opponent circuit board"}
    >
      <defs>
        {/* 45° Ice-Blue Frozen Inner Rim Hatch */}
        <pattern
          id={`${idPrefix()}-ice-hatch`}
          width={8}
          height={8}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width={8} height={8} fill="#E4F2FA" />
          <line x1={0} y1={0} x2={0} y2={8} stroke={PALETTE.ice} stroke-width={2.6} />
        </pattern>

        {/* 45° Machined Anodized Structural Pylon Cross-Hatch */}
        <pattern
          id={`${idPrefix()}-pylon-hatch`}
          width={9}
          height={9}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width={9} height={9} fill="#CBC3B2" />
          <line x1={0} y1={0} x2={0} y2={9} stroke="#BDB4A1" stroke-width={2.6} />
          <line x1={0} y1={0} x2={9} y2={0} stroke="#BDB4A1" stroke-width={1.2} stroke-opacity={0.65} />
        </pattern>
      </defs>

      {/* =====================================================================
          LAYER 1: Flat Cutting-Mat Bed & Subtle '+' Intersection Crosshairs
         ===================================================================== */}
      <g>
        <rect x={0} y={0} width={vb().width} height={vb().height} rx={6} fill={matFill()} />

        {/* Quiet front-edge orientation hairline facing the rival (yields to active cobalt shield barrier) */}
        <Show when={!props.shieldBanner}>
          <line
            x1={BOARD_PAD}
            y1={frontEdgeY()}
            x2={vb().width - BOARD_PAD}
            y2={frontEdgeY()}
            stroke={props.side === "player" ? PALETTE.ink : PALETTE.dmg}
            stroke-width={2}
            stroke-opacity={props.side === "player" ? 0.22 : 0.35}
            stroke-linecap="round"
          />
        </Show>

        {/* Whisper-quiet hovered column guide */}
        <Show when={!props.isForecastScrub ? props.hoveredCell : null}>
          {(hc) => (
            <rect
              x={BOARD_PAD + hc().x * CELL_STRIDE - 2}
              y={BOARD_PAD - 2}
              width={CELL_SIZE + 4}
              height={rows() * CELL_SIZE + Math.max(0, rows() - 1) * GUTTER + 4}
              rx={4}
              fill="rgba(29, 28, 26, 0.035)"
              pointer-events="none"
            />
          )}
        </Show>

        {/* Subtle 8px '+' cutting-mat intersection crosshairs */}
        <g stroke={PALETTE.matMark} stroke-width={1.2} stroke-linecap="round" pointer-events="none">
          <For each={crosshairs()} keyed={(pt) => pt.key}>
            {(pt) => (
              <g>
                <line x1={pt().x - 4} y1={pt().y} x2={pt().x + 4} y2={pt().y} />
                <line x1={pt().x} y1={pt().y - 4} x2={pt().x} y2={pt().y + 4} />
              </g>
            )}
          </For>
        </g>

        {/* Machined Anodized Structural Pylons (blocked impassable cells) */}
        <For each={blockedList()} keyed={(bc) => cellKey(bc.x, bc.y)}>
          {(bc) => {
            const o = () => cellOrigin(bc().x, bc().y);
            const c = () => cellCenter(bc().x, bc().y);
            return (
              <g pointer-events="none">
                <rect
                  x={o().x + 2}
                  y={o().y + 3.5}
                  width={CELL_SIZE - 4}
                  height={CELL_SIZE - 4}
                  rx={6}
                  fill="#ADA491"
                />
                <rect
                  x={o().x + 3}
                  y={o().y + 3}
                  width={CELL_SIZE - 6}
                  height={CELL_SIZE - 6}
                  rx={5.5}
                  fill={`url(#${idPrefix()}-pylon-hatch)`}
                  stroke="#8A8272"
                  stroke-width={1.8}
                />
                <rect
                  x={o().x + 11}
                  y={o().y + 11}
                  width={CELL_SIZE - 22}
                  height={CELL_SIZE - 22}
                  rx={3}
                  fill="none"
                  stroke="#9C9482"
                  stroke-width={1.2}
                />
                <line
                  x1={c().x - 13}
                  y1={c().y - 13}
                  x2={c().x + 13}
                  y2={c().y + 13}
                  stroke="#8A8272"
                  stroke-width={2.2}
                  stroke-linecap="round"
                  stroke-opacity={0.62}
                />
                <line
                  x1={c().x + 13}
                  y1={c().y - 13}
                  x2={c().x - 13}
                  y2={c().y + 13}
                  stroke="#8A8272"
                  stroke-width={2.2}
                  stroke-linecap="round"
                  stroke-opacity={0.62}
                />
                <For each={PYLON_SCREWS} keyed={(s) => s.key}>
                  {(s) => (
                    <rect
                      x={o().x + s().dx - 2}
                      y={o().y + s().dy - 2}
                      width={4}
                      height={4}
                      rx={1}
                      fill="#5C584F"
                    />
                  )}
                </For>
              </g>
            );
          }}
        </For>
      </g>

      {/* =====================================================================
          LAYER 2: Dashed Footprint of Currently Dragged Board Piece
         ===================================================================== */}
      <Show when={hiddenPieceGroup()}>
        {(hg) => (
          <path
            d={hg().slabPath}
            fill="rgba(251, 250, 246, 0.32)"
            stroke={PALETTE.ink3}
            stroke-width={1.6}
            stroke-dasharray="6 5"
            pointer-events="none"
          />
        )}
      </Show>

      {/* =====================================================================
          LAYER 3: Merged Polyomino Ceramic Slabs + Enlarged Machine Chambers
          (Unified animated assemblies for `shift` rotate / lift-out / seat-down!)
         ===================================================================== */}
      <PcbPieceLayer
        side={props.side}
        isForecastScrub={props.isForecastScrub}
        idPrefix={idPrefix()}
        hoveredInstanceId={props.hoveredInstanceId}
        justPlacedId={props.justPlacedId}
        justFlippedId={props.justFlippedId}
        justFlippedSeq={props.justFlippedSeq}
        rotatingHint={props.rotatingHint}
        animNow={animNow()}
        cellMap={cellMap()}
        isCellVisiblyFrozen={isCellVisiblyFrozen}
        poweredCells={poweredCells()}
        seamAnalysis={seamAnalysis()}
        orbOccupiedCells={orbOccupiedCells()}
        transformingCellKeys={transformingCellKeys()}
        harmonicResonatingIds={harmonicResonatingIds()}
        wrapperEchoPairs={wrapperEchoPairs()}
        shuttleSlideByPiece={shuttleSlideByPiece()}
        combiningCellKeys={combiningCellKeys()}
        momentumFlashMap={momentumFlashMap()}
        momentumFlashKeys={momentumFlashKeys()}
        resonatorFlashKeys={resonatorFlashKeys()}
        retaliationChargeState={retaliationChargeState()}
        activeSkimMap={activeSkimMap()}
        activeAltFlipMap={activeAltFlipMap()}
        componentActionAnim={componentActionAnim()}
        shiftProgress={shiftProgress()}
        shiftSpotlightDim={shiftSpotlightDim()}
        preShiftEnemyPowered={preShiftEnemyPowered()}
        renderedPieces={renderedPieces()}
        cellEchoes={cellEchoes()}
        cellForecasts={cellForecasts()}
        allowRotateBadge={allowRotateBadge()}
        sinkFacingAngle={sinkFacingAngle()}
        matFill={matFill()}
      />

      {/* =====================================================================
          LAYERS 4, 4B, 4C: Port Seams/Nozzles, Scrub Trails, Portal Tethers
         ===================================================================== */}
      <PcbPreOrbOverlaysLayer
        animNow={animNow()}
        scrubTrails={props.scrubTrails}
        cellForecasts={cellForecasts()}
        cellDimOpacity={cellDimOpacity}
        shiftSpotlightDim={shiftSpotlightDim()}
        shiftTouchedCellKeys={shiftTouchedCellKeys()}
        staticJoinedSeams={staticJoinedSeams()}
        staticOpenOuts={staticOpenOuts()}
        staticOpenIns={staticOpenIns()}
        portalTethers={portalTethers()}
        shiftSeamFactor={shiftSeamFactor}
        matFill={matFill()}
      />

      {/* =====================================================================
          LAYER 5: Live Orbs (r=19 on tracks, r=18 inside Full-Bleed Machine Bays!)
         ===================================================================== */}
      <g pointer-events="none">
        <For each={renderOrbs()} keyed={(orb) => orb.key}>
          {(orb) => (
            <OrbNode
              x={orb().x}
              y={orb().y}
              value={orb().value}
              radius={orb().radius}
              scale={orb().scale}
              opacity={orb().opacity}
              headings={orb().headings}
              forecastScrub={props.isForecastScrub}
              layer={orb().layer}
              momentumStreak={orb().momentumStreak}
              motionAngleDeg={orb().motionAngleDeg}
              motionWakeAlpha={orb().motionWakeAlpha}
            />
          )}
        </For>
      </g>

      {/* =====================================================================
          LAYERS 5.5, 5.6, 5B: Mismatch Seams, Recent Shift Highlights, Forecast Beams
         ===================================================================== */}
      <PcbPostOrbOverlaysLayer
        side={props.side}
        spotlightForecast={props.spotlightForecast}
        vb={vb()}
        animNow={animNow()}
        cellDimOpacity={cellDimOpacity}
        shiftSpotlightDim={shiftSpotlightDim()}
        shiftTouchedCellKeys={shiftTouchedCellKeys()}
        staticMismatches={staticMismatches()}
        recentShiftItems={recentShiftItems()}
        forecastClashCells={forecastClashCells()}
        forecastBeams={forecastBeams()}
        frontEdgeY={frontEdgeY()}
        boardEdgeY={boardEdgeY()}
        shieldBarrierY={shieldBarrierY()}
        shiftSeamFactor={shiftSeamFactor}
      />

      {/* =====================================================================
          LAYER 6: True Engine-Order Choreography FX (Flow, Beats, Clashes, Reactive, Resonator)
         ===================================================================== */}
      <PcbBeatFxLayer
        vb={vb()}
        flowSplitFx={flowSplitFx()}
        beatFxItems={beatFxItems()}
        clashBursts={clashBursts()}
        reactiveArcFx={reactiveArcFx()}
        resonatorWaveFx={resonatorWaveFx()}
      />

      {/* =====================================================================
          LAYERS 6 (Combat Beams / Shift), 6B (Shield Barrier), 6C (Incoming Damage), 6D (Callouts)
         ===================================================================== */}
      <PcbCombatFxLayer
        side={props.side}
        shieldBanner={props.shieldBanner}
        vb={vb()}
        idPrefix={idPrefix()}
        animNow={animNow()}
        shiftProgress={shiftProgress()}
        shiftFxItems={shiftFxItems()}
        causalBeamsFx={causalBeamsFx()}
        incomingDamageFx={incomingDamageFx()}
        impactFxItems={impactFxItems()}
        boardEdgeY={boardEdgeY()}
        shieldBarrierY={shieldBarrierY()}
        liveShieldPhaseInfo={liveShieldPhaseInfo()}
        callouts={callouts()}
      />

      {/* =====================================================================
          LAYER 7: Ghost Placement / Move Footprint + Glowing Magnetic Snap-Bridges
         ===================================================================== */}
      <PcbGhostOverlayLayer ghostFootprintData={ghostFootprintData()} />

      {/* =====================================================================
          LAYER 8: Interactive Pointer Hit Targets (Seamless Across Gutters)
         ===================================================================== */}
      <g>
        <For each={gridCells()} keyed={(cell) => cellKey(cell.x, cell.y)}>
          {(cell) => {
            const orig = () => cellOrigin(cell().x, cell().y);
            const hasDraggablePiece = () => {
              if (props.side !== "player" || props.ghostFootprint || props.isForecastScrub) return false;
              const ref = cellMap().get(cellKey(cell().x, cell().y));
              return Boolean(ref && !ref.piece.locked);
            };
            const isLockedPiece = () => {
              if (props.side !== "player" || props.ghostFootprint || props.isForecastScrub) return false;
              const ref = cellMap().get(cellKey(cell().x, cell().y));
              return Boolean(ref && ref.piece.locked);
            };
            const isBlocked = () => blockedSet().has(cellKey(cell().x, cell().y));
            return (
              <rect
                class={[
                  "pcb-hit-cell",
                  {
                    "pcb-hit-cell--grab": hasDraggablePiece(),
                    "pcb-hit-cell--locked": isLockedPiece(),
                    "pcb-hit-cell--blocked": isBlocked(),
                  },
                ]}
                x={orig().x - GUTTER / 2}
                y={orig().y - GUTTER / 2}
                width={CELL_STRIDE}
                height={CELL_STRIDE}
                fill="transparent"
                onPointerDown={(e) => props.onCellPointerDown?.(cell().x, cell().y, e)}
                onPointerEnter={(e) => props.onCellPointerEnter?.(cell().x, cell().y, e)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  props.onCellContextMenu?.(cell().x, cell().y, e);
                }}
              />
            );
          }}
        </For>
      </g>

      {/* =====================================================================
          LAYER 9: Contextual Intro Orientation Key-Chips (L2 Rotate / L3 Flip)
         ===================================================================== */}
      <PcbIntroCuesLayer introElbowCues={introElbowCues()} onFlipPiece={props.onFlipPiece} />
    </svg>
  );
}
