import { describe, expect, it } from "vitest";
import { flipPiece, placePiece, removePiece } from "../../../engine/actions";
import { DIRECTIONS, transformDir, transformPorts } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { REDLINE, REDLINE_FLIP_TURN, REDLINE_SECOND_FLIP_TURN, REDLINE_SHUT_TURN } from "./l09_redline";

/** Every line here is decided by tick 57 (Redline's second cascade); 80 leaves room for slow defeats. */
const HORIZON = 80;
const VALVE: [number, number] = [2, 4];
const TOP_BEND: [number, number] = [3, 1];

// ---------------------------------------------------------------------------
// Placement vocabulary: `from` = the side an orb ENTERS through, `to` = the side it leaves through.
// ---------------------------------------------------------------------------

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

/** The pose of a single-cell piece whose world ports are exactly `ins` (inputs) and `outs` (outputs). */
function pose(defId: string, x: number, y: number, ins: Direction[], outs: Direction[]): Placement {
  const def = PIECE_DEFS[defId];
  for (const flipped of [false, true]) {
    for (const rotation of [0, 1, 2, 3] as Rotation[]) {
      const p = transformPorts(def.cells[0].ports, rotation, flipped);
      const okIn = DIRECTIONS.every((d) => (p[d] === "input") === ins.includes(d));
      const okOut = DIRECTIONS.every((d) => (p[d] === "output") === outs.includes(d));
      if (okIn && okOut) return { defId, x, y, rotation, flipped };
    }
  }
  throw new Error(`No pose of ${defId} with in ${ins.join()} / out ${outs.join()}`);
}

const tile = (defId: string, x: number, y: number, from: Direction, to: Direction) => pose(defId, x, y, [from], [to]);
const sink = (defId: string, x: number, y: number, from: Direction) => pose(defId, x, y, [from], []);
const multi = (defId: string, x: number, y: number, rotation: Rotation, flipped = false): Placement => ({
  defId,
  x,
  y,
  rotation,
  flipped,
});

/** Skim Pipe entered through `from`, main payload out `main`, the skimmed 1 out `tap`. */
function skim(x: number, y: number, from: Direction, main: Direction, tap: Direction): Placement {
  for (const flipped of [false, true]) {
    for (const rotation of [0, 1, 2, 3] as Rotation[]) {
      if (transformDir("S", rotation, flipped) !== from) continue;
      if (transformDir("N", rotation, flipped) !== main || transformDir("E", rotation, flipped) !== tap) continue;
      return { defId: "skim_pipe", x, y, rotation, flipped };
    }
  }
  throw new Error(`No Skim Pipe pose ${from} → ${main} + ${tap}`);
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

type Act = (s: CombatState) => CombatState;

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function pieceAt(state: CombatState, [x, y]: [number, number]) {
  const found = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!found) throw new Error(`No piece at (${x},${y}) on turn ${state.turn}`);
  return found;
}

/** Press F on the piece at `at` (a valve elbow / bend). Costs 1 mana. */
function flipAt(at: [number, number]): Act {
  return (state) => {
    const res = flipPiece(state, PIECE_DEFS, pieceAt(state, at).instanceId);
    if (!res.ok) throw new Error(`Cannot flip (${at}) on turn ${state.turn}: ${res.reason}`);
    return res.state;
  };
}

/** Pull the piece at `at` back to the Bin (free) and drop `next` in its place. */
function swapAt(at: [number, number], next: Placement): Act {
  return (state) => {
    const res = removePiece(state, PIECE_DEFS, pieceAt(state, at).instanceId);
    if (!res.ok) throw new Error(`Cannot clear (${at}) on turn ${state.turn}: ${res.reason}`);
    return place(res.state, next);
  };
}

interface Shot {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  /** Turn on which the last queued piece went down. */
  builtOnTurn: number;
  playerShots: Shot[];
  rivalHits: Shot[];
  playerShields: Array<{ tick: number; value: number }>;
  rivalShields: Array<{ tick: number; value: number }>;
  events: TickEvent[][];
}

/**
 * Builds `machine` in order, as fast as 5 mana a turn allows (never skipping ahead in the queue), then
 * lets it run. `actions[turn]` is applied during that turn's action phase, after the build step.
 * Turn `n` is followed by tick `n`.
 */
