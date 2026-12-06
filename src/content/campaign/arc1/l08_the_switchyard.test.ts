import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, placePiece } from "../../../engine/actions";
import { getPieceCells } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { THE_SWITCHYARD } from "./l08_the_switchyard";

/** Generous horizon: winning lines decide by tick 26; the on-beat clamp ablation stalls out by tick 45. */
const HORIZON = 48;
const SHIFT_TURN = 5;
const RIVAL_SWITCH = "l08-sy-switch";
const RIVAL_ALTERNATOR = "l08-sy-alternator";
const BEND_1 = "l08-sy-bend-1";
const BEND_2 = "l08-sy-bend-2";
/** Alternating heavy rhythm after the turn-5 Alternator bolt-on: 8-hits every 6 ticks, 3-hits halfway between. */
const BIG_BEATS = [9, 15, 21];
const SMALL_BEATS = [6, 12, 18, 24];
/** Minimum healthy victory margin (25% of playerMaxHp = ceil(19 * 0.25) = 5 HP). */
const MIN_COMFORTABLE_HP = Math.ceil(THE_SWITCHYARD.playerMaxHp * 0.25);

type Act = (s: CombatState) => CombatState;
type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;

function freshState(): CombatState {
  return createCombatState(THE_SWITCHYARD, PIECE_DEFS);
}

/** Places the first Bin card of `defId` (throws if illegal, so every line is proven legal). */
const place =
  (defId: string, x: number, y: number, rotation: Rotation = 0, flipped = false): Act =>
  (s) => {
    const item = s.tray.find((t) => t.defId === defId);
    if (!item) throw new Error(`Turn ${s.turn}: no "${defId}" left in the Bin`);
    const res = placePiece(s, PIECE_DEFS, item.trayId, x, y, rotation, flipped);
    if (!res.ok) throw new Error(`Turn ${s.turn}: placing ${defId} at (${x}, ${y}) refused: ${res.reason}`);
    return res.state;
  };

const pieceAt = (s: CombatState, x: number, y: number) => {
  const piece = s.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`Turn ${s.turn}: no player piece anchored at (${x}, ${y})`);
  return piece;
};

const flipAt =
  (x: number, y: number): Act =>
  (s) => {
    const res = flipPiece(s, PIECE_DEFS, pieceAt(s, x, y).instanceId);
    if (!res.ok) throw new Error(`Turn ${s.turn}: flip at (${x}, ${y}) refused: ${res.reason}`);
    return res.state;
  };

/** Moves (and optionally rotates/flips) the player piece anchored at (fx, fy) to (tx, ty) for 1 mana. */
const moveFrom =
  (fx: number, fy: number, tx: number, ty: number, rotation?: Rotation, flipped?: boolean): Act =>
  (s) => {
    const res = movePiece(s, PIECE_DEFS, pieceAt(s, fx, fy).instanceId, tx, ty, rotation, flipped);
    if (!res.ok) throw new Error(`Turn ${s.turn}: move (${fx}, ${fy}) → (${tx}, ${ty}) refused: ${res.reason}`);
    return res.state;
  };

const seq =
  (...acts: Act[]): Act =>
  (s) =>
    acts.reduce((acc, act) => act(acc), s);

interface RunLog {
  final: CombatState;
  ticks: number;
  trace: string[];
  /** Player damage events: [tick, raw, blocked, x, y]. */
  playerHits: Array<[tick: number, raw: number, blocked: number, x: number, y: number]>;
  /** Player shield events: [tick, value, x, y]. */
  playerShields: Array<[tick: number, value: number, x: number, y: number]>;
  /** Rival damage events: [tick, raw, blocked]. */
  rivalHits: Array<[tick: number, raw: number, blocked: number]>;
  rivalShieldTicks: number[];
  rivalSpillsOrClashes: number;
  /** Recorded `altIndex` transitions on the player's Shield Switch (`t_regulator`), if built. */
  regulatorAltTrace: Array<[tick: number, altIndex: number]>;
  scriptEvents: ScriptEvent[];
}

/** Runs the fight; `actions[turn]` is applied during that turn's action phase (turn `n` → tick `n`). */
function play(actions: Record<number, Act> = {}): RunLog {
  let state = freshState();
  const log: RunLog = {
    final: state,
    ticks: 0,
    trace: [],
    playerHits: [],
    playerShields: [],
    rivalHits: [],
    rivalShieldTicks: [],
    rivalSpillsOrClashes: 0,
    regulatorAltTrace: [],
    scriptEvents: [],
  };
  let lastAlt: number | undefined;
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, THE_SWITCHYARD);
    const t = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        log.trace.push(`t${t} ${e.sourceSide} hits ${e.raw} (blocked ${e.blocked})`);
        if (e.sourceSide === "player") log.playerHits.push([t, e.raw, e.blocked, e.x, e.y]);
        else log.rivalHits.push([t, e.raw, e.blocked]);
      }
      if (e.type === "shield") {
        log.trace.push(`t${t} ${e.side} shield ${e.value}`);
        if (e.side === "player") log.playerShields.push([t, e.value, e.x, e.y]);
        else log.rivalShieldTicks.push(t);
      }
      if ((e.type === "orb_spill" || e.type === "orb_clash") && e.side === "enemy") log.rivalSpillsOrClashes++;
      if (e.type === "script_event") log.scriptEvents.push(e);
    }
    state = r.nextState;
    const reg = state.player.board.pieces.find((p) => p.defId === "t_regulator");
    if (reg) {
      const idx = reg.cellStates[0].altIndex ?? 0;
      if (idx !== lastAlt) {
        log.regulatorAltTrace.push([t, idx]);
        lastAlt = idx;
      }
    }
  }
  log.final = state;
  return log;
}

// ---------------------------------------------------------------------------
// Lines (player board flows North; y=0 is the front row; the pylon sits at (2,2))
// ---------------------------------------------------------------------------

/**
 * Lays the producers on their chosen turns, then every other part as soon as the mana allows, in
 * order (a part never jumps the queue). Returns null when the producers alone overflow a turn.
 */
