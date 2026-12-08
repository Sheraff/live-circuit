import { describe, expect, it } from "vitest";
import { flipPiece, placePiece } from "../../../engine/actions";
import { DIRECTIONS, transformPorts } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import {
  THE_GOVERNOR,
  THE_GOVERNOR_OVERDRIVE_TURN,
  THE_GOVERNOR_SPIN_UP_TURN,
  THE_GOVERNOR_WALL_TURN,
} from "./l10_the_governor";

/** Generous horizon: every line here is decided by tick 46. */
const HORIZON = 70;
const OD = THE_GOVERNOR_OVERDRIVE_TURN;
/** The Overdrive's big blast: the 40-orb leaves the valve and lands on this tick. */
const BLAST_TICK = 44;
/** Both Wall lanes are live from this tick on (first lane bolted on turn 12, 5 tiles of travel). */
const WALL_UP = 17;
const WALL_BARRIERS = [
  { x: 6, y: 5 },
  { x: 5, y: 5 },
];

const FORBIDDEN = [
  "cryo_rail",
  "enemy_cryo",
  "enemy_boost_cryo",
  "overclock_arm",
  "enemy_overclock_arm",
  "flywheel_base",
  "enemy_flywheel_base",
  "armor_block",
  "enemy_spacer",
  "doubler",
  "enemy_multiplier",
  "harmonic_resonator",
  "mana_sink",
  "skim_dynamo",
];

type DamageEvent = Extract<TickEvent, { type: "damage" }>;

// ---------------------------------------------------------------------------
// Placement helpers (player board, flows North)
// ---------------------------------------------------------------------------

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

/** The pose of `defId` whose first cell has exactly these input and output ports. */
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

// ---------------------------------------------------------------------------
// Machines. Seeds: Pulse Core (3,5), Heavy Core (5,5).
// ---------------------------------------------------------------------------

/** Heavy → Straight Pipe → Ping-Pong Shuttle (inlet (5,3)) → Aegis Clamps: 4-shields on ≡1, 2-shields on ≡2. */
const GUARD: Placement[] = [
  tile("straight_pipe", 5, 4, ["S"], ["N"]),
  at("pingpong_shuttle", 5, 2),
  tile("aegis_clamp", 5, 1, ["S"], []),
  tile("aegis_clamp", 6, 1, ["S"], []),
];
/** The same weld without the pipe: shields on ≡0 / ≡1, one beat early. */
const GUARD_COMPACT: Placement[] = [
  at("pingpong_shuttle", 5, 3),
  tile("aegis_clamp", 5, 2, ["S"], []),
  tile("aegis_clamp", 6, 2, ["S"], []),
];
/**
 * Pulse Combiner + Shuttle flywheel, 8-tick loop: Combiner (3,4) → Skim (3,3) → Shuttle 2× left track
 * (3,2); the skim tap goes East → Elbow (4,3) → right track (4,2). Left outlet: Momentum Bend (3,1)
 * West → Momentum Bend (2,1) South → Momentum Rails (2,2), (2,3) → valve Elbow (2,4) East into the
 * Combiner. `F` on the valve turns it West.
 */
