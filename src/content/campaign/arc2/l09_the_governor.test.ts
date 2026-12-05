import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, getBoardCellMap, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import {
  THE_GOVERNOR,
  THE_GOVERNOR_CRYO_COLUMN,
  THE_GOVERNOR_JAM_TURN,
  THE_GOVERNOR_OVERDRIVE_TURN,
  THE_GOVERNOR_SWARM_TURN,
  THE_GOVERNOR_WALL_TURN,
} from "./l09_the_governor";

/** Generous horizon: every line here is decided by tick 37. */
const HORIZON = 45;
const P1 = THE_GOVERNOR_SWARM_TURN;
const P2 = THE_GOVERNOR_WALL_TURN;
const P3 = THE_GOVERNOR_JAM_TURN;
const P4 = THE_GOVERNOR_OVERDRIVE_TURN;
const COL = THE_GOVERNOR_CRYO_COLUMN;
/** First piercing Cryo shot: the Jam core fires on its own turn, then 4 tiles of travel. */
const FIRST_SHOT = P3 + 4;
const SEED_HEAVY = "gv-seed-heavy";
const SEED_GUARD = "gv-seed-guard";

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type ShieldEvent = Extract<TickEvent, { type: "shield" }>;
type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;
type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;

/** The player's Arc 1 + Arc 2 kit (Arc 2 plan §1): nothing deferred to Arc 3/4 may enter the Bin. */
const ARC2_KIT = new Set([
  // Arc 1
  "pulse_core",
  "heavy_core",
  "straight_pipe",
  "elbow_pipe",
  "rail_cannon",
  "aegis_clamp",
  "alternator_gate",
  "booster_coil",
  "splitter_wedge",
  "core_elbow",
  "twin_bus",
  "t_regulator",
  "boost_cannon",
  "boost_elbow",
  "split_guard",
  // Arc 2
  "momentum_straight",
  "momentum_elbow",
  "skim_pipe",
  "overclock_arm",
  "combiner",
  "momentum_bar",
  "flywheel_base",
]);

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

type Act =
  | { op: "place"; label: string; defId: string; x: number; y: number; rot: Rotation; flipped: boolean }
  | { op: "rotate"; label: string; steps: 1 | 3 }
  | { op: "move"; label: string; x: number; y: number }
  | { op: "remove"; label: string };

const place = (label: string, defId: string, x: number, y: number, rot: Rotation = 0, flipped = false): Act => ({
  op: "place",
  label,
  defId,
  x,
  y,
  rot,
  flipped,
});
const rotate = (label: string, steps: 1 | 3): Act => ({ op: "rotate", label, steps });
const move = (label: string, x: number, y: number): Act => ({ op: "move", label, x, y });
const remove = (label: string): Act => ({ op: "remove", label });

/** `plan[turn]` is applied during that turn's action phase (turn `n` is followed by tick `n`). */
type Plan = Record<number, Act[]>;

interface RunLog {
  final: CombatState;
  ticks: number;
  outcome: CombatState["outcome"];
  playerHp: number;
  enemyHp: number;
  /** Events of every tick, indexed by tick number (index 0 unused). */
  events: TickEvent[][];
  /** Combat state right after each tick (index 0 = initial state). */
  states: CombatState[];
  /** Plan labels → placed instance ids. */
  ids: Map<string, string>;
}

const seedIds = () =>
  new Map<string, string>([
    ["heavy", SEED_HEAVY],
    ["guard", SEED_GUARD],
  ]);

function applyActs(state: CombatState, acts: Act[], ids: Map<string, string>): CombatState {
  let s = state;
  for (const a of acts) {
    let res;
    if (a.op === "place") {
      const item = s.tray.find((t) => t.defId === a.defId);
      if (!item) throw new Error(`Turn ${s.turn}: no "${a.defId}" left in the Bin`);
      const instanceId = `player-${s.nextInstanceId}`;
      res = placePiece(s, PIECE_DEFS, item.trayId, a.x, a.y, a.rot, a.flipped);
      if (res.ok) ids.set(a.label, instanceId);
    } else if (a.op === "rotate") {
      res = rotatePiece(s, PIECE_DEFS, ids.get(a.label) ?? a.label, a.steps);
    } else if (a.op === "move") {
      res = movePiece(s, PIECE_DEFS, ids.get(a.label) ?? a.label, a.x, a.y);
    } else {
      res = removePiece(s, PIECE_DEFS, ids.get(a.label) ?? a.label);
    }
    if (!res.ok) throw new Error(`Turn ${s.turn}: ${a.op} "${a.label}" refused: ${res.reason}`);
    s = res.state;
  }
  return s;
}

function play(plan: Plan = {}, enc: EncounterDefinition = THE_GOVERNOR, horizon = HORIZON): RunLog {
  let s = createCombatState(enc, PIECE_DEFS);
  const ids = seedIds();
  const events: TickEvent[][] = [[]];
  const states: CombatState[] = [s];
  let ticks = 0;
  while (s.outcome === "ongoing" && ticks < horizon) {
    s = applyActs(s, plan[s.turn] ?? [], ids);
    const r = stepTick(s, PIECE_DEFS, enc);
    ticks++;
    events.push(r.events);
    s = r.nextState;
    states.push(s);
  }
  return { final: s, ticks, outcome: s.outcome, playerHp: s.player.hp, enemyHp: s.enemy.hp, events, states, ids };
}

/** An unkillable player (and a 9999-HP Governor) — for reading the rival's clock and the Cryo contract. */
const SANDBAG: EncounterDefinition = { ...THE_GOVERNOR, playerMaxHp: 999, enemyMaxHp: 9999 };
/** The same Governor with its Phase 2 Wall never bolted on. */
const NO_WALL: EncounterDefinition = { ...THE_GOVERNOR, scriptedEvents: THE_GOVERNOR.scriptedEvents.filter((e) => e.turn !== P2) };

const damageOn = (log: RunLog, tick: number, source: "player" | "enemy") =>
  log.events[tick].filter((e): e is DamageEvent => e.type === "damage" && e.sourceSide === source);
const rivalShieldOn = (log: RunLog, tick: number) =>
  log.events[tick].filter((e): e is ShieldEvent => e.type === "shield" && e.side === "enemy").reduce((sum, e) => sum + e.value, 0);
const slowHitsOn = (log: RunLog, tick: number) =>
  log.events[tick].filter((e): e is SlowHitEvent => e.type === "slow_hit" && e.sourceSide === "enemy");