function timedBuild(producers: Array<[turn: number, cost: number, act: Act]>, rest: Array<[cost: number, act: Act]>) {
  const out: Record<number, Act> = {};
  const queue = [...rest];
  for (let t = 1; t <= 12; t++) {
    let mana = THE_SWITCHYARD.playerMaxMana;
    const acts: Act[] = [];
    for (const [pt, c, a] of producers) {
      if (pt !== t) continue;
      mana -= c;
      acts.push(a);
    }
    if (mana < 0) return null;
    while (queue.length > 0 && queue[0][0] <= mana) {
      const [c, a] = queue.shift()!;
      mana -= c;
      acts.push(a);
    }
    if (acts.length > 0) out[t] = seq(...acts);
  }
  return queue.length === 0 ? out : null;
}

/** Passive: never touches the board. */
const PASSIVE: Record<number, Act> = {};

/** Naive single drop: Pulse Core straight into a Rail Cannon — every 2-orb dies on the guard. */
const NAIVE_CANNON: Record<number, Act> = { 1: place("rail_cannon", 1, 3) };

/** Single Boost Cannon drop on the seed: 4s into a 2-guard. */
const BOOST_CANNON_DROP: Record<number, Act> = { 1: place("boost_cannon", 1, 3) };

/** Booster Coil → Boost Cannon rush: 6s on odd ticks, no defense at all. */
const BOOSTED_RUSH: Record<number, Act> = {
  1: place("booster_coil", 1, 3),
  2: place("boost_cannon", 1, 2),
};

/**
 * Strongest static no-shield race: Booster → Boost Cannon on the seed (6s, odd ticks) PLUS a
 * Corner Core → Pipe → Rail Cannon landing on the very same odd ticks (6 + 2 share one 2-guard).
 */
const TWIN_CANNON_RACE: Record<number, Act> = {
  1: seq(place("booster_coil", 1, 3), place("core_elbow", 2, 4)),
  2: place("boost_cannon", 1, 2),
  3: seq(place("straight_pipe", 3, 3), place("rail_cannon", 3, 2)),
};

/**
 * Multi-hop zero-shield Rail Cannon shuttle (Astra's playtest micro): ONE Rail Cannon shuttled
 * between Heavy Core (0,4) → (0,3) and Corner Core (2,4)/(3,4) → Straight Pipe (3,3) → (3,2).
 */
const SHUTTLE_A = [0, 3] as const;
const SHUTTLE_B = [3, 2] as const;
const SHUTTLE_BUILD: Record<number, Act> = {
  1: place("booster_coil", 1, 3),
  2: place("boost_cannon", 1, 2),
  3: seq(place("heavy_core", 0, 4), place("core_elbow", 2, 4)),
  4: seq(place("straight_pipe", 3, 3), place("rail_cannon", ...SHUTTLE_B)),
};
/** The build above, with the cannon on feed A whenever `onA(turn)` (turns 5…`lastTurn`), else on feed B. */
function shuttle(onA: (turn: number) => boolean, lastTurn = HORIZON): Record<number, Act> {
  const acts: Record<number, Act> = { ...SHUTTLE_BUILD };
  let at: readonly [number, number] = SHUTTLE_B;
  for (let t = 5; t <= lastTurn; t++) {
    const want = onA(t) ? SHUTTLE_A : SHUTTLE_B;
    if (want !== at) {
      acts[t] = moveFrom(at[0], at[1], want[0], want[1]);
      at = want;
    }
  }
  return acts;
}
const ASTRA_HOPS = [6, 7, 9, 11, 12, 13];
const ASTRA_SHUTTLE = shuttle((t) => ASTRA_HOPS.filter((h) => h <= t).length % 2 === 1);

/**
 * LINE S — Showcase "Shield Switch rhythm" (static after turn 5):
 *   Row 1: Heavy Core (1,1,r1) → Booster Coil (2,1,r1) → Shield Switch (3,1,r1) → Rail Cannon (4,1,r1).
 *          First orb goes straight into Rail Cannon on tick 6 (`altIndex` 0 → 1), locking the welded
 *          clamp at (3,2) onto every 8-damage Momentum surge (ticks 9, 15, 21 — raising ⛨ 5!) while
 *          every in-between beat (6, 12, 18, 24) fires a 5-orb straight into Rail Cannon, stacked
 *          onto the exact same even ticks as Pulse (1,4) → Boost Cannon (1,3)!
 *   Corner Core (2,4)/(3,4) → Aegis Clamp (3,3) trims every small beat (6, 12, 18, 24) from 3 to 1.
 */
const LINE_S_STATIC: Record<number, Act> = {
  1: seq(place("heavy_core", 1, 1, 1), place("booster_coil", 2, 1, 1)),
  2: place("boost_cannon", 1, 3),
  3: seq(place("core_elbow", 2, 4), place("aegis_clamp", 3, 3)),
  4: place("t_regulator", 3, 1, 1),
  5: place("rail_cannon", 4, 1, 1),
};

/**
 * Misphased Shield Switch: places Heavy Core on turn 4 instead of turn 1, so `t_regulator`'s first
 * orb enters on tick 8 and fires straight on tick 9 (missing the 8-hit!) and clamps the small beats
 * (12, 18) instead of the big beats (9, 15, 21).
 */
const LINE_S_MISPHASED: Record<number, Act> = {
  1: place("boost_cannon", 1, 3),
  2: place("booster_coil", 2, 1, 1),
  3: seq(place("core_elbow", 2, 4), place("aegis_clamp", 3, 3)),
  4: place("heavy_core", 1, 1, 1),
  5: place("t_regulator", 3, 1, 1),
  6: place("rail_cannon", 4, 1, 1),
};

/**
 * Adaptive 1-mana phase fix: after the tick-9 surge exposes the misphase (`altIndex` just flipped
 * 0 → 1), a single 1-mana grab+flip+drop on turn 10 (`movePiece` at (3,1) flipping the welded clamp
 * from (3,2) to (3,0)) resets `altIndex` back to 0 so tick 12 fires straight and ticks 15 & 21 clamp!
 */
const LINE_S_PHASE_FIX: Record<number, Act> = {
  ...LINE_S_MISPHASED,
  10: moveFrom(3, 1, 3, 1, 1, true),
};

