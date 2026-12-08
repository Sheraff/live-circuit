import { describe, expect, it } from "vitest";
import { canPlacePiece, flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { getFootprint, getPieceCells, isPoseEquivalent, validateFootprint } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { LEFT_HAND } from "./l03_left_hand";

const ROTATIONS: Rotation[] = [0, 1, 2, 3];
/** Generous horizon: the Mirror Rig kills a passive player on tick 9. */
const HORIZON = 30;
/** Anchor cells for the two flipped Corner Cores (elbow lands at (1,1) and (2,3) below the cannons). */
const SLOT_A = { x: 2, y: 1 };
const SLOT_B = { x: 3, y: 3 };

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type TurnPlan = (state: CombatState, turn: number) => CombatState;

function freshState(): CombatState {
  return createCombatState(LEFT_HAND, PIECE_DEFS);
}

function step(state: CombatState): {
  state: CombatState;
  hit: number;
  playerClashes: number;
  playerSpills: number;
  rivalClashesOrSpills: number;
} {
  const r = stepTick(state, PIECE_DEFS, LEFT_HAND);
  let hit = 0;
  let playerClashes = 0;
  let playerSpills = 0;
  let rivalClashesOrSpills = 0;
  for (const e of r.events) {
    if (e.type === "damage" && (e as DamageEvent).sourceSide === "player") hit += (e as DamageEvent).hpLoss;
    if (e.type === "orb_clash" && e.side === "player") playerClashes++;
    if (e.type === "orb_spill" && e.side === "player") playerSpills++;
    if ((e.type === "orb_clash" || e.type === "orb_spill") && e.side === "enemy") rivalClashesOrSpills++;
  }
  return { state: r.nextState, hit, playerClashes, playerSpills, rivalClashesOrSpills };
}

function play(plan: TurnPlan, start: CombatState = freshState()) {
  let state = start;
  let ticks = 0;
  let playerClashes = 0;
  let playerSpills = 0;
  let rivalClashesOrSpills = 0;
  const hitsByTick: Record<number, number> = {};
  while (state.outcome === "ongoing" && ticks < HORIZON) {
    state = plan(state, ticks + 1);
    const r = step(state);
    ticks++;
    if (r.hit > 0) hitsByTick[ticks] = r.hit;
    playerClashes += r.playerClashes;
    playerSpills += r.playerSpills;
    rivalClashesOrSpills += r.rivalClashesOrSpills;
    state = r.state;
  }
  return { final: state, ticks, hitsByTick, playerClashes, playerSpills, rivalClashesOrSpills };
}

function mustPlace(state: CombatState, x: number, y: number, rotation: Rotation, flipped: boolean): CombatState {
  const r = placePiece(state, PIECE_DEFS, state.tray[0].trayId, x, y, rotation, flipped);
  expect(r.ok, r.ok ? "" : r.reason).toBe(true);
  return r.state;
}

function cleanPlan(schedule: Array<{ turn: number; slot: { x: number; y: number } }>): TurnPlan {
  return (state, turn) => {
    let s = state;
    for (const { slot } of schedule.filter((e) => e.turn === turn)) s = mustPlace(s, slot.x, slot.y, 0, true);
    return s;
  };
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
      playerMaxHp: 16,
      enemyMaxHp: 8,
      playerMaxMana: 4,
    });
    expect(LEFT_HAND.scriptedEvents).toEqual([]);
  });

  it("uses 3 plain landmark-only hints with zero coordinates, compass words, or Time Spine references", () => {
    expect(LEFT_HAND.hints).toHaveLength(3);
    const prose = [LEFT_HAND.description, ...(LEFT_HAND.hints ?? [])].join(" ");
    expect(prose).not.toMatch(/\(\d+,\s*\d+\)/);
    expect(prose).not.toMatch(/\b(north|south|east|west)\b/i);
    expect(prose).not.toMatch(/time spine|\bspine\b|\(tab\)/i);
  });

  it("builds a legal combat state with two locked cannons, two pylons, and two Corner Cores in the Bin", () => {
    expect(() => freshState()).not.toThrow();
    const state = freshState();
    expect(state.player.board.pieces).toHaveLength(2);
    expect(state.enemy.board.pieces).toHaveLength(6);
    expect(state.player.board.blockedCells).toEqual([
      { x: 0, y: 1 },
      { x: 1, y: 3 },
    ]);
    expect(state.enemy.board.blockedCells).toEqual([
      { x: 2, y: 0 },
      { x: 3, y: 2 },
    ]);
    expect(LEFT_HAND.playerTrayDefIds).toEqual(["core_elbow", "core_elbow"]);
    expect(PIECE_DEFS.core_elbow.cost).toBe(2);
    expect(state.player.mana).toBe(4);
  });

  it("core_elbow is genuinely chiral: no unflipped rotation matches any flipped pose", () => {
    const def = PIECE_DEFS.core_elbow;
    for (const rUnflipped of ROTATIONS) {
      for (const rFlipped of ROTATIONS) {
        expect(isPoseEquivalent(def, rUnflipped, false, rFlipped, true)).toBe(false);
      }
    }
    // Verify all 4 unflipped rotations turn left (E→N, S→E, W→S, N→W) and all 4 flipped turn right (W→N, N→E, E→S, S→W).
    const bends = (flipped: boolean) =>
      ROTATIONS.map((r) => {
        const [core, elbow] = getFootprint(def, 0, 0, r, flipped);
        const coreOut = (["N", "E", "S", "W"] as const).find((d) => core.ports[d] === "output")!;
        const elbowOut = (["N", "E", "S", "W"] as const).find((d) => elbow.ports[d] === "output")!;
        return `${coreOut}→${elbowOut}`;
      });
    expect(bends(false)).toEqual(["E→N", "S→E", "W→S", "N→W"]);
    expect(bends(true)).toEqual(["W→N", "N→E", "E→S", "S→W"]);
  });

  it("Mirror Rig is static, built strictly from honest rivalTwin hardware, with 0 spills or clashes", () => {
    expect(LEFT_HAND.enemyInitialPieces.map((p) => p.defId).sort()).toEqual(
      ["enemy_cannon", "enemy_cannon", "enemy_elbow", "enemy_elbow", "enemy_emitter", "enemy_emitter"].sort(),
    );
    for (const spec of LEFT_HAND.enemyInitialPieces) {
      const def = PIECE_DEFS[spec.defId];
      expect(def?.owner).toBe("enemy");
      expect(Object.values(PIECE_DEFS).some((p) => p.owner !== "enemy" && p.name === def.name)).toBe(true);
      expect(spec.initialOrbs ?? []).toEqual([]);
    }
    const { final, ticks, rivalClashesOrSpills } = play((s) => s);
    expect(final.outcome).toBe("defeat");
    expect(ticks).toBe(9);
    expect(rivalClashesOrSpills).toBe(0);
  });

  it("passive play loses on tick 9 (rival hits 4 on ticks 3, 5, 7, 9)", () => {
    const { final, ticks, hitsByTick } = play((s) => s);
    expect(final.outcome).toBe("defeat");
    expect(ticks).toBe(9);
    expect(hitsByTick).toEqual({});
    expect(final.enemy.hp).toBe(LEFT_HAND.enemyMaxHp);
  });

  it("exhaustive geometry check: NO legal unflipped core_elbow pose anywhere on the board can place an open North port under either cannon", () => {
    const state = freshState();
    const def = PIECE_DEFS.core_elbow;
    const targets = new Set(["1,1", "2,3"]);
    for (let y = 0; y < LEFT_HAND.boardHeight; y++) {
      for (let x = 0; x < LEFT_HAND.boardWidth; x++) {
        for (const r of ROTATIONS) {
          const fp = getFootprint(def, x, y, r, false);
          if (!validateFootprint(state.player.board, PIECE_DEFS, fp).ok) continue;
          for (const cell of fp) {
            if (targets.has(`${cell.x},${cell.y}`)) {
              expect(cell.ports.N, `unflipped (${x},${y}) r${r} cell ${cell.cellIndex}`).toBe("closed");
            }
          }
        }
      }
    }
  });

  it("exhaustive unflipped combat check: EVERY legal unflipped placement (1 or 2 Corner Cores, any cells/rotations) deals 0 damage and loses", () => {
    const s0 = freshState();
    const unflippedPoses: Array<{ x: number; y: number; r: Rotation }> = [];
    for (let y = 0; y < LEFT_HAND.boardHeight; y++) {
      for (let x = 0; x < LEFT_HAND.boardWidth; x++) {
        for (const r of ROTATIONS) {
          if (canPlacePiece(s0, PIECE_DEFS, s0.tray[0].trayId, x, y, r, false).ok) {
            unflippedPoses.push({ x, y, r });
          }
        }
      }
    }
    expect(unflippedPoses.length).toBeGreaterThan(0);

    // Every single unflipped placement loses with 0 damage.
    for (const p of unflippedPoses) {
      const res = play((s, turn) => (turn === 1 ? mustPlace(s, p.x, p.y, p.r, false) : s));
      expect(res.final.outcome, `1 unflipped at (${p.x},${p.y}) r${p.r}`).toBe("defeat");
      expect(res.hitsByTick).toEqual({});
    }

    // Every pair of unflipped placements (both placed on turn 1) ALSO loses with 0 damage!
    let pairsChecked = 0;
    for (let i = 0; i < unflippedPoses.length; i++) {
      const a = unflippedPoses[i];
      const s1 = mustPlace(s0, a.x, a.y, a.r, false);
      for (let j = i; j < unflippedPoses.length; j++) {
        const b = unflippedPoses[j];
        const placedB = placePiece(s1, PIECE_DEFS, s1.tray[0].trayId, b.x, b.y, b.r, false);
        if (!placedB.ok) continue;
        pairsChecked++;
        const res = play((s) => s, placedB.state);
        expect(res.final.outcome, `pair (${a.x},${a.y})r${a.r} + (${b.x},${b.y})r${b.r}`).toBe("defeat");
        expect(res.hitsByTick).toEqual({});
      }
    }
    expect(pairsChecked).toBeGreaterThan(20);
  });

  it("exhaustive single-pose check: ONLY the two flipped slots (2,1) and (3,3) at rot 0 ever hit a cannon — and one lane alone still loses", () => {
    const s0 = freshState();
    const damagingPoses: string[] = [];
    for (let y = 0; y < LEFT_HAND.boardHeight; y++) {
      for (let x = 0; x < LEFT_HAND.boardWidth; x++) {
        for (const r of ROTATIONS) {
          for (const flipped of [false, true]) {
            const placed = placePiece(s0, PIECE_DEFS, s0.tray[0].trayId, x, y, r, flipped);
            if (!placed.ok) continue;
            const res = play((s) => s, placed.state);
            // A single Corner Core can NEVER win on its own.
            expect(res.final.outcome, `single (${x},${y}) r${r} f=${flipped}`).toBe("defeat");
            if (Object.keys(res.hitsByTick).length > 0) {
              damagingPoses.push(`(${x},${y})r${r}${flipped ? "F" : ""}`);
              expect(res.hitsByTick).toEqual({ 4: 2, 6: 2, 8: 2 });
            }
          }
        }
      }
    }
    expect(damagingPoses.sort()).toEqual(["(2,1)r0F", "(3,3)r0F"]);
  });

  it("intended line: flipping both Corner Cores with F on turn 1 wins cleanly on tick 6 with 0 clashes and 0 spills", () => {
    const { final, ticks, hitsByTick, playerClashes, playerSpills, rivalClashesOrSpills } = play(
      cleanPlan([
        { turn: 1, slot: SLOT_A },
        { turn: 1, slot: SLOT_B },
      ]),
    );
    expect(final.outcome).toBe("victory");
    expect(ticks).toBe(6);
    expect(hitsByTick).toEqual({ 4: 4, 6: 4 });
    expect(final.player.hp).toBe(8);
    expect(final.enemy.hp).toBe(0);
    expect(playerClashes).toBe(0);
    expect(playerSpills).toBe(0);
    expect(rivalClashesOrSpills).toBe(0);
  });

  it("the placed flipped Corner Cores feed directly into both locked cannons (W → N)", () => {
    let state = freshState();
    state = mustPlace(state, SLOT_A.x, SLOT_A.y, 0, true);
    state = mustPlace(state, SLOT_B.x, SLOT_B.y, 0, true);
    expect(state.player.mana).toBe(0);
    const cores = state.player.board.pieces.filter((p) => p.defId === "core_elbow");
    expect(cores).toHaveLength(2);
    for (const core of cores) {
      const [prod, elbow] = getPieceCells(core, PIECE_DEFS.core_elbow);
      expect(prod.ports.W).toBe("output");
      expect(elbow.ports.E).toBe("input");
      expect(elbow.ports.N).toBe("output");
    }
  });

  it("staggered line: placing one flipped Corner Core on turn 1 and the second on turn 2 (either order) wins cleanly on tick 7", () => {
    for (const [first, second] of [
      [SLOT_A, SLOT_B],
      [SLOT_B, SLOT_A],
    ]) {
      const { final, ticks, hitsByTick, playerClashes, playerSpills } = play(
        cleanPlan([
          { turn: 1, slot: first },
          { turn: 2, slot: second },
        ]),
      );
      expect(final.outcome).toBe("victory");
      expect(ticks).toBe(7);
      expect(hitsByTick).toEqual({ 4: 2, 5: 2, 6: 2, 7: 2 });
      expect(final.player.hp).toBe(4);
      expect(playerClashes).toBe(0);
      expect(playerSpills).toBe(0);
    }
  });

  it("learning room: discovering F on turn 2 (placing both on turn 2, or turn 2 + turn 3) still wins", () => {
    const bothTurn2 = play(
      cleanPlan([
        { turn: 2, slot: SLOT_A },
        { turn: 2, slot: SLOT_B },
      ]),
    );
    expect(bothTurn2.final.outcome).toBe("victory");
    expect(bothTurn2.ticks).toBe(7);
    expect(bothTurn2.playerClashes).toBe(0);

    const turn2And3 = play(
      cleanPlan([
        { turn: 2, slot: SLOT_A },
        { turn: 3, slot: SLOT_B },
      ]),
    );
    expect(turn2And3.final.outcome).toBe("victory");
    expect(turn2And3.ticks).toBe(8);
    expect(turn2And3.final.player.hp).toBe(4);
    expect(turn2And3.playerClashes).toBe(0);
  });

  it("F on the board: dropping unflipped at default rot 0 on (2,1) then pressing F once (free on a just-placed piece) snaps straight into Cannon A and wins on tick 6", () => {
    const { final, ticks, playerClashes } = play((s, turn) => {
      if (turn !== 1) return s;
      // Place unflipped at (2,1) rot 0 (core at (2,1), elbow at (3,1)), then press F once → rot 0 flipped (elbow at (1,1) → Cannon A)!
      let cur = mustPlace(s, SLOT_A.x, SLOT_A.y, 0, false);
      const idA = cur.player.board.pieces.find((p) => p.defId === "core_elbow" && p.x === SLOT_A.x)!.instanceId;
      const flippedA = flipPiece(cur, PIECE_DEFS, idA);
      expect(flippedA.ok).toBe(true);
      cur = flippedA.state;
      // Second slot: drop directly flipped.
      cur = mustPlace(cur, SLOT_B.x, SLOT_B.y, 0, true);
      expect(cur.player.mana).toBe(0);
      return cur;
    });
    expect(final.outcome).toBe("victory");
    expect(ticks).toBe(6);
    expect(playerClashes).toBe(0);
  });

  it("locked starter cannons refuse rotate, flip, move, and remove without spending mana", () => {
    const state = freshState();
    for (const spec of LEFT_HAND.playerStarterPieces) {
      expect(spec.locked).toBe(true);
      for (const res of [
        rotatePiece(state, PIECE_DEFS, spec.instanceId),
        flipPiece(state, PIECE_DEFS, spec.instanceId),
        movePiece(state, PIECE_DEFS, spec.instanceId, 0, 0),
        removePiece(state, PIECE_DEFS, spec.instanceId),
      ]) {
        expect(res.ok).toBe(false);
        expect(res.state.player.mana).toBe(state.player.mana);
      }
    }
  });
});
