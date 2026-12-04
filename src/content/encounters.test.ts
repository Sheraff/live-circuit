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
import { movePiece, placePiece, removePiece, rotatePiece } from "../engine/actions";
import { createCombatState, stepTick } from "../engine/simulation";
import type { BoardState, CombatState, EncounterDefinition, Rotation, TickEvent, TickResult } from "../engine/types";
import {
  BRIDGE,
  CAMPAIGN_ENCOUNTERS,
  CRUCIBLE,
  ENCOUNTERS,
  FOUNDRY,
  METRONOME,
  PLAYER_STARTER_PIECES,
  PLAYER_TRAY_DEF_IDS,
  WORKBENCH,
  getEncounter,
} from "./encounters";
import { AUTOMATION_PIECE_IDS, ENEMY_PIECES, MULTI_TILE_PIECE_IDS, PIECE_DEFS, PLAYER_PIECES } from "./pieces";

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
  "boost_cannon",
  "split_guard",
  "core_elbow",
  "cap_elbow",
];

const NEW_ENEMY_PIECES = [
  "enemy_alternator",
  "enemy_splitter",
  "enemy_adder",
  "enemy_spacer",
  "enemy_elbow",
  "enemy_crossover",
  "enemy_boost_cannon",
  "enemy_split_guard",
  "enemy_t_shield",
  "enemy_overclock_arm",
  "enemy_boost_cryo",
  "enemy_core_doubler",
];

/** Player piece → rival piece doing the same job: they must share one name and label. */
const TWINS: Array<[string, string, string, string]> = [
  ["rail_cannon", "enemy_cannon", "Rail Cannon", "DMG"],
  ["aegis_clamp", "enemy_barrier", "Aegis Clamp", "SHD"],
  ["cryo_rail", "enemy_cryo", "Cryo Rail", "SLW"],
  ["pulse_core", "enemy_emitter", "Pulse Core", "PLS"],
  ["heavy_core", "enemy_heavy_emitter", "Heavy Core", "HVY"],
  ["straight_pipe", "enemy_conduit", "Straight Pipe", "PIPE"],
  ["elbow_pipe", "enemy_elbow", "Elbow Pipe", "ELB"],
  ["booster_coil", "enemy_adder", "Booster Coil", "+2"],
  ["capacitor", "enemy_accumulator", "Capacitor", "CAP"],
  ["alternator_gate", "enemy_alternator", "Alternator Gate", "ALT"],
  ["splitter_wedge", "enemy_splitter", "Splitter", "SPL"],
  ["crossover_bridge", "enemy_crossover", "Crossover", "XOV"],
  ["boost_cannon", "enemy_boost_cannon", "Boost Cannon", "B-DMG"],
  ["split_guard", "enemy_split_guard", "Split Guard", "S-GRD"],
  ["t_regulator", "enemy_t_shield", "Shield Switch", "S-SW"],
  ["overclock_arm", "enemy_overclock_arm", "Overclock Arm", "OVR"],
];