const allTicks = (log: RunLog) => Array.from({ length: log.ticks }, (_, i) => i + 1);
const cryoTicks = (log: RunLog) =>
  allTicks(log).filter((t) => log.events[t].some((e) => (e.type === "slow_hit" || e.type === "slow_miss") && e.sourceSide === "enemy"));
const playerClashTicks = (log: RunLog) =>
  allTicks(log).filter((t) => log.events[t].some((e) => e.type === "orb_clash" && e.side === "player"));
const hitCells = (hits: SlowHitEvent[]) => hits.map((h) => [h.targetX, h.targetY]);
/** Frozen turns left on the player's tile `(x, y)` right after tick `tick` (`null` = empty tile). */
const frozenAt = (log: RunLog, tick: number, x: number, y: number) =>
  getBoardCellMap(log.states[tick].player.board, PIECE_DEFS).get(`${x},${y}`)?.state.frozenTurns ?? null;

const actCost = (a: Act) => (a.op === "place" ? PIECE_DEFS[a.defId].cost : a.op === "remove" ? 0 : 1);

/** Greedy build order: does the actions in order, as many per turn as the mana cap allows. */
function greedy(order: Act[]): Plan {
  const plan: Plan = {};
  let turn = 1;
  let mana = THE_GOVERNOR.playerMaxMana;
  for (const a of order) {
    const cost = actCost(a);
    if (cost > mana) {
      turn++;
      mana = THE_GOVERNOR.playerMaxMana;
    }
    (plan[turn] ??= []).push(a);
    mana -= cost;
  }
  return plan;
}

/** The same plan with every action from turn `from` on pushed back one turn (a hesitant player). */
function delayedFrom(plan: Plan, from: number): Plan {
  const out: Plan = {};
  for (const [t, acts] of Object.entries(plan)) {
    const turn = Number(t) >= from ? Number(t) + 1 : Number(t);
    out[turn] = [...(out[turn] ?? []), ...acts];
  }
  return out;
}

const withActs = (plan: Plan, turn: number, acts: Act[]): Plan => ({ ...plan, [turn]: [...(plan[turn] ?? []), ...acts] });

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

const labelsOf = (order: Act[]) => order.map((a) => a.label).join(",");

/**
 * How a human actually builds: one wing at a time, wings in either order, each wing core-side first
 * or cannon-side first — every one of those orders, PLUS each with a one-turn hesitation inserted
 * before turn 2, 3, 4 or 5.
 */
function humanSchedules(wings: Act[][]): Array<{ name: string; plan: Plan }> {
  const orders: Act[][] = [];
  for (const wingOrder of permutations(wings.map((_, i) => i))) {
    const rec = (i: number, acc: Act[]) => {
      if (i === wingOrder.length) return void orders.push(acc);
      const wing = wings[wingOrder[i]];
      rec(i + 1, [...acc, ...wing]);
      if (wing.length > 1) rec(i + 1, [...acc, ...[...wing].reverse()]);
    };
    rec(0, []);
  }
  const out: Array<{ name: string; plan: Plan }> = [];
  for (const order of orders) {
    const plan = greedy(order);
    out.push({ name: labelsOf(order), plan });
    for (const from of [2, 3, 4, 5]) out.push({ name: `${labelsOf(order)} (hesitating on turn ${from})`, plan: delayedFrom(plan, from) });
  }
  return out;
}

function expectCleanWin(log: RunLog, name = "") {
  expect(log.outcome, name).toBe("victory");
  expect(log.enemyHp, name).toBe(0);
  expect(log.ticks, name).toBeGreaterThanOrEqual(24);
  expect(log.ticks, name).toBeLessThanOrEqual(36);
  expect(log.playerHp, name).toBeGreaterThanOrEqual(4);
}

// ---------------------------------------------------------------------------
// Machines (player board, flows North, y=0 = front row). Seeds: reactor Heavy (2,4) — in the Cryo
// column — and guard Heavy (0,4).
// ---------------------------------------------------------------------------

/** The cheap guard: guard seed → Aegis Clamp, a 3-shield on ticks 4, 7, 10… (the West swarm's beat). */
const GUARD: Act[] = [place("clamp", "aegis_clamp", 0, 3)];

/**
 * Archetype 1 — ARMORED RUNAWAY REACTOR (armor in).
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .     .     .    DMG    .
 *   y=1    .     .    ARM    .   SPUR    .      ARM = the Overclock Arm's Armor counterweight
 *   y=2    .     .    2×    ELB  SPUR    .
 *   y=3   SHD    .    CMB   SPL   MBN    .      CMB+SPL = Flywheel Base, MBN = exit Momentum Bend (W → N)
 *   y=4   HVY    .    HVY    .     .     .
 */
const RUNAWAY: Act[] = [
  place("fwb", "flywheel_base", 2, 3),
  place("arm", "overclock_arm", 2, 2),
  place("exit", "momentum_elbow", 4, 3, 1, true),
  place("spur", "momentum_bar", 4, 2),
  place("gun", "rail_cannon", 4, 0),
];

/**
 * The SAME reactor one column West (seed moved to (1,4)): its Armor now fronts column 1, and column 2
 * holds the unarmored elbow (2,2) and Splitter (2,3).
 */
const RUNAWAY_UNARMORED: Act[] = [
  move("heavy", 1, 4),
  place("fwb", "flywheel_base", 1, 3),
  place("arm", "overclock_arm", 1, 2),
  place("exit", "momentum_elbow", 3, 3, 1, true),
  place("spur", "momentum_bar", 3, 2),
  place("gun", "rail_cannon", 3, 0),
];

/**
 * Archetype 2 — HEAVY GEAR-RATIO RING, routed around column 2 (seed moved one tile East).
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .     .     .     .    DMG
 *   y=1    .     .     .     .     .   SPUR
 *   y=2    .     .     .    MBN   MBN  SPUR
 *   y=3   SHD    .     .    CMB   SPL   MBN
 *   y=4   HVY    .     .    HVY    .     .
 */
const GEAR_RING: Act[] = [
  move("heavy", 3, 4),
  place("fwb", "flywheel_base", 3, 3),
  place("b1", "momentum_elbow", 3, 2, 0),
  place("b2", "momentum_elbow", 4, 2, 1),
  place("exit", "momentum_elbow", 5, 3, 1, true),
  place("spur", "momentum_bar", 5, 2),
  place("gun", "rail_cannon", 5, 0),
];

