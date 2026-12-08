import { describe, expect, it } from "vitest";
import { canPlacePiece, flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L02_COLD_SNAP } from "./l02_cold_snap";

const HORIZON = 30;
const BANNED_RIVAL_PIECES = new Set(["enemy_slow_emitter", "enemy_boost_cryo", "enemy_core_doubler"]);
const ARC4_SPOILER_RIVAL_PIECES = new Set([
  "enemy_cryo",
  "enemy_siphon",
  "enemy_reflector",
  "enemy_hijack_cannon",
  "enemy_lightning_rod",
  "enemy_retaliation_core",
  "enemy_overflow_core",
]);
const HONEST_RIVAL_TWINS = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type ShieldEvent = Extract<TickEvent, { type: "shield" }>;
type ProduceEvent = Extract<TickEvent, { type: "produce" }>;
type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;

function freshState(encounter: EncounterDefinition = ARC4_L02_COLD_SNAP): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function trayId(state: CombatState, defId: string): string {
  const item = state.tray.find((t) => t.defId === defId);
  if (!item) throw new Error(`No "${defId}" left in the Bin`);
  return item.trayId;
}

function place(state: CombatState, defId: string, x: number, y: number, rotation: Rotation = 0): CombatState {
  const res = placePiece(state, PIECE_DEFS, trayId(state, defId), x, y, rotation);
  if (!res.ok) throw new Error(`Illegal placement of ${defId} at (${x},${y}) r${rotation}: ${res.reason}`);
  return res.state;
}

