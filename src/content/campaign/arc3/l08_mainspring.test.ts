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
 * Win B — East-Facing Horizontal Tuned P=2 Ring (3 turns, 11 mana, static after Turn 3).
 * Pulse (1,4) → Elbow (1,3, S→E) → south wing (2,3) of Res (2,2, E) → Clamp (3,3, E) [⛨ 2 on ODD ticks!];
 * core (2,2, E) → P-IN (3,2, E) ⟹ P-OUT (1,1, E) → north wing (2,1) → Cannon (3,1, E).
 * The 1-tile feed bend shifts the Clamp onto all 4 odd strikes (t7, t13, t19, t25 = 8 dmg blocked).
 */
const EAST_RING_TURNS: Placement[][] = [
  [Res(2, 2, E), Elbow(1, 3, N)],
  [PIn(3, 2, E), POut(1, 1, E), Cannon(3, 1, E)],
  [Clamp(3, 3, E)],
];

/**
 * Unshielded Tuned P=2 Rush (2 turns, 8 mana, NO Aegis Clamp).
 * Proves Aegis Clamp earns its slot: dies cleanly on tick 25 (84 ≥ 84) one tick before lethal.
 */
const UNSHIELDED_RING_TURNS: Placement[][] = [
  [Res(2, 3), PIn(2, 2)],
  [POut(3, 4), Cannon(3, 2)],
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
    expect([MAINSPRING.playerMaxHp, MAINSPRING.enemyMaxHp, MAINSPRING.playerMaxMana]).toEqual([84, 56, 5]);
    expect(MAINSPRING.scriptedEvents).toEqual([]);
    expect(MAINSPRING.playerBlockedCells ?? []).toEqual([]);
    expect(MAINSPRING.hints).toHaveLength(3);
    for (const hint of MAINSPRING.hints ?? []) expect(hint.length).toBeGreaterThan(40);
    // Hint wording hygiene: plain landmarks only — zero coords, col/row N, compass words, or Time Spine / Tab
    expect(MAINSPRING.hints?.[0].toLowerCase()).not.toContain("no static build");
    for (const text of [...(MAINSPRING.hints ?? []), MAINSPRING.description]) {
      expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text).not.toMatch(/\b(col|column|row)\s*\d+/i);
      expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
      expect(text).not.toMatch(/\b[NSEW]\s*(?:→|->|&)\s*[NSEW]\b/);
      expect(text).not.toMatch(/\b(time\s*spine|Tab)\b/i);
    }
  });

  describe("legality, Bin hygiene & 100% honest rivalTwin hardware", () => {
    it("starts with 1 locked Pulse Core at (1,4) on an open yard and enforces lean 8-card Bin hygiene", () => {
      const s = freshState();
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({ defId: "pulse_core", x: 1, y: 4, rotation: N, locked: true }),
      ]);
      const tray = s.tray.map((t) => t.defId);
      const count = (id: string) => tray.filter((x) => x === id).length;
      expect(count("resonator")).toBe(1);
      expect(count("portal_in")).toBe(1);
      expect(count("portal_out")).toBe(1); // EXACTLY 1 portal_out
      expect(count("rail_cannon")).toBe(1);
      expect(count("aegis_clamp")).toBe(1);
      expect(count("straight_pipe")).toBe(2);
      expect(count("elbow_pipe")).toBe(1);
      expect(tray).toHaveLength(8);

      // Zero crossover_bridge (trimmed — structurally dead on this open 6×5 single-core board),
      // zero combiner (blocks exponential Resonator+Combiner 2X+2 doubler), zero extra cores,
      // zero Arc 2 engines/boosters/capacitors/welds/Arc 4 hardware.
      for (const banned of [
        "crossover_bridge",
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

  describe("losing lines & ablations (passive, no-Resonator, no-Portal pipe rings, no-Clamp rush, ALL mistuned rings static, swapped & dumped)", () => {
    it("PASSIVE LOSS: doing nothing dies on tick 25 (84 ≥ 84) with The Regulator untouched at 56 HP", () => {
      const r = play([]);
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(25);
      expect(r.final.player.hp).toBe(0);
      expect(r.final.enemy.hp).toBe(56);
    });

    it("RESONATOR ABLATION (NO Resonator): straight-line Pulse → Cannon, Portal-relayed Pulse → Cannon, and Pulse → Clamp all deal 0 dmg and lose", () => {
      const direct = play([[Cannon(1, 3)]]);
      expect(direct.playerHits.length).toBeGreaterThan(0);
      expect(direct.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(direct.final.outcome).toBe("defeat");
      expect(direct.ticks).toBe(25);
      expect(direct.final.enemy.hp).toBe(56);

      const portalRelayed = play([[PIn(1, 3), POut(3, 3), Cannon(3, 2)]]);
      expect(portalRelayed.playerHits.length).toBeGreaterThan(0);
      expect(portalRelayed.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(portalRelayed.final.outcome).toBe("defeat");
      expect(portalRelayed.ticks).toBe(25);
      expect(portalRelayed.final.enemy.hp).toBe(56);

      const clampOnly = play([[Clamp(1, 3)]]);
      expect(clampOnly.playerHits).toEqual([]);
      expect(clampOnly.final.outcome).toBe("defeat");
      expect(clampOnly.ticks).toBe(28);
      expect(clampOnly.final.enemy.hp).toBe(56);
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

    it("AEGIS CLAMP ABLATION — UNSHIELDED TUNED P=2 RUSH: dies cleanly on tick 25 (84 ≥ 84) one tick before lethal, proving Aegis Clamp earns its slot", () => {
      const r = play(UNSHIELDED_RING_TURNS);
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(25);
      expect(r.final.player.hp).toBe(0);
      expect(r.final.enemy.hp).toBe(14);
    });

    it("PORTAL ABLATION (NO Portal — even with extra orthogonal pipes in sandbox): P=9 continuous AND P=7 charge+dump deal 0 dmg and die on tick 28", () => {
      const PIPE_SANDBOX: EncounterDefinition = {
        ...MAINSPRING,
        playerTrayDefIds: [
          ...MAINSPRING.playerTrayDefIds,
          "straight_pipe",
          "straight_pipe",
          "elbow_pipe",
          "elbow_pipe",
          "elbow_pipe",
        ],
      };
      // Continuous orthogonal pipe-only ring wrapping Cannon (3,2) with 4 straight + 4 elbow pipes (exact P=9):
      const staticP9 = play(
        [
          [Res(2, 3), Pipe(2, 2)],
          [Elbow(2, 1, N), Pipe(3, 1, E), Elbow(4, 1, E), Pipe(4, 2, S), Pipe(4, 3, S)],
          [Elbow(4, 4, S), Elbow(3, 4, W), Cannon(3, 2)],
          [Clamp(1, 2)],
        ],
        PIPE_SANDBOX,
      );
      expect(staticP9.playerClashes).toEqual([]);
      expect(staticP9.playerHits.length).toBeGreaterThan(0);
      expect(staticP9.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(staticP9.final.outcome).toBe("defeat");
      expect(staticP9.ticks).toBe(28);
      expect(staticP9.final.player.hp).toBe(0);
      expect(staticP9.final.enemy.hp).toBe(56);

      const rivalStrikeTicks = new Set([7, 10, 13, 16, 19, 22, 25, 28, 31]);
      const swappedP9 = play(
        [
          [Res(2, 3), Pipe(2, 2)],
          [Elbow(2, 1, N), Pipe(3, 1, E), Elbow(4, 1, E), Pipe(4, 2, S), Pipe(4, 3, S)],
          [Elbow(4, 4, S), Elbow(3, 4, W), Cannon(3, 2)],
        ],
        PIPE_SANDBOX,
        HORIZON,
        {},
        (turn, s) => {
          if (turn < 6) return s;
          return ensureSinkAt(s, 3, 2, rivalStrikeTicks.has(turn) ? "aegis_clamp" : "rail_cannon");
        },
      );
      expect(swappedP9.playerClashes).toEqual([]);
      expect(swappedP9.final.outcome).toBe("defeat");
      expect(swappedP9.ticks).toBe(28);
      expect(swappedP9.final.enemy.hp).toBe(56);

      // Tightest possible orthogonal pipe-only ring (P=7, 4 elbows + 2 straights, no Crossover, no Portal)
      // plus core cash-out dump at (2,2) swept across Turns 18..28: reaches at most value 4 ≤ ⛨ 8 → 0 dmg!
      const p7Base: Placement[][] = [
        [Res(2, 3), Elbow(2, 2, N)],
        [Pipe(3, 2, E), Elbow(4, 2, E), Pipe(4, 3, S), Elbow(4, 4, S), Elbow(3, 4, W)],
        [Clamp(1, 2)],
      ];
      for (let dumpTurn = 18; dumpTurn <= 28; dumpTurn++) {
        const r = play(p7Base, PIPE_SANDBOX, HORIZON, {
          [dumpTurn]: (s) => place(removeAt(s, [2, 2]), Cannon(2, 2)),
        });
        expect(r.playerClashes, `P=7 dump turn ${dumpTurn}`).toEqual([]);
        expect(r.final.outcome, `P=7 dump turn ${dumpTurn}`).toBe("defeat");
        expect(r.ticks, `P=7 dump turn ${dumpTurn}`).toBe(28);
        expect(r.final.enemy.hp, `P=7 dump turn ${dumpTurn}`).toBe(56);
      }
    });

    it("MANDATORY D18 BIN-DUMP TEST: plausibly placing ALL 8 Bin cards into a mistuned ring loses cleanly", () => {
      const sortedBin = [...MAINSPRING.playerTrayDefIds].sort();
      const assertAll = (plan: Placement[][]) => expect(plan.flat().map((p) => p.defId).sort()).toEqual(sortedBin);

      // Dump A: mistuned P=4 ring using BOTH straight pipes + elbow feeding Clamp on right wing.
      const dumpA: Placement[][] = [
        [Res(2, 3), Pipe(2, 2)],
        [Pipe(2, 1), PIn(2, 0), POut(3, 4), Clamp(1, 2)],
        [Elbow(3, 2, N), Cannon(4, 2, E)],
      ];
      assertAll(dumpA);
      const runA = play(dumpA);
      expect(runA.final.outcome).toBe("defeat");
      expect(runA.final.player.hp).toBe(0);

      // Dump B: straight-line non-looping Resonator dumping all 8 cards (Portal loops off-lane / never feeds wing).
      const dumpB: Placement[][] = [
        [Res(2, 3), Pipe(2, 2)],
        [Cannon(2, 1), Clamp(1, 2), PIn(3, 2)],
        [POut(4, 2), Pipe(4, 1), Elbow(4, 0, N)],
      ];
      assertAll(dumpB);
      const runB = play(dumpB);
      expect(runB.final.outcome).toBe("defeat");
      expect(runB.final.enemy.hp).toBe(56);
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

    it("ASTRA BYPASS REGRESSION — MISTUNED P=3 RING WITH PER-TICK CLAMP/CANNON SWAPPING: Rival's +1.0/t ring strictly outgrows +0.33/t (56/56 HP left)", () => {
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

      // Even/odd alternating swap on the same mistuned P=3 ring: dies on tick 28 with Regulator untouched at 56/56 HP!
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

    it("MISTUNED P=4 RING (2 extra Straight Pipes — static, strike-swapped, AND active-guarded): +0.50/t is strictly outgrown with ≥ 48/56 HP left", () => {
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
      expect(swappedP4.final.enemy.hp).toBe(48);

      // Active right-wing guard on P=4's aligned strike ticks (t10 & t22) + left-wing Clamp on other even ticks:
      const activeGuardedP4 = play(baseBuild, MAINSPRING, HORIZON, {
        10: (s) => ensureSinkAt(s, 3, 2, "aegis_clamp"),
        11: (s) => place(ensureSinkAt(s, 3, 2, "rail_cannon"), Clamp(1, 2)),
        22: (s) => ensureSinkAt(s, 3, 2, "aegis_clamp"),
        23: (s) => place(ensureSinkAt(s, 3, 2, "rail_cannon"), Clamp(1, 2)),
      });
      expect(activeGuardedP4.playerClashes).toEqual([]);
      expect(activeGuardedP4.final.outcome).toBe("defeat");
      expect(activeGuardedP4.ticks).toBe(28);
      expect(activeGuardedP4.final.player.hp).toBe(0);
      expect(activeGuardedP4.final.enemy.hp).toBe(48);
    });

    it("MISTUNED CORE CASH-OUT GUARD: replacing Portal In with Rail Cannon on mistuned (P=3 / P=4) rings ALWAYS loses with ≥ 46/56 HP left", () => {
      // Mistuned P=3 ring Portal In → Rail Cannon dumps (Turns 19, 21, 23, 25, 27)
      const p3Build: Placement[][] = [
        [Res(2, 3), Pipe(2, 2)],
        [PIn(2, 1), POut(3, 4), Clamp(1, 2)],
      ];
      for (const dumpTurn of [19, 21, 23, 25, 27]) {
        const r = play(p3Build, MAINSPRING, HORIZON, {
          [dumpTurn]: (s) => place(removeAt(s, [2, 1]), Cannon(2, 1)),
        });
        expect(r.final.outcome, `mistuned P=3 dump on turn ${dumpTurn}`).toBe("defeat");
        expect(r.final.player.hp).toBe(0);
        expect(r.final.enemy.hp).toBe(56);
      }

      // Mistuned P=4 ring standalone Portal In → Rail Cannon dumps (Turns 19, 21, 23, 25, 27)
      const p4Build: Placement[][] = [
        [Res(2, 3), Pipe(2, 2)],
        [Pipe(2, 1), PIn(2, 0), POut(3, 4), Clamp(1, 2)],
      ];
      for (const dumpTurn of [19, 21, 23, 25, 27]) {
        const r = play(p4Build, MAINSPRING, HORIZON, {
          [dumpTurn]: (s) => place(removeAt(s, [2, 0]), Cannon(2, 0)),
        });
        expect(r.final.outcome, `mistuned P=4 dump on turn ${dumpTurn}`).toBe("defeat");
        expect(r.final.player.hp).toBe(0);
        expect(r.final.enemy.hp).toBeGreaterThanOrEqual(48);
      }

      // Mistuned P=4 ring firing continuously AND swapping Cannon onto Portal In (2,0) on Turns 19..27:
      const p4ContBuild: Placement[][] = [
        [Res(2, 3), Pipe(2, 2)],
        [Pipe(2, 1), PIn(2, 0), POut(3, 4), Clamp(1, 2)],
        [Cannon(3, 2)],
      ];
      for (const dumpTurn of [19, 21, 23, 25, 27]) {
        const r = play(p4ContBuild, MAINSPRING, HORIZON, {
          [dumpTurn]: (s) => moveAt(removeAt(s, [2, 0]), [3, 2], [2, 0]),
        });
        expect(r.final.outcome, `mistuned P=4 continuous+dump on turn ${dumpTurn}`).toBe("defeat");
        expect(r.final.player.hp).toBe(0);
        expect(r.final.enemy.hp).toBeGreaterThanOrEqual(46);
      }
    });
  });

  describe("winning lines (all within 20–36 ticks, zero clashes)", () => {
    it("WIN A (LITERAL HINT 3 REPLAY): Tuned P=2 Portal Ring + Left-Wing Clamp (static after Turn 2) wins on tick 26 at 6/84 HP", () => {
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
      expect(r.final.player.hp).toBe(6);
      expect(r.final.enemy.hp).toBe(0);
    });

    it("NATURAL BUILD ORDERS & HESITATION TOLERANCE: greedy, shield-first, late-clamp, AND 1–2 turn opening hesitation all win on tick 26 at 6/84 HP", () => {
      const greedy = play(HINT3_FLAT);
      expect(greedy.final.outcome).toBe("victory");
      expect(greedy.ticks).toBe(26);
      expect(greedy.final.player.hp).toBe(6);

      const shieldFirst = play([
        [Clamp(1, 2), PIn(2, 2), POut(3, 4)],
        [Res(2, 3)],
        [Cannon(3, 2)],
      ]);
      expect(shieldFirst.playerClashes).toEqual([]);
      expect(shieldFirst.final.outcome).toBe("victory");
      expect(shieldFirst.ticks).toBe(26);
      expect(shieldFirst.final.player.hp).toBe(6);

      // First even strike is tick 10, so placing Clamp on Turn 3 or Turn 4 still blocks all even strikes!
      const lateClamp = play([
        [Res(2, 3), POut(3, 4)],
        [PIn(2, 2), Cannon(3, 2)],
        [Clamp(1, 2)],
      ]);
      expect(lateClamp.playerClashes).toEqual([]);
      expect(lateClamp.final.outcome).toBe("victory");
      expect(lateClamp.ticks).toBe(26);
      expect(lateClamp.final.player.hp).toBe(6);

      // 1-turn and 2-turn opening hesitation (passing Turn 1, or Turns 1–2, before placing Hint 3) still catch the first Pulse orb!
      for (const delay of [1, 2]) {
        const delayed = play([...Array.from({ length: delay }, () => [] as Placement[]), ...HINT3_TURNS]);
        expect(delayed.playerClashes, `${delay}-turn delay`).toEqual([]);
        expect(delayed.final.outcome, `${delay}-turn delay`).toBe("victory");
        expect(delayed.ticks, `${delay}-turn delay`).toBe(26);
        expect(delayed.final.player.hp, `${delay}-turn delay`).toBe(6);
      }
    });

    it("WIN B (ALTERNATIVE TUNED P=2 RINGS — EAST-FACING & SHIFTED-NORTH): 1-tile feed shift aligns Clamp with all 4 odd strikes and wins on tick 27 at 8/84 HP", () => {
      const east = play(EAST_RING_TURNS);
      expect(east.playerClashes).toEqual([]);
      expect(east.final.outcome).toBe("victory");
      expect(east.ticks).toBe(27);
      expect(east.final.player.hp).toBe(8);
      expect(east.final.enemy.hp).toBe(0);

      // Shifted-North vertical variant (Pulse → Straight Pipe → Res(2,2)) achieves the same odd-strike phase win:
      const shiftedNorth = play([
        [Res(2, 2), Pipe(1, 3)],
        [PIn(2, 1), POut(3, 3), Cannon(3, 1)],
        [Clamp(1, 1)],
      ]);
      expect(shiftedNorth.playerClashes).toEqual([]);
      expect(shiftedNorth.final.outcome).toBe("victory");
      expect(shiftedNorth.ticks).toBe(27);
      expect(shiftedNorth.final.player.hp).toBe(8);
      expect(shiftedNorth.final.enemy.hp).toBe(0);
    });

    it("WIN C (ACTIVE RIGHT-WING GUARD): Tuned P=2 Ring blocking t16 (12) + t22 (18) with its climbing orbs wins on tick 28 at 10/84 HP", () => {
      const r = play(HINT3_TURNS, MAINSPRING, HORIZON, {
        16: (s) => ensureSinkAt(s, 3, 2, "aegis_clamp"),
        17: (s) => place(ensureSinkAt(s, 3, 2, "rail_cannon"), Clamp(1, 2)),
        22: (s) => ensureSinkAt(s, 3, 2, "aegis_clamp"),
        23: (s) => place(ensureSinkAt(s, 3, 2, "rail_cannon"), Clamp(1, 2)),
      });
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(28);
      expect(r.final.player.hp).toBe(10);
      expect(r.final.enemy.hp).toBe(0);
    });

    it("LIVE RETUNE: starting mistuned (P=3 extra pipe), then removing the pipe and sliding Portal In down on Turn 3 or Turn 4 snaps into tune and wins on tick 26 at 6/84 HP", () => {
      for (const retuneTurn of [3, 4]) {
        const r = play(
          [
            [Res(2, 3), Pipe(2, 2)],
            [PIn(2, 1), POut(3, 4), Clamp(1, 2)],
            [Cannon(3, 2)],
          ],
          MAINSPRING,
          HORIZON,
          {
            [retuneTurn]: (s) => moveAt(removeAt(s, [2, 2]), [2, 1], [2, 2]),
          },
        );
        expect(r.playerClashes, `retune turn ${retuneTurn}`).toEqual([]);
        expect(r.final.outcome, `retune turn ${retuneTurn}`).toBe("victory");
        expect(r.ticks, `retune turn ${retuneTurn}`).toBe(26);
        expect(r.final.player.hp, `retune turn ${retuneTurn}`).toBe(6);
        expect(r.final.enemy.hp, `retune turn ${retuneTurn}`).toBe(0);
      }
    });

    it("ALLOWED CLEVER LIVE PLAY — LATE CORE CASH-OUT ON TUNED P=2 RING: swapping Portal In → Rail Cannon on Turn 25 fires the 24-orb straight from the core and wins on tick 26 at 6/84 HP", () => {
      const r = play(HINT3_TURNS, MAINSPRING, HORIZON, {
        25: (s) => moveAt(removeAt(s, [2, 2]), [3, 2], [2, 2]),
      });
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(26);
      expect(r.final.player.hp).toBe(6);
      expect(r.final.enemy.hp).toBe(0);
    });
  });
});
