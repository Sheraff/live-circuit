import { describe, expect, it } from "vitest";
import { placePiece, rotatePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { ARC4_L01_COLD_FRONT } from "./l01_cold_front";

/** Generous horizon: every line here decides well before tick 25. */
const HORIZON = 30;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W
const N: Dir = 0;
const E: Dir = 1;
const S: Dir = 2;

const LEFT_CORE = { x: 1, y: 2 };
const RIGHT_CORE = { x: 3, y: 2 };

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

const Armor = (x: number, y: number) => at("armor_block", x, y, N);
const Booster = (x: number, y: number, heading: Rotation = N) => at("booster_coil", x, y, heading);
const Cannon = (x: number, y: number, heading: Rotation = N) => at("rail_cannon", x, y, heading);
const Clamp = (x: number, y: number, heading: Rotation = N) => at("aegis_clamp", x, y, heading);
const Pipe = (x: number, y: number, heading: Rotation = N) => at("straight_pipe", x, y, heading);
/** Elbow Pipe: default `rot=0` connects S↔E; `rot=2` connects N↔W (bidirectional conduit). */
const Elbow = (x: number, y: number, rot: Rotation = S, flip = false) => at("elbow_pipe", x, y, rot, flip);

type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;
type SiphonTapEvent = Extract<TickEvent, { type: "siphon_tap" }>;
type SiphonMissEvent = Extract<TickEvent, { type: "siphon_miss" }>;

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  slowHits: Array<{
    tick: number;
    targetX: number;
    targetY: number;
    duration: number;
    stoppedByArmor: boolean;
    piercedThrough: boolean;
  }>;
  siphonTaps: Array<{
    tick: number;
    column: number;
    targetX: number;
    targetY: number;
    value: number;
  }>;
  siphonMisses: Array<{
    tick: number;
    column: number;
    stoppedByArmor: boolean;
    stopX?: number;
    stopY?: number;
  }>;
  playerClashes: Array<{ tick: number; x: number; y: number }>;
  playerSpills: Array<{ tick: number; fromX: number; fromY: number; value: number }>;
  rivalClashes: Array<{ tick: number; x: number; y: number }>;
  rivalSpills: Array<{ tick: number; fromX: number; fromY: number; value: number }>;
  leftCoreFrozenTicks: number[];
}

function freshState(enc: EncounterDefinition = ARC4_L01_COLD_FRONT): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function play(
  build: Placement[] | Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = ARC4_L01_COLD_FRONT,
): RunLog {
  let state = freshState(enc);
  const byTurn = Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];
  const log: RunLog = {
    final: state,
    ticks: 0,
    playerHits: [],
    rivalHits: [],
    slowHits: [],
    siphonTaps: [],
    siphonMisses: [],
    playerClashes: [],
    playerSpills: [],
    rivalClashes: [],
    rivalSpills: [],
    leftCoreFrozenTicks: [],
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
        } else i++;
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
      if (e.type === "slow_hit" && e.sourceSide === "enemy" && e.targetSide === "player") {
        const sh = e as SlowHitEvent;
        log.slowHits.push({
          tick,
          targetX: sh.targetX,
          targetY: sh.targetY,
          duration: sh.duration,
          stoppedByArmor: Boolean(sh.stoppedByArmor),
          piercedThrough: Boolean(sh.piercedThrough),
        });
      }
      if (e.type === "siphon_tap" && e.sourceSide === "enemy" && e.targetSide === "player") {
        const st = e as SiphonTapEvent;
        log.siphonTaps.push({
          tick,
          column: st.column,
          targetX: st.targetX,
          targetY: st.targetY,
          value: st.value,
        });
      }
      if (e.type === "siphon_miss" && e.sourceSide === "enemy" && e.targetSide === "player") {
        const sm = e as SiphonMissEvent;
        log.siphonMisses.push({
          tick,
          column: sm.column,
          stoppedByArmor: Boolean(sm.stoppedByArmor),
          ...(sm.stopX !== undefined ? { stopX: sm.stopX, stopY: sm.stopY } : {}),
        });
      }
      if (e.type === "orb_clash") {
        (e.side === "player" ? log.playerClashes : log.rivalClashes).push({ tick, x: e.x, y: e.y });
      }
      if (e.type === "orb_spill") {
        (e.side === "player" ? log.playerSpills : log.rivalSpills).push({
          tick,
          fromX: e.fromX,
          fromY: e.fromY,
          value: e.value,
        });
      }
    }
    state = r.nextState;
    const leftCore = state.player.board.pieces.find((p) => p.instanceId === "a4l01-core-left");
    if (leftCore && leftCore.cellStates[0].frozenTurns > 0) {
      log.leftCoreFrozenTicks.push(tick);
    }
  }

  log.final = state;
  return log;
}