/** LINE S ablations: swapping `t_regulator` at (3,1) for a plain pipe, cannon, or clamp. */
const LINE_S_ABL_PIPE: Record<number, Act> = {
  1: seq(place("heavy_core", 1, 1, 1), place("booster_coil", 2, 1, 1)),
  2: place("boost_cannon", 1, 3),
  3: seq(place("core_elbow", 2, 4), place("aegis_clamp", 3, 3)),
  4: place("straight_pipe", 3, 1, 1),
  5: place("rail_cannon", 4, 1, 1),
};
const LINE_S_ABL_CANNON: Record<number, Act> = {
  1: seq(place("heavy_core", 1, 1, 1), place("booster_coil", 2, 1, 1)),
  2: place("boost_cannon", 1, 3),
  3: seq(place("core_elbow", 2, 4), place("aegis_clamp", 3, 3)),
  4: place("rail_cannon", 3, 1, 1),
};
/**
 * Fair on-beat clamp ablation: replaces Shield Switch with Straight Pipe → Aegis Clamp on row 1
 * (exact same travel distance so ⛨ 5 lands ON-BEAT on every heavy tick 6, 9, 12, 15, 18, 21, 24…),
 * while giving Corner Core the freed Rail Cannon on turn 4 (placing Corner → Rail on turn 3 to
 * stack onto even ticks instead becomes LINE A′, tested separately below).
 */
const LINE_S_ABL_CLAMP: Record<number, Act> = {
  1: seq(place("heavy_core", 1, 1, 1), place("booster_coil", 2, 1, 1)),
  2: place("boost_cannon", 1, 3),
  3: seq(place("straight_pipe", 3, 1, 1), place("aegis_clamp", 4, 1, 1)),
  4: seq(place("core_elbow", 2, 4), place("rail_cannon", 3, 3)),
};

/**
 * LINE A — static "twin-rail + aegis" (no edit after turn 4):
 *   seed Pulse (1,4) → Booster Coil (1,3) → Boost Cannon (1,2)/(1,1): 6-hits on ticks 3, 5, 7…
 *   Heavy Core (0,4) on turn 3 → Aegis Clamp (0,3): 3-shield on ticks 6, 9, 12, 15… = every heavy beat.
 *   Corner Core (2,4)/(3,4) on turn 4 → Rail Cannon (3,3): 2-hits stacked on the same odd ticks.
 */
const LINE_A_STATIC: Record<number, Act> = {
  1: seq(place("booster_coil", 1, 3), place("aegis_clamp", 0, 3)),
  2: place("boost_cannon", 1, 2),
  3: place("heavy_core", 0, 4),
  4: seq(place("core_elbow", 2, 4), place("rail_cannon", 3, 3)),
};

/**
 * LINE A′ — static "boosted aegis":
 *   seed Pulse (1,4) → Boost Cannon (1,3)/(1,2): 4-hits on ticks 2, 4, 6…
 *   Heavy Core (0,4) on turn 2 → Booster Coil (0,3) → Aegis Clamp (0,2): a 5-shield on every heavy beat.
 *   Corner Core (2,4)/(3,4) on turn 3 → Rail Cannon (3,3): 2-hits stacked on the same even ticks.
 */
const LINE_A_PRIME_STATIC: Record<number, Act> = {
  1: place("boost_cannon", 1, 3),
  2: seq(place("heavy_core", 0, 4), place("booster_coil", 0, 3)),
  3: seq(place("aegis_clamp", 0, 2), place("core_elbow", 2, 4)),
  4: place("rail_cannon", 3, 3),
};

/**
 * LINE B — thematic "own-switchyard" loaded elbow flip:
 *   seed Pulse (1,4) → Booster Coil (1,3) → Straight Pipe (1,2) → Boost Cannon (1,1)/(1,0): 6-hits on even ticks.
 *   Heavy Core (3,4) on turn 2 → upright Elbow Pipe (3,3), flipped S → W into Rail Cannon (2,3, in E),
 *   with Aegis Clamp (4,3, in W) waiting on its East side. Tick 6 fires a stacked 3-hit into the Rail
 *   Cannon; on turn 9 (while the elbow is LOADED with the next 3-orb!) ONE 1-mana flip swings it East
 *   into the Aegis Clamp for ticks 9, 12, 15, 18, 21, 24.
 *   Corner Core (4,0,r2) → Shield Switch (3,1,r2) adds ⛨ 2 on ticks 9 & 21.
 */
const B_X = 3;
const B_Y = 3;
const LINE_B_MACHINE: Record<number, Act> = {
  1: seq(place("booster_coil", 1, 3), place("core_elbow", 4, 0, 2)),
  2: seq(place("heavy_core", 3, 4), place("elbow_pipe", B_X, B_Y, 0, true), place("straight_pipe", 1, 2)),
  3: place("boost_cannon", 1, 1),
  4: seq(place("rail_cannon", 2, 3, 3), place("aegis_clamp", 4, 3, 1)),
  5: place("t_regulator", 3, 1, 2),
};
const lineB = (...flipTurns: number[]): Record<number, Act> => {
  const acts: Record<number, Act> = { ...LINE_B_MACHINE };
  for (const t of flipTurns) acts[t] = acts[t] ? seq(acts[t], flipAt(B_X, B_Y)) : flipAt(B_X, B_Y);
  return acts;
};

/**
 * LINE C — adaptive "race, then brace": the pure twin-cannon race, plus ONE clutch turn right after
 * the Switchyard bolts on its Alternator on turn 5: Heavy Core (0,4) → Aegis Clamp (0,3) on turn 6
 * lands its very first 3-shield on the tick-9 8-hit and covers every heavy beat after it.
 */
const lineC = (clutchTurn: number): Record<number, Act> => {
  const acts: Record<number, Act> = { ...TWIN_CANNON_RACE };
  const brace = seq(place("heavy_core", 0, 4), place("aegis_clamp", 0, 3));
  acts[clutchTurn] = acts[clutchTurn] ? seq(acts[clutchTurn], brace) : brace;
  return acts;
};
const C_CLUTCH_TURN = 6;

