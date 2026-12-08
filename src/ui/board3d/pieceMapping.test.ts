import { describe, expect, it } from "vitest";
import { PIECE_DEFS } from "../../content/pieces";
import { DIRECTIONS, getFootprint, getSkimmerConfig, transformDir, transformOffset, transformPorts } from "../../engine/geometry";
import type { BoardState, Direction, PieceDefinition, PlacedPiece, Ports, Rotation } from "../../engine/types";
import { TILE_METAS } from "./assetMeta";
import { tileFootprintCells } from "./boardCoords";
import { HERO_TILE_IDS, SINGLE_TILE_PORTS, ghostTilesFor, heroCells, mapBoard, piecePortArrows, posePorts, worldSide } from "./pieceMapping";
import type { HeroTileAssetId, SingleTileAssetId } from "./pieceMapping";
import { sampleSegments } from "./trackMath";
import type { PortSide, TileAssetId } from "./types";

const ARC1: readonly [string, TileAssetId][] = [
  ["pulse_core", "pulse_core"],
  ["enemy_emitter", "pulse_core"],
  ["heavy_core", "heavy_core"],
  ["enemy_heavy_emitter", "heavy_core"],
  ["enemy_slow_emitter", "heavy_core"],
  ["booster_coil", "booster_coil"],
  ["enemy_adder", "booster_coil"],
  ["rail_cannon", "rail_cannon"],
  ["enemy_cannon", "rail_cannon"],
  ["aegis_clamp", "aegis_clamp"],
  ["enemy_barrier", "aegis_clamp"],
  ["splitter_wedge", "splitter"],
  ["enemy_splitter", "splitter"],
  ["alternator_gate", "alternator_gate"],
  ["enemy_alternator", "alternator_gate"],
  ["momentum_elbow", "momentum_bend"],
  ["enemy_momentum_elbow", "momentum_bend"],
  ["resonator", "resonator"],
  ["enemy_resonator", "resonator"],
  ["shuttle_doubler", "shuttle_2x"],
  ["enemy_shuttle_doubler", "shuttle_2x"],
  ["combiner", "combiner"],
  ["enemy_combiner", "combiner"],
  ["capacitor", "capacitor"],
  ["enemy_capacitor", "capacitor"],
  ["straight_pipe", "straight_pipe"],
  ["enemy_conduit", "straight_pipe"],
  ["elbow_pipe", "elbow_pipe"],
  ["enemy_elbow", "elbow_pipe"],
];

const ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];
const SIZE = 9;

function boardWith(def: PieceDefinition, rotation: Rotation, flipped: boolean, blocked: { x: number; y: number }[] = []): BoardState {
  const piece: PlacedPiece = {
    instanceId: "p1",
    defId: def.id,
    x: 4,
    y: 4,
    rotation,
    flipped,
    cellStates: def.cells.map(() => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 1, storedValue: 0, altIndex: 0, secondaryOrb: null })),
  };
  return { width: SIZE, height: SIZE, pieces: [piece], blockedCells: blocked };
}

/** World ports of every cell straight from geometry.ts (transformOffset + transformPorts), keyed "x,y". */
function engineWorldCells(def: PieceDefinition, rotation: Rotation, flipped: boolean): Map<string, Ports> {
  const out = new Map<string, Ports>();
  for (const c of def.cells) {
    const off = transformOffset(c.dx, c.dy, rotation, flipped);
    out.set(`${4 + off.dx},${4 + off.dy}`, transformPorts(c.ports, rotation, flipped));
  }
  return out;
}

const byRole = (ports: Ports, role: "input" | "output"): Direction[] => DIRECTIONS.filter((d) => ports[d] === role);
const sorted = (a: readonly string[]): string[] => [...a].sort();

