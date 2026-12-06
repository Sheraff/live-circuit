import { describe, expect, it } from "vitest";
import { DIRECTIONS, transformDir, transformOffset } from "../../engine/geometry";
import type { Rotation } from "../../engine/types";
import {
  BOARD_MARGIN, DUEL_GAP, advanceRoll, boardCenterZ, cellToWorld, clockwiseFromQuarterTurnsCCW, dualBoardHalfExtents, isCellInside, normalizeQuarterTurns,
  portSideDelta, quarterTurnsCCWFromClockwise, rollQuaternion, rotateCCW, tileFootprintCells, tileLocalDirToWorld, tileLocalToGrid, tileLocalToWorld,
  transformPortSide, worldToCell,
} from "./boardCoords";
import type { Quat } from "./boardCoords";
import type { BoardSide, BoardSize, PortSide } from "./types";

const SIZES: readonly BoardSize[] = [
  { width: 3, height: 3 },
  { width: 4, height: 4 },
  { width: 5, height: 4 },
  { width: 5, height: 5 },
  { width: 6, height: 5 },
];
const SIDES: readonly BoardSide[] = ["player", "enemy"];
const label = (s: BoardSize): string => `${s.width}x${s.height}`;

describe("cellToWorld <-> worldToCell", () => {
  for (const size of SIZES) {
    it(`round-trips every cell centre of a ${label(size)} duel`, () => {
      for (const side of SIDES) {
        for (let y = 0; y < size.height; y++) {
          for (let x = 0; x < size.width; x++) {
            const w = cellToWorld(size, side, x, y);
            const hit = worldToCell(size, w.x, w.z);
            expect(hit).not.toBeNull();
            expect(hit).toMatchObject({ side, x, y });
            expect(hit!.localX).toBeCloseTo(0, 12);
            expect(hit!.localY).toBeCloseTo(0, 12);
          }
        }
      }
    });

    it(`round-trips points inside the cells of a ${label(size)} duel (offsets, height)`, () => {
      const offsets = [-0.49, -0.25, 0, 0.3, 0.49];
      for (const side of SIDES) {
        for (let y = 0; y < size.height; y++) {
          for (let x = 0; x < size.width; x++) {
            for (const lx of offsets) {
              for (const ly of offsets) {
                const w = cellToWorld(size, side, x, y, lx, ly, 0.135);
                expect(w.y).toBe(0.135);
                const hit = worldToCell(size, w.x, w.z)!;
                expect(hit).toMatchObject({ side, x, y });
                expect(hit.localX).toBeCloseTo(lx, 9);
                expect(hit.localY).toBeCloseTo(ly, 9);
                // and back again from the hit
                const back = cellToWorld(size, hit.side, hit.x, hit.y, hit.localX, hit.localY);
                expect(back.x).toBeCloseTo(w.x, 9);
                expect(back.z).toBeCloseTo(w.z, 9);
              }
            }
          }
        }
      }
    });

    it(`centres a ${label(size)} grid on X and keeps cells one unit apart`, () => {
      const first = cellToWorld(size, "player", 0, 0), last = cellToWorld(size, "player", size.width - 1, size.height - 1);
      expect(first.x + last.x).toBeCloseTo(0, 12);
      expect(last.x - first.x).toBeCloseTo(size.width - 1, 12);
      expect(last.z - first.z).toBeCloseTo(size.height - 1, 12);
      // +x is east, +y (grid) is south = +Z
      expect(cellToWorld(size, "enemy", 1, 0).x - cellToWorld(size, "enemy", 0, 0).x).toBeCloseTo(1, 12);
      expect(cellToWorld(size, "enemy", 0, 1).z - cellToWorld(size, "enemy", 0, 0).z).toBeCloseTo(1, 12);
    });
  }

  it("returns null off the grids", () => {
    for (const size of SIZES) {
      expect(worldToCell(size, 0, 0)).toBeNull(); // the lane
      expect(worldToCell(size, size.width / 2 + 0.01, boardCenterZ(size, "player"))).toBeNull(); // east of the grid
      expect(worldToCell(size, -size.width / 2 - 0.01, boardCenterZ(size, "enemy"))).toBeNull(); // west of the grid
      expect(worldToCell(size, 0, size.height + DUEL_GAP / 2 + 0.01)).toBeNull(); // south of the player's grid
      expect(worldToCell(size, 0, -(size.height + DUEL_GAP / 2 + 0.01))).toBeNull(); // north of the enemy's grid
    }
  });

  it("knows which cells are on a board", () => {
    const size = { width: 5, height: 4 };
    expect(isCellInside(size, 0, 0)).toBe(true);
    expect(isCellInside(size, 4, 3)).toBe(true);
    expect(isCellInside(size, 5, 3)).toBe(false);
    expect(isCellInside(size, 4, 4)).toBe(false);
    expect(isCellInside(size, -1, 0)).toBe(false);
    expect(isCellInside(size, 1.5, 0)).toBe(false);
  });
});

