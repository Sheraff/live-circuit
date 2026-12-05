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
import { getFootprint, inBounds } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, PiecePlacementSpec, Rotation, TickEvent } from "../../../engine/types";
import { AUTOMATION_MODULE_IDS, ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { ROLLING_START } from "./l01_rolling_start";

/** Generous horizon: every line here finishes by tick 11. */
const HORIZON = 30;
/** The 2 open runway slots flanking the locked middle Momentum Rail at (1, 2), in orb travel order. */
const OPEN_SLOTS = [
  { x: 1, y: 3 },
  { x: 1, y: 1 },
] as const;
const MID_RAIL_POS = { x: 1, y: 2 } as const;
const FLANK_PYLONS = [
  { x: 0, y: 1 },
  { x: 2, y: 1 },
  { x: 0, y: 3 },
  { x: 2, y: 3 },
] as const;

type LaneSlot = "momentum_straight" | "straight_pipe" | null;
type Action = (s: CombatState) => CombatState;
type TransformEvent = Extract<TickEvent, { type: "transform" }>;
type DamageEvent = Extract<TickEvent, { type: "damage" }>;

function freshState(encounter: EncounterDefinition = ROLLING_START): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function must(res: { ok: boolean; state: CombatState; reason?: string }, what: string): CombatState {
  if (!res.ok) throw new Error(`${what} refused: ${res.reason}`);
  return res.state;
}

function placeFromBin(
  defId: string,
  x: number,
  y: number,
  rotation: Rotation = 0,
  flipped = false,
): Action {
  return (s) => {
    const item = s.tray.find((t) => t.defId === defId);
    if (!item) throw new Error(`No "${defId}" left in Bin on turn ${s.turn}`);
    return must(
      placePiece(s, PIECE_DEFS, item.trayId, x, y, rotation, flipped),
      `place ${defId} at (${x},${y}) r${rotation}`,
    );
  };
}

function pieceAt(s: CombatState, x: number, y: number) {
  const piece = s.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece at (${x},${y}) on turn ${s.turn}`);
  return piece;
}

function rotateAtTo(x: number, y: number, targetRot: Rotation): Action {
  return (s) => {
    let cur = s;
    while (pieceAt(cur, x, y).rotation !== targetRot) {
      cur = must(rotatePiece(cur, PIECE_DEFS, pieceAt(cur, x, y).instanceId, 1), `rotate (${x},${y}) to r${targetRot}`);
    }
    return cur;
  };
}

function wireOpenSlots(
  slots: readonly [LaneSlot, LaneSlot],
  rotations: readonly [Rotation, Rotation] = [0, 0],
  flips: readonly [boolean, boolean] = [false, false],
): Action {
  return (s) => {
    let cur = s;
    for (let i = 0; i < 2; i++) {
      const defId = slots[i];
      if (!defId) continue;
      cur = placeFromBin(defId, OPEN_SLOTS[i].x, OPEN_SLOTS[i].y, rotations[i], flips[i])(cur);
    }
    return cur;
  };
}

const wireAllRails = wireOpenSlots(["momentum_straight", "momentum_straight"]);

interface RunLog {
  final: CombatState;
  ticks: number;
  eventsByTick: TickEvent[][];
  playerShots: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  rivalShield: number[];
  enemyDamageTaken: number;
  playerSpills: number;
  enemySpills: number;
}

function play(
  actions: Record<number, Action> = {},
  horizon = HORIZON,
  encounter: EncounterDefinition = ROLLING_START,
): RunLog {
  let state = freshState(encounter);
  const log: RunLog = {
    final: state,
    ticks: 0,
    eventsByTick: [],
    playerShots: [],
    rivalHits: [],
    rivalShield: [],
    enemyDamageTaken: 0,
    playerSpills: 0,
    enemySpills: 0,
  };
  while (state.outcome === "ongoing" && log.ticks < horizon) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, encounter);
    log.ticks++;
    log.eventsByTick[log.ticks] = r.events;
    log.rivalShield[log.ticks] = 0;
    for (const e of r.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        if (d.sourceSide === "player") {
          log.playerShots.push({ tick: log.ticks, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss });
          log.enemyDamageTaken += d.hpLoss;
        } else {
          log.rivalHits.push({ tick: log.ticks, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss });
        }
      } else if (e.type === "shield" && e.side === "enemy") {
        log.rivalShield[log.ticks] += e.value;
      } else if (e.type === "orb_spill") {
        if (e.side === "player") log.playerSpills++;
        else log.enemySpills++;
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

function assertBoardPlacementsLegal(
  specs: PiecePlacementSpec[],
  expectedOwner: "player" | "enemy",
  blocked: ReadonlyArray<{ x: number; y: number }> = [],
): void {
  const occupied = new Set<string>();
  const blockedSet = new Set(blocked.map((c) => `${c.x},${c.y}`));
  const instanceIds = new Set<string>();
  const dims = { width: ROLLING_START.boardWidth, height: ROLLING_START.boardHeight };

  for (const c of blocked) {
    expect(inBounds(dims, c.x, c.y), `blocked cell out of bounds (${c.x}, ${c.y})`).toBe(true);
  }

  for (const spec of specs) {
    expect(instanceIds.has(spec.instanceId), `duplicate id ${spec.instanceId}`).toBe(false);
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
      expect(inBounds(dims, cell.x, cell.y), `out of bounds (${cell.x}, ${cell.y})`).toBe(true);
      const key = `${cell.x},${cell.y}`;
      expect(occupied.has(key), `overlapping cell (${cell.x}, ${cell.y})`).toBe(false);
      expect(blockedSet.has(key), `piece on blocked cell (${cell.x}, ${cell.y})`).toBe(false);
      occupied.add(key);
    }
  }
}

describe("Arc 2 · Level 1 — Rolling Start", () => {
  describe("metadata, legality, and honest hardware", () => {
    it("has the exact Arc 2 Level 1 intro metadata, XS 3×5 board, and flanking runway pylons", () => {
      expect(ROLLING_START).toMatchObject({
        id: "arc2-01-rolling-start",
        name: "Rolling Start",
        subtitle: "Build the streak",
        difficulty: 2,
        arcId: "arc-2",
        levelIndex: 1,
        levelKind: "intro",
        boardWidth: 3,
        boardHeight: 5,
      });
      expect(ROLLING_START.scriptedEvents).toEqual([]);
      expect(ROLLING_START.playerBlockedCells).toEqual([...FLANK_PYLONS]);
      assertBoardPlacementsLegal(ROLLING_START.playerStarterPieces, "player", ROLLING_START.playerBlockedCells);
      assertBoardPlacementsLegal(ROLLING_START.enemyInitialPieces, "enemy", ROLLING_START.enemyBlockedCells);
    });

    it("uses a scalpel Bin (2 Momentum Rails + 1 Straight Pipe decoy) with 2 mana and zero substitutes or welds", () => {
      expect(ROLLING_START.playerTrayDefIds).toEqual([
        "momentum_straight",
        "momentum_straight",
        "straight_pipe",
      ]);

      const playerDefs = [
        ...ROLLING_START.playerStarterPieces.map((p) => p.defId),
        ...ROLLING_START.playerTrayDefIds,
      ];
      expect(playerDefs).not.toContain("booster_coil");
      expect(playerDefs).not.toContain("heavy_core");
      expect(playerDefs).not.toContain("overclock_arm");
      expect(playerDefs).not.toContain("combiner");
      expect(playerDefs.filter((id) => id === "rail_cannon")).toHaveLength(1);
      expect(playerDefs.filter((id) => id === "momentum_straight")).toHaveLength(3);
      for (const weldId of AUTOMATION_MODULE_IDS) {
        expect(playerDefs).not.toContain(weldId);
      }

      // Mana pays for both open runway Momentum Rails on Turn 1 cleanly.
      expect(ROLLING_START.playerMaxMana).toBe(2 * PIECE_DEFS.momentum_straight.cost);
    });

    it("locks starter Pulse Core (1,4), middle Momentum Rail (1,2), and Rail Cannon (1,0)", () => {
      const s = freshState();
      const core = s.player.board.pieces.find((p) => p.instanceId === "a2l01-core")!;
      const midRail = s.player.board.pieces.find((p) => p.instanceId === "a2l01-mid-rail")!;
      const cannon = s.player.board.pieces.find((p) => p.instanceId === "a2l01-cannon")!;

      expect(core).toMatchObject({ defId: "pulse_core", x: 1, y: 4, rotation: 0, locked: true });
      expect(core.cellStates[0].orb?.value).toBe(2);
      expect(midRail).toMatchObject({ defId: "momentum_straight", x: 1, y: 2, rotation: 0, locked: true });
      expect(cannon).toMatchObject({ defId: "rail_cannon", x: 1, y: 0, rotation: 0, locked: true });

      for (const id of ["a2l01-core", "a2l01-mid-rail", "a2l01-cannon"]) {
        expect(canRotatePiece(s, PIECE_DEFS, id, 1).ok).toBe(false);
        expect(rotatePiece(s, PIECE_DEFS, id, 1).ok).toBe(false);
        expect(canFlipPiece(s, PIECE_DEFS, id).ok).toBe(false);
        expect(flipPiece(s, PIECE_DEFS, id).ok).toBe(false);
        expect(canMovePiece(s, PIECE_DEFS, id, 0, 2).ok).toBe(false);
        expect(movePiece(s, PIECE_DEFS, id, 0, 2).ok).toBe(false);
        expect(canRemovePiece(s, PIECE_DEFS, id).ok).toBe(false);
        expect(removePiece(s, PIECE_DEFS, id).ok).toBe(false);
      }
    });

    it("builds Pace Car strictly from honest rivalTwin hardware and previews enemy_rail_spur", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const playerByName = new Map(PLAYER_PIECES.map((d) => [d.name, d]));
      const enemyDefIds = ROLLING_START.enemyInitialPieces.map((p) => p.defId);

      expect(enemyDefIds).toContain("enemy_rail_spur");
      expect(enemyDefIds).toContain("enemy_barrier");
      expect(enemyDefIds).toContain("enemy_cannon");

      for (const spec of ROLLING_START.enemyInitialPieces) {
        expect(spec.defId).not.toBe("enemy_slow_emitter");
        expect(spec.defId).not.toBe("enemy_multiplier");
        expect(spec.defId).not.toBe("enemy_core_doubler");
        expect(spec.defId).not.toBe("enemy_boost_cryo");
        expect(rivalIds.has(spec.defId), spec.defId).toBe(true);
        const def = PIECE_DEFS[spec.defId];
        expect(def.owner).toBe("enemy");
        const playerTwin = playerByName.get(def.name);
        expect(playerTwin, `no player twin for ${spec.defId} (${def.name})`).toBeDefined();
        expect(def.shortLabel).toBe(playerTwin!.shortLabel);
      }
    });
  });

  describe("Pace Car's Rail Spur barrier and offense", () => {
    it("accelerates 2 → 3 → 5 through enemy_rail_spur to hold ⛨ 5 on every even tick from tick 4, with zero spills", () => {
      const r = play();
      expect(r.enemySpills).toBe(0);

      // Tick 2: Rail Spur cell 0 adds +1 (2 → 3, streak 1); Tick 3: cell 1 adds +2 (3 → 5, streak 2).
      const spurT2 = r.eventsByTick[2].find((e): e is TransformEvent => e.type === "transform" && e.side === "enemy");
      const spurT3 = r.eventsByTick[3].find((e): e is TransformEvent => e.type === "transform" && e.side === "enemy");
      expect(spurT2).toMatchObject({ x: 1, y: 2, fromValue: 2, toValue: 3, momentumStreak: 1 });
      expect(spurT3).toMatchObject({ x: 1, y: 3, fromValue: 3, toValue: 5, momentumStreak: 2 });

      // Barrier raises exact ⛨ 5 on every even beat ≥ 4 (covering 100% of reachable player firing beats).
      for (let t = 4; t <= r.ticks; t += 2) {
        expect(r.rivalShield[t], `tick ${t} shield`).toBe(5);
      }
      // Steady 2-damage pressure on odd ticks 3, 5, 7, 9, 11.
      expect(r.rivalHits.map((h) => [h.tick, h.raw])).toEqual([
        [3, 2],
        [5, 2],
        [7, 2],
        [9, 2],
        [11, 2],
      ]);
    });
  });

  describe("intended winning line and recovery", () => {
    it("completing M-M*-M on Turn 1 accelerates 2 → 3 → 5 → 8 and wins crisply on tick 6 at 6/10 HP", () => {
      const wired = wireAllRails(freshState());
      expect(wired.player.mana).toBe(0);

      // Turn-1 Time Spine previews the tick-4 punch-through (8 raw, 5 blocked, 3 HP loss).
      const preview = simulateAhead(wired, PIECE_DEFS, ROLLING_START, 4);
      const previewHit = preview[3].events.find((e): e is DamageEvent => e.type === "damage" && e.sourceSide === "player");
      expect(previewHit).toMatchObject({ raw: 8, blocked: 5, hpLoss: 3 });

      const r = play({ 1: wireAllRails });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(6);
      expect(r.ticks).toBeGreaterThanOrEqual(4);
      expect(r.ticks).toBeLessThanOrEqual(8);
      expect(r.final.enemy.hp).toBe(0);
      expect(r.final.player.hp).toBe(6);
      expect(r.playerSpills).toBe(0);
      expect(r.enemySpills).toBe(0);

      // Verify exact +1, +2, +3 streak progression across (1,3) → locked (1,2) → (1,1).
      const t1 = r.eventsByTick[1].find((e): e is TransformEvent => e.type === "transform" && e.side === "player");
      const t2 = r.eventsByTick[2].find((e): e is TransformEvent => e.type === "transform" && e.side === "player");
      const t3 = r.eventsByTick[3].find(
        (e): e is TransformEvent => e.type === "transform" && e.side === "player" && e.y === 1,
      );
      expect(t1).toMatchObject({ x: 1, y: 3, fromValue: 2, toValue: 3, momentumStreak: 1 });
      expect(t2).toMatchObject({ x: 1, y: 2, fromValue: 3, toValue: 5, momentumStreak: 2 });
      expect(t3).toMatchObject({ x: 1, y: 1, fromValue: 5, toValue: 8, momentumStreak: 3 });

      expect(r.playerShots).toEqual([
        { tick: 4, raw: 8, blocked: 5, hpLoss: 3 },
        { tick: 6, raw: 8, blocked: 5, hpLoss: 3 },
      ]);
    });

    it("waiting 1 turn before filling both runway slots still wins on tick 8 with 4/10 HP", () => {
      const r = play({ 2: wireAllRails });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(8);
      expect(r.final.player.hp).toBe(4);
      expect(r.playerShots).toEqual([
        { tick: 6, raw: 8, blocked: 5, hpLoss: 3 },
        { tick: 8, raw: 8, blocked: 5, hpLoss: 3 },
      ]);
    });

    it.each([
      { name: "PIPE at (1,3)", openIndex: 0 as const, expectedWinTick: 10, expectedHp: 2 },
      { name: "PIPE at (1,1)", openIndex: 1 as const, expectedWinTick: 8, expectedHp: 4 },
    ])(
      "mistake-and-recover ($name): watching the tick-4 bounce and swapping in the 2nd rail on Turn 5 still wins",
      ({ openIndex, expectedWinTick, expectedHp }) => {
        const initialSlots: [LaneSlot, LaneSlot] = ["momentum_straight", "momentum_straight"];
        initialSlots[openIndex] = "straight_pipe";
        const seamPos = OPEN_SLOTS[openIndex];

        const swapPipeForRail: Action = (s) => {
          const pipe = pieceAt(s, seamPos.x, seamPos.y);
          const cleared = must(removePiece(s, PIECE_DEFS, pipe.instanceId), "remove decoy pipe");
          return placeFromBin("momentum_straight", seamPos.x, seamPos.y, 0)(cleared);
        };

        const r = play({ 1: wireOpenSlots(initialSlots), 5: swapPipeForRail });
        expect(r.playerShots[0]).toMatchObject({ tick: 4, raw: 5, blocked: 5, hpLoss: 0 }); // tick-4 bounce observed
        expect(r.final.outcome).toBe("victory");
        expect(r.ticks).toBe(expectedWinTick);
        expect(r.final.player.hp).toBe(expectedHp);
      },
    );
  });

  describe("anti-cheese, Astra regressions, and losing lines", () => {
    it("passive play spills the primed orb and loses on tick 11 with Pace Car untouched", () => {
      const r = play();
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(11);
      expect(r.final.player.hp).toBe(0);
      expect(r.final.enemy.hp).toBe(ROLLING_START.enemyMaxHp);
      expect(r.enemyDamageTaken).toBe(0);

      const tick1Spill = r.eventsByTick[1].find((e) => e.type === "orb_spill" && e.side === "player");
      expect(tick1Spill).toMatchObject({ fromX: 1, fromY: 4, dir: "N", reason: "empty" });
    });

    it("Astra regression: 2-rail 180° reversal with decoy Pipe is doubly defeated (locked (1,2) + engine streak reset)", () => {
      // Belt 1 (level design): on ROLLING_START, the middle rail at (1,2) is locked so Astra's Turn-3
      // 180° reversal of (1,2) + (1,3) is rejected, and reversing only (1,3) cannot bounce the 5-orb.
      let turn3MidRotateRefused = false;
      const onRealLevel = play({
        1: wireOpenSlots(["momentum_straight", "straight_pipe"]),
        3: (s) => {
          const mid = pieceAt(s, MID_RAIL_POS.x, MID_RAIL_POS.y);
          expect(mid.cellStates[0].orb).toMatchObject({ value: 5, momentumStreak: 2 });
          const attempt = rotatePiece(s, PIECE_DEFS, mid.instanceId, 1);
          turn3MidRotateRefused = !attempt.ok;
          expect(attempt.ok).toBe(false);
          // Even if the player still rotates the unlocked (1,3) rail 180° on Turn 3...
          return rotateAtTo(1, 3, 2)(s);
        },
        4: (s) => rotateAtTo(1, 3, 0)(s),
      });
      expect(turn3MidRotateRefused).toBe(true);
      expect(onRealLevel.enemyDamageTaken).toBe(0);
      expect(onRealLevel.final.outcome).toBe("defeat");
      expect(onRealLevel.ticks).toBe(11);

      // Belt 2 (engine physics): even on a hypothetical unlocked-middle board replicating Astra's exact
      // exploit (unlocked Rails at (1,3) & (1,2) + Pipe at (1,1), rotating BOTH Rails 180° on turn 3
      // and back to 0 on turn 4), rotating a loaded tile strips momentumStreak on Step:
      // - Tick 3: (1,2) → (1,3) adds +1 (5 → 6, streak 1) instead of +3 (5 → 8, streak 3)
      // - Tick 4: (1,3) → (1,2) adds +1 (6 → 7, streak 1) instead of +4 (8 → 12, streak 4)
      // so the bounced orb peaks at 7 (2 HP) instead of 12 (7 HP one-shot)!
      const unlockedVariant: EncounterDefinition = {
        ...ROLLING_START,
        playerMaxMana: 3,
        playerStarterPieces: ROLLING_START.playerStarterPieces.filter((p) => p.instanceId !== "a2l01-mid-rail"),
        playerTrayDefIds: ["momentum_straight", "momentum_straight", "momentum_straight", "straight_pipe"],
      };
      const engineCheck = play(
        {
          1: (s) =>
            placeFromBin("straight_pipe", 1, 1, 0)(
              placeFromBin("momentum_straight", 1, 2, 0)(placeFromBin("momentum_straight", 1, 3, 0)(s)),
            ),
          3: (s) => rotateAtTo(1, 3, 2)(rotateAtTo(1, 2, 2)(s)),
          4: (s) => rotateAtTo(1, 3, 0)(rotateAtTo(1, 2, 0)(s)),
        },
        HORIZON,
        unlockedVariant,
      );
      const t3Transform = engineCheck.eventsByTick[3].find(
        (e): e is TransformEvent => e.type === "transform" && e.side === "player" && e.y === 3,
      );
      const t4Transform = engineCheck.eventsByTick[4].find(
        (e): e is TransformEvent => e.type === "transform" && e.side === "player" && e.y === 2,
      );
      // Both rotated rails are unsettled on turns 3 & 4 (+0 boost, streak reset), so orb stays 5 → 0 HP dealt!
      expect(t3Transform).toBeUndefined();
      expect(t4Transform).toBeUndefined();
      expect(engineCheck.playerShots[0]).toMatchObject({ tick: 6, raw: 5, blocked: 5, hpLoss: 0 });
      expect(engineCheck.final.outcome).toBe("defeat");
    });

    it("rotating EITHER unlocked outer rail while loaded (any non-north angle, any turn) spills and loses with 0 HP", () => {
      // Case A: [MOM at (1,3), PIPE at (1,1)] — (1,3) is loaded on Turn 2 (orb=3, streak 1).
      // Case B: [PIPE at (1,3), MOM at (1,1)] — (1,1) is loaded on Turn 4 (orb=5, streak 2).
      const scenarios = [
        {
          label: "loaded (1,3) rail with Pipe at (1,1)",
          slots: ["momentum_straight", "straight_pipe"] as const,
          loadedPos: { x: 1, y: 3 },
          loadedTurn: 2,
        },
        {
          label: "loaded (1,1) rail with Pipe at (1,3)",
          slots: ["straight_pipe", "momentum_straight"] as const,
          loadedPos: { x: 1, y: 1 },
          loadedTurn: 4,
        },
      ];

      for (const sc of scenarios) {
        for (const badRot of [1, 2, 3] as const) {
          // Rotate while loaded, then rotate back to north on the next turn.
          const r = play({
            1: wireOpenSlots(sc.slots),
            [sc.loadedTurn]: (s) => {
              expect(pieceAt(s, sc.loadedPos.x, sc.loadedPos.y).cellStates[0].orb).not.toBeNull();
              return rotateAtTo(sc.loadedPos.x, sc.loadedPos.y, badRot)(s);
            },
            [sc.loadedTurn + 1]: (s) => rotateAtTo(sc.loadedPos.x, sc.loadedPos.y, 0)(s),
          });
          expect(r.enemyDamageTaken, `${sc.label} r${badRot}`).toBe(0);
          expect(r.playerSpills, `${sc.label} r${badRot} must spill`).toBeGreaterThan(0);
          expect(r.final.outcome, `${sc.label} r${badRot}`).toBe("defeat");
        }
      }
    });

    it("flanking pylons block sideways rail-juggle placements at (0,1), (2,1), (0,3), and (2,3)", () => {
      const s = freshState();
      const railTrayId = s.tray.find((t) => t.defId === "momentum_straight")!.trayId;
      for (const cell of FLANK_PYLONS) {
        for (const rot of [0, 1, 2, 3] as const) {
          expect(canPlacePiece(s, PIECE_DEFS, railTrayId, cell.x, cell.y, rot).ok, `(${cell.x},${cell.y}) r${rot}`).toBe(
            false,
          );
          expect(placePiece(s, PIECE_DEFS, railTrayId, cell.x, cell.y, rot).ok, `(${cell.x},${cell.y}) r${rot}`).toBe(
            false,
          );
        }
      }
    });

    it.each([
      {
        label: "PIPE → MOM* → MOM (seam at y=3)",
        slots: ["straight_pipe", "momentum_straight"] as const,
        expectedRaw: 5,
      },
      {
        label: "MOM → MOM* → PIPE (seam at y=1)",
        slots: ["momentum_straight", "straight_pipe"] as const,
        expectedRaw: 5,
      },
    ])("decoy seam $label caps at $expectedRaw ≤ ⛨ 5, deals 0 HP, and loses on tick 11", ({ slots, expectedRaw }) => {
      const r = play({ 1: wireOpenSlots(slots) });
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(11);
      expect(r.enemyDamageTaken).toBe(0);
      expect(r.playerShots.length).toBeGreaterThanOrEqual(4);
      for (const shot of r.playerShots) {
        expect(shot.raw).toBe(expectedRaw);
        expect(shot.blocked).toBe(expectedRaw);
        expect(shot.hpLoss).toBe(0);
      }
    });

    it("delayed and staggered decoy-pipe placements ALWAYS bounce off ⛨ 5 and lose", () => {
      const seamConfigs: ReadonlyArray<readonly [LaneSlot, LaneSlot]> = [
        ["straight_pipe", "momentum_straight"],
        ["momentum_straight", "straight_pipe"],
      ];

      // Delay wiring both open slots to any turn 1..8.
      for (const slots of seamConfigs) {
        for (let startTurn = 1; startTurn <= 8; startTurn++) {
          const r = play({ [startTurn]: wireOpenSlots(slots) });
          expect(r.enemyDamageTaken, `${slots.join(",")} @ t${startTurn}`).toBe(0);
          expect(r.final.outcome, `${slots.join(",")} @ t${startTurn}`).toBe("defeat");
          for (const shot of r.playerShots) {
            expect(shot.tick % 2, "every reachable firing beat is even").toBe(0);
            expect(shot.tick).toBeGreaterThanOrEqual(4);
          }
        }
      }

      // Stagger placing the 2 open slots across every (t0, t1) in {1..5}^2 for both decoy positions.
      for (const slots of seamConfigs) {
        for (let t0 = 1; t0 <= 5; t0++) {
          for (let t1 = 1; t1 <= 5; t1++) {
            const actions: Record<number, Action> = {};
            const turnOrder = [t0, t1];
            for (let i = 0; i < 2; i++) {
              const turn = turnOrder[i];
              const prev = actions[turn];
              const step = placeFromBin(slots[i]!, OPEN_SLOTS[i].x, OPEN_SLOTS[i].y, 0);
              actions[turn] = prev ? (s) => step(prev(s)) : step;
            }
            const r = play(actions);
            expect(r.enemyDamageTaken, `${slots.join(",")} staggered [${t0},${t1}]`).toBe(0);
            expect(r.final.outcome, `${slots.join(",")} staggered [${t0},${t1}]`).toBe("defeat");
          }
        }
      }
    });

    it("rotating either open runway rail sideways or upside-down (rot 1, 2, 3) spills and loses", () => {
      for (let slot = 0; slot < 2; slot++) {
        for (const badRot of [1, 2, 3] as const) {
          const rots: [Rotation, Rotation] = [0, 0];
          rots[slot] = badRot;
          const r = play({
            1: wireOpenSlots(["momentum_straight", "momentum_straight"], rots),
          });
          expect(r.enemyDamageTaken, `slot ${slot} rot ${badRot}`).toBe(0);
          expect(r.playerSpills, `slot ${slot} rot ${badRot} must spill`).toBeGreaterThan(0);
          expect(r.final.outcome, `slot ${slot} rot ${badRot}`).toBe("defeat");
        }
      }
    });

    it("exhaustively confirms ONLY M-M*-M wins across all legal static runway assignments", () => {
      const options: readonly LaneSlot[] = [null, "momentum_straight", "straight_pipe"];
      let tested = 0;
      const winners: string[] = [];

      for (const s0 of options) {
        for (const s1 of options) {
          const slots: [LaneSlot, LaneSlot] = [s0, s1];
          const pipeCount = slots.filter((x) => x === "straight_pipe").length;
          if (pipeCount > 1) continue; // Bin only holds 1 Straight Pipe.

          tested++;
          const r = play({ 1: wireOpenSlots(slots) });
          const sym = (x: LaneSlot) => (x === "momentum_straight" ? "M" : x === "straight_pipe" ? "P" : ".");
          const key = `${sym(s0)}[M*]${sym(s1)}`;
          if (r.final.outcome === "victory") {
            winners.push(key);
            expect(r.ticks).toBe(6);
          } else {
            expect(r.final.outcome, `assignment ${key} must lose`).toBe("defeat");
            expect(r.enemyDamageTaken, `assignment ${key} must deal 0 HP`).toBe(0);
          }
        }
      }

      // 3^2 = 9 minus 1 illegal [PIPE, PIPE] = 8 legal assignments; strictly 1 ("M[M*]M") wins.
      expect(tested).toBe(8);
      expect(winners).toEqual(["M[M*]M"]);
    });

    it("placing rails in the open side-column tiles (x=0 or x=2) instead of the runway deals 0 damage and loses", () => {
      for (const sideX of [0, 2]) {
        const placeOffLane: Action = (s) =>
          placeFromBin("momentum_straight", sideX, 2, 0)(placeFromBin("momentum_straight", sideX, 4, 0)(s));
        const r = play({
          1: placeOffLane,
          2: placeFromBin("straight_pipe", sideX, 0, 0),
        });
        expect(r.enemyDamageTaken).toBe(0);
        expect(r.final.outcome).toBe("defeat");
      }
    });
  });
});
