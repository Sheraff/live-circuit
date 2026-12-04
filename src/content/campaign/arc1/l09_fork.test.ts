import { describe, expect, it } from "vitest";
import { flipPiece, placePiece, removePiece } from "../../../engine/actions";
import { rotateCellDef, splitValue } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { FORK } from "./l09_fork";

/** Generous horizon: every line here is decided by tick 20. */
const HORIZON = 40;
const ELBOW = "l09-elbow";
const SLOT = { x: 2, y: 0 };
/** Ticks on which the player's orbs land (the slot fires one tick earlier). */
const BEATS = [7, 10, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40];

type SplitEvent = Extract<TickEvent, { type: "split" }>;

/** What one orb does at the slot: all-in Cannon, all-in Shield, or split (`X`). */
type Job = "C" | "S" | "X";

function freshState(): CombatState {
  return createCombatState(FORK, PIECE_DEFS);
}

function trayId(state: CombatState, defId: string): string {
  const item = state.tray.find((t) => t.defId === defId);
  if (!item) throw new Error(`No "${defId}" in the Bin`);
  return item.trayId;
}

function place(state: CombatState, defId: string, x: number, y: number, rotation: Rotation = 0, flipped = false) {
  const res = placePiece(state, PIECE_DEFS, trayId(state, defId), x, y, rotation, flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${defId} at (${x},${y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function slotPiece(state: CombatState) {
  return state.player.board.pieces.find((p) => p.x === SLOT.x && p.y === SLOT.y);
}

function clearSlot(state: CombatState): CombatState {
  const piece = slotPiece(state);
  if (!piece) return state;
  const res = removePiece(state, PIECE_DEFS, piece.instanceId);
  if (!res.ok) throw new Error(`Cannot clear the slot on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

/** Puts the router for `job` into the slot (Splitter upright, or the elbow aimed at cannon / clamp). */
function setSlot(state: CombatState, job: Job): CombatState {
  const cleared = clearSlot(state);
  if (job === "X") return place(cleared, "splitter_wedge", SLOT.x, SLOT.y, 0);
  return place(cleared, "elbow_pipe", SLOT.x, SLOT.y, 0, job === "S");
}

/** The intended build: swap the starter elbow out and the Splitter in (free remove + 2M). */
const splitterBuild = (s: CombatState) => setSlot(s, "X");

const flipElbow = (s: CombatState): CombatState => {
  const res = flipPiece(s, PIECE_DEFS, ELBOW);
  if (!res.ok) throw new Error(`Flip refused on turn ${s.turn}: ${res.reason}`);
  return res.state;
};

interface RunLog {
  final: CombatState;
  ticks: number;
  trace: string[];
  playerHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  playerShields: Array<{ tick: number; value: number }>;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  rivalShields: Array<{ tick: number; value: number }>;
  splits: Array<{ tick: number; side: string; input: number; out: [number, number] }>;
}

/**
 * Runs the fight; `actions[turn]` is applied during that turn's action phase (before its tick).
 * Turn `n` is followed by tick `n`.
 */
function play(actions: Record<number, (s: CombatState) => CombatState> = {}): RunLog {
  let state = freshState();
  const log: RunLog = {
    final: state,
    ticks: 0,
    trace: [],
    playerHits: [],
    playerShields: [],
    rivalHits: [],
    rivalShields: [],
    splits: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, FORK);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        log.trace.push(`t${tick} ${e.sourceSide} hits ${e.raw} (blocked ${e.blocked})`);
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield") {
        log.trace.push(`t${tick} ${e.side} shield ${e.value}`);
        (e.side === "player" ? log.playerShields : log.rivalShields).push({ tick, value: e.value });
      }
      if (e.type === "split") {
        const s = e as SplitEvent;
        log.splits.push({ tick, side: s.side, input: s.inputValue, out: [s.primaryValue, s.secondaryValue] });
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

/**
 * Per-orb job schedule. Orb `k` reaches the slot at the end of tick `5 + 3k`; the router is set on
 * turn `4 + 3k`, while the slot is still empty (so a swap never drops an orb). Jobs past the end of
 * `jobs` repeat its last entry.
 */
function schedule(jobs: Job[]): Record<number, (s: CombatState) => CombatState> {
  const actions: Record<number, (s: CombatState) => CombatState> = {};
  let current: Job = "C"; // the starter elbow aims at the cannon
  for (let k = 0; 4 + 3 * k <= HORIZON; k++) {
    const job = jobs[Math.min(k, jobs.length - 1)];
    if (job !== current) actions[4 + 3 * k] = (s) => setSlot(s, job);
    current = job;
  }
  return actions;
}

/**
 * Pure hand-toggling: the starter elbow only, flipped (1M, keeps any resting orb) during the action
 * phase in which orb `k` rests in it (turn `6 + 3k`).
 */
function toggles(jobs: Array<"C" | "S">): Record<number, (s: CombatState) => CombatState> {
  const actions: Record<number, (s: CombatState) => CombatState> = {};
  let current: "C" | "S" = "C";
  for (let k = 0; 6 + 3 * k <= HORIZON; k++) {
    const job = jobs[Math.min(k, jobs.length - 1)];
    if (job !== current) {
      actions[6 + 3 * k] = (s) => {
        expect(slotPiece(s)?.cellStates[0].orb?.value, `orb ${k} rests in the elbow`).toBe(5);
        return flipElbow(s);
      };
    }
    current = job;
  }
  return actions;
}

function allSequences<T>(alphabet: readonly T[], length: number): T[][] {
  if (length === 0) return [[]];
  return allSequences(alphabet, length - 1).flatMap((seq) => alphabet.map((a) => [...seq, a]));
}

/** Player-built twins of each rival piece used here (same physical module, pre-rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_heavy_emitter: "heavy_core",
  enemy_conduit: "straight_pipe",
  enemy_cannon: "rail_cannon",
  enemy_split_guard: "split_guard",
};

describe("Arc 1 · L9 Fork", () => {
  it("is tagged as the ninth Arc 1 level: a pre-boss intro on a 5×4 board", () => {
    expect(FORK.id).toBe("arc1-09-fork");
    expect(FORK.name).toBe("Fork");
    expect(FORK.arcId).toBe("arc-1");
    expect(FORK.levelIndex).toBe(9);
    expect(FORK.levelKind).toBe("intro");
    expect(FORK.difficulty).toBe(3);
    expect(FORK.subtitle).toBe("One orb, two jobs");
    expect([FORK.boardWidth, FORK.boardHeight]).toEqual([5, 4]);
    expect(FORK.scriptedEvents).toEqual([]);
  });

  describe("legality", () => {
    it("builds both boards; the Bin holds exactly one base Splitter and no Split Guard weld", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(FORK.playerStarterPieces.length);
      expect(s.enemy.board.pieces).toHaveLength(FORK.enemyInitialPieces.length);
      expect(s.tray.map((t) => t.defId)).toEqual(["splitter_wedge"]);
      expect(FORK.playerTrayDefIds).not.toContain("split_guard");
      expect(FORK.playerStarterPieces.map((p) => p.defId)).not.toContain("split_guard");
      expect(FORK.playerTrayDefIds).not.toContain("alternator_gate");
      expect(s.player.mana).toBe(2);
    });

    it("locks the Heavy Core + Booster Coil feed and both equal-length branches; only the slot elbow is free", () => {
      const s = freshState();
      expect(s.player.board.pieces.filter((p) => !p.locked).map((p) => p.instanceId)).toEqual([ELBOW]);
      expect(slotPiece(s)).toMatchObject({ instanceId: ELBOW, defId: "elbow_pipe", rotation: 0 });
      const at = (id: string) => FORK.playerStarterPieces.find((p) => p.instanceId === id)!;
      expect(at("l09-core")).toMatchObject({ defId: "heavy_core", x: 2, y: 2 });
      expect(at("l09-coil")).toMatchObject({ defId: "booster_coil", x: 2, y: 1 });
      // Clamp and cannon sit exactly two steps from the slot, West and East: equal travel times.
      const clamp = at("l09-clamp");
      const cannon = at("l09-cannon");
      expect(Math.abs(clamp.x - SLOT.x) + Math.abs(clamp.y - SLOT.y)).toBe(2);
      expect(Math.abs(cannon.x - SLOT.x) + Math.abs(cannon.y - SLOT.y)).toBe(2);
    });

    it("builds Twin-Split strictly from real rivalTwin hardware, including its own Split Guard", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = new Set(FORK.enemyInitialPieces.map((p) => p.defId));
      expect(used.has("enemy_split_guard")).toBe(true);
      for (const defId of used) {
        expect(rivalIds.has(defId), defId).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twin = PIECE_DEFS[TWIN_OF[defId]];
        expect(twin, `${defId} has a player twin`).toBeDefined();
        expect(def.name).toBe(twin.name);
        expect(def.shortLabel).toBe(twin.shortLabel);
        // Same physical module turned 180° (tuning patches like rival fire-on-tick-1 aside).
        expect(def.cells.map((c) => ({ dx: c.dx, dy: c.dy, kind: c.kind, ports: c.ports }))).toEqual(
          twin.cells.map((c) => {
            const r = rotateCellDef(c, 2);
            return { dx: r.dx, dy: r.dy, kind: r.kind, ports: r.ports };
          }),
        );
      }
    });

    it("the Splitter's symmetric round-up rewards odd orbs: 5 → 3 & 3, 3 → 2 & 2", () => {
      expect(splitValue(5)).toEqual([3, 3]);
      expect(splitValue(3)).toEqual([2, 2]);
      expect(splitValue(4)).toEqual([2, 2]);
    });
  });

  describe("Twin-Split's machine (static, every beat readable)", () => {
    it("its Split Guard shields 2 AND hits 2 on the same tick (3 → 2 & 2), one beat before yours", () => {
      const r = play({ 1: splitterBuild }); // the intended line survives long enough to watch 4 beats
      const rivalSplits = r.splits.filter((s) => s.side === "enemy" && s.tick <= 12);
      expect(rivalSplits.map((s) => s.tick)).toEqual([3, 6, 9, 12]);
      for (const s of rivalSplits) expect(s).toMatchObject({ input: 3, out: [2, 2] });
      expect(r.rivalShields.filter((s) => s.tick <= 12)).toEqual([3, 6, 9, 12].map((tick) => ({ tick, value: 2 })));
      expect(r.rivalHits.filter((h) => h.raw === 2)).toEqual(
        [3, 6, 9, 12].map((tick) => ({ tick, raw: 2, blocked: 0, hpLoss: 2 })),
      );
    });

    it("its heavy cannon hits 3 exactly on your beat (ticks 4, 7, 10, 13…)", () => {
      const r = play({ 1: splitterBuild });
      expect(r.rivalHits.filter((h) => h.raw === 3).map((h) => h.tick)).toEqual([4, 7, 10, 13]);
    });
  });

  describe("losing lines", () => {
    it("passive play (the starter elbow feeds the cannon = pure rush) loses on tick 9", () => {
      const r = play();
      expect(r.playerShields).toEqual([]);
      expect(r.playerHits.map((h) => [h.tick, h.raw])).toEqual([[7, 5]]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
      expect(r.final.enemy.hp).toBe(4);
    });

    it("pure turtle (one flip to the clamp) blocks every heavy shot yet bleeds out to the Split Guard", () => {
      const r = play({ 1: flipElbow });
      expect(r.playerHits).toEqual([]);
      expect(r.rivalHits.filter((h) => h.raw === 3 && h.tick >= 7).every((h) => h.hpLoss === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(15);
    });

    it.each([
      ["cannon first", ["C", "S"]],
      ["shield first", ["S", "C"]],
    ] as const)("strict alternation (an Alternator Gate's rhythm, %s) loses", (_label, start) => {
      const jobs = Array.from({ length: 12 }, (_, i) => start[i % 2]);
      const r = play(toggles(jobs));
      expect(r.final.outcome).toBe("defeat");
      // Full-strength 5s land only every other beat; on the other beats the heavy 3 gets through.
      expect(r.playerHits.every((h) => h.raw === 5)).toBe(true);
    });

    it("EVERY hand-toggled elbow schedule (one job per orb, first 8 orbs) loses", () => {
      for (const jobs of allSequences(["C", "S"] as const, 8)) {
        const r = play(toggles(jobs));
        expect(r.final.outcome, `elbow jobs ${jobs.join("")}`).toBe("defeat");
      }
    });

    it("splitting too late (swapping on turn 6, while the first orb rests in the elbow) drops it and loses", () => {
      const r = play({ 6: splitterBuild });
      expect(r.final.outcome).toBe("defeat");
    });
  });

  describe("winning line", () => {
    it("the Splitter forks every 5-orb into 3 & 3: shield AND hit on the same tick", () => {
      const r = play({ 1: splitterBuild });
      const mine = r.splits.filter((s) => s.side === "player");
      expect(mine.map((s) => s.tick)).toEqual([6, 9, 12]);
      for (const s of mine) expect(s).toMatchObject({ input: 5, out: [3, 3] });
      expect(r.playerShields).toEqual([7, 10, 13].map((tick) => ({ tick, value: 3 })));
      expect(r.playerHits).toEqual([7, 10, 13].map((tick) => ({ tick, raw: 3, blocked: 0, hpLoss: 3 })));
      // The 3-shield eats Twin-Split's heavy cannon on the very tick the 3-hit lands.
      expect(r.rivalHits.filter((h) => h.tick === 7 || h.tick === 10)).toEqual([
        { tick: 7, raw: 3, blocked: 3, hpLoss: 0 },
        { tick: 10, raw: 3, blocked: 3, hpLoss: 0 },
      ]);
    });

    it.each([1, 2, 3, 4, 5])("swapping the Splitter in on turn %i wins cleanly on tick 13 at 1 HP", (turn) => {
      const r = play({ [turn]: splitterBuild });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(13);
      expect(r.ticks).toBeGreaterThanOrEqual(10);
      expect(r.ticks).toBeLessThanOrEqual(16);
      expect(r.final.enemy.hp).toBe(0);
      expect(r.final.player.hp).toBe(1);
    });

    it("costs exactly the Bin's Splitter: a free remove plus 2M on turn 1", () => {
      const s = splitterBuild(freshState());
      expect(s.player.mana).toBe(0);
      expect(s.tray.map((t) => t.defId)).toEqual(["elbow_pipe"]);
      expect(slotPiece(s)).toMatchObject({ defId: "splitter_wedge", rotation: 0 });
    });

    it("of all 3^6 per-orb job schedules (cannon / shield / split), every winner splits the first two orbs", () => {
      const winners: Job[][] = [];
      for (const jobs of allSequences(["C", "S", "X"] as const, 6)) {
        const r = play(schedule(jobs));
        if (r.final.outcome !== "victory") continue;
        winners.push(jobs);
        expect(r.ticks, jobs.join("")).toBe(13);
        // Splitting the last orb too keeps you at 1 HP; an all-in last orb only wins the PvE tie (0 HP).
        expect(r.final.player.hp, jobs.join("")).toBe(jobs[2] === "X" ? 1 : 0);
      }
      expect(winners.length).toBeGreaterThan(0);
      for (const jobs of winners) expect(jobs.slice(0, 2), jobs.join("")).toEqual(["X", "X"]);
      // Only the killing blow (orb 3) is free: split or all-in, it lands on tick 13 either way.
      // Shielding it instead is too slow (6 damage dealt, the Split Guard bleeds you out).
      expect(new Set(winners.map((j) => j.slice(0, 3).join("")))).toEqual(new Set(["XXX", "XXC"]));
    });

    it("every split hit lands on the Heavy Core beat (cadence 3 from tick 7)", () => {
      const r = play({ 1: splitterBuild });
      for (const h of r.playerHits) expect(BEATS).toContain(h.tick);
    });
  });
});
