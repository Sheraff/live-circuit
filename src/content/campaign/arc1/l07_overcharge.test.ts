import { describe, expect, it } from "vitest";
import { placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { OVERCHARGE } from "./l07_overcharge";

/** Generous horizon: every line here is decided by tick 14. */
const HORIZON = 30;
const PIPE = "l07-pipe";
/** The single tile between the locked Pulse Core and the locked Rail Cannon. */
const GAP = { x: 1, y: 1 } as const;
const BOOST_WELDS = ["boost_cannon", "boost_elbow"];

type Action = (s: CombatState) => CombatState;

function freshState(): CombatState {
  return createCombatState(OVERCHARGE, PIECE_DEFS);
}

function must(res: { ok: boolean; state: CombatState; reason?: string }, what: string): CombatState {
  if (!res.ok) throw new Error(`${what} refused: ${res.reason}`);
  return res.state;
}

const pieceAt = (s: CombatState, x: number, y: number) => s.player.board.pieces.find((p) => p.x === x && p.y === y);

/** Removes whatever unlocked piece sits in the gap (free). */
const clearGap: Action = (s) => {
  const p = pieceAt(s, GAP.x, GAP.y);
  return p ? must(removePiece(s, PIECE_DEFS, p.instanceId), `remove ${p.defId}`) : s;
};

/** Places a Bin piece of `defId` at (x, y). */
const placeFromBin =
  (defId: string, x: number = GAP.x, y: number = GAP.y, rotation: Rotation = 0): Action =>
  (s) => {
    const item = s.tray.find((t) => t.defId === defId);
    if (!item) throw new Error(`No ${defId} in the Bin on turn ${s.turn}`);
    return must(placePiece(s, PIECE_DEFS, item.trayId, x, y, rotation), `place ${defId}`);
  };

/** The intended edit: pull the Pipe out (free) and drop the Booster Coil into the gap (2M). */
const swapInCoil: Action = (s) => placeFromBin("booster_coil")(clearGap(s));

interface RunLog {
  final: CombatState;
  ticks: number;
  trace: string[];
  /** Ticks on which a player shot cost Ironclad HP. */
  playerHits: number[];
  /** Ticks on which a player shot arrived at all (blocked or not). */
  playerShots: number[];
  /** Ironclad's total shield gained on each tick (index = tick). */
  rivalShield: number[];
  enemyDamageTaken: number;
}

/** Runs the fight; `actions[turn]` is applied during that turn's action phase (turn n → tick n). */
function play(actions: Record<number, Action> = {}): RunLog {
  let state = freshState();
  const log: RunLog = {
    final: state,
    ticks: 0,
    trace: [],
    playerHits: [],
    playerShots: [],
    rivalShield: [],
    enemyDamageTaken: 0,
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, OVERCHARGE);
    log.ticks++;
    log.rivalShield[log.ticks] = 0;
    for (const e of r.events) {
      if (e.type === "damage") {
        log.trace.push(`t${log.ticks} ${e.sourceSide} hits ${e.raw} (blocked ${e.blocked})`);
        if (e.sourceSide === "player") {
          log.playerShots.push(log.ticks);
          log.enemyDamageTaken += e.hpLoss;
          if (e.hpLoss > 0) log.playerHits.push(log.ticks);
        }
      }
      if (e.type === "shield" && e.side === "enemy") log.rivalShield[log.ticks] += e.value;
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

describe("Arc 1 · L7 Overcharge", () => {
  it("is tagged as the seventh Arc 1 intro level on an XS (3×3) board", () => {
    expect(OVERCHARGE.id).toBe("arc1-07-overcharge");
    expect(OVERCHARGE.arcId).toBe("arc-1");
    expect(OVERCHARGE.levelIndex).toBe(7);
    expect(OVERCHARGE.levelKind).toBe("intro");
    expect(OVERCHARGE.difficulty).toBe(2);
    expect(OVERCHARGE.subtitle).toBe("Punch through the barrier");
    expect([OVERCHARGE.boardWidth, OVERCHARGE.boardHeight]).toEqual([3, 3]);
    expect(OVERCHARGE.scriptedEvents).toEqual([]);
  });

  describe("legality", () => {
    it("builds both boards; the Bin holds exactly one Booster Coil and mana pays for exactly one", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(OVERCHARGE.playerStarterPieces.length);
      expect(s.enemy.board.pieces).toHaveLength(OVERCHARGE.enemyInitialPieces.length);
      expect(s.tray.map((t) => t.defId)).toEqual(["booster_coil"]);
      expect(s.player.mana).toBe(PIECE_DEFS["booster_coil"].cost);
    });

    it("uses ONE locked Pulse Core and keeps Heavy Core / boost welds out of the level", () => {
      const playerDefs = [...OVERCHARGE.playerStarterPieces.map((p) => p.defId), ...OVERCHARGE.playerTrayDefIds];
      expect(playerDefs.filter((d) => PIECE_DEFS[d].cells.some((c) => c.kind === "producer"))).toEqual(["pulse_core"]);
      expect(playerDefs).not.toContain("heavy_core");
      for (const weld of BOOST_WELDS) expect(playerDefs).not.toContain(weld);
      const core = OVERCHARGE.playerStarterPieces.find((p) => p.defId === "pulse_core")!;
      const cannon = OVERCHARGE.playerStarterPieces.find((p) => p.defId === "rail_cannon")!;
      expect(core.locked && cannon.locked).toBe(true);
      // One tile apart, facing each other: the gap is the only lane.
      expect([core.x, core.y, cannon.x, cannon.y]).toEqual([GAP.x, GAP.y + 1, GAP.x, GAP.y - 1]);
    });

    it("starts with a working but unboosted lane: the only unlocked starter is the Straight Pipe in the gap", () => {
      const s = freshState();
      const unlocked = s.player.board.pieces.filter((p) => !p.locked);
      expect(unlocked.map((p) => [p.instanceId, p.defId, p.x, p.y])).toEqual([[PIPE, "straight_pipe", GAP.x, GAP.y]]);
    });

    it("builds Ironclad strictly from real rivalTwin hardware", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const playerNames = new Set(PLAYER_PIECES.map((d) => d.name));
      for (const spec of OVERCHARGE.enemyInitialPieces) {
        expect(rivalIds.has(spec.defId), spec.defId).toBe(true);
        expect(PIECE_DEFS[spec.defId].owner).toBe("enemy");
        // A twin carries the exact name of the player module it is built from.
        expect(playerNames.has(PIECE_DEFS[spec.defId].name), spec.defId).toBe(true);
      }
    });
  });

  describe("Ironclad's barrier", () => {
    it("holds exactly ⛨ 2 on EVERY tick from tick 2 on — both parities", () => {
      const r = play();
      expect(r.ticks).toBeGreaterThanOrEqual(12);
      for (let t = 2; t <= r.ticks; t++) expect(r.rivalShield[t], `tick ${t}`).toBe(2);
      expect(r.rivalShield[1]).toBe(0);
    });

    it("no player shot can ever arrive on unshielded tick 1", () => {
      for (const act of [undefined, swapInCoil]) {
        const r = play(act ? { 1: act } : {});
        expect(r.playerShots[0]).toBe(2);
      }
    });

    it("presses steadily: 2 damage on every odd tick from tick 3", () => {
      const rival = play().trace.filter((l) => l.includes("enemy hits"));
      expect(rival.slice(0, 4)).toEqual([
        "t3 enemy hits 2 (blocked 0)",
        "t5 enemy hits 2 (blocked 0)",
        "t7 enemy hits 2 (blocked 0)",
        "t9 enemy hits 2 (blocked 0)",
      ]);
    });

    it("the turn-1 Time Spine already shows the starter lane's 2 bouncing off ⛨ 2", () => {
      const ahead = simulateAhead(freshState(), PIECE_DEFS, OVERCHARGE, 3);
      const hit = ahead[1].events.find((e) => e.type === "damage" && e.sourceSide === "player");
      expect(hit).toMatchObject({ raw: 2, blocked: 2, hpLoss: 0 });
    });
  });

  describe("losing lines", () => {
    it("passive play (keeping the starter Pipe) deals 0 damage and loses", () => {
      const r = play();
      expect(r.playerShots).toEqual([2, 4, 6, 8, 10, 12]);
      expect(r.enemyDamageTaken).toBe(0);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(13);
    });

    it("EVERY unboosted gap schedule (Pipe in / out, any turns 1–13) deals 0 damage and loses", () => {
      // The gap is the only tile touching both the locked core's output and the locked cannon's
      // input, so without a coil every possible lane is "Pipe in the gap" or "nothing": enumerate all.
      const TURNS = 13;
      for (let mask = 0; mask < 1 << TURNS; mask++) {
        const actions: Record<number, Action> = {};
        for (let t = 1; t <= TURNS; t++) {
          const wantPipe = (mask & (1 << (t - 1))) !== 0;
          actions[t] = (s) => {
            const occupant = pieceAt(s, GAP.x, GAP.y);
            if (wantPipe && !occupant) return placeFromBin("straight_pipe")(s);
            if (!wantPipe && occupant) return clearGap(s);
            return s;
          };
        }
        const r = play(actions);
        expect(r.enemyDamageTaken, `mask ${mask.toString(2)}`).toBe(0);
        expect(r.final.outcome, `mask ${mask.toString(2)}`).toBe("defeat");
      }
    }, 15_000);

    it.each([1, 2, 3])("rotating the Pipe a quarter turn ×%i only spills: 0 damage, defeat", (quarterTurns) => {
      const rotate: Action = (s) => {
        for (let i = 0; i < quarterTurns; i++) s = must(rotatePiece(s, PIECE_DEFS, PIPE, 1), "rotate");
        return s;
      };
      for (const turn of [1, 2, 3, 4, 5]) {
        const r = play({ [turn]: rotate });
        expect(r.enemyDamageTaken).toBe(0);
        expect(r.final.outcome).toBe("defeat");
      }
    });

    it("a Booster Coil anywhere but the gap does nothing: 0 damage, defeat", () => {
      for (let y = 0; y < OVERCHARGE.boardHeight; y++) {
        for (let x = 0; x < OVERCHARGE.boardWidth; x++) {
          const s0 = freshState();
          if (pieceAt(s0, x, y)) continue;
          for (const rotation of [0, 1, 2, 3] as const) {
            const r = play({ 1: placeFromBin("booster_coil", x, y, rotation) });
            expect(r.enemyDamageTaken, `(${x},${y}) r${rotation}`).toBe(0);
            expect(r.final.outcome).toBe("defeat");
          }
        }
      }
    });

    it("a sideways Booster Coil in the gap spills: 0 damage, defeat", () => {
      for (const rotation of [1, 3] as const) {
        const r = play({ 1: (s) => placeFromBin("booster_coil", GAP.x, GAP.y, rotation)(clearGap(s)) });
        expect(r.enemyDamageTaken).toBe(0);
        expect(r.final.outcome).toBe("defeat");
      }
      // Bidirectional Booster Coil at rot 2 (N↔S) boosts identically to rot 0 and wins.
      const reversed = play({ 1: (s) => placeFromBin("booster_coil", GAP.x, GAP.y, 2)(clearGap(s)) });
      expect(reversed.final.outcome).toBe("victory");
    });

    it.each([4, 5, 6])("swapping too late (turn %i) leaves Ironclad standing: defeat on tick 13", (turn) => {
      const r = play({ [turn]: swapInCoil });
      expect(r.enemyDamageTaken).toBeGreaterThan(0);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(13);
    });
  });

  describe("winning line", () => {
    it("the boosted 4 punches through ⛨ 2 for exactly 2", () => {
      const r = play({ 1: swapInCoil });
      expect(r.trace).toContain("t2 player hits 4 (blocked 2)");
      expect(r.trace.filter((l) => l.includes("player hits"))).toEqual(
        [2, 4, 6, 8, 10].map((t) => `t${t} player hits 4 (blocked 2)`),
      );
    });

    it("the turn-1 swap (free remove + 2M coil) wins on tick 10 at 4 HP (8–15 tick budget)", () => {
      const s = swapInCoil(freshState());
      expect(s.player.mana).toBe(0);
      expect(pieceAt(s, GAP.x, GAP.y)?.defId).toBe("booster_coil");
      const r = play({ 1: swapInCoil });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(10);
      expect(r.ticks).toBeGreaterThanOrEqual(8);
      expect(r.ticks).toBeLessThanOrEqual(15);
      expect(r.playerHits).toEqual([2, 4, 6, 8, 10]);
      expect(r.final.player.hp).toBe(4);
      expect(r.final.enemy.hp).toBe(0);
    });

    it("watching the first bounce on tick 2, then swapping on turn 3, still wins on tick 12", () => {
      const r = play({ 3: swapInCoil });
      expect(r.trace).toContain("t2 player hits 2 (blocked 2)");
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(12);
      expect(r.final.player.hp).toBe(2);
    });

    it.each([2, 3])("a one-beat-late swap (turn %i) still wins on tick 12 at 2 HP", (turn) => {
      const r = play({ [turn]: swapInCoil });
      expect(r.playerHits).toEqual([4, 6, 8, 10, 12]);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(12);
      expect(r.final.player.hp).toBe(2);
    });
  });
});
