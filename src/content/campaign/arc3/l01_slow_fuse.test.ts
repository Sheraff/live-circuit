import { describe, expect, it } from "vitest";
import { placePiece } from "../../../engine/actions";
import { DIRECTIONS, rotateCellDef, transformPorts } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { SLOW_FUSE } from "./l01_slow_fuse";

/** Generous horizon: every line here decides by tick 15. */
const HORIZON = 30;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W
const N: Dir = 0;
const E: Dir = 1;
const S: Dir = 2;
const W: Dir = 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const LEFT_CORE = { x: 1, y: 3 };
const RIGHT_CORE = { x: 2, y: 3 };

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

const Cap = (x: number, y: number, rot: Rotation = N, flip = false) => at("capacitor", x, y, rot, flip);
const Cannon = (x: number, y: number, heading: Rotation = N) => at("rail_cannon", x, y, heading);
const Pipe = (x: number, y: number, heading: Rotation = N) => at("straight_pipe", x, y, heading);
/** Elbow Pipe entered heading `heading`: turns right (CW) by default, left (CCW) when `left`. */
const Elbow = (x: number, y: number, heading: Rotation = N, left = false) => at("elbow_pipe", x, y, heading, left);

// ---------------------------------------------------------------------------
// Reference builds (Left Core at (1,3), Right Core at (2,3), both facing North)
// ---------------------------------------------------------------------------

/** Hint 3 / tightest 2-lane S+W build: Right → S, Left → Elbow → W, Cap → Cannon. */
const INTENDED = [Cap(2, 2), Cannon(2, 1), Elbow(1, 2, N)];
/** Front-row Cannon variant A: Straight Pipe between Cap and Cannon. */
const FRONT_ROW_AFTER = [Cap(2, 2), Pipe(2, 1), Cannon(2, 0), Elbow(1, 2, N)];
/** Front-row Cannon variant B: both cores step North once before banking at (2,1). */
const FRONT_ROW_BEFORE = [Pipe(2, 2), Cap(2, 1), Cannon(2, 0), Pipe(1, 2), Elbow(1, 1, N)];
/** Mirrored build: flipped Capacitor at (1,2) (S & E → N) + left-turning Elbow at (2,2). */
const MIRRORED_FLIP = [Cap(1, 2, N, true), Cannon(1, 1), Elbow(2, 2, N, true)];
/** Unflipped rotated-CCW Capacitor at (1,2) (rot 3: E & S → W) firing into Cannon at (0,2). */
const ROTATED_WEST = [Cap(1, 2, W), Cannon(0, 2, W), Elbow(2, 2, N, true)];
/** 1-lane banking: Right Core → Capacitor → Cannon (4s on 6, 10, 14). */
const ONE_LANE_CAP = [Cap(2, 2), Cannon(2, 1)];
/** Naive direct unbanked lane: Right Core → Cannon (2s on 3, 5, 7 …). */
const NAIVE_DIRECT = [Cannon(2, 2)];

type WarpEvent = Extract<TickEvent, { type: "portal_warp" }>;
type ReleaseEvent = Extract<TickEvent, { type: "accumulate_release" }>;
type ChargeEvent = Extract<TickEvent, { type: "accumulate_charge" }>;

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
  rivalShields: Array<{ tick: number; value: number; x: number; y: number }>;
  rivalWarps: Array<{ tick: number; value: number; fromX: number; fromY: number; toX: number; toY: number }>;
  playerReleases: Array<{ tick: number; value: number; x: number; y: number }>;
  playerCharges: Array<{ tick: number; addedValue: number; storedValue: number; x: number; y: number }>;
}

function freshState(enc: EncounterDefinition = SLOW_FUSE): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

/**
 * Plays a build either by explicit turn (`turns[0]` on turn 1 …) or, for a flat list, first-fit
 * greedy against the turn's 4-mana cap. `actions[turn]` runs after the build step.
 */
