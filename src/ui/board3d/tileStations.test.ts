import { describe, expect, it } from "vitest";
import { PIECE_DEFS } from "../../content/pieces";
import { DIRECTIONS, OPPOSITE, getFootprint, getSkimmerConfig, transformDir } from "../../engine/geometry";
import type { BoardState, Direction, PlacedPiece, Rotation } from "../../engine/types";
import { KIT_SPEC, tileMeta } from "./assetMeta";
import { mapBoard } from "./pieceMapping";
import type { CellMapping } from "./pieceMapping";
import { CONVOY_MIN_GAP, cellRoute, convoyGap, moveAt, restPoint, restToRest, stationOf } from "./tileStations";
import type { CellRoute } from "./tileStations";

function piece(defId: string, x: number, y: number, rotation: Rotation, flipped = false, id = `${defId}@${x},${y}`): PlacedPiece {
  const def = PIECE_DEFS[defId];
  return {
    instanceId: id,
    defId,
    x,
    y,
    rotation,
    flipped,
    cellStates: def.cells.map(() => ({ orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 1, storedValue: 0, altIndex: 0, secondaryOrb: null })),
  };
}

function cellsOf(pieces: PlacedPiece[]): Map<string, CellMapping> {
  const board: BoardState = { width: 12, height: 12, pieces };
  return mapBoard("player", board, PIECE_DEFS).cells as Map<string, CellMapping>;
}

/** A tile-frame point of a placement at (4, 4), unturned and unmirrored, in grid space. */
const local = (lx: number, ly: number): { x: number; y: number } => ({ x: 4 + lx, y: 4 - ly });

