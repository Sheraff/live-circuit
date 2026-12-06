import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { getPieceCells, rotateCellDef } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { CLOCKTOWER_SHIFT_TURN, THE_CLOCKTOWER } from "./l06_the_clocktower";

const HORIZON = 36;
const SHIFT = CLOCKTOWER_SHIFT_TURN;
const CHIMES = [4, 8, 12, 16, 20, 24, 28];

type Act = (s: CombatState) => CombatState;
type Part = [cost: number, act: Act];
type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;

function freshState(): CombatState {
  return createCombatState(THE_CLOCKTOWER, PIECE_DEFS);
}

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

const moveTo =
  (fx: number, fy: number, tx: number, ty: number, rotation: Rotation = 0, flipped = false): Act =>
  (s) => {
    const res = movePiece(s, PIECE_DEFS, pieceAt(s, fx, fy).instanceId, tx, ty, rotation, flipped);
    if (!res.ok) throw new Error(`Turn ${s.turn}: move (${fx}, ${fy}) → (${tx}, ${ty}) refused: ${res.reason}`);
    return res.state;
  };

const rotateAt =
  (x: number, y: number, steps: 1 | 3 = 1): Act =>
  (s) => {
    const res = rotatePiece(s, PIECE_DEFS, pieceAt(s, x, y).instanceId, steps);
    if (!res.ok) throw new Error(`Turn ${s.turn}: rotating (${x}, ${y}) refused: ${res.reason}`);
    return res.state;
  };

const removeAt =
  (x: number, y: number): Act =>
  (s) => {
    const res = removePiece(s, PIECE_DEFS, pieceAt(s, x, y).instanceId);
    if (!res.ok) throw new Error(`Turn ${s.turn}: removing (${x}, ${y}) refused: ${res.reason}`);
    return res.state;
  };

const seq =
  (...acts: Act[]): Act =>
  (s) =>
    acts.reduce((acc, act) => act(acc), s);

function merge(...scripts: Array<Record<number, Act>>): Record<number, Act> {
  const out: Record<number, Act> = {};
  for (const script of scripts) {
    for (const [k, act] of Object.entries(script)) {
      const t = Number(k);
      const prev = out[t];
      out[t] = prev ? seq(prev, act) : act;
    }
  }
  return out;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  trace: string[];
  playerHits: Array<[tick: number, raw: number, blocked: number]>;
  playerShields: Array<[tick: number, value: number]>;
  enemyShields: Array<[tick: number, value: number]>;
  rivalHits: Array<[tick: number, x: number, raw: number, blocked: number]>;
  retalProduces: Array<[tick: number, value: number]>;
  syncReleases: number;
  portalWarps: number;
  crossoverLaneAHits: number;
  crossoverLaneBHits: number;
  scriptEvents: ScriptEvent[];
}

function play(actions: Record<number, Act> = {}): RunLog {
  let state = freshState();
  const log: RunLog = {
    final: state,
    ticks: 0,
    trace: [],
    playerHits: [],
    playerShields: [],
    enemyShields: [],
    rivalHits: [],
    retalProduces: [],
    syncReleases: 0,
    portalWarps: 0,
    crossoverLaneAHits: 0,
    crossoverLaneBHits: 0,
    scriptEvents: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, THE_CLOCKTOWER);
    const t = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        log.trace.push(`t${t} ${e.sourceSide} col${e.x} hits ${e.raw} (blocked ${e.blocked})`);
        if (e.sourceSide === "player") log.playerHits.push([t, e.raw, e.blocked]);
        else log.rivalHits.push([t, e.x, e.raw, e.blocked]);
      }
      if (e.type === "shield") {
        if (e.side === "player") log.playerShields.push([t, e.value]);
        else log.enemyShields.push([t, e.value]);
      }
      if (e.type === "produce" && e.side === "enemy" && e.source === "retaliation") {
        log.retalProduces.push([t, e.value]);
      }
      if (e.type === "sync_release" && e.side === "player") log.syncReleases++;
      if (e.type === "portal_warp" && e.side === "player") log.portalWarps++;
      if (e.type === "script_event") log.scriptEvents.push(e);
    }
    state = r.nextState;
    for (const p of state.player.board.pieces) {
      if (p.defId === "crossover_bridge") {
        if (p.cellStates[0].orb) log.crossoverLaneAHits++;
        if (p.cellStates[0].secondaryOrb) log.crossoverLaneBHits++;
      }
    }
  }
  log.final = state;
  return log;
}

function timedBuild(parts: Part[], start = 1): Record<number, Act> {
  const out: Record<number, Act> = {};
  const queue = [...parts];
  for (let t = start; queue.length > 0; t++) {
    let mana = THE_CLOCKTOWER.playerMaxMana;
    const acts: Act[] = [];
    while (queue.length > 0 && queue[0][0] <= mana) {
      const [c, a] = queue.shift()!;
      mana -= c;
      acts.push(a);
    }
    if (acts.length > 0) out[t] = seq(...acts);
  }
  return out;
}

