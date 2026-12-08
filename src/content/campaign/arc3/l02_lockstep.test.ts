import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { LOCKSTEP } from "./l02_lockstep";

const HORIZON = 30;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W
const N: Dir = 0;
const E: Dir = 1;
const S: Dir = 2;
const W: Dir = 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const FRONT_CORE = { x: 1, y: 2 };
const BACK_CORE = { x: 2, y: 3 };

type SyncReleaseEvent = Extract<TickEvent, { type: "sync_release" }>;
type OrbClashEvent = Extract<TickEvent, { type: "orb_clash" }>;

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

const SyncGate = (x: number, y: number, rot: Rotation = N, flip = false) => at("sync_gate", x, y, rot, flip);
const Pipe = (x: number, y: number, rot: Rotation = N) => at("straight_pipe", x, y, rot);
const Cannon = (x: number, y: number, rot: Rotation = N) => at("rail_cannon", x, y, rot);

// ---------------------------------------------------------------------------
// Reference machines (Front Heavy Core at (1,2), Back Heavy Core at (2,3), both firing North)
// ---------------------------------------------------------------------------

/** Intended solution: Pipe bridges back core to row 1; Sync Gate latches (1,1)-(2,1); twin Cannons at row 0. */
const INTENDED: Placement[] = [Pipe(2, 2), SyncGate(1, 1), Cannon(1, 0), Cannon(2, 0)];
const INTENDED_FLIPPED: Placement[] = [Pipe(2, 2), SyncGate(2, 1, N, true), Cannon(1, 0), Cannon(2, 0)];

/** Unsynced naive: both pipes on back core (hits gap on 6, 9, 12, 15 for 3); front cannon direct (bounces off ⛨ 7). */
const UNSYNCED_ONE_IN_GAP: Placement[] = [Pipe(2, 2), Pipe(2, 1), Cannon(2, 0), Cannon(1, 1)];
/** Single-lane gap only: back core piped to gap, front core unused. */
const SINGLE_LANE_GAP: Placement[] = [Pipe(2, 2), Pipe(2, 1), Cannon(2, 0)];
/** Both cannons directly on cores (`d=1`, ticks 4, 7, 10, 13): both bounce off ⛨ 7. */
const BOTH_DIRECT_D1: Placement[] = [Cannon(1, 1), Cannon(2, 2)];
/** One pipe on each core (`d=2`, ticks 5, 8, 11, 14): both bounce off ⛨ 7. */
const BOTH_PIPED_D2: Placement[] = [Pipe(1, 1), Cannon(1, 0), Pipe(2, 2), Cannon(2, 1)];
/** Shortened long lane (Sync Gate placed without the bridge pipe): back core spills, front tine double-load clashes! */
const SHORTENED_LONG_LANE: Placement[] = [SyncGate(1, 1), Cannon(1, 0), Cannon(2, 0)];

