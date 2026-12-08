import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L07_STANDING_WAVE } from "./l07_standing_wave";

const HORIZON = 60;

interface Placement {
  defId: string;
  x: number;
  y: number;
  rot?: Rotation;
  flip?: boolean;
}

const at = (defId: string, x: number, y: number, rot: Rotation = 0, flip = false): Placement => ({
  defId,
  x,
  y,
  rot,
  ...(flip ? { flip } : {}),
});

type ProduceEvent = Extract<TickEvent, { type: "produce" }>;
type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type SplitEvent = Extract<TickEvent, { type: "split" }>;
type TransformEvent = Extract<TickEvent, { type: "transform" }>;
type SuppressedEvent = Extract<TickEvent, { type: "reactive_suppressed" }>;
type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;

interface RunLog {
  final: CombatState;
  ticks: number;
  playerHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number; x: number; y: number }>;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  playerShieldsByTick: Map<number, number>;
  rivalShieldsByTick: Map<number, number>;
  overflowProduces: Array<{ tick: number; value: number; x: number; y: number }>;
  reactiveSuppressed: Array<{ tick: number; value: number; trigger: string; x: number; y: number }>;
  armorStops: Array<{ tick: number; targetX: number; targetY: number }>;
  rivalCryoTicks: number[];
  playerSplits: Array<{ tick: number; inputValue: number; primaryValue: number; secondaryValue: number }>;
  playerBoosts: Array<{ tick: number; x: number; y: number; fromValue: number; toValue: number }>;
  playerClashes: Array<{ tick: number; x: number; y: number }>;
  rivalClashes: Array<{ tick: number; x: number; y: number }>;
  rivalSpills: Array<{ tick: number; fromX: number; fromY: number; value: number }>;
}

function freshState(enc: EncounterDefinition = ARC4_L07_STANDING_WAVE): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot ?? 0, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function play(
  build: Placement[] | Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = ARC4_L07_STANDING_WAVE,
): RunLog {
  let state = freshState(enc);
  const byTurn = Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];

  const log: RunLog = {
    final: state,
    ticks: 0,
    playerHits: [],
    rivalHits: [],
    playerShieldsByTick: new Map(),
    rivalShieldsByTick: new Map(),
    overflowProduces: [],
    reactiveSuppressed: [],
    armorStops: [],
    rivalCryoTicks: [],
    playerSplits: [],
    playerBoosts: [],
    playerClashes: [],
    rivalClashes: [],
    rivalSpills: [],
  };

  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    if (byTurn) {
      const todo = byTurn[state.turn - 1];
      if (todo) {
        for (const p of todo) state = place(state, p);
      }
    } else {
      for (let i = 0; i < queue.length; ) {
        if (state.player.mana >= PIECE_DEFS[queue[i].defId].cost) {
          state = place(state, queue.splice(i, 1)[0]);
        } else {
          i++;
        }
      }
    }

    const act = actions[state.turn];
    if (act) state = act(state);

    const res = stepTick(state, PIECE_DEFS, enc);
    const tick = ++log.ticks;
    let sawEnemyCryo = false;

    for (const e of res.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        if (d.sourceSide === "player") {
          log.playerHits.push({ tick, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss, x: d.x, y: d.y });
        } else {
          log.rivalHits.push({ tick, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss });
        }
      } else if (e.type === "shield") {
        (e.side === "player" ? log.playerShieldsByTick : log.rivalShieldsByTick).set(tick, e.totalShield);
      } else if (e.type === "produce" && e.side === "player" && (e as ProduceEvent).source === "overflow") {
        const p = e as ProduceEvent;
        log.overflowProduces.push({ tick, value: p.value, x: p.x, y: p.y });
      } else if (e.type === "reactive_suppressed" && e.side === "player") {
        const sup = e as SuppressedEvent;
        log.reactiveSuppressed.push({
          tick,
          value: sup.suppressedValue,
          trigger: sup.trigger,
          x: sup.x,
          y: sup.y,
        });
      } else if (e.type === "slow_hit" && e.sourceSide === "enemy") {
        sawEnemyCryo = true;
        const sh = e as SlowHitEvent;
        if (sh.stoppedByArmor) {
          log.armorStops.push({ tick, targetX: sh.targetX, targetY: sh.targetY });
        }
      } else if (e.type === "slow_miss" && e.sourceSide === "enemy") {
        sawEnemyCryo = true;
      } else if (e.type === "split" && e.side === "player") {
        const s = e as SplitEvent;
        log.playerSplits.push({
          tick,
          inputValue: s.inputValue,
          primaryValue: s.primaryValue,
          secondaryValue: s.secondaryValue,
        });
      } else if (e.type === "transform" && e.side === "player") {
        const t = e as TransformEvent;
        log.playerBoosts.push({ tick, x: t.x, y: t.y, fromValue: t.fromValue, toValue: t.toValue });
      } else if (e.type === "orb_clash") {
        (e.side === "player" ? log.playerClashes : log.rivalClashes).push({ tick, x: e.x, y: e.y });
      } else if (e.type === "orb_spill" && e.side === "enemy") {
        log.rivalSpills.push({ tick, fromX: e.fromX, fromY: e.fromY, value: e.value });
      }
    }
    if (sawEnemyCryo) log.rivalCryoTicks.push(tick);

    state = res.nextState;
  }

  log.final = state;
  return log;
}