describe("lane separation", () => {
  for (const size of SIZES) {
    it(`keeps the two ${label(size)} grids DUEL_GAP apart, mirrored about the lane`, () => {
      expect(DUEL_GAP).toBeCloseTo(0.54, 12);
      expect(boardCenterZ(size, "player")).toBeCloseTo(size.height / 2 + DUEL_GAP / 2, 12);
      expect(boardCenterZ(size, "enemy")).toBeCloseTo(-boardCenterZ(size, "player"), 12);
      // the rows that face each other across the lane: the enemy's last row, the player's first
      const enemyEdge = cellToWorld(size, "enemy", 0, size.height - 1, 0, 0.5).z;
      const playerEdge = cellToWorld(size, "player", 0, 0, 0, -0.5).z;
      expect(enemyEdge).toBeCloseTo(-DUEL_GAP / 2, 12);
      expect(playerEdge).toBeCloseTo(DUEL_GAP / 2, 12);
      expect(playerEdge - enemyEdge).toBeCloseTo(DUEL_GAP, 12);
      // enemy north (-Z), player south (+Z); the lane itself belongs to neither
      for (let y = 0; y < size.height; y++) {
        expect(cellToWorld(size, "enemy", 0, y).z).toBeLessThan(-DUEL_GAP / 2);
        expect(cellToWorld(size, "player", 0, y).z).toBeGreaterThan(DUEL_GAP / 2);
      }
      for (const z of [-DUEL_GAP / 2 + 0.001, 0, DUEL_GAP / 2 - 0.001]) expect(worldToCell(size, 0.25, z)).toBeNull();
      expect(worldToCell(size, 0.25, DUEL_GAP / 2 + 0.001)).toMatchObject({ side: "player", y: 0 });
      expect(worldToCell(size, 0.25, -DUEL_GAP / 2 - 0.001)).toMatchObject({ side: "enemy", y: size.height - 1 });
    });

    it(`sizes the rectangle that holds both ${label(size)} slabs`, () => {
      const { halfX, halfZ } = dualBoardHalfExtents(size);
      expect(halfX).toBeCloseTo(size.width / 2 + BOARD_MARGIN, 12);
      expect(halfZ).toBeCloseTo(size.height + DUEL_GAP / 2 + BOARD_MARGIN, 12);
    });
  }
});