function removeAt(state: CombatState, x: number, y: number): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece at (${x},${y})`);
  const res = removePiece(state, PIECE_DEFS, piece.instanceId);
  if (!res.ok) throw new Error(`Cannot remove piece "${piece.instanceId}" at (${x},${y}): ${res.reason}`);
  return res.state;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  rivalHits: Array<{ tick: number; x: number; y: number; raw: number; blocked: number; hpLoss: number }>;
  playerHits: Array<{ tick: number; raw: number; hpLoss: number }>;
  playerShields: Array<{ tick: number; value: number }>;
  rivalMainProduces: number[];
  playerSlowHits: Array<{ tick: number; targetX: number; targetY: number; duration: number; orbValue: number }>;
  playerClashes: number;
  playerSpills: number;
  rivalClashes: number;
  rivalSpills: number;
  cryoPositionsPerTick: Array<Array<{ instanceId: string; x: number; y: number; rotation: Rotation }>>;
}

function play(
  actions: Record<number, (s: CombatState) => CombatState> = {},
  maxTicks = HORIZON,
  encounter: EncounterDefinition = ARC4_L02_COLD_SNAP,
): RunLog {
  let state = freshState(encounter);
  const log: RunLog = {
    final: state,
    ticks: 0,
    rivalHits: [],
    playerHits: [],
    playerShields: [],
    rivalMainProduces: [],
    playerSlowHits: [],
    playerClashes: 0,
    playerSpills: 0,
    rivalClashes: 0,
    rivalSpills: 0,
    cryoPositionsPerTick: [],
  };
  while (state.outcome === "ongoing" && log.ticks < maxTicks) {
    const act = actions[state.turn];
    if (act) state = act(state);
    log.cryoPositionsPerTick.push(
      state.player.board.pieces
        .filter((p) => p.defId === "cryo_rail")
        .map((p) => ({ instanceId: p.instanceId, x: p.x, y: p.y, rotation: p.rotation })),
    );
    const r = stepTick(state, PIECE_DEFS, encounter);
    log.ticks++;
    for (const e of r.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        if (d.sourceSide === "enemy") {
          log.rivalHits.push({ tick: log.ticks, x: d.x, y: d.y, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss });
        } else {
          log.playerHits.push({ tick: log.ticks, raw: d.raw, hpLoss: d.hpLoss });
        }
      } else if (e.type === "shield" && (e as ShieldEvent).side === "player") {
        log.playerShields.push({ tick: log.ticks, value: (e as ShieldEvent).value });
      } else if (e.type === "produce") {
        const p = e as ProduceEvent;
        if (p.side === "enemy" && p.x === 0 && p.y === 1) log.rivalMainProduces.push(log.ticks);
      } else if (e.type === "slow_hit") {
        const sh = e as SlowHitEvent;
        if (sh.sourceSide === "player") {
          log.playerSlowHits.push({
            tick: log.ticks,
            targetX: sh.targetX,
            targetY: sh.targetY,
            duration: sh.duration,
            orbValue: sh.orbValue,
          });
        }
      } else if (e.type === "orb_clash") {
        if (e.side === "player") log.playerClashes++;
        else log.rivalClashes++;
      } else if (e.type === "orb_spill") {
        if (e.side === "player") log.playerSpills++;
        else log.rivalSpills++;
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

/**
 * Literal Hint-3 permanent-Cryo build (ZERO hot-swaps, ZERO removals/moves):
 *   - Turn 1 (4 mana): Splitter at (1,2) + Cryo Rail at (0,2) [rot 3, in E].
 *   - Turn 2 (4 mana): Booster Coil at (2,2) [rot 1, W→E] + Rail Cannon at (3,2) [rot 1, in W].
 */
const hint3Actions: Record<number, (s: CombatState) => CombatState> = {
  1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "cryo_rail", 0, 2, 3),
  2: (s) => place(place(s, "booster_coil", 2, 2, 1), "rail_cannon", 3, 2, 1),
};

describe("Arc 4 · L2 Cold Snap (rev. 3 — Permanent Cryo Metronome)", () => {
  it("is tagged as Arc 4 intro level 2 on a lean 5×4 board with plain landmark-only hints and zero Time Spine references", () => {
    expect(ARC4_L02_COLD_SNAP).toMatchObject({
      id: "arc4-02-cold-snap",
      name: "Cold Snap",
      subtitle: "Set their rhythm",
      difficulty: 1,
      arcId: "arc-4",
      levelIndex: 2,
      levelKind: "intro",
      boardWidth: 5,
      boardHeight: 4,
    });
    expect(ARC4_L02_COLD_SNAP.scriptedEvents).toEqual([]);
    expect(ARC4_L02_COLD_SNAP.hints).toHaveLength(3);
    expect(ARC4_L02_COLD_SNAP.description).not.toMatch(/time\s*spine|\bspine\b/i);
    for (const hint of ARC4_L02_COLD_SNAP.hints ?? []) {
      expect(hint).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(hint).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
      expect(hint).not.toMatch(/time\s*spine|\bspine\b/i);
    }
  });

  it("builds a legal combat state using 100% honest familiar Arc 1 rivalTwin hardware with zero rival clashes/spills", () => {
    expect(() => freshState()).not.toThrow();
    const state = freshState();
    expect(state.player.board.pieces).toHaveLength(ARC4_L02_COLD_SNAP.playerStarterPieces.length);
    expect(state.enemy.board.pieces).toHaveLength(ARC4_L02_COLD_SNAP.enemyInitialPieces.length);
    for (const spec of ARC4_L02_COLD_SNAP.playerStarterPieces) expect(spec.locked).toBe(true);

    for (const spec of ARC4_L02_COLD_SNAP.enemyInitialPieces) {
      const def = PIECE_DEFS[spec.defId];
      expect(def?.owner).toBe("enemy");
      expect(BANNED_RIVAL_PIECES.has(spec.defId)).toBe(false);
      expect(ARC4_SPOILER_RIVAL_PIECES.has(spec.defId)).toBe(false);
      expect(HONEST_RIVAL_TWINS.has(spec.defId)).toBe(true);
    }
    // Locked starters refuse edits.
    for (const spec of ARC4_L02_COLD_SNAP.playerStarterPieces) {
      expect(rotatePiece(state, PIECE_DEFS, spec.instanceId).ok).toBe(false);
      expect(flipPiece(state, PIECE_DEFS, spec.instanceId).ok).toBe(false);
      expect(movePiece(state, PIECE_DEFS, spec.instanceId, 0, 0).ok).toBe(false);
      expect(removePiece(state, PIECE_DEFS, spec.instanceId).ok).toBe(false);
    }
    // Turn-1 Splitter + Cryo fits within Turn-1 mana.
    expect(canPlacePiece(state, PIECE_DEFS, trayId(state, "splitter_wedge"), 1, 2, 0).ok).toBe(true);
    expect(ARC4_L02_COLD_SNAP.playerMaxMana).toBe(PIECE_DEFS.splitter_wedge.cost + PIECE_DEFS.cryo_rail.cost);
  });

  it("passive play loses cleanly on tick 11 as The Drummer's heavy strikes slip between the 4-beat shields", () => {
    const log = play();
    expect(log.final.outcome).toBe("defeat");
    expect(log.ticks).toBe(11);
    expect(log.rivalClashes).toBe(0);
    expect(log.rivalSpills).toBe(0);
    expect(log.playerShields).toEqual([
      { tick: 5, value: 6 },
      { tick: 9, value: 6 },
    ]);
    const mainHits = log.rivalHits.filter((h) => h.x === 3 && h.y === 2);
    expect(mainHits.map((h) => ({ tick: h.tick, raw: h.raw, blocked: h.blocked }))).toEqual([
      { tick: 5, raw: 6, blocked: 6 },
      { tick: 7, raw: 6, blocked: 0 },
      { tick: 9, raw: 6, blocked: 6 },
      { tick: 11, raw: 6, blocked: 0 },
    ]);
  });

  it("naive no-Cryo attack (Booster + Cannon or bare Cannon) and old v1 hot-swap all lose", () => {
    // 1) Boosted no-Cryo race straight up col 1: deals 20/24 by tick 10 → Defeat on tick 11.
    const boostedRace = play({
      1: (s) => place(place(s, "booster_coil", 1, 2, 0), "rail_cannon", 1, 1, 0),
    });
    expect(boostedRace.final.outcome).toBe("defeat");
    expect(boostedRace.ticks).toBe(11);
    expect(boostedRace.final.enemy.hp).toBe(4);
    expect(boostedRace.rivalClashes).toBe(0);

    // 2) Bare Cannon race: deals 12/24 → Defeat on tick 11.
    const bareRace = play({
      1: (s) => place(s, "rail_cannon", 1, 2, 0),
    });
    expect(bareRace.final.outcome).toBe("defeat");
    expect(bareRace.ticks).toBe(11);
    expect(bareRace.final.enemy.hp).toBe(12);

    // 3) Old v1 one-shot Turn-2 hot-swap (fire 1 Cryo pulse on col 0, swap to Booster + Cannon):
    //    one freeze leaves The Drummer at cadence 2 (8, 10, 12…) missing every 4-beat shield → Defeat!
    const v1HotSwap = play({
      1: (s) => place(place(s, "elbow_pipe", 1, 2, 1), "cryo_rail", 0, 2, 3),
      3: (s) => place(place(removeAt(removeAt(s, 0, 2), 1, 2), "booster_coil", 1, 2, 0), "rail_cannon", 1, 1, 0),
    });
    expect(v1HotSwap.playerSlowHits).toEqual([{ tick: 2, targetX: 0, targetY: 1, duration: 1, orbValue: 2 }]);
    expect(v1HotSwap.final.outcome).toBe("defeat");
    expect(v1HotSwap.ticks).toBe(10);
  });

  it("Cryo-only builds (base d = 1 or boosted d = 2 perma-freeze) deal 0 damage and lose to the side poke", () => {
    const baseCryoOnly = play({
      1: (s) => place(place(s, "elbow_pipe", 1, 2, 1), "cryo_rail", 0, 2, 3),
    });
    expect(baseCryoOnly.playerSlowHits.length).toBeGreaterThanOrEqual(8);
    expect(baseCryoOnly.playerSlowHits.every((h) => h.targetX === 0 && h.duration === 1)).toBe(true);
    expect(baseCryoOnly.final.outcome).toBe("defeat");
    expect(baseCryoOnly.ticks).toBe(18);
    expect(baseCryoOnly.playerHits).toEqual([]);
    expect(baseCryoOnly.final.enemy.hp).toBe(ARC4_L02_COLD_SNAP.enemyMaxHp);

    // Boosted d = 2 perma-freeze on col 0 completely stalls main drummer, but side poke in col 4 still kills!
    const boostedPermaFreeze = play({
      1: (s) => place(place(s, "booster_coil", 1, 2, 0), "elbow_pipe", 1, 1, 1),
      2: (s) => place(s, "cryo_rail", 0, 1, 3),
    });
    expect(boostedPermaFreeze.final.outcome).toBe("defeat");
    expect(boostedPermaFreeze.ticks).toBe(18);
    expect(boostedPermaFreeze.playerHits).toEqual([]);
    expect(boostedPermaFreeze.playerSlowHits.some((h) => h.targetX === 0 && h.duration === 2 && h.orbValue === 4)).toBe(true);
  });

  it("column-swap & wrong-target checks: freezing rival Boosters (col 1 / col 2) or Cannon (col 3) loses", () => {
    // 1) Col 1 (rival's first Booster): direct Cryo straight in front of core → Defeat.
    const col1Direct = play({
      1: (s) => place(s, "cryo_rail", 1, 2, 0),
    });
    expect(col1Direct.final.outcome).toBe("defeat");
    expect(col1Direct.playerSlowHits.every((h) => h.targetX === 1)).toBe(true);

    // 2) Col 2 (rival's second Booster — literally swapping Splitter's left/right branches!):
    //    Cryo fires up col 2 on even ticks while Booster + Cannon run on col 0 → producer never slows → Defeat!
    const col2Swap = play({
      1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "cryo_rail", 2, 2, 1),
      2: (s) => place(place(s, "elbow_pipe", 0, 2, 3), "booster_coil", 0, 1, 0),
      3: (s) => place(s, "rail_cannon", 0, 0, 0),
    });
    expect(col2Swap.final.outcome).toBe("defeat");
    expect(col2Swap.playerClashes).toBe(0);
    expect(col2Swap.playerSpills).toBe(0);
    expect(col2Swap.playerSlowHits.length).toBeGreaterThanOrEqual(4);
    expect(col2Swap.playerSlowHits.every((h) => h.targetX === 2)).toBe(true);
    expect(col2Swap.rivalMainProduces).toEqual([1, 3, 5, 7, 9, 11]);

    // 3) Col 3 (rival's Elbow + Cannon) — ODD-tick Cryo via Straight Pipe:
    //    unfrozen producer keeps pumping every 2 ticks → heavy beats still slip through → Defeat!
    const col3Odd = play({
      1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "straight_pipe", 2, 2, 1),
      2: (s) => place(place(s, "cryo_rail", 3, 2, 1), "elbow_pipe", 0, 2, 3),
      3: (s) => place(place(s, "booster_coil", 0, 1, 0), "rail_cannon", 0, 0, 0),
    });
    expect(col3Odd.final.outcome).toBe("defeat");
    expect(col3Odd.playerClashes).toBe(0);
    expect(col3Odd.playerSpills).toBe(0);
    expect(col3Odd.playerSlowHits.some((h) => h.targetX === 3 && h.targetY === 2)).toBe(true);
    expect(col3Odd.rivalMainProduces).toEqual([1, 3, 5, 7, 9, 11]);

    // 4) Col 3 (rival's Elbow + Cannon) — dedicated Cryo beam into col 3:
    //    producer stays unfrozen and deals 0 damage → Defeat!
    const col3Direct = play({
      1: (s) => place(place(s, "elbow_pipe", 1, 2, 0), "straight_pipe", 2, 2, 1),
      2: (s) => place(s, "cryo_rail", 3, 2, 1),
    });
    expect(col3Direct.final.outcome).toBe("defeat");
    expect(col3Direct.playerClashes).toBe(0);
    expect(col3Direct.playerSpills).toBe(0);
    expect(col3Direct.playerSlowHits.some((h) => h.targetX === 3 && h.targetY === 2)).toBe(true);
  });

  it("wrong routing order (Booster before Splitter, or Booster on Cryo branch) loses cleanly", () => {
    // 1) Booster BEFORE Splitter: delays Cryo to odd ticks (shifting drummer off-shield onto 8, 12)
    //    AND cuts Cannon from 3 → 2 dmg → Defeat on tick 12!
    const boostBeforeSplit = play({
      1: (s) => place(place(s, "booster_coil", 1, 2, 0), "splitter_wedge", 1, 1, 0),
      2: (s) => place(place(s, "cryo_rail", 0, 1, 3), "rail_cannon", 2, 1, 1),
    });
    expect(boostBeforeSplit.final.outcome).toBe("defeat");
    expect(boostBeforeSplit.playerClashes).toBe(0);
    expect(boostBeforeSplit.playerSpills).toBe(0);
    expect(boostBeforeSplit.ticks).toBe(12);

    // 2) Booster on Cryo branch, bare 1-dmg Cannon on East branch:
    //    1 + 2 = 3 (< 4, still d = 1), late start on tick 4, and 1-dmg Cannon never kills → Defeat!
    const boostOnCryo = play({
      1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "rail_cannon", 2, 2, 1),
      2: (s) => place(place(s, "elbow_pipe", 0, 2, 3), "booster_coil", 0, 1, 0),
      3: (s) => place(s, "cryo_rail", 0, 0, 0),
    });
    expect(boostOnCryo.final.outcome).toBe("defeat");
    expect(boostOnCryo.playerClashes).toBe(0);
    expect(boostOnCryo.playerSpills).toBe(0);
  });

  it("dump test: plausibly wiring all 6 Bin cards into the machine loses", () => {
    // Dump 1: Straight Pipe before Splitter + Elbow on offense branch (uses all 6 Bin cards, 0 spills).
    const dumpPipeBeforeSplit = play({
      1: (s) => place(place(s, "straight_pipe", 1, 2, 0), "splitter_wedge", 1, 1, 0),
      2: (s) => place(place(s, "cryo_rail", 0, 1, 3), "booster_coil", 2, 1, 1),
      3: (s) => place(place(s, "elbow_pipe", 3, 1, 2), "rail_cannon", 3, 0, 0),
    });
    expect(dumpPipeBeforeSplit.final.tray).toHaveLength(0);
    expect(dumpPipeBeforeSplit.playerClashes).toBe(0);
    expect(dumpPipeBeforeSplit.playerSpills).toBe(0);
    expect(dumpPipeBeforeSplit.final.outcome).toBe("defeat");

    // Dump 2: Optimal Cryo on West, but dumping BOTH pipes onto the East offense lane slows Cannon
    //         by 2 ticks so col 4's side poke kills on tick 18 with rival still at 3/24 HP!
    const dumpPipesOnOffense = play({
      1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "cryo_rail", 0, 2, 3),
      2: (s) => place(place(s, "booster_coil", 2, 2, 1), "elbow_pipe", 3, 2, 2),
      3: (s) => place(place(s, "straight_pipe", 3, 1, 0), "rail_cannon", 3, 0, 0),
    });
    expect(dumpPipesOnOffense.final.tray).toHaveLength(0);
    expect(dumpPipesOnOffense.playerClashes).toBe(0);
    expect(dumpPipesOnOffense.playerSpills).toBe(0);
    expect(dumpPipesOnOffense.final.outcome).toBe("defeat");
    expect(dumpPipesOnOffense.ticks).toBe(18);
    expect(dumpPipesOnOffense.final.enemy.hp).toBe(3);

    // Dump 3: Booster before Splitter + Straight Pipe + Elbow on offense branch (uses all 6 Bin cards, 0 spills).
    const dumpBoostBeforeSplit = play({
      1: (s) => place(place(s, "booster_coil", 1, 2, 0), "splitter_wedge", 1, 1, 0),
      2: (s) => place(place(s, "cryo_rail", 0, 1, 3), "straight_pipe", 2, 1, 1),
      3: (s) => place(place(s, "elbow_pipe", 3, 1, 2), "rail_cannon", 3, 0, 0),
    });
    expect(dumpBoostBeforeSplit.final.tray).toHaveLength(0);
    expect(dumpBoostBeforeSplit.playerClashes).toBe(0);
    expect(dumpBoostBeforeSplit.playerSpills).toBe(0);
    expect(dumpBoostBeforeSplit.final.outcome).toBe("defeat");
  });

  it("literal Hint-3 permanent-Cryo win: Cryo Rail stays wired all fight, shifts heavy hits onto shield beats, wins on tick 17 with zero clashes/spills", () => {
    const log = play(hint3Actions);
    expect(log.final.outcome).toBe("victory");
    expect(log.ticks).toBeGreaterThanOrEqual(12);
    expect(log.ticks).toBeLessThanOrEqual(18);
    expect(log.ticks).toBe(17);
    expect(log.final.player.hp).toBe(2);
    expect(log.final.enemy.hp).toBe(0);
    expect(log.playerClashes).toBe(0);
    expect(log.playerSpills).toBe(0);
    expect(log.rivalClashes).toBe(0);
    expect(log.rivalSpills).toBe(0);

    // Permanent Cryo guarantee: the EXACT same Cryo Rail instance sits at (0, 2) rot 3 on EVERY tick!
    const firstCryo = log.cryoPositionsPerTick[0];
    expect(firstCryo).toHaveLength(1);
    expect(firstCryo[0]).toMatchObject({ x: 0, y: 2, rotation: 3 });
    for (const snapshot of log.cryoPositionsPerTick) {
      expect(snapshot).toEqual(firstCryo);
    }

    // Permanent Cryo metronome fired repeatedly (even ticks 2..16) into rival's Pulse Core at (0, 1).
    expect(log.playerSlowHits.map((h) => h.tick)).toEqual([2, 4, 6, 8, 10, 12, 14, 16]);
    expect(log.playerSlowHits.every((h) => h.targetX === 0 && h.targetY === 1 && h.duration === 1)).toBe(true);
    // Rival producer stretched from cadence 2 (1,3,5,7…) to cadence 4 (1,4,8,12,16)!
    expect(log.rivalMainProduces).toEqual([1, 4, 8, 12, 16]);

    // Several shifted heavy rival shots STILL FIRE and land 100% squarely on the locked ⛨ 6 shield!
    const mainHits = log.rivalHits.filter((h) => h.x === 3 && h.y === 2);
    expect(mainHits).toEqual([
      { tick: 5, x: 3, y: 2, raw: 6, blocked: 6, hpLoss: 0 },
      { tick: 9, x: 3, y: 2, raw: 6, blocked: 6, hpLoss: 0 },
      { tick: 13, x: 3, y: 2, raw: 6, blocked: 6, hpLoss: 0 },
      { tick: 17, x: 3, y: 2, raw: 6, blocked: 6, hpLoss: 0 },
    ]);
    expect(mainHits.filter((h) => h.blocked > 0).length).toBeGreaterThanOrEqual(3);

    // Boosted Cannon delivers 8 × 3 = 24 HP on odd ticks 3..17 (player-first damage wins on tick 17).
    expect(log.playerHits).toEqual([
      { tick: 3, raw: 3, hpLoss: 3 },
      { tick: 5, raw: 3, hpLoss: 3 },
      { tick: 7, raw: 3, hpLoss: 3 },
      { tick: 9, raw: 3, hpLoss: 3 },
      { tick: 11, raw: 3, hpLoss: 3 },
      { tick: 13, raw: 3, hpLoss: 3 },
      { tick: 15, raw: 3, hpLoss: 3 },
      { tick: 17, raw: 3, hpLoss: 3 },
    ]);
  });

  it("strict single-card deletion proves every non-pipe Bin card earns its slot", () => {
    const nonPipeBin = ARC4_L02_COLD_SNAP.playerTrayDefIds.filter((id) => !id.endsWith("_pipe")).sort();
    expect(nonPipeBin).toEqual(["booster_coil", "cryo_rail", "rail_cannon", "splitter_wedge"]);

    // 1) Delete Cryo Rail (Splitter + Booster + Cannon only) → Defeat on tick 11.
    const noCryo = play({
      1: (s) => place(s, "splitter_wedge", 1, 2, 0),
      2: (s) => place(place(s, "booster_coil", 2, 2, 1), "rail_cannon", 3, 2, 1),
    });
    expect(noCryo.final.outcome).toBe("defeat");

    // 2) Delete Splitter (cannot feed both Cryo and Cannon; best no-Splitter race loses on tick 11).
    const noSplitter = play({
      1: (s) => place(place(s, "booster_coil", 1, 2, 0), "rail_cannon", 1, 1, 0),
    });
    expect(noSplitter.final.outcome).toBe("defeat");

    // 3) Delete Booster Coil (Splitter + Cryo + unboosted Cannon = 1 dmg/2t) → Defeat on tick 18.
    const noBooster = play({
      1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "cryo_rail", 0, 2, 3),
      2: (s) => place(s, "rail_cannon", 2, 2, 1),
    });
    expect(noBooster.final.outcome).toBe("defeat");
    expect(noBooster.ticks).toBe(18);
    expect(noBooster.final.enemy.hp).toBe(15);

    // 4) Delete Rail Cannon (Splitter + Cryo + Booster only = 0 dmg) → Defeat on tick 18.
    const noCannon = play({
      1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "cryo_rail", 0, 2, 3),
      2: (s) => place(s, "booster_coil", 2, 2, 1),
    });
    expect(noCannon.final.outcome).toBe("defeat");
    expect(noCannon.playerHits).toEqual([]);
  });

  it("forgiving & alternate permanent-Cryo lines (3-turn build, alternate Turn-1 order, 1-elbow offense route) also win cleanly", () => {
    // 1) Relaxed 3-turn build: T1 Splitter + Cryo, T2 Booster, T3 Cannon → wins tick 17, 0 spills!
    const threeTurn = play({
      1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "cryo_rail", 0, 2, 3),
      2: (s) => place(s, "booster_coil", 2, 2, 1),
      3: (s) => place(s, "rail_cannon", 3, 2, 1),
    });
    expect(threeTurn.final.outcome).toBe("victory");
    expect(threeTurn.ticks).toBe(17);
    expect(threeTurn.playerClashes).toBe(0);
    expect(threeTurn.playerSpills).toBe(0);

    // 2) Turn-1 Splitter + Booster, Turn-2 Cryo + Cannon → wins tick 17, 0 spills!
    const boosterFirst = play({
      1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "booster_coil", 2, 2, 1),
      2: (s) => place(place(s, "cryo_rail", 0, 2, 3), "rail_cannon", 3, 2, 1),
    });
    expect(boosterFirst.final.outcome).toBe("victory");
    expect(boosterFirst.ticks).toBe(17);
    expect(boosterFirst.playerClashes).toBe(0);
    expect(boosterFirst.playerSpills).toBe(0);

    // 3) 1-elbow offense variant: Splitter → Booster (2,2) → Elbow (3,2, W→N) → Cannon (3,1) → wins tick 18!
    const oneElbowOffense = play({
      1: (s) => place(place(s, "splitter_wedge", 1, 2, 0), "cryo_rail", 0, 2, 3),
      2: (s) => place(place(s, "booster_coil", 2, 2, 1), "elbow_pipe", 3, 2, 2),
      3: (s) => place(s, "rail_cannon", 3, 1, 0),
    });
    expect(oneElbowOffense.final.outcome).toBe("victory");
    expect(oneElbowOffense.ticks).toBe(18);
    expect(oneElbowOffense.playerClashes).toBe(0);
    expect(oneElbowOffense.playerSpills).toBe(0);
  });
});
