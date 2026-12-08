import { describe, expect, it } from "vitest";
import { movePiece, placePiece } from "../../../engine/actions";
import { DIRECTIONS, DIR_DELTA, rotateCellDef, rotateDir } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { HEAD_SWAP } from "./l04_head_swap";

const HORIZON = 30;
const CORE = { x: 2, y: 3 };

type SlideEvent = Extract<TickEvent, { type: "shuttle_slide" }>;

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

const rot = (dir: Direction) => DIRECTIONS.indexOf(dir) as Rotation;
const piece = (defId: string, x: number, y: number, dir: Direction, flipped = false): Placement => ({
  defId,
  x,
  y,
  rotation: rot(dir),
  flipped,
});
const alt = (x: number, y: number, dir: Direction, side: "R" | "L" = "R") => piece("alternator_gate", x, y, dir, side === "L");
const elbow = (x: number, y: number, dir: Direction, turn: "R" | "L") => piece("elbow_pipe", x, y, dir, turn === "L");
const pipe = (x: number, y: number, dir: Direction) => piece("straight_pipe", x, y, dir);
const cannon = (x: number, y: number, dir: Direction) => piece("rail_cannon", x, y, dir);
const clamp = (x: number, y: number, dir: Direction) => piece("aegis_clamp", x, y, dir);
const shuttle = (x: number, y: number, dir: Direction, trackB: "R" | "L" = "R") =>
  piece("shuttle_doubler", x, y, dir, trackB === "L");

function freshState(encounter: EncounterDefinition = HEAD_SWAP): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  builtOnTurn: number;
  playerHits: Hit[];
  playerShields: Array<{ tick: number; value: number }>;
  rivalHits: Hit[];
  rivalMerges: Array<{ tick: number; x: number; y: number; inputValues: number[]; outputValue: number }>;
  rivalEchoes: Array<{ tick: number; value: number }>;
  rivalShieldByTick: Map<number, number>;
  slides: Array<{ tick: number; side: string; from: number; to: number; toLane: 0 | 1; x: number }>;
  playerSpills: number;
  enemySpills: number;
  enemyClashes: number;
}

