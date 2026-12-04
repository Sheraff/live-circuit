import { describe, expect, it } from "vitest";
import { canFlipPiece, flipPiece, placePiece, removePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { THE_FOREMAN, THE_FOREMAN_PHASE_2_TURN, THE_FOREMAN_PHASE_3_TURN } from "./l10_the_foreman";

/** Generous horizon: every line here is decided by tick 36. */
const HORIZON = 45;
const P2 = THE_FOREMAN_PHASE_2_TURN;
const P3 = THE_FOREMAN_PHASE_3_TURN;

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
  "twin_bus",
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
    } else {
      res = removePiece(s, PIECE_DEFS, ids.get(a.label) ?? a.label);
    }
    if (!res.ok) throw new Error(`Turn ${s.turn}: ${a.op} "${a.label}" refused: ${res.reason}`);
    s = res.state;
  }
  return s;
}

function play(plan: Plan = {}): RunLog {
  let s = freshState();
  const ids = new Map<string, string>();
  const events: TickEvent[][] = [[]];
  const editTurns: number[] = [];
  let ticks = 0;
  while (s.outcome === "ongoing" && ticks < HORIZON) {
    const acts = plan[s.turn] ?? [];
    if (acts.length > 0) editTurns.push(s.turn);
    s = applyActs(s, acts, ids);
    const r = stepTick(s, PIECE_DEFS, THE_FOREMAN);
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

/** Greedy build order: places pieces in order, as many per turn as the mana cap allows. */
function greedy(order: Act[]): Plan {
  const plan: Plan = {};
  let turn = 1;
  let mana = THE_FOREMAN.playerMaxMana;
  for (const a of order) {
    const cost = a.op === "place" ? PIECE_DEFS[a.defId].cost : a.op === "flip" ? 1 : 0;
    if (cost > mana) {
      turn++;
      mana = THE_FOREMAN.playerMaxMana;
    }
    (plan[turn] ??= []).push(a);
    mana -= cost;
  }
  return plan;
}

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

const labelsOf = (order: Act[]) => order.map((a) => a.label).join(",");

// ---------------------------------------------------------------------------
// The intended machines (player board, flows North, y=0 = front row)
// ---------------------------------------------------------------------------

/**
 * Line 1 — ROBUST STATIC: Heavy → Booster (5) → Split Guard (3 shield, 3 on) → Boost Cannon (5),
 * plus Twin Bus → Boost Elbow (4) → Rail Cannon. Fully built on turn 5, never touched again.
 * (Twin Bus lands on turn 4 so it has warmed up — first orb on tick 6 — when its elbow arrives.)
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .   B-DMG  ███   ███    .     .
 *   y=1    .   B-DMG   .     .     .     .
 *   y=2    .   S-GRD S-GRD   .    DMG    .
 *   y=3    .    +2     .   B-ELB B-ELB   .
 *   y=4    .    HVY    .    BUS   BUS    .
 */
const ROBUST: Plan = {
  1: [place("guard", "split_guard", 1, 2)],
  2: [place("hammer", "boost_cannon", 1, 1)],
  3: [place("coil", "booster_coil", 1, 3), place("heavy", "heavy_core", 1, 4)],
  4: [place("cannon", "rail_cannon", 4, 2), place("bus", "twin_bus", 3, 4)],
  5: [place("bend", "boost_elbow", 3, 3)],
};

/**
 * Line 2 — HAMMER + CLUTCH FLIP: Heavy → Booster → Boost Cannon (7) and Twin Bus → Boost Elbow →
 * Rail Cannon (4), with an Aegis Clamp parked on the elbow's mirror side. One live `F` on the
 * Boost Elbow — ideally the moment the Time Spine telegraphs Phase 3 (turn 7) — swings the Twin
 * Bus lane into the clamp (4-shield on the 6-beats).
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .    ███   ███    .     .
 *   y=1    .   B-DMG   .     .     .     .
 *   y=2    .   B-DMG  SHD    .    DMG    .        unflipped: B-ELB (3,3) → (4,3) ↑ DMG (4,2)
 *   y=3    .    +2   (↑)   B-ELB B-ELB   .        flipped:   B-ELB (3,3) → (2,3) ↑ SHD (2,2)
 *   y=4    .    HVY    .    BUS   BUS    .
 */
const HAMMER_BUILD: Plan = {
  1: [place("coil", "booster_coil", 1, 3), place("heavy", "heavy_core", 1, 4)],
  2: [place("hammer", "boost_cannon", 1, 2)],
  3: [place("cannon", "rail_cannon", 4, 2), place("bus", "twin_bus", 3, 4)],
  4: [place("bend", "boost_elbow", 3, 3), place("clamp", "aegis_clamp", 2, 2)],
};
/** The same machine built hammer-first (Heavy Core only on turn 4): a turn too slow — it loses whatever the flip turn. */
const SLOW_HAMMER_BUILD: Plan = {
  1: [place("hammer", "boost_cannon", 1, 2)],
  2: [place("coil", "booster_coil", 1, 3), place("cannon", "rail_cannon", 4, 2)],
  3: [place("bend", "boost_elbow", 3, 3), place("bus", "twin_bus", 3, 4)],
  4: [place("heavy", "heavy_core", 1, 4), place("clamp", "aegis_clamp", 2, 2)],
};
const flipOn = (build: Plan, turn: number): Plan => ({ ...build, [turn]: [...(build[turn] ?? []), flip("bend")] });
const withFlip = (turn: number): Plan => flipOn(HAMMER_BUILD, turn);

/**
 * Line 3 — SPLITTER BURST + BULWARK: Heavy → Booster (5) → Splitter 3/3 → Elbow → Rail Cannon (3)
 * & Boost Cannon (5) on the same tick (one shared rival shield pool), plus a static Twin Bus →
 * Boost Elbow → Aegis Clamp (4-shield) wing.
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .    ███   ███    .     .
 *   y=1    .    DMG    .     .     .     .
 *   y=2    .    ELB   SPL  B-DMG B-DMG  SHD
 *   y=3    .     .    +2     .   B-ELB B-ELB
 *   y=4    .     .    HVY    .    BUS   BUS
 */
const BURST: Plan = {
  1: [place("split", "splitter_wedge", 2, 2), place("elbow", "elbow_pipe", 1, 2, 3)],
  2: [place("hammer", "boost_cannon", 3, 2, 1)],
  3: [place("heavy", "heavy_core", 2, 4), place("bus", "twin_bus", 4, 4)],
  4: [place("cannon", "rail_cannon", 1, 1), place("coil", "booster_coil", 2, 3)],
  5: [place("clamp", "aegis_clamp", 5, 2), place("bend", "boost_elbow", 4, 3)],
};

/**
 * Astra's pure-offense race (zero shields): Heavy → Booster → Boost Cannon (7) and Twin Bus →
 * Boost Elbow → Rail Cannon (4), the fastest build order of the two lanes. Before the retune it
 * won on tick 18 at 6 HP.
 */
const PURE_RACE_ORDER: Act[] = [
  place("coil", "booster_coil", 1, 3),
  place("heavy", "heavy_core", 1, 4),
  place("hammer", "boost_cannon", 1, 2),
  place("cannon", "rail_cannon", 4, 2),
  place("bend", "boost_elbow", 3, 3),
  place("bus", "twin_bus", 3, 4),
];

/**
 * Astra's Twin Bus reseat spam: the pure race's Twin Bus is pulled and immediately re-placed on
 * every odd turn (T5, T7, … T29), hoping to restart it on a fresh countdown each time. With the
 * old `initialCountdown: 1` that turned a cadence-3 producer into a cadence-2 machine gun.
 */
const RESEAT_SPAM: Plan = {
  1: [place("coil", "booster_coil", 1, 3), place("heavy", "heavy_core", 1, 4)],
  2: [place("hammer", "boost_cannon", 1, 2)],
  3: [place("bend", "boost_elbow", 3, 3), place("bus", "twin_bus", 3, 4)],
  4: [place("cannon", "rail_cannon", 4, 2)],
};
for (let t = 5; t <= 29; t += 2) RESEAT_SPAM[t] = [remove("bus"), place("bus", "twin_bus", 3, 4)];

/**
 * Astra's 0-shield allocation (GPT-6.2 playtest): Heavy → Boost Cannon (5) on the West edge and
 * Twin Bus → Booster Coil → Boost Elbow → Rail Cannon (6) on the East edge — 11 every 3 ticks on
 * ticks 8, 11, 14, 17, 20. At 56 HP it squeaked a 0–0 tie-win on tick 20.
 */
const ASTRA_ZERO_SHIELD: Plan = {
  1: [place("heavy", "heavy_core", 0, 4), place("coil", "booster_coil", 4, 3)],
  2: [place("bus", "twin_bus", 4, 4), place("bend", "boost_elbow", 4, 2)],
  3: [place("hammer", "boost_cannon", 0, 3)],
  4: [place("cannon", "rail_cannon", 5, 1)],
};

/**
 * One zero-shield lane running North from `(x0, 4)`: core → [Booster Coil] → [Boost Elbow, which
 * shifts the lane one column East] → cannon.
 */
function zeroShieldLane(core: string, x0: number, coil: boolean, bend: boolean, cannon: string, tag: string): Act[] {
  const acts = [place(`${tag}-core`, core, x0, 4)];
  let x = x0;
  let y = 3;
  if (coil) acts.push(place(`${tag}-coil`, "booster_coil", x, y--));
  if (bend) acts.push(place(`${tag}-bend`, "boost_elbow", x++, y--));
  acts.push(place(`${tag}-gun`, cannon, x, y));
  return acts;
}

/**
 * Every zero-shield allocation of the same 6 parts across the two cores: Booster Coil, Boost Elbow
 * and Boost Cannon each go to the Heavy Core or the Twin Bus lane (Rail Cannon takes the other
 * lane), and the Heavy Core sits on the West or East edge — 16 machines, Astra's among them.
 */
const ZERO_SHIELD_ALLOCATIONS: { name: string; acts: Act[] }[] = [];
for (const coilOnHeavy of [true, false])
  for (const bendOnHeavy of [true, false])
    for (const hammerOnHeavy of [true, false])
      for (const heavyWest of [true, false]) {
        const [hx, bx] = heavyWest ? [0, 4] : [4, 0];
        const [hGun, bGun] = hammerOnHeavy ? ["boost_cannon", "rail_cannon"] : ["rail_cannon", "boost_cannon"];
        ZERO_SHIELD_ALLOCATIONS.push({
          name: `coil→${coilOnHeavy ? "Heavy" : "Bus"} bend→${bendOnHeavy ? "Heavy" : "Bus"} hammer→${hammerOnHeavy ? "Heavy" : "Bus"} Heavy ${heavyWest ? "West" : "East"}`,
          acts: [
            ...zeroShieldLane("heavy_core", hx, coilOnHeavy, bendOnHeavy, hGun, "h"),
            ...zeroShieldLane("twin_bus", bx, !coilOnHeavy, !bendOnHeavy, bGun, "b"),
          ],
        });
      }

/** Every distinct greedy build schedule of `acts` (permutations that land the same parts on the same turns collapse). */
function distinctSchedules(acts: Act[]): Plan[] {
  const seen = new Map<string, Plan>();
  for (const order of permutations(acts)) {
    const plan = greedy(order);
    const key = Object.entries(plan)
      .map(([turn, as]) => `${turn}:${as.map((a) => a.label).sort().join("+")}`)
      .join("|");
    if (!seen.has(key)) seen.set(key, plan);
  }
  return [...seen.values()];
}

function expectCleanWin(log: RunLog) {
  expect(log.outcome).toBe("victory");
  expect(log.enemyHp).toBe(0);
  expect(log.ticks).toBeGreaterThanOrEqual(22);
  expect(log.ticks).toBeLessThanOrEqual(34);
  expect(log.playerHp).toBeGreaterThanOrEqual(2);
  expect(log.playerHp).toBeLessThanOrEqual(10);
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
    expect([THE_FOREMAN.boardWidth, THE_FOREMAN.boardHeight]).toEqual([6, 5]);
  });

  describe("legality", () => {
    it("builds both boards: an empty player board framed by two front-centre pylons", () => {
      const s = freshState();
      expect(s.player.board.pieces).toEqual([]);
      expect(s.player.board.blockedCells).toEqual([
        { x: 2, y: 0 },
        { x: 3, y: 0 },
      ]);
      expect(s.enemy.board.pieces).toHaveLength(THE_FOREMAN.enemyInitialPieces.length);
      expect(s.player.mana).toBe(4);
    });

    it("offers a curated 12-card Bin of Arc 1 parts only, introducing Twin Bus, Boost Elbow & Split Guard", () => {
      const bin = THE_FOREMAN.playerTrayDefIds;
      expect(bin).toHaveLength(12);
      expect(new Set(bin).size).toBe(12);
      for (const id of bin) {
        expect(ARC1_KIT.has(id), id).toBe(true);
        expect(PIECE_DEFS[id].owner).not.toBe("enemy");
      }
      for (const part of [
        "twin_bus",
        "boost_elbow",
        "split_guard",
        "heavy_core",
        "boost_cannon",
        "t_regulator",
        "booster_coil",
        "splitter_wedge",
        "alternator_gate",
        "elbow_pipe",
        "rail_cannon",
        "aegis_clamp",
      ]) {
        expect(bin).toContain(part);
      }
      // The rival-only spectacle never reaches the player's hands.
      expect(bin).not.toContain("resonator");
      expect(bin).not.toContain("overclock_arm");
    });

    it("Twin Bus warms up like any core: its first orb lands on its third tick (initialCountdown = cadence = 3)", () => {
      const producer = PIECE_DEFS.twin_bus.cells.find((c) => c.kind === "producer")!.producer!;
      expect(producer.initialCountdown).toBe(producer.cadence);
      expect(producer.cadence).toBe(3);
      const s = freshState();
      const item = s.tray.find((t) => t.defId === "twin_bus")!;
      const res = placePiece(s, PIECE_DEFS, item.trayId, 3, 4, 0);
      if (!res.ok) throw new Error(res.reason);
      let state = res.state;
      const fired: boolean[] = [];
      for (let i = 0; i < 3; i++) {
        const r = stepTick(state, PIECE_DEFS, THE_FOREMAN);
        fired.push(r.events.some((e) => e.type === "produce" && e.side === "player" && e.x === 3 && e.y === 4));
        state = r.nextState;
      }
      expect(fired).toEqual([false, false, true]);
    });

    it("builds the Foreman strictly from real rivalTwin hardware (the player's module, rotated 180°)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = new Set([
        ...THE_FOREMAN.enemyInitialPieces.map((p) => p.defId),
        ...THE_FOREMAN.scriptedEvents.flatMap((e) => (e.action.type === "place_piece" ? [e.action.piece.defId] : [])),
      ]);
      expect(used).toContain("enemy_resonator");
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
      expect(rawRivalDamage(log, 4)).toBe(2);
    });
  });

  describe("the three phases", () => {
    const scriptsOf = (log: RunLog) =>
      log.events.flatMap((evs) => evs.filter((e): e is ScriptEvent => e.type === "script_event"));

    it("has exactly two scripted shifts (turns 7 and 10), each applying every change cleanly", () => {
      expect([P2, P3]).toEqual([7, 10]);
      expect(new Set(THE_FOREMAN.scriptedEvents.map((e) => e.turn))).toEqual(new Set([P2, P3]));
      const fired = scriptsOf(play());
      expect(fired.map((e) => e.turn)).toEqual([P2, P3]);
      expect(fired[0].actions).toEqual([
        { kind: "remove", instanceId: "fm-e-feed", defId: "enemy_conduit", x: 3, y: 1, rotation: 0 },
        { kind: "place", instanceId: "fm-e-boost", defId: "enemy_adder", x: 3, y: 1, rotation: 0 },
      ]);
      expect(fired[1].actions).toEqual([
        { kind: "remove", instanceId: "fm-w-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
        { kind: "remove", instanceId: "fm-e-pipe", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
        { kind: "place", instanceId: "fm-resonator", defId: "enemy_resonator", x: 2, y: 3, rotation: 0 },
        { kind: "place", instanceId: "fm-res-cannon", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 },
      ]);
    });

    it("never rips out a loaded pipe: every removed piece is empty when the Foreman pulls it", () => {
      for (const [turn, ids] of [
        [P2, ["fm-e-feed"]],
        [P3, ["fm-w-pipe", "fm-e-pipe"]],
      ] as const) {
        let s = freshState();
        while (s.turn < turn - 1) s = stepTick(s, PIECE_DEFS, THE_FOREMAN).nextState;
        // Step the last tick without scripts to see the very board the Foreman edits.
        const before = stepTick(s, PIECE_DEFS).nextState;
        for (const id of ids) {
          const piece = before.enemy.board.pieces.find((p) => p.instanceId === id)!;
          expect(piece.cellStates.every((c) => c.orb === null), `${id} on turn ${turn}`).toBe(true);
        }
      }
    });

    it("telegraphs each shift on the Time Spine (+3) three turns ahead", () => {
      for (const turn of [P2, P3]) {
        // The shift sits in the `+3` slot (and not earlier) of the forecast made three turns out.
        let early = freshState();
        while (early.turn < turn - 3) early = stepTick(early, PIECE_DEFS, THE_FOREMAN).nextState;
        const ahead3 = simulateAhead(early, PIECE_DEFS, THE_FOREMAN, 3);
        expect(ahead3.slice(0, 2).some((r) => r.events.some((e) => e.type === "script_event"))).toBe(false);
        const shift = ahead3[2].events.find((e): e is ScriptEvent => e.type === "script_event");
        expect(shift?.turn).toBe(turn);
      }
    });

    it("Phase 1: West Shield Switch and East Split Guard trade 2-hits and 2-shields in rhythm", () => {
      const log = play();
      expect([4, 5].map((t) => rawRivalDamage(log, t))).toEqual([2, 2]);
      expect([4, 5].map((t) => shieldOn(log, t, "enemy"))).toEqual([2, 2]);
      expect(rawRivalDamage(log, 6)).toBe(0);
    });

    it("Phase 2: the boosted East wing raises a 3-shield and hits for 3", () => {
      const log = play();
      expect(shieldOn(log, 10, "enemy")).toBeGreaterThanOrEqual(3);
      expect(damageOn(log, 11, "enemy").map((e) => e.raw)).toContain(3);
    });

    it("Phase 3: the Resonator really fires, copying wing orbs into extra centre-cannon shots", () => {
      const log = play();
      const resonant = log.events.flatMap((evs, tick) =>
        evs
          .filter((e): e is ProduceEvent => e.type === "produce" && e.source === "resonator")
          .map((e) => ({ tick, value: e.value, x: e.x, y: e.y })),
      );
      expect(resonant.length).toBeGreaterThanOrEqual(3);
      expect(resonant.every((r) => r.tick >= P3 && r.x === 2 && r.y === 3)).toBe(true);
      // Single-wing echoes (East 3, West 2) and a double-wing echo worth the sum (3 + 2 = 5).
      const values = new Set(resonant.map((r) => r.value));
      expect(values).toContain(3);
      expect(values).toContain(2);
      expect(values).toContain(5);
      // Every echo becomes an ordinary hit from the centre cannon on the next tick.
      for (const r of resonant) {
        if (r.tick + 1 > log.ticks) continue;
        const shot = damageOn(log, r.tick + 1, "enemy").filter((e) => e.x === 2 && e.y === 4);
        expect(shot.map((e) => e.raw), `echo of tick ${r.tick}`).toEqual([r.value]);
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
  });

  describe("losing lines", () => {
    it("passive play loses hard", () => {
      const log = play();
      expect(log.outcome).toBe("defeat");
      expect(log.enemyHp).toBe(THE_FOREMAN.enemyMaxHp);
      expect(log.ticks).toBeLessThanOrEqual(22);
    });

    const RUSHES: Record<string, Act[]> = {
      "Heavy Core → Rail Cannon": [place("h", "heavy_core", 1, 1), place("c", "rail_cannon", 1, 0)],
      "Heavy Core → Boost Cannon": [place("h", "heavy_core", 1, 2), place("bc", "boost_cannon", 1, 1)],
      "Twin Bus → Boost Cannon": [place("tb", "twin_bus", 1, 2), place("bc", "boost_cannon", 1, 1)],
      "Twin Bus → Rail Cannon": [place("tb", "twin_bus", 1, 1), place("c", "rail_cannon", 1, 0)],
    };

    it.each(Object.keys(RUSHES))("a naive 2-piece rush (%s) loses hard in every build order", (name) => {
      for (const order of permutations(RUSHES[name])) {
        const log = play(greedy(order));
        expect(log.outcome, labelsOf(order)).toBe("defeat");
        expect(log.enemyHp, labelsOf(order)).toBeGreaterThanOrEqual(15);
      }
    });

    it("even a fully boosted single lane (Heavy → +2 → Boost Elbow → Boost Cannon = 9) loses in every order", () => {
      const lane = [
        place("h", "heavy_core", 4, 4),
        place("b", "booster_coil", 4, 3),
        place("be", "boost_elbow", 4, 2),
        place("bc", "boost_cannon", 5, 1),
      ];
      for (const order of permutations(lane)) expect(play(greedy(order)).outcome, labelsOf(order)).toBe("defeat");
    });

    it("the hammer build WITHOUT the clutch flip loses the race once the Resonator spikes", () => {
      for (const build of [HAMMER_BUILD, SLOW_HAMMER_BUILD]) {
        const log = play(build);
        expect(log.outcome).toBe("defeat");
        expect(log.ticks).toBeLessThanOrEqual(21);
        expect(log.enemyHp).toBeGreaterThan(0);
      }
    });

    it("the slower hammer-first build loses whatever turn it flips on", () => {
      for (let turn = 5; turn <= 16; turn++) {
        expect(play(flipOn(SLOW_HAMMER_BUILD, turn)).outcome, `flip on turn ${turn}`).toBe("defeat");
      }
    });

    it("the splitter burst without its Twin Bus bulwark loses", () => {
      const noBulwark: Plan = Object.fromEntries(
        Object.entries(BURST).map(([turn, acts]) => [turn, acts.filter((a) => a.label !== "bus")]),
      );
      expect(play(noBulwark).outcome).toBe("defeat");
    });

    it("Astra's pure-offense race (Hammer + Twin Bus rail, zero shields) loses in every build order, tightly", () => {
      const fastest = play(greedy(PURE_RACE_ORDER));
      expect(fastest.outcome).toBe("defeat");
      expect(fastest.ticks).toBe(20);
      // A genuine race: the Foreman survives by a sliver, not by a mile.
      expect(fastest.enemyHp).toBeGreaterThan(0);
      expect(fastest.enemyHp).toBeLessThanOrEqual(10);
      for (const order of permutations(PURE_RACE_ORDER)) {
        expect(play(greedy(order)).outcome, labelsOf(order)).toBe("defeat");
      }
    });

    it("MUST LOSE — Astra's 0-shield allocation (Heavy → Boost Cannon, Twin Bus → Booster → Boost Elbow → Rail) no longer ties 0–0", () => {
      const log = play(ASTRA_ZERO_SHIELD);
      // Same full 11-damage volleys on ticks 8, 11, 14, 17 and 20 as in the playtest…
      const volleys = allTicks(log).filter((t) => damageOn(log, t, "player").reduce((sum, e) => sum + e.raw, 0) === 11);
      expect(volleys).toEqual([8, 11, 14, 17, 20]);
      // …but the Phase 3 beat on tick 20 kills the player while the Foreman is still standing.
      expect(log.outcome).toBe("defeat");
      expect(log.ticks).toBe(20);
      expect(log.playerHp).toBe(0);
      expect(log.enemyHp).toBe(2);
    });

    it("MUST LOSE — every 0-shield allocation of the 6 parts between Heavy Core & Twin Bus, in every build order", () => {
      expect(ZERO_SHIELD_ALLOCATIONS).toHaveLength(16);
      let closest = Infinity;
      for (const { name, acts } of ZERO_SHIELD_ALLOCATIONS) {
        for (const plan of distinctSchedules(acts)) {
          const log = play(plan);
          expect(log.outcome, `${name} ${JSON.stringify(plan)}`).toBe("defeat");
          expect(log.enemyHp, name).toBeGreaterThan(0);
          closest = Math.min(closest, log.enemyHp);
        }
      }
      // The best of them is a genuine race lost by a sliver.
      expect(closest).toBe(2);
    }, 60_000);

    it("MUST LOSE — Astra's Twin Bus reseat spam (pull & re-place every odd turn) never fires the bus at all", () => {
      const log = play(RESEAT_SPAM);
      expect(log.outcome).toBe("defeat");
      expect(log.enemyHp).toBeGreaterThanOrEqual(15);
      // Every reseat restarts the full 3-tick warm-up, so a bus reseated every 2 turns never fires.
      const busShots = allTicks(log).filter((t) =>
        log.events[t].some((e) => e.type === "produce" && e.side === "player" && e.x === 3 && e.y === 4),
      );
      expect(busShots).toEqual([]);
      // Reseating is strictly worse than leaving the same bus alone.
      const statik: Plan = { ...RESEAT_SPAM };
      for (let t = 5; t <= 29; t += 2) delete statik[t];
      expect(log.enemyHp).toBeGreaterThan(play(statik).enemyHp);
    });
  });

  describe("winning lines", () => {
    it("Line 1 — robust static Split Guard machine: built by turn 5, never touched, wins on tick 27", () => {
      const log = play(ROBUST);
      expectCleanWin(log);
      expect(log.ticks).toBe(27);
      expect(log.playerHp).toBe(5);
      expect(Math.max(...log.editTurns)).toBe(5);
      // Its Split Guard shield lands on the Foreman's big East + echo beats in Phase 3.
      const covered = allTicks(log).filter(
        (t) => t > P3 && shieldOn(log, t, "player") >= 3 && rawRivalDamage(log, t) >= 6,
      );
      expect(covered.length).toBeGreaterThanOrEqual(3);
    });

    it("Line 2 — hammer + ONE clutch Boost Elbow flip (1M) as the Spine telegraphs Phase 3 wins on tick 30 at 6 HP", () => {
      // Replay the build up to the shift turn to inspect the flip itself.
      let s = freshState();
      const ids = new Map<string, string>();
      while (s.turn < P3) {
        s = applyActs(s, HAMMER_BUILD[s.turn] ?? [], ids);
        s = stepTick(s, PIECE_DEFS, THE_FOREMAN).nextState;
      }
      const bendId = ids.get("bend")!;
      const check = canFlipPiece(s, PIECE_DEFS, bendId);
      expect(check.ok && check.cost).toBe(1);
      const flipped = applyActs(s, [flip("bend")], ids);
      expect(flipped.player.mana).toBe(s.player.mana - 1);

      const log = play(withFlip(P2));
      expectCleanWin(log);
      expect(log.ticks).toBe(30);
      expect(log.playerHp).toBe(6);
      expect(log.editTurns.filter((t) => t > 5)).toEqual([P2]);
      // After the flip, Twin Bus orbs land as 4-shields right on the big Phase 3 beats.
      const shielded = allTicks(log).filter((t) => shieldOn(log, t, "player") === 4 && rawRivalDamage(log, t) >= 6);
      expect(shielded.length).toBeGreaterThanOrEqual(4);
    });

    it.each([9, 10, 11])("Line 2 — a flip on turn %i, as Phase 3 lands, still wins cleanly (photo finish)", (turn) => {
      const log = play(withFlip(turn));
      expectCleanWin(log);
      expect(log.ticks).toBe(30);
      expect(log.playerHp).toBe(2);
    });

    it("Line 2 — the flip must land by turn 14: reading the Spine early is safest, hesitating too long loses", () => {
      const run = (turn: number) => {
        const log = play(withFlip(turn));
        return `${log.outcome}@${log.ticks}:${log.playerHp}`;
      };
      // By the Spine telegraph (turn ≤ 8): 6 HP. As Phase 3 lands (9–11): 2 HP. After the first echoes
      // (12–14) the extra rail volleys close it out a beat sooner at 4 HP. Turn 15+: too late.
      expect([4, 5, 6, 7, 8].map(run)).toEqual(Array(5).fill("victory@30:6"));
      expect([9, 10, 11].map(run)).toEqual(Array(3).fill("victory@30:2"));
      expect([12, 13, 14].map(run)).toEqual(Array(3).fill("victory@27:4"));
      expect([15, 16].map(run)).toEqual(Array(2).fill("defeat@26:0"));
    });

    it("Line 3 — splitter burst (5 → 3/3 into one shared shield pool) + Twin Bus bulwark wins on tick 30", () => {
      const log = play(BURST);
      expectCleanWin(log);
      expect(log.ticks).toBe(30);
      expect(log.playerHp).toBe(6);
      // Both split halves land together as one volley.
      const volleys = allTicks(log).filter((t) => damageOn(log, t, "player").length === 2);
      expect(volleys.length).toBeGreaterThanOrEqual(5);
    });

    it("the three lines are genuinely distinct machines", () => {
      const defsOf = (plan: Plan) =>
        new Set(Object.values(plan).flatMap((acts) => acts.flatMap((a) => (a.op === "place" ? [a.defId] : []))));
      const robust = defsOf(ROBUST);
      const hammer = defsOf(HAMMER_BUILD);
      const burst = defsOf(BURST);
      expect(robust.has("split_guard")).toBe(true);
      expect(hammer.has("split_guard") || burst.has("split_guard")).toBe(false);
      expect(burst.has("splitter_wedge")).toBe(true);
      expect(robust.has("splitter_wedge") || hammer.has("splitter_wedge")).toBe(false);
      expect(play(ROBUST).editTurns.every((t) => t <= 5)).toBe(true);
      expect(play(BURST).editTurns.every((t) => t <= 5)).toBe(true);
      expect(play(withFlip(P3)).editTurns).toContain(P3);
    });
  });
});