describe("3D tile port tables match the bundled tile metadata", () => {
  it("single tiles: roles cover exactly the ports in <tile>.json, and the track runs in -> out", () => {
    for (const [id, roles] of Object.entries(SINGLE_TILE_PORTS) as [SingleTileAssetId, { ins: readonly PortSide[]; outs: readonly PortSide[] }][]) {
      const meta = TILE_METAS[id];
      expect(sorted(meta.ports as PortSide[]), id).toEqual(sorted([...roles.ins, ...roles.outs]));
      if (!meta.path.length) continue;
      const track = sampleSegments(meta.path);
      const first = track.pts[0], last = track.pts[track.pts.length - 1];
      const portPoint = (s: PortSide): [number, number] => (s === "E" ? [0.5, 0] : s === "W" ? [-0.5, 0] : s === "N" ? [0, 0.5] : [0, -0.5]);
      if (roles.ins.length) expect(Math.hypot(first.x - portPoint(roles.ins[0])[0], first.y - portPoint(roles.ins[0])[1]), `${id} starts at its input`).toBeLessThan(1e-6);
      // the main track ends on an output (a gate's turned lane, a splitter's entry run stops at its prow)
      if (roles.outs.length && id !== "splitter") expect(Math.hypot(last.x - portPoint(roles.outs[0])[0], last.y - portPoint(roles.outs[0])[1]), `${id} ends at its output`).toBeLessThan(1e-6);
    }
  });

  it("multi-cell heroes: cells and roles come from <tile>.json", () => {
    expect(heroCells("resonator").map((c) => c.cell)).toEqual([[0, -1], [0, 0], [0, 1]]);
    expect(heroCells("shuttle_2x").map((c) => c.cell)).toEqual([[0, 0], [0, 1]]);
    expect(heroCells("echo_frame").map((c) => c.cell)).toEqual([[-1, 0], [1, 0]]);
    for (const id of HERO_TILE_IDS) for (const c of heroCells(id)) expect(c.ins.length + c.outs.length).toBeGreaterThan(0);
  });
});

describe("pieceMapping: every Arc 1 piece and rival twin, all 8 poses", () => {
  for (const [defId, assetId] of ARC1) {
    it(`${defId} -> ${assetId}`, () => {
      const def = PIECE_DEFS[defId];
      expect(def, defId).toBeDefined();
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const label = `${defId} r${rotation}${flipped ? " flipped" : ""}`;
          const mapped = mapBoard("player", boardWith(def, rotation, flipped), PIECE_DEFS);
          const engine = engineWorldCells(def, rotation, flipped);
          // the dedicated model, never a stand-in, on every cell of the piece
          expect(mapped.cells.size, label).toBe(engine.size);
          expect(new Set(mapped.tiles.map((t) => t.assetId)), label).toEqual(new Set([assetId]));
          expect(mapped.tiles.length, label).toBe(assetId === "resonator" || assetId === "shuttle_2x" ? 1 : def.cells.length);

          for (const [key, ports] of engine) {
            const m = mapped.cells.get(key);
            expect(m, `${label} ${key}`).toBeDefined();
            if (!m) continue;
            expect(m.fallback, label).toBe(false);
            const tile = m.tile;
            const pose = { quarterTurnsCCW: tile.quarterTurnsCCW as 0 | 1 | 2 | 3, flipped: !!tile.flipped };
            let roles: { ins: readonly PortSide[]; outs: readonly PortSide[] };
            if (tile.assetId === "resonator" || tile.assetId === "shuttle_2x") {
              const cell = heroCells(tile.assetId as HeroTileAssetId).find((c) => c.cell[0] === m.modelCell[0] && c.cell[1] === m.modelCell[1]);
              expect(cell, label).toBeDefined();
              roles = cell!;
              // the model cell lands on this very engine cell
              const [at] = tileFootprintCells({ x: tile.x, y: tile.y, quarterTurnsCCW: pose.quarterTurnsCCW, flipped: pose.flipped }, [m.modelCell]);
              expect(`${at.x},${at.y}`, label).toBe(key);
            } else {
              roles = SINGLE_TILE_PORTS[tile.assetId as SingleTileAssetId];
              expect(`${tile.x},${tile.y}`, label).toBe(key);
            }
            const posed = posePorts(roles, pose);
            expect(sorted(posed.ins), `${label} ${key} inputs`).toEqual(sorted(byRole(ports, "input")));
            expect(sorted(posed.outs), `${label} ${key} outputs`).toEqual(sorted(byRole(ports, "output")));
          }

          // a hero model's footprint covers exactly the piece's cells
          for (const tile of mapped.tiles) {
            const cells = TILE_METAS[tile.assetId].cells;
            const foot = tileFootprintCells({ x: tile.x, y: tile.y, quarterTurnsCCW: tile.quarterTurnsCCW, flipped: tile.flipped }, cells);
            for (const c of foot) expect(engine.has(`${c.x},${c.y}`), `${label} footprint ${c.x},${c.y}`).toBe(true);
          }
        }
      }
    });
  }
});

