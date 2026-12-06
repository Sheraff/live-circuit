import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { SWITCHBOARD } from "./l05_switchboard";

/** Generous horizon: every winning/losing build resolves well before tick 36. */
const HORIZON = 36;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W
const N: Dir = 0;
const E: Dir = 1;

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

const PIn = (x: number, y: number, rot: Rotation = N) => at("portal_in", x, y, rot);
const POut = (x: number, y: number, rot: Rotation = N) => at("portal_out", x, y, rot);
const Cross = (x: number, y: number, rot: Rotation = N, flip = false) => at("crossover_bridge", x, y, rot, flip);
const Clamp = (x: number, y: number, rot: Rotation = E) => at("aegis_clamp", x, y, rot);
const Pipe = (x: number, y: number, rot: Rotation = N) => at("straight_pipe", x, y, rot);

// ---------------------------------------------------------------------------
// Canonical machines on the 5×5 Switchboard
// ---------------------------------------------------------------------------

/** Hint 3 / intended 2-turn build: West core staggered by Straight Pipe, East core direct, Heavy shield crosses (2,1). */
const INTENDED_TURNS: Placement[][] = [
  [POut(2, 2), Cross(2, 1), Clamp(3, 1, E)],
  [Pipe(0, 3), PIn(0, 2), PIn(4, 3)],
];
const INTENDED_FLAT: Placement[] = INTENDED_TURNS.flat();

/** Naive equal-phase funnel: BOTH Portal Ins sit 1 tile from their cores (no stagger pipe). */
const NAIVE_EQUAL_PHASE: Placement[] = [
  POut(2, 2),
  Cross(2, 1),
  Clamp(3, 1, E),
  PIn(0, 3),
  PIn(4, 3),
];

