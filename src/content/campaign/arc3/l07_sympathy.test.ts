import { describe, expect, it } from "vitest";
import { flipPiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { SYMPATHY } from "./l07_sympathy";

/** Generous horizon: every build here finishes by tick 16. */
const HORIZON = 32;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W
const N: Dir = 0;
const E: Dir = 1;
const S: Dir = 2;
const W: Dir = 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const LEFT_BUS = { x: 0, y: 2, outDir: E as Dir };
const RIGHT_BUS = { x: 3, y: 4, outDir: N as Dir };
const LOCKED_CANNONS = new Set(["1,0", "2,0", "3,0"]);
const OCCUPIED_FIXED = new Set([
  "0,0",
  "0,1",
  "4,0",
  "4,1",
  "2,2",
  "2,3",
  "1,0",
  "2,0",
  "3,0",
  "0,2",
  "0,3",
  "3,4",
  "4,4",
]);

type ProduceEvent = Extract<TickEvent, { type: "produce" }>;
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

/** Resonator anchored at its inductive core `(x, y)` — rot 0 wings sit at `(x-1, y)` & `(x+1, y)` (all S→N). */
const Resonator = (x: number, y: number, rot: Dir = N) => at("resonator", x, y, rot);
const Pipe = (x: number, y: number, heading: Dir = N) => at("straight_pipe", x, y, heading);
/** Elbow entered heading `heading`: turns right (clockwise) by default, left when `left`. */
const Elbow = (x: number, y: number, heading: Dir, left = false) => at("elbow_pipe", x, y, heading, left);

// ---------------------------------------------------------------------------
// Key machines (3 locked cannons (1,0),(2,0),(3,0); center divider (2,2),(2,3))
// ---------------------------------------------------------------------------

/** Left lane into Resonator (2,1)'s left wing (1,1): d = 2 (arrives 5, 8, 11, 14). */
const LEFT_WING_LANE: Placement[] = [Elbow(1, 2, E, true)]; // W → N

/** Right lane +2 East detour into Resonator (2,1)'s right wing (3,1): d = 5 ≡ 2 mod 3 (arrives 8, 11, 14). */
const RIGHT_DETOUR_EAST: Placement[] = [
  Elbow(3, 3, N), // S → E
  Elbow(4, 3, E, true), // W → N
  Elbow(4, 2, N, true), // S → W
  Elbow(3, 2, W), // E → N
];

/** Intended synchronized-wings Resonator (Hint 3, East detour): rings 4 on 8, 11, 14 → 8 vs ⛨ 3 = 5 dmg on 9, 12, 15. */
const INTENDED: Placement[] = [Resonator(2, 1), ...LEFT_WING_LANE, ...RIGHT_DETOUR_EAST];

/** Naive unsynced Resonator (straight right pipes): left d=2 (5, 8, 11, 14), right d=3 (6, 9, 12, 15). */
const UNSYNCED_STRAIGHT: Placement[] = [Resonator(2, 1), ...LEFT_WING_LANE, Pipe(3, 3, N), Pipe(3, 2, N)];

/** No-Resonator synchronized dual lanes into locked cannons (Left→(1,0) d=3 on 6,9,12,15; Right→(3,0) d=6 via East detour on 9,12,15 → 1 dmg on 9,12,15 = 3/15). */
const NO_RESONATOR_SYNCED: Placement[] = [
  Elbow(1, 2, E, true),
  Pipe(1, 1, N),
  ...RIGHT_DETOUR_EAST,
  Pipe(3, 1, N),
];

/** Single-wing Resonator at (2,1) (only left wing fed: d=2 → 4 vs ⛨ 3 = 1/beat on 6, 9, 12, 15 = 4/15). */
const SINGLE_WING_ONLY: Placement[] = [Resonator(2, 1), ...LEFT_WING_LANE];

function freshState(enc: EncounterDefinition = SYMPATHY): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function flipAt(state: CombatState, pos: [number, number]): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === pos[0] && p.y === pos[1]);
  if (!piece) throw new Error(`No player piece at (${pos}) on turn ${state.turn}`);
  const res = flipPiece(state, PIECE_DEFS, piece.instanceId);
  if (!res.ok) throw new Error(`Cannot flip (${pos}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function removeAt(state: CombatState, pos: [number, number]): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === pos[0] && p.y === pos[1]);
  if (!piece) throw new Error(`No player piece at (${pos}) on turn ${state.turn}`);
  const res = removePiece(state, PIECE_DEFS, piece.instanceId);
  if (!res.ok) throw new Error(`Cannot remove (${pos}) on turn ${state.turn}: ${res.reason}`);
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

interface Volley {
  tick: number;
  shots: number;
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
  playerResonatorProduces: Array<{ tick: number; x: number; y: number; value: number }>;
  rivalWarps: Array<{ tick: number; value: number; fromX: number; fromY: number; toX: number; toY: number }>;
  rivalSyncReleases: Array<{ tick: number; cells: SyncReleaseEvent["cells"] }>;
  playerClashes: number;
  rivalClashes: number;
}

function groupByTick(hits: Hit[]): Volley[] {
  const byTick = new Map<number, Volley>();
  for (const h of hits) {
    const existing = byTick.get(h.tick);
    if (existing) {
      existing.shots += 1;
      existing.raw += h.raw;
      existing.blocked += h.blocked;
      existing.hpLoss += h.hpLoss;
    } else {
      byTick.set(h.tick, { tick: h.tick, shots: 1, raw: h.raw, blocked: h.blocked, hpLoss: h.hpLoss });
    }
  }
  return [...byTick.values()];
}

function play(
  build: Placement[] | Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = SYMPATHY,
): RunLog {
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
    playerResonatorProduces: [],
    rivalWarps: [],
    rivalSyncReleases: [],
    playerClashes: 0,
    rivalClashes: 0,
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
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, enc);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit: Hit = { tick, x: e.x, y: e.y, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield") {
        if (e.side === "enemy") log.rivalShields.push({ tick, value: e.value, x: e.x, y: e.y });
        else log.playerShields.push({ tick, value: e.value });
      }
      if (e.type === "produce") {
        const p = e as ProduceEvent;
        if (p.side === "player" && p.source === "resonator") {
          log.playerResonatorProduces.push({ tick, x: p.x, y: p.y, value: p.value });
        }
      }
      if (e.type === "portal_warp") {
        const w = e as PortalWarpEvent;
        if (w.side === "enemy") {
          log.rivalWarps.push({ tick, value: w.value, fromX: w.fromX, fromY: w.fromY, toX: w.toX, toY: w.toY });
        }
      }
      if (e.type === "sync_release" && e.side === "enemy") {
        log.rivalSyncReleases.push({ tick, cells: e.cells });
      }
      if (e.type === "orb_clash") {
        if (e.side === "player") log.playerClashes += 1;
        else log.rivalClashes += 1;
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
// Exhaustive static search for Resonator-free builds into locked cannons
// ---------------------------------------------------------------------------

interface StaticLane {
  steps: number;
  cannon: string;
  pipes: number;
  elbows: number;
  pieces: Placement[];
  cells: string[];
}

function enumerateResonatorFreeLanes(core: { x: number; y: number; outDir: Dir }, maxSteps: number): StaticLane[] {
  const maxPipes = SYMPATHY.playerTrayDefIds.filter((d) => d === "straight_pipe").length;
  const maxElbows = SYMPATHY.playerTrayDefIds.filter((d) => d === "elbow_pipe").length;
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < SYMPATHY.boardWidth && y < SYMPATHY.boardHeight;

  const byKey = new Map<string, StaticLane>();
  const record = (lane: StaticLane) => {
    const key = `${lane.steps}|${lane.cannon}|${lane.pipes}|${lane.elbows}`;
    if (!byKey.has(key)) byKey.set(key, lane);
  };

  const turnings = (d: Dir) => [
    [((d + 1) % 4) as Dir, false] as const,
    [((d + 3) % 4) as Dir, true] as const,
  ];

  const walk = (
    x: number,
    y: number,
    dir: Dir,
    steps: number,
    pipes: number,
    elbows: number,
    pieces: Placement[],
    cells: string[],
    visited: Set<string>,
  ) => {
    if (steps > maxSteps) return;
    const nx = x + DX[dir];
    const ny = y + DY[dir];
    if (!inBounds(nx, ny)) return;
    const k = `${nx},${ny}`;

    if (LOCKED_CANNONS.has(k)) {
      if (dir === N) {
        record({ steps, cannon: k, pipes, elbows, pieces: [...pieces], cells: [...cells] });
      }
      return;
    }

    if (OCCUPIED_FIXED.has(k) || visited.has(k) || steps === maxSteps) return;
    visited.add(k);

    if (pipes < maxPipes) {
      walk(nx, ny, dir, steps + 1, pipes + 1, elbows, [...pieces, Pipe(nx, ny, dir)], [...cells, k], visited);
    }
    if (elbows < maxElbows) {
      for (const [nd, left] of turnings(dir)) {
        walk(nx, ny, nd, steps + 1, pipes, elbows + 1, [...pieces, Elbow(nx, ny, dir, left)], [...cells, k], visited);
      }
    }

    visited.delete(k);
  };

  walk(core.x, core.y, core.outDir, 1, 0, 0, [], [], new Set());
  return [...byKey.values()];
}

/** Player-built twins of every rival piece used by Bellringer (same physical hardware, pre-rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_heavy_emitter: "heavy_core",
  enemy_conduit: "straight_pipe",
  enemy_barrier: "aegis_clamp",
  enemy_cannon: "rail_cannon",
  enemy_portal_in: "portal_in",
  enemy_portal_out: "portal_out",
  enemy_sync_gate: "sync_gate",
};

describe("Arc 3 · L7 Sympathy", () => {
  it("is tagged as the seventh Arc 3 level: an intro on a 5×5 twin-chamber board with 3 progressive hints (Hint 1 clarifies tick 2 wall start)", () => {
    expect(SYMPATHY.id).toBe("arc3-07-sympathy");
    expect(SYMPATHY.name).toBe("Sympathy");
    expect(SYMPATHY.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(SYMPATHY.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
    expect(SYMPATHY.difficulty).toBe(2);
    expect(SYMPATHY.arcId).toBe("arc-3");
    expect(SYMPATHY.levelIndex).toBe(7);
    expect(SYMPATHY.levelKind).toBe("intro");
    expect([SYMPATHY.boardWidth, SYMPATHY.boardHeight]).toEqual([5, 5]);
    expect(SYMPATHY.playerBlockedCells).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 1 },
      { x: 4, y: 0 },
      { x: 4, y: 1 },
      { x: 2, y: 2 },
      { x: 2, y: 3 },
    ]);
    expect(SYMPATHY.scriptedEvents).toEqual([]);
    expect([SYMPATHY.playerMaxHp, SYMPATHY.enemyMaxHp, SYMPATHY.playerMaxMana]).toEqual([30, 15, 4]);
    expect(SYMPATHY.hints).toHaveLength(3);
    expect(SYMPATHY.hints?.[0]).toContain("starting on tick 2");
    for (const hint of SYMPATHY.hints ?? []) expect(hint.length).toBeGreaterThan(60);
  });

  describe("legality, Bin hygiene & rivalTwin parity", () => {
    it("locks the 3 front-row Rail Cannons + 2 equal-cadence Twin Buses (both shield sinks facing off-board)", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(5);
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({ defId: "rail_cannon", x: 1, y: 0, rotation: N, locked: true }),
        expect.objectContaining({ defId: "rail_cannon", x: 2, y: 0, rotation: N, locked: true }),
        expect.objectContaining({ defId: "rail_cannon", x: 3, y: 0, rotation: N, locked: true }),
        expect.objectContaining({ defId: "twin_bus", x: 0, y: 2, rotation: E, locked: true }),
        expect.objectContaining({ defId: "twin_bus", x: 3, y: 4, rotation: N, locked: true }),
      ]);
      expect(PIECE_DEFS.twin_bus.cells[0].producer).toMatchObject({ cadence: 3, value: 2, initialCountdown: 3 });

      const leftShieldCell = rotateCellDef(PIECE_DEFS.twin_bus.cells[1], E);
      expect([0 + leftShieldCell.dx, 2 + leftShieldCell.dy]).toEqual([0, 3]);
      expect(leftShieldCell.ports).toEqual({ N: "closed", E: "closed", S: "closed", W: "input" });

      const rightShieldCell = rotateCellDef(PIECE_DEFS.twin_bus.cells[1], N);
      expect([3 + rightShieldCell.dx, 4 + rightShieldCell.dy]).toEqual([4, 4]);
      expect(rightShieldCell.ports).toEqual({ N: "closed", E: "closed", S: "input", W: "closed" });

      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(SYMPATHY.enemyInitialPieces.length);
    });

    it("curates a razor-sharp 8-card Bin — ONE Resonator, 2 Straight Pipes, 5 Elbows; ZERO movable Cannons, ZERO Portal, ZERO Capacitor/Booster/Combiner/Arc 2", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect(tray.filter((id) => id === "resonator")).toHaveLength(1);
      expect(tray.filter((id) => id === "straight_pipe")).toHaveLength(2);
      expect(tray.filter((id) => id === "elbow_pipe")).toHaveLength(5);
      expect(tray).toHaveLength(8);

      for (const banned of [
        "rail_cannon",
        "portal_in",
        "portal_out",
        "capacitor",
        "cap_elbow",
        "fuse_cannon",
        "tuning_fork",
        "booster_coil",
        "boost_cannon",
        "boost_elbow",
        "combiner",
        "forge_junction",
        "sync_gate",
        "aegis_clamp",
        "cryo_rail",
        "armor_block",
        "echo_frame",
        "shuttle_doubler",
        "pingpong_shuttle",
        "momentum_straight",
        "momentum_elbow",
        "momentum_bar",
        "overclock_arm",
        "doubler",
        "flywheel_base",
        "splitter_wedge",
        "alternator_gate",
        "skim_pipe",
        "crossover_bridge",
        "pulse_core",
        "heavy_core",
        "twin_bus",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds Bellringer from 100% honest rivalTwin hardware — earlier Arc 3 callbacks only, ZERO enemy_resonator spoiler", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = SYMPATHY.enemyInitialPieces.map((p) => p.defId);

      for (const banned of [
        "enemy_resonator",
        "enemy_tuning_fork",
        "enemy_fuse_cannon",
        "enemy_capacitor",
        "enemy_accumulator",
        "enemy_retaliation_core",
        "enemy_overflow_core",
        "enemy_cryo",
        "enemy_boost_cryo",
        "enemy_spacer",
        "enemy_combiner",
        "enemy_echo_frame",
        "enemy_shuttle_doubler",
        "enemy_pingpong_shuttle",
        "enemy_overclock_arm",
        "enemy_multiplier",
      ]) {
        expect(used, banned).not.toContain(banned);
      }

      expect(used.filter((id) => id === "enemy_portal_in")).toHaveLength(1);
      expect(used.filter((id) => id === "enemy_portal_out")).toHaveLength(1);
      expect(used.filter((id) => id === "enemy_sync_gate")).toHaveLength(1);
      for (const spec of SYMPATHY.enemyInitialPieces) {
        expect(spec.initialOrbs ?? [], spec.instanceId).toEqual([]);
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

  describe("Bellringer's machine (static, flat ⛨ 3 Wall starting on tick 2 + synced 6-chime every 3 ticks)", () => {
    const r = play([]);

    it("holds a flat ⛨ 3 Wall on EVERY tick from tick 2 through tick 16 (Lane A, Lane B, and warped Lane C)", () => {
      expect(r.rivalClashes).toBe(0);
      expect(r.rivalWarps).toEqual(
        [3, 6, 9, 12, 15].map((tick) => ({ tick, value: 3, fromX: 2, fromY: 2, toX: 2, toY: 3 })),
      );
      expect(r.rivalShields.map((s) => s.tick)).toEqual(Array.from({ length: 15 }, (_, i) => i + 2));
      for (const s of r.rivalShields) {
        expect(s.value, `tick ${s.tick}`).toBe(3);
      }
    });

    it("latches two unequal Heavy legs in enemy_sync_gate and tolls 3 + 3 = 6 on ticks 4, 7, 10, 13, 16 (30 HP gone on tick 16)", () => {
      expect(r.rivalSyncReleases.map((s) => s.tick)).toEqual([4, 7, 10, 13, 16]);
      expect(groupByTick(r.rivalHits)).toEqual(
        [4, 7, 10, 13, 16].map((tick) => ({ tick, shots: 2, raw: 6, blocked: 0, hpLoss: 6 })),
      );
      expectDefeat(r, 16, 15);
    });
  });

  describe("losing lines (passive, no-Resonator, unsynced partial-damage & single-wing)", () => {
    it("PASSIVE play deals 0 damage and loses on tick 16 with Bellringer at 15 HP", () => {
      const r = play([]);
      expect(r.playerHits).toEqual([]);
      expect(r.playerShields).toEqual([]);
      expectDefeat(r, 16, 15);
    });

    it("NO-RESONATOR synchronized dual lanes into locked cannons (2 + 2 = 4 vs ⛨ 3 = 1 dmg/beat) only deal 3/15 and lose on tick 16", () => {
      const r = play(NO_RESONATOR_SYNCED);
      expect(r.playerResonatorProduces).toEqual([]);
      expect(groupByTick(r.playerHits)).toEqual([
        { tick: 6, shots: 1, raw: 2, blocked: 2, hpLoss: 0 },
        { tick: 9, shots: 2, raw: 4, blocked: 3, hpLoss: 1 },
        { tick: 12, shots: 2, raw: 4, blocked: 3, hpLoss: 1 },
        { tick: 15, shots: 2, raw: 4, blocked: 3, hpLoss: 1 },
      ]);
      expectDefeat(r, 16, 12);
    });

    it("UNSYNCED RESONATOR (naive straight right pipes: d=2 vs d=3) rings 2s only, visibly chips 1 per beat (8/15 dmg), yet loses on tick 16", () => {
      const r = play(UNSYNCED_STRAIGHT);
      expect(r.playerClashes).toBe(0);
      expect(r.playerResonatorProduces.length).toBeGreaterThan(0);
      expect(r.playerResonatorProduces.every((p) => p.value === 2)).toBe(true);
      expect(groupByTick(r.playerHits)).toEqual(
        [6, 7, 9, 10, 12, 13, 15, 16].map((tick) => ({ tick, shots: 2, raw: 4, blocked: 3, hpLoss: 1 })),
      );
      expect(SYMPATHY.enemyMaxHp - r.final.enemy.hp).toBe(8);
      expectDefeat(r, 16, 7);
    });

    it("SINGLE-WING RESONATOR (only left wing fed) chips 1 per 3-tick cycle (4/15 dmg) and loses on tick 16", () => {
      const r = play(SINGLE_WING_ONLY);
      expect(r.playerResonatorProduces.every((p) => p.value === 2)).toBe(true);
      expect(groupByTick(r.playerHits)).toEqual(
        [6, 9, 12, 15].map((tick) => ({ tick, shots: 2, raw: 4, blocked: 3, hpLoss: 1 })),
      );
      expectDefeat(r, 16, 11);
    });
  });

  describe("adversarial 1-source self-loop & flip-loop regressions (exhaustive over ALL legal Resonator slots)", () => {
    it("enumerates EVERY legal Resonator slot on the twin-chamber board — ONLY 5 slots exist, and ZERO allow a 1-source loop", () => {
      const s = freshState();
      const resItem = s.tray.find((t) => t.defId === "resonator")!;
      const legalHorizontal: Array<[number, number]> = [];
      const legalVertical: Array<[number, number]> = [];
      for (let x = 0; x < SYMPATHY.boardWidth; x++) {
        for (let y = 0; y < SYMPATHY.boardHeight; y++) {
          if (placePiece(s, PIECE_DEFS, resItem.trayId, x, y, N, false).ok) legalHorizontal.push([x, y]);
          if (placePiece(s, PIECE_DEFS, resItem.trayId, x, y, E, false).ok) legalVertical.push([x, y]);
        }
      }
      // Horizontal: ONLY (2,1) [intended] and (1,4) [sealed back row].
      expect(legalHorizontal).toEqual([
        [1, 4],
        [2, 1],
      ]);
      // Vertical: ONLY (1,2), (1,3), (3,2) — all sealed by the (2,2)/(2,3) center divider!
      expect(legalVertical).toEqual([
        [1, 2],
        [1, 3],
        [3, 2],
      ]);
    });

    it("ASTRA'S (1,1) E/W FLIP-LOOP AND (2,2) ROTATE-180° LOOP ARE BOTH PHYSICALLY BLOCKED", () => {
      const s = freshState();
      const resItem = s.tray.find((t) => t.defId === "resonator")!;
      // (1,1) E/W blocked by locked Cannon (1,0) & pylons (0,0)/(0,1); zero movable cannons in Bin.
      expect(placePiece(s, PIECE_DEFS, resItem.trayId, 1, 1, E, false).ok).toBe(false);
      expect(placePiece(s, PIECE_DEFS, resItem.trayId, 1, 1, W, false).ok).toBe(false);
      expect(s.tray.some((t) => t.defId === "rail_cannon")).toBe(false);
      // (2,2) horizontal & vertical BOTH blocked by the (2,2)/(2,3) center twin-chamber divider!
      expect(placePiece(s, PIECE_DEFS, resItem.trayId, 2, 2, N, false).ok).toBe(false);
      expect(placePiece(s, PIECE_DEFS, resItem.trayId, 2, 2, S, false).ok).toBe(false);
      expect(placePiece(s, PIECE_DEFS, resItem.trayId, 2, 2, E, false).ok).toBe(false);
      expect(placePiece(s, PIECE_DEFS, resItem.trayId, 2, 2, W, false).ok).toBe(false);
    });

    it("BOTH HORIZONTAL SLOTS ((2,1) and (1,4)) ARE PHYSICALLY LOCKED AGAINST FLIP OR ROTATE", () => {
      for (const [x, y] of [
        [2, 1],
        [1, 4],
      ] as const) {
        const s = place(freshState(), Resonator(x, y, N));
        const resPiece = s.player.board.pieces.find((p) => p.defId === "resonator")!;
        expect(flipPiece(s, PIECE_DEFS, resPiece.instanceId).ok, `flip (${x},${y})`).toBe(false);
        expect(rotatePiece(s, PIECE_DEFS, resPiece.instanceId, 1).ok, `rotCW (${x},${y})`).toBe(false);
        expect(rotatePiece(s, PIECE_DEFS, resPiece.instanceId, 3).ok, `rotCCW (${x},${y})`).toBe(false);
      }
    });

    it("VERTICAL SLOT (3,2) LIVE FLIP-LOOP ATTEMPT — Left Bus (W entry) and East return (E entry) have opposite orientations, NEVER overlap, deal 0 dmg", () => {
      // Right Bus (3,4) is blocked by bottom wing (3,3) (no S input!). Only Left Bus can reach top wing (3,1)
      // via (1,2)→(1,1)→(2,1) (d=4, ticks 7, 10, 13, 16) entering from WEST.
      // East loop (3,2)→(4,2)[W→S]→(4,3)[N→W]→(3,3) returns from EAST — flipping to W on tick 10 spills Left Bus!
      const r = play(
        [
          [Resonator(3, 2, E)],
          [Elbow(1, 2, E, true), Elbow(1, 1, N), Pipe(2, 1, E)],
          [Elbow(4, 2, E), Elbow(4, 3, S)],
        ],
        {
          10: (s) => flipAt(s, [3, 2]), // flip W to catch returned 2 at (3,3) → spills Left Bus's tick-10 orb!
          11: (s) => flipAt(s, [3, 2]), // flip E so core sends 2 East again
          13: (s) => flipAt(s, [3, 2]),
          14: (s) => flipAt(s, [3, 2]),
          16: (s) => flipAt(s, [3, 2]),
        },
      );
      // Resonator core NEVER exceeds value 2 (no two-wing overlap!) and deals 0 damage → Defeat on tick 16!
      expect(r.playerResonatorProduces.every((p) => p.value === 2)).toBe(true);
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 16, 15);
    });

    it("VERTICAL SLOTS (1,2) & (1,3) ARE COMPLETELY SEALED BY THE (2,2)/(2,3) DIVIDER — core cannot exit either side, 0 dmg", () => {
      // At (1,3) rot E: Left Bus (0,2) feeds top wing (1,2) directly (d=1, ticks 4, 7, 10, 13, 16),
      // but core (1,3) fires straight into blocked divider (2,3) [or SHD (0,3) if flipped W] → 0 dmg!
      const r13 = play([[Resonator(1, 3, E)]]);
      expect(r13.playerResonatorProduces.every((p) => p.value === 2)).toBe(true);
      expect(r13.playerHits).toEqual([]);
      expectDefeat(r13, 16, 15);

      // At (1,2) rot E: Left Bus (0,2) fires into core (1,2) (no input!), wings (1,1) & (1,3) unreachable → 0 produces, 0 dmg!
      const r12 = play([[Resonator(1, 2, E)]]);
      expect(r12.playerResonatorProduces).toEqual([]);
      expect(r12.playerHits).toEqual([]);
      expectDefeat(r12, 16, 15);
    });
  });

  describe("winning lines (synchronized wings ring 4 → 2 + 4 + 2 = 8 cracks ⛨ 3 for 5, 10–16 ticks)", () => {
    it("INTENDED (East +2 detour): Resonator (2,1) + Elbow (1,2) + 4-elbow detour wins cleanly on tick 15 with 6/30 HP left", () => {
      const r = play(INTENDED);
      expect(r.builtOnTurn).toBe(3);
      expect(r.playerClashes).toBe(0);
      expect(r.rivalClashes).toBe(0);
      expect(r.playerShields).toEqual([]);

      // Tick 5: opening left 2-orb rings 2 alone; ticks 8, 11, 14: BOTH wings arrive together → rings 4!
      expect(r.playerResonatorProduces).toEqual([
        { tick: 5, x: 2, y: 1, value: 2 },
        { tick: 8, x: 2, y: 1, value: 4 },
        { tick: 11, x: 2, y: 1, value: 4 },
        { tick: 14, x: 2, y: 1, value: 4 },
      ]);

      // Tick 6 chips 1 (4 vs ⛨ 3); ticks 9, 12, 15 land 2 + 4 + 2 = 8 pooled volleys cracking ⛨ 3 for 5 (1 + 5 + 5 + 4 = 15 HP)!
      expect(groupByTick(r.playerHits)).toEqual([
        { tick: 6, shots: 2, raw: 4, blocked: 3, hpLoss: 1 },
        { tick: 9, shots: 3, raw: 8, blocked: 3, hpLoss: 5 },
        { tick: 12, shots: 3, raw: 8, blocked: 3, hpLoss: 5 },
        { tick: 15, shots: 3, raw: 8, blocked: 3, hpLoss: 4 },
      ]);
      for (const tick of [9, 12, 15]) {
        const shots = r.playerHits.filter((h) => h.tick === tick).sort((a, b) => a.x - b.x);
        expect(shots.map((s) => [s.x, s.raw])).toEqual([
          [1, 2],
          [2, 4],
          [3, 2],
        ]);
      }

      // Chimes on ticks 4, 7, 10, 13 = 24 dmg (6/30 HP left); Bellringer falls on tick 15 before tick 16's lethal chime!
      expect(groupByTick(r.rivalHits)).toEqual(
        [4, 7, 10, 13].map((tick) => ({ tick, shots: 2, raw: 6, blocked: 0, hpLoss: 6 })),
      );
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 6, 0]);
    });

    it.each([
      [
        "Hint 3 order: Resonator T1, 4 elbows T2, 5th elbow T3",
        [
          [Resonator(2, 1)],
          [Elbow(1, 2, E, true), Elbow(3, 3, N), Elbow(4, 3, E, true), Elbow(4, 2, N, true)],
          [Elbow(3, 2, W)],
        ],
      ],
      [
        "Elbows first T1–T2, Resonator T3",
        [
          [Elbow(1, 2, E, true), Elbow(3, 3, N), Elbow(4, 3, E, true), Elbow(4, 2, N, true)],
          [Elbow(3, 2, W)],
          [Resonator(2, 1)],
        ],
      ],
      [
        "Right detour first T1, Left elbow + Resonator T2–T3",
        [
          [Elbow(3, 3, N), Elbow(4, 3, E, true), Elbow(4, 2, N, true), Elbow(3, 2, W)],
          [Resonator(2, 1)],
          [Elbow(1, 2, E, true)],
        ],
      ],
      [
        "Delayed build: Elbows T2–T3, Resonator T4",
        [
          [],
          [Elbow(1, 2, E, true), Elbow(3, 3, N), Elbow(4, 3, E, true), Elbow(4, 2, N, true)],
          [Elbow(3, 2, W)],
          [Resonator(2, 1)],
        ],
      ],
    ] as const)("wins cleanly on tick 15 at 6/30 HP across natural build orders (%s)", (_label, turns) => {
      const r = play(turns.map((t) => [...t]));
      expect(r.playerClashes).toBe(0);
      expect(r.playerResonatorProduces.filter((p) => p.value === 4).map((p) => p.tick)).toEqual([8, 11, 14]);
      const syncedVolleys = groupByTick(r.playerHits).filter((v) => v.raw === 8);
      expect(syncedVolleys.map((v) => v.tick)).toEqual([9, 12, 15]);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBeGreaterThanOrEqual(10);
      expect(r.ticks).toBeLessThanOrEqual(16);
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 6, 0]);
    });

    it("RECOVERY line: start with naive straight pipes on T2, swap to the +2 elbow detour on T4 → wins on tick 15", () => {
      const r = play(
        [
          [Resonator(2, 1)],
          [Elbow(1, 2, E, true), Pipe(3, 3, N), Pipe(3, 2, N)],
        ],
        {
          4: (s) => {
            let next = removeAt(removeAt(s, [3, 3]), [3, 2]);
            for (const p of RIGHT_DETOUR_EAST) next = place(next, p);
            return next;
          },
        },
      );
      expect(r.playerResonatorProduces.filter((p) => p.value === 4).map((p) => p.tick)).toEqual([8, 11, 14]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 6, 0]);
    });

    it("Hint 3, played literally turn by turn, wins on tick 15 with 6/30 HP left", () => {
      let s = freshState();
      // Turn 1: Resonator directly beneath the three locked Rail Cannons -> (2,1).
      s = place(s, Resonator(2, 1));
      expect(s.player.mana).toBe(0);
      s = stepTick(s, PIECE_DEFS, SYMPATHY).nextState;

      // Turn 2: Elbow east of left Twin Bus (1,2) turning N, plus first 3 elbows of the right +2 detour.
      s = place(s, Elbow(1, 2, E, true));
      s = place(s, Elbow(3, 3, N));
      s = place(s, Elbow(4, 3, E, true));
      s = place(s, Elbow(4, 2, N, true));
      expect(s.player.mana).toBe(0);
      s = stepTick(s, PIECE_DEFS, SYMPATHY).nextState;

      // Turn 3: final Elbow (3,2) turning N into right wing.
      s = place(s, Elbow(3, 2, W));
      expect(s.player.mana).toBe(3);

      let ticks = 2;
      const resonatorFours: number[] = [];
      const volleys: Volley[] = [];
      while (s.outcome === "ongoing" && ticks < HORIZON) {
        const res = stepTick(s, PIECE_DEFS, SYMPATHY);
        ticks++;
        const tickHits: Hit[] = [];
        for (const e of res.events) {
          if (e.type === "produce" && e.side === "player" && e.source === "resonator" && e.value === 4) {
            resonatorFours.push(ticks);
          }
          if (e.type === "damage" && e.sourceSide === "player") {
            tickHits.push({ tick: ticks, x: e.x, y: e.y, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss });
          }
        }
        if (tickHits.length > 0) volleys.push(...groupByTick(tickHits));
        s = res.nextState;
      }

      expect(resonatorFours).toEqual([8, 11, 14]);
      expect(volleys).toEqual([
        { tick: 6, shots: 2, raw: 4, blocked: 3, hpLoss: 1 },
        { tick: 9, shots: 3, raw: 8, blocked: 3, hpLoss: 5 },
        { tick: 12, shots: 3, raw: 8, blocked: 3, hpLoss: 5 },
        { tick: 15, shots: 3, raw: 8, blocked: 3, hpLoss: 4 },
      ]);
      expect(s.outcome).toBe("victory");
      expect([ticks, s.player.hp, s.enemy.hp]).toEqual([15, 6, 0]);
    });
  });

  describe("exhaustive static search: NO Resonator-free build can ever win", () => {
    it("enumerates every reachable Resonator-free pipe/elbow pair into the 3 locked cannons and confirms 0 winners (max 3/15 dmg)", () => {
      const leftLanes = enumerateResonatorFreeLanes(LEFT_BUS, 8);
      const rightLanes = enumerateResonatorFreeLanes(RIGHT_BUS, 8);
      expect(leftLanes.length).toBeGreaterThanOrEqual(2);
      expect(rightLanes.length).toBeGreaterThanOrEqual(2);

      const maxPipes = SYMPATHY.playerTrayDefIds.filter((d) => d === "straight_pipe").length;
      const maxElbows = SYMPATHY.playerTrayDefIds.filter((d) => d === "elbow_pipe").length;

      const seen = new Map<string, Placement[]>();

      for (const l of leftLanes) {
        const key = `L${l.steps}@${l.cannon}|—`;
        if (!seen.has(key)) seen.set(key, l.pieces);
      }
      for (const r of rightLanes) {
        const key = `—|R${r.steps}@${r.cannon}`;
        if (!seen.has(key)) seen.set(key, r.pieces);
      }
      for (const l of leftLanes) {
        for (const r of rightLanes) {
          if (l.cannon === r.cannon) continue;
          if (l.pipes + r.pipes > maxPipes || l.elbows + r.elbows > maxElbows) continue;
          const key = `L${l.steps}@${l.cannon}|R${r.steps}@${r.cannon}`;
          if (seen.has(key)) continue;
          const lCells = new Set(l.cells);
          if (r.cells.some((c) => lCells.has(c))) continue;
          seen.set(key, [...l.pieces, ...r.pieces]);
        }
      }

      expect(seen.size).toBeGreaterThanOrEqual(5);
      // Confirm synced pair (`L3@1,0|R6@3,0` → ticks 9, 12, 15) is covered.
      expect(seen.has("L3@1,0|R6@3,0")).toBe(true);

      const winners: string[] = [];
      let bestDamage = 0;
      for (const [key, pieces] of seen) {
        const run = play(pieces);
        const dmg = SYMPATHY.enemyMaxHp - run.final.enemy.hp;
        if (dmg > bestDamage) bestDamage = dmg;
        if (run.final.outcome === "victory") winners.push(key);
        expect(run.final.outcome, key).toBe("defeat");
        expect(run.ticks, key).toBe(16);
      }

      expect(winners).toEqual([]);
      expect(bestDamage).toBe(3);
    });
  });
});