function play(
  machine: Placement[],
  opts: { actions?: Record<number, Act>; encounter?: EncounterDefinition; horizon?: number } = {},
): RunLog {
  const encounter = opts.encounter ?? REDLINE;
  let state = createCombatState(encounter, PIECE_DEFS);
  const queue = [...machine];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerShots: [],
    rivalHits: [],
    playerShields: [],
    rivalShields: [],
    events: [],
  };
  while (state.outcome === "ongoing" && log.ticks < (opts.horizon ?? HORIZON)) {
    while (queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
      state = place(state, queue.shift()!);
      if (queue.length === 0) log.builtOnTurn = state.turn;
    }
    const act = opts.actions?.[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, encounter);
    const tick = ++log.ticks;
    log.events.push(r.events);
    for (const e of r.events) {
      if (e.type === "damage") {
        const shot = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerShots : log.rivalHits).push(shot);
      }
      if (e.type === "shield") (e.side === "player" ? log.playerShields : log.rivalShields).push({ tick, value: e.value });
    }
    state = r.nextState;
  }
  if (queue.length > 0) throw new Error(`Machine never finished building (${queue.length} pieces left)`);
  log.final = state;
  return log;
}

const shots = (list: Shot[], minRaw = 0) => list.filter((s) => s.raw > minRaw).map((s) => [s.tick, s.raw] as const);
const dealt = (log: RunLog) => log.playerShots.reduce((sum, s) => sum + s.hpLoss, 0);
/** The player's real hits (the 2s off track B land on Redline's even-tick ⛨2 and are noise). */
const big = (log: RunLog) => shots(log.playerShots, 2);

/** Redline unchanged, but nobody can die: shows the rival's full schedule. */
const IMMORTAL: EncounterDefinition = { ...REDLINE, playerMaxHp: 9999, enemyMaxHp: 9999 };
/** Empty rival board, nobody can die: pure reactor curves. */
const SANDBOX: EncounterDefinition = { ...IMMORTAL, enemyInitialPieces: [], scriptedEvents: [] };

// ---------------------------------------------------------------------------
// Verified player machines (Pulse Core locked & primed at (3,5)).
// ---------------------------------------------------------------------------

/**
 * The Momentum Reactor (15 mana with its sink: turns 1–3 at 5 mana). 8-tick ring, 4 trains, v → 2v + 12
 * per lap: Combiner (3,4) S + W → N · Skim (3,3) tap E · Elbow (4,3) W → N into track B · Shuttle 2×
 * (3,2)/(4,2) · Momentum Bend (3,1) S → W · Momentum Bend (2,1) E → S · Rail Spur (2,2)–(2,3) flowing
 * S · VALVE Elbow (2,4) N → E into the Combiner (F → N → W).
 */
const MOMENTUM_RING: Placement[] = [
  pose("combiner", 3, 4, ["S", "W"], ["N"]),
  skim(3, 3, "S", "N", "E"),
  tile("elbow_pipe", 4, 3, "W", "N"),
  multi("shuttle_doubler", 3, 2, 0),
  tile("momentum_elbow", 3, 1, "S", "W"),
  tile("momentum_elbow", 2, 1, "E", "S"),
  multi("momentum_bar", 2, 2, 2),
  tile("elbow_pipe", 2, 4, "N", "E"),
];

/** Same ring with plain elbows and pipes instead of the Momentum tiles (Flywheel's ring). */
const PLAIN_RING: Placement[] = [
  pose("combiner", 3, 4, ["S", "W"], ["N"]),
  skim(3, 3, "S", "N", "E"),
  tile("elbow_pipe", 4, 3, "W", "N"),
  multi("shuttle_doubler", 3, 2, 0),
  tile("elbow_pipe", 3, 1, "S", "W"),
  tile("elbow_pipe", 2, 1, "E", "S"),
  tile("straight_pipe", 2, 2, "N", "S"),
  tile("straight_pipe", 2, 3, "N", "S"),
  tile("elbow_pipe", 2, 4, "N", "E"),
];

const WEST_CANNON = sink("rail_cannon", 1, 4, "E");
const WEST_CLAMP = sink("aegis_clamp", 1, 4, "E");

