import { describe, expect, it } from "vitest";
import {
  canFlipPiece,
  canMovePiece,
  canPlacePiece,
  canRemovePiece,
  canRotatePiece,
  flipPiece,
  movePiece,
  placePiece,
  removePiece,
  rotatePiece,
} from "../../../engine/actions";
import { getFootprint, inBounds, isPoseEquivalent } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, PiecePlacementSpec, Rotation, TickResult } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { FIRST_LIGHT } from "./l01_first_light";

const MAX_TICKS = 40;
const ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];
const FLIPS: readonly boolean[] = [false, true];

function runToEnd(start: CombatState, maxTicks = MAX_TICKS): { final: CombatState; ticks: number; results: TickResult[] } {
  let state = start;
  const results: TickResult[] = [];
  for (let i = 0; i < maxTicks && state.outcome === "ongoing"; i++) {
    const r = stepTick(state, PIECE_DEFS, FIRST_LIGHT);
    results.push(r);
    state = r.nextState;
  }
  return { final: state, ticks: results.length, results };
}

function assertBoardPlacementsLegal(specs: PiecePlacementSpec[], expectedOwner: "player" | "enemy"): void {
  const occupied = new Set<string>();
  const instanceIds = new Set<string>();
  const dims = { width: FIRST_LIGHT.boardWidth, height: FIRST_LIGHT.boardHeight };

  for (const spec of specs) {
    expect(instanceIds.has(spec.instanceId)).toBe(false);
    instanceIds.add(spec.instanceId);

    const def = PIECE_DEFS[spec.defId];
    expect(def, `unknown piece "${spec.defId}"`).toBeDefined();
    if (expectedOwner === "player") {
      expect(def.owner).not.toBe("enemy");
    } else {
      expect(def.owner).toBe("enemy");
    }

    const footprint = getFootprint(def, spec.x, spec.y, spec.rotation, Boolean(spec.flipped));
    for (const cell of footprint) {
      expect(inBounds(dims, cell.x, cell.y)).toBe(true);
      const key = `${cell.x},${cell.y}`;
      expect(occupied.has(key), `overlapping cell (${cell.x}, ${cell.y})`).toBe(false);
      occupied.add(key);
    }
  }
}

