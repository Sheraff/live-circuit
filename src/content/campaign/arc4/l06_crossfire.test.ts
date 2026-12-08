import { describe, expect, it } from "vitest";
import { movePiece, placePiece, rotatePiece } from "../../../engine/actions";
import { getFootprint } from "../../../engine/geometry";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L06_CROSSFIRE, CROSSFIRE_RELOCATE_TURN } from "./l06_crossfire";

const HORIZON = 45;

type SiphonTapEvent = Extract<TickEvent, { type: "siphon_tap" }>;
type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;
type BeamReflectEvent = Extract<TickEvent, { type: "beam_reflect" }>;
type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type ProduceEvent = Extract<TickEvent, { type: "produce" }>;
type ShieldEvent = Extract<TickEvent, { type: "shield" }>;
type OrbSpillEvent = Extract<TickEvent, { type: "orb_spill" }>;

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

interface RunLog {
  final: CombatState;
  ticks: number;
  events: Array<{ tick: number; event: TickEvent }>;
  playerClashes: number;
  rivalClashes: number;
  rivalSpills: Array<{ tick: number; event: OrbSpillEvent }>;
  playerTaps: Array<{ tick: number; event: SiphonTapEvent }>;
  playerSlowHits: Array<{ tick: number; event: SlowHitEvent }>;
  rivalSlowHits: Array<{ tick: number; event: SlowHitEvent }>;
  reflections: Array<{ tick: number; event: BeamReflectEvent }>;
  playerHits: Array<{ tick: number; event: DamageEvent }>;
  rivalHits: Array<{ tick: number; event: DamageEvent }>;
  playerShields: Array<{ tick: number; event: ShieldEvent }>;
  rivalOverflows: Array<{ tick: number; event: ProduceEvent }>;
  usedDefIds: Set<string>;
}

function dropFromTray(state: CombatState, p: Placement, used?: Set<string>): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" left in Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot ?? 0, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  used?.add(p.defId);
  return res.state;
}

function runEncounter(
  enc: EncounterDefinition = ARC4_L06_CROSSFIRE,
  onTurn?: (state: CombatState, used: Set<string>) => CombatState,
): RunLog {
  let state = createCombatState(enc, PIECE_DEFS);
  const usedDefIds = new Set<string>();
  const log: RunLog = {
    final: state,
    ticks: 0,
    events: [],
    playerClashes: 0,
    rivalClashes: 0,
    rivalSpills: [],
    playerTaps: [],
    playerSlowHits: [],
    rivalSlowHits: [],
    reflections: [],
    playerHits: [],
    rivalHits: [],
    playerShields: [],
    rivalOverflows: [],
    usedDefIds,
  };

  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    if (onTurn) state = onTurn(state, usedDefIds);
    const tick = state.turn;
    const res = stepTick(state, PIECE_DEFS, enc);
    log.ticks = tick;
    for (const event of res.events) {
      log.events.push({ tick, event });
      if (event.type === "orb_clash") {
        if (event.side === "player") log.playerClashes++;
        else log.rivalClashes++;
      } else if (event.type === "orb_spill" && event.side === "enemy") {
        log.rivalSpills.push({ tick, event });
      } else if (event.type === "siphon_tap" && event.receiverSide === "player") {
        log.playerTaps.push({ tick, event });
      } else if (event.type === "slow_hit") {
        if (event.sourceSide === "player") log.playerSlowHits.push({ tick, event });
        else log.rivalSlowHits.push({ tick, event });
      } else if (event.type === "beam_reflect") {
        log.reflections.push({ tick, event });
      } else if (event.type === "damage") {
        if (event.sourceSide === "player") log.playerHits.push({ tick, event });
        else log.rivalHits.push({ tick, event });
      } else if (event.type === "shield" && event.side === "player") {
        log.playerShields.push({ tick, event });
      } else if (event.type === "produce" && event.side === "enemy" && event.source === "overflow") {
        log.rivalOverflows.push({ tick, event });
      }
    }
    state = res.nextState;
  }

  log.final = state;
  return log;
}

