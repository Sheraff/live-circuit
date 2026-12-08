import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece } from "../../../engine/actions";
import { rotateCellDef, transformPorts } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { ESCAPEMENT } from "./l03_escapement";

const HORIZON = 30;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W
const N: Dir = 0;
const E: Dir = 1;
const S: Dir = 2;
const W: Dir = 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const DIR_NAME: readonly Direction[] = ["N", "E", "S", "W"];
const OPP_DIR: readonly Direction[] = ["S", "W", "N", "E"];

const CORE_A = { x: 0, y: 3 };
const CORE_B = { x: 1, y: 4 };
const CORE_C = { x: 3, y: 4 };
const CORES = [CORE_A, CORE_B, CORE_C] as const;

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

const Pipe = (x: number, y: number, rot: Rotation = N) => at("straight_pipe", x, y, rot);
/** Elbow Pipe entered heading `heading`: turns right (CW) by default, left (CCW) when `left`. */
const Elbow = (x: number, y: number, heading: Rotation, left = false) => at("elbow_pipe", x, y, heading, left);
const Cap = (x: number, y: number, rot: Rotation = N, flip = false) => at("capacitor", x, y, rot, flip);
const Clamp = (x: number, y: number, heading: Rotation = N) => at("aegis_clamp", x, y, heading);
const Cannon = (x: number, y: number, heading: Rotation = N) => at("rail_cannon", x, y, heading);

// ---------------------------------------------------------------------------
// Canonical & variant machines
// ---------------------------------------------------------------------------

/** Canonical defensive bank: Core A (d=2) + Core B (d=2) → Cap (1,2) → Clamp (1,1). */
const BANK_CANONICAL: Placement[] = [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, N), Clamp(1, 1, N)];
/** Mirrored-output defensive bank: same Cap (1,2) flipped+rot1 (S & W in, E out) → Clamp (2,2). */
const BANK_EAST_EXIT: Placement[] = [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, E, true), Clamp(2, 2, E)];
/** Clean attack lane: Core C (3,4) → Cannon (3,3) (d=1, 2 dmg on ticks 3, 5, 7, 9, 11, 13, 15). */
const ATTACK_SHORT: Placement[] = [Cannon(3, 3, N)];
const CANONICAL_WIN: Placement[] = [...BANK_CANONICAL, ...ATTACK_SHORT];

/** Asymmetric 2-core defensive bank: Core B (d=1) + Core C (d=3) → Cap (1,3) → Pipe (1,2) → Clamp (1,1) + Core A → Cannon (0,2). */
const ASYMMETRIC_BC_WIN: Placement[] = [
  Elbow(3, 3, N, true),
  Pipe(2, 3, W),
  Cap(1, 3, N, true),
  Pipe(1, 2, N),
  Clamp(1, 1, N),
  Cannon(0, 2, N),
];

