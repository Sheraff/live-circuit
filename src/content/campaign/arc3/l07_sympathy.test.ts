import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece } from "../../../engine/actions";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { SYMPATHY } from "./l07_sympathy";

const HORIZON = 40;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W
const N: Dir = 0;
const E: Dir = 1;
const W: Dir = 3;

type ProduceEvent = Extract<TickEvent, { type: "produce" }>;
type SyncReleaseEvent = Extract<TickEvent, { type: "sync_release" }>;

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

/** Resonator anchored at its inductive core `(x, y)` — rot 0 wings sit at `(x-1, y)` & `(x+1, y)` (all S→N). */
const Resonator = (x: number, y: number, rot: Dir = N) => at("resonator", x, y, rot);
const Pipe = (x: number, y: number, heading: Dir = N) => at("straight_pipe", x, y, heading);
/** Elbow entered heading `heading`: turns right (clockwise) by default, left when `left`. */
const Elbow = (x: number, y: number, heading: Dir, left = false) => at("elbow_pipe", x, y, heading, left);
const Cannon = (x: number, y: number, heading: Dir = N) => at("rail_cannon", x, y, heading);
const Clamp = (x: number, y: number, heading: Dir = N) => at("aegis_clamp", x, y, heading);

// ---------------------------------------------------------------------------
// Key machines (100% open 5×5 board, 0 pylons, 0 locked sinks)
// Starters: Left Heavy Core (0,4) N; Right Heavy Core (4,3) N
// ---------------------------------------------------------------------------

/** Front-row right-shifted Resonator (3,1) feeding lanes: Left d=5, Right d=2 (5 ≡ 2 mod 3). */
const FRONT_RES_LANES: Placement[] = [
  Resonator(3, 1),
  Pipe(4, 2, N),
  Pipe(0, 3, N),
  Elbow(0, 2, N), // S → E
  Pipe(1, 2, E),
  Elbow(2, 2, E, true), // W → N
];

/** Win 1 (Hint 3 literal, Sword Core): Cannons on Left (2,0) & Center (3,0), Clamp on Right (4,0). */
const WIN1_HINT3_SWORD_CORE: Placement[][] = [
  [Resonator(3, 1)],
  [Pipe(4, 2, N), Pipe(0, 3, N), Elbow(0, 2, N), Pipe(1, 2, E)],
  [Elbow(2, 2, E, true), Clamp(4, 0, N)],
  [Cannon(2, 0, N), Cannon(3, 0, N)],
];

/** Win 2 (Shield Core / Fortress): Clamp on Center (3,0) = ⛨ 6 immunity, Cannons on both wings (2,0) & (4,0). */
const WIN2_SHIELD_CORE: Placement[][] = [
  [Resonator(3, 1)],
  [Pipe(4, 2, N), Pipe(0, 3, N), Elbow(0, 2, N), Pipe(1, 2, E)],
  [Elbow(2, 2, E, true), Clamp(3, 0, N)],
  [Cannon(2, 0, N), Cannon(4, 0, N)],
];

/** Win 3A (Mid-row Staggered Counter — Sword Core): Resonator (3,2), d_L=4 & d_R=1, 1-pipe Clamp delay onto chime beat! */
const WIN3A_MIDROW_SWORD: Placement[][] = [
  [Resonator(3, 2)],
  [Pipe(4, 1, N), Clamp(4, 0, N), Elbow(0, 3, N)], // Left (0,4)→(0,3) E→(1,3) E→(2,3) N→(2,2)
  [Pipe(1, 3, E), Elbow(2, 3, E, true), Cannon(3, 1, N)],
  [Cannon(2, 1, N)],
];

/** Win 3B (Mid-row Staggered Counter — Shield Core): Resonator (3,2), 1-pipe Clamp delay on Center 6! */
const WIN3B_MIDROW_SHIELD: Placement[][] = [
  [Resonator(3, 2)],
  [Pipe(3, 1, N), Clamp(3, 0, N), Elbow(0, 3, N)],
  [Pipe(1, 3, E), Elbow(2, 3, E, true), Cannon(4, 1, N)],
  [Cannon(2, 1, N)],
];

