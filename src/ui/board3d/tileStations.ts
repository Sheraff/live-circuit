// The 3-station rest model of the 3D board (pure: no three.js, no DOM).
//
// Between ticks every orb rests on its tile's own track, at one of three stations:
//   ENTRY   on the entry rails, clear of the mechanism ahead of it: Splitter (in front of the steel prow),
//           Skim Pipe, Alternator Gate (outside the swing of its cam)
//   EXIT    past the mechanism, just before the exit port: Shuttle 2x (out of the carriage tunnel), Portal Out
//   CENTER  everything else: seated in a core's dish / a sink's cup, or mid-track
// During `flow` an orb rolls from its rest on one tile, through the port seam, to its rest on the next
// tile: one continuous rail route, the two tiles' tracks end to end. Every route is measured in world
// units along the track (one cell = one unit), so stations are absolute distances from the entry port:
// two orbs that leave adjacent rests together never come closer than an EXIT -> ENTRY gap
// (0.15 + 0.17 = 0.32, over two kit marble diameters of 0.144), whatever the tiles.
//
// Coordinates: routes are polylines in GRID space (`x` east, `y` south, cell centres on integers), the
// space `cellToWorld()` takes fractional cells in. Heights are added by the scene adapter.
import { DIR_DELTA, OPPOSITE, isBidirectionalCell } from "../../engine/geometry";
import type { Direction, TileKind } from "../../engine/types";
import { KIT_SPEC, tileMeta } from "./assetMeta";
import { tileLocalToGrid } from "./boardCoords";
import { worldSide } from "./pieceMapping";
import type { CellMapping } from "./pieceMapping";
import { clamp01, rideZ, sampleSegments } from "./trackMath";
import type { TrackPolyline } from "./trackMath";
import type { TrackSegment } from "./types";

export type Station = "ENTRY" | "CENTER" | "EXIT";

/** Rest position along the track, as a fraction of a tile (0 entry port, 0.5 centre, 1 exit port). */
export const STATION_REST: Readonly<Record<string, number>> = {
  splitter: 0.17,
  skimmer: 0.17,
  alternator: 0.19,
  shuttle_doubler: 0.85,
  portal_out: 0.85,
};

/** The minimum track distance between two orbs of a convoy (> 2 marble diameters). */
export const CONVOY_MIN_GAP = 0.3;

export function stationOf(kind: TileKind | "pylon"): Station {
  const r = STATION_REST[kind];
  if (r === undefined) return "CENTER";
  return r < 0.5 ? "ENTRY" : "EXIT";
}

/** Rest fraction of a kind (`0.5` for every CENTER kind). */
export function restFraction(kind: TileKind | "pylon"): number {
  return STATION_REST[kind] ?? 0.5;
}

// ---------------------------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------------------------

export interface GridPoint {
  x: number;
  y: number;
}

export interface CellRoute {
  /** Grid-space samples from the entry port to the exit port, with arc length. */
  readonly pts: readonly { readonly x: number; readonly y: number; readonly s: number }[];
  readonly length: number;
  /** Where an orb rests on this tile (arc length). */
  readonly restS: number;
  readonly station: Station;
  /** The orb sits in a dish (cores) or a cup (sinks) at rest. */
  readonly seat: "dish" | "cup" | null;
  /** Centre height of a seated kit marble. */
  readonly seatZ: number;
  /** Arc length where the track leaves the seat (cores) / reaches it (sinks). */
  readonly seatS: number;
  readonly inDir: Direction | null;
  readonly outDir: Direction | null;
  /** The model track the route follows (`null`: a synthesized one over a stand-in). */
  readonly model: "path" | "straight" | "branch0" | "branch1" | "wing" | "core" | "lane" | "input0" | "input1" | null;
  /** Combiner borosilicate tube height envelope (lifts orb from rails to `axisZ` across the tube). */
  readonly tube?: { readonly inLift: readonly [number, number]; readonly outDrop: readonly [number, number]; readonly axisZ: number } | null;
}

const SAMPLE = 0.01;

function polylineOf(points: GridPoint[]): CellRoute["pts"] {
  const out: { x: number; y: number; s: number }[] = [];
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i > 0) {
      const d = Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
      if (d < 1e-9) continue;
      s += d;
    }
    out.push({ x: p.x, y: p.y, s });
  }
  return out;
}