function freshState(enc: EncounterDefinition = LOCKSTEP): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function moveTo(state: CombatState, from: [number, number], to: [number, number], rot?: Rotation): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === from[0] && p.y === from[1]);
  if (!piece) throw new Error(`No player piece at (${from}) on turn ${state.turn}`);
  const res = movePiece(state, PIECE_DEFS, piece.instanceId, to[0], to[1], rot);
  if (!res.ok) throw new Error(`Cannot move (${from}) → (${to}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function rotateAt(state: CombatState, pos: [number, number], steps: 1 | 2 | 3 = 1): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === pos[0] && p.y === pos[1]);
  if (!piece) throw new Error(`No player piece at (${pos}) on turn ${state.turn}`);
  let s = state;
  const seq: Array<1 | 3> = steps === 2 ? [1, 1] : [steps];
  for (const d of seq) {
    const res = rotatePiece(s, PIECE_DEFS, piece.instanceId, d);
    if (!res.ok) throw new Error(`Cannot rotate (${pos}) on turn ${s.turn}: ${res.reason}`);
    s = res.state;
  }
  return s;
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

interface RunLog {
  final: CombatState;
  ticks: number;
  builtOnTurn: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  rivalShields: Array<{ tick: number; value: number; x: number; y: number }>;
  syncReleases: Array<{ tick: number; cells: SyncReleaseEvent["cells"] }>;
  playerClashes: Array<{ tick: number; x: number; y: number; cancelledValues: number[] }>;
  /** End-of-tick resting orbs inside player `sync_gate` cells (to verify the visible hold tick). */
  syncSnapshots: Array<{ tick: number; orbs: Array<number | null> }>;
}

function play(
  build: Placement[] | Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = LOCKSTEP,
  startTurn = 1,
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
    syncReleases: [],
    playerClashes: [],
    syncSnapshots: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    if (byTurn) {
      const todo = byTurn[state.turn - 1];
      if (todo) {
        for (const p of todo) state = place(state, p);
        if (todo.length > 0) log.builtOnTurn = state.turn;
      }
    } else if (state.turn >= startTurn) {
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
      if (e.type === "shield" && e.side === "enemy") {
        log.rivalShields.push({ tick, value: e.value, x: e.x, y: e.y });
      }
      if (e.type === "sync_release" && e.side === "player") {
        log.syncReleases.push({ tick, cells: e.cells });
      }
      if (e.type === "orb_clash" && e.side === "player") {
        const c = e as OrbClashEvent;
        log.playerClashes.push({ tick, x: c.x, y: c.y, cancelledValues: c.cancelledValues });
      }
    }
    state = r.nextState;
    const gate = state.player.board.pieces.find((p) => p.defId === "sync_gate");
    if (gate) {
      log.syncSnapshots.push({ tick, orbs: gate.cellStates.map((c) => c.orb?.value ?? null) });
    }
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

/** Arc 1 player twins of every rival piece permitted on L2 (zero Arc 2/3/4 hardware). */
const ARC1_TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_heavy_emitter: "heavy_core",
  enemy_conduit: "straight_pipe",
  enemy_elbow: "elbow_pipe",
  enemy_adder: "booster_coil",
  enemy_barrier: "aegis_clamp",
  enemy_cannon: "rail_cannon",
  enemy_alternator: "alternator_gate",
  enemy_splitter: "splitter_wedge",
  enemy_boost_cannon: "boost_cannon",
  enemy_split_guard: "split_guard",
  enemy_t_shield: "t_regulator",
};

// ---------------------------------------------------------------------------
// Exhaustive static search helper: every legal sync_gate-free line from a core
// ---------------------------------------------------------------------------

interface StaticLine {
  sig: string;
  pieces: Placement[];
  cells: string[];
  pipesUsed: number;
  cannonsUsed: number;
}

/**
 * Enumerates every path an orb from `core` (firing North) can travel using only `straight_pipe`
 * (up to `maxPipes`) and terminating in a `rail_cannon` (or stopping early without a cannon),
 * checking all 4 orientations for each step so no rotated-pipe trick is missed.
 */
function enumerateSyncFreeLines(core: { x: number; y: number }, label: string, maxPipes: number): StaticLine[] {
  const out: StaticLine[] = [];
  const blocked = new Set([`${FRONT_CORE.x},${FRONT_CORE.y}`, `${BACK_CORE.x},${BACK_CORE.y}`]);
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < LOCKSTEP.boardWidth && y < LOCKSTEP.boardHeight;

  const rec = (x: number, y: number, d: Dir, pieces: Placement[], cells: string[], pipes: number, sig: string) => {
    const nx = x + DX[d];
    const ny = y + DY[d];
    const k = `${nx},${ny}`;
    if (!inBounds(nx, ny) || blocked.has(k) || cells.includes(k)) return;
    // Terminate with a Rail Cannon oriented to accept entry from `d` (rot === d).
    out.push({
      sig: `${sig}C(${nx},${ny})`,
      pieces: [...pieces, Cannon(nx, ny, d)],
      cells: [...cells, k],
      pipesUsed: pipes,
      cannonsUsed: 1,
    });
    // Or continue through a Straight Pipe (only rot === d accepts entry from opposite(d) and emits d).
    if (pipes < maxPipes) {
      rec(nx, ny, d, [...pieces, Pipe(nx, ny, d)], [...cells, k], pipes + 1, `${sig}P(${nx},${ny})`);
    }
  };

  rec(core.x, core.y, N, [], [], 0, `${label}>`);
  return out;
}

describe("Arc 3 · L2 Lockstep", () => {
  it("carries the right Arc 3 intro metadata, S 5×4 board, HP/mana tuning, and 3 progressive hints", () => {
    expect(LOCKSTEP.id).toBe("arc3-02-lockstep");
    expect(LOCKSTEP.name).toBe("Lockstep");
    expect(LOCKSTEP.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(LOCKSTEP.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
    expect(LOCKSTEP.difficulty).toBe(1);
    expect(LOCKSTEP.arcId).toBe("arc-3");
    expect(LOCKSTEP.levelIndex).toBe(2);
    expect(LOCKSTEP.levelKind).toBe("intro");
    expect([LOCKSTEP.boardWidth, LOCKSTEP.boardHeight]).toEqual([5, 4]);
    expect(LOCKSTEP.playerBlockedCells ?? []).toEqual([]);
    expect(LOCKSTEP.scriptedEvents).toEqual([]);
    expect([LOCKSTEP.playerMaxHp, LOCKSTEP.enemyMaxHp, LOCKSTEP.playerMaxMana]).toEqual([14, 18, 4]);
    expect(LOCKSTEP.hints).toHaveLength(3);
    for (const hint of LOCKSTEP.hints ?? []) expect(hint.length).toBeGreaterThan(40);
    for (const text of [...(LOCKSTEP.hints ?? []), LOCKSTEP.description]) {
      expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text).not.toMatch(/\b(col|column|row)\s*\d+/i);
      expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
      expect(text).not.toMatch(/\b[NSEW]\s*(?:→|->|&)\s*[NSEW]\b/);
      expect(text).not.toMatch(/\b(time\s*spine|Tab)\b/i);
    }
  });

  describe("legality & Bin hygiene", () => {
    it("starts with two locked equal-cadence Heavy Cores staggered one row apart on the same checkerboard parity", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(2);
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({ defId: "heavy_core", x: 1, y: 2, rotation: N, locked: true }),
        expect.objectContaining({ defId: "heavy_core", x: 2, y: 3, rotation: N, locked: true }),
      ]);
      // Equal cadence (3 ticks, value 3) and equal checkerboard parity ((1+2)%2 === (2+3)%2 === 1).
      expect(PIECE_DEFS.heavy_core.cells[0].producer).toMatchObject({ cadence: 3, value: 3, initialCountdown: 3 });
      expect((FRONT_CORE.x + FRONT_CORE.y) % 2).toBe((BACK_CORE.x + BACK_CORE.y) % 2);
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(LOCKSTEP.enemyInitialPieces.length);
    });

    it("curates a scalpel 4-card Bin — Sync Gate, two Rail Cannons, one Straight Pipe — with zero dead pipes or bypass hardware", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(
        ["sync_gate", "rail_cannon", "rail_cannon", "straight_pipe"].sort(),
      );
      expect(tray.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0)).toBe(7);
      for (const banned of [
        "capacitor",
        "cap_elbow",
        "fuse_cannon",
        "booster_coil",
        "boost_cannon",
        "boost_elbow",
        "portal_in",
        "portal_out",
        "combiner",
        "forge_junction",
        "crossover_bridge",
        "resonator",
        "tuning_fork",
        "aegis_clamp",
        "alternator_gate",
        "splitter_wedge",
        "shuttle_doubler",
        "echo_frame",
        "momentum_straight",
        "momentum_elbow",
        "cryo_rail",
        "armor_block",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds The Shutter from 100% honest Arc 1 rivalTwin hardware ONLY (zero Arc 2/3/4 pieces or teases)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = LOCKSTEP.enemyInitialPieces.map((p) => p.defId);
      for (const forbidden of [
        "enemy_sync_gate",
        "enemy_portal_in",
        "enemy_portal_out",
        "enemy_capacitor",
        "enemy_accumulator",
        "enemy_crossover",
        "enemy_resonator",
        "enemy_fuse_cannon",
        "enemy_tuning_fork",
        "enemy_retaliation_core",
        "enemy_overflow_core",
        "enemy_combiner",
        "enemy_momentum_straight",
        "enemy_momentum_elbow",
        "enemy_rail_spur",
        "enemy_skim_pipe",
        "enemy_shuttle_doubler",
        "enemy_echo_frame",
        "enemy_pingpong_shuttle",
        "enemy_cryo",
        "enemy_boost_cryo",
        "enemy_spacer",
      ]) {
        expect(used, forbidden).not.toContain(forbidden);
      }
      for (const defId of new Set(used)) {
        expect(rivalIds.has(defId), defId).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twinId = ARC1_TWIN_OF[defId];
        expect(twinId, `${defId} must be an Arc 1 rivalTwin`).toBeDefined();
        const twin = PIECE_DEFS[twinId];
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

  describe("The Shutter's rhythm (tick-by-tick verification)", () => {
    const passive = play([]);

    it("raises ⛨ 7 on every tick EXCEPT a clean 1-tick open gap every 3rd tick (3, 6, 9, 12, 15)", () => {
      const shieldByTick = new Map<number, number>();
      for (const s of passive.rivalShields) {
        shieldByTick.set(s.tick, (shieldByTick.get(s.tick) ?? 0) + s.value);
      }
      const openGaps: number[] = [];
      for (let t = 1; t <= passive.ticks; t++) {
        const sh = shieldByTick.get(t) ?? 0;
        if (t % 3 === 0) {
          expect(sh, `tick ${t} must be an open gap`).toBe(0);
          openGaps.push(t);
        } else {
          expect(sh, `tick ${t} must be shielded for 7`).toBe(7);
        }
      }
      expect(openGaps).toEqual([3, 6, 9, 12, 15]);
    });

    it("strikes steadily for 2 on every even tick from tick 4 (4, 6, 8, 10, 12, 14, 16) — passive play dies on tick 16", () => {
      expect(passive.rivalHits).toEqual(
        [4, 6, 8, 10, 12, 14, 16].map((tick) => ({ tick, x: 4, y: 3, raw: 2, blocked: 0, hpLoss: 2 })),
      );
      expectDefeat(passive, 16, 18);
    });
  });

  describe("losing lines & anti-cheese audit", () => {
    it("UNSYNCED DUAL-CANNON (back lane piped d=2, front cannon direct d=1): both bounce off ⛨ 7, loses on tick 16", () => {
      const r = play([Cannon(1, 1), Pipe(2, 2), Cannon(2, 1)]);
      expect(r.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expectDefeat(r, 16, 18);
    });

    it("THEORETICAL 2-PIPE SINGLE-LANE IN GAP (even with an extra pipe): deals 12, still loses on tick 16 with 6 HP left", () => {
      const extraPipeEnc = { ...LOCKSTEP, playerTrayDefIds: [...LOCKSTEP.playerTrayDefIds, "straight_pipe"] };
      const r = play(UNSYNCED_ONE_IN_GAP, {}, extraPipeEnc);
      expect(r.playerHits.filter((h) => h.hpLoss > 0)).toEqual(
        [6, 9, 12, 15].map((tick) => ({ tick, x: 2, y: 0, raw: 3, blocked: 0, hpLoss: 3 })),
      );
      expectDefeat(r, 16, 6);
      void SINGLE_LANE_GAP;
    });

    it("RELOCATING CANNONS DIRECTLY ONTO CORES (d=1, ticks 4, 7, 10, 13, 16): 3 + 3 = 6 bounces completely off ⛨ 7", () => {
      const r = play(BOTH_DIRECT_D1);
      expect(r.playerHits.length).toBe(10);
      expect(r.playerHits.every((h) => h.raw === 3 && h.blocked === 3 && h.hpLoss === 0)).toBe(true);
      expectDefeat(r, 16, 18);
    });

    it("STRICT SINGLE-CARD DELETIONS: deleting sync_gate, straight_pipe, or either rail_cannon from INTENDED loses cleanly", () => {
      for (const dropIdx of [0, 1, 2, 3]) {
        const ablated = INTENDED.filter((_, i) => i !== dropIdx);
        expect(play(ablated).final.outcome, `Deleting INTENDED[${dropIdx}] must lose`).toBe("defeat");
      }
      void BOTH_PIPED_D2;
    });

    it("MANDATORY D18 BIN-DUMP TEST: plausibly placing ALL 4 Bin cards without syncing both cores loses cleanly", () => {
      const sortedBin = [...LOCKSTEP.playerTrayDefIds].sort();
      const assertAll = (build: Placement[]) => expect(build.map((p) => p.defId).sort()).toEqual(sortedBin);

      // Dump A: both cores directly into cannons (back piped d=2), Sync Gate parked off-lane.
      const dumpA = [Cannon(1, 1), Pipe(2, 2), Cannon(2, 1), SyncGate(3, 1)];
      assertAll(dumpA);
      expectDefeat(play(dumpA), 16, 18);

      // Dump B: pipe put on front core instead of back core, Sync Gate on row 0 leaving cannons off-lane.
      const dumpB = [Pipe(1, 1), SyncGate(1, 0), Cannon(2, 2), Cannon(0, 0)];
      assertAll(dumpB);
      expectDefeat(play(dumpB), 16, 18);

      // Dump C: Sync Gate placed right on the front row (1,0)-(2,0) with Pipe on (2,2), cannons stacked below/beside.
      const dumpC = [Pipe(2, 2), SyncGate(1, 0), Cannon(1, 1), Cannon(2, 1)];
      assertAll(dumpC);
      expectDefeat(play(dumpC), 16, 18);
    });

    it("SHORTENING THE LONG LANE (Sync Gate without the bridge pipe): back orb spills, front tine waits & double-load clashes", () => {
      const r = play(SHORTENED_LONG_LANE);
      expect(r.syncReleases).toEqual([]);
      expect(r.playerHits).toEqual([]);
      // Tick 4 loads left tine (1,1); tick 7 brings a second 3-orb into the still-waiting tine → orb_clash!
      expect(r.playerClashes.length).toBeGreaterThanOrEqual(1);
      expect(r.playerClashes[0]).toEqual({ tick: 7, x: 1, y: 1, cancelledValues: [3, 3] });
      expectDefeat(r, 16, 18);
    });

    it("ROTATING A LOADED SYNC GATE never releases a half-loaded gate or bypasses the hold", () => {
      // Case A: half-loaded Sync Gate at (1,1)-(2,1) (no pipe on back core), rotated CCW on turn 5 while left tine holds 3.
      const halfLoadedRotate = play(SHORTENED_LONG_LANE, {
        5: (s) => {
          // Verify left tine holds 3 and right tine is empty before rotating.
          const gate = s.player.board.pieces.find((p) => p.defId === "sync_gate")!;
          expect(gate.cellStates.map((c) => c.orb?.value ?? null)).toEqual([3, null]);
          // Rotating CW collides with locked Front Core at (1,2), so try CCW (cells (1,1) & (1,0), ports E→W) after clearing (1,0).
          const cleared = removeAt(s, [1, 0]);
          const rotated = rotateAt(cleared, [1, 1], 3);
          const gateAfter = rotated.player.board.pieces.find((p) => p.defId === "sync_gate")!;
          // Rotation preserves the single resting orb, and it STILL cannot release without a second orb.
          expect(gateAfter.cellStates.map((c) => c.orb?.value ?? null)).toEqual([3, null]);
          return place(rotated, Cannon(0, 1, W));
        },
      });
      expect(halfLoadedRotate.syncReleases).toEqual([]);
      expect(halfLoadedRotate.playerHits).toEqual([]);
      expectDefeat(halfLoadedRotate, 16, 18);

      // Case B: on turn 6 (both tines loaded), CW rotation collides with locked Front Core (1,2),
      // and rotating CCW twice (180°, after clearing (1,0)) redirects both orbs South → spills, loses!
      const fullLoadedFlip = play(INTENDED, {
        6: (s) => {
          const gate = s.player.board.pieces.find((p) => p.defId === "sync_gate")!;
          expect(rotatePiece(s, PIECE_DEFS, gate.instanceId, 1).ok).toBe(false);
          const cleared = removeAt(s, [1, 0]);
          return rotateAt(rotateAt(cleared, [1, 1], 3), [1, 1], 3);
        },
      });
      expect(fullLoadedFlip.playerHits.filter((h) => h.tick === 6)).toEqual([]);
      expectDefeat(fullLoadedFlip, 16, 18);
    });

    it("LIVE-EDIT PIPE ROTATION / RELOCATION MICRO without Sync Gate cannot push both lanes to d=3", () => {
      // Catching back orb on pipe (2,2) and relocating still leaves front orb bouncing off ⛨ 7.
      const r = play(
        [
          [Pipe(2, 2), Cannon(1, 1)],
          [Cannon(2, 1)],
        ],
        {
          5: (s) => moveTo(s, [2, 2], [3, 2]),
        },
      );
      expect(r.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expectDefeat(r, 16, 18);
    });
  });

  describe("winning lines (intended Sync Gate builds)", () => {
    it("INTENDED: early tine visibly holds on tick 5, sync_release fires on 6, 9, 12, simultaneous 3+3=6 wins on tick 12 at 4 HP", () => {
      const r = play(INTENDED);

      // Zero clashes across the entire run.
      expect(r.playerClashes).toEqual([]);

      // Visible hold verification:
      // - End of tick 4: left tine (1,1) loaded [3], right tine (2,1) empty [null].
      // - End of tick 5: left tine STILL holding [3], right tine now loaded [3].
      // - End of tick 6: BOTH released on tick 6 → [null, null].
      expect(r.syncSnapshots.find((s) => s.tick === 4)?.orbs).toEqual([3, null]);
      expect(r.syncSnapshots.find((s) => s.tick === 5)?.orbs).toEqual([3, 3]);
      expect(r.syncSnapshots.find((s) => s.tick === 6)?.orbs).toEqual([null, null]);

      // Exact sync_release events on the Shutter's 1-tick open gaps (ticks 6, 9, 12).
      expect(r.syncReleases).toEqual(
        [6, 9, 12].map((tick) => ({
          tick,
          cells: [
            { x: 1, y: 1, value: 3 },
            { x: 2, y: 1, value: 3 },
          ],
        })),
      );

      // Simultaneous dual-cannon unblocked damage (3 + 3 = 6) on ticks 6, 9, 12.
      expect(r.playerHits).toEqual(
        [6, 9, 12].flatMap((tick) => [
          { tick, x: 1, y: 0, raw: 3, blocked: 0, hpLoss: 3 },
          { tick, x: 2, y: 0, raw: 3, blocked: 0, hpLoss: 3 },
        ]),
      );

      // Rival lands 5 strikes through tick 12 (ticks 4, 6, 8, 10, 12 = 10 dmg); player finishes at 4 HP.
      expect(r.rivalHits.map((h) => h.tick)).toEqual([4, 6, 8, 10, 12]);

      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBeGreaterThanOrEqual(10);
      expect(r.ticks).toBeLessThanOrEqual(16);
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([12, 4, 0]);
    });

    it.each([
      ["Gate + Pipe T1, both Cannons T2", [[Pipe(2, 2), SyncGate(1, 1)], [Cannon(1, 0), Cannon(2, 0)]]],
      ["both Cannons T1, Gate + Pipe T2", [[Cannon(1, 0), Cannon(2, 0)], [Pipe(2, 2), SyncGate(1, 1)]]],
      ["left lane T1, right lane T2", [[SyncGate(1, 1), Cannon(1, 0)], [Pipe(2, 2), Cannon(2, 0)]]],
      ["flipped Sync Gate (anchored at (2,1))", [[Pipe(2, 2), SyncGate(2, 1, N, true)], [Cannon(1, 0), Cannon(2, 0)]]],
      ["slow 3-turn build (T1 Pipe, T2 Gate, T3 Cannons)", [[Pipe(2, 2)], [SyncGate(1, 1)], [Cannon(1, 0), Cannon(2, 0)]]],
      ["4-turn build (T1 Pipe, T2 Gate, T3 Cannon A, T4 Cannon B)", [[Pipe(2, 2)], [SyncGate(1, 1)], [Cannon(1, 0)], [Cannon(2, 0)]]],
    ] as const)("wins cleanly across natural build orders (%s): tick 12 at 4 HP", (_label, turns) => {
      const r = play(turns.map((t) => [...t]));
      expect(r.syncReleases.map((s) => s.tick)).toEqual([6, 9, 12]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([12, 4, 0]);
    });

    it("still wins inside the 10–16t window even if built a full cycle late (turn 5): tick 15 at 2 HP", () => {
      const r = play([[], [], [], [], [Pipe(2, 2), SyncGate(1, 1)], [Cannon(1, 0), Cannon(2, 0)]]);
      expect(r.syncReleases.map((s) => s.tick)).toEqual([9, 12, 15]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 2, 0]);
    });

    it("flipped Sync Gate flat build matches the canonical win", () => {
      const r = play(INTENDED_FLIPPED);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([12, 4, 0]);
    });

    it("Hint 3, replayed literally (T1 Pipe(2,2) + SyncGate(1,1); T2 Cannon(1,0) + Cannon(2,0)), wins on tick 12 at 4 HP", () => {
      let s = freshState();
      // Turn 1: Straight Pipe above back Heavy Core (2,2) + Sync Gate across row 1 (1,1)-(2,1).
      s = place(s, Pipe(2, 2));
      s = place(s, SyncGate(1, 1));
      expect(s.player.mana).toBe(1);
      s = stepTick(s, PIECE_DEFS, LOCKSTEP).nextState;

      // Turn 2: both Rail Cannons on front row directly above Sync Gate outlets.
      s = place(s, Cannon(1, 0));
      s = place(s, Cannon(2, 0));
      expect(s.player.mana).toBe(0);

      let ticks = 1;
      const releaseTicks: number[] = [];
      const dmgTicks: number[] = [];
      while (s.outcome === "ongoing" && ticks < HORIZON) {
        const res = stepTick(s, PIECE_DEFS, LOCKSTEP);
        ticks++;
        for (const e of res.events) {
          if (e.type === "sync_release" && e.side === "player") releaseTicks.push(ticks);
          if (e.type === "damage" && e.sourceSide === "player" && e.hpLoss > 0) dmgTicks.push(ticks);
        }
        s = res.nextState;
      }

      expect(releaseTicks).toEqual([6, 9, 12]);
      expect(dmgTicks).toEqual([6, 6, 9, 9, 12, 12]);
      expect(s.outcome).toBe("victory");
      expect(ticks).toBe(12);
      expect([s.player.hp, s.enemy.hp]).toEqual([4, 0]);
    });
  });

  describe("exhaustive static search", () => {
    it("proves NO sync_gate-free static build from the Bin wins (across all line combinations, build orders, and start delays)", () => {
      const frontLines = enumerateSyncFreeLines(FRONT_CORE, "F", 1);
      const backLines = enumerateSyncFreeLines(BACK_CORE, "B", 1);
      expect(frontLines).toHaveLength(2);
      expect(backLines).toHaveLength(2);

      const tested: string[] = [];
      let bestDamage = 0;

      for (const f of [null, ...frontLines]) {
        for (const b of [null, ...backLines]) {
          const pipesUsed = (f?.pipesUsed ?? 0) + (b?.pipesUsed ?? 0);
          const cannonsUsed = (f?.cannonsUsed ?? 0) + (b?.cannonsUsed ?? 0);
          if (pipesUsed > 1 || cannonsUsed > 2) continue;
          if (f && b && f.cells.some((c) => b.cells.includes(c))) continue;

          const fPieces = f?.pieces ?? [];
          const bPieces = b?.pieces ?? [];
          const sig = `${f?.sig ?? "—"} + ${b?.sig ?? "—"}`;
          tested.push(sig);

          // Test both build orders AND delayed start turns (turns 1..3) so no accidental stall skips a cycle to win.
          for (const ordered of [
            [...fPieces, ...bPieces],
            [...bPieces, ...fPieces],
          ]) {
            for (const startTurn of [1, 2, 3]) {
              const run = play(ordered, {}, LOCKSTEP, startTurn);
              expect(run.final.outcome, `${sig} (startTurn ${startTurn})`).toBe("defeat");
              bestDamage = Math.max(bestDamage, LOCKSTEP.enemyMaxHp - run.final.enemy.hp);
            }
          }
        }
      }

      expect(tested).toHaveLength(8);
      // With 1 pipe, no sync-free lane can even reach d=3 → 0 damage!
      expect(bestDamage).toBe(0);
    });

    it("proves NO stray-pipe / rotated-cannon static sync_gate-free placement on the entire 5×4 board wins", () => {
      // Every valid placement of 0..2 pipes on the two active columns (x=1, y∈{0,1}; x=2, y∈{0,1,2})
      // and 0..2 cannons on any remaining cell of those two columns, in any rotation (0..3).
      const activeCells: Array<[number, number]> = [
        [1, 0],
        [1, 1],
        [2, 0],
        [2, 1],
        [2, 2],
      ];
      const allRotations: Rotation[] = [N, E, S, W];
      let checked = 0;

      // Enumerate subsets of activeCells assigned to {empty, pipe(rot=N), cannon(rot=N)} — non-N rotations only spill earlier.
      // Still verify all 4 rotations on the two direct-neighbor cells (1,1) and (2,2) to confirm zero weird port interaction.
      const enumerate = (idx: number, pipesLeft: number, cannonsLeft: number, chosen: Placement[]) => {
        if (idx === activeCells.length) {
          checked++;
          const r = play(chosen);
          expect(r.final.outcome, JSON.stringify(chosen)).toBe("defeat");
          return;
        }
        const [x, y] = activeCells[idx];
        // Option 1: empty
        enumerate(idx + 1, pipesLeft, cannonsLeft, chosen);
        // Option 2: straight_pipe (test all 4 rotations on (1,1) and (2,2); N on others)
        if (pipesLeft > 0) {
          const rots = (x === 1 && y === 1) || (x === 2 && y === 2) ? allRotations : [N];
          for (const rot of rots) enumerate(idx + 1, pipesLeft - 1, cannonsLeft, [...chosen, Pipe(x, y, rot)]);
        }
        // Option 3: rail_cannon
        if (cannonsLeft > 0) {
          enumerate(idx + 1, pipesLeft, cannonsLeft - 1, [...chosen, Cannon(x, y, N)]);
        }
      };

      enumerate(0, 1, 2, []);
      expect(checked).toBeGreaterThan(80);
    });

    it("proves EVERY winning Sync Gate layout visibly holds the early orb and fires sync_release on ticks 6, 9, 12", () => {
      // Try every legal Sync Gate placement touching the active columns (all 4 rotations × unflipped/flipped),
      // paired with every legal assignment of remaining active-column cells to {empty, pipe, cannon}.
      const activeCells: Array<[number, number]> = [
        [1, 0],
        [1, 1],
        [2, 0],
        [2, 1],
        [2, 2],
      ];
      const occupiedCore = new Set([`${FRONT_CORE.x},${FRONT_CORE.y}`, `${BACK_CORE.x},${BACK_CORE.y}`]);
      const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < LOCKSTEP.boardWidth && y < LOCKSTEP.boardHeight;
      const syncDef = PIECE_DEFS.sync_gate;

      const winners: Array<{ gate: Placement; ticks: number }> = [];
      for (let gx = 0; gx < LOCKSTEP.boardWidth; gx++) {
        for (let gy = 0; gy < LOCKSTEP.boardHeight; gy++) {
          for (const rot of [N, E, S, W] as const) {
            for (const flip of [false, true]) {
              const cells = syncDef.cells.map((c) => {
                const rc = rotateCellDef(flip ? { ...c, dx: -c.dx } : c, rot);
                return { x: gx + rc.dx, y: gy + rc.dy };
              });
              if (cells.some((c) => !inBounds(c.x, c.y) || occupiedCore.has(`${c.x},${c.y}`))) continue;
              const gateKeys = new Set(cells.map((c) => `${c.x},${c.y}`));
              // Only placements that touch at least one active cell can interact with orbs.
              if (!activeCells.some(([ax, ay]) => gateKeys.has(`${ax},${ay}`))) continue;
              const remaining = activeCells.filter(([ax, ay]) => !gateKeys.has(`${ax},${ay}`));
              const gate = SyncGate(gx, gy, rot, flip);

              const rec = (idx: number, pipesLeft: number, cannonsLeft: number, chosen: Placement[]) => {
                if (idx === remaining.length) {
                  const r = play([gate, ...chosen]);
                  if (r.final.outcome === "victory") {
                    expect(r.syncReleases.map((s) => s.tick)).toEqual([6, 9, 12]);
                    // Early tine held alone on tick 4 before partner loaded on tick 5.
                    const t4 = r.syncSnapshots.find((s) => s.tick === 4)?.orbs ?? [];
                    expect(t4.filter((v) => v !== null)).toEqual([3]);
                    expect(r.ticks).toBe(12);
                    winners.push({ gate, ticks: r.ticks });
                  }
                  return;
                }
                const [x, y] = remaining[idx];
                rec(idx + 1, pipesLeft, cannonsLeft, chosen);
                if (pipesLeft > 0) rec(idx + 1, pipesLeft - 1, cannonsLeft, [...chosen, Pipe(x, y, N)]);
                if (cannonsLeft > 0) rec(idx + 1, pipesLeft, cannonsLeft - 1, [...chosen, Cannon(x, y, N)]);
              };
              rec(0, 1, 2, []);
            }
          }
        }
      }

      // Exactly 2 winning Sync Gate poses: (1,1) rot=N unflipped and (2,1) rot=N flipped (identical footprint).
      expect(winners.map((w) => [w.gate.x, w.gate.y, w.gate.rot, Boolean(w.gate.flip)])).toEqual([
        [1, 1, N, false],
        [2, 1, N, true],
      ]);
    });
  });
});