/** C · Race: Rail Cannon West of the valve. */
const RACE = [...MOMENTUM_RING, WEST_CANNON];
/** A · Shield, then sword: Clamp West of the valve, plus Combiner (4,1) (W + S → N) → Rail Cannon (4,0). */
const SHIELD_THEN_SWORD = [
  ...MOMENTUM_RING,
  WEST_CLAMP,
  pose("combiner", 4, 1, ["W", "S"], ["N"]),
  sink("rail_cannon", 4, 0, "S"),
];
/** A′ · One valve: Clamp West of the valve, swapped for a Rail Cannon after the cascade. */
const SHIELD_SWAP = [...MOMENTUM_RING, WEST_CLAMP];
/** B · Split Guard: valve → Straight Pipe (1,4) E → W → Split Guard (0,4) (in E, clamp at (0,5)) → Rail Cannon (0,3). */
const SPLIT_GUARD_TAIL = [
  tile("straight_pipe", 1, 4, "E", "W"),
  multi("split_guard", 0, 4, 3, true),
  sink("rail_cannon", 0, 3, "S"),
];
const SPLIT_GUARD = [...MOMENTUM_RING, ...SPLIT_GUARD_TAIL];

/**
 * C2 · Twin Echo quadrupler (hands-free): Bend (3,4) S → W · Spur (2,4)–(1,4) flowing W · Bend (0,4)
 * E → N (12) · Elbow (0,3) S → E · Alternator (1,3) in W → E / N · Elbow (1,2) S → E · Echo Frames at
 * (2,3) and (2,2) flowing East, wrapping both tracks of the Shuttle 2× (3,3)/(3,2) · Rail Cannons
 * (5,3), (5,2) facing West.
 */
const TWIN_ECHO = [
  tile("momentum_elbow", 3, 4, "S", "W"),
  multi("momentum_bar", 2, 4, 3),
  tile("momentum_elbow", 0, 4, "E", "N"),
  tile("elbow_pipe", 0, 3, "S", "E"),
  pose("alternator_gate", 1, 3, ["W"], ["E", "N"]),
  tile("elbow_pipe", 1, 2, "S", "E"),
  multi("echo_frame", 2, 3, 1),
  multi("echo_frame", 2, 2, 1),
  multi("shuttle_doubler", 3, 3, 1, true),
  sink("rail_cannon", 5, 3, "W"),
  sink("rail_cannon", 5, 2, "W"),
];

/** Straight Pulse → Spur → Bend → Bend (12) → Skim → Shuttle 2× ping-pong (both tracks into cannons). */
const PING_PONG = [
  multi("momentum_bar", 3, 4, 0),
  tile("momentum_elbow", 3, 2, "S", "W"),
  tile("momentum_elbow", 2, 2, "E", "S"),
  skim(2, 3, "N", "S", "W"),
  tile("elbow_pipe", 1, 3, "E", "S"),
  multi("shuttle_doubler", 2, 4, 2),
  sink("rail_cannon", 2, 5, "N"),
  sink("rail_cannon", 1, 5, "N"),
];
/** Straight Pulse → Spur → Bend → Bend (12) → Alternator → Shuttle 2× (both tracks double: 24s). */
const ALT_LINE = [
  multi("momentum_bar", 3, 4, 0),
  tile("momentum_elbow", 3, 2, "S", "W"),
  tile("momentum_elbow", 2, 2, "E", "S"),
  pose("alternator_gate", 2, 3, ["N"], ["S", "W"]),
  tile("elbow_pipe", 1, 3, "E", "S"),
  multi("shuttle_doubler", 2, 4, 2),
  sink("rail_cannon", 2, 5, "N"),
  sink("rail_cannon", 1, 5, "N"),
];

/**
 * D18 Bin-dump: plausibly wires ALL 21 Bin cards onto the 6×6 board (Straight Pipe → Momentum Bend
 * → Bend → Rail Spur → Alternator splitting into an Echo+Skim+Shuttle+Clamp+Combiner+SplitGuard+Cannon
 * branch and an Echo+Combiner+Pipe+Elbow+Cannon branch). Places every Bin card (`tray.length === 0`)
 * and still loses.
 */
const BIN_DUMP: Placement[] = [
  tile("momentum_elbow", 3, 4, "S", "E"),
  tile("momentum_elbow", 4, 4, "W", "N"),
  multi("momentum_bar", 4, 3, 0),
  pose("alternator_gate", 4, 1, ["S"], ["N", "E"]),
  // Branch A (North): Echo Frame wrapping Straight Pipe → Skim → Shuttle 2× → Pipes+Clamp & Combiner+SplitGuard+Cannon
  tile("elbow_pipe", 4, 0, "S", "W"),
  multi("echo_frame", 3, 0, 3),
  tile("straight_pipe", 2, 0, "E", "W"),
  tile("elbow_pipe", 0, 0, "E", "S"),
  skim(0, 1, "N", "S", "E"),
  tile("elbow_pipe", 1, 1, "W", "S"),
  multi("shuttle_doubler", 1, 2, 2),
  tile("straight_pipe", 0, 3, "N", "S"),
  tile("straight_pipe", 0, 4, "N", "S"),
  sink("aegis_clamp", 0, 5, "N"),
  pose("combiner", 1, 3, ["N", "E"], ["S"]),
  multi("split_guard", 1, 4, 2, true),
  sink("rail_cannon", 1, 5, "N"),
  // Branch B (East): Elbow → Echo Frame wrapping Combiner → Cannon
  tile("elbow_pipe", 5, 1, "W", "S"),
  multi("echo_frame", 5, 2, 2),
  pose("combiner", 5, 3, ["N", "W"], ["S"]),
  sink("rail_cannon", 5, 5, "N"),
];

