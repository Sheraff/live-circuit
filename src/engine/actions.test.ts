import { describe, expect, it } from "vitest";
import { BRIDGE, CRUCIBLE, FOUNDRY, METRONOME, WORKBENCH } from "../content/encounters";
import { AUTOMATION_PIECE_IDS } from "../content/pieces";
import { PIECE_DEFS } from "../content/pieces";
import {
  FLIP_COST,
  MOVE_COST,
  REMOVE_COST,
  ROTATE_COST,
  canFlipPiece,
  canMovePiece,
  canPlacePiece,
  canRemovePiece,
  canRotatePiece,
  flipPiece,
  movePiece,
  placePiece,
  removePiece,
  resetTurn,
  rotatePiece,
  undoAction,
} from "./actions";
import { cellKey } from "./geometry";
import { createCombatState, getBoardCellMap, stepTick } from "./simulation";
import type { ActionResult, CombatState, EncounterDefinition, PiecePlacementSpec } from "./types";

const DEFS = PIECE_DEFS;

function fresh(overrides: Partial<EncounterDefinition> = {}): CombatState {
  return createCombatState({ ...METRONOME, ...overrides }, DEFS);
}

function ok(result: ActionResult): CombatState {
  if (!result.ok) throw new Error(`expected ok, got: ${result.reason}`);
  return result.state;
}

function trayId(state: CombatState, defId: string): string {
  const item = state.tray.find((t) => t.defId === defId);
  if (!item) throw new Error(`no ${defId} in tray`);
  return item.trayId;
}

function piece(state: CombatState, instanceId: string) {
  const p = state.player.board.pieces.find((q) => q.instanceId === instanceId);
  if (!p) throw new Error(`no piece ${instanceId}`);
  return p;
}

function cellAt(state: CombatState, x: number, y: number) {
  return getBoardCellMap(state.player.board, DEFS).get(cellKey(x, y))?.state;
}

