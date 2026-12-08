import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { DIRECTIONS, DIR_DELTA, rotateCellDef, rotateDir, skimValue } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { OFF_THE_TOP } from "./l03_off_the_top";

/** Generous horizon: every line here is decided by tick 20. */
const HORIZON = 40;
const CORE = { x: 2, y: 3 };

type SkimEvent = Extract<TickEvent, { type: "skim" }>;
type TransformEvent = Extract<TickEvent, { type: "transform" }>;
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
 * (`N`, `E`, `S`, `W`). In-line pieces (pipes, rails, sinks) face that way; a bend then turns Right
 * (clockwise) or Left. The Skim Pipe sends its main payload straight on and peels the 1 off to its
 * Right (East when facing North), or to its Left once flipped.
 */
const rot = (dir: Direction) => DIRECTIONS.indexOf(dir) as Rotation;
const piece = (defId: string, x: number, y: number, dir: Direction, flipped = false): Placement => ({
  defId,
  x,
  y,
  rotation: rot(dir),
  flipped,
});
const skim = (x: number, y: number, dir: Direction, side: "R" | "L" = "R") => piece("skim_pipe", x, y, dir, side === "L");
const rail = (x: number, y: number, dir: Direction) => piece("momentum_straight", x, y, dir);
const bend = (x: number, y: number, dir: Direction, turn: "R" | "L") => piece("momentum_elbow", x, y, dir, turn === "L");
const pipe = (x: number, y: number, dir: Direction) => piece("straight_pipe", x, y, dir);
const clamp = (x: number, y: number, dir: Direction) => piece("aegis_clamp", x, y, dir);
const cannon = (x: number, y: number, dir: Direction) => piece("rail_cannon", x, y, dir);

function freshState(encounter: EncounterDefinition = OFF_THE_TOP): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function removeAt(state: CombatState, x: number, y: number): CombatState {
  const current = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!current) return state;
  const res = removePiece(state, PIECE_DEFS, current.instanceId);
  if (!res.ok) throw new Error(`Cannot remove the piece at (${x},${y}) on turn ${state.turn}: ${res.reason}`);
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
  skims: Array<{ tick: number; side: string; input: number; main: number; skimmed: number }>;
  /** Rival Splitter forks: `[tick, input, primary, secondary]`. */
  rivalSplits: Array<[number, number, number, number]>;
  /** Rival non-momentum transforms (the Booster): `[tick, from, to]`. */
  rivalBoosts: Array<[number, number, number]>;
  /** Player momentum transforms: `[tick, from, to, streak]`. */
  momentum: Array<[number, number, number, number]>;
}

/**
 * Builds `machine` in order, as fast as 4 mana per turn allows (from `startTurn` onward), then lets it
 * run. `actions[turn]` is applied during that turn's action phase, after the build step.
 * Turn `n` is followed by tick `n`.
 */
