import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece, rotatePiece } from "../engine/actions";
import { createCombatState, stepTick } from "../engine/simulation";
import type { CombatState, EncounterDefinition, TickEvent } from "../engine/types";
import { PIECE_DEFS } from "./pieces";
import {
  HOUSE_MONEY,
  MISSING_BEAT,
  PROTO_HIJACK_CANNON,
  PROTO_LIGHTNING_ROD,
  PROTO_LIVE_MIRROR,
  PROTO_REFLECTOR_CRYO,
  PROTO_REFLECTOR_HALL,
  PROTO_REFLECTOR_HEIST,
  PROTO_REFLECTOR_SLEIGHT,
  PROTO_SHUTTLE_LOOP,
  PROTO_SHUTTLE_PINGPONG,
  PROTO_SIPHON_BATTERY,
  PROTO_SIPHON_HEIST,
  PROTO_WRAPPER,
  PROTOTYPE_ENCOUNTERS,
  REFLECTOR_AUDITION_ENCOUNTERS,
} from "./prototypes";
import { ALL_ENCOUNTERS } from "./encounters";

function runTicks(enc: EncounterDefinition, ticks: number, onTurn?: (s: CombatState) => CombatState) {
  let s = createCombatState(enc, PIECE_DEFS);
  const allEvents: Array<{ tick: number; events: TickEvent[] }> = [];
  for (let t = 1; t <= ticks && s.outcome === "ongoing"; t++) {
    if (onTurn) s = onTurn(s);
    const res = stepTick(s, PIECE_DEFS, enc);
    allEvents.push({ tick: t, events: res.events });
    s = res.nextState;
  }
  return { state: s, allEvents };
}

