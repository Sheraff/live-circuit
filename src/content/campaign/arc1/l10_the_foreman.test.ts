import { describe, expect, it } from "vitest";
import { canFlipPiece, flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import {
  THE_FOREMAN,
  THE_FOREMAN_PHASE_2_TURN,
  THE_FOREMAN_PHASE_3_TURN,
  THE_FOREMAN_SPIN_UP_TURN,
} from "./l10_the_foreman";

/** Generous horizon: every line here is decided by tick 36. */
const HORIZON = 45;
const P0 = THE_FOREMAN_SPIN_UP_TURN;
const P2 = THE_FOREMAN_PHASE_2_TURN;
const P3 = THE_FOREMAN_PHASE_3_TURN;
const SEED_WEST = "fm-seed-west";
const SEED_EAST = "fm-seed-east";

type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;
type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type ShieldEvent = Extract<TickEvent, { type: "shield" }>;
type ProduceEvent = Extract<TickEvent, { type: "produce" }>;

/** The player's Arc 1 kit (plan §1): nothing deferred to Arc 2+ may enter the Bin. */
const ARC1_KIT = new Set([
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
  "t_regulator",
  "boost_cannon",
  "boost_elbow",
  "split_guard",
]);

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

type Act =
  | { op: "place"; label: string; defId: string; x: number; y: number; rot: Rotation; flipped: boolean }
  | { op: "flip"; label: string }
  | { op: "move"; label: string; x: number; y: number; rot?: Rotation }
  | { op: "rotate"; label: string; delta: 1 | 3 }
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
const flip = (label: string): Act => ({ op: "flip", label });
const move = (label: string, x: number, y: number, rot?: Rotation): Act => ({ op: "move", label, x, y, ...(rot !== undefined ? { rot } : {}) });
const rotate = (label: string, delta: 1 | 3 = 1): Act => ({ op: "rotate", label, delta });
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
  /** Turns on which the player performed at least one action. */
  editTurns: number[];
}

function freshState(enc: EncounterDefinition = THE_FOREMAN): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

/** Plan labels of the two starter Heavy Core seeds. */
const seedIds = () =>
  new Map<string, string>([
    ["west", SEED_WEST],
    ["east", SEED_EAST],
  ]);

/** Applies one turn's actions; `ids` maps plan labels to the placed pieces' instance ids. */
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
    } else if (a.op === "flip") {
      res = flipPiece(s, PIECE_DEFS, ids.get(a.label) ?? a.label);
    } else if (a.op === "move") {
      res = movePiece(s, PIECE_DEFS, ids.get(a.label) ?? a.label, a.x, a.y, a.rot);
    } else if (a.op === "rotate") {
      res = rotatePiece(s, PIECE_DEFS, ids.get(a.label) ?? a.label, a.delta);
    } else {
      res = removePiece(s, PIECE_DEFS, ids.get(a.label) ?? a.label);
    }
    if (!res.ok) throw new Error(`Turn ${s.turn}: ${a.op} "${a.label}" refused: ${res.reason}`);
    s = res.state;
  }
  return s;
}

function play(plan: Plan = {}, enc: EncounterDefinition = THE_FOREMAN): RunLog {
  let s = freshState(enc);
  const ids = seedIds();
  const events: TickEvent[][] = [[]];
  const editTurns: number[] = [];
  let ticks = 0;
  while (s.outcome === "ongoing" && ticks < HORIZON) {
    const acts = plan[s.turn] ?? [];
    if (acts.length > 0) editTurns.push(s.turn);
    s = applyActs(s, acts, ids);
    const r = stepTick(s, PIECE_DEFS, enc);
    ticks++;
    events.push(r.events);
    s = r.nextState;
  }
  return { final: s, ticks, outcome: s.outcome, playerHp: s.player.hp, enemyHp: s.enemy.hp, events, editTurns };
}

const damageOn = (log: RunLog, tick: number, source: "player" | "enemy") =>
  log.events[tick].filter((e): e is DamageEvent => e.type === "damage" && e.sourceSide === source);
const shieldOn = (log: RunLog, tick: number, side: "player" | "enemy") =>
  log.events[tick]
    .filter((e): e is ShieldEvent => e.type === "shield" && e.side === side)
    .reduce((sum, e) => sum + e.value, 0);
const rawRivalDamage = (log: RunLog, tick: number) => damageOn(log, tick, "enemy").reduce((sum, e) => sum + e.raw, 0);
const allTicks = (log: RunLog) => Array.from({ length: log.ticks }, (_, i) => i + 1);
/** The beat: the seeds fire on ticks 3, 6, 9…, so every natural 3-tile shield lane lands on ticks ≡ 0 (mod 3). */
const onBeat = (tick: number) => tick % 3 === 0;
const resonantEchoes = (log: RunLog) =>
  log.events.flatMap((evs, tick) =>
    evs
      .filter((e): e is ProduceEvent => e.type === "produce" && e.source === "resonator")
      .map((e) => ({ tick, value: e.value, x: e.x, y: e.y })),
  );

const actCost = (a: Act) => (a.op === "place" ? PIECE_DEFS[a.defId].cost : a.op === "remove" ? 0 : 1);