function play(
  build: Placement[] | Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = SLOW_FUSE,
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
    rivalShields: [],
    rivalWarps: [],
    playerReleases: [],
    playerCharges: [],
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
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield" && e.side === "enemy") {
        log.rivalShields.push({ tick, value: e.value, x: e.x, y: e.y });
      }
      if (e.type === "portal_warp" && e.side === "enemy") {
        const w = e as WarpEvent;
        log.rivalWarps.push({ tick, value: w.value, fromX: w.fromX, fromY: w.fromY, toX: w.toX, toY: w.toY });
      }
      if (e.type === "accumulate_release" && e.side === "player") {
        const rel = e as ReleaseEvent;
        log.playerReleases.push({ tick, value: rel.value, x: rel.x, y: rel.y });
      }
      if (e.type === "accumulate_charge" && e.side === "player") {
        const ch = e as ChargeEvent;
        log.playerCharges.push({ tick, addedValue: ch.addedValue, storedValue: ch.storedValue, x: ch.x, y: ch.y });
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

/** Player-built twins of every rival piece used by Bastion (same physical module, rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_conduit: "straight_pipe",
  enemy_portal_in: "portal_in",
  enemy_portal_out: "portal_out",
  enemy_barrier: "aegis_clamp",
  enemy_cannon: "rail_cannon",
};

// ---------------------------------------------------------------------------
// Exhaustive static search helpers
// ---------------------------------------------------------------------------

/** Every legal unbanked path from `core` into `rail_cannon` using pipes and elbows from the Bin. */
function enumerateUnbankedLines(core: { x: number; y: number }): Placement[][] {
  const results: Placement[][] = [];
  const inv: Record<string, number> = { straight_pipe: 0, elbow_pipe: 1 };
  const used = new Set([`${LEFT_CORE.x},${LEFT_CORE.y}`, `${RIGHT_CORE.x},${RIGHT_CORE.y}`]);
  const free = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < SLOW_FUSE.boardWidth && y < SLOW_FUSE.boardHeight && !used.has(`${x},${y}`);

  const rec = (x: number, y: number, heading: Dir, pieces: Placement[]) => {
    const nx = x + DX[heading];
    const ny = y + DY[heading];
    if (!free(nx, ny)) return;
    const k = `${nx},${ny}`;
    // Terminate with Rail Cannon facing `heading`.
    results.push([...pieces, Cannon(nx, ny, heading)]);
    used.add(k);
    if (inv.straight_pipe > 0) {
      inv.straight_pipe--;
      rec(nx, ny, heading, [...pieces, Pipe(nx, ny, heading)]);
      inv.straight_pipe++;
    }
    if (inv.elbow_pipe > 0) {
      inv.elbow_pipe--;
      for (const [nd, left] of [
        [((heading + 1) % 4) as Dir, false],
        [((heading + 3) % 4) as Dir, true],
      ] as const) {
        rec(nx, ny, nd, [...pieces, Elbow(nx, ny, heading, left)]);
      }
      inv.elbow_pipe++;
    }
    used.delete(k);
  };
  rec(core.x, core.y, N, []);
  return results;
}

/**
 * Every legal path from `core` that enters `(targetX, targetY)` from world-direction `needEntryFrom`
 * (the side of the target cell facing the arriving orb) using at most `inv` conduits.
 */
function enumeratePathsToCell(
  core: { x: number; y: number },
  targetX: number,
  targetY: number,
  needEntryFrom: Dir,
  blocked: ReadonlySet<string>,
  maxPipes: number,
  maxElbows: number,
): Array<{ pieces: Placement[]; cells: string[]; pipesUsed: number; elbowsUsed: number }> {
  const results: Array<{ pieces: Placement[]; cells: string[]; pipesUsed: number; elbowsUsed: number }> = [];
  const used = new Set(blocked);
  const free = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < SLOW_FUSE.boardWidth && y < SLOW_FUSE.boardHeight && !used.has(`${x},${y}`);
  const oppositeDir = (d: Dir): Dir => ((d + 2) % 4) as Dir;

  const rec = (
    x: number,
    y: number,
    heading: Dir,
    pieces: Placement[],
    cells: string[],
    pipesUsed: number,
    elbowsUsed: number,
  ) => {
    const nx = x + DX[heading];
    const ny = y + DY[heading];
    if (nx === targetX && ny === targetY) {
      if (oppositeDir(heading) === needEntryFrom) {
        results.push({ pieces: [...pieces], cells: [...cells], pipesUsed, elbowsUsed });
      }
      return;
    }
    if (!free(nx, ny)) return;
    const k = `${nx},${ny}`;
    used.add(k);
    if (pipesUsed < maxPipes) {
      rec(nx, ny, heading, [...pieces, Pipe(nx, ny, heading)], [...cells, k], pipesUsed + 1, elbowsUsed);
    }
    if (elbowsUsed < maxElbows) {
      for (const [nd, left] of [
        [((heading + 1) % 4) as Dir, false],
        [((heading + 3) % 4) as Dir, true],
      ] as const) {
        rec(nx, ny, nd, [...pieces, Elbow(nx, ny, heading, left)], [...cells, k], pipesUsed, elbowsUsed + 1);
      }
    }
    used.delete(k);
  };
  rec(core.x, core.y, N, [], [], 0, 0);
  return results;
}

describe("Arc 3 · L1 Slow Fuse", () => {
  describe("metadata & legality", () => {
    it("is tagged as Arc 3 · Level 1 intro on a 4×4 board with 3 progressive hints", () => {
      expect(SLOW_FUSE.id).toBe("arc3-01-slow-fuse");
      expect(SLOW_FUSE.name).toBe("Slow Fuse");
      expect(SLOW_FUSE.subtitle.trim().split(/\s+/).length).toBeGreaterThanOrEqual(2);
      expect(SLOW_FUSE.subtitle.trim().split(/\s+/).length).toBeLessThanOrEqual(4);
      expect(SLOW_FUSE.difficulty).toBe(1);
      expect(SLOW_FUSE.arcId).toBe("arc-3");
      expect(SLOW_FUSE.levelIndex).toBe(1);
      expect(SLOW_FUSE.levelKind).toBe("intro");
      expect([SLOW_FUSE.boardWidth, SLOW_FUSE.boardHeight]).toEqual([4, 4]);
      expect(SLOW_FUSE.playerBlockedCells ?? []).toEqual([]);
      expect(SLOW_FUSE.scriptedEvents).toEqual([]);
      expect([SLOW_FUSE.playerMaxHp, SLOW_FUSE.enemyMaxHp, SLOW_FUSE.playerMaxMana]).toEqual([14, 10, 4]);
      expect(SLOW_FUSE.hints).toHaveLength(3);
      for (const hint of SLOW_FUSE.hints ?? []) expect(hint.length).toBeGreaterThan(50);
      for (const text of [...(SLOW_FUSE.hints ?? []), SLOW_FUSE.description]) {
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b(col|column|row)\s*\d+/i);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\s*(?:→|->|&)\s*[NSEW]\b/);
        expect(text).not.toMatch(/\b(time\s*spine|Tab)\b/i);
      }
    });

    it("starts from TWO locked Pulse Cores on the back row at (1,3) and (2,3)", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(2);
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({ defId: "pulse_core", x: 1, y: 3, rotation: N, locked: true }),
        expect.objectContaining({ defId: "pulse_core", x: 2, y: 3, rotation: N, locked: true }),
      ]);
      expect(PIECE_DEFS.pulse_core.cells[0].producer).toMatchObject({ cadence: 2, value: 2, initialCountdown: 2 });
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(SLOW_FUSE.enemyInitialPieces.length);
    });

    it("enforces Bin hygiene: lean 3-card Bin (ONE Capacitor, ONE Rail Cannon, ONE Elbow Pipe) — NO dead pipes, Booster, Heavy, Arc 2, Cryo, or Armor", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(["capacitor", "elbow_pipe", "rail_cannon"]);
      expect(tray.filter((id) => id === "rail_cannon")).toHaveLength(1);
      expect(tray.filter((id) => id === "capacitor")).toHaveLength(1);
      expect(tray.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0)).toBe(5);

      for (const banned of [
        "booster_coil",
        "boost_cannon",
        "boost_elbow",
        "heavy_core",
        "core_elbow",
        "momentum_straight",
        "momentum_elbow",
        "momentum_bar",
        "shuttle_doubler",
        "pingpong_shuttle",
        "echo_frame",
        "combiner",
        "skim_pipe",
        "overclock_arm",
        "doubler",
        "cryo_rail",
        "armor_block",
        "fuse_cannon",
        "cap_elbow",
        "portal_in",
        "portal_out",
        "sync_gate",
        "resonator",
        "aegis_clamp",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds Bastion from 100% honest rivalTwin hardware — real Portal In/Out tease and NO Capacitor/Cryo/Armor", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = SLOW_FUSE.enemyInitialPieces.map((p) => p.defId);

      // No Capacitor spoiler on L1, and zero Cryo/Armor in Arc 3.
      for (const banned of [
        "enemy_capacitor",
        "enemy_accumulator",
        "enemy_fuse_cannon",
        "enemy_cryo",
        "enemy_boost_cryo",
        "enemy_spacer",
        "enemy_overclock_arm",
      ]) {
        expect(used, banned).not.toContain(banned);
      }

      // Real L4 Wormhole tease: one enemy_portal_in and one enemy_portal_out.
      expect(used.filter((id) => id === "enemy_portal_in")).toHaveLength(1);
      expect(used.filter((id) => id === "enemy_portal_out")).toHaveLength(1);

      // 100% rivalTwin parity check against the corresponding player module rotated 180°.
      for (const defId of new Set(used)) {
        expect(rivalIds.has(defId), defId).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twin = PIECE_DEFS[TWIN_OF[defId]];
        expect(twin, `${defId} maps to a player twin`).toBeDefined();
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

  describe("Bastion's machine (honest Wall + real Portal warp tease)", () => {
    const passive = play([]);

    it("warps its odd-tick clamp lane from the back row (2,0) to the front (3,2) with real portal_warp events", () => {
      expect(passive.rivalWarps).toEqual(
        [2, 4, 6, 8, 10, 12, 14].map((tick) => ({ tick, value: 2, fromX: 2, fromY: 0, toX: 3, toY: 2 })),
      );
    });

    it("holds a flat ⛨ 2 Wall on EVERY single tick from tick 2 onward (direct even + warped odd)", () => {
      expect(passive.rivalShields.map((s) => s.tick)).toEqual(Array.from({ length: 14 }, (_, i) => i + 2));
      for (const s of passive.rivalShields) {
        expect(s, `tick ${s.tick}`).toMatchObject(
          s.tick % 2 === 0 ? { value: 2, x: 1, y: 3 } : { value: 2, x: 3, y: 3 },
        );
      }
    });

    it("pokes for 2 damage on every odd tick (3, 5, 7, 9, 11, 13, 15) — passive play loses on tick 15", () => {
      expect(passive.rivalHits).toEqual(
        [3, 5, 7, 9, 11, 13, 15].map((tick) => ({ tick, raw: 2, blocked: 0, hpLoss: 2 })),
      );
      expectDefeat(passive, 15, 10);
    });
  });

  describe("losing lines (unbanked bounces & 1-lane shortfall)", () => {
    it("naive direct Pulse → Cannon bounces off Bastion's ⛨ 2 Wall on every beat and loses on tick 15", () => {
      const r = play(NAIVE_DIRECT);
      expect(r.playerHits).toEqual([3, 5, 7, 9, 11, 13, 15].map((tick) => ({ tick, raw: 2, blocked: 2, hpLoss: 0 })));
      expectDefeat(r, 15, 10);
    });

    it("elbowed unbanked Pulse → Elbow → Cannon lands on even ticks and still bounces off ⛨ 2 for 0 HP", () => {
      const r = play([Elbow(2, 2, N), Cannon(3, 2, E)]);
      expect(r.playerHits).toEqual([4, 6, 8, 10, 12, 14].map((tick) => ({ tick, raw: 2, blocked: 2, hpLoss: 0 })));
      expectDefeat(r, 15, 10);
    });

    it("1-lane banking (Pulse → Capacitor → Cannon) pierces with 4s on ticks 6, 10, 14 (6/10 HP) — loses on tick 15", () => {
      const r = play(ONE_LANE_CAP);
      expect(r.playerReleases).toEqual([5, 9, 13].map((tick) => ({ tick, value: 4, x: 2, y: 2 })));
      expect(r.playerHits).toEqual([6, 10, 14].map((tick) => ({ tick, raw: 4, blocked: 2, hpLoss: 2 })));
      expectDefeat(r, 15, 4);
    });

    it("strict single-card deletions: dropping capacitor, rail_cannon, or elbow_pipe from the intended build loses cleanly", () => {
      for (const dropId of ["capacitor", "rail_cannon", "elbow_pipe"] as const) {
        const ablated = INTENDED.filter((p) => p.defId !== dropId);
        const r = play(ablated);
        expect(r.final.outcome, `Deleting ${dropId} must lose`).toBe("defeat");
        expect(r.final.enemy.hp).toBeGreaterThan(0);
      }
    });

    it("mandatory D18 Bin-dump test: plausibly placing ALL 3 Bin cards without 2-lane banking loses cleanly", () => {
      const sortedBin = [...SLOW_FUSE.playerTrayDefIds].sort();
      const assertAll = (build: Placement[]) => expect(build.map((p) => p.defId).sort()).toEqual(sortedBin);

      // Dump A: 1-lane banking on right core + elbow turned away from Capacitor (left core spills West).
      const dumpA = [Cap(2, 2), Cannon(2, 1), Elbow(1, 2, N, true)];
      assertAll(dumpA);
      expectDefeat(play(dumpA), 15, 4);

      // Dump B: right core direct into Cannon, left core into Capacitor → Elbow (never enters Cannon).
      const dumpB = [Cannon(2, 2), Cap(1, 2), Elbow(1, 1, N)];
      assertAll(dumpB);
      expectDefeat(play(dumpB), 15, 10);

      // Dump C: left core through Elbow → Cannon (unbanked 2 bounces off ⛨ 2), right core into uncapped Capacitor.
      const dumpC = [Elbow(1, 2, N, true), Cannon(0, 2, W), Cap(2, 2)];
      assertAll(dumpC);
      expectDefeat(play(dumpC), 15, 10);
    });
  });

  describe("winning lines (2-lane S + W Capacitor banking, 8–14 ticks)", () => {
    it("THE DISCOVERY: 2-lane S + W banking fires 6 on ticks 6, 9, 12 (4 HP through ⛨ 2) — Victory on tick 12 at 4/14 HP", () => {
      const r = play(INTENDED);
      // S (tick 3) lights fuse → W (tick 4) caught mid-fuse → S (tick 5) joins release tick = 6!
      expect(r.playerCharges.slice(0, 6)).toEqual([
        { tick: 3, addedValue: 2, storedValue: 2, x: 2, y: 2 },
        { tick: 4, addedValue: 2, storedValue: 4, x: 2, y: 2 },
        { tick: 5, addedValue: 2, storedValue: 6, x: 2, y: 2 },
        { tick: 6, addedValue: 2, storedValue: 2, x: 2, y: 2 },
        { tick: 7, addedValue: 2, storedValue: 4, x: 2, y: 2 },
        { tick: 8, addedValue: 2, storedValue: 6, x: 2, y: 2 },
      ]);
      expect(r.playerReleases).toEqual([5, 8, 11].map((tick) => ({ tick, value: 6, x: 2, y: 2 })));
      expect(r.playerHits).toEqual([
        { tick: 6, raw: 6, blocked: 2, hpLoss: 4 },
        { tick: 9, raw: 6, blocked: 2, hpLoss: 4 },
        { tick: 12, raw: 6, blocked: 2, hpLoss: 2 },
      ]);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBeGreaterThanOrEqual(8);
      expect(r.ticks).toBeLessThanOrEqual(14);
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([12, 4, 0]);
    });

    it.each([
      ["T1 Cap + Cannon, T2 Elbow", [[Cap(2, 2), Cannon(2, 1)], [Elbow(1, 2, N)]], 12, 4],
      ["T1 Cap + Elbow, T2 Cannon", [[Cap(2, 2), Elbow(1, 2, N)], [Cannon(2, 1)]], 12, 4],
      ["T1 Elbow + Cannon, T2 Cap", [[Elbow(1, 2, N), Cannon(2, 1)], [Cap(2, 2)]], 12, 4],
      ["T1 Elbow, T2 Cap + Cannon", [[Elbow(1, 2, N)], [Cap(2, 2), Cannon(2, 1)]], 12, 4],
      ["mirrored (flipped Cap at (1,2) + left Elbow)", [[Cap(1, 2, N, true), Cannon(1, 1)], [Elbow(2, 2, N, true)]], 12, 4],
      ["rotated CCW Cap at (1,2) firing West to (0,2)", [[Cap(1, 2, W), Cannon(0, 2, W)], [Elbow(2, 2, N, true)]], 12, 4],
    ] as const)("wins cleanly in natural turn-1–2 build orders (%s)", (_label, turns, winTick, hpLeft) => {
      const r = play(turns.map((t) => [...t]));
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBeGreaterThanOrEqual(8);
      expect(r.ticks).toBeLessThanOrEqual(14);
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([winTick, hpLeft, 0]);
    });

    it("mid-run discovery: build 1-lane on Turn 1, watch tick 6 pierce for 2, add Elbow on Turn 7 → Victory on tick 13 at 2/14 HP", () => {
      const r = play([[Cap(2, 2), Cannon(2, 1)]], {
        7: (s) => place(s, Elbow(1, 2, N)),
      });
      expect(r.playerHits).toEqual([
        { tick: 6, raw: 4, blocked: 2, hpLoss: 2 },
        { tick: 10, raw: 6, blocked: 2, hpLoss: 4 },
        { tick: 13, raw: 6, blocked: 2, hpLoss: 4 },
      ]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([13, 2, 0]);
    });

    it("Hint 3 replayed literally (T1 Cap + Cannon, T2 Elbow) wins on tick 12 with 4/14 HP", () => {
      let s = freshState();
      // Turn 1: Capacitor right above right Pulse Core (2,2), Rail Cannon above it (2,1).
      s = place(s, Cap(2, 2));
      s = place(s, Cannon(2, 1));
      expect(s.player.mana).toBe(0);
      s = stepTick(s, PIECE_DEFS, SLOW_FUSE).nextState;

      // Turn 2: Elbow Pipe above left Pulse Core (1,2) turning East into Capacitor's West input.
      s = place(s, Elbow(1, 2, N));
      expect(s.player.mana).toBe(3);
      let ticks = 1;
      while (s.outcome === "ongoing" && ticks < HORIZON) {
        s = stepTick(s, PIECE_DEFS, SLOW_FUSE).nextState;
        ticks++;
      }
      expect(s.outcome).toBe("victory");
      expect(ticks).toBe(12);
      expect([s.player.hp, s.enemy.hp]).toEqual([4, 0]);
    });
  });

  describe("lit-fuse rule verification (phase follows first accepted orb, not empty placement)", () => {
    it("an empty Capacitor never ticks down or releases while uncharged", () => {
      let s = freshState();
      // Place Capacitor off-lane at (0,0) so no orb ever enters it.
      s = place(s, Cap(0, 0));
      for (let t = 1; t <= 6; t++) {
        const res = stepTick(s, PIECE_DEFS, SLOW_FUSE);
        expect(res.events.filter((e) => e.type === "accumulate_release")).toEqual([]);
        s = res.nextState;
        const cap = s.player.board.pieces.find((p) => p.defId === "capacitor")!;
        expect(cap.cellStates[0].storedValue).toBe(0);
        expect(cap.cellStates[0].countdown).toBe(3);
      }
    });

    it("placing the Capacitor on Turn 1, Turn 2, or Turn 3 (same first tick-3 arrival) yields the EXACT same beat", () => {
      // 2-lane S + W banking: first orb arrives at (2,2) on tick 3.
      const twoLaneT1 = play([[Cap(2, 2), Elbow(1, 2, N)], [Cannon(2, 1)]]);
      const twoLaneT2 = play([[Elbow(1, 2, N), Cannon(2, 1)], [Cap(2, 2)]]);
      const twoLaneT3 = play([[Elbow(1, 2, N), Cannon(2, 1)], [], [Cap(2, 2)]]);

      for (const r of [twoLaneT1, twoLaneT2, twoLaneT3]) {
        expect(r.playerReleases).toEqual([5, 8, 11].map((tick) => ({ tick, value: 6, x: 2, y: 2 })));
        expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
          [6, 6, 4],
          [9, 6, 4],
          [12, 6, 2],
        ]);
        expect([r.final.outcome, r.ticks, r.final.player.hp]).toEqual(["victory", 12, 4]);
      }

      // 1-lane banking: same invariance — fires 4 on ticks 6, 10, 14 regardless of Turn 1 vs 2 vs 3 placement.
      const oneLaneT1 = play([[Cap(2, 2), Cannon(2, 1)]]);
      const oneLaneT2 = play([[Cannon(2, 1)], [Cap(2, 2)]]);
      const oneLaneT3 = play([[Cannon(2, 1)], [], [Cap(2, 2)]]);
      for (const r of [oneLaneT1, oneLaneT2, oneLaneT3]) {
        expect(r.playerReleases).toEqual([5, 9, 13].map((tick) => ({ tick, value: 4, x: 2, y: 2 })));
        expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
          [6, 4, 2],
          [10, 4, 2],
          [14, 4, 2],
        ]);
      }
    });
  });

  describe("exhaustive static search", () => {
    it("NO unbanked static machine from the Bin can ever win (or deal even 1 HP)", () => {
      const unbanked = [...enumerateUnbankedLines(LEFT_CORE), ...enumerateUnbankedLines(RIGHT_CORE)];
      expect(unbanked.length).toBeGreaterThanOrEqual(4);
      for (const line of unbanked) {
        const r = play(line);
        expect(r.final.outcome).toBe("defeat");
        expect(r.final.enemy.hp).toBe(SLOW_FUSE.enemyMaxHp);
        expect(r.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      }
    });

    it("every winning static Capacitor machine feeds BOTH locked cores into the Capacitor (and all 2-lane builds win on tick 12)", () => {
      const baseBlocked = new Set([`${LEFT_CORE.x},${LEFT_CORE.y}`, `${RIGHT_CORE.x},${RIGHT_CORE.y}`]);
      const capPorts = PIECE_DEFS.capacitor.cells[0].ports;
      const inBounds = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < SLOW_FUSE.boardWidth && y < SLOW_FUSE.boardHeight;

      let oneLaneTested = 0;
      let twoLaneTested = 0;
      let twoLaneWins = 0;
      const winTicks = new Set<number>();

      for (let cx = 0; cx < SLOW_FUSE.boardWidth; cx++) {
        for (let cy = 0; cy < SLOW_FUSE.boardHeight; cy++) {
          const capKey = `${cx},${cy}`;
          if (baseBlocked.has(capKey)) continue;

          for (const flip of [false, true]) {
            for (const rot of [N, E, S, W] as const) {
              // Compute world ports of this Capacitor pose directly via the engine's transformPorts.
              const worldPorts = transformPorts(capPorts, rot, flip);
              const inDirs = DIRECTIONS.flatMap((d, i) => (worldPorts[d] === "input" ? [i as Dir] : []));
              const outDir = DIRECTIONS.findIndex((d) => worldPorts[d] === "output") as Dir;

              // Find all legal output paths from Cap (at most 2 pipes + 1 elbow left) to Rail Cannon.
              const blockedWithCap = new Set([...baseBlocked, capKey]);
              const outPaths: Array<{ pieces: Placement[]; cells: string[]; pipes: number; elbows: number }> = [];
              const walkOut = (
                x: number,
                y: number,
                dir: Dir,
                pieces: Placement[],
                cells: string[],
                pipes: number,
                elbows: number,
              ) => {
                const nx = x + DX[dir];
                const ny = y + DY[dir];
                const k = `${nx},${ny}`;
                if (!inBounds(nx, ny) || blockedWithCap.has(k) || cells.includes(k)) return;
                outPaths.push({
                  pieces: [...pieces, Cannon(nx, ny, dir)],
                  cells: [...cells, k],
                  pipes,
                  elbows,
                });
                if (pipes < 0) {
                  walkOut(nx, ny, dir, [...pieces, Pipe(nx, ny, dir)], [...cells, k], pipes + 1, elbows);
                }
                if (elbows < 1) {
                  for (const [nd, left] of [
                    [((dir + 1) % 4) as Dir, false],
                    [((dir + 3) % 4) as Dir, true],
                  ] as const) {
                    walkOut(nx, ny, nd, [...pieces, Elbow(nx, ny, dir, left)], [...cells, k], pipes, elbows + 1);
                  }
                }
              };
              walkOut(cx, cy, outDir, [], [], 0, 0);

              for (const out of outPaths) {
                const blockedOut = new Set([...blockedWithCap, ...out.cells]);
                const remPipes = 0 - out.pipes;
                const remElbows = 1 - out.elbows;

                // Test all true 1-lane Capacitor builds (only ONE core reaches the Capacitor): NONE may win.
                for (const [core, otherCore] of [
                  [LEFT_CORE, RIGHT_CORE],
                  [RIGHT_CORE, LEFT_CORE],
                ] as const) {
                  const otherFeedsDirectly =
                    inDirs.includes(S) && otherCore.x === cx && otherCore.y === cy + 1;
                  if (otherFeedsDirectly) continue; // Cap's S port is already fed by `otherCore` ⇒ 2-lane build.
                  for (const inDir of inDirs) {
                    const paths = enumeratePathsToCell(core, cx, cy, inDir, blockedOut, remPipes, remElbows);
                    for (const p of paths) {
                      oneLaneTested++;
                      const r = play([Cap(cx, cy, rot, flip), ...out.pieces, ...p.pieces]);
                      expect(r.final.outcome).toBe("defeat");
                    }
                  }
                }

                // Test all 2-lane Capacitor builds (both cores into the two distinct input ports).
                for (const [leftIn, rightIn] of [
                  [inDirs[0], inDirs[1]],
                  [inDirs[1], inDirs[0]],
                ] as const) {
                  const leftPaths = enumeratePathsToCell(LEFT_CORE, cx, cy, leftIn, blockedOut, remPipes, remElbows);
                  for (const lp of leftPaths) {
                    const blockedBoth = new Set([...blockedOut, ...lp.cells]);
                    const rightPaths = enumeratePathsToCell(
                      RIGHT_CORE,
                      cx,
                      cy,
                      rightIn,
                      blockedBoth,
                      remPipes - lp.pipesUsed,
                      remElbows - lp.elbowsUsed,
                    );
                    for (const rp of rightPaths) {
                      twoLaneTested++;
                      const r = play([Cap(cx, cy, rot, flip), ...out.pieces, ...lp.pieces, ...rp.pieces]);
                      if (r.final.outcome === "victory") {
                        twoLaneWins++;
                        winTicks.add(r.ticks);
                        expect(r.ticks).toBeGreaterThanOrEqual(8);
                        expect(r.ticks).toBeLessThanOrEqual(14);
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }

      expect(oneLaneTested).toBeGreaterThan(4);
      expect(twoLaneTested).toBe(4);
      expect(twoLaneWins).toBe(4);
      expect([...winTicks].sort((a, b) => a - b)).toEqual([12]);
      // Sanity check that our named variants are all covered.
      expect(play(MIRRORED_FLIP).ticks).toBe(12);
      expect(play(ROTATED_WEST).ticks).toBe(12);
      void FRONT_ROW_AFTER;
      void FRONT_ROW_BEFORE;
    });
  });
});
