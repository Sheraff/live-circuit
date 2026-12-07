import {
  DIRECTIONS,
  DIR_DELTA,
  cellKey,
  flipPose,
  getFootprint,
  getPieceCells,
  inBounds,
  isBidirectionalCell,
  isPoseEquivalent,
  opposite,
  validateFootprint,
} from "./geometry";
import type { BoardState, CombatState, PieceDefinition, PieceDefs, Ports, Rotation } from "./types";

export interface SmartPoseSuggestion {
  rotation: Rotation;
  flipped: boolean;
  matched: boolean;
}

interface PoseCandidate {
  rotation: Rotation;
  flipped: boolean;
}

interface PoseClass {
  /** Canonical representative (prefers `(currentRotation, currentFlipped)`, then `flipped === currentFlipped`). */
  representative: PoseCandidate;
  /** Every `(rotation, flipped)` in this equivalence class (for exact minimal transform cost). */
  members: PoseCandidate[];
}

interface TransformCost {
  total: number;
  flips: 0 | 1;
}

interface PoseScore {
  hasDirectMatch: number;
  directSameKindConflicts: number;
  directMatches: number;
  directBlockedPorts: number;
  /** Ascending sorted list of matched port-to-port ray distances (`step >= 1`). */
  matchDistances: number[];
  raySameKindConflicts: number;
}

const ALL_ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];

/** Deterministic rotation tie-break rank indexed by `(toRot - fromRot + 4) % 4`: 0, 1 (CW), 3 (CCW), 2 (180°). */
const ROT_TIE_RANK: readonly number[] = [0, 1, 3, 2];

/**
 * External-port & cell-kind signature of a candidate pose.
 * Collapses poses whose world-frame cell coordinates, tile kinds, and port layouts are identical
 * (for example, Crossover Bridge's `(rot 0, false)` vs `(rot 1, true)` which differ only in lane
 * A/B labelling, or Rotary Core's first-output ordering) while keeping `(currentRotation,
 * currentFlipped)` — and poses preserving `currentFlipped` — as the canonical representative.
 */
function portFootprintSignature(
  def: PieceDefinition,
  x: number,
  y: number,
  rotation: Rotation,
  flipped: boolean,
): string {
  return getFootprint(def, x, y, rotation, flipped)
    .map(
      (c) =>
        `${c.x},${c.y}:${c.cellDef.kind}:${c.ports.N},${c.ports.E},${c.ports.S},${c.ports.W}`,
    )
    .sort()
    .join("|");
}

function enumeratePoseClasses(
  def: PieceDefinition,
  x: number,
  y: number,
  currentRotation: Rotation,
  currentFlipped: boolean,
): PoseClass[] {
  const ordered: PoseCandidate[] = [{ rotation: currentRotation, flipped: currentFlipped }];
  // Prefer keeping the current flip state when two poses have identical external port layouts.
  for (const r of ALL_ROTATIONS) {
    if (r !== currentRotation) ordered.push({ rotation: r, flipped: currentFlipped });
  }
  for (const r of ALL_ROTATIONS) {
    ordered.push({ rotation: r, flipped: !currentFlipped });
  }

  const classes: PoseClass[] = [];
  const sigToClass = new Map<string, PoseClass>();

  for (const cand of ordered) {
    const equiv = classes.find((cls) =>
      isPoseEquivalent(def, cls.representative.rotation, cls.representative.flipped, cand.rotation, cand.flipped),
    );
    if (equiv) {
      equiv.members.push(cand);
      continue;
    }
    const sig = portFootprintSignature(def, x, y, cand.rotation, cand.flipped);
    const sameSig = sigToClass.get(sig);
    if (sameSig) {
      sameSig.members.push(cand);
      continue;
    }
    const cls: PoseClass = { representative: cand, members: [cand] };
    classes.push(cls);
    sigToClass.set(sig, cls);
  }
  return classes;
}

function rotDist(a: Rotation, b: Rotation): number {
  const diff = (b - a + 4) % 4;
  return diff === 3 ? 1 : diff;
}

/**
 * Exact minimal transformation cost in D_4 using the real game controls:
 * ±90° rotation = 1 step, 180° rotation = 2 steps, horizontal flip (`flipPose`) = 1 step.
 */
function poseTransformCost(
  fromRot: Rotation,
  fromFlip: boolean,
  toRot: Rotation,
  toFlip: boolean,
): TransformCost {
  if (fromFlip === toFlip) {
    return { total: rotDist(fromRot, toRot), flips: 0 };
  }
  const flippedRot = flipPose(fromRot, fromFlip).rotation;
  return { total: 1 + rotDist(flippedRot, toRot), flips: 1 };
}

function compareTransformCost(a: TransformCost, b: TransformCost): number {
  if (a.total !== b.total) return a.total - b.total;
  return a.flips - b.flips;
}