/** Samples model-frame segments into grid points of the placement. */
function modelToGrid(m: CellMapping, segs: readonly TrackSegment[]): GridPoint[] {
  if (!segs.length) return [];
  const track: TrackPolyline = sampleSegments(segs, false, SAMPLE);
  const t = m.tile;
  return track.pts.map((p) => {
    const g = tileLocalToGrid(p.x, p.y, t.quarterTurnsCCW, t.flipped);
    return { x: t.x + g.dx, y: t.y + g.dy };
  });
}

function modelPointToGrid(m: CellMapping, lx: number, ly: number): GridPoint {
  const g = tileLocalToGrid(lx, ly, m.tile.quarterTurnsCCW, m.tile.flipped);
  return { x: m.tile.x + g.dx, y: m.tile.y + g.dy };
}

const portPoint = (x: number, y: number, d: Direction): GridPoint => ({ x: x + 0.5 * DIR_DELTA[d].dx, y: y + 0.5 * DIR_DELTA[d].dy });

/** A route over a tile without rails of its own: straight across, or a smooth quarter bend. */
function synthesize(x: number, y: number, inDir: Direction | null, outDir: Direction | null): GridPoint[] {
  const from = inDir ?? (outDir ? OPPOSITE[outDir] : "W");
  const to = outDir ?? (inDir ? OPPOSITE[inDir] : "E");
  const a = portPoint(x, y, from), b = portPoint(x, y, to);
  if (from === OPPOSITE[to]) return [a, { x, y }, b];
  // quarter bend: a quadratic through the cell centre's corner (the elbow's sweep)
  const pts: GridPoint[] = [];
  const n = 32;
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push({ x: u * u * a.x + 2 * u * t * x + t * t * b.x, y: u * u * a.y + 2 * u * t * y + t * t * b.y });
  }
  return pts;
}

/** Extends a polyline straight on (along its end tangent) until its arc length reaches `total`. */
function extendTo(points: GridPoint[], total: number): GridPoint[] {
  const pl = polylineOf(points);
  const len = pl[pl.length - 1]?.s ?? 0;
  if (pl.length < 2 || len >= total - 1e-6) return points;
  const a = points[points.length - 2], b = points[points.length - 1], d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const k = (total - len) / d;
  return [...points, { x: b.x + (b.x - a.x) * k, y: b.y + (b.y - a.y) * k }];
}

/** Prepends a straight run (against the start tangent) of length `run`. */
function prependRun(points: GridPoint[], run: number): GridPoint[] {
  if (points.length < 2 || run <= 0) return points;
  const a = points[0], b = points[1], d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return [{ x: a.x - ((b.x - a.x) / d) * run, y: a.y - ((b.y - a.y) / d) * run }, ...points];
}

function arcLengthAt(pts: CellRoute["pts"], target: GridPoint): number {
  // the nearest point of the polyline (projected onto each segment)
  let best = 0, bestD = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], len = b.s - a.s;
    const f = len > 1e-9 ? clamp01(((target.x - a.x) * (b.x - a.x) + (target.y - a.y) * (b.y - a.y)) / (len * len)) : 0;
    const d = Math.hypot(a.x + (b.x - a.x) * f - target.x, a.y + (b.y - a.y) * f - target.y);
    if (d < bestD) { bestD = d; best = a.s + len * f; }
  }
  return best;
}

/**
 * The rail route an orb follows across a mapped cell, entering through world side `inDir` (null: born
 * here, e.g. in a core's dish) and leaving through `outDir` (null: absorbed here, e.g. a sink's cup).
 */