/** Hint-3 intended 5-piece machine: Armor (1,1) + Left Core → Elbow → Booster → Cannon + Right Core → Clamp. */
const HINT3_BUILD: Placement[] = [
  Armor(1, 1),
  Clamp(3, 1, N),
  Elbow(2, 2, S), // ports N & W (connects West from Left Core → North into Booster)
  Booster(2, 1, N),
  Cannon(2, 0, N),
];

function expectCleanRival(r: RunLog) {
  expect(r.rivalClashes).toEqual([]);
  expect(r.rivalSpills).toEqual([]);
}

/**
 * Enumerates every legal connected single-lane build starting from a locked core `(sx, sy)` facing
 * `startDir`, given an inventory of available cards, and returns all valid lane Placement[] lists
 * (including the empty lane `[]`).
 */
function enumerateLanes(
  sx: number,
  sy: number,
  startDir: Dir,
  inv: Record<string, number>,
  blocked: Set<string>,
): Array<{ pieces: Placement[]; used: Set<string>; remaining: Record<string, number> }> {
  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];
  const out: Array<{ pieces: Placement[]; used: Set<string>; remaining: Record<string, number> }> = [
    { pieces: [], used: new Set<string>(), remaining: { ...inv } },
  ];

  const free = (x: number, y: number, used: Set<string>) =>
    x >= 0 &&
    y >= 0 &&
    x < ARC4_L01_COLD_FRONT.boardWidth &&
    y < ARC4_L01_COLD_FRONT.boardHeight &&
    !blocked.has(`${x},${y}`) &&
    !used.has(`${x},${y}`);

  const rec = (
    x: number,
    y: number,
    heading: Dir,
    pieces: Placement[],
    used: Set<string>,
    rem: Record<string, number>,
  ) => {
    const nx = x + DX[heading];
    const ny = y + DY[heading];
    if (!free(nx, ny, used)) return;
    const key = `${nx},${ny}`;

    for (const sinkId of ["rail_cannon", "aegis_clamp"] as const) {
      if ((rem[sinkId] ?? 0) > 0) {
        const nextUsed = new Set(used);
        nextUsed.add(key);
        const nextRem = { ...rem, [sinkId]: rem[sinkId] - 1 };
        out.push({ pieces: [...pieces, at(sinkId, nx, ny, heading)], used: nextUsed, remaining: nextRem });
      }
    }

    for (const midId of ["booster_coil", "straight_pipe"] as const) {
      if ((rem[midId] ?? 0) > 0) {
        const nextUsed = new Set(used);
        nextUsed.add(key);
        const nextRem = { ...rem, [midId]: rem[midId] - 1 };
        rec(nx, ny, heading, [...pieces, at(midId, nx, ny, heading)], nextUsed, nextRem);
      }
    }

    if ((rem.elbow_pipe ?? 0) > 0) {
      const nextUsed = new Set(used);
      nextUsed.add(key);
      const nextRem = { ...rem, elbow_pipe: rem.elbow_pipe - 1 };
      for (const [nd, flip] of [
        [((heading + 1) % 4) as Dir, false],
        [((heading + 3) % 4) as Dir, true],
      ] as const) {
        rec(nx, ny, nd, [...pieces, at("elbow_pipe", nx, ny, heading, flip)], nextUsed, nextRem);
      }
    }
  };

  rec(sx, sy, startDir, [], new Set<string>(), inv);
  return out;
}

