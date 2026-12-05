import { describe, expect, it } from "vitest";
import { movePiece, placePiece, rotatePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { ENCORE } from "./l06_encore";

/** Generous horizon: every line here is decided by tick 21. */
const HORIZON = 40;
/** The locked Pulse Core sits at (0, 2) facing East: the whole player machine lives on row 2. */
const ROW = 2;
const EAST: Rotation = 1;
const NORTH: Rotation = 0;

type CombineEvent = Extract<TickEvent, { type: "combine" }>;

interface Placement {
  defId: string;
  x: number;
  /** Defaults to the Pulse Core's row. */
  y?: number;
  /** Defaults to East. */
  rot?: Rotation;
}

/** Every Bin card is a straight tile: each one goes on row 2, facing East (the Echo Frame's +IN at `x`). */
const at = (defId: string, x: number): Placement => ({ defId, x });
const R = (x: number) => at("momentum_straight", x);
const B = (x: number) => at("booster_coil", x);
const P = (x: number) => at("straight_pipe", x);
const E = (x: number) => at("echo_frame", x);
const C = (x: number) => at("rail_cannon", x);

function freshState(): CombatState {
  return createCombatState(ENCORE, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const y = p.y ?? ROW;
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, y, p.rot ?? EAST);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function pieceAt(state: CombatState, x: number) {
  const found = state.player.board.pieces.find((p) => p.y === ROW && p.x === x);
  if (!found) throw new Error(`No player piece at (${x},${ROW}) on turn ${state.turn}`);
  return found;
}

function moveTo(state: CombatState, fromX: number, toX: number): CombatState {
  const res = movePiece(state, PIECE_DEFS, pieceAt(state, fromX).instanceId, toX, ROW);
  if (!res.ok) throw new Error(`Cannot move (${fromX},${ROW}) → (${toX},${ROW}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

/** Rotates the piece at (x, ROW) by `steps` quarter turns clockwise (3 = East → North, 1 = North → East). */
function rotateAt(state: CombatState, x: number, steps: 1 | 3): CombatState {
  const res = rotatePiece(state, PIECE_DEFS, pieceAt(state, x).instanceId, steps);
  if (!res.ok) throw new Error(`Cannot rotate (${x},${ROW}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface Merge {
  tick: number;
  inputValues: number[];
  outputValue: number;
  x: number;
  y: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  /** Turn on which the last piece of the machine went down. */
  builtOnTurn: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  rivalShields: Array<{ tick: number; value: number; x: number; y: number }>;
  rivalMerges: Merge[];
  playerMerges: Merge[];
}

/**
 * Builds `machine` in order, as fast as 4 mana per turn allows, then lets it run. `actions[turn]` is
 * applied during that turn's action phase, after the build step. Turn `n` is followed by tick `n`.
 */
function play(machine: Placement[], actions: Record<number, (s: CombatState) => CombatState> = {}): RunLog {
  let state = freshState();
  const queue = [...machine];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    rivalHits: [],
    rivalShields: [],
    rivalMerges: [],
    playerMerges: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    while (queue.length > 0 && state.player.mana >= PIECE_DEFS[queue[0].defId].cost) {
      state = place(state, queue.shift()!);
      if (queue.length === 0) log.builtOnTurn = state.turn;
    }
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, ENCORE);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield" && e.side === "enemy") log.rivalShields.push({ tick, value: e.value, x: e.x, y: e.y });
      if (e.type === "combine") {
        const c = e as CombineEvent;
        const m = { tick, inputValues: [...c.inputValues].sort((a, b) => a - b), outputValue: c.outputValue, x: c.x, y: c.y };
        (c.side === "enemy" ? log.rivalMerges : log.playerMerges).push(m);
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

// ---------------------------------------------------------------------------
// Machines (row 2, Pulse Core at x=0 firing East)
// ---------------------------------------------------------------------------

/** Hint 3: Echo Frame [Booster] → Rail → Cannon = 2 → 4 → (merge + 2) 6 → 8 → 9. */
const INTENDED = [E(1), B(2), R(4), C(5)];
/** The bare lesson: Echo Frame [Booster] → Cannon = 8. */
const ECHO_BOOSTER = [E(1), B(2), C(4)];
/** The Rail BEFORE the frame: both merged orbs rode it, so its +1 counts twice: 3 → 5, merge 3 + 5 = 8 → 10. */
const RAIL_ECHO_BOOSTER = [R(1), E(2), B(3), C(5)];

/** Frameless ceiling: Pulse → Booster → Rail (2 → 4 → 5). */
const FRAMELESS_BR = [B(1), R(2), C(3)];
/** Frameless: Pulse → Rail → Booster (2 → 3 → 5; the Booster bleeds the streak). */
const FRAMELESS_RB = [R(1), B(2), C(3)];
/** Frameless: Pulse → Booster (4). */
const FRAMELESS_B = [B(1), C(2)];
/** Echo Frame [Pipe]: a merge with nothing to replay (2 + 2 = 4). */
const ECHO_PIPE = [E(1), P(2), C(4)];
/** Echo Frame [Rail]: 3 merges with 2 (5, no momentum after a merge) → Rail again 6. */
const ECHO_RAIL = [E(1), R(2), C(4)];
/** Echo Frame [Pipe] → Booster: the Booster outside the frame only rides once: 4 → 6. */
const ECHO_PIPE_BOOSTER = [E(1), P(2), B(4), C(5)];

/** Every static machine the Bin can build on the Pulse Core's row (each ends in the Rail Cannon). */
function allStaticMachines(): Placement[][] {
  const machines: Placement[][] = [];
  const inventory: Record<string, number> = { momentum_straight: 1, booster_coil: 1, straight_pipe: 1, echo_frame: 1 };
  const singles = ["momentum_straight", "booster_coil", "straight_pipe"];
  const lastX = ENCORE.boardWidth - 1;
  const grow = (x: number, parts: Placement[]) => {
    if (x > lastX) return;
    machines.push([...parts, C(x)]);
    for (const defId of singles) {
      if (inventory[defId] === 0) continue;
      inventory[defId]--;
      grow(x + 1, [...parts, at(defId, x)]);
      inventory[defId]++;
    }
    // Echo Frame: +IN at x, socket at x+1, exit cap at x+2 (an empty socket carries nothing).
    if (inventory.echo_frame > 0 && x + 3 <= lastX) {
      inventory.echo_frame--;
      for (const defId of singles) {
        if (inventory[defId] === 0) continue;
        inventory[defId]--;
        grow(x + 3, [...parts, E(x), at(defId, x + 1)]);
        inventory[defId]++;
      }
      inventory.echo_frame++;
    }
  };
  grow(1, []);
  return machines;
}

const label = (m: Placement[]) => m.map((p) => `${p.defId}@${p.x}`).join(" ");

/** Player-built twins of each rival piece used here (same physical module, pre-rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_momentum_straight: "momentum_straight",
  enemy_conduit: "straight_pipe",
  enemy_adder: "booster_coil",
  enemy_elbow: "elbow_pipe",
  enemy_combiner: "combiner",
  enemy_cannon: "rail_cannon",
  enemy_barrier: "aegis_clamp",
};

/** Every loser is ground down by the ninth 4-hit on tick 21 (9 × 4 = 36 = the player's HP). */
function expectLosesOnTick21(r: RunLog, enemyHpLeft: number) {
  expect(r.final.outcome).toBe("defeat");
  expect(r.ticks).toBe(21);
  expect(r.final.player.hp).toBe(0);
  expect(r.final.enemy.hp).toBe(enemyHpLeft);
}

/** Every one of these lines bounces on every beat: Call & Response never loses a point. */
function expectBouncesAndLoses(r: RunLog) {
  expect(r.playerHits.length).toBeGreaterThan(0);
  for (const h of r.playerHits) expect(h.hpLoss, `tick ${h.tick}: ${h.raw}`).toBe(0);
  expectLosesOnTick21(r, 6);
}

describe("Arc 2 · L6 Encore", () => {
  it("is tagged as the sixth Arc 2 level: an intro on a 6×4 board with 3 progressive hints", () => {
    expect(ENCORE.id).toBe("arc2-06-encore");
    expect(ENCORE.name).toBe("Encore");
    expect(ENCORE.arcId).toBe("arc-2");
    expect(ENCORE.levelIndex).toBe(6);
    expect(ENCORE.levelKind).toBe("intro");
    expect([ENCORE.boardWidth, ENCORE.boardHeight]).toEqual([6, 4]);
    expect(ENCORE.scriptedEvents).toEqual([]);
    expect([ENCORE.playerMaxHp, ENCORE.enemyMaxHp, ENCORE.playerMaxMana]).toEqual([36, 6, 4]);
    expect(ENCORE.hints).toHaveLength(3);
    for (const hint of ENCORE.hints ?? []) expect(hint.length).toBeGreaterThan(40);
  });

  describe("legality", () => {
    it("starts from ONLY a locked Pulse Core at (0, 2) firing East", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(1);
      expect(s.player.board.pieces[0]).toMatchObject({ defId: "pulse_core", x: 0, y: ROW, rotation: EAST, locked: true });
      expect(PIECE_DEFS.pulse_core.cells[0].producer).toMatchObject({ cadence: 2, value: 2 });
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(ENCORE.enemyInitialPieces.length);
    });

    it("curates a 5-card Bin: Echo Frame, Booster, Momentum Rail, decoy pipe, cannon — nothing else", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(
        ["echo_frame", "booster_coil", "momentum_straight", "straight_pipe", "rail_cannon"].sort(),
      );
      for (const banned of [
        "overclock_arm",
        "doubler",
        "flywheel_base",
        "cryo_rail",
        "combiner",
        "shuttle_doubler",
        "elbow_pipe",
        "momentum_elbow",
        "momentum_bar",
        "pulse_core",
        "heavy_core",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds Call & Response from real rivalTwin hardware — a Combiner, and NO Echo Frame (non-spoiler)", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = ENCORE.enemyInitialPieces.map((p) => p.defId);
      for (const banned of [
        "enemy_echo_frame",
        "enemy_overclock_arm",
        "enemy_multiplier",
        "enemy_core_doubler",
        "enemy_flywheel_base",
        "enemy_cryo",
        "enemy_boost_cryo",
      ]) {
        expect(used, banned).not.toContain(banned);
      }
      expect(used.filter((id) => id === "enemy_combiner")).toHaveLength(1);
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

    it("the hint-3 rig is a straight 6-cell row (Pulse + 5 tiles), costs 8 mana: two full turns", () => {
      expect(INTENDED.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0)).toBe(8);
      const r = play(INTENDED);
      const s = r.final;
      const frame = s.player.board.pieces.find((p) => p.defId === "echo_frame")!;
      // The frame's +IN at x=1, its exit cap at x=3, its open socket at x=2 (holding the Booster).
      expect(frame).toMatchObject({ x: 1, y: ROW, rotation: EAST });
      expect(s.player.board.pieces.find((p) => p.x === 2 && p.y === ROW)?.defId).toBe("booster_coil");
      expect(s.player.board.pieces.find((p) => p.x === 5 && p.y === ROW)?.defId).toBe("rail_cannon");
    });
  });

  describe("Call & Response's machine (static, every beat readable)", () => {
    const r = play([]); // passive: watch the rival run until it wins on tick 21

    it("walls off EVERY tick from tick 3 with ⛨ 6: Wall A on odd ticks, Wall B on even ticks", () => {
      expect(r.rivalShields.map((s) => s.tick)).toEqual(Array.from({ length: 19 }, (_, i) => i + 3)); // 3 … 21
      for (const s of r.rivalShields) {
        expect(s, `tick ${s.tick}`).toMatchObject(s.tick % 2 === 1 ? { value: 6, x: 4, y: 0 } : { value: 6, x: 5, y: 1 });
      }
    });

    it("Call and Response MERGE in its Combiner every even tick (2 + 2 = 4) in plain sight", () => {
      expect(r.rivalMerges).toEqual(
        [4, 6, 8, 10, 12, 14, 16, 18, 20].map((tick) => ({ tick, inputValues: [2, 2], outputValue: 4, x: 3, y: 2 })),
      );
    });

    it("… and its cannon hits for 4 on every odd tick from 5: 36 HP gone on tick 21", () => {
      expect(r.rivalHits).toEqual(
        [5, 7, 9, 11, 13, 15, 17, 19, 21].map((tick) => ({ tick, raw: 4, blocked: 0, hpLoss: 4 })),
      );
      expectLosesOnTick21(r, 6);
    });
  });

  describe("losing lines", () => {
    it.each([
      ["Pulse → Booster (4)", FRAMELESS_B, 4],
      ["Pulse → Booster → Rail (5, the frameless ceiling)", FRAMELESS_BR, 5],
      ["Pulse → Rail → Booster (5: the Booster bleeds the streak)", FRAMELESS_RB, 5],
      ["Echo Frame [Pipe] (2 + 2 = 4: nothing worth replaying)", ECHO_PIPE, 4],
      ["Echo Frame [Rail] (3 + 2 = 5 → Rail 6: a merge has no momentum)", ECHO_RAIL, 6],
      ["Echo Frame [Pipe] → Booster (4 → 6: the Booster only rides once)", ECHO_PIPE_BOOSTER, 6],
    ] as const)("%s bounces off ⛨ 6 on every beat and loses on tick 21", (_label, machine, value) => {
      const r = play(machine);
      for (const h of r.playerHits) expect(h.raw, `tick ${h.tick}`).toBe(value);
      expectBouncesAndLoses(r);
    });

    it("the Echo Frame really does merge in the losing Echo[Pipe] line too — the Booster is what makes it count", () => {
      const r = play(ECHO_PIPE);
      expect(r.playerMerges.slice(0, 3)).toEqual(
        [5, 9, 13].map((tick) => ({ tick, inputValues: [2, 2], outputValue: 4, x: 1, y: ROW })),
      );
    });

    /**
     * BOOSTER REPLAY micro: one Booster ridden twice by the same orb (B R B = 2 → 4 → 5 → 7) with ZERO
     * Echo Frame. Orb 1 rides the Booster at x=1 on tick 3; on turn 5 (orb 1 on the Rail) the spent
     * Booster is moved to x=3 and boosts orb 1 again on tick 5. On turn 7 (orb 1 gone into the Cannon)
     * it goes back to x=1 for orb 3; orbs 2, 4 … spill on the empty tile. One Booster serves every
     * OTHER Pulse orb, so the 7 lands every 4 ticks for 1 point.
     */
    function boosterReplay(rotateNorth: boolean): Record<number, (s: CombatState) => CombatState> {
      const acts: Record<number, (s: CombatState) => CombatState> = {};
      for (let k = 0; k < 16; k += 4) {
        acts[5 + k] = (s) => moveTo(s, 1, 3);
        if (rotateNorth) {
          acts[6 + k] = (s) => rotateAt(s, 3, 3);
          acts[7 + k] = (s) => rotateAt(moveTo(s, 3, 1), 1, 1);
        } else {
          acts[7 + k] = (s) => moveTo(s, 3, 1);
        }
      }
      return acts;
    }

    it("BOOSTER REPLAY straight down the row (7 on ticks 6, 10, 14, 18) pokes 1 a shot: 4 of 6 HP, loses on tick 21", () => {
      const r = play([B(1), R(2), C(4)], boosterReplay(false));
      expect(r.playerMerges).toEqual([]);
      expect(r.playerHits).toEqual([6, 10, 14, 18].map((tick) => ({ tick, raw: 7, blocked: 6, hpLoss: 1 })));
      expectLosesOnTick21(r, 2);
    });

    it("BOOSTER REPLAY turned North (while loaded) into a Rail Cannon at (3,1) lands on the very same ticks — loses", () => {
      const r = play([B(1), R(2), { defId: "rail_cannon", x: 3, y: 1, rot: NORTH }], boosterReplay(true));
      expect(r.playerHits).toEqual([6, 10, 14, 18].map((tick) => ({ tick, raw: 7, blocked: 6, hpLoss: 1 })));
      expectLosesOnTick21(r, 2);
    });
  });

  describe("winning lines", () => {
    it("Echo Frame [Booster] → Cannon: 2 → 4, merge with the next 2 → 6 → 8 every 4 ticks — wins on tick 16 at 12 HP", () => {
      const r = play(ECHO_BOOSTER);
      // The returning 4 meets a fresh 2 at +IN (x=1) every lap.
      expect(r.playerMerges).toEqual(
        [5, 9, 13].map((tick) => ({ tick, inputValues: [2, 4], outputValue: 6, x: 1, y: ROW })),
      );
      expect(r.playerHits).toEqual([8, 12, 16].map((tick) => ({ tick, raw: 8, blocked: 6, hpLoss: 2 })));
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([16, 12, 0]);
    });

    it("hint 3's Echo Frame [Booster] → Rail → Cannon: 9 on ticks 9 and 13 — wins on tick 13 at 16 HP", () => {
      const r = play(INTENDED);
      expect(r.playerMerges.slice(0, 2)).toEqual(
        [5, 9].map((tick) => ({ tick, inputValues: [2, 4], outputValue: 6, x: 1, y: ROW })),
      );
      expect(r.playerHits).toEqual([9, 13].map((tick) => ({ tick, raw: 9, blocked: 6, hpLoss: 3 })));
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([13, 16, 0]);
      expect(r.ticks).toBeGreaterThanOrEqual(10);
      expect(r.ticks).toBeLessThanOrEqual(18);
    });

    it("the Rail BEFORE the frame is counted twice by the merge (3 → 5, 3 + 5 = 8 → 10): also tick 13 at 16 HP", () => {
      const r = play(RAIL_ECHO_BOOSTER);
      expect(r.playerMerges[0]).toEqual({ tick: 6, inputValues: [3, 5], outputValue: 8, x: 2, y: ROW });
      // 4 through the ⛨ 6, then the last 2 HP (the rest is overkill).
      expect(r.playerHits).toEqual([
        { tick: 9, raw: 10, blocked: 6, hpLoss: 4 },
        { tick: 13, raw: 10, blocked: 6, hpLoss: 2 },
      ]);
      expect([r.final.outcome, r.ticks, r.final.player.hp]).toEqual(["victory", 13, 16]);
    });

    it("hint 3, played literally (turn 1: Echo Frame + Rail; turn 2: Booster in the socket + Cannon), wins on tick 13 at 16 HP", () => {
      let s = freshState();
      s = place(s, E(1));
      s = place(s, R(4));
      expect(s.player.mana).toBe(0);
      s = stepTick(s, PIECE_DEFS, ENCORE).nextState;
      s = place(s, B(2));
      s = place(s, C(5));
      expect(s.player.mana).toBe(0);
      let ticks = 1;
      while (s.outcome === "ongoing" && ticks < HORIZON) {
        s = stepTick(s, PIECE_DEFS, ENCORE).nextState;
        ticks++;
      }
      expect(s.outcome).toBe("victory");
      expect(ticks).toBe(13);
      expect([s.player.hp, s.enemy.hp]).toEqual([16, 0]);
    });

    it("of every static machine the Bin can build, EVERY winner fields the Echo Frame AND the Booster", () => {
      const machines = allStaticMachines();
      expect(machines.length).toBeGreaterThan(30);
      const winners: string[] = [];
      let bestFrameless = 0;
      for (const machine of machines) {
        const r = play(machine);
        const framed = machine.some((p) => p.defId === "echo_frame");
        const boosted = machine.some((p) => p.defId === "booster_coil");
        if (!framed) {
          for (const h of r.playerHits) {
            bestFrameless = Math.max(bestFrameless, h.raw);
            expect(h.hpLoss, `${label(machine)} @ tick ${h.tick}`).toBe(0);
          }
        }
        if (r.final.outcome !== "victory") {
          expect([r.final.outcome, r.ticks], label(machine)).toEqual(["defeat", 21]);
          continue;
        }
        winners.push(label(machine));
        expect(framed && boosted, label(machine)).toBe(true);
        expect(r.ticks, label(machine)).toBeGreaterThanOrEqual(13);
        expect(r.ticks, label(machine)).toBeLessThanOrEqual(17);
        expect(r.final.player.hp, label(machine)).toBeGreaterThanOrEqual(8);
      }
      expect(bestFrameless).toBe(5);
      expect(winners.sort()).toEqual(
        [
          // 9 / 10 / 10 → tick 13, 16 HP
          INTENDED,
          RAIL_ECHO_BOOSTER,
          [B(1), E(2), R(3), C(5)],
          // 8 every 4 ticks → tick 16, 12 HP
          ECHO_BOOSTER,
          // 8s one cell further → tick 17, 8 HP
          [E(1), B(2), P(4), C(5)],
          [P(1), E(2), B(3), C(5)],
          [B(1), E(2), P(3), C(5)],
          [E(1), R(2), B(4), C(5)],
        ]
          .map(label)
          .sort(),
      );
    });
  });
});