/**
 * The human playtest machine (flat 2-shield, un-adapted offense), with both producers on any turn:
 *   seed Pulse (1,4) → Booster Coil (1,3) → Boost Cannon (1,2)/(1,1): 6-hits on odd ticks.
 *   Heavy Core (0,4) → Rail Cannon (0,3): 3-hits.
 *   Corner Core (2,4)/(3,4) → Shield Switch (3,3) → welded clamp (4,3) AND an Aegis Clamp (3,2):
 *   every Corner orb becomes a 2-shield, every other tick.
 */
function playtestMachine(heavyTurn: number, cornerTurn: number, order: 0 | 1 | 2) {
  const coil: [number, Act] = [2, place("booster_coil", 1, 3)];
  const hammer: [number, Act] = [3, place("boost_cannon", 1, 2)];
  const rail: [number, Act] = [2, place("rail_cannon", 0, 3)];
  const sw: [number, Act] = [3, place("t_regulator", 3, 3)];
  const clamp: [number, Act] = [2, place("aegis_clamp", 3, 2)];
  const rest = [
    [coil, hammer, rail, sw, clamp],
    [sw, clamp, coil, hammer, rail],
    [coil, hammer, sw, clamp, rail],
  ][order];
  return timedBuild(
    [
      [heavyTurn, 2, place("heavy_core", 0, 4)],
      [cornerTurn, 2, place("core_elbow", 2, 4)],
    ],
    rest,
  );
}

/**
 * LINE D — the playtest machine, ADAPTED: the Heavy Core feeds an Aegis Clamp on the beat (turn 3)
 * instead of a Rail Cannon, and the Shield Switch's North branch feeds the Rail Cannon instead of a
 * second clamp (a 2-hit / 2-shield alternator).
 */
const LINE_D_ADAPTED: Record<number, Act> = {
  1: seq(place("core_elbow", 2, 4), place("booster_coil", 1, 3)),
  2: place("boost_cannon", 1, 2),
  3: seq(place("heavy_core", 0, 4), place("aegis_clamp", 0, 3)),
  4: place("t_regulator", 3, 3),
  5: place("rail_cannon", 3, 2),
};

function expectComfortableWin(r: RunLog) {
  expect(r.final.outcome).toBe("victory");
  expect(r.ticks).toBeGreaterThanOrEqual(16);
  expect(r.ticks).toBeLessThanOrEqual(26);
  expect(r.final.player.hp).toBeGreaterThanOrEqual(MIN_COMFORTABLE_HP);
  expect(r.final.enemy.hp).toBe(0);
  expect(r.rivalSpillsOrClashes).toBe(0);
}

// ---------------------------------------------------------------------------