function freshState(enc: EncounterDefinition = SWITCHBOARD): CombatState {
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

function rotateTo(state: CombatState, pos: [number, number], targetRot: Rotation): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === pos[0] && p.y === pos[1]);
  if (!piece) throw new Error(`No player piece at (${pos}) on turn ${state.turn}`);
  const diff = (((targetRot - piece.rotation) % 4) + 4) % 4;
  if (diff === 0) return state;
  let s = state;
  const seq: Array<1 | 3> = diff === 2 ? [1, 1] : [diff as 1 | 3];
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
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface Warp {
  tick: number;
  value: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

interface Clash {
  tick: number;
  x: number;
  y: number;
  cancelledValues: number[];
}

interface Spill {
  tick: number;
  value: number;
  fromX: number;
  fromY: number;
  reason: string;
}

interface Move {
  tick: number;
  value: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  builtOnTurn: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  playerShields: Array<{ tick: number; value: number }>;
  rivalShields: Array<{ tick: number; value: number; x: number; y: number }>;
  playerWarps: Warp[];
  playerClashes: Clash[];
  playerSpills: Spill[];
  playerMoves: Move[];
  rivalResonatorProduces: Array<{ tick: number; value: number; x: number; y: number }>;
}

function play(
  build: Placement[] | Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = SWITCHBOARD,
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
    playerWarps: [],
    playerClashes: [],
    playerSpills: [],
    playerMoves: [],
    rivalResonatorProduces: [],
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
      }
      if (e.type === "shield" && e.side === "enemy") {
        log.rivalShields.push({ tick, value: e.value, x: e.x, y: e.y });
      }
      if (e.type === "shield" && e.side === "player") {
        log.playerShields.push({ tick, value: e.value });
      }
      if (e.type === "portal_warp" && e.side === "player") {
        log.playerWarps.push({ tick, value: e.value, fromX: e.fromX, fromY: e.fromY, toX: e.toX, toY: e.toY });
      }
      if (e.type === "orb_clash" && e.side === "player") {
        log.playerClashes.push({ tick, x: e.x, y: e.y, cancelledValues: [...e.cancelledValues].sort((a, b) => a - b) });
      }
      if (e.type === "orb_spill" && e.side === "player") {
        log.playerSpills.push({ tick, value: e.value, fromX: e.fromX, fromY: e.fromY, reason: e.reason });
      }
      if (e.type === "orb_move" && e.side === "player") {
        log.playerMoves.push({ tick, value: e.value, fromX: e.fromX, fromY: e.fromY, toX: e.toX, toY: e.toY });
      }
      if (e.type === "produce" && e.side === "enemy" && e.source === "resonator") {
        log.rivalResonatorProduces.push({ tick, value: e.value, x: e.x, y: e.y });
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

/** Player-built twins of every rival piece used on The Operator's board (same hardware, rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_heavy_emitter: "heavy_core",
  enemy_splitter: "splitter_wedge",
  enemy_elbow: "elbow_pipe",
  enemy_resonator: "resonator",
  enemy_conduit: "straight_pipe",
  enemy_barrier: "aegis_clamp",
  enemy_cannon: "rail_cannon",
};

describe("Arc 3 · L5 Switchboard", () => {
  it("is tagged as the fifth Arc 3 level: an intro on a 5×5 board with 3 progressive hints", () => {
    expect(SWITCHBOARD.id).toBe("arc3-05-switchboard");
    expect(SWITCHBOARD.name).toBe("Switchboard");
    expect(SWITCHBOARD.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(SWITCHBOARD.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
    expect(SWITCHBOARD.difficulty).toBe(2);
    expect(SWITCHBOARD.arcId).toBe("arc-3");
    expect(SWITCHBOARD.levelIndex).toBe(5);
    expect(SWITCHBOARD.levelKind).toBe("intro");
    expect([SWITCHBOARD.boardWidth, SWITCHBOARD.boardHeight]).toEqual([5, 5]);
    expect([SWITCHBOARD.playerMaxHp, SWITCHBOARD.enemyMaxHp, SWITCHBOARD.playerMaxMana]).toEqual([15, 11, 4]);
    expect(SWITCHBOARD.scriptedEvents).toEqual([]);
    expect(SWITCHBOARD.hints).toHaveLength(3);
    for (const hint of SWITCHBOARD.hints ?? []) expect(hint.length).toBeGreaterThan(40);
  });

  describe("legality, board topology & Bin hygiene", () => {
    it("locks 3 cores + the sole Rail Cannon at (2,0) (no locked amplifier) and isolates both Pulse bays behind pylons", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(4);
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({ defId: "rail_cannon", x: 2, y: 0, rotation: N, locked: true }),
        expect.objectContaining({ defId: "heavy_core", x: 1, y: 1, rotation: E, locked: true }),
        expect.objectContaining({ defId: "pulse_core", x: 0, y: 4, rotation: N, locked: true }),
        expect.objectContaining({ defId: "pulse_core", x: 4, y: 4, rotation: N, locked: true }),
      ]);
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(SWITCHBOARD.enemyInitialPieces.length);

      // Locked Rail Cannon cannot be moved or removed.
      expect(removePiece(s, PIECE_DEFS, "a3l05-cannon").ok).toBe(false);
      expect(movePiece(s, PIECE_DEFS, "a3l05-cannon", 0, 2, N).ok).toBe(false);

      // Topology invariant: removing (2,1) leaves (2,2), (3,1), West bay (0,3)+(0,2), and East bay (4,3)
      // completely disconnected from Rail Cannon (2,0) — every component has size ≤ 2.
      const blocked = new Set([
        ...(SWITCHBOARD.playerBlockedCells ?? []).map((c) => `${c.x},${c.y}`),
        ...SWITCHBOARD.playerStarterPieces.map((p) => `${p.x},${p.y}`),
        "2,1",
      ]);
      const free: Array<[number, number]> = [];
      for (let y = 0; y < SWITCHBOARD.boardHeight; y++) {
        for (let x = 0; x < SWITCHBOARD.boardWidth; x++) {
          if (!blocked.has(`${x},${y}`)) free.push([x, y]);
        }
      }
      const seen = new Set<string>();
      const componentSizes: number[] = [];
      for (const [sx, sy] of free) {
        const start = `${sx},${sy}`;
        if (seen.has(start)) continue;
        const q: Array<[number, number]> = [[sx, sy]];
        seen.add(start);
        let size = 0;
        while (q.length > 0) {
          const [cx, cy] = q.shift()!;
          size++;
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const nx = cx + dx;
            const ny = cy + dy;
            const k = `${nx},${ny}`;
            if (
              nx >= 0 &&
              ny >= 0 &&
              nx < SWITCHBOARD.boardWidth &&
              ny < SWITCHBOARD.boardHeight &&
              !blocked.has(k) &&
              !seen.has(k)
            ) {
              seen.add(k);
              q.push([nx, ny]);
            }
          }
        }
        componentSizes.push(size);
      }
      expect(Math.max(...componentSizes)).toBe(2);
    });

    it("curates an ultra-clean 6-card Bin: 2 portal_in, EXACTLY 1 portal_out, 1 crossover_bridge, 1 aegis_clamp, 1 straight_pipe — ZERO Booster/Elbow/Combiner/Capacitor", () => {
      const tray = freshState().tray.map((t) => t.defId);
      const count = (id: string) => tray.filter((x) => x === id).length;
      expect(count("portal_in")).toBe(2);
      expect(count("portal_out")).toBe(1);
      expect(count("crossover_bridge")).toBe(1);
      expect(count("aegis_clamp")).toBe(1);
      expect(count("straight_pipe")).toBe(1);
      expect(tray).toHaveLength(6);

      for (const banned of [
        "booster_coil",
        "elbow_pipe",
        "rail_cannon",
        "combiner",
        "capacitor",
        "cap_elbow",
        "sync_gate",
        "resonator",
        "fuse_cannon",
        "tuning_fork",
        "boost_cannon",
        "boost_elbow",
        "split_guard",
        "t_regulator",
        "cryo_rail",
        "armor_block",
        "shuttle_doubler",
        "echo_frame",
        "momentum_straight",
        "momentum_elbow",
        "doubler",
        "pulse_core",
        "heavy_core",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds The Operator from 100% honest rivalTwin hardware with a real enemy_resonator and no portals/crossover/Cryo/Armor", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = SWITCHBOARD.enemyInitialPieces.map((p) => p.defId);
      expect(used.filter((id) => id === "enemy_resonator")).toHaveLength(1);
      for (const banned of [
        "enemy_portal_in",
        "enemy_portal_out",
        "enemy_crossover",
        "enemy_cryo",
        "enemy_boost_cryo",
        "enemy_spacer",
        "enemy_overclock_arm",
        "enemy_combiner",
        "enemy_capacitor",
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

  describe("The Operator's machine (honest enemy_resonator 3+3=6 volley + ⛨ 1 Wall)", () => {
    const passive = play([]);

    it("rings its real enemy_resonator (value 3, source: 'resonator') on every Heavy beat (ticks 3, 6, 9)", () => {
      expect(passive.rivalResonatorProduces).toEqual([3, 6, 9].map((tick) => ({ tick, value: 3, x: 2, y: 2 })));
    });

    it("holds a steady ⛨ 1 Wall on EVERY tick from tick 3 (Splitter + Elbow) and fires a 3 + 3 = 6 volley on ticks 5, 8, 11", () => {
      expect(passive.rivalShields.map((s) => [s.tick, s.value, s.x, s.y])).toEqual([
        [3, 1, 2, 1],
        [4, 1, 4, 2],
        [5, 1, 2, 1],
        [6, 1, 4, 2],
        [7, 1, 2, 1],
        [8, 1, 4, 2],
        [9, 1, 2, 1],
        [10, 1, 4, 2],
        [11, 1, 2, 1],
      ]);
      // Two 3-hits land on each Heavy beat (ticks 5, 8, 11) = 6 damage per beat.
      const byTick = new Map<number, { raw: number; hpLoss: number }>();
      for (const h of passive.rivalHits) {
        const cur = byTick.get(h.tick) ?? { raw: 0, hpLoss: 0 };
        byTick.set(h.tick, { raw: cur.raw + h.raw, hpLoss: cur.hpLoss + h.hpLoss });
      }
      expect([...byTick.entries()]).toEqual([
        [5, { raw: 6, hpLoss: 6 }],
        [8, { raw: 6, hpLoss: 6 }],
        [11, { raw: 6, hpLoss: 3 }],
      ]);
      expectDefeat(passive, 11, 11);
    });
  });

  describe("losing lines (every lesson is mandatory — zero Booster, zero live-edit escapes)", () => {
    it("PASSIVE LOSS: doing nothing dies on tick 11 with The Operator untouched at 11 HP", () => {
      const r = play([]);
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 11, 11);
    });

    it("NAIVE EQUAL-PHASE FUNNEL: both Portal Ins at distance 1 visibly clash (orb_clash) at Portal Out and lose", () => {
      const r = play(NAIVE_EQUAL_PHASE);
      const warpTicks = [3, 5, 7, 9, 11, 13, 15, 17];
      expect(r.playerClashes).toEqual(
        warpTicks.map((tick) => ({ tick, x: 2, y: 2, cancelledValues: [2, 2] })),
      );
      expect(r.playerWarps.filter((w) => w.tick === 3)).toEqual([
        { tick: 3, value: 2, fromX: 0, fromY: 3, toX: 2, toY: 2 },
        { tick: 3, value: 2, fromX: 4, fromY: 3, toX: 2, toY: 2 },
      ]);
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 17, 11);
    });

    it("SINGLE-CORE FUNNEL (no multiplexing): only East core warped into the trunk falls short and dies on tick 17", () => {
      const r = play([POut(2, 2), Cross(2, 1), Clamp(3, 1, E), PIn(4, 3)]);
      expect(r.playerClashes).toEqual([]);
      expect(r.playerHits).toEqual(
        [5, 7, 9, 11, 13, 15, 17].map((tick) => ({ tick, raw: 2, blocked: 1, hpLoss: 1 })),
      );
      expectDefeat(r, 17, 4);
    });

    it("STATIC ZERO-PORTAL BUILD: without Portal Out, neither Pulse Core can reach locked Rail Cannon (2,0) → 0 damage forever, dies on tick 17", () => {
      const r = play([Pipe(2, 1, E), Clamp(3, 1, E)]);
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 17, 11);
    });

    it("MUST LOSE (Astra zero-Portal rotating-Pipe(2,1) Heavy-diversion micro): deals 8 damage, dies on tick 14 with rival at 3 HP", () => {
      // Pipe(2,1) catches Heavy (1,1) facing East on ticks 4, 7, 10, 13, then rotates North on ticks 5, 8, 11, 14
      // to fire raw 3 (2 net through ⛨ 1) into locked Cannon (2,0) while Clamp(0,3) blocks ⛨ 2 on odd strikes.
      const acts: Record<number, (s: CombatState) => CombatState> = {};
      for (const t of [5, 8, 11, 14]) acts[t] = (s) => rotateTo(s, [2, 1], N);
      for (const t of [6, 9, 12]) acts[t] = (s) => rotateTo(s, [2, 1], E);
      const r = play([[Pipe(2, 1, E), Clamp(0, 3, N)]], acts);
      expect(r.playerHits.reduce((sum, h) => sum + h.hpLoss, 0)).toBe(8);
      expectDefeat(r, 14, 3);
    });

    it("NO-SHIELD (ignoring Crossover, Portal Out directly at (2,1) beneath Rail Cannon): dies on tick 11 with rival at 3 HP", () => {
      const r = play([POut(2, 1), Pipe(0, 3), PIn(0, 2), PIn(4, 3)]);
      expect(r.playerShields).toEqual([]);
      expect(r.playerHits).toEqual(
        [4, 5, 6, 7, 8, 9, 10, 11].map((tick) => ({ tick, raw: 2, blocked: 1, hpLoss: 1 })),
      );
      expectDefeat(r, 11, 3);
    });

    it("UNCROSSED PIPE AT (2,1) (North): cuts off HVY→ (port_mismatch spill), no stagger pipe left → single-core zero-shield dies on tick 11", () => {
      const r = play([POut(2, 2), Pipe(2, 1, N), PIn(4, 3)]);
      expect(r.playerSpills.some((s) => s.fromX === 1 && s.fromY === 1 && s.reason === "port_mismatch")).toBe(true);
      expect(r.playerShields).toEqual([]);
      expectDefeat(r, 11, 7);
    });

    it("UNCROSSED PIPE AT (2,1) (East): blocks funnel trunk (port_mismatch spill) → 0 damage, dies on tick 17", () => {
      const r = play([POut(2, 2), Pipe(2, 1, E), Clamp(3, 1, E), PIn(4, 3)]);
      expect(r.playerSpills.some((s) => s.fromX === 2 && s.fromY === 2 && s.reason === "port_mismatch")).toBe(true);
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 17, 11);
    });

    it("WARPING HVY→ CLASH (Portal In at (2,1) + Portal In at (4,3) into Portal Out (0,2)): clashes on tick 7, 0 cannon damage → dies on tick 11", () => {
      const r = play([PIn(2, 1, E), PIn(4, 3, N), POut(0, 2, N)]);
      expect(r.playerClashes).toContainEqual({ tick: 7, x: 0, y: 2, cancelledValues: [2, 3] });
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 11, 11);
    });

    it("MUST LOSE (Pulse-bay Clamp bypass — Portal Out (2,1) + juggled Aegis Clamp on PLS1 for ⛨ 2 every strike): dies on tick 14 with rival at 5 HP", () => {
      // Even juggling Aegis Clamp between (0,3) on odd strikes (5, 11) and Pipe(0,3)→Clamp(0,2) on even strikes (8, 14)
      // only raises ⛨ 2 (taking 4×4 = 16 ≥ 15 by tick 14) AND limits offense to single-core PLS2 (6 damage).
      const r = play(
        [
          [POut(2, 1), PIn(4, 3), Clamp(0, 3, N)],
        ],
        {
          7: (s) => place(moveTo(s, [0, 3], [0, 2], N), Pipe(0, 3, N)),
          10: (s) => moveTo(removeAt(s, [0, 3]), [0, 2], [0, 3], N),
          13: (s) => place(moveTo(s, [0, 3], [0, 2], N), Pipe(0, 3, N)),
        },
      );
      expect(r.playerShields).toEqual([
        { tick: 3, value: 2 },
        { tick: 5, value: 2 },
        { tick: 8, value: 2 },
        { tick: 11, value: 2 },
        { tick: 14, value: 2 },
      ]);
      expectDefeat(r, 14, 5);
    });

    it("MUST LOSE (Live-rotating Straight Pipe (2,1) every turn without Crossover — real Bin, single-core): dies cleanly", () => {
      // With only 1 Straight Pipe in the Bin, putting it at (2,1) means PLS1 cannot be staggered either.
      const acts: Record<number, (s: CombatState) => CombatState> = {};
      for (let t = 4; t <= 30; t++) {
        acts[t] = (s) => rotateTo(s, [2, 1], t % 3 === 1 || t % 3 === 2 ? E : N);
      }
      const r = play(
        [
          [POut(2, 2), Pipe(2, 1, N), Clamp(3, 1, E)],
          [PIn(4, 3)],
        ],
        acts,
      );
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 17, 11);
    });

    it("MUST LOSE (Live-swapping Portal Out (2,1)/(2,2) + Straight Pipe (2,1) without Crossover): dies cleanly", () => {
      // Shield ticks 5 & 8 with Pipe(2,1,E), try moving Portal Out up to (2,1) in between.
      const r = play(
        [
          [POut(2, 2), Pipe(2, 1, E), Clamp(3, 1, E)],
          [PIn(4, 3)],
        ],
        {
          6: (s) => moveTo(removeAt(s, [2, 1]), [2, 2], [2, 1], N),
          7: (s) => place(moveTo(s, [2, 1], [2, 2], N), Pipe(2, 1, E)),
          9: (s) => moveTo(removeAt(s, [2, 1]), [2, 2], [2, 1], N),
          10: (s) => place(moveTo(s, [2, 1], [2, 2], N), Pipe(2, 1, E)),
          12: (s) => moveTo(removeAt(s, [2, 1]), [2, 2], [2, 1], N),
          13: (s) => place(moveTo(s, [2, 1], [2, 2], N), Pipe(2, 1, E)),
        },
      );
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 17, 11);
    });

    it("MUST LOSE (Exhaustive live-rotation DP over ALL 2^26 N/E schedules of Straight Pipe (2,1) — even granting a FREE extra stagger pipe!)", () => {
      // Upper-bound proof: even if the player had a SECOND Straight Pipe to stagger PLS1 while ALSO
      // live-rotating Straight Pipe (2,1) freely between N and E every tick (no Crossover!), zero
      // schedules can win or even draw!
      const WITH_EXTRA_PIPE: EncounterDefinition = {
        ...SWITCHBOARD,
        playerTrayDefIds: [...SWITCHBOARD.playerTrayDefIds, "straight_pipe"],
      };
      let base = freshState(WITH_EXTRA_PIPE);
      base = place(base, POut(2, 2));
      base = place(base, Pipe(2, 1, N));
      base = place(base, Clamp(3, 1, E));
      base = stepTick(base, PIECE_DEFS, WITH_EXTRA_PIPE).nextState;
      base = place(base, Pipe(0, 3));
      base = place(base, PIn(0, 2));
      base = place(base, PIn(4, 3));
      base = stepTick(base, PIECE_DEFS, WITH_EXTRA_PIPE).nextState;

      const stateSig = (s: CombatState) => {
        const orbs = s.player.board.pieces
          .map((p) => `${p.x},${p.y}:${p.rotation}:${p.cellStates[0].orb?.value ?? 0}:${p.cellStates[0].countdown}`)
          .join("|");
        return `${s.player.hp}/${s.enemy.hp}/${orbs}`;
      };

      let frontier: CombatState[] = [base];
      let maxDamageDealt = 0;
      let anyVictoryOrDraw = false;
      for (let tick = 3; tick <= 28 && frontier.length > 0; tick++) {
        const next = new Map<string, CombatState>();
        for (const s of frontier) {
          for (const rot of [N, E] as const) {
            const stepped = stepTick(rotateTo(s, [2, 1], rot), PIECE_DEFS, WITH_EXTRA_PIPE).nextState;
            const dmg = WITH_EXTRA_PIPE.enemyMaxHp - stepped.enemy.hp;
            if (dmg > maxDamageDealt) maxDamageDealt = dmg;
            if (stepped.outcome === "victory" || stepped.outcome === "draw") {
              anyVictoryOrDraw = true;
            } else if (stepped.outcome === "ongoing") {
              const sig = stateSig(stepped);
              if (!next.has(sig)) next.set(sig, stepped);
            }
          }
        }
        frontier = [...next.values()];
      }
      expect(anyVictoryOrDraw).toBe(false);
      // Even with a free extra pipe and omniscient per-tick rotation, max damage is strictly < 11!
      expect(maxDamageDealt).toBeLessThan(SWITCHBOARD.enemyMaxHp);
    });

    it("NO-CROSSOVER EXHAUSTIVE STATIC CHECK: zero static builds omitting crossover_bridge can win", () => {
      const candidates: Array<{ label: string; pieces: Placement[] }> = [
        // Portal Out directly at (2,1) under locked Rail Cannon (cuts off HVY→).
        { label: "pout-21-both-d1", pieces: [POut(2, 1), PIn(0, 3), PIn(4, 3)] },
        { label: "pout-21-stagger-no-shd", pieces: [POut(2, 1), Pipe(0, 3), PIn(0, 2), PIn(4, 3)] },
        { label: "pout-21-E-only-W-clamp-d1", pieces: [POut(2, 1), PIn(4, 3), Clamp(0, 3, N)] },
        { label: "pout-21-E-only-W-clamp-d2", pieces: [POut(2, 1), PIn(4, 3), Pipe(0, 3), Clamp(0, 2, N)] },
        { label: "pout-21-W-only-E-clamp-d1", pieces: [POut(2, 1), PIn(0, 3), Clamp(4, 3, N)] },
        { label: "pout-21-W-stagger-E-clamp-d1", pieces: [POut(2, 1), Pipe(0, 3), PIn(0, 2), Clamp(4, 3, N)] },
        // Portal Out at (2,2) + Straight Pipe at (2,1) (North or East).
        { label: "pipe-21-N-E-only", pieces: [POut(2, 2), Pipe(2, 1, N), PIn(4, 3)] },
        { label: "pipe-21-N-both-clash", pieces: [POut(2, 2), Pipe(2, 1, N), PIn(0, 3), PIn(4, 3)] },
        { label: "pipe-21-E-shd-E-only", pieces: [POut(2, 2), Pipe(2, 1, E), Clamp(3, 1, E), PIn(4, 3)] },
        // Pure shield without portals.
        { label: "pure-hvy-shd", pieces: [Pipe(2, 1, E), Clamp(3, 1, E)] },
      ];
      for (const c of candidates) {
        const r = play(c.pieces);
        expect(r.final.outcome, c.label).not.toBe("victory");
      }
    });
  });

  describe("winning lines (staggered 2→1 Portal funnel + Crossover)", () => {
    it("INTENDED BUILD: staggered 2→1 Portal funnel + Crossover wins on tick 15 at 3/15 HP with ZERO clashes and simultaneous crossings", () => {
      const r = play(INTENDED_TURNS);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 3, 0]);
      expect(r.builtOnTurn).toBe(2);

      // Zero clashes and zero spills across the entire fight.
      expect(r.playerClashes).toEqual([]);
      expect(r.playerSpills).toEqual([]);

      // Alternating portal_warps from BOTH Portal Ins into the single Portal Out at (2,2).
      expect(r.playerWarps).toEqual([
        { tick: 3, value: 2, fromX: 4, fromY: 3, toX: 2, toY: 2 },
        { tick: 4, value: 2, fromX: 0, fromY: 2, toX: 2, toY: 2 },
        { tick: 5, value: 2, fromX: 4, fromY: 3, toX: 2, toY: 2 },
        { tick: 6, value: 2, fromX: 0, fromY: 2, toX: 2, toY: 2 },
        { tick: 7, value: 2, fromX: 4, fromY: 3, toX: 2, toY: 2 },
        { tick: 8, value: 2, fromX: 0, fromY: 2, toX: 2, toY: 2 },
        { tick: 9, value: 2, fromX: 4, fromY: 3, toX: 2, toY: 2 },
        { tick: 10, value: 2, fromX: 0, fromY: 2, toX: 2, toY: 2 },
        { tick: 11, value: 2, fromX: 4, fromY: 3, toX: 2, toY: 2 },
        { tick: 12, value: 2, fromX: 0, fromY: 2, toX: 2, toY: 2 },
        { tick: 13, value: 2, fromX: 4, fromY: 3, toX: 2, toY: 2 },
        { tick: 14, value: 2, fromX: 0, fromY: 2, toX: 2, toY: 2 },
        { tick: 15, value: 2, fromX: 4, fromY: 3, toX: 2, toY: 2 },
      ]);

      // Orbs cross cleanly on crossover_bridge at (2,1) — on EVERY Heavy beat (ticks 4, 7, 10, 13)
      // BOTH a funnel 2-orb (S→N) AND a Heavy 3-orb (W→E) enter (2,1) on the exact same tick!
      for (const tick of [4, 7, 10, 13]) {
        const entering = r.playerMoves.filter((m) => m.tick === tick && m.toX === 2 && m.toY === 1);
        expect(entering, `simultaneous crossing on tick ${tick}`).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ fromX: 2, fromY: 2, value: 2 }),
            expect.objectContaining({ fromX: 1, fromY: 1, value: 3 }),
          ]),
        );
      }

      // Every-tick shots from tick 5 through tick 15 (11 shots × 1 net through ⛨ 1 = 11 damage).
      expect(r.playerHits).toEqual(
        [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((tick) => ({ tick, raw: 2, blocked: 1, hpLoss: 1 })),
      );
      // Heavy shield lands on every rival 3 + 3 = 6 volley tick (5, 8, 11, 14), blocking 3 of 6 (12 total hpLoss).
      expect(r.playerShields).toEqual([5, 8, 11, 14].map((tick) => ({ tick, value: 3 })));
      const rivalByTick = new Map<number, { raw: number; blocked: number; hpLoss: number }>();
      for (const h of r.rivalHits) {
        const cur = rivalByTick.get(h.tick) ?? { raw: 0, blocked: 0, hpLoss: 0 };
        rivalByTick.set(h.tick, { raw: cur.raw + h.raw, blocked: cur.blocked + h.blocked, hpLoss: cur.hpLoss + h.hpLoss });
      }
      expect([...rivalByTick.entries()]).toEqual(
        [5, 8, 11, 14].map((tick) => [tick, { raw: 6, blocked: 3, hpLoss: 3 }]),
      );
    });

    it.each([
      ["trunk + shield first (Hint 3, 2 turns)", INTENDED_TURNS, 15],
      [
        "portals first, shield on turn 2",
        [
          [Pipe(0, 3), PIn(0, 2), PIn(4, 3), POut(2, 2)],
          [Cross(2, 1), Clamp(3, 1, E)],
        ],
        15,
      ],
      [
        "relaxed 3-turn build (all pieces down before tick 3)",
        [
          [POut(2, 2), Cross(2, 1)],
          [Clamp(3, 1, E), Pipe(0, 3)],
          [PIn(0, 2), PIn(4, 3)],
        ],
        15,
      ],
      [
        "even 1 turn late on Turn 4 (still wins inside 12–18t!)",
        [
          [POut(2, 2), Cross(2, 1)],
          [Clamp(3, 1, E)],
          [Pipe(0, 3), PIn(0, 2)],
          [PIn(4, 3)],
        ],
        16,
      ],
    ] as const)("wins cleanly across natural build orders (%s)", (_label, turns, expectedTick) => {
      const r = play(turns.map((t) => [...t]));
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([expectedTick, 3, 0]);
    });

    it("first-fit flat queue also wins on tick 15 at 3/15 HP", () => {
      const r = play(INTENDED_FLAT);
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 3, 0]);
    });

    it("Hint 3, played literally turn by turn (T1 POut+Crossover+Clamp, T2 Pipe+PIn+PIn), wins on tick 15 at 3/15 HP", () => {
      let s = freshState();
      // Turn 1 (4 mana): Portal Out (2,2), Crossover (2,1), Aegis Clamp (3,1) rot E.
      s = place(s, POut(2, 2));
      s = place(s, Cross(2, 1));
      s = place(s, Clamp(3, 1, E));
      expect(s.player.mana).toBe(0);
      s = stepTick(s, PIECE_DEFS, SWITCHBOARD).nextState;

      // Turn 2 (3 of 4 mana): Straight Pipe (0,3), Portal In (0,2), second Portal In (4,3).
      s = place(s, Pipe(0, 3));
      s = place(s, PIn(0, 2));
      s = place(s, PIn(4, 3));
      expect(s.player.mana).toBe(1);

      let ticks = 1;
      while (s.outcome === "ongoing" && ticks < HORIZON) {
        s = stepTick(s, PIECE_DEFS, SWITCHBOARD).nextState;
        ticks++;
      }
      expect(s.outcome).toBe("victory");
      expect(ticks).toBe(15);
      expect([s.player.hp, s.enemy.hp]).toEqual([3, 0]);
    });
  });
});
