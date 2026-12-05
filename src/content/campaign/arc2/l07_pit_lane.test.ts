import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece } from "../../../engine/actions";
import { getPieceCells, rotateCellDef } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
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

function freshState(): CombatState {
  return createCombatState(PIT_LANE, PIECE_DEFS);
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

/** Removes the player piece anchored at (x, y) back to the Bin (free). */
const removeAt =
  (x: number, y: number): Act =>
  (s) => {
    const res = removePiece(s, PIECE_DEFS, pieceAt(s, x, y).instanceId);
    if (!res.ok) throw new Error(`Turn ${s.turn}: removing (${x}, ${y}) refused: ${res.reason}`);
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
  echoes: number;
  scriptEvents: ScriptEvent[];
}

/** Runs the fight; `actions[turn]` is applied during that turn's action phase (turn `n` → tick `n`). */
function play(actions: Record<number, Act> = {}): RunLog {
  let state = freshState();
  const log: RunLog = {
    final: state,
    ticks: 0,
    trace: [],
    playerHits: [],
    playerShields: [],
    rivalHits: [],
    playerTransforms: [],
    shuttleSlides: [],
    echoes: 0,
    scriptEvents: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, PIT_LANE);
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
      if (e.type === "wrapper_echo" && e.side === "player") log.echoes++;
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
 * Echo[Rail] shield (under decaying momentum: 3 → 4, hop −1 → 0, 4 → 5): only ⛨ 5, bleeds 1 per slam.
 */
const ECHO_SHIELD_PARTS: Part[] = [
  [3, place("echo_frame", 3, 3)],
  [1, place("momentum_straight", 3, 2)],
  [2, place("aegis_clamp", 3, 0)],
];

/** LINE E — Spur offense (8s) + Rail-Bend beat shield (static). */
const LINE_E = timedBuild([...SPUR_OFFENSE_PARTS, ...RAIL_BEND_SHIELD_PARTS]);
const GREEDY_ECHO_RAIL = timedBuild([...SPUR_COUNT_PARTS, ...ECHO_SHIELD_PARTS]);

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
 * Greediest line (zero shield): the 17-line skimmed into a Shuttle 2×, an Alternator Gate feeding the
 * skim 1-orbs back onto the other track. Pulse → … → Bend (2,0, W → S) → Skim (2,1, in N, main S,
 * skim E) → Shuttle 2× (2,2)/(3,2) flowing South → Rail Cannon (2,3, in N): 16 → 32.
 */
const GREEDY_SHUTTLE = timedBuild([
  ...GREEDY_PARTS.slice(0, 4),
  [2, place("skim_pipe", 2, 1, 2, true)],
  [3, place("shuttle_doubler", 2, 2, 2, true)],
  [2, place("alternator_gate", 3, 1, 1)],
  [2, place("rail_cannon", 2, 3, 2)],
]);

/** Greedy line + the Arc 1 reflex Heavy → Aegis Clamp (3,3): a flat 3-shield off the beat. */
const GREEDY_FLAT = merge(GREEDY, { 3: place("aegis_clamp", 3, 3) });

/** Greedy line + a cheap 3-shield RE-TIMED onto the beat (remove + re-place the Heavy on turn `rephaseTurn`). */
const greedyRetimed = (rephaseTurn: number) =>
  merge(GREEDY, { 3: place("aegis_clamp", 3, 3) }, { [rephaseTurn]: seq(removeAt(3, 4), place("heavy_core", 3, 4)) });

/**
 * Greedy line + an Echo Frame wrapped around a lone Shuttle 2× (Heavy → Frame[Shuttle] → Clamp):
 * the first Heavy orb is doubled (⛨ 6 on tick 9), but the head is then parked on the empty track.
 */
const GREEDY_ECHO_SHUTTLE = timedBuild([
  ...GREEDY_PARTS,
  [3, place("echo_frame", 3, 3)],
  [3, place("shuttle_doubler", 3, 2)],
  [2, place("aegis_clamp", 3, 0)],
]);

/**
 * Ping-Pong ⛨ 4: Heavy (3,4) → Skim (3,3) → Shuttle 2× (3,2)/(4,2) → Aegis Clamp (3,1), the skim
 * 1-orb climbing a Bend (4,3, W → N) onto the right track to swing the head home (2 → 4 on the beat).
 * The remaining momentum feeds the Pulse: Spur → Rail → Bend (1,0, S → E) → Rail Cannon (2,0): 12s.
 */
const PING_PONG_4 = timedBuild([
  [2, place("skim_pipe", 3, 3)],
  [3, place("shuttle_doubler", 3, 2)],
  [1, place("momentum_elbow", 4, 3, 1, true)],
  [2, place("aegis_clamp", 3, 1)],
  [2, place("momentum_bar", 1, 3)],
  [1, place("momentum_straight", 1, 1)],
  [1, place("momentum_elbow", 1, 0)],
  [2, place("rail_cannon", 2, 0, 1)],
]);

/** One-step shield Heavy → Rail (3,3) → Aegis Clamp (3,2) (⛨ 4), re-timed onto the beat on turn 5, + the Spur count line. */
const RAIL_4_RETIMED = merge(
  timedBuild([...SPUR_COUNT_PARTS, [1, place("momentum_straight", 3, 3)], [2, place("aegis_clamp", 3, 2)]]),
  { 5: seq(removeAt(3, 4), place("heavy_core", 3, 4)) },
);

function expectCleanWin(r: RunLog) {
  expect(r.final.outcome).toBe("victory");
  expect(r.ticks).toBeGreaterThanOrEqual(18);
  expect(r.ticks).toBeLessThanOrEqual(26);
  expect(r.final.player.hp).toBeGreaterThanOrEqual(3);
  expect(r.final.player.hp).toBeLessThanOrEqual(8);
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
    it("builds both boards: two UNLOCKED seeds (a primed Pulse Core, a Heavy Core), 4 mana, 15 vs 88 HP", () => {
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
      expect(s.player.hp).toBe(15);
      expect(s.enemy.hp).toBe(88);
    });

    it("offers a curated 11-card Arc 2 v2 Bin: Rail Spur debut, Shuttle 2×, Echo Frame, Alternator — ZERO Overclock / Combiner / Cryo", () => {
      const bin = PIT_LANE.playerTrayDefIds;
      expect(bin).toHaveLength(11);
      expect(PIECE_DEFS["momentum_bar"].name).toBe("Rail Spur");
      for (const id of [
        "momentum_bar",
        "momentum_straight",
        "momentum_elbow",
        "skim_pipe",
        "shuttle_doubler",
        "echo_frame",
        "alternator_gate",
        "splitter_wedge",
        "rail_cannon",
        "aegis_clamp",
      ]) {
        expect(bin).toContain(id);
      }
      expect(bin.filter((id) => id === "momentum_elbow")).toHaveLength(2);
      // One cannon, one clamp, one Shuttle, one Frame: every momentum tile goes into offense OR the beat shield.
      for (const id of ["rail_cannon", "aegis_clamp", "shuttle_doubler", "echo_frame", "momentum_bar", "momentum_straight"]) {
        expect(bin.filter((b) => b === id), id).toHaveLength(1);
      }
      // Held back: the Overclock Arm (its 34-line erased the choice), the Combiner (the Heavy would ride
      // the Pulse's momentum line), Cryo, later-arc kit, extra cores.
      for (const held of [
        "overclock_arm",
        "combiner",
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
    it("passive play dies on tick 9 (12 swarm + the first 6-slam) without scratching the Pit Boss", () => {
      const r = play();
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
      expect(r.final.enemy.hp).toBe(88);
    });

    it("zero-shield greed: ANY clampless board dies on tick 9 — the Pit Boss's damage ignores your machine", () => {
      for (const acts of [GREEDY, GREEDY_SHUTTLE, timedBuild(COUNT_PARTS), timedBuild(SHUTTLE_ENGINE_PARTS)]) {
        const r = play(acts);
        expect(r.playerShields).toEqual([]);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(9);
      }
    });

    it("the greedy lines are far short on tick 9: all momentum (17s) has dealt 34, the skimmed Shuttle (32) only 32", () => {
      const r = play(GREEDY);
      expect(r.playerHits).toEqual([
        [6, 17],
        [8, 17],
      ]);
      expect(r.final.enemy.hp).toBe(54);
      const big = r.playerTransforms.find((e) => e.toValue === 17)!;
      expect(r.playerTransforms.filter((e) => e.orbId === big.orbId).map((e) => e.toValue)).toEqual([3, 5, 8, 12, 17]);
      const s = play(GREEDY_SHUTTLE);
      expect(s.playerHits).toEqual([[8, 32]]);
      expect(s.shuttleSlides.map((e) => [e.fromValue, e.toValue])).toContainEqual([16, 32]);
      expect(s.final.enemy.hp).toBe(56);
    });

    it("flat weak defense: greed + the Arc 1 reflex (Heavy → Aegis Clamp, ⛨ 3 on ticks 4, 7…) misses the beat and dies on tick 9", () => {
      const r = play(GREEDY_FLAT);
      expect(shieldTicks(r)).toEqual([4, 7]);
      expect(r.playerShields.every(([, v]) => v === 3)).toBe(true);
      expect(r.rivalHits.find(([t]) => t === 9)).toEqual([9, 6, 0]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
    });

    it.each([3, 6])(
      "greed + an un-upgraded ⛨ 3 RE-TIMED onto the beat (Heavy re-placed on turn %i) dies on tick 12, the Pit Boss standing",
      (rephaseTurn) => {
        const r = play(greedyRetimed(rephaseTurn));
        const late = r.playerShields.filter(([t]) => t >= 9);
        expect(late.length).toBeGreaterThan(0);
        expect(late.every(([t, v]) => t % 3 === 0 && v === 3)).toBe(true);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(12);
        expect(r.final.enemy.hp).toBe(20);
      },
    );

    it("a lone Shuttle 2× in an Echo Frame only catches ONE slam (⛨ 6 on tick 9, then ⛨ 3): greed dies on tick 12", () => {
      const r = play(GREEDY_ECHO_SHUTTLE);
      expect(r.playerShields).toEqual([
        [9, 6],
        [12, 3],
      ]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(r.final.enemy.hp).toBe(20);
    });

    it("Ping-Pong ⛨ 4 on the beat (Heavy → Skim → Shuttle 2× → Clamp) is not enough: it bleeds 2 a slam and dies on tick 15", () => {
      const r = play(PING_PONG_4);
      expect(shieldTicks(r)).toEqual([6, 9, 12, 15]);
      expect(r.playerShields.every(([, v]) => v === 4)).toBe(true);
      expect(r.rivalHits.filter(([t]) => t >= 9).map(([, raw, blocked]) => raw - blocked)).toEqual([2, 2, 2]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(28);
    });

    it("a one-step ⛨ 4 (Heavy → Rail → Clamp) re-timed onto the beat dies on tick 15 too", () => {
      const r = play(RAIL_4_RETIMED);
      expect(lateShieldsOnBeat(r, 4)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(16);
    });

    it("the reflex builds WITHOUT their clutch turn (engine + off-beat ⛨ 3) die on tick 9", () => {
      for (const acts of [REFLEX, SHUTTLE_REFLEX]) {
        const r = play(acts);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(9);
      }
    });

    it.each([8, 9])("re-tuning a turn too late (turn %i) misses the first slam and dies on tick 9", (turn) => {
      for (const acts of [lineC(turn), lineC2(turn)]) {
        const r = play(acts);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(9);
      }
    });

    it("the Echo shield is slow to come online: a Frame laid on turn 5 (after the Spur count line) misses the tick-9 slam", () => {
      const r = play(merge(timedBuild(SPUR_COUNT_PARTS), timedBuild(ECHO_SHIELD_PARTS, 5)));
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
    });
  });

  describe("winning machines", () => {
    it("LINE A (count engine + Rail Spur beat shield) wins untouched once built", () => {
      const r = play(LINE_A);
      expectCleanWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(6);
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
      expect(r.final.player.hp).toBe(6);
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

    it("under decaying momentum, Heavy → Echo Frame[Rail] → Clamp only raises ⛨ 5 and dies on tick 15", () => {
      const r = play(GREEDY_ECHO_RAIL);
      expect(r.playerShields.every(([t, v]) => t % 3 === 0 && v === 5)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
    });

    it("LINE E (Spur offense + Rail-Bend beat shield) wins untouched", () => {
      const r = play(LINE_E);
      expectCleanWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(6);
      expect(r.playerHits[0]).toEqual([4, 8]);
      expect(r.playerHits.every(([, raw]) => raw === 8)).toBe(true);
      expect(shieldTicks(r)[0]).toBe(6);
      expect(r.playerShields.every(([t, v]) => t % 3 === 0 && v === 6)).toBe(true);
      expect(everySlamBlocked(r)).toBe(true);
    });

    it.each([3, 4, 5, 6, 7])("LINE C (adaptive re-tune) with its ONE clutch turn on turn %i wins", (turn) => {
      const r = play(lineC(turn));
      expectCleanWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(6);
      // Off the beat before the clutch (from turn 5 the reflex has already soaked the tick-4 swarm hit),
      // on the beat after it.
      expect(r.playerShields[0]).toEqual(turn >= 5 ? [4, 3] : [6, 6]);
      expect(lateShieldsOnBeat(r, 6)).toBe(true);
      expect(everySlamBlocked(r)).toBe(true);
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
      expect(r.final.player.hp).toBe(6);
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
        expect(worstHp).toBe(6);
        expect(earliest).toBeGreaterThanOrEqual(18);
        expect(latest).toBeLessThanOrEqual(start === 1 ? 26 : 28);
      }
    }, 20_000);

    it("the winning machines are genuinely distinct: where the momentum goes and when the beat shield arrives", () => {
      const a = play(LINE_A);
      const b = play(LINE_B);
      const e = play(LINE_E);
      const c = play(lineC(6));
      // A spends the Spur on the shield, E spends it on the offense; B doubles both lanes with one Shuttle.
      expect(a.shuttleSlides).toEqual([]);
      expect(e.shuttleSlides).toEqual([]);
      expect(b.shuttleSlides.length).toBeGreaterThan(0);
      expect(Math.max(...a.playerHits.map(([, raw]) => raw))).toBe(8);
      expect(Math.max(...b.playerHits.map(([, raw]) => raw))).toBe(10);
      expect(Math.max(...e.playerHits.map(([, raw]) => raw))).toBe(8);
      // A, B and E shield on the beat from tick 6; C shields off the beat first (tick 4), then re-tunes.
      expect(shieldTicks(a)[0]).toBe(6);
      expect(shieldTicks(b)[0]).toBe(6);
      expect(shieldTicks(e)[0]).toBe(6);
      expect(shieldTicks(c)[0]).toBe(4);
      // Distinct boards: A puts Rail Spur on column 3 (Heavy), E puts Rail Spur on column 1 (Pulse).
      expect(a.final.player.board.pieces.find((p) => p.defId === "momentum_bar")?.x).toBe(3);
      expect(e.final.player.board.pieces.find((p) => p.defId === "momentum_bar")?.x).toBe(1);
    });

    it("hint 3 describes a verified win: Pulse → Rail → Bend → mirrored Bend → Cannon first, then Heavy → Rail Spur → Clamp (done by turn 3)", () => {
      const hints = PIT_LANE.hints ?? [];
      expect(hints).toHaveLength(3);
      expect(hints[2]).toMatch(/tick 24/);
      expect(hints[2]).toMatch(/6 HP/);
      expect(hints.join(" ")).not.toMatch(/Overclock|Combiner|Cryo/);
      expect(Object.keys(LINE_A).map(Number)).toEqual([1, 2, 3]);
      const r = play(LINE_A);
      expect([r.final.outcome, r.ticks, r.final.player.hp]).toEqual(["victory", 24, 6]);
    });
  });
});
