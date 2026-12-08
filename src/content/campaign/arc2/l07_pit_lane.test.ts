import { describe, expect, it } from "vitest";
import { movePiece, placePiece } from "../../../engine/actions";
import { getPieceCells, rotateCellDef } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { PIT_LANE, PIT_LANE_SHIFT_TURN } from "./l07_pit_lane";

/** Generous horizon: every line here is decided by tick 28. */
const HORIZON = 40;
const SHIFT = PIT_LANE_SHIFT_TURN;
/** The Capacitor's slams: raw 2 + 2 + 2, released every 3 ticks — THE BEAT (≡ 0 mod 3). */
const SLAMS = [9, 12, 15, 18, 21, 24, 27];
const CAPACITOR = "pl-capacitor";
const SWITCH = "pl-b-switch";
const RAIL = "pl-a-rail";

type Act = (s: CombatState) => CombatState;
type Part = [cost: number, act: Act];
type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;
type ShuttleSlide = Extract<TickEvent, { type: "shuttle_slide" }>;
type WrapperEcho = Extract<TickEvent, { type: "wrapper_echo" }>;
type SkimEvent = Extract<TickEvent, { type: "skim" }>;
type SpillEvent = Extract<TickEvent, { type: "orb_spill" }>;

function freshState(encounter: EncounterDefinition = PIT_LANE): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

/** Places the first Bin card of `defId` (throws if illegal, so every line is proven legal). */
const place =
  (defId: string, x: number, y: number, rotation: Rotation = 0, flipped = false): Act =>
  (s) => {
    const item = s.tray.find((t) => t.defId === defId);
    if (!item) throw new Error(`Turn ${s.turn}: no "${defId}" left in the Bin`);
    const res = placePiece(s, PIECE_DEFS, item.trayId, x, y, rotation, flipped);
    if (!res.ok) throw new Error(`Turn ${s.turn}: placing ${defId} at (${x}, ${y}) refused: ${res.reason}`);
    return res.state;
  };

const pieceAt = (s: CombatState, x: number, y: number) => {
  const piece = s.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`Turn ${s.turn}: no player piece anchored at (${x}, ${y})`);
  return piece;
};

/** Moves the player piece anchored at (fx, fy) to (tx, ty) in a new pose: one edit, 1 mana. */
const moveTo =
  (fx: number, fy: number, tx: number, ty: number, rotation: Rotation = 0, flipped = false): Act =>
  (s) => {
    const res = movePiece(s, PIECE_DEFS, pieceAt(s, fx, fy).instanceId, tx, ty, rotation, flipped);
    if (!res.ok) throw new Error(`Turn ${s.turn}: move (${fx}, ${fy}) → (${tx}, ${ty}) refused: ${res.reason}`);
    return res.state;
  };

const seq =
  (...acts: Act[]): Act =>
  (s) =>
    acts.reduce((acc, act) => act(acc), s);

/** Merges action scripts; acts on the same turn run in argument order. */
function merge(...scripts: Array<Record<number, Act>>): Record<number, Act> {
  const out: Record<number, Act> = {};
  for (const script of scripts) {
    for (const [k, act] of Object.entries(script)) {
      const t = Number(k);
      const prev = out[t];
      out[t] = prev ? seq(prev, act) : act;
    }
  }
  return out;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  trace: string[];
  playerHits: Array<[tick: number, raw: number]>;
  playerShields: Array<[tick: number, value: number]>;
  rivalHits: Array<[tick: number, raw: number, blocked: number]>;
  playerTransforms: Array<Extract<TickEvent, { type: "transform" }> & { tick: number }>;
  shuttleSlides: Array<ShuttleSlide & { tick: number }>;
  echoEvents: Array<WrapperEcho & { tick: number }>;
  skims: Array<SkimEvent & { tick: number }>;
  playerSpills: Array<SpillEvent & { tick: number }>;
  echoes: number;
  scriptEvents: ScriptEvent[];
}

/** Runs the fight; `actions[turn]` is applied during that turn's action phase (turn `n` → tick `n`). */
function play(actions: Record<number, Act> = {}, encounter: EncounterDefinition = PIT_LANE): RunLog {
  let state = freshState(encounter);
  const log: RunLog = {
    final: state,
    ticks: 0,
    trace: [],
    playerHits: [],
    playerShields: [],
    rivalHits: [],
    playerTransforms: [],
    shuttleSlides: [],
    echoEvents: [],
    skims: [],
    playerSpills: [],
    echoes: 0,
    scriptEvents: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, encounter);
    const t = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        log.trace.push(`t${t} ${e.sourceSide} hits ${e.raw} (blocked ${e.blocked})`);
        if (e.sourceSide === "player") log.playerHits.push([t, e.raw]);
        else log.rivalHits.push([t, e.raw, e.blocked]);
      }
      if (e.type === "shield" && e.side === "player") {
        log.trace.push(`t${t} player shield ${e.value}`);
        log.playerShields.push([t, e.value]);
      }
      if (e.type === "transform" && e.side === "player") log.playerTransforms.push({ ...e, tick: t });
      if (e.type === "shuttle_slide" && e.side === "player") log.shuttleSlides.push({ ...e, tick: t });
      if (e.type === "wrapper_echo" && e.side === "player") {
        log.echoEvents.push({ ...e, tick: t });
        log.echoes++;
      }
      if (e.type === "skim" && e.side === "player") log.skims.push({ ...e, tick: t });
      if (e.type === "orb_spill" && e.side === "player") log.playerSpills.push({ ...e, tick: t });
      if (e.type === "script_event") log.scriptEvents.push(e);
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

/**
 * Lays `parts` in order, each as soon as the turn's mana allows (a part never jumps the queue),
 * starting on turn `start`.
 */
