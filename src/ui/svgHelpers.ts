import {
  canEnterPort,
  cellKey,
  crossoverLaneForEntry,
  DEFAULT_CROSSOVER,
  DEFAULT_SKIMMER,
  DIRECTIONS,
  DIR_DELTA,
  getAlternatorOutputs,
  getBidirectionalExit,
  getCrossoverConfig,
  getPortalChannel,
  getResonatorWings,
  getSkimmerConfig,
  getSplitterOutputs,
  isBidirectionalCell,
  opposite,
  transformDir,
} from "../engine/geometry";
import { getBoardCellMap } from "../engine/simulation";
import type { BoardCellRef } from "../engine/simulation";
import type {
  BoardState,
  CrossoverLaneId,
  Direction,
  DirectionPair,
  PieceCellDef,
  PieceDefs,
  Ports,
  Rotation,
  Side,
  TickEvent,
  TickResult,
  TileKind,
} from "../engine/types";
import type { CellEcho } from "./uiTypes";

// ---------------------------------------------------------------------------
// Shared Cutting-Mat / Engagement Bus Coordinate System (Zero-Superposition)
// ---------------------------------------------------------------------------

/** Size of one board cell in SVG user units. */
export const CELL_SIZE = 100;

/** Crisp seam gutter between adjacent cells in SVG user units. */
export const GUTTER = 6;

/** Distance between consecutive cell origins (`CELL_SIZE + GUTTER`). */
export const CELL_STRIDE = CELL_SIZE + GUTTER;

/** Outer cutting-mat padding (shared horizontally with EngagementBus). */
export const BOARD_PAD = 12;
export const BOARD_PAD_LEFT = BOARD_PAD;
export const BOARD_PAD_RIGHT = BOARD_PAD;
export const BOARD_PAD_TOP = BOARD_PAD;
export const BOARD_PAD_BOTTOM = BOARD_PAD;

/** Height of the slim column-aligned EngagementBus SVG in user units. */
export const BUS_HEIGHT = 36;

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function boardSvgWidth(cols: number): number {
  return BOARD_PAD * 2 + cols * CELL_SIZE + Math.max(0, cols - 1) * GUTTER;
}

export function boardSvgHeight(rows: number): number {
  return BOARD_PAD * 2 + rows * CELL_SIZE + Math.max(0, rows - 1) * GUTTER;
}

export function boardViewBox(cols: number, rows: number): { width: number; height: number; viewBox: string } {
  const width = boardSvgWidth(cols);
  const height = boardSvgHeight(rows);
  return { width, height, viewBox: `0 0 ${width} ${height}` };
}

export function busViewBox(cols: number): { width: number; height: number; viewBox: string } {
  const width = boardSvgWidth(cols);
  return { width, height: BUS_HEIGHT, viewBox: `0 0 ${width} ${BUS_HEIGHT}` };
}

/** Top-left corner of cell `(cx, cy)` in board SVG coordinates. */
export function cellOrigin(cx: number, cy: number): Point {
  return {
    x: BOARD_PAD + cx * CELL_STRIDE,
    y: BOARD_PAD + cy * CELL_STRIDE,
  };
}

/** Center of cell `(cx, cy)` in board SVG coordinates. */
export function cellCenter(cx: number, cy: number): Point {
  return {
    x: BOARD_PAD + cx * CELL_STRIDE + CELL_SIZE / 2,
    y: BOARD_PAD + cy * CELL_STRIDE + CELL_SIZE / 2,
  };
}

/** Horizontal center of column `col`, identical across both boards and EngagementBus. */
export function columnCenterX(col: number): number {
  return BOARD_PAD + col * CELL_STRIDE + CELL_SIZE / 2;
}

/** Exact point on the outer edge of cell `(cx, cy)` facing `dir`. */
export function cellBorderPoint(cx: number, cy: number, dir: Direction): Point {
  const c = cellCenter(cx, cy);
  const d = DIR_DELTA[dir];
  const half = CELL_SIZE / 2;
  return {
    x: c.x + d.dx * half,
    y: c.y + d.dy * half,
  };
}

/** Maps an SVG-space coordinate back to a board cell `(x, y)` or `null` if outside the grid. */
export function svgPointToCell(
  svgX: number,
  svgY: number,
  cols: number,
  rows: number,
): { x: number; y: number } | null {
  const relX = svgX - BOARD_PAD;
  const relY = svgY - BOARD_PAD;
  const gridW = cols * CELL_SIZE + Math.max(0, cols - 1) * GUTTER;
  const gridH = rows * CELL_SIZE + Math.max(0, rows - 1) * GUTTER;
  if (relX < 0 || relY < 0 || relX > gridW || relY > gridH) return null;
  const x = Math.min(cols - 1, Math.max(0, Math.floor((relX + GUTTER / 2) / CELL_STRIDE)));
  const y = Math.min(rows - 1, Math.max(0, Math.floor((relY + GUTTER / 2) / CELL_STRIDE)));
  return { x, y };
}

/** Direction vector rotation in degrees (0° = East, 90° = South, 180° = West, -90° = North). */
export function dirAngleDeg(dir: Direction): number {
  switch (dir) {
    case "E":
      return 0;
    case "S":
      return 90;
    case "W":
      return 180;
    case "N":
      return -90;
  }
}

// ---------------------------------------------------------------------------
// Merged Polyomino Ceramic Slab Outline (exact closed orthogonal path)
// ---------------------------------------------------------------------------

interface GridVertex {
  ix: number;
  iy: number;
}

interface DirectedGridEdge {
  from: GridVertex;
  to: GridVertex;
}

/**
 * Builds ONE unified closed SVG `<path>` around a connected polyomino, filling
 * internal gutters between adjacent cells of the same piece so multi-tile pieces
 * read unmistakably as a single solid ceramic slab with rounded corners.
 */