/** Greedy build order: places pieces in order, as many per turn as the mana cap allows. */
function greedy(order: Act[]): Plan {
  const plan: Plan = {};
  let turn = 1;
  let mana = THE_FOREMAN.playerMaxMana;
  for (const a of order) {
    const cost = actCost(a);
    if (cost > mana) {
      turn++;
      mana = THE_FOREMAN.playerMaxMana;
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

/** Every distinct greedy build schedule of `acts` (permutations that land the same parts on the same turns collapse). */
function distinctSchedules(acts: Act[], prefix: Act[] = []): Plan[] {
  const seen = new Map<string, Plan>();
  for (const order of permutations(acts)) {
    const plan = greedy([...prefix, ...order]);
    const key = Object.entries(plan)
      .map(([turn, as]) => `${turn}:${as.map((a) => a.label).sort().join("+")}`)
      .join("|");
    if (!seen.has(key)) seen.set(key, plan);
  }
  return [...seen.values()];
}

/**
 * How a human actually builds: one lane at a time, lanes in either order, each lane core-side
 * first or cannon-side first — every one of those orders, PLUS each of them with a one-turn
 * hesitation inserted before turn 2, 3, 4 or 5.
 */
function humanSchedules(lanes: Act[][]): Array<{ name: string; plan: Plan }> {
  const orders: Act[][] = [];
  for (const laneOrder of permutations(lanes.map((_, i) => i))) {
    const rec = (i: number, acc: Act[]) => {
      if (i === laneOrder.length) return void orders.push(acc);
      const lane = lanes[laneOrder[i]];
      rec(i + 1, [...acc, ...lane]);
      if (lane.length > 1) rec(i + 1, [...acc, ...[...lane].reverse()]);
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

function expectCleanWin(log: RunLog) {
  expect(log.outcome).toBe("victory");
  expect(log.enemyHp).toBe(0);
  expect(log.ticks).toBeGreaterThanOrEqual(20);
  expect(log.ticks).toBeLessThanOrEqual(34);
  expect(log.playerHp).toBeGreaterThanOrEqual(4);
  expect(log.playerHp).toBeLessThanOrEqual(17);
}

// ---------------------------------------------------------------------------
// The intended machines (player board, flows North, y=0 = front row). Both cores are unlocked
// starter Heavy Cores: West Heavy (1,4) and East Heavy (3,4).
// ---------------------------------------------------------------------------

/** Right wing: Boost Elbow (3,3)/(3,2) adds +2 straight up and bends East into (4,2) (or West into (2,2) when flipped). */
const EAST_BEND = place("bend", "boost_elbow", 3, 3);

/**
 * Line 1 — SPLIT GUARD MACHINE: Left Heavy → Booster (5) → Split Guard (flipped: 3 shield on left,
 * 3 on right) → Boost Cannon (5), plus Right Heavy rotated right → Boost Elbow (4,4)-(4,3) → Rail Cannon (5).
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    ███   ███    .
 *   y=1    .     .     .     .     .
 *   y=2   SHD  S-GRD B-DMG B-DMG  DMG
 *   y=3    .    +2     .     .   B-ELB
 *   y=4    .    HVY    .    HVY▶ B-ELB
 */
const GUARD_LANES: Act[][] = [
  [place("coil", "booster_coil", 1, 3), place("guard", "split_guard", 1, 2, 0, true), place("hammer", "boost_cannon", 2, 2, 1)],
  [rotate("east", 1), place("bend", "boost_elbow", 4, 3, 2), place("cannon", "rail_cannon", 4, 2)],
];

/**
 * Line 2 — HAMMER + CLUTCH FLIP: Left Heavy → Booster → Boost Cannon (7) and Right Heavy → Boost
 * Elbow (3,3)-(3,2) → Rail Cannon (4,2) (5), with an Aegis Clamp parked on the elbow's mirror side
 * (2,2). One live `F` on the Boost Elbow — ideally around turn 7 — swings the Right Heavy lane into
 * the clamp (5-shield on the storm's beats).
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    ███   ███    .
 *   y=1    .   B-DMG   .     .     .
 *   y=2    .   B-DMG  SHD  B-ELB  DMG        unflipped: B-ELB (3,3)→(3,2) →E DMG (4,2)
 *   y=3    .    +2     .   B-ELB   .         flipped:   B-ELB (3,3)→(3,2) →W SHD (2,2)
 *   y=4    .    HVY    .    HVY    .
 */
const HAMMER_LANES: Act[][] = [
  [place("coil", "booster_coil", 1, 3), place("hammer", "boost_cannon", 1, 2)],
  [EAST_BEND, place("cannon", "rail_cannon", 4, 2, 1), place("clamp", "aegis_clamp", 2, 2, 3)],
];
const HAMMER_BUILD: Plan = greedy(HAMMER_LANES.flat());
const withFlip = (turn: number, build: Plan = HAMMER_BUILD): Plan => withActs(build, turn, [flip("bend")]);
const FLIP_TURN = P3 - 3;

/**
 * Line 3 — SPLITTER BURST + BULWARK: Left Heavy → Booster (5) → Splitter 3/3 → Elbow → Rail Cannon
 * (3) & Boost Cannon (5) on the same tick (one shared rival shield pool), plus a static Right Heavy
 * (rotated right) → Boost Elbow (4,4)-(4,3) → Aegis Clamp (4,2) (5-shield) wing.
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    ███   ███    .
 *   y=1   DMG    .     .     .     .
 *   y=2   ELB   SPL  B-DMG B-DMG  SHD
 *   y=3    .    +2     .     .   B-ELB
 *   y=4    .    HVY    .    HVY▶ B-ELB
 */
const BURST_LANES: Act[][] = [
  [
    place("coil", "booster_coil", 1, 3),
    place("split", "splitter_wedge", 1, 2),
    place("elbow", "elbow_pipe", 0, 2, 3),
    place("cannon", "rail_cannon", 0, 1),
    place("hammer", "boost_cannon", 2, 2, 1),
  ],
  [rotate("east", 1), place("bend", "boost_elbow", 4, 3, 2), place("clamp", "aegis_clamp", 4, 2)],
];

/** Bonus — the hammer with a STATIC Right bulwark (Boost Elbow → Aegis Clamp), never flipped. */
const STATIC_BULWARK_LANES: Act[][] = [
  [place("coil", "booster_coil", 1, 3), place("hammer", "boost_cannon", 1, 2)],
  [EAST_BEND, place("clamp", "aegis_clamp", 4, 2, 1)],
];

/**
 * The pure-offense race (zero shields): Left Heavy → Booster → Boost Cannon (7) and Right Heavy →
 * Boost Elbow → Rail Cannon (5) — 12 damage stacked on every beat. The strongest zero-shield
 * static machine.
 */
const PURE_RACE: Act[] = [
  place("coil", "booster_coil", 1, 3),
  place("hammer", "boost_cannon", 1, 2),
  EAST_BEND,
  place("cannon", "rail_cannon", 4, 2, 1),
];

/**
 * Heavy Core reseat spam: the pure race's East Heavy Core is pulled and immediately re-placed on
 * every odd turn (T5, T7, … T29), hoping to restart it on a fresh countdown each time.
 */
const RESEAT_SPAM: Plan = greedy(PURE_RACE);
for (let t = 5; t <= 29; t += 2) RESEAT_SPAM[t] = [...(RESEAT_SPAM[t] ?? []), remove("east"), place("east", "heavy_core", 3, 4)];

/**
 * One zero-shield lane running North from a seed at `(x0, 4)`: [Booster Coil] → [Boost Elbow,
 * boosting straight up and bending 90° toward `dir` (−1 = West via `F`, +1 = East)] → cannon.
 */
function zeroShieldLane(x0: number, coil: boolean, bend: boolean, cannon: string, tag: string, dir: 1 | -1): Act[] {
  const acts: Act[] = [];
  let x = x0;
  let y = 3;
  if (coil) acts.push(place(`${tag}-coil`, "booster_coil", x, y--));
  if (bend) {
    acts.push(place(`${tag}-bend`, "boost_elbow", x, y, 0, dir === -1));
    acts.push(place(`${tag}-gun`, cannon, x + dir, y - 1, dir === 1 ? 1 : 3));
    return acts;
  }
  acts.push(place(`${tag}-gun`, cannon, x, y));
  return acts;
}

/**
 * Every zero-shield allocation of the boost parts across the two Heavy Core seeds: Booster Coil,
 * Boost Elbow and Boost Cannon each go to the West or the East lane (Rail Cannon takes the other
 * lane), with the seeds where they start (or shifted to edges when Boost Elbow + Boost Cannon share
 * a lane) or swapped (`West → (4,4), East → (0,4)`) — 16 machines.
 */
const ZERO_SHIELD_ALLOCATIONS: { name: string; acts: Act[]; prefix: Act[] }[] = [];
for (const swapped of [false, true])
  for (const coilOnWest of [true, false])
    for (const bendOnWest of [true, false])
      for (const hammerOnWest of [true, false]) {
        const sameBendHammer = bendOnWest === hammerOnWest;
        const [wx, ex] = swapped
          ? ([4, 0] as const)
          : sameBendHammer && !coilOnWest && bendOnWest
            ? ([0, 3] as const)
            : sameBendHammer && coilOnWest && !bendOnWest
              ? ([1, 4] as const)
              : ([1, 3] as const);
        const wDir: 1 | -1 = swapped ? -1 : sameBendHammer && bendOnWest ? 1 : -1;
        const eDir: 1 | -1 = swapped ? 1 : sameBendHammer && !bendOnWest ? -1 : 1;
        const prefix: Act[] = swapped
          ? [move("west", 4, 4), move("east", 0, 4)]
          : wx !== 1
            ? [move("west", wx, 4)]
            : ex !== 3
              ? [move("east", ex, 4)]
              : [];
        const [wGun, eGun] = hammerOnWest ? ["boost_cannon", "rail_cannon"] : ["rail_cannon", "boost_cannon"];
        ZERO_SHIELD_ALLOCATIONS.push({
          name: `coil→${coilOnWest ? "West" : "East"} bend→${bendOnWest ? "West" : "East"} hammer→${hammerOnWest ? "West" : "East"}${swapped ? " (seeds swapped)" : ""}`,
          prefix,
          acts: [
            ...zeroShieldLane(wx, coilOnWest, bendOnWest, wGun, "w", wDir),
            ...zeroShieldLane(ex, !coilOnWest, !bendOnWest, eGun, "e", eDir),
          ],
        });
      }

// ---------------------------------------------------------------------------

describe("Arc 1 · L10 The Foreman ☠", () => {
  it("is tagged as the Arc 1 boss on an L board", () => {
    expect(THE_FOREMAN.id).toBe("arc1-10-the-foreman");
    expect(THE_FOREMAN.name).toBe("The Foreman");
    expect(THE_FOREMAN.subtitle).toBe("Master the current");
    expect(THE_FOREMAN.arcId).toBe("arc-1");
    expect(THE_FOREMAN.levelIndex).toBe(10);
    expect(THE_FOREMAN.levelKind).toBe("boss");
    expect(THE_FOREMAN.difficulty).toBe(4);
    expect([THE_FOREMAN.boardWidth, THE_FOREMAN.boardHeight]).toEqual([5, 5]);
  });

  describe("legality", () => {
    it("builds both boards: two unlocked starter Heavy Cores framed by two front-centre pylons", () => {
      const s = freshState();
      expect(s.player.board.pieces.map((p) => ({ id: p.instanceId, defId: p.defId, x: p.x, y: p.y, locked: Boolean(p.locked) }))).toEqual([
        { id: SEED_WEST, defId: "heavy_core", x: 1, y: 4, locked: false },
        { id: SEED_EAST, defId: "heavy_core", x: 3, y: 4, locked: false },
      ]);
      expect(s.player.board.blockedCells).toEqual([
        { x: 2, y: 0 },
        { x: 3, y: 0 },
      ]);
      expect(s.enemy.board.pieces).toHaveLength(THE_FOREMAN.enemyInitialPieces.length);
      expect(s.player.mana).toBe(4);
      expect([s.player.hp, s.enemy.hp]).toEqual([24, 70]);
    });

    it("offers a curated 8-card Bin of Arc 1 parts only (the two Heavy Cores are already on the board)", () => {
      const bin = THE_FOREMAN.playerTrayDefIds;
      expect(bin).toHaveLength(8);
      expect(new Set(bin).size).toBe(8);
      for (const id of bin) {
        expect(ARC1_KIT.has(id), id).toBe(true);
        expect(PIECE_DEFS[id].owner).not.toBe("enemy");
      }
      for (const part of [
        "boost_elbow",
        "split_guard",
        "boost_cannon",
        "booster_coil",
        "splitter_wedge",
        "elbow_pipe",
        "rail_cannon",
        "aegis_clamp",
      ]) {
        expect(bin).toContain(part);
      }
      // Every-other-beat parts are strictly dominated by Split Guard against the permanent every-beat storm.
      expect(bin).not.toContain("t_regulator");
      expect(bin).not.toContain("alternator_gate");
      // The seeds are the cores: no third producer in the Bin (and retired twin_bus never appears).
      expect(bin).not.toContain("heavy_core");
      expect(bin).not.toContain("pulse_core");
      expect(bin).not.toContain("twin_bus");
      // The rival-only spectacle never reaches the player's hands.
      expect(bin).not.toContain("resonator");
      expect(bin).not.toContain("overclock_arm");
    });

    it("both seeds warm up like any core: first orbs on tick 3, then every 3 ticks — and a re-placed Heavy Core restarts its warm-up", () => {
      const producer = PIECE_DEFS.heavy_core.cells.find((c) => c.kind === "producer")!.producer!;
      expect(producer.initialCountdown).toBe(producer.cadence);
      expect(producer.cadence).toBe(3);
      const log = play();
      const firedAt = (x: number) =>
        allTicks(log).filter((t) => log.events[t].some((e) => e.type === "produce" && e.side === "player" && e.x === x && e.y === 4));
      expect(firedAt(1).slice(0, 3)).toEqual([3, 6, 9]);
      expect(firedAt(3).slice(0, 3)).toEqual([3, 6, 9]);
      // Pull the East Heavy Core on turn 4 and re-place it: it fires on its third tick again (tick 6).
      const reseated = play({ 4: [remove("east"), place("east", "heavy_core", 3, 4)] });
      const eastShots = allTicks(reseated).filter((t) =>
        reseated.events[t].some((e) => e.type === "produce" && e.side === "player" && e.x === 3 && e.y === 4),
      );
      expect(eastShots.slice(0, 2)).toEqual([3, 6]);
    });

    it("builds the Foreman strictly from real rivalTwin hardware (the player's module, rotated 180°)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = new Set([
        ...THE_FOREMAN.enemyInitialPieces.map((p) => p.defId),
        ...THE_FOREMAN.scriptedEvents.flatMap((e) => (e.action.type === "place_piece" ? [e.action.piece.defId] : [])),
      ]);
      expect(used).toContain("enemy_resonator");
      expect(used).toContain("enemy_heavy_emitter");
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

    it("gives 5 grace ticks: no rival damage before the first beat (tick 6)", () => {
      const log = play();
      for (const t of [1, 2, 3, 4, 5]) expect(damageOn(log, t, "enemy"), `tick ${t}`).toEqual([]);
      expect(rawRivalDamage(log, 6)).toBe(3);
    });
  });

  describe("the spin-up and the three phases", () => {
    const scriptsOf = (log: RunLog) =>
      log.events.flatMap((evs) => evs.filter((e): e is ScriptEvent => e.type === "script_event"));
    /** A long, unkillable run: the Foreman's machine with nothing on the player board. */
    const longRun = () => play({}, { ...THE_FOREMAN, playerMaxHp: 999 });

    it("has exactly three scripted shifts (turns 2, 5 and 10), each applying every change cleanly", () => {
      expect([P0, P2, P3]).toEqual([2, 5, 10]);
      expect(new Set(THE_FOREMAN.scriptedEvents.map((e) => e.turn))).toEqual(new Set([P0, P2, P3]));
      const fired = scriptsOf(longRun());
      expect(fired.map((e) => e.turn)).toEqual([P0, P2, P3]);
      expect(fired[0].actions).toEqual([{ kind: "place", instanceId: "fm-e-core", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 }]);
      expect(fired[1].actions).toEqual([{ kind: "place", instanceId: "fm-w-core", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 }]);
      expect(fired[2].actions).toEqual([
        { kind: "remove", instanceId: "fm-w-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
        { kind: "remove", instanceId: "fm-e-pipe", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
        { kind: "place", instanceId: "fm-resonator", defId: "enemy_resonator", x: 2, y: 3, rotation: 0 },
        { kind: "place", instanceId: "fm-res-cannon", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 },
      ]);
    });

    it("never removes the Resonator: once bolted on in Phase 3 it stays for the rest of the fight", () => {
      const removed = THE_FOREMAN.scriptedEvents.flatMap((e) => (e.action.type === "remove_piece" ? [e.action.instanceId] : []));
      expect(removed).toEqual(["fm-w-pipe", "fm-e-pipe"]);
      expect(Math.max(...THE_FOREMAN.scriptedEvents.map((e) => e.turn))).toBe(P3);
      const log = longRun();
      expect(log.ticks).toBe(HORIZON);
      const ids = log.final.enemy.board.pieces.map((p) => p.instanceId);
      expect(ids).toContain("fm-resonator");
      expect(ids).toContain("fm-res-cannon");
    });

    it("bolts the Resonator honestly across BOTH wings: its two wing cells are exactly the two Shield-Switch lanes", () => {
      const log = longRun();
      const res = log.final.enemy.board.pieces.find((p) => p.instanceId === "fm-resonator")!;
      const def = PIECE_DEFS[res.defId];
      const cells = def.cells.map((c) => ({ kind: c.kind, x: res.x + c.dx, y: res.y + c.dy }));
      expect(cells.sort((a, b) => a.x - b.x)).toEqual([
        { kind: "conduit", x: 1, y: 3 },
        { kind: "resonator", x: 2, y: 3 },
        { kind: "conduit", x: 3, y: 3 },
      ]);
      // Each wing sits right under a Shield Switch's South branch and right over a wing cannon.
      const at = (x: number, y: number) =>
        log.final.enemy.board.pieces.find((p) =>
          PIECE_DEFS[p.defId].cells.some((c) => p.x + c.dx === x && p.y + c.dy === y),
        )?.defId;
      for (const x of [1, 3]) {
        expect(at(x, 2), `switch above wing x=${x}`).toBe("enemy_t_shield");
        expect(at(x, 4), `cannon below wing x=${x}`).toBe("enemy_cannon");
      }
      expect(at(2, 4)).toBe("enemy_cannon");
    });

    it("never rips out a loaded piece: everything the Foreman removes is empty when it pulls it", () => {
      const enc = { ...THE_FOREMAN, playerMaxHp: 999 };
      for (const [turn, ids] of [[P3, ["fm-w-pipe", "fm-e-pipe"]]] as const) {
        let s = freshState(enc);
        while (s.turn < turn - 1) s = stepTick(s, PIECE_DEFS, enc).nextState;
        // Step the last tick without scripts to see the very board the Foreman edits.
        const before = stepTick(s, PIECE_DEFS).nextState;
        for (const id of ids) {
          const piece = before.enemy.board.pieces.find((p) => p.instanceId === id)!;
          expect(piece, `${id} on turn ${turn}`).toBeDefined();
          expect(piece.cellStates.every((c) => c.orb === null), `${id} on turn ${turn}`).toBe(true);
        }
      }
    });

    it("telegraphs each phase on the Time Spine (+3) three turns ahead, and the spin-up from turn 1", () => {
      const enc = { ...THE_FOREMAN, playerMaxHp: 999 };
      const first = simulateAhead(freshState(enc), PIECE_DEFS, enc, 3);
      expect(first[0].events.find((e): e is ScriptEvent => e.type === "script_event")?.turn).toBe(P0);
      for (const turn of [P2, P3]) {
        // The shift sits in the `+3` slot (and not earlier) of the forecast made three turns out.
        let early = freshState(enc);
        while (early.turn < turn - 3) early = stepTick(early, PIECE_DEFS, enc).nextState;
        const ahead3 = simulateAhead(early, PIECE_DEFS, enc, 3);
        const isThisShift = (e: TickEvent) => e.type === "script_event" && e.turn === turn;
        expect(ahead3.slice(0, 2).some((r) => r.events.some(isThisShift)), `turn ${turn}`).toBe(false);
        expect(ahead3[2].events.some(isThisShift), `turn ${turn}`).toBe(true);
      }
    });

    it("every rival hit lands ON the beat (tick ≡ 0 mod 3) and every rival shield goes up between beats", () => {
      const log = longRun();
      for (const t of allTicks(log)) {
        if (rawRivalDamage(log, t) > 0) expect(onBeat(t), `rival hit on tick ${t}`).toBe(true);
        if (shieldOn(log, t, "enemy") > 0) expect(t % 3, `rival shield on tick ${t}`).toBe(2);
      }
      // From the West wing's first shot on, there is a rival hit on EVERY beat.
      for (let t = 9; t <= HORIZON; t += 3) expect(rawRivalDamage(log, t), `beat ${t}`).toBeGreaterThan(0);
    });

    it("Spin-Up: the East Shield Switch swings its Heavy orbs between a 3-hit and a 3-shield", () => {
      const log = play();
      expect([6, 7, 8, 9].map((t) => rawRivalDamage(log, t))).toEqual([3, 0, 0, 3]);
      expect(damageOn(log, 6, "enemy").map((e) => [e.x, e.raw])).toEqual([[3, 3]]);
      expect([6, 7, 8].map((t) => shieldOn(log, t, "enemy"))).toEqual([0, 0, 3]);
    });

    it("Phase 2: the West wing's own Heavy Core hits for 3 on the beats in between and raises 3-shields", () => {
      const log = play();
      expect(damageOn(log, 9, "enemy").map((e) => [e.x, e.raw])).toEqual([[1, 3]]);
      expect(shieldOn(log, 11, "enemy")).toBe(3);
      // Before the storm: 3 on every beat, the wings taking turns.
      expect([6, 9].map((t) => damageOn(log, t, "enemy").map((e) => e.x))).toEqual([[3], [1]]);
    });

    it("Phase 3: the permanent Resonance Storm echoes EVERY orb of BOTH wings into a centre-cannon shot", () => {
      const log = longRun();
      const resonant = resonantEchoes(log);
      // One echo per wing orb, every 3 ticks (East, West, East…), from the first orb after the bolt-on to the very end.
      expect(resonant.map((r) => r.tick)).toEqual([11, 14, 17, 20, 23, 26, 29, 32, 35, 38, 41, 44]);
      expect(resonant.every((r) => r.value === 3 && r.x === 2 && r.y === 3)).toBe(true);
      // Every echo becomes an ordinary hit from the centre cannon on the next tick, beside its wing's hit.
      for (const r of resonant) {
        const wing = (r.tick + 1) % 6 === 0 ? 3 : 1;
        const hits = damageOn(log, r.tick + 1, "enemy").map((e) => [e.x, e.raw]);
        expect(hits.sort((a, b) => a[0] - b[0]), `echo of tick ${r.tick}`).toEqual(
          [
            [wing, 3],
            [2, 3],
          ].sort((a, b) => a[0] - b[0]),
        );
      }
      // ZERO wasted wing: after the bolt-on, every single wing hit (West AND East) comes with its echo.
      const wingHits = allTicks(log).filter((t) => t >= 12).flatMap((t) => damageOn(log, t, "enemy").filter((e) => e.x !== 2).map((e) => ({ t, x: e.x })));
      expect(new Set(wingHits.map((h) => h.x))).toEqual(new Set([1, 3]));
      for (const { t } of wingHits) expect(damageOn(log, t, "enemy").some((e) => e.x === 2), `tick ${t}`).toBe(true);
      // The storm: 3 + 3 = 6 on EVERY beat — forever.
      const beats = allTicks(log).filter((t) => t >= 12 && onBeat(t));
      expect(beats.map((t) => rawRivalDamage(log, t))).toEqual(beats.map(() => 6));
    });

    it("wing hit and echo land on the SAME beat, so one shield on the beat blocks both", () => {
      const log = longRun();
      // A wing orb passes a Resonator wing on tick ≡ 2 (mod 3): the core echoes it on that same tick…
      for (const r of resonantEchoes(log)) expect(r.tick % 3, `echo on tick ${r.tick}`).toBe(2);
      // …and both reach their cannons together on the next beat, as a single volley.
      const guarded = play(greedy(GUARD_LANES.flat()));
      for (const t of allTicks(guarded).filter((t) => t >= 12 && onBeat(t))) {
        const hits = damageOn(guarded, t, "enemy");
        expect(hits, `tick ${t}`).toHaveLength(2);
        const blocked = hits.reduce((sum, e) => sum + e.blocked, 0);
        expect(blocked, `tick ${t}`).toBe(shieldOn(guarded, t, "player"));
        expect(hits.reduce((sum, e) => sum + e.hpLoss, 0), `tick ${t}`).toBe(6 - 3);
      }
    });

    it("Phase 3 echoes read as plain damage in the ordinary forecast", () => {
      let s = freshState();
      while (s.turn < P3) s = stepTick(s, PIECE_DEFS, THE_FOREMAN).nextState;
      const ahead = simulateAhead(s, PIECE_DEFS, THE_FOREMAN, 3);
      const forecast = ahead.flatMap((r) =>
        r.events.filter((e) => e.type === "damage" && e.sourceSide === "enemy" && e.x === 2 && e.y === 4),
      );
      expect(forecast.length).toBeGreaterThanOrEqual(1);
    });

    it("the storm's 6-volleys are blockable: a seed shield on the beat cuts them to 1–3", () => {
      const raced = play(greedy(PURE_RACE));
      const walled = play(greedy(STATIC_BULWARK_LANES.flat()));
      const guarded = play(greedy(GUARD_LANES.flat()));
      const hpLoss = (log: RunLog, t: number) => damageOn(log, t, "enemy").reduce((sum, e) => sum + e.hpLoss, 0);
      for (const t of [12, 15]) {
        expect(hpLoss(raced, t), `race, tick ${t}`).toBe(6);
        expect(hpLoss(walled, t), `bulwark, tick ${t}`).toBeLessThanOrEqual(1);
        expect(hpLoss(guarded, t), `split guard, tick ${t}`).toBeLessThanOrEqual(3);
      }
      for (const log of [walled, guarded]) {
        for (const t of allTicks(log).filter((t) => t >= 12 && onBeat(t))) expect(hpLoss(log, t), `tick ${t}`).toBeLessThanOrEqual(3);
      }
    });
  });

  describe("losing lines", () => {
    it("passive play loses hard, on tick 18 (3 + 3 + 6 + 6 + 6 = 24)", () => {
      const log = play();
      expect(log.outcome).toBe("defeat");
      expect(log.enemyHp).toBe(THE_FOREMAN.enemyMaxHp);
      expect(log.ticks).toBe(18);
      expect([6, 9, 12, 15, 18].map((t) => rawRivalDamage(log, t))).toEqual([3, 3, 6, 6, 6]);
    });

    const RUSHES: Record<string, Act[]> = {
      "West Heavy → Rail Cannon": [place("c", "rail_cannon", 1, 3)],
      "West Heavy → Boost Cannon": [place("c", "boost_cannon", 1, 3)],
      "East Heavy → Rail Cannon": [place("c", "rail_cannon", 3, 3)],
      "East Heavy → Boost Cannon": [place("c", "boost_cannon", 3, 3)],
      "West Heavy → Boost Cannon + East Heavy → Rail Cannon": [place("a", "boost_cannon", 1, 3), place("b", "rail_cannon", 3, 3)],
      "West Heavy → Rail Cannon + East Heavy → Boost Cannon": [place("a", "rail_cannon", 1, 3), place("b", "boost_cannon", 3, 3)],
    };

    it.each(Object.keys(RUSHES))("a naive cannon-on-a-seed rush (%s) loses hard in every build order", (name) => {
      for (const order of permutations(RUSHES[name])) {
        const log = play(greedy(order));
        expect(log.outcome, labelsOf(order)).toBe("defeat");
        expect(log.enemyHp, labelsOf(order)).toBeGreaterThanOrEqual(15);
      }
    });

    it("even a fully boosted single lane (Seed → +2 → Boost Elbow → Boost Cannon = 9) loses in every order, on either seed", () => {
      const lanes = [
        [place("b", "booster_coil", 1, 3), place("be", "boost_elbow", 1, 2, 0, false), place("bc", "boost_cannon", 2, 1, 1)],
        [place("b", "booster_coil", 3, 3), place("be", "boost_elbow", 3, 2, 0, true), place("bc", "boost_cannon", 2, 1, 3)],
      ];
      for (const lane of lanes) {
        for (const order of permutations(lane)) {
          const log = play(greedy(order));
          expect(log.outcome, labelsOf(order)).toBe("defeat");
          expect(log.enemyHp, labelsOf(order)).toBeGreaterThanOrEqual(15);
        }
      }
    });

    it("the hammer build WITHOUT the clutch flip loses — the storm kills it on tick 18", () => {
      const log = play(HAMMER_BUILD);
      expect(log.outcome).toBe("defeat");
      expect(log.ticks).toBe(18);
      expect(log.enemyHp).toBeGreaterThan(0);
    });

    it("the splitter burst without its East bulwark loses", () => {
      const noBulwark = greedy(BURST_LANES[0]);
      expect(play(noBulwark).outcome).toBe("defeat");
      expect(play(greedy([...BURST_LANES[0], ...BURST_LANES[1].slice(0, 2)])).outcome).toBe("defeat");
    });

    it("the pure-offense race (Hammer + East Heavy rail, zero shields) loses in every build order, tightly", () => {
      const fastest = play(greedy(PURE_RACE));
      expect(fastest.outcome).toBe("defeat");
      expect(fastest.ticks).toBe(18);
      // A genuine race: the Foreman survives by a tight margin, not by a mile.
      expect(fastest.enemyHp).toBeGreaterThan(0);
      expect(fastest.enemyHp).toBeLessThanOrEqual(10);
      for (const order of permutations(PURE_RACE)) {
        expect(play(greedy(order)).outcome, labelsOf(order)).toBe("defeat");
      }
    });

    it("MUST LOSE — Astra's 0-shield allocation (West Heavy → Boost Cannon, East Heavy → Booster → Boost Elbow → Rail)", () => {
      const log = play(
        greedy([
          place("hammer", "boost_cannon", 1, 3),
          place("coil", "booster_coil", 3, 3),
          place("bend", "boost_elbow", 3, 2),
          place("cannon", "rail_cannon", 4, 1, 1),
        ]),
      );
      expect(log.outcome).toBe("defeat");
      expect(log.playerHp).toBe(0);
      expect(log.enemyHp).toBeGreaterThan(0);
    });

    it("MUST LOSE — every 0-shield allocation of the boost parts between the two Heavy Cores, in every build order", () => {
      expect(ZERO_SHIELD_ALLOCATIONS).toHaveLength(16);
      let closest = Infinity;
      let runs = 0;
      for (const { name, acts, prefix } of ZERO_SHIELD_ALLOCATIONS) {
        for (const plan of distinctSchedules(acts, prefix)) {
          const log = play(plan);
          runs++;
          const shields = allTicks(log).reduce((sum, t) => sum + shieldOn(log, t, "player"), 0);
          expect(shields, name).toBe(0);
          expect(log.outcome, `${name} ${JSON.stringify(plan)}`).toBe("defeat");
          // With no shield on the beat, every one of them eats the full 3 + 3 + 6 + 6 + 6 = 24 by tick 18.
          expect(log.ticks, name).toBe(18);
          expect(log.enemyHp, name).toBeGreaterThan(0);
          closest = Math.min(closest, log.enemyHp);
        }
      }
      expect(runs).toBeGreaterThanOrEqual(150);
      // The best of them (12 on every beat = 60 by tick 18) is a genuine race lost inside the storm.
      expect(closest).toBe(10);
    }, 60_000);

    it("MUST LOSE — Astra's rotating shared Boost Cannon 0-shield race deals 63 by tick 18 and loses with Foreman at 7 HP", () => {
      const plan: Plan = {
        1: [move("west", 0, 2, 1), place("coil", "booster_coil", 1, 2, 1)],
        2: [rotate("east", 3), place("bend", "boost_elbow", 2, 3, 2, true)],
        3: [place("hammer", "boost_cannon", 2, 2, 1)],
        6: [rotate("hammer", 3)], // E → N
        8: [rotate("hammer", 1)], // N → E
        9: [rotate("hammer", 3)], // E → N
        11: [rotate("hammer", 1)], // N → E
        12: [rotate("hammer", 3)], // E → N
        14: [rotate("hammer", 1)], // N → E
        15: [rotate("hammer", 3)], // E → N
        17: [rotate("hammer", 1)], // N → E
        18: [rotate("hammer", 3)], // E → N
      };
      const log = play(plan);
      const shields = allTicks(log).reduce((sum, t) => sum + shieldOn(log, t, "player"), 0);
      const rawDealt = allTicks(log).reduce((sum, t) => sum + damageOn(log, t, "player").reduce((s, e) => s + e.raw, 0), 0);
      expect(shields).toBe(0);
      expect(rawDealt).toBe(63);
      expect(log.outcome).toBe("defeat");
      expect(log.ticks).toBe(18);
      expect(log.playerHp).toBe(0);
      expect(log.enemyHp).toBe(7);
    });

    it("MUST LOSE — Astra's Turn-7 pre-storm flip skip (blocks ONLY tick 6, 0 storm shields) deals 67 by tick 21 and loses with Foreman at 3 HP", () => {
      const plan: Plan = {
        1: [place("coil", "booster_coil", 1, 3), place("bend", "boost_elbow", 3, 3, 0, true)],
        2: [place("hammer", "boost_cannon", 1, 2)],
        3: [place("clamp", "aegis_clamp", 2, 2, 3), place("cannon", "rail_cannon", 4, 2, 1)],
        7: [flip("bend")],
      };
      const log = play(plan);
      const stormShields = allTicks(log)
        .filter((t) => t >= 12)
        .reduce((sum, t) => sum + shieldOn(log, t, "player"), 0);
      expect(shieldOn(log, 6, "player")).toBe(5);
      expect(stormShields).toBe(0);
      expect(THE_FOREMAN.enemyMaxHp - log.enemyHp).toBe(67);
      expect(log.outcome).toBe("defeat");
      expect(log.ticks).toBe(21);
      expect(log.playerHp).toBe(0);
      expect(log.enemyHp).toBe(3);
    });

    it("MUST LOSE — Heavy Core reseat spam (pull & re-place every odd turn) never fires the core at all", () => {
      const log = play(RESEAT_SPAM);
      expect(log.outcome).toBe("defeat");
      expect(log.enemyHp).toBeGreaterThanOrEqual(15);
      // Every reseat restarts the full 3-tick warm-up, so a core reseated every 2 turns stops firing.
      const eastShots = allTicks(log).filter(
        (t) => t >= 5 && log.events[t].some((e) => e.type === "produce" && e.side === "player" && e.x === 3 && e.y === 4),
      );
      expect(eastShots).toEqual([]);
      // Reseating is strictly worse than leaving the same core alone.
      expect(log.enemyHp).toBeGreaterThan(play(greedy(PURE_RACE)).enemyHp);
    });

    it("a flip has to come before the storm's killing beat: the hammer is dead on tick 18 without one", () => {
      const log = play(HAMMER_BUILD);
      expect(log.ticks).toBe(18);
      // There is no turn 19 to flip on: the unflipped hammer never sees it.
      expect(play(withFlip(19)).outcome).toBe("defeat");
    });
  });

  describe("winning lines (human-forgiving: every lane order, every one-turn hesitation)", () => {
    it("Line 1 — Split Guard machine: wins on tick 25 at 9 HP, its 3-shield landing on every storm beat", () => {
      const log = play(greedy(GUARD_LANES.flat()));
      expectCleanWin(log);
      expect(log.ticks).toBe(25);
      expect(log.playerHp).toBe(9);
      const storm = allTicks(log).filter((t) => t >= 12 && rawRivalDamage(log, t) >= 5);
      expect(storm.length).toBeGreaterThanOrEqual(4);
      for (const t of storm) expect(shieldOn(log, t, "player"), `tick ${t}`).toBe(3);
    });

    it("Line 2 — hammer + ONE clutch Boost Elbow flip (1M) as the Spine telegraphs the Resonator wins on tick 33 at 13 HP", () => {
      // Replay the build up to the telegraph turn to inspect the flip itself.
      let s = freshState();
      const ids = seedIds();
      while (s.turn < FLIP_TURN) {
        s = applyActs(s, HAMMER_BUILD[s.turn] ?? [], ids);
        s = stepTick(s, PIECE_DEFS, THE_FOREMAN).nextState;
      }
      const check = canFlipPiece(s, PIECE_DEFS, ids.get("bend")!);
      expect(check.ok && check.cost).toBe(1);
      const flipped = applyActs(s, [flip("bend")], ids);
      expect(flipped.player.mana).toBe(s.player.mana - 1);

      const log = play(withFlip(FLIP_TURN));
      expectCleanWin(log);
      expect(log.ticks).toBe(33);
      expect(log.playerHp).toBe(13);
      expect(Math.max(...log.editTurns)).toBe(FLIP_TURN);
      // After the flip, East Heavy orbs land as 5-shields right on every storm beat.
      const storm = allTicks(log).filter((t) => t >= 12 && rawRivalDamage(log, t) >= 5);
      expect(storm.length).toBeGreaterThanOrEqual(5);
      for (const t of storm) expect(shieldOn(log, t, "player"), `tick ${t}`).toBe(5);
    });

    it("Line 2 — the flip has a wide window: any flip on turns 4–12 wins comfortably, a desperate one up to turn 18 still survives", () => {
      const run = (turn: number) => {
        const log = play(withFlip(turn));
        return `${log.outcome}@${log.ticks}:${log.playerHp}`;
      };
      expect([4, 5, 6].map(run)).toEqual(Array(3).fill("victory@33:16"));
      expect([7, 8, 9].map(run)).toEqual(Array(3).fill("victory@33:13"));
      expect([10, 11, 12].map(run)).toEqual(Array(3).fill("victory@30:11"));
      expect([13, 14, 15].map(run)).toEqual(Array(3).fill("victory@27:7"));
      expect([16, 17, 18].map(run)).toEqual(Array(3).fill("victory@27:2"));
    });

    it("Line 3 — splitter burst (5 → 3/3 into one shared shield pool) + East bulwark wins on tick 31 at 17 HP", () => {
      const log = play(greedy(BURST_LANES.flat()));
      expectCleanWin(log);
      expect(log.ticks).toBe(31);
      expect(log.playerHp).toBe(17);
      // Both split halves land together as one volley.
      const volleys = allTicks(log).filter((t) => damageOn(log, t, "player").length === 2);
      expect(volleys.length).toBeGreaterThanOrEqual(5);
    });

    it("Bonus — the hammer with a STATIC East bulwark (no flip at all) also wins: tick 33 at 16 HP", () => {
      const log = play(greedy(STATIC_BULWARK_LANES.flat()));
      expectCleanWin(log);
      expect(log.ticks).toBe(33);
      expect(log.playerHp).toBe(16);
    });

    const FORGIVING: Array<[string, Act[][], (plan: Plan) => Plan]> = [
      ["Split Guard machine", GUARD_LANES, (p) => p],
      ["hammer + clutch flip on turn 7", HAMMER_LANES, (p) => withFlip(FLIP_TURN, p)],
      ["splitter burst + bulwark", BURST_LANES, (p) => p],
    ];

    it.each(FORGIVING)("%s wins cleanly in EVERY natural build order and with ANY one-turn hesitation", (_, lanes, finish) => {
      const schedules = humanSchedules(lanes);
      expect(schedules.length).toBeGreaterThanOrEqual(30);
      for (const { name, plan } of schedules) {
        const log = play(finish(plan));
        expect(log.outcome, name).toBe("victory");
        expect(log.ticks, name).toBeGreaterThanOrEqual(20);
        expect(log.ticks, name).toBeLessThanOrEqual(36);
        expect(log.playerHp, name).toBeGreaterThanOrEqual(3);
        expect(log.playerHp, name).toBeLessThanOrEqual(17);
      }
    });

    it("the three lines are genuinely distinct machines", () => {
      const defsOf = (lanes: Act[][]) => new Set(lanes.flat().flatMap((a) => (a.op === "place" ? [a.defId] : [])));
      const guard = defsOf(GUARD_LANES);
      const hammer = defsOf(HAMMER_LANES);
      const burst = defsOf(BURST_LANES);
      expect(guard.has("split_guard")).toBe(true);
      expect(hammer.has("split_guard") || burst.has("split_guard")).toBe(false);
      expect(burst.has("splitter_wedge")).toBe(true);
      expect(guard.has("splitter_wedge") || hammer.has("splitter_wedge")).toBe(false);
      expect(hammer.has("aegis_clamp") && burst.has("aegis_clamp")).toBe(true);
      // Only the hammer needs a live edit once built.
      expect(play(withFlip(FLIP_TURN)).editTurns).toContain(FLIP_TURN);
      expect(Math.max(...play(greedy(GUARD_LANES.flat())).editTurns)).toBeLessThan(FLIP_TURN);
      expect(Math.max(...play(greedy(BURST_LANES.flat())).editTurns)).toBeLessThan(FLIP_TURN);
    });
  });
});
