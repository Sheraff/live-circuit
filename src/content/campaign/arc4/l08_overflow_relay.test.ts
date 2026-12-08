import { describe, expect, it } from "vitest";
import { placePiece, rotatePiece } from "../../../engine/actions";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L08_OVERFLOW_RELAY } from "./l08_overflow_relay";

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
type ShieldEvent = Extract<TickEvent, { type: "shield" }>;
type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;
type ReleaseEvent = Extract<TickEvent, { type: "accumulate_release" }>;
type SuppressedEvent = Extract<TickEvent, { type: "reactive_suppressed" }>;

interface RunLog {
  final: CombatState;
  ticks: number;
  placedDefIds: string[];
  playerHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number; x: number; y: number }>;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number; x: number; y: number }>;
  playerShieldEventsByTick: Map<number, Array<{ x: number; y: number; value: number; totalShield: number }>>;
  rivalShieldsByTick: Map<number, number>;
  overflowProduces: Array<{ tick: number; value: number; x: number; y: number }>;
  reactiveSuppressed: Array<{ tick: number; value: number; trigger: string; x: number; y: number }>;
  playerCapReleases: Array<{ tick: number; value: number; x: number; y: number }>;
  playerSlowHits: Array<{ tick: number; targetX: number; targetY: number; duration: number }>;
  armorStops: Array<{ tick: number; targetX: number; targetY: number }>;
  rivalCryoTicks: number[];
  playerClashes: Array<{ tick: number; x: number; y: number }>;
  rivalClashes: Array<{ tick: number; x: number; y: number }>;
  rivalSpills: Array<{ tick: number; fromX: number; fromY: number; value: number }>;
}

