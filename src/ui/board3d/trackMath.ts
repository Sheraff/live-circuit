// Pure track + easing helpers (no three.js): the tiles' own rail segments, sampled, and the curves the
// prototype's timeline drove its mechanisms with. Phase 3B builds its rail splines from these.
import type { KitSpec, TrackSegment } from "./types";

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const smooth = (x: number): number => {
  x = clamp01(x);
  return x * x * (3 - 2 * x);
};
export const easeOutCubic = (x: number): number => 1 - Math.pow(1 - clamp01(x), 3);
export const easeOutBack = (x: number): number => {
  x = clamp01(x);
  const c = 1.6;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};
export const easeInOutCubic = (u: number): number => (u < 0.5 ? 4 * u ** 3 : 1 - Math.pow(-2 * u + 2, 3) / 2);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A sample of a track centre line, in the frame of its segments: position, unit tangent, arc length. */
export interface TrackPoint {
  x: number;
  y: number;
  tx: number;
  ty: number;
  s: number;
}

export interface TrackPolyline {
  readonly pts: readonly TrackPoint[];
  readonly length: number;
}

/** Samples segments every `ds` (travel order; `reverse` runs them backwards), with arc length. */
export function sampleSegments(segs: readonly TrackSegment[], reverse = false, ds = 0.004): TrackPolyline {
  const pts: TrackPoint[] = [];
  for (const g of segs) {
    if (g.type === "line") {
      const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1], len = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(len / ds));
      for (let i = pts.length ? 1 : 0; i <= n; i++) pts.push({ x: g.a[0] + (dx * i) / n, y: g.a[1] + (dy * i) / n, tx: dx / len, ty: dy / len, s: 0 });
    } else {
      const sweep = g.a1 - g.a0, sg = Math.sign(sweep), n = Math.max(1, Math.ceil((Math.abs(sweep) * g.r) / ds));
      for (let i = pts.length ? 1 : 0; i <= n; i++) {
        const a = g.a0 + (sweep * i) / n;
        pts.push({ x: g.c[0] + g.r * Math.cos(a), y: g.c[1] + g.r * Math.sin(a), tx: -sg * Math.sin(a), ty: sg * Math.cos(a), s: 0 });
      }
    }
  }
  if (reverse) {
    pts.reverse();
    for (const p of pts) {
      p.tx = -p.tx + 0;
      p.ty = -p.ty + 0;
    }
  }
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    pts[i].s = s;
  }
  return { pts, length: s };
}

/**
 * The track at arc length `s`. Outside `[0, length]` it runs straight on along the end tangent (the
 * short run outside an open port where a marble fades in / out).
 */
export function trackAt(track: TrackPolyline, s: number, out: TrackPoint = { x: 0, y: 0, tx: 1, ty: 0, s: 0 }): TrackPoint {
  const P = track.pts, last = P.length - 1;
  if (s <= 0 || last === 0) {
    const a = P[0];
    out.x = a.x + a.tx * s; out.y = a.y + a.ty * s; out.tx = a.tx; out.ty = a.ty; out.s = s;
    return out;
  }
  if (s >= track.length) {
    const b = P[last], d = s - track.length;
    out.x = b.x + b.tx * d; out.y = b.y + b.ty * d; out.tx = b.tx; out.ty = b.ty; out.s = s;
    return out;
  }
  let lo = 0, hi = last;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (P[mid].s <= s) lo = mid;
    else hi = mid - 1;
  }
  const i = Math.min(lo, last - 1), a = P[i], b = P[i + 1], f = clamp01((s - a.s) / Math.max(b.s - a.s, 1e-9));
  out.x = lerp(a.x, b.x, f); out.y = lerp(a.y, b.y, f); out.tx = lerp(a.tx, b.tx, f); out.ty = lerp(a.ty, b.ty, f); out.s = s;
  return out;
}

/** Centre height of a marble of radius `r` riding both rails (same formula as `blender/spec.py`). */
export function rideZ(spec: KitSpec, r: number): number {
  return spec.railZ + Math.sqrt((r + spec.railR) ** 2 - (spec.railGauge / 2) ** 2);
}

/** Rolling radius of a kit marble on the rails: its centre above the two contact points. */
export function rollRadius(spec: KitSpec, r: number = spec.marbleR): number {
  return rideZ(spec, r) - spec.railZ;
}

/**
 * How hard a tell-tale flares for an orb `d` track units past it (negative: still coming): a gaussian
 * rise of width `near` as it comes level, an exponential cool-down of length `cool` behind it.
 * Booster arch: (0.085, 0.24). Momentum coil: (0.07, 0.30). Resonator arch: (0.12, 0.24). Shuttle: (0.15, 0.30).
 */
export function proximityPulse(d: number, near: number, cool: number): number {
  return d < 0 ? Math.exp(-((d / near) ** 2)) : Math.exp(-d / cool);
}

/** Bank angle (radians) of a Momentum Bend's track at arc length `s` along its path. */
export function bendBankAngle(s: number, bendStart: number, bendEnd: number, bankDeg: number, ramp: number): number {
  const phi = (s - bendStart) / (bendEnd - bendStart);
  return phi <= 0 || phi >= 1 ? 0 : ((bankDeg * Math.PI) / 180) * smooth(phi / ramp) * smooth((1 - phi) / ramp);
}
