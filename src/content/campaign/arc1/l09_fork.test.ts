import { describe, expect, it } from "vitest";
import { placePiece, removePiece } from "../../../engine/actions";
import { DIRECTIONS, DIR_DELTA, rotateCellDef, rotateDir, splitValue } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { FORK } from "./l09_fork";

/** Generous horizon: every line here is decided by tick 20. */
const HORIZON = 40;
const CORE = { x: 2, y: 3 };

type SplitEvent = Extract<TickEvent, { type: "split" }>;

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

/*
 * Placement vocabulary: every piece is described by the direction the orb TRAVELS when it enters
 * (`N`, `E`, `S`, `W`). In-line pieces (pipe, booster, sinks, splitter) face that way; an elbow then
 * turns Right (clockwise) or Left. The Splitter's outputs leave on its Left and Right.
 */
const rot = (dir: Direction) => DIRECTIONS.indexOf(dir) as Rotation;
const piece = (defId: string, x: number, y: number, dir: Direction, flipped = false): Placement => ({
  defId,
  x,
  y,
  rotation: rot(dir),
  flipped,
});
const booster = (x: number, y: number, dir: Direction = "N") => piece("booster_coil", x, y, dir);
const splitter = (x: number, y: number, dir: Direction = "N") => piece("splitter_wedge", x, y, dir);
const pipe = (x: number, y: number, dir: Direction) => piece("straight_pipe", x, y, dir);
const elbow = (x: number, y: number, dir: Direction, turn: "R" | "L") => piece("elbow_pipe", x, y, dir, turn === "L");
const clamp = (x: number, y: number, dir: Direction) => piece("aegis_clamp", x, y, dir);
const cannon = (x: number, y: number, dir: Direction) => piece("rail_cannon", x, y, dir);

