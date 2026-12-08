import { describe, expect, it } from "vitest";
import { canFlipPiece, flipPiece, placePiece } from "../../../engine/actions";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { FLYWHEEL, FLYWHEEL_SPIKE_TURN } from "./l08_flywheel";

/** Long enough for every slow defeat (a clamp-shielded player dies on tick 85). */
const HORIZON = 120;
const BARRIER = 34;
const SPIKE = 252;
const RIVAL_VALVE = "l08-sp-ring-valve";

type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;
/** `[defId, x, y, rotation, flipped?]` — one Bin piece dropped on the player board. */
type Spot = [defId: string, x: number, y: number, rotation: Rotation, flipped?: boolean];
/** Placements per action phase: `build[i]` is dropped on turn `i + 1`. */
type Build = Spot[][];

// ---------------------------------------------------------------------------
// Verified player machines (all built lossless from the primed orb with 6 mana a turn).
// ---------------------------------------------------------------------------

/**
 * WIN A — gentle 8-tick 1-Combiner Shuttle loop. Track B (skim 1 → 2) vents cleanly; only
 * track A recirculates through the Combiner. Valve (1,4): N → E (into the Combiner); F → N → W.
 */
const ONE_COMBINER: Build = [
  [
    ["combiner", 2, 4, 0, true], // in S (core) & W (ring) → N
    ["skim_pipe", 2, 3, 0], // main N → track A, skim E
    ["elbow_pipe", 3, 3, 1, true], // W → N into track B
  ],
  [
    ["shuttle_doubler", 2, 2, 0], // track A (2,2), track B (3,2)
    ["elbow_pipe", 2, 1, 0, true], // S → W
  ],
  [
    ["elbow_pipe", 1, 1, 3, true], // E → S
    ["straight_pipe", 1, 2, 2],
    ["straight_pipe", 1, 3, 2],
    ["elbow_pipe", 1, 4, 2, true], // THE VALVE: N → E
    ["rail_cannon", 0, 4, 3], // takes from the East
  ],
];
const ONE_VALVE: [number, number] = [1, 4];

/**
 * WIN B — full 10-tick 2-Combiner Skim-Shuttle loop: both tracks merge at Combiner 2, nothing leaks
 * (v → 2v + 4). Valve (4,4): N → W (into the return pipe); F → N → E into the cannon (5,4).
 */
const TWO_COMBINER_10: Build = [
  [
    ["combiner", 2, 4, 0], // in S (core) & E (ring) → N
    ["skim_pipe", 2, 3, 0],
    ["elbow_pipe", 3, 3, 1, true],
  ],
  [
    ["shuttle_doubler", 2, 2, 0],
    ["elbow_pipe", 2, 1, 0], // track A: S → E
    ["combiner", 3, 1, 1], // in W (track A) & S (track B) → E
  ],
  [
    ["elbow_pipe", 4, 1, 1], // W → S
    ["straight_pipe", 4, 2, 2],
    ["straight_pipe", 4, 3, 2],
    ["elbow_pipe", 4, 4, 2], // THE VALVE: N → W
    ["straight_pipe", 3, 4, 3], // E → W into Combiner 1
  ],
  [["rail_cannon", 5, 4, 1]], // takes from the West
];
const TEN_VALVE: [number, number] = [4, 4];

/** WIN B′ — the 12-tick variant: Combiner 2 fires North, the ring wraps around the top-right. */
const TWO_COMBINER_12: Build = [
  [
    ["combiner", 2, 4, 0],
    ["skim_pipe", 2, 3, 0],
    ["elbow_pipe", 3, 3, 1, true],
  ],
  [
    ["shuttle_doubler", 2, 2, 0],
    ["elbow_pipe", 2, 1, 0],
    ["combiner", 3, 1, 0, true], // in S (track B) & W (track A) → N
  ],
  [
    ["elbow_pipe", 3, 0, 0], // THE VALVE: S → E; F → S → W into the cannon (2,0)
    ["elbow_pipe", 4, 0, 1],
    ["straight_pipe", 4, 1, 2],
    ["straight_pipe", 4, 2, 2],
    ["straight_pipe", 4, 3, 2],
    ["elbow_pipe", 4, 4, 2],
  ],
  [
    ["straight_pipe", 3, 4, 3],
    ["rail_cannon", 2, 0, 3],
  ],
];
const TWELVE_VALVE: [number, number] = [3, 0];