describe("rotation / flip transforms", () => {
  it("normalises quarter turns and converts clockwise <-> counter-clockwise", () => {
    expect([0, 1, 2, 3, 4, 5, -1, -2, -5].map(normalizeQuarterTurns)).toEqual([0, 1, 2, 3, 0, 1, 3, 2, 3]);
    expect([0, 1, 2, 3].map(quarterTurnsCCWFromClockwise)).toEqual([0, 3, 2, 1]);
    for (const r of [0, 1, 2, 3]) {
      expect(quarterTurnsCCWFromClockwise(r)).toBe((4 - r) % 4);
      expect(clockwiseFromQuarterTurnsCCW(quarterTurnsCCWFromClockwise(r))).toBe(r);
    }
  });

  it("turns tile-frame vectors counter-clockwise seen from above (E -> N -> W -> S)", () => {
    expect(rotateCCW(1, 0, 0)).toEqual([1, 0]);
    expect(rotateCCW(1, 0, 1)).toEqual([0, 1]); // east -> north
    expect(rotateCCW(1, 0, 2)).toEqual([-1, 0]);
    expect(rotateCCW(1, 0, 3)).toEqual([0, -1]);
    expect(rotateCCW(0.3, -0.2, 1)).toEqual([0.2, 0.3]);
    for (let q = 0; q < 4; q++) {
      const [x, y] = rotateCCW(...rotateCCW(0.37, -0.11, q), 4 - q);
      expect(x).toBeCloseTo(0.37, 12);
      expect(y).toBeCloseTo(-0.11, 12);
    }
  });

  it("maps the tile frame (y north) onto the grid (y south), mirror first, then the turn", () => {
    expect(tileLocalToGrid(0, 1, 0)).toEqual({ dx: 0, dy: -1 }); // tile north = one row up
    expect(tileLocalToGrid(1, 0, 0)).toEqual({ dx: 1, dy: 0 });
    expect(tileLocalToGrid(1, 0, 1)).toEqual({ dx: 0, dy: -1 }); // a CCW quarter turn takes east to north
    expect(tileLocalToGrid(1, 0, 0, true)).toEqual({ dx: -1, dy: 0 }); // the mirror swaps east and west ...
    expect(tileLocalToGrid(0, 1, 0, true)).toEqual({ dx: 0, dy: -1 }); // ... and leaves north alone
    expect(tileLocalToGrid(1, 0, 1, true)).toEqual({ dx: 0, dy: 1 }); // mirrored east (= west), then turned: south
  });

  it("agrees with the 2D engine's pose transform for every rotation and flip", () => {
    const offsets: [number, number][] = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [2, 1], [-1, 2], [1, -2]];
    for (const flipped of [false, true]) {
      for (const rotation of [0, 1, 2, 3] as Rotation[]) {
        const q = quarterTurnsCCWFromClockwise(rotation);
        for (const [dx, dy] of offsets) {
          // the engine's local frame counts y SOUTH; a tile's own frame counts y NORTH
          expect(tileLocalToGrid(dx, -dy, q, flipped)).toEqual(transformOffset(dx, dy, rotation, flipped));
        }
        for (const dir of DIRECTIONS) expect(transformPortSide(dir, q, flipped)).toBe(transformDir(dir, rotation, flipped));
      }
    }
  });

  it("moves ports with the pose", () => {
    const turned: Record<PortSide, PortSide> = { E: "N", N: "W", W: "S", S: "E" };
    for (const side of ["N", "E", "S", "W"] as PortSide[]) {
      expect(transformPortSide(side, 0)).toBe(side);
      expect(transformPortSide(side, 1)).toBe(turned[side]);
      expect(transformPortSide(side, 4)).toBe(side);
      // a port's grid step is where its side faces
      const local = side === "E" ? [1, 0] : side === "W" ? [-1, 0] : side === "N" ? [0, 1] : [0, -1];
      for (const flipped of [false, true]) {
        for (let q = 0; q < 4; q++) expect(tileLocalToGrid(local[0], local[1], q, flipped)).toEqual(portSideDelta(transformPortSide(side, q, flipped)));
      }
    }
    expect(transformPortSide("E", 0, true)).toBe("W");
    expect(transformPortSide("W", 0, true)).toBe("E");
    expect(transformPortSide("N", 0, true)).toBe("N");
    expect(transformPortSide("E", 1, true)).toBe("S");
    expect(portSideDelta("N")).toEqual({ dx: 0, dy: -1 });
    expect(portSideDelta("S")).toEqual({ dx: 0, dy: 1 });
  });

  it("is a rigid pose: a flip has determinant -1, a turn +1", () => {
    for (const flipped of [false, true]) {
      for (let q = 0; q < 4; q++) {
        const e = tileLocalDirToWorld({ quarterTurnsCCW: q, flipped }, 1, 0), n = tileLocalDirToWorld({ quarterTurnsCCW: q, flipped }, 0, 1);
        expect(Math.hypot(e.x, e.z)).toBeCloseTo(1, 12);
        expect(e.x * n.x + e.z * n.z).toBeCloseTo(0, 12);
        // tile (east, north) -> world (x, z): north is -Z, so an unmirrored pose has e x n = -1 in (x, z)
        expect(e.x * n.z - e.z * n.x).toBeCloseTo(flipped ? 1 : -1, 12);
      }
    }
  });

  for (const size of SIZES) {
    it(`places tile-frame points of a posed tile in the world (${label(size)})`, () => {
      for (const side of SIDES) {
        const pose = { side, x: size.width - 1, y: size.height - 2, quarterTurnsCCW: 0 };
        const centre = cellToWorld(size, side, pose.x, pose.y);
        expect(tileLocalToWorld(size, pose, 0, 0)).toEqual(centre);
        // the east port, half a cell out, at rail height
        expect(tileLocalToWorld(size, pose, 0.5, 0, 0.114)).toEqual({ x: centre.x + 0.5, y: 0.114, z: centre.z });
        // north in the tile frame is -Z
        expect(tileLocalToWorld(size, pose, 0, 0.5).z).toBeCloseTo(centre.z - 0.5, 12);
        // one CCW quarter turn: the east port now faces north
        const turned = tileLocalToWorld(size, { ...pose, quarterTurnsCCW: 1 }, 0.5, 0);
        expect(turned.x).toBeCloseTo(centre.x, 12);
        expect(turned.z).toBeCloseTo(centre.z - 0.5, 12);
        // mirrored: the east port faces west
        expect(tileLocalToWorld(size, { ...pose, flipped: true }, 0.5, 0).x).toBeCloseTo(centre.x - 0.5, 12);
        // every pose keeps a point of the tile inside its own cell
        for (const flipped of [false, true]) {
          for (let q = 0; q < 4; q++) {
            const p = tileLocalToWorld(size, { ...pose, quarterTurnsCCW: q, flipped }, 0.31, -0.42);
            expect(worldToCell(size, p.x, p.z)).toMatchObject({ side, x: pose.x, y: pose.y });
          }
        }
      }
    });
  }

  it("lays out the footprint of multi-cell pieces", () => {
    const strip: [number, number][] = [[-1, 0], [0, 0], [1, 0]]; // a 3 x 1 piece (the Resonator), origin in the middle
    const key = (cells: { x: number; y: number }[]): string[] => cells.map((c) => `${c.x},${c.y}`).sort();
    expect(tileFootprintCells({ x: 2, y: 3, quarterTurnsCCW: 0 })).toEqual([{ x: 2, y: 3 }]);
    expect(key(tileFootprintCells({ x: 2, y: 3, quarterTurnsCCW: 0 }, strip))).toEqual(["1,3", "2,3", "3,3"]);
    expect(key(tileFootprintCells({ x: 2, y: 3, quarterTurnsCCW: 1 }, strip))).toEqual(["2,2", "2,3", "2,4"]);
    expect(key(tileFootprintCells({ x: 2, y: 3, quarterTurnsCCW: 2, flipped: true }, strip))).toEqual(["1,3", "2,3", "3,3"]);
    // a 2 x 1 piece whose second cell lies north of its origin (j counts north = one row up)
    const pair: [number, number][] = [[0, 0], [0, 1]];
    expect(tileFootprintCells({ x: 1, y: 1, quarterTurnsCCW: 0 }, pair)).toEqual([{ x: 1, y: 1 }, { x: 1, y: 0 }]);
    expect(tileFootprintCells({ x: 1, y: 1, quarterTurnsCCW: 1 }, pair)).toEqual([{ x: 1, y: 1 }, { x: 0, y: 1 }]); // north -> west
    expect(tileFootprintCells({ x: 1, y: 1, quarterTurnsCCW: 3 }, pair)).toEqual([{ x: 1, y: 1 }, { x: 2, y: 1 }]); // north -> east
    expect(tileFootprintCells({ x: 1, y: 1, quarterTurnsCCW: 3, flipped: true }, pair)).toEqual([{ x: 1, y: 1 }, { x: 2, y: 1 }]);
    // an L of three cells: the mirror swaps its foot to the other side
    const ell: [number, number][] = [[0, 0], [0, 1], [1, 0]];
    expect(key(tileFootprintCells({ x: 2, y: 2, quarterTurnsCCW: 0 }, ell))).toEqual(["2,1", "2,2", "3,2"]);
    expect(key(tileFootprintCells({ x: 2, y: 2, quarterTurnsCCW: 0, flipped: true }, ell))).toEqual(["1,2", "2,1", "2,2"]);
  });
});

