// Game state -> 3D scene (pure data: no three.js, no DOM). One call per frame turns the boards, the
// tick animation beat and the clock into what Board3DEngine draws: placements, mechanism states, orbs,
// and the anchors of the HUD overlay's crisp 2D badges.
//
// The choreography follows the engine-order beats of `TickAnimationState`:
//   flow            orbs roll rest -> port seam -> rest along the tiles' own rails (tileStations.ts):
//                   cores kick their orb out of the dish, splitters part it at the prow, gates swing
//                   behind the orb that left, the Shuttle's tunnel flares and grows its orb
//   shields         Aegis Clamps grip and raise their barrier (held while the shield lasts)
//   offense_*       Rail Cannons recoil and fire a bolt across the lane at the opposing board
//   machine         new orbs condense in the dishes, the Shuttle carriage slides, the Resonator rings
//   shift           (scripted rival changes: the rival board swaps to its new layout)
// The adapter keeps a little memory between frames (orb spin, the Alternator cam's turn count, which orbs
// the Shuttle grew), so motion carries over from one tick to the next without a snap.
import { DIR_DELTA, OPPOSITE, getCrossoverConfig, transformDir } from "../../engine/geometry";
import type { BoardState, Direction, Orb, PieceDefs, TickEvent } from "../../engine/types";
import { buildPreShiftEnemyBoard } from "../pcb/pcbTypes";
import { offensePhaseFor, phaseIndex, phasePassed, phaseReached } from "../uiTypes";
import type { TickAnimationPhase, TickAnimationState } from "../uiTypes";
import { KIT_SPEC, tileMeta } from "./assetMeta";
import { advanceRoll, cellToWorld } from "./boardCoords";
import type { Quat } from "./boardCoords";
import { alternatorActiveDir, mapBoard, worldSide } from "./pieceMapping";
import type { BoardMapping, CellMapping } from "./pieceMapping";
import { cellRoute, flowMove, moveAt, restPoint } from "./tileStations";
import type { CellRoute, FlowLeg, FlowMove, MovePoint } from "./tileStations";
import { clamp01, easeOutBack, easeOutCubic, lerp, proximityPulse, rideZ, rollRadius, smooth } from "./trackMath";
import type { BoardSide, BoardSize, Orb3D, PlacedTile3D, TileMechanismState } from "./types";

// ---------------------------------------------------------------------------------------------
// inputs / outputs
// ---------------------------------------------------------------------------------------------

export interface SceneInput {
  readonly size: BoardSize;
  readonly pieceDefs: PieceDefs;
  /** The boards shown while no tick animates (live, or a projected forecast). */
  readonly boards: Readonly<Record<BoardSide, BoardState>>;
  /** Shield each fighter holds right now (an Aegis barrier that fired last tick stays up while it lasts). */
  readonly shields: Readonly<Record<BoardSide, number>>;
  readonly anim: TickAnimationState | null;
  /** A player piece lifted by a drag (not drawn). */
  readonly hiddenInstanceId?: string | null;
  /** Events of the last resolved tick (which clamps hold a barrier while idle). */
  readonly lastTickEvents?: readonly TickEvent[] | null;
  /** Seconds, any monotonic clock: ripples and shimmers. */
  readonly time: number;
}

/** A value badge of the HUD, anchored to an orb (world space). */
export interface OrbBadge {
  readonly key: string;
  readonly side: BoardSide;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly value: number;
  readonly streak: number;
  readonly opacity: number;
}

/** A short label over a tile drawn on a stand-in model. */
export interface TileBadge {
  readonly key: string;
  readonly side: BoardSide;
  readonly x: number;
  readonly y: number;
  readonly label: string;
}

export interface SceneFrame {
  readonly tiles: readonly PlacedTile3D[];
  /** Changes only when a board's layout does (same array otherwise: cheap to diff). */
  readonly tilesKey: string;
  readonly mechanisms: ReadonlyMap<string, TileMechanismState>;
  readonly orbs: readonly Orb3D[];
  readonly orbBadges: readonly OrbBadge[];
  readonly tileBadges: readonly TileBadge[];
  /** Anything in the frame moves on its own (the host keeps drawing frames while true). */
  readonly animating: boolean;
}

// ---------------------------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------------------------

const SIDES: readonly BoardSide[] = ["enemy", "player"];
const SPEC = KIT_SPEC;
const ROLL = rollRadius(SPEC);
const GROW = tileMeta("shuttle_2x").anchors.grow;
const SPLIT_AT = 0.3;

/** Size class of an orb from its value (the kit marble is a 2-orb). */
export function valueScale(value: number): number {
  return Math.min(1.15, Math.max(0.9, 0.92 + 0.07 * Math.log2(Math.max(1, value))));
}

/** Charge emission of an orb from its value. */
function valueGlow(value: number): number {
  return Math.min(0.55, 0.14 + 0.06 * Math.log2(Math.max(1, value)));
}

