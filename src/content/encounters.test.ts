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
import {
  AUTOMATION_MODULE_IDS,
  AUTOMATION_PIECE_IDS,
  ENEMY_PIECES,
  MULTI_TILE_PIECE_IDS,
  PIECE_DEFS,
  PLAYER_PIECES,
} from "./pieces";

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
  "enemy_rail_spur",
  "enemy_resonator",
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
  ["momentum_bar", "enemy_rail_spur", "Rail Spur", "SPUR"],
  ["resonator", "enemy_resonator", "Resonator", "RES"],
  ["momentum_straight", "enemy_momentum_straight", "Momentum Rail", "MOM"],
  ["momentum_elbow", "enemy_momentum_elbow", "Momentum Bend", "MBN"],
  ["skim_pipe", "enemy_skim_pipe", "Skim Pipe", "SKM"],
  ["combiner", "enemy_combiner", "Combiner", "CMB"],
  ["capacitor", "enemy_capacitor", "Capacitor", "CAP"],
  ["flywheel_base", "enemy_flywheel_base", "Flywheel Base", "FWB"],
  ["rotary_core", "enemy_rotary_core", "Rotary Core", "ROT"],
  ["shuttle_doubler", "enemy_shuttle_doubler", "Shuttle 2×", "2×⇄"],
  ["echo_frame", "enemy_echo_frame", "Echo Frame", "FRM"],
  ["pingpong_shuttle", "enemy_pingpong_shuttle", "Ping-Pong Shuttle", "PP-2×"],
  ["sync_gate", "enemy_sync_gate", "Sync Gate", "SNC"],
  ["portal_in", "enemy_portal_in", "Portal In", "P-IN"],
  ["portal_out", "enemy_portal_out", "Portal Out", "P-OUT"],
  ["retaliation_core", "enemy_retaliation_core", "Retaliation Core", "RET"],
  ["overflow_core", "enemy_overflow_core", "Overflow Core", "OVF"],
  ["fuse_cannon", "enemy_fuse_cannon", "Fuse Cannon", "F-DMG"],
  ["tuning_fork", "enemy_tuning_fork", "Tuning Fork", "FORK"],
  ["siphon", "enemy_siphon", "Siphon", "SPH"],
  ["reflector", "enemy_reflector", "Reflector", "RFL"],
  ["hijack_cannon", "enemy_hijack_cannon", "Hijack Cannon", "H-SPH"],
  ["lightning_rod", "enemy_lightning_rod", "Lightning Rod", "L-ROD"],
];

/** Arc 2 hardware: shipped in the kit (and the Workbench) ahead of the Arc 2 campaign that fields it. */
const ARC2_PLAYER_MODULES = ["flywheel_base"];
const ARC2_RIVAL_TWINS = [
  "enemy_momentum_straight",
  "enemy_momentum_elbow",
  "enemy_skim_pipe",
  "enemy_combiner",
  "enemy_capacitor",
  "enemy_flywheel_base",
  "enemy_rotary_core",
  "enemy_shuttle_doubler",
  "enemy_echo_frame",
  "enemy_pingpong_shuttle",
];
/** Arc 3 rival twins: shipped in Phase 0 ahead of the Arc 3 ("Clockwork") campaign levels that field them. */
const ARC3_RIVAL_TWINS = [
  "enemy_sync_gate",
  "enemy_portal_in",
  "enemy_portal_out",
  "enemy_retaliation_core",
  "enemy_overflow_core",
  "enemy_fuse_cannon",
  "enemy_tuning_fork",
];
/** Arc 4 rival twins: shipped in Phase 0 ahead of the Arc 4 ("Interference") campaign levels that field them. */
const ARC4_RIVAL_TWINS = ["enemy_hijack_cannon", "enemy_lightning_rod"];

const kitOf = (e: EncounterDefinition) => [...e.playerStarterPieces.map((p) => p.defId), ...e.playerTrayDefIds];
const count = (ids: string[], id: string) => ids.filter((d) => d === id).length;

/** Every rival defId an encounter ever puts on the board (initial layout + scripted placements). */
const rivalIdsOf = (e: EncounterDefinition) => [
  ...e.enemyInitialPieces.map((p) => p.defId),
  ...e.scriptedEvents.flatMap((s) => (s.action.type === "place_piece" ? [s.action.piece.defId] : [])),
];

