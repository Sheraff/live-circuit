import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, placePiece } from "../../../engine/actions";
import { getPieceCells } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { THE_SWITCHYARD } from "./l08_the_switchyard";

/** Generous horizon: every line here is decided by tick 24. */
const HORIZON = 40;
const SHIFT_TURN = 9;
const RIVAL_SWITCH = "l08-sy-switch";
const BEND_1 = "l08-sy-bend-1";
const BEND_2 = "l08-sy-bend-2";
/** First streaking-and-boosted (3 → 4 → 6 → 8) Momentum hit; then every 3 ticks. */
const BEAT = [12, 15, 18, 21];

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

/** Moves the player piece anchored at (fx, fy) to (tx, ty), keeping its pose (1 mana). */
const moveFrom =
  (fx: number, fy: number, tx: number, ty: number): Act =>
  (s) => {
    const res = movePiece(s, PIECE_DEFS, pieceAt(s, fx, fy).instanceId, tx, ty);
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
  /** Ticks on which a player damage sink fired (with the raw value). */
  playerHits: Array<[tick: number, raw: number]>;
  playerShields: Array<[tick: number, value: number]>;
  rivalHits: Array<[tick: number, raw: number, blocked: number]>;
  rivalShieldTicks: number[];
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
    scriptEvents: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, THE_SWITCHYARD);
    const t = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        log.trace.push(`t${t} ${e.sourceSide} hits ${e.raw} (blocked ${e.blocked})`);
        if (e.sourceSide === "player") log.playerHits.push([t, e.raw]);
        else log.rivalHits.push([t, e.raw, e.blocked]);
      }
      if (e.type === "shield") {
        log.trace.push(`t${t} ${e.side} shield ${e.value}`);
        if (e.side === "player") log.playerShields.push([t, e.value]);
        else log.rivalShieldTicks.push(t);
      }
      if (e.type === "script_event") log.scriptEvents.push(e);
    }
    state = r.nextState;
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
 * Strongest no-shield race we know: Booster → Boost Cannon on the seed (6s, odd ticks) PLUS a
 * Corner Core → Pipe → Rail Cannon landing on the very same odd ticks (6 + 2 share one 2-guard).
 */
const TWIN_CANNON_RACE: Record<number, Act> = {
  1: seq(place("booster_coil", 1, 3), place("core_elbow", 2, 4)),
  2: place("boost_cannon", 1, 2),
  3: seq(place("straight_pipe", 3, 3), place("rail_cannon", 3, 2)),
};

/**
 * Playtest exploit (Astra): ONE Rail Cannon shuttled between two offensive feeds, zero shields.
 *   seed Pulse (1,4) → Booster Coil (1,3) → Boost Cannon (1,2)/(1,1): 6-hits on odd ticks.
 *   Feed A: Heavy Core (0,4) → (0,3).   Feed B: Corner Core (2,4)/(3,4) → Straight Pipe (3,3) → (3,2).
 *   The Rail Cannon starts on feed B (turn 4) and hops A ↔ B for 1M on turns 6, 7, 9, 11, 12, 13.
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
 * LINE A — static "twin-rail + aegis" (no edit after turn 4):
 *   seed Pulse (1,4) → Booster Coil (1,3) → Boost Cannon (1,2)/(1,1): 6-hits on ticks 3, 5, 7…
 *   Heavy Core (0,4) on turn 3 → Aegis Clamp (0,3): 3-shield on ticks 6, 9, 12, 15… = the heavy beat.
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
 *   Heavy Core (0,4) on turn 2 → Booster Coil (0,3) → Aegis Clamp (0,2): a 5-shield on every 8-hit.
 *   Corner Core (2,4)/(3,4) on turn 3 → Rail Cannon (3,3): 2-hits stacked on the same even ticks.
 */
const LINE_A_PRIME_STATIC: Record<number, Act> = {
  1: place("boost_cannon", 1, 3),
  2: seq(place("heavy_core", 0, 4), place("booster_coil", 0, 3)),
  3: seq(place("aegis_clamp", 0, 2), place("core_elbow", 2, 4)),
  4: place("rail_cannon", 3, 3),
};

