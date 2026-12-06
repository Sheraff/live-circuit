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
  scriptEvents: ScriptEvent[];
  events: TickEvent[][];
  edits: number;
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
    scriptEvents: [],
    events: [],
    edits: 0,
  };

  while (state.outcome === "ongoing" && log.ticks < (opts.horizon ?? HORIZON)) {
    const act = opts.actions?.[state.turn];
    if (act) {
      state = act(state);
      log.edits++;
    }
    if (state.turn >= startTurn) {
      while (queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
        state = place(state, queue.shift()!);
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
      if (e.type === "script_event") log.scriptEvents.push(e);
      if (e.type === "orb_clash" && e.side === "enemy") log.rivalClashes++;
      if (e.type === "orb_spill" && e.side === "enemy") log.rivalSpills++;
      if (e.type === "orb_clash" && e.side === "player") log.playerClashes++;
    }
    log.events.push(r.events);
    state = r.nextState;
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

const moveHeavyETo65: Act = (s) => {
  const res = movePiece(s, PIECE_DEFS, "cm-seed-heavy-e", 6, 5, 0);
  if (!res.ok) throw new Error(res.reason);
  return res.state;
};

// ---------------------------------------------------------------------------
// Winning machines (seeds: Pulse (1,5), Heavy (3,5), Heavy (5,5))
// ---------------------------------------------------------------------------

/**
 * LINE 1 — TUNING FORK VOLLEY ("Meet the Wall").
 *   `LINE1_LITERAL_HINT3` replays Hint 3's EXACT placement order verbatim!
 *   Pipe (1,4) → Clamp (1,3) guards Phase 1 even Strikes. Tuning Fork (4,3) sits directly above
 *   Heavy (3,5) & Heavy (5,5) with Rail Cannons at (4,2) & (5,2) (6 + 3 = 9 on every ≡0 Shutter →
 *   ZERO Overflow, +3 spill!). Resonator (2,2) bridges the Fork's left wing (3,3) into Boost
 *   Cannon (3,1) (5 on ≡2 open gaps) and rings Pipe (2,1) → Clamp (2,0) (⛨ 3 on every ≡2 Strike).
 *   Turn 13 swaps Clamp (1,3) → Pipe (1,3) + Boost Cannon (1,1) so Pulse (1,5) fires 4 on odd
 *   ticks while pooling Clamp (2,0) to ⛨ 5 on odd ≡2 Strikes. Wins tick 35 (2 HP, 0 Overflow).
 */
const LINE1_LITERAL_HINT3: Placement[] = [
  tile("straight_pipe", 1, 4, ["S"], ["N"]),
  tile("aegis_clamp", 1, 3, ["S"], []),
  at("tuning_fork", 4, 3),
  tile("rail_cannon", 4, 2, ["S"], []),
  tile("rail_cannon", 5, 2, ["S"], []),
  at("resonator", 2, 2),
  tile("straight_pipe", 2, 1, ["S"], ["N"]),
  tile("aegis_clamp", 2, 0, ["S"], []),
  at("boost_cannon", 3, 1),
];

const LINE1_FORK_FIRST: Placement[] = [
  at("tuning_fork", 4, 3),
  tile("straight_pipe", 1, 4, ["S"], ["N"]),
  tile("aegis_clamp", 1, 3, ["S"], []),
  tile("rail_cannon", 4, 2, ["S"], []),
  tile("rail_cannon", 5, 2, ["S"], []),
  at("resonator", 2, 2),
  tile("straight_pipe", 2, 1, ["S"], ["N"]),
  tile("aegis_clamp", 2, 0, ["S"], []),
  at("boost_cannon", 3, 1),
];

const line1TempoRetune: Act = (s) => {
  let st = removeAt(s, 1, 3);
  st = place(st, tile("straight_pipe", 1, 3, ["S"], ["N"]));
  return place(st, at("boost_cannon", 1, 1));
};

/**
 * LINE 2 — RESONATOR MAINSPRING RING + DEFENSE.
 *   Heavy (5,5) → Pipe (5,4) → Resonator (4,3) Right Wing (5,3) → Cannon (5,2);
 *   Core (4,3) → Pipe (4,2) → Portal In (4,1) → Portal Out (3,4) → Left Wing (3,3) → Cannon (3,2).
 *   Climbing period-3 volleys (9 → 12 → 15 → … → 30) land on every ≡0 Shutter (ZERO Overflow!).
 *   Heavy (3,5) rotated West → Elbow (2,5) → Clamp (2,4) guards ≡2 Strikes (⛨ 3);
 *   Pulse (1,5) → Pipe (1,4) → Clamp (1,3) guards even ticks (⛨ 2). Wins tick 36 (2 HP).
 */
const LINE2_DEFENSE: Placement[] = [
  tile("straight_pipe", 1, 4, ["S"], ["N"]),
  tile("aegis_clamp", 1, 3, ["S"], []),
  tile("elbow_pipe", 2, 5, ["E"], ["N"]),
  tile("aegis_clamp", 2, 4, ["S"], []),
];

const LINE2_RING: Placement[] = [
  tile("straight_pipe", 5, 4, ["S"], ["N"]),
  at("resonator", 4, 3),
  tile("straight_pipe", 4, 2, ["S"], ["N"]),
  tile("portal_in", 4, 1, ["S"], []),
  tile("portal_out", 3, 4, [], ["N"]),
  tile("rail_cannon", 3, 2, ["S"], []),
  tile("rail_cannon", 5, 2, ["S"], []),
];

/**
 * LINE 3 — LIVE RE-PHASE: READ → DODGE → STOP DODGING (no Tuning Fork, no Mainspring Ring).
 *   Resonator (4,4) bridges Heavy (3,5) & Heavy (5,5) into Clamp (4,3) (⛨ 6 on every ≡2 Strike =
 *   100% Phase 2 Strike immunity) while twin Boost Cannons (3,3) & (5,3) hammer Phase 1 even gaps
 *   (t6, t12) and Pulse Clamp (1,3) guards Phase 1 even Strikes.
 *   Turn 12 (Tempo): swap Clamp (1,3) → Rail Cannon (1,3) (2 on even ticks).
 *   Turns 13–14 (Tempo dodge): slide both Boost Cannons up to (3,2) & (5,2) to dodge Phase 2's
 *   new ≡0 Shutter onto ≡1 gaps.
 *   Turn 17 (Overflow — STOP DODGING): slide (5,2) back to (5,3) (5 on every ≡0 Shutter → starves
 *   even Shutters 5+2=7≥6 to 0 Overflow and shaves odd Shutters to 1). Wins tick 50 (3 HP).
 */
const LINE3_BASE: Placement[] = [
  at("resonator", 4, 4),
  tile("aegis_clamp", 4, 3, ["S"], []),
  tile("straight_pipe", 1, 4, ["S"], ["N"]),
  tile("aegis_clamp", 1, 3, ["S"], []),
  at("boost_cannon", 3, 3),
  at("boost_cannon", 5, 3),
];

const line3PulseToCannon: Act = (s) => place(removeAt(s, 1, 3), tile("rail_cannon", 1, 3, ["S"], []));

const line3DodgeLeft: Act = (s) => {
  let st = removeAt(s, 3, 3);
  st = place(st, tile("straight_pipe", 3, 3, ["S"], ["N"]));
  return place(st, at("boost_cannon", 3, 2));
};

const line3DodgeRight: Act = (s) => {
  let st = removeAt(s, 5, 3);
  st = place(st, tile("straight_pipe", 5, 3, ["S"], ["N"]));
  return place(st, at("boost_cannon", 5, 2));
};

const line3StopDodgingRight: Act = (s) => {
  let st = removeAt(s, 5, 2);
  st = removeAt(st, 5, 3);
  return place(st, at("boost_cannon", 5, 3));
};

// ---------------------------------------------------------------------------
// 1. Metadata, legality, Bin hygiene & rival honesty
// ---------------------------------------------------------------------------

describe("The Clockmaker — metadata, legality, Bin hygiene & honesty", () => {
  it("is the Arc 3 boss: Open L 7×6, 5 mana (matches Tuning Fork cost), 3 unlocked starter cores, 3 hints", () => {
    expect(THE_CLOCKMAKER.id).toBe("arc3-10-the-clockmaker");
    expect(THE_CLOCKMAKER.name).toBe("The Clockmaker");
    expect(THE_CLOCKMAKER.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(THE_CLOCKMAKER.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
    expect(THE_CLOCKMAKER.difficulty).toBe(5);
    expect(THE_CLOCKMAKER.arcId).toBe("arc-3");
    expect(THE_CLOCKMAKER.levelIndex).toBe(10);
    expect(THE_CLOCKMAKER.levelKind).toBe("boss");
    expect([THE_CLOCKMAKER.boardWidth, THE_CLOCKMAKER.boardHeight]).toEqual([7, 6]);
    expect(THE_CLOCKMAKER.playerMaxMana).toBe(PIECE_DEFS.tuning_fork.cost);
    expect(THE_CLOCKMAKER.hints).toHaveLength(3);
    expect(THE_CLOCKMAKER.playerStarterPieces).toHaveLength(3);
    expect(THE_CLOCKMAKER.playerStarterPieces.every((p) => !p.locked)).toBe(true);
    expect(THE_CLOCKMAKER.playerStarterPieces.map((p) => p.defId)).toEqual([
      "pulse_core",
      "heavy_core",
      "heavy_core",
    ]);

    const state = createCombatState(THE_CLOCKMAKER, PIECE_DEFS);
    expect(state.player.board.pieces).toHaveLength(3);
    expect(state.enemy.board.pieces).toHaveLength(THE_CLOCKMAKER.enemyInitialPieces.length);
  });

  it("Bin hygiene: includes Tuning Fork, Fuse Cannon, full Arc 3 kit, exactly 1 Portal Out, zero Combiner and zero forbidden pieces", () => {
    const counts: Record<string, number> = {};
    for (const id of THE_CLOCKMAKER.playerTrayDefIds) counts[id] = (counts[id] ?? 0) + 1;

    expect(counts.tuning_fork).toBe(1);
    expect(counts.fuse_cannon).toBe(1);
    expect(counts.resonator).toBeGreaterThanOrEqual(1);
    expect(counts.capacitor).toBeGreaterThanOrEqual(1);
    expect(counts.sync_gate).toBeGreaterThanOrEqual(1);
    expect(counts.crossover_bridge).toBeGreaterThanOrEqual(1);
    expect(counts.portal_in).toBeGreaterThanOrEqual(1);
    expect(counts.portal_out).toBe(1);
    expect(counts.combiner ?? 0).toBe(0);
    expect(counts.booster_coil ?? 0).toBe(0);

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
        // Step this tick WITHOUT scripts to inspect the exact board state at the instant scripts fire.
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

    const strikes = log.rivalHits.filter((h) => h.x === 3 && h.y === 4);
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
    const ovfHits = undisturbed.rivalHits.filter((h) => h.x === 2 && h.y === 5);
    expect(ovfHits.map((h) => `${h.tick}:${h.raw}`)).toEqual(["19:6", "22:6", "25:6", "28:6"]);

    // Heavy Core (5,5) → Pipe (5,4) → Pipe (5,3) → Rail Cannon (5,2) hits EVERY ≡0 Shutter for 3 → shrinks 6 → 3!
    const shaved = play(
      [
        tile("straight_pipe", 5, 4, ["S"], ["N"]),
        tile("straight_pipe", 5, 3, ["S"], ["N"]),
        tile("rail_cannon", 5, 2, ["S"], []),
      ],
      { encounter: IMMORTAL, horizon: 29 },
    );
    expect(shaved.overflowProduces.map((e) => `${e.tick}:${e.value}`)).toEqual([
      "18:3",
      "21:3",
      "24:3",
      "27:3",
    ]);
    expect(shaved.rivalHits.filter((h) => h.x === 2 && h.y === 5).map((h) => `${h.tick}:${h.raw}`)).toEqual([
      "19:3",
      "22:3",
      "25:3",
      "28:3",
    ]);

    // Tuning Fork (4,3) → Rail Cannons (4,2) & (5,2) fires 6 + 3 = 9 on every ≡0 Shutter → ZERO Overflow!
    const starved = play(
      [
        at("tuning_fork", 4, 3),
        tile("rail_cannon", 4, 2, ["S"], []),
        tile("rail_cannon", 5, 2, ["S"], []),
      ],
      { encounter: IMMORTAL, horizon: 29 },
    );
    expect(starved.overflowProduces).toEqual([]);
    expect(starved.rivalHits.filter((h) => h.x === 2 && h.y === 5)).toEqual([]);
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
          ahead[2]?.events.some((e) => e.type === "damage" && e.sourceSide === "enemy" && e.x === 2 && e.y === 5 && e.raw === 6) ??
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
  it("passive play dies on tick 12 without dealing a scratch", () => {
    const r = play([]);
    expect(r.final.outcome).toBe("defeat");
    expect(r.ticks).toBe(12);
    expect(r.final.enemy.hp).toBe(THE_CLOCKMAKER.enemyMaxHp);
  });

  it("unshielded pure-offense rushes (including Turn-11/12 Portal→Cannon cash-out dumps) all die on tick 12", () => {
    const period2Ring: Placement[] = [
      tile("straight_pipe", 1, 4, ["S"], ["N"]),
      at("resonator", 2, 3),
      tile("portal_in", 2, 2, ["S"], []),
      tile("portal_out", 3, 4, [], ["N"]),
      tile("rail_cannon", 1, 2, ["S"], []),
      tile("rail_cannon", 3, 2, ["S"], []),
    ];
    for (const dumpTurn of [0, 11, 12]) {
      const r = play(period2Ring, {
        actions: {
          1: rotateHeavyCWest,
          ...(dumpTurn > 0
            ? { [dumpTurn]: (s) => place(removeAt(s, 2, 2), tile("rail_cannon", 2, 2, ["S"], [])) }
            : {}),
        },
      });
      expect(r.final.outcome, `unshielded Period-2 Ring dump T${dumpTurn}`).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(dealt(r)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
    }

    const unshieldedFork = play([
      at("tuning_fork", 4, 3),
      tile("rail_cannon", 3, 2, ["S"], []),
      tile("rail_cannon", 4, 2, ["S"], []),
      tile("rail_cannon", 5, 2, ["S"], []),
    ]);
    expect(unshieldedFork.final.outcome).toBe("defeat");
    expect(unshieldedFork.ticks).toBe(12);
    expect(dealt(unshieldedFork)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
  });

  it("Astra's Turn-4 static Pulse Period-2 Ring and ALL 6 static Heavy-Clamp pairs (with/without odd-ring, Boost-ring, or Portal dumps) all lose", () => {
    // Shared Turn 1–4 Period-2 Pulse Ring (moving Heavy (3,5)→(6,5) so Portal Out sits at (3,5)).
    const buildPulseRingWithClamps = (
      col5Residue: 0 | 1 | 2,
      col6Residue: 0 | 1 | 2,
      opts: { oddRing?: boolean; boostRing?: boolean; dumpTurn?: number } = {},
    ): Record<number, Act> => {
      // Heavy at (x,5): Clamp at (x,4) fires ≡1 (4,7,10,13…); (x,3) fires ≡2 (5,8,11,14…); (x,2) fires ≡0 (6,9,12,15…).
      const clampPieces = (x: number, res: 0 | 1 | 2): Placement[] =>
        res === 1
          ? [at("aegis_clamp", x, 4)]
          : res === 2
            ? [at("straight_pipe", x, 4), at("aegis_clamp", x, 3)]
            : [at("straight_pipe", x, 4), at("straight_pipe", x, 3), at("aegis_clamp", x, 2)];

      const queue: Placement[] = [
        at("portal_in", 2, 3),
        at("portal_out", 3, 5),
        ...clampPieces(5, col5Residue),
        ...clampPieces(6, col6Residue),
        ...(opts.oddRing
          ? [at("straight_pipe", 3, 3), at("rail_cannon", 3, 2), at("straight_pipe", 1, 3), at("boost_cannon", 1, 2)]
          : opts.boostRing
            ? [at("boost_cannon", 3, 3), at("boost_cannon", 1, 3)]
            : [at("boost_cannon", 1, 3), at("rail_cannon", 3, 3)]),
      ];

      let qi = 0;
      const drain = (s: CombatState): CombatState => {
        let st = s;
        while (qi < queue.length && st.player.mana >= PIECE_DEFS[queue[qi].defId].cost) {
          st = place(st, queue[qi++]!);
        }
        return st;
      };

      const actions: Record<number, Act> = {
        1: (s) => place(moveAt(s, 3, 5, 6, 5, 0), at("resonator", 2, 4)),
        2: drain,
        3: drain,
        4: drain,
        5: drain,
        6: drain,
      };
      if (opts.dumpTurn) {
        const dt = opts.dumpTurn;
        actions[dt] = (s) => place(removeAt(s, 2, 3), at("rail_cannon", 2, 3));
      }
      return actions;
    };

    // 1. Astra's exact Turn-4 static trace: (col5 ≡ 1, col6 ≡ 0) + dumps.
    for (const dumpTurn of [0, 16, 18, 20, 22]) {
      const r = play([], { actions: buildPulseRingWithClamps(1, 0, { dumpTurn }) });
      expect(r.final.outcome, `astraExact dump T${dumpTurn}`).toBe("defeat");
      expect(r.ticks).toBeLessThanOrEqual(20);
      expect(dealt(r)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
    }

    // 2. Exhaustive sweep of ALL 6 unordered static Heavy-Clamp residue pairs {0,1,2} × {0,1,2} + Portal dumps!
    const pairs: Array<[0 | 1 | 2, 0 | 1 | 2]> = [
      [2, 2], // double ≡2 Clamps (100% Phase 2 Strike immunity!)
      [1, 2], // Phase 1 (4,10) + Phase 2 (≡2)
      [0, 2], // Phase 1 (6,12) + Phase 2 (≡2)
      [0, 1],
      [0, 0],
      [1, 1],
    ];
    for (const [r5, r6] of pairs) {
      for (const dumpTurn of [0, 18, 20, 22]) {
        const r = play([], { actions: buildPulseRingWithClamps(r5, r6, { dumpTurn }) });
        expect(r.final.outcome, `static pair (${r5},${r6}) dump T${dumpTurn}`).toBe("defeat");
        expect(r.ticks).toBeLessThanOrEqual(23);
        expect(dealt(r)).toBeLessThanOrEqual(116);
      }
    }

    // 3. Double-≡2 Clamps with odd-parity Ring or Boost-Cannon Ring output.
    for (const variant of [{ oddRing: true }, { boostRing: true }] as const) {
      const r = play([], { actions: buildPulseRingWithClamps(2, 2, variant) });
      expect(r.final.outcome, JSON.stringify(variant)).toBe("defeat");
      expect(r.ticks).toBeLessThanOrEqual(22);
      expect(dealt(r)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
    }
  });

  it("Combiner-free gap-dodging Resonator Mainspring Rings (with/without side Boost Cannon, Boosted output, Portal→Cannon dumps, or Capacitor merge) all lose", () => {
    // 1. Static gap-dodging Period-3 Resonator Ring on ≡1 (ignores Phase 3 ≡0 Shutter) + dumps T16..24.
    const gapRingP3: Placement[] = [
      tile("straight_pipe", 1, 4, ["S"], ["N"]),
      tile("aegis_clamp", 1, 3, ["S"], []),
      tile("elbow_pipe", 2, 5, ["E"], ["N"]),
      tile("aegis_clamp", 2, 4, ["S"], []),
      tile("straight_pipe", 5, 4, ["S"], ["N"]),
      tile("straight_pipe", 5, 3, ["S"], ["N"]),
      at("resonator", 4, 2),
      tile("straight_pipe", 4, 1, ["S"], ["N"]),
      tile("portal_in", 4, 0, ["S"], []),
      tile("portal_out", 3, 3, [], ["N"]),
      tile("rail_cannon", 3, 1, ["S"], []),
      tile("rail_cannon", 5, 1, ["S"], []),
    ];
    for (const dumpTurn of [0, 16, 18, 21, 24]) {
      const r = play(gapRingP3, {
        actions: {
          1: rotateHeavyCWest,
          ...(dumpTurn > 0 ? { [dumpTurn]: (s) => place(removeAt(s, 4, 0), tile("rail_cannon", 4, 0, ["S"], [])) } : {}),
        },
      });
      expect(r.final.outcome, `gapRingP3 dump T${dumpTurn}`).toBe("defeat");
      expect(r.ticks).toBe(22);
      expect(dealt(r)).toBeLessThanOrEqual(56);
    }

    // 2. Gap-dodging Period-3 Ring + side Heavy Boost Cannon + dumps T16..24.
    const gapRingSideBoost: Placement[] = [
      tile("straight_pipe", 3, 4, ["S"], ["N"]),
      tile("portal_out", 5, 4, [], ["N"]),
      at("resonator", 4, 3),
      tile("straight_pipe", 4, 2, ["S"], ["N"]),
      tile("portal_in", 4, 1, ["S"], []),
      tile("aegis_clamp", 3, 2, ["S"], []),
      tile("rail_cannon", 5, 2, ["S"], []),
      tile("straight_pipe", 1, 4, ["S"], ["N"]),
      tile("aegis_clamp", 1, 3, ["S"], []),
      tile("elbow_pipe", 6, 5, ["W"], ["N"]),
      at("boost_cannon", 6, 4),
    ];
    for (const dumpTurn of [0, 16, 18, 21, 24]) {
      const r = play(gapRingSideBoost, {
        actions: {
          1: rotateHeavyEEast,
          ...(dumpTurn > 0 ? { [dumpTurn]: (s) => place(removeAt(s, 4, 1), tile("rail_cannon", 4, 1, ["S"], [])) } : {}),
        },
      });
      expect(r.final.outcome, `gapRingSideBoost dump T${dumpTurn}`).toBe("defeat");
      expect(dealt(r)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
    }

    // 3. Fastest Boosted gap-dodging Ring + side Heavy Boost Cannon + dumps T16..24.
    const fastestGapRing: Placement[] = [
      at("resonator", 4, 4),
      tile("straight_pipe", 4, 3, ["S"], ["N"]),
      tile("portal_in", 4, 2, ["S"], []),
      tile("portal_out", 5, 5, [], ["N"]),
      tile("straight_pipe", 3, 3, ["S"], ["N"]),
      tile("aegis_clamp", 3, 2, ["S"], []),
      at("boost_cannon", 5, 3),
      tile("straight_pipe", 1, 4, ["S"], ["N"]),
      tile("aegis_clamp", 1, 3, ["S"], []),
      at("boost_cannon", 6, 4),
    ];
    for (const dumpTurn of [0, 16, 18, 21, 24]) {
      const r = play(fastestGapRing, {
        actions: {
          1: moveHeavyETo65,
          ...(dumpTurn > 0 ? { [dumpTurn]: (s) => place(removeAt(s, 4, 2), tile("rail_cannon", 4, 2, ["S"], [])) } : {}),
        },
      });
      expect(r.final.outcome, `fastestGapRing dump T${dumpTurn}`).toBe("defeat");
      expect(dealt(r)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
    }

    // 4. Capacitor-merged +6/lap Period-3 Rings (both Shutter-hitting and Gap-hitting) + dumps T18..22.
    const capMergedRing: Placement[] = [
      tile("straight_pipe", 1, 4, ["S"], ["N"]),
      tile("aegis_clamp", 1, 3, ["S"], []),
      tile("elbow_pipe", 3, 4, ["S"], ["E"]),
      tile("elbow_pipe", 4, 4, ["W"], ["N"]),
      tile("straight_pipe", 5, 4, ["S"], ["N"]),
      tile("elbow_pipe", 5, 3, ["S"], ["W"]),
      tile("capacitor", 4, 3, ["S", "E"], ["N"]),
      at("resonator", 3, 2),
      tile("straight_pipe", 3, 1, ["S"], ["N"]),
      tile("portal_in", 3, 0, ["S"], []),
      tile("portal_out", 2, 3, [], ["N"]),
      tile("rail_cannon", 2, 1, ["S"], []),
      tile("rail_cannon", 4, 1, ["S"], []),
    ];
    const capMergedGapRing: Placement[] = [
      ...capMergedRing.slice(0, 11),
      at("boost_cannon", 2, 1),
      at("boost_cannon", 4, 1),
    ];
    for (const [label, machine] of [
      ["capMergedRing", capMergedRing],
      ["capMergedGapRing", capMergedGapRing],
    ] as const) {
      for (const dumpTurn of [0, 18, 20, 22]) {
        const r = play([...machine], {
          ...(dumpTurn > 0 ? { actions: { [dumpTurn]: (s) => place(removeAt(s, 3, 0), tile("rail_cannon", 3, 0, ["S"], [])) } } : {}),
        });
        expect(r.final.outcome, `${label} dump T${dumpTurn}`).toBe("defeat");
        expect(dealt(r)).toBeLessThan(THE_CLOCKMAKER.enemyMaxHp);
      }
    }
  });

  it("Phase-1-only static builds (never adapting to Tempo + Overflow) lose cleanly", () => {
    const staticA = play([
      tile("straight_pipe", 1, 4, ["S"], ["N"]),
      tile("aegis_clamp", 1, 3, ["S"], []),
      at("boost_cannon", 3, 4),
      at("boost_cannon", 5, 4),
    ]);
    expect(staticA.final.outcome).toBe("defeat");
    expect(staticA.ticks).toBeLessThan(24);
    expect(staticA.final.enemy.hp).toBeGreaterThan(0);

    const staticB = play(LINE1_LITERAL_HINT3);
    expect(staticB.final.outcome).toBe("defeat");
    expect(staticB.final.enemy.hp).toBeGreaterThan(0);
  });

  it("adapting to Phase 2 without mitigating Phase 3 Overflow loses to the Overflow return", () => {
    const noOvfResponse = play(LINE3_BASE, {
      actions: {
        12: line3PulseToCannon,
        13: line3DodgeLeft,
        14: line3DodgeRight,
      },
    });
    expect(noOvfResponse.final.outcome).toBe("defeat");
    expect(noOvfResponse.ticks).toBe(22);
    expect(noOvfResponse.final.enemy.hp).toBeGreaterThan(0);
    expect(noOvfResponse.rivalHits.at(-1)).toMatchObject({ tick: 22, x: 2, y: 5, raw: 6 });
  });
});

// ---------------------------------------------------------------------------
// 4. Three distinct verified winning archetypes (35–50 ticks) + literal Hint 3 replay
// ---------------------------------------------------------------------------

describe("The Clockmaker — three winning archetypes (with build orders & 1-turn hesitations)", () => {
  it("Line 1 (literal Hint 3 replay) — Tuning Fork Volley ('Meet the Wall'): starves Overflow to 0, wins tick 35", () => {
    // Exact literal Hint 3 placement order!
    const literalHint3 = play(LINE1_LITERAL_HINT3, { actions: { 13: line1TempoRetune } });
    expect(literalHint3.final.outcome).toBe("victory");
    expect(literalHint3.ticks).toBe(35);
    expect(literalHint3.final.player.hp).toBe(2);
    expect(literalHint3.edits).toBe(1);
    expect(literalHint3.playerClashes).toBe(0);
    expect(literalHint3.rivalClashes).toBe(0);
    expect(literalHint3.overflowProduces).toEqual([]);
    for (const t of [18, 21, 24, 27, 30, 33]) {
      const shutterHits = literalHint3.playerShots.filter((s) => s.tick === t && s.x >= 4 && s.x <= 5);
      expect(shutterHits.map((h) => h.raw).sort((a, b) => a - b)).toEqual([3, 6]);
    }

    // Fork-first natural build order.
    const forkFirst = play(LINE1_FORK_FIRST, { actions: { 13: line1TempoRetune } });
    expect(forkFirst.final.outcome).toBe("victory");
    expect(forkFirst.ticks).toBe(35);
    expect(forkFirst.final.player.hp).toBe(2);
    expect(forkFirst.overflowProduces).toEqual([]);

    // 1-turn hesitation (starts placing on turn 2).
    const delayed = play(LINE1_LITERAL_HINT3, { startTurn: 2, actions: { 13: line1TempoRetune } });
    expect(delayed.final.outcome).toBe("victory");
    expect(delayed.ticks).toBe(35);
    expect(delayed.final.player.hp).toBe(2);
    expect(delayed.overflowProduces).toEqual([]);
  });

  it("Line 2 — Resonator Mainspring Ring + Defense: climbing period-3 ring starves Overflow, wins tick 36", () => {
    const defFirst = play([...LINE2_DEFENSE, ...LINE2_RING], { actions: { 1: rotateHeavyCWest } });
    expect(defFirst.final.outcome).toBe("victory");
    expect(defFirst.ticks).toBe(36);
    expect(defFirst.final.player.hp).toBe(2);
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
    expect(delayed.final.player.hp).toBe(2);
    expect(delayed.overflowProduces).toEqual([]);
  });

  it("Line 3 — Live Re-Phase (Read → Dodge → Stop Dodging): retunes for Tempo & Overflow, wins tick 50", () => {
    const adaptive = play(LINE3_BASE, {
      actions: {
        12: line3PulseToCannon,
        13: line3DodgeLeft,
        14: line3DodgeRight,
        17: line3StopDodgingRight,
      },
    });
    expect(adaptive.final.outcome).toBe("victory");
    expect(adaptive.ticks).toBe(50);
    expect(adaptive.final.player.hp).toBe(3);
    expect(adaptive.playerClashes).toBe(0);
    expect(adaptive.rivalClashes).toBe(0);
    expect(adaptive.overflowProduces.map((o) => `${o.tick}:${o.value}`)).toEqual([
      "21:1",
      "27:1",
      "33:1",
      "39:1",
      "45:1",
    ]);
    // Zero Phase 2 Strike damage from tick 14 onward!
    expect(adaptive.rivalHits.filter((h) => h.x === 3 && h.tick >= 14 && h.hpLoss > 0)).toEqual([]);

    // Turn 11 flex timing for Pulse→Cannon swap.
    const flex = play(LINE3_BASE, {
      actions: {
        11: line3PulseToCannon,
        13: line3DodgeLeft,
        14: line3DodgeRight,
        17: line3StopDodgingRight,
      },
    });
    expect(flex.final.outcome).toBe("victory");
    expect(flex.ticks).toBe(50);
    expect(flex.final.player.hp).toBe(3);

    // 1-turn hesitation (starts placing on turn 2).
    const delayed = play(LINE3_BASE, {
      startTurn: 2,
      actions: {
        12: line3PulseToCannon,
        13: line3DodgeLeft,
        14: line3DodgeRight,
        17: line3StopDodgingRight,
      },
    });
    expect(delayed.final.outcome).toBe("victory");
    expect(delayed.ticks).toBe(50);
    expect(delayed.final.player.hp).toBe(3);
  });
});