function play(
  machine: Placement[],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  startTurn = 1,
  encounter: EncounterDefinition = OFF_THE_TOP,
): RunLog {
  let state = freshState(encounter);
  const queue = [...machine];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    playerShields: [],
    rivalHits: [],
    rivalShields: [],
    skims: [],
    rivalSplits: [],
    rivalBoosts: [],
    momentum: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    while (state.turn >= startTurn && queue.length > 0 && canAfford(state, queue[0])) {
      state = place(state, queue.shift()!);
      if (queue.length === 0) log.builtOnTurn = state.turn;
    }
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, encounter);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield") (e.side === "player" ? log.playerShields : log.rivalShields).push({ tick, value: e.value });
      if (e.type === "skim") {
        const s = e as SkimEvent;
        log.skims.push({ tick, side: s.side, input: s.inputValue, main: s.mainValue, skimmed: s.skimValue });
      }
      if (e.type === "split" && e.side === "enemy") {
        const s = e as SplitEvent;
        log.rivalSplits.push([tick, s.inputValue, s.primaryValue, s.secondaryValue]);
      }
      if (e.type === "transform" && e.side === "enemy") {
        const t = e as TransformEvent;
        log.rivalBoosts.push([tick, t.fromValue, t.toValue]);
      }
      if (e.type === "transform" && e.side === "player" && (e as TransformEvent).momentumStreak !== undefined) {
        const t = e as TransformEvent;
        log.momentum.push([tick, t.fromValue, t.toValue, t.momentumStreak!]);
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

/** The intended rig: Skim on the core; main 2 → Rail → Cannon; skimmed 1 → Rail → Bend (South) → Clamp. */
const SKIM_EAST_BEND_SOUTH = [
  skim(2, 2, "N"),
  rail(2, 1, "N"),
  cannon(2, 0, "N"),
  rail(3, 2, "E"),
  bend(4, 2, "E", "R"),
  clamp(4, 3, "S"),
];
/** Same, the Bend turning North: clamp at the front. */
const SKIM_EAST_BEND_NORTH = [
  skim(2, 2, "N"),
  rail(2, 1, "N"),
  cannon(2, 0, "N"),
  rail(3, 2, "E"),
  bend(4, 2, "E", "L"),
  clamp(4, 1, "N"),
];
/** Same, the Bend leading the skim chain: 1 → Bend → Rail → Clamp, straight up column 3. */
const SKIM_EAST_BEND_FIRST = [
  skim(2, 2, "N"),
  rail(2, 1, "N"),
  cannon(2, 0, "N"),
  bend(3, 2, "E", "L"),
  rail(3, 1, "N"),
  clamp(3, 0, "N"),
];
/** The mirror: Skim Pipe flipped, the 1 peels off West. */
const SKIM_WEST_BEND_SOUTH = [
  skim(2, 2, "N", "L"),
  rail(2, 1, "N"),
  cannon(2, 0, "N"),
  rail(1, 2, "W"),
  bend(0, 2, "W", "L"),
  clamp(0, 3, "S"),
];
const SKIM_WEST_BEND_NORTH = [
  skim(2, 2, "N", "L"),
  rail(2, 1, "N"),
  cannon(2, 0, "N"),
  rail(1, 2, "W"),
  bend(0, 2, "W", "R"),
  clamp(0, 1, "N"),
];
const SKIM_WEST_BEND_FIRST = [
  skim(2, 2, "N", "L"),
  rail(2, 1, "N"),
  cannon(2, 0, "N"),
  bend(1, 2, "W", "R"),
  rail(1, 1, "N"),
  clamp(1, 0, "N"),
];
const INTENDED = SKIM_EAST_BEND_SOUTH;

/** Swapped jobs: the 2 rides Rail + Bend into a ⛨ 5, the skimmed 1 rides one Rail into a 2-hit. */
const SWAPPED = [skim(2, 2, "N"), rail(2, 1, "N"), bend(2, 0, "N", "R"), clamp(3, 0, "E"), rail(3, 2, "E"), cannon(4, 2, "E")];
/** Swapped jobs, everything on the 1: it rides all three momentum tiles (1 → 7) into the cannon. */
const SWAPPED_ALL_IN = [
  skim(2, 2, "N"),
  clamp(2, 1, "N"),
  rail(3, 2, "E"),
  bend(4, 2, "E", "L"),
  rail(4, 1, "N"),
  cannon(4, 0, "N"),
];
/** The intended layout with the decoy Straight Pipe in place of the main Rail: a 2-hit. */
const MAIN_SEAM = [skim(2, 2, "N"), pipe(2, 1, "N"), cannon(2, 0, "N"), rail(3, 2, "E"), bend(4, 2, "E", "R"), clamp(4, 3, "S")];
/** The decoy Straight Pipe in the skim chain: 1 → Pipe (still 1) → Bend (2) → ⛨ 2, on time but too small. */
const SKIM_SEAM = [skim(2, 2, "N"), rail(2, 1, "N"), cannon(2, 0, "N"), pipe(3, 2, "E"), bend(4, 2, "E", "L"), clamp(4, 1, "N")];
/** Skim mid-chain: Heavy → Rail (4) → Skim → main 3 → Cannon; the skimmed 1 restarts at +1 a tile late. */
const SKIM_MID_CHAIN = [rail(2, 2, "N"), skim(2, 1, "N"), cannon(2, 0, "N"), rail(3, 1, "E"), bend(4, 1, "E", "R"), clamp(4, 2, "S")];
/** Skim mid-chain on an all-in main: Heavy → Rail → Skim → Bend (streak restarts at +1) → Cannon. */
const SKIM_MID_CHAIN_BROKEN = [rail(2, 2, "N"), skim(2, 1, "N"), bend(2, 0, "N", "R"), cannon(3, 0, "E"), rail(3, 1, "E"), clamp(4, 1, "E")];

/** Pure damage race, no Skim, no Clamp: Heavy → Rail → Rail → Cannon (6s in the open window). */
const RUSH_OPEN_WINDOW = [rail(2, 2, "N"), rail(2, 1, "N"), cannon(2, 0, "N")];
/** Pure damage race, all three momentum tiles: Heavy → Rail → Rail → Bend → Cannon (9s, on its guard). */
const RUSH_ALL_RAILS = [rail(2, 2, "N"), rail(2, 1, "N"), bend(2, 0, "N", "R"), cannon(3, 0, "E")];
/** Pure damage race with a skim: every rail on the main (2 → 3 → 5 → 8), the 1 into the clamp bare. */
const RUSH_SKIM_MAIN = [skim(2, 2, "N"), rail(2, 1, "N"), bend(2, 0, "N", "R"), rail(3, 0, "E"), cannon(4, 0, "E"), clamp(3, 2, "E")];
/** Pure defense: Heavy → Rail → Rail → Bend → ⛨ 9 on every strike, nothing ever scores. */
const PURE_DEFENSE = [rail(2, 2, "N"), rail(2, 1, "N"), bend(2, 0, "N", "R"), clamp(3, 0, "E")];

// ---------------------------------------------------------------------------
// Per-orb junction schedules (hand-swapping the router on the core between orbs)
// ---------------------------------------------------------------------------

/** What one orb does at the junction (2,2): skim it (`K`), skim it to the dead side (`F`) or pipe it all-in (`P`). */
type Job = "K" | "F" | "P";
const JUNCTION = { x: 2, y: 2 };
/** The intended rig minus its Skim Pipe. */
const FRAME = INTENDED.filter((p) => p.defId !== "skim_pipe");

function setJunction(state: CombatState, job: Job): CombatState {
  const s = removeAt(state, JUNCTION.x, JUNCTION.y);
  if (job === "P") return place(s, pipe(JUNCTION.x, JUNCTION.y, "N"));
  return place(s, skim(JUNCTION.x, JUNCTION.y, "N", job === "K" ? "R" : "L"));
}

/**
 * Orb `k` reaches the junction during tick `4 + 3k`; its router is (re)set on turn `4 + 3k`, while the
 * junction is empty. Jobs past the end of `jobs` repeat its last entry.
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
 * left empty (the orb spills) or capped with a pipe, a rail, a Bend (either turn), the Skim Pipe
 * (either side, forking into two heads) or a sink, within the Bin's card counts.
 */
function allStaticMachines(): Placement[][] {
  const inventory: Record<string, number> = {};
  for (const id of OFF_THE_TOP.playerTrayDefIds) inventory[id] = (inventory[id] ?? 0) + 1;
  const occupied = new Set([`${CORE.x},${CORE.y}`, ...(OFF_THE_TOP.playerBlockedCells ?? []).map((b) => `${b.x},${b.y}`)]);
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
    const outside = h.x < 0 || h.y < 0 || h.x >= OFF_THE_TOP.boardWidth || h.y >= OFF_THE_TOP.boardHeight;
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
    cap(rail(h.x, h.y, h.dir), [next(h.dir)]);
    cap(bend(h.x, h.y, h.dir, "R"), [next(right)]);
    cap(bend(h.x, h.y, h.dir, "L"), [next(left)]);
    cap(skim(h.x, h.y, h.dir, "R"), [next(h.dir), next(right)]);
    cap(skim(h.x, h.y, h.dir, "L"), [next(h.dir), next(left)]);
    cap(clamp(h.x, h.y, h.dir), []);
    cap(cannon(h.x, h.y, h.dir), []);
  };
  grow([{ x: CORE.x, y: CORE.y - 1, dir: "N" }]);
  return machines;
}