describe("piece kit", () => {
  it("defines unique ids with consistent ownership and footprints", () => {
    const all = [...PLAYER_PIECES, ...ENEMY_PIECES];
    expect(new Set(all.map((d) => d.id)).size).toBe(all.length);
    for (const def of PLAYER_PIECES) expect(def.owner).not.toBe("enemy");
    for (const def of ENEMY_PIECES) expect(def.owner).toBe("enemy");
    for (const id of [...NEW_PLAYER_PIECES, ...NEW_ENEMY_PIECES, ...AUTOMATION_MODULE_IDS]) expect(PIECE_DEFS[id]).toBeDefined();
    for (const def of all) {
      expect(def.cells[0]).toMatchObject({ dx: 0, dy: 0 });
      const keys = def.cells.map((c) => `${c.dx},${c.dy}`);
      expect(new Set(keys).size).toBe(keys.length);
      for (const c of def.cells) {
        if (c.kind === "producer") expect(c.producer).toBeDefined();
        if (c.kind === "accumulator") expect(c.accumulator).toBeDefined();
        if (c.kind === "adder") expect(c.adder?.delta).toBe(2);
        if (c.kind === "reactive_producer") expect(c.reactiveProducer).toBeDefined();
      }
      // Multi-tile modules are connected polyominoes (wrapping brackets bridge a 1-tile open socket).
      const isWrapper = def.cells.some((x) => x.kind === "wrapper_in");
      for (const c of def.cells.slice(1)) {
        const maxDist = isWrapper ? 2 : 1;
        expect(def.cells.some((o) => o !== c && Math.abs(o.dx - c.dx) + Math.abs(o.dy - c.dy) <= maxDist)).toBe(true);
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

  it("welds every module cell onto its neighbour: each internal output feeds a matching input", () => {
    for (const id of [
      ...AUTOMATION_MODULE_IDS,
      "pingpong_shuttle",
      "enemy_pingpong_shuttle",
      "fuse_cannon",
      "enemy_fuse_cannon",
      "tuning_fork",
      "enemy_tuning_fork",
      "hijack_cannon",
      "enemy_hijack_cannon",
      "lightning_rod",
      "enemy_lightning_rod",
      "enemy_rail_spur",
      "enemy_resonator",
    ]) {
      const def = PIECE_DEFS[id];
      const at = (dx: number, dy: number) => def.cells.find((c) => c.dx === dx && c.dy === dy);
      for (const c of def.cells) {
        for (const d of DIRECTIONS.filter((dir) => c.ports[dir] === "output")) {
          const step = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[d];
          const next = at(c.dx + step[0], c.dy + step[1]);
          if (!next) continue; // leaves the module: the module's external output
          const back = { N: "S", E: "W", S: "N", W: "E" }[d] as keyof typeof next.ports;
          expect(next.ports[back], `${id}: (${c.dx},${c.dy}) → ${d}`).toBe("input");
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
    expect(shape("enemy_rail_spur")).toEqual([
      [0, 0, "momentum"],
      [0, 1, "momentum"],
    ]);
    expect(shape("enemy_resonator")).toEqual([
      [0, 0, "resonator"],
      [1, 0, "conduit"],
      [-1, 0, "conduit"],
    ]);
    expect(PIECE_DEFS.enemy_resonator.cells[0].ports.S).toBe("output");
    expect(shape("fuse_cannon")).toEqual([
      [0, 0, "accumulator"],
      [0, -1, "damage_sink"],
    ]);
    expect(PIECE_DEFS.fuse_cannon).toMatchObject({ name: "Fuse Cannon", shortLabel: "F-DMG", cost: 3, owner: "player" });
    expect(shape("enemy_fuse_cannon")).toEqual([
      [0, 0, "accumulator"],
      [0, 1, "damage_sink"],
    ]);
    expect(shape("tuning_fork")).toEqual([
      [0, 0, "resonator"],
      [-1, 0, "conduit"],
      [1, 0, "conduit"],
      [-1, 1, "sync_gate"],
      [1, 1, "sync_gate"],
    ]);
    expect(PIECE_DEFS.tuning_fork).toMatchObject({ name: "Tuning Fork", shortLabel: "FORK", cost: 5, owner: "player" });
    expect(PIECE_DEFS.tuning_fork.cells[0].resonator?.wingCellIndices).toEqual([1, 2]);
    expect(shape("enemy_tuning_fork")).toEqual([
      [0, 0, "resonator"],
      [1, 0, "conduit"],
      [-1, 0, "conduit"],
      [1, -1, "sync_gate"],
      [-1, -1, "sync_gate"],
    ]);
    expect(PIECE_DEFS.enemy_tuning_fork.cells[0].resonator?.wingCellIndices).toEqual([1, 2]);
    expect(shape("hijack_cannon")).toEqual([
      [0, 0, "siphon_sink"],
      [1, 0, "damage_sink"],
    ]);
    expect(PIECE_DEFS.hijack_cannon).toMatchObject({ name: "Hijack Cannon", shortLabel: "H-SPH", cost: 4, owner: "player" });
    expect(PIECE_DEFS.hijack_cannon.cells[0].ports).toEqual(PIECE_DEFS.siphon.cells[0].ports);
    expect(shape("enemy_hijack_cannon")).toEqual([
      [0, 0, "siphon_sink"],
      [-1, 0, "damage_sink"],
    ]);
    expect(shape("lightning_rod")).toEqual([
      [0, 0, "slow_sink"],
      [0, 1, "reactive_producer"],
    ]);
    expect(PIECE_DEFS.lightning_rod).toMatchObject({ name: "Lightning Rod", shortLabel: "L-ROD", cost: 4, owner: "player" });
    expect(PIECE_DEFS.lightning_rod.cells[0].slowSink).toEqual(PIECE_DEFS.cryo_rail.cells[0].slowSink);
    expect(PIECE_DEFS.lightning_rod.cells[1].reactiveProducer).toEqual({ trigger: "damage_taken" });
    expect(shape("enemy_lightning_rod")).toEqual([
      [0, 0, "slow_sink"],
      [0, -1, "reactive_producer"],
    ]);
    for (const id of NEW_PLAYER_PIECES.filter((id) => PIECE_DEFS[id].cells.length > 1)) expect(MULTI_TILE_PIECE_IDS).toContain(id);
  });

  it("ships the six welded automation modules with their documented shapes, costs and labels", () => {
    const spec: Record<string, [string, string, number, Array<[number, number, string]>]> = {
      momentum_bar: ["Rail Spur", "SPUR", 2, [[0, 0, "momentum"], [0, -1, "momentum"]]],
      skim_dynamo: ["Tap Dynamo", "T-DYN", 3, [[0, 0, "skimmer"], [1, 0, "mana_sink"]]],
      forge_junction: ["Forge Junction", "FORGE", 3, [[0, 0, "combiner"], [0, -1, "adder"]]],
      retaliation_elbow: ["Counter Arm", "C-ARM", 3, [[0, 0, "reactive_producer"], [1, 0, "momentum"]]],
      overflow_cannon: ["Aegis Converter", "A-CNV", 4, [[0, 0, "reactive_producer"], [0, -1, "damage_sink"]]],
      flywheel_base: ["Flywheel Base", "FWB", 3, [[0, 0, "combiner"], [1, 0, "splitter"]]],
    };
    expect(Object.keys(spec)).toEqual([...AUTOMATION_MODULE_IDS]);
    for (const [id, [name, shortLabel, cost, cells]] of Object.entries(spec)) {
      expect(PIECE_DEFS[id]).toMatchObject({ name, shortLabel, cost, owner: "player" });
      expect(PIECE_DEFS[id].cells.map((c) => [c.dx, c.dy, c.kind])).toEqual(cells);
      expect(MULTI_TILE_PIECE_IDS).toContain(id);
      // Built strictly from existing automation primitives — no new tile kinds.
      expect(PLAYER_PIECES.map((d) => d.id)).toContain(id);
    }
    expect(PIECE_DEFS.skim_dynamo.cells[0].skimmer).toEqual({ primaryDir: "N", skimDir: "E", skimAmount: 1 });
    expect(PIECE_DEFS.skim_dynamo.cells[1]).toMatchObject({ ports: { W: "input" }, manaSink: { manaGain: 1 } });
    expect(PIECE_DEFS.forge_junction.cells[0].ports).toMatchObject({ S: "input", E: "input", N: "output" });
    expect(PIECE_DEFS.retaliation_elbow.cells[0].reactiveProducer?.trigger).toBe("damage_taken");
    expect(PIECE_DEFS.retaliation_elbow.cells[1].ports).toMatchObject({ W: "input", N: "output" });
    expect(PIECE_DEFS.overflow_cannon.cells[0].reactiveProducer?.trigger).toBe("shield_wasted");
    expect(PIECE_DEFS.flywheel_base.cells[0].ports).toMatchObject({ S: "input", E: "input", N: "output", W: "closed" });
    expect(PIECE_DEFS.flywheel_base.cells[1]).toMatchObject({
      ports: { N: "input", W: "output", E: "output", S: "closed" },
      splitter: { outputs: ["W", "E"] },
    });
    // The canonical automation primitives stay untouched (the Workbench placement test relies on them).
    expect(AUTOMATION_PIECE_IDS).toHaveLength(13);
    for (const id of AUTOMATION_MODULE_IDS) expect(AUTOMATION_PIECE_IDS).not.toContain(id);
  });

  it("Rail Spur adds +1 then +2 and hands its streak on; Tap Dynamo banks 1 mana per orb ≥ 2", () => {
    const enc: EncounterDefinition = {
      ...WORKBENCH,
      infiniteHp: false,
      playerStarterPieces: [
        { instanceId: "feed", defId: "straight_pipe", x: 0, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "spur", defId: "momentum_bar", x: 0, y: 4, rotation: 0 },
        { instanceId: "rail", defId: "momentum_straight", x: 0, y: 2, rotation: 0 },
        { instanceId: "cannon", defId: "rail_cannon", x: 0, y: 1, rotation: 0 },
        { instanceId: "tap-feed", defId: "straight_pipe", x: 4, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "tap", defId: "skim_dynamo", x: 4, y: 4, rotation: 0 },
        { instanceId: "tap-cannon", defId: "rail_cannon", x: 4, y: 3, rotation: 0 },
      ],
      enemyInitialPieces: [],
      scriptedEvents: [],
    };
    const { results } = simulate(enc, 4);
    const steps = results.flatMap((r) =>
      r.events.flatMap((e) => (e.type === "transform" && e.x === 0 ? [[e.fromValue, e.toValue, e.momentumStreak]] : [])),
    );
    // 2 → 3 → 5 across the spur, then the loose rail continues the streak: +3 → 8.
    expect(steps).toEqual([
      [2, 3, 1],
      [3, 5, 2],
      [5, 8, 3],
    ]);
    expect(damageByTick(results, "player")).toEqual({ 2: [[4, 2]], 4: [[0, 8]] });
    // The tap peels 1 off the 3-orb into its welded Dynamo: +1 mana next turn, 2 marches on.
    expect(results[1].delta.playerManaGained).toBe(1);
    expect(results[1].nextState.player.mana).toBe(WORKBENCH.playerMaxMana + 1);
  });

  it("Counter Arm returns every HP lost +1 (and streaking); Aegis Converter fires unused shield; Forge Junction fuses +2", () => {
    const base: EncounterDefinition = {
      ...WORKBENCH,
      infiniteHp: false,
      playerMaxHp: 50,
      playerStarterPieces: [
        // Counter Arm (0,5)-(1,5) → Rail Spur (1,4)-(1,3) → cannon (1,2).
        { instanceId: "arm", defId: "retaliation_elbow", x: 0, y: 5, rotation: 0 },
        { instanceId: "spur", defId: "momentum_bar", x: 1, y: 4, rotation: 0 },
        { instanceId: "arm-cannon", defId: "rail_cannon", x: 1, y: 2, rotation: 0 },
        // Aegis Converter (4,5)-(4,4): fires the shield nobody needed.
        { instanceId: "converter", defId: "overflow_cannon", x: 4, y: 5, rotation: 0 },
        // Forge Junction (5,4)-(5,3) fed from S (a 2) and from E (a 3) on the same tick → cannon (5,2).
        { instanceId: "fuse-south", defId: "straight_pipe", x: 5, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "fuse-east", defId: "elbow_pipe", x: 6, y: 4, rotation: 2, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "forge", defId: "forge_junction", x: 5, y: 4, rotation: 0 },
        { instanceId: "forge-cannon", defId: "rail_cannon", x: 5, y: 2, rotation: 0 },
      ],
      enemyInitialPieces: [],
      scriptedEvents: [],
    };
    const shieldFeed = [
      { instanceId: "shield-feed", defId: "straight_pipe", x: 3, y: 5, rotation: 0 as const, initialOrbs: [{ cellIndex: 0, value: 5 }] },
      { instanceId: "clamp", defId: "aegis_clamp", x: 3, y: 4, rotation: 0 as const },
    ];
    // A primed rival cannon hits for 4 on tick 1.
    const rivalHit = [
      { instanceId: "feed", defId: "enemy_conduit", x: 0, y: 4, rotation: 0 as const, initialOrbs: [{ cellIndex: 0, value: 4 }] },
      { instanceId: "cannon", defId: "enemy_cannon", x: 0, y: 5, rotation: 0 as const },
    ];
    const produced = (rs: TickResult[], source: string) =>
      rs.flatMap((r, i) => r.events.flatMap((e) => (e.type === "produce" && e.source === source ? [[i + 1, e.value]] : [])));

    // No rival hit: the whole 5-shield is wasted, so the Converter fires a 5 on tick 2.
    const calm = simulate({ ...base, playerStarterPieces: [...base.playerStarterPieces, ...shieldFeed] }, 5).results;
    expect(produced(calm, "overflow")).toEqual([[1, 5]]);
    expect(produced(calm, "retaliation")).toEqual([]);
    // Forge Junction: the 2 and the 3 fuse into 5, +2 → a 7 into its cannon on tick 3.
    expect(calm[0].events.find((e) => e.type === "combine")).toMatchObject({ inputValues: [2, 3], outputValue: 5 });
    expect(damageByTick(calm, "player")).toEqual({ 2: [[4, 5]], 3: [[5, 7]] });

    // The same 5-shield fully blocks a 4 hit: only the unused 1 is converted, and nothing is retaliated.
    const blocked = simulate({ ...base, playerStarterPieces: [...base.playerStarterPieces, ...shieldFeed], enemyInitialPieces: rivalHit }, 5).results;
    expect(produced(blocked, "overflow")).toEqual([[1, 1]]);
    expect(produced(blocked, "retaliation")).toEqual([]);

    // Unshielded, the 4 hit feeds the Counter Arm: 4 → 5 (bend) → 7 → 10 (spur) → cannon on tick 5.
    const hurt = simulate({ ...base, enemyInitialPieces: rivalHit }, 5).results;
    expect(produced(hurt, "retaliation")).toEqual([[1, 4]]);
    expect(damageByTick(hurt, "player")[5]).toEqual([[1, 10]]);
  });

  it("gives every campaign encounter a themed kit of welded modules plus nimble pipes", () => {
    expect(PLAYER_TRAY_DEF_IDS).toEqual(METRONOME.playerTrayDefIds);
    expect(PLAYER_STARTER_PIECES).toEqual(METRONOME.playerStarterPieces);
    const kits: Record<string, string[]> = {
      metronome: ["momentum_bar", "momentum_elbow", "skim_dynamo", "overclock_arm", "boost_cannon", "armor_block", "aegis_clamp"],
      bridge: ["forge_junction", "portal_in", "portal_out", "sync_gate", "split_guard", "crossover_bridge", "rail_cannon"],
      crucible: ["armor_block", "retaliation_elbow", "momentum_bar", "retaliation_core", "overflow_cannon", "rotary_core", "skim_pipe"],
      foundry: [
        "resonator",
        "momentum_bar",
        "overclock_arm",
        "forge_junction",
        "sync_gate",
        "portal_in",
        "portal_out",
        "skim_dynamo",
        "overflow_cannon",
        "t_regulator",
        "crossover_bridge",
      ],
    };
    for (const e of CAMPAIGN_ENCOUNTERS) {
      for (const id of kits[e.id]) expect(e.playerTrayDefIds).toContain(id);
      const multi = e.playerTrayDefIds.filter((id) => PIECE_DEFS[id].cells.length > 1);
      expect(multi.length).toBeGreaterThanOrEqual(3);
      // At least one of the new welded automation modules in every fight.
      expect(e.playerTrayDefIds.some((id) => AUTOMATION_MODULE_IDS.includes(id))).toBe(true);
      // 2+ nimble single-tile pipes / crossovers keep live rewiring fluid.
      const nimble = e.playerTrayDefIds.filter((id) => ["elbow_pipe", "straight_pipe", "crossover_bridge"].includes(id));
      expect(nimble.length).toBeGreaterThanOrEqual(2);
      expect(count(e.playerTrayDefIds, "elbow_pipe")).toBe(2);
    }
    expect(count(BRIDGE.playerTrayDefIds, "crossover_bridge")).toBe(2);
    expect(count(CRUCIBLE.playerTrayDefIds, "straight_pipe")).toBe(2);
    expect(count(CRUCIBLE.playerTrayDefIds, "armor_block")).toBe(2);
  });

  it("puts every player piece in at least one encounter kit, and every rival piece on a board", () => {
    const playerIds = new Set(ENCOUNTERS.flatMap(kitOf));
    for (const def of PLAYER_PIECES) expect(playerIds.has(def.id), def.id).toBe(true);
    // Every welded automation module is fought with in the campaign, not just in the Workbench.
    const campaignIds = new Set(CAMPAIGN_ENCOUNTERS.flatMap(kitOf));
    for (const id of AUTOMATION_MODULE_IDS.filter((m) => !ARC2_PLAYER_MODULES.includes(m))) expect(campaignIds.has(id), id).toBe(true);
    const enemyIds = new Set(ENCOUNTERS.flatMap(rivalIdsOf));
    for (const def of ENEMY_PIECES.filter((d) => d.cells.length > 1 || NEW_ENEMY_PIECES.includes(d.id))) {
      if (ARC2_RIVAL_TWINS.includes(def.id) || ARC3_RIVAL_TWINS.includes(def.id) || ARC4_RIVAL_TWINS.includes(def.id)) continue;
      if (["enemy_alternator", "enemy_splitter", "enemy_adder", "enemy_elbow", "enemy_crossover"].includes(def.id)) continue;
      expect(enemyIds.has(def.id), def.id).toBe(true);
    }
    for (const id of ["enemy_slow_emitter", "enemy_accumulator", "enemy_spacer", "enemy_heavy_emitter", "enemy_cryo", "enemy_barrier"]) {
      expect(enemyIds.has(id), id).toBe(true);
    }
  });

  it("builds every rival from multi-tile modules (on the board from turn 1, more via scripts)", () => {
    const initialModules = (e: EncounterDefinition) =>
      e.enemyInitialPieces.filter((p) => PIECE_DEFS[p.defId].cells.length > 1).map((p) => p.defId);
    expect(initialModules(METRONOME)).toEqual(["enemy_rail_spur", "enemy_core_doubler"]);
    expect(initialModules(BRIDGE)).toEqual(["enemy_t_shield"]);
    expect(initialModules(CRUCIBLE)).toEqual(["enemy_overclock_arm", "enemy_boost_cryo"]);
    expect(initialModules(FOUNDRY)).toEqual(["enemy_t_shield", "enemy_split_guard"]);
    const scriptedModules = (e: EncounterDefinition) =>
      e.scriptedEvents.flatMap((s) =>
        s.action.type === "place_piece" && PIECE_DEFS[s.action.piece.defId].cells.length > 1 ? [s.action.piece.defId] : [],
      );
    expect(scriptedModules(METRONOME)).toEqual(["enemy_boost_cannon"]);
    expect(scriptedModules(BRIDGE)).toEqual(["enemy_boost_cannon"]);
    expect(scriptedModules(CRUCIBLE)).toEqual([]);
    expect(scriptedModules(FOUNDRY)).toEqual(["enemy_resonator"]);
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
      [46, 40, 3],
      [30, 30, 4],
      [20, 40, 4],
      [30, 34, 4],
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
    // Every footprint is in bounds, clear of the pylons and of every other piece.
    for (const [board, specs] of [
      [state.player.board, encounter.playerStarterPieces],
      [state.enemy.board, encounter.enemyInitialPieces],
    ] as const) {
      const seen = new Set<string>();
      const blocked = new Set((board.blockedCells ?? []).map((c) => `${c.x},${c.y}`));
      for (const spec of specs) {
        for (const c of getFootprint(PIECE_DEFS[spec.defId], spec.x, spec.y, spec.rotation)) {
          const key = `${c.x},${c.y}`;
          expect(inBounds(board, c.x, c.y)).toBe(true);
          expect(blocked.has(key)).toBe(false);
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
      }
    }
  });

  it("scripted events reference valid pieces and placements at their turn", () => {
    expect(encounter.scriptedEvents.length).toBeGreaterThan(0);
    let state = createCombatState(encounter, PIECE_DEFS);
    const maxTurn = Math.max(...encounter.scriptedEvents.map((e) => e.turn));
    while (state.turn < maxTurn) {
      const upcoming = encounter.scriptedEvents.filter((e) => e.turn === state.turn + 1);
      const r = stepTick(state, PIECE_DEFS, encounter);
      expect(r.nextState.outcome).toBe("ongoing");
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
        // Every scripted action applied (none silently skipped).
        const applied = r.events.flatMap((e) => (e.type === "script_event" ? e.actions : []));
        expect(applied).toHaveLength(upcoming.length);
      }
      state = r.nextState;
    }
  });

  it("runs 12 passive ticks: constant motion, rival deals damage, no accidental rival spills or clashes", () => {
    const { results, final } = simulate(encounter, 12);
    expect(results).toHaveLength(12);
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
    // Anti-cheese, checked for the opening board and after every scripted shift: the rival's damage
    // sinks span 2+ columns, or at least one hides behind an Armor (spacer) tile — a player's
    // piercing cryo freezes every tile of its column from the front edge back, stopped only by Armor.
    const boards: BoardState[] = [createCombatState(encounter, PIECE_DEFS).enemy.board];
    const { results } = simulate({ ...encounter, playerMaxHp: 999 }, Math.max(...encounter.scriptedEvents.map((s) => s.turn)));
    boards.push(results.at(-1)!.nextState.enemy.board);
    for (const board of boards) {
      const armorCells: Array<{ x: number; y: number }> = [];
      const damageCells: Array<{ x: number; y: number }> = [];
      for (const piece of board.pieces) {
        for (const c of getFootprint(PIECE_DEFS[piece.defId], piece.x, piece.y, piece.rotation, piece.flipped)) {
          if (c.cellDef.kind === "spacer") armorCells.push({ x: c.x, y: c.y });
          if (c.cellDef.kind === "damage_sink") damageCells.push({ x: c.x, y: c.y });
        }
      }
      expect(damageCells.length).toBeGreaterThan(0);
      const columns = new Set(damageCells.map((d) => d.x));
      // Rival front edge is `y = height - 1`: armor "in front" sits in the same column at a larger y.
      const armored = damageCells.filter((d) => armorCells.some((a) => a.x === d.x && a.y > d.y));
      expect(columns.size >= 2 || armored.length > 0).toBe(true);
    }
  });
});

describe("encounter signature rhythms (12 passive ticks)", () => {
  it("The Metronome: twin rails, a Boost Cannon swap on turn 5, and a 5-shield pendulum on every even tick", () => {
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
      11: [[1, 4]],
    });
    // Pendulum: Pulse Core → rival Rail Spur (2 → 3 → 5) → Aegis Clamp at (2,3).
    expect(shieldByTick(results, "enemy")).toEqual(Object.fromEntries([4, 6, 8, 10, 12].map((t) => [t, [[2, 5]]])));
    const spurSteps = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "transform" && e.side === "enemy" && e.x === 2 ? [[i + 1, e.toValue, e.momentumStreak]] : [])),
    );
    expect(spurSteps.slice(0, 2)).toEqual([
      [2, 3, 1],
      [3, 5, 2],
    ]);
    // The starter lane fires 2 on every even tick — the pendulum eats all of it from tick 4.
    const hits = results.flatMap((r) => r.events.filter((e): e is DamageEvent => e.type === "damage" && e.sourceSide === "player"));
    expect(hits.map((h) => [h.raw, h.hpLoss])).toEqual([[2, 2], ...Array(5).fill([2, 0])]);
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([4]);
    expect(results[3].nextState.lastAnnouncement).toBe("METRONOME OVERCLOCK: Left rail boosted");
    expect(final.enemy.board.pieces.find((p) => p.instanceId === "m-left-boost")).toMatchObject({ defId: "enemy_boost_cannon", x: 1, y: 1 });
    expect(final.enemy.board.pieces.some((p) => p.instanceId === "m-left-cannon")).toBe(false);
    expect(final).toMatchObject({ outcome: "ongoing", player: { hp: 12 }, enemy: { hp: 38 } });
  });

  it("The Bridge: capacitor bursts, Shield Switch wing, Boost Cannon surge, and an odd-tick Aegis Pulse", () => {
    const { results, final } = simulate(BRIDGE, 12);
    expect(damageByTick(results, "enemy")).toEqual({
      4: [[5, 2]],
      6: [[2, 4]],
      9: [[2, 4]],
      10: [[5, 4]],
      12: [[2, 4]],
    });
    // The Aegis Pulse (0,2) shields every odd tick from 3; the Shield Switch's welded clamp (4,1) on 6 and 12.
    expect(shieldByTick(results, "enemy")).toEqual({
      3: [[0, 2]],
      5: [[0, 2]],
      6: [[4, 2]],
      7: [[0, 2]],
      9: [[0, 2]],
      11: [[0, 2]],
      12: [[4, 2]],
    });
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
    expect(final).toMatchObject({ outcome: "ongoing", player: { hp: 12 } });
  });

  it("The Crucible: armored Overclock Arm cannon, alternating frost beams, a frozen starter lane, the turn-13 flare", () => {
    const { results, final } = simulate(CRUCIBLE, 12);
    expect(damageByTick(results, "enemy")).toEqual({ 4: [[0, 6]], 7: [[0, 6]], 10: [[0, 6]] });
    // The arm's 2× doubles every heavy 3-orb.
    const armDoubles = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "transform" && e.side === "enemy" && e.x === 1 ? [[i + 1, e.fromValue, e.toValue]] : [])),
    );
    expect(armDoubles).toEqual([2, 5, 8, 11].map((t) => [t, 3, 6]));
    // The unarmored column-2 beam pierces the whole starter lane (cannon, pipe, booster AND heavy
    // core) on every even tick from 4: the frozen core barely fires, so only 2 shots ever land.
    expect(
      results.flatMap((r, i) =>
        r.events.flatMap((e) =>
          e.type === "slow_hit" && e.sourceSide === "enemy" ? [[i + 1, e.targetX, e.targetY, e.duration, e.piercedThrough]] : [],
        ),
      ),
    ).toEqual([4, 6, 8, 10, 12].flatMap((t) => [2, 3, 4, 5].map((y) => [t, 2, y, 1, true])));
    expect(damageByTick(results, "player")).toEqual({ 3: [[2, 5]], 8: [[2, 5]] });
    // Column-3 Boost Cryo (online from turn 4) fires odd ticks from 5; column 3 starts empty: misses.
    expect(ticksWith(results, (e) => e.type === "slow_miss" && e.sourceSide === "enemy" && e.column === 3)).toEqual([5, 7, 9, 11]);
    const c3Boosts = results.flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "transform" && e.side === "enemy" && e.x === 3 ? [[i + 1, e.fromValue, e.toValue]] : [])),
    );
    expect(c3Boosts).toEqual([4, 6, 8, 10, 12].map((t) => [t, 2, 4]));
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([3, 12]);
    expect(final.enemy.board.pieces.find((p) => p.instanceId === "c-flare-cannon")).toMatchObject({ defId: "enemy_cannon", x: 2, y: 5 });
    expect(final).toMatchObject({ outcome: "ongoing", player: { hp: 2 }, enemy: { hp: 30 } });
  });

  it("The Crucible: an Armor Block decoy soaks the column-2 beam; the boosted column-3 beam freezes for 2 turns", () => {
    const encounter: EncounterDefinition = {
      ...CRUCIBLE,
      playerStarterPieces: [
        ...CRUCIBLE.playerStarterPieces,
        { instanceId: "decoy-2", defId: "armor_block", x: 2, y: 0, rotation: 0 },
        { instanceId: "decoy-3", defId: "armor_block", x: 3, y: 0, rotation: 0 },
      ],
    };
    const { results } = simulate(encounter, 9);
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
    // Behind the decoy, the starter lane fires every 3 ticks again.
    expect(damageByTick(results, "player")).toEqual({ 3: [[2, 5]], 6: [[2, 5]], 9: [[2, 5]] });
  });

  it("The Twin Foundry: Shield Switch west + Split Guard east, heavy-fed from turn 6, west Resonator from turn 9", () => {
    const { results } = simulate({ ...FOUNDRY, playerMaxHp: 999 }, 18);
    expect(damageByTick(results, "enemy")).toEqual({
      4: [
        [1, 4],
        [5, 2],
      ],
      7: [[5, 2]],
      8: [[1, 4]],
      9: [[5, 3]],
      12: [[5, 3]],
      // Resonance: the west hit lands on (1,4) and its copy on the Resonator's own cannon (2,4).
      13: [
        [1, 4],
        [2, 4],
      ],
      15: [[5, 3]],
      17: [
        [1, 4],
        [2, 4],
      ],
      18: [[5, 3]],
    });
    expect(shieldByTick(results.slice(0, 12), "enemy")).toEqual({
      4: [[4, 2]],
      6: [[0, 4]],
      7: [[4, 2]],
      9: [[4, 3]],
      10: [[0, 4]],
      12: [[4, 3]],
    });
    const splits = results.slice(0, 12).flatMap((r, i) =>
      r.events.flatMap((e) => (e.type === "split" ? [[i + 1, e.inputValue, e.primaryValue, e.secondaryValue]] : [])),
    );
    expect(splits).toEqual([
      [4, 4, 2, 2],
      [7, 4, 2, 2],
      [9, 6, 3, 3],
      [12, 6, 3, 3],
    ]);
    expect(results.flatMap((r) => r.events.filter((e) => e.type === "produce" && e.source === "resonator" && e.side === "enemy")).map((e) => (e as Extract<TickEvent, { type: "produce" }>).value)).toEqual([4, 4]);
    // The player's alternator sends every second orb into the clamp, right on the west cannon's beat.
    expect(shieldByTick(results.slice(0, 12), "player")).toEqual({ 4: [[2, 2]], 8: [[2, 2]], 12: [[2, 2]] });
    expect(ticksWith(results, (e) => e.type === "script_event")).toEqual([5, 8]);
    expect(results[7].nextState.lastAnnouncement).toBe("FOUNDRY RESONANCE: West wing induction");
  });
});

