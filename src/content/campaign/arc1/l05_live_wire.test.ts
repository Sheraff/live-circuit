import { describe, expect, it } from "vitest";
import {
  canFlipPiece,
  canMovePiece,
  canPlacePiece,
  canRotatePiece,
  flipPiece,
  movePiece,
  removePiece,
} from "../../../engine/actions";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { LIVE_WIRE } from "./l05_live_wire";

/** Generous horizon: every line here is decided by tick 17. */
const HORIZON = 30;
const CORE = "l05-core";
const RIVAL_ELBOW = "l05-qd-elbow";
const SHIFT_TURN = 8;
/** The winning line ends on this tick; every orb the Corner Core carries up to here is needed. */
const WIN_TICK = 12;

type ScriptEvent = Extract<TickEvent, { type: "script_event" }>;
type Act = (s: CombatState) => CombatState;

function freshState(): CombatState {
  return createCombatState(LIVE_WIRE, PIECE_DEFS);
}

function pieceOf(state: CombatState, side: "player" | "enemy", id: string) {
  const piece = state[side].board.pieces.find((p) => p.instanceId === id);
  if (!piece) throw new Error(`No ${side} piece "${id}"`);
  return piece;
}

/** Orbs resting anywhere inside the Corner Core (core cell + elbow cell). */
const carried = (s: CombatState) => pieceOf(s, "player", CORE).cellStates.filter((c) => c.orb !== null).length;

const flip: Act = (s) => {
  const res = flipPiece(s, PIECE_DEFS, CORE);
  if (!res.ok) throw new Error(`Flip refused on turn ${s.turn}: ${res.reason}`);
  return res.state;
};

const ROTATIONS: Rotation[] = [0, 1, 2, 3];

/** Every legal `movePiece` destination pose for the Corner Core in `state`. */
function legalMoves(state: CombatState) {
  const out: { x: number; y: number; rotation: Rotation; flipped: boolean }[] = [];
  for (let x = 0; x < LIVE_WIRE.boardWidth; x++)
    for (let y = 0; y < LIVE_WIRE.boardHeight; y++)
      for (const rotation of ROTATIONS)
        for (const flipped of [false, true])
          if (canMovePiece(state, PIECE_DEFS, CORE, x, y, rotation, flipped).ok) out.push({ x, y, rotation, flipped });
  return out;
}

const moveTo =
  (x: number, y: number, rotation: Rotation, flipped: boolean): Act =>
  (s) => {
    const res = movePiece(s, PIECE_DEFS, CORE, x, y, rotation, flipped);
    if (!res.ok) throw new Error(`Move refused on turn ${s.turn}: ${res.reason}`);
    return res.state;
  };

const advanceTo = (turn: number, actions: Record<number, Act> = {}) => {
  let s = freshState();
  while (s.turn < turn) {
    const act = actions[s.turn];
    if (act) s = act(s);
    s = stepTick(s, PIECE_DEFS, LIVE_WIRE).nextState;
  }
  return s;
};

interface RunLog {
  final: CombatState;
  ticks: number;
  /** Compact per-tick trace of every hit and shield (used to compare lines). */
  trace: string[];
  playerHits: number[];
  playerShields: number[];
}

/**
 * Runs the fight; `actions[turn]` is applied during that turn's action phase (before its tick).
 * Turn `n` is followed by tick `n`.
 */
