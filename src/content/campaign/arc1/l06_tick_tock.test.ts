import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { DIRECTIONS, DIR_DELTA, OPPOSITE, transformPorts } from "../../../engine/geometry";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { TICK_TOCK } from "./l06_tick_tock";

const ROTATIONS: Rotation[] = [0, 1, 2, 3];
/** Generous horizon: every line here is decided by tick 12. */
const HORIZON = 30;
const CORE = { x: 1, y: 3 };
/** The Relay's gaps (no barrier) and heavy-hit ticks, through tick 16. */
const GAPS = [3, 7, 11, 15];
const HITS = [4, 8, 12, 16];

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type Act = (s: CombatState) => CombatState;

function freshState(encounter: EncounterDefinition = TICK_TOCK): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function trayId(state: CombatState, defId: string): string {
  const item = state.tray.find((t) => t.defId === defId);
  if (!item) throw new Error(`No "${defId}" left in the Bin`);
  return item.trayId;
}

function place(state: CombatState, defId: string, x: number, y: number, rotation: Rotation = 0, flipped = false): CombatState {
  const res = placePiece(state, PIECE_DEFS, trayId(state, defId), x, y, rotation, flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${defId} at (${x},${y}) r${rotation}${flipped ? "F" : ""}: ${res.reason}`);
  return res.state;
}

function pieceAt(state: CombatState, x: number, y: number) {
  const piece = state.player.board.pieces.find((p) => p.x === x && p.y === y);
  if (!piece) throw new Error(`No player piece at (${x},${y})`);
  return piece;
}

function move(state: CombatState, from: { x: number; y: number }, to: { x: number; y: number }, rotation?: Rotation): CombatState {
  const res = movePiece(state, PIECE_DEFS, pieceAt(state, from.x, from.y).instanceId, to.x, to.y, rotation);
  if (!res.ok) throw new Error(`Move (${from.x},${from.y}) → (${to.x},${to.y}) refused on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  /** Player cannon shots: tick + how much the rival's barrier ate. */
  playerShots: Array<{ tick: number; blocked: number; hpLoss: number }>;
  playerShields: number[];
  rivalShields: number[];
  spills: number;
  /** Mana spent per turn. */
  spent: Record<number, number>;
}

/**
 * Runs the fight; `actions[turn]` is applied during that turn's action phase (before its tick).
 * Turn `n` is followed by tick `n`.
 */
function play(actions: Record<number, Act> = {}, horizon = HORIZON, encounter: EncounterDefinition = TICK_TOCK): RunLog {
  let state = freshState(encounter);
  const log: RunLog = { final: state, ticks: 0, rivalHits: [], playerShots: [], playerShields: [], rivalShields: [], spills: 0, spent: {} };
  while (state.outcome === "ongoing" && log.ticks < horizon) {
    const act = actions[state.turn];
    if (act) {
      const before = state.player.mana;
      state = act(state);
      log.spent[state.turn] = before - state.player.mana;
    }
    const r = stepTick(state, PIECE_DEFS, encounter);
    log.ticks++;
    for (const e of r.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        if (d.sourceSide === "enemy") log.rivalHits.push({ tick: log.ticks, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss });
        else log.playerShots.push({ tick: log.ticks, blocked: d.blocked, hpLoss: d.hpLoss });
      }
      if (e.type === "shield") (e.side === "player" ? log.playerShields : log.rivalShields).push(log.ticks);
      if (e.type === "orb_spill" && e.side === "player") log.spills++;
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

const ticksOf = (shots: RunLog["playerShots"]) => shots.map((s) => s.tick);
const landed = (shots: RunLog["playerShots"]) => shots.filter((s) => s.hpLoss > 0).map((s) => s.tick);

// --- Builds ------------------------------------------------------------------------------------

/** The answer, East: gate on the core, pipe + cannon straight (N, first), clamp on the side (E). */
const eastBuild: Record<number, Act> = {
  1: (s) => place(place(s, "alternator_gate", 1, 2), "straight_pipe", 1, 1),
  2: (s) => place(s, "rail_cannon", 1, 0),
  3: (s) => place(s, "aegis_clamp", 2, 2, 1),
};
/** The mirror: flipped gate (`S → N / W`), clamp on the West side. */
const westBuild: Record<number, Act> = {
  1: (s) => place(place(s, "alternator_gate", 1, 2, 0, true), "straight_pipe", 1, 1),
  2: (s) => place(s, "rail_cannon", 1, 0),
  3: (s) => place(s, "aegis_clamp", 0, 2, 3),
};

describe("Arc 1 · L6 Tick-Tock", () => {
  it("is tagged as the sixth Arc 1 intro level on an open S board", () => {
    expect(TICK_TOCK).toMatchObject({
      id: "arc1-06-tick-tock",
      arcId: "arc-1",
      levelIndex: 6,
      levelKind: "intro",
      difficulty: 2,
      boardWidth: 4,
      boardHeight: 4,
      playerMaxHp: 6,
      enemyMaxHp: 6,
      playerMaxMana: 3,
    });
    // The Relay is static: its rhythm comes from its own hardware, not from scripts.
    expect(TICK_TOCK.scriptedEvents).toEqual([]);
  });

  describe("legality", () => {
    it("starts with ONLY the locked, primed Pulse Core on an otherwise empty board", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(1);
      expect(s.player.board.pieces[0]).toMatchObject({ defId: "pulse_core", ...CORE, rotation: 0, locked: true });
      expect(s.player.board.pieces[0].cellStates[0].orb?.value).toBe(2);
      expect(TICK_TOCK.playerBlockedCells ?? []).toEqual([]);
      for (const action of [
        rotatePiece(s, PIECE_DEFS, "l06-core", 1),
        flipPiece(s, PIECE_DEFS, "l06-core"),
        movePiece(s, PIECE_DEFS, "l06-core", 0, 3),
        removePiece(s, PIECE_DEFS, "l06-core"),
      ]) {
        expect(action.ok).toBe(false);
      }
    });

    it("the whole machine comes from the Bin: gate, clamp, cannon and two pipes — no Elbow, no Shield Switch weld", () => {
      expect([...TICK_TOCK.playerTrayDefIds].sort()).toEqual(["aegis_clamp", "alternator_gate", "rail_cannon", "straight_pipe", "straight_pipe"]);
      expect(TICK_TOCK.playerTrayDefIds).not.toContain("elbow_pipe");
      expect(TICK_TOCK.playerTrayDefIds).not.toContain("t_regulator");
      // No Bin piece can turn a flow except the gate itself.
      for (const id of TICK_TOCK.playerTrayDefIds) {
        if (id === "alternator_gate") continue;
        for (const cell of PIECE_DEFS[id].cells) {
          const outs = Object.entries(cell.ports).filter(([, p]) => p === "output");
          const ins = Object.entries(cell.ports).filter(([, p]) => p === "input");
          if (outs.length && ins.length) expect([ins[0][0], outs[0][0]].sort()).toEqual(["N", "S"]);
        }
      }
    });

    it("3 mana a turn fits only ONE 2-cost module per turn: the build takes three turns", () => {
      const twoCost = TICK_TOCK.playerTrayDefIds.filter((id) => PIECE_DEFS[id].cost === 2);
      expect(twoCost.sort()).toEqual(["aegis_clamp", "alternator_gate", "rail_cannon"]);
      expect(TICK_TOCK.playerMaxMana).toBeLessThan(2 * 2);
      const s = place(freshState(), "alternator_gate", 1, 2);
      expect(s.player.mana).toBe(1);
      expect(placePiece(s, PIECE_DEFS, trayId(s, "rail_cannon"), 1, 0, 0, false).ok).toBe(false);
      // Mana refreshes to the cap each turn; nothing carries over.
      const next = stepTick(freshState(), PIECE_DEFS, TICK_TOCK).nextState;
      expect(next.player.mana).toBe(3);
    });

    it("The Relay is built only from real rivalTwin hardware, including its own Shield Switch", () => {
      const defIds = TICK_TOCK.enemyInitialPieces.map((p) => p.defId);
      expect(defIds).toContain("enemy_t_shield");
      expect(defIds).toContain("enemy_adder");
      for (const id of defIds) {
        const def = PIECE_DEFS[id];
        expect(def?.owner).toBe("enemy");
        // rivalTwin keeps the player module's name, label and cell count.
        const twin = Object.values(PIECE_DEFS).find((p) => p.owner === "player" && p.name === def.name);
        expect(twin, id).toBeDefined();
        expect(twin!.shortLabel).toBe(def.shortLabel);
        expect(twin!.cells).toHaveLength(def.cells.length);
      }
      expect(PIECE_DEFS.enemy_t_shield.name).toBe("Shield Switch");
    });
  });

  describe("The Relay's beat: one gap per 4 ticks, right before each heavy hit", () => {
    /** The rival board alone (the player can't touch it): an immortal, passive player. */
    const rivalOnly = () => play({}, 16, { ...TICK_TOCK, playerMaxHp: 999 });

    it("heavy 4-hits land on 4, 8, 12, 16", () => {
      const r = rivalOnly();
      expect(r.rivalHits.map((h) => h.tick)).toEqual(HITS);
      expect(r.rivalHits.every((h) => h.raw === 4)).toBe(true);
    });

    it("its 2-barrier is up on EVERY tick except 3, 7, 11, 15 (Shield Switch on 5, 9, 13 + guard on 1 and the even ticks)", () => {
      let s = freshState({ ...TICK_TOCK, playerMaxHp: 999 });
      const open: number[] = [];
      for (let tick = 1; tick <= 16; tick++) {
        const r = stepTick(s, PIECE_DEFS, TICK_TOCK);
        const barrier = r.events
          .filter((e): e is Extract<TickEvent, { type: "shield" }> => e.type === "shield" && e.side === "enemy")
          .reduce((sum, e) => sum + e.value, 0);
        if (barrier < 2) open.push(tick);
        s = r.nextState;
      }
      expect(open).toEqual(GAPS);
      expect(GAPS.map((g) => g + 1)).toEqual(HITS);
    });

    it("the Time Spine shows the next gap and the next heavy hit before the player commits", () => {
      const s = eastBuild[1](freshState());
      const ahead = simulateAhead(s, PIECE_DEFS, TICK_TOCK, 3);
      expect(ahead).toHaveLength(3);
      // +1, +2: barrier up · +3: the gap (no rival shield) and the cannon's first shot.
      expect(ahead[0].events.some((e) => e.type === "shield" && e.side === "enemy")).toBe(true);
      expect(ahead[1].events.some((e) => e.type === "shield" && e.side === "enemy")).toBe(true);
      expect(ahead[2].events.some((e) => e.type === "shield" && e.side === "enemy")).toBe(false);
    });
  });

  describe("winning lines", () => {
    it.each([
      ["East", eastBuild],
      ["West (flipped gate)", westBuild],
    ])("%s: cannon straight via one pipe, clamp right beside the gate — wins on tick 11 at 2 HP with zero spills", (_, build) => {
      const r = play(build);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(11);
      expect(r.ticks).toBeGreaterThanOrEqual(10);
      expect(r.ticks).toBeLessThanOrEqual(15);
      // Straight first: the cannon fires in every gap.
      expect(r.playerShots).toEqual([
        { tick: 3, blocked: 0, hpLoss: 2 },
        { tick: 7, blocked: 0, hpLoss: 2 },
        { tick: 11, blocked: 0, hpLoss: 2 },
      ]);
      // Side second: the clamp lands on each heavy hit.
      expect(r.playerShields).toEqual([4, 8]);
      expect(r.rivalHits).toEqual([
        { tick: 4, raw: 4, blocked: 2, hpLoss: 2 },
        { tick: 8, raw: 4, blocked: 2, hpLoss: 2 },
      ]);
      expect(r.final.player.hp).toBe(2);
      expect(r.final.enemy.hp).toBe(0);
      // Only orbs that left before the machine was finished spill (none here: it's sealed in time).
      expect(r.spills).toBe(0);
    });

    it("the build order is free as long as the gate is down on turn 1 (cannon by turn 3, clamp by turn 4)", () => {
      const orders: Array<Record<number, Act>> = [
        {
          1: (s) => place(s, "alternator_gate", 1, 2),
          2: (s) => place(place(s, "straight_pipe", 1, 1), "rail_cannon", 1, 0),
          3: (s) => place(s, "aegis_clamp", 2, 2, 1),
        },
        {
          1: (s) => place(place(s, "alternator_gate", 1, 2), "straight_pipe", 1, 1),
          2: (s) => place(s, "aegis_clamp", 2, 2, 1),
          3: (s) => place(s, "rail_cannon", 1, 0),
        },
        {
          1: (s) => place(place(s, "alternator_gate", 1, 2), "straight_pipe", 1, 1),
          2: (s) => place(s, "rail_cannon", 1, 0),
          4: (s) => place(s, "aegis_clamp", 2, 2, 1),
        },
      ];
      for (const order of orders) {
        const r = play(order);
        expect(r.final.outcome).toBe("victory");
        expect([r.ticks, r.final.player.hp]).toEqual([11, 2]);
      }
    });

    it("the gate fires straight first (even when flipped), then alternates N / side every orb", () => {
      for (const [build, side] of [
        [eastBuild, "E"],
        [westBuild, "W"],
      ] as const) {
        let s = freshState();
        const fired: string[] = [];
        for (let t = 1; t <= 8; t++) {
          if (build[s.turn]) s = build[s.turn](s);
          const r = stepTick(s, PIECE_DEFS, TICK_TOCK);
          for (const e of r.events) if (e.type === "alt_flip" && e.side === "player") fired.push(e.firedDir);
          s = r.nextState;
        }
        expect(fired).toEqual(["N", side, "N", side]);
      }
    });
  });

  describe("losing lines", () => {
    it("passive play loses on tick 8: both heavy hits land", () => {
      const r = play();
      expect(r.playerShots).toEqual([]);
      expect(r.rivalHits.map((h) => h.hpLoss)).toEqual([4, 2]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
    });

    it.each([
      ["cannon on the core", { 1: (s: CombatState) => place(s, "rail_cannon", 1, 2) }],
      [
        "cannon at the top of two pipes",
        { 1: (s: CombatState) => place(place(s, "straight_pipe", 1, 2), "straight_pipe", 1, 1), 2: (s: CombatState) => place(s, "rail_cannon", 1, 0) },
      ],
    ])("pure cannon (%s) slips 3 and 7 through the gaps, but the unshielded 4-hits kill on tick 8", (_, actions) => {
      const r = play(actions);
      expect(landed(r.playerShots)).toEqual([3, 7]);
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
      expect(r.final.enemy.hp).toBe(2);
    });

    it("pure shield never wins: no damage, ever", () => {
      for (const y of [2, 1]) {
        const actions: Record<number, Act> =
          y === 2 ? { 1: (s) => place(s, "aegis_clamp", 1, 2) } : { 1: (s) => place(place(s, "straight_pipe", 1, 2), "aegis_clamp", 1, 1) };
        const r = play(actions);
        expect(r.playerShots).toEqual([]);
        expect(r.final.outcome).toBe("defeat");
      }
    });

    describe("connected-but-wrong gate wirings: zero spills, and still a loss", () => {
      /** Turn-1 gate, then the rest in path order — every orb after the build reaches a sink. */
      const sealed = (
        gateFlip: boolean,
        rest: Array<[defId: string, x: number, y: number, rotation: Rotation]>,
      ): Record<number, Act> => {
        const steps: Act[] = rest.map(([defId, x, y, rotation]) => (s) => place(s, defId, x, y, rotation));
        const actions: Record<number, Act> = { 1: (s) => place(s, "alternator_gate", 1, 2, 0, gateFlip) };
        // Spend mana greedily from turn 1 on, keeping path order.
        let turn = 1;
        let mana = TICK_TOCK.playerMaxMana - PIECE_DEFS.alternator_gate.cost;
        const plan: Record<number, Act[]> = {};
        rest.forEach(([defId], i) => {
          const cost = PIECE_DEFS[defId].cost;
          if (cost > mana) {
            turn++;
            mana = TICK_TOCK.playerMaxMana;
          }
          mana -= cost;
          (plan[turn] ??= []).push(steps[i]);
        });
        for (const [t, list] of Object.entries(plan)) {
          const prev = actions[Number(t)];
          actions[Number(t)] = (s) => list.reduce((acc, f) => f(acc), prev ? prev(s) : s);
        }
        return actions;
      };

      const cases: Array<[string, Record<number, Act>, { shots: number[]; shields: number[] }]> = [
        [
          "swapped jobs: clamp straight (N), cannon on the side",
          sealed(false, [
            ["aegis_clamp", 1, 1, 0],
            ["rail_cannon", 2, 2, 1],
          ]),
          { shots: [], shields: [2, 6] },
        ],
        [
          "swapped jobs with the pipe: clamp straight two up, cannon on the side",
          sealed(false, [
            ["straight_pipe", 1, 1, 0],
            ["rail_cannon", 2, 2, 1],
            ["aegis_clamp", 1, 0, 0],
          ]),
          { shots: [], shields: [3, 7] },
        ],
        [
          "swapped: clamp straight, cannon one pipe out on the East",
          sealed(false, [
            ["aegis_clamp", 1, 1, 0],
            ["straight_pipe", 2, 2, 1],
            ["rail_cannon", 3, 2, 1],
          ]),
          { shots: [], shields: [2, 6] },
        ],
        [
          "right jobs, no pipe: the cannon fires on barrier ticks 2, 6",
          sealed(false, [
            ["rail_cannon", 1, 1, 0],
            ["aegis_clamp", 2, 2, 1],
          ]),
          { shots: [], shields: [4, 8, 12] },
        ],
        [
          "right jobs, clamp one pipe out: every shield is one tick late",
          sealed(false, [
            ["straight_pipe", 1, 1, 0],
            ["straight_pipe", 2, 2, 1],
            ["rail_cannon", 1, 0, 0],
            ["aegis_clamp", 3, 2, 1],
          ]),
          { shots: [3, 7], shields: [5] },
        ],
      ];

      it.each(cases)("%s", (_, actions, expected) => {
        const r = play(actions);
        expect(r.final.outcome).toBe("defeat");
        expect(landed(r.playerShots)).toEqual(expected.shots);
        expect(r.playerShields.slice(0, expected.shields.length)).toEqual(expected.shields);
        // Clean wiring: every piece goes down before its first orb arrives, so not a single orb
        // spills — even over a long fight between immortal fighters.
        expect(play(actions, 16, { ...TICK_TOCK, playerMaxHp: 999, enemyMaxHp: 999 }).spills).toBe(0);
      });

      it("the whole machine one row up (pipe UNDER the gate) shifts every beat by a tick and loses", () => {
        const r = play({
          1: (s) => place(place(s, "straight_pipe", 1, 2), "alternator_gate", 1, 1),
          2: (s) => place(s, "rail_cannon", 1, 0),
          3: (s) => place(s, "aegis_clamp", 2, 1, 1),
        });
        // The cannon still finds the gaps, but every shield lands a tick after the hit.
        expect(landed(r.playerShots)).toEqual([3, 7]);
        expect(r.playerShields).toEqual([5]);
        expect(r.spills).toBe(0);
        expect(r.final.outcome).toBe("defeat");
        expect(r.ticks).toBe(8);
      });
    });

    it.each([2, 3])("the right wiring with a late gate (turn %i) loses: orb 0 spills and the switch is out of step", (turn) => {
      const r = play({
        1: (s) => place(place(s, "rail_cannon", 1, 0), "straight_pipe", 1, 1),
        [turn]: (s) => place(s, "alternator_gate", 1, 2),
        4: (s) => place(s, "aegis_clamp", 2, 2, 1),
      });
      expect(r.final.outcome).toBe("defeat");
      // Orb 0 spilled before the gate; orb 1 goes straight and hits the barrier on 5, orb 2 shields 6.
      expect(landed(r.playerShots)).toEqual([]);
      expect(r.playerShots[0]).toMatchObject({ tick: 5, blocked: 2, hpLoss: 0 });
      expect(r.playerShields.filter((t) => HITS.includes(t))).toEqual([]);
    });
  });
});

// -----------------------------------------------------------------------------------------------
// Exhaustive build search: every connected wiring of the Bin × every build schedule
// -----------------------------------------------------------------------------------------------

interface Pose {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

const fmtPose = (p: Pose) => `${p.defId}(${p.x},${p.y})r${p.rotation}${p.flipped ? "F" : ""}`;

/** Every distinct pose of a single-tile Bin piece that takes an orb in through `entry`. */
function posesAccepting(defId: string, entry: Direction) {
  const out: Array<{ rotation: Rotation; flipped: boolean; outs: Direction[] }> = [];
  const seen = new Set<string>();
  for (const rotation of ROTATIONS) {
    for (const flipped of [false, true]) {
      const ports = transformPorts(PIECE_DEFS[defId].cells[0].ports, rotation, flipped);
      if (ports[entry] !== "input") continue;
      const outs = DIRECTIONS.filter((d) => ports[d] === "output");
      // Pipes and sinks look the same flipped; the gate's mirror changes which side fires second.
      const key = defId === "alternator_gate" ? `${rotation}${flipped}` : outs.join();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ rotation, flipped: defId === "alternator_gate" ? flipped : false, outs });
    }
  }
  return out;
}

/**
 * Every network the Bin can grow from the core: follow each open output and either leave it open
 * (a leak) or plug any remaining Bin piece into it, in every pose that accepts the orb there.
 * Pieces off the flow can never touch an orb, so they're left out (they only cost mana).
 */
function enumerateWirings(): Array<{ pieces: Pose[]; leaks: number }> {
  const out: Array<{ pieces: Pose[]; leaks: number }> = [];
  const { boardWidth: w, boardHeight: h } = TICK_TOCK;
  const rec = (pieces: Pose[], left: Record<string, number>, queue: Array<{ x: number; y: number; dir: Direction }>, leaks: number) => {
    if (queue.length === 0) {
      out.push({ pieces, leaks });
      return;
    }
    const [edge, ...rest] = queue;
    const nx = edge.x + DIR_DELTA[edge.dir].dx;
    const ny = edge.y + DIR_DELTA[edge.dir].dy;
    const taken = (nx === CORE.x && ny === CORE.y) || pieces.some((p) => p.x === nx && p.y === ny);
    if (nx < 0 || ny < 0 || nx >= w || ny >= h || taken) {
      rec(pieces, left, rest, leaks + 1);
      return;
    }
    rec(pieces, left, rest, leaks + 1);
    for (const defId of Object.keys(left)) {
      if (left[defId] === 0) continue;
      for (const pose of posesAccepting(defId, OPPOSITE[edge.dir])) {
        rec(
          [...pieces, { defId, x: nx, y: ny, rotation: pose.rotation, flipped: pose.flipped }],
          { ...left, [defId]: left[defId] - 1 },
          [...rest, ...pose.outs.map((dir) => ({ x: nx, y: ny, dir }))],
          leaks,
        );
      }
    }
  };
  const bin: Record<string, number> = {};
  for (const id of TICK_TOCK.playerTrayDefIds) bin[id] = (bin[id] ?? 0) + 1;
  rec([], bin, [{ ...CORE, dir: "N" }], 0);
  return out;
}

/**
 * Plays one wiring under EVERY build schedule: each turn up to `lastTurn`, any affordable subset of
 * the still-unplaced pieces goes down, then the fight runs hands-off. Returns every winning schedule.
 */
function everySchedule(pieces: Pose[], lastTurn = 5): Array<{ schedule: string; tick: number; hp: number }> {
  const wins: Array<{ schedule: string; tick: number; hp: number }> = [];
  const rec = (s: CombatState, left: number[], schedule: string) => {
    if (s.outcome !== "ongoing") return;
    if (left.length === 0 || s.turn > lastTurn) {
      let x = s;
      while (x.outcome === "ongoing" && x.turn <= 16) x = stepTick(x, PIECE_DEFS, TICK_TOCK).nextState;
      if (x.outcome === "victory") wins.push({ schedule, tick: x.turn - 1, hp: x.player.hp });
      return;
    }
    for (let mask = 0; mask < 1 << left.length; mask++) {
      const chosen = left.filter((_, i) => mask & (1 << i));
      if (chosen.reduce((sum, i) => sum + PIECE_DEFS[pieces[i].defId].cost, 0) > s.player.mana) continue;
      const built = chosen.reduce((acc, i) => place(acc, pieces[i].defId, pieces[i].x, pieces[i].y, pieces[i].rotation, pieces[i].flipped), s);
      rec(
        stepTick(built, PIECE_DEFS, TICK_TOCK).nextState,
        left.filter((i) => !chosen.includes(i)),
        `${schedule} T${s.turn}:${chosen.map((i) => pieces[i].defId).join("+") || "-"}`,
      );
    }
  };
  rec(freshState(), pieces.map((_, i) => i), "");
  return wins;
}

describe("Arc 1 · L6 Tick-Tock · exhaustive build search", () => {
  const wirings = enumerateWirings();
  const sealedWirings = wirings.filter((w) => w.leaks === 0);
  const winning = (w: { pieces: Pose[] }) => w.pieces.map(fmtPose).sort().join(" ");
  const EAST = ["alternator_gate(1,2)r0", "straight_pipe(1,1)r0", "rail_cannon(1,0)r0", "aegis_clamp(2,2)r1"].sort().join(" ");
  const WEST = ["alternator_gate(1,2)r0F", "straight_pipe(1,1)r0", "rail_cannon(1,0)r0", "aegis_clamp(0,2)r3"].sort().join(" ");

  it("finds all connected and leak-free wirings (every branch ends in a sink)", () => {
    expect(wirings.length).toBeGreaterThan(80);
    expect(sealedWirings.length).toBeGreaterThan(15);
    // Leak-free gate wirings come in both jobs-per-branch assignments and several pipe lengths.
    const gated = sealedWirings.filter((w) => w.pieces.some((p) => p.defId === "alternator_gate"));
    expect(gated.length).toBeGreaterThanOrEqual(16);
  });

  it("every schedule of every wiring: ONLY the East/West mirror pair ever wins, always on tick 11 at 2 HP, gate on turn 1", () => {
    const winners = new Map<string, Array<{ schedule: string; tick: number; hp: number }>>();
    for (const w of sealedWirings) {
      const wins = everySchedule(w.pieces);
      if (wins.length) winners.set(winning(w), wins);
    }
    expect([...winners.keys()].sort()).toEqual([EAST, WEST].sort());
    for (const wins of winners.values()) {
      expect(wins.length).toBe(8);
      for (const win of wins) {
        expect([win.tick, win.hp], win.schedule).toEqual([11, 2]);
        expect(win.schedule.startsWith(" T1:alternator_gate"), win.schedule).toBe(true);
      }
    }
  }, 20_000);

  it("leaky wirings never win either (built as early as mana allows, in flow order)", () => {
    for (const w of wirings.filter((x) => x.leaks > 0)) {
      let s = freshState();
      let next = 0;
      while (s.outcome === "ongoing" && s.turn <= 16) {
        while (next < w.pieces.length && PIECE_DEFS[w.pieces[next].defId].cost <= s.player.mana) {
          const p = w.pieces[next++];
          s = place(s, p.defId, p.x, p.y, p.rotation, p.flipped);
        }
        s = stepTick(s, PIECE_DEFS, TICK_TOCK).nextState;
      }
      expect(s.outcome, w.pieces.map(fmtPose).join(" ")).not.toBe("victory");
    }
  });
});

// -----------------------------------------------------------------------------------------------
// Hand-steering: swap-micro and loaded-gate steering can at best TIE the hands-off gate
// -----------------------------------------------------------------------------------------------

describe("Arc 1 · L6 Tick-Tock · hand-steering can't beat the gate", () => {
  it("hard ceiling for ANY line: a win is exactly tick 11 at 2 HP (from the Relay's schedule and the Bin)", () => {
    // 1. Nothing in the Bin changes an orb's value: every player orb is the core's 2.
    const kinds = new Set(TICK_TOCK.playerTrayDefIds.flatMap((id) => PIECE_DEFS[id].cells.map((c) => c.kind)));
    expect([...kinds].sort()).toEqual(["alternator", "conduit", "damage_sink", "shield_sink"]);
    expect(PIECE_DEFS.pulse_core.cells[0].producer!.value).toBe(2);
    // 2. Nothing in the Bin reaches the Relay's board (no Cryo): its schedule is fixed (see above).
    expect(kinds.has("slow_sink")).toBe(false);
    // 3. One cannon / one clamp, one input each: at most one 2-shot and one 2-shield per tick.
    expect(TICK_TOCK.playerTrayDefIds.filter((id) => id === "rail_cannon")).toHaveLength(1);
    expect(TICK_TOCK.playerTrayDefIds.filter((id) => id === "aegis_clamp")).toHaveLength(1);
    // So a 2-shot only lands in a gap, the 3rd one at the earliest on tick 11…
    const shotsNeeded = Math.ceil(TICK_TOCK.enemyMaxHp / 2);
    expect(GAPS[shotsNeeded - 1]).toBe(11);
    // …while each 4-hit before it costs at least 4 − 2 = 2 HP, and the hit on 12 would be lethal.
    const hpAt11 = TICK_TOCK.playerMaxHp - HITS.filter((t) => t < 11).length * (4 - 2);
    expect(hpAt11).toBe(2);
    expect(hpAt11 - (4 - 2)).toBeLessThanOrEqual(0);
    // The hands-off gate already reaches that ceiling.
    const r = play(eastBuild);
    expect([r.final.outcome, r.ticks, r.final.player.hp]).toEqual(["victory", 11, 2]);
  });

  it("swap-micro without a gate (clamp swapped onto the rail on every hit turn) only TIES — for 2 mana every turn of the beat", () => {
    const PARK_CLAMP = { x: 0, y: 0 };
    const PARK_PIPE = { x: 3, y: 0 };
    const RAIL = { x: 1, y: 1 };
    const clampIn: Act = (s) => move(move(s, RAIL, PARK_PIPE), PARK_CLAMP, RAIL);
    const clampOut: Act = (s) => move(move(s, RAIL, PARK_CLAMP), PARK_PIPE, RAIL);
    const r = play({
      1: (s) => place(place(s, "straight_pipe", 1, 2), "straight_pipe", 1, 1),
      2: (s) => place(s, "rail_cannon", 1, 0),
      3: (s) => place(s, "aegis_clamp", PARK_CLAMP.x, PARK_CLAMP.y),
      4: clampIn,
      5: clampOut,
      8: clampIn,
      9: clampOut,
    });
    expect(ticksOf(r.playerShots)).toEqual([3, 7, 11]);
    expect(r.playerShields).toEqual([4, 8]);
    expect([r.final.outcome, r.ticks, r.final.player.hp]).toEqual(["victory", 11, 2]);
    for (const t of [4, 5, 8, 9]) expect(r.spent[t]).toBe(2);
    // The hands-off gate gets the same result for nothing after the build.
    const auto = play(eastBuild);
    expect([auto.ticks, auto.final.player.hp]).toEqual([r.ticks, r.final.player.hp]);
  });

  it("Astra's old Gate↔Clamp swap (gate high, clamp swapped onto its tile on hit turns) only TIES, paying mana every beat", () => {
    const PARK_CLAMP = { x: 0, y: 0 };
    const PARK_GATE = { x: 3, y: 0 };
    const RAIL = { x: 1, y: 1 };
    const clampIn: Act = (s) => move(move(s, RAIL, PARK_GATE), PARK_CLAMP, RAIL);
    // Moving the gate back resets its switch: it fires straight (at the cannon) again.
    const clampOut: Act = (s) => move(move(s, RAIL, PARK_CLAMP), PARK_GATE, RAIL);
    const r = play({
      1: (s) => place(place(s, "straight_pipe", 1, 2), "alternator_gate", 1, 1),
      2: (s) => place(s, "rail_cannon", 1, 0),
      3: (s) => place(s, "aegis_clamp", PARK_CLAMP.x, PARK_CLAMP.y),
      4: clampIn,
      5: clampOut,
      8: clampIn,
      9: clampOut,
    });
    expect([r.final.outcome, r.ticks, r.final.player.hp]).toEqual(["victory", 11, 2]);
    for (const t of [4, 5, 8, 9]) expect(r.spent[t]).toBe(2);
    // Left alone, the high gate just shifts the side beat one tick late and loses.
    const lazy = play({
      1: (s) => place(place(s, "straight_pipe", 1, 2), "alternator_gate", 1, 1),
      2: (s) => place(s, "rail_cannon", 1, 0),
      3: (s) => place(s, "aegis_clamp", 2, 1, 1),
    });
    expect(lazy.final.outcome).toBe("defeat");
  });

  /**
   * Loaded-gate steering: the cannon and clamp stay put, but every turn the gate may be kept,
   * re-oriented in place (any of its 8 poses — keeps its resting orb and switch) or re-seated
   * (moved away and back in any pose — free, resets the switch, drops a resting orb).
   * Identical states are merged. Returns every win through tick 12 and how many lines are still alive.
   */
  function steerGate(sinks: Act): { wins: Array<{ tick: number; hp: number; path: string }>; survivors: number } {
    const poses = ROTATIONS.flatMap((rotation) => [false, true].map((flipped) => ({ rotation, flipped })));
    const gateOf = (s: CombatState) => pieceAt(s, 1, 2);
    const orient = (s: CombatState, rotation: Rotation, flipped: boolean): CombatState | null => {
      let cur = s;
      if (Boolean(gateOf(cur).flipped) !== flipped) {
        const f = flipPiece(cur, PIECE_DEFS, gateOf(cur).instanceId);
        if (!f.ok) return null;
        cur = f.state;
      }
      for (let i = 0; i < 4 && gateOf(cur).rotation !== rotation; i++) {
        const r = rotatePiece(cur, PIECE_DEFS, gateOf(cur).instanceId, 1);
        if (!r.ok) return null;
        cur = r.state;
      }
      return cur;
    };
    const reseat = (s: CombatState, rotation: Rotation, flipped: boolean): CombatState | null => {
      const id = gateOf(s).instanceId;
      const away = movePiece(s, PIECE_DEFS, id, 3, 3);
      if (!away.ok) return null;
      const back = movePiece(away.state, PIECE_DEFS, id, 1, 2, rotation, flipped);
      return back.ok ? back.state : null;
    };
    const key = (s: CombatState) =>
      [
        s.player.hp,
        s.enemy.hp,
        s.player.board.pieces
          .map((p) => `${p.defId}@${p.x},${p.y}r${p.rotation}${p.flipped ? "F" : ""}[${p.cellStates.map((c) => `${c.orb?.value ?? "-"}/${c.altIndex}`).join(";")}]`)
          .sort()
          .join(" "),
        s.enemy.board.pieces.map((p) => p.cellStates.map((c) => `${c.orb?.value ?? "-"}/${c.altIndex}`).join(";")).join(" "),
      ].join("|");

    // Build turns 1–3 (gate first), then steer from turn 2 on.
    let frontier = new Map<string, { s: CombatState; path: string }>();
    let s0 = place(freshState(), "alternator_gate", 1, 2);
    s0 = stepTick(s0, PIECE_DEFS, TICK_TOCK).nextState;
    frontier.set(key(s0), { s: s0, path: "" });
    const wins: Array<{ tick: number; hp: number; path: string }> = [];
    for (let tick = 2; tick <= 12 && frontier.size; tick++) {
      const next = new Map<string, { s: CombatState; path: string }>();
      for (const node of frontier.values()) {
        const base = tick <= 3 ? sinks({ ...node.s, actionHistory: [] }) : { ...node.s, actionHistory: [] };
        const options: Array<[string, CombatState | null]> = [["keep", base]];
        for (const p of poses) {
          options.push([`orient r${p.rotation}${p.flipped ? "F" : ""}`, orient(base, p.rotation, p.flipped)]);
          options.push([`reseat r${p.rotation}${p.flipped ? "F" : ""}`, reseat(base, p.rotation, p.flipped)]);
        }
        for (const [label, built] of options) {
          if (!built) continue;
          const ns = stepTick(built, PIECE_DEFS, TICK_TOCK).nextState;
          const path = `${node.path} T${tick}:${label}`;
          if (ns.outcome === "victory") wins.push({ tick, hp: ns.player.hp, path });
          if (ns.outcome !== "ongoing") continue;
          const k = key(ns);
          if (!next.has(k)) next.set(k, { s: ns, path });
        }
      }
      frontier = next;
    }
    return { wins, survivors: frontier.size };
  }

  it("steering the loaded gate on the RIGHT wiring never beats leaving it alone (best: tick 11, 2 HP)", () => {
    const sinks: Act = (s) => {
      let cur = s;
      if (!cur.player.board.pieces.some((p) => p.defId === "straight_pipe")) cur = place(cur, "straight_pipe", 1, 1);
      if (cur.turn === 2) cur = place(cur, "rail_cannon", 1, 0);
      if (cur.turn === 3) cur = place(cur, "aegis_clamp", 2, 2, 1);
      return cur;
    };
    const r = steerGate(sinks);
    expect(r.wins.length).toBeGreaterThan(0);
    for (const w of r.wins) expect([w.tick, w.hp], w.path).toEqual([11, 2]);
    // Every line that didn't win on 11 is dead on 12: the 4-hit there is lethal at ≤ 2 HP.
    expect(r.survivors).toBe(0);
  }, 20_000);

  it("steering the loaded gate can't rescue the SWAPPED wiring (clamp straight, cannon on the side): every line loses", () => {
    const sinks: Act = (s) => {
      if (s.turn === 2) return place(s, "aegis_clamp", 1, 1);
      if (s.turn === 3) return place(s, "rail_cannon", 2, 2, 1);
      return s;
    };
    const r = steerGate(sinks);
    // Both sinks sit 2 steps from the core: whatever the gate does, orbs reach them on EVEN ticks,
    // so the cannon can only ever fire into the barrier.
    expect(r.wins).toEqual([]);
    expect(r.survivors).toBe(0);
  }, 20_000);

  it("moving the gate away and back is a true undo (keeps its switch); paid re-seat forcing 'all cannon' loses", () => {
    // 1. Moving away and back home refunds mana AND restores turn-start altIndex (no free switch reset).
    const actionsUndo: Record<number, Act> = { ...eastBuild };
    for (let t = 3; t <= HORIZON; t += 2) {
      const prev = actionsUndo[t];
      actionsUndo[t] = (s) => {
        const cur = prev ? prev(s) : s;
        const gate = pieceAt(cur, 1, 2);
        const startAlt = gate.cellStates[0].altIndex;
        expect(gate.cellStates[0].orb).toBeNull();
        const away = movePiece(cur, PIECE_DEFS, gate.instanceId, 3, 3);
        if (!away.ok) throw new Error(away.reason);
        const back = movePiece(away.state, PIECE_DEFS, gate.instanceId, 1, 2);
        if (!back.ok) throw new Error(back.reason);
        expect(back.state.player.mana).toBe(cur.player.mana);
        expect(pieceAt(back.state, 1, 2).cellStates[0].altIndex).toBe(startAlt);
        return back.state;
      };
    }
    const rUndo = play(actionsUndo);
    expect(rUndo.playerShields).toEqual([4, 8]);
    expect(rUndo.final.outcome).toBe("victory");

    // 2. Actually resetting the switch via remove + re-place (2M) on every odd turn forces 'all cannon'
    //    (deferring the clamp to turn 4 so turn 3 has 3M for the re-seat) and loses on tick 8.
    const actionsReset: Record<number, Act> = {
      1: eastBuild[1],
      2: eastBuild[2],
      4: eastBuild[3],
    };
    for (let t = 3; t <= HORIZON; t += 2) {
      const prev = actionsReset[t];
      actionsReset[t] = (s) => {
        const cur = prev ? prev(s) : s;
        const gate = pieceAt(cur, 1, 2);
        const rm = removePiece(cur, PIECE_DEFS, gate.instanceId);
        if (!rm.ok) throw new Error(rm.reason);
        const tray = rm.state.tray.find((item) => item.defId === "alternator_gate")!;
        const placed = placePiece(rm.state, PIECE_DEFS, tray.trayId, 1, 2, 0);
        if (!placed.ok) throw new Error(placed.reason);
        return placed.state;
      };
    }
    const r = play(actionsReset);
    expect(r.playerShields).toEqual([]);
    // Extra shots go straight into the barrier (5), and both heavy hits land in full.
    expect(r.playerShots.map((x) => [x.tick, x.hpLoss])).toEqual([
      [3, 2],
      [5, 0],
      [7, 2],
    ]);
    expect(r.final.outcome).toBe("defeat");
    expect(r.ticks).toBe(8);
  });
});