const kitOf = (e: EncounterDefinition) => [...e.playerStarterPieces.map((p) => p.defId), ...e.playerTrayDefIds];
const count = (ids: string[], id: string) => ids.filter((d) => d === id).length;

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
      // Multi-tile modules are connected polyominoes.
      for (const c of def.cells.slice(1)) {
        expect(def.cells.some((o) => Math.abs(o.dx - c.dx) + Math.abs(o.dy - c.dy) === 1)).toBe(true);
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

  it("speaks one vocabulary: player and rival twins share the exact same name and label", () => {
    for (const [playerId, rivalId, name, label] of TWINS) {
      expect(PIECE_DEFS[playerId]).toMatchObject({ name, shortLabel: label });
      expect(PIECE_DEFS[rivalId]).toMatchObject({ name, shortLabel: label });
      // Same physical hardware: same cell kinds in the same order.
      expect(PIECE_DEFS[rivalId].cells.map((c) => c.kind)).toEqual(PIECE_DEFS[playerId].cells.map((c) => c.kind));
    }
    expect(PIECE_DEFS.enemy_slow_emitter).toMatchObject({ name: "Feeder Core", shortLabel: "FED" });
    expect(PIECE_DEFS.enemy_spacer).toMatchObject({ name: "Armor Block", shortLabel: "BLK" });
    expect(PIECE_DEFS.boost_elbow.name).toBe("Boost Elbow");
    // Every name maps to a single label (no two vocabularies for the same thing).
    const labelByName = new Map<string, string>();
    for (const def of [...PLAYER_PIECES, ...ENEMY_PIECES]) {
      expect(labelByName.get(def.name) ?? def.shortLabel).toBe(def.shortLabel);
      labelByName.set(def.name, def.shortLabel);
    }
  });

  it("never mentions overheating: multipliers scale without a ceiling", () => {
    for (const def of [...PLAYER_PIECES, ...ENEMY_PIECES]) {
      expect(def.description.toLowerCase()).not.toMatch(/overheat|above 16/);
    }
  });

  it("ships the multi-tile modules with the documented layouts", () => {
    const shape = (id: string) => PIECE_DEFS[id].cells.map((c) => [c.dx, c.dy, c.kind]);
    expect(shape("boost_cannon")).toEqual([
      [0, 0, "adder"],
      [0, -1, "damage_sink"],
    ]);
    expect(shape("split_guard")).toEqual([
      [0, 0, "splitter"],
      [1, 0, "shield_sink"],
    ]);
    expect(PIECE_DEFS.split_guard.cells[0].splitter?.outputs).toEqual(["N", "E"]);
    expect(shape("core_elbow")).toEqual([
      [0, 0, "producer"],
      [1, 0, "conduit"],
    ]);
    expect(shape("cap_elbow")).toEqual([
      [0, 0, "accumulator"],
      [1, 0, "conduit"],
    ]);
    expect(PIECE_DEFS.overclock_arm.cells).toHaveLength(3);
    expect(PIECE_DEFS.t_regulator.cells.map((c) => c.kind)).toEqual(["alternator", "shield_sink"]);
    expect(PIECE_DEFS.boost_elbow.cells.map((c) => c.kind)).toEqual(["adder", "conduit"]);
    expect(PIECE_DEFS.boost_cannon.cost).toBe(3);
    expect(PIECE_DEFS.split_guard.cost).toBe(3);
    expect(PIECE_DEFS.core_elbow.cost).toBe(2);
    expect(PIECE_DEFS.cap_elbow.cost).toBe(3);
    // Rival twins flow South: a Boost Cannon's cannon sits below its booster.
    expect(shape("enemy_boost_cannon")).toEqual([
      [0, 0, "adder"],
      [0, 1, "damage_sink"],
    ]);
    expect(shape("enemy_boost_cryo")).toEqual([
      [0, 0, "adder"],
      [0, 1, "slow_sink"],
    ]);
    expect(shape("enemy_core_doubler")).toEqual([
      [0, 0, "producer"],
      [0, 1, "multiplier"],
    ]);
    for (const id of NEW_PLAYER_PIECES.filter((id) => PIECE_DEFS[id].cells.length > 1)) expect(MULTI_TILE_PIECE_IDS).toContain(id);
  });

  it("gives every encounter a kit of rich multi-tile modules plus nimble pipes", () => {
    expect(PLAYER_TRAY_DEF_IDS).toEqual(METRONOME.playerTrayDefIds);
    expect(PLAYER_STARTER_PIECES).toEqual(METRONOME.playerStarterPieces);
    const kits: Record<string, string[]> = {
      metronome: ["boost_cannon", "overclock_arm", "t_regulator", "core_elbow", "aegis_clamp", "cryo_rail"],
      bridge: ["cap_elbow", "split_guard", "overclock_arm", "boost_elbow", "rail_cannon", "aegis_clamp"],
      crucible: ["split_guard", "boost_elbow", "overclock_arm", "t_regulator", "rail_cannon", "cryo_rail"],
      foundry: [
        "core_elbow",
        "boost_cannon",
        "boost_elbow",
        "t_regulator",
        "split_guard",
        "overclock_arm",
        "cap_elbow",
        "crossover_bridge",
        "rail_cannon",
        "cryo_rail",
      ],
    };
    for (const e of CAMPAIGN_ENCOUNTERS) {
      for (const id of kits[e.id]) expect(e.playerTrayDefIds).toContain(id);
      const multi = e.playerTrayDefIds.filter((id) => PIECE_DEFS[id].cells.length > 1);
      expect(multi.length).toBeGreaterThanOrEqual(3);
      // 2–4 nimble single-tile pipes / crossovers keep live rewiring fluid.
      const nimble = e.playerTrayDefIds.filter((id) => ["elbow_pipe", "straight_pipe", "crossover_bridge"].includes(id));
      expect(nimble.length).toBeGreaterThanOrEqual(2);
      expect(count(e.playerTrayDefIds, "elbow_pipe")).toBe(2);
    }
    expect(count(BRIDGE.playerTrayDefIds, "crossover_bridge")).toBe(2);
    expect(count(CRUCIBLE.playerTrayDefIds, "straight_pipe")).toBe(2);
  });

  it("puts every new player piece in at least one encounter kit, and every new rival piece on a board", () => {
    const playerIds = new Set(ENCOUNTERS.flatMap(kitOf));
    // The standalone Splitter now ships inside the Split Guard module.
    for (const id of NEW_PLAYER_PIECES.filter((id) => id !== "splitter_wedge")) expect(playerIds.has(id)).toBe(true);
    const enemyIds = new Set(
      ENCOUNTERS.flatMap((e) => [
        ...e.enemyInitialPieces.map((p) => p.defId),
        ...e.scriptedEvents.flatMap((s) => (s.action.type === "place_piece" ? [s.action.piece.defId] : [])),
      ]),
    );
    for (const id of [
      "enemy_slow_emitter",
      "enemy_accumulator",
      "enemy_spacer",
      "enemy_boost_cannon",
      "enemy_split_guard",
      "enemy_t_shield",
      "enemy_overclock_arm",
      "enemy_boost_cryo",
      "enemy_core_doubler",
    ]) {
      expect(enemyIds.has(id)).toBe(true);
    }
  });

  it("builds every rival from multi-tile modules (on the board from turn 1, more via scripts)", () => {
    const initialModules = (e: EncounterDefinition) =>
      e.enemyInitialPieces.filter((p) => PIECE_DEFS[p.defId].cells.length > 1).map((p) => p.defId);
    expect(initialModules(METRONOME)).toEqual(["enemy_core_doubler"]);
    expect(initialModules(BRIDGE)).toEqual(["enemy_t_shield"]);
    expect(initialModules(CRUCIBLE)).toEqual(["enemy_overclock_arm", "enemy_boost_cryo"]);
    expect(initialModules(FOUNDRY)).toEqual(["enemy_t_shield", "enemy_split_guard"]);
    const scriptedModules = (e: EncounterDefinition) =>
      e.scriptedEvents.flatMap((s) =>
        s.action.type === "place_piece" && PIECE_DEFS[s.action.piece.defId].cells.length > 1 ? [s.action.piece.defId] : [],
      );
    expect(scriptedModules(METRONOME)).toEqual(["enemy_boost_cannon"]);
    expect(scriptedModules(BRIDGE)).toEqual(["enemy_boost_cannon"]);
  });
});

