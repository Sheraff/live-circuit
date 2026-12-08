import { describe, expect, it } from "vitest";
import { placePiece, rotatePiece } from "../../../engine/actions";
import { getFootprint } from "../../../engine/geometry";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L08_FEEDBACK_LOOP } from "./l08_feedback_loop";

const HORIZON = 75;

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

type SiphonTapEvent = Extract<TickEvent, { type: "siphon_tap" }>;
type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type SuppressedEvent = Extract<TickEvent, { type: "reactive_suppressed" }>;
type BeamReflectEvent = Extract<TickEvent, { type: "beam_reflect" }>;
type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;
type SlowMissEvent = Extract<TickEvent, { type: "slow_miss" }>;

interface RunLog {
  final: CombatState;
  ticks: number;
  playerHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number; x: number; y: number }>;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number; x: number; y: number }>;
  rivalShieldsByTick: Map<number, number>;
  playerSiphonTaps: Array<{
    tick: number;
    column: number;
    fromX: number;
    fromY: number;
    targetX: number;
    targetY: number;
    value: number;
  }>;
  rivalReactiveSuppressed: Array<{ tick: number; value: number; x: number; y: number }>;
  reflections: Array<{ tick: number; column: number; beamKind: "cryo" | "siphon" }>;
  rivalCryoByColumn: Map<number, number[]>;
  playerClashes: Array<{ tick: number; x: number; y: number }>;
  rivalClashes: Array<{ tick: number; x: number; y: number }>;
  rivalSpills: Array<{ tick: number; fromX: number; fromY: number; value: number }>;
  placedDefIds: string[];
}

function freshState(enc: EncounterDefinition = ARC4_L08_FEEDBACK_LOOP): CombatState {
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
  enc: EncounterDefinition = ARC4_L08_FEEDBACK_LOOP,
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
    playerSiphonTaps: [],
    rivalReactiveSuppressed: [],
    reflections: [],
    rivalCryoByColumn: new Map(),
    playerClashes: [],
    rivalClashes: [],
    rivalSpills: [],
    placedDefIds: [],
  };

  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    if (byTurn) {
      const todo = byTurn[state.turn - 1];
      if (todo) {
        for (const p of todo) {
          state = place(state, p);
          log.placedDefIds.push(p.defId);
        }
      }
    } else {
      for (let i = 0; i < queue.length; ) {
        if (state.player.mana >= PIECE_DEFS[queue[i].defId].cost) {
          const p = queue.splice(i, 1)[0];
          state = place(state, p);
          log.placedDefIds.push(p.defId);
        } else {
          i++;
        }
      }
    }

    const act = actions[state.turn];
    if (act) state = act(state);

    const res = stepTick(state, PIECE_DEFS, enc);
    const tick = ++log.ticks;
    const cryoColsThisTick = new Set<number>();
    for (const e of res.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        const rec = { tick, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss, x: d.x, y: d.y };
        (d.sourceSide === "player" ? log.playerHits : log.rivalHits).push(rec);
      } else if (e.type === "shield" && e.side === "enemy") {
        log.rivalShieldsByTick.set(tick, e.totalShield);
      } else if (e.type === "siphon_tap" && e.sourceSide === "player") {
        const st = e as SiphonTapEvent;
        log.playerSiphonTaps.push({
          tick,
          column: st.column,
          fromX: st.fromX,
          fromY: st.fromY,
          targetX: st.targetX,
          targetY: st.targetY,
          value: st.value,
        });
      } else if (e.type === "reactive_suppressed" && e.side === "enemy") {
        const sup = e as SuppressedEvent;
        log.rivalReactiveSuppressed.push({ tick, value: sup.suppressedValue, x: sup.x, y: sup.y });
      } else if (e.type === "beam_reflect") {
        const br = e as BeamReflectEvent;
        log.reflections.push({ tick, column: br.column, beamKind: br.beamKind });
      } else if (e.type === "slow_hit" && e.sourceSide === "enemy" && !e.reflected) {
        const sh = e as SlowHitEvent;
        cryoColsThisTick.add(sh.targetX);
      } else if (e.type === "slow_miss" && e.sourceSide === "enemy" && !e.reflected) {
        const sm = e as SlowMissEvent;
        cryoColsThisTick.add(sm.column);
      } else if (e.type === "orb_clash") {
        (e.side === "player" ? log.playerClashes : log.rivalClashes).push({ tick, x: e.x, y: e.y });
      } else if (e.type === "orb_spill" && e.side === "enemy") {
        log.rivalSpills.push({ tick, fromX: e.fromX, fromY: e.fromY, value: e.value });
      }
    }
    for (const col of cryoColsThisTick) {
      const list = log.rivalCryoByColumn.get(col) ?? [];
      list.push(tick);
      log.rivalCryoByColumn.set(col, list);
    }

    state = res.nextState;
  }

  log.final = state;
  return log;
}