function playSchedule(
  byTurn: Placement[][],
  extraActions?: Record<number, (state: CombatState, used: Set<string>) => CombatState>,
  enc: EncounterDefinition = ARC4_L06_CROSSFIRE,
): RunLog {
  return runEncounter(enc, (state, used) => {
    let s = state;
    const todo = byTurn[s.turn - 1];
    if (todo) {
      for (const p of todo) s = dropFromTray(s, p, used);
    }
    const act = extraActions?.[s.turn];
    if (act) s = act(s, used);
    return s;
  });
}

/**
 * BUILD 1 — Static `Hijack Cannon` + Dual-Column Guard (Hint 3 verbatim, 0 live edits):
 *   T1 (4M): Reflector (2,0) [3M] + Straight Pipe (1,3) [1M]
 *   T2 (4M): Hijack Cannon (1,2, rot 0, flip=true) [4M] → Siphon (1,2) on Hammer, Cannon (0,2) in SAFE Col 0!
 *   T3 (4M): Booster Coil (3,3) [2M] + Rail Cannon (3,2) [2M] → crushes ⛨ 4 Wall on even ticks (0 Overflow!)
 *   T4 (1M): Armor Block (3,0) [1M] → stops Turn-9 relocated Cryo down Col 3!
 */
const BUILD_1_STATIC_HIJACK: Placement[][] = [
  [at("reflector", 2, 0, 0), at("straight_pipe", 1, 3, 0)],
  [at("hijack_cannon", 1, 2, 0, true)],
  [at("booster_coil", 3, 3, 0), at("rail_cannon", 3, 2, 0)],
  [at("armor_block", 3, 0, 0)],
];

/**
 * BUILD 2 — Adaptive 1-Edit Reflector Slide on Turn 9 (skips Armor Block entirely):
 *   Reflector (2,0) bounces Phase-1 Cryo onto The Duelist's Center Jab, then slides cleanly to (3,0)
 *   on Turn 9 when Cryo relocates (Reflector never freezes!) to guard Col 3 AND bounce Phase-2 Cryo
 *   onto The Duelist's Wall & Overflow Core.
 */
const BUILD_2_ADAPTIVE_SCHEDULE: Placement[][] = [
  [at("reflector", 2, 0, 0), at("straight_pipe", 1, 3, 0)],
  [at("hijack_cannon", 1, 2, 0, true)],
  [at("booster_coil", 3, 3, 0), at("rail_cannon", 3, 2, 0)],
];

/**
 * BUILD 3A — Primitive `Siphon` → `Aegis Clamp` + Odd-Tick Boosted Cannon (NO `Hijack Cannon`!):
 *   Steals every 6-orb Hammer on even ticks → converts straight into ⛨ 6 Shield on odd ticks (blocking
 *   100% of Center Jab + Overflow!), while right Core bends via Elbow Pipe into an odd-tick 4-dmg Cannon!
 *   T1 (4M): Straight Pipe (1,3) [1M] + Siphon (1,2, flip: S→W) [3M]
 *   T2 (4M): Aegis Clamp (0,2, rot 3: in E) [2M] + Booster Coil (3,3) [2M]
 *   T3 (4M): Elbow Pipe (3,2, rot 0: S→E) [1M] + Rail Cannon (4,2, rot 1: in W) [2M] + Armor Block (3,0) [1M]
 */
const BUILD_3A_SIPHON_CLAMP: Placement[][] = [
  [at("straight_pipe", 1, 3, 0), at("siphon", 1, 2, 0, true)],
  [at("aegis_clamp", 0, 2, 3), at("booster_coil", 3, 3, 0)],
  [at("elbow_pipe", 3, 2, 0), at("rail_cannon", 4, 2, 1), at("armor_block", 3, 0, 0)],
];

