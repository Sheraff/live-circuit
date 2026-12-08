import { describe, expect, it } from "vitest";
import { placePiece, rotatePiece } from "../../../engine/actions";
import { getFootprint } from "../../../engine/geometry";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L03_PICKPOCKET } from "./l03_pickpocket";

const HORIZON = 30;

const N: Rotation = 0;
const E: Rotation = 1;
const S: Rotation = 2;
const W: Rotation = 3;

interface Placement {
  defId: string;
  x: number;
  y: number;
  rot: Rotation;
  flip?: boolean;
}

const at = (defId: string, x: number, y: number, rot: Rotation = N, flip = false): Placement => ({
  defId,
  x,
  y,
  rot,
  ...(flip ? { flip } : {}),
});

const Pipe = (x: number, y: number, rot: Rotation = N) => at("straight_pipe", x, y, rot);
const Elbow = (x: number, y: number, rot: Rotation = N, flip = false) => at("elbow_pipe", x, y, rot, flip);
const Siphon = (x: number, y: number, rot: Rotation = N, flip = false) => at("siphon", x, y, rot, flip);
const Splitter = (x: number, y: number, rot: Rotation = N) => at("splitter_wedge", x, y, rot);
const Clamp = (x: number, y: number, rot: Rotation = N) => at("aegis_clamp", x, y, rot);
const Cannon = (x: number, y: number, rot: Rotation = N) => at("rail_cannon", x, y, rot);

// ---------------------------------------------------------------------------
// Reference builds (locked Pulse Core at (0,3) rot 1 → out E)
// ---------------------------------------------------------------------------

/**
 * Literal Hint-3 turn-by-turn landmark build (11 mana across Turns 1–3; 4 mana/turn):
 *   T1 (4M): Straight Pipe (1,3, rot 1) + Siphon (2,2, rot 0: in S, out E)
 *   T2 (3M): Elbow Pipe (2,3, rot 2: W→N) + Splitter (3,2, rot 1: in W, out N & S)
 *   T3 (4M): Rail Cannon (3,1, rot 0: in S) + Aegis Clamp (3,3, rot 2: in N)
 */
const HINT3_BY_TURN: Placement[][] = [
  [Pipe(1, 3, E), Siphon(2, 2, N)],
  [Elbow(2, 3, S), Splitter(3, 2, E)],
  [Cannon(3, 1, N), Clamp(3, 3, S)],
];

const HINT3_FLAT: Placement[] = HINT3_BY_TURN.flat();

/** Alternate winning variant: 2-elbow feed into horizontal Siphon (in W, out N) → upright Splitter → Clamp + Cannon. */
const ALT_UPRIGHT_SPLITTER_BUILD: Placement[] = [
  Elbow(1, 3, S),
  Elbow(1, 2, N),
  Siphon(2, 2, E, true),
  Splitter(2, 1, N),
  Clamp(1, 1, W),
  Cannon(3, 1, E),
];

/** Naive direct shooting without Siphon: Pulse Core (0,3) straight into Rail Cannon (1,3). */
const NAIVE_DIRECT: Placement[] = [Cannon(1, 3, E)];

/** Early / mistimed 2-step Siphon tap (even ticks 4, 6, 8 …): steals only 2-orb decoys at (2,3). */
const EARLY_DECOY_TAP_BUILD: Placement[] = [
  Pipe(1, 3, E),
  Siphon(2, 3, E, true),
  Splitter(2, 2, N),
  Clamp(1, 2, W),
  Cannon(3, 2, E),
];

/** Over-extended 4-step front-row Siphon (even ticks 6, 8, 10 …): also steals only 2-orb decoys. */
const FRONT_ROW_DECOY_TAP_BUILD: Placement[] = [
  Pipe(1, 3, E),
  Elbow(2, 3, S),
  Pipe(2, 2, N),
  Siphon(2, 1, N),
  Splitter(3, 1, E),
  Cannon(3, 0, N),
  Clamp(3, 2, S),
];

/** Pure-offense loot: steals the 12-orb properly, but sends all loot to Cannon (ignores Counter-Swing). */
const PURE_OFFENSE_LOOT: Placement[] = [
  Pipe(1, 3, E),
  Elbow(2, 3, S),
  Siphon(2, 2, N),
  Cannon(3, 2, E),
];

