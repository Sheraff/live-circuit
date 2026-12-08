import { describe, expect, it } from "vitest";
import { movePiece, placePiece, rotatePiece } from "../../../engine/actions";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L09_NO_MANS_LAND } from "./l09_no_mans_land";

const HORIZON = 50;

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

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;
type SlowMissEvent = Extract<TickEvent, { type: "slow_miss" }>;
type SiphonTapEvent = Extract<TickEvent, { type: "siphon_tap" }>;
type SiphonMissEvent = Extract<TickEvent, { type: "siphon_miss" }>;
type ReflectEvent = Extract<TickEvent, { type: "beam_reflect" }>;
type ProduceEvent = Extract<TickEvent, { type: "produce" }>;
type ReleaseEvent = Extract<TickEvent, { type: "accumulate_release" }>;
type WrapperEchoEvent = Extract<TickEvent, { type: "wrapper_echo" }>;
type ShuttleSlideEvent = Extract<TickEvent, { type: "shuttle_slide" }>;

interface RunLog {
  final: CombatState;
  ticks: number;
  usedDefIds: Set<string>;
  playerHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number; x: number; y: number }>;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number; x: number; y: number }>;
  rivalShieldsByTick: Map<number, number>;
  enemyCryoBatteryTicks: number[];
  enemySiphonTicks: number[];
  lightningRodFires: Array<{ tick: number; targetX?: number; targetY?: number; duration?: number; stoppedByArmor?: boolean; miss?: boolean }>;
  enemyRetaliationProduces: Array<{ tick: number; value: number; x: number; y: number }>;
  playerSlowHits: Array<{ tick: number; targetX: number; targetY: number; duration: number }>;
  playerSiphonTaps: Array<{ tick: number; column: number; value: number; reflected?: boolean }>;
  enemySiphonTaps: Array<{ tick: number; column: number; value: number; reflected?: boolean }>;
  playerReflects: Array<{ tick: number; beamKind: "cryo" | "siphon"; column: number }>;
  enemyReflects: Array<{ tick: number; beamKind: "cryo" | "siphon"; column: number }>;
  playerArmorStops: number;
  playerPortalWarps: number;
  playerWrapperEchoes: Array<{ tick: number; value: number; fromX: number; fromY: number; toX: number; toY: number }>;
  playerShuttleSlides: Array<{ tick: number; fromX: number; fromY: number; toX: number; toY: number; fromValue: number; toValue: number; toLane: 0 | 1 }>;
  playerOverflowProduces: number;
  playerRetaliationProduces: number;
  playerCapReleases: Array<{ tick: number; value: number }>;
  playerClashes: Array<{ tick: number; x: number; y: number }>;
  playerSpills: Array<{ tick: number; fromX: number; fromY: number; value: number }>;
  rivalClashes: Array<{ tick: number; x: number; y: number }>;
  rivalSpills: Array<{ tick: number; fromX: number; fromY: number; value: number }>;
  col2FrozenTicks: number[];
}

