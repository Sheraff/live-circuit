import { describe, expect, it } from "vitest";
import {
  canRotatePiece,
  flipPiece,
  placePiece,
  removePiece,
  rotatePiece,
} from "../../../engine/actions";
import { flipPose } from "../../../engine/geometry";
import { createCombatState, getBoardCellMap, simulateAhead, stepTick } from "../../../engine/simulation";
import type { ActionResult, CombatState, Direction, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { FLYWHEEL } from "./l05_flywheel";

/** Every line is decided by tick 16 (the Spinner's valve shot); the horizon only guards loops. */
const HORIZON = 24;
const FEED = "l05-feed";
const VALVE = "l05-valve";
const RIVAL_VALVE = "l05-sp-valve";
const SHIFT_TURN = 15;
/** The one winning shot: orb 1's 16 rests in the valve during this action phase only. */
const VALVE_TURN = 15;
const WIN_TICK = 15;
const RIVAL_SHOT_TICK = 16;

type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;
type Act = (s: CombatState) => CombatState;

function freshState(): CombatState {
  return createCombatState(FLYWHEEL, PIECE_DEFS);
}

function pieceOf(state: CombatState, side: "player" | "enemy", id: string) {
  const piece = state[side].board.pieces.find((p) => p.instanceId === id);
  if (!piece) throw new Error(`No ${side} piece "${id}"`);
  return piece;
}

const must =
  (label: string, fn: (s: CombatState) => ActionResult): Act =>
  (s) => {
    const res = fn(s);
    if (!res.ok) throw new Error(`${label} refused on turn ${s.turn}: ${res.reason}`);
    return res.state;
  };

/** Pull the feed pipe (free on an untouched piece). */
const cutByRemove = must("remove feed", (s) => removePiece(s, PIECE_DEFS, FEED));
/** Turn the feed pipe sideways (1M): the core's N output now meets a closed port. */
const cutByRotate = must("rotate feed", (s) => rotatePiece(s, PIECE_DEFS, FEED, 1));
/** The clutch valve: one CCW turn of the loaded valve elbow (out S → out E, into the cannon). */
const popValve = must("pop valve", (s) => rotatePiece(s, PIECE_DEFS, VALVE, 3));
const valveCW = must("valve CW", (s) => rotatePiece(s, PIECE_DEFS, VALVE, 1));
const valveFlip = must("valve flip", (s) => flipPiece(s, PIECE_DEFS, VALVE));

const seq =
  (...acts: Act[]): Act =>
  (s) =>
    acts.reduce((acc, a) => a(acc), s);

const advanceTo = (turn: number, actions: Record<number, Act> = {}) => {
  let s = freshState();
  while (s.turn < turn) {
    const act = actions[s.turn];
    if (act) s = act(s);
    s = stepTick(s, PIECE_DEFS, FLYWHEEL).nextState;
  }
  return s;
};

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  trace: string[];
  playerHits: Hit[];
  rivalHits: Hit[];
  /** Ticks on which an orb clash flashed on the player's 2× cell. */
  playerClashes: number[];
  /** `tick:value` of every player 2× transform. */
  playerDoublings: string[];
  /** Total rival shield gained per tick. */
  rivalShield: Map<number, number>;
}

/** Runs the fight; `actions[turn]` is applied during that turn's action phase (turn n → tick n). */
function play(actions: Record<number, Act> = {}): RunLog {
  let state = freshState();
  const log: RunLog = {
    final: state,
    ticks: 0,
    trace: [],
    playerHits: [],
    rivalHits: [],
    playerClashes: [],
    playerDoublings: [],
    rivalShield: new Map(),
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, FLYWHEEL);
    const t = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick: t, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
        log.trace.push(`t${t} ${e.sourceSide} hits ${e.raw} (blocked ${e.blocked})`);
      }
      if (e.type === "orb_clash" && e.side === "player") {
        log.playerClashes.push(t);
        log.trace.push(`t${t} player clash ${e.cancelledValues.join("+")}`);
      }
      if (e.type === "transform" && e.side === "player") log.playerDoublings.push(`${t}:${e.toValue}`);
      if (e.type === "shield" && e.side === "enemy") log.rivalShield.set(t, (log.rivalShield.get(t) ?? 0) + e.value);
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

