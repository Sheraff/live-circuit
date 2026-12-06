import { describe, expect, it } from "vitest";
import { placePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { WORMHOLE } from "./l04_wormhole";

/** Generous horizon: every line here finishes by tick 16. */
const HORIZON = 32;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W
const N: Dir = 0;
const E: Dir = 1;
const W: Dir = 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const CORE_WEST = { x: 0, y: 2, outDir: N as Dir };
const CORE_SOUTH = { x: 1, y: 3, outDir: E as Dir };
const CANNON = { x: 3, y: 0, inFromDir: N as Dir }; // orb must enter (3,0) heading North from (3,1)
const PYLONS = [
  { x: 2, y: 0 },
  { x: 2, y: 1 },
  { x: 2, y: 2 },
] as const;

type PortalWarpEvent = Extract<TickEvent, { type: "portal_warp" }>;
type SyncReleaseEvent = Extract<TickEvent, { type: "sync_release" }>;

interface Placement {
  defId: string;
  x: number;
  y: number;
  rot: Rotation;
  flip?: boolean;
}

const at = (defId: string, x: number, y: number, rot: Rotation = N, flip = false): Placement => ({
  defId,
  x,
  y,
  rot,
  ...(flip ? { flip } : {}),
});

const Pipe = (x: number, y: number, heading: Dir = N) => at("straight_pipe", x, y, heading);
/** Elbow entered heading `heading`: turns right (clockwise) by default, left when `left`. */
const Elbow = (x: number, y: number, heading: Dir, left = false) => at("elbow_pipe", x, y, heading, left);
/** Portal In entered heading `heading` (rot 0 takes S input = heading North). */
const PortalIn = (x: number, y: number, heading: Dir = N) => at("portal_in", x, y, heading);
/** Portal Out exiting toward `outDir` (rot 0 emits North). */
const PortalOut = (x: number, y: number, outDir: Dir = N) => at("portal_out", x, y, outDir);
/** Aegis Clamp entered heading `heading` (rot 0 takes S input = heading North). */
const Clamp = (x: number, y: number, heading: Dir = N) => at("aegis_clamp", x, y, heading);

// ---------------------------------------------------------------------------
// Key machines
// ---------------------------------------------------------------------------

/** Optimal EVEN-tick shield from the bottom Pulse Core (d = 2 → ⛨ 2 on ticks 4, 6, 8, 10, 12 …). */
const SHIELD_SOUTH = [Pipe(2, 3, E), Clamp(3, 3, E)];
/** Optimal EVEN-tick shield from the left Pulse Core straight north (d = 2 → ⛨ 2 on 4, 6, 8, 10, 12 …). */
const SHIELD_WEST_STRAIGHT = [Pipe(0, 1, N), Clamp(0, 0, N)];
/** Optimal EVEN-tick shield from the left Pulse Core turning east (d = 2, uses an elbow). */
const SHIELD_WEST_ELBOW = [Elbow(0, 1, N), Clamp(1, 1, E)];

/** Intended attack: 3-cell warp straight across the pylons from PLS1 (M = |3-0|+|1-1| = 3, ODD). */
const WARP_ACROSS_WEST = [PortalIn(0, 1, N), PortalOut(3, 1, N)];
/** Swapped attack: 3-cell warp from PLS2 to right below the Cannon (M = |3-2|+|1-3| = 3, ODD). */
const WARP_ACROSS_SOUTH = [PortalIn(2, 3, E), PortalOut(3, 1, N)];

/** Intended complete build (Hint 3): 3-cell warp over the pylons + back-row shield lane. */
const INTENDED = [...WARP_ACROSS_WEST, ...SHIELD_SOUTH];

/** "Long way round" pipe route: PLS2 (1,3) → (2,3) → (3,3) → (3,2) → (3,1) → DMG (3,0), d = 5 (ODD). */
const LONG_WAY_ROUND = [Pipe(2, 3, E), Elbow(3, 3, E, true), Pipe(3, 2, N), Pipe(3, 1, N)];
/** +2 pipe detour around column 4: PLS2 → (2,3) → (3,3) → (4,3) → (4,2) → (4,1) → (3,1) → DMG, d = 7 (ODD). */
const LONG_WAY_DETOUR = [
  Pipe(2, 3, E),
  Pipe(3, 3, E),
  Elbow(4, 3, E, true),
  Pipe(4, 2, N),
  Elbow(4, 1, N, true),
  Elbow(3, 1, W),
];

function freshState(enc: EncounterDefinition = WORMHOLE): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

interface Hit {
  tick: number;
  x: number;
  y: number;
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
  playerShields: Array<{ tick: number; value: number }>;
  rivalShields: Array<{ tick: number; value: number; x: number; y: number }>;
  playerWarps: Array<{ tick: number; value: number; fromX: number; fromY: number; toX: number; toY: number }>;
  rivalSyncReleases: Array<{ tick: number; cells: SyncReleaseEvent["cells"] }>;
  rivalClashes: number;
  playerClashes: number;
}

function play(build: Placement[] | Placement[][], enc: EncounterDefinition = WORMHOLE): RunLog {
  let state = freshState(enc);
  const byTurn = Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    rivalHits: [],
    playerShields: [],
    rivalShields: [],
    playerWarps: [],
    rivalSyncReleases: [],
    rivalClashes: 0,
    playerClashes: 0,
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    if (byTurn) {
      const todo = byTurn[state.turn - 1];
      if (todo) {
        for (const p of todo) state = place(state, p);
        if (todo.length > 0) log.builtOnTurn = state.turn;
      }
    } else {
      for (let i = 0; i < queue.length; ) {
        if (state.player.mana >= PIECE_DEFS[queue[i].defId].cost) {
          state = place(state, queue.splice(i, 1)[0]);
          if (queue.length === 0) log.builtOnTurn = state.turn;
        } else i++;
      }
    }
    const r = stepTick(state, PIECE_DEFS, enc);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit: Hit = { tick, x: e.x, y: e.y, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield" && e.side === "enemy") log.rivalShields.push({ tick, value: e.value, x: e.x, y: e.y });
      if (e.type === "shield" && e.side === "player") log.playerShields.push({ tick, value: e.value });
      if (e.type === "portal_warp" && e.side === "player") {
        const w = e as PortalWarpEvent;
        log.playerWarps.push({ tick, value: w.value, fromX: w.fromX, fromY: w.fromY, toX: w.toX, toY: w.toY });
      }
      if (e.type === "sync_release" && e.side === "enemy") {
        log.rivalSyncReleases.push({ tick, cells: e.cells });
      }
      if (e.type === "orb_clash") {
        if (e.side === "enemy") log.rivalClashes++;
        else log.playerClashes++;
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

function expectDefeat(r: RunLog, tick: number, enemyHpLeft: number) {
  expect(r.final.outcome).toBe("defeat");
  expect(r.ticks).toBe(tick);
  expect(r.final.player.hp).toBe(0);
  expect(r.final.enemy.hp).toBe(enemyHpLeft);
}

// ---------------------------------------------------------------------------
// Exhaustive enumerators for portal-free routes and single-hop portal routes
// ---------------------------------------------------------------------------

interface PipeRoute {
  core: "west" | "south";
  length: number;
  pieces: Placement[];
  cells: Set<string>;
}

/**
 * Enumerates EVERY simple orthogonal pipe path (within the Bin's `straight_pipe` and `elbow_pipe`
 * inventory) from `core` into the locked far-side Rail Cannon at `(3,0)` (entered from `(3,1)`).
 */
function enumeratePortalFreeRoutes(core: typeof CORE_WEST, label: "west" | "south"): PipeRoute[] {
  const routes: PipeRoute[] = [];
  const blocked = new Set<string>([
    ...PYLONS.map((p) => `${p.x},${p.y}`),
    `${CORE_WEST.x},${CORE_WEST.y}`,
    `${CORE_SOUTH.x},${CORE_SOUTH.y}`,
    `${CANNON.x},${CANNON.y}`,
  ]);
  const straightMax = WORMHOLE.playerTrayDefIds.filter((id) => id === "straight_pipe").length;
  const elbowMax = WORMHOLE.playerTrayDefIds.filter((id) => id === "elbow_pipe").length;

  const visited = new Set<string>();
  const dfs = (x: number, y: number, heading: Dir, straights: number, elbows: number, pieces: Placement[]) => {
    const nx = x + DX[heading];
    const ny = y + DY[heading];
    if (nx === CANNON.x && ny === CANNON.y && heading === CANNON.inFromDir) {
      routes.push({ core: label, length: pieces.length + 1, pieces: [...pieces], cells: new Set(visited) });
      return;
    }
    if (nx < 0 || ny < 0 || nx >= WORMHOLE.boardWidth || ny >= WORMHOLE.boardHeight) return;
    const key = `${nx},${ny}`;
    if (blocked.has(key) || visited.has(key)) return;
    visited.add(key);
    if (straights < straightMax) {
      pieces.push(Pipe(nx, ny, heading));
      dfs(nx, ny, heading, straights + 1, elbows, pieces);
      pieces.pop();
    }
    if (elbows < elbowMax) {
      const rightDir = ((heading + 1) % 4) as Dir;
      pieces.push(Elbow(nx, ny, heading, false));
      dfs(nx, ny, rightDir, straights, elbows + 1, pieces);
      pieces.pop();

      const leftDir = ((heading + 3) % 4) as Dir;
      pieces.push(Elbow(nx, ny, heading, true));
      dfs(nx, ny, leftDir, straights, elbows + 1, pieces);
      pieces.pop();
    }
    visited.delete(key);
  };

  dfs(core.x, core.y, core.outDir, 0, 0, []);
  return routes;
}

interface PortalLeg {
  core: "west" | "south";
  inPos: { x: number; y: number };
  stepsToIn: number;
  pieces: Placement[];
  cells: Set<string>;
}

/** Enumerates every reachable `Portal In` placement from `core` (up to `maxPipes` pipes before it). */
function enumeratePortalInLegs(core: typeof CORE_WEST, label: "west" | "south", maxPipes: number): PortalLeg[] {
  const out: PortalLeg[] = [];
  const blocked = new Set<string>([
    ...PYLONS.map((p) => `${p.x},${p.y}`),
    `${CORE_WEST.x},${CORE_WEST.y}`,
    `${CORE_SOUTH.x},${CORE_SOUTH.y}`,
    `${CANNON.x},${CANNON.y}`,
  ]);
  const visited = new Set<string>();
  const dfs = (x: number, y: number, heading: Dir, pipes: number, pieces: Placement[]) => {
    const nx = x + DX[heading];
    const ny = y + DY[heading];
    if (nx < 0 || ny < 0 || nx >= WORMHOLE.boardWidth || ny >= WORMHOLE.boardHeight) return;
    const key = `${nx},${ny}`;
    if (blocked.has(key) || visited.has(key)) return;
    visited.add(key);
    out.push({
      core: label,
      inPos: { x: nx, y: ny },
      stepsToIn: pipes + 1,
      pieces: [...pieces, PortalIn(nx, ny, heading)],
      cells: new Set(visited),
    });
    if (pipes < maxPipes) {
      pieces.push(Pipe(nx, ny, heading));
      dfs(nx, ny, heading, pipes + 1, pieces);
      pieces.pop();
      pieces.push(Elbow(nx, ny, heading, false));
      dfs(nx, ny, ((heading + 1) % 4) as Dir, pipes + 1, pieces);
      pieces.pop();
      pieces.push(Elbow(nx, ny, heading, true));
      dfs(nx, ny, ((heading + 3) % 4) as Dir, pipes + 1, pieces);
      pieces.pop();
    }
    visited.delete(key);
  };
  dfs(core.x, core.y, core.outDir, 0, []);
  return out;
}

interface OutLeg {
  outPos: { x: number; y: number };
  stepsToCannon: number;
  pieces: Placement[];
  cells: Set<string>;
}

/** Enumerates every `Portal Out → … → Cannon` tail (up to `maxPipes` pipes after Portal Out). */
function enumeratePortalOutLegs(maxPipes: number): OutLeg[] {
  const out: OutLeg[] = [];
  const blocked = new Set<string>([
    ...PYLONS.map((p) => `${p.x},${p.y}`),
    `${CORE_WEST.x},${CORE_WEST.y}`,
    `${CORE_SOUTH.x},${CORE_SOUTH.y}`,
    `${CANNON.x},${CANNON.y}`,
  ]);
  // Walk backwards from (3,1) heading North into (3,0).
  const visited = new Set<string>();
  const rec = (x: number, y: number, exitDir: Dir, pipes: number, tail: Placement[]) => {
    if (x < 0 || y < 0 || x >= WORMHOLE.boardWidth || y >= WORMHOLE.boardHeight) return;
    const key = `${x},${y}`;
    if (blocked.has(key) || visited.has(key)) return;
    visited.add(key);
    out.push({
      outPos: { x, y },
      stepsToCannon: pipes + 1,
      pieces: [PortalOut(x, y, exitDir), ...tail],
      cells: new Set(visited),
    });
    if (pipes < maxPipes) {
      // Straight entering from opposite(exitDir):
      const backStraightX = x - DX[exitDir];
      const backStraightY = y - DY[exitDir];
      rec(backStraightX, backStraightY, exitDir, pipes + 1, [Pipe(x, y, exitDir), ...tail]);
      // Right-turn elbow entering with heading = (exitDir + 3) % 4:
      const hRight = ((exitDir + 3) % 4) as Dir;
      rec(x - DX[hRight], y - DY[hRight], hRight, pipes + 1, [Elbow(x, y, hRight, false), ...tail]);
      // Left-turn elbow entering with heading = (exitDir + 1) % 4:
      const hLeft = ((exitDir + 1) % 4) as Dir;
      rec(x - DX[hLeft], y - DY[hLeft], hLeft, pipes + 1, [Elbow(x, y, hLeft, true), ...tail]);
    }
    visited.delete(key);
  };
  rec(3, 1, N, 0, []);
  return out;
}

/** Honest `rivalTwin` mapping for every rival piece used by The Courier. */
const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_conduit: "straight_pipe",
  enemy_sync_gate: "sync_gate",
  enemy_cannon: "rail_cannon",
  enemy_barrier: "aegis_clamp",
};

describe("Arc 3 · L4 Wormhole", () => {
  describe("metadata & legality", () => {
    it("is tagged as Arc 3 level 4 (intro) on a 5×4 board with a splitting pylon column and 3 progressive hints", () => {
      expect(WORMHOLE.id).toBe("arc3-04-wormhole");
      expect(WORMHOLE.name).toBe("Wormhole");
      expect(WORMHOLE.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
      expect(WORMHOLE.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
      expect(WORMHOLE.difficulty).toBe(2);
      expect(WORMHOLE.arcId).toBe("arc-3");
      expect(WORMHOLE.levelIndex).toBe(4);
      expect(WORMHOLE.levelKind).toBe("intro");
      expect([WORMHOLE.boardWidth, WORMHOLE.boardHeight]).toEqual([5, 4]);
      expect(WORMHOLE.playerBlockedCells).toEqual([...PYLONS]);
      expect(WORMHOLE.scriptedEvents).toEqual([]);
      expect([WORMHOLE.playerMaxHp, WORMHOLE.enemyMaxHp, WORMHOLE.playerMaxMana]).toEqual([14, 10, 4]);
      expect(WORMHOLE.hints).toHaveLength(3);
      for (const hint of WORMHOLE.hints ?? []) expect(hint.length).toBeGreaterThan(40);
    });

    it("locks two same-parity Pulse Cores on the west side and one opposite-parity Rail Cannon on the east side", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(3);
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({ defId: "pulse_core", x: 0, y: 2, rotation: N, locked: true }),
        expect.objectContaining({ defId: "pulse_core", x: 1, y: 3, rotation: E, locked: true }),
        expect.objectContaining({ defId: "rail_cannon", x: 3, y: 0, rotation: N, locked: true }),
      ]);
      // Checkerboard parity invariant: both locked cores are EVEN, far-side locked cannon is ODD.
      expect((CORE_WEST.x + CORE_WEST.y) % 2).toBe(0);
      expect((CORE_SOUTH.x + CORE_SOUTH.y) % 2).toBe(0);
      expect((CANNON.x + CANNON.y) % 2).toBe(1);
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(WORMHOLE.enemyInitialPieces.length);
    });

    it("curates a Bin with exactly ONE portal_out and ONE portal_in, no spare Rail Cannon, and no parity/damage bypasses", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect(tray.filter((id) => id === "portal_out")).toHaveLength(1);
      expect(tray.filter((id) => id === "portal_in")).toHaveLength(1);
      expect(tray.filter((id) => id === "aegis_clamp")).toHaveLength(1);
      expect(tray.filter((id) => id === "straight_pipe")).toHaveLength(3);
      expect(tray.filter((id) => id === "elbow_pipe")).toHaveLength(3);
      expect(tray).toHaveLength(9);
      expect(tray.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0)).toBe(10);
      for (const banned of [
        "rail_cannon",
        "booster_coil",
        "boost_cannon",
        "boost_elbow",
        "capacitor",
        "fuse_cannon",
        "combiner",
        "sync_gate",
        "resonator",
        "tuning_fork",
        "crossover_bridge",
        "cryo_rail",
        "armor_block",
        "shuttle_doubler",
        "echo_frame",
        "momentum_straight",
        "momentum_elbow",
        "heavy_core",
        "pulse_core",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds The Courier from 100% honest rivalTwin hardware including a real enemy_sync_gate and zero future spoilers", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = WORMHOLE.enemyInitialPieces.map((p) => p.defId);
      expect(used.filter((id) => id === "enemy_sync_gate")).toHaveLength(1);
      for (const banned of [
        "enemy_portal_in",
        "enemy_portal_out",
        "enemy_resonator",
        "enemy_fuse_cannon",
        "enemy_tuning_fork",
        "enemy_retaliation_core",
        "enemy_overflow_core",
        "enemy_cryo",
        "enemy_boost_cryo",
        "enemy_spacer",
        "enemy_slow_emitter",
      ]) {
        expect(used, banned).not.toContain(banned);
      }
      for (const defId of new Set(used)) {
        expect(rivalIds.has(defId), defId).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twin = PIECE_DEFS[TWIN_OF[defId]];
        expect(twin, `${defId} has a player twin`).toBeDefined();
        expect(def.name).toBe(twin.name);
        expect(def.shortLabel).toBe(twin.shortLabel);
        expect(def.cells.map((c) => ({ dx: c.dx, dy: c.dy, kind: c.kind, ports: c.ports }))).toEqual(
          twin.cells.map((c) => {
            const r = rotateCellDef(c, 2);
            return { dx: r.dx, dy: r.dy, kind: r.kind, ports: r.ports };
          }),
        );
      }
    });
  });

  describe("The Courier's machine (tick-tock Shutter + latched enemy_sync_gate strike)", () => {
    const passive = play([]);

    it("raises a ⛨ 2 Shutter on EVERY ODD tick from tick 3, leaving every EVEN tick wide open", () => {
      expect(passive.rivalShields).toEqual([3, 5, 7, 9].map((tick) => ({ tick, value: 2, x: 4, y: 3 })));
      // Verified across the full 12-tick intended win as well.
      const full = play(INTENDED);
      expect(full.rivalShields).toEqual([3, 5, 7, 9, 11].map((tick) => ({ tick, value: 2, x: 4, y: 3 })));
    });

    it("latches its two unequal strike lanes in enemy_sync_gate and fires 2 + 2 = 4 on EVERY EVEN tick from tick 4 with zero clashes", () => {
      expect(passive.rivalClashes).toBe(0);
      expect(passive.rivalSyncReleases.map((s) => s.tick)).toEqual([4, 6, 8, 10]);
      for (const rel of passive.rivalSyncReleases) {
        expect(rel.cells).toEqual([
          { x: 2, y: 2, value: 2 },
          { x: 1, y: 2, value: 2 },
        ]);
      }
      // Four strikes of 2 + 2 = 4 deal 16 ≥ 14 HP → passive defeat on tick 10 (cell 0 at x=2 fires first).
      expect(passive.rivalHits).toEqual([
        { tick: 4, x: 2, y: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 4, x: 1, y: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 6, x: 2, y: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 6, x: 1, y: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 8, x: 2, y: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 8, x: 1, y: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 10, x: 2, y: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 10, x: 1, y: 3, raw: 2, blocked: 0, hpLoss: 0 },
      ]);
      expectDefeat(passive, 10, 10);
    });
  });

  describe("losing lines (portal-free pipes, wrong-parity warps, missing/off-beat shield)", () => {
    it("THE LONG WAY ROUND (unshielded): pipes around the pylons land on ODD ticks (7, 9), bounce off ⛨ 2, and lose on tick 10", () => {
      const r = play(LONG_WAY_ROUND);
      expect(r.playerWarps).toEqual([]);
      expect(r.playerHits).toEqual([
        { tick: 7, x: 3, y: 0, raw: 2, blocked: 2, hpLoss: 0 },
        { tick: 9, x: 3, y: 0, raw: 2, blocked: 2, hpLoss: 0 },
      ]);
      expectDefeat(r, 10, 10);
    });

    it("THE LONG WAY ROUND + perfect EVEN-tick shield: STILL lands on ODD ticks (7, 9, 11, 13, 15), deals 0 damage, and loses on tick 16", () => {
      const r = play([...LONG_WAY_ROUND, ...SHIELD_WEST_ELBOW]);
      expect(r.playerWarps).toEqual([]);
      expect(r.playerShields.map((s) => s.tick)).toEqual([4, 6, 8, 10, 12, 14, 16]);
      expect(r.playerHits).toEqual([7, 9, 11, 13, 15].map((tick) => ({ tick, x: 3, y: 0, raw: 2, blocked: 2, hpLoss: 0 })));
      expectDefeat(r, 16, 10);
    });

    it("A +2 PIPE DETOUR around column 4 keeps the EXACT same ODD parity (9, 11, 13, 15) and loses on tick 16", () => {
      const r = play([
        [Pipe(2, 3, E), Pipe(3, 3, E), Elbow(4, 3, E, true), Pipe(4, 2, N)],
        [Elbow(4, 1, N, true), Elbow(3, 1, W), Clamp(0, 0, N)],
        // Note: all 3 straights + 3 elbows went into the detour, so no spare pipe remains for an even shield.
      ]);
      expect(r.playerWarps).toEqual([]);
      expect(r.playerHits).toEqual([{ tick: 9, x: 3, y: 0, raw: 2, blocked: 2, hpLoss: 0 }]);
      expectDefeat(r, 10, 10);
      // Even with generous player HP, every detour shot lands on ODD ticks and bounces off ⛨ 2.
      const probe = play(LONG_WAY_DETOUR, { ...WORMHOLE, playerMaxHp: 99 });
      expect(probe.playerHits.slice(0, 5)).toEqual(
        [9, 11, 13, 15, 17].map((tick) => ({ tick, x: 3, y: 0, raw: 2, blocked: 2, hpLoss: 0 })),
      );
      expect(probe.final.enemy.hp).toBe(10);
    });

    it.each([
      [
        "even Manhattan M = 2: PLS2 → P-IN (2,3) ⟹ P-OUT (3,2) → Pipe (3,1) → DMG",
        [PortalIn(2, 3, E), PortalOut(3, 2, N), Pipe(3, 1, N), ...SHIELD_WEST_STRAIGHT],
        2,
      ],
      [
        "even Manhattan M = 4: PLS1 → P-IN (0,1) ⟹ P-OUT (3,2) → Pipe (3,1) → DMG",
        [PortalIn(0, 1, N), PortalOut(3, 2, N), Pipe(3, 1, N), ...SHIELD_SOUTH],
        4,
      ],
      [
        "even Manhattan M = 4 (pipe before Portal In): PLS1 → Pipe (0,1) → P-IN (0,0) ⟹ P-OUT (3,1) → DMG",
        [Pipe(0, 1, N), PortalIn(0, 0, N), PortalOut(3, 1, N), ...SHIELD_SOUTH],
        4,
      ],
    ] as const)("WRONG-PARITY PORTAL (%s) emits real warps, STILL hits ODD ticks, and loses on tick 16", (_label, machine, manhattan) => {
      expect(manhattan % 2).toBe(0);
      const r = play([...machine]);
      expect(r.playerWarps.length).toBeGreaterThanOrEqual(5);
      expect(r.playerHits).toEqual([5, 7, 9, 11, 13, 15].map((tick) => ({ tick, x: 3, y: 0, raw: 2, blocked: 2, hpLoss: 0 })));
      expectDefeat(r, 16, 10);
    });

    it("UNSHIELDED WINNING PORTAL punches through on 4, 6, 8, 10 (8 dmg) but dies to the 2 + 2 strikes on tick 10", () => {
      const r = play(WARP_ACROSS_WEST);
      expect(r.playerWarps.map((w) => w.tick)).toEqual([3, 5, 7, 9]);
      expect(r.playerHits).toEqual([4, 6, 8, 10].map((tick) => ({ tick, x: 3, y: 0, raw: 2, blocked: 0, hpLoss: 2 })));
      expectDefeat(r, 10, 2);
    });

    it("OFF-BEAT SHIELD (Clamp directly on a core, d = 1 → ODD ticks 3, 5, 7, 9) misses every EVEN strike and dies on tick 10", () => {
      const r = play([...WARP_ACROSS_WEST, Clamp(2, 3, E)]);
      expect(r.playerShields).toEqual([3, 5, 7, 9].map((tick) => ({ tick, value: 2 })));
      expect(r.rivalHits.every((h) => h.blocked === 0)).toBe(true);
      expectDefeat(r, 10, 2);
    });

    it("PORTAL ON SHIELD ONLY (attack still piped the long way round) deals 0 damage and loses on tick 16", () => {
      const r = play([PortalIn(0, 1, N), PortalOut(1, 1, E), Clamp(1, 0, N), ...LONG_WAY_ROUND]);
      // Even if the shield uses the portal to hit EVEN ticks (PLS1 → P-IN (0,1) ⟹ P-OUT (0,0)?), test a real even shield warp:
      const evenShieldWarp = play([PortalIn(0, 1, N), PortalOut(1, 1, N), Clamp(1, 0, N), ...LONG_WAY_ROUND]);
      expect(r.final.outcome).toBe("defeat");
      expect(evenShieldWarp.playerShields.map((s) => s.tick)).toEqual([4, 6, 8, 10, 12, 14, 16]);
      expect(evenShieldWarp.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expectDefeat(evenShieldWarp, 16, 10);
    });
  });

  describe("winning lines (odd-Manhattan warps flip parity into the EVEN Shutter gap, 10–16 ticks)", () => {
    it("INTENDED: 3-cell warp across pylons (0,1) ⟹ (3,1) + back-row shield wins cleanly on tick 12 at 4 HP", () => {
      const r = play(INTENDED);
      expect(r.playerClashes).toBe(0);
      expect(r.rivalClashes).toBe(0);
      expect(r.playerWarps).toEqual([3, 5, 7, 9, 11].map((tick) => ({ tick, value: 2, fromX: 0, fromY: 1, toX: 3, toY: 1 })));
      expect(r.playerHits).toEqual([4, 6, 8, 10, 12].map((tick) => ({ tick, x: 3, y: 0, raw: 2, blocked: 0, hpLoss: 2 })));
      expect(r.playerShields).toEqual([4, 6, 8, 10, 12].map((tick) => ({ tick, value: 2 })));
      // Every latched 2 + 2 strike has its first cannon absorbed (⛨ 2) and second cannon deal 2.
      for (const tick of [4, 6, 8, 10, 12]) {
        const pair = r.rivalHits.filter((h) => h.tick === tick);
        expect(pair).toHaveLength(2);
        expect(pair.reduce((sum, h) => sum + h.blocked, 0)).toBe(2);
        expect(pair.reduce((sum, h) => sum + h.hpLoss, 0)).toBe(2);
      }
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([12, 4, 0]);
    });

    it.each([
      ["attack T1, shield T2", [WARP_ACROSS_WEST, SHIELD_SOUTH]],
      ["shield T1, attack T2", [SHIELD_SOUTH, WARP_ACROSS_WEST]],
      ["attack + pipe T1, clamp T2 (Hint 3 order)", [[...WARP_ACROSS_WEST, Pipe(2, 3, E)], [Clamp(3, 3, E)]]],
      ["attack T1, pipe T2, clamp T3", [WARP_ACROSS_WEST, [Pipe(2, 3, E)], [Clamp(3, 3, E)]]],
      ["swapped roles: PLS2 warp (2,3) ⟹ (3,1) + PLS1 straight shield", [WARP_ACROSS_SOUTH, SHIELD_WEST_STRAIGHT]],
      ["swapped roles: PLS2 warp (2,3) ⟹ (3,1) + PLS1 elbow shield", [WARP_ACROSS_SOUTH, SHIELD_WEST_ELBOW]],
    ] as const)("wins on tick 12 at 4 HP across natural build orders (%s)", (_label, turns) => {
      const r = play(turns.map((t) => [...t]));
      expect(r.playerWarps.length).toBe(5);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([12, 4, 0]);
    });

    it("Hint 3, played literally step by step, wins on tick 12 at 4 HP", () => {
      let s = freshState();
      // Turn 1: Portal In north of left Pulse Core, Portal Out below locked Rail Cannon, Straight Pipe east of bottom Pulse Core.
      s = place(s, PortalIn(0, 1, N));
      s = place(s, PortalOut(3, 1, N));
      s = place(s, Pipe(2, 3, E));
      expect(s.player.mana).toBe(1);
      s = stepTick(s, PIECE_DEFS, WORMHOLE).nextState;
      // Turn 2: cap that Straight Pipe with the Aegis Clamp facing east.
      s = place(s, Clamp(3, 3, E));
      expect(s.player.mana).toBe(2);
      let ticks = 1;
      while (s.outcome === "ongoing" && ticks < HORIZON) {
        s = stepTick(s, PIECE_DEFS, WORMHOLE).nextState;
        ticks++;
      }
      expect(s.outcome).toBe("victory");
      expect([ticks, s.player.hp, s.enemy.hp]).toEqual([12, 4, 0]);
    });

    it("distance invariance — a 1-cell warp (M = 1) AND a 5-cell warp (M = 5) both flip parity and win on tick 14 at 2 HP", () => {
      // 1-cell warp: (2,3) ⟹ (3,3) (M = 1, ODD), then straight north into DMG (3,0), d = 4 (EVEN).
      const warp1 = play([PortalIn(2, 3, E), PortalOut(3, 3, N), Pipe(3, 2, N), Pipe(3, 1, N), ...SHIELD_WEST_STRAIGHT]);
      expect(warp1.playerWarps[0]).toMatchObject({ fromX: 2, fromY: 3, toX: 3, toY: 3 });
      expect(warp1.playerHits.map((h) => h.tick)).toEqual([6, 8, 10, 12, 14]);
      expect(warp1.final.outcome).toBe("victory");
      expect([warp1.ticks, warp1.final.player.hp, warp1.final.enemy.hp]).toEqual([14, 2, 0]);

      // 5-cell warp: (0,1) ⟹ (4,2) (M = |4-0|+|2-1| = 5, ODD), then elbows into DMG (3,0), d = 4 (EVEN).
      const warp5 = play([
        [PortalIn(0, 1, N), PortalOut(4, 2, N), Pipe(2, 3, E)],
        [Elbow(4, 1, N, true), Elbow(3, 1, W), Clamp(3, 3, E)],
      ]);
      expect(warp5.playerWarps[0]).toMatchObject({ fromX: 0, fromY: 1, toX: 4, toY: 2 });
      expect(warp5.playerHits.map((h) => h.tick)).toEqual([6, 8, 10, 12, 14]);
      expect(warp5.final.outcome).toBe("victory");
      expect([warp5.ticks, warp5.final.player.hp, warp5.final.enemy.hp]).toEqual([14, 2, 0]);
    });
  });

  describe("exhaustive parity & anti-cheese search", () => {
    it("EVERY portal-free pipe route from EITHER Pulse Core to the locked Rail Cannon has ODD length, deals 0 damage, and loses", () => {
      const allRoutes = [
        ...enumeratePortalFreeRoutes(CORE_WEST, "west"),
        ...enumeratePortalFreeRoutes(CORE_SOUTH, "south"),
      ];
      expect(allRoutes.length).toBeGreaterThan(0);

      for (const route of allRoutes) {
        // Algebraic parity check: every portal-free path from either core to (3,0) has ODD length.
        expect(route.length % 2, `${route.core} len=${route.length}`).toBe(1);

        // Pair with the optimal EVEN-tick shield whenever Bin inventory & board cells permit.
        const straightsUsed = route.pieces.filter((p) => p.defId === "straight_pipe").length;
        const elbowsUsed = route.pieces.filter((p) => p.defId === "elbow_pipe").length;
        const shieldCandidates = route.core === "south" ? [SHIELD_WEST_STRAIGHT, SHIELD_WEST_ELBOW] : [SHIELD_SOUTH];
        const validShield = shieldCandidates.find((sh) => {
          const sNeed = sh.filter((p) => p.defId === "straight_pipe").length;
          const eNeed = sh.filter((p) => p.defId === "elbow_pipe").length;
          return straightsUsed + sNeed <= 3 && elbowsUsed + eNeed <= 3 && sh.every((p) => !route.cells.has(`${p.x},${p.y}`));
        });

        const build = validShield ? [...route.pieces, ...validShield] : route.pieces;
        const r = play(build);
        expect(r.final.outcome, `route ${route.core} len=${route.length}`).toBe("defeat");
        expect(r.final.enemy.hp, `route ${route.core} len=${route.length}`).toBe(10);
        expect(r.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      }
    });

    it("across ALL single-hop Portal In → Portal Out pairs (up to 2 pipes per leg), ONLY odd-Manhattan warps pierce the Shutter and win", () => {
      const inLegs = [
        ...enumeratePortalInLegs(CORE_WEST, "west", 2),
        ...enumeratePortalInLegs(CORE_SOUTH, "south", 2),
      ];
      const outLegs = enumeratePortalOutLegs(2);

      let evenTested = 0;
      let oddWinners = 0;

      for (const inLeg of inLegs) {
        const shield = inLeg.core === "west" ? SHIELD_SOUTH : SHIELD_WEST_STRAIGHT;
        const shieldCells = new Set(shield.map((p) => `${p.x},${p.y}`));
        for (const outLeg of outLegs) {
          if ([...inLeg.cells].some((c) => outLeg.cells.has(c) || shieldCells.has(c))) continue;
          if ([...outLeg.cells].some((c) => shieldCells.has(c))) continue;
          const combined = [...inLeg.pieces, ...outLeg.pieces, ...shield];
          const straights = combined.filter((p) => p.defId === "straight_pipe").length;
          const elbows = combined.filter((p) => p.defId === "elbow_pipe").length;
          if (straights > 3 || elbows > 3) continue;

          const manhattan = Math.abs(outLeg.outPos.x - inLeg.inPos.x) + Math.abs(outLeg.outPos.y - inLeg.inPos.y);
          const r = play(combined);
          if (manhattan % 2 === 0) {
            evenTested++;
            expect(r.final.outcome, `even M=${manhattan}`).toBe("defeat");
            expect(r.final.enemy.hp, `even M=${manhattan}`).toBe(10);
          } else {
            expect(r.final.outcome, `odd M=${manhattan}`).toBe("victory");
            expect(r.ticks).toBeGreaterThanOrEqual(10);
            expect(r.ticks).toBeLessThanOrEqual(16);
            oddWinners++;
          }
        }
      }

      expect(evenTested).toBeGreaterThan(20);
      expect(oddWinners).toBeGreaterThan(20);
    });
  });
});