describe("encounter roster", () => {
  it("ramps difficulty 1 → 4 across four distinct board shapes", () => {
    expect(ENCOUNTERS).toEqual([...CAMPAIGN_ENCOUNTERS, WORKBENCH]);
    expect(CAMPAIGN_ENCOUNTERS.map((e) => e.id)).toEqual(["metronome", "bridge", "crucible", "foundry"]);
    expect(CAMPAIGN_ENCOUNTERS.map((e) => e.difficulty)).toEqual([1, 2, 3, 4]);
    expect(CAMPAIGN_ENCOUNTERS.map((e) => [e.boardWidth, e.boardHeight])).toEqual([
      [5, 5],
      [6, 4],
      [4, 6],
      [6, 5],
    ]);
    expect(CAMPAIGN_ENCOUNTERS.map((e) => [e.playerMaxHp, e.enemyMaxHp, e.playerMaxMana])).toEqual([
      [26, 22, 3],
      [24, 30, 4],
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

describe.each(CAMPAIGN_ENCOUNTERS.map((e) => [e.id, e] as const))("encounter %s integrity", (_id, encounter) => {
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
    // The rival machine is clean: no clashes; the only spill is the Crucible's telegraphed standby core.
    expect(ticksWith(results, (e) => e.type === "orb_clash" && e.side === "enemy")).toEqual([]);
    const spills = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "orb_spill" && e.side === "enemy" ? [[i + 1, e.fromX, e.fromY, e.reason]] : [])),
    );
    expect(spills).toEqual(encounter.id === "crucible" ? [[2, 3, 3, "port_mismatch"]] : []);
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
  it("The Metronome: 2-dmg pings, a Core Doubler 6-dmg spike every 3 ticks, Boost Cannon rail from turn 5", () => {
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
    expect(final.enemy.board.pieces.find((p) => p.instanceId === "m-left-boost")).toMatchObject({ defId: "enemy_boost_cannon", x: 1, y: 1 });
    expect(final.enemy.board.pieces.some((p) => p.instanceId === "m-left-cannon")).toBe(false);
    // Passive play loses on tick 10.
    expect(results).toHaveLength(10);
    expect(final.outcome).toBe("defeat");
    expect(final.enemy.hp).toBe(12);
  });

  it("The Bridge: capacitor bursts, Shield Switch wing alternating cannon/shield, Boost Cannon wing from turn 5", () => {
    const { results, final } = simulate(BRIDGE, 12);
    expect(damageByTick(results, "enemy")).toEqual({
      4: [[5, 2]],
      5: [[2, 4]],
      8: [[2, 4]],
      10: [[5, 4]],
      11: [[2, 4]],
    });
    // The Shield Switch's welded clamp sits at (4,1).
    expect(shieldByTick(results, "enemy")).toEqual({ 6: [[4, 2]], 12: [[4, 2]] });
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

  it("The Crucible: armored Overclock Arm cannon, alternating frost beams on columns 2 and 3", () => {
    const { results, final } = simulate(CRUCIBLE, 12);
    expect(damageByTick(results, "enemy")).toEqual({ 4: [[0, 6]], 7: [[0, 6]], 10: [[0, 6]] });
    // The arm's 2× doubles every heavy 3-orb.
    const armDoubles = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "transform" && e.side === "enemy" && e.x === 1 ? [[i + 1, e.fromValue, e.toValue]] : [])),
    );
    expect(armDoubles).toEqual([2, 5, 8, 11].map((t) => [t, 3, 6]));
    // Column-2 beam fires on even ticks from 4; column-3 Boost Cryo (online from turn 4) on odd ticks from 5.
    // The player's columns 2 and 3 start empty, so both beams miss.
    expect(ticksWith(results, (e) => e.type === "slow_miss" && e.sourceSide === "enemy" && e.column === 2)).toEqual([
      4, 6, 8, 10, 12,
    ]);
    expect(ticksWith(results, (e) => e.type === "slow_miss" && e.sourceSide === "enemy" && e.column === 3)).toEqual([
      5, 7, 9, 11,
    ]);
    // The Boost Cryo turns every 2-orb into a 4-orb (a 2-turn freeze).
    const c3Boosts = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "transform" && e.side === "enemy" && e.x === 3 ? [[i + 1, e.fromValue, e.toValue]] : [])),
    );
    expect(c3Boosts).toEqual([4, 6, 8, 10, 12].map((t) => [t, 2, 4]));
    // The starter's 3-orb is boosted to 5.
    expect(results[0].events.find((e) => e.type === "transform")).toMatchObject({ side: "player", fromValue: 3, toValue: 5 });
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([3]);
    expect(final.outcome).toBe("ongoing");
    expect(simulate(CRUCIBLE, 20).final).toMatchObject({ outcome: "defeat", turn: 14 });
  });

  it("The Crucible: the frost beams freeze front-row tiles (2 turns for the boosted column-3 beam)", () => {
    const encounter: EncounterDefinition = {
      ...CRUCIBLE,
      playerStarterPieces: [
        ...CRUCIBLE.playerStarterPieces,
        { instanceId: "decoy-2", defId: "straight_pipe", x: 2, y: 0, rotation: 0 },
        { instanceId: "decoy-3", defId: "straight_pipe", x: 3, y: 0, rotation: 0 },
      ],
    };
    const { results } = simulate(encounter, 5);
    expect(results[3].events.find((e) => e.type === "slow_hit" && e.sourceSide === "enemy")).toMatchObject({
      targetX: 2,
      targetY: 0,
      duration: 1,
      orbValue: 2,
    });
    expect(results[4].events.find((e) => e.type === "slow_hit" && e.sourceSide === "enemy")).toMatchObject({
      targetX: 3,
      targetY: 0,
      duration: 2,
      orbValue: 4,
    });
  });

  it("The Twin Foundry: Shield Switch west + Split Guard east, heavy-fed from turn 6; the starter shield catches west hits", () => {
    const { results, final } = simulate(FOUNDRY, 12);
    expect(damageByTick(results, "enemy")).toEqual({
      4: [
        [1, 4],
        [5, 2],
      ],
      7: [[5, 2]],
      8: [[1, 4]],
      9: [[5, 3]],
      12: [
        [1, 4],
        [5, 3],
      ],
    });
    expect(shieldByTick(results, "enemy")).toEqual({
      4: [[4, 2]],
      6: [[0, 4]],
      7: [[4, 2]],
      9: [[4, 3]],
      10: [[0, 4]],
      12: [[4, 3]],
    });
    const splits = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "split" ? [[i + 1, e.inputValue, e.primaryValue, e.secondaryValue]] : [])),
    );
    expect(splits).toEqual([
      [4, 4, 2, 2],
      [7, 4, 2, 2],
      [9, 6, 3, 3],
      [12, 6, 3, 3],
    ]);
    // The player's alternator sends every second orb into the clamp, right on the west cannon's beat.
    expect(shieldByTick(results, "player")).toEqual({ 4: [[2, 2]], 8: [[2, 2]], 12: [[2, 2]] });
    const blocked = results.flatMap((r) => r.events.filter((e): e is DamageEvent => e.type === "damage" && e.targetSide === "player"));
    expect(blocked.filter((d) => d.blocked > 0).map((d) => d.blocked)).toEqual([2, 2, 2]);
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([5]);
    expect(final.outcome).toBe("ongoing");
    expect(final.player.hp).toBe(12);
    // Passive play still loses: the boss grinds the player down by tick 21.
    expect(simulate(FOUNDRY, 30).final).toMatchObject({ outcome: "defeat", turn: 22 });
  });
});

