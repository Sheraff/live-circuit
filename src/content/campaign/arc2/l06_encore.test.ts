import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { ENCORE } from "./l06_encore";

/** Generous horizon: every line here is decided by tick 19. */
const HORIZON = 40;
/** The locked Heavy Core sits at (0, 2) facing East: the whole player machine lives on row 2. */
const ROW = 2;
const EAST: Rotation = 1;
const NORTH: Rotation = 0;
const SOUTH: Rotation = 2;

type TransformEvent = Extract<TickEvent, { type: "transform" }>;
type CombineEvent = Extract<TickEvent, { type: "combine" }>;

interface Placement {
  defId: string;
  x: number;
  /** Defaults to the Heavy Core's row. */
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

function removeAt(state: CombatState, x: number): CombatState {
  const res = removePiece(state, PIECE_DEFS, pieceAt(state, x).instanceId);
  if (!res.ok) throw new Error(`Cannot remove (${x},${ROW}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

/** Rotates the piece at (x, ROW) by `steps` quarter turns clockwise (3 = East → North, 1 = East → South). */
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

interface RunLog {
  final: CombatState;
  ticks: number;
  /** Turn on which the last piece of the machine went down. */
  builtOnTurn: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  rivalShields: Array<{ tick: number; value: number; x: number; y: number }>;
  rivalMerges: Array<{ tick: number; inputValues: number[]; outputValue: number; x: number; y: number }>;
  /** Player momentum transforms (`x` = the Rail that fired). */
  momentum: Array<{ tick: number; from: number; to: number; streak: number; x: number; orbId: number }>;
  playerEchoes: Array<{ tick: number; value: number }>;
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
    momentum: [],
    playerEchoes: [],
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
      if (e.type === "combine" && e.side === "enemy") {
        const c = e as CombineEvent;
        log.rivalMerges.push({ tick, inputValues: [...c.inputValues].sort((a, b) => a - b), outputValue: c.outputValue, x: c.x, y: c.y });
      }
      if (e.type === "transform" && e.side === "player" && (e as TransformEvent).momentumStreak !== undefined) {
        const t = e as TransformEvent;
        log.momentum.push({ tick, from: t.fromValue, to: t.toValue, streak: t.momentumStreak!, x: t.x, orbId: t.orbId });
      }
      if (e.type === "wrapper_echo" && e.side === "player") log.playerEchoes.push({ tick, value: e.value });
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

// ---------------------------------------------------------------------------
// Machines (row 2, Heavy Core at x=0 firing East)
// ---------------------------------------------------------------------------

/** The intended rig: Rail → Echo Frame [Rail] → Rail → Cannon = 3 → 4 → 6 → (hop) → 9 → 13. */
const INTENDED = [R(1), E(2), R(3), R(5), C(6)];
/** The other two seatings of three Rails around the frame: the same 13 on the same beat. */
const ECHO_FIRST = [E(1), R(2), R(4), R(5), C(6)];
const ECHO_LAST = [R(1), R(2), E(3), R(4), C(6)];

/** Frameless: three contiguous Rails (3 → 4 → 6 → 9), lands on ≡ 1. */
const FRAMELESS_9 = [R(1), R(2), R(3), C(4)];
/** Frameless ceiling: three Rails + Booster (3 → 4 → 6 → 9 → 11), lands on ≡ 2 — the echo beat. */
const FRAMELESS_11 = [R(1), R(2), R(3), B(4), C(5)];
/** Frameless ceiling padded to the end of the row (Booster first, decoy pipe last): 11 on ≡ 0. */
const FRAMELESS_11_LONG = [B(1), R(2), R(3), R(4), P(5), C(6)];
/** Copying the rival's front row: Echo Frame [Booster] → Cannon. No partner orb to merge with: 7. */
const ECHO_BOOSTER = [E(1), B(2), C(4)];
/** Echo Frame [Booster] plus the Rails after it: 7 → 8 → 10. */
const ECHO_BOOSTER_RAILS = [E(1), B(2), R(4), R(5), C(6)];

/** Every static machine the Bin can build on the Heavy Core's row (each ends in the Rail Cannon). */
function allStaticMachines(): Placement[][] {
  const machines: Placement[][] = [];
  const inventory: Record<string, number> = {
    momentum_straight: 3,
    booster_coil: 1,
    straight_pipe: 1,
    echo_frame: 1,
  };
  const singles = ["momentum_straight", "booster_coil", "straight_pipe"];
  const grow = (x: number, parts: Placement[]) => {
    if (x > 6) return;
    machines.push([...parts, C(x)]);
    for (const defId of singles) {
      if (inventory[defId] === 0) continue;
      inventory[defId]--;
      grow(x + 1, [...parts, at(defId, x)]);
      inventory[defId]++;
    }
    if (inventory.echo_frame > 0 && x + 2 <= 6) {
      inventory.echo_frame--;
      // Socket: empty, or any single tile still in hand.
      grow(x + 3, [...parts, E(x)]);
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

/** The first Heavy orb's momentum ride, one `[tick, from, to, streak, x of the Rail]` per rail pass. */
function firstOrbRide(r: RunLog): Array<[number, number, number, number, number]> {
  const firstOrb = r.momentum[0].orbId;
  return r.momentum.filter((m) => m.orbId === firstOrb).map((m) => [m.tick, m.from, m.to, m.streak, m.x]);
}

const label = (m: Placement[]) => m.map((p) => `${p.defId}@${p.x}`).join(" ");

/** Player-built twins of each rival piece used here (same physical module, pre-rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_heavy_emitter: "heavy_core",
  enemy_emitter: "pulse_core",
  enemy_momentum_straight: "momentum_straight",
  enemy_conduit: "straight_pipe",
  enemy_adder: "booster_coil",
  enemy_elbow: "elbow_pipe",
  enemy_echo_frame: "echo_frame",
  enemy_cannon: "rail_cannon",
  enemy_barrier: "aegis_clamp",
};

/** Every loser is ground down by the fourth 8-hit on tick 19 (4 × 8 = 32 = the player's HP). */
function expectLosesOnTick19(r: RunLog, enemyHpLeft: number) {
  expect(r.final.outcome).toBe("defeat");
  expect(r.ticks).toBe(19);
  expect(r.final.player.hp).toBe(0);
  expect(r.final.enemy.hp).toBe(enemyHpLeft);
}

/** Every one of these lines bounces on every beat: Call & Response never loses a point. */
function expectBouncesAndLoses(r: RunLog) {
  expect(r.playerHits.length).toBeGreaterThan(0);
  for (const h of r.playerHits) expect(h.hpLoss, `tick ${h.tick}: ${h.raw}`).toBe(0);
  expectLosesOnTick19(r, 6);
}

describe("Arc 2 · L6 Encore", () => {
  it("is tagged as the sixth Arc 2 level: an intro on a 7×4 board with 3 progressive hints", () => {
    expect(ENCORE.id).toBe("arc2-06-encore");
    expect(ENCORE.name).toBe("Encore");
    expect(ENCORE.arcId).toBe("arc-2");
    expect(ENCORE.levelIndex).toBe(6);
    expect(ENCORE.levelKind).toBe("intro");
    expect([ENCORE.boardWidth, ENCORE.boardHeight]).toEqual([7, 4]);
    expect(ENCORE.scriptedEvents).toEqual([]);
    expect([ENCORE.playerMaxHp, ENCORE.enemyMaxHp, ENCORE.playerMaxMana]).toEqual([32, 6, 4]);
    expect(ENCORE.hints).toHaveLength(3);
  });

  describe("legality", () => {
    it("starts from ONLY a locked Heavy Core at (0, 2) firing East", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(1);
      expect(s.player.board.pieces[0]).toMatchObject({ defId: "heavy_core", x: 0, y: ROW, rotation: EAST, locked: true });
      expect(PIECE_DEFS.heavy_core.cells[0].producer).toMatchObject({ cadence: 3, value: 3 });
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(ENCORE.enemyInitialPieces.length);
    });

    it("curates a 7-card Bin: Echo Frame, 3 Rails, Booster, decoy pipe, cannon — NO Bend, core, Shuttle or Combiner", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(
        [
          "echo_frame",
          "momentum_straight",
          "momentum_straight",
          "momentum_straight",
          "booster_coil",
          "straight_pipe",
          "rail_cannon",
        ].sort(),
      );
      for (const banned of [
        "pulse_core",
        "heavy_core",
        "momentum_elbow",
        "momentum_bar",
        "shuttle_doubler",
        "combiner",
        "overclock_arm",
        "doubler",
        "aegis_clamp",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds Call & Response strictly from real rivalTwin hardware, including a real Echo Frame", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = ENCORE.enemyInitialPieces.map((p) => p.defId);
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

    it("the intended rig is a 7-cell straight (Heavy + 6 tiles), costs 8 mana and is live by turn 2", () => {
      const r = play(INTENDED);
      expect(INTENDED.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0)).toBe(8);
      expect(r.builtOnTurn).toBe(2);
      const s = r.final;
      const frame = s.player.board.pieces.find((p) => p.defId === "echo_frame")!;
      // The frame's +IN at x=2, its exit cap at x=4, its open socket at x=3 (holding the middle Rail).
      expect(frame).toMatchObject({ x: 2, y: ROW, rotation: EAST });
      expect(s.player.board.pieces.find((p) => p.x === 3 && p.y === ROW)?.defId).toBe("momentum_straight");
      expect(s.player.board.pieces.find((p) => p.x === 6 && p.y === ROW)?.defId).toBe("rail_cannon");
    });
  });

  describe("Call & Response's machine (static, every beat readable)", () => {
    const r = play([]); // passive: watch the rival run until it wins on tick 19

    it("walls off EVERY tick from tick 4: ⛨ 11 on ≡ 1 and ≡ 2, ⛨ 13 (four rail passes) on ≡ 0", () => {
      const ticks = r.rivalShields.map((s) => s.tick);
      expect(ticks).toEqual(Array.from({ length: 16 }, (_, i) => i + 4)); // 4 … 19, exactly one wall per tick
      for (const s of r.rivalShields) {
        if (s.tick % 3 === 0) expect(s, `tick ${s.tick}`).toMatchObject({ value: 13, x: 5, y: 0 });
        if (s.tick % 3 === 1) expect(s, `tick ${s.tick}`).toMatchObject({ value: 11, x: 6, y: 1 });
        if (s.tick % 3 === 2) expect(s, `tick ${s.tick}`).toMatchObject({ value: 11, x: 6, y: 3 });
      }
    });

    it("its front-row Echo Frame MERGES at +IN every lap (boosted 4 + fresh 2 = 6) in plain sight", () => {
      expect(r.rivalMerges).toEqual(
        [4, 8, 12, 16].map((tick) => ({ tick, inputValues: [2, 4], outputValue: 6, x: 1, y: 3 })),
      );
    });

    it("… and its cannon hits for 8 (2 → 4, merge 6 → 8) on ticks 7, 11, 15, 19: 32 HP gone on tick 19", () => {
      expect(r.rivalHits).toEqual([7, 11, 15, 19].map((tick) => ({ tick, raw: 8, blocked: 0, hpLoss: 8 })));
    });
  });

  describe("losing lines", () => {
    it("passive play (just the Heavy Core) loses on tick 19", () => {
      expectLosesOnTick19(play([]), 6);
    });

    it("frameless 3 Rails (9) bounces off ⛨ 11 on ticks 7, 10, 13 … and loses", () => {
      const r = play(FRAMELESS_9);
      expect(r.playerHits.slice(0, 3)).toEqual([7, 10, 13].map((tick) => ({ tick, raw: 9, blocked: 9, hpLoss: 0 })));
      expectBouncesAndLoses(r);
    });

    it("frameless 3 Rails + Booster (11, the frameless ceiling) bounces off ⛨ 11 on the echo beat and loses", () => {
      const r = play(FRAMELESS_11);
      expect(firstOrbRide(r).map(([tick, from, to, streak]) => [tick, from, to, streak])).toEqual([
        [4, 3, 4, 1],
        [5, 4, 6, 2],
        [6, 6, 9, 3],
      ]);
      expect(r.playerHits.slice(0, 3)).toEqual([8, 11, 14].map((tick) => ({ tick, raw: 11, blocked: 11, hpLoss: 0 })));
      expectBouncesAndLoses(r);
    });

    it("the same 11 padded to the end of the row (Booster first, decoy pipe) bounces off ⛨ 13 and loses", () => {
      const r = play(FRAMELESS_11_LONG);
      expect(r.playerHits.slice(0, 3)).toEqual([9, 12, 15].map((tick) => ({ tick, raw: 11, blocked: 11, hpLoss: 0 })));
      expectBouncesAndLoses(r);
    });

    it("Echo Frame [Booster] (7, copying the rival's front row — but the Heavy has no partner to merge) loses", () => {
      const r = play(ECHO_BOOSTER);
      expect(r.playerEchoes[0]).toEqual({ tick: 6, value: 5 });
      expect(r.playerHits.slice(0, 2)).toEqual([9, 12].map((tick) => ({ tick, raw: 7, blocked: 7, hpLoss: 0 })));
      expectBouncesAndLoses(r);
    });

    it("Echo Frame [Booster] → Rail → Rail (7 → 8 → 10) bounces off ⛨ 11 on the echo beat and loses", () => {
      const r = play(ECHO_BOOSTER_RAILS);
      expect(r.playerHits.slice(0, 2)).toEqual([11, 14].map((tick) => ({ tick, raw: 10, blocked: 10, hpLoss: 0 })));
      expectBouncesAndLoses(r);
    });

    /**
     * BOOSTER REPLAY micros: one Booster ridden twice by the same orb (B R R R B = 3 → 5 → 6 → 8 → 11
     * → 13) with ZERO Echo Frame. Orb 1 rides the Booster at x=1 on tick 4; on turn 6 (orb 1 on the
     * first Rail) the spent Booster is moved to x=5 and boosts orb 1 again on tick 8. Optionally it is
     * then turned (while loaded, on turn 9) North or South into a Rail Cannon off the row — directly,
     * or through the decoy pipe — to shift the 13 onto another beat. On turn 10 it goes back to x=1
     * (facing East) for orb 3, ahead again on turn 12, and so on; orbs 2, 4 … spill on the empty tile.
     *
     * The single Booster can only serve every OTHER Heavy orb (it is still holding orb n+1 at x=1 when
     * orb n needs it at x=5), so a replayed 13 fires every 6 ticks: at most two shots (2 + 2 = 4 even
     * through ⛨ 11) before the fourth 8-hit on tick 19. The Echo[Rail] rig fires 13 every 3 ticks.
     */
    function boosterReplay(turnSteps: 1 | 3 | null): Record<number, (s: CombatState) => CombatState> {
      const acts: Record<number, (s: CombatState) => CombatState> = {};
      for (const k of [0, 6, 12]) {
        acts[6 + k] = (s) => moveTo(s, 1, 5);
        if (turnSteps === null) {
          acts[10 + k] = (s) => moveTo(s, 5, 1);
        } else {
          acts[9 + k] = (s) => rotateAt(s, 5, turnSteps);
          acts[10 + k] = (s) => rotateAt(moveTo(s, 5, 1), 1, turnSteps === 1 ? 3 : 1);
        }
      }
      return acts;
    }
    const REPLAY_RAILS = [B(1), R(2), R(3), R(4)];

    it("BOOSTER REPLAY straight down the row: 13 on ticks 9, 15 (≡ 0) hits Wall A's ⛨ 13 and loses", () => {
      const r = play([...REPLAY_RAILS, C(6)], boosterReplay(null));
      expect(r.playerHits).toEqual([9, 15].map((tick) => ({ tick, raw: 13, blocked: 13, hpLoss: 0 })));
      expectBouncesAndLoses(r);
    });

    it("BOOSTER REPLAY turned North into a Rail Cannon at (5,1): the cannon fires on arrival, still ≡ 0 — loses", () => {
      const r = play([...REPLAY_RAILS, { defId: "rail_cannon", x: 5, y: 1, rot: NORTH }], boosterReplay(3));
      expect(r.playerHits).toEqual([9, 15].map((tick) => ({ tick, raw: 13, blocked: 13, hpLoss: 0 })));
      expectBouncesAndLoses(r);
    });

    it("BOOSTER REPLAY turned South into a Rail Cannon at (5,3): same ≡ 0 beat — loses", () => {
      const r = play([...REPLAY_RAILS, { defId: "rail_cannon", x: 5, y: 3, rot: SOUTH }], boosterReplay(1));
      expect(r.playerHits).toEqual([9, 15].map((tick) => ({ tick, raw: 13, blocked: 13, hpLoss: 0 })));
      expectBouncesAndLoses(r);
    });

    it("BOOSTER REPLAY turned North through the pipe (5,1) into a Rail Cannon at (5,0): pierces ⛨ 11 on ticks 10, 16 but only 2 + 2 — loses on tick 19", () => {
      const r = play(
        [
          ...REPLAY_RAILS,
          { defId: "straight_pipe", x: 5, y: 1, rot: NORTH },
          { defId: "rail_cannon", x: 5, y: 0, rot: NORTH },
        ],
        boosterReplay(3),
      );
      expect(r.playerEchoes).toEqual([]);
      // One shot every 6 ticks, ≡ 1 (Wall B's ⛨ 11): 2 + 2 = 4 of the rival's 6 HP before tick 19.
      expect(r.playerHits).toEqual([10, 16].map((tick) => ({ tick, raw: 13, blocked: 11, hpLoss: 2 })));
      expectLosesOnTick19(r, 2);
    });

    it("converting the 11 line into the Echo rig only after it bounces (tick 8) is one shot too late: loses on tick 19", () => {
      // R R R B C(5). Turn 9: lift the 2nd Rail, the Booster and the Cannon; the Echo Frame drops over
      // x=2..4 with the 3rd Rail already sitting in its socket; Rail + Cannon finish the row.
      const r = play(FRAMELESS_11, {
        9: (s) => {
          let t = removeAt(s, 2);
          t = removeAt(t, 4);
          t = removeAt(t, 5);
          return place(t, E(2));
        },
        10: (s) => place(place(s, R(5)), C(6)),
      });
      expect(r.playerHits[0]).toEqual({ tick: 8, raw: 11, blocked: 11, hpLoss: 0 });
      // The converted rig's first 13 lands on tick 17; its second (tick 20) comes after the 4th 8-hit.
      expect(r.playerHits.filter((h) => h.hpLoss > 0)).toEqual([{ tick: 17, raw: 13, blocked: 11, hpLoss: 2 }]);
      expectLosesOnTick19(r, 4);
    });

    it("RAIL LEAPFROG micro (re-seating a spent Rail ahead of the orb) is unsettled: no 4th rail pass", () => {
      // R R R B C, then on turn 6 (orb 1 resting on the 3rd Rail) the 1st Rail is moved to x=4 in
      // place of the Booster. A moved Momentum tile is a plain pipe for that tick: 9 stays 9.
      const r = play([R(1), R(2), R(3), C(5)], { 7: (s) => moveTo(s, 1, 4) });
      const firstOrb = r.playerHits[0];
      expect(firstOrb.raw).toBeLessThanOrEqual(11);
      expect(firstOrb.hpLoss).toBe(0);
      expect(r.final.outcome).toBe("defeat");
    });
  });

  describe("winning lines", () => {
    it("Rail → Echo Frame [Rail] → Rail → Cannon: 3 → 4 → 6 → (hop) → 9 → 13 pierces ⛨ 11 every 3 ticks, wins on tick 17 at 8 HP", () => {
      const r = play(INTENDED);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(17);
      expect(r.ticks).toBeGreaterThanOrEqual(10);
      expect(r.ticks).toBeLessThanOrEqual(17);
      expect(r.final.enemy.hp).toBe(0);
      expect(r.final.player.hp).toBe(8);
      // The streak survives the hop: FOUR rail passes from three Rails (the socket Rail rides twice).
      expect(firstOrbRide(r)).toEqual([
        [4, 3, 4, 1, 1],
        [6, 4, 6, 2, 3],
        [8, 6, 9, 3, 3],
        [10, 9, 13, 4, 5],
      ]);
      // The hop: the orb leaves the exit cap (x=4) with 6 on its streak and lands back on +IN (x=2).
      expect(r.playerEchoes[0]).toEqual({ tick: 7, value: 6 });
      // 13 lands on the ≡ 2 beat, EVERY Heavy orb, through Wall C's ⛨ 11: 2 + 2 + 2.
      expect(r.playerHits).toEqual([11, 14, 17].map((tick) => ({ tick, raw: 13, blocked: 11, hpLoss: 2 })));
      expect(r.rivalHits.map((h) => [h.tick, h.hpLoss])).toEqual([
        [7, 8],
        [11, 8],
        [15, 8],
      ]);
    });

    it.each([
      ["Echo Frame first: E[R] → R → R", ECHO_FIRST],
      ["Echo Frame last: R → R → E[R]", ECHO_LAST],
    ] as const)("%s is the same 13 on the same beat: wins on tick 17 at 8 HP", (_label, machine) => {
      const r = play(machine);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(17);
      expect(r.final.player.hp).toBe(8);
      expect(r.playerHits).toEqual([11, 14, 17].map((tick) => ({ tick, raw: 13, blocked: 11, hpLoss: 2 })));
      expect(firstOrbRide(r).map(([, , to, streak]) => [to, streak])).toEqual([
        [4, 1],
        [6, 2],
        [9, 3],
        [13, 4],
      ]);
    });

    it("hint 3, played literally (turn 1: Rail + Echo Frame; turn 2: socket Rail, last Rail, Cannon), wins on tick 17", () => {
      let s = freshState();
      s = place(s, R(1));
      s = place(s, E(2));
      expect(s.player.mana).toBe(0);
      s = stepTick(s, PIECE_DEFS, ENCORE).nextState;
      s = place(s, R(3));
      s = place(s, R(5));
      s = place(s, C(6));
      expect(s.player.mana).toBe(0);
      let ticks = 1;
      while (s.outcome === "ongoing" && ticks < HORIZON) {
        s = stepTick(s, PIECE_DEFS, ENCORE).nextState;
        ticks++;
      }
      expect(s.outcome).toBe("victory");
      expect(ticks).toBe(17);
      expect([s.player.hp, s.enemy.hp]).toEqual([8, 0]);
    });

    it("of every static machine the Bin can build, exactly the 3 'Rails around an Echo[Rail]' 13s win", () => {
      const machines = allStaticMachines();
      expect(machines.length).toBeGreaterThan(100);
      const winners: string[] = [];
      let bestFrameless = 0;
      for (const machine of machines) {
        const r = play(machine);
        const framed = machine.some((p) => p.defId === "echo_frame");
        if (!framed) {
          for (const h of r.playerHits) {
            bestFrameless = Math.max(bestFrameless, h.raw);
            expect(h.hpLoss, `${label(machine)} @ tick ${h.tick}`).toBe(0);
          }
        }
        if (r.final.outcome !== "victory") continue;
        winners.push(label(machine));
        expect([r.ticks, r.final.player.hp], label(machine)).toEqual([17, 8]);
      }
      expect(bestFrameless).toBe(11);
      expect(winners.sort()).toEqual([label(INTENDED), label(ECHO_FIRST), label(ECHO_LAST)].sort());
    });
  });
});