function freshState(enc: EncounterDefinition = ESCAPEMENT): CombatState {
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

function removeAt(state: CombatState, pos: [number, number]): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === pos[0] && p.y === pos[1]);
  if (!piece) throw new Error(`No player piece at (${pos}) on turn ${state.turn}`);
  const res = removePiece(state, PIECE_DEFS, piece.instanceId);
  if (!res.ok) throw new Error(`Cannot remove (${pos}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface CapCharge {
  tick: number;
  x: number;
  y: number;
  addedValue: number;
  storedValue: number;
  countdown: number;
}

interface CapRelease {
  tick: number;
  x: number;
  y: number;
  value: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  builtOnTurn: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  playerShields: Array<{ tick: number; value: number; x: number; y: number }>;
  playerCapCharges: CapCharge[];
  playerCapReleases: CapRelease[];
  rivalCapCharges: CapCharge[];
  rivalCapReleases: CapRelease[];
  clashes: Array<{ tick: number; side: "player" | "enemy"; x: number; y: number }>;
}

/**
 * Plays either an explicit turn-by-turn schedule (`Placement[][]`, index 0 = turn 1) or a flat
 * placement list using first-fit mana packing (4 mana/turn). Turn `n` precedes tick `n`.
 */
function play(
  build: Placement[] | Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = ESCAPEMENT,
): RunLog {
  let state = freshState(enc);
  const byTurn = build.length > 0 && Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    rivalHits: [],
    playerShields: [],
    playerCapCharges: [],
    playerCapReleases: [],
    rivalCapCharges: [],
    rivalCapReleases: [],
    clashes: [],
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
    for (const e of r.events as TickEvent[]) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      } else if (e.type === "shield" && e.side === "player") {
        log.playerShields.push({ tick, value: e.value, x: e.x, y: e.y });
      } else if (e.type === "accumulate_charge") {
        const rec = {
          tick,
          x: e.x,
          y: e.y,
          addedValue: e.addedValue,
          storedValue: e.storedValue,
          countdown: e.countdown,
        };
        (e.side === "player" ? log.playerCapCharges : log.rivalCapCharges).push(rec);
      } else if (e.type === "accumulate_release") {
        const rec = { tick, x: e.x, y: e.y, value: e.value };
        (e.side === "player" ? log.playerCapReleases : log.rivalCapReleases).push(rec);
      } else if (e.type === "orb_clash") {
        log.clashes.push({ tick, side: e.side, x: e.x, y: e.y });
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

function expectDefeat(r: RunLog, tick: number, enemyHpLeft?: number) {
  expect(r.final.outcome).toBe("defeat");
  expect(r.ticks).toBe(tick);
  expect(r.final.player.hp).toBe(0);
  if (enemyHpLeft !== undefined) expect(r.final.enemy.hp).toBe(enemyHpLeft);
}

// ---------------------------------------------------------------------------
// Exhaustive static search helpers
// ---------------------------------------------------------------------------

interface PlainPath {
  coreIndex: number;
  endX: number;
  endY: number;
  endDir: Dir;
  pieces: Placement[];
  cells: string[];
  pipesUsed: number;
  elbowsUsed: number;
  len: number;
}

/**
 * Enumerates every simple conduit path (0..2 straight pipes, 0..2 elbow pipes) starting from a
 * locked core heading North and stopping at every reachable target cell `(endX, endY)` entered
 * heading `endDir` (leaving `(endX, endY)` unoccupied so a sink or Capacitor can be placed there).
 */
function enumeratePaths(coreIndex: number, maxPipes = 2, maxElbows = 2): PlainPath[] {
  const core = CORES[coreIndex];
  const out: PlainPath[] = [];
  const locked = new Set(CORES.map((c) => `${c.x},${c.y}`));
  const used = new Set(locked);
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < ESCAPEMENT.boardWidth && y < ESCAPEMENT.boardHeight;

  const rec = (
    x: number,
    y: number,
    d: Dir,
    pieces: Placement[],
    cells: string[],
    pipesUsed: number,
    elbowsUsed: number,
    len: number,
  ) => {
    const nx = x + DX[d];
    const ny = y + DY[d];
    if (!inBounds(nx, ny)) return;
    const k = `${nx},${ny}`;
    if (used.has(k)) return;
    // Stopping here: `(nx, ny)` is available for a sink or Capacitor entered heading `d`.
    out.push({ coreIndex, endX: nx, endY: ny, endDir: d, pieces: [...pieces], cells: [...cells], pipesUsed, elbowsUsed, len });

    // Continue through `(nx, ny)` using a Straight Pipe or Elbow Pipe.
    used.add(k);
    if (pipesUsed < maxPipes) {
      rec(nx, ny, d, [...pieces, Pipe(nx, ny, d)], [...cells, k], pipesUsed + 1, elbowsUsed, len + 1);
    }
    if (elbowsUsed < maxElbows) {
      for (const [nd, left] of [
        [((d + 1) % 4) as Dir, false],
        [((d + 3) % 4) as Dir, true],
      ] as const) {
        rec(nx, ny, nd, [...pieces, Elbow(nx, ny, d, left)], [...cells, k], pipesUsed, elbowsUsed + 1, len + 1);
      }
    }
    used.delete(k);
  };

  rec(core.x, core.y, N, [], [], 0, 0, 1);
  return out;
}

/** All 8 poses of Capacitor `(rot, flip)` with their world-frame input & output directions. */
const CAP_POSES: Array<{ rot: Rotation; flip: boolean; inputs: [Direction, Direction]; out: Direction; outDir: Dir }> = (() => {
  const cell = PIECE_DEFS.capacitor.cells[0];
  const res: Array<{ rot: Rotation; flip: boolean; inputs: [Direction, Direction]; out: Direction; outDir: Dir }> = [];
  for (const flip of [false, true]) {
    for (const rot of [N, E, S, W] as const) {
      const p = transformPorts(cell.ports, rot, flip);
      const inputs = DIR_NAME.filter((d) => p[d] === "input") as [Direction, Direction];
      const out = DIR_NAME.find((d) => p[d] === "output")!;
      res.push({ rot, flip, inputs, out, outDir: DIR_NAME.indexOf(out) as Dir });
    }
  }
  return res;
})();

const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_conduit: "straight_pipe",
  enemy_fuse_cannon: "fuse_cannon",
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Arc 3 · L3 Escapement", () => {
  it("is tagged as the third Arc 3 level: an intro on a 5×5 board with 3 progressive hints", () => {
    expect(ESCAPEMENT.id).toBe("arc3-03-escapement");
    expect(ESCAPEMENT.name).toBe("Escapement");
    expect(ESCAPEMENT.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(ESCAPEMENT.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
    expect(ESCAPEMENT.difficulty).toBe(2);
    expect(ESCAPEMENT.arcId).toBe("arc-3");
    expect(ESCAPEMENT.levelIndex).toBe(3);
    expect(ESCAPEMENT.levelKind).toBe("intro");
    expect([ESCAPEMENT.boardWidth, ESCAPEMENT.boardHeight]).toEqual([5, 5]);
    expect(ESCAPEMENT.playerBlockedCells ?? []).toEqual([]);
    expect(ESCAPEMENT.scriptedEvents).toEqual([]);
    expect([ESCAPEMENT.playerMaxHp, ESCAPEMENT.enemyMaxHp, ESCAPEMENT.playerMaxMana]).toEqual([8, 20, 4]);
    expect(ESCAPEMENT.hints).toHaveLength(3);
    for (const hint of ESCAPEMENT.hints ?? []) expect(hint.length).toBeGreaterThan(40);
    for (const text of [...(ESCAPEMENT.hints ?? []), ESCAPEMENT.description]) {
      expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text).not.toMatch(/\b(col|column|row)\s*\d+/i);
      expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
      expect(text).not.toMatch(/\b[NSEW]\s*(?:→|->|&)\s*[NSEW]\b/);
      expect(text).not.toMatch(/\b(time\s*spine|Tab)\b/i);
    }
  });

  describe("legality, Bin hygiene & honest rivalTwin hardware", () => {
    it("starts with 3 locked Pulse Cores sharing odd Manhattan parity, and 4 mana", () => {
      const s = freshState();
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({ defId: "pulse_core", x: 0, y: 3, rotation: N, locked: true }),
        expect.objectContaining({ defId: "pulse_core", x: 1, y: 4, rotation: N, locked: true }),
        expect.objectContaining({ defId: "pulse_core", x: 3, y: 4, rotation: N, locked: true }),
      ]);
      for (const p of s.player.board.pieces) {
        expect((p.x + p.y) % 2).toBe(1);
      }
      expect(PIECE_DEFS.pulse_core.cells[0].producer).toMatchObject({ cadence: 2, value: 2, initialCountdown: 2 });
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(ESCAPEMENT.enemyInitialPieces.length);
    });

    it("curates a scalpel Bin: 1 Capacitor, 1 Clamp, 1 Cannon, 2 Pipes, 2 Elbows — no Sync Gate, Fuse Cannon, boosters, or Arc 2/4 kit", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(
        ["capacitor", "aegis_clamp", "rail_cannon", "straight_pipe", "straight_pipe", "elbow_pipe", "elbow_pipe"].sort(),
      );
      expect(tray.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0)).toBe(10);
      for (const banned of [
        "sync_gate",
        "fuse_cannon",
        "tuning_fork",
        "portal_in",
        "portal_out",
        "crossover_bridge",
        "resonator",
        "booster_coil",
        "boost_cannon",
        "boost_elbow",
        "combiner",
        "shuttle_doubler",
        "echo_frame",
        "momentum_straight",
        "momentum_elbow",
        "cryo_rail",
        "armor_block",
        "heavy_core",
        "pulse_core",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds The Hammer from 100% honest rivalTwin hardware featuring a real enemy_fuse_cannon weld", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = ESCAPEMENT.enemyInitialPieces.map((p) => p.defId);
      expect(used.filter((id) => id === "enemy_fuse_cannon")).toHaveLength(1);
      expect(used.filter((id) => id === "enemy_emitter")).toHaveLength(2);
      expect(used.filter((id) => id === "enemy_conduit")).toHaveLength(4);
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

  describe("The Hammer's enemy_fuse_cannon cadence", () => {
    it("charges on ticks 4 & 6 (stored 4 → 8), releases 8 on tick 6, and slams 8 on tick 7 (then 11, 15, 19…)", () => {
      const probe = play([], {}, { ...ESCAPEMENT, playerMaxHp: 99 });
      expect(probe.rivalCapCharges.slice(0, 6)).toEqual([
        { tick: 4, x: 1, y: 3, addedValue: 4, storedValue: 4, countdown: 3 },
        { tick: 6, x: 1, y: 3, addedValue: 4, storedValue: 8, countdown: 1 },
        { tick: 8, x: 1, y: 3, addedValue: 4, storedValue: 4, countdown: 3 },
        { tick: 10, x: 1, y: 3, addedValue: 4, storedValue: 8, countdown: 1 },
        { tick: 12, x: 1, y: 3, addedValue: 4, storedValue: 4, countdown: 3 },
        { tick: 14, x: 1, y: 3, addedValue: 4, storedValue: 8, countdown: 1 },
      ]);
      expect(probe.rivalCapReleases.slice(0, 4)).toEqual([
        { tick: 6, x: 1, y: 3, value: 8 },
        { tick: 10, x: 1, y: 3, value: 8 },
        { tick: 14, x: 1, y: 3, value: 8 },
        { tick: 18, x: 1, y: 3, value: 8 },
      ]);
      expect(probe.rivalHits.slice(0, 4)).toEqual([
        { tick: 7, raw: 8, blocked: 0, hpLoss: 8 },
        { tick: 11, raw: 8, blocked: 0, hpLoss: 8 },
        { tick: 15, raw: 8, blocked: 0, hpLoss: 8 },
        { tick: 19, raw: 8, blocked: 0, hpLoss: 8 },
      ]);
      expect(probe.clashes).toEqual([]);
    });
  });

  describe("anti-cheese & losing lines", () => {
    const SANDBOX_HP = { ...ESCAPEMENT, playerMaxHp: 99, enemyMaxHp: 99 };

    it("PASSIVE PLAY loses cleanly to the first Hammer on tick 7 (enemy 20 HP untouched)", () => {
      const r = play([]);
      expect(r.rivalHits).toEqual([{ tick: 7, raw: 8, blocked: 0, hpLoss: 8 }]);
      expectDefeat(r, 7, 20);
    });

    it.each([
      ["single core → Cannon (6 dmg by tick 7)", [Cannon(3, 3, N)], 14],
      ["two cores → Capacitor → Cannon (8 dmg on tick 7)", [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, N), Cannon(1, 1, N)], 12],
      [
        "two asymmetric cores → Capacitor → Cannon (6 dmg on tick 6)",
        [Elbow(3, 3, N, true), Pipe(2, 3, W), Cap(1, 3, N, true), Cannon(1, 2, N)],
        14,
      ],
    ] as const)("PURE OFFENSE / OFFENSIVE CAPACITOR (0 shield) — %s — loses on tick 7", (_label, machine, enemyHpLeft) => {
      const r = play([...machine]);
      expectDefeat(r, 7, enemyHpLeft);
    });

    it.each([
      [
        "symmetric offensive Capacitor + unbanked Clamp (8 on t7 + 8 on t11 = 16 < 20 HP)",
        [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, N), Cannon(1, 1, N), Clamp(3, 3, N)],
        4,
      ],
      [
        "asymmetric offensive Capacitor + unbanked Clamp (6 on t6 + 8 on t10 = 14 < 20 HP)",
        [Elbow(3, 3, N, true), Pipe(2, 3, W), Cap(1, 3, N, true), Cannon(1, 2, N), Clamp(0, 2, N)],
        6,
      ],
    ] as const)("STATIC OFFENSIVE CAPACITOR + UNBANKED CLAMP — %s — loses on tick 11", (_label, machine, enemyHpLeft) => {
      const r = play([...machine]);
      expect(r.rivalHits).toEqual([
        { tick: 7, raw: 8, blocked: 2, hpLoss: 6 },
        { tick: 11, raw: 8, blocked: 2, hpLoss: 2 },
      ]);
      expectDefeat(r, 11, enemyHpLeft);
    });

    it("MUST LOSE — Astra's Turn-7 Cannon-move pure-offense bypass (2 + 2 + banked 8 = 12 < 20 HP) dies on tick 7", () => {
      // Turn 1: Elbow (0,2), Pipe (1,3), Cap (1,2). Turn 2: Cannon (3,3). Turns 3–6: wait (2 dmg on t3, 2 on t5).
      // Cap releases 8 on tick 6. Turn 7: move Cannon (3,3) → (1,1) to fire the banked 8 (total 12 < 20).
      const r = play(
        [
          [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, N)],
          [Cannon(3, 3, N)],
        ],
        {
          7: (s) => moveTo(s, [3, 3], [1, 1], N),
        },
      );
      expect(r.playerHits).toEqual([
        { tick: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 5, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 7, raw: 8, blocked: 0, hpLoss: 8 },
      ]);
      expect(r.playerShields).toEqual([]);
      expectDefeat(r, 7, 8);
    });

    it("MUST LOSE — Astra's 4-move 1-core Cap shuttle + unbanked ⛨ 2 Clamp (2+2+4+2+2+4+2 = 18 < 20 HP) dies on tick 11", () => {
      // T1: Cannon (0,2) + Cap (1,3). T2: Clamp (3,3).
      // T6 & T10: move Cannon (0,2) → (1,2) to catch Cap's 4-release; T7 & T11: move Cannon (1,2) → (0,2).
      const r = play(
        [
          [Cannon(0, 2, N), Cap(1, 3, N)],
          [Clamp(3, 3, N)],
        ],
        {
          6: (s) => moveTo(s, [0, 2], [1, 2], N),
          7: (s) => moveTo(s, [1, 2], [0, 2], N),
          10: (s) => moveTo(s, [0, 2], [1, 2], N),
          11: (s) => moveTo(s, [1, 2], [0, 2], N),
        },
      );
      expect(r.playerHits).toEqual([
        { tick: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 5, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 6, raw: 4, blocked: 0, hpLoss: 4 },
        { tick: 7, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 9, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 10, raw: 4, blocked: 0, hpLoss: 4 },
        { tick: 11, raw: 2, blocked: 0, hpLoss: 2 },
      ]);
      expect(r.rivalHits).toEqual([
        { tick: 7, raw: 8, blocked: 2, hpLoss: 6 },
        { tick: 11, raw: 8, blocked: 2, hpLoss: 2 },
      ]);
      expectDefeat(r, 11, 2);
    });

    it("MUST LOSE — live-edit Cannon shuttle with asymmetric Cap (2 on t3 + 2 on t5 + 6 on t6 + 2 on t7 = 12 < 20 HP) dies on tick 7", () => {
      const r = play(
        [
          [Elbow(3, 3, N, true), Pipe(2, 3, W), Cap(1, 3, N, true)],
          [Cannon(0, 2, N)],
        ],
        {
          6: (s) => moveTo(s, [0, 2], [1, 2], N),
          7: (s) => moveTo(s, [1, 2], [0, 2], N),
        },
      );
      expect(r.playerHits).toEqual([
        { tick: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 5, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 6, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 7, raw: 2, blocked: 0, hpLoss: 2 },
      ]);
      expectDefeat(r, 7, 8);
    });

    it("MUST LOSE — single-core banked Clamp (⛨ 4 on tick 7) + Turn-8 Clamp→Cannon offensive pivot dies on tick 11 (14 < 20 HP)", () => {
      let hpAfterTick7 = -1;
      const r = play(
        [
          [Pipe(1, 3, N), Cap(1, 2, N)],
          [Clamp(1, 1, N), Cannon(3, 3, N)],
        ],
        {
          7: (s) => place(s, Elbow(0, 2, N)),
          8: (s) => {
            hpAfterTick7 = s.player.hp;
            return moveTo(removeAt(s, [1, 1]), [3, 3], [1, 1], N);
          },
        },
      );
      expect(hpAfterTick7).toBe(4);
      expect(r.playerShields).toEqual([{ tick: 7, value: 4, x: 1, y: 1 }]);
      expectDefeat(r, 11, 6);
    });

    it("UNBANKED CLAMP (off-beat ⛨ 2 on ticks 4, 6, 8 — 0 on tick 7) loses on tick 7", () => {
      const r = play([Pipe(1, 3, N), Clamp(1, 2, N), Cannon(3, 3, N)]);
      expect(r.rivalHits).toEqual([{ tick: 7, raw: 8, blocked: 0, hpLoss: 8 }]);
      expectDefeat(r, 7, 14);
    });

    it.each([
      ["on-beat unbanked Clamp (⛨ 2 on ticks 3, 5, 7, 9, 11)", [Clamp(1, 3, N), Cannon(3, 3, N)], 10],
      ["longer on-beat unbanked Clamp (d=3, ⛨ 2 on ticks 5, 7, 9, 11)", [Pipe(1, 3, N), Pipe(1, 2, N), Clamp(1, 1, N), Cannon(3, 3, N)], 10],
    ] as const)("UNBANKED CLAMP (on-beat ⛨ 2) — %s — takes 6 on tick 7 (2/8 HP) and loses on tick 11 (12 ≥ 8)", (_label, machine, enemyHpLeft) => {
      const r = play([...machine]);
      expect(r.rivalHits).toEqual([
        { tick: 7, raw: 8, blocked: 2, hpLoss: 6 },
        { tick: 11, raw: 8, blocked: 2, hpLoss: 2 },
      ]);
      expectDefeat(r, 11, enemyHpLeft);
    });

    it("PARTIAL-CREDIT STEPPING STONE — static 1-core banked Clamp (⛨ 4) survives tick 7 at 4/8 HP, then loses on tick 11 if never upgraded", () => {
      let hpAfterTick7 = -1;
      const r = play(
        [
          [Pipe(1, 3, N), Cap(1, 2, N)],
          [Clamp(1, 1, N), Cannon(3, 3, N)],
        ],
        {
          8: (s) => {
            hpAfterTick7 = s.player.hp;
            return s;
          },
        },
      );
      expect(hpAfterTick7).toBe(4);
      expect(r.playerShields).toEqual([
        { tick: 7, value: 4, x: 1, y: 1 },
        { tick: 11, value: 4, x: 1, y: 1 },
      ]);
      expect(r.rivalHits).toEqual([
        { tick: 7, raw: 8, blocked: 4, hpLoss: 4 },
        { tick: 11, raw: 8, blocked: 4, hpLoss: 4 },
      ]);
      expectDefeat(r, 11, 10);
    });

    it("OFF-BEAT 2-CORE BANK (1 tick early: ticks 6, 10, 14… or 1 tick late: ticks 8, 12, 16…) loses on tick 7", () => {
      // 1 tick early: Core B (d=1) + Core C (d=3) → Cap (1,3) → Clamp (1,2) raises ⛨ 6 on tick 6, decays before tick 7.
      const early = [Elbow(3, 3, N, true), Pipe(2, 3, W), Cap(1, 3, N, true), Clamp(1, 2, N), Cannon(0, 2, N)];
      expectDefeat(play(early), 7, 14);
      const earlyProbe = play(early, {}, SANDBOX_HP);
      expect(earlyProbe.playerShields.slice(0, 3).map((s) => [s.tick, s.value])).toEqual([
        [6, 6],
        [10, 8],
        [14, 8],
      ]);

      // 1 tick late: extra pipe between Cap (1,2) and Clamp (1,0) raises ⛨ 8 on ticks 8, 12, 16…
      const late = [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, N), Pipe(1, 1, N), Clamp(1, 0, N), Cannon(3, 3, N)];
      expectDefeat(play(late), 7, 14);
      const lateProbe = play(late, {}, SANDBOX_HP);
      expect(lateProbe.playerShields.slice(0, 3).map((s) => [s.tick, s.value])).toEqual([
        [8, 8],
        [12, 8],
        [16, 8],
      ]);
    });

    it("SKIPPED-FIRST-ARRIVAL CHECK — delaying Capacitor placement past early orbs NEVER fixes a wrong-beat lane or survives tick 7", () => {
      // 1. Delaying Cap on the 1-tick-early lane (Core B d=1 + Core C d=3 → Cap (1,3) → Clamp (1,2))
      //    across ANY placement turn (1..6) NEVER lands on odd tick 7 — always dies on tick 7!
      for (const capTurn of [1, 2, 3, 4, 5, 6]) {
        const turns: Placement[][] = Array.from({ length: 6 }, () => []);
        turns[0] = [Elbow(3, 3, N, true), Pipe(2, 3, W), Cannon(0, 2, N)];
        turns[1] = [Clamp(1, 2, N)];
        if (capTurn === 1) {
          turns[0] = [Elbow(3, 3, N, true), Pipe(2, 3, W), Cap(1, 3, N, true)];
          turns[1] = [Clamp(1, 2, N), Cannon(0, 2, N)];
        } else {
          turns[capTurn - 1].push(Cap(1, 3, N, true));
        }
        expectDefeat(play(turns), 7, 14);
      }
      // Verify Turn-4 skip specifically shifts 6, 10, 14… by +2 to 8, 12, 16… (still even parity!).
      const skipEarlyTurns: Placement[][] = [
        [Elbow(3, 3, N, true), Pipe(2, 3, W), Cannon(0, 2, N)],
        [Clamp(1, 2, N)],
        [],
        [Cap(1, 3, N, true)],
      ];
      const skipEarlyProbe = play(skipEarlyTurns, {}, SANDBOX_HP);
      expect(skipEarlyProbe.playerShields.slice(0, 3).map((s) => [s.tick, s.value])).toEqual([
        [8, 8],
        [12, 8],
        [16, 8],
      ]);

      // 2. Delaying Cap on the canonical lane past tick 4 (place Cap on Turn 5) shifts 7, 11, 15… to 9, 13, 17… → dies on tick 7!
      const skipCanonicalTurns: Placement[][] = [
        [Elbow(0, 2, N), Pipe(1, 3, N), Cannon(3, 3, N)],
        [Clamp(1, 1, N)],
        [],
        [],
        [Cap(1, 2, N)],
      ];
      expectDefeat(play(skipCanonicalTurns), 7, 14);
      const skipCanonicalProbe = play(skipCanonicalTurns, {}, SANDBOX_HP);
      expect(skipCanonicalProbe.playerShields.slice(0, 3).map((s) => [s.tick, s.value])).toEqual([
        [9, 8],
        [13, 8],
        [17, 8],
      ]);

      // 3. Delaying Cap on a longer odd lane (d=2, k=3 → tick 9) shifts 9 → 11 → misses tick 7 and dies!
      const skipLongOddTurns: Placement[][] = [
        [Elbow(0, 2, N), Pipe(1, 3, N), Cannon(3, 3, N)],
        [Pipe(1, 1, N), Elbow(1, 0, N)],
        [Clamp(2, 0, E)],
        [],
        [Cap(1, 2, N)],
      ];
      expectDefeat(play(skipLongOddTurns), 7, 14);
      const skipLongOddProbe = play(skipLongOddTurns, {}, SANDBOX_HP);
      expect(skipLongOddProbe.playerShields.slice(0, 2).map((s) => [s.tick, s.value])).toEqual([
        [11, 8],
        [15, 8],
      ]);
    });
  });

  describe("intended defensive-banking wins (18–22 ticks)", () => {
    it("CANONICAL BUILD: Cap releases 8 on tick T-1 (6, 10, 14, 18) → Clamp raises ⛨ 8 on tick T (7, 11, 15, 19) matching Hammer's 8 → tick 21 at 8/8 HP", () => {
      const r = play(CANONICAL_WIN);
      // Both Capacitors charge in lockstep on ticks 4, 6, 8, 10, 12, 14 and release 8 on ticks 6, 10, 14, 18!
      expect(r.playerCapCharges.slice(0, 6)).toEqual([
        { tick: 4, x: 1, y: 2, addedValue: 4, storedValue: 4, countdown: 3 },
        { tick: 6, x: 1, y: 2, addedValue: 4, storedValue: 8, countdown: 1 },
        { tick: 8, x: 1, y: 2, addedValue: 4, storedValue: 4, countdown: 3 },
        { tick: 10, x: 1, y: 2, addedValue: 4, storedValue: 8, countdown: 1 },
        { tick: 12, x: 1, y: 2, addedValue: 4, storedValue: 4, countdown: 3 },
        { tick: 14, x: 1, y: 2, addedValue: 4, storedValue: 8, countdown: 1 },
      ]);
      expect(r.playerCapReleases).toEqual([
        { tick: 6, x: 1, y: 2, value: 8 },
        { tick: 10, x: 1, y: 2, value: 8 },
        { tick: 14, x: 1, y: 2, value: 8 },
        { tick: 18, x: 1, y: 2, value: 8 },
      ]);
      // Shield arrives ONE tick after Capacitor release — on the exact Hammer strike ticks (7, 11, 15, 19)!
      expect(r.playerShields).toEqual([
        { tick: 7, value: 8, x: 1, y: 1 },
        { tick: 11, value: 8, x: 1, y: 1 },
        { tick: 15, value: 8, x: 1, y: 1 },
        { tick: 19, value: 8, x: 1, y: 1 },
      ]);
      expect(r.rivalHits).toEqual([
        { tick: 7, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 11, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 15, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 19, raw: 8, blocked: 8, hpLoss: 0 },
      ]);
      // Steady offense lane finishes The Hammer on tick 21.
      expect(r.playerHits).toEqual([3, 5, 7, 9, 11, 13, 15, 17, 19, 21].map((tick) => ({ tick, raw: 2, blocked: 0, hpLoss: 2 })));
      expect(r.clashes).toEqual([]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([21, 8, 0]);
    });

    it("PARTIAL-CREDIT RECOVERY (L01-style, Turn 8): 1-core banked ⛨ 4 survives tick 7 at 4/8 HP, adds 2nd core on Turn 8 → ⛨ 6 on tick 11 (2/8 HP) & ⛨ 8 on ticks 15 & 19 → wins tick 21 at 2/8 HP", () => {
      let hpAfterTick7 = -1;
      const r = play(
        [
          [Pipe(1, 3, N), Cap(1, 2, N)],
          [Clamp(1, 1, N), Cannon(3, 3, N)],
        ],
        {
          8: (s) => {
            hpAfterTick7 = s.player.hp;
            return place(s, Elbow(0, 2, N));
          },
        },
      );
      expect(hpAfterTick7).toBe(4);
      expect(r.playerShields).toEqual([
        { tick: 7, value: 4, x: 1, y: 1 },
        { tick: 11, value: 6, x: 1, y: 1 },
        { tick: 15, value: 8, x: 1, y: 1 },
        { tick: 19, value: 8, x: 1, y: 1 },
      ]);
      expect(r.rivalHits).toEqual([
        { tick: 7, raw: 8, blocked: 4, hpLoss: 4 },
        { tick: 11, raw: 8, blocked: 6, hpLoss: 2 },
        { tick: 15, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 19, raw: 8, blocked: 8, hpLoss: 0 },
      ]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([21, 2, 0]);
    });

    it("PARTIAL-CREDIT RECOVERY (Turn 7): adding 2nd core on Turn 7 catches Core A's tick-6 orb → ⛨ 8 on ticks 11, 15, 19 → wins tick 21 at 4/8 HP", () => {
      const r = play(
        [
          [Pipe(1, 3, N), Cap(1, 2, N)],
          [Clamp(1, 1, N), Cannon(3, 3, N)],
        ],
        {
          7: (s) => place(s, Elbow(0, 2, N)),
        },
      );
      expect(r.playerShields).toEqual([
        { tick: 7, value: 4, x: 1, y: 1 },
        { tick: 11, value: 8, x: 1, y: 1 },
        { tick: 15, value: 8, x: 1, y: 1 },
        { tick: 19, value: 8, x: 1, y: 1 },
      ]);
      expect(r.rivalHits).toEqual([
        { tick: 7, raw: 8, blocked: 4, hpLoss: 4 },
        { tick: 11, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 15, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 19, raw: 8, blocked: 8, hpLoss: 0 },
      ]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([21, 4, 0]);
    });

    it("CLEVER LIVE PLAY: Astra's Turn-7 Cannon-move + simultaneous Turn-7 Clamp on (3,3) still requires 2-core Capacitor banking (8 + 8) to tie-win on tick 11", () => {
      const r = play(
        [
          [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, N)],
          [Cannon(3, 3, N)],
        ],
        {
          7: (s) => place(moveTo(s, [3, 3], [1, 1], N), Clamp(3, 3, N)),
        },
      );
      expect(r.playerCapReleases).toEqual([
        { tick: 6, x: 1, y: 2, value: 8 },
        { tick: 10, x: 1, y: 2, value: 8 },
      ]);
      expect(r.playerHits).toEqual([
        { tick: 3, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 5, raw: 2, blocked: 0, hpLoss: 2 },
        { tick: 7, raw: 8, blocked: 0, hpLoss: 8 },
        { tick: 11, raw: 8, blocked: 0, hpLoss: 8 },
      ]);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(11);
      expect(r.final.enemy.hp).toBe(0);
    });

    it.each([
      [
        "defense conduits + Cap T1, Clamp + Cannon T2 (Hint 3)",
        [
          [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, N)],
          [Clamp(1, 1, N), Cannon(3, 3, N)],
        ],
        21,
        8,
      ],
      [
        "attack + Cap T1, conduits + Clamp T2",
        [
          [Cannon(3, 3, N), Cap(1, 2, N)],
          [Elbow(0, 2, N), Pipe(1, 3, N), Clamp(1, 1, N)],
        ],
        21,
        8,
      ],
      [
        "sinks first T1, conduits + Cap T2",
        [
          [Clamp(1, 1, N), Cannon(3, 3, N)],
          [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, N)],
        ],
        21,
        8,
      ],
      [
        "3-turn build: conduits T1, Cap T2, Clamp + Cannon T3",
        [
          [Elbow(0, 2, N), Pipe(1, 3, N)],
          [Cap(1, 2, N)],
          [Clamp(1, 1, N), Cannon(3, 3, N)],
        ],
        21,
        8,
      ],
      [
        "late Cap T4 (still before tick-4 arrival: zero empty-countdown drift!)",
        [
          [Elbow(0, 2, N), Pipe(1, 3, N), Cannon(3, 3, N)],
          [Clamp(1, 1, N)],
          [],
          [Cap(1, 2, N)],
        ],
        21,
        8,
      ],
      [
        "mirrored East-facing Cap (1,2) → Clamp (2,2)",
        [BANK_EAST_EXIT.slice(0, 3), [BANK_EAST_EXIT[3], ...ATTACK_SHORT]],
        21,
        8,
      ],
      [
        "longer attack lane (Core C → Pipe → Cannon, d=2)",
        [
          [Elbow(0, 2, N), Pipe(1, 3, N), Cap(1, 2, N)],
          [Clamp(1, 1, N), Pipe(3, 3, N)],
          [Cannon(3, 2, N)],
        ],
        22,
        8,
      ],
      [
        "asymmetric B+C defensive bank (⛨ 6 on tick 7, ⛨ 8 on ticks 11, 15, 19 → 6/8 HP)",
        [ASYMMETRIC_BC_WIN.slice(0, 3), ASYMMETRIC_BC_WIN.slice(3, 5), [ASYMMETRIC_BC_WIN[5]]],
        21,
        6,
      ],
    ] as const)("wins cleanly across natural build orders & variants (%s)", (_label, turns, expectedTick, expectedHp) => {
      const r = play(turns.map((t) => [...t]));
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBeGreaterThanOrEqual(18);
      expect(r.ticks).toBeLessThanOrEqual(22);
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([expectedTick, expectedHp, 0]);
      // Every winning line must have released from Capacitor and raised a big banked shield on tick 7!
      expect(r.playerCapReleases.some((rel) => rel.value >= 6)).toBe(true);
      expect(r.playerShields.find((s) => s.tick === 7)?.value).toBeGreaterThanOrEqual(6);
    });

    it("literal Hint 3 replay (T1 Elbow + Pipe + Cap at rot 0, T2 Clamp + Cannon at rot 0) wins on tick 21 at 8/8 HP", () => {
      let s = freshState();
      // Turn 1 (4 mana): Elbow (0,2), Pipe (1,3), Cap (1,2) — all default rotation 0.
      s = place(s, Elbow(0, 2, N));
      s = place(s, Pipe(1, 3, N));
      s = place(s, Cap(1, 2, N));
      expect(s.player.mana).toBe(0);
      s = stepTick(s, PIECE_DEFS, ESCAPEMENT).nextState;

      // Turn 2 (4 mana): Clamp (1,1), Cannon (3,3) — all default rotation 0.
      s = place(s, Clamp(1, 1, N));
      s = place(s, Cannon(3, 3, N));
      expect(s.player.mana).toBe(0);

      let ticks = 1;
      const releases: Array<{ tick: number; value: number }> = [];
      const shields: Array<{ tick: number; value: number }> = [];
      const hammerHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }> = [];

      while (s.outcome === "ongoing" && ticks < HORIZON) {
        const res = stepTick(s, PIECE_DEFS, ESCAPEMENT);
        ticks++;
        for (const e of res.events) {
          if (e.type === "accumulate_release" && e.side === "player") releases.push({ tick: ticks, value: e.value });
          if (e.type === "shield" && e.side === "player") shields.push({ tick: ticks, value: e.value });
          if (e.type === "damage" && e.sourceSide === "enemy") {
            hammerHits.push({ tick: ticks, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss });
          }
        }
        s = res.nextState;
      }

      expect(releases).toEqual([
        { tick: 6, value: 8 },
        { tick: 10, value: 8 },
        { tick: 14, value: 8 },
        { tick: 18, value: 8 },
      ]);
      expect(shields).toEqual([
        { tick: 7, value: 8 },
        { tick: 11, value: 8 },
        { tick: 15, value: 8 },
        { tick: 19, value: 8 },
      ]);
      expect(hammerHits).toEqual([
        { tick: 7, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 11, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 15, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 19, raw: 8, blocked: 8, hpLoss: 0 },
      ]);
      expect(s.outcome).toBe("victory");
      expect([ticks, s.player.hp, s.enemy.hp]).toEqual([21, 8, 0]);
    });
  });

  describe("exhaustive static search", () => {
    const pathsByCore = [enumeratePaths(0), enumeratePaths(1), enumeratePaths(2)];
    const allPaths = pathsByCore.flat();

    it("NO capacitor-free static build wins (testing every legal 1-sink & 2-sink layout across all 3 cores)", () => {
      let tested = 0;
      const winners: string[] = [];

      // 1-sink capacitor-free builds (Cannon only, or Clamp only).
      for (const p of allPaths) {
        for (const sink of ["rail_cannon", "aegis_clamp"] as const) {
          const machine = [...p.pieces, at(sink, p.endX, p.endY, p.endDir)];
          tested++;
          if (play(machine).final.outcome === "victory") winners.push(`1:${p.coreIndex}->${sink}`);
        }
      }

      // 2-sink capacitor-free builds (one Clamp lane + one Cannon lane from distinct cores, within Bin budget).
      // Deduplicate by (coreA, lenA, coreB, lenB) since geometry does not change unbanked timing,
      // while checking non-overlapping cell validity first.
      const seenPairs = new Set<string>();
      for (const pClamp of allPaths) {
        const clampEnd = `${pClamp.endX},${pClamp.endY}`;
        const clampCells = new Set([...pClamp.cells, clampEnd]);
        for (const pCannon of allPaths) {
          if (pCannon.coreIndex === pClamp.coreIndex) continue;
          if (pClamp.pipesUsed + pCannon.pipesUsed > 2 || pClamp.elbowsUsed + pCannon.elbowsUsed > 2) continue;
          const cannonEnd = `${pCannon.endX},${pCannon.endY}`;
          if (clampCells.has(cannonEnd) || pCannon.cells.some((c) => clampCells.has(c))) continue;
          const sig = `S:${pClamp.coreIndex}:${pClamp.len}|C:${pCannon.coreIndex}:${pCannon.len}`;
          if (seenPairs.has(sig)) continue;
          seenPairs.add(sig);
          const clampLine = [...pClamp.pieces, Clamp(pClamp.endX, pClamp.endY, pClamp.endDir)];
          const cannonLine = [...pCannon.pieces, Cannon(pCannon.endX, pCannon.endY, pCannon.endDir)];
          for (const machine of [
            [...clampLine, ...cannonLine],
            [...cannonLine, ...clampLine],
          ]) {
            tested++;
            if (play(machine).final.outcome === "victory") winners.push(sig);
          }
        }
      }

      expect(tested).toBeGreaterThan(200);
      expect(winners).toEqual([]);
    });

    it("EVERY winning 2-core Capacitor static machine banks into Aegis Clamp (never offensive Capacitor) and catches the tick-7 Hammer", () => {
      // Group paths by destination cell so we find every pair of distinct cores that can feed a Capacitor.
      const byEnd = new Map<string, PlainPath[]>();
      for (const p of allPaths) {
        const k = `${p.endX},${p.endY}`;
        const list = byEnd.get(k);
        if (list) list.push(p);
        else byEnd.set(k, [p]);
      }

      const winners: Array<{ sig: string; ticks: number; hp: number; sink: string }> = [];
      const seenCapSigs = new Set<string>();

      for (const [capKey, incoming] of byEnd) {
        const [cx, cy] = capKey.split(",").map(Number);
        for (let i = 0; i < incoming.length; i++) {
          const p1 = incoming[i];
          const set1 = new Set(p1.cells);
          for (let j = i + 1; j < incoming.length; j++) {
            const p2 = incoming[j];
            if (p1.coreIndex === p2.coreIndex) continue;
            if (p1.pipesUsed + p2.pipesUsed > 2 || p1.elbowsUsed + p2.elbowsUsed > 2) continue;
            if (p2.cells.some((c) => set1.has(c))) continue;
            const in1 = OPP_DIR[p1.endDir];
            const in2 = OPP_DIR[p2.endDir];
            if (in1 === in2) continue;

            const remPipes = 2 - p1.pipesUsed - p2.pipesUsed;
            const remElbows = 2 - p1.elbowsUsed - p2.elbowsUsed;
            const occupied = new Set([...CORES.map((c) => `${c.x},${c.y}`), ...p1.cells, ...p2.cells, capKey]);
            const thirdCoreIdx = [0, 1, 2].find((idx) => idx !== p1.coreIndex && idx !== p2.coreIndex)!;

            for (const pose of CAP_POSES) {
              if (!(pose.inputs.includes(in1) && pose.inputs.includes(in2))) continue;

              // Output paths from Cap cell `(cx, cy)` heading `pose.outDir` to a sink (0..remPipes pipes, 0..remElbows elbows).
              const outPaths: Array<{
                endX: number;
                endY: number;
                endDir: Dir;
                pieces: Placement[];
                cells: string[];
                pipes: number;
                elbows: number;
                k: number;
              }> = [];
              const recOut = (
                x: number,
                y: number,
                d: Dir,
                pieces: Placement[],
                cells: string[],
                pipes: number,
                elbows: number,
                k: number,
              ) => {
                const nx = x + DX[d];
                const ny = y + DY[d];
                if (nx < 0 || ny < 0 || nx >= ESCAPEMENT.boardWidth || ny >= ESCAPEMENT.boardHeight) return;
                const nk = `${nx},${ny}`;
                if (occupied.has(nk) || cells.includes(nk)) return;
                outPaths.push({ endX: nx, endY: ny, endDir: d, pieces: [...pieces], cells: [...cells], pipes, elbows, k });
                if (pipes < remPipes) {
                  recOut(nx, ny, d, [...pieces, Pipe(nx, ny, d)], [...cells, nk], pipes + 1, elbows, k + 1);
                }
                if (elbows < remElbows) {
                  for (const [nd, left] of [
                    [((d + 1) % 4) as Dir, false],
                    [((d + 3) % 4) as Dir, true],
                  ] as const) {
                    recOut(nx, ny, nd, [...pieces, Elbow(nx, ny, d, left)], [...cells, nk], pipes, elbows + 1, k + 1);
                  }
                }
              };
              recOut(cx, cy, pose.outDir, [], [], 0, 0, 1);

              for (const op of outPaths) {
                const capBlock = [...occupied, ...op.cells, `${op.endX},${op.endY}`];
                const capBlockSet = new Set(capBlock);
                const capPipes = p1.pipesUsed + p2.pipesUsed + op.pipes;
                const capElbows = p1.elbowsUsed + p2.elbowsUsed + op.elbows;
                const capPlacement = Cap(cx, cy, pose.rot, pose.flip);

                // Pair with third core's sink lane (or none).
                const thirdCandidates: Array<PlainPath | null> = [
                  null,
                  ...pathsByCore[thirdCoreIdx].filter(
                    (tp) =>
                      capPipes + tp.pipesUsed <= 2 &&
                      capElbows + tp.elbowsUsed <= 2 &&
                      !capBlockSet.has(`${tp.endX},${tp.endY}`) &&
                      !tp.cells.some((c) => capBlockSet.has(c)),
                  ),
                ];

                for (const capSink of ["aegis_clamp", "rail_cannon"] as const) {
                  const otherSink = capSink === "aegis_clamp" ? "rail_cannon" : "aegis_clamp";
                  const lens = [p1.len, p2.len].sort((a, b) => a - b);
                  for (const tp of thirdCandidates) {
                    const sig = `${capSink}:(${lens[0]},${lens[1]})+k${op.k}|${otherSink}:${tp ? tp.len : "none"}`;
                    if (seenCapSigs.has(sig)) continue;
                    seenCapSigs.add(sig);

                    const capMachine = [
                      ...p1.pieces,
                      ...p2.pieces,
                      capPlacement,
                      ...op.pieces,
                      at(capSink, op.endX, op.endY, op.endDir),
                    ];
                    const otherMachine = tp ? [...tp.pieces, at(otherSink, tp.endX, tp.endY, tp.endDir)] : [];
                    for (const machine of [
                      [...capMachine, ...otherMachine],
                      [...otherMachine, ...capMachine],
                    ]) {
                      const r = play(machine);
                      if (r.final.outcome === "victory") {
                        winners.push({ sig, ticks: r.ticks, hp: r.final.player.hp, sink: capSink });
                        break;
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }

      expect(seenCapSigs.size).toBeGreaterThan(20);
      expect(winners.length).toBeGreaterThan(0);
      for (const w of winners) {
        // EVERY winning machine puts Capacitor on defense (Aegis Clamp), never offense!
        expect(w.sink, w.sig).toBe("aegis_clamp");
        expect(w.ticks, w.sig).toBeGreaterThanOrEqual(21);
        expect(w.ticks, w.sig).toBeLessThanOrEqual(24);
      }
      // Spotless 8 HP winners are the equal-lane d=2, k=1 defensive banks (tick 21 with d=1 Cannon, tick 22 with d=2 Cannon).
      expect(winners.some((w) => w.sig === "aegis_clamp:(2,2)+k1|rail_cannon:1" && w.ticks === 21 && w.hp === 8)).toBe(true);
      expect(winners.some((w) => w.sig === "aegis_clamp:(2,2)+k1|rail_cannon:2" && w.ticks === 22 && w.hp === 8)).toBe(true);
    });

    it("NO 1-core Capacitor static build wins (⛨ 4 survives tick 7 at 4/8 HP then dies on tick 11, and 4-dmg offense can't kill 20 HP by tick 11)", () => {
      const seen = new Set<string>();
      const winners: string[] = [];
      for (const p1 of allPaths) {
        const capKey = `${p1.endX},${p1.endY}`;
        const in1 = OPP_DIR[p1.endDir];
        const remPipes = 2 - p1.pipesUsed;
        const remElbows = 2 - p1.elbowsUsed;
        const occupied = new Set([...CORES.map((c) => `${c.x},${c.y}`), ...p1.cells, capKey]);
        for (const pose of CAP_POSES) {
          if (!pose.inputs.includes(in1)) continue;
          const outPaths: Array<{
            endX: number;
            endY: number;
            endDir: Dir;
            pieces: Placement[];
            cells: string[];
            pipes: number;
            elbows: number;
            k: number;
          }> = [];
          const recOut = (
            x: number,
            y: number,
            d: Dir,
            pieces: Placement[],
            cells: string[],
            pipes: number,
            elbows: number,
            k: number,
          ) => {
            const nx = x + DX[d];
            const ny = y + DY[d];
            if (nx < 0 || ny < 0 || nx >= ESCAPEMENT.boardWidth || ny >= ESCAPEMENT.boardHeight) return;
            const nk = `${nx},${ny}`;
            if (occupied.has(nk) || cells.includes(nk)) return;
            outPaths.push({ endX: nx, endY: ny, endDir: d, pieces: [...pieces], cells: [...cells], pipes, elbows, k });
            if (pipes < remPipes) {
              recOut(nx, ny, d, [...pieces, Pipe(nx, ny, d)], [...cells, nk], pipes + 1, elbows, k + 1);
            }
            if (elbows < remElbows) {
              for (const [nd, left] of [
                [((d + 1) % 4) as Dir, false],
                [((d + 3) % 4) as Dir, true],
              ] as const) {
                recOut(nx, ny, nd, [...pieces, Elbow(nx, ny, d, left)], [...cells, nk], pipes, elbows + 1, k + 1);
              }
            }
          };
          recOut(p1.endX, p1.endY, pose.outDir, [], [], 0, 0, 1);

          for (const op of outPaths) {
            const capBlock = new Set([...occupied, ...op.cells, `${op.endX},${op.endY}`]);
            const capPipes = p1.pipesUsed + op.pipes;
            const capElbows = p1.elbowsUsed + op.elbows;
            const otherPaths = allPaths.filter(
              (tp) =>
                tp.coreIndex !== p1.coreIndex &&
                capPipes + tp.pipesUsed <= 2 &&
                capElbows + tp.elbowsUsed <= 2 &&
                !capBlock.has(`${tp.endX},${tp.endY}`) &&
                !tp.cells.some((c) => capBlock.has(c)),
            );
            for (const capSink of ["aegis_clamp", "rail_cannon"] as const) {
              const otherSink = capSink === "aegis_clamp" ? "rail_cannon" : "aegis_clamp";
              for (const tp of [null, ...otherPaths]) {
                const sig = `1cap:${capSink}:${p1.len}+k${op.k}|${otherSink}:${tp ? tp.len : "none"}`;
                if (seen.has(sig)) continue;
                seen.add(sig);
                const capMachine = [
                  ...p1.pieces,
                  Cap(p1.endX, p1.endY, pose.rot, pose.flip),
                  ...op.pieces,
                  at(capSink, op.endX, op.endY, op.endDir),
                ];
                const otherMachine = tp ? [...tp.pieces, at(otherSink, tp.endX, tp.endY, tp.endDir)] : [];
                if (play([...capMachine, ...otherMachine]).final.outcome === "victory") winners.push(sig);
              }
            }
          }
        }
      }
      expect(seen.size).toBeGreaterThan(50);
      expect(winners).toEqual([]);
    });

    it("strict single-card deletions: dropping capacitor, aegis_clamp, or rail_cannon from CANONICAL_WIN loses cleanly", () => {
      for (const dropId of ["capacitor", "aegis_clamp", "rail_cannon"] as const) {
        const ablated = CANONICAL_WIN.filter((p) => p.defId !== dropId);
        const r = play(ablated);
        expect(r.final.outcome, `Deleting ${dropId} must not win`).not.toBe("victory");
        expect(r.final.enemy.hp).toBeGreaterThan(0);
      }
    });

    it("mandatory D18 Bin-dump test: plausibly placing ALL 7 Bin cards off-beat or on offensive banking loses cleanly", () => {
      const sortedBin = [...ESCAPEMENT.playerTrayDefIds].sort();
      const assertAll = (build: Placement[]) => expect(build.map((p) => p.defId).sort()).toEqual(sortedBin);

      // Dump A: 2-core offensive Capacitor into Rail Cannon (ignoring defensive banking!) + raw unbanked Clamp + spare pipes.
      const dumpA = [
        Elbow(0, 2, N),
        Pipe(1, 3, N),
        Cap(1, 2, N),
        Cannon(1, 1, N),
        Clamp(3, 3, N),
        Pipe(4, 3, N),
        Elbow(4, 2, N),
      ];
      assertAll(dumpA);
      expectDefeat(play(dumpA), 11);

      // Dump B: 2-core defensive Capacitor delayed 1 extra tile (k=2 → shield lands on tick 8, missing tick-7 Hammer!) + all 7 cards placed.
      const dumpB = [
        Elbow(0, 2, N),
        Pipe(1, 3, N),
        Cap(1, 2, N),
        Pipe(1, 1, N),
        Clamp(1, 0, N),
        Elbow(3, 3, N),
        Cannon(4, 3, E),
      ];
      assertAll(dumpB);
      expectDefeat(play(dumpB), 7);
    });
  });
});