/** Pure-defense loot: steals the 12-orb properly, routes all loot into Aegis Clamp on tick 7 (0 offense). */
const PURE_DEFENSE_LOOT: Placement[] = [
  Pipe(1, 3, E),
  Elbow(2, 3, S),
  Siphon(2, 2, N),
  Pipe(3, 2, E),
  Clamp(4, 2, E),
];

/** Column-swap 1 column LEFT (x=1): aims at the Rotary Core's column instead of the Capacitor column. */
const SWAP_COL_LEFT: Placement[] = [
  Elbow(1, 3, S),
  Siphon(1, 2, N),
  Splitter(2, 2, E),
  Cannon(2, 1, N),
  Clamp(2, 3, S),
];

/** Column-swap 1 column RIGHT (x=3): aims at the right feeder column instead of the Capacitor column. */
const SWAP_COL_RIGHT: Placement[] = [
  Pipe(1, 3, E),
  Pipe(2, 3, E),
  Elbow(3, 3, S),
  Siphon(3, 2, N),
  Splitter(4, 2, E),
  Cannon(4, 1, N),
  Clamp(4, 3, S),
];

/** Column-swap far LEFT (x=0): tries to steal the Counter-Swing column, leaving the 12-orb Haul untouched. */
const SWAP_COL_COUNTER_SWING: Placement[] = [
  Elbow(1, 3, S),
  Elbow(1, 2, W),
  Siphon(0, 2, E),
  Splitter(0, 1, N),
  Cannon(1, 1, E),
];

/**
 * Dump test A: sloppily places ALL 8 Bin cards by stretching the Siphon feed with both pipes & elbows
 * onto the front row (even-tick decoy trap) plus Splitter/Clamp/Cannon.
 */
const DUMP_ALL_EXTRA_FEED: Placement[] = [
  Pipe(1, 3, E),
  Elbow(2, 3, S),
  Pipe(2, 2, N),
  Siphon(2, 1, N),
  Splitter(3, 1, E),
  Cannon(3, 0, N),
  Elbow(3, 2, N),
  Clamp(4, 2, E),
];

/**
 * Dump test B: sloppily places ALL 8 Bin cards by inserting an extra pipe & elbow between Siphon and
 * Splitter/Clamp — pushes Clamp shield to tick 8, one tick late for tick 7's 8-dmg Counter-Swing.
 */
const DUMP_ALL_DELAYED_LOOT: Placement[] = [
  Pipe(1, 3, E),
  Elbow(2, 3, S),
  Siphon(2, 2, N),
  Pipe(3, 2, E),
  Splitter(4, 2, E),
  Cannon(4, 1, N),
  Elbow(4, 3, W),
  Clamp(3, 3, W),
];

// ---------------------------------------------------------------------------
// Simulation runner & structured log
// ---------------------------------------------------------------------------

type SiphonTapEvent = Extract<TickEvent, { type: "siphon_tap" }>;
type SiphonMissEvent = Extract<TickEvent, { type: "siphon_miss" }>;

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface CapSnapshot {
  tick: number;
  storedValue: number;
  orbValue: number | null;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  playerShields: Array<{ tick: number; value: number }>;
  rivalShields: Array<{ tick: number; value: number }>;
  playerTaps: Array<SiphonTapEvent & { tick: number }>;
  playerMisses: Array<SiphonMissEvent & { tick: number }>;
  playerClashes: Array<{ tick: number; x: number; y: number }>;
  rivalClashes: Array<{ tick: number; x: number; y: number }>;
  rivalSpills: Array<{ tick: number; fromX: number; fromY: number; value: number; reason: string }>;
  capReleases: Array<{ tick: number; value: number }>;
  capAfterTick: CapSnapshot[];
}

