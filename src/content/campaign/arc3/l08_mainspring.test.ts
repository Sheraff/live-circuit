import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { MAINSPRING } from "./l08_mainspring";

/** Generous horizon: every winning/losing build resolves well before tick 50. */
const HORIZON = 50;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W
const N: Dir = 0;
const E: Dir = 1;
const S: Dir = 2;
const W: Dir = 3;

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

const Res = (x: number, y: number, rot: Rotation = N) => at("resonator", x, y, rot);
const PIn = (x: number, y: number, rot: Rotation = N) => at("portal_in", x, y, rot);
const POut = (x: number, y: number, rot: Rotation = N) => at("portal_out", x, y, rot);
const Cross = (x: number, y: number, rot: Rotation = N, flip = false) => at("crossover_bridge", x, y, rot, flip);
const Cannon = (x: number, y: number, rot: Rotation = N) => at("rail_cannon", x, y, rot);
const Clamp = (x: number, y: number, rot: Rotation = N) => at("aegis_clamp", x, y, rot);
const Pipe = (x: number, y: number, rot: Rotation = N) => at("straight_pipe", x, y, rot);
const Elbow = (x: number, y: number, rot: Rotation = N, flip = false) => at("elbow_pipe", x, y, rot, flip);

// ---------------------------------------------------------------------------
// Canonical machines on the 6×5 Mainspring board
// ---------------------------------------------------------------------------

/**
 * Hint 3 / Intended Win A — Tuned P=2 Portal Ring + Left-Wing Clamp (2 turns, 10 mana, static after Turn 2).
 * Locked Pulse Core (1,4) → left wing (1,3) → Clamp (1,2) [⛨ 2 on even ticks 4, 6, 8 …];
 * core (2,3) → P-IN (2,2) ⟹ P-OUT (3,4) → right wing (3,3) → Cannon (3,2) [2@6, 4@8, …, 22@26].
 */
const HINT3_TURNS: Placement[][] = [
  [Res(2, 3), PIn(2, 2)],
  [POut(3, 4), Clamp(1, 2), Cannon(3, 2)],
];
const HINT3_FLAT: Placement[] = HINT3_TURNS.flat();

/**
 * Win B — Crossover-Assisted Tuned P=2 Ring + Crossing Left-Wing Shield Lane.
 * Right wing (3,3) → Pipe (3,2) → Crossover (3,1) [S→N] → Cannon (3,0), crossed by
 * Left wing (1,3) → Pipe (1,2) → Elbow (1,1, S→E) → Pipe (2,1, E) → Crossover (3,1) [W→E] → Clamp (4,1, E).
 */
const CROSSOVER_RING_TURNS: Placement[][] = [
  [Res(2, 3), PIn(2, 2)],
  [POut(3, 4), Pipe(3, 2), Cross(3, 1), Pipe(1, 2), Elbow(1, 1, N)],
  [Pipe(2, 1, E), Clamp(4, 1, E), Cannon(3, 0)],
];

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