/** The naive ring, stacked straight on the reactor seed IN column 2: Bend (2,2), Combiner (2,3), core (2,4) unarmored. */
const GEAR_NAIVE: Act[] = [
  place("fwb", "flywheel_base", 2, 3),
  place("b1", "momentum_elbow", 2, 2, 0),
  place("b2", "momentum_elbow", 3, 2, 1),
  place("exit", "momentum_elbow", 4, 3, 1, true),
  place("spur", "momentum_bar", 4, 2),
  place("gun", "rail_cannon", 4, 0),
];

/** Archetype 3's one edit: the Overclock Arm dropped at (2,1) as pure Armor — its spacer lands on (2,0). */
const ARM_DROP: Act = place("armor", "overclock_arm", 2, 1);

/** The 1-mana junk-pipe "decoy": a Straight Pipe parked at the front of column 2, hoping to soak the beam. */
const JUNK_DECOY: Act = place("decoy", "straight_pipe", 2, 0);

/** Unscaled: the reactor seed moved East into a 4-tile Heavy momentum snake (13 on ticks 8, 11, 14…). */
const HEAVY_SNAKE: Act[] = [
  move("heavy", 5, 4),
  place("s1", "momentum_elbow", 5, 3, 0, true),
  place("s2", "momentum_elbow", 4, 3, 3),
  place("s3", "momentum_bar", 4, 2),
  place("sg", "rail_cannon", 4, 0),
];

/** Unscaled: the Runaway Reactor with its exit straight into a cannon — no momentum on the way out. */
const BARE_RUNAWAY: Act[] = [
  place("fwb", "flywheel_base", 2, 3),
  place("arm", "overclock_arm", 2, 2),
  place("gun", "rail_cannon", 4, 3, 1),
];

/** Zero-shield races: the guard seed spent on offense instead. */
const GUARD_GUN: Act[] = [
  place("g1", "momentum_elbow", 0, 3, 0),
  place("g2", "momentum_elbow", 1, 3, 1, true),
  place("gg", "rail_cannon", 1, 2),
];
/** Both seeds poured into ONE Runaway Reactor (a loose Combiner merges them under the Flywheel Base). */
const DOUBLE_FED_RUNAWAY: Act[] = [
  move("guard", 3, 3),
  rotate("guard", 3),
  place("cmb", "combiner", 2, 3),
  place("fwb", "flywheel_base", 2, 2),
  place("arm", "overclock_arm", 2, 1),
  place("exit", "momentum_elbow", 4, 2, 1, true),
  place("b2", "momentum_elbow", 4, 1, 0),
  place("gun", "rail_cannon", 5, 1, 1),
];
const ZERO_SHIELD_RACES: Array<{ name: string; acts: Act[] }> = [
  { name: "Armored Runaway, guard seed idle", acts: RUNAWAY },
  { name: "Gear Ring, guard seed idle", acts: GEAR_RING },
  { name: "Armored Runaway + guard seed → 2 Bends → cannon", acts: [...RUNAWAY, ...GUARD_GUN] },
  { name: "Gear Ring + guard seed → cannon", acts: [...GEAR_RING, place("gg", "rail_cannon", 0, 3)] },
  {
    name: "bare Runaway + guard seed → Rail Spur → cannon",
    acts: [...BARE_RUNAWAY, place("gs", "momentum_bar", 0, 3), place("gg", "rail_cannon", 0, 1)],
  },
  { name: "double-fed Runaway (both seeds)", acts: DOUBLE_FED_RUNAWAY },
];

// Adversarial playtest repros (Astra): fast zero-shield engines that beat the old 55-HP tuning.

/**
 * Static Momentum → Overclock Arm: reactor seed (3,4) → Rail Spur → three Bends snaking West through
 * column 2 → Arm (1,2) → cannon (0,1); the guard seed fires a cannon. A 36 on ticks 11, 14, 17.
 */
const STATIC_ARM: Plan = {
  1: [move("heavy", 3, 4), place("gc", "rail_cannon", 0, 3), place("spur", "momentum_bar", 3, 3)],
  2: [place("b1", "momentum_elbow", 3, 1, 0, true), place("b2", "momentum_elbow", 2, 1, 3, true), place("b3", "momentum_elbow", 2, 2, 2)],
  3: [place("arm", "overclock_arm", 1, 2, 2), place("gun", "rail_cannon", 0, 1)],
};
/** The same static line split by a Skim Pipe (0,1) into two cannons — a 35 + 1 on ticks 12, 15, 18, dodging the Wall's beat. */
const STATIC_SKIM: Plan = greedy([
  move("heavy", 3, 4),
  place("spur", "momentum_bar", 3, 3),
  place("b1", "momentum_elbow", 3, 1, 0, true),
  place("b2", "momentum_elbow", 2, 1, 3, true),
  place("b3", "momentum_elbow", 2, 2, 2),
  place("arm", "overclock_arm", 1, 2, 2),
  place("skim", "skim_pipe", 0, 1),
  place("c1", "rail_cannon", 0, 0),
  place("c2", "rail_cannon", 1, 1, 1),
]);
/**
 * Manual Overclock valve: reactor seed (3,3) → Arm (3,2) rot 3 + two Bends closing a 2×2 doubling
 * loop, the seed removed on turn 5 so nothing clashes; rotating the valve Bend CCW dumps the loop
 * into the cannon (5,1). Dumped on turn 19 it fires a 91.
 */
const overclockValve = (dumpTurn: number): Plan => ({
  1: [move("heavy", 3, 3), place("arm", "overclock_arm", 3, 2, 3), place("valve", "momentum_elbow", 4, 1, 1)],
  2: [place("ret", "momentum_elbow", 4, 2, 2), place("gun", "rail_cannon", 5, 1, 1), place("gc", "rail_cannon", 0, 3)],
  5: [remove("heavy")],
  [dumpTurn]: [rotate("valve", 3)],
});
const VALVE_DUMP_TURNS = [11, 15, 16, 17, 18, 19];
/**
 * Plain Momentum ping-pong: two Bends (4,3)/(5,3) re-oriented every turn from turn 6 — (r3,r2) and
 * (r0,r1) in turn — so the orb bounces between them, then dumped North into a cannon (4,2) on turn 18.
 */
function pingPong(): Plan {
  const plan: Plan = {
    1: [move("heavy", 4, 4), place("a", "momentum_elbow", 4, 3, 0), place("b", "momentum_elbow", 5, 3, 1), place("pg", "rail_cannon", 4, 2)],
  };
  for (let turn = 6; turn <= 18; turn++) {
    plan[turn] = (turn - 6) % 2 === 0 ? [rotate("a", 3), rotate("b", 1)] : [rotate("a", 1), rotate("b", 3)];
  }
  return plan;
}