// ---------------------------------------------------------------------------
// Winning lines: every encounter is beaten by several distinct strategies, each by a slim
// margin, while near-miss variants of them lose. Guards the balance against regressions.
// ---------------------------------------------------------------------------

type LineAction =
  | ["place", defId: string, x: number, y: number, rotation: Rotation, alias?: string]
  | ["rot", id: string, steps: 1 | 3]
  | ["move", id: string, x: number, y: number, rotation: Rotation]
  | ["rm", id: string];
type Line = Record<number, LineAction[]>;

function playLine(encounter: EncounterDefinition, line: Line, maxTicks = 40): CombatState {
  let state = createCombatState(encounter, PIECE_DEFS);
  const alias: Record<string, string> = {};
  const id = (name: string) => alias[name] ?? name;
  for (let turn = 1; turn <= maxTicks && state.outcome === "ongoing"; turn++) {
    for (const a of line[turn] ?? []) {
      let res;
      if (a[0] === "place") {
        const item = state.tray.find((t) => t.defId === a[1]);
        if (!item) throw new Error(`turn ${turn}: no ${a[1]} in the tray`);
        const instanceId = `player-${state.nextInstanceId}`;
        res = placePiece(state, PIECE_DEFS, item.trayId, a[2], a[3], a[4]);
        if (a[5]) alias[a[5]] = instanceId;
      } else if (a[0] === "rot") res = rotatePiece(state, PIECE_DEFS, id(a[1]), a[2]);
      else if (a[0] === "move") res = movePiece(state, PIECE_DEFS, id(a[1]), a[2], a[3], a[4]);
      else res = removePiece(state, PIECE_DEFS, id(a[1]));
      if (!res.ok) throw new Error(`turn ${turn} ${JSON.stringify(a)}: ${res.reason}`);
      state = res.state;
    }
    state = stepTick(state, PIECE_DEFS, encounter).nextState;
  }
  return state;
}