/** Literal Hint-3 Growing Standing Wall + Combined Finisher (Armored Center col 2). */
const HINT3_GROWING_WALL_ARMORED: Placement[][] = [
  [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
  [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
  [at("aegis_clamp", 0, 2), at("booster_coil", 2, 2)],
  [at("aegis_clamp", 2, 1)],
];

/** Safe-column sibling of Hint-3 (dodges Cryo col 2 without Armor Block). */
const GROWING_WALL_SAFE_WIN: Placement[][] = [
  [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
  [at("aegis_clamp", 0, 2), at("booster_coil", 1, 2)],
  [at("overflow_core", 1, 3)],
  [at("aegis_clamp", 1, 1)],
];

/** Celebrated Win 2: `Overflow → Splitter → Clamp + Cannon` ("insurance that pays out", NO Booster Coil). */
const SPLITTER_PAYOUT_WIN: Placement[][] = [
  [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
  [at("armor_block", 2, 0), at("overflow_core", 1, 2)],
  [at("aegis_clamp", 0, 2), at("splitter_wedge", 1, 1)],
  [at("aegis_clamp", 0, 1, 3), at("rail_cannon", 2, 1, 1)],
];

/** Celebrated Win 3: Pure Standing Wave (`Overflow → Clamp` + boosted Heavy seed + Combined Finisher, NO Splitter). */
const PURE_STANDING_WAVE_ARMORED: Placement[][] = [
  [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
  [at("booster_coil", 0, 2), at("aegis_clamp", 0, 1)],
  [at("aegis_clamp", 2, 2), at("combiner", 3, 2)],
  [at("rail_cannon", 3, 1)],
];

const PURE_STANDING_WAVE_SAFE: Placement[][] = [
  [at("overflow_core", 1, 3)],
  [at("booster_coil", 0, 2), at("aegis_clamp", 0, 1)],
  [at("aegis_clamp", 1, 2), at("combiner", 3, 2)],
  [at("rail_cannon", 3, 1)],
];

describe("Arc 4 · Level 7 — Standing Wave (Veteran Rev. 4)", () => {
  describe("1. Structural, 100% honest rivalTwin hardware (NO enemy_overflow_core spoiler) & landmark hints", () => {
    it("exports required metadata, lean S+ 5×4 board, lean 9-card Bin, and legal initial placement", () => {
      expect(ARC4_L07_STANDING_WAVE.id).toBe("arc4-07-standing-wave");
      expect(ARC4_L07_STANDING_WAVE.name).toBe("Standing Wave");
      expect(ARC4_L07_STANDING_WAVE.subtitle).toBe("Shield that waits");
      expect(ARC4_L07_STANDING_WAVE.difficulty).toBe(2);
      expect(ARC4_L07_STANDING_WAVE.arcId).toBe("arc-4");
      expect(ARC4_L07_STANDING_WAVE.levelIndex).toBe(7);
      expect(ARC4_L07_STANDING_WAVE.levelKind).toBe("intro");
      expect(ARC4_L07_STANDING_WAVE.boardWidth).toBe(5);
      expect(ARC4_L07_STANDING_WAVE.boardHeight).toBe(4);

      const state = freshState();
      expect(state.player.board.pieces).toHaveLength(ARC4_L07_STANDING_WAVE.playerStarterPieces.length);
      expect(state.enemy.board.pieces).toHaveLength(ARC4_L07_STANDING_WAVE.enemyInitialPieces.length);
      expect(state.tray.map((t) => t.defId)).toEqual(ARC4_L07_STANDING_WAVE.playerTrayDefIds);
      expect(ARC4_L07_STANDING_WAVE.playerTrayDefIds).toHaveLength(9);
      expect(ARC4_L07_STANDING_WAVE.playerTrayDefIds).toContain("overflow_core");
      expect(ARC4_L07_STANDING_WAVE.playerTrayDefIds).toContain("aegis_clamp");
      expect(ARC4_L07_STANDING_WAVE.playerTrayDefIds).toContain("rail_cannon");
      expect(ARC4_L07_STANDING_WAVE.playerTrayDefIds).toContain("combiner");
      expect(ARC4_L07_STANDING_WAVE.playerTrayDefIds).toContain("booster_coil");
      expect(ARC4_L07_STANDING_WAVE.playerTrayDefIds).toContain("splitter_wedge");
      expect(ARC4_L07_STANDING_WAVE.playerTrayDefIds).toContain("armor_block");
    });

    it("uses 100% honest rivalTwin hardware ONLY (NO enemy_overflow_core spoiler, NO non-twins)", () => {
      const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const enemyDefIds = ARC4_L07_STANDING_WAVE.enemyInitialPieces.map((p) => p.defId);

      expect(enemyDefIds).toContain("enemy_cryo");
      expect(enemyDefIds).toContain("enemy_barrier");
      expect(enemyDefIds).not.toContain("enemy_overflow_core");
      expect(enemyDefIds).not.toContain("enemy_retaliation_core");
      expect(enemyDefIds).not.toContain("enemy_siphon");
      expect(enemyDefIds).not.toContain("enemy_reflector");
      expect(enemyDefIds).not.toContain("enemy_hijack_cannon");
      expect(enemyDefIds).not.toContain("enemy_lightning_rod");

      const forbiddenNonTwins = new Set([
        "enemy_boost_cryo",
        "enemy_core_doubler",
        "enemy_slow_emitter",
        "enemy_accumulator",
      ]);

      for (const defId of enemyDefIds) {
        expect(honestTwins.has(defId), `Rival piece "${defId}" must be an honest twin in PLAYER_TO_ENEMY_TWIN`).toBe(
          true,
        );
        expect(forbiddenNonTwins.has(defId), `Hailstorm must not use rival-only piece "${defId}"`).toBe(false);
      }
    });

    it("provides 3 crisp plain landmark-based hints with ZERO (x, y) coordinates, compass words, or Time Spine references", () => {
      const hints = ARC4_L07_STANDING_WAVE.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const hint of hints) {
        expect(hint.length).toBeLessThanOrEqual(650);
      }
      for (const text of [...hints, ARC4_L07_STANDING_WAVE.description]) {
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\b/);
        expect(text).not.toMatch(/\b(spine|timeline|forecast)\b/i);
      }
    });

    it("Hailstorm runs cleanly (0 clashes, 0 spills) with continuous Shield Wall, col-2 Cryo on 3,6,9,12…, and off-beat strikes", () => {
      const run = play([]);
      expect(run.rivalClashes).toEqual([]);
      expect(run.rivalSpills).toEqual([]);
      expect(run.rivalCryoTicks).toEqual([3, 6, 9, 12]);

      // Continuous Shield Wall from tick 2 onward (⛨ 2 even, ⛨ 4 odd).
      for (let tick = 2; tick <= run.ticks; tick++) {
        const shield = run.rivalShieldsByTick.get(tick) ?? 0;
        expect(shield, `Hailstorm Shield Wall on tick ${tick}`).toBeGreaterThanOrEqual(2);
      }
      expect(run.rivalShieldsByTick.get(2)).toBe(2);
      expect(run.rivalShieldsByTick.get(3)).toBe(4);
      expect(run.rivalShieldsByTick.get(7)).toBe(4);

      // Staggered strikes across both even and odd beats, leaving quiet gaps on ticks 4, 5, 6, 10
      // and landing the heaviest strikes on t ≡ 0 (mod 3) (ticks 9, 12, 15…) off Heavy→Clamp & Heavy→Booster→Clamp beats.
      expect(run.rivalHits.map((h) => ({ tick: h.tick, raw: h.raw }))).toEqual([
        { tick: 3, raw: 2 },
        { tick: 7, raw: 2 },
        { tick: 8, raw: 2 },
        { tick: 9, raw: 4 },
        { tick: 11, raw: 2 },
        { tick: 12, raw: 2 },
        { tick: 12, raw: 4 },
      ]);
      expect(run.rivalHits.some((h) => h.tick === 4 || h.tick === 5 || h.tick === 6 || h.tick === 10)).toBe(false);
      expect(run.rivalHits.some((h) => h.tick % 2 === 0)).toBe(true);
      expect(run.rivalHits.some((h) => h.tick % 2 === 1)).toBe(true);
    });
  });

  describe("2. Passive, naive clamps, NO-OVERFLOW skips, pure races, defense-only, unseeded loop, Cryo suppression & dumps all LOSE", () => {
    it("passive play loses cleanly on tick 12 with Hailstorm untouched", () => {
      const run = play([]);
      expect(run.final.outcome).toBe("defeat");
      expect(run.ticks).toBe(12);
      expect(run.final.player.hp).toBe(0);
      expect(run.final.enemy.hp).toBe(ARC4_L07_STANDING_WAVE.enemyMaxHp);
      expect(run.overflowProduces).toEqual([]);
    });

    it("plain cadence clamps without Overflow Core (odd, even, boosted odd, Heavy-only) all miss staggered beats and lose", () => {
      const oddClamp = play([[at("aegis_clamp", 3, 2)]]);
      expect(oddClamp.final.outcome).toBe("defeat");
      expect(oddClamp.final.enemy.hp).toBe(ARC4_L07_STANDING_WAVE.enemyMaxHp);

      const evenClamp = play([[at("combiner", 3, 2), at("aegis_clamp", 3, 1)]]);
      expect(evenClamp.final.outcome).toBe("defeat");
      expect(evenClamp.final.enemy.hp).toBe(ARC4_L07_STANDING_WAVE.enemyMaxHp);

      const boostedOddClamp = play([
        [at("combiner", 3, 2), at("booster_coil", 3, 1)],
        [at("aegis_clamp", 3, 0)],
      ]);
      expect(boostedOddClamp.final.outcome).toBe("defeat");
      expect(boostedOddClamp.final.enemy.hp).toBe(ARC4_L07_STANDING_WAVE.enemyMaxHp);

      const heavyOnlyClamp = play([[at("aegis_clamp", 0, 2)]]);
      expect(heavyOnlyClamp.final.outcome).toBe("defeat");
      expect(heavyOnlyClamp.final.enemy.hp).toBe(ARC4_L07_STANDING_WAVE.enemyMaxHp);
      // Heavy → Clamp raises ⛨ 3 on quiet ticks 4 and 10, wasted without Overflow Core.
      expect(heavyOnlyClamp.playerShieldsByTick.get(4)).toBe(3);
      expect(heavyOnlyClamp.playerShieldsByTick.get(10)).toBe(3);
      expect(heavyOnlyClamp.overflowProduces).toEqual([]);
    });

    it("Astra regression: NO-OVERFLOW Heavy→Booster→Clamp + Combiner→Cannon AND Heavy→Booster→Cannon + Combiner→Cannon both LOSE cleanly", () => {
      // Astra Skip 1: T0 Booster(0,2) + Clamp(0,1), T1 Combiner(3,2) + Cannon(3,1) — ZERO Overflow Core!
      const noOverflowBoosterClamp = play([
        [at("booster_coil", 0, 2), at("aegis_clamp", 0, 1)],
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
      ]);
      expect(noOverflowBoosterClamp.final.outcome).toBe("defeat");
      expect(noOverflowBoosterClamp.final.player.hp).toBe(0);
      expect(noOverflowBoosterClamp.final.enemy.hp).toBeGreaterThan(0);
      expect(noOverflowBoosterClamp.overflowProduces).toEqual([]);

      // Astra Skip 2: T0 Booster(0,2) + Cannon(0,1), T1 Combiner(3,2) + Cannon(3,1) — ZERO Overflow Core!
      const noOverflowBoosterCannon = play([
        [at("booster_coil", 0, 2), at("rail_cannon", 0, 1)],
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
      ]);
      expect(noOverflowBoosterCannon.final.outcome).toBe("defeat");
      expect(noOverflowBoosterCannon.ticks).toBe(12);
      expect(noOverflowBoosterCannon.final.player.hp).toBe(0);
      expect(noOverflowBoosterCannon.final.enemy.hp).toBeGreaterThan(0);
      expect(noOverflowBoosterCannon.overflowProduces).toEqual([]);

      // Sneaky no-Overflow sibling: Heavy → Booster → Splitter → Clamp + Cannon alongside Combiner → Cannon.
      const noOverflowBoosterSplitter = play([
        [at("booster_coil", 0, 2), at("splitter_wedge", 0, 1)],
        [at("aegis_clamp", 1, 1, 1), at("rail_cannon", 0, 0)],
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
      ]);
      expect(noOverflowBoosterSplitter.final.outcome).toBe("defeat");
      expect(noOverflowBoosterSplitter.final.enemy.hp).toBeGreaterThan(0);
      expect(noOverflowBoosterSplitter.overflowProduces).toEqual([]);

      // Sneaky no-Overflow swap: Heavy → Booster → Cannon swapped to Clamp on Turn 9 still loses cleanly!
      const swapBoosterCanToClamp = play(
        [
          [at("booster_coil", 0, 2), at("rail_cannon", 0, 1)],
          [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        ],
        {
          9: (s) => {
            const can = s.player.board.pieces.find((p) => p.x === 0 && p.y === 1)!;
            const removed = removePiece(s, PIECE_DEFS, can.instanceId);
            expect(removed.ok).toBe(true);
            return place(removed.state, at("aegis_clamp", 0, 1));
          },
        },
      );
      expect(swapBoosterCanToClamp.final.outcome).toBe("defeat");
      expect(swapBoosterCanToClamp.final.enemy.hp).toBeGreaterThan(0);
    });

    it("pure races and spare-Cannon / seed-clamp swaps without Overflow Core all lose", () => {
      // Max 2-cannon pure race: Combiner → Booster → Cannon + Heavy → Cannon
      const pureRace = play([
        [at("combiner", 3, 2), at("booster_coil", 3, 1)],
        [at("rail_cannon", 3, 0), at("rail_cannon", 0, 2)],
      ]);
      expect(pureRace.final.outcome).toBe("defeat");
      expect(pureRace.ticks).toBe(12);
      expect(pureRace.final.enemy.hp).toBeGreaterThan(0);

      // T10 Booster-removal / Cannon-move swap skip still loses on tick 12.
      const swapT10 = play(
        [
          [at("combiner", 3, 2), at("booster_coil", 3, 1)],
          [at("rail_cannon", 3, 0), at("rail_cannon", 0, 2)],
        ],
        {
          10: (s) => {
            const booster = s.player.board.pieces.find((p) => p.defId === "booster_coil")!;
            const r1 = removePiece(s, PIECE_DEFS, booster.instanceId);
            expect(r1.ok).toBe(true);
            const cannon = r1.state.player.board.pieces.find((p) => p.x === 3 && p.y === 0)!;
            const moved = movePiece(r1.state, PIECE_DEFS, cannon.instanceId, 3, 1, 0);
            expect(moved.ok).toBe(true);
            return moved.state;
          },
        },
      );
      expect(swapT10.final.outcome).toBe("defeat");
      expect(swapT10.ticks).toBe(12);
      expect(swapT10.final.enemy.hp).toBeGreaterThan(0);

      // Seed-clamp through t7 then swap Heavy's clamp for spare Cannon on T8 still loses without Overflow Core.
      const seedThenSwapT8 = play(
        [
          [at("combiner", 3, 2), at("booster_coil", 3, 1)],
          [at("rail_cannon", 3, 0), at("aegis_clamp", 0, 2)],
        ],
        {
          8: (s) => {
            const clamp = s.player.board.pieces.find((p) => p.defId === "aegis_clamp")!;
            const removed = removePiece(s, PIECE_DEFS, clamp.instanceId);
            expect(removed.ok).toBe(true);
            return place(removed.state, at("rail_cannon", 0, 2));
          },
        },
      );
      expect(seedThenSwapT8.final.outcome).toBe("defeat");
      expect(seedThenSwapT8.final.enemy.hp).toBeGreaterThan(0);
    });

    it("defense-only Standing Waves (no finisher) and weak raw Pulse → Cannon finisher (soaked by Wall) all lose", () => {
      const defOnlyPure = play([
        [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 2, 2)],
      ]);
      expect(defOnlyPure.final.outcome).toBe("defeat");
      expect(defOnlyPure.ticks).toBe(21);
      expect(defOnlyPure.final.enemy.hp).toBe(ARC4_L07_STANDING_WAVE.enemyMaxHp);
      expect(defOnlyPure.playerHits).toEqual([]);

      const defOnlyGrowing = play([
        [at("aegis_clamp", 0, 2), at("booster_coil", 1, 2)],
        [at("overflow_core", 1, 3)],
        [at("aegis_clamp", 1, 1)],
      ]);
      expect(defOnlyGrowing.final.outcome).toBe("defeat");
      expect(defOnlyGrowing.ticks).toBe(51);
      expect(defOnlyGrowing.final.enemy.hp).toBe(ARC4_L07_STANDING_WAVE.enemyMaxHp);
      expect(defOnlyGrowing.playerHits).toEqual([]);

      // Weak raw Pulse → Cannon (2 dmg on odd ticks) is 100% soaked by Hailstorm's ⛨ 4 Odd Wall!
      const rawFinisher = play([
        [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 2, 2)],
        [at("rail_cannon", 3, 2)],
      ]);
      expect(rawFinisher.final.outcome).toBe("defeat");
      expect(rawFinisher.final.enemy.hp).toBe(ARC4_L07_STANDING_WAVE.enemyMaxHp);
      expect(rawFinisher.playerHits.length).toBeGreaterThanOrEqual(5);
      expect(rawFinisher.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
    });

    it("unseeded Overflow loop never emits a single orb and loses cleanly", () => {
      const unseeded = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
        [at("booster_coil", 2, 2), at("aegis_clamp", 2, 1)],
      ]);
      expect(unseeded.final.outcome).toBe("defeat");
      expect(unseeded.overflowProduces).toEqual([]);
      expect(unseeded.playerShieldsByTick.size).toBe(0);
    });

    it("placing an unarmored empty-core loop (repeating or single-seed) in Cryo col 2 triggers reactive_suppressed and loses", () => {
      // Repeating-seed build in unarmored Cryo col 2: empty Overflow Core is frozen on EVERY seed tick (4, 7, 10, 13)!
      const unarmoredCenter = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("overflow_core", 2, 3)],
        [at("aegis_clamp", 0, 2), at("booster_coil", 2, 2)],
        [at("aegis_clamp", 2, 1)],
      ]);
      expect(unarmoredCenter.final.outcome).toBe("defeat");
      expect(unarmoredCenter.overflowProduces).toEqual([]);
      expect(unarmoredCenter.reactiveSuppressed).toEqual([
        { tick: 4, value: 3, trigger: "unused_shield", x: 2, y: 3 },
        { tick: 7, value: 1, trigger: "unused_shield", x: 2, y: 3 },
        { tick: 10, value: 3, trigger: "unused_shield", x: 2, y: 3 },
        { tick: 13, value: 3, trigger: "unused_shield", x: 2, y: 3 },
      ]);

      // Single-seed wave in unarmored Cryo col 2 (seed clamp removed on T5 after tick 4): tick 4 suppressed → dead forever!
      const singleSeedCryo = play(
        [
          [at("aegis_clamp", 0, 2), at("aegis_clamp", 2, 2)],
          [at("overflow_core", 2, 3)],
          [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        ],
        {
          5: (s) => {
            const seed = s.player.board.pieces.find((p) => p.x === 0 && p.y === 2)!;
            const removed = removePiece(s, PIECE_DEFS, seed.instanceId);
            expect(removed.ok).toBe(true);
            return removed.state;
          },
        },
      );
      expect(singleSeedCryo.final.outcome).toBe("defeat");
      expect(singleSeedCryo.overflowProduces).toEqual([]);
      expect(singleSeedCryo.reactiveSuppressed).toEqual([{ tick: 4, value: 3, trigger: "unused_shield", x: 2, y: 3 }]);
    });

    it("mandatory dump test: placing EVERY single Bin card plausibly LOSES across all dump strategies", () => {
      const sortedBin = [...ARC4_L07_STANDING_WAVE.playerTrayDefIds].sort();
      const assertUsesAllBinCards = (plan: Placement[][]) => {
        expect(plan.flat().map((p) => p.defId).sort()).toEqual(sortedBin);
      };

      // Dump A (greedy kitchen-sink): tries to combine ALL 9 cards (Armor + Overflow→Splitter→Clamp+Cannon + Combiner→Booster→Cannon).
      // Budget (4M/turn) + misaligned Splitter/Booster cadence bleeds out cleanly!
      const dumpKitchenSink: Placement[][] = [
        [at("combiner", 3, 2), at("booster_coil", 3, 1)],
        [at("aegis_clamp", 0, 2), at("rail_cannon", 3, 0)],
        [at("armor_block", 2, 0), at("overflow_core", 1, 2)],
        [at("splitter_wedge", 1, 1), at("aegis_clamp", 0, 1, 3)],
        [at("rail_cannon", 2, 1, 1)],
      ];
      assertUsesAllBinCards(dumpKitchenSink);
      const runKitchenSink = play(dumpKitchenSink);
      expect(runKitchenSink.final.outcome).toBe("defeat");
      expect(runKitchenSink.final.player.hp).toBe(0);

      // Dump B (wrong column for Armor + Overflow→Splitter in Cryo col 2): Cryo suppresses Overflow Core → defeat!
      const dumpCryoCol: Placement[][] = [
        [at("overflow_core", 2, 3), at("armor_block", 4, 0)],
        [at("aegis_clamp", 0, 2), at("splitter_wedge", 2, 2)],
        [at("aegis_clamp", 1, 2, 3), at("rail_cannon", 3, 2, 1)],
        [at("combiner", 4, 1), at("booster_coil", 3, 1)],
        [at("rail_cannon", 3, 0)],
      ];
      assertUsesAllBinCards(dumpCryoCol);
      const runCryoCol = play(dumpCryoCol);
      expect(runCryoCol.final.outcome).toBe("defeat");
      expect(runCryoCol.reactiveSuppressed.length).toBeGreaterThanOrEqual(3);

      // Dump C (boosted seed + Splitter on right Pulse Core): weak 1-dmg split shots bounce off Hailstorm's Wall → defeat!
      const dumpWeakFinisher: Placement[][] = [
        [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
        [at("booster_coil", 0, 2), at("aegis_clamp", 2, 2)],
        [at("aegis_clamp", 0, 1), at("splitter_wedge", 3, 2)],
        [at("rail_cannon", 2, 1, 1), at("rail_cannon", 4, 1, 1)],
        [at("combiner", 1, 2)],
      ];
      assertUsesAllBinCards(dumpWeakFinisher);
      const runWeakFinisher = play(dumpWeakFinisher);
      expect(runWeakFinisher.final.outcome).toBe("defeat");
    });
  });

  describe("3. All 3 celebrated Overflow wins (0 player clashes, positive HP, Hint 3 >= 4 HP)", () => {
    it("Celebrated Win 1 (Literal Hint 3): Armored Growing Standing Wall (Overflow → Booster → Clamp + Combiner → Cannon) wins cleanly with >= 4 HP", () => {
      const run = play(HINT3_GROWING_WALL_ARMORED);

      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(22);
      expect(run.final.player.hp).toBeGreaterThanOrEqual(4);
      expect(run.final.player.hp).toBe(11);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.playerClashes).toEqual([]);
      expect(run.rivalClashes).toEqual([]);
      expect(run.rivalSpills).toEqual([]);
      expect(run.reactiveSuppressed).toEqual([]);

      // Armor Block stops Hailstorm's Cryo beam down col 2 on ticks 3, 6, 9, 12, 15, 18, 21.
      expect(run.armorStops).toEqual([
        { tick: 3, targetX: 2, targetY: 0 },
        { tick: 6, targetX: 2, targetY: 0 },
        { tick: 9, targetX: 2, targetY: 0 },
        { tick: 12, targetX: 2, targetY: 0 },
        { tick: 15, targetX: 2, targetY: 0 },
        { tick: 18, targetX: 2, targetY: 0 },
        { tick: 21, targetX: 2, targetY: 0 },
      ]);

      expect(run.playerBoosts.some((b) => b.x === 2 && b.y === 2 && b.toValue > b.fromValue)).toBe(true);
      const maxShield = Math.max(...run.playerShieldsByTick.values());
      expect(maxShield).toBeGreaterThanOrEqual(14);
      expect(run.overflowProduces.length).toBeGreaterThanOrEqual(10);
      expect(run.overflowProduces.some((p) => p.value >= 10)).toBe(true);
    });

    it("Hint-3 sibling: building Growing Standing Wall in safe column 1 (without Armor Block) & rotating Clamp via rotatePiece also wins with 11/18 HP", () => {
      const safeRun = play(GROWING_WALL_SAFE_WIN);
      expect(safeRun.final.outcome).toBe("victory");
      expect(safeRun.ticks).toBe(22);
      expect(safeRun.final.player.hp).toBe(11);
      expect(safeRun.final.enemy.hp).toBe(0);
      expect(safeRun.playerClashes).toEqual([]);
      expect(safeRun.reactiveSuppressed).toEqual([]);

      const rotatedRun = play(
        [
          [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
          [at("aegis_clamp", 0, 2), at("booster_coil", 1, 2)],
          [at("overflow_core", 1, 3)],
          [at("aegis_clamp", 1, 1, 1)],
        ],
        {
          5: (s) => {
            const loopClamp = s.player.board.pieces.find((p) => p.x === 1 && p.y === 1)!;
            const rot = rotatePiece(s, PIECE_DEFS, loopClamp.instanceId, 3);
            expect(rot.ok).toBe(true);
            return rot.ok ? rot.state : s;
          },
        },
      );
      expect(rotatedRun.final.outcome).toBe("victory");
      expect(rotatedRun.final.player.hp).toBeGreaterThanOrEqual(4);
      expect(rotatedRun.playerClashes).toEqual([]);
    });

    it("Celebrated Win 2: Overflow → Splitter → Clamp + Cannon ('insurance that pays out', NO Booster) wins cleanly on tick 16 with positive HP and 0 clashes", () => {
      const run = play(SPLITTER_PAYOUT_WIN);

      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(16);
      expect(run.final.player.hp).toBeGreaterThan(0);
      expect(run.final.player.hp).toBe(2);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.playerClashes).toEqual([]);
      expect(run.rivalClashes).toEqual([]);
      expect(run.reactiveSuppressed).toEqual([]);

      // Overflow feeds Splitter, paying out BOTH shield AND direct Cannon damage synchronized with Combiner → Cannon!
      expect(run.overflowProduces.length).toBeGreaterThanOrEqual(5);
      expect(run.playerSplits.length).toBeGreaterThanOrEqual(5);
      const splitterCannonHits = run.playerHits.filter((h) => h.x === 2 && h.y === 1);
      expect(splitterCannonHits.length).toBeGreaterThanOrEqual(5);
    });

    it("Celebrated Win 3: Pure Standing Wave (Overflow → Clamp + boosted Heavy seed + Combiner → Cannon, NO Splitter) wins cleanly on tick 22 with 10/18 HP", () => {
      const armoredRun = play(PURE_STANDING_WAVE_ARMORED);
      expect(armoredRun.final.outcome).toBe("victory");
      expect(armoredRun.ticks).toBe(22);
      expect(armoredRun.final.player.hp).toBe(10);
      expect(armoredRun.final.enemy.hp).toBe(0);
      expect(armoredRun.playerClashes).toEqual([]);
      expect(armoredRun.rivalClashes).toEqual([]);
      expect(armoredRun.reactiveSuppressed).toEqual([]);
      expect(armoredRun.overflowProduces.length).toBeGreaterThanOrEqual(10);

      const safeRun = play(PURE_STANDING_WAVE_SAFE);
      expect(safeRun.final.outcome).toBe("victory");
      expect(safeRun.ticks).toBe(22);
      expect(safeRun.final.player.hp).toBe(10);
      expect(safeRun.final.enemy.hp).toBe(0);
      expect(safeRun.playerClashes).toEqual([]);
      expect(safeRun.reactiveSuppressed).toEqual([]);
    });
  });

  describe("4. Strict single-card deletion audit on EVERY non-pipe Bin card (9/9 earn their slot)", () => {
    it("deleting ANY single non-pipe Bin card from its verified win (even with fallback rewiring) turns victory into defeat", () => {
      const nonPipeBin = ARC4_L07_STANDING_WAVE.playerTrayDefIds.filter(
        (id) => id !== "straight_pipe" && id !== "elbow_pipe",
      );
      expect(nonPipeBin).toEqual([
        "overflow_core",
        "aegis_clamp",
        "aegis_clamp",
        "rail_cannon",
        "rail_cannon",
        "combiner",
        "booster_coil",
        "splitter_wedge",
        "armor_block",
      ]);

      // Baselines win cleanly.
      expect(play(HINT3_GROWING_WALL_ARMORED).final.outcome).toBe("victory");
      expect(play(SPLITTER_PAYOUT_WIN).final.outcome).toBe("victory");
      expect(play(PURE_STANDING_WAVE_ARMORED).final.outcome).toBe("victory");

      // 1. Delete `armor_block` from Hint-3 Armored Center → Cryo suppresses Overflow Core → defeat!
      const noArmor = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("overflow_core", 2, 3)],
        [at("aegis_clamp", 0, 2), at("booster_coil", 2, 2)],
        [at("aegis_clamp", 2, 1)],
      ]);
      expect(noArmor.final.outcome).toBe("defeat");
      expect(noArmor.reactiveSuppressed.length).toBeGreaterThanOrEqual(4);

      // 2. Delete `overflow_core` from Hint-3 → no Standing Wave → defeat!
      const noOverflow = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("armor_block", 2, 0)],
        [at("aegis_clamp", 0, 2), at("booster_coil", 2, 2)],
        [at("aegis_clamp", 2, 1)],
      ]);
      expect(noOverflow.final.outcome).toBe("defeat");

      // 3. Delete `aegis_clamp` #1 (seed clamp) from Hint-3 → unseeded Overflow never emits → defeat!
      const noSeedClamp = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
        [at("booster_coil", 2, 2)],
        [at("aegis_clamp", 2, 1)],
      ]);
      expect(noSeedClamp.final.outcome).toBe("defeat");
      expect(noSeedClamp.overflowProduces).toEqual([]);

      // 4. Delete `aegis_clamp` #2 (loop clamp) from Hint-3 → Overflow orb spills, no Standing Wave → defeat!
      const noLoopClamp = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
        [at("aegis_clamp", 0, 2), at("booster_coil", 2, 2)],
      ]);
      expect(noLoopClamp.final.outcome).toBe("defeat");

      // 5. Delete `combiner` from Hint-3 (even rewiring Pulse → Cannon directly) → 2-dmg shots soaked by ⛨ 4 Wall → defeat!
      const noCombiner = play([
        [at("rail_cannon", 3, 2)],
        [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
        [at("aegis_clamp", 0, 2), at("booster_coil", 2, 2)],
        [at("aegis_clamp", 2, 1)],
      ]);
      expect(noCombiner.final.outcome).toBe("defeat");

      // 6. Delete `booster_coil` from Hint-3 (even collapsing Overflow → Clamp directly) → plain wave bleeds out → defeat!
      const noBooster = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 2, 2)],
      ]);
      expect(noBooster.final.outcome).toBe("defeat");

      // Also verify deleting `booster_coil` from Safe Growing Wall (collapsing to Overflow → Clamp) loses!
      const noBoosterSafe = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 1, 2)],
        [at("overflow_core", 1, 3)],
      ]);
      expect(noBoosterSafe.final.outcome).toBe("defeat");

      // 7. Delete `rail_cannon` #1 from Hint-3 → 0 damage dealt → defeat!
      const noCannon1 = play([
        [at("combiner", 3, 2)],
        [at("armor_block", 2, 0), at("overflow_core", 2, 3)],
        [at("aegis_clamp", 0, 2), at("booster_coil", 2, 2)],
        [at("aegis_clamp", 2, 1)],
      ]);
      expect(noCannon1.final.outcome).toBe("defeat");

      // 8. Delete `splitter_wedge` from Win 2 (even collapsing Overflow → Clamp directly) → loses without Splitter's Cannon payout!
      const noSplitter = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("armor_block", 2, 0), at("overflow_core", 1, 2)],
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 1, 1)],
      ]);
      expect(noSplitter.final.outcome).toBe("defeat");

      // 9. Delete `rail_cannon` #2 from Win 2 → Splitter loses its offensive payout → defeat!
      const noCannon2 = play([
        [at("combiner", 3, 2), at("rail_cannon", 3, 1)],
        [at("armor_block", 2, 0), at("overflow_core", 1, 2)],
        [at("aegis_clamp", 0, 2), at("splitter_wedge", 1, 1)],
        [at("aegis_clamp", 0, 1, 3)],
      ]);
      expect(noCannon2.final.outcome).toBe("defeat");
    });
  });
});
