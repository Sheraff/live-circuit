import { describe, expect, it } from "vitest";
import { movePiece, placePiece, rotatePiece } from "../../../engine/actions";
import { MIRROR_PREFIX, PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L10_THE_REFLECTION, THE_REFLECTION_MIRROR_ANNOUNCEMENT } from "./l10_the_reflection";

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

interface RunLog {
  final: CombatState;
  ticks: number;
  mirrorActivatedTick: number | null;
  mirrorAnnouncementSeen: string | null;
  pHpAtMirror: number | null;
  eHpAtMirror: number | null;
  playerHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  playerSlowHitsP1: Array<{ tick: number; fromX: number; fromY: number; targetX: number; targetY: number }>;
  playerSlowHitsP2: Array<{ tick: number; fromX: number; fromY: number; targetX: number; targetY: number }>;
  rivalSlowHits: Array<{ tick: number; fromX: number; fromY: number; targetX: number; targetY: number }>;
  playerSiphonTaps: Array<{ tick: number; value: number; column: number; reflected?: boolean }>;
  rivalSiphonTaps: Array<{ tick: number; value: number; column: number }>;
  playerReflects: Array<{ tick: number; beamKind: "cryo" | "siphon"; column: number }>;
  playerRetaliations: Array<{ tick: number; value: number; x: number; y: number }>;
  playerOverflows: Array<{ tick: number; value: number; x: number; y: number }>;
  playerReleases: Array<{ tick: number; value: number; x: number; y: number }>;
  playerClashes: Array<{ tick: number; x: number; y: number }>;
  rivalClashes: Array<{ tick: number; x: number; y: number }>;
  rivalSpills: Array<{ tick: number; fromX: number; fromY: number; value: number }>;
  usedDefIds: Set<string>;
}

function freshState(enc: EncounterDefinition = ARC4_L10_THE_REFLECTION): CombatState {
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
  onMirrorTurn?: (state: CombatState, p2TurnIndex: number) => CombatState,
  enc: EncounterDefinition = ARC4_L10_THE_REFLECTION,
): RunLog {
  let state = freshState(enc);
  let p2TurnIndex = 0;

  const log: RunLog = {
    final: state,
    ticks: 0,
    mirrorActivatedTick: null,
    mirrorAnnouncementSeen: null,
    pHpAtMirror: null,
    eHpAtMirror: null,
    playerHits: [],
    rivalHits: [],
    playerSlowHitsP1: [],
    playerSlowHitsP2: [],
    rivalSlowHits: [],
    playerSiphonTaps: [],
    rivalSiphonTaps: [],
    playerReflects: [],
    playerRetaliations: [],
    playerOverflows: [],
    playerReleases: [],
    playerClashes: [],
    rivalClashes: [],
    rivalSpills: [],
    usedDefIds: new Set<string>(),
  };

  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const todo = build[state.turn - 1];
    if (todo) {
      for (const p of todo) {
        state = place(state, p);
        log.usedDefIds.add(p.defId);
      }
    }

    if (state.mirrorActive && onMirrorTurn) {
      const beforeIds = new Set(state.player.board.pieces.map((p) => p.instanceId));
      state = onMirrorTurn(state, p2TurnIndex++);
      for (const piece of state.player.board.pieces) {
        if (!beforeIds.has(piece.instanceId)) log.usedDefIds.add(piece.defId);
      }
    }

    const wasMirror = Boolean(state.mirrorActive);
    const res = stepTick(state, PIECE_DEFS, enc);
    const tick = ++log.ticks;

    if (!wasMirror && res.nextState.mirrorActive) {
      log.mirrorActivatedTick = tick;
      log.mirrorAnnouncementSeen = res.nextState.lastAnnouncement;
      log.pHpAtMirror = res.nextState.player.hp;
      log.eHpAtMirror = res.nextState.enemy.hp;
    }

    for (const e of res.events) {
      collectEvent(log, e, tick, wasMirror);
    }

    state = res.nextState;
  }

  log.final = state;
  return log;
}

