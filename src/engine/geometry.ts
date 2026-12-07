import type {
  AccumulatorConfig,
  AdderConfig,
  CrossoverConfig,
  CrossoverLaneId,
  DirectionPair,
  BoardState,
  ManaSinkConfig,
  PortalConfig,
  ReactiveProducerConfig,
  SkimmerConfig,
  CellRuntimeState,
  Direction,
  MultiplierConfig,
  PieceCellDef,
  PieceDefinition,
  PieceDefs,
  PlacedPiece,
  Ports,
  Rotation,
  Side,
  SinkKind,
  SlowSinkConfig,
  TileKind,
} from "./types";

export const DIRECTIONS: readonly Direction[] = ["N", "E", "S", "W"];

export const DIR_DELTA: Readonly<Record<Direction, { dx: number; dy: number }>> = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 },
};

export const OPPOSITE: Readonly<Record<Direction, Direction>> = { N: "S", E: "W", S: "N", W: "E" };

export const SINK_KINDS: readonly SinkKind[] = ["damage_sink", "shield_sink", "slow_sink", "mana_sink", "siphon_sink"];

const BIDIRECTIONAL_KINDS: ReadonlySet<TileKind> = new Set(["conduit", "adder", "momentum"]);

/**
 * Whether a cell is a symmetric 2-port pass-through tile (`conduit`, `adder`, `momentum` with
 * exactly 2 open ports): an orb entering through either open port exits through the other.
 */
export function isBidirectionalCell(cell: Pick<PieceCellDef, "kind" | "ports">): boolean {
  if (!BIDIRECTIONAL_KINDS.has(cell.kind)) return false;
  let open = 0;
  for (const d of DIRECTIONS) {
    if (cell.ports[d] !== "closed") open++;
  }
  return open === 2;
}

/** World-frame directions of all non-closed ports on a cell. */
export function getOpenPortDirs(ports: Ports): Direction[] {
  return DIRECTIONS.filter((d) => ports[d] !== "closed");
}

/**
 * Whether `cell` (with world-frame `worldPorts`) accepts an orb entering from `entrySide`.
 * Bidirectional 2-port cells accept entry on either open port; directional cells require `"input"`.
 */
export function canEnterPort(
  cell: Pick<PieceCellDef, "kind" | "ports">,
  worldPorts: Ports,
  entrySide: Direction,
): boolean {
  return isBidirectionalCell(cell) ? worldPorts[entrySide] !== "closed" : worldPorts[entrySide] === "input";
}

/**
 * Exit direction for an orb leaving a bidirectional 2-port cell.
 * When `enteredFrom` is one of the cell's open ports, exits through the opposite open port;
 * otherwise (e.g. a pre-placed initial orb or a rotated loaded tile) falls back to the canonical `"output"` port.
 */
export function getBidirectionalExit(
  cell: Pick<PieceCellDef, "kind" | "ports">,
  worldPorts: Ports,
  enteredFrom?: Direction,
): Direction | null {
  if (isBidirectionalCell(cell) && enteredFrom && worldPorts[enteredFrom] !== "closed") {
    const other = DIRECTIONS.find((d) => d !== enteredFrom && worldPorts[d] !== "closed");
    if (other) return other;
  }
  return DIRECTIONS.find((d) => worldPorts[d] === "output") ?? null;
}

/** The overheat fields are deprecated and ignored by the engine: multipliers scale without limit. */
export const DEFAULT_MULTIPLIER: Readonly<MultiplierConfig> = {
  factor: 2,
  overheatThreshold: 16,
  overheatLockTurns: 2,
};

export const DEFAULT_ADDER: Readonly<AdderConfig> = { delta: 2 };

export const DEFAULT_MANA_SINK: Readonly<ManaSinkConfig> = { manaGain: 1 };

export const DEFAULT_SKIMMER: Readonly<Required<SkimmerConfig>> = { primaryDir: "N", skimDir: "E", skimAmount: 1 };

export const DEFAULT_PORTAL: Readonly<PortalConfig> = { channel: 0 };

export const DEFAULT_CROSSOVER: Readonly<CrossoverConfig> = {
  laneA: { in: "S", out: "N" },
  laneB: { in: "W", out: "E" },
};

