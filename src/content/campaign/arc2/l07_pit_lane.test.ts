import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece } from "../../../engine/actions";
import { getPieceCells, rotateCellDef } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { PIT_LANE, PIT_LANE_SHIFT_TURN } from "./l07_pit_lane";

/** Generous horizon: every line here is decided by tick 26. */
const HORIZON = 40;
const SHIFT = PIT_LANE_SHIFT_TURN;
/** The Capacitor's slams: raw 2 + 2 + 2, released every 3 ticks — THE BEAT (≡ 0 mod 3). */
const SLAMS = [9, 12, 15, 18, 21, 24];
const CAPACITOR = "pl-capacitor";
const SWITCH = "pl-b-switch";
const RAIL = "pl-a-rail";

type Act = (s: CombatState) => CombatState;
type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;

function freshState(): CombatState {
  return createCombatState(PIT_LANE, PIECE_DEFS);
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

/** Moves the player piece anchored at (fx, fy) to (tx, ty) in a new pose: one edit, 1 mana. */
const moveTo =
  (fx: number, fy: number, tx: number, ty: number, rotation: Rotation, flipped = false): Act =>
  (s) => {
    const res = movePiece(s, PIECE_DEFS, pieceAt(s, fx, fy).instanceId, tx, ty, rotation, flipped);
    if (!res.ok) throw new Error(`Turn ${s.turn}: move (${fx}, ${fy}) → (${tx}, ${ty}) refused: ${res.reason}`);
    return res.state;
  };

/** Removes the player piece anchored at (x, y) back to the Bin (free). */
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

/** Merges action scripts; acts on the same turn run in argument order. */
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
  playerHits: Array<[tick: number, raw: number]>;
  playerShields: Array<[tick: number, value: number]>;
  rivalHits: Array<[tick: number, raw: number, blocked: number]>;
  playerTransforms: Array<Extract<TickEvent, { type: "transform" }> & { tick: number }>;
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
    playerTransforms: [],
    scriptEvents: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, PIT_LANE);
    const t = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        log.trace.push(`t${t} ${e.sourceSide} hits ${e.raw} (blocked ${e.blocked})`);
        if (e.sourceSide === "player") log.playerHits.push([t, e.raw]);
        else log.rivalHits.push([t, e.raw, e.blocked]);
      }
      if (e.type === "shield" && e.side === "player") {
        log.trace.push(`t${t} player shield ${e.value}`);
        log.playerShields.push([t, e.value]);
      }
      if (e.type === "transform" && e.side === "player") log.playerTransforms.push({ ...e, tick: t });
      if (e.type === "script_event") log.scriptEvents.push(e);
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

/**
 * Lays `parts` in order, each as soon as the turn's mana allows (a part never jumps the queue),
 * starting on turn `start`.
 */