describe("rolling", () => {
  const R = 0.05;
  const rotate = (q: Quat, v: [number, number, number]): [number, number, number] => {
    const [x, y, z, w] = q, [vx, vy, vz] = v;
    const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
    return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
  };

  it("rolls without slipping: a quarter of the circumference brings the top to the front", () => {
    const q = rollQuaternion(1, 0, (Math.PI / 2) * R, R); // east
    expect(Math.hypot(...q)).toBeCloseTo(1, 12);
    const top = rotate(q, [0, 1, 0]);
    expect(top[0]).toBeCloseTo(1, 9);
    expect(top[1]).toBeCloseTo(0, 9);
    expect(top[2]).toBeCloseTo(0, 9);
    const south = rotate(rollQuaternion(0, 2, (Math.PI / 2) * R, R), [0, 1, 0]); // (the heading need not be a unit vector)
    expect(south[2]).toBeCloseTo(1, 9);
    expect(south[0]).toBeCloseTo(0, 9);
  });

  it("integrates steps to the same orientation as one straight roll", () => {
    const q: Quat = [0, 0, 0, 1];
    for (let i = 0; i < 100; i++) advanceRoll(q, 0.003, 0.004, R);
    const whole = rollQuaternion(3, 4, 0.5, R);
    const dot = Math.abs(q[0] * whole[0] + q[1] * whole[1] + q[2] * whole[2] + q[3] * whole[3]);
    expect(dot).toBeCloseTo(1, 9);
  });

  it("stands still without a step or a radius", () => {
    expect(advanceRoll([0, 0, 0, 1], 0, 0, R)).toEqual([0, 0, 0, 1]);
    expect(advanceRoll([0, 0, 0, 1], 1, 0, 0)).toEqual([0, 0, 0, 1]);
    expect(rollQuaternion(0, 0, 1, R)).toEqual([0, 0, 0, 1]);
  });
});