function play(
  build: Placement[] | Placement[][] = [],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  encounter: EncounterDefinition = HEAD_SWAP,
): RunLog {
  let state = freshState(encounter);
  const byTurn = Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    playerShields: [],
    rivalHits: [],
    rivalMerges: [],
    rivalEchoes: [],
    rivalShieldByTick: new Map(),
    slides: [],
    playerSpills: 0,
    enemySpills: 0,
    enemyClashes: 0,
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    if (byTurn) {
      const todo = byTurn[state.turn - 1];
      if (todo) {
        for (const p of todo) state = place(state, p);
        if (todo.length > 0) log.builtOnTurn = state.turn;
      }
    } else {
      for (let i = 0; i < queue.length; ) {
        if (state.player.mana >= PIECE_DEFS[queue[i].defId].cost) {
          state = place(state, queue.splice(i, 1)[0]);
          if (queue.length === 0) log.builtOnTurn = state.turn;
        } else {
          i++;
        }
      }
    }
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, encounter);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield") {
        if (e.side === "enemy") log.rivalShieldByTick.set(tick, e.totalShield);
        else log.playerShields.push({ tick, value: e.value });
      }
      if (e.type === "combine" && e.side === "enemy") {
        log.rivalMerges.push({ tick, x: e.x, y: e.y, inputValues: [...e.inputValues], outputValue: e.outputValue });
      }
      if (e.type === "wrapper_echo" && e.side === "enemy") log.rivalEchoes.push({ tick, value: e.value });
      if (e.type === "orb_spill") {
        if (e.side === "player") log.playerSpills++;
        else log.enemySpills++;
      }
      if (e.type === "orb_clash" && e.side === "enemy") log.enemyClashes++;
      if (e.type === "shuttle_slide") {
        const s = e as SlideEvent;
        log.slides.push({ tick, side: s.side, from: s.fromValue, to: s.toValue, toLane: s.toLane, x: s.fromX });
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

const mySlides = (r: RunLog) => r.slides.filter((s) => s.side === "player");

// ---------------------------------------------------------------------------
// Machines (player places Shuttle 2× themselves!)
// ---------------------------------------------------------------------------

/** Hint-3 rig (East mirror): ALT → Shuttle Track A → Cannon; ALT side → Elbow → Track B → Clamp. */
const INTENDED_EAST: Placement[] = [
  alt(2, 2, "N"),
  elbow(3, 2, "E", "L"),
  shuttle(2, 1, "N"),
  cannon(2, 0, "N"),
  clamp(3, 0, "N"),
];

/** West mirror: ALT flipped West, Elbow left, Shuttle flipped West. */
const INTENDED_WEST: Placement[] = [
  alt(2, 2, "N", "L"),
  elbow(1, 2, "W", "R"),
  shuttle(2, 1, "N", "L"),
  cannon(2, 0, "N"),
  clamp(1, 0, "N"),
];

// ---------------------------------------------------------------------------
// Exhaustive static machine search (for full Bin and reduced-Bin deletions)
// ---------------------------------------------------------------------------

function allStaticMachines(trayDefIds: readonly string[] = HEAD_SWAP.playerTrayDefIds): Placement[][] {
  const inventory: Record<string, number> = {};
  for (const id of trayDefIds) inventory[id] = (inventory[id] ?? 0) + 1;
  const occupied = new Map<string, { lane?: { dir: Direction; used: boolean } }>();
  occupied.set(`${CORE.x},${CORE.y}`, {});
  const parts: Placement[] = [];
  const machines: Placement[][] = [];
  type Head = { x: number; y: number; dir: Direction; fresh: boolean };
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < HEAD_SWAP.boardWidth && y < HEAD_SWAP.boardHeight;
  const next = (h: { x: number; y: number }, d: Direction, fresh = false): Head => ({
    x: h.x + DIR_DELTA[d].dx,
    y: h.y + DIR_DELTA[d].dy,
    dir: d,
    fresh,
  });
  const grow = (heads: Head[]) => {
    if (heads.length === 0) {
      machines.push([...parts]);
      return;
    }
    const [h, ...rest] = heads;
    const key = `${h.x},${h.y}`;
    const occ = occupied.get(key);
    if (occ) {
      if (occ.lane && !occ.lane.used && occ.lane.dir === h.dir) {
        occ.lane.used = true;
        grow([...rest, next(h, h.dir, true)]);
        occ.lane.used = false;
      } else if (h.fresh) {
        grow(rest);
      }
      return;
    }
    if (h.fresh) grow(rest);
    if (!inside(h.x, h.y)) return;
    const cap = (p: Placement, more: Head[]) => {
      if (!inventory[p.defId]) return;
      inventory[p.defId]--;
      occupied.set(key, {});
      parts.push(p);
      grow([...rest, ...more]);
      parts.pop();
      occupied.delete(key);
      inventory[p.defId]++;
    };
    const right = rotateDir(h.dir, 1);
    const left = rotateDir(h.dir, 3);
    cap(pipe(h.x, h.y, h.dir), [next(h, h.dir)]);
    cap(elbow(h.x, h.y, h.dir, "R"), [next(h, right)]);
    cap(elbow(h.x, h.y, h.dir, "L"), [next(h, left)]);
    cap(alt(h.x, h.y, h.dir, "R"), [next(h, h.dir, true), next(h, right, true)]);
    cap(alt(h.x, h.y, h.dir, "L"), [next(h, h.dir, true), next(h, left, true)]);
    cap(cannon(h.x, h.y, h.dir), []);
    cap(clamp(h.x, h.y, h.dir), []);
    if (inventory.shuttle_doubler) {
      for (const trackB of ["R", "L"] as const) {
        for (const onB of [false, true]) {
          const sideDir = trackB === "R" ? right : left;
          const other = next(h, onB ? rotateDir(sideDir, 2) : sideDir);
          const otherKey = `${other.x},${other.y}`;
          if (!inside(other.x, other.y) || occupied.has(otherKey)) continue;
          const anchor = onB ? other : h;
          inventory.shuttle_doubler--;
          occupied.set(key, {});
          occupied.set(otherKey, { lane: { dir: h.dir, used: false } });
          parts.push(shuttle(anchor.x, anchor.y, h.dir, trackB));
          grow([...rest, next(h, h.dir, true)]);
          parts.pop();
          occupied.delete(key);
          occupied.delete(otherKey);
          inventory.shuttle_doubler++;
        }
      }
    }
  };
  grow([{ x: CORE.x, y: CORE.y - 1, dir: "N", fresh: true }]);
  return machines;
}

const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_elbow: "elbow_pipe",
  enemy_echo_frame: "echo_frame",
  enemy_conduit: "straight_pipe",
  enemy_cannon: "rail_cannon",
  enemy_barrier: "aegis_clamp",
};