/**
 * BUILD 3B — Primitive `Siphon` → `Booster Coil` → `Rail Cannon` + `Cryo Rail` (NO `Hijack Cannon`!):
 *   Steals 6-orb Hammers on even ticks → boosts to 8 damage across row 2 (`Siphon (1,2) → Booster (2,2) →
 *   Cannon (3,2)`), crushing the ⛨ 4 Wall (0 Overflow!) while dealing 4 net dmg every 2 ticks, AND right
 *   Core bends into `Cryo Rail (2,3)` to continuously freeze The Duelist's 4-dmg Center Jab all fight!
 *   T1 (4M): Reflector (2,0) [3M] + Straight Pipe (1,3) [1M]
 *   T2 (4M): Siphon (1,2, rot 0: S→E) [3M] + Elbow Pipe (3,3, rot 0, flip: S→W) [1M]
 *   T3 (4M): Booster Coil (2,2, rot 1: W→E) [2M] + Rail Cannon (3,2, rot 1: W:in) [2M]
 *   T4 (3M): Cryo Rail (2,3, rot 3: E:in) [2M] + Armor Block (3,0) [1M]
 */
const BUILD_3B_SIPHON_BOOSTER_CRYO: Placement[][] = [
  [at("reflector", 2, 0, 0), at("straight_pipe", 1, 3, 0)],
  [at("siphon", 1, 2, 0, false), at("elbow_pipe", 3, 3, 0, true)],
  [at("booster_coil", 2, 2, 1), at("rail_cannon", 3, 2, 1)],
  [at("cryo_rail", 2, 3, 3), at("armor_block", 3, 0, 0)],
];