// ---------------------------------------------------------------------------
// Balance playtests: every encounter is lost by passive play and by naive single-module play, and
// beaten by at least two distinct strategies — each by a slim margin — while near-miss variants
// of them lose. Guards the balance against regressions.
// ---------------------------------------------------------------------------

type LineAction =
  | ["place", defId: string, x: number, y: number, rotation: Rotation, alias?: string]
  | ["rot", id: string, steps: 1 | 3]
  | ["move", id: string, x: number, y: number, rotation: Rotation]
  | ["rm", id: string];
type Line = Record<number, LineAction[]>;

function playLine(encounter: EncounterDefinition, line: Line, maxTicks = 60): CombatState {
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

/** A winning line ends with the rival at 0 HP and the player alive on a slim (1–14 HP) margin. */
function expectTightWin(s: CombatState, tick: number, playerHp: number) {
  expect(result(s)).toEqual({ outcome: "victory", tick, playerHp, enemyHp: 0 });
  expect(playerHp).toBeGreaterThanOrEqual(1);
  expect(playerHp).toBeLessThanOrEqual(14);
}

/** Every piece that ends up on the player's board (to prove two lines are built differently). */
const builtDefIds = (s: CombatState) => new Set(s.player.board.pieces.map((p) => p.defId));

describe("balance: The Metronome (momentum & parity)", () => {
  const SPUR: LineAction[] = [
    ["rm", "starter-pipe"],
    ["rm", "starter-cannon"],
    ["place", "momentum_bar", 2, 3, 0],
  ];
  /** Core → Rail Spur → Momentum Bend (2 → 3 → 5 → 8) turns east at (2,1): a 5-step lane lands on odd ticks. */
  const EXPRESS: Line = {
    1: [...SPUR, ["place", "momentum_elbow", 2, 1, 0]],
    2: [["place", "boost_cannon", 3, 1, 1]],
  };
  /** Core → Rail Spur → Overclock Arm valve loop (5 → 10 → 20), fired from elbow D on odd ticks. */
  const SPUR_VALVE: Line = {
    1: SPUR,
    2: [["place", "overclock_arm", 2, 1, 3]],
    3: [
      ["place", "elbow_pipe", 3, 0, 1, "C"],
      ["place", "elbow_pipe", 3, 1, 2, "D"],
    ],
    // Two orbs are looping: aim the core away before a third one clashes, and plant the valve's cannon.
    4: [
      ["rot", "starter-core", 1],
      ["place", "rail_cannon", 3, 2, 2],
    ],
    11: [["rot", "D", 3]],
    12: [["rot", "D", 1]],
    13: [["rot", "D", 3]],
  };

  it("passive play loses on tick 15: the pendulum eats every starter shot", () => {
    expect(result(playLine(METRONOME, {}))).toEqual({ outcome: "defeat", tick: 15, playerHp: 0, enemyHp: 38 });
  });

  it("naive play loses: a lone Boost Cannon, or a Rail Spur + Boost Cannon on the even beat", () => {
    const boost = playLine(METRONOME, { 1: [["rm", "starter-pipe"], ["rm", "starter-cannon"], ["place", "boost_cannon", 2, 3, 0]] });
    expect(result(boost)).toMatchObject({ outcome: "defeat", tick: 15, enemyHp: 36 });
    const straight = playLine(METRONOME, { 1: SPUR, 2: [["place", "boost_cannon", 2, 1, 0]] });
    expect(result(straight)).toMatchObject({ outcome: "defeat", tick: 15, enemyHp: 28 });
    // A Tap Dynamo on the starter lane is pure economy: it banks mana but never lands a hit.
    const tap = playLine(METRONOME, { 1: [["rm", "starter-pipe"], ["place", "skim_dynamo", 2, 3, 0]] });
    expect(result(tap)).toMatchObject({ outcome: "defeat", tick: 15 });
  });

  it("wins with the Momentum Express: Rail Spur + Momentum Bend + Boost Cannon hit 10 on every odd tick", () => {
    expectTightWin(playLine(METRONOME, EXPRESS), 11, 12);
    // The same express with the reclaimed rail cannon (and the pipe as a parity spacer) hits 8.
    const lite = playLine(METRONOME, {
      1: [
        ["move", "starter-pipe", 3, 1, 1],
        ["rm", "starter-cannon"],
        ["place", "momentum_bar", 2, 3, 0],
      ],
      2: [
        ["place", "momentum_elbow", 2, 1, 0],
        ["place", "rail_cannon", 4, 1, 1],
      ],
    });
    expectTightWin(lite, 13, 2);
    // One tile shorter and the 8-orbs land on even ticks, straight into the 5-shield.
    const even = playLine(METRONOME, { 1: EXPRESS[1], 2: [["place", "rail_cannon", 3, 1, 1]] });
    expect(result(even)).toMatchObject({ outcome: "defeat", tick: 15, enemyHp: 22 });
  });

  it("wins with the Spur Valve: an Overclock loop fed by a Rail Spur fires two 20-orbs off-beat", () => {
    const end = playLine(METRONOME, SPUR_VALVE);
    expectTightWin(end, 13, 2);
    expect(builtDefIds(end)).toEqual(new Set(["pulse_core", "momentum_bar", "overclock_arm", "elbow_pipe", "rail_cannon"]));
    expect(builtDefIds(playLine(METRONOME, EXPRESS)).has("overclock_arm")).toBe(false);
    // Never opening the valve: the orbs spin to 64+ but never hit.
    const { 11: _a, 12: _b, 13: _c, ...closed } = SPUR_VALVE;
    expect(result(playLine(METRONOME, closed))).toMatchObject({ outcome: "defeat", tick: 15, enemyHp: 40 });
  });
});

describe("balance: The Bridge (fusion)", () => {
  /** West orbs warp through a Portal pair into the Forge Junction's E input; the east lane bends into its S input. */
  const WORMHOLE_FORGE: Line = {
    1: [
      ["place", "forge_junction", 4, 2, 0],
      ["place", "elbow_pipe", 4, 3, 3],
    ],
    2: [
      ["place", "portal_in", 1, 3, 1],
      ["place", "portal_out", 5, 2, 3],
      ["place", "rail_cannon", 4, 0, 0],
    ],
  };
  /** Both cores rally beside the junction; an elbow + sideways cannon puts the fused 6 on the even beat. */
  const RALLY: LineAction[] = [
    ["move", "starter-core-west", 4, 3, 0],
    ["place", "forge_junction", 4, 2, 0],
  ];

  it("passive play loses on tick 18", () => {
    expect(result(playLine(BRIDGE, {}))).toEqual({ outcome: "defeat", tick: 18, playerHp: 0, enemyHp: 30 });
  });

  it("naive play loses: one cannon, or twin cannons whose 2-orbs fizzle against the Aegis Pulse", () => {
    const west: LineAction[] = [
      ["rot", "starter-core-west", 3],
      ["place", "rail_cannon", 0, 2, 0],
    ];
    expect(result(playLine(BRIDGE, { 1: west }))).toMatchObject({ outcome: "defeat", tick: 18, enemyHp: 28 });
    const twin = playLine(BRIDGE, {
      1: west,
      2: [
        ["rot", "starter-core-east", 1],
        ["place", "rail_cannon", 5, 2, 0],
      ],
    });
    expect(result(twin)).toMatchObject({ outcome: "defeat", tick: 18, enemyHp: 12 });
  });

  it("wins with the Wormhole Forge: Portals carry the west core into a fused (2 + 2) + 2 = 6", () => {
    const end = playLine(BRIDGE, WORMHOLE_FORGE);
    expectTightWin(end, 16, 4);
    expect(builtDefIds(end)).toEqual(new Set(["pulse_core", "forge_junction", "elbow_pipe", "portal_in", "portal_out", "rail_cannon"]));
  });

  it("wins with the Rally Forge: both cores moved beside the junction, fired on the even beat", () => {
    const end = playLine(BRIDGE, {
      1: RALLY,
      2: [
        ["move", "starter-core-east", 5, 2, 3],
        ["place", "elbow_pipe", 4, 0, 0],
        ["place", "rail_cannon", 5, 0, 1],
      ],
    });
    expectTightWin(end, 16, 4);
    expect(builtDefIds(end).has("portal_in")).toBe(false);
    // The same rally without the elbow lands the 6s on odd ticks, into the Aegis Pulse: 2 HP short.
    const odd = playLine(BRIDGE, {
      1: RALLY,
      2: [
        ["move", "starter-core-east", 5, 2, 3],
        ["place", "rail_cannon", 4, 0, 0],
      ],
    });
    expect(result(odd)).toMatchObject({ outcome: "defeat", tick: 18, enemyHp: 2 });
  });
});

describe("balance: The Crucible (counter-engines)", () => {
  /** Counter Arm (0,5) → Rail Spur (1,4)-(1,3) → cannon (1,2): every 6-dmg hit returns as a 12-orb. */
  const COUNTER_ARM: LineAction[] = [["place", "retaliation_elbow", 0, 5, 0]];
  const COUNTER_LANE: LineAction[] = [
    ["place", "momentum_bar", 1, 4, 0],
    ["place", "rail_cannon", 1, 2, 0],
  ];

  it("passive play loses on tick 13 (the piercing frost beam freezes the whole starter lane)", () => {
    expect(result(playLine(CRUCIBLE, {}))).toEqual({ outcome: "defeat", tick: 13, playerHp: 0, enemyHp: 30 });
  });

  it("naive play loses: an Armor Block alone, or a plain Retaliation Core without momentum", () => {
    expect(result(playLine(CRUCIBLE, { 1: [["place", "armor_block", 2, 1, 0]] }))).toMatchObject({ outcome: "defeat", tick: 13, enemyHp: 20 });
    const plain = playLine(CRUCIBLE, {
      1: [
        ["place", "retaliation_core", 0, 4, 0],
        ["place", "armor_block", 2, 1, 0],
      ],
      2: [["place", "rail_cannon", 0, 3, 0]],
    });
    expect(result(plain)).toMatchObject({ outcome: "defeat", tick: 13, enemyHp: 2 });
  });

  it("wins with Counter Strike: Armor decoy + Counter Arm + Rail Spur reflect every hit as 12", () => {
    const end = playLine(CRUCIBLE, { 1: [...COUNTER_ARM, ["place", "armor_block", 2, 1, 0]], 2: COUNTER_LANE });
    expectTightWin(end, 12, 2);
    // Without the decoy the piercing beam freezes the whole starter lane: well short.
    expect(result(playLine(CRUCIBLE, { 1: COUNTER_ARM, 2: COUNTER_LANE }))).toMatchObject({ outcome: "defeat", tick: 13, enemyHp: 6 });
  });

  it("wins with the Spur Lance: a Rail Spur starter lane behind a decoy, backed by a Retaliation Core", () => {
    const end = playLine(CRUCIBLE, {
      1: [
        ["rm", "starter-pipe"],
        ["rm", "starter-cannon"],
        ["place", "momentum_bar", 2, 3, 0],
        ["place", "armor_block", 2, 0, 0],
      ],
      2: [["place", "rail_cannon", 2, 1, 0]],
      3: [["place", "retaliation_core", 0, 4, 0]],
      4: [["place", "rail_cannon", 0, 3, 0]],
    });
    expectTightWin(end, 11, 2);
    expect(builtDefIds(end).has("retaliation_elbow")).toBe(false);
  });

  it("pure turtling cracks: a blocked-and-converted bastion survives the heavy cannon but not the flare", () => {
    const bastion = playLine(
      CRUCIBLE,
      {
        1: [
          ["rm", "starter-pipe"],
          ["rm", "starter-cannon"],
          ["place", "momentum_bar", 2, 3, 0],
        ],
        2: [
          ["place", "aegis_clamp", 2, 1, 0],
          ["place", "armor_block", 2, 0, 0],
        ],
        3: [["place", "overflow_cannon", 0, 4, 0]],
      },
      120,
    );
    expect(result(bastion)).toMatchObject({ outcome: "defeat", tick: 42, enemyHp: 24 });
  });
});

describe("balance: The Twin Foundry (high output)", () => {
  const VALVE_BUILD: Line = {
    1: [
      ["rm", "starter-gate"],
      ["rm", "starter-clamp"],
      ["place", "momentum_bar", 1, 3, 0],
    ],
    2: [["place", "overclock_arm", 1, 1, 3]],
    3: [
      ["place", "elbow_pipe", 2, 0, 1, "C"],
      ["place", "elbow_pipe", 2, 1, 2, "D"],
    ],
    4: [
      ["rot", "starter-core", 1],
      ["place", "rail_cannon", 3, 1, 1],
    ],
  };

  it("passive play loses on tick 17", () => {
    expect(result(playLine(FOUNDRY, {}))).toEqual({ outcome: "defeat", tick: 17, playerHp: 0, enemyHp: 34 });
  });

  it("naive play loses: a cannon on the starter's North branch, or an unboosted Resonator twin", () => {
    expect(result(playLine(FOUNDRY, { 1: [["place", "rail_cannon", 1, 2, 0]] }))).toMatchObject({ outcome: "defeat", tick: 17, enemyHp: 32 });
    const twin = playLine(FOUNDRY, {
      1: [
        ["rm", "starter-gate"],
        ["rm", "starter-clamp"],
        ["move", "starter-core", 0, 4, 0],
      ],
      2: [["place", "resonator", 1, 3, 0]],
      3: [
        ["place", "rail_cannon", 0, 2, 0],
        ["place", "rail_cannon", 1, 2, 0],
      ],
    });
    expect(result(twin)).toMatchObject({ outcome: "defeat", tick: 17, enemyHp: 23 });
  });

  it("wins with the Spur Valve: the Rail Spur–fed Overclock loop fires two 20-orbs from D on shield-free odd ticks", () => {
    const end = playLine(FOUNDRY, {
      ...VALVE_BUILD,
      11: [
        ["rot", "D", 3],
        ["rot", "D", 3],
      ],
      12: [
        ["rot", "D", 1],
        ["rot", "D", 1],
      ],
      13: [
        ["rot", "D", 3],
        ["rot", "D", 3],
      ],
    });
    expectTightWin(end, 13, 4);
    // Firing from C instead lands the 20s on even ticks, into the rival's shields: 1 HP short.
    const evenBeat = playLine(FOUNDRY, {
      ...VALVE_BUILD,
      4: [
        ["rot", "starter-core", 1],
        ["place", "rail_cannon", 3, 0, 1],
      ],
      10: [["rot", "C", 3]],
      11: [["rot", "C", 1]],
      12: [["rot", "C", 3]],
    });
    expect(result(evenBeat)).toMatchObject({ outcome: "defeat", tick: 17, enemyHp: 1 });
    // A loop that is never opened never hits.
    expect(result(playLine(FOUNDRY, VALVE_BUILD))).toMatchObject({ outcome: "defeat", tick: 17, enemyHp: 34 });
  });

  it("wins with the Resonance Lance: a Rail Spur lane through a Resonator wing, its copy doubling every 5-orb", () => {
    const end = playLine(FOUNDRY, {
      1: [
        ["rm", "starter-gate"],
        ["rm", "starter-clamp"],
        ["move", "starter-core", 5, 4, 0],
      ],
      2: [["place", "momentum_bar", 5, 3, 0]],
      3: [["place", "resonator", 4, 1, 0]],
      4: [
        ["place", "rail_cannon", 5, 0, 0],
        ["place", "rail_cannon", 4, 0, 0],
      ],
    });
    expectTightWin(end, 14, 4);
    expect(builtDefIds(end)).toEqual(new Set(["pulse_core", "momentum_bar", "resonator", "rail_cannon"]));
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

  it("is the complete playground: every player piece, automation primitive and welded module in its tray", () => {
    const tray = WORKBENCH.playerTrayDefIds;
    for (const def of PLAYER_PIECES) expect(tray, def.id).toContain(def.id);
    for (const id of AUTOMATION_PIECE_IDS) expect(tray).toContain(id);
    for (const id of AUTOMATION_MODULE_IDS) expect(count(tray, id)).toBe(1);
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