function withoutAt(machine: Placement[], x: number, y: number): Placement[] {
  return machine.filter((p) => !(p.x === x && p.y === y));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Arc 2 · L09 Redline — encounter shape", () => {
  it("is the Arc 2 pre-boss showpiece on an open 6×6 board", () => {
    expect(REDLINE.id).toBe("arc2-09-redline");
    expect(REDLINE.arcId).toBe("arc-2");
    expect(REDLINE.levelIndex).toBe(9);
    expect(REDLINE.levelKind).toBe("mid");
    expect([REDLINE.boardWidth, REDLINE.boardHeight]).toEqual([6, 6]);
    expect([REDLINE.playerMaxHp, REDLINE.enemyMaxHp, REDLINE.playerMaxMana]).toEqual([70, 600, 5]);
    expect(REDLINE.playerBlockedCells ?? []).toEqual([]);
    expect(REDLINE.hints).toHaveLength(3);
    expect(REDLINE.description.length).toBeGreaterThan(0);
  });

  it("locks ONLY the primed Pulse Core", () => {
    expect(REDLINE.playerStarterPieces).toHaveLength(1);
    const [core] = REDLINE.playerStarterPieces;
    expect(core).toMatchObject({ defId: "pulse_core", x: 3, y: 5, rotation: 0, locked: true });
    expect(core.initialOrbs).toEqual([{ cellIndex: 0, value: 2 }]);
  });

  it("ships the trimmed 21-card Arc 2 kit (no dead Splitter, extra Clamp, loose Rails, Overclock / Flywheel / Cryo)", () => {
    const counts: Record<string, number> = {};
    for (const id of REDLINE.playerTrayDefIds) counts[id] = (counts[id] ?? 0) + 1;
    expect(REDLINE.playerTrayDefIds).toHaveLength(21);
    expect(counts).toEqual({
      combiner: 2,
      shuttle_doubler: 1,
      skim_pipe: 1,
      echo_frame: 2,
      split_guard: 1,
      alternator_gate: 1,
      momentum_bar: 1,
      momentum_elbow: 2,
      elbow_pipe: 4,
      straight_pipe: 3,
      rail_cannon: 2,
      aegis_clamp: 1,
    });
    for (const banned of [
      "splitter_wedge",
      "overclock_arm",
      "flywheel_base",
      "cryo_rail",
      "momentum_straight",
      "pulse_core",
      "heavy_core",
    ]) {
      expect(REDLINE.playerTrayDefIds).not.toContain(banned);
    }
  });

  it("builds Redline from 100% rivalTwin hardware (same names as the player's modules)", () => {
    const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
    const twinOf: Record<string, string> = {
      enemy_emitter: "pulse_core",
      enemy_heavy_emitter: "heavy_core",
      enemy_combiner: "combiner",
      enemy_skim_pipe: "skim_pipe",
      enemy_shuttle_doubler: "shuttle_doubler",
      enemy_elbow: "elbow_pipe",
      enemy_conduit: "straight_pipe",
      enemy_cannon: "rail_cannon",
      enemy_barrier: "aegis_clamp",
    };
    for (const spec of REDLINE.enemyInitialPieces) {
      expect(rivalIds.has(spec.defId)).toBe(true);
      expect(twinOf[spec.defId]).toBeDefined();
      expect(PIECE_DEFS[spec.defId].name).toBe(PIECE_DEFS[twinOf[spec.defId]].name);
    }
    for (const id of ["enemy_combiner", "enemy_skim_pipe", "enemy_shuttle_doubler"]) {
      expect(REDLINE.enemyInitialPieces.some((p) => p.defId === id)).toBe(true);
    }
    expect(() => createCombatState(REDLINE, PIECE_DEFS)).not.toThrow();
  });

  it("scripts exactly three valve flips: open on 42, shut on 46, open again on 54", () => {
    expect([REDLINE_FLIP_TURN, REDLINE_SHUT_TURN, REDLINE_SECOND_FLIP_TURN]).toEqual([42, 46, 54]);
    expect(REDLINE.scriptedEvents.map((e) => [e.turn, e.action])).toEqual([
      [42, { type: "rotate_piece", instanceId: "l09-rl-valve", rotation: 2, flipped: false }],
      [46, { type: "rotate_piece", instanceId: "l09-rl-valve", rotation: 2, flipped: true }],
      [54, { type: "rotate_piece", instanceId: "l09-rl-valve", rotation: 2, flipped: false }],
    ]);
  });
});

