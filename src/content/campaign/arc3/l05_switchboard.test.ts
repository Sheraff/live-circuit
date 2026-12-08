import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece } from "../../../engine/actions";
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
// Canonical machines on the 5×5 Switchboard (symmetric West & East bays)
// ---------------------------------------------------------------------------

/** Hint 3 / intended 2-turn West-staggered build: West core staggered by Straight Pipe, East core direct. */
const WEST_STAGGER_TURNS: Placement[][] = [
  [POut(2, 2), Cross(2, 1), Clamp(3, 1, E)],
  [Pipe(0, 3), PIn(0, 2), PIn(4, 3)],
];
const WEST_STAGGER_FLAT: Placement[] = WEST_STAGGER_TURNS.flat();

/** Symmetric 2-turn East-staggered build: East core staggered by Straight Pipe, West core direct. */
const EAST_STAGGER_TURNS: Placement[][] = [
  [POut(2, 2), Cross(2, 1), Clamp(3, 1, E)],
  [PIn(0, 3), Pipe(4, 3), PIn(4, 2)],
];
const EAST_STAGGER_FLAT: Placement[] = EAST_STAGGER_TURNS.flat();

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

interface CrossoverSnapshot {
  tick: number;
  x: number;
  y: number;
  laneA: number | null;
  laneB: number | null;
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
  crossoverSnapshots: CrossoverSnapshot[];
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
    crossoverSnapshots: [],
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
    for (const piece of state.player.board.pieces) {
      if (piece.defId === "crossover_bridge") {
        log.crossoverSnapshots.push({
          tick,
          x: piece.x,
          y: piece.y,
          laneA: piece.cellStates[0].orb?.value ?? null,
          laneB: piece.cellStates[0].secondaryOrb?.value ?? null,
        });
      }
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
  it("is tagged as the fifth Arc 3 level: an intro on a 5×5 board with 18 HP and 3 progressive hints", () => {
    expect(SWITCHBOARD.id).toBe("arc3-05-switchboard");
    expect(SWITCHBOARD.name).toBe("Switchboard");
    expect(SWITCHBOARD.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(SWITCHBOARD.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
    expect(SWITCHBOARD.difficulty).toBe(2);
    expect(SWITCHBOARD.arcId).toBe("arc-3");
    expect(SWITCHBOARD.levelIndex).toBe(5);
    expect(SWITCHBOARD.levelKind).toBe("intro");
    expect([SWITCHBOARD.boardWidth, SWITCHBOARD.boardHeight]).toEqual([5, 5]);
    expect([SWITCHBOARD.playerMaxHp, SWITCHBOARD.enemyMaxHp, SWITCHBOARD.playerMaxMana]).toEqual([18, 11, 4]);
    expect(SWITCHBOARD.scriptedEvents).toEqual([]);
    expect(SWITCHBOARD.hints).toHaveLength(3);
    for (const hint of SWITCHBOARD.hints ?? []) expect(hint.length).toBeGreaterThan(40);
    for (const text of [...(SWITCHBOARD.hints ?? []), SWITCHBOARD.description]) {
      expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text).not.toMatch(/\b(col|column|row)\s*\d+/i);
      expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
      expect(text).not.toMatch(/\b[NSEW]\s*(?:→|->|&)\s*[NSEW]\b/);
      expect(text).not.toMatch(/\b(time\s*spine|Tab)\b/i);
    }
  });

  describe("legality, spacious 5-pylon topology & Bin hygiene", () => {
    it("uses a crisp 5-pylon V-chevron bulkhead (16 open cells, both (0,2) & (4,2) open) that cleanly disconnects both Pulse Cores from locked Rail Cannon (2,0)", () => {
      const s = freshState();
      const pylons = SWITCHBOARD.playerBlockedCells ?? [];
      expect(pylons).toHaveLength(5);
      expect(pylons.length).toBeLessThanOrEqual(7);

      const pylonSet = new Set(pylons.map((c) => `${c.x},${c.y}`));
      // Both symmetric stagger cells (0,2) and (4,2) are open — no pegboard bias!
      expect(pylonSet.has("0,2")).toBe(false);
      expect(pylonSet.has("4,2")).toBe(false);
      // Spacious board: 25 - 5 pylons - 4 locked starters = 16 open buildable cells.
      const totalOpen = SWITCHBOARD.boardWidth * SWITCHBOARD.boardHeight - pylons.length - SWITCHBOARD.playerStarterPieces.length;
      expect(totalOpen).toBe(16);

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

      // Graph-disconnection invariant: BFS from BOTH Pulse Core output cells ((0,3) and (4,3))
      // across all non-pylon, non-starter cells cannot reach Rail Cannon (2,0) or its trunk ((2,1), (2,2)).
      const impassable = new Set([
        ...pylonSet,
        ...SWITCHBOARD.playerStarterPieces.map((p) => `${p.x},${p.y}`),
      ]);
      const reachable = new Set<string>();
      const queue: Array<[number, number]> = [
        [0, 3],
        [4, 3],
      ];
      for (const [x, y] of queue) reachable.add(`${x},${y}`);
      while (queue.length > 0) {
        const [cx, cy] = queue.shift()!;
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
            !impassable.has(k) &&
            !reachable.has(k)
          ) {
            reachable.add(k);
            queue.push([nx, ny]);
          }
        }
      }
      // Both stagger slots are reachable in the lower bay, while the entire upper Cannon chamber is sealed off.
      expect(reachable.has("0,2")).toBe(true);
      expect(reachable.has("4,2")).toBe(true);
      expect(reachable.has("2,2")).toBe(false);
      expect(reachable.has("2,1")).toBe(false);
      expect(reachable.has("3,1")).toBe(false);
      expect(reachable.has("2,0")).toBe(false);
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
      // Two 3-hits land on each Heavy beat (ticks 5, 8, 11) = 6 damage per beat → 18 lethal on tick 11.
      const byTick = new Map<number, { raw: number; hpLoss: number }>();
      for (const h of passive.rivalHits) {
        const cur = byTick.get(h.tick) ?? { raw: 0, hpLoss: 0 };
        byTick.set(h.tick, { raw: cur.raw + h.raw, hpLoss: cur.hpLoss + h.hpLoss });
      }
      expect([...byTick.entries()]).toEqual([
        [5, { raw: 6, hpLoss: 6 }],
        [8, { raw: 6, hpLoss: 6 }],
        [11, { raw: 6, hpLoss: 6 }],
      ]);
      expectDefeat(passive, 11, 11);
    });
  });