const result = (s: CombatState) => ({ outcome: s.outcome, tick: s.turn - 1, playerHp: s.player.hp, enemyHp: s.enemy.hp });

describe("winning lines", () => {
  const METRONOME_BOOST: LineAction[] = [
    ["rm", "starter-pipe"],
    ["rm", "starter-cannon"],
    ["place", "boost_cannon", 2, 3, 0],
  ];

  it("The Metronome: out-race it (Boost Cannon + Corner Core into the reclaimed cannon)", () => {
    const end = playLine(METRONOME, {
      1: METRONOME_BOOST,
      2: [["place", "core_elbow", 3, 4, 0]],
      3: [["place", "rail_cannon", 4, 3, 0]],
    });
    expect(result(end)).toEqual({ outcome: "victory", tick: 9, playerHp: 2, enemyHp: 0 });
  });

  it("The Metronome: keep time (Boost Cannon + a cryo beat that blanks the boosted left rail)", () => {
    const line = (coreTurn: number): Line => ({
      1: METRONOME_BOOST,
      [coreTurn]: [["place", "core_elbow", 0, 4, 0]],
      [coreTurn + 1]: [["place", "cryo_rail", 1, 3, 0]],
    });
    expect(result(playLine(METRONOME, line(3)))).toEqual({ outcome: "victory", tick: 12, playerHp: 4, enemyHp: 0 });
    // One turn early and the cryo freezes the cannon on the wrong beat.
    expect(playLine(METRONOME, line(2)).outcome).toBe("defeat");
  });

  it("The Metronome: a single module is not enough", () => {
    expect(playLine(METRONOME, { 1: METRONOME_BOOST }).outcome).toBe("defeat");
    expect(playLine(METRONOME, { 1: [["place", "core_elbow", 3, 4, 0]], 2: [["place", "aegis_clamp", 4, 3, 0]] }).outcome).toBe(
      "defeat",
    );
  });

  it("The Bridge: Boost Elbow lane + Overclock Arm shield, in either build order", () => {
    const boostLane: LineAction[] = [
      ["rot", "starter-core-west", 3],
      ["place", "boost_elbow", 0, 2, 0],
    ];
    expect(
      result(
        playLine(BRIDGE, {
          1: boostLane,
          2: [["place", "rail_cannon", 1, 1, 0]],
          3: [["place", "overclock_arm", 4, 3, 3]],
          4: [["place", "aegis_clamp", 5, 2, 1]],
        }),
      ),
    ).toEqual({ outcome: "victory", tick: 17, playerHp: 6, enemyHp: 0 });
    // Swap roles: the doubled east lane fires the cannon, the boosted west lane shields.
    expect(
      result(
        playLine(BRIDGE, {
          1: [["place", "overclock_arm", 4, 3, 3]],
          2: [
            ["place", "rail_cannon", 5, 2, 1],
            ["rot", "starter-core-west", 3],
          ],
          3: [["place", "boost_elbow", 0, 2, 0]],
          4: [["place", "aegis_clamp", 1, 1, 0]],
        }),
      ),
    ).toEqual({ outcome: "victory", tick: 19, playerHp: 6, enemyHp: 0 });
  });

  it("The Bridge: mega combo — a 2×2 valve loop doubles two orbs to 16 and fires both", () => {
    const end = playLine(BRIDGE, {
      1: [
        ["move", "starter-core-west", 0, 2, 1],
        ["place", "overclock_arm", 1, 2, 0],
      ],
      2: [
        ["place", "elbow_pipe", 2, 3, 2, "C"],
        ["place", "elbow_pipe", 1, 3, 3, "D"],
      ],
      3: [["place", "rail_cannon", 3, 3, 1]],
      5: [
        ["rot", "starter-core-east", 1],
        ["place", "aegis_clamp", 5, 2, 0],
      ],
      // Two orbs are circling: cut the feed before the third one clashes.
      6: [["rot", "starter-core-west", 3]],
      // Open the valve for the first 16, close it, then open it for the second.
      14: [
        ["rot", "C", 3],
        ["rot", "C", 3],
      ],
      15: [
        ["rot", "C", 1],
        ["rot", "C", 1],
      ],
      16: [
        ["rot", "C", 3],
        ["rot", "C", 3],
      ],
    });
    expect(result(end)).toEqual({ outcome: "victory", tick: 16, playerHp: 2, enemyHp: 0 });
  });

  it("The Bridge: a lone doubled lane plus a shield falls short", () => {
    const end = playLine(BRIDGE, {
      1: [["place", "overclock_arm", 4, 3, 3]],
      2: [
        ["place", "rail_cannon", 5, 2, 1],
        ["rot", "starter-core-west", 3],
      ],
      3: [["place", "aegis_clamp", 0, 2, 0]],
    });
    expect(end.outcome).toBe("defeat");
  });

  it("The Crucible: Overclock Arm doubler, but only behind a decoy", () => {
    const arm: Line = { 1: [["place", "overclock_arm", 1, 3, 3]], 2: [["place", "rail_cannon", 2, 2, 1]] };
    expect(playLine(CRUCIBLE, arm).outcome).toBe("defeat");
    const withDecoy: Line = { ...arm, 2: [...arm[2], ["place", "straight_pipe", 2, 0, 0]] };
    expect(result(playLine(CRUCIBLE, withDecoy))).toEqual({ outcome: "victory", tick: 10, playerHp: 6, enemyHp: 0 });
  });

  it("The Crucible: mega combo — a valve loop fed by the boosted heavy core fires two 20-orbs", () => {
    const end = playLine(CRUCIBLE, {
      1: [["place", "overclock_arm", 1, 3, 3]],
      2: [
        ["place", "elbow_pipe", 2, 2, 1, "C"],
        ["place", "elbow_pipe", 2, 3, 2, "D"],
      ],
      3: [
        ["place", "rail_cannon", 3, 2, 1],
        ["place", "straight_pipe", 3, 0, 0],
      ],
      4: [["place", "straight_pipe", 2, 0, 0]],
      9: [["rot", "C", 3]],
      10: [["rot", "C", 1]],
      12: [["rot", "C", 3]],
    });
    expect(result(end)).toEqual({ outcome: "victory", tick: 12, playerHp: 6, enemyHp: 0 });
  });

  it("The Crucible: the un-doubled Boost Elbow lane scrapes a 0-HP tie-win on tick 13", () => {
    const end = playLine(CRUCIBLE, {
      1: [["place", "boost_elbow", 1, 3, 0]],
      2: [
        ["place", "rail_cannon", 2, 2, 0],
        ["place", "straight_pipe", 2, 0, 0],
      ],
    });
    expect(result(end)).toEqual({ outcome: "victory", tick: 13, playerHp: 0, enemyHp: 0 });
  });

  it("The Twin Foundry: twin engines win cleanly off-beat (6 HP left) vs scraping a 0-HP tie-win on-beat", () => {
    const engineA: LineAction[] = [["place", "overclock_arm", 1, 2, 3]];
    const offBeat = playLine(FOUNDRY, {
      1: [
        ["rm", "starter-gate"],
        ["place", "core_elbow", 0, 3, 0],
        ["move", "starter-core", 3, 4, 0],
      ],
      2: engineA,
      3: [["place", "boost_cannon", 2, 1, 1]],
      4: [
        ["place", "boost_elbow", 3, 3, 0],
        ["place", "rail_cannon", 4, 2, 0],
      ],
    });
    expect(result(offBeat)).toEqual({ outcome: "victory", tick: 13, playerHp: 6, enemyHp: 0 });
    // The same modules on the even beat crash into the rival's shields and only scrape a 0-HP tie-win on tick 16.
    const onBeat = playLine(FOUNDRY, {
      1: [
        ["rm", "starter-gate"],
        ["move", "starter-core", 1, 3, 0],
        ...engineA,
      ],
      2: [["place", "boost_cannon", 2, 1, 1]],
      3: [
        ["place", "core_elbow", 3, 4, 0],
        ["place", "boost_elbow", 4, 3, 0],
      ],
      4: [["place", "rail_cannon", 5, 2, 0]],
    });
    expect(result(onBeat)).toEqual({ outcome: "victory", tick: 16, playerHp: 0, enemyHp: 0 });
  });

  it("The Twin Foundry: mega combo — a 32-orb valve shot through a Boost Cannon, covered by a Split Guard", () => {
    const end = playLine(FOUNDRY, {
      1: [
        ["place", "core_elbow", 3, 3, 0, "feed"],
        ["place", "crossover_bridge", 4, 2, 0],
      ],
      2: [["place", "overclock_arm", 4, 1, 3]],
      3: [
        ["place", "elbow_pipe", 5, 0, 1, "C"],
        ["place", "elbow_pipe", 5, 1, 2, "D"],
      ],
      4: [["place", "boost_cannon", 5, 2, 2]],
      // Two orbs are looping: pull the feed (it returns to the tray) and rebuild it as a guard.
      8: [
        ["rm", "feed"],
        ["place", "core_elbow", 2, 4, 0],
      ],
      9: [["place", "split_guard", 3, 3, 0]],
      // 16 + 2 lands on a shield-free tick; the 32 + 2 finisher follows a lap later.
      19: [["rot", "D", 3]],
      20: [["rot", "D", 1]],
      21: [["rot", "D", 3]],
    });
    expect(result(end)).toEqual({ outcome: "victory", tick: 22, playerHp: 3, enemyHp: 0 });
  });
});