describe("Arc 1 · Level 1 — First Light", () => {
  it("has the expected campaign metadata, kit, and legal board layouts", () => {
    expect(FIRST_LIGHT).toMatchObject({
      id: "arc1-01-first-light",
      name: "First Light",
      arcId: "arc-1",
      levelIndex: 1,
      levelKind: "intro",
      difficulty: 1,
      boardWidth: 3,
      boardHeight: 3,
    });

    expect(FIRST_LIGHT.playerTrayDefIds).toEqual(["straight_pipe"]);
    expect(FIRST_LIGHT.scriptedEvents).toEqual([]);

    assertBoardPlacementsLegal(FIRST_LIGHT.playerStarterPieces, "player");
    assertBoardPlacementsLegal(FIRST_LIGHT.enemyInitialPieces, "enemy");

    const state = createCombatState(FIRST_LIGHT, PIECE_DEFS);
    expect(state.outcome).toBe("ongoing");
    expect(state.turn).toBe(1);
    expect(state.tray).toHaveLength(1);
    expect(state.tray[0].defId).toBe("straight_pipe");

    // Starter core is primed with a live 2-orb on Turn 1, two steps south of the cannon.
    const core = state.player.board.pieces.find((p) => p.instanceId === "l01-core")!;
    const cannon = state.player.board.pieces.find((p) => p.instanceId === "l01-cannon")!;
    expect(core.cellStates[0].orb?.value).toBe(2);
    expect(core.x).toBe(cannon.x);
    expect(core.y - cannon.y).toBe(2);
  });

  it("builds Test Rig 01 strictly from real rivalTwin hardware (no enemy_slow_emitter)", () => {
    const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
    const playerByName = new Map(PLAYER_PIECES.map((d) => [d.name, d]));

    expect(FIRST_LIGHT.enemyInitialPieces.map((p) => p.defId)).toEqual([
      "enemy_emitter",
      "enemy_conduit",
      "enemy_cannon",
    ]);

    for (const spec of FIRST_LIGHT.enemyInitialPieces) {
      expect(spec.defId).not.toBe("enemy_slow_emitter");
      expect(rivalIds.has(spec.defId), spec.defId).toBe(true);
      const def = PIECE_DEFS[spec.defId];
      expect(def.owner).toBe("enemy");
      // Every rivalTwin carries the exact name & shortLabel of the player module it twins.
      const playerTwin = playerByName.get(def.name);
      expect(playerTwin, `no player twin for ${spec.defId} (${def.name})`).toBeDefined();
      expect(def.shortLabel).toBe(playerTwin!.shortLabel);
    }
  });

  it("locks both starter core and starter cannon against rotate, flip, move, and remove", () => {
    const state = createCombatState(FIRST_LIGHT, PIECE_DEFS);

    for (const id of ["l01-core", "l01-cannon"]) {
      const piece = state.player.board.pieces.find((p) => p.instanceId === id);
      expect(piece?.locked).toBe(true);

      expect(canRotatePiece(state, PIECE_DEFS, id, 1).ok).toBe(false);
      expect(rotatePiece(state, PIECE_DEFS, id, 1).ok).toBe(false);

      expect(canFlipPiece(state, PIECE_DEFS, id).ok).toBe(false);
      expect(flipPiece(state, PIECE_DEFS, id).ok).toBe(false);

      expect(canMovePiece(state, PIECE_DEFS, id, 0, 1).ok).toBe(false);
      expect(movePiece(state, PIECE_DEFS, id, 0, 1).ok).toBe(false);

      expect(canRemovePiece(state, PIECE_DEFS, id).ok).toBe(false);
      expect(removePiece(state, PIECE_DEFS, id).ok).toBe(false);
    }
  });

  it("loses on passive play (doing nothing) and spills the primed orb into the empty gap", () => {
    const initial = createCombatState(FIRST_LIGHT, PIECE_DEFS);
    const { final, results } = runToEnd(initial);

    expect(final.outcome).toBe("defeat");
    expect(final.player.hp).toBe(0);
    expect(final.enemy.hp).toBe(FIRST_LIGHT.enemyMaxHp);

    // Tick 1 visibly spills the primed orb northward into the empty middle cell.
    const tick1Spill = results[0].events.find((e) => e.type === "orb_spill" && e.side === "player");
    expect(tick1Spill).toMatchObject({
      type: "orb_spill",
      side: "player",
      fromX: 1,
      fromY: 2,
      dir: "N",
      reason: "empty",
    });
  });

  it("visibly spills and loses when the Straight Pipe is placed misaligned (sideways or upside-down)", () => {
    for (const badRot of [1, 2, 3] as const) {
      const initial = createCombatState(FIRST_LIGHT, PIECE_DEFS);
      const placed = placePiece(initial, PIECE_DEFS, initial.tray[0].trayId, 1, 1, badRot, false);
      expect(placed.ok).toBe(true);

      const { final, results } = runToEnd(placed.state);
      expect(final.outcome, `rot ${badRot} should lose`).toBe("defeat");
      expect(final.enemy.hp).toBe(FIRST_LIGHT.enemyMaxHp);

      const tick1Spill = results[0].events.find((e) => e.type === "orb_spill" && e.side === "player");
      expect(tick1Spill).toMatchObject({
        type: "orb_spill",
        side: "player",
        fromX: 1,
        fromY: 2,
        dir: "N",
        reason: "port_mismatch",
      });
    }
  });

  it("wins cleanly in 4–8 ticks with comfortable HP remaining when bridging (1, 1) at rot 0", () => {
    const initial = createCombatState(FIRST_LIGHT, PIECE_DEFS);
    const placed = placePiece(initial, PIECE_DEFS, initial.tray[0].trayId, 1, 1, 0, false);
    expect(placed.ok).toBe(true);

    const { final, ticks, results } = runToEnd(placed.state);
    expect(final.outcome).toBe("victory");
    expect(ticks).toBeGreaterThanOrEqual(4);
    expect(ticks).toBeLessThanOrEqual(8);
    expect(ticks).toBe(6);
    expect(final.enemy.hp).toBe(0);
    expect(final.player.hp).toBeGreaterThanOrEqual(6);
    expect(final.player.hp).toBe(6);

    // Zero player spills throughout the fight.
    const anyPlayerSpill = results.some((r) => r.events.some((e) => e.type === "orb_spill" && e.side === "player"));
    expect(anyPlayerSpill).toBe(false);
  });

  it("recovers cleanly if the player drops the pipe sideways on Turn 1, sees the spill, and rotates it upright on Turn 2", () => {
    const initial = createCombatState(FIRST_LIGHT, PIECE_DEFS);
    const placed = placePiece(initial, PIECE_DEFS, initial.tray[0].trayId, 1, 1, 1, false);
    expect(placed.ok).toBe(true);

    const tick1 = stepTick(placed.state, PIECE_DEFS, FIRST_LIGHT);
    expect(tick1.events.some((e) => e.type === "orb_spill" && e.side === "player" && e.reason === "port_mismatch")).toBe(true);

    const pipe = tick1.nextState.player.board.pieces.find((p) => p.defId === "straight_pipe")!;
    // Rotate 1 step CCW (rot 1 → rot 0).
    const fixed = rotatePiece(tick1.nextState, PIECE_DEFS, pipe.instanceId, 3);
    expect(fixed.ok).toBe(true);

    const { final, ticks } = runToEnd(fixed.state);
    expect(final.outcome).toBe("victory");
    expect(ticks + 1).toBe(8);
    expect(final.player.hp).toBeGreaterThanOrEqual(4);
    expect(final.player.hp).toBe(4);
  });

  it("exhaustively confirms ONLY the intended S → N bridge at (1, 1) wins across all cells × all 8 D4 poses", () => {
    const pipeDef = PIECE_DEFS.straight_pipe;
    let legalCount = 0;
    const winners: Array<{ x: number; y: number; rotation: Rotation; flipped: boolean; ticks: number }> = [];

    for (let y = 0; y < FIRST_LIGHT.boardHeight; y++) {
      for (let x = 0; x < FIRST_LIGHT.boardWidth; x++) {
        for (const rotation of ROTATIONS) {
          for (const flipped of FLIPS) {
            const initial = createCombatState(FIRST_LIGHT, PIECE_DEFS);
            const trayId = initial.tray[0].trayId;
            const check = canPlacePiece(initial, PIECE_DEFS, trayId, x, y, rotation, flipped);
            if (!check.ok) continue;

            legalCount += 1;
            const placed = placePiece(initial, PIECE_DEFS, trayId, x, y, rotation, flipped);
            expect(placed.ok).toBe(true);

            const { final, ticks } = runToEnd(placed.state);
            const isIntendedBridge = x === 1 && y === 1 && isPoseEquivalent(pipeDef, rotation, flipped, 0, false);

            if (isIntendedBridge) {
              expect(final.outcome).toBe("victory");
              expect(ticks).toBe(6);
              winners.push({ x, y, rotation, flipped, ticks });
            } else {
              expect(final.outcome, `(${x},${y}) rot=${rotation} flipped=${flipped} must lose`).toBe("defeat");
            }
          }
        }
      }
    }

    // 7 empty cells × 8 D4 poses = 56 legal placements; only (1, 1) with rot 0 (flipped false/true, mirror-equivalent) wins.
    expect(legalCount).toBe(56);
    expect(winners).toHaveLength(2);
    expect(winners.every((w) => w.x === 1 && w.y === 1 && w.rotation === 0)).toBe(true);
  });
});