describe("action costs", () => {
  it("exposes the documented costs", () => {
    expect(ROTATE_COST).toBe(1);
    expect(MOVE_COST).toBe(1);
    expect(REMOVE_COST).toBe(0);
  });

  it("placing spends the piece cost and consumes the tray item", () => {
    const state = fresh();
    expect(state.player.mana).toBe(3);
    const id = trayId(state, "aegis_clamp");
    expect(canPlacePiece(state, DEFS, id, 0, 2, 0)).toEqual({ ok: true, cost: 2 });
    const next = ok(placePiece(state, DEFS, id, 0, 2, 0));
    expect(next.player.mana).toBe(1);
    expect(next.tray.some((t) => t.trayId === id)).toBe(false);
    const placed = next.player.board.pieces.at(-1)!;
    expect(placed).toMatchObject({ defId: "aegis_clamp", x: 0, y: 2, rotation: 0 });
    expect(next.nextInstanceId).toBe(state.nextInstanceId + 1);
    expect(next.actionHistory).toHaveLength(1);
    // 1 mana left: the 3-cost overclock arm is now unaffordable.
    const arm = canPlacePiece(next, DEFS, trayId(next, "overclock_arm"), 0, 4, 0);
    expect(arm.ok).toBe(false);
    if (!arm.ok) expect(arm.reason).toMatch(/mana/i);
  });

  it("rejects invalid placements", () => {
    const state = fresh();
    const pipe = trayId(state, "elbow_pipe");
    expect(canPlacePiece(state, DEFS, pipe, 2, 3, 0).ok).toBe(false); // occupied by starter pipe
    expect(canPlacePiece(state, DEFS, pipe, 5, 0, 0).ok).toBe(false); // out of bounds
    expect(canPlacePiece(state, DEFS, "nope", 0, 0, 0).ok).toBe(false);
    // Overclock arm at (0,0) rot 0 would put its spacer at (0,-1).
    expect(canPlacePiece(state, DEFS, trayId(state, "overclock_arm"), 0, 0, 0).ok).toBe(false);
    expect(canPlacePiece(state, DEFS, trayId(state, "overclock_arm"), 0, 1, 0).ok).toBe(true);
    const failed = placePiece(state, DEFS, pipe, 2, 3, 0);
    expect(failed.ok).toBe(false);
    expect(failed.state).toBe(state);
  });

  it("rejects placing enemy-only pieces and acting after combat ends", () => {
    const state = fresh({ playerTrayDefIds: ["enemy_cannon"] });
    expect(canPlacePiece(state, DEFS, state.tray[0].trayId, 0, 0, 0).ok).toBe(false);
    const over: CombatState = { ...fresh(), outcome: "victory" };
    expect(canRotatePiece(over, DEFS, "starter-pipe")).toEqual({ ok: false, reason: "Combat is over" });
  });

  it("rotating costs 1 and preserves orbs, countdown and stored charge", () => {
    const state = fresh();
    const core = piece(state, "starter-core");
    expect(core.cellStates[0].orb?.value).toBe(2);
    expect(canRotatePiece(state, DEFS, "starter-core")).toEqual({ ok: true, cost: 1, nextRotation: 1 });
    const next = ok(rotatePiece(state, DEFS, "starter-core", 1));
    expect(next.player.mana).toBe(2);
    const rotated = piece(next, "starter-core");
    expect(rotated.rotation).toBe(1);
    expect(rotated.cellStates).toEqual(core.cellStates);
    // Rotating straight back to the turn-start orientation refunds the mana.
    const back = ok(rotatePiece(next, DEFS, "starter-core", 3));
    expect(piece(back, "starter-core").rotation).toBe(0);
    expect(back.player.mana).toBe(3);
  });

  it("rotation is blocked by collisions and insufficient mana", () => {
    let state = fresh();
    const arm = trayId(state, "overclock_arm");
    state = ok(placePiece(state, DEFS, arm, 0, 1, 0)); // mult (0,1), conduit (1,1), spacer (0,0)
    const armId = state.player.board.pieces.at(-1)!.instanceId;
    expect(state.player.mana).toBe(0);
    // A piece placed this turn rotates for free, but an untouched starter needs 1M.
    expect(canRotatePiece(state, DEFS, armId, 1)).toMatchObject({ ok: true, cost: 0 });
    const noMana = canRotatePiece(state, DEFS, "starter-pipe");
    expect(noMana.ok).toBe(false);
    if (!noMana.ok) expect(noMana.reason).toMatch(/mana/i);
    // Rotating clockwise would push the conduit to (0,2) and the spacer to (1,1): fine geometrically,
    // but rotating counter-clockwise puts the spacer at (-1,1): out of bounds.
    const richer: CombatState = { ...state, player: { ...state.player, mana: 3 } };
    expect(canRotatePiece(richer, DEFS, armId, 1).ok).toBe(true);
    expect(canRotatePiece(richer, DEFS, armId, 3).ok).toBe(false);
  });

  it("moving costs 1 and drops resting orbs; no-op moves are rejected", () => {
    const state = fresh();
    expect(canMovePiece(state, DEFS, "starter-core", 2, 4).ok).toBe(false);
    expect(canMovePiece(state, DEFS, "starter-core", 2, 4, 0).ok).toBe(false);
    expect(canMovePiece(state, DEFS, "starter-core", 2, 3).ok).toBe(false); // occupied
    expect(canMovePiece(state, DEFS, "starter-core", 2, 5).ok).toBe(false); // out of bounds
    const moved = ok(movePiece(state, DEFS, "starter-core", 1, 4));
    expect(moved.player.mana).toBe(2);
    const core = piece(moved, "starter-core");
    expect(core).toMatchObject({ x: 1, y: 4, rotation: 0 });
    expect(core.cellStates[0].orb).toBeNull();
    // Moving in place with a new rotation is a valid (1-mana) move that still drops orbs.
    const turned = ok(movePiece(state, DEFS, "starter-core", 2, 4, 2));
    expect(piece(turned, "starter-core").rotation).toBe(2);
    expect(piece(turned, "starter-core").cellStates[0].orb).toBeNull();
  });

  it("moving clears accumulator charge", () => {
    let state = createCombatState(
      {
        ...METRONOME,
        playerStarterPieces: [
          { instanceId: "cap", defId: "capacitor", x: 2, y: 2, rotation: 0 },
          { instanceId: "feed", defId: "straight_pipe", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        ],
        enemyInitialPieces: [],
        scriptedEvents: [],
      },
      DEFS,
    );
    state = stepTick(state, DEFS).nextState;
    expect(cellAt(state, 2, 2)?.storedValue).toBe(3);
    const moved = ok(movePiece(state, DEFS, "cap", 0, 0));
    expect(piece(moved, "cap").cellStates[0]).toMatchObject({ storedValue: 0, orb: null });
    // Rotating keeps it.
    const rotated = ok(rotatePiece(state, DEFS, "cap"));
    expect(piece(rotated, "cap").cellStates[0].storedValue).toBe(3);
  });

  it("removing is free, returns the piece to the tray and drops its orbs", () => {
    const state = fresh();
    expect(canRemovePiece(state, DEFS, "starter-core")).toEqual({ ok: true, cost: 0 });
    const next = ok(removePiece(state, DEFS, "starter-core"));
    expect(next.player.mana).toBe(3);
    expect(next.player.board.pieces.some((p) => p.instanceId === "starter-core")).toBe(false);
    expect(next.tray.at(-1)?.defId).toBe("pulse_core");
    // Placing it back gives a fresh piece with no resting orb.
    const placed = ok(placePiece(next, DEFS, next.tray.at(-1)!.trayId, 2, 4, 0));
    expect(placed.player.board.pieces.at(-1)!.cellStates[0].orb).toBeNull();
  });

  it("locked pieces cannot be moved, rotated or removed", () => {
    const base = fresh();
    const state: CombatState = {
      ...base,
      player: {
        ...base.player,
        board: {
          ...base.player.board,
          pieces: base.player.board.pieces.map((p) => (p.instanceId === "starter-pipe" ? { ...p, locked: true } : p)),
        },
      },
    };
    expect(canMovePiece(state, DEFS, "starter-pipe", 0, 0)).toEqual({ ok: false, reason: "Piece is locked" });
    expect(canRemovePiece(state, DEFS, "starter-pipe")).toEqual({ ok: false, reason: "Piece is locked" });
    expect(canRotatePiece(state, DEFS, "starter-pipe")).toEqual({ ok: false, reason: "Piece is locked" });
  });

  it("frozen pieces cannot be rotated, moved or removed", () => {
    const base = fresh();
    const state: CombatState = {
      ...base,
      player: {
        ...base.player,
        board: {
          ...base.player.board,
          pieces: base.player.board.pieces.map((p) =>
            p.instanceId === "starter-pipe" ? { ...p, cellStates: [{ ...p.cellStates[0], frozenTurns: 1 }] } : p,
          ),
        },
      },
    };
    expect(canRotatePiece(state, DEFS, "starter-pipe")).toEqual({ ok: false, reason: "Piece is frozen" });
    expect(canMovePiece(state, DEFS, "starter-pipe", 0, 0)).toEqual({ ok: false, reason: "Piece is frozen" });
    expect(canRemovePiece(state, DEFS, "starter-pipe")).toEqual({ ok: false, reason: "Piece is frozen" });
  });
});

describe("unified per-piece turn edits: rotations", () => {
  it("charges 1M for the first rotate, 0M for follow-ups (even at 0 mana) and refunds on return", () => {
    let s = fresh();
    expect(s.turnEdits).toEqual({});
    expect(canRotatePiece(s, DEFS, "starter-cannon")).toEqual({ ok: true, cost: 1, nextRotation: 1 });
    s = ok(rotatePiece(s, DEFS, "starter-cannon"));
    expect(s.player.mana).toBe(2);
    expect(s.turnEdits).toEqual({ "starter-cannon": { kind: "rotated", origRotation: 0, paidCost: 1 } });

    // Drain the remaining mana: follow-up rotations of the same piece stay free.
    s = { ...s, player: { ...s.player, mana: 0 } };
    expect(canRotatePiece(s, DEFS, "starter-cannon")).toEqual({ ok: true, cost: 0, nextRotation: 2 });
    s = ok(rotatePiece(s, DEFS, "starter-cannon"));
    expect(s.player.mana).toBe(0);
    expect(canRotatePiece(s, DEFS, "starter-cannon")).toEqual({ ok: true, cost: 0, nextRotation: 3 });
    s = ok(rotatePiece(s, DEFS, "starter-cannon"));
    expect(piece(s, "starter-cannon").rotation).toBe(3);
    expect(s.player.mana).toBe(0);
    expect(s.turnEdits).toEqual({ "starter-cannon": { kind: "rotated", origRotation: 0, paidCost: 1 } });

    // 4th rotate lands back on the starting orientation: refund 1M and forget the piece.
    expect(canRotatePiece(s, DEFS, "starter-cannon")).toEqual({ ok: true, cost: -1, nextRotation: 0 });
    s = ok(rotatePiece(s, DEFS, "starter-cannon"));
    expect(piece(s, "starter-cannon").rotation).toBe(0);
    expect(s.player.mana).toBe(1);
    expect(s.turnEdits).toEqual({});

    // Starting over on the same piece costs 1M again.
    expect(canRotatePiece(s, DEFS, "starter-cannon")).toMatchObject({ ok: true, cost: 1 });

    // Bidirectional straight_pipe is 180°-symmetric: its 2nd rotate refunds immediately.
    let sp = ok(rotatePiece(fresh(), DEFS, "starter-pipe"));
    expect(sp.player.mana).toBe(2);
    expect(canRotatePiece(sp, DEFS, "starter-pipe")).toEqual({ ok: true, cost: -1, nextRotation: 2 });
  });

  it("counter-clockwise back-rotation refunds immediately", () => {
    let s = ok(rotatePiece(fresh(), DEFS, "starter-cannon", 1));
    expect(s.player.mana).toBe(2);
    expect(canRotatePiece(s, DEFS, "starter-cannon", 3)).toMatchObject({ ok: true, cost: -1 });
    s = ok(rotatePiece(s, DEFS, "starter-cannon", 3));
    expect(s.player.mana).toBe(3);
    expect(s.turnEdits).toEqual({});
  });

  it("refunds never push mana above maxMana", () => {
    let s = ok(rotatePiece(fresh(), DEFS, "starter-cannon", 1));
    s = { ...s, player: { ...s.player, mana: s.player.maxMana } };
    s = ok(rotatePiece(s, DEFS, "starter-cannon", 3));
    expect(s.player.mana).toBe(s.player.maxMana);
  });

  it("rotating a second piece still costs 1M, and a 0-mana second piece is rejected", () => {
    let s = ok(rotatePiece(fresh(), DEFS, "starter-pipe"));
    expect(canRotatePiece(s, DEFS, "starter-cannon")).toMatchObject({ ok: true, cost: 1 });
    s = ok(rotatePiece(s, DEFS, "starter-cannon"));
    expect(s.player.mana).toBe(1);
    expect(Object.keys(s.turnEdits).sort()).toEqual(["starter-cannon", "starter-pipe"]);
    const broke: CombatState = { ...s, player: { ...s.player, mana: 0 } };
    const third = canRotatePiece(broke, DEFS, "starter-core");
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.reason).toMatch(/mana/i);
    expect(canRotatePiece(broke, DEFS, "starter-cannon")).toMatchObject({ ok: true, cost: 0 });
  });

  it("rotate-then-move costs 1M total and upgrades the entry to `moved`", () => {
    let s = ok(rotatePiece(fresh(), DEFS, "starter-core"));
    expect(s.player.mana).toBe(2);
    s = { ...s, player: { ...s.player, mana: 0 } };
    expect(canMovePiece(s, DEFS, "starter-core", 1, 4)).toEqual({ ok: true, cost: 0 });
    s = ok(movePiece(s, DEFS, "starter-core", 1, 4));
    expect(s.player.mana).toBe(0);
    expect(s.turnEdits["starter-core"]).toEqual({ kind: "moved", origX: 2, origY: 4, origRotation: 0, paidCost: 1 });
    // Returning to the turn-start pose (position + rotation) refunds the single paid edit.
    expect(canMovePiece(s, DEFS, "starter-core", 2, 4, 0)).toEqual({ ok: true, cost: -1 });
    s = ok(movePiece(s, DEFS, "starter-core", 2, 4, 0));
    expect(s.player.mana).toBe(1);
    expect(s.turnEdits).toEqual({});
  });

  it("move-then-rotate also costs 1M total", () => {
    let s = ok(movePiece(fresh(), DEFS, "starter-core", 1, 4));
    expect(s.player.mana).toBe(2);
    expect(canRotatePiece(s, DEFS, "starter-core")).toMatchObject({ ok: true, cost: 0 });
    s = ok(rotatePiece(s, DEFS, "starter-core"));
    expect(s.player.mana).toBe(2);
    expect(s.turnEdits["starter-core"]).toEqual({ kind: "moved", origX: 2, origY: 4, origRotation: 0, paidCost: 1 });
  });

  it("a rotated piece restored through a same-cell move is refunded", () => {
    let s = ok(rotatePiece(fresh(), DEFS, "starter-core"));
    expect(canMovePiece(s, DEFS, "starter-core", 2, 4, 0)).toEqual({ ok: true, cost: -1 });
    s = ok(movePiece(s, DEFS, "starter-core", 2, 4, 0));
    expect(s.player.mana).toBe(3);
    expect(s.turnEdits).toEqual({});
  });

  it("removing a rotated piece refunds its 1M", () => {
    let s = ok(rotatePiece(fresh(), DEFS, "starter-pipe"));
    expect(canRemovePiece(s, DEFS, "starter-pipe")).toEqual({ ok: true, cost: -1 });
    s = ok(removePiece(s, DEFS, "starter-pipe"));
    expect(s.player.mana).toBe(3);
    expect(s.turnEdits).toEqual({});
  });

  it("undo and reset restore turnEdits together with mana", () => {
    const s0 = fresh();
    const s1 = ok(rotatePiece(s0, DEFS, "starter-cannon"));
    const s2 = ok(rotatePiece(s1, DEFS, "starter-cannon"));
    const s3 = ok(rotatePiece(s2, DEFS, "starter-pipe"));
    expect(s3.player.mana).toBe(1);
    expect(Object.keys(s3.turnEdits).sort()).toEqual(["starter-cannon", "starter-pipe"]);

    const u2 = undoAction(s3);
    expect(u2.player.mana).toBe(2);
    expect(Object.keys(u2.turnEdits)).toEqual(["starter-cannon"]);
    const u1 = undoAction(u2);
    expect(piece(u1, "starter-cannon").rotation).toBe(1);
    expect(Object.keys(u1.turnEdits)).toEqual(["starter-cannon"]);
    const u0 = undoAction(u1);
    expect(u0.player.mana).toBe(3);
    expect(u0.turnEdits).toEqual({});

    const reset = resetTurn(s3);
    expect(reset.player.mana).toBe(3);
    expect(reset.turnEdits).toEqual({});
    expect(canRotatePiece(reset, DEFS, "starter-pipe")).toMatchObject({ ok: true, cost: 1 });
    // Snapshots are isolated: later edits never leak into earlier history entries.
    expect(s3.actionHistory[0].turnEdits).toEqual({});
    expect(s3.actionHistory[1].turnEdits).toEqual({ "starter-cannon": { kind: "rotated", origRotation: 0, paidCost: 1 } });
    expect(s3.actionHistory[1].turnEdits["starter-cannon"]).not.toBe(s3.turnEdits["starter-cannon"]);
  });

  it("stepTick clears turnEdits so the next turn pays again", () => {
    let s = ok(rotatePiece(fresh(), DEFS, "starter-pipe"));
    s = ok(rotatePiece(s, DEFS, "starter-pipe"));
    const { nextState } = stepTick(s, DEFS, METRONOME);
    expect(nextState.turnEdits).toEqual({});
    expect(nextState.turnStartSnapshot.turnEdits).toEqual({});
    expect(canRotatePiece(nextState, DEFS, "starter-pipe")).toMatchObject({ ok: true, cost: 1 });
  });
});