export const DEFAULT_SLOW_SINK: Readonly<SlowSinkConfig> = {
  baseFreezeTurns: 1,
  boostedThreshold: 4,
  boostedFreezeTurns: 2,
};

export function opposite(dir: Direction): Direction {
  return OPPOSITE[dir];
}

export function opposingSide(side: Side): Side {
  return side === "player" ? "enemy" : "player";
}

export function isSinkKind(kind: TileKind): kind is SinkKind {
  return (
    kind === "damage_sink" ||
    kind === "shield_sink" ||
    kind === "slow_sink" ||
    kind === "mana_sink" ||
    kind === "siphon_sink"
  );
}

export function normalizeRotation(value: number): Rotation {
  return (((value % 4) + 4) % 4) as Rotation;
}

export function addRotation(rotation: Rotation, steps: number): Rotation {
  return normalizeRotation(rotation + steps);
}

/** Rotates a direction clockwise by `rotation` quarter turns. */
export function rotateDir(dir: Direction, rotation: Rotation): Direction {
  return DIRECTIONS[(DIRECTIONS.indexOf(dir) + rotation) % 4];
}

/** Returns the world-frame ports of a cell whose local ports are `ports`. */
export function rotatePorts(ports: Ports, rotation: Rotation): Ports {
  const out: Ports = { N: "closed", E: "closed", S: "closed", W: "closed" };
  for (const dir of DIRECTIONS) {
    out[rotateDir(dir, rotation)] = ports[dir];
  }
  return out;
}

/** Rotates a relative cell offset clockwise: `(dx, dy) → (-dy, dx)` per step. */
export function rotateOffset(dx: number, dy: number, rotation: Rotation): { dx: number; dy: number } {
  let rx = dx;
  let ry = dy;
  for (let i = 0; i < rotation; i++) {
    const nx = -ry;
    const ny = rx;
    rx = nx;
    ry = ny;
  }
  // Normalise -0 to 0 so that keys and equality checks stay clean.
  return { dx: rx + 0, dy: ry + 0 };
}

// ---------------------------------------------------------------------------
// Pose transforms: horizontal mirror (`flipped`) then clockwise rotation
// ---------------------------------------------------------------------------

/** Mirrors a direction horizontally: `E ↔ W`, `N` and `S` unchanged. */
export function flipDirX(dir: Direction): Direction {
  return dir === "E" ? "W" : dir === "W" ? "E" : dir;
}

/**
 * Local → world direction for pose `(rotation, flipped)`: mirror horizontally in local space
 * first (when `flipped`), then rotate clockwise by `rotation` quarter turns.
 */
export function transformDir(dir: Direction, rotation: Rotation, flipped = false): Direction {
  return rotateDir(flipped ? flipDirX(dir) : dir, rotation);
}

/** Local → world cell offset for pose `(rotation, flipped)` (mirror `dx → -dx` first, then rotate). */
export function transformOffset(dx: number, dy: number, rotation: Rotation, flipped = false): { dx: number; dy: number } {
  return rotateOffset(flipped ? -dx : dx, dy, rotation);
}

/** World-frame ports of a cell whose local ports are `ports`, for pose `(rotation, flipped)`. */
export function transformPorts(ports: Ports, rotation: Rotation, flipped = false): Ports {
  const out: Ports = { N: "closed", E: "closed", S: "closed", W: "closed" };
  for (const dir of DIRECTIONS) {
    out[transformDir(dir, rotation, flipped)] = ports[dir];
  }
  return out;
}

/**
 * Pose after a screen-space horizontal mirror of pose `(rotation, flipped)`:
 * `M · R^r · M^f = R^(-r) · M^(!f)`. An involution; rotating clockwise afterwards is still
 * `addRotation(rotation, 1)` with `flipped` unchanged.
 */
