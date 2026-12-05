import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { DIRECTIONS, DIR_DELTA, getFootprint, opposite, rotateCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { DOUBLE_TIME } from "./l04_double_time";

/** Generous horizon: every line here is decided by tick 17. */
const HORIZON = 24;
const CORE = { x: 1, y: 3 };
const RAIL = { x: 1, y: 2 };
/** The locked Overclock Arm's 2× multiplier (anchor), its elbow, and its Armor counterweight. */
const ARM = { x: 2, y: 1 };
const ARM_ELBOW = { x: 3, y: 1 };
const ARM_WEIGHT = { x: 2, y: 0 };
const DEAD_SOCKET = { x: 2, y: 2 };
/** The socket between the rail and the 2× (`?` in the docs), and the cells after the Arm's elbow. */
const SOCKET = { x: 1, y: 1 };
const X = { x: 3, y: 2 };
const Y = { x: 4, y: 2 };

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

/*
 * Placement vocabulary: in-line pieces (cannon) face the direction the orb TRAVELS when it enters; the
 * Momentum Bend and Elbow Pipe then turn Right (clockwise) or Left.
 */
const rot = (dir: Direction) => DIRECTIONS.indexOf(dir) as Rotation;
const corner = (defId: string) => (x: number, y: number, dir: Direction, turn: "R" | "L"): Placement => ({
  defId,
  x,
  y,
  rotation: rot(dir),
  flipped: turn === "L",
});
const bend = corner("momentum_elbow");
const pipe = corner("elbow_pipe");
const cannon = (x: number, y: number, dir: Direction): Placement => ({
  defId: "rail_cannon",
  x,
  y,
  rotation: rot(dir),
  flipped: false,
});
const labelOf = (m: Placement[]) => m.map((p) => `${p.defId}@${p.x},${p.y}r${p.rotation}${p.flipped ? "f" : ""}`).join(" ");

function freshState(): CombatState {
  return createCombatState(DOUBLE_TIME, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function pieceAt(state: CombatState, x: number, y: number) {
  const piece = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece anchored at (${x},${y})`);
  return piece;
}

function pieceOf(state: CombatState, defId: string) {
  const piece = state.player.board.pieces.find((p) => p.defId === defId);
  if (!piece) throw new Error(`No player "${defId}" on the board`);
  return piece;
}

function must<T extends { ok: boolean }>(res: T, what: string): Extract<T, { ok: true }> {
  if (!res.ok) throw new Error(`${what}: ${(res as unknown as { reason: string }).reason}`);
  return res as Extract<T, { ok: true }>;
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
  builtOnTurn: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  rivalShields: Array<{ tick: number; value: number; x: number }>;
  transforms: Array<{ tick: number; side: string; x: number; y: number; orbId: number; from: number; to: number }>;
  spills: Array<{ tick: number; side: string; value: number; fromX: number; fromY: number; dir: Direction; reason: string }>;
}

type Action = (s: CombatState) => CombatState;

/**
 * Builds `machine` in order, as fast as the mana allows (turn `startTurn` onward), then lets it run.
 * `actions[turn]` is applied during that turn's action phase, after the build step.
 * Turn `n` is followed by tick `n`.
 */
function play(machine: Placement[], actions: Record<number, Action> = {}, startTurn = 1): RunLog {
  let state = freshState();
  const queue = [...machine];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    rivalHits: [],
    rivalShields: [],
    transforms: [],
    spills: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    while (state.turn >= startTurn && queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
      state = place(state, queue.shift()!);
      if (queue.length === 0) log.builtOnTurn = state.turn;
    }
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, DOUBLE_TIME);
    const tick = ++log.ticks;
    record(log, tick, r.events);
    state = r.nextState;
  }
  log.final = state;
  return log;
}

function record(log: RunLog, tick: number, events: TickEvent[]) {
  for (const e of events) {
    if (e.type === "damage") {
      const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
      (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
    }
    if (e.type === "shield" && e.side === "enemy") log.rivalShields.push({ tick, value: e.value, x: e.x });
    if (e.type === "transform") {
      log.transforms.push({ tick, side: e.side, x: e.x, y: e.y, orbId: e.orbId, from: e.fromValue, to: e.toValue });
    }
    if (e.type === "orb_spill") {
      log.spills.push({ tick, side: e.side, value: e.value, fromX: e.fromX, fromY: e.fromY, dir: e.dir, reason: e.reason });
    }
  }
}

/** The Arm's 2× steps in a run (player side). */
const doublings = (r: RunLog) => r.transforms.filter((t) => t.side === "player" && t.x === ARM.x && t.y === ARM.y);

// ---------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------

/** RIGHT order: Bend in the socket (turning East into the 2×), Cannon under the Arm's elbow. 3 mana. */
const RIGHT = [bend(SOCKET.x, SOCKET.y, "N", "R"), cannon(X.x, X.y, "S")];
/** RIGHT order with the Pipe as a spare corner after the elbow: one tile longer. */
const RIGHT_SPARE = [bend(SOCKET.x, SOCKET.y, "N", "R"), pipe(X.x, X.y, "S", "L"), cannon(Y.x, Y.y, "E")];
/** WRONG order: Pipe in the socket, Bend after the Arm's elbow (turning East), Cannon at the end. 4 mana. */
const WRONG = [pipe(SOCKET.x, SOCKET.y, "N", "R"), bend(X.x, X.y, "S", "L"), cannon(Y.x, Y.y, "E")];
/** Skip the Bend: rail → pipe → 2× → elbow → cannon (6). */
const PIPE_ONLY = [pipe(SOCKET.x, SOCKET.y, "N", "R"), cannon(X.x, X.y, "S")];
/** Skip the Arm: rail → Bend (turning West, away from the 2×) → cannon (5). */
const BEND_ONLY = [bend(SOCKET.x, SOCKET.y, "N", "L"), cannon(0, 1, "W")];
/** Skip both: rail → cannon (3). */
const RAIL_ONLY = [cannon(SOCKET.x, SOCKET.y, "N")];

/** The observed-bounce fix: pull the Pipe, move the Bend into the socket and the Cannon under the elbow. */
const rebuildRight: Action = (s) => {
  let t = must(removePiece(s, PIECE_DEFS, pieceOf(s, "elbow_pipe").instanceId), "remove pipe").state;
  const b = RIGHT[0];
  t = must(movePiece(t, PIECE_DEFS, pieceOf(t, "momentum_elbow").instanceId, b.x, b.y, b.rotation, b.flipped), "move bend").state;
  const c = RIGHT[1];
  t = must(movePiece(t, PIECE_DEFS, pieceOf(t, "rail_cannon").instanceId, c.x, c.y, c.rotation, c.flipped), "move cannon").state;
  return t;
};

// ---------------------------------------------------------------------------
// Exhaustive static machines
// ---------------------------------------------------------------------------

/**
 * Every chain the Bin can grow from the locked rail's output: each open head is left empty (the orb
 * spills) or capped with the Momentum Bend, the Elbow Pipe, or the Rail Cannon (any pose that accepts the
 * orb). A head that lands on the locked Arm runs through it (2× → elbow) when its port accepts the orb.
 * Pieces off the orb's path can't change anything here (no Cryo, no shared state), so this covers every
 * static board the Bin can build.
 */
function allStaticMachines(): Placement[][] {
  const inventory: Record<string, number> = {};
  for (const id of DOUBLE_TIME.playerTrayDefIds) inventory[id] = (inventory[id] ?? 0) + 1;
  const starterCells = DOUBLE_TIME.playerStarterPieces.flatMap((p) =>
    getFootprint(PIECE_DEFS[p.defId], p.x, p.y, p.rotation as Rotation, !!p.flipped),
  );
  const occupied = new Set([
    ...starterCells.map((c) => `${c.x},${c.y}`),
    ...(DOUBLE_TIME.playerBlockedCells ?? []).map((c) => `${c.x},${c.y}`),
  ]);
  const armSpec = DOUBLE_TIME.playerStarterPieces.find((p) => p.defId === "overclock_arm")!;
  const armCells = getFootprint(PIECE_DEFS.overclock_arm, armSpec.x, armSpec.y, armSpec.rotation as Rotation, !!armSpec.flipped);
  const parts: Placement[] = [];
  const machines: Placement[][] = [];
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < DOUBLE_TIME.boardWidth && y < DOUBLE_TIME.boardHeight;
  const outputOf = (ports: Record<Direction, string>) => DIRECTIONS.find((d) => ports[d] === "output");

  /** Follows the orb through a piece's own cells until it leaves the piece. */
  const trace = (cells: ReturnType<typeof getFootprint>, x: number, y: number): [number, number, Direction] | null => {
    let cur = cells.find((c) => c.x === x && c.y === y)!;
    for (;;) {
      const out = outputOf(cur.ports);
      if (!out) return null;
      const nx = cur.x + DIR_DELTA[out].dx;
      const ny = cur.y + DIR_DELTA[out].dy;
      const own = cells.find((c) => c.x === nx && c.y === ny);
      if (own && own.ports[opposite(out)] === "input") {
        cur = own;
        continue;
      }
      return [nx, ny, out];
    }
  };

  const grow = (x: number, y: number, dir: Direction) => {
    machines.push([...parts]); // leave the head empty
    const entry = opposite(dir);
    const arm = armCells.find((c) => c.x === x && c.y === y);
    if (arm) {
      if (arm.ports[entry] !== "input") return;
      const n = trace(armCells, x, y);
      if (n) grow(...n);
      return;
    }
    if (!inside(x, y) || occupied.has(`${x},${y}`)) return;
    const tryPiece = (p: Placement) => {
      if (!inventory[p.defId]) return;
      const cells = getFootprint(PIECE_DEFS[p.defId], p.x, p.y, p.rotation, p.flipped);
      const head = cells[0];
      if (head.ports[entry] !== "input") return;
      inventory[p.defId]--;
      occupied.add(`${x},${y}`);
      parts.push(p);
      const n = p.defId === "rail_cannon" ? null : trace(cells, x, y);
      if (n) grow(...n);
      else machines.push([...parts]);
      parts.pop();
      occupied.delete(`${x},${y}`);
      inventory[p.defId]++;
    };
    for (let r = 0; r < 4; r++) {
      for (const flipped of [false, true]) {
        tryPiece({ defId: "momentum_elbow", x, y, rotation: r as Rotation, flipped });
        tryPiece({ defId: "elbow_pipe", x, y, rotation: r as Rotation, flipped });
        if (!flipped) tryPiece({ defId: "rail_cannon", x, y, rotation: r as Rotation, flipped });
      }
    }
  };
  grow(SOCKET.x, SOCKET.y, "N");
  // Each machine once (an emptied head and a dead-end are the same board).
  const seen = new Set<string>();
  return machines.filter((m) => {
    const key = labelOf(m);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Free cells reachable from `start` (4-neighbour flood fill around starters and blocked cells). */
function freeRegion(start: { x: number; y: number }): Set<string> {
  const walls = new Set([
    ...DOUBLE_TIME.playerStarterPieces.flatMap((p) =>
      getFootprint(PIECE_DEFS[p.defId], p.x, p.y, p.rotation as Rotation, !!p.flipped).map((c) => `${c.x},${c.y}`),
    ),
    ...(DOUBLE_TIME.playerBlockedCells ?? []).map((c) => `${c.x},${c.y}`),
  ]);
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const c = stack.pop()!;
    const key = `${c.x},${c.y}`;
    if (seen.has(key) || walls.has(key)) continue;
    if (c.x < 0 || c.y < 0 || c.x >= DOUBLE_TIME.boardWidth || c.y >= DOUBLE_TIME.boardHeight) continue;
    seen.add(key);
    for (const d of DIRECTIONS) stack.push({ x: c.x + DIR_DELTA[d].dx, y: c.y + DIR_DELTA[d].dy });
  }
  return seen;
}

// ---------------------------------------------------------------------------
// Live-edit fuzzing
// ---------------------------------------------------------------------------

/** Deterministic PRNG (mulberry32). */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One random edit (place / rotate / flip / move / remove) on ANY player piece, the locked starters
 * included: illegal picks are skipped, and edits on a locked piece must be refused.
 */
function randomEdit(state: CombatState, rand: () => number): CombatState {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const x = Math.floor(rand() * DOUBLE_TIME.boardWidth);
  const y = Math.floor(rand() * DOUBLE_TIME.boardHeight);
  const r = Math.floor(rand() * 4) as Rotation;
  const f = rand() < 0.5;
  const all = state.player.board.pieces;
  const roll = rand();
  if (roll < 0.3 && state.tray.length > 0) {
    const res = placePiece(state, PIECE_DEFS, pick(state.tray).trayId, x, y, r, f);
    return res.ok ? res.state : state;
  }
  const target = pick(all);
  let res;
  if (roll < 0.6) res = rotatePiece(state, PIECE_DEFS, target.instanceId, rand() < 0.5 ? 1 : 3);
  else if (roll < 0.75) res = flipPiece(state, PIECE_DEFS, target.instanceId);
  else if (roll < 0.88) res = movePiece(state, PIECE_DEFS, target.instanceId, x, y, r, f);
  else res = removePiece(state, PIECE_DEFS, target.instanceId);
  if (target.locked) expect(res.ok, `edit on locked ${target.defId}`).toBe(false);
  return res.ok ? res.state : state;
}

// ---------------------------------------------------------------------------
// Honest rival hardware
// ---------------------------------------------------------------------------

/** Player-built twin of each rival piece, and the quarter turns between them. */
const TWIN_OF: Record<string, { id: string; rotation: Rotation }> = {
  enemy_emitter: { id: "pulse_core", rotation: 2 },
  enemy_elbow: { id: "elbow_pipe", rotation: 2 },
  enemy_overclock_arm: { id: "overclock_arm", rotation: 1 },
  enemy_momentum_straight: { id: "momentum_straight", rotation: 2 },
  enemy_momentum_elbow: { id: "momentum_elbow", rotation: 2 },
  enemy_adder: { id: "booster_coil", rotation: 2 },
  enemy_barrier: { id: "aegis_clamp", rotation: 2 },
  enemy_cannon: { id: "rail_cannon", rotation: 2 },
};

describe("Arc 2 · L4 Double Time", () => {
  it("is tagged as the fourth Arc 2 level: an intro on a small 5×4 board", () => {
    expect(DOUBLE_TIME.id).toBe("arc2-04-double-time");
    expect(DOUBLE_TIME.name).toBe("Double Time");
    expect(DOUBLE_TIME.subtitle).toBe("Add first, double last");
    expect(DOUBLE_TIME.arcId).toBe("arc-2");
    expect(DOUBLE_TIME.levelIndex).toBe(4);
    expect(DOUBLE_TIME.levelKind).toBe("intro");
    expect(DOUBLE_TIME.difficulty).toBe(3);
    expect([DOUBLE_TIME.boardWidth, DOUBLE_TIME.boardHeight]).toEqual([5, 4]);
    expect(DOUBLE_TIME.scriptedEvents).toEqual([]);
    expect([DOUBLE_TIME.playerMaxHp, DOUBLE_TIME.enemyMaxHp, DOUBLE_TIME.playerMaxMana]).toEqual([54, 6, 4]);
  });

  it("briefing names both teaching lanes by their endpoints and claims only what the board does", () => {
    const d = DOUBLE_TIME.description;
    expect(d).toContain("far-right Clamp");
    expect(d).toContain("Cannon");
    expect(d).toContain("(2 + 1 + 2) × 2 = 10");
    expect(d).toContain("(2 + 1) × 2 + 1 = 7");
    expect(d).toContain("⛨ 7 on every beat from tick 4");
  });

  describe("legality", () => {
    it("starts from a locked Pulse Core → Momentum Rail and a locked, pre-placed Overclock Arm, plus a dead socket", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(3);
      expect(pieceAt(s, CORE.x, CORE.y)).toMatchObject({ defId: "pulse_core", rotation: 0, locked: true });
      expect(pieceAt(s, RAIL.x, RAIL.y)).toMatchObject({ defId: "momentum_straight", rotation: 0, locked: true });
      expect(pieceAt(s, ARM.x, ARM.y)).toMatchObject({ defId: "overclock_arm", rotation: 0, locked: true });
      // The Arm's 2× takes the socket's orb from the West, fires East into its elbow, which turns South.
      const [mult, elbow, weight] = getFootprint(PIECE_DEFS.overclock_arm, ARM.x, ARM.y, 0, false);
      expect([mult.x, mult.y, mult.ports.W, mult.ports.S, mult.ports.E]).toEqual([ARM.x, ARM.y, "input", "input", "output"]);
      expect([elbow.x, elbow.y, elbow.ports.W, elbow.ports.S]).toEqual([ARM_ELBOW.x, ARM_ELBOW.y, "input", "output"]);
      expect([weight.x, weight.y]).toEqual([ARM_WEIGHT.x, ARM_WEIGHT.y]);
      expect(DOUBLE_TIME.playerBlockedCells).toEqual([DEAD_SOCKET]);
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(DOUBLE_TIME.enemyInitialPieces.length);
    });

    it("curates a 3-card Bin: ONE Momentum Bend, ONE Elbow Pipe and a Rail Cannon — no second Arm, nothing that closes a loop", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(["elbow_pipe", "momentum_elbow", "rail_cannon"]);
      for (const banned of [
        "overclock_arm",
        "combiner",
        "straight_pipe",
        "momentum_straight",
        "splitter_wedge",
        "booster_coil",
        "momentum_bar",
        "flywheel_base",
      ]) {
        expect(DOUBLE_TIME.playerTrayDefIds, banned).not.toContain(banned);
      }
    });

    it("the locked starters refuse every edit: rotate, flip, move, remove", () => {
      const s = freshState();
      for (const at of [CORE, RAIL, ARM]) {
        const p = pieceAt(s, at.x, at.y);
        expect(rotatePiece(s, PIECE_DEFS, p.instanceId, 1)).toMatchObject({ ok: false, reason: "Piece is locked" });
        expect(rotatePiece(s, PIECE_DEFS, p.instanceId, 3).ok).toBe(false);
        expect(flipPiece(s, PIECE_DEFS, p.instanceId).ok).toBe(false);
        expect(movePiece(s, PIECE_DEFS, p.instanceId, 3, 0).ok).toBe(false);
        expect(removePiece(s, PIECE_DEFS, p.instanceId).ok).toBe(false);
      }
    });

    it("nothing can be placed on the dead socket under the 2× (no 2×2 doubling ring)", () => {
      const s = freshState();
      for (const item of s.tray) {
        for (let r = 0; r < 4; r++) {
          for (const f of [false, true]) {
            expect(placePiece(s, PIECE_DEFS, item.trayId, DEAD_SOCKET.x, DEAD_SOCKET.y, r as Rotation, f).ok).toBe(false);
          }
        }
      }
    });

    it("the locked column splits the board: the free cells before the 2× never touch the cells after it", () => {
      const before = freeRegion(SOCKET);
      const after = freeRegion(X);
      expect([...before].sort()).toEqual(["0,0", "0,1", "0,2", "0,3", "1,0", "1,1"]);
      expect(after.has(`${Y.x},${Y.y}`)).toBe(true);
      for (const cell of after) expect(before.has(cell), cell).toBe(false);
    });

    it("builds Double-Down strictly from real rivalTwin hardware, including two Overclock Arms", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = DOUBLE_TIME.enemyInitialPieces.map((p) => p.defId);
      expect(used.filter((id) => id === "enemy_overclock_arm")).toHaveLength(2);
      for (const defId of new Set(used)) {
        expect(rivalIds.has(defId), defId).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twinRef = TWIN_OF[defId];
        expect(twinRef, `${defId} has a player twin`).toBeDefined();
        const twin = PIECE_DEFS[twinRef.id];
        expect(def.name).toBe(twin.name);
        expect(def.shortLabel).toBe(twin.shortLabel);
        // Same physical module, pre-rotated (tuning patches like rival fire-on-tick-1 aside).
        expect(def.cells.map((c) => ({ dx: c.dx, dy: c.dy, kind: c.kind, ports: c.ports }))).toEqual(
          twin.cells.map((c) => {
            const r = rotateCellDef(c, twinRef.rotation);
            return { dx: r.dx, dy: r.dy, kind: r.kind, ports: r.ports };
          }),
        );
      }
    });

    it("the math of the order: (2 + 1 + 2) × 2 = 10, but (2 + 1) × 2 + 1 = 7 — the Arm's elbow resets the streak", () => {
      expect((2 + 1 + 2) * 2).toBe(10);
      expect((2 + 1) * 2 + 1).toBe(7);
    });

    it("both orders fit and are live on turn 1: the right one costs 3 mana, the wrong one 4", () => {
      const cost = (m: Placement[]) => m.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0);
      expect(cost(RIGHT)).toBe(3);
      expect(cost(WRONG)).toBe(4);
      expect(play(RIGHT).builtOnTurn).toBe(1);
      expect(play(WRONG).builtOnTurn).toBe(1);
    });
  });

  describe("Double-Down's machine (static, every beat readable)", () => {
    const r = play(RIGHT); // the intended line lives long enough to watch every lane
    const at = (x: number, y: number) => r.transforms.filter((t) => t.side === "enemy" && t.x === x && t.y === y);

    it("lane A (far-right Clamp) DOUBLES FIRST: 2 → 2× 4 → bend 5 → rail 7 → ⛨ 7 on even ticks 4, 6, 8", () => {
      expect(at(3, 0).length).toBeGreaterThan(0);
      expect(at(3, 0).every((t) => t.from === 2 && t.to === 4)).toBe(true);
      expect(at(4, 1).every((t) => t.from === 4 && t.to === 5)).toBe(true);
      expect(at(4, 2).every((t) => t.from === 5 && t.to === 7)).toBe(true);
      expect(r.rivalShields.filter((s) => s.x === 4)).toEqual([4, 6, 8].map((tick) => ({ tick, value: 7, x: 4 })));
    });

    it("lane B (the Cannon) ACCELERATES FIRST: 2 → rail 3 → bend 5 → 2× 10 → a 10-hit on ticks 6 and 8", () => {
      expect(at(1, 1).every((t) => t.from === 2 && t.to === 3)).toBe(true);
      expect(at(1, 2).every((t) => t.from === 3 && t.to === 5)).toBe(true);
      expect(at(2, 2).every((t) => t.from === 5 && t.to === 10)).toBe(true);
      expect(r.rivalHits).toEqual([6, 8].map((tick) => ({ tick, raw: 10, blocked: 0, hpLoss: 10 })));
    });

    it("lane D (far-left cover) covers the odd beats: 2 → +2 4 → rail 5 → bend 7 → ⛨ 7 on ticks 5, 7, 9", () => {
      expect(at(0, 1).every((t) => t.from === 2 && t.to === 4)).toBe(true);
      expect(at(0, 2).every((t) => t.from === 4 && t.to === 5)).toBe(true);
      expect(at(0, 3).every((t) => t.from === 5 && t.to === 7)).toBe(true);
      expect(r.rivalShields.filter((s) => s.x === 1)).toEqual([5, 7, 9].map((tick) => ({ tick, value: 7, x: 1 })));
    });

    it("holds exactly ONE ⛨ 7 on every tick from tick 4 on (no gaps, no stacking), and nothing before", () => {
      const long = play([]); // passive: watch every beat until the rival wins
      for (let tick = 4; tick <= long.ticks; tick++) {
        expect(long.rivalShields.filter((s) => s.tick === tick).map((s) => s.value), `tick ${tick}`).toEqual([7]);
      }
      expect(long.rivalShields.filter((s) => s.tick < 4)).toEqual([]);
      expect(long.rivalHits.map((h) => h.tick)).toEqual([6, 8, 10, 12, 14, 16]);
    });
  });

  describe("winning lines", () => {
    it("add first, double last (Bend in the socket): two 10s punch through ⛨ 7 → victory on tick 9 at 34 HP", () => {
      const r = play(RIGHT);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(9);
      expect(r.final.enemy.hp).toBe(0);
      expect(r.final.player.hp).toBe(34);
      const mine = r.transforms.filter((t) => t.side === "player");
      expect(mine.filter((t) => t.x === RAIL.x && t.y === RAIL.y).every((t) => t.from === 2 && t.to === 3)).toBe(true);
      expect(mine.filter((t) => t.x === SOCKET.x && t.y === SOCKET.y).every((t) => t.from === 3 && t.to === 5)).toBe(true);
      expect(doublings(r).length).toBeGreaterThanOrEqual(2);
      expect(doublings(r).every((t) => t.from === 5 && t.to === 10)).toBe(true);
      expect(r.playerHits).toEqual([7, 9].map((tick) => ({ tick, raw: 10, blocked: 7, hpLoss: 3 })));
    });

    it("same order with the Pipe as a spare corner after the elbow: one tile slower → victory on tick 10 at 24 HP", () => {
      const r = play(RIGHT_SPARE);
      expect([r.final.outcome, r.ticks, r.final.player.hp]).toEqual(["victory", 10, 24]);
      expect(r.playerHits).toEqual([8, 10].map((tick) => ({ tick, raw: 10, blocked: 7, hpLoss: 3 })));
    });

    it("OBSERVED-BOUNCE RECOVERY: wrong order, watch the 7 bounce on tick 8, rebuild on turn 9 → victory on tick 15 at 4 HP", () => {
      const r = play(WRONG, { 9: rebuildRight });
      // The bounce the player watches: 2 → 3 → pipe 3 → 2× 6 → elbow → bend 7 → ⛨ 7 on tick 8.
      expect(r.playerHits[0]).toEqual({ tick: 8, raw: 7, blocked: 7, hpLoss: 0 });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(15);
      expect(r.final.player.hp).toBe(4);
      expect(r.playerHits.filter((h) => h.hpLoss > 0)).toEqual([13, 15].map((tick) => ({ tick, raw: 10, blocked: 7, hpLoss: 3 })));
    });

    it("the right rig built late still wins up to turn 10 (the same window as the observed-bounce rebuild)", () => {
      const results = [];
      for (let start = 1; start <= 12; start++) {
        const r = play(RIGHT, {}, start);
        results.push([start, r.final.outcome, r.ticks]);
      }
      expect(results).toEqual([
        [1, "victory", 9],
        [2, "victory", 9],
        [3, "victory", 9],
        [4, "victory", 9],
        [5, "victory", 11],
        [6, "victory", 11],
        [7, "victory", 13],
        [8, "victory", 13],
        [9, "victory", 15],
        [10, "victory", 15],
        [11, "defeat", 16],
        [12, "defeat", 16],
      ]);
    });
  });

  describe("losing lines", () => {
    it("passive play (just the starters) deals nothing and loses on tick 16", () => {
      const r = play([]);
      expect(r.playerHits).toEqual([]);
      expect(r.spills.filter((s) => s.side === "player").every((s) => s.value === 3)).toBe(true);
      expect([r.final.outcome, r.ticks]).toEqual(["defeat", 16]);
    });

    it("WRONG order (Pipe in the socket, Bend after the Arm's elbow): every 7 bounces off ⛨ 7 → dead on tick 16", () => {
      const r = play(WRONG);
      expect(r.transforms.filter((t) => t.side === "player").map((t) => [t.x, t.y, t.from, t.to])).toEqual(
        expect.arrayContaining([
          [RAIL.x, RAIL.y, 2, 3],
          [ARM.x, ARM.y, 3, 6],
          [X.x, X.y, 6, 7],
        ]),
      );
      expect(r.playerHits).toEqual([8, 10, 12, 14, 16].map((tick) => ({ tick, raw: 7, blocked: 7, hpLoss: 0 })));
      expect([r.final.outcome, r.ticks, r.final.enemy.hp]).toEqual(["defeat", 16, 6]);
    });

    it("rebuilding one orb too late (turn 11) after the bounce: the first 10 lands on tick 15, dead on tick 16", () => {
      const r = play(WRONG, { 11: rebuildRight });
      expect(r.playerHits.filter((h) => h.hpLoss > 0)).toEqual([{ tick: 15, raw: 10, blocked: 7, hpLoss: 3 }]);
      expect([r.final.outcome, r.ticks, r.final.enemy.hp]).toEqual(["defeat", 16, 3]);
    });

    it.each([
      ["Pipe into the Arm, no Bend (6)", PIPE_ONLY, 6, [7, 9, 11, 13, 15]],
      ["Bend only, turned away from the Arm (5)", BEND_ONLY, 5, [5, 7, 9, 11, 13, 15]],
      ["Cannon straight on the rail (3)", RAIL_ONLY, 3, [4, 6, 8, 10, 12, 14, 16]],
    ] as const)("%s: every orb bounces off ⛨ 7 → dead on tick 16", (_l, machine, value, ticks) => {
      const r = play([...machine]);
      expect(r.playerHits).toEqual(ticks.map((tick) => ({ tick, raw: value, blocked: value, hpLoss: 0 })));
      expect([r.final.outcome, r.ticks]).toEqual(["defeat", 16]);
    });

    it("a Bend turned back toward the locked rail can't bounce the orb: it spills on the rail's output side", () => {
      // Orb sits in the socket's Bend after tick 4; turn it to face South (back into the rail) on turn 5.
      const r = play(RIGHT, { 5: (s) => must(rotatePiece(s, PIECE_DEFS, pieceAt(s, SOCKET.x, SOCKET.y).instanceId, 1), "rotate").state });
      expect(r.spills).toContainEqual({ tick: 5, side: "player", value: 5, fromX: SOCKET.x, fromY: SOCKET.y, dir: "S", reason: "port_mismatch" });
    });
  });

  describe("anti-cheese proofs", () => {
    const machines = allStaticMachines();

    it("of every static machine the Bin can build, only the two Bend-in-the-socket rigs win", () => {
      expect(machines.length).toBeGreaterThan(20);
      const winners: string[] = [];
      for (const machine of machines) {
        const r = play(machine);
        if (r.final.outcome !== "victory") {
          expect([r.final.outcome, r.ticks], labelOf(machine)).toEqual(["defeat", 16]);
          continue;
        }
        winners.push(labelOf(machine));
      }
      expect([...winners].sort()).toEqual([labelOf(RIGHT), labelOf(RIGHT_SPARE)].sort());
    });

    it("every static machine tops out at 7 unless the Bend sits before the 2× — and only a 10 ever deals damage (3)", () => {
      const values = new Set<number>();
      for (const machine of machines) {
        const r = play(machine);
        const bendFirst = machine.some((p) => p.defId === "momentum_elbow" && p.x === SOCKET.x && p.y === SOCKET.y && p.rotation === 0 && !p.flipped);
        for (const h of r.playerHits) {
          values.add(h.raw);
          if (!bendFirst) expect(h.raw, labelOf(machine)).toBeLessThanOrEqual(7);
          expect(h.hpLoss, `${labelOf(machine)}: ${h.raw} on tick ${h.tick}`).toBe(h.raw === 10 ? 3 : 0);
        }
      }
      expect([...values].sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 10]);
    });

    it("ARM-RELOCATION DOUBLE-DIP is dead: with a 7 resting in the Bend, the Arm can't be removed, moved, turned or re-bought", () => {
      // Wrong order: after tick 7 the 7 rests in the Bend at X (one tick before it would bounce).
      let probe: CombatState | null = null;
      play(WRONG, {
        8: (s) => {
          probe = s;
          return s;
        },
      });
      const s = probe!;
      const bendCell = pieceAt(s, X.x, X.y).cellStates[0];
      expect(bendCell.orb?.value).toBe(7);
      const arm = pieceAt(s, ARM.x, ARM.y);
      expect(removePiece(s, PIECE_DEFS, arm.instanceId)).toMatchObject({ ok: false, reason: "Piece is locked" });
      for (const [x, y] of [
        [3, 0],
        [0, 1],
        [3, 2],
        [4, 1],
      ]) {
        for (let r = 0; r < 4; r++) {
          for (const f of [false, true]) {
            expect(movePiece(s, PIECE_DEFS, arm.instanceId, x, y, r as Rotation, f).ok).toBe(false);
          }
        }
      }
      expect(rotatePiece(s, PIECE_DEFS, arm.instanceId, 1).ok).toBe(false);
      expect(flipPiece(s, PIECE_DEFS, arm.instanceId).ok).toBe(false);
      expect(s.tray.some((t) => t.defId === "overclock_arm")).toBe(false);
    });

    it.each([
      ["rotate CW", (s: CombatState) => rotatePiece(s, PIECE_DEFS, pieceAt(s, X.x, X.y).instanceId, 1)],
      ["rotate CCW", (s: CombatState) => rotatePiece(s, PIECE_DEFS, pieceAt(s, X.x, X.y).instanceId, 3)],
      [
        "rotate 180°",
        (s: CombatState) => {
          const id = pieceAt(s, X.x, X.y).instanceId;
          return rotatePiece(must(rotatePiece(s, PIECE_DEFS, id, 1), "rotate").state, PIECE_DEFS, id, 1);
        },
      ],
      ["flip", (s: CombatState) => flipPiece(s, PIECE_DEFS, pieceAt(s, X.x, X.y).instanceId)],
    ] as const)("the resting 7 can't be steered back into the 2× (%s the loaded Bend): it never doubles twice", (_l, edit) => {
      const r = play(WRONG, { 8: (s) => must(edit(s), "edit").state });
      const first = r.transforms.find((t) => t.side === "player" && t.x === X.x && t.y === X.y && t.to === 7)!;
      expect(doublings(r).filter((t) => t.orbId === first.orbId)).toHaveLength(1);
      expect(r.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
    });

    it("live-edit fuzz: no schedule of places/rotates/flips/moves/removes doubles an orb twice, hits before tick 7, or wins before tick 9 — and every win doubles an accelerated orb", () => {
      const starts = [[], RIGHT, RIGHT_SPARE, WRONG, PIPE_ONLY, BEND_ONLY];
      let wins = 0;
      for (let seed = 1; seed <= 1500; seed++) {
        const rand = prng(seed);
        const start = starts[seed % starts.length];
        let state = freshState();
        const queue = [...start];
        const doubled = new Map<number, number>();
        let acceleratedDoubling = false;
        for (let tick = 1; tick <= 17 && state.outcome === "ongoing"; tick++) {
          while (queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
            const p = queue.shift()!;
            const item = state.tray.find((t) => t.defId === p.defId);
            const res = item && placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
            if (res && res.ok) state = res.state;
          }
          const edits = Math.floor(rand() * 4);
          for (let i = 0; i < edits; i++) state = randomEdit(state, rand);
          const r = stepTick(state, PIECE_DEFS, DOUBLE_TIME);
          for (const e of r.events) {
            if (e.type === "transform" && e.side === "player" && e.x === ARM.x && e.y === ARM.y) {
              doubled.set(e.orbId, (doubled.get(e.orbId) ?? 0) + 1);
              expect(doubled.get(e.orbId), `seed ${seed}: orb ${e.orbId} doubled twice on tick ${tick}`).toBe(1);
              if (e.fromValue > 3) acceleratedDoubling = true;
            }
            if (e.type === "damage" && e.sourceSide === "player" && e.hpLoss > 0) {
              expect(tick, `seed ${seed}: ${e.raw} landed on tick ${tick}`).toBeGreaterThanOrEqual(7);
            }
          }
          state = r.nextState;
          // The locked starters never budge.
          expect(pieceAt(state, ARM.x, ARM.y).defId).toBe("overclock_arm");
          if (state.outcome === "victory") {
            wins++;
            expect(tick, `seed ${seed}`).toBeGreaterThanOrEqual(9);
            expect(acceleratedDoubling, `seed ${seed}: won without ever doubling an accelerated orb`).toBe(true);
          }
        }
      }
      // Sanity: the fuzz does reach the board-winning states it guards.
      expect(wins).toBeGreaterThan(0);
    });
  });
});
