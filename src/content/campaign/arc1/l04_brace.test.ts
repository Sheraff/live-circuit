import { describe, expect, it } from "vitest";
import { canPlacePiece, flipPiece, movePiece, placePiece, removePiece, rotatePiece } from "../../../engine/actions";
import { createCombatState, simulateAhead, stepTick } from "../../../engine/simulation";
import type { CombatState, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { BRACE } from "./l04_brace";

const ROTATIONS: Rotation[] = [0, 1, 2, 3];
/** Generous horizon: every line here is decided by tick 11. */
const HORIZON = 30;

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type ShieldEvent = Extract<TickEvent, { type: "shield" }>;

/** Nose of the locked Heavy Core (distance 1) and the cell one step further (distance 2). */
const NOSE = { x: 2, y: 1 };
const BEAT = { x: 2, y: 0 };

function freshState(): CombatState {
  return createCombatState(BRACE, PIECE_DEFS);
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

function tick(state: CombatState): CombatState {
  return stepTick(state, PIECE_DEFS, BRACE).nextState;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  /** Ticks on which the rival's cannon fired, with what got through. */
  rivalHits: Array<{ tick: number; raw: number; blocked: number; hpLoss: number }>;
  playerHits: number[];
  playerShields: number[];
}

/**
 * Runs the fight; `actions[turn]` is applied during that turn's action phase (before its tick).
 * Turn `n` is followed by tick `n`.
 */
function play(actions: Record<number, (s: CombatState) => CombatState> = {}): RunLog {
  let state = freshState();
  const log: RunLog = { final: state, ticks: 0, rivalHits: [], playerHits: [], playerShields: [] };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, BRACE);
    log.ticks++;
    for (const e of r.events) {
      if (e.type === "damage") {
        const d = e as DamageEvent;
        if (d.sourceSide === "enemy") log.rivalHits.push({ tick: log.ticks, raw: d.raw, blocked: d.blocked, hpLoss: d.hpLoss });
        else log.playerHits.push(log.ticks);
      }
      if (e.type === "shield" && (e as ShieldEvent).side === "player") log.playerShields.push(log.ticks);
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

/** The intended build: Straight Pipe on the core's nose, Aegis Clamp one step further. */
const alignedBuild = (s: CombatState) => place(place(s, "straight_pipe", NOSE.x, NOSE.y), "aegis_clamp", BEAT.x, BEAT.y);
/** The obvious-looking build: Aegis Clamp straight onto the core's nose (one tick early, every time). */
const noseClamp = (s: CombatState) => place(s, "aegis_clamp", NOSE.x, NOSE.y);

describe("Arc 1 · L4 Brace", () => {
  it("is tagged as the fourth Arc 1 intro level on an XS (3×3) board", () => {
    expect(BRACE).toMatchObject({
      id: "arc1-04-brace",
      arcId: "arc-1",
      levelIndex: 4,
      levelKind: "intro",
      difficulty: 2,
      boardWidth: 3,
      boardHeight: 3,
    });
    // The Pendulum is static: L5 owns the first scripted rival shift.
    expect(BRACE.scriptedEvents).toEqual([]);
  });

  it("builds a legal combat state with locked starter producers and an Aegis Clamp + Straight Pipe Bin", () => {
    expect(() => freshState()).not.toThrow();
    const state = freshState();
    expect(state.player.board.pieces).toHaveLength(BRACE.playerStarterPieces.length);
    expect(state.enemy.board.pieces).toHaveLength(BRACE.enemyInitialPieces.length);
    for (const spec of BRACE.playerStarterPieces) expect(spec.locked).toBe(true);
    const producers = BRACE.playerStarterPieces.map((p) => p.defId).filter((id) => id.endsWith("_core"));
    expect(producers.sort()).toEqual(["heavy_core", "pulse_core"]);
    expect([...BRACE.playerTrayDefIds].sort()).toEqual(["aegis_clamp", "straight_pipe"]);
    // Pipe (1) + Clamp (2) fits the turn-1 budget exactly.
    expect(BRACE.playerMaxMana).toBe(PIECE_DEFS.straight_pipe.cost + PIECE_DEFS.aegis_clamp.cost);
  });

  it("the rival is built only from real rivalTwin hardware", () => {
    for (const spec of BRACE.enemyInitialPieces) {
      const def = PIECE_DEFS[spec.defId];
      expect(def?.owner).toBe("enemy");
      // rivalTwin keeps the player module's name & label.
      expect(Object.values(PIECE_DEFS).some((p) => p.owner === "player" && p.name === def.name)).toBe(true);
    }
  });

  it("both intended placements (pipe on the nose, clamp one step further) are legal on turn 1", () => {
    const s = freshState();
    expect(canPlacePiece(s, PIECE_DEFS, trayId(s, "straight_pipe"), NOSE.x, NOSE.y, 0).ok).toBe(true);
    expect(canPlacePiece(s, PIECE_DEFS, trayId(s, "aegis_clamp"), BEAT.x, BEAT.y, 0).ok).toBe(true);
    expect(canPlacePiece(s, PIECE_DEFS, trayId(s, "aegis_clamp"), NOSE.x, NOSE.y, 0).ok).toBe(true);
    const built = alignedBuild(s);
    expect(built.player.mana).toBe(0);
  });

  it("locked starters refuse rotate / flip / move / remove", () => {
    const s = freshState();
    for (const spec of BRACE.playerStarterPieces) {
      expect(rotatePiece(s, PIECE_DEFS, spec.instanceId).ok).toBe(false);
      expect(flipPiece(s, PIECE_DEFS, spec.instanceId).ok).toBe(false);
      expect(movePiece(s, PIECE_DEFS, spec.instanceId, 1, 2).ok).toBe(false);
      expect(removePiece(s, PIECE_DEFS, spec.instanceId).ok).toBe(false);
    }
  });

  it("forecast: the rival's first heavy hit sits inside the turn-1 Spine window (+1..+3)", () => {
    const window = simulateAhead(freshState(), PIECE_DEFS, BRACE, 3);
    expect(window).toHaveLength(3);
    const hits = window.flatMap((r, i) =>
      r.events.filter((e): e is DamageEvent => e.type === "damage" && e.sourceSide === "enemy").map((e) => ({ at: i + 1, e })),
    );
    expect(hits).toHaveLength(1);
    expect(hits[0].at).toBe(2);
    expect(hits[0].e).toMatchObject({ raw: 3, blocked: 0, hpLoss: 3 }); // red `↓ 3`
  });

  it("forecast: dropping Pipe + Clamp on turn 1 flips that same hit to fully shielded (`↓ ⛨3`)", () => {
    const window = simulateAhead(alignedBuild(freshState()), PIECE_DEFS, BRACE, 3);
    const hit = window[1].events.find((e): e is DamageEvent => e.type === "damage" && e.sourceSide === "enemy");
    expect(hit).toMatchObject({ raw: 3, blocked: 3, hpLoss: 0 });
    // …whereas the nose clamp shields +1 (the empty beat) and the +2 hit still lands.
    const wrong = simulateAhead(noseClamp(freshState()), PIECE_DEFS, BRACE, 3);
    expect(wrong[0].events.some((e) => e.type === "shield" && e.side === "player")).toBe(true);
    expect(wrong[1].events.find((e): e is DamageEvent => e.type === "damage" && e.sourceSide === "enemy")).toMatchObject({
      raw: 3,
      blocked: 0,
      hpLoss: 3,
    });
  });

  it("the Pendulum swings on a strict 3-tick beat (ticks 2, 5, 8, …) for 3", () => {
    const { rivalHits } = play();
    expect(rivalHits.map((h) => h.tick)).toEqual([2, 5, 8]);
    expect(rivalHits.every((h) => h.raw === 3)).toBe(true);
  });

  it("passive play (pure cannon race on the locked attack lane) loses on tick 8", () => {
    const { final, ticks, playerHits } = play();
    expect(final.outcome).toBe("defeat");
    expect(ticks).toBe(8);
    expect(playerHits).toEqual([3, 5, 7]);
    expect(final.enemy.hp).toBe(BRACE.enemyMaxHp - 6);
  });

  it("wrong phase: Aegis Clamp straight on the core's nose shields every EMPTY beat and loses", () => {
    const { final, ticks, playerShields, rivalHits } = play({ 1: noseClamp });
    expect(final.outcome).toBe("defeat");
    expect(ticks).toBe(8);
    expect(playerShields).toEqual([1, 4, 7]);
    expect(rivalHits.every((h) => h.blocked === 0)).toBe(true);
  });

  it("ignoring the shield (pipe only, or pipe pointing nowhere) loses", () => {
    expect(play({ 1: (s) => place(s, "straight_pipe", NOSE.x, NOSE.y) }).final.outcome).toBe("defeat");
    expect(play({ 1: (s) => place(s, "straight_pipe", 1, 2) }).final.outcome).toBe("defeat");
  });

  it("anti-cheese: delaying the nose clamp by any number of turns never lands it on the beat", () => {
    for (let turn = 1; turn <= 7; turn++) {
      const { final, rivalHits } = play({ [turn]: noseClamp });
      expect(final.outcome, `nose clamp placed on turn ${turn}`).toBe("defeat");
      expect(rivalHits.every((h) => h.blocked === 0), `nose clamp placed on turn ${turn}`).toBe(true);
    }
  });

  it("anti-cheese: the locked core keeps its beat — a delayed aligned build still lands on the beat", () => {
    // Late but correct: only the hits before the build land, every later one is fully shielded.
    const late = play({ 2: alignedBuild });
    expect(late.final.outcome).toBe("victory");
    expect(late.rivalHits.filter((h) => h.hpLoss > 0).map((h) => h.tick)).toEqual([2]);
    expect(late.final.player.hp).toBe(BRACE.playerMaxHp - 3);
  });

  it("anti-cheese: no turn-1 placement of the Bin wins except Core → Pipe → Clamp", () => {
    const wins: string[] = [];
    let legal = 0;
    const cells: Array<[number, number]> = [];
    for (let y = 0; y < BRACE.boardHeight; y++) for (let x = 0; x < BRACE.boardWidth; x++) cells.push([x, y]);
    for (const [cx, cy] of cells) {
      for (const cr of ROTATIONS) {
        // Clamp alone.
        const s0 = freshState();
        const clampOnly = placePiece(s0, PIECE_DEFS, trayId(s0, "aegis_clamp"), cx, cy, cr);
        if (!clampOnly.ok) continue;
        legal++;
        if (play({ 1: () => clampOnly.state }).final.outcome === "victory") wins.push(`clamp(${cx},${cy})r${cr}`);
        // Clamp + pipe anywhere.
        for (const [px, py] of cells) {
          for (const pr of ROTATIONS) {
            const both = placePiece(clampOnly.state, PIECE_DEFS, trayId(clampOnly.state, "straight_pipe"), px, py, pr);
            if (!both.ok) continue;
            if (play({ 1: () => both.state }).final.outcome === "victory") {
              wins.push(`clamp(${cx},${cy})r${cr}+pipe(${px},${py})r${pr}`);
            }
          }
        }
      }
    }
    // 9 cells − 3 locked starters = 6 free cells × 4 rotations.
    expect(legal).toBe(6 * 4);
    expect(wins).toEqual([
      `clamp(${BEAT.x},${BEAT.y})r0+pipe(${NOSE.x},${NOSE.y})r0`,
      `clamp(${BEAT.x},${BEAT.y})r0+pipe(${NOSE.x},${NOSE.y})r2`,
    ]);
  });

  it("learning room: one or two misaligned hits are survivable, then fixing the phase still wins", () => {
    // Nose clamp on turn 1 (wrong), eat the tick-2 and tick-5 hits, re-tune on turn 6: move the clamp
    // one step forward and slot the pipe in behind it.
    const fix = (s: CombatState) => {
      const clamp = s.player.board.pieces.find((p) => p.defId === "aegis_clamp")!;
      const moved = movePiece(s, PIECE_DEFS, clamp.instanceId, BEAT.x, BEAT.y);
      if (!moved.ok) throw new Error(moved.reason);
      return place(moved.state, "straight_pipe", NOSE.x, NOSE.y);
    };
    const { final, rivalHits } = play({ 1: noseClamp, 6: fix });
    expect(final.outcome).toBe("victory");
    expect(rivalHits.filter((h) => h.hpLoss > 0).map((h) => h.tick)).toEqual([2, 5]);
    expect(final.player.hp).toBe(BRACE.playerMaxHp - 6);
  });

  it("intended line: Core → Pipe → Clamp on turn 1 blocks every hit and wins in 8–14 ticks", () => {
    const { final, ticks, rivalHits, playerShields, playerHits } = play({ 1: alignedBuild });
    expect(final.outcome).toBe("victory");
    expect(ticks).toBeGreaterThanOrEqual(8);
    expect(ticks).toBeLessThanOrEqual(14);
    expect(ticks).toBe(11);
    expect(playerShields).toEqual([2, 5, 8, 11]);
    expect(rivalHits.map((h) => h.tick)).toEqual([2, 5, 8, 11]);
    expect(rivalHits.every((h) => h.raw === 3 && h.blocked === 3 && h.hpLoss === 0)).toBe(true);
    expect(playerHits).toEqual([3, 5, 7, 9, 11]);
    expect(final.player.hp).toBe(BRACE.playerMaxHp);
  });

  it("the turn-1 build stays valid tick by tick (no stray spills from the guard lane)", () => {
    let s = alignedBuild(freshState());
    for (let i = 0; i < 6; i++) {
      const r = stepTick(s, PIECE_DEFS, BRACE);
      expect(r.events.filter((e) => e.type === "orb_spill" && e.side === "player")).toEqual([]);
      s = r.nextState;
    }
    expect(tick(s).outcome).toBe("ongoing");
  });
});