export function cellRoute(m: CellMapping, inDir: Direction | null, outDir: Direction | null): CellRoute {
  const spec = KIT_SPEC;
  let points: GridPoint[] = [];
  let seat: CellRoute["seat"] = null, seatZ = rideZ(spec, spec.marbleR), seatPoint: GridPoint | null = null;
  let model: CellRoute["model"] = null;
  let tube: CellRoute["tube"] = null;
  const t = m.tile;
  const ins = m.ports.ins, outs = m.ports.outs;
  const bidir = m.cellDef ? isBidirectionalCell(m.cellDef) : false;
  const reversed =
    bidir &&
    ((inDir !== null && outs.includes(inDir)) || (inDir === null && outDir !== null && ins.includes(outDir)));
  if (reversed) {
    inDir = inDir ?? (outs.length ? outs[0] : null);
    outDir = outDir ?? (ins.length ? ins[0] : null);
  } else {
    inDir = inDir ?? (ins.length ? ins[0] : null);
    outDir = outDir ?? (outs.length ? outs[0] : null);
    if (inDir && ins.length && !ins.includes(inDir) && ins.length === 1) inDir = ins[0];
  }

  switch (m.assetId) {
    case "pulse_core":
    case "heavy_core": {
      const meta = tileMeta(m.assetId);
      points = prependRun(modelToGrid(m, meta.path), 0.5);
      seat = "dish"; seatZ = meta.anchors.marbleRest[2];
      seatPoint = modelPointToGrid(m, meta.anchors.marbleRest[0], meta.anchors.marbleRest[1]);
      inDir = null;
      model = "path";
      break;
    }
    case "rail_cannon":
    case "aegis_clamp": {
      const meta = tileMeta(m.assetId);
      points = extendTo(modelToGrid(m, meta.path), 1);
      seat = "cup"; seatZ = meta.anchors.cupFloorZ + spec.marbleR;
      seatPoint = modelPointToGrid(m, meta.anchors.cup[0], meta.anchors.cup[1]);
      outDir = null;
      model = "path";
      break;
    }
    case "alternator_gate": {
      const meta = tileMeta("alternator_gate");
      const straight = outDir !== null && outDir === worldSide(t, "E");
      points = modelToGrid(m, straight ? meta.anchors.straight : meta.path);
      model = straight ? "straight" : "path";
      break;
    }
    case "splitter": {
      const meta = tileMeta("splitter");
      const branch = outDir !== null && outDir === worldSide(t, "S") ? 1 : 0;
      points = [...modelToGrid(m, meta.path), ...modelToGrid(m, meta.anchors.branches[branch])];
      model = branch ? "branch1" : "branch0";
      break;
    }
    case "skim_pipe": {
      const meta = tileMeta("skim_pipe");
      const skim = outDir !== null && outDir === worldSide(t, "S");
      if (skim) {
        points = [...modelToGrid(m, [{ type: "line", a: [-0.5, 0], b: meta.anchors.hit }]), ...modelToGrid(m, meta.anchors.branches.skim)];
        model = "branch1";
      } else {
        points = modelToGrid(m, meta.path);
        model = "path";
      }
      break;
    }
    case "resonator": {
      const meta = tileMeta("resonator");
      const [i, j] = m.modelCell;
      const wing = meta.anchors.wings.find((w) => w.cell[0] === i && w.cell[1] === j);
      if (wing) {
        points = modelToGrid(m, wing.path);
        if (reversed) points.reverse();
        model = "wing";
      } else {
        points = prependRun(modelToGrid(m, meta.anchors.core.path), 0.5);
        seat = "dish"; seatZ = meta.anchors.core.marbleRest[2];
        seatPoint = modelPointToGrid(m, meta.anchors.core.marbleRest[0], meta.anchors.core.marbleRest[1]);
        inDir = null;
        model = "core";
      }
      break;
    }
    case "shuttle_2x": {
      const meta = tileMeta("shuttle_2x");
      const [i, j] = m.modelCell;
      const lane = meta.anchors.lanes.find((l) => l.cell[0] === i && l.cell[1] === j) ?? meta.anchors.lanes[0];
      points = modelToGrid(m, lane.path);
      model = "lane";
      break;
    }
    case "combiner":
    case "capacitor": {
      const meta = tileMeta(m.assetId);
      const idx = meta.anchors.inputs.findIndex((i) => worldSide(t, i.port) === inDir);
      const inpIdx = idx >= 0 ? idx : 0;
      const inp = meta.anchors.inputs[inpIdx];
      points = [...modelToGrid(m, inp.path), ...modelToGrid(m, meta.anchors.exit.path)];
      model = inpIdx === 1 ? "input1" : "input0";
      if (m.assetId === "combiner") {
        const cm = tileMeta("combiner").anchors;
        tube = { inLift: cm.inputs[inpIdx].lift, outDrop: cm.exit.nozzle, axisZ: cm.axisZ };
      }
      break;
    }
    case "echo_frame": {
      const meta = tileMeta("echo_frame");
      points = modelToGrid(m, m.modelCell[0] < 0 ? meta.anchors.caps.entry.path : meta.anchors.caps.exit.path);
      model = "path";
      break;
    }
    case "straight_pipe":
    case "elbow_pipe":
    case "booster_coil":
    case "momentum_bend":
    case "momentum_rail": {
      points = modelToGrid(m, tileMeta(m.assetId).path);
      if (reversed) points.reverse();
      model = "path";
      break;
    }
    default:
      points = synthesize(m.x, m.y, inDir, outDir);
      break;
  }
  if (points.length < 2) points = synthesize(m.x, m.y, inDir, outDir);

  const pts = polylineOf(points);
  const length = pts[pts.length - 1].s;
  const station = stationOf(m.kind);
  let restS: number, seatS = 0;
  if (seatPoint) {
    seatS = arcLengthAt(pts, seatPoint);
    restS = seatS;
  } else if (station === "ENTRY") restS = restFraction(m.kind);
  else if (station === "EXIT") restS = length - (1 - restFraction(m.kind));
  else restS = length / 2;
  return { pts, length, restS: clamp01(restS / length) * length, station, seat, seatZ, seatS, inDir, outDir, model, tube };
}

