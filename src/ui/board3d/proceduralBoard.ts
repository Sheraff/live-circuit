// Procedural W x H dual boards: the two bevelled plinths of a duel, generated for any grid instead of
// shipping one pre-baked .glb per level size. Same construction and numbers as blender/parts.py
// `build_board` + blender/export_glb.py `board_duel` (Kit v2 "BoardSurface" look):
//   slab    a rounded rectangle (corner radius 0.07), 0.03 thick, top face at y = 0, every perimeter edge
//           broken by an 8 mm two-segment bevel, smooth-shaded with face-weighted normals
//   lines   hair-thin inlays a whisker above the surface: the frame, the cell lines, and a "+" at every
//           cell centre, engraved on the board diagonals so the fixed isometric camera shows it upright
//   layout  enemy slab north (-Z), player slab south (+Z), `duelGap` between the two grids
// Also here: how the camera frames a dual board of any size, and the key light's tight frustum over it.
import * as THREE from "three";
import { boardCenterZ, dualBoardHalfExtents } from "./boardCoords";
import type { Kit } from "./kit";
import type { BoardSide, BoardSize, BoardSpec, CameraPresetId } from "./types";

const CORNER_SEGMENTS = 10;

/** Outline of a rounded rectangle, counter-clockwise seen from above, as (x, north) pairs + outward normals. */
function roundedRect(hx: number, hy: number, r: number, n: number): { x: number; y: number; nx: number; ny: number }[] {
  const pts: { x: number; y: number; nx: number; ny: number }[] = [];
  for (const [cx, cy, a0] of [[hx - r, -hy + r, -90], [hx - r, hy - r, 0], [-hx + r, hy - r, 90], [-hx + r, -hy + r, 180]]) {
    for (let i = 0; i <= n; i++) {
      const a = THREE.MathUtils.degToRad(a0 + (90 * i) / n), c = Math.cos(a), s = Math.sin(a);
      pts.push({ x: cx + r * c, y: cy + r * s, nx: c, ny: s });
    }
  }
  return pts;
}