describe("tileStations: the three rest stations", () => {
  it("classifies every kind", () => {
    expect(stationOf("splitter")).toBe("ENTRY");
    expect(stationOf("skimmer")).toBe("ENTRY");
    expect(stationOf("alternator")).toBe("ENTRY");
    expect(stationOf("shuttle_doubler")).toBe("EXIT");
    expect(stationOf("portal_out")).toBe("EXIT");
    for (const k of ["producer", "adder", "combiner", "accumulator", "conduit", "momentum", "harmonic", "resonator", "damage_sink", "shield_sink"] as const) {
      expect(stationOf(k), k).toBe("CENTER");
    }
  });

  it("Splitter: the orb parks on the entry rails, clear of the steel prow", () => {
    // splitter_wedge r1: input W.. use the model's own frame: the 3D splitter enters from its W side
    const cells = cellsOf([piece("splitter_wedge", 4, 4, 1)]);
    const m = cells.get("4,4")!;
    expect(m.assetId).toBe("splitter");
    expect(m.tile.quarterTurnsCCW).toBe(0);
    expect(m.tile.flipped).toBe(false);
    const r = cellRoute(m, "W", "N");
    expect(r.station).toBe("ENTRY");
    expect(r.restS).toBeCloseTo(0.17, 6);
    const p = restPoint(r), a = tileMeta("splitter").anchors;
    const tip = local(a.tip[0], a.tip[1]), hit = local(a.hit[0], a.hit[1]);
    const toTip = Math.hypot(p.x - tip.x, p.y - tip.y) - KIT_SPEC.marbleR;
    const toHit = Math.hypot(p.x - hit.x, p.y - hit.y) - KIT_SPEC.marbleR;
    expect(toTip).toBeGreaterThanOrEqual(0.08);
    expect(toHit).toBeGreaterThanOrEqual(0.04);
  });

  it("Skim Pipe: ENTRY rest clears the paring blade and both primary (W -> E) and skim (W -> S) routes are continuous across all 8 poses", () => {
    // Unturned model frame: skim_pipe r1 has in W, primary E, skim S (quarterTurnsCCW = 0, flipped = false)
    const baseCells = cellsOf([piece("skim_pipe", 4, 4, 1)]);
    const m0 = baseCells.get("4,4")!;
    expect(m0.assetId).toBe("skim_pipe");
    expect(m0.tile.quarterTurnsCCW).toBe(0);
    expect(m0.tile.flipped).toBe(false);

    const rPrim = cellRoute(m0, "W", "E");
    const rSkim = cellRoute(m0, "W", "S");
    expect(rPrim.model).toBe("path");
    expect(rSkim.model).toBe("branch1");
    expect(rPrim.station).toBe("ENTRY");
    expect(rSkim.station).toBe("ENTRY");
    expect(rPrim.restS).toBeCloseTo(0.17, 6);
    expect(rSkim.restS).toBeCloseTo(0.17, 6);
    expect(rPrim.length).toBeCloseTo(1.0, 5);
    expect(rSkim.length).toBeCloseTo(0.9751, 3);

    // Both branches share the exact entry rest point, clear of the blade tip and hit point
    const pPrim = restPoint(rPrim), pSkim = restPoint(rSkim);
    expect(Math.hypot(pPrim.x - pSkim.x, pPrim.y - pSkim.y)).toBeLessThan(1e-6);
    const a = tileMeta("skim_pipe").anchors;
    const tip = local(a.tip[0], a.tip[1]), hit = local(a.hit[0], a.hit[1]);
    const toTip = Math.hypot(pPrim.x - tip.x, pPrim.y - tip.y) - KIT_SPEC.marbleR;
    const toHit = Math.hypot(pPrim.x - hit.x, pPrim.y - hit.y) - KIT_SPEC.marbleR;
    expect(toTip).toBeGreaterThanOrEqual(0.19);
    expect(toHit).toBeGreaterThanOrEqual(0.16);

    // All 8 poses for player and enemy twins: endpoints land exactly on port seams
    const portCoord = (x: number, y: number, d: Direction): [number, number] =>
      d === "N" ? [x, y - 0.5] : d === "S" ? [x, y + 0.5] : d === "E" ? [x + 0.5, y] : [x - 0.5, y];
    for (const defId of ["skim_pipe", "enemy_skim_pipe"] as const) {
      for (const rot of [0, 1, 2, 3] as Rotation[]) {
        for (const flip of [false, true]) {
          const cells = cellsOf([piece(defId, 4, 4, rot, flip)]);
          const m = cells.get("4,4")!;
          expect(m.assetId).toBe("skim_pipe");
          const cfg = getSkimmerConfig(m.cellDef!);
          const inDir = m.ports.ins[0];
          const primaryDir = transformDir(cfg.primaryDir, rot, flip);
          const skimDir = transformDir(cfg.skimDir, rot, flip);
          const [ix, iy] = portCoord(4, 4, inDir);
          const [px, py] = portCoord(4, 4, primaryDir);
          const [sx, sy] = portCoord(4, 4, skimDir);

          const rp = cellRoute(m, inDir, primaryDir);
          const rs = cellRoute(m, inDir, skimDir);
          expect(rp.model).toBe("path");
          expect(rs.model).toBe("branch1");
          expect(Math.hypot(rp.pts[0].x - ix, rp.pts[0].y - iy)).toBeLessThan(1e-5);
          expect(Math.hypot(rp.pts[rp.pts.length - 1].x - px, rp.pts[rp.pts.length - 1].y - py)).toBeLessThan(1e-5);
          expect(Math.hypot(rs.pts[0].x - ix, rs.pts[0].y - iy)).toBeLessThan(1e-5);
          expect(Math.hypot(rs.pts[rs.pts.length - 1].x - sx, rs.pts[rs.pts.length - 1].y - sy)).toBeLessThan(1e-5);
        }
      }
    }
  });

  it("Alternator Gate: the orb parks outside the swing of the cam (~8 cm)", () => {
    const cells = cellsOf([piece("alternator_gate", 4, 4, 1)]); // in W, out E (straight) / S (turned)
    const m = cells.get("4,4")!;
    expect(m.assetId).toBe("alternator_gate");
    const a = tileMeta("alternator_gate").anchors;
    for (const out of m.ports.outs) {
      const r = cellRoute(m, m.ports.ins[0], out);
      expect(r.station).toBe("ENTRY");
      const p = restPoint(r), pivot = local(a.pivot[0], a.pivot[1]);
      const clearance = Math.hypot(p.x - pivot.x, p.y - pivot.y) - a.swingRadius - KIT_SPEC.marbleR;
      expect(clearance, out).toBeGreaterThanOrEqual(0.075);
    }
    // both lanes share the entry run: the rest does not depend on the way the orb will go
    const [o1, o2] = m.ports.outs;
    const p1 = restPoint(cellRoute(m, m.ports.ins[0], o1)), p2 = restPoint(cellRoute(m, m.ports.ins[0], o2));
    expect(Math.hypot(p1.x - p2.x, p1.y - p2.y)).toBeLessThan(1e-6);
  });

  it("Shuttle 2x: the grown orb parks past the carriage tunnel (~9 cm)", () => {
    const cells = cellsOf([piece("shuttle_doubler", 4, 4, 0)]);
    const a = tileMeta("shuttle_2x").anchors;
    for (const key of ["4,4", "5,4"]) {
      const m = cells.get(key)!;
      expect(m.assetId).toBe("shuttle_2x");
      const r = cellRoute(m, "S", "N");
      expect(r.station).toBe("EXIT");
      expect(r.length - r.restS).toBeCloseTo(0.15, 6);
      const p = restPoint(r);
      // the carriage sits over the lane centre: |track offset| past its half length
      const along = Math.abs(p.y - m.y);
      const clearance = along - a.head.hx - KIT_SPEC.marbleR * a.grow;
      expect(clearance, key).toBeGreaterThanOrEqual(0.085);
      // and the rest is on the exit side (north, toward the enemy)
      expect(p.y).toBeLessThan(m.y);
    }
  });

  it("CENTER: cores seat the orb in the dish, sinks in the cup, rails mid-track", () => {
    const cells = cellsOf([piece("pulse_core", 4, 4, 0), piece("rail_cannon", 6, 4, 0), piece("aegis_clamp", 8, 4, 0), piece("booster_coil", 4, 7, 0), piece("elbow_pipe", 6, 7, 0)]);
    const core = cellRoute(cells.get("4,4")!, null, "N");
    expect(core.seat).toBe("dish");
    expect(core.seatZ).toBeCloseTo(tileMeta("pulse_core").anchors.marbleRest[2], 6);
    const cp = restPoint(core);
    expect(Math.hypot(cp.x - 4, cp.y - 4)).toBeLessThan(0.01);
    for (const key of ["6,4", "8,4"]) {
      const sink = cellRoute(cells.get(key)!, "S", null);
      expect(sink.seat).toBe("cup");
      expect(sink.restS).toBeGreaterThan(0.4);
      expect(sink.restS).toBeLessThan(0.5);
    }
    const coil = cellRoute(cells.get("4,7")!, "S", "N");
    expect(coil.restS).toBeCloseTo(coil.length / 2, 6);
    const elbow = cellRoute(cells.get("6,7")!, "S", "E");
    expect(elbow.restS).toBeCloseTo(elbow.length / 2, 6);
  });

  it("Combiner & Capacitor: both input ports route continuously through center to exit", () => {
    const portCoord = (x: number, y: number, d: Direction): [number, number] =>
      d === "N" ? [x, y - 0.5] : d === "S" ? [x, y + 0.5] : d === "E" ? [x + 0.5, y] : [x - 0.5, y];

    for (const [defId, expectedAsset] of [["combiner", "combiner"], ["capacitor", "capacitor"]] as const) {
      for (const rot of [0, 1, 2, 3] as Rotation[]) {
        for (const flip of [false, true]) {
          const cells = cellsOf([piece(defId, 4, 4, rot, flip)]);
          const m = cells.get("4,4")!;
          expect(m.assetId).toBe(expectedAsset);
          expect(m.ports.ins.length).toBe(2);
          expect(m.ports.outs.length).toBe(1);
          const outDir = m.ports.outs[0];
          const [ex, ey] = portCoord(4, 4, outDir);

          for (const inDir of m.ports.ins) {
            const r = cellRoute(m, inDir, outDir);
            expect(r.station).toBe("CENTER");
            expect(r.length).toBeCloseTo(1.0, 5);
            expect(r.restS).toBeCloseTo(0.5, 5);
            const [ix, iy] = portCoord(4, 4, inDir);
            const start = r.pts[0], end = r.pts[r.pts.length - 1], rest = restPoint(r);
            expect(Math.hypot(start.x - ix, start.y - iy), `${defId} r${rot}${flip ? "~" : ""} in ${inDir} start`).toBeLessThan(1e-5);
            expect(Math.hypot(rest.x - 4, rest.y - 4), `${defId} r${rot}${flip ? "~" : ""} in ${inDir} center`).toBeLessThan(1e-5);
            expect(Math.hypot(end.x - ex, end.y - ey), `${defId} r${rot}${flip ? "~" : ""} in ${inDir} exit`).toBeLessThan(1e-5);
            if (expectedAsset === "combiner") {
              expect(r.tube?.axisZ).toBeCloseTo(tileMeta("combiner").anchors.axisZ, 6);
            } else {
              expect(r.tube).toBeNull();
            }
          }
        }
      }
    }
  });

  it("routes are continuous across every port seam", () => {
    const cells = cellsOf([piece("straight_pipe", 4, 6, 0), piece("alternator_gate", 4, 5, 0), piece("splitter_wedge", 4, 4, 0), piece("elbow_pipe", 3, 4, 3)]);
    const a = cellRoute(cells.get("4,6")!, "S", "N"), b = cellRoute(cells.get("4,5")!, "S", "N"), c = cellRoute(cells.get("4,4")!, "S", "W");
    const end = (r: CellRoute) => r.pts[r.pts.length - 1];
    expect(Math.hypot(end(a).x - b.pts[0].x, end(a).y - b.pts[0].y)).toBeLessThan(1e-6);
    expect(Math.hypot(end(b).x - c.pts[0].x, end(b).y - c.pts[0].y)).toBeLessThan(1e-6);
    expect(end(c).x).toBeCloseTo(3.5, 6); // the splitter's W branch ends on the W port
  });

  it("Momentum Rail: bidirectional forward & reversed routes across all 8 poses have length 1 and restS 0.5", () => {
    const portCoord = (x: number, y: number, d: Direction): [number, number] =>
      d === "N" ? [x, y - 0.5] : d === "S" ? [x, y + 0.5] : d === "E" ? [x + 0.5, y] : [x - 0.5, y];

    for (const defId of ["momentum_straight", "enemy_momentum_straight"] as const) {
      for (const rot of [0, 1, 2, 3] as Rotation[]) {
        for (const flip of [false, true]) {
          const cells = cellsOf([piece(defId, 4, 4, rot, flip)]);
          const m = cells.get("4,4")!;
          expect(m.assetId).toBe("momentum_rail");
          const fwdIn = m.ports.ins[0], fwdOut = m.ports.outs[0];

          // Forward traversal
          const fwd = cellRoute(m, fwdIn, fwdOut);
          expect(fwd.model).toBe("path");
          expect(fwd.station).toBe("CENTER");
          expect(fwd.length).toBeCloseTo(1.0, 5);
          expect(fwd.restS).toBeCloseTo(0.5, 5);
          const [fix, fiy] = portCoord(4, 4, fwdIn), [fox, foy] = portCoord(4, 4, fwdOut);
          expect(Math.hypot(fwd.pts[0].x - fix, fwd.pts[0].y - fiy)).toBeLessThan(1e-5);
          expect(Math.hypot(fwd.pts[fwd.pts.length - 1].x - fox, fwd.pts[fwd.pts.length - 1].y - foy)).toBeLessThan(1e-5);

          // Reversed traversal (entering through canonical output, exiting through canonical input)
          const rev = cellRoute(m, fwdOut, fwdIn);
          expect(rev.model).toBe("path");
          expect(rev.station).toBe("CENTER");
          expect(rev.length).toBeCloseTo(1.0, 5);
          expect(rev.restS).toBeCloseTo(0.5, 5);
          expect(Math.hypot(rev.pts[0].x - fox, rev.pts[0].y - foy)).toBeLessThan(1e-5);
          expect(Math.hypot(rev.pts[rev.pts.length - 1].x - fix, rev.pts[rev.pts.length - 1].y - fiy)).toBeLessThan(1e-5);
          const rest = restPoint(rev);
          expect(Math.hypot(rest.x - 4, rest.y - 4)).toBeLessThan(1e-5);
        }
      }
    }
  });

  it("Echo Frame: entry & exit caps have length 1, restS 0.5, and connect seamlessly across a socketed middle tile across all 8 poses", () => {
    const portCoord = (x: number, y: number, d: Direction): [number, number] =>
      d === "N" ? [x, y - 0.5] : d === "S" ? [x, y + 0.5] : d === "E" ? [x + 0.5, y] : [x - 0.5, y];

    for (const defId of ["echo_frame", "enemy_echo_frame"] as const) {
      for (const rot of [0, 1, 2, 3] as Rotation[]) {
        for (const flip of [false, true]) {
          const frame = piece(defId, 5, 5, rot, flip, "ef");
          const baseCells = cellsOf([frame]);
          const wIn = [...baseCells.values()].find((c) => c.kind === "wrapper_in")!;
          const wOut = [...baseCells.values()].find((c) => c.kind === "wrapper_out")!;
          const midX = (wIn.x + wOut.x) / 2;
          const midY = (wIn.y + wOut.y) / 2;
          // Slot a booster_coil directly into the open middle socket, aligned with the Echo Frame's flow
          const socketRot: Rotation = defId === "enemy_echo_frame" ? (((rot + 2) % 4) as Rotation) : rot;
          const cells = cellsOf([frame, piece("booster_coil", midX, midY, socketRot, flip, "sock")]);

          const mIn = cells.get(`${wIn.x},${wIn.y}`)!;
          const mSock = cells.get(`${midX},${midY}`)!;
          const mOut = cells.get(`${wOut.x},${wOut.y}`)!;
          expect(mIn.assetId).toBe("echo_frame");
          expect(mOut.assetId).toBe("echo_frame");
          expect(mSock.assetId).toBe("booster_coil");

          const inDir = mIn.ports.ins[0], outDir = mIn.ports.outs[0];
          const rIn = cellRoute(mIn, inDir, outDir);
          const rSock = cellRoute(mSock, inDir, outDir);
          const rOut = cellRoute(mOut, inDir, outDir);

          for (const [tag, r, cell] of [["entry", rIn, mIn], ["exit", rOut, mOut]] as const) {
            expect(r.model, `${defId} r${rot}${flip ? "~" : ""} ${tag}`).toBe("path");
            expect(r.station, `${defId} r${rot}${flip ? "~" : ""} ${tag}`).toBe("CENTER");
            expect(r.length, `${defId} r${rot}${flip ? "~" : ""} ${tag} length`).toBeCloseTo(1.0, 5);
            expect(r.restS, `${defId} r${rot}${flip ? "~" : ""} ${tag} restS`).toBeCloseTo(0.5, 5);
            const [ix, iy] = portCoord(cell.x, cell.y, inDir);
            const [ox, oy] = portCoord(cell.x, cell.y, outDir);
            expect(Math.hypot(r.pts[0].x - ix, r.pts[0].y - iy)).toBeLessThan(1e-5);
            expect(Math.hypot(r.pts[r.pts.length - 1].x - ox, r.pts[r.pts.length - 1].y - oy)).toBeLessThan(1e-5);
            const rp = restPoint(r);
            expect(Math.hypot(rp.x - cell.x, rp.y - cell.y)).toBeLessThan(1e-5);
          }

          // Continuous seams across entry -> socket -> exit
          const endIn = rIn.pts[rIn.pts.length - 1];
          const startSock = rSock.pts[0];
          const endSock = rSock.pts[rSock.pts.length - 1];
          const startOut = rOut.pts[0];
          expect(Math.hypot(endIn.x - startSock.x, endIn.y - startSock.y)).toBeLessThan(1e-6);
          expect(Math.hypot(endSock.x - startOut.x, endSock.y - startOut.y)).toBeLessThan(1e-6);
        }
      }
    }
  });
});