const VALVE = { x: 2, y: 4 };
const FLYWHEEL: Placement[] = [
  tile("combiner", 3, 4, ["S", "W"], ["N"]),
  tile("skim_pipe", 3, 3, ["S"], ["N", "E"]),
  tile("elbow_pipe", 4, 3, ["W"], ["N"]),
  at("shuttle_doubler", 3, 2),
  tile("momentum_elbow", 3, 1, ["S"], ["W"]),
  tile("momentum_elbow", 2, 1, ["E"], ["S"]),
  tile("momentum_straight", 2, 2, ["N"], ["S"]),
  tile("momentum_straight", 2, 3, ["N"], ["S"]),
  tile("elbow_pipe", VALVE.x, VALVE.y, ["N"], ["E"]),
];
/** Right-track outlet (the doubled skim tap, 2 every 2 ticks). */
const TAP_CANNON = tile("rail_cannon", 4, 1, ["S"], []);
/** Valve exit, plain. */
const DUMP_CANNON = tile("rail_cannon", 1, 4, ["E"], []);
/** Valve exit through a Split Guard: splitter (1,4) in East → North into the Cannon (1,3) + South into its clamp (1,5). */
const DUMP_SPLIT: Placement[] = [at("split_guard", 1, 4, 3, true), tile("rail_cannon", 1, 3, ["S"], [])];
/** Pulse Momentum line: Rail Spur, Rail, Bend, Rail, Bend, Booster → Cannon — 25 every 2 ticks. */
const MOMENTUM_LINE: Placement[] = [
  at("momentum_bar", 3, 4),
  tile("momentum_straight", 3, 2, ["S"], ["N"]),
  tile("momentum_elbow", 3, 1, ["S"], ["W"]),
  tile("momentum_straight", 2, 1, ["E"], ["W"]),
  tile("momentum_elbow", 1, 1, ["E"], ["S"]),
  tile("booster_coil", 1, 2, ["N"], ["S"]),
  tile("rail_cannon", 1, 3, ["N"], []),
];
/** No value growth: Pulse → Pipe → Booster → Cannon (4 every 2 ticks). */
const BOOSTER_LINE: Placement[] = [
  tile("straight_pipe", 3, 4, ["S"], ["N"]),
  tile("booster_coil", 3, 3, ["S"], ["N"]),
  tile("rail_cannon", 3, 2, ["S"], []),
];

/** The Momentum line with an Echo Frame around its Booster Coil (South-flowing Frame (1,2), Booster (1,3), Cannon (1,5)): raw 50s. */
const ECHO_LINE: Placement[] = [
  ...MOMENTUM_LINE.slice(0, 5),
  at("echo_frame", 1, 2, 2),
  tile("booster_coil", 1, 3, ["N"], ["S"]),
  tile("rail_cannon", 1, 5, ["N"], []),
];
/** The cheapest possible Swarm "guard": one bare Aegis Clamp directly above the Heavy Core (3-shields on ≡0). */
const BARE_CLAMP = tile("aegis_clamp", 5, 4, ["S"], []);

/**
 * D18 Bin-dump: builds the full Swarm guard on the Heavy Core, then plausibly wires ALL 16 remaining
 * Bin cards into one long connected Pulse contraption (Combiner → Skim → Shuttle 2×: track A into
 * Rail Cannon #1, track B → Booster → Momentum Bend → Straight Pipe → Rail Spur → Bend → Echo Frame
 * wrapping Momentum Rail → Elbow → Momentum Rail → Split Guard → Rail Cannon #2). Places all 20/20
 * Bin cards (`tray.length === 0`) and still loses to the Wall + Overdrive.
 */
const BIN_DUMP: Placement[] = [
  ...GUARD,
  tile("combiner", 3, 4, ["S", "W"], ["N"]),
  tile("skim_pipe", 3, 3, ["S"], ["N", "E"]),
  tile("elbow_pipe", 4, 3, ["W"], ["N"]),
  at("shuttle_doubler", 3, 2),
  tile("rail_cannon", 3, 1, ["S"], []),
  tile("booster_coil", 4, 1, ["S"], ["N"]),
  tile("momentum_elbow", 4, 0, ["S"], ["W"]),
  tile("straight_pipe", 3, 0, ["E"], ["W"]),
  at("momentum_bar", 2, 0, 3),
  tile("momentum_elbow", 0, 0, ["E"], ["S"]),
  at("echo_frame", 0, 1, 2),
  tile("momentum_straight", 0, 2, ["N"], ["S"]),
  tile("elbow_pipe", 0, 4, ["N"], ["E"]),
  tile("momentum_straight", 1, 4, ["W"], ["E"]),
  at("split_guard", 2, 4, 1),
  tile("rail_cannon", 2, 3, ["S"], []),
];

function withoutAt(machine: Placement[], x: number, y: number): Placement[] {
  return machine.filter((p) => !(p.x === x && p.y === y));
}

// ---------------------------------------------------------------------------
// Runner: builds the machine in order as fast as mana allows, then lets it run.
// ---------------------------------------------------------------------------

type Act = (s: CombatState) => CombatState;

