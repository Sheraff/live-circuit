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

export const SINK_KINDS: readonly SinkKind[] = ["damage_sink", "shield_sink", "slow_sink", "mana_sink"];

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
  return kind === "damage_sink" || kind === "shield_sink" || kind === "slow_sink" || kind === "mana_sink";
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

/** World-frame cells a piece definition would occupy when anchored at `(x, y)` with `rotation`. */
export function getFootprint(def: PieceDefinition, x: number, y: number, rotation: Rotation): FootprintCell[] {
  return def.cells.map((cellDef, cellIndex) => {
    const off = rotateOffset(cellDef.dx, cellDef.dy, rotation);
    return {
      x: x + off.dx,
      y: y + off.dy,
      cellIndex,
      cellDef,
      ports: rotatePorts(cellDef.ports, rotation),
    };
  });
}

export function getPieceCells(piece: PlacedPiece, def: PieceDefinition): FootprintCell[] {
  return getFootprint(def, piece.x, piece.y, piece.rotation);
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

/** Local-frame `[primary, secondary]` outputs of a splitter cell. */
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
export function crossoverLaneForEntry(cell: PieceCellDef, rotation: Rotation, entrySide: Direction): CrossoverLaneId | null {
  const cfg = getCrossoverConfig(cell);
  if (rotateDir(cfg.laneA.in, rotation) === entrySide) return "A";
  if (rotateDir(cfg.laneB.in, rotation) === entrySide) return "B";
  return null;
}

/** Splitter arithmetic: `v >= 2` → `[ceil(v/2), floor(v/2)]`; otherwise `[v, 0]` (no secondary orb). */
export function splitValue(value: number): [number, number] {
  if (value < 2) return [value, 0];
  return [Math.ceil(value / 2), Math.floor(value / 2)];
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
  const off = rotateOffset(cell.dx, cell.dy, rotation);
  const turn = (d: Direction) => rotateDir(d, rotation);
  const out: PieceCellDef = { ...cell, dx: off.dx, dy: off.dy, ports: rotatePorts(cell.ports, rotation) };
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
