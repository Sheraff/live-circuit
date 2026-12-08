import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { DIRECTIONS, DIR_DELTA, flipPose, rotateCellDef, rotateDir, skimValue } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, Rotation } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { PING_PONG } from "./l05_ping_pong";

/** Generous horizon: every line here is decided by tick 35 (chips grind a pure wall down on tick 32). */
const HORIZON = 45;
const CORE = { x: 2, y: 5 };

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

/*
 * Placement vocabulary: every piece is described by the direction the orb TRAVELS when it enters
 * (`N`, `E`, `S`, `W`). In-line pieces face that way; a bend turns Right (clockwise) or Left. The Skim
 * Pipe peels its 1 off to the Right (East when facing North), or Left once flipped. The Shuttle 2× is
 * anchored on track A (where its head starts) with track B to the Right, or to the Left once flipped.
 */
const rot = (dir: Direction) => DIRECTIONS.indexOf(dir) as Rotation;
const piece = (defId: string, x: number, y: number, dir: Direction, flipped = false): Placement => ({
  defId,
  x,
  y,
  rotation: rot(dir),
  flipped,
});
const skim = (x: number, y: number, dir: Direction, side: "R" | "L" = "R") => piece("skim_pipe", x, y, dir, side === "L");
const rail = (x: number, y: number, dir: Direction) => piece("momentum_straight", x, y, dir);
const bend = (x: number, y: number, dir: Direction, turn: "R" | "L") => piece("momentum_elbow", x, y, dir, turn === "L");
const elbow = (x: number, y: number, dir: Direction, turn: "R" | "L") => piece("elbow_pipe", x, y, dir, turn === "L");
const pipe = (x: number, y: number, dir: Direction) => piece("straight_pipe", x, y, dir);
const clamp = (x: number, y: number, dir: Direction) => piece("aegis_clamp", x, y, dir);
const cannon = (x: number, y: number, dir: Direction) => piece("rail_cannon", x, y, dir);
const shuttle = (x: number, y: number, dir: Direction, trackB: "R" | "L" = "R") =>
  piece("shuttle_doubler", x, y, dir, trackB === "L");

/** Both cells of a Shuttle placement: `[track A, track B]`. */
function shuttleCells(p: Placement): Array<{ x: number; y: number }> {
  const side = rotateDir(DIRECTIONS[p.rotation], p.flipped ? 3 : 1);
  return [
    { x: p.x, y: p.y },
    { x: p.x + DIR_DELTA[side].dx, y: p.y + DIR_DELTA[side].dy },
  ];
}

function freshState(encounter: EncounterDefinition = PING_PONG): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function removeAt(state: CombatState, x: number, y: number): CombatState {
  const current = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!current) throw new Error(`Nothing at (${x},${y}) on turn ${state.turn}`);
  const res = removePiece(state, PIECE_DEFS, current.instanceId);
  if (!res.ok) throw new Error(`Cannot remove the piece at (${x},${y}) on turn ${state.turn}: ${res.reason}`);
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
  /** Turn on which the last piece of the machine went down. */
  builtOnTurn: number;
  playerHits: Hit[];
  playerShields: Array<{ tick: number; value: number }>;
  rivalHits: Hit[];
  rivalShields: Array<{ tick: number; value: number }>;
  /** Shuttle 2× doublings: `[tick, from, to, track the head slid ONTO]`. */
  playerSlides: Array<[number, number, number, 0 | 1]>;
  rivalSlides: Array<[number, number, number, 0 | 1]>;
  skims: Array<{ tick: number; side: string; input: number; main: number; skimmed: number }>;
  rivalSpills: Array<{ tick: number; fromX: number; fromY: number; dir: Direction; reason: string }>;
}

/**
 * Builds `machine` in order, as fast as 4 mana per turn allows (from `startTurn` onward), then lets it
 * run. `actions[turn]` is applied during that turn's action phase, after the build step.
 * Turn `n` is followed by tick `n`.
 */
function play(
  machine: Placement[],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  startTurn = 1,
  encounter: EncounterDefinition = PING_PONG,
): RunLog {
  let state = freshState(encounter);
  const queue = [...machine];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    playerShields: [],
    rivalHits: [],
    rivalShields: [],
    playerSlides: [],
    rivalSlides: [],
    skims: [],
    rivalSpills: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    while (state.turn >= startTurn && queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
      state = place(state, queue.shift()!);
      if (queue.length === 0) log.builtOnTurn = state.turn;
    }
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, encounter);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield") (e.side === "player" ? log.playerShields : log.rivalShields).push({ tick, value: e.value });
      if (e.type === "shuttle_slide") {
        (e.side === "player" ? log.playerSlides : log.rivalSlides).push([tick, e.fromValue, e.toValue, e.toLane]);
      }
      if (e.type === "skim") {
        log.skims.push({ tick, side: e.side, input: e.inputValue, main: e.mainValue, skimmed: e.skimValue });
      }
      if (e.type === "orb_spill" && e.side === "enemy") {
        log.rivalSpills.push({ tick, fromX: e.fromX, fromY: e.fromY, dir: e.dir, reason: e.reason });
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

function pieceAt(state: CombatState, x: number, y: number) {
  const found = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!found) throw new Error(`Nothing at (${x},${y}) on turn ${state.turn}`);
  return found;
}

