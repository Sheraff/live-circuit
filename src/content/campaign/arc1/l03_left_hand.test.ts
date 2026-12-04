import { describe, expect, it } from "vitest";
import { flipPiece, placePiece, rotatePiece } from "../../../engine/actions";
import { DIRECTIONS, getPieceCells, isPoseEquivalent } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { LEFT_HAND } from "./l03_left_hand";

const ROTATIONS: Rotation[] = [0, 1, 2, 3];
/** Generous horizon: the rival kills a passive player on tick 7. */
const HORIZON = 30;
/** The two left-turn corners (each needs a mirrored W → N elbow). */
const CORNER_A = { x: 2, y: 1 };
const CORNER_B = { x: 2, y: 3 };
const CORNERS = [CORNER_A, CORNER_B];

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
/** One turn's worth of player actions, applied before that turn's tick. */
type TurnPlan = (state: CombatState, turn: number) => CombatState;

function freshState(): CombatState {
  return createCombatState(LEFT_HAND, PIECE_DEFS);
}

function step(state: CombatState): { state: CombatState; hit: number } {
  const r = stepTick(state, PIECE_DEFS, LEFT_HAND);
  let hit = 0;
  for (const e of r.events) {
    if (e.type === "damage" && (e as DamageEvent).sourceSide === "player") hit += (e as DamageEvent).hpLoss;
  }
  return { state: r.nextState, hit };
}

/**
 * Plays `plan` before every tick until the combat ends (or `HORIZON`). Returns the final state, the
 * tick it ended on and the player's damage per tick (`hitsByTick[t]`, only ticks with a hit).
 */
function play(plan: TurnPlan, start: CombatState = freshState()) {
  let state = start;
  let ticks = 0;
  const hitsByTick: Record<number, number> = {};
  while (state.outcome === "ongoing" && ticks < HORIZON) {
    state = plan(state, ticks + 1);
    const r = step(state);
    ticks++;
    if (r.hit > 0) hitsByTick[ticks] = r.hit;
    state = r.state;
  }
  return { final: state, ticks, hitsByTick };
}

function mustPlace(state: CombatState, x: number, y: number, rotation: Rotation, flipped: boolean): CombatState {
  const r = placePiece(state, PIECE_DEFS, state.tray[0].trayId, x, y, rotation, flipped);
  expect(r.ok, r.ok ? "" : r.reason).toBe(true);
  return r.state;
}

/** Rotates a piece CW `steps` times (only the first quarter turn of the turn costs 1M). */
function rotateBy(state: CombatState, instanceId: string, steps: number) {
  let r = rotatePiece(state, PIECE_DEFS, instanceId, 1);
  for (let i = 1; i < steps && r.ok; i++) r = rotatePiece(r.state, PIECE_DEFS, instanceId, 1);
  return r;
}

function elbowAt(state: CombatState, x: number, y: number) {
  return state.player.board.pieces.find((p) => p.defId === "elbow_pipe" && p.x === x && p.y === y);
}

/** Places flipped (W → N) elbows at the given corners on the given turns, then hands-off. */
function cleanPlan(schedule: Array<{ turn: number; corner: { x: number; y: number } }>): TurnPlan {
  return (state, turn) => {
    let s = state;
    for (const { corner } of schedule.filter((e) => e.turn === turn)) s = mustPlace(s, corner.x, corner.y, 1, true);
    return s;
  };
}

/**
 * Exhaustive search (F-free unless `allowFlip`): every line of play that only ever places Elbow Pipes UNFLIPPED (any
 * cell, any rotation) and rotates placed elbows (any delta), at most one 1M edit per turn as the
 * mana allows, re-decided before every single tick. Returns how many distinct turn-start states
 * were explored and whether ANY of them reaches victory.
 */