export interface RoutePoint {
  x: number;
  y: number;
  /** Unit tangent (grid space: +x east, +y south). */
  tx: number;
  ty: number;
}

/** The route at arc length `s` (straight on past either end). */
export function routeAt(route: CellRoute, s: number, out: RoutePoint = { x: 0, y: 0, tx: 1, ty: 0 }): RoutePoint {
  const P = route.pts, last = P.length - 1;
  const seg = (i: number): [number, number] => {
    const a = P[i], b = P[i + 1], d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return [(b.x - a.x) / d, (b.y - a.y) / d];
  };
  if (s <= 0) {
    const [tx, ty] = seg(0);
    out.x = P[0].x + tx * s; out.y = P[0].y + ty * s; out.tx = tx; out.ty = ty;
    return out;
  }
  if (s >= route.length) {
    const [tx, ty] = seg(last - 1), d = s - route.length;
    out.x = P[last].x + tx * d; out.y = P[last].y + ty * d; out.tx = tx; out.ty = ty;
    return out;
  }
  let lo = 0, hi = last;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (P[mid].s <= s) lo = mid;
    else hi = mid - 1;
  }
  const i = Math.min(lo, last - 1), a = P[i], b = P[i + 1], f = clamp01((s - a.s) / Math.max(b.s - a.s, 1e-9));
  const [tx, ty] = seg(i);
  out.x = a.x + (b.x - a.x) * f; out.y = a.y + (b.y - a.y) * f; out.tx = tx; out.ty = ty;
  return out;
}

/** The rest point of a route. */
export function restPoint(route: CellRoute): RoutePoint {
  return routeAt(route, route.restS);
}

// ---------------------------------------------------------------------------------------------
// moves: rest on one tile -> port seam -> rest on the next
// ---------------------------------------------------------------------------------------------

export interface FlowLeg {
  readonly route: CellRoute;
  /** Arc length on `route` where this leg starts and ends. */
  readonly s0: number;
  readonly s1: number;
}

/** A continuous move along consecutive routes; legs are travelled in order. */
export interface FlowMove {
  readonly legs: readonly FlowLeg[];
  readonly length: number;
}

export function flowMove(legs: readonly FlowLeg[]): FlowMove {
  return { legs, length: legs.reduce((sum, l) => sum + Math.max(0, l.s1 - l.s0), 0) };
}

/** From the rest of `from` to the rest of `to` (the two routes meet at their shared port). */
export function restToRest(from: CellRoute, to: CellRoute): FlowMove {
  return flowMove([
    { route: from, s0: from.restS, s1: from.length },
    { route: to, s0: 0, s1: to.restS },
  ]);
}

export interface MovePoint extends RoutePoint {
  /** The leg the point is on, and its arc length on that leg's route. */
  leg: number;
  s: number;
}

/** The point `d` along a move (clamped to it). */
export function moveAt(move: FlowMove, d: number, out: MovePoint = { x: 0, y: 0, tx: 1, ty: 0, leg: 0, s: 0 }): MovePoint {
  let rest = Math.max(0, Math.min(d, move.length));
  for (let i = 0; i < move.legs.length; i++) {
    const leg = move.legs[i], len = Math.max(0, leg.s1 - leg.s0);
    if (rest <= len || i === move.legs.length - 1) {
      const s = leg.s0 + Math.min(rest, len);
      routeAt(leg.route, s, out);
      out.leg = i; out.s = s;
      return out;
    }
    rest -= len;
  }
  return out;
}

/** Track length of the gap a convoy keeps: rest of `from` to the end of its tile + rest of `to` into its tile. */
export function convoyGap(ahead: CellRoute, behind: CellRoute): number {
  return behind.length - behind.restS + ahead.restS;
}

