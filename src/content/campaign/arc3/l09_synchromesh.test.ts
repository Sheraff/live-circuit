import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece } from "../../../engine/actions";
import { DIRECTIONS, transformPorts } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { SYNCHROMESH, SYNCHROMESH_SHIFT_TURN } from "./l09_synchromesh";

const HORIZON = 50;

// ---------------------------------------------------------------------------
// Placement vocabulary
// ---------------------------------------------------------------------------

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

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
const multi = (defId: string, x: number, y: number, rotation: Rotation = 0, flipped = false): Placement => ({
  defId,
  x,
  y,
  rotation,
  flipped,
});

// ---------------------------------------------------------------------------
// Simulation harness
// ---------------------------------------------------------------------------

type Act = (s: CombatState) => CombatState;

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function pieceAt(state: CombatState, x: number, y: number) {
  const found = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!found) throw new Error(`No piece at (${x},${y}) on turn ${state.turn}`);
  return found;
}

function removeAt(x: number, y: number): Act {
  return (state) => {
    const res = removePiece(state, PIECE_DEFS, pieceAt(state, x, y).instanceId);
    if (!res.ok) throw new Error(`Cannot remove (${x},${y}) on turn ${state.turn}: ${res.reason}`);
    return res.state;
  };
}

function swapAt(x: number, y: number, next: Placement): Act {
  return (state) => place(removeAt(x, y)(state), next);
}

function moveFromTo(fx: number, fy: number, tx: number, ty: number, rot: Rotation = 0, flipped = false): Act {
  return (state) => {
    const res = movePiece(state, PIECE_DEFS, pieceAt(state, fx, fy).instanceId, tx, ty, rot, flipped);
    if (!res.ok) throw new Error(`Cannot move (${fx},${fy}) → (${tx},${ty}) on turn ${state.turn}: ${res.reason}`);
    return res.state;
  };
}

interface Shot {
  tick: number;
  x: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  builtOnTurn: number;
  playerShots: Shot[];
  rivalHits: Shot[];
  playerShields: Array<{ tick: number; value: number; x: number; y: number }>;
  rivalShields: Array<{ tick: number; value: number; x: number; y: number }>;
  clashes: Array<{ tick: number; side: "player" | "enemy"; x: number; y: number }>;
  spills: Array<{ tick: number; side: "player" | "enemy"; x: number; y: number; reason: string }>;
  events: TickEvent[][];
}

function recordEvents(log: RunLog, tick: number, events: TickEvent[]): void {
  log.events.push(events);
  for (const e of events) {
    if (e.type === "damage") {
      const shot = { tick, x: e.x, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
      (e.sourceSide === "player" ? log.playerShots : log.rivalHits).push(shot);
    } else if (e.type === "shield") {
      (e.side === "player" ? log.playerShields : log.rivalShields).push({ tick, value: e.value, x: e.x, y: e.y });
    } else if (e.type === "orb_clash") {
      log.clashes.push({ tick, side: e.side, x: e.x, y: e.y });
    } else if (e.type === "orb_spill") {
      log.spills.push({ tick, side: e.side, x: e.fromX, y: e.fromY, reason: e.reason });
    }
  }
}

function play(
  machine: Placement[],
  opts: { actions?: Record<number, Act>; encounter?: EncounterDefinition; horizon?: number } = {},
): RunLog {
  const encounter = opts.encounter ?? SYNCHROMESH;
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
    clashes: [],
    spills: [],
    events: [],
  };
  while (state.outcome === "ongoing" && log.ticks < (opts.horizon ?? HORIZON)) {
    const act = opts.actions?.[state.turn];
    if (act) state = act(state);
    while (queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
      state = place(state, queue.shift()!);
      if (queue.length === 0) log.builtOnTurn = state.turn;
    }
    const r = stepTick(state, PIECE_DEFS, encounter);
    recordEvents(log, ++log.ticks, r.events);
    state = r.nextState;
  }
  log.final = state;
  return log;
}

function playScriptedTurns(
  byTurn: Record<number, Placement[]>,
  opts: { actions?: Record<number, Act>; encounter?: EncounterDefinition; horizon?: number } = {},
): RunLog {
  const encounter = opts.encounter ?? SYNCHROMESH;
  let state = createCombatState(encounter, PIECE_DEFS);
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerShots: [],
    rivalHits: [],
    playerShields: [],
    rivalShields: [],
    clashes: [],
    spills: [],
    events: [],
  };
  while (state.outcome === "ongoing" && log.ticks < (opts.horizon ?? HORIZON)) {
    const act = opts.actions?.[state.turn];
    if (act) state = act(state);
    for (const p of byTurn[state.turn] ?? []) {
      state = place(state, p);
      log.builtOnTurn = state.turn;
    }
    const r = stepTick(state, PIECE_DEFS, encounter);
    recordEvents(log, ++log.ticks, r.events);
    state = r.nextState;
  }
  log.final = state;
  return log;
}

function playerShieldOnTick(log: RunLog, tick: number): number {
  return log.playerShields.filter((s) => s.tick === tick).reduce((sum, s) => sum + s.value, 0);
}

function rivalRawDamageOnTick(log: RunLog, tick: number): number {
  return log.rivalHits.filter((h) => h.tick === tick).reduce((sum, h) => sum + h.raw, 0);
}

// ---------------------------------------------------------------------------
// 1. Metadata, Bin hygiene, and honest rivalTwin hardware
// ---------------------------------------------------------------------------