function timedBuild(parts: Part[], start = 1): Record<number, Act> {
  const out: Record<number, Act> = {};
  const queue = [...parts];
  for (let t = start; queue.length > 0; t++) {
    let mana = PIT_LANE.playerMaxMana;
    const acts: Act[] = [];
    while (queue.length > 0 && queue[0][0] <= mana) {
      const [c, a] = queue.shift()!;
      mana -= c;
      acts.push(a);
    }
    if (acts.length > 0) out[t] = seq(...acts);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Machines (player board flows North; y=0 is the front row; seeds: Pulse (1,4), Heavy (3,4))
// Momentum Bend poses: rot 0 = S → E · flipped rot 1 = W → N · rot 1 = W → S.
// ---------------------------------------------------------------------------

/**
 * Count line, Spur-free: Pulse (1,4) → Momentum Rail (1,3) → Bend (1,2, S → E) → Bend (2,2, W → N)
 * → Rail Cannon (2,1): 2 → 3 → 5 → 8, every 2 ticks from tick 4.
 */
const COUNT_PARTS: Part[] = [
  [1, place("momentum_straight", 1, 3)],
  [1, place("momentum_elbow", 1, 2)],
  [1, place("momentum_elbow", 2, 2, 1, true)],
  [2, place("rail_cannon", 2, 1)],
];
/** Rail Spur shield: Heavy (3,4) → Rail Spur (3,3)/(3,2) → Aegis Clamp (3,1): 3 → 4 → 6 on the beat. */
const SPUR_SHIELD_PARTS: Part[] = [
  [2, place("momentum_bar", 3, 3)],
  [2, place("aegis_clamp", 3, 1)],
];

/** LINE A — count engine + Rail Spur beat shield (static: no edit after turn 2). */
const LINE_A = timedBuild([...COUNT_PARTS, ...SPUR_SHIELD_PARTS]);

/**
 * Shared Shuttle engine: Pulse (1,4) → Bend (1,3, S → E) → Bend (2,3, W → N) → Shuttle 2× LEFT
 * track (2,2) → Rail Cannon (2,1): 2 → 3 → 5 → 10.
 */
const SHUTTLE_ENGINE_PARTS: Part[] = [
  [1, place("momentum_elbow", 1, 3)],
  [1, place("momentum_elbow", 2, 3, 1, true)],
  [3, place("shuttle_doubler", 2, 2)],
  [2, place("rail_cannon", 2, 1)],
];
/** …and its beat shield: Heavy (3,4) → Momentum Rail (3,3) → Shuttle 2× RIGHT track (3,2) → Aegis Clamp (3,1). */
const SHUTTLE_SHIELD_PARTS: Part[] = [
  [1, place("momentum_straight", 3, 3)],
  [2, place("aegis_clamp", 3, 1)],
];

/**
 * LINE B — the shared Shuttle (static): both seeds cross ONE Shuttle 2×. Every Pulse orb on the left
 * track swings the head back to the right track in time for the next Heavy orb (3 → 4 → 8 ⛨ on the
 * beat); the Pulse is doubled whenever the head is home (10), and runs plain (5) when the Heavy
 * took it on the same tick.
 */
const LINE_B = timedBuild([...SHUTTLE_ENGINE_PARTS, ...SHUTTLE_SHIELD_PARTS]);

/**
 * Spur count line: Pulse (1,4) → Rail Spur (1,3)/(1,2) → Bend (1,1, S → E) → Bend (2,1, W → N) →
 * Rail Cannon (2,0): 2 → 3 → 5 → 8 → 12, every 2 ticks from tick 5.
 */
const SPUR_COUNT_PARTS: Part[] = [
  [2, place("momentum_bar", 1, 3)],
  [1, place("momentum_elbow", 1, 1)],
  [1, place("momentum_elbow", 2, 1, 1, true)],
  [2, place("rail_cannon", 2, 0)],
];
/**
 * Spur offense + Rail-Bend shield (static): flips where the Rail Spur sits relative to LINE_A.
 *   Pulse (1,4) → Rail Spur (1,3)/(1,2) → Bend (1,1, S → E) → Rail Cannon (2,1, in W): 8s from tick 4.
 *   Heavy (3,4) → Rail (3,3) → Bend (3,2, S → E) → Aegis Clamp (4,2, in W): ⛨ 6 on the beat from tick 6.
 */
const SPUR_OFFENSE_PARTS: Part[] = [
  [2, place("momentum_bar", 1, 3)],
  [1, place("momentum_elbow", 1, 1)],
  [2, place("rail_cannon", 2, 1, 1)],
];
const RAIL_BEND_SHIELD_PARTS: Part[] = [
  [1, place("momentum_straight", 3, 3)],
  [1, place("momentum_elbow", 3, 2)],
  [2, place("aegis_clamp", 4, 2, 1)],
];
/**
 * Echo[Rail] shield (under decaying momentum: 3 → 4, hop −1 → 0, 4 → 5): ⛨ 5 on every slam from
 * tick 9, freeing Rail Spur + both Momentum Bends for 12-dmg Pulse offense.
 */
const ECHO_SHIELD_PARTS: Part[] = [
  [3, place("echo_frame", 3, 3)],
  [1, place("momentum_straight", 3, 2)],
  [2, place("aegis_clamp", 3, 0)],
];

/** LINE E — Spur offense (8s) + Rail-Bend beat shield (static). */
const LINE_E = timedBuild([...SPUR_OFFENSE_PARTS, ...RAIL_BEND_SHIELD_PARTS]);

/**
 * LINE D — Echo Frame ("Replay Shield, Stacked Sword", static):
 *   Offense: Pulse (1,4) → Rail Spur (1,3)/(1,2) → Bend (1,1) → Bend (2,1) → Rail Cannon (2,0) (12s).
 *   Shield:  Heavy (3,4) → Echo Frame[Momentum Rail (3,2)] → Aegis Clamp (3,0) (⛨ 5 on every slam).
 */
const LINE_D = timedBuild([...SPUR_COUNT_PARTS, ...ECHO_SHIELD_PARTS]);
const LINE_D_SHIELD_FIRST = timedBuild([...ECHO_SHIELD_PARTS, ...SPUR_COUNT_PARTS]);

/** Ablation for LINE D: remove Echo Frame (plain Heavy → Momentum Rail → Clamp, un-replayed ⛨ 4 off the beat). */
const ECHO_ABLATION_NO_FRAME = timedBuild([
  ...SPUR_COUNT_PARTS,
  [1, place("momentum_straight", 3, 3)],
  [2, place("aegis_clamp", 3, 2)],
]);

/** Hypothetical plain-pipe ablation for LINE D: swaps Echo Frame for a plain straight_pipe (⛨ 4 on the beat, no replay). */
const ECHO_ABLATION_PLAIN_PIPE = timedBuild([
  ...SPUR_COUNT_PARTS,
  [1, place("straight_pipe", 3, 3)],
  [1, place("momentum_straight", 3, 2)],
  [2, place("aegis_clamp", 3, 1)],
]);

/** The count line plus the Arc 1 reflex: Heavy → Aegis Clamp (3,3) — 3 on ticks 4, 7, 10… (off the beat). */
const REFLEX = timedBuild([...COUNT_PARTS, [2, place("aegis_clamp", 3, 3)]]);

/**
 * LINE C — adaptive re-tune: the reflex build, then ONE clutch turn when the Spine shows the
 * Capacitor: move the clamp (3,3) → (3,1) (1 mana) and slot the Rail Spur into (3,3)/(3,2) (2 mana).
 */
const lineC = (clutchTurn: number) =>
  merge(REFLEX, { [clutchTurn]: seq(moveTo(3, 3, 3, 1), place("momentum_bar", 3, 3)) });

/** The Shuttle engine plus the reflex clamp at (3,3): the Heavy never reaches the Shuttle. */
const SHUTTLE_REFLEX = timedBuild([...SHUTTLE_ENGINE_PARTS, [2, place("aegis_clamp", 3, 3)]]);

/** LINE C2 — the clutch on the Shuttle line: move the clamp (3,3) → (3,1), slot the Rail into (3,3) (2 mana). */
const lineC2 = (clutchTurn: number) =>
  merge(SHUTTLE_REFLEX, { [clutchTurn]: seq(moveTo(3, 3, 3, 1), place("momentum_straight", 3, 3)) });

/**
 * Greedy count line (zero shield): ALL momentum on the Pulse.
 *   Pulse (1,4) → Rail Spur (1,3)/(1,2) → Rail (1,1) → Bend (1,0, S → E) → Bend (2,0, W → S) →
 *   Rail Cannon (2,1, in N): 2 → 3 → 5 → 8 → 12 → 17, every 2 ticks from tick 6.
 */
const GREEDY_PARTS: Part[] = [
  [2, place("momentum_bar", 1, 3)],
  [1, place("momentum_straight", 1, 1)],
  [1, place("momentum_elbow", 1, 0)],
  [1, place("momentum_elbow", 2, 0, 1)],
  [2, place("rail_cannon", 2, 1, 2)],
];
const GREEDY = timedBuild(GREEDY_PARTS);

/**
 * Greediest Shuttle line (zero shield, 9-card Bin): Pulse moved to (0,4) → Rail Spur (0,3)/(0,2) →
 * Rail (0,1) → Bend (0,0, S → E) → Skim (1,0, rot 1: in W, main E = 11, skim S = 1) →
 * Bend (1,1, N → E) → Shuttle 2× (2,0)/(2,1) flowing East → Rail Cannon (3,0, in W): 11 → 22.
 */
const GREEDY_SHUTTLE = timedBuild([
  [1, moveTo(1, 4, 0, 4)],
  [2, place("momentum_bar", 0, 3)],
  [1, place("momentum_straight", 0, 1)],
  [1, place("momentum_elbow", 0, 0)],
  [2, place("skim_pipe", 1, 0, 1)],
  [1, place("momentum_elbow", 1, 1, 2, true)],
  [3, place("shuttle_doubler", 2, 0, 1)],
  [2, place("rail_cannon", 3, 0, 1)],
]);

/** Greedy line + the Arc 1 reflex Heavy → Aegis Clamp (3,3): a flat 3-shield off the beat. */
const GREEDY_FLAT = merge(GREEDY, { 3: place("aegis_clamp", 3, 3) });

/**
 * LINE F — Skim Pipe Ping-Pong off Heavy (static):
 *   Offense: Pulse (1,4) → Rail Spur (1,3)/(1,2) → Momentum Rail (1,1) → Bend (1,0, S → E) →
 *            Rail Cannon (2,0, in W): 12s from tick 5.
 *   Shield:  Heavy (3,4) → Skim Pipe (3,3) (N = 2, E = 1):
 *            • N branch: Shuttle 2× left track (3,2) (2 → 4, slides head right) → Aegis Clamp (3,1) (⛨ 4 on the beat).
 *            • E branch: Bend (4,3, W → N) (1 → 2) → Shuttle 2× right track (4,2) (2 → 4, slides head back left!).
 */
const PING_PONG_OFFENSE_PARTS: Part[] = [
  [2, place("momentum_bar", 1, 3)],
  [1, place("momentum_straight", 1, 1)],
  [1, place("momentum_elbow", 1, 0)],
  [2, place("rail_cannon", 2, 0, 1)],
];
const PING_PONG_SHIELD_PARTS: Part[] = [
  [2, place("skim_pipe", 3, 3)],
  [3, place("shuttle_doubler", 3, 2)],
  [1, place("momentum_elbow", 4, 3, 1, true)],
  [2, place("aegis_clamp", 3, 1)],
];
const LINE_F = timedBuild([...PING_PONG_OFFENSE_PARTS, ...PING_PONG_SHIELD_PARTS]);
const LINE_F_SHIELD_FIRST = timedBuild([...PING_PONG_SHIELD_PARTS, ...PING_PONG_OFFENSE_PARTS]);

/** Ablation 1 for LINE F: swap Skim Pipe (3,3) for a plain straight_pipe (Shuttle doubles once, then sticks on right track). */
const PING_PONG_ABL_PLAIN_PIPE = timedBuild([
  ...PING_PONG_OFFENSE_PARTS,
  [1, place("straight_pipe", 3, 3)],
  [3, place("shuttle_doubler", 3, 2)],
  [1, place("momentum_elbow", 4, 3, 1, true)],
  [2, place("aegis_clamp", 3, 1)],
]);

/** Ablation 2 for LINE F (100% legal Bin cards): swap Skim Pipe for the Bin's Momentum Rail (pulled from Pulse lane). */
const PING_PONG_ABL_RAIL = timedBuild([
  [2, place("momentum_bar", 1, 3)],
  [1, place("momentum_elbow", 1, 1)],
  [2, place("rail_cannon", 2, 1, 1)],
  [1, place("momentum_straight", 3, 3)],
  [3, place("shuttle_doubler", 3, 2)],
  [1, place("momentum_elbow", 4, 3, 1, true)],
  [2, place("aegis_clamp", 3, 1)],
]);

/** Ablation 3 for LINE F: remove the skim return Bend (4,3) so Skim Pipe's E branch never swings the Shuttle head back. */
const PING_PONG_ABL_NO_RETURN = timedBuild([
  ...PING_PONG_OFFENSE_PARTS,
  [2, place("skim_pipe", 3, 3)],
  [3, place("shuttle_doubler", 3, 2)],
  [2, place("aegis_clamp", 3, 1)],
]);

/** Test-only encounter variant with a plain `straight_pipe` added to the Bin for plain-pipe ablations. */
const PIT_LANE_WITH_PLAIN_PIPE: EncounterDefinition = {
  ...PIT_LANE,
  playerTrayDefIds: [...PIT_LANE.playerTrayDefIds, "straight_pipe"],
};

function expectCleanWin(r: RunLog) {
  expect(r.final.outcome).toBe("victory");
  expect(r.ticks).toBeGreaterThanOrEqual(18);
  expect(r.ticks).toBeLessThanOrEqual(26);
  expect(r.final.player.hp).toBeGreaterThanOrEqual(3);
  expect(r.final.player.hp).toBeLessThanOrEqual(12);
  expect(r.final.enemy.hp).toBe(0);
}

const shieldTicks = (r: RunLog) => r.playerShields.map(([t]) => t);
const lateShieldsOnBeat = (r: RunLog, value: number) =>
  r.playerShields.filter(([t]) => t >= 9).every(([t, v]) => t % 3 === 0 && v === value);
const everySlamBlocked = (r: RunLog) =>
  r.rivalHits.filter(([t]) => t >= 9).every(([t, raw, blocked]) => t % 3 === 0 && raw === 6 && blocked === 6);

// ---------------------------------------------------------------------------

describe("Arc 2 · L7 Pit Lane ★", () => {
  it("is tagged as Arc 2's mid-arc open milestone on an M (5×5) board", () => {
    expect(PIT_LANE.id).toBe("arc2-07-pit-lane");
    expect(PIT_LANE.name).toBe("Pit Lane");
    expect(PIT_LANE.subtitle).toBe("Count or value");
    expect(PIT_LANE.arcId).toBe("arc-2");
    expect(PIT_LANE.levelIndex).toBe(7);
    expect(PIT_LANE.levelKind).toBe("mid");
    expect(PIT_LANE.difficulty).toBe(3);
    expect([PIT_LANE.boardWidth, PIT_LANE.boardHeight]).toEqual([5, 5]);
    expect(PIT_LANE.isLegacyTest).toBeFalsy();
  });

  describe("legality", () => {
    it("builds both boards: two UNLOCKED seeds (a primed Pulse Core, a Heavy Core), 4 mana, 20 vs 88 HP", () => {
      const s = freshState();
      const seeds = s.player.board.pieces;
      expect(seeds).toHaveLength(2);
      expect(seeds[0]).toMatchObject({ defId: "pulse_core", x: 1, y: 4, rotation: 0 });
      expect(seeds[0].cellStates[0].orb?.value).toBe(2);
      expect(seeds[1]).toMatchObject({ defId: "heavy_core", x: 3, y: 4, rotation: 0 });
      for (const seed of seeds) expect(seed.locked).toBeFalsy();
      expect(s.player.board.blockedCells ?? []).toEqual([]);
      expect(s.enemy.board.pieces).toHaveLength(PIT_LANE.enemyInitialPieces.length);
      expect(s.player.mana).toBe(4);
      expect(s.player.hp).toBe(20);
      expect(s.enemy.hp).toBe(88);
    });

    it("offers a curated 9-card Arc 2 v2 Bin: Rail Spur debut, Shuttle 2×, Echo Frame, Skim Pipe — ZERO Overclock / Combiner / Cryo / Splitter / Alternator", () => {
      const bin = PIT_LANE.playerTrayDefIds;
      expect(bin).toHaveLength(9);
      expect(PIECE_DEFS["momentum_bar"].name).toBe("Rail Spur");
      for (const id of [
        "momentum_bar",
        "momentum_straight",
        "momentum_elbow",
        "skim_pipe",
        "shuttle_doubler",
        "echo_frame",
        "rail_cannon",
        "aegis_clamp",
      ]) {
        expect(bin).toContain(id);
      }
      expect(bin.filter((id) => id === "momentum_elbow")).toHaveLength(2);
      // One cannon, one clamp, one Shuttle, one Frame, one Skim: every momentum tile goes into offense OR the beat shield.
      for (const id of [
        "rail_cannon",
        "aegis_clamp",
        "shuttle_doubler",
        "echo_frame",
        "skim_pipe",
        "momentum_bar",
        "momentum_straight",
      ]) {
        expect(bin.filter((b) => b === id), id).toHaveLength(1);
      }
      // Held back: the Overclock Arm (its 34-line erased the choice), the Combiner (the Heavy would ride
      // the Pulse's momentum line), Splitter & Alternator (no role with 2 cores and 1 cannon + 1 clamp;
      // they return in L09/L10), Cryo, later-arc kit, extra cores.
      for (const held of [
        "overclock_arm",
        "combiner",
        "splitter_wedge",
        "alternator_gate",
        "cryo_rail",
        "doubler",
        "flywheel_base",
        "capacitor",
        "cap_elbow",
        "armor_block",
        "crossover_bridge",
        "pulse_core",
        "heavy_core",
        "booster_coil",
      ]) {
        expect(bin).not.toContain(held);
      }
      const playerIds = new Set(PLAYER_PIECES.map((d) => d.id));
      for (const id of bin) expect(playerIds.has(id), id).toBe(true);
    });

    it("builds the Pit Boss strictly from honest rivalTwin hardware, the Capacitor included (no Overclock, no Combiner)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const placed = PIT_LANE.scriptedEvents.flatMap((e) =>
        e.action.type === "place_piece" ? [e.action.piece.defId] : [],
      );
      const used = new Set([...PIT_LANE.enemyInitialPieces.map((p) => p.defId), ...placed]);
      const twinOf: Record<string, string> = {
        enemy_emitter: "pulse_core",
        enemy_momentum_straight: "momentum_straight",
        enemy_momentum_elbow: "momentum_elbow",
        enemy_elbow: "elbow_pipe",
        enemy_cannon: "rail_cannon",
        enemy_capacitor: "capacitor",
      };
      expect([...used].sort()).toEqual(Object.keys(twinOf).sort());
      for (const id of used) {
        expect(id).not.toMatch(/overclock|combiner/);
        expect(rivalIds.has(id), id).toBe(true);
        expect(PIECE_DEFS[id].owner).toBe("enemy");
        const base = PIECE_DEFS[twinOf[id]];
        expect(PIECE_DEFS[id].name, id).toBe(base.name);
        expect(PIECE_DEFS[id].cells).toHaveLength(base.cells.length);
      }
      // The Capacitor is the TRUE 180° twin of the player's (not the legacy W/E enemy_accumulator).
      expect(used.has("enemy_accumulator")).toBe(false);
      expect(PIECE_DEFS["enemy_capacitor"].cells).toEqual(
        PIECE_DEFS["capacitor"].cells.map((c) => rotateCellDef(c, 2)),
      );
    });

    it("bolts the Capacitor at (1,1): banks from N (the West core) and E (the switch), releases S into the cannon", () => {
      let s = freshState();
      while (s.turn < SHIFT) s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState;
      const cap = s.enemy.board.pieces.find((p) => p.instanceId === CAPACITOR)!;
      const [cell] = getPieceCells(cap, PIECE_DEFS[cap.defId]);
      expect({ x: cell.x, y: cell.y, kind: cell.cellDef.kind }).toEqual({ x: 1, y: 1, kind: "accumulator" });
      expect(cell.ports).toMatchObject({ N: "input", E: "input", S: "output" });
      expect(cell.cellDef.accumulator?.releaseEvery).toBe(3);
      expect(s.enemy.board.pieces.find((p) => p.instanceId === "pl-a-gun")).toMatchObject({ x: 1, y: 2 });
      const sw = s.enemy.board.pieces.find((p) => p.instanceId === SWITCH)!;
      const [swCell] = getPieceCells(sw, PIECE_DEFS[sw.defId]);
      expect(swCell.ports).toMatchObject({ N: "input", W: "output" });
    });
  });

  describe("the Pit Boss's rhythm and its one scripted shift", () => {
    it("PHASE 1 swarm: two grace ticks, then ONE 3-hit on every tick (3–6) — spread across beats, never stacked", () => {
      const r = play();
      expect(r.rivalHits.filter(([t]) => t <= 8)).toEqual([
        [3, 3, 0],
        [4, 3, 0],
        [5, 3, 0],
        [6, 3, 0],
      ]);
      const ticks = r.rivalHits.map(([t]) => t);
      expect(new Set(ticks).size).toBe(ticks.length);
    });

    it("PHASE 2: the Capacitor banks the raw 2-orbs (2 + 2 + 2) and slams 6 on ticks 9, 12, 15… only", () => {
      // A shielded line survives long enough to watch the whole slam train.
      const r = play(LINE_A);
      expect(r.ticks).toBe(24);
      expect(r.rivalHits.filter(([t]) => t > 6).map(([t, raw]) => [t, raw])).toEqual(
        SLAMS.filter((t) => t <= 24).map((t) => [t, 6]),
      );
      let s = freshState();
      const charges: number[] = [];
      const releases: Array<[number, number]> = [];
      for (let t = 1; t <= 11; t++) {
        const res = stepTick(s, PIECE_DEFS, PIT_LANE);
        for (const e of res.events) {
          if (e.type === "accumulate_charge" && e.side === "enemy") charges.push(e.addedValue);
          if (e.type === "accumulate_release" && e.side === "enemy") releases.push([t, e.value]);
        }
        // Keep the passive player alive so the bank can be watched past the first slam.
        s = { ...res.nextState, player: { ...res.nextState.player, hp: PIT_LANE.playerMaxHp }, outcome: "ongoing" };
      }
      expect(charges).toEqual([2, 2, 2, 2, 2, 2]);
      expect(releases).toEqual([
        [8, 6],
        [11, 6],
      ]);
    });

    it("has exactly one shift, on turn 6: pull the rail, bolt on the Capacitor, swing the switch", () => {
      expect([...new Set(PIT_LANE.scriptedEvents.map((e) => e.turn))]).toEqual([SHIFT]);
      expect(new Set(PIT_LANE.scriptedEvents.map((e) => e.announcement)).size).toBe(1);
      const r = play(LINE_A);
      expect(r.scriptEvents).toHaveLength(1);
      const [ev] = r.scriptEvents;
      expect(ev.turn).toBe(SHIFT);
      expect(ev.actions).toEqual([
        { kind: "remove", instanceId: RAIL, defId: "enemy_momentum_straight", x: 1, y: 1, rotation: 0 },
        { kind: "place", instanceId: CAPACITOR, defId: "enemy_capacitor", x: 1, y: 1, rotation: 0 },
        {
          kind: "rotate",
          instanceId: SWITCH,
          defId: "enemy_elbow",
          x: 2,
          y: 1,
          fromRotation: 0,
          toRotation: 0,
          fromFlipped: true,
        },
      ]);
      // The Capacitor stays for good: the rail is the one and only removal.
      expect(
        PIT_LANE.scriptedEvents.filter((e) => e.action.type === "remove_piece").map((e) => e.action),
      ).toEqual([{ type: "remove_piece", instanceId: RAIL }]);
    });

    it("zero pity / zero loaded removal: every scripted removal pulls an EMPTY piece (it never discards an orb)", () => {
      const removals = PIT_LANE.scriptedEvents.filter((e) => e.action.type === "remove_piece");
      expect(removals.length).toBeGreaterThan(0);
      for (const ev of removals) {
        const id = (ev.action as { instanceId: string }).instanceId;
        let s = freshState();
        while (s.turn < ev.turn - 1) s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState;
        // The last tick before the script, run WITHOUT scripts: the board the removal acts on.
        const before = stepTick(s, PIECE_DEFS).nextState;
        const piece = before.enemy.board.pieces.find((p) => p.instanceId === id);
        expect(piece, id).toBeDefined();
        for (const c of piece!.cellStates) {
          expect(c.orb).toBeNull();
          expect(c.secondaryOrb ?? null).toBeNull();
          expect(c.storedValue ?? 0).toBe(0);
        }
      }
      // …and no rival orb ever vanishes: no spill, no clash on the Pit Boss's board.
      let s = freshState();
      for (let t = 1; t <= 24; t++) {
        const res = stepTick(s, PIECE_DEFS, PIT_LANE);
        expect(
          res.events.filter((e) => (e.type === "orb_spill" || e.type === "orb_clash") && e.side === "enemy"),
          `tick ${t}`,
        ).toEqual([]);
        s = res.nextState;
        s = { ...s, player: { ...s.player, hp: PIT_LANE.playerMaxHp }, outcome: "ongoing" };
      }
    });

    it("telegraphs the shift on the Time Spine's +3 slot from turn 3, and the first slam (6) at +3 on turn 7", () => {
      const hasScript = (rs: ReturnType<typeof simulateAhead>) =>
        rs.some((r) => r.events.some((e) => e.type === "script_event"));
      let s = freshState();
      s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState; // turn 2
      expect(hasScript(simulateAhead(s, PIECE_DEFS, PIT_LANE, 3))).toBe(false);
      s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState; // turn 3
      const ahead3 = simulateAhead(s, PIECE_DEFS, PIT_LANE, 3);
      expect(hasScript(ahead3.slice(0, 2))).toBe(false);
      expect(hasScript(ahead3.slice(2))).toBe(true);
      while (s.turn < 7) s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState;
      expect(s.outcome).toBe("ongoing");
      const ahead7 = simulateAhead(s, PIECE_DEFS, PIT_LANE, 3);
      const rivalDamage = (r: (typeof ahead7)[number]) =>
        r.events.filter((e) => e.type === "damage" && e.sourceSide === "enemy");
      expect(ahead7.slice(0, 2).flatMap(rivalDamage)).toEqual([]);
      expect(rivalDamage(ahead7[2])).toEqual([expect.objectContaining({ raw: 6 })]);
    });
  });

  describe("losing lines (anti-cheese)", () => {
    it("passive play dies on tick 12 (12 swarm + two 6-slams = 24) without scratching the Pit Boss", () => {
      const r = play();
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(r.final.enemy.hp).toBe(88);
    });

    it("zero-shield greed: ANY clampless board dies on tick 12 — the Pit Boss's damage ignores your machine", () => {
      for (const acts of [GREEDY, GREEDY_SHUTTLE, timedBuild(COUNT_PARTS), timedBuild(SHUTTLE_ENGINE_PARTS)]) {
        const r = play(acts);
        expect(r.playerShields).toEqual([]);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(12);
      }
    });

    it("the greedy lines are still short on tick 12: all momentum (17s) has dealt 68, the skimmed Shuttle (22s) only 44", () => {
      const r = play(GREEDY);
      expect(r.playerHits).toEqual([
        [6, 17],
        [8, 17],
        [10, 17],
        [12, 17],
      ]);
      expect(r.final.enemy.hp).toBe(20);
      const big = r.playerTransforms.find((e) => e.toValue === 17)!;
      expect(r.playerTransforms.filter((e) => e.orbId === big.orbId).map((e) => e.toValue)).toEqual([3, 5, 8, 12, 17]);
      const s = play(GREEDY_SHUTTLE);
      expect(s.playerHits).toEqual([
        [9, 22],
        [11, 22],
      ]);
      expect(s.shuttleSlides.map((e) => [e.fromValue, e.toValue])).toContainEqual([11, 22]);
      expect(s.final.enemy.hp).toBe(44);
    });

    it("flat weak defense: greed + the Arc 1 reflex (Heavy → Aegis Clamp, ⛨ 3 on ticks 4, 7, 10) misses every slam and dies on tick 12", () => {
      const r = play(GREEDY_FLAT);
      expect(shieldTicks(r)).toEqual([4, 7, 10]);
      expect(r.playerShields.every(([, v]) => v === 3)).toBe(true);
      expect(r.rivalHits.find(([t]) => t === 9)).toEqual([9, 6, 0]);
      expect(r.rivalHits.find(([t]) => t === 12)).toEqual([12, 6, 0]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(r.final.enemy.hp).toBe(20);
    });

    it("the reflex builds WITHOUT their clutch turn (engine + off-beat ⛨ 3) die on tick 12", () => {
      for (const acts of [REFLEX, SHUTTLE_REFLEX]) {
        const r = play(acts);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(12);
      }
    });

    it.each([11, 12])("re-tuning too late (turn %i) misses both tick-9 and tick-12 slams and dies on tick 12", (turn) => {
      for (const acts of [lineC(turn), lineC2(turn)]) {
        const r = play(acts);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(12);
      }
    });

    it("D18 Bin-dump: plausibly placing all 9 Bin cards into sloppy layouts loses", () => {
      // Dump A: All momentum into Pulse (17s) + off-beat reflex Clamp on Heavy + remaining Bin cards dropped on the floor.
      const dumpAParts: Part[] = [
        ...GREEDY_PARTS,
        [2, place("aegis_clamp", 3, 3)],
        [2, place("skim_pipe", 4, 4)],
        [3, place("shuttle_doubler", 3, 2)],
        [3, place("echo_frame", 0, 3)],
      ];
      expect(dumpAParts).toHaveLength(PIT_LANE.playerTrayDefIds.length);
      const rA = play(timedBuild(dumpAParts));
      expect(rA.final.outcome).toBe("defeat");
      expect(rA.ticks).toBe(12);

      // Dump B: Swapped jobs — all momentum into Pulse Clamp (even ticks, misses odd slams 9/15) + Heavy Echo[Skim] → Cannon.
      const dumpBParts: Part[] = [
        [2, place("momentum_bar", 1, 3)],
        [1, place("momentum_straight", 1, 1)],
        [1, place("momentum_elbow", 1, 0)],
        [1, place("momentum_elbow", 2, 0, 1)],
        [2, place("aegis_clamp", 2, 1, 2)],
        [3, place("echo_frame", 3, 3)],
        [2, place("skim_pipe", 3, 2)],
        [2, place("rail_cannon", 3, 0)],
        [3, place("shuttle_doubler", 0, 2, 1)],
      ];
      expect(dumpBParts).toHaveLength(PIT_LANE.playerTrayDefIds.length);
      const rB = play(timedBuild(dumpBParts));
      expect(rB.final.outcome).not.toBe("victory");
    });

    it("strict single-card deletion: every non-pipe Bin card earns its slot in its canonical archetype (and Cannon/Clamp are required in every archetype)", () => {
      // Helper: rebuild a parts list with the first occurrence of `dropIndex` omitted.
      const without = (parts: Part[], dropIndex: number) => timedBuild(parts.filter((_, i) => i !== dropIndex));

      const lineAParts: Part[] = [...COUNT_PARTS, ...SPUR_SHIELD_PARTS];
      const lineBParts: Part[] = [...SHUTTLE_ENGINE_PARTS, ...SHUTTLE_SHIELD_PARTS];
      const lineDParts: Part[] = [...SPUR_COUNT_PARTS, ...ECHO_SHIELD_PARTS];
      const lineEParts: Part[] = [...SPUR_OFFENSE_PARTS, ...RAIL_BEND_SHIELD_PARTS];
      const lineFParts: Part[] = [...PING_PONG_OFFENSE_PARTS, ...PING_PONG_SHIELD_PARTS];

      // 1. Rail Cannon & Aegis Clamp are strictly required in EVERY archetype.
      for (const [name, parts, cannonIdx, clampIdx] of [
        ["LINE_A", lineAParts, 3, 5],
        ["LINE_B", lineBParts, 3, 5],
        ["LINE_D", lineDParts, 3, 6],
        ["LINE_E", lineEParts, 2, 5],
        ["LINE_F", lineFParts, 3, 7],
      ] as const) {
        expect(play(without(parts, cannonIdx)).final.outcome, `${name} without rail_cannon`).not.toBe("victory");
        expect(play(without(parts, clampIdx)).final.outcome, `${name} without aegis_clamp`).toBe("defeat");
      }

      // 2. Every other non-pipe Bin card is strictly required by the archetype that fields it:
      // momentum_bar (Rail Spur) in LINE_A (idx 4) & LINE_D (idx 0)
      expect(play(without(lineAParts, 4)).final.outcome, "LINE_A without momentum_bar").not.toBe("victory");
      expect(play(without(lineDParts, 0)).final.outcome, "LINE_D without momentum_bar").not.toBe("victory");
      // momentum_straight (Momentum Rail) in LINE_A (idx 0), LINE_B (idx 4), LINE_D (idx 5)
      expect(play(without(lineAParts, 0)).final.outcome, "LINE_A without momentum_straight").not.toBe("victory");
      expect(play(without(lineBParts, 4)).final.outcome, "LINE_B without momentum_straight").not.toBe("victory");
      expect(play(without(lineDParts, 5)).final.outcome, "LINE_D without momentum_straight").not.toBe("victory");
      // momentum_elbow (Momentum Bend) in LINE_A (idx 1 & 2) & LINE_E (idx 1 & 4)
      expect(play(without(lineAParts, 1)).final.outcome, "LINE_A without bend 1").not.toBe("victory");
      expect(play(without(lineAParts, 2)).final.outcome, "LINE_A without bend 2").not.toBe("victory");
      expect(play(without(lineEParts, 4)).final.outcome, "LINE_E without shield bend").not.toBe("victory");
      // shuttle_doubler in LINE_B (idx 2) & LINE_F (idx 5)
      expect(play(without(lineBParts, 2)).final.outcome, "LINE_B without shuttle_doubler").not.toBe("victory");
      expect(play(without(lineFParts, 5)).final.outcome, "LINE_F without shuttle_doubler").not.toBe("victory");
      // echo_frame in LINE_D (idx 4)
      expect(play(without(lineDParts, 4)).final.outcome, "LINE_D without echo_frame").not.toBe("victory");
      // skim_pipe in LINE_F (idx 4)
      expect(play(without(lineFParts, 4)).final.outcome, "LINE_F without skim_pipe").not.toBe("victory");
    });

    it("the Echo shield is slow to come online: a Frame laid on turn 5 (after the Spur count line) misses the tick-9 slam and dies on tick 15", () => {
      const r = play(merge(timedBuild(SPUR_COUNT_PARTS), timedBuild(ECHO_SHIELD_PARTS, 5)));
      expect(r.playerShields).toEqual([
        [12, 5],
        [15, 5],
      ]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(16);
    });
  });

  describe("winning machines", () => {
    it("LINE A (count engine + Rail Spur beat shield) wins untouched once built", () => {
      const r = play(LINE_A);
      expectCleanWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(11);
      expect(Math.max(...Object.keys(LINE_A).map(Number))).toBeLessThanOrEqual(3);
      // Rail → Bend → Bend on the Pulse: 8s from tick 4.
      expect(r.playerHits[0]).toEqual([4, 8]);
      expect(r.playerHits.every(([, raw]) => raw === 8)).toBe(true);
      // The Rail Spur lifts the HEAVY to a 6-shield on every beat (it also soaks the tick-6 swarm hit).
      expect(r.playerShields.every(([t, v]) => t % 3 === 0 && v === 6)).toBe(true);
      expect(shieldTicks(r)[0]).toBe(6);
      expect(r.rivalHits.filter(([t]) => t >= 9)).toEqual(SLAMS.filter((t) => t <= r.ticks).map((t) => [t, 6, 6]));
    });

    it("LINE B (shared Shuttle 2×: the Pulse swings the head back for every Heavy orb) wins untouched", () => {
      const r = play(LINE_B);
      expectCleanWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(11);
      // Every Heavy orb is doubled on the right track (4 → 8) and shields 8 on the beat.
      expect(r.playerShields.every(([t, v]) => t % 3 === 0 && v === 8)).toBe(true);
      const heavySlides = r.shuttleSlides.filter((e) => e.fromX === 3);
      expect(heavySlides.length).toBe(r.playerShields.length);
      expect(heavySlides.every((e) => e.fromValue === 4 && e.toValue === 8)).toBe(true);
      // The Pulse hits 10 when the head is home, 5 when the Heavy took it on the same tick.
      expect(new Set(r.playerHits.map(([, raw]) => raw))).toEqual(new Set([10, 5]));
      expect(r.playerHits.filter(([, raw]) => raw === 10).length).toBeGreaterThan(r.playerHits.length / 2);
      expect(everySlamBlocked(r)).toBe(true);
    });

    it("LINE D — Archetype Echo Frame ('Replay Shield, Stacked Sword') wins cleanly on tick 19 with 4 HP", () => {
      const r = play(LINE_D);
      expectCleanWin(r);
      expect(r.ticks).toBe(19);
      expect(r.final.player.hp).toBe(4);
      expect(r.playerSpills).toEqual([]);
      // ≥ 3 momentum cards dedicated to Pulse offense: Rail Spur + both Momentum Bends → 12s from tick 5.
      const offenseMomentum = r.final.player.board.pieces.filter(
        (p) => p.x <= 2 && (p.defId === "momentum_bar" || p.defId === "momentum_elbow"),
      );
      expect(offenseMomentum).toHaveLength(3);
      expect(r.playerHits[0]).toEqual([5, 12]);
      expect(r.playerHits.every(([, raw]) => raw === 12)).toBe(true);
      // Heavy → Echo Frame[Momentum Rail] → Clamp raises ⛨ 5 on every slam from tick 9 (ticks 9, 12, 15, 18).
      expect(r.playerShields).toEqual([
        [9, 5],
        [12, 5],
        [15, 5],
        [18, 5],
      ]);
      expect(r.rivalHits.filter(([t]) => t >= 9)).toEqual([
        [9, 6, 5],
        [12, 6, 5],
        [15, 6, 5],
        [18, 6, 5],
      ]);
      // Real engine-state proof: every Heavy orb re-enters +IN at (3,3) from ⟲×2 at (3,1) on its second pass!
      expect(r.echoEvents.map((e) => [e.tick, e.fromX, e.fromY, e.toX, e.toY, e.value])).toEqual([
        [6, 3, 1, 3, 3, 4],
        [9, 3, 1, 3, 3, 4],
        [12, 3, 1, 3, 3, 4],
        [15, 3, 1, 3, 3, 4],
        [18, 3, 1, 3, 3, 4],
      ]);
      // Shield-first build order also wins cleanly with ≥ 3 HP.
      const sf = play(LINE_D_SHIELD_FIRST);
      expectCleanWin(sf);
      expect(sf.ticks).toBe(21);
      expect(sf.final.player.hp).toBe(3);
    });

    it("LINE D ablation: removing Echo Frame (plain Heavy → Momentum Rail → Clamp) loses on tick 12; even a hypothetical plain-pipe ⛨ 4 degrades HP", () => {
      const noFrame = play(ECHO_ABLATION_NO_FRAME);
      expect(noFrame.echoes).toBe(0);
      expect(noFrame.playerShields).toEqual([
        [5, 4],
        [8, 4],
        [11, 4],
      ]);
      expect(noFrame.final.outcome).toBe("defeat");
      expect(noFrame.ticks).toBe(12);
      expect(noFrame.final.enemy.hp).toBe(40);
      // Even with a hypothetical plain pipe keeping the single Rail on the beat without Echo replay,
      // ⛨ 4 leaks twice as much per slam as Echo Frame's ⛨ 5 and finishes strictly worse.
      const plainPipe = play(ECHO_ABLATION_PLAIN_PIPE, PIT_LANE_WITH_PLAIN_PIPE);
      expect(plainPipe.echoes).toBe(0);
      expect(lateShieldsOnBeat(plainPipe, 4)).toBe(true);
      expect(plainPipe.final.player.hp).toBeLessThan(play(LINE_D).final.player.hp);
    });

    it("LINE F — Archetype Skim Pipe ('Ping-Pong off Heavy') wins cleanly on tick 19 with 3 HP", () => {
      const r = play(LINE_F);
      expectCleanWin(r);
      expect(r.ticks).toBe(19);
      expect(r.final.player.hp).toBe(3);
      // Skim Pipe (3,3) emits both N (main=2) and E (skim=1) on every Heavy cycle with zero spills at Skim Pipe.
      expect(r.skims.map((e) => [e.tick, e.x, e.y, e.mainDir, e.mainValue, e.skimDir, e.skimValue])).toEqual([
        [5, 3, 3, "N", 2, "E", 1],
        [8, 3, 3, "N", 2, "E", 1],
        [11, 3, 3, "N", 2, "E", 1],
        [14, 3, 3, "N", 2, "E", 1],
        [17, 3, 3, "N", 2, "E", 1],
      ]);
      expect(r.playerSpills.filter((e) => e.fromX === 3 && e.fromY === 3)).toEqual([]);
      // Shuttle 2× ping-pongs back and forth every Heavy cycle: left (3,2) doubles 2 → 4 into Clamp,
      // right (4,2) takes the bent skim orb (1 → 2 → 4) to slide the 2× head home!
      expect(r.shuttleSlides.map((e) => [e.tick, e.fromX, e.toLane, e.fromValue, e.toValue])).toEqual([
        [5, 3, 1, 2, 4],
        [6, 4, 0, 2, 4],
        [8, 3, 1, 2, 4],
        [9, 4, 0, 2, 4],
        [11, 3, 1, 2, 4],
        [12, 4, 0, 2, 4],
        [14, 3, 1, 2, 4],
        [15, 4, 0, 2, 4],
        [17, 3, 1, 2, 4],
        [18, 4, 0, 2, 4],
      ]);
      // N branch reaches Clamp on the beat (⛨ 4 on ticks 6, 9, 12, 15, 18); Pulse keeps Rail Spur + Rail + Bend (12s).
      expect(r.playerShields).toEqual([
        [6, 4],
        [9, 4],
        [12, 4],
        [15, 4],
        [18, 4],
      ]);
      expect(r.playerHits[0]).toEqual([5, 12]);
      expect(r.playerHits.every(([, raw]) => raw === 12)).toBe(true);
      // Shield-first build order also wins cleanly.
      const sf = play(LINE_F_SHIELD_FIRST);
      expect(sf.final.outcome).toBe("victory");
      expect(sf.ticks).toBe(21);
      expect(sf.final.player.hp).toBe(1);
    });

    it("LINE F ablation: swapping Skim Pipe for a plain pipe loses on tick 18 (and removing the skim return dies on tick 15)", () => {
      // Plain straight_pipe at (3,3): Shuttle doubles once (⛨ 6 on tick 6), then sticks on empty (4,2) → ⛨ 3 → dies tick 18.
      const plainPipe = play(PING_PONG_ABL_PLAIN_PIPE, PIT_LANE_WITH_PLAIN_PIPE);
      expect(plainPipe.skims).toEqual([]);
      expect(plainPipe.shuttleSlides).toHaveLength(1);
      expect(plainPipe.playerShields).toEqual([
        [6, 6],
        [9, 3],
        [12, 3],
        [15, 3],
        [18, 3],
      ]);
      expect(plainPipe.final.outcome).toBe("defeat");
      expect(plainPipe.ticks).toBe(18);
      expect(plainPipe.final.enemy.hp).toBe(4);
      // Legal Bin swap (pulling Momentum Rail off Pulse to replace Skim Pipe): Pulse drops to 8s and Shuttle sticks → 0 HP on tick 24.
      const railSwap = play(PING_PONG_ABL_RAIL);
      expect(railSwap.skims).toEqual([]);
      expect(railSwap.shuttleSlides).toHaveLength(1);
      expect(railSwap.ticks).toBe(24);
      expect(railSwap.final.player.hp).toBe(0);
      // Breaking the skim return Bend (4,3): Skim Pipe spills East and Shuttle never resets (⛨ 2) → dies tick 15.
      const noReturn = play(PING_PONG_ABL_NO_RETURN);
      expect(noReturn.playerSpills.filter((e) => e.fromX === 3 && e.fromY === 3).length).toBeGreaterThan(0);
      expect(noReturn.final.outcome).toBe("defeat");
      expect(noReturn.ticks).toBe(15);
    });

    it("LINE E (Spur offense + Rail-Bend beat shield) wins untouched", () => {
      const r = play(LINE_E);
      expectCleanWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(11);
      expect(r.playerHits[0]).toEqual([4, 8]);
      expect(r.playerHits.every(([, raw]) => raw === 8)).toBe(true);
      expect(shieldTicks(r)[0]).toBe(6);
      expect(r.playerShields.every(([t, v]) => t % 3 === 0 && v === 6)).toBe(true);
      expect(everySlamBlocked(r)).toBe(true);
    });

    it.each([3, 4, 5, 6, 7])("LINE C (adaptive re-tune) with its ONE clutch turn on turn %i wins with 11 HP", (turn) => {
      const r = play(lineC(turn));
      expectCleanWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(11);
      // Off the beat before the clutch (from turn 5 the reflex has already soaked the tick-4 swarm hit),
      // on the beat after it.
      expect(r.playerShields[0]).toEqual(turn >= 5 ? [4, 3] : [6, 6]);
      expect(lateShieldsOnBeat(r, 6)).toBe(true);
      expect(everySlamBlocked(r)).toBe(true);
    });

    it.each([8, 9, 10])("LINE C late clutch on turn %i eats the tick-9 slam but still recovers with 5 HP", (turn) => {
      const r = play(lineC(turn));
      expectCleanWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(5);
      expect(r.rivalHits.find(([t]) => t === 9)).toEqual([9, 6, 0]);
      expect(r.rivalHits.filter(([t]) => t >= 12).every(([, raw, blocked]) => raw === 6 && blocked === 6)).toBe(true);
    });

    it.each([
      [4, 24],
      [5, 26],
      [6, 26],
      [7, 26],
    ])("LINE C2 (clutch on the Shuttle line: move the clamp, slot the Rail) on turn %i wins on tick %i", (turn, ticks) => {
      const r = play(lineC2(turn));
      expectCleanWin(r);
      expect(r.ticks).toBe(ticks);
      expect(r.final.player.hp).toBe(11);
      expect(lateShieldsOnBeat(r, 8)).toBe(true);
      expect(everySlamBlocked(r)).toBe(true);
    });

    it("LINE A tolerates natural build orders: every order of its six parts started on turn 1 wins in 18–26 (turn 2: by 28)", () => {
      const parts = [...COUNT_PARTS, ...SPUR_SHIELD_PARTS];
      const perms: Part[][] = [];
      const permute = (rest: Part[], acc: Part[]) => {
        if (rest.length === 0) {
          perms.push(acc);
          return;
        }
        rest.forEach((p, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, p]));
      };
      permute(parts, []);
      expect(perms).toHaveLength(720);
      for (const start of [1, 2]) {
        let worstHp = Infinity;
        let earliest = Infinity;
        let latest = 0;
        for (const order of perms) {
          const r = play(timedBuild(order, start));
          expect(r.final.outcome, `start ${start}`).toBe("victory");
          worstHp = Math.min(worstHp, r.final.player.hp);
          earliest = Math.min(earliest, r.ticks);
          latest = Math.max(latest, r.ticks);
        }
        expect(worstHp).toBe(11);
        expect(earliest).toBeGreaterThanOrEqual(18);
        expect(latest).toBeLessThanOrEqual(start === 1 ? 26 : 28);
      }
    }, 20_000);

    it("the six winning machines are genuinely distinct: Rail Spur shield, Shared Shuttle, Echo Frame, Spur offense, Skim Ping-Pong, Adaptive", () => {
      const a = play(LINE_A);
      const b = play(LINE_B);
      const d = play(LINE_D);
      const e = play(LINE_E);
      const f = play(LINE_F);
      const c = play(lineC(6));
      // Distinct mechanics: Echo Frame only on D, Skim Pipe only on F, Shuttle 2× on B and F.
      expect(d.echoes).toBeGreaterThan(0);
      expect([a.echoes, b.echoes, e.echoes, f.echoes, c.echoes]).toEqual([0, 0, 0, 0, 0]);
      expect(f.skims.length).toBeGreaterThan(0);
      expect([a.skims.length, b.skims.length, d.skims.length, e.skims.length, c.skims.length]).toEqual([0, 0, 0, 0, 0]);
      expect(a.shuttleSlides).toEqual([]);
      expect(d.shuttleSlides).toEqual([]);
      expect(e.shuttleSlides).toEqual([]);
      expect(b.shuttleSlides.length).toBeGreaterThan(0);
      expect(f.shuttleSlides.length).toBeGreaterThan(0);
      // Distinct offense & shield tiers: 8s/⛨6 (A, E), 10s/⛨8 (B), 12s/⛨5 (D), 12s/⛨4 (F).
      expect(Math.max(...a.playerHits.map(([, raw]) => raw))).toBe(8);
      expect(Math.max(...b.playerHits.map(([, raw]) => raw))).toBe(10);
      expect(Math.max(...d.playerHits.map(([, raw]) => raw))).toBe(12);
      expect(Math.max(...e.playerHits.map(([, raw]) => raw))).toBe(8);
      expect(Math.max(...f.playerHits.map(([, raw]) => raw))).toBe(12);
      // A, B, E, F shield on the beat from tick 6; D from tick 9; C shields off the beat first (tick 4), then re-tunes.
      expect(shieldTicks(a)[0]).toBe(6);
      expect(shieldTicks(b)[0]).toBe(6);
      expect(shieldTicks(d)[0]).toBe(9);
      expect(shieldTicks(e)[0]).toBe(6);
      expect(shieldTicks(f)[0]).toBe(6);
      expect(shieldTicks(c)[0]).toBe(4);
      // Distinct boards: A puts Rail Spur on column 3 (Heavy), E/D/F put Rail Spur on column 1 (Pulse).
      expect(a.final.player.board.pieces.find((p) => p.defId === "momentum_bar")?.x).toBe(3);
      expect(e.final.player.board.pieces.find((p) => p.defId === "momentum_bar")?.x).toBe(1);
    });

    it("hint 3 describes a verified win and all hints/description pass landmark hygiene (no coords, compass words, or Time Spine)", () => {
      const hints = PIT_LANE.hints ?? [];
      expect(hints).toHaveLength(3);
      expect(hints[2]).toMatch(/tick 24/);
      expect(hints[2]).toMatch(/11 HP/);
      expect(hints.join(" ")).not.toMatch(/Overclock|Combiner|Cryo/);
      for (const text of [PIT_LANE.description, ...hints]) {
        expect(text, text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text, text).not.toMatch(/\b(?:col(?:umn)?|row)\s*\d+\b/i);
        expect(text, text).not.toMatch(/\b(?:north|south|east|west)(?:ward)?\b/i);
        expect(text, text).not.toMatch(/time\s+spine/i);
      }
      expect(Object.keys(LINE_A).map(Number)).toEqual([1, 2, 3]);
      const r = play(LINE_A);
      expect([r.final.outcome, r.ticks, r.final.player.hp]).toEqual(["victory", 24, 11]);
    });
  });
});