describe("Arc 2 · L09 Redline — the rival's reactor", () => {
  const passive = play([], { encounter: IMMORTAL, horizon: 58 });

  it("visibly spins four trains up 2 → 6 → 14 → 30 → 62 → 126 on its Shuttle track A", () => {
    const trackA = passive.events.flatMap((evs, i) =>
      evs.flatMap((e) => (e.type === "shuttle_slide" && e.side === "enemy" && e.fromX === 2 ? [[i + 1, e.toValue] as const] : [])),
    );
    expect([...new Set(trackA.map(([, v]) => v))]).toEqual([2, 6, 14, 30, 62, 126]);
    // Four trains per 8-tick lap: track A fires on every even tick from tick 4.
    expect(trackA.filter(([t]) => t <= 40).map(([t]) => t)).toEqual(Array.from({ length: 19 }, (_, i) => 4 + 2 * i));
  });

  it("fires 62, 62 on ticks 43 & 45 and 126, 126 on ticks 55 & 57 — the cascade on the odd beat", () => {
    expect(shots(passive.rivalHits, 3)).toEqual([
      [43, 62],
      [45, 62],
      [55, 126],
      [57, 126],
    ]);
  });

  it("chips 3 every 3 ticks from tick 4 and raises ⛨2 on every even tick from tick 6", () => {
    const chip = passive.rivalHits.filter((s) => s.raw === 3).map((s) => s.tick);
    expect(chip).toEqual(Array.from({ length: 19 }, (_, i) => 4 + 3 * i));
    expect(passive.rivalShields.every((s) => s.value === 2 && s.tick % 2 === 0)).toBe(true);
    expect(passive.rivalShields[0].tick).toBe(6);
  });

  it("forecasts the flip on the Time Spine three ticks ahead (from turn 39) and the first 62 from turn 41", () => {
    let state = createCombatState(REDLINE, PIECE_DEFS);
    for (let t = 1; t < 39; t++) state = stepTick(state, PIECE_DEFS, REDLINE).nextState;
    expect(state.turn).toBe(39);
    const ahead39 = simulateAhead(state, PIECE_DEFS, REDLINE, 3).flatMap((r) => r.events);
    expect(ahead39.some((e) => e.type === "script_event" && e.turn === REDLINE_FLIP_TURN)).toBe(true);
    for (let t = 39; t < 41; t++) state = stepTick(state, PIECE_DEFS, REDLINE).nextState;
    const ahead41 = simulateAhead(state, PIECE_DEFS, REDLINE, 3);
    expect(ahead41[2].events.some((e) => e.type === "damage" && e.sourceSide === "enemy" && e.raw === 62)).toBe(true);
  });
});

describe("Arc 2 · L09 Redline — the player's reactors", () => {
  it("the Momentum Reactor is down by turn 3 and its valve emits 36 → 84 → 180 → 372 → 756", () => {
    const early = play(RACE, { encounter: SANDBOX, horizon: 30, actions: { 22: flipAt(VALVE) } });
    expect(early.builtOnTurn).toBe(3);
    expect(big(early)).toEqual([
      [23, 36],
      [25, 84],
      [27, 84],
      [29, 84],
    ]);
    const mid = play(RACE, { encounter: SANDBOX, horizon: 42, actions: { 34: flipAt(VALVE) } });
    expect(big(mid)).toEqual([
      [35, 180],
      [37, 180],
      [39, 180],
      [41, 372],
    ]);
    const late = play(RACE, { encounter: SANDBOX, horizon: 50, actions: { 42: flipAt(VALVE) } });
    expect(big(late)).toEqual([
      [43, 372],
      [45, 372],
      [47, 372],
      [49, 756],
    ]);
  });

  it("the plain-pipe ring only reaches 30 → 62 by the cascade", () => {
    const log = play([...PLAIN_RING, WEST_CANNON], { encounter: SANDBOX, horizon: 46, actions: { 38: flipAt(VALVE) } });
    expect(big(log)).toEqual([
      [39, 30],
      [41, 62],
      [43, 62],
      [45, 62],
    ]);
  });
});