function searchLines(
  maxTicks: number,
  allowFlip = false,
): { explored: number; victory: boolean; bestEnemyHp: number } {
  const seen = new Set<string>();
  let victory = false;
  let bestEnemyHp = LEFT_HAND.enemyMaxHp;

  const keyOf = (s: CombatState) =>
    JSON.stringify([
      s.turn,
      s.player.hp,
      s.enemy.hp,
      s.tray.length,
      s.player.board.pieces.map((p) => [p.defId, p.x, p.y, p.rotation, Boolean(p.flipped), p.cellStates]),
    ]);

  const options = (s: CombatState): CombatState[] => {
    const out: CombatState[] = [s]; // do nothing
    if (s.tray.length > 0) {
      for (let y = 0; y < LEFT_HAND.boardHeight; y++) {
        for (let x = 0; x < LEFT_HAND.boardWidth; x++) {
          for (const r of ROTATIONS) {
            for (const flipped of allowFlip ? [false, true] : [false]) {
              const placed = placePiece(s, PIECE_DEFS, s.tray[0].trayId, x, y, r, flipped);
              if (placed.ok) out.push(placed.state);
            }
          }
        }
      }
    }
    for (const piece of s.player.board.pieces) {
      if (piece.locked) continue;
      for (const delta of [1, 2, 3]) {
        const rotated = rotateBy(s, piece.instanceId, delta);
        if (rotated.ok) out.push(rotated.state);
      }
    }
    return out;
  };

  const visit = (s: CombatState, tick: number) => {
    if (victory) return;
    const key = keyOf(s);
    if (seen.has(key)) return;
    seen.add(key);
    for (const opt of options(s)) {
      // F-free means F-free: no option may ever carry a mirrored player piece.
      if (!allowFlip) expect(opt.player.board.pieces.some((p) => p.flipped)).toBe(false);
      const next = step(opt).state;
      bestEnemyHp = Math.min(bestEnemyHp, next.enemy.hp);
      if (next.outcome === "victory") {
        victory = true;
        return;
      }
      if (next.outcome === "ongoing" && tick + 1 < maxTicks) visit(next, tick + 1);
    }
  };

  visit(freshState(), 0);
  return { explored: seen.size, victory, bestEnemyHp };
}