export function flipPose(rotation: Rotation, flipped = false): { rotation: Rotation; flipped: boolean } {
  return { rotation: normalizeRotation(-rotation), flipped: !flipped };
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function inBounds(board: Pick<BoardState, "width" | "height">, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < board.width && y < board.height;
}

export interface FootprintCell {
  x: number;
  y: number;
  cellIndex: number;
  cellDef: PieceCellDef;
  /** World-frame ports. */
  ports: Ports;
}

/**
 * World-frame cells a piece definition would occupy when anchored at `(x, y)` with pose
 * `(rotation, flipped)`.
 */
export function getFootprint(
  def: PieceDefinition,
  x: number,
  y: number,
  rotation: Rotation,
  flipped = false,
): FootprintCell[] {
  return def.cells.map((cellDef, cellIndex) => {
    const off = transformOffset(cellDef.dx, cellDef.dy, rotation, flipped);
    return {
      x: x + off.dx,
      y: y + off.dy,
      cellIndex,
      cellDef,
      ports: transformPorts(cellDef.ports, rotation, flipped),
    };
  });
}

export function getPieceCells(piece: PlacedPiece, def: PieceDefinition): FootprintCell[] {
  return getFootprint(def, piece.x, piece.y, piece.rotation, Boolean(piece.flipped));
}

/**
 * Validates that a footprint fits on the board: in bounds, not on a blocked cell, not
 * overlapping any other piece (the piece with `ignoreInstanceId` is ignored), and not
 * self-overlapping.
 */
export function validateFootprint(
  board: BoardState,
  pieceDefs: PieceDefs,
  cells: ReadonlyArray<{ x: number; y: number }>,
  ignoreInstanceId?: string,
): { ok: true } | { ok: false; reason: string } {
  const occupied = new Set<string>();
  for (const piece of board.pieces) {
    if (piece.instanceId === ignoreInstanceId) continue;
    const def = pieceDefs[piece.defId];
    if (!def) continue;
    for (const c of getPieceCells(piece, def)) occupied.add(cellKey(c.x, c.y));
  }
  const blocked = new Set((board.blockedCells ?? []).map((c) => cellKey(c.x, c.y)));
  const own = new Set<string>();
  for (const c of cells) {
    const key = cellKey(c.x, c.y);
    if (!inBounds(board, c.x, c.y)) return { ok: false, reason: `Cell (${c.x}, ${c.y}) is out of bounds` };
    if (blocked.has(key)) return { ok: false, reason: `Cell (${c.x}, ${c.y}) is blocked` };
    if (occupied.has(key)) return { ok: false, reason: `Cell (${c.x}, ${c.y}) is occupied` };
    if (own.has(key)) return { ok: false, reason: `Piece overlaps itself at (${c.x}, ${c.y})` };
    own.add(key);
  }
  return { ok: true };
}

export function getMultiplierConfig(cell: PieceCellDef): MultiplierConfig {
  return { ...DEFAULT_MULTIPLIER, ...cell.multiplier };
}

export function getSlowSinkConfig(cell: PieceCellDef): SlowSinkConfig {
  return { ...DEFAULT_SLOW_SINK, ...cell.slowSink };
}

export function getAccumulatorConfig(cell: PieceCellDef): AccumulatorConfig {
  return cell.accumulator ?? { releaseEvery: 3 };
}

export function getAdderConfig(cell: PieceCellDef): AdderConfig {
  return { ...DEFAULT_ADDER, ...cell.adder };
}

export function getManaSinkConfig(cell: PieceCellDef): ManaSinkConfig {
  return { ...DEFAULT_MANA_SINK, ...cell.manaSink };
}

export function getSkimmerConfig(cell: PieceCellDef): Required<SkimmerConfig> {
  return { ...DEFAULT_SKIMMER, ...cell.skimmer };
}

export function getPortalChannel(cell: PieceCellDef): number {
  return (cell.portal ?? DEFAULT_PORTAL).channel;
}

export function getReactiveProducerConfig(cell: PieceCellDef): ReactiveProducerConfig {
  return cell.reactiveProducer ?? { trigger: "damage_taken" };
}

/** Piece-cell indices a resonator sums: its configured wings, or every other cell of the piece. */
export function getResonatorWings(def: PieceDefinition, cellIndex: number): number[] {
  const cfg = def.cells[cellIndex]?.resonator;
  if (cfg) return cfg.wingCellIndices.filter((i) => i !== cellIndex && i >= 0 && i < def.cells.length);
  return def.cells.map((_, i) => i).filter((i) => i !== cellIndex);
}

/** Skim arithmetic: `v > skim` → `[v - skim, skim]`; otherwise `[v, 0]` (the orb passes whole). */
export function skimValue(value: number, skimAmount: number): [number, number] {
  if (skimAmount <= 0 || value <= skimAmount) return [value, 0];
  return [value - skimAmount, skimAmount];
}

/** Momentum arithmetic: the streak grows by one per consecutive rail and adds itself to the orb. */
export function momentumStep(value: number, streak: number): { value: number; streak: number } {
  const next = streak + 1;
  return { value: value + next, streak: next };
}

/** Local-frame output ports of a cell, in `N, E, S, W` order. */
function localOutputs(cell: PieceCellDef): Direction[] {
  return DIRECTIONS.filter((d) => cell.ports[d] === "output");
}

function pairFromPorts(cell: PieceCellDef): DirectionPair {
  const outs = localOutputs(cell);
  const a = outs[0] ?? "N";
  return [a, outs[1] ?? a];
}

/** Local-frame `[outputA, outputB]` of an alternator cell. */
export function getAlternatorOutputs(cell: PieceCellDef): DirectionPair {
  return cell.alternator?.outputs ?? pairFromPorts(cell);
}

/** Local-frame output pair of a splitter cell (both outputs receive the same `⌈v/2⌉` orb). */
export function getSplitterOutputs(cell: PieceCellDef): DirectionPair {
  return cell.splitter?.outputs ?? pairFromPorts(cell);
}

export function getCrossoverConfig(cell: PieceCellDef): CrossoverConfig {
  return cell.crossover ?? DEFAULT_CROSSOVER;
}

/**
 * World-frame lane an orb joins when it enters a crossover through world side `entrySide`
 * (the side of the crossover cell facing the sender), or `null` if no lane starts there.
 */
export function crossoverLaneForEntry(
  cell: PieceCellDef,
  rotation: Rotation,
  entrySide: Direction,
  flipped = false,
): CrossoverLaneId | null {
  const cfg = getCrossoverConfig(cell);
  if (transformDir(cfg.laneA.in, rotation, flipped) === entrySide) return "A";
  if (transformDir(cfg.laneB.in, rotation, flipped) === entrySide) return "B";
  return null;
}

/**
 * Symmetric round-up splitter arithmetic: both outputs receive `⌈v/2⌉`
 * (`1 → 1/1`, `2 → 1/1`, `3 → 2/2`, `4 → 2/2`); `v <= 0` → `[0, 0]`.
 */
export function splitValue(value: number): [number, number] {
  if (value <= 0) return [0, 0];
  const half = Math.ceil(value / 2);
  return [half, half];
}

/** Freeze duration a slow sink applies for an orb of `value`. */
export function slowFreezeDuration(cell: PieceCellDef, value: number): number {
  const cfg = getSlowSinkConfig(cell);
  return value >= cfg.boostedThreshold ? cfg.boostedFreezeTurns : cfg.baseFreezeTurns;
}

/** Fresh runtime state for one cell of a piece entering the board. */
export function createCellState(cell: PieceCellDef): CellRuntimeState {
  let countdown = 0;
  if ((cell.kind === "producer" || cell.kind === "rotary_producer") && cell.producer) {
    countdown = cell.producer.initialCountdown ?? 1;
  } else if (cell.kind === "accumulator") {
    const cfg = getAccumulatorConfig(cell);
    countdown = cfg.initialCountdown ?? cfg.releaseEvery;
  }
  return { orb: null, frozenTurns: 0, overheatTurns: 0, countdown, storedValue: 0, altIndex: 0, secondaryOrb: null };
}

export function createCellStates(def: PieceDefinition): CellRuntimeState[] {
  return def.cells.map(createCellState);
}

/** Helper to build a `Ports` record; unspecified directions are `closed`. */
export function ports(partial: Partial<Ports> = {}): Ports {
  return { N: "closed", E: "closed", S: "closed", W: "closed", ...partial };
}

/**
 * Re-authors a cell in a rotated frame: offset, ports and router configs (alternator / splitter
 * outputs, crossover lanes) all turn clockwise by `rotation`. Used to build rival hardware as the
 * exact same physical module as a player piece, pre-rotated to flow South.
 */
export function rotateCellDef(cell: PieceCellDef, rotation: Rotation): PieceCellDef {
  return transformCellDef(cell, rotation, false);
}

/**
 * Re-authors a cell in the world frame of pose `(rotation, flipped)`: offset, ports and router
 * configs (alternator / splitter outputs, skimmer dirs, crossover lanes) are all transformed.
 */
export function transformCellDef(cell: PieceCellDef, rotation: Rotation, flipped = false): PieceCellDef {
  const off = transformOffset(cell.dx, cell.dy, rotation, flipped);
  const turn = (d: Direction) => transformDir(d, rotation, flipped);
  const out: PieceCellDef = { ...cell, dx: off.dx, dy: off.dy, ports: transformPorts(cell.ports, rotation, flipped) };
  if (cell.alternator) out.alternator = { outputs: [turn(cell.alternator.outputs[0]), turn(cell.alternator.outputs[1])] };
  if (cell.skimmer) out.skimmer = { ...cell.skimmer, primaryDir: turn(cell.skimmer.primaryDir), skimDir: turn(cell.skimmer.skimDir) };
  if (cell.splitter) out.splitter = { outputs: [turn(cell.splitter.outputs[0]), turn(cell.splitter.outputs[1])] };
  if (cell.crossover) {
    const { laneA, laneB } = cell.crossover;
    out.crossover = {
      laneA: { in: turn(laneA.in), out: turn(laneA.out) },
      laneB: { in: turn(laneB.in), out: turn(laneB.out) },
    };
  }
  return out;
}

/** Router configs a cell's behaviour actually uses, with defaults made explicit. */
function withEffectiveRouting(cell: PieceCellDef): PieceCellDef {
  switch (cell.kind) {
    case "alternator":
    case "rotary_producer":
      return { ...cell, alternator: { outputs: getAlternatorOutputs(cell) } };
    case "splitter":
      return { ...cell, splitter: { outputs: getSplitterOutputs(cell) } };
    case "skimmer":
      return { ...cell, skimmer: getSkimmerConfig(cell) };
    case "crossover":
      return { ...cell, crossover: getCrossoverConfig(cell) };
    default:
      return cell;
  }
}

function poseCellKeys(def: PieceDefinition, rotation: Rotation, flipped: boolean): string[] {
  return def.cells
    .map((c) => {
      const cell = transformCellDef(withEffectiveRouting(c), rotation, flipped);
      // Both splitter outputs carry identical orbs, so their order is physically meaningless.
      if (cell.splitter) {
        const [a, b] = cell.splitter.outputs;
        cell.splitter = { outputs: a <= b ? [a, b] : [b, a] };
      }
      // Symmetric 2-port bidirectional tiles are physically identical when reversed: only which two sides are open matters.
      if (isBidirectionalCell(cell)) {
        cell.ports = {
          N: cell.ports.N === "closed" ? "closed" : "input",
          E: cell.ports.E === "closed" ? "closed" : "input",
          S: cell.ports.S === "closed" ? "closed" : "input",
          W: cell.ports.W === "closed" ? "closed" : "input",
        };
      }
      return JSON.stringify(cell);
    })
    .sort();
}

/**
 * Whether two poses of `def` are physically indistinguishable: the same world-frame cell offsets,
 * kinds, ports and router configs (alternator output order, splitter output set — unordered,
 * since both outputs carry identical orbs — skimmer dirs, crossover lanes). Cells are compared as a set, so mirror-symmetric multi-tile pieces (e.g. a Resonator,
 * whose identical wings swap) count as equivalent.
 */
export function isPoseEquivalent(
  def: PieceDefinition,
  rotA: Rotation,
  flipA: boolean,
  rotB: Rotation,
  flipB: boolean,
): boolean {
  if (rotA === rotB && Boolean(flipA) === Boolean(flipB)) return true;
  const a = poseCellKeys(def, rotA, Boolean(flipA));
  const b = poseCellKeys(def, rotB, Boolean(flipB));
  return a.every((key, i) => key === b[i]);
}