function freshState(enc: EncounterDefinition = ARC4_L09_NO_MANS_LAND): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot ?? 0, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function moveOrThrow(state: CombatState, instanceId: string, x: number, y: number): CombatState {
  const res = movePiece(state, PIECE_DEFS, instanceId, x, y);
  if (!res.ok) throw new Error(`Illegal move of ${instanceId} to (${x},${y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function rotateOrThrow(state: CombatState, instanceId: string, step: 1 | 3 = 1): CombatState {
  const res = rotatePiece(state, PIECE_DEFS, instanceId, step);
  if (!res.ok) throw new Error(`Illegal rotate of ${instanceId} by ${step} on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function play(
  build: Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = ARC4_L09_NO_MANS_LAND,
): RunLog {
  let state = freshState(enc);
  const usedDefIds = new Set<string>();

  const log: RunLog = {
    final: state,
    ticks: 0,
    usedDefIds,
    playerHits: [],
    rivalHits: [],
    rivalShieldsByTick: new Map(),
    enemyCryoBatteryTicks: [],
    enemySiphonTicks: [],
    lightningRodFires: [],
    enemyRetaliationProduces: [],
    playerSlowHits: [],
    playerSiphonTaps: [],
    enemySiphonTaps: [],
    playerReflects: [],
    enemyReflects: [],
    playerArmorStops: 0,
    playerPortalWarps: 0,
    playerWrapperEchoes: [],
    playerShuttleSlides: [],
    playerOverflowProduces: 0,
    playerRetaliationProduces: 0,
    playerCapReleases: [],
    playerClashes: [],
    playerSpills: [],
    rivalClashes: [],
    rivalSpills: [],
    col2FrozenTicks: [],
  };

  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    // Check if any player cell in Col 2 starts this tick frozen (reflecting T+2 freeze timing).
    const col2FrozenAtStart = state.player.board.pieces.some((pc) => {
      const def = PIECE_DEFS[pc.defId];
      return pc.cellStates.some((cs, idx) => {
        if (cs.frozenTurns <= 0) return false;
        // Single-tile pieces in Col 2 have pc.x === 2; multi-tile pieces checked by cell offset.
        return def.cells.length === 1 ? pc.x === 2 : pc.x === 2 || pc.x + def.cells[idx].dx === 2;
      });
    });

    const act = actions[state.turn];
    if (act) {
      const beforeTrayIds = new Set(state.tray.map((t) => t.trayId));
      const beforeTray = state.tray;
      state = act(state);
      for (const item of beforeTray) {
        if (beforeTrayIds.has(item.trayId) && !state.tray.some((t) => t.trayId === item.trayId)) {
          usedDefIds.add(item.defId);
        }
      }
    }

    const todo = build[state.turn - 1];
    if (todo) {
      for (const p of todo) {
        state = place(state, p);
        usedDefIds.add(p.defId);
      }
    }

    const res = stepTick(state, PIECE_DEFS, enc);
    const tick = ++log.ticks;
    if (col2FrozenAtStart) log.col2FrozenTicks.push(tick);

    const cryoRecordedThisTick = new Set<string>();
    const siphonRecordedThisTick = new Set<string>();

    for (const e of res.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        const rec = { tick, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss, x: d.x, y: d.y };
        (d.sourceSide === "player" ? log.playerHits : log.rivalHits).push(rec);
      } else if (e.type === "shield" && e.side === "enemy") {
        log.rivalShieldsByTick.set(tick, e.totalShield);
      } else if (e.type === "slow_hit") {
        const s = e as SlowHitEvent;
        if (s.sourceSide === "enemy" && !s.reflected) {
          if (s.fromX === 0 && s.fromY === 4 && !cryoRecordedThisTick.has("0,4")) {
            cryoRecordedThisTick.add("0,4");
            log.enemyCryoBatteryTicks.push(tick);
          }
          if (s.fromX === 2 && s.fromY === 4 && !cryoRecordedThisTick.has("2,4")) {
            cryoRecordedThisTick.add("2,4");
            log.lightningRodFires.push({
              tick,
              targetX: s.targetX,
              targetY: s.targetY,
              duration: s.duration,
              stoppedByArmor: s.stoppedByArmor,
            });
          }
        }
        if (s.sourceSide === "player" && !s.reflected) {
          log.playerSlowHits.push({ tick, targetX: s.targetX, targetY: s.targetY, duration: s.duration });
        }
        if (s.targetSide === "player" && s.stoppedByArmor) {
          log.playerArmorStops++;
        }
      } else if (e.type === "slow_miss") {
        const m = e as SlowMissEvent;
        if (m.sourceSide === "enemy" && !m.reflected) {
          if (m.fromX === 0 && m.fromY === 4 && !cryoRecordedThisTick.has("0,4")) {
            cryoRecordedThisTick.add("0,4");
            log.enemyCryoBatteryTicks.push(tick);
          }
          if (m.fromX === 2 && m.fromY === 4 && !cryoRecordedThisTick.has("2,4")) {
            cryoRecordedThisTick.add("2,4");
            log.lightningRodFires.push({ tick, miss: true });
          }
        }
      } else if (e.type === "siphon_tap") {
        const t = e as SiphonTapEvent;
        if (t.sourceSide === "enemy" && !t.reflected && !siphonRecordedThisTick.has(`${t.fromX},${t.fromY}`)) {
          siphonRecordedThisTick.add(`${t.fromX},${t.fromY}`);
          log.enemySiphonTicks.push(tick);
        }
        if (t.receiverSide === "player") {
          log.playerSiphonTaps.push({ tick, column: t.column, value: t.value, reflected: t.reflected });
        } else {
          log.enemySiphonTaps.push({ tick, column: t.column, value: t.value, reflected: t.reflected });
        }
      } else if (e.type === "siphon_miss") {
        const m = e as SiphonMissEvent;
        if (m.sourceSide === "enemy" && !m.reflected && !siphonRecordedThisTick.has(`${m.fromX},${m.fromY}`)) {
          siphonRecordedThisTick.add(`${m.fromX},${m.fromY}`);
          log.enemySiphonTicks.push(tick);
        }
        if (m.sourceSide === "enemy" && m.stoppedByArmor) {
          log.playerArmorStops++;
        }
      } else if (e.type === "beam_reflect") {
        const r = e as ReflectEvent;
        if (r.reflectorSide === "player") {
          log.playerReflects.push({ tick, beamKind: r.beamKind, column: r.column });
        } else {
          log.enemyReflects.push({ tick, beamKind: r.beamKind, column: r.column });
        }
      } else if (e.type === "produce") {
        const p = e as ProduceEvent;
        if (p.side === "enemy" && p.source === "retaliation") {
          log.enemyRetaliationProduces.push({ tick, value: p.value, x: p.x, y: p.y });
        } else if (p.side === "player" && p.source === "overflow") {
          log.playerOverflowProduces++;
        } else if (p.side === "player" && p.source === "retaliation") {
          log.playerRetaliationProduces++;
        }
      } else if (e.type === "accumulate_release" && e.side === "player") {
        const rel = e as ReleaseEvent;
        log.playerCapReleases.push({ tick, value: rel.value });
      } else if (e.type === "portal_warp" && e.side === "player") {
        log.playerPortalWarps++;
      } else if (e.type === "wrapper_echo" && e.side === "player") {
        const w = e as WrapperEchoEvent;
        log.playerWrapperEchoes.push({
          tick,
          value: w.value,
          fromX: w.fromX,
          fromY: w.fromY,
          toX: w.toX,
          toY: w.toY,
        });
      } else if (e.type === "shuttle_slide" && e.side === "player") {
        const s = e as ShuttleSlideEvent;
        log.playerShuttleSlides.push({
          tick,
          fromX: s.fromX,
          fromY: s.fromY,
          toX: s.toX,
          toY: s.toY,
          fromValue: s.fromValue,
          toValue: s.toValue,
          toLane: s.toLane,
        });
      } else if (e.type === "orb_clash") {
        (e.side === "player" ? log.playerClashes : log.rivalClashes).push({ tick, x: e.x, y: e.y });
      } else if (e.type === "orb_spill") {
        (e.side === "player" ? log.playerSpills : log.rivalSpills).push({
          tick,
          fromX: e.fromX,
          fromY: e.fromY,
          value: e.value,
        });
      }
    }

    state = res.nextState;
  }

  log.final = state;
  return log;
}

function removeCardOccurrence(build: Placement[][], targetDefId: string, occurrence = 0): Placement[][] {
  let seen = 0;
  return build.map((turn) =>
    turn.filter((p) => {
      if (p.defId === targetDefId) {
        if (seen === occurrence) {
          seen++;
          return false;
        }
        seen++;
      }
      return true;
    }),
  );
}

// ---------------------------------------------------------------------------
// Verified winning builds (shared across Win tests, Column-Shift tests, and Bin utility check)
// ---------------------------------------------------------------------------

/** Win 1 (Hint-3 literal replay): Armor, Mirror & Portal Map — mirrors Col 1 Siphon over armored Col 2 via Portal into Col 3, phase-shifts Col 4 shield, and vacates Col 0 Cryo. */
const WIN1_ARMOR_PORTAL_MAP: Placement[][] = [
  [at("reflector", 1, 1, 1), at("portal_in", 1, 2, 2), at("armor_block", 2, 0)],
  [at("portal_out", 3, 2), at("rail_cannon", 3, 1), at("straight_pipe", 4, 3)],
  [at("aegis_clamp", 4, 2), at("booster_coil", 2, 3)],
  [at("rail_cannon", 2, 2)],
];

/** Win 2: Reflector & Hijack Economy — mirrors Col 1 Siphon into Col 3 via Portal, strips Col 4 Shield Wall with Hijack Cannon, armors Col 2 clamp, and vacates Col 0 Cryo. */
const WIN2_REFLECTOR_HIJACK: Placement[][] = [
  [at("reflector", 1, 1, 1), at("portal_in", 1, 2, 2), at("portal_out", 3, 2)],
  [at("hijack_cannon", 4, 3, 0, true)],
  [at("rail_cannon", 3, 1), at("armor_block", 2, 0), at("aegis_clamp", 2, 3)],
];