function expectClean(run: RunLog) {
  expect(run.playerClashes).toEqual([]);
  expect(run.rivalClashes).toEqual([]);
  expect(run.rivalSpills).toEqual([]);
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
 * Signature Win 1 (Hint 3 literal): Compact 2×1 `Hijack Cannon` Cross-Board Escalation Loop.
 *   Turn 1 (4M): Reflector (1,0) [3] + Armor Block (3,0) [1]
 *   Turn 2 (4M): Retaliation Core (0,3) [3] + Elbow Pipe (1,3, rot=0: S→E) [1]
 *   Turn 3 (4M): Hijack Cannon (2,2, rot=0: Siphon (2,2), Cannon (3,2)) [4]
 *   Turn 4 (4M): Rail Cannon (0,2) [2] + Elbow Pipe (2,3, rot=2: W→N) [1]
 *   Turn 5 (4M): Aegis Clamp (3,3) [2]
 */
const WIN1_HINT3_HIJACK: Placement[][] = [
  [at("reflector", 1, 0), at("armor_block", 3, 0)],
  [at("retaliation_core", 0, 3), at("elbow_pipe", 1, 3, 0)],
  [at("hijack_cannon", 2, 2, 0)],
  [at("rail_cannon", 0, 2), at("elbow_pipe", 2, 3, 2)],
  [at("aegis_clamp", 3, 3)],
];

/**
 * Signature Win 2: Turbo Primitive `Siphon → Booster Coil → Rail Cannon` Escalation Loop (NO `Hijack Cannon`).
 *   Turn 1 (4M): Armor Block (3,0) [1] + Retaliation Core (0,3) [3]
 *   Turn 2 (4M): Rail Cannon (0,2) [2] + Elbow Pipe (3,3, flip=true: S→W) [1]
 *   Turn 3 (4M): Siphon (2,3, rot=3: in E, out N) [3]
 *   Turn 4 (4M): Booster Coil (2,2) [2] + Rail Cannon (2,1) [2]
 *   Turn 5 (4M): Reflector (1,0) [3]
 *   Turn 6 (4M): Aegis Clamp (1,3) [2]
 */
const WIN2_TURBO_SIPHON: Placement[][] = [
  [at("armor_block", 3, 0), at("retaliation_core", 0, 3)],
  [at("rail_cannon", 0, 2), at("elbow_pipe", 3, 3, 0, true)],
  [at("siphon", 2, 3, 3)],
  [at("booster_coil", 2, 2), at("rail_cannon", 2, 1)],
  [at("reflector", 1, 0)],
  [at("aegis_clamp", 1, 3)],
];

/**
 * Sibling Win 3: Pre-Freeze `Cryo Rail` + `Reflector` + Col-4 Heist (NO `Hijack Cannon`, ZERO Col-2 theft).
 *   Turn 1 (4M): Reflector (1,0) [3] + Armor Block (3,0) [1]
 *   Turn 2 (4M): Booster Coil (1,3) [2] + Elbow Pipe (1,2, rot=0: S→E) [1] + Elbow Pipe (3,3, rot=0: S→E) [1]
 *   Turn 3 (4M): Cryo Rail (2,2, rot=1: in W) [2] + Rail Cannon (4,2, rot=0: in S) [2]
 *   Turn 4 (4M): Siphon (4,3, rot=1, flip=true: in W, out N) [3]
 *   Turn 5 (4M): Retaliation Core (0,3) [3]
 *   Turn 6 (4M): Rail Cannon (0,2) [2]
 */
const WIN3_PREFREEZE_HEIST: Placement[][] = [
  [at("reflector", 1, 0), at("armor_block", 3, 0)],
  [at("booster_coil", 1, 3), at("elbow_pipe", 1, 2, 0), at("elbow_pipe", 3, 3, 0)],
  [at("cryo_rail", 2, 2, 1), at("rail_cannon", 4, 2, 0)],
  [at("siphon", 4, 3, 1, true)],
  [at("retaliation_core", 0, 3)],
  [at("rail_cannon", 0, 2)],
];

describe("Arc 4 · Level 8 — Feedback Loop", () => {
  describe("1. Structural, honest rivalTwin hardware, rival hygiene & landmark hints", () => {
    it("exports required metadata, M 5×5 board, elevated HP, curated Bin, and legal initial placement", () => {
      expect(ARC4_L08_FEEDBACK_LOOP.id).toBe("arc4-08-feedback-loop");
      expect(ARC4_L08_FEEDBACK_LOOP.name).toBe("Feedback Loop");
      expect(ARC4_L08_FEEDBACK_LOOP.subtitle).toBe("Borrow their amplifier");
      expect(ARC4_L08_FEEDBACK_LOOP.difficulty).toBe(3);
      expect(ARC4_L08_FEEDBACK_LOOP.arcId).toBe("arc-4");
      expect(ARC4_L08_FEEDBACK_LOOP.levelIndex).toBe(8);
      expect(ARC4_L08_FEEDBACK_LOOP.levelKind).toBe("intro");
      expect(ARC4_L08_FEEDBACK_LOOP.boardWidth).toBe(5);
      expect(ARC4_L08_FEEDBACK_LOOP.boardHeight).toBe(5);
      expect(ARC4_L08_FEEDBACK_LOOP.playerMaxHp).toBeGreaterThanOrEqual(40);
      expect(ARC4_L08_FEEDBACK_LOOP.playerMaxHp).toBeLessThanOrEqual(50);
      expect(ARC4_L08_FEEDBACK_LOOP.enemyMaxHp).toBeGreaterThanOrEqual(72);
      expect(ARC4_L08_FEEDBACK_LOOP.enemyMaxHp).toBeLessThanOrEqual(96);

      const allIds = [
        ...ARC4_L08_FEEDBACK_LOOP.playerStarterPieces.map((p) => p.instanceId),
        ...ARC4_L08_FEEDBACK_LOOP.enemyInitialPieces.map((p) => p.instanceId),
      ];
      expect(new Set(allIds).size).toBe(allIds.length);

      const state = freshState();
      expect(state.player.board.pieces).toHaveLength(ARC4_L08_FEEDBACK_LOOP.playerStarterPieces.length);
      expect(state.enemy.board.pieces).toHaveLength(ARC4_L08_FEEDBACK_LOOP.enemyInitialPieces.length);
      expect(state.tray.map((t) => t.defId)).toEqual(ARC4_L08_FEEDBACK_LOOP.playerTrayDefIds);
    });

    it("uses 100% honest rivalTwin hardware ONLY and includes enemy_retaliation_core, enemy_adder, enemy_spacer & enemy_overflow_core", () => {
      const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const enemyDefIds = ARC4_L08_FEEDBACK_LOOP.enemyInitialPieces.map((p) => p.defId);

      expect(enemyDefIds).toContain("enemy_retaliation_core");
      expect(enemyDefIds).toContain("enemy_adder");
      expect(enemyDefIds).toContain("enemy_spacer");
      expect(enemyDefIds).toContain("enemy_overflow_core");
      expect(enemyDefIds).toContain("enemy_cryo");

      for (const defId of enemyDefIds) {
        expect(honestTwins.has(defId), `Rival piece "${defId}" must be an honest twin in PLAYER_TO_ENEMY_TWIN`).toBe(
          true,
        );
      }

      expect(enemyDefIds).not.toContain("enemy_boost_cryo");
      expect(enemyDefIds).not.toContain("enemy_core_doubler");
      expect(enemyDefIds).not.toContain("enemy_slow_emitter");
      expect(enemyDefIds).not.toContain("enemy_accumulator");
    });

    it("provides 3 plain landmark-based hints with ZERO (x, y) coordinates, compass words, or Time Spine references", () => {
      const hints = ARC4_L08_FEEDBACK_LOOP.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const text of [...hints, ARC4_L08_FEEDBACK_LOOP.description]) {
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\b/);
        expect(text).not.toMatch(/\bspine\b/i);
      }
    });

    it("Feedback runs cleanly with zero clashes/spills, flanking Cryo beams, off-beat ⛨ 5 Barrier (5,11,17,23), and armored Overflow bursts (6,12,18,24)", () => {
      const passive = play([]);
      expectClean(passive);
      expect(passive.rivalCryoByColumn.get(1)).toEqual([2, 5, 8, 11, 14, 17, 20, 23]);
      expect(passive.rivalCryoByColumn.get(3)).toEqual([6, 12, 18, 24]);

      for (let t = 1; t <= passive.ticks; t++) {
        const expectedShield = t % 6 === 5 ? 5 : 0;
        expect(passive.rivalShieldsByTick.get(t) ?? 0, `Feedback Barrier on tick ${t}`).toBe(expectedShield);
      }

      const overflowHits = passive.rivalHits.filter((h) => h.x === 3 && h.y === 3);
      expect(overflowHits.map((h) => ({ tick: h.tick, raw: h.raw }))).toEqual([
        { tick: 6, raw: 5 },
        { tick: 12, raw: 5 },
        { tick: 18, raw: 5 },
        { tick: 24, raw: 5 },
      ]);
    });
  });

  describe("2. Passive play, raw damage rush, wrong-column Siphon & mandatory dump test all lose cleanly", () => {
    it("passive play loses cleanly on tick 25 with zero damage dealt", () => {
      const run = play([]);
      expectClean(run);
      expect(run.final.outcome).toBe("defeat");
      expect(run.ticks).toBe(25);
      expect(run.final.player.hp).toBe(0);
      expect(run.final.enemy.hp).toBe(ARC4_L08_FEEDBACK_LOOP.enemyMaxHp);
    });

    it("raw damage rush (ignoring Feedback's reactive amplifier) triggers amplified retaliation fire and bleeds out", () => {
      const rawRush = play([
        [at("armor_block", 1, 0), at("rail_cannon", 1, 3)],
        [at("booster_coil", 3, 3), at("rail_cannon", 3, 2)],
      ]);
      expectClean(rawRush);
      expect(rawRush.final.outcome).toBe("defeat");
      expect(rawRush.final.player.hp).toBe(0);
      expect(rawRush.final.enemy.hp).toBeGreaterThan(40);

      // Confirm Feedback's Col 2 reactive amplifier actually returned amplified (+2) shots!
      const col2RetaliationHits = rawRush.rivalHits.filter((h) => h.x === 2 && h.y === 4);
      expect(col2RetaliationHits.length).toBeGreaterThanOrEqual(5);
      expect(col2RetaliationHits.some((h) => h.raw >= 7)).toBe(true);
    });

    it("column swap: parking Hijack Cannon in Col 1 instead of the exposed Col 2 amplifier steals flat 2-orbs and loses", () => {
      const wrongCol = play([
        [at("armor_block", 1, 0), at("retaliation_core", 0, 3)],
        [at("rail_cannon", 0, 2)],
        [at("hijack_cannon", 1, 3, 0)],
        [at("aegis_clamp", 3, 3)],
      ]);
      expectClean(wrongCol);
      expect(wrongCol.final.outcome).toBe("defeat");
      expect(wrongCol.playerSiphonTaps.length).toBeGreaterThanOrEqual(4);
      expect(wrongCol.playerSiphonTaps.every((t) => t.value === 2)).toBe(true);
    });

    it("mandatory dump test: placing EVERY single card in the Parts Bin plausibly loses cleanly", () => {
      const dumpBuild: Placement[][] = [
        [at("armor_block", 1, 0), at("reflector", 3, 0)],
        [at("booster_coil", 1, 3), at("rail_cannon", 1, 2)],
        [at("siphon", 3, 3), at("elbow_pipe", 4, 3, 2)],
        [at("hijack_cannon", 2, 1, 0)],
        [at("retaliation_core", 0, 3), at("elbow_pipe", 2, 3, 0)],
        [at("aegis_clamp", 2, 2), at("cryo_rail", 4, 2)],
        [at("rail_cannon", 0, 2)],
      ];
      const run = play(dumpBuild);
      expect(run.placedDefIds.slice().sort()).toEqual(ARC4_L08_FEEDBACK_LOOP.playerTrayDefIds.slice().sort());
      expect(run.final.outcome).toBe("defeat");
      expect(run.final.player.hp).toBe(0);
      expect(run.final.enemy.hp).toBeGreaterThan(0);
    });
  });

  describe("3. Signature Win 1 (Hint 3 — Compact 2×1 Hijack Cannon Cross-Board Escalation Loop)", () => {
    it("wins cleanly on tick 20 with 0 clashes and STRICTLY GROWING stolen orbs across 7 consecutive laps", () => {
      const run = play(WIN1_HINT3_HIJACK);
      expectClean(run);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(20);
      expect(run.final.player.hp).toBe(22);
      expect(run.final.enemy.hp).toBe(0);

      // Verify every siphon_tap originates from Hijack Cannon's Siphon cell (2,2) and robs Feedback's +2 Adder (2,3).
      const hijack = run.final.player.board.pieces.find((p) => p.defId === "hijack_cannon")!;
      const hijackSiphonCell = getFootprint(
        PIECE_DEFS.hijack_cannon,
        hijack.x,
        hijack.y,
        hijack.rotation,
        Boolean(hijack.flipped),
      ).find((c) => c.cellDef.kind === "siphon_sink")!;

      const stolenValues = run.playerSiphonTaps.map((t) => t.value);
      expect(stolenValues).toEqual([3, 5, 7, 9, 11, 20, 22]);
      expect(stolenValues.length).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < stolenValues.length; i++) {
        expect(stolenValues[i], `Lap ${i + 1} stolen orb must strictly exceed lap ${i}`).toBeGreaterThan(
          stolenValues[i - 1],
        );
      }
      for (const [idx, tap] of run.playerSiphonTaps.entries()) {
        expect(tap.fromX).toBe(hijackSiphonCell.x);
        expect(tap.fromY).toBe(hijackSiphonCell.y);
        expect(tap.column).toBe(2);
        expect(tap.targetX).toBe(2);
        // Tap 0 catches the opening raw counter-orb off enemy_retaliation_core (2,2) in Step 6b;
        // every subsequent lap steals the +2-grown orb off enemy_adder (2,3)!
        expect(tap.targetY).toBe(idx === 0 ? 2 : 3);
      }
    });

    it("alternate Hijack Cannon flavors (flipped behind Col 1 plate & Heavy-seeded without Retaliation) also win with strictly growing laps", () => {
      // Flavor A: Flipped Hijack Cannon (Siphon (2,2), Cannon (1,2) safely behind Armor (1,0)) + Heavy → Clamp.
      const flipped = play([
        [at("armor_block", 1, 0), at("retaliation_core", 0, 3)],
        [at("rail_cannon", 0, 2), at("elbow_pipe", 1, 3, 0)],
        [at("hijack_cannon", 2, 2, 0, true)],
        [at("elbow_pipe", 2, 3, 2), at("aegis_clamp", 3, 3)],
      ]);
      expectClean(flipped);
      expect(flipped.final.outcome).toBe("victory");
      const flipVals = flipped.playerSiphonTaps.map((t) => t.value);
      expect(flipVals.length).toBeGreaterThanOrEqual(5);
      for (let i = 1; i < flipVals.length; i++) {
        expect(flipVals[i]).toBeGreaterThan(flipVals[i - 1]);
      }

      // Flavor B: Heavy-seeded Hijack Cannon (zero Retaliation Core!) — pure +2/+5 escalation climb.
      const heavySeeded = play([
        [at("armor_block", 1, 0), at("elbow_pipe", 1, 3, 0), at("rail_cannon", 3, 3)],
        [at("hijack_cannon", 2, 2, 0, true)],
        [at("elbow_pipe", 2, 3, 2)],
      ]);
      expectClean(heavySeeded);
      expect(heavySeeded.final.outcome).toBe("victory");
      const heavyVals = heavySeeded.playerSiphonTaps.map((t) => t.value);
      expect(heavyVals.length).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < heavyVals.length; i++) {
        expect(heavyVals[i]).toBeGreaterThan(heavyVals[i - 1]);
      }
    });
  });

  describe("4. Signature Win 2 (Turbo Primitive Siphon → Booster Coil → Rail Cannon — NO Hijack Cannon)", () => {
    it("wins cleanly on tick 16 with 0 clashes, exercises rotatePiece, and STRICTLY GROWS stolen orbs across 4 consecutive laps", () => {
      // Place Siphon at rot=0 on Turn 3, then rotate it to rot=3 (in E, out N) with real rotatePiece!
      const buildWithRotate: Placement[][] = [
        [at("armor_block", 3, 0), at("retaliation_core", 0, 3)],
        [at("rail_cannon", 0, 2), at("elbow_pipe", 3, 3, 0, true)],
        [at("siphon", 2, 3, 0)],
        [at("booster_coil", 2, 2), at("rail_cannon", 2, 1)],
        [at("reflector", 1, 0)],
        [at("aegis_clamp", 1, 3)],
      ];
      const run = play(buildWithRotate, {
        3: (s) => {
          const sph = s.player.board.pieces.find((p) => p.defId === "siphon")!;
          const rotated = rotatePiece(s, PIECE_DEFS, sph.instanceId, 3);
          expect(rotated.ok).toBe(true);
          return rotated.ok ? rotated.state : s;
        },
      });

      expectClean(run);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(16);
      expect(run.final.player.hp).toBe(12);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.placedDefIds).not.toContain("hijack_cannon");
      expect(run.placedDefIds).toContain("siphon");
      expect(run.placedDefIds).toContain("booster_coil");

      const stolenValues = run.playerSiphonTaps.map((t) => t.value);
      expect(stolenValues).toEqual([4, 11, 15, 22]);
      expect(stolenValues.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < stolenValues.length; i++) {
        expect(stolenValues[i], `Turbo lap ${i + 1} must strictly exceed lap ${i}`).toBeGreaterThan(
          stolenValues[i - 1],
        );
      }
      for (const tap of run.playerSiphonTaps) {
        expect(tap.column).toBe(2);
        expect(tap.targetX).toBe(2);
        expect(tap.targetY).toBe(3);
      }
    });
  });

  describe("5. Sibling Win 3 (Pre-Freeze Cryo Rail + Reflector + Col-4 Heist — NO Hijack Cannon, ZERO Col-2 theft)", () => {
    it("wins cleanly with 0 clashes, suppresses enemy_retaliation_core with reactive_suppressed (❄⊘N), and needs Reflector over Armor Block", () => {
      const run = play(WIN3_PREFREEZE_HEIST);
      expectClean(run);
      expect(run.final.outcome).toBe("victory");
      expect(run.final.player.hp).toBe(7);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.placedDefIds).not.toContain("hijack_cannon");
      expect(run.placedDefIds).toContain("cryo_rail");
      expect(run.placedDefIds).toContain("reflector");

      // Zero Col-2 thefts — Col 2 is neutralized purely via Cryo pre-freeze suppression!
      expect(run.playerSiphonTaps.filter((t) => t.column === 2)).toEqual([]);
      expect(run.rivalReactiveSuppressed.length).toBeGreaterThanOrEqual(25);
      for (const sup of run.rivalReactiveSuppressed) {
        expect(sup.x).toBe(2);
        expect(sup.y).toBe(2);
        expect(sup.value).toBeGreaterThan(0);
      }
      expect(run.reflections.filter((r) => r.column === 1 && r.beamKind === "cryo").length).toBeGreaterThanOrEqual(10);

      // Replacing Reflector with Armor Block in Col 1 fails to stall Col 1's striker and loses!
      const armorReplacement = play([
        [at("armor_block", 1, 0), at("booster_coil", 1, 3), at("elbow_pipe", 1, 2, 0)],
        [at("cryo_rail", 2, 2, 1), at("elbow_pipe", 3, 3, 0)],
        [at("siphon", 4, 3, 1, true)],
        [at("rail_cannon", 4, 2, 0)],
        [at("retaliation_core", 0, 3)],
        [at("rail_cannon", 0, 2)],
      ]);
      expect(armorReplacement.final.outcome).toBe("defeat");
    });
  });

  describe("6. Strict single-card deletion audit on EVERY non-pipe Bin card", () => {
    it("deleting ANY single non-pipe card from its verified winning build turns victory into defeat", () => {
      const nonPipeBin = ARC4_L08_FEEDBACK_LOOP.playerTrayDefIds.filter(
        (id) => id !== "straight_pipe" && id !== "elbow_pipe",
      );
      expect(nonPipeBin).toEqual([
        "hijack_cannon",
        "siphon",
        "armor_block",
        "reflector",
        "cryo_rail",
        "retaliation_core",
        "aegis_clamp",
        "rail_cannon",
        "rail_cannon",
        "booster_coil",
      ]);

      // Confirm all 3 baselines win cleanly first.
      expect(play(WIN1_HINT3_HIJACK).final.outcome).toBe("victory");
      expect(play(WIN2_TURBO_SIPHON).final.outcome).toBe("victory");
      expect(play(WIN3_PREFREEZE_HEIST).final.outcome).toBe("victory");

      // 1. Delete hijack_cannon from Win 1 → defeat.
      expect(play(dropCard(WIN1_HINT3_HIJACK, "hijack_cannon")).final.outcome).toBe("defeat");

      // 2. Delete siphon from Win 2 → defeat.
      expect(play(dropCard(WIN2_TURBO_SIPHON, "siphon")).final.outcome).toBe("defeat");

      // 3. Delete armor_block from Win 2 → Col 3 Cryo stalls Heavy Core → defeat.
      expect(play(dropCard(WIN2_TURBO_SIPHON, "armor_block")).final.outcome).toBe("defeat");

      // 4. Delete reflector from Win 1 (and Win 3) → Col 1 Cryo freezes Pulse Core → defeat.
      expect(play(dropCard(WIN1_HINT3_HIJACK, "reflector")).final.outcome).toBe("defeat");
      expect(play(dropCard(WIN3_PREFREEZE_HEIST, "reflector")).final.outcome).toBe("defeat");

      // 5. Delete cryo_rail from Win 3 → unsuppressed Col 2 Retaliation obliterates player → defeat.
      expect(play(dropCard(WIN3_PREFREEZE_HEIST, "cryo_rail")).final.outcome).toBe("defeat");

      // 6. Delete retaliation_core from Win 1 (and Win 2 & Win 3) → loop never seeds → defeat.
      expect(play(dropCard(WIN1_HINT3_HIJACK, "retaliation_core")).final.outcome).toBe("defeat");
      expect(play(dropCard(WIN2_TURBO_SIPHON, "retaliation_core")).final.outcome).toBe("defeat");
      expect(play(dropCard(WIN3_PREFREEZE_HEIST, "retaliation_core")).final.outcome).toBe("defeat");

      // 7. Delete aegis_clamp from Win 2 → bleeds out to off-beat recoil & Col 1 strikes → defeat.
      expect(play(dropCard(WIN2_TURBO_SIPHON, "aegis_clamp")).final.outcome).toBe("defeat");

      // 8. Delete rail_cannon #1 (seed cannon) from Win 2 → loop never seeds → defeat.
      expect(play(dropCard(WIN2_TURBO_SIPHON, "rail_cannon", 0)).final.outcome).toBe("defeat");

      // 9. Delete rail_cannon #2 (Turbo return cannon) from Win 2 → boosted stolen orbs never fire → defeat.
      expect(play(dropCard(WIN2_TURBO_SIPHON, "rail_cannon", 1)).final.outcome).toBe("defeat");

      // 10. Delete booster_coil from Win 2 (even re-wiring Siphon straight into Rail Cannon!) & Win 3 → defeat.
      const turboWithoutBoosterRewired: Placement[][] = [
        [at("armor_block", 3, 0), at("retaliation_core", 0, 3)],
        [at("rail_cannon", 0, 2), at("elbow_pipe", 3, 3, 0, true)],
        [at("siphon", 2, 3, 3)],
        [at("rail_cannon", 2, 2)],
        [at("reflector", 1, 0)],
        [at("aegis_clamp", 1, 3)],
      ];
      expect(play(turboWithoutBoosterRewired).final.outcome).toBe("defeat");
      expect(play(dropCard(WIN3_PREFREEZE_HEIST, "booster_coil")).final.outcome).toBe("defeat");
    });
  });
});