function hashQuat(id: number): Quat {
  // a deterministic, well spread orientation per orb (so no two orbs show the same clouds)
  const h = (n: number): number => {
    const x = Math.sin(id * 12.9898 + n * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  const u1 = h(1), u2 = h(2) * Math.PI * 2, u3 = h(3) * Math.PI * 2;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  return [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
}

const key2 = (x: number, y: number): string => `${x},${y}`;

interface Timing {
  readonly anim: TickAnimationState;
  readonly dur: number;
}

/** Seconds since `at` (0..1) of beat `phase` (negative before; undefined: the beat does not play). */
function since(t: Timing, phase: TickAnimationPhase, at = 0): number | undefined {
  const w = t.anim.phaseWindows[phase];
  if (!w) return undefined;
  return (t.anim.progress - (w.start + at * (w.end - w.start))) * t.dur;
}

/** Local progress of a beat: 0 before, its own progress during, 1 after (skipped beats: by order). */
function beatT(t: Timing, phase: TickAnimationPhase): number {
  if (t.anim.phase === phase) return clamp01(t.anim.phaseProgress);
  return phaseIndex(t.anim.phase) > phaseIndex(phase) ? 1 : 0;
}

/** Overall progress between the end of `a` and the start of `b` (0..1). */
function between(t: Timing, a: TickAnimationPhase, b: TickAnimationPhase): number {
  const wa = t.anim.phaseWindows[a], wb = t.anim.phaseWindows[b];
  const p0 = wa ? wa.end : 0, p1 = wb ? wb.start : 1;
  if (p1 <= p0 + 1e-6) return t.anim.progress >= p1 ? 1 : 0;
  return clamp01((t.anim.progress - p0) / (p1 - p0));
}

// ---------------------------------------------------------------------------------------------
// the adapter
// ---------------------------------------------------------------------------------------------

interface SpinMemo {
  q: Quat;
  /** Orientation at the start of `move`. */
  q0: Quat;
  /** A move still to be rolled to its end (the last flow frame drawn may stop short of it). */
  move: FlowMove | null;
  d: number;
}

interface OrbOnTile {
  /** Arc length along the tile's route (may be < 0 before it, > length past it). */
  readonly s: number;
  readonly route: CellRoute;
  readonly moving: boolean;
  readonly scale: number;
  readonly opacity: number;
  /** Seconds since the orb passed the end of this route (negative before). */
  readonly sinceExit?: number;
}

interface Ctx {
  readonly side: BoardSide;
  readonly mapping: BoardMapping;
  readonly t: Timing | null;
  readonly orbs: Orb3D[];
  readonly badges: OrbBadge[];
  /** Orbs per tile id (for the proximity-driven mechanisms). */
  readonly onTile: Map<string, OrbOnTile[]>;
}

export class SceneAdapter {
  private readonly mapCache = new WeakMap<BoardState, { hidden: string | null; mapping: BoardMapping }>();
  private preShift: { tickId: number; board: BoardState } | null = null;
  private readonly spin = new Map<number, SpinMemo>();
  private readonly grown = new Set<number>();
  private readonly altTurns = new Map<string, number>();
  private readonly altPending = new Map<string, number>();
  private lastTilesKey = "";
  private lastTiles: readonly PlacedTile3D[] = [];

  /** The 3D view of the game at this instant. */
  frame(input: SceneInput): SceneFrame {
    const anim = input.anim;
    const t: Timing | null = anim ? { anim, dur: Math.max(0.05, anim.durationMs / 1000) } : null;
    this.commitAlternators(anim);

    const mappings = {} as Record<BoardSide, BoardMapping>;
    for (const side of SIDES) mappings[side] = this.mapping(side, this.displayBoard(side, input), input);

    const tilesKey = SIDES.map((s) => mappings[s].tiles.map((p) => `${p.id}|${p.assetId}|${p.x},${p.y}|${p.quarterTurnsCCW}|${p.flipped ? 1 : 0}|${p.locked ? 1 : 0}|${p.dimmed ? 1 : 0}`).join(";")).join("#");
    if (tilesKey !== this.lastTilesKey) {
      this.lastTilesKey = tilesKey;
      this.lastTiles = SIDES.flatMap((s) => mappings[s].tiles);
    }

    const orbs: Orb3D[] = [], badges: OrbBadge[] = [], tileBadges: TileBadge[] = [];
    const mechanisms = new Map<string, TileMechanismState>();
    for (const side of SIDES) {
      const ctx: Ctx = { side, mapping: mappings[side], t, orbs, badges, onTile: new Map() };
      if (t && anim && anim.phase === "flow") this.flowOrbs(ctx, input, t);
      else this.restingOrbs(ctx, input);
      this.mechanisms(ctx, input, mechanisms);
      for (const m of mappings[side].cells.values()) if (m.badge) tileBadges.push({ key: `${side}:${m.x},${m.y}`, side, x: m.x, y: m.y, label: m.badge });
    }
    if (!anim) this.settleSpins();
    return { tiles: this.lastTiles, tilesKey, mechanisms, orbs, orbBadges: badges, tileBadges, animating: !!anim };
  }

  // ---- boards ---------------------------------------------------------------------------------

  private displayBoard(side: BoardSide, input: SceneInput): BoardState {
    const anim = input.anim;
    if (!anim) return input.boards[side];
    if (anim.phase === "flow") return anim.prevState[side].board;
    if (side === "enemy" && anim.hasShift && anim.phase !== "shift") {
      if (!this.preShift || this.preShift.tickId !== anim.tickId) {
        this.preShift = { tickId: anim.tickId, board: buildPreShiftEnemyBoard(anim.prevState.enemy.board, anim.nextState.enemy.board, anim.events, input.pieceDefs) };
      }
      return this.preShift.board;
    }
    return anim.nextState[side].board;
  }

  private mapping(side: BoardSide, board: BoardState, input: SceneInput): BoardMapping {
    const hidden = side === "player" ? input.hiddenInstanceId ?? null : null;
    const hit = this.mapCache.get(board);
    if (hit && hit.hidden === hidden && hit.mapping.side === side) return hit.mapping;
    const mapping = mapBoard(side, board, input.pieceDefs, { hiddenInstanceId: hidden });
    this.mapCache.set(board, { hidden, mapping });
    return mapping;
  }

  // ---- routes ---------------------------------------------------------------------------------

  /** Where an orb resting on `m` came in and will go out. */
  private restRoute(m: CellMapping, inDir: Direction | null = null, lane: "A" | "B" = "A"): CellRoute {
    if (m.cellDef?.kind === "crossover" && m.piece) {
      const cfg = getCrossoverConfig(m.cellDef), l = lane === "A" ? cfg.laneA : cfg.laneB, p = m.piece;
      return cellRoute(m, transformDir(l.in, p.rotation, !!p.flipped), transformDir(l.out, p.rotation, !!p.flipped));
    }
    const out = alternatorActiveDir(m) ?? m.ports.outs[0] ?? null;
    return cellRoute(m, inDir ?? m.ports.ins[0] ?? null, out);
  }

  /** The route an orb leaving `m` through `outDir` was on. */
  private leaveRoute(m: CellMapping, outDir: Direction): CellRoute {
    if (m.cellDef?.kind === "crossover" && m.piece) {
      const cfg = getCrossoverConfig(m.cellDef), p = m.piece;
      for (const l of [cfg.laneA, cfg.laneB]) {
        if (transformDir(l.out, p.rotation, !!p.flipped) === outDir) return cellRoute(m, transformDir(l.in, p.rotation, !!p.flipped), outDir);
      }
    }
    return cellRoute(m, m.ports.ins[0] ?? null, outDir);
  }

  /** The route an orb entering `m` through `inDir` rolls onto. */
  private enterRoute(m: CellMapping, inDir: Direction): CellRoute {
    if (m.cellDef?.kind === "crossover" && m.piece) {
      const cfg = getCrossoverConfig(m.cellDef), p = m.piece;
      for (const l of [cfg.laneA, cfg.laneB]) {
        if (transformDir(l.in, p.rotation, !!p.flipped) === inDir) return cellRoute(m, inDir, transformDir(l.out, p.rotation, !!p.flipped));
      }
    }
    const out = alternatorActiveDir(m) ?? m.ports.outs[0] ?? null;
    return cellRoute(m, inDir, m.assetId === "rail_cannon" || m.assetId === "aegis_clamp" ? null : out);
  }

  // ---- orbs -----------------------------------------------------------------------------------

  private height(route: CellRoute, s: number, scale: number): number {
    // (an orb too small to span the rails, while it shrinks away, sinks between them)
    const r = SPEC.marbleR * scale, ride = rideZ(SPEC, Math.max(r, SPEC.railGauge / 2 - SPEC.railR + 1e-4));
    if (route.seat === "dish") {
      const k = smooth((s - route.seatS) / 0.17);
      const seat = route.seatZ + (scale - 1) * SPEC.marbleR;
      return lerp(seat, ride, k) + Math.sin(Math.PI * k) * 0.03;
    }
    if (route.seat === "cup") {
      const k = smooth((route.seatS - s) / 0.12);
      return lerp(route.seatZ + (scale - 1) * SPEC.marbleR, ride, k);
    }
    return ride;
  }

  private world(side: BoardSide, x: number, y: number, z: number, input: SceneInput): { x: number; y: number; z: number } {
    return cellToWorld(input.size, side, x, y, 0, 0, z);
  }

  private pushOrb(ctx: Ctx, input: SceneInput, o: {
    id: number; key: string; value: number; streak?: number; x: number; y: number; route: CellRoute; s: number; scale: number; opacity: number; q: Quat;
    glow?: number; hot?: number; seated?: number;
  }): void {
    const z = this.height(o.route, o.s, o.scale);
    const w = this.world(ctx.side, o.x, o.y, z, input);
    const seat = o.route.seat;
    const seated = o.seated ?? (seat ? clamp01(1 - Math.abs(o.s - o.route.seatS) / 0.1) : 0);
    const below = seat === "dish" && seated > 0.5 ? 0 : 2;
    ctx.orbs.push({
      x: w.x, y: w.y, z: w.z,
      radiusScale: o.scale,
      opacity: o.opacity,
      glow: o.glow ?? valueGlow(o.value),
      hot: o.hot ?? clamp01((Math.log2(Math.max(1, o.value)) - 1) / 4),
      below,
      seated,
      seatKind: seat === "cup" ? "cup" : "dish",
      quaternion: o.q,
    });
    if (o.opacity > 0.05) ctx.badges.push({ key: o.key, side: ctx.side, x: w.x, y: w.y + SPEC.marbleR * o.scale, z: w.z, value: o.value, streak: o.streak ?? 0, opacity: clamp01(o.opacity) });
  }

  private note(ctx: Ctx, m: CellMapping, entry: OrbOnTile): void {
    const list = ctx.onTile.get(m.tileId);
    if (list) list.push(entry);
    else ctx.onTile.set(m.tileId, [entry]);
  }

  private restQuat(id: number): Quat {
    const memo = this.spin.get(id);
    if (!memo) return hashQuat(id);
    if (memo.move) this.finishSpin(memo);
    return memo.q;
  }

  private finishSpin(memo: SpinMemo): void {
    if (!memo.move) return;
    memo.q = this.rollAlong(memo.move, memo.d, memo.move.length, [...memo.q] as Quat);
    memo.q0 = [...memo.q] as Quat;
    memo.move = null;
    memo.d = 0;
  }

  /** Rolls `q` along `move` from `d0` to `d1`. */
  private rollAlong(move: FlowMove, d0: number, d1: number, q: Quat): Quat {
    if (d1 <= d0) return q;
    const steps = Math.max(1, Math.ceil((d1 - d0) / 0.025));
    const a: MovePoint = { x: 0, y: 0, tx: 1, ty: 0, leg: 0, s: 0 }, b: MovePoint = { x: 0, y: 0, tx: 1, ty: 0, leg: 0, s: 0 };
    moveAt(move, d0, a);
    for (let i = 1; i <= steps; i++) {
      moveAt(move, d0 + ((d1 - d0) * i) / steps, b);
      advanceRoll(q, b.x - a.x, b.y - a.y, ROLL);
      a.x = b.x; a.y = b.y;
    }
    return q;
  }

  /** Orientation of an orb `d` along `move` (from its spin at the start of the move). */
  private movingQuat(id: number, move: FlowMove, d: number): Quat {
    let memo = this.spin.get(id);
    if (memo && memo.move && memo.move !== move) this.finishSpin(memo);
    if (!memo) {
      const q = hashQuat(id);
      memo = { q, q0: [...q] as Quat, move: null, d: 0 };
      this.spin.set(id, memo);
    }
    if (memo.move !== move) {
      memo.move = move;
      memo.q0 = [...memo.q] as Quat;
      memo.d = 0;
    }
    if (d < memo.d) {
      // a step back (a replay restarting): roll again from the orientation the move started with
      memo.q = [...memo.q0] as Quat;
      memo.d = 0;
    }
    memo.q = this.rollAlong(move, memo.d, d, memo.q);
    memo.d = d;
    return memo.q;
  }

  private settleSpins(): void {
    for (const memo of this.spin.values()) this.finishSpin(memo);
    if (this.spin.size > 512) {
      const keep = [...this.spin.entries()].slice(-256);
      this.spin.clear();
      for (const [k, v] of keep) this.spin.set(k, v);
    }
  }

  private orbScale(o: Orb): number {
    return this.grown.has(o.id) ? Math.max(valueScale(o.value), GROW) : valueScale(o.value);
  }

  /** Orbs at rest on the shown board (and, after `flow`, the tick's late choreography). */
  private restingOrbs(ctx: Ctx, input: SceneInput): void {
    const { side, mapping, t } = ctx;
    const anim = t?.anim ?? null;
    // what this tick did, by orb (only after flow)
    const produced = new Map<number, string>(), released = new Set<number>(), warped = new Map<number, { fromX: number; fromY: number }>();
    const transforms = new Map<number, { from: number; to: number; streak?: number }>();
    const enteredFrom = new Map<number, Direction>();
    const consumed: { ev: Extract<TickEvent, { type: "orb_move" }>; phase: TickAnimationPhase }[] = [];
    if (anim) {
      const sinkPhase = new Map<string, TickAnimationPhase>();
      for (const ev of anim.events) {
        switch (ev.type) {
          case "produce":
            if (ev.side === side) produced.set(ev.orbId, ev.source ?? "producer");
            break;
          case "accumulate_release":
            if (ev.side === side) released.add(ev.orbId);
            break;
          case "portal_warp":
          case "wrapper_echo":
            if (ev.side === side) warped.set(ev.orbId, { fromX: ev.fromX, fromY: ev.fromY });
            break;
          case "transform":
            if (ev.side === side) transforms.set(ev.orbId, { from: ev.fromValue, to: ev.toValue, streak: ev.momentumStreak });
            break;
          case "harmonic_resonate":
            if (ev.side === side) for (const c of ev.cells) transforms.set(c.orbId, { from: c.fromValue, to: c.toValue });
            break;
          case "shuttle_slide":
            if (ev.side === side) {
              transforms.set(ev.orbId, { from: ev.fromValue, to: ev.toValue });
              this.grown.add(ev.orbId);
            }
            break;
          case "shield":
            if (ev.side === side) sinkPhase.set(key2(ev.x, ev.y), "shields");
            break;
          case "damage":
            if (ev.sourceSide === side) sinkPhase.set(key2(ev.x, ev.y), offensePhaseFor(anim, side));
            break;
          case "slow_hit":
          case "slow_miss":
            if (ev.sourceSide === side) sinkPhase.set(key2(ev.fromX, ev.fromY), offensePhaseFor(anim, side));
            break;
          case "mana_gain":
          case "accumulate_charge":
            if (ev.side === side) sinkPhase.set(key2(ev.x, ev.y), "machine");
            break;
          default:
            break;
        }
      }
      for (const ev of anim.events) {
        if (ev.type !== "orb_move" || ev.side !== side) continue;
        enteredFrom.set(ev.orbId, OPPOSITE[ev.dir]);
        const ph = sinkPhase.get(key2(ev.toX, ev.toY));
        if (ph) consumed.push({ ev, phase: ph });
        else if (warped.has(ev.orbId) === false) {
          const m = mapping.cells.get(key2(ev.toX, ev.toY));
          if (m && (m.kind === "portal_in" || m.kind === "wrapper_out")) consumed.push({ ev, phase: "machine" });
        }
      }
    }
    const machineStarted = anim ? phaseReached(anim, "machine") : true;
    const machineDone = anim ? phasePassed(anim, "machine") : true;
    const machineT = t ? beatT(t, "machine") : 1;

    for (const m of mapping.cells.values()) {
      const st = m.piece?.cellStates[m.cellIndex];
      if (!st) continue;
      const lanes: [Orb | null, "A" | "B"][] = [[st.orb, "A"], [m.kind === "crossover" ? st.secondaryOrb : null, "B"]];
      for (const [orb, lane] of lanes) {
        if (!orb) continue;
        let opacity = 1, scale = this.orbScale(orb), value = orb.value, streak = orb.momentumStreak ?? 0;
        if (anim) {
          const src = produced.get(orb.id);
          if ((src !== undefined || released.has(orb.id)) && !machineStarted) continue;
          if (warped.has(orb.id) && !machineDone && machineT < 0.5) continue;
          if (src !== undefined || released.has(orb.id)) {
            const pt = clamp01((machineT - (src === "resonator" ? 0.3 : 0)) / 0.7);
            opacity = clamp01(pt / 0.25);
            scale *= lerp(0.25, 1, easeOutBack(pt));
          } else if (warped.has(orb.id) && !machineDone) {
            const g = clamp01((machineT - 0.5) / 0.5);
            opacity = g;
            scale *= lerp(0.2, 1, easeOutBack(g));
          }
          const tr = transforms.get(orb.id);
          if (tr && (!machineStarted || machineT < 0.22)) {
            value = tr.from;
            if (tr.streak != null) streak = Math.max(0, tr.streak - 1);
          }
          if (tr && machineStarted && machineT >= 0.22 && machineT < 1) scale *= lerp(1.18, 1, easeOutCubic((machineT - 0.22) / 0.78));
        }
        const route = this.restRoute(m, enteredFrom.get(orb.id) ?? null, lane);
        let s = route.restS;
        if (m.kind === "crossover" && lane === "B" && st.orb) s = route.length * 0.3; // two orbs on a crossover: apart
        const p = restPoint({ ...route, restS: s });
        this.pushOrb(ctx, input, { id: orb.id, key: `${side}:${orb.id}`, value, streak, x: p.x, y: p.y, route, s, scale, opacity, q: this.restQuat(orb.id) });
        this.note(ctx, m, { s, route, moving: false, scale, opacity });
      }
    }

    // orbs that rolled into a sink this tick: seated in the cup until their beat, then spent
    if (!anim || !t) return;
    for (const { ev, phase } of consumed) {
      const m = mapping.cells.get(key2(ev.toX, ev.toY));
      if (!m) continue;
      const route = this.enterRoute(m, OPPOSITE[ev.dir]);
      const reached = phaseReached(anim, phase), local = beatT(t, phase);
      if (reached && local >= 1) continue;
      const dive = reached ? clamp01(local / 0.55) : 0;
      if (dive >= 1) continue;
      const scale = valueScale(ev.value) * lerp(1, 0.45, easeOutCubic(dive));
      const opacity = 1 - smooth((dive - 0.35) / 0.65);
      const p = restPoint(route);
      const charge = phase === "shields" ? 0 : between(t, "flow", phase);
      this.pushOrb(ctx, input, {
        id: ev.orbId, key: `${side}:${ev.orbId}:sink`, value: ev.value, x: p.x, y: p.y, route, s: route.restS, scale, opacity, q: this.restQuat(ev.orbId),
        glow: valueGlow(ev.value) + 0.6 * charge, hot: Math.max(clamp01((Math.log2(Math.max(1, ev.value)) - 1) / 4), charge),
      });
      this.note(ctx, m, { s: route.restS, route, moving: false, scale, opacity });
    }
  }

  /** `flow`: every orb rolls one tile, rest -> port seam -> rest. */
  private flowOrbs(ctx: Ctx, input: SceneInput, t: Timing): void {
    const { side, mapping } = ctx;
    const anim = t.anim;
    const raw = clamp01(anim.phaseProgress), u = smooth(raw);
    const moved = new Set<number>();
    const splits = new Map<string, Extract<TickEvent, { type: "split" }>>();
    const splitChildren = new Set<number>();
    const skimChildren = new Set<number>();
    const clashCells = new Set<string>();
    const moveDests = new Set<string>();
    for (const ev of anim.events) {
      if (ev.type === "split" && ev.side === side) {
        splits.set(key2(ev.x, ev.y), ev);
        splitChildren.add(ev.orbId);
        splitChildren.add(ev.secondaryOrbId);
      } else if (ev.type === "skim" && ev.side === side) skimChildren.add(ev.skimOrbId);
      else if (ev.type === "orb_move" && ev.side === side) moveDests.add(key2(ev.toX, ev.toY));
    }
    for (const ev of anim.events) if (ev.type === "orb_clash" && ev.side === side && !ev.lane) clashCells.add(key2(ev.x, ev.y));
    const clashScale = raw < 0.46 ? 1 : lerp(1.15, 0.3, clamp01((raw - 0.46) / 0.22));
    const clashOpacity = raw < 0.46 ? 1 : 1 - easeOutCubic(clamp01((raw - 0.46) / 0.22));
    const prevStreak = new Map<number, number>();
    for (const m of mapping.cells.values()) {
      const o = m.piece?.cellStates[m.cellIndex]?.orb;
      if (o?.momentumStreak) prevStreak.set(o.id, o.momentumStreak);
    }

    const leaving = (ev: { orbId: number; fromX: number; fromY: number; value: number }, dir: Direction, then: (route: CellRoute, from: CellMapping) => void): void => {
      const from = mapping.cells.get(key2(ev.fromX, ev.fromY));
      if (from) then(this.leaveRoute(from, dir), from);
    };

    // the parent orb of each split: rolls up to the prow, squeezes, parts
    for (const [, ev] of splits) {
      const m = mapping.cells.get(key2(ev.x, ev.y));
      if (!m || raw >= SPLIT_AT) continue;
      moved.add(ev.orbId);
      const route = this.leaveRoute(m, ev.primaryDir);
      const hitS = m.assetId === "splitter" ? Math.max(route.restS, splitHitS(route) - SPEC.marbleR * 0.6) : route.length / 2;
      const k = smooth(raw / SPLIT_AT), s = lerp(route.restS, hitS, k);
      const move = flowMove([{ route, s0: route.restS, s1: hitS }]);
      const p = moveAt(move, s - route.restS);
      this.pushOrb(ctx, input, {
        id: ev.orbId, key: `${side}:${ev.orbId}`, value: ev.inputValue, streak: prevStreak.get(ev.orbId), x: p.x, y: p.y, route, s,
        scale: valueScale(ev.inputValue) * lerp(1, 0.86, smooth((raw - 0.18) / 0.12)), opacity: 1, q: this.movingQuat(ev.orbId, move, s - route.restS),
      });
      this.note(ctx, m, { s, route, moving: true, scale: 1, opacity: 1 });
    }

    for (const ev of anim.events) {
      if (ev.type === "orb_move" && ev.side === side) {
        moved.add(ev.orbId);
        const from = mapping.cells.get(key2(ev.fromX, ev.fromY));
        const to = mapping.cells.get(key2(ev.toX, ev.toY));
        if (!from || !to) continue;
        const split = splits.get(key2(ev.fromX, ev.fromY));
        const isSplitChild = !!split && splitChildren.has(ev.orbId);
        if (isSplitChild && raw < SPLIT_AT) continue;
        const isSkimChild = skimChildren.has(ev.orbId);
        const a = this.leaveRoute(from, ev.dir), b = this.enterRoute(to, OPPOSITE[ev.dir]);
        const startS = isSplitChild && from.assetId === "splitter" ? splitHitS(a) : a.restS;
        const legs: FlowLeg[] = [{ route: a, s0: startS, s1: a.length }, { route: b, s0: 0, s1: b.restS }];
        const move = flowMove(legs);
        const clash = clashCells.has(key2(ev.toX, ev.toY));
        let k = u;
        if (isSplitChild) k = easeOutCubic((raw - SPLIT_AT) / (1 - SPLIT_AT));
        else if (isSkimChild) k = easeOutCubic(clamp01((raw - 0.18) / 0.82));
        if (clash) k = smooth(clamp01(raw / 0.46)) * 0.92;
        const d = k * move.length;
        const p = moveAt(move, d);
        const route = p.leg === 0 ? a : b;
        // size: a split half starts small; the Shuttle grows the orb it doubles inside its tunnel
        let scale = valueScale(ev.value);
        if (isSplitChild) scale *= lerp(tileMeta("splitter").anchors.childScale, 1, smooth((raw - SPLIT_AT) / 0.5));
        if (this.grown.has(ev.orbId)) {
          // it leaves a Shuttle: back to its size class over the move
          if (from.kind === "shuttle_doubler") scale = lerp(Math.max(scale, GROW), scale, smooth(d / Math.max(move.length, 1e-6)));
          if (d >= move.length - 1e-6 && to.kind !== "shuttle_doubler") this.grown.delete(ev.orbId);
        }
        if (to.kind === "shuttle_doubler" && shuttleDoubles(anim, side, ev.orbId) && p.leg === 1) {
          const span = tileMeta("shuttle_2x").anchors.growSpan, dock = 0.5;
          scale = lerp(scale, Math.max(scale, GROW), smooth((p.s - dock - span[0]) / (span[1] - span[0])));
        }
        let opacity = isSkimChild ? clamp01((raw - 0.18) / 0.2) : 1;
        if (clash) { scale *= clashScale; opacity *= clashOpacity; }
        if (opacity <= 0.001) continue;
        const q = this.movingQuat(ev.orbId, move, d);
        this.pushOrb(ctx, input, { id: ev.orbId, key: `${side}:${ev.orbId}`, value: ev.value, streak: prevStreak.get(ev.orbId), x: p.x, y: p.y, route, s: p.s, scale, opacity, q });
        // every tile the move touches sees the orb pass (arches, coils, tunnels)
        const sOnA = startS + d, sOnB = d - (a.length - startS);
        const w = anim.phaseWindows.flow, exitK = (a.length - startS) / Math.max(move.length, 1e-6);
        const sinceExitA = w ? (raw - invSmooth(exitK)) * (w.end - w.start) * t.dur : undefined;
        this.note(ctx, from, { s: sOnA, route: a, moving: true, scale, opacity, sinceExit: sinceExitA });
        this.note(ctx, to, { s: sOnB, route: b, moving: true, scale, opacity });
        if (d >= move.length - 1e-6 && to.kind !== "shuttle_doubler") this.grown.delete(ev.orbId);
      } else if ((ev.type === "orb_spill" || ev.type === "orb_blocked") && ev.side === side) {
        moved.add(ev.orbId);
        const split = splits.get(key2(ev.fromX, ev.fromY));
        if (split && splitChildren.has(ev.orbId) && raw < SPLIT_AT) continue;
        const dir: Direction = ev.type === "orb_spill" ? ev.dir : dirBetween(ev.fromX, ev.fromY, ev.toX, ev.toY);
        leaving(ev, dir, (a, from) => {
          const startS = split && from.assetId === "splitter" ? splitHitS(a) : a.restS;
          const run = ev.type === "orb_spill" ? a.length - startS + 0.35 : (a.length - startS) * 0.9;
          const move = flowMove([{ route: a, s0: startS, s1: startS + run }]);
          const k = split ? easeOutCubic((raw - SPLIT_AT) / (1 - SPLIT_AT)) : u, d = k * run;
          const p = moveAt(move, d);
          const fade = ev.type === "orb_spill" ? smooth((k - 0.45) / 0.55) : smooth((k - 0.7) / 0.3);
          const scale = valueScale(ev.value) * lerp(1, 0.5, fade);
          this.pushOrb(ctx, input, { id: ev.orbId, key: `${side}:${ev.orbId}`, value: ev.value, x: p.x, y: p.y, route: a, s: p.s, scale, opacity: 1 - fade, q: this.movingQuat(ev.orbId, move, d) });
          this.note(ctx, from, { s: p.s, route: a, moving: true, scale, opacity: 1 - fade });
        });
      }
    }

    // everything that does not move this tick rests where it is
    for (const m of mapping.cells.values()) {
      const st = m.piece?.cellStates[m.cellIndex];
      if (!st) continue;
      const lanes: [Orb | null, "A" | "B"][] = [[st.orb, "A"], [m.kind === "crossover" ? st.secondaryOrb : null, "B"]];
      for (const [orb, lane] of lanes) {
        if (!orb || moved.has(orb.id)) continue;
        const route = this.restRoute(m, null, lane);
        let s = route.restS;
        if (m.kind === "crossover" && lane === "B" && st.orb) s = route.length * 0.3;
        const clash = clashCells.has(key2(m.x, m.y)) && moveDests.has(key2(m.x, m.y));
        const scale = this.orbScale(orb) * (clash ? clashScale : 1), opacity = clash ? clashOpacity : 1;
        if (opacity <= 0.001) continue;
        const p = restPoint({ ...route, restS: s });
        this.pushOrb(ctx, input, { id: orb.id, key: `${side}:${orb.id}`, value: orb.value, streak: orb.momentumStreak, x: p.x, y: p.y, route, s, scale, opacity, q: this.restQuat(orb.id) });
        this.note(ctx, m, { s, route, moving: false, scale, opacity });
      }
    }
  }

  // ---- mechanisms -----------------------------------------------------------------------------

  private commitAlternators(anim: TickAnimationState | null): void {
    for (const [id, tickId] of this.altPending) {
      if (!anim || anim.tickId !== tickId) {
        this.altTurns.set(id, (this.altTurns.get(id) ?? 0) + 1);
        this.altPending.delete(id);
      }
    }
  }

  private mechanisms(ctx: Ctx, input: SceneInput, out: Map<string, TileMechanismState>): void {
    const { side, mapping, t } = ctx;
    const anim = t?.anim ?? null;
    const time = input.time;
    const evAt = new Map<string, TickEvent[]>();
    if (anim) {
      for (const ev of anim.events) {
        let k: string | null = null;
        if ("side" in ev && ev.side === side && "x" in ev && "y" in ev) k = key2(ev.x, ev.y);
        else if (ev.type === "damage" && ev.sourceSide === side) k = key2(ev.x, ev.y);
        else if (ev.type === "shuttle_slide" && ev.side === side) k = `inst:${ev.instanceId}`;
        else if (ev.type === "orb_move" && ev.side === side) k = `from:${ev.fromX},${ev.fromY}`;
        if (!k) continue;
        const list = evAt.get(k);
        if (list) list.push(ev);
        else evAt.set(k, [ev]);
      }
    }
    const lastShield = new Set<string>();
    if (!anim && (input.shields[side] ?? 0) > 0) for (const ev of input.lastTickEvents ?? []) if (ev.type === "shield" && ev.side === side) lastShield.add(key2(ev.x, ev.y));

    const passes = (tileId: string): OrbOnTile[] => ctx.onTile.get(tileId) ?? [];
    const pulseAt = (tileId: string, sMark: number, near: number, cool: number): number => {
      let best = 0;
      for (const o of passes(tileId)) best = Math.max(best, proximityPulse(o.s - sMark, near, cool) * clamp01(o.opacity));
      return best;
    };
    const seatOf = (tileId: string): { seat: number; scale: number } => {
      let seat = 0, scale = 1;
      for (const o of passes(tileId)) {
        if (!o.route.seat) continue;
        const v = clamp01(1 - Math.abs(o.s - o.route.seatS) / 0.12) * clamp01(o.opacity);
        if (v > seat) { seat = v; scale = o.scale; }
      }
      return { seat, scale };
    };

    const seenTiles = new Set<string>();
    for (const m of mapping.cells.values()) {
      const id = m.tileId, here = key2(m.x, m.y), evs = evAt.get(here) ?? [];
      const has = (type: TickEvent["type"]) => evs.some((e) => e.type === type);
      const st = m.piece?.cellStates[m.cellIndex];
      switch (m.assetId) {
        case "pulse_core":
        case "heavy_core": {
          const cadence = m.cellDef?.producer?.cadence ?? 2, k = st?.countdown ?? cadence;
          const { seat } = seatOf(id);
          const leaving = (evAt.get(`from:${here}`) ?? []).length > 0;
          const idleCharge = clamp01((cadence - k + 1) / cadence) * 0.85;
          let charge = seat > 0.5 ? 1 : idleCharge, sinceFire: number | undefined;
          if (t && leaving) {
            sinceFire = since(t, "flow", 0.04);
            charge = (sinceFire ?? 0) < 0 ? 1 : lerp(0, idleCharge, smooth(between(t, "flow", "machine")));
          }
          if (t && has("produce")) charge = lerp(charge, 1, smooth(beatT(t, "machine")));
          if (m.assetId === "pulse_core") out.set(id, { kind: "pulse_core", charge, sinceFire, seat, time });
          else {
            const lit = Math.max(0, cadence - k);
            const bar = (i: number): number => (i < lit ? 4 : -1);
            const barSince: [number, number, number] = [bar(0), bar(1), bar(2)];
            if (t && has("produce")) {
              const s = since(t, "machine") ?? -1;
              barSince[0] = barSince[1] = barSince[2] = s;
            }
            out.set(id, { kind: "heavy_core", charge, sinceFire, seat, barSince, time });
          }
          break;
        }
        case "booster_coil": {
          const arches = tileMeta("booster_coil").anchors.arches;
          out.set(id, { kind: "booster_coil", pulse: [pulseAt(id, arches[0][0] + 0.5, 0.085, 0.24), pulseAt(id, arches[1][0] + 0.5, 0.085, 0.24)], time });
          break;
        }
        case "rail_cannon": {
          const dmg = evs.find((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage");
          const { seat, scale } = seatOf(id);
          let charge = 0, sinceShot: number | undefined, boltReach: number | undefined;
          if (t && dmg) {
            const ph = offensePhaseFor(t.anim, side);
            sinceShot = since(t, ph, 0.08);
            charge = (sinceShot ?? -1) < 0 ? smooth(between(t, "flow", ph)) * Math.max(seat, 0.5) : 0;
            boltReach = boltReachOf(m, input.size, side);
          }
          out.set(id, { kind: "rail_cannon", charge: charge * clamp01(scale), sinceShot, seat, boltReach, time });
          break;
        }
        case "aegis_clamp": {
          const shieldEv = evs.some((e) => e.type === "shield");
          const { seat, scale } = seatOf(id);
          if (t && shieldEv) {
            const raise = since(t, "shields", 0.12) ?? -1, spent = since(t, "shields", 0.42) ?? -1;
            const grip = Math.max(seat > 0.3 ? smooth(seat) : 0, raise >= 0 ? 1 - 0.6 * smooth((spent - 0.15) / 0.3) : 0);
            out.set(id, { kind: "aegis_clamp", grip, shield: raise >= 0 ? smooth(raise / 0.3) : 0, sinceRaise: raise, sinceSpent: spent, seat, orbScale: scale, time });
          } else if (lastShield.has(here)) {
            out.set(id, { kind: "aegis_clamp", grip: 0.4, shield: 1, sinceRaise: 5, sinceSpent: 5, seat: 0, time });
          } else {
            out.set(id, { kind: "aegis_clamp", grip: seat > 0.3 ? smooth(seat) : 0, shield: 0, seat, orbScale: scale, time });
          }
          break;
        }
        case "splitter": {
          const split = t && has("split") ? since(t, "flow", SPLIT_AT * 0.98) : undefined;
          out.set(id, { kind: "splitter", sinceSplit: split, time });
          break;
        }
        case "alternator_gate": {
          const straight = worldSide(m.tile, "E");
          const flip = evs.find((e): e is Extract<TickEvent, { type: "alt_flip" }> => e.type === "alt_flip");
          const base = this.altTurns.get(id) ?? 0;
          if (t && flip) {
            const f0 = flip.firedDir === straight ? 1 : 0, f1 = flip.nextDir === straight ? 1 : 0;
            // the orb clears the gate in the first half of `flow`; the cam turns in the second half
            const move = t.anim.phase === "flow" ? smooth((t.anim.phaseProgress - 0.5) / 0.45) : 1;
            if (move > 0) this.altPending.set(id, t.anim.tickId);
            out.set(id, { kind: "alternator_gate", f: lerp(f0, f1, move), turns: base + move });
          } else {
            const active = alternatorActiveDir(m);
            out.set(id, { kind: "alternator_gate", f: active === straight ? 1 : 0, turns: base });
          }
          break;
        }
        case "momentum_bend": {
          const meta = tileMeta("momentum_bend");
          const coils = meta.anchors.coils;
          const pulse = coils.map((c) => pulseAt(id, c.s, 0.07, 0.3)) as [number, number, number, number];
          let lead: { s: number; rush: number; opacity?: number; radiusScale?: number } | null = null, sinceExit: number | undefined;
          for (const o of passes(id)) {
            if (!o.moving) continue;
            if (o.s > 0 && o.s < o.route.length) lead = { s: o.s, rush: clamp01(o.s / 0.9), opacity: o.opacity, radiusScale: o.scale };
            if (o.s >= o.route.length && o.sinceExit !== undefined) sinceExit = Math.max(0, o.sinceExit);
          }
          out.set(id, { kind: "momentum_bend", pulse, lead, sinceExit, time });
          break;
        }
        case "resonator": {
          if (seenTiles.has(id)) break;
          seenTiles.add(id);
          const meta = tileMeta("resonator");
          // the wings and the core are cells of one placement: gather them
          const parts = [...mapping.cells.values()].filter((c) => c.tileId === id);
          const arch: [number, number] = [0, 0];
          meta.anchors.wings.forEach((w, i) => {
            const cell = parts.find((c) => c.modelCell[0] === w.cell[0] && c.modelCell[1] === w.cell[1]);
            if (!cell) return;
            for (const o of passes(id)) if (o.route.model === "wing" && sameRoute(o.route, cell)) arch[i] = Math.max(arch[i], proximityPulse(o.s - w.archS, 0.12, 0.24) * clamp01(o.opacity));
          });
          const core = parts.find((c) => c.kind === "resonator");
          let run = -1, ring = 0, charge = 0;
          const coupler: [number, number] = [0, 0];
          const rings = core && t ? (evAt.get(key2(core.x, core.y)) ?? []).some((e) => e.type === "produce") : false;
          if (t && rings) {
            const mt = beatT(t, "machine");
            run = mt > 0 && mt < 0.6 ? mt / 0.6 : -1;
            coupler[0] = coupler[1] = Math.sin(Math.PI * clamp01(mt / 0.7));
            ring = smooth((mt - 0.45) / 0.2) * (1 - smooth((mt - 0.8) / 0.2));
            charge = smooth(mt);
          }
          const { seat } = seatOf(id);
          out.set(id, { kind: "resonator", arch, coupler, run, ring, charge, seat, time });
          break;
        }
        case "shuttle_2x": {
          if (seenTiles.has(id)) break;
          seenTiles.add(id);
          const lanes = tileMeta("shuttle_2x").anchors.lanes;
          const parts = [...mapping.cells.values()].filter((c) => c.tileId === id);
          const laneOfCell = (cellIndex: number): number => {
            const c = parts.find((p) => p.cellIndex === cellIndex);
            const i = c ? lanes.findIndex((l) => l.cell[0] === c.modelCell[0] && l.cell[1] === c.modelCell[1]) : 0;
            return Math.max(0, i);
          };
          const active = m.piece?.cellStates[0]?.altIndex ?? 0;
          let f = laneOfCell(active), slide: number | undefined, flare = 0;
          const slideEv = m.instanceId ? (evAt.get(`inst:${m.instanceId}`) ?? []).find((e): e is Extract<TickEvent, { type: "shuttle_slide" }> => e.type === "shuttle_slide") : undefined;
          if (t && slideEv) {
            const toLane = laneOfCell(slideEv.toLane), fromLane = toLane === 0 ? 1 : 0;
            const mt = beatT(t, "machine");
            f = lerp(fromLane, toLane, smooth(mt));
            slide = mt > 0 && mt < 1 ? mt : undefined;
            for (const o of passes(id)) if (o.moving) flare = Math.max(flare, proximityPulse(o.s - 0.5, 0.15, 0.3) * clamp01(o.opacity));
          }
          out.set(id, { kind: "shuttle_2x", f, slide, flare, time });
          break;
        }
        default:
          break;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// geometry helpers
// ---------------------------------------------------------------------------------------------

/** Arc length of a splitter route at its prow (where the orb parts). */
function splitHitS(route: CellRoute): number {
  // the entry run ends at the prow: the first sample where the route starts to curve away
  const P = route.pts;
  for (let i = 2; i < P.length; i++) {
    const ax = P[i - 1].x - P[i - 2].x, ay = P[i - 1].y - P[i - 2].y, bx = P[i].x - P[i - 1].x, by = P[i].y - P[i - 1].y;
    const cross = Math.abs(ax * by - ay * bx) / Math.max(Math.hypot(ax, ay) * Math.hypot(bx, by), 1e-12);
    if (cross > 0.02) return P[i - 1].s;
  }
  return route.length / 2;
}

/** x such that smooth(x) = y (y in 0..1). */
function invSmooth(y: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (smooth(mid) < y) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function dirBetween(fx: number, fy: number, tx: number, ty: number): Direction {
  const dx = Math.sign(tx - fx), dy = Math.sign(ty - fy);
  for (const d of ["N", "E", "S", "W"] as const) if (DIR_DELTA[d].dx === dx && DIR_DELTA[d].dy === dy) return d;
  return "N";
}

function sameRoute(route: CellRoute, cell: CellMapping): boolean {
  const mid = route.pts[Math.floor(route.pts.length / 2)];
  return Math.abs(mid.x - cell.x) < 0.5 && Math.abs(mid.y - cell.y) < 0.5;
}

function shuttleDoubles(anim: TickAnimationState, side: BoardSide, orbId: number): boolean {
  return anim.events.some((e) => e.type === "shuttle_slide" && e.side === side && e.orbId === orbId);
}

/** How far a cannon's bolt flies: from its muzzle across the lane to the opposing board's front row. */
function boltReachOf(m: CellMapping, size: BoardSize, side: BoardSide): number | undefined {
  const facing = worldSide(m.tile, "E");
  const toward: Direction = side === "player" ? "N" : "S";
  if (facing !== toward) return undefined;
  const muzzle = tileMeta("rail_cannon").anchors.muzzle; // on the model's +x axis
  const mz = cellToWorld(size, side, m.x, m.y).z + (side === "player" ? -1 : 1) * muzzle[0];
  const opp: BoardSide = side === "player" ? "enemy" : "player";
  const frontRow = opp === "enemy" ? size.height - 1 : 0;
  const tz = cellToWorld(size, opp, m.x, frontRow).z;
  return Math.max(0.4, Math.abs(tz - mz));
}