/** Win 3: Primitive Siphon-to-Clamp + Cryo Rail Disruption + Retaliation + Armored Heavy (0 spills, 0 clashes). */
const WIN3_SIPHON_CRYO_RETAL: Placement[][] = [
  [at("siphon", 4, 3, 0, true), at("aegis_clamp", 3, 3, 3)],
  [at("armor_block", 2, 0), at("booster_coil", 2, 3), at("rail_cannon", 2, 2)],
  [at("cryo_rail", 1, 3)],
  [at("retaliation_core", 3, 2), at("rail_cannon", 3, 1)],
];
const WIN3_ACTIONS: Record<number, (s: CombatState) => CombatState> = {
  3: (s) => {
    const coreL = s.player.board.pieces.find((p) => p.instanceId === "a4l09-core-l")!;
    return moveOrThrow(s, coreL.instanceId, 1, 4);
  },
};

/** Win 4: 1-Tick Standing Wave (`overflow_core`) + Retaliation Capacitor Bank + Hijack + Armored Col 0. */
const WIN4_STANDING_WAVE_RETAL_CAP: Placement[][] = [
  [at("overflow_core", 4, 1), at("aegis_clamp", 4, 0)],
  [at("armor_block", 0, 0), at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
  [at("retaliation_core", 3, 2), at("capacitor", 3, 1)],
  [at("rail_cannon", 3, 0), at("rail_cannon", 2, 3)],
  [at("hijack_cannon", 4, 3, 0, true)],
];

/** Win 5a base: Misplaced Reflector in safe Col 3 + unarmored Col 2 (loses unadapted, wins via 2-edit movePiece + rotatePiece). */
const ADAPT_MOVE_ROT_BASE: Placement[][] = [
  [at("hijack_cannon", 4, 3, 0, true)],
  [at("booster_coil", 2, 3), at("rail_cannon", 2, 2), at("armor_block", 0, 0)],
  [at("reflector", 3, 1, 1), at("rail_cannon", 0, 1, 3)],
  [at("aegis_clamp", 0, 3)],
];

/** Win 5b base: Unarmored Col 2 + unmirrored Col 1 (loses unadapted, wins via 2-edit placePiece Armor + Reflector). */
const ADAPT_PLACE_BASE: Placement[][] = [
  [at("hijack_cannon", 4, 3, 0, true)],
  [at("booster_coil", 2, 3), at("rail_cannon", 2, 2)],
  [at("aegis_clamp", 0, 3)],
];

/** Win 6 (Cross-Arc Echo Frame showcase, static): Reflector → Portal jumps stolen Col-1 5-orbs into Echo Frame wrapping Booster Coil in safe Col 3 (5 → 7 → 9 dmg!) while Cryo Rail disrupts Col 4's Shield Wall and Armored Col 2 Heavy feeds Aegis Clamp. */
const WIN6_ECHO_FRAME_DOUBLE_BOOST: Placement[][] = [
  [at("reflector", 1, 1, 1), at("portal_in", 1, 2, 2), at("portal_out", 3, 4)],
  [at("echo_frame", 3, 3), at("booster_coil", 3, 2)],
  [at("rail_cannon", 3, 0), at("cryo_rail", 4, 3), at("armor_block", 2, 0)],
  [at("aegis_clamp", 2, 3)],
];

/** Win 7 (Cross-Arc Shuttle 2× showcase, static): Shuttle 2× bridges safe Cols 3–4 — stolen Col-1 5-orbs double to 10 dmg on Track A while Col 4's starter Pulse Core doubles to ⛨ 4 Hammer-aligned shield on Track B and slides the 2× head straight back! */
const WIN7_SHUTTLE_SAFE_BRIDGE: Placement[][] = [
  [at("reflector", 1, 1, 1), at("portal_in", 1, 2, 2), at("portal_out", 3, 4)],
  [at("shuttle_doubler", 3, 3), at("rail_cannon", 3, 2)],
  [at("aegis_clamp", 4, 2)],
];

describe("Arc 4 · Level 10 — No Man's Land", () => {
  describe("1. Structural, honest rivalTwin hardware, NO player lightning_rod & landmark hints", () => {
    it("exports required metadata, M 5×5 board, legal initial placement, and excludes lightning_rod from Bin", () => {
      expect(ARC4_L09_NO_MANS_LAND.id).toBe("arc4-09-no-mans-land");
      expect(ARC4_L09_NO_MANS_LAND.name).toBe("No Man's Land");
      expect(ARC4_L09_NO_MANS_LAND.difficulty).toBe(4);
      expect(ARC4_L09_NO_MANS_LAND.arcId).toBe("arc-4");
      expect(ARC4_L09_NO_MANS_LAND.levelIndex).toBe(10);
      expect(ARC4_L09_NO_MANS_LAND.levelKind).toBe("mid");
      expect(ARC4_L09_NO_MANS_LAND.boardWidth).toBe(5);
      expect(ARC4_L09_NO_MANS_LAND.boardHeight).toBe(5);

      const state = freshState();
      expect(state.player.board.pieces).toHaveLength(ARC4_L09_NO_MANS_LAND.playerStarterPieces.length);
      expect(state.enemy.board.pieces).toHaveLength(ARC4_L09_NO_MANS_LAND.enemyInitialPieces.length);
      expect(state.tray.map((t) => t.defId)).toEqual(ARC4_L09_NO_MANS_LAND.playerTrayDefIds);

      // Curated Bin (18 cards — still leaner than L11's 19-card Bin): scarce plates (1 Armor + 1 Reflector for 3 danger columns), zero pipe bloat.
      expect(ARC4_L09_NO_MANS_LAND.playerTrayDefIds.length).toBeLessThanOrEqual(18);
      expect(ARC4_L09_NO_MANS_LAND.playerTrayDefIds.filter((id) => id === "armor_block")).toHaveLength(1);
      expect(ARC4_L09_NO_MANS_LAND.playerTrayDefIds.filter((id) => id === "reflector")).toHaveLength(1);
      expect(ARC4_L09_NO_MANS_LAND.playerTrayDefIds.filter((id) => id === "echo_frame")).toHaveLength(1);
      expect(ARC4_L09_NO_MANS_LAND.playerTrayDefIds.filter((id) => id === "shuttle_doubler")).toHaveLength(1);
      expect(ARC4_L09_NO_MANS_LAND.playerTrayDefIds).not.toContain("elbow_pipe");

      // CRITICAL: lightning_rod debuts for the player at L11 ☠ — must NOT be in L10's Bin or starters.
      expect(ARC4_L09_NO_MANS_LAND.playerTrayDefIds).not.toContain("lightning_rod");
      expect(ARC4_L09_NO_MANS_LAND.playerStarterPieces.map((p) => p.defId)).not.toContain("lightning_rod");

      // Required Arc 4 kit + Hijack Cannon + Arc 2/3 cross-arc column-map tools present in Bin.
      for (const requiredId of [
        "armor_block",
        "cryo_rail",
        "siphon",
        "reflector",
        "retaliation_core",
        "overflow_core",
        "hijack_cannon",
        "echo_frame",
        "shuttle_doubler",
        "capacitor",
        "portal_in",
        "portal_out",
        "rail_cannon",
        "aegis_clamp",
        "booster_coil",
      ]) {
        expect(ARC4_L09_NO_MANS_LAND.playerTrayDefIds).toContain(requiredId);
      }
    });

    it("uses 100% honest rivalTwin hardware ONLY and fields both enemy_lightning_rod and enemy_reflector", () => {
      const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const enemyDefIds = ARC4_L09_NO_MANS_LAND.enemyInitialPieces.map((p) => p.defId);

      expect(enemyDefIds).toContain("enemy_lightning_rod");
      expect(enemyDefIds).toContain("enemy_reflector");
      expect(enemyDefIds).toContain("enemy_cryo");
      expect(enemyDefIds).toContain("enemy_hijack_cannon");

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

    it("provides 3 plain landmark-based hints & description with ZERO Time Spine/forecast refs, (x, y) coords, or compass words", () => {
      const hints = ARC4_L09_NO_MANS_LAND.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const text of [...hints, ARC4_L09_NO_MANS_LAND.description]) {
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b(col|column|row)\s*\d+\b/i);
        expect(text).not.toMatch(/\bC[1-5]\b/);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\b/);
        expect(text).not.toMatch(/\b(time\s*spine|forecast|timeline|sidebar)\b/i);
      }
    });

    it("Barrage runs cleanly (zero spills, zero clashes) with staggered Cryo, Siphon, Hammer, and Shield beats", () => {
      const passive = play([]);
      expect(passive.rivalClashes).toEqual([]);
      expect(passive.rivalSpills).toEqual([]);

      // Grace ticks: zero rival hits before tick 4 and zero beams before tick 3.
      expect(passive.rivalHits.every((h) => h.tick >= 4)).toBe(true);
      expect(passive.enemySiphonTicks).toEqual([3, 6, 9, 12, 15]);
      expect(passive.enemyCryoBatteryTicks).toEqual([4, 7, 10, 13, 16]);

      // Staggered strikes: Col 1 (5 dmg on 4, 7, 10, 13, 16) + Col 3 (6 dmg on 6, 10, 14).
      expect(passive.rivalHits.map((h) => ({ tick: h.tick, raw: h.raw, x: h.x }))).toEqual([
        { tick: 4, raw: 5, x: 1 },
        { tick: 6, raw: 6, x: 3 },
        { tick: 7, raw: 5, x: 1 },
        { tick: 10, raw: 5, x: 1 },
        { tick: 10, raw: 6, x: 3 },
        { tick: 13, raw: 5, x: 1 },
        { tick: 14, raw: 6, x: 3 },
        { tick: 16, raw: 5, x: 1 },
      ]);

      // Col 4 Shield Wall raises ⛨ 4 on all even ticks ≥ 4 and drops to ⛨ 0 on odd ticks.
      for (let tick = 4; tick <= passive.ticks; tick++) {
        expect(passive.rivalShieldsByTick.get(tick) ?? 0, `Rival shield on tick ${tick}`).toBe(tick % 2 === 0 ? 4 : 0);
      }
    });

    it("verifies enemy_lightning_rod exact T → T+1 → T+2 reactive Cryo timing", () => {
      // Unarmored Heavy Core (2,4) → Booster (2,3) → Rail Cannon (2,2):
      // Heavy emits 3 on tick 3 → Booster makes 5 on tick 4 → Rail Cannon deals 5 unblocked dmg on tick 5 (odd tick, ⛨ 0)!
      // T=5: enemy loses 5 HP → enemy_lightning_rod emits 5-orb on tick 5.
      // T+1=6: enemy_lightning_rod fires 2-tick Cryo beam down Col 2 on tick 6.
      // T+2=7 & T+3=8: player Col 2 is frozen!
      const probe = play([[at("booster_coil", 2, 3), at("rail_cannon", 2, 2)]]);
      const firstHit = probe.playerHits.find((h) => h.hpLoss > 0)!;
      expect(firstHit.tick).toBe(5);
      expect(firstHit.hpLoss).toBe(5);

      expect(probe.enemyRetaliationProduces[0]).toMatchObject({ tick: 5, value: 5, x: 2, y: 3 });
      expect(probe.lightningRodFires[0]).toMatchObject({ tick: 6, targetX: 2, duration: 2 });
      expect(probe.col2FrozenTicks).toContain(7);
      expect(probe.col2FrozenTicks).toContain(8);
    });
  });

  describe("2. Passive play, naive unmapped builds, and column-map sensitivity (shifting wins into danger loses)", () => {
    it("passive play loses cleanly on tick 16 with Barrage at full HP", () => {
      const passive = play([]);
      expect(passive.final.outcome).toBe("defeat");
      expect(passive.ticks).toBe(16);
      expect(passive.final.player.hp).toBe(0);
      expect(passive.final.enemy.hp).toBe(ARC4_L09_NO_MANS_LAND.enemyMaxHp);
    });

    it("naive ignore-the-map build placed straight into unarmored Cryo & Lightning Rod columns loses cleanly", () => {
      const naive = play([
        [at("booster_coil", 2, 3), at("rail_cannon", 2, 2)],
        [at("rail_cannon", 0, 3), at("aegis_clamp", 4, 3)],
      ]);
      expect(naive.final.outcome).toBe("defeat");
      expect(naive.lightningRodFires.length).toBeGreaterThan(0);
      expect(naive.final.enemy.hp).toBeGreaterThan(40);
    });

    it("mandatory Dump Test (D18): plausibly dumping the entire 18-card Bin across the board ignoring column discipline loses cleanly", () => {
      // Dump A: All 18 cards dumped legally — wires all 3 starter cores + Retaliation/Capacitor + Overflow/Clamp + Hijack
      // + Siphon + Cryo + Portals + Echo Frame + Shuttle 2×, placing plates in safe columns and engines in unarmored danger columns.
      const dumpAllWiredA = play([
        [at("booster_coil", 2, 3), at("rail_cannon", 2, 2), at("armor_block", 4, 0)],
        [at("straight_pipe", 0, 3), at("rail_cannon", 0, 2), at("aegis_clamp", 4, 3)],
        [at("retaliation_core", 1, 4), at("capacitor", 1, 3)],
        [at("overflow_core", 1, 1), at("aegis_clamp", 1, 0)],
        [at("hijack_cannon", 3, 2, 0, false)],
        [at("siphon", 3, 1), at("cryo_rail", 2, 1)],
        [at("reflector", 3, 0), at("portal_in", 0, 1), at("portal_out", 4, 1)],
        [at("echo_frame", 0, 0, 1)],
        [at("shuttle_doubler", 3, 3, 1)],
      ]);
      expect(dumpAllWiredA.final.tray).toHaveLength(0);
      expect(dumpAllWiredA.final.outcome).toBe("defeat");
      expect(dumpAllWiredA.final.enemy.hp).toBeGreaterThan(50);

      // Dump B: All 18 cards dumped legally — shields Col 0, guns Cols 2 & 4, reactive engines in Col 1,
      // Echo Frame wrapping Col 2 Siphon & Shuttle 2× in Col 3, ignoring Barrage's column identities.
      const dumpAllWiredB = play([
        [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2), at("straight_pipe", 4, 3)],
        [at("rail_cannon", 2, 3), at("rail_cannon", 4, 2), at("armor_block", 3, 0)],
        [at("retaliation_core", 1, 4), at("capacitor", 1, 3)],
        [at("overflow_core", 1, 2), at("aegis_clamp", 1, 1)],
        [at("reflector", 4, 0), at("cryo_rail", 3, 2)],
        [at("siphon", 2, 1), at("portal_in", 3, 1), at("portal_out", 4, 1)],
        [at("hijack_cannon", 0, 0, 0, false)],
        [at("echo_frame", 2, 2, 0)],
        [at("shuttle_doubler", 3, 3, 1)],
      ]);
      expect(dumpAllWiredB.final.tray).toHaveLength(0);
      expect(dumpAllWiredB.final.outcome).toBe("defeat");
      expect(dumpAllWiredB.enemySiphonTaps.length).toBeGreaterThan(0);

      // Dump C: Even with Hijack Cannon placed on exposed Col 4 + Standing Wave in Col 3 + Booster+Cannon in Col 2,
      // dumping the rest of the 18-card Bin (including Echo Frame & Shuttle 2×) without column discipline still loses!
      const dumpWithHijackC = play([
        [at("hijack_cannon", 4, 3, 0, true)],
        [at("booster_coil", 2, 3), at("rail_cannon", 2, 2), at("straight_pipe", 0, 3)],
        [at("aegis_clamp", 0, 2), at("retaliation_core", 1, 4)],
        [at("capacitor", 1, 3), at("rail_cannon", 1, 2), at("armor_block", 4, 0)],
        [at("overflow_core", 3, 2), at("aegis_clamp", 3, 1)],
        [at("reflector", 3, 0), at("cryo_rail", 2, 1)],
        [at("siphon", 4, 1), at("portal_in", 0, 1), at("portal_out", 4, 2)],
        [at("echo_frame", 0, 0, 1)],
        [at("shuttle_doubler", 1, 0, 1)],
      ]);
      expect(dumpWithHijackC.final.tray).toHaveLength(0);
      expect(dumpWithHijackC.final.outcome).toBe("defeat");
      expect(dumpWithHijackC.lightningRodFires.length).toBeGreaterThan(0);

      // Dump D (Astra regression): 18-card dump opening with Hijack on Col 4 and dumping the rest of the Bin
      // (including Echo Frame & Shuttle 2×) without armoring Col 2 or mirroring Col 1 must lose cleanly.
      const dumpAstra18 = play([
        [at("hijack_cannon", 4, 3, 0, true)],
        [at("booster_coil", 2, 3), at("rail_cannon", 0, 2), at("straight_pipe", 0, 3)],
        [at("aegis_clamp", 2, 2), at("retaliation_core", 3, 2)],
        [at("capacitor", 4, 1), at("rail_cannon", 1, 2), at("armor_block", 4, 0)],
        [at("overflow_core", 1, 3), at("aegis_clamp", 3, 1)],
        [at("reflector", 3, 0), at("cryo_rail", 2, 1)],
        [at("siphon", 1, 4), at("portal_in", 0, 1), at("portal_out", 4, 2)],
        [at("echo_frame", 0, 0, 1)],
        [at("shuttle_doubler", 1, 0, 1)],
      ]);
      expect(dumpAstra18.final.tray).toHaveLength(0);
      expect(dumpAstra18.final.outcome).toBe("defeat");
      expect(dumpAstra18.final.enemy.hp).toBeGreaterThan(0);

      // Dump E: Actively wiring Echo Frame wrapping Booster Coil (unarmored Col 2) and Shuttle 2× (unarmored Cols 0–1)
      // while dumping the entire 18-card Bin without column discipline still loses cleanly!
      const dumpActiveEchoShuttleE = play([
        [at("echo_frame", 2, 3), at("booster_coil", 2, 2)],
        [at("rail_cannon", 2, 0), at("shuttle_doubler", 0, 3)],
        [at("rail_cannon", 0, 2), at("aegis_clamp", 1, 2), at("armor_block", 4, 0)],
        [at("retaliation_core", 1, 4), at("aegis_clamp", 4, 3)],
        [at("hijack_cannon", 3, 2, 0, false)],
        [at("overflow_core", 3, 4), at("capacitor", 3, 3)],
        [at("reflector", 3, 0), at("cryo_rail", 3, 1)],
        [at("siphon", 4, 1), at("portal_in", 0, 1), at("portal_out", 1, 1)],
        [at("straight_pipe", 0, 0)],
      ]);
      expect(dumpActiveEchoShuttleE.final.tray).toHaveLength(0);
      expect(dumpActiveEchoShuttleE.final.outcome).toBe("defeat");
      expect(dumpActiveEchoShuttleE.final.enemy.hp).toBeGreaterThan(0);
    });

    it("column-map sensitivity: shifting Win 1's Reflector + Portal one column left (from Siphon Col 1 into Cryo Col 0) loses cleanly", () => {
      const shiftedHint3 = play([
        [at("reflector", 0, 1, 1), at("portal_in", 0, 2, 2), at("armor_block", 2, 0)],
        [at("portal_out", 3, 2), at("rail_cannon", 3, 1), at("straight_pipe", 4, 3)],
        [at("aegis_clamp", 4, 2), at("booster_coil", 2, 3)],
        [at("rail_cannon", 2, 2)],
      ]);
      expect(shiftedHint3.final.outcome).toBe("defeat");
      expect(shiftedHint3.playerReflects.some((r) => r.column === 0 && r.beamKind === "cryo")).toBe(true);
      expect(shiftedHint3.playerReflects.some((r) => r.column === 1 && r.beamKind === "siphon")).toBe(false);
    });

    it("column-map sensitivity: shifting Win 4's Standing Wave & Retaliation Bank into unarmored danger columns loses cleanly", () => {
      // Exact same pieces & wiring as WIN4_STANDING_WAVE_RETAL_CAP, but shifted from safe Col 3 into
      // unarmored Siphon Col 1 and stripping Armor from Col 0 (even keeping Hijack in Col 4!):
      const shiftedDanger = play([
        [at("overflow_core", 1, 1), at("aegis_clamp", 1, 0)],
        [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
        [at("retaliation_core", 1, 4), at("capacitor", 1, 3)],
        [at("rail_cannon", 1, 2), at("rail_cannon", 2, 3)],
        [at("hijack_cannon", 4, 3, 0, true)],
      ]);
      expect(shiftedDanger.final.outcome).toBe("defeat");
      // Siphon in Col 1 actively robs the player's unarmored engines!
      expect(shiftedDanger.enemySiphonTaps.length).toBeGreaterThan(0);
    });

    it("column-map sensitivity: shifting Hijack Cannon from exposed Col 4 into mirrored Col 3 triggers enemy_reflector and loses", () => {
      // Exact same pieces as WIN4, but shifting Hijack Cannon into Col 3 (enemy_reflector) + danger cols:
      const shiftedIntoReflector = play(
        [
          [at("overflow_core", 1, 1), at("aegis_clamp", 1, 0)],
          [at("booster_coil", 0, 3), at("aegis_clamp", 0, 2)],
          [at("retaliation_core", 1, 4), at("capacitor", 1, 3)],
          [at("rail_cannon", 1, 2), at("rail_cannon", 2, 3)],
          [at("hijack_cannon", 3, 3, 0, false)],
        ],
        {
          5: (s) => {
            const coreR = s.player.board.pieces.find((p) => p.instanceId === "a4l09-core-r")!;
            return moveOrThrow(s, coreR.instanceId, 3, 4);
          },
        },
      );
      expect(shiftedIntoReflector.final.outcome).toBe("defeat");
      expect(shiftedIntoReflector.enemyReflects.some((r) => r.column === 3 && r.beamKind === "siphon")).toBe(true);
    });

    it("blind beam spam up Col 3 is punished by Barrage's enemy_reflector (Cryo freezes own lane; Siphon feeds Barrage's trap Cannon)", () => {
      // Cryo spam up Col 3 bounces straight back down Col 3.
      const blindCryo = play([[at("cryo_rail", 3, 3)]], {
        1: (s) => {
          const coreR = s.player.board.pieces.find((p) => p.instanceId === "a4l09-core-r")!;
          return moveOrThrow(s, coreR.instanceId, 3, 4);
        },
      });
      expect(blindCryo.final.outcome).toBe("defeat");
      expect(blindCryo.enemyReflects.some((r) => r.column === 3 && r.beamKind === "cryo")).toBe(true);

      // Siphon spam up Col 3 with a Straight Pipe between core and Hijack Cannon:
      // Core emits on even ticks (4, 6, 8…), the same tick Siphon fires — enemy_reflector bounces
      // the Siphon straight back down Col 3, steals the fresh 2-orb right off the core, and dumps
      // it East into Barrage's trap Rail Cannon at (4,4)!
      const blindSiphon = play(
        [
          [at("straight_pipe", 3, 3)],
          [at("hijack_cannon", 3, 2, 0, false)],
          [at("booster_coil", 2, 3), at("rail_cannon", 2, 2)],
        ],
        {
          1: (s) => {
            const coreR = s.player.board.pieces.find((p) => p.instanceId === "a4l09-core-r")!;
            return moveOrThrow(s, coreR.instanceId, 3, 4);
          },
        },
      );
      expect(blindSiphon.final.outcome).toBe("defeat");
      expect(blindSiphon.enemyReflects.some((r) => r.column === 3 && r.beamKind === "siphon")).toBe(true);
      expect(blindSiphon.enemySiphonTaps.some((t) => t.column === 3 && t.reflected)).toBe(true);
      expect(blindSiphon.rivalHits.some((h) => h.x === 4 && h.y === 4)).toBe(true);
    });
  });

  describe("3. Verified winning builds (static & adaptive wins, 0 clashes, strict single-card ablations for EVERY non-pipe card)", () => {
    it("Win 1 (Hint-3 literal replay, static): Armor, Mirror & Portal Map wins in target window with 0 clashes", () => {
      const run = play(WIN1_ARMOR_PORTAL_MAP);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBeGreaterThanOrEqual(22);
      expect(run.ticks).toBeLessThanOrEqual(34);
      expect(run.playerClashes).toEqual([]);
      expect(run.lightningRodFires.length).toBeGreaterThan(0);
      expect(run.playerArmorStops).toBeGreaterThan(0);
      expect(run.playerPortalWarps).toBeGreaterThan(0);
      expect(run.playerReflects.some((r) => r.column === 1 && r.beamKind === "siphon")).toBe(true);
    });

    it("Win 2 (static): Reflector Counter-Punch & Hijack Economy wins cleanly with 0 clashes", () => {
      const run = play(WIN2_REFLECTOR_HIJACK);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBeGreaterThanOrEqual(22);
      expect(run.ticks).toBeLessThanOrEqual(34);
      expect(run.playerClashes).toEqual([]);
      expect(run.lightningRodFires.length).toBeGreaterThan(0);
      expect(run.playerReflects.some((r) => r.column === 1 && r.beamKind === "siphon")).toBe(true);
      expect(run.playerSiphonTaps.some((t) => t.column === 4 && !t.reflected)).toBe(true);
    });

    it("Win 3: Primitive Siphon-to-Clamp + Cryo Rail Disruption + Retaliation wins cleanly (0 clashes, 0 spills)", () => {
      const run = play(WIN3_SIPHON_CRYO_RETAL, WIN3_ACTIONS);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBeGreaterThanOrEqual(22);
      expect(run.ticks).toBeLessThanOrEqual(34);
      expect(run.playerClashes).toEqual([]);
      expect(run.playerSpills).toEqual([]);
      expect(run.lightningRodFires.length).toBeGreaterThan(0);
      expect(run.playerSiphonTaps.some((t) => t.column === 4 && t.value === 4)).toBe(true);
      expect(run.playerSlowHits.some((h) => h.targetX === 1)).toBe(true);
      expect(run.playerRetaliationProduces).toBeGreaterThan(0);
    });

    it("Win 4 (static): Standing Wave (Overflow Core) + Retaliation Capacitor Bank + Hijack wins cleanly with 0 clashes", () => {
      const run = play(WIN4_STANDING_WAVE_RETAL_CAP);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBeGreaterThanOrEqual(22);
      expect(run.ticks).toBeLessThanOrEqual(34);
      expect(run.playerClashes).toEqual([]);
      expect(run.lightningRodFires.length).toBeGreaterThan(0);
      expect(run.playerOverflowProduces).toBeGreaterThan(0);
      expect(run.playerRetaliationProduces).toBeGreaterThan(0);
      expect(run.playerCapReleases.length).toBeGreaterThan(0);
    });

    it("Win 5a (adaptive 2-edit via movePiece + rotatePiece): re-aiming a misplaced Reflector on Turn 7 flips Defeat into Victory", () => {
      const unadapted = play(ADAPT_MOVE_ROT_BASE);
      expect(unadapted.final.outcome).toBe("defeat");
      expect(unadapted.lightningRodFires.length).toBeGreaterThan(0);

      const adapted = play(ADAPT_MOVE_ROT_BASE, {
        7: (s) => {
          const rfl = s.player.board.pieces.find((p) => p.defId === "reflector")!;
          const moved = moveOrThrow(s, rfl.instanceId, 1, 1);
          return rotateOrThrow(moved, rfl.instanceId, 1);
        },
      });
      expect(adapted.final.outcome).toBe("victory");
      expect(adapted.ticks).toBeGreaterThanOrEqual(22);
      expect(adapted.ticks).toBeLessThanOrEqual(34);
      expect(adapted.playerClashes).toEqual([]);
      expect(adapted.lightningRodFires.length).toBeGreaterThan(0);
      expect(adapted.playerReflects.some((r) => r.column === 1 && r.beamKind === "siphon")).toBe(true);
    });

    it("Win 5b (adaptive 2-edit via placePiece): bolting Armor + Reflector on Turn 6 flips Defeat into Victory", () => {
      const unadapted = play(ADAPT_PLACE_BASE);
      expect(unadapted.final.outcome).toBe("defeat");
      expect(unadapted.lightningRodFires.length).toBeGreaterThan(0);

      const adapted = play(ADAPT_PLACE_BASE, {
        6: (s) => {
          let next = place(s, at("armor_block", 2, 0));
          next = place(next, at("reflector", 1, 1, 1));
          return next;
        },
      });
      expect(adapted.final.outcome).toBe("victory");
      expect(adapted.ticks).toBeGreaterThanOrEqual(22);
      expect(adapted.ticks).toBeLessThanOrEqual(34);
      expect(adapted.playerClashes).toEqual([]);
      expect(adapted.lightningRodFires.length).toBeGreaterThan(0);
    });

    it("Win 6 (Cross-Arc Echo Frame showcase, static): Echo Frame wrapping Booster Coil in safe Col 3 double-dips stolen 5-orbs (5 → 7 → 9) and wins with 0 clashes", () => {
      const run = play(WIN6_ECHO_FRAME_DOUBLE_BOOST);
      expect(run.final.outcome).toBe("victory");
      expect(run.final.player.hp).toBeGreaterThan(0);
      expect(run.ticks).toBeGreaterThanOrEqual(22);
      expect(run.ticks).toBeLessThanOrEqual(34);
      expect(run.playerClashes).toEqual([]);
      expect(run.playerReflects.some((r) => r.column === 1 && r.beamKind === "siphon")).toBe(true);
      expect(run.playerPortalWarps).toBeGreaterThan(0);
      expect(run.playerWrapperEchoes.length).toBeGreaterThanOrEqual(5);
      expect(run.playerHits.some((h) => h.x === 3 && h.raw === 9)).toBe(true);

      // Even closing the gap directly without Echo Frame (only 7 dmg instead of 9 dmg) must lose!
      const withoutEchoDirect = play([
        [at("reflector", 1, 1, 1), at("portal_in", 1, 2, 2), at("portal_out", 3, 2)],
        [at("booster_coil", 3, 1), at("rail_cannon", 3, 0)],
        [at("cryo_rail", 4, 3), at("armor_block", 2, 0)],
        [at("aegis_clamp", 2, 3)],
      ]);
      expect(withoutEchoDirect.final.outcome).toBe("defeat");
    });

    it("Win 7 (Cross-Arc Shuttle 2× showcase, static): Shuttle 2× bridges safe Cols 3–4 (5 → 10 dmg on Track A, 2 → ⛨ 4 shield on Track B) and wins with 0 clashes", () => {
      const run = play(WIN7_SHUTTLE_SAFE_BRIDGE);
      expect(run.final.outcome).toBe("victory");
      expect(run.final.player.hp).toBeGreaterThan(0);
      expect(run.ticks).toBeGreaterThanOrEqual(22);
      expect(run.ticks).toBeLessThanOrEqual(34);
      expect(run.playerClashes).toEqual([]);
      expect(run.playerReflects.some((r) => r.column === 1 && r.beamKind === "siphon")).toBe(true);
      expect(run.playerPortalWarps).toBeGreaterThan(0);
      // Real shuttle_slide events on BOTH tracks (Track A 5 → 10 sliding to lane 1, Track B 2 → 4 sliding back to lane 0).
      expect(run.playerShuttleSlides.some((s) => s.toLane === 1 && s.fromValue === 5 && s.toValue === 10)).toBe(true);
      expect(run.playerShuttleSlides.some((s) => s.toLane === 0 && s.fromValue === 2 && s.toValue === 4)).toBe(true);
      expect(run.playerHits.some((h) => h.x === 3 && h.raw === 10)).toBe(true);

      // Even replacing Shuttle 2× with straight wiring (no 2× doubling) must lose!
      const withoutShuttleDirect = play([
        [at("reflector", 1, 1, 1), at("portal_in", 1, 2, 2), at("portal_out", 3, 3)],
        [at("rail_cannon", 3, 2), at("aegis_clamp", 4, 3)],
      ]);
      expect(withoutShuttleDirect.final.outcome).toBe("defeat");
    });

    it("strict single-card deletion ablations: EVERY remaining non-pipe card in the Bin (all 17 instances, incl. echo_frame, shuttle_doubler, both cannons & clamps) causes defeat when deleted alone", () => {
      // Standing Wave build (uses overflow_core + both aegis_clamp copies + armor + reflector + portal + booster + both cannons).
      const swBuild: Placement[][] = [
        [at("overflow_core", 3, 4), at("aegis_clamp", 3, 3)],
        [at("aegis_clamp", 0, 3), at("portal_in", 1, 2, 2)],
        [at("portal_out", 3, 2), at("rail_cannon", 3, 1), at("armor_block", 2, 0)],
        [at("reflector", 1, 1, 1), at("booster_coil", 2, 3)],
        [at("rail_cannon", 2, 2)],
      ];

      // Dedicated Cryo-on-Col-4 build (pre-freezing Barrage's even-tick Shield Wall lets Booster+Cannon punch through).
      const cryoWinBuild: Placement[][] = [
        [at("cryo_rail", 4, 3), at("armor_block", 0, 0), at("booster_coil", 0, 3)],
        [at("rail_cannon", 0, 2), at("reflector", 1, 1, 1)],
        [at("portal_in", 1, 2, 2), at("portal_out", 3, 2)],
        [at("rail_cannon", 3, 1), at("aegis_clamp", 2, 3)],
      ];

      // Dedicated Capacitor-Clamp build (period-4 Capacitor blocks 4 of 6 on every Col-3 Hammer).
      const capWinBuild: Placement[][] = [
        [at("capacitor", 4, 3), at("aegis_clamp", 4, 2)],
        [at("reflector", 1, 1, 1), at("portal_in", 1, 2, 2)],
        [at("portal_out", 3, 2), at("booster_coil", 3, 1)],
        [at("rail_cannon", 3, 0)],
      ];

      interface AblationCase {
        defId: string;
        occurrence: number;
        label: string;
        build: Placement[][];
        actions?: Record<number, (s: CombatState) => CombatState>;
      }

      const ablations: AblationCase[] = [
        { defId: "armor_block", occurrence: 0, label: "armor_block (Win 3)", build: WIN3_SIPHON_CRYO_RETAL, actions: WIN3_ACTIONS },
        { defId: "reflector", occurrence: 0, label: "reflector (Win 1)", build: WIN1_ARMOR_PORTAL_MAP },
        { defId: "cryo_rail", occurrence: 0, label: "cryo_rail (Win 3)", build: WIN3_SIPHON_CRYO_RETAL, actions: WIN3_ACTIONS },
        { defId: "siphon", occurrence: 0, label: "siphon (Win 3)", build: WIN3_SIPHON_CRYO_RETAL, actions: WIN3_ACTIONS },
        { defId: "hijack_cannon", occurrence: 0, label: "hijack_cannon (Win 2)", build: WIN2_REFLECTOR_HIJACK },
        { defId: "retaliation_core", occurrence: 0, label: "retaliation_core (Win 3)", build: WIN3_SIPHON_CRYO_RETAL, actions: WIN3_ACTIONS },
        { defId: "overflow_core", occurrence: 0, label: "overflow_core (Standing Wave)", build: swBuild },
        { defId: "echo_frame", occurrence: 0, label: "echo_frame (Win 6 Echo Double-Boost)", build: WIN6_ECHO_FRAME_DOUBLE_BOOST },
        { defId: "shuttle_doubler", occurrence: 0, label: "shuttle_doubler (Win 7 Shuttle Bridge)", build: WIN7_SHUTTLE_SAFE_BRIDGE },
        { defId: "capacitor", occurrence: 0, label: "capacitor (Win 4)", build: WIN4_STANDING_WAVE_RETAL_CAP },
        { defId: "portal_in", occurrence: 0, label: "portal_in (Win 1)", build: WIN1_ARMOR_PORTAL_MAP },
        { defId: "portal_out", occurrence: 0, label: "portal_out (Win 1)", build: WIN1_ARMOR_PORTAL_MAP },
        { defId: "booster_coil", occurrence: 0, label: "booster_coil (Win 1)", build: WIN1_ARMOR_PORTAL_MAP },
        { defId: "rail_cannon", occurrence: 0, label: "rail_cannon #1 (Win 1)", build: WIN1_ARMOR_PORTAL_MAP },
        { defId: "rail_cannon", occurrence: 1, label: "rail_cannon #2 (Win 1)", build: WIN1_ARMOR_PORTAL_MAP },
        { defId: "aegis_clamp", occurrence: 0, label: "aegis_clamp #1 loop (Standing Wave)", build: swBuild },
        { defId: "aegis_clamp", occurrence: 1, label: "aegis_clamp #2 seed (Standing Wave)", build: swBuild },
      ];

      // Verify our ablation table covers EVERY SINGLE non-pipe card instance in the Bin (exact multiset match!).
      const pipeIds = new Set(["straight_pipe", "elbow_pipe"]);
      const expectedNonPipeCards = ARC4_L09_NO_MANS_LAND.playerTrayDefIds.filter((id) => !pipeIds.has(id)).sort();
      const testedNonPipeCards = ablations.map((a) => a.defId).sort();
      expect(testedNonPipeCards).toEqual(expectedNonPipeCards);

      // Run every strict single-card deletion: base build wins cleanly (0 clashes), deleting ONLY that card loses!
      for (const c of ablations) {
        const base = play(c.build, c.actions);
        expect(base.final.outcome, `Base win for ${c.label}`).toBe("victory");
        expect(base.playerClashes, `Base clashes for ${c.label}`).toEqual([]);

        const ablated = play(removeCardOccurrence(c.build, c.defId, c.occurrence), c.actions);
        expect(
          ablated.final.outcome,
          `Deleting ONLY ${c.label} must cause defeat (got ${ablated.final.outcome} at t${ablated.ticks}, eHp=${ablated.final.enemy.hp})`,
        ).toBe("defeat");
      }

      // Bonus dedicated proofs for Cryo-on-Col-4 and Capacitor-vs-Pipe-vs-Direct-Clamp:
      const cryoWin = play(cryoWinBuild);
      const cryoAblated = play(removeCardOccurrence(cryoWinBuild, "cryo_rail", 0));
      expect(cryoWin.final.outcome).toBe("victory");
      expect(cryoWin.ticks).toBeLessThanOrEqual(34);
      expect(cryoWin.playerClashes).toEqual([]);
      expect(cryoWin.playerSlowHits.some((h) => h.targetX === 4)).toBe(true);
      expect(cryoAblated.final.outcome).toBe("defeat");

      const swWin = play(swBuild);
      expect(swWin.ticks).toBeLessThanOrEqual(34);
      expect(swWin.playerOverflowProduces).toBeGreaterThanOrEqual(10);

      const capWin = play(capWinBuild);
      const capDeleted = play(removeCardOccurrence(capWinBuild, "capacitor", 0));
      const capReplacedByPipe = play(
        capWinBuild.map((t) => t.map((p) => (p.defId === "capacitor" ? { ...p, defId: "straight_pipe" } : p))),
      );
      const capDirectClamp = play([
        [at("aegis_clamp", 4, 3)],
        [at("reflector", 1, 1, 1), at("portal_in", 1, 2, 2)],
        [at("portal_out", 3, 2), at("booster_coil", 3, 1)],
        [at("rail_cannon", 3, 0)],
      ]);
      expect(capWin.final.outcome).toBe("victory");
      expect(capWin.playerClashes).toEqual([]);
      expect(capWin.playerCapReleases.length).toBeGreaterThanOrEqual(8);
      expect(capDeleted.final.outcome).toBe("defeat");
      expect(capReplacedByPipe.final.outcome).toBe("defeat");
      expect(capDirectClamp.final.outcome).toBe("defeat");
    });
  });
});