function pooledByTick(entries: Array<[tick: number, value: number]>): Array<[number, number]> {
  const byTick = new Map<number, number>();
  for (const [t, v] of entries) byTick.set(t, (byTick.get(t) ?? 0) + v);
  return [...byTick.entries()].sort((a, b) => a[0] - b[0]);
}

function expectCleanWin(r: RunLog) {
  expect(r.final.outcome).toBe("victory");
  expect(r.ticks).toBeGreaterThanOrEqual(18);
  expect(r.ticks).toBeLessThanOrEqual(28);
  expect(r.final.player.hp).toBeGreaterThanOrEqual(3);
  expect(r.final.enemy.hp).toBe(0);
}

// ---------------------------------------------------------------------------
// Player builds (5×5 open yard, unlocked Pulse Cores at (1,4) and (3,4))
// ---------------------------------------------------------------------------

/**
 * Banked ⛨ 8 Chime Shield (L3 Escapement pattern, 8 mana across Turns 1–2):
 *   Core B (3,4) [S] + Bin Core (2,3, rot 1: out E) [W] → Capacitor (3,3) [releases 8 on 5, 9, 13, 17, 21 …]
 *   → Straight Pipe (3,2) → Elbow (3,1, S→E) → Clamp (4,1, rot 1: in W) [⛨ 8 on 8, 12, 16, 20, 24!].
 */
const BANKED_SHIELD_8_PARTS: Part[] = [
  [2, place("pulse_core", 2, 3, 1)],
  [2, place("capacitor", 3, 3)],
  [1, place("straight_pipe", 3, 2)],
  [1, place("elbow_pipe", 3, 1)],
  [2, place("aegis_clamp", 4, 1, 1)],
];

/**
 * WIN 1 — FUSE CANNON + BANKED ⛨ 8 (static & Hint 3 literal):
 *   Core A (1,4) → Crossover (1,3) → Fuse Cannon (1,2)/(1,1) [d = 2 → hits 4 on 7, 11, 15, 19, 23, 27 = t ≡ 3 mod 4].
 *   Every 4-counterpunch lands on 8, 12, 16, 20, 24 (t ≡ 0 mod 4), stacking with the 4-Chime (4 + 4 = 8)
 *   straight into our banked ⛨ 8 shield!
 */
const FUSE_OFFENSE_PARTS: Part[] = [
  [1, place("crossover_bridge", 1, 3)],
  [3, place("fuse_cannon", 1, 2)],
];
const WIN_FUSE_STATIC = timedBuild([...BANKED_SHIELD_8_PARTS, ...FUSE_OFFENSE_PARTS]);

/** Literal Hint 3 turn-by-turn script. */
const HINT_3_LITERAL: Record<number, Act> = {
  1: seq(place("pulse_core", 2, 3, 1), place("capacitor", 3, 3)),
  2: seq(place("straight_pipe", 3, 2), place("elbow_pipe", 3, 1), place("aegis_clamp", 4, 1, 1)),
  3: seq(place("crossover_bridge", 1, 3), place("fuse_cannon", 1, 2)),
};

/**
 * WIN 2 — NO Fuse Cannon! Portal Re-Phased Capacitor → Rail Cannon + Banked ⛨ 8:
 *   Core A (1,4) → Portal In (1,3) → Portal Out (0,2) → Capacitor #2 (0,1) → Rail Cannon (0,0).
 *   Portal takes 0 extra ticks → arrives at Cap #2 on 4, 6, 8 … → hits 4 on 7, 11, 15, 19, 23, 27!
 */
const WIN_PORTAL_NO_FUSE = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [1, place("portal_in", 1, 3)],
  [1, place("portal_out", 0, 2)],
  [2, place("capacitor", 0, 1)],
  [2, place("rail_cannon", 0, 0)],
]);

/**
 * WIN 3 — NO Fuse Cannon! Static Sync Gate + Portal + Crossover + 2× Capacitor (wins on tick 27!):
 *   - Defense: Move Core A (1,4) → (2,4); Core A (2,4) & Core B (3,4) → Sync Gate (2,3)-(3,3) [releases 3, 5, 7 …]:
 *     - Right tine (3,3) → Straight Pipe (3,2) [4, 6, 8 …] → Capacitor #1 (3,1) [S in: 5, 7, 9 …] → Clamp (3,0) [⛨ 8 on 8, 12, 16, 20, 24!].
 *     - Left tine (2,3) → Portal In (2,2) [4, 6, 8 …] → Portal Out (2,1, rot 1: out E) [4, 6, 8 …] → Capacitor #1 (3,1) [W in: 5, 7, 9 …].
 *   - Offense: Bin Core (0,4, placed Turn 1!) → Crossover (0,3) → Capacitor #2 (0,2) → Rail Cannon (0,1)
 *     [hits 4 on 7, 11, 15, 19, 23, 27 = 24 damage on tick 27!].
 */
