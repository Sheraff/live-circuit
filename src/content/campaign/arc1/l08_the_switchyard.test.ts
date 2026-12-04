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
const OVERCLOCK = "l08-sy-overclock";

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
 * LINE A — static "twin-rail + aegis" (no edit after turn 5):
 *   seed Pulse (1,4) → Booster Coil (1,3) → Boost Cannon (1,2)/(1,1): 6-hits on ticks 3, 5, 7…
 *   Corner Core (2,4)/(3,4) on turn 4 → Rail Cannon (3,3): 2-hits stacked on the same odd ticks.
 *   Heavy Core (0,4) on turn 5 → Aegis Clamp (0,3): 3-shield on ticks 8, 11, 14… = the Overclock beat.
 */
const LINE_A_STATIC: Record<number, Act> = {
  1: seq(place("booster_coil", 1, 3), place("aegis_clamp", 0, 3)),
  2: place("boost_cannon", 1, 2),
  4: seq(place("core_elbow", 2, 4), place("rail_cannon", 3, 3)),
  5: place("heavy_core", 0, 4),
};

/**
 * LINE A′ — static "heavy aegis":
 *   seed Pulse (1,4) → Boost Cannon (1,3)/(1,2): 4-hits on ticks 2, 4, 6…
 *   Corner Core (2,4)/(3,4) on turn 3 → Rail Cannon (3,3): 2-hits stacked on the same even ticks.
 *   Heavy Core (0,4) on turn 4 → Booster Coil (0,3) → Aegis Clamp (0,2): a 5-shield on every 6-hit.
 */
const LINE_A_PRIME_STATIC: Record<number, Act> = {
  1: place("boost_cannon", 1, 3),
  2: seq(place("booster_coil", 0, 3), place("aegis_clamp", 0, 2)),
  3: seq(place("core_elbow", 2, 4), place("rail_cannon", 3, 3)),
  4: place("heavy_core", 0, 4),
};

/**
 * LINE C — adaptive "race, then brace": the pure twin-cannon race, plus ONE clutch turn once the Spine
 * shows the shift: Heavy Core (0,4) → Aegis Clamp (0,3). A Heavy Core's first orb lands 3 ticks after it
 * is placed, so a turn-8 drop shields the tick-11 6-hit and every Overclock beat after it.
 */
const lineC = (clutchTurn: number): Record<number, Act> => {
  const acts: Record<number, Act> = { ...TWIN_CANNON_RACE };
  const brace = seq(place("heavy_core", 0, 4), place("aegis_clamp", 0, 3));
  acts[clutchTurn] = acts[clutchTurn] ? seq(acts[clutchTurn], brace) : brace;
  return acts;
};
const C_CLUTCH_TURN = 8;

/**
 * Single-lane "own switchyard" (machine only; the clutch flip is added per test):
 *   seed Pulse (1,4) → Booster Coil (1,3) → Boost Cannon (1,2)/(1,1): 6-hits on odd ticks.
 *   Heavy Core (3,4) on turn 4 → Elbow Pipe (3,3), flipped S → W into a Rail Cannon (2,3, in E);
 *   an Aegis Clamp (4,3, in W) waits on the elbow's East side. Heavy orbs reach the sink on 8, 11, 14…
 */
const B_X = 3;
const B_Y = 3;
const LINE_B_MACHINE: Record<number, Act> = {
  1: seq(place("booster_coil", 1, 3), place("elbow_pipe", B_X, B_Y, 0, true)),
  2: place("boost_cannon", 1, 2),
  3: seq(place("rail_cannon", 2, 3, 3), place("aegis_clamp", 4, 3, 1)),
  4: place("heavy_core", 3, 4),
};
const lineB = (...flipTurns: number[]): Record<number, Act> => {
  const acts: Record<number, Act> = { ...LINE_B_MACHINE };
  for (const t of flipTurns) acts[t] = acts[t] ? seq(acts[t], flipAt(B_X, B_Y)) : flipAt(B_X, B_Y);
  return acts;
};