function play(actions: Record<number, Act> = {}): RunLog {
  let state = freshState();
  const log: RunLog = { final: state, ticks: 0, trace: [], playerHits: [], playerShields: [] };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, LIVE_WIRE);
    log.ticks++;
    for (const e of r.events) {
      if (e.type === "damage") {
        log.trace.push(`t${log.ticks} ${e.sourceSide} hits ${e.raw} (blocked ${e.blocked})`);
        if (e.sourceSide === "player" && e.hpLoss > 0) log.playerHits.push(log.ticks);
      }
      if (e.type === "shield") {
        log.trace.push(`t${log.ticks} ${e.side} shield ${e.value}`);
        if (e.side === "player") log.playerShields.push(log.ticks);
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

const flipsOn = (...turns: number[]) => Object.fromEntries(turns.map((t) => [t, flip]));

describe("Arc 1 · L5 Live Wire", () => {
  it("is tagged as the fifth Arc 1 intro level on an S board", () => {
    expect(LIVE_WIRE.id).toBe("arc1-05-live-wire");
    expect(LIVE_WIRE.arcId).toBe("arc-1");
    expect(LIVE_WIRE.levelIndex).toBe(5);
    expect(LIVE_WIRE.levelKind).toBe("intro");
    expect(LIVE_WIRE.difficulty).toBe(2);
    expect(LIVE_WIRE.subtitle).toBe("Flip mid-flight");
    expect([LIVE_WIRE.boardWidth, LIVE_WIRE.boardHeight]).toEqual([5, 4]);
  });

  describe("legality", () => {
    it("builds both boards, with an empty Bin and 1 mana for exactly one live edit", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(LIVE_WIRE.playerStarterPieces.length);
      expect(s.enemy.board.pieces).toHaveLength(LIVE_WIRE.enemyInitialPieces.length);
      expect(s.tray).toEqual([]);
      expect(s.player.mana).toBe(1);
      expect(s.player.maxMana).toBe(1);
    });

    it("locks every starter except the Corner Core (2M), bracketed N/S by pylons", () => {
      const s = freshState();
      const unlocked = s.player.board.pieces.filter((p) => !p.locked);
      expect(unlocked.map((p) => p.instanceId)).toEqual([CORE]);
      const core = pieceOf(s, "player", CORE);
      expect(core).toMatchObject({ defId: "core_elbow", x: 2, y: 2, rotation: 0 });
      expect(Boolean(core.flipped)).toBe(false);
      expect(PIECE_DEFS.core_elbow.cost).toBe(2);
      expect(LIVE_WIRE.playerBlockedCells).toEqual(
        expect.arrayContaining([
          { x: 2, y: 1 },
          { x: 2, y: 3 },
        ]),
      );
    });

    it("builds the rival strictly from real rivalTwin hardware", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      for (const spec of LIVE_WIRE.enemyInitialPieces) {
        expect(rivalIds.has(spec.defId), spec.defId).toBe(true);
        expect(PIECE_DEFS[spec.defId].owner).toBe("enemy");
      }
      // Quickdraw's switch is the very same Elbow Pipe module the Corner Core is built around.
      expect(PIECE_DEFS["enemy_elbow"].name).toBe(PIECE_DEFS["elbow_pipe"].name);
    });

    it("has exactly one scripted shift: a pure flip of Quickdraw's own elbow (rotation kept)", () => {
      expect(LIVE_WIRE.scriptedEvents).toHaveLength(1);
      const [shift] = LIVE_WIRE.scriptedEvents;
      expect(shift.turn).toBe(SHIFT_TURN);
      expect(shift.action).toEqual({ type: "rotate_piece", instanceId: RIVAL_ELBOW, rotation: 0, flipped: false });
      const spec = LIVE_WIRE.enemyInitialPieces.find((p) => p.instanceId === RIVAL_ELBOW)!;
      expect(spec).toMatchObject({ rotation: 0, flipped: true });
    });

    it("the scripted flip really fires, changing only the rival elbow's mirror state", () => {
      let s = freshState();
      let fired: ScriptEvent | undefined;
      while (s.turn < SHIFT_TURN) {
        expect(pieceOf(s, "enemy", RIVAL_ELBOW).flipped).toBe(true);
        const r = stepTick(s, PIECE_DEFS, LIVE_WIRE);
        fired ??= r.events.find((e): e is ScriptEvent => e.type === "script_event");
        s = r.nextState;
      }
      const rivalElbow = pieceOf(s, "enemy", RIVAL_ELBOW);
      expect(Boolean(rivalElbow.flipped)).toBe(false);
      expect(rivalElbow.rotation).toBe(0);
      // Quickdraw flips a LOADED elbow — its resting orb swings into its cannon lane.
      expect(rivalElbow.cellStates[0].orb).not.toBeNull();
      expect(fired?.turn).toBe(SHIFT_TURN);
      expect(fired?.actions).toEqual([
        { kind: "rotate", instanceId: RIVAL_ELBOW, defId: "enemy_elbow", x: 2, y: 3, fromRotation: 0, toRotation: 0, fromFlipped: true },
      ]);
    });

    it("previews the shift on the Time Spine (+3) on turn 5, before the answering orb even exists", () => {
      const s = advanceTo(SHIFT_TURN - 3);
      const ahead = simulateAhead(s, PIECE_DEFS, LIVE_WIRE, 3);
      expect(ahead).toHaveLength(3);
      expect(ahead.slice(0, 2).some((r) => r.events.some((e) => e.type === "script_event"))).toBe(false);
      expect(ahead[2].events.some((e) => e.type === "script_event")).toBe(true);
      // The core's current orb is the tick-7 shield; the first answering orb is born on tick 6.
      expect(carried(s)).toBe(1);
      expect(pieceOf(s, "player", CORE).cellStates[1].orb).toBeNull();
    });

    it("the Corner Core carries exactly one orb in EVERY action phase up to the win (so any move drops one)", () => {
      let s = freshState();
      const winning = flipsOn(SHIFT_TURN);
      while (s.turn <= WIN_TICK) {
        expect(carried(s), `turn ${s.turn}`).toBe(1);
        const act = winning[s.turn];
        if (act) s = act(s);
        s = stepTick(s, PIECE_DEFS, LIVE_WIRE).nextState;
      }
    });
  });

  describe("anti-cheese", () => {
    it("rotation is physically impossible: pylons block CW and CCW, in both mirror states, every turn", () => {
      for (let turn = 1; turn <= WIN_TICK; turn++) {
        for (const pre of [undefined, flip]) {
          let s = advanceTo(turn);
          if (pre) s = pre(s);
          for (const steps of [1, 3] as const) {
            const check = canRotatePiece(s, PIECE_DEFS, CORE, steps);
            expect(check.ok, `turn ${turn} ${pre ? "flipped" : "unflipped"} rot ${steps}`).toBe(false);
            if (!check.ok) expect(check.reason).toMatch(/blocked/);
          }
        }
      }
    });

    it("remove + re-place is impossible: the Corner Core costs 2M and max mana is 1M", () => {
      for (const turn of [1, 6, 7, SHIFT_TURN]) {
        for (const pre of [undefined, flip]) {
          let s = advanceTo(turn);
          if (pre) s = pre(s);
          const removed = removePiece(s, PIECE_DEFS, CORE);
          expect(removed.ok).toBe(true);
          const after = removed.state;
          expect(after.player.mana).toBe(1);
          const [item] = after.tray;
          expect(item.defId).toBe("core_elbow");
          for (const flipped of [false, true]) {
            const check = canPlacePiece(after, PIECE_DEFS, item.trayId, 2, 2, 0, flipped);
            expect(check.ok).toBe(false);
            if (!check.ok) expect(check.reason).toMatch(/Not enough mana \(need 2, have 1\)/);
          }
          // …and it never becomes affordable on a later turn either.
          let later = after;
          for (let i = 0; i < 4; i++) later = stepTick(later, PIECE_DEFS, LIVE_WIRE).nextState;
          expect(later.player.mana).toBe(1);
          expect(canPlacePiece(later, PIECE_DEFS, item.trayId, 2, 2, 0, true).ok).toBe(false);
        }
      }
    });

    it("pylons leave the flipped in-place pose as the ONLY legal pose whose elbow feeds the cannon", () => {
      const poses = legalMoves(freshState());
      expect(poses.length).toBeGreaterThan(0);
      const feedsCannon = poses.filter((p) => {
        // Elbow cell (index 1) must sit at (1,2) with its N output into the cannon at (1,1): rot 0 only.
        if (p.rotation !== 0) return false;
        const elbowX = p.x + (p.flipped ? -1 : 1);
        return elbowX === 1 && p.y === 2;
      });
      expect(feedsCannon).toEqual([{ x: 2, y: 2, rotation: 0, flipped: true }]);
    });

    it("MOVING into the flipped pose on the shift turn drops the carried orb and loses", () => {
      for (const turn of [SHIFT_TURN - 1, SHIFT_TURN]) {
        const r = play({
          [turn]: (s) => {
            expect(carried(s)).toBe(1);
            const next = moveTo(2, 2, 0, true)(s);
            const moved = pieceOf(next, "player", CORE);
            expect(moved.flipped).toBe(true);
            expect(carried(next)).toBe(0);
            return next;
          },
        });
        expect(r.playerHits[0]).toBe(10);
        expect(r.final.outcome).toBe("defeat");
      }
    });

    it("EVERY legal move on EVERY turn up to the win loses — with or without the clutch flip", () => {
      for (let turn = 1; turn <= WIN_TICK; turn++) {
        for (const pose of legalMoves(advanceTo(turn))) {
          const label = `move on turn ${turn} to (${pose.x},${pose.y}) rot ${pose.rotation}${pose.flipped ? " flipped" : ""}`;
          const mv = moveTo(pose.x, pose.y, pose.rotation, pose.flipped);
          expect(play({ [turn]: mv }).final.outcome, label).toBe("defeat");
          // Combined with the clutch flip on either winning turn (before or after the move). A pose
          // the earlier flip already reached is no move at all, so that line is skipped.
          for (const flipTurn of [SHIFT_TURN - 1, SHIFT_TURN]) {
            if (flipTurn === turn) continue;
            let moved = false;
            const r = play({
              [turn]: (s) => {
                const res = movePiece(s, PIECE_DEFS, CORE, pose.x, pose.y, pose.rotation, pose.flipped);
                moved = res.ok;
                return res.state;
              },
              [flipTurn]: (s) => {
                const res = flipPiece(s, PIECE_DEFS, CORE);
                return res.ok ? res.state : s;
              },
            });
            if (moved) expect(r.final.outcome, `${label} + flip on turn ${flipTurn}`).toBe("defeat");
          }
        }
      }
    });
  });

  describe("losing lines", () => {
    it("passive play (never flipping) loses: the clamp only halves Quickdraw's drawn volleys", () => {
      const r = play();
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
    });

    it("flipping on turn 1 and never again loses: the barrier eats every phase-1 shot while pings land", () => {
      const r = play(flipsOn(1));
      expect(r.trace).toContain("t2 player hits 2 (blocked 2)");
      expect(r.trace).toContain("t4 player hits 2 (blocked 2)");
      expect(r.trace).toContain("t6 player hits 2 (blocked 2)");
      expect(r.final.outcome).toBe("defeat");
    });

    it.each([5, 6])("flipping one beat too early (turn %i) loses: the shot bounces off the barrier", (turn) => {
      const r = play(flipsOn(turn));
      expect(r.trace).toContain("t6 player hits 2 (blocked 2)");
      expect(r.final.outcome).toBe("defeat");
    });

    it.each([9, 10])("flipping one beat too late (turn %i) loses the race", (turn) => {
      const r = play(flipsOn(turn));
      expect(r.playerHits[0]).toBe(10);
      expect(r.final.outcome).toBe("defeat");
    });

    it("toggling every turn loses (zero repetitive toggling)", () => {
      const turns = Array.from({ length: HORIZON }, (_, i) => i + 1);
      expect(play(flipsOn(...turns)).final.outcome).toBe("defeat");
    });
  });

  describe("winning line", () => {
    it("the clutch flip on turn 8 keeps the resting orb in the elbow and costs exactly 1M", () => {
      const s = advanceTo(SHIFT_TURN);
      const before = pieceOf(s, "player", CORE).cellStates[1].orb;
      expect(before).not.toBeNull();
      const check = canFlipPiece(s, PIECE_DEFS, CORE);
      expect(check.ok && check.cost).toBe(1);
      const after = flip(s);
      const core = pieceOf(after, "player", CORE);
      expect(core.flipped).toBe(true);
      expect(core.rotation).toBe(0);
      expect(core.x).toBe(2);
      expect(core.cellStates[1].orb).toEqual(before);
      expect(after.player.mana).toBe(0);
    });

    it.each([7, 8])("one flip on turn %i wins cleanly on tick 12 (8–14 tick budget)", (turn) => {
      const r = play(flipsOn(turn));
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(WIN_TICK);
      expect(r.ticks).toBeGreaterThanOrEqual(8);
      expect(r.ticks).toBeLessThanOrEqual(14);
      expect(r.playerHits).toEqual([8, 10, 12]);
      expect(r.playerShields).toEqual([3, 5, 7]);
      expect(r.final.player.hp).toBe(2);
      expect(r.final.enemy.hp).toBe(0);
    });

    it("every winning flip schedule (turns 1–13) is the same single clutch flip in effect", () => {
      const intended = play(flipsOn(SHIFT_TURN)).trace.join("\n");
      const winners: number[][] = [];
      for (let mask = 0; mask < 1 << 13; mask++) {
        const turns = Array.from({ length: 13 }, (_, i) => i + 1).filter((t) => mask & (1 << (t - 1)));
        const r = play(flipsOn(...turns));
        if (r.final.outcome !== "victory") continue;
        winners.push(turns);
        expect(r.trace.join("\n"), `flips on ${turns.join(",")}`).toBe(intended);
      }
      const fewest = Math.min(...winners.map((w) => w.length));
      expect(fewest).toBe(1);
      expect(winners.filter((w) => w.length === 1)).toEqual([[7], [8]]);
    }, 15_000);
  });
});