describe("Arc 2 · L09 Redline — verified wins", () => {
  it("WIN A · shield, then sword (two valves): the Clamp eats both 62s, the top Bend dumps 365 + 749 → victory tick 46", () => {
    const log = play(SHIELD_THEN_SWORD, { actions: { 42: flipAt(VALVE), 43: flipAt(TOP_BEND) } });
    expect(log.builtOnTurn).toBe(4);
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(46);
    expect(log.final.player.hp).toBe(28);
    expect(log.playerShields).toEqual([
      { tick: 43, value: 372 },
      { tick: 45, value: 372 },
    ]);
    expect(shots(log.rivalHits, 3)).toEqual([
      [43, 62],
      [45, 62],
    ]);
    expect(log.rivalHits.filter((s) => s.raw === 62).every((s) => s.hpLoss === 0)).toBe(true);
    expect(big(log)).toEqual([
      [44, 365],
      [46, 749],
    ]);
  });

  it("WIN A′ · one valve: Clamp on turn 42, Rail Cannon swapped in on turn 46 → 372 + 756 → victory tick 49", () => {
    const log = play(SHIELD_SWAP, { actions: { 42: flipAt(VALVE), 46: swapAt([1, 4], WEST_CANNON) } });
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(49);
    expect(log.final.player.hp).toBe(25);
    expect(log.rivalHits.filter((s) => s.raw === 62).map((s) => [s.tick, s.hpLoss])).toEqual([
      [43, 0],
      [45, 0],
    ]);
    expect(big(log)).toEqual([
      [47, 372],
      [49, 756],
    ]);
  });

  it("WIN B · Split Guard: one cascade is shield AND sword — ⛨186 eats each 62 while 90 + 186 × 3 kill on tick 47", () => {
    const log = play(SPLIT_GUARD, { actions: { 38: flipAt(VALVE) } });
    expect(log.builtOnTurn).toBe(4);
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(47);
    expect(log.final.player.hp).toBe(28);
    expect(big(log)).toEqual([
      [41, 90],
      [43, 186],
      [45, 186],
      [47, 186],
    ]);
    expect(log.playerShields).toEqual([
      { tick: 41, value: 90 },
      { tick: 43, value: 186 },
      { tick: 45, value: 186 },
      { tick: 47, value: 186 },
    ]);
    expect(log.rivalHits.filter((s) => s.tick === 43 || s.tick === 45).every((s) => s.hpLoss === 0)).toBe(true);
  });

  it("WIN B · the same Split Guard flipped on turn 40 also wins (victory tick 49)", () => {
    const log = play(SPLIT_GUARD, { actions: { 40: flipAt(VALVE) } });
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(49);
    expect(log.final.player.hp).toBe(28);
    expect(dealt(log)).toBe(600);
    expect(log.rivalHits.filter((s) => s.raw === 62).every((s) => s.hpLoss === 0)).toBe(true);
  });

  it.each([
    [30, 37, 34, [[31, 84], [33, 180], [35, 180], [37, 180]]],
    [32, 39, 34, [[33, 180], [35, 180], [37, 180], [39, 180]]],
    [34, 41, 31, [[35, 180], [37, 180], [39, 180], [41, 372]]],
    [36, 41, 31, [[37, 180], [39, 180], [41, 372]]],
  ])("WIN C · race: F on turn %i kills Redline on tick %i (%i HP left) before its valve ever opens", (turn, tick, hp, expected) => {
    const log = play(RACE, { actions: { [turn]: flipAt(VALVE) } });
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(tick);
    expect(log.final.player.hp).toBe(hp);
    expect(big(log)).toEqual(expected);
    expect(log.rivalHits.every((s) => s.raw === 3)).toBe(true);
  });

  it("WIN C2 · Twin Echo quadrupler: Alternator → two Echo Frames around one Shuttle 2× → victory tick 39, zero flips", () => {
    const log = play(TWIN_ECHO);
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(39);
    expect(log.final.player.hp).toBe(34);
    // 12 → ×2 → ×2 on the echo pass: 48 on BOTH tracks every 4 ticks (the even beat loses 2 to ⛨2).
    expect(big(log)).toEqual([[12, 24], ...[15, 16, 19, 20, 23, 24, 27, 28, 31, 32, 35, 36, 39].map((t) => [t, 48] as const)]);
  });
});