/**
 * LINE C — adaptive "race, then brace": the pure twin-cannon race, plus ONE clutch turn once the Spine
 * shows the shift: Heavy Core (0,4) → Aegis Clamp (0,3). A Heavy Core's first orb lands 3 ticks after it
 * is placed, so a drop on the flip turn (9) shields the tick-12 8-hit and every Overclock beat after it.
 */
const lineC = (clutchTurn: number): Record<number, Act> => {
  const acts: Record<number, Act> = { ...TWIN_CANNON_RACE };
  const brace = seq(place("heavy_core", 0, 4), place("aegis_clamp", 0, 3));
  acts[clutchTurn] = acts[clutchTurn] ? seq(acts[clutchTurn], brace) : brace;
  return acts;
};
const C_CLUTCH_TURN = 9;

/**
 * Single-lane "own switchyard" (machine only; the clutch flip is added per test):
 *   seed Pulse (1,4) → Booster Coil (1,3) → Boost Cannon (1,2)/(1,1): 6-hits on odd ticks.
 *   Heavy Core (3,4) on turn 5 → Elbow Pipe (3,3), flipped S → W into a Rail Cannon (2,3, in E);
 *   an Aegis Clamp (4,3, in W) waits on the elbow's East side. Heavy orbs reach the sink on 9, 12, 15…
 *   — right on the Overclock beat.
 */
const B_X = 3;
const B_Y = 3;
const LINE_B_MACHINE: Record<number, Act> = {
  1: seq(place("booster_coil", 1, 3), place("elbow_pipe", B_X, B_Y, 0, true)),
  2: place("boost_cannon", 1, 2),
  3: seq(place("rail_cannon", 2, 3, 3), place("aegis_clamp", 4, 3, 1)),
  5: place("heavy_core", 3, 4),
};
const lineB = (...flipTurns: number[]): Record<number, Act> => {
  const acts: Record<number, Act> = { ...LINE_B_MACHINE };
  for (const t of flipTurns) acts[t] = acts[t] ? seq(acts[t], flipAt(B_X, B_Y)) : flipAt(B_X, B_Y);
  return acts;
};