interface RunLog {
  final: CombatState;
  ticks: number;
  builtOnTurn: number;
  playerShots: DamageEvent[];
  rivalHits: Array<DamageEvent & { tick: number }>;
  shotTicks: Array<{ tick: number; raw: number; hpLoss: number }>;
  rivalShields: Array<{ tick: number; x: number; y: number; value: number }>;
  playerShieldByTick: Map<number, number>;
  rivalClashes: number;
  playerHpAt: Map<number, number>;
  events: TickEvent[][];
  edits: number;
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

const flipAt =
  (x: number, y: number): Act =>
  (s) => {
    const piece = s.player.board.pieces.find((p) => p.x === x && p.y === y);
    if (!piece) throw new Error(`Nothing at (${x},${y}) on turn ${s.turn}`);
    const res = flipPiece(s, PIECE_DEFS, piece.instanceId);
    if (!res.ok) throw new Error(`Cannot flip (${x},${y}) on turn ${s.turn}: ${res.reason}`);
    return res.state;
  };

function play(
  machine: Placement[],
  opts: { actions?: Record<number, Act>; encounter?: EncounterDefinition; horizon?: number } = {},
): RunLog {
  const encounter = opts.encounter ?? THE_GOVERNOR;
  let state = createCombatState(encounter, PIECE_DEFS);
  const queue = [...machine];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerShots: [],
    rivalHits: [],
    shotTicks: [],
    rivalShields: [],
    playerShieldByTick: new Map(),
    rivalClashes: 0,
    playerHpAt: new Map(),
    events: [],
    edits: 0,
  };
  while (state.outcome === "ongoing" && log.ticks < (opts.horizon ?? HORIZON)) {
    while (queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
      state = place(state, queue.shift()!);
      if (queue.length === 0) log.builtOnTurn = state.turn;
    }
    const act = opts.actions?.[state.turn];
    if (act) {
      state = act(state);
      log.edits++;
    }
    const r = stepTick(state, PIECE_DEFS, encounter);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage" && e.sourceSide === "player") {
        log.playerShots.push(e);
        log.shotTicks.push({ tick, raw: e.raw, hpLoss: e.hpLoss });
      }
      if (e.type === "damage" && e.sourceSide === "enemy") log.rivalHits.push({ ...e, tick });
      if (e.type === "shield" && e.side === "enemy") log.rivalShields.push({ tick, x: e.x, y: e.y, value: e.value });
      if (e.type === "shield" && e.side === "player") log.playerShieldByTick.set(tick, (log.playerShieldByTick.get(tick) ?? 0) + e.value);
      if (e.type === "orb_clash" && e.side === "enemy") log.rivalClashes++;
    }
    log.events.push(r.events);
    state = r.nextState;
    log.playerHpAt.set(tick, state.player.hp);
  }
  if (queue.length > 0) throw new Error(`Machine not finished: ${queue.length} pieces left`);
  log.final = state;
  return log;
}

const dealt = (log: RunLog) => log.playerShots.reduce((sum, s) => sum + s.hpLoss, 0);
const hitsOn = (log: RunLog, tick: number) => log.rivalHits.filter((h) => h.tick === tick);

/** Infinite-HP sandbox of the same fight: the full rival timeline, undisturbed. */
const IMMORTAL: EncounterDefinition = { ...THE_GOVERNOR, playerMaxHp: 9999, enemyMaxHp: 9999 };

const enemyDefIdsAnywhere = () => [
  ...THE_GOVERNOR.enemyInitialPieces.map((p) => p.defId),
  ...THE_GOVERNOR.scriptedEvents.flatMap((e) => (e.action.type === "place_piece" ? [e.action.piece.defId] : [])),
];

// ---------------------------------------------------------------------------
// Shape & Bin
// ---------------------------------------------------------------------------

