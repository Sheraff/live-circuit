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
  portalWarps: number;
  wrapperEchoes: Array<[tick: number, value: number]>;
  crossoverLaneAHits: number;
  crossoverLaneBHits: number;
  crossoverOverlapTicks: number[];
  playerSpills: number;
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
    portalWarps: 0,
    wrapperEchoes: [],
    crossoverLaneAHits: 0,
    crossoverLaneBHits: 0,
    crossoverOverlapTicks: [],
    playerSpills: 0,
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
      if (e.type === "portal_warp" && e.side === "player") log.portalWarps++;
      if (e.type === "wrapper_echo" && e.side === "player") log.wrapperEchoes.push([t, e.value]);
      if (e.type === "orb_spill" && e.side === "player") log.playerSpills++;
      if (e.type === "script_event") log.scriptEvents.push(e);
    }
    state = r.nextState;
    for (const p of state.player.board.pieces) {
      if (p.defId === "crossover_bridge") {
        const hasA = Boolean(p.cellStates[0].orb);
        const hasB = Boolean(p.cellStates[0].secondaryOrb);
        if (hasA) log.crossoverLaneAHits++;
        if (hasB) log.crossoverLaneBHits++;
        if (hasA && hasB) log.crossoverOverlapTicks.push(t);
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

function expectCleanWin(r: RunLog, maxTicks = 26) {
  expect(r.final.outcome).toBe("victory");
  expect(r.ticks).toBeGreaterThanOrEqual(18);
  expect(r.ticks).toBeLessThanOrEqual(maxTicks);
  expect(r.final.player.hp).toBeGreaterThanOrEqual(4);
  expect(r.final.enemy.hp).toBe(0);
}

// ---------------------------------------------------------------------------
// Player builds (100% open 5×5 yard, two unlocked Pulse Cores at (1,4) & (3,4))
// ---------------------------------------------------------------------------

/**
 * Banked ⛨ 8 Chime Shield (straight vertical tower up col 3, 8 mana across Turns 1–2):
 *   Core B (3,4) [S] + Bin Core (2,3, rot 1: out E) [W] → Capacitor (3,3) [releases 8 on 5, 9, 13, 17 …]
 *   → Straight Pipe (3,2) → Straight Pipe (3,1) → Aegis Clamp (3,0) [⛨ 8 on 8, 12, 16, 20!].
 */
const BANKED_SHIELD_8_PARTS: Part[] = [
  [2, place("pulse_core", 2, 3, 1)],
  [2, place("capacitor", 3, 3)],
  [1, place("straight_pipe", 3, 2)],
  [1, place("straight_pipe", 3, 1)],
  [2, place("aegis_clamp", 3, 0)],
];

/**
 * WIN 1 — STRAIGHT PIPES + FUSE CANNON (static & Hint 3 literal; 12 mana across 3 turns):
 *   Defense up col 3 (⛨ 8 on 8, 12, 16, 20);
 *   Offense: Core A (1,4) → Straight Pipe (1,3) → Fuse Cannon (1,2)/(1,1) [hits 4 on 7, 11, 15, 19, 23].
 */
const FUSE_OFFENSE_PARTS: Part[] = [
  [1, place("straight_pipe", 1, 3)],
  [3, place("fuse_cannon", 1, 2)],
];
const WIN_FUSE_STATIC = timedBuild([...BANKED_SHIELD_8_PARTS, ...FUSE_OFFENSE_PARTS]);

/** Literal Hint 3 turn-by-turn script. */
const HINT_3_LITERAL: Record<number, Act> = {
  1: seq(place("pulse_core", 2, 3, 1), place("capacitor", 3, 3)),
  2: seq(place("straight_pipe", 3, 2), place("straight_pipe", 3, 1), place("aegis_clamp", 3, 0)),
  3: seq(place("straight_pipe", 1, 3), place("fuse_cannon", 1, 2)),
};

/**
 * WIN 2 — COMPACT 2-LANE CROSSOVER + FUSE CANNON (optional compact weave, 11 mana across 3 turns):
 *   Defense (⛨ 8 on 8, 12, 16, 20):
 *     Core B (3,4) [S] + Bin Core (4,3, rot 3: out W) [E] → Capacitor (3,3, rot 3: out W)
 *     → Straight Pipe (2,3, rot 3) → Crossover (1,3, rot 3: lane A E→W) → Aegis Clamp (0,3, rot 3).
 *   Offense (4 on 7, 11, 15, 19, 23):
 *     Core A (1,4) → Crossover (1,3, rot 3: lane B S→N) → Fuse Cannon (1,2)/(1,1).
 *   Both live lanes cross Crossover (1,3) simultaneously on ticks 7, 11, 15, 19, 23!
 */
const WIN_CROSSOVER_COMPACT = timedBuild([
  [2, place("pulse_core", 4, 3, 3)],
  [2, place("capacitor", 3, 3, 3)],
  [1, place("straight_pipe", 2, 3, 3)],
  [1, place("crossover_bridge", 1, 3, 3)],
  [2, place("aegis_clamp", 0, 3, 3)],
  [3, place("fuse_cannon", 1, 2)],
]);

/**
 * Column-1 vertical banked ⛨ 8 defense (mirror of col-3 defense):
 *   Core A (1,4) [S] + Bin Core (0,3, rot 1: out E) [W] → Cap (1,3) → Pipe (1,2) → Pipe (1,1) → Clamp (1,0).
 */
const COL1_SHIELD_8_PARTS: Part[] = [
  [2, place("pulse_core", 0, 3, 1)],
  [2, place("capacitor", 1, 3)],
  [1, place("straight_pipe", 1, 2)],
  [1, place("straight_pipe", 1, 1)],
  [2, place("aegis_clamp", 1, 0)],
];

/**
 * WIN 3A — PORTAL RE-PHASE + FUSE CANNON (optional warp, zero Crossover):
 *   Defense up col 1 + Core B (3,4) → Portal In (3,3) ⟹ Portal Out (2,1, rot 1) → Fuse Cannon (3,1)/(3,0).
 */
const WIN_PORTAL_FUSE = timedBuild([
  ...COL1_SHIELD_8_PARTS,
  [1, place("portal_in", 3, 3)],
  [1, place("portal_out", 2, 1, 1)],
  [3, place("fuse_cannon", 3, 1)],
]);

/**
 * WIN 3B — NO FUSE CANNON: PORTAL RE-PHASE + CAPACITOR #2 → RAIL CANNON:
 *   Defense up col 1 + Core B (3,4) → Portal In (3,3) ⟹ Portal Out (2,1, rot 1) → Cap #2 (3,1) → Rail Cannon (3,0).
 */
const WIN_PORTAL_NO_FUSE = timedBuild([
  ...COL1_SHIELD_8_PARTS,
  [1, place("portal_in", 3, 3)],
  [1, place("portal_out", 2, 1, 1)],
  [2, place("capacitor", 3, 1)],
  [2, place("rail_cannon", 3, 0)],
]);

// ---------------------------------------------------------------------------
// Losing builds & Adaptive Retunes
// ---------------------------------------------------------------------------

/** Phase 1 reflex / Naive every-odd-tick spam: Core A (1,4) → Rail Cannon (1,3) + col-3 banked ⛨ 8. */
const NAIVE_SPAM_BANKED_8 = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [2, place("rail_cannon", 1, 3)],
]);