describe("unified per-piece turn edits: placed pieces", () => {
  function withPlaced() {
    const s0 = fresh();
    const s = ok(placePiece(s0, DEFS, trayId(s0, "aegis_clamp"), 0, 2, 0));
    return { s, id: s.player.board.pieces.at(-1)!.instanceId };
  }

  it("records the placement and its paid cost", () => {
    const { s, id } = withPlaced();
    expect(s.player.mana).toBe(1);
    expect(s.turnEdits).toEqual({ [id]: { kind: "placed", paidCost: 2 } });
  });

  it("rotating a freshly placed piece is free (even at 0 mana) and keeps it `placed`", () => {
    const { s: base, id } = withPlaced();
    let s: CombatState = { ...base, player: { ...base.player, mana: 0 } };
    for (let i = 0; i < 4; i++) {
      expect(canRotatePiece(s, DEFS, id)).toMatchObject({ ok: true, cost: 0 });
      s = ok(rotatePiece(s, DEFS, id));
    }
    expect(s.player.mana).toBe(0);
    expect(s.turnEdits[id]).toEqual({ kind: "placed", paidCost: 2 });
  });

  it("moving a freshly placed piece is free (even at 0 mana), keeps it `placed` and drops resting orbs", () => {
    const { s: base, id } = withPlaced();
    let s: CombatState = { ...base, player: { ...base.player, mana: 0 } };
    s = patchCell(s, id, { orb: { id: 77, value: 3 } });
    expect(canMovePiece(s, DEFS, id, 0, 1)).toEqual({ ok: true, cost: 0 });
    s = ok(movePiece(s, DEFS, id, 0, 1));
    expect(s.player.mana).toBe(0);
    expect(piece(s, id)).toMatchObject({ x: 0, y: 1 });
    expect(piece(s, id).cellStates[0].orb).toBeNull();
    expect(s.turnEdits[id]).toEqual({ kind: "placed", paidCost: 2 });
    // Moving it straight back is still free (no refund: it was never "home").
    expect(canMovePiece(s, DEFS, id, 0, 2)).toEqual({ ok: true, cost: 0 });
  });

  it("removing a freshly placed piece refunds the full placement cost", () => {
    const { s, id } = withPlaced();
    expect(canRemovePiece(s, DEFS, id)).toEqual({ ok: true, cost: -2 });
    const removed = ok(removePiece(s, DEFS, id));
    expect(removed.player.mana).toBe(3);
    expect(removed.turnEdits).toEqual({});
    expect(removed.tray.at(-1)?.defId).toBe("aegis_clamp");
  });

  it("the placement refund is clamped at maxMana", () => {
    const { s: base, id } = withPlaced();
    const s: CombatState = { ...base, player: { ...base.player, mana: 2 } };
    const removed = ok(removePiece(s, DEFS, id));
    expect(removed.player.mana).toBe(3);
  });

  it("place → rotate → move → remove nets zero mana", () => {
    let { s, id } = withPlaced();
    s = ok(rotatePiece(s, DEFS, id));
    s = ok(movePiece(s, DEFS, id, 0, 1));
    s = ok(removePiece(s, DEFS, id));
    expect(s.player.mana).toBe(3);
    expect(s.turnEdits).toEqual({});
  });
});