describe("The Governor — shape, Bin & honesty", () => {
  it("is the Arc 2 boss: Open L 7×6, 4 mana, two unlocked seeds", () => {
    expect(THE_GOVERNOR.id).toBe("arc2-10-the-governor");
    expect(THE_GOVERNOR.arcId).toBe("arc-2");
    expect(THE_GOVERNOR.levelIndex).toBe(10);
    expect(THE_GOVERNOR.levelKind).toBe("boss");
    expect([THE_GOVERNOR.boardWidth, THE_GOVERNOR.boardHeight]).toEqual([7, 6]);
    expect(THE_GOVERNOR.playerMaxMana).toBe(4);
    expect(THE_GOVERNOR.playerStarterPieces.map((p) => p.defId).sort()).toEqual(["heavy_core", "pulse_core"]);
    expect(THE_GOVERNOR.playerStarterPieces.every((p) => !p.locked)).toBe(true);
    expect(THE_GOVERNOR.hints).toHaveLength(3);
  });

  it("uses 3 plain landmark-only hints with zero coordinates, compass words, or Time Spine references", () => {
    expect(THE_GOVERNOR.hints).toHaveLength(3);
    const prose = [THE_GOVERNOR.description, ...(THE_GOVERNOR.hints ?? [])].join(" ");
    expect(prose).not.toMatch(/\(\d+,\s*\d+\)/);
    expect(prose).not.toMatch(/\b(north|south|east|west)/i);
    expect(prose).not.toMatch(/time spine|\bspine\b|\(tab\)/i);
  });

  it("ships the trimmed 20-card Arc 2 synthesis kit (zero dead passengers)", () => {
    const counts: Record<string, number> = {};
    for (const id of THE_GOVERNOR.playerTrayDefIds) counts[id] = (counts[id] ?? 0) + 1;
    expect(THE_GOVERNOR.playerTrayDefIds).toHaveLength(20);
    expect(counts).toEqual({
      pingpong_shuttle: 1,
      shuttle_doubler: 1,
      echo_frame: 1,
      combiner: 1,
      skim_pipe: 1,
      momentum_bar: 1,
      momentum_straight: 2,
      momentum_elbow: 2,
      split_guard: 1,
      booster_coil: 1,
      elbow_pipe: 2,
      straight_pipe: 2,
      rail_cannon: 2,
      aegis_clamp: 2,
    });
    expect(THE_GOVERNOR.playerTrayDefIds).not.toContain("alternator_gate");
    expect(THE_GOVERNOR.playerTrayDefIds).not.toContain("splitter_wedge");
  });

  it("has ZERO Cryo, Armor, Overclock Arm or Flywheel Base anywhere (Bin, seeds, rival, scripts)", () => {
    const everywhere = [
      ...THE_GOVERNOR.playerTrayDefIds,
      ...THE_GOVERNOR.playerStarterPieces.map((p) => p.defId),
      ...enemyDefIdsAnywhere(),
    ];
    for (const id of FORBIDDEN) expect(everywhere).not.toContain(id);
  });

  it("builds the Governor from 100% real rivalTwin hardware (same name & label as a player module)", () => {
    const twins = new Set(PLAYER_PIECES.map((p) => `${p.name}|${p.shortLabel}`));
    const enemyIds = new Set(ENEMY_PIECES.map((p) => p.id));
    for (const id of enemyDefIdsAnywhere()) {
      expect(enemyIds.has(id)).toBe(true);
      expect(twins.has(`${PIECE_DEFS[id].name}|${PIECE_DEFS[id].shortLabel}`)).toBe(true);
    }
    expect(enemyDefIdsAnywhere()).toEqual(expect.arrayContaining(["enemy_crossover", "enemy_shuttle_doubler", "enemy_pingpong_shuttle"]));
  });

  it("announces its phases on turns 12 (Wall), 13 (second Wall lane + reactor feed) and 36 (Overdrive)", () => {
    expect([...new Set(THE_GOVERNOR.scriptedEvents.map((e) => e.turn))]).toEqual([
      THE_GOVERNOR_WALL_TURN,
      THE_GOVERNOR_SPIN_UP_TURN,
      THE_GOVERNOR_OVERDRIVE_TURN,
    ]);
    const log = play([], { encounter: IMMORTAL, horizon: 40 });
    const fired = log.events.flat().filter((e) => e.type === "script_event");
    expect(fired.map((e) => e.turn)).toEqual([12, 13, 36]);
    expect(fired.every((e) => e.actions.length > 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The rival's three phases
// ---------------------------------------------------------------------------

describe("The Governor — Swarm, Wall, Overdrive", () => {
  const passive = play([], { encounter: IMMORTAL, horizon: 70 });

  it("Phase 1 Swarm: three grace ticks, then 4 on ≡1 and 2 on ≡2 (mod 3), a gap on ≡0", () => {
    expect(passive.rivalHits[0].tick).toBe(4);
    for (let t = 1; t < OD; t++) {
      const raws = hitsOn(passive, t).map((h) => h.raw);
      const want = t < 4 ? [] : t % 3 === 1 ? [4] : t % 3 === 2 ? [2] : [];
      expect(raws).toEqual(want);
    }
  });

  it("Phase 2 Wall: ⛨ 12 on EVERY tick from tick 17, from its two own barriers, through the whole fight", () => {
    for (let t = WALL_UP; t <= 70; t++) {
      const wall = passive.rivalShields.filter((s) => s.tick === t && WALL_BARRIERS.some((b) => b.x === s.x && b.y === s.y));
      expect(wall.map((s) => s.value)).toEqual([12]);
    }
    expect(passive.rivalShields.filter((s) => s.tick < WALL_UP && s.value === 12)).toEqual([]);
  });

  it("the Wall is independent: it stays up after the Overdrive flip, and is identical without the reactor", () => {
    const wallOf = (log: RunLog) =>
      log.rivalShields.filter((s) => WALL_BARRIERS.some((b) => b.x === s.x && b.y === s.y)).map((s) => `${s.tick}:${s.value}`);
    const noReactor: EncounterDefinition = {
      ...IMMORTAL,
      enemyInitialPieces: IMMORTAL.enemyInitialPieces.filter((p) => !/^gv-(r\d+|shuttle|cross|valve|inject|od-cannon|feed-alt|bleed)$/.test(p.instanceId)),
      scriptedEvents: IMMORTAL.scriptedEvents.filter(
        (e) => !(e.action.type === "rotate_piece" || (e.action.type === "place_piece" && e.action.piece.instanceId === "gv-feed-core")),
      ),
    };
    const without = play([], { encounter: noReactor, horizon: 70 });
    expect(wallOf(without)).toEqual(wallOf(passive));
    // After the reactor flips at the player, the Wall still covers every tick.
    const afterFlip = passive.rivalShields.filter((s) => s.tick > OD && s.value === 12).map((s) => s.tick);
    expect(afterFlip).toEqual(Array.from({ length: 70 - OD }, (_, i) => OD + 1 + i));
  });

  it("the figure-8 Crossover + Shuttle 2× reactor spins clash-free across the whole fight, crossing both tracks", () => {
    expect(passive.rivalClashes).toBe(0);
    const enemyEvents = passive.events.flat();
    // Both Crossover lanes carry orbs (East → West lane A-loop, North → South lane B-loop).
    const intoCross = enemyEvents.filter((e) => e.type === "orb_move" && e.side === "enemy" && e.toX === 3 && e.toY === 3);
    expect(new Set(intoCross.map((e) => (e.type === "orb_move" ? e.dir : "")))).toEqual(new Set(["W", "S"]));
    // The Shuttle 2× head doubles on both tracks.
    const slides = enemyEvents.filter((e) => e.type === "shuttle_slide" && e.side === "enemy" && e.instanceId === "gv-shuttle");
    expect(new Set(slides.map((e) => (e.type === "shuttle_slide" ? e.fromX : -1)))).toEqual(new Set([3, 4]));
    // No reactor hit before the flip; then the forecast Overdrive blasts.
    const overdrive = passive.rivalHits.filter((h) => h.x === 2 && h.y === 4);
    expect(overdrive.filter((h) => h.tick < OD)).toEqual([]);
    expect(overdrive.slice(0, 7).map((h) => `${h.tick}:${h.raw}`)).toEqual(["36:8", "40:8", "44:40", "48:24", "52:8", "56:8", "60:8"]);
  });
});

// ---------------------------------------------------------------------------
// Winning lines
// ---------------------------------------------------------------------------

describe("The Governor — three winning lines", () => {
  it("the Ping-Pong Shuttle guard (one pipe on the beat) blocks the entire Swarm from tick 7", () => {
    const log = play(GUARD, { horizon: OD - 1 });
    expect(log.final.player.hp).toBe(34);
    expect(log.playerHpAt.get(6)).toBe(34);
    for (let t = 7; t < OD; t++) expect(hitsOn(log, t).every((h) => h.hpLoss === 0)).toBe(true);
  });

  it("Win A — Adaptive Flywheel: PP guard + Combiner/Skim/Shuttle 2× momentum flywheel, one F on turn 30", () => {
    const log = play([...GUARD, ...FLYWHEEL, TAP_CANNON, DUMP_CANNON], { actions: { 30: flipAt(VALVE.x, VALVE.y) } });
    expect(log.builtOnTurn).toBe(8);
    expect(log.edits).toBe(1);
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(37);
    expect(log.final.player.hp).toBe(26);
    // The flywheel's trains pierce the Wall: 84, 84, 84, then a 180.
    const dumps = log.shotTicks.filter((s) => s.raw > 12).map((s) => `${s.tick}:${s.raw}`);
    expect(dumps).toEqual(["31:84", "33:84", "35:84", "37:180"]);
  });

  it("Win A's flip timing matters: turns 26–40 win; too early (≤24) or too late (42) loses", () => {
    const flipOn = (turn: number) => play([...GUARD, ...FLYWHEEL, TAP_CANNON, DUMP_CANNON], { actions: { [turn]: flipAt(VALVE.x, VALVE.y) } });
    for (let turn = 26; turn <= 40; turn++) expect(flipOn(turn).final.outcome).toBe("victory");
    for (const turn of [20, 22, 24]) {
      const early = flipOn(turn);
      expect(early.final.outcome).toBe("defeat");
      expect(early.ticks).toBe(BLAST_TICK);
    }
    expect(dealt(flipOn(24))).toBe(208);
    const late = flipOn(42);
    expect(late.final.outcome).toBe("defeat");
    expect(late.ticks).toBe(BLAST_TICK);
  });

  it("Win B — Static Anticipating Machine: PP guard + Pulse Momentum line, zero edits after the build", () => {
    const log = play([...GUARD, ...MOMENTUM_LINE]);
    expect(log.edits).toBe(0);
    expect(log.builtOnTurn).toBe(6);
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(42);
    expect(log.final.player.hp).toBe(18);
    expect(log.ticks).toBeLessThan(BLAST_TICK);
    // Built line-first it is just as static, and faster.
    const lineFirst = play([...MOMENTUM_LINE, ...GUARD]);
    expect(lineFirst.edits).toBe(0);
    expect(lineFirst.final.outcome).toBe("victory");
    expect([lineFirst.ticks, lineFirst.final.player.hp]).toEqual([40, 18]);
    // So is the Echo variant (Echo Frame around the Booster Coil: raw 50s every 4 ticks), either order.
    for (const machine of [
      [...GUARD, ...ECHO_LINE],
      [...ECHO_LINE, ...GUARD],
    ]) {
      const echo = play(machine);
      expect(echo.edits).toBe(0);
      expect(echo.final.outcome).toBe("victory");
      expect(echo.ticks).toBeLessThan(BLAST_TICK);
    }
  });

  it("Win C — Split Guard Overdrive duel: a turn-42 flip splits a 180 on the 40-blast tick, then counter-kills", () => {
    const machine = [...GUARD, ...FLYWHEEL, TAP_CANNON, ...DUMP_SPLIT];
    const log = play(machine, { actions: { 42: flipAt(VALVE.x, VALVE.y) } });
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(46);
    expect(log.final.player.hp).toBe(18);
    // On tick 44 the Overdrive's 40-blast (plus a 2 from the Swarm) is fully absorbed by the split mega-orb.
    const blast = hitsOn(log, BLAST_TICK);
    expect(blast.map((h) => h.raw).sort((a, b) => a - b)).toEqual([2, 40]);
    expect(blast.reduce((sum, h) => sum + h.hpLoss, 0)).toBe(0);
    expect(log.playerShieldByTick.get(BLAST_TICK)).toBe(92);
    expect(log.playerHpAt.get(BLAST_TICK)).toBe(18);
    // The attack halves finish the job after the blast.
    expect(log.shotTicks.filter((s) => s.raw > 12).map((s) => `${s.tick}:${s.raw}`)).toEqual(["44:90", "46:186"]);
    // The same late flip into a bare Rail Cannon dies to that very blast.
    const bare = play([...GUARD, ...FLYWHEEL, TAP_CANNON, DUMP_CANNON], { actions: { 42: flipAt(VALVE.x, VALVE.y) } });
    expect(bare.final.outcome).toBe("defeat");
    expect(bare.ticks).toBe(BLAST_TICK);
  });

  it("the Governor's reactor never clashes in any line", () => {
    const lines = [
      play([...GUARD, ...FLYWHEEL, TAP_CANNON, DUMP_CANNON], { actions: { 30: flipAt(VALVE.x, VALVE.y) } }),
      play([...GUARD, ...MOMENTUM_LINE]),
      play([...GUARD, ...FLYWHEEL, TAP_CANNON, ...DUMP_SPLIT], { actions: { 42: flipAt(VALVE.x, VALVE.y) } }),
    ];
    for (const log of lines) expect(log.rivalClashes).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Anti-cheese losses
// ---------------------------------------------------------------------------

describe("The Governor — anti-cheese losses", () => {
  it("passive play dies to the Swarm on tick 22", () => {
    const log = play([]);
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(22);
  });

  it("pure Swarm defense with no value growth bounces off the Wall and dies to the Overdrive", () => {
    for (const machine of [GUARD, [...GUARD, ...BOOSTER_LINE]]) {
      const log = play(machine);
      expect(log.final.outcome).toBe("defeat");
      expect(log.ticks).toBe(BLAST_TICK);
      // Nothing it fires ever gets through the Wall.
      expect(log.shotTicks.filter((s) => s.tick >= WALL_UP && s.hpLoss > 0)).toEqual([]);
    }
    // An unflipped flywheel is no better: the Swarm is held, but nothing pierces.
    const idle = play([...GUARD, ...FLYWHEEL, TAP_CANNON, DUMP_CANNON]);
    expect(idle.final.outcome).toBe("defeat");
    expect(idle.ticks).toBe(BLAST_TICK);
  });

  it("pure greedy offense (no shields) dies to the Swarm on tick 22, far short of the kill", () => {
    const line = play(MOMENTUM_LINE);
    expect(line.final.outcome).toBe("defeat");
    expect(line.ticks).toBe(22);
    expect(dealt(line)).toBe(139);
    for (const turn of [16, 18, 20]) {
      const fly = play([...FLYWHEEL, TAP_CANNON, DUMP_CANNON], { actions: { [turn]: flipAt(VALVE.x, VALVE.y) } });
      expect(fly.final.outcome).toBe("defeat");
      expect(fly.ticks).toBe(22);
    }
  });

  it("a guard on the wrong beat (compact weld, no pipe) still dies to the Swarm", () => {
    const log = play([...GUARD_COMPACT, ...MOMENTUM_LINE]);
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(31);
    expect(dealt(log)).toBe(191);
  });

  it("one bare Aegis Clamp on the Heavy Core instead of the Ping-Pong guard loses (both lines, both build orders)", () => {
    // Momentum line: 230 dealt when the Swarm chip + the tick-36 Overdrive 8-blast finish you.
    for (const machine of [
      [...MOMENTUM_LINE, BARE_CLAMP],
      [BARE_CLAMP, ...MOMENTUM_LINE],
    ]) {
      const log = play(machine);
      expect(log.final.outcome).toBe("defeat");
      expect(log.ticks).toBe(36);
      expect(dealt(log)).toBe(230);
      expect(log.final.enemy.hp).toBe(14);
    }
    // Echo line: its raw 50s (every 4 ticks from 14) reach 240 by tick 34, but the next one (tick 38) comes too late.
    for (const machine of [
      [...ECHO_LINE, BARE_CLAMP],
      [BARE_CLAMP, ...ECHO_LINE],
    ]) {
      const log = play(machine);
      expect(log.final.outcome).toBe("defeat");
      expect(log.ticks).toBe(36);
      expect(dealt(log)).toBe(240);
      expect(log.shotTicks.filter((s) => s.raw === 50).map((s) => s.tick)).toEqual([14, 18, 22, 26, 30, 34]);
      expect(log.final.enemy.hp).toBe(4);
    }
  });

  it("D18 Bin-dump: plausibly placing ALL 20 Bin cards onto the board still loses", () => {
    const log = play(BIN_DUMP);
    expect(log.final.tray).toHaveLength(0);
    expect(log.playerShots.length).toBeGreaterThan(5);
    expect(log.final.outcome).toBe("defeat");
  });
});

// ---------------------------------------------------------------------------
// Strict single-card deletion (every non-pipe Bin card earns its slot)
// ---------------------------------------------------------------------------

describe("The Governor — strict single-card deletion", () => {
  const WIN_A = [...GUARD, ...FLYWHEEL, TAP_CANNON, DUMP_CANNON];
  const WIN_B = [...GUARD, ...MOMENTUM_LINE];
  const WIN_B_ECHO = [...GUARD, ...ECHO_LINE];
  const WIN_C = [...GUARD, ...FLYWHEEL, TAP_CANNON, ...DUMP_SPLIT];

  const witnesses: Array<{
    label: string;
    defId: string;
    machine: Placement[];
    actions?: Record<number, Act>;
    deleteAt: [number, number];
  }> = [
    { label: "pingpong_shuttle (Win B)", defId: "pingpong_shuttle", machine: WIN_B, deleteAt: [5, 2] },
    { label: "aegis_clamp #1 (Win B)", defId: "aegis_clamp", machine: WIN_B, deleteAt: [5, 1] },
    { label: "aegis_clamp #2 (Win C)", defId: "aegis_clamp", machine: WIN_C, actions: { 42: flipAt(VALVE.x, VALVE.y) }, deleteAt: [6, 1] },
    { label: "shuttle_doubler (Win A)", defId: "shuttle_doubler", machine: WIN_A, actions: { 30: flipAt(VALVE.x, VALVE.y) }, deleteAt: [3, 2] },
    { label: "combiner (Win A)", defId: "combiner", machine: WIN_A, actions: { 30: flipAt(VALVE.x, VALVE.y) }, deleteAt: [3, 4] },
    { label: "skim_pipe (Win A)", defId: "skim_pipe", machine: WIN_A, actions: { 30: flipAt(VALVE.x, VALVE.y) }, deleteAt: [3, 3] },
    { label: "echo_frame (Win B Echo)", defId: "echo_frame", machine: WIN_B_ECHO, deleteAt: [1, 2] },
    { label: "momentum_bar (Win B)", defId: "momentum_bar", machine: WIN_B, deleteAt: [3, 4] },
    { label: "momentum_straight #1 (Win B)", defId: "momentum_straight", machine: WIN_B, deleteAt: [3, 2] },
    { label: "momentum_straight #2 (Win B)", defId: "momentum_straight", machine: WIN_B, deleteAt: [2, 1] },
    { label: "momentum_elbow #1 (Win B)", defId: "momentum_elbow", machine: WIN_B, deleteAt: [3, 1] },
    { label: "momentum_elbow #2 (Win B)", defId: "momentum_elbow", machine: WIN_B, deleteAt: [1, 1] },
    { label: "split_guard (Win C)", defId: "split_guard", machine: WIN_C, actions: { 42: flipAt(VALVE.x, VALVE.y) }, deleteAt: [1, 4] },
    { label: "booster_coil (Win B)", defId: "booster_coil", machine: WIN_B, deleteAt: [1, 2] },
    { label: "rail_cannon #1 (Win B)", defId: "rail_cannon", machine: WIN_B, deleteAt: [1, 3] },
    { label: "rail_cannon #2 (Win A, t26 flip)", defId: "rail_cannon", machine: WIN_A, actions: { 26: flipAt(VALVE.x, VALVE.y) }, deleteAt: [4, 1] },
  ];

  it("covers every non-pipe card copy in the Bin", () => {
    const nonPipeBin = THE_GOVERNOR.playerTrayDefIds.filter((id) => id !== "elbow_pipe" && id !== "straight_pipe").sort();
    expect(witnesses.map((w) => w.defId).sort()).toEqual(nonPipeBin);
  });

  it.each(witnesses)("deleting $label turns its verified win into defeat", ({ machine, actions, deleteAt }) => {
    expect(play(machine, { actions }).final.outcome).toBe("victory");
    expect(play(withoutAt(machine, ...deleteAt), { actions }).final.outcome).toBe("defeat");
  });
});