/** Phase 1 reflex on col 3: Core B (3,4) → Rail Cannon (3,3) + col-1 banked ⛨ 8. */
const NAIVE_SPAM_COL1_BANKED_8 = timedBuild([
  ...COL1_SHIELD_8_PARTS,
  [2, place("rail_cannon", 3, 3)],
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
  [1, place("elbow_pipe", 0, 2, 0)],
  [1, place("straight_pipe", 1, 3)],
  [3, place("fuse_cannon", 1, 2)],
  [2, place("capacitor", 3, 3)],
  [1, place("straight_pipe", 3, 2)],
  [1, place("straight_pipe", 3, 1)],
  [2, place("aegis_clamp", 3, 0)],
]);

/** Off-beat Fuse Cannon (t ≡ 1: hits 4 on 9, 13, 17 …) + banked ⛨ 8 on t ≡ 0 (8, 12, 16 …). */
const OFFBEAT_FUSE_T1_VS_BANKED_8 = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [2, place("capacitor", 1, 3)],
  [3, place("fuse_cannon", 1, 2)],
]);

/** Shutter-bouncing Fuse Cannon (k_in = 0: fires 4 on EVEN ticks 6, 10, 14… directly into ⛨ 4 Shutter). */
const SHUTTER_BOUNCE_FUSE = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [3, place("fuse_cannon", 1, 3)],
]);

/** Rotating dual-duty conduit attempt without Booster Coil (still loses cleanly). */
const ROTATING_CONDUIT_WITHOUT_BOOSTER: Record<number, Act> = {
  1: seq(moveTo(1, 4, 0, 2, 1), moveTo(3, 4, 2, 3, 0), place("straight_pipe", 2, 2, 0)),
  2: seq(place("aegis_clamp", 1, 2, 1), place("straight_pipe", 3, 2, 1)),
  3: place("rail_cannon", 4, 2, 1),
  4: seq(moveTo(1, 2, 2, 1, 0), rotateAt(2, 2, 1)),
  5: rotateAt(2, 2, 3),
  6: rotateAt(2, 2, 1),
  7: rotateAt(2, 2, 3),
  8: rotateAt(2, 2, 1),
  9: rotateAt(2, 2, 3),
  10: rotateAt(2, 2, 1),
};

/**
 * Early-Clamp-swap + naive spam attempt: uses Core A (1,4) to raise ⛨ 2 on tick 4 (halving the
 * opening chime to 8/10 HP) while building col-3 banked ⛨ 8, then moves Aegis Clamp onto `(3,0)`
 * on Turn 5 and starts naive odd-tick spam (`Rail Cannon (1,3)`) on Core A. Skipping tick 3 pushes
 * the 10th 2-shot to tick 23 — AFTER tick 22's unshielded 2-counterpunch finishes the player!
 */
const EARLY_CLAMP_SWAP_NAIVE_SPAM: Record<number, Act> = {
  1: seq(place("pulse_core", 2, 3, 1), place("capacitor", 3, 3)),
  2: seq(place("straight_pipe", 1, 3), place("aegis_clamp", 1, 2), place("straight_pipe", 3, 2)),
  3: place("straight_pipe", 3, 1),
  5: seq(moveTo(1, 2, 3, 0, 0), removeAt(1, 3), place("rail_cannon", 1, 3)),
};

/**
 * NOTE ON ASTRA'S LIVE-MICRO / LATE ELBOW-INTERCEPT CASH-OUTS (Lane 2 margin policy):
 *   Previously L06 squeezed HP down to 8 vs 24 solely to kill multi-turn live-micro cash-outs
 *   (e.g. tick-15 / tick-19 Elbow-intercept Cannon swaps after early-Clamp setup). Relaxing HP to
 *   10 vs 20 gives every intended static & adaptive line a comfortable 4–6/10 HP (40–60%) margin
 *   and snappy 23-tick finish while keeping all static mistakes and naive-spam lines cleanly blocked.
 *   We intentionally do NOT squeeze HP back down to police late multi-turn live micro; Booster Coil
 *   remains excluded so static 1-core `Booster → Cap` ⛨ 8 skips stay impossible.
 */