/** WIN C — Prototype-style Alternator-Shuttle ring, valve moved to the top elbow (S → W; F → S → E). */
const ALTERNATOR_RING: Build = [
  [
    ["combiner", 2, 4, 0, true],
    ["alternator_gate", 2, 3, 0],
    ["elbow_pipe", 3, 3, 1, true],
  ],
  [
    ["shuttle_doubler", 2, 2, 0],
    ["elbow_pipe", 3, 1, 0, true],
    ["combiner", 2, 1, 0],
  ],
  [
    ["elbow_pipe", 2, 0, 0, true], // THE VALVE
    ["elbow_pipe", 1, 0, 3, true],
    ["straight_pipe", 1, 1, 2],
    ["straight_pipe", 1, 2, 2],
    ["straight_pipe", 1, 3, 2],
  ],
  [
    ["elbow_pipe", 1, 4, 2, true],
    ["rail_cannon", 3, 0, 1],
  ],
];
const ALT_VALVE: [number, number] = [2, 0];

/** Non-loop straight line: Pulse → Alternator → Shuttle 2× → Rail Cannon (A). */
const STRAIGHT_LINE: Build = [
  [
    ["alternator_gate", 2, 4, 0],
    ["shuttle_doubler", 2, 3, 0],
    ["elbow_pipe", 3, 4, 1, true],
  ],
  [["rail_cannon", 2, 2, 0]],
];

/**
 * D18 Bin-dump: plausibly connects ALL 15 Bin cards into one sprawling, non-compounding factory
 * (Alternator splits into a Skim→Shuttle→Combiner branch and a side pipe, both merging at Combiner 2
 * into the Rail Cannon). Every single Bin card is placed on the board, and it still loses.
 */
const BIN_DUMP: Build = [
  [
    ["alternator_gate", 2, 4, 0], // in S → N, E
    ["skim_pipe", 2, 3, 0, true], // in S → N, W
    ["elbow_pipe", 1, 3, 3], // E → N into track A
    ["straight_pipe", 3, 4, 1], // W → E
  ],
  [
    ["shuttle_doubler", 1, 2, 0], // track A (1,2), track B (2,2)
    ["elbow_pipe", 1, 1, 0], // S → E
    ["combiner", 2, 1, 1], // in W & S → E
  ],
  [
    ["straight_pipe", 3, 1, 1], // W → E
    ["straight_pipe", 4, 1, 1], // W → E
    ["elbow_pipe", 5, 1, 1], // W → S
    ["straight_pipe", 5, 2, 2], // N → S
    ["elbow_pipe", 5, 3, 2], // N → W
    ["elbow_pipe", 4, 4, 1, true], // W → N
  ],
  [
    ["combiner", 4, 3, 0], // in S & E → N
    ["rail_cannon", 4, 2, 0], // in S
  ],
];

/** Remove a single spot `(x, y)` from a build, preserving turn buckets. */
function withoutSpot(build: Build, x: number, y: number): Build {
  return build.map((turnSpots) => turnSpots.filter(([, sx, sy]) => !(sx === x && sy === y)));
}

// ---------------------------------------------------------------------------
// Harness — real `stepTick` + legal player actions only.
// ---------------------------------------------------------------------------

function freshState(): CombatState {
  return createCombatState(FLYWHEEL, PIECE_DEFS);
}

function place(s: CombatState, [defId, x, y, rotation, flipped]: Spot): CombatState {
  const item = s.tray.find((t) => t.defId === defId);
  if (!item) throw new Error(`No ${defId} left in the Bin (turn ${s.turn})`);
  const res = placePiece(s, PIECE_DEFS, item.trayId, x, y, rotation, Boolean(flipped));
  if (!res.ok) throw new Error(`place ${defId} @(${x},${y}) refused on turn ${s.turn}: ${res.reason}`);
  return res.state;
}