describe("Arc 1 · L8 The Switchyard ★", () => {
  it("is tagged as Arc 1's mid-arc open milestone on an M (5×5) board", () => {
    expect(THE_SWITCHYARD.id).toBe("arc1-08-the-switchyard");
    expect(THE_SWITCHYARD.name).toBe("The Switchyard");
    expect(THE_SWITCHYARD.subtitle).toBe("Build your own machine");
    expect(THE_SWITCHYARD.arcId).toBe("arc-1");
    expect(THE_SWITCHYARD.levelIndex).toBe(8);
    expect(THE_SWITCHYARD.levelKind).toBe("mid");
    expect(THE_SWITCHYARD.difficulty).toBe(3);
    expect([THE_SWITCHYARD.boardWidth, THE_SWITCHYARD.boardHeight]).toEqual([5, 5]);
    expect(THE_SWITCHYARD.isLegacyTest).toBeFalsy();
  });

  describe("legality", () => {
    it("builds both boards: one unlocked primed Pulse Core seed, one pylon, 4 mana, zero rival initialOrbs", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(1);
      const [seed] = s.player.board.pieces;
      expect(seed).toMatchObject({ defId: "pulse_core", x: 1, y: 4, rotation: 0 });
      expect(seed.locked).toBeFalsy();
      expect(seed.cellStates[0].orb?.value).toBe(2);
      expect(s.player.board.blockedCells).toEqual([{ x: 2, y: 2 }]);
      expect(s.enemy.board.pieces).toHaveLength(THE_SWITCHYARD.enemyInitialPieces.length);
      for (const spec of THE_SWITCHYARD.enemyInitialPieces) {
        expect(spec.initialOrbs ?? [], spec.instanceId).toEqual([]);
      }
      expect(s.player.mana).toBe(4);
      expect(s.player.hp).toBe(19);
      expect(s.enemy.hp).toBe(44);
    });

    it("offers a crisp 9-card Bin: the four mid-arc arrivals plus core basics", () => {
      const bin = THE_SWITCHYARD.playerTrayDefIds;
      expect(bin).toHaveLength(9);
      expect(new Set(bin).size).toBe(9);
      for (const arrival of ["heavy_core", "core_elbow", "t_regulator", "boost_cannon"]) expect(bin).toContain(arrival);
      expect(PIECE_DEFS["core_elbow"].name).toBe("Corner Core");
      expect(PIECE_DEFS["t_regulator"].name).toBe("Shield Switch");
      // Held back: L9's Splitter and L10's welds, plus every Arc 2+ deferral.
      for (const held of [
        "splitter_wedge",
        "twin_bus",
        "boost_elbow",
        "split_guard",
        "overclock_arm",
        "crossover_bridge",
        "capacitor",
        "cap_elbow",
        "combiner",
        "sync_gate",
        "resonator",
        "cryo_rail",
      ]) {
        expect(bin).not.toContain(held);
      }
      const playerIds = new Set(PLAYER_PIECES.map((d) => d.id));
      for (const id of bin) expect(playerIds.has(id), id).toBe(true);
    });

    it("builds the rival strictly from real rivalTwin hardware (initial + scripted Alternator), with Momentum Bend as its only future-arc piece", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = new Set(THE_SWITCHYARD.enemyInitialPieces.map((p) => p.defId));
      for (const ev of THE_SWITCHYARD.scriptedEvents) {
        if (ev.action.type === "place_piece") used.add(ev.action.piece.defId);
      }
      for (const id of used) {
        expect(rivalIds.has(id), id).toBe(true);
        expect(PIECE_DEFS[id].owner).toBe("enemy");
      }
      expect([...used].sort()).toEqual(
        [
          "enemy_adder",
          "enemy_alternator",
          "enemy_barrier",
          "enemy_cannon",
          "enemy_conduit",
          "enemy_elbow",
          "enemy_emitter",
          "enemy_heavy_emitter",
          "enemy_momentum_elbow",
        ].sort(),
      );
      // Every rival module is the same physical module as a player piece (same name, label, and footprint).
      const twinOf: Record<string, string> = {
        enemy_adder: "booster_coil",
        enemy_alternator: "alternator_gate",
        enemy_barrier: "aegis_clamp",
        enemy_cannon: "rail_cannon",
        enemy_conduit: "straight_pipe",
        enemy_elbow: "elbow_pipe",
        enemy_emitter: "pulse_core",
        enemy_heavy_emitter: "heavy_core",
        enemy_momentum_elbow: "momentum_elbow",
      };
      for (const id of used) {
        const base = PIECE_DEFS[twinOf[id]];
        expect(PIECE_DEFS[id].name, id).toBe(base.name);
        expect(PIECE_DEFS[id].shortLabel, id).toBe(base.shortLabel);
        expect(PIECE_DEFS[id].cells).toHaveLength(base.cells.length);
      }
    });

    it("mounts two chained Momentum Bends: (1,2) N→E and (2,2) W→S, then Booster Coil (2,3) N→S into cannon (2,4)", () => {
      const s = freshState();
      const cells = [BEND_1, BEND_2].flatMap((id) => {
        const p = s.enemy.board.pieces.find((q) => q.instanceId === id)!;
        return getPieceCells(p, PIECE_DEFS[p.defId]).map((c) => ({
          x: c.x,
          y: c.y,
          kind: c.cellDef.kind,
          ins: (["N", "E", "S", "W"] as const).filter((d) => c.ports[d] === "input"),
          outs: (["N", "E", "S", "W"] as const).filter((d) => c.ports[d] === "output"),
        }));
      });
      expect(cells).toEqual([
        { x: 1, y: 2, kind: "momentum", ins: ["N"], outs: ["E"] },
        { x: 2, y: 2, kind: "momentum", ins: ["W"], outs: ["S"] },
      ]);
      const cellOf = (id: string) => {
        const p = s.enemy.board.pieces.find((q) => q.instanceId === id)!;
        const [c] = getPieceCells(p, PIECE_DEFS[p.defId]);
        return { x: c.x, y: c.y, kind: c.cellDef.kind, inN: c.ports.N === "input", outS: c.ports.S === "output" };
      };
      expect(cellOf("l08-sy-overclock-coil")).toEqual({ x: 2, y: 3, kind: "adder", inN: true, outS: true });
      expect(cellOf("l08-sy-overclock-gun")).toEqual({ x: 2, y: 4, kind: "damage_sink", inN: true, outS: false });
    });
  });

  describe("the rival's alternating rhythm and its Turn-5 empty Alternator shift", () => {
    it("gives 5 grace ticks, a 2-point guard on every tick from tick 2, and zero rival spills or clashes", () => {
      const r = play(PASSIVE);
      expect(r.rivalSpillsOrClashes).toBe(0);
      expect(r.rivalShieldTicks.slice(0, 8)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
      expect(r.rivalHits[0]).toEqual([6, 3, 0]);
    });

    it("bolts on a real enemy_alternator on turn 5 while the replaced elbow at (1,1) is completely EMPTY", () => {
      expect(THE_SWITCHYARD.scriptedEvents).toHaveLength(2);
      expect(THE_SWITCHYARD.scriptedEvents.every((e) => e.turn === SHIFT_TURN)).toBe(true);
      expect(THE_SWITCHYARD.scriptedEvents.map((e) => e.action.type)).toEqual(["remove_piece", "place_piece"]);

      // Advance to the start of turn 4 (just before tick 4 finishes and triggers turn-5 scripts).
      let s = freshState();
      while (s.turn < SHIFT_TURN - 1) s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      const swBefore = s.enemy.board.pieces.find((p) => p.instanceId === RIVAL_SWITCH)!;
      expect(swBefore).toMatchObject({ defId: "enemy_elbow", x: 1, y: 1, rotation: 0 });
      // Empty before tick 4 — and tick 4 only produces a fresh orb at (1,0), never into (1,1).
      expect(swBefore.cellStates[0].orb).toBeNull();
      expect(s.enemy.board.pieces.find((p) => p.instanceId === "l08-sy-heavy")!.cellStates[0].orb).toBeNull();

      const res4 = stepTick(s, PIECE_DEFS, THE_SWITCHYARD);
      const fired = res4.events.find((e): e is ScriptEvent => e.type === "script_event");
      expect(fired?.turn).toBe(SHIFT_TURN);
      expect(fired?.actions).toEqual([
        { kind: "remove", instanceId: RIVAL_SWITCH, defId: "enemy_elbow", x: 1, y: 1, rotation: 0 },
        { kind: "place", instanceId: RIVAL_ALTERNATOR, defId: "enemy_alternator", x: 1, y: 1, rotation: 0 },
      ]);
      // The fresh heavy orb still sits untouched at (1,0), and the new Alternator starts empty at (1,1).
      expect(res4.nextState.enemy.board.pieces.find((p) => p.instanceId === RIVAL_SWITCH)).toBeUndefined();
      const alt = res4.nextState.enemy.board.pieces.find((p) => p.instanceId === RIVAL_ALTERNATOR)!;
      expect(alt).toMatchObject({ defId: "enemy_alternator", x: 1, y: 1, rotation: 0 });
      expect(alt.cellStates[0].orb).toBeNull();
      expect(res4.nextState.enemy.board.pieces.find((p) => p.instanceId === "l08-sy-heavy")!.cellStates[0].orb?.value).toBe(3);
    });

    it("previews the bolt-on on the Time Spine (+3) from turn 2, the first 8-hit at +3 on turn 7, and the return to 3 on turn 10", () => {
      let s = freshState();
      const hasScript = (rs: ReturnType<typeof simulateAhead>) => rs.some((r) => r.events.some((e) => e.type === "script_event"));
      // Turn 1: shift not yet in +3 window.
      expect(hasScript(simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3))).toBe(false);
      // Turn 2: shift enters +3 slot.
      s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      const ahead2 = simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3);
      expect(hasScript(ahead2.slice(0, 2))).toBe(false);
      expect(hasScript(ahead2.slice(2))).toBe(true);

      // Advance to turn 7: first 8-hit (tick 9) enters +3 slot.
      while (s.turn < 7) s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      const ahead7 = simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3);
      const forecast8 = ahead7[2].events.find((e) => e.type === "damage" && e.sourceSide === "enemy");
      expect(forecast8).toMatchObject({ raw: 8, x: 2, y: 4 });

      // Advance to turn 10: alternation back to plain 3-hit (tick 12) enters +3 slot.
      while (s.turn < 10) s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      const ahead10 = simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3);
      const forecast3 = ahead10[2].events.find((e) => e.type === "damage" && e.sourceSide === "enemy");
      expect(forecast3).toMatchObject({ raw: 3, x: 0, y: 4 });
    });

    it("alternates plain 3-hits (6, 12, 18, 24) with streaking+boosted 8-hits (9, 15, 21, 27) with 0 spills", () => {
      const highHp = { ...THE_SWITCHYARD, playerMaxHp: 100 };
      let s = createCombatState(highHp, PIECE_DEFS);
      const hits: Array<[number, number]> = [];
      const transforms: TickEvent[] = [];
      let spills = 0;
      for (let t = 1; t <= 27; t++) {
        const res = stepTick(s, PIECE_DEFS, highHp);
        for (const e of res.events) {
          if (e.type === "damage" && e.sourceSide === "enemy") hits.push([t, e.raw]);
          if (t <= 9 && e.type === "transform" && e.side === "enemy") transforms.push(e);
          if ((e.type === "orb_spill" || e.type === "orb_clash") && e.side === "enemy") spills++;
        }
        s = res.nextState;
      }
      expect(spills).toBe(0);
      expect(hits).toEqual([
        [6, 3],
        [9, 8],
        [12, 3],
        [15, 8],
        [18, 3],
        [21, 8],
        [24, 3],
        [27, 8],
      ]);
      // Two chained Momentum Bends add +1 then +2 (3 → 4 → 6); the Booster Coil adds +2 (6 → 8).
      expect(transforms).toEqual([
        expect.objectContaining({ x: 1, y: 2, fromValue: 3, toValue: 4, momentumStreak: 1 }),
        expect.objectContaining({ x: 2, y: 2, fromValue: 4, toValue: 6, momentumStreak: 2 }),
        expect.objectContaining({ x: 2, y: 3, fromValue: 6, toValue: 8 }),
      ]);
    });
  });

  describe("losing lines (anti-cheese)", () => {
    it("passive play loses hard: dead on tick 15 (3 + 8 + 3 + 8 = 22 ≥ 19) without scratching the rival", () => {
      const r = play(PASSIVE);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(44);
    });

    it("the naive single drop (Pulse → Rail Cannon) loses: every 2-orb dies on the guard", () => {
      const r = play(NAIVE_CANNON);
      expect(r.final.outcome).toBe("defeat");
      expect(r.trace).toContain("t3 player hits 2 (blocked 2)");
      expect(r.final.enemy.hp).toBeGreaterThanOrEqual(40);
    });

    it("a single Boost Cannon drop loses", () => {
      const r = play(BOOST_CANNON_DROP);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBeGreaterThanOrEqual(25);
    });

    it("a boosted single-lane rush (Booster → Boost Cannon) loses", () => {
      const r = play(BOOSTED_RUSH);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBeGreaterThanOrEqual(14);
    });

    it("the static zero-shield twin-cannon race dies on tick 15 with the rival on 4 HP (a full hit short)", () => {
      const r = play(TWIN_CANNON_RACE);
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(4);
    });

    it("the twin-cannon race WITHOUT its clutch brace is that same losing race", () => {
      const r = play(lineC(HORIZON + 1));
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(4);
    });

    it("THE PLAYTEST MACHINE (flat 2-shield Shield Switch, Heavy → Rail) loses in every build order and timing by ≥ 3 HP", () => {
      let runs = 0;
      let closest = Infinity;
      for (const order of [0, 1, 2] as const) {
        for (let h = 1; h <= 10; h++) {
          for (let c = 1; c <= 10; c++) {
            const plan = playtestMachine(h, c, order);
            if (!plan) continue;
            const r = play(plan);
            runs++;
            expect(r.final.outcome, `order ${order}, heavy T${h}, corner T${c}`).toBe("defeat");
            // Every 2-shield only trims an 8-hit to a 6.
            expect(r.rivalHits.filter(([, raw]) => raw === 8).every(([, , blocked]) => blocked <= 2)).toBe(true);
            closest = Math.min(closest, r.final.enemy.hp);
          }
        }
      }
      expect(runs).toBeGreaterThanOrEqual(250);
      expect(closest).toBeGreaterThanOrEqual(3);
    });

    it("toggling one elbow every turn without a real machine loses", () => {
      const acts: Record<number, Act> = {
        1: seq(place("elbow_pipe", 1, 3), place("aegis_clamp", 0, 3, 1)),
        2: place("boost_cannon", 2, 3, 1),
      };
      for (let t = 3; t <= HORIZON; t++) acts[t] = flipAt(1, 3);
      const r = play(acts);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBeGreaterThan(20);
    });

    it("the own-switchyard machine WITHOUT its elbow flip loses on tick 15", () => {
      const r = play(lineB());
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(12);
    });

    it("toggling the own-switchyard elbow every turn loses (micro is not a machine)", () => {
      const turns = Array.from({ length: HORIZON - 5 }, (_, i) => i + 6);
      expect(play(lineB(...turns)).final.outcome).toBe("defeat");
    });

    it("Astra's zero-shield Rail Cannon shuttle (and all 2^9 hop schedules over turns 5–13) still lose on tick 15", () => {
      const astra = play(ASTRA_SHUTTLE);
      const cannonHits = astra.trace.filter((l) => / player hits [23] /.test(l));
      expect(cannonHits.some((l) => l.includes("hits 3"))).toBe(true);
      expect(cannonHits.some((l) => l.includes("hits 2"))).toBe(true);
      expect(astra.playerShields).toEqual([]);
      expect(astra.final.outcome).toBe("defeat");
      expect(astra.ticks).toBe(15);
      expect(astra.final.enemy.hp).toBe(3);

      let bestRivalHp = Infinity;
      for (let mask = 0; mask < 1 << 9; mask++) {
        const r = play(shuttle((t) => t <= 13 && ((mask >> (t - 5)) & 1) === 1));
        expect(r.playerShields).toEqual([]);
        expect(r.final.outcome, `hop mask ${mask}`).toBe("defeat");
        expect(r.ticks).toBe(15);
        bestRivalHp = Math.min(bestRivalHp, r.final.enemy.hp);
      }
      expect(bestRivalHp).toBe(3);
    });
  });

  describe("LINE S — Shield Switch (`t_regulator`) showcase & ablations", () => {
    it("wins statically in 26 ticks with 6/19 HP (31.6% ≥ 25%), clamping ⛨ 5 on 3 consecutive 8-hits and landing 4 stacked 5-dmg hits", () => {
      const r = play(LINE_S_STATIC);
      expectComfortableWin(r);
      expect(r.ticks).toBe(26);
      expect(r.final.player.hp).toBe(6);
      expect(Math.max(...Object.keys(LINE_S_STATIC).map(Number))).toBe(5);

      // Welded clamp at (3,2) raises ≥ 3 (specifically 5!) on all 3 consecutive 8-damage surges.
      const weldedShields = r.playerShields.filter(([, , x, y]) => x === 3 && y === 2);
      expect(weldedShields).toEqual([
        [9, 5, 3, 2],
        [15, 5, 3, 2],
        [21, 5, 3, 2],
      ]);
      const bigHits = r.rivalHits.filter(([, raw]) => raw === 8);
      expect(bigHits).toEqual([
        [9, 8, 5],
        [15, 8, 5],
        [21, 8, 5],
      ]);

      // Straight (N/E) branch into Rail Cannon at (4,1) lands ≥ 3 net-damage hits through the 2-guard
      // (stacked on the exact even ticks of Pulse → Boost Cannon, so blocked === 0 on the Rail hit!).
      const branchHits = r.playerHits.filter(([, , , x, y]) => x === 4 && y === 1);
      expect(branchHits).toEqual([
        [6, 5, 0, 4, 1],
        [12, 5, 0, 4, 1],
        [18, 5, 0, 4, 1],
        [24, 5, 0, 4, 1],
      ]);
      expect(branchHits.filter(([, raw, blocked]) => raw - blocked > 0).length).toBeGreaterThanOrEqual(3);

      // Measure `altIndex` toggling back and forth across every heavy beat.
      expect(r.regulatorAltTrace).toEqual([
        [4, 0],
        [6, 1],
        [9, 0],
        [12, 1],
        [15, 0],
        [18, 1],
        [21, 0],
        [24, 1],
      ]);
    });

    it("ablation: swapping Shield Switch for Straight Pipe, Rail Cannon, or an on-beat Pipe → Aegis Clamp all lose", () => {
      const pipe = play(LINE_S_ABL_PIPE);
      expect(pipe.final.outcome).toBe("defeat");
      expect(pipe.final.enemy.hp).toBe(7);

      const cannon = play(LINE_S_ABL_CANNON);
      expect(cannon.final.outcome).toBe("defeat");
      expect(cannon.final.enemy.hp).toBe(9);

      const clamp = play(LINE_S_ABL_CLAMP);
      // Prove the clamp ablation genuinely shields ⛨ 5 ON-BEAT on every heavy tick (not an off-beat straw-man)…
      expect(clamp.playerShields.slice(0, 7)).toEqual([
        [6, 5, 4, 1],
        [9, 5, 4, 1],
        [12, 5, 4, 1],
        [15, 5, 4, 1],
        [18, 5, 4, 1],
        [21, 5, 4, 1],
        [24, 5, 4, 1],
      ]);
      // …yet without Shield Switch's straight branch firing stacked 5-orbs, it stalls out and dies on tick 45!
      expect(clamp.final.outcome).toBe("defeat");
      expect(clamp.ticks).toBe(45);
      expect(clamp.final.enemy.hp).toBe(2);
    });

    it("misphased Shield Switch (clamping small beats 12, 18 instead of big beats 9, 15, 21) loses on tick 21", () => {
      const r = play(LINE_S_MISPHASED);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(21);
      expect(r.final.enemy.hp).toBe(15);
      // Every big 8-hit lands completely unblocked while the welded clamp wastes itself on small beats.
      expect(r.rivalHits.filter(([, raw]) => raw === 8)).toEqual([
        [9, 8, 0],
        [15, 8, 0],
        [21, 8, 0],
      ]);
      expect(r.playerShields.filter(([, , x, y]) => x === 3 && y === 2)).toEqual([
        [12, 5, 3, 2],
        [18, 5, 3, 2],
      ]);
    });

    it("adaptive clutch fix: ONE 1-mana move on turn 10 resets `altIndex` (1 → 0) and turns the misphased build into a win", () => {
      const r = play(LINE_S_PHASE_FIX);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(26);
      expect(r.final.player.hp).toBe(1);
      expect(r.final.enemy.hp).toBe(0);
      // Turn 10 move explicitly resets `altIndex` from 1 back to 0, re-locking the welded clamp (now at (3,0)) onto 15 & 21!
      expect(r.regulatorAltTrace).toContainEqual([9, 1]);
      expect(r.regulatorAltTrace).toContainEqual([10, 0]);
      expect(r.playerShields.filter(([, , x, y]) => x === 3 && y === 0)).toEqual([
        [15, 5, 3, 0],
        [21, 5, 3, 0],
      ]);
      expect(r.rivalHits.filter(([, raw]) => raw === 8)).toEqual([
        [9, 8, 0],
        [15, 8, 5],
        [21, 8, 5],
      ]);
    });
  });

  describe("other winning lines (static, thematic switchyard, clutch brace, adapted playtest)", () => {
    it("LINE A (static twin-rail + aegis) wins untouched once built: tick 17 at 9/19 HP (47.4%)", () => {
      const r = play(LINE_A_STATIC);
      expectComfortableWin(r);
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(9);
      expect(Math.max(...Object.keys(LINE_A_STATIC).map(Number))).toBe(4);
      expect(r.playerShields.map(([t]) => t)).toEqual([6, 9, 12, 15]);
      expect(r.rivalHits).toEqual([
        [6, 3, 3],
        [9, 8, 3],
        [12, 3, 3],
        [15, 8, 3],
      ]);
      // Stacked hits: the Boost Cannon (6) and Rail Cannon (2) share one guard on the same tick.
      expect(r.trace).toContain("t7 player hits 6 (blocked 2)");
      expect(r.trace).toContain("t7 player hits 2 (blocked 0)");
    });

    it("LINE A′ (static boosted aegis: Heavy → Booster → Clamp) wins untouched: tick 24 at 10/19 HP (52.6%)", () => {
      const r = play(LINE_A_PRIME_STATIC);
      expectComfortableWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(10);
      expect(r.playerShields.every(([t, v]) => v === 5 && t % 3 === 0)).toBe(true);
      const eights = r.rivalHits.filter(([, raw]) => raw === 8);
      expect(eights.map(([t]) => t)).toEqual(BIG_BEATS);
      expect(eights.every(([, , blocked]) => blocked === 5)).toBe(true);
    });

    it("LINE B (thematic own-switchyard loaded elbow flip on turn 9) wins: tick 24 at 5/19 HP (26.3%)", () => {
      // First verify the turn-9 flip genuinely happens on a LOADED elbow (orb kept) for 1 mana.
      let s = freshState();
      while (s.turn < 9) {
        const act = LINE_B_MACHINE[s.turn];
        if (act) s = act(s);
        s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      }
      const before = pieceAt(s, B_X, B_Y).cellStates[0].orb;
      expect(before?.value).toBe(3);
      const after = flipAt(B_X, B_Y)(s);
      expect(pieceAt(after, B_X, B_Y).cellStates[0].orb).toEqual(before);
      expect(Boolean(pieceAt(after, B_X, B_Y).flipped)).toBe(false);
      expect(after.player.mana).toBe(3);

      // Now verify the full run: uses BOTH sides of the elbow (Rail Cannon on t6, Aegis Clamp on t9..t24).
      const r = play(lineB(9));
      expectComfortableWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(5);
      // Tick 6 stacks Rail Cannon (3, absorbing the 2-guard) with Boost Cannon (6, blocked 0) on the same tick.
      expect(r.playerHits.filter(([, , , x, y]) => x === 2 && y === 3)).toEqual([[6, 3, 2, 2, 3]]);
      expect(r.playerHits.filter(([t, raw, blocked]) => t === 6 && raw === 6 && blocked === 0)).toHaveLength(1);
      expect(r.playerShields.filter(([, , x, y]) => x === 4 && y === 3).map(([t]) => t)).toEqual([9, 12, 15, 18, 21, 24]);
    });

    it("LINE C (race, then brace on turn 6 right after the Alternator bolts on) wins: tick 17 at 6/19 HP (31.6%)", () => {
      const acts = lineC(C_CLUTCH_TURN);
      const r = play(acts);
      expectComfortableWin(r);
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(6);
      expect(Object.keys(acts).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, C_CLUTCH_TURN]);
      expect(r.playerShields.map(([t, v]) => [t, v])).toEqual([
        [9, 3],
        [12, 3],
        [15, 3],
      ]);
      expect(r.rivalHits).toEqual([
        [6, 3, 0],
        [9, 8, 3],
        [12, 3, 3],
        [15, 8, 3],
      ]);
    });

    it.each([4, 5, 7, 8, 10, 11])("LINE C bracing OFF the beat (turn %i) shields the wrong ticks and dies on tick 15", (turn) => {
      const r = play(lineC(turn));
      expect(r.playerShields.length).toBeGreaterThan(0);
      expect(r.playerShields.every(([t]) => t % 3 !== 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
    });

    it("LINE C bracing a beat late (turn 9) eats the full tick-9 8-hit and scrapes a 3-HP photo finish", () => {
      const r = play(lineC(9));
      expect(r.trace).toContain("t9 enemy hits 8 (blocked 0)");
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(3);
    });

    it("LINE D (playtest machine, adapted: Heavy → Aegis on the beat, Shield Switch → Rail) wins: tick 19 at 11/19 HP (57.9%)", () => {
      const r = play(LINE_D_ADAPTED);
      expectComfortableWin(r);
      expect(r.ticks).toBe(19);
      expect(r.final.player.hp).toBe(11);
      // Every 8-hit meets at least the 3-shield heavy aegis (and ⛨ 5 when Shield Switch lines up on tick 15).
      expect(r.rivalHits.filter(([, raw]) => raw === 8)).toEqual([
        [9, 8, 3],
        [15, 8, 5],
      ]);
      // Every plain 3-hit on the small beats (6, 12, 18) is completely absorbed by the heavy aegis.
      expect(r.rivalHits.filter(([, raw]) => raw === 3)).toEqual(SMALL_BEATS.slice(0, 3).map((t) => [t, 3, 3]));
    });

    it("LINE S, LINE A, LINE B, and LINE C are genuinely distinct winning machines", () => {
      const runs = [play(LINE_S_STATIC), play(LINE_A_STATIC), play(lineB(9)), play(lineC(C_CLUTCH_TURN))];
      for (const r of runs) expectComfortableWin(r);
      const traces = new Set(runs.map((r) => r.trace.join("\n")));
      expect(traces.size).toBe(4);
      const kitOf = (r: RunLog) =>
        r.final.player.board.pieces
          .map((p) => p.defId)
          .filter((id) => id !== "pulse_core")
          .sort()
          .join(",");
      expect(new Set(runs.map(kitOf)).size).toBe(4);
    });
  });
});