  describe("static ablations (Portal Funnel + Stagger + Crossover are all mandatory)", () => {
    it("PASSIVE LOSS: doing nothing dies on tick 11 with The Operator untouched at 11 HP", () => {
      const r = play([]);
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 11, 11);
    });

    it("ZERO-PORTAL STATIC ABLATION: without Portal Out, neither Pulse Core can cross the 5-pylon V-chevron to reach Rail Cannon (2,0) → 0 damage forever, dies on tick 20", () => {
      for (const build of [
        [Pipe(2, 1, E), Clamp(3, 1, E)],
        [Cross(2, 1), Clamp(3, 1, E)],
        [Cross(2, 1), Clamp(3, 1, E), Pipe(0, 3)],
        [Cross(2, 1), Clamp(3, 1, E), Pipe(4, 3)],
      ]) {
        const r = play(build);
        expect(r.playerHits).toEqual([]);
        expectDefeat(r, 20, 11);
      }
    });

    it("UNSTAGGERED 2× PORTAL IN ABLATION: equal-distance Portal Ins visibly clash (orb_clash) at Portal Out and lose", () => {
      const r = play(NAIVE_EQUAL_PHASE);
      const warpTicks = [3, 5, 7, 9, 11, 13, 15, 17, 19];
      expect(r.playerClashes).toEqual(
        warpTicks.map((tick) => ({ tick, x: 2, y: 2, cancelledValues: [2, 2] })),
      );
      expect(r.playerWarps.filter((w) => w.tick === 3)).toEqual([
        { tick: 3, value: 2, fromX: 0, fromY: 3, toX: 2, toY: 2 },
        { tick: 3, value: 2, fromX: 4, fromY: 3, toX: 2, toY: 2 },
      ]);
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 20, 11);
    });

    it("SINGLE-CORE FUNNEL ABLATION (no multiplexing): warping only ONE core (West or East, direct or staggered) falls 3 HP short and dies on tick 20", () => {
      for (const [label, build] of [
        ["East direct only", [POut(2, 2), Cross(2, 1), Clamp(3, 1, E), PIn(4, 3)]],
        ["West direct only", [POut(2, 2), Cross(2, 1), Clamp(3, 1, E), PIn(0, 3)]],
        ["West staggered only", [POut(2, 2), Cross(2, 1), Clamp(3, 1, E), Pipe(0, 3), PIn(0, 2)]],
        ["East staggered only", [POut(2, 2), Cross(2, 1), Clamp(3, 1, E), Pipe(4, 3), PIn(4, 2)]],
      ] as const) {
        const r = play([...build]);
        expect(r.playerClashes, label).toEqual([]);
        expect(r.playerHits.length, label).toBe(8);
        expectDefeat(r, 20, 3);
      }
    });

