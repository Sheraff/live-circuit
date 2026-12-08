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
import { DIR_DELTA, OPPOSITE, getCrossoverConfig, getFootprint, getPieceCells, isBidirectionalCell, transformDir } from "../../engine/geometry";
import type { BoardState, Direction, Orb, PieceCellDef, PieceDefs, ScriptedChange, TickEvent } from "../../engine/types";
import { buildPreShiftEnemyBoard, shiftRotationEase, shortestRotationDeltaDeg } from "../pcb/pcbTypes";
import { offensePhaseFor, phaseIndex, phasePassed, phaseReached } from "../uiTypes";
import type { GhostFootprint, TickAnimationPhase, TickAnimationState } from "../uiTypes";
import { KIT_SPEC, tileMeta } from "./assetMeta";
import { DUEL_GAP, advanceRoll, cellToWorld, normalizeQuarterTurns } from "./boardCoords";
import type { Quat } from "./boardCoords";
import { alternatorActiveDir, ghostTilesFor, mapBoard, worldSide } from "./pieceMapping";
import type { BoardMapping, CellMapping } from "./pieceMapping";
import { cellRoute, flowMove, moveAt, restPoint } from "./tileStations";
import type { CellRoute, FlowLeg, FlowMove, MovePoint } from "./tileStations";
import { clamp01, easeOutBack, easeOutCubic, lerp, proximityPulse, rideZ, rollRadius, smooth } from "./trackMath";
import type {
  BoardHitFlash3D,
  BoardShield3D,
  BoardSide,
  BoardSize,
  CombatFx3D,
  LaserBeam3D,
  Orb3D,
  PlacedTile3D,
  ShiftChangeKind,
  ShiftFx3D,
  ShiftHighlightGroup3D,
  ShiftMovingTile3D,
  TileMechanismState,
} from "./types";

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
  /** Optional placement ghost on the player board (checked live for mismatched seams). */
  readonly ghost?: GhostFootprint | null;
  /** Events of the last resolved tick (which clamps hold a barrier while idle). */
  readonly lastTickEvents?: readonly TickEvent[] | null;
  /** Snap transient post-tick settle tails immediately (e.g. Time Spine forecast scrub). */
  readonly settled?: boolean;
  /** Seconds, any monotonic clock: ripples and shimmers. */
  readonly time: number;
}

/** A mismatched port seam where two adjacent ports face each other in the wrong direction (`out_out` or `in_in`). */
export interface MismatchBadge {
  readonly key: string;
  readonly kind: "out_out" | "in_in";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** True when previewing a hovered/dragged ghost placement. */
  readonly preview: boolean;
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

/** A Rival Shift change tag anchored cleanly above a shifting or recently-shifted rival piece. */
export interface ShiftBadge {
  readonly key: string;
  readonly kind: ShiftChangeKind;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly live: boolean;
}

export interface SceneFrame {
  readonly tiles: readonly PlacedTile3D[];
  /** Changes only when a board's layout does (same array otherwise: cheap to diff). */
  readonly tilesKey: string;
  readonly mechanisms: ReadonlyMap<string, TileMechanismState>;
  readonly orbs: readonly Orb3D[];
  readonly orbBadges: readonly OrbBadge[];
  readonly tileBadges: readonly TileBadge[];
  /** Board-edge holographic shield barriers + cross-lane elevated crimson laser lances. */
  readonly combatFx: CombatFx3D;
  /** Rival Shift 3D choreography (during `shift` beat) + persistent violet-amber change highlights (build phase). */
  readonly shiftFx: ShiftFx3D;
  /** Crisp HUD change chips (`＋ NEW`, `＋ SWAP`, `↻ TURN`, `⇄ FLIP`, `− OUT`) anchored over shifted rival pieces. */
  readonly shiftBadges: readonly ShiftBadge[];
  /** Mismatched port seams (ONLY where two adjacent ports touch in the wrong direction; zero open-end clutter). */
  readonly mismatchSeams: readonly MismatchBadge[];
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
const SKIM_AT = 0.24;

// Post-tick wall-clock settle tail durations (seconds): each mechanism finishes its natural
// prototype curve smoothly instead of snapping off at beat/tick boundaries, then drops to 0 fps.
const CORE_FIRE_TAIL = 0.72;
const CANNON_SHOT_TAIL = 0.72;
const SPLIT_TAIL = 0.90;
const BEND_EXIT_TAIL = 0.24;
const AEGIS_SINK_DUR = 0.45;
const AEGIS_RELEASE_DUR = 0.26;
const AEGIS_RENEW_DUR = 0.22;
const AEGIS_SETTLE_FLARE = 0.85;
const COIL_COOL_TAU = 0.14;
const COMB_TAIL = 0.55;
const CAP_TAIL = 0.55;
const CAP_SWELL_DUR = 0.34;
const CAP_TICK_ON = 0.14;
const CAP_SIZE = [0, 0.56, 0.80, 1.0] as const;
const CAP_SPIN = [0.55, 1.9, 3.6, 6.4] as const;
const CAP_DOME_Z = tileMeta("capacitor").anchors.dome[2];
const ECHO_APEX = tileMeta("echo_frame").anchors.flight.apex;
const ECHO_TAIL = 0.45;
const BEAM_TAIL = 0.46;
const BEAM_HIT_DELAY = 0.06;
const SHIELD_BARRIER_Z = DUEL_GAP / 2 - 0.032;
const BOARD_SHIELD_SINK_DUR = 0.46;

/** Size class of an orb from its value (the kit marble is a 2-orb; punchier scaling for visual value clarity). */
export function valueScale(value: number): number {
  return Math.min(1.20, Math.max(0.88, 0.88 + 0.095 * Math.log2(Math.max(1, value))));
}

/** Charge emission of an orb from its value. */
function valueGlow(value: number): number {
  return Math.min(0.68, 0.14 + 0.10 * Math.log2(Math.max(1, value)));
}

function valueHot(value: number): number {
  return clamp01((Math.log2(Math.max(1, value)) - 0.5) / 3.2);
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
  /** True when the orb is entering this tile and parking at restS (not exiting past route.length). */
  readonly entering?: boolean;
}

interface AegisFade {
  readonly startAt: number;
  readonly fromShield: number;
  readonly fromGrip: number;
  readonly shieldDur: number;
  readonly gripDur: number;
  readonly breakFlare: boolean;
}

interface AegisAnimRecord {
  shield: number;
  grip: number;
  raiseAt: number;
  spentAt: number;
  fade: AegisFade | null;
  raiseTickId: number;
  breakTickId: number;
  expireTickId: number;
  renewTickId: number;
}

interface CombFusionRecord {
  readonly tickId: number;
  readonly startAt: number;
  tailAt: number | null;
}

interface CapAnimRecord {
  angle: number;
  release: { tickId: number; at: number; fromLit: number; fromOrbs: number; peakOrbs: number } | null;
  swell: { tickId: number; at: number; fromLit: number; toLit: number; fromOrbs: number; toOrbs: number } | null;
  releaseTickId: number;
  swellTickId: number;
}

interface EchoAnimRecord {
  readonly tickId: number;
  readonly merged: boolean;
  launchAt: number | null;
  landAt: number | null;
}

interface Ctx {
  readonly side: BoardSide;
  readonly mapping: BoardMapping;
  readonly t: Timing | null;
  readonly orbs: Orb3D[];
  readonly badges: OrbBadge[];
  /** Orbs per tile id (for the proximity-driven mechanisms). */
  readonly onTile: Map<string, OrbOnTile[]>;
  /** Frame delta in seconds (clamped for smooth cool-down tails). */
  readonly dt: number;
  /** Set to true whenever a wall-clock tail needs another frame to finish settling. */
  hasTail: boolean;
}

interface BoardShieldRecord {
  level: number;
  strength: number;
  fade: { startAt: number; fromLevel: number; dur: number } | null;
  raiseTickId: number;
  breakTickId: number;
  expireTickId: number;
}

interface ActiveLaser {
  readonly key: string;
  readonly tickId: number;
  readonly at: number;
  readonly from: readonly [number, number, number];
  readonly to: readonly [number, number, number];
  readonly damage: number;
  readonly blocked: boolean;
  readonly hpHit: boolean;
  readonly targetSide: BoardSide;
  readonly hitX: number;
}

export class SceneAdapter {
  private readonly mapCache = new WeakMap<BoardState, { hidden: string | null; mapping: BoardMapping }>();
  private preShift: { tickId: number; board: BoardState } | null = null;
  private readonly spin = new Map<number, SpinMemo>();
  private readonly grown = new Set<number>();
  private readonly altTurns = new Map<string, number>();
  private readonly altPending = new Map<string, number>();
  /** Aegis Clamp tile IDs holding a raised shield entering the current tick (committed from tick end & idle). */
  private readonly shieldedClamps = new Set<string>();
  /** Sides whose shieldedClamps were authoritatively committed by a finished tick (ignore stale lastTickEvents). */
  private readonly shieldAuthoritative = new Set<BoardSide>();
  /** Pending shield clamp set for the currently animating tick, committed when that tick finishes. */
  private readonly pendingShieldClamps = new Map<BoardSide, { tickId: number; ids: Set<string> }>();
  /** Wall-clock impulse/tail memory so animations finish smoothly across beat & tick boundaries. */
  private readonly coreFire = new Map<string, { tickId: number; at: number }>();
  private readonly cannonShot = new Map<string, { tickId: number; at: number; reach: number }>();
  private readonly splitSpark = new Map<string, { tickId: number; at: number }>();
  private readonly bendExit = new Map<string, { tickId: number; at: number; reverse: boolean }>();
  private readonly aegisState = new Map<string, AegisAnimRecord>();
  private readonly coilSmooth = new Map<string, number[]>();
  private readonly shuttleFlare = new Map<string, number>();
  private readonly combFusion = new Map<string, CombFusionRecord>();
  private readonly capState = new Map<string, CapAnimRecord>();
  private readonly echoAnim = new Map<string, EchoAnimRecord>();
  private readonly boardShields: Record<BoardSide, BoardShieldRecord> = {
    enemy: { level: 0, strength: 0, fade: null, raiseTickId: -1, breakTickId: -1, expireTickId: -1 },
    player: { level: 0, strength: 0, fade: null, raiseTickId: -1, breakTickId: -1, expireTickId: -1 },
  };
  private readonly activeLasers = new Map<string, ActiveLaser>();
  private lastTime: number | null = null;
  private lastTilesKey = "";
  private lastTiles: readonly PlacedTile3D[] = [];

  /** The 3D view of the game at this instant. */
  frame(input: SceneInput): SceneFrame {
    const anim = input.anim;
    const t: Timing | null = anim ? { anim, dur: Math.max(0.05, anim.durationMs / 1000) } : null;
    const time = input.time;
    const settled = !!input.settled;
    const dt = this.lastTime !== null && time >= this.lastTime ? time - this.lastTime : 0;
    if (this.lastTime !== null && time < this.lastTime - 1e-3) {
      // Clock stepped backwards (test harness / reset): drop stale wall-clock tails.
      this.clearTransientTails();
    }
    this.lastTime = time;
    if (settled) this.clearTransientTails();
    this.commitAlternators(anim);

    const mappings = {} as Record<BoardSide, BoardMapping>;
    for (const side of SIDES) mappings[side] = this.mapping(side, this.displayBoard(side, input), input);

    const { shiftFx, shiftBadges, hiddenEnemyGroups, dimStaticEnemy, orbLiftByCell } = this.computeShiftFx(input, t);
    const displayedTilesBySide: Record<BoardSide, readonly PlacedTile3D[]> = {
      player: mappings.player.tiles,
      enemy:
        hiddenEnemyGroups.size > 0 || dimStaticEnemy
          ? mappings.enemy.tiles
              .filter((p) => !p.groupId || !hiddenEnemyGroups.has(p.groupId))
              .map((p) => (dimStaticEnemy ? { ...p, dimmed: true } : p))
          : mappings.enemy.tiles,
    };

    const tilesKey = SIDES.map((s) => displayedTilesBySide[s].map((p) => `${p.id}|${p.assetId}|${p.x},${p.y}|${p.quarterTurnsCCW}|${p.flipped ? 1 : 0}|${p.locked ? 1 : 0}|${p.dimmed ? 1 : 0}`).join(";")).join("#");
    if (tilesKey !== this.lastTilesKey) {
      this.lastTilesKey = tilesKey;
      this.lastTiles = SIDES.flatMap((s) => displayedTilesBySide[s]);
      this.pruneStaleTails(new Set(this.lastTiles.map((p) => p.id)));
    }

    const orbs: Orb3D[] = [], badges: OrbBadge[] = [], tileBadges: TileBadge[] = [];
    const mechanisms = new Map<string, TileMechanismState>();
    let anyTail = false;
    for (const side of SIDES) {
      const ctx: Ctx = { side, mapping: mappings[side], t, orbs, badges, onTile: new Map(), dt, hasTail: false };
      if (t && anim && anim.phase === "flow") this.flowOrbs(ctx, input, t);
      else this.restingOrbs(ctx, input, side === "enemy" ? orbLiftByCell : undefined);
      this.mechanisms(ctx, input, mechanisms);
      if (side === "enemy" && hiddenEnemyGroups.size > 0) {
        for (const tile of mappings.enemy.tiles) {
          if (tile.groupId && hiddenEnemyGroups.has(tile.groupId)) mechanisms.delete(tile.id);
        }
      }
      if (ctx.hasTail) anyTail = true;
      for (const m of mappings[side].cells.values()) {
        if (m.badge && !(side === "enemy" && m.tile.groupId && hiddenEnemyGroups.has(m.tile.groupId))) {
          tileBadges.push({ key: `${side}:${m.x},${m.y}`, side, x: m.x, y: m.y, label: m.badge });
        }
      }
    }
    const { fx: combatFx, activeTail: fxTail } = this.computeCombatFx(input, t);
    if (fxTail) anyTail = true;
    const mismatchSeams = anim ? [] : findMismatchedSeams(this.displayBoard("player", input), input.pieceDefs, input.size, input.hiddenInstanceId ?? null, input.ghost ?? null);
    if (!anim) this.settleSpins();
    return { tiles: this.lastTiles, tilesKey, mechanisms, orbs, orbBadges: badges, tileBadges, combatFx, shiftFx, shiftBadges, mismatchSeams, animating: !settled && (!!anim || anyTail) };
  }

