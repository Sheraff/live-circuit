import { describe, expect, it } from "vitest";
import { movePiece, placePiece, rotatePiece } from "../../../engine/actions";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L05_RETURN_FIRE } from "./l05_return_fire";

const HORIZON = 40;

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
type ReleaseEvent = Extract<TickEvent, { type: "accumulate_release" }>;
type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type SuppressedEvent = Extract<TickEvent, { type: "reactive_suppressed" }>;
type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;

interface RunLog {
  final: CombatState;
  ticks: number;
  playerHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number; x: number; y: number }>;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number; x: number; y: number }>;
  rivalShieldsByTick: Map<number, number>;
  playerShieldsByTick: Map<number, number>;
  retaliationProduces: Array<{ tick: number; value: number; x: number; y: number }>;
  reactiveSuppressed: Array<{ tick: number; value: number; x: number; y: number }>;
  playerReleases: Array<{ tick: number; value: number; x: number; y: number }>;
  armorStops: Array<{ tick: number; targetX: number; targetY: number }>;
  rivalCryoTicks: number[];
  playerClashes: Array<{ tick: number; x: number; y: number }>;
  rivalClashes: Array<{ tick: number; x: number; y: number }>;
  rivalSpills: Array<{ tick: number; fromX: number; fromY: number; value: number }>;
}

function freshState(enc: EncounterDefinition = ARC4_L05_RETURN_FIRE): CombatState {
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
  enc: EncounterDefinition = ARC4_L05_RETURN_FIRE,
): RunLog {
  let state = freshState(enc);
  const byTurn = Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];

  const log: RunLog = {
    final: state,
    ticks: 0,
    playerHits: [],
    rivalHits: [],
    rivalShieldsByTick: new Map(),
    playerShieldsByTick: new Map(),
    retaliationProduces: [],
    reactiveSuppressed: [],
    playerReleases: [],
    armorStops: [],
    rivalCryoTicks: [],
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
    let sawEnemyCryoThisTick = false;
    for (const e of res.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        const rec = { tick, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss, x: d.x, y: d.y };
        (d.sourceSide === "player" ? log.playerHits : log.rivalHits).push(rec);
      } else if (e.type === "shield") {
        const map = e.side === "enemy" ? log.rivalShieldsByTick : log.playerShieldsByTick;
        map.set(tick, e.totalShield);
      } else if (e.type === "produce" && e.side === "player" && (e as ProduceEvent).source === "retaliation") {
        const p = e as ProduceEvent;
        log.retaliationProduces.push({ tick, value: p.value, x: p.x, y: p.y });
      } else if (e.type === "reactive_suppressed" && e.side === "player") {
        const sup = e as SuppressedEvent;
        log.reactiveSuppressed.push({ tick, value: sup.suppressedValue, x: sup.x, y: sup.y });
      } else if (e.type === "accumulate_release" && e.side === "player") {
        const rel = e as ReleaseEvent;
        log.playerReleases.push({ tick, value: rel.value, x: rel.x, y: rel.y });
      } else if (e.type === "slow_hit" && e.sourceSide === "enemy") {
        sawEnemyCryoThisTick = true;
        const sh = e as SlowHitEvent;
        if (sh.stoppedByArmor) {
          log.armorStops.push({ tick, targetX: sh.targetX, targetY: sh.targetY });
        }
      } else if (e.type === "slow_miss" && e.sourceSide === "enemy") {
        sawEnemyCryoThisTick = true;
      } else if (e.type === "orb_clash") {
        (e.side === "player" ? log.playerClashes : log.rivalClashes).push({ tick, x: e.x, y: e.y });
      } else if (e.type === "orb_spill" && e.side === "enemy") {
        log.rivalSpills.push({ tick, fromX: e.fromX, fromY: e.fromY, value: e.value });
      }
    }
    if (sawEnemyCryoThisTick) log.rivalCryoTicks.push(tick);

    state = res.nextState;
  }

  log.final = state;
  return log;
}

