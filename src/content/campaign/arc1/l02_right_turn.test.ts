import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { createCombatState, instantiatePlacement, stepTick } from "../../../engine/simulation";
import type { BoardState, CombatState, Rotation, TickResult } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC1_L02_RIGHT_TURN } from "./l02_right_turn";

const ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];
const FLIPS: readonly boolean[] = [false, true];
const MAX_TICKS = 30;

function runUntilDone(initial: CombatState, maxTicks = MAX_TICKS): { final: CombatState; results: TickResult[] } {
  let state = initial;
  const results: TickResult[] = [];
  for (let i = 0; i < maxTicks && state.outcome === "ongoing"; i++) {
    const tick = stepTick(state, PIECE_DEFS, ARC1_L02_RIGHT_TURN);
    results.push(tick);
    state = tick.nextState;
  }
  return { final: state, results };
}

describe("Arc 1 Level 2 — Right Turn", () => {
  it("matches campaign metadata and structural constraints", () => {
    expect(ARC1_L02_RIGHT_TURN.id).toBe("arc1-02-right-turn");
    expect(ARC1_L02_RIGHT_TURN.arcId).toBe("arc-1");
    expect(ARC1_L02_RIGHT_TURN.levelIndex).toBe(2);
    expect(ARC1_L02_RIGHT_TURN.levelKind).toBe("intro");
    expect(ARC1_L02_RIGHT_TURN.difficulty).toBe(1);
    expect(ARC1_L02_RIGHT_TURN.boardWidth).toBe(3);
    expect(ARC1_L02_RIGHT_TURN.boardHeight).toBe(3);

    // Parts Bin holds strictly a single Elbow Pipe.
    expect(ARC1_L02_RIGHT_TURN.playerTrayDefIds).toEqual(["elbow_pipe"]);

    // Both starter core and starter cannon are locked.
    expect(ARC1_L02_RIGHT_TURN.playerStarterPieces).toHaveLength(2);
    for (const spec of ARC1_L02_RIGHT_TURN.playerStarterPieces) {
      expect(spec.locked).toBe(true);
    }

    // Rival (Corner Bench) is static and uses real rivalTwin hardware including an elbow.
    expect(ARC1_L02_RIGHT_TURN.scriptedEvents).toEqual([]);
    const rivalDefs = ARC1_L02_RIGHT_TURN.enemyInitialPieces.map((p) => p.defId);
    expect(rivalDefs).toContain("enemy_elbow");
    expect(rivalDefs).toEqual(["enemy_emitter", "enemy_elbow", "enemy_cannon"]);
  });

  it("has all legal placements on both boards and locks starter pieces against edits", () => {
    const checkSide = (specs: typeof ARC1_L02_RIGHT_TURN.playerStarterPieces) => {
      const board: BoardState = {
        width: ARC1_L02_RIGHT_TURN.boardWidth,
        height: ARC1_L02_RIGHT_TURN.boardHeight,
        pieces: [],
      };
      let nextOrbId = 1;
      for (const spec of specs) {
        const def = PIECE_DEFS[spec.defId];
        expect(def, `unknown piece ${spec.defId}`).toBeDefined();
        const placed = instantiatePlacement(board, PIECE_DEFS, spec, nextOrbId);
        expect(placed.ok, placed.ok ? "" : placed.reason).toBe(true);
        if (placed.ok) {
          board.pieces.push(placed.piece);
          nextOrbId = placed.nextOrbId;
        }
      }
    };

    checkSide(ARC1_L02_RIGHT_TURN.playerStarterPieces);
    checkSide(ARC1_L02_RIGHT_TURN.enemyInitialPieces);

    const state = createCombatState(ARC1_L02_RIGHT_TURN, PIECE_DEFS);
    for (const starter of state.player.board.pieces) {
      expect(rotatePiece(state, PIECE_DEFS, starter.instanceId, 1).ok).toBe(false);
      expect(flipPiece(state, PIECE_DEFS, starter.instanceId).ok).toBe(false);
      expect(movePiece(state, PIECE_DEFS, starter.instanceId, 0, 0).ok).toBe(false);
      expect(removePiece(state, PIECE_DEFS, starter.instanceId).ok).toBe(false);
    }
  });

  it("loses on passive play while Corner Bench fires cleanly without spilling", () => {
    const state = createCombatState(ARC1_L02_RIGHT_TURN, PIECE_DEFS);
    const { final, results } = runUntilDone(state);

    expect(final.outcome).toBe("defeat");
    expect(final.player.hp).toBe(0);
    expect(final.enemy.hp).toBe(ARC1_L02_RIGHT_TURN.enemyMaxHp);

    // Corner Bench's own elbow circuit must never spill.
    const enemySpills = results.flatMap((r) => r.events).filter((e) => e.type === "orb_spill" && e.side === "enemy");
    expect(enemySpills).toEqual([]);
  });

  it("loses when the Elbow Pipe is placed unrotated (rot 0, flipped: false) in the corner", () => {
    const initial = createCombatState(ARC1_L02_RIGHT_TURN, PIECE_DEFS);
    const trayId = initial.tray[0].trayId;
    const placed = placePiece(initial, PIECE_DEFS, trayId, 1, 1, 0, false);
    expect(placed.ok).toBe(true);

    const { final, results } = runUntilDone(placed.state);
    expect(final.outcome).toBe("defeat");
    expect(final.enemy.hp).toBe(ARC1_L02_RIGHT_TURN.enemyMaxHp);

    // Bidirectional S↔E catches the orb from E on tick 1 and visibly spills it South on tick 2.
    const allSpills = results.flatMap((r) => r.events).filter((e) => e.type === "orb_spill" && e.side === "player");
    expect(allSpills.length).toBeGreaterThan(0);
  });

  it("wins cleanly in 4–8 ticks with the intended non-default rotated Elbow Pipe (rot 3, flipped: false)", () => {
    const initial = createCombatState(ARC1_L02_RIGHT_TURN, PIECE_DEFS);
    const trayId = initial.tray[0].trayId;
    const placed = placePiece(initial, PIECE_DEFS, trayId, 1, 1, 3, false);
    expect(placed.ok).toBe(true);

    const { final, results } = runUntilDone(placed.state);
    expect(final.outcome).toBe("victory");
    expect(results.length).toBeGreaterThanOrEqual(4);
    expect(results.length).toBeLessThanOrEqual(8);
    expect(results.length).toBe(6);
    expect(final.player.hp).toBeGreaterThan(0);

    // Zero spills on either board once wired properly.
    const allSpills = results.flatMap((r) => r.events).filter((e) => e.type === "orb_spill");
    expect(allSpills).toEqual([]);
  });

  it("still recovers to win if the player drops misaligned (rot 1, W↔S) on Turn 1, sees the spill, and rotates on Turn 2", () => {
    const initial = createCombatState(ARC1_L02_RIGHT_TURN, PIECE_DEFS);
    const placed = placePiece(initial, PIECE_DEFS, initial.tray[0].trayId, 1, 1, 1, false);
    expect(placed.ok).toBe(true);

    const tick1 = stepTick(placed.state, PIECE_DEFS, ARC1_L02_RIGHT_TURN);
    expect(tick1.events.some((e) => e.type === "orb_spill" && e.side === "player")).toBe(true);

    const elbow = tick1.nextState.player.board.pieces.find((p) => p.defId === "elbow_pipe")!;
    const r1 = rotatePiece(tick1.nextState, PIECE_DEFS, elbow.instanceId, 1);
    expect(r1.ok).toBe(true);
    const rotated = rotatePiece(r1.state, PIECE_DEFS, elbow.instanceId, 1);
    expect(rotated.ok).toBe(true);

    const { final, results } = runUntilDone(rotated.state);
    expect(final.outcome).toBe("victory");
    expect(1 + results.length).toBe(8);
    expect(final.player.hp).toBeGreaterThan(0);
  });

  it("exhaustively verifies ONLY (1, 1) E↔N corner poses win across every legal Turn-1 cell × D4 pose", () => {
    const base = createCombatState(ARC1_L02_RIGHT_TURN, PIECE_DEFS);
    const trayId = base.tray[0].trayId;

    const winners: Array<{ x: number; y: number; rotation: Rotation; flipped: boolean; ticks: number }> = [];
    const nonDefeats: Array<{ x: number; y: number; rotation: Rotation; flipped: boolean; outcome: string }> = [];
    let legalCount = 0;

    for (let y = 0; y < ARC1_L02_RIGHT_TURN.boardHeight; y++) {
      for (let x = 0; x < ARC1_L02_RIGHT_TURN.boardWidth; x++) {
        for (const flipped of FLIPS) {
          for (const rotation of ROTATIONS) {
            const placed = placePiece(base, PIECE_DEFS, trayId, x, y, rotation, flipped);
            if (!placed.ok) continue;
            legalCount++;

            const { final, results } = runUntilDone(placed.state);
            if (final.outcome === "victory") {
              winners.push({ x, y, rotation, flipped, ticks: results.length });
            }
            if (final.outcome !== "defeat") {
              nonDefeats.push({ x, y, rotation, flipped, outcome: final.outcome });
            }
          }
        }
      }
    }

    // 3×3 board minus 2 locked starter pieces = 7 empty cells × 8 D4 poses = 56 legal placements.
    // Both E↔N bidirectional poses at (1, 1) — (rot 3, false) and (rot 2, true) — win in 6 ticks.
    expect(legalCount).toBe(56);
    expect(winners).toEqual([
      { x: 1, y: 1, rotation: 3, flipped: false, ticks: 6 },
      { x: 1, y: 1, rotation: 2, flipped: true, ticks: 6 },
    ]);
    expect(nonDefeats).toEqual([
      { x: 1, y: 1, rotation: 3, flipped: false, outcome: "victory" },
      { x: 1, y: 1, rotation: 2, flipped: true, outcome: "victory" },
    ]);
  });
});