describe("Arc 3 · L9 — Synchromesh: metadata & legality", () => {
  it("matches campaign metadata, unlocked starter cores, and strict zero-booster Arc 3 Bin rules", () => {
    expect(SYNCHROMESH.id).toBe("arc3-09-synchromesh");
    expect(SYNCHROMESH.name).toBe("Synchromesh");
    expect(SYNCHROMESH.subtitle.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(SYNCHROMESH.subtitle.split(/\s+/).length).toBeLessThanOrEqual(4);
    expect(SYNCHROMESH.difficulty).toBe(4);
    expect(SYNCHROMESH.arcId).toBe("arc-3");
    expect(SYNCHROMESH.levelIndex).toBe(9);
    expect(SYNCHROMESH.levelKind).toBe("mid");
    expect(SYNCHROMESH.boardWidth).toBe(6);
    expect(SYNCHROMESH.boardHeight).toBe(6);
    expect(SYNCHROMESH.hints?.length).toBe(3);

    expect(SYNCHROMESH.playerStarterPieces.length).toBe(4);
    for (const s of SYNCHROMESH.playerStarterPieces) {
      expect(s.locked).toBeFalsy();
    }

    // At most 1 portal_out, ZERO booster_coil, ZERO tuning_fork, ZERO Arc 2 engines, ZERO Cryo/Armor
    expect(SYNCHROMESH.playerTrayDefIds.filter((id) => id === "portal_out").length).toBe(1);
    const forbidden = new Set([
      "booster_coil",
      "boost_cannon",
      "boost_elbow",
      "tuning_fork",
      "cryo_rail",
      "armor_block",
      "shuttle_doubler",
      "pingpong_shuttle",
      "echo_frame",
      "momentum_straight",
      "momentum_elbow",
      "momentum_bar",
      "skim_pipe",
      "doubler",
      "overclock_arm",
      "harmonic_resonator",
      "flywheel_base",
      "mana_sink",
      "skim_dynamo",
      "retaliation_core",
      "overflow_core",
      "retaliation_elbow",
      "overflow_cannon",
      "rotary_core",
      "cap_elbow",
      "forge_junction",
    ]);
    for (const id of SYNCHROMESH.playerTrayDefIds) {
      expect(PIECE_DEFS[id]).toBeDefined();
      expect(forbidden.has(id), `Forbidden player piece "${id}"`).toBe(false);
    }

    for (const required of [
      "capacitor",
      "sync_gate",
      "resonator",
      "portal_in",
      "portal_out",
      "crossover_bridge",
      "fuse_cannon",
      "combiner",
    ]) {
      expect(SYNCHROMESH.playerTrayDefIds).toContain(required);
    }

    const enemyIds = new Set(ENEMY_PIECES.map((p) => p.id));
    const playerByName = new Map(PLAYER_PIECES.map((p) => [p.name, p]));
    const allRivalIds = [
      ...SYNCHROMESH.enemyInitialPieces.map((p) => p.defId),
      ...SYNCHROMESH.scriptedEvents.flatMap((e) => (e.action.type === "place_piece" ? [e.action.piece.defId] : [])),
    ];
    for (const defId of allRivalIds) {
      expect(enemyIds.has(defId)).toBe(true);
      expect(defId).not.toMatch(/cryo|spacer|armor/);
      const rivalDef = ENEMY_PIECES.find((p) => p.id === defId)!;
      const playerTwin = playerByName.get(rivalDef.name);
      expect(playerTwin, `${defId} ("${rivalDef.name}") must be a real rivalTwin of a player module`).toBeDefined();
      expect(rivalDef.shortLabel).toBe(playerTwin!.shortLabel);
      expect(rivalDef.cells.length).toBe(playerTwin!.cells.length);
    }
    expect(SYNCHROMESH.enemyInitialPieces.some((p) => p.defId === "enemy_tuning_fork")).toBe(true);
    expect(() => createCombatState(SYNCHROMESH, PIECE_DEFS)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// 2. Rival schedule: even-tick enemy_tuning_fork volleys, Turn 11 shift & ⛨ 16 Shutter
// ---------------------------------------------------------------------------

describe("Arc 3 · L9 — Synchromesh: rival machine", () => {
  it("fires honest even-tick three-column volleys (2|4|2 → 4|6|2 on Turn 11) behind a heavy Shutter (⛨ 16 even / ⛨ 28 odd) with zero spills/clashes", () => {
    const probe = play([], { encounter: { ...SYNCHROMESH, playerMaxHp: 999 }, horizon: 38 });

    expect(probe.clashes.filter((c) => c.side === "enemy")).toEqual([]);
    expect(probe.spills.filter((s) => s.side === "enemy")).toEqual([]);

    const syncTicks = probe.events
      .map((evs, idx) =>
        evs.some((e) => e.type === "sync_release" && e.side === "enemy" && e.instanceId === "a3l09-sm-tuning-fork")
          ? idx + 1
          : -1,
      )
      .filter((t) => t > 0);
    expect(syncTicks).toEqual([7, 11, 15, 19, 23, 27, 31, 35]);

    const volleys = new Map<number, Array<{ x: number; raw: number }>>();
    for (const h of probe.rivalHits) {
      const list = volleys.get(h.tick) ?? [];
      list.push({ x: h.x, raw: h.raw });
      volleys.set(h.tick, list);
    }
    const sortedVolleys = [...volleys.entries()].map(([t, arr]) => [
      t,
      arr.sort((a, b) => a.x - b.x).map((a) => a.raw),
    ]);
    expect(sortedVolleys).toEqual([
      [8, [2, 4, 2]],
      [12, [2, 4, 2]],
      [16, [4, 6, 2]],
      [20, [4, 6, 2]],
      [24, [4, 6, 2]],
      [28, [4, 6, 2]],
      [32, [4, 6, 2]],
      [36, [4, 6, 2]],
    ]);

    // Scripted shift fires cleanly on Turn 11 (after tick 10) and is forecast from Turn 8
    const shiftEvent = probe.events[SYNCHROMESH_SHIFT_TURN - 2].find((e) => e.type === "script_event");
    expect(shiftEvent).toBeDefined();
    if (shiftEvent?.type === "script_event") {
      expect(shiftEvent.turn).toBe(SYNCHROMESH_SHIFT_TURN);
      expect(shiftEvent.actions.length).toBe(2);
    }
    let s8 = createCombatState({ ...SYNCHROMESH, playerMaxHp: 999 }, PIECE_DEFS);
    for (let t = 1; t < 8; t++) s8 = stepTick(s8, PIECE_DEFS, SYNCHROMESH).nextState;
    const ahead = simulateAhead(s8, PIECE_DEFS, SYNCHROMESH, 4);
    expect(ahead.some((r) => r.events.some((e) => e.type === "script_event" && e.turn === SYNCHROMESH_SHIFT_TURN))).toBe(
      true,
    );

    // Heavy Shutter: ⛨ 16 on ALL even ticks (4, 6, 8…) AND ⛨ 16 on t ≡ 1 mod 4 (9, 13, 17…); ⛨ 0 open gap on t ≡ 3 mod 4 (7, 11, 15, 19…)
    const shieldsByTick = new Map<number, number>();
    for (const s of probe.rivalShields) {
      shieldsByTick.set(s.tick, (shieldsByTick.get(s.tick) ?? 0) + s.value);
    }
    for (let t = 4; t <= 38; t++) {
      const sh = shieldsByTick.get(t) ?? 0;
      if (t % 4 === 3) expect(sh, `tick ${t} should be open gap`).toBe(0);
      else if (t % 2 === 0) expect(sh, `tick ${t} should be ⛨16 even shutter`).toBe(16);
      else if (t >= 9) expect(sh, `tick ${t} should be ⛨16 odd shutter`).toBe(16);
    }
  });
});

// ---------------------------------------------------------------------------
// 3. Verified Defensive-Sync Winning Archetypes (ALL ≥ 24t, ALL face Turn 11 shift!)
// ---------------------------------------------------------------------------

describe("Arc 3 · L9 — Synchromesh: verified defensive-sync wins", () => {
  it("Archetype 1 (Hint 3 literal replay + natural build orders): 3-Core Banked Capacitor (⛨ 12) + Portal-Resonator ring wins on tick 31 at full HP", () => {
    // Literal Hint 3 turn-by-turn script (ZERO core moves!):
    const hint3 = playScriptedTurns({
      1: [tile("elbow_pipe", 0, 3, "S", "E"), tile("straight_pipe", 1, 4, "S", "N"), pose("combiner", 1, 3, ["S", "W"], ["N"])],
      2: [tile("straight_pipe", 2, 3, "S", "N"), tile("elbow_pipe", 2, 2, "S", "W"), pose("capacitor", 1, 2, ["S", "E"], ["N"])],
      3: [sink("aegis_clamp", 1, 1, "S"), tile("straight_pipe", 5, 4, "S", "N")],
      4: [multi("resonator", 4, 3, 0), sink("portal_in", 4, 2, "S")],
      5: [pose("portal_out", 3, 4, [], ["N"]), sink("rail_cannon", 3, 2, "S"), sink("rail_cannon", 5, 2, "S")],
    });
    expect(hint3.final.outcome).toBe("victory");
    expect(hint3.ticks).toBe(31);
    expect(hint3.final.player.hp).toBe(2);
    expect(hint3.clashes).toEqual([]);
    expect(rivalRawDamageOnTick(hint3, 16)).toBe(12);
    expect(rivalRawDamageOnTick(hint3, 28)).toBe(12);
    for (const t of [8, 12, 16, 20, 24, 28]) {
      expect(playerShieldOnTick(hint3, t)).toBe(12);
    }

    // Natural build order A: defense-first queued greedily at 5 mana/turn
    const defenseFirst = play([
      tile("elbow_pipe", 0, 3, "S", "E"),
      tile("straight_pipe", 1, 4, "S", "N"),
      pose("combiner", 1, 3, ["S", "W"], ["N"]),
      tile("straight_pipe", 2, 3, "S", "N"),
      tile("elbow_pipe", 2, 2, "S", "W"),
      pose("capacitor", 1, 2, ["S", "E"], ["N"]),
      sink("aegis_clamp", 1, 1, "S"),
      tile("straight_pipe", 5, 4, "S", "N"),
      multi("resonator", 4, 3, 0),
      sink("portal_in", 4, 2, "S"),
      pose("portal_out", 3, 4, [], ["N"]),
      sink("rail_cannon", 3, 2, "S"),
      sink("rail_cannon", 5, 2, "S"),
    ]);
    expect(defenseFirst.final.outcome).toBe("victory");
    expect(defenseFirst.ticks).toBeGreaterThanOrEqual(24);
    expect(defenseFirst.ticks).toBeLessThanOrEqual(36);
    expect(defenseFirst.final.player.hp).toBe(2);

    // Natural build order B: offense-first queued greedily at 5 mana/turn
    const offenseFirst = play([
      tile("straight_pipe", 5, 4, "S", "N"),
      multi("resonator", 4, 3, 0),
      sink("portal_in", 4, 2, "S"),
      pose("portal_out", 3, 4, [], ["N"]),
      sink("rail_cannon", 3, 2, "S"),
      sink("rail_cannon", 5, 2, "S"),
      tile("elbow_pipe", 0, 3, "S", "E"),
      tile("straight_pipe", 1, 4, "S", "N"),
      pose("combiner", 1, 3, ["S", "W"], ["N"]),
      tile("straight_pipe", 2, 3, "S", "N"),
      tile("elbow_pipe", 2, 2, "S", "W"),
      pose("capacitor", 1, 2, ["S", "E"], ["N"]),
      sink("aegis_clamp", 1, 1, "S"),
    ]);
    expect(offenseFirst.final.outcome).toBe("victory");
    expect(offenseFirst.ticks).toBeGreaterThanOrEqual(24);
    expect(offenseFirst.ticks).toBeLessThanOrEqual(36);
    expect(offenseFirst.final.player.hp).toBe(2);
  });

  it("Archetype 2 (Synced-Clamp Wall): Sync Gate → 2 Capacitors → 2 Clamps (⛨ 12) + Portal-Resonator ring wins on tick 31 at full HP", () => {
    // Rotate Core C (2,4) West into Combiner (1,4) with Core B (1,5) [4 on 3,5,7…] → Sync Gate (1,3) [4 on 4,6,8…]
    // Core A (0,4) → Sync Gate (0,3) [2 on 3,5,7… waits ⏳ 1 tick!]
    // Sync Gate (0,3)-(1,3) releases on 5,7,9… → Caps (0,2),(1,2) [5→7 release] → Clamps (0,1),(1,1) = 4+8 = ⛨ 12 on 8,12,16,20,24,28!
    const log = playScriptedTurns(
      {
        1: [pose("combiner", 1, 4, ["S", "E"], ["N"]), multi("sync_gate", 0, 3, 0)],
        2: [pose("capacitor", 0, 2, ["S", "W"], ["N"]), pose("capacitor", 1, 2, ["S", "W"], ["N"])],
        3: [sink("aegis_clamp", 0, 1, "S"), sink("aegis_clamp", 1, 1, "S"), tile("straight_pipe", 5, 4, "S", "N")],
        4: [multi("resonator", 4, 3, 0), sink("portal_in", 4, 2, "S")],
        5: [pose("portal_out", 3, 4, [], ["N"]), sink("rail_cannon", 3, 2, "S"), sink("rail_cannon", 5, 2, "S")],
      },
      { actions: { 1: moveFromTo(2, 4, 2, 4, 3) } },
    );
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(31);
    expect(log.final.player.hp).toBe(2);
    expect(log.clashes).toEqual([]);
    expect(rivalRawDamageOnTick(log, 16)).toBe(12);
    expect(rivalRawDamageOnTick(log, 28)).toBe(12);
    for (const t of [8, 12, 16, 20, 24, 28]) {
      expect(playerShieldOnTick(log, t)).toBe(12);
    }
  });

  it("Archetype 3 (Resonator + 2 Capacitors Wall): 2 cores ring ⛨ 12 while right wing warps into 2-core Combiner → Fuse Cannon (12/gap) — wins tick 43 at full HP", () => {
    // Core A (0,4) + Core C (2,4) → Resonator (1,3) [ZERO moves on A & C!]:
    //   Core (1,3) rings 4 on 3,5,7… → Cap (1,2) [4,6 → releases 8 on 6,10…] → Pipe (1,1) → Clamp (1,0) [⛨ 8 on 8,12,16…]
    //   Left wing (0,3) passes 2 on 3,5,7… → Cap (0,2) [4,6 → releases 4 on 6,10…] → Pipe (0,1) → Clamp (0,0) [⛨ 4 on 8,12,16…]
    //   Total shield = ⛨ 12 on EVERY volley (8, 12, 16, 20, 24, 28, 32)!
    // Offense (12/gap!):
    //   Core B moved to (4,4) rot 1 (E) + Core D (5,5) → Combiner (5,4) [4 on 3,5,7…] → Fuse Cannon (5,3) S [4 on 4,6,8…]
    //   Right wing (2,3) → Portal In (2,2) [2 on 4,6,8…] → Portal Out (3,3) E → Pipe (4,3) W→E → Fuse Cannon (5,3) W [2 on 6,8,10…]
    //   Fuse Cannon (5,3) fires 10 on tick 7, then 12 on 11, 15, 19, 23, 27, 31, 35, 39, 43 = 118 dmg → Victory tick 43 at 2/2 HP!
    const log = playScriptedTurns(
      {
        1: [pose("combiner", 5, 4, ["S", "W"], ["N"]), sink("portal_in", 2, 2, "S"), pose("portal_out", 3, 3, [], ["E"])],
        2: [multi("fuse_cannon", 5, 3, 0), tile("straight_pipe", 4, 3, "W", "E")],
        3: [multi("resonator", 1, 3, 0)],
        4: [pose("capacitor", 1, 2, ["S", "W"], ["N"]), pose("capacitor", 0, 2, ["S", "W"], ["N"])],
        5: [tile("straight_pipe", 1, 1, "S", "N"), sink("aegis_clamp", 1, 0, "S"), tile("straight_pipe", 0, 1, "S", "N")],
        6: [sink("aegis_clamp", 0, 0, "S")],
      },
      { actions: { 1: moveFromTo(1, 5, 4, 4, 1) } },
    );
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBe(43);
    expect(log.final.player.hp).toBe(2);
    expect(log.clashes).toEqual([]);
    expect(rivalRawDamageOnTick(log, 16)).toBe(12);
    for (const t of [8, 12, 16, 20, 24, 28, 32]) {
      expect(playerShieldOnTick(log, t)).toBe(12);
    }
  });

  it("Archetype 4 (Portal Funnel → Capacitor): 3 cores funneled via Alternator + 2× Portal In → Portal Out → Cap (⛨ 12) + Resonator-Fuse offense wins at full HP", () => {
    // Left (x=0..2): Core B (1,5) + Core C (2,4) rot 3 → Combiner (1,4) → Alternator (1,3) flipped [N→Portal In #1 (1,2) odd, W→Cap (0,3) E]
    // Core A moved to (2,3) N → Pipe (2,2) → Portal In #2 (2,1) even → Portal Out (0,4) → Cap (0,3) S → Clamp (0,2) = ⛨ 12 on 8,12,16,20…
    // Right (x=4..5): Core D (5,5) → Resonator (4,4) → Fuse Cannon (5,3) + Cap (4,3) → Rail Cannon (4,2) = 8/gap!
    const log = playScriptedTurns(
      {
        1: [pose("combiner", 1, 4, ["S", "E"], ["N"]), tile("straight_pipe", 2, 2, "S", "N")],
        2: [
          { defId: "alternator_gate", x: 1, y: 3, rotation: 0, flipped: true },
          sink("portal_in", 1, 2, "S"),
          sink("portal_in", 2, 1, "S"),
          pose("portal_out", 0, 4, [], ["N"]),
        ],
        3: [pose("capacitor", 0, 3, ["S", "E"], ["N"]), sink("aegis_clamp", 0, 2, "S")],
        4: [multi("resonator", 4, 4, 0)],
        7: [multi("fuse_cannon", 5, 3, 0), pose("capacitor", 4, 3, ["S", "W"], ["N"])],
        8: [sink("rail_cannon", 4, 2, "S")],
      },
      {
        actions: {
          1: (s) => moveFromTo(2, 4, 2, 4, 3)(moveFromTo(0, 4, 2, 3)(s)),
        },
        horizon: 70,
      },
    );
    expect(log.final.outcome).toBe("victory");
    expect(log.final.player.hp).toBe(2);
    expect(log.clashes).toEqual([]);
    expect(rivalRawDamageOnTick(log, 16)).toBe(12);
    for (const t of [8, 12, 16, 20, 24, 28, 32]) {
      expect(playerShieldOnTick(log, t)).toBe(12);
    }
  });

  it("Archetype 5 (Adaptive 2-piece Turn 12 response): unadapted ⛨ 8 Banked Cap dies on tick 16; adding Cap+Clamp on Turn 12 wins tick 31 at full HP!", () => {
    // Phase 1 defense: 2-Core Banked Cap (Core A (0,4) + Core B (1,5) → Cap (1,3) → Pipe (1,2) → Clamp (1,1) = ⛨ 8 on 8,12,16,20…)
    // Offense: Core D (5,5) → Portal-Resonator ring
    const base: Placement[] = [
      tile("elbow_pipe", 0, 3, "S", "E"),
      tile("straight_pipe", 1, 4, "S", "N"),
      pose("capacitor", 1, 3, ["S", "W"], ["N"]),
      tile("straight_pipe", 1, 2, "S", "N"),
      sink("aegis_clamp", 1, 1, "S"),
      tile("straight_pipe", 5, 4, "S", "N"),
      multi("resonator", 4, 3, 0),
      sink("portal_in", 4, 2, "S"),
      pose("portal_out", 3, 4, [], ["N"]),
      sink("rail_cannon", 3, 2, "S"),
      sink("rail_cannon", 5, 2, "S"),
    ];

    const unadapted = play(base);
    expect(unadapted.final.outcome).toBe("defeat");
    expect(unadapted.ticks).toBe(16);
    expect(playerShieldOnTick(unadapted, 8)).toBe(8);
    expect(playerShieldOnTick(unadapted, 12)).toBe(8);

    // Turn 12 shift response (4 mana in one turn!): drop Capacitor (2,3) + Clamp (2,2) above Core C (2,4)
    // Catches Core C's tick-12 orb on tick 13, tick-14 orb on tick 15 → releases +⛨ 4 on tick 15 → ⛨ 8 + ⛨ 4 = ⛨ 12 from tick 16!
    const adapted = play(base, {
      actions: {
        [SYNCHROMESH_SHIFT_TURN + 1]: (s) =>
          place(place(s, pose("capacitor", 2, 3, ["S", "W"], ["N"])), sink("aegis_clamp", 2, 2, "S")),
      },
    });
    expect(adapted.final.outcome).toBe("victory");
    expect(adapted.ticks).toBe(31);
    expect(adapted.final.player.hp).toBe(2);
    expect(adapted.clashes).toEqual([]);
    expect(playerShieldOnTick(adapted, 16)).toBe(12);
    expect(playerShieldOnTick(adapted, 28)).toBe(12);
  });
});

// ---------------------------------------------------------------------------
// 4. Astra Bypass Regression Checks & Mandatory Defensive Sync Anti-Cheese
// ---------------------------------------------------------------------------

describe("Arc 3 · L9 — Synchromesh: Astra bypass regressions & anti-cheese", () => {
  it("Regression — Astra Bypass 1 (ring-dump Clamp↔Cannon swap pre-shift kill) is blocked: cannot skip Turn 11 shift, and odd-ring dies on tick 8", () => {
    // 1a. Original booster-based Bypass 1 is impossible (zero booster_coils in Bin)
    expect(SYNCHROMESH.playerTrayDefIds).not.toContain("booster_coil");

    // 1b. Zero-booster 1-core EVEN-tick ring-as-shield only raises ⛨ 4 on tick 8 → instant defeat on tick 8 (8 - 4 = 4 lethal)!
    const swap1Core = playScriptedTurns({
      1: [tile("elbow_pipe", 0, 3, "S", "E"), tile("straight_pipe", 1, 4, "S", "N"), multi("fuse_cannon", 1, 3, 0)],
      2: [multi("resonator", 4, 4, 0), sink("portal_in", 4, 3, "S")],
      3: [pose("portal_out", 3, 5, [], ["N"]), sink("aegis_clamp", 3, 3, "S"), sink("rail_cannon", 5, 3, "S")],
    });
    expect(swap1Core.final.outcome).toBe("defeat");
    expect(swap1Core.ticks).toBe(8);

    // 1c. 2-core Combiner → ring-as-shield at d=1 shifts ring to ODD ticks → misses even tick 8!
    const swap2CoreToggled = playScriptedTurns(
      {
        1: [tile("elbow_pipe", 0, 3, "S", "E"), tile("straight_pipe", 1, 4, "S", "N"), pose("combiner", 5, 4, ["S", "W"], ["N"])],
        2: [multi("resonator", 4, 3, 0), sink("portal_in", 4, 2, "S")],
        3: [pose("portal_out", 3, 4, [], ["N"]), sink("aegis_clamp", 3, 2, "S")],
        4: [multi("fuse_cannon", 1, 3, 0)],
      },
      {
        actions: {
          1: moveFromTo(2, 4, 4, 4, 1),
          13: swapAt(3, 2, sink("rail_cannon", 3, 2, "S")),
          16: swapAt(3, 2, sink("aegis_clamp", 3, 2, "S")),
          17: swapAt(3, 2, sink("rail_cannon", 3, 2, "S")),
          20: swapAt(3, 2, sink("aegis_clamp", 3, 2, "S")),
        },
      },
    );
    expect(swap2CoreToggled.final.outcome).toBe("defeat");
    expect(swap2CoreToggled.ticks).toBe(8);

    // 1d. ODD-tick ring-as-shield (trying to align ring with odd gaps) misses EVEN tick-8 volley → Defeat tick 8!
    const oddRingShield = playScriptedTurns({
      1: [tile("elbow_pipe", 0, 3, "S", "E"), tile("straight_pipe", 1, 4, "S", "N"), multi("fuse_cannon", 1, 3, 0)],
      2: [tile("straight_pipe", 5, 4, "S", "N"), multi("resonator", 4, 3, 0)],
      3: [sink("portal_in", 4, 2, "S"), pose("portal_out", 3, 4, [], ["N"]), sink("aegis_clamp", 3, 2, "S")],
      4: [sink("rail_cannon", 5, 2, "S")],
    });
    expect(oddRingShield.final.outcome).toBe("defeat");
    expect(oddRingShield.ticks).toBe(8);
    expect(playerShieldOnTick(oddRingShield, 8)).toBe(0);
  });

  it("Regression — Astra Bypass 2 (unbanked Combiner defense + Shutter-ignoring even-tick ring) MUST LOSE on tick 8", () => {
    // 2a. Zero-booster 3-core unbanked 2× Combiner → Clamp (⛨ 6, max possible unbanked!) + even-tick ring blasting ⛨ 16 Shutter
    const bypass2Even = playScriptedTurns(
      {
        1: [multi("resonator", 4, 4, 0), sink("portal_in", 4, 3, "S")],
        2: [pose("portal_out", 3, 5, [], ["N"]), sink("rail_cannon", 3, 3, "S")],
        3: [tile("elbow_pipe", 0, 3, "S", "E"), tile("straight_pipe", 1, 4, "S", "N"), pose("combiner", 1, 3, ["S", "W"], ["N"])],
        4: [tile("elbow_pipe", 2, 2, "S", "W"), tile("straight_pipe", 2, 3, "S", "N"), pose("combiner", 1, 2, ["S", "E"], ["N"])],
        5: [sink("aegis_clamp", 1, 1, "S"), sink("rail_cannon", 5, 3, "S")],
      },
    );
    expect(bypass2Even.final.outcome).toBe("defeat");
    expect(bypass2Even.ticks).toBe(8);
    expect(bypass2Even.final.enemy.hp).toBe(112); // 0 damage dealt through ⛨ 16 even Shutter!
    expect(playerShieldOnTick(bypass2Even, 8)).toBe(6);

    // 2b. Even if that 3-core unbanked ⛨ 6 clamp pairs with an ODD-tick gap-hitting Resonator ring, it STILL dies on tick 8!
    const bypass2Odd = playScriptedTurns({
      1: [tile("straight_pipe", 5, 4, "S", "N"), multi("resonator", 4, 3, 0)],
      2: [sink("portal_in", 4, 2, "S"), pose("portal_out", 3, 4, [], ["N"]), sink("rail_cannon", 3, 2, "S")],
      3: [tile("elbow_pipe", 0, 3, "S", "E"), tile("straight_pipe", 1, 4, "S", "N"), pose("combiner", 1, 3, ["S", "W"], ["N"])],
      4: [tile("straight_pipe", 2, 3, "S", "N"), tile("elbow_pipe", 2, 2, "S", "W"), pose("combiner", 1, 2, ["S", "E"], ["N"])],
      5: [sink("aegis_clamp", 1, 1, "S"), sink("rail_cannon", 5, 2, "S")],
    });
    expect(bypass2Odd.final.outcome).toBe("defeat");
    expect(bypass2Odd.ticks).toBe(8);
    expect(bypass2Odd.final.enemy.hp).toBeGreaterThanOrEqual(100);
  });

  it("Regression — Astra re-checks #2, #3 & #4 (partialCap8 dumps, Turn-14 ⛨ 10 pivot, and Turn-15 double-Combiner burst) MUST LOSE on tick 16", () => {
    const partialCap8Turns = {
      1: [pose("combiner", 5, 4, ["S", "W"], ["N"]), tile("elbow_pipe", 0, 3, "S", "E"), tile("straight_pipe", 1, 4, "S", "N")],
      2: [pose("capacitor", 1, 3, ["S", "W"], ["N"]), tile("straight_pipe", 1, 2, "S", "N"), sink("aegis_clamp", 1, 1, "S")],
      3: [multi("resonator", 4, 3, 0), sink("portal_in", 4, 2, "S")],
      4: [pose("portal_out", 3, 4, [], ["N"]), sink("rail_cannon", 3, 2, "S"), sink("rail_cannon", 5, 2, "S")],
    };

    // 1. Astra re-check #2: partialCap8 + Turn-19 (4,2) dump → dies on tick 16 (12 - 8 = 4 ≥ 2)!
    const partialCap8Turn19Dump = playScriptedTurns(partialCap8Turns, {
      actions: {
        1: moveFromTo(2, 4, 4, 4, 1),
        19: (s) => moveFromTo(5, 2, 4, 2)(removeAt(4, 2)(s)),
      },
    });
    expect(partialCap8Turn19Dump.final.outcome).toBe("defeat");
    expect(partialCap8Turn19Dump.ticks).toBe(16);
    expect(playerShieldOnTick(partialCap8Turn19Dump, 8)).toBe(8);

    // 2. Pre-shift Turn-15 dump: partialCap8 dumping (4,2) on Turn 15 (BEFORE tick 16!) leaves ≥ 40 enemy HP and dies on tick 16!
    const partialCap8Turn15Dump = playScriptedTurns(partialCap8Turns, {
      actions: {
        1: moveFromTo(2, 4, 4, 4, 1),
        15: (s) => moveFromTo(5, 2, 4, 2)(removeAt(4, 2)(s)),
      },
    });
    expect(partialCap8Turn15Dump.final.outcome).toBe("defeat");
    expect(partialCap8Turn15Dump.ticks).toBe(16);
    expect(partialCap8Turn15Dump.final.enemy.hp).toBeGreaterThanOrEqual(30);

    // 3. Astra re-check #3: partialCap8 pivoting on Turn 14 (move Pulse Core (4,4) → (2,4) + Pipe (2,3) + Clamp (2,2) = ⛨ 10 on tick 16)
    //    + Turn-19 (4,2) dump. With playerMaxHp = 2, tick 16's 12 vs ⛨ 10 = -2 is INSTANT DEFEAT ON TICK 16!
    const turn14Pivot10Dump = playScriptedTurns(partialCap8Turns, {
      actions: {
        1: moveFromTo(2, 4, 4, 4, 1),
        14: (s) =>
          place(
            place(moveFromTo(4, 4, 2, 4, 0)(s), tile("straight_pipe", 2, 3, "S", "N")),
            sink("aegis_clamp", 2, 2, "S"),
          ),
        19: (s) => moveFromTo(5, 2, 4, 2)(removeAt(4, 2)(s)),
      },
    });
    expect(turn14Pivot10Dump.final.outcome).toBe("defeat");
    expect(turn14Pivot10Dump.ticks).toBe(16);
    expect(playerShieldOnTick(turn14Pivot10Dump, 16)).toBe(10);
    expect(turn14Pivot10Dump.final.enemy.hp).toBeGreaterThanOrEqual(40);

    // 4. Astra re-check #4: exact Turn-15 double-Combiner-seeded Resonator burst while holding ⛨ 8 on ticks 8 & 12.
    //    Against enemyMaxHp = 112 it leaves 12 HP standing on tick 15 → DEFEAT ON TICK 16!
    const doubleCombinerBurst = playScriptedTurns(
      {
        1: [pose("combiner", 2, 3, ["S", "W"], ["N"])],
        2: [pose("combiner", 4, 3, ["S", "E"], ["N"]), sink("rail_cannon", 2, 1, "S"), sink("portal_in", 3, 1, "S")],
        3: [multi("resonator", 3, 2, 0)],
        4: [pose("capacitor", 1, 4, ["N", "E"], ["S"])],
        5: [pose("portal_out", 2, 3, [], ["N"]), sink("rail_cannon", 4, 1, "S")],
        6: [sink("aegis_clamp", 1, 5, "N")],
      },
      {
        actions: {
          1: (s) => moveFromTo(0, 4, 4, 4, 0)(moveFromTo(5, 5, 5, 3, 3)(moveFromTo(1, 5, 1, 3, 1)(s))),
          4: (s) => moveFromTo(2, 4, 2, 4, 3)(moveFromTo(1, 3, 1, 3, 2)(s)),
          5: removeAt(2, 3),
          15: (s) => moveFromTo(4, 1, 3, 1, 0)(removeAt(3, 1)(s)),
        },
      },
    );
    expect(doubleCombinerBurst.final.outcome).toBe("defeat");
    expect(doubleCombinerBurst.ticks).toBe(16);
    expect(playerShieldOnTick(doubleCombinerBurst, 8)).toBe(8);
    expect(playerShieldOnTick(doubleCombinerBurst, 12)).toBe(8);
    expect(doubleCombinerBurst.final.enemy.hp).toBe(12);

    // 5. Static ⛨ 10 (2-core Banked Cap ⛨ 8 + 1-core unbanked Clamp ⛨ 2) + offense-first 1-core ring + Turn-19 dump → dies on tick 16!
    const partialCap10Dump = playScriptedTurns(
      {
        1: [tile("straight_pipe", 5, 4, "S", "N"), multi("resonator", 4, 3, 0)],
        2: [sink("portal_in", 4, 2, "S"), pose("portal_out", 3, 4, [], ["N"]), sink("rail_cannon", 3, 2, "S")],
        3: [sink("rail_cannon", 5, 2, "S"), tile("elbow_pipe", 0, 3, "S", "E"), tile("straight_pipe", 1, 4, "S", "N")],
        4: [pose("capacitor", 1, 3, ["S", "W"], ["N"]), tile("straight_pipe", 1, 2, "S", "N"), tile("straight_pipe", 2, 3, "S", "N")],
        5: [sink("aegis_clamp", 1, 1, "S"), sink("aegis_clamp", 2, 2, "S")],
      },
      {
        actions: {
          19: (s) => moveFromTo(5, 2, 4, 2)(removeAt(4, 2)(s)),
        },
      },
    );
    expect(partialCap10Dump.final.outcome).toBe("defeat");
    expect(partialCap10Dump.ticks).toBe(16);
    expect(playerShieldOnTick(partialCap10Dump, 16)).toBe(10);
  });

  it("passive play and pure-offense races die on tick 8 long before Synchromesh falls", () => {
    const passive = play([]);
    expect(passive.final.outcome).toBe("defeat");
    expect(passive.ticks).toBe(8);
    expect(passive.final.enemy.hp).toBe(112);

    // All 4 cores on pure offense: Portal-Resonator ring + 2-core Fuse Cannon + extra Rail Cannon
    const pure4 = play([
      tile("straight_pipe", 5, 4, "S", "N"),
      multi("resonator", 4, 3, 0),
      sink("portal_in", 4, 2, "S"),
      pose("portal_out", 3, 4, [], ["N"]),
      sink("rail_cannon", 3, 2, "S"),
      sink("rail_cannon", 5, 2, "S"),
      tile("elbow_pipe", 0, 3, "S", "E"),
      tile("straight_pipe", 1, 4, "S", "N"),
      multi("fuse_cannon", 1, 3, 0),
    ]);
    expect(pure4.final.outcome).toBe("defeat");
    expect(pure4.ticks).toBe(8);
    expect(pure4.final.enemy.hp).toBeGreaterThanOrEqual(90);
  });

  it("single raw clamp (⛨ 2), 2-core unbanked Combiner clamp (⛨ 4), unbanked Portal funnel, and off-beat Capacitor all lose on tick 8", () => {
    // 1. Single raw clamp (⛨ 2) + offense
    const rawClamp = play([
      tile("straight_pipe", 0, 3, "S", "N"),
      sink("aegis_clamp", 0, 2, "S"),
      tile("straight_pipe", 5, 4, "S", "N"),
      multi("resonator", 4, 3, 0),
      sink("portal_in", 4, 2, "S"),
      pose("portal_out", 3, 4, [], ["N"]),
      sink("rail_cannon", 3, 2, "S"),
      sink("rail_cannon", 5, 2, "S"),
    ]);
    expect(rawClamp.final.outcome).toBe("defeat");
    expect(rawClamp.ticks).toBe(8);

    // 2. ON-BEAT 2-core unbanked Combiner → Pipe → Clamp (⛨ 4 on tick 8) + 2-core Combiner → ODD Resonator ring!
    const unbanked4 = playScriptedTurns(
      {
        1: [tile("elbow_pipe", 0, 3, "S", "E"), tile("straight_pipe", 1, 4, "S", "N"), pose("combiner", 1, 3, ["S", "W"], ["N"])],
        2: [tile("straight_pipe", 1, 2, "S", "N"), sink("aegis_clamp", 1, 1, "S"), pose("combiner", 5, 4, ["S", "W"], ["N"])],
        3: [multi("resonator", 4, 3, 0), sink("portal_in", 4, 2, "S")],
        4: [pose("portal_out", 3, 4, [], ["N"]), sink("rail_cannon", 3, 2, "S"), sink("rail_cannon", 5, 2, "S")],
      },
      { actions: { 1: moveFromTo(2, 4, 4, 4, 1) } },
    );
    expect(unbanked4.final.outcome).toBe("defeat");
    expect(unbanked4.ticks).toBe(8);
    expect(playerShieldOnTick(unbanked4, 8)).toBe(4);

    // 3. Unbanked Portal funnel alone (Portal Out → Clamp = ⛨ 2 per tick)
    const funnelOnly = play([
      sink("portal_in", 0, 3, "S"),
      tile("straight_pipe", 1, 4, "S", "N"),
      sink("portal_in", 1, 3, "S"),
      pose("portal_out", 2, 3, [], ["N"]),
      sink("aegis_clamp", 2, 2, "S"),
      tile("straight_pipe", 5, 4, "S", "N"),
      multi("fuse_cannon", 5, 3, 0),
    ]);
    expect(funnelOnly.final.outcome).toBe("defeat");
    expect(funnelOnly.ticks).toBe(8);
    expect(funnelOnly.clashes).toEqual([]);
    expect(playerShieldOnTick(funnelOnly, 8)).toBe(2);

    // 4. Off-beat 3-core banked Capacitor (⛨ 12 on tick 9 instead of tick 8)
    const offBeat = play([
      tile("elbow_pipe", 0, 3, "S", "E"),
      tile("straight_pipe", 1, 4, "S", "N"),
      pose("combiner", 1, 3, ["S", "W"], ["N"]),
      tile("straight_pipe", 2, 3, "S", "N"),
      tile("elbow_pipe", 2, 2, "S", "W"),
      pose("capacitor", 1, 2, ["S", "E"], ["N"]),
      tile("straight_pipe", 1, 1, "S", "N"),
      sink("aegis_clamp", 1, 0, "S"), // k=2 → lands on ticks 9, 13, 17… (1 tick late!)
    ]);
    expect(offBeat.final.outcome).toBe("defeat");
    expect(offBeat.ticks).toBe(8);
    expect(playerShieldOnTick(offBeat, 8)).toBe(0);
  });
});
