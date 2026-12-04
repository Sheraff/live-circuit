import { describe, expect, it } from "vitest";
import {
  DIRECTIONS,
  getAlternatorOutputs,
  getCrossoverConfig,
  getFootprint,
  getSplitterOutputs,
  inBounds,
  validateFootprint,
} from "../engine/geometry";
import { createCombatState, stepTick } from "../engine/simulation";
import type { BoardState, CombatState, EncounterDefinition, TickEvent, TickResult } from "../engine/types";
import { BRIDGE, CRUCIBLE, ENCOUNTERS, FOUNDRY, METRONOME, PLAYER_STARTER_PIECES, PLAYER_TRAY_DEF_IDS } from "./encounters";
import { ENEMY_PIECES, PIECE_DEFS, PLAYER_PIECES } from "./pieces";

function simulate(encounter: EncounterDefinition, ticks: number): { results: TickResult[]; final: CombatState } {
  let state = createCombatState(encounter, PIECE_DEFS);
  const results: TickResult[] = [];
  for (let i = 0; i < ticks && state.outcome === "ongoing"; i++) {
    const r = stepTick(state, PIECE_DEFS, encounter);
    results.push(r);
    state = r.nextState;
  }
  return { results, final: state };
}

type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type ShieldEvent = Extract<TickEvent, { type: "shield" }>;

/** `tick → [x, raw]` for every damage event emitted by `side`. */
function damageByTick(results: TickResult[], side: "player" | "enemy"): Record<number, Array<[number, number]>> {
  const out: Record<number, Array<[number, number]>> = {};
  results.forEach((r, i) => {
    const hits = r.events.filter((e): e is DamageEvent => e.type === "damage" && e.sourceSide === side);
    if (hits.length) out[i + 1] = hits.map((h): [number, number] => [h.x, h.raw]).sort((a, b) => a[0] - b[0]);
  });
  return out;
}

/** `tick → [x, value]` for every shield event on `side`. */
function shieldByTick(results: TickResult[], side: "player" | "enemy"): Record<number, Array<[number, number]>> {
  const out: Record<number, Array<[number, number]>> = {};
  results.forEach((r, i) => {
    const hits = r.events.filter((e): e is ShieldEvent => e.type === "shield" && e.side === side);
    if (hits.length) out[i + 1] = hits.map((h): [number, number] => [h.x, h.value]).sort((a, b) => a[0] - b[0]);
  });
  return out;
}

function ticksWith(results: TickResult[], pred: (e: TickEvent) => boolean): number[] {
  return results.flatMap((r, i) => (r.events.some(pred) ? [i + 1] : []));
}

const NEW_PLAYER_PIECES = [
  "heavy_core",
  "alternator_gate",
  "splitter_wedge",
  "crossover_bridge",
  "booster_coil",
  "t_regulator",
  "boost_elbow",
];

const NEW_ENEMY_PIECES = ["enemy_alternator", "enemy_splitter", "enemy_adder", "enemy_spacer", "enemy_elbow", "enemy_crossover"];