function freshState(enc: EncounterDefinition = ARC4_L03_PICKPOCKET): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" left in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function play(
  build: Placement[] | Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = ARC4_L03_PICKPOCKET,
  horizon = HORIZON,
): RunLog {
  let state = freshState(enc);
  const byTurn = build.length > 0 && Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];
  const log: RunLog = {
    final: state,
    ticks: 0,
    playerHits: [],
    rivalHits: [],
    playerShields: [],
    rivalShields: [],
    playerTaps: [],
    playerMisses: [],
    playerClashes: [],
    rivalClashes: [],
    rivalSpills: [],
    capReleases: [],
    capAfterTick: [],
  };

  while (state.outcome === "ongoing" && log.ticks < horizon) {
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

    const r = stepTick(state, PIECE_DEFS, enc);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield") {
        (e.side === "player" ? log.playerShields : log.rivalShields).push({ tick, value: e.value });
      }
      if (e.type === "siphon_tap" && e.sourceSide === "player") {
        log.playerTaps.push({ ...e, tick });
      }
      if (e.type === "siphon_miss" && e.sourceSide === "player") {
        log.playerMisses.push({ ...e, tick });
      }
      if (e.type === "orb_clash") {
        (e.side === "player" ? log.playerClashes : log.rivalClashes).push({ tick, x: e.x, y: e.y });
      }
      if (e.type === "orb_spill" && e.side === "enemy") {
        log.rivalSpills.push({ tick, fromX: e.fromX, fromY: e.fromY, value: e.value, reason: e.reason });
      }
      if (e.type === "accumulate_release" && e.side === "enemy") {
        log.capReleases.push({ tick, value: e.value });
      }
    }

    state = r.nextState;
    const cap = state.enemy.board.pieces.find((p) => p.defId === "enemy_capacitor");
    if (cap) {
      log.capAfterTick.push({
        tick,
        storedValue: cap.cellStates[0].storedValue,
        orbValue: cap.cellStates[0].orb?.value ?? null,
      });
    }
  }

  log.final = state;
  return log;
}

// ---------------------------------------------------------------------------
// 1. Structural, honest rivalTwin, Bin hygiene, zero rival clashes/spills, landmark hints
// ---------------------------------------------------------------------------