describe("pieceMapping: welded and unmodelled hardware", () => {
  it("decomposes welded multi-cell pieces cell by cell with stable per-cell ids", () => {
    for (const defId of ["split_guard", "enemy_split_guard", "boost_elbow", "core_elbow", "boost_cannon", "enemy_boost_cannon", "t_regulator", "cap_elbow", "forge_junction", "fuse_cannon", "flywheel_base", "enemy_flywheel_base"]) {
      const def = PIECE_DEFS[defId];
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const mapped = mapBoard("enemy", boardWith(def, rotation, flipped), PIECE_DEFS);
          expect(mapped.tiles.map((t) => t.id).sort(), defId).toEqual(def.cells.map((_, i) => `enemy:p1:${i}`).sort());
          const engine = engineWorldCells(def, rotation, flipped);
          for (const [key, ports] of engine) {
            const m = mapped.cells.get(key)!;
            if (m.assetId === "empty_ceramic") continue;
            const posed = posePorts(SINGLE_TILE_PORTS[m.assetId as SingleTileAssetId], { quarterTurnsCCW: m.tile.quarterTurnsCCW as 0, flipped: !!m.tile.flipped });
            expect(sorted(posed.ins), `${defId} ${key}`).toEqual(sorted(byRole(ports, "input")));
            expect(sorted(posed.outs), `${defId} ${key}`).toEqual(sorted(byRole(ports, "output")));
          }
        }
      }
    }
    // the welded hardware keeps its own model where a pose fits
    const bc = mapBoard("player", boardWith(PIECE_DEFS.boost_cannon, 0, false), PIECE_DEFS);
    expect(bc.tiles.map((t) => t.assetId).sort()).toEqual(["booster_coil", "rail_cannon"]);
    const ce = mapBoard("player", boardWith(PIECE_DEFS.core_elbow, 1, true), PIECE_DEFS);
    expect(ce.tiles.map((t) => t.assetId).sort()).toEqual(["elbow_pipe", "pulse_core"]);
    const capEl = mapBoard("player", boardWith(PIECE_DEFS.cap_elbow, 0, false), PIECE_DEFS);
    expect(capEl.tiles.map((t) => t.assetId).sort()).toEqual(["capacitor", "elbow_pipe"]);
    expect([...capEl.cells.values()].every((c) => !c.fallback)).toBe(true);
    const fj = mapBoard("player", boardWith(PIECE_DEFS.forge_junction, 2, true), PIECE_DEFS);
    expect(fj.tiles.map((t) => t.assetId).sort()).toEqual(["booster_coil", "combiner"]);
    expect([...fj.cells.values()].every((c) => !c.fallback)).toBe(true);
    const fc = mapBoard("player", boardWith(PIECE_DEFS.fuse_cannon, 1, false), PIECE_DEFS);
    expect(fc.tiles.map((t) => t.assetId).sort()).toEqual(["capacitor", "rail_cannon"]);
    expect([...fc.cells.values()].every((c) => !c.fallback)).toBe(true);
  });

  it("stands unmodelled Arc 2/3 hardware in with a HUD badge so every level renders", () => {
    for (const defId of ["armor_block", "mana_sink", "cryo_rail", "crossover_bridge", "sync_gate", "portal_in", "portal_out", "doubler", "rotary_core"]) {
      const def = PIECE_DEFS[defId];
      for (const rotation of ROTATIONS) {
        const mapped = mapBoard("player", boardWith(def, rotation, rotation % 2 === 1), PIECE_DEFS);
        expect(mapped.cells.size, defId).toBe(def.cells.length);
        for (const m of mapped.cells.values()) {
          expect(m.fallback, defId).toBe(true);
          expect(m.badge, defId).toBeTruthy();
          expect(["empty_ceramic", "straight_pipe", "elbow_pipe"]).toContain(m.assetId);
        }
      }
    }
  });

  it("maps every piece of the game without throwing", () => {
    for (const def of Object.values(PIECE_DEFS)) {
      for (const rotation of ROTATIONS) {
        const mapped = mapBoard("enemy", boardWith(def, rotation, false), PIECE_DEFS);
        expect(mapped.cells.size, def.id).toBe(def.cells.length);
      }
    }
  });

  it("pylons are the blank ceramic tile (not a stand-in) and hidden pieces are skipped", () => {
    const def = PIECE_DEFS.pulse_core;
    const board = boardWith(def, 0, false, [{ x: 0, y: 0 }, { x: 8, y: 8 }]);
    const mapped = mapBoard("player", board, PIECE_DEFS, { hiddenInstanceId: "p1" });
    expect(mapped.tiles.map((t) => t.assetId)).toEqual(["empty_ceramic", "empty_ceramic"]);
    expect([...mapped.cells.values()].every((c) => c.kind === "pylon" && !c.fallback && c.badge === null)).toBe(true);
  });

  it("assigns a shared groupId across welded cells and returns every cell in ghostTilesFor()", () => {
    for (const defId of ["core_elbow", "boost_cannon", "t_regulator", "split_guard"]) {
      const def = PIECE_DEFS[defId];
      const mapped = mapBoard("player", boardWith(def, 0, false), PIECE_DEFS);
      expect(mapped.tiles.length, defId).toBe(def.cells.length);
      expect(new Set(mapped.tiles.map((t) => t.groupId)), defId).toEqual(new Set(["player:p1"]));
      const ghost = ghostTilesFor(def, 2, 3, 1, true);
      expect(ghost.length, `${defId} ghost tile count`).toBe(def.cells.length);
    }
    // Native multi-cell hero models emit a single tile in both mapBoard and ghostTilesFor
    for (const defId of ["resonator", "shuttle_doubler", "echo_frame"]) {
      const def = PIECE_DEFS[defId];
      const ghost = ghostTilesFor(def, 2, 2, 0, false);
      expect(ghost.length, `${defId} hero ghost`).toBe(1);
    }
  });

  it("maps momentum_straight, enemy_momentum_straight, momentum_bar, and enemy_rail_spur to momentum_rail across all 8 poses", () => {
    for (const defId of ["momentum_straight", "enemy_momentum_straight", "momentum_bar", "enemy_rail_spur"] as const) {
      const def = PIECE_DEFS[defId];
      expect(def, defId).toBeDefined();
      const isWelded = def.cells.length === 2;
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const label = `${defId} r${rotation}${flipped ? " flipped" : ""}`;
          const mapped = mapBoard("player", boardWith(def, rotation, flipped), PIECE_DEFS);
          const engine = engineWorldCells(def, rotation, flipped);
          expect(mapped.cells.size, label).toBe(def.cells.length);
          expect(mapped.tiles.length, label).toBe(def.cells.length);
          expect(new Set(mapped.tiles.map((t) => t.assetId)), label).toEqual(new Set(["momentum_rail"]));
          if (isWelded) {
            expect(new Set(mapped.tiles.map((t) => t.groupId)), label).toEqual(new Set(["player:p1"]));
          }
          for (const [key, ports] of engine) {
            const m = mapped.cells.get(key);
            expect(m, `${label} ${key}`).toBeDefined();
            if (!m) continue;
            expect(m.assetId, label).toBe("momentum_rail");
            expect(m.fallback, label).toBe(false);
            expect(m.badge, label).toBeNull();
            const posed = posePorts(SINGLE_TILE_PORTS.momentum_rail, {
              quarterTurnsCCW: m.tile.quarterTurnsCCW as 0 | 1 | 2 | 3,
              flipped: !!m.tile.flipped,
            });
            expect(sorted(posed.ins), `${label} ${key} ins`).toEqual(sorted(byRole(ports, "input")));
            expect(sorted(posed.outs), `${label} ${key} outs`).toEqual(sorted(byRole(ports, "output")));
          }
        }
      }
      if (isWelded) {
        const ghost = ghostTilesFor(def, 4, 4, 1, true);
        expect(ghost.length, `${defId} ghost count`).toBe(2);
        expect(ghost.every((g) => g.assetId === "momentum_rail")).toBe(true);
      }
    }
  });

  it("maps echo_frame and enemy_echo_frame as a single hero tile centered on the open socket across all 8 poses, with independent socket placement", () => {
    for (const defId of ["echo_frame", "enemy_echo_frame"] as const) {
      const def = PIECE_DEFS[defId];
      expect(def, defId).toBeDefined();
      const capRoles = heroCells("echo_frame");
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const label = `${defId} r${rotation}${flipped ? " flipped" : ""}`;
          const mapped = mapBoard("player", boardWith(def, rotation, flipped), PIECE_DEFS);
          const engine = engineWorldCells(def, rotation, flipped);
          expect(mapped.tiles.length, label).toBe(1);
          const hero = mapped.tiles[0];
          expect(hero.assetId, label).toBe("echo_frame");
          expect(mapped.cells.size, label).toBe(2);

          const cells = [...mapped.cells.values()];
          const wIn = cells.find((c) => c.kind === "wrapper_in");
          const wOut = cells.find((c) => c.kind === "wrapper_out");
          expect(wIn, label).toBeDefined();
          expect(wOut, label).toBeDefined();
          expect(wIn!.fallback, label).toBe(false);
          expect(wOut!.fallback, label).toBe(false);
          expect(wIn!.badge, label).toBeNull();
          expect(wOut!.badge, label).toBeNull();
          expect(wIn!.modelCell, label).toEqual([-1, 0]);
          expect(wOut!.modelCell, label).toEqual([1, 0]);

          // Origin sits on the open middle socket cell (exact midpoint of wrapper_in and wrapper_out)
          const midX = (wIn!.x + wOut!.x) / 2;
          const midY = (wIn!.y + wOut!.y) / 2;
          expect(hero.x, `${label} origin x`).toBe(midX);
          expect(hero.y, `${label} origin y`).toBe(midY);
          expect(mapped.cells.has(`${midX},${midY}`), `${label} open socket unoccupied`).toBe(false);

          // Both cap cells match engine ports & footprint
          const pose = { quarterTurnsCCW: hero.quarterTurnsCCW as 0 | 1 | 2 | 3, flipped: !!hero.flipped };
          for (const cap of [wIn!, wOut!]) {
            const role = capRoles.find((r) => r.cell[0] === cap.modelCell[0] && r.cell[1] === cap.modelCell[1])!;
            const [at] = tileFootprintCells({ x: hero.x, y: hero.y, quarterTurnsCCW: pose.quarterTurnsCCW, flipped: pose.flipped }, [cap.modelCell]);
            expect(`${at.x},${at.y}`, label).toBe(`${cap.x},${cap.y}`);
            const posed = posePorts(role, pose);
            const expectedPorts = engine.get(`${cap.x},${cap.y}`)!;
            expect(sorted(posed.ins), `${label} ${cap.kind} ins`).toEqual(sorted(byRole(expectedPorts, "input")));
            expect(sorted(posed.outs), `${label} ${cap.kind} outs`).toEqual(sorted(byRole(expectedPorts, "output")));
          }

          // Placing a booster_coil directly inside the open middle socket maps independently with zero collision
          const socketDef = PIECE_DEFS.booster_coil;
          const withSocket: BoardState = {
            width: SIZE,
            height: SIZE,
            pieces: [
              ...boardWith(def, rotation, flipped).pieces,
              {
                instanceId: "sock1",
                defId: socketDef.id,
                x: midX,
                y: midY,
                rotation,
                flipped,
                cellStates: socketDef.cells.map(() => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 0, storedValue: 0, altIndex: 0, secondaryOrb: null })),
              },
            ],
          };
          const combined = mapBoard("player", withSocket, PIECE_DEFS);
          expect(combined.tiles.length, `${label} + socket tiles`).toBe(2);
          expect(combined.cells.size, `${label} + socket cells`).toBe(3);
          const sockCell = combined.cells.get(`${midX},${midY}`);
          expect(sockCell?.assetId, `${label} socket asset`).toBe("booster_coil");
          expect(sockCell?.tileId, `${label} socket distinct tileId`).not.toBe(hero.id);
        }
      }
    }
  });

  it("maps skim_pipe, enemy_skim_pipe, skim_dynamo, pingpong_shuttle, and enemy_pingpong_shuttle skimmer cells to skim_pipe across all 8 poses with exact primary (E) and skim (S) alignment", () => {
    for (const defId of ["skim_pipe", "enemy_skim_pipe", "skim_dynamo", "pingpong_shuttle", "enemy_pingpong_shuttle"] as const) {
      const def = PIECE_DEFS[defId];
      expect(def, defId).toBeDefined();
      for (const rotation of ROTATIONS) {
        for (const flipped of [false, true]) {
          const label = `${defId} r${rotation}${flipped ? " flipped" : ""}`;
          const mapped = mapBoard("player", boardWith(def, rotation, flipped), PIECE_DEFS);
          const engine = engineWorldCells(def, rotation, flipped);
          const skimmers = [...mapped.cells.values()].filter((c) => c.kind === "skimmer");
          expect(skimmers.length, `${label} skimmer count`).toBe(1);
          const m = skimmers[0];
          expect(m.assetId, label).toBe("skim_pipe");
          expect(m.fallback, label).toBe(false);
          expect(m.badge, label).toBeNull();

          const cfg = getSkimmerConfig(m.cellDef!);
          const wantPrimary = transformDir(cfg.primaryDir, rotation, flipped);
          const wantSkim = transformDir(cfg.skimDir, rotation, flipped);
          const expectedPorts = engine.get(`${m.x},${m.y}`)!;
          const pose = { quarterTurnsCCW: m.tile.quarterTurnsCCW as 0 | 1 | 2 | 3, flipped: !!m.tile.flipped };
          const posed = posePorts(SINGLE_TILE_PORTS.skim_pipe, pose);
          expect(sorted(posed.ins), `${label} ins`).toEqual(sorted(byRole(expectedPorts, "input")));
          expect(sorted(posed.outs), `${label} outs`).toEqual(sorted(byRole(expectedPorts, "output")));
          expect(worldSide(m.tile, "E"), `${label} primary E`).toBe(wantPrimary);
          expect(worldSide(m.tile, "S"), `${label} skim S`).toBe(wantSkim);

          if (defId === "pingpong_shuttle" || defId === "enemy_pingpong_shuttle") {
            expect([...mapped.cells.values()].every((c) => !c.fallback), `${label} all modeled`).toBe(true);
            expect(new Set(mapped.tiles.map((t) => t.assetId)), `${label} assets`).toEqual(new Set(["shuttle_2x", "skim_pipe", "elbow_pipe"]));
          }
        }
      }
    }
  });
});

