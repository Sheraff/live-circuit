import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { DIRECTIONS, isPoseEquivalent, transformCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { FEEDBACK } from "./l06_feedback";

const ROTATIONS: Rotation[] = [0, 1, 2, 3];
const HORIZON = 40;
const CORE = { x: 0, y: 3 };
const SPLITTER = { x: 1, y: 2 };
const CANNON = { x: 2, y: 2 };
/** The rival's wall and the tick the intended reactor lands its killing 8. */
const WALL = 4;
const WIN_TICK = 19;

type Act = (s: CombatState) => CombatState;
type DamageEvent = Extract<TickEvent, { type: "damage" }>;

interface Pose {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

const fmtPose = (p: Pose) => `${p.defId}(${p.x},${p.y})r${p.rotation}${p.flipped ? "F" : ""}`;

function freshState(encounter: EncounterDefinition = FEEDBACK): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function trayId(state: CombatState, defId: string): string {
  const item = state.tray.find((t) => t.defId === defId);
  if (!item) throw new Error(`No "${defId}" left in the Bin`);
  return item.trayId;
}

function place(state: CombatState, defId: string, x: number, y: number, rotation: Rotation = 0, flipped = false): CombatState {
  const res = placePiece(state, PIECE_DEFS, trayId(state, defId), x, y, rotation, flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${defId} at (${x},${y}) r${rotation}${flipped ? "F" : ""}: ${res.reason}`);
  return res.state;
}

const placePose = (s: CombatState, p: Pose) => place(s, p.defId, p.x, p.y, p.rotation, p.flipped);

interface RunLog {
  final: CombatState;
  ticks: number;
  /** Player cannon shots. */
  shots: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  rivalHits: Array<{ tick: number; raw: number; hpLoss: number }>;
  /** Merges on the player's board: tick + input values. */
  playerCombines: Array<{ tick: number; inputs: number[]; out: number }>;
  playerClashes: number;
}

/** Runs the fight; `actions[turn]` is applied during that turn's action phase (turn n → tick n). */
function play(actions: Record<number, Act> = {}, encounter: EncounterDefinition = FEEDBACK, horizon = HORIZON): RunLog {
  let state = freshState(encounter);
  const log: RunLog = { final: state, ticks: 0, shots: [], rivalHits: [], playerCombines: [], playerClashes: 0 };
  while (state.outcome === "ongoing" && log.ticks < horizon) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, encounter);
    log.ticks++;
    for (const e of r.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        if (d.sourceSide === "player") log.shots.push({ tick: log.ticks, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss });
        else log.rivalHits.push({ tick: log.ticks, raw: d.raw, hpLoss: d.hpLoss });
      }
      if (e.type === "combine" && e.side === "player") log.playerCombines.push({ tick: log.ticks, inputs: e.inputValues, out: e.outputValue });
      if (e.type === "orb_clash" && e.side === "player") log.playerClashes++;
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

/**
 * Plays a static machine: pieces go down in the listed order, each as soon as mana allows (turn 1
 * for everything on a rich encounter).
 */
function playMachine(pieces: Pose[], encounter: EncounterDefinition = FEEDBACK): RunLog {
  const actions: Record<number, Act> = {};
  let next = 0;
  let mana = encounter.playerMaxMana;
  for (let turn = 1; next < pieces.length; turn++, mana = encounter.playerMaxMana) {
    const batch: Pose[] = [];
    while (next < pieces.length && PIECE_DEFS[pieces[next].defId].cost <= mana) {
      mana -= PIECE_DEFS[pieces[next].defId].cost;
      batch.push(pieces[next++]);
    }
    actions[turn] = (s) => batch.reduce(placePose, s);
  }
  return play(actions, encounter);
}

// --- The answer --------------------------------------------------------------------------------

const P_COMBINER: Pose = { defId: "combiner", x: 0, y: 2, rotation: 0, flipped: false };
const P_ARM: Pose = { defId: "overclock_arm", x: 0, y: 1, rotation: 0, flipped: false };
/** The two Bin cards; the Splitter (1,2) r2 and the Rail Cannon (2,2) r1 are pre-seated and locked. */
const REACTOR = [P_COMBINER, P_ARM];

/** 5 mana a turn: Combiner + Arm (5) on turn 1. */
const reactorBuild: Record<number, Act> = {
  1: (s) => placePose(placePose(s, P_COMBINER), P_ARM),
};

/**
 * The pre-fix layout Astra broke: only the core on the board, the Splitter and the cannon loose in
 * the Bin (Combiner + Arm on turn 1, Splitter + Cannon on turn 2).
 */
const LOOSE: EncounterDefinition = {
  ...FEEDBACK,
  playerStarterPieces: FEEDBACK.playerStarterPieces.filter((p) => p.defId === "pulse_core"),
  playerTrayDefIds: ["combiner", "overclock_arm", "splitter_wedge", "rail_cannon"],
};
/** The half-fix: cannon locked at (2,2) r1, but the Splitter still loose in the Bin. */
const CANNON_ONLY: EncounterDefinition = {
  ...FEEDBACK,
  playerStarterPieces: FEEDBACK.playerStarterPieces.filter((p) => p.defId !== "splitter_wedge"),
  playerTrayDefIds: ["combiner", "overclock_arm", "splitter_wedge"],
};
const P_SPLITTER: Pose = { defId: "splitter_wedge", x: 1, y: 2, rotation: 2, flipped: false };
const P_CANNON: Pose = { defId: "rail_cannon", x: 2, y: 2, rotation: 1, flipped: false };

const pieceOf = (s: CombatState, defId: string) => s.player.board.pieces.find((p) => p.defId === defId)!;

describe("Arc 2 · L6 Feedback", () => {
  it("is tagged as the sixth Arc 2 intro level on an S 4×4 board", () => {
    expect(FEEDBACK).toMatchObject({
      id: "arc2-06-feedback",
      name: "Feedback",
      subtitle: "Merge to multiply",
      difficulty: 3,
      arcId: "arc-2",
      levelIndex: 6,
      levelKind: "intro",
      boardWidth: 4,
      boardHeight: 4,
      playerMaxHp: 22,
      enemyMaxHp: 8,
      playerMaxMana: 5,
    });
    // Confluence is static: its wall comes from its own hardware, not from scripts.
    expect(FEEDBACK.scriptedEvents).toEqual([]);
  });

  describe("legality", () => {
    it("starts with a locked, unprimed Pulse Core, a locked Splitter and a locked Rail Cannon — nothing else", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(3);
      expect(pieceOf(s, "pulse_core")).toMatchObject({ instanceId: "a2l06-core", ...CORE, rotation: 0, locked: true });
      expect(pieceOf(s, "pulse_core").cellStates[0].orb).toBeNull();
      expect(pieceOf(s, "splitter_wedge")).toMatchObject({ instanceId: "a2l06-splitter", ...SPLITTER, rotation: 2, locked: true });
      expect(pieceOf(s, "rail_cannon")).toMatchObject({ instanceId: "a2l06-cannon", ...CANNON, rotation: 1, locked: true });
      // The Splitter (in N) halves West — onto the empty tile above the core — and East into the cannon (in W).
      const split = transformCellDef(PIECE_DEFS.splitter_wedge.cells[0], 2, false);
      expect(DIRECTIONS.filter((d) => split.ports[d] === "input")).toEqual(["N"]);
      expect(DIRECTIONS.filter((d) => split.ports[d] === "output").sort()).toEqual(["E", "W"]);
      const gun = transformCellDef(PIECE_DEFS.rail_cannon.cells[0], 1, false);
      expect(DIRECTIONS.filter((d) => gun.ports[d] === "input")).toEqual(["W"]);
      expect(FEEDBACK.playerBlockedCells ?? []).toEqual([]);
      for (const id of ["a2l06-core", "a2l06-splitter", "a2l06-cannon"]) {
        for (const action of [
          rotatePiece(s, PIECE_DEFS, id, 1),
          rotatePiece(s, PIECE_DEFS, id, 3),
          flipPiece(s, PIECE_DEFS, id),
          movePiece(s, PIECE_DEFS, id, 3, 0),
          removePiece(s, PIECE_DEFS, id),
        ]) {
          expect(action.ok, id).toBe(false);
        }
      }
    });

    it("the Bin is exactly the two reactor cards: Combiner + Overclock Arm — no Splitter or cannon to re-seat, no Heavy, no elbows, no pipes", () => {
      expect([...FEEDBACK.playerTrayDefIds].sort()).toEqual(["combiner", "overclock_arm"]);
      for (const banned of ["rail_cannon", "splitter_wedge", "heavy_core", "elbow_pipe", "straight_pipe", "momentum_elbow", "momentum_straight", "booster_coil", "aegis_clamp"]) {
        expect(FEEDBACK.playerTrayDefIds).not.toContain(banned);
      }
      // Pulse Core only: no Heavy 3 → 6 single-pass bypass on the board either.
      expect(FEEDBACK.playerStarterPieces.map((p) => p.defId).sort()).toEqual(["pulse_core", "rail_cannon", "splitter_wedge"]);
      expect(FEEDBACK.playerStarterPieces.every((p) => p.locked)).toBe(true);
    });

    it("5 mana a turn: the 5-mana Bin fits on turn 1 with nothing left over", () => {
      const cost = FEEDBACK.playerTrayDefIds.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0);
      expect(cost).toBe(5);
      const s = reactorBuild[1](freshState());
      expect(s.player.mana).toBe(0);
      expect(s.tray).toEqual([]);
      // Mana refreshes to the cap each turn; nothing carries over.
      expect(stepTick(freshState(), PIECE_DEFS, FEEDBACK).nextState.player.mana).toBe(5);
    });

    it("Confluence is built only from real rivalTwin hardware, including two real Combiners", () => {
      const defIds = FEEDBACK.enemyInitialPieces.map((p) => p.defId);
      expect(defIds.filter((id) => id === "enemy_combiner")).toHaveLength(2);
      for (const id of defIds) {
        const def = PIECE_DEFS[id];
        expect(def?.owner, id).toBe("enemy");
        const twin = Object.values(PIECE_DEFS).find((p) => p.owner !== "enemy" && p.name === def.name);
        expect(twin, id).toBeDefined();
        expect(twin!.shortLabel).toBe(def.shortLabel);
        expect(twin!.cells).toHaveLength(def.cells.length);
        expect(twin!.cells.map((c) => c.kind)).toEqual(def.cells.map((c) => c.kind));
      }
      expect(PIECE_DEFS.enemy_combiner.name).toBe(PIECE_DEFS.combiner.name);
      // No rival-only hardware (no Doubler, no Core Doubler, no Feeder Core).
      for (const id of defIds) expect(["enemy_multiplier", "enemy_core_doubler", "enemy_slow_emitter"]).not.toContain(id);
    });
  });

  describe("Confluence: two merges, one constant ⛨ 4 wall, a 2-every-2 clock", () => {
    /** The rival board alone: an immortal, passive player. */
    function rivalTrace(ticks: number) {
      let s = freshState({ ...FEEDBACK, playerMaxHp: 999 });
      const rows: Array<{ tick: number; shield: number; combines: number[][]; hits: number[]; trouble: number }> = [];
      for (let tick = 1; tick <= ticks; tick++) {
        const r = stepTick(s, PIECE_DEFS, FEEDBACK);
        const enemy = r.events.filter((e) => "side" in e && e.side === "enemy");
        rows.push({
          tick,
          shield: r.events.filter((e): e is Extract<TickEvent, { type: "shield" }> => e.type === "shield" && e.side === "enemy").reduce((a, e) => a + e.value, 0),
          combines: enemy.filter((e): e is Extract<TickEvent, { type: "combine" }> => e.type === "combine").map((e) => e.inputValues),
          hits: r.events.filter((e): e is DamageEvent => e.type === "damage" && e.sourceSide === "enemy").map((e) => e.raw),
          trouble: enemy.filter((e) => e.type === "orb_clash" || e.type === "orb_spill").length,
        });
        s = r.nextState;
      }
      return rows;
    }

    it("each Combiner merges 2 + 2 cleanly every other tick — on alternating ticks — with zero clashes or spills", () => {
      const rows = rivalTrace(24);
      expect(rows.every((r) => r.trouble === 0)).toBe(true);
      for (const r of rows.slice(1)) expect(r.combines, `tick ${r.tick}`).toEqual([[2, 2]]);
      expect(rows[0].combines).toEqual([]);
    });

    it("⛨ 4 is up on EVERY tick from 3 on (odd confluence on 3, 5, 7…; even confluence on 4, 6, 8…)", () => {
      const rows = rivalTrace(24);
      expect(rows.slice(0, 2).map((r) => r.shield)).toEqual([0, 0]);
      for (const r of rows.slice(2)) expect(r.shield, `tick ${r.tick}`).toBe(WALL);
    });

    it("the wall is up long before the first player shot: the core's first 2 leaves on tick 3, the reactor's first shot lands on tick 7", () => {
      const r = play(reactorBuild);
      expect(r.shots[0]).toEqual({ tick: 7, raw: 2, blocked: 2, hpLoss: 0 });
      // (The exhaustive static search below shows no machine fires before tick 7.)
    });

    it("the clock: 2 damage on every even tick — a passive player falls on tick 22", () => {
      const rows = rivalTrace(12);
      expect(rows.filter((r) => r.hits.length).map((r) => r.tick)).toEqual([2, 4, 6, 8, 10, 12]);
      expect(rows.flatMap((r) => r.hits).every((v) => v === 2)).toBe(true);
      const passive = play();
      expect(passive.final.outcome).toBe("defeat");
      expect(passive.ticks).toBe(22);
      expect(passive.shots).toEqual([]);
    });
  });

  describe("winning line: the Runaway Reactor", () => {
    it("Combiner + Arm on turn 1 — wins hands-free on tick 19 at 4 HP", () => {
      const r = play(reactorBuild);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(WIN_TICK);
      expect(r.ticks).toBeGreaterThanOrEqual(14);
      expect(r.ticks).toBeLessThanOrEqual(19);
      expect(r.final.player.hp).toBe(4);
      expect(r.final.enemy.hp).toBe(0);
      // Laps 1–2 (2s and 4s) bounce off ⛨ 4; lap 3's 6s pierce for 2 each, lap 4's first 8 for 4.
      expect(r.shots).toEqual([
        { tick: 7, raw: 2, blocked: 2, hpLoss: 0 },
        { tick: 9, raw: 2, blocked: 2, hpLoss: 0 },
        { tick: 11, raw: 4, blocked: 4, hpLoss: 0 },
        { tick: 13, raw: 4, blocked: 4, hpLoss: 0 },
        { tick: 15, raw: 6, blocked: 4, hpLoss: 2 },
        { tick: 17, raw: 6, blocked: 4, hpLoss: 2 },
        { tick: 19, raw: 8, blocked: 4, hpLoss: 4 },
      ]);
      expect(r.playerClashes).toBe(0);
    });

    it("loop math: two interleaved trains; each lap the returning half MERGES with a fresh 2 (c → c + 2) — no ceiling", () => {
      // Run past the kill to read the reactor's settled law.
      const r = play(reactorBuild, { ...FEEDBACK, playerMaxHp: 999, enemyMaxHp: 999 }, 31);
      expect(r.playerClashes).toBe(0);
      // Lone first arrivals (t3, t5) pass through; from t7 on every combine is fresh 2 + returning c.
      expect(r.playerCombines.map((c) => [c.tick, ...c.inputs])).toEqual([
        [7, 2, 2],
        [9, 2, 2],
        [11, 2, 4],
        [13, 2, 4],
        [15, 2, 6],
        [17, 2, 6],
        [19, 2, 8],
        [21, 2, 8],
        [23, 2, 10],
        [25, 2, 10],
        [27, 2, 12],
        [29, 2, 12],
        [31, 2, 14],
      ]);
      // Cannon: 2, 2, 4, 4, 6, 6, 8, 8, … — first 6 on t15, first 8 on t19.
      expect(r.shots.map((s) => [s.tick, s.raw])).toEqual([
        [7, 2],
        [9, 2],
        [11, 4],
        [13, 4],
        [15, 6],
        [17, 6],
        [19, 8],
        [21, 8],
        [23, 10],
        [25, 10],
        [27, 12],
        [29, 12],
        [31, 14],
      ]);
      // Lossless: the 2× exactly cancels the Splitter's ½, so each train gains exactly the fresh 2 per 4-tick lap.
      const trainA = r.shots.filter((s) => s.tick % 4 === 3).map((s) => s.raw);
      expect(trainA.slice(1).map((v, i) => v - trainA[i])).toEqual(Array(trainA.length - 1).fill(2));
    });

    it("build order is free so long as the ring catches the first orb; one orb late still wins on 21 (2 HP)", () => {
      const results = new Map<string, number>();
      const turnOf = (sched: Record<string, number>, id: string) => sched[id] ?? 99;
      const rec = (s: CombatState, left: number[], sched: Record<string, number>) => {
        if (s.outcome !== "ongoing") {
          results.set(JSON.stringify(sched), -1);
          return;
        }
        if (left.length === 0 || s.turn > 9) {
          let x = s;
          while (x.outcome === "ongoing" && x.turn <= HORIZON) x = stepTick(x, PIECE_DEFS, FEEDBACK).nextState;
          results.set(JSON.stringify(sched), x.outcome === "victory" ? (x.turn - 1) * 100 + x.player.hp : -1);
          return;
        }
        for (let mask = 0; mask < 1 << left.length; mask++) {
          const chosen = left.filter((_, i) => mask & (1 << i));
          if (chosen.reduce((sum, i) => sum + PIECE_DEFS[REACTOR[i].defId].cost, 0) > s.player.mana) continue;
          const built = chosen.reduce((acc, i) => placePose(acc, REACTOR[i]), s);
          const next = { ...sched };
          for (const i of chosen) next[REACTOR[i].defId] = s.turn;
          rec(stepTick(built, PIECE_DEFS, FEEDBACK).nextState, left.filter((i) => !chosen.includes(i)), next);
        }
      };
      rec(freshState(), [0, 1], {});
      const tally = new Map<number, number>();
      for (const v of results.values()) tally.set(v, (tally.get(v) ?? 0) + 1);
      // Only three outcomes exist: tick 19 at 4 HP, tick 21 at 2 HP, or defeat.
      expect([...tally.keys()].sort((a, b) => a - b)).toEqual([-1, 1904, 2102]);
      for (const [key, v] of results) {
        const sched = JSON.parse(key) as Record<string, number>;
        // The ring catches orb 1: Combiner by turn 3, Arm by turn 4.
        const onTime = turnOf(sched, "combiner") <= 3 && turnOf(sched, "overclock_arm") <= 4;
        expect(v === 1904, key).toBe(onTime);
      }
      // One card a turn, in either order.
      for (const order of [
        reactorBuild,
        { 1: (s: CombatState) => placePose(s, P_COMBINER), 2: (s: CombatState) => placePose(s, P_ARM) },
        { 1: (s: CombatState) => placePose(s, P_ARM), 2: (s: CombatState) => placePose(s, P_COMBINER) },
      ]) {
        const r = play(order);
        expect([r.final.outcome, r.ticks, r.final.player.hp]).toEqual(["victory", 19, 4]);
      }
      // Missing orb 1 entirely (nothing down before turn 4) shifts both trains one orb late: the grace win.
      const late = play({ 4: (s) => placePose(placePose(s, P_COMBINER), P_ARM) });
      expect([late.final.outcome, late.ticks, late.final.player.hp]).toEqual(["victory", 21, 2]);
      expect(late.shots.filter((x) => x.hpLoss > 0).map((x) => [x.tick, x.raw])).toEqual([
        [17, 6],
        [19, 6],
        [21, 8],
      ]);
      // Two orbs late is too slow.
      const later = play({ 6: (s) => placePose(placePose(s, P_COMBINER), P_ARM) });
      expect([later.final.outcome, later.ticks]).toEqual(["defeat", 22]);
    }, 60_000);
  });

  describe("losing lines", () => {
    it("the Arm can't sit on the core: no legal Arm pose takes the core's orb (its elbow would hit the Splitter or the edge)", () => {
      const s = freshState();
      let tried = 0;
      for (let x = 0; x < 4; x++) {
        for (let y = 0; y < 4; y++) {
          for (const rotation of ROTATIONS) {
            for (const flipped of [false, true]) {
              const pose: Pose = { defId: "overclock_arm", x, y, rotation, flipped };
              const onTile = cellsOf(pose).find((c) => c.x === 0 && c.y === 2);
              if (!onTile || onTile.ports.S !== "input") continue;
              tried++;
              expect(placePiece(s, PIECE_DEFS, trayId(s, "overclock_arm"), x, y, rotation, flipped).ok, fmtPose(pose)).toBe(false);
            }
          }
        }
      }
      expect(tried).toBeGreaterThan(0);
    });

    it("a Combiner alone, in every pose above the core: never a single shot — dead on tick 22", () => {
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const r = playMachine([{ defId: "combiner", x: 0, y: 2, rotation, flipped }]);
          expect(r.shots, `r${rotation}${flipped ? "F" : ""}`).toEqual([]);
          expect([r.final.outcome, r.ticks, r.final.enemy.hp]).toEqual(["defeat", 22, 8]);
        }
      }
    });

    it("exhaustive: of every static placement of the Bin (any subset, any legal pose), ONLY the reactor ever deals damage", () => {
      const machines = enumerateStatic();
      expect(machines.length).toBeGreaterThan(1_000);
      const winners: string[] = [];
      let firstShot = Infinity;
      let maxRawOthers = 0;
      for (const m of machines) {
        const r = playMachine(m);
        const key = m.map(fmtPose).sort().join(" ");
        if (r.shots.length) firstShot = Math.min(firstShot, r.shots[0].tick);
        if (r.final.outcome === "victory") {
          winners.push(key);
          expect([r.ticks, r.final.player.hp], key).toEqual([WIN_TICK, 4]);
          continue;
        }
        expect(r.final.outcome, key).toBe("defeat");
        expect(r.final.enemy.hp, key).toBe(FEEDBACK.enemyMaxHp);
        for (const x of r.shots) maxRawOthers = Math.max(maxRawOthers, x.raw);
      }
      expect(winners).toEqual([REACTOR.map(fmtPose).sort().join(" ")]);
      // Nothing fires before the reactor's tick-7 shot, and nothing else ever even dents the wall.
      expect(firstShot).toBe(7);
      expect(maxRawOthers).toBeLessThanOrEqual(WALL);
    }, 120_000);
  });

  describe("micro can't beat the hands-free reactor", () => {
    it("the loaded Arm can't dump its doubled orb: it can't turn at all, and a Move drops the orb", () => {
      // Run the reactor until the Arm's 2× holds train A's lap-3 12 (end of tick 12).
      let s = reactorBuild[1](freshState());
      for (let t = 1; t <= 12; t++) s = stepTick(s, PIECE_DEFS, FEEDBACK).nextState;
      const arm = s.player.board.pieces.find((p) => p.defId === "overclock_arm")!;
      expect(arm.cellStates[0].orb?.value).toBe(12);
      // Wedged between the West edge, the Combiner below and the Splitter beside its elbow, the loaded
      // Arm can't turn at all: every rotate / flip lands a cell off the board or on the Combiner.
      for (const res of [rotatePiece(s, PIECE_DEFS, arm.instanceId, 1), rotatePiece(s, PIECE_DEFS, arm.instanceId, 3), flipPiece(s, PIECE_DEFS, arm.instanceId)]) {
        expect(res.ok).toBe(false);
      }
      expect(reachablePoses(s, arm.instanceId)).toEqual([]);
      // Its only other fitting pose here (the mirror, elbow at (0,0) aimed West) needs a Move, which
      // drops the 12 — and would aim it off the board anyway. (Every other Move drops it too: see the
      // exhaustive edit searches below.)
      const moved = movePiece(s, PIECE_DEFS, arm.instanceId, 0, 1, 1, true);
      expect(moved.ok).toBe(true);
      const after = moved.state.player.board.pieces.find((p) => p.instanceId === arm.instanceId)!;
      expect(after.cellStates.every((c) => c.orb === null)).toBe(true);
      const elbow = transformCellDef(PIECE_DEFS.overclock_arm.cells[1], 1, true);
      expect([0 + elbow.dx, 1 + elbow.dy]).toEqual([0, 0]);
      expect(DIRECTIONS.filter((d) => elbow.ports[d] === "output")).toEqual(["W"]);
    });

    /** Snapshots of the hands-free reactor run, one per action phase (turns 1 … 19). */
    function reactorTurns(): CombatState[] {
      let s = reactorBuild[1](freshState());
      const out: CombatState[] = [];
      while (s.outcome === "ongoing" && s.turn <= WIN_TICK) {
        out.push(s);
        s = stepTick(s, PIECE_DEFS, FEEDBACK).nextState;
      }
      return out;
    }

    function finish(s: CombatState, encounter: EncounterDefinition = FEEDBACK) {
      let x = s;
      while (x.outcome === "ongoing" && x.turn <= HORIZON) x = stepTick(x, PIECE_DEFS, encounter).nextState;
      return { outcome: x.outcome, tick: x.turn - 1, hp: x.player.hp };
    }

    /** Hands-free run of `encounter` with `build` applied, stopped at the start of `turn`'s action phase. */
    function runTo(encounter: EncounterDefinition, build: Record<number, Act>, turn: number): CombatState {
      let s = freshState(encounter);
      while (s.turn < turn) {
        if (build[s.turn]) s = build[s.turn](s);
        s = stepTick(s, PIECE_DEFS, encounter).nextState;
      }
      return s;
    }

    describe("Astra's re-seat valves (regressions)", () => {
      const looseBuild: Record<number, Act> = {
        1: (s) => placePose(placePose(s, P_COMBINER), P_ARM),
        2: (s) => placePose(placePose(s, P_SPLITTER), P_CANNON),
      };

      for (const turn of [10, 13]) {
        it(`T${turn}: remove the Splitter and re-seat the cannon at (1,2) r2 — both refused, the reactor runs on to 19`, () => {
          const s = runTo(FEEDBACK, reactorBuild, turn);
          expect(s.outcome).toBe("ongoing");
          expect(removePiece(s, PIECE_DEFS, "a2l06-splitter").ok).toBe(false);
          expect(movePiece(s, PIECE_DEFS, "a2l06-cannon", 1, 2, 2, false).ok).toBe(false);
          expect(removePiece(s, PIECE_DEFS, "a2l06-cannon").ok).toBe(false);
          // Nor can the Combiner be dropped onto the Splitter's tile as a non-halving router.
          for (const rotation of ROTATIONS) {
            for (const flipped of [false, true]) {
              expect(movePiece(s, PIECE_DEFS, pieceOf(s, "combiner").instanceId, SPLITTER.x, SPLITTER.y, rotation, flipped).ok).toBe(false);
            }
          }
          expect(finish(s)).toEqual({ outcome: "victory", tick: WIN_TICK, hp: 4 });
        });
      }

      it("why both are locked: on the old loose layout Astra's T10 re-seat wins on tick 12 (raw 8 on 10 and 12)", () => {
        const s0 = runTo(LOOSE, looseBuild, 10);
        const pulled = removePiece(s0, PIECE_DEFS, pieceOf(s0, "splitter_wedge").instanceId);
        expect(pulled.ok).toBe(true);
        const seated = movePiece(pulled.state, PIECE_DEFS, pieceOf(pulled.state, "rail_cannon").instanceId, 1, 2, 2, false);
        expect(seated.ok).toBe(true);
        const r = play({ ...looseBuild, 10: () => seated.state }, LOOSE);
        expect(r.shots.filter((x) => x.tick >= 10)).toEqual([
          { tick: 10, raw: 8, blocked: 4, hpLoss: 4 },
          { tick: 12, raw: 8, blocked: 4, hpLoss: 4 },
        ]);
        expect([r.final.outcome, r.ticks]).toEqual(["victory", 12]);
      });

      it("why the Splitter is locked too: with only the cannon locked, T13 remove-Splitter + Combiner to (1,2) r1F cashes the Arm's 12 whole on tick 15", () => {
        const build: Record<number, Act> = { 1: looseBuild[1], 2: (s) => placePose(s, P_SPLITTER) };
        const s0 = runTo(CANNON_ONLY, build, 13);
        expect(pieceOf(s0, "overclock_arm").cellStates[0].orb?.value).toBe(12);
        const pulled = removePiece(s0, PIECE_DEFS, pieceOf(s0, "splitter_wedge").instanceId);
        expect(pulled.ok).toBe(true);
        const router = movePiece(pulled.state, PIECE_DEFS, pieceOf(pulled.state, "combiner").instanceId, 1, 2, 1, true);
        expect(router.ok).toBe(true);
        const r = play({ ...build, 13: () => router.state }, CANNON_ONLY);
        expect(r.shots.at(-1)).toEqual({ tick: 15, raw: 12, blocked: 4, hpLoss: 8 });
        expect([r.final.outcome, r.ticks]).toEqual(["victory", 15]);
      });
    });

    it("every edit sequence of up to TWO actions (rotate / flip / move / remove / place) on any turn: never wins before tick 19", () => {
      let lines = 0;
      let best = Infinity;
      for (const s0 of reactorTurns()) {
        const seen = new Set<string>([boardKey(s0)]);
        const fresh = (states: CombatState[]) =>
          states.filter((x) => {
            const k = boardKey(x);
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
        const one = fresh(singleEdits(s0));
        const two = fresh(one.flatMap(singleEdits));
        for (const st of [...one, ...two]) {
          lines++;
          const r = finish(st);
          if (r.outcome !== "victory") continue;
          best = Math.min(best, r.tick);
          expect(r.tick, `T${s0.turn} ${boardKey(st)}`).toBeGreaterThanOrEqual(WIN_TICK);
        }
      }
      expect(lines).toBeGreaterThan(40_000);
      // Some edits keep the reactor intact (or put it back): those tie, nothing beats it.
      expect(best).toBe(WIN_TICK);
    }, 120_000);

    it("every two-phase valve (any single edit, then any single edit 1–2 turns later) never wins before tick 19", () => {
      let lines = 0;
      let best = Infinity;
      const seenMid = new Set<string>();
      for (const s0 of reactorTurns()) {
        for (const first of singleEdits(s0)) {
          let s = first;
          for (let gap = 1; gap <= 2 && s.outcome === "ongoing"; gap++) {
            s = stepTick(s, PIECE_DEFS, FEEDBACK).nextState;
            const k = `${s.turn}@${boardKey(s)}`;
            if (seenMid.has(k)) break;
            seenMid.add(k);
            for (const second of singleEdits(s)) {
              lines++;
              const r = finish(second);
              if (r.outcome !== "victory") continue;
              best = Math.min(best, r.tick);
              expect(r.tick, `T${s0.turn}+${gap} ${boardKey(second)}`).toBeGreaterThanOrEqual(WIN_TICK);
            }
          }
        }
      }
      expect(lines).toBeGreaterThan(50_000);
      expect(best).toBe(WIN_TICK);
    }, 120_000);
  });
});

// -----------------------------------------------------------------------------------------------
// Helpers: loaded re-pose, exhaustive static enumeration & single-edit expansion
// -----------------------------------------------------------------------------------------------

/**
 * Every pose a placed piece can be turned to within ONE action phase (rotate CW/CCW and flip, orbs
 * kept, each intermediate pose legal), except poses equivalent to where it started.
 */
function reachablePoses(s: CombatState, instanceId: string): Array<{ rotation: Rotation; flipped: boolean; state: CombatState }> {
  const poseOf = (st: CombatState) => st.player.board.pieces.find((q) => q.instanceId === instanceId)!;
  const start = poseOf(s);
  const def = PIECE_DEFS[start.defId];
  const seen = new Map<string, CombatState>([[`${start.rotation}${Boolean(start.flipped)}`, s]]);
  const queue = [s];
  while (queue.length > 0) {
    const st = queue.shift()!;
    for (const res of [rotatePiece(st, PIECE_DEFS, instanceId, 1), rotatePiece(st, PIECE_DEFS, instanceId, 3), flipPiece(st, PIECE_DEFS, instanceId)]) {
      if (!res.ok) continue;
      const p = poseOf(res.state);
      const key = `${p.rotation}${Boolean(p.flipped)}`;
      if (seen.has(key)) continue;
      seen.set(key, res.state);
      queue.push(res.state);
    }
  }
  return [...seen.values()]
    .map((state) => ({ rotation: poseOf(state).rotation, flipped: Boolean(poseOf(state).flipped), state }))
    .filter((p) => !isPoseEquivalent(def, start.rotation, Boolean(start.flipped), p.rotation, p.flipped));
}

function cellsOf(p: Pose) {
  return PIECE_DEFS[p.defId].cells.map((c) => {
    const t = transformCellDef(c, p.rotation, p.flipped);
    return { x: p.x + t.dx, y: p.y + t.dy, ports: t.ports };
  });
}

/** Every legal pose of `defId` on `s` (deduplicated by footprint and ports). */
function legalPoses(s: CombatState, defId: string): Pose[] {
  const out = new Map<string, Pose>();
  for (let x = 0; x < FEEDBACK.boardWidth; x++) {
    for (let y = 0; y < FEEDBACK.boardHeight; y++) {
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const pose: Pose = { defId, x, y, rotation, flipped };
          if (!placePiece(s, PIECE_DEFS, trayId(s, defId), x, y, rotation, flipped).ok) continue;
          const key = JSON.stringify(cellsOf(pose));
          if (!out.has(key)) out.set(key, pose);
        }
      }
    }
  }
  return [...out.values()];
}

/**
 * Every static machine the Bin can make: each non-empty subset of {Combiner, Arm}, in every legal,
 * distinct pose anywhere on the board (both cards fit turn 1's 5 mana).
 */
function enumerateStatic(): Pose[][] {
  const s = freshState();
  const out: Pose[][] = legalPoses(s, "combiner").map((c) => [c]);
  for (const arm of legalPoses(s, "overclock_arm")) {
    out.push([arm]);
    for (const c of legalPoses(placePose(s, arm), "combiner")) out.push([c, arm]);
  }
  return out;
}

/**
 * Every state ONE action-phase edit can reach: rotate (either way), flip or remove any unlocked
 * piece, move it to any legal pose, or place any Bin card anywhere legal.
 */
function singleEdits(s: CombatState): CombatState[] {
  const out: CombatState[] = [];
  const keep = (res: { ok: boolean; state: CombatState }) => {
    if (res.ok) out.push(res.state);
  };
  const everyPose = (fn: (x: number, y: number, rotation: Rotation, flipped: boolean) => void) => {
    for (let x = 0; x < FEEDBACK.boardWidth; x++) {
      for (let y = 0; y < FEEDBACK.boardHeight; y++) {
        for (const rotation of ROTATIONS) for (const flipped of [false, true]) fn(x, y, rotation, flipped);
      }
    }
  };
  for (const p of s.player.board.pieces) {
    if (p.locked) continue;
    keep(rotatePiece(s, PIECE_DEFS, p.instanceId, 1));
    keep(rotatePiece(s, PIECE_DEFS, p.instanceId, 3));
    keep(flipPiece(s, PIECE_DEFS, p.instanceId));
    keep(removePiece(s, PIECE_DEFS, p.instanceId));
    everyPose((x, y, rotation, flipped) => keep(movePiece(s, PIECE_DEFS, p.instanceId, x, y, rotation, flipped)));
  }
  for (const defId of new Set(s.tray.map((t) => t.defId))) {
    everyPose((x, y, rotation, flipped) => keep(placePiece(s, PIECE_DEFS, trayId(s, defId), x, y, rotation, flipped)));
  }
  return out;
}

/** Board identity for dedup: every piece's footprint, ports and cell contents, plus the Bin. */
function boardKey(s: CombatState): string {
  const pieces = s.player.board.pieces.map((p) => {
    const cells = cellsOf({ defId: p.defId, x: p.x, y: p.y, rotation: p.rotation, flipped: Boolean(p.flipped) });
    return `${p.defId}[${cells.map((c, i) => `${c.x},${c.y}:${JSON.stringify(c.ports)}:${JSON.stringify(p.cellStates[i])}`).join("|")}]`;
  });
  return `${pieces.sort().join(";")}#${s.tray.map((t) => t.defId).sort().join(",")}`;
}