describe("Arc 4 · L3 Pickpocket — structure, rival honesty & hints", () => {
  it("matches rev. 3 plan metadata and S+ 5×4 dimensions", () => {
    expect(ARC4_L03_PICKPOCKET.id).toBe("arc4-03-pickpocket");
    expect(ARC4_L03_PICKPOCKET.name).toBe("Pickpocket");
    expect(ARC4_L03_PICKPOCKET.subtitle).toBe("Steal past the decoys");
    expect(ARC4_L03_PICKPOCKET.difficulty).toBe(2);
    expect(ARC4_L03_PICKPOCKET.arcId).toBe("arc-4");
    expect(ARC4_L03_PICKPOCKET.levelIndex).toBe(3);
    expect(ARC4_L03_PICKPOCKET.levelKind).toBe("intro");
    expect(ARC4_L03_PICKPOCKET.boardWidth).toBe(5);
    expect(ARC4_L03_PICKPOCKET.boardHeight).toBe(4);
    expect(ARC4_L03_PICKPOCKET.scriptedEvents).toEqual([]);
  });

  it("uses 100% honest rivalTwin hardware ONLY (enemy_capacitor present, zero banned legacy pieces)", () => {
    const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
    const banned = new Set(["enemy_accumulator", "enemy_slow_emitter", "enemy_boost_cryo", "enemy_core_doubler"]);

    const used = ARC4_L03_PICKPOCKET.enemyInitialPieces.map((p) => p.defId);
    expect(used).toContain("enemy_capacitor");
    for (const defId of used) {
      expect(PIECE_DEFS[defId], `Unknown enemy defId "${defId}"`).toBeDefined();
      expect(honestTwins.has(defId), `Expected honest rivalTwin, got "${defId}"`).toBe(true);
      expect(banned.has(defId), `Banned non-twin rival piece "${defId}"`).toBe(false);
    }

    // All enemy footprints sit in-bounds with zero overlaps.
    const state0 = freshState();
    const seen = new Set<string>();
    for (const piece of state0.enemy.board.pieces) {
      const def = PIECE_DEFS[piece.defId];
      for (const c of getFootprint(def, piece.x, piece.y, piece.rotation, Boolean(piece.flipped))) {
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.x).toBeLessThan(ARC4_L03_PICKPOCKET.boardWidth);
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.y).toBeLessThan(ARC4_L03_PICKPOCKET.boardHeight);
        const key = `${c.x},${c.y}`;
        expect(seen.has(key), `Overlapping rival cell at ${key}`).toBe(false);
        seen.add(key);
      }
    }
  });

  it("keeps rival machine completely clean with zero clashes and zero spills across 24 ticks", () => {
    const immortal: EncounterDefinition = { ...ARC4_L03_PICKPOCKET, playerMaxHp: 999, enemyMaxHp: 999 };
    const run = play([], {}, immortal, 24);
    expect(run.rivalClashes).toEqual([]);
    expect(run.rivalSpills).toEqual([]);
  });

  it("keeps Cryo Rail out of the Bin and keeps the Bin lean (every non-pipe card used in Hint-3 win)", () => {
    const tray = ARC4_L03_PICKPOCKET.playerTrayDefIds;
    expect(tray).not.toContain("cryo_rail");
    expect(tray).not.toContain("hijack_cannon");
    expect(tray).not.toContain("heavy_core");
    expect(tray).not.toContain("capacitor");
    expect(tray).not.toContain("doubler");

    const nonPipeBin = tray.filter((id) => id !== "straight_pipe" && id !== "elbow_pipe");
    expect(nonPipeBin).toEqual(["siphon", "splitter_wedge", "aegis_clamp", "rail_cannon"]);

    const hint3Ids = new Set(HINT3_FLAT.map((p) => p.defId));
    for (const id of nonPipeBin) {
      expect(hint3Ids.has(id)).toBe(true);
    }
  });

  it("provides 3 plain landmark-based hints with ZERO coordinates, compass directions, or Time Spine mentions", () => {
    const hints = ARC4_L03_PICKPOCKET.hints ?? [];
    expect(hints).toHaveLength(3);

    const texts = [...hints, ARC4_L03_PICKPOCKET.subtitle, ARC4_L03_PICKPOCKET.description];
    const coordPattern = /\(\s*\d+\s*,\s*\d+\s*\)|\b[xy]\s*=\s*\d+|\bC[1-5]\b/;
    const compassPattern = /\b(north|south|east|west|northward|southward|eastward|westward)\b/i;
    const spinePattern = /\btime\s*spine\b|\bspine\b/i;

    for (const text of texts) {
      expect(text, `Found coordinate in "${text}"`).not.toMatch(coordPattern);
      expect(text, `Found compass direction in "${text}"`).not.toMatch(compassPattern);
      expect(text, `Found Time Spine reference in "${text}"`).not.toMatch(spinePattern);
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Passive play & naive direct shooting without Siphon
// ---------------------------------------------------------------------------

describe("Arc 4 · L3 Pickpocket — losing baselines", () => {
  it("passive play loses cleanly on tick 7 while The Hauler maintains its Wall, 12-orb Haul, and 8-dmg Counter-Swing", () => {
    const run = play([]);
    expect(run.final.outcome).toBe("defeat");
    expect(run.ticks).toBe(7);
    expect(run.final.player.hp).toBe(0);
    expect(run.final.enemy.hp).toBe(ARC4_L03_PICKPOCKET.enemyMaxHp);
    expect(run.rivalClashes).toEqual([]);
    expect(run.rivalSpills).toEqual([]);

    // Rival maintains >= 2 shield on every tick from tick 2 through tick 7.
    for (let t = 2; t <= 7; t++) {
      expect(run.rivalShields.some((s) => s.tick === t && s.value >= 2)).toBe(true);
    }

    // Capacitor releases a 12-orb on tick 5, and both the 8-dmg Counter-Swing and 12-dmg Haul fire on tick 7.
    expect(run.capReleases).toEqual([{ tick: 5, value: 12 }]);
    const tick7Raws = run.rivalHits.filter((h) => h.tick === 7).map((h) => h.raw).sort((a, b) => a - b);
    expect(tick7Raws).toEqual([8, 12]);
  });

  it("naive direct shooting without Siphon bounces off the rival Shield Wall and loses cleanly", () => {
    const run = play(NAIVE_DIRECT);
    expect(run.final.outcome).toBe("defeat");
    expect(run.ticks).toBe(7);
    expect(run.final.player.hp).toBe(0);
    expect(run.final.enemy.hp).toBe(ARC4_L03_PICKPOCKET.enemyMaxHp);

    expect(run.playerHits.length).toBeGreaterThanOrEqual(3);
    for (const hit of run.playerHits) {
      expect(hit.raw).toBe(2);
      expect(hit.blocked).toBe(2);
      expect(hit.hpLoss).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------
// 3. Decoy, Vault, Column-Swap, Pure-Offense/Defense, and Dump checks
// ---------------------------------------------------------------------------

describe("Arc 4 · L3 Pickpocket — decoy, vault, column-swap, routing & dump checks", () => {
  it("early / mistimed Siphon taps steal small 2-orb decoys instead of the 12-orb blast and lose", () => {
    // 2-step route lands on even ticks (4, 6) right when the 2-orb decoy crosses (2,3).
    const earlyRun = play(EARLY_DECOY_TAP_BUILD);
    expect(earlyRun.final.outcome).toBe("defeat");
    expect(earlyRun.ticks).toBe(7);
    expect(earlyRun.playerTaps.length).toBeGreaterThanOrEqual(2);
    for (const tap of earlyRun.playerTaps) {
      expect(tap.column).toBe(2);
      expect(tap.value).toBeLessThanOrEqual(2);
      expect(tap.targetY).toBe(3);
    }

    // 4-step front-row route also lands on even ticks (6) and only steals the 2-orb decoy at (2,3).
    const frontRun = play(FRONT_ROW_DECOY_TAP_BUILD);
    expect(frontRun.final.outcome).toBe("defeat");
    expect(frontRun.ticks).toBe(7);
    expect(frontRun.playerTaps.length).toBeGreaterThanOrEqual(1);
    for (const tap of frontRun.playerTaps) {
      expect(tap.column).toBe(2);
      expect(tap.value).toBeLessThanOrEqual(2);
    }
  });

  it("cannot steal internal storedValue while enemy_capacitor is charging (Vault rule)", () => {
    // Probe with a Pulse Core directly below Siphon in column 2 so Siphon triggers on tick 3 —
    // the exact tick enemy_capacitor at (2,1) banks its first 6 charge (storedValue=6, orb=null).
    const probeEncounter: EncounterDefinition = {
      ...ARC4_L03_PICKPOCKET,
      playerStarterPieces: [
        { instanceId: "vault-probe-core", defId: "pulse_core", x: 2, y: 3, rotation: N, locked: true },
      ],
    };
    const run = play([Siphon(2, 2, N), Splitter(3, 2, E), Cannon(3, 1, N), Clamp(3, 3, S)], {}, probeEncounter);

    // Tick 3: decoy at (2,3) is clear, Capacitor holds storedValue=6, orb=null → MUST miss and leave vault untouched!
    const tick3Miss = run.playerMisses.find((m) => m.tick === 3);
    const tick3Tap = run.playerTaps.find((t) => t.tick === 3);
    const tick3Cap = run.capAfterTick.find((c) => c.tick === 3);
    expect(tick3Miss).toBeDefined();
    expect(tick3Miss?.column).toBe(2);
    expect(tick3Tap).toBeUndefined();
    expect(tick3Cap).toEqual({ tick: 3, storedValue: 6, orbValue: null });

    // Tick 5: once Capacitor releases its 12-orb onto (2,1), Siphon immediately steals all 12 whole!
    const tick5Tap = run.playerTaps.find((t) => t.tick === 5);
    expect(tick5Tap).toBeDefined();
    expect(tick5Tap?.value).toBe(12);
  });

  it("column-swap checks: moving Siphon one column left, one column right, or onto the Counter-Swing column loses", () => {
    const leftRun = play(SWAP_COL_LEFT);
    expect(leftRun.final.outcome).toBe("defeat");
    expect(leftRun.ticks).toBe(7);

    const rightRun = play(SWAP_COL_RIGHT);
    expect(rightRun.final.outcome).toBe("defeat");
    expect(rightRun.ticks).toBe(7);

    const counterRun = play(SWAP_COL_COUNTER_SWING);
    expect(counterRun.final.outcome).toBe("defeat");
    expect(counterRun.ticks).toBe(7);
  });

  it("pure-offense loot (stealing the 12-orb straight into Rail Cannon without shielding the Counter-Swing) loses", () => {
    const run = play(PURE_OFFENSE_LOOT);
    expect(run.final.outcome).toBe("defeat");
    expect(run.ticks).toBe(7);
    expect(run.final.player.hp).toBe(0);
    expect(run.final.enemy.hp).toBeGreaterThan(0);

    // Confirms Siphon did steal the 12-orb and hit Rival on tick 6, yet the distinct 8-dmg Counter-Swing kills on tick 7.
    expect(run.playerTaps).toEqual([expect.objectContaining({ tick: 5, column: 2, value: 12 })]);
    expect(run.playerHits).toEqual([{ tick: 6, raw: 12, blocked: 4, hpLoss: 8 }]);
    expect(run.rivalHits).toEqual([{ tick: 7, raw: 8, blocked: 0, hpLoss: 7 }]);
  });

  it("pure-defense loot (sending stolen loot only to Aegis Clamp) deals zero damage and never wins", () => {
    const run = play(PURE_DEFENSE_LOOT);
    expect(run.final.outcome).not.toBe("victory");
    expect(run.playerHits).toHaveLength(0);
    expect(run.final.enemy.hp).toBe(ARC4_L03_PICKPOCKET.enemyMaxHp);
  });

  it("dump test: sloppily placing all 8 Bin cards loses cleanly", () => {
    expect(DUMP_ALL_EXTRA_FEED).toHaveLength(ARC4_L03_PICKPOCKET.playerTrayDefIds.length);
    const dumpA = play(DUMP_ALL_EXTRA_FEED);
    expect(dumpA.final.outcome).toBe("defeat");
    expect(dumpA.ticks).toBe(7);

    expect(DUMP_ALL_DELAYED_LOOT).toHaveLength(ARC4_L03_PICKPOCKET.playerTrayDefIds.length);
    const dumpB = play(DUMP_ALL_DELAYED_LOOT);
    expect(dumpB.final.outcome).toBe("defeat");
    expect(dumpB.ticks).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// 4. Literal Hint-3 turn-by-turn win, rotatePiece, alternate win & strict single-card deletion
// ---------------------------------------------------------------------------

describe("Arc 4 · L3 Pickpocket — Hint-3 win, variants & strict single-card deletion", () => {
  it("wins cleanly in 15 ticks via the literal Hint-3 turn-by-turn build with 0 clashes and real split loot", () => {
    const run = play(HINT3_BY_TURN);
    expect(run.final.outcome).toBe("victory");
    expect(run.ticks).toBe(15);
    expect(run.ticks).toBeGreaterThanOrEqual(12);
    expect(run.ticks).toBeLessThanOrEqual(18);
    expect(run.final.player.hp).toBe(1);
    expect(run.final.enemy.hp).toBe(0);
    expect(run.playerClashes).toHaveLength(0);
    expect(run.rivalClashes).toHaveLength(0);
    expect(run.rivalSpills).toHaveLength(0);

    // Real siphon_tap steals the giant released 12-orb (value >= 6) past the cleared decoy on ticks 5, 9, and 13.
    expect(run.playerTaps.map((t) => ({ tick: t.tick, column: t.column, value: t.value }))).toEqual([
      { tick: 5, column: 2, value: 12 },
      { tick: 9, column: 2, value: 12 },
      { tick: 13, column: 2, value: 12 },
    ]);

    // Vault rule observed live on ticks 7, 11, and 15 (storedValue=6, orb=null → siphon_miss).
    expect(run.playerMisses.map((m) => m.tick)).toEqual([7, 11, 15]);
    expect(run.capAfterTick.find((c) => c.tick === 7)).toEqual({ tick: 7, storedValue: 6, orbValue: null });
    expect(run.capAfterTick.find((c) => c.tick === 11)).toEqual({ tick: 11, storedValue: 6, orbValue: null });
    expect(run.capAfterTick.find((c) => c.tick === 15)).toEqual({ tick: 15, storedValue: 6, orbValue: null });

    // Stolen 12-orb splits into 6 shield (blocking 6 of 8 Counter-Swing on ticks 7, 11, 15) + 6 damage (4 pierce vs ⛨ 2).
    expect(run.playerShields).toEqual([
      { tick: 7, value: 6 },
      { tick: 11, value: 6 },
      { tick: 15, value: 6 },
    ]);
    expect(run.playerHits).toEqual([
      { tick: 7, raw: 6, blocked: 2, hpLoss: 4 },
      { tick: 11, raw: 6, blocked: 2, hpLoss: 4 },
      { tick: 15, raw: 6, blocked: 2, hpLoss: 4 },
    ]);
    // Distinct rival Counter-Swing still lands on ticks 7, 11, and 15 (mostly absorbed by the split 6-shield).
    expect(run.rivalHits).toEqual([
      { tick: 7, raw: 8, blocked: 6, hpLoss: 2 },
      { tick: 11, raw: 8, blocked: 6, hpLoss: 2 },
      { tick: 15, raw: 8, blocked: 6, hpLoss: 2 },
    ]);
  });

  it("works when placing pieces upright and rotating them in place via rotatePiece", () => {
    let state = freshState();

    // Turn 1 (4M): Pipe at (1,3) rotated to E + upright Siphon at (2,2).
    state = place(state, Pipe(1, 3, N));
    const pipeId = state.player.board.pieces.find((p) => p.x === 1 && p.y === 3)!.instanceId;
    const rotPipe = rotatePiece(state, PIECE_DEFS, pipeId, E);
    expect(rotPipe.ok).toBe(true);
    state = rotPipe.state;
    state = place(state, Siphon(2, 2, N));
    state = stepTick(state, PIECE_DEFS, ARC4_L03_PICKPOCKET).nextState;

    // Turn 2 (3M): Elbow at (2,3) rotated 180° (two CW steps) to S + Splitter at (3,2) rotated 90° CW to E.
    state = place(state, Elbow(2, 3, N));
    const elbId = state.player.board.pieces.find((p) => p.x === 2 && p.y === 3)!.instanceId;
    const rotElb1 = rotatePiece(state, PIECE_DEFS, elbId, 1);
    expect(rotElb1.ok).toBe(true);
    const rotElb2 = rotatePiece(rotElb1.state, PIECE_DEFS, elbId, 1);
    expect(rotElb2.ok).toBe(true);
    state = rotElb2.state;

    state = place(state, Splitter(3, 2, N));
    const splId = state.player.board.pieces.find((p) => p.x === 3 && p.y === 2)!.instanceId;
    const rotSpl = rotatePiece(state, PIECE_DEFS, splId, 1);
    expect(rotSpl.ok).toBe(true);
    state = rotSpl.state;
    state = stepTick(state, PIECE_DEFS, ARC4_L03_PICKPOCKET).nextState;

    // Turn 3 (4M): Cannon at (3,1) upright + Clamp at (3,3) rotated 180° (two CW steps) to S.
    state = place(state, Cannon(3, 1, N));
    state = place(state, Clamp(3, 3, N));
    const clpId = state.player.board.pieces.find((p) => p.x === 3 && p.y === 3)!.instanceId;
    const rotClp1 = rotatePiece(state, PIECE_DEFS, clpId, 1);
    expect(rotClp1.ok).toBe(true);
    const rotClp2 = rotatePiece(rotClp1.state, PIECE_DEFS, clpId, 1);
    expect(rotClp2.ok).toBe(true);
    state = rotClp2.state;

    let ticks = 2;
    while (state.outcome === "ongoing" && ticks < HORIZON) {
      state = stepTick(state, PIECE_DEFS, ARC4_L03_PICKPOCKET).nextState;
      ticks++;
    }
    expect(state.outcome).toBe("victory");
    expect(ticks).toBe(15);
    expect(state.player.hp).toBe(1);
  });

  it("also wins cleanly with alternate legal routing variants (swapped Clamp/Cannon & 2-elbow upright Splitter)", () => {
    // Variant A: swap Cannon and Clamp positions on the Splitter.
    const swappedOutputs: Placement[] = [
      Pipe(1, 3, E),
      Siphon(2, 2, N),
      Elbow(2, 3, S),
      Splitter(3, 2, E),
      Clamp(3, 1, N),
      Cannon(3, 3, S),
    ];
    const runA = play(swappedOutputs);
    expect(runA.final.outcome).toBe("victory");
    expect(runA.ticks).toBe(15);
    expect(runA.playerClashes).toHaveLength(0);

    // Variant B: 2-elbow climb into side-fed Siphon (in W, out N) → upright Splitter → Clamp + Cannon.
    const runB = play(ALT_UPRIGHT_SPLITTER_BUILD);
    expect(runB.final.outcome).toBe("victory");
    expect(runB.ticks).toBe(15);
    expect(runB.playerClashes).toHaveLength(0);
    expect(runB.playerTaps.every((t) => t.value === 12)).toBe(true);
  });

  it("strict single-card deletion: deleting ANY non-pipe Bin card from the winning build loses cleanly", () => {
    const nonPipeIds = ARC4_L03_PICKPOCKET.playerTrayDefIds.filter(
      (id) => id !== "straight_pipe" && id !== "elbow_pipe",
    );
    expect(nonPipeIds).toEqual(["siphon", "splitter_wedge", "aegis_clamp", "rail_cannon"]);

    for (const removedId of nonPipeIds) {
      const pruned = HINT3_BY_TURN.map((turnPlacements) => turnPlacements.filter((p) => p.defId !== removedId));
      const run = play(pruned);
      expect(run.final.outcome, `Deleting "${removedId}" must lose`).toBe("defeat");
      expect(run.final.player.hp).toBe(0);
    }
  });
});
