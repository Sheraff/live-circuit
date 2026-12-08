import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { DIR_DELTA, OPPOSITE, transformPorts } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { LONG_WAY_ROUND } from "./l02_long_way_round";

const ROTATIONS: Rotation[] = [0, 1, 2, 3];
/** Generous horizon: Hairpin's third 13-hit decides every line by tick 12. */
const HORIZON = 30;
const CORE = { x: 0, y: 0 };
const CANNON = { x: 1, y: 0 };

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type TransformEvent = Extract<TickEvent, { type: "transform" }>;
type Act = (s: CombatState) => CombatState;

/** One tile of a road: what goes where, in which pose. */
interface Tile {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

function freshState(encounter: EncounterDefinition = LONG_WAY_ROUND): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function trayId(state: CombatState, defId: string): string {
  const item = state.tray.find((t) => t.defId === defId);
  if (!item) throw new Error(`No "${defId}" left in the Bin`);
  return item.trayId;
}

function place(state: CombatState, t: Tile): CombatState {
  const res = placePiece(state, PIECE_DEFS, trayId(state, t.defId), t.x, t.y, t.rotation, t.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${t.defId} at (${t.x},${t.y}) r${t.rotation}${t.flipped ? "F" : ""}: ${res.reason}`);
  return res.state;
}

const placeAll = (tiles: Tile[]): Act => (s) => tiles.reduce(place, s);

interface RunLog {
  final: CombatState;
  ticks: number;
  rivalHits: Array<{ tick: number; raw: number; hpLoss: number }>;
  playerShots: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  rivalShields: Array<{ tick: number; value: number }>;
  playerSpills: number;
  transforms: TransformEvent[];
}

/**
 * Runs the fight; `actions[turn]` is applied during that turn's action phase (before its tick).
 * Turn `n` is followed by tick `n`.
 */
function play(actions: Record<number, Act> = {}, encounter: EncounterDefinition = LONG_WAY_ROUND, horizon = HORIZON): RunLog {
  let state = freshState(encounter);
  const log: RunLog = { final: state, ticks: 0, rivalHits: [], playerShots: [], rivalShields: [], playerSpills: 0, transforms: [] };
  while (state.outcome === "ongoing" && log.ticks < horizon) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, encounter);
    log.ticks++;
    for (const e of r.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        if (d.sourceSide === "enemy") log.rivalHits.push({ tick: log.ticks, raw: d.raw, hpLoss: d.hpLoss });
        else log.playerShots.push({ tick: log.ticks, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss });
      }
      if (e.type === "shield" && e.side === "enemy") log.rivalShields.push({ tick: log.ticks, value: e.value });
      if (e.type === "orb_spill" && e.side === "player") log.playerSpills++;
      if (e.type === "transform" && e.side === "player") log.transforms.push(e);
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

const dealt = (log: RunLog) => log.playerShots.reduce((sum, s) => sum + s.hpLoss, 0);

// --- Road building -------------------------------------------------------------------------------

const LEFT: Record<Direction, Direction> = { N: "W", W: "S", S: "E", E: "N" };
const RIGHT: Record<Direction, Direction> = { N: "E", E: "S", S: "W", W: "N" };

/** Every pose of `defId` that takes an orb travelling `heading` and sends it out `out`. */
function posesFor(defId: string, heading: Direction, out: Direction, allowFlip = true): Array<{ rotation: Rotation; flipped: boolean }> {
  const poses: Array<{ rotation: Rotation; flipped: boolean }> = [];
  for (const flipped of allowFlip ? [false, true] : [false]) {
    for (const rotation of ROTATIONS) {
      const ports = transformPorts(PIECE_DEFS[defId].cells[0].ports, rotation, flipped);
      if (ports[OPPOSITE[heading]] === "input" && ports[out] === "output") poses.push({ rotation, flipped });
    }
  }
  return poses;
}

/** The single pose of `defId` for `heading → out` (unflipped preferred for symmetric pieces). */
function tile(defId: string, x: number, y: number, heading: Direction, out: Direction): Tile {
  const pose = posesFor(defId, heading, out)[0];
  if (!pose) throw new Error(`${defId} cannot turn ${heading} → ${out}`);
  return { defId, x, y, ...pose };
}

/** The intended road: Rail, Bend F, Bend F, Rail — a hairpin one row deeper (+1 +2 +3 +4 = +10). */
const LONG_ROAD: Tile[] = [
  tile("momentum_straight", 0, 1, "S", "S"),
  tile("momentum_elbow", 0, 2, "S", "E"),
  tile("momentum_elbow", 1, 2, "E", "N"),
  tile("momentum_straight", 1, 1, "N", "N"),
];
/** The obvious road: two flipped Bends straight back into the cannon (+1 +2 = +3). */
const TIGHT_HAIRPIN: Tile[] = [tile("momentum_elbow", 0, 1, "S", "E"), tile("momentum_elbow", 1, 1, "E", "N")];

const BIN_STOCK: Record<string, number> = { momentum_elbow: 2, momentum_straight: 2, elbow_pipe: 1 };

/**
 * Every simple road the Bin can lay from the core's South port into the cannon's South port
 * (rails go straight; Bends and the Elbow Pipe turn either way, in their one matching pose).
 */
function enumerateRoads(allowFlip = true, stockOverride: Record<string, number> = BIN_STOCK): Tile[][] {
  const roads: Tile[][] = [];
  const { boardWidth: w, boardHeight: h } = LONG_WAY_ROUND;
  const taken = new Set([`${CORE.x},${CORE.y}`]);
  const walk = (x: number, y: number, heading: Direction, stock: Record<string, number>, road: Tile[]) => {
    if (x === CANNON.x && y === CANNON.y) {
      if (heading === "N") roads.push([...road]);
      return;
    }
    if (x < 0 || y < 0 || x >= w || y >= h || taken.has(`${x},${y}`)) return;
    taken.add(`${x},${y}`);
    const options: Array<[string, Direction]> = [
      ["momentum_straight", heading],
      ["momentum_elbow", LEFT[heading]],
      ["momentum_elbow", RIGHT[heading]],
      ["elbow_pipe", LEFT[heading]],
      ["elbow_pipe", RIGHT[heading]],
    ];
    for (const [defId, out] of options) {
      if (!stock[defId]) continue;
      const pose = posesFor(defId, heading, out, allowFlip)[0];
      if (!pose) continue;
      road.push({ defId, x, y, ...pose });
      walk(x + DIR_DELTA[out].dx, y + DIR_DELTA[out].dy, out, { ...stock, [defId]: stock[defId] - 1 }, road);
      road.pop();
    }
    taken.delete(`${x},${y}`);
  };
  walk(CORE.x, CORE.y + 1, "S", stockOverride, []);
  return roads;
}

/** Lays `road` in path order from `firstTurn` on, as many tiles per turn as the mana allows. */
function buildSchedule(road: Tile[], firstTurn = 1): Record<number, Act> {
  const perTurn = LONG_WAY_ROUND.playerMaxMana;
  const schedule: Record<number, Act> = {};
  for (let i = 0; i < road.length; i += perTurn) schedule[firstTurn + i / perTurn] = placeAll(road.slice(i, i + perTurn));
  return schedule;
}

const describeRoad = (road: Tile[]) =>
  road.map((t) => `${t.defId === "momentum_straight" ? "R" : t.defId === "momentum_elbow" ? "B" : "E"}(${t.x},${t.y})${t.flipped ? "F" : ""}`).join(" ");

describe("Arc 2 · L2 Long Way Round", () => {
  it("is tagged as the second Arc 2 intro level on an S board", () => {
    expect(LONG_WAY_ROUND).toMatchObject({
      id: "arc2-02-long-way-round",
      name: "Long Way Round",
      subtitle: "Speed takes distance",
      arcId: "arc-2",
      levelIndex: 2,
      levelKind: "intro",
      difficulty: 2,
      boardWidth: 4,
      boardHeight: 4,
      playerMaxHp: 30,
      enemyMaxHp: 24,
      playerMaxMana: 4,
    });
    // Hairpin is static: L5 owns Arc 2's first scripted rival shift.
    expect(LONG_WAY_ROUND.scriptedEvents).toEqual([]);
    expect(LONG_WAY_ROUND.playerBlockedCells ?? []).toEqual([]);
  });

  it("ships 3 plain landmark-only hints with zero coords, row/col numbers, compass directions, or Time Spine references", () => {
    const hints = LONG_WAY_ROUND.hints ?? [];
    expect(hints).toHaveLength(3);
    for (const text of [LONG_WAY_ROUND.description, ...hints]) {
      expect(text.length).toBeGreaterThan(40);
      expect(text, text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text, text).not.toMatch(/\b(?:col(?:umn)?|row)\s*\d+\b/i);
      expect(text, text).not.toMatch(/\b(?:north|south|east|west)(?:ward)?\b/i);
      expect(text, text).not.toMatch(/time\s+spine/i);
    }
  });

  describe("legality", () => {
    it("starts with only the locked, BACKWARDS Pulse Core and the locked Rail Cannon beside it", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(2);
      expect(s.player.board.pieces[0]).toMatchObject({ defId: "pulse_core", ...CORE, rotation: 2, locked: true });
      expect(s.player.board.pieces[1]).toMatchObject({ defId: "rail_cannon", ...CANNON, rotation: 0, locked: true });
      // Not primed: the first orb is made on tick 2 and leaves the core (South) on tick 3.
      expect(s.player.board.pieces[0].cellStates[0].orb).toBeNull();
      for (const spec of LONG_WAY_ROUND.playerStarterPieces) {
        expect(rotatePiece(s, PIECE_DEFS, spec.instanceId, 1).ok).toBe(false);
        expect(flipPiece(s, PIECE_DEFS, spec.instanceId).ok).toBe(false);
        expect(movePiece(s, PIECE_DEFS, spec.instanceId, 3, 3).ok).toBe(false);
        expect(removePiece(s, PIECE_DEFS, spec.instanceId).ok).toBe(false);
      }
    });

    it("the Bin: 2 Momentum Bends (no unused 3rd bend), 2 Momentum Rails and ONE plain Elbow Pipe decoy", () => {
      expect([...LONG_WAY_ROUND.playerTrayDefIds].sort()).toEqual([
        "elbow_pipe",
        "momentum_elbow",
        "momentum_elbow",
        "momentum_straight",
        "momentum_straight",
      ]);
      expect(LONG_WAY_ROUND.playerTrayDefIds.filter((id) => id === "momentum_elbow")).toHaveLength(2);
      // No substitutes for the lesson: no Booster Coil, Heavy Core, Straight Pipe, Splitter or Combiner.
      for (const banned of ["booster_coil", "heavy_core", "straight_pipe", "splitter_wedge", "combiner", "momentum_bar"]) {
        expect(LONG_WAY_ROUND.playerTrayDefIds).not.toContain(banned);
      }
      // The whole intended road (4 × 1 mana) fits in the turn-1 budget.
      const cost = LONG_ROAD.reduce((sum, t) => sum + PIECE_DEFS[t.defId].cost, 0);
      expect(cost).toBe(LONG_WAY_ROUND.playerMaxMana);
      expect(placeAll(LONG_ROAD)(freshState()).player.mana).toBe(0);
    });

    it("Hairpin is built only from real rivalTwin hardware, including Momentum Bends and Rails", () => {
      const defIds = LONG_WAY_ROUND.enemyInitialPieces.map((p) => p.defId);
      expect(defIds.filter((id) => id === "enemy_momentum_elbow")).toHaveLength(4);
      expect(defIds.filter((id) => id === "enemy_momentum_straight")).toHaveLength(4);
      for (const id of defIds) {
        const def = PIECE_DEFS[id];
        expect(def?.owner, id).toBe("enemy");
        const twin = Object.values(PIECE_DEFS).find((p) => p.owner === "player" && p.name === def.name);
        expect(twin, id).toBeDefined();
        expect(twin!.shortLabel).toBe(def.shortLabel);
        expect(twin!.cells).toHaveLength(def.cells.length);
        expect(twin!.cells.map((c) => c.kind)).toEqual(def.cells.map((c) => c.kind));
      }
      // Hairpin's bends are never flipped: its hairpins are right-handed, the mirror of the player's.
      expect(LONG_WAY_ROUND.enemyInitialPieces.every((p) => !p.flipped)).toBe(true);
    });
  });

  describe("Hairpin's rhythm: winding 13s on a slow period-3 beat", () => {
    /** The rival board alone: an immortal, passive player. */
    const rivalOnly = () => play({}, { ...LONG_WAY_ROUND, playerMaxHp: 999 }, 15);

    it("its attack hairpin lands 3 → 4 → 6 → 9 → 13 on ticks 6, 9, 12, 15", () => {
      const r = rivalOnly();
      expect(r.rivalHits.map((h) => h.tick)).toEqual([6, 9, 12, 15]);
      expect(r.rivalHits.every((h) => h.raw === 13)).toBe(true);
    });

    it("its barrier hairpin raises a 13-shield on the same period-3 beat (6, 9, 12, 15)", () => {
      const r = rivalOnly();
      expect(r.rivalShields).toEqual([6, 9, 12, 15].map((tick) => ({ tick, value: 13 })));
    });

    it("hard deadline: the third 13-hit kills a passive player on tick 12", () => {
      const r = play();
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(r.final.enemy.hp).toBe(LONG_WAY_ROUND.enemyMaxHp);
      // 2 × 13 is survivable, 3 × 13 is not.
      expect(2 * 13).toBeLessThan(LONG_WAY_ROUND.playerMaxHp);
      expect(3 * 13).toBeGreaterThanOrEqual(LONG_WAY_ROUND.playerMaxHp);
    });
  });

  describe("the intended road", () => {
    it("Rail → Bend F → Bend F → Rail: both hairpin bends are LEFT-handed (flipped)", () => {
      expect(LONG_ROAD.map((t) => t.flipped)).toEqual([false, true, true, false]);
      // Heading South → East and East → North are left turns: no unflipped rotation makes them
      // (rotation alone is right-handed), while exactly one flipped pose does.
      for (const [heading, out] of [
        ["S", "E"],
        ["E", "N"],
      ] as const) {
        expect(posesFor("momentum_elbow", heading, out, false), `${heading} → ${out}`).toEqual([]);
        expect(posesFor("momentum_elbow", heading, out), `${heading} → ${out}`).toHaveLength(1);
      }
    });

    it("the streak survives both corners: 2 → 3 → 5 → 8 → 12 (+1 +2 +3 +4 = +10)", () => {
      const r = play({ 1: placeAll(LONG_ROAD) });
      const first = r.transforms.filter((t) => t.orbId === r.transforms[0].orbId);
      expect(first.map((t) => [t.toValue, t.momentumStreak])).toEqual([
        [3, 1],
        [5, 2],
        [8, 3],
        [12, 4],
      ]);
    });

    it("wins cleanly in 6–12 ticks: 12 on tick 7, the tick-9 shot eaten by the 13-barrier, 12 on tick 11", () => {
      const r = play({ 1: placeAll(LONG_ROAD) });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBeGreaterThanOrEqual(6);
      expect(r.ticks).toBeLessThanOrEqual(12);
      expect(r.ticks).toBe(11);
      expect(r.playerShots).toEqual([
        { tick: 7, raw: 12, blocked: 0, hpLoss: 12 },
        { tick: 9, raw: 12, blocked: 12, hpLoss: 0 },
        { tick: 11, raw: 12, blocked: 0, hpLoss: 12 },
      ]);
      expect(r.rivalHits.map((h) => h.tick)).toEqual([6, 9]);
      expect(r.final.player.hp).toBe(LONG_WAY_ROUND.playerMaxHp - 26);
      expect(r.playerSpills).toBe(0);
    });

    it("the road may go down on turn 1, 2 or 3 (the first orb leaves on tick 3), but not later", () => {
      for (const turn of [1, 2, 3]) {
        const r = play({ [turn]: placeAll(LONG_ROAD) });
        expect(r.final.outcome, `built on turn ${turn}`).toBe("victory");
        expect(r.ticks, `built on turn ${turn}`).toBe(11);
      }
      for (let turn = 4; turn <= 10; turn++) {
        expect(play({ [turn]: placeAll(LONG_ROAD) }).final.outcome, `built on turn ${turn}`).toBe("defeat");
      }
    });
  });

  describe("live re-orientation: turning a loaded Bend by hand breaks its streak", () => {
    /** Spins the piece at (x, y) by `steps` quarter turns (all within one turn's edit). */
    const spin =
      (x: number, y: number, steps: number): Act =>
      (s) => {
        const p = s.player.board.pieces.find((q) => q.x === x && q.y === y);
        if (!p) throw new Error(`No piece at (${x},${y}) on turn ${s.turn}`);
        let next = s;
        for (let i = 0; i < steps; i++) {
          const res = rotatePiece(next, PIECE_DEFS, p.instanceId, 1);
          if (!res.ok) throw new Error(`Cannot rotate (${x},${y}) on turn ${s.turn}: ${res.reason}`);
          next = res.state;
        }
        return next;
      };
    const seq =
      (...acts: Act[]): Act =>
      (s) =>
        acts.reduce((acc, a) => a(acc), s);

    it("MUST LOSE (Astra's no-F repro): right-handed Bends spun 180° every turn deliver only 7s and die on tick 12", () => {
      // T1: Rail (0,1) r2, Bend (0,2) r2, Bend (1,2) r1, Rail (1,1) r0 — all unflipped (right-handed).
      // Bend 1 is spun 180° on turns 5–9, Bend 2 on turns 6–10: each orb is caught in one pose and
      // thrown out of the other. Before the streak-reset rule that kept the +1 +2 +3 +4 ride (12s).
      const road: Tile[] = [
        { defId: "momentum_straight", x: 0, y: 1, rotation: 2, flipped: false },
        { defId: "momentum_elbow", x: 0, y: 2, rotation: 2, flipped: false },
        { defId: "momentum_elbow", x: 1, y: 2, rotation: 1, flipped: false },
        { defId: "momentum_straight", x: 1, y: 1, rotation: 0, flipped: false },
      ];
      const actions: Record<number, Act> = { 1: placeAll(road) };
      for (let turn = 5; turn <= 10; turn++) {
        const acts: Act[] = [];
        if (turn <= 9) acts.push(spin(0, 2, 2));
        if (turn >= 6) acts.push(spin(1, 2, 2));
        actions[turn] = seq(...acts);
      }
      const r = play(actions);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      // Both Bends are rotated every turn (unsettled → +0, streak reset), so shots drop well below 12!
      expect(Math.max(0, ...r.playerShots.map((s) => s.raw))).toBeLessThanOrEqual(7);
      expect(dealt(r)).toBeLessThan(LONG_WAY_ROUND.enemyMaxHp);
    });

    it("an accidental click + click-back (to the turn-start pose) on a loaded Bend keeps the streak", () => {
      // Orb 1 rests on Bend F (0,2) during turn 4 and on Bend F (1,2) during turn 5.
      const r = play({ 1: placeAll(LONG_ROAD), 4: spin(0, 2, 4), 5: spin(1, 2, 4) });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(11);
      expect(r.playerShots.map((s) => s.raw)).toEqual([12, 12, 12]);
    });

    it("no-F probe: the BEST rotation-only play on any right-handed hairpin layout (catch unloaded, throw loaded) still loses", () => {
      // A per-turn controller that re-poses every unflipped Bend optimally: while empty it is turned
      // to CATCH the next orb (input on the incoming side — rotating an unloaded Bend is free of any
      // penalty), and while loaded it is turned to THROW the orb onward. Rotation alone is
      // right-handed, so every left turn needs a loaded re-orientation, which costs the streak.
      const layouts: Array<{ name: string; tiles: Tile[]; bends: Array<{ x: number; y: number; heading: Direction; out: Direction }> }> = [
        {
          name: "long road",
          tiles: LONG_ROAD,
          bends: [
            { x: 0, y: 2, heading: "S", out: "E" },
            { x: 1, y: 2, heading: "E", out: "N" },
          ],
        },
        {
          name: "tight hairpin",
          tiles: TIGHT_HAIRPIN,
          bends: [
            { x: 0, y: 1, heading: "S", out: "E" },
            { x: 1, y: 1, heading: "E", out: "N" },
          ],
        },
      ];
      const unflippedPose = (pred: (ports: ReturnType<typeof transformPorts>) => boolean): Rotation => {
        const rotation = ROTATIONS.find((r) => pred(transformPorts(PIECE_DEFS.momentum_elbow.cells[0].ports, r, false)));
        if (rotation === undefined) throw new Error("no unflipped pose");
        return rotation;
      };
      let best = 0;
      for (const layout of layouts) {
        const catchPose = layout.bends.map((b) => unflippedPose((p) => p[OPPOSITE[b.heading]] === "input"));
        const throwPose = layout.bends.map((b) => unflippedPose((p) => p[b.out] === "output"));
        // The Bends go down unflipped, already in their catching pose.
        const tiles = layout.tiles.map((t) => {
          const i = layout.bends.findIndex((b) => b.x === t.x && b.y === t.y);
          return i < 0 ? t : { ...t, flipped: false, rotation: catchPose[i] };
        });
        const control: Act = (s) => {
          let next = s;
          layout.bends.forEach((b, i) => {
            const p = next.player.board.pieces.find((q) => q.x === b.x && q.y === b.y);
            if (!p) return;
            const target = p.cellStates[0].orb ? throwPose[i] : catchPose[i];
            const steps = (target - p.rotation + 4) % 4;
            next = spin(b.x, b.y, steps)(next);
          });
          return next;
        };
        for (const buildTurn of [1, 2, 3]) {
          const actions: Record<number, Act> = {};
          for (let turn = buildTurn; turn <= HORIZON; turn++) {
            actions[turn] = turn === buildTurn ? seq(placeAll(tiles), control) : control;
          }
          const r = play(actions);
          const label = `${layout.name}, built on turn ${buildTurn}`;
          expect(r.final.outcome, label).toBe("defeat");
          expect(r.ticks, label).toBe(12);
          expect(dealt(r), label).toBeLessThan(LONG_WAY_ROUND.enemyMaxHp);
          best = Math.max(best, ...r.playerShots.map((s) => s.raw));
        }
      }
      // The long road tops out at 2 → 3 → 5 ⟲ 6 ⟲ 7: barely more than half a 12.
      expect(best).toBe(7);
    });

    it("a 4-turn wide detour is impossible by card count (only 2 Momentum Bends + 1 Elbow Pipe in the Bin)", () => {
      const bends = LONG_WAY_ROUND.playerTrayDefIds.filter((id) => id === "momentum_elbow" || id === "elbow_pipe");
      expect(bends).toHaveLength(3);
    });
  });

  describe("why everything else loses", () => {
    it("short road: the tight hairpin lands early (tick 5) but only for 5 → 15 damage by the tick-12 deadline", () => {
      const r = play({ 1: placeAll(TIGHT_HAIRPIN) });
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(12);
      expect(r.playerShots.map((s) => [s.tick, s.raw, s.hpLoss])).toEqual([
        [5, 5, 5],
        [7, 5, 5],
        [9, 5, 0],
        [11, 5, 5],
      ]);
      expect(r.final.enemy.hp).toBe(LONG_WAY_ROUND.enemyMaxHp - 15);
    });

    it("anti-cheese: delaying the short road (waiting for an opening) never wins", () => {
      for (let turn = 1; turn <= 11; turn++) {
        const r = play({ [turn]: placeAll(TIGHT_HAIRPIN) });
        expect(r.final.outcome, `tight hairpin on turn ${turn}`).toBe("defeat");
        expect(dealt(r), `tight hairpin on turn ${turn}`).toBeLessThan(LONG_WAY_ROUND.enemyMaxHp);
      }
    });

    it("anti-cheese: starting short then rebuilding the long road mid-fight still loses", () => {
      // Turn 1 tight hairpin; once orb 1 has passed, swap to the long road (fresh Bends would be
      // needed: move the two hairpin Bends down a row and lay both Rails).
      for (let turn = 5; turn <= 8; turn++) {
        const rebuild: Act = (s) => {
          let next = s;
          for (const [from, to] of [
            [{ x: 0, y: 1 }, LONG_ROAD[1]],
            [{ x: 1, y: 1 }, LONG_ROAD[2]],
          ] as const) {
            const piece = next.player.board.pieces.find((p) => p.x === from.x && p.y === from.y)!;
            const res = movePiece(next, PIECE_DEFS, piece.instanceId, to.x, to.y);
            if (!res.ok) throw new Error(res.reason);
            next = res.state;
          }
          return place(place(next, LONG_ROAD[0]), LONG_ROAD[3]);
        };
        const r = play({ 1: placeAll(TIGHT_HAIRPIN), [turn]: rebuild });
        expect(r.final.outcome, `rebuilt on turn ${turn}`).toBe("defeat");
      }
    });

    it("decoy: a plain Elbow Pipe anywhere in the hairpin decays momentum (−1) and still loses", () => {
      const seamOut = [LONG_ROAD[0], tile("elbow_pipe", 0, 2, "S", "E"), LONG_ROAD[2], LONG_ROAD[3]];
      const seamBack = [LONG_ROAD[0], LONG_ROAD[1], tile("elbow_pipe", 1, 2, "E", "N"), LONG_ROAD[3]];
      const tightSeam = [tile("elbow_pipe", 0, 1, "S", "E"), TIGHT_HAIRPIN[1]];
      for (const [road, value] of [
        [seamOut, 6],
        [seamBack, 7],
        [tightSeam, 3],
      ] as const) {
        const r = play({ 1: placeAll(road) });
        expect(r.final.outcome, describeRoad(road)).toBe("defeat");
        expect(new Set(r.playerShots.map((s) => s.raw)), describeRoad(road)).toEqual(new Set([value]));
      }
      // Decaying momentum is visible: after two rails (»2), the plain Elbow coasts to »1 so the next rail gives +2 (not +3).
      const r = play({ 1: placeAll(seamBack) });
      const first = r.transforms.filter((t) => t.orbId === r.transforms[0].orbId);
      expect(first.map((t) => t.momentumStreak)).toEqual([1, 2, 2]);
    });

    it("misaligned bends spill and lose; bidirectional unflipped rot 3 (N↔E) closes the same Long Way Round", () => {
      // The intended road with unflipped rot 0 bends steers the orb off the West edge.
      const unflipped = LONG_ROAD.map((t) => ({ ...t, flipped: false }));
      const r = play({ 1: placeAll(unflipped) });
      expect(r.final.outcome).toBe("defeat");
      expect(r.playerShots).toEqual([]);
      expect(r.playerSpills).toBeGreaterThan(0);
      // Only rot 3 (N↔E) matches the corner at (0,2); the other 3 unflipped rotations spill.
      for (const rotation of [0, 1, 2] as const) {
        const road = [LONG_ROAD[0], { ...LONG_ROAD[1], rotation, flipped: false }, LONG_ROAD[2], LONG_ROAD[3]];
        expect(play({ 1: placeAll(road) }).playerShots, `bend (0,2) r${rotation}`).toEqual([]);
      }
      const bidirRoad = [LONG_ROAD[0], { ...LONG_ROAD[1], rotation: 3 as const, flipped: false }, LONG_ROAD[2], LONG_ROAD[3]];
      expect(play({ 1: placeAll(bidirRoad) }).final.outcome).toBe("victory");
    });

    it("exhaustive: of every road the Bin can lay, ONLY the Long Way Round wins (too short = too weak, seam = decays)", () => {
      const roads = enumerateRoads();
      expect(roads.length).toBeGreaterThan(4);
      const results = roads.map((road) => {
        const r = play(buildSchedule(road));
        return { road: describeRoad(road), length: road.length, outcome: r.final.outcome, dealt: dealt(r), ticks: r.ticks };
      });
      // 6 roads: tight hairpin ×3 (Bend/Elbow mixes), Long Way Round ×3 (no 4-turn loop with 3 bends total).
      expect(results).toHaveLength(6);
      const winners = results.filter((r) => r.outcome === "victory");
      expect(winners.map((w) => w.road)).toEqual([describeRoad(LONG_ROAD)]);
      expect(winners[0].ticks).toBe(11);
      for (const loser of results.filter((r) => r.outcome !== "victory")) {
        expect(loser.outcome, loser.road).toBe("defeat");
        expect(loser.ticks, loser.road).toBe(12);
      }
    });

    it("D18 Bin-dump: plausibly placing all 5 Bin cards (including the decoy Elbow Pipe) into sloppy roads loses", () => {
      // Dump A: 5-card over-stretched U-turn (Rail → Bend → Rail → Bend → Elbow Pipe) overshoots the cannon column.
      const dumpA: Tile[] = [
        tile("momentum_straight", 0, 1, "S", "S"),
        tile("momentum_elbow", 0, 2, "S", "E"),
        tile("momentum_straight", 1, 2, "E", "E"),
        tile("momentum_elbow", 2, 2, "E", "N"),
        tile("elbow_pipe", 2, 1, "N", "W"),
      ];
      expect(dumpA).toHaveLength(LONG_WAY_ROUND.playerTrayDefIds.length);
      const rA = play(buildSchedule(dumpA));
      expect(rA.final.outcome).toBe("defeat");
      expect(rA.ticks).toBe(12);

      // Dump B: Elbow Pipe substituted into the lower-left corner + displaced Bend placed at the side.
      const dumpB: Tile[] = [
        LONG_ROAD[0],
        tile("elbow_pipe", 0, 2, "S", "E"),
        LONG_ROAD[2],
        LONG_ROAD[3],
        tile("momentum_elbow", 2, 2, "S", "E"),
      ];
      expect(dumpB).toHaveLength(LONG_WAY_ROUND.playerTrayDefIds.length);
      const rB = play(buildSchedule(dumpB));
      expect(rB.final.outcome).toBe("defeat");
      expect(rB.ticks).toBe(12);

      // Dump C: Elbow Pipe substituted into the lower-right corner + displaced Bend placed at the side.
      const dumpC: Tile[] = [
        LONG_ROAD[0],
        LONG_ROAD[1],
        tile("elbow_pipe", 1, 2, "E", "N"),
        LONG_ROAD[3],
        tile("momentum_elbow", 2, 2, "S", "E"),
      ];
      expect(dumpC).toHaveLength(LONG_WAY_ROUND.playerTrayDefIds.length);
      const rC = play(buildSchedule(dumpC));
      expect(rC.final.outcome).toBe("defeat");
      expect(rC.ticks).toBe(12);
    });

    it.each(["momentum_elbow", "momentum_straight"] as const)(
      "STRICT SINGLE-CARD DELETION: removing one %s from the Bin leaves ZERO winning roads",
      (removedCard) => {
        const reducedStock = { ...BIN_STOCK, [removedCard]: BIN_STOCK[removedCard] - 1 };
        const roads = enumerateRoads(true, reducedStock);
        expect(roads.length).toBeGreaterThan(0);
        for (const road of roads) {
          const r = play(buildSchedule(road));
          expect(r.final.outcome, `unexpected win without ${removedCard}: ${describeRoad(road)}`).toBe("defeat");
        }
      },
    );
  });
});