function expectCleanWin(r: RunLog) {
  expect(r.final.outcome).toBe("victory");
  expect(r.ticks).toBeGreaterThanOrEqual(15);
  expect(r.ticks).toBeLessThanOrEqual(24);
  expect(r.final.player.hp).toBeGreaterThanOrEqual(2);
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
      expect(s.player.hp).toBe(18);
      expect(s.enemy.hp).toBe(44);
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

    it("builds the rival strictly from real rivalTwin hardware, with the Overclock Arm as its only future-arc piece", () => {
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
          "enemy_overclock_arm",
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
        enemy_overclock_arm: "overclock_arm",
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

    it("mounts a real 3-cell Overclock Arm: 2× at (2,3) in N/W, elbow at (2,4) out W, spacer at (3,3)", () => {
      const s = freshState();
      const arm = s.enemy.board.pieces.find((p) => p.instanceId === OVERCLOCK)!;
      const cells = getPieceCells(arm, PIECE_DEFS[arm.defId]).map((c) => ({
        x: c.x,
        y: c.y,
        kind: c.cellDef.kind,
        ins: (["N", "E", "S", "W"] as const).filter((d) => c.ports[d] === "input"),
        outs: (["N", "E", "S", "W"] as const).filter((d) => c.ports[d] === "output"),
      }));
      expect(cells).toEqual([
        { x: 2, y: 3, kind: "multiplier", ins: ["N", "W"], outs: ["S"] },
        { x: 2, y: 4, kind: "conduit", ins: ["N"], outs: ["W"] },
        { x: 3, y: 3, kind: "spacer", ins: [], outs: [] },
      ]);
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

    it("is previewed on the Time Spine (+3) from turn 6, and the 6-hit is forecast at +3 on turn 9", () => {
      let s = freshState();
      while (s.turn < 5) s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      const hasScript = (rs: ReturnType<typeof simulateAhead>) => rs.some((r) => r.events.some((e) => e.type === "script_event"));
      expect(hasScript(simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3))).toBe(false);
      s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState; // turn 6
      const ahead6 = simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3);
      expect(hasScript(ahead6.slice(0, 2))).toBe(false);
      expect(hasScript(ahead6.slice(2))).toBe(true);
      while (s.turn < SHIFT_TURN) s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      // Turn 9 (the shift turn): the doubled hit on tick 11 sits in the Spine's +3 slot, leaving the
      // three action phases 9, 10, 11 to answer it.
      const ahead9 = simulateAhead(s, PIECE_DEFS, THE_SWITCHYARD, 3);
      const forecast = ahead9[2].events.find((e) => e.type === "damage" && e.sourceSide === "enemy");
      expect(forecast).toMatchObject({ raw: 6, x: 1, y: 4 });
    });

    it("after the shift the guard-free heavy line doubles through the arm: 6-hits on 11, 14, 17…", () => {
      const r = play(PASSIVE);
      const doubled = r.rivalHits.filter(([t]) => t >= 11).map(([t, raw]) => [t, raw]);
      expect(doubled).toEqual([
        [11, 6],
        [14, 6],
      ]);
      // The Overclock Arm's multiplier really doubles 3 → 6 on tick 9.
      let s = freshState();
      while (s.turn < SHIFT_TURN) s = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).nextState;
      const t9 = stepTick(s, PIECE_DEFS, THE_SWITCHYARD).events;
      expect(t9).toContainEqual(
        expect.objectContaining({ type: "transform", side: "enemy", x: 2, y: 3, fromValue: 3, toValue: 6 }),
      );
    });
  });

  describe("losing lines (anti-cheese)", () => {
    it("passive play loses hard: dead on tick 14 without scratching the rival", () => {
      const r = play(PASSIVE);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(r.final.enemy.hp).toBe(44);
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

    it("even the stacked twin-cannon race with no shield dies to the Overclock beat on tick 14", () => {
      const r = play(TWIN_CANNON_RACE);
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(r.final.enemy.hp).toBeGreaterThan(0);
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
      expect(r.ticks).toBe(14);
    });

    it("Astra's exploit: one Rail Cannon shuttled (0,3) ↔ (3,2) on turns 6, 7, 9, 11, 12, 13 dies on tick 14", () => {
      const r = play(ASTRA_SHUTTLE);
      // It really is a shuttle: the cannon hits off BOTH feeds, and nothing ever shields.
      const cannonHits = r.trace.filter((l) => / player hits [23] /.test(l));
      expect(cannonHits.some((l) => l.includes("hits 3"))).toBe(true);
      expect(cannonHits.some((l) => l.includes("hits 2"))).toBe(true);
      expect(r.playerShields).toEqual([]);
      expect(r.rivalHits.filter(([t]) => t >= 11)).toEqual([
        [11, 6, 0],
        [14, 6, 0],
      ]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(r.final.enemy.hp).toBe(9);
    });

    it("EVERY zero-shield shuttle schedule of that cannon (all 2^9 hop patterns over turns 5–13) loses", () => {
      let bestRivalHp = Infinity;
      for (let mask = 0; mask < 1 << 9; mask++) {
        const r = play(shuttle((t) => t <= 13 && ((mask >> (t - 5)) & 1) === 1));
        expect(r.playerShields).toEqual([]);
        expect(r.final.outcome, `hop mask ${mask}`).toBe("defeat");
        expect(r.ticks).toBe(14);
        bestRivalHp = Math.min(bestRivalHp, r.final.enemy.hp);
      }
      // Not even close: the best hop pattern still leaves the rival on 9 HP when the tick-14 beat lands.
      expect(bestRivalHp).toBe(9);
    });

    it("the single-lane own-switchyard machine WITHOUT its flip loses (its heavy orbs keep hitting the guard)", () => {
      const r = play(lineB());
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
    });

    it.each([9, 10, 11])(
      "the single-lane own-switchyard machine falls short even WITH its flip on turn %i (its rail cannon idles)",
      (turn) => {
        const r = play(lineB(turn));
        expect(r.playerShields.map(([t]) => t)).toEqual([11, 14, 17, 20]);
        expect(r.final.outcome).toBe("defeat");
        expect(r.final.enemy.hp).toBeGreaterThanOrEqual(5);
      },
    );

    it("toggling the adaptive elbow every turn loses (micro is not a machine)", () => {
      const turns = Array.from({ length: HORIZON - 4 }, (_, i) => i + 5);
      expect(play(lineB(...turns)).final.outcome).toBe("defeat");
    });
  });

  describe("winning lines", () => {
    it("LINE A (static twin-rail + aegis) wins untouched once built: tick 17 at 3 HP", () => {
      const r = play(LINE_A_STATIC);
      expectCleanWin(r);
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(3);
      // No edit after turn 5: the machine anticipates the beat shift instead of reacting to it.
      expect(Math.max(...Object.keys(LINE_A_STATIC).map(Number))).toBe(5);
      // Its heavy shield is aligned to the Overclock beat BEFORE the shift even happens…
      expect(r.playerShields.map(([t]) => t)).toEqual([8, 11, 14, 17]);
      // …and halves every doubled hit.
      expect(r.rivalHits.filter(([t]) => t >= 11)).toEqual([
        [11, 6, 3],
        [14, 6, 3],
        [17, 6, 3],
      ]);
      // Stacked hits: the Boost Cannon (6) and Rail Cannon (2) share one guard on the same tick.
      expect(r.trace).toContain("t7 player hits 6 (blocked 2)");
      expect(r.trace).toContain("t7 player hits 2 (blocked 0)");
    });

    it("LINE A′ (static heavy aegis: Heavy → Booster → Clamp) also wins untouched: tick 24 at 7 HP", () => {
      const r = play(LINE_A_PRIME_STATIC);
      expectCleanWin(r);
      expect(r.ticks).toBe(24);
      expect(r.final.player.hp).toBe(7);
      expect(r.playerShields.filter(([t]) => t >= 11).every(([t, v]) => v === 5 && t % 3 === 2)).toBe(true);
      expect(r.rivalHits.filter(([, raw]) => raw === 6).every(([, , blocked]) => blocked === 5)).toBe(true);
    });

    it("LINE C (race, then brace) with its clutch Heavy → Aegis drop on turn 8 wins: tick 17 at 3 HP", () => {
      const acts = lineC(C_CLUTCH_TURN);
      const r = play(acts);
      expectCleanWin(r);
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(3);
      // Pure race until the Spine shows the shift; the one clutch turn comes after the turn-6 preview.
      expect(Object.keys(acts).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, C_CLUTCH_TURN]);
      // The very first heavy orb shields the first doubled hit, then every beat after.
      expect(r.playerShields).toEqual([
        [11, 3],
        [14, 3],
        [17, 3],
      ]);
      expect(r.rivalHits.filter(([t]) => t >= 11)).toEqual([
        [11, 6, 3],
        [14, 6, 3],
        [17, 6, 3],
      ]);
    });

    it("LINE C anticipating early (brace on turn 5, the beat's other phase) also wins: tick 17 at 3 HP", () => {
      const r = play(lineC(5));
      expectCleanWin(r);
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(3);
    });

    it.each([6, 7, 9, 10])("LINE C bracing OFF the beat (turn %i) shields the wrong ticks and dies on tick 14", (turn) => {
      const r = play(lineC(turn));
      expect(r.playerShields.length).toBeGreaterThan(0);
      expect(r.playerShields.every(([t]) => t % 3 !== 2)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
    });

    it("LINE C bracing a beat late (turn 11) eats the full tick-11 6-hit and can only trade down to 0 HP", () => {
      const r = play(lineC(11));
      expect(r.trace).toContain("t11 enemy hits 6 (blocked 0)");
      expect(r.final.player.hp).toBe(0);
    });

    it("the own-switchyard elbow flip happens on a LOADED elbow (orb kept) for exactly 1 mana", () => {
      let s = freshState();
      const acts = LINE_B_MACHINE;
      while (s.turn < 11) {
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
      // A shields on the Overclock beat from tick 8, before the shift; C races and braces only after it.
      expect(a.playerShields[0][0]).toBe(8);
      expect(c.playerShields[0][0]).toBe(11);
      expect(a.trace.join("\n")).not.toBe(c.trace.join("\n"));
    });
  });
});
