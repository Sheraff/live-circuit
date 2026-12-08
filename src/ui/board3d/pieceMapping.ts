// Engine pieces -> 3D tiles (pure: no three.js, no DOM).
//
// Every engine cell is matched on its WORLD ports (`getPieceCells`, pose applied) against the tile models:
// a model fits a cell when one of its 8 poses (`flipped` x 4 quarter turns, the 3D board's convention:
// mirror east <-> west in the tile frame, THEN turn counter-clockwise) carries its inputs exactly onto the
// cell's inputs and its outputs exactly onto the cell's outputs. Matching on ports rather than trusting a
// per-piece table makes the pose correct by construction for every rotation / flip of every piece and of
// every rival twin (whose cells are authored pre-rotated), and for each cell of a welded multi-cell piece.
//
//   * Arc 1 hardware (+ rival twins): its dedicated model.
//   * The 1x3 Resonator and the 1x2 Shuttle 2x: their multi-cell hero model, matched as a group of cells.
//   * Any other cell (Arc 2/3 hardware, or Arc 1 hardware whose port layout no model has, e.g. the welded
//     Splitter of a Split Guard): an honest stand-in + a crisp 2D short-label badge in the HUD overlay. A
//     one-in / one-out cell stands in as a plain rail (orbs keep rolling on rails), anything else as the
//     blank ceramic tile.
//   * Pylons (`board.blockedCells`): the blank ceramic tile, on purpose.
import { DIR_DELTA, DIRECTIONS, getAlternatorOutputs, getPieceCells, isBidirectionalCell, OPPOSITE, transformDir } from "../../engine/geometry";
import type { BoardState, Direction, PieceCellDef, PieceDefinition, PieceDefs, PlacedPiece, Ports, TileKind } from "../../engine/types";
import { tileMeta } from "./assetMeta";
import { normalizeQuarterTurns, tileLocalToGrid, transformPortSide } from "./boardCoords";
import type { BoardSide, GhostPortArrow, PlacedTile3D, PortSide, TileAssetId, TilePortRef } from "./types";

// ---------------------------------------------------------------------------------------------
// the models' ports (tile frame). Single-cell roles follow each model's track: `TileMeta.path` runs
// from its input to its output (cores: from the dish out; sinks: into the cup)
// ---------------------------------------------------------------------------------------------

export interface PortRoles {
  readonly ins: readonly PortSide[];
  readonly outs: readonly PortSide[];
}

export const SINGLE_TILE_PORTS = {
  pulse_core: { ins: [], outs: ["E"] },
  heavy_core: { ins: [], outs: ["E"] },
  booster_coil: { ins: ["W"], outs: ["E"] },
  rail_cannon: { ins: ["W"], outs: [] },
  aegis_clamp: { ins: ["W"], outs: [] },
  splitter: { ins: ["W"], outs: ["N", "S"] },
  skim_pipe: { ins: ["W"], outs: ["E", "S"] },
  // outs: [turned (TileMeta.path), straight (anchors.straight)]
  alternator_gate: { ins: ["W"], outs: ["S", "E"] },
  momentum_bend: { ins: ["W"], outs: ["S"] },
  momentum_rail: { ins: ["W"], outs: ["E"] },
  combiner: { ins: ["W", "S"], outs: ["E"] },
  capacitor: { ins: ["W", "S"], outs: ["E"] },
  straight_pipe: { ins: ["W"], outs: ["E"] },
  elbow_pipe: { ins: ["E"], outs: ["N"] },
  empty_ceramic: { ins: [], outs: [] },
} as const satisfies Record<Exclude<TileAssetId, "resonator" | "shuttle_2x" | "echo_frame">, PortRoles>;

export type SingleTileAssetId = keyof typeof SINGLE_TILE_PORTS;
export type HeroTileAssetId = "resonator" | "shuttle_2x" | "echo_frame";

export const HERO_TILE_IDS: readonly HeroTileAssetId[] = ["resonator", "shuttle_2x", "echo_frame"];

/** A cell of a multi-cell model (tile frame, `[i, j]` with j north) with its ports. */
export interface HeroCell {
  readonly cell: readonly [number, number];
  readonly ins: readonly PortSide[];
  readonly outs: readonly PortSide[];
}