describe("Arc 2 · L09 Redline — anti-cheese losses", () => {
  it("passive play dies to the first cascade hit on tick 43", () => {
    const log = play([]);
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(43);
    expect(log.final.enemy.hp).toBe(600);
  });

  it("a straight Momentum → Skim → Shuttle ping-pong (22 every 2 ticks) leaves Redline on 182 HP and dies on tick 43", () => {
    const log = play(PING_PONG);
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(43);
    expect(log.final.enemy.hp).toBe(182);
    expect(new Set(big(log).map(([, v]) => v))).toEqual(new Set([22]));
  });

  it("a straight Momentum → Alternator → Shuttle line (24s) leaves Redline on 162 HP and dies on tick 43", () => {
    const log = play(ALT_LINE);
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(43);
    expect(log.final.enemy.hp).toBe(162);
  });

  it("the ping-pong swapping its main cannon for an Aegis Clamp on the cascade (⛨22 vs 62) still dies on tick 43", () => {
    const log = play(PING_PONG, { actions: { 42: swapAt([2, 5], sink("aegis_clamp", 2, 5, "N")) } });
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(43);
    expect(log.playerShields).toContainEqual({ tick: 43, value: 22 });
  });

  it("holding the Momentum Reactor without ever flipping dies on tick 43", () => {
    const log = play(RACE);
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(43);
    expect(log.final.enemy.hp).toBe(600);
  });

  it("dumping the 372s into a cannon ON the cascade beat (no shield) leaves Redline on 228 and dies on tick 43", () => {
    const log = play(RACE, { actions: { 42: flipAt(VALVE) } });
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(43);
    expect(log.final.enemy.hp).toBe(228);
  });

  it("racing too early (F on turn 28) spends the 84s: Redline survives on 24 HP and kills you on tick 43", () => {
    const log = play(RACE, { actions: { 28: flipAt(VALVE) } });
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(43);
    expect(log.final.enemy.hp).toBe(24);
  });

  it("a Split Guard flipped too early (turn 36) shields the 62s but runs dry: Redline keeps 18 HP, its 126s kill on 55", () => {
    const log = play(SPLIT_GUARD, { actions: { 36: flipAt(VALVE) } });
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(55);
    expect(log.final.enemy.hp).toBe(18);
  });

  it("a plain-pipe ring racing on turn 30 deals 110 and dies on tick 43", () => {
    const log = play([...PLAIN_RING, WEST_CANNON], { actions: { 30: flipAt(VALVE) } });
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(43);
    expect(log.final.enemy.hp).toBe(490);
  });

  it("a plain-pipe ring that clamps the 62s and counter-dumps survives tick 43 — then dies to the 126s on tick 55", () => {
    const log = play([...PLAIN_RING, WEST_CLAMP], { actions: { 42: flipAt(VALVE), 46: swapAt([1, 4], WEST_CANNON) } });
    expect(log.rivalHits.filter((s) => s.raw === 62).every((s) => s.hpLoss === 0)).toBe(true);
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(55);
    expect(log.final.enemy.hp).toBe(406);
  });

  it("a plain-pipe ring into the Split Guard (62 → ⛨31) cannot hold a 62 and dies on tick 43", () => {
    const log = play([...PLAIN_RING, ...SPLIT_GUARD_TAIL], { actions: { 40: flipAt(VALVE) } });
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(43);
  });

  it("D18 Bin-dump: plausibly placing ALL 21 Bin cards onto the 6×6 board still loses", () => {
    const log = play(BIN_DUMP);
    expect(log.final.tray).toHaveLength(0);
    expect(log.playerShots.length).toBeGreaterThan(5);
    expect(log.final.outcome).toBe("defeat");
  });
});

