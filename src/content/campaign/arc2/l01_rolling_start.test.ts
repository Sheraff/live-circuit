import { describe, expect, it } from "vitest";
import {
  canFlipPiece,
  canMovePiece,
  canRemovePiece,
  canRotatePiece,
  flipPiece,
  movePiece,
  placePiece,
  removePiece,
  rotatePiece,
} from "../../../engine/actions";
import { getFootprint, inBounds } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, PiecePlacementSpec, Rotation, TickEvent } from "../../../engine/types";
import { AUTOMATION_MODULE_IDS, ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "../../pieces";
import { ROLLING_START } from "./l01_rolling_start";

const HORIZON = 30;
const ATTACK_CORE = { x: 0, y: 0 } as const;
const GUARD_CORE = { x: 2, y: 3 } as const;

interface Placement {
  defId: string;
  x: number;
  y: number;
  rot: Rotation;
}

const at = (defId: string, x: number, y: number, rot: Rotation = 0): Placement => ({ defId, x, y, rot });
const Rail = (x: number, y: number, rot: Rotation = 1) => at("momentum_straight", x, y, rot);
const Pipe = (x: number, y: number, rot: Rotation = 1) => at("straight_pipe", x, y, rot);
const Cannon = (x: number, y: number, rot: Rotation = 1) => at("rail_cannon", x, y, rot);
const Clamp = (x: number, y: number, rot: Rotation = 0) => at("aegis_clamp", x, y, rot);

/** Literal Hint-3 winning build (5 cards, 7 mana across Turns 1–2). */
const HINT3_BUILD: Placement[] = [
  Clamp(2, 2, 0),
  Rail(1, 0, 1),
  Rail(2, 0, 1),
  Rail(3, 0, 1),
  Cannon(4, 0, 1),
];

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

function place(s: CombatState, p: Placement): CombatState {
  const item = s.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" left in Bin on turn ${s.turn}`);
  return must(placePiece(s, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, false), `place ${p.defId} at (${p.x},${p.y}) r${p.rot}`);
}

function pieceAt(s: CombatState, x: number, y: number) {
  const piece = s.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece at (${x},${y}) on turn ${s.turn}`);
  return piece;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  builtOnTurn: number;
  eventsByTick: TickEvent[][];
  playerShots: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  playerShields: Array<{ tick: number; value: number }>;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  rivalShield: number[];
  enemyDamageTaken: number;
  playerSpills: number;
  enemySpills: number;
  enemyClashes: number;
}

function play(
  build: Placement[] | Placement[][] = [],
  actions: Record<number, Action> = {},
  encounter: EncounterDefinition = ROLLING_START,
  horizon = HORIZON,
): RunLog {
  let state = freshState(encounter);
  const byTurn = Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    eventsByTick: [],
    playerShots: [],
    playerShields: [],
    rivalHits: [],
    rivalShield: [],
    enemyDamageTaken: 0,
    playerSpills: 0,
    enemySpills: 0,
    enemyClashes: 0,
  };
  while (state.outcome === "ongoing" && log.ticks < horizon) {
    if (byTurn) {
      const todo = byTurn[state.turn - 1];
      if (todo) {
        for (const p of todo) state = place(state, p);
        if (todo.length > 0) log.builtOnTurn = state.turn;
      }
    } else {
      for (let i = 0; i < queue.length; ) {
        if (state.player.mana >= PIECE_DEFS[queue[i].defId].cost) {
          state = place(state, queue.splice(i, 1)[0]);
          if (queue.length === 0) log.builtOnTurn = state.turn;
        } else {
          i++;
        }
      }
    }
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
      } else if (e.type === "shield") {
        if (e.side === "enemy") log.rivalShield[log.ticks] += e.value;
        else log.playerShields.push({ tick: log.ticks, value: e.value });
      } else if (e.type === "orb_spill") {
        if (e.side === "player") log.playerSpills++;
        else log.enemySpills++;
      } else if (e.type === "orb_clash" && e.side === "enemy") {
        log.enemyClashes++;
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

function assertBoardPlacementsLegal(specs: PiecePlacementSpec[], expectedOwner: "player" | "enemy"): void {
  const occupied = new Set<string>();
  const instanceIds = new Set<string>();
  const dims = { width: ROLLING_START.boardWidth, height: ROLLING_START.boardHeight };
  for (const spec of specs) {
    expect(instanceIds.has(spec.instanceId), `duplicate id ${spec.instanceId}`).toBe(false);
    instanceIds.add(spec.instanceId);
    const def = PIECE_DEFS[spec.defId];
    expect(def, `unknown piece "${spec.defId}"`).toBeDefined();
    if (expectedOwner === "player") expect(def.owner).not.toBe("enemy");
    else expect(def.owner).toBe("enemy");
    for (const cell of getFootprint(def, spec.x, spec.y, spec.rotation, Boolean(spec.flipped))) {
      expect(inBounds(dims, cell.x, cell.y), `out of bounds (${cell.x}, ${cell.y})`).toBe(true);
      const key = `${cell.x},${cell.y}`;
      expect(occupied.has(key), `overlapping cell (${cell.x}, ${cell.y})`).toBe(false);
      occupied.add(key);
    }
  }
}

/** Enumerates all straight-line static lanes from a core given remaining Bin inventory. */
function enumerateStraightLanes(
  coreX: number,
  coreY: number,
  dx: number,
  dy: number,
  rot: Rotation,
  inv: Record<string, number>,
  occupied: ReadonlySet<string>,
): Array<{ pieces: Placement[]; used: Set<string>; remaining: Record<string, number> }> {
  const results: Array<{ pieces: Placement[]; used: Set<string>; remaining: Record<string, number> }> = [
    { pieces: [], used: new Set(), remaining: { ...inv } },
  ];
  const walk = (x: number, y: number, pieces: Placement[], used: Set<string>, rem: Record<string, number>) => {
    if (x < 0 || y < 0 || x >= ROLLING_START.boardWidth || y >= ROLLING_START.boardHeight) return;
    const k = `${x},${y}`;
    if (occupied.has(k) || used.has(k)) return;
    for (const sink of ["rail_cannon", "aegis_clamp"] as const) {
      if (rem[sink] > 0) {
        const nextUsed = new Set(used);
        nextUsed.add(k);
        results.push({
          pieces: [...pieces, at(sink, x, y, rot)],
          used: nextUsed,
          remaining: { ...rem, [sink]: rem[sink] - 1 },
        });
      }
    }
    for (const transit of ["momentum_straight", "straight_pipe"] as const) {
      if (rem[transit] > 0) {
        const nextUsed = new Set(used);
        nextUsed.add(k);
        walk(
          x + dx,
          y + dy,
          [...pieces, at(transit, x, y, rot)],
          nextUsed,
          { ...rem, [transit]: rem[transit] - 1 },
        );
      }
    }
  };
  walk(coreX + dx, coreY + dy, [], new Set(), inv);
  return results;
}

describe("Arc 2 · Level 1 — Rolling Start", () => {
  describe("metadata, hint hygiene, legality, and honest hardware", () => {
    it("has the exact Arc 2 Level 1 intro metadata on a clean open 5×4 board (zero blocked cells)", () => {
      expect(ROLLING_START).toMatchObject({
        id: "arc2-01-rolling-start",
        name: "Rolling Start",
        subtitle: "Build the streak",
        difficulty: 2,
        arcId: "arc-2",
        levelIndex: 1,
        levelKind: "intro",
        boardWidth: 5,
        boardHeight: 4,
        playerMaxHp: 14,
        enemyMaxHp: 9,
        playerMaxMana: 4,
      });
      expect(ROLLING_START.playerBlockedCells ?? []).toEqual([]);
      expect(ROLLING_START.scriptedEvents).toEqual([]);
      assertBoardPlacementsLegal(ROLLING_START.playerStarterPieces, "player");
      assertBoardPlacementsLegal(ROLLING_START.enemyInitialPieces, "enemy");
    });

    it("ships 3 plain landmark-only hints with zero coords, compass directions, or Time Spine references", () => {
      const hints = ROLLING_START.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const text of [ROLLING_START.description, ...hints]) {
        expect(text.length).toBeGreaterThan(40);
        expect(text, text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text, text).not.toMatch(/\b(?:col(?:umn)?|row)\s*\d+\b/i);
        expect(text, text).not.toMatch(/\b(?:north|south|east|west)(?:ward)?\b/i);
        expect(text, text).not.toMatch(/time\s+spine/i);
      }
    });

    it("curates a lean 6-card Bin (3 Momentum Rails, 1 Straight Pipe decoy, 1 Rail Cannon, 1 Aegis Clamp)", () => {
      expect([...ROLLING_START.playerTrayDefIds].sort()).toEqual(
        ["momentum_straight", "momentum_straight", "momentum_straight", "straight_pipe", "rail_cannon", "aegis_clamp"].sort(),
      );
      const playerDefs = [
        ...ROLLING_START.playerStarterPieces.map((p) => p.defId),
        ...ROLLING_START.playerTrayDefIds,
      ];
      for (const banned of ["booster_coil", "heavy_core", "overclock_arm", "combiner", "momentum_elbow", ...AUTOMATION_MODULE_IDS]) {
        expect(playerDefs, banned).not.toContain(banned);
      }
      // Intended 5-card machine costs 7 mana → crisp 2-turn build at 4 mana/turn.
      const cost = HINT3_BUILD.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0);
      expect(cost).toBe(7);
    });

    it("locks both starter Pulse Cores cleanly", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(2);
      const atk = s.player.board.pieces.find((p) => p.instanceId === "a2l01-core-attack")!;
      const grd = s.player.board.pieces.find((p) => p.instanceId === "a2l01-core-guard")!;
      expect(atk).toMatchObject({ defId: "pulse_core", ...ATTACK_CORE, rotation: 1, locked: true });
      expect(grd).toMatchObject({ defId: "pulse_core", ...GUARD_CORE, rotation: 0, locked: true });

      for (const id of ["a2l01-core-attack", "a2l01-core-guard"]) {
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

      expect(enemyDefIds.filter((id) => id === "enemy_rail_spur")).toHaveLength(2);
      for (const spec of ROLLING_START.enemyInitialPieces) {
        expect(rivalIds.has(spec.defId), spec.defId).toBe(true);
        const def = PIECE_DEFS[spec.defId];
        expect(def.owner).toBe("enemy");
        const playerTwin = playerByName.get(def.name);
        expect(playerTwin, `no player twin for ${spec.defId}`).toBeDefined();
        expect(def.shortLabel).toBe(playerTwin!.shortLabel);
      }
    });
  });

  describe("Pace Car's twin Rail Spur barrier and boosted offense", () => {
    it("holds an unbroken ⛨ 5 on every tick from tick 3 while firing 4 dmg on odd ticks (zero spills, zero clashes)", () => {
      const r = play(HINT3_BUILD);
      expect(r.enemySpills).toBe(0);
      expect(r.enemyClashes).toBe(0);

      for (let t = 3; t <= r.ticks; t++) {
        expect(r.rivalShield[t], `tick ${t} shield`).toBe(5);
      }
      expect(r.rivalHits.map((h) => [h.tick, h.raw])).toEqual([
        [3, 4],
        [5, 4],
        [7, 4],
        [9, 4],
      ]);
    });
  });

  describe("intended winning line and recovery", () => {
    it("Hint-3 2-turn build accelerates 2 → 3 → 5 → 8, blocks 2 on every strike, and wins cleanly on tick 10 at 6/14 HP", () => {
      const r = play([
        [Clamp(2, 2, 0), Rail(1, 0, 1), Rail(2, 0, 1)],
        [Rail(3, 0, 1), Cannon(4, 0, 1)],
      ]);
      expect(r.builtOnTurn).toBe(2);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(10);
      expect(r.final.enemy.hp).toBe(0);
      expect(r.final.player.hp).toBe(6);
      expect(r.playerSpills).toBe(0);
      expect(r.enemySpills).toBe(0);

      // Exact +1, +2, +3 streak along the front runway (ticks 3, 4, 5).
      const t3 = r.eventsByTick[3].find((e): e is TransformEvent => e.type === "transform" && e.side === "player");
      const t4 = r.eventsByTick[4].find((e): e is TransformEvent => e.type === "transform" && e.side === "player");
      const t5 = r.eventsByTick[5].find(
        (e): e is TransformEvent => e.type === "transform" && e.side === "player" && e.x === 3,
      );
      expect(t3).toMatchObject({ x: 1, y: 0, fromValue: 2, toValue: 3, momentumStreak: 1 });
      expect(t4).toMatchObject({ x: 2, y: 0, fromValue: 3, toValue: 5, momentumStreak: 2 });
      expect(t5).toMatchObject({ x: 3, y: 0, fromValue: 5, toValue: 8, momentumStreak: 3 });

      expect(r.playerShots).toEqual([
        { tick: 6, raw: 8, blocked: 5, hpLoss: 3 },
        { tick: 8, raw: 8, blocked: 5, hpLoss: 3 },
        { tick: 10, raw: 8, blocked: 5, hpLoss: 3 },
      ]);
      expect(r.playerShields).toEqual([
        { tick: 3, value: 2 },
        { tick: 5, value: 2 },
        { tick: 7, value: 2 },
        { tick: 9, value: 2 },
      ]);
    });

    it("attack-first build order (3× Rail Turn 1; Cannon + Clamp Turn 2) wins identically on tick 10 at 6/14 HP", () => {
      const r = play([
        [Rail(1, 0, 1), Rail(2, 0, 1), Rail(3, 0, 1)],
        [Cannon(4, 0, 1), Clamp(2, 2, 0)],
      ]);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(10);
      expect(r.final.player.hp).toBe(6);
    });

    it.each([
      { label: "Straight Pipe in slot 1 (x=1)", pipeX: 1, expectedWinTick: 14, expectedHp: 2 },
      { label: "Straight Pipe in slot 2 (x=2)", pipeX: 2, expectedWinTick: 14, expectedHp: 2 },
      { label: "Straight Pipe in slot 3 (x=3)", pipeX: 3, expectedWinTick: 12, expectedHp: 4 },
    ])(
      "mistake-and-recover ($label): watching the tick-6 bounce and swapping in the 3rd rail on Turn 7 still wins",
      ({ pipeX, expectedWinTick, expectedHp }) => {
        const initial: Placement[][] = [
          [Clamp(2, 2, 0), pipeX === 1 ? Pipe(1, 0, 1) : Rail(1, 0, 1), pipeX === 2 ? Pipe(2, 0, 1) : Rail(2, 0, 1)],
          [pipeX === 3 ? Pipe(3, 0, 1) : Rail(3, 0, 1), Cannon(4, 0, 1)],
        ];
        const swapPipeForRail: Action = (s) => {
          const pipe = pieceAt(s, pipeX, 0);
          const cleared = must(removePiece(s, PIECE_DEFS, pipe.instanceId), "remove decoy pipe");
          return place(cleared, Rail(pipeX, 0, 1));
        };
        const r = play(initial, { 7: swapPipeForRail });
        expect(r.playerShots[0]).toMatchObject({ tick: 6, hpLoss: 0 });
        expect(r.final.outcome).toBe("victory");
        expect(r.ticks).toBe(expectedWinTick);
        expect(r.final.player.hp).toBe(expectedHp);
      },
    );
  });

  describe("losing lines, D18 Bin-dump, and strict single-card deletions", () => {
    it("passive play spills both cores and loses on tick 9 with Pace Car untouched", () => {
      const r = play([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
      expect(r.final.enemy.hp).toBe(ROLLING_START.enemyMaxHp);
      expect(r.enemyDamageTaken).toBe(0);
    });

    it.each([
      { label: "PIPE → MOM → MOM (seam 1)", slots: [Pipe(1, 0, 1), Rail(2, 0, 1), Rail(3, 0, 1)], expectedRaw: 5 },
      { label: "MOM → PIPE → MOM (seam 2)", slots: [Rail(1, 0, 1), Pipe(2, 0, 1), Rail(3, 0, 1)], expectedRaw: 4 },
      { label: "MOM → MOM → PIPE (seam 3)", slots: [Rail(1, 0, 1), Rail(2, 0, 1), Pipe(3, 0, 1)], expectedRaw: 5 },
    ])("plain-pipe seam ($label) caps at $expectedRaw ≤ ⛨ 5, deals 0 HP, and loses", ({ slots, expectedRaw }) => {
      const r = play([Clamp(2, 2, 0), ...slots, Cannon(4, 0, 1)]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.enemyDamageTaken).toBe(0);
      expect(r.playerShots.length).toBeGreaterThanOrEqual(4);
      for (const shot of r.playerShots) {
        expect(shot.raw).toBe(expectedRaw);
        expect(shot.hpLoss).toBe(0);
      }
    });

    it("D18 Bin-dump A (stretching the defense lane with Straight Pipe): shifts ⛨ 2 onto even ticks, misses every strike → Defeat on tick 9", () => {
      const r = play([
        [Pipe(2, 2, 0), Clamp(2, 1, 0), Rail(1, 0, 1)],
        [Rail(2, 0, 1), Rail(3, 0, 1), Cannon(4, 0, 1)],
      ]);
      expect(r.playerShields.every((s) => s.tick % 2 === 0)).toBe(true);
      expect(r.rivalHits.every((h) => h.blocked === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
      expect(r.final.enemy.hp).toBe(3);
    });

    it("D18 Bin-dump B (Straight Pipe in the attack runway + 3rd Rail in the defense lane): bounces off ⛨ 5 AND shields off-beat → Defeat on tick 9", () => {
      const r = play([
        [Rail(2, 2, 0), Clamp(2, 1, 0), Pipe(1, 0, 1)],
        [Rail(2, 0, 1), Rail(3, 0, 1), Cannon(4, 0, 1)],
      ]);
      expect(r.enemyDamageTaken).toBe(0);
      expect(r.playerShields.every((s) => s.tick % 2 === 0)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
    });

    it("D18 Bin-dump C (swapping roles: 2 Rails + Pipe on vertical lane, Cannon on vertical + Clamp on horizontal) loses on tick 9", () => {
      const r = play([
        [Rail(2, 2, 0), Rail(2, 1, 0), Cannon(2, 0, 0)],
        [Pipe(1, 0, 1), Clamp(3, 0, 1), Rail(4, 0, 1)],
      ]);
      expect(r.enemyDamageTaken).toBe(0);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
    });

    it.each(["momentum_straight", "rail_cannon", "aegis_clamp"] as const)(
      "STRICT SINGLE-CARD DELETION: removing one %s from the Bin loses AND no static connected build from the remaining Bin can win",
      (removedCard) => {
        const baseInv: Record<string, number> = {
          momentum_straight: 3,
          straight_pipe: 1,
          rail_cannon: 1,
          aegis_clamp: 1,
        };
        baseInv[removedCard] -= 1;

        // Direct deletion from Hint-3 rig loses.
        let removedOne = false;
        const reducedHint3 = HINT3_BUILD.filter((p) => {
          if (!removedOne && p.defId === removedCard) {
            removedOne = true;
            return false;
          }
          return true;
        });
        expect(play(reducedHint3).final.outcome, `direct deletion of ${removedCard}`).toBe("defeat");

        // Exhaustive check across ALL legal static two-lane builds from the reduced Bin.
        const locked = new Set([`${ATTACK_CORE.x},${ATTACK_CORE.y}`, `${GUARD_CORE.x},${GUARD_CORE.y}`]);
        const atkLanes = enumerateStraightLanes(ATTACK_CORE.x, ATTACK_CORE.y, 1, 0, 1, baseInv, locked);
        let tested = 0;
        for (const atk of atkLanes) {
          const blocked = new Set([...locked, ...atk.used]);
          const grdLanes = enumerateStraightLanes(GUARD_CORE.x, GUARD_CORE.y, 0, -1, 0, atk.remaining, blocked);
          for (const grd of grdLanes) {
            const build = [...grd.pieces, ...atk.pieces];
            if (build.length === 0) continue;
            tested++;
            const res = play(build);
            expect(res.final.outcome, `unexpected win without ${removedCard}: ${JSON.stringify(build)}`).not.toBe("victory");
          }
        }
        expect(tested).toBeGreaterThan(10);
      },
    );
  });
});