/**
 * ADAPTIVE 4A (Spam → Fuse Cannon in 1 turn):
 *   Start with Phase 1 naive spam (`Core A → Rail Cannon (1,3)`) + banked `⛨ 8`.
 *   On turn 3, 6, 7, 10, or 11, swap `Rail Cannon (1,3)` for `Pipe (1,3) + Fuse Cannon (1,2)` in ONE 4-mana turn!
 */
const adaptiveSpamToFuse = (clutchTurn: number) =>
  merge(NAIVE_SPAM_BANKED_8, {
    [clutchTurn]: seq(removeAt(1, 3), place("straight_pipe", 1, 3), place("fuse_cannon", 1, 2)),
  });

/**
 * ADAPTIVE 4B (1-Edit Re-Phase from off-beat t ≡ 1 Fuse Cannon → t ≡ 3 Fuse Cannon):
 *   Swap `Capacitor #2 (1,3)` → `Straight Pipe (1,3)` (1 mana!) on turn 3 (tick 23) or turn 6 (tick 27)!
 */
const adaptiveOffbeatToOnbeat = (clutchTurn: number) =>
  merge(OFFBEAT_FUSE_T1_VS_BANKED_8, {
    [clutchTurn]: seq(removeAt(1, 3), place("straight_pipe", 1, 3)),
  });

/**
 * ADAPTIVE 4C (NO Fuse Cannon! Spam → Portal + Cap #2 → Rail Cannon on turns 6–7):
 *   Start with col-1 banked `⛨ 8` + `Core B (3,4) → Rail Cannon (3,3)`, then on turn 6 swap
 *   `Rail Cannon (3,3)` for `Portal In (3,3) + Portal Out (2,1, rot 1) + Cap #2 (3,1)` (4 mana)
 *   and place `Rail Cannon (3,0)` on turn 7 (2 mana).
 */
const ADAPTIVE_SPAM_TO_PORTAL_NO_FUSE = merge(NAIVE_SPAM_COL1_BANKED_8, {
  6: seq(removeAt(3, 3), place("portal_in", 3, 3), place("portal_out", 2, 1, 1), place("capacitor", 3, 1)),
  7: place("rail_cannon", 3, 0),
});

// ---------------------------------------------------------------------------
// Echo Frame sibling builds (static, adaptive, ablation & anti-cheese)
// ---------------------------------------------------------------------------

/**
 * WIN 5A — STATIC ECHO FRAME DEFENSE (explicit 5-turn static build, 0 live micro):
 *   Defense (⛨ 4 on tick 8, ⛨ 8 on 12, 16, 20, 24):
 *     Core B (3,4) → Echo Frame (3,3) wrapping Straight Pipe (3,2) [returning 2-echoes merge at +IN
 *     into 4-orbs on 8, 12, 16, 20, 24] → Capacitor (3,0, rot 3) ← Bin Core (4,0, rot 3) →
 *     Straight Pipe (2,0, rot 3) → Straight Pipe (1,0, rot 3) → Aegis Clamp (0,0, rot 3).
 *   Offense (4 on 11, 15, 19, 23, 27):
 *     Core A (1,4) → Elbow (1,3, rot 0: S→E) → Elbow (2,3, rot 1, flipped: W→N) →
 *     Crossover (2,2, rot 0: S→N) → Fuse Cannon (2,1, rot 3: in S, fires W into (1,1)).
 */
const WIN_ECHO_DEFENSE_STATIC: Record<number, Act> = {
  1: seq(place("pulse_core", 4, 0, 3), place("capacitor", 3, 0, 3)),
  2: seq(place("straight_pipe", 2, 0, 3), place("straight_pipe", 1, 0, 3), place("aegis_clamp", 0, 0, 3)),
  3: seq(place("echo_frame", 3, 3), place("straight_pipe", 3, 2)),
  4: seq(place("elbow_pipe", 1, 3, 0), place("elbow_pipe", 2, 3, 1, true), place("crossover_bridge", 2, 2, 0)),
  5: place("fuse_cannon", 2, 1, 3),
};

/** Pure single-card deletion of `echo_frame` from WIN 5A (identical turn schedule for every other piece). */
const WIN_ECHO_DEFENSE_STATIC_NO_ECHO: Record<number, Act> = {
  ...WIN_ECHO_DEFENSE_STATIC,
  3: place("straight_pipe", 3, 2),
};

/**
 * WIN 5B — STATIC ECHO FRAME OFFENSE (NO Fuse Cannon, NO 2nd Capacitor, NO Portal!):
 *   Defense up col 3 (⛨ 8 on 8, 12, 16, 20, 24);
 *   Offense: Core A (1,4) → Echo Frame (1,3) wrapping Straight Pipe (1,2) [+IN echo-merges 2+2=4] →
 *   Elbow (1,0, S→W) → Elbow (0,0, E→S) → Crossover (0,1, rot 2: N→S) → Rail Cannon (0,2, rot 2)
 *   [fires 4 on 11, 15, 19, 23, 27].
 */
const WIN_ECHO_OFFENSE_STATIC = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [3, place("echo_frame", 1, 3)],
  [1, place("straight_pipe", 1, 2)],
  [1, place("elbow_pipe", 1, 0, 0, true)],
  [1, place("elbow_pipe", 0, 0, 3, true)],
  [1, place("crossover_bridge", 0, 1, 2)],
  [2, place("rail_cannon", 0, 2, 2)],
]);