describe("Arc 2 · L4 Head Swap", () => {
  it("is tagged as the fourth Arc 2 intro on an open 5×4 board with only the Pulse Core locked", () => {
    expect(HEAD_SWAP).toMatchObject({
      id: "arc2-04-head-swap",
      name: "Head Swap",
      arcId: "arc-2",
      levelIndex: 4,
      levelKind: "intro",
      boardWidth: 5,
      boardHeight: 4,
      playerMaxHp: 8,
      enemyMaxHp: 8,
      playerMaxMana: 4,
    });
    expect(HEAD_SWAP.playerBlockedCells ?? []).toEqual([]);
    expect(HEAD_SWAP.scriptedEvents).toEqual([]);
    expect(HEAD_SWAP.playerStarterPieces).toHaveLength(1);
    expect(HEAD_SWAP.playerStarterPieces[0]).toMatchObject({ defId: "pulse_core", ...CORE, rotation: 0, locked: true });
  });

  it("ships 3 plain landmark-only hints with zero coords, compass words, or Time Spine references", () => {
    const hints = HEAD_SWAP.hints ?? [];
    expect(hints).toHaveLength(3);
    for (const text of [HEAD_SWAP.description, ...hints]) {
      expect(text.length).toBeGreaterThan(40);
      expect(text, text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text, text).not.toMatch(/\b(?:col(?:umn)?|row)\s*\d+\b/i);
      expect(text, text).not.toMatch(/\b(?:north|south|east|west)(?:ward)?\b/i);
      expect(text, text).not.toMatch(/time\s+spine/i);
    }
  });

  describe("legality and honest hardware", () => {
    it("curates a lean 6-card Bin with unlocked Shuttle 2×, Alternator Gate, Elbow Pipe, Straight Pipe decoy, Rail Cannon, and Aegis Clamp", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(
        ["aegis_clamp", "alternator_gate", "elbow_pipe", "rail_cannon", "shuttle_doubler", "straight_pipe"].sort(),
      );
      expect(tray.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0)).toBe(11);
      // Intended 5-card machine costs 10 mana (clean 3-turn build at 4 mana/turn).
      expect(INTENDED_EAST.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0)).toBe(10);
    });

    it("builds Twin-Beat strictly from honest rivalTwin hardware — no Shuttle, one Echo Frame", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = HEAD_SWAP.enemyInitialPieces.map((p) => p.defId);
      expect(used).not.toContain("enemy_shuttle_doubler");
      expect(used.filter((id) => id === "enemy_echo_frame")).toHaveLength(1);
      for (const defId of new Set(used)) {
        expect(rivalIds.has(defId), defId).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twin = PIECE_DEFS[TWIN_OF[defId]];
        expect(twin, `${defId} has a player twin`).toBeDefined();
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
  });

  describe("Twin-Beat's machine (static Echo Frame preview + flat ⛨ 2)", () => {
    it("merges 2 + 2 = 4 on ticks 1, 5, 9, 13, slams 4 on ticks 4, 8, 12, 16, and holds ⛨ 2 on every tick from tick 2 (0 spills, 0 clashes)", () => {
      const r = play(INTENDED_EAST);
      expect(r.enemySpills).toBe(0);
      expect(r.enemyClashes).toBe(0);
      expect(r.rivalMerges).toEqual(
        [1, 5, 9, 13, 17].map((tick) => ({ tick, x: 1, y: 3, inputValues: [2, 2], outputValue: 4 })),
      );
      expect(r.rivalHits.map((h) => [h.tick, h.raw])).toEqual([
        [4, 4],
        [8, 4],
        [12, 4],
        [16, 4],
      ]);
      expect(r.rivalShieldByTick.has(1)).toBe(false);
      for (let t = 2; t <= r.ticks; t++) expect(r.rivalShieldByTick.get(t), `tick ${t}`).toBe(2);
    });
  });

  describe("winning lines (both mirrors & natural build orders)", () => {
    it.each([
      ["East mirror (Hint 3)", INTENDED_EAST],
      ["West mirror", INTENDED_WEST],
    ] as const)("ALT → Shuttle 2× → Cannon + Clamp (%s) doubles every orb and wins on tick 17 at 4/8 HP", (_label, machine) => {
      const r = play(machine);
      expect(r.builtOnTurn).toBe(3);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(17);
      expect(r.final.enemy.hp).toBe(0);
      expect(r.final.player.hp).toBe(4);
      expect(r.playerSpills).toBe(0);
      expect(r.playerHits).toEqual([5, 9, 13, 17].map((tick) => ({ tick, raw: 4, blocked: 2, hpLoss: 2 })));
      expect(r.playerShields).toEqual([8, 12, 16].map((tick) => ({ tick, value: 4 })));
      // Head alternates tracks on every orb!
      expect(mySlides(r).map((s) => [s.tick, s.toLane])).toEqual([
        [4, 1],
        [7, 0],
        [8, 1],
        [11, 0],
        [12, 1],
        [15, 0],
        [16, 1],
      ]);
      // Every slam after tick 4 is blocked whole!
      expect(r.rivalHits.filter((h) => h.tick >= 8).every((h) => h.blocked === 4 && h.hpLoss === 0)).toBe(true);
    });

    it("tolerates Shuttle-first and Sinks-first natural 3-turn build orders (still wins on tick 17 at 4/8 HP)", () => {
      const shuttleFirst: Placement[][] = [
        [shuttle(2, 1, "N"), elbow(3, 2, "E", "L")],
        [alt(2, 2, "N"), cannon(2, 0, "N")],
        [clamp(3, 0, "N")],
      ];
      const sinksFirst: Placement[][] = [
        [cannon(2, 0, "N"), clamp(3, 0, "N")],
        [shuttle(2, 1, "N"), elbow(3, 2, "E", "L")],
        [alt(2, 2, "N")],
      ];
      for (const order of [shuttleFirst, sinksFirst]) {
        const r = play(order);
        expect(r.final.outcome).toBe("victory");
        expect(r.ticks).toBe(17);
        expect(r.final.player.hp).toBe(4);
      }
    });
  });

  describe("losing lines, anti-cheese, D18 Bin-dump, and strict single-card deletions", () => {
    it("passive play loses on tick 8 with Twin-Beat untouched", () => {
      const r = play([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
      expect(r.final.enemy.hp).toBe(8);
    });

    it("plain Pulse → Cannon bounces off ⛨ 2 (0 damage) and loses on tick 8", () => {
      const r = play([cannon(2, 2, "N")]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
      expect(r.final.enemy.hp).toBe(8);
    });

    it("manual 1M Shuttle re-arming (no Alternator, no Clamp: PLS → Shuttle → Cannon) still loses on tick 8", () => {
      const reArm = (s: CombatState) => {
        const sh = s.player.board.pieces.find((p) => p.defId === "shuttle_doubler")!;
        const res = movePiece(s, PIECE_DEFS, sh.instanceId, sh.x, sh.y, sh.rotation, !sh.flipped);
        if (!res.ok) throw new Error(res.reason);
        return res.state;
      };
      const r = play(
        [
          [shuttle(2, 2, "N")],
          [cannon(2, 1, "N")],
        ],
        { 5: reArm, 7: reArm },
      );
      expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
        [4, 4, 2],
        [6, 4, 2],
        [8, 4, 2],
      ]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
      expect(r.final.enemy.hp).toBe(2);
    });

    it("swapped sinks (Clamp on Track A, Cannon on Track B) shields off-beat and loses on tick 8", () => {
      const r = play([alt(2, 2, "N"), elbow(3, 2, "E", "L"), shuttle(2, 1, "N"), clamp(2, 0, "N"), cannon(3, 0, "N")]);
      expect(r.playerShields.every((s) => s.tick % 4 === 1)).toBe(true);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
    });

    it("D18 Bin-dump: plausibly placing all 6 Bin cards (including Straight Pipe) into sloppy layouts loses", () => {
      // Dump A: Straight Pipe in Track B shifts the Elbow to x=4, missing Shuttle Track B at (3,1).
      const dumpA = [
        alt(2, 2, "N"),
        pipe(3, 2, "E"),
        elbow(4, 2, "E", "L"),
        shuttle(2, 1, "N"),
        cannon(2, 0, "N"),
        clamp(4, 1, "N"),
      ];
      expect(dumpA).toHaveLength(HEAD_SWAP.playerTrayDefIds.length);
      expect(play(dumpA).final.outcome).toBe("defeat");

      // Dump B: Straight Pipe on Track A bypassing the Shuttle; only Track B feeds Shuttle (single-track parks after 1 shield).
      const dumpB = [
        alt(2, 2, "N"),
        pipe(2, 1, "N"),
        cannon(2, 0, "N"),
        elbow(3, 2, "E", "L"),
        shuttle(3, 1, "N"),
        clamp(3, 0, "N"),
      ];
      expect(dumpB).toHaveLength(HEAD_SWAP.playerTrayDefIds.length);
      expect(play(dumpB).final.outcome).toBe("defeat");

      // Dump C: Straight Pipe right on the core pushes ALT up one row, leaving no room for sinks above Shuttle.
      const dumpC = [
        pipe(2, 2, "N"),
        alt(2, 1, "N"),
        elbow(3, 1, "E", "L"),
        shuttle(2, 0, "N"),
        cannon(0, 0, "N"),
        clamp(4, 0, "N"),
      ];
      expect(dumpC).toHaveLength(HEAD_SWAP.playerTrayDefIds.length);
      expect(play(dumpC).final.outcome).toBe("defeat");
    });

    it("exhaustive static search: EVERY winning static machine uses Shuttle 2× + Alternator + Elbow + Cannon + Clamp (both tracks doubled)", () => {
      const machines = allStaticMachines();
      expect(machines.length).toBeGreaterThan(500);
      const winners = machines
        .filter((m) => m.some((p) => p.defId === "rail_cannon"))
        .map((m) => ({ m, r: play(m) }))
        .filter(({ r }) => r.final.outcome === "victory");
      expect(winners.length).toBeGreaterThanOrEqual(2);
      for (const { m, r } of winners) {
        const ids = new Set(m.map((p) => p.defId));
        for (const req of ["shuttle_doubler", "alternator_gate", "elbow_pipe", "rail_cannon", "aegis_clamp"]) {
          expect(ids.has(req), `winner missing ${req}: ${JSON.stringify(m)}`).toBe(true);
        }
        expect(new Set(mySlides(r).map((s) => s.toLane))).toEqual(new Set([0, 1]));
      }
    });

    it.each(["shuttle_doubler", "alternator_gate", "elbow_pipe", "rail_cannon", "aegis_clamp"] as const)(
      "STRICT SINGLE-CARD DELETION: removing %s leaves ZERO winning static machines",
      (removedCard) => {
        const reduced = HEAD_SWAP.playerTrayDefIds.filter((id) => id !== removedCard);
        const machines = allStaticMachines(reduced);
        expect(machines.length).toBeGreaterThan(0);
        for (const m of machines) {
          if (!m.some((p) => p.defId === "rail_cannon")) continue;
          const r = play(m);
          expect(r.final.outcome, `unexpected win without ${removedCard}: ${JSON.stringify(m)}`).not.toBe("victory");
        }
      },
    );
  });
});