describe("Arc 1 · L3 Left Hand", () => {
  it("is tagged as the third Arc 1 intro level on a 4×4 board", () => {
    expect(LEFT_HAND).toMatchObject({
      id: "arc1-03-left-hand",
      arcId: "arc-1",
      levelIndex: 3,
      levelKind: "intro",
      difficulty: 1,
      boardWidth: 4,
      boardHeight: 4,
      playerMaxHp: 12,
      enemyMaxHp: 10,
    });
    expect(LEFT_HAND.scriptedEvents).toEqual([]);
  });

  it("builds a legal combat state (all starter / rival placements valid)", () => {
    expect(() => freshState()).not.toThrow();
    const state = freshState();
    expect(state.player.board.pieces).toHaveLength(LEFT_HAND.playerStarterPieces.length);
    expect(state.enemy.board.pieces).toHaveLength(LEFT_HAND.enemyInitialPieces.length);
    expect(state.player.board.blockedCells).toHaveLength(2);
    expect(state.enemy.board.blockedCells).toHaveLength(2);
  });

  it("anti-micro economy: 1 max mana and exactly two 1M Elbow Pipes in the Bin", () => {
    expect(LEFT_HAND.playerMaxMana).toBe(1);
    expect(LEFT_HAND.playerTrayDefIds).toEqual(["elbow_pipe", "elbow_pipe"]);
    expect(PIECE_DEFS.elbow_pipe.cost).toBe(1);
    expect(freshState().player.mana).toBe(1);
  });

  it("has two synchronized, primed, locked lanes: both corners receive orbs on the same ticks", () => {
    const cores = LEFT_HAND.playerStarterPieces.filter((p) => p.defId === "pulse_core");
    expect(cores).toHaveLength(2);
    for (const core of cores) {
      expect(core.locked).toBe(true);
      expect(core.rotation).toBe(1);
      expect(core.initialOrbs).toEqual([{ cellIndex: 0, value: 2 }]);
    }
    const cannons = LEFT_HAND.playerStarterPieces.filter((p) => p.defId === "rail_cannon");
    expect(cannons.map((c) => [c.x, c.y])).toEqual([
      [2, 0],
      [2, 2],
    ]);

    // Park dead-end catchers (unflipped W → S) in both corners and log every orb arrival per tick.
    let state = freshState();
    state = mustPlace(state, CORNER_A.x, CORNER_A.y, 1, false);
    state = { ...state, player: { ...state.player, mana: 1 } };
    state = mustPlace(state, CORNER_B.x, CORNER_B.y, 1, false);
    const arrivals: Record<string, number[]> = { A: [], B: [] };
    for (let tick = 1; tick <= 7; tick++) {
      const r = stepTick(state, PIECE_DEFS, LEFT_HAND);
      for (const e of r.events) {
        if (e.type !== "orb_move" || e.side !== "player") continue;
        if (e.toX === CORNER_A.x && e.toY === CORNER_A.y) arrivals.A.push(tick);
        if (e.toX === CORNER_B.x && e.toY === CORNER_B.y) arrivals.B.push(tick);
      }
      state = r.nextState;
    }
    expect(arrivals.A).toEqual([1, 3, 5, 7]);
    expect(arrivals.B).toEqual(arrivals.A);
  });

  it("Mirror Rig is static and built from real rivalTwin hardware with genuinely mirrored elbows", () => {
    expect(LEFT_HAND.enemyInitialPieces.map((p) => p.defId).sort()).toEqual(
      ["enemy_cannon", "enemy_cannon", "enemy_elbow", "enemy_elbow", "enemy_emitter", "enemy_emitter"].sort(),
    );
    for (const spec of LEFT_HAND.enemyInitialPieces) {
      expect(PIECE_DEFS[spec.defId]?.owner).toBe("enemy");
    }
    const def = PIECE_DEFS.enemy_elbow;
    const elbows = LEFT_HAND.enemyInitialPieces.filter((p) => p.defId === "enemy_elbow");
    expect(elbows).toHaveLength(2);
    for (const elbow of elbows) {
      expect(elbow.flipped).toBe(true);
      // No unflipped rotation reproduces the rival's pose: the mirror is real, not cosmetic.
      for (const r of ROTATIONS) expect(isPoseEquivalent(def, elbow.rotation, true, r, false)).toBe(false);
    }
    const state = freshState();
    for (const piece of state.enemy.board.pieces.filter((p) => p.defId === "enemy_elbow")) {
      const [cell] = getPieceCells(piece, def);
      expect(cell.ports.E).toBe("input");
      expect(cell.ports.S).toBe("output");
    }
  });

  it("passive play loses on tick 7 (rival hits 4 on ticks 3, 5, 7)", () => {
    const { final, ticks, hitsByTick } = play((s) => s);
    expect(final.outcome).toBe("defeat");
    expect(ticks).toBe(7);
    expect(hitsByTick).toEqual({});
    expect(final.enemy.hp).toBe(LEFT_HAND.enemyMaxHp);
  });

  it("no unflipped pose of either corner elbow accepts AND delivers an orb (every rotation leaks)", () => {
    const def = PIECE_DEFS.elbow_pipe;
    for (const r of ROTATIONS) {
      const [cell] = getPieceCells({ instanceId: "probe", defId: "elbow_pipe", x: 0, y: 0, rotation: r, cellStates: [] }, def);
      expect(cell.ports.W === "input" && cell.ports.N === "output").toBe(false);
    }
  });

  it("anti-cheese: NO static unflipped pair of elbows (turn 1 + turn 2, anywhere) deals ANY damage", () => {
    let legalPairs = 0;
    const damaging: string[] = [];
    for (let y1 = 0; y1 < 4; y1++)
      for (let x1 = 0; x1 < 4; x1++)
        for (const r1 of ROTATIONS) {
          const first = placePiece(freshState(), PIECE_DEFS, freshState().tray[0].trayId, x1, y1, r1, false);
          if (!first.ok) continue;
          const afterTick1 = step(first.state);
          for (let y2 = 0; y2 < 4; y2++)
            for (let x2 = 0; x2 < 4; x2++)
              for (const r2 of ROTATIONS) {
                const s = afterTick1.state;
                const second = placePiece(s, PIECE_DEFS, s.tray[0].trayId, x2, y2, r2, false);
                if (!second.ok) continue;
                legalPairs++;
                const { final, hitsByTick } = play((st) => st, second.state);
                const dealt = afterTick1.hit + Object.values(hitsByTick).reduce((a, b) => a + b, 0);
                if (dealt > 0 || final.outcome !== "defeat") damaging.push(`(${x1},${y1})r${r1} + (${x2},${y2})r${r2}`);
              }
        }
    // 16 cells − 4 locked starters − 2 pylons = 10 free cells: 10×4 first × 9×4 second.
    expect(legalPairs).toBe(10 * 4 * 9 * 4);
    expect(damaging).toEqual([]);
  });

  it("anti-cheese: ONE lane alone (even correctly flipped, never re-touched) loses", () => {
    for (const corner of CORNERS) {
      const { final, ticks, hitsByTick } = play(cleanPlan([{ turn: 1, corner }]));
      expect(final.outcome).toBe("defeat");
      expect(ticks).toBe(7);
      expect(hitsByTick).toEqual({ 2: 2, 4: 2, 6: 2 });
    }
  });

  it("anti-micro: Astra's exact rotation-only cheese (unflipped A, swing it every turn) now LOSES", () => {
    // Turn 1: unflipped Elbow at A, rot 1 (W → S). Turns 2..: alternate rot 3 (E → N, release)
    // and rot 1 (catch), spending the turn's only 1M on it every single turn.
    const { final, ticks, hitsByTick } = play((s, turn) => {
      if (turn === 1) return mustPlace(s, CORNER_A.x, CORNER_A.y, 1, false);
      const elbow = elbowAt(s, CORNER_A.x, CORNER_A.y)!;
      const r = rotateBy(s, elbow.instanceId, 2);
      expect(r.ok).toBe(true);
      expect(r.state.player.mana).toBe(0);
      return r.state;
    });
    expect(final.outcome).toBe("defeat");
    expect(ticks).toBe(7);
    expect(hitsByTick).toEqual({ 2: 2, 4: 2, 6: 2 });
    expect(final.enemy.hp).toBe(4);
  });

  it("anti-micro: a greedy multi-turn rotation adversary over BOTH unflipped elbows still LOSES", () => {
    // Every turn, spend the 1M on the most urgent unflipped elbow: release the one holding an orb
    // (swing to E → N), else re-arm one sitting in E → N (swing back to W → S), else place a fresh
    // unflipped catcher in an empty corner. Never presses F.
    const editsPerTurn: number[] = [];
    const { final, ticks, hitsByTick } = play((s) => {
      expect(s.player.mana).toBe(1);
      const elbows = CORNERS.map((c) => elbowAt(s, c.x, c.y));
      const loaded = elbows.find((e) => e && e.rotation === 1 && e.cellStates[0].orb !== null);
      const disarmed = elbows.find((e) => e && e.rotation === 3);
      let next = s;
      if (loaded) next = rotateBy(s, loaded.instanceId, 2).state;
      else if (disarmed) next = rotateBy(s, disarmed.instanceId, 2).state;
      else {
        const empty = CORNERS.find((c) => !elbowAt(s, c.x, c.y));
        if (empty && s.tray.length > 0) next = mustPlace(s, empty.x, empty.y, 1, false);
      }
      editsPerTurn.push(s.player.mana - next.player.mana);
      expect(next.player.board.pieces.some((p) => p.flipped)).toBe(false);
      return next;
    });
    expect(final.outcome).toBe("defeat");
    expect(ticks).toBe(7);
    // It spends its 1M on every single turn and still only ever lands one lane's worth.
    expect(editsPerTurn).toEqual([1, 1, 1, 1, 1, 1, 1]);
    const dealt = Object.values(hitsByTick).reduce((a, b) => a + b, 0);
    expect(dealt).toBeLessThanOrEqual(6);
    expect(final.enemy.hp).toBeGreaterThanOrEqual(4);
  });

  it("anti-micro PROOF: exhaustive search over EVERY F-free place/rotate line (re-decided each tick) never wins", () => {
    const { explored, victory, bestEnemyHp } = searchLines(8);
    expect(explored).toBeGreaterThan(1000);
    expect(victory).toBe(false);
    // The best any F-free line ever does is one lane's worth: 2 per orb on ticks 2, 4, 6.
    expect(bestEnemyHp).toBe(4);
  }, 60_000);

  it("search sanity: the same search, once mirrored placements are allowed, DOES find the win", () => {
    expect(searchLines(6, true).victory).toBe(true);
  }, 60_000);

  it("intended line: mirrored Elbows at A (turn 1) and B (turn 2) win cleanly on tick 6", () => {
    for (const [first, second] of [
      [CORNER_A, CORNER_B],
      [CORNER_B, CORNER_A],
    ]) {
      const { final, ticks, hitsByTick } = play(
        cleanPlan([
          { turn: 1, corner: first },
          { turn: 2, corner: second },
        ]),
      );
      expect(final.outcome).toBe("victory");
      expect(ticks).toBeGreaterThanOrEqual(6);
      expect(ticks).toBeLessThanOrEqual(8);
      expect(ticks).toBe(6);
      expect(hitsByTick).toEqual({ 2: 2, 4: 4, 6: 4 });
      expect(final.player.hp).toBe(4);
    }
  });

  it("the second mirrored Elbow may wait until turn 3, but not turn 4", () => {
    const late = play(
      cleanPlan([
        { turn: 1, corner: CORNER_A },
        { turn: 3, corner: CORNER_B },
      ]),
    );
    expect(late.final.outcome).toBe("victory");
    expect(late.ticks).toBe(6);

    const tooLate = play(
      cleanPlan([
        { turn: 1, corner: CORNER_A },
        { turn: 4, corner: CORNER_B },
      ]),
    );
    expect(tooLate.final.outcome).toBe("defeat");
  });

  it("the placed mirrored elbow really is a W → N left turn at both corners", () => {
    let state = freshState();
    state = mustPlace(state, CORNER_A.x, CORNER_A.y, 1, true);
    state = { ...state, player: { ...state.player, mana: 1 } };
    state = mustPlace(state, CORNER_B.x, CORNER_B.y, 1, true);
    for (const c of CORNERS) {
      const elbow = elbowAt(state, c.x, c.y)!;
      const [cell] = getPieceCells(elbow, PIECE_DEFS.elbow_pipe);
      expect(DIRECTIONS.filter((d) => cell.ports[d] !== "closed").sort()).toEqual(["N", "W"]);
      expect(cell.ports.W).toBe("input");
      expect(cell.ports.N).toBe("output");
    }
  });

  it("F is the lesson: dropping unflipped then pressing F (free on a just-placed piece) also wins", () => {
    const { final, ticks } = play((s, turn) => {
      if (turn > 2) return s;
      const corner = turn === 1 ? CORNER_A : CORNER_B;
      const placed = mustPlace(s, corner.x, corner.y, 3, false);
      const flipped = flipPiece(placed, PIECE_DEFS, elbowAt(placed, corner.x, corner.y)!.instanceId);
      expect(flipped.ok).toBe(true);
      return flipped.state;
    });
    expect(final.outcome).toBe("victory");
    expect(ticks).toBe(6);
  });

  it("recovery: an unflipped catcher at A on turn 1 can be fixed with F (+ free turns) on turn 2, B on turn 3, and still win", () => {
    const { final, ticks } = play((s, turn) => {
      if (turn === 1) return mustPlace(s, CORNER_A.x, CORNER_A.y, 1, false);
      if (turn === 2) {
        // F mirrors W → S into E → S; two more (free) quarter turns land on W → N.
        const id = elbowAt(s, CORNER_A.x, CORNER_A.y)!.instanceId;
        const flipped = flipPiece(s, PIECE_DEFS, id);
        expect(flipped.ok).toBe(true);
        const r = rotateBy(flipped.state, id, 2);
        expect(r.ok).toBe(true);
        expect(r.state.player.mana).toBe(0);
        const elbow = elbowAt(r.state, CORNER_A.x, CORNER_A.y)!;
        expect([elbow.rotation, elbow.flipped]).toEqual([1, true]);
        return r.state;
      }
      if (turn === 3) return mustPlace(s, CORNER_B.x, CORNER_B.y, 1, true);
      return s;
    });
    expect(final.outcome).toBe("victory");
    expect(ticks).toBe(6);
  });

  it("locked starter pieces refuse both rotatePiece and flipPiece without spending mana", () => {
    const state = freshState();
    for (const spec of LEFT_HAND.playerStarterPieces) {
      expect(spec.locked).toBe(true);
      const rot = rotatePiece(state, PIECE_DEFS, spec.instanceId);
      expect(rot.ok).toBe(false);
      expect(rot.state.player.mana).toBe(state.player.mana);
      const flip = flipPiece(state, PIECE_DEFS, spec.instanceId);
      expect(flip.ok).toBe(false);
      expect(flip.state.player.mana).toBe(state.player.mana);
    }
  });
});