/**
 * Astra's twin-Heavy Combiner race: BOTH seeds feed a Combiner (3,3) — the guard seed moved to (5,3)
 * and turned West, its orb one tick late through a Straight Pipe (4,3), so the two orbs never merge —
 * into the longest streak the Bin allows (Rail Spur + three Bends = 5 tiles) → Overclock Arm (1,1)
 * → cannon (0,0): a 36 per orb, on ticks 12, 13, 15, 16…
 */
const TWIN_STAGGERED: Plan = {
  1: [move("heavy", 3, 4), place("cmb", "combiner", 3, 3), move("guard", 5, 3), rotate("guard", 3)],
  2: [
    place("pipe", "straight_pipe", 4, 3, 3),
    place("spur", "momentum_bar", 3, 2),
    place("b1", "momentum_elbow", 3, 0, 0, true),
    place("b2", "momentum_elbow", 2, 0, 3, true),
  ],
  3: [place("b3", "momentum_elbow", 2, 1, 2), place("arm", "overclock_arm", 1, 1, 2)],
  4: [place("gun", "rail_cannon", 0, 0)],
};
/** No Straight Pipe: the guard seed sits right next to the Combiner and both orbs merge into one 6 — a 42 on 12, 15. */
const TWIN_MERGED: Plan = {
  1: [move("heavy", 3, 4), place("cmb", "combiner", 3, 3), move("guard", 4, 3), rotate("guard", 3)],
  2: [place("spur", "momentum_bar", 3, 2), place("b1", "momentum_elbow", 3, 0, 0, true), place("b2", "momentum_elbow", 2, 0, 3, true)],
  3: [place("b3", "momentum_elbow", 2, 1, 2), place("arm", "overclock_arm", 1, 1, 2)],
  4: [place("gun", "rail_cannon", 0, 0)],
};
/** One Bend shorter (4-tile streak, the Arm taking the orb from the North at (2,1)), a turn faster: 26s on 11, 12, 14, 15. */
const TWIN_STAGGERED_SHORT: Plan = {
  1: [move("heavy", 3, 4), place("cmb", "combiner", 3, 3), move("guard", 5, 3), rotate("guard", 3)],
  2: [
    place("pipe", "straight_pipe", 4, 3, 3),
    place("spur", "momentum_bar", 3, 2),
    place("b1", "momentum_elbow", 3, 0, 0, true),
    place("b2", "momentum_elbow", 2, 0, 3, true),
  ],
  3: [place("arm", "overclock_arm", 2, 1, 2), place("gun", "rail_cannon", 1, 0)],
};
/** Merged AND one Bend shorter: a 32 on 11, 14. */
const TWIN_MERGED_SHORT: Plan = {
  1: [move("heavy", 3, 4), place("cmb", "combiner", 3, 3), move("guard", 4, 3), rotate("guard", 3)],
  2: [place("spur", "momentum_bar", 3, 2), place("b1", "momentum_elbow", 3, 0, 0, true), place("b2", "momentum_elbow", 2, 0, 3, true)],
  3: [place("arm", "overclock_arm", 2, 1, 2), place("gun", "rail_cannon", 1, 0)],
};

// ---------------------------------------------------------------------------