describe("unified per-piece turn edits: moved pieces", () => {
  it("first move of an untouched piece costs 1M and records its turn-start pose", () => {
    const s = ok(movePiece(fresh(), DEFS, "starter-core", 1, 4));
    expect(s.player.mana).toBe(2);
    expect(s.turnEdits).toEqual({ "starter-core": { kind: "moved", origX: 2, origY: 4, origRotation: 0, paidCost: 1 } });
  });

  it("follow-up moves are free (even at 0 mana); moving home with the original rotation refunds", () => {
    let s = ok(movePiece(fresh(), DEFS, "starter-core", 1, 4));
    s = { ...s, player: { ...s.player, mana: 0 } };
    expect(canMovePiece(s, DEFS, "starter-core", 0, 4)).toEqual({ ok: true, cost: 0 });
    s = ok(movePiece(s, DEFS, "starter-core", 0, 4));
    expect(s.player.mana).toBe(0);
    // Home cell but a different rotation: still free, not a refund.
    expect(canMovePiece(s, DEFS, "starter-core", 2, 4, 2)).toEqual({ ok: true, cost: 0 });
    expect(canMovePiece(s, DEFS, "starter-core", 2, 4, 0)).toEqual({ ok: true, cost: -1 });
    s = ok(movePiece(s, DEFS, "starter-core", 2, 4, 0));
    expect(s.player.mana).toBe(1);
    expect(s.turnEdits).toEqual({});
  });

  it("rotating a moved piece is free; rotating it back into its turn-start pose at home refunds", () => {
    // Move in place with a new rotation, then rotate back to the original orientation.
    let s = ok(movePiece(fresh(), DEFS, "starter-core", 2, 4, 3));
    expect(s.player.mana).toBe(2);
    expect(canRotatePiece(s, DEFS, "starter-core", 3)).toMatchObject({ ok: true, cost: 0, nextRotation: 2 });
    expect(canRotatePiece(s, DEFS, "starter-core", 1)).toEqual({ ok: true, cost: -1, nextRotation: 0 });
    s = ok(rotatePiece(s, DEFS, "starter-core", 1));
    expect(s.player.mana).toBe(3);
    expect(s.turnEdits).toEqual({});
    // Away from home, the orientation alone never refunds.
    let away = ok(movePiece(fresh(), DEFS, "starter-core", 1, 4));
    away = ok(rotatePiece(away, DEFS, "starter-core", 1));
    expect(canRotatePiece(away, DEFS, "starter-core", 3)).toEqual({ ok: true, cost: 0, nextRotation: 0 });
  });

  it("removing a moved piece refunds its 1M", () => {
    let s = ok(movePiece(fresh(), DEFS, "starter-core", 1, 4));
    expect(canRemovePiece(s, DEFS, "starter-core")).toEqual({ ok: true, cost: -1 });
    s = ok(removePiece(s, DEFS, "starter-core"));
    expect(s.player.mana).toBe(3);
    expect(s.turnEdits).toEqual({});
  });

  it("removing an untouched piece is free and leaves other edits alone", () => {
    let s = ok(rotatePiece(fresh(), DEFS, "starter-cannon"));
    expect(canRemovePiece(s, DEFS, "starter-pipe")).toEqual({ ok: true, cost: 0 });
    s = ok(removePiece(s, DEFS, "starter-pipe"));
    expect(s.player.mana).toBe(2);
    expect(Object.keys(s.turnEdits)).toEqual(["starter-cannon"]);
  });
});