function classMinTransformCost(
  cls: PoseClass,
  fromRot: Rotation,
  fromFlip: boolean,
): TransformCost {
  let best = poseTransformCost(fromRot, fromFlip, cls.members[0].rotation, cls.members[0].flipped);
  for (let i = 1; i < cls.members.length; i += 1) {
    const cost = poseTransformCost(fromRot, fromFlip, cls.members[i].rotation, cls.members[i].flipped);
    if (compareTransformCost(cost, best) < 0) best = cost;
  }
  return best;
}

/**
 * Tie-breaker among equally top-scoring pose classes:
 * 1. Fewer total transformations from `(fromRot, fromFlip)`
 * 2. Fewer flips (e.g. `1 rotation` beats `1 flip`)
 * 3. Deterministic CW-first rotation preference (`0, +1 CW, +3 CCW, +2 180°`), then unflipped.
 * Returns `< 0` if `a` is preferred over `b`.
 */
function compareTieBreak(
  a: PoseClass,
  b: PoseClass,
  fromRot: Rotation,
  fromFlip: boolean,
): number {
  const costCmp = compareTransformCost(
    classMinTransformCost(a, fromRot, fromFlip),
    classMinTransformCost(b, fromRot, fromFlip),
  );
  if (costCmp !== 0) return costCmp;

  const rankA = ROT_TIE_RANK[(a.representative.rotation - fromRot + 4) % 4];
  const rankB = ROT_TIE_RANK[(b.representative.rotation - fromRot + 4) % 4];
  if (rankA !== rankB) return rankA - rankB;

  return Number(a.representative.flipped) - Number(b.representative.flipped);
}

interface BoardCellPorts {
  ports: Ports;
  bidir: boolean;
}

function buildBoardPortsMap(
  board: BoardState,
  defs: PieceDefs,
  excludeInstanceId?: string,
): Map<string, BoardCellPorts> {
  const map = new Map<string, BoardCellPorts>();
  for (const piece of board.pieces) {
    if (excludeInstanceId && piece.instanceId === excludeInstanceId) continue;
    const def = defs[piece.defId];
    if (!def) continue;
    for (const cell of getPieceCells(piece, def)) {
      map.set(cellKey(cell.x, cell.y), { ports: cell.ports, bidir: isBidirectionalCell(cell.cellDef) });
    }
  }
  return map;
}

function scorePose(
  board: BoardState,
  def: PieceDefinition,
  x: number,
  y: number,
  rotation: Rotation,
  flipped: boolean,
  boardPorts: ReadonlyMap<string, BoardCellPorts>,
  blockedCells: ReadonlySet<string>,
): PoseScore {
  const footprint = getFootprint(def, x, y, rotation, flipped);
  const ownCells = new Set(footprint.map((c) => cellKey(c.x, c.y)));

  let directMatches = 0;
  let directSameKindConflicts = 0;
  let directBlockedPorts = 0;
  let raySameKindConflicts = 0;
  const matchDistances: number[] = [];

  for (const cell of footprint) {
    const cellBidir = isBidirectionalCell(cell.cellDef);
    const bidirHits: Array<{ step: number; role: "input" | "output" | "any" }> = [];
    for (const dir of DIRECTIONS) {
      const kind = cell.ports[dir];
      if (kind === "closed") continue;

      const { dx, dy } = DIR_DELTA[dir];
      const adjX = cell.x + dx;
      const adjY = cell.y + dy;

      // Skip internal ports welded directly to another cell of the same piece.
      if (ownCells.has(cellKey(adjX, adjY))) continue;

      const opp = opposite(dir);
      for (let step = 1; ; step += 1) {
        const nx = cell.x + dx * step;
        const ny = cell.y + dy * step;
        if (!inBounds(board, nx, ny)) {
          if (step === 1) directBlockedPorts += 1;
          break;
        }
        const nKey = cellKey(nx, ny);
        if (blockedCells.has(nKey)) {
          if (step === 1) directBlockedPorts += 1;
          break;
        }
        if (ownCells.has(nKey)) {
          // Ray hit another cell of our own piece (e.g. Echo Frame looking across an empty socket).
          break;
        }
        const neighbor = boardPorts.get(nKey);
        if (!neighbor) continue;

        const neighborPort = neighbor.ports[opp];
        if (cellBidir) {
          if (neighborPort !== "closed") {
            bidirHits.push({ step, role: neighbor.bidir ? "any" : neighborPort });
          } else if (step === 1) {
            directBlockedPorts += 1;
          }
        } else if (neighborPort !== "closed" && (neighbor.bidir || neighborPort !== kind)) {
          matchDistances.push(step);
          if (step === 1) directMatches += 1;
        } else if (neighborPort === kind) {
          if (step === 1) directSameKindConflicts += 1;
          else raySameKindConflicts += 1;
        } else if (step === 1) {
          // Pointing directly into an adjacent piece's closed wall.
          directBlockedPorts += 1;
        }
        break;
      }
    }
    if (cellBidir && bidirHits.length > 0) {
      if (bidirHits.length === 2 && bidirHits[0].role !== "any" && bidirHits[0].role === bidirHits[1].role) {
        // Both ends of a 2-port bidirectional cell face the same directional role (e.g. two emitters crashing head-on).
        bidirHits.sort((a, b) => a.step - b.step);
        matchDistances.push(bidirHits[0].step);
        if (bidirHits[0].step === 1) directMatches += 1;
        if (bidirHits[1].step === 1) directSameKindConflicts += 1;
        else raySameKindConflicts += 1;
      } else {
        for (const h of bidirHits) {
          matchDistances.push(h.step);
          if (h.step === 1) directMatches += 1;
        }
      }
    }
  }

  matchDistances.sort((a, b) => a - b);

  return {
    hasDirectMatch: directMatches > 0 ? 1 : 0,
    directSameKindConflicts,
    directMatches,
    directBlockedPorts,
    matchDistances,
    raySameKindConflicts,
  };
}