function freshState(enc: EncounterDefinition = SYMPATHY): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function removeAt(state: CombatState, x: number, y: number): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece at (${x},${y}) on turn ${state.turn}`);
  const res = removePiece(state, PIECE_DEFS, piece.instanceId);
  if (!res.ok) throw new Error(`Cannot remove (${x},${y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function moveAt(state: CombatState, x: number, y: number, nx: number, ny: number, rot: Rotation = N): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece at (${x},${y}) on turn ${state.turn}`);
  const res = movePiece(state, PIECE_DEFS, piece.instanceId, nx, ny, rot);
  if (!res.ok) throw new Error(`Cannot move (${x},${y})→(${nx},${ny}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

interface Hit {
  tick: number;
  x: number;
  y: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface Volley {
  tick: number;
  shots: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  playerShieldsByTick: Map<number, number>;
  rivalShieldsByTick: Map<number, number>;
  playerResonatorProduces: Array<{ tick: number; x: number; y: number; value: number }>;
  rivalSyncReleases: Array<{ tick: number; cells: SyncReleaseEvent["cells"] }>;
  playerClashes: number;
  rivalClashes: number;
  rivalSpills: number;
}

function groupByTick(hits: Hit[]): Volley[] {
  const byTick = new Map<number, Volley>();
  for (const h of hits) {
    const cur = byTick.get(h.tick);
    if (cur) {
      cur.shots += 1;
      cur.raw += h.raw;
      cur.blocked += h.blocked;
      cur.hpLoss += h.hpLoss;
    } else {
      byTick.set(h.tick, { tick: h.tick, shots: 1, raw: h.raw, blocked: h.blocked, hpLoss: h.hpLoss });
    }
  }
  return [...byTick.values()];
}

function play(
  build: Placement[] | Placement[][],
  opts: { actions?: Record<number, (s: CombatState) => CombatState>; startTurn?: number; enc?: EncounterDefinition } = {},
): RunLog {
  const enc = opts.enc ?? SYMPATHY;
  let state = freshState(enc);
  const startTurn = opts.startTurn ?? 1;
  const byTurn = Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];
  const log: RunLog = {
    final: state,
    ticks: 0,
    playerHits: [],
    rivalHits: [],
    playerShieldsByTick: new Map(),
    rivalShieldsByTick: new Map(),
    playerResonatorProduces: [],
    rivalSyncReleases: [],
    playerClashes: 0,
    rivalClashes: 0,
    rivalSpills: 0,
  };

  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = opts.actions?.[state.turn];
    if (act) state = act(state);
    if (state.turn >= startTurn) {
      if (byTurn) {
        const todo = byTurn[state.turn - startTurn];
        if (todo) {
          for (const p of todo) state = place(state, p);
        }
      } else {
        for (let i = 0; i < queue.length; ) {
          if (state.player.mana >= PIECE_DEFS[queue[i].defId].cost) {
            state = place(state, queue.splice(i, 1)[0]);
          } else i++;
        }
      }
    }
    const { nextState: next, events } = stepTick(state, PIECE_DEFS, enc);
    const tick = next.turn - 1;
    for (const e of events) {
      if (e.type === "damage") {
        const hit: Hit = { tick, x: e.x, y: e.y, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        if (e.targetSide === "enemy") log.playerHits.push(hit);
        else log.rivalHits.push(hit);
      } else if (e.type === "shield") {
        const m = e.side === "player" ? log.playerShieldsByTick : log.rivalShieldsByTick;
        m.set(tick, (m.get(tick) ?? 0) + e.value);
      } else if (e.type === "produce") {
        const p = e as ProduceEvent;
        if (p.side === "player" && p.source === "resonator") {
          log.playerResonatorProduces.push({ tick, x: p.x, y: p.y, value: p.value });
        }
      } else if (e.type === "sync_release" && e.side === "enemy") {
        log.rivalSyncReleases.push({ tick, cells: e.cells });
      } else if (e.type === "orb_clash") {
        if (e.side === "player") log.playerClashes++;
        else log.rivalClashes++;
      } else if (e.type === "orb_spill" && e.side === "enemy") {
        log.rivalSpills++;
      }
    }
    state = next;
    log.ticks = tick;
  }
  log.final = state;
  return log;
}

function dropOneCard(plan: Placement[][], defId: string): Placement[][] {
  let dropped = false;
  return plan.map((turn) =>
    turn.filter((p) => {
      if (!dropped && p.defId === defId) {
        dropped = true;
        return false;
      }
      return true;
    }),
  );
}

describe("Arc 3 · L7 Sympathy", () => {
  describe("1. Metadata, lean Bin, honest Bellringer hardware & hint hygiene", () => {
    it("is Arc 3 Intro Level 7 on a 100% open 5×5 board with 2 locked Heavy Cores and unlocked sinks", () => {
      expect(SYMPATHY.id).toBe("arc3-07-sympathy");
      expect(SYMPATHY.arcId).toBe("arc-3");
      expect(SYMPATHY.levelIndex).toBe(7);
      expect(SYMPATHY.levelKind).toBe("intro");
      expect(SYMPATHY.boardWidth).toBe(5);
      expect(SYMPATHY.boardHeight).toBe(5);
      expect(SYMPATHY.playerBlockedCells ?? []).toEqual([]);
      expect(SYMPATHY.playerMaxMana).toBe(4);
      expect(SYMPATHY.playerMaxHp).toBe(15);
      expect(SYMPATHY.enemyMaxHp).toBe(15);
      expect(SYMPATHY.scriptedEvents).toEqual([]);

      // Only 2 locked Heavy Cores — ZERO locked sinks!
      expect(SYMPATHY.playerStarterPieces.map((p) => p.defId)).toEqual(["heavy_core", "heavy_core"]);
      expect(SYMPATHY.playerStarterPieces.every((p) => p.locked)).toBe(true);

      // Lean 9-card Bin: 4 non-pipe cards (resonator, 2× rail_cannon, aegis_clamp) + 5 pipes (3 straight, 2 elbow).
      expect([...SYMPATHY.playerTrayDefIds].sort()).toEqual(
        [
          "aegis_clamp",
          "elbow_pipe",
          "elbow_pipe",
          "rail_cannon",
          "rail_cannon",
          "resonator",
          "straight_pipe",
          "straight_pipe",
          "straight_pipe",
        ].sort(),
      );
    });

    it("Bellringer uses 100% honest rivalTwin hardware (zero enemy_resonator spoiler, zero initialOrbs, 0 clashes/spills)", () => {
      const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const enemyIds = new Set(ENEMY_PIECES.map((d) => d.id));
      for (const p of SYMPATHY.enemyInitialPieces) {
        expect(enemyIds.has(p.defId)).toBe(true);
        expect(honestTwins.has(p.defId), `Rival piece "${p.defId}" must be an honest twin`).toBe(true);
        expect(p.defId).not.toBe("enemy_resonator");
        expect(p.initialOrbs).toBeUndefined();
      }

      const passive = play([]);
      expect(passive.rivalClashes).toBe(0);
      expect(passive.rivalSpills).toBe(0);

      // Flat ⛨ 4 Wall on every tick starting on tick 3.
      for (let t = 3; t <= passive.ticks; t++) {
        expect(passive.rivalShieldsByTick.get(t), `Bellringer wall on tick ${t}`).toBe(4);
      }

      // Twin Bell Chime tolls 3 + 3 = 6 on ticks 6, 9, 12 via real enemy_sync_gate.
      expect(passive.rivalSyncReleases.map((r) => r.tick)).toEqual([6, 9, 12]);
      expect(groupByTick(passive.rivalHits)).toEqual([
        { tick: 6, shots: 2, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 9, shots: 2, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 12, shots: 2, raw: 6, blocked: 0, hpLoss: 3 },
      ]);
    });

    it("provides 3 plain landmark-only hints & description with ZERO coords, col/row N, compass words, or Time Spine / Tab leaks", () => {
      const hints = SYMPATHY.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const text of [...hints, SYMPATHY.description]) {
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b(col|column|row)\s*\d+/i);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\s*(?:→|->|&)\s*[NSEW]\b/);
        expect(text).not.toMatch(/\b(time\s*spine|Tab)\b/i);
      }
    });
  });

  describe("2. Verified winning archetypes (Sword Core, Shield Core, Mid-Row Counter & Recovery)", () => {
    it("Win 1 (Hint 3 literal — Front-Row Sword Core): uses ALL 9 Bin cards, rings 6 on 8/11/14, wins tick 15 (3/15 HP)", () => {
      expect(WIN1_HINT3_SWORD_CORE.flat().map((p) => p.defId).sort()).toEqual([...SYMPATHY.playerTrayDefIds].sort());

      const run = play(WIN1_HINT3_SWORD_CORE);
      expect(run.playerClashes).toBe(0);
      expect(run.rivalClashes).toBe(0);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(15);
      expect(run.final.player.hp).toBe(3);
      expect(run.final.enemy.hp).toBe(0);

      // Opening solo wing rings 3 on tick 5, then synced wings ring 6 on ticks 8, 11, 14!
      expect(run.playerResonatorProduces).toEqual([
        { tick: 5, x: 3, y: 1, value: 3 },
        { tick: 8, x: 3, y: 1, value: 6 },
        { tick: 11, x: 3, y: 1, value: 6 },
        { tick: 14, x: 3, y: 1, value: 6 },
      ]);
      // Opening solo 3 bounces off ⛨ 4 on tick 6, then synced 3 + 6 = 9 cracks ⛨ 4 for 5 on ticks 9, 12, 15 (15 HP total).
      expect(groupByTick(run.playerHits)).toEqual([
        { tick: 6, shots: 1, raw: 3, blocked: 3, hpLoss: 0 },
        { tick: 9, shots: 2, raw: 9, blocked: 4, hpLoss: 5 },
        { tick: 12, shots: 2, raw: 9, blocked: 4, hpLoss: 5 },
        { tick: 15, shots: 2, raw: 9, blocked: 4, hpLoss: 5 },
      ]);
      // Right-wing Aegis Clamp halves every 6-chime starting on tick 6!
      for (const t of [6, 9, 12, 15]) {
        expect(run.playerShieldsByTick.get(t)).toBe(3);
      }

      // Tolerates 1-turn hesitation cleanly.
      const delayed = play(WIN1_HINT3_SWORD_CORE, { startTurn: 2 });
      expect(delayed.final.outcome).toBe("victory");
      expect(delayed.playerClashes).toBe(0);
    });

    it("Win 2 (Front-Row Shield Core — Fortress Line): Clamp on center 6 gives 100% chime immunity from tick 9, wins tick 30 (12/15 HP)", () => {
      expect(WIN2_SHIELD_CORE.flat().map((p) => p.defId).sort()).toEqual([...SYMPATHY.playerTrayDefIds].sort());

      const run = play(WIN2_SHIELD_CORE);
      expect(run.playerClashes).toBe(0);
      expect(run.rivalClashes).toBe(0);
      expect(run.final.outcome).toBe("victory");
      expect(run.ticks).toBe(30);
      expect(run.final.player.hp).toBe(12);
      expect(run.final.enemy.hp).toBe(0);

      // Center Clamp raises ⛨ 3 on tick 6 (taking 3), then ⛨ 6 on 9, 12, 15, 18, 21, 24, 27, 30 (0 HP lost!).
      expect(run.playerShieldsByTick.get(6)).toBe(3);
      for (const t of [9, 12, 15, 18, 21, 24, 27, 30]) {
        expect(run.playerShieldsByTick.get(t)).toBe(6);
      }
    });

    it("Win 3 (Mid-Row Staggered Counter): Resonator at (3,2) + 1-pipe Clamp delay wins tick 14 (Sword Core, 6/15 HP) & tick 29 (Shield Core, 12/15 HP)", () => {
      const sword = play(WIN3A_MIDROW_SWORD);
      expect(sword.playerClashes).toBe(0);
      expect(sword.final.outcome).toBe("victory");
      expect(sword.ticks).toBe(14);
      expect(sword.final.player.hp).toBe(6);

      const shield = play(WIN3B_MIDROW_SHIELD);
      expect(shield.playerClashes).toBe(0);
      expect(shield.final.outcome).toBe("victory");
      expect(shield.ticks).toBe(29);
      expect(shield.final.player.hp).toBe(12);
    });

    it("Win 4 (Recovery): starting with naive centered Resonator (2,1) and shifting to (3,1) on Turns 2–4 still wins cleanly", () => {
      const recovered = play(
        [
          [Resonator(2, 1)],
          [],
          [Pipe(4, 2, N), Pipe(0, 3, N), Elbow(0, 2, N)],
          [Pipe(1, 2, E), Elbow(2, 2, E, true), Clamp(4, 0, N)],
          [Cannon(2, 0, N), Cannon(3, 0, N)],
        ],
        {
          actions: {
            2: (s) => moveAt(s, 2, 1, 3, 1, N),
          },
        },
      );
      expect(recovered.final.outcome).toBe("victory");
      expect(recovered.playerClashes).toBe(0);
    });
  });

  describe("3. Strict single-card deletions (every non-pipe Bin card is mandatory)", () => {
    it("deleting resonator, aegis_clamp, or either rail_cannon from Hint 3 loses cleanly", () => {
      for (const card of ["resonator", "aegis_clamp", "rail_cannon"] as const) {
        const ablated = play(dropOneCard(WIN1_HINT3_SWORD_CORE, card));
        expect(ablated.final.outcome, `Deleting ${card} from Sword Core must lose`).toBe("defeat");
        expect(ablated.final.enemy.hp).toBeGreaterThan(0);
      }

      // Deleting the other rail_cannon (dropping center cannon instead of left cannon) also loses!
      const noCenterCannon = WIN1_HINT3_SWORD_CORE.map((t) =>
        t.filter((p) => !(p.defId === "rail_cannon" && p.x === 3 && p.y === 0)),
      );
      expect(play(noCenterCannon).final.outcome).toBe("defeat");

      // Also check Shield Core single-card deletions (deleting resonator or aegis_clamp loses; deleting rail_cannon deals 0 dmg and cannot win)!
      expect(play(dropOneCard(WIN2_SHIELD_CORE, "resonator")).final.outcome).toBe("defeat");
      expect(play(dropOneCard(WIN2_SHIELD_CORE, "aegis_clamp")).final.outcome).toBe("defeat");
      const shieldOneCannon = play(dropOneCard(WIN2_SHIELD_CORE, "rail_cannon"));
      expect(shieldOneCannon.final.outcome).not.toBe("victory");
      expect(shieldOneCannon.final.enemy.hp).toBe(15);
    });

    it("no-Resonator direct synced 2-Cannon and Cannon+Clamp builds lose cleanly", () => {
      const directTwoCannons = play([
        [Cannon(0, 3, N), Cannon(4, 2, N)],
      ]);
      expect(directTwoCannons.final.outcome).toBe("defeat");
      expect(directTwoCannons.ticks).toBe(12);

      const directCannonAndClamp = play([
        [Cannon(0, 3, N), Pipe(4, 2, N)],
        [Clamp(4, 1, N)],
      ]);
      expect(directCannonAndClamp.final.outcome).toBe("defeat");
      expect(directCannonAndClamp.final.enemy.hp).toBe(15);
    });
  });

  describe("4. Losing lines & mandatory D18 Bin-dump tests", () => {
    it("passive play loses cleanly on tick 12 with Bellringer untouched", () => {
      const run = play([]);
      expect(run.final.outcome).toBe("defeat");
      expect(run.ticks).toBe(12);
      expect(run.final.player.hp).toBe(0);
      expect(run.final.enemy.hp).toBe(15);
    });

    it("single-wing Resonator (left-only or right-only) and mis-timed Mid-Row Clamp lose cleanly", () => {
      const leftOnly = play([
        [Resonator(3, 1)],
        [Pipe(0, 3, N), Elbow(0, 2, N), Pipe(1, 2, E), Elbow(2, 2, E, true)],
        [Cannon(2, 0, N), Cannon(3, 0, N)],
      ]);
      expect(leftOnly.final.outcome).toBe("defeat");

      const rightOnly = play([
        [Resonator(3, 1)],
        [Pipe(4, 2, N), Clamp(4, 0, N)],
        [Cannon(3, 0, N)],
      ]);
      expect(rightOnly.final.outcome).toBe("defeat");

      // Mid-row Resonator (3,2) without delaying the Clamp 1 tile fires shield on tick 5/8/11 — misses chime on 6/9/12!
      const mistimedClamp = play([
        [Resonator(3, 2)],
        [Clamp(4, 1, N), Elbow(0, 3, N), Pipe(1, 3, E)],
        [Elbow(2, 3, E, true), Cannon(3, 1, N)],
        [Cannon(2, 1, N)],
      ]);
      expect(mistimedClamp.final.outcome).toBe("defeat");
      expect(mistimedClamp.ticks).toBe(12);
    });

    it("mandatory D18 Bin-dump test: plausibly placing ALL 9 Bin cards without sync or chime-beat discipline loses cleanly", () => {
      const sortedBin = [...SYMPATHY.playerTrayDefIds].sort();
      const assertUsesAllBinCards = (plan: Placement[][]) => {
        expect(plan.flat().map((p) => p.defId).sort()).toEqual(sortedBin);
      };

      // Dump A: naive centered Resonator at (2,1) (wings (1,1) & (3,1) — Left d=4 vs Right d=3, UNSYNCED!)
      // using all 9 Bin cards cleanly.
      const dumpCenteredSword: Placement[][] = [
        [Resonator(2, 1)],
        [Pipe(0, 3, N), Elbow(0, 2, N), Elbow(1, 2, E, true), Pipe(4, 2, N)],
        [Pipe(3, 2, N), Clamp(3, 0, N)],
        [Cannon(1, 0, N), Cannon(2, 0, N)],
      ];
      // Wait: (4,3)→(4,2) needs elbows to reach (3,1); let's wire both lanes cleanly using all 5 pipes!
      const dumpA: Placement[][] = [
        [Resonator(2, 1)],
        [Elbow(0, 3, N), Pipe(1, 3, E), Pipe(1, 2, N), Pipe(4, 2, N)],
        [Elbow(3, 2, W), Clamp(3, 0, N)],
        [Cannon(1, 0, N), Cannon(2, 0, N)],
      ];
      // Check: Left (0,4)→(0,3)[S→E]→(1,3)[W→E] (spills east) — let's make Dump A 100% wired with zero silly disconnects!
      // Left (0,4)→(0,3)[PIPE]→(0,2)[ELB S→E]→(1,2)[ELB W→N]→(1,1) [d=4, uses 1 Pipe + 2 Elbows];
      // Right (4,3)→(4,2)[PIPE]→(4,1)[PIPE]→Cannon(4,0), plus Clamp(3,0) & Cannon(2,0) & Cannon(1,0) — wait only 2 Cannons!
      // Better: Left (0,4)→(0,3)[PIPE]→(0,2)[ELB S→E]→(1,2)[ELB W→N]→wing (1,1) [d=4, 1 Pipe + 2 Elbows];
      // Right (4,3)→(4,2)[PIPE]→(4,1)[PIPE]→Clamp(4,0) [d=3, 2 Pipes, misses chime on 7/10/13],
      // Cannons on (1,0) & (2,0) — ALL 9 cards wired end-to-end with zero dead pipes!
      void dumpCenteredSword;
      void dumpA;
      const dumpA_wired: Placement[][] = [
        [Resonator(2, 1)],
        [Pipe(0, 3, N), Elbow(0, 2, N), Elbow(1, 2, E, true), Pipe(4, 2, N)],
        [Pipe(4, 1, N), Clamp(4, 0, N)],
        [Cannon(1, 0, N), Cannon(2, 0, N)],
      ];
      assertUsesAllBinCards(dumpA_wired);
      const runA = play(dumpA_wired);
      expect(runA.final.outcome).toBe("defeat");
      expect(runA.final.player.hp).toBe(0);

      // Dump B: centered Resonator (2,1) with BOTH wings fed via elbows (Left (0,4)→(0,3)→(1,3)→(1,2)→(1,1)? Needs 2 elbows;
      // use Resonator (3,2) with ALL 9 cards wired — Clamp directly on (4,1) [mis-timed on 5/8/11!], extra pipes feeding Cannons on row 0):
      const dumpB_mistimedAll9: Placement[][] = [
        [Resonator(3, 2)],
        [Elbow(0, 3, N), Pipe(1, 3, E), Elbow(2, 3, E, true), Pipe(2, 1, N)],
        [Pipe(3, 1, N), Clamp(4, 1, N)],
        [Cannon(2, 0, N), Cannon(3, 0, N)],
      ];
      assertUsesAllBinCards(dumpB_mistimedAll9);
      const runB = play(dumpB_mistimedAll9);
      expect(runB.final.outcome).toBe("defeat");
      expect(runB.final.player.hp).toBe(0);

      // Dump C: Resonator at (1,1) (wings (0,1) & (2,1) — Left d=3 straight up, Right (4,3)→(4,2)→(3,2)→(2,2)→(2,1) d=4, UNSYNCED!),
      // ALL 9 cards wired cleanly!
      const dumpC_leftShiftUnsynced: Placement[][] = [
        [Resonator(1, 1)],
        [Pipe(0, 3, N), Pipe(0, 2, N), Elbow(4, 2, N, true), Pipe(3, 2, W)],
        [Elbow(2, 2, W), Clamp(2, 0, N)],
        [Cannon(0, 0, N), Cannon(1, 0, N)],
      ];
      assertUsesAllBinCards(dumpC_leftShiftUnsynced);
      const runC = play(dumpC_leftShiftUnsynced);
      expect(runC.final.outcome).toBe("defeat");
      expect(runC.final.player.hp).toBe(0);
    });
  });

  // Keep removeAt helper referenced for any future live-edit extensions
  void FRONT_RES_LANES;
  void removeAt;
});