const WINNING: Record<number, Act> = { 5: cutByRemove, [VALVE_TURN]: popValve };

describe("Arc 2 · L5 Flywheel", () => {
  it("is tagged as the fifth Arc 2 intro level on an S board", () => {
    expect(FLYWHEEL.id).toBe("arc2-05-flywheel");
    expect(FLYWHEEL.name).toBe("Flywheel");
    expect(FLYWHEEL.subtitle).toBe("Spin it up, pop the valve");
    expect(FLYWHEEL.difficulty).toBe(3);
    expect(FLYWHEEL.arcId).toBe("arc-2");
    expect(FLYWHEEL.levelIndex).toBe(5);
    expect(FLYWHEEL.levelKind).toBe("intro");
    expect([FLYWHEEL.boardWidth, FLYWHEEL.boardHeight]).toEqual([5, 4]);
    expect([FLYWHEEL.playerMaxHp, FLYWHEEL.enemyMaxHp, FLYWHEEL.playerMaxMana]).toEqual([12, 8, 1]);
  });

  describe("legality", () => {
    it("builds both boards with an empty Bin and 1 mana (one paid edit per turn, removal is free)", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(FLYWHEEL.playerStarterPieces.length);
      expect(s.enemy.board.pieces).toHaveLength(FLYWHEEL.enemyInitialPieces.length);
      expect(s.tray).toEqual([]);
      expect(s.player.mana).toBe(1);
    });

    it("pre-builds the 2×2 Overclock ring (Arm + 2 Elbows, no Combiner) and unlocks only the feed and the valve", () => {
      const s = freshState();
      const unlocked = s.player.board.pieces.filter((p) => !p.locked).map((p) => p.instanceId);
      expect(unlocked.sort()).toEqual([FEED, VALVE].sort());
      expect(pieceOf(s, "player", FEED)).toMatchObject({ defId: "straight_pipe", x: 1, y: 2 });
      expect(pieceOf(s, "player", VALVE)).toMatchObject({ defId: "elbow_pipe", x: 2, y: 0, rotation: 1 });
      const defIds = s.player.board.pieces.map((p) => p.defId);
      expect(defIds.filter((d) => d === "overclock_arm")).toHaveLength(1);
      expect(defIds.filter((d) => d === "elbow_pipe")).toHaveLength(2);
      expect(defIds).not.toContain("combiner");
      // The Pulse Core is locked and unprimed: its first 2-orb is born on tick 2.
      const core = pieceOf(s, "player", "l05-core");
      expect(core).toMatchObject({ defId: "pulse_core", locked: true });
      expect(core.cellStates[0].orb).toBeNull();
    });

    it("the feed link is legally cuttable on any turn: pull it (0M) or turn it sideways (1M)", () => {
      for (const turn of [1, 4, 5, 6, 7, 8]) {
        const s = advanceTo(turn);
        const removed = removePiece(s, PIECE_DEFS, FEED);
        expect(removed.ok).toBe(true);
        expect(removed.state.player.mana).toBe(1);
        const check = canRotatePiece(s, PIECE_DEFS, FEED, 1);
        expect(check.ok && check.cost).toBe(1);
      }
    });

    it("builds the rival strictly from real rivalTwin hardware: the Spinner's ring is the same Arm and Elbows", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      for (const spec of FLYWHEEL.enemyInitialPieces) {
        expect(rivalIds.has(spec.defId), spec.defId).toBe(true);
        expect(PIECE_DEFS[spec.defId].owner).toBe("enemy");
      }
      expect(PIECE_DEFS.enemy_overclock_arm.name).toBe(PIECE_DEFS.overclock_arm.name);
      expect(PIECE_DEFS.enemy_elbow.name).toBe(PIECE_DEFS.elbow_pipe.name);
      const used = new Set(FLYWHEEL.enemyInitialPieces.map((p) => p.defId));
      for (const dishonest of ["enemy_multiplier", "enemy_core_doubler", "enemy_boost_cryo", "enemy_combiner"]) {
        expect(used.has(dishonest), dishonest).toBe(false);
      }
    });

    it("the Spinner's ring mirrors the player's ring cell-for-cell across the center gap", () => {
      const s = freshState();
      const pMap = getBoardCellMap(s.player.board, PIECE_DEFS);
      const eMap = getBoardCellMap(s.enemy.board, PIECE_DEFS);
      const flipNS: Record<Direction, Direction> = { N: "S", S: "N", E: "E", W: "W" };
      const ring = [
        [1, 1],
        [1, 0],
        [2, 0],
        [2, 1],
        [0, 1],
      ];
      for (const [x, y] of ring) {
        const p = pMap.get(`${x},${y}`)!;
        const e = eMap.get(`${x},${FLYWHEEL.boardHeight - 1 - y}`)!;
        expect(e.cellDef.kind, `(${x},${y})`).toBe(p.cellDef.kind);
        for (const d of ["N", "E", "S", "W"] as const) expect(e.ports[flipNS[d]], `(${x},${y}) ${d}`).toBe(p.ports[d]);
      }
    });

    it("has exactly one scripted shift: a rotate of the Spinner's own valve elbow (mirror state kept)", () => {
      expect(FLYWHEEL.scriptedEvents).toHaveLength(1);
      const [shift] = FLYWHEEL.scriptedEvents;
      expect(shift.turn).toBe(SHIFT_TURN);
      expect(shift.action).toEqual({ type: "rotate_piece", instanceId: RIVAL_VALVE, rotation: 0, flipped: true });
      const spec = FLYWHEEL.enemyInitialPieces.find((p) => p.instanceId === RIVAL_VALVE)!;
      expect(spec).toMatchObject({ defId: "enemy_elbow", rotation: 3, flipped: true });
      // Zero removals, zero placements: the Spinner never discards hardware.
      expect(FLYWHEEL.scriptedEvents.every((e) => e.action.type === "rotate_piece")).toBe(true);
    });

    it("the scripted valve really fires on a LOADED elbow, keeps its 16 and discards nothing", () => {
      let s = freshState();
      let fired: ScriptEvent | undefined;
      const pieceCount = s.enemy.board.pieces.length;
      while (s.turn < SHIFT_TURN) {
        expect(pieceOf(s, "enemy", RIVAL_VALVE).rotation).toBe(3);
        const r = stepTick(s, PIECE_DEFS, FLYWHEEL);
        fired ??= r.events.find((e): e is ScriptEvent => e.type === "script_event");
        s = r.nextState;
      }
      const valve = pieceOf(s, "enemy", RIVAL_VALVE);
      expect(valve.rotation).toBe(0);
      expect(valve.flipped).toBe(true);
      expect(valve.cellStates[0].orb?.value).toBe(16);
      expect(s.enemy.board.pieces).toHaveLength(pieceCount);
      expect(fired?.turn).toBe(SHIFT_TURN);
      expect(fired?.actions).toEqual([
        {
          kind: "rotate",
          instanceId: RIVAL_VALVE,
          defId: "enemy_elbow",
          x: 2,
          y: 3,
          fromRotation: 3,
          toRotation: 0,
          fromFlipped: true,
          toFlipped: true,
        },
      ]);
    });

    it("previews the shift on the Time Spine (+3) from turn 12, and its 16-hit (one tile of travel) from turn 14", () => {
      const s12 = advanceTo(SHIFT_TURN - 3);
      const ahead = simulateAhead(s12, PIECE_DEFS, FLYWHEEL, 3);
      expect(ahead.slice(0, 2).some((r) => r.events.some((e) => e.type === "script_event"))).toBe(false);
      expect(ahead[2].events.some((e) => e.type === "script_event")).toBe(true);
      const s14 = advanceTo(RIVAL_SHOT_TICK - 2);
      const ahead14 = simulateAhead(s14, PIECE_DEFS, FLYWHEEL, 3);
      expect(ahead14).toHaveLength(3);
      const shot = ahead14[2].events.find((e) => e.type === "damage" && e.sourceSide === "enemy");
      expect(shot).toMatchObject({ raw: 16, blocked: 0 });
    });
  });

  describe("loop math", () => {
    it("with the feed cut, orb 1 doubles every 4-tick lap: 4 (t4) → 8 (t8) → 16 (t12) → 32 (t16)", () => {
      // Valve held shut; the rival's tick-16 shot ends the fight, so look at the 2× directly.
      const r = play({ 5: cutByRemove });
      expect(r.playerDoublings).toEqual(["4:4", "8:8", "12:16", "16:32"]);
      expect(r.playerClashes).toEqual([]);
      // The 16 rests in the valve elbow during turn 15's action phase — and only then.
      expect(pieceOf(advanceTo(VALVE_TURN, { 5: cutByRemove }), "player", VALVE).cellStates[0].orb?.value).toBe(16);
      for (const turn of [13, 14, 16]) {
        expect(pieceOf(advanceTo(turn, { 5: cutByRemove }), "player", VALVE).cellStates[0].orb, `turn ${turn}`).toBeNull();
      }
    });

    it("the Spinner's pre-seeded ring spins exactly in phase with the player's first orb", () => {
      let s = freshState();
      const doublings: string[] = [];
      for (let t = 1; t <= 14; t++) {
        const r = stepTick(s, PIECE_DEFS, FLYWHEEL);
        for (const e of r.events) if (e.type === "transform" && e.side === "enemy" && e.x === 1 && e.y === 2) doublings.push(`${t}:${e.toValue}`);
        s = r.nextState;
      }
      expect(doublings).toEqual(["4:4", "8:8", "12:16"]);
    });

    it("the Spinner holds a constant ⛨8 on EVERY tick from tick 6 (and on tick 5)", () => {
      const r = play();
      for (let t = 5; t <= RIVAL_SHOT_TICK; t++) expect(r.rivalShield.get(t), `tick ${t}`).toBe(8);
    });
  });

  describe("losing lines", () => {
    it("passive play loses: the connected feed visibly clashes on lap 1 (t8), the ring never exceeds 4", () => {
      const r = play();
      expect(r.playerClashes[0]).toBe(8);
      expect(r.trace).toContain("t8 player clash 2+4");
      expect(r.playerDoublings.every((d) => d.endsWith(":4"))).toBe(true);
      expect(r.playerHits).toEqual([]);
      expect(r.rivalHits).toEqual([{ tick: RIVAL_SHOT_TICK, raw: 16, blocked: 0, hpLoss: 12 }]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(RIVAL_SHOT_TICK);
    });

    it.each([7, 9, 11, 13, 15, 17])("leaving the feed connected loses even with a valve pop on turn %i", (turn) => {
      const r = play({ [turn]: popValve });
      if (turn > 8) expect(r.playerClashes).toContain(8);
      expect(r.playerHits.every((h) => h.raw <= 4 && h.hpLoss === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
    });

    it("single-pass, no loop (feed connected, valve toggled to shoot every 4 on its first visit) loses", () => {
      const toggles: Record<number, Act> = {};
      for (let t = 7; t <= HORIZON; t++) toggles[t] = t % 2 === 1 ? popValve : valveCW;
      const r = play(toggles);
      expect(r.playerHits.length).toBeGreaterThanOrEqual(4);
      for (const h of r.playerHits) expect(h).toMatchObject({ raw: 4, blocked: 4, hpLoss: 0 });
      expect(r.final.outcome).toBe("defeat");
    });

    it.each([
      ["remove", 1],
      ["remove", 3],
      ["remove", 4],
      ["rotate", 2],
      ["rotate", 4],
    ] as const)("cutting the feed too early (%s on turn %i) drops orb 1: the ring stays empty", (how, turn) => {
      const r = play({ [turn]: how === "remove" ? cutByRemove : cutByRotate, [VALVE_TURN]: popValve });
      expect(r.playerDoublings).toEqual([]);
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
    });

    it.each([9, 10, 11, 12])("cutting the feed late (turn %i) lets orb 3 clash orb 1 away: the next 16 is too late", (turn) => {
      for (const valveTurn of [VALVE_TURN, 17]) {
        const r = play({ [turn]: cutByRemove, [valveTurn]: popValve });
        expect(r.playerClashes).toContain(8);
        expect(r.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
        expect(r.final.outcome, `valve turn ${valveTurn}`).toBe("defeat");
        expect(r.ticks).toBe(RIVAL_SHOT_TICK);
      }
    });

    it("firing on lap 1 (turn 7: a 4) bounces off the barrier and empties the ring", () => {
      const r = play({ 5: cutByRemove, 7: popValve });
      expect(r.playerHits).toEqual([{ tick: 7, raw: 4, blocked: 4, hpLoss: 0 }]);
      expect(r.final.outcome).toBe("defeat");
    });

    it("firing on lap 2 (turn 11: an 8) still bounces off the ⛨8 barrier", () => {
      const r = play({ 5: cutByRemove, 11: popValve });
      expect(r.playerHits).toEqual([{ tick: 11, raw: 8, blocked: 8, hpLoss: 0 }]);
      expect(r.final.outcome).toBe("defeat");
    });

    it("spinning too long (waiting for the 32) loses to the Spinner's valve shot on tick 16", () => {
      const r = play({ 5: cutByRemove, 19: popValve });
      expect(r.playerHits).toEqual([]);
      expect(r.rivalHits).toEqual([{ tick: RIVAL_SHOT_TICK, raw: 16, blocked: 0, hpLoss: 12 }]);
      expect(r.final.outcome).toBe("defeat");
    });

    it("an early loaded-elbow turn or a pre-turned (empty) valve loses", () => {
      // Pre-turning the empty valve on turn 14: the 16 arrives from the W, now closed, and spills.
      expect(play({ 5: cutByRemove, 14: popValve }).final.outcome).toBe("defeat");
      // Pre-turning it on turn 1: orb 1 spills on its very first visit.
      const r = play({ 1: popValve, 5: cutByRemove });
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
    });

    it("turning the loaded valve the wrong way (CW into the arm, or a flip) wastes the 16", () => {
      const cw = play({ 5: cutByRemove, [VALVE_TURN]: valveCW });
      expect(cw.playerHits).toEqual([]);
      expect(cw.final.outcome).toBe("defeat");
      const flipped = play({ 5: cutByRemove, [VALVE_TURN]: valveFlip });
      expect(flipped.playerHits).toEqual([]);
      expect(flipped.final.outcome).toBe("defeat");
    });

    it("repetitive per-tick valve toggling (every turn, feed cut) never wins", () => {
      for (const start of [5, 6]) {
        const toggles: Record<number, Act> = { 5: start === 5 ? seq(cutByRemove, popValve) : cutByRemove };
        for (let t = 6; t <= HORIZON; t++) toggles[t] = (t - start) % 2 === 0 ? popValve : valveCW;
        expect(play(toggles).final.outcome, `start ${start}`).toBe("defeat");
      }
    });
  });

  describe("winning line", () => {
    it("the clutch valve on turn 15 keeps the 16 inside the elbow and costs exactly 1M", () => {
      const s = advanceTo(VALVE_TURN, { 5: cutByRemove });
      const before = pieceOf(s, "player", VALVE).cellStates[0].orb;
      expect(before?.value).toBe(16);
      const check = canRotatePiece(s, PIECE_DEFS, VALVE, 3);
      expect(check.ok && check.cost).toBe(1);
      const after = popValve(s);
      expect(pieceOf(after, "player", VALVE).rotation).toBe(0);
      expect(pieceOf(after, "player", VALVE).cellStates[0].orb).toEqual(before);
      expect(after.player.mana).toBe(0);
    });

    it.each([
      ["pull the pipe (0M) on turn 5", { 5: cutByRemove }],
      ["pull the pipe (0M) on turn 6", { 6: cutByRemove }],
      ["turn the pipe (1M) on turn 5", { 5: cutByRotate }],
      ["turn the pipe (1M) on turn 6", { 6: cutByRotate }],
    ] as const)("cut the feed (%s) + pop the valve on turn 15: a 16 one-shot KO on tick 15", (_label, cut) => {
      const r = play({ ...cut, [VALVE_TURN]: popValve });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(WIN_TICK);
      expect(r.ticks).toBeGreaterThanOrEqual(10);
      expect(r.ticks).toBeLessThanOrEqual(16);
      expect(r.playerHits).toEqual([{ tick: WIN_TICK, raw: 16, blocked: 8, hpLoss: 8 }]);
      expect(r.playerClashes).toEqual([]);
      expect(r.rivalHits).toEqual([]);
      expect(r.final.player.hp).toBe(12);
      expect(r.final.enemy.hp).toBe(0);
    });

    it.each([7, 8])("cutting on turn %i admits a harmless second train: same single 16 on tick 15, no shortcut", (turn) => {
      const intended = play(WINNING).trace;
      const r = play({ [turn]: cutByRemove, [VALVE_TURN]: popValve });
      expect(r.playerDoublings).toContain("6:4");
      expect(r.final.outcome).toBe("victory");
      expect(r.trace).toEqual(intended);
    });
  });

  describe("exhaustive live-edit search", () => {
    /*
     * Every orb comes from the locked Pulse Core, whose only output is the feed cell (1,2), and the
     * locked cannon's only input is the valve cell (2,0) (its other neighbours are locked or
     * off-board). So the fight is fully decided by what sits on those two cells: this search tries
     * every edit of the two loose pieces on those cells — rotate CW/CCW, flip, pull, re-place in any
     * pose, swap — up to two per turn, deduplicating identical states.
     */
    const CELLS = [
      { x: 1, y: 2 },
      { x: 2, y: 0 },
    ];
    const ROTS: Rotation[] = [0, 1, 2, 3];

    /** In-place re-orientations reachable with ≤ 3 rotate/flip clicks (the first costs 1M, the rest are free). */
    const ORIENT_OPS: { label: string; run: (s: CombatState, id: string) => ActionResult }[] = [
      { label: "cw", run: (s, id) => rotatePiece(s, PIECE_DEFS, id, 1) },
      { label: "ccw", run: (s, id) => rotatePiece(s, PIECE_DEFS, id, 3) },
      { label: "flip", run: (s, id) => flipPiece(s, PIECE_DEFS, id) },
    ];

    /** Shortest click sequence (per piece kind and start pose) reaching each other in-place pose. */
    const orientPlans = new Map<string, Map<string, string[]>>();

    function orientations(s: CombatState, id: string): { label: string; state: CombatState }[] {
      const piece = pieceOf(s, "player", id);
      const poseOf = (st: CombatState) => {
        const p = pieceOf(st, "player", id);
        return `r${p.rotation}${p.flipped ? "f" : ""}`;
      };
      const start = poseOf(s);
      const planKey = `${piece.defId}@${start}`;
      let plan = orientPlans.get(planKey);
      if (!plan) {
        // Pure pose arithmetic (independent of mana), so the cached plan never misses a pose.
        type Pose = { rotation: Rotation; flipped: boolean };
        const name = (p: Pose) => `r${p.rotation}${p.flipped ? "f" : ""}`;
        const step: Record<string, (p: Pose) => Pose> = {
          cw: (p) => ({ rotation: ((p.rotation + 1) % 4) as Rotation, flipped: p.flipped }),
          ccw: (p) => ({ rotation: ((p.rotation + 3) % 4) as Rotation, flipped: p.flipped }),
          flip: (p) => flipPose(p.rotation, p.flipped),
        };
        plan = new Map<string, string[]>();
        const seen = new Set([start]);
        let frontier: { pose: Pose; ops: string[] }[] = [{ pose: { rotation: piece.rotation, flipped: Boolean(piece.flipped) }, ops: [] }];
        for (let depth = 0; depth < 3; depth++) {
          const next: typeof frontier = [];
          for (const { pose, ops } of frontier)
            for (const op of ORIENT_OPS) {
              const to = step[op.label](pose);
              if (seen.has(name(to))) continue;
              seen.add(name(to));
              plan.set(name(to), [...ops, op.label]);
              next.push({ pose: to, ops: [...ops, op.label] });
            }
          frontier = next;
        }
        orientPlans.set(planKey, plan);
      }
      const out: { label: string; state: CombatState }[] = [];
      for (const [pose, ops] of plan) {
        let st: CombatState | null = s;
        for (const label of ops) {
          const res: ActionResult = ORIENT_OPS.find((o) => o.label === label)!.run(st, id);
          st = res.ok ? res.state : null;
          if (!st) break;
        }
        if (st) out.push({ label: `${id} orient ${pose}`, state: st });
      }
      return out;
    }

    /**
     * One macro edit: re-orient a loose piece in place, pull it, or place a Bin piece on a relevant
     * cell in any pose. (A move is a pull + place: same cost, same dropped orbs, reached at depth 2.)
     */
    function edits(s: CombatState): { label: string; state: CombatState }[] {
      const out: { label: string; state: CombatState }[] = [];
      for (const p of s.player.board.pieces) {
        if (p.locked) continue;
        out.push(...orientations(s, p.instanceId));
        const removed = removePiece(s, PIECE_DEFS, p.instanceId);
        if (removed.ok) out.push({ label: `${p.instanceId} remove`, state: removed.state });
      }
      for (const item of s.tray)
        for (const c of CELLS)
          for (const r of ROTS)
            for (const f of [false, true]) {
              const res = placePiece(s, PIECE_DEFS, item.trayId, c.x, c.y, r, f);
              if (res.ok) out.push({ label: `place ${item.defId} ${c.x},${c.y} r${r}${f ? "f" : ""}`, state: res.state });
            }
      return out;
    }

    /** Pose-normalized board key: world ports + orb + countdown per occupied cell, plus the Bin. */
    function boardKey(s: CombatState): string {
      const cells = [...getBoardCellMap(s.player.board, PIECE_DEFS).values()]
        .map((c) => `${c.x},${c.y}:${c.cellDef.kind}:${c.ports.N}${c.ports.E}${c.ports.S}${c.ports.W}:${c.state.orb?.value ?? "-"}/${c.state.countdown}`)
        .sort()
        .join(";");
      return `${cells}#${s.tray.map((t) => t.defId).sort().join(",")}`;
    }
    const stateKey = (s: CombatState) => `${s.turn}|${s.player.hp}|${s.enemy.hp}|${boardKey(s)}`;

    interface Node {
      state: CombatState;
      path: string[];
    }

    /** All end-of-action-phase states reachable with ≤ 2 macro edits (mana permitting), deduplicated. */
    function phaseEnds(node: Node): Node[] {
      const seen = new Map<string, Node>([[boardKey(node.state) + `|${node.state.player.mana}`, node]]);
      let frontier = [node];
      for (let depth = 0; depth < 2; depth++) {
        const next: Node[] = [];
        for (const n of frontier)
          for (const e of edits(n.state)) {
            const k = boardKey(e.state) + `|${e.state.player.mana}`;
            if (seen.has(k)) continue;
            const child = { state: e.state, path: [...n.path, `T${n.state.turn} ${e.label}`] };
            seen.set(k, child);
            next.push(child);
          }
        frontier = next;
      }
      return [...seen.values()];
    }

    function search() {
      let layer: Node[] = [{ state: freshState(), path: [] }];
      const victories: { tick: number; path: string[]; hits: Hit[] }[] = [];
      const playerHitTicks = new Set<number>();
      let explored = 0;
      while (layer.length > 0) {
        // Mana refreshes and edit bookkeeping resets every tick, so identical boards tick identically.
        const ends = new Map<string, Node>();
        for (const node of layer)
          for (const end of phaseEnds(node)) {
            const k = stateKey(end.state);
            const prev = ends.get(k);
            if (!prev || prev.path.length > end.path.length) ends.set(k, end);
          }
        const byKey = new Map<string, Node>();
        for (const end of ends.values()) {
          const r = stepTick(end.state, PIECE_DEFS, FLYWHEEL);
          explored++;
          const hits: Hit[] = [];
          for (const e of r.events)
            if (e.type === "damage" && e.sourceSide === "player") {
              playerHitTicks.add(end.state.turn);
              hits.push({ tick: end.state.turn, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss });
            }
          if (r.nextState.outcome === "victory") {
            victories.push({ tick: end.state.turn, path: end.path, hits });
            continue;
          }
          if (r.nextState.outcome !== "ongoing") continue;
          const k = stateKey(r.nextState);
          const prev = byKey.get(k);
          if (!prev || prev.path.length > end.path.length) byKey.set(k, { state: r.nextState, path: end.path });
        }
        layer = [...byKey.values()];
        if (layer.some((n) => n.state.turn > HORIZON)) throw new Error("search did not terminate");
      }
      return { victories, playerHitTicks, explored };
    }

    const result = search();

    it("every line is decided by tick 16 and every player hit lands on an ODD tick (the barrier covers them all)", () => {
      expect(result.explored).toBeGreaterThan(1000);
      expect([...result.playerHitTicks].every((t) => t % 2 === 1)).toBe(true);
    });

    it("every win is the same single 16-orb one-shot on tick 15 — nothing wins earlier or later", () => {
      expect(result.victories.length).toBeGreaterThan(0);
      for (const v of result.victories) {
        expect(v.tick, v.path.join(" / ")).toBe(WIN_TICK);
        expect(v.hits, v.path.join(" / ")).toEqual([{ tick: WIN_TICK, raw: 16, blocked: 8, hpLoss: 8 }]);
      }
    });

    it("the fewest edits that win is exactly two: cut the feed (turn 5–8), pop the valve CCW on turn 15", () => {
      const fewest = Math.min(...result.victories.map((v) => v.path.length));
      expect(fewest).toBe(2);
      for (const v of result.victories.filter((w) => w.path.length === 2)) {
        const [cut, valve] = v.path;
        // Any edit of the feed counts as a cut: pull it, turn it sideways, or reverse it (rot 2).
        expect(cut).toMatch(/^T[5-8] l05-feed /);
        // The valve: any pose of the loaded elbow whose output faces E into the cannon — one CCW click
        // (rot 1 → 0), or the same exit reached as a flip + turn (flipped rot 2). Same 1M edit.
        expect(valve).toMatch(new RegExp(`^T${VALVE_TURN} l05-valve orient (r0|r2f)$`));
      }
      // No single edit (or none at all) ever wins.
      expect(result.victories.some((v) => v.path.length < 2)).toBe(false);
    });
  });
});