describe("Prototype Lab", () => {
  it("instantiates all 10 prototype encounters cleanly with valid footprints and zero clashes", () => {
    expect(PROTOTYPE_ENCOUNTERS).toHaveLength(10);
    for (const enc of PROTOTYPE_ENCOUNTERS) {
      const { allEvents } = runTicks(enc, 30);
      const clashes = allEvents.flatMap((t) =>
        t.events.filter((e) => e.type === "orb_clash" && e.side === "player"),
      );
      expect(clashes, `${enc.id} should run clash-free`).toHaveLength(0);
      const spills = allEvents.flatMap((t) =>
        t.events.filter((e) => e.type === "orb_spill" && e.side === "player"),
      );
      expect(spills, `${enc.id} should not spill`).toHaveLength(0);
    }
  });

  it("Proto 1 (Shuttle 2× Loop): slides left ↔ right continuously, escalates past 100, and pops with 1 CW click", () => {
    const { allEvents } = runTicks(PROTO_SHUTTLE_LOOP, 48);
    const slides = allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "shuttle_slide" }> => e.type === "shuttle_slide" && e.side === "player")
        .map((e) => ({ tick: t.tick, toLane: e.toLane, toValue: e.toValue })),
    );
    expect(slides.length).toBeGreaterThanOrEqual(8);
    // Alternates strictly 1 → 0 → 1 → 0…
    for (let i = 1; i < slides.length; i++) {
      expect(slides[i].toLane).not.toBe(slides[i - 1].toLane);
    }
    // Orbs climb cleanly past 100!
    const maxVal = Math.max(...slides.map((s) => s.toValue));
    expect(maxVal).toBeGreaterThanOrEqual(100);

    // Find a turn when a large orb (>= 60) sits in valve (1,0), pop with 1 CW click, verify cannon fires!
    let popTurn = -1;
    let s = createCombatState(PROTO_SHUTTLE_LOOP, PIECE_DEFS);
    for (let t = 1; t <= 50; t++) {
      const valveOrb = s.player.board.pieces.find((p) => p.instanceId === "p1-valve")?.cellStates[0].orb;
      if (valveOrb && valveOrb.value >= 60) {
        popTurn = t;
        break;
      }
      s = stepTick(s, PIECE_DEFS, PROTO_SHUTTLE_LOOP).nextState;
    }
    expect(popTurn).toBeGreaterThan(0);
    const pop = runTicks(PROTO_SHUTTLE_LOOP, popTurn + 1, (st) => {
      if (st.turn !== popTurn) return st;
      const res = rotatePiece(st, PIECE_DEFS, "p1-valve", 1);
      expect(res.ok).toBe(true);
      return res.ok ? res.state : st;
    });
    const hits = pop.allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage" && e.sourceSide === "player"),
    );
    expect(hits.some((h) => h.raw >= 60)).toBe(true);
  });

  it("Proto 2 (Shuttle 2× Ping-Pong): 1 Heavy Core doubles BOTH 6-dmg cannon AND ⛨ 4 shield blocking 100% of rival hits", () => {
    const { state, allEvents } = runTicks(PROTO_SHUTTLE_PINGPONG, 20);
    const slides = allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "shuttle_slide" }> => e.type === "shuttle_slide" && e.side === "player")
        .map((e) => ({ tick: t.tick, toLane: e.toLane, from: e.fromValue, to: e.toValue })),
    );
    // Tick 3: attack 3 → 6 (slides to lane 1); Tick 4: shield 2 → 4 (slides back to lane 0)!
    expect(slides.slice(0, 4)).toEqual([
      { tick: 3, toLane: 1, from: 3, to: 6 },
      { tick: 4, toLane: 0, from: 2, to: 4 },
      { tick: 6, toLane: 1, from: 3, to: 6 },
      { tick: 7, toLane: 0, from: 2, to: 4 },
    ]);
    // Zero HP lost! Every rival 4-hit is 100% blocked by the doubled ⛨ 4 shield!
    expect(state.player.hp).toBe(PROTO_SHUTTLE_PINGPONG.playerMaxHp);
  });

  it("Proto 3 (3-Tile Wrapper): echoes through slotted 2× twice (4×/lap) → fires 6, 18, 42, 90 hands-free", () => {
    const { allEvents } = runTicks(PROTO_WRAPPER, 46);
    const echoes = allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "wrapper_echo" }> => e.type === "wrapper_echo" && e.side === "player"),
    );
    expect(echoes.length).toBeGreaterThan(0);
    expect(echoes[0]).toMatchObject({ fromX: 4, fromY: 2, toX: 2, toY: 2, value: 6 });

    const hits = allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage" && e.sourceSide === "player")
        .map((e) => e.raw),
    );
    expect(hits).toContain(6);
    expect(hits).toContain(18);
    expect(hits).toContain(42);
    expect(hits).toContain(90);
  });

  it("Proto 3 (3-Tile Wrapper): hot-swapping socket to Momentum Rail obeys decaying momentum (+1, hop −1 → 0, +1 = +2)", () => {
    const res = runTicks(PROTO_WRAPPER, 14, (s) => {
      if (s.turn !== 1) return s;
      const rm = removePiece(s, PIECE_DEFS, "p2-socket-doubler");
      expect(rm.ok).toBe(true);
      if (!rm.ok) return s;
      const momItem = rm.state.tray.find((t) => t.defId === "momentum_straight")!;
      const pl = placePiece(rm.state, PIECE_DEFS, momItem.trayId, 3, 2, 1, false);
      expect(pl.ok).toBe(true);
      return pl.ok ? pl.state : s;
    });
    const transforms = res.allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "transform" }> => e.type === "transform" && e.side === "player")
        .map((e) => ({ tick: t.tick, from: e.fromValue, to: e.toValue, streak: e.momentumStreak })),
    );
    expect(transforms[0]).toEqual({ tick: 3, from: 3, to: 4, streak: 1 });
    expect(transforms[1]).toEqual({ tick: 5, from: 4, to: 5, streak: 1 });
  });

  it("Proto 3 (3-Tile Wrapper): side-exiting Alternator Gate or Skim Pipe in socket never leaks echoedFromPieceId", () => {
    const tick6 = runTicks(PROTO_WRAPPER, 6, (s) => {
      if (s.turn !== 1) return s;
      const rm = removePiece(s, PIECE_DEFS, "p2-socket-doubler");
      if (!rm.ok) return s;
      const altItem = rm.state.tray.find((t) => t.defId === "alternator_gate")!;
      const pl1 = placePiece(rm.state, PIECE_DEFS, altItem.trayId, 3, 2, 1, true);
      if (!pl1.ok) return s;
      const pipeItem = pl1.state.tray.find((t) => t.defId === "straight_pipe")!;
      const pl2 = placePiece(pl1.state, PIECE_DEFS, pipeItem.trayId, 3, 1, 0, false);
      return pl2.ok ? pl2.state : s;
    });
    const caught = tick6.state.player.board.pieces.find((p) => p.x === 3 && p.y === 1)?.cellStates[0].orb;
    expect(caught?.value).toBe(3);
    expect(caught?.echoedFromPieceId).toBeUndefined();

    const skimRun = runTicks(PROTO_WRAPPER, 7, (s) => {
      if (s.turn !== 1) return s;
      const rm = removePiece(s, PIECE_DEFS, "p2-socket-doubler");
      if (!rm.ok) return s;
      const skimItem = rm.state.tray.find((t) => t.defId === "skim_pipe")!;
      const pl1 = placePiece(rm.state, PIECE_DEFS, skimItem.trayId, 3, 2, 1, true);
      if (!pl1.ok) return s;
      const pipeItem = pl1.state.tray.find((t) => t.defId === "straight_pipe")!;
      const pl2 = placePiece(pl1.state, PIECE_DEFS, pipeItem.trayId, 3, 1, 0, false);
      return pl2.ok ? pl2.state : s;
    });
    const skims = skimRun.allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "skim" }> => e.type === "skim" && e.side === "player"),
    );
    expect(skims.map((e) => [e.inputValue, e.mainValue, e.skimValue])).toEqual([
      [3, 2, 1],
      [2, 1, 1],
      [3, 2, 1],
    ]);
    for (const p of skimRun.state.player.board.pieces) {
      if (p.x === 2 && p.y === 2) continue;
      if (p.x === 3 && p.y === 2) continue;
      for (const cs of p.cellStates) {
        if (cs.orb) expect(cs.orb.echoedFromPieceId).toBeUndefined();
      }
    }
  });

  it("Proto 3 (3-Tile Wrapper): Pulse Core feeding Echo Frame merges returning echo with fresh 2-orb at +IN (zero clash!)", () => {
    // Build a second lane along the open top row y=0 (flowing East, rot 1):
    // Pulse Core (0,0) → Echo Frame +IN (1,0) / ⟲×2 (3,0) wrapping Doubler (2,0) → Cannon (4,0)
    const run = runTicks(PROTO_WRAPPER, 14, (s) => {
      if (s.turn !== 1) return s;
      let st = s;
      const drop = (defId: string, x: number, y: number) => {
        const item = st.tray.find((t) => t.defId === defId)!;
        const r = placePiece(st, PIECE_DEFS, item.trayId, x, y, 1, false);
        expect(r.ok, `place ${defId} at (${x},${y})`).toBe(true);
        if (r.ok) st = r.state;
      };
      drop("pulse_core", 0, 0);
      drop("echo_frame", 1, 0);
      drop("doubler", 2, 0);
      drop("rail_cannon", 4, 0);
      return st;
    });
    // Zero clashes on the board!
    const clashes = run.allEvents.flatMap((t) =>
      t.events.filter((e) => e.type === "orb_clash" && e.side === "player"),
    );
    expect(clashes).toHaveLength(0);
    // +IN at (1,0) merges fresh 2 + echoed 4 → 6!
    const mergesAtIn = run.allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "combine" }> =>
          e.type === "combine" && e.side === "player" && e.x === 1 && e.y === 0,
      ),
    );
    expect(mergesAtIn.length).toBeGreaterThanOrEqual(2);
    expect(mergesAtIn[0]).toMatchObject({ inputValues: [2, 4], outputValue: 6 });
    // Merged 6 runs Doubler one more time → 12, then exits cleanly into Cannon (4,0)!
    const topHits = run.allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "damage" }> =>
          e.type === "damage" && e.sourceSide === "player" && e.x === 4 && e.y === 0,
      ),
    );
    expect(topHits.map((h) => h.raw)).toEqual([12, 12]);
  });

  it("Proto 4 (Siphon · Vault Heist): misses safe charging Capacitor on T3, then steals >= 6 (8-orb) blasts >= 2× in first 20 ticks, starves rival C3 cannon, and wins", () => {
    const { allEvents } = runTicks(PROTO_SIPHON_HEIST, 20);
    // Tick 3: Rival Capacitor is actively charging (storedValue > 0, orb === null) -> Siphon MUST miss!
    const t3 = allEvents.find((t) => t.tick === 3)!;
    expect(
      t3.events.some((e) => e.type === "siphon_miss" && e.sourceSide === "player" && e.column === 2),
    ).toBe(true);
    expect(t3.events.some((e) => e.type === "siphon_tap")).toBe(false);

    // Within first 20 ticks: at least 2 clean steals of a big (>= 6) orb (actually 5× 8-orbs!).
    const bigSteals = allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "siphon_tap" }> =>
          e.type === "siphon_tap" && e.sourceSide === "player" && e.receiverSide === "player" && e.value >= 6,
      ),
    );
    expect(bigSteals.length).toBeGreaterThanOrEqual(2);
    expect(bigSteals.every((s) => s.value === 8)).toBe(true);

    // Rival's C3 cannon (2,4) is completely starved — 0 shots fired!
    const rivalC3Shots = allEvents.flatMap((t) =>
      t.events.filter((e) => e.type === "damage" && e.sourceSide === "enemy" && e.x === 2),
    );
    expect(rivalC3Shots).toHaveLength(0);

    // Stolen 8-orbs exit East through Booster (+2 → 10) into Rail Cannon and win cleanly!
    const playerShots = allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage" && e.sourceSide === "player"),
    );
    expect(playerShots.length).toBeGreaterThanOrEqual(2);
    expect(playerShots.every((h) => h.raw === 10)).toBe(true);

    const fullRun = runTicks(PROTO_SIPHON_HEIST, 60);
    expect(fullRun.state.outcome).toBe("victory");
  });

  it("Proto 5 (Siphon · Enemy Battery): steals rival 5-orbs, splits into BOTH player shield (3) and damage (3), starves rival C3 cannon, zero clashes", () => {
    const { allEvents } = runTicks(PROTO_SIPHON_BATTERY, 24);
    const steals = allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "siphon_tap" }> =>
          e.type === "siphon_tap" && e.sourceSide === "player" && e.receiverSide === "player",
      ),
    );
    expect(steals.length).toBeGreaterThanOrEqual(4);
    expect(steals.every((s) => s.value === 5)).toBe(true);

    // Stolen 5-orbs split symmetrically (⌈5/2⌉ = 3) into BOTH player shield and player damage!
    const playerShields = allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "shield" }> => e.type === "shield" && e.side === "player"),
    );
    const playerDamage = allEvents.flatMap((t) =>
      t.events.filter((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage" && e.sourceSide === "player"),
    );
    expect(playerShields.length).toBeGreaterThanOrEqual(3);
    expect(playerDamage.length).toBeGreaterThanOrEqual(3);
    expect(playerShields.every((s) => s.value === 3)).toBe(true);
    expect(playerDamage.every((d) => d.raw === 3)).toBe(true);

    // Rival's C3 cannon is completely starved (0 hits from x=2)!
    const rivalC3Shots = allEvents.flatMap((t) =>
      t.events.filter((e) => e.type === "damage" && e.sourceSide === "enemy" && e.x === 2),
    );
    expect(rivalC3Shots).toHaveLength(0);
  });

  it("Proto 6 (Reflector · Return to Sender): bounces rival Cryo back to freeze rival C3 tiles, zero player tiles ever frozen, and wins", () => {
    const { state, allEvents } = runTicks(PROTO_REFLECTOR_CRYO, 50);
    const reflects = allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "beam_reflect" }> =>
          e.type === "beam_reflect" && e.beamKind === "cryo" && e.reflectorSide === "player",
      ),
    );
    expect(reflects.length).toBeGreaterThanOrEqual(2);

    const reflectedFreezes = allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "slow_hit" }> =>
          e.type === "slow_hit" && Boolean(e.reflected) && e.targetSide === "enemy" && e.targetX === 2,
      ),
    );
    expect(reflectedFreezes.length).toBeGreaterThanOrEqual(4);

    // ZERO player tiles ever frozen!
    const playerFrozen = allEvents.flatMap((t) =>
      t.events.filter((e) => e.type === "slow_hit" && e.targetSide === "player"),
    );
    expect(playerFrozen).toHaveLength(0);

    // Player engine runs uninterrupted and wins!
    expect(state.outcome).toBe("victory");
  });

  it("Proto 7 (Reflector · Counter-Heist): bounces rival Siphon back to steal rival 5-orbs onto (2,0), outputs East through Booster into second Cannon, zero player orbs stolen", () => {
    const { state, allEvents } = runTicks(PROTO_REFLECTOR_HEIST, 40);
    const reflects = allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "beam_reflect" }> =>
          e.type === "beam_reflect" && e.beamKind === "siphon" && e.reflectorSide === "player",
      ),
    );
    expect(reflects.length).toBeGreaterThanOrEqual(3);

    const counterSteals = allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "siphon_tap" }> =>
          e.type === "siphon_tap" &&
          Boolean(e.reflected) &&
          e.receiverSide === "player" &&
          e.receiverX === 2 &&
          e.receiverY === 0,
      ),
    );
    expect(counterSteals.length).toBeGreaterThanOrEqual(3);
    expect(counterSteals.every((s) => s.value === 5)).toBe(true);

    // Stolen 5-orb exits East out of Reflector (2,0) → Booster (3,0) → Rail Cannon (4,0) for 7 dmg!
    const lootCannonHits = allEvents.flatMap((t) =>
      t.events.filter(
        (e): e is Extract<TickEvent, { type: "damage" }> =>
          e.type === "damage" && e.sourceSide === "player" && e.x === 4 && e.y === 0,
      ),
    );
    expect(lootCannonHits.length).toBeGreaterThanOrEqual(3);
    expect(lootCannonHits.every((h) => h.raw === 7)).toBe(true);

    // ZERO player orbs ever stolen by the rival!
    const playerOrbsStolen = allEvents.flatMap((t) =>
      t.events.filter((e) => e.type === "siphon_tap" && e.targetSide === "player"),
    );
    expect(playerOrbsStolen).toHaveLength(0);

    // Player wins cleanly!
    expect(state.outcome).toBe("victory");
  });

  it("Proto 8 (Boss · Live Mirror): starts with exact mirrored starter machine and loses on passive play (boss 10 HP left)", () => {
    const initial = createCombatState(PROTO_LIVE_MIRROR, PIECE_DEFS);
    expect(initial.enemy.board.pieces).toHaveLength(3);
    expect(initial.enemy.board.pieces.find((p) => p.instanceId === "mirror:p8-core")).toMatchObject({
      defId: "enemy_emitter",
      x: 2,
      y: 0,
      rotation: 0,
    });
    expect(initial.enemy.board.pieces.find((p) => p.instanceId === "mirror:p8-core")?.cellStates[0].orb?.value).toBe(2);
    expect(initial.enemy.board.pieces.find((p) => p.instanceId === "mirror:p8-core")?.cellStates[0].countdown).toBe(2);
    expect(initial.enemy.board.pieces.find((p) => p.instanceId === "mirror:p8-pipe")).toMatchObject({
      defId: "enemy_conduit",
      x: 2,
      y: 1,
      rotation: 0,
    });
    expect(initial.enemy.board.pieces.find((p) => p.instanceId === "mirror:p8-cannon")).toMatchObject({
      defId: "enemy_cannon",
      x: 2,
      y: 2,
      rotation: 0,
    });

    // Doing nothing trades 2 dmg identically every 2 ticks -> player dies at 0 HP with boss at 10 HP!
    const passive = runTicks(PROTO_LIVE_MIRROR, 60);
    expect(passive.state.outcome).toBe("defeat");
    expect(passive.state.player.hp).toBe(0);
    expect(passive.state.enemy.hp).toBe(10);
  });

  it("Proto 8 (Boss · Live Mirror): lags player edits by 1 turn while preserving freeze/orbs on untouched pieces", () => {
    let state = createCombatState(PROTO_LIVE_MIRROR, PIECE_DEFS);
    // Advance 1 tick so the starter 2-orb steps onto the pipe on both boards.
    state = stepTick(state, PIECE_DEFS, PROTO_LIVE_MIRROR).nextState;
    const enemyPipeBefore = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p8-pipe")!;
    expect(enemyPipeBefore.cellStates[0].orb?.value).toBe(2);
    // Freeze the boss's untouched pipe for 2 ticks so it holds its 2-orb through Tick 2.
    enemyPipeBefore.cellStates[0].frozenTurns = 2;

    // Turn 2: place a Cryo Rail at (0, 2) -> does NOT appear on boss during Turn 2 or Tick 2.
    const cryoItem = state.tray.find((t) => t.defId === "cryo_rail")!;
    const placed = placePiece(state, PIECE_DEFS, cryoItem.trayId, 0, 2, 0, false);
    expect(placed.ok).toBe(true);
    state = placed.state;
    const playerCryo = state.player.board.pieces.find((p) => p.defId === "cryo_rail")!;
    expect(state.enemy.board.pieces.some((p) => p.instanceId === `mirror:${playerCryo.instanceId}`)).toBe(false);

    // Tick 2 -> Turn 3: Cryo Rail mirrors onto boss at (0, 2), untouched pipe keeps 2-orb & freeze timer!
    state = stepTick(state, PIECE_DEFS, PROTO_LIVE_MIRROR).nextState;
    expect(state.enemy.board.pieces.find((p) => p.instanceId === `mirror:${playerCryo.instanceId}`)).toMatchObject({
      defId: "enemy_cryo",
      x: 0,
      y: 2,
      rotation: 0,
    });
    const enemyPipeAfterPlace = state.enemy.board.pieces.find((p) => p.instanceId === "mirror:p8-pipe")!;
    expect(enemyPipeAfterPlace.cellStates[0].orb?.value).toBe(2);
    expect(enemyPipeAfterPlace.cellStates[0].frozenTurns).toBe(1);

    // Turn 3: rotate Cryo Rail in place -> boss still has rotation 0 during Turn 3, copies rot 3 on Turn 4.
    const rotated = rotatePiece(state, PIECE_DEFS, playerCryo.instanceId, 1);
    expect(rotated.ok).toBe(true);
    state = rotated.state;
    expect(state.enemy.board.pieces.find((p) => p.instanceId === `mirror:${playerCryo.instanceId}`)?.rotation).toBe(0);
    state = stepTick(state, PIECE_DEFS, PROTO_LIVE_MIRROR).nextState;
    expect(state.enemy.board.pieces.find((p) => p.instanceId === `mirror:${playerCryo.instanceId}`)?.rotation).toBe(3);

    // Turn 4: move Cryo Rail to (4, 1) -> boss mirrors to (4, 3) on Turn 5.
    const moved = movePiece(state, PIECE_DEFS, playerCryo.instanceId, 4, 1, 0, false);
    expect(moved.ok).toBe(true);
    state = moved.state;
    expect(state.enemy.board.pieces.find((p) => p.instanceId === `mirror:${playerCryo.instanceId}`)).toMatchObject({
      x: 0,
      y: 2,
    });
    state = stepTick(state, PIECE_DEFS, PROTO_LIVE_MIRROR).nextState;
    expect(state.enemy.board.pieces.find((p) => p.instanceId === `mirror:${playerCryo.instanceId}`)).toMatchObject({
      x: 4,
      y: 3,
      rotation: 0,
    });

    // Turn 5: remove Cryo Rail -> boss still has it on Turn 5, removes it on Turn 6.
    const removed = removePiece(state, PIECE_DEFS, playerCryo.instanceId);
    expect(removed.ok).toBe(true);
    state = removed.state;
    expect(state.enemy.board.pieces.some((p) => p.instanceId === `mirror:${playerCryo.instanceId}`)).toBe(true);
    state = stepTick(state, PIECE_DEFS, PROTO_LIVE_MIRROR).nextState;
    expect(state.enemy.board.pieces.some((p) => p.instanceId === `mirror:${playerCryo.instanceId}`)).toBe(false);
  });

  it("Proto 8 (Boss · Live Mirror): wins cleanly with HP to spare (non-tie-win) by exploiting the 1-turn lag", () => {
    // Strategy A — 1-Turn-Ahead Cryo Lock:
    // On Turn 1, build Pulse Core (1,3) → +2 Booster (1,2) → Cryo Rail (1,1) plus a Heavy Cannon
    // tucked in col 1: Heavy Core (0,0 rot 1) → Rail Cannon (1,0 rot 1).
    // Because the boss copies 1 turn late, our boosted 4-orb Cryo fires on Tick 4 (2-tick freeze)
    // ONE tick before the boss's copied Cryo can fire on Tick 5, perma-locking the boss's entire
    // col 1 while our Heavy Cannon deals uncontested damage and wins cleanly with HP to spare!
    const cryoLockRun = runTicks(PROTO_LIVE_MIRROR, 60, (s) => {
      if (s.turn !== 1) return s;
      let st = s;
      const drop = (defId: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0, flipped = false) => {
        const item = st.tray.find((t) => t.defId === defId)!;
        const r = placePiece(st, PIECE_DEFS, item.trayId, x, y, rot, flipped);
        expect(r.ok, `place ${defId} at (${x},${y})`).toBe(true);
        if (r.ok) st = r.state;
      };
      drop("pulse_core", 1, 3, 0);
      drop("booster_coil", 1, 2, 0);
      drop("cryo_rail", 1, 1, 0);
      drop("heavy_core", 0, 0, 1);
      drop("rail_cannon", 1, 0, 1);
      return st;
    });
    expect(cryoLockRun.state.outcome).toBe("victory");
    expect(cryoLockRun.state.enemy.hp).toBe(0);
    expect(cryoLockRun.state.player.hp).toBeGreaterThan(0);

    // Strategy B — 1-Turn-Ahead Siphon Heist (steal 4-orbs while boss can only steal 2-orbs!):
    // On Turn 1, upgrade starter p8-pipe (2,3) to a +2 Booster Coil, and wire Pulse Core (1,0 rot 1)
    // → Siphon (2,0 rot 1) → Rail Cannon (2,1 rot 2).
    // Because of 1-turn lag, our Siphon fires on odd ticks (T3, T5, T7…) right when the boss's
    // boosted 4-orb sits on mirror:booster_coil (stealing 4 dmg & starving their cannon!), while
    // the boss's 1-turn-lagged Siphon fires on even ticks (T4, T6, T8…) AFTER our 4-orb already
    // fired, so it can only pickpocket our unboosted 2-orb off the core!
    const siphonRun = runTicks(PROTO_LIVE_MIRROR, 60, (s) => {
      if (s.turn !== 1) return s;
      let st = s;
      const rmPipe = removePiece(st, PIECE_DEFS, "p8-pipe");
      expect(rmPipe.ok).toBe(true);
      if (rmPipe.ok) st = rmPipe.state;
      const drop = (defId: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0, flipped = false) => {
        const item = st.tray.find((t) => t.defId === defId)!;
        const r = placePiece(st, PIECE_DEFS, item.trayId, x, y, rot, flipped);
        expect(r.ok, `place ${defId} at (${x},${y})`).toBe(true);
        if (r.ok) st = r.state;
      };
      drop("booster_coil", 2, 3, 0);
      drop("pulse_core", 1, 0, 1);
      drop("siphon", 2, 0, 1);
      drop("rail_cannon", 2, 1, 2);
      return st;
    });
    expect(siphonRun.state.outcome).toBe("victory");
    expect(siphonRun.state.enemy.hp).toBe(0);
    expect(siphonRun.state.player.hp).toBeGreaterThan(0);
  });

  it("Proto 9 (Weld · Hijack Cannon): steals rival 5-orbs on C3, shoots 5 dmg straight back next tick, starves rival C3 cannon, and wins", () => {
    const { state, allEvents } = runTicks(PROTO_HIJACK_CANNON, 60);
    // Zero player or rival clashes/spills!
    const allClashes = allEvents.flatMap((t) => t.events.filter((e) => e.type === "orb_clash"));
    const allSpills = allEvents.flatMap((t) => t.events.filter((e) => e.type === "orb_spill"));
    expect(allClashes).toHaveLength(0);
    expect(allSpills).toHaveLength(0);

    const steals = allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "siphon_tap" }> => e.type === "siphon_tap" && e.sourceSide === "player")
        .map((e) => ({ tick: t.tick, value: e.value })),
    );
    expect(steals.length).toBeGreaterThanOrEqual(10);
    expect(steals[0]).toEqual({ tick: 3, value: 5 });
    expect(steals.every((s) => s.value === 5)).toBe(true);

    // Every stolen 5-orb fires 5 damage out the welded Rail Cannon (3,2) on the very next tick!
    const shots = allEvents.flatMap((t) =>
      t.events
        .filter((e): e is Extract<TickEvent, { type: "damage" }> => e.type === "damage" && e.sourceSide === "player")
        .map((e) => ({ tick: t.tick, x: e.x, y: e.y, raw: e.raw })),
    );
    expect(shots[0]).toEqual({ tick: 4, x: 3, y: 2, raw: 5 });
    expect(shots.every((s) => s.x === 3 && s.y === 2 && s.raw === 5)).toBe(true);

    // Rival's C3 cannon (2,3) is completely starved (0 shots fired)!
    const rivalC3Shots = allEvents.flatMap((t) =>
      t.events.filter((e) => e.type === "damage" && e.sourceSide === "enemy" && e.x === 2),
    );
    expect(rivalC3Shots).toHaveLength(0);

    expect(state.outcome).toBe("victory");
    expect(state.player.hp).toBeGreaterThan(0);
  });

  it("Proto 10 (Weld · Lightning Rod): taking 4 dmg triggers a boosted 2-tick Cryo beam up C3 next tick, cutting the rival Hammer in half to win", () => {
    const { state, allEvents } = runTicks(PROTO_LIGHTNING_ROD, 40);
    const allClashes = allEvents.flatMap((t) => t.events.filter((e) => e.type === "orb_clash"));
    const allSpills = allEvents.flatMap((t) => t.events.filter((e) => e.type === "orb_spill"));
    expect(allClashes).toHaveLength(0);
    expect(allSpills).toHaveLength(0);

    // Tick 4: rival 4-dmg Hammer lands -> Lightning Rod produces a 4-orb retaliation charge!
    const t4 = allEvents.find((t) => t.tick === 4)!;
    expect(t4.events).toContainEqual(
      expect.objectContaining({ type: "damage", sourceSide: "enemy", targetSide: "player", raw: 4, hpLoss: 4 }),
    );
    expect(t4.events).toContainEqual(
      expect.objectContaining({ type: "produce", side: "player", x: 2, y: 2, value: 4, source: "retaliation" }),
    );

    // Tick 5: welded Cryo Rail fires a boosted 2-tick piercing Cryo beam up C3 freezing all 4 Hammer tiles!
    const t5Freezes = allEvents
      .find((t) => t.tick === 5)!
      .events.filter((e): e is Extract<TickEvent, { type: "slow_hit" }> => e.type === "slow_hit" && e.sourceSide === "player");
    expect(t5Freezes).toHaveLength(4);
    expect(t5Freezes.every((h) => h.targetX === 2 && h.duration === 2 && h.orbValue === 4)).toBe(true);

    // Player wins cleanly with HP to spare!
    expect(state.outcome).toBe("victory");
    expect(state.player.hp).toBeGreaterThan(0);

    // Without Lightning Rod, the uncontested 4-dmg Hammer kills the player!
    const withoutRod = runTicks(PROTO_LIGHTNING_ROD, 40, (s) => {
      if (s.turn !== 1) return s;
      const rm = removePiece(s, PIECE_DEFS, "p12-rod");
      expect(rm.ok).toBe(true);
      return rm.ok ? rm.state : s;
    });
    expect(withoutRod.state.outcome).toBe("defeat");
  });
});