/** One slab, centred on the origin, top face at y = 0 (three.js space: +Y up, north = -Z). */
export function createBoardSlabGeometry(cellsX: number, cellsY: number, spec: BoardSpec): THREE.BufferGeometry {
  const hx = (cellsX * spec.pitch) / 2 + spec.margin, hy = (cellsY * spec.pitch) / 2 + spec.margin;
  const b = spec.edgeBevel, t = spec.thickness, k = Math.SQRT1_2, mid = b * (1 - k);
  // the profile down the rim: [inset, height, radial part of the normal, vertical part]. Face-weighted
  // normals: the big top face and the wall keep theirs, the vertex between the two bevel facets is at 45 deg
  const profile: [number, number, number, number][] = [
    [b, 0, 0, 1],
    [mid, -mid, k, k],
    [0, -b, 1, 0],
    [0, -t + b, 1, 0],
    [mid, -t + mid, k, -k],
    [b, -t, 0, -1],
  ];
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const M = 4 * (CORNER_SEGMENTS + 1);
  for (const [d, z, nr, nz] of profile) {
    for (const p of roundedRect(hx - d, hy - d, spec.cornerR - d, CORNER_SEGMENTS)) {
      pos.push(p.x, z, -p.y);
      nrm.push(p.nx * nr, nz, -p.ny * nr);
    }
  }
  for (let ring = 0; ring + 1 < profile.length; ring++) {
    for (let i = 0; i < M; i++) {
      const j = (i + 1) % M, a = ring * M + i, bb = ring * M + j, c = (ring + 1) * M + j, dd = (ring + 1) * M + i;
      idx.push(a, dd, c, a, c, bb);
    }
  }
  // the top face: a fan (the outline is convex). The bottom face lies on the table and is never seen.
  const centre = pos.length / 3;
  pos.push(0, 0, 0); nrm.push(0, 1, 0);
  for (let i = 0; i < M; i++) idx.push(centre, i, (i + 1) % M);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

/** The engraved markings of one slab, centred on the origin: only top faces, a whisker above the surface. */
export function createBoardLinesGeometry(cellsX: number, cellsY: number, spec: BoardSpec, cameraElevationDeg: number, cameraAzimuthDeg: number): THREE.BufferGeometry {
  const cell = spec.pitch, gx = (cellsX * cell) / 2, gy = (cellsY * cell) / 2, w = spec.gridLineW / 2, top = 0.0005;
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  // a quad from four (x, north) corners, counter-clockwise seen from above
  const quad = (c: [number, number][]): void => {
    const at = pos.length / 3;
    for (const [x, y] of c) { pos.push(x, top, -y); nrm.push(0, 1, 0); }
    idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  const bar = (x0: number, x1: number, y0: number, y1: number): void => quad([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  for (let i = 0; i <= cellsX; i++) { const x = -gx + i * cell; bar(x - w, x + w, -gy - w, gy + w); }
  for (let j = 0; j <= cellsY; j++) { const y = -gy + j * cell; bar(-gx - w, gx + w, y - w, y + w); }
  // Cell-centre marks are engraved on the board diagonals so that the fixed isometric camera shows them as
  // upright "+" crosshairs; the arm that runs away from the camera is stretched by 1 / sin(elevation) so
  // both arms measure the same on screen.
  const a = spec.crossArm, cw = spec.gridLineW * 0.3, az = THREE.MathUtils.degToRad(cameraAzimuthDeg);
  const right: [number, number] = [Math.cos(az), Math.sin(az)], away: [number, number] = [-Math.sin(az), Math.cos(az)];
  const foreshorten = Math.sin(THREE.MathUtils.degToRad(cameraElevationDeg));
  const arm = (cx: number, cy: number, d: [number, number], half: number, hw: number): void => {
    const n = [-d[1], d[0]];
    quad(([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]) => [cx + sx * d[0] * half + sy * n[0] * hw, cy + sx * d[1] * half + sy * n[1] * hw]));
  };
  for (let i = 0; i < cellsX; i++) for (let j = 0; j < cellsY; j++) {
    const cx = -gx + (i + 0.5) * cell, cy = -gy + (j + 0.5) * cell;
    arm(cx, cy, right, a, cw / foreshorten);
    arm(cx, cy, away, a / foreshorten, cw);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

/** The two slabs of a duel and their markings. `build()` regenerates them for a new grid. */
export class ProceduralBoards {
  readonly group = new THREE.Group();
  /** The engraved lines: they must stay out of the buffer the GTAO is traced in. */
  readonly lines: THREE.Mesh[] = [];
  private readonly owned: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];

  constructor(private readonly kit: Kit, private readonly spec: BoardSpec, private cameraElevationDeg: number, private cameraAzimuthDeg: number) {
    this.group.name = "Boards";
  }

  setCameraAngles(elevationDeg: number, azimuthDeg: number): void {
    this.cameraElevationDeg = elevationDeg;
    this.cameraAzimuthDeg = azimuthDeg;
  }

  build(size: BoardSize): void {
    this.clear();
    const { spec, kit } = this;
    const hx = (size.width * spec.pitch) / 2 + spec.margin, hz = (size.height * spec.pitch) / 2 + spec.margin;
    for (const side of ["enemy", "player"] as BoardSide[]) {
      const cz = boardCenterZ(size, side);
      // (geometry in world space: the micro-grain is read in object space, so the two slabs differ)
      const slabGeo = createBoardSlabGeometry(size.width, size.height, spec).translate(0, 0, cz);
      // a delicate warm burn toward the slab edge, sized from the slab itself (any board gets it)
      const slabMat = kit.upgrade(new THREE.MeshStandardMaterial({ name: "Board", color: new THREE.Color("#D4C6B1"), metalness: 0, roughness: 0.8 }), {
        micro: "board", grain: 0.34, grainRough: 0.16, mottle: 0.018, speck: 0.05, vignette: [0, cz, hx, hz, 0.42, 0.075],
      });
      const slab = new THREE.Mesh(slabGeo, slabMat);
      slab.name = side === "player" ? "BoardPlayer" : "BoardEnemy";
      slab.castShadow = true; slab.receiveShadow = true;

      const lineGeo = createBoardLinesGeometry(size.width, size.height, spec, this.cameraElevationDeg, this.cameraAzimuthDeg).translate(0, 0, cz);
      const lineMat = kit.upgrade(new THREE.MeshStandardMaterial({ name: "BoardLine", color: new THREE.Color("#B3A18B"), metalness: 0, roughness: 0.85 }));
      lineMat.polygonOffset = true; lineMat.polygonOffsetFactor = -2; lineMat.polygonOffsetUnits = -2;
      const lines = new THREE.Mesh(lineGeo, lineMat);
      lines.name = slab.name + "Lines";
      lines.castShadow = false; lines.receiveShadow = true;

      this.group.add(slab, lines);
      this.lines.push(lines);
      this.owned.push({ geometry: slabGeo, material: slabMat }, { geometry: lineGeo, material: lineMat });
    }
  }

  private clear(): void {
    this.group.clear();
    this.lines.length = 0;
    for (const o of this.owned) { o.geometry.dispose(); o.material.dispose(); }
    this.owned.length = 0;
  }

  dispose(): void {
    this.clear();
  }
}

// ---------------------------------------------------------------------------------------------
// framing
// ---------------------------------------------------------------------------------------------

export interface DualBoardFrame {
  /** What the camera looks at. */
  readonly target: THREE.Vector3;
  /** World units the view must show, wide and high, whatever the window's shape. */
  readonly fitWidth: number;
  readonly fitHeight: number;
}

// Slab + tray walls: keeps the top and bottom outer corners symmetrically framed at the viewport edges.
const FRAME_TOP = 0.14;

export interface CameraPresetSpec {
  readonly id: CameraPresetId;
  readonly label: string;
  readonly projection: "perspective" | "orthographic";
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly fovDeg?: number;
}

export const CAMERA_PRESETS: Record<CameraPresetId, CameraPresetSpec> = {
  "iso-ortho": { id: "iso-ortho", label: "Iso Ortho", projection: "orthographic", azimuthDeg: 47.9, elevationDeg: 39.4 },
  tabletop: { id: "tabletop", label: "Tabletop", projection: "perspective", azimuthDeg: 0, elevationDeg: 46, fovDeg: 34 },
  angled: { id: "angled", label: "Angled", projection: "perspective", azimuthDeg: 22, elevationDeg: 44, fovDeg: 32 },
  "iso-persp": { id: "iso-persp", label: "Iso Persp", projection: "perspective", azimuthDeg: 47.9, elevationDeg: 39.4, fovDeg: 14 },
  "wide-iso": { id: "wide-iso", label: "Wide Iso", projection: "perspective", azimuthDeg: 62, elevationDeg: 40, fovDeg: 26 },
};

export interface PerspectiveDualBoardFrame {
  /** Tabletop-plane look-at target (for smooth OrbitControls). */
  readonly target: THREE.Vector3;
  /** Camera position in world space. */
  readonly position: THREE.Vector3;
  /** Tight near / far planes around the dual board (keeps GTAO depth precision sharp). */
  readonly near: number;
  readonly far: number;
}

/**
 * Fits a dual board of `size` tightly and dead-centered inside the free viewport area left by `insets`
 * under a perspective camera of vertical `fovDeg`, looking from `(elevationDeg, azimuthDeg)`.
 */
export function framePerspectiveDualBoard(
  size: BoardSize,
  spec: BoardSpec,
  elevationDeg: number,
  azimuthDeg: number,
  fovDeg: number,
  width: number,
  height: number,
  insets: { top: number; right: number; bottom: number; left: number },
): PerspectiveDualBoardFrame {
  const { halfX, halfZ } = dualBoardHalfExtents(size);
  const padX = halfX + 0.08, padZ = halfZ + 0.08;
  const y0 = -spec.thickness, y1 = FRAME_TOP, yMid = (y0 + y1) / 2;
  const corners: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [y0, y1]) {
    corners.push(new THREE.Vector3(sx * padX, y, sz * padZ));
  }

  const W = Math.max(1, width), H = Math.max(1, height), aspect = W / H;
  const xMin = -1 + (2 * insets.left) / W, xMax = 1 - (2 * insets.right) / W;
  const yMin = -1 + (2 * insets.bottom) / H, yMax = 1 - (2 * insets.top) / H;
  const cxNdc = (xMin + xMax) / 2, cyNdc = (yMin + yMax) / 2;
  const freeW = Math.max(0.05, xMax - xMin), freeH = Math.max(0.05, yMax - yMin);

  const dir = cameraDirection(elevationDeg, azimuthDeg).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
  const up = dir.clone().cross(right).normalize();
  const tanY = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);

  const target = new THREE.Vector3(0, yMid, 0);
  let dist = Math.max(padX, padZ) * 3.0;
  const v = new THREE.Vector3();

  for (let iter = 0; iter < 16; iter++) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of corners) {
      v.copy(p).sub(target);
      const zCam = Math.max(0.5, dist - v.dot(dir));
      const nx = v.dot(right) / (zCam * tanY * aspect);
      const ny = v.dot(up) / (zCam * tanY);
      if (nx < minX) minX = nx; if (nx > maxX) maxX = nx;
      if (ny < minY) minY = ny; if (ny > maxY) maxY = ny;
    }
    const errX = (minX + maxX) / 2 - cxNdc;
    const errY = (minY + maxY) / 2 - cyNdc;
    target.addScaledVector(right, errX * dist * tanY * aspect);
    target.addScaledVector(up, errY * dist * tanY);
    const ratio = Math.max((maxX - minX) / freeW, (maxY - minY) / freeH);
    dist = Math.max(3.0, dist * ratio);
  }

  // Slide target along the view ray back onto y = yMid so OrbitControls orbits around the board plane,
  // keeping the exact same camera position and view ray.
  const camPos = target.clone().addScaledVector(dir, dist);
  if (Math.abs(dir.y) > 1e-4) {
    const s = (yMid - target.y) / dir.y;
    target.addScaledVector(dir, s);
  }
  const actualDist = camPos.distanceTo(target);
  const reach = Math.hypot(padX, padZ) + 2.0;
  return {
    target,
    position: camPos,
    near: Math.max(0.5, actualDist - reach),
    far: Math.max(35, actualDist + reach + 40),
  };
}