/** The cells of a multi-cell model and their ports, read from its metadata (`TileMeta.ports`). */
export function heroCells(id: HeroTileAssetId): readonly HeroCell[] {
  const meta = tileMeta(id);
  const cells = meta.cells ?? [[0, 0]];
  return cells.map(([i, j]) => {
    const refs = meta.ports.filter((p): p is TilePortRef => typeof p === "object" && p.cell[0] === i && p.cell[1] === j);
    return {
      cell: [i, j] as const,
      ins: refs.filter((p) => p.role === "in").map((p) => p.side),
      outs: refs.filter((p) => p.role === "out").map((p) => p.side),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// poses
// ---------------------------------------------------------------------------------------------

export interface TilePose3D {
  readonly quarterTurnsCCW: 0 | 1 | 2 | 3;
  readonly flipped: boolean;
}

/** The 8 poses, unmirrored first (a mirrored tile is only used when no turn alone fits). */
export const POSES_3D: readonly TilePose3D[] = [false, true].flatMap((flipped) =>
  ([0, 1, 2, 3] as const).map((quarterTurnsCCW) => ({ quarterTurnsCCW, flipped })),
);

const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((d) => b.includes(d));

/** Where a model's ports face once posed. */
export function posePorts(roles: PortRoles, pose: TilePose3D): { ins: PortSide[]; outs: PortSide[] } {
  return {
    ins: roles.ins.map((s) => transformPortSide(s, pose.quarterTurnsCCW, pose.flipped)),
    outs: roles.outs.map((s) => transformPortSide(s, pose.quarterTurnsCCW, pose.flipped)),
  };
}

/** The first pose (unmirrored first) carrying `roles` exactly onto the world ports `ins` / `outs`, or null. */
export function solvePose(roles: PortRoles, ins: readonly Direction[], outs: readonly Direction[]): TilePose3D | null {
  for (const pose of POSES_3D) {
    const p = posePorts(roles, pose);
    if (sameSet(p.ins, ins) && sameSet(p.outs, outs)) return pose;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// cells
// ---------------------------------------------------------------------------------------------

/** World-frame ports of an engine cell, split by role, in N E S W order. */
export interface WorldPorts {
  readonly ins: Direction[];
  readonly outs: Direction[];
}

const DIRS: readonly Direction[] = ["N", "E", "S", "W"];

export function worldPortsOf(ports: Readonly<Record<Direction, string>>): WorldPorts {
  return { ins: DIRS.filter((d) => ports[d] === "input"), outs: DIRS.filter((d) => ports[d] === "output") };
}

/** Engine cell kinds that have a dedicated model, and the models to try (in order). */
function candidatesFor(cell: PieceCellDef): readonly SingleTileAssetId[] {
  switch (cell.kind) {
    case "producer":
      // Heavy Core: the slow, heavy producers (3 every 3 ticks; the rival's Feeder Core: 2 every 3)
      return (cell.producer?.cadence ?? 2) >= 3 || (cell.producer?.value ?? 2) >= 3 ? ["heavy_core"] : ["pulse_core"];
    case "conduit":
      return ["straight_pipe", "elbow_pipe"];
    case "adder":
      return ["booster_coil"];
    case "damage_sink":
      return ["rail_cannon"];
    case "shield_sink":
      return ["aegis_clamp"];
    case "splitter":
      return ["splitter"];
    case "skimmer":
      return ["skim_pipe"];
    case "alternator":
      return ["alternator_gate"];
    case "momentum":
      return ["momentum_bend", "momentum_rail"];
    case "combiner":
      return ["combiner"];
    case "accumulator":
      return ["capacitor"];
    default:
      return [];
  }
}

/** Short HUD label of an engine cell drawn on a stand-in model. */
export function fallbackLabel(def: PieceDefinition, cell: PieceCellDef): string {
  if (def.cells.length === 1) return def.shortLabel;
  switch (cell.kind as string) {
    case "producer":
      return "PLS";
    case "conduit":
      return "PIPE";
    case "adder":
      return `+${cell.adder?.delta ?? 2}`;
    case "multiplier":
      return `${cell.multiplier?.factor ?? 2}×`;
    case "accumulator":
      return "CAP";
    case "damage_sink":
      return "DMG";
    case "shield_sink":
      return "SHD";
    case "slow_sink":
      return "SLW";
    case "spacer":
      return "BLK";
    case "alternator":
      return "ALT";
    case "splitter":
      return "SPL";
    case "crossover":
      return "XOV";
    case "mana_sink":
      return "MNA";
    case "sync_gate":
      return "SNC";
    case "resonator":
      return "RES";
    case "reactive_producer":
      return "RCT";
    case "skimmer":
      return "SKM";
    case "portal_in":
      return "P-IN";
    case "portal_out":
      return "P-OUT";
    case "rotary_producer":
      return "ROT";
    case "momentum":
      return "MOM";
    case "combiner":
      return "CMB";
    case "wrapper_in":
      return "+IN";
    case "wrapper_out":
      return "OUT";
    case "harmonic":
      return "HRM";
    case "shuttle_doubler":
      return "2×⇄";
    case "siphon_sink":
      return "SPH";
    case "reflector":
      return "RFL";
    default:
      return def.shortLabel;
  }
}

export interface SingleMatch {
  readonly assetId: SingleTileAssetId;
  readonly pose: TilePose3D;
  /** Not the cell's own hardware: a stand-in (rail / blank tile) that gets a HUD badge. */
  readonly fallback: boolean;
}

/** The model and pose for one engine cell with world ports `ports`. Always succeeds (stand-ins last). */
export function matchSingleCell(cell: PieceCellDef, ports: WorldPorts): SingleMatch {
  for (const assetId of candidatesFor(cell)) {
    const pose = solvePose(SINGLE_TILE_PORTS[assetId], ports.ins, ports.outs);
    if (pose) return { assetId, pose, fallback: false };
  }
  if (ports.ins.length === 1 && ports.outs.length === 1) {
    for (const assetId of ["straight_pipe", "elbow_pipe"] as const) {
      const pose = solvePose(SINGLE_TILE_PORTS[assetId], ports.ins, ports.outs);
      if (pose) return { assetId, pose, fallback: true };
    }
  }
  return { assetId: "empty_ceramic", pose: { quarterTurnsCCW: 0, flipped: false }, fallback: true };
}

// ---------------------------------------------------------------------------------------------
// multi-cell hero models
// ---------------------------------------------------------------------------------------------

interface GroupCell {
  readonly x: number;
  readonly y: number;
  readonly cellIndex: number;
  readonly ports: WorldPorts;
  readonly kind?: TileKind;
}

export interface HeroMatch {
  readonly assetId: HeroTileAssetId;
  readonly pose: TilePose3D;
  /** The engine cell (or open socket cell, for Echo Frame) the model's origin `[0, 0]` stands on. */
  readonly origin: { readonly x: number; readonly y: number; readonly cellIndex: number };
  /** Engine cell index -> the model cell (tile frame) it is. */
  readonly cellOf: ReadonlyMap<number, readonly [number, number]>;
}

/** Fits a multi-cell model onto exactly the cells `group` (positions AND ports), or null. */
export function matchHero(assetId: HeroTileAssetId, group: readonly GroupCell[]): HeroMatch | null {
  const model = heroCells(assetId);
  if (model.length !== group.length || !model.length) return null;
  const at = new Map(group.map((c) => [`${c.x},${c.y}`, c]));
  for (const g0 of group) {
    for (const pose of POSES_3D) {
      const d0 = tileLocalToGrid(model[0].cell[0], model[0].cell[1], pose.quarterTurnsCCW, pose.flipped);
      const ox = g0.x - Math.round(d0.dx);
      const oy = g0.y - Math.round(d0.dy);
      const cellOf = new Map<number, readonly [number, number]>();
      let ok = true;
      for (const m of model) {
        const { dx, dy } = tileLocalToGrid(m.cell[0], m.cell[1], pose.quarterTurnsCCW, pose.flipped);
        const g = at.get(`${ox + Math.round(dx)},${oy + Math.round(dy)}`);
        if (!g || cellOf.has(g.cellIndex)) { ok = false; break; }
        if (assetId === "echo_frame") {
          const wantKind: TileKind = m.cell[0] < 0 ? "wrapper_in" : "wrapper_out";
          if (g.kind !== undefined && g.kind !== wantKind) { ok = false; break; }
        }
        const p = posePorts(m, pose);
        if (!sameSet(p.ins, g.ports.ins) || !sameSet(p.outs, g.ports.outs)) { ok = false; break; }
        cellOf.set(g.cellIndex, m.cell);
      }
      if (ok && cellOf.size === group.length) {
        const originCell = at.get(`${ox},${oy}`);
        const cellIndex = originCell ? originCell.cellIndex : group[0].cellIndex;
        return { assetId, pose, origin: { x: ox, y: oy, cellIndex }, cellOf };
      }
    }
  }
  return null;
}

/** The groups of a piece's cells that could be one hero model: a Resonator core + its wings, a Shuttle's two lanes, or an Echo Frame's entry + exit caps. */
function heroGroups(def: PieceDefinition): { assetId: HeroTileAssetId; cells: number[] }[] {
  const out: { assetId: HeroTileAssetId; cells: number[] }[] = [];
  def.cells.forEach((c, i) => {
    if (c.kind !== "resonator") return;
    const wings = c.resonator?.wingCellIndices ?? def.cells.map((_, j) => j).filter((j) => j !== i);
    if (wings.length === 2 && wings.every((w) => def.cells[w]?.kind === "conduit")) out.push({ assetId: "resonator", cells: [i, ...wings] });
  });
  const lanes = def.cells.flatMap((c, i) => (c.kind === "shuttle_doubler" ? [i] : []));
  if (lanes.length === 2) out.push({ assetId: "shuttle_2x", cells: lanes });
  const win = def.cells.flatMap((c, i) => (c.kind === "wrapper_in" ? [i] : []));
  const wout = def.cells.flatMap((c, i) => (c.kind === "wrapper_out" ? [i] : []));
  if (win.length === 1 && wout.length === 1) out.push({ assetId: "echo_frame", cells: [win[0], wout[0]] });
  return out;
}

// ---------------------------------------------------------------------------------------------
// boards
// ---------------------------------------------------------------------------------------------

/** One engine cell on the 3D board: what stands there and how it is posed. */
export interface CellMapping {
  readonly side: BoardSide;
  readonly x: number;
  readonly y: number;
  readonly instanceId: string | null;
  readonly defId: string | null;
  readonly cellIndex: number;
  readonly kind: TileKind | "pylon";
  readonly cellDef: PieceCellDef | null;
  readonly piece: PlacedPiece | null;
  /** World ports of the engine cell. */
  readonly ports: WorldPorts;
  /** The placement this cell belongs to. */
  readonly tileId: string;
  readonly assetId: TileAssetId;
  /** Pose of the placement (origin cell + turn + mirror). */
  readonly tile: PlacedTile3D;
  /** The model cell this engine cell is (multi-cell models; `[0, 0]` otherwise). */
  readonly modelCell: readonly [number, number];
  /** Drawn on a stand-in model: the HUD shows `badge` over it. */
  readonly fallback: boolean;
  readonly badge: string | null;
}

export interface BoardMapping {
  readonly side: BoardSide;
  readonly tiles: readonly PlacedTile3D[];
  /** `"x,y"` -> the cell. */
  readonly cells: ReadonlyMap<string, CellMapping>;
}

export interface MapBoardOptions {
  /** A piece lifted by a drag: not drawn. */
  readonly hiddenInstanceId?: string | null;
}

export const tileIdFor = (side: BoardSide, instanceId: string, cellIndex: number): string => `${side}:${instanceId}:${cellIndex}`;

/** Every placement and every cell of one board. */
export function mapBoard(side: BoardSide, board: BoardState, pieceDefs: PieceDefs, opts: MapBoardOptions = {}): BoardMapping {
  const tiles: PlacedTile3D[] = [];
  const cells = new Map<string, CellMapping>();

  for (const piece of board.pieces) {
    if (piece.instanceId === opts.hiddenInstanceId) continue;
    const def = pieceDefs[piece.defId];
    if (!def) continue;
    const foot = getPieceCells(piece, def);
    const byIndex = new Map(foot.map((c) => [c.cellIndex, c]));
    const portsOf = (i: number): WorldPorts => worldPortsOf(byIndex.get(i)!.ports);
    const frozen = (i: number): boolean => (piece.cellStates[i]?.frozenTurns ?? 0) > 0;
    const done = new Set<number>();

    for (const group of heroGroups(def)) {
      if (group.cells.some((i) => done.has(i) || !byIndex.has(i))) continue;
      const match = matchHero(group.assetId, group.cells.map((i) => ({ x: byIndex.get(i)!.x, y: byIndex.get(i)!.y, cellIndex: i, ports: portsOf(i), kind: byIndex.get(i)!.cellDef.kind })));
      if (!match) continue;
      const tile: PlacedTile3D = {
        id: tileIdFor(side, piece.instanceId, match.origin.cellIndex),
        side,
        assetId: match.assetId,
        x: match.origin.x,
        y: match.origin.y,
        quarterTurnsCCW: match.pose.quarterTurnsCCW,
        flipped: match.pose.flipped,
        locked: !!piece.locked,
        dimmed: group.cells.some(frozen),
        groupId: `${side}:${piece.instanceId}`,
      };
      tiles.push(tile);
      for (const i of group.cells) {
        const c = byIndex.get(i)!;
        done.add(i);
        cells.set(`${c.x},${c.y}`, {
          side, x: c.x, y: c.y, instanceId: piece.instanceId, defId: piece.defId, cellIndex: i, kind: c.cellDef.kind, cellDef: c.cellDef, piece,
          ports: portsOf(i), tileId: tile.id, assetId: tile.assetId, tile, modelCell: match.cellOf.get(i)!, fallback: false, badge: null,
        });
      }
    }

    for (const c of foot) {
      if (done.has(c.cellIndex)) continue;
      const ports = portsOf(c.cellIndex);
      const m = matchSingleCell(c.cellDef, ports);
      const tile: PlacedTile3D = {
        id: tileIdFor(side, piece.instanceId, c.cellIndex),
        side,
        assetId: m.assetId,
        x: c.x,
        y: c.y,
        quarterTurnsCCW: m.pose.quarterTurnsCCW,
        flipped: m.pose.flipped,
        locked: !!piece.locked,
        dimmed: frozen(c.cellIndex),
        groupId: `${side}:${piece.instanceId}`,
      };
      tiles.push(tile);
      cells.set(`${c.x},${c.y}`, {
        side, x: c.x, y: c.y, instanceId: piece.instanceId, defId: piece.defId, cellIndex: c.cellIndex, kind: c.cellDef.kind, cellDef: c.cellDef, piece,
        ports, tileId: tile.id, assetId: m.assetId, tile, modelCell: [0, 0], fallback: m.fallback, badge: m.fallback ? fallbackLabel(def, c.cellDef) : null,
      });
    }
  }

  for (const b of board.blockedCells ?? []) {
    const key = `${b.x},${b.y}`;
    if (cells.has(key)) continue;
    const tile: PlacedTile3D = { id: `${side}:pylon:${b.x},${b.y}`, side, assetId: "empty_ceramic", x: b.x, y: b.y, quarterTurnsCCW: 0 };
    tiles.push(tile);
    cells.set(key, {
      side, x: b.x, y: b.y, instanceId: null, defId: null, cellIndex: 0, kind: "pylon", cellDef: null, piece: null,
      ports: { ins: [], outs: [] }, tileId: tile.id, assetId: "empty_ceramic", tile, modelCell: [0, 0], fallback: false, badge: null,
    });
  }

  return { side, tiles, cells };
}

/**
 * All 3D tile placements a piece WOULD stand as (placement ghost or thumbnail): hero model or every
 * welded cell at `(x, y)` with engine pose `(rotation, flipped)`.
 */
export function ghostTilesFor(
  def: PieceDefinition,
  x: number,
  y: number,
  rotation: 0 | 1 | 2 | 3,
  flipped: boolean,
): { assetId: TileAssetId; x: number; y: number; quarterTurnsCCW: number; flipped: boolean }[] {
  const piece: PlacedPiece = { instanceId: "__ghost__", defId: def.id, x, y, rotation, flipped, cellStates: def.cells.map(() => emptyCellState()) };
  const mapped = mapBoard("player", { width: 64, height: 64, pieces: [piece] }, { [def.id]: def });
  return mapped.tiles.map((t) => ({
    assetId: t.assetId,
    x: t.x,
    y: t.y,
    quarterTurnsCCW: normalizeQuarterTurns(t.quarterTurnsCCW),
    flipped: !!t.flipped,
  }));
}

/**
 * Legacy single-tile ghost helper (first non-blank placement). Prefer `ghostTilesFor()` for full welds.
 */
export function ghostTileFor(
  def: PieceDefinition,
  x: number,
  y: number,
  rotation: 0 | 1 | 2 | 3,
  flipped: boolean,
): { assetId: TileAssetId; x: number; y: number; quarterTurnsCCW: number; flipped: boolean } | null {
  const list = ghostTilesFor(def, x, y, rotation, flipped);
  return list.find((tile) => tile.assetId !== "empty_ceramic") ?? list[0] ?? null;
}

function emptyCellState() {
  return { orb: null, frozenTurns: 0, overheatTurns: 0, countdown: 0, storedValue: 0, altIndex: 0 as const, secondaryOrb: null };
}

// ---------------------------------------------------------------------------------------------
// routing helpers shared by the stations and the scene adapter
// ---------------------------------------------------------------------------------------------

/** The world direction the next orb leaves an alternator / rotary core through. */
export function alternatorActiveDir(m: CellMapping): Direction | null {
  if (!m.cellDef || !m.piece) return null;
  if (m.cellDef.kind !== "alternator" && m.cellDef.kind !== "rotary_producer") return null;
  const outs = getAlternatorOutputs(m.cellDef);
  const idx = m.piece.cellStates[m.cellIndex]?.altIndex ?? 0;
  return transformDir(outs[idx], m.piece.rotation, !!m.piece.flipped);
}

/** World direction of a model-frame side for a placement. */
export function worldSide(tile: Pick<PlacedTile3D, "quarterTurnsCCW" | "flipped">, side: PortSide): Direction {
  return transformPortSide(side, tile.quarterTurnsCCW, tile.flipped);
}

/**
 * External directional port arrows for a hovered or dragged piece (`getFootprint` / `getPieceCells`).
 * - Internal welded seams between sibling cells of the same piece are skipped.
 * - Pure bidirectional paths (e.g. straight/elbow pipes, booster coils, momentum bends, double bends,
 *   resonator wings) emit NO arrows.
 * - Welded chains that lead from a bidirectional cell into a directional sibling (e.g. Boost Cannon's
 *   booster entry or Core Elbow's elbow exit) inherit that sibling's directionality so the piece's
 *   true entry / exit is shown cleanly outside its perimeter.
 */
export function piecePortArrows(
  cells: readonly { readonly x: number; readonly y: number; readonly cellDef: PieceCellDef; readonly ports: Ports }[],
  side: BoardSide,
): GhostPortArrow[] {
  const byCoord = new Map(cells.map((c) => [`${c.x},${c.y}`, c]));
  const arrows: GhostPortArrow[] = [];

  for (const c of cells) {
    for (const dir of DIRECTIONS) {
      const portRole = c.ports[dir];
      if (portRole === "closed") continue;
      const d = DIR_DELTA[dir];
      // Skip internal seams shared with another cell of the same piece
      if (byCoord.has(`${c.x + d.dx},${c.y + d.dy}`)) continue;

      if (!isBidirectionalCell(c.cellDef)) {
        arrows.push({ side, x: c.x, y: c.y, dir, role: portRole });
        continue;
      }

      // Bidirectional external port: trace inward through sibling cells to see if it feeds a directional cell
      let cur = c;
      let cameFrom: Direction = dir;
      const visited = new Set<string>([`${cur.x},${cur.y}`]);
      while (true) {
        const nextDir = DIRECTIONS.find((nd) => nd !== cameFrom && cur.ports[nd] !== "closed");
        if (!nextDir) break;
        const nd = DIR_DELTA[nextDir];
        const nextKey = `${cur.x + nd.dx},${cur.y + nd.dy}`;
        const sib = byCoord.get(nextKey);
        if (!sib || visited.has(nextKey)) break; // exited to another external port -> fully bidirectional
        const entrySide = OPPOSITE[nextDir];
        const sibRole = sib.ports[entrySide];
        if (sibRole === "closed") break;
        if (!isBidirectionalCell(sib.cellDef)) {
          arrows.push({ side, x: c.x, y: c.y, dir, role: sibRole });
          break;
        }
        visited.add(nextKey);
        cur = sib;
        cameFrom = entrySide;
      }
    }
  }
  return arrows;
}
