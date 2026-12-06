// Pure coordinate helpers of the 3D board (no three.js, no DOM): grid cells <-> world, tile poses.
//
//   world   three.js space: +X east, +Y up, +Z south; one cell is one unit; the lane centre is the origin
//   grid    `(x, y)`, x west -> east, y north -> south, as `src/engine/` counts cells
//   boards  enemy north (-Z), its row `height - 1` on the lane; player south (+Z), its row 0 on the lane
//   tile    a tile's own (Blender) frame: +x east, +y NORTH, +z up. Its metadata JSON is in this frame
//   pose    mirror east <-> west in the tile frame (`flipped`), THEN `quarterTurnsCCW` quarter turns
//           counter-clockwise seen from above: the 2D engine's `(rotation, flipped)` with
//           `quarterTurnsCCW = (4 - rotation) % 4`
import type { BoardSide, BoardSize, PortSide } from "./types";

/** Distance between the two grids, frame line to frame line (compact engagement lane). */
export const DUEL_GAP = 0.54;
/** Slab edge -> engraved frame line (`blender/spec.py` BOARD_MARGIN). */
export const BOARD_MARGIN = 0.07;

export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

export interface TilePose {
  readonly side: BoardSide;
  readonly x: number;
  readonly y: number;
  readonly quarterTurnsCCW: number;
  readonly flipped?: boolean;
}

export interface CellHit {
  side: BoardSide;
  x: number;
  y: number;
  /** Offset from the cell centre, -0.5 .. 0.5 (+localX east, +localY south). */
  localX: number;
  localY: number;
}

/** World Z of the centre of a side's grid. */
export function boardCenterZ(size: BoardSize, side: BoardSide): number {
  const offset = size.height / 2 + DUEL_GAP / 2;
  return side === "player" ? offset : -offset;
}

/** Half extents of the rectangle that holds both slabs (their margins included). */
export function dualBoardHalfExtents(size: BoardSize): { halfX: number; halfZ: number } {
  return { halfX: size.width / 2 + BOARD_MARGIN, halfZ: size.height + DUEL_GAP / 2 + BOARD_MARGIN };
}

/**
 * World position of a point of a cell. `localX` / `localY` are offsets from the cell centre in cell
 * units (+localX east, +localY south); `worldY` is the height above the board's top face.
 */
export function cellToWorld(size: BoardSize, side: BoardSide, x: number, y: number, localX = 0, localY = 0, worldY = 0): WorldPoint {
  return {
    x: x - (size.width - 1) / 2 + localX,
    y: worldY,
    z: boardCenterZ(size, side) + y - (size.height - 1) / 2 + localY,
  };
}

/** The cell under a world point, or null when it is on neither grid (the lane, the table around). */
export function worldToCell(size: BoardSize, worldX: number, worldZ: number): CellHit | null {
  const fx = worldX + size.width / 2;
  if (fx < 0 || fx >= size.width) return null;
  const side: BoardSide = worldZ >= 0 ? "player" : "enemy";
  const fy = worldZ - boardCenterZ(size, side) + size.height / 2;
  if (fy < 0 || fy >= size.height) return null;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  return { side, x, y, localX: fx - x - 0.5, localY: fy - y - 0.5 };
}

export function isCellInside(size: BoardSize, x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < size.width && y < size.height;
}

// ---------------------------------------------------------------------------------------------
// poses
// ---------------------------------------------------------------------------------------------

export function normalizeQuarterTurns(q: number): 0 | 1 | 2 | 3 {
  return ((((Math.round(q) % 4) + 4) % 4) as 0 | 1 | 2 | 3);
}

/** The 2D engine turns clockwise (N -> E -> S -> W); the 3D board counts counter-clockwise turns. */
export function quarterTurnsCCWFromClockwise(rotation: number): 0 | 1 | 2 | 3 {
  return normalizeQuarterTurns(-rotation);
}

export function clockwiseFromQuarterTurnsCCW(quarterTurnsCCW: number): 0 | 1 | 2 | 3 {
  return normalizeQuarterTurns(-quarterTurnsCCW);
}

/** Rotates a tile-frame vector (x east, y north) by `q` quarter turns counter-clockwise. */
export function rotateCCW(x: number, y: number, q: number): [number, number] {
  switch (normalizeQuarterTurns(q)) {
    case 0:
      return [x, y];
    case 1:
      return [-y + 0, x];
    case 2:
      return [-x + 0, -y + 0];
    default:
      return [y, -x + 0];
  }
}