describe("Arc 2 · L09 Redline — strict single-card deletion (every non-pipe Bin card earns its slot)", () => {
  const witnesses: Array<{
    label: string;
    defId: string;
    machine: Placement[];
    actions?: Record<number, Act>;
    deleteAt: [number, number];
  }> = [
    { label: "combiner #1 (Win C Race)", defId: "combiner", machine: RACE, actions: { 32: flipAt(VALVE) }, deleteAt: [3, 4] },
    {
      label: "combiner #2 (Win A Shield+Sword)",
      defId: "combiner",
      machine: SHIELD_THEN_SWORD,
      actions: { 42: flipAt(VALVE), 43: flipAt(TOP_BEND) },
      deleteAt: [4, 1],
    },
    { label: "shuttle_doubler (Win C Race)", defId: "shuttle_doubler", machine: RACE, actions: { 32: flipAt(VALVE) }, deleteAt: [3, 2] },
    { label: "skim_pipe (Win C Race)", defId: "skim_pipe", machine: RACE, actions: { 32: flipAt(VALVE) }, deleteAt: [3, 3] },
    { label: "echo_frame #1 (Win C2 Twin Echo)", defId: "echo_frame", machine: TWIN_ECHO, deleteAt: [2, 3] },
    { label: "echo_frame #2 (Win C2 Twin Echo)", defId: "echo_frame", machine: TWIN_ECHO, deleteAt: [2, 2] },
    { label: "split_guard (Win B Split Guard)", defId: "split_guard", machine: SPLIT_GUARD, actions: { 38: flipAt(VALVE) }, deleteAt: [0, 4] },
    { label: "alternator_gate (Win C2 Twin Echo)", defId: "alternator_gate", machine: TWIN_ECHO, deleteAt: [1, 3] },
    { label: "momentum_bar (Win C Race)", defId: "momentum_bar", machine: RACE, actions: { 32: flipAt(VALVE) }, deleteAt: [2, 2] },
    { label: "momentum_elbow #1 (Win C Race)", defId: "momentum_elbow", machine: RACE, actions: { 32: flipAt(VALVE) }, deleteAt: [3, 1] },
    { label: "momentum_elbow #2 (Win C Race)", defId: "momentum_elbow", machine: RACE, actions: { 32: flipAt(VALVE) }, deleteAt: [2, 1] },
    { label: "rail_cannon #1 (Win C2 Twin Echo)", defId: "rail_cannon", machine: TWIN_ECHO, deleteAt: [5, 3] },
    { label: "rail_cannon #2 (Win C2 Twin Echo)", defId: "rail_cannon", machine: TWIN_ECHO, deleteAt: [5, 2] },
    {
      label: "aegis_clamp (Win A Shield+Sword)",
      defId: "aegis_clamp",
      machine: SHIELD_THEN_SWORD,
      actions: { 42: flipAt(VALVE), 43: flipAt(TOP_BEND) },
      deleteAt: [1, 4],
    },
  ];

  it("covers every non-pipe card copy in the Bin", () => {
    const nonPipeBin = REDLINE.playerTrayDefIds.filter((id) => id !== "elbow_pipe" && id !== "straight_pipe").sort();
    expect(witnesses.map((w) => w.defId).sort()).toEqual(nonPipeBin);
  });

  it.each(witnesses)("deleting $label turns its verified win into defeat", ({ machine, actions, deleteAt }) => {
    expect(play(machine, { actions }).final.outcome).toBe("victory");
    expect(play(withoutAt(machine, ...deleteAt), { actions }).final.outcome).toBe("defeat");
  });
});

describe("Arc 2 · L09 Redline — hints", () => {
  it("uses 3 plain landmark-only hints with zero coordinates, compass words, or Time Spine references", () => {
    expect(REDLINE.hints).toHaveLength(3);
    const prose = [REDLINE.description, ...(REDLINE.hints ?? [])].join(" ");
    expect(prose).not.toMatch(/\(\d+,\s*\d+\)/);
    expect(prose).not.toMatch(/\b(north|south|east|west)/i);
    expect(prose).not.toMatch(/time spine|\bspine\b|\(tab\)/i);
  });
  it("hint 3's verified build is exactly the Race machine flipped on turn 32 (victory tick 39)", () => {
    expect(REDLINE.hints?.[2]).toContain("turn 32");
    expect(REDLINE.hints?.[2]).toContain("tick 39");
    const log = play(RACE, { actions: { 32: flipAt(VALVE) } });
    expect(log.builtOnTurn).toBe(3);
    expect(log.ticks).toBe(39);
    expect(log.final.outcome).toBe("victory");
  });

  it("hint 3's shield line (Clamp, F on 42, Rail Cannon swapped in on 46) wins on tick 49", () => {
    expect(REDLINE.hints?.[2]).toContain("turn 46");
    expect(REDLINE.hints?.[2]).toContain("tick 49");
    const log = play(SHIELD_SWAP, { actions: { 42: flipAt(VALVE), 46: swapAt([1, 4], WEST_CANNON) } });
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(49);
  });
});