/**
 * The human playtest machine (flat 2-shield, un-adapted offense), with both producers on any turn:
 *   seed Pulse (1,4) → Booster Coil (1,3) → Boost Cannon (1,2)/(1,1): 6-hits on odd ticks.
 *   Heavy Core (0,4) → Rail Cannon (0,3): 3-hits.
 *   Corner Core (2,4)/(3,4) → Shield Switch (3,3) → welded clamp (4,3) AND an Aegis Clamp (3,2):
 *   every Corner orb becomes a 2-shield, every other tick.
 * `order` 0: offense first; 1: shields first; 2: the Boost Cannon lane, then shields, then the rail.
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

function expectCleanWin(r: RunLog) {
  expect(r.final.outcome).toBe("victory");
  expect(r.ticks).toBeGreaterThanOrEqual(15);
  expect(r.ticks).toBeLessThanOrEqual(26);
  expect(r.final.player.hp).toBeGreaterThanOrEqual(1);
  expect(r.final.player.hp).toBeLessThanOrEqual(12);
  expect(r.final.enemy.hp).toBe(0);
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
    it("builds both boards: one unlocked primed Pulse Core seed, one pylon, 4 mana", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(1);
      const [seed] = s.player.board.pieces;
      expect(seed).toMatchObject({ defId: "pulse_core", x: 1, y: 4, rotation: 0 });
      expect(seed.locked).toBeFalsy();
      expect(seed.cellStates[0].orb?.value).toBe(2);
      expect(s.player.board.blockedCells).toEqual([{ x: 2, y: 2 }]);
      expect(s.enemy.board.pieces).toHaveLength(THE_SWITCHYARD.enemyInitialPieces.length);
      expect(s.player.mana).toBe(4);
      expect(s.player.hp).toBe(22);
      expect(s.enemy.hp).toBe(45);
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

    it("builds the rival strictly from real rivalTwin hardware, with Momentum Bend as its only future-arc piece", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = new Set(THE_SWITCHYARD.enemyInitialPieces.map((p) => p.defId));
      for (const id of used) {
        expect(rivalIds.has(id), id).toBe(true);
        expect(PIECE_DEFS[id].owner).toBe("enemy");
      }
      expect([...used].sort()).toEqual(
        [
          "enemy_barrier",
          "enemy_cannon",
          "enemy_conduit",
          "enemy_elbow",
          "enemy_emitter",
          "enemy_heavy_emitter",
          "enemy_momentum_elbow",
          "enemy_adder",
        ].sort(),
      );
      // Every rival module is the same physical module as a player piece (same name & label).
      const twinOf: Record<string, string> = {
        enemy_barrier: "aegis_clamp",
        enemy_cannon: "rail_cannon",
        enemy_conduit: "straight_pipe",
        enemy_elbow: "elbow_pipe",
        enemy_emitter: "pulse_core",
        enemy_heavy_emitter: "heavy_core",
        enemy_momentum_elbow: "momentum_elbow",
        enemy_adder: "booster_coil",
      };
      for (const id of used) {
        const base = PIECE_DEFS[twinOf[id]];
        expect(PIECE_DEFS[id].name, id).toBe(base.name);
        expect(PIECE_DEFS[id].shortLabel, id).toBe(base.shortLabel);
        expect(PIECE_DEFS[id].cells).toHaveLength(base.cells.length);
      }
      // The scripted shift never places stand-in hardware: it only flips an existing piece.
      for (const ev of THE_SWITCHYARD.scriptedEvents) expect(ev.action.type).toBe("rotate_piece");
    });

    it("mounts two chained Momentum Bends: (2,3) W→S and (2,4) N→W", () => {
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
        { x: 2, y: 3, kind: "momentum", ins: ["W"], outs: ["S"] },
        { x: 2, y: 4, kind: "momentum", ins: ["N"], outs: ["W"] },
      ]);
    });

    it("boosts the Overclock track: arm elbow (2,4) → Booster Coil (1,4, in E / out W) → cannon (0,4, in E)", () => {
      const s = freshState();
      const cellOf = (id: string) => {
        const p = s.enemy.board.pieces.find((q) => q.instanceId === id)!;
        const [c] = getPieceCells(p, PIECE_DEFS[p.defId]);
        return { x: c.x, y: c.y, kind: c.cellDef.kind, inE: c.ports.E === "input", outW: c.ports.W === "output" };
      };
      expect(cellOf("l08-sy-overclock-coil")).toEqual({ x: 1, y: 4, kind: "adder", inE: true, outW: true });
      expect(cellOf("l08-sy-overclock-gun")).toEqual({ x: 0, y: 4, kind: "damage_sink", inE: true, outW: false });
    });
  });

  describe("the rival's rhythm and its one scripted shift", () => {
    it("gives two grace ticks, then a 2-point guard on every tick and 3-hits on the ≡0 (mod 3) beat", () => {
      const r = play(PASSIVE);
      expect(r.rivalHits[0][0]).toBe(3);
      expect(r.rivalShieldTicks.slice(0, 8)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
      expect(r.rivalHits.filter(([t]) => t < 11)).toEqual([
        [3, 3, 0],
        [6, 3, 0],
      ]);
    });

    it("has exactly one scripted shift: a pure flip of the Switchyard's own switch (rotation kept)", () => {
      expect(THE_SWITCHYARD.scriptedEvents).toHaveLength(1);
      const [shift] = THE_SWITCHYARD.scriptedEvents;
      expect(shift.turn).toBe(SHIFT_TURN);
      expect(shift.action).toEqual({ type: "rotate_piece", instanceId: RIVAL_SWITCH, rotation: 0, flipped: true });
      const spec = THE_SWITCHYARD.enemyInitialPieces.find((p) => p.instanceId === RIVAL_SWITCH)!;
      expect(spec).toMatchObject({ defId: "enemy_elbow", rotation: 0 });
      expect(spec.flipped).toBeFalsy();
    });

    it("the flip really fires on turn 9 and swings a LOADED switch onto the Overclock track", () => {
      let s = freshState();
      let fired: ScriptEvent | undefined;
      while (s.turn < SHIFT_TURN) {
        const r = stepTick(s, PIECE_DEFS, THE_SWITCHYARD);
        fired ??= r.events.find((e): e is ScriptEvent => e.type === "script_event");
        s = r.nextState;
      }
      const sw = s.enemy.board.pieces.find((p) => p.instanceId === RIVAL_SWITCH)!;
      expect(sw.flipped).toBe(true);
      expect(sw.rotation).toBe(0);
      expect(sw.cellStates[0].orb?.value).toBe(3);
      expect(fired?.turn).toBe(SHIFT_TURN);
      expect(fired?.actions).toEqual([
        { kind: "rotate", instanceId: RIVAL_SWITCH, defId: "enemy_elbow", x: 1, y: 3, fromRotation: 0, toRotation: 0, toFlipped: true },
      ]);
    });

    it("is previewed on the Time Spine (+3) from turn 6, and the 8-hit is forecast at +3 on turn 10", () => {
      let s = freshState();
      while (s.turn < 5) s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      const hasScript = (rs: ReturnType<typeof simulateAhead>) => rs.some((r) => r.events.some((e) => e.type === "script_event"));
      expect(hasScript(simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3))).toBe(false);
      s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState; // turn 6
      const ahead6 = simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3);
      expect(hasScript(ahead6.slice(0, 2))).toBe(false);
      expect(hasScript(ahead6.slice(2))).toBe(true);
      while (s.turn < SHIFT_TURN + 1) s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      // Turn 10: the boosted, doubled hit on tick 12 sits in the Spine's +3 slot, leaving the three
      // action phases 10, 11, 12 to answer it (a Heavy Core dropped on turn 9 already covers it).
      const ahead10 = simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3);
      expect(ahead10.slice(0, 2).some((r) => r.events.some((e) => e.type === "damage" && e.sourceSide === "enemy"))).toBe(
        false,
      );
      const forecast = ahead10[2].events.find((e) => e.type === "damage" && e.sourceSide === "enemy");
      expect(forecast).toMatchObject({ raw: 8, x: 0, y: 4 });
    });

    it("after the shift the heavy line streaks AND boosts: 3 → 4 → 6 → 8, hitting on 12, 15, 18…", () => {
      const r = play(PASSIVE);
      // The tick-9 hit vanishes into the longer track; the beat stays on ≡ 0 (mod 3).
      expect(r.rivalHits.filter(([t]) => t >= 7).map(([t, raw]) => [t, raw])).toEqual([
        [BEAT[0], 8],
        [BEAT[1], 8],
      ]);
      // Two Momentum Bends add +1 then +2 (3 → 4 → 6); the Booster adds +2 on tick 11 (6 → 8).
      let s = freshState();
      const transforms: TickEvent[] = [];
      while (s.turn <= 11) {
        const res = stepTick(s, PIECE_DEFS, THE_SWITCHYARD);
        if (s.turn >= SHIFT_TURN) transforms.push(...res.events.filter((e) => e.type === "transform" && e.side === "enemy"));
        s = res.nextState;
      }
      expect(transforms).toEqual([
        expect.objectContaining({ x: 2, y: 3, fromValue: 3, toValue: 4, momentumStreak: 1 }),
        expect.objectContaining({ x: 2, y: 4, fromValue: 4, toValue: 6, momentumStreak: 2 }),
        expect.objectContaining({ x: 1, y: 4, fromValue: 6, toValue: 8 }),
      ]);
    });
  });

  describe("losing lines (anti-cheese)", () => {
    it("passive play loses hard: dead on tick 15 (3 + 3 + 8 + 8 = 22) without scratching the rival", () => {
      const r = play(PASSIVE);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(45);
    });

    it("the naive single drop (Pulse → Rail Cannon) loses: every 2-orb dies on the guard", () => {
      const r = play(NAIVE_CANNON);
      expect(r.final.outcome).toBe("defeat");
      expect(r.trace).toContain("t3 player hits 2 (blocked 2)");
      expect(r.final.enemy.hp).toBeGreaterThanOrEqual(30);
    });

    it("a single Boost Cannon drop loses", () => {
      expect(play(BOOST_CANNON_DROP).final.outcome).toBe("defeat");
    });

    it("a boosted single-lane rush (Booster → Boost Cannon) loses", () => {
      const r = play(BOOSTED_RUSH);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBeGreaterThan(10);
    });

    it("even the stacked twin-cannon race with no shield dies to the second Overclock beat on tick 15", () => {
      const r = play(TWIN_CANNON_RACE);
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      // A genuine race, lost by a sliver.
      expect(r.final.enemy.hp).toBe(5);
    });

    it("toggling one elbow every turn without a real machine loses", () => {
      // Seed → Elbow (1,3): West into an Aegis Clamp, East into a Boost Cannon laid on its side.
      const acts: Record<number, Act> = {
        1: seq(place("elbow_pipe", 1, 3), place("aegis_clamp", 0, 3, 1)),
        2: place("boost_cannon", 2, 3, 1),
      };
      for (let t = 3; t <= HORIZON; t++) acts[t] = flipAt(1, 3);
      const r = play(acts);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBeGreaterThan(20);
    });

    it("the twin-cannon race WITHOUT its clutch brace is exactly that losing race", () => {
      const r = play(lineC(HORIZON + 1));
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
    });

    it("Astra's exploit: one Rail Cannon shuttled (0,3) ↔ (3,2) on turns 6, 7, 9, 11, 12, 13 dies on tick 15", () => {
      const r = play(ASTRA_SHUTTLE);
      // It really is a shuttle: the cannon hits off BOTH feeds, and nothing ever shields.
      const cannonHits = r.trace.filter((l) => / player hits [23] /.test(l));
      expect(cannonHits.some((l) => l.includes("hits 3"))).toBe(true);
      expect(cannonHits.some((l) => l.includes("hits 2"))).toBe(true);
      expect(r.playerShields).toEqual([]);
      expect(r.rivalHits.filter(([t]) => t >= 7)).toEqual([
        [12, 8, 0],
        [15, 8, 0],
      ]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(4);
    });

    it("Astra's extended zero-shield shuttle (Corner Core turn 1, final hop turn 15) STILL loses on tick 15", () => {
      const extended: Record<number, Act> = {
        1: seq(place("booster_coil", 1, 3), place("core_elbow", 2, 4)),
        2: place("boost_cannon", 1, 2),
        3: seq(place("heavy_core", 0, 4), place("rail_cannon", ...SHUTTLE_B)),
        4: place("straight_pipe", 3, 3),
        6: moveFrom(...SHUTTLE_B, ...SHUTTLE_A),
        7: moveFrom(...SHUTTLE_A, ...SHUTTLE_B),
        9: moveFrom(...SHUTTLE_B, ...SHUTTLE_A),
        11: moveFrom(...SHUTTLE_A, ...SHUTTLE_B),
        12: moveFrom(...SHUTTLE_B, ...SHUTTLE_A),
        13: moveFrom(...SHUTTLE_A, ...SHUTTLE_B),
        15: moveFrom(...SHUTTLE_B, ...SHUTTLE_A),
      };
      const r = play(extended);
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBe(1);
    });

    it("EVERY zero-shield shuttle schedule of that cannon (all 2^9 hop patterns over turns 5–13) loses", () => {
      let bestRivalHp = Infinity;
      for (let mask = 0; mask < 1 << 9; mask++) {
        const r = play(shuttle((t) => t <= 13 && ((mask >> (t - 5)) & 1) === 1));
        expect(r.playerShields).toEqual([]);
        expect(r.final.outcome, `hop mask ${mask}`).toBe("defeat");
        expect(r.ticks).toBe(15);
        bestRivalHp = Math.min(bestRivalHp, r.final.enemy.hp);
      }
      // A tense race, but a lost one: the best hop pattern leaves the rival on 4 HP when the tick-15 beat lands.
      expect(bestRivalHp).toBe(4);
    });

    it("the single-lane own-switchyard machine WITHOUT its flip loses (its heavy orbs keep hitting the guard)", () => {
      const r = play(lineB());
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
    });

    it.each([10, 11, 12])(
      "the single-lane own-switchyard machine falls short even WITH its flip on turn %i (its rail cannon idles)",
      (turn) => {
        const r = play(lineB(turn));
        // The flip shields every 8-hit…
        expect(r.playerShields.map(([t]) => t)).toEqual([12, 15, 18, 21]);
        expect(r.rivalHits.filter(([t]) => t >= 12).every(([, raw, blocked]) => raw === 8 && blocked === 3)).toBe(true);
        // …but one boosted lane alone cannot finish the Switchyard in time.
        expect(r.final.outcome).toBe("defeat");
        expect(r.final.enemy.hp).toBeGreaterThanOrEqual(1);
      },
    );

    it("THE PLAYTEST MACHINE (flat 2-shield Shield Switch, Heavy → Rail) can no longer coast: it loses in every build order and timing", () => {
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
            expect(r.rivalHits.filter(([t]) => t >= 12).every(([, raw, blocked]) => raw === 8 && blocked <= 2)).toBe(true);
            closest = Math.min(closest, r.final.enemy.hp);
          }
        }
      }
      expect(runs).toBeGreaterThanOrEqual(250);
      // The Momentum beat is felt: the best timing still dies on tick 18 with the Switchyard on 4 HP.
      expect(closest).toBe(4);
    });

    it("toggling the adaptive elbow every turn loses (micro is not a machine)", () => {
      const turns = Array.from({ length: HORIZON - 5 }, (_, i) => i + 6);
      expect(play(lineB(...turns)).final.outcome).toBe("defeat");
    });
  });

  describe("winning lines", () => {
    it("LINE A (static twin-rail + aegis) wins untouched once built: tick 19 at 4 HP", () => {
      const r = play(LINE_A_STATIC);
      expectCleanWin(r);
      expect(r.ticks).toBe(19);
      expect(r.final.player.hp).toBe(4);
      // No edit after turn 4: the machine anticipates the beat instead of reacting to it.
      expect(Math.max(...Object.keys(LINE_A_STATIC).map(Number))).toBe(4);
      // Its heavy shield is aligned to the heavy beat BEFORE the shift even happens…
      expect(r.playerShields.map(([t]) => t)).toEqual([6, 9, 12, 15, 18]);
      // …and soaks 3 of every boosted, streaking hit.
      expect(r.rivalHits.filter(([t]) => t >= 7)).toEqual([
        [12, 8, 3],
        [15, 8, 3],
        [18, 8, 3],
      ]);
      // Stacked hits: the Boost Cannon (6) and Rail Cannon (2) share one guard on the same tick.
      expect(r.trace).toContain("t7 player hits 6 (blocked 2)");
      expect(r.trace).toContain("t7 player hits 2 (blocked 0)");
    });

    it("LINE A′ (static boosted aegis: Heavy → Booster → Clamp) also wins untouched: tick 26 at 4 HP", () => {
      const r = play(LINE_A_PRIME_STATIC);
      expectCleanWin(r);
      expect(r.ticks).toBe(26);
      expect(r.final.player.hp).toBe(4);
      expect(r.playerShields.every(([t, v]) => v === 5 && t % 3 === 0)).toBe(true);
      const eights = r.rivalHits.filter(([, raw]) => raw === 8);
      expect(eights.map(([t]) => t)).toEqual([12, 15, 18, 21, 24]);
      expect(eights.every(([, , blocked]) => blocked === 5)).toBe(true);
    });

    it("LINE D (the playtest machine, adapted: Heavy → Aegis on the beat, Shield Switch → Rail) wins: tick 21 at 1 HP", () => {
      const r = play(LINE_D_ADAPTED);
      expectCleanWin(r);
      expect(r.ticks).toBe(21);
      expect(r.final.player.hp).toBe(1);
      // Every 8-hit meets the 3-shield heavy aegis (plus the alternator's 2-shield when they line up).
      const eights = r.rivalHits.filter(([, raw]) => raw === 8);
      expect(eights.length).toBe(4);
      expect(eights.every(([, , blocked]) => blocked >= 3)).toBe(true);
    });

    it("LINE C (race, then brace) with its clutch Heavy → Aegis drop on the flip turn (9) wins: tick 17 at 6 HP", () => {
      const acts = lineC(C_CLUTCH_TURN);
      const r = play(acts);
      expectCleanWin(r);
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(6);
      // Pure race until the switch flips; the one clutch turn IS the flip turn.
      expect(Object.keys(acts).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, C_CLUTCH_TURN]);
      // The very first heavy orb shields the first 8-hit, then every beat after.
      expect(r.playerShields).toEqual([
        [12, 3],
        [15, 3],
      ]);
      expect(r.rivalHits.filter(([t]) => t >= 7)).toEqual([
        [12, 8, 3],
        [15, 8, 3],
      ]);
    });

    it("LINE C bracing the moment the Spine previews the flip (turn 6) also wins: tick 17 at 6 HP", () => {
      const r = play(lineC(6));
      expectCleanWin(r);
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(6);
    });

    it.each([4, 5, 7, 8, 10, 11])("LINE C bracing OFF the beat (turn %i) shields the wrong ticks and dies on tick 15", (turn) => {
      const r = play(lineC(turn));
      expect(r.playerShields.length).toBeGreaterThan(0);
      expect(r.playerShields.every(([t]) => t % 3 !== 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
    });

    it("LINE C bracing a beat late (turn 12) eats the full tick-12 8-hit and scrapes a 3-HP photo finish", () => {
      const r = play(lineC(12));
      expect(r.trace).toContain("t12 enemy hits 8 (blocked 0)");
      expect(r.final.outcome).toBe("victory");
      expect(r.final.player.hp).toBe(3);
    });

    it("the own-switchyard elbow flip happens on a LOADED elbow (orb kept) for exactly 1 mana", () => {
      let s = freshState();
      const acts = LINE_B_MACHINE;
      while (s.turn < 12) {
        const act = acts[s.turn];
        if (act) s = act(s);
        s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      }
      const before = pieceAt(s, B_X, B_Y).cellStates[0].orb;
      expect(before?.value).toBe(3);
      const after = flipAt(B_X, B_Y)(s);
      expect(pieceAt(after, B_X, B_Y).cellStates[0].orb).toEqual(before);
      expect(Boolean(pieceAt(after, B_X, B_Y).flipped)).toBe(false);
      expect(after.player.mana).toBe(3);
    });

    it("the static and adaptive lines are genuinely distinct plans", () => {
      const a = play(LINE_A_STATIC);
      const c = play(lineC(C_CLUTCH_TURN));
      expect(a.final.outcome).toBe("victory");
      expect(c.final.outcome).toBe("victory");
      const sinks = (r: RunLog) =>
        r.final.player.board.pieces
          .map((p) => p.defId)
          .filter((id) => id !== "pulse_core")
          .sort();
      expect(sinks(a)).not.toEqual(sinks(c));
      expect(sinks(c)).toContain("straight_pipe");
      // A shields on the heavy beat from tick 6, long before the shift; C races and braces only on it.
      expect(a.playerShields[0][0]).toBe(6);
      expect(c.playerShields[0][0]).toBe(BEAT[0]);
      expect(a.trace.join("\n")).not.toBe(c.trace.join("\n"));
    });
  });
});