/**
 * Compares two ascending sorted distance lists: positive if `a` is better than `b`,
 * negative if `b` is better than `a`, `0` if identical.
 * Closer matches win first; when prefixes match, more matches win.
 */
function compareMatchDistances(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i] !== b[i]) return b[i] - a[i];
  }
  return a.length - b.length;
}

/**
 * Strict lexicographic score comparison: returns `> 0` if `a` is strictly better than `b`,
 * `< 0` if `b` is strictly better, `0` on an exact tie.
 */
function compareScores(a: PoseScore, b: PoseScore): number {
  if (a.hasDirectMatch !== b.hasDirectMatch) return a.hasDirectMatch - b.hasDirectMatch;
  if (a.directSameKindConflicts !== b.directSameKindConflicts) {
    return b.directSameKindConflicts - a.directSameKindConflicts;
  }
  if (a.directMatches !== b.directMatches) return a.directMatches - b.directMatches;
  if (a.directBlockedPorts !== b.directBlockedPorts) {
    return b.directBlockedPorts - a.directBlockedPorts;
  }
  const distCmp = compareMatchDistances(a.matchDistances, b.matchDistances);
  if (distCmp !== 0) return distCmp;
  if (a.raySameKindConflicts !== b.raySameKindConflicts) {
    return b.raySameKindConflicts - a.raySameKindConflicts;
  }
  return 0;
}

/**
 * Suggests an auto-rotated / auto-flipped pose for placing `defId` anchored at `(x, y)` on the
 * player board so its ports align with the closest compatible ports already on the board while
 * avoiding port-kind conflicts.
 *
 * When multiple distinct poses tie for the best connection/conflict score, picks the one
 * requiring the fewest transformations from `(currentRotation, currentFlipped)` (fewer total
 * rotations+flips, then fewer flips, then deterministic CW rotation preference).
 *
 * Returns `{ rotation: currentRotation, flipped: currentFlipped, matched: false }` only when
 * no legal pose fits at `(x, y)` or no legal pose matches any existing port on the board.
 */
export function suggestSmartPose(
  state: CombatState,
  defs: PieceDefs,
  defId: string,
  x: number,
  y: number,
  currentRotation: Rotation,
  currentFlipped: boolean,
  excludeInstanceId?: string,
): SmartPoseSuggestion {
  const unchanged: SmartPoseSuggestion = {
    rotation: currentRotation,
    flipped: currentFlipped,
    matched: false,
  };

  const def = defs[defId];
  if (!def) return unchanged;

  const board = state.player.board;
  const poseClasses = enumeratePoseClasses(def, x, y, currentRotation, currentFlipped);

  const legalClasses = poseClasses.filter((cls) =>
    validateFootprint(
      board,
      defs,
      getFootprint(def, x, y, cls.representative.rotation, cls.representative.flipped),
      excludeInstanceId,
    ).ok,
  );
  if (legalClasses.length === 0) return unchanged;

  const boardPorts = buildBoardPortsMap(board, defs, excludeInstanceId);
  if (boardPorts.size === 0) return unchanged;

  const blockedCells = new Set((board.blockedCells ?? []).map((c) => cellKey(c.x, c.y)));

  let bestScore: PoseScore | null = null;
  let bestClasses: PoseClass[] = [];

  for (const cls of legalClasses) {
    const score = scorePose(
      board,
      def,
      x,
      y,
      cls.representative.rotation,
      cls.representative.flipped,
      boardPorts,
      blockedCells,
    );
    if (score.matchDistances.length === 0) continue;

    if (bestScore === null) {
      bestScore = score;
      bestClasses = [cls];
    } else {
      const cmp = compareScores(score, bestScore);
      if (cmp > 0) {
        bestScore = score;
        bestClasses = [cls];
      } else if (cmp === 0) {
        bestClasses.push(cls);
      }
    }
  }

  if (bestClasses.length === 0) return unchanged;

  bestClasses.sort((a, b) => compareTieBreak(a, b, currentRotation, currentFlipped));
  const winner = bestClasses[0].representative;
  return {
    rotation: winner.rotation,
    flipped: winner.flipped,
    matched: true,
  };
}