describe("Arc 4 · Level 6 — Crossfire ★ (Rev. 3)", () => {
  describe("1. Structural, honest rivalTwin hardware & landmark hints", () => {
    it("exports required metadata, M 5×5 board, lean 10-card Bin, and hijack_cannon debut", () => {
      expect(ARC4_L06_CROSSFIRE.id).toBe("arc4-06-crossfire");
      expect(ARC4_L06_CROSSFIRE.name).toBe("Crossfire");
      expect(ARC4_L06_CROSSFIRE.subtitle).toBe("Fight their machine");
      expect(ARC4_L06_CROSSFIRE.difficulty).toBe(3);
      expect(ARC4_L06_CROSSFIRE.arcId).toBe("arc-4");
      expect(ARC4_L06_CROSSFIRE.levelIndex).toBe(6);
      expect(ARC4_L06_CROSSFIRE.levelKind).toBe("mid");
      expect(ARC4_L06_CROSSFIRE.boardWidth).toBe(5);
      expect(ARC4_L06_CROSSFIRE.boardHeight).toBe(5);
      expect(ARC4_L06_CROSSFIRE.playerTrayDefIds).toHaveLength(10);
      expect(ARC4_L06_CROSSFIRE.playerTrayDefIds).toContain("hijack_cannon");
      expect(ARC4_L06_CROSSFIRE.playerTrayDefIds).toContain("siphon");
    });

    it("uses 100% honest rivalTwin hardware ONLY and features enemy_overflow_core + relocating enemy_cryo", () => {
      const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const forbiddenLegacy = new Set([
        "enemy_core_doubler",
        "enemy_boost_cryo",
        "enemy_slow_emitter",
        "enemy_accumulator",
      ]);

      const initialDefIds = ARC4_L06_CROSSFIRE.enemyInitialPieces.map((p) => p.defId);
      const scriptedDefIds = ARC4_L06_CROSSFIRE.scriptedEvents
        .filter((e) => e.action.type === "place_piece")
        .map((e) => (e.action.type === "place_piece" ? e.action.piece.defId : ""));

      for (const defId of [...initialDefIds, ...scriptedDefIds]) {
        expect(PIECE_DEFS[defId], `Unknown enemy defId "${defId}"`).toBeDefined();
        expect(honestTwins.has(defId), `Enemy piece "${defId}" is not an honest rivalTwin`).toBe(true);
        expect(forbiddenLegacy.has(defId), `Forbidden legacy enemy piece "${defId}"`).toBe(false);
      }

      expect(initialDefIds).toContain("enemy_overflow_core");
      expect(initialDefIds).toContain("enemy_cryo");
      expect(scriptedDefIds).toContain("enemy_cryo");
    });

    it("has valid footprints and cleanly relocates 100% unloaded Cryo pieces on Turn 9 (both passive & reflected)", () => {
      const state0 = createCombatState(ARC4_L06_CROSSFIRE, PIECE_DEFS);
      expect(state0.enemy.board.pieces).toHaveLength(ARC4_L06_CROSSFIRE.enemyInitialPieces.length);

      const seen = new Set<string>();
      for (const piece of state0.enemy.board.pieces) {
        const def = PIECE_DEFS[piece.defId];
        for (const c of getFootprint(def, piece.x, piece.y, piece.rotation, Boolean(piece.flipped))) {
          expect(c.x).toBeGreaterThanOrEqual(0);
          expect(c.x).toBeLessThan(ARC4_L06_CROSSFIRE.boardWidth);
          expect(c.y).toBeGreaterThanOrEqual(0);
          expect(c.y).toBeLessThan(ARC4_L06_CROSSFIRE.boardHeight);
          const key = `${c.x},${c.y}`;
          expect(seen.has(key), `Duplicate enemy cell at ${key}`).toBe(false);
          seen.add(key);
        }
      }

      for (const mode of ["passive", "reflected"] as const) {
        const immortal: EncounterDefinition = { ...ARC4_L06_CROSSFIRE, playerMaxHp: 999, enemyMaxHp: 999 };
        const noScripts: EncounterDefinition = { ...immortal, scriptedEvents: [] };
        let st = createCombatState(immortal, PIECE_DEFS);
        for (let t = 1; t < CROSSFIRE_RELOCATE_TURN; t++) {
          if (mode === "reflected") {
            const todo = BUILD_1_STATIC_HIJACK[t - 1];
            if (todo) for (const p of todo) st = dropFromTray(st, p);
          }
          if (t === CROSSFIRE_RELOCATE_TURN - 1) {
            const beforeSwap = stepTick(st, PIECE_DEFS, noScripts).nextState;
            for (const ev of immortal.scriptedEvents) {
              if (ev.action.type === "remove_piece") {
                const targetId = ev.action.instanceId;
                const target = beforeSwap.enemy.board.pieces.find((p) => p.instanceId === targetId);
                expect(target, `Missing relocate target ${targetId} (${mode})`).toBeDefined();
                expect(
                  target!.cellStates.some((cs) => cs.orb !== null),
                  `Relocated piece ${targetId} still holds an orb (${mode})`,
                ).toBe(false);
              }
            }
          }
          st = stepTick(st, PIECE_DEFS, immortal).nextState;
        }
        const relocated = st.enemy.board.pieces.find((p) => p.defId === "enemy_cryo");
        expect(relocated).toBeDefined();
        expect(relocated!.x).toBe(3);
        expect(relocated!.y).toBe(1);
      }
    });

    it("provides 3 plain landmark-based hints with zero coordinates, compass words, or Time Spine references", () => {
      const hints = ARC4_L06_CROSSFIRE.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const text of [...hints, ARC4_L06_CROSSFIRE.description]) {
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b[xy]\s*=/i);
        expect(text).not.toMatch(/\bC[1-5]\b/);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\b/);
        expect(text).not.toMatch(/\bspine\b/i);
      }
    });
  });

  describe("2. Passive play, naive races, wrong Hijack flip & mandatory Dump Tests all lose", () => {
    it("gives 2 grace ticks and defeats passive play cleanly with zero rival clashes or spills", () => {
      const log = runEncounter();
      const earlyHits = log.rivalHits.filter((h) => h.tick <= 2);
      expect(earlyHits).toHaveLength(0);
      expect(log.final.outcome).toBe("defeat");
      expect(log.final.enemy.hp).toBe(ARC4_L06_CROSSFIRE.enemyMaxHp);
      expect(log.rivalClashes).toBe(0);
      expect(log.rivalSpills).toHaveLength(0);
      expect(log.rivalOverflows.length).toBeGreaterThan(0);
    });

    it("defeats a naive raw-gun race ignoring Hammer theft and Cryo", () => {
      const log = playSchedule([
        [at("booster_coil", 1, 3), at("rail_cannon", 1, 2)],
        [at("aegis_clamp", 3, 3)],
      ]);
      expect(log.final.outcome).toBe("defeat");
      expect(log.final.enemy.hp).toBeGreaterThan(20);
    });

    it("proves column-swap & 2×1 Hijack Cannon column read: mis-columned Siphon or unflipped Cannon in Cryo fails", () => {
      // Column-swap: placing Hijack Cannon's Siphon in Col 2 instead of Hammer Col 1 misses Hammers → defeat!
      const wrongCol = playSchedule([
        [at("reflector", 2, 0, 0), at("elbow_pipe", 1, 3, 0)],
        [at("hijack_cannon", 2, 2, 0, true)],
        [at("booster_coil", 3, 3, 0), at("rail_cannon", 3, 2, 0)],
        [at("armor_block", 3, 0, 0)],
      ]);
      expect(wrongCol.final.outcome).toBe("defeat");

      // Unflipped Hijack Cannon without Col-2 plating: welded Cannon cell (2,2) gets directly frozen by Phase-1 Cryo!
      const unflippedCryo = playSchedule([
        [at("straight_pipe", 1, 3, 0), at("armor_block", 3, 0, 0)],
        [at("hijack_cannon", 1, 2, 0, false)],
        [at("booster_coil", 3, 3, 0), at("rail_cannon", 3, 2, 0)],
      ]);
      expect(unflippedCryo.final.outcome).toBe("defeat");
      expect(
        unflippedCryo.rivalSlowHits.some((h) => h.event.targetX === 2 && h.event.targetY === 2 && !h.event.stoppedByArmor),
      ).toBe(true);
    });

    it("MANDATORY Dump Test (D18): plausibly placing EVERY card in the Bin loses (including full-tray 0-cards-left dumps)", () => {
      // Dump A (Full-tray all-10-cards dump — empties the ENTIRE Bin by Turn 6 and STILL LOSES!):
      // Protects survival early with Siphon → Aegis Clamp + plates, then dumps all remaining cards into
      // plausible-looking lanes — mistiming against the Wall & leaving offense disconnected/stalled!
      const dumpFullTray = playSchedule([
        [at("straight_pipe", 1, 3, 0), at("siphon", 1, 2, 0, true)],
        [at("aegis_clamp", 0, 2, 3), at("cryo_rail", 3, 3, 0)],
        [at("reflector", 2, 0, 0), at("armor_block", 3, 0, 0)],
        [at("hijack_cannon", 1, 0, 0, true)],
        [at("booster_coil", 2, 2, 0), at("rail_cannon", 2, 1, 0)],
        [at("elbow_pipe", 3, 2, 0)],
      ]);
      expect(dumpFullTray.final.tray).toHaveLength(0);
      expect(dumpFullTray.final.outcome).toBe("defeat");

      // Dump B (Kitchen-sink rush trying to wire all 10 cards from Turn 1):
      const dumpKitchenSink = playSchedule([
        [at("armor_block", 2, 0), at("siphon", 1, 3, 0, true)],
        [at("aegis_clamp", 0, 3, 3), at("booster_coil", 3, 3)],
        [at("rail_cannon", 3, 2), at("cryo_rail", 4, 3, 1)],
        [at("hijack_cannon", 1, 1, 0, false)],
        [at("reflector", 3, 0), at("straight_pipe", 0, 2)],
        [at("elbow_pipe", 3, 1)],
      ]);
      expect(dumpKitchenSink.final.outcome).toBe("defeat");

      // Dump C (Over-wired Hint-3 dump trying to plug Siphon, Clamp, Cryo & Elbow into the two starter Cores):
      const dumpOverWired = playSchedule([
        [at("reflector", 2, 0), at("straight_pipe", 1, 3)],
        [at("siphon", 1, 2, 0, false), at("armor_block", 3, 0)],
        [at("aegis_clamp", 2, 2, 1), at("cryo_rail", 3, 3)],
        [at("hijack_cannon", 1, 1, 0, true)],
        [at("booster_coil", 3, 2), at("rail_cannon", 3, 1)],
        [at("elbow_pipe", 2, 3)],
      ]);
      expect(dumpOverWired.final.outcome).toBe("defeat");
    });
  });

  describe("3. Verified winning strategies (0 player clashes)", () => {
    it("Build 1: Literal Hint-3 Static Hijack Cannon wins cleanly in 18–28 ticks with 0 clashes and hijack_cannon taps", () => {
      const log = playSchedule(BUILD_1_STATIC_HIJACK);
      expect(log.final.outcome).toBe("victory");
      expect(log.ticks).toBe(19);
      expect(log.final.player.hp).toBe(4);
      expect(log.final.enemy.hp).toBe(0);
      expect(log.playerClashes).toBe(0);
      expect(log.rivalClashes).toBe(0);
      expect(log.rivalSpills).toHaveLength(0);
      expect(log.rivalOverflows).toHaveLength(0);

      const hijack = log.final.player.board.pieces.find((p) => p.defId === "hijack_cannon")!;
      const siphonCell = getFootprint(
        PIECE_DEFS.hijack_cannon,
        hijack.x,
        hijack.y,
        hijack.rotation,
        Boolean(hijack.flipped),
      ).find((c) => c.cellDef.kind === "siphon_sink")!;
      const cannonCell = getFootprint(
        PIECE_DEFS.hijack_cannon,
        hijack.x,
        hijack.y,
        hijack.rotation,
        Boolean(hijack.flipped),
      ).find((c) => c.cellDef.kind === "damage_sink")!;
      expect(siphonCell.x).toBe(1);
      expect(cannonCell.x).toBe(0);
      expect(log.playerTaps.length).toBeGreaterThanOrEqual(8);
      for (const { event } of log.playerTaps) {
        expect(event.fromX).toBe(siphonCell.x);
        expect(event.fromY).toBe(siphonCell.y);
        expect(event.value).toBe(6);
      }
    });

    it("Build 2: Adaptive 1-edit Reflector slide on Turn 9 wins cleanly, and skipping the slide LOSES", () => {
      const adaptive = playSchedule(BUILD_2_ADAPTIVE_SCHEDULE, {
        [CROSSFIRE_RELOCATE_TURN]: (s) => {
          const refl = s.player.board.pieces.find((p) => p.defId === "reflector")!;
          const moved = movePiece(s, PIECE_DEFS, refl.instanceId, 3, 0, 0);
          expect(moved.ok).toBe(true);
          return moved.state;
        },
      });
      const unadapted = playSchedule(BUILD_2_ADAPTIVE_SCHEDULE);
      expect(adaptive.final.outcome).toBe("victory");
      expect(adaptive.ticks).toBe(19);
      expect(adaptive.final.player.hp).toBe(4);
      expect(adaptive.playerClashes).toBe(0);
      expect(adaptive.rivalClashes).toBe(0);
      expect(adaptive.rivalSpills).toHaveLength(0);
      expect(adaptive.reflections.length).toBeGreaterThanOrEqual(5);
      expect(unadapted.final.outcome).toBe("defeat");
    });

    it("Build 2B: Adaptive 2-edit Reflector slide + rotatePiece on Turn 9 also wins cleanly", () => {
      const adaptive2 = playSchedule(BUILD_2_ADAPTIVE_SCHEDULE, {
        [CROSSFIRE_RELOCATE_TURN]: (s) => {
          const refl = s.player.board.pieces.find((p) => p.defId === "reflector")!;
          const moved = movePiece(s, PIECE_DEFS, refl.instanceId, 3, 0, 0);
          expect(moved.ok).toBe(true);
          const rotated = rotatePiece(moved.state, PIECE_DEFS, refl.instanceId, 1);
          expect(rotated.ok).toBe(true);
          return rotated.state;
        },
      });
      expect(adaptive2.final.outcome).toBe("victory");
      expect(adaptive2.playerClashes).toBe(0);
      expect(adaptive2.rivalClashes).toBe(0);
    });

    it("Build 3A: Primitive Siphon → Aegis Clamp + Odd-Tick Boosted Cannon (NO Hijack Cannon) wins cleanly", () => {
      const log = playSchedule(BUILD_3A_SIPHON_CLAMP);
      expect(log.final.outcome).toBe("victory");
      expect(log.ticks).toBe(25);
      expect(log.final.player.hp).toBe(6);
      expect(log.playerClashes).toBe(0);
      expect(log.rivalClashes).toBe(0);
      expect(log.rivalSpills).toHaveLength(0);
      expect(log.usedDefIds.has("hijack_cannon")).toBe(false);
      expect(log.usedDefIds.has("siphon")).toBe(true);
      expect(log.usedDefIds.has("aegis_clamp")).toBe(true);
      expect(log.playerShields.length).toBeGreaterThanOrEqual(11);
    });

    it("Build 3B: Primitive Siphon → Booster → Cannon + Cryo Rail (NO Hijack Cannon) wins cleanly with positive HP", () => {
      const log = playSchedule(BUILD_3B_SIPHON_BOOSTER_CRYO);
      expect(log.final.outcome).toBe("victory");
      expect(log.ticks).toBe(26);
      expect(log.final.player.hp).toBe(4);
      expect(log.playerClashes).toBe(0);
      expect(log.rivalClashes).toBe(0);
      expect(log.rivalSpills).toHaveLength(0);
      expect(log.usedDefIds.has("hijack_cannon")).toBe(false);
      expect(log.usedDefIds.has("siphon")).toBe(true);
      expect(log.usedDefIds.has("cryo_rail")).toBe(true);
      expect(log.playerSlowHits.length).toBeGreaterThanOrEqual(10);
    });
  });

  describe("4. Strict single-card deletion audit on EVERY non-pipe Bin card", () => {
    const dropFrom = (schedule: Placement[][], dropId: string): Placement[][] =>
      schedule.map((turn) => turn.filter((p) => p.defId !== dropId));

    it("deleting ANY single non-pipe card from its verified winning build causes defeat", () => {
      const PIPE_IDS = new Set(["straight_pipe", "elbow_pipe"]);
      const nonPipeBin = [...new Set(ARC4_L06_CROSSFIRE.playerTrayDefIds.filter((id) => !PIPE_IDS.has(id)))];
      expect(nonPipeBin).toEqual([
        "hijack_cannon",
        "siphon",
        "cryo_rail",
        "reflector",
        "armor_block",
        "booster_coil",
        "aegis_clamp",
        "rail_cannon",
      ]);

      // Build 1 deletions: hijack_cannon, reflector, armor_block, booster_coil, rail_cannon
      for (const card of ["hijack_cannon", "reflector", "armor_block", "booster_coil", "rail_cannon"]) {
        const res = playSchedule(dropFrom(BUILD_1_STATIC_HIJACK, card));
        expect(res.final.outcome, `Deleting ${card} from Build 1 should lose`).toBe("defeat");
      }

      // Smart re-wire check for deleting booster_coil (sliding Rail Cannon directly onto Core (3,3)):
      // Still fires only 2 dmg vs ⛨ 4 Wall → Overflow fires 2 back every cycle → DEFEAT!
      const dropBoosterRewired = playSchedule([
        [at("reflector", 2, 0, 0), at("straight_pipe", 1, 3, 0)],
        [at("hijack_cannon", 1, 2, 0, true)],
        [at("rail_cannon", 3, 3, 0), at("armor_block", 3, 0, 0)],
      ]);
      expect(dropBoosterRewired.final.outcome).toBe("defeat");

      // Build 3A deletions: siphon, aegis_clamp
      for (const card of ["siphon", "aegis_clamp"]) {
        const res = playSchedule(dropFrom(BUILD_3A_SIPHON_CLAMP, card));
        expect(res.final.outcome, `Deleting ${card} from Build 3A should lose`).toBe("defeat");
      }

      // Build 3B deletion: cryo_rail
      const dropCryo = playSchedule(dropFrom(BUILD_3B_SIPHON_BOOSTER_CRYO, "cryo_rail"));
      expect(dropCryo.final.outcome, "Deleting cryo_rail from Build 3B should lose").toBe("defeat");
    });
  });
});