describe("piece kit", () => {
  it("defines unique ids with consistent ownership and footprints", () => {
    const all = [...PLAYER_PIECES, ...ENEMY_PIECES];
    expect(new Set(all.map((d) => d.id)).size).toBe(all.length);
    for (const def of PLAYER_PIECES) expect(def.owner).not.toBe("enemy");
    for (const def of ENEMY_PIECES) expect(def.owner).toBe("enemy");
    for (const id of [...NEW_PLAYER_PIECES, ...NEW_ENEMY_PIECES]) expect(PIECE_DEFS[id]).toBeDefined();
    for (const def of all) {
      expect(def.cells[0]).toMatchObject({ dx: 0, dy: 0 });
      const keys = def.cells.map((c) => `${c.dx},${c.dy}`);
      expect(new Set(keys).size).toBe(keys.length);
      for (const c of def.cells) {
        if (c.kind === "producer") expect(c.producer).toBeDefined();
        if (c.kind === "accumulator") expect(c.accumulator).toBeDefined();
        if (c.kind === "adder") expect(c.adder?.delta).toBe(2);
      }
    }
  });

  it("router configs agree with their ports (1 input, the 2 configured outputs)", () => {
    for (const def of [...PLAYER_PIECES, ...ENEMY_PIECES]) {
      for (const c of def.cells) {
        const inputs = DIRECTIONS.filter((d) => c.ports[d] === "input");
        const outputs = DIRECTIONS.filter((d) => c.ports[d] === "output");
        if (c.kind === "alternator" || c.kind === "splitter") {
          const pair = c.kind === "alternator" ? getAlternatorOutputs(c) : getSplitterOutputs(c);
          expect(c.kind === "alternator" ? c.alternator : c.splitter).toBeDefined();
          expect(inputs).toHaveLength(1);
          expect(pair[0]).not.toBe(pair[1]);
          expect([...pair].sort()).toEqual([...outputs].sort());
        }
        if (c.kind === "crossover") {
          const { laneA, laneB } = getCrossoverConfig(c);
          expect(c.ports[laneA.in]).toBe("input");
          expect(c.ports[laneB.in]).toBe("input");
          expect(c.ports[laneA.out]).toBe("output");
          expect(c.ports[laneB.out]).toBe("output");
          // Straight, orthogonal lanes covering all four sides.
          expect(new Set([laneA.in, laneA.out, laneB.in, laneB.out]).size).toBe(4);
        }
      }
    }
  });

  it("keeps the Metronome opener: 2 elbows, 2 straights, alternator & booster", () => {
    const owned = [...PLAYER_STARTER_PIECES.map((p) => p.defId), ...PLAYER_TRAY_DEF_IDS];
    const count = (id: string) => owned.filter((d) => d === id).length;
    expect(count("elbow_pipe")).toBe(2);
    expect(count("straight_pipe")).toBe(2);
    expect(count("alternator_gate")).toBe(1);
    expect(count("booster_coil")).toBe(1);
    expect(PIECE_DEFS.overclock_arm.cells).toHaveLength(3);
    expect(PIECE_DEFS.t_regulator.cells.map((c) => c.kind)).toEqual(["alternator", "shield_sink"]);
    expect(PIECE_DEFS.boost_elbow.cells.map((c) => c.kind)).toEqual(["adder", "conduit"]);
  });

  it("opens dual-producer strategies: Metronome offers a heavy core, the Twin Foundry a second pulse core", () => {
    expect(METRONOME.playerTrayDefIds).toContain("heavy_core");
    expect(FOUNDRY.playerTrayDefIds).toContain("pulse_core");
    expect(CRUCIBLE.enemyInitialPieces.find((p) => p.instanceId === "c-standby-booster")).toMatchObject({
      defId: "enemy_adder",
      x: 2,
      y: 1,
    });
    expect(CRUCIBLE.enemyInitialPieces.some((p) => p.instanceId === "c-standby-pipe")).toBe(false);
  });

  it("puts every new player piece in at least one encounter kit, and every new rival piece on a board", () => {
    const playerIds = new Set(
      ENCOUNTERS.flatMap((e) => [...e.playerStarterPieces.map((p) => p.defId), ...e.playerTrayDefIds]),
    );
    for (const id of NEW_PLAYER_PIECES) expect(playerIds.has(id)).toBe(true);
    const enemyIds = new Set(
      ENCOUNTERS.flatMap((e) => [
        ...e.enemyInitialPieces.map((p) => p.defId),
        ...e.scriptedEvents.flatMap((s) => (s.action.type === "place_piece" ? [s.action.piece.defId] : [])),
      ]),
    );
    for (const id of ["enemy_alternator", "enemy_splitter", "enemy_adder", "enemy_spacer"]) expect(enemyIds.has(id)).toBe(true);
  });
});

describe("encounter roster", () => {
  it("ramps difficulty 1 → 4 across four distinct board shapes", () => {
    expect(ENCOUNTERS.map((e) => e.id)).toEqual(["metronome", "bridge", "crucible", "foundry"]);
    expect(ENCOUNTERS.map((e) => e.difficulty)).toEqual([1, 2, 3, 4]);
    expect(ENCOUNTERS.map((e) => [e.boardWidth, e.boardHeight])).toEqual([
      [5, 5],
      [6, 4],
      [4, 6],
      [6, 5],
    ]);
    expect(ENCOUNTERS.map((e) => [e.playerMaxHp, e.enemyMaxHp, e.playerMaxMana])).toEqual([
      [26, 22, 3],
      [24, 26, 4],
      [24, 24, 3],
      [28, 32, 4],
    ]);
  });

  it("places the documented obstacles", () => {
    expect(METRONOME.playerBlockedCells ?? []).toEqual([]);
    expect(BRIDGE.playerBlockedCells).toEqual([
      { x: 2, y: 1 },
      { x: 3, y: 2 },
    ]);
    expect(CRUCIBLE.playerBlockedCells).toEqual([
      { x: 0, y: 2 },
      { x: 3, y: 3 },
    ]);
    expect(CRUCIBLE.enemyBlockedCells).toEqual([
      { x: 0, y: 3 },
      { x: 3, y: 2 },
    ]);
    const pillars = [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ];
    expect(FOUNDRY.playerBlockedCells).toEqual(pillars);
    expect(FOUNDRY.enemyBlockedCells).toEqual(pillars);
    const state = createCombatState(FOUNDRY, PIECE_DEFS);
    expect(state.player.board.blockedCells).toEqual(pillars);
    expect(state.enemy.board.blockedCells).toEqual(pillars);
  });
});