    it("NO-SHIELD / ZERO-CROSSOVER (Portal Out directly at (2,1) beneath Rail Cannon, West or East staggered): dies on tick 11 with rival at 3 HP", () => {
      for (const build of [
        [POut(2, 1), Pipe(0, 3), PIn(0, 2), PIn(4, 3)],
        [POut(2, 1), PIn(0, 3), Pipe(4, 3), PIn(4, 2)],
      ]) {
        const r = play(build);
        expect(r.playerShields).toEqual([]);
        expect(r.playerHits).toEqual(
          [4, 5, 6, 7, 8, 9, 10, 11].map((tick) => ({ tick, raw: 2, blocked: 1, hpLoss: 1 })),
        );
        expectDefeat(r, 11, 3);
      }
    });

    it("UNCROSSED PIPE AT (2,1) (North or East): spills the blocked lane (port_mismatch) and loses", () => {
      const north = play([POut(2, 2), Pipe(2, 1, N), PIn(4, 3)]);
      expect(north.playerSpills.some((s) => s.fromX === 1 && s.fromY === 1 && s.reason === "port_mismatch")).toBe(true);
      expect(north.playerShields).toEqual([]);
      expectDefeat(north, 11, 7);

      const east = play([POut(2, 2), Pipe(2, 1, E), Clamp(3, 1, E), PIn(4, 3)]);
      expect(east.playerSpills.some((s) => s.fromX === 2 && s.fromY === 2 && s.reason === "port_mismatch")).toBe(true);
      expect(east.playerHits).toEqual([]);
      expectDefeat(east, 20, 11);
    });

    it("HEAVY-WARP DIVERSION (warping HVY→ through Crossover into Portal Out instead of shielding): loses Heavy shield and dies on tick 11 or 14", () => {
      const hvyOnly = play([POut(2, 2), Cross(2, 1), PIn(3, 1, E)]);
      expect(hvyOnly.playerShields).toEqual([]);
      expectDefeat(hvyOnly, 11, 7);

      const hvyPlusStaggeredPulseAndClamp = play([
        POut(2, 2),
        Cross(2, 1),
        PIn(3, 1, E),
        Pipe(4, 3),
        PIn(4, 2),
        Clamp(0, 3, N),
      ]);
      // Heavy warps on ticks 5, 8, 11, 14; staggered PLS2 warps on ticks 4, 6, 8, 10, 12, 14 → clashes on 8 & 14!
      expect(hvyPlusStaggeredPulseAndClamp.playerClashes).toContainEqual({
        tick: 8,
        x: 2,
        y: 2,
        cancelledValues: [2, 3],
      });
      expectDefeat(hvyPlusStaggeredPulseAndClamp, 14, 3);
    });