function dropFromTray(
  state: CombatState,
  defId: string,
  x: number,
  y: number,
  rot: 0 | 1 | 2 | 3 = 0,
  flipped = false,
): CombatState {
  const item = state.tray.find((t) => t.defId === defId);
  expect(item, `tray should contain ${defId}`).toBeDefined();
  const res = placePiece(state, PIECE_DEFS, item!.trayId, x, y, rot, flipped);
  expect(res.ok, `place ${defId} at (${x},${y}) r${rot}${flipped ? "F" : ""}: ${res.ok ? "" : res.reason}`).toBe(true);
  return res.ok ? res.state : state;
}

function playerClashes(allEvents: Array<{ tick: number; events: TickEvent[] }>) {
  return allEvents.flatMap((t) => t.events.filter((e) => e.type === "orb_clash" && e.side === "player"));
}

describe("Reflector Audition Puzzles", () => {
  it("registers all 4 audition puzzles in ALL_ENCOUNTERS with globally unique instanceIds", () => {
    expect(REFLECTOR_AUDITION_ENCOUNTERS).toHaveLength(4);
    const allIds = new Set(ALL_ENCOUNTERS.map((e) => e.id));
    for (const enc of REFLECTOR_AUDITION_ENCOUNTERS) {
      expect(allIds.has(enc.id)).toBe(true);
      const s = createCombatState(enc, PIECE_DEFS);
      expect(s.outcome).toBe("ongoing");
    }
    const seenInstanceIds = new Set<string>();
    for (const enc of REFLECTOR_AUDITION_ENCOUNTERS) {
      const specs = [
        ...enc.playerStarterPieces,
        ...enc.enemyInitialPieces,
        ...enc.scriptedEvents.flatMap((ev) => (ev.action.type === "place_piece" ? [ev.action.piece] : [])),
      ];
      for (const spec of specs) {
        expect(seenInstanceIds.has(spec.instanceId), `duplicate instanceId ${spec.instanceId}`).toBe(false);
        seenInstanceIds.add(spec.instanceId);
      }
    }
  });

  describe("1. The Missing Beat", () => {
    it("loses on passive play", () => {
      const { state } = runTicks(MISSING_BEAT, 40);
      expect(state.outcome).toBe("defeat");
    });

    it("loses when substituting Armor for Reflector (rival Clamps still cover every beat)", () => {
      const armorVariant: EncounterDefinition = {
        ...MISSING_BEAT,
        playerTrayDefIds: ["armor_block", "straight_pipe", "elbow_pipe"],
      };
      const { state } = runTicks(armorVariant, 40, (s) => {
        if (s.turn !== 1) return s;
        let st = dropFromTray(s, "armor_block", 1, 0, 0);
        st = dropFromTray(st, "elbow_pipe", 1, 3, 1, true);
        st = dropFromTray(st, "straight_pipe", 1, 2, 0);
        return st;
      });
      expect(state.outcome).toBe("defeat");
      expect(state.enemy.hp).toBe(MISSING_BEAT.enemyMaxHp);
    });

    it("wins on T11 at 5/17 HP with 0 clashes using the intended Reflector build", () => {
      const { state, allEvents } = runTicks(MISSING_BEAT, 30, (s) => {
        if (s.turn !== 1) return s;
        let st = dropFromTray(s, "reflector", 1, 0, 0);
        st = dropFromTray(st, "elbow_pipe", 1, 3, 1, true);
        st = dropFromTray(st, "straight_pipe", 1, 2, 0);
        return st;
      });
      expect(state.outcome).toBe("victory");
      expect(allEvents.at(-1)?.tick).toBe(11);
      expect(state.player.hp).toBe(5);
      expect(state.enemy.hp).toBe(0);
      expect(playerClashes(allEvents)).toHaveLength(0);
    });
  });

  describe("2. Sleight of Hand", () => {
    it("loses on passive play", () => {
      const { state } = runTicks(PROTO_REFLECTOR_SLEIGHT, 40);
      expect(state.outcome).toBe("defeat");
    });

    it("loses with Armor-only defense", () => {
      const { state } = runTicks(PROTO_REFLECTOR_SLEIGHT, 40, (s) => {
        if (s.turn !== 1) return s;
        return dropFromTray(s, "armor_block", 3, 0, 0);
      });
      expect(state.outcome).toBe("defeat");
    });

    it("wins on T13 at 6/6 HP with 0 clashes using Reflector + Armor + Rail Cannon", () => {
      const { state, allEvents } = runTicks(PROTO_REFLECTOR_SLEIGHT, 30, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, "reflector", 1, 0, 0);
          st = dropFromTray(st, "armor_block", 3, 0, 0);
          return st;
        }
        if (s.turn === 2) {
          return dropFromTray(s, "rail_cannon", 2, 0, 1);
        }
        return s;
      });
      expect(state.outcome).toBe("victory");
      expect(allEvents.at(-1)?.tick).toBe(13);
      expect(state.player.hp).toBe(6);
      expect(state.enemy.hp).toBe(0);
      expect(playerClashes(allEvents)).toHaveLength(0);
    });
  });

  describe("3. House Money", () => {
    it("loses on passive play", () => {
      const { state } = runTicks(HOUSE_MONEY, 40);
      expect(state.outcome).toBe("defeat");
    });

    it("loses with Armor-only jam (no Reflector)", () => {
      const { state } = runTicks(HOUSE_MONEY, 40, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, "armor_block", 1, 0, 0);
          st = dropFromTray(st, "booster_coil", 2, 3, 1);
          st = dropFromTray(st, "straight_pipe", 3, 3, 1);
          return st;
        }
        return s;
      });
      expect(state.outcome).toBe("defeat");
    });

    it("Heist Burst line wins on T8 with 0 clashes", () => {
      const { state, allEvents } = runTicks(HOUSE_MONEY, 30, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, "reflector", 1, 2, 3);
          st = dropFromTray(st, "booster_coil", 1, 1, 0);
          return st;
        }
        if (s.turn === 2) {
          return dropFromTray(s, "rail_cannon", 1, 0, 0);
        }
        return s;
      });
      expect(state.outcome).toBe("victory");
      expect(allEvents.at(-1)?.tick).toBe(8);
      expect(state.enemy.hp).toBe(0);
      expect(playerClashes(allEvents)).toHaveLength(0);
    });

    it("Shield Heist line wins on T11 at 15/15 HP with 0 clashes", () => {
      const { state, allEvents } = runTicks(HOUSE_MONEY, 30, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, "reflector", 1, 1, 2);
          st = dropFromTray(st, "aegis_clamp", 0, 1, 3);
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, "booster_coil", 2, 3, 1);
          st = dropFromTray(st, "straight_pipe", 3, 3, 1);
          st = dropFromTray(st, "armor_block", 3, 0, 0);
          return st;
        }
        return s;
      });
      expect(state.outcome).toBe("victory");
      expect(allEvents.at(-1)?.tick).toBe(11);
      expect(state.player.hp).toBe(15);
      expect(state.enemy.hp).toBe(0);
      expect(playerClashes(allEvents)).toHaveLength(0);
    });

    it("Live Rotate Bank-Shot line wins on T9 with 0 clashes", () => {
      const { state, allEvents } = runTicks(HOUSE_MONEY, 30, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, "reflector", 1, 1, 2);
          st = dropFromTray(st, "aegis_clamp", 0, 1, 3);
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, "rail_cannon", 1, 0, 0);
          st = dropFromTray(st, "booster_coil", 2, 3, 1);
          st = dropFromTray(st, "straight_pipe", 3, 3, 1);
          return st;
        }
        if (s.turn === 3) {
          return dropFromTray(s, "armor_block", 3, 0, 0);
        }
        if (s.turn === 6) {
          // After banking two 4-shields (T3 & T5), rotate the Reflector West → North to fire stolen 4-orbs into the Cannon above.
          const refl = s.player.board.pieces.find((p) => p.defId === "reflector")!;
          const rot = rotatePiece(s, PIECE_DEFS, refl.instanceId, 1);
          expect(rot.ok).toBe(true);
          return rot.ok ? rot.state : s;
        }
        return s;
      });
      expect(state.outcome).toBe("victory");
      expect(allEvents.at(-1)?.tick).toBe(9);
      expect(state.enemy.hp).toBe(0);
      expect(playerClashes(allEvents)).toHaveLength(0);
    });

    it("Gun Jam line wins on T10 with 0 clashes", () => {
      const { state, allEvents } = runTicks(HOUSE_MONEY, 30, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, "armor_block", 1, 0, 0);
          st = dropFromTray(st, "reflector", 3, 0, 0);
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, "booster_coil", 2, 3, 1);
          st = dropFromTray(st, "rail_cannon", 3, 3, 1);
          return st;
        }
        return s;
      });
      expect(state.outcome).toBe("victory");
      expect(allEvents.at(-1)?.tick).toBe(10);
      expect(state.enemy.hp).toBe(0);
      expect(playerClashes(allEvents)).toHaveLength(0);
    });
  });

  describe("4. Hall of Mirrors", () => {
    it("loses on passive play", () => {
      const { state } = runTicks(PROTO_REFLECTOR_HALL, 40);
      expect(state.outcome).toBe("defeat");
    });

    it("loses with Armor-only defense", () => {
      const { state } = runTicks(PROTO_REFLECTOR_HALL, 40, (s) => {
        if (s.turn === 1) {
          return dropFromTray(s, "armor_block", 2, 0, 0);
        }
        return s;
      });
      expect(state.outcome).toBe("defeat");
    });

    it("Combiner build wins on T17 with 0 clashes", () => {
      const { state, allEvents } = runTicks(PROTO_REFLECTOR_HALL, 30, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, "reflector", 3, 2, 2);
          st = dropFromTray(st, "armor_block", 2, 0, 0);
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, "reflector", 1, 3, 0);
          st = dropFromTray(st, "rail_cannon", 2, 1, 0);
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, "combiner", 2, 2, 0);
          st = dropFromTray(st, "elbow_pipe", 2, 3, 1, true);
          return st;
        }
        return s;
      });
      expect(state.outcome).toBe("victory");
      expect(allEvents.at(-1)?.tick).toBe(17);
      expect(state.enemy.hp).toBe(0);
      expect(playerClashes(allEvents)).toHaveLength(0);
    });

    it("Cannon-flip build wins on T15 with 0 clashes", () => {
      const { state, allEvents } = runTicks(PROTO_REFLECTOR_HALL, 30, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, "reflector", 3, 1, 2);
          st = dropFromTray(st, "rail_cannon", 2, 1, 3);
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, "reflector", 1, 1, 0);
          st = dropFromTray(st, "armor_block", 2, 0, 0);
          return st;
        }
        if (s.turn === 10) {
          const gun = s.player.board.pieces.find((p) => p.defId === "rail_cannon")!;
          const rot1 = rotatePiece(s, PIECE_DEFS, gun.instanceId, 1);
          expect(rot1.ok).toBe(true);
          if (!rot1.ok) return s;
          const rot2 = rotatePiece(rot1.state, PIECE_DEFS, gun.instanceId, 1);
          expect(rot2.ok).toBe(true);
          return rot2.ok ? rot2.state : rot1.state;
        }
        return s;
      });
      expect(state.outcome).toBe("victory");
      expect(allEvents.at(-1)?.tick).toBe(15);
      expect(state.enemy.hp).toBe(0);
      expect(playerClashes(allEvents)).toHaveLength(0);
    });
  });
});