describe("Arc 4 · L1 Cold Front (Rev. 3 — Veteran Bar)", () => {
  describe("metadata, honest twins, rival hygiene & landmark hints", () => {
    it("is tagged as Arc 4 · Level 1 intro on a 5×4 board with unique instanceIds", () => {
      expect(ARC4_L01_COLD_FRONT.id).toBe("arc4-01-cold-front");
      expect(ARC4_L01_COLD_FRONT.name).toBe("Cold Front");
      expect(ARC4_L01_COLD_FRONT.subtitle).toBe("Guard what matters");
      expect(ARC4_L01_COLD_FRONT.difficulty).toBe(1);
      expect(ARC4_L01_COLD_FRONT.arcId).toBe("arc-4");
      expect(ARC4_L01_COLD_FRONT.levelIndex).toBe(1);
      expect(ARC4_L01_COLD_FRONT.levelKind).toBe("intro");
      expect([ARC4_L01_COLD_FRONT.boardWidth, ARC4_L01_COLD_FRONT.boardHeight]).toEqual([5, 4]);
      expect(ARC4_L01_COLD_FRONT.playerBlockedCells ?? []).toEqual([]);
      expect(ARC4_L01_COLD_FRONT.scriptedEvents).toEqual([]);
      expect([ARC4_L01_COLD_FRONT.playerMaxHp, ARC4_L01_COLD_FRONT.enemyMaxHp, ARC4_L01_COLD_FRONT.playerMaxMana]).toEqual([
        24, 14, 5,
      ]);

      const allIds = [
        ...ARC4_L01_COLD_FRONT.playerStarterPieces.map((p) => p.instanceId),
        ...ARC4_L01_COLD_FRONT.enemyInitialPieces.map((p) => p.instanceId),
      ];
      expect(new Set(allIds).size).toBe(allIds.length);
    });

    it("starts with two locked Pulse Cores in the two threatened columns and a lean 6-card Bin with ONLY ONE Armor Block", () => {
      const s = freshState();
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({
          instanceId: "a4l01-core-left",
          defId: "pulse_core",
          x: LEFT_CORE.x,
          y: LEFT_CORE.y,
          rotation: E,
          locked: true,
        }),
        expect.objectContaining({
          instanceId: "a4l01-core-right",
          defId: "pulse_core",
          x: RIGHT_CORE.x,
          y: RIGHT_CORE.y,
          rotation: N,
          locked: true,
        }),
      ]);
      // Neither locked core can be rotated out of its pose.
      expect(rotatePiece(s, PIECE_DEFS, "a4l01-core-left", 1).ok).toBe(false);
      expect(rotatePiece(s, PIECE_DEFS, "a4l01-core-right", 1).ok).toBe(false);

      const tray = s.tray.map((t) => t.defId);
      expect(tray.filter((id) => id === "armor_block")).toHaveLength(1);
      expect([...tray].sort()).toEqual([
        "aegis_clamp",
        "armor_block",
        "booster_coil",
        "elbow_pipe",
        "rail_cannon",
        "straight_pipe",
      ]);
      expect(tray.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0)).toBe(9);
    });

    it("builds Frostline from 100% honest rivalTwin hardware with BOTH enemy_cryo and enemy_siphon (zero spoilers)", () => {
      const twinValues = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const enemyToPlayer = Object.fromEntries(
        Object.entries(PLAYER_TO_ENEMY_TWIN).map(([playerId, enemyId]) => [enemyId, playerId]),
      );
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = ARC4_L01_COLD_FRONT.enemyInitialPieces.map((p) => p.defId);

      // Must include BOTH honest enemy_cryo (debut) AND enemy_siphon (L3 tease +2).
      expect(used).toContain("enemy_cryo");
      expect(used).toContain("enemy_siphon");
      for (const banned of [
        "enemy_boost_cryo",
        "enemy_core_doubler",
        "enemy_slow_emitter",
        "enemy_spacer",
        "enemy_reflector",
        "enemy_retaliation_core",
        "enemy_overflow_core",
        "enemy_hijack_cannon",
        "enemy_lightning_rod",
      ]) {
        expect(used, banned).not.toContain(banned);
      }

      for (const defId of new Set(used)) {
        expect(rivalIds.has(defId), `${defId} in ENEMY_PIECES`).toBe(true);
        expect(twinValues.has(defId), `${defId} in PLAYER_TO_ENEMY_TWIN values`).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twin = PIECE_DEFS[enemyToPlayer[defId]];
        expect(twin, `${defId} maps back to player twin`).toBeDefined();
        expect(def.name).toBe(twin.name);
        expect(def.shortLabel).toBe(twin.shortLabel);
        expect(def.cells.map((c) => ({ dx: c.dx, dy: c.dy, kind: c.kind, ports: c.ports }))).toEqual(
          twin.cells.map((c) => {
            const r = rotateCellDef(c, 2);
            return { dx: r.dx, dy: r.dy, kind: r.kind, ports: r.ports };
          }),
        );
      }
    });

    it("has 3 plain landmark-based hints with ZERO (x, y) coordinates, compass words, or Time Spine references", () => {
      const hints = ARC4_L01_COLD_FRONT.hints ?? [];
      expect(hints).toHaveLength(3);
      for (const text of [...hints, ARC4_L01_COLD_FRONT.description]) {
        expect(text.length).toBeGreaterThan(60);
        expect(text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(text).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(text).not.toMatch(/\b[NSEW]\b/);
        expect(text).not.toMatch(/time\s*spine|timeline|forecast/i);
      }
    });
  });

  describe("Frostline's machine & passive loss", () => {
    const passive = play([]);

    it("fires Cryo down col 1 (even ticks), Siphon down col 3 (odd ticks), and 6 dmg/odd tick with ZERO rival clashes/spills", () => {
      expectCleanRival(passive);
      expect(passive.slowHits).toEqual(
        [2, 4, 6, 8].map((tick) => ({
          tick,
          targetX: LEFT_CORE.x,
          targetY: LEFT_CORE.y,
          duration: 1,
          stoppedByArmor: false,
          piercedThrough: true,
        })),
      );
      expect(passive.leftCoreFrozenTicks).toEqual([2, 4, 6, 8]);
      expect(passive.siphonTaps).toEqual([]);
      expect(passive.siphonMisses).toEqual(
        [3, 5, 7, 9].map((tick) => ({ tick, column: 3, stoppedByArmor: false })),
      );
      // Two flank cannons fire 4 + 2 = 6 damage on odd ticks 3, 5, 7, 9 (total 24 ≥ 22 HP).
      const dmgByTick = new Map<number, number>();
      for (const h of passive.rivalHits) {
        dmgByTick.set(h.tick, (dmgByTick.get(h.tick) ?? 0) + h.raw);
      }
      expect([...dmgByTick.entries()]).toEqual([
        [3, 6],
        [5, 6],
        [7, 6],
        [9, 6],
      ]);
    });

    it("passive play loses cleanly on tick 9 with Frostline untouched at 14/14 HP", () => {
      expect(passive.final.outcome).toBe("defeat");
      expect(passive.ticks).toBe(9);
      expect(passive.final.player.hp).toBe(0);
      expect(passive.final.enemy.hp).toBe(14);
      expect(passive.playerHits).toEqual([]);
      expect(passive.playerClashes).toEqual([]);
    });
  });

  describe("Veteran check: naive losses, Siphon theft, column swaps & skipping jobs", () => {
    it("SIPHON TRAP (naive straight-ahead boost): leaving Booster Coil unarmored in col 3 visibly gets ROBBED (siphon_tap value 4) and shot back at the player → Defeat", () => {
      // Tempting "zero-elbow" build: Armor + Clamp on Left Core, Booster → Cannon straight ahead of Right Core.
      const r = play([Armor(1, 1), Clamp(2, 2, E), Booster(3, 1, N), Cannon(3, 0, N)]);
      expectCleanRival(r);
      // Frostline's Siphon steals EVERY boosted 4-orb right off (3,1)!
      expect(r.siphonTaps.length).toBeGreaterThanOrEqual(3);
      for (const tap of r.siphonTaps) {
        expect(tap).toMatchObject({ column: 3, targetX: 3, targetY: 1, value: 4 });
      }
      // Frostline's side-wired return cannon fires the stolen 4-orbs back on even ticks (4, 6, 8)!
      const evenRivalHits = r.rivalHits.filter((h) => h.tick % 2 === 0);
      expect(evenRivalHits.length).toBeGreaterThanOrEqual(2);
      expect(evenRivalHits.every((h) => h.raw === 4)).toBe(true);
      // Player's Cannon at (3,0) never receives a single orb!
      expect(r.playerHits).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBe(14);
    });

    it("WRONG THREATENED COLUMN (armoring Siphon col 3 instead of Cryo col 1 — boosted lane routed West through Cryo col): blocks Siphon, but unarmored Cryo freezes both lanes → Defeat", () => {
      // Routing Right Core West behind Armor (3,0): Elbow (3,1) turns W → Booster (2,1) → Cannon (1,1, in Cryo col!).
      const r = play([Armor(3, 0), Elbow(3, 1, N, true), Booster(2, 1, E), Cannon(1, 1, 3), Clamp(2, 2, E)]);
      expectCleanRival(r);
      expect(r.siphonMisses.some((m) => m.column === 3 && m.stoppedByArmor && m.stopX === 3 && m.stopY === 0)).toBe(true);
      expect(r.leftCoreFrozenTicks.length).toBeGreaterThanOrEqual(4);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.player.hp).toBe(0);
    });

    it("WRONG THREATENED COLUMN (exhaustive): NO legal connected build with Armor in Siphon col 3 can win", () => {
      const fullInv: Record<string, number> = {
        booster_coil: 1,
        rail_cannon: 1,
        aegis_clamp: 1,
        elbow_pipe: 1,
        straight_pipe: 1,
      };
      let tested = 0;
      for (const armorY of [0, 1] as const) {
        const armor = Armor(3, armorY);
        const baseBlocked = new Set([`${LEFT_CORE.x},${LEFT_CORE.y}`, `${RIGHT_CORE.x},${RIGHT_CORE.y}`, `3,${armorY}`]);
        const leftLanes = enumerateLanes(LEFT_CORE.x, LEFT_CORE.y, E, fullInv, baseBlocked);
        for (const left of leftLanes) {
          const blockedForRight = new Set([...baseBlocked, ...left.used]);
          const rightLanes = enumerateLanes(RIGHT_CORE.x, RIGHT_CORE.y, N, left.remaining, blockedForRight);
          for (const right of rightLanes) {
            tested++;
            const res = play([armor, ...left.pieces, ...right.pieces]);
            expect(
              res.final.outcome,
              `Unexpected win with Armor at (3,${armorY}): ${JSON.stringify([...left.pieces, ...right.pieces])}`,
            ).not.toBe("victory");
          }
        }
      }
      expect(tested).toBeGreaterThan(20);
    });

    it("placing Armor BEHIND Left Core at (1, 3) loses: Cryo freezes Left Core first before stopping at Armor", () => {
      const r = play([Armor(1, 3), Clamp(3, 1, N), Elbow(2, 2, S), Booster(2, 1, N), Cannon(2, 0, N)]);
      expectCleanRival(r);
      expect(r.slowHits.some((h) => h.targetX === 1 && h.targetY === 2 && !h.stoppedByArmor)).toBe(true);
      expect(r.slowHits.some((h) => h.targetX === 1 && h.targetY === 3 && h.stoppedByArmor)).toBe(true);
      expect(r.leftCoreFrozenTicks.length).toBeGreaterThanOrEqual(5);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.player.hp).toBe(0);
    });

    it.each([
      ["one column left (0, 1)", 0, 1],
      ["one column left at front edge (0, 0)", 0, 0],
      ["safe middle column behind elbow (2, 3)", 2, 3],
      ["Siphon column front edge (3, 0)", 3, 0],
      ["far right column (4, 1)", 4, 1],
    ] as const)("COLUMN SWAP: moving Hint 3's Armor Block to %s misses Cryo and loses cleanly", (_label, ax, ay) => {
      const r = play([Armor(ax, ay), Clamp(3, 1, N), Elbow(2, 2, S), Booster(2, 1, N), Cannon(2, 0, N)]);
      expectCleanRival(r);
      expect(r.slowHits.some((h) => h.stoppedByArmor)).toBe(false);
      expect(r.leftCoreFrozenTicks.length).toBeGreaterThanOrEqual(5);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.player.hp).toBe(0);
    });

    it("placing a plain Straight Pipe in front of Left Core fails: piercing Cryo freezes BOTH the pipe and the core", () => {
      const r = play([Pipe(1, 1, N), Clamp(3, 1, N), Elbow(2, 2, S), Booster(2, 1, N), Cannon(2, 0, N)]);
      expectCleanRival(r);
      expect(r.slowHits.some((h) => h.stoppedByArmor)).toBe(false);
      expect(r.slowHits.some((h) => h.targetX === 1 && h.targetY === 1)).toBe(true);
      expect(r.slowHits.some((h) => h.targetX === 1 && h.targetY === 2)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
    });

    it("skipping Defense (no Aegis Clamp) loses on tick 9 before boosted Cannon can finish Frostline", () => {
      const r = play([Armor(1, 1), Elbow(2, 2, S), Booster(2, 1, N), Cannon(2, 0, N)]);
      expectCleanRival(r);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(9);
      expect(r.final.enemy.hp).toBe(2);
    });

    it("skipping Offense (no Rail Cannon) loses cleanly with Frostline untouched", () => {
      const r = play([Armor(1, 1), Elbow(2, 2, S), Booster(2, 1, N), Clamp(2, 0, N)]);
      expectCleanRival(r);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.enemy.hp).toBe(14);
    });

    it("skipping Booster Coil (unboosted Cannon + Clamp) loses the HP race cleanly", () => {
      const r = play([Armor(1, 1), Cannon(2, 2, E), Clamp(3, 1, N)]);
      expectCleanRival(r);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.player.hp).toBe(0);
      expect(r.final.enemy.hp).toBeGreaterThan(0);
    });
  });

  describe("Dump test: plausibly placing all 6 Bin cards into sloppy layouts loses", () => {
    it("Dump A (stretching the Shield lane with Straight Pipe in col 3): Siphon steals every 2-orb off the pipe → Defeat", () => {
      const r = play([
        Armor(1, 1),
        Pipe(3, 1, N),
        Clamp(3, 0, N),
        Elbow(2, 2, S),
        Booster(2, 1, N),
        Cannon(2, 0, N),
      ]);
      expectCleanRival(r);
      expect(r.siphonTaps.length).toBeGreaterThanOrEqual(2);
      expect(r.siphonTaps[0]).toMatchObject({ column: 3, targetX: 3, targetY: 1, value: 2 });
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.player.hp).toBe(0);
    });

    it("Dump B (straight-ahead Siphon boost + extra pipes connected on Left Core): Siphon robs every 4-orb → Defeat", () => {
      const r = play([
        Armor(1, 1),
        Elbow(2, 2, S),
        Pipe(2, 1, N),
        Clamp(2, 0, N),
        Booster(3, 1, N),
        Cannon(3, 0, N),
      ]);
      expectCleanRival(r);
      expect(r.siphonTaps.length).toBeGreaterThanOrEqual(2);
      expect(r.siphonTaps[0]).toMatchObject({ column: 3, targetX: 3, targetY: 1, value: 4 });
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.player.hp).toBe(0);
    });

    it("Dump C (armoring col 3 + routing all 6 cards out of col 3 and Left Core): unarmored Cryo kills you → Defeat", () => {
      const r = play([
        Armor(3, 0),
        Elbow(3, 1, N),
        Booster(4, 1, E),
        Cannon(4, 0, N),
        Pipe(2, 2, E),
        Clamp(2, 1, N),
      ]);
      expectCleanRival(r);
      expect(r.final.outcome).toBe("defeat");
      expect(r.final.player.hp).toBe(0);
    });
  });

  describe("Literal Hint-3 win, alternative wins, mid-run recovery & strict single-card deletion", () => {
    it("INTENDED WIN (Literal Hint 3 turn-by-turn): wins on tick 11 with 4/24 HP, 0 clashes, stoppedByArmor Cryo & clean Siphon misses", () => {
      let s = freshState();

      // Turn 1 (5 mana): Armor Block at (1,1) [1], Aegis Clamp at (3,1) [2], Elbow Pipe at (2,2) rotated via rotatePiece [1] → 1 mana left.
      const placeAndVerify = (defId: string, x: number, y: number, rot: Rotation = N) => {
        const item = s.tray.find((t) => t.defId === defId);
        expect(item, `${defId} in Bin`).toBeDefined();
        const res = placePiece(s, PIECE_DEFS, item!.trayId, x, y, rot, false);
        expect(res.ok, `place ${defId} at (${x},${y}): ${res.ok ? "" : res.reason}`).toBe(true);
        if (res.ok) s = res.state;
      };

      placeAndVerify("armor_block", 1, 1, N);
      placeAndVerify("aegis_clamp", 3, 1, N);
      placeAndVerify("elbow_pipe", 2, 2, N);
      const elbow = s.player.board.pieces.find((p) => p.defId === "elbow_pipe")!;
      // Rotate twice CW from default (S↔E) to (N↔W) so it catches Left Core's East port and turns North.
      const rot1 = rotatePiece(s, PIECE_DEFS, elbow.instanceId, 1);
      expect(rot1.ok).toBe(true);
      if (rot1.ok) s = rot1.state;
      const rot2 = rotatePiece(s, PIECE_DEFS, elbow.instanceId, 1);
      expect(rot2.ok).toBe(true);
      if (rot2.ok) s = rot2.state;
      expect(s.player.mana).toBe(1);

      const slowHits: SlowHitEvent[] = [];
      const siphonTaps: SiphonTapEvent[] = [];
      const siphonMisses: SiphonMissEvent[] = [];
      const playerHits: Hit[] = [];
      let playerClashes = 0;
      let playerSpills = 0;
      let rivalClashes = 0;
      let rivalSpills = 0;
      let ticks = 0;

      const advanceOne = () => {
        const res = stepTick(s, PIECE_DEFS, ARC4_L01_COLD_FRONT);
        ticks++;
        for (const e of res.events) {
          if (e.type === "slow_hit" && e.sourceSide === "enemy" && e.targetSide === "player") slowHits.push(e);
          if (e.type === "siphon_tap" && e.sourceSide === "enemy" && e.targetSide === "player") siphonTaps.push(e);
          if (e.type === "siphon_miss" && e.sourceSide === "enemy" && e.targetSide === "player") siphonMisses.push(e);
          if (e.type === "damage" && e.sourceSide === "player") {
            playerHits.push({ tick: ticks, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss });
          }
          if (e.type === "orb_clash") {
            if (e.side === "player") playerClashes++;
            else rivalClashes++;
          }
          if (e.type === "orb_spill") {
            if (e.side === "player") playerSpills++;
            else rivalSpills++;
          }
        }
        s = res.nextState;
        const leftCore = s.player.board.pieces.find((p) => p.instanceId === "a4l01-core-left")!;
        expect(leftCore.cellStates[0].frozenTurns, `Left Core frozen on tick ${ticks}`).toBe(0);
      };

      // Step Turn 1.
      advanceOne();

      // Turn 2 (5 mana): Booster Coil at (2,1) [2] + Rail Cannon at (2,0) [2] → 1 mana left.
      placeAndVerify("booster_coil", 2, 1, N);
      placeAndVerify("rail_cannon", 2, 0, N);
      expect(s.player.mana).toBe(1);

      while (s.outcome === "ongoing" && ticks < HORIZON) {
        advanceOne();
      }

      expect(s.outcome).toBe("victory");
      expect(ticks).toBeGreaterThanOrEqual(10);
      expect(ticks).toBeLessThanOrEqual(16);
      expect([ticks, s.player.hp, s.enemy.hp]).toEqual([11, 4, 0]);
      expect([playerClashes, playerSpills, rivalClashes, rivalSpills]).toEqual([0, 0, 0, 0]);
      expect(playerHits).toEqual([
        { tick: 5, raw: 4, blocked: 0, hpLoss: 4 },
        { tick: 7, raw: 4, blocked: 0, hpLoss: 4 },
        { tick: 9, raw: 4, blocked: 0, hpLoss: 4 },
        { tick: 11, raw: 4, blocked: 0, hpLoss: 2 },
      ]);

      // Every Cryo beam stops at the Armor Block with stoppedByArmor: true!
      expect(slowHits).toHaveLength(5); // ticks 2, 4, 6, 8, 10
      for (const sh of slowHits) {
        expect(sh).toMatchObject({ targetX: 1, targetY: 1, duration: 1, stoppedByArmor: true });
      }
      // Siphon steals ZERO orbs because Aegis Clamp spends Right Core's orbs in Step 4a before Step 6b!
      expect(siphonTaps).toEqual([]);
      expect(siphonMisses.length).toBeGreaterThanOrEqual(4); // ticks 3, 5, 7, 9
    });

    it("FRONT-EDGE ARMOR VARIANT: Armor at (1, 0) instead of (1, 1) also wins on tick 11 with 4/24 HP, 0 clashes", () => {
      const r = play([Armor(1, 0), Clamp(3, 1, N), Elbow(2, 2, S), Booster(2, 1, N), Cannon(2, 0, N)]);
      expectCleanRival(r);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([11, 4, 0]);
      expect(r.playerClashes).toEqual([]);
      expect(r.playerSpills).toEqual([]);
      expect(r.leftCoreFrozenTicks).toEqual([]);
      expect(r.slowHits).toHaveLength(5);
      for (const sh of r.slowHits) {
        expect(sh).toMatchObject({ targetX: 1, targetY: 0, stoppedByArmor: true });
      }
    });

    it("ALT WIN (Boosted Shield + Direct Cannon): Armor (1,1) + Left Core → Elbow → Booster → Clamp + Right Core → Cannon wins on tick 15 with 6/24 HP, 0 clashes", () => {
      const r = play([Armor(1, 1), Cannon(3, 1, N), Elbow(2, 2, S), Booster(2, 1, N), Clamp(2, 0, N)]);
      expectCleanRival(r);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBeGreaterThanOrEqual(10);
      expect(r.ticks).toBeLessThanOrEqual(16);
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([15, 6, 0]);
      expect(r.playerClashes).toEqual([]);
      expect(r.playerSpills).toEqual([]);
      expect(r.siphonTaps).toEqual([]);
      expect(r.slowHits.every((sh) => sh.targetX === 1 && sh.targetY === 1 && sh.stoppedByArmor)).toBe(true);
    });

    it("MID-RUN RECOVERY: forget Armor on Turns 1–2, watch tick 2 freeze Left Core, drop Armor on Turn 3 → Victory on tick 12 with 4/24 HP", () => {
      const r = play(
        [
          [Clamp(3, 1, N), Elbow(2, 2, S)],
          [Booster(2, 1, N), Cannon(2, 0, N)],
        ],
        {
          3: (s) => place(s, Armor(1, 1)),
        },
      );
      expectCleanRival(r);
      expect(r.leftCoreFrozenTicks).toEqual([2]);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([12, 4, 0]);
      expect(r.playerClashes).toEqual([]);
      expect(r.playerSpills).toEqual([]);
    });

    it.each(["armor_block", "booster_coil", "rail_cannon", "aegis_clamp"] as const)(
      "STRICT SINGLE-CARD DELETION: removing %s from Hint-3 rig loses AND NO legal connected build from the remaining Bin can win",
      (removedCard) => {
        // 1. Direct deletion from Hint-3 build loses.
        const reducedHint3 = HINT3_BUILD.filter((p) => p.defId !== removedCard);
        const direct = play(reducedHint3);
        expect(direct.final.outcome, `direct deletion of ${removedCard}`).toBe("defeat");

        // 2. Exhaustive search over every legal connected dual-lane + Armor placement without `removedCard`.
        const baseInv: Record<string, number> = {
          armor_block: 1,
          booster_coil: 1,
          rail_cannon: 1,
          aegis_clamp: 1,
          elbow_pipe: 1,
          straight_pipe: 1,
        };
        baseInv[removedCard] = 0;

        const lockedSet = new Set([`${LEFT_CORE.x},${LEFT_CORE.y}`, `${RIGHT_CORE.x},${RIGHT_CORE.y}`]);
        const leftLanes = enumerateLanes(LEFT_CORE.x, LEFT_CORE.y, E, baseInv, lockedSet);

        const armorCandidates: Array<Placement | null> = [null];
        if (baseInv.armor_block > 0) {
          // Only columns 1 (Cryo) and 3 (Siphon) can ever stop a rival beam; check front/mid cells of both.
          armorCandidates.push(Armor(1, 0), Armor(1, 1), Armor(3, 0), Armor(3, 1));
        }

        let tested = 0;
        for (const left of leftLanes) {
          const blockedForRight = new Set([...lockedSet, ...left.used]);
          const rightLanes = enumerateLanes(RIGHT_CORE.x, RIGHT_CORE.y, N, left.remaining, blockedForRight);
          for (const right of rightLanes) {
            const occupied = new Set([...blockedForRight, ...right.used]);
            for (const armor of armorCandidates) {
              if (armor && occupied.has(`${armor.x},${armor.y}`)) continue;
              const build = [...(armor ? [armor] : []), ...left.pieces, ...right.pieces];
              if (build.length === 0) continue;
              tested++;
              const res = play(build);
              expect(
                res.final.outcome,
                `Unexpected win without ${removedCard}: ${JSON.stringify(build)}`,
              ).not.toBe("victory");
            }
          }
        }
        expect(tested).toBeGreaterThan(0);
      },
    );
  });
});