/**
 * WIN 5C — ADAPTIVE ECHO FRAME DEFENSE (Turn-1 early chip + Turn-6 Shift swap → tick 23, 6/10 HP):
 *   Chips 2 on ticks 3 & 5 (before Turn-6 Retaliation), builds Echo Frame banked ⛨ 8 defense, then
 *   swaps Rail Cannon (1,3) for Crossover (1,3) + Fuse Cannon (1,2) on Turn 6 (4 on 11, 15, 19, 23).
 */
const WIN_ECHO_DEFENSE_ADAPTIVE: Record<number, Act> = {
  1: seq(place("rail_cannon", 1, 3), place("pulse_core", 4, 0, 3)),
  2: seq(place("capacitor", 3, 0, 3), place("straight_pipe", 2, 0, 3), place("straight_pipe", 1, 0, 3)),
  3: seq(place("echo_frame", 3, 3), place("straight_pipe", 3, 2)),
  4: place("aegis_clamp", 0, 0, 3),
  6: seq(removeAt(1, 3), place("crossover_bridge", 1, 3), place("fuse_cannon", 1, 2)),
};

/** Pure single-card deletion of `echo_frame` from WIN 5C (identical turn schedule for every other piece). */
const WIN_ECHO_DEFENSE_ADAPTIVE_NO_ECHO: Record<number, Act> = {
  ...WIN_ECHO_DEFENSE_ADAPTIVE,
  3: place("straight_pipe", 3, 2),
};

/** Anti-cheese: 1-core Echo Frame(Capacitor) → Rail Cannon pierces even-tick ⛨ 4 Shutter (8-4=4 on t12, t20), triggering unshielded Retaliation! */
const ECHO_CAP_SHUTTER_PIERCE = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [3, place("echo_frame", 1, 3)],
  [2, place("capacitor", 1, 2)],
  [2, place("rail_cannon", 1, 0)],
]);

/** Anti-cheese: 1-core Echo Frame(Capacitor) → Aegis Clamp (⛨ 8 only every 8t) trying to skip 2-core defense. */
const ECHO_CAP_ONE_CORE_SHIELD = timedBuild([
  [3, place("echo_frame", 3, 3)],
  [2, place("capacitor", 3, 2)],
  [2, place("aegis_clamp", 3, 0)],
  [2, place("pulse_core", 0, 3, 1)],
  [1, place("straight_pipe", 1, 3)],
  [3, place("fuse_cannon", 1, 2)],
]);

/** Anti-cheese: Echo Frame(Pipe) directly into Rail Cannon fires 4 on even ticks (8, 12, 16…) straight into ⛨ 4 Shutter. */
const ECHO_PIPE_SHUTTER_BOUNCE = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [3, place("echo_frame", 1, 3)],
  [1, place("straight_pipe", 1, 2)],
  [2, place("rail_cannon", 1, 0)],
]);

/** Anti-cheese: Echo Frame(Pipe) off-beat t ≡ 1 (9, 13…) triggers unshielded 4-Retaliation on t10, t14. */
const ECHO_PIPE_OFFBEAT_T1 = timedBuild([
  ...BANKED_SHIELD_8_PARTS,
  [3, place("echo_frame", 1, 3)],
  [1, place("straight_pipe", 1, 2)],
  [1, place("elbow_pipe", 1, 0, 0, true)],
  [2, place("rail_cannon", 0, 0, 3)],
]);