const WIN_SYNC_PORTAL_CROSSOVER: Record<number, Act> = {
  1: seq(moveTo(1, 4, 2, 4), place("pulse_core", 0, 4), place("crossover_bridge", 0, 3)),
  2: seq(place("sync_gate", 2, 3), place("portal_in", 2, 2), place("portal_out", 2, 1, 1)),
  3: seq(place("straight_pipe", 3, 2), place("capacitor", 3, 1)),
  4: seq(place("capacitor", 0, 2), place("aegis_clamp", 3, 0)),
  5: place("rail_cannon", 0, 1),
};

// ---------------------------------------------------------------------------
// Losing builds, Astra Bypass Regressions, & Adaptive Retunes
// ---------------------------------------------------------------------------

/** Phase 1 reflex / Naive every-odd-tick spam: Core A (1,4) → Rail Cannon (1,3) + banked ⛨ 8 shield. */
const NAIVE_SPAM_BANKED_8 = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [2, place("rail_cannon", 1, 3)],
]);

/** Naive every-odd-tick spam + unbanked ⛨ 2 shield on even ticks. */
const NAIVE_SPAM_UNBANKED_2 = timedBuild([
  [2, place("rail_cannon", 1, 3)],
  [1, place("straight_pipe", 3, 3)],
  [2, place("aegis_clamp", 3, 2)],
]);

/** Pure 3-core offense rush (zero shield): Core A → Rail Cannon + Core B & Bin Core → Fuse Cannon. */
const GREEDY_3_CORE_RUSH = timedBuild([
  [2, place("rail_cannon", 1, 3)],
  [2, place("pulse_core", 2, 2, 1)],
  [1, place("straight_pipe", 3, 3)],
  [3, place("fuse_cannon", 3, 2)],
]);

/** 2 cores attacking (Fuse Cannon = 8 on 7, 11, 15) + 1 core banked defense (⛨ 4 on 8, 12, 16). */
const TWO_CORE_FUSE_ONE_CORE_BANK = timedBuild([
  [2, place("pulse_core", 0, 3, 0)],
  [1, place("elbow_pipe", 0, 2)],
  [1, place("straight_pipe", 1, 3)],
  [3, place("fuse_cannon", 1, 2)],
  [2, place("capacitor", 3, 3)],
  [1, place("crossover_bridge", 3, 2)],
  [2, place("aegis_clamp", 3, 1)],
]);

/** Off-beat Fuse Cannon (t ≡ 1: hits 4 on 9, 13, 17 …) + banked ⛨ 8 on t ≡ 0 (8, 12, 16 …). */
const OFFBEAT_FUSE_T1_VS_BANKED_8 = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [2, place("capacitor", 1, 3)],
  [3, place("fuse_cannon", 1, 2)],
]);

/** Shutter-bouncing Fuse Cannon (d = 1: fires 4 on EVEN ticks 6, 10, 14… directly into ⛨ 4 Shutter). */
const SHUTTER_BOUNCE_FUSE = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [3, place("fuse_cannon", 1, 3)],
]);

/**
 * ASTRA BYPASS 1 REGRESSION (live-rotating dual-duty conduit attempt without Booster Coil).
 */
const ASTRA_ROTATING_CONDUIT_BYPASS: Record<number, Act> = {
  1: seq(moveTo(1, 4, 0, 2, 1), moveTo(3, 4, 2, 3, 0), place("straight_pipe", 2, 2, 0)),
  2: seq(place("aegis_clamp", 1, 2, 1), place("crossover_bridge", 3, 2, 1)),
  3: place("rail_cannon", 4, 2, 1),
  4: seq(moveTo(1, 2, 2, 1, 0), rotateAt(2, 2, 1)),
  5: rotateAt(2, 2, 3),
  6: rotateAt(2, 2, 1),
  7: rotateAt(2, 2, 3),
  8: rotateAt(2, 2, 1),
  9: rotateAt(2, 2, 3),
  10: rotateAt(2, 2, 1),
  11: rotateAt(2, 2, 3),
  12: rotateAt(2, 2, 1),
};

/** ASTRA BYPASS 2a REGRESSION: Early-Clamp on tick 4 then pivoting to banked ⛨ 8 misses tick 8. */
const ASTRA_EARLY_CLAMP_PIVOT: Record<number, Act> = {
  1: seq(place("rail_cannon", 1, 3), place("straight_pipe", 3, 3)),
  2: seq(place("aegis_clamp", 3, 2), place("pulse_core", 2, 3, 1)),
  5: seq(removeAt(3, 3), moveTo(3, 2, 4, 1, 1), place("capacitor", 3, 3), place("straight_pipe", 3, 2)),
  6: place("elbow_pipe", 3, 1),
};

/** ASTRA BYPASS 2b REGRESSION: Turn-16 Cannon swap into the ⛨ 8 defense lane slams into the even-tick ⛨ 4 Shutter. */
const ASTRA_T16_CANNON_SWAP = merge(NAIVE_SPAM_BANKED_8, {
  13: removeAt(1, 3),
  15: place("rail_cannon", 1, 3),
  16: seq(removeAt(4, 1), moveTo(1, 3, 4, 1, 1)),
});