describe("Arc 2 · L09 The Governor ☠", () => {
  it("is tagged as the Arc 2 boss on an L board", () => {
    expect(THE_GOVERNOR.id).toBe("arc2-09-the-governor");
    expect(THE_GOVERNOR.name).toBe("The Governor");
    expect(THE_GOVERNOR.subtitle).toBe("Tame the overdrive");
    expect(THE_GOVERNOR.arcId).toBe("arc-2");
    expect(THE_GOVERNOR.levelIndex).toBe(9);
    expect(THE_GOVERNOR.levelKind).toBe("boss");
    expect(THE_GOVERNOR.difficulty).toBe(5);
    expect([THE_GOVERNOR.boardWidth, THE_GOVERNOR.boardHeight]).toEqual([6, 5]);
  });

  describe("legality", () => {
    it("builds both boards: two unlocked Heavy Core seeds, the reactor seed sitting in the Cryo column", () => {
      const s = createCombatState(THE_GOVERNOR, PIECE_DEFS);
      expect(s.player.board.pieces.map((p) => ({ id: p.instanceId, defId: p.defId, x: p.x, y: p.y, locked: Boolean(p.locked) }))).toEqual([
        { id: SEED_HEAVY, defId: "heavy_core", x: COL, y: 4, locked: false },
        { id: SEED_GUARD, defId: "heavy_core", x: 0, y: 4, locked: false },
      ]);
      expect(s.player.board.blockedCells ?? []).toEqual([]);
      expect(s.enemy.board.pieces).toHaveLength(THE_GOVERNOR.enemyInitialPieces.length);
      expect(s.player.mana).toBe(5);
      expect([s.player.hp, s.enemy.hp]).toEqual([28, 105]);
    });

    it("offers the full Arc 2 kit with the first Flywheel Base — and no core, no loose Momentum Rail, no Arc 3/4 parts", () => {
      const bin = THE_GOVERNOR.playerTrayDefIds;
      for (const id of bin) {
        expect(ARC2_KIT.has(id), id).toBe(true);
        expect(PIECE_DEFS[id].owner).not.toBe("enemy");
      }
      const count = (id: string) => bin.filter((b) => b === id).length;
      expect(count("flywheel_base")).toBe(1);
      expect(count("overclock_arm")).toBe(1);
      expect(count("momentum_elbow")).toBe(3);
      expect(count("momentum_bar")).toBe(1);
      for (const part of ["skim_pipe", "splitter_wedge", "combiner", "rail_cannon", "aegis_clamp", "straight_pipe", "elbow_pipe"]) {
        expect(bin).toContain(part);
      }
      // The seeds are the cores; a loose Momentum Rail would let a reactor-free snake fit outside column 2.
      expect(bin).not.toContain("heavy_core");
      expect(bin).not.toContain("pulse_core");
      expect(bin).not.toContain("momentum_straight");
      // The Cryo Rail is rival-only spectacle (Arc 4), and the Arm's spacer is the only Armor.
      expect(bin).not.toContain("cryo_rail");
      expect(bin).not.toContain("armor_block");
    });

    it("both seeds warm up like any core: first orbs on tick 3, then every 3 ticks", () => {
      const log = play({}, SANDBAG, 12);
      const firedAt = (x: number) =>
        allTicks(log).filter((t) => log.events[t].some((e) => e.type === "produce" && e.side === "player" && e.x === x && e.y === 4));
      expect(firedAt(COL)).toEqual([3, 6, 9, 12]);
      expect(firedAt(0)).toEqual([3, 6, 9, 12]);
    });

    it("builds the Governor strictly from real rivalTwin hardware (the player's module, rotated 180°)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = new Set([
        ...THE_GOVERNOR.enemyInitialPieces.map((p) => p.defId),
        ...THE_GOVERNOR.scriptedEvents.flatMap((e) => (e.action.type === "place_piece" ? [e.action.piece.defId] : [])),
      ]);
      expect(used).toContain("enemy_cryo");
      expect(used).toContain("enemy_rail_spur");
      expect(used).toContain("enemy_momentum_straight");
      for (const id of used) {
        expect(rivalIds.has(id), id).toBe(true);
        const def = PIECE_DEFS[id];
        expect(def.owner).toBe("enemy");
        const twin = PLAYER_PIECES.find((p) => p.name === def.name && p.shortLabel === def.shortLabel);
        expect(twin, `${id} has a player twin`).toBeDefined();
        expect(def.cells.map((c) => [c.kind, c.dx, c.dy, c.ports])).toEqual(
          twin!.cells.map((c) => {
            const r = rotateCellDef(c, 2);
            return [r.kind, r.dx, r.dy, r.ports];
          }),
        );
      }
    });

    it("gives 3 grace ticks: no rival damage before tick 4", () => {
      const log = play();
      for (const t of [1, 2, 3]) expect(damageOn(log, t, "enemy"), `tick ${t}`).toEqual([]);
      expect(damageOn(log, 4, "enemy").map((d) => d.raw)).toEqual([4]);
    });
  });

  describe("the Cryo column is readable from turn 1", () => {
    it("mounts the only Cryo Rail over player column 2 from the start, its feed lane in place and dormant", () => {
      const s = createCombatState(THE_GOVERNOR, PIECE_DEFS);
      const slowSinks = [...getBoardCellMap(s.enemy.board, PIECE_DEFS).values()].filter((c) => c.cellDef.kind === "slow_sink");
      expect(slowSinks.map((c) => [c.piece.instanceId, c.x, c.y])).toEqual([["gv-cryo", COL, 4]]);
      // Its whole lane already stands in rival column 2, missing only its core (which the Jam bolts on, also in column 2).
      const column = THE_GOVERNOR.enemyInitialPieces.filter((p) => p.x === COL).map((p) => p.defId);
      expect(column).toEqual(["enemy_rail_spur", "enemy_conduit", "enemy_cryo"]);
      const jam = THE_GOVERNOR.scriptedEvents.filter((e) => e.turn === P3);
      expect(jam.map((e) => e.action)).toEqual([
        { type: "place_piece", piece: { instanceId: "gv-cryo-core", defId: "enemy_emitter", x: COL, y: 0, rotation: 0 } },
        // …and the East swarm cannon swung off-lane to feed it (rotated, never removed).
        { type: "rotate_piece", instanceId: "gv-swarm-e-cannon", rotation: 1 },
      ]);
    });

    it("stays silent until the Jam: no Cryo shot (hit or miss) before tick 17", () => {
      const log = play({}, SANDBAG, 30);
      expect(FIRST_SHOT).toBe(17);
      expect(cryoTicks(log)[0]).toBe(FIRST_SHOT);
    });
  });

  describe("the three phases", () => {
    const scriptsOf = (log: RunLog) => log.events.flatMap((evs) => evs.filter((e): e is ScriptEvent => e.type === "script_event"));
    const longRun = () => play({}, SANDBAG);

    it("has exactly four scripted shifts (turns 2, 7, 13 and 34), each applying cleanly", () => {
      expect([P1, P2, P3, P4]).toEqual([2, 7, 13, 34]);
      const fired = scriptsOf(play({}, SANDBAG));
      expect(fired.map((e) => e.turn)).toEqual([P1, P2, P3, P4]);
      expect(fired.map((e) => e.actions)).toEqual([
        [{ kind: "place", instanceId: "gv-swarm-e-core", defId: "enemy_heavy_emitter", x: 5, y: 1, rotation: 0 }],
        [{ kind: "place", instanceId: "gv-wall-core", defId: "enemy_heavy_emitter", x: 4, y: 0, rotation: 0 }],
        [
          { kind: "place", instanceId: "gv-cryo-core", defId: "enemy_emitter", x: COL, y: 0, rotation: 0 },
          expect.objectContaining({ kind: "rotate", instanceId: "gv-swarm-e-cannon", fromRotation: 0, toRotation: 1 }),
        ],
        [expect.objectContaining({ kind: "rotate", instanceId: "gv-swarm-e-cannon", fromRotation: 1, toRotation: 0 })],
      ]);
    });

    it("zero pity removals: the Governor never removes a single piece, loaded or not", () => {
      expect(THE_GOVERNOR.scriptedEvents.filter((e) => e.action.type === "remove_piece")).toEqual([]);
      const log = longRun();
      expect(scriptsOf(log).flatMap((e) => e.actions).filter((a) => a.kind === "remove")).toEqual([]);
    });

    it("keeps the Cryo Rail for good: still on the board, fed and firing at tick 45", () => {
      const log = longRun();
      expect(log.ticks).toBe(HORIZON);
      const ids = log.final.enemy.board.pieces.map((p) => p.instanceId);
      for (const id of ["gv-cryo", "gv-cryo-core", "gv-cryo-spur", "gv-cryo-pipe"]) expect(ids).toContain(id);
      expect(ids).toHaveLength(THE_GOVERNOR.enemyInitialPieces.length + 3);
      // Every other tick from 17 to 45, without a gap.
      const shots = cryoTicks(log);
      expect(shots).toEqual(Array.from({ length: 15 }, (_, i) => FIRST_SHOT + 2 * i));
      expect(shots.at(-1)).toBe(45);
    });

    it("Swarm: West 4-hits on ticks ≡ 1 from 4 for the whole fight; East 4-hits on ≡ 2 from 5 to 11, silent through the Jam, back from 35", () => {
      const log = longRun();
      for (const t of allTicks(log)) {
        const raw = damageOn(log, t, "enemy").map((d) => d.raw);
        const west = t % 3 === 1 && t >= 4;
        const east = t % 3 === 2 && ((t >= 5 && t <= 11) || t >= P4);
        expect(raw, `tick ${t}`).toEqual(west || east ? [4] : []);
      }
    });

    it("the Jam only swings the East cannon off-lane (rotated, not removed) — and Overdrive swings it straight back", () => {
      const log = longRun();
      const eastCannon = (tick: number) => log.states[tick].enemy.board.pieces.find((p) => p.instanceId === "gv-swarm-e-cannon");
      // A turn-n shift is applied as tick n − 1 resolves (the state right after it already shows it).
      expect(eastCannon(P3 - 2)?.rotation).toBe(0);
      for (const t of [P3 - 1, 20, P4 - 2]) expect(eastCannon(t)?.rotation, `tick ${t}`).toBe(1);
      expect(eastCannon(P4 - 1)?.rotation).toBe(0);
      expect(eastCannon(HORIZON)).toMatchObject({ x: 5, y: 4, rotation: 0 });
    });

    it("Phase 2 — Wall: a 6-shield on ticks 11, 14, 17… (≡ 2), nothing else", () => {
      const log = longRun();
      for (const t of allTicks(log)) {
        expect(rivalShieldOn(log, t), `tick ${t}`).toBe(t >= 11 && t % 3 === 2 ? 6 : 0);
      }
    });

    it("Phase 3 — Jam: a value-5 piercing beam (2-tick freeze) down column 2 every other tick from 17", () => {
      const log = play({}, SANDBAG, 25);
      // Only the reactor seed stands in column 2: the beam pierces straight out the back edge.
      for (const t of [17, 19, 21, 23, 25]) {
        const hits = slowHitsOn(log, t);
        expect(hitCells(hits), `tick ${t}`).toEqual([[COL, 4]]);
        expect(hits[0]).toMatchObject({ orbValue: 5, duration: 2, piercedThrough: true });
        expect(hits[0].stoppedByArmor).toBeUndefined();
      }
      // The frozen seed never fires again.
      const seedShots = allTicks(log).filter((t) => log.events[t].some((e) => e.type === "produce" && e.side === "player" && e.x === COL));
      expect(seedShots).toEqual([3, 6, 9, 12, 15]);
    });

    it("passive play dies to the swarm on tick 13 — seven unshielded 4-hits on 28 HP", () => {
      const log = play();
      expect(log.outcome).toBe("defeat");
      expect(log.ticks).toBe(13);
      expect(log.enemyHp).toBe(105);
    });
  });

  describe("the Cryo contract: unprotected vs. armored replay of the same reactor", () => {
    const armored = () => play(greedy([...GUARD, ...RUNAWAY]));
    const unarmored = () => play(greedy([...GUARD, ...RUNAWAY_UNARMORED]));

    it("first shot lands on tick 17, on both replays", () => {
      expect(cryoTicks(armored())[0]).toBe(FIRST_SHOT);
      expect(cryoTicks(unarmored())[0]).toBe(FIRST_SHOT);
    });

    it("armored: the beam stops on the Arm's spacer at (2,1); the multiplier, Combiner and core behind it stay live and win", () => {
      const log = armored();
      for (const t of [17, 19, 21, 23, 25, 27]) {
        const hits = slowHitsOn(log, t);
        expect(hitCells(hits), `tick ${t}`).toEqual([[COL, 1]]);
        expect(hits[0]).toMatchObject({ stoppedByArmor: true, duration: 2 });
        expect(hits[0].piercedThrough).toBeUndefined();
      }
      expect(frozenAt(log, FIRST_SHOT, COL, 1)).toBe(2);
      for (const y of [2, 3, 4]) expect(frozenAt(log, FIRST_SHOT, COL, y), `(2,${y})`).toBe(0);
      // The struck Armor locks edits on the Arm (for as long as the Jam keeps hitting it).
      expect(removePiece(log.states[FIRST_SHOT], PIECE_DEFS, log.ids.get("arm")!).ok).toBe(false);
      // The machine gun never misses a beat: a hit on every tick from 17 to the kill, no clashes.
      expect(playerClashTicks(log)).toEqual([]);
      for (let t = FIRST_SHOT; t <= log.ticks; t++) expect(damageOn(log, t, "player").length, `tick ${t}`).toBe(1);
      expectCleanWin(log);
    });

    it("unarmored (same reactor one column West): the beam pierces its elbow and Splitter, the ring clashes and the run is lost", () => {
      const log = unarmored();
      const hits = slowHitsOn(log, FIRST_SHOT);
      expect(hitCells(hits)).toEqual([
        [COL, 2],
        [COL, 3],
      ]);
      for (const h of hits) expect(h).toMatchObject({ piercedThrough: true, duration: 2 });
      expect(hits.some((h) => h.stoppedByArmor)).toBe(false);
      expect(frozenAt(log, FIRST_SHOT, COL, 2)).toBe(2);
      expect(frozenAt(log, FIRST_SHOT, COL, 3)).toBe(2);
      // Its Armor guards column 1, which the beam never touches.
      expect(frozenAt(log, FIRST_SHOT, 1, 1)).toBe(0);
      expect(playerClashTicks(log)[0]).toBe(FIRST_SHOT + 1);
      // Identical damage up to the Jam, then the reactor stalls for good.
      const ref = armored();
      for (let t = 1; t < FIRST_SHOT; t++) {
        expect(damageOn(log, t, "player").map((d) => d.raw), `tick ${t}`).toEqual(damageOn(ref, t, "player").map((d) => d.raw));
      }
      expect(allTicks(log).filter((t) => t > 22 && damageOn(log, t, "player").length > 0)).toEqual([]);
      expect(log.outcome).toBe("defeat");
      expect(log.enemyHp).toBeGreaterThan(50);
    });

    it("the naive ring stacked on the seed in column 2 freezes whole — Bend, Combiner and core — and stays locked", () => {
      const log = play(greedy([...GUARD, ...GEAR_NAIVE]));
      expect(hitCells(slowHitsOn(log, FIRST_SHOT))).toEqual([
        [COL, 2],
        [COL, 3],
        [COL, 4],
      ]);
      // A 2-tick freeze every other tick: the frozen ring can never be edited again.
      for (let tick = FIRST_SHOT; tick < 30; tick++) {
        expect(removePiece(log.states[tick], PIECE_DEFS, log.ids.get("fwb")!).ok, `after tick ${tick}`).toBe(false);
      }
      expect(log.outcome).toBe("defeat");
    });
  });

  describe("winning lines", () => {
    it("1. ARMORED RUNAWAY REACTOR + guard wins on tick 28 at 7 HP", () => {
      const log = play(greedy([...GUARD, ...RUNAWAY]));
      expectCleanWin(log);
      expect([log.ticks, log.playerHp]).toEqual([28, 7]);
    });

    it("1. …in every natural build order, with or without a one-turn hesitation", () => {
      for (const { name, plan } of humanSchedules([GUARD, RUNAWAY])) expectCleanWin(play(plan), name);
    });

    it("2. ROUTE-AROUND GEAR RING + guard: the beam misses an empty column 2; wins on tick 29 at 7 HP", () => {
      const log = play(greedy([...GUARD, ...GEAR_RING]));
      expectCleanWin(log);
      expect([log.ticks, log.playerHp]).toEqual([29, 7]);
      for (const t of cryoTicks(log)) {
        expect(log.events[t].some((e) => e.type === "slow_miss" && e.column === COL), `tick ${t}`).toBe(true);
        expect(slowHitsOn(log, t)).toEqual([]);
      }
      // A Heavy-fed 4-ring fires on every single tick once it saturates.
      for (let t = 17; t <= log.ticks; t++) expect(damageOn(log, t, "player").length, `tick ${t}`).toBe(1);
    });

    it("2. …in every natural build order, with or without a one-turn hesitation", () => {
      for (const { name, plan } of humanSchedules([GUARD, GEAR_RING])) expectCleanWin(play(plan), name);
    });

    it("3. ADAPT: one edit — the Overclock Arm dropped in front of the naive ring — wins from the Jam's announcement on", () => {
      const naive = greedy([...GUARD, ...GEAR_NAIVE]);
      // Turns 13–17: before the first shot — the beam only ever meets the Armor at (2,0).
      for (let turn = P3; turn <= FIRST_SHOT; turn++) {
        const log = play(withActs(naive, turn, [ARM_DROP]));
        expect(hitCells(slowHitsOn(log, FIRST_SHOT)), `turn ${turn}`).toEqual([[COL, 0]]);
        expect(slowHitsOn(log, FIRST_SHOT)[0].stoppedByArmor).toBe(true);
        expectCleanWin(log, `Arm dropped on turn ${turn}`);
        expect([log.ticks, log.playerHp]).toEqual([29, 7]);
      }
      // Turns 18–19: right after the first freeze — the ring thaws behind the new Armor and still wins.
      for (const turn of [FIRST_SHOT + 1, FIRST_SHOT + 2]) {
        const log = play(withActs(naive, turn, [ARM_DROP]));
        expect(hitCells(slowHitsOn(log, FIRST_SHOT + 2)), `turn ${turn}`).toEqual([[COL, 0]]);
        expectCleanWin(log, `Arm dropped on turn ${turn}`);
        expect([log.ticks, log.playerHp]).toEqual([34, 5]);
      }
      // Waiting any longer is a coin flip at best (a 1-HP squeaker or a double KO on Overdrive's beat)…
      for (let turn = FIRST_SHOT + 3; turn <= FIRST_SHOT + 6; turn++) {
        expect(play(withActs(naive, turn, [ARM_DROP])).playerHp, `Arm dropped on turn ${turn}`).toBeLessThanOrEqual(1);
      }
      // …and from turn 24 on, too late.
      for (const turn of [24, 25, 26]) expect(play(withActs(naive, turn, [ARM_DROP])).outcome, `turn ${turn}`).toBe("defeat");
    });

    it("the three winning lines are genuinely distinct machines", () => {
      const footprint = (plan: Plan) => new Set(play(plan).final.player.board.pieces.map((p) => `${p.defId}@${p.x},${p.y}`));
      const armored = footprint(greedy([...GUARD, ...RUNAWAY]));
      const ring = footprint(greedy([...GUARD, ...GEAR_RING]));
      const adapt = footprint(withActs(greedy([...GUARD, ...GEAR_NAIVE]), P3, [ARM_DROP]));
      // Armor fronting a live multiplier / no Armor and nothing in column 2 / Armor fronting a Momentum ring.
      expect(armored.has("overclock_arm@2,2")).toBe(true);
      expect([...ring].some((k) => k.startsWith("overclock_arm"))).toBe(false);
      expect([...ring].some((k) => k.includes(`@${COL},`))).toBe(false);
      expect(adapt.has("overclock_arm@2,1")).toBe(true);
      expect(adapt.has("momentum_elbow@2,2")).toBe(true);
    });
  });

  describe("anti-cheese", () => {
    it("every zero-shield race dies on tick 13 with the Governor standing", () => {
      for (const { name, acts } of ZERO_SHIELD_RACES) {
        const log = play(greedy(acts));
        expect(log.outcome, name).toBe("defeat");
        expect(log.ticks, name).toBe(13);
        expect(log.enemyHp, name).toBeGreaterThanOrEqual(60);
      }
    });

    describe("adversarial zero-shield engines all die on tick 13, before their lethal volley", () => {
      it("static Momentum → Overclock Arm (a 36 on ticks 11, 14, 17 — lethal on 17 against 55 HP) dies on 13, 63 short", () => {
        expect(play(STATIC_ARM, SANDBAG, 17).events[17].some((e) => e.type === "damage" && e.sourceSide === "player" && e.raw === 36)).toBe(true);
        const log = play(STATIC_ARM);
        expect([log.outcome, log.ticks, log.enemyHp]).toEqual(["defeat", 13, 63]);
      });

      it("the same line Skim-split into two cannons (35 + 1 on ticks 12, 15, 18) dies on 13, 69 short", () => {
        const sandbag = play(STATIC_SKIM, SANDBAG, 18);
        expect(damageOn(sandbag, 18, "player").map((d) => d.raw)).toEqual([35, 1]);
        const log = play(STATIC_SKIM);
        expect([log.outcome, log.ticks, log.enemyHp]).toEqual(["defeat", 13, 69]);
      });

      it("a manual Overclock valve dies on 13 whatever the dump turn — the turn-19 dump (a 91) never comes", () => {
        expect(damageOn(play(overclockValve(19), SANDBAG, 19), 19, "player").map((d) => d.raw)).toContain(91);
        const shortBy: Record<number, number> = { 11: 80, 15: 93, 16: 93, 17: 93, 18: 93, 19: 93 };
        for (const turn of VALVE_DUMP_TURNS) {
          const log = play(overclockValve(turn));
          expect([log.outcome, log.ticks, log.enemyHp], `valve dumped on turn ${turn}`).toEqual(["defeat", 13, shortBy[turn]]);
        }
      });

      it("a plain Momentum ping-pong gains nothing from re-orienting its Bends (each rotation resets the streak) and dies on 13", () => {
        const sandbag = play(pingPong(), SANDBAG, 22);
        const biggest = Math.max(...allTicks(sandbag).flatMap((t) => damageOn(sandbag, t, "player").map((d) => d.raw)));
        expect(biggest).toBeLessThanOrEqual(19);
        const log = play(pingPong());
        expect([log.outcome, log.ticks, log.enemyHp]).toEqual(["defeat", 13, 102]);
      });

      it("Astra's staggered twin-Heavy Combiner streak (36s on 12, 13, 15, 16 — won tick 15 on 32 HP) dies on 13, 33 short", () => {
        const sandbag = play(TWIN_STAGGERED, SANDBAG, 19);
        expect(allTicks(sandbag).filter((t) => damageOn(sandbag, t, "player").length > 0)).toEqual([12, 13, 15, 16, 18, 19]);
        for (const t of [12, 13, 15, 16]) expect(damageOn(sandbag, t, "player").map((d) => d.raw), `tick ${t}`).toEqual([36]);
        // The old 32-HP tuning: alive through tick 15, the third 36 killed the Governor at 4 HP.
        const old = play(TWIN_STAGGERED, { ...THE_GOVERNOR, playerMaxHp: 32 });
        expect([old.outcome, old.ticks, old.playerHp]).toEqual(["victory", 15, 4]);
        // Raising the Governor's HP alone cannot close it: the tick-16 volley still lands on the double KO.
        expect(play(TWIN_STAGGERED, { ...THE_GOVERNOR, playerMaxHp: 32, enemyMaxHp: 118 }).outcome).toBe("victory");
        const log = play(TWIN_STAGGERED);
        expect([log.outcome, log.ticks, log.enemyHp]).toEqual(["defeat", 13, 33]);
      });

      it("every faster twin-Heavy Combiner variant (merged 6-orb, 4-tile streak, both) dies on 13, far short", () => {
        const variants: Array<{ name: string; plan: Plan; volleys: Array<[number, number]>; shortBy: number }> = [
          { name: "merged 6-orb (no Straight Pipe)", plan: TWIN_MERGED, volleys: [[12, 42], [15, 42]], shortBy: 63 },
          { name: "staggered, 4-tile streak", plan: TWIN_STAGGERED_SHORT, volleys: [[11, 26], [12, 26], [14, 26], [15, 26]], shortBy: 59 },
          { name: "merged, 4-tile streak", plan: TWIN_MERGED_SHORT, volleys: [[11, 32], [14, 32]], shortBy: 79 },
        ];
        for (const { name, plan, volleys, shortBy } of variants) {
          const sandbag = play(plan, SANDBAG, 15);
          for (const [t, raw] of volleys) expect(damageOn(sandbag, t, "player").map((d) => d.raw), `${name}, tick ${t}`).toEqual([raw]);
          const log = play(plan);
          expect([log.outcome, log.ticks, log.enemyHp], name).toEqual(["defeat", 13, shortBy]);
        }
      });
    });

    it("a 1-mana junk-pipe decoy in front of column 2 is pierced straight through — the ring behind it still freezes", () => {
      const log = play(greedy([...GUARD, ...GEAR_NAIVE, JUNK_DECOY]));
      const hits = slowHitsOn(log, FIRST_SHOT);
      expect(hitCells(hits)).toEqual([
        [COL, 0],
        [COL, 2],
        [COL, 3],
        [COL, 4],
      ]);
      for (const h of hits) expect(h).toMatchObject({ piercedThrough: true });
      expect(hits.some((h) => h.stoppedByArmor)).toBe(false);
      expect(log.outcome).toBe("defeat");
      expect(log.enemyHp).toBeGreaterThan(40);
    });

    it("Overdrive keeps the loss tail short: frozen, unarmored and decoy engines all die on tick 37", () => {
      for (const [name, acts] of [
        ["naive ring in column 2", [...GUARD, ...GEAR_NAIVE]],
        ["junk-pipe decoy", [...GUARD, ...GEAR_NAIVE, JUNK_DECOY]],
        ["unarmored Runaway", [...GUARD, ...RUNAWAY_UNARMORED]],
      ] as const) {
        const log = play(greedy([...acts]));
        expect([log.outcome, log.ticks], name).toEqual(["defeat", 37]);
      }
    });

    it("unscaled lines lose to the Wall — though they would have beaten a Wall-less Governor", () => {
      for (const [name, acts] of [
        ["4-tile Heavy momentum snake + guard", [...HEAVY_SNAKE, ...GUARD]],
        ["bare Runaway (no momentum exit) + guard", [...GUARD, ...BARE_RUNAWAY]],
      ] as const) {
        const plan = greedy([...acts]);
        const walled = play(plan);
        expect(walled.outcome, name).toBe("defeat");
        expect(walled.enemyHp, name).toBeGreaterThan(10);
        const unwalled = play(plan, NO_WALL);
        expect(unwalled.outcome, `${name} without the Wall`).toBe("victory");
      }
    });

    it("the snake lands squarely on the Wall's beat: every one of its hits from tick 11 is shielded down to 7", () => {
      const log = play(greedy([...HEAVY_SNAKE, ...GUARD]));
      const hits = allTicks(log).flatMap((t) => damageOn(log, t, "player").map((d) => ({ t, raw: d.raw, blocked: d.blocked })));
      expect(hits.length).toBeGreaterThan(5);
      for (const h of hits) {
        expect(h.raw).toBe(13);
        expect(h.t % 3).toBe(2);
        expect(h.blocked).toBe(h.t >= 11 ? 6 : 0);
      }
    });

    it("the swarm punishes a slow spin-up: a build started three turns late still wins, one started after the Wall lands loses", () => {
      const startingOn = (acts: Act[], turn: number): Plan =>
        Object.fromEntries(Object.entries(greedy(acts)).map(([t, as]) => [Number(t) + turn - 1, as]));
      for (const acts of [
        [...GUARD, ...RUNAWAY],
        [...GUARD, ...GEAR_RING],
      ]) {
        for (const turn of [2, 3, 4]) expectCleanWin(play(startingOn(acts, turn)), `${labelsOf(acts)} from turn ${turn}`);
        for (const turn of [P2 + 1, P2 + 2, P2 + 3]) {
          expect(play(startingOn(acts, turn)).outcome, `${labelsOf(acts)} from turn ${turn}`).toBe("defeat");
        }
      }
    });
  });
});