/** Anti-cheese: static 2-core Echo Frame(Capacitor) → Rail Cannon (12 on even t10 / odd t11, or 16 on odd t13) dies to Retaliation. */
const ECHO_CAP_2CORE_EVEN_12 = timedBuild([
  [2, place("pulse_core", 2, 2, 1)],
  [2, place("capacitor", 3, 2)],
  [3, place("echo_frame", 3, 3)],
  [2, place("rail_cannon", 3, 0)],
  [1, place("straight_pipe", 1, 3)],
  [2, place("aegis_clamp", 1, 2)],
]);
const ECHO_CAP_2CORE_ODD_12 = timedBuild([
  [2, place("pulse_core", 2, 2, 1)],
  [2, place("capacitor", 3, 2)],
  [3, place("echo_frame", 3, 3)],
  [1, place("elbow_pipe", 3, 0, 0)],
  [2, place("rail_cannon", 4, 0, 1)],
  [1, place("straight_pipe", 1, 3)],
  [2, place("aegis_clamp", 1, 2)],
]);
const ECHO_CAP_2CORE_ODD_16: Record<number, Act> = {
  1: seq(place("capacitor", 3, 2), place("aegis_clamp", 1, 2)),
  2: seq(place("pulse_core", 2, 2, 1), place("straight_pipe", 1, 3)),
  3: seq(place("echo_frame", 3, 3), place("elbow_pipe", 3, 0, 0)),
  4: place("rail_cannon", 4, 0, 1),
};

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
    const announcements = [...new Set(THE_CLOCKTOWER.scriptedEvents.map((e) => e.announcement))];
    for (const text of [...(THE_CLOCKTOWER.hints ?? []), THE_CLOCKTOWER.description, ...announcements]) {
      expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text).not.toMatch(/\b(col|column|row)\s*\d+/i);
      expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
      expect(text).not.toMatch(/\b[NSEW]\s*(?:→|->|&)\s*[NSEW]\b/);
      expect(text).not.toMatch(/\b(time\s*spine|Tab)\b/i);
    }
    expect([THE_CLOCKTOWER.boardWidth, THE_CLOCKTOWER.boardHeight]).toEqual([5, 5]);
    expect(THE_CLOCKTOWER.isLegacyTest).toBeFalsy();
  });

  describe("legality", () => {
    it("builds a 100% open 5×5 yard with two UNLOCKED Pulse Cores, 4 mana, 10 vs 20 HP", () => {
      const s = freshState();
      expect(s.player.board.blockedCells ?? []).toEqual([]);
      expect(s.player.board.pieces).toHaveLength(2);
      expect(s.player.board.pieces[0]).toMatchObject({ defId: "pulse_core", x: 1, y: 4, rotation: 0 });
      expect(s.player.board.pieces[1]).toMatchObject({ defId: "pulse_core", x: 3, y: 4, rotation: 0 });
      for (const seed of s.player.board.pieces) expect(seed.locked).toBeFalsy();
      expect(s.player.mana).toBe(4);
      expect(s.player.hp).toBe(10);
      expect(s.enemy.hp).toBe(20);
    });

    it("offers a curated pure-timing Arc 3 Bin featuring Fuse Cannon, Echo Frame, generous pipes, Crossover, Portal, ZERO Sync Gate / Booster Coil / other compounding engines / Cryo / Armor", () => {
      const bin = THE_CLOCKTOWER.playerTrayDefIds;
      expect(bin).toHaveLength(15);
      expect(PIECE_DEFS["fuse_cannon"].name).toBe("Fuse Cannon");
      expect(PIECE_DEFS["fuse_cannon"].cost).toBe(3);
      expect(PIECE_DEFS["echo_frame"].name).toBe("Echo Frame");
      expect(PIECE_DEFS["echo_frame"].cost).toBe(3);
      for (const id of [
        "fuse_cannon",
        "echo_frame",
        "capacitor",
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
      expect(bin.filter((id) => id === "echo_frame")).toHaveLength(1);
      expect(bin.filter((id) => id === "portal_out")).toHaveLength(1);
      expect(bin.filter((id) => id === "straight_pipe")).toHaveLength(3);
      expect(bin.filter((id) => id === "elbow_pipe")).toHaveLength(2);
      for (const excluded of [
        "sync_gate",
        "booster_coil",
        "boost_cannon",
        "boost_elbow",
        "shuttle_doubler",
        "pingpong_shuttle",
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

  describe("losing lines", () => {
    it("passive play dies on tick 12 without scratching The Clocktower", () => {
      const r = play();
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(r.final.enemy.hp).toBe(20);
    });

    it("unshielded 3-core offense rush dies on tick 8 with The Clocktower standing", () => {
      const r = play(GREEDY_3_CORE_RUSH);
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
      expect(r.final.enemy.hp).toBeGreaterThan(0);
    });

    it("naive every-odd-tick spam dies to Retaliation against banked ⛨ 8 (t18) AND unbanked ⛨ 2 (t12)", () => {
      const r1 = play(NAIVE_SPAM_BANKED_8);
      expect(r1.final.outcome).toBe("defeat");
      expect(r1.ticks).toBe(18);
      expect(r1.final.enemy.hp).toBe(4);

      const r2 = play(NAIVE_SPAM_UNBANKED_2);
      expect(r2.final.outcome).toBe("defeat");
      expect(r2.ticks).toBe(12);
      expect(r2.final.enemy.hp).toBeGreaterThan(0);
    });

    it("2 cores on offense (Fuse Cannon 8) + 1 core banked defense (⛨ 4) dies on tick 8 to 4-Chime + 8-Retaliation", () => {
      const r = play(TWO_CORE_FUSE_ONE_CORE_BANK);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
      expect(r.final.enemy.hp).toBe(12);
    });

    it("off-beat Fuse Cannon loses: t ≡ 1 triggers unshielded Retaliation on t14; even ticks bounce off ⛨ 4 Shutter", () => {
      const r1 = play(OFFBEAT_FUSE_T1_VS_BANKED_8);
      expect(r1.final.outcome).toBe("defeat");
      expect(r1.ticks).toBe(14);
      expect(r1.final.enemy.hp).toBe(12);

      const r2 = play(SHUTTER_BOUNCE_FUSE);
      expect(r2.final.outcome).not.toBe("victory");
      expect(r2.final.enemy.hp).toBe(20);
      expect(r2.playerHits.length).toBeGreaterThan(0);
      expect(r2.playerHits.every(([, raw, blocked]) => raw === 4 && blocked === 4)).toBe(true);
    });

    it("rotating a shared conduit without Booster Coil AND early-Clamp-swap naive spam both lose cleanly", () => {
      expect(THE_CLOCKTOWER.playerTrayDefIds).not.toContain("booster_coil");
      const r1 = play(ROTATING_CONDUIT_WITHOUT_BOOSTER);
      expect(r1.final.outcome).toBe("defeat");
      expect(r1.final.enemy.hp).toBeGreaterThan(0);

      const r2 = play(EARLY_CLAMP_SWAP_NAIVE_SPAM);
      expect(r2.final.outcome).toBe("defeat");
      expect(r2.final.enemy.hp).toBeGreaterThan(0);
    });

    it("strict single-card deletions from Hint 3 (dropping fuse_cannon, pulse_core, capacitor, or aegis_clamp) all lose cleanly", () => {
      const labeled: Array<{ defId: string; part: Part }> = [
        { defId: "pulse_core", part: BANKED_SHIELD_8_PARTS[0] },
        { defId: "capacitor", part: BANKED_SHIELD_8_PARTS[1] },
        { defId: "straight_pipe", part: BANKED_SHIELD_8_PARTS[2] },
        { defId: "straight_pipe", part: BANKED_SHIELD_8_PARTS[3] },
        { defId: "aegis_clamp", part: BANKED_SHIELD_8_PARTS[4] },
        { defId: "straight_pipe", part: FUSE_OFFENSE_PARTS[0] },
        { defId: "fuse_cannon", part: FUSE_OFFENSE_PARTS[1] },
      ];
      for (const dropId of ["fuse_cannon", "pulse_core", "capacitor", "aegis_clamp"] as const) {
        const ablated = labeled.filter((item) => item.defId !== dropId).map((item) => item.part);
        const r = play(timedBuild(ablated, 1));
        expect(r.final.outcome, `Deleting ${dropId} from Hint 3 must not win`).not.toBe("victory");
      }
    });

    it("Echo Frame anti-cheese: cannot brute-force past the ⛨ 4 even-tick Shutter, skip 2-core defense, or ignore Turn-6 Retaliation", () => {
      // 1-core Echo(Cap) -> Rail Cannon pierces even-tick ⛨ 4 Shutter (8 - 4 = 4 on t12, t20), dying to unshielded Retaliation!
      const rPierce = play(ECHO_CAP_SHUTTER_PIERCE);
      expect(rPierce.final.outcome).toBe("defeat");
      expect(rPierce.ticks).toBe(21);
      expect(rPierce.final.enemy.hp).toBeGreaterThan(0);

      // 1-core Echo(Cap) -> Clamp (⛨ 8 every 8t) trying to skip 2-core defense dies on tick 8.
      const rOneCoreShield = play(ECHO_CAP_ONE_CORE_SHIELD);
      expect(rOneCoreShield.final.outcome).toBe("defeat");
      expect(rOneCoreShield.ticks).toBe(8);

      // Echo(Pipe) directly on Core A fires 4 on even ticks (8, 12, 16…) straight into ⛨ 4 Shutter for 0 damage forever.
      const rBounce = play(ECHO_PIPE_SHUTTER_BOUNCE);
      expect(rBounce.final.outcome).not.toBe("victory");
      expect(rBounce.final.enemy.hp).toBe(20);
      expect(rBounce.playerHits.length).toBeGreaterThan(0);
      expect(rBounce.playerHits.every(([, raw, blocked]) => raw === 4 && blocked === 4)).toBe(true);

      // Off-beat Echo(Pipe) on t ≡ 1 (9, 13) dies to unshielded Retaliation on tick 14.
      const rOffbeat = play(ECHO_PIPE_OFFBEAT_T1);
      expect(rOffbeat.final.outcome).toBe("defeat");
      expect(rOffbeat.ticks).toBe(14);

      // Static 2-core Echo(Cap) bursts (12 on even t10, 12 on odd t11, 16 on odd t13) all die immediately to Retaliation.
      for (const [label, script] of [
        ["2-core Echo(Cap) even 12", ECHO_CAP_2CORE_EVEN_12],
        ["2-core Echo(Cap) odd 12", ECHO_CAP_2CORE_ODD_12],
        ["2-core Echo(Cap) odd 16", ECHO_CAP_2CORE_ODD_16],
      ] as const) {
        const r = play(script);
        expect(r.final.outcome, label).toBe("defeat");
        expect(r.final.enemy.hp, label).toBeGreaterThan(0);
      }
    });

    it("mandatory D18 Bin-dump test: plausibly placing ALL 15 Bin cards (including echo_frame, tray.length === 0) without volley/shield alignment loses cleanly", () => {
      const sortedBin = [...THE_CLOCKTOWER.playerTrayDefIds].sort();
      // Packed in six 4-mana turns (3+1, 2+2, 3+1, 2+2, 2+1+1, 1+1+1+1 = 24 mana) so all 15 cards land well before defeat.
      const dumpSpecs: Array<[string, number, number]> = [
        // Turn 1 (4): Off-beat Fuse Cannon directly on left starter core (1,4) → (1,3)-(1,2) + Straight Pipe (3,1)
        ["fuse_cannon", 1, 3],
        ["straight_pipe", 3, 1],
        // Turn 2 (4): Raw 1-core Clamp on right starter core (3,4) → (3,3) [unbanked ⛨ 2] + Bin Pulse Core (0,4)
        ["aegis_clamp", 3, 3],
        ["pulse_core", 0, 4],
        // Turn 3 (4): Echo Frame (3,2) wrapping Straight Pipe (3,1) + Straight Pipe (4,2)
        ["echo_frame", 3, 2],
        ["straight_pipe", 4, 2],
        // Turn 4 (4): Capacitor (0,3) → Rail Cannon (0,2) [1-core offense]
        ["capacitor", 0, 3],
        ["rail_cannon", 0, 2],
        // Turn 5 (4): Capacitor (2,3) + Crossover (2,2) + Portal In (2,1)
        ["capacitor", 2, 3],
        ["crossover_bridge", 2, 2],
        ["portal_in", 2, 1],
        // Turn 6 (4): Portal Out (4,3) + Straight Pipe (4,1) + Elbow Pipes (0,0) & (2,0)
        ["portal_out", 4, 3],
        ["straight_pipe", 4, 1],
        ["elbow_pipe", 0, 0],
        ["elbow_pipe", 2, 0],
      ];
      expect(dumpSpecs.map(([id]) => id).sort()).toEqual(sortedBin);
      const dumpParts: Part[] = dumpSpecs.map(([id, x, y]) => [PIECE_DEFS[id].cost, place(id, x, y)]);
      const r = play(timedBuild(dumpParts, 1));
      expect(r.final.tray).toHaveLength(0);
      expect(r.final.player.board.pieces.some((p) => p.defId === "echo_frame")).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.player.hp).toBe(0);
    });
  });

  describe("verified distinct winning archetypes (static & adaptive)", () => {
    it("WIN 1 — STRAIGHT PIPES + FUSE CANNON (static) absorbs 4+4=8 on every chime and wins on tick 23 with 6/10 HP", () => {
      const r = play(WIN_FUSE_STATIC);
      expectCleanWin(r);
      expect(r.ticks).toBe(23);
      expect(r.final.player.hp).toBe(6);
      expect(r.portalWarps).toBe(0);
      expect(r.crossoverLaneAHits + r.crossoverLaneBHits).toBe(0);
      expect(r.playerHits.map(([t, raw]) => [t, raw])).toEqual([
        [7, 4],
        [11, 4],
        [15, 4],
        [19, 4],
        [23, 4],
      ]);
      expect(r.retalProduces).toEqual([
        [7, 4],
        [11, 4],
        [15, 4],
        [19, 4],
        [23, 4],
      ]);
      expect(pooledByTick(r.playerShields)).toEqual([
        [8, 8],
        [12, 8],
        [16, 8],
        [20, 8],
      ]);
      for (const t of [8, 12, 16, 20]) {
        const hits = r.rivalHits.filter(([tick]) => tick === t);
        const totalRaw = hits.reduce((sum, [, , raw]) => sum + raw, 0);
        const totalBlocked = hits.reduce((sum, [, , , blocked]) => sum + blocked, 0);
        expect(totalRaw, `tick ${t}`).toBe(8);
        expect(totalBlocked, `tick ${t}`).toBe(8);
      }
    });

    it("literal Hint 3 replay wins cleanly on tick 23 with 6/10 HP", () => {
      const r = play(HINT_3_LITERAL);
      expectCleanWin(r);
      expect(r.ticks).toBe(23);
      expect(r.final.player.hp).toBe(6);
    });

    it("WIN 2 — COMPACT 2-LANE CROSSOVER + FUSE CANNON crosses BOTH lanes simultaneously and wins on tick 23 with 6/10 HP", () => {
      const r = play(WIN_CROSSOVER_COMPACT);
      expectCleanWin(r);
      expect(r.ticks).toBe(23);
      expect(r.final.player.hp).toBe(6);
      expect(r.portalWarps).toBe(0);
      expect(r.playerSpills).toBe(0);
      expect(r.crossoverLaneAHits).toBeGreaterThanOrEqual(5);
      expect(r.crossoverLaneBHits).toBeGreaterThanOrEqual(10);
      expect(r.crossoverOverlapTicks).toEqual([7, 11, 15, 19, 23]);
    });

    it("WIN 3A — PORTAL RE-PHASE + FUSE CANNON (zero Crossover) warps ≥ 10 orbs and wins on tick 23 with 6/10 HP", () => {
      const r = play(WIN_PORTAL_FUSE);
      expectCleanWin(r);
      expect(r.ticks).toBe(23);
      expect(r.final.player.hp).toBe(6);
      expect(r.portalWarps).toBeGreaterThanOrEqual(10);
      expect(r.crossoverLaneAHits + r.crossoverLaneBHits).toBe(0);
    });

    it("WIN 3B — NO FUSE CANNON (Portal Re-Phased Cap #2 → Rail Cannon) wins on tick 23 with 6/10 HP", () => {
      const r = play(WIN_PORTAL_NO_FUSE);
      expectCleanWin(r);
      expect(r.ticks).toBe(23);
      expect(r.final.player.hp).toBe(6);
      expect(r.portalWarps).toBeGreaterThanOrEqual(10);
      expect(r.crossoverLaneAHits + r.crossoverLaneBHits).toBe(0);
      expect(r.final.player.board.pieces.some((p) => p.defId === "fuse_cannon")).toBe(false);
    });

    it.each([
      [3, 23, 6],
      [6, 23, 6],
      [7, 23, 6],
      [10, 23, 4],
      [11, 23, 4],
    ])("WIN 4A — ADAPTIVE (Spam → Fuse Cannon on turn %i) wins on tick %i with %i/10 HP", (turn, expectedTicks, expectedHp) => {
      const r = play(adaptiveSpamToFuse(turn));
      expectCleanWin(r);
      expect(r.ticks).toBe(expectedTicks);
      expect(r.final.player.hp).toBe(expectedHp);
    });

    it("WIN 4B — ADAPTIVE 1-EDIT RE-PHASE (off-beat Cap → Pipe on turn 3 or turn 6) wins cleanly with 6/10 HP", () => {
      const r3 = play(adaptiveOffbeatToOnbeat(3));
      expectCleanWin(r3);
      expect(r3.ticks).toBe(23);
      expect(r3.final.player.hp).toBe(6);

      const r6 = play(adaptiveOffbeatToOnbeat(6));
      expectCleanWin(r6, 28);
      expect(r6.ticks).toBe(27);
      expect(r6.final.player.hp).toBe(6);
    });

    it("WIN 4C — ADAPTIVE NO-FUSE RETUNE (Spam → Portal + Cap #2 → Rail Cannon on turns 6–7) wins on tick 23 with 6/10 HP", () => {
      const r = play(ADAPTIVE_SPAM_TO_PORTAL_NO_FUSE);
      expectCleanWin(r);
      expect(r.ticks).toBe(23);
      expect(r.final.player.hp).toBe(6);
      expect(r.portalWarps).toBeGreaterThanOrEqual(8);
      expect(r.final.player.board.pieces.some((p) => p.defId === "fuse_cannon")).toBe(false);
    });

    it("WIN 5A — STATIC ECHO FRAME DEFENSE merges returning echoes into 4-orbs to power ⛨ 8 shields (t27, 6/10 HP), and deleting ONLY echo_frame flips Victory → literal Defeat", () => {
      const r = play(WIN_ECHO_DEFENSE_STATIC);
      expectCleanWin(r, 28);
      expect(r.ticks).toBe(27);
      expect(r.final.player.hp).toBe(6);
      expect(r.wrapperEchoes.length).toBeGreaterThanOrEqual(5);
      expect(r.portalWarps).toBe(0);
      expect(pooledByTick(r.playerShields)).toEqual([
        [8, 4],
        [12, 8],
        [16, 8],
        [20, 8],
        [24, 8],
      ]);
      expect(r.playerHits.map(([t, raw]) => [t, raw])).toEqual([
        [11, 4],
        [15, 4],
        [19, 4],
        [23, 4],
        [27, 4],
      ]);

      // Strict single-card deletion: omit ONLY echo_frame (identical turn schedule for every other piece)
      const rNoEcho = play(WIN_ECHO_DEFENSE_STATIC_NO_ECHO);
      expect(rNoEcho.wrapperEchoes).toEqual([]);
      expect(rNoEcho.final.outcome).toBe("defeat");
      expect(rNoEcho.final.player.hp).toBe(0);
      expect(rNoEcho.ticks).toBe(16);
    });

    it("WIN 5B — STATIC ECHO FRAME OFFENSE (NO Fuse Cannon, NO 2nd Capacitor, NO Portal) forges 4-volleys via +IN echo-merge and wins on tick 27 with 6/10 HP", () => {
      const r = play(WIN_ECHO_OFFENSE_STATIC);
      expectCleanWin(r, 28);
      expect(r.ticks).toBe(27);
      expect(r.final.player.hp).toBe(6);
      expect(r.wrapperEchoes.length).toBeGreaterThanOrEqual(5);
      expect(r.portalWarps).toBe(0);
      expect(r.final.player.board.pieces.some((p) => p.defId === "fuse_cannon")).toBe(false);
      expect(r.final.player.board.pieces.filter((p) => p.defId === "capacitor")).toHaveLength(1);
      expect(r.playerHits.map(([t, raw]) => [t, raw])).toEqual([
        [11, 4],
        [15, 4],
        [19, 4],
        [23, 4],
        [27, 4],
      ]);
    });

    it("WIN 5C — ADAPTIVE ECHO FRAME DEFENSE (early chip + Turn-6 Shift swap) wins on tick 23 with 6/10 HP, and deleting ONLY echo_frame flips Victory → literal Defeat", () => {
      const r = play(WIN_ECHO_DEFENSE_ADAPTIVE);
      expectCleanWin(r);
      expect(r.ticks).toBe(23);
      expect(r.final.player.hp).toBe(6);
      expect(r.wrapperEchoes.length).toBeGreaterThanOrEqual(5);
      expect(pooledByTick(r.playerShields)).toEqual([
        [8, 4],
        [12, 8],
        [16, 8],
        [20, 8],
      ]);

      // Strict single-card deletion: omit ONLY echo_frame (identical turn schedule for every other piece)
      const rNoEcho = play(WIN_ECHO_DEFENSE_ADAPTIVE_NO_ECHO);
      expect(rNoEcho.wrapperEchoes).toEqual([]);
      expect(rNoEcho.final.outcome).toBe("defeat");
      expect(rNoEcho.final.player.hp).toBe(0);
      expect(rNoEcho.ticks).toBe(16);
    });

    it("the winning archetypes are genuinely distinct (Straight Pipes vs 2-Lane Crossover vs Portal No-Fuse vs Echo Frame)", () => {
      const wPlain = play(WIN_FUSE_STATIC);
      const wCross = play(WIN_CROSSOVER_COMPACT);
      const wNoFuse = play(WIN_PORTAL_NO_FUSE);
      const wEchoDef = play(WIN_ECHO_DEFENSE_STATIC);
      const wEchoOff = play(WIN_ECHO_OFFENSE_STATIC);
      expect(wPlain.portalWarps).toBe(0);
      expect(wPlain.wrapperEchoes).toHaveLength(0);
      expect(wPlain.crossoverLaneAHits + wPlain.crossoverLaneBHits).toBe(0);
      expect(wCross.crossoverOverlapTicks.length).toBeGreaterThanOrEqual(5);
      expect(wCross.portalWarps).toBe(0);
      expect(wCross.wrapperEchoes).toHaveLength(0);
      expect(wNoFuse.portalWarps).toBeGreaterThanOrEqual(10);
      expect(wNoFuse.wrapperEchoes).toHaveLength(0);
      expect(wNoFuse.final.player.board.pieces.some((p) => p.defId === "fuse_cannon")).toBe(false);
      expect(wEchoDef.wrapperEchoes.length).toBeGreaterThanOrEqual(5);
      expect(wEchoDef.portalWarps).toBe(0);
      expect(wEchoOff.wrapperEchoes.length).toBeGreaterThanOrEqual(5);
      expect(wEchoOff.portalWarps).toBe(0);
      expect(wEchoOff.final.player.board.pieces.some((p) => p.defId === "fuse_cannon")).toBe(false);
    });

    it("natural build orders of Hint 3 and 1-turn hesitation win cleanly within 18–26t", () => {
      const rest: Part[] = [...BANKED_SHIELD_8_PARTS.slice(1), ...FUSE_OFFENSE_PARTS];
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
        const script = timedBuild([BANKED_SHIELD_8_PARTS[0], ...order], 1);
        const r = play(script);
        if (r.final.outcome === "victory" && r.ticks <= 26) wins++;
      }
      expect(wins).toBeGreaterThanOrEqual(450);

      // 1-turn hesitation: placing offense on Turn 2 and synced defense on Turns 3–4 still wins cleanly!
      const delayedOffenseFirst: Record<number, Act> = {
        2: seq(place("straight_pipe", 1, 3), place("fuse_cannon", 1, 2)),
        3: seq(place("pulse_core", 2, 3, 1), place("capacitor", 3, 3)),
        4: seq(place("straight_pipe", 3, 2), place("straight_pipe", 3, 1), place("aegis_clamp", 3, 0)),
      };
      const rDelayed = play(delayedOffenseFirst);
      expectCleanWin(rDelayed);
      expect(rDelayed.ticks).toBe(23);
      expect(rDelayed.final.player.hp).toBe(4);
    });
  });
});