function freshState(enc: EncounterDefinition = MAINSPRING): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function removeAt(state: CombatState, pos: [number, number]): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === pos[0] && p.y === pos[1]);
  if (!piece) throw new Error(`No player piece at (${pos}) on turn ${state.turn}`);
  const res = removePiece(state, PIECE_DEFS, piece.instanceId);
  if (!res.ok) throw new Error(`Cannot remove (${pos}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function moveAt(state: CombatState, from: [number, number], to: [number, number]): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === from[0] && p.y === from[1]);
  if (!piece) throw new Error(`No player piece at (${from}) on turn ${state.turn}`);
  const res = movePiece(state, PIECE_DEFS, piece.instanceId, to[0], to[1]);
  if (!res.ok) throw new Error(`Cannot move (${from}) → (${to}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

/** Swap whatever sink sits at `(x, y)` to `wantDefId` (if not already placed there). */
function ensureSinkAt(state: CombatState, x: number, y: number, wantDefId: "rail_cannon" | "aegis_clamp"): CombatState {
  const existing = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (existing?.defId === wantDefId) return state;
  let next = state;
  if (existing) next = removeAt(next, [x, y]);
  // If the desired sink sits elsewhere on the board, pull it off first so the swap stays legal with 1 copy.
  const elsewhere = next.player.board.pieces.find((p) => p.defId === wantDefId);
  if (elsewhere) next = removeAt(next, [elsewhere.x, elsewhere.y]);
  return place(next, at(wantDefId, x, y, N));
}

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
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

interface ResProduce {
  tick: number;
  value: number;
  x: number;
  y: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  builtOnTurn: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  playerShields: Array<{ tick: number; value: number }>;
  rivalShieldTotals: Map<number, number>;
  playerClashes: Clash[];
  rivalClashes: Clash[];
  rivalSpills: Spill[];
  playerResonatorProduces: ResProduce[];
  rivalRingProduces: ResProduce[];
  rivalWarps: Array<{ tick: number; value: number; fromX: number; fromY: number; toX: number; toY: number }>;
}

function play(
  build: Placement[] | Placement[][],
  enc: EncounterDefinition = MAINSPRING,
  maxTicks = HORIZON,
  actions: Record<number, (s: CombatState) => CombatState> = {},
  perTurnHook?: (turn: number, s: CombatState) => CombatState,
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
    rivalShieldTotals: new Map(),
    playerClashes: [],
    rivalClashes: [],
    rivalSpills: [],
    playerResonatorProduces: [],
    rivalRingProduces: [],
    rivalWarps: [],
  };
  while (state.outcome === "ongoing" && log.ticks < maxTicks) {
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
    if (perTurnHook) state = perTurnHook(state.turn, state);
    const r = stepTick(state, PIECE_DEFS, enc);
    const tick = ++log.ticks;
    for (const e of r.events as TickEvent[]) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield" && e.side === "enemy") {
        log.rivalShieldTotals.set(tick, (log.rivalShieldTotals.get(tick) ?? 0) + e.value);
      }
      if (e.type === "shield" && e.side === "player") {
        log.playerShields.push({ tick, value: e.value });
      }
      if (e.type === "orb_clash") {
        const clash = { tick, x: e.x, y: e.y, cancelledValues: [...e.cancelledValues].sort((a, b) => a - b) };
        (e.side === "player" ? log.playerClashes : log.rivalClashes).push(clash);
      }
      if (e.type === "orb_spill" && e.side === "enemy") {
        log.rivalSpills.push({ tick, value: e.value, fromX: e.fromX, fromY: e.fromY, reason: e.reason });
      }
      if (e.type === "produce" && e.source === "resonator") {
        if (e.side === "player") {
          log.playerResonatorProduces.push({ tick, value: e.value, x: e.x, y: e.y });
        } else if (e.x === 4 && e.y === 2) {
          log.rivalRingProduces.push({ tick, value: e.value, x: e.x, y: e.y });
        }
      }
      if (e.type === "portal_warp" && e.side === "enemy") {
        log.rivalWarps.push({ tick, value: e.value, fromX: e.fromX, fromY: e.fromY, toX: e.toX, toY: e.toY });
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

/** Player-built twins of every rival piece used on The Regulator's board (same hardware, rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_heavy_emitter: "heavy_core",
  enemy_elbow: "elbow_pipe",
  enemy_adder: "booster_coil",
  enemy_combiner: "combiner",
  enemy_resonator: "resonator",
  enemy_barrier: "aegis_clamp",
  enemy_portal_in: "portal_in",
  enemy_portal_out: "portal_out",
  enemy_conduit: "straight_pipe",
  enemy_cannon: "rail_cannon",
};

describe("Arc 3 · L8 Mainspring", () => {
  it("carries exact Arc 3 L8 metadata, 6×5 open yard, and 3 progressive hints", () => {
    expect(MAINSPRING.id).toBe("arc3-08-mainspring");
    expect(MAINSPRING.name).toBe("Mainspring");
    expect(MAINSPRING.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(MAINSPRING.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
    expect(MAINSPRING.difficulty).toBe(3);
    expect(MAINSPRING.arcId).toBe("arc-3");
    expect(MAINSPRING.levelIndex).toBe(8);
    expect(MAINSPRING.levelKind).toBe("intro");
    expect([MAINSPRING.boardWidth, MAINSPRING.boardHeight]).toEqual([6, 5]);
    expect([MAINSPRING.playerMaxHp, MAINSPRING.enemyMaxHp, MAINSPRING.playerMaxMana]).toEqual([82, 56, 5]);
    expect(MAINSPRING.scriptedEvents).toEqual([]);
    expect(MAINSPRING.playerBlockedCells ?? []).toEqual([]);
    expect(MAINSPRING.hints).toHaveLength(3);
    for (const hint of MAINSPRING.hints ?? []) expect(hint.length).toBeGreaterThan(40);
    // Hint wording hygiene: never misleadingly claims "no static build"
    expect(MAINSPRING.hints?.[0].toLowerCase()).not.toContain("no static build");
  });

  describe("legality, Bin hygiene & 100% honest rivalTwin hardware", () => {
    it("starts with 1 locked Pulse Core at (1,4) on an open yard and enforces strict Bin hygiene", () => {
      const s = freshState();
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({ defId: "pulse_core", x: 1, y: 4, rotation: N, locked: true }),
      ]);
      const tray = s.tray.map((t) => t.defId);
      const count = (id: string) => tray.filter((x) => x === id).length;
      expect(count("resonator")).toBe(1);
      expect(count("portal_in")).toBe(1);
      expect(count("portal_out")).toBe(1); // EXACTLY 1 portal_out
      expect(count("crossover_bridge")).toBe(1);
      expect(count("rail_cannon")).toBe(1);
      expect(count("aegis_clamp")).toBe(1);
      expect(count("straight_pipe")).toBe(4);
      expect(count("elbow_pipe")).toBe(4);
      expect(tray).toHaveLength(14);

      // Zero combiner (blocks exponential Resonator+Combiner 2X+2 doubler), zero extra cores, zero Arc 2 engines/boosters/capacitors/welds/Arc 4 hardware.
      for (const banned of [
        "combiner",
        "pulse_core",
        "heavy_core",
        "shuttle_doubler",
        "echo_frame",
        "momentum_straight",
        "momentum_elbow",
        "momentum_bar",
        "pingpong_shuttle",
        "overclock_arm",
        "flywheel_base",
        "doubler",
        "harmonic_resonator",
        "skim_pipe",
        "alternator_gate",
        "splitter_wedge",
        "booster_coil",
        "boost_cannon",
        "boost_elbow",
        "capacitor",
        "cap_elbow",
        "fuse_cannon",
        "tuning_fork",
        "cryo_rail",
        "armor_block",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds The Regulator from 100% honest rivalTwin hardware (zero Cryo/Armor/Arc-2 engines)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = MAINSPRING.enemyInitialPieces.map((p) => p.defId);
      expect(used.filter((id) => id === "enemy_resonator")).toHaveLength(2);
      expect(used.filter((id) => id === "enemy_portal_in")).toHaveLength(1);
      expect(used.filter((id) => id === "enemy_portal_out")).toHaveLength(1);
      expect(used.filter((id) => id === "enemy_combiner")).toHaveLength(1);
      expect(used.filter((id) => id === "enemy_heavy_emitter")).toHaveLength(1);

      for (const banned of [
        "enemy_slow_emitter",
        "enemy_cryo",
        "enemy_boost_cryo",
        "enemy_spacer",
        "enemy_shuttle_doubler",
        "enemy_echo_frame",
        "enemy_momentum_straight",
        "enemy_momentum_elbow",
        "enemy_rail_spur",
        "enemy_multiplier",
        "enemy_core_doubler",
        "enemy_overclock_arm",
        "enemy_flywheel_base",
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

  describe("The Regulator's machine (honest ⛨ 8 Wall + fed P=3 Heavy growing ring)", () => {
    it("holds a solid ⛨ 8 Wall on every single tick from tick 1 and climbs +3 every 3 ticks (3@7, 6@10, 9@13, …) with zero clashes or spills", () => {
      const probe = play([], { ...MAINSPRING, infiniteHp: true }, 36);
      expect(probe.rivalClashes).toEqual([]);
      expect(probe.rivalSpills).toEqual([]);

      // Solid ⛨ 8 Wall on EVERY single tick 1..36!
      for (let t = 1; t <= 36; t++) {
        expect(probe.rivalShieldTotals.get(t), `rival shield on tick ${t}`).toBe(8);
      }

      // Fed P=3 Heavy Resonator ring produces 3@5, 6@8, 9@11, 12@14, …, 33@35.
      const resTicks = [5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35];
      expect(probe.rivalRingProduces).toEqual(
        resTicks.map((tick, i) => ({ tick, value: (i + 1) * 3, x: 4, y: 2 })),
      );

      // 6 grace ticks (1..6), then fires 3@7, 6@10, 9@13, 12@16, 15@19, 18@22, 21@25, 24@28, 27@31, 30@34.
      const hitTicks = [7, 10, 13, 16, 19, 22, 25, 28, 31, 34];
      expect(probe.rivalHits).toEqual(
        hitTicks.map((tick, i) => ({ tick, raw: (i + 1) * 3, blocked: 0, hpLoss: (i + 1) * 3 })),
      );
    });
  });

  describe("losing lines (passive, straight-line, ALL mistuned rings static & sink-swapped, unshielded, early cash-out)", () => {
    it("PASSIVE LOSS: doing nothing dies on tick 25 with The Regulator untouched at 56 HP", () => {
      const r = play([]);
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(25);
      expect(r.final.player.hp).toBe(0);
      expect(r.final.enemy.hp).toBe(56);
    });

    it("STRAIGHT-LINE NON-RING BUILD (Pulse → Resonator → Cannon + Clamp): bounces off ⛨ 8 (0 damage) and loses on tick 28", () => {
      // Pulse (1,4) → left wing (1,3) → Clamp (1,2) [⛨ 2 on even strikes]; core (2,3) → Cannon (2,2) [2 ≤ 8 → 0 dmg!].
      const r = play([
        [Res(2, 3)],
        [Clamp(1, 2), Cannon(2, 2)],
      ]);
      expect(r.playerClashes).toEqual([]);
      expect(r.playerHits.length).toBeGreaterThan(0);
      expect(r.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(28);
      expect(r.final.player.hp).toBe(0);
      expect(r.final.enemy.hp).toBe(56);
    });

    it("MISTUNED P=3 RING (static, 1 extra Straight Pipe): spreads growth across 3 beats (+0.33/t) and dies on tick 28 at 56/56 HP", () => {
      const r = play([
        [Res(2, 3), Pipe(2, 2)],
        [PIn(2, 1), POut(3, 4), Clamp(1, 2)],
        [Cannon(3, 2)],
      ]);
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(28);
      expect(r.final.player.hp).toBe(0);
      expect(r.final.enemy.hp).toBe(56);
    });

    it("ASTRA BYPASS REGRESSION — MISTUNED P=3 RING WITH PER-TICK CLAMP/CANNON SWAPPING: Rival's +1.0/t ring strictly outgrows +0.33/t and kills on tick 31", () => {
      // Exact Astra stall tactic: build mistuned P=3 ring (extra Straight Pipe at (2,2)), then from Turn 6
      // onward swap the sink at (3,2) to Aegis Clamp on EVERY rival strike tick (7, 10, 13, 16, 19, 22, 25, 28, 31…)
      // and Rail Cannon on every non-strike tick!
      const rivalStrikeTicks = new Set([7, 10, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40, 43, 46]);
      const strikeSwap = play(
        [
          [Res(2, 3), Pipe(2, 2)],
          [PIn(2, 1), POut(3, 4), Cannon(3, 2)],
        ],
        MAINSPRING,
        HORIZON,
        {},
        (turn, s) => {
          if (turn < 6) return s;
          return ensureSinkAt(s, 3, 2, rivalStrikeTicks.has(turn) ? "aegis_clamp" : "rail_cannon");
        },
      );
      expect(strikeSwap.playerClashes).toEqual([]);
      expect(strikeSwap.final.outcome).toBe("defeat");
      expect(strikeSwap.ticks).toBe(31);
      expect(strikeSwap.final.player.hp).toBe(0);
      expect(strikeSwap.final.enemy.hp).toBe(56);

      // Also test Astra's exact even/odd alternating swap (Clamp on even ticks, Cannon on odd ticks)
      // on the same mistuned P=3 ring: dies on tick 28 with Regulator untouched at 56/56 HP!
      const evenOddSwap = play(
        [
          [Res(2, 3), Pipe(2, 2)],
          [PIn(2, 1), POut(3, 4), Cannon(3, 2)],
        ],
        MAINSPRING,
        HORIZON,
        {},
        (turn, s) => {
          if (turn < 6) return s;
          return ensureSinkAt(s, 3, 2, turn % 2 === 0 ? "aegis_clamp" : "rail_cannon");
        },
      );
      expect(evenOddSwap.playerClashes).toEqual([]);
      expect(evenOddSwap.final.outcome).toBe("defeat");
      expect(evenOddSwap.ticks).toBe(28);
      expect(evenOddSwap.final.player.hp).toBe(0);
      expect(evenOddSwap.final.enemy.hp).toBe(56);
    });

    it("MISTUNED P=4 RING (2 extra Straight Pipes, static AND per-tick sink-swapped): +0.50/t is strictly outgrown by Rival's +1.0/t ring", () => {
      const baseBuild: Placement[][] = [
        [Res(2, 3), Pipe(2, 2)],
        [Pipe(2, 1), PIn(2, 0), POut(3, 4), Clamp(1, 2)],
        [Cannon(3, 2)],
      ];
      const staticP4 = play(baseBuild);
      expect(staticP4.playerClashes).toEqual([]);
      expect(staticP4.final.outcome).toBe("defeat");
      expect(staticP4.ticks).toBe(28);
      expect(staticP4.final.player.hp).toBe(0);
      expect(staticP4.final.enemy.hp).toBe(48);

      const rivalStrikeTicks = new Set([7, 10, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40]);
      const swappedP4 = play(
        [
          [Res(2, 3), Pipe(2, 2)],
          [Pipe(2, 1), PIn(2, 0), POut(3, 4), Cannon(3, 2)],
        ],
        MAINSPRING,
        HORIZON,
        {},
        (turn, s) => {
          if (turn < 6) return s;
          return ensureSinkAt(s, 3, 2, rivalStrikeTicks.has(turn) ? "aegis_clamp" : "rail_cannon");
        },
      );
      expect(swappedP4.playerClashes).toEqual([]);
      expect(swappedP4.final.outcome).toBe("defeat");
      expect(swappedP4.ticks).toBe(31);
      expect(swappedP4.final.player.hp).toBe(0);
      expect(swappedP4.final.enemy.hp).toBeGreaterThan(30);
    });

    it("MISTUNED P=7 ORTHOGONAL PIPE-ONLY RING (with Crossover, NO Portal, static & sink-swapped): 0 dmg and dies on tick 28", () => {
      const staticP7 = play([
        [Res(2, 3), Elbow(2, 2, N)],
        [Cross(3, 2), Elbow(4, 2, E), Pipe(4, 3, S), Clamp(1, 2)],
        [Elbow(4, 4, S), Elbow(3, 4, W), Cannon(3, 1)],
      ]);
      expect(staticP7.playerClashes).toEqual([]);
      expect(staticP7.playerHits.length).toBeGreaterThan(0);
      expect(staticP7.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(staticP7.final.outcome).toBe("defeat");
      expect(staticP7.ticks).toBe(28);
      expect(staticP7.final.player.hp).toBe(0);
      expect(staticP7.final.enemy.hp).toBe(56);

      const rivalStrikeTicks = new Set([7, 10, 13, 16, 19, 22, 25, 28, 31]);
      const swappedP7 = play(
        [
          [Res(2, 3), Elbow(2, 2, N)],
          [Cross(3, 2), Elbow(4, 2, E), Pipe(4, 3, S), Elbow(4, 4, S), Elbow(3, 4, W)],
          [Cannon(3, 1)],
        ],
        MAINSPRING,
        HORIZON,
        {},
        (turn, s) => {
          if (turn < 6) return s;
          return ensureSinkAt(s, 3, 1, rivalStrikeTicks.has(turn) ? "aegis_clamp" : "rail_cannon");
        },
      );
      expect(swappedP7.final.outcome).toBe("defeat");
      expect(swappedP7.ticks).toBe(28);
      expect(swappedP7.final.enemy.hp).toBe(56);
    });

    it("UNSHIELDED TUNED P=2 RING: dies on tick 25 (84 ≥ 82) one tick before breaking through", () => {
      const r = play([
        [Res(2, 3), PIn(2, 2)],
        [POut(3, 4), Cannon(3, 2)],
      ]);
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(25);
      expect(r.final.player.hp).toBe(0);
      expect(r.final.enemy.hp).toBe(14);
    });

    it("EARLY CORE CASH-OUT GUARD: moving/replacing Portal In with Rail Cannon on tuned OR mistuned (P=3 / P=4) rings ALWAYS loses", () => {
      // Tuned P=2 ring early dumps (Turns 20, 22, 24)
      for (const dumpTurn of [20, 22, 24]) {
        const r = play(HINT3_TURNS, MAINSPRING, HORIZON, {
          [dumpTurn]: (s) => moveAt(removeAt(s, [2, 2]), [3, 2], [2, 2]),
        });
        expect(r.final.outcome, `tuned dump on turn ${dumpTurn}`).toBe("defeat");
        expect(r.final.player.hp).toBe(0);
        expect(r.final.enemy.hp).toBeGreaterThan(0);
      }

      // Mistuned P=3 ring Portal In → Rail Cannon dumps (Turns 19, 21, 23, 25)
      const p3Build: Placement[][] = [
        [Res(2, 3), Pipe(2, 2)],
        [PIn(2, 1), POut(3, 4), Clamp(1, 2)],
      ];
      for (const dumpTurn of [19, 21, 23, 25]) {
        const r = play(p3Build, MAINSPRING, HORIZON, {
          [dumpTurn]: (s) => place(removeAt(s, [2, 1]), Cannon(2, 1)),
        });
        expect(r.final.outcome, `mistuned P=3 dump on turn ${dumpTurn}`).toBe("defeat");
        expect(r.final.player.hp).toBe(0);
        expect(r.final.enemy.hp).toBe(56);
      }

      // Mistuned P=4 ring Portal In → Rail Cannon dumps (Turns 19, 21, 23, 25)
      const p4Build: Placement[][] = [
        [Res(2, 3), Pipe(2, 2)],
        [Pipe(2, 1), PIn(2, 0), POut(3, 4), Clamp(1, 2)],
      ];
      for (const dumpTurn of [19, 21, 23, 25]) {
        const r = play(p4Build, MAINSPRING, HORIZON, {
          [dumpTurn]: (s) => place(removeAt(s, [2, 0]), Cannon(2, 0)),
        });
        expect(r.final.outcome, `mistuned P=4 dump on turn ${dumpTurn}`).toBe("defeat");
        expect(r.final.player.hp).toBe(0);
        expect(r.final.enemy.hp).toBeGreaterThan(40);
      }
    });
  });

  describe("winning lines (all within 20–36 ticks, zero clashes)", () => {
    it("WIN A (LITERAL HINT 3 REPLAY): Tuned P=2 Portal Ring + Left-Wing Clamp (static after Turn 2) wins on tick 26 at 4/82 HP", () => {
      const r = play(HINT3_TURNS);
      expect(r.playerClashes).toEqual([]);
      expect(r.builtOnTurn).toBe(2);

      // Resonator core climbs +2 every 2 ticks: 2@3, 4@5, 6@7, 8@9, 10@11, 12@13, …
      expect(r.playerResonatorProduces.slice(0, 8)).toEqual([
        { tick: 3, value: 2, x: 2, y: 3 },
        { tick: 5, value: 4, x: 2, y: 3 },
        { tick: 7, value: 6, x: 2, y: 3 },
        { tick: 9, value: 8, x: 2, y: 3 },
        { tick: 11, value: 10, x: 2, y: 3 },
        { tick: 13, value: 12, x: 2, y: 3 },
        { tick: 15, value: 14, x: 2, y: 3 },
        { tick: 17, value: 16, x: 2, y: 3 },
      ]);

      // Cannon fires 2@6, 4@8, 6@10, 8@12 (0), 10@14 (2), 12@16 (4), 14@18 (6), 16@20 (8), 18@22 (10), 20@24 (12), 22@26 (14 → exact 56!)
      expect(r.playerHits).toEqual([
        { tick: 6, raw: 2, blocked: 2, hpLoss: 0 },
        { tick: 8, raw: 4, blocked: 4, hpLoss: 0 },
        { tick: 10, raw: 6, blocked: 6, hpLoss: 0 },
        { tick: 12, raw: 8, blocked: 8, hpLoss: 0 },
        { tick: 14, raw: 10, blocked: 8, hpLoss: 2 },
        { tick: 16, raw: 12, blocked: 8, hpLoss: 4 },
        { tick: 18, raw: 14, blocked: 8, hpLoss: 6 },
        { tick: 20, raw: 16, blocked: 8, hpLoss: 8 },
        { tick: 22, raw: 18, blocked: 8, hpLoss: 10 },
        { tick: 24, raw: 20, blocked: 8, hpLoss: 12 },
        { tick: 26, raw: 22, blocked: 8, hpLoss: 14 },
      ]);

      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(26);
      expect(r.final.player.hp).toBe(4);
      expect(r.final.enemy.hp).toBe(0);
    });

    it("NATURAL BUILD ORDERS: Hint 3 machine built greedy, shield-first, or late-clamp all win on tick 26 at 4/82 HP", () => {
      const greedy = play(HINT3_FLAT);
      expect(greedy.final.outcome).toBe("victory");
      expect(greedy.ticks).toBe(26);
      expect(greedy.final.player.hp).toBe(4);

      const shieldFirst = play([
        [Clamp(1, 2), PIn(2, 2), POut(3, 4)],
        [Res(2, 3)],
        [Cannon(3, 2)],
      ]);
      expect(shieldFirst.playerClashes).toEqual([]);
      expect(shieldFirst.final.outcome).toBe("victory");
      expect(shieldFirst.ticks).toBe(26);
      expect(shieldFirst.final.player.hp).toBe(4);

      // First even strike is tick 10, so placing Clamp on Turn 3 or Turn 4 still blocks all even strikes!
      const lateClamp = play([
        [Res(2, 3), POut(3, 4)],
        [PIn(2, 2), Cannon(3, 2)],
        [Clamp(1, 2)],
      ]);
      expect(lateClamp.playerClashes).toEqual([]);
      expect(lateClamp.final.outcome).toBe("victory");
      expect(lateClamp.ticks).toBe(26);
      expect(lateClamp.final.player.hp).toBe(4);
    });

    it("WIN B (CROSSOVER-ASSISTED): Tuned P=2 Ring + Crossing Left-Wing Shield Lane wins statically on tick 28 (or tick 30 at 4/82 HP guarding t16+t22)", () => {
      // Static after Turn 3: wins on tick 28 (0-0 PvE tie-win).
      const staticXov = play(CROSSOVER_RING_TURNS);
      expect(staticXov.playerClashes).toEqual([]);
      expect(staticXov.final.outcome).toBe("victory");
      expect(staticXov.ticks).toBe(28);
      expect(staticXov.final.enemy.hp).toBe(0);

      // With active Clamp guard on t16 (blocking 10 of 12) + t22 (blocking 16 of 18): wins on tick 30 at 4/82 HP!
      const guardedXov = play(CROSSOVER_RING_TURNS, MAINSPRING, HORIZON, {
        16: (s) => ensureSinkAt(s, 3, 0, "aegis_clamp"),
        17: (s) => place(ensureSinkAt(s, 3, 0, "rail_cannon"), Clamp(4, 1, E)),
        22: (s) => ensureSinkAt(s, 3, 0, "aegis_clamp"),
        23: (s) => place(ensureSinkAt(s, 3, 0, "rail_cannon"), Clamp(4, 1, E)),
      });
      expect(guardedXov.playerClashes).toEqual([]);
      expect(guardedXov.final.outcome).toBe("victory");
      expect(guardedXov.ticks).toBe(30);
      expect(guardedXov.final.player.hp).toBe(4);
      expect(guardedXov.final.enemy.hp).toBe(0);
    });

    it("WIN C (ACTIVE RIGHT-WING GUARD): Tuned P=2 Ring blocking t16 (12) + t22 (18) with its climbing orbs wins on tick 28 at 8/82 HP", () => {
      const r = play(HINT3_TURNS, MAINSPRING, HORIZON, {
        16: (s) => ensureSinkAt(s, 3, 2, "aegis_clamp"),
        17: (s) => place(ensureSinkAt(s, 3, 2, "rail_cannon"), Clamp(1, 2)),
        22: (s) => ensureSinkAt(s, 3, 2, "aegis_clamp"),
        23: (s) => place(ensureSinkAt(s, 3, 2, "rail_cannon"), Clamp(1, 2)),
      });
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(28);
      expect(r.final.player.hp).toBe(8);
      expect(r.final.enemy.hp).toBe(0);
    });

    it("LIVE RETUNE: starting mistuned (P=3 extra pipe), then removing the pipe and sliding Portal In down on Turn 3 snaps into tune and wins on tick 26", () => {
      const r = play(
        [
          [Res(2, 3), Pipe(2, 2)],
          [PIn(2, 1), POut(3, 4), Clamp(1, 2)],
          [Cannon(3, 2)],
        ],
        MAINSPRING,
        HORIZON,
        {
          3: (s) => moveAt(removeAt(s, [2, 2]), [2, 1], [2, 2]),
        },
      );
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(26);
      expect(r.final.player.hp).toBe(4);
      expect(r.final.enemy.hp).toBe(0);
    });
  });
});