function collectEvent(log: RunLog, e: TickEvent, tick: number, wasMirror: boolean): void {
  if (e.type === "damage") {
    const rec = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
    (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(rec);
  } else if (e.type === "slow_hit") {
    const rec = { tick, fromX: e.fromX, fromY: e.fromY, targetX: e.targetX, targetY: e.targetY };
    if (e.sourceSide === "player") {
      (wasMirror ? log.playerSlowHitsP2 : log.playerSlowHitsP1).push(rec);
    } else {
      log.rivalSlowHits.push(rec);
    }
  } else if (e.type === "siphon_tap") {
    if (e.receiverSide === "player") {
      log.playerSiphonTaps.push({ tick, value: e.value, column: e.column, reflected: e.reflected });
    } else {
      log.rivalSiphonTaps.push({ tick, value: e.value, column: e.column });
    }
  } else if (e.type === "beam_reflect" && e.reflectorSide === "player") {
    log.playerReflects.push({ tick, beamKind: e.beamKind, column: e.column });
  } else if (e.type === "produce" && e.side === "player" && e.source === "retaliation") {
    log.playerRetaliations.push({ tick, value: e.value, x: e.x, y: e.y });
  } else if (e.type === "produce" && e.side === "player" && e.source === "overflow") {
    log.playerOverflows.push({ tick, value: e.value, x: e.x, y: e.y });
  } else if (e.type === "accumulate_release" && e.side === "player") {
    log.playerReleases.push({ tick, value: e.value, x: e.x, y: e.y });
  } else if (e.type === "orb_clash") {
    (e.side === "player" ? log.playerClashes : log.rivalClashes).push({ tick, x: e.x, y: e.y });
  } else if (e.type === "orb_spill" && e.side === "enemy") {
    log.rivalSpills.push({ tick, fromX: e.fromX, fromY: e.fromY, value: e.value });
  }
}

/** Asserts every enemy piece on the Phase 2 mirrored board is an honest mirrored twin. */
function expectCleanMirroredEnemyBoard(state: CombatState): void {
  const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
  expect(state.mirrorActive).toBe(true);
  expect(state.enemy.board.pieces.length).toBeGreaterThan(0);
  for (const piece of state.enemy.board.pieces) {
    expect(piece.instanceId.startsWith(MIRROR_PREFIX), `Expected mirrored id, got "${piece.instanceId}"`).toBe(true);
    expect(honestTwins.has(piece.defId), `Mirrored piece "${piece.defId}" must be an honest twin`).toBe(true);
  }
}

// ---------------------------------------------------------------------------
// Verified winning builds (shared across suites & 100% Bin-coverage assertion)
// ---------------------------------------------------------------------------

/** Win 1 — Static Anticipating & Hint-3 Landmark Build (0 Phase 2 edits, showcases Lightning Rod!). */
const STATIC_HINT3_BUILD: Placement[][] = [
  // T1 (7M): Lightning Rod at front of Hammer col (1,0) + Reflector at front of Siphon col (3,0)
  [at("lightning_rod", 1, 0), at("reflector", 3, 0)],
  // T2 (7M): Rail Cannon beside Reflector (4,0) + Pulse (1,4) → Booster (1,3) behind Rod + Armor (0,0)
  [at("rail_cannon", 4, 0, 1), at("pulse_core", 1, 4), at("booster_coil", 1, 3), at("armor_block", 0, 0)],
  // T3 (7M): Rail Cannon (1,2) behind Rod + Standing Wave Overflow (4,4) → Aegis Clamp (4,3)
  [at("rail_cannon", 1, 2), at("overflow_core", 4, 4), at("aegis_clamp", 4, 3)],
  // T4 (4M): Pulse (0,4) → Aegis Clamp (0,3) in armored col 0 to seed Standing Wave
  [at("pulse_core", 0, 4), at("aegis_clamp", 0, 3)],
];

/** Win 2 — Adaptive Phase 1 Rig (loses cleanly in Phase 2 with 0 edits; WINS cleanly with 2 edits!). */
const ADAPTIVE_PHASE1_RIG: Placement[][] = [
  [at("lightning_rod", 1, 0), at("reflector", 3, 0)],
  [at("rail_cannon", 4, 0, 1), at("heavy_core", 4, 4), at("booster_coil", 4, 3), at("armor_block", 0, 0)],
  [at("rail_cannon", 4, 2), at("pulse_core", 0, 4), at("aegis_clamp", 0, 3)],
  [at("overflow_core", 3, 4), at("aegis_clamp", 3, 3)],
];

/** Win 3 — Static Hijack Cannon + Standing Wave `Overflow → Splitter → Booster → Cannon + Clamp`. */
const HIJACK_STANDING_WAVE_BUILD: Placement[][] = [
  [at("hijack_cannon", 1, 1, 0, true), at("pulse_core", 1, 2), at("armor_block", 0, 0)],
  [at("reflector", 3, 0), at("pulse_core", 0, 4), at("aegis_clamp", 0, 3)],
  [at("overflow_core", 4, 3, 3), at("splitter_wedge", 3, 3, 3), at("aegis_clamp", 3, 4, 2)],
  [at("booster_coil", 3, 2), at("rail_cannon", 3, 1)],
];

/** Win 4 — Primitive Siphon + Retaliation Core + Capacitor + Reflector. */
const SIPHON_CAPACITOR_BUILD: Placement[][] = [
  [at("siphon", 1, 2), at("pulse_core", 1, 3), at("capacitor", 2, 2)],
  [at("retaliation_core", 2, 3), at("rail_cannon", 2, 1), at("armor_block", 2, 0)],
  [at("reflector", 3, 0), at("rail_cannon", 4, 0, 1), at("pulse_core", 4, 4)],
  [at("aegis_clamp", 4, 3)],
];

/** Win 5 — Static 1-Tile Timing Offset (`Heavy → Splitter → Cannon / Pipe → Clamp`) + Hijack Cannon + Reflector. */
const OFFSET_SPLITTER_BUILD: Placement[][] = [
  [at("hijack_cannon", 1, 1, 0, true), at("pulse_core", 1, 2), at("armor_block", 0, 0)],
  [at("heavy_core", 4, 3, 3), at("splitter_wedge", 3, 3, 3), at("rail_cannon", 3, 4, 2)],
  [at("straight_pipe", 3, 2), at("aegis_clamp", 3, 1), at("reflector", 3, 0)],
  [at("rail_cannon", 4, 0, 1), at("pulse_core", 0, 4), at("aegis_clamp", 0, 3)],
];

/** Win 6 — Phase 1+2 Cryo Lock (`Pulse → Cryo Rail` freezes Col 1 Hammer in P1, then 2-edit P2 pivot). */
const CRYO_LOCK_BUILD: Placement[][] = [
  [at("pulse_core", 1, 4), at("cryo_rail", 1, 3), at("reflector", 3, 0)],
  [at("rail_cannon", 4, 0, 1), at("heavy_core", 4, 4), at("booster_coil", 4, 3)],
  [at("rail_cannon", 4, 2), at("overflow_core", 3, 4), at("aegis_clamp", 3, 3)],
  [at("armor_block", 0, 0), at("pulse_core", 0, 4), at("aegis_clamp", 0, 3)],
];

function cryoLockP2Pivot(s: CombatState, p2Turn: number): CombatState {
  if (p2Turn !== 0) return s;
  const gun = s.player.board.pieces.find((p) => p.defId === "rail_cannon" && p.x === 4 && p.y === 0)!;
  const rot = rotatePiece(s, PIECE_DEFS, gun.instanceId, 3);
  expect(rot.ok).toBe(true);
  const col1Core = (rot.ok ? rot.state : s).player.board.pieces.find(
    (p) => p.defId === "pulse_core" && p.x === 1 && p.y === 4,
  )!;
  const mv = movePiece(rot.ok ? rot.state : s, PIECE_DEFS, col1Core.instanceId, 4, 1);
  expect(mv.ok).toBe(true);
  return mv.ok ? mv.state : s;
}

/** Removes exactly ONE placement matching `predicate` (strict single-card deletion). */
function removeSinglePlacement(build: Placement[][], predicate: (p: Placement) => boolean): Placement[][] {
  let removed = false;
  const out = build.map((turn) =>
    turn.filter((p) => {
      if (!removed && predicate(p)) {
        removed = true;
        return false;
      }
      return true;
    }),
  );
  if (!removed) throw new Error("removeSinglePlacement matched no placement");
  return out;
}

describe("Arc 4 · Level 10 — The Reflection ☠", () => {
  describe("1. Structural integrity, honest twins, 50% HP mirror gate & landmark hints", () => {
    it("exports required boss metadata, open M 5×5 board, exact 50% HP mirror gate and 1-turn mirror lag", () => {
      expect(ARC4_L10_THE_REFLECTION.id).toBe("arc4-10-the-reflection");
      expect(ARC4_L10_THE_REFLECTION.name).toBe("The Reflection");
      expect(ARC4_L10_THE_REFLECTION.difficulty).toBe(5);
      expect(ARC4_L10_THE_REFLECTION.arcId).toBe("arc-4");
      expect(ARC4_L10_THE_REFLECTION.levelIndex).toBe(10);
      expect(ARC4_L10_THE_REFLECTION.levelKind).toBe("boss");
      expect(ARC4_L10_THE_REFLECTION.boardWidth).toBe(5);
      expect(ARC4_L10_THE_REFLECTION.boardHeight).toBe(5);
      expect(ARC4_L10_THE_REFLECTION.playerStarterPieces).toEqual([]);

      expect(ARC4_L10_THE_REFLECTION.mirrorPlayerBelowHp).toBe(Math.floor(ARC4_L10_THE_REFLECTION.enemyMaxHp / 2));
      expect(ARC4_L10_THE_REFLECTION.mirrorPlayerLag).toBe(1);
      expect(ARC4_L10_THE_REFLECTION.mirrorAnnouncement).toBe(THE_REFLECTION_MIRROR_ANNOUNCEMENT);

      const state = freshState();
      expect(state.enemy.board.pieces).toHaveLength(ARC4_L10_THE_REFLECTION.enemyInitialPieces.length);
      expect(state.tray.map((t) => t.defId)).toEqual(ARC4_L10_THE_REFLECTION.playerTrayDefIds);
      // Curated rev. 3 Bin: lean 19 cards (zero clutter/bloat).
      expect(ARC4_L10_THE_REFLECTION.playerTrayDefIds.length).toBeLessThanOrEqual(19);
      expect(ARC4_L10_THE_REFLECTION.playerTrayDefIds.length).toBe(19);
      expect(state.mirrorActive).toBeUndefined();
    });

    it("uses 100% honest rivalTwin hardware on Phase 1, debuts lightning_rod in Bin and enemy_lightning_rod on boss board", () => {
      const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const enemyDefIds = ARC4_L10_THE_REFLECTION.enemyInitialPieces.map((p) => p.defId);

      // Phase 1 Crossfire Rig must showcase Cryo, Siphon, Armor, Reflector, and enemy_lightning_rod.
      expect(enemyDefIds).toContain("enemy_cryo");
      expect(enemyDefIds).toContain("enemy_siphon");
      expect(enemyDefIds).toContain("enemy_spacer");
      expect(enemyDefIds).toContain("enemy_reflector");
      expect(enemyDefIds).toContain("enemy_lightning_rod");

      for (const defId of enemyDefIds) {
        expect(honestTwins.has(defId), `Rival piece "${defId}" must be an honest twin in PLAYER_TO_ENEMY_TWIN`).toBe(
          true,
        );
      }

      // Explicitly forbid rival-only / legacy non-twin pieces.
      expect(enemyDefIds).not.toContain("enemy_boost_cryo");
      expect(enemyDefIds).not.toContain("enemy_core_doubler");
      expect(enemyDefIds).not.toContain("enemy_slow_emitter");
      expect(enemyDefIds).not.toContain("enemy_accumulator");

      // Every single card in the player's Parts Bin must have an explicit honest twin in PLAYER_TO_ENEMY_TWIN.
      expect(ARC4_L10_THE_REFLECTION.playerTrayDefIds).toContain("lightning_rod");
      expect(ARC4_L10_THE_REFLECTION.playerTrayDefIds).toContain("hijack_cannon");
      for (const defId of ARC4_L10_THE_REFLECTION.playerTrayDefIds) {
        const twin = PLAYER_TO_ENEMY_TWIN[defId];
        expect(twin, `Bin card "${defId}" must be mapped in PLAYER_TO_ENEMY_TWIN`).toBeDefined();
        expect(PIECE_DEFS[twin], `Mapped twin "${twin}" for "${defId}" must exist in PIECE_DEFS`).toBeDefined();
      }
    });

    it("provides 3 plain landmark-based hints & description with ZERO (x, y) coordinates, compass words, or Time Spine / forecast references", () => {
      const hints = ARC4_L10_THE_REFLECTION.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const text of [ARC4_L10_THE_REFLECTION.description, ...hints]) {
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\b/);
        expect(text).not.toMatch(/\b(time\s*spine|spine|forecast|timeline)\b/i);
      }
    });

    it("Phase 1 Crossfire Rig runs cleanly (zero clashes, zero spills) with 2 grace ticks before strikes and 3 before the 5-dmg Hammer", () => {
      const run = play([]);
      expect(run.rivalClashes).toEqual([]);
      expect(run.rivalSpills).toEqual([]);
      // 0 rival damage on ticks 1 and 2; 3-dmg Cannon starts tick 3; 5-dmg Hammer starts tick 4.
      expect(run.rivalHits.some((h) => h.tick <= 2)).toBe(false);
      expect(run.rivalHits[0]).toEqual({ tick: 3, raw: 3, blocked: 0, hpLoss: 3 });
      expect(run.rivalHits[1]).toEqual({ tick: 4, raw: 5, blocked: 0, hpLoss: 5 });
    });
  });

  describe("2. Passive play and naive Phase-1-ignoring rushes lose cleanly", () => {
    it("passive play takes clean Phase 1 pressure and loses on tick 15", () => {
      const run = play([]);
      expect(run.final.outcome).toBe("defeat");
      expect(run.ticks).toBe(15);
      expect(run.final.player.hp).toBe(0);
      expect(run.final.enemy.hp).toBe(ARC4_L10_THE_REFLECTION.enemyMaxHp);
      expect(run.mirrorActivatedTick).toBeNull();
    });

    it("naive center rush into enemy_lightning_rod and enemy_siphon gets frozen, robbed, and loses on tick 13", () => {
      const run = play([
        [at("pulse_core", 2, 4), at("booster_coil", 2, 3), at("rail_cannon", 2, 2)],
        [at("heavy_core", 3, 4), at("rail_cannon", 3, 3)],
      ]);
      expect(run.final.outcome).toBe("defeat");
      expect(run.ticks).toBe(13);
      expect(run.mirrorActivatedTick).toBeNull();
      expect(run.rivalSlowHits.length).toBeGreaterThan(0);
      expect(run.rivalSiphonTaps.length).toBeGreaterThan(0);
    });

    it("naive Phase-1-ignoring flank rushes (2-gun and 3-gun unarmored) lose cleanly in Phase 1", () => {
      const flank2 = play([
        [at("pulse_core", 1, 4), at("booster_coil", 1, 3), at("rail_cannon", 1, 2)],
        [at("heavy_core", 4, 4), at("rail_cannon", 4, 3)],
      ]);
      expect(flank2.final.outcome).toBe("defeat");
      expect(flank2.ticks).toBe(15);
      expect(flank2.mirrorActivatedTick).toBeNull();

      const flank3 = play([
        [at("pulse_core", 1, 4), at("booster_coil", 1, 3), at("rail_cannon", 1, 2)],
        [at("heavy_core", 4, 4), at("rail_cannon", 4, 3)],
        [at("pulse_core", 0, 4), at("aegis_clamp", 0, 3)],
      ]);
      expect(flank3.final.outcome).toBe("defeat");
      expect(flank3.ticks).toBe(15);
      expect(flank3.mirrorActivatedTick).toBeNull();
    });

    it("Astra regression: bare 2-3 piece Turn-1 Hijack Cannon + Pulse/Heavy skips (flipped & unflipped across Col 1, even with Armor) all LOSE cleanly in Phase 1", () => {
      const bareHijackSkips: Array<[string, Placement[][]]> = [
        ["T0 Hijack(1,1,0,F) + Pulse(1,2)", [[at("hijack_cannon", 1, 1, 0, true), at("pulse_core", 1, 2)]]],
        ["T0 Hijack(1,1,0,U) + Pulse(1,2)", [[at("hijack_cannon", 1, 1, 0, false), at("pulse_core", 1, 2)]]],
        ["T0 Hijack(1,0,0,F) + Pulse(1,1)", [[at("hijack_cannon", 1, 0, 0, true), at("pulse_core", 1, 1)]]],
        ["T0 Hijack(1,0,0,U) + Pulse(1,1)", [[at("hijack_cannon", 1, 0, 0, false), at("pulse_core", 1, 1)]]],
        ["T0 Hijack(1,2,0,F) + Pulse(1,3)", [[at("hijack_cannon", 1, 2, 0, true), at("pulse_core", 1, 3)]]],
        ["T0 Hijack(1,2,0,U) + Pulse(1,3)", [[at("hijack_cannon", 1, 2, 0, false), at("pulse_core", 1, 3)]]],
        ["T0 Hijack(1,3,0,F) + Pulse(1,4)", [[at("hijack_cannon", 1, 3, 0, true), at("pulse_core", 1, 4)]]],
        ["T0 Hijack(1,3,0,U) + Pulse(1,4)", [[at("hijack_cannon", 1, 3, 0, false), at("pulse_core", 1, 4)]]],
        [
          "T0 Hijack(1,1,0,F) + Pulse(1,2) + Armor(0,0)",
          [[at("hijack_cannon", 1, 1, 0, true), at("pulse_core", 1, 2), at("armor_block", 0, 0)]],
        ],
        [
          "T0 Hijack(1,1,0,U) + Pulse(1,2) + Armor(2,0)",
          [[at("hijack_cannon", 1, 1, 0, false), at("pulse_core", 1, 2), at("armor_block", 2, 0)]],
        ],
        ["T0 Hijack(1,1,0,F) + Heavy(1,2)", [[at("hijack_cannon", 1, 1, 0, true), at("heavy_core", 1, 2)]]],
        ["T0 Hijack(1,1,0,U) + Heavy(1,2)", [[at("hijack_cannon", 1, 1, 0, false), at("heavy_core", 1, 2)]]],
      ];

      for (const [label, plan] of bareHijackSkips) {
        const run = play(plan);
        expect(run.final.outcome, `${label} must lose cleanly in Phase 1`).toBe("defeat");
        expect(run.final.player.hp, `${label} player HP`).toBe(0);
        expect(run.mirrorActivatedTick, `${label} must die before Phase 2`).toBeNull();
      }
    });

    it("mandatory dump test (D18): plausibly dumping the full curated Bin onto the board without column/mirror discipline loses cleanly", () => {
      // Dump A: Plausibly wires all 19 cards from the Bin onto the 5×5 board across Turns 1–7
      // without respecting the 5-column threats (Col 0 Cryo, Col 2 enemy Reflector + Lightning Rod,
      // Col 3 Siphon) or Phase 2 mirror discipline.
      const fullBinDump: Placement[][] = [
        // T1 (7M): Heavy (3) → Booster (2) → Cannon (2) in center Col 2 (into enemy_lightning_rod!)
        [at("heavy_core", 2, 4), at("booster_coil", 2, 3), at("rail_cannon", 2, 2)],
        // T2 (7M): Hijack Cannon (4) in Col 3 (Siphon column) + Pulse (2) feeding it + Armor (1) in safe Col 4
        [at("hijack_cannon", 3, 1), at("pulse_core", 3, 2), at("armor_block", 4, 0)],
        // T3 (7M): Lightning Rod (4) in Col 0 (exposed to Col 0 Cryo!) + Cryo Rail (3) in Col 2 (bounces off enemy Reflector!)
        [at("lightning_rod", 0, 0), at("cryo_rail", 2, 0)],
        // T4 (7M): Siphon (3) + Pulse (2) in Col 0 behind Rod + Aegis Clamp (2)
        [at("siphon", 0, 2), at("pulse_core", 0, 3), at("aegis_clamp", 1, 2, 1)],
        // T5 (6M): Overflow (3) + Splitter (2) + Straight Pipe (1)
        [at("overflow_core", 1, 4), at("splitter_wedge", 1, 3), at("straight_pipe", 4, 3)],
        // T6 (7M): Retaliation (3) + Capacitor (2) + Rail Cannon (2)
        [at("retaliation_core", 4, 4), at("capacitor", 4, 2), at("rail_cannon", 3, 3)],
        // T7 (5M): Remaining Aegis Clamp (2) + Reflector (3) in safe Col 1
        [at("aegis_clamp", 3, 4), at("reflector", 1, 0)],
      ];
      // Verify every single card in the 19-card Bin is accounted for in the dump plan.
      const dumpedDefIds = fullBinDump.flat().map((p) => p.defId).sort();
      expect(dumpedDefIds).toEqual([...ARC4_L10_THE_REFLECTION.playerTrayDefIds].sort());

      const dumpA = play(fullBinDump);
      expect(dumpA.final.outcome).toBe("defeat");
      expect(dumpA.final.player.hp).toBe(0);

      // Dump B: Plausible "kitchen sink" offensive+defensive dump (even placing Armor on Col 0 and
      // Reflector on Col 3, then dumping reactive cores, welds, cannons, clamps, and splitter across
      // the rest of the board without Phase-2 mirror discipline) still loses cleanly!
      const kitchenSinkDump: Placement[][] = [
        // T1 (6M): Armor (1) + Reflector (3) + Rail Cannon (2)
        [at("armor_block", 0, 0), at("reflector", 3, 0), at("rail_cannon", 4, 0, 1)],
        // T2 (7M): Heavy (3) → Booster (2) → Rail Cannon (2) in center Col 2 (into enemy_lightning_rod!)
        [at("heavy_core", 2, 4), at("booster_coil", 2, 3), at("rail_cannon", 2, 2)],
        // T3 (7M): Hijack Cannon (4) at (2,0) flipped [Siphon (2,0) into enemy Reflector!, Cannon (1,0)] + Pulse (2) + Pipe (1)
        [at("hijack_cannon", 2, 0, 0, true), at("pulse_core", 2, 1), at("straight_pipe", 0, 2)],
        // T4 (7M): Pulse (2) → Clamp (2) + Retaliation (3)
        [at("pulse_core", 0, 4), at("aegis_clamp", 0, 3), at("retaliation_core", 4, 4)],
        // T5 (7M): Overflow (3) + Splitter (2) + Clamp (2)
        [at("overflow_core", 1, 4), at("splitter_wedge", 1, 3), at("aegis_clamp", 1, 2)],
        // T6 (7M): Lightning Rod (4) in Col 3 + Cryo Rail (3) in Col 4
        [at("lightning_rod", 3, 2), at("cryo_rail", 4, 2)],
      ];
      const dumpB = play(kitchenSinkDump);
      expect(dumpB.final.outcome).toBe("defeat");
      expect(dumpB.final.player.hp).toBe(0);
    });
  });

  describe("3. Static Anticipating & Hint-3 Landmark Win (showcasing Lightning Rod!)", () => {
    it("wins cleanly in 46 ticks with 0 Phase 2 edits, 0 clashes, mirrorActive === true, and Lightning Rod firing in both phases", () => {
      const run = play(STATIC_HINT3_BUILD);

      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(46);
      expect(run.ticks).toBeGreaterThanOrEqual(30);
      expect(run.ticks).toBeLessThanOrEqual(48);
      expect(run.final.player.hp).toBeGreaterThan(0);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.playerClashes).toEqual([]);

      // Phase 2 triggered cleanly at <= 50% HP with the exact announcement and honest mirrored twins.
      expect(run.mirrorActivatedTick).toBe(13);
      expect(run.eHpAtMirror).toBeLessThanOrEqual(ARC4_L10_THE_REFLECTION.mirrorPlayerBelowHp!);
      expect(run.mirrorAnnouncementSeen).toBe(THE_REFLECTION_MIRROR_ANNOUNCEMENT);
      expectCleanMirroredEnemyBoard(run.final);

      // Lightning Rod fired Cryo beams in BOTH Phase 1 (freezing Hammer col 1) and Phase 2 (freezing mirrored col 1)!
      expect(run.playerSlowHitsP1.length).toBeGreaterThanOrEqual(16);
      expect(run.playerSlowHitsP2.length).toBeGreaterThanOrEqual(16);
      expect(run.playerSlowHitsP1.every((h) => h.fromX === 1 && h.fromY === 0)).toBe(true);
      expect(run.playerSlowHitsP2.every((h) => h.fromX === 1 && h.fromY === 0)).toBe(true);
      expect(run.playerReflects.length).toBeGreaterThanOrEqual(3);
      expect(run.playerSiphonTaps.length).toBeGreaterThanOrEqual(3);
      expect(run.playerOverflows.length).toBeGreaterThanOrEqual(10);
    });

    it("ablation: removing Lightning Rod from the Hint-3 static build loses cleanly on tick 26", () => {
      const withoutRod = STATIC_HINT3_BUILD.map((turn) => turn.filter((p) => p.defId !== "lightning_rod"));
      const run = play(withoutRod);

      expect(run.final.outcome).toBe("defeat");
      expect(run.ticks).toBe(26);
      expect(run.final.player.hp).toBe(0);
      expect(run.final.enemy.hp).toBeGreaterThan(0);
      expect(run.playerSlowHitsP1).toEqual([]);
      expect(run.playerSlowHitsP2).toEqual([]);
    });
  });

  describe("4. Adaptive 1–2 Edit Live Win (breaks the 1-turn-lag mirror on Phase 2 entry)", () => {
    it("ablation: without Phase 2 edits, the Phase 1 rig enters Phase 2 and loses cleanly on tick 49", () => {
      const run = play(ADAPTIVE_PHASE1_RIG);

      expect(run.final.outcome).toBe("defeat");
      expect(run.ticks).toBe(49);
      expect(run.mirrorActivatedTick).toBe(15);
      expect(run.final.mirrorActive).toBe(true);
      expect(run.final.player.hp).toBe(0);
      expect(run.final.enemy.hp).toBeGreaterThan(0);
    });

    it("adapting with 2 sharp Phase 2 edits (movePiece idle Reflector + placePiece Pulse Core 1 turn ahead) wins cleanly on tick 30", () => {
      const run = play(ADAPTIVE_PHASE1_RIG, (s, p2Turn) => {
        if (p2Turn !== 0) return s;
        // Phase 2 just wiped the boss's Siphon, leaving our Reflector idle.
        // Edit 1 (movePiece): slide Reflector out of the socket.
        const rfl = s.player.board.pieces.find((p) => p.defId === "reflector")!;
        const mv = movePiece(s, PIECE_DEFS, rfl.instanceId, 2, 4, 0);
        expect(mv.ok).toBe(true);
        // Edit 2 (placePiece): drop a Pulse Core feeding the waiting Rail Cannon 1 turn ahead of the Reflection!
        return place(mv.ok ? mv.state : s, at("pulse_core", 3, 0, 1));
      });

      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(30);
      expect(run.ticks).toBeGreaterThanOrEqual(30);
      expect(run.ticks).toBeLessThanOrEqual(45);
      expect(run.final.player.hp).toBe(3);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.playerClashes).toEqual([]);
      expect(run.mirrorActivatedTick).toBe(15);
      expectCleanMirroredEnemyBoard(run.final);
      expect(run.playerSlowHitsP1.length).toBeGreaterThan(0);
    });

    it("sibling 2-edit Phase 2 pivot using rotatePiece on the waiting Rail Cannon + placePiece Pulse Core also wins cleanly on tick 30", () => {
      const run = play(ADAPTIVE_PHASE1_RIG, (s, p2Turn) => {
        if (p2Turn !== 0) return s;
        // Edit 1 (rotatePiece): rotate the idle front-right Rail Cannon (rot 1 → rot 0, input S).
        const gun = s.player.board.pieces.find((p) => p.defId === "rail_cannon" && p.x === 4 && p.y === 0)!;
        const rot = rotatePiece(s, PIECE_DEFS, gun.instanceId, 3);
        expect(rot.ok).toBe(true);
        // Edit 2 (placePiece): place Pulse Core directly behind it at (4,1), firing 1 turn ahead of the Reflection!
        return place(rot.ok ? rot.state : s, at("pulse_core", 4, 1));
      });

      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(30);
      expect(run.final.player.hp).toBe(3);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.playerClashes).toEqual([]);
      expect(run.mirrorActivatedTick).toBe(15);
      expectCleanMirroredEnemyBoard(run.final);
    });

    it("Phase 1+2 Cryo Lock build (Pulse → Cryo Rail freezes the Hammer in P1, then pivots on P2 entry) wins cleanly; strict ablation omitting ONLY cryo_rail loses", () => {
      const cryoLockWin = play(CRYO_LOCK_BUILD, cryoLockP2Pivot);
      const cryoLockAblated = play(
        removeSinglePlacement(CRYO_LOCK_BUILD, (p) => p.defId === "cryo_rail"),
        cryoLockP2Pivot,
      );

      expect(cryoLockWin.final.outcome, `cryoLockWin ticks=${cryoLockWin.ticks} hp=${cryoLockWin.final.player.hp}`).toBe(
        "victory",
      );
      expect(cryoLockWin.ticks).toBeLessThanOrEqual(45);
      expect(cryoLockWin.playerClashes).toEqual([]);
      expect(cryoLockWin.mirrorActivatedTick).not.toBeNull();
      expectCleanMirroredEnemyBoard(cryoLockWin.final);
      expect(cryoLockWin.playerSlowHitsP1.filter((h) => h.fromX === 1 && h.fromY === 3).length).toBeGreaterThanOrEqual(
        6,
      );

      // Strict single-card deletion: omitting ONLY cryo_rail lets the Phase 1 Hammer wreck us and loses cleanly!
      expect(
        cryoLockAblated.final.outcome,
        `cryoLockAblated ticks=${cryoLockAblated.ticks} eHp=${cryoLockAblated.final.enemy.hp}`,
      ).toBe("defeat");
    });

    it("mandatory lethal overrun test (D16): a single burst crossing from > mirrorPlayerBelowHp straight to 0 HP wins cleanly in Phase 1 with NO artificial HP cap", () => {
      // Legal 19-card-Bin build that grows an Overflow → Booster → Clamp Standing Wave fueled by
      // Reflector-stolen 4-orbs while Siphon steals the Col 1 5-orb Hammer (dealing 0 damage so the
      // boss stays at full 52 HP, strictly above mirrorPlayerBelowHp = 26). Once the boosted wave
      // orb reaches ≥ 54 (enough to pierce even the ⛨ 2 wall and one-shot full 52 HP!), we swap
      // Aegis Clamp out for Rail Cannon in 2 edits — crossing straight from 52 HP (> 26) to 0 HP in
      // ONE single tick without ever triggering Phase 2!
      const overrunBuild: Placement[][] = [
        [at("siphon", 1, 2, 0, true), at("pulse_core", 1, 3), at("aegis_clamp", 4, 0, 1)],
        [at("reflector", 3, 0), at("overflow_core", 4, 4)],
        [at("booster_coil", 4, 3), at("aegis_clamp", 4, 2)],
      ];

      let state = freshState();
      let swapped = false;
      let enemyHpBeforeLethal: number | null = null;
      let lethalHitRaw: number | null = null;
      let ticks = 0;

      while (state.outcome === "ongoing" && ticks < HORIZON) {
        const todo = overrunBuild[state.turn - 1];
        if (todo) {
          for (const p of todo) state = place(state, p);
        }

        // Check if the Booster Coil at (4,3) is holding a ≥ 54 orb ready to enter (4,2) next tick!
        const booster = state.player.board.pieces.find((p) => p.defId === "booster_coil" && p.x === 4 && p.y === 3);
        const readyOrb = booster?.cellStates[0]?.orb;
        if (!swapped && readyOrb && readyOrb.value >= 54) {
          const clamp = state.player.board.pieces.find((p) => p.defId === "aegis_clamp" && p.x === 4 && p.y === 2)!;
          const mv = movePiece(state, PIECE_DEFS, clamp.instanceId, 0, 4);
          expect(mv.ok).toBe(true);
          state = place(mv.ok ? mv.state : state, at("rail_cannon", 4, 2));
          swapped = true;
          enemyHpBeforeLethal = state.enemy.hp;
        }

        const res = stepTick(state, PIECE_DEFS, ARC4_L10_THE_REFLECTION);
        ticks++;
        for (const e of res.events) {
          if (e.type === "damage" && e.sourceSide === "player") {
            lethalHitRaw = e.raw;
          }
        }
        state = res.nextState;
      }

      expect(swapped).toBe(true);
      // Boss was strictly above mirrorPlayerBelowHp (26) immediately before the lethal shot!
      expect(enemyHpBeforeLethal).toBeGreaterThan(ARC4_L10_THE_REFLECTION.mirrorPlayerBelowHp!);
      expect(enemyHpBeforeLethal).toBe(ARC4_L10_THE_REFLECTION.enemyMaxHp);
      expect(lethalHitRaw).toBeGreaterThanOrEqual(54);
      // Single lethal overrun wins cleanly in Phase 1 with NO artificial HP cap and NO mirror activation!
      expect(state.outcome).toBe("victory");
      expect(state.enemy.hp).toBe(0);
      expect(state.player.hp).toBeGreaterThan(0);
      expect(state.mirrorActive).toBeFalsy();
    });
  });

  describe("5. Additional sibling builds & 100% non-pipe Bin coverage", () => {
    it("Sibling 3 (Static Hijack Cannon + Standing Wave Overflow → Splitter → Booster → Cannon + Clamp) wins cleanly with 0 clashes", () => {
      const run = play(HIJACK_STANDING_WAVE_BUILD);

      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(28);
      expect(run.final.player.hp).toBeGreaterThan(0);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.playerClashes).toEqual([]);
      expect(run.mirrorActivatedTick).toBe(17);
      expectCleanMirroredEnemyBoard(run.final);
      expect(run.playerSiphonTaps.length).toBeGreaterThanOrEqual(10);
      expect(run.playerOverflows.length).toBeGreaterThanOrEqual(8);
      expect(run.playerReflects.length).toBeGreaterThanOrEqual(3);
    });

    it("Sibling 4 (Primitive Siphon + Retaliation Core + Capacitor + Reflector) wins cleanly with 0 clashes", () => {
      const run = play(SIPHON_CAPACITOR_BUILD);

      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(27);
      expect(run.final.player.hp).toBeGreaterThan(0);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.playerClashes).toEqual([]);
      expect(run.mirrorActivatedTick).toBe(13);
      expectCleanMirroredEnemyBoard(run.final);
      expect(run.playerSiphonTaps.length).toBeGreaterThanOrEqual(8);
      expect(run.playerRetaliations.length).toBeGreaterThanOrEqual(4);
      expect(run.playerReleases.length).toBeGreaterThanOrEqual(4);
    });

    it("Sibling 5 (Static 1-Tile Timing Offset Heavy → Splitter → Cannon / Pipe → Clamp + Hijack Cannon) wins cleanly on tick 36 with 0 clashes", () => {
      const run = play(OFFSET_SPLITTER_BUILD);

      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(36);
      expect(run.ticks).toBeGreaterThanOrEqual(30);
      expect(run.ticks).toBeLessThanOrEqual(45);
      expect(run.final.player.hp).toBe(26);
      expect(run.final.enemy.hp).toBe(0);
      expect(run.playerClashes).toEqual([]);
      expect(run.mirrorActivatedTick).toBe(13);
      expectCleanMirroredEnemyBoard(run.final);
      expect(run.playerSiphonTaps.length).toBeGreaterThanOrEqual(15);
    });

    it("proves 100% of non-pipe Bin cards pass a strict single-card deletion test (zero dead or passenger cards)", () => {
      // Lean single-gun witness for siphon, capacitor, rail_cannon (deleting any of them loses cleanly).
      const retalCapBuild: Placement[][] = [
        [at("siphon", 1, 2), at("pulse_core", 1, 3), at("capacitor", 2, 2)],
        [at("retaliation_core", 2, 3), at("rail_cannon", 2, 1), at("armor_block", 2, 0)],
        [at("reflector", 3, 0), at("aegis_clamp", 4, 0, 1)],
      ];

      // Retaliation behind Lightning Rod + Standing Wave + P2 pivot witness:
      // P2 Turn 0 repurposes the idle Reflector socket with Pulse → Rail Cannon, and P2 Turn 1
      // drops Heavy → Cryo Rail in Col 4 to snap the mirror's Overflow Core (❄⊘N)!
      // Deleting ONLY retaliation_core loses cleanly!
      const retalBoosterBuild: Placement[][] = [
        [at("lightning_rod", 1, 0), at("reflector", 3, 0)],
        [at("rail_cannon", 4, 0, 1), at("retaliation_core", 1, 4), at("booster_coil", 1, 3)],
        [at("rail_cannon", 1, 2), at("overflow_core", 4, 4), at("aegis_clamp", 4, 3)],
        [at("armor_block", 0, 0), at("pulse_core", 0, 4), at("aegis_clamp", 0, 3)],
      ];
      const retalP2Pivot = (s: CombatState, k: number): CombatState => {
        if (k === 0) {
          const rfl = s.player.board.pieces.find((p) => p.defId === "reflector")!;
          const mv = movePiece(s, PIECE_DEFS, rfl.instanceId, 2, 4, 0);
          return place(mv.ok ? mv.state : s, at("pulse_core", 3, 0, 1));
        }
        if (k === 1) {
          let next = place(s, at("heavy_core", 4, 2));
          next = place(next, at("cryo_rail", 4, 1));
          return next;
        }
        return s;
      };

      // Pure Heavy → Booster → Splitter double-barrel witness (sole Phase 1 damage source: 3+3=6 every 3t;
      // deleting heavy_core, booster_coil, or splitter_wedge drops Phase 1 damage to 0 → Phase 1 defeat!).
      const pureHeavySplitterBuild: Placement[][] = [
        [at("lightning_rod", 1, 0), at("reflector", 3, 0)],
        [at("aegis_clamp", 4, 0, 1), at("overflow_core", 4, 4), at("aegis_clamp", 4, 3)],
        [at("heavy_core", 3, 4), at("booster_coil", 3, 3), at("splitter_wedge", 3, 2)],
        [at("rail_cannon", 4, 2, 1), at("rail_cannon", 2, 2, 3), at("armor_block", 2, 0)],
      ];
      const pureHeavyP2Pivot = (s: CombatState, k: number): CombatState => {
        if (k !== 0) return s;
        // Phase 2 just wiped enemy Siphon: move idle Reflector out and drop Pulse → Siphon in Col 3
        // stealing the mirror's Heavy/Booster orbs straight into our waiting Aegis Clamp at (4,0)!
        const rfl = s.player.board.pieces.find((p) => p.defId === "reflector")!;
        const mv = movePiece(s, PIECE_DEFS, rfl.instanceId, 2, 4, 0);
        let next = place(mv.ok ? mv.state : s, at("siphon", 3, 0));
        next = place(next, at("pulse_core", 3, 1));
        return next;
      };

      // Map every unique non-pipe defId in the trimmed 19-card Bin to a verified winning build
      // where deleting ONLY that single card (one instance) flips Victory → Defeat.
      const singleCardAblations: Array<{
        defId: string;
        build: Placement[][];
        onMirrorTurn?: (s: CombatState, k: number) => CombatState;
        predicate?: (p: Placement) => boolean;
      }> = [
        { defId: "lightning_rod", build: STATIC_HINT3_BUILD },
        { defId: "reflector", build: STATIC_HINT3_BUILD },
        { defId: "armor_block", build: STATIC_HINT3_BUILD },
        { defId: "overflow_core", build: STATIC_HINT3_BUILD },
        { defId: "booster_coil", build: pureHeavySplitterBuild, onMirrorTurn: pureHeavyP2Pivot },
        { defId: "pulse_core", build: STATIC_HINT3_BUILD, predicate: (p) => p.defId === "pulse_core" && p.x === 0 },
        { defId: "rail_cannon", build: retalCapBuild },
        { defId: "aegis_clamp", build: STATIC_HINT3_BUILD, predicate: (p) => p.defId === "aegis_clamp" && p.x === 4 },
        { defId: "cryo_rail", build: CRYO_LOCK_BUILD, onMirrorTurn: cryoLockP2Pivot },
        { defId: "heavy_core", build: pureHeavySplitterBuild, onMirrorTurn: pureHeavyP2Pivot },
        { defId: "hijack_cannon", build: HIJACK_STANDING_WAVE_BUILD },
        { defId: "splitter_wedge", build: pureHeavySplitterBuild, onMirrorTurn: pureHeavyP2Pivot },
        { defId: "siphon", build: retalCapBuild },
        { defId: "retaliation_core", build: retalBoosterBuild, onMirrorTurn: retalP2Pivot },
        { defId: "capacitor", build: retalCapBuild },
      ];

      const uniqueNonPipeBin = Array.from(
        new Set(ARC4_L10_THE_REFLECTION.playerTrayDefIds.filter((id) => id !== "straight_pipe" && id !== "elbow_pipe")),
      );
      expect(uniqueNonPipeBin.length).toBe(15);
      expect(singleCardAblations.map((a) => a.defId).sort()).toEqual([...uniqueNonPipeBin].sort());

      const failures: string[] = [];
      for (const { defId, build, onMirrorTurn, predicate } of singleCardAblations) {
        const win = play(build, onMirrorTurn);
        if (win.final.outcome !== "victory" || !win.final.mirrorActive || win.playerClashes.length > 0 || !win.usedDefIds.has(defId)) {
          failures.push(
            `BASE ${defId}: outcome=${win.final.outcome} tick=${win.ticks} mirror=${win.final.mirrorActive} clashes=${win.playerClashes.length} pHp=${win.final.player.hp} eHp=${win.final.enemy.hp}`,
          );
          continue;
        }

        const ablatedBuild = removeSinglePlacement(build, predicate ?? ((p) => p.defId === defId));
        const ablated = play(ablatedBuild, onMirrorTurn);
        if (ablated.final.outcome !== "defeat") {
          failures.push(
            `ABLATE ${defId}: got ${ablated.final.outcome} on tick ${ablated.ticks} (pHp=${ablated.final.player.hp}, eHp=${ablated.final.enemy.hp})`,
          );
        }
      }
      expect(failures, `Failed strict single-card deletions:\n${failures.join("\n")}`).toEqual([]);
    });
  });
});