const MOMENTUM_IDS = new Set(["momentum_straight", "momentum_elbow"]);

/**
 * Reads a machine's wiring from the core: how far the Skim Pipe sits from the core (0 = none), and
 * for each sink the branch it hangs off (`trunk` without a skim, else `main` / `skim`) plus the
 * tiles between the fork and the sink (`R` = momentum, `P` = plain pipe).
 */
function wiring(machine: Placement[]): { skimAt: number; sinks: Record<string, { branch: string; tiles: string }> } {
  const cells = new Map(machine.map((p) => [`${p.x},${p.y}`, p]));
  const sinks: Record<string, { branch: string; tiles: string }> = {};
  let skimAt = 0;
  const walk = (x: number, y: number, dir: Direction, branch: string, tiles: string, depth: number) => {
    const p = cells.get(`${x},${y}`);
    if (!p || DIRECTIONS[p.rotation] !== dir) return;
    const turn = rotateDir(dir, p.flipped ? 3 : 1);
    const step = (d: Direction, b: string, t: string) => walk(x + DIR_DELTA[d].dx, y + DIR_DELTA[d].dy, d, b, t, depth + 1);
    if (p.defId === "aegis_clamp" || p.defId === "rail_cannon") {
      sinks[p.defId] = { branch, tiles };
    } else if (p.defId === "skim_pipe") {
      skimAt = depth;
      step(dir, "main", "");
      step(turn, "skim", "");
    } else if (p.defId === "momentum_elbow") {
      step(turn, branch, tiles + "R");
    } else {
      step(dir, branch, tiles + (MOMENTUM_IDS.has(p.defId) ? "R" : "P"));
    }
  };
  walk(CORE.x, CORE.y - 1, "N", "trunk", "", 1);
  return { skimAt, sinks };
}