function timedBuild(parts: Array<[cost: number, act: Act]>, start = 1): Record<number, Act> {
  const out: Record<number, Act> = {};
  const queue = [...parts];
  for (let t = start; queue.length > 0; t++) {
    let mana = PIT_LANE.playerMaxMana;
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

// ---------------------------------------------------------------------------
// Machines (player board flows North; y=0 is the front row; seeds: Pulse (1,4), Heavy (3,4))
// ---------------------------------------------------------------------------

/**
 * Count line: every momentum tile on the Pulse.
 *   Pulse (1,4) → Rail Spur (1,3)/(1,2) → Momentum Rail (1,1) → Bend (1,0, S → E) → Bend (2,0, W → S)
 *   → Rail Cannon (2,1, in N): 2 → 3 → 5 → 8 → 12 → 17, every 2 ticks from tick 6.
 */
const COUNT_PARTS: Array<[number, Act]> = [
  [2, place("momentum_bar", 1, 3)],
  [1, place("momentum_straight", 1, 1)],
  [1, place("momentum_elbow", 1, 0)],
  [1, place("momentum_elbow", 2, 0, 1)],
  [2, place("rail_cannon", 2, 1, 2)],
];
/** Overclocked shield: Heavy (3,4) → Overclock Arm (2× at (3,3), elbow (3,2) out E) → Aegis Clamp (4,2): 6 on the beat. */
const ARM_SHIELD_PARTS: Array<[number, Act]> = [
  [3, place("overclock_arm", 3, 3, 3)],
  [2, place("aegis_clamp", 4, 2, 1)],
];

/** LINE A — count engine + Overclocked shield (static: no edit after turn 4). */
const LINE_A = timedBuild([...COUNT_PARTS, ...ARM_SHIELD_PARTS]);

/**
 * LINE B — Overclock engine + momentum shield (static):
 *   Pulse (1,4) → Rail Spur (1,3)/(1,2) → Bend (1,1, S → E) → Overclock Arm (2× at (2,1) in W, out N;
 *   elbow (2,0) out W) → Rail Cannon (1,0, in E): (2 + 1 + 2 + 3) × 2 = 16, every 2 ticks from tick 6.
 *   Heavy (3,4) → Momentum Rail (3,3) → Bend (3,2, S → E) → Aegis Clamp (4,2): 3 → 4 → 6 on the beat.
 */
const LINE_B = timedBuild([
  [2, place("momentum_bar", 1, 3)],
  [1, place("momentum_elbow", 1, 1)],
  [1, place("momentum_straight", 3, 3)],
  [3, place("overclock_arm", 2, 1, 1, true)],
  [1, place("momentum_elbow", 3, 2)],
  [2, place("rail_cannon", 1, 0, 3)],
  [2, place("aegis_clamp", 4, 2, 1)],
]);

/**
 * LINE B′ — Overclock engine + Rail Spur shield (static):
 *   Pulse (1,4) → Rail (1,3) → Bend (1,2, S → E) → Bend (2,2, W → N) → Overclock Arm (2× at (2,1),
 *   elbow (2,0) out E) → Rail Cannon (3,0, in W): (2 + 1 + 2 + 3) × 2 = 16.
 *   Heavy (3,4) → Rail Spur (3,3)/(3,2) → Aegis Clamp (3,1): 3 → 4 → 6 on the beat.
 */
const LINE_B_PRIME = timedBuild([
  [1, place("momentum_straight", 1, 3)],
  [1, place("momentum_elbow", 1, 2)],
  [1, place("momentum_elbow", 2, 2, 1, true)],
  [3, place("overclock_arm", 2, 1, 3)],
  [2, place("rail_cannon", 3, 0, 1)],
  [2, place("momentum_bar", 3, 3)],
  [2, place("aegis_clamp", 3, 1)],
]);

/** The count line plus the Arc 1 reflex: Heavy → Aegis Clamp (3,3) — 3 on ticks 4, 7, 10… (off the beat). */
const REFLEX = timedBuild([...COUNT_PARTS, [2, place("aegis_clamp", 3, 3)]]);

/**
 * LINE C — adaptive re-tune: the reflex build, then ONE clutch turn when the Spine shows the
 * Capacitor: move the clamp (3,3) → (4,2) (1 mana) and slot the Overclock Arm into (3,3) (3 mana).
 */
const lineC = (clutchTurn: number) =>
  merge(REFLEX, { [clutchTurn]: seq(moveTo(3, 3, 4, 2, 1), place("overclock_arm", 3, 3, 3)) });

/**
 * Greedy line (zero shield): ALL amplifiers on the Pulse, doubled last.
 *   Pulse (1,4) → Rail Spur (1,3)/(1,2) → Rail (1,1) → Bend (1,0, S → E) → Bend (2,0, W → S) →
 *   Overclock Arm (2× at (2,1) in N, elbow (3,1) out N) → Rail Cannon (3,0): (2 + 15) × 2 = 34.
 */
const GREEDY: Record<number, Act> = {
  1: seq(place("momentum_bar", 1, 3), place("momentum_straight", 1, 1), place("momentum_elbow", 1, 0)),
  2: seq(place("momentum_elbow", 2, 0, 1), place("overclock_arm", 2, 1, 2, true)),
  3: place("rail_cannon", 3, 0),
};

/**
 * LINE D — Overclock swap: run the greedy 34-line, then move the Arm from the offense onto the
 * Heavy (3,3), move the cannon up to (2,1) and drop the clamp at (4,2) — 4 mana, one turn.
 */
const lineD = (swapTurn: number) =>
  merge(GREEDY, {
    [swapTurn]: seq(moveTo(2, 1, 3, 3, 3), moveTo(3, 0, 2, 1, 2), place("aegis_clamp", 4, 2, 1)),
  });

/** Greedy line + the Arc 1 reflex Heavy → Aegis Clamp (3,3): a flat 3-shield off the beat. */
const GREEDY_FLAT = merge(GREEDY, { 3: place("aegis_clamp", 3, 3) });

/** Greedy line + a cheap 3-shield RE-TIMED onto the beat (remove + re-place the Heavy on turn `rephaseTurn`). */
const greedyRetimed = (clampTurn: number, rephaseTurn: number) =>
  merge(
    GREEDY,
    { [clampTurn]: place("aegis_clamp", 3, 3) },
    { [rephaseTurn]: seq(removeAt(3, 4), place("heavy_core", 3, 4)) },
  );

/**
 * Micro exploit: the re-timed greedy line ALSO turns its tick-12 34-hit into a 34-shield (move the
 * clamp to the end of the line on turn 12, put everything back on turn 13).
 */
const GREEDY_MICRO = merge(greedyRetimed(3, 6), {
  12: seq(removeAt(3, 0), moveTo(3, 3, 3, 0, 0)),
  13: seq(moveTo(3, 0, 3, 3, 0), place("rail_cannon", 3, 0)),
});

/** The count line with no shield at all. */
const COUNT_ONLY = timedBuild(COUNT_PARTS);

function expectCleanWin(r: RunLog) {
  expect(r.final.outcome).toBe("victory");
  expect(r.ticks).toBeGreaterThanOrEqual(18);
  expect(r.ticks).toBeLessThanOrEqual(26);
  expect(r.final.player.hp).toBeGreaterThanOrEqual(3);
  expect(r.final.enemy.hp).toBe(0);
}

const shieldTicks = (r: RunLog) => r.playerShields.map(([t]) => t);

// ---------------------------------------------------------------------------

describe("Arc 2 · L7 Pit Lane ★", () => {
  it("is tagged as Arc 2's mid-arc open milestone on an M (5×5) board", () => {
    expect(PIT_LANE.id).toBe("arc2-07-pit-lane");
    expect(PIT_LANE.name).toBe("Pit Lane");
    expect(PIT_LANE.subtitle).toBe("Count or value");
    expect(PIT_LANE.arcId).toBe("arc-2");
    expect(PIT_LANE.levelIndex).toBe(7);
    expect(PIT_LANE.levelKind).toBe("mid");
    expect(PIT_LANE.difficulty).toBe(3);
    expect([PIT_LANE.boardWidth, PIT_LANE.boardHeight]).toEqual([5, 5]);
    expect(PIT_LANE.isLegacyTest).toBeFalsy();
  });

  describe("legality", () => {
    it("builds both boards: two UNLOCKED seeds (a primed Pulse Core, a Heavy Core), 4 mana, 15 vs 140 HP", () => {
      const s = freshState();
      const seeds = s.player.board.pieces;
      expect(seeds).toHaveLength(2);
      expect(seeds[0]).toMatchObject({ defId: "pulse_core", x: 1, y: 4, rotation: 0 });
      expect(seeds[0].cellStates[0].orb?.value).toBe(2);
      expect(seeds[1]).toMatchObject({ defId: "heavy_core", x: 3, y: 4, rotation: 0 });
      for (const seed of seeds) expect(seed.locked).toBeFalsy();
      expect(s.player.board.blockedCells ?? []).toEqual([]);
      expect(s.enemy.board.pieces).toHaveLength(PIT_LANE.enemyInitialPieces.length);
      expect(s.player.mana).toBe(4);
      expect(s.player.hp).toBe(15);
      expect(s.enemy.hp).toBe(140);
    });

    it("offers a curated 9-card Bin: the Arc 2 kit (≤ 3 Bends, first Rail Spur) plus Arc 1 basics, no Combiner", () => {
      const bin = PIT_LANE.playerTrayDefIds;
      expect(bin).toHaveLength(9);
      expect(bin.filter((id) => id === "momentum_elbow").length).toBeLessThanOrEqual(3);
      expect(PIECE_DEFS["momentum_bar"].name).toBe("Rail Spur");
      for (const id of [
        "momentum_bar",
        "momentum_straight",
        "momentum_elbow",
        "skim_pipe",
        "overclock_arm",
        "splitter_wedge",
        "rail_cannon",
        "aegis_clamp",
      ]) {
        expect(bin).toContain(id);
      }
      // One cannon, one clamp: every amplifier goes into offense OR into the beat shield.
      expect(bin.filter((id) => id === "rail_cannon")).toHaveLength(1);
      expect(bin.filter((id) => id === "aegis_clamp")).toHaveLength(1);
      // Held back: the Combiner (the Heavy would ride the Pulse's momentum line), later-arc kit, extra cores.
      for (const held of [
        "combiner",
        "flywheel_base",
        "capacitor",
        "cap_elbow",
        "cryo_rail",
        "armor_block",
        "crossover_bridge",
        "pulse_core",
        "heavy_core",
        "booster_coil",
      ]) {
        expect(bin).not.toContain(held);
      }
      const playerIds = new Set(PLAYER_PIECES.map((d) => d.id));
      for (const id of bin) expect(playerIds.has(id), id).toBe(true);
    });

    it("builds the Pit Boss strictly from honest rivalTwin hardware, the Capacitor included", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const placed = PIT_LANE.scriptedEvents.flatMap((e) =>
        e.action.type === "place_piece" ? [e.action.piece.defId] : [],
      );
      const used = new Set([...PIT_LANE.enemyInitialPieces.map((p) => p.defId), ...placed]);
      const twinOf: Record<string, string> = {
        enemy_emitter: "pulse_core",
        enemy_momentum_straight: "momentum_straight",
        enemy_momentum_elbow: "momentum_elbow",
        enemy_elbow: "elbow_pipe",
        enemy_cannon: "rail_cannon",
        enemy_capacitor: "capacitor",
      };
      expect([...used].sort()).toEqual(Object.keys(twinOf).sort());
      for (const id of used) {
        expect(rivalIds.has(id), id).toBe(true);
        expect(PIECE_DEFS[id].owner).toBe("enemy");
        const base = PIECE_DEFS[twinOf[id]];
        expect(PIECE_DEFS[id].name, id).toBe(base.name);
        expect(PIECE_DEFS[id].cells).toHaveLength(base.cells.length);
      }
      // The Capacitor is the TRUE 180° twin of the player's (not the legacy W/E enemy_accumulator).
      expect(used.has("enemy_accumulator")).toBe(false);
      expect(PIECE_DEFS["enemy_capacitor"].cells).toEqual(
        PIECE_DEFS["capacitor"].cells.map((c) => rotateCellDef(c, 2)),
      );
    });

    it("bolts the Capacitor at (1,1): banks from N (the West core) and E (the switch), releases S into the cannon", () => {
      let s = freshState();
      while (s.turn < SHIFT) s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState;
      const cap = s.enemy.board.pieces.find((p) => p.instanceId === CAPACITOR)!;
      const [cell] = getPieceCells(cap, PIECE_DEFS[cap.defId]);
      expect({ x: cell.x, y: cell.y, kind: cell.cellDef.kind }).toEqual({ x: 1, y: 1, kind: "accumulator" });
      expect(cell.ports).toMatchObject({ N: "input", E: "input", S: "output" });
      expect(cell.cellDef.accumulator?.releaseEvery).toBe(3);
      expect(s.enemy.board.pieces.find((p) => p.instanceId === "pl-a-gun")).toMatchObject({ x: 1, y: 2 });
      const sw = s.enemy.board.pieces.find((p) => p.instanceId === SWITCH)!;
      const [swCell] = getPieceCells(sw, PIECE_DEFS[sw.defId]);
      expect(swCell.ports).toMatchObject({ N: "input", W: "output" });
    });
  });

  describe("the Pit Boss's rhythm and its one scripted shift", () => {
    it("PHASE 1 swarm: two grace ticks, then ONE 3-hit on every tick (3–6) — spread across beats, never stacked", () => {
      const r = play();
      expect(r.rivalHits.filter(([t]) => t <= 8)).toEqual([
        [3, 3, 0],
        [4, 3, 0],
        [5, 3, 0],
        [6, 3, 0],
      ]);
      const ticks = r.rivalHits.map(([t]) => t);
      expect(new Set(ticks).size).toBe(ticks.length);
    });

    it("PHASE 2: the Capacitor banks the raw 2-orbs (2 + 2 + 2) and slams 6 on ticks 9, 12, 15… only", () => {
      // A shielded line survives long enough to watch the whole slam train.
      const r = play(LINE_A);
      expect(r.ticks).toBe(22);
      expect(r.rivalHits.filter(([t]) => t > 6).map(([t, raw]) => [t, raw])).toEqual(
        SLAMS.filter((t) => t <= 22).map((t) => [t, 6]),
      );
      let s = freshState();
      const charges: number[] = [];
      const releases: Array<[number, number]> = [];
      for (let t = 1; t <= 11; t++) {
        const res = stepTick(s, PIECE_DEFS, PIT_LANE);
        for (const e of res.events) {
          if (e.type === "accumulate_charge" && e.side === "enemy") charges.push(e.addedValue);
          if (e.type === "accumulate_release" && e.side === "enemy") releases.push([t, e.value]);
        }
        // Keep the passive player alive so the bank can be watched past the first slam.
        s = { ...res.nextState, player: { ...res.nextState.player, hp: PIT_LANE.playerMaxHp }, outcome: "ongoing" };
      }
      expect(charges).toEqual([2, 2, 2, 2, 2, 2]);
      expect(releases).toEqual([
        [8, 6],
        [11, 6],
      ]);
    });

    it("has exactly one shift, on turn 6: pull the rail, bolt on the Capacitor, swing the switch", () => {
      expect([...new Set(PIT_LANE.scriptedEvents.map((e) => e.turn))]).toEqual([SHIFT]);
      expect(new Set(PIT_LANE.scriptedEvents.map((e) => e.announcement)).size).toBe(1);
      const r = play(LINE_A);
      expect(r.scriptEvents).toHaveLength(1);
      const [ev] = r.scriptEvents;
      expect(ev.turn).toBe(SHIFT);
      expect(ev.actions).toEqual([
        { kind: "remove", instanceId: RAIL, defId: "enemy_momentum_straight", x: 1, y: 1, rotation: 0 },
        { kind: "place", instanceId: CAPACITOR, defId: "enemy_capacitor", x: 1, y: 1, rotation: 0 },
        {
          kind: "rotate",
          instanceId: SWITCH,
          defId: "enemy_elbow",
          x: 2,
          y: 1,
          fromRotation: 0,
          toRotation: 0,
          fromFlipped: true,
        },
      ]);
      // The Capacitor stays for good: the rail is the one and only removal.
      expect(
        PIT_LANE.scriptedEvents.filter((e) => e.action.type === "remove_piece").map((e) => e.action),
      ).toEqual([{ type: "remove_piece", instanceId: RAIL }]);
    });

    it("zero pity / zero loaded removal: every scripted removal pulls an EMPTY piece (it never discards an orb)", () => {
      const removals = PIT_LANE.scriptedEvents.filter((e) => e.action.type === "remove_piece");
      expect(removals.length).toBeGreaterThan(0);
      for (const ev of removals) {
        const id = (ev.action as { instanceId: string }).instanceId;
        let s = freshState();
        while (s.turn < ev.turn - 1) s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState;
        // The last tick before the script, run WITHOUT scripts: the board the removal acts on.
        const before = stepTick(s, PIECE_DEFS).nextState;
        const piece = before.enemy.board.pieces.find((p) => p.instanceId === id);
        expect(piece, id).toBeDefined();
        for (const c of piece!.cellStates) {
          expect(c.orb).toBeNull();
          expect(c.secondaryOrb ?? null).toBeNull();
          expect(c.storedValue ?? 0).toBe(0);
        }
      }
      // …and no rival orb ever vanishes: no spill, no clash on the Pit Boss's board.
      let s = freshState();
      for (let t = 1; t <= 24; t++) {
        const res = stepTick(s, PIECE_DEFS, PIT_LANE);
        expect(
          res.events.filter((e) => (e.type === "orb_spill" || e.type === "orb_clash") && e.side === "enemy"),
          `tick ${t}`,
        ).toEqual([]);
        s = res.nextState;
        s = { ...s, player: { ...s.player, hp: PIT_LANE.playerMaxHp }, outcome: "ongoing" };
      }
    });

    it("telegraphs the shift on the Time Spine's +3 slot from turn 3, and the first slam (6) at +3 on turn 7", () => {
      const hasScript = (rs: ReturnType<typeof simulateAhead>) =>
        rs.some((r) => r.events.some((e) => e.type === "script_event"));
      let s = freshState();
      s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState; // turn 2
      expect(hasScript(simulateAhead(s, PIECE_DEFS, PIT_LANE, 3))).toBe(false);
      s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState; // turn 3
      const ahead3 = simulateAhead(s, PIECE_DEFS, PIT_LANE, 3);
      expect(hasScript(ahead3.slice(0, 2))).toBe(false);
      expect(hasScript(ahead3.slice(2))).toBe(true);
      while (s.turn < 7) s = stepTick(s, PIECE_DEFS, PIT_LANE).nextState;
      expect(s.outcome).toBe("ongoing");
      const ahead7 = simulateAhead(s, PIECE_DEFS, PIT_LANE, 3);
      const rivalDamage = (r: (typeof ahead7)[number]) =>
        r.events.filter((e) => e.type === "damage" && e.sourceSide === "enemy");
      expect(ahead7.slice(0, 2).flatMap(rivalDamage)).toEqual([]);
      expect(rivalDamage(ahead7[2])).toEqual([expect.objectContaining({ raw: 6 })]);
    });
  });

  describe("losing lines (anti-cheese)", () => {
    it("passive play dies on tick 9 (12 swarm + the first 6-slam) without scratching the Pit Boss", () => {
      const r = play();
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
      expect(r.final.enemy.hp).toBe(140);
    });

    it("zero-shield greed: ANY clampless board dies on tick 9 — the Pit Boss's damage ignores your machine", () => {
      for (const acts of [GREEDY, COUNT_ONLY]) {
        const r = play(acts);
        expect(r.playerShields).toEqual([]);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(9);
      }
    });

    it("the greediest line (Spur → Rail → Bend → Bend → Overclock: 34s) has dealt only 34 when it dies on tick 9", () => {
      const r = play(GREEDY);
      expect(r.playerHits).toEqual([[8, 34]]);
      expect(r.final.enemy.hp).toBe(106);
      // Add first, double last: (2 + 1 + 2 + 3 + 4 + 5) × 2.
      const big = r.playerTransforms.find((e) => e.toValue === 34)!;
      expect(r.playerTransforms.filter((e) => e.orbId === big.orbId).map((e) => e.toValue)).toEqual([
        3, 5, 8, 12, 17, 34,
      ]);
    });

    it("flat weak defense: greed + the Arc 1 reflex (Heavy → Aegis Clamp, 3 on ticks 4, 7…) misses the beat and dies on tick 9", () => {
      const r = play(GREEDY_FLAT);
      expect(shieldTicks(r)).toEqual([4, 7]);
      expect(r.rivalHits.find(([t]) => t === 9)).toEqual([9, 6, 0]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
    });

    it.each([
      [3, 6],
      [4, 3],
    ])(
      "greed + a cheap 3-shield RE-TIMED onto the beat (clamp turn %i, Heavy re-placed turn %i) dies on tick 12, the Pit Boss far from dead",
      (clampTurn, rephaseTurn) => {
        const r = play(greedyRetimed(clampTurn, rephaseTurn));
        const late = r.playerShields.filter(([t]) => t >= 9);
        expect(late.length).toBeGreaterThan(0);
        expect(late.every(([t, v]) => t % 3 === 0 && v === 3)).toBe(true);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(12);
        expect(r.final.enemy.hp).toBeGreaterThanOrEqual(38);
      },
    );

    it("micro exploit: the re-timed greed that ALSO spends its tick-12 34-hit as a shield only lasts to tick 15", () => {
      const r = play(GREEDY_MICRO);
      expect(r.playerShields).toContainEqual([12, 34]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
      expect(r.final.enemy.hp).toBeGreaterThan(0);
    });

    it("LINE C's reflex build WITHOUT its clutch turn (count line + off-beat clamp) dies on tick 9", () => {
      const r = play(REFLEX);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
    });

    it.each([8, 9])("re-tuning a turn too late (turn %i) misses the first slam and dies on tick 9", (turn) => {
      for (const acts of [lineC(turn), lineD(turn)]) {
        const r = play(acts);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(9);
      }
    });
  });

  describe("winning machines", () => {
    it("LINE A (count engine + Overclocked shield) wins untouched once built", () => {
      const r = play(LINE_A);
      expectCleanWin(r);
      expect(r.ticks).toBe(22);
      expect(r.final.player.hp).toBe(6);
      expect(Math.max(...Object.keys(LINE_A).map(Number))).toBeLessThanOrEqual(4);
      // Every momentum tile on the Pulse: 17s from tick 6.
      expect(r.playerHits[0]).toEqual([6, 17]);
      expect(r.playerHits.every(([, raw]) => raw === 17)).toBe(true);
      // The Overclock Arm doubles the HEAVY into a 6-shield on every beat.
      expect(r.playerShields.every(([t, v]) => t % 3 === 0 && v === 6)).toBe(true);
      expect(r.rivalHits.filter(([t]) => t >= 9)).toEqual(
        SLAMS.filter((t) => t <= r.ticks).map((t) => [t, 6, 6]),
      );
    });

    it("LINE B (Overclock engine + momentum shield) wins untouched", () => {
      const r = play(LINE_B);
      expectCleanWin(r);
      expect(r.ticks).toBe(22);
      expect(r.final.player.hp).toBe(6);
      expect(r.playerHits.every(([, raw]) => raw === 16)).toBe(true);
      expect(r.playerShields.every(([t, v]) => t % 3 === 0 && v === 6)).toBe(true);
      // The 2× sits on the PULSE this time: 8 → 16 at (2,1).
      expect(r.playerTransforms.some((e) => e.x === 2 && e.y === 1 && e.fromValue === 8 && e.toValue === 16)).toBe(
        true,
      );
    });

    it("LINE B′ (Overclock engine + Rail Spur shield) wins untouched", () => {
      const r = play(LINE_B_PRIME);
      expectCleanWin(r);
      expect(r.playerHits.every(([, raw]) => raw === 16)).toBe(true);
      expect(r.playerShields.every(([t, v]) => t % 3 === 0 && v === 6)).toBe(true);
    });

    it.each([4, 5, 6, 7])("LINE C (adaptive re-tune) with its ONE clutch turn on turn %i wins", (turn) => {
      const r = play(lineC(turn));
      expectCleanWin(r);
      expect(r.ticks).toBe(22);
      expect(r.final.player.hp).toBe(6);
      // Off the beat before the clutch (from turn 5, the reflex has already soaked the tick-4 swarm hit),
      // on the beat after it.
      expect(r.playerShields[0]).toEqual(turn >= 5 ? [4, 3] : [6, 6]);
      expect(r.playerShields.filter(([t]) => t >= 9).every(([t, v]) => t % 3 === 0 && v === 6)).toBe(true);
      expect(r.rivalHits.filter(([t]) => t >= 9).every(([, raw, blocked]) => raw === 6 && blocked === 6)).toBe(true);
    });

    it.each([6, 7])("LINE D (Overclock swap on turn %i: the Arm moves from offense to the Heavy) wins", (turn) => {
      const r = play(lineD(turn));
      expectCleanWin(r);
      expect(r.final.player.hp).toBe(3);
      // The pivot lands before the first 34 ever fires: the in-flight orb leaves through the moved cannon as a 17.
      expect(r.playerHits.some(([, raw]) => raw === 34)).toBe(false);
      expect(r.playerHits.every(([, raw]) => raw === 17)).toBe(true);
      expect(r.playerShields.every(([t, v]) => t % 3 === 0 && v === 6)).toBe(true);
    });

    it("LINE A tolerates natural build orders: every order of its seven parts, started on turns 1–2, wins in 18–26", () => {
      const parts = [...COUNT_PARTS, ...ARM_SHIELD_PARTS];
      const perms: Array<typeof parts> = [];
      const permute = (rest: typeof parts, acc: typeof parts) => {
        if (rest.length === 0) {
          perms.push(acc);
          return;
        }
        rest.forEach((p, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, p]));
      };
      permute(parts, []);
      expect(perms).toHaveLength(5040);
      let worstHp = Infinity;
      let latest = 0;
      for (const start of [1, 2]) {
        for (const order of perms) {
          const r = play(timedBuild(order, start));
          expect(r.final.outcome, `start ${start}`).toBe("victory");
          worstHp = Math.min(worstHp, r.final.player.hp);
          latest = Math.max(latest, r.ticks);
        }
      }
      expect(latest).toBeLessThanOrEqual(26);
      expect(worstHp).toBeGreaterThanOrEqual(3);
    }, 20_000);

    it("the winning machines are genuinely distinct: where the 2× goes (Heavy vs Pulse) and when the beat shield arrives", () => {
      const a = play(LINE_A);
      const b = play(LINE_B);
      const c = play(lineC(6));
      const d = play(lineD(6));
      const doubledAt = (r: RunLog) =>
        r.playerTransforms.find((e) => e.tick >= 12 && e.toValue === e.fromValue * 2 && !e.momentumStreak)?.fromValue;
      // Count engine doubles the Heavy's 3 (a shield); value engine doubles the Pulse's 8 (a hit).
      expect(doubledAt(a)).toBe(3);
      expect(doubledAt(b)).toBe(8);
      // A and B shield on the beat from tick 6; C shields off the beat first (tick 4), then re-tunes;
      // D starts greedy (no shield at all) and only shields from the first slam.
      expect(shieldTicks(a)[0]).toBe(6);
      expect(shieldTicks(b)[0]).toBe(6);
      expect(shieldTicks(c)[0]).toBe(4);
      expect(shieldTicks(d)[0]).toBe(9);
      expect(new Set([a, b, c, d].map((r) => r.trace.join("\n"))).size).toBe(4);
    });
  });
});