/** Unit vector from the target toward the camera for the rig's elevation / azimuth. */
export function cameraDirection(elevationDeg: number, azimuthDeg: number): THREE.Vector3 {
  const el = THREE.MathUtils.degToRad(elevationDeg), az = THREE.MathUtils.degToRad(azimuthDeg);
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
}

/**
 * The frame that holds both boards of a `size` duel, seen by the fixed isometric camera: the extents of
 * the dual board projected on the screen axes, plus a little air. (4 x 4: 9.9 wide, as the prototype's duel.)
 */
export function frameDualBoard(size: BoardSize, spec: BoardSpec, elevationDeg: number, azimuthDeg: number): DualBoardFrame {
  const { halfX, halfZ } = dualBoardHalfExtents(size);
  const el = THREE.MathUtils.degToRad(elevationDeg), az = THREE.MathUtils.degToRad(azimuthDeg);
  const y0 = -spec.thickness, y1 = FRAME_TOP;
  // Tighter padding on tall 5-row boards so they maximize screen size; slightly more breathing room on compact 3x3 / 4x4 intro boards.
  const padX = size.height >= 5 ? 0.08 : 0.16;
  const padY = size.height >= 5 ? 0.02 : 0.14;
  // screen right = (cos az, 0, -sin az); screen up = (-sin el sin az, cos el, -sin el cos az)
  const across = halfX * Math.abs(Math.cos(az)) + halfZ * Math.abs(Math.sin(az));
  const up = Math.sin(el) * (halfX * Math.abs(Math.sin(az)) + halfZ * Math.abs(Math.cos(az))) + (Math.cos(el) * (y1 - y0)) / 2;
  return { target: new THREE.Vector3(0, (y0 + y1) / 2, 0), fitWidth: 2 * (across + padX), fitHeight: 2 * (up + padY) };
}