describe("Workbench sandbox", () => {
  it("is the 5th encounter: an open 7×6 sandbox with deep pools and 10 mana", () => {
    expect(ENCOUNTERS[4]).toBe(WORKBENCH);
    expect(getEncounter("workbench")).toBe(WORKBENCH);
    expect(WORKBENCH).toMatchObject({
      id: "workbench",
      name: "Workbench",
      isSandbox: true,
      difficulty: 0,
      boardWidth: 7,
      boardHeight: 6,
      playerMaxHp: 120,
      enemyMaxHp: 200,
      playerMaxMana: 10,
    });
    expect(WORKBENCH.playerBlockedCells ?? []).toEqual([]);
    expect(WORKBENCH.enemyBlockedCells ?? []).toEqual([]);
    expect(WORKBENCH.scriptedEvents).toEqual([]);
    expect(CAMPAIGN_ENCOUNTERS.some((e) => e.isSandbox)).toBe(false);
  });

  it("starts with a single primed Pulse Core at (3,5) and builds valid boards", () => {
    expect(WORKBENCH.playerStarterPieces).toEqual([
      { instanceId: "starter-core", defId: "pulse_core", x: 3, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    ]);
    const state = createCombatState(WORKBENCH, PIECE_DEFS);
    expect(state.player.board).toMatchObject({ width: 7, height: 6 });
    expect(state.enemy.board).toMatchObject({ width: 7, height: 6 });
    expect(state.player).toMatchObject({ hp: 120, mana: 10, maxMana: 10, bonusManaNextTurn: 0 });
    expect(state.enemy.hp).toBe(200);
    expect(state.tray).toHaveLength(WORKBENCH.playerTrayDefIds.length);
    expect(state.player.board.pieces[0].cellStates[0].orb).toMatchObject({ value: 2 });
    for (const p of WORKBENCH.enemyInitialPieces) expect(PIECE_DEFS[p.defId].owner).toBe("enemy");
    for (const id of WORKBENCH.playerTrayDefIds) expect(PIECE_DEFS[id]?.owner).not.toBe("enemy");
  });

  it("showcases every automation primitive plus the classic kit in its tray", () => {
    const tray = WORKBENCH.playerTrayDefIds;
    for (const id of AUTOMATION_PIECE_IDS) expect(tray).toContain(id);
    expect(count(tray, "momentum_straight")).toBe(3);
    expect(count(tray, "momentum_elbow")).toBe(3);
    expect(count(tray, "combiner")).toBe(2);
    expect(count(tray, "elbow_pipe")).toBe(3);
    expect(count(tray, "straight_pipe")).toBe(2);
    expect(count(tray, "rail_cannon")).toBe(2);
    expect(count(tray, "aegis_clamp")).toBe(2);
    for (const id of [
      "overclock_arm",
      "split_guard",
      "t_regulator",
      "boost_cannon",
      "boost_elbow",
      "crossover_bridge",
      "cryo_rail",
      "capacitor",
      "pulse_core",
    ]) {
      expect(tray).toContain(id);
    }
  });

  it("ships the automation pieces with their documented shapes, costs and labels", () => {
    const spec: Record<string, [string, string, number, string[]]> = {
      armor_block: ["Armor Block", "BLK", 1, ["spacer"]],
      combiner: ["Combiner", "CMB", 2, ["combiner"]],
      mana_sink: ["Dynamo", "MNA", 2, ["mana_sink"]],
      sync_gate: ["Sync Gate", "SNC", 2, ["sync_gate", "sync_gate"]],
      resonator: ["Resonator", "RES", 4, ["resonator", "conduit", "conduit"]],
      retaliation_core: ["Retaliation Core", "RET", 3, ["reactive_producer"]],
      overflow_core: ["Overflow Core", "OVF", 3, ["reactive_producer"]],
      skim_pipe: ["Skim Pipe", "SKM", 2, ["skimmer"]],
      portal_in: ["Portal In", "P-IN", 1, ["portal_in"]],
      portal_out: ["Portal Out", "P-OUT", 1, ["portal_out"]],
      rotary_core: ["Rotary Core", "ROT", 3, ["rotary_producer"]],
      momentum_straight: ["Momentum Rail", "MOM", 1, ["momentum"]],
      momentum_elbow: ["Momentum Bend", "MBN", 1, ["momentum"]],
    };
    for (const [id, [name, shortLabel, cost, kinds]] of Object.entries(spec)) {
      expect(PIECE_DEFS[id]).toMatchObject({ name, shortLabel, cost });
      expect(PIECE_DEFS[id].cells.map((c) => c.kind)).toEqual(kinds);
    }
    expect(PIECE_DEFS.armor_block.owner).toBe("both");
    expect(PIECE_DEFS.resonator.cells.map((c) => [c.dx, c.dy])).toEqual([
      [0, 0],
      [-1, 0],
      [1, 0],
    ]);
    expect(PIECE_DEFS.resonator.cells[0].resonator?.wingCellIndices).toEqual([1, 2]);
    expect(PIECE_DEFS.sync_gate.cells.map((c) => [c.dx, c.dy])).toEqual([
      [0, 0],
      [1, 0],
    ]);
    expect(PIECE_DEFS.retaliation_core.cells[0].reactiveProducer?.trigger).toBe("damage_taken");
    expect(PIECE_DEFS.overflow_core.cells[0].reactiveProducer?.trigger).toBe("shield_wasted");
    expect(PIECE_DEFS.rotary_core.cells[0]).toMatchObject({ producer: { cadence: 2, value: 2 }, alternator: { outputs: ["N", "E"] } });
    expect(MULTI_TILE_PIECE_IDS).toEqual(expect.arrayContaining(["sync_gate", "resonator"]));
  });

  it("runs a 12-tick dry run: sparring pings on even ticks, shields on even ticks, clean rival machine", () => {
    const { results, final } = simulate(WORKBENCH, 12);
    expect(results).toHaveLength(12);
    expect(final.outcome).toBe("ongoing");
    for (const r of results) expect(r.events.some((e) => e.type === "orb_move" || e.type === "orb_spill")).toBe(true);
    const evenTicks = [2, 4, 6, 8, 10, 12];
    expect(damageByTick(results, "enemy")).toEqual(Object.fromEntries(evenTicks.map((t) => [t, [[1, 2]]])));
    expect(shieldByTick(results, "enemy")).toEqual(Object.fromEntries(evenTicks.map((t) => [t, [[5, 2]]])));
    // Infinite HP: the 12 sparring damage is still reported, but the HP pools never drop.
    expect(results.reduce((sum, r) => sum + r.delta.playerHpDelta, 0)).toBe(-12);
    expect(final.player.hp).toBe(120);
    expect(final.enemy.hp).toBe(200);
    // The lone starter core fires into open floor: its orbs spill, the rival's never do.
    expect(ticksWith(results, (e) => e.type === "orb_clash")).toEqual([]);
    expect(ticksWith(results, (e) => e.type === "orb_spill" && e.side === "enemy")).toEqual([]);
    expect(ticksWith(results, (e) => e.type === "orb_spill" && e.side === "player")).toEqual([1, 3, 5, 7, 9, 11]);
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([]);
    // Mana refreshes to the full 10 every turn.
    for (const r of results) expect(r.nextState.player.mana).toBe(10);
  });

  it("gives both fighters infinite HP (sandbox only) so the Workbench never ends", () => {
    expect(WORKBENCH.infiniteHp).toBe(true);
    const state = createCombatState(WORKBENCH, PIECE_DEFS);
    expect(state.player.infiniteHp).toBe(true);
    expect(state.enemy.infiniteHp).toBe(true);
    expect(state.player.hp).toBe(state.player.maxHp);
    expect(state.enemy.hp).toBe(state.enemy.maxHp);
    for (const enc of CAMPAIGN_ENCOUNTERS) {
      expect(enc.infiniteHp).toBeUndefined();
      const s = createCombatState(enc, PIECE_DEFS);
      expect("infiniteHp" in s.player).toBe(false);
      expect("infiniteHp" in s.enemy).toBe(false);
    }
    // 2 dmg every even tick would drain 120 HP by tick 120 — 150 ticks later we are still playing.
    const { results, final } = simulate(WORKBENCH, 150);
    expect(results.every((r) => r.nextState.outcome === "ongoing")).toBe(true);
    expect(final.player.hp).toBe(120);
    expect(results.reduce((sum, r) => sum + r.delta.playerHpDelta, 0)).toBe(-150);
  });

  it("feeds a Retaliation Core from the sparring cannon: 2 HP lost → a 2-orb into a rail cannon", () => {
    let state = createCombatState(WORKBENCH, PIECE_DEFS);
    const place = (defId: string, x: number, y: number, rotation: Rotation = 0) => {
      const item = state.tray.find((t) => t.defId === defId)!;
      const res = placePiece(state, PIECE_DEFS, item.trayId, x, y, rotation);
      if (!res.ok) throw new Error(res.reason);
      state = res.state;
    };
    place("retaliation_core", 0, 5);
    place("rail_cannon", 0, 4);
    const results: TickResult[] = [];
    for (let i = 0; i < 4; i++) {
      const r = stepTick(state, PIECE_DEFS, WORKBENCH);
      results.push(r);
      state = r.nextState;
    }
    // Tick 2: hit for 2 → retaliation orb produced; tick 3: it lands for 2 on the rival.
    const produced = results.map((r) => r.events.filter((e) => e.type === "produce" && e.side === "player" && e.x === 0));
    expect(produced[1]).toEqual([expect.objectContaining({ value: 2, source: "retaliation" })]);
    expect(damageByTick(results, "player")).toEqual({ 3: [[0, 2]] });
  });
});