/**
 * ASTRA BYPASS 3a REGRESSION (EXACT Tick-15 Elbow-Intercept trace):
 *   Intercepts the banked 8-orb ONE tile earlier at Elbow (2,0) on odd tick 15 (open Shutter!)
 *   after early-Clamp on tick 4 (6/8 HP) + spam on 3, 5, 7, 9, 11, 13 (12 dmg).
 *   At enemyMaxHp = 24, 12 + 8 = 20 < 24 (Enemy survives at 4/24 HP) and tick-16 Chime 4 + Retal 8 = 12 kills player!
 */
const ASTRA_T15_ELBOW_INTERCEPT: Record<number, Act> = {
  1: seq(place("pulse_core", 2, 3), place("capacitor", 2, 2)),
  2: seq(place("rail_cannon", 1, 3), place("straight_pipe", 3, 3)),
  3: place("aegis_clamp", 3, 2),
  4: moveTo(3, 4, 1, 2, 1),
  5: seq(moveTo(3, 3, 2, 1), moveTo(3, 2, 3, 0, 1), place("elbow_pipe", 2, 0)),
  15: seq(removeAt(2, 0), moveTo(1, 3, 2, 0)),
};

/**
 * ASTRA BYPASS 3b REGRESSION (Tick-19 Elbow-Intercept variant):
 *   Same early-Clamp + banked ⛨ 8 setup, but skips tick 13 (staying at 4/8 HP), hits ticks 15 & 17 (14 dmg total,
 *   2/8 HP after tick-18 Retal), then intercepts the banked 8-orb at (2,0) on odd tick 19.
 *   14 + 8 = 22 < 24 (Enemy survives at 2/24 HP) and tick-20 Chime 4 + Retal 8 = 12 kills player!
 */
const ASTRA_T19_ELBOW_INTERCEPT: Record<number, Act> = {
  1: seq(place("pulse_core", 2, 3), place("capacitor", 2, 2)),
  2: seq(place("rail_cannon", 1, 3), place("straight_pipe", 3, 3)),
  3: place("aegis_clamp", 3, 2),
  4: moveTo(3, 4, 1, 2, 1),
  5: seq(moveTo(3, 3, 2, 1), moveTo(3, 2, 3, 0, 1), place("elbow_pipe", 2, 0)),
  13: removeAt(1, 3),
  15: place("rail_cannon", 1, 3),
  19: seq(removeAt(2, 0), moveTo(1, 3, 2, 0)),
};

/**
 * ADAPTIVE 4A (Spam → Fuse Cannon, 1 turn):
 *   Start with Phase 1 naive spam (`Core A → Rail Cannon`) + banked `⛨ 8`. On turn 3, 6, or 7 (4/8 HP),
 *   OR even on turn 10 or 11 AFTER taking 1 off-beat counterpunch on tick 10 (2/8 HP), swap
 *   `Rail Cannon (1,3)` for `Crossover (1,3) + Fuse Cannon (1,2)` in ONE 4-mana turn!
 */
const adaptiveSpamToFuse = (clutchTurn: number) =>
  merge(NAIVE_SPAM_BANKED_8, {
    [clutchTurn]: seq(removeAt(1, 3), place("crossover_bridge", 1, 3), place("fuse_cannon", 1, 2)),
  });

/**
 * ADAPTIVE 4B (1-Edit Re-Phase from off-beat t ≡ 1 Fuse Cannon → t ≡ 3 Fuse Cannon):
 *   Start with `OFFBEAT_FUSE_T1_VS_BANKED_8` (`Capacitor #2 (1,3)` → `Fuse Cannon (1,2)` hitting `t ≡ 1`),
 *   which dies on tick 10 without adapting. Swap `Capacitor #2 (1,3)` → `Crossover (1,3)` (1 mana) on turn 3!
 */
const adaptiveOffbeatToOnbeat = (clutchTurn: number) =>
  merge(OFFBEAT_FUSE_T1_VS_BANKED_8, {
    [clutchTurn]: seq(removeAt(1, 3), place("crossover_bridge", 1, 3)),
  });

/**
 * ADAPTIVE 4C (NO Fuse Cannon! Spam → Portal + Capacitor → Rail Cannon retune on turns 6–7):
 *   Start with Phase 1 spam + banked `⛨ 8`, then on turn 6 swap `Rail Cannon` for
 *   `Portal In → Portal Out → Capacitor #2` (4 mana), and place `Rail Cannon` on turn 7 (2 mana).
 */
const ADAPTIVE_SPAM_TO_PORTAL_NO_FUSE = merge(NAIVE_SPAM_BANKED_8, {
  6: seq(removeAt(1, 3), place("portal_in", 1, 3), place("portal_out", 0, 2), place("capacitor", 0, 1)),
  7: place("rail_cannon", 0, 0),
});

// ---------------------------------------------------------------------------