function freshState(enc: EncounterDefinition = ARC4_L08_OVERFLOW_RELAY): CombatState {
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
  build: Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = ARC4_L08_OVERFLOW_RELAY,
): RunLog {
  let state = freshState(enc);
  const log: RunLog = {
    final: state,
    ticks: 0,
    placedDefIds: [],
    playerHits: [],
    rivalHits: [],
    playerShieldEventsByTick: new Map(),
    rivalShieldsByTick: new Map(),
    overflowProduces: [],
    reactiveSuppressed: [],
    playerCapReleases: [],
    playerSlowHits: [],
    armorStops: [],
    rivalCryoTicks: [],
    playerClashes: [],
    rivalClashes: [],
    rivalSpills: [],
  };

  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const todo = build[state.turn - 1];
    if (todo) {
      for (const p of todo) {
        state = place(state, p);
        log.placedDefIds.push(p.defId);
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
        const rec = { tick, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss, x: d.x, y: d.y };
        (d.sourceSide === "player" ? log.playerHits : log.rivalHits).push(rec);
      } else if (e.type === "shield") {
        const s = e as ShieldEvent;
        if (s.side === "player") {
          const list = log.playerShieldEventsByTick.get(tick) ?? [];
          list.push({ x: s.x, y: s.y, value: s.value, totalShield: s.totalShield });
          log.playerShieldEventsByTick.set(tick, list);
        } else {
          log.rivalShieldsByTick.set(tick, s.totalShield);
        }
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
      } else if (e.type === "accumulate_release" && e.side === "player") {
        const rel = e as ReleaseEvent;
        log.playerCapReleases.push({ tick, value: rel.value, x: rel.x, y: rel.y });
      } else if (e.type === "slow_hit") {
        const sh = e as SlowHitEvent;
        if (sh.sourceSide === "enemy") {
          sawEnemyCryo = true;
          if (sh.stoppedByArmor) {
            log.armorStops.push({ tick, targetX: sh.targetX, targetY: sh.targetY });
          }
        } else {
          log.playerSlowHits.push({ tick, targetX: sh.targetX, targetY: sh.targetY, duration: sh.duration });
        }
      } else if (e.type === "slow_miss" && e.sourceSide === "enemy") {
        sawEnemyCryo = true;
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

function expectPlayerClean(run: RunLog) {
  expect(run.playerClashes).toEqual([]);
}

function expectRivalClean(run: RunLog) {
  expect(run.rivalClashes).toEqual([]);
  expect(run.rivalSpills).toEqual([]);
}

function expectClean(run: RunLog) {
  expectPlayerClean(run);
  expectRivalClean(run);
}

function dropCard(build: Placement[][], defId: string, occurrence = 0): Placement[][] {
  let seen = 0;
  return build.map((turn) =>
    turn.filter((p) => {
      if (p.defId !== defId) return true;
      const keep = seen !== occurrence;
      seen++;
      return keep;
    }),
  );
}

/**
 * Win 1 (Literal Hint 3): 3-Clamp Boosted Wireless Bus (`⛨ 4 + ⛨ 4 + ⛨ 4 = ⛨ 12` on even ticks).
 * Blocks 4-dmg barrage cleanly (`0` HP lost on even ticks) and teleports consolidated 8-orbs
 * directly into `Overflow Core (1,1) → Rail Cannon (1,0)` (all default rotation 0!).
 */
const WIN1_HINT3_BOOSTED_BUS: Placement[][] = [
  [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
  [at("armor_block", 2, 0), at("booster_coil", 2, 3)],
  [at("aegis_clamp", 2, 2), at("rail_cannon", 1, 0)],
  [at("overflow_core", 1, 1)],
];

/**
 * Win 2 (Sibling — Capacitor Bus, NO Booster Coil): 3-Clamp Piped Bus (`⛨ 4 + ⛨ 2 + ⛨ 4 = ⛨ 10`)
 * teleports 6-orbs into `Overflow Core (1,1, rot 1) → Capacitor (2,1, rot 1) → Rail Cannon (3,1, rot 1)`,
 * banking 6 + 6 = 12-orb blasts through the ⛨ 6 Wall!
 */
const WIN2_CAPACITOR_BUS: Placement[][] = [
  [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
  [at("armor_block", 2, 0), at("straight_pipe", 2, 3), at("aegis_clamp", 2, 2)],
  [at("overflow_core", 1, 1, 1)],
  [at("capacitor", 2, 1, 1), at("rail_cannon", 3, 1, 1)],
];

/**
 * Win 3 (Sibling — Cryo Barrage Suppression, NO 3rd Aegis Clamp): 2 Wing Clamps (`⛨ 4 + ⛨ 4 = ⛨ 8`)
 * while `Booster Coil (2,3) → Cryo Rail (2,2)` (behind `Armor Block (2,0)`) perma-freezes The Bastion's
 * 4-dmg even-tick barrage so the full 8-orb payload teleports untouched into `Overflow Core → Rail Cannon`!
 */
const WIN3_CRYO_LOCK_BUS: Placement[][] = [
  [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
  [at("armor_block", 2, 0), at("booster_coil", 2, 3)],
  [at("cryo_rail", 2, 2), at("rail_cannon", 1, 0)],
  [at("overflow_core", 1, 1)],
];

/**
 * Win 4 (Sibling — Boosted Capacitor 2-Clamp Bus): 2 Wing Clamps (`⛨ 8`, surplus 4) teleported
 * into `Overflow (1,1, rot 1) → Booster (2,1, rot 1) → Capacitor (3,1, rot 0) → Rail Cannon (3,0, rot 0)`.
 */
const WIN4_TWO_CLAMP_BOOST_CAP: Placement[][] = [
  [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
  [at("armor_block", 2, 0), at("overflow_core", 1, 1, 1)],
  [at("booster_coil", 2, 1, 1), at("capacitor", 3, 1, 0)],
  [at("rail_cannon", 3, 0, 0)],
];

describe("Arc 4 · Level 8 — Overflow Relay", () => {
  describe("1. Structural integrity, honest rivalTwin hardware, rival hygiene & landmark hints", () => {
    it("exports required metadata, M 5×5 board with 8 bunker pylons, lean 10-card Bin, and legal initial placement", () => {
      expect(ARC4_L08_OVERFLOW_RELAY.id).toBe("arc4-08-overflow-relay");
      expect(ARC4_L08_OVERFLOW_RELAY.name).toBe("Overflow Relay");
      expect(ARC4_L08_OVERFLOW_RELAY.subtitle).toBe("Wireless shield bus");
      expect(ARC4_L08_OVERFLOW_RELAY.difficulty).toBe(3);
      expect(ARC4_L08_OVERFLOW_RELAY.arcId).toBe("arc-4");
      expect(ARC4_L08_OVERFLOW_RELAY.levelIndex).toBe(8);
      expect(ARC4_L08_OVERFLOW_RELAY.levelKind).toBe("intro");
      expect(ARC4_L08_OVERFLOW_RELAY.boardWidth).toBe(5);
      expect(ARC4_L08_OVERFLOW_RELAY.boardHeight).toBe(5);
      expect(ARC4_L08_OVERFLOW_RELAY.playerBlockedCells).toHaveLength(8);
      expect(ARC4_L08_OVERFLOW_RELAY.playerTrayDefIds).toHaveLength(10);

      const state = freshState();
      expect(state.player.board.pieces).toHaveLength(ARC4_L08_OVERFLOW_RELAY.playerStarterPieces.length);
      expect(state.enemy.board.pieces).toHaveLength(ARC4_L08_OVERFLOW_RELAY.enemyInitialPieces.length);
      expect(state.tray.map((t) => t.defId)).toEqual(ARC4_L08_OVERFLOW_RELAY.playerTrayDefIds);
    });

    it("uses 100% honest rivalTwin hardware ONLY (zero non-twins)", () => {
      const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const enemyDefIds = ARC4_L08_OVERFLOW_RELAY.enemyInitialPieces.map((p) => p.defId);

      expect(enemyDefIds).toContain("enemy_cryo");
      expect(enemyDefIds).toContain("enemy_barrier");
      expect(enemyDefIds).toContain("enemy_spacer");
      expect(enemyDefIds).toContain("enemy_cannon");

      for (const defId of enemyDefIds) {
        expect(honestTwins.has(defId), `Rival piece "${defId}" must be an honest twin in PLAYER_TO_ENEMY_TWIN`).toBe(
          true,
        );
      }
    });

    it("provides 3 plain landmark-based hints & description with ZERO (x, y) coords, x=/y=, C1-C5, compass words, or Time Spine refs", () => {
      const hints = ARC4_L08_OVERFLOW_RELAY.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const text of [...hints, ARC4_L08_OVERFLOW_RELAY.description]) {
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b[xy]\s*=/i);
        expect(text).not.toMatch(/\bC[1-5]\b/);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\b/);
        expect(text).not.toMatch(/\b(time\s*spine|spine|timeline|forecast)\b/i);
      }
    });

    it("The Bastion runs cleanly (0 clashes, 0 spills) with continuous ⛨ 6 Shield Wall from tick 3, 4-dmg even barrage, 2-dmg odd chip & col-2 Cryo", () => {
      const passive = play([]);
      expectClean(passive);
      expect(passive.rivalCryoTicks).toEqual([2, 4, 6, 8, 10]);

      // Continuous ⛨ 6 Shield Wall on every tick from tick 3 onward.
      for (let tick = 3; tick <= passive.ticks; tick++) {
        expect(passive.rivalShieldsByTick.get(tick), `Bastion Shield Wall on tick ${tick}`).toBe(6);
      }

      // Grace ticks 1–2 (0 dmg), then 2 dmg on odd ticks and 4 dmg on even ticks.
      expect(passive.rivalHits.map((h) => ({ tick: h.tick, raw: h.raw, x: h.x }))).toEqual([
        { tick: 3, raw: 2, x: 1 },
        { tick: 4, raw: 4, x: 2 },
        { tick: 5, raw: 2, x: 1 },
        { tick: 6, raw: 4, x: 2 },
        { tick: 7, raw: 2, x: 1 },
        { tick: 8, raw: 4, x: 2 },
        { tick: 9, raw: 2, x: 1 },
        { tick: 10, raw: 4, x: 2 },
      ]);
    });
  });

  describe("2. Passive, direct-cannon, single-clamp, two-clamp direct, unarmored Cryo, non-Overflow & D18 Bin-dump all LOSE cleanly", () => {
    it("passive play loses cleanly on tick 10 with The Bastion untouched", () => {
      const run = play([]);
      expectClean(run);
      expect(run.final.outcome).toBe("defeat");
      expect(run.ticks).toBe(10);
      expect(run.final.player.hp).toBe(0);
      expect(run.final.enemy.hp).toBe(ARC4_L08_OVERFLOW_RELAY.enemyMaxHp);
    });

    it("direct-cannon-per-lane (ignoring wireless Clamp → Overflow summing) deals 0 damage and loses cleanly", () => {
      // Cannon in left bunker (4 dmg vs ⛨ 6 Wall = 0 dmg!).
      const leftCannon = play([[at("rail_cannon", 0, 2)]]);
      expect(leftCannon.final.outcome).toBe("defeat");
      expect(leftCannon.playerHits.length).toBeGreaterThanOrEqual(3);
      expect(leftCannon.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(leftCannon.final.enemy.hp).toBe(ARC4_L08_OVERFLOW_RELAY.enemyMaxHp);

      // Cannon in right bunker (4 dmg vs ⛨ 6 Wall = 0 dmg!).
      const rightCannon = play([[at("rail_cannon", 4, 2)]]);
      expect(rightCannon.final.outcome).toBe("defeat");
      expect(rightCannon.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(rightCannon.final.enemy.hp).toBe(ARC4_L08_OVERFLOW_RELAY.enemyMaxHp);

      // Boosted center cannon (4 dmg vs ⛨ 6 Wall = 0 dmg!) even with Armor Block + wing shields!
      const boostedMidCannon = play([
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
        [at("armor_block", 2, 0), at("booster_coil", 2, 3)],
        [at("rail_cannon", 2, 2)],
      ]);
      expect(boostedMidCannon.final.outcome).toBe("defeat");
      expect(boostedMidCannon.playerHits.length).toBeGreaterThanOrEqual(8);
      expect(boostedMidCannon.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(boostedMidCannon.final.enemy.hp).toBe(ARC4_L08_OVERFLOW_RELAY.enemyMaxHp);
    });

    it("non-Overflow center Capacitor build (Booster → Capacitor → Cannon without Overflow Core) loses cleanly", () => {
      const noOverflowCap = play([
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
        [at("armor_block", 2, 0), at("booster_coil", 2, 3)],
        [at("capacitor", 2, 2), at("rail_cannon", 2, 1)],
      ]);
      expectClean(noOverflowCap);
      expect(noOverflowCap.final.outcome).toBe("defeat");
      expect(noOverflowCap.overflowProduces).toEqual([]);
      expect(noOverflowCap.final.enemy.hp).toBeGreaterThan(0);
    });

    it("single-Clamp Overflow (without summing multiple Clamps) has 0 surplus past the 4-dmg barrage and loses cleanly", () => {
      const oneClamp = play([
        [at("aegis_clamp", 0, 2), at("rail_cannon", 1, 0)],
        [at("overflow_core", 1, 1)],
      ]);
      expect(oneClamp.final.outcome).toBe("defeat");
      expect(oneClamp.overflowProduces).toEqual([]);
      expect(oneClamp.final.enemy.hp).toBe(ARC4_L08_OVERFLOW_RELAY.enemyMaxHp);
    });

    it("two-Clamp direct Overflow (without 3rd Clamp or Cryo/Capacitor) deals 0 damage past the ⛨ 6 Wall and loses cleanly", () => {
      const twoClampDirect = play([
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
        [at("overflow_core", 1, 1)],
        [at("rail_cannon", 1, 0)],
      ]);
      expect(twoClampDirect.final.outcome).toBe("defeat");
      expect(twoClampDirect.overflowProduces.every((p) => p.value === 4)).toBe(true);
      expect(twoClampDirect.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(twoClampDirect.final.enemy.hp).toBe(ARC4_L08_OVERFLOW_RELAY.enemyMaxHp);

      // Even boosted (4 + 2 = 6 vs ⛨ 6 Wall) still deals 0 damage!
      const twoClampBoosted = play([
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
        [at("armor_block", 2, 0), at("overflow_core", 1, 1, 1)],
        [at("booster_coil", 2, 1, 1), at("rail_cannon", 3, 1, 1)],
      ]);
      expect(twoClampBoosted.final.outcome).toBe("defeat");
      expect(twoClampBoosted.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      expect(twoClampBoosted.final.enemy.hp).toBe(ARC4_L08_OVERFLOW_RELAY.enemyMaxHp);
    });

    it("unarmored Cryo-lane placement (omitting Armor Block in Col 2) and defense-only bus both lose cleanly", () => {
      const unarmored = play(dropCard(WIN1_HINT3_BOOSTED_BUS, "armor_block"));
      expect(unarmored.final.outcome).toBe("defeat");
      expect(unarmored.armorStops).toEqual([]);
      expect(unarmored.final.enemy.hp).toBeGreaterThan(0);

      // Defense-only 3-Clamp bus (no Rail Cannon) blocks every barrage but dies cleanly to odd-tick chip!
      const defOnly = play(dropCard(WIN1_HINT3_BOOSTED_BUS, "rail_cannon"));
      expect(defOnly.final.outcome).toBe("defeat");
      expect(defOnly.ticks).toBe(23);
      expect(defOnly.final.enemy.hp).toBe(ARC4_L08_OVERFLOW_RELAY.enemyMaxHp);
    });

    it("aiming Cryo Rail at The Bastion's armored Shield Wall columns is stopped by enemy Armor and loses cleanly", () => {
      // Trying to freeze Col 0 / Col 3 / Col 4 Shield Wall fails because all three have enemy_spacer Armor Blocks!
      const cryoWall = play([
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
        [at("overflow_core", 3, 1)],
        [at("cryo_rail", 3, 0), at("rail_cannon", 2, 3)],
      ]);
      expect(cryoWall.final.outcome).toBe("defeat");
      expect(cryoWall.final.enemy.hp).toBe(ARC4_L08_OVERFLOW_RELAY.enemyMaxHp);
    });

    it("mandatory D18 Bin-dump test: plausibly dumping ALL 10 Bin cards without bus/Cryo discipline loses cleanly", () => {
      const sortedBin = [...ARC4_L08_OVERFLOW_RELAY.playerTrayDefIds].sort();
      const assertUsesAllBinCards = (plan: Placement[][]) => {
        expect(plan.flat().map((p) => p.defId).sort()).toEqual(sortedBin);
      };

      // Dump A: misplaces Armor Block in safe Col 0, leaves Col 2 unarmored, dumps Overflow in Col 2 Cryo lane.
      const dumpA: Placement[][] = [
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
        [at("armor_block", 0, 0), at("overflow_core", 2, 1)],
        [at("straight_pipe", 2, 3), at("aegis_clamp", 2, 2)],
        [at("rail_cannon", 2, 0), at("booster_coil", 1, 1)],
        [at("capacitor", 1, 0), at("cryo_rail", 3, 0)],
      ];
      assertUsesAllBinCards(dumpA);
      const runA = play(dumpA);
      expect(runA.final.outcome).toBe("defeat");
      expect(runA.final.player.hp).toBe(0);

      // Dump B: puts Rail Cannon directly in left bunker instead of Clamp, wires center into Cryo without Armor.
      const dumpB: Placement[][] = [
        [at("rail_cannon", 0, 2), at("aegis_clamp", 4, 2)],
        [at("booster_coil", 2, 3), at("cryo_rail", 2, 2)],
        [at("overflow_core", 1, 1), at("armor_block", 4, 0)],
        [at("capacitor", 1, 0), at("aegis_clamp", 3, 1)],
        [at("straight_pipe", 3, 0), at("aegis_clamp", 0, 0)],
      ];
      assertUsesAllBinCards(dumpB);
      const runB = play(dumpB);
      expect(runB.final.outcome).toBe("defeat");
      expect(runB.final.player.hp).toBe(0);

      // Dump C (kitchen sink): even armoring Col 2 and placing wing clamps, dumping everything else
      // haphazardly (splitting Overflow into Cryo instead of Cannon, burning turns on unaligned sinks) loses!
      const dumpC: Placement[][] = [
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
        [at("armor_block", 2, 0), at("overflow_core", 3, 1)],
        [at("cryo_rail", 3, 0), at("booster_coil", 2, 3)],
        [at("aegis_clamp", 2, 2), at("capacitor", 1, 1)],
        [at("rail_cannon", 1, 0), at("straight_pipe", 0, 0)],
      ];
      assertUsesAllBinCards(dumpC);
      const runC = play(dumpC);
      expect(runC.final.outcome).toBe("defeat");
      expect(runC.final.player.hp).toBe(0);
    });
  });

  describe("3. Verified winning builds (Hint-3 + 3 distinct siblings, 0 clashes, 14–22 ticks)", () => {
    it("Win 1 (Literal Hint 3): 3-Clamp Boosted Wireless Bus wins cleanly on tick 19 (4/22 HP, 0 clashes), summing 3 clamps into 8-orb Overflow emissions", () => {
      const run = play(WIN1_HINT3_BOOSTED_BUS);
      expectClean(run);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(19);
      expect(run.final.player.hp).toBe(4);
      expect(run.final.enemy.hp).toBe(0);

      // Prove 3 distinct Aegis Clamps across columns 0, 2, 4 fire on the SAME even ticks (4, 6, 8…),
      // summing to ⛨ 12, blocking the 4-dmg barrage with 0 HP lost, and emitting consolidated 8-orbs!
      const tick4Shields = run.playerShieldEventsByTick.get(4) ?? [];
      expect(tick4Shields.map((s) => s.x).sort((a, b) => a - b)).toEqual([0, 2, 4]);
      expect(tick4Shields.reduce((sum, s) => sum + s.value, 0)).toBe(12);

      // Even-tick 4-dmg barrages from tick 4 onward are 100% blocked (invulnerability feeling!).
      const evenBarrages = run.rivalHits.filter((h) => h.tick >= 4 && h.tick % 2 === 0);
      expect(evenBarrages.length).toBeGreaterThanOrEqual(7);
      expect(evenBarrages.every((h) => h.blocked === 4 && h.hpLoss === 0)).toBe(true);

      // Overflow Core emits consolidated 8-orbs (12 - 4 = 8) on every even tick!
      expect(run.overflowProduces.length).toBeGreaterThanOrEqual(7);
      expect(run.overflowProduces.every((p) => p.value === 8 && p.x === 1 && p.y === 1)).toBe(true);
      expect(run.armorStops.length).toBeGreaterThanOrEqual(8);
    });

    it("Win 2 (Sibling — Capacitor Bus, NO Booster Coil): 3-Clamp Piped Bus → Overflow → Capacitor → Cannon wins on tick 16 (8/22 HP, 0 clashes)", () => {
      const run = play(WIN2_CAPACITOR_BUS);
      expectClean(run);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(16);
      expect(run.final.player.hp).toBe(8);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.placedDefIds).not.toContain("booster_coil");
      expect(run.overflowProduces.every((p) => p.value === 6)).toBe(true);
      expect(run.playerCapReleases.some((r) => r.value === 12)).toBe(true);
    });

    it("Win 3 (Sibling — Cryo Barrage Suppression, NO 3rd Clamp): 2 Wing Clamps + Boosted Cryo Rail locking Col 2 wins on tick 21 (2/22 HP, 0 player clashes)", () => {
      const run = play(WIN3_CRYO_LOCK_BUS);
      expectPlayerClean(run);
      expect(run.rivalSpills).toEqual([]);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(21);
      expect(run.final.player.hp).toBe(2);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.placedDefIds.filter((id) => id === "aegis_clamp")).toHaveLength(2);
      expect(run.playerSlowHits.some((h) => h.targetX === 2 && h.duration === 2)).toBe(true);
      expect(run.overflowProduces.some((p) => p.value === 8)).toBe(true);
    });

    it("Win 4 (Sibling — 2-Clamp Boosted Capacitor + rotatePiece): wins cleanly on tick 17 (6/22 HP, 0 clashes)", () => {
      const staticRun = play(WIN4_TWO_CLAMP_BOOST_CAP);
      expectClean(staticRun);
      expect(staticRun.final.outcome).toBe("victory");
      expect(staticRun.ticks).toBe(17);
      expect(staticRun.final.player.hp).toBe(6);

      // Also exercise real rotatePiece: place Overflow Core at rot=0 on Turn 2, then rotate to rot=1.
      const buildWithRotate: Placement[][] = [
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
        [at("armor_block", 2, 0), at("overflow_core", 1, 1, 0)],
        [at("booster_coil", 2, 1, 1), at("capacitor", 3, 1, 0)],
        [at("rail_cannon", 3, 0, 0)],
      ];
      const run = play(buildWithRotate, {
        2: (s) => {
          const ovf = s.player.board.pieces.find((p) => p.defId === "overflow_core")!;
          const rotated = rotatePiece(s, PIECE_DEFS, ovf.instanceId, 1);
          expect(rotated.ok).toBe(true);
          return rotated.ok ? rotated.state : s;
        },
      });
      expectClean(run);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(17);
      expect(run.final.player.hp).toBe(6);
      expect(run.final.enemy.hp).toBe(0);
    });
  });

  describe("4. Strict single-card deletion audit on EVERY non-pipe Bin card (9/9 earn their slot)", () => {
    it("deleting ANY single non-pipe card instance from its verified winning build turns victory into defeat", () => {
      const nonPipeBin = ARC4_L08_OVERFLOW_RELAY.playerTrayDefIds.filter(
        (id) => id !== "straight_pipe" && id !== "elbow_pipe",
      );
      expect(nonPipeBin).toEqual([
        "overflow_core",
        "aegis_clamp",
        "aegis_clamp",
        "aegis_clamp",
        "rail_cannon",
        "booster_coil",
        "capacitor",
        "cryo_rail",
        "armor_block",
      ]);

      const ablations: Array<{ defId: string; occurrence: number; label: string; build: Placement[][] }> = [
        { defId: "overflow_core", occurrence: 0, label: "overflow_core (Win 1)", build: WIN1_HINT3_BOOSTED_BUS },
        { defId: "aegis_clamp", occurrence: 0, label: "aegis_clamp #1 left (Win 1)", build: WIN1_HINT3_BOOSTED_BUS },
        { defId: "aegis_clamp", occurrence: 1, label: "aegis_clamp #2 right (Win 1)", build: WIN1_HINT3_BOOSTED_BUS },
        { defId: "aegis_clamp", occurrence: 2, label: "aegis_clamp #3 center (Win 1)", build: WIN1_HINT3_BOOSTED_BUS },
        { defId: "rail_cannon", occurrence: 0, label: "rail_cannon (Win 1)", build: WIN1_HINT3_BOOSTED_BUS },
        { defId: "booster_coil", occurrence: 0, label: "booster_coil (Win 1)", build: WIN1_HINT3_BOOSTED_BUS },
        { defId: "capacitor", occurrence: 0, label: "capacitor (Win 2)", build: WIN2_CAPACITOR_BUS },
        { defId: "cryo_rail", occurrence: 0, label: "cryo_rail (Win 3)", build: WIN3_CRYO_LOCK_BUS },
        { defId: "armor_block", occurrence: 0, label: "armor_block (Win 1)", build: WIN1_HINT3_BOOSTED_BUS },
      ];

      expect(ablations.map((a) => a.defId).sort()).toEqual([...nonPipeBin].sort());

      for (const c of ablations) {
        const base = play(c.build);
        expect(base.final.outcome, `Base win for ${c.label}`).toBe("victory");
        expectPlayerClean(base);

        const ablated = play(dropCard(c.build, c.defId, c.occurrence));
        expect(
          ablated.final.outcome,
          `Deleting ONLY ${c.label} must cause defeat (got ${ablated.final.outcome} at t${ablated.ticks}, eHp=${ablated.final.enemy.hp})`,
        ).toBe("defeat");
      }

      // Bonus: even replacing Booster Coil with Straight Pipe in Win 1 (without Capacitor) still loses!
      const win1PipeInsteadOfBoost: Placement[][] = [
        [at("aegis_clamp", 0, 2), at("aegis_clamp", 4, 2)],
        [at("armor_block", 2, 0), at("straight_pipe", 2, 3)],
        [at("aegis_clamp", 2, 2), at("rail_cannon", 1, 0)],
        [at("overflow_core", 1, 1)],
      ];
      expect(play(win1PipeInsteadOfBoost).final.outcome).toBe("defeat");
    });
  });
});