function pieceAt(s: CombatState, x: number, y: number) {
  const piece = s.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece at (${x},${y})`);
  return piece;
}

/** Press F on the hovered valve (1M on an untouched piece). */
function flipValve(s: CombatState, [x, y]: [number, number]): CombatState {
  const res = flipPiece(s, PIECE_DEFS, pieceAt(s, x, y).instanceId);
  if (!res.ok) throw new Error(`F refused on turn ${s.turn}: ${res.reason}`);
  return res.state;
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
  playerHits: Hit[];
  rivalHits: Hit[];
  playerClashes: number[];
  playerSpills: number[];
  /** Total rival shield raised per tick. */
  rivalShield: Map<number, number>;
  /** `tick:value` of every Combiner merge on the player board. */
  playerMerges: string[];
  /** Value resting in the player's valve during each action phase (after the build). */
  valveByTurn: Map<number, number>;
  scripts: Array<{ tick: number; event: ScriptEvent }>;
}

interface PlayOptions {
  build?: Build;
  /** Build starts on this turn (default 1). */
  buildFrom?: number;
  valve?: [number, number];
  flipTurns?: readonly number[];
}

function play({ build = [], buildFrom = 1, valve, flipTurns = [] }: PlayOptions = {}): RunLog {
  let state = freshState();
  const log: RunLog = {
    final: state,
    ticks: 0,
    playerHits: [],
    rivalHits: [],
    playerClashes: [],
    playerSpills: [],
    rivalShield: new Map(),
    playerMerges: [],
    valveByTurn: new Map(),
    scripts: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const turn = state.turn;
    for (const spot of build[turn - buildFrom] ?? []) state = place(state, spot);
    if (valve && state.player.board.pieces.some((p) => p.x === valve[0] && p.y === valve[1])) {
      const orb = pieceAt(state, valve[0], valve[1]).cellStates[0].orb;
      if (orb) log.valveByTurn.set(turn, orb.value);
    }
    if (valve && flipTurns.includes(turn)) state = flipValve(state, valve);
    const r = stepTick(state, PIECE_DEFS, FLYWHEEL);
    const t = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick: t, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "orb_clash" && e.side === "player") log.playerClashes.push(t);
      if (e.type === "orb_spill" && e.side === "player") log.playerSpills.push(t);
      if (e.type === "shield" && e.side === "enemy") log.rivalShield.set(t, (log.rivalShield.get(t) ?? 0) + e.value);
      if (e.type === "combine" && e.side === "player") log.playerMerges.push(`${t}:${e.outputValue}`);
      if (e.type === "script_event") log.scripts.push({ tick: t, event: e });
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

const advanceTo = (turn: number) => {
  let s = freshState();
  while (s.turn < turn) s = stepTick(s, PIECE_DEFS, FLYWHEEL).nextState;
  return s;
};

const damageDealt = (log: RunLog) => log.playerHits.reduce((sum, h) => sum + h.hpLoss, 0);

// ---------------------------------------------------------------------------

describe("Arc 2 · L8 Flywheel", () => {
  it("is tagged as the eighth Arc 2 level, an intro on an open M (6×6) board", () => {
    expect(FLYWHEEL.id).toBe("arc2-08-flywheel");
    expect(FLYWHEEL.name).toBe("Flywheel");
    expect(FLYWHEEL.arcId).toBe("arc-2");
    expect(FLYWHEEL.levelIndex).toBe(8);
    expect(FLYWHEEL.levelKind).toBe("intro");
    expect([FLYWHEEL.boardWidth, FLYWHEEL.boardHeight]).toEqual([6, 6]);
    expect([FLYWHEEL.playerMaxHp, FLYWHEEL.enemyMaxHp, FLYWHEEL.playerMaxMana]).toEqual([57, 90, 6]);
  });

  it("ships 3 plain landmark-only hints that teach the F valve (zero coordinates, compass words, or Time Spine)", () => {
    expect(FLYWHEEL.hints).toHaveLength(3);
    const [h1, h2, h3] = FLYWHEEL.hints!;
    expect(h1).toMatch(/Combiner/);
    expect(h1).toMatch(/2 → 6 → 14 → 30 → 62/);
    expect(h2).toMatch(/press F/);
    expect(h2).toMatch(/tick-41/);
    expect(h3).toMatch(/turn 43/);
    expect(h3).toMatch(/tick 49/);
    const prose = [FLYWHEEL.description, ...FLYWHEEL.hints!].join(" ");
    expect(prose).not.toMatch(/\(\d+,\s*\d+\)/);
    expect(prose).not.toMatch(/\b(north|south|east|west)/i);
    expect(prose).not.toMatch(/time spine|\bspine\b|\(tab\)/i);
  });

  describe("legality", () => {
    it("locks ONLY the primed Pulse Core: the ring is entirely the player's design", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(1);
      const [core] = s.player.board.pieces;
      expect(core).toMatchObject({ defId: "pulse_core", x: 2, y: 5, locked: true });
      expect(core.cellStates[0].orb?.value).toBe(2);
    });

    it("stocks the trimmed 15-card Bin with 2 Combiners, Skim, Shuttle 2×, Alternator, elbows, pipes and Rail Cannon — no Clamp, Arm, Base, Cryo or Splitter", () => {
      const bin = [...FLYWHEEL.playerTrayDefIds].sort();
      const count = (id: string) => bin.filter((d) => d === id).length;
      expect(bin).toHaveLength(15);
      expect(count("combiner")).toBe(2);
      expect(count("skim_pipe")).toBe(1);
      expect(count("shuttle_doubler")).toBe(1);
      expect(count("alternator_gate")).toBe(1);
      expect(count("elbow_pipe")).toBe(5);
      expect(count("straight_pipe")).toBe(4);
      expect(count("rail_cannon")).toBe(1);
      for (const banned of ["aegis_clamp", "overclock_arm", "flywheel_base", "cryo_rail", "splitter_wedge", "doubler", "echo_frame"]) {
        expect(bin, banned).not.toContain(banned);
      }
    });

    it("builds the rival strictly from real rivalTwin hardware (Combiner, Shuttle 2×, Skim, Elbow…)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = new Set(FLYWHEEL.enemyInitialPieces.map((p) => p.defId));
      for (const id of used) {
        expect(rivalIds.has(id), id).toBe(true);
        expect(PIECE_DEFS[id].owner).toBe("enemy");
      }
      for (const twin of ["enemy_combiner", "enemy_shuttle_doubler", "enemy_skim_pipe", "enemy_elbow"]) {
        expect(used.has(twin), twin).toBe(true);
      }
      expect(PIECE_DEFS.enemy_combiner.name).toBe(PIECE_DEFS.combiner.name);
      expect(PIECE_DEFS.enemy_shuttle_doubler.name).toBe(PIECE_DEFS.shuttle_doubler.name);
      for (const dishonest of ["enemy_multiplier", "enemy_core_doubler", "enemy_boost_cryo", "enemy_slow_emitter", "enemy_accumulator"]) {
        expect(used.has(dishonest), dishonest).toBe(false);
      }
    });

    it("every verified machine fits the Bin and builds within 6 mana a turn", () => {
      for (const build of [ONE_COMBINER, TWO_COMBINER_10, TWO_COMBINER_12, ALTERNATOR_RING, STRAIGHT_LINE]) {
        let s = freshState();
        for (const turnSpots of build) {
          for (const spot of turnSpots) s = place(s, spot);
          expect(s.player.mana).toBeGreaterThanOrEqual(0);
          s = stepTick(s, PIECE_DEFS, FLYWHEEL).nextState;
        }
      }
    });

    it("the valve flip is a legal 1M F on the loaded elbow", () => {
      let s = freshState();
      for (const turnSpots of ONE_COMBINER) {
        for (const spot of turnSpots) s = place(s, spot);
        s = stepTick(s, PIECE_DEFS, FLYWHEEL).nextState;
      }
      while (s.turn < 43) s = stepTick(s, PIECE_DEFS, FLYWHEEL).nextState;
      const valve = pieceAt(s, ...ONE_VALVE);
      expect(valve.cellStates[0].orb?.value).toBe(62);
      const check = canFlipPiece(s, PIECE_DEFS, valve.instanceId);
      expect(check.ok && check.cost).toBe(1);
      const flipped = flipValve(s, ONE_VALVE);
      expect(pieceAt(flipped, ...ONE_VALVE)).toMatchObject({ rotation: 2 });
      expect(pieceAt(flipped, ...ONE_VALVE).flipped).toBeUndefined();
      expect(pieceAt(flipped, ...ONE_VALVE).cellStates[0].orb?.value).toBe(62);
    });
  });

  describe("the Spinner", () => {
    it("holds a steady ⛨34 on EVERY tick from tick 1 (two Momentum lanes ping-ponging one Shuttle 2×)", () => {
      const r = play();
      for (let t = 1; t <= 56; t++) {
        if (t === FLYWHEEL_SPIKE_TURN) continue;
        expect(r.rivalShield.get(t), `tick ${t}`).toBe(BARRIER);
      }
    });

    it("pre-spins its own visible ring: a 12 in its valve elbow grows 28 → 60 → 124 → 252", () => {
      const s = freshState();
      const valve = s.enemy.board.pieces.find((p) => p.instanceId === RIVAL_VALVE)!;
      expect(valve.cellStates[0].orb?.value).toBe(12);
      const seen: number[] = [];
      for (const turn of [11, 21, 31, 41]) {
        const v = advanceTo(turn).enemy.board.pieces.find((p) => p.instanceId === RIVAL_VALVE)!;
        seen.push(v.cellStates[0].orb?.value ?? 0);
      }
      expect(seen).toEqual([28, 60, 124, 252]);
    });

    it("fires its scripted valve flip on the announced turn 41 and raises a one-tick ⛨286 spike, then flips back", () => {
      const r = play();
      expect(r.scripts.map((s) => [s.tick, s.event.turn])).toEqual([
        [FLYWHEEL_SPIKE_TURN - 1, FLYWHEEL_SPIKE_TURN],
        [FLYWHEEL_SPIKE_TURN, FLYWHEEL_SPIKE_TURN + 1],
      ]);
      expect(r.scripts[0].event.actions).toEqual([
        expect.objectContaining({ kind: "rotate", instanceId: RIVAL_VALVE, fromRotation: 2, toRotation: 2, toFlipped: true }),
      ]);
      expect(r.scripts[1].event.actions).toEqual([
        expect.objectContaining({ kind: "rotate", instanceId: RIVAL_VALVE, fromFlipped: true }),
      ]);
      expect(r.rivalShield.get(FLYWHEEL_SPIKE_TURN)).toBe(BARRIER + SPIKE);
      expect(r.rivalShield.get(FLYWHEEL_SPIKE_TURN + 1)).toBe(BARRIER);
      // The ring keeps spinning after the flip-back (its other trains never touched the barrier).
      const after = advanceTo(FLYWHEEL_SPIKE_TURN + 2).enemy.board.pieces.find((p) => p.instanceId === RIVAL_VALVE)!;
      expect(after.flipped).toBeUndefined();
    });

    it("forecasts the flip on the Time Spine (+3) from turn 38, and the ⛨286 spike from turn 38–39", () => {
      const s38 = advanceTo(FLYWHEEL_SPIKE_TURN - 3);
      const ahead = simulateAhead(s38, PIECE_DEFS, FLYWHEEL, 3);
      expect(ahead[2].events.some((e) => e.type === "script_event")).toBe(true);
      const s39 = advanceTo(FLYWHEEL_SPIKE_TURN - 2);
      const ahead39 = simulateAhead(s39, PIECE_DEFS, FLYWHEEL, 3);
      const spike = ahead39[2].events.filter((e) => e.type === "shield" && e.side === "enemy");
      expect(spike.reduce((sum, e) => sum + (e.type === "shield" ? e.value : 0), 0)).toBe(BARRIER + SPIKE);
    });

    it("chips gently: 3 dmg every 3 ticks — passive play loses on tick 57", () => {
      const r = play();
      expect(r.rivalHits.slice(0, 4).map((h) => [h.tick, h.raw])).toEqual([
        [3, 3],
        [6, 3],
        [9, 3],
        [12, 3],
      ]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(57);
      expect(r.final.enemy.hp).toBe(FLYWHEEL.enemyMaxHp);
    });
  });

  describe("Win A · gentle 8-tick 1-Combiner Shuttle loop + ONE F", () => {
    it("merges instead of clashing and grows 2 → 6 → 14 → 30 → 62 → 126 every 8 ticks", () => {
      const r = play({ build: ONE_COMBINER, valve: ONE_VALVE });
      expect(r.playerClashes).toEqual([]);
      // The Combiner sums the returning orb with each fresh 2 (laps 1–5 of train 1).
      for (const merge of ["9:4", "17:8", "25:16", "33:32", "41:64"]) expect(r.playerMerges).toContain(merge);
      // The valve shows each train's lap value on odd turns.
      expect([9, 17, 25, 33, 41, 49].map((t) => r.valveByTurn.get(t))).toEqual([2, 6, 14, 30, 62, 126]);
      expect([41, 43, 45, 47].map((t) => r.valveByTurn.get(t))).toEqual([62, 62, 62, 62]);
      // Unflipped, nothing ever hits the Spinner.
      expect(r.playerHits).toEqual([]);
    });

    it("F on turn 43: 62, 62, 62 then 126 cascade through ⛨34 — victory on tick 49", () => {
      const r = play({ build: ONE_COMBINER, valve: ONE_VALVE, flipTurns: [43] });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(49);
      expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
        [43, 62, 28],
        [45, 62, 28],
        [47, 62, 28],
        [49, 126, 6],
      ]);
      expect(r.final.player.hp).toBe(9);
      expect(r.playerClashes).toEqual([]);
    });

    it("patience pays: F on turn 45, 47 or 49 also wins on tick 49 (lap 5 = 126 → 92 lethal on its own)", () => {
      for (const turn of [45, 47, 49]) {
        const r = play({ build: ONE_COMBINER, valve: ONE_VALVE, flipTurns: [turn] });
        expect(r.final.outcome, `F on turn ${turn}`).toBe("victory");
        expect(r.ticks).toBe(49);
      }
      const oneShot = play({ build: ONE_COMBINER, valve: ONE_VALVE, flipTurns: [49] });
      expect(oneShot.playerHits.map((h) => [h.raw, h.hpLoss])).toEqual([[126, 90]]);
    });

    it("forgives a relaxed build: start on turn 3 and the ring still wins (F on the first 62 after the spike)", () => {
      const r = play({ build: ONE_COMBINER, buildFrom: 3, valve: ONE_VALVE });
      const firstBig = [...r.valveByTurn].find(([turn, v]) => v >= 62 && turn !== FLYWHEEL_SPIKE_TURN)!;
      const win = play({ build: ONE_COMBINER, buildFrom: 3, valve: ONE_VALVE, flipTurns: [firstBig[0]] });
      expect(win.final.outcome).toBe("victory");
      expect(win.ticks).toBeLessThanOrEqual(57);
    });
  });

  describe("Win B · full 2-Combiner Skim-Shuttle loop + ONE F", () => {
    it("10-tick ring: nothing leaks (4 → 12 → 28 → 60 → 124), F on turn 40 cascades 26 × 4 — victory on tick 46", () => {
      const spin = play({ build: TWO_COMBINER_10, valve: TEN_VALVE });
      expect(spin.playerClashes).toEqual([]);
      expect([10, 20, 30, 40, 50].map((t) => spin.valveByTurn.get(t))).toEqual([4, 12, 28, 60, 124]);
      expect([40, 42, 44, 46, 48].map((t) => spin.valveByTurn.get(t))).toEqual([60, 60, 60, 60, 60]);

      const r = play({ build: TWO_COMBINER_10, valve: TEN_VALVE, flipTurns: [40] });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(46);
      expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
        [40, 60, 26],
        [42, 60, 26],
        [44, 60, 26],
        [46, 60, 12],
      ]);
      expect(r.final.player.hp).toBe(12);
    });

    it("12-tick ring: 4 → 12 → 28 → 60 on six trains, F on turn 43 — victory on tick 49", () => {
      const spin = play({ build: TWO_COMBINER_12, valve: TWELVE_VALVE });
      expect(spin.playerClashes).toEqual([]);
      expect([7, 19, 31, 43, 55].map((t) => spin.valveByTurn.get(t))).toEqual([4, 12, 28, 60, 124]);

      const r = play({ build: TWO_COMBINER_12, valve: TWELVE_VALVE, flipTurns: [43] });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(49);
      expect(r.playerHits.map((h) => h.hpLoss)).toEqual([26, 26, 26, 12]);
      expect(r.final.player.hp).toBe(9);
    });
  });

  it("Win C · an Alternator-Shuttle ring (Prototype-style) also wins with one F: 88 + 120 — victory on tick 46", () => {
    const r = play({ build: ALTERNATOR_RING, valve: ALT_VALVE, flipTurns: [42] });
    expect(r.playerClashes).toEqual([]);
    expect(r.final.outcome).toBe("victory");
    expect(r.ticks).toBe(46);
    expect(r.playerHits.map((h) => [h.tick, h.raw])).toEqual([
      [42, 88],
      [46, 120],
    ]);
  });

  describe("anti-cheese", () => {
    it("a non-loop straight line (Alternator → Shuttle 2× → Rail Cannon, 4s) bounces off ⛨34 forever and loses", () => {
      const r = play({ build: STRAIGHT_LINE });
      expect(r.playerHits.length).toBeGreaterThan(10);
      for (const h of r.playerHits) expect(h).toMatchObject({ raw: 4, hpLoss: 0 });
      expect(r.final.outcome).toBe("defeat");
      expect(damageDealt(r)).toBe(0);
    });

    it("an early flip on lap 3 (30s) bounces and empties the ring — defeat", () => {
      const r = play({ build: ONE_COMBINER, valve: ONE_VALVE, flipTurns: [33] });
      expect(r.playerHits.slice(0, 4).map((h) => [h.raw, h.hpLoss])).toEqual([
        [30, 0],
        [30, 0],
        [30, 0],
        [30, 0],
      ]);
      expect(r.final.outcome).toBe("defeat");
      expect(damageDealt(r)).toBe(0);
    });

    it("flipping every turn never lets the ring spin up — defeat with 0 damage dealt", () => {
      const turns = Array.from({ length: HORIZON }, (_, i) => i + 4);
      const r = play({ build: ONE_COMBINER, valve: ONE_VALVE, flipTurns: turns });
      expect(r.final.outcome).toBe("defeat");
      expect(damageDealt(r)).toBe(0);
    });

    it("firing into the Spinner's forecast tick-41 spike wastes a 62: the Spinner survives on 6 HP — defeat", () => {
      const r = play({ build: ONE_COMBINER, valve: ONE_VALVE, flipTurns: [FLYWHEEL_SPIKE_TURN] });
      expect(r.playerHits.slice(0, 4).map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
        [41, 62, 0],
        [43, 62, 28],
        [45, 62, 28],
        [47, 62, 28],
      ]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBe(6);
    });

    it("D18 Bin-dump: plausibly wiring ALL 15 Bin cards into one connected non-loop factory still loses", () => {
      const r = play({ build: BIN_DUMP });
      expect(r.final.tray).toHaveLength(0);
      expect(r.playerHits.length).toBeGreaterThan(5);
      expect(damageDealt(r)).toBe(0);
      expect(r.final.outcome).toBe("defeat");
    });
  });

  describe("strict single-card deletion (every non-pipe Bin card earns its slot)", () => {
    const witnesses: Array<{
      label: string;
      defId: string;
      build: Build;
      valve: [number, number];
      flipTurn: number;
      deleteAt: [number, number];
    }> = [
      { label: "combiner #1 (Win A)", defId: "combiner", build: ONE_COMBINER, valve: ONE_VALVE, flipTurn: 43, deleteAt: [2, 4] },
      { label: "combiner #2 (Win B)", defId: "combiner", build: TWO_COMBINER_10, valve: TEN_VALVE, flipTurn: 40, deleteAt: [3, 1] },
      { label: "skim_pipe (Win A)", defId: "skim_pipe", build: ONE_COMBINER, valve: ONE_VALVE, flipTurn: 43, deleteAt: [2, 3] },
      { label: "shuttle_doubler (Win A)", defId: "shuttle_doubler", build: ONE_COMBINER, valve: ONE_VALVE, flipTurn: 43, deleteAt: [2, 2] },
      { label: "alternator_gate (Win C)", defId: "alternator_gate", build: ALTERNATOR_RING, valve: ALT_VALVE, flipTurn: 42, deleteAt: [2, 3] },
      { label: "rail_cannon (Win A)", defId: "rail_cannon", build: ONE_COMBINER, valve: ONE_VALVE, flipTurn: 43, deleteAt: [0, 4] },
    ];

    it("covers every non-pipe card copy in the Bin", () => {
      const nonPipeBin = FLYWHEEL.playerTrayDefIds.filter((id) => id !== "elbow_pipe" && id !== "straight_pipe").sort();
      expect(witnesses.map((w) => w.defId).sort()).toEqual(nonPipeBin);
    });

    it.each(witnesses)("deleting $label turns its verified win into defeat", ({ build, valve, flipTurn, deleteAt }) => {
      const win = play({ build, valve, flipTurns: [flipTurn] });
      expect(win.final.outcome).toBe("victory");
      const ablated = play({ build: withoutSpot(build, ...deleteAt), valve, flipTurns: [flipTurn] });
      expect(ablated.final.outcome).toBe("defeat");
    });
  });
});
