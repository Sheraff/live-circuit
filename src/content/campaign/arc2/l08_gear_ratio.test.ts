import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { DIRECTIONS, DIR_DELTA, OPPOSITE, rotateCellDef, transformPorts } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, PiecePlacementSpec, Ports, Rotation } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { GEAR_RATIO } from "./l08_gear_ratio";

/** Generous horizon: every line here is decided by tick 23 (Low Gear's gun kills a passive player then). */
const HORIZON = 40;
const PULSE = { x: 0, y: 3 };
const HEAVY = { x: 2, y: 3 };
const CANNON = { x: 4, y: 2 };

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

/*
 * Placement vocabulary: every piece is described by the direction the orb TRAVELS when it enters
 * (`N`, `E`, `S`, `W`). A Bend then turns Right (clockwise) or Left (`flipped`). A Splitter's outputs
 * leave on its Left and Right. A Combiner faces its output; its side input is on its Right (or Left
 * when flipped), so it doubles as a non-splitting corner.
 */
const rot = (dir: Direction) => DIRECTIONS.indexOf(dir) as Rotation;
const piece = (defId: string, x: number, y: number, dir: Direction, flipped = false): Placement => ({
  defId,
  x,
  y,
  rotation: rot(dir),
  flipped,
});
const bend = (x: number, y: number, dir: Direction, turn: "R" | "L") => piece("momentum_elbow", x, y, dir, turn === "L");
const pipe = (x: number, y: number, dir: Direction) => piece("straight_pipe", x, y, dir);
const combiner = (x: number, y: number, out: Direction, flipped = false) => piece("combiner", x, y, out, flipped);
const splitter = (x: number, y: number, dir: Direction) => piece("splitter_wedge", x, y, dir);