export interface OrthoFrustum {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** World units per CSS pixel. */
  unitsPerPixel: number;
}

/**
 * The orthographic frustum that keeps a `fitWidth` x `fitHeight` frame whole in a `width` x `height`
 * canvas (CSS pixels), centred in what the insets leave free.
 */
export function fitOrthoFrustum(fitWidth: number, fitHeight: number, width: number, height: number, insets: { top: number; right: number; bottom: number; left: number }): OrthoFrustum {
  const freeW = Math.max(1, width - insets.left - insets.right), freeH = Math.max(1, height - insets.top - insets.bottom);
  const s = Math.max(fitWidth / freeW, fitHeight / freeH);
  return {
    left: -(freeW / 2 + insets.left) * s,
    right: (freeW / 2 + insets.right) * s,
    top: (freeH / 2 + insets.top) * s,
    bottom: -(freeH / 2 + insets.bottom) * s,
    unitsPerPixel: s,
  };
}

// ---------------------------------------------------------------------------------------------
// the key light's frustum
// ---------------------------------------------------------------------------------------------

export interface ShadowFrustum {
  readonly centre: THREE.Vector3;
  /** Half extents in the light's own frame (its camera looks down `-keyDir` with +Y up). */
  readonly halfX: number;
  readonly halfY: number;
  /** Map size and blur radius (texels) that keep the penumbra as wide, in world units, as on one tile. */
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly radius: number;
}