export function buildPolyominoSlabPath(
  cells: ReadonlyArray<{ x: number; y: number }>,
  originFn: (x: number, y: number) => Point = cellOrigin,
  cellSize = CELL_SIZE,
  gutter = GUTTER,
  cornerRadius = 7,
): string {
  if (cells.length === 0) return "";

  const cellSet = new Set(cells.map((c) => cellKey(c.x, c.y)));
  const rects: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];

  for (const c of cells) {
    const o = originFn(c.x, c.y);
    const x0 = Math.round(o.x * 100) / 100;
    const y0 = Math.round(o.y * 100) / 100;
    const x1 = Math.round((o.x + cellSize) * 100) / 100;
    const y1 = Math.round((o.y + cellSize) * 100) / 100;
    rects.push({ x0, y0, x1, y1 });

    const hasE = cellSet.has(cellKey(c.x + 1, c.y));
    const hasS = cellSet.has(cellKey(c.x, c.y + 1));
    const hasSE = cellSet.has(cellKey(c.x + 1, c.y + 1));

    if (hasE && gutter > 0) {
      rects.push({ x0: x1, y0, x1: Math.round((x1 + gutter) * 100) / 100, y1 });
    }
    if (hasS && gutter > 0) {
      rects.push({ x0, y0: y1, x1, y1: Math.round((y1 + gutter) * 100) / 100 });
    }
    if (hasE && hasS && hasSE && gutter > 0) {
      rects.push({
        x0: x1,
        y0: y1,
        x1: Math.round((x1 + gutter) * 100) / 100,
        y1: Math.round((y1 + gutter) * 100) / 100,
      });
    }
  }

  const xs = Array.from(new Set(rects.flatMap((r) => [r.x0, r.x1]))).sort((a, b) => a - b);
  const ys = Array.from(new Set(rects.flatMap((r) => [r.y0, r.y1]))).sort((a, b) => a - b);

  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx <= 0 || ny <= 0) return "";

  const filled: boolean[][] = Array.from({ length: ny }, () => Array<boolean>(nx).fill(false));
  for (let iy = 0; iy < ny; iy++) {
    const midY = (ys[iy] + ys[iy + 1]) / 2;
    for (let ix = 0; ix < nx; ix++) {
      const midX = (xs[ix] + xs[ix + 1]) / 2;
      for (const r of rects) {
        if (midX >= r.x0 && midX <= r.x1 && midY >= r.y0 && midY <= r.y1) {
          filled[iy][ix] = true;
          break;
        }
      }
    }
  }

  const isFilled = (ix: number, iy: number): boolean =>
    ix >= 0 && iy >= 0 && ix < nx && iy < ny && filled[iy][ix];

  const edgesByStart = new Map<string, DirectedGridEdge[]>();
  const vKey = (v: GridVertex): string => `${v.ix},${v.iy}`;
  const addEdge = (from: GridVertex, to: GridVertex) => {
    const k = vKey(from);
    const list = edgesByStart.get(k);
    if (list) list.push({ from, to });
    else edgesByStart.set(k, [{ from, to }]);
  };

  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      if (!filled[iy][ix]) continue;
      if (!isFilled(ix, iy - 1)) addEdge({ ix, iy }, { ix: ix + 1, iy });
      if (!isFilled(ix + 1, iy)) addEdge({ ix: ix + 1, iy }, { ix: ix + 1, iy: iy + 1 });
      if (!isFilled(ix, iy + 1)) addEdge({ ix: ix + 1, iy: iy + 1 }, { ix, iy: iy + 1 });
      if (!isFilled(ix - 1, iy)) addEdge({ ix, iy: iy + 1 }, { ix, iy });
    }
  }

  const loops: Point[][] = [];
  const usedEdge = new Set<DirectedGridEdge>();

  for (const list of edgesByStart.values()) {
    for (const startEdge of list) {
      if (usedEdge.has(startEdge)) continue;
      const loop: Point[] = [];
      let cur: DirectedGridEdge | undefined = startEdge;
      let guard = 0;

      while (cur && !usedEdge.has(cur) && guard++ < 512) {
        usedEdge.add(cur);
        loop.push({ x: xs[cur.from.ix], y: ys[cur.from.iy] });
        const nextList = edgesByStart.get(vKey(cur.to));
        if (!nextList) break;

        // Pick an unused outgoing edge; if multiple meet at a corner, turn right-most (CW)
        const candidates = nextList.filter((e) => !usedEdge.has(e));
        if (candidates.length === 0) break;
        if (candidates.length === 1) {
          cur = candidates[0];
        } else {
          const inDx = Math.sign(cur.to.ix - cur.from.ix);
          const inDy = Math.sign(cur.to.iy - cur.from.iy);
          // Right turn in screen space (y down): (dx, dy) -> (-dy, dx)
          const rightDx = -inDy;
          const rightDy = inDx;
          cur =
            candidates.find(
              (e) =>
                Math.sign(e.to.ix - e.from.ix) === rightDx &&
                Math.sign(e.to.iy - e.from.iy) === rightDy,
            ) ?? candidates[0];
        }
      }

      if (loop.length >= 3) {
        // Remove collinear intermediate vertices
        const simplified: Point[] = [];
        for (let i = 0; i < loop.length; i++) {
          const prev = loop[(i - 1 + loop.length) % loop.length];
          const curr = loop[i];
          const next = loop[(i + 1) % loop.length];
          const sameX = Math.abs(prev.x - curr.x) < 0.01 && Math.abs(curr.x - next.x) < 0.01;
          const sameY = Math.abs(prev.y - curr.y) < 0.01 && Math.abs(curr.y - next.y) < 0.01;
          if (!sameX && !sameY) simplified.push(curr);
        }
        if (simplified.length >= 3) loops.push(simplified);
      }
    }
  }

  const dParts: string[] = [];
  for (const pts of loops) {
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];

      const vx1 = curr.x - prev.x;
      const vy1 = curr.y - prev.y;
      const len1 = Math.hypot(vx1, vy1) || 1;
      const vx2 = next.x - curr.x;
      const vy2 = next.y - curr.y;
      const len2 = Math.hypot(vx2, vy2) || 1;

      const r = Math.min(cornerRadius, len1 / 2, len2 / 2);
      const pBefore = { x: curr.x - (vx1 / len1) * r, y: curr.y - (vy1 / len1) * r };
      const pAfter = { x: curr.x + (vx2 / len2) * r, y: curr.y + (vy2 / len2) * r };

      if (i === 0) {
        dParts.push(`M ${pBefore.x.toFixed(1)} ${pBefore.y.toFixed(1)}`);
      } else {
        dParts.push(`L ${pBefore.x.toFixed(1)} ${pBefore.y.toFixed(1)}`);
      }
      dParts.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${pAfter.x.toFixed(1)} ${pAfter.y.toFixed(1)}`);
    }
    dParts.push("Z");
  }

  return dParts.join(" ");
}

// ---------------------------------------------------------------------------
// Circuit Power BFS & Seam-Based Rendering (Zero Duplicate Caps/Plugs)
// ---------------------------------------------------------------------------

/** Key for an individual crossover lane in the `poweredCells` set (`"x,y:A"` or `"x,y:B"`). */
export function crossoverLaneKey(x: number, y: number, lane: CrossoverLaneId): string {
  return `${cellKey(x, y)}:${lane}`;
}

/**
 * Checks whether a cell's outgoing port `dir` is powered, tracing `crossover` lanes independently
 * so powering lane A never falsely lights up lane B.
 */
export function isCellOutputPowered(
  ref: BoardCellRef,
  dir: Direction,
  poweredCells: ReadonlySet<string>,
): boolean {
  const k = cellKey(ref.x, ref.y);
  if (ref.cellDef.kind === "crossover") {
    const cfg = getCrossoverConfig(ref.cellDef);
    const flipped = Boolean(ref.piece.flipped);
    if (transformDir(cfg.laneA.out, ref.piece.rotation, flipped) === dir) {
      return poweredCells.has(crossoverLaneKey(ref.x, ref.y, "A"));
    }
    if (transformDir(cfg.laneB.out, ref.piece.rotation, flipped) === dir) {
      return poweredCells.has(crossoverLaneKey(ref.x, ref.y, "B"));
    }
    return false;
  }
  return poweredCells.has(k);
}

/**
 * Computes all board cell keys (`"x,y"`) reachable from any `producer` cell
 * by following valid `output -> input` connections across the board.
 *
 * Crossover lanes are traced independently (`laneA.in -> laneA.out`, `laneB.in -> laneB.out`)
 * and recorded as `"x,y:A"` / `"x,y:B"` in addition to `"x,y"`.
 */
export function computePoweredCells(
  board: BoardState,
  pieceDefs: PieceDefs,
  hiddenInstanceId?: string | null,
): Set<string> {
  const map = getBoardCellMap(board, pieceDefs);
  const powered = new Set<string>();
  const visited = new Set<string>();
  const queue: Array<{ ref: BoardCellRef; lane?: CrossoverLaneId; enteredFrom?: Direction }> = [];

  // Map portal channels to their first matching portal_out (piece order, matching engine)
  const portalOutByChannel = new Map<number, BoardCellRef>();
  // Map wing cell keys to their parent resonator(s) so powering any wing lights up the resonator
  const resonatorsByWing = new Map<string, BoardCellRef[]>();
  const pieceCellsByInstance = new Map<string, BoardCellRef[]>();

  for (const ref of map.values()) {
    if (ref.piece.instanceId === hiddenInstanceId) continue;
    const list = pieceCellsByInstance.get(ref.piece.instanceId);
    if (list) list.push(ref);
    else pieceCellsByInstance.set(ref.piece.instanceId, [ref]);

    if (ref.cellDef.kind === "portal_out") {
      const ch = getPortalChannel(ref.cellDef);
      if (!portalOutByChannel.has(ch)) portalOutByChannel.set(ch, ref);
    }
  }

  for (const ref of map.values()) {
    if (ref.piece.instanceId === hiddenInstanceId) continue;
    if (ref.cellDef.kind !== "resonator") continue;
    const siblings = pieceCellsByInstance.get(ref.piece.instanceId) ?? [];
    for (const wingIdx of getResonatorWings(ref.def, ref.cellIndex)) {
      const wingRef = siblings.find((s) => s.cellIndex === wingIdx);
      if (!wingRef) continue;
      const wk = cellKey(wingRef.x, wingRef.y);
      const list = resonatorsByWing.get(wk);
      if (list) list.push(ref);
      else resonatorsByWing.set(wk, [ref]);
    }
  }

  const enqueueCell = (ref: BoardCellRef, enteredFrom?: Direction) => {
    const k = cellKey(ref.x, ref.y);
    const visitKey = enteredFrom && isBidirectionalCell(ref.cellDef) ? `${k}|${enteredFrom}` : k;
    if (visited.has(visitKey)) return;
    visited.add(visitKey);
    powered.add(k);
    queue.push({ ref, ...(enteredFrom ? { enteredFrom } : {}) });
    const triggered = resonatorsByWing.get(k);
    if (triggered) {
      for (const resRef of triggered) enqueueCell(resRef);
    }
  };

  for (const ref of map.values()) {
    if (ref.piece.instanceId === hiddenInstanceId) continue;
    const kind = ref.cellDef.kind;
    if (kind === "producer" || kind === "rotary_producer" || kind === "reactive_producer") {
      enqueueCell(ref);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const { ref: curr, lane, enteredFrom } = queue[head++];

    // Wormhole propagation: portal_in powers its matching portal_out on the same board
    if (curr.cellDef.kind === "portal_in") {
      const exit = portalOutByChannel.get(getPortalChannel(curr.cellDef));
      if (exit) enqueueCell(exit);
    }

    let outDirs: Direction[];
    if (curr.cellDef.kind === "crossover" && lane) {
      const cfg = getCrossoverConfig(curr.cellDef);
      const localOut = lane === "A" ? cfg.laneA.out : cfg.laneB.out;
      outDirs = [transformDir(localOut, curr.piece.rotation, Boolean(curr.piece.flipped))];
    } else if (isBidirectionalCell(curr.cellDef)) {
      const outDir = getBidirectionalExit(curr.cellDef, curr.ports, enteredFrom);
      outDirs = outDir ? [outDir] : [];
    } else {
      outDirs = DIRECTIONS.filter((d) => curr.ports[d] === "output");
    }

    for (const dir of outDirs) {
      const nx = curr.x + DIR_DELTA[dir].dx;
      const ny = curr.y + DIR_DELTA[dir].dy;
      const nk = cellKey(nx, ny);
      const neighbor = map.get(nk);
      if (!neighbor || neighbor.piece.instanceId === hiddenInstanceId) continue;
      const entrySide = opposite(dir);
      if (!canEnterPort(neighbor.cellDef, neighbor.ports, entrySide)) continue;

      if (neighbor.cellDef.kind === "crossover") {
        const nLane = crossoverLaneForEntry(
          neighbor.cellDef,
          neighbor.piece.rotation,
          entrySide,
          Boolean(neighbor.piece.flipped),
        );
        if (!nLane) continue;
        const laneKey = crossoverLaneKey(nx, ny, nLane);
        if (visited.has(laneKey)) continue;
        visited.add(laneKey);
        powered.add(laneKey);
        powered.add(nk);
        queue.push({ ref: neighbor, lane: nLane });
        const triggered = resonatorsByWing.get(nk);
        if (triggered) {
          for (const resRef of triggered) enqueueCell(resRef);
        }
      } else {
        enqueueCell(neighbor, entrySide);
      }
    }
  }

  return powered;
}

export interface JoinedSeam {
  kind: "joined";
  key: string;
  fromKey: string;
  toKey: string;
  dir: Direction;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  powered: boolean;
  /** True when kinetic flow beads should animate across this seam (powered & neither endpoint frozen). */
  flowActive: boolean;
}

export interface OpenOutSeam {
  kind: "open_out";
  key: string;
  cellKey: string;
  x: number;
  y: number;
  dir: Direction;
  cx: number;
  cy: number;
  powered: boolean;
  hasOrb: boolean;
}

export interface OpenInSeam {
  kind: "open_in";
  key: string;
  cellKey: string;
  x: number;
  y: number;
  dir: Direction;
  cx: number;
  cy: number;
}

export interface MismatchSeam {
  kind: "out_out" | "in_in";
  key: string;
  cellKeyA: string;
  cellKeyB: string;
  /** Exact midpoint of the 6px gutter between the two cells. */
  x: number;
  y: number;
  /** `horizontal` = E/W neighbors facing left↔right; `vertical` = N/S neighbors facing top↕bottom. */
  orientation: "horizontal" | "vertical";
  powered: boolean;
}

export type BoardSeam = JoinedSeam | OpenOutSeam | OpenInSeam | MismatchSeam;

export interface BoardSeamAnalysis {
  joined: JoinedSeam[];
  openOuts: OpenOutSeam[];
  openIns: OpenInSeam[];
  mismatches: MismatchSeam[];
  openOutDirsByCell: Map<string, Set<Direction>>;
  openInDirsByCell: Map<string, Set<Direction>>;
}

/**
 * Classifies every unique horizontal/vertical cell seam and outer perimeter edge
 * ONCE into `'joined'`, `'open_out'`, `'open_in'`, `'out_out'`, `'in_in'`, or nothing —
 * guaranteeing zero overlapping port triangles, plugs, or doubled seam glyphs.
 */
export function computeBoardSeams(
  board: BoardState,
  pieceDefs: PieceDefs,
  poweredCells: ReadonlySet<string>,
  hiddenInstanceId?: string | null,
): BoardSeamAnalysis {
  const map = getBoardCellMap(board, pieceDefs);
  const getCell = (x: number, y: number): BoardCellRef | undefined => {
    const ref = map.get(cellKey(x, y));
    if (!ref || ref.piece.instanceId === hiddenInstanceId) return undefined;
    return ref;
  };

  const joined: JoinedSeam[] = [];
  const openOuts: OpenOutSeam[] = [];
  const openIns: OpenInSeam[] = [];
  const mismatches: MismatchSeam[] = [];
  const openOutDirsByCell = new Map<string, Set<Direction>>();
  const openInDirsByCell = new Map<string, Set<Direction>>();

  const hasOrbForOutput = (ref: BoardCellRef, dir: Direction): boolean => {
    if (ref.cellDef.kind === "crossover") {
      const cfg = getCrossoverConfig(ref.cellDef);
      const flipped = Boolean(ref.piece.flipped);
      if (transformDir(cfg.laneA.out, ref.piece.rotation, flipped) === dir) return ref.state.orb !== null;
      if (transformDir(cfg.laneB.out, ref.piece.rotation, flipped) === dir) return ref.state.secondaryOrb !== null;
      return false;
    }
    return ref.state.orb !== null;
  };

  const isAlternatorInactiveOut = (ref: BoardCellRef, dir: Direction): boolean => {
    if (ref.cellDef.kind !== "alternator" && ref.cellDef.kind !== "rotary_producer") return false;
    const pair = getAlternatorOutputs(ref.cellDef);
    const activeDir = transformDir(pair[ref.state.altIndex], ref.piece.rotation, Boolean(ref.piece.flipped));
    return dir !== activeDir;
  };

  const recordOpenOutDir = (ref: BoardCellRef, dir: Direction): string => {
    const k = cellKey(ref.x, ref.y);
    let s = openOutDirsByCell.get(k);
    if (!s) {
      s = new Set();
      openOutDirsByCell.set(k, s);
    }
    s.add(dir);
    return k;
  };

  const recordOpenInDir = (ref: BoardCellRef, dir: Direction): string => {
    const k = cellKey(ref.x, ref.y);
    let s = openInDirsByCell.get(k);
    if (!s) {
      s = new Set();
      openInDirsByCell.set(k, s);
    }
    s.add(dir);
    return k;
  };

  const markOpenOut = (ref: BoardCellRef, dir: Direction) => {
    const k = recordOpenOutDir(ref, dir);
    const c = cellCenter(ref.x, ref.y);
    openOuts.push({
      kind: "open_out",
      key: `oo-${k}-${dir}`,
      cellKey: k,
      x: ref.x,
      y: ref.y,
      dir,
      cx: c.x,
      cy: c.y,
      powered: isCellOutputPowered(ref, dir, poweredCells),
      hasOrb: hasOrbForOutput(ref, dir),
    });
  };

  const markOpenIn = (ref: BoardCellRef, dir: Direction) => {
    const k = recordOpenInDir(ref, dir);
    const c = cellCenter(ref.x, ref.y);
    openIns.push({
      kind: "open_in",
      key: `oi-${k}-${dir}`,
      cellKey: k,
      x: ref.x,
      y: ref.y,
      dir,
      cx: c.x,
      cy: c.y,
    });
  };

  const emitMismatch = (
    a: BoardCellRef,
    b: BoardCellRef,
    dirFromA: "E" | "S",
    kind: "out_out" | "in_in",
  ) => {
    const dirFromB = opposite(dirFromA);
    const ka = kind === "out_out" ? recordOpenOutDir(a, dirFromA) : recordOpenInDir(a, dirFromA);
    const kb = kind === "out_out" ? recordOpenOutDir(b, dirFromB) : recordOpenInDir(b, dirFromB);
    const p1 = cellBorderPoint(a.x, a.y, dirFromA);
    const p2 = cellBorderPoint(b.x, b.y, dirFromB);
    const powered =
      kind === "out_out"
        ? isCellOutputPowered(a, dirFromA, poweredCells) || isCellOutputPowered(b, dirFromB, poweredCells)
        : poweredCells.has(ka) || poweredCells.has(kb);
    mismatches.push({
      kind,
      key: `mm-${kind}-${ka}-${dirFromA}`,
      cellKeyA: ka,
      cellKeyB: kb,
      x: (p1.x + p2.x) / 2,
      y: (p1.y + p2.y) / 2,
      orientation: dirFromA === "E" ? "horizontal" : "vertical",
      powered,
    });
  };

  const emitJoined = (from: BoardCellRef, to: BoardCellRef, dir: Direction) => {
    const fk = cellKey(from.x, from.y);
    const tk = cellKey(to.x, to.y);
    const d = DIR_DELTA[dir];
    const p1 = cellBorderPoint(from.x, from.y, dir);
    const p2 = cellBorderPoint(to.x, to.y, opposite(dir));
    const powered = isCellOutputPowered(from, dir, poweredCells);
    const flowActive =
      powered &&
      !isAlternatorInactiveOut(from, dir) &&
      from.state.frozenTurns === 0 &&
      to.state.frozenTurns === 0;
    // Overlap 2 units into each slab edge so the continuous track has zero subpixel seam gap
    joined.push({
      kind: "joined",
      key: `jn-${fk}-${dir}`,
      fromKey: fk,
      toKey: tk,
      dir,
      x1: p1.x - d.dx * 2,
      y1: p1.y - d.dy * 2,
      x2: p2.x + d.dx * 2,
      y2: p2.y + d.dy * 2,
      powered,
      flowActive,
    });
  };

  const classifyTouch = (a: BoardCellRef, b: BoardCellRef, dir: "E" | "S") => {
    const opp = opposite(dir);
    const portA = a.ports[dir];
    const portB = b.ports[opp];
    if (portA === "output" && portB === "input") {
      emitJoined(a, b, dir);
    } else if (portB === "output" && portA === "input") {
      emitJoined(b, a, opp);
    } else if (portA !== "closed" && portB !== "closed") {
      const aBidir = isBidirectionalCell(a.cellDef);
      const bBidir = isBidirectionalCell(b.cellDef);
      if (aBidir || bBidir) {
        if (!aBidir) {
          if (portA === "output") emitJoined(a, b, dir);
          else emitJoined(b, a, opp);
        } else if (!bBidir) {
          if (portB === "input") emitJoined(a, b, dir);
          else emitJoined(b, a, opp);
        } else {
          const aPow = poweredCells.has(cellKey(a.x, a.y));
          const bPow = poweredCells.has(cellKey(b.x, b.y));
          if (bPow && !aPow) emitJoined(b, a, opp);
          else emitJoined(a, b, dir);
        }
      } else if (portA === "output" && portB === "output") {
        emitMismatch(a, b, dir, "out_out");
      } else {
        emitMismatch(a, b, dir, "in_in");
      }
    } else {
      if (portA === "output") markOpenOut(a, dir);
      else if (portA === "input") markOpenIn(a, dir);
      if (portB === "output") markOpenOut(b, opp);
      else if (portB === "input") markOpenIn(b, opp);
    }
  };

  // 1. Interior seams: iterate every cell (x, y) looking East and South ONCE
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const a = getCell(x, y);

      // East interior seam
      if (x + 1 < board.width) {
        const b = getCell(x + 1, y);
        if (a && b) {
          classifyTouch(a, b, "E");
        } else {
          const portA = a?.ports.E ?? "closed";
          const portB = b?.ports.W ?? "closed";
          if (a && portA === "output") markOpenOut(a, "E");
          else if (a && portA === "input") markOpenIn(a, "E");
          if (b && portB === "output") markOpenOut(b, "W");
          else if (b && portB === "input") markOpenIn(b, "W");
        }
      }

      // South interior seam
      if (y + 1 < board.height) {
        const b = getCell(x, y + 1);
        if (a && b) {
          classifyTouch(a, b, "S");
        } else {
          const portA = a?.ports.S ?? "closed";
          const portB = b?.ports.N ?? "closed";
          if (a && portA === "output") markOpenOut(a, "S");
          else if (a && portA === "input") markOpenIn(a, "S");
          if (b && portB === "output") markOpenOut(b, "N");
          else if (b && portB === "input") markOpenIn(b, "N");
        }
      }
    }
  }

  // 2. Outer board perimeter edges
  for (let x = 0; x < board.width; x++) {
    const top = getCell(x, 0);
    if (top) {
      if (top.ports.N === "output") markOpenOut(top, "N");
      else if (top.ports.N === "input") markOpenIn(top, "N");
    }
    const bottom = getCell(x, board.height - 1);
    if (bottom) {
      if (bottom.ports.S === "output") markOpenOut(bottom, "S");
      else if (bottom.ports.S === "input") markOpenIn(bottom, "S");
    }
  }

  for (let y = 0; y < board.height; y++) {
    const left = getCell(0, y);
    if (left) {
      if (left.ports.W === "output") markOpenOut(left, "W");
      else if (left.ports.W === "input") markOpenIn(left, "W");
    }
    const right = getCell(board.width - 1, y);
    if (right) {
      if (right.ports.E === "output") markOpenOut(right, "E");
      else if (right.ports.E === "input") markOpenIn(right, "E");
    }
  }

  return { joined, openOuts, openIns, mismatches, openOutDirsByCell, openInDirsByCell };
}

// ---------------------------------------------------------------------------
// Internal Cell Track Geometry & Output Port-Band Chevrons
// ---------------------------------------------------------------------------

export interface OutputChevron {
  dir: Direction;
  x: number;
  y: number;
  angle: number;
  open: boolean;
  lane?: CrossoverLaneId;
  inactive?: boolean;
}

export interface CellTrackSegment {
  key: string;
  d: string;
  lane?: CrossoverLaneId;
  inactive?: boolean;
  bridgeOver?: boolean;
  skimSpur?: boolean;
}

export interface CellTrackOptions {
  kind?: TileKind;
  cellDef?: PieceCellDef;
  rotation?: Rotation;
  flipped?: boolean;
  altIndex?: 0 | 1;
}

export interface CellTrackGeometry {
  paths: string[];
  segments: CellTrackSegment[];
  outputChevrons: OutputChevron[];
}

/**
 * Generates crisp internal track path(s) for a single cell, always oriented in
 * the exact orb travel direction (`input -> output`, `center -> output`, or `input -> center`).
 * - Supports `crossover` (independent Lane B underpass + Lane A overpass with bridge flag),
 *   `alternator` (solid active path + muted/dashed inactive branch), and `splitter` (Y-bifurcation).
 */
export function buildCellTracks(
  cx: number,
  cy: number,
  ports: Ports,
  openOutDirs?: ReadonlySet<Direction>,
  openInDirs?: ReadonlySet<Direction>,
  cellSize = CELL_SIZE,
  options?: CellTrackOptions,
): CellTrackGeometry {
  const inputs: Direction[] = [];
  const outputs: Direction[] = [];
  for (const dir of DIRECTIONS) {
    if (ports[dir] === "input") inputs.push(dir);
    else if (ports[dir] === "output") outputs.push(dir);
  }

  const half = cellSize / 2;
  const scale = cellSize / CELL_SIZE;

  const portPoint = (dir: Direction): Point => {
    let reach = half;
    if (openOutDirs?.has(dir)) {
      reach = half - 6 * scale;
    } else if (openInDirs?.has(dir)) {
      reach = half - 8 * scale;
    }
    const d = DIR_DELTA[dir];
    return {
      x: cx + d.dx * reach,
      y: cy + d.dy * reach,
    };
  };

  const connectDirs = (iDir: Direction, oDir: Direction): string => {
    const p1 = portPoint(iDir);
    const p2 = portPoint(oDir);
    if (opposite(iDir) === oDir) {
      return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    // Crisp Braun rounded 90° elbow curving cleanly through cell center
    const dIn = DIR_DELTA[iDir];
    const dOut = DIR_DELTA[oDir];
    const bend = 22 * scale;
    const b1 = { x: cx + dIn.dx * bend, y: cy + dIn.dy * bend };
    const b2 = { x: cx + dOut.dx * bend, y: cy + dOut.dy * bend };
    return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${b1.x.toFixed(1)} ${b1.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b2.x.toFixed(1)} ${b2.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  };

  const kind = options?.kind ?? options?.cellDef?.kind;
  const rot = options?.rotation ?? 0;
  const flipped = Boolean(options?.flipped);
  const segments: CellTrackSegment[] = [];

  if (kind === "crossover") {
    const cfg = options?.cellDef ? getCrossoverConfig(options.cellDef) : DEFAULT_CROSSOVER;
    const aIn = transformDir(cfg.laneA.in, rot, flipped);
    const aOut = transformDir(cfg.laneA.out, rot, flipped);
    const bIn = transformDir(cfg.laneB.in, rot, flipped);
    const bOut = transformDir(cfg.laneB.out, rot, flipped);

    // Draw Lane B (underpass) first, then Lane A (overpass) on top with clearance halo
    segments.push({ key: "lane-B", d: connectDirs(bIn, bOut), lane: "B", bridgeOver: false });
    segments.push({ key: "lane-A", d: connectDirs(aIn, aOut), lane: "A", bridgeOver: true });

    const outputChevrons: OutputChevron[] = [
      { dir: bOut, lane: "B" as const },
      { dir: aOut, lane: "A" as const },
    ].map(({ dir, lane }) => {
      const open = Boolean(openOutDirs?.has(dir));
      const chevronDist = (open ? 24.5 : 30) * scale;
      return {
        dir,
        x: cx + DIR_DELTA[dir].dx * chevronDist,
        y: cy + DIR_DELTA[dir].dy * chevronDist,
        angle: dirAngleDeg(dir),
        open,
        lane,
      };
    });

    return { paths: segments.map((s) => s.d), segments, outputChevrons };
  }

  if (kind === "alternator" && inputs.length > 0 && outputs.length >= 2) {
    const pair = options?.cellDef
      ? getAlternatorOutputs(options.cellDef)
      : ([outputs[0], outputs[1]] as DirectionPair);
    const altIdx = options?.altIndex ?? 0;
    const activeOut = options?.cellDef ? transformDir(pair[altIdx], rot, flipped) : outputs[altIdx] ?? outputs[0];
    const inactiveOut = options?.cellDef
      ? transformDir(pair[altIdx === 0 ? 1 : 0], rot, flipped)
      : outputs[altIdx === 0 ? 1 : 0] ?? outputs[1];

    // Inactive alternate output branch from center -> port (drawn muted/dashed underneath)
    const pInactive = portPoint(inactiveOut);
    segments.push({
      key: `alt-off-${inactiveOut}`,
      d: `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${pInactive.x.toFixed(1)} ${pInactive.y.toFixed(1)}`,
      inactive: true,
    });

    // Active continuous track from input -> active output (solid ink + flow shimmer)
    for (const iDir of inputs) {
      segments.push({
        key: `alt-on-${iDir}-${activeOut}`,
        d: connectDirs(iDir, activeOut),
        inactive: false,
      });
    }

    const outputChevrons: OutputChevron[] = outputs.map((dir) => {
      const open = Boolean(openOutDirs?.has(dir));
      const chevronDist = (open ? 24.5 : 30) * scale;
      return {
        dir,
        x: cx + DIR_DELTA[dir].dx * chevronDist,
        y: cy + DIR_DELTA[dir].dy * chevronDist,
        angle: dirAngleDeg(dir),
        open,
        inactive: dir === inactiveOut,
      };
    });

    return { paths: segments.map((s) => s.d), segments, outputChevrons };
  }

  if (kind === "rotary_producer" && outputs.length >= 2) {
    const pair = options?.cellDef
      ? getAlternatorOutputs(options.cellDef)
      : ([outputs[0], outputs[1]] as DirectionPair);
    const altIdx = options?.altIndex ?? 0;
    const activeOut = options?.cellDef ? transformDir(pair[altIdx], rot, flipped) : outputs[altIdx] ?? outputs[0];
    const inactiveOut = options?.cellDef
      ? transformDir(pair[altIdx === 0 ? 1 : 0], rot, flipped)
      : outputs[altIdx === 0 ? 1 : 0] ?? outputs[1];

    const pInactive = portPoint(inactiveOut);
    segments.push({
      key: `rot-off-${inactiveOut}`,
      d: `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${pInactive.x.toFixed(1)} ${pInactive.y.toFixed(1)}`,
      inactive: true,
    });

    const pActive = portPoint(activeOut);
    segments.push({
      key: `rot-on-${activeOut}`,
      d: `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${pActive.x.toFixed(1)} ${pActive.y.toFixed(1)}`,
      inactive: false,
    });

    const outputChevrons: OutputChevron[] = outputs.map((dir) => {
      const open = Boolean(openOutDirs?.has(dir));
      const chevronDist = (open ? 24.5 : 30) * scale;
      return {
        dir,
        x: cx + DIR_DELTA[dir].dx * chevronDist,
        y: cy + DIR_DELTA[dir].dy * chevronDist,
        angle: dirAngleDeg(dir),
        open,
        inactive: dir === inactiveOut,
      };
    });

    return { paths: segments.map((s) => s.d), segments, outputChevrons };
  }

  if (kind === "skimmer" && inputs.length > 0 && outputs.length >= 2) {
    const cfg = options?.cellDef ? getSkimmerConfig(options.cellDef) : DEFAULT_SKIMMER;
    const mainOut = transformDir(cfg.primaryDir, rot, flipped);
    const skimOut = transformDir(cfg.skimDir, rot, flipped);
    const pSkim = portPoint(skimOut);

    // Side-tap siphon spur drawn first (thinner brass spur branching cleanly from center)
    segments.push({
      key: `skm-spur-${skimOut}`,
      d: `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${pSkim.x.toFixed(1)} ${pSkim.y.toFixed(1)}`,
      skimSpur: true,
    });

    // Primary straight main track drawn bold on top
    for (const iDir of inputs) {
      segments.push({
        key: `skm-main-${iDir}-${mainOut}`,
        d: connectDirs(iDir, mainOut),
        skimSpur: false,
      });
    }

    const outputChevrons: OutputChevron[] = outputs.map((dir) => {
      const open = Boolean(openOutDirs?.has(dir));
      const chevronDist = (open ? 24.5 : 30) * scale;
      return {
        dir,
        x: cx + DIR_DELTA[dir].dx * chevronDist,
        y: cy + DIR_DELTA[dir].dy * chevronDist,
        angle: dirAngleDeg(dir),
        open,
      };
    });

    return { paths: segments.map((s) => s.d), segments, outputChevrons };
  }

  if (kind === "siphon_sink") {
    // Trigger orb enters center breech; stolen loot exits out the side output port.
    for (const dir of inputs) {
      const p = portPoint(dir);
      segments.push({
        key: `in-${dir}`,
        d: `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${cx.toFixed(1)} ${cy.toFixed(1)}`,
      });
    }
    for (const dir of outputs) {
      const p = portPoint(dir);
      segments.push({
        key: `out-${dir}`,
        d: `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
      });
    }
  } else if (kind === "splitter" && inputs.length > 0 && outputs.length >= 2) {
    const pair = options?.cellDef
      ? getSplitterOutputs(options.cellDef)
      : ([outputs[0], outputs[1]] as DirectionPair);
    const outList = options?.cellDef
      ? [transformDir(pair[0], rot, flipped), transformDir(pair[1], rot, flipped)]
      : outputs;
    for (const iDir of inputs) {
      for (const oDir of outList) {
        segments.push({
          key: `spl-${iDir}-${oDir}`,
          d: connectDirs(iDir, oDir),
        });
      }
    }
  } else if (inputs.length > 0 && outputs.length > 0) {
    for (const iDir of inputs) {
      for (const oDir of outputs) {
        segments.push({
          key: `tr-${iDir}-${oDir}`,
          d: connectDirs(iDir, oDir),
        });
      }
    }
  } else {
    // Orient strictly along orb travel direction: input -> center (sinks), center -> output (producers)
    for (const dir of inputs) {
      const p = portPoint(dir);
      segments.push({
        key: `in-${dir}`,
        d: `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${cx.toFixed(1)} ${cy.toFixed(1)}`,
      });
    }
    for (const dir of outputs) {
      const p = portPoint(dir);
      segments.push({
        key: `out-${dir}`,
        d: `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
      });
    }
  }

  const outputChevrons: OutputChevron[] = outputs.map((dir) => {
    const open = Boolean(openOutDirs?.has(dir));
    const chevronDist = (open ? 24.5 : 30) * scale;
    return {
      dir,
      x: cx + DIR_DELTA[dir].dx * chevronDist,
      y: cy + DIR_DELTA[dir].dy * chevronDist,
      angle: dirAngleDeg(dir),
      open,
    };
  });

  return { paths: segments.map((s) => s.d), segments, outputChevrons };
}

/**
 * Computes a continuous rotation angle (in degrees) for an alternator's hinged diverter arm
 * so flipping between `altIndex === 0` and `altIndex === 1` ALWAYS swings via the shortest arc.
 */
export function alternatorArmAngle(
  outputs: DirectionPair,
  rotation: Rotation,
  altIndex: 0 | 1,
  flipped = false,
): number {
  const a0 = dirAngleDeg(transformDir(outputs[0], rotation, flipped));
  const a1Raw = dirAngleDeg(transformDir(outputs[1], rotation, flipped));
  const diff = ((((a1Raw - a0 + 540) % 360) + 360) % 360) - 180;
  return altIndex === 0 ? a0 : a0 + diff;
}

// ---------------------------------------------------------------------------
// Nine-Slice Cell Echoes (BL = Past) & Next-Tick Forecasts (BR = Future)
// ---------------------------------------------------------------------------

export type OrbHeadingKind = "move" | "spill" | "clash" | "blocked" | "hold";

export interface OrbHeadingForecast {
  dir: Direction;
  kind: OrbHeadingKind;
  /** True for the smaller side-tap orb peeled off by a Skim Pipe. */
  secondary?: boolean;
}

const FORECAST_PRIORITY: Record<string, number> = {
  script_event: 110,
  orb_clash: 95,
  orb_spill: 90,
  orb_blocked: 85,
  damage: 80,
  beam_reflect: 76,
  shield: 75,
  mana_gain: 74,
  siphon_tap_target: 74,
  siphon_tap_receiver: 73,
  reactive_suppressed: 73,
  slow_hit_target: 72,
  siphon_tap_source: 69,
  slow_hit_source: 68,
  portal_warp: 64,
  wrapper_echo: 64,
  harmonic_resonate: 63,
  shuttle_slide: 63,
  combine: 62,
  siphon_miss: 61,
  slow_miss: 60,
  sync_release: 58,
  transform: 55,
  split: 52,
  skim: 52,
  accumulate_release: 50,
  accumulate_charge: 45,
  alt_flip: 38,
  produce: 30,
};

/**
 * Computes concise grey BL (past) echo chips from the previous tick's events.
 * Pure symbols + numbers only — displays at most ONE crisp chip per cell (highest semantic priority).
 */
export function computeCellEchoes(
  events: readonly TickEvent[] | undefined,
  side: Side,
): Map<string, CellEcho> {
  const result = new Map<string, CellEcho>();
  const prio = new Map<string, number>();
  if (!events || events.length === 0) return result;

  const setEcho = (x: number, y: number, keyKind: string, echo: CellEcho) => {
    const k = cellKey(x, y);
    const p = FORECAST_PRIORITY[keyKind] ?? 10;
    if ((prio.get(k) ?? -1) <= p) {
      prio.set(k, p);
      result.set(k, echo);
    }
  };

  for (const ev of events) {
    switch (ev.type) {
      case "orb_clash":
        if (ev.side === side) setEcho(ev.x, ev.y, "orb_clash", { text: "✕", tone: "neutral" });
        break;
      case "orb_spill":
        if (ev.side === side) setEcho(ev.fromX, ev.fromY, "orb_spill", { text: "✕", tone: "neutral" });
        break;
      case "orb_blocked":
        if (ev.side === side) setEcho(ev.toX, ev.toY, "orb_blocked", { text: "✕", tone: "neutral" });
        break;
      case "damage":
        if (ev.sourceSide === side) setEcho(ev.x, ev.y, "damage", { text: `−${ev.raw}`, tone: "neutral" });
        break;
      case "shield":
        if (ev.side === side) setEcho(ev.x, ev.y, "shield", { text: `⛨${ev.value}`, tone: "neutral" });
        break;
      case "slow_hit":
        if (ev.targetSide === side) {
          setEcho(ev.targetX, ev.targetY, "slow_hit_target", {
            text: ev.stoppedByArmor ? `🛡❄${ev.duration}` : `❄${ev.duration}`,
            tone: "neutral",
          });
        } else if (ev.sourceSide === side) {
          setEcho(ev.fromX, ev.fromY, "slow_hit_source", { text: "❄", tone: "neutral" });
        }
        break;
      case "slow_miss":
        if (ev.sourceSide === side && !ev.reflected) setEcho(ev.fromX, ev.fromY, "slow_miss", { text: "❄⊘", tone: "neutral" });
        break;
      case "beam_reflect":
        if (ev.reflectorSide === side) {
          setEcho(ev.reflectorX, ev.reflectorY, "beam_reflect", { text: "⇄", tone: "neutral" });
        }
        break;
      case "siphon_tap":
        if (ev.targetSide === side) {
          setEcho(ev.targetX, ev.targetY, "siphon_tap_target", { text: `⤒−${ev.value}`, tone: "neutral" });
        }
        if (ev.receiverSide === side) {
          setEcho(ev.receiverX, ev.receiverY, "siphon_tap_receiver", { text: `⤒+${ev.value}`, tone: "neutral" });
        }
        if (
          ev.sourceSide === side &&
          (ev.receiverSide !== side || ev.fromX !== ev.receiverX || ev.fromY !== ev.receiverY)
        ) {
          setEcho(ev.fromX, ev.fromY, "siphon_tap_source", { text: "⤒", tone: "neutral" });
        }
        break;
      case "siphon_miss":
        if (ev.sourceSide === side && !ev.reflected) {
          setEcho(ev.fromX, ev.fromY, "siphon_miss", { text: "⤒⊘", tone: "neutral" });
        }
        if (ev.stoppedByArmor && ev.targetSide === side && ev.stopX !== undefined && ev.stopY !== undefined) {
          setEcho(ev.stopX, ev.stopY, "siphon_miss", { text: "🛡⤒", tone: "neutral" });
        }
        break;
      case "transform":
        if (ev.side === side) {
          const text = ev.momentumStreak != null ? `+${ev.momentumStreak}` : `${ev.fromValue}→${ev.toValue}`;
          setEcho(ev.x, ev.y, "transform", { text, tone: "neutral" });
        }
        break;
      case "mana_gain":
        if (ev.side === side) {
          setEcho(ev.x, ev.y, "mana_gain", { text: `+${ev.amount}M`, tone: "neutral" });
        }
        break;
      case "sync_release":
        if (ev.side === side) {
          for (const cell of ev.cells) {
            setEcho(cell.x, cell.y, "sync_release", { text: "⇶", tone: "neutral" });
          }
        }
        break;
      case "skim":
        if (ev.side === side) {
          setEcho(ev.x, ev.y, "skim", { text: `−${ev.skimValue}`, tone: "neutral" });
        }
        break;
      case "portal_warp":
        if (ev.side === side) {
          setEcho(ev.fromX, ev.fromY, "portal_warp", { text: "◎", tone: "neutral" });
          setEcho(ev.toX, ev.toY, "portal_warp", { text: "◎", tone: "neutral" });
        }
        break;
      case "wrapper_echo":
        if (ev.side === side) {
          setEcho(ev.fromX, ev.fromY, "wrapper_echo", { text: "⟲", tone: "neutral" });
          setEcho(ev.toX, ev.toY, "wrapper_echo", { text: "⟲", tone: "neutral" });
        }
        break;
      case "harmonic_resonate":
        if (ev.side === side) {
          for (const cell of ev.cells) {
            setEcho(cell.x, cell.y, "harmonic_resonate", { text: `≈${cell.toValue}`, tone: "neutral" });
          }
        }
        break;
      case "shuttle_slide":
        if (ev.side === side) {
          setEcho(ev.fromX, ev.fromY, "shuttle_slide", { text: `→${ev.toValue}`, tone: "neutral" });
        }
        break;
      case "combine":
        if (ev.side === side) {
          const expr = `${ev.inputValues.join("+")}→${ev.outputValue}`;
          setEcho(ev.x, ev.y, "combine", { text: expr.length <= 6 ? expr : `Σ${ev.outputValue}`, tone: "neutral" });
        }
        break;
      case "split":
        if (ev.side === side) {
          setEcho(ev.x, ev.y, "split", { text: "½", tone: "neutral" });
        }
        break;
      case "alt_flip":
        if (ev.side === side) {
          setEcho(ev.x, ev.y, "alt_flip", { text: "⤻", tone: "neutral" });
        }
        break;
      case "accumulate_release":
        if (ev.side === side) {
          setEcho(ev.x, ev.y, "accumulate_release", { text: `⇒${ev.value}`, tone: "neutral" });
        }
        break;
      case "accumulate_charge":
        if (ev.side === side) {
          setEcho(ev.x, ev.y, "accumulate_charge", { text: `Σ${ev.storedValue}`, tone: "neutral" });
        }
        break;
      case "produce":
        if (ev.side === side) setEcho(ev.x, ev.y, "produce", { text: `+${ev.value}`, tone: "neutral" });
        break;
      case "reactive_suppressed":
        if (ev.side === side) {
          setEcho(ev.x, ev.y, "reactive_suppressed", { text: `❄⊘${ev.suppressedValue}`, tone: "ice" });
        }
        break;
      case "script_event":
        if (side === "enemy" && ev.actions) {
          for (const action of ev.actions) {
            if (action.kind === "rotate") {
              setEcho(action.x, action.y, "script_event", { text: "↻", tone: "dmg" });
            } else if (action.kind === "place") {
              setEcho(action.x, action.y, "script_event", { text: "+", tone: "dmg" });
            } else if (action.kind === "remove") {
              setEcho(action.x, action.y, "script_event", { text: "−", tone: "dmg" });
            }
          }
        }
        break;
      default:
        break;
    }
  }

  return result;
}

/**
 * Computes colored BR (future) forecast chips AND per-cell / per-orb live Heading Notches
 * for the single upcoming tick (supports dual notches on splitters & per-lane notches on crossovers).
 */
export function computeCellForecasts(
  nextTick: TickResult | null | undefined,
  side: Side,
): {
  brChips: Map<string, CellEcho>;
  orbHeadings: Map<string, OrbHeadingForecast[]>;
  orbHeadingsById: Map<number, OrbHeadingForecast[]>;
  spillingPorts: Set<string>;
} {
  const brChips = new Map<string, CellEcho>();
  const orbHeadings = new Map<string, OrbHeadingForecast[]>();
  const orbHeadingsById = new Map<number, OrbHeadingForecast[]>();
  const spillingPorts = new Set<string>();
  const prio = new Map<string, number>();

  if (!nextTick) return { brChips, orbHeadings, orbHeadingsById, spillingPorts };

  const setChip = (x: number, y: number, keyKind: string, chip: CellEcho) => {
    const k = cellKey(x, y);
    const p = FORECAST_PRIORITY[keyKind] ?? 10;
    if ((prio.get(k) ?? -1) <= p) {
      prio.set(k, p);
      brChips.set(k, chip);
    }
  };

  const pushHeading = (x: number, y: number, orbId: number, heading: OrbHeadingForecast) => {
    const k = cellKey(x, y);
    const list = orbHeadings.get(k);
    if (list) {
      if (!list.some((h) => h.dir === heading.dir)) list.push(heading);
    } else {
      orbHeadings.set(k, [heading]);
    }
    const byId = orbHeadingsById.get(orbId);
    if (byId) {
      if (!byId.some((h) => h.dir === heading.dir)) byId.push(heading);
    } else {
      orbHeadingsById.set(orbId, [heading]);
    }
  };

  // Identify clash destinations, skimmed orb IDs & surviving orb IDs
  const clashCells = new Set<string>();
  const laneClashCells = new Set<string>();
  const skimOrbIds = new Set<number>();
  for (const ev of nextTick.events) {
    if (ev.type === "orb_clash" && ev.side === side) {
      const ck = cellKey(ev.x, ev.y);
      clashCells.add(ck);
      if (ev.lane) laneClashCells.add(ck);
    } else if (ev.type === "skim" && ev.side === side) {
      skimOrbIds.add(ev.skimOrbId);
    }
  }
  const survivingOrbIds = new Set<number>();
  if (laneClashCells.size > 0) {
    for (const p of nextTick.nextState[side].board.pieces) {
      for (const cs of p.cellStates) {
        if (cs.orb) survivingOrbIds.add(cs.orb.id);
        if (cs.secondaryOrb) survivingOrbIds.add(cs.secondaryOrb.id);
      }
    }
  }

  for (const ev of nextTick.events) {
    switch (ev.type) {
      case "orb_move":
        if (ev.side === side) {
          const destKey = cellKey(ev.toX, ev.toY);
          const isClash =
            clashCells.has(destKey) &&
            (!laneClashCells.has(destKey) || !survivingOrbIds.has(ev.orbId));
          pushHeading(ev.fromX, ev.fromY, ev.orbId, {
            dir: ev.dir,
            kind: isClash ? "clash" : "move",
            secondary: skimOrbIds.has(ev.orbId) || undefined,
          });
        }
        break;
      case "orb_spill":
        if (ev.side === side) {
          pushHeading(ev.fromX, ev.fromY, ev.orbId, {
            dir: ev.dir,
            kind: "spill",
            secondary: skimOrbIds.has(ev.orbId) || undefined,
          });
          spillingPorts.add(`${cellKey(ev.fromX, ev.fromY)}-${ev.dir}`);
          setChip(ev.fromX, ev.fromY, "orb_spill", { text: "✕", tone: "dmg" });
        }
        break;
      case "orb_blocked":
        if (ev.side === side) {
          const dx = ev.toX - ev.fromX;
          const dy = ev.toY - ev.fromY;
          const dir: Direction = dx > 0 ? "E" : dx < 0 ? "W" : dy > 0 ? "S" : "N";
          pushHeading(ev.fromX, ev.fromY, ev.orbId, {
            dir,
            kind: "blocked",
            secondary: skimOrbIds.has(ev.orbId) || undefined,
          });
          setChip(ev.toX, ev.toY, "orb_blocked", { text: "✕", tone: "ice" });
        }
        break;
      case "orb_clash":
        if (ev.side === side) {
          setChip(ev.x, ev.y, "orb_clash", { text: "✕", tone: "dmg" });
        }
        break;
      case "damage":
        if (ev.sourceSide === side) {
          setChip(ev.x, ev.y, "damage", { text: `−${ev.raw}`, tone: "dmg" });
        }
        break;
      case "shield":
        if (ev.side === side) {
          setChip(ev.x, ev.y, "shield", { text: `+${ev.value}`, tone: "shd" });
        }
        break;
      case "slow_hit":
        if (ev.targetSide === side) {
          setChip(ev.targetX, ev.targetY, "slow_hit_target", {
            text: ev.stoppedByArmor ? `🛡❄${ev.duration}` : `❄${ev.duration}`,
            tone: "ice",
          });
        } else if (ev.sourceSide === side) {
          setChip(ev.fromX, ev.fromY, "slow_hit_source", { text: "❄", tone: "ice" });
        }
        break;
      case "slow_miss":
        if (ev.sourceSide === side && !ev.reflected) {
          setChip(ev.fromX, ev.fromY, "slow_miss", { text: "❄⊘", tone: "neutral" });
        }
        break;
      case "beam_reflect":
        if (ev.reflectorSide === side) {
          setChip(ev.reflectorX, ev.reflectorY, "beam_reflect", { text: "⇄", tone: "shd" });
        }
        break;
      case "siphon_tap":
        if (ev.targetSide === side) {
          setChip(ev.targetX, ev.targetY, "siphon_tap_target", { text: `⤒−${ev.value}`, tone: "dmg" });
        }
        if (ev.receiverSide === side) {
          setChip(ev.receiverX, ev.receiverY, "siphon_tap_receiver", { text: `⤒+${ev.value}`, tone: "mult" });
        }
        if (
          ev.sourceSide === side &&
          (ev.receiverSide !== side || ev.fromX !== ev.receiverX || ev.fromY !== ev.receiverY)
        ) {
          setChip(ev.fromX, ev.fromY, "siphon_tap_source", { text: "⤒", tone: "ice" });
        }
        break;
      case "siphon_miss":
        if (ev.sourceSide === side && !ev.reflected) {
          setChip(ev.fromX, ev.fromY, "siphon_miss", { text: "⤒⊘", tone: "neutral" });
        }
        if (ev.stoppedByArmor && ev.targetSide === side && ev.stopX !== undefined && ev.stopY !== undefined) {
          setChip(ev.stopX, ev.stopY, "siphon_miss", { text: "🛡⤒", tone: "ice" });
        }
        break;
      case "transform":
        if (ev.side === side) {
          if (ev.momentumStreak != null) {
            setChip(ev.x, ev.y, "transform", { text: `+${ev.momentumStreak}`, tone: "warn" });
          } else {
            setChip(ev.x, ev.y, "transform", { text: `→${ev.toValue}`, tone: "mult" });
          }
        }
        break;
      case "mana_gain":
        if (ev.side === side) {
          setChip(ev.x, ev.y, "mana_gain", { text: `+${ev.amount}M`, tone: "mult" });
        }
        break;
      case "sync_release":
        if (ev.side === side) {
          for (const cell of ev.cells) {
            setChip(cell.x, cell.y, "sync_release", { text: "⇶", tone: "warn" });
          }
        }
        break;
      case "skim":
        if (ev.side === side) {
          setChip(ev.x, ev.y, "skim", { text: `−${ev.skimValue}`, tone: "warn" });
        }
        break;
      case "portal_warp":
        if (ev.side === side) {
          setChip(ev.fromX, ev.fromY, "portal_warp", { text: "◎", tone: "ice" });
          setChip(ev.toX, ev.toY, "portal_warp", { text: "◎", tone: "ice" });
        }
        break;
      case "wrapper_echo":
        if (ev.side === side) {
          setChip(ev.fromX, ev.fromY, "wrapper_echo", { text: "⟲", tone: "shd" });
          setChip(ev.toX, ev.toY, "wrapper_echo", { text: "⟲", tone: "shd" });
        }
        break;
      case "harmonic_resonate":
        if (ev.side === side) {
          for (const cell of ev.cells) {
            setChip(cell.x, cell.y, "harmonic_resonate", { text: `≈${cell.toValue}`, tone: "mult" });
          }
        }
        break;
      case "shuttle_slide":
        if (ev.side === side) {
          setChip(ev.fromX, ev.fromY, "shuttle_slide", { text: `→${ev.toValue}`, tone: "mult" });
        }
        break;
      case "combine":
        if (ev.side === side) {
          const expr = `${ev.inputValues.join("+")}→${ev.outputValue}`;
          setChip(ev.x, ev.y, "combine", { text: expr.length <= 6 ? expr : `→${ev.outputValue}`, tone: "mult" });
        }
        break;
      case "split":
        if (ev.side === side) {
          setChip(ev.x, ev.y, "split", { text: `${ev.primaryValue}/${ev.secondaryValue}`, tone: "neutral" });
        }
        break;
      case "alt_flip":
        if (ev.side === side) {
          setChip(ev.x, ev.y, "alt_flip", { text: "⤻", tone: "neutral" });
        }
        break;
      case "accumulate_charge":
        if (ev.side === side) {
          setChip(ev.x, ev.y, "accumulate_charge", { text: `▲${ev.storedValue}`, tone: "warn" });
        }
        break;
      case "accumulate_release":
        if (ev.side === side) {
          setChip(ev.x, ev.y, "accumulate_release", { text: `⇒${ev.value}`, tone: "warn" });
        }
        break;
      case "produce":
        if (ev.side === side) {
          const tone: CellEcho["tone"] =
            ev.source === "retaliation"
              ? "dmg"
              : ev.source === "overflow"
                ? "shd"
                : ev.source === "resonator"
                  ? "warn"
                  : "neutral";
          setChip(ev.x, ev.y, "produce", { text: `+${ev.value}`, tone });
        }
        break;
      case "reactive_suppressed":
        if (ev.side === side) {
          setChip(ev.x, ev.y, "reactive_suppressed", { text: `❄⊘${ev.suppressedValue}`, tone: "ice" });
        }
        break;
      default:
        break;
    }
  }

  return { brChips, orbHeadings, orbHeadingsById, spillingPorts };
}

// ---------------------------------------------------------------------------
// Bone-White Braun / Mini Metro Single-Meaning Color Helpers
// ---------------------------------------------------------------------------

export const PALETTE = {
  paper: "#ECE7DC",
  surface: "#F5F2EA",
  mat: "#E1DACB",
  matRival: "#D7CFC0",
  matMark: "#BFB5A1",
  slab: "#FBFAF6",
  slabSpacer: "#EFECE3",
  slabEdge: "#C6BCA7",
  hairline: "#D2C9B6",
  ink: "#1D1C1A",
  ink2: "#5C584F",
  ink3: "#9A9385",
  orb: "#F5A600",
  orbHot: "#E85D04",
  orbCrit: "#D92D20",
  dmg: "#DE3B26",
  shield: "#2456D6",
  slow: "#6E42D9",
  ice: "#3C99CC",
  mult: "#148F4E",
  adder: "#0E8A78",
  acc: "#B45309",
  alt: "#3E5166",
  split: "#4A5A6A",
  mana: "#0F766E",
  portal: "#A21CAF",
  momentum: "#C25B18",
  combiner: "#0D9488",
  sync: "#475569",
  resonator: "#B45309",
  skimmer: "#B86A1E",
  wrapper: "#0284C7",
  harmonic: "#DB2777",
  siphon: "#C026D3",
  reflector: "#0891B2",
} as const;

export interface OrbVisualProfile {
  fill: string;
  stroke: string;
  text: string;
  tier: "warm" | "hot" | "critical";
}

export function orbColorProfile(value: number): OrbVisualProfile {
  if (value >= 12) {
    return {
      fill: PALETTE.orbCrit,
      stroke: PALETTE.ink,
      text: PALETTE.slab,
      tier: "critical",
    };
  }
  if (value >= 8) {
    return {
      fill: PALETTE.orbHot,
      stroke: PALETTE.ink,
      text: PALETTE.slab,
      tier: "hot",
    };
  }
  return {
    fill: PALETTE.orb,
    stroke: PALETTE.ink,
    text: PALETTE.ink,
    tier: "warm",
  };
}

/** True for active machine tiles that have a framed mechanical chamber housing (~68% tile). */
export function isMachineTile(kind: TileKind): boolean {
  switch (kind) {
    case "producer":
    case "rotary_producer":
    case "resonator":
    case "reactive_producer":
    case "multiplier":
    case "adder":
    case "combiner":
    case "accumulator":
    case "alternator":
    case "splitter":
    case "sync_gate":
    case "portal_in":
    case "portal_out":
    case "wrapper_in":
    case "wrapper_out":
    case "harmonic":
    case "shuttle_doubler":
    case "damage_sink":
    case "shield_sink":
    case "slow_sink":
    case "siphon_sink":
    case "reflector":
    case "mana_sink":
      return true;
    case "conduit":
    case "crossover":
    case "skimmer":
    case "momentum":
    case "spacer":
      return false;
  }
}

/** True for tiles that carry a subtle full-bleed ceramic tint + hairline border (machines, skimmer, momentum). */
export function hasTintedSurface(kind: TileKind): boolean {
  return isMachineTile(kind) || kind === "skimmer" || kind === "momentum";
}

/** Subtle recessed matte chassis fill tinted cleanly by machine archetype. */
export function machineTintFill(kind: TileKind): string {
  switch (kind) {
    case "producer":
    case "rotary_producer":
      return "#F3EFE5";
    case "resonator":
      return "#FAF0E2";
    case "reactive_producer":
      return "#F7EEEB";
    case "multiplier":
    case "shuttle_doubler":
      return "#E6F5EC";
    case "adder":
      return "#E2F5F1";
    case "combiner":
      return "#E1F5F3";
    case "accumulator":
      return "#FBF1E3";
    case "alternator":
      return "#EDF1F6";
    case "splitter":
      return "#EEF0F6";
    case "sync_gate":
      return "#EAEFF4";
    case "portal_in":
    case "portal_out":
      return "#F8E8FA";
    case "wrapper_in":
    case "wrapper_out":
      return "#E0F2FE";
    case "harmonic":
      return "#FCE7F3";
    case "damage_sink":
      return "#FCEAE7";
    case "shield_sink":
      return "#E8EFFC";
    case "slow_sink":
      return "#EFEAFB";
    case "siphon_sink":
      return "#FAE8FF";
    case "reflector":
      return "#ECFEFF";
    case "mana_sink":
      return "#E0F5F2";
    case "skimmer":
      return "#FAF4EA";
    case "momentum":
      return "#FBF4EC";
    case "conduit":
    case "crossover":
    case "spacer":
      return PALETTE.slab;
  }
}

/**
 * Builds a clean curved quadratic Bézier tether arc between `portal_in` and `portal_out`,
 * returning the SVG path, control point, midpoint on the curve, and tangent angle at the midpoint.
 */
export function buildPortalArcPath(
  from: Point,
  to: Point,
): { d: string; ctrl: Point; mid: Point; angleDeg: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const bow = Math.min(72, Math.max(24, dist * 0.24));
  // Perpendicular unit vector bowing cleanly away from the straight chord
  const nx = -dy / dist;
  const ny = dx / dist;
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const ctrl = { x: mx + nx * bow, y: my + ny * bow };
  // Exact quadratic Bézier midpoint at t = 0.5
  const mid = {
    x: 0.25 * from.x + 0.5 * ctrl.x + 0.25 * to.x,
    y: 0.25 * from.y + 0.5 * ctrl.y + 0.25 * to.y,
  };
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const d = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
  return { d, ctrl, mid, angleDeg };
}

/** Samples a point at parameter `t ∈ [0, 1]` on the quadratic Bézier curve `from → ctrl → to`. */
export function quadBezierPoint(from: Point, ctrl: Point, to: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * from.x + 2 * u * t * ctrl.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * ctrl.y + t * t * to.y,
  };
}

/**
 * Builds a sweeping causal energy arc (Retaliation Core counter-arc / Overflow Core siphon)
 * with a gentle outward bow even when `from` and `to` share the same column.
 */
export function buildCausalArcPath(
  from: Point,
  to: Point,
  bowSign = 1,
): { d: string; ctrl: Point; mid: Point } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const bow = Math.min(58, Math.max(22, dist * 0.22)) * (bowSign >= 0 ? 1 : -1);
  const nx = -dy / dist;
  const ny = dx / dist;
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const ctrl = { x: mx + nx * bow, y: my + ny * bow };
  const mid = quadBezierPoint(from, ctrl, to, 0.5);
  const d = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
  return { d, ctrl, mid };
}

/**
 * Builds a true sinusoidal standing-wave SVG path pinned at `from` and `to`,
 * oscillating smoothly along the bridge perpendicular (used by the Resonator).
 */
export function buildStandingWavePath(
  from: Point,
  to: Point,
  amplitude: number,
  halfWaves = 3,
  samples = 22,
): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const parts: string[] = [];
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const envelope = Math.sin(u * Math.PI);
    const wave = Math.sin(u * Math.PI * halfWaves);
    const offset = amplitude * envelope * wave;
    const px = from.x + dx * u + nx * offset;
    const py = from.y + dy * u + ny * offset;
    parts.push(`${i === 0 ? "M" : "L"} ${px.toFixed(1)} ${py.toFixed(1)}`);
  }
  return parts.join(" ");
}

/**
 * Samples a jagged luminous energy bolt segment along a quadratic Bézier curve
 * between parameters `uStart` and `uEnd` (used by Retaliation Core counter-bolts).
 */
export function buildEnergyBoltPath(
  from: Point,
  ctrl: Point,
  to: Point,
  uStart: number,
  uEnd: number,
  phase: number,
  jitterAmp = 6.5,
  steps = 12,
): string {
  const a = clamp01(uStart);
  const b = clamp01(uEnd);
  if (b - a < 0.01) return "";
  const parts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const u = lerp(a, b, frac);
    const pt = quadBezierPoint(from, ctrl, to, u);
    // Tangent along quadratic Bézier
    const tx = 2 * (1 - u) * (ctrl.x - from.x) + 2 * u * (to.x - ctrl.x);
    const ty = 2 * (1 - u) * (ctrl.y - from.y) + 2 * u * (to.y - ctrl.y);
    const tLen = Math.hypot(tx, ty) || 1;
    const nx = -ty / tLen;
    const ny = tx / tLen;
    // Pin ends smoothly, crisp alternating zigzag in middle
    const env = Math.sin(frac * Math.PI);
    const zig = (i % 2 === 0 ? 1 : -1) * Math.sin(u * 23 + phase * 18);
    const off = jitterAmp * env * zig;
    parts.push(`${i === 0 ? "M" : "L"} ${(pt.x + nx * off).toFixed(1)} ${(pt.y + ny * off).toFixed(1)}`);
  }
  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// Crossover Dual-Orb Overpass / Underpass Geometry (Zero Overlap!)
// ---------------------------------------------------------------------------

/** Elevated overpass orb (Lane A) offset along `laneA.out` and radius. */
export const CROSSOVER_DUAL_A_OFFSET = 19;
export const CROSSOVER_DUAL_A_R = 15;
/** Underpass orb (Lane B) offset along `laneB.in` (opposite `laneB.out`) and radius. */
export const CROSSOVER_DUAL_B_OFFSET = 23;
export const CROSSOVER_DUAL_B_R = 13;

/**
 * Exact resting/arrival seat for an orb on a dual-occupied Crossover tile:
 * - Lane A sits prominently ON TOP of the elevated bridge deck (+19px toward `laneA.out`, r = 15)
 * - Lane B tucks cleanly at the underpass entrance (+23px toward `laneB.in`, r = 13)
 * Euclidean center separation = hypot(19, 23) = 29.83px > 15 + 13 = 28px (zero overlap!).
 */
export function crossoverDualOrbSeat(
  cx: number,
  cy: number,
  cellDef: PieceCellDef,
  rotation: Rotation,
  lane: CrossoverLaneId,
  flipped = false,
): { x: number; y: number; radius: number } {
  const cfg = getCrossoverConfig(cellDef);
  if (lane === "A") {
    const d = DIR_DELTA[transformDir(cfg.laneA.out, rotation, flipped)];
    return {
      x: cx + d.dx * CROSSOVER_DUAL_A_OFFSET,
      y: cy + d.dy * CROSSOVER_DUAL_A_OFFSET,
      radius: CROSSOVER_DUAL_A_R,
    };
  }
  const d = DIR_DELTA[transformDir(cfg.laneB.in, rotation, flipped)];
  return {
    x: cx + d.dx * CROSSOVER_DUAL_B_OFFSET,
    y: cy + d.dy * CROSSOVER_DUAL_B_OFFSET,
    radius: CROSSOVER_DUAL_B_R,
  };
}

// ---------------------------------------------------------------------------
// Momentum Bend Sculpted Curved Busbar & Chevron Geometry
// ---------------------------------------------------------------------------

export interface MomentumChevronPose {
  idx: number;
  x: number;
  y: number;
  angle: number;
}

export interface MomentumElbowGeometry {
  outerRail: string;
  innerRail: string;
  chevrons: MomentumChevronPose[];
  inFin: { x: number; y: number; angle: number };
  outFin: { x: number; y: number; angle: number };
}

/**
 * Computes sculpted curved flanking busbar paths, 3 centerline chevrons (entry, 45° apex, exit),
 * and entry/exit induction fins for a 90° Momentum Bend cell (`inDir` → `outDir`).
 */
export function buildMomentumElbowGeometry(
  cx: number,
  cy: number,
  inDir: Direction,
  outDir: Direction,
  scale = 1,
): MomentumElbowGeometry {
  const dIn = DIR_DELTA[inDir];
  const dOut = DIR_DELTA[outDir];
  const half = 46 * scale;
  const railOff = 14.5 * scale;

  // Inner corner of the 90° bend lies in direction (dIn + dOut)
  const pInCenter = { x: cx + dIn.dx * half, y: cy + dIn.dy * half };
  const pOutCenter = { x: cx + dOut.dx * half, y: cy + dOut.dy * half };

  const makeOffsetCurve = (sign: 1 | -1): string => {
    // sign = +1 shifts toward inner corner (dOut on entry leg, dIn on exit leg); sign = -1 shifts outward
    const p1 = { x: pInCenter.x + dOut.dx * railOff * sign, y: pInCenter.y + dOut.dy * railOff * sign };
    const p2 = { x: pOutCenter.x + dIn.dx * railOff * sign, y: pOutCenter.y + dIn.dy * railOff * sign };
    const bend = (sign === 1 ? 26 : 16) * scale;
    const ctrl = {
      x: cx + (dIn.dx + dOut.dx) * railOff * sign,
      y: cy + (dIn.dy + dOut.dy) * railOff * sign,
    };
    const b1 = {
      x: ctrl.x + dIn.dx * Math.max(4 * scale, bend - railOff * sign),
      y: ctrl.y + dIn.dy * Math.max(4 * scale, bend - railOff * sign),
    };
    const b2 = {
      x: ctrl.x + dOut.dx * Math.max(4 * scale, bend - railOff * sign),
      y: ctrl.y + dOut.dy * Math.max(4 * scale, bend - railOff * sign),
    };
    return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${b1.x.toFixed(1)} ${b1.y.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${b2.x.toFixed(1)} ${b2.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  };

  // Entry, 45° apex, and exit chevron poses along the curved track
  const entryAngle = dirAngleDeg(opposite(inDir));
  const exitAngle = dirAngleDeg(outDir);
  const apexVecX = -dIn.dx + dOut.dx;
  const apexVecY = -dIn.dy + dOut.dy;
  const apexAngle = (Math.atan2(apexVecY, apexVecX) * 180) / Math.PI;
  const apexOffset = 5.5 * scale;

  const chevrons: MomentumChevronPose[] = [
    {
      idx: 0,
      x: cx + dIn.dx * 25 * scale,
      y: cy + dIn.dy * 25 * scale,
      angle: entryAngle,
    },
    {
      idx: 1,
      x: cx + (dIn.dx + dOut.dx) * apexOffset,
      y: cy + (dIn.dy + dOut.dy) * apexOffset,
      angle: apexAngle,
    },
    {
      idx: 2,
      x: cx + dOut.dx * 25 * scale,
      y: cy + dOut.dy * 25 * scale,
      angle: exitAngle,
    },
  ];

  return {
    innerRail: makeOffsetCurve(1),
    outerRail: makeOffsetCurve(-1),
    chevrons,
    inFin: { x: cx + dIn.dx * 37 * scale, y: cy + dIn.dy * 37 * scale, angle: entryAngle },
    outFin: { x: cx + dOut.dx * 37 * scale, y: cy + dOut.dy * 37 * scale, angle: exitAngle },
  };
}

/**
 * Builds a smooth rounded-corner SVG path connecting a sequence of grid cell coordinates
 * (used for `+2` / `+3` orb journey breadcrumb trails).
 */
export function buildBreadcrumbPath(
  points: ReadonlyArray<{ x: number; y: number }>,
  cornerRadius = 18,
): string {
  if (points.length < 2) return "";
  const centers = points.map((p) => cellCenter(p.x, p.y));
  if (centers.length === 2) {
    return `M ${centers[0].x.toFixed(1)} ${centers[0].y.toFixed(1)} L ${centers[1].x.toFixed(1)} ${centers[1].y.toFixed(1)}`;
  }
  const parts: string[] = [`M ${centers[0].x.toFixed(1)} ${centers[0].y.toFixed(1)}`];
  for (let i = 1; i < centers.length - 1; i++) {
    const prev = centers[i - 1];
    const curr = centers[i];
    const next = centers[i + 1];
    const vx1 = curr.x - prev.x;
    const vy1 = curr.y - prev.y;
    const len1 = Math.hypot(vx1, vy1) || 1;
    const vx2 = next.x - curr.x;
    const vy2 = next.y - curr.y;
    const len2 = Math.hypot(vx2, vy2) || 1;
    const r = Math.min(cornerRadius, len1 * 0.4, len2 * 0.4);
    const pBefore = { x: curr.x - (vx1 / len1) * r, y: curr.y - (vy1 / len1) * r };
    const pAfter = { x: curr.x + (vx2 / len2) * r, y: curr.y + (vy2 / len2) * r };
    parts.push(`L ${pBefore.x.toFixed(1)} ${pBefore.y.toFixed(1)}`);
    parts.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${pAfter.x.toFixed(1)} ${pAfter.y.toFixed(1)}`);
  }
  const last = centers[centers.length - 1];
  parts.push(`L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`);
  return parts.join(" ");
}

export function tileAccentColor(kind: TileKind): string {
  switch (kind) {
    case "damage_sink":
    case "reactive_producer":
      return PALETTE.dmg;
    case "shield_sink":
      return PALETTE.shield;
    case "slow_sink":
      return PALETTE.slow;
    case "siphon_sink":
      return PALETTE.siphon;
    case "reflector":
      return PALETTE.reflector;
    case "mana_sink":
      return PALETTE.mana;
    case "multiplier":
    case "shuttle_doubler":
      return PALETTE.mult;
    case "adder":
      return PALETTE.adder;
    case "combiner":
      return PALETTE.combiner;
    case "accumulator":
      return PALETTE.acc;
    case "resonator":
      return PALETTE.resonator;
    case "alternator":
      return PALETTE.alt;
    case "splitter":
      return PALETTE.split;
    case "sync_gate":
      return PALETTE.sync;
    case "portal_in":
    case "portal_out":
      return PALETTE.portal;
    case "wrapper_in":
    case "wrapper_out":
      return PALETTE.wrapper;
    case "harmonic":
      return PALETTE.harmonic;
    case "momentum":
      return PALETTE.momentum;
    case "skimmer":
      return PALETTE.skimmer;
    case "crossover":
      return PALETTE.ink;
    case "producer":
    case "rotary_producer":
      return PALETTE.ink;
    case "conduit":
      return PALETTE.ink;
    case "spacer":
      return PALETTE.ink3;
  }
}

export function echoToneColors(tone: CellEcho["tone"]): { bg: string; stroke: string; text: string } {
  switch (tone) {
    case "dmg":
      return { bg: "#FCEAE7", stroke: PALETTE.dmg, text: PALETTE.dmg };
    case "shd":
      return { bg: "#E8EFFC", stroke: PALETTE.shield, text: PALETTE.shield };
    case "ice":
      return { bg: "#EFEAFB", stroke: PALETTE.slow, text: PALETTE.slow };
    case "mult":
      return { bg: "#E6F5EC", stroke: PALETTE.mult, text: PALETTE.mult };
    case "warn":
      return { bg: "#FBF1E3", stroke: PALETTE.acc, text: PALETTE.acc };
    case "neutral":
    default:
      return { bg: "#EFECE4", stroke: PALETTE.hairline, text: PALETTE.ink2 };
  }
}

// ---------------------------------------------------------------------------
// Animation Easing Helpers
// ---------------------------------------------------------------------------

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeOutBack(t: number, c1 = 1.70158): number {
  const x = clamp01(t);
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}