describe("undo & reset", () => {
  it("undo pops the last action for free", () => {
    const s0 = fresh();
    const s1 = ok(rotatePiece(s0, DEFS, "starter-pipe"));
    const s2 = ok(placePiece(s1, DEFS, trayId(s1, "aegis_clamp"), 0, 2, 0));
    expect(s2.player.mana).toBe(0);
    const u1 = undoAction(s2);
    expect(u1.player).toBe(s1.player);
    expect(u1.tray).toBe(s1.tray);
    expect(u1.nextInstanceId).toBe(s1.nextInstanceId);
    expect(u1.player.mana).toBe(2);
    expect(u1.actionHistory).toHaveLength(1);
    const u0 = undoAction(u1);
    expect(u0.player).toBe(s0.player);
    expect(u0.actionHistory).toHaveLength(0);
    expect(undoAction(u0)).toBe(u0);
  });

  it("reset restores the turn start for free", () => {
    const s0 = fresh();
    let s = ok(movePiece(s0, DEFS, "starter-core", 0, 4));
    s = ok(removePiece(s, DEFS, "starter-pipe"));
    s = ok(rotatePiece(s, DEFS, "starter-cannon"));
    expect(s.actionHistory).toHaveLength(3);
    const reset = resetTurn(s);
    expect(reset.player).toEqual(s0.player);
    expect(reset.tray).toEqual(s0.tray);
    expect(reset.player.mana).toBe(3);
    expect(reset.actionHistory).toEqual([]);
    expect(piece(reset, "starter-core").cellStates[0].orb?.value).toBe(2);
  });

  it("actions never mutate their input state", () => {
    const s0 = fresh();
    const before = JSON.stringify(s0);
    ok(rotatePiece(s0, DEFS, "starter-core"));
    ok(movePiece(s0, DEFS, "starter-core", 0, 4));
    ok(removePiece(s0, DEFS, "starter-pipe"));
    ok(placePiece(s0, DEFS, trayId(s0, "elbow_pipe"), 0, 0, 1));
    undoAction(s0);
    resetTurn(s0);
    expect(JSON.stringify(s0)).toBe(before);
  });

  it("a tick commits the action phase: history cleared, new turn snapshot, mana refreshed", () => {
    const s = ok(rotatePiece(fresh(), DEFS, "starter-cannon"));
    const { nextState } = stepTick(s, DEFS, METRONOME);
    expect(nextState.actionHistory).toEqual([]);
    expect(nextState.player.mana).toBe(3);
    const changed = ok(rotatePiece(nextState, DEFS, "starter-cannon"));
    expect(piece(resetTurn(changed), "starter-cannon").rotation).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Automation primitive runtime state
// ---------------------------------------------------------------------------

function patchCell(state: CombatState, instanceId: string, patch: Partial<CombatState["player"]["board"]["pieces"][number]["cellStates"][number]>): CombatState {
  return {
    ...state,
    player: {
      ...state.player,
      board: {
        ...state.player.board,
        pieces: state.player.board.pieces.map((p) =>
          p.instanceId === instanceId ? { ...p, cellStates: p.cellStates.map((c, i) => (i === 0 ? { ...c, ...patch } : c)) } : p,
        ),
      },
    },
  };
}

describe("automation primitive state across actions", () => {
  it("rotating an alternator preserves its switch position; moving resets it", () => {
    // Foundry starter: alternator_gate at (1,3).
    let s = patchCell(createCombatState(FOUNDRY, DEFS), "starter-gate", { altIndex: 1, orb: { id: 99, value: 2 } });
    const rotated = ok(rotatePiece(s, DEFS, "starter-gate", 1));
    expect(piece(rotated, "starter-gate").cellStates[0]).toMatchObject({ altIndex: 1, orb: { id: 99, value: 2 } });
    const moved = ok(movePiece(s, DEFS, "starter-gate", 0, 3));
    expect(piece(moved, "starter-gate").cellStates[0]).toMatchObject({ altIndex: 0, orb: null });
    // Removing returns it to the tray; re-placing starts fresh at index 0.
    s = ok(removePiece(s, DEFS, "starter-gate"));
    const placed = ok(placePiece(s, DEFS, trayId(s, "alternator_gate"), 1, 3, 0));
    expect(placed.player.board.pieces.at(-1)!.cellStates[0]).toMatchObject({ altIndex: 0, orb: null, secondaryOrb: null });
  });

  it("moving a Shuttle 2× away and back home refunds mana WITHOUT resetting its active lane", () => {
    // Run 1 tick so a real Shuttle 2× doubles on track 0 and slides its head to track 1 (`altIndex: 1`).
    let s = createCombatState(
      {
        ...METRONOME,
        playerStarterPieces: [
          { instanceId: "feed", defId: "straight_pipe", x: 1, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
          { instanceId: "shuttle", defId: "shuttle_doubler", x: 1, y: 3, rotation: 0 },
        ],
        enemyInitialPieces: [],
        scriptedEvents: [],
      },
      DEFS,
    );
    s = stepTick(s, DEFS).nextState; // orb enters track 0, doubles to 4, head slides to lane 1
    s = stepTick(s, DEFS).nextState; // orb leaves track 0; shuttle is now empty with altIndex === 1
    expect(piece(s, "shuttle").cellStates[0]).toMatchObject({ altIndex: 1, orb: null });
    const startMana = s.player.mana;

    // Moving to a new cell genuinely resets the head to track 0 (and costs 1M).
    const away = ok(movePiece(s, DEFS, "shuttle", 2, 3));
    expect(away.player.mana).toBe(startMana - 1);
    expect(piece(away, "shuttle").cellStates[0].altIndex).toBe(0);

    // Moving back to its turn-start pose & cell refunds mana AND restores turn-start altIndex (1).
    const back = ok(movePiece(away, DEFS, "shuttle", 1, 3, 0));
    expect(back.player.mana).toBe(startMana);
    expect(back.turnEdits).toEqual({});
    expect(piece(back, "shuttle").cellStates[0].altIndex).toBe(1);

    // Same if returning home via move (with a different rotation) followed by rotate back to home.
    let viaRot = ok(movePiece(s, DEFS, "shuttle", 2, 3));
    viaRot = ok(movePiece(viaRot, DEFS, "shuttle", 1, 3, 3));
    expect(piece(viaRot, "shuttle").cellStates[0].altIndex).toBe(0);
    viaRot = ok(rotatePiece(viaRot, DEFS, "shuttle", 1));
    expect(viaRot.player.mana).toBe(startMana);
    expect(viaRot.turnEdits).toEqual({});
    expect(piece(viaRot, "shuttle").cellStates[0].altIndex).toBe(1);
  });

  it("rotating a crossover keeps both lanes; moving clears them", () => {
    let s = createCombatState(FOUNDRY, DEFS);
    s = ok(placePiece(s, DEFS, trayId(s, "crossover_bridge"), 0, 0, 0));
    const id = s.player.board.pieces.at(-1)!.instanceId;
    s = patchCell(s, id, { orb: { id: 1, value: 2 }, secondaryOrb: { id: 2, value: 3 } });
    const rotated = ok(rotatePiece(s, DEFS, id, 1));
    expect(piece(rotated, id).cellStates[0]).toMatchObject({ orb: { value: 2 }, secondaryOrb: { value: 3 } });
    const moved = ok(movePiece(s, DEFS, id, 0, 1));
    expect(piece(moved, id).cellStates[0]).toMatchObject({ orb: null, secondaryOrb: null });
  });
});

describe("Dynamo bonus mana", () => {
  /** Metronome with a primed pipe feeding a Dynamo: after one tick the player has 3 + 1 = 4 mana. */
  const charged = (): CombatState => {
    const s = fresh({
      playerStarterPieces: [
        { instanceId: "feed", defId: "straight_pipe", x: 0, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "dyn", defId: "mana_sink", x: 0, y: 2, rotation: 0 },
      ],
      playerTrayDefIds: ["elbow_pipe", "elbow_pipe"],
    });
    const r = stepTick(s, DEFS);
    expect(r.delta.playerManaGained).toBe(1);
    return r.nextState;
  };

  it("lets the player spend above the cap, and refunds never shave the bonus off", () => {
    let s = charged();
    expect(s.player).toMatchObject({ mana: 4, maxMana: 3, bonusManaNextTurn: 0 });
    s = ok(placePiece(s, DEFS, trayId(s, "elbow_pipe"), 4, 4, 0));
    expect(s.player.mana).toBe(3);
    const placed = s.player.board.pieces.at(-1)!.instanceId;
    s = ok(rotatePiece(s, DEFS, placed, 1)); // free follow-up edit
    expect(s.player.mana).toBe(3);
    s = ok(removePiece(s, DEFS, placed)); // full refund back above the cap
    expect(s.player.mana).toBe(4);
    s = ok(rotatePiece(s, DEFS, "dyn", 1));
    expect(s.player.mana).toBe(3);
    s = ok(rotatePiece(s, DEFS, "dyn", 3)); // back home: refund
    expect(s.player.mana).toBe(4);
  });

  it("undo and reset restore the bonus mana; the next tick drops back to the cap", () => {
    let s = charged();
    s = ok(placePiece(s, DEFS, trayId(s, "elbow_pipe"), 4, 4, 0));
    s = ok(placePiece(s, DEFS, trayId(s, "elbow_pipe"), 3, 4, 0));
    expect(s.player.mana).toBe(2);
    s = undoAction(s);
    expect(s.player.mana).toBe(3);
    s = resetTurn(s);
    expect(s.player.mana).toBe(4);
    expect(stepTick(s, DEFS).nextState.player.mana).toBe(3);
  });
});

describe("Workbench automation pieces", () => {
  it("every automation piece can be placed on the open 7×6 board", () => {
    let s = createCombatState(WORKBENCH, DEFS);
    expect(s.player.mana).toBe(10);
    const spots: Record<string, [number, number]> = {
      armor_block: [0, 0],
      combiner: [2, 0],
      mana_sink: [3, 0],
      sync_gate: [4, 0], // (4,0)-(5,0)
      resonator: [1, 1], // (0,1)-(2,1)
      retaliation_core: [3, 1],
      overflow_core: [4, 1],
      skim_pipe: [5, 1],
      portal_in: [6, 1],
      portal_out: [0, 2],
      rotary_core: [1, 2],
      momentum_straight: [2, 2],
      momentum_elbow: [3, 2],
    };
    expect(Object.keys(spots).sort()).toEqual([...AUTOMATION_PIECE_IDS].sort());
    for (const [defId, [x, y]] of Object.entries(spots)) {
      if (s.player.mana < DEFS[defId].cost) s = { ...s, player: { ...s.player, mana: 10 } };
      s = ok(placePiece(s, DEFS, trayId(s, defId), x, y, 0));
    }
    expect(s.player.board.pieces).toHaveLength(1 + AUTOMATION_PIECE_IDS.length);
    // The Resonator's west wing cannot hang off the board edge.
    const edge = canPlacePiece(createCombatState(WORKBENCH, DEFS), DEFS, trayId(createCombatState(WORKBENCH, DEFS), "resonator"), 0, 1, 0);
    expect(edge.ok).toBe(false);
  });

  it("moving a Sync Gate drops its latched orbs; rotating keeps them", () => {
    let s = createCombatState(WORKBENCH, DEFS);
    s = ok(placePiece(s, DEFS, trayId(s, "sync_gate"), 1, 3, 0));
    const id = s.player.board.pieces.at(-1)!.instanceId;
    s = { ...stepTick(s, DEFS).nextState };
    s = patchCell(s, id, { orb: { id: 77, value: 3 } });
    const rotated = ok(rotatePiece(s, DEFS, id, 1));
    expect(piece(rotated, id).cellStates[0].orb).toMatchObject({ value: 3 });
    const moved = ok(movePiece(s, DEFS, id, 1, 2));
    expect(piece(moved, id).cellStates.every((c) => c.orb === null)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Board shapes & obstacles
// ---------------------------------------------------------------------------

describe("non-square boards & obstacles", () => {
  it("6×4 Bridge: wide bounds, shallow rows, blocked pylons", () => {
    const s = createCombatState(BRIDGE, DEFS);
    const cannon = trayId(s, "rail_cannon");
    expect(canPlacePiece(s, DEFS, cannon, 5, 0, 0).ok).toBe(true);
    expect(canPlacePiece(s, DEFS, cannon, 6, 0, 0).ok).toBe(false);
    expect(canPlacePiece(s, DEFS, cannon, 0, 4, 0).ok).toBe(false);
    expect(canPlacePiece(s, DEFS, cannon, 2, 1, 0)).toEqual({ ok: false, reason: "Cell (2, 1) is blocked" });
    expect(canPlacePiece(s, DEFS, cannon, 3, 2, 0)).toEqual({ ok: false, reason: "Cell (3, 2) is blocked" });
    // Moving the west core onto a pylon is rejected; into open floor it is fine.
    expect(canMovePiece(s, DEFS, "starter-core-west", 2, 1).ok).toBe(false);
    expect(canMovePiece(s, DEFS, "starter-core-west", 1, 3)).toEqual({ ok: true, cost: 1 });
  });

  it("4×6 Crucible: narrow columns, deep rows", () => {
    const s = createCombatState(CRUCIBLE, DEFS);
    const pipe = trayId(s, "straight_pipe");
    expect(canPlacePiece(s, DEFS, pipe, 3, 5, 0).ok).toBe(true);
    expect(canPlacePiece(s, DEFS, pipe, 4, 0, 0).ok).toBe(false);
    expect(canPlacePiece(s, DEFS, pipe, 0, 2, 0).ok).toBe(false); // pylon
    expect(canPlacePiece(s, DEFS, pipe, 3, 3, 0).ok).toBe(false); // pylon
    expect(canMovePiece(s, DEFS, "starter-booster", 3, 3).ok).toBe(false);
  });

  it("6×5 Foundry: multi-tile pieces cannot rotate or move onto the central pillars", () => {
    let s = createCombatState(FOUNDRY, DEFS);
    // t_regulator: alternator at anchor, shield clamp at (+1, 0). Anchored at (1,2) the clamp
    // would cover the pillar (2,2).
    expect(canPlacePiece(s, DEFS, trayId(s, "t_regulator"), 1, 2, 0)).toEqual({ ok: false, reason: "Cell (2, 2) is blocked" });
    // Anchored at (2,1) rotation 0 it fits; rotation 1 swings the clamp onto the pillar (2,2).
    s = ok(placePiece(s, DEFS, trayId(s, "t_regulator"), 2, 1, 0));
    const id = s.player.board.pieces.at(-1)!.instanceId;
    expect(canRotatePiece(s, DEFS, id, 1)).toEqual({ ok: false, reason: "Cell (2, 2) is blocked" });
    expect(canMovePiece(s, DEFS, id, 3, 2).ok).toBe(false);
    // Placed this turn: repositioning it is free.
    expect(canMovePiece(s, DEFS, id, 4, 1)).toEqual({ ok: true, cost: 0 });
  });
});

// ---------------------------------------------------------------------------
// Flip (horizontal mirror) — unified per-piece turn-edit economy
// ---------------------------------------------------------------------------

describe("flipPiece", () => {
  // Custom 5×5 layout on the Metronome rival: an elbow holding an orb, an alternator mid-switch,
  // a straight pipe (symmetric), an arm on the west edge, and a pre-flipped elbow.
  const starters: PiecePlacementSpec[] = [
    { instanceId: "elbow", defId: "elbow_pipe", x: 2, y: 2, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 4 }] },
    { instanceId: "alt", defId: "alternator_gate", x: 4, y: 2, rotation: 0 },
    { instanceId: "pipe", defId: "straight_pipe", x: 4, y: 4, rotation: 0 },
    { instanceId: "arm", defId: "overclock_arm", x: 0, y: 4, rotation: 0 },
    { instanceId: "mirror", defId: "elbow_pipe", x: 2, y: 0, rotation: 0, flipped: true },
  ];
  const setup = () => fresh({ playerStarterPieces: starters, playerTrayDefIds: ["elbow_pipe", "overclock_arm"] });

  it("exposes FLIP_COST = 1 and stores the mirror only when set", () => {
    expect(FLIP_COST).toBe(1);
    const s = setup();
    expect(piece(s, "mirror").flipped).toBe(true);
    expect("flipped" in piece(s, "elbow")).toBe(false);
  });

  it("an untouched piece costs 1M to flip, keeps its runtime state, and flipping back refunds", () => {
    let s = setup();
    s = {
      ...s,
      player: {
        ...s.player,
        board: {
          ...s.player.board,
          pieces: s.player.board.pieces.map((p) =>
            p.instanceId === "alt" ? { ...p, cellStates: [{ ...p.cellStates[0], altIndex: 1 as const }] } : p,
          ),
        },
      },
    };
    expect(canFlipPiece(s, DEFS, "elbow")).toEqual({ ok: true, cost: 1, nextRotation: 0, nextFlipped: true });
    s = ok(flipPiece(s, DEFS, "elbow"));
    expect(s.player.mana).toBe(2);
    expect(piece(s, "elbow")).toMatchObject({ rotation: 0, flipped: true });
    expect(piece(s, "elbow").cellStates[0].orb?.value).toBe(4);
    expect(s.turnEdits).toEqual({ elbow: { kind: "rotated", origRotation: 0, paidCost: 1 } });
    // World ports follow the mirror: S → W.
    const ref = getBoardCellMap(s.player.board, DEFS).get(cellKey(2, 2))!;
    expect(ref.ports).toMatchObject({ S: "input", W: "output", E: "closed" });

    // Alternator keeps its switch position through a flip.
    s = ok(flipPiece(s, DEFS, "alt"));
    expect(cellAt(s, 4, 2)?.altIndex).toBe(1);
    expect(s.player.mana).toBe(1);

    // Flipping the elbow back is the undo: refund 1M, forget the edit, drop the `flipped` key.
    expect(canFlipPiece(s, DEFS, "elbow")).toEqual({ ok: true, cost: -1, nextRotation: 0, nextFlipped: false });
    s = ok(flipPiece(s, DEFS, "elbow"));
    expect(s.player.mana).toBe(2);
    expect("flipped" in piece(s, "elbow")).toBe(false);
    expect(Object.keys(s.turnEdits)).toEqual(["alt"]);
  });

  it("a piece placed this turn flips for free; placement can be flipped up front", () => {
    let s = setup();
    s = ok(placePiece(s, DEFS, trayId(s, "elbow_pipe"), 0, 0, 0));
    expect(s.player.mana).toBe(2);
    const id = s.player.board.pieces.at(-1)!.instanceId;
    s = { ...s, player: { ...s.player, mana: 0 } };
    expect(canFlipPiece(s, DEFS, id)).toMatchObject({ ok: true, cost: 0 });
    s = ok(flipPiece(s, DEFS, id));
    expect(piece(s, id)).toMatchObject({ x: 0, y: 0, rotation: 0, flipped: true });
    expect(s.turnEdits[id]).toEqual({ kind: "placed", paidCost: 1 });

    // Placing an arm flipped validates the mirrored footprint: at (0, 4) its elbow swings off-board.
    const fresh2 = setup();
    const armTray = trayId(fresh2, "overclock_arm");
    expect(canPlacePiece(fresh2, DEFS, armTray, 1, 1, 0).ok).toBe(true);
    expect(canPlacePiece(fresh2, DEFS, armTray, 1, 1, 0, true).ok).toBe(true);
    const placed = ok(placePiece(fresh2, DEFS, armTray, 1, 1, 0, true));
    expect(placed.player.board.pieces.at(-1)).toMatchObject({ defId: "overclock_arm", flipped: true });
    expect(canPlacePiece(fresh2, DEFS, armTray, 0, 1, 0, true)).toEqual({ ok: false, reason: "Cell (-1, 1) is out of bounds" });
  });

  it("rotate + flip + move on the same piece costs 1M total, and returning home refunds it", () => {
    let s = setup();
    s = ok(rotatePiece(s, DEFS, "elbow"));
    s = ok(rotatePiece(s, DEFS, "elbow"));
    expect(s.player.mana).toBe(2);
    s = { ...s, player: { ...s.player, mana: 0 } };
    s = ok(flipPiece(s, DEFS, "elbow"));
    expect(piece(s, "elbow")).toMatchObject({ rotation: 2, flipped: true });
    s = ok(movePiece(s, DEFS, "elbow", 1, 2));
    expect(piece(s, "elbow")).toMatchObject({ x: 1, y: 2, rotation: 2, flipped: true });
    expect(s.player.mana).toBe(0);
    expect(s.turnEdits.elbow).toEqual({ kind: "moved", origX: 2, origY: 2, origRotation: 0, paidCost: 1 });
    // Home position + the turn-start pose: refund.
    expect(canMovePiece(s, DEFS, "elbow", 2, 2, 0, false)).toEqual({ ok: true, cost: -1 });
    s = ok(movePiece(s, DEFS, "elbow", 2, 2, 0, false));
    expect(s.player.mana).toBe(1);
    expect(s.turnEdits).toEqual({});
    expect("flipped" in piece(s, "elbow")).toBe(false);
  });

  it("flip then rotations then flip back to the turn-start pose refunds", () => {
    let s = setup();
    s = ok(flipPiece(s, DEFS, "elbow")); // (0, flipped)
    s = ok(rotatePiece(s, DEFS, "elbow", 1)); // (1, flipped)
    expect(s.player.mana).toBe(2);
    s = ok(rotatePiece(s, DEFS, "elbow", 3)); // (0, flipped)
    expect(canFlipPiece(s, DEFS, "elbow")).toMatchObject({ ok: true, cost: -1 });
    s = ok(flipPiece(s, DEFS, "elbow"));
    expect(s.player.mana).toBe(3);
    expect(s.turnEdits).toEqual({});

    // rotate (1) → flip (3, flipped) → flip (1) → rotate CCW (0): also home.
    s = ok(rotatePiece(s, DEFS, "elbow", 1));
    s = ok(flipPiece(s, DEFS, "elbow"));
    s = ok(flipPiece(s, DEFS, "elbow"));
    expect(piece(s, "elbow")).toMatchObject({ rotation: 1 });
    expect(canRotatePiece(s, DEFS, "elbow", 3)).toMatchObject({ ok: true, cost: -1 });
    s = ok(rotatePiece(s, DEFS, "elbow", 3));
    expect(s.player.mana).toBe(3);
    expect(s.turnEdits).toEqual({});
  });

  it("a turn-start mirrored piece records origFlipped and keeps its mirror through rotate / move", () => {
    let s = setup();
    s = ok(rotatePiece(s, DEFS, "mirror"));
    expect(piece(s, "mirror")).toMatchObject({ rotation: 1, flipped: true });
    expect(s.turnEdits.mirror).toEqual({ kind: "rotated", origRotation: 0, origFlipped: true, paidCost: 1 });
    s = ok(movePiece(s, DEFS, "mirror", 3, 0));
    expect(piece(s, "mirror")).toMatchObject({ x: 3, y: 0, rotation: 1, flipped: true });
    expect(s.turnEdits.mirror).toEqual({ kind: "moved", origX: 2, origY: 0, origRotation: 0, origFlipped: true, paidCost: 1 });
    // Back home but unflipped is NOT the turn-start pose: no refund.
    expect(canMovePiece(s, DEFS, "mirror", 2, 0, 0, false)).toEqual({ ok: true, cost: 0 });
    expect(canMovePiece(s, DEFS, "mirror", 2, 0, 0)).toEqual({ ok: true, cost: -1 });

    // Unflipping an untouched mirrored piece costs 1M; flipping it back refunds.
    let t = setup();
    t = ok(flipPiece(t, DEFS, "mirror"));
    expect("flipped" in piece(t, "mirror")).toBe(false);
    expect(t.turnEdits.mirror).toEqual({ kind: "rotated", origRotation: 0, origFlipped: true, paidCost: 1 });
    t = ok(flipPiece(t, DEFS, "mirror"));
    expect(t.player.mana).toBe(3);
    expect(t.turnEdits).toEqual({});
  });

  it("flipping a move-only edit at the original spot back into the turn-start pose refunds", () => {
    let s = setup();
    s = ok(movePiece(s, DEFS, "elbow", 1, 2, 0, true));
    expect(s.player.mana).toBe(2);
    s = ok(movePiece(s, DEFS, "elbow", 2, 2));
    expect(piece(s, "elbow")).toMatchObject({ flipped: true });
    expect(canFlipPiece(s, DEFS, "elbow")).toMatchObject({ ok: true, cost: -1 });
    s = ok(flipPiece(s, DEFS, "elbow"));
    expect(s.player.mana).toBe(3);
    expect(s.turnEdits).toEqual({});
    // Changing only the mirror counts as a move target.
    expect(canMovePiece(s, DEFS, "elbow", 2, 2, 0, true)).toEqual({ ok: true, cost: 1 });
    expect(canMovePiece(s, DEFS, "elbow", 2, 2, 0, false)).toEqual({ ok: false, reason: "Piece is already there" });
  });

  it("rejects symmetric, locked, frozen, out-of-bounds and unaffordable flips without spending mana", () => {
    const base = setup();
    expect(canFlipPiece(base, DEFS, "pipe")).toEqual({ ok: false, reason: "Piece is symmetric" });
    const sym = flipPiece(base, DEFS, "pipe");
    expect(sym.ok).toBe(false);
    expect(sym.state).toBe(base);

    const patched = (patch: (p: CombatState["player"]["board"]["pieces"][number]) => object): CombatState => ({
      ...base,
      player: {
        ...base.player,
        board: {
          ...base.player.board,
          pieces: base.player.board.pieces.map((p) => (p.instanceId === "elbow" ? { ...p, ...patch(p) } : p)),
        },
      },
    });
    expect(canFlipPiece(patched(() => ({ locked: true })), DEFS, "elbow")).toEqual({ ok: false, reason: "Piece is locked" });
    expect(
      canFlipPiece(patched((p) => ({ cellStates: [{ ...p.cellStates[0], frozenTurns: 1 }] })), DEFS, "elbow"),
    ).toEqual({ ok: false, reason: "Piece is frozen" });

    // The arm at (0, 4) would mirror its elbow onto (-1, 4).
    expect(canFlipPiece(base, DEFS, "arm")).toEqual({ ok: false, reason: "Cell (-1, 4) is out of bounds" });

    const broke: CombatState = { ...base, player: { ...base.player, mana: 0 } };
    const res = canFlipPiece(broke, DEFS, "elbow");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(/mana/i);
    const attempt = flipPiece(broke, DEFS, "elbow");
    expect(attempt.ok).toBe(false);
    expect(attempt.state.player.mana).toBe(0);
    expect(canFlipPiece(base, DEFS, "nope")).toEqual({ ok: false, reason: 'No player piece "nope"' });
    expect(canFlipPiece({ ...base, outcome: "victory" }, DEFS, "elbow")).toEqual({ ok: false, reason: "Combat is over" });
  });

  it("a locked chiral piece refuses flipPiece without spending mana or touching the board", () => {
    const base = setup();
    const locked: CombatState = {
      ...base,
      player: {
        ...base.player,
        board: {
          ...base.player.board,
          pieces: base.player.board.pieces.map((p) => (p.instanceId === "elbow" ? { ...p, locked: true } : p)),
        },
      },
    };
    // The unlocked elbow is chiral and flippable: the refusal is purely the lock.
    expect(canFlipPiece(base, DEFS, "elbow").ok).toBe(true);
    expect(canFlipPiece(locked, DEFS, "elbow")).toEqual({ ok: false, reason: "Piece is locked" });
    const attempt = flipPiece(locked, DEFS, "elbow");
    expect(attempt.ok).toBe(false);
    expect(attempt.state).toBe(locked);
    expect(attempt.state.player.mana).toBe(locked.player.mana);
    const elbow = attempt.state.player.board.pieces.find((p) => p.instanceId === "elbow")!;
    expect(Boolean(elbow.flipped)).toBe(false);
    expect(attempt.state.actionHistory).toHaveLength(locked.actionHistory.length);
  });

  it("flips are undoable like any other action", () => {
    const s0 = setup();
    const s1 = ok(flipPiece(s0, DEFS, "elbow"));
    expect(s1.actionHistory).toHaveLength(1);
    const back = undoAction(s1);
    expect(back.player.mana).toBe(3);
    expect("flipped" in piece(back, "elbow")).toBe(false);
    expect(back.turnEdits).toEqual({});
  });
});

describe("Capacitor fuse edit contract", () => {
  /** Builds a Capacitor sitting inside an Echo Frame socket on pass 2, nearly expired (`countdown: 1`, `storedValue: 3`, `storedEchoFromPieceId: "frame"`). */
  function nearlyExpiredCap(): CombatState {
    let s = createCombatState(
      {
        ...METRONOME,
        playerStarterPieces: [
          { instanceId: "feed", defId: "straight_pipe", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
          { instanceId: "frame", defId: "echo_frame", x: 2, y: 3, rotation: 0 },
          { instanceId: "cap", defId: "capacitor", x: 2, y: 2, rotation: 0 },
        ],
        playerTrayDefIds: ["pulse_core"],
        enemyInitialPieces: [],
        scriptedEvents: [],
      },
      DEFS,
    );
    // t1: feed → +IN; t2: cap pass 1 (3→2); t3: (2→1); t4: release; t5: echo → +IN;
    // t6: cap pass 2 (3→2, banks echo tag); t7: (2→1).
    for (let i = 0; i < 7; i++) s = stepTick(s, DEFS).nextState;
    expect(piece(s, "cap").cellStates[0]).toMatchObject({
      storedValue: 3,
      countdown: 1,
      storedEchoFromPieceId: "frame",
      orb: null,
    });
    return s;
  }

  it("moving a nearly-expired Capacitor resets countdown to 3, clears charge & echo tag, and requires a full 3-tick fuse when re-charged", () => {
    let s = nearlyExpiredCap();
    s = ok(movePiece(s, DEFS, "cap", 0, 2));
    expect(piece(s, "cap").cellStates[0]).toMatchObject({ storedValue: 0, countdown: 3, orb: null });
    expect("storedEchoFromPieceId" in piece(s, "cap").cellStates[0]).toBe(false);

    // Wait 2 empty ticks: stays inert at countdown 3.
    s = stepTick(s, DEFS).nextState;
    s = stepTick(s, DEFS).nextState;
    expect(piece(s, "cap").cellStates[0]).toMatchObject({ storedValue: 0, countdown: 3, orb: null });

    // Place a Pulse Core underneath at (0,3): emits on tick +2 (arrives at cap on tick +3).
    // Full 3-tick fuse: lights on tick +3 (3→2), ticks on +4 (2→1), releases on +5 (NOT immediately!).
    s = ok(placePiece(s, DEFS, trayId(s, "pulse_core"), 0, 3, 0));
    const t1 = stepTick(s, DEFS); // core 2→1
    const t2 = stepTick(t1.nextState, DEFS); // core emits 2
    const t3 = stepTick(t2.nextState, DEFS); // orb enters cap → lights fuse (countdown 3→2)
    expect(t3.events.filter((e) => e.type === "accumulate_release")).toEqual([]);
    expect(piece(t3.nextState, "cap").cellStates[0]).toMatchObject({ storedValue: 2, countdown: 2, orb: null });
    const t4 = stepTick(t3.nextState, DEFS); // countdown 2→1
    expect(t4.events.filter((e) => e.type === "accumulate_release")).toEqual([]);
    expect(piece(t4.nextState, "cap").cellStates[0]).toMatchObject({ storedValue: 2, countdown: 1, orb: null });
    const t5 = stepTick(t4.nextState, DEFS); // 2nd orb joins on release tick → releases 4!
    expect(t5.events.filter((e) => e.type === "accumulate_release")).toEqual([expect.objectContaining({ value: 4 })]);
    expect(piece(t5.nextState, "cap").cellStates[0]).toMatchObject({ storedValue: 0, countdown: 3 });
    expect(piece(t5.nextState, "cap").cellStates[0].orb?.value).toBe(4);
  });

  it("rotating or flipping a charged Capacitor preserves storedValue, countdown, and storedEchoFromPieceId", () => {
    const s = nearlyExpiredCap();
    const rotated = ok(rotatePiece(s, DEFS, "cap", 1));
    expect(piece(rotated, "cap").cellStates[0]).toMatchObject({
      storedValue: 3,
      countdown: 1,
      storedEchoFromPieceId: "frame",
    });
    const flipped = ok(flipPiece(s, DEFS, "cap"));
    expect(piece(flipped, "cap").cellStates[0]).toMatchObject({
      storedValue: 3,
      countdown: 1,
      storedEchoFromPieceId: "frame",
    });
  });

  it("exact move-and-return undo restores storedValue, countdown, and storedEchoFromPieceId (and refunds mana)", () => {
    const s = nearlyExpiredCap();
    const startMana = s.player.mana;

    // Move away → resets countdown & clears charge/echo.
    const away = ok(movePiece(s, DEFS, "cap", 0, 2));
    expect(away.player.mana).toBe(startMana - 1);
    expect(piece(away, "cap").cellStates[0]).toMatchObject({ storedValue: 0, countdown: 3 });
    expect("storedEchoFromPieceId" in piece(away, "cap").cellStates[0]).toBe(false);

    // Move straight back to turn-start pose → refunds mana and restores all three fields.
    const back = ok(movePiece(away, DEFS, "cap", 2, 2, 0));
    expect(back.player.mana).toBe(startMana);
    expect(back.turnEdits).toEqual({});
    expect(piece(back, "cap").cellStates[0]).toMatchObject({
      storedValue: 3,
      countdown: 1,
      storedEchoFromPieceId: "frame",
    });

    // Return via move (wrong rotation) then rotate back to turn-start pose → also restores all three fields.
    let viaRot = ok(movePiece(s, DEFS, "cap", 0, 2));
    viaRot = ok(movePiece(viaRot, DEFS, "cap", 2, 2, 3));
    expect(piece(viaRot, "cap").cellStates[0]).toMatchObject({ storedValue: 0, countdown: 3 });
    viaRot = ok(rotatePiece(viaRot, DEFS, "cap", 1));
    expect(viaRot.player.mana).toBe(startMana);
    expect(viaRot.turnEdits).toEqual({});
    expect(piece(viaRot, "cap").cellStates[0]).toMatchObject({
      storedValue: 3,
      countdown: 1,
      storedEchoFromPieceId: "frame",
    });
  });
});