describe("tileStations: convoy spacing", () => {
  // A (4, 5) feeds B (4, 4) northwards; B passes on to C through `bOut`.
  const FEEDERS: [string, Rotation][] = [["straight_pipe", 0], ["booster_coil", 0], ["alternator_gate", 0], ["shuttle_doubler", 0], ["pulse_core", 0], ["heavy_core", 0]];
  const MIDDLES: [string, Rotation, boolean][] = [
    ["straight_pipe", 0, false], ["elbow_pipe", 0, false], ["elbow_pipe", 0, true], ["booster_coil", 0, false], ["alternator_gate", 0, false], ["alternator_gate", 0, true],
    ["splitter_wedge", 0, false], ["skim_pipe", 0, false], ["skim_pipe", 0, true], ["shuttle_doubler", 0, false], ["shuttle_doubler", 0, true], ["momentum_elbow", 0, false], ["momentum_elbow", 0, true],
    ["momentum_straight", 0, false], ["momentum_straight", 0, true],
    ["combiner", 0, false], ["combiner", 0, true], ["capacitor", 0, false], ["capacitor", 0, true],
  ];
  const RECEIVERS = ["straight_pipe", "splitter_wedge", "skim_pipe", "alternator_gate", "shuttle_doubler", "rail_cannon", "aegis_clamp", "booster_coil", "combiner", "capacitor"];

  /** A receiver posed so that its (first) input faces `from`, its footprint clear of `taken`. */
  function receiver(defId: string, x: number, y: number, inSide: Direction, taken: Set<string>): PlacedPiece | null {
    const def = PIECE_DEFS[defId];
    for (const flipped of [false, true]) {
      for (const rotation of [0, 1, 2, 3] as Rotation[]) {
        const foot = getFootprint(def, x, y, rotation, flipped);
        const own = foot.find((c) => c.x === x && c.y === y)!;
        if (own.ports[inSide] !== "input") continue;
        if (foot.some((c) => taken.has(`${c.x},${c.y}`))) continue;
        return piece(defId, x, y, rotation, flipped, "C");
      }
    }
    return null;
  }

  it("rest -> rest moves of a convoy never come closer than 0.30 through u in [0, 1]", () => {
    let pairs = 0;
    for (const [aId, aRot] of FEEDERS) {
      for (const [bId, bRot, bFlip] of MIDDLES) {
        const A = piece(aId, 4, 5, aRot, false, "A"), B = piece(bId, 4, 4, bRot, bFlip, "B");
        const taken = new Set<string>();
        for (const p of [A, B]) for (const c of getFootprint(PIECE_DEFS[p.defId], p.x, p.y, p.rotation, !!p.flipped)) taken.add(`${c.x},${c.y}`);
        if (taken.size !== PIECE_DEFS[aId].cells.length + PIECE_DEFS[bId].cells.length) continue; // overlap
        const bCells = cellsOf([A, B]);
        const mA = bCells.get("4,5")!, mB = bCells.get("4,4")!;
        if (!mA.ports.outs.includes("N") || !mB.ports.ins.includes("S")) continue;
        for (const bOut of mB.ports.outs) {
          const d = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[bOut];
          const cx = 4 + d[0], cy = 4 + d[1];
          for (const cId of RECEIVERS) {
            const C = receiver(cId, cx, cy, OPPOSITE[bOut], taken);
            if (!C) continue;
            const cells = cellsOf([A, B, C]);
            const mC = cells.get(`${cx},${cy}`)!;
            const rA = cellRoute(cells.get("4,5")!, null, "N");
            const rB1 = cellRoute(cells.get("4,4")!, "S", bOut);
            const rB0 = cellRoute(cells.get("4,4")!, "S", bOut);
            const rC = cellRoute(mC, OPPOSITE[bOut], mC.ports.outs[0] ?? null);
            const lead = restToRest(rB0, rC), trail = restToRest(rA, rB1);
            for (let i = 0; i <= 100; i++) {
              const u = i / 100;
              const p = moveAt(lead, u * lead.length), q = moveAt(trail, u * trail.length);
              const gap = Math.hypot(p.x - q.x, p.y - q.y);
              expect(gap, `${aId} -> ${bId}${bFlip ? "~" : ""} -${bOut}-> ${cId} @ u=${u}`).toBeGreaterThanOrEqual(CONVOY_MIN_GAP);
            }
            pairs++;
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(100);
  });

  it("every ENTRY / CENTER / EXIT pair keeps a track gap >= 0.30", () => {
    const cells = cellsOf([piece("splitter_wedge", 2, 2, 0), piece("alternator_gate", 4, 2, 0), piece("shuttle_doubler", 6, 2, 0), piece("straight_pipe", 2, 5, 0), piece("elbow_pipe", 4, 5, 0), piece("booster_coil", 6, 5, 0)]);
    const routes: CellRoute[] = [];
    for (const m of cells.values()) for (const out of m.ports.outs) routes.push(cellRoute(m, m.ports.ins[0] ?? null, out));
    for (const behind of routes) for (const ahead of routes) expect(convoyGap(ahead, behind)).toBeGreaterThanOrEqual(CONVOY_MIN_GAP);
    expect(new Set(routes.map((r) => r.station))).toEqual(new Set(["ENTRY", "CENTER", "EXIT"]));
    expect(DIRECTIONS.length).toBe(4);
  });
});