  private clearTransientTails(): void {
    this.coreFire.clear();
    this.cannonShot.clear();
    this.splitSpark.clear();
    this.bendExit.clear();
    this.coilSmooth.clear();
    this.shuttleFlare.clear();
    this.combFusion.clear();
    this.echoAnim.clear();
    for (const rec of this.capState.values()) {
      rec.release = null;
      rec.swell = null;
    }
    this.activeLasers.clear();
    for (const rec of Object.values(this.boardShields)) {
      if (rec.fade) {
        rec.fade = null;
        rec.level = 0;
        rec.strength = 0;
      }
    }
    for (const rec of this.aegisState.values()) {
      if (rec.fade) {
        rec.fade = null;
        rec.shield = 0;
        rec.grip = 0;
      }
      rec.raiseAt = -10;
      rec.spentAt = -10;
    }
  }

  private pruneStaleTails(present: Set<string>): void {
    for (const id of this.coreFire.keys()) if (!present.has(id)) this.coreFire.delete(id);
    for (const id of this.cannonShot.keys()) if (!present.has(id)) this.cannonShot.delete(id);
    for (const id of this.splitSpark.keys()) if (!present.has(id)) this.splitSpark.delete(id);
    for (const id of this.bendExit.keys()) if (!present.has(id)) this.bendExit.delete(id);
    for (const id of this.aegisState.keys()) if (!present.has(id)) this.aegisState.delete(id);
    for (const id of this.coilSmooth.keys()) if (!present.has(id)) this.coilSmooth.delete(id);
    for (const id of this.shuttleFlare.keys()) if (!present.has(id)) this.shuttleFlare.delete(id);
    for (const id of this.combFusion.keys()) if (!present.has(id)) this.combFusion.delete(id);
    for (const id of this.capState.keys()) if (!present.has(id)) this.capState.delete(id);
    for (const id of this.echoAnim.keys()) if (!present.has(id)) this.echoAnim.delete(id);
    for (const id of [...this.shieldedClamps]) if (!present.has(id)) this.shieldedClamps.delete(id);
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
    if (m.cellDef && isBidirectionalCell(m.cellDef) && inDir && m.ports.outs.includes(inDir)) {
      return cellRoute(m, inDir, m.ports.ins[0] ?? null);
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
    if (m.cellDef && isBidirectionalCell(m.cellDef) && m.ports.ins.includes(outDir)) {
      return cellRoute(m, m.ports.outs[0] ?? null, outDir);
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
    if (m.cellDef && isBidirectionalCell(m.cellDef) && m.ports.outs.includes(inDir)) {
      return cellRoute(m, inDir, m.ports.ins[0] ?? null);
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
    if (route.tube) {
      const { inLift, outDrop, axisZ } = route.tube;
      const liftIn = smooth((s - inLift[0]) / Math.max(1e-4, inLift[1] - inLift[0]));
      const liftOut = 1 - smooth((s - 0.5 - outDrop[0]) / Math.max(1e-4, outDrop[1] - outDrop[0]));
      return lerp(ride, axisZ, liftIn * liftOut);
    }
    return ride;
  }

  private world(side: BoardSide, x: number, y: number, z: number, input: SceneInput): { x: number; y: number; z: number } {
    return cellToWorld(input.size, side, x, y, 0, 0, z);
  }

  private pushOrb(ctx: Ctx, input: SceneInput, o: {
    id: number; key: string; value: number; streak?: number; x: number; y: number; route: CellRoute; s: number; scale: number; opacity: number; q: Quat;
    glow?: number; hot?: number; seated?: number; liftY?: number;
  }): void {
    const z = this.height(o.route, o.s, o.scale) + (o.liftY ?? 0);
    const w = this.world(ctx.side, o.x, o.y, z, input);
    const seat = o.route.seat;
    const seated = o.seated ?? (seat ? clamp01(1 - Math.abs(o.s - o.route.seatS) / 0.1) : 0);
    const below = seat === "dish" && seated > 0.5 ? 0 : 2;
    ctx.orbs.push({
      x: w.x, y: w.y, z: w.z,
      radiusScale: o.scale,
      opacity: o.opacity,
      glow: o.glow ?? valueGlow(o.value),
      hot: o.hot ?? valueHot(o.value),
      below,
      seated,
      seatKind: seat === "cup" ? "cup" : "dish",
      quaternion: o.q,
    });
    // Anchor numeral dead-center on the marble sphere (uncluttered bare numeral overlay, zero opaque floating box).
    if (o.opacity > 0.05) ctx.badges.push({ key: o.key, side: ctx.side, x: w.x, y: w.y, z: w.z, value: o.value, streak: o.streak ?? 0, opacity: clamp01(o.opacity) });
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
  private restingOrbs(ctx: Ctx, input: SceneInput, orbLiftByCell?: ReadonlyMap<string, number>): void {
    const { side, mapping, t } = ctx;
    const anim = t?.anim ?? null;
    // what this tick did, by orb (only after flow)
    const produced = new Map<number, string>(), released = new Set<number>(), combined = new Set<number>(), warped = new Map<number, { fromX: number; fromY: number }>();
    const echoed = new Map<number, Extract<TickEvent, { type: "wrapper_echo" }>>();
    const echoAt = new Map<string, Extract<TickEvent, { type: "wrapper_echo" }>>();
    const combineEvAt = new Map<string, Extract<TickEvent, { type: "combine" }>>();
    const moveTo = new Map<string, Extract<TickEvent, { type: "orb_move" }>[]>();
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
          case "combine":
            if (ev.side === side) {
              combined.add(ev.orbId);
              combineEvAt.set(key2(ev.x, ev.y), ev);
            }
            break;
          case "portal_warp":
            if (ev.side === side) warped.set(ev.orbId, { fromX: ev.fromX, fromY: ev.fromY });
            break;
          case "wrapper_echo":
            if (ev.side === side) {
              echoed.set(ev.orbId, ev);
              echoAt.set(key2(ev.toX, ev.toY), ev);
              echoAt.set(key2(ev.fromX, ev.fromY), ev);
            }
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
        const destKey = key2(ev.toX, ev.toY);
        const list = moveTo.get(destKey);
        if (list) list.push(ev);
        else moveTo.set(destKey, [ev]);
        const ph = sinkPhase.get(destKey);
        if (ph) consumed.push({ ev, phase: ph });
        else if (!warped.has(ev.orbId) && !echoed.has(ev.orbId)) {
          const m = mapping.cells.get(destKey);
          if (m && m.kind === "portal_in") consumed.push({ ev, phase: "machine" });
        }
      }
    }
    const machineStarted = anim ? phaseReached(anim, "machine") : true;
    const machineDone = anim ? phasePassed(anim, "machine") : true;
    const machineT = t ? beatT(t, "machine") : 1;
    const mw = anim?.phaseWindows.machine;
    const machineDur = t ? Math.max(0.12, (mw ? mw.end - mw.start : 0.35) * t.dur) : 0.35;

    for (const m of mapping.cells.values()) {
      const st = m.piece?.cellStates[m.cellIndex];
      if (!st) continue;
      const lanes: [Orb | null, "A" | "B"][] = [[st.orb, "A"], [m.kind === "crossover" ? st.secondaryOrb : null, "B"]];
      for (const [orb, lane] of lanes) {
        if (!orb) continue;
        let opacity = 1, scale = this.orbScale(orb), value = orb.value, streak = orb.momentumStreak ?? 0;
        let extraLiftY = 0;
        const echoEv = anim ? (echoed.get(orb.id) ?? echoAt.get(key2(m.x, m.y))) : undefined;
        if (anim && echoEv && echoEv.toX === m.x && echoEv.toY === m.y && !machineDone) {
          if (machineT < 0.80) {
            // Returning echo has not landed yet: if a fresh orb also arrived to merge here, keep it visible waiting on wrapper_in.
            const combEv = combineEvAt.get(key2(m.x, m.y));
            if (!combEv) continue;
            const freshMove = (moveTo.get(key2(m.x, m.y)) ?? []).find((e) => e.orbId !== echoEv.orbId);
            let freshId = freshMove?.orbId;
            if (freshId === undefined && m.instanceId) {
              const prevPiece = anim.prevState[side].board.pieces.find((p) => p.instanceId === m.instanceId);
              const prevOrb = prevPiece?.cellStates[m.cellIndex]?.orb;
              if (prevOrb && prevOrb.id !== echoEv.orbId) freshId = prevOrb.id;
            }
            const freshVal = Math.max(1, combEv.outputValue - echoEv.value);
            const freshScale = valueScale(freshVal);
            const route = this.restRoute(m, freshMove ? OPPOSITE[freshMove.dir] : (orb.enteredFrom ?? null), lane);
            const p = restPoint(route);
            const liftY = orbLiftByCell?.get(key2(m.x, m.y)) ?? 0;
            this.pushOrb(ctx, input, {
              id: freshId ?? orb.id,
              key: freshId !== undefined ? `${side}:${freshId}` : `${side}:${orb.id}:fresh`,
              value: freshVal,
              streak: 0,
              x: p.x,
              y: p.y,
              route,
              s: route.restS,
              scale: freshScale,
              opacity: 1,
              q: this.restQuat(freshId ?? orb.id),
              liftY,
            });
            this.note(ctx, m, { s: route.restS, route, moving: false, scale: freshScale, opacity: 1 });
            continue;
          }
          // Catch landing bounce at wrapper_in (mt in [0.80, 1.0]) + crisp pop if merged with a fresh arrival.
          const landed = Math.max(0, (machineT - 0.80) * machineDur);
          extraLiftY = 0.013 * Math.exp(-landed / 0.055) * Math.abs(Math.sin(landed * 34));
          if (combined.has(orb.id)) {
            const mergeP = clamp01((machineT - 0.80) / 0.20);
            scale *= lerp(0.80, 1, easeOutBack(mergeP));
          }
        } else if (anim) {
          const src = produced.get(orb.id);
          if ((src !== undefined || released.has(orb.id) || combined.has(orb.id)) && !machineStarted) continue;
          if (warped.has(orb.id) && !machineDone && machineT < 0.5) continue;
          if (combined.has(orb.id)) {
            const pt = clamp01((machineT - 0.42) / 0.58);
            if (pt <= 0) continue;
            opacity = clamp01(pt / 0.25);
            scale *= lerp(0.25, 1, easeOutBack(pt));
          } else if (src !== undefined || released.has(orb.id)) {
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
          if (tr && !this.grown.has(orb.id) && machineStarted && machineT >= 0.22 && machineT < 1) {
            const pop = Math.sin(Math.PI * clamp01((machineT - 0.22) / 0.78));
            scale *= 1 + 0.14 * pop;
          }
        }
        const route = this.restRoute(m, enteredFrom.get(orb.id) ?? orb.enteredFrom ?? null, lane);
        let s = route.restS;
        if (m.kind === "crossover" && lane === "B" && st.orb) s = route.length * 0.3; // two orbs on a crossover: apart
        const p = restPoint({ ...route, restS: s });
        const liftY = (orbLiftByCell?.get(key2(m.x, m.y)) ?? 0) + extraLiftY;
        this.pushOrb(ctx, input, { id: orb.id, key: `${side}:${orb.id}`, value, streak, x: p.x, y: p.y, route, s, scale, opacity, q: this.restQuat(orb.id), liftY });
        this.note(ctx, m, { s, route, moving: false, scale, opacity });
      }
    }

    // Parabolic Echo Frame flight: pre-launch shiver at wrapper_out (mt in [0, 0.14]), parabolic arc over open socket (mt in [0.14, 0.80]).
    if (anim && t && !machineDone && machineT < 0.80) {
      for (const ev of echoed.values()) {
        const fromM = mapping.cells.get(key2(ev.fromX, ev.fromY));
        const toM = mapping.cells.get(key2(ev.toX, ev.toY));
        if (!fromM || !toM) continue;
        const fromRoute = this.restRoute(fromM, enteredFrom.get(ev.orbId) ?? null);
        const fromP = restPoint(fromRoute);
        const toP = restPoint(this.restRoute(toM));
        const scale = valueScale(ev.value);
        let x = fromP.x, y = fromP.y, liftY = 0;
        let glow: number | undefined, hot: number | undefined;
        if (machineT < 0.14) {
          const charge = machineT > 0 ? smooth(machineT / 0.14) : 0;
          liftY = 0.0016 * charge * Math.sin(input.time * 67);
          glow = lerp(valueGlow(ev.value), 0.62, charge);
          hot = lerp(valueHot(ev.value), 1, charge);
        } else {
          const u = clamp01((machineT - 0.14) / 0.66);
          x = lerp(fromP.x, toP.x, u);
          y = lerp(fromP.y, toP.y, u);
          liftY = 4 * ECHO_APEX * u * (1 - u);
          hot = 1;
          glow = 0.62;
        }
        this.pushOrb(ctx, input, {
          id: ev.orbId,
          key: `${side}:${ev.orbId}`,
          value: ev.value,
          x,
          y,
          route: fromRoute,
          s: fromRoute.restS,
          scale,
          opacity: 1,
          q: this.restQuat(ev.orbId),
          glow,
          hot,
          liftY,
        });
        if (machineT < 0.14) this.note(ctx, fromM, { s: fromRoute.restS, route: fromRoute, moving: false, scale, opacity: 1 });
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
      const flowWin = anim.phaseWindows.flow, phWin = anim.phaseWindows[phase];
      const c0 = flowWin ? flowWin.start + 0.55 * (flowWin.end - flowWin.start) : 0;
      const c1 = phWin ? phWin.start + 0.08 * (phWin.end - phWin.start) : 1;
      const charge = phase === "shields" ? 0 : smooth((anim.progress - c0) / Math.max(0.05, c1 - c0)) * (1 - dive);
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
    const skims = new Map<string, Extract<TickEvent, { type: "skim" }>>();
    const skimChildren = new Set<number>();
    const clashCells = new Set<string>();
    const combineCells = new Set<string>();
    const moveDests = new Set<string>();
    for (const ev of anim.events) {
      if (ev.type === "split" && ev.side === side) {
        splits.set(key2(ev.x, ev.y), ev);
        splitChildren.add(ev.orbId);
        splitChildren.add(ev.secondaryOrbId);
      } else if (ev.type === "skim" && ev.side === side) {
        skims.set(key2(ev.x, ev.y), ev);
        skimChildren.add(ev.skimOrbId);
      } else if (ev.type === "combine" && ev.side === side) combineCells.add(key2(ev.x, ev.y));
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
        const skim = skims.get(key2(ev.fromX, ev.fromY));
        const isSkimChild = skimChildren.has(ev.orbId);
        if (isSkimChild && raw < SKIM_AT) continue;
        const isSkimMain = !!skim && ev.orbId === skim.orbId;
        const a = this.leaveRoute(from, ev.dir), b = this.enterRoute(to, OPPOSITE[ev.dir]);
        const startS =
          isSplitChild && from.assetId === "splitter"
            ? splitHitS(a)
            : isSkimChild && from.assetId === "skim_pipe"
              ? skimHitS(a)
              : a.restS;
        const legs: FlowLeg[] = [{ route: a, s0: startS, s1: a.length }, { route: b, s0: 0, s1: b.restS }];
        const move = flowMove(legs);
        const clash = clashCells.has(key2(ev.toX, ev.toY));
        const skimU = clamp01((raw - SKIM_AT) / (1 - SKIM_AT));
        let k = u;
        if (isSplitChild) k = easeOutCubic((raw - SPLIT_AT) / (1 - SPLIT_AT));
        else if (isSkimChild) k = easeOutCubic(skimU);
        if (clash) k = smooth(clamp01(raw / 0.46)) * 0.92;
        const d = k * move.length;
        const p = moveAt(move, d);
        const route = p.leg === 0 ? a : b;
        // size: a split half / skimmed orb starts small; main orb pares at the blade; the Shuttle grows the orb it doubles inside its tunnel
        const displayVal = isSkimMain && raw < SKIM_AT ? skim.inputValue : ev.value;
        let scale = valueScale(displayVal);
        if (isSplitChild) scale *= lerp(tileMeta("splitter").anchors.childScale, 1, smooth((raw - SPLIT_AT) / 0.5));
        else if (isSkimChild) scale *= lerp(tileMeta("skim_pipe").anchors.childScale, 1, smooth(skimU / 0.35));
        if (this.grown.has(ev.orbId)) {
          // it leaves a Shuttle: back to its size class over the move
          if (from.kind === "shuttle_doubler") scale = lerp(Math.max(scale, GROW), scale, smooth(d / Math.max(move.length, 1e-6)));
          if (d >= move.length - 1e-6 && to.kind !== "shuttle_doubler") this.grown.delete(ev.orbId);
        }
        if (to.kind === "shuttle_doubler" && shuttleDoubles(anim, side, ev.orbId) && p.leg === 1) {
          scale = lerp(scale, Math.max(scale, GROW), smooth((p.s - 0.16) / Math.max(0.05, b.restS - 0.16)));
        }
        let opacity = isSkimChild ? clamp01((raw - SKIM_AT) / 0.10) : 1;
        if (clash) { scale *= clashScale; opacity *= clashOpacity; }
        else if (to.kind === "combiner" && combineCells.has(key2(ev.toX, ev.toY)) && raw > 0.78) {
          const uComb = smooth((raw - 0.78) / 0.22);
          scale *= lerp(1, 0.55, uComb);
          opacity *= 1 - uComb;
        }
        if (opacity <= 0.001) continue;
        const q = this.movingQuat(ev.orbId, move, d);
        this.pushOrb(ctx, input, { id: ev.orbId, key: `${side}:${ev.orbId}`, value: displayVal, streak: prevStreak.get(ev.orbId), x: p.x, y: p.y, route, s: p.s, scale, opacity, q });
        // every tile the move touches sees the orb pass (arches, coils, tunnels)
        const sOnA = startS + d, sOnB = d - (a.length - startS);
        const w = anim.phaseWindows.flow, exitK = (a.length - startS) / Math.max(move.length, 1e-6);
        const sinceExitA = w ? (raw - invSmooth(exitK)) * (w.end - w.start) * t.dur : undefined;
        this.note(ctx, from, { s: sOnA, route: a, moving: true, scale, opacity, sinceExit: sinceExitA, entering: false });
        this.note(ctx, to, { s: sOnB, route: b, moving: true, scale, opacity, entering: true });
        if (d >= move.length - 1e-6 && to.kind !== "shuttle_doubler") this.grown.delete(ev.orbId);
      } else if ((ev.type === "orb_spill" || ev.type === "orb_blocked") && ev.side === side) {
        moved.add(ev.orbId);
        const split = splits.get(key2(ev.fromX, ev.fromY));
        const isSplitChild = !!split && splitChildren.has(ev.orbId);
        if (isSplitChild && raw < SPLIT_AT) continue;
        const skim = skims.get(key2(ev.fromX, ev.fromY));
        const isSkimChild = skimChildren.has(ev.orbId);
        if (isSkimChild && raw < SKIM_AT) continue;
        const isSkimMain = !!skim && ev.orbId === skim.orbId;
        const dir: Direction = ev.type === "orb_spill" ? ev.dir : dirBetween(ev.fromX, ev.fromY, ev.toX, ev.toY);
        leaving(ev, dir, (a, from) => {
          const startS =
            isSplitChild && from.assetId === "splitter"
              ? splitHitS(a)
              : isSkimChild && from.assetId === "skim_pipe"
                ? skimHitS(a)
                : a.restS;
          const run = ev.type === "orb_spill" ? a.length - startS + 0.35 : (a.length - startS) * 0.9;
          const move = flowMove([{ route: a, s0: startS, s1: startS + run }]);
          const skimU = clamp01((raw - SKIM_AT) / (1 - SKIM_AT));
          const k = isSplitChild
            ? easeOutCubic((raw - SPLIT_AT) / (1 - SPLIT_AT))
            : isSkimChild
              ? easeOutCubic(skimU)
              : u;
          const d = k * run;
          const p = moveAt(move, d);
          const fade = ev.type === "orb_spill" ? smooth((k - 0.45) / 0.55) : smooth((k - 0.7) / 0.3);
          const displayVal = isSkimMain && raw < SKIM_AT ? skim.inputValue : ev.value;
          let scale = valueScale(displayVal) * lerp(1, 0.5, fade);
          if (isSplitChild) scale *= lerp(tileMeta("splitter").anchors.childScale, 1, smooth((raw - SPLIT_AT) / 0.5));
          else if (isSkimChild) scale *= lerp(tileMeta("skim_pipe").anchors.childScale, 1, smooth(skimU / 0.35));
          const opacity = (isSkimChild ? clamp01((raw - SKIM_AT) / 0.10) : 1) * (1 - fade);
          if (opacity <= 0.001) return;
          this.pushOrb(ctx, input, { id: ev.orbId, key: `${side}:${ev.orbId}`, value: displayVal, x: p.x, y: p.y, route: a, s: p.s, scale, opacity, q: this.movingQuat(ev.orbId, move, d) });
          this.note(ctx, from, { s: p.s, route: a, moving: true, scale, opacity });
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
    for (const [side, rec] of [...this.pendingShieldClamps]) {
      if (!anim || anim.tickId !== rec.tickId) {
        for (const id of [...this.shieldedClamps]) if (id.startsWith(`${side}:`)) this.shieldedClamps.delete(id);
        for (const id of rec.ids) this.shieldedClamps.add(id);
        this.shieldAuthoritative.add(side);
        this.pendingShieldClamps.delete(side);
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
        else if (ev.type === "wrapper_echo" && ev.side === side) k = `echo:${ev.toX},${ev.toY}`;
        else if (ev.type === "orb_move" && ev.side === side) k = `from:${ev.fromX},${ev.fromY}`;
        if (!k) continue;
        const list = evAt.get(k);
        if (list) list.push(ev);
        else evAt.set(k, [ev]);
      }
    }
    const lastShield = new Set<string>();
    if (!anim) {
      if ((input.shields[side] ?? 0) > 0) {
        const hasAnyForSide = [...this.shieldedClamps].some((id) => id.startsWith(`${side}:`));
        // Only hydrate from lastTickEvents when we don't already have an authoritative clamp set for this side
        // (e.g. cold page reload, Undo, or forecast scrub). Prevents stale lastTickEvents during finish() flush from reviving expired clamps.
        if (input.lastTickEvents && (!this.shieldAuthoritative.has(side) || !hasAnyForSide)) {
          for (const ev of input.lastTickEvents) {
            if (ev.type === "shield" && ev.side === side) lastShield.add(key2(ev.x, ev.y));
          }
          if (lastShield.size > 0) {
            for (const id of [...this.shieldedClamps]) if (id.startsWith(`${side}:`)) this.shieldedClamps.delete(id);
          }
        }
      } else {
        for (const id of [...this.shieldedClamps]) if (id.startsWith(`${side}:`)) this.shieldedClamps.delete(id);
        this.shieldAuthoritative.delete(side);
      }
    } else if (!this.pendingShieldClamps.has(side) || this.pendingShieldClamps.get(side)!.tickId !== anim.tickId) {
      const ids = new Set<string>();
      if (anim.nextState[side].shield > 0) {
        for (const ev of anim.events) {
          if (ev.type !== "shield" || ev.side !== side) continue;
          const cell = mapping.cells.get(key2(ev.x, ev.y));
          if (cell) ids.add(cell.tileId);
        }
      }
      this.pendingShieldClamps.set(side, { tickId: anim.tickId, ids });
    }

    const passes = (tileId: string): OrbOnTile[] => ctx.onTile.get(tileId) ?? [];
    const smoothCoils = (tileId: string, instant: readonly number[]): number[] => {
      if (input.settled) {
        this.coilSmooth.delete(tileId);
        return [...instant];
      }
      const prev = this.coilSmooth.get(tileId);
      const decay = ctx.dt > 0 ? Math.exp(-ctx.dt / COIL_COOL_TAU) : 1;
      const next = instant.map((v, i) => {
        const carried = (prev?.[i] ?? 0) * decay;
        const val = Math.max(v, carried > 0.008 ? carried : 0);
        if (val > v + 0.008) ctx.hasTail = true;
        return val;
      });
      if (next.some((v) => v > 0.008)) this.coilSmooth.set(tileId, next);
      else this.coilSmooth.delete(tileId);
      return next;
    };
    const isReversed = (m: CellMapping, o: OrbOnTile): boolean =>
      o.route.inDir !== null && m.ports.ins.length > 0 && o.route.inDir !== m.ports.ins[0];
    const pulseAt = (m: CellMapping, sMark: number, near: number, cool: number, mirrorReverse = false): number => {
      let best = 0;
      for (const o of passes(m.tileId)) {
        const mark = mirrorReverse && isReversed(m, o) ? o.route.length - sMark : sMark;
        best = Math.max(best, proximityPulse(o.s - mark, near, cool) * clamp01(o.opacity));
      }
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
          const chargeOf = (rawCd: number | undefined): number => clamp01((cadence - (rawCd ?? cadence) + 1) / cadence) * 0.85;
          const prevPiece = t && m.instanceId ? t.anim.prevState[side].board.pieces.find((p) => p.instanceId === m.instanceId) : undefined;
          const nextPiece = t && m.instanceId ? t.anim.nextState[side].board.pieces.find((p) => p.instanceId === m.instanceId) : undefined;
          const prevSt = prevPiece?.cellStates[m.cellIndex];
          const nextSt = nextPiece?.cellStates[m.cellIndex];
          const idleCharge = chargeOf(k);
          let charge = seat > 0.5 ? 1 : idleCharge;
          let sinceFire: number | undefined;

          if (t) {
            const c0 = prevSt?.orb ? 1 : chargeOf(prevSt?.countdown ?? k);
            const c1 = nextSt?.orb ? 1 : chargeOf(nextSt?.countdown ?? k);
            if (leaving) {
              const rawSf = since(t, "flow", 0.04);
              if (rawSf !== undefined && rawSf >= 0) {
                const existing = this.coreFire.get(id);
                if (!existing || existing.tickId !== t.anim.tickId) {
                  this.coreFire.set(id, { tickId: t.anim.tickId, at: time - rawSf });
                }
              }
              if (rawSf === undefined || rawSf < 0) {
                charge = c0;
              } else if (rawSf < 0.09) {
                charge = lerp(c0, 0, smooth(rawSf / 0.09));
              } else {
                const flowWin = t.anim.phaseWindows.flow;
                const rampStart = Math.min(0.65, (flowWin ? flowWin.start : 0) + 0.09 / t.dur);
                const ramp = has("produce") && t.anim.phaseWindows.machine
                  ? smooth(beatT(t, "machine"))
                  : smooth((t.anim.progress - rampStart) / Math.max(0.05, 1 - rampStart));
                charge = lerp(0, c1, ramp);
              }
            } else if (has("produce") && t.anim.phaseWindows.machine) {
              charge = lerp(c0, c1, smooth(beatT(t, "machine")));
            } else {
              charge = lerp(c0, c1, smooth(t.anim.progress));
            }
          }

          const fireRec = this.coreFire.get(id);
          if (fireRec) {
            const elapsed = time - fireRec.at;
            if (elapsed >= 0 && elapsed < CORE_FIRE_TAIL) {
              sinceFire = elapsed;
              if (!anim) ctx.hasTail = true;
            } else if (elapsed >= CORE_FIRE_TAIL) {
              this.coreFire.delete(id);
            }
          }

          // Smooth 1 -> ... -> barCount -> (produce pulse) -> 1 cadence, never blinking off when an orb launches.
          const barCount = m.assetId === "pulse_core" ? 2 : 3;
          const pipsOf = (rawCd: number | undefined): number => {
            const cd = Math.max(1, Math.min(cadence, rawCd || cadence));
            return Math.min(barCount, Math.max(1, cadence - cd + 1));
          };
          const indices = barCount === 2 ? [0, 1] : [0, 1, 2];
          let rawBars: number[];
          if (!t) {
            const lit = pipsOf(k);
            rawBars = indices.map((i) => (i < lit ? 1 : 0));
          } else {
            const prevLit = pipsOf(prevSt?.countdown ?? k);
            const nextLit = pipsOf(nextSt?.countdown ?? k);
            if (has("produce")) {
              // Held at prevLit pips until `machine`, then smooth pulse on lit bars and fade down to nextLit.
              const mt = beatT(t, "machine");
              const pulse = 1 + 0.45 * Math.sin(Math.PI * clamp01(mt / 0.55));
              const fade = 1 - smooth((mt - 0.30) / 0.65);
              rawBars = indices.map((i) => {
                const wasLit = i < prevLit;
                const staysLit = i < nextLit;
                if (mt <= 0) return wasLit ? 1 : 0;
                if (staysLit) return lerp(wasLit ? pulse : smooth(mt / 0.35), 1, smooth((mt - 0.40) / 0.55));
                return wasLit ? pulse * fade : 0;
              });
            } else if (nextLit > prevLit) {
              // Smoothly light the new pip during `machine` (or second half of tick if no `machine` beat); prior pips stay steady.
              const ramp = t.anim.phaseWindows.machine ? smooth(beatT(t, "machine") / 0.65) : smooth((t.anim.progress - 0.5) / 0.45);
              rawBars = indices.map((i) => (i < prevLit ? 1 : i < nextLit ? ramp : 0));
            } else {
              rawBars = indices.map((i) => (i < nextLit ? 1 : 0));
            }
          }
          if (m.assetId === "pulse_core") {
            const bars: [number, number] = [rawBars[0], rawBars[1]];
            const barSince: [number, number] = [bars[0] > 0.5 ? 4 : -1, bars[1] > 0.5 ? 4 : -1];
            out.set(id, { kind: "pulse_core", charge, sinceFire, seat, barSince, bars, time });
          } else {
            const bars: [number, number, number] = [rawBars[0], rawBars[1], rawBars[2]];
            const barSince: [number, number, number] = [bars[0] > 0.5 ? 4 : -1, bars[1] > 0.5 ? 4 : -1, bars[2] > 0.5 ? 4 : -1];
            out.set(id, { kind: "heavy_core", charge, sinceFire, seat, barSince, bars, time });
          }
          break;
        }
        case "booster_coil": {
          const arches = tileMeta("booster_coil").anchors.arches;
          const archPulse = (sMark: number): number => {
            let best = 0;
            for (const o of passes(id)) {
              if (!o.moving) continue;
              const mark = isReversed(m, o) ? o.route.length - sMark : sMark;
              if (!o.entering && mark < o.route.restS) continue;
              best = Math.max(best, proximityPulse(o.s - mark, 0.085, 0.24) * clamp01(o.opacity));
            }
            return best;
          };
          const raw = [archPulse(arches[0][0] + 0.5), archPulse(arches[1][0] + 0.5)];
          if (t && has("transform")) {
            const mt = beatT(t, "machine");
            const surge = mt > 0 && mt < 0.78 ? smooth(mt / 0.14) * Math.sin(Math.PI * clamp01(mt / 0.78)) : 0;
            raw[0] = Math.max(raw[0], surge);
            raw[1] = Math.max(raw[1], surge);
          }
          const smoothed = smoothCoils(id, raw);
          out.set(id, { kind: "booster_coil", pulse: [smoothed[0], smoothed[1]], time });
          break;
        }
        case "rail_cannon": {
          const dmg = evs.find((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage");
          const { seat, scale } = seatOf(id);
          let charge = 0, sinceShot: number | undefined, boltReach: number | undefined;
          if (t && dmg) {
            const ph = offensePhaseFor(t.anim, side);
            const phWin = t.anim.phaseWindows[ph];
            const flowWin = t.anim.phaseWindows.flow;
            const fireProg = phWin ? phWin.start + 0.08 * (phWin.end - phWin.start) : 0.5;
            const chargeStart = flowWin ? flowWin.start + 0.45 * (flowWin.end - flowWin.start) : 0;
            const rawShot = since(t, ph, 0.08);
            // Elevated cross-lane crimson laser lance is drawn by CombatFxLayer; keep Rail Cannon recoil, jewel & muzzle flash crisp.
            const reach = 0;
            if (rawShot !== undefined && rawShot >= 0) {
              const existing = this.cannonShot.get(id);
              if (!existing || existing.tickId !== t.anim.tickId) {
                this.cannonShot.set(id, { tickId: t.anim.tickId, at: time - rawShot, reach });
              }
            } else {
              charge = smooth((t.anim.progress - chargeStart) / Math.max(0.05, fireProg - chargeStart)) * clamp01(scale);
            }
          }
          const shotRec = this.cannonShot.get(id);
          if (shotRec) {
            const elapsed = time - shotRec.at;
            if (elapsed >= 0 && elapsed < CANNON_SHOT_TAIL) {
              sinceShot = elapsed;
              boltReach = shotRec.reach;
              if (elapsed < 0.09) charge = Math.max(charge, 1 - smooth(elapsed / 0.09));
              if (!anim) ctx.hasTail = true;
            } else if (elapsed >= CANNON_SHOT_TAIL) {
              this.cannonShot.delete(id);
            }
          }
          out.set(id, { kind: "rail_cannon", charge, sinceShot, seat, boltReach, time });
          break;
        }
        case "aegis_clamp": {
          const shieldEv = evs.some((e) => e.type === "shield");
          const { seat, scale } = seatOf(id);
          const wasShielded = !!(t && this.shieldedClamps.has(id) && t.anim.prevState[side].shield > 0);
          let rec = this.aegisState.get(id);
          if (!rec) {
            rec = { shield: 0, grip: 0, raiseAt: -10, spentAt: -10, fade: null, raiseTickId: -1, breakTickId: -1, expireTickId: -1, renewTickId: -1 };
            this.aegisState.set(id, rec);
          }

          const evalFade = (fade: AegisFade): { grip: number; shield: number; sinceRaise: number; sinceSpent: number; done: boolean } => {
            const elapsed = Math.max(0, time - fade.startAt);
            const shield = fade.fromShield * (1 - smooth(elapsed / fade.shieldDur));
            const grip = fade.fromGrip * (1 - smooth(elapsed / fade.gripDur));
            const done = elapsed >= Math.max(fade.shieldDur, fade.gripDur);
            // Smooth cyan tear flare peaking midway through the 0.45s wall dissolve (matches prototype AEGIS.sink + fire).
            const sinceRaise = Math.min(5, Math.max(0, time - rec.raiseAt));
            const sinceSpent = fade.breakFlare ? elapsed - fade.shieldDur * 0.48 : Math.min(5, Math.max(0, time - rec.spentAt));
            if (!done && !anim) ctx.hasTail = true;
            return { grip, shield, sinceRaise, sinceSpent, done };
          };

          if (t && shieldEv) {
            if (!phaseReached(t.anim, "shields")) {
              // Still in `flow`: if an old shield was held, fizzle it out & open jaws cleanly before the new orb lands.
              if ((wasShielded || rec.shield > 0.01) && !rec.fade && rec.renewTickId !== t.anim.tickId) {
                rec.renewTickId = t.anim.tickId;
                rec.fade = { startAt: time, fromShield: Math.max(rec.shield, wasShielded ? 1 : 0), fromGrip: Math.max(rec.grip, wasShielded ? 1 : 0), shieldDur: AEGIS_RENEW_DUR, gripDur: 0.19, breakFlare: false };
              }
              if (rec.fade) {
                const r = evalFade(rec.fade);
                rec.grip = r.grip; rec.shield = r.shield;
                if (r.done) rec.fade = null;
                out.set(id, { kind: "aegis_clamp", grip: r.grip, shield: r.shield, sinceRaise: r.sinceRaise, sinceSpent: r.sinceSpent, seat, orbScale: scale, time });
              } else {
                rec.grip = 0; rec.shield = 0;
                out.set(id, { kind: "aegis_clamp", grip: 0, shield: 0, sinceRaise: -1, sinceSpent: -1, seat, orbScale: scale, time });
              }
            } else {
              // Normalized across the `shields` beat so jaws & barrier ALWAYS form cleanly regardless of tick length.
              if (rec.raiseTickId !== t.anim.tickId) {
                rec.raiseTickId = t.anim.tickId;
                rec.raiseAt = time;
                rec.spentAt = time + 0.08;
                rec.fade = null;
              }
              // If this shield is fully consumed during the same tick's offense, start a full 0.45s wall fizzle-out
              // (continuing cleanly past tick end into the settle tail) while the jaws release smoothly in 0.26s.
              if (t.anim.nextState[side].shield <= 0 && rec.breakTickId !== t.anim.tickId) {
                const oppSide: BoardSide = side === "player" ? "enemy" : "player";
                const oppWin = t.anim.phaseWindows[offensePhaseFor(t.anim, oppSide)];
                const breakProg = oppWin ? oppWin.start + 0.30 * (oppWin.end - oppWin.start) : 0.72;
                if (t.anim.progress >= breakProg) {
                  rec.breakTickId = t.anim.tickId;
                  rec.fade = { startAt: time, fromShield: Math.max(rec.shield, 1), fromGrip: Math.max(rec.grip, 1), shieldDur: AEGIS_SINK_DUR, gripDur: AEGIS_RELEASE_DUR, breakFlare: true };
                }
              }
              if (rec.fade) {
                const r = evalFade(rec.fade);
                rec.grip = r.grip; rec.shield = r.shield;
                if (r.done) rec.fade = null;
                out.set(id, { kind: "aegis_clamp", grip: r.grip, shield: r.shield, sinceRaise: r.sinceRaise, sinceSpent: r.sinceSpent, seat, orbScale: scale, time });
              } else if (rec.breakTickId === t.anim.tickId) {
                // Shield already finished dissolving after being broken earlier in this same tick — stay off!
                rec.grip = 0; rec.shield = 0;
                out.set(id, { kind: "aegis_clamp", grip: 0, shield: 0, seat, orbScale: scale, time });
              } else {
                const stBeat = beatT(t, "shields");
                const grip = smooth(stBeat / 0.55);
                const shield = smooth((stBeat - 0.16) / 0.74);
                rec.grip = grip; rec.shield = shield;
                out.set(id, { kind: "aegis_clamp", grip, shield, sinceRaise: Math.max(0, time - rec.raiseAt), sinceSpent: time - rec.spentAt, seat, orbScale: scale, time });
              }
            }
          } else if (t && wasShielded) {
            // Shield from previous tick is expiring: unhurried 0.45s plasma fizzle-out + 0.26s jaw release (continues past tick end if tick is short).
            if (rec.expireTickId !== t.anim.tickId) {
              rec.expireTickId = t.anim.tickId;
              rec.fade = { startAt: time, fromShield: Math.max(rec.shield, 1), fromGrip: Math.max(rec.grip, 1), shieldDur: AEGIS_SINK_DUR, gripDur: AEGIS_RELEASE_DUR, breakFlare: true };
            }
            if (rec.fade) {
              const r = evalFade(rec.fade);
              rec.grip = r.grip; rec.shield = r.shield;
              if (r.done) rec.fade = null;
              out.set(id, { kind: "aegis_clamp", grip: r.grip, shield: r.shield, sinceRaise: r.sinceRaise, sinceSpent: r.sinceSpent, seat, orbScale: scale, time });
            } else {
              rec.grip = 0; rec.shield = 0;
              out.set(id, { kind: "aegis_clamp", grip: 0, shield: 0, seat, orbScale: scale, time });
            }
          } else if (!anim && (lastShield.has(here) || (this.shieldedClamps.has(id) && (input.shields[side] ?? 0) > 0))) {
            this.shieldedClamps.add(id);
            rec.fade = null;
            rec.grip = 1; rec.shield = 1;
            const sinceRaise = Math.min(5, Math.max(0, time - rec.raiseAt));
            const sinceSpent = Math.min(5, Math.max(0, time - rec.spentAt));
            if (!input.settled && (sinceRaise < AEGIS_SETTLE_FLARE || sinceSpent < 0.45)) ctx.hasTail = true;
            out.set(id, { kind: "aegis_clamp", grip: 1, shield: 1, sinceRaise, sinceSpent, seat: 0, time });
          } else if (rec.fade) {
            // Continue an in-flight wall dissolve across tick end / idle until completely vanished.
            const r = evalFade(rec.fade);
            rec.grip = r.grip; rec.shield = r.shield;
            if (r.done) rec.fade = null;
            out.set(id, { kind: "aegis_clamp", grip: r.grip, shield: r.shield, sinceRaise: r.sinceRaise, sinceSpent: r.sinceSpent, seat, orbScale: scale, time });
          } else if (!anim && !input.settled && rec.shield > 0.01) {
            // Shield cleared while idle (e.g. Undo / Reset): dissolve smoothly instead of snapping off.
            rec.fade = { startAt: time, fromShield: rec.shield, fromGrip: rec.grip, shieldDur: 0.36, gripDur: 0.24, breakFlare: true };
            const r = evalFade(rec.fade);
            rec.grip = r.grip; rec.shield = r.shield;
            out.set(id, { kind: "aegis_clamp", grip: r.grip, shield: r.shield, sinceRaise: r.sinceRaise, sinceSpent: r.sinceSpent, seat, orbScale: scale, time });
          } else {
            rec.grip = 0; rec.shield = 0;
            out.set(id, { kind: "aegis_clamp", grip: 0, shield: 0, seat, orbScale: scale, time });
          }
          break;
        }
        case "splitter": {
          if (t && has("split")) {
            const rawSplit = since(t, "flow", SPLIT_AT * 0.98);
            if (rawSplit !== undefined && rawSplit >= 0) {
              const existing = this.splitSpark.get(id);
              if (!existing || existing.tickId !== t.anim.tickId) {
                this.splitSpark.set(id, { tickId: t.anim.tickId, at: time - rawSplit });
              }
            }
          }
          let sinceSplit: number | undefined;
          const spRec = this.splitSpark.get(id);
          if (spRec) {
            const elapsed = time - spRec.at;
            if (elapsed >= 0 && elapsed < SPLIT_TAIL) {
              sinceSplit = elapsed;
              if (!anim) ctx.hasTail = true;
            } else if (elapsed >= SPLIT_TAIL) {
              this.splitSpark.delete(id);
            }
          }
          out.set(id, { kind: "splitter", sinceSplit, time });
          break;
        }
        case "skim_pipe": {
          if (t && has("skim")) {
            const rawSkim = since(t, "flow", SKIM_AT * 0.98);
            if (rawSkim !== undefined && rawSkim >= 0) {
              const existing = this.splitSpark.get(id);
              if (!existing || existing.tickId !== t.anim.tickId) {
                this.splitSpark.set(id, { tickId: t.anim.tickId, at: time - rawSkim });
              }
            }
          }
          let sinceSkim: number | undefined;
          const spRec = this.splitSpark.get(id);
          if (spRec) {
            const elapsed = time - spRec.at;
            if (elapsed >= 0 && elapsed < SPLIT_TAIL) {
              sinceSkim = elapsed;
              if (!anim) ctx.hasTail = true;
            } else if (elapsed >= SPLIT_TAIL) {
              this.splitSpark.delete(id);
            }
          }
          out.set(id, { kind: "skim_pipe", sinceSkim, time });
          break;
        }
        case "alternator_gate": {
          const straight = worldSide(m.tile, "E");
          const flip = evs.find((e): e is Extract<TickEvent, { type: "alt_flip" }> => e.type === "alt_flip");
          const wantParity = t && flip ? (flip.firedDir === straight ? 1 : 0) : alternatorActiveDir(m) === straight ? 1 : 0;
          let base = this.altTurns.get(id);
          if (base === undefined || (base & 1) !== wantParity) {
            base = base === undefined ? wantParity : base + 1;
            this.altTurns.set(id, base);
          }
          if (t && flip) {
            const f0 = flip.firedDir === straight ? 1 : 0, f1 = flip.nextDir === straight ? 1 : 0;
            // the orb clears the gate in the first half of `flow`; the cam turns smoothly across the second half
            const move = t.anim.phase === "flow" ? smooth((t.anim.phaseProgress - 0.40) / 0.56) : 1;
            if (move > 0) this.altPending.set(id, t.anim.tickId);
            out.set(id, { kind: "alternator_gate", f: lerp(f0, f1, move), turns: base + move });
          } else {
            const active = alternatorActiveDir(m);
            out.set(id, { kind: "alternator_gate", f: active === straight ? 1 : 0, turns: base });
          }
          break;
        }
        case "momentum_bend":
        case "momentum_rail": {
          const isBend = m.assetId === "momentum_bend";
          const coils = isBend ? tileMeta("momentum_bend").anchors.coils : tileMeta("momentum_rail").anchors.coils;
          const rawPulse = coils.map((c) => pulseAt(m, c.s, 0.07, 0.3, true));
          const smoothed = smoothCoils(id, rawPulse);
          let lead: { s: number; rush: number; opacity?: number; radiusScale?: number } | null = null;
          let leadScore = 0;
          let reverse = false;
          const flowRaw = t && t.anim.phase === "flow" ? clamp01(t.anim.phaseProgress) : 0;
          for (const o of passes(id)) {
            if (!o.moving) continue;
            const rev = isReversed(m, o);
            if (o.s > 0 && o.s < o.route.length) {
              // Smooth envelope so the boost ribbon never snaps ON at flow@0 or snaps OFF at restS / exit.
              const startEnv = smooth(flowRaw / 0.22);
              const stopEnv = o.entering
                ? 1 - smooth((flowRaw - 0.55) / 0.33)
                : 1 - smooth((o.s - (o.route.length - 0.36)) / 0.36);
              const envOp = clamp01(o.opacity) * startEnv * stopEnv;
              const rush = clamp01(o.s / 0.9);
              const score = rush * envOp;
              if (envOp > 0.004 && score > leadScore) {
                leadScore = score;
                lead = { s: o.s, rush, opacity: envOp, radiusScale: o.scale };
                reverse = rev;
              }
            }
            if (t && o.s >= o.route.length && o.sinceExit !== undefined && o.sinceExit >= 0) {
              const existing = this.bendExit.get(id);
              if (!existing || existing.tickId !== t.anim.tickId) {
                this.bendExit.set(id, { tickId: t.anim.tickId, at: time - o.sinceExit, reverse: rev });
              }
            }
          }
          let sinceExit: number | undefined;
          const exitRec = this.bendExit.get(id);
          if (exitRec) {
            const elapsed = time - exitRec.at;
            if (elapsed >= 0 && elapsed < BEND_EXIT_TAIL) {
              sinceExit = elapsed;
              if (!lead) reverse = exitRec.reverse;
              if (!anim) ctx.hasTail = true;
            } else if (elapsed >= BEND_EXIT_TAIL) {
              this.bendExit.delete(id);
            }
          }
          if (isBend) {
            const pulse = [smoothed[0], smoothed[1], smoothed[2], smoothed[3]] as [number, number, number, number];
            out.set(id, { kind: "momentum_bend", pulse, lead, sinceExit, reverse, time });
          } else {
            const pulse = [smoothed[0], smoothed[1], smoothed[2]] as [number, number, number];
            out.set(id, { kind: "momentum_rail", pulse, lead, sinceExit, reverse, time });
          }
          break;
        }
        case "echo_frame": {
          if (seenTiles.has(id)) break;
          seenTiles.add(id);
          const parts = [...mapping.cells.values()].filter((c) => c.tileId === id);
          const entryCell = parts.find((c) => c.modelCell[0] < 0);
          const exitCell = parts.find((c) => c.modelCell[0] > 0);

          let rawPass0 = 0, rawPass1 = 0;
          for (const o of passes(id)) {
            if (!o.moving) continue;
            const glint = 0.45 * proximityPulse(o.s - 0.5, 0.11, 0.22) * clamp01(o.opacity);
            if (entryCell && sameRoute(o.route, entryCell)) rawPass0 = Math.max(rawPass0, glint);
            if (exitCell && sameRoute(o.route, exitCell)) rawPass1 = Math.max(rawPass1, glint);
          }
          const smoothPass = smoothCoils(id, [rawPass0, rawPass1]);
          const pass: [number, number] = [smoothPass[0], smoothPass[1]];

          const echoEv = t && entryCell
            ? (evAt.get(`echo:${entryCell.x},${entryCell.y}`) ?? []).find((e): e is Extract<TickEvent, { type: "wrapper_echo" }> => e.type === "wrapper_echo")
            : undefined;
          const merged = !!(echoEv && entryCell && (evAt.get(key2(entryCell.x, entryCell.y)) ?? []).some((e) => e.type === "combine"));

          let charge = 0, launch = 0, land = 0, u = -1, sinceLaunch = -1, landed = -1, near = 0, tie = 0, merge = 0;

          const evalLanded = (landSec: number, sinceSec: number, isMerged: boolean): boolean => {
            if (landSec >= ECHO_TAIL) return false;
            const fade = 1 - smooth((landSec - 0.28) / (ECHO_TAIL - 0.28));
            landed = landSec;
            sinceLaunch = sinceSec;
            land = smooth(landSec / 0.025) * Math.exp(-landSec / 0.16) * fade;
            launch = sinceSec >= 0 ? smooth(sinceSec / 0.025) * Math.exp(-sinceSec / 0.20) * fade : 0;
            near = 1 - smooth(landSec / 0.10);
            tie = Math.exp(-landSec / 0.18) * fade;
            merge = isMerged ? land : 0;
            u = 1 + (landSec / 0.34) * 0.44;
            return true;
          };

          if (t && echoEv) {
            let rec = this.echoAnim.get(id);
            if (!rec || rec.tickId !== t.anim.tickId) {
              rec = { tickId: t.anim.tickId, merged, launchAt: null, landAt: null };
              this.echoAnim.set(id, rec);
            }
            const mw = t.anim.phaseWindows.machine;
            const machineDur = Math.max(0.12, (mw ? mw.end - mw.start : 0.35) * t.dur);
            if (phaseReached(t.anim, "machine")) {
              const mt = beatT(t, "machine");
              if (mt < 0.14) {
                charge = smooth(mt / 0.14);
                tie = 0.35 * charge;
              } else if (mt < 0.80) {
                u = clamp01((mt - 0.14) / 0.66);
                sinceLaunch = Math.max(0, (mt - 0.14) * machineDur);
                rec.launchAt = time - sinceLaunch;
                charge = 1 - smooth(u / 0.12);
                launch = smooth(u / 0.08) * Math.exp(-sinceLaunch / 0.20);
                tie = lerp(0.35, 1.0, smooth(u / 0.14));
                near = smooth((u - 0.5) / 0.5);
              } else if (mt < 1) {
                const landSec = Math.max(0, (mt - 0.80) * machineDur);
                const sinceSec = Math.max(0, (mt - 0.14) * machineDur);
                rec.landAt = time - landSec;
                rec.launchAt = time - sinceSec;
                evalLanded(landSec, sinceSec, rec.merged);
              } else {
                if (rec.landAt === null) {
                  const rawLanded = mw ? Math.max(0, (t.anim.progress - (mw.start + 0.80 * (mw.end - mw.start))) * t.dur) : 0.20 * machineDur;
                  rec.landAt = time - rawLanded;
                }
                if (rec.launchAt === null) rec.launchAt = rec.landAt - 0.66 * machineDur;
                const landSec = Math.max(0, time - rec.landAt);
                const sinceSec = Math.max(0, time - rec.launchAt);
                if (!evalLanded(landSec, sinceSec, rec.merged)) {
                  this.echoAnim.delete(id);
                }
              }
            }
          } else {
            const rec = this.echoAnim.get(id);
            if (rec && rec.landAt !== null) {
              const landSec = Math.max(0, time - rec.landAt);
              const sinceSec = rec.launchAt !== null ? Math.max(0, time - rec.launchAt) : landSec + 0.3;
              if (evalLanded(landSec, sinceSec, rec.merged)) {
                if (!anim) ctx.hasTail = true;
              } else {
                this.echoAnim.delete(id);
              }
            } else if (rec) {
              this.echoAnim.delete(id);
            }
          }

          out.set(id, { kind: "echo_frame", charge, launch, land, u, since: sinceLaunch, landed, near, pass, tie, merge, time });
          break;
        }
        case "resonator": {
          if (seenTiles.has(id)) break;
          seenTiles.add(id);
          const meta = tileMeta("resonator");
          // the wings and the core are cells of one placement: gather them
          const parts = [...mapping.cells.values()].filter((c) => c.tileId === id);
          const arch: [number, number] = [0, 0];
          const wingCells = meta.anchors.wings.map((w) => parts.find((c) => c.modelCell[0] === w.cell[0] && c.modelCell[1] === w.cell[1]));
          meta.anchors.wings.forEach((w, i) => {
            const cell = wingCells[i];
            if (!cell) return;
            for (const o of passes(id)) if (o.route.model === "wing" && sameRoute(o.route, cell)) arch[i] = Math.max(arch[i], proximityPulse(o.s - w.archS, 0.12, 0.24) * clamp01(o.opacity));
          });
          const core = parts.find((c) => c.kind === "resonator");
          const run: [number, number] = [-1, -1];
          let ring = 0, charge = 0;
          const coupler: [number, number] = [0, 0];
          const rings = core && t ? (evAt.get(key2(core.x, core.y)) ?? []).some((e) => e.type === "produce") : false;
          if (t && rings) {
            const mt = beatT(t, "machine");
            const rVal = mt > 0 && mt < 0.65 ? mt / 0.65 : -1;
            const cVal = Math.sin(Math.PI * clamp01(mt / 0.78));
            const nextPiece = core?.instanceId ? t.anim.nextState[side].board.pieces.find((p) => p.instanceId === core.instanceId) : undefined;
            let anyWing = false;
            wingCells.forEach((cell, i) => {
              if (cell && nextPiece?.cellStates[cell.cellIndex]?.orb) {
                anyWing = true;
                run[i] = rVal;
                coupler[i] = cVal;
              }
            });
            if (!anyWing) {
              run[0] = run[1] = rVal;
              coupler[0] = coupler[1] = cVal;
            }
            ring = smooth((mt - 0.32) / 0.28) * (1 - smooth((mt - 0.70) / 0.30));
            // Smooth bell peaking while the orb condenses in the dish and settling cleanly to 0 by tick end.
            charge = smooth(mt / 0.45) * (1 - smooth((mt - 0.55) / 0.45));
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
            if (t.anim.phase === "flow") {
              for (const o of passes(id)) if (o.moving && o.entering) flare = Math.max(flare, proximityPulse(o.s - 0.5, 0.15, 0.3) * clamp01(o.opacity));
              this.shuttleFlare.set(id, flare);
            } else {
              // Cool smoothly from the exact flare reached at the end of `flow` (never jumping up at flow -> shields/machine).
              const carried = this.shuttleFlare.get(id) ?? 0;
              flare = carried * (1 - smooth(mt / 0.65));
              if (mt >= 0.65) this.shuttleFlare.delete(id);
            }
          } else {
            this.shuttleFlare.delete(id);
          }
          out.set(id, { kind: "shuttle_2x", f, slide, flare, time });
          break;
        }
        case "combiner": {
          const combineEv = t ? evs.some((e) => e.type === "combine") : false;
          // Gentle warm glow & local X offset for any orb traveling through or resting inside the glass tube.
          let tubeWarm = 0;
          let orbX = 0;
          let bestW = 0;
          for (const o of passes(id)) {
            const inTube = (1 - smooth((Math.abs(o.s - 0.5) - 0.14) / 0.18)) * clamp01(o.opacity);
            if (inTube > bestW) {
              bestW = inTube;
              tubeWarm = 0.34 * inTube;
              if (o.s >= 0.5) orbX = Math.min(0.24, o.s - 0.5);
              else if (o.route.model === "input0") orbX = Math.max(-0.24, o.s - 0.5);
              else orbX = 0;
            }
          }

          let flash = 0;
          let warm = tubeWarm;
          let x = orbX;
          let react = 0;
          let fill = 0;
          let flow = 0;

          if (t && combineEv) {
            x = 0;
            const flowWin = t.anim.phaseWindows.flow;
            const rawStart = flowWin ? (t.anim.progress - (flowWin.start + 0.78 * (flowWin.end - flowWin.start))) * t.dur : 0;
            let rec = this.combFusion.get(id);
            if (!rec || rec.tickId !== t.anim.tickId) {
              rec = { tickId: t.anim.tickId, startAt: time - Math.max(0, rawStart), tailAt: null };
              this.combFusion.set(id, rec);
            }
            const churnT = Math.max(0, time - rec.startAt);
            flow = -13.0 * churnT;

            if (t.anim.phase === "flow") {
              const pre = smooth((clamp01(t.anim.phaseProgress) - 0.78) / 0.22);
              flash = 0.35 * pre;
              fill = 0.40 * pre;
              react = 0.65 * pre;
              warm = Math.max(tubeWarm, 0.30 * pre);
            } else if (!phaseReached(t.anim, "machine")) {
              // Hold pre-ignition plasma containment steadily across intermediate beats (shields / offense).
              flash = 0.35;
              fill = 0.40;
              react = 0.65;
              warm = Math.max(tubeWarm, 0.30);
            } else {
              const mt = beatT(t, "machine");
              if (mt < 1) {
                const ignite = smooth(mt / 0.14) * Math.exp(-Math.max(0, mt - 0.08) * 4.2);
                const condenseFlash = 0.42 * smooth((mt - 0.48) / 0.10) * Math.exp(-Math.max(0, mt - 0.54) * 5.2);
                const baseFlash = 0.35 * (1 - smooth(mt / 0.25));
                flash = clamp01(Math.max(baseFlash, ignite + condenseFlash));
                const spread = lerp(0.40, 1.0, smooth(mt / 0.22));
                const draw = smooth((mt - 0.55) / 0.45);
                fill = spread * (1 - 0.88 * draw);
                const surge = lerp(0.65, 2.0, smooth(mt / 0.18));
                react = surge * (1 - 0.90 * draw) * (1 + 0.06 * smooth(mt / 0.10) * Math.sin(churnT * 36.0));
                warm = Math.max(tubeWarm, lerp(0.30, 0.55, smooth((mt - 0.45) / 0.55)));
              } else {
                if (rec.tailAt === null) {
                  const rawEnd = since(t, "machine", 1);
                  rec.tailAt = time - Math.max(0, rawEnd ?? 0);
                }
                const elapsed = Math.max(0, time - rec.tailAt);
                if (elapsed < COMB_TAIL) {
                  const k = 1 - smooth(elapsed / COMB_TAIL);
                  flash = 0.05 * k;
                  fill = 0.12 * k;
                  react = 0.20 * k;
                  warm = Math.max(tubeWarm, lerp(tubeWarm, 0.55, k));
                }
              }
            }
          } else {
            const rec = this.combFusion.get(id);
            if (rec) {
              if (rec.tailAt === null) rec.tailAt = time;
              const elapsed = Math.max(0, time - rec.tailAt);
              if (elapsed < COMB_TAIL) {
                const k = 1 - smooth(elapsed / COMB_TAIL);
                flash = 0.05 * k;
                fill = 0.12 * k;
                react = 0.20 * k;
                warm = Math.max(tubeWarm, lerp(tubeWarm, 0.55, k));
                flow = -13.0 * Math.max(0, time - rec.startAt);
                if (!anim) ctx.hasTail = true;
              } else {
                this.combFusion.delete(id);
              }
            }
          }

          out.set(id, { kind: "combiner", flash, warm, x, react, fill, flow, time });
          break;
        }
        case "capacitor": {
          const releaseEvery = m.cellDef?.accumulator?.releaseEvery ?? 3;
          const prevPiece = t && m.instanceId ? t.anim.prevState[side].board.pieces.find((p) => p.instanceId === m.instanceId) : undefined;
          const nextPiece = t && m.instanceId ? t.anim.nextState[side].board.pieces.find((p) => p.instanceId === m.instanceId) : undefined;
          const prevSt = prevPiece?.cellStates[m.cellIndex];
          const nextSt = nextPiece?.cellStates[m.cellIndex];

          // Leg gauge LEDs track turn/fuse countdown along `releaseEvery`.
          const litOf = (cs: typeof st): number => {
            if (!cs || cs.storedValue <= 0) return 0;
            if (cs.orb !== null) return 3; // blocked release: all 3 ticks ready
            const cd = cs.countdown || releaseEvery;
            return Math.min(3, Math.max(1, Math.round(((releaseEvery - cd) / Math.max(1, releaseEvery)) * 3)));
          };

          // Glass dome motes / vortex size track the number of orbs ingested since last release (clamped to 3 tiers).
          const rawOrbsOf = (cs: typeof st): number => {
            if (!cs || cs.storedValue <= 0) return 0;
            return Math.max(1, cs.storedCount ?? 1);
          };
          const orbsOf = (cs: typeof st): number => Math.min(3, rawOrbsOf(cs));

          let rec = this.capState.get(id);
          if (!rec) {
            rec = { angle: 0, release: null, swell: null, releaseTickId: -1, swellTickId: -1 };
            this.capState.set(id, rec);
          }

          const relEv = t ? has("accumulate_release") : false;
          const chargeEv = t ? has("accumulate_charge") : false;
          const prevLit = litOf(t ? prevSt : st);
          const nextLit = litOf(t ? nextSt : st);
          const prevOrbs = orbsOf(t ? prevSt : st);
          const nextOrbs = orbsOf(t ? nextSt : st);

          let ticks: [number, number, number] = [0, 0, 0];
          let motes: [number, number, number] = [0, 0, 0];
          let charge = 0;
          let flare = 0;
          let size = 0;

          const steadyFor = (lit: number, orbs: number): void => {
            ticks = [lit >= 1 ? 1 : 0, lit >= 2 ? 1 : 0, lit >= 3 ? 1 : 0];
            motes = [orbs >= 1 ? 1 : 0, orbs >= 2 ? 1 : 0, orbs >= 3 ? 1 : 0];
            charge = orbs / 3;
            flare = 0;
            size = CAP_SIZE[orbs] ?? 0;
          };

          const evalRelease = (fromLit: number, fromOrbs: number, peakOrbs: number, elapsed: number): boolean => {
            if (elapsed >= CAP_TAIL) return false;
            const rise = smooth(elapsed / 0.06);
            const fl = smooth(elapsed / 0.035) * Math.exp(-elapsed / 0.18) * (1 - smooth((elapsed - 0.42) / 0.13));
            const fade = 1 - smooth((elapsed - 0.14) / 0.36);
            const collapse = smooth((elapsed - 0.04) / 0.44);
            ticks = [0, 1, 2].map((j) => (j < fromLit ? 1 + 0.6 * fl : rise * (1 + 0.6 * fl)) * fade) as [number, number, number];
            motes = [0, 1, 2].map((j) => (j < fromOrbs ? 1 : j < peakOrbs ? rise : 0) * (1 - collapse)) as [number, number, number];
            flare = fl;
            size = lerp(CAP_SIZE[fromOrbs] ?? 0, CAP_SIZE[peakOrbs] ?? 0, rise) * (1 + 0.22 * fl) * (1 - collapse);
            charge = lerp(fromOrbs / 3, peakOrbs / 3, rise) * Math.exp(-elapsed / 0.26) * (1 - smooth((elapsed - 0.36) / 0.19));
            return true;
          };

          const evalSwell = (
            fromLit: number,
            toLit: number,
            fromOrbs: number,
            toOrbs: number,
            elapsed: number,
          ): boolean => {
            const orbsChanging = toOrbs > fromOrbs;
            const dur = orbsChanging ? CAP_SWELL_DUR : CAP_TICK_ON;
            if (elapsed >= dur) return false;
            const onK = smooth(elapsed / CAP_TICK_ON);
            const swK = smooth(elapsed / CAP_SWELL_DUR);
            ticks = [0, 1, 2].map((j) => (j < fromLit ? 1 : j < toLit ? onK : 0)) as [number, number, number];
            motes = [0, 1, 2].map((j) => (j < fromOrbs ? 1 : j < toOrbs ? swK : 0)) as [number, number, number];
            flare = 0;
            size = orbsChanging
              ? lerp(CAP_SIZE[fromOrbs] ?? 0, CAP_SIZE[toOrbs] ?? 0, easeOutBack(clamp01(elapsed / CAP_SWELL_DUR)))
              : (CAP_SIZE[fromOrbs] ?? 0);
            charge = orbsChanging ? lerp(fromOrbs / 3, toOrbs / 3, swK) : fromOrbs / 3;
            return true;
          };

          const continuePriorTail = (fallbackLit: number, fallbackOrbs: number): void => {
            if (rec.release && (!t || rec.release.tickId !== t.anim.tickId)) {
              if (evalRelease(rec.release.fromLit, rec.release.fromOrbs, rec.release.peakOrbs, Math.max(0, time - rec.release.at))) return;
              rec.release = null;
            }
            if (rec.swell && (!t || rec.swell.tickId !== t.anim.tickId)) {
              if (evalSwell(rec.swell.fromLit, rec.swell.toLit, rec.swell.fromOrbs, rec.swell.toOrbs, Math.max(0, time - rec.swell.at))) return;
              rec.swell = null;
            }
            steadyFor(fallbackLit, fallbackOrbs);
          };

          if (t && relEv) {
            if (!phaseReached(t.anim, "machine")) {
              continuePriorTail(prevLit, prevOrbs);
            } else {
              if (rec.releaseTickId !== t.anim.tickId) {
                const rawRel = since(t, "machine", 0) ?? 0;
                let arriving = 0;
                if (chargeEv) {
                  for (const ev of t.anim.events) {
                    if (ev.type === "orb_move" && ev.side === side && ev.toX === m.x && ev.toY === m.y) arriving++;
                  }
                  if (arriving === 0) arriving = 1;
                }
                const peakOrbs = Math.min(3, rawOrbsOf(prevSt) + arriving);
                rec.releaseTickId = t.anim.tickId;
                rec.swell = null;
                rec.release = {
                  tickId: t.anim.tickId,
                  at: time - Math.max(0, rawRel),
                  fromLit: prevLit,
                  fromOrbs: prevOrbs,
                  peakOrbs,
                };
              }
              if (rec.release) {
                if (!evalRelease(rec.release.fromLit, rec.release.fromOrbs, rec.release.peakOrbs, Math.max(0, time - rec.release.at))) {
                  rec.release = null;
                  steadyFor(nextLit, nextOrbs);
                }
              } else {
                steadyFor(nextLit, nextOrbs);
              }
            }
          } else if (t && (nextLit > prevLit || nextOrbs > prevOrbs)) {
            const hasMachine = !!t.anim.phaseWindows.machine;
            const started = hasMachine ? phaseReached(t.anim, "machine") : t.anim.progress >= 0.5;
            if (!started) {
              continuePriorTail(prevLit, prevOrbs);
            } else {
              if (rec.swellTickId !== t.anim.tickId) {
                const rawSw = hasMachine ? (since(t, "machine", 0) ?? 0) : Math.max(0, (t.anim.progress - 0.5) * t.dur);
                rec.swellTickId = t.anim.tickId;
                rec.release = null;
                rec.swell = {
                  tickId: t.anim.tickId,
                  at: time - Math.max(0, rawSw),
                  fromLit: prevLit,
                  toLit: nextLit,
                  fromOrbs: prevOrbs,
                  toOrbs: nextOrbs,
                };
              }
              if (rec.swell) {
                if (!evalSwell(rec.swell.fromLit, rec.swell.toLit, rec.swell.fromOrbs, rec.swell.toOrbs, Math.max(0, time - rec.swell.at))) {
                  rec.swell = null;
                  steadyFor(nextLit, nextOrbs);
                }
              } else {
                steadyFor(nextLit, nextOrbs);
              }
            }
          } else if (!anim && rec.release) {
            if (evalRelease(rec.release.fromLit, rec.release.fromOrbs, rec.release.peakOrbs, Math.max(0, time - rec.release.at))) {
              ctx.hasTail = true;
            } else {
              rec.release = null;
              steadyFor(nextLit, nextOrbs);
            }
          } else if (!anim && rec.swell) {
            if (evalSwell(rec.swell.fromLit, rec.swell.toLit, rec.swell.fromOrbs, rec.swell.toOrbs, Math.max(0, time - rec.swell.at))) {
              ctx.hasTail = true;
            } else {
              rec.swell = null;
              steadyFor(nextLit, nextOrbs);
            }
          } else {
            continuePriorTail(t ? prevLit : nextLit, t ? prevOrbs : nextOrbs);
          }

          // Advance vortex angle smoothly ONLY during active tick animations or transient tails (never at idle -> 0 fps idle).
          const activelySpinning = !!anim || rec.release !== null || rec.swell !== null;
          if (activelySpinning && ctx.dt > 0 && ctx.dt < 0.5 && (size > 0.004 || flare > 0.004)) {
            const spinSpeed = lerp(CAP_SPIN[0], CAP_SPIN[3], clamp01(charge + 0.5 * flare));
            rec.angle -= spinSpeed * ctx.dt;
          }

          out.set(id, { kind: "capacitor", ticks, charge, flare, angle: rec.angle, size, motes, time });

          // Emit banked charge numeral centered inside the glass dome when storedValue > 0 (and not covered by a released orb).
          let bankedVal = 0;
          let bankedOpacity = 1;
          if (t) {
            const machineStarted = phaseReached(t.anim, "machine");
            const mt = beatT(t, "machine");
            if (relEv) {
              if (!machineStarted && (prevSt?.storedValue ?? 0) > 0 && !prevSt?.orb) {
                bankedVal = prevSt!.storedValue;
              }
            } else if (!machineStarted) {
              if ((prevSt?.storedValue ?? 0) > 0 && !prevSt?.orb) bankedVal = prevSt!.storedValue;
            } else if ((nextSt?.storedValue ?? 0) > 0 && !nextSt?.orb) {
              const hadPrev = (prevSt?.storedValue ?? 0) > 0 && !prevSt?.orb;
              bankedVal = hadPrev && mt < 0.25 ? prevSt!.storedValue : nextSt!.storedValue;
              bankedOpacity = hadPrev ? 1 : smooth((mt - 0.12) / 0.32);
            }
          } else if ((st?.storedValue ?? 0) > 0 && !st?.orb) {
            bankedVal = st!.storedValue;
          }
          if (bankedVal > 0 && bankedOpacity > 0.05) {
            const w = this.world(side, m.x, m.y, CAP_DOME_Z, input);
            ctx.badges.push({
              key: `${side}:cap:${m.x},${m.y}`,
              side,
              x: w.x,
              y: w.y,
              z: w.z,
              value: bankedVal,
              streak: 0,
              opacity: bankedOpacity,
            });
          }
          break;
        }
        default:
          break;
      }
    }
  }

  // ---- combat fx (3D board-edge shield barriers + cross-lane elevated crimson laser lances) ----

  private computeCombatFx(input: SceneInput, t: Timing | null): { fx: CombatFx3D; activeTail: boolean } {
    const anim = t?.anim ?? null;
    const time = input.time;
    const settled = !!input.settled;
    let activeTail = false;

    // 1. Spawn elevated crimson laser lances on offense damage events (wall-clock tracked so tails settle smoothly)
    if (t && anim) {
      for (let i = 0; i < anim.events.length; i++) {
        const ev = anim.events[i];
        if (ev.type !== "damage") continue;
        const ph = offensePhaseFor(anim, ev.sourceSide);
        const rawShot = since(t, ph, 0.08);
        if (rawShot === undefined || rawShot < 0) continue;
        const key = `${anim.tickId}:${ev.sourceSide}:${ev.x},${ev.y}:${i}`;
        if (!this.activeLasers.has(key)) {
          const targetZSign = ev.targetSide === "player" ? 1 : -1;
          const origin = cellToWorld(input.size, ev.sourceSide, ev.x, ev.y, 0, targetZSign * 0.26, 0.32);
          const targetZ = targetZSign * SHIELD_BARRIER_Z;
          this.activeLasers.set(key, {
            key,
            tickId: anim.tickId,
            at: time - rawShot,
            from: [origin.x, origin.y, origin.z],
            to: [origin.x, 0.19, targetZ],
            damage: ev.raw,
            blocked: ev.blocked > 0,
            hpHit: ev.hpLoss > 0,
            targetSide: ev.targetSide,
            hitX: origin.x,
          });
        }
      }
    }

    // Collect active beams, shield impact ripples, and unblocked edge hit flashes
    const beams: LaserBeam3D[] = [];
    const shieldHit: Record<BoardSide, BoardShield3D["hit"]> = { enemy: null, player: null };
    const edgeHits: Record<BoardSide, BoardHitFlash3D | null> = { enemy: null, player: null };

    for (const [key, bm] of [...this.activeLasers]) {
      const age = time - bm.at;
      if (age < 0 || age >= BEAM_TAIL) {
        this.activeLasers.delete(key);
        continue;
      }
      if (!anim) activeTail = true;
      beams.push({ from: bm.from, to: bm.to, age, damage: bm.damage, blocked: bm.blocked });
      const hitAge = age - BEAM_HIT_DELAY;
      if (hitAge >= 0) {
        const intensity = clamp01(0.55 + 0.15 * Math.log2(Math.max(1, bm.damage)));
        if (bm.blocked) {
          const prev = shieldHit[bm.targetSide];
          if (!prev || hitAge < prev.age) shieldHit[bm.targetSide] = { x: bm.hitX, age: hitAge, intensity };
        }
        if (bm.hpHit) {
          const prev = edgeHits[bm.targetSide];
          if (!prev || hitAge < prev.age) edgeHits[bm.targetSide] = { x: bm.hitX, age: hitAge, intensity };
        }
      }
    }

    // 2. Front-edge holographic cobalt shield barriers (one per board, never covering any tile)
    const shields = {} as Record<BoardSide, BoardShield3D>;
    for (const side of SIDES) {
      const rec = this.boardShields[side];
      const evalBarrierFade = (): number => {
        if (!rec.fade) return 0;
        const elapsed = Math.max(0, time - rec.fade.startAt);
        const lvl = rec.fade.fromLevel * (1 - smooth(elapsed / rec.fade.dur));
        if (elapsed >= rec.fade.dur) {
          rec.fade = null;
          rec.level = 0;
          rec.strength = 0;
          return 0;
        }
        if (!anim) activeTail = true;
        rec.level = lvl;
        return lvl;
      };

      if (t && anim) {
        const shieldEvs = anim.events.filter((e): e is Extract<TickEvent, { type: "shield" }> => e.type === "shield" && e.side === side);
        const gained = shieldEvs.reduce((s, e) => s + e.value, 0);
        const prevShield = anim.prevState[side].shield;
        const nextShield = anim.nextState[side].shield;

        if (gained > 0) {
          if (!phaseReached(anim, "shields")) {
            // During `flow`, keep any existing barrier up seamlessly until `shields` refreshes it.
            if (prevShield > 0 && rec.level > 0.01) {
              rec.strength = prevShield;
            } else {
              rec.level = 0;
              rec.strength = 0;
            }
          } else {
            if (rec.raiseTickId !== anim.tickId) {
              rec.raiseTickId = anim.tickId;
              rec.fade = null;
            }
            // If incoming offense breaks this shield on the same tick, start a full 0.46s fizzle-out
            // right after the cobalt impact ripple lands (continuing smoothly into the settle tail).
            if (nextShield <= 0 && rec.breakTickId !== anim.tickId) {
              const oppSide: BoardSide = side === "player" ? "enemy" : "player";
              const oppWin = anim.phaseWindows[offensePhaseFor(anim, oppSide)];
              const breakProg = oppWin ? oppWin.start + 0.34 * (oppWin.end - oppWin.start) : 0.72;
              if (anim.progress >= breakProg) {
                rec.breakTickId = anim.tickId;
                rec.fade = { startAt: time, fromLevel: Math.max(rec.level, 1), dur: BOARD_SHIELD_SINK_DUR };
              }
            }
            if (rec.fade) {
              evalBarrierFade();
            } else if (rec.breakTickId === anim.tickId) {
              rec.level = 0;
              rec.strength = 0;
            } else {
              const stBeat = beatT(t, "shields");
              const fromLvl = prevShield > 0 ? 1 : 0;
              rec.level = lerp(fromLvl, 1, smooth((stBeat - 0.12) / 0.76));
              // Once opposing offense partially chips shield (nextShield > 0 < gained), drop strength smoothly on impact.
              const oppSide: BoardSide = side === "player" ? "enemy" : "player";
              const oppWin = anim.phaseWindows[offensePhaseFor(anim, oppSide)];
              const hitProg = oppWin ? oppWin.start + 0.25 * (oppWin.end - oppWin.start) : 1;
              rec.strength = anim.progress >= hitProg ? nextShield : gained;
            }
          }
        } else if (prevShield > 0) {
          // Shield from previous tick decays without renewal: full 0.46s plasma fizzle-out.
          if (rec.expireTickId !== anim.tickId) {
            rec.expireTickId = anim.tickId;
            rec.strength = prevShield;
            rec.fade = { startAt: time, fromLevel: Math.max(rec.level, 1), dur: BOARD_SHIELD_SINK_DUR };
          }
          if (rec.fade) evalBarrierFade();
          else { rec.level = 0; rec.strength = 0; }
        } else if (rec.fade) {
          evalBarrierFade();
        } else {
          rec.level = 0;
          rec.strength = 0;
        }
      } else {
        // Idle (anim === null)
        const liveShield = input.shields[side] ?? 0;
        if (liveShield > 0) {
          rec.fade = null;
          rec.level = 1;
          rec.strength = liveShield;
        } else if (rec.fade) {
          evalBarrierFade();
        } else if (!settled && rec.level > 0.01) {
          // Undo / Reset cleared shield: dissolve smoothly instead of snapping off.
          rec.fade = { startAt: time, fromLevel: rec.level, dur: 0.36 };
          evalBarrierFade();
        } else {
          rec.level = 0;
          rec.strength = 0;
        }
      }

      shields[side] = {
        strength: rec.strength,
        level: rec.level,
        hit: shieldHit[side],
      };
    }

    return { fx: { shields, beams, edgeHits, time }, activeTail };
  }

  /**
   * Computes 3D Rival Shift choreography during the live `shift` beat (dropping/lifting/spinning
   * rival tiles + pulsing violet-amber highlights + spotlight dim on static rival tiles) AND
   * persistent post-shift change outlines + tags during the following build phase (0 fps idle).
   */
  private computeShiftFx(
    input: SceneInput,
    t: Timing | null,
  ): {
    shiftFx: ShiftFx3D;
    shiftBadges: ShiftBadge[];
    hiddenEnemyGroups: Set<string>;
    dimStaticEnemy: boolean;
    orbLiftByCell: Map<string, number>;
  } {
    const empty = {
      shiftFx: { movingTiles: [], highlights: [] } as ShiftFx3D,
      shiftBadges: [] as ShiftBadge[],
      hiddenEnemyGroups: new Set<string>(),
      dimStaticEnemy: false,
      orbLiftByCell: new Map<string, number>(),
    };

    const anim = t?.anim ?? null;
    const isLiveShift = Boolean(anim && anim.hasShift && anim.phase === "shift");
    const sourceEvents = isLiveShift
      ? anim!.events
      : !anim && !input.settled && input.lastTickEvents
        ? input.lastTickEvents
        : null;
    if (!sourceEvents || sourceEvents.length === 0) return empty;

    const changes: ScriptedChange[] = [];
    for (const ev of sourceEvents) {
      if (ev.type === "script_event" && ev.actions?.length) {
        for (const act of ev.actions) changes.push(act);
      }
    }
    if (changes.length === 0) return empty;

    const { pieceDefs, size } = input;
    const cellsForChange = (ch: ScriptedChange): { x: number; y: number }[] => {
      const def = pieceDefs[ch.defId];
      if (!def) return [{ x: ch.x, y: ch.y }];
      const rot = ch.kind === "rotate" ? ch.toRotation : ch.rotation;
      const flip = ch.kind === "rotate" ? Boolean(ch.toFlipped) : Boolean(ch.flipped);
      return getFootprint(def, ch.x, ch.y, rot, flip).map((c) => ({ x: c.x, y: c.y }));
    };

    // Detect upgrades: a `remove` whose footprint overlaps a `place` in the same shift beat.
    const removedCellKeys = new Set<string>();
    const placedCellKeys = new Set<string>();
    for (const ch of changes) {
      const cells = cellsForChange(ch);
      if (ch.kind === "remove") for (const c of cells) removedCellKeys.add(key2(c.x, c.y));
      else if (ch.kind === "place") for (const c of cells) placedCellKeys.add(key2(c.x, c.y));
    }

    const movingTiles: ShiftMovingTile3D[] = [];
    const highlights: ShiftHighlightGroup3D[] = [];
    const shiftBadges: ShiftBadge[] = [];
    const hiddenEnemyGroups = new Set<string>();
    const orbLiftByCell = new Map<string, number>();

    const centroidOf = (cells: readonly { x: number; y: number }[], worldY: number): { x: number; y: number; z: number } => {
      let sx = 0, sz = 0;
      for (const c of cells) {
        const w = cellToWorld(size, "enemy", c.x, c.y);
        sx += w.x;
        sz += w.z;
      }
      const n = Math.max(1, cells.length);
      return { x: sx / n, y: worldY, z: sz / n };
    };

    // --- Idle / build-phase persistent indicator (0 fps!) ---
    if (!isLiveShift) {
      for (const ch of changes) {
        const cells = cellsForChange(ch);
        if (ch.kind === "remove") {
          // If an upgrade replaced these cells, let the new piece show "＋ SWAP" instead of doubling up.
          const replaced = cells.some((c) => placedCellKeys.has(key2(c.x, c.y)));
          if (replaced) continue;
          highlights.push({
            id: `recent-rm-${ch.instanceId}`,
            kind: "remove",
            cells,
            elevation: 0.008,
            intensity: 0.85,
            live: false,
          });
          const c = centroidOf(cells, 0.14);
          shiftBadges.push({ key: `sb-rm-${ch.instanceId}`, kind: "remove", label: "− OUT", x: c.x, y: c.y, z: c.z, live: false });
          continue;
        }
        if (ch.kind === "place") {
          const isUpgrade = cells.some((c) => removedCellKeys.has(key2(c.x, c.y)));
          const kind: ShiftChangeKind = isUpgrade ? "upgrade" : "place";
          highlights.push({
            id: `recent-pl-${ch.instanceId}`,
            kind,
            cells,
            elevation: SPEC.trayH + 0.009,
            intensity: 0.88,
            live: false,
          });
          const c = centroidOf(cells, SPEC.trayH + 0.22);
          shiftBadges.push({
            key: `sb-pl-${ch.instanceId}`,
            kind,
            label: isUpgrade ? "＋ SWAP" : "＋ NEW",
            x: c.x,
            y: c.y,
            z: c.z,
            live: false,
          });
          continue;
        }
        if (ch.kind === "rotate") {
          const isFlip = Boolean(ch.fromFlipped) !== Boolean(ch.toFlipped);
          highlights.push({
            id: `recent-rot-${ch.instanceId}`,
            kind: "rotate",
            cells,
            elevation: SPEC.trayH + 0.009,
            intensity: 0.88,
            live: false,
          });
          const c = centroidOf(cells, SPEC.trayH + 0.22);
          shiftBadges.push({
            key: `sb-rot-${ch.instanceId}`,
            kind: "rotate",
            label: isFlip ? "⇄ FLIP" : "↻ TURN",
            x: c.x,
            y: c.y,
            z: c.z,
            live: false,
          });
        }
      }
      return { shiftFx: { movingTiles, highlights }, shiftBadges, hiddenEnemyGroups, dimStaticEnemy: false, orbLiftByCell };
    }

    // --- Live `shift` beat choreography (1380 ms window) ---
    const sp = clamp01(anim!.phaseProgress);
    const pulseWave = 0.5 + 0.5 * Math.sin(sp * Math.PI * 4);
    const beaconT = (sp * 1.65) % 1;

    for (const ch of changes) {
      const def = pieceDefs[ch.defId];
      if (!def) continue;
      const cells = cellsForChange(ch);

      if (ch.kind === "remove") {
        const replaced = cells.some((c) => placedCellKeys.has(key2(c.x, c.y)));
        const rmDur = replaced ? 0.44 : 0.62;
        const u = clamp01(sp / rmDur);
        if (u < 1) {
          const easeU = u * u;
          const lift = lerp(0, 0.58, easeU);
          const scale = lerp(1, 0.06, clamp01((u - 0.28) / 0.72));
          for (const gt of ghostTilesFor(def, ch.x, ch.y, ch.rotation, Boolean(ch.flipped))) {
            const w = cellToWorld(size, "enemy", gt.x, gt.y);
            movingTiles.push({
              assetId: gt.assetId,
              x: w.x,
              y: lift,
              z: w.z,
              rotY: (normalizeQuarterTurns(gt.quarterTurnsCCW) * Math.PI) / 2,
              scaleX: gt.flipped ? -1 : 1,
              scale,
              lift,
            });
          }
        }
        if (!replaced) {
          highlights.push({
            id: `live-rm-${ch.instanceId}`,
            kind: "remove",
            cells,
            elevation: 0.008,
            intensity: lerp(0.7, 1.0, pulseWave),
            live: true,
            pulseT: beaconT,
          });
          const c = centroidOf(cells, 0.18);
          shiftBadges.push({ key: `sb-rm-${ch.instanceId}`, kind: "remove", label: "− OUT", x: c.x, y: c.y, z: c.z, live: true });
        }
        continue;
      }

      if (ch.kind === "place") {
        hiddenEnemyGroups.add(`enemy:${ch.instanceId}`);
        const isUpgrade = cells.some((c) => removedCellKeys.has(key2(c.x, c.y)));
        const kind: ShiftChangeKind = isUpgrade ? "upgrade" : "place";
        const start = isUpgrade ? 0.40 : 0.10;
        const dur = isUpgrade ? 0.52 : 0.72;
        const u = clamp01((sp - start) / dur);

        if (u > 0) {
          let lift: number;
          if (u < 0.78) {
            const drop = easeOutCubic(u / 0.78);
            lift = lerp(0.64, 0, drop);
          } else {
            // Subtle mechanical seat bounce on landing
            const b = (u - 0.78) / 0.22;
            lift = Math.sin(b * Math.PI) * 0.026;
          }
          const scale = u < 0.22 ? lerp(0.78, 1, easeOutCubic(u / 0.22)) : 1;
          for (const gt of ghostTilesFor(def, ch.x, ch.y, ch.rotation, Boolean(ch.flipped))) {
            const w = cellToWorld(size, "enemy", gt.x, gt.y);
            movingTiles.push({
              assetId: gt.assetId,
              x: w.x,
              y: lift,
              z: w.z,
              rotY: (normalizeQuarterTurns(gt.quarterTurnsCCW) * Math.PI) / 2,
              scaleX: gt.flipped ? -1 : 1,
              scale,
              lift,
            });
          }
        }
        highlights.push({
          id: `live-pl-${ch.instanceId}`,
          kind,
          cells,
          elevation: u > 0.72 ? SPEC.trayH + 0.009 : 0.008,
          intensity: lerp(0.72, 1.0, pulseWave),
          live: true,
          pulseT: beaconT,
        });
        const c = centroidOf(cells, SPEC.trayH + 0.24);
        shiftBadges.push({
          key: `sb-pl-${ch.instanceId}`,
          kind,
          label: isUpgrade ? "＋ SWAP" : "＋ NEW",
          x: c.x,
          y: c.y,
          z: c.z,
          live: true,
        });
        continue;
      }

      if (ch.kind === "rotate") {
        hiddenEnemyGroups.add(`enemy:${ch.instanceId}`);
        const fromFlip = Boolean(ch.fromFlipped);
        const toFlip = Boolean(ch.toFlipped);
        const isFlip = fromFlip !== toFlip;
        const rotT = shiftRotationEase(clamp01((sp - 0.08) / 0.76));
        const lift = 0.18 * Math.sin(Math.PI * clamp01((sp - 0.03) / 0.88));
        for (const cell of cells) orbLiftByCell.set(key2(cell.x, cell.y), lift);

        const pivot = cellToWorld(size, "enemy", ch.x, ch.y);
        if (!isFlip) {
          const deltaDeg = shortestRotationDeltaDeg(ch.fromRotation, ch.toRotation);
          // Engine rotation is CW (+90°); Three.js rotation.y is CCW (+Y up), so negate angle.
          const dYaw = (-(deltaDeg * Math.PI) / 180) * rotT;
          const cos = Math.cos(dYaw), sin = Math.sin(dYaw);
          for (const gt of ghostTilesFor(def, ch.x, ch.y, ch.fromRotation, fromFlip)) {
            const w0 = cellToWorld(size, "enemy", gt.x, gt.y);
            const ox = w0.x - pivot.x, oz = w0.z - pivot.z;
            const rx = pivot.x + ox * cos + oz * sin;
            const rz = pivot.z - ox * sin + oz * cos;
            movingTiles.push({
              assetId: gt.assetId,
              x: rx,
              y: lift,
              z: rz,
              rotY: (normalizeQuarterTurns(gt.quarterTurnsCCW) * Math.PI) / 2 + dYaw,
              scaleX: gt.flipped ? -1 : 1,
              scale: 1,
              lift,
            });
          }
        } else {
          // Flip transition: squeeze across X to midpoint, swap to mirrored target pose, expand cleanly.
          const useTo = rotT >= 0.5;
          const halfK = useTo ? (rotT - 0.5) / 0.5 : 1 - rotT / 0.5;
          const squash = lerp(0.08, 1, clamp01(halfK));
          const poseRot = useTo ? ch.toRotation : ch.fromRotation;
          const poseFlip = useTo ? toFlip : fromFlip;
          for (const gt of ghostTilesFor(def, ch.x, ch.y, poseRot, poseFlip)) {
            const w = cellToWorld(size, "enemy", gt.x, gt.y);
            movingTiles.push({
              assetId: gt.assetId,
              x: pivot.x + (w.x - pivot.x) * squash,
              y: lift,
              z: w.z,
              rotY: (normalizeQuarterTurns(gt.quarterTurnsCCW) * Math.PI) / 2,
              scaleX: (gt.flipped ? -1 : 1) * squash,
              scale: 1,
              lift,
            });
          }
        }

        highlights.push({
          id: `live-rot-${ch.instanceId}`,
          kind: "rotate",
          cells,
          elevation: SPEC.trayH + 0.009,
          intensity: lerp(0.75, 1.0, pulseWave),
          live: true,
          pulseT: beaconT,
        });
        const c = centroidOf(cells, SPEC.trayH + 0.24 + lift * 0.5);
        shiftBadges.push({
          key: `sb-rot-${ch.instanceId}`,
          kind: "rotate",
          label: isFlip ? "⇄ FLIP" : "↻ TURN",
          x: c.x,
          y: c.y,
          z: c.z,
          live: true,
        });
      }
    }

    return {
      shiftFx: { movingTiles, highlights },
      shiftBadges,
      hiddenEnemyGroups,
      dimStaticEnemy: true,
      orbLiftByCell,
    };
  }
}

// ---------------------------------------------------------------------------------------------
// mismatched-seam detection (ONLY opposing touching ports: out_out or in_in; zero open-end clutter)
// ---------------------------------------------------------------------------------------------

function findMismatchedSeams(
  board: BoardState,
  pieceDefs: PieceDefs,
  size: BoardSize,
  hiddenInstanceId: string | null,
  ghost: GhostFootprint | null,
): MismatchBadge[] {
  const portsByCell = new Map<string, { ports: PieceCellDef["ports"]; bidir: boolean; preview: boolean }>();

  for (const piece of board.pieces) {
    if (piece.instanceId === hiddenInstanceId) continue;
    const def = pieceDefs[piece.defId];
    if (!def) continue;
    for (const c of getPieceCells(piece, def)) {
      portsByCell.set(key2(c.x, c.y), { ports: c.ports, bidir: isBidirectionalCell(c.cellDef), preview: false });
    }
  }

  if (ghost && ghost.valid) {
    const def = pieceDefs[ghost.defId];
    if (def) {
      const ghostPiece = {
        instanceId: "__ghost__",
        defId: ghost.defId,
        x: ghost.x,
        y: ghost.y,
        rotation: ghost.rotation,
        flipped: Boolean(ghost.flipped),
        cellStates: [],
      };
      for (const c of getPieceCells(ghostPiece, def)) {
        if (c.x >= 0 && c.y >= 0 && c.x < size.width && c.y < size.height) {
          portsByCell.set(key2(c.x, c.y), { ports: c.ports, bidir: isBidirectionalCell(c.cellDef), preview: true });
        }
      }
    }
  }

  const out: MismatchBadge[] = [];
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const a = portsByCell.get(key2(x, y));
      if (!a) continue;
      for (const dir of ["E", "S"] as const) {
        const d = DIR_DELTA[dir];
        const b = portsByCell.get(key2(x + d.dx, y + d.dy));
        if (!b) continue;
        // Symmetric 2-port bidirectional tiles adapt to flow in either direction: never a mismatch.
        if (a.bidir || b.bidir) continue;
        const pa = a.ports[dir];
        const pb = b.ports[OPPOSITE[dir]];
        if (pa === "output" && pb === "output") {
          const w = cellToWorld(size, "player", x, y, 0.5 * d.dx, 0.5 * d.dy, SPEC.trayH + 0.04);
          out.push({ key: `mm:oo:${x},${y}:${dir}`, kind: "out_out", x: w.x, y: w.y, z: w.z, preview: a.preview || b.preview });
        } else if (pa === "input" && pb === "input") {
          const w = cellToWorld(size, "player", x, y, 0.5 * d.dx, 0.5 * d.dy, SPEC.trayH + 0.04);
          out.push({ key: `mm:ii:${x},${y}:${dir}`, kind: "in_in", x: w.x, y: w.y, z: w.z, preview: a.preview || b.preview });
        }
      }
    }
  }
  return out;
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

/** Arc length of a skim_pipe route at its paring blade hit point. */
function skimHitS(route: CellRoute): number {
  return Math.min(route.length, 0.5 + tileMeta("skim_pipe").anchors.hit[0]);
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