const CASTER_TOP = 0.46; // the tallest part of the kit (the Shuttle's carriage)
const SHADOW_PAD = 0.06; // room for the VSM blur at the rim
const SHADOW_DENSITY = 640; // texels per world unit of the single-tile views (2048 over 3.2)
const SHADOW_MAX = 4096;
const SHADOW_RADIUS = 16;

/**
 * The key light's orthographic frustum, as tight as the dual board allows: a shadow lies along the light
 * from its caster, so the frustum only has to hold the casters (the slabs and everything standing on
 * them). The texels are square in world units; their density is that of the prototype's views or what a
 * 4096 map gives, whichever is less, and the blur radius follows it.
 */
export function shadowFrustum(size: BoardSize, spec: BoardSpec, keyDir: THREE.Vector3): ShadowFrustum {
  const { halfX: hx, halfZ: hz } = dualBoardHalfExtents(size);
  const y0 = -spec.thickness, hy = (CASTER_TOP - y0) / 2;
  const z = keyDir.clone().normalize(), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x);
  const ex = hx * Math.abs(x.x) + hy * Math.abs(x.y) + hz * Math.abs(x.z) + SHADOW_PAD;
  const ey = hx * Math.abs(y.x) + hy * Math.abs(y.y) + hz * Math.abs(y.z) + SHADOW_PAD;
  const density = Math.min(SHADOW_DENSITY, SHADOW_MAX / (2 * Math.max(ex, ey)));
  return {
    centre: new THREE.Vector3(0, (y0 + CASTER_TOP) / 2, 0),
    halfX: ex,
    halfY: ey,
    mapWidth: Math.max(16, Math.round(2 * ex * density)),
    mapHeight: Math.max(16, Math.round(2 * ey * density)),
    radius: (SHADOW_RADIUS * density) / SHADOW_DENSITY,
  };
}
