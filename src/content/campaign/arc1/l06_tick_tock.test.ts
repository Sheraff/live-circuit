import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { createCombatState, getBoardCellMap, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { TICK_TOCK } from "./l06_tick_tock";

const ROTATIONS: Rotation[] = [0, 1, 2, 3];
/** Generous horizon: every line here is decided by tick 12. */
const HORIZON = 30;

/** The two lane cells between the locked Pulse Core (1,3) and the locked Rail Cannon (1,0). */
const J1 = { x: 1, y: 2 };
const J2 = { x: 1, y: 1 };

type DamageEvent = Extract<TickEvent, { type: "damage" }>;

function freshState(): CombatState {
  return createCombatState(TICK_TOCK, PIECE_DEFS);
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

interface RunLog {
  final: CombatState;
  ticks: number;
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  /** Player cannon shots: tick + how much the rival's barrier ate. */
  playerShots: Array<{ tick: number; blocked: number; hpLoss: number }>;
  playerShields: number[];
  rivalShields: number[];
}

/**
 * Runs the fight; `actions[turn]` is applied during that turn's action phase (before its tick).
 * Turn `n` is followed by tick `n`.
 */
function play(actions: Record<number, (s: CombatState) => CombatState> = {}, horizon = HORIZON): RunLog {
  let state = freshState();
  const log: RunLog = { final: state, ticks: 0, rivalHits: [], playerShots: [], playerShields: [], rivalShields: [] };
  while (state.outcome === "ongoing" && log.ticks < horizon) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, TICK_TOCK);
    log.ticks++;
    for (const e of r.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        if (d.sourceSide === "enemy") log.rivalHits.push({ tick: log.ticks, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss });
        else log.playerShots.push({ tick: log.ticks, blocked: d.blocked, hpLoss: d.hpLoss });
      }
      if (e.type === "shield") (e.side === "player" ? log.playerShields : log.rivalShields).push(log.ticks);
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

/** The locked Aegis Clamp beside [J1], fed from the West (i.e. from [J1] only). */
const CLAMP = { x: 2, y: 2 };

/** The intended build: gate on [J1] (fires N first, then E into the locked clamp), pipe on [J2]. */
const uprightBuild = (s: CombatState) => place(place(s, "alternator_gate", J1.x, J1.y), "straight_pipe", J2.x, J2.y);
/** Mirrored gate `S → N / W`: its side output points away from the locked clamp. */
const flippedBuild = (s: CombatState) => place(place(s, "alternator_gate", J1.x, J1.y, 0, true), "straight_pipe", J2.x, J2.y);
/** Wrong phase: pipe first, gate one cell higher — its side output misses the clamp entirely. */
const highGateBuild = (s: CombatState) => place(place(s, "straight_pipe", J1.x, J1.y), "alternator_gate", J2.x, J2.y);

/** Free "reset in place": move a piece away and back (the switch resets, resting orbs drop). */
function reseatInPlace(s: CombatState, instanceId: string, rotation: Rotation = 0): CombatState {
  const piece = s.player.board.pieces.find((p) => p.instanceId === instanceId)!;
  const away = movePiece(s, PIECE_DEFS, instanceId, 3, 3);
  if (!away.ok) throw new Error(away.reason);
  const back = movePiece(away.state, PIECE_DEFS, instanceId, piece.x, piece.y, rotation, false);
  if (!back.ok) throw new Error(back.reason);
  return back.state;
}

function rotateTo(s: CombatState, instanceId: string, rotation: Rotation): CombatState {
  let cur = s;
  for (let i = 0; i < 4 && cur.player.board.pieces.find((p) => p.instanceId === instanceId)!.rotation !== rotation; i++) {
    const r = rotatePiece(cur, PIECE_DEFS, instanceId, 1);
    if (!r.ok) throw new Error(r.reason);
    cur = r.state;
  }
  return cur;
}

describe("Arc 1 · L6 Tick-Tock", () => {
  it("is tagged as the sixth Arc 1 intro level on an S board", () => {
    expect(TICK_TOCK).toMatchObject({
      id: "arc1-06-tick-tock",
      arcId: "arc-1",
      levelIndex: 6,
      levelKind: "intro",
      difficulty: 2,
      subtitle: "Automate the rhythm",
      boardWidth: 4,
      boardHeight: 4,
    });
    // The Relay is static: its rhythm comes from its own Shield Switch, not from scripts.
    expect(TICK_TOCK.scriptedEvents).toEqual([]);
  });

  describe("legality", () => {
    it("builds a legal state with a locked, primed Pulse Core, a locked Rail Cannon and a locked Aegis Clamp", () => {
      expect(() => freshState()).not.toThrow();
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(TICK_TOCK.playerStarterPieces.length);
      expect(s.enemy.board.pieces).toHaveLength(TICK_TOCK.enemyInitialPieces.length);
      for (const spec of TICK_TOCK.playerStarterPieces) expect(spec.locked).toBe(true);
      expect(TICK_TOCK.playerStarterPieces.map((p) => p.defId).sort()).toEqual(["aegis_clamp", "pulse_core", "rail_cannon"]);
      expect(pieceAt(s, 1, 3).cellStates[0].orb?.value).toBe(2);
      // The clamp sits beside [J1], fed from the West: only [J1] can ever feed it.
      expect(pieceAt(s, CLAMP.x, CLAMP.y)).toMatchObject({ defId: "aegis_clamp", rotation: 1, locked: true });
      const clampPorts = getBoardCellMap(s.player.board, PIECE_DEFS).get(`${CLAMP.x},${CLAMP.y}`)!.ports;
      expect(Object.entries(clampPorts).filter(([, p]) => p !== "closed")).toEqual([["W", "input"]]);
    });

    it("has a primitive-first Bin: base Alternator Gate + Straight Pipe, no loose Elbow, no Shield Switch weld", () => {
      expect([...TICK_TOCK.playerTrayDefIds].sort()).toEqual(["alternator_gate", "straight_pipe"]);
      // The clamp is a locked starter, never a Bin piece: it can't be dropped onto the main rail.
      expect(TICK_TOCK.playerTrayDefIds).not.toContain("aegis_clamp");
      expect(TICK_TOCK.playerTrayDefIds).not.toContain("elbow_pipe");
      expect(TICK_TOCK.playerTrayDefIds).not.toContain("t_regulator");
      // No piece in the Bin can turn a flow except the gate itself.
      for (const id of TICK_TOCK.playerTrayDefIds) {
        if (id === "alternator_gate") continue;
        for (const cell of PIECE_DEFS[id].cells) {
          const outs = Object.entries(cell.ports).filter(([, p]) => p === "output");
          const ins = Object.entries(cell.ports).filter(([, p]) => p === "input");
          if (outs.length && ins.length) expect([ins[0][0], outs[0][0]].sort()).toEqual(["N", "S"]);
        }
      }
      // 3 mana = gate (2) + pipe (1): the whole machine on turn 1.
      const cost = TICK_TOCK.playerTrayDefIds.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0);
      expect(TICK_TOCK.playerMaxMana).toBe(cost);
      expect(uprightBuild(freshState()).player.mana).toBe(0);
    });

    it("locked starters refuse rotate / flip / move / remove", () => {
      const s = freshState();
      for (const id of ["l06-core", "l06-cannon", "l06-clamp"]) {
        expect(rotatePiece(s, PIECE_DEFS, id, 1).ok).toBe(false);
        expect(flipPiece(s, PIECE_DEFS, id).ok).toBe(false);
        expect(movePiece(s, PIECE_DEFS, id, 3, 1, 0, false).ok).toBe(false);
        expect(removePiece(s, PIECE_DEFS, id).ok).toBe(false);
      }
    });

    it("The Relay is built only from real rivalTwin hardware, including its own Shield Switch", () => {
      const defIds = TICK_TOCK.enemyInitialPieces.map((p) => p.defId);
      expect(defIds).toContain("enemy_t_shield");
      for (const id of defIds) {
        const def = PIECE_DEFS[id];
        expect(def?.owner).toBe("enemy");
        // rivalTwin keeps the player module's name, label and cell count.
        const twin = Object.values(PIECE_DEFS).find((p) => p.owner === "player" && p.name === def.name);
        expect(twin, id).toBeDefined();
        expect(twin!.shortLabel).toBe(def.shortLabel);
        expect(twin!.cells).toHaveLength(def.cells.length);
      }
      expect(PIECE_DEFS.enemy_t_shield.name).toBe(PIECE_DEFS.t_regulator.name);
      expect(PIECE_DEFS.enemy_t_shield.name).toBe("Shield Switch");
    });
  });

  describe("The Relay's 4-tick beat", () => {
    it("heavy 4-hits land every 4 ticks (4, 8, 12, 16) with barrier beats in between (5, 9, 13)", () => {
      const r = play({}, 16);
      // Nothing is built: the player is defeated on tick 8, so look at the rival board alone.
      expect(r.rivalHits.map((h) => h.tick)).toEqual([4, 8]);
      expect(r.rivalHits.every((h) => h.raw === 4)).toBe(true);
      expect(r.rivalShields).toEqual([5]);
    });

    it("the rival period matches a Pulse-fed Alternator Gate's per-branch period (2 × 2 = 4)", () => {
      const pulse = PIECE_DEFS.pulse_core.cells[0].producer!;
      const emitter = PIECE_DEFS.enemy_emitter.cells[0].producer!;
      expect(pulse.cadence * 2).toBe(4);
      expect(emitter.cadence * 2).toBe(4);
      const r = play({ 1: uprightBuild });
      const hitTicks = r.rivalHits.map((h) => h.tick);
      for (let i = 1; i < hitTicks.length; i++) expect(hitTicks[i] - hitTicks[i - 1]).toBe(4);
      for (let i = 1; i < r.rivalShields.length; i++) expect(r.rivalShields[i] - r.rivalShields[i - 1]).toBe(4);
      // And the player's own branches share that beat.
      const shots = r.playerShots.map((s) => s.tick);
      for (let i = 1; i < shots.length; i++) expect(shots[i] - shots[i - 1]).toBe(4);
      for (let i = 1; i < r.playerShields.length; i++) expect(r.playerShields[i] - r.playerShields[i - 1]).toBe(4);
    });

    it("each heavy hit appears in the Time Spine's +1..+3 window, shielded live by the in-phase clamp", () => {
      let s = uprightBuild(freshState());
      for (const hitTick of [4, 8]) {
        while (s.turn < hitTick - 2) s = stepTick(s, PIECE_DEFS, TICK_TOCK).nextState;
        const ahead = simulateAhead(s, PIECE_DEFS, TICK_TOCK, 3);
        expect(ahead).toHaveLength(3);
        // `+3` from turn hitTick-2 is tick hitTick (turn n is followed by tick n).
        const hit = ahead[2].events.find((e): e is DamageEvent => e.type === "damage" && e.sourceSide === "enemy");
        expect(hit).toMatchObject({ raw: 4, blocked: 2, hpLoss: 2 });
        expect(ahead[2].events.some((e) => e.type === "shield" && e.side === "player")).toBe(true);
        // The other two forecast ticks carry no rival hit.
        for (const r of ahead.slice(0, 2)) {
          expect(r.events.some((e) => e.type === "damage" && e.sourceSide === "enemy")).toBe(false);
        }
      }
    });
  });

  describe("losing lines", () => {
    it("passive play loses on tick 8: every orb spills, both heavy hits land", () => {
      const r = play();
      expect(r.playerShots).toEqual([]);
      expect(r.rivalHits.map((h) => h.hpLoss)).toEqual([4, 2]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
    });

    it("a straight pipe can never reach the clamp: pipe-only lanes deal no shield", () => {
      const r = play({ 1: (s) => place(s, "straight_pipe", J1.x, J1.y) });
      expect(r.playerShots).toEqual([]);
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
    });

    it("pure cannon (flipped gate, side aimed away from the clamp) loses: half the orbs spill", () => {
      const r = play({ 1: flippedBuild });
      expect(r.playerShields).toEqual([]);
      expect(r.playerShots.map((s) => s.tick)).toEqual([3, 7]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
    });

    it("forcing 'all cannon' by re-placing the gate every beat loses: extra shots hit the barrier", () => {
      // The gate is re-seated right after each orb passes, so every orb goes straight (N) to the cannon.
      const reseat = (s: CombatState) => {
        const gate = pieceAt(s, J1.x, J1.y);
        const res = removePiece(s, PIECE_DEFS, gate.instanceId);
        if (!res.ok) throw new Error(res.reason);
        return place(res.state, "alternator_gate", J1.x, J1.y);
      };
      const actions: Record<number, (s: CombatState) => CombatState> = { 1: uprightBuild };
      for (let t = 3; t <= HORIZON; t += 2) actions[t] = reseat;
      const r = play(actions);
      expect(r.playerShields).toEqual([]);
      expect(r.playerShots.map((s) => s.tick)).toEqual([3, 5, 7]);
      expect(r.playerShots.find((s) => s.tick === 5)).toMatchObject({ blocked: 2, hpLoss: 0 });
      expect(r.final.outcome).toBe("defeat");
    });

    it("wrong slot (pipe low, gate high) loses on tick 8: the gate's side misses the clamp", () => {
      const r = play({ 1: highGateBuild });
      expect(r.playerShields).toEqual([]);
      expect(r.rivalHits).toEqual([
        { tick: 4, raw: 4, blocked: 0, hpLoss: 4 },
        { tick: 8, raw: 4, blocked: 0, hpLoss: 2 },
      ]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(8);
    });

    it.each([2, 3])("a late gate (turn %i, after orb 0 spilled) puts the cannon on the barrier beat and loses", (turn) => {
      const r = play({
        1: (s) => place(s, "straight_pipe", J2.x, J2.y),
        [turn]: (s) => place(s, "alternator_gate", J1.x, J1.y),
      });
      expect(r.playerShots[0]).toMatchObject({ tick: 5, blocked: 2, hpLoss: 0 });
      expect(r.final.outcome).toBe("defeat");
    });

    it("every legal turn-1 build that skips the gate, or wires it out of phase, loses", () => {
      const results = exhaustiveTurnOneBuilds();
      // 10 free cells × (gate: 8 poses + none) × (pipe: 4 rotations + none), minus overlaps.
      expect(results.total).toBe(3001);
      expect(results.total - results.deadLanes).toBe(147);
      // Exactly one wiring wins: upright gate on [J1] (side → locked clamp), pipe on [J2].
      expect(results.winners.map((w) => w.label)).toEqual(["gate(1,2)r0 pipe(1,1)r0"]);
    }, 60_000);

    it("a dead lane (nothing accepting the core's orb at [J1]) spills every orb and deals no damage", () => {
      // Backs the exhaustive search's shortcut with the worst case: the whole Bin placed, gate turned away.
      const r = play({
        1: (s) => place(place(s, "alternator_gate", J1.x, J1.y, 1), "straight_pipe", J2.x, J2.y),
      });
      expect(r.playerShots).toEqual([]);
      expect(r.playerShields).toEqual([]);
      expect(r.final.outcome).toBe("defeat");
    });
  });

  describe("winning lines", () => {
    it("gate on [J1] + pipe on [J2], left alone, wins cleanly on tick 11 at 2 HP (8–15 tick budget)", () => {
      const r = play({ 1: uprightBuild });
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(11);
      expect(r.ticks).toBeGreaterThanOrEqual(8);
      expect(r.ticks).toBeLessThanOrEqual(15);
      // Straight first: the cannon fires on 3, 7, 11 — every shot slips between barrier beats.
      expect(r.playerShots).toEqual([
        { tick: 3, blocked: 0, hpLoss: 2 },
        { tick: 7, blocked: 0, hpLoss: 2 },
        { tick: 11, blocked: 0, hpLoss: 2 },
      ]);
      // Side second: the clamp lands exactly on each heavy hit.
      expect(r.playerShields).toEqual([4, 8]);
      expect(r.rivalHits).toEqual([
        { tick: 4, raw: 4, blocked: 2, hpLoss: 2 },
        { tick: 8, raw: 4, blocked: 2, hpLoss: 2 },
      ]);
      expect(r.rivalShields).toEqual([5, 9]);
      expect(r.final.player.hp).toBe(2);
      expect(r.final.enemy.hp).toBe(0);
    });

    it("the gate fires straight first (even when flipped), and its switch alternates N / side", () => {
      for (const [build, side] of [
        [uprightBuild, "E"],
        [flippedBuild, "W"],
      ] as const) {
        let s = build(freshState());
        const fired: string[] = [];
        for (let t = 0; t < 6; t++) {
          const r = stepTick(s, PIECE_DEFS, TICK_TOCK);
          for (const e of r.events) if (e.type === "alt_flip" && e.side === "player") fired.push(e.firedDir);
          s = r.nextState;
        }
        expect(fired).toEqual(["N", side, "N"]);
      }
    });
  });
});

describe("Arc 1 · L6 Tick-Tock · hand-steering can't skip the alternation", () => {
  const gateId = (s: CombatState) => pieceAt(s, J1.x, J1.y).instanceId;

  it("Astra's swap line is gone: no clamp in the Bin, and the locked clamp can't reach the lane", () => {
    // Playtest exploit: gate (1,1) + clamp swapped onto the rail on hit turns, gate reset each swap.
    let s = place(freshState(), "straight_pipe", J1.x, J1.y);
    expect(s.tray.some((t) => t.defId === "aegis_clamp")).toBe(false);
    s = place(s, "alternator_gate", J2.x, J2.y);
    expect(s.player.mana).toBe(0);
    // Next turn (fresh 3 mana): the clamp refuses every edit, so it can never sit on [J1] / [J2].
    s = stepTick(s, PIECE_DEFS, TICK_TOCK).nextState;
    expect(s.player.mana).toBe(3);
    const gate = pieceAt(s, J2.x, J2.y);
    const moved = movePiece(s, PIECE_DEFS, gate.instanceId, 0, 1);
    expect(moved.ok).toBe(true);
    for (const cell of [J1, J2]) {
      expect(movePiece(moved.state, PIECE_DEFS, "l06-clamp", cell.x, cell.y, 0, false).ok).toBe(false);
    }
    expect(removePiece(s, PIECE_DEFS, "l06-clamp").ok).toBe(false);
  });

  it("only an upright gate on [J1] takes the core's orb from the South AND outputs into the clamp", () => {
    const s = freshState();
    for (const rotation of ROTATIONS) {
      for (const flipped of [false, true]) {
        const built = place(s, "alternator_gate", J1.x, J1.y, rotation, flipped);
        const ports = getBoardCellMap(built.player.board, PIECE_DEFS).get(`${J1.x},${J1.y}`)!.ports;
        const feedsBoth = ports.S === "input" && ports.N === "output" && ports.E === "output";
        expect(feedsBoth, `r${rotation}${flipped ? "F" : ""}`).toBe(rotation === 0 && !flipped);
      }
    }
  });

  it("re-seating the gate every turn (switch always N) loses even with a rotate on hit turns: the move drops the resting orb", () => {
    // The brief's literal adversary: move the gate every turn (reset → N), and on hit turns 4 / 8
    // also rotate it to r1 so its N output points East at the clamp.
    const actions: Record<number, (s: CombatState) => CombatState> = { 1: uprightBuild };
    for (let t = 2; t <= HORIZON; t++) {
      actions[t] = (s) => reseatInPlace(s, gateId(s), t === 4 || t === 8 ? 1 : 0);
    }
    const r = play(actions);
    expect(r.playerShields).toEqual([]);
    expect(r.final.outcome).toBe("defeat");
    expect(r.ticks).toBe(8);
  });

  it("steering by hand (reset on empty turns, rotate the loaded gate on hit turns) never beats the gate", () => {
    // The sharpest hand-steer: reset the switch only while the gate is empty (odd turns), rotate the
    // loaded gate to r1 on hit turns 4 / 8 so its N output fires East, rotate back on 5 / 9.
    const actions: Record<number, (s: CombatState) => CombatState> = { 1: uprightBuild };
    const spent: Record<number, number> = {};
    for (let t = 2; t <= HORIZON; t++) {
      actions[t] = (s) => {
        let next = s;
        if (t === 4 || t === 8) next = rotateTo(s, gateId(s), 1);
        else if (t % 2 === 1) next = reseatInPlace(s, gateId(s), 0);
        spent[t] = s.player.mana - next.player.mana;
        return next;
      };
    }
    const r = play(actions);
    // At best it ties the hands-off line (same beat, same tick, same HP) — for mana on every hit turn.
    expect(r.final.outcome).toBe("victory");
    expect(r.ticks).toBe(11);
    expect(r.final.player.hp).toBe(2);
    expect(spent[4]).toBeGreaterThan(0);
    expect(spent[8]).toBeGreaterThan(0);
  });

  it("exhaustive multi-turn adversary: nothing beats tick 11 / 2 HP, and every non-alternating win pays on both hit turns", () => {
    // Every move / rotate / flip / remove / place of the Bin, every turn, through tick 11.
    const r = adversarialSearch();
    expect(r.wins.length).toBeGreaterThan(0);
    for (const w of r.wins) {
      expect(w.tick, w.path).toBe(11);
      expect(w.hp, w.path).toBe(2);
      if (!w.alternates) expect(w.freeHitTurns, w.path).toBe(false);
    }
    // Hands-off natural alternation is among the winners…
    expect(r.wins.some((w) => w.alternates && w.freeHitTurns)).toBe(true);
    // …and hand-steered lines (rotating a loaded piece on [J1] at the clamp) exist, but only tie it.
    expect(r.wins.some((w) => !w.alternates)).toBe(true);
    // Lines still alive after tick 11 hold at most 2 HP: any later win is slower AND no healthier.
    expect(r.survivorsAfter11).toBeGreaterThan(0);
    expect(r.bestSurvivorHp).toBeLessThanOrEqual(2);
  }, 300_000);
});

interface BuildResult {
  label: string;
}

/**
 * Every turn-1 build with any subset of the Bin (gate in all 8 poses, pipe in all 4 rotations) on
 * the lane and its flanks (rows 0–2). Orbs can only enter the machine at [J1] from the South, so a
 * build whose [J1] tile has no South input spills every orb and can never deal damage: those are
 * counted as dead lanes (and proven to be inert) instead of simulated in full.
 */
function exhaustiveTurnOneBuilds(): { total: number; deadLanes: number; winners: BuildResult[] } {
  const cells: Array<{ x: number; y: number }> = [];
  for (let y = 0; y <= 2; y++) for (let x = 0; x < TICK_TOCK.boardWidth; x++) cells.push({ x, y });
  const gatePoses = [undefined, ...cells.flatMap((c) => ROTATIONS.flatMap((rotation) => [false, true].map((flipped) => ({ ...c, rotation, flipped }))))];
  const pipePoses = [undefined, ...cells.flatMap((c) => ROTATIONS.map((rotation) => ({ ...c, rotation })))];
  let total = 0;
  let deadLanes = 0;
  const winners: BuildResult[] = [];
  const base = freshState();
  const tryPlace = (s: CombatState, defId: string, p: { x: number; y: number; rotation: Rotation; flipped?: boolean } | undefined) => {
    if (!p) return s;
    const res = placePiece(s, PIECE_DEFS, trayId(s, defId), p.x, p.y, p.rotation, Boolean(p.flipped));
    return res.ok ? res.state : null;
  };
  for (const gate of gatePoses) {
    const s1 = tryPlace(base, "alternator_gate", gate);
    if (!s1) continue;
    for (const pipe of pipePoses) {
      const s2 = tryPlace(s1, "straight_pipe", pipe);
      if (!s2) continue;
      total++;
      const entry = getBoardCellMap(s2.player.board, PIECE_DEFS).get(`${J1.x},${J1.y}`);
      if (!entry || entry.ports.S !== "input") {
        deadLanes++;
        continue;
      }
      let s = s2;
      for (let t = 0; t < 16 && s.outcome === "ongoing"; t++) s = stepTick(s, PIECE_DEFS, TICK_TOCK).nextState;
      if (s.outcome !== "victory") continue;
      const fmt = (n: string, p?: { x: number; y: number; rotation: Rotation; flipped?: boolean }) =>
        p ? `${n}(${p.x},${p.y})r${p.rotation}${p.flipped ? "F" : ""}` : `${n}-`;
      winners.push({ label: [fmt("gate", gate), fmt("pipe", pipe)].join(" ") });
    }
  }
  return { total, deadLanes, winners };
}

interface SearchWin {
  tick: number;
  hp: number;
  /** Every gate firing so far followed the hands-off rhythm: switch 0 → N, 1 → E, 0 → N, … */
  alternates: boolean;
  /** No mana was spent on hit turns 4 and 8. */
  freeHitTurns: boolean;
  path: string;
}

type BinId = "alternator_gate" | "straight_pipe";

/**
 * Exhaustive multi-turn adversary over the whole Bin, using the real action API every turn:
 * keep / re-orient in place (keeps the switch and resting orb) / move or re-seat (any pose on [J1]
 * or [J2]; resets the switch, drops the orb) / remove / place. Off-lane tiles can't be reached by
 * any orb (a 2-piece Bin can't bridge back to the cannon or the clamp), so an off-lane piece is the
 * same as one in the Bin: removing is free and re-placing both pieces costs 3 = the full mana bar,
 * so parking never saves a line. Identical states are merged.
 */
function adversarialSearch(): { wins: SearchWin[]; survivorsAfter11: number; bestSurvivorHp: number } {
  type Opt = { label: string; apply: (s: CombatState) => CombatState | null };
  type Node = { s: CombatState; alternates: boolean; fired: number; freeHitTurns: boolean; path: string };
  const ok = (r: { ok: boolean; state: CombatState }) => (r.ok ? r.state : null);
  const find = (s: CombatState, defId: BinId) => s.player.board.pieces.find((p) => p.defId === defId);
  const poses = (defId: BinId) =>
    ROTATIONS.flatMap((rotation) => (defId === "alternator_gate" ? [false, true] : [false]).map((flipped) => ({ rotation, flipped })));
  const tag = (p: { x: number; y: number; rotation: Rotation; flipped: boolean }) => `(${p.x},${p.y})r${p.rotation}${p.flipped ? "F" : ""}`;

  const optionsFor = (s: CombatState, defId: BinId): Opt[] => {
    const opts: Opt[] = [{ label: "keep", apply: (x) => x }];
    const targets = [J1, J2].flatMap((c) => poses(defId).map((q) => ({ ...c, ...q })));
    const piece = find(s, defId);
    if (!piece) {
      for (const t of targets) {
        opts.push({
          label: `place${tag(t)}`,
          apply: (x) => (find(x, defId) ? null : ok(placePiece(x, PIECE_DEFS, trayId(x, defId), t.x, t.y, t.rotation, t.flipped))),
        });
      }
      return opts;
    }
    opts.push({ label: "remove", apply: (x) => ok(removePiece(x, PIECE_DEFS, find(x, defId)!.instanceId)) });
    for (const q of poses(defId)) {
      if (q.rotation === piece.rotation && q.flipped === Boolean(piece.flipped)) continue;
      opts.push({
        label: `orient r${q.rotation}${q.flipped ? "F" : ""}`,
        apply: (x) => {
          const id = find(x, defId)!.instanceId;
          let cur: CombatState | null = x;
          if (q.flipped !== Boolean(find(x, defId)!.flipped)) cur = ok(flipPiece(x, PIECE_DEFS, id));
          for (let i = 0; i < 4 && cur && find(cur, defId)!.rotation !== q.rotation; i++) cur = ok(rotatePiece(cur, PIECE_DEFS, id, 1));
          return cur;
        },
      });
    }
    for (const t of targets) {
      opts.push({
        label: `move${tag(t)}`,
        apply: (x) => {
          const cur = find(x, defId)!;
          const same = cur.x === t.x && cur.y === t.y && cur.rotation === t.rotation && Boolean(cur.flipped) === t.flipped;
          if (!same) return ok(movePiece(x, PIECE_DEFS, cur.instanceId, t.x, t.y, t.rotation, t.flipped));
          // Re-seat in place: away and back (resets the switch, drops a resting orb).
          const away = ok(movePiece(x, PIECE_DEFS, cur.instanceId, 3, 0));
          return away && ok(movePiece(away, PIECE_DEFS, cur.instanceId, t.x, t.y, t.rotation, t.flipped));
        },
      });
    }
    return opts;
  };

  // Orb ids are bookkeeping only: two boards with equal orb values behave identically.
  const orbKey = (o: { value: number; momentumStreak?: number } | null) => (o ? `${o.value}.${o.momentumStreak ?? 0}` : "-");
  const cellKey = (c: CombatState["player"]["board"]["pieces"][number]["cellStates"][number]) =>
    `${orbKey(c.orb)}/${orbKey(c.secondaryOrb)}/${c.frozenTurns}/${c.overheatTurns}/${c.countdown}/${c.storedValue}/${c.altIndex}`;
  const pieceKey = (p: CombatState["player"]["board"]["pieces"][number]) =>
    `${p.defId}@${p.x},${p.y}r${p.rotation}${p.flipped ? "F" : ""}[${p.cellStates.map(cellKey).join(";")}]`;
  const stateKey = (s: CombatState) =>
    [
      s.player.hp,
      s.player.shield,
      s.enemy.hp,
      s.enemy.shield,
      s.player.board.pieces.map(pieceKey).sort().join(" "),
      s.enemy.board.pieces.map(pieceKey).join(" "),
    ].join("|");

  const wins: SearchWin[] = [];
  let frontier = new Map<string, Node>([["start", { s: freshState(), alternates: true, fired: 0, freeHitTurns: true, path: "" }]]);
  const LAST_TICK = 11;
  for (let tick = 1; tick <= LAST_TICK && frontier.size; tick++) {
    const next = new Map<string, Node>();
    // Different frontier states often build the very same board (moves reset everything): step once.
    const stepCache = new Map<string, { ns: CombatState; flips: Array<{ fromIndex: 0 | 1; firedDir: string }> }>();
    for (const node of frontier.values()) {
      const base: CombatState = { ...node.s, actionHistory: [] };
      const seen = new Set<string>();
      for (const gOpt of optionsFor(base, "alternator_gate")) {
        const afterGate = gOpt.apply(base);
        for (const pOpt of optionsFor(afterGate ?? base, "straight_pipe")) {
          // Gate edit first; if that order is blocked (a swap), try the pipe edit first.
          let built = afterGate && pOpt.apply(afterGate);
          if (!built) {
            const afterPipe = pOpt.apply(base);
            const g2 = afterPipe && optionsFor(afterPipe, "alternator_gate").find((o) => o.label === gOpt.label);
            built = g2 ? g2.apply(afterPipe!) : null;
          }
          if (!built) continue;
          const k = stateKey(built);
          if (seen.has(k)) continue;
          seen.add(k);
          const spent = base.player.mana - built.player.mana;
          let stepped = stepCache.get(k);
          if (!stepped) {
            const r = stepTick(built, PIECE_DEFS, TICK_TOCK);
            const flips = r.events.flatMap((e) => (e.type === "alt_flip" && e.side === "player" ? [{ fromIndex: e.fromIndex, firedDir: e.firedDir }] : []));
            stepped = { ns: r.nextState, flips };
            stepCache.set(k, stepped);
          }
          let { alternates, fired } = node;
          for (const e of stepped.flips) {
            const want = fired % 2;
            if (e.fromIndex !== want || e.firedDir !== (want ? "E" : "N")) alternates = false;
            fired++;
          }
          const freeHitTurns = node.freeHitTurns && !((tick === 4 || tick === 8) && spent > 0);
          const path = `${node.path} T${tick}:${gOpt.label}/${pOpt.label}`;
          const ns = stepped.ns;
          if (ns.outcome === "victory") wins.push({ tick, hp: ns.player.hp, alternates, freeHitTurns, path });
          if (ns.outcome !== "ongoing") continue;
          const nk = `${stateKey(ns)}|${alternates}|${fired % 2}|${freeHitTurns}`;
          if (!next.has(nk)) next.set(nk, { s: ns, alternates, fired, freeHitTurns, path });
        }
      }
    }
    frontier = next;
  }
  return { wins, survivorsAfter11: frontier.size, bestSurvivorHp: Math.max(0, ...[...frontier.values()].map((n) => n.s.player.hp)) };
}