describe.each(ENCOUNTERS.map((e) => [e.id, e] as const))("encounter %s integrity", (_id, encounter) => {
  it("has valid geometry and references", () => {
    for (const c of [...(encounter.playerBlockedCells ?? []), ...(encounter.enemyBlockedCells ?? [])]) {
      expect(inBounds({ width: encounter.boardWidth, height: encounter.boardHeight }, c.x, c.y)).toBe(true);
    }
    for (const defId of encounter.playerTrayDefIds) {
      expect(PIECE_DEFS[defId]?.owner).not.toBe("enemy");
    }
    for (const p of encounter.playerStarterPieces) {
      expect(PIECE_DEFS[p.defId].owner).not.toBe("enemy");
      expect(p.locked).toBeFalsy();
    }
    for (const p of encounter.enemyInitialPieces) expect(PIECE_DEFS[p.defId].owner).not.toBe("player");
    // createCombatState validates bounds/overlaps/obstacles and throws otherwise.
    const state = createCombatState(encounter, PIECE_DEFS);
    expect(state.turn).toBe(1);
    expect(state.player.board).toMatchObject({ width: encounter.boardWidth, height: encounter.boardHeight });
    expect(state.enemy.board).toMatchObject({ width: encounter.boardWidth, height: encounter.boardHeight });
    expect(state.player.mana).toBe(encounter.playerMaxMana);
    expect(state.tray).toHaveLength(encounter.playerTrayDefIds.length);
    // Turn 1 is alive: the player's starter holds a primed orb.
    expect(state.player.board.pieces.some((p) => p.cellStates.some((c) => c.orb))).toBe(true);
  });

  it("scripted events reference valid pieces and placements at their turn", () => {
    expect(encounter.scriptedEvents.length).toBeGreaterThan(0);
    let state = createCombatState(encounter, PIECE_DEFS);
    const maxTurn = Math.max(...encounter.scriptedEvents.map((e) => e.turn));
    while (state.turn < maxTurn) {
      const upcoming = encounter.scriptedEvents.filter((e) => e.turn === state.turn + 1);
      const r = stepTick(state, PIECE_DEFS, encounter);
      // Validate each scripted action against the board it applies to (same tick, without scripts).
      let board: BoardState = stepTick(state, PIECE_DEFS).nextState.enemy.board;
      for (const ev of upcoming) {
        const action = ev.action;
        if (action.type === "place_piece") {
          const def = PIECE_DEFS[action.piece.defId];
          expect(def.owner).not.toBe("player");
          const fp = getFootprint(def, action.piece.x, action.piece.y, action.piece.rotation);
          expect(validateFootprint(board, PIECE_DEFS, fp)).toEqual({ ok: true });
          board = { ...board, pieces: [...board.pieces, { ...action.piece, cellStates: [] }] };
        } else {
          const target = board.pieces.find((p) => p.instanceId === action.instanceId);
          expect(target).toBeDefined();
          if (action.type === "remove_piece") {
            // Removed pieces are empty at that moment: scripts never silently delete an orb — except
            // the Metronome overclock, whose swap deliberately swallows the in-flight ping (silent tick 5).
            if (encounter.id !== "metronome") {
              expect(target!.cellStates.every((c) => c.orb === null && c.secondaryOrb === null)).toBe(true);
            }
            board = { ...board, pieces: board.pieces.filter((p) => p.instanceId !== action.instanceId) };
          }
        }
      }
      if (upcoming.length) {
        expect(r.events.some((e) => e.type === "script_event")).toBe(true);
        expect(r.nextState.lastAnnouncement).toBe(upcoming.at(-1)!.announcement);
      }
      state = r.nextState;
    }
  });

  it("runs 12 passive ticks: constant motion, rival deals damage, no accidental rival spills or clashes", () => {
    const { results, final } = simulate(encounter, 12);
    expect(results.length).toBeGreaterThanOrEqual(10);
    expect(final.player.hp).toBeLessThan(final.player.maxHp);
    // Every tick shows something moving (or spilling) on screen.
    for (const r of results) expect(r.events.some((e) => e.type === "orb_move" || e.type === "orb_spill")).toBe(true);
    // The rival machine is clean: no clashes; the only spills are the Crucible's telegraphed standby emitter.
    expect(ticksWith(results, (e) => e.type === "orb_clash" && e.side === "enemy")).toEqual([]);
    const spills = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "orb_spill" && e.side === "enemy" ? [[i + 1, e.fromX, e.fromY, e.reason]] : [])),
    );
    expect(spills).toEqual(encounter.id === "crucible" ? [[2, 2, 0, "port_mismatch"]] : []);
  });

  it("cannot be switched off by a single player cryo column", () => {
    const hasCryo = [...encounter.playerTrayDefIds, ...encounter.playerStarterPieces.map((p) => p.defId)].includes("cryo_rail");
    if (!hasCryo) return;
    // For each column, find the frontmost rival tile (what a player cryo would freeze). The rival
    // must keep at least one damage sink that is NOT the frontmost tile of its column.
    const state = createCombatState(encounter, PIECE_DEFS);
    const board = state.enemy.board;
    const frontmost = new Map<number, string>();
    const damageCells: Array<{ x: number; y: number; id: string }> = [];
    for (const piece of board.pieces) {
      const def = PIECE_DEFS[piece.defId];
      for (const c of getFootprint(def, piece.x, piece.y, piece.rotation)) {
        const prev = frontmost.get(c.x);
        const prevY = prev ? Number(prev.split("|")[1]) : -1;
        if (c.y > prevY) frontmost.set(c.x, `${piece.instanceId}|${c.y}`);
        if (c.cellDef.kind === "damage_sink") damageCells.push({ x: c.x, y: c.y, id: piece.instanceId });
      }
    }
    expect(damageCells.length).toBeGreaterThan(0);
    const shielded = damageCells.filter((d) => frontmost.get(d.x) !== `${d.id}|${d.y}`);
    expect(shielded.length).toBeGreaterThan(0);
  });
});