/**
 * A tile-frame vector (x east, y NORTH) of a posed tile, as a grid-aligned offset from the tile's
 * origin cell centre: `dx` east, `dy` SOUTH (so it adds straight onto cell coordinates).
 */
export function tileLocalToGrid(localX: number, localY: number, quarterTurnsCCW: number, flipped = false): { dx: number; dy: number } {
  const [rx, ry] = rotateCCW(flipped ? -localX : localX, localY, quarterTurnsCCW);
  return { dx: rx + 0, dy: -ry + 0 };
}

/** A point of a placed tile (tile frame: x east, y north, z up) in world space. */
export function tileLocalToWorld(size: BoardSize, pose: TilePose, localX: number, localY: number, localZ = 0): WorldPoint {
  const { dx, dy } = tileLocalToGrid(localX, localY, pose.quarterTurnsCCW, pose.flipped);
  return cellToWorld(size, pose.side, pose.x, pose.y, dx, dy, localZ);
}

/** A horizontal direction of a placed tile (tile frame) as a world direction `(x, z)`. */
export function tileLocalDirToWorld(pose: Pick<TilePose, "quarterTurnsCCW" | "flipped">, dirX: number, dirY: number): { x: number; z: number } {
  const { dx, dy } = tileLocalToGrid(dirX, dirY, pose.quarterTurnsCCW, pose.flipped);
  return { x: dx, z: dy };
}

const SIDES_CCW: readonly PortSide[] = ["E", "N", "W", "S"];

/** Where a port of the tile frame faces once the tile is posed. */
export function transformPortSide(side: PortSide, quarterTurnsCCW: number, flipped = false): PortSide {
  const mirrored: PortSide = flipped ? (side === "E" ? "W" : side === "W" ? "E" : side) : side;
  return SIDES_CCW[(SIDES_CCW.indexOf(mirrored) + normalizeQuarterTurns(quarterTurnsCCW)) % 4];
}

/** Grid step of a compass side: N is `y - 1`. */
export function portSideDelta(side: PortSide): { dx: number; dy: number } {
  return side === "E" ? { dx: 1, dy: 0 } : side === "W" ? { dx: -1, dy: 0 } : side === "N" ? { dx: 0, dy: -1 } : { dx: 0, dy: 1 };
}

/**
 * The grid cells a posed tile stands on. `cells` are the piece's cells in its own frame
 * (`TileMeta.cells`: `[i, j]`, j north); a single-cell tile passes nothing.
 */
export function tileFootprintCells(
  pose: Pick<TilePose, "x" | "y" | "quarterTurnsCCW" | "flipped">,
  cells?: readonly (readonly [number, number])[],
): { x: number; y: number }[] {
  return (cells && cells.length ? cells : [[0, 0] as const]).map(([i, j]) => {
    const { dx, dy } = tileLocalToGrid(i, j, pose.quarterTurnsCCW, pose.flipped);
    return { x: pose.x + Math.round(dx), y: pose.y + Math.round(dy) };
  });
}

// ---------------------------------------------------------------------------------------------
// rolling
// ---------------------------------------------------------------------------------------------

export type Quat = [number, number, number, number];

/**
 * Advances an orb's orientation `q` (`[x, y, z, w]`, mutated and returned) for a step `(dx, dz)` of its
 * centre over the ground, rolling without slipping on a radius `rollRadius` (for a marble on the kit's
 * rails: `marbleRideZ - railZ`). Integrate this along a path and pass the result as `Orb3D.quaternion`.
 */
export function advanceRoll(q: Quat, dx: number, dz: number, rollRadius: number): Quat {
  const d = Math.hypot(dx, dz);
  if (d < 1e-9 || !(rollRadius > 0)) return q;
  // axis = up x travel
  const half = d / rollRadius / 2, s = Math.sin(half) / d;
  const ax = dz * s, az = -dx * s, aw = Math.cos(half);
  const [bx, by, bz, bw] = q;
  // q = dq * q (ay = 0)
  q[0] = ax * bw + aw * bx - az * by;
  q[1] = aw * by + az * bx - ax * bz;
  q[2] = aw * bz + az * bw + ax * by;
  q[3] = aw * bw - ax * bx - az * bz;
  return q;
}

/** Orientation of an orb that has rolled `distance` straight along the heading `(headingX, headingZ)`. */
export function rollQuaternion(headingX: number, headingZ: number, distance: number, rollRadius: number): Quat {
  const len = Math.hypot(headingX, headingZ);
  if (len < 1e-9) return [0, 0, 0, 1];
  return advanceRoll([0, 0, 0, 1], (headingX / len) * distance, (headingZ / len) * distance, rollRadius);
}