    it("ZERO-CROSSOVER EXHAUSTIVE STATIC ABLATION: zero static builds omitting crossover_bridge can win (covering both West and East bays)", () => {
      const candidates: Array<{ label: string; pieces: Placement[] }> = [
        // Portal Out directly at (2,1) under locked Rail Cannon (cuts off HVY→).
        { label: "pout-21-both-d1-clash", pieces: [POut(2, 1), PIn(0, 3), PIn(4, 3)] },
        { label: "pout-21-west-stagger-no-shd", pieces: [POut(2, 1), Pipe(0, 3), PIn(0, 2), PIn(4, 3)] },
        { label: "pout-21-east-stagger-no-shd", pieces: [POut(2, 1), PIn(0, 3), Pipe(4, 3), PIn(4, 2)] },
        { label: "pout-21-E-only-W-clamp-d1", pieces: [POut(2, 1), PIn(4, 3), Clamp(0, 3, N)] },
        { label: "pout-21-E-only-W-clamp-d2", pieces: [POut(2, 1), PIn(4, 3), Pipe(0, 3), Clamp(0, 2, N)] },
        { label: "pout-21-E-stagger-W-clamp-d1", pieces: [POut(2, 1), Pipe(4, 3), PIn(4, 2), Clamp(0, 3, N)] },
        { label: "pout-21-W-only-E-clamp-d1", pieces: [POut(2, 1), PIn(0, 3), Clamp(4, 3, N)] },
        { label: "pout-21-W-only-E-clamp-d2", pieces: [POut(2, 1), PIn(0, 3), Pipe(4, 3), Clamp(4, 2, N)] },
        { label: "pout-21-W-stagger-E-clamp-d1", pieces: [POut(2, 1), Pipe(0, 3), PIn(0, 2), Clamp(4, 3, N)] },
        // Portal Out at (2,2) + Straight Pipe at (2,1) (North or East).
        { label: "pipe-21-N-E-only", pieces: [POut(2, 2), Pipe(2, 1, N), PIn(4, 3)] },
        { label: "pipe-21-N-W-only", pieces: [POut(2, 2), Pipe(2, 1, N), PIn(0, 3)] },
        { label: "pipe-21-N-E-only-W-clamp", pieces: [POut(2, 2), Pipe(2, 1, N), PIn(4, 3), Clamp(0, 3, N)] },
        { label: "pipe-21-N-W-only-E-clamp", pieces: [POut(2, 2), Pipe(2, 1, N), PIn(0, 3), Clamp(4, 3, N)] },
        { label: "pipe-21-N-both-clash", pieces: [POut(2, 2), Pipe(2, 1, N), PIn(0, 3), PIn(4, 3)] },
        { label: "pipe-21-E-shd-E-only", pieces: [POut(2, 2), Pipe(2, 1, E), Clamp(3, 1, E), PIn(4, 3)] },
        // Direct HVY→ Clamp at (2,1) or pure shield without portals.
        { label: "clamp-21-hvy-only", pieces: [Clamp(2, 1, E)] },
        { label: "pure-hvy-shd", pieces: [Pipe(2, 1, E), Clamp(3, 1, E)] },
      ];
      for (const c of candidates) {
        const r = play(c.pieces);
        expect(r.final.outcome, c.label).not.toBe("victory");
      }
    });

    it("STRICT SINGLE-CARD DELETIONS: dropping any single card from the 6-card WEST_STAGGER_FLAT build loses cleanly", () => {
      for (let i = 0; i < WEST_STAGGER_FLAT.length; i++) {
        const ablated = WEST_STAGGER_FLAT.filter((_, idx) => idx !== i);
        const r = play(ablated);
        expect(r.final.outcome, `Deleting ${WEST_STAGGER_FLAT[i].defId} must lose`).toBe("defeat");
      }
    });

