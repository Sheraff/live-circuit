import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { DIRECTIONS, getFootprint, transformPorts, validateFootprint } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { BoardState, CombatState, Direction, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import {
  THE_CLOCKMAKER,
  THE_CLOCKMAKER_OVERFLOW_TURN,
  THE_CLOCKMAKER_TEMPO_TURN,
} from "./l10_the_clockmaker";

/** Generous horizon: every winning/losing line resolves cleanly well before tick 65. */
const HORIZON = 65;
const TEMPO_TURN = THE_CLOCKMAKER_TEMPO_TURN;
const OVERFLOW_TURN = THE_CLOCKMAKER_OVERFLOW_TURN;

/** Infinite-HP sandbox of the same fight: the full rival timeline, undisturbed. */
const IMMORTAL: EncounterDefinition = { ...THE_CLOCKMAKER, playerMaxHp: 9999, enemyMaxHp: 9999 };

/** Forbidden pieces: zero Combiner, zero Cryo/Armor, zero Arc 2 compounding engines, zero retired/benched/Arc 4 player pieces. */
const FORBIDDEN = [
  "combiner",
  "enemy_combiner",
  "cryo_rail",
  "enemy_cryo",
  "enemy_boost_cryo",
  "armor_block",
  "enemy_spacer",
  "shuttle_doubler",
  "enemy_shuttle_doubler",
  "pingpong_shuttle",
  "enemy_pingpong_shuttle",
  "echo_frame",
  "enemy_echo_frame",
  "momentum_straight",
  "enemy_momentum_straight",
  "momentum_elbow",
  "enemy_momentum_elbow",
  "momentum_bar",
  "enemy_rail_spur",
  "skim_pipe",
  "enemy_skim_pipe",
  "skim_dynamo",
  "overclock_arm",
  "enemy_overclock_arm",
  "flywheel_base",
  "enemy_flywheel_base",
  "doubler",
  "enemy_multiplier",
  "harmonic_resonator",
  "mana_sink",
  "rotary_core",
  "enemy_rotary_core",
  "cap_elbow",
  "forge_junction",
  "retaliation_core",
  "overflow_core",
  "retaliation_elbow",
  "overflow_cannon",
];

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type ProduceEvent = Extract<TickEvent, { type: "produce" }>;
type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;
type SyncReleaseEvent = Extract<TickEvent, { type: "sync_release" }>;

// ---------------------------------------------------------------------------
// Placement & simulation helpers (player board flows North, y=0 = front row)
// ---------------------------------------------------------------------------

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

/** Finds the pose of `defId` whose cell 0 has exact input and output ports. */
function pose(defId: string, ins: Direction[], outs: Direction[]): { rotation: Rotation; flipped: boolean } {
  for (const flipped of [false, true]) {
    for (const rotation of [0, 1, 2, 3] as Rotation[]) {
      const p = transformPorts(PIECE_DEFS[defId].cells[0].ports, rotation, flipped);
      const want = (d: Direction) => (ins.includes(d) ? "input" : outs.includes(d) ? "output" : "closed");
      if (DIRECTIONS.every((d) => p[d] === want(d))) return { rotation, flipped };
    }
  }
  throw new Error(`No pose of ${defId} with in ${ins} / out ${outs}`);
}

const tile = (defId: string, x: number, y: number, ins: Direction[], outs: Direction[]): Placement => ({
  defId,
  x,
  y,
  ...pose(defId, ins, outs),
});

const at = (defId: string, x: number, y: number, rotation: Rotation = 0, flipped = false): Placement => ({
  defId,
  x,
  y,
  rotation,
  flipped,
});

type Act = (s: CombatState) => CombatState;

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function removeAt(state: CombatState, x: number, y: number): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece at (${x},${y}) on turn ${state.turn}`);
  const res = removePiece(state, PIECE_DEFS, piece.instanceId);
  if (!res.ok) throw new Error(`Cannot remove (${x},${y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function moveAt(state: CombatState, x: number, y: number, nx: number, ny: number, rotation: Rotation = 0): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece at (${x},${y}) on turn ${state.turn}`);
  const res = movePiece(state, PIECE_DEFS, piece.instanceId, nx, ny, rotation);
  if (!res.ok) throw new Error(`Cannot move (${x},${y})→(${nx},${ny}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  builtOnTurn: number;
  rivalClashes: number;
  rivalSpills: number;
  playerClashes: number;
  playerShots: Array<DamageEvent & { tick: number }>;
  rivalHits: Array<DamageEvent & { tick: number }>;
  rivalShieldByTick: Map<number, number>;
  playerShieldByTick: Map<number, number>;
  overflowProduces: Array<ProduceEvent & { tick: number }>;
  syncReleases: Array<SyncReleaseEvent & { tick: number }>;
  /** Ticks at which a player sync_gate piece (Tuning Fork or Sync Gate) ended with exactly 1 gate loaded (visibly holding). */
  syncHoldTicks: number[];
  /** Ticks at which a player Capacitor ended with `storedValue > 0`. */
  capacitorHoldTicks: number[];
  scriptEvents: ScriptEvent[];
  events: TickEvent[][];
  edits: number;
  usedDefIds: Set<string>;
}

function play(
  machine: Placement[],
  opts: { actions?: Record<number, Act>; encounter?: EncounterDefinition; horizon?: number; startTurn?: number } = {},
): RunLog {
  const encounter = opts.encounter ?? THE_CLOCKMAKER;
  let state = createCombatState(encounter, PIECE_DEFS);
  const queue = [...machine];
  const startTurn = opts.startTurn ?? 1;
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    rivalClashes: 0,
    rivalSpills: 0,
    playerClashes: 0,
    playerShots: [],
    rivalHits: [],
    rivalShieldByTick: new Map(),
    playerShieldByTick: new Map(),
    overflowProduces: [],
    syncReleases: [],
    syncHoldTicks: [],
    capacitorHoldTicks: [],
    scriptEvents: [],
    events: [],
    edits: 0,
    usedDefIds: new Set(),
  };

  const trackBoardDefIds = (s: CombatState) => {
    for (const p of s.player.board.pieces) log.usedDefIds.add(p.defId);
  };

  while (state.outcome === "ongoing" && log.ticks < (opts.horizon ?? HORIZON)) {
    const act = opts.actions?.[state.turn];
    if (act) {
      state = act(state);
      log.edits++;
      trackBoardDefIds(state);
    }
    if (state.turn >= startTurn) {
      while (queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
        state = place(state, queue.shift()!);
        trackBoardDefIds(state);
        if (queue.length === 0) log.builtOnTurn = state.turn;
      }
    }
    const r = stepTick(state, PIECE_DEFS, encounter);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage" && e.sourceSide === "player") log.playerShots.push({ ...e, tick });
      if (e.type === "damage" && e.sourceSide === "enemy") log.rivalHits.push({ ...e, tick });
      if (e.type === "shield" && e.side === "enemy") {
        log.rivalShieldByTick.set(tick, (log.rivalShieldByTick.get(tick) ?? 0) + e.value);
      }
      if (e.type === "shield" && e.side === "player") {
        log.playerShieldByTick.set(tick, (log.playerShieldByTick.get(tick) ?? 0) + e.value);
      }
      if (e.type === "produce" && e.side === "enemy" && e.source === "overflow") {
        log.overflowProduces.push({ ...e, tick });
      }
      if (e.type === "sync_release" && e.side === "player") {
        log.syncReleases.push({ ...e, tick });
      }
      if (e.type === "script_event") log.scriptEvents.push(e);
      if (e.type === "orb_clash" && e.side === "enemy") log.rivalClashes++;
      if (e.type === "orb_spill" && e.side === "enemy") log.rivalSpills++;
      if (e.type === "orb_clash" && e.side === "player") log.playerClashes++;
    }
    log.events.push(r.events);
    state = r.nextState;
    for (const piece of state.player.board.pieces) {
      const def = PIECE_DEFS[piece.defId];
      const gates = def.cells.flatMap((c, i) => (c.kind === "sync_gate" ? [i] : []));
      if (gates.length === 2) {
        const loaded = gates.filter((i) => piece.cellStates[i].orb !== null).length;
        if (loaded === 1) log.syncHoldTicks.push(tick);
      }
      for (let i = 0; i < def.cells.length; i++) {
        if (def.cells[i].kind === "accumulator" && piece.cellStates[i].storedValue > 0) {
          log.capacitorHoldTicks.push(tick);
        }
      }
    }
    log.final = state;
  }
  return log;
}

const dealt = (log: RunLog, enc = THE_CLOCKMAKER) => enc.enemyMaxHp - log.final.enemy.hp;

/** All rival piece defIds appearing initially or bolted in by scripted events. */
const ALL_RIVAL_DEF_IDS = [
  ...THE_CLOCKMAKER.enemyInitialPieces.map((p) => p.defId),
  ...THE_CLOCKMAKER.scriptedEvents.flatMap((e) => (e.action.type === "place_piece" ? [e.action.piece.defId] : [])),
];

const rotateHeavyCWest: Act = (s) => {
  const res = rotatePiece(s, PIECE_DEFS, "cm-seed-heavy-c", 3);
  if (!res.ok) throw new Error(res.reason);
  return res.state;
};

const rotateHeavyEEast: Act = (s) => {
  const res = rotatePiece(s, PIECE_DEFS, "cm-seed-heavy-e", 1);
  if (!res.ok) throw new Error(res.reason);
  return res.state;
};

const moveHeavyETo45: Act = (s) => moveAt(s, 4, 4, 4, 5, 0);
const moveHeavyCTo45East: Act = (s) => moveAt(s, 2, 5, 4, 5, 1);

// ---------------------------------------------------------------------------
// Five distinct verified winning machines (seeds: Pulse (1,5), Heavy (3,5), Heavy (5,4))
// ---------------------------------------------------------------------------

/**
 * LINE 1 — TUNING FORK WALL-BREAKER ("Meet the Wall" — literal Hint 3 replay, zero Portal, zero retunes).
 *   Boost Cannon (1,4)-(1,3) sits directly above Pulse (1,5) (4 on even ticks — hammering Phase 1
 *   gaps and spilling through even Shutters). Pipe (3,4) feeds Tuning Fork (4,2)'s left tine while
 *   east Heavy (5,4) plugs straight into its right tine — visibly holding 1 tick every cycle before
 *   `sync_release` fires both together! Resonator (2,1) bridges left wing (3,2) into Clamps (2,0)
 *   & (3,0) (⛨ 6 on every ≡2 Strike = 100% Phase 2/3 Strike immunity!). Core (4,2) → Pipe (4,1) →
 *   Elbow (4,0) (S→E) → Rail Cannon (5,0) (W-in) lands 6 on every ≡0 Shutter (0 Overflow!), while
 *   right wing (5,2) → Rail Cannon (5,1) fires 3 into every ≡1 gap. Wins tick 49 (6/22 HP, 0 Ovf).
 */
const LINE1_LITERAL_HINT3: Placement[] = [
  at("boost_cannon", 0, 4),
  tile("straight_pipe", 2, 4, ["S"], ["N"]),
  at("tuning_fork", 3, 2),
  at("resonator", 1, 1),
  tile("aegis_clamp", 1, 0, ["S"], []),
  tile("aegis_clamp", 2, 0, ["S"], []),
  tile("straight_pipe", 3, 1, ["S"], ["N"]),
  tile("elbow_pipe", 3, 0, ["S"], ["E"]),
  tile("rail_cannon", 4, 0, ["W"], []),
  tile("rail_cannon", 4, 1, ["S"], []),
];

const LINE1_FORK_FIRST: Placement[] = [
  tile("straight_pipe", 2, 4, ["S"], ["N"]),
  at("tuning_fork", 3, 2),
  at("boost_cannon", 0, 4),
  at("resonator", 1, 1),
  tile("aegis_clamp", 1, 0, ["S"], []),
  tile("aegis_clamp", 2, 0, ["S"], []),
  tile("straight_pipe", 3, 1, ["S"], ["N"]),
  tile("elbow_pipe", 3, 0, ["S"], ["E"]),
  tile("rail_cannon", 4, 0, ["W"], []),
  tile("rail_cannon", 4, 1, ["S"], []),
];

/**
 * LINE 1 ABLATION — replaces Tuning Fork (4,2) with plain Resonator (4,2) + Pipes (3,3) & (5,3):
 *   Without the Sync Gate tines latching the desynced Heavy Cores, the synced 6-ring breaks and
 *   the machine loses cleanly on tick 20 with The Clockmaker standing at 79/138 HP.
 */
const LINE1_NO_FORK_ABLATION: Placement[] = [
  at("boost_cannon", 0, 4),
  tile("straight_pipe", 2, 4, ["S"], ["N"]),
  tile("straight_pipe", 2, 3, ["S"], ["N"]),
  tile("straight_pipe", 4, 3, ["S"], ["N"]),
  at("resonator", 3, 2),
  tile("straight_pipe", 3, 1, ["S"], ["N"]),
  tile("elbow_pipe", 3, 0, ["S"], ["E"]),
  tile("rail_cannon", 4, 0, ["W"], []),
  tile("rail_cannon", 4, 1, ["S"], []),
  tile("straight_pipe", 2, 1, ["S"], ["N"]),
  tile("aegis_clamp", 2, 0, ["S"], []),
];

/**
 * LINE 2 — RESONATOR MAINSPRING RING + DEFENSE.
 *   Heavy (5,4) → Pipe (5,3) → Resonator (4,2) Right Wing (5,2) → Cannon (5,1);
 *   Core (4,2) → Pipe (4,1) → Portal In (4,0) → Portal Out (3,3) → Left Wing (3,2) → Cannon (3,1).
 *   Climbing period-3 volleys (9 → 12 → 15 → … → 33) land on every ≡0 Shutter (0 Overflow!).
 *   Heavy (3,5) rotated West → Elbow (2,5) → Clamp (2,4) guards ≡2 Strikes (⛨ 3);
 *   Pulse (1,5) → Pipe (1,4) → Clamp (1,3) guards even ticks (⛨ 2). Wins tick 36 (6/22 HP).
 */
const LINE2_DEFENSE: Placement[] = [
  tile("straight_pipe", 0, 4, ["S"], ["N"]),
  tile("aegis_clamp", 0, 3, ["S"], []),
  tile("elbow_pipe", 1, 5, ["E"], ["N"]),
  tile("aegis_clamp", 1, 4, ["S"], []),
];

const LINE2_RING: Placement[] = [
  tile("straight_pipe", 4, 3, ["S"], ["N"]),
  at("resonator", 3, 2),
  tile("straight_pipe", 3, 1, ["S"], ["N"]),
  tile("portal_in", 3, 0, ["S"], []),
  tile("portal_out", 2, 3, [], ["N"]),
  tile("rail_cannon", 2, 1, ["S"], []),
  tile("rail_cannon", 4, 1, ["S"], []),
];

/**
 * LINE 3 — LIVE RE-PHASE: READ → DODGE → STOP DODGING (no Tuning Fork, no Mainspring Ring).
 *   Turn 1 slides east Heavy (5,4) → (5,5) (1 mana) so Resonator (4,4) bridges both Heavy Cores
 *   into Phase-1 Pipe (4,3) → Rail Cannon (4,2) (aligning all 3 cannons onto open ticks 6 & 12!)
 *   and twin Boost Cannons (3,3) & (5,3), while Pulse Clamp (1,3) guards Phase 1. Turn 13 (Tempo):
 *   swap empty Pipe (4,3) → Aegis Clamp (4,3) (⛨ 6 = 100% Phase 2/3 Strike immunity) and prep
 *   (3,3) pipe; Turns 14–16 slide both Boost Cannons up to (3,2)/(5,2) to dodge Phase 2's ≡0
 *   Shutter and swap Pulse Clamp (1,3) → Rail Cannon (1,3); Turn 17 (STOP DODGING) slides (5,2)
 *   back to (5,3) (5 on ≡0 Shutter). Wins on tick 49 (7/22 HP; 1-turn delay: tick 49, 7/22 HP;
 *   unhurried one-edit-per-turn order wins tick 52 at 6/22 HP).
 */
const LINE3_BASE: Placement[] = [
  at("resonator", 3, 4),
  at("boost_cannon", 2, 3),
  tile("straight_pipe", 3, 3, ["S"], ["N"]),
  tile("straight_pipe", 0, 4, ["S"], ["N"]),
  tile("aegis_clamp", 0, 3, ["S"], []),
  at("boost_cannon", 4, 3),
  tile("rail_cannon", 3, 2, ["S"], []),
];

const line3CoreToClamp: Act = (s) => place(removeAt(s, 3, 3), tile("aegis_clamp", 3, 3, ["S"], []));
const line3PulseToCannon: Act = (s) => place(removeAt(s, 0, 3), tile("rail_cannon", 0, 3, ["S"], []));
const line3T13ClampAndPrepLeft: Act = (s) => {
  let st = line3CoreToClamp(s);
  st = removeAt(st, 2, 3);
  return place(st, tile("straight_pipe", 2, 3, ["S"], ["N"]));
};
const line3T14DodgeLeftAndPrepRight: Act = (s) => {
  let st = place(s, at("boost_cannon", 2, 2));
  st = removeAt(st, 4, 3);
  return place(st, tile("straight_pipe", 4, 3, ["S"], ["N"]));
};
const line3T15FinishDodgeRight: Act = (s) => place(s, at("boost_cannon", 4, 2));

const line3DodgeLeft: Act = (s) => {
  let st = removeAt(s, 2, 3);
  st = place(st, tile("straight_pipe", 2, 3, ["S"], ["N"]));
  return place(st, at("boost_cannon", 2, 2));
};

const line3DodgeRight: Act = (s) => {
  let st = removeAt(s, 4, 3);
  st = place(st, tile("straight_pipe", 4, 3, ["S"], ["N"]));
  return place(st, at("boost_cannon", 4, 2));
};

const line3StopDodgingRight: Act = (s) => {
  let st = removeAt(s, 4, 2);
  st = removeAt(st, 4, 3);
  return place(st, at("boost_cannon", 4, 3));
};

/**
 * LINE 4 — SYNC GATE FORK-LESS WALL-BREAKER (no Tuning Fork).
 *   Sync Gate (4,3)-(5,3) latches both uneven Heavy Cores (Heavy (3,5) → Elbows (3,4),(4,4) and
 *   Heavy (5,4) direct — right gate visibly holds 2 ticks every cycle!) → Pipes (4,2),(5,2) →
 *   2× Boost Cannon (4,1)-(4,0) & (5,1)-(5,0) landing 5 + 5 = 10 on every ≡0 Shutter (6 cycles,
 *   0 Overflow!). On the West flank, Pulse moved (1,5)→(0,5) feeds Resonator (1,4) → Split Guard
 *   (2,2) + Rail Cannon (2,1) while Clamp (0,3) guards Phase 1 and slides up to (0,2) on Turn 13
 *   to cover odd ≡2 Strikes. Wins tick 34 (7/22 HP, 0 Overflow).
 */
const LINE4_SYNC_WALLBREAKER: Placement[] = [
  at("resonator", 1, 4),
  tile("aegis_clamp", 0, 3, ["S"], []),
  tile("elbow_pipe", 5, 5, ["W"], ["N"]),
  tile("straight_pipe", 5, 4, ["S"], ["N"]),
  tile("portal_in", 1, 3, ["S"], []),
  at("sync_gate", 4, 3),
  tile("portal_out", 2, 5, [], ["N"]),
  tile("straight_pipe", 2, 3, ["S"], ["N"]),
  tile("straight_pipe", 4, 2, ["S"], ["N"]),
  at("split_guard", 2, 2),
  tile("rail_cannon", 1, 2, ["E"], []),
  tile("straight_pipe", 5, 2, ["S"], ["N"]),
  at("boost_cannon", 4, 1),
  at("boost_cannon", 5, 1),
];

const line4ClampSlide: Act = (s) => place(moveAt(s, 0, 3, 0, 2, 0), tile("straight_pipe", 0, 3, ["S"], ["N"]));

const LINE4_NO_SYNC_ABLATION: Placement[] = LINE4_SYNC_WALLBREAKER.flatMap((p) =>
  p.defId === "sync_gate"
    ? [tile("straight_pipe", 4, 3, ["S"], ["N"]), tile("straight_pipe", 5, 3, ["S"], ["N"])]
    : [p],
);

/**
 * LINE 5 — CAPACITOR OVERFLOW-DODGE LINE (fulfills plan.md §3 L10).
 *   Heavy (5,4) rotated East runs a gap-dodging Period-3 Portal Ring at Resonator (5,2): its
 *   Left Wing feeds Boost Cannon (4,1)-(4,0) landing 100% of Phase 3 damage outside ≡0 ticks
 *   (letting 6 full 6-Overflow returns fire on ≡1: ticks 19, 22, 25, 28, 31, 34!), while its
 *   Right Wing feeds Pipe (6,1) → Clamp (6,0) (⛨ 3 on every ≡2 Strike). Heavy (3,5) → Split
 *   Guard (3,4) adds ⛨ 2 on every ≡2 Strike (= ⛨ 5 total, 100% Phase 2/3 Strike immunity!) and
 *   routes Pipe (3,3) → Elbow (3,2) into Capacitor (2,2) → Aegis Clamp (2,1). Turn 13/15 retunes
 *   Pulse (1,5) from Clamp (1,3) through Elbows (1,3),(2,3) into Capacitor (2,2)'s South input,
 *   banking two lanes together every cycle (storedValue > 0) to block 6/4/6/4/6/4 (≥ 4!) of
 *   every ≡1 Overflow return! Wins tick 35 (10/22 HP on T13, 8/22 HP on T15, 6/22 HP on 1t delay).
 */
const LINE5_CAPACITOR_DODGE: Placement[] = [
  tile("straight_pipe", 0, 4, ["S"], ["N"]),
  tile("aegis_clamp", 0, 3, ["S"], []),
  at("split_guard", 2, 4),
  tile("elbow_pipe", 5, 4, ["W"], ["N"]),
  tile("straight_pipe", 5, 3, ["S"], ["N"]),
  at("resonator", 4, 2),
  tile("portal_in", 4, 1, ["S"], []),
  tile("portal_out", 2, 3, [], ["E"]),
  tile("elbow_pipe", 3, 3, ["W"], ["N"]),
  at("boost_cannon", 3, 1),
  tile("straight_pipe", 5, 1, ["S"], ["N"]),
  tile("aegis_clamp", 5, 0, ["S"], []),
  tile("elbow_pipe", 1, 4, ["E"], ["N"]),
  tile("straight_pipe", 1, 3, ["S"], ["N"]),
  tile("capacitor", 1, 2, ["S", "W"], ["N"]),
  tile("aegis_clamp", 1, 1, ["S"], []),
];

const line5MergePulseIntoCap: Act = (s) => {
  let st = removeAt(s, 0, 3);
  st = place(st, tile("straight_pipe", 0, 3, ["S"], ["N"]));
  return place(st, tile("elbow_pipe", 0, 2, ["S"], ["E"]));
};

const LINE5_NO_CAP_ABLATION: Placement[] = LINE5_CAPACITOR_DODGE.map((p) =>
  p.defId === "capacitor" ? tile("straight_pipe", 1, 2, ["S"], ["N"]) : p,
);

const LINE5_NO_SPLIT_GUARD_ABLATION: Placement[] = LINE5_CAPACITOR_DODGE.map((p) =>
  p.defId === "split_guard" ? tile("elbow_pipe", 2, 4, ["S"], ["W"]) : p,
);

// ---------------------------------------------------------------------------
// 1. Metadata, legality, Bin hygiene & rival honesty
// ---------------------------------------------------------------------------

describe("The Clockmaker — metadata, legality, Bin hygiene & honesty", () => {
  it("is the Arc 3 boss: Open L 6×6, 5 mana (matches Tuning Fork cost), 3 unlocked staggered starter cores, 3 plain hints", () => {
    expect(THE_CLOCKMAKER.id).toBe("arc3-10-the-clockmaker");
    expect(THE_CLOCKMAKER.name).toBe("The Clockmaker");
    expect(THE_CLOCKMAKER.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(THE_CLOCKMAKER.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
    expect(THE_CLOCKMAKER.difficulty).toBe(5);
    expect(THE_CLOCKMAKER.arcId).toBe("arc-3");
    expect(THE_CLOCKMAKER.levelIndex).toBe(10);
    expect(THE_CLOCKMAKER.levelKind).toBe("boss");
    expect([THE_CLOCKMAKER.boardWidth, THE_CLOCKMAKER.boardHeight]).toEqual([6, 6]);
    expect(THE_CLOCKMAKER.playerMaxHp).toBe(22);
    expect(THE_CLOCKMAKER.enemyMaxHp).toBe(136);
    expect(THE_CLOCKMAKER.playerMaxMana).toBe(PIECE_DEFS.tuning_fork.cost);
    expect(THE_CLOCKMAKER.hints).toHaveLength(3);
    const announcements = [...new Set(THE_CLOCKMAKER.scriptedEvents.map((e) => e.announcement))];
    for (const text of [...(THE_CLOCKMAKER.hints ?? []), THE_CLOCKMAKER.description, ...announcements]) {
      expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text).not.toMatch(/\b(col|column|row)\s*\d+/i);
      expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
      expect(text).not.toMatch(/\b[NSEW]\s*(?:→|->|&)\s*[NSEW]\b/);
      expect(text).not.toMatch(/\b(time\s*spine|Tab)\b/i);
    }
    expect(THE_CLOCKMAKER.playerStarterPieces).toHaveLength(3);
    expect(THE_CLOCKMAKER.playerStarterPieces.every((p) => !p.locked)).toBe(true);
    expect(THE_CLOCKMAKER.playerStarterPieces.map((p) => p.defId)).toEqual([
      "pulse_core",
      "heavy_core",
      "heavy_core",
    ]);
    // The two Heavy starter cores are offset by 1 row so straight North lanes arrive 1 tick apart.
    const [, heavyC, heavyE] = THE_CLOCKMAKER.playerStarterPieces;
    expect(Math.abs(heavyC.y - heavyE.y)).toBe(1);

    const state = createCombatState(THE_CLOCKMAKER, PIECE_DEFS);
    expect(state.player.board.pieces).toHaveLength(3);
    expect(state.enemy.board.pieces).toHaveLength(THE_CLOCKMAKER.enemyInitialPieces.length);
  });

  it("Bin hygiene: trimmed 24-card Arc 3 Bin with Tuning Fork, exactly 1 Capacitor & 1 Portal Out, zero bloat or forbidden pieces", () => {
    expect(THE_CLOCKMAKER.playerTrayDefIds).toHaveLength(24);
    const counts: Record<string, number> = {};
    for (const id of THE_CLOCKMAKER.playerTrayDefIds) counts[id] = (counts[id] ?? 0) + 1;

    expect(counts).toEqual({
      tuning_fork: 1,
      resonator: 1,
      capacitor: 1,
      sync_gate: 1,
      portal_in: 1,
      portal_out: 1,
      boost_cannon: 2,
      split_guard: 1,
      rail_cannon: 3,
      aegis_clamp: 3,
      straight_pipe: 5,
      elbow_pipe: 4,
    });

    // Zero Combiner, Booster Coil, or cadence-mismatched bloat.
    for (const trimmed of [
      "combiner",
      "booster_coil",
      "fuse_cannon",
      "crossover_bridge",
      "alternator_gate",
      "splitter_wedge",
    ]) {
      expect(counts[trimmed] ?? 0, `trimmed piece ${trimmed}`).toBe(0);
    }

    for (const id of [...THE_CLOCKMAKER.playerTrayDefIds, ...THE_CLOCKMAKER.playerStarterPieces.map((p) => p.defId)]) {
      expect(["player", "both"], id).toContain(PIECE_DEFS[id]?.owner);
      expect(FORBIDDEN, `player piece ${id}`).not.toContain(id);
    }
    for (const id of ALL_RIVAL_DEF_IDS) {
      expect(PIECE_DEFS[id]?.owner, id).toBe("enemy");
      expect(FORBIDDEN, `rival piece ${id}`).not.toContain(id);
    }
  });

  it("builds The Clockmaker from 100% honest rivalTwin hardware (same name & label as a player module)", () => {
    const playerByName = new Map(PLAYER_PIECES.map((p) => [p.name, p]));
    for (const id of new Set(ALL_RIVAL_DEF_IDS)) {
      const rivalDef = ENEMY_PIECES.find((p) => p.id === id);
      expect(rivalDef, `missing enemy def ${id}`).toBeDefined();
      const playerTwin = playerByName.get(rivalDef!.name);
      expect(playerTwin, `${id} ("${rivalDef!.name}") must be a real rivalTwin of a player module`).toBeDefined();
      expect(rivalDef!.shortLabel).toBe(playerTwin!.shortLabel);
      expect(rivalDef!.cells.length).toBe(playerTwin!.cells.length);
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Three phases (Tick → Tempo → Overflow), safety & Time Spine telegraphing
// ---------------------------------------------------------------------------

describe("The Clockmaker — three phases (Tick, Tempo, Overflow)", () => {
  it("announces Phase 2 (turn 11) and Phase 3 (turn 17) with every scripted action valid and applied", () => {
    const log = play([], { encounter: IMMORTAL, horizon: 30 });
    expect(log.scriptEvents.map((e) => e.turn)).toEqual([TEMPO_TURN, OVERFLOW_TURN]);
    expect(log.scriptEvents[0].announcement).toMatch(/Phase 2|Tempo/i);
    expect(log.scriptEvents[1].announcement).toMatch(/Phase 3|Overflow/i);

    const rivalIds = log.final.enemy.board.pieces.map((p) => p.instanceId);
    expect(rivalIds).not.toContain("cm-clock-p1");
    expect(rivalIds).toContain("cm-clock-p2");
    expect(rivalIds).toContain("cm-overflow-core");
  });

  it("zero loaded pieces removed on any shift, valid scripted footprints, and zero rival clashes or spills", () => {
    let state = createCombatState(IMMORTAL, PIECE_DEFS);
    let clashes = 0;
    let spills = 0;

    const NO_SCRIPTS: EncounterDefinition = { ...IMMORTAL, scriptedEvents: [] };
    for (let turn = 1; turn <= 40; turn++) {
      const nextTurn = turn + 1;
      const scheduled = IMMORTAL.scriptedEvents.filter((e) => e.turn === nextTurn);
      if (scheduled.length > 0) {
        const beforeScripts = stepTick(state, PIECE_DEFS, NO_SCRIPTS).nextState;
        for (const ev of scheduled) {
          if (ev.action.type === "remove_piece") {
            const targetId = ev.action.instanceId;
            const target = beforeScripts.enemy.board.pieces.find((p) => p.instanceId === targetId);
            expect(target, `missing ${targetId} right before turn-${nextTurn} script`).toBeDefined();
            const loaded = target!.cellStates.some((cs) => cs.orb !== null);
            expect(loaded, `scripted shift on turn ${nextTurn} removed loaded piece ${target!.instanceId}`).toBe(false);
          }
          if (ev.action.type === "place_piece") {
            const def = PIECE_DEFS[ev.action.piece.defId];
            const removedIds = new Set(
              scheduled.flatMap((s) => (s.action.type === "remove_piece" ? [s.action.instanceId] : [])),
            );
            const boardAfterRemovals: BoardState = {
              ...beforeScripts.enemy.board,
              pieces: beforeScripts.enemy.board.pieces.filter((p) => !removedIds.has(p.instanceId)),
            };
            const fp = getFootprint(def, ev.action.piece.x, ev.action.piece.y, ev.action.piece.rotation);
            expect(validateFootprint(boardAfterRemovals, PIECE_DEFS, fp).ok).toBe(true);
          }
        }
      }

      const r = stepTick(state, PIECE_DEFS, IMMORTAL);
      for (const e of r.events) {
        if (e.type === "orb_clash" && e.side === "enemy") clashes++;
        if (e.type === "orb_spill" && e.side === "enemy") spills++;
      }
      state = r.nextState;
    }

    expect(clashes).toBe(0);
    expect(spills).toBe(0);
  });

  it("Phase 1 (Tick) → Phase 2 (Tempo): 3 grace ticks, clean 2 → 3 cadence swap with zero overlap", () => {
    const log = play([], { encounter: IMMORTAL, horizon: 30 });

    const graceHits = log.rivalHits.filter((h) => h.tick <= 3);
    expect(graceHits).toEqual([]);

    const strikes = log.rivalHits.filter((h) => h.x === 2 && h.y === 4);
    expect(strikes.filter((h) => h.tick <= 12).map((h) => `${h.tick}:${h.raw}`)).toEqual([
      "4:4",
      "6:4",
      "8:4",
      "10:4",
      "12:4",
    ]);
    expect(strikes.filter((h) => h.tick >= 13 && h.tick <= 29).map((h) => `${h.tick}:${h.raw}`)).toEqual([
      "14:5",
      "17:5",
      "20:5",
      "23:5",
      "26:5",
      "29:5",
    ]);

    const p1Shutters = [...log.rivalShieldByTick.entries()]
      .filter(([t]) => t <= 13)
      .map(([t, v]) => `${t}:${v}`);
    expect(p1Shutters).toEqual(["5:4", "7:4", "9:4", "11:4", "13:4"]);

    const p2Shutters = [...log.rivalShieldByTick.entries()]
      .filter(([t]) => t >= 14 && t <= 30)
      .map(([t, v]) => `${t}:${v}`);
    expect(p2Shutters).toEqual(["15:6", "18:6", "21:6", "24:6", "27:6", "30:6"]);
  });

  it("Phase 3 (Overflow): real produce(source: 'overflow') events return unused Shutter shield +1 tick later (≡1), shrinking 1:1 when met", () => {
    const undisturbed = play([], { encounter: IMMORTAL, horizon: 29 });
    expect(undisturbed.overflowProduces.map((e) => `${e.tick}:${e.value}`)).toEqual([
      "18:6",
      "21:6",
      "24:6",
      "27:6",
    ]);
    const ovfHits = undisturbed.rivalHits.filter((h) => h.x === 1 && h.y === 5);
    expect(ovfHits.map((h) => `${h.tick}:${h.raw}`)).toEqual(["19:6", "22:6", "25:6", "28:6"]);

    // Heavy Core (5,4) → Pipe (5,3) → Pipe (5,2) → Rail Cannon (5,1) hits EVERY ≡0 Shutter for 3 → shrinks 6 → 3!
    const shaved = play(
      [
        tile("straight_pipe", 4, 3, ["S"], ["N"]),
        tile("straight_pipe", 4, 2, ["S"], ["N"]),
        tile("rail_cannon", 4, 1, ["S"], []),
      ],
      { encounter: IMMORTAL, horizon: 29 },
    );
    expect(shaved.overflowProduces.map((e) => `${e.tick}:${e.value}`)).toEqual([
      "18:3",
      "21:3",
      "24:3",
      "27:3",
    ]);
    expect(shaved.rivalHits.filter((h) => h.x === 1 && h.y === 5).map((h) => `${h.tick}:${h.raw}`)).toEqual([
      "19:3",
      "22:3",
      "25:3",
      "28:3",
    ]);

    // Tuning Fork (4,2) on staggered Heavy Cores (holding right tine 1 tick every cycle!) → Portal → Boost Cannon fires 8 on every ≡0 Shutter → ZERO Overflow!
    const starved = play(
      [
        tile("straight_pipe", 2, 4, ["S"], ["N"]),
        at("tuning_fork", 3, 2),
        tile("portal_in", 3, 1, ["S"], []),
        tile("portal_out", 5, 2, [], ["N"]),
        at("boost_cannon", 5, 1),
      ],
      { encounter: IMMORTAL, horizon: 29 },
    );
    expect(starved.overflowProduces).toEqual([]);
    expect(starved.rivalHits.filter((h) => h.x === 1 && h.y === 5)).toEqual([]);
    expect(starved.syncHoldTicks.length).toBeGreaterThanOrEqual(8);
  });

  it("Time Spine +3 telegraphing: forecasts Phase 2 on turn 8, Phase 3 on turn 14, and first Overflow hit on turn 17", () => {
    let state = createCombatState(IMMORTAL, PIECE_DEFS);
    let sawPhase2AtTurn8 = false;
    let sawPhase3AtTurn14 = false;
    let sawFirstOvfAtTurn17 = false;

    for (let turn = 1; turn <= 17; turn++) {
      const ahead = simulateAhead(state, PIECE_DEFS, IMMORTAL, 3);
      if (turn === TEMPO_TURN - 3) {
        sawPhase2AtTurn8 = ahead[2]?.events.some((e) => e.type === "script_event" && e.turn === TEMPO_TURN) ?? false;
      }
      if (turn === OVERFLOW_TURN - 3) {
        sawPhase3AtTurn14 = ahead[2]?.events.some((e) => e.type === "script_event" && e.turn === OVERFLOW_TURN) ?? false;
      }
      if (turn === 17) {
        sawFirstOvfAtTurn17 =
          ahead[2]?.events.some((e) => e.type === "damage" && e.sourceSide === "enemy" && e.x === 1 && e.y === 5 && e.raw === 6) ??
          false;
      }
      state = stepTick(state, PIECE_DEFS, IMMORTAL).nextState;
    }

    expect(sawPhase2AtTurn8).toBe(true);
    expect(sawPhase3AtTurn14).toBe(true);
    expect(sawFirstOvfAtTurn17).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. Losing lines & adversarial regressions (anti-cheese)
// ---------------------------------------------------------------------------

describe("The Clockmaker — losing lines & adversarial regressions", () => {
  it("passive play dies on tick 14 without dealing a scratch", () => {
    const r = play([]);
    expect(r.final.outcome).toBe("defeat");
    expect(r.ticks).toBe(14);
    expect(r.final.enemy.hp).toBe(THE_CLOCKMAKER.enemyMaxHp);
  });

  it("unshielded pure-offense rushes (including Turn-11/12/14 Portal→Cannon dumps and unshielded Fork) all die on tick 14", () => {
    const period2Ring: Placement[] = [
      tile("straight_pipe", 0, 4, ["S"], ["N"]),
      at("resonator", 1, 3),
      tile("portal_in", 1, 2, ["S"], []),
      tile("portal_out", 2, 4, [], ["N"]),
      tile("rail_cannon", 0, 2, ["S"], []),
      tile("rail_cannon", 2, 2, ["S"], []),
    ];
    for (const dumpTurn of [0, 11, 12, 14]) {
      const r = play(period2Ring, {
        actions: {
          1: rotateHeavyCWest,
          ...(dumpTurn > 0
            ? { [dumpTurn]: (s) => place(removeAt(s, 1, 2), tile("rail_cannon", 1, 2, ["S"], [])) }
            : {}),
        },
      });
      expect(r.final.outcome, `unshielded Period-2 Ring dump T${dumpTurn}`).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(dealt(r)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
    }

    const unshieldedFork = play([
      tile("straight_pipe", 2, 4, ["S"], ["N"]),
      at("tuning_fork", 3, 2),
      tile("rail_cannon", 2, 1, ["S"], []),
      tile("rail_cannon", 3, 1, ["S"], []),
      tile("rail_cannon", 4, 1, ["S"], []),
    ]);
    expect(unshieldedFork.final.outcome).toBe("defeat");
    expect(unshieldedFork.ticks).toBe(14);
    expect(dealt(unshieldedFork)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
  });

  it("pre-Phase-3 phase-skip dumps (Turn 16 boosted Period-2 Ring cash-out) cannot kill before Phase 3", () => {
    const p2BoostRush: Placement[] = [
      at("resonator", 1, 4),
      tile("portal_in", 1, 3, ["S"], []),
      tile("portal_out", 2, 5, [], ["N"]),
      at("boost_cannon", 0, 3),
      at("boost_cannon", 2, 3),
      tile("aegis_clamp", 4, 3, ["S"], []),
    ];
    const r = play(p2BoostRush, {
      actions: {
        1: (s) => moveAt(s, 2, 5, 5, 5, 0),
        16: (s) => place(removeAt(s, 1, 3), tile("rail_cannon", 1, 3, ["S"], [])),
      },
    });
    expect(r.final.outcome).toBe("defeat");
    expect(r.ticks).toBeLessThanOrEqual(OVERFLOW_TURN);
    expect(r.final.enemy.hp).toBeGreaterThanOrEqual(50);
  });

  it("Astra's Turn-4 static trace and non-Phase-2-adapted static Pulse Period-2 Rings all lose cleanly", () => {
    const buildPulseRingWithClamps = (
      r5: 0 | 1 | 2,
      r6: 0 | 1 | 2,
      opts: { dumpTurn?: number } = {},
    ): Record<number, Act> => {
      // Heavy-E (5,4): Clamp (5,3) ≡1, Pipe+Clamp (5,2) ≡2, 2Pipes+Clamp (5,1) ≡0.
      // Moved Heavy-C (6,5): Clamp (6,4) ≡1, Pipe+Clamp (6,3) ≡2, 2Pipes+Clamp (6,2) ≡0.
      const c5 =
        r5 === 1
          ? [at("aegis_clamp", 4, 3)]
          : r5 === 2
            ? [at("straight_pipe", 4, 3), at("aegis_clamp", 4, 2)]
            : [at("straight_pipe", 4, 3), at("straight_pipe", 4, 2), at("aegis_clamp", 4, 1)];
      const c6 =
        r6 === 1
          ? [at("aegis_clamp", 5, 4)]
          : r6 === 2
            ? [at("straight_pipe", 5, 4), at("aegis_clamp", 5, 3)]
            : [at("straight_pipe", 5, 4), at("straight_pipe", 5, 3), at("aegis_clamp", 5, 2)];

      const queue: Placement[] = [
        at("portal_in", 1, 3),
        at("portal_out", 2, 5),
        ...c5,
        ...c6,
        at("boost_cannon", 0, 3),
        at("rail_cannon", 2, 3),
      ];
      let qi = 0;
      const drain = (s: CombatState): CombatState => {
        let st = s;
        while (qi < queue.length && st.player.mana >= PIECE_DEFS[queue[qi].defId].cost) {
          st = place(st, queue[qi++]!);
        }
        return st;
      };
      return {
        1: (s) => place(moveAt(s, 2, 5, 5, 5, 0), at("resonator", 1, 4)),
        2: drain,
        3: drain,
        4: drain,
        5: drain,
        6: drain,
        ...(opts.dumpTurn ? { [opts.dumpTurn]: (s) => place(removeAt(s, 1, 3), at("rail_cannon", 1, 3)) } : {}),
      };
    };

    // Non-Phase-2-adapted static pairs (zero ≡2 Strike Clamps: (1,0), (0,1), (0,0), (1,1)) all lose!
    for (const [r5, r6] of [
      [1, 0],
      [0, 1],
      [0, 0],
      [1, 1],
    ] as Array<[0 | 1 | 2, 0 | 1 | 2]>) {
      for (const dumpTurn of [0, 16, 18, 20]) {
        const r = play([], { actions: buildPulseRingWithClamps(r5, r6, { dumpTurn }) });
        expect(r.final.outcome, `static pair (${r5},${r6}) dump T${dumpTurn}`).toBe("defeat");
        expect(r.ticks).toBeLessThanOrEqual(23);
        expect(dealt(r)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
      }
    }
  });

  it("gap-dodging Period-3 Resonator Mainspring Rings that ignore Phase 3 Overflow all lose on tick 23", () => {
    const gapRingP3: Placement[] = [
      tile("straight_pipe", 0, 4, ["S"], ["N"]),
      tile("aegis_clamp", 0, 3, ["S"], []),
      tile("elbow_pipe", 1, 5, ["E"], ["N"]),
      tile("aegis_clamp", 1, 4, ["S"], []),
      tile("straight_pipe", 4, 3, ["S"], ["N"]),
      at("resonator", 3, 2),
      tile("straight_pipe", 3, 1, ["S"], ["N"]),
      tile("portal_in", 3, 0, ["S"], []),
      tile("portal_out", 2, 3, [], ["N"]),
      tile("straight_pipe", 2, 1, ["S"], ["N"]),
      tile("rail_cannon", 2, 0, ["S"], []),
      tile("straight_pipe", 4, 1, ["S"], ["N"]),
      tile("rail_cannon", 4, 0, ["S"], []),
    ];
    for (const dumpTurn of [0, 16, 18, 21]) {
      const r = play(gapRingP3, {
        actions: {
          1: rotateHeavyCWest,
          ...(dumpTurn > 0 ? { [dumpTurn]: (s) => place(removeAt(s, 3, 0), tile("rail_cannon", 3, 0, ["S"], [])) } : {}),
        },
      });
      expect(r.final.outcome, `gapRingP3 dump T${dumpTurn}`).toBe("defeat");
      expect(r.ticks).toBe(23);
      expect(dealt(r)).toBeLessThanOrEqual(74);
    }
  });

  it("Phase-1-only static builds (never adapting to Tempo + Overflow) lose cleanly", () => {
    const staticP1 = play([
      tile("straight_pipe", 0, 4, ["S"], ["N"]),
      tile("aegis_clamp", 0, 3, ["S"], []),
      at("boost_cannon", 2, 4),
      at("boost_cannon", 4, 3),
    ]);
    expect(staticP1.final.outcome).toBe("defeat");
    expect(staticP1.ticks).toBe(19);
    expect(staticP1.final.enemy.hp).toBeGreaterThan(50);
  });

  it("Astra's tick-22 Fork→Resonator+Portal-Ring Overflow-ignoring races lose on tick 22 with ≥ 10 rival HP standing", () => {
    // Astra chained Tuning Fork (3,3) → Resonator (4,2) + Portal Ring, taking 6 unblocked Overflow on
    // ticks 19 & 22 (dealt 124 on the exact T1-Cannon trace and 128 on the T15-Cannon variant). At
    // enemyMaxHp = 136, BOTH die on tick 22 with The Clockmaker standing (12 HP & 8 HP)!
    const astraT1Cannon = play([], {
      actions: {
        1: (s) => {
          let st = moveAt(s, 2, 5, 1, 5, 0);
          st = moveAt(st, 4, 4, 3, 5, 0);
          st = place(st, tile("straight_pipe", 0, 4, ["S"], ["N"]));
          return place(st, tile("rail_cannon", 0, 3, ["S"], []));
        },
        2: (s) => place(s, at("tuning_fork", 2, 3)),
        3: (s) => place(place(s, at("resonator", 3, 2)), tile("straight_pipe", 3, 1, ["S"], ["N"])),
        4: (s) =>
          place(
            place(place(s, tile("portal_in", 3, 0, ["S"], [])), tile("portal_out", 4, 3, [], ["N"])),
            tile("rail_cannon", 4, 1, ["S"], []),
          ),
        5: (s) => place(removeAt(s, 0, 3), tile("aegis_clamp", 0, 3, ["S"], [])),
        6: (s) =>
          place(
            place(place(s, at("boost_cannon", 2, 1)), tile("straight_pipe", 1, 2, ["S"], ["N"])),
            tile("straight_pipe", 1, 1, ["S"], ["N"]),
          ),
        7: (s) => place(s, tile("aegis_clamp", 1, 0, ["S"], [])),
        15: (s) => removeAt(s, 0, 3),
      },
    });
    expect(astraT1Cannon.final.outcome).toBe("defeat");
    expect(astraT1Cannon.ticks).toBe(22);
    expect(astraT1Cannon.final.enemy.hp).toBeGreaterThanOrEqual(10);
    expect(astraT1Cannon.rivalHits.filter((h) => h.x === 1 && h.y === 5).map((h) => `${h.tick}:${h.raw}`)).toEqual([
      "19:6",
      "22:6",
    ]);

    const astraT15Cannon = play([], {
      actions: {
        1: (s) => {
          let st = moveAt(s, 2, 5, 1, 5, 0);
          st = moveAt(st, 4, 4, 3, 5, 0);
          st = place(st, tile("straight_pipe", 0, 4, ["S"], ["N"]));
          return place(st, tile("aegis_clamp", 0, 3, ["S"], []));
        },
        2: (s) => place(s, at("tuning_fork", 2, 3)),
        3: (s) => place(place(s, at("resonator", 3, 2)), tile("straight_pipe", 3, 1, ["S"], ["N"])),
        4: (s) =>
          place(
            place(place(s, tile("portal_in", 3, 0, ["S"], [])), tile("portal_out", 4, 3, [], ["N"])),
            tile("rail_cannon", 4, 1, ["S"], []),
          ),
        5: (s) => place(s, at("boost_cannon", 2, 1)),
        6: (s) =>
          place(
            place(place(s, tile("straight_pipe", 1, 2, ["S"], ["N"])), tile("straight_pipe", 1, 1, ["S"], ["N"])),
            tile("aegis_clamp", 1, 0, ["S"], []),
          ),
        15: (s) => place(removeAt(s, 0, 3), tile("rail_cannon", 0, 3, ["S"], [])),
      },
    });
    expect(astraT15Cannon.final.outcome).toBe("defeat");
    expect(astraT15Cannon.ticks).toBe(22);
    expect(astraT15Cannon.final.enemy.hp).toBeGreaterThanOrEqual(7);
  });

  it("adapting to Phase 2 without mitigating Phase 3 Overflow loses to the Overflow return", () => {
    const noOvfResponse = play(LINE3_BASE, {
      actions: {
        1: moveHeavyETo45,
        12: line3CoreToClamp,
        13: line3DodgeLeft,
        14: line3DodgeRight,
        15: line3PulseToCannon,
      },
    });
    expect(noOvfResponse.final.outcome).toBe("defeat");
    expect(noOvfResponse.ticks).toBe(25);
    expect(noOvfResponse.final.enemy.hp).toBeGreaterThan(40);
    expect(noOvfResponse.rivalHits.at(-1)).toMatchObject({ tick: 25, x: 1, y: 5, raw: 4 });
  });
});

// ---------------------------------------------------------------------------
// 4. Five distinct verified winning archetypes + ablations + Bin coverage audit
// ---------------------------------------------------------------------------

describe("The Clockmaker — five winning archetypes (with engine proofs, ablations & 1-turn delays)", () => {
  it("Line 1 (literal Hint 3 replay) — Tuning Fork Wall-Breaker (zero Portal, zero retunes): real latch hold + sync_release every cycle, 0 Overflow, wins tick 48 at 6/22 HP", () => {
    const literalHint3 = play(LINE1_LITERAL_HINT3);
    expect(literalHint3.final.outcome).toBe("victory");
    expect(literalHint3.ticks).toBe(48);
    expect(literalHint3.final.player.hp).toBe(6);
    expect(literalHint3.edits).toBe(0);
    expect(literalHint3.playerClashes).toBe(0);
    expect(literalHint3.rivalClashes).toBe(0);
    expect(literalHint3.overflowProduces).toEqual([]);
    expect(literalHint3.usedDefIds.has("portal_in")).toBe(false);
    expect(literalHint3.usedDefIds.has("portal_out")).toBe(false);

    // Sync Gate tines visibly hold ≥ 1 tick EVERY Phase 2/3 cycle, and sync_release fires every cycle!
    const p23SyncReleases = literalHint3.syncReleases.filter((e) => e.tick >= 12 && e.tick <= 45);
    expect(p23SyncReleases.map((e) => e.tick)).toEqual([12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45]);
    for (const relTick of p23SyncReleases.map((e) => e.tick)) {
      // Right tine holds at relTick - 2 (loaded at ≡1, waits through ≡2, releases at ≡0).
      expect(literalHint3.syncHoldTicks).toContain(relTick - 2);
    }
    // 6-damage wall-breaker core shot lands on every ≡0 Shutter (starving ⛨ 6 to 0 Overflow)!
    for (const t of [15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48]) {
      const shutterHits = literalHint3.playerShots.filter((s) => s.tick === t && s.x === 4 && s.y === 0);
      expect(shutterHits.map((h) => h.raw)).toEqual([6]);
    }

    // Fork-first natural build order.
    const forkFirst = play(LINE1_FORK_FIRST);
    expect(forkFirst.final.outcome).toBe("victory");
    expect(forkFirst.ticks).toBe(48);
    expect(forkFirst.final.player.hp).toBe(6);
    expect(forkFirst.overflowProduces).toEqual([]);

    // 1-turn hesitation (starts placing on turn 2).
    const delayed = play(LINE1_LITERAL_HINT3, { startTurn: 2 });
    expect(delayed.final.outcome).toBe("victory");
    expect(delayed.ticks).toBe(48);
    expect(delayed.final.player.hp).toBe(6);
    expect(delayed.overflowProduces).toEqual([]);

    // Ablation: replacing Tuning Fork with plain pipes + Resonator without latching breaks the synced volley and LOSES!
    const ablated = play(LINE1_NO_FORK_ABLATION, {
      encounter: { ...THE_CLOCKMAKER, playerTrayDefIds: [...THE_CLOCKMAKER.playerTrayDefIds, "straight_pipe"] },
    });
    expect(ablated.final.outcome).toBe("defeat");
    expect(ablated.ticks).toBe(20);
    expect(ablated.syncReleases).toEqual([]);
    expect(ablated.final.enemy.hp).toBeGreaterThanOrEqual(70);
  });

  it("Line 2 — Resonator Mainspring Ring + Defense: climbing period-3 ring starves Overflow, wins tick 36 at 6/22 HP", () => {
    const defFirst = play([...LINE2_DEFENSE, ...LINE2_RING], { actions: { 1: rotateHeavyCWest } });
    expect(defFirst.final.outcome).toBe("victory");
    expect(defFirst.ticks).toBe(36);
    expect(defFirst.final.player.hp).toBe(6);
    expect(defFirst.playerClashes).toBe(0);
    expect(defFirst.rivalClashes).toBe(0);
    expect(defFirst.overflowProduces).toEqual([]);
    const ringTotals = [12, 15, 18, 21, 24, 27, 30, 33, 36].map((t) =>
      defFirst.playerShots.filter((s) => s.tick === t).reduce((sum, s) => sum + s.raw, 0),
    );
    expect(ringTotals).toEqual([9, 12, 15, 18, 21, 24, 27, 30, 33]);

    // 1-turn hesitation (starts placing & rotating on turn 2).
    const delayed = play([...LINE2_DEFENSE, ...LINE2_RING], { startTurn: 2, actions: { 2: rotateHeavyCWest } });
    expect(delayed.final.outcome).toBe("victory");
    expect(delayed.ticks).toBe(36);
    expect(delayed.final.player.hp).toBe(6);
    expect(delayed.overflowProduces).toEqual([]);
  });

  it("Line 3 — Live Re-Phase (Read → Dodge → Stop Dodging; no Fork, no Ring): wins tick 49 at 7/22 HP", () => {
    const adaptive = play(LINE3_BASE, {
      actions: {
        1: moveHeavyETo45,
        13: line3T13ClampAndPrepLeft,
        14: line3T14DodgeLeftAndPrepRight,
        15: line3T15FinishDodgeRight,
        16: line3PulseToCannon,
        17: line3StopDodgingRight,
      },
    });
    expect(adaptive.final.outcome).toBe("victory");
    expect(adaptive.ticks).toBe(49);
    expect(adaptive.final.player.hp).toBe(7);
    expect(adaptive.playerClashes).toBe(0);
    expect(adaptive.rivalClashes).toBe(0);
    expect(adaptive.usedDefIds.has("tuning_fork")).toBe(false);
    expect(adaptive.usedDefIds.has("portal_in")).toBe(false);
    expect(adaptive.overflowProduces.map((o) => `${o.tick}:${o.value}`)).toEqual([
      "21:1",
      "27:1",
      "33:1",
      "39:1",
      "45:1",
    ]);
    expect(adaptive.rivalHits.filter((h) => h.x === 2 && h.tick >= 14 && h.hpLoss > 0)).toEqual([]);

    // Unhurried Tempo retune order (one edit per turn, T13..T17) also wins cleanly at 6/22 HP.
    const steady = play(LINE3_BASE, {
      actions: {
        1: moveHeavyETo45,
        13: line3CoreToClamp,
        14: line3DodgeLeft,
        15: line3DodgeRight,
        16: line3PulseToCannon,
        17: line3StopDodgingRight,
      },
    });
    expect(steady.final.outcome).toBe("victory");
    expect(steady.ticks).toBe(52);
    expect(steady.final.player.hp).toBe(6);

    // 1-turn hesitation (starts moving & placing on turn 2).
    const delayed = play(LINE3_BASE, {
      startTurn: 2,
      actions: {
        2: moveHeavyETo45,
        13: line3T13ClampAndPrepLeft,
        14: line3T14DodgeLeftAndPrepRight,
        15: line3T15FinishDodgeRight,
        16: line3PulseToCannon,
        17: line3StopDodgingRight,
      },
    });
    expect(delayed.final.outcome).toBe("victory");
    expect(delayed.ticks).toBe(49);
    expect(delayed.final.player.hp).toBe(7);
  });

  it("Line 4 — Sync Gate Fork-less Wall-Breaker: latches uneven Heavy Cores into 2× Boost Cannon (5+5=10 on ≡0), 0 Overflow, wins tick 34 at 7/22 HP", () => {
    const run = play(LINE4_SYNC_WALLBREAKER, { actions: { 1: moveHeavyCTo45East, 13: line4ClampSlide } });
    expect(run.final.outcome).toBe("victory");
    expect(run.ticks).toBe(34);
    expect(run.final.player.hp).toBe(7);
    expect(run.playerClashes).toBe(0);
    expect(run.rivalClashes).toBe(0);
    expect(run.overflowProduces).toEqual([]);
    expect(run.usedDefIds.has("tuning_fork")).toBe(false);

    // Sync Gate visibly holds 2 ticks every cycle before releasing together.
    const p23Releases = run.syncReleases.filter((e) => e.tick >= 13 && e.tick <= 31);
    expect(p23Releases.length).toBeGreaterThanOrEqual(6);
    for (const relTick of p23Releases.map((e) => e.tick)) {
      expect(run.syncHoldTicks).toContain(relTick - 2);
      expect(run.syncHoldTicks).toContain(relTick - 3);
    }

    // 2× Boost Cannon lands 5 + 5 = 10 on the same ≡0 tick across 7 cycles (15..33)!
    const syncedShutterTicks = [15, 18, 21, 24, 27, 30, 33].filter((t) => {
      const pair = run.playerShots.filter((s) => s.tick === t && (s.x === 4 || s.x === 5) && s.raw === 5);
      return pair.length === 2;
    });
    expect(syncedShutterTicks).toEqual([15, 18, 21, 24, 27, 30, 33]);

    // 1-turn hesitation (starts moving & placing on turn 2).
    const delayed = play(LINE4_SYNC_WALLBREAKER, { startTurn: 2, actions: { 2: moveHeavyCTo45East, 13: line4ClampSlide } });
    expect(delayed.final.outcome).toBe("victory");
    expect(delayed.ticks).toBe(34);
    expect(delayed.final.player.hp).toBe(7);
    expect(delayed.playerClashes).toBe(0);
    expect(delayed.overflowProduces).toEqual([]);

    // Ablation: replacing Sync Gate with straight pipes breaks EVERY 5+5=10 ≡0 volley and leaks Overflow!
    const ablatedEnc: EncounterDefinition = {
      ...THE_CLOCKMAKER,
      playerTrayDefIds: [...THE_CLOCKMAKER.playerTrayDefIds, "straight_pipe", "straight_pipe"],
    };
    const ablated = play(LINE4_NO_SYNC_ABLATION, {
      encounter: ablatedEnc,
      actions: { 1: moveHeavyCTo45East, 13: line4ClampSlide },
    });
    expect(ablated.syncReleases).toEqual([]);
    const ablatedSyncedShutters = [15, 18, 21, 24, 27, 30, 33].filter((t) => {
      const pair = ablated.playerShots.filter((s) => s.tick === t && (s.x === 4 || s.x === 5) && s.raw === 5);
      return pair.length === 2;
    });
    expect(ablatedSyncedShutters).toEqual([]);
    expect(ablated.overflowProduces.length).toBeGreaterThanOrEqual(2);
  });

  it("Line 5 — Capacitor Overflow-Dodge: attacks gaps (100% outside ≡0), lets 6 Overflows fire, merges 2 lanes in Capacitor → Clamp to block ≥ 4 each, wins tick 35 at 8–10/22 HP", () => {
    const runT13 = play(LINE5_CAPACITOR_DODGE, { actions: { 1: rotateHeavyEEast, 13: line5MergePulseIntoCap } });
    expect(runT13.final.outcome).toBe("victory");
    expect(runT13.ticks).toBe(35);
    expect(runT13.final.player.hp).toBe(10);
    expect(runT13.playerClashes).toBe(0);
    expect(runT13.rivalClashes).toBe(0);

    // ≥ 75% (in fact 100%) of Phase 3 damage lands outside ≡0 ticks!
    const p3Shots = runT13.playerShots.filter((s) => s.tick >= 18);
    const p3TotalRaw = p3Shots.reduce((sum, s) => sum + s.raw, 0);
    const p3OutsideZeroRaw = p3Shots.filter((s) => s.tick % 3 !== 0).reduce((sum, s) => sum + s.raw, 0);
    expect(p3TotalRaw).toBeGreaterThan(0);
    expect(p3OutsideZeroRaw / p3TotalRaw).toBeGreaterThanOrEqual(0.75);

    // ≥ 4 (in fact 6!) full 6-Overflow returns fire on ≡1 ticks (19, 22, 25, 28, 31, 34),
    // and Capacitor → Aegis Clamp ends ≥ 1 tick per cycle with storedValue > 0 and blocks ≥ 4 of EACH!
    const ovfHits = runT13.rivalHits.filter((h) => h.x === 1 && h.y === 5);
    expect(ovfHits.map((h) => h.tick)).toEqual([19, 22, 25, 28, 31, 34]);
    expect(ovfHits.every((h) => h.raw === 6)).toBe(true);
    expect(ovfHits.every((h) => h.blocked >= 4)).toBe(true);
    for (const hitTick of ovfHits.map((h) => h.tick)) {
      // Capacitor banked charge on hitTick - 3 and hitTick - 2 before releasing on hitTick - 1!
      expect(runT13.capacitorHoldTicks).toContain(hitTick - 2);
    }

    // Turn 15 retune & 1-turn hesitation (starts rotating & placing on turn 2) both win comfortably.
    const runT15 = play(LINE5_CAPACITOR_DODGE, { actions: { 1: rotateHeavyEEast, 15: line5MergePulseIntoCap } });
    expect(runT15.final.outcome).toBe("victory");
    expect(runT15.ticks).toBe(35);
    expect(runT15.final.player.hp).toBe(8);
    expect(runT15.rivalHits.filter((h) => h.x === 1 && h.y === 5).every((h) => h.blocked >= 4)).toBe(true);

    const delayed = play(LINE5_CAPACITOR_DODGE, {
      startTurn: 2,
      actions: { 2: rotateHeavyEEast, 15: line5MergePulseIntoCap },
    });
    expect(delayed.final.outcome).toBe("victory");
    expect(delayed.ticks).toBe(35);
    expect(delayed.final.player.hp).toBe(6);

    // Ablations: removing Capacitor loses to Overflow on tick 25; removing Split Guard loses on tick 34!
    const noCap = play(LINE5_NO_CAP_ABLATION, {
      encounter: { ...THE_CLOCKMAKER, playerTrayDefIds: [...THE_CLOCKMAKER.playerTrayDefIds, "straight_pipe"] },
      actions: { 1: rotateHeavyEEast },
    });
    expect(noCap.final.outcome).toBe("defeat");
    expect(noCap.ticks).toBe(25);
    expect(noCap.capacitorHoldTicks).toEqual([]);

    const noSplitGuard = play(LINE5_NO_SPLIT_GUARD_ABLATION, {
      encounter: { ...THE_CLOCKMAKER, playerTrayDefIds: [...THE_CLOCKMAKER.playerTrayDefIds, "elbow_pipe"] },
      actions: { 1: rotateHeavyEEast, 15: line5MergePulseIntoCap },
    });
    expect(noSplitGuard.final.outcome).toBe("defeat");
    expect(noSplitGuard.ticks).toBe(34);
  });

  it("Bin coverage audit: every non-pipe card in L10's Bin earns its slot in at least one verified winning archetype", () => {
    const wins = [
      play(LINE1_LITERAL_HINT3),
      play([...LINE2_DEFENSE, ...LINE2_RING], { actions: { 1: rotateHeavyCWest } }),
      play(LINE3_BASE, {
        actions: {
          1: moveHeavyETo45,
          13: line3T13ClampAndPrepLeft,
          14: line3T14DodgeLeftAndPrepRight,
          15: line3T15FinishDodgeRight,
          16: line3PulseToCannon,
          17: line3StopDodgingRight,
        },
      }),
      play(LINE4_SYNC_WALLBREAKER, { actions: { 1: moveHeavyCTo45East, 13: line4ClampSlide } }),
      play(LINE5_CAPACITOR_DODGE, { actions: { 1: rotateHeavyEEast, 13: line5MergePulseIntoCap } }),
    ];
    for (const w of wins) {
      expect(w.final.outcome).toBe("victory");
      expect(w.ticks).toBeLessThanOrEqual(50);
      // Lane 2 Boss HP Standard: every main archetype finishes comfortably (≥ 6/22 HP = ≥ 27% HP).
      expect(w.final.player.hp).toBeGreaterThanOrEqual(6);
    }

    const covered = new Set(wins.flatMap((w) => [...w.usedDefIds]));
    const nonPipeBinIds = new Set(
      THE_CLOCKMAKER.playerTrayDefIds.filter((id) => id !== "straight_pipe" && id !== "elbow_pipe"),
    );
    for (const id of nonPipeBinIds) {
      expect(covered.has(id), `Bin card "${id}" must be used by at least one verified winning archetype`).toBe(true);
    }
  });

  it("mandatory D18 Bin-dump test: plausibly dumping every non-pipe Bin card + filling all 36/36 cells of the 6×6 yard without phase/sync discipline loses cleanly", () => {
    const nonPipeBin = THE_CLOCKMAKER.playerTrayDefIds.filter((id) => id !== "straight_pipe" && id !== "elbow_pipe").sort();
    // All 15 non-pipe Bin cards (25 cells) + 8 pipes/elbows (8 cells) + 3 starters (3 cells) = 36/36 cells (100% full 6×6 board!).
    const fullDump: Placement[] = [
      // Core 0 (0,5): Boost Cannon (0,4)-(0,3), plus Resonator (1,2) [(0,2),(1,2),(2,2)] → Clamps (0,1)/(1,1)/(2,1)
      at("boost_cannon", 0, 4),
      at("resonator", 1, 2),
      tile("aegis_clamp", 0, 1, ["S"], []),
      tile("aegis_clamp", 1, 1, ["S"], []),
      tile("aegis_clamp", 2, 1, ["S"], []),
      // Core 2 (2,5): Pipe (2,4) → flipped Split Guard (2,3) [(2,3)&(1,3)] + Capacitor (1,4) → Rail Cannon (1,5)
      tile("straight_pipe", 2, 4, ["S"], ["N"]),
      at("split_guard", 2, 3, 0, true),
      at("capacitor", 1, 4),
      tile("rail_cannon", 1, 5, ["S"], []),
      // Core 4 (4,4): Tuning Fork centered at (4,2) [(3,3),(3,2),(4,2),(5,2),(5,3)] — right tine unaligned!
      at("tuning_fork", 4, 2),
      tile("rail_cannon", 3, 1, ["S"], []),
      tile("rail_cannon", 4, 1, ["S"], []),
      at("boost_cannon", 5, 1), // occupies (5,1) & (5,0)
      // Sync Gate at (4,5)-(5,5)
      at("sync_gate", 4, 5),
      // Portal pair + 7 remaining conduits filling every single remaining cell (36/36 cells!)
      tile("portal_in", 3, 5, ["S"], []),
      tile("portal_out", 5, 4, [], ["N"]),
      tile("straight_pipe", 0, 0, ["S"], ["N"]),
      tile("straight_pipe", 1, 0, ["S"], ["N"]),
      tile("straight_pipe", 2, 0, ["S"], ["N"]),
      tile("straight_pipe", 3, 0, ["S"], ["N"]),
      tile("elbow_pipe", 4, 0, ["S"], ["E"]),
      tile("elbow_pipe", 3, 4, ["S"], ["E"]),
      tile("elbow_pipe", 4, 3, ["S"], ["E"]),
    ];
    expect(
      fullDump
        .map((p) => p.defId)
        .filter((id) => id !== "straight_pipe" && id !== "elbow_pipe")
        .sort(),
    ).toEqual(nonPipeBin);
    const run = play(fullDump);
    expect(run.final.outcome).toBe("defeat");
    expect(run.final.player.hp).toBe(0);
  });
});