function freshState(): CombatState {
  return createCombatState(FORK, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function canAfford(state: CombatState, p: Placement): boolean {
  return state.player.mana >= PIECE_DEFS[p.defId].cost;
}

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  /** Turn on which the last piece of the machine went down. */
  builtOnTurn: number;
  playerHits: Hit[];
  playerShields: Array<{ tick: number; value: number }>;
  rivalHits: Hit[];
  rivalShields: Array<{ tick: number; value: number }>;
  splits: Array<{ tick: number; side: string; input: number; out: [number, number] }>;
}

/**
 * Builds `machine` in order, as fast as 4 mana per turn allows (turn 1 onward), then lets it run.
 * `actions[turn]` is applied during that turn's action phase, after the build step.
 * Turn `n` is followed by tick `n`.
 */
function play(machine: Placement[], actions: Record<number, (s: CombatState) => CombatState> = {}): RunLog {
  let state = freshState();
  const queue = [...machine];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    playerShields: [],
    rivalHits: [],
    rivalShields: [],
    splits: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    while (queue.length > 0 && canAfford(state, queue[0])) {
      state = place(state, queue.shift()!);
      if (queue.length === 0) log.builtOnTurn = state.turn;
    }
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, FORK);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield") (e.side === "player" ? log.playerShields : log.rivalShields).push({ tick, value: e.value });
      if (e.type === "split") {
        const s = e as SplitEvent;
        log.splits.push({ tick, side: s.side, input: s.inputValue, out: [s.primaryValue, s.secondaryValue] });
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

// ---------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------

/** Boost → Split, clamp West (adjacent), cannon East one Straight Pipe further. */
const BOOST_SPLIT_CANNON_EAST = [
  booster(2, 2),
  splitter(2, 1),
  clamp(1, 1, "W"),
  pipe(3, 1, "E"),
  cannon(4, 1, "E"),
];
/** The mirror: clamp East (adjacent), cannon West one Straight Pipe further. */
const BOOST_SPLIT_CANNON_WEST = [
  booster(2, 2),
  splitter(2, 1),
  clamp(3, 1, "E"),
  pipe(1, 1, "W"),
  cannon(0, 1, "W"),
];
/** Clamp West, cannon one Elbow away to the North-East (front row). */
const BOOST_SPLIT_ELBOW_NORTH = [booster(2, 2), splitter(2, 1), clamp(1, 1, "W"), elbow(3, 1, "E", "L"), cannon(3, 0, "N")];
/** Clamp East, cannon one Elbow away to the South-West (tucked beside the core). */
const BOOST_SPLIT_ELBOW_SOUTH = [booster(2, 2), splitter(2, 1), clamp(3, 1, "E"), elbow(1, 1, "W", "L"), cannon(1, 2, "S")];

/** The naive compact rig: boost then split, but the cannon sits right next to the Splitter. */
const BOOST_SPLIT_COMPACT = [booster(2, 2), splitter(2, 1), clamp(1, 1, "W"), cannon(3, 1, "E")];
/** Boost then split, but with a pipe in the trunk: BOTH branches land one tick late. */
const BOOST_SPLIT_LONG_TRUNK = [
  pipe(2, 2, "N"),
  booster(2, 1),
  splitter(2, 0),
  clamp(1, 0, "W"),
  elbow(3, 0, "E", "R"),
  cannon(3, 1, "S"),
];

/** Split → Boost on the cannon branch (4 dmg + 2 shd), timed like the intended rig. */
const SPLIT_BOOST_DAMAGE = [pipe(2, 2, "N"), splitter(2, 1), clamp(1, 1, "W"), booster(3, 1, "E"), cannon(4, 1, "E")];
/** Split → Boost on the clamp branch (2 dmg + 4 shd): shield on the beat, hit one tick later. */
const SPLIT_BOOST_SHIELD = [
  splitter(2, 2),
  booster(1, 2, "W"),
  clamp(0, 2, "W"),
  elbow(3, 2, "E", "L"),
  pipe(3, 1, "N"),
  cannon(3, 0, "N"),
];

/** Pure rush: Heavy → Booster → Rail Cannon, no shield — landing into the ⛨ 1 half-guard (≡ 2). */
const RUSH_DIRECT = [booster(2, 2), cannon(2, 1, "N")];
/** Pure rush one tile longer — landing on the guard beat (≡ 0, ⛨ 2). */
const RUSH_ON_BEAT = [booster(2, 2), pipe(2, 1, "N"), cannon(2, 0, "N")];
/** Pure rush two tiles longer — landing in the clean window (≡ 1): full 5s. */
const RUSH_CLEAN = [booster(2, 2), pipe(2, 1, "N"), elbow(2, 0, "N", "R"), cannon(3, 0, "E")];

// ---------------------------------------------------------------------------
// Per-orb junction schedules (hand-swapping the router between orbs)
// ---------------------------------------------------------------------------

/** What one orb does at the junction (2,1): split (`X`), all-in Cannon (`C`) or all-in Shield (`S`). */
type Job = "X" | "C" | "S";
const JUNCTION = { x: 2, y: 1 };

/** The intended rig minus its Splitter: Booster in the trunk, clamp West, cannon East. */
const BOOST_FIRST_FRAME = [booster(2, 2), clamp(1, 1, "W"), pipe(3, 1, "E"), cannon(4, 1, "E")];
/** The split-then-boost rig minus its Splitter: pipe in the trunk, clamp West, Booster → cannon East. */
const SPLIT_FIRST_FRAME = [pipe(2, 2, "N"), clamp(1, 1, "W"), booster(3, 1, "E"), cannon(4, 1, "E")];

function setJunction(state: CombatState, job: Job): CombatState {
  let s = state;
  const current = s.player.board.pieces.find((p) => p.x === JUNCTION.x && p.y === JUNCTION.y);
  if (current) {
    const res = removePiece(s, PIECE_DEFS, current.instanceId);
    if (!res.ok) throw new Error(`Cannot clear the junction on turn ${s.turn}: ${res.reason}`);
    s = res.state;
  }
  if (job === "X") return place(s, splitter(JUNCTION.x, JUNCTION.y));
  // An elbow entering North turns Right (East: cannon) or Left (West: clamp).
  return place(s, elbow(JUNCTION.x, JUNCTION.y, "N", job === "C" ? "R" : "L"));
}

/**
 * Orb `k` reaches the junction during tick `5 + 3k`; its router is (re)set on turn `4 + 3k`, while the
 * junction is still empty. Jobs past the end of `jobs` repeat its last entry.
 */
function schedule(jobs: Job[]): Record<number, (s: CombatState) => CombatState> {
  const actions: Record<number, (s: CombatState) => CombatState> = {};
  let current: Job | null = null;
  for (let k = 0; 4 + 3 * k <= HORIZON; k++) {
    const job = jobs[Math.min(k, jobs.length - 1)];
    if (job !== current) actions[4 + 3 * k] = (s) => setJunction(s, job);
    current = job;
  }
  return actions;
}

function allSequences<T>(alphabet: readonly T[], length: number): T[][] {
  if (length === 0) return [[]];
  return allSequences(alphabet, length - 1).flatMap((seq) => alphabet.map((a) => [...seq, a]));
}

// ---------------------------------------------------------------------------
// Exhaustive static machines
// ---------------------------------------------------------------------------

/**
 * Every tree-shaped machine the Bin can grow from the Heavy Core's output: each open head is either
 * left empty (the orb spills) or capped with a pipe, the Booster, an elbow (either turn), the Splitter
 * (forking into two heads) or a sink, within the Bin's card counts.
 */
function allStaticMachines(): Placement[][] {
  const inventory: Record<string, number> = {};
  for (const id of FORK.playerTrayDefIds) inventory[id] = (inventory[id] ?? 0) + 1;
  const occupied = new Set([`${CORE.x},${CORE.y}`]);
  const parts: Placement[] = [];
  const machines: Placement[][] = [];
  type Head = { x: number; y: number; dir: Direction };
  const grow = (heads: Head[]) => {
    if (heads.length === 0) {
      machines.push([...parts]);
      return;
    }
    const [h, ...rest] = heads;
    const key = `${h.x},${h.y}`;
    const outside = h.x < 0 || h.y < 0 || h.x >= FORK.boardWidth || h.y >= FORK.boardHeight;
    grow(rest); // leave it empty
    if (outside || occupied.has(key)) return;
    const next = (d: Direction): Head => ({ x: h.x + DIR_DELTA[d].dx, y: h.y + DIR_DELTA[d].dy, dir: d });
    const cap = (p: Placement, heads: Head[]) => {
      if (!inventory[p.defId]) return;
      inventory[p.defId]--;
      occupied.add(key);
      parts.push(p);
      grow([...heads, ...rest]);
      parts.pop();
      occupied.delete(key);
      inventory[p.defId]++;
    };
    const left = rotateDir(h.dir, 3);
    const right = rotateDir(h.dir, 1);
    cap(pipe(h.x, h.y, h.dir), [next(h.dir)]);
    cap(booster(h.x, h.y, h.dir), [next(h.dir)]);
    cap(elbow(h.x, h.y, h.dir, "R"), [next(right)]);
    cap(elbow(h.x, h.y, h.dir, "L"), [next(left)]);
    cap(splitter(h.x, h.y, h.dir), [next(left), next(right)]);
    cap(clamp(h.x, h.y, h.dir), []);
    cap(cannon(h.x, h.y, h.dir), []);
  };
  grow([{ x: CORE.x, y: CORE.y - 1, dir: "N" }]);
  return machines;
}

/** Path length (in steps) from the core to the first piece of `defId` along the built tree. */
function stepsFromCore(machine: Placement[], defId: string): number {
  const target = machine.find((p) => p.defId === defId);
  if (!target) return -1;
  // Trees here are grown head-by-head; walk back by adjacency through placed pieces (BFS from the core).
  const cells = new Map(machine.map((p) => [`${p.x},${p.y}`, p]));
  const dist = new Map<string, number>([[`${CORE.x},${CORE.y - 1}`, 1]]);
  const queue = [{ x: CORE.x, y: CORE.y - 1 }];
  while (queue.length > 0) {
    const c = queue.shift()!;
    const p = cells.get(`${c.x},${c.y}`);
    if (!p) continue;
    const d = dist.get(`${c.x},${c.y}`)!;
    const facing = DIRECTIONS[p.rotation];
    const outs: Direction[] =
      p.defId === "splitter_wedge"
        ? [rotateDir(facing, 3), rotateDir(facing, 1)]
        : p.defId === "elbow_pipe"
          ? [rotateDir(facing, p.flipped ? 3 : 1)]
          : p.defId === "aegis_clamp" || p.defId === "rail_cannon"
            ? []
            : [facing];
    for (const o of outs) {
      const n = { x: c.x + DIR_DELTA[o].dx, y: c.y + DIR_DELTA[o].dy };
      const k = `${n.x},${n.y}`;
      if (!dist.has(k)) {
        dist.set(k, d + 1);
        queue.push(n);
      }
    }
  }
  return dist.get(`${target.x},${target.y}`) ?? -1;
}

/** Player-built twins of each rival piece used here (same physical module, pre-rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_heavy_emitter: "heavy_core",
  enemy_conduit: "straight_pipe",
  enemy_elbow: "elbow_pipe",
  enemy_cannon: "rail_cannon",
  enemy_barrier: "aegis_clamp",
  enemy_splitter: "splitter_wedge",
  enemy_split_guard: "split_guard",
};

describe("Arc 1 · L9 Fork", () => {
  it("is tagged as the ninth Arc 1 level: a pre-boss intro on an open 5×4 board", () => {
    expect(FORK.id).toBe("arc1-09-fork");
    expect(FORK.name).toBe("Fork");
    expect(FORK.arcId).toBe("arc-1");
    expect(FORK.levelIndex).toBe(9);
    expect(FORK.levelKind).toBe("intro");
    expect(FORK.difficulty).toBe(3);
    expect([FORK.boardWidth, FORK.boardHeight]).toEqual([5, 4]);
    expect(FORK.scriptedEvents).toEqual([]);
    expect([FORK.playerMaxHp, FORK.enemyMaxHp, FORK.playerMaxMana]).toEqual([8, 9, 4]);
  });

  describe("legality", () => {
    it("starts from ONLY a locked Heavy Core — nothing else is pre-built", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(1);
      expect(s.player.board.pieces[0]).toMatchObject({ defId: "heavy_core", x: CORE.x, y: CORE.y, locked: true });
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(FORK.enemyInitialPieces.length);
    });

    it("curates an 8-card Bin: one base Splitter and one Booster, no Split Guard weld, no Alternator", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(
        [
          "splitter_wedge",
          "booster_coil",
          "aegis_clamp",
          "rail_cannon",
          "elbow_pipe",
          "elbow_pipe",
          "straight_pipe",
          "straight_pipe",
        ].sort(),
      );
      expect(FORK.playerTrayDefIds).not.toContain("split_guard");
      expect(FORK.playerTrayDefIds).not.toContain("alternator_gate");
      expect(FORK.playerStarterPieces.map((p) => p.defId)).not.toContain("split_guard");
    });

    it("builds Twin-Split strictly from real rivalTwin hardware, including its own Split Guard", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = new Set(FORK.enemyInitialPieces.map((p) => p.defId));
      expect(used.has("enemy_split_guard")).toBe(true);
      for (const defId of used) {
        expect(rivalIds.has(defId), defId).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twin = PIECE_DEFS[TWIN_OF[defId]];
        expect(twin, `${defId} has a player twin`).toBeDefined();
        expect(def.name).toBe(twin.name);
        expect(def.shortLabel).toBe(twin.shortLabel);
        // Same physical module turned 180° (tuning patches like rival fire-on-tick-1 aside).
        expect(def.cells.map((c) => ({ dx: c.dx, dy: c.dy, kind: c.kind, ports: c.ports }))).toEqual(
          twin.cells.map((c) => {
            const r = rotateCellDef(c, 2);
            return { dx: r.dx, dy: r.dy, kind: r.kind, ports: r.ports };
          }),
        );
      }
    });

    it("the math of the order: boost-then-split makes 3 & 3, split-then-boost only 4 & 2 (or 2 & 4)", () => {
      expect(splitValue(3 + 2)).toEqual([3, 3]); // 6 points out of a 5-orb
      const [a, b] = splitValue(3);
      expect([a, b]).toEqual([2, 2]);
      expect([a + 2, b]).toEqual([4, 2]); // the +2 reaches ONE branch only
    });

    it("the intended rig costs 9 mana and is live by turn 3 at 4 mana per turn", () => {
      const r = play(BOOST_SPLIT_CANNON_EAST);
      const cost = BOOST_SPLIT_CANNON_EAST.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0);
      expect(cost).toBe(9);
      expect(r.builtOnTurn).toBe(3);
    });
  });

  describe("Twin-Split's machine (static, every beat readable)", () => {
    const r = play(BOOST_SPLIT_CANNON_EAST); // the intended line survives long enough to watch 4 beats

    it("guards AND strikes on the same beat: ⛨ 2 plus a 3-hit on ticks 3, 6, 9, 12", () => {
      const guardSplits = r.splits.filter((s) => s.side === "enemy" && s.input === 3);
      expect(guardSplits.map((s) => s.tick)).toEqual([3, 6, 9, 12]);
      for (const s of guardSplits) expect(s.out).toEqual([2, 2]);
      expect(r.rivalShields.filter((s) => s.value === 2).map((s) => s.tick)).toEqual([3, 6, 9, 12]);
      expect(r.rivalHits.filter((h) => h.raw === 3).map((h) => h.tick)).toEqual([3, 6, 9, 12]);
    });

    it("forks the guard's spare 2 again: ⛨ 1 plus a 1-hit off-beat on ticks 5, 8, 11", () => {
      const spare = r.splits.filter((s) => s.side === "enemy" && s.input === 2 && s.tick <= 12);
      expect(spare.map((s) => s.tick)).toEqual([4, 7, 10]);
      for (const s of spare) expect(s.out).toEqual([1, 1]);
      expect(r.rivalShields.filter((s) => s.value === 1).map((s) => s.tick)).toEqual([5, 8, 11]);
      expect(r.rivalHits.filter((h) => h.raw === 1).map((h) => h.tick)).toEqual([5, 8, 11]);
    });

    it("leaves exactly one clean window per beat: the tick right after its strike (≡ 1 mod 3)", () => {
      const guarded = new Set(r.rivalShields.map((s) => s.tick % 3));
      expect(guarded).toEqual(new Set([0, 2]));
    });
  });

  describe("losing lines", () => {
    it("passive play (just the Heavy Core) loses on tick 8", () => {
      const r = play([]);
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
    });

    it.each([
      ["into the half-guard", RUSH_DIRECT],
      ["on the guard beat", RUSH_ON_BEAT],
      ["in the clean window", RUSH_CLEAN],
    ] as const)("pure cannon rush (Heavy → Booster → Rail Cannon, no shield) %s loses", (_label, machine) => {
      const r = play(machine);
      expect(r.playerShields).toEqual([]);
      expect(r.playerHits.length).toBeGreaterThan(0);
      expect(r.playerHits.every((h) => h.raw === 5)).toBe(true);
      // Every one of Twin-Split's 3-hits lands in full.
      expect(r.rivalHits.filter((h) => h.raw === 3).every((h) => h.hpLoss === 3)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
    });

    it("split THEN boost (4 dmg + 2 shd): every 3-hit leaks 1 through the 2-shield → dead on tick 11", () => {
      const r = play(SPLIT_BOOST_DAMAGE);
      expect(r.splits.filter((s) => s.side === "player").every((s) => s.input === 3)).toBe(true);
      expect(r.playerShields.map((s) => [s.tick, s.value])).toEqual([
        [6, 2],
        [9, 2],
      ]);
      expect(r.playerHits.map((h) => [h.tick, h.raw, h.blocked])).toEqual([
        [7, 4, 0],
        [10, 4, 0],
      ]);
      // Perfectly timed, yet the 2-shield can't hold a 3: 1 leaks on every beat.
      expect(r.rivalHits.filter((h) => h.raw === 3 && h.tick >= 6).every((h) => h.hpLoss === 1)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(11);
      expect(r.final.enemy.hp).toBe(1);
    });

    it("split THEN boost (2 dmg + 4 shd): blocks every beat but is far too slow → dead on tick 17", () => {
      const r = play(SPLIT_BOOST_SHIELD);
      expect(r.playerShields.every((s) => s.value === 4 && s.tick % 3 === 0)).toBe(true);
      expect(r.playerHits.every((h) => h.raw === 2 && h.blocked === 0 && h.tick % 3 === 1)).toBe(true);
      expect(r.rivalHits.filter((h) => h.raw === 3 && h.tick >= 6).every((h) => h.hpLoss === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(17);
    });

    it("boost-then-split in a compact rig (cannon right beside the Splitter) hits into Twin-Split's guard", () => {
      const r = play(BOOST_SPLIT_COMPACT);
      // The 3 & 3 fork is right and the 3-shield eats every strike — but the 3-hit lands on the beat too.
      expect(r.playerShields.every((s) => s.value === 3 && s.tick % 3 === 0)).toBe(true);
      expect(r.playerHits.every((h) => h.raw === 3 && h.blocked === 2 && h.hpLoss === 1)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
    });

    it("boost-then-split with a pipe in the trunk: BOTH branches land a tick late and the shield misses", () => {
      const r = play(BOOST_SPLIT_LONG_TRUNK);
      expect(r.playerShields.every((s) => s.tick % 3 === 1)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
    });

    it.each([
      ["cannon first", ["C", "S"]],
      ["shield first", ["S", "C"]],
    ] as const)("an Alternator's rhythm (all-in shot, all-in shield, by hand, %s) loses", (_label, start) => {
      const jobs = Array.from({ length: 12 }, (_, i) => start[i % 2]);
      const r = play(BOOST_FIRST_FRAME, schedule(jobs));
      expect(r.final.outcome).toBe("defeat");
      expect(r.playerHits.every((h) => h.raw === 5)).toBe(true);
      expect(r.playerShields.every((s) => s.value === 5)).toBe(true);
    });

    it("EVERY hand-toggled one-job-per-orb schedule (all-in shot / all-in shield, first 8 orbs) loses", () => {
      for (const jobs of allSequences(["C", "S"] as const, 8)) {
        const r = play(BOOST_FIRST_FRAME, schedule(jobs));
        expect(r.final.outcome, `elbow jobs ${jobs.join("")}`).toBe("defeat");
      }
    });

    it("EVERY per-orb schedule on the split-then-boost rig loses (incl. 'split once, then all-in')", () => {
      const splitOnce = play(SPLIT_FIRST_FRAME, schedule(["X", "C"]));
      expect(splitOnce.final.outcome).toBe("defeat");
      expect(splitOnce.ticks).toBe(9); // 4 + 5 would kill on tick 10, but the unshielded 3-hit lands first
      for (const jobs of allSequences(["X", "C", "S"] as const, 6)) {
        const r = play(SPLIT_FIRST_FRAME, schedule(jobs));
        expect(r.final.outcome, `split-first jobs ${jobs.join("")}`).toBe("defeat");
      }
    });
  });

  describe("winning lines", () => {
    it.each([
      ["clamp West, cannon East (Straight Pipe)", BOOST_SPLIT_CANNON_EAST],
      ["clamp East, cannon West (Straight Pipe)", BOOST_SPLIT_CANNON_WEST],
      ["clamp West, cannon North-East (Elbow)", BOOST_SPLIT_ELBOW_NORTH],
      ["clamp East, cannon South-West (Elbow)", BOOST_SPLIT_ELBOW_SOUTH],
    ] as const)("Boost → Split (5 → 3 & 3), %s, wins cleanly on tick 13 at 2 HP", (_label, machine) => {
      const r = play(machine);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(13);
      expect(r.ticks).toBeGreaterThanOrEqual(11);
      expect(r.ticks).toBeLessThanOrEqual(18);
      expect(r.final.enemy.hp).toBe(0);
      expect(r.final.player.hp).toBe(2);
      // Every 5-orb forks into 3 & 3 …
      const mine = r.splits.filter((s) => s.side === "player");
      expect(mine.map((s) => s.tick)).toEqual([6, 9, 12]);
      for (const s of mine) expect(s).toMatchObject({ input: 5, out: [3, 3] });
      // … the 3-shield lands WITH Twin-Split's 3-hit and eats all of it …
      expect(r.playerShields).toEqual([6, 9, 12].map((tick) => ({ tick, value: 3 })));
      expect(r.rivalHits.filter((h) => h.raw === 3 && h.tick >= 6)).toEqual(
        [6, 9, 12].map((tick) => ({ tick, raw: 3, blocked: 3, hpLoss: 0 })),
      );
      // … and the 3-hit lands one tick later, after its ⛨ 2 has decayed: full damage.
      expect(r.playerHits).toEqual([7, 10, 13].map((tick) => ({ tick, raw: 3, blocked: 0, hpLoss: 3 })));
    });

    it("on the boost-first rig, only splitting wins: no winning schedule ever fires an orb all-in", () => {
      const winners: Job[][] = [];
      for (const jobs of allSequences(["X", "C", "S"] as const, 6)) {
        const r = play(BOOST_FIRST_FRAME, schedule(jobs));
        if (r.final.outcome !== "victory") continue;
        winners.push(jobs);
        // Orb k lands its hit on tick 7 + 3k: only the orbs fired before the kill matter.
        const fired = jobs.slice(0, (r.ticks - 7) / 3 + 1);
        expect(fired, jobs.join("")).not.toContain("C");
        expect(fired.filter((j) => j === "X").length, jobs.join("")).toBe(3);
        // Splitting the first three orbs is the clean line (t13, 2 HP); wasting one on an all-in shield
        // still scrapes through three ticks later at 1 HP.
        const clean = jobs.slice(0, 3).join("") === "XXX";
        expect([r.ticks, r.final.player.hp], jobs.join("")).toEqual(clean ? [13, 2] : [16, 1]);
      }
      expect(winners.some((j) => j.slice(0, 3).join("") === "XXX")).toBe(true);
    });

    it("of every static machine the Bin can build, each winner boosts BEFORE it splits", () => {
      const machines = allStaticMachines();
      expect(machines.length).toBeGreaterThan(5000);
      const winners: Array<{ machine: Placement[]; ticks: number; hp: number }> = [];
      for (const machine of machines) {
        const r = play(machine);
        if (r.final.outcome === "victory") winners.push({ machine, ticks: r.ticks, hp: r.final.player.hp });
      }
      expect(winners.length).toBeGreaterThanOrEqual(4);
      const sides = new Set<string>();
      for (const { machine, ticks, hp } of winners) {
        const label = machine.map((p) => `${p.defId}@${p.x},${p.y}`).join(" ");
        // Heavy → Booster → Splitter, back to back: the +2 lands on the whole 3-orb.
        expect(stepsFromCore(machine, "booster_coil"), label).toBe(1);
        expect(stepsFromCore(machine, "splitter_wedge"), label).toBe(2);
        // Clamp right beside the Splitter (lands on the beat); cannon 1 or 4 tiles further (the window).
        expect(stepsFromCore(machine, "aegis_clamp"), label).toBe(3);
        expect([4, 7], label).toContain(stepsFromCore(machine, "rail_cannon"));
        expect([ticks, hp], label).toEqual(stepsFromCore(machine, "rail_cannon") === 4 ? [13, 2] : [16, 1]);
        const clampX = machine.find((p) => p.defId === "aegis_clamp")!.x;
        sides.add(clampX < 2 ? "clamp West" : "clamp East");
      }
      // Both mirror layouts are valid.
      expect(sides).toEqual(new Set(["clamp West", "clamp East"]));
    });
  });
});