describe("piecePortArrows", () => {
  it("emits zero arrows for pure bidirectional single-cell and welded pieces", () => {
    for (const defId of ["straight_pipe", "elbow_pipe", "booster_coil", "momentum_elbow", "boost_elbow"]) {
      const def = PIECE_DEFS[defId];
      if (!def) continue;
      for (const rotation of ROTATIONS) {
        const foot = getFootprint(def, 3, 3, rotation, false);
        expect(piecePortArrows(foot, "player"), `${defId} r=${rotation}`).toEqual([]);
      }
    }
  });

  it("emits inward/outward arrows on directional single-cell pieces", () => {
    const core = piecePortArrows(getFootprint(PIECE_DEFS.pulse_core, 2, 2, 0, false), "player");
    expect(core).toEqual([{ side: "player", x: 2, y: 2, dir: "N", role: "output" }]);

    const cannon = piecePortArrows(getFootprint(PIECE_DEFS.rail_cannon, 2, 2, 0, false), "player");
    expect(cannon).toEqual([{ side: "player", x: 2, y: 2, dir: "S", role: "input" }]);

    const splitter = piecePortArrows(getFootprint(PIECE_DEFS.splitter_wedge, 2, 2, 0, false), "player");
    expect(splitter.filter((a) => a.role === "input").length).toBe(1);
    expect(splitter.filter((a) => a.role === "output").length).toBe(2);

    const alt = piecePortArrows(getFootprint(PIECE_DEFS.alternator_gate, 2, 2, 0, false), "enemy");
    expect(alt.filter((a) => a.role === "input").length).toBe(1);
    expect(alt.filter((a) => a.role === "output").length).toBe(2);
    expect(alt.every((a) => a.side === "enemy")).toBe(true);
  });

  it("skips internal seams and propagates directionality across welded chains (boost_cannon, core_elbow, split_guard, resonator)", () => {
    // Boost Cannon: only external booster port is an input; internal seam to cannon gets no arrow
    const bc = piecePortArrows(getFootprint(PIECE_DEFS.boost_cannon, 2, 2, 0, false), "player");
    expect(bc).toHaveLength(1);
    expect(bc[0].role).toBe("input");

    // Core Elbow: only external elbow port is an output; internal seam from core gets no arrow
    const ce = piecePortArrows(getFootprint(PIECE_DEFS.core_elbow, 2, 2, 0, false), "player");
    expect(ce).toHaveLength(1);
    expect(ce[0].role).toBe("output");

    // Split Guard: 1 input + 1 open output (internal output into Aegis Clamp gets no arrow)
    const sg = piecePortArrows(getFootprint(PIECE_DEFS.split_guard, 2, 2, 0, false), "player");
    expect(sg.filter((a) => a.role === "input")).toHaveLength(1);
    expect(sg.filter((a) => a.role === "output")).toHaveLength(1);

    // Resonator: core output gets 1 outward arrow; bidirectional wings get 0 arrows
    const res = piecePortArrows(getFootprint(PIECE_DEFS.resonator, 2, 2, 0, false), "player");
    expect(res).toHaveLength(1);
    expect(res[0].role).toBe("output");
  });
});