describe("encounter signature rhythms (12 passive ticks)", () => {
  it("The Metronome: 2-dmg pings, an armored 6-dmg spike every 3 ticks, boosted left rail from turn 5", () => {
    const { results, final } = simulate(METRONOME, 12);
    expect(damageByTick(results, "enemy")).toEqual({
      1: [[1, 2]],
      3: [[1, 2]],
      4: [[3, 6]],
      7: [
        [1, 4],
        [3, 6],
      ],
      9: [[1, 4]],
      10: [[3, 6]],
    });
    // The player's starter lane fires 2 on every even tick.
    expect(damageByTick(results, "player")).toEqual({
      2: [[2, 2]],
      4: [[2, 2]],
      6: [[2, 2]],
      8: [[2, 2]],
      10: [[2, 2]],
    });
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([4]);
    expect(results[3].nextState.lastAnnouncement).toBe("METRONOME OVERCLOCK: Left rail boosted");
    expect(final.enemy.board.pieces.some((p) => p.instanceId === "m-left-doubler")).toBe(true);
    // Passive play loses on tick 10.
    expect(results).toHaveLength(10);
    expect(final.outcome).toBe("defeat");
    expect(final.enemy.hp).toBe(12);
  });

  it("The Bridge: capacitor bursts, switchgate wing alternating cannon/shield, wing boosted on turn 5", () => {
    const { results, final } = simulate(BRIDGE, 12);
    expect(damageByTick(results, "enemy")).toEqual({
      4: [[5, 2]],
      5: [[2, 4]],
      8: [[2, 4]],
      10: [[5, 4]],
      11: [[2, 4]],
    });
    expect(shieldByTick(results, "enemy")).toEqual({ 7: [[3, 4]] });
    // The switchgate alternates S (cannon) / W (shield) on every emitted orb.
    const flips = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "alt_flip" && e.side === "enemy" ? [[i + 1, e.firedDir]] : [])),
    );
    expect(flips).toEqual([
      [3, "S"],
      [6, "W"],
      [9, "S"],
      [12, "W"],
    ]);
    // No cannon yet: the player deals nothing until they build one.
    expect(damageByTick(results, "player")).toEqual({});
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([4]);
    expect(final.outcome).toBe("ongoing");
    expect(final.player.hp).toBe(6);
  });

  it("The Crucible: armored heavy cannon, alternating frost beams on columns 1 and 2", () => {
    const { results, final } = simulate(CRUCIBLE, 12);
    expect(damageByTick(results, "enemy")).toEqual({ 3: [[0, 6]], 6: [[0, 6]], 9: [[0, 6]], 12: [[0, 6]] });
    type SlowHit = Extract<TickEvent, { type: "slow_hit" }>;
    // Column-1 beam freezes the player's frontmost column-1 tile (the booster) on even ticks from 4.
    const c1 = results.flatMap((r, i) =>
      r.events.filter((e): e is SlowHit => e.type === "slow_hit" && e.sourceSide === "enemy").map((h) => [i + 1, h.targetX, h.targetY]),
    );
    expect(c1).toEqual([4, 6, 8, 10, 12].map((t) => [t, 1, 4]));
    // Column-2 beam (online from turn 4) fires on odd ticks from 5; the player's column 2 is empty.
    expect(ticksWith(results, (e) => e.type === "slow_miss" && e.sourceSide === "enemy" && e.column === 2)).toEqual([
      5, 7, 9, 11,
    ]);
    // The column-2 standby rail is boosted: every 2-orb becomes a 4-orb (a 2-turn freeze).
    const c2Boosts = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "transform" && e.side === "enemy" && e.x === 2 ? [[i + 1, e.fromValue, e.toValue]] : [])),
    );
    expect(c2Boosts).toEqual([4, 6, 8, 10, 12].map((t) => [t, 2, 4]));
    // The starter's 3-orb is boosted to 5.
    expect(results[0].events.find((e) => e.type === "transform")).toMatchObject({ side: "player", fromValue: 3, toValue: 5 });
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([3]);
    expect(final.outcome).toBe("defeat");
  });

  it("The Crucible: the boosted column-2 beam freezes a front-row tile for 2 turns", () => {
    const encounter: EncounterDefinition = {
      ...CRUCIBLE,
      playerStarterPieces: [
        ...CRUCIBLE.playerStarterPieces,
        { instanceId: "decoy", defId: "straight_pipe", x: 2, y: 0, rotation: 0 },
      ],
    };
    const { results } = simulate(encounter, 5);
    const hit = results[4].events.find((e) => e.type === "slow_hit" && e.sourceSide === "enemy" && e.targetX === 2);
    expect(hit).toMatchObject({ targetX: 2, targetY: 0, duration: 2, orbValue: 4 });
  });

  it("The Twin Foundry: west switchgate + east splitter, boosted on turn 5; the starter shield catches west hits", () => {
    const { results, final } = simulate(FOUNDRY, 12);
    expect(damageByTick(results, "enemy")).toEqual({
      4: [[1, 4]],
      5: [[5, 2]],
      8: [
        [1, 4],
        [5, 3],
      ],
      11: [[5, 3]],
      12: [[1, 4]],
    });
    expect(shieldByTick(results, "enemy")).toEqual({
      5: [[3, 2]],
      6: [[0, 4]],
      8: [[3, 3]],
      10: [[0, 4]],
      11: [[3, 3]],
    });
    const splits = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "split" ? [[i + 1, e.inputValue, e.primaryValue, e.secondaryValue]] : [])),
    );
    expect(splits).toEqual([
      [5, 4, 2, 2],
      [8, 6, 3, 3],
      [11, 6, 3, 3],
    ]);
    // The player's alternator sends every second orb into the clamp, right on the west cannon's beat.
    expect(shieldByTick(results, "player")).toEqual({ 4: [[2, 2]], 8: [[2, 2]], 12: [[2, 2]] });
    const blocked = results.flatMap((r) => r.events.filter((e): e is DamageEvent => e.type === "damage" && e.targetSide === "player"));
    expect(blocked.filter((d) => d.blocked > 0).map((d) => d.blocked)).toEqual([2, 2, 2]);
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([4]);
    expect(final.outcome).toBe("ongoing");
    expect(final.player.hp).toBe(14);
  });
});