/** Player-built twins of each rival piece used here (same physical module, pre-rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_heavy_emitter: "heavy_core",
  enemy_splitter: "splitter_wedge",
  enemy_adder: "booster_coil",
  enemy_conduit: "straight_pipe",
  enemy_elbow: "elbow_pipe",
  enemy_cannon: "rail_cannon",
  enemy_barrier: "aegis_clamp",
};

describe("Arc 2 · L3 Off the Top", () => {
  it("is tagged as the third Arc 2 level: an intro on an open 5×4 board", () => {
    expect(OFF_THE_TOP.id).toBe("arc2-03-off-the-top");
    expect(OFF_THE_TOP.name).toBe("Off the Top");
    expect(OFF_THE_TOP.subtitle).toBe("Skim one, accelerate it");
    expect(OFF_THE_TOP.arcId).toBe("arc-2");
    expect(OFF_THE_TOP.levelIndex).toBe(3);
    expect(OFF_THE_TOP.levelKind).toBe("intro");
    expect(OFF_THE_TOP.difficulty).toBe(2);
    expect([OFF_THE_TOP.boardWidth, OFF_THE_TOP.boardHeight]).toEqual([5, 4]);
    expect(OFF_THE_TOP.scriptedEvents).toEqual([]);
    expect([OFF_THE_TOP.playerMaxHp, OFF_THE_TOP.enemyMaxHp, OFF_THE_TOP.playerMaxMana]).toEqual([7, 9, 4]);
  });

  it("teaches through the rival's rhythm, not its blueprint: 3 plain landmark-only hints, and the brief never names the Skim", () => {
    expect(OFF_THE_TOP.hints).toHaveLength(3);
    expect(OFF_THE_TOP.description).toMatch(/Split-Beat/);
    expect(OFF_THE_TOP.description).not.toMatch(/skim/i);
    expect(OFF_THE_TOP.hints![0]).not.toMatch(/skim/i);
    for (const text of [OFF_THE_TOP.description, ...(OFF_THE_TOP.hints ?? [])]) {
      expect(text, text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text, text).not.toMatch(/\b(?:col(?:umn)?|row)\s*\d+\b/i);
      expect(text, text).not.toMatch(/\b(?:north|south|east|west)(?:ward)?\b/i);
      expect(text, text).not.toMatch(/time\s+spine/i);
    }
  });

  describe("legality", () => {
    it("starts from ONLY a locked Heavy Core (v = 3, so the skim reads 2 + 1, not Pulse's 1 + 1)", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(1);
      expect(s.player.board.pieces[0]).toMatchObject({ defId: "heavy_core", x: CORE.x, y: CORE.y, locked: true });
      expect(PIECE_DEFS.heavy_core.cells[0].producer).toMatchObject({ cadence: 3, value: 3 });
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(OFF_THE_TOP.enemyInitialPieces.length);
    });

    it("curates a 7-card Bin: one Skim Pipe, three momentum tiles (a single Bend), one decoy pipe, NO Splitter", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(
        [
          "skim_pipe",
          "momentum_straight",
          "momentum_straight",
          "momentum_elbow",
          "rail_cannon",
          "aegis_clamp",
          "straight_pipe",
        ].sort(),
      );
      expect(tray.filter((id) => id === "momentum_elbow")).toHaveLength(1); // ≤ 3 Bends: no ring
      for (const banned of ["splitter_wedge", "split_guard", "booster_coil", "combiner", "overclock_arm", "rail_spur"]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds The Split-Beat strictly from real Arc 1 rivalTwin hardware — NO Skim Pipe to spoil the blueprint", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = OFF_THE_TOP.enemyInitialPieces.map((p) => p.defId);
      for (const banned of ["enemy_skim_pipe", "enemy_pingpong_shuttle", "enemy_overclock_arm", "enemy_cryo", "enemy_boost_cryo"]) {
        expect(used, banned).not.toContain(banned);
      }
      expect(used.filter((id) => id === "enemy_splitter")).toHaveLength(2);
      for (const defId of new Set(used)) {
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

    it("the math of the skim: 3 → 2 + 1, and the momentum ride is value-blind (1 → 2 → 4, 2 → 3 → 5)", () => {
      expect(skimValue(3, 1)).toEqual([2, 1]);
      expect(skimValue(2, 1)).toEqual([1, 1]); // why Pulse would be a trap: indistinguishable from a Splitter
      expect(1 + 1 + 2).toBe(4);
      expect(2 + 1 + 2).toBe(5);
    });

    it("the intended rig costs 9 mana and is live by turn 3 at 4 mana per turn", () => {
      const r = play(INTENDED);
      const cost = INTENDED.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0);
      expect(cost).toBe(9);
      expect(r.builtOnTurn).toBe(3);
    });
  });

  describe("The Split-Beat's machine (static, every beat readable)", () => {
    const r = play(INTENDED); // the intended line survives long enough to watch every beat

    it("never skims: its off-beat Heavy is split 3 → 2 & 2, and the East 2 split again 2 → 1 & 1", () => {
      expect(r.skims.filter((s) => s.side === "enemy")).toEqual([]);
      expect(r.rivalSplits).toEqual(
        [3, 6, 9, 12]
          .flatMap((tick) => [
            [tick, 3, 2, 2],
            [tick + 1, 2, 1, 1],
          ])
          .filter(([tick]) => tick <= r.ticks), // the duel ends on tick 12
      );
    });

    it("guards AND strikes on the same beat: a 3-hit behind ⛨ 3 on ticks 4, 7, 10 (≡ 1 mod 3)", () => {
      expect(r.rivalHits.filter((h) => h.raw === 3).map((h) => h.tick)).toEqual([4, 7, 10]);
      expect(r.rivalShields.filter((s) => s.value === 3).map((s) => s.tick)).toEqual([4, 7, 10]);
    });

    it("its West 2 is boosted (2 → 4) into ⛨ 4 while the split-down 1 chips on ticks 5, 8, 11 (≡ 2)", () => {
      expect(r.rivalBoosts.map(([tick, from, to]) => [tick % 3, from, to])).toEqual(r.rivalBoosts.map(() => [1, 2, 4]));
      expect(r.rivalShields.filter((s) => s.value === 4).map((s) => s.tick)).toEqual([5, 8, 11]);
      expect(r.rivalHits.filter((h) => h.raw === 1).map((h) => h.tick)).toEqual([5, 8, 11]);
    });

    it("only ever deals 3s and 1s and only ever raises ⛨ 3 or ⛨ 4", () => {
      expect(new Set(r.rivalHits.map((h) => h.raw))).toEqual(new Set([1, 3]));
      expect(new Set(r.rivalShields.map((s) => s.value))).toEqual(new Set([3, 4]));
    });

    it("leaves exactly one open window per beat: the tick right before its strike (≡ 0 mod 3)", () => {
      const guarded = new Set(r.rivalShields.map((s) => s.tick % 3));
      expect(guarded).toEqual(new Set([1, 2]));
    });
  });

  describe("losing lines", () => {
    it("passive play (just the Heavy Core) loses on tick 7 (3 + 1 + 3)", () => {
      const r = play([]);
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(7);
    });

    it("SWAPPED jobs (the 2 rides into a ⛨ 5, the 1 into a 2-hit) blocks every strike but is out-ground by the chips", () => {
      const r = play(SWAPPED);
      expect(r.playerShields.every((s) => s.value === 5 && s.tick % 3 === 1)).toBe(true);
      expect(r.playerHits.every((h) => h.raw === 2 && h.blocked === 0 && h.tick % 3 === 0)).toBe(true);
      expect(r.rivalHits.filter((h) => h.raw === 3 && h.tick >= 7).every((h) => h.hpLoss === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(r.final.enemy.hp).toBe(3);
    });

    it("SWAPPED all-in (the 1 rides all three momentum tiles into the cannon) is blocked by the top-corner pylons", () => {
      const s = freshState();
      const cItem = s.tray.find((t) => t.defId === "rail_cannon")!;
      expect(placePiece(s, PIECE_DEFS, cItem.trayId, 4, 0, 0, false).ok).toBe(false);
      // Even without pylons, SWAPPED_ALL_IN loses.
      const r = play(SWAPPED_ALL_IN, {}, 1, { ...OFF_THE_TOP, playerBlockedCells: [] });
      expect(r.momentum).toContainEqual([7, 4, 7, 3]);
      expect(r.playerHits.every((h) => h.raw === 7)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
    });

    it("a plain pipe on the main (2-hits) is the decoy seam: dead on tick 14 with The Split-Beat on 3 HP", () => {
      const r = play(MAIN_SEAM);
      expect(r.playerShields.every((s) => s.value === 4)).toBe(true);
      expect(r.playerHits.every((h) => h.raw === 2 && h.blocked === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(r.final.enemy.hp).toBe(3);
    });

    it("a plain pipe in the skim chain wastes a tile: the 1 only reaches ⛨ 2 and every strike leaks → dead on tick 10", () => {
      const r = play(SKIM_SEAM);
      expect(r.momentum).toContainEqual([6, 1, 2, 1]);
      expect(r.playerShields.every((s) => s.value === 2 && s.tick % 3 === 1)).toBe(true);
      expect(r.rivalHits.filter((h) => h.raw === 3 && h.tick >= 7).every((h) => h.blocked === 2 && h.hpLoss === 1)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(10);
    });

    it("SKIM MID-CHAIN (Heavy → Rail → Skim): the skimmed 1 lands its ⛨ 4 a tick late, on the chip beat", () => {
      const r = play(SKIM_MID_CHAIN);
      // The rail's +1 goes to the whole 3 (→ 4) and the skim then keeps it on the main: 4 → 3 + 1.
      expect(r.skims.filter((s) => s.side === "player").every((s) => s.input === 4 && s.main === 3)).toBe(true);
      expect(r.playerShields.every((s) => s.value === 4 && s.tick % 3 === 2)).toBe(true);
      expect(r.rivalHits.filter((h) => h.raw === 3).every((h) => h.blocked === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(7);
    });

    it("SKIM MID-CHAIN on an all-in main breaks the streak: the Bend restarts at +1 (3 → 4, not 3 → 5)", () => {
      const r = play(SKIM_MID_CHAIN_BROKEN);
      expect(r.momentum).toContainEqual([6, 3, 4, 1]);
      expect(r.final.outcome).toBe("defeat");
    });

    it.each([
      ["Rail → Rail → Cannon: 6s in the open window", RUSH_OPEN_WINDOW, 6, 7],
      ["Rail → Rail → Bend → Cannon: 9s into its guard", RUSH_ALL_RAILS, 9, 7],
      ["Skim, every rail on the main (8s into its guard), the bare 1 in the clamp", RUSH_SKIM_MAIN, 8, 10],
    ] as const)("pure damage race (%s) loses", (_label, machine, value, deadOn) => {
      const r = play(machine, {}, 1, { ...OFF_THE_TOP, playerBlockedCells: [] });
      expect(r.playerHits.length).toBeGreaterThan(0);
      expect(r.playerHits.every((h) => h.raw === value)).toBe(true);
      expect(r.playerShields.every((s) => s.value <= 1)).toBe(true);
      // Both of The Split-Beat's 3-hits land in full.
      expect(r.rivalHits.filter((h) => h.raw === 3).every((h) => h.blocked === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(deadOn);
    });

    it("pure defense (Heavy → three momentum tiles → ⛨ 9) never scores and is ground down on tick 14", () => {
      const r = play(PURE_DEFENSE);
      expect(r.playerHits).toEqual([]);
      expect(r.playerShields.every((s) => s.value === 9 && s.tick % 3 === 1)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
    });

    it("rushing the first orb (Rail → Rail → Cannon) and then rebuilding into the Skim rig loses on tick 7", () => {
      const convert: Record<number, (s: CombatState) => CombatState> = {
        6: (s) => {
          let next = removeAt(s, 2, 2);
          next = place(next, skim(2, 2, "N"));
          next = place(next, rail(3, 2, "E"));
          return place(next, bend(4, 2, "E", "R"));
        },
        7: (s) => place(s, clamp(4, 3, "S")),
      };
      const r = play(RUSH_OPEN_WINDOW, convert);
      expect(r.playerHits[0]).toEqual({ tick: 6, raw: 6, blocked: 0, hpLoss: 6 });
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(7);
    });

    it("building the intended rig a beat late (Aegis Clamp held back to turn 8) loses on tick 7", () => {
      const withoutClamp = INTENDED.filter((p) => p.defId !== "aegis_clamp");
      const r = play(withoutClamp, { 8: (s) => place(s, clamp(4, 3, "S")) });
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(7);
    });

    it("the build may start as late as turn 4 (live for the first orb), but turn 5 or later loses", () => {
      for (const startTurn of [1, 2, 3, 4]) {
        const r = play(INTENDED, {}, startTurn);
        expect([r.final.outcome, r.ticks], `start on turn ${startTurn}`).toEqual(["victory", 12]);
      }
      for (const startTurn of [5, 6, 7]) {
        const r = play(INTENDED, {}, startTurn);
        expect(r.final.outcome, `start on turn ${startTurn}`).toBe("defeat");
      }
    });

    it("D18 Bin-dump: plausibly placing all 7 Bin cards (including the decoy Straight Pipe) loses", () => {
      // Dump A: Rail before Skim, Straight Pipe on skim branch into Bend → Rail → Clamp (all 7 cards wired).
      const dumpA = [
        rail(2, 2, "N"),
        skim(2, 1, "N"),
        cannon(2, 0, "N"),
        pipe(3, 1, "E"),
        bend(4, 1, "E", "R"),
        rail(4, 2, "S"),
        clamp(4, 3, "S"),
      ];
      expect(dumpA).toHaveLength(OFF_THE_TOP.playerTrayDefIds.length);
      expect(play(dumpA).final.outcome).toBe("defeat");

      // Dump B: Straight Pipe right on core before Skim, all 3 momentum tiles on the skim branch (all 7 cards wired).
      const dumpB = [
        pipe(2, 2, "N"),
        skim(2, 1, "N"),
        cannon(2, 0, "N"),
        rail(3, 1, "E"),
        bend(4, 1, "E", "R"),
        rail(4, 2, "S"),
        clamp(4, 3, "S"),
      ];
      expect(dumpB).toHaveLength(OFF_THE_TOP.playerTrayDefIds.length);
      expect(play(dumpB).final.outcome).toBe("defeat");
    });

    it("EVERY per-orb junction schedule that doesn't skim the first two orbs loses (skim / dead-side skim / pipe all-in)", () => {
      for (const jobs of allSequences(["K", "F", "P"] as const, 5)) {
        const r = play(FRAME, schedule(jobs));
        if (jobs[0] === "K" && jobs[1] === "K") continue;
        expect(r.final.outcome, `junction jobs ${jobs.join("")}`).toBe("defeat");
      }
    });
  });

  describe("live edits without the Skim Pipe (momentum micro)", () => {
    type Act = (s: CombatState) => CombatState;
    const at = (x: number, y: number) => (s: CombatState) => {
      const p = s.player.board.pieces.find((q) => q.x === x && q.y === y);
      if (!p) throw new Error(`No piece at (${x},${y}) on turn ${s.turn}`);
      return p;
    };
    const spin =
      (x: number, y: number, steps: number): Act =>
      (s) => {
        let next = s;
        for (let i = 0; i < steps; i++) {
          const res = rotatePiece(next, PIECE_DEFS, at(x, y)(next).instanceId, 1);
          if (!res.ok) throw new Error(`Cannot rotate (${x},${y}) on turn ${s.turn}: ${res.reason}`);
          next = res.state;
        }
        return next;
      };
    const moveTo =
      (x: number, y: number, p: Placement): Act =>
      (s) => {
        const res = movePiece(s, PIECE_DEFS, at(x, y)(s).instanceId, p.x, p.y, p.rotation, p.flipped);
        if (!res.ok) throw new Error(`Cannot move (${x},${y}) on turn ${s.turn}: ${res.reason}`);
        return res.state;
      };
    const seq =
      (...acts: Act[]): Act =>
      (s) =>
        acts.reduce((acc, a) => a(acc), s);
    const withHp = (playerMaxHp: number): EncounterDefinition => ({ ...OFF_THE_TOP, playerMaxHp });

    /** Astra's reversal: two North Rails + Cannon, both Rails spun 180° on turn 6 and back on turn 7. */
    const PING_PONG: [Placement[], Record<number, Act>] = [
      [rail(2, 2, "N"), rail(2, 1, "N")],
      {
        2: (s) => place(s, cannon(2, 0, "N")),
        6: seq(spin(2, 2, 2), spin(2, 1, 2)),
        7: seq(spin(2, 2, 2), spin(2, 1, 2)),
      },
    ];

    it("MUST LOSE (Astra's no-Skim / no-Clamp reversal): 180° rail spins are symmetric no-ops and cannot farm a ping-pong streak", () => {
      // With bidirectional momentum rails, spinning 180° cannot reverse an orb back South: the Heavy fires
      // straight North on tick 6 for 6 raw (2 unboosted rails), dealing 6 HP < 9 enemy HP → defeat on tick 7.
      const [machine, actions] = PING_PONG;
      const r = play(machine, actions);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(7);
      expect(r.final.enemy.hp).toBeGreaterThan(0);
      // Even at the old 8 HP the reversal still loses cleanly.
      const old = play(machine, actions, 1, withHp(8));
      expect(old.final.outcome).toBe("defeat");
      expect(old.final.enemy.hp).toBeGreaterThan(0);
    });

    it("why 7 HP: re-seating the spent Rail AHEAD of the orb loses on tick 7 at 7 HP", () => {
      const machine = [rail(2, 2, "N"), rail(2, 1, "N"), bend(2, 0, "N", "R"), cannon(4, 0, "E")];
      const actions = { 6: moveTo(2, 2, rail(3, 0, "E")) };
      const r = play(machine, actions, 1, { ...OFF_THE_TOP, playerBlockedCells: [] });
      expect(r.playerHits).toEqual([]);
      expect([r.final.outcome, r.ticks]).toEqual(["defeat", 7]);
    });

    it("without ANY Clamp nothing wins at 7 HP: you're dead on tick 7, and one Heavy orb tops out at 6 net by then", () => {
      // Only the first Heavy (on the core tile at tick 4) can reach a cannon by tick 7: after n tiles
      // it lands on tick 4 + n worth at most 3 + (1 + … + n), minus that tick's guard (⛨ 4, —, ⛨ 3).
      const guard: Record<number, number> = { 5: 4, 6: 0, 7: 3 };
      const best = Math.max(...[1, 2, 3].map((n) => 3 + (n * (n + 1)) / 2 - guard[4 + n]));
      expect(best).toBe(6);
      expect(best).toBeLessThan(OFF_THE_TOP.enemyMaxHp);
      expect(play([]).ticks).toBe(7);
    });

    it("no-Skim 'late Clamp on the core tile + re-seated Bend at (4,0)' is blocked by the top-corner pylons", () => {
      const s = freshState();
      const bendItem = s.tray.find((t) => t.defId === "momentum_elbow")!;
      expect(placePiece(s, PIECE_DEFS, bendItem.trayId, 4, 0, 1, false).ok).toBe(false);
      expect(placePiece(s, PIECE_DEFS, bendItem.trayId, 0, 0, 1, false).ok).toBe(false);
    });
  });

  describe("winning lines", () => {
    it.each([
      ["skim East, Bend South", SKIM_EAST_BEND_SOUTH],
      ["skim East, Bend North", SKIM_EAST_BEND_NORTH],
      ["skim East, Bend first", SKIM_EAST_BEND_FIRST],
      ["skim West, Bend South", SKIM_WEST_BEND_SOUTH],
      ["skim West, Bend North", SKIM_WEST_BEND_NORTH],
      ["skim West, Bend first", SKIM_WEST_BEND_FIRST],
    ] as const)("Skim → main 2 → Rail → Cannon, skimmed 1 → 2 momentum tiles → Clamp (%s), wins on tick 12 at 1 HP", (_label, machine) => {
      const r = play(machine);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(12);
      expect(r.ticks).toBeGreaterThanOrEqual(8);
      expect(r.ticks).toBeLessThanOrEqual(12);
      expect(r.final.enemy.hp).toBe(0);
      expect(r.final.player.hp).toBe(1);
      // Every Heavy 3 is skimmed right on the core: 2 + 1 …
      const mine = r.skims.filter((s) => s.side === "player");
      expect(mine.map((s) => s.tick)).toEqual([5, 8, 11]);
      for (const s of mine) expect(s).toMatchObject({ input: 3, main: 2, skimmed: 1 });
      // … the tiny 1 gets the full ride: 1 → 2 → 4 …
      for (const tick of [5, 8, 11]) {
        expect(r.momentum).toContainEqual([tick, 1, 2, 1]);
        expect(r.momentum).toContainEqual([tick + 1, 2, 4, 2]);
        expect(r.momentum).toContainEqual([tick, 2, 3, 1]); // the main 2 → 3
      }
      // … and lands as ⛨ 4 WITH The Split-Beat's 3-hit, eating all of it …
      expect(r.playerShields).toEqual([7, 10].map((tick) => ({ tick, value: 4 })));
      expect(r.rivalHits.filter((h) => h.raw === 3)).toEqual([
        { tick: 4, raw: 3, blocked: 0, hpLoss: 3 },
        { tick: 7, raw: 3, blocked: 3, hpLoss: 0 },
        { tick: 10, raw: 3, blocked: 3, hpLoss: 0 },
      ]);
      // … while the main 2 → 3 lands in the open window, the tick before each strike.
      expect(r.playerHits).toEqual([6, 9, 12].map((tick) => ({ tick, raw: 3, blocked: 0, hpLoss: 3 })));
    });

    it("on the intended frame, only skimming wins: the first two orbs must both be skimmed toward the rails", () => {
      const winners: Job[][] = [];
      for (const jobs of allSequences(["K", "F", "P"] as const, 5)) {
        const r = play(FRAME, schedule(jobs));
        if (r.final.outcome !== "victory") continue;
        winners.push(jobs);
        expect(jobs.slice(0, 2), jobs.join("")).toEqual(["K", "K"]);
        expect(r.ticks, jobs.join("")).toBe(12);
      }
      expect(winners.some((j) => j.join("") === "KKKKK")).toBe(true);
    });

    it("of every static machine the Bin can build, exactly the 6 intended layouts win", () => {
      const machines = allStaticMachines();
      expect(machines.length).toBeGreaterThan(2000);
      const winners: Array<{ machine: Placement[]; ticks: number; hp: number }> = [];
      for (const machine of machines) {
        const r = play(machine);
        if (r.final.outcome === "victory") winners.push({ machine, ticks: r.ticks, hp: r.final.player.hp });
      }
      expect(winners).toHaveLength(6);
      const sides = new Set<string>();
      for (const { machine, ticks, hp } of winners) {
        const label = machine.map((p) => `${p.defId}@${p.x},${p.y}`).join(" ");
        const { skimAt, sinks } = wiring(machine);
        // Skim right on the core, so it never breaks a streak …
        expect(skimAt, label).toBe(1);
        // … the main 2 rides exactly one rail into the cannon …
        expect(sinks.rail_cannon, label).toEqual({ branch: "main", tiles: "R" });
        // … and the skimmed 1 rides two momentum tiles into the clamp.
        expect(sinks.aegis_clamp, label).toEqual({ branch: "skim", tiles: "RR" });
        expect(machine.some((p) => p.defId === "straight_pipe"), label).toBe(false);
        expect([ticks, hp], label).toEqual([12, 1]);
        sides.add(machine.find((p) => p.defId === "skim_pipe")!.flipped ? "skim West" : "skim East");
      }
      // Both mirror layouts are valid.
      expect(sides).toEqual(new Set(["skim East", "skim West"]));
    });
  });
});