/** Live-rotates the piece anchored at (x, y): `1` = clockwise, `3` = counter-clockwise (1M on an untouched piece). */
function rotateAt(state: CombatState, x: number, y: number, steps: 1 | 3): CombatState {
  const res = rotatePiece(state, PIECE_DEFS, pieceAt(state, x, y).instanceId, steps);
  if (!res.ok) throw new Error(`Cannot rotate the piece at (${x},${y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

/** Re-arms the Shuttle anchored at (x, y) by moving it onto its mirrored pose (1M: the move resets its head to track A). */
function reArmAt(state: CombatState, x: number, y: number): CombatState {
  const sh = pieceAt(state, x, y);
  const res = movePiece(state, PIECE_DEFS, sh.instanceId, sh.x, sh.y, sh.rotation, !sh.flipped);
  if (!res.ok) throw new Error(`Cannot re-arm the Shuttle at (${x},${y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

/** Builds turn by turn: `turns[n]` is placed on turn `n` (throws if it is not affordable). */
function playByTurn(turns: Record<number, Placement[]>): RunLog {
  const actions: Record<number, (s: CombatState) => CombatState> = {};
  for (const [turn, parts] of Object.entries(turns)) actions[Number(turn)] = (s) => parts.reduce(place, s);
  return play([], actions);
}

// ---------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------

/** The intended rig: Rail → Rail → Skim → track A → Cannon; skim 1 → Bend (North) → track B → Clamp. */
const PING_PONG_EAST = [
  rail(2, 4, "N"),
  rail(2, 3, "N"),
  skim(2, 2, "N"),
  shuttle(2, 1, "N"),
  bend(3, 2, "E", "L"),
  cannon(2, 0, "N"),
  clamp(3, 0, "N"),
];
/** The mirror: Skim Pipe and Shuttle flipped, the skim lane West. */
const PING_PONG_WEST = [
  rail(2, 4, "N"),
  rail(2, 3, "N"),
  skim(2, 2, "N", "L"),
  shuttle(2, 1, "N", "L"),
  bend(1, 2, "W", "R"),
  cannon(2, 0, "N"),
  clamp(1, 0, "N"),
];
const INTENDED = PING_PONG_EAST;
/** Same rig, the 10 detoured through the Elbow + Straight Pipe into a corner Cannon: lands on ≡ 1. */
const PING_PONG_DETOUR = [
  rail(2, 4, "N"),
  rail(2, 3, "N"),
  skim(2, 2, "N"),
  shuttle(2, 1, "N"),
  bend(3, 2, "E", "L"),
  elbow(2, 0, "N", "L"),
  pipe(1, 0, "W"),
  cannon(0, 0, "W"),
  clamp(3, 0, "N"),
];
/** Same rig with the Shuttle anchored the other way round: the main orb rides the UNLIT track B. */
const PING_PONG_UNLIT_MAIN = [
  rail(2, 4, "N"),
  rail(2, 3, "N"),
  skim(2, 2, "N"),
  shuttle(3, 1, "N", "L"),
  bend(3, 2, "E", "L"),
  cannon(2, 0, "N"),
  clamp(3, 0, "N"),
];
/** Swapped jobs, the slow ping-pong: Skim first; doubled main 4 → Clamp; doubled 1 rides all three momentum tiles (2 → 8) into the Cannon. */
const SWAPPED_JOBS_SLOW = [
  skim(2, 4, "N"),
  shuttle(2, 3, "N"),
  elbow(3, 4, "E", "L"),
  clamp(2, 2, "N"),
  rail(3, 2, "N"),
  rail(3, 1, "N"),
  bend(3, 0, "N", "R"),
  cannon(4, 0, "E"),
];

/** No Shuttle: Rail → Rail → Skim → Cannon (5) + skim → Bend → Clamp (⛨ 2). */
const UNDOUBLED = [rail(2, 4, "N"), rail(2, 3, "N"), skim(2, 2, "N"), cannon(2, 1, "N"), bend(3, 2, "E", "L"), clamp(3, 1, "N")];
/** No Shuttle, the 5 delayed onto the attack beat (≡ 2) by the Straight Pipe. */
const UNDOUBLED_ON_BEAT = [
  rail(2, 4, "N"),
  rail(2, 3, "N"),
  skim(2, 2, "N"),
  pipe(2, 1, "N"),
  cannon(2, 0, "N"),
  bend(3, 2, "E", "L"),
  clamp(3, 1, "N"),
];
/** Pure attack: the full ping-pong but no Clamp — doubled 10s, the doubled 4 spills. */
const RUSH_DOUBLED_10 = PING_PONG_EAST.filter((p) => p.defId !== "aegis_clamp");
/** Pure attack: single-track Shuttle, Rail → Rail → Pipe → 2× → Cannon (12, on the attack beat). */
const RUSH_SINGLE_12 = [rail(2, 4, "N"), rail(2, 3, "N"), pipe(2, 2, "N"), shuttle(2, 1, "N"), cannon(2, 0, "N")];
/** Pure attack, max streak: Rail → Rail → Bend (9) → Elbow → 2× (18) → Cannon, a beat late into ⛨ 8. */
const RUSH_SINGLE_18 = [
  rail(2, 4, "N"),
  rail(2, 3, "N"),
  bend(2, 2, "N", "R"),
  elbow(3, 2, "E", "L"),
  shuttle(3, 1, "N"),
  cannon(3, 0, "N"),
];
/** Swapped jobs, fast: the doubled 10 into the Clamp, the doubled 4 into the Cannon (bounces off every guard). */
const SWAPPED_JOBS = [
  rail(2, 4, "N"),
  rail(2, 3, "N"),
  skim(2, 2, "N"),
  shuttle(2, 1, "N"),
  bend(3, 2, "E", "L"),
  clamp(2, 0, "N"),
  cannon(3, 0, "N"),
];
/** Pure defense: Rail → Rail → Clamp, ⛨ 6 on every 4-hit (≡ 0). */
const PURE_DEFENSE = [rail(2, 4, "N"), rail(2, 3, "N"), clamp(2, 2, "N")];

/** Player-built twins of each rival piece (same physical module, pre-rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_heavy_emitter: "heavy_core",
  enemy_momentum_straight: "momentum_straight",
  enemy_adder: "booster_coil",
  enemy_splitter: "splitter_wedge",
  enemy_conduit: "straight_pipe",
  enemy_elbow: "elbow_pipe",
  enemy_cannon: "rail_cannon",
  enemy_barrier: "aegis_clamp",
};

// ---------------------------------------------------------------------------
// Exhaustive static machines
// ---------------------------------------------------------------------------

/**
 * Every tree-shaped machine the Bin can grow from the Heavy Core's output: each head is capped with
 * any Bin piece in any pose (the Skim Pipe forks it; the Shuttle 2× is entered on either track, its
 * other track then waiting for any later head that reaches its inlet). A conduit chain that only ends
 * in a spill behaves exactly like leaving its head empty, so only fresh heads (right after the core, a
 * Skim Pipe or a Shuttle track) may be left empty: every machine is behaviourally distinct.
 */
function allStaticMachines(): Placement[][] {
  const inventory: Record<string, number> = {};
  for (const id of PING_PONG.playerTrayDefIds) inventory[id] = (inventory[id] ?? 0) + 1;
  const occupied = new Map<string, { lane?: { dir: Direction; used: boolean } }>();
  occupied.set(`${CORE.x},${CORE.y}`, {});
  for (const b of PING_PONG.playerBlockedCells ?? []) occupied.set(`${b.x},${b.y}`, {});
  const parts: Placement[] = [];
  const machines: Placement[][] = [];
  type Head = { x: number; y: number; dir: Direction; fresh: boolean };
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < PING_PONG.boardWidth && y < PING_PONG.boardHeight;
  const next = (h: { x: number; y: number }, d: Direction, fresh = false): Head => ({
    x: h.x + DIR_DELTA[d].dx,
    y: h.y + DIR_DELTA[d].dy,
    dir: d,
    fresh,
  });
  const grow = (heads: Head[]) => {
    if (heads.length === 0) {
      machines.push([...parts]);
      return;
    }
    const [h, ...rest] = heads;
    const key = `${h.x},${h.y}`;
    const occ = occupied.get(key);
    if (occ) {
      if (occ.lane && !occ.lane.used && occ.lane.dir === h.dir) {
        // The Shuttle's other track, entered from its inlet: ride it.
        occ.lane.used = true;
        grow([...rest, next(h, h.dir, true)]);
        occ.lane.used = false;
      } else if (h.fresh) grow(rest);
      return;
    }
    if (h.fresh) grow(rest); // leave it empty
    if (!inside(h.x, h.y)) return;
    const cap = (p: Placement, newHeads: Head[]) => {
      if (!inventory[p.defId]) return;
      inventory[p.defId]--;
      occupied.set(key, {});
      parts.push(p);
      grow([...rest, ...newHeads]);
      parts.pop();
      occupied.delete(key);
      inventory[p.defId]++;
    };
    const left = rotateDir(h.dir, 3);
    const right = rotateDir(h.dir, 1);
    cap(pipe(h.x, h.y, h.dir), [next(h, h.dir)]);
    cap(rail(h.x, h.y, h.dir), [next(h, h.dir)]);
    cap(bend(h.x, h.y, h.dir, "R"), [next(h, right)]);
    cap(bend(h.x, h.y, h.dir, "L"), [next(h, left)]);
    cap(elbow(h.x, h.y, h.dir, "R"), [next(h, right)]);
    cap(elbow(h.x, h.y, h.dir, "L"), [next(h, left)]);
    cap(skim(h.x, h.y, h.dir, "R"), [next(h, h.dir, true), next(h, right, true)]);
    cap(skim(h.x, h.y, h.dir, "L"), [next(h, h.dir, true), next(h, left, true)]);
    cap(clamp(h.x, h.y, h.dir), []);
    cap(cannon(h.x, h.y, h.dir), []);
    if (inventory.shuttle_doubler) {
      for (const trackB of ["R", "L"] as const) {
        for (const onB of [false, true]) {
          // Entering track A: B sits on the `trackB` side. Entering track B: A sits on the other side.
          const sideDir = trackB === "R" ? right : left;
          const other = next(h, onB ? rotateDir(sideDir, 2) : sideDir);
          const otherKey = `${other.x},${other.y}`;
          if (!inside(other.x, other.y) || occupied.has(otherKey)) continue;
          const anchor = onB ? other : h;
          inventory.shuttle_doubler--;
          occupied.set(key, {});
          occupied.set(otherKey, { lane: { dir: h.dir, used: false } });
          parts.push(shuttle(anchor.x, anchor.y, h.dir, trackB));
          grow([...rest, next(h, h.dir, true)]);
          parts.pop();
          occupied.delete(key);
          occupied.delete(otherKey);
          inventory.shuttle_doubler++;
        }
      }
    }
  };
  grow([{ x: CORE.x, y: CORE.y - 1, dir: "N", fresh: true }]);
  return machines;
}

/** Mirror-symmetric pieces are always enumerated unflipped. */
const SYMMETRIC = new Set(["straight_pipe", "momentum_straight", "aegis_clamp", "rail_cannon"]);

/** The machine mirrored across the core's column (the board, the pylons and Counterweight's schedule are all symmetric). */
function mirrored(machine: Placement[]): Placement[] {
  return machine.map((p) => {
    const pose = flipPose(p.rotation, p.flipped);
    return { ...p, x: PING_PONG.boardWidth - 1 - p.x, rotation: pose.rotation, flipped: SYMMETRIC.has(p.defId) ? false : pose.flipped };
  });
}

const machineKey = (machine: Placement[]) =>
  machine
    .map((p) => `${p.defId}@${p.x},${p.y}r${p.rotation}${p.flipped ? "f" : ""}`)
    .sort()
    .join(" ");

function preBuilt(machine: Placement[], base: EncounterDefinition = PING_PONG): EncounterDefinition {
  return {
    ...base,
    playerStarterPieces: [
      ...PING_PONG.playerStarterPieces,
      ...machine.map((p, i) => ({ instanceId: `m${i}`, defId: p.defId, x: p.x, y: p.y, rotation: p.rotation, flipped: p.flipped })),
    ],
  };
}

/** Counterweight's schedule never depends on the player: per tick, its total guard and its raw hits. */
function rivalSchedule(): { guard: number[]; hits: number[][] } {
  const encounter: EncounterDefinition = { ...PING_PONG, infiniteHp: true };
  let s = freshState(encounter);
  const guard: number[] = [0];
  const hits: number[][] = [[]];
  for (let t = 1; t <= HORIZON; t++) {
    const r = stepTick(s, PIECE_DEFS, encounter);
    guard.push(r.events.reduce((sum, e) => sum + (e.type === "shield" && e.side === "enemy" ? e.value : 0), 0));
    hits.push(r.events.flatMap((e) => (e.type === "damage" && e.sourceSide === "enemy" ? [e.raw] : [])));
    s = r.nextState;
  }
  return { guard, hits };
}

/**
 * A tree machine's board is periodic once its first orb has run every branch (≤ 10 cells, by tick 13)
 * and its Shuttle head has cycled (period 3 or 6): from tick {@link SETTLED} on, six ticks without a
 * player hit mean it will never hit again — it cannot win, so the fast run stops there (`stalled`).
 */
const SETTLED = 20;

interface FastResult {
  outcome: "victory" | "defeat" | "ongoing" | "stalled";
  tick: number;
  playerHp: number;
  /** Ticks on which BOTH Shuttle tracks received an orb. */
  sameTickArrivals: number;
  /** Tracks the head slid onto (both ⇒ both tracks doubled). */
  slideLanes: Set<number>;
}

/**
 * Runs the player's board alone through the real `stepTick` (rival board empty, both sides immortal),
 * then folds its hits and guards against Counterweight's fixed schedule with the engine's exact
 * per-tick order: guards first, player hits (they eat the rival's guard), then rival hits, victory on
 * a shared KO. Cross-checked against full combat runs in the exhaustive test.
 */
function fastRun(machine: Placement[], schedule: ReturnType<typeof rivalSchedule>): FastResult {
  const encounter = preBuilt(machine, { ...PING_PONG, enemyInitialPieces: [], infiniteHp: true });
  const shuttlePiece = machine.find((p) => p.defId === "shuttle_doubler");
  const lanes = shuttlePiece ? shuttleCells(shuttlePiece).map((c) => `${c.x},${c.y}`) : [];
  let s = freshState(encounter);
  let playerHp = PING_PONG.playerMaxHp;
  let rivalHp = PING_PONG.enemyMaxHp;
  let sameTickArrivals = 0;
  const slideLanes = new Set<number>();
  let lastHit = 0;
  for (let t = 1; t <= HORIZON; t++) {
    if (t > SETTLED && t - lastHit > 6) return { outcome: "stalled", tick: t, playerHp, sameTickArrivals, slideLanes };
    const r = stepTick(s, PIECE_DEFS, encounter);
    s = r.nextState;
    let playerGuard = 0;
    let rivalGuard = schedule.guard[t];
    const entered = new Set<string>();
    for (const e of r.events) {
      if (e.type === "shield") playerGuard += e.value;
      if (e.type === "shuttle_slide") slideLanes.add(e.toLane);
      if (e.type === "orb_move" && lanes.includes(`${e.toX},${e.toY}`)) entered.add(`${e.toX},${e.toY}`);
    }
    if (entered.size === 2) sameTickArrivals++;
    for (const e of r.events) {
      if (e.type !== "damage") continue;
      lastHit = t;
      const blocked = Math.min(rivalGuard, e.raw);
      rivalGuard -= blocked;
      rivalHp -= Math.min(rivalHp, e.raw - blocked);
    }
    for (const raw of schedule.hits[t]) {
      const blocked = Math.min(playerGuard, raw);
      playerGuard -= blocked;
      playerHp -= Math.min(playerHp, raw - blocked);
    }
    if (rivalHp <= 0) return { outcome: "victory", tick: t, playerHp, sameTickArrivals, slideLanes };
    if (playerHp <= 0) return { outcome: "defeat", tick: t, playerHp, sameTickArrivals, slideLanes };
  }
  return { outcome: "ongoing", tick: HORIZON, playerHp, sameTickArrivals, slideLanes };
}

// ---------------------------------------------------------------------------
// Live-edit search (hand-rotating a loaded Momentum Bend, re-arming the Shuttle)
// ---------------------------------------------------------------------------

/** Astra's turn-7 burst rig: Rail → Rail → Momentum Bend (East) | its North exit → Shuttle 2× track A → Cannon. */
const BURST_RIG: Record<number, Placement[]> = {
  1: [rail(2, 4, "N"), rail(2, 3, "N"), bend(2, 2, "N", "R")],
  2: [shuttle(2, 1, "N")],
  3: [cannon(2, 0, "N")],
};
/** The burst rig plus a shield lane on the Bend's default East exit: Elbow → Shuttle track B → Clamp (⛨ 9 on ≡ 0). */
const BURST_RIG_SHIELDED: Record<number, Placement[]> = {
  1: [rail(2, 4, "N"), rail(2, 3, "N"), bend(2, 2, "N", "R")],
  2: [shuttle(2, 1, "N"), elbow(3, 2, "E", "L")],
  3: [cannon(2, 0, "N"), clamp(3, 0, "N")],
};
/** The max-streak 18 rig (Bend East → Elbow → 2× → Cannon) plus a shield lane on the Bend's North exit: Pipe → Clamp. */
const STREAK_RIG_SHIELDED: Record<number, Placement[]> = {
  1: [rail(2, 4, "N"), rail(2, 3, "N"), bend(2, 2, "N", "R"), pipe(2, 1, "N")],
  2: [elbow(3, 2, "E", "L"), shuttle(3, 1, "N")],
  3: [cannon(3, 0, "N"), clamp(2, 0, "N")],
};

/** Plays `turns[n]` (a placement list or a free-form action) on turn `n`. */
function playScript(turns: Record<number, Placement[] | ((s: CombatState) => CombatState)>): RunLog {
  const actions: Record<number, (s: CombatState) => CombatState> = {};
  for (const [turn, step] of Object.entries(turns)) {
    actions[Number(turn)] = typeof step === "function" ? step : (s) => step.reduce(place, s);
  }
  return play([], actions);
}

/**
 * Exhaustive search over every turn-by-turn live edit of a rig: each action phase from turn 4 on may
 * rotate the Momentum Bend (CW, CCW or 180°) and/or re-arm the Shuttle 2× (move it onto its mirror,
 * which resets the head). Board states are deduplicated per tick, so every reachable line is covered.
 */
function liveEditSearch(
  rig: Record<number, Placement[]>,
  bendAt: { x: number; y: number },
  shuttleAt: { x: number; y: number },
  lastTick = 30,
): { victories: number; states: number; bestRivalHp: number; latestDefeat: number; survivors: number } {
  let s = freshState();
  for (let turn = 1; turn <= 3; turn++) {
    s = (rig[turn] ?? []).reduce(place, s);
    s = stepTick(s, PIECE_DEFS, PING_PONG).nextState;
  }
  const tryEdit = (st: CombatState, f: (x: CombatState) => CombatState): CombatState | null => {
    try {
      return f(st);
    } catch {
      return null;
    }
  };
  const bendEdits: Array<(x: CombatState) => CombatState> = [
    (x) => x,
    (x) => rotateAt(x, bendAt.x, bendAt.y, 1),
    (x) => rotateAt(x, bendAt.x, bendAt.y, 3),
    (x) => rotateAt(rotateAt(x, bendAt.x, bendAt.y, 1), bendAt.x, bendAt.y, 1),
  ];
  const shuttleEdits: Array<(x: CombatState) => CombatState> = [(x) => x, (x) => reArmAt(x, shuttleAt.x, shuttleAt.y)];
  const key = (st: CombatState) =>
    JSON.stringify([
      st.player.hp,
      st.enemy.hp,
      st.player.board.pieces.map((p) => [p.defId, p.x, p.y, p.rotation, p.flipped, p.cellStates]),
    ]);
  let layer = new Map<string, CombatState>([[key(s), s]]);
  let states = 0;
  let victories = 0;
  let bestRivalHp = PING_PONG.enemyMaxHp;
  let latestDefeat = 0;
  for (let tick = 4; tick <= lastTick && layer.size > 0; tick++) {
    const nextLayer = new Map<string, CombatState>();
    for (const st of layer.values()) {
      for (const b of bendEdits) {
        for (const sh of shuttleEdits) {
          const edited = tryEdit(st, (x) => sh(b(x)));
          if (!edited) continue;
          states++;
          const next = stepTick(edited, PIECE_DEFS, PING_PONG).nextState;
          bestRivalHp = Math.min(bestRivalHp, next.enemy.hp);
          if (next.outcome === "victory") victories++;
          else if (next.outcome === "defeat") latestDefeat = Math.max(latestDefeat, tick);
          else nextLayer.set(key(next), next);
        }
      }
    }
    layer = nextLayer;
  }
  return { victories, states, bestRivalHp, latestDefeat, survivors: layer.size };
}

function fullRun(machine: Placement[]): { outcome: string; tick: number; playerHp: number } {
  const encounter = preBuilt(machine);
  let s = freshState(encounter);
  let t = 0;
  while (s.outcome === "ongoing" && t < HORIZON) {
    s = stepTick(s, PIECE_DEFS, encounter).nextState;
    t++;
  }
  return { outcome: s.outcome, tick: t, playerHp: s.player.hp };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Arc 2 · L5 Ping-Pong", () => {
  it("is tagged as the fifth Arc 2 level: an intro on an open 5×6 board", () => {
    expect(PING_PONG.id).toBe("arc2-05-ping-pong");
    expect(PING_PONG.name).toBe("Ping-Pong");
    expect(PING_PONG.arcId).toBe("arc-2");
    expect(PING_PONG.levelIndex).toBe(5);
    expect(PING_PONG.levelKind).toBe("intro");
    expect([PING_PONG.boardWidth, PING_PONG.boardHeight]).toEqual([5, 6]);
    expect(PING_PONG.scriptedEvents).toEqual([]);
    expect([PING_PONG.playerMaxHp, PING_PONG.enemyMaxHp, PING_PONG.playerMaxMana]).toEqual([10, 16, 4]);
  });

  it("ships three plain landmark-only hints and names its rival Counterweight (never the legacy Metronome)", () => {
    expect(PING_PONG.hints).toHaveLength(3);
    expect(PING_PONG.description).toContain("Counterweight");
    expect(PING_PONG.hints![0]).toContain("Counterweight");
    for (const text of [PING_PONG.description, ...PING_PONG.hints!]) {
      expect(text).not.toMatch(/metronome/i);
      expect(text, text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text, text).not.toMatch(/\b(?:col(?:umn)?|row)\s*\d+\b/i);
      expect(text, text).not.toMatch(/\b(?:north|south|east|west)(?:ward)?\b/i);
      expect(text, text).not.toMatch(/time\s+spine/i);
    }
  });

  describe("legality", () => {
    it("starts from ONLY a locked Heavy Core, centred on the back row, with two side pylons", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(1);
      expect(s.player.board.pieces[0]).toMatchObject({ defId: "heavy_core", x: CORE.x, y: CORE.y, locked: true });
      expect(PIECE_DEFS.heavy_core.cells[0].producer).toMatchObject({ cadence: 3, value: 3 });
      expect(PING_PONG.playerBlockedCells).toEqual([
        { x: 0, y: 2 },
        { x: 4, y: 2 },
      ]);
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(PING_PONG.enemyInitialPieces.length);
    });

    it("curates a 9-card Bin: Skim + Shuttle 2×, two Rails, ONE Bend, two plain decoys — no Splitter, Alternator, Overclock, Combiner or Cryo", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(
        [
          "skim_pipe",
          "shuttle_doubler",
          "momentum_straight",
          "momentum_straight",
          "momentum_elbow",
          "elbow_pipe",
          "straight_pipe",
          "rail_cannon",
          "aegis_clamp",
        ].sort(),
      );
      for (const banned of [
        "splitter_wedge",
        "split_guard",
        "alternator_gate",
        "overclock_arm",
        "combiner",
        "cryo_rail",
        "booster_coil",
        "echo_frame",
        "pingpong_shuttle",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds Counterweight from 100% honest Arc 1 + Momentum rivalTwin hardware: NO Skim Pipe, NO Shuttle 2×, NO enemy_slow_emitter (zero blueprint spoiler)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = PING_PONG.enemyInitialPieces.map((p) => p.defId);
      for (const banned of [
        "enemy_slow_emitter",
        "enemy_skim_pipe",
        "enemy_shuttle_doubler",
        "enemy_pingpong_shuttle",
        "enemy_echo_frame",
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
        expect(def.cells.map((c) => ({ dx: c.dx, dy: c.dy, kind: c.kind, ports: c.ports }))).toEqual(
          twin.cells.map((c) => {
            const r = rotateCellDef(c, 2);
            return { dx: r.dx, dy: r.dy, kind: r.kind, ports: r.ports };
          }),
        );
      }
    });

    it("the math of the ping-pong: (3 + 1 + 2 − 1) × 2 = 10 and (1 + 1) × 2 = 4; undoubled it is only 5 and 2", () => {
      expect(skimValue(3 + 1 + 2, 1)).toEqual([5, 1]);
      expect(5 * 2).toBe(10);
      expect((1 + 1) * 2).toBe(4);
    });

    it("the intended rig costs 12 mana: live by turn 3 at 4 mana per turn", () => {
      const cost = INTENDED.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0);
      expect(cost).toBe(12);
      expect(play(INTENDED).builtOnTurn).toBe(3);
    });

    it("the straight-up ping-pong column is 6 cells (core → rail → rail → skim → shuttle → cannon): the board is exactly 6 tall", () => {
      const column = [CORE, ...INTENDED.filter((p) => p.x === CORE.x)].map((p) => p.y).sort();
      expect(column).toEqual([0, 1, 2, 3, 4, 5]);
    });
  });

  describe("Counterweight's machine (static, every beat readable)", () => {
    const r = play(INTENDED); // the intended line survives long enough to watch every beat

    it("guards EVERY tick from tick 4: ⛨ 6 on ≡ 1, ⛨ 6 on ≡ 2, ⛨ 8 on ≡ 0", () => {
      const byTick = new Map(r.rivalShields.map((s) => [s.tick, s.value]));
      for (let t = 4; t <= r.ticks; t++) expect(byTick.get(t), `tick ${t}`).toBe(t % 3 === 0 ? 8 : 6);
      expect(r.rivalShields.every((s) => s.tick >= 4)).toBe(true);
      expect(new Set(r.rivalShields.map((s) => s.tick)).size).toBe(r.rivalShields.length); // one guard per tick
    });

    it("runs five plain lanes, one beat each: no Skim, no Shuttle, zero interior spills — every number is a Rail, an Adder or a Splitter", () => {
      expect(r.rivalSlides).toEqual([]);
      expect(r.skims.filter((s) => s.side === "enemy")).toEqual([]);
      // Every rival Splitter discard exits off the board edge (top edge from (4,0), right edge from (4,1)) — zero interior spills.
      expect(r.rivalSpills.length).toBeGreaterThan(0);
      expect(r.rivalSpills.every((s) => s.reason === "bounds")).toBe(true);
      // Raw lane values: Rail → Rail is 3 → 4 → 6, the Adder lifts that 6 to 8, one Rail lifts the hit 3 → 4,
      // and two edge-spilling Splitters halve a Heavy Core's 3 → 2 → 1 for the 1-chip.
      const values = new Set([...r.rivalShields.map((g) => g.value), ...r.rivalHits.map((h) => h.raw)]);
      expect([...values].sort((a, b) => a - b)).toEqual([1, 4, 6, 8]);
    });

    it("hits for 4 on ≡ 0 (ticks 6, 9, 12, 15) and chips 1 on ≡ 2 (ticks 5, 8, 11, 14, 17)", () => {
      expect(r.rivalHits.filter((h) => h.raw === 4).map((h) => h.tick)).toEqual([6, 9, 12, 15]);
      expect(r.rivalHits.filter((h) => h.raw === 1).map((h) => h.tick)).toEqual([5, 8, 11, 14, 17]);
      expect(r.rivalHits.every((h) => h.raw === 4 || h.raw === 1)).toBe(true);
    });
  });

  describe("winning lines", () => {
    for (const [label, machine] of [
      ["East (skim lane right of the core)", PING_PONG_EAST],
      ["West (Skim Pipe and Shuttle flipped)", PING_PONG_WEST],
    ] as const) {
      it(`ping-pong ${label}: 10s on ticks 8, 11, 14, 17, ⛨ 4 on every 4-hit → victory on tick 17 at 1 HP`, () => {
        const r = play(machine);
        expect(r.final.outcome).toBe("victory");
        expect(r.ticks).toBe(17);
        expect(r.final.player.hp).toBe(1);
        expect(r.final.enemy.hp).toBe(0);
        expect(r.playerHits).toEqual([
          { tick: 8, raw: 10, blocked: 6, hpLoss: 4 },
          { tick: 11, raw: 10, blocked: 6, hpLoss: 4 },
          { tick: 14, raw: 10, blocked: 6, hpLoss: 4 },
          { tick: 17, raw: 10, blocked: 6, hpLoss: 4 },
        ]);
        expect(r.playerShields).toEqual([
          { tick: 9, value: 4 },
          { tick: 12, value: 4 },
          { tick: 15, value: 4 },
        ]);
        // You eat only the tick-6 hit and five 1-chips (the last one in your winning tick); every later 4-hit is caught whole.
        expect(r.rivalHits.filter((h) => h.hpLoss > 0).map((h) => [h.tick, h.hpLoss])).toEqual([
          [5, 1],
          [6, 4],
          [8, 1],
          [11, 1],
          [14, 1],
          [17, 1],
        ]);
        expect(r.rivalHits.filter((h) => h.tick === 9 || h.tick === 12 || h.tick === 15)).toEqual([
          { tick: 9, raw: 4, blocked: 4, hpLoss: 0 },
          { tick: 12, raw: 4, blocked: 4, hpLoss: 0 },
          { tick: 15, raw: 4, blocked: 4, hpLoss: 0 },
        ]);
      });
    }

    it("the head bounces by itself: track A doubles the 5 and slides to B, the skimmed 2 arrives ONE tick later and slides it back", () => {
      const r = play(INTENDED);
      expect(r.playerSlides).toEqual([
        [7, 5, 10, 1],
        [8, 2, 4, 0],
        [10, 5, 10, 1],
        [11, 2, 4, 0],
        [13, 5, 10, 1],
        [14, 2, 4, 0],
        [16, 5, 10, 1],
        [17, 2, 4, 0],
      ]);
      const mine = r.skims.filter((s) => s.side === "player");
      expect(mine.map((s) => [s.tick, s.input, s.main, s.skimmed])).toEqual([
        [7, 6, 5, 1],
        [10, 6, 5, 1],
        [13, 6, 5, 1],
        [16, 6, 5, 1],
      ]);
    });

    it("hint 3's walkthrough (turn 1: rails + Skim; turn 2: Shuttle + Bend; turn 3: Cannon + Clamp) wins on tick 17 at 1 HP", () => {
      const r = playByTurn({
        1: [rail(2, 4, "N"), rail(2, 3, "N"), skim(2, 2, "N")],
        2: [shuttle(2, 1, "N"), bend(3, 2, "E", "L")],
        3: [cannon(2, 0, "N"), clamp(3, 0, "N")],
      });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(1);
      // Exactly as the hint reads: 10s land on ticks 8, 11, 14 and 17; the ⛨ 4 eats the hits on 9, 12 and 15.
      expect(r.playerHits.map((h) => h.tick)).toEqual([8, 11, 14, 17]);
      expect(r.playerShields).toEqual([
        { tick: 9, value: 4 },
        { tick: 12, value: 4 },
        { tick: 15, value: 4 },
      ]);
    });

    it("the build may start as late as turn 4 (live for the first orb); turn 5 or later loses on tick 9", () => {
      for (const start of [1, 2, 3, 4]) {
        const r = play(INTENDED, {}, start);
        expect(r.final.outcome, `start turn ${start}`).toBe("victory");
        expect(r.ticks).toBe(17);
      }
      const late = play(INTENDED, {}, 5);
      expect(late.final.outcome).toBe("defeat");
      expect(late.ticks).toBe(9);
    });

    it("a slower ping-pong also wins: the 10 detoured through the Elbow + Pipe lands on ≡ 1 → tick 19 at 1 HP", () => {
      const r = play(PING_PONG_DETOUR);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(19);
      expect(r.final.player.hp).toBe(1);
      expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
        [10, 10, 4],
        [13, 10, 4],
        [16, 10, 4],
        [19, 10, 4],
      ]);
    });

    it("main orb on the UNLIT track B: the first 5 crosses undoubled (bounces), then the bounce kicks in → a shared KO on tick 20", () => {
      const r = play(PING_PONG_UNLIT_MAIN);
      expect(r.playerSlides[0]).toEqual([8, 2, 4, 1]); // the skimmed orb finds the head first
      expect(r.playerHits[0]).toEqual({ tick: 8, raw: 5, blocked: 5, hpLoss: 0 });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(20);
      expect(r.final.player.hp).toBe(0); // the tick-20 chip lands in the same tick as the killing 10
    });

    it("swapped jobs still ping-pongs (doubled 2 → ⛨ 4, doubled 1 → 2 → 3 → 5 → 8 into the cannon), but crawls: tick 31", () => {
      const r = play(SWAPPED_JOBS_SLOW);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(31);
      expect(r.playerHits.every((h) => h.raw === 8 && h.hpLoss === 2)).toBe(true);
      expect(r.playerShields.every((s) => s.value === 4 && s.tick % 3 === 0)).toBe(true);
    });
  });

  describe("losing lines", () => {
    it("passive play (just the Heavy Core) loses on tick 9: 1 + 4 + 1 + 4", () => {
      const r = play([]);
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
    });

    it("UNDOUBLED Skim line (Cannon 5 + Bend → Clamp ⛨ 2, no Shuttle): every 5 bounces, every 4-hit lands → dead on tick 12", () => {
      const r = play(UNDOUBLED);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(r.final.enemy.hp).toBe(16);
      expect(r.playerHits.every((h) => h.raw === 5 && h.hpLoss === 0)).toBe(true);
      expect(r.playerShields.every((s) => s.value === 2)).toBe(true);
    });

    it("UNDOUBLED, the 5 delayed onto the attack beat: still bounces off ⛨ 6, and the ⛨ 2 still leaks", () => {
      const r = play(UNDOUBLED_ON_BEAT);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(r.final.enemy.hp).toBe(16);
      expect(r.playerHits.every((h) => h.raw === 5 && h.tick % 3 === 2 && h.hpLoss === 0)).toBe(true);
      expect(r.playerShields.every((s) => s.value === 2)).toBe(true);
    });

    it("PURE ATTACK, doubled 10s but no Clamp: one 4-point bite, then the unblocked tick-9 hit kills you", () => {
      const r = play(RUSH_DOUBLED_10);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
      expect(r.final.enemy.hp).toBe(12);
    });

    it("PURE ATTACK, single-track 12 (Rail → Rail → Pipe → 2×): 6 through the guard on tick 8, dead on tick 9", () => {
      const r = play(RUSH_SINGLE_12);
      expect(r.playerHits).toEqual([{ tick: 8, raw: 12, blocked: 6, hpLoss: 6 }]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
    });

    it("PURE ATTACK, max streak 18 (Rail → Rail → Bend → Elbow → 2×): lands on ≡ 0 into ⛨ 8 — Counterweight on 6 HP, you dead on tick 9", () => {
      const r = play(RUSH_SINGLE_18);
      expect(r.playerHits).toEqual([{ tick: 9, raw: 18, blocked: 8, hpLoss: 10 }]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
      expect(r.final.enemy.hp).toBe(6);
    });

    it("the pylons sit exactly where an 18 would fire on the attack beat: Rail → Rail → Bend → 2× has no cell for its Cannon", () => {
      let s = freshState();
      for (const p of [rail(2, 4, "N"), rail(2, 3, "N"), bend(2, 2, "N", "R")]) s = place(s, p);
      s = stepTick(s, PIECE_DEFS, PING_PONG).nextState;
      s = place(s, shuttle(3, 2, "E")); // turn 2: the 2× right on the Bend's exit
      s = stepTick(s, PIECE_DEFS, PING_PONG).nextState;
      const item = s.tray.find((t) => t.defId === "rail_cannon")!;
      expect(placePiece(s, PIECE_DEFS, item.trayId, 4, 2, rot("E")).ok).toBe(false);
      const mirror = freshState();
      const mItem = mirror.tray.find((t) => t.defId === "rail_cannon")!;
      expect(placePiece(mirror, PIECE_DEFS, mItem.trayId, 0, 2, rot("W")).ok).toBe(false);
    });

    it("re-arming the Shuttle head by hand (moving it every beat) is legal — but a shieldless 12 still dies on tick 9", () => {
      const reArm = (s: CombatState) => {
        const sh = s.player.board.pieces.find((p) => p.defId === "shuttle_doubler")!;
        const res = movePiece(s, PIECE_DEFS, sh.instanceId, sh.x, sh.y, sh.rotation, !sh.flipped);
        if (!res.ok) throw new Error(res.reason);
        expect(res.state.player.board.pieces.find((p) => p.defId === "shuttle_doubler")!.cellStates[0].altIndex).toBe(0);
        return res.state;
      };
      const r = play(RUSH_SINGLE_12, { 9: reArm, 12: reArm, 15: reArm });
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
    });

    it("blocking the first hit with orb 1 (Rail → Rail → Clamp) and then rebuilding into the 18 still loses on tick 12", () => {
      const r = play(
        [rail(2, 4, "N"), rail(2, 3, "N"), clamp(2, 2, "N"), shuttle(3, 1, "N"), elbow(3, 2, "E", "L"), cannon(3, 0, "N")],
        { 7: (s) => place(removeAt(s, 2, 2), bend(2, 2, "N", "R")) },
      );
      expect(r.playerShields[0]).toEqual({ tick: 6, value: 6 });
      expect(r.playerHits).toEqual([{ tick: 12, raw: 18, blocked: 8, hpLoss: 10 }]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(r.final.enemy.hp).toBe(6);
    });

    describe("live-rotation bursts (no Skim or no Clamp) never win", () => {
      it("Astra's turn-7 loaded-Bend burst: rotate the Bend CCW with its 9 inside → 18 through the lit track A → 12 damage on tick 8, Counterweight on 4 HP, you dead on tick 9", () => {
        const r = playScript({ ...BURST_RIG, 7: (s) => rotateAt(s, 2, 2, 3) });
        expect(r.playerSlides).toEqual([[7, 9, 18, 1]]);
        expect(r.playerHits).toEqual([{ tick: 8, raw: 18, blocked: 6, hpLoss: 12 }]);
        expect(r.playerShields).toEqual([]);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(9);
        expect(r.final.player.hp).toBe(0);
        expect(r.final.enemy.hp).toBe(4); // 12 HP would have died to this single burst
      });

      it("…rotating the Bend back and re-arming the Shuttle for a second 18 is too late: nothing can land before the tick-9 hit", () => {
        const r = playScript({
          ...BURST_RIG,
          7: (s) => rotateAt(s, 2, 2, 3),
          8: (s) => rotateAt(s, 2, 2, 1),
          9: (s) => reArmAt(s, 2, 1),
        });
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(9);
        expect(r.final.enemy.hp).toBe(4);
      });

      it("…blocking the tick-9 hit first (Bend East → Elbow → track B → Clamp ⛨ 9), then bursting the second orb: 12 on tick 11, Counterweight on 4 HP, you dead on tick 12", () => {
        const r = playScript({
          ...BURST_RIG_SHIELDED,
          10: (s) => rotateAt(s, 2, 2, 3),
          11: (s) => rotateAt(s, 2, 2, 1),
        });
        expect(r.playerShields[0]).toEqual({ tick: 9, value: 9 });
        expect(r.playerHits).toEqual([{ tick: 11, raw: 18, blocked: 6, hpLoss: 12 }]);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(12);
        expect(r.final.enemy.hp).toBe(4);
      });

      for (const [label, rig, bendAt, shuttleAt, bestRivalHp, latestDefeat] of [
        ["Astra's burst rig (no Clamp)", BURST_RIG, { x: 2, y: 2 }, { x: 2, y: 1 }, 4, 9],
        ["the burst rig + Elbow → track B → Clamp (no Skim)", BURST_RIG_SHIELDED, { x: 2, y: 2 }, { x: 2, y: 1 }, 4, 20],
        ["the max-streak 18 rig + Pipe → Clamp (no Skim)", STREAK_RIG_SHIELDED, { x: 2, y: 2 }, { x: 3, y: 1 }, 6, 12],
      ] as const) {
        it(`exhaustive live edits on ${label}: every Bend rotation / Shuttle re-arm schedule loses (Counterweight never below ${bestRivalHp} HP)`, () => {
          const res = liveEditSearch(rig, bendAt, shuttleAt);
          expect(res.states).toBeGreaterThan(100);
          expect(res.victories).toBe(0);
          expect(res.survivors).toBe(0); // every line is decided (defeat) within the horizon
          expect(res.bestRivalHp).toBe(bestRivalHp);
          expect(res.latestDefeat).toBe(latestDefeat);
        });
      }
    });

    it("SWAPPED jobs (doubled 10 → Clamp, doubled 4 → Cannon): blocks everything, scores nothing, ground down by chips", () => {
      const r = play(SWAPPED_JOBS);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBe(16);
      expect(r.playerHits.every((h) => h.raw === 4 && h.hpLoss === 0)).toBe(true);
    });

    it("D18 Bin-dump: plausibly placing all 9 Bin cards into sloppy layouts (decoy pipes breaking streak or shield beat) loses", () => {
      // Dump A: Straight Pipe breaks the main streak before Shuttle; Elbow + Bend detour the skim lane off-beat.
      const dumpA = [
        skim(2, 4, "N"),
        rail(2, 3, "N"),
        pipe(2, 2, "N"),
        shuttle(2, 1, "N"),
        cannon(2, 0, "N"),
        rail(3, 4, "E"),
        elbow(4, 4, "E", "L"),
        bend(4, 3, "N", "L"),
        clamp(3, 3, "W"),
      ];
      expect(dumpA).toHaveLength(PING_PONG.playerTrayDefIds.length);
      expect(play(dumpA).final.outcome).toBe("defeat");

      // Dump B: Plain Elbow in the skim corner (⛨ 2 leaks) + Bend & Straight Pipe detouring the Clamp off-beat.
      const dumpB = [
        rail(2, 4, "N"),
        rail(2, 3, "N"),
        skim(2, 2, "N"),
        shuttle(2, 1, "N"),
        cannon(2, 0, "N"),
        elbow(3, 2, "E", "L"),
        bend(3, 0, "N", "R"),
        pipe(4, 0, "E"),
        clamp(4, 1, "S"),
      ];
      expect(dumpB).toHaveLength(PING_PONG.playerTrayDefIds.length);
      expect(play(dumpB).final.outcome).toBe("defeat");
    });

    it("PURE DEFENSE (Rail → Rail → Clamp, ⛨ 6 on every 4-hit) never scores: the 1-chips grind you down on tick 32", () => {
      const r = play(PURE_DEFENSE);
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(32);
    });
  });

  describe("same-tick arrivals", () => {
    it("the skimmed 1 always reaches its track one tick after the main orb (one extra sideways cell)", () => {
      const [a, b] = play(INTENDED).playerSlides;
      expect(b[0] - a[0]).toBe(1);
    });

    it("the engine doubles only ONE track when both are fed on the same tick (two-core test rig: impossible in the level)", () => {
      // Test-only rig: a second Heavy Core feeds track B through plain pipes, in lockstep with track A.
      const lockstep: EncounterDefinition = {
        ...PING_PONG,
        enemyInitialPieces: [],
        infiniteHp: true,
        playerStarterPieces: [
          ...PING_PONG.playerStarterPieces,
          { instanceId: "t-core-b", defId: "heavy_core", x: 3, y: 5, rotation: 0 },
          { instanceId: "t-pipe-a1", defId: "straight_pipe", x: 2, y: 4, rotation: 0 },
          { instanceId: "t-pipe-a2", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
          { instanceId: "t-pipe-b1", defId: "straight_pipe", x: 3, y: 4, rotation: 0 },
          { instanceId: "t-pipe-b2", defId: "straight_pipe", x: 3, y: 3, rotation: 0 },
          { instanceId: "t-shuttle", defId: "shuttle_doubler", x: 2, y: 2, rotation: 0 },
          { instanceId: "t-cannon", defId: "rail_cannon", x: 2, y: 1, rotation: 0 },
          { instanceId: "t-clamp", defId: "aegis_clamp", x: 3, y: 1, rotation: 0 },
        ],
      };
      let s = freshState(lockstep);
      const perBeat: string[] = [];
      for (let t = 1; t <= 16; t++) {
        const r = stepTick(s, PIECE_DEFS, lockstep);
        const hit = r.events.find((e) => e.type === "damage" && e.sourceSide === "player");
        const guard = r.events.find((e) => e.type === "shield" && e.side === "player");
        if (hit?.type === "damage" && guard?.type === "shield") perBeat.push(`${hit.raw}/${guard.value}`);
        expect(r.events.filter((e) => e.type === "shuttle_slide").length).toBeLessThanOrEqual(1);
        s = r.nextState;
      }
      // One track doubled per beat, alternating: never both.
      expect(perBeat).toEqual(["6/3", "3/6", "6/3", "3/6"]);
    });
  });

  describe("exhaustive static search", () => {
    it(
      "of every static machine the Bin can build, every winner ping-pongs (both tracks doubled), none before tick 17, and no Skim ever feeds both tracks on the same tick",
      () => {
        const machines = allStaticMachines();
        const schedule = rivalSchedule();
        expect(machines.length).toBeGreaterThan(200_000); // a meaningful search space
        const has = (m: Placement[], id: string) => m.some((p) => p.defId === id);
        const scoring = machines.filter((m) => has(m, "rail_cannon"));
        const keys = new Set(scoring.map(machineKey));
        const winners: Array<{ machine: Placement[]; result: FastResult }> = [];
        let sameTick = 0;
        let simulated = 0;
        for (const machine of scoring) {
          // Simulate one machine per mirror pair; its mirror behaves identically (checked below).
          const key = machineKey(machine);
          const twin = mirrored(machine);
          const twinKey = machineKey(twin);
          expect(keys.has(twinKey)).toBe(true); // the search is closed under mirroring
          if (twinKey < key) continue;
          const result = fastRun(machine, schedule);
          const copies = twinKey === key ? [machine] : [machine, twin];
          sameTick += result.sameTickArrivals * copies.length;
          if (result.outcome === "victory") for (const m of copies) winners.push({ machine: m, result });
          // Cross-check the fast fold (and the mirror) against full combat runs on a regular sample.
          if (simulated++ % 500 === 0) {
            for (const m of copies) {
              const full = fullRun(m);
              if (result.outcome === "stalled") expect(full.outcome).not.toBe("victory");
              else expect(full).toEqual({ outcome: result.outcome, tick: result.tick, playerHp: result.playerHp });
            }
          }
        }
        expect(sameTick).toBe(0);
        expect(winners.length).toBe(20);
        for (const { machine, result } of winners) {
          expect(fullRun(machine)).toEqual({ outcome: "victory", tick: result.tick, playerHp: result.playerHp });
          expect(fastRun(machine, schedule).slideLanes).toEqual(result.slideLanes);
          expect(has(machine, "skim_pipe") && has(machine, "shuttle_doubler") && has(machine, "aegis_clamp")).toBe(true);
          expect([...result.slideLanes].sort()).toEqual([0, 1]); // the head bounced: BOTH tracks doubled
          expect(result.tick).toBeGreaterThanOrEqual(17);
        }
        const fastest = winners.filter((w) => w.result.tick === 17).map((w) => JSON.stringify(w.machine));
        expect(fastest.sort()).toEqual([JSON.stringify(PING_PONG_EAST), JSON.stringify(PING_PONG_WEST)].sort());
        const tickCounts: Record<number, number> = {};
        for (const w of winners) tickCounts[w.result.tick] = (tickCounts[w.result.tick] ?? 0) + 1;
        expect(tickCounts).toEqual({ 17: 2, 19: 2, 20: 2, 31: 6, 32: 8 });
      },
      120_000,
    );
  });
});