describe("Arc 3 · L6 The Clocktower ★", () => {
  it("is tagged as Arc 3's mid-arc open milestone on an M (5×5) board", () => {
    expect(THE_CLOCKTOWER.id).toBe("arc3-06-the-clocktower");
    expect(THE_CLOCKTOWER.name).toBe("The Clocktower");
    expect(THE_CLOCKTOWER.subtitle).toBe("Set your own clock");
    expect(THE_CLOCKTOWER.arcId).toBe("arc-3");
    expect(THE_CLOCKTOWER.levelIndex).toBe(6);
    expect(THE_CLOCKTOWER.levelKind).toBe("mid");
    expect(THE_CLOCKTOWER.difficulty).toBe(3);
    expect(THE_CLOCKTOWER.hints).toHaveLength(3);
    expect(THE_CLOCKTOWER.hints?.[0]).toContain("every even tick starting on tick 4");
    expect([THE_CLOCKTOWER.boardWidth, THE_CLOCKTOWER.boardHeight]).toEqual([5, 5]);
    expect(THE_CLOCKTOWER.isLegacyTest).toBeFalsy();
  });

  describe("legality", () => {
    it("builds an open 5×5 yard with two UNLOCKED Pulse Cores, 4 mana, 8 vs 24 HP", () => {
      const s = freshState();
      expect(s.player.board.blockedCells ?? []).toEqual([]);
      expect(s.player.board.pieces).toHaveLength(2);
      expect(s.player.board.pieces[0]).toMatchObject({ defId: "pulse_core", x: 1, y: 4, rotation: 0 });
      expect(s.player.board.pieces[1]).toMatchObject({ defId: "pulse_core", x: 3, y: 4, rotation: 0 });
      for (const seed of s.player.board.pieces) expect(seed.locked).toBeFalsy();
      expect(s.player.mana).toBe(4);
      expect(s.player.hp).toBe(8);
      expect(s.enemy.hp).toBe(24);
    });

    it("offers a curated pure-timing Arc 3 Bin featuring Fuse Cannon, at most 1 Portal Out, ZERO Booster Coil / Arc 2 engines / Resonator / Cryo / Armor", () => {
      const bin = THE_CLOCKTOWER.playerTrayDefIds;
      expect(bin).toHaveLength(12);
      expect(PIECE_DEFS["fuse_cannon"].name).toBe("Fuse Cannon");
      expect(PIECE_DEFS["fuse_cannon"].cost).toBe(3);
      for (const id of [
        "fuse_cannon",
        "capacitor",
        "sync_gate",
        "portal_in",
        "portal_out",
        "crossover_bridge",
        "pulse_core",
        "rail_cannon",
        "aegis_clamp",
        "straight_pipe",
        "elbow_pipe",
      ]) {
        expect(bin).toContain(id);
      }
      expect(bin.filter((id) => id === "portal_out")).toHaveLength(1);
      for (const excluded of [
        "booster_coil",
        "boost_cannon",
        "boost_elbow",
        "shuttle_doubler",
        "pingpong_shuttle",
        "echo_frame",
        "momentum_straight",
        "momentum_elbow",
        "momentum_bar",
        "combiner",
        "skim_pipe",
        "resonator",
        "tuning_fork",
        "cryo_rail",
        "armor_block",
        "overclock_arm",
        "doubler",
      ]) {
        expect(bin, excluded).not.toContain(excluded);
      }
      const playerIds = new Set(PLAYER_PIECES.map((d) => d.id));
      for (const id of bin) expect(playerIds.has(id), id).toBe(true);
    });

    it("builds The Clocktower strictly from honest rivalTwin hardware (zero Cryo, zero Armor)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const placed = THE_CLOCKTOWER.scriptedEvents.flatMap((e) =>
        e.action.type === "place_piece" ? [e.action.piece.defId] : [],
      );
      const used = new Set([...THE_CLOCKTOWER.enemyInitialPieces.map((p) => p.defId), ...placed]);
      const twinOf: Record<string, string> = {
        enemy_emitter: "pulse_core",
        enemy_conduit: "straight_pipe",
        enemy_fuse_cannon: "fuse_cannon",
        enemy_adder: "booster_coil",
        enemy_barrier: "aegis_clamp",
        enemy_cannon: "rail_cannon",
        enemy_retaliation_core: "retaliation_core",
      };
      expect([...used].sort()).toEqual(Object.keys(twinOf).sort());
      for (const id of used) {
        expect(id).not.toMatch(/cryo|spacer|armor/);
        expect(rivalIds.has(id), id).toBe(true);
        expect(PIECE_DEFS[id].owner).toBe("enemy");
        expect(PIECE_DEFS[id].name).toBe(PIECE_DEFS[twinOf[id]].name);
        expect(PIECE_DEFS[id].cells).toHaveLength(PIECE_DEFS[twinOf[id]].cells.length);
      }
      expect(PIECE_DEFS["enemy_retaliation_core"].cells).toEqual(
        PIECE_DEFS["retaliation_core"].cells.map((c) => rotateCellDef(c, 2)),
      );
    });
  });

  describe("The Clocktower's rhythm and scripted Retaliation shift", () => {
    it("gives 3 grace ticks, chimes 4 on 4, 8, 12, 16 …, and holds a ⛨ 4 Shutter on EVERY even tick from tick 4 (open on ALL odd ticks)", () => {
      let s = freshState();
      const strikes = new Map<number, number>();
      const shields = new Map<number, number>();
      for (let t = 1; t <= 28; t++) {
        const res = stepTick(s, PIECE_DEFS, THE_CLOCKTOWER);
        expect(
          res.events.filter((e) => (e.type === "orb_spill" || e.type === "orb_clash") && e.side === "enemy"),
          `tick ${t}`,
        ).toEqual([]);
        for (const e of res.events) {
          if (e.type === "damage" && e.sourceSide === "enemy") strikes.set(t, (strikes.get(t) ?? 0) + e.raw);
          if (e.type === "shield" && e.side === "enemy") shields.set(t, (shields.get(t) ?? 0) + e.value);
        }
        s = { ...res.nextState, player: { ...res.nextState.player, hp: THE_CLOCKTOWER.playerMaxHp }, outcome: "ongoing" };
      }
      expect([...strikes.entries()]).toEqual(CHIMES.map((t) => [t, 4]));
      for (let t = 4; t <= 28; t += 2) expect(shields.get(t), `even tick ${t}`).toBe(4);
      for (let t = 1; t <= 27; t += 2) expect(shields.get(t) ?? 0, `odd tick ${t}`).toBe(0);
    });

    it("bolts on enemy_retaliation_core → cannon on turn 6 with ZERO removals and telegraphs +3 on turn 3", () => {
      expect(THE_CLOCKTOWER.scriptedEvents.filter((e) => e.action.type === "remove_piece")).toEqual([]);
      expect([...new Set(THE_CLOCKTOWER.scriptedEvents.map((e) => e.turn))]).toEqual([SHIFT]);

      const hasScript = (rs: ReturnType<typeof simulateAhead>) =>
        rs.some((r) => r.events.some((e) => e.type === "script_event"));
      let s = freshState();
      s = stepTick(s, PIECE_DEFS, THE_CLOCKTOWER).nextState; // turn 2
      expect(hasScript(simulateAhead(s, PIECE_DEFS, THE_CLOCKTOWER, 3))).toBe(false);
      s = stepTick(s, PIECE_DEFS, THE_CLOCKTOWER).nextState; // turn 3
      const ahead3 = simulateAhead(s, PIECE_DEFS, THE_CLOCKTOWER, 3);
      expect(hasScript(ahead3.slice(0, 2))).toBe(false);
      expect(hasScript(ahead3.slice(2))).toBe(true);

      while (s.turn < SHIFT) s = stepTick(s, PIECE_DEFS, THE_CLOCKTOWER).nextState;
      const retal = s.enemy.board.pieces.find((p) => p.instanceId === "a3l06-ct-retal-core")!;
      const [cell] = getPieceCells(retal, PIECE_DEFS[retal.defId]);
      expect({ x: cell.x, y: cell.y, kind: cell.cellDef.kind }).toEqual({ x: 2, y: 2, kind: "reactive_producer" });
      expect(cell.ports).toMatchObject({ S: "output" });
    });

    it("forecasts Retaliation counterpunches on the Time Spine (+2) right after turn 6", () => {
      let s = freshState();
      for (let t = 1; t <= 6; t++) {
        const act = HINT_3_LITERAL[t];
        if (act) s = act(s);
        s = stepTick(s, PIECE_DEFS, THE_CLOCKTOWER).nextState;
      }
      const ahead = simulateAhead(s, PIECE_DEFS, THE_CLOCKTOWER, 3);
      expect(ahead[0].events.some((e) => e.type === "produce" && e.side === "enemy" && e.source === "retaliation" && e.value === 4)).toBe(true);
      expect(ahead[1].events).toContainEqual(
        expect.objectContaining({ type: "damage", sourceSide: "enemy", x: 2, raw: 4, blocked: 4 }),
      );
    });
  });

  describe("losing lines & Astra adversarial bypass regressions", () => {
    it("passive play dies on tick 8 without scratching The Clocktower", () => {
      const r = play();
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
      expect(r.final.enemy.hp).toBe(24);
    });

    it("unshielded 3-core offense rush dies on tick 8 with The Clocktower standing", () => {
      const r = play(GREEDY_3_CORE_RUSH);
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
      expect(r.final.enemy.hp).toBeGreaterThan(0);
    });

    it("naive every-odd-tick spam dies to Retaliation against banked ⛨ 8 (t14) AND unbanked ⛨ 2 (t12)", () => {
      const r1 = play(NAIVE_SPAM_BANKED_8);
      expect(r1.final.outcome).toBe("defeat");
      expect(r1.ticks).toBe(14);
      expect(r1.final.enemy.hp).toBe(12);

      const r2 = play(NAIVE_SPAM_UNBANKED_2);
      expect(r2.final.outcome).toBe("defeat");
      expect(r2.ticks).toBe(12);
      expect(r2.final.enemy.hp).toBe(14);
    });

    it("2 cores on offense (Fuse Cannon 8) + 1 core banked defense (⛨ 4) dies on tick 8 to 4-Chime + 8-Retaliation", () => {
      const r = play(TWO_CORE_FUSE_ONE_CORE_BANK);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
      expect(r.final.enemy.hp).toBe(16);
    });

    it("off-beat Fuse Cannon loses: t ≡ 1 triggers unshielded Retaliation on t10; even ticks bounce off ⛨ 4 Shutter", () => {
      const r1 = play(OFFBEAT_FUSE_T1_VS_BANKED_8);
      expect(r1.final.outcome).toBe("defeat");
      expect(r1.ticks).toBe(10);
      expect(r1.final.enemy.hp).toBe(20);

      const r2 = play(SHUTTER_BOUNCE_FUSE);
      expect(r2.final.outcome).not.toBe("victory");
      expect(r2.final.enemy.hp).toBe(24);
      expect(r2.playerHits.length).toBeGreaterThan(0);
      expect(r2.playerHits.every(([, raw, blocked]) => raw === 4 && blocked === 4)).toBe(true);
    });

    it("ASTRA BYPASS 1 REGRESSION: live-rotating a shared conduit every turn MUST LOSE (no Booster Coil in Bin)", () => {
      expect(THE_CLOCKTOWER.playerTrayDefIds).not.toContain("booster_coil");
      const r = play(ASTRA_ROTATING_CONDUIT_BYPASS);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBeGreaterThan(0);
    });

    it("ASTRA BYPASS 2 REGRESSION: early-Clamp pivot (t8) AND Turn-16 Cannon swap into ⛨ 8 lane (t16) MUST LOSE", () => {
      const r1 = play(ASTRA_EARLY_CLAMP_PIVOT);
      expect(r1.final.outcome).toBe("defeat");
      expect(r1.ticks).toBe(8);
      expect(r1.final.enemy.hp).toBeGreaterThan(0);

      const r2 = play(ASTRA_T16_CANNON_SWAP);
      expect(r2.final.outcome).toBe("defeat");
      expect(r2.ticks).toBe(16);
      expect(r2.final.enemy.hp).toBe(8);
    });

    it("ASTRA BYPASS 3 REGRESSION: exact Tick-15 Elbow-intercept swap AND Tick-19 Elbow-intercept variant MUST LOSE", () => {
      const r15 = play(ASTRA_T15_ELBOW_INTERCEPT);
      expect(r15.final.outcome).toBe("defeat");
      expect(r15.ticks).toBe(16);
      expect(r15.final.enemy.hp).toBe(4);

      const r19 = play(ASTRA_T19_ELBOW_INTERCEPT);
      expect(r19.final.outcome).toBe("defeat");
      expect(r19.ticks).toBe(20);
      expect(r19.final.enemy.hp).toBe(2);
    });
  });

  describe("verified distinct winning archetypes (static & adaptive)", () => {
    it("WIN 1 — FUSE CANNON + BANKED ⛨ 8 (static) absorbs 4+4=8 on every chime and wins on tick 27 with 4/8 HP", () => {
      const r = play(WIN_FUSE_STATIC);
      expectCleanWin(r);
      expect(r.ticks).toBe(27);
      expect(r.final.player.hp).toBe(4);
      expect(r.playerHits.map(([t, raw]) => [t, raw])).toEqual([
        [7, 4],
        [11, 4],
        [15, 4],
        [19, 4],
        [23, 4],
        [27, 4],
      ]);
      expect(r.retalProduces).toEqual([
        [7, 4],
        [11, 4],
        [15, 4],
        [19, 4],
        [23, 4],
        [27, 4],
      ]);
      expect(pooledByTick(r.playerShields)).toEqual([
        [8, 8],
        [12, 8],
        [16, 8],
        [20, 8],
        [24, 8],
      ]);
      for (const t of [8, 12, 16, 20, 24]) {
        const hits = r.rivalHits.filter(([tick]) => tick === t);
        const totalRaw = hits.reduce((sum, [, , raw]) => sum + raw, 0);
        const totalBlocked = hits.reduce((sum, [, , , blocked]) => sum + blocked, 0);
        expect(totalRaw, `tick ${t}`).toBe(8);
        expect(totalBlocked, `tick ${t}`).toBe(8);
      }
    });

    it("literal Hint 3 replay wins cleanly on tick 27 with 4/8 HP", () => {
      const r = play(HINT_3_LITERAL);
      expectCleanWin(r);
      expect(r.ticks).toBe(27);
      expect(r.final.player.hp).toBe(4);
    });

    it("WIN 2 — NO Fuse Cannon (static Portal Re-Phased Capacitor → Rail Cannon + Banked ⛨ 8) wins on tick 27", () => {
      const r = play(WIN_PORTAL_NO_FUSE);
      expectCleanWin(r);
      expect(r.ticks).toBe(27);
      expect(r.final.player.hp).toBe(4);
      expect(r.portalWarps).toBeGreaterThan(0);
      expect(r.final.player.board.pieces.some((p) => p.defId === "fuse_cannon")).toBe(false);
    });

    it("WIN 3 — NO Fuse Cannon (static Sync Gate + Portal + Crossover + 2× Capacitor) wins on tick 27", () => {
      const r = play(WIN_SYNC_PORTAL_CROSSOVER);
      expectCleanWin(r);
      expect(r.ticks).toBe(27);
      expect(r.final.player.hp).toBe(4);
      expect(r.syncReleases).toBeGreaterThan(0);
      expect(r.portalWarps).toBeGreaterThan(0);
      expect(r.crossoverLaneAHits).toBeGreaterThan(0);
      expect(r.final.player.board.pieces.some((p) => p.defId === "fuse_cannon")).toBe(false);
      expect(r.playerHits.map(([t, raw]) => [t, raw])).toEqual([
        [7, 4],
        [11, 4],
        [15, 4],
        [19, 4],
        [23, 4],
        [27, 4],
      ]);
    });

    it.each([
      [3, 27, 4],
      [6, 27, 4],
      [7, 27, 4],
      [10, 27, 2],
      [11, 27, 2],
    ])("WIN 4A — ADAPTIVE (Spam → Fuse Cannon on turn %i) wins on tick %i with %i/8 HP", (turn, expectedTicks, expectedHp) => {
      const r = play(adaptiveSpamToFuse(turn));
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(expectedTicks);
      expect(r.final.player.hp).toBe(expectedHp);
      expect(r.final.enemy.hp).toBe(0);
    });

    it("WIN 4B — ADAPTIVE 1-EDIT RE-PHASE (off-beat Cap → Crossover on turn 3) wins on tick 27 with 4/8 HP", () => {
      const r = play(adaptiveOffbeatToOnbeat(3));
      expectCleanWin(r);
      expect(r.ticks).toBe(27);
      expect(r.final.player.hp).toBe(4);
    });

    it("WIN 4C — ADAPTIVE NO-FUSE RETUNE (Spam → Portal + Capacitor → Rail Cannon on turns 6–7) wins on tick 27 with 4/8 HP", () => {
      const r = play(ADAPTIVE_SPAM_TO_PORTAL_NO_FUSE);
      expectCleanWin(r);
      expect(r.ticks).toBe(27);
      expect(r.final.player.hp).toBe(4);
      expect(r.portalWarps).toBeGreaterThan(0);
      expect(r.final.player.board.pieces.some((p) => p.defId === "fuse_cannon")).toBe(false);
    });

    it("the winning archetypes are genuinely distinct (Fuse Cannon vs Portal No-Fuse vs Sync+Portal+Crossover)", () => {
      const w1 = play(WIN_FUSE_STATIC);
      const w2 = play(WIN_PORTAL_NO_FUSE);
      const w3 = play(WIN_SYNC_PORTAL_CROSSOVER);
      expect(w1.portalWarps).toBe(0);
      expect(w1.syncReleases).toBe(0);
      expect(w2.portalWarps).toBeGreaterThan(0);
      expect(w2.syncReleases).toBe(0);
      expect(w3.syncReleases).toBeGreaterThan(0);
      expect(w3.portalWarps).toBeGreaterThan(0);
    });

    it("natural build orders of Hint 3 and 1-turn hesitation win cleanly within 18–28t", () => {
      const rDefFirst = play(timedBuild([...BANKED_SHIELD_8_PARTS, ...FUSE_OFFENSE_PARTS], 1));
      expectCleanWin(rDefFirst);
      expect(rDefFirst.ticks).toBe(27);
      expect(rDefFirst.final.player.hp).toBe(4);

      const rest: Part[] = [
        [2, place("capacitor", 3, 3)],
        [1, place("straight_pipe", 3, 2)],
        [1, place("elbow_pipe", 3, 1)],
        [2, place("aegis_clamp", 4, 1, 1)],
        ...FUSE_OFFENSE_PARTS,
      ];
      const perms: Part[][] = [];
      const permute = (items: Part[], acc: Part[]) => {
        if (items.length === 0) {
          perms.push(acc);
          return;
        }
        items.forEach((p, i) => permute([...items.slice(0, i), ...items.slice(i + 1)], [...acc, p]));
      };
      permute(rest, []);
      expect(perms).toHaveLength(720);
      let wins = 0;
      for (const order of perms) {
        const script = timedBuild([[2, place("pulse_core", 2, 3, 1)], ...order], 1);
        const r = play(script);
        if (r.final.outcome === "victory" && r.ticks <= 28) wins++;
      }
      expect(wins).toBeGreaterThanOrEqual(400);

      // 1-turn hesitation: placing offense on Turn 2 and defense on Turns 3–4 still wins on tick 27 with 2/8 HP!
      const delayedOffenseFirst: Record<number, Act> = {
        2: seq(place("crossover_bridge", 1, 3), place("fuse_cannon", 1, 2)),
        3: seq(place("pulse_core", 2, 3, 1), place("capacitor", 3, 3)),
        4: seq(place("straight_pipe", 3, 2), place("elbow_pipe", 3, 1), place("aegis_clamp", 4, 1, 1)),
      };
      const rDelayed = play(delayedOffenseFirst);
      expect(rDelayed.final.outcome).toBe("victory");
      expect(rDelayed.ticks).toBe(27);
      expect(rDelayed.final.player.hp).toBe(2);
      expect(rDelayed.final.enemy.hp).toBe(0);
    });
  });
});