    it("MANDATORY D18 BIN-DUMP TEST: plausibly placing ALL 6 Bin cards without warp staggering or Crossover loses cleanly", () => {
      const sortedBin = [...SWITCHBOARD.playerTrayDefIds].sort();
      const assertAll = (build: Placement[]) => expect(build.map((p) => p.defId).sort()).toEqual(sortedBin);

      // Dump A: both Portal Ins at equal distance (clashing on Portal Out!), Straight Pipe wasted above Clamp.
      const dumpA = [POut(2, 2), Cross(2, 1), Clamp(3, 1, E), PIn(0, 3), PIn(4, 3), Pipe(3, 0, N)];
      assertAll(dumpA);
      expect(play(dumpA).final.outcome).toBe("defeat");

      // Dump B: Portal Out directly under Rail Cannon (2,1), Crossover parked off-lane, Clamp on left core, both warps unstaggered.
      const dumpB = [POut(2, 1), PIn(0, 3), PIn(4, 3), Pipe(4, 2), Clamp(3, 1, E), Cross(0, 2)];
      assertAll(dumpB);
      expect(play(dumpB).final.outcome).toBe("defeat");
    });
  });

  describe("winning lines (both West- and East-staggered 2→1 Portal funnel + Crossover)", () => {
    it("WEST-STAGGERED BUILD: wins on tick 15 at 6/18 HP (33%) with 0 portal clashes and simultaneous Crossover laneA+laneB occupancy on 4 ticks", () => {
      const r = play(WEST_STAGGER_TURNS);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBeGreaterThanOrEqual(12);
      expect(r.ticks).toBeLessThanOrEqual(20);
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 6, 0]);
      expect(r.final.player.hp / SWITCHBOARD.playerMaxHp).toBeGreaterThanOrEqual(1 / 3);
      expect(r.builtOnTurn).toBe(2);

      // Zero clashes and zero spills across the entire fight.
      expect(r.playerClashes).toEqual([]);
      expect(r.playerSpills).toEqual([]);

      // Portal funnel engine state: BOTH portal_in entrances ((4,3) and (0,2)) warp staggered orbs into (2,2).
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

      // Crossover engine state: BOTH cellStates[0].orb (lane A: S→N, 2-orb) AND cellStates[0].secondaryOrb
      // (lane B: W→E, 3-orb) hold live orbs simultaneously on ≥ 3 ticks (ticks 4, 7, 10, 13)!
      const dualLaneTicks = r.crossoverSnapshots.filter((s) => s.laneA !== null && s.laneB !== null);
      expect(dualLaneTicks.length).toBeGreaterThanOrEqual(3);
      expect(dualLaneTicks).toEqual([
        { tick: 4, x: 2, y: 1, laneA: 2, laneB: 3 },
        { tick: 7, x: 2, y: 1, laneA: 2, laneB: 3 },
        { tick: 10, x: 2, y: 1, laneA: 2, laneB: 3 },
        { tick: 13, x: 2, y: 1, laneA: 2, laneB: 3 },
      ]);

      // Every-tick shots from tick 5 through tick 15 (11 shots × 1 net through ⛨ 1 = 11 damage).
      expect(r.playerHits).toEqual(
        [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((tick) => ({ tick, raw: 2, blocked: 1, hpLoss: 1 })),
      );
      // Heavy shield lands on every rival 3 + 3 = 6 volley tick (5, 8, 11, 14), blocking 3 of 6 (12 total hpLoss → 6/18 HP).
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

    it("EAST-STAGGERED BUILD: symmetric mirror (Pipe(4,3)→PIn(4,2) + PIn(0,3)) ALSO wins on tick 15 at 6/18 HP (33%) with 0 clashes and 4 simultaneous Crossover ticks", () => {
      const r = play(EAST_STAGGER_TURNS);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 6, 0]);
      expect(r.final.player.hp / SWITCHBOARD.playerMaxHp).toBeGreaterThanOrEqual(1 / 3);
      expect(r.builtOnTurn).toBe(2);
      expect(r.playerClashes).toEqual([]);
      expect(r.playerSpills).toEqual([]);

      // Portal funnel engine state: BOTH portal_in entrances ((0,3) and (4,2)) warp staggered orbs into (2,2).
      expect(r.playerWarps).toEqual([
        { tick: 3, value: 2, fromX: 0, fromY: 3, toX: 2, toY: 2 },
        { tick: 4, value: 2, fromX: 4, fromY: 2, toX: 2, toY: 2 },
        { tick: 5, value: 2, fromX: 0, fromY: 3, toX: 2, toY: 2 },
        { tick: 6, value: 2, fromX: 4, fromY: 2, toX: 2, toY: 2 },
        { tick: 7, value: 2, fromX: 0, fromY: 3, toX: 2, toY: 2 },
        { tick: 8, value: 2, fromX: 4, fromY: 2, toX: 2, toY: 2 },
        { tick: 9, value: 2, fromX: 0, fromY: 3, toX: 2, toY: 2 },
        { tick: 10, value: 2, fromX: 4, fromY: 2, toX: 2, toY: 2 },
        { tick: 11, value: 2, fromX: 0, fromY: 3, toX: 2, toY: 2 },
        { tick: 12, value: 2, fromX: 4, fromY: 2, toX: 2, toY: 2 },
        { tick: 13, value: 2, fromX: 0, fromY: 3, toX: 2, toY: 2 },
        { tick: 14, value: 2, fromX: 4, fromY: 2, toX: 2, toY: 2 },
        { tick: 15, value: 2, fromX: 0, fromY: 3, toX: 2, toY: 2 },
      ]);

      // Crossover engine state: BOTH cellStates[0].orb AND cellStates[0].secondaryOrb live on 4 ticks (≥ 3)!
      const dualLaneTicks = r.crossoverSnapshots.filter((s) => s.laneA !== null && s.laneB !== null);
      expect(dualLaneTicks).toEqual([
        { tick: 4, x: 2, y: 1, laneA: 2, laneB: 3 },
        { tick: 7, x: 2, y: 1, laneA: 2, laneB: 3 },
        { tick: 10, x: 2, y: 1, laneA: 2, laneB: 3 },
        { tick: 13, x: 2, y: 1, laneA: 2, laneB: 3 },
      ]);
      expect(r.playerHits).toEqual(
        [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((tick) => ({ tick, raw: 2, blocked: 1, hpLoss: 1 })),
      );
      expect(r.playerShields).toEqual([5, 8, 11, 14].map((tick) => ({ tick, value: 3 })));
    });

    it("alternate Crossover orientation (rot 1, flip=true: laneA W→E, laneB S→N) also wins on tick 15 at 6/18 HP", () => {
      const r = play([
        [POut(2, 2), Cross(2, 1, E, true), Clamp(3, 1, E)],
        [PIn(0, 3), Pipe(4, 3), PIn(4, 2)],
      ]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 6, 0]);
      const dualLaneTicks = r.crossoverSnapshots.filter((s) => s.laneA !== null && s.laneB !== null);
      expect(dualLaneTicks).toEqual([
        { tick: 4, x: 2, y: 1, laneA: 3, laneB: 2 },
        { tick: 7, x: 2, y: 1, laneA: 3, laneB: 2 },
        { tick: 10, x: 2, y: 1, laneA: 3, laneB: 2 },
        { tick: 13, x: 2, y: 1, laneA: 3, laneB: 2 },
      ]);
    });

    it.each([
      ["West stagger — trunk + shield first (Hint 3, 2 turns)", WEST_STAGGER_TURNS, 15, 6],
      ["East stagger — trunk + shield first (2 turns)", EAST_STAGGER_TURNS, 15, 6],
      [
        "West stagger — portals first, shield on turn 2",
        [
          [Pipe(0, 3), PIn(0, 2), PIn(4, 3), POut(2, 2)],
          [Cross(2, 1), Clamp(3, 1, E)],
        ],
        15,
        6,
      ],
      [
        "East stagger — portals first, shield on turn 2",
        [
          [PIn(0, 3), Pipe(4, 3), PIn(4, 2), POut(2, 2)],
          [Cross(2, 1), Clamp(3, 1, E)],
        ],
        15,
        6,
      ],
      [
        "relaxed 3-turn build (all pieces down before tick 3)",
        [
          [POut(2, 2), Cross(2, 1)],
          [Clamp(3, 1, E), Pipe(0, 3)],
          [PIn(0, 2), PIn(4, 3)],
        ],
        15,
        6,
      ],
      [
        "even 1 turn late on Turn 4 (still wins inside 12–20t at 6/18 HP!)",
        [
          [POut(2, 2), Cross(2, 1)],
          [Clamp(3, 1, E)],
          [Pipe(4, 3), PIn(4, 2)],
          [PIn(0, 3)],
        ],
        16,
        6,
      ],
    ] as const)("wins cleanly across natural build orders (%s)", (_label, turns, expectedTick, expectedHp) => {
      const r = play(turns.map((t) => [...t]));
      expect(r.playerClashes).toEqual([]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([expectedTick, expectedHp, 0]);
    });

    it("first-fit flat queues (both West- and East-staggered) win on tick 15 at 6/18 HP", () => {
      for (const flat of [WEST_STAGGER_FLAT, EAST_STAGGER_FLAT]) {
        const r = play(flat);
        expect(r.playerClashes).toEqual([]);
        expect(r.final.outcome).toBe("victory");
        expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 6, 0]);
      }
    });

    it("Hint 3, played literally turn by turn (either West-staggered or East-staggered), wins on tick 15 at 6/18 HP", () => {
      for (const turn2 of [
        [Pipe(0, 3), PIn(0, 2), PIn(4, 3)],
        [Pipe(4, 3), PIn(4, 2), PIn(0, 3)],
      ]) {
        let s = freshState();
        // Turn 1 (4 mana): Portal Out (2,2), Crossover (2,1), Aegis Clamp (3,1) rot E.
        s = place(s, POut(2, 2));
        s = place(s, Cross(2, 1));
        s = place(s, Clamp(3, 1, E));
        expect(s.player.mana).toBe(0);
        s = stepTick(s, PIECE_DEFS, SWITCHBOARD).nextState;

        // Turn 2 (3 of 4 mana): Straight Pipe above either core, Portal In above it, second Portal In above the other core.
        for (const p of turn2) s = place(s, p);
        expect(s.player.mana).toBe(1);

        let ticks = 1;
        while (s.outcome === "ongoing" && ticks < HORIZON) {
          s = stepTick(s, PIECE_DEFS, SWITCHBOARD).nextState;
          ticks++;
        }
        expect(s.outcome).toBe("victory");
        expect(ticks).toBe(15);
        expect([s.player.hp, s.enemy.hp]).toEqual([6, 0]);
      }
    });
  });
});