/** Literal Hint-3 turn-by-turn Armored Center build (uses all 6 non-pipe Bin cards across Turns 1–3). */
const HINT3_ARMORED_CENTER: Placement[][] = [
  [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
  [at("armor_block", 2, 0), at("retaliation_core", 2, 4)],
  [at("capacitor", 2, 3), at("rail_cannon", 2, 2)],
];

/** Safe-column sibling build (dodges the Cryo column without Armor Block). */
const SAFE_FLANK_BUILD: Placement[][] = [
  [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
  [at("retaliation_core", 3, 4)],
  [at("capacitor", 3, 3), at("rail_cannon", 3, 2)],
];

describe("Arc 4 · Level 5 — Return Fire (Veteran Rev. 3)", () => {
  describe("1. Structural, honest rivalTwin hardware & landmark hints", () => {
    it("exports required metadata, M 5×5 board, lean Bin, and legal initial placement", () => {
      expect(ARC4_L05_RETURN_FIRE.id).toBe("arc4-05-return-fire");
      expect(ARC4_L05_RETURN_FIRE.name).toBe("Return Fire");
      expect(ARC4_L05_RETURN_FIRE.subtitle).toBe("Block the chip, bank the blow");
      expect(ARC4_L05_RETURN_FIRE.difficulty).toBe(2);
      expect(ARC4_L05_RETURN_FIRE.arcId).toBe("arc-4");
      expect(ARC4_L05_RETURN_FIRE.levelIndex).toBe(5);
      expect(ARC4_L05_RETURN_FIRE.levelKind).toBe("intro");
      expect(ARC4_L05_RETURN_FIRE.boardWidth).toBe(5);
      expect(ARC4_L05_RETURN_FIRE.boardHeight).toBe(5);

      const state = freshState();
      expect(state.player.board.pieces).toHaveLength(ARC4_L05_RETURN_FIRE.playerStarterPieces.length);
      expect(state.enemy.board.pieces).toHaveLength(ARC4_L05_RETURN_FIRE.enemyInitialPieces.length);
      expect(state.tray.map((t) => t.defId)).toEqual(ARC4_L05_RETURN_FIRE.playerTrayDefIds);
      expect(ARC4_L05_RETURN_FIRE.playerTrayDefIds).toContain("retaliation_core");
      expect(ARC4_L05_RETURN_FIRE.playerTrayDefIds).toContain("capacitor");
      expect(ARC4_L05_RETURN_FIRE.playerTrayDefIds).toContain("rail_cannon");
      expect(ARC4_L05_RETURN_FIRE.playerTrayDefIds).toContain("aegis_clamp");
      expect(ARC4_L05_RETURN_FIRE.playerTrayDefIds).toContain("booster_coil");
      expect(ARC4_L05_RETURN_FIRE.playerTrayDefIds).toContain("armor_block");
    });

    it("uses 100% honest rivalTwin hardware ONLY and includes enemy_fuse_cannon & enemy_cryo", () => {
      const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const enemyDefIds = ARC4_L05_RETURN_FIRE.enemyInitialPieces.map((p) => p.defId);

      expect(enemyDefIds).toContain("enemy_fuse_cannon");
      expect(enemyDefIds).toContain("enemy_cryo");
      for (const defId of enemyDefIds) {
        expect(honestTwins.has(defId), `Rival piece "${defId}" must be an honest twin in PLAYER_TO_ENEMY_TWIN`).toBe(
          true,
        );
      }
      // Explicitly forbid rival-only / legacy non-twin hardware.
      expect(enemyDefIds).not.toContain("enemy_boost_cryo");
      expect(enemyDefIds).not.toContain("enemy_core_doubler");
      expect(enemyDefIds).not.toContain("enemy_slow_emitter");
      expect(enemyDefIds).not.toContain("enemy_accumulator");
    });

    it("provides 3 plain landmark-based hints with ZERO (x, y) coordinates, compass words, or Time Spine references", () => {
      const hints = ARC4_L05_RETURN_FIRE.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const text of [...hints, ARC4_L05_RETURN_FIRE.description]) {
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\b/);
        expect(text).not.toMatch(/\bspine\b/i);
      }
    });

    it("The Brawler runs cleanly (zero spills, zero clashes) with even-tick 4-dmg chip starting tick 6, 6-dmg Hammer on 5,9,13,17,21, col-2 Cryo on 4,8,12,16,20, and Shutter (⛨ 16 even / ⛨ 8 odd-3) on all non-Hammer ticks ≥ 6", () => {
      // Run with a shield-only player so we observe The Brawler across 21 full ticks!
      const run = play([[at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)]]);
      expect(run.rivalClashes).toEqual([]);
      expect(run.rivalSpills).toEqual([]);

      expect(run.rivalCryoTicks).toEqual([4, 8, 12, 16, 20]);

      const hammers = run.rivalHits.filter((h) => h.x === 1 && h.y === 3);
      const chips = run.rivalHits.filter((h) => h.x === 4 && h.y === 4);
      expect(hammers.map((h) => ({ tick: h.tick, raw: h.raw }))).toEqual([
        { tick: 5, raw: 6 },
        { tick: 9, raw: 6 },
        { tick: 13, raw: 6 },
        { tick: 17, raw: 6 },
        { tick: 21, raw: 6 },
      ]);
      expect(chips.map((h) => ({ tick: h.tick, raw: h.raw }))).toEqual([
        { tick: 6, raw: 4 },
        { tick: 8, raw: 4 },
        { tick: 10, raw: 4 },
        { tick: 12, raw: 4 },
        { tick: 14, raw: 4 },
        { tick: 16, raw: 4 },
        { tick: 18, raw: 4 },
        { tick: 20, raw: 4 },
      ]);

      for (let tick = 6; tick <= run.ticks; tick++) {
        const expectedShield = tick % 4 === 1 ? 0 : tick % 2 === 0 ? 16 : 8;
        expect(run.rivalShieldsByTick.get(tick) ?? 0, `Rival Shutter on tick ${tick}`).toBe(expectedShield);
      }
    });
  });

  describe("2. Passive, turtle, zero-shield, naive, Cryo-suppressed, no-Retaliation & dump builds all lose", () => {
    it("passive play loses quickly on tick 12 with zero damage dealt", () => {
      const run = play([]);
      expect(run.final.outcome).toBe("defeat");
      expect(run.ticks).toBe(12);
      expect(run.final.player.hp).toBe(0);
      expect(run.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);
    });

    it("full turtling (shield-only OR banking Capacitor into Aegis Clamp to block the Hammer beat) loses", () => {
      // Variant A: pure chip-blocking turtle with no offense dies to 5 Hammers on tick 21.
      const shieldOnly = play([[at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)]]);
      expect(shieldOnly.final.outcome).toBe("defeat");
      expect(shieldOnly.ticks).toBe(21);
      expect(shieldOnly.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);

      // Variant B: banking Pulse → Booster → Capacitor → Aegis Clamp (placed Turn 4 so its 3-tick delay aligns
      // with the Hammer beat) raises ⛨ 8 on tick 9, blocking the entire 6-dmg Hammer so Retaliation Core never
      // fires on the Hammer beat — bleeds out to chip and loses!
      const blockHammerTurtle = play([
        [],
        [],
        [],
        [at("booster_coil", 0, 3), at("capacitor", 0, 2)],
        [at("aegis_clamp", 0, 1)],
        [at("retaliation_core", 3, 4)],
      ]);
      expect(blockHammerTurtle.final.outcome).toBe("defeat");
      const tick9Hammer = blockHammerTurtle.rivalHits.find((h) => h.tick === 9 && h.x === 1);
      expect(tick9Hammer).toMatchObject({ raw: 6, blocked: 6, hpLoss: 0 });
      expect(blockHammerTurtle.retaliationProduces.filter((p) => p.tick === 9)).toEqual([]);

      // Variant C: over-shielding odd beats (Pulse → Booster → Elbow → Clamp = ⛨ 4 on odd ticks) shrinks the Hammer
      // to 2 HP while missing all even-tick chip → loses cleanly.
      const oddOvershield = play([
        [at("booster_coil", 0, 3), at("elbow_pipe", 0, 2, 0)],
        [at("aegis_clamp", 1, 2, 1), at("capacitor", 3, 3)],
        [at("retaliation_core", 3, 4)],
        [at("rail_cannon", 3, 2)],
      ]);
      expect(oddOvershield.final.outcome).toBe("defeat");
      expect(oddOvershield.final.enemy.hp).toBeGreaterThan(0);
    });

    it("zero shielding (ignoring side chip) bleeds out and loses — including Astra's 4-card Booster-Retaliation gun & delayed Retaliation Core", () => {
      // Standard zero-shield: T5 Hammer + T6 chip fires 10 on tick 9, then T8+T9+T10 fires into ⛨ 16 Even Shutter on tick 12 → defeat on tick 12!
      const noShield = play([
        [at("retaliation_core", 3, 4)],
        [at("capacitor", 3, 3), at("rail_cannon", 3, 2)],
      ]);
      expect(noShield.final.outcome).toBe("defeat");
      expect(noShield.ticks).toBe(12);
      expect(noShield.final.enemy.hp).toBeGreaterThan(0);

      // Delayed Turn-5 Retaliation fires 10 on tick 9, then bleeds out on tick 12!
      const delayedNoShield = play([
        [],
        [],
        [],
        [at("capacitor", 3, 3), at("rail_cannon", 3, 2)],
        [at("retaliation_core", 3, 4)],
      ]);
      expect(delayedNoShield.final.outcome).toBe("defeat");
      expect(delayedNoShield.ticks).toBe(12);
      expect(delayedNoShield.final.enemy.hp).toBe(8);

      // Astra regression #1: 4-card zero-shield gun (Retaliation → Booster → Capacitor → Cannon)
      // starts its fuse on T5 Hammer and dumps 14 into the ⛨ 16 T10 Even Shutter for 0 dmg, then dies on tick 12!
      const astra4CardZeroShield = play([
        [at("retaliation_core", 3, 3)],
        [at("booster_coil", 3, 2), at("capacitor", 3, 1)],
        [at("rail_cannon", 3, 0)],
      ]);
      expect(astra4CardZeroShield.final.outcome).toBe("defeat");
      expect(astra4CardZeroShield.ticks).toBe(12);
      expect(astra4CardZeroShield.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);

      // Armored 4-tall Col-2 variant of Retaliation → Booster → Capacitor → Cannon also dies on tick 12!
      const armoredBoosterRetal = play([
        [at("armor_block", 2, 0), at("retaliation_core", 2, 4)],
        [at("booster_coil", 2, 3), at("capacitor", 2, 2)],
        [at("rail_cannon", 2, 1)],
      ]);
      expect(armoredBoosterRetal.final.outcome).toBe("defeat");
      expect(armoredBoosterRetal.ticks).toBe(12);
      expect(armoredBoosterRetal.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);

      // Delayed T6 and T8 zero-shield Retaliation → Booster → Capacitor → Cannon also die on tick 12!
      const delayedT6Booster = play([
        [],
        [],
        [],
        [at("booster_coil", 3, 3), at("capacitor", 3, 2)],
        [at("rail_cannon", 3, 1)],
        [at("retaliation_core", 3, 4)],
      ]);
      expect(delayedT6Booster.final.outcome).toBe("defeat");
      expect(delayedT6Booster.ticks).toBe(12);

      const delayedT8Booster = play([
        [],
        [],
        [],
        [at("booster_coil", 3, 3), at("capacitor", 3, 2)],
        [at("rail_cannon", 3, 1)],
        [],
        [],
        [at("retaliation_core", 3, 4)],
      ]);
      expect(delayedT8Booster.final.outcome).toBe("defeat");
      expect(delayedT8Booster.ticks).toBe(12);
    });

    it("raw Retaliation → Rail Cannon (skipping Capacitor) and pipe-delayed return bounce off the Shutter and lose", () => {
      // Direct Retaliation → Cannon (T+1 → ticks 6, 10, 14, 18): 100% blocked by ⛨ 16 Even Shutter!
      const rawReturn = play([
        [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
        [at("retaliation_core", 3, 4)],
        [at("rail_cannon", 3, 3)],
      ]);
      expect(rawReturn.final.outcome).toBe("defeat");
      expect(rawReturn.ticks).toBe(21);
      expect(rawReturn.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);
      expect(rawReturn.playerHits.map((h) => ({ tick: h.tick, raw: h.raw, blocked: h.blocked, hpLoss: h.hpLoss }))).toEqual([
        { tick: 6, raw: 6, blocked: 6, hpLoss: 0 },
        { tick: 10, raw: 6, blocked: 6, hpLoss: 0 },
        { tick: 14, raw: 6, blocked: 6, hpLoss: 0 },
        { tick: 18, raw: 6, blocked: 6, hpLoss: 0 },
      ]);

      // 1-pipe delay via Elbow Pipe (T+2 → ticks 7, 11, 15, 19): 100% blocked by ⛨ 8 Odd-3 Shutter!
      const onePipe = play([
        [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
        [at("retaliation_core", 3, 4), at("elbow_pipe", 3, 3, 0)],
        [at("rail_cannon", 4, 3, 1)],
      ]);
      expect(onePipe.final.outcome).toBe("defeat");
      expect(onePipe.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);
      expect(onePipe.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
    });

    it("unarmored Retaliation Core in the Cryo center column gets suppressed (reactive_suppressed) and loses", () => {
      // Exact Hint-3 build WITHOUT Armor Block: every Hammer beat triggers reactive_suppressed (❄⊘N)!
      const unarmoredCenter = play([
        [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
        [at("retaliation_core", 2, 4)],
        [at("capacitor", 2, 3), at("rail_cannon", 2, 2)],
      ]);
      expect(unarmoredCenter.final.outcome).toBe("defeat");
      expect(unarmoredCenter.ticks).toBe(21);
      expect(unarmoredCenter.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);
      expect(unarmoredCenter.retaliationProduces).toEqual([]);
      expect(unarmoredCenter.reactiveSuppressed).toEqual([
        { tick: 5, value: 6, x: 2, y: 4 },
        { tick: 9, value: 6, x: 2, y: 4 },
        { tick: 13, value: 6, x: 2, y: 4 },
        { tick: 17, value: 6, x: 2, y: 4 },
        { tick: 21, value: 4, x: 2, y: 4 },
      ]);

      // Column-swap check: placing Armor Block one column off at (1,0) or (3,0) still leaves col 2 suppressed!
      for (const badCol of [1, 3]) {
        const wrongArmorCol = play([
          [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
          [at("armor_block", badCol, 0), at("retaliation_core", 2, 4)],
          [at("capacitor", 2, 3), at("rail_cannon", 2, 2)],
        ]);
        expect(wrongArmorCol.final.outcome).toBe("defeat");
        expect(wrongArmorCol.reactiveSuppressed.length).toBeGreaterThanOrEqual(4);
      }

      // Contrast: an unarmored Capacitor in col 2 (fed by a safe-column Retaliation Core) keeps banking without clashing
      // — it only loses because the freeze delays its release out of the Shutter gap!
      const unarmoredCapInCryo = play([
        [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
        [at("retaliation_core", 1, 3, 1)],
        [at("capacitor", 2, 3), at("rail_cannon", 2, 2)],
      ]);
      expect(unarmoredCapInCryo.playerClashes).toEqual([]);
      expect(unarmoredCapInCryo.retaliationProduces.length).toBeGreaterThanOrEqual(3);
      expect(unarmoredCapInCryo.playerReleases.length).toBeGreaterThanOrEqual(3);
      expect(unarmoredCapInCryo.final.outcome).toBe("defeat");
    });

    it("no-Retaliation Pulse/Booster/Capacitor builds and live rewires all lose cleanly", () => {
      // Direct Pulse → Rail Cannon: dies on tick 12 with rival still healthy.
      const directPulse = play([[at("rail_cannon", 0, 3)]]);
      expect(directPulse.final.outcome).toBe("defeat");
      expect(directPulse.ticks).toBe(12);
      expect(directPulse.final.enemy.hp).toBeGreaterThan(0);

      // Boosted odd-tick Pulse → Booster → Elbow → Cannon (4 on ticks 5, 9): deals only 8 < 18, dies on tick 12.
      const boostedPulse = play([
        [at("booster_coil", 0, 3), at("elbow_pipe", 0, 2, 0)],
        [at("rail_cannon", 1, 2, 1)],
      ]);
      expect(boostedPulse.final.outcome).toBe("defeat");
      expect(boostedPulse.ticks).toBe(12);
      expect(boostedPulse.final.enemy.hp).toBe(10);

      // Banked Pulse → Booster → Capacitor → Cannon (8 on ticks 7, 11): blocked by ⛨ 8 Odd-3 Shutter!
      const bankedBoostedPulse = play([
        [at("booster_coil", 0, 3), at("capacitor", 0, 2)],
        [at("rail_cannon", 0, 1)],
      ]);
      expect(bankedBoostedPulse.final.outcome).toBe("defeat");
      expect(bankedBoostedPulse.ticks).toBe(12);
      expect(bankedBoostedPulse.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);

      // Live rewire attempt: T1 Pulse → Cannon (hits 2 on tick 3), T4 move Cannon + place Elbow + Cap (hits 4 on tick 9) → 6 < 18, dies on tick 12!
      const liveRewire = play([[at("rail_cannon", 0, 3)]], {
        4: (s) => {
          const cannon = s.player.board.pieces.find((p) => p.defId === "rail_cannon")!;
          const moved = movePiece(s, PIECE_DEFS, cannon.instanceId, 1, 2, 0);
          expect(moved.ok).toBe(true);
          let st = place(moved.state, at("elbow_pipe", 0, 3, 0));
          st = place(st, at("capacitor", 1, 3, 0));
          return st;
        },
      });
      expect(liveRewire.final.outcome).toBe("defeat");
      expect(liveRewire.ticks).toBe(12);
      expect(liveRewire.retaliationProduces).toEqual([]);
      expect(liveRewire.final.enemy.hp).toBeGreaterThan(0);
    });

    it("dump test: wiring every Bin card plausibly into either lane — including Astra's 7-card Booster-Retaliation dump — breaks timing and loses", () => {
      // Plausible dump A: wire all 7 cards, routing Elbow Pipe into the shield lane → shifts shield to ODD ticks,
      // leaking even-tick chip into Retaliation Core and firing straight into the ⛨ 16 Even Shutter!
      const dumpElbowIntoShield = play([
        [at("booster_coil", 0, 3), at("elbow_pipe", 0, 2, 0)],
        [at("aegis_clamp", 1, 2, 1), at("armor_block", 2, 0)],
        [at("retaliation_core", 2, 4)],
        [at("capacitor", 2, 3), at("rail_cannon", 2, 2)],
      ]);
      expect(dumpElbowIntoShield.final.tray).toHaveLength(0);
      expect(dumpElbowIntoShield.final.outcome).toBe("defeat");
      expect(dumpElbowIntoShield.final.enemy.hp).toBeGreaterThan(0);

      // Plausible dump B: wire all 7 cards, routing Elbow Pipe into the Retaliation lane → delays every banked
      // return from T+4 to T+5 (ticks 10, 14, 18), bouncing off the ⛨ 16 Even Shutter for 0 damage!
      const dumpElbowIntoReturn = play([
        [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
        [at("armor_block", 2, 0), at("retaliation_core", 1, 4)],
        [at("elbow_pipe", 1, 3, 0), at("capacitor", 2, 3)],
        [at("rail_cannon", 2, 2)],
      ]);
      expect(dumpElbowIntoReturn.final.tray).toHaveLength(0);
      expect(dumpElbowIntoReturn.final.outcome).toBe("defeat");
      expect(dumpElbowIntoReturn.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);

      // Astra regression #2 (7-card dump on Booster-Retaliation chassis + Elbow→Clamp partial ⛨ 2 shield):
      // T10 volley (12) bounces off ⛨ 16 Even Shutter for 0 dmg; T13 volley (16 < 18) leaves Brawler at 2 HP; dies on T14!
      const astra7CardDump = play([
        [at("retaliation_core", 3, 3), at("armor_block", 2, 0)],
        [at("booster_coil", 3, 2), at("capacitor", 3, 1)],
        [at("rail_cannon", 3, 0), at("aegis_clamp", 1, 3, 1)],
        [at("elbow_pipe", 0, 3, 0)],
      ]);
      expect(astra7CardDump.final.tray).toHaveLength(0);
      expect(astra7CardDump.final.outcome).toBe("defeat");
      expect(astra7CardDump.ticks).toBe(14);
      expect(astra7CardDump.final.enemy.hp).toBe(2);

      // Astra 7-card dump verbatim coordinates (unconnected Elbow/Clamp) also dies on tick 12 with Brawler at full HP!
      const astra7CardVerbatim = play([
        [at("retaliation_core", 3, 3), at("armor_block", 2, 0)],
        [at("booster_coil", 3, 2), at("capacitor", 3, 1)],
        [at("rail_cannon", 3, 0), at("aegis_clamp", 1, 2, 1)],
        [at("elbow_pipe", 0, 2, 0)],
      ]);
      expect(astra7CardVerbatim.final.tray).toHaveLength(0);
      expect(astra7CardVerbatim.final.outcome).toBe("defeat");
      expect(astra7CardVerbatim.ticks).toBe(12);
      expect(astra7CardVerbatim.final.enemy.hp).toBe(ARC4_L05_RETURN_FIRE.enemyMaxHp);

      // Optimized 7-card dump placing Elbow+Clamp on Turn 1 still dies on tick 14 with Brawler at 2 HP!
      const opt7CardDump = play([
        [at("elbow_pipe", 0, 3, 0), at("aegis_clamp", 1, 3, 1)],
        [at("armor_block", 2, 0), at("retaliation_core", 3, 4)],
        [at("booster_coil", 3, 3), at("capacitor", 3, 2)],
        [at("rail_cannon", 3, 1)],
      ]);
      expect(opt7CardDump.final.tray).toHaveLength(0);
      expect(opt7CardDump.final.outcome).toBe("defeat");
      expect(opt7CardDump.ticks).toBe(14);
      expect(opt7CardDump.final.enemy.hp).toBe(2);
    });
  });

  describe("3. Literal Hint-3 turn-by-turn win & sibling wins", () => {
    it("Hint-3 Armored Center contraption wins cleanly on tick 17 with 4/28 HP, zero clashes, blocked chip, and real Retaliation + Capacitor events", () => {
      const run = play(HINT3_ARMORED_CENTER);

      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(17);
      expect(run.ticks).toBeGreaterThanOrEqual(14);
      expect(run.ticks).toBeLessThanOrEqual(20);
      expect(run.final.player.hp).toBe(4);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.playerClashes).toEqual([]);
      expect(run.rivalClashes).toEqual([]);
      expect(run.rivalSpills).toEqual([]);
      expect(run.reactiveSuppressed).toEqual([]);

      // Armor Block stops every Cryo beam down col 2 (ticks 4, 8, 12, 16)
      expect(run.armorStops).toEqual([
        { tick: 4, targetX: 2, targetY: 0 },
        { tick: 8, targetX: 2, targetY: 0 },
        { tick: 12, targetX: 2, targetY: 0 },
        { tick: 16, targetX: 2, targetY: 0 },
      ]);

      // Partial shield blocks 100% of even-tick 4-dmg side chip (ticks 6, 8, 10, 12, 14, 16) while leaving Hammer ticks unshielded
      const chipHits = run.rivalHits.filter((h) => h.x === 4 && h.y === 4);
      expect(chipHits).toHaveLength(6);
      for (const chip of chipHits) {
        expect(chip.raw).toBe(4);
        expect(chip.blocked).toBe(4);
        expect(chip.hpLoss).toBe(0);
      }
      const hammerHits = run.rivalHits.filter((h) => h.x === 1 && h.y === 3);
      expect(hammerHits.map((h) => ({ tick: h.tick, raw: h.raw, blocked: h.blocked, hpLoss: h.hpLoss }))).toEqual([
        { tick: 5, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 9, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 13, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 17, raw: 6, blocked: 0, hpLoss: 6 },
      ]);

      // Real Retaliation Core productions on Hammer ticks 5, 9, 13, 17
      expect(run.retaliationProduces).toEqual([
        { tick: 5, value: 6, x: 2, y: 4 },
        { tick: 9, value: 6, x: 2, y: 4 },
        { tick: 13, value: 6, x: 2, y: 4 },
        { tick: 17, value: 6, x: 2, y: 4 },
      ]);

      // Real Capacitor releases on ticks 8, 12, 16
      expect(run.playerReleases).toEqual([
        { tick: 8, value: 6, x: 2, y: 3 },
        { tick: 12, value: 6, x: 2, y: 3 },
        { tick: 16, value: 6, x: 2, y: 3 },
      ]);

      // Unblocked lethal damage squarely through the ⛨ 0 Shutter gaps on ticks 9, 13, 17
      expect(run.playerHits.map((h) => ({ tick: h.tick, raw: h.raw, blocked: h.blocked, hpLoss: h.hpLoss }))).toEqual([
        { tick: 9, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 13, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 17, raw: 6, blocked: 0, hpLoss: 6 },
      ]);
    });

    it("sibling win: building Retaliation → Capacitor → Cannon in a safe non-Cryo column (without Armor Block) also wins on tick 17", () => {
      for (const safeCol of [1, 3, 4]) {
        const run = play([
          [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
          [at("retaliation_core", safeCol, 4)],
          [at("capacitor", safeCol, 3), at("rail_cannon", safeCol, 2)],
        ]);
        expect(run.final.outcome).toBe("victory");
        expect(run.ticks).toBe(17);
        expect(run.final.player.hp).toBe(4);
        expect(run.playerClashes).toEqual([]);
      }
    });

    it("sibling win: Retaliation Core in safe col 1 feeding East into armored Capacitor in col 2 (and rotatePiece mid-build) wins cleanly", () => {
      const run = play(
        [
          [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
          [at("armor_block", 2, 0), at("retaliation_core", 1, 3, 1)],
          [at("capacitor", 2, 3), at("rail_cannon", 2, 2, 1)],
        ],
        {
          4: (s) => {
            const cannon = s.player.board.pieces.find((p) => p.defId === "rail_cannon")!;
            const rotated = rotatePiece(s, PIECE_DEFS, cannon.instanceId, 3);
            expect(rotated.ok).toBe(true);
            return rotated.ok ? rotated.state : s;
          },
        },
      );
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(17);
      expect(run.final.player.hp).toBe(4);
      expect(run.playerClashes).toEqual([]);
    });

    it("order-flexible turns: building the Retaliation column on Turn 1 and the Partial Shield on Turn 2 also wins on tick 17", () => {
      const run = play([
        [at("armor_block", 2, 0), at("retaliation_core", 2, 4)],
        [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
        [at("capacitor", 2, 3), at("rail_cannon", 2, 2)],
      ]);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(17);
      expect(run.final.player.hp).toBe(4);
      expect(run.playerClashes).toEqual([]);
    });
  });

  describe("4. Strict single-card deletion audit on EVERY non-pipe Bin card", () => {
    it("deleting ANY single non-pipe card from the Hint-3 Armored Center build turns victory into defeat", () => {
      const nonPipeBin = ARC4_L05_RETURN_FIRE.playerTrayDefIds.filter(
        (id) => id !== "straight_pipe" && id !== "elbow_pipe",
      );
      expect(nonPipeBin).toEqual([
        "retaliation_core",
        "capacitor",
        "rail_cannon",
        "aegis_clamp",
        "booster_coil",
        "armor_block",
      ]);

      // Baseline wins cleanly on tick 17 using all 6 non-pipe cards.
      const baseline = play(HINT3_ARMORED_CENTER);
      expect(baseline.final.outcome).toBe("victory");
      expect(baseline.ticks).toBe(17);

      // Helper: strip one card from HINT3_ARMORED_CENTER (and adapt routing where a deleted intermediate tile leaves a gap).
      const dropCard = (dropId: string): Placement[][] =>
        HINT3_ARMORED_CENTER.map((turn) => turn.filter((p) => p.defId !== dropId));

      // 1. Delete retaliation_core → 0 damage dealt → defeat on tick 21.
      expect(play(dropCard("retaliation_core")).final.outcome).toBe("defeat");

      // 2. Delete capacitor (even re-wiring Retaliation straight into Rail Cannon) → bounces off Shutter → defeat on tick 21.
      const dropCapacitor = play([
        [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
        [at("armor_block", 2, 0), at("retaliation_core", 2, 4)],
        [at("rail_cannon", 2, 3)],
      ]);
      expect(dropCapacitor.final.outcome).toBe("defeat");

      // 3. Delete rail_cannon → 0 damage dealt → defeat on tick 21.
      expect(play(dropCard("rail_cannon")).final.outcome).toBe("defeat");

      // 4. Delete aegis_clamp → zero shielding → bleeds out on tick 12.
      expect(play(dropCard("aegis_clamp")).final.outcome).toBe("defeat");

      // 5. Delete booster_coil (even replacing it with Elbow Pipe for ⛨ 2 even-tick shield!) → 2 chip leaks every
      // even tick, tripping Retaliation early into the closed Shutter → defeat on tick 14!
      const dropBoosterWithPipeFallback = play([
        [at("elbow_pipe", 0, 3, 0), at("aegis_clamp", 1, 3, 1)],
        [at("armor_block", 2, 0), at("retaliation_core", 2, 4)],
        [at("capacitor", 2, 3), at("rail_cannon", 2, 2)],
      ]);
      expect(dropBoosterWithPipeFallback.final.outcome).toBe("defeat");

      // 6. Delete armor_block → Cryo suppresses Retaliation Core on every Hammer beat (reactive_suppressed) → defeat on tick 21!
      const dropArmor = play(dropCard("armor_block"));
      expect(dropArmor.final.outcome).toBe("defeat");
      expect(dropArmor.reactiveSuppressed.length).toBeGreaterThanOrEqual(4);

      // Confirm sibling Safe Flank build also exists as a genuine column-dodge alternative.
      expect(play(SAFE_FLANK_BUILD).final.outcome).toBe("victory");
    });
  });
});