function freshState(encounter: EncounterDefinition = GEAR_RATIO): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function clearCell(state: CombatState, x: number, y: number): CombatState {
  const found = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!found) return state;
  const res = removePiece(state, PIECE_DEFS, found.instanceId);
  if (!res.ok) throw new Error(`Cannot clear (${x},${y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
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
  /** Turn on which the last piece of the machine went down. */
  builtOnTurn: number;
  playerShots: Shot[];
  rivalHits: Shot[];
  rivalShields: Array<{ tick: number; value: number }>;
}

type Act = (s: CombatState) => CombatState;

/**
 * Builds `machine` in order, as fast as 3 mana per turn allows, starting on turn `from`, then lets it
 * run. `actions[turn]` is applied during that turn's action phase, after the build step.
 * Turn `n` is followed by tick `n`.
 */
function play(
  machine: Placement[],
  opts: { from?: number; actions?: Record<number, Act>; encounter?: EncounterDefinition } = {},
): RunLog {
  const encounter = opts.encounter ?? GEAR_RATIO;
  let state = freshState(encounter);
  const queue = [...machine];
  const log: RunLog = { final: state, ticks: 0, builtOnTurn: 0, playerShots: [], rivalHits: [], rivalShields: [] };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    if (state.turn >= (opts.from ?? 1)) {
      while (queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
        state = place(state, queue.shift()!);
        if (queue.length === 0) log.builtOnTurn = state.turn;
      }
    }
    const act = opts.actions?.[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, encounter);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const shot = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerShots : log.rivalHits).push(shot);
      }
      if (e.type === "shield" && e.side === "enemy") log.rivalShields.push({ tick, value: e.value });
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

const dealt = (log: RunLog) => log.playerShots.reduce((sum, s) => sum + s.hpLoss, 0);
const firingTicks = (log: RunLog, upTo: number) => log.playerShots.filter((s) => s.tick <= upTo).map((s) => s.tick);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Same fight against a rival with no barrier: pure cannon cadence (Low Gear's gun only). */
const NO_GUARD: EncounterDefinition = {
  ...GEAR_RATIO,
  enemyMaxHp: 999,
  playerMaxHp: 999,
  enemyInitialPieces: GEAR_RATIO.enemyInitialPieces.filter((p) => p.defId !== "enemy_barrier"),
};

// ---------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------

/** The intended Heavy Momentum Reactor: Combiner over the Heavy Core, two Bends, Splitter → cannon. */
const HEAVY_RING = [combiner(2, 2, "N"), bend(2, 1, "N", "R"), bend(3, 1, "E", "R"), splitter(3, 2, "S")];
/** Low Gear's own rig, on the player's Pulse Core, piped East into the cannon. */
const PULSE_RING = [
  combiner(0, 2, "N"),
  bend(0, 1, "N", "R"),
  bend(1, 1, "E", "R"),
  splitter(1, 2, "S"),
  pipe(2, 2, "E"),
  pipe(3, 2, "E"),
];
/** Open Pulse route: Bend, then straight East (the Combiner as a plain East conduit) → 3. */
const PULSE_STRAIGHT = [bend(0, 2, "N", "R"), pipe(1, 2, "E"), pipe(2, 2, "E"), combiner(3, 2, "E")];
/** Open 2-Bend Pulse route (2 → 3 → 5), the Splitter as its only N→E corner (no loop: Combiner side closed). */
const PULSE_TWO_BEND = [
  combiner(0, 2, "N", true),
  bend(0, 1, "N", "R"),
  bend(1, 1, "E", "R"),
  splitter(1, 2, "S"),
  pipe(2, 2, "E"),
  pipe(3, 2, "E"),
];
/** The best open Heavy route: pipe → Bend → Bend → Combiner used as a non-splitting corner (3 → 6). */
const HEAVY_STRAIGHT_6 = [pipe(2, 2, "N"), bend(2, 1, "N", "R"), bend(3, 1, "E", "R"), combiner(3, 2, "E", true)];
/** The shortest Heavy route: one Bend then a pipe (3 → 4). */
const HEAVY_STRAIGHT_4 = [bend(2, 2, "N", "R"), pipe(3, 2, "E")];
/** Heavy into a 6-ring (2×3: Combiner, pipe, Bend, Bend, pipe, Splitter): 3 | 6, a straight line again. */
const HEAVY_SIX_RING = [
  combiner(2, 2, "N"),
  pipe(2, 1, "N"),
  bend(2, 0, "N", "R"),
  bend(3, 0, "E", "R"),
  pipe(3, 1, "S"),
  splitter(3, 2, "S"),
];
/** Both cores merged in the Combiner (Pulse from the West, Heavy from the South), no loop. */
const BOTH_MERGED = [bend(0, 2, "N", "R"), pipe(1, 2, "E"), combiner(2, 2, "E"), pipe(3, 2, "E")];
/** Both cores merged, the Pulse turned East by the Splitter instead of a Bend (its West half spills). */
const BOTH_MERGED_SPLIT = [splitter(0, 2, "N"), pipe(1, 2, "E"), combiner(2, 2, "E"), pipe(3, 2, "E")];
/** Splitter straight off the Heavy Core, fanning into two lanes: East (Bend-less) to the cannon, West spills. */
const SPLIT_TWO_LANES = [splitter(2, 2, "N"), pipe(3, 2, "E"), pipe(1, 2, "W")];
/** Heavy → Bend → Bend, Splitter at the corner: East half to the cannon, West half into the pipe's side. */
const SPLIT_AFTER_BENDS = [pipe(2, 2, "N"), bend(2, 1, "N", "R"), bend(3, 1, "E", "R"), splitter(3, 2, "S")];

// ---------------------------------------------------------------------------
// Exhaustive static machines
// ---------------------------------------------------------------------------

const POSES: Record<string, Array<{ rotation: Rotation; flipped: boolean; ports: Ports }>> = {};
for (const id of new Set(GEAR_RATIO.playerTrayDefIds)) {
  const seen = new Set<string>();
  POSES[id] = [];
  for (const flipped of [false, true]) {
    for (const rotation of [0, 1, 2, 3] as Rotation[]) {
      const ports = transformPorts(PIECE_DEFS[id].cells[0].ports, rotation, flipped);
      const key = DIRECTIONS.map((d) => ports[d]).join();
      if (seen.has(key)) continue;
      seen.add(key);
      POSES[id].push({ rotation, flipped, ports });
    }
  }
}

const machineKey = (m: Placement[]) =>
  m
    .map((p) => `${p.defId}@${p.x},${p.y}r${p.rotation}${p.flipped ? "F" : ""}`)
    .sort()
    .join("|");

/**
 * Every machine the Bin can grow from the two cores' outputs: each open head is either left empty
 * (the orb spills) or capped with any Bin card in any pose that accepts it (a Splitter forks, a
 * Combiner may be entered on either input). A head pointing into an occupied cell is left to the
 * engine (merge, clash or spill), so loops, merges and both-core feeds are all covered.
 */
function allStaticMachines(): Placement[][] {
  const inventory: Record<string, number> = {};
  for (const id of GEAR_RATIO.playerTrayDefIds) inventory[id] = (inventory[id] ?? 0) + 1;
  const occupied = new Set(GEAR_RATIO.playerStarterPieces.map((p) => `${p.x},${p.y}`));
  const parts: Placement[] = [];
  const machines = new Map<string, Placement[]>();
  type Head = { x: number; y: number; dir: Direction };
  const grow = (heads: Head[]) => {
    if (heads.length === 0) {
      const key = machineKey(parts);
      if (!machines.has(key)) machines.set(key, [...parts]);
      return;
    }
    const [h, ...rest] = heads;
    grow(rest); // leave it empty
    const key = `${h.x},${h.y}`;
    const outside = h.x < 0 || h.y < 0 || h.x >= GEAR_RATIO.boardWidth || h.y >= GEAR_RATIO.boardHeight;
    if (outside || occupied.has(key)) return;
    for (const id of Object.keys(POSES)) {
      if (!inventory[id]) continue;
      for (const pose of POSES[id]) {
        if (pose.ports[OPPOSITE[h.dir]] !== "input") continue;
        inventory[id]--;
        occupied.add(key);
        parts.push({ defId: id, x: h.x, y: h.y, rotation: pose.rotation, flipped: pose.flipped });
        const next = DIRECTIONS.filter((d) => pose.ports[d] === "output").map((d) => ({
          x: h.x + DIR_DELTA[d].dx,
          y: h.y + DIR_DELTA[d].dy,
          dir: d,
        }));
        grow([...rest, ...next]);
        parts.pop();
        occupied.delete(key);
        inventory[id]++;
      }
    }
  };
  grow([
    { x: PULSE.x, y: PULSE.y - 1, dir: "N" },
    { x: HEAVY.x, y: HEAVY.y - 1, dir: "N" },
  ]);
  return [...machines.values()];
}

/** Runs a machine pre-built before tick 1 (the most generous timing: cores are locked anyway). */
function prebuilt(machine: Placement[]) {
  const encounter: EncounterDefinition = {
    ...GEAR_RATIO,
    playerStarterPieces: [
      ...GEAR_RATIO.playerStarterPieces,
      ...machine.map((p, i): PiecePlacementSpec => ({ instanceId: `m${i}`, ...p })),
    ],
  };
  return play([], { encounter });
}

// ---------------------------------------------------------------------------
// Live-edit micro on the two Bends
// ---------------------------------------------------------------------------

type BendPose = { rotation: Rotation; flipped: boolean; inSide: Direction; outSide: Direction };
const BEND_POSES: BendPose[] = POSES.momentum_elbow.map(({ rotation, flipped, ports }) => ({
  rotation,
  flipped,
  inSide: DIRECTIONS.find((d) => ports[d] === "input")!,
  outSide: DIRECTIONS.find((d) => ports[d] === "output")!,
}));
/** A Momentum Bend entered from `inSide`, leaving through `outSide`. */
const bendIO = (x: number, y: number, inSide: Direction, outSide: Direction): Placement => {
  const pose = BEND_POSES.find((p) => p.inSide === inSide && p.outSide === outSide);
  if (!pose) throw new Error(`No Bend pose ${inSide} → ${outSide}`);
  return { defId: "momentum_elbow", x, y, rotation: pose.rotation, flipped: pose.flipped };
};

function must(res: { ok: boolean; state: CombatState; reason?: string }, what: string): CombatState {
  if (!res.ok) throw new Error(`${what}: ${res.reason}`);
  return res.state;
}

function pieceAt(state: CombatState, x: number, y: number) {
  const found = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!found) throw new Error(`Nothing at (${x},${y}) on turn ${state.turn}`);
  return found;
}

/** Re-orients a piece in place (rotate / flip, keeping its resting orb) into the given pose. */
function reorient(state: CombatState, instanceId: string, rotation: Rotation, flipped: boolean): CombatState {
  const current = () => state.player.board.pieces.find((p) => p.instanceId === instanceId)!;
  if (Boolean(current().flipped) !== flipped) state = must(flipPiece(state, PIECE_DEFS, instanceId), "flip");
  for (let i = 0; i < 4 && current().rotation !== rotation; i++) state = must(rotatePiece(state, PIECE_DEFS, instanceId, 1), "rotate");
  if (current().rotation !== rotation || Boolean(current().flipped) !== flipped) throw new Error("re-orientation failed");
  return state;
}

/** Act: re-orient whatever sits on (x, y). */
const orient =
  (x: number, y: number, rotation: Rotation, flipped = false): Act =>
  (s) =>
    reorient(s, pieceAt(s, x, y).instanceId, rotation, flipped);
/** Act: move the piece on (fromX, fromY) to `to` (cell and pose) — drops any orb resting on it. */
const moveTo =
  (fromX: number, fromY: number, to: Placement): Act =>
  (s) =>
    must(movePiece(s, PIECE_DEFS, pieceAt(s, fromX, fromY).instanceId, to.x, to.y, to.rotation, to.flipped), "move");
const seq =
  (...acts: Act[]): Act =>
  (s) =>
    acts.reduce((acc, a) => a(acc), s);

/** Astra's ping-pong pair: Bend A on the Heavy feed (2,2) r0 (S → E), Bend B on the cannon feed (3,2) r1 (W → S). */
const PING_PONG = [bend(2, 2, "N", "R"), bend(3, 2, "E", "R")];
/** T6–T(fire−1): A and B alternate (r3, r2) / (r0, r1), bouncing the Heavy Core's first orb; turn B to the cannon on T(fire). */
function pingPong(fireTurn: number, fire: Act = orient(3, 2, 0)): Record<number, Act> {
  const actions: Record<number, Act> = {};
  for (let t = 6; t < fireTurn; t++) {
    actions[t] = t % 2 === 0 ? seq(orient(2, 2, 3), orient(3, 2, 2)) : seq(orient(2, 2, 0), orient(3, 2, 1));
  }
  actions[fireTurn] = fire;
  return actions;
}

/**
 * Leapfrog: the orb rides two Bends round the 2×2 (2,2) → (3,2) → (3,1) → (2,1) → …; every turn the
 * UNLOADED Bend (just left behind) is moved in front of it, so the loaded one is never re-oriented.
 */
const LEAPFROG: Record<number, Act> = {
  4: (s) => place(s, bendIO(2, 2, "S", "E")),
  5: (s) => place(s, bendIO(3, 2, "W", "N")),
  6: moveTo(2, 2, bendIO(3, 1, "S", "W")),
  7: moveTo(3, 2, bendIO(2, 1, "E", "S")),
  8: moveTo(3, 1, bendIO(2, 2, "N", "E")),
  9: moveTo(2, 1, bendIO(3, 2, "W", "N")),
  10: orient(3, 2, bendIO(3, 2, "N", "E").rotation, bendIO(3, 2, "N", "E").flipped),
};

interface MicroSearch {
  wins: string[][];
  bestDealt: number;
  /** Most damage any line has dealt by the end of each tick (`[tick - 1]`). */
  bestByTick: number[];
  states: number;
}

/**
 * Exhaustive search over every Bends-only line, every turn until Low Gear's lethal tick: the other
 * Bin cards stay in the Bin, and each turn each Bend may be left, re-oriented in place (rotate / flip,
 * keeping its orb), moved or binned (dropping its orb), or placed fresh anywhere in any pose. At most
 * two edits a turn, so 3 mana never binds.
 *
 * Sound reductions: an orb only ever rests on a Bend, so a turn's state is just the loaded Bends (cell,
 * pose, orb value & streak) plus Low Gear's HP; an unloaded Bend can be re-placed anywhere next turn
 * (≤ 1 mana), so only placements that catch an orb this very tick (on a core's feed cell or a loaded
 * Bend's exit, entered on the Bend's input) differ from "parked". States are Pareto-pruned: more orb
 * value, more streak and less rival HP are never worse.
 */
function searchBendMicro(lastTick = 23): MicroSearch {
  const occupied = new Set(GEAR_RATIO.playerStarterPieces.map((p) => `${p.x},${p.y}`));
  const cores = GEAR_RATIO.playerStarterPieces.filter((p) => p.defId.endsWith("_core"));
  const inBoard = (x: number, y: number) => x >= 0 && y >= 0 && x < GEAR_RATIO.boardWidth && y < GEAR_RATIO.boardHeight;
  type Node = { s: CombatState; line: string[] };
  type Kept = Node & { vec: number[] };
  const out: MicroSearch = { wins: [], bestDealt: 0, bestByTick: [], states: 0 };
  let frontier: Node[] = [{ s: freshState(), line: [] }];
  for (let tick = 1; tick <= lastTick && frontier.length > 0; tick++) {
    const next = new Map<string, Kept[]>();
    for (const node of frontier) {
      let s = node.s;
      for (const p of node.s.player.board.pieces) {
        if (p.defId === "momentum_elbow" && !p.cellStates[0].orb) s = must(removePiece(s, PIECE_DEFS, p.instanceId), "bin");
      }
      // Each loaded Bend: any of its poses (same pose = untouched) or dropped.
      let combos: Array<Array<{ id: string; pose: BendPose | null }>> = [[]];
      for (const p of s.player.board.pieces.filter((q) => q.defId === "momentum_elbow")) {
        const opts = [...BEND_POSES, null].map((pose) => ({ id: p.instanceId, pose }));
        combos = combos.flatMap((c) => opts.map((o) => [...c, o]));
      }
      for (const combo of combos) {
        let s1 = s;
        const desc: string[] = [];
        const arrivals: Array<{ x: number; y: number; dir: Direction }> = [];
        for (const { id, pose } of combo) {
          const p = s1.player.board.pieces.find((q) => q.instanceId === id)!;
          if (!pose) {
            s1 = must(removePiece(s1, PIECE_DEFS, id), "drop");
            desc.push(`drop (${p.x},${p.y})`);
            continue;
          }
          if (pose.rotation !== p.rotation || pose.flipped !== Boolean(p.flipped)) {
            s1 = reorient(s1, id, pose.rotation, pose.flipped);
            desc.push(`turn (${p.x},${p.y}) ${pose.inSide}→${pose.outSide}`);
          }
          arrivals.push({ x: p.x + DIR_DELTA[pose.outSide].dx, y: p.y + DIR_DELTA[pose.outSide].dy, dir: pose.outSide });
        }
        for (const c of cores) {
          if (pieceAt(s1, c.x, c.y).cellStates[0].orb) arrivals.push({ x: c.x, y: c.y - 1, dir: "N" });
        }
        const busy = new Set([...occupied, ...s1.player.board.pieces.map((p) => `${p.x},${p.y}`)]);
        const catchers = arrivals
          .filter((a) => inBoard(a.x, a.y) && !busy.has(`${a.x},${a.y}`))
          .flatMap((a) => BEND_POSES.filter((q) => q.inSide === OPPOSITE[a.dir]).map((q) => ({ x: a.x, y: a.y, pose: q })));
        // Free Bends: each parks or catches one arrival (unordered, one Bend per cell).
        let placements: Array<typeof catchers> = [[]];
        for (let k = s1.tray.filter((t) => t.defId === "momentum_elbow").length; k > 0; k--) {
          placements = placements.flatMap((c) => [
            c,
            ...catchers
              .map((o, i) => ({ o, i }))
              .filter(({ o, i }) => !c.some((z) => z.x === o.x && z.y === o.y) && (c.length === 0 || i > catchers.indexOf(c[c.length - 1])))
              .map(({ o }) => [...c, o]),
          ]);
        }
        for (const pl of placements) {
          let s2 = s1;
          for (const o of pl) s2 = place(s2, { defId: "momentum_elbow", x: o.x, y: o.y, rotation: o.pose.rotation, flipped: o.pose.flipped });
          const d2 = [...desc, ...pl.map((o) => `Bend (${o.x},${o.y}) ${o.pose.inSide}→${o.pose.outSide}`)];
          const r = stepTick(s2, PIECE_DEFS, GEAR_RATIO);
          out.states++;
          const ns = r.nextState;
          const dealtNow = GEAR_RATIO.enemyMaxHp - ns.enemy.hp;
          out.bestDealt = Math.max(out.bestDealt, dealtNow);
          out.bestByTick[tick - 1] = Math.max(out.bestByTick[tick - 1] ?? 0, dealtNow);
          const line = [...node.line, `T${s2.turn}: ${d2.join(", ") || "—"}`];
          if (ns.outcome === "victory") out.wins.push(line);
          if (ns.outcome !== "ongoing") continue;
          const loaded = ns.player.board.pieces
            .filter((p) => p.defId === "momentum_elbow" && p.cellStates[0].orb)
            .sort((a, b) => a.x - b.x || a.y - b.y);
          const key = loaded.map((p) => `${p.x},${p.y}r${p.rotation}${p.flipped ? "F" : ""}`).join("|");
          const vec = [-ns.enemy.hp, ...loaded.flatMap((p) => [p.cellStates[0].orb!.value, p.cellStates[0].orb!.momentumStreak ?? 0])];
          const bucket = next.get(key) ?? [];
          if (bucket.some((b) => b.vec.every((v, i) => v >= vec[i]))) continue;
          next.set(key, [...bucket.filter((b) => !b.vec.every((v, i) => vec[i] >= v)), { s: ns, line, vec }]);
        }
      }
    }
    frontier = [...next.values()].flat();
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

/** Rival hardware → the player module it twins. */
const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_combiner: "combiner",
  enemy_momentum_elbow: "momentum_elbow",
  enemy_splitter: "splitter_wedge",
  enemy_adder: "booster_coil",
  enemy_barrier: "aegis_clamp",
  enemy_conduit: "straight_pipe",
  enemy_cannon: "rail_cannon",
};

describe("Arc 2 · L08 Gear Ratio", () => {
  it("is tagged as Arc 2's pre-boss intro (level 8, difficulty 4)", () => {
    expect(GEAR_RATIO.id).toBe("arc2-08-gear-ratio");
    expect(GEAR_RATIO.name).toBe("Gear Ratio");
    expect(GEAR_RATIO.subtitle).toBe("Match cadence to the ring");
    expect(GEAR_RATIO.difficulty).toBe(4);
    expect(GEAR_RATIO.arcId).toBe("arc-2");
    expect(GEAR_RATIO.levelIndex).toBe(8);
    expect(GEAR_RATIO.levelKind).toBe("intro");
    expect(GEAR_RATIO.scriptedEvents).toEqual([]);
    expect([GEAR_RATIO.boardWidth, GEAR_RATIO.boardHeight]).toEqual([5, 4]);
  });

  describe("legality", () => {
    it("builds both boards: two locked cores (Pulse & Heavy) and a locked East-facing Rail Cannon", () => {
      const s = freshState();
      expect(s.player.hp).toBe(22);
      expect(s.enemy.hp).toBe(20);
      expect(s.player.mana).toBe(3);
      const starters = s.player.board.pieces.map((p) => [p.defId, p.x, p.y, p.rotation, Boolean(p.locked)]);
      expect(starters).toEqual([
        ["pulse_core", PULSE.x, PULSE.y, 0, true],
        ["heavy_core", HEAVY.x, HEAVY.y, 0, true],
        ["rail_cannon", CANNON.x, CANNON.y, 1, true],
      ]);
      expect(s.enemy.board.pieces).toHaveLength(GEAR_RATIO.enemyInitialPieces.length);
    });

    it("offers a 6-card Bin: one Combiner, two Momentum Bends (≤ 3), one Splitter (the only exit type), two pipes", () => {
      const bin = [...GEAR_RATIO.playerTrayDefIds].sort();
      expect(bin).toEqual(["combiner", "momentum_elbow", "momentum_elbow", "splitter_wedge", "straight_pipe", "straight_pipe"]);
      for (const banned of ["skim_pipe", "elbow_pipe", "momentum_straight", "momentum_bar", "flywheel_base", "pulse_core", "heavy_core", "rail_cannon"]) {
        expect(bin).not.toContain(banned);
      }
      // The 4-ring costs exactly two full turns of mana.
      const ringCost = HEAVY_RING.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0);
      expect(ringCost).toBe(2 * GEAR_RATIO.playerMaxMana);
    });

    it("builds Low Gear strictly from real rivalTwin hardware, including a real Pulse-fed 2×2 Momentum ring", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = GEAR_RATIO.enemyInitialPieces.map((p) => p.defId);
      for (const defId of new Set(used)) {
        expect(rivalIds.has(defId), defId).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twin = PIECE_DEFS[TWIN_OF[defId]];
        expect(twin, `${defId} has a player twin`).toBeDefined();
        expect(def.name).toBe(twin.name);
        expect(def.shortLabel).toBe(twin.shortLabel);
        // Same physical module turned 180° (the rival fire-on-tick-1 tuning aside).
        expect(def.cells.map((c) => ({ dx: c.dx, dy: c.dy, kind: c.kind, ports: c.ports }))).toEqual(
          twin.cells.map((c) => {
            const r = rotateCellDef(c, 2);
            return { dx: r.dx, dy: r.dy, kind: r.kind, ports: r.ports };
          }),
        );
      }
      // The ring itself: Pulse feed, Combiner, two Momentum Bends, Splitter.
      const count = (id: string) => used.filter((u) => u === id).length;
      expect(count("enemy_combiner")).toBe(1);
      expect(count("enemy_momentum_elbow")).toBe(2);
      expect(count("enemy_splitter")).toBe(1);
      const ringFeed = GEAR_RATIO.enemyInitialPieces.find((p) => p.instanceId === "l08-lg-core")!;
      expect(ringFeed.defId).toBe("enemy_emitter");
    });

    it("Low Gear's ring really loops: it merges its returning half with fresh Pulse orbs", () => {
      let s = freshState();
      let combines = 0;
      for (let t = 1; t <= 20; t++) {
        const r = stepTick(s, PIECE_DEFS, GEAR_RATIO);
        combines += r.events.filter((e) => e.type === "combine" && e.side === "enemy").length;
        s = r.nextState;
      }
      expect(combines).toBeGreaterThanOrEqual(5);
    });
  });

  describe("loop math (cadence vs. ring length)", () => {
    it("Heavy 4-ring (3 ∤ 4): fires at t8, t11, t12, then EVERY SINGLE TICK from t14 — no gaps", () => {
      const log = play(HEAVY_RING, { encounter: NO_GUARD });
      expect(log.builtOnTurn).toBe(2);
      expect(firingTicks(log, 30)).toEqual([8, 11, 12, ...range(14, 30)]);
      // Consecutive-tick fire: t14, t15, t16, t17 (and on).
      for (const t of [14, 15, 16, 17]) expect(firingTicks(log, 30)).toContain(t);
      // Values: 3s, then the ring settles into a 5, 4, 4 rhythm.
      expect(log.playerShots.filter((s) => s.tick <= 22).map((s) => s.raw)).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3, 5, 3, 3]);
      expect(log.playerShots.filter((s) => s.tick >= 32 && s.tick <= 37).map((s) => s.raw)).toEqual([5, 4, 4, 5, 4, 4]);
    });

    it("Pulse 4-ring (2 | 4): fires on odd ticks only — a gap on every even tick, settling at 5 / 2 ticks", () => {
      const log = play(PULSE_RING, { encounter: NO_GUARD });
      const ticks = firingTicks(log, 30);
      expect(ticks).toEqual([9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29]);
      expect(log.playerShots.filter((s) => s.tick <= 21).map((s) => s.raw)).toEqual([3, 3, 4, 4, 5, 5, 5]);
    });

    it("Heavy straight lines and the Heavy 6-ring (3 | 6) only fire every 3rd tick", () => {
      expect(firingTicks(play(HEAVY_STRAIGHT_6, { encounter: NO_GUARD }), 26)).toEqual([8, 11, 14, 17, 20, 23, 26]);
      expect(firingTicks(play(HEAVY_STRAIGHT_4, { encounter: NO_GUARD }), 24)).toEqual([6, 9, 12, 15, 18, 21, 24]);
      expect(firingTicks(play(HEAVY_SIX_RING, { encounter: NO_GUARD }), 25)).toEqual([10, 13, 16, 19, 22, 25]);
    });

    it("Low Gear's own Pulse ring guards every ODD beat from t7 (⛨ 5, 5, 6, 6, then 7) and never an even one", () => {
      const log = play([]);
      expect(log.rivalShields.map((s) => s.tick)).toEqual(range(3, 11).map((k) => 2 * k + 1).filter((t) => t <= 23));
      expect(log.rivalShields.map((s) => s.value)).toEqual([5, 5, 6, 6, 7, 7, 7, 7, 7]);
    });

    it("every Pulse-carried orb lands on an odd beat: the Pulse fires on even ticks, an odd walk from the cannon", () => {
      // Pulse emits on even ticks; its output cell is an odd Manhattan distance from the cannon's feed cell.
      const pulseFeed = { x: PULSE.x, y: PULSE.y - 1 };
      const heavyFeed = { x: HEAVY.x, y: HEAVY.y - 1 };
      const cannonFeed = { x: CANNON.x - 1, y: CANNON.y };
      const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      // Orb at the core on tick t → feed cell on t+1 → … → cannon on t + dist + 2.
      expect((dist(pulseFeed, cannonFeed) + 2) % 2).toBe(1);
      expect((dist(heavyFeed, cannonFeed) + 2) % 2).toBe(1);
      for (const m of [PULSE_RING, PULSE_STRAIGHT, PULSE_TWO_BEND]) {
        for (const shot of play(m).playerShots) expect(shot.tick % 2, `shot on t${shot.tick}`).toBe(1);
      }
    });
  });

  describe("winning line", () => {
    it("the Heavy Momentum Reactor (built turns 1–2) wins on tick 20 at 4 HP: every even beat lands", () => {
      const log = play(HEAVY_RING);
      expect(log.builtOnTurn).toBe(2);
      expect(log.final.outcome).toBe("victory");
      expect(log.ticks).toBe(20);
      expect(log.final.player.hp).toBe(4);
      // Fires on consecutive ticks t14–t20; odd beats bounce off Low Gear's barrier, even beats land.
      expect(firingTicks(log, 20)).toEqual([8, 11, 12, ...range(14, 20)]);
      for (const s of log.playerShots) {
        if (s.tick % 2 === 1) expect(s.hpLoss, `t${s.tick}`).toBe(0);
        else expect(s.blocked, `t${s.tick}`).toBe(0);
      }
      expect(log.playerShots.filter((s) => s.hpLoss > 0).map((s) => [s.tick, s.hpLoss])).toEqual([
        [8, 3],
        [12, 3],
        [14, 3],
        [16, 3],
        [18, 3],
        [20, 5],
      ]);
    });

    it("forgiving start: beginning the build on any of turns 1–4 still wins on tick 20", () => {
      for (let from = 1; from <= 4; from++) {
        const log = play(HEAVY_RING, { from });
        expect(log.final.outcome, `start on turn ${from}`).toBe("victory");
        expect(log.ticks).toBe(20);
      }
    });

    it("any build order of the four ring parts (at 3 mana a turn) wins", () => {
      const perms = (xs: Placement[]): Placement[][] =>
        xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
      for (const order of perms(HEAVY_RING)) {
        const log = play(order);
        expect(log.final.outcome, order.map((p) => p.defId).join(" → ")).toBe("victory");
        expect(log.ticks).toBeLessThanOrEqual(20);
      }
    });
  });

  describe("losing lines", () => {
    it("passive play loses on tick 23 (Low Gear's gun: 2 on every odd tick from t3)", () => {
      const log = play([]);
      expect(log.final.outcome).toBe("defeat");
      expect(log.ticks).toBe(23);
      expect(log.rivalHits.map((h) => h.tick)).toEqual(range(1, 11).map((k) => 2 * k + 1));
    });

    it("the Pulse-fed 4-ring (Low Gear's own gear) meshes tooth-for-tooth with its barrier: 0 damage", () => {
      const log = play(PULSE_RING);
      expect(log.final.outcome).toBe("defeat");
      expect(log.playerShots.length).toBeGreaterThan(5);
      expect(dealt(log)).toBe(0);
    });

    it("open Pulse routes (straight, 2-Bend) lose with 0 damage, whichever turn they are completed on", () => {
      for (const m of [PULSE_STRAIGHT, PULSE_TWO_BEND, PULSE_RING]) {
        for (let from = 1; from <= 12; from++) {
          const log = play(m, { from });
          expect(log.final.outcome, `from turn ${from}`).toBe("defeat");
          expect(dealt(log)).toBe(0);
        }
      }
    });

    it("the best open Heavy route (6 every 3 ticks) lands only every other shot: 18 dmg, Low Gear survives on 2 HP", () => {
      const log = play(HEAVY_STRAIGHT_6);
      expect(log.final.outcome).toBe("defeat");
      expect(log.ticks).toBe(23);
      expect(log.final.enemy.hp).toBe(2);
      expect(log.playerShots.filter((s) => s.hpLoss > 0).map((s) => s.tick)).toEqual([8, 14, 20]);
    });

    it("every open Heavy route loses, whichever turn it is completed on", () => {
      for (const m of [HEAVY_STRAIGHT_6, HEAVY_STRAIGHT_4, SPLIT_AFTER_BENDS, SPLIT_TWO_LANES]) {
        for (let from = 1; from <= 12; from++) {
          const log = play(m, { from });
          expect(log.final.outcome, `from turn ${from}`).toBe("defeat");
          expect(dealt(log)).toBeLessThanOrEqual(18);
        }
      }
    });

    it("Heavy into a 6-ring (3 | 6) is just a slow straight line: loses", () => {
      const log = play(HEAVY_SIX_RING);
      expect(log.final.outcome).toBe("defeat");
      expect(dealt(log)).toBeLessThan(GEAR_RATIO.enemyMaxHp);
    });

    it("both cores together cannot run: no Bin can feed the Pulse into the ring, and merged feeds lose", () => {
      // The Pulse orb leaves its core heading North and must turn East at least once to reach the ring
      // (or the cannon). Every turning card in the Bin — Combiner, both Bends, Splitter — is already IN
      // the ring, and the ring's Combiner already uses both of its inputs (Heavy feed + loop return).
      const turns = (defId: string) => {
        const ports = PIECE_DEFS[defId].cells[0].ports;
        const ins = DIRECTIONS.filter((d) => ports[d] === "input");
        const outs = DIRECTIONS.filter((d) => ports[d] === "output");
        return ins.some((i) => outs.some((o) => o !== OPPOSITE[i]));
      };
      const turningCards = GEAR_RATIO.playerTrayDefIds.filter(turns).sort();
      expect(turningCards).toEqual(HEAVY_RING.map((p) => p.defId).sort());
      const ringCombiner = transformPorts(PIECE_DEFS.combiner.cells[0].ports, HEAVY_RING[0].rotation, HEAVY_RING[0].flipped);
      expect(DIRECTIONS.filter((d) => ringCombiner[d] === "input")).toEqual(["E", "S"]);
      // What CAN be built with both cores (merged into one lane, no loop) loses.
      for (const m of [BOTH_MERGED, BOTH_MERGED_SPLIT]) {
        const log = play(m);
        expect(log.final.outcome).toBe("defeat");
        expect(dealt(log)).toBeLessThanOrEqual(10);
      }
    });

    it("a Splitter fanning into two lanes loses: one cannon, the other half spills", () => {
      for (const m of [SPLIT_TWO_LANES, SPLIT_AFTER_BENDS]) {
        const log = play(m);
        expect(log.final.outcome).toBe("defeat");
        expect(dealt(log)).toBeLessThan(GEAR_RATIO.enemyMaxHp);
      }
    });

    it("a ring that misses the Heavy Core's first orb (started turn 5+) shifts 3 ticks onto guarded beats and loses", () => {
      for (let from = 5; from <= 12; from++) {
        const log = play(HEAVY_RING, { from });
        expect(log.final.outcome, `start on turn ${from}`).toBe("defeat");
      }
    });

    it("hybrid micro (open Heavy route first, converted to the ring later) only wins if the ring still seeds from orb 1", () => {
      for (let k = 3; k <= 16; k++) {
        const log = play(HEAVY_STRAIGHT_6, {
          actions: {
            [k]: (s) => place(clearCell(clearCell(s, 2, 2), 3, 2), combiner(2, 2, "N")),
            [k + 1]: (s) => place(s, splitter(3, 2, "S")),
          },
        });
        // Converting after the first open shot (t8) has already flown loses: the open line's early hit
        // never pays for the ring's lost seed.
        if (k >= 7) expect(log.final.outcome, `convert on turn ${k}`).toBe("defeat");
        if (log.final.outcome === "victory") expect(log.ticks).toBe(20);
      }
    });

    it("exhaustive: of every static machine the Bin can grow from both cores, only the Heavy 4-ring wins", { timeout: 120_000 }, () => {
      const machines = allStaticMachines();
      expect(machines.length).toBeGreaterThan(20_000);
      const ringKeys = HEAVY_RING.map((p) => machineKey([p]));
      const reference = prebuilt(HEAVY_RING);
      expect(reference.final.outcome).toBe("victory");
      let wins = 0;
      let bestLoss = 0;
      for (const m of machines) {
        const log = prebuilt(m);
        if (log.final.outcome !== "victory") {
          bestLoss = Math.max(bestLoss, dealt(log));
          continue;
        }
        wins++;
        const keys = new Set(m.map((p) => machineKey([p])));
        for (const k of ringKeys) expect(keys.has(k), `winner ${machineKey(m)} lacks ${k}`).toBe(true);
        // Anything else on a winning board is inert Pulse-side plumbing: same shots as the bare ring.
        expect(log.playerShots).toEqual(reference.playerShots);
      }
      expect(wins).toBeGreaterThanOrEqual(1);
      // The closest bypass (the open 6-route) stops 2 HP short.
      expect(bestLoss).toBe(18);
    });
  });

  describe("live-edit micro on the two Bends (no ring) — MUST LOSE", () => {
    it("Astra's tick-10 ping-pong (T1 Bends (2,2) r0 + (3,2) r1; T6–T9 (r3, r2) / (r0, r1); fire T10) lands 6, not 24", () => {
      const log = play(PING_PONG, { actions: pingPong(10) });
      expect(log.builtOnTurn).toBe(1);
      expect(log.playerShots.filter((s) => s.tick === 10).map((s) => s.raw)).toEqual([6]);
      expect(log.final.outcome).toBe("defeat");
      expect(dealt(log)).toBeLessThan(GEAR_RATIO.enemyMaxHp);
      // Whatever both Bends are turned to on T10, the bounced orb has no streak left to cash in.
      for (const ra of [0, 1, 2, 3] as Rotation[]) {
        for (const rb of [0, 1, 2, 3] as Rotation[]) {
          const alt = play(PING_PONG, { actions: pingPong(10, seq(orient(2, 2, ra), orient(3, 2, rb))) });
          expect(alt.final.outcome, `T10 A r${ra} B r${rb}`).toBe("defeat");
          expect(Math.max(0, ...alt.playerShots.filter((s) => s.tick === 10).map((s) => s.raw))).toBeLessThanOrEqual(10);
        }
      }
    });

    it("the same ping-pong held to any later even beat (T12 … T22) loses", () => {
      for (let fireTurn = 12; fireTurn <= 22; fireTurn += 2) {
        const log = play(PING_PONG, { actions: pingPong(fireTurn) });
        expect(log.final.outcome, `fire on T${fireTurn}: ${dealt(log)} dmg`).toBe("defeat");
      }
    });

    it("leapfrogging the unloaded Bend in front of the orb round the 2×2 (T4–T9, fire T10) loses", () => {
      const log = play([], { actions: LEAPFROG });
      expect(log.final.outcome, `${dealt(log)} dmg, shots ${JSON.stringify(log.playerShots)}`).toBe("defeat");
    });

    it("exhaustive: no Bends-only line (place / rotate / flip / move / remove, loaded or not) wins", { timeout: 120_000 }, () => {
      const search = searchBendMicro();
      expect(search.states).toBeGreaterThan(10_000);
      // A failure prints the first winning line, turn by turn.
      expect(search.wins.slice(0, 1)).toEqual([]);
      expect(search.bestDealt).toBeLessThan(GEAR_RATIO.enemyMaxHp);
    });
  });
});
