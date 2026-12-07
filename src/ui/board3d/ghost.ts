// The placement ghost: the piece under the pointer as translucent emerald (legal) or crimson (not) glass,
// and a unified outer-perimeter frame around the hovered or dragged piece footprint. Both are light: never
// in the shadow map, never in the buffer the GTAO is traced in, so showing, moving or hiding them rebuilds
// nothing.
// Supports both single-cell tiles and multi-cell welded pieces (pooling cloned templates when a weld repeats
// the same asset type, e.g. Double Bend = 2x elbow_pipe).
import * as THREE from "three";
import type { TileLibrary } from "./tileLibrary";
import type { TileAssetId } from "./types";

const VALID = new THREE.Color(0.05, 0.62, 0.3), INVALID = new THREE.Color(0.78, 0.045, 0.07);
const FRAME_GAIN = 1.25;

// (the scene target's alpha is the AO mask of the frame: every blend here leaves it as it is)
const keepAlpha = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;

export interface GhostCellFrame {
  /** Grid coordinate (used to omit internal edges between adjacent cells of the same multi-cell piece). */
  readonly gx: number;
  readonly gy: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export class GhostLayer {
  readonly group = new THREE.Group();
  private readonly tilesHolder = new THREE.Group();
  /** Pool of prepared ghost clones per assetId (a welded piece may need 2–3 copies of the same tile). */
  private readonly pools = new Map<TileAssetId, THREE.Object3D[]>();
  private readonly active: THREE.Object3D[] = [];
  private readonly depth: THREE.ShaderMaterial;
  private readonly clear: THREE.ShaderMaterial;
  private readonly color = new THREE.ShaderMaterial({
    name: "Ghost",
    transparent: true,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    ...keepAlpha,
    uniforms: { uColor: { value: VALID.clone() }, uOpacity: { value: 0.62 }, uKey: { value: new THREE.Vector3(0, 1, 0) } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV;
      void main() {
        vN = normalize( mat3( modelMatrix ) * normal );
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        vV = normalize( ( viewMatrix * vec4( vN, 0.0 ) ).xyz );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uOpacity; uniform vec3 uKey;
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec3 n = normalize( vN );
        float wrap = clamp( dot( n, uKey ) * 0.5 + 0.5, 0.0, 1.0 );
        float lit = 0.26 + 0.84 * wrap * wrap;
        float rim = pow( 1.0 - clamp( abs( normalize( vV ).z ), 0.0, 1.0 ), 2.0 );
        gl_FragColor = vec4( uColor * ( lit + 0.55 * rim ), uOpacity * ( 0.82 + 0.18 * rim ) );
      }`,
  });
  private readonly frame: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly fill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private frameKey = "";

  constructor(private readonly library: TileLibrary, keyDir: THREE.Vector3) {
    this.group.name = "Ghost"; this.group.userData.noAO = true;
    this.depth = this.color.clone();
    this.depth.name = "GhostDepth"; this.depth.colorWrite = false; this.depth.depthWrite = true;
    this.clear = new THREE.ShaderMaterial({
      name: "GhostClear", transparent: true, colorWrite: false, depthWrite: true, depthFunc: THREE.AlwaysDepth,
      vertexShader: /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: /* glsl */ `void main() { gl_FragDepth = 1.0; gl_FragColor = vec4( 0.0 ); }`,
    });
    (this.color.uniforms.uKey.value as THREE.Vector3).copy(keyDir).normalize();
    const flat = (opacity: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ name: "GhostFrame", transparent: true, depthWrite: false, opacity, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, ...keepAlpha });
    this.frame = new THREE.Mesh(new THREE.BufferGeometry(), flat(0.92));
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), flat(0.16));
    for (const m of [this.fill, this.frame]) { m.castShadow = false; m.receiveShadow = false; m.visible = false; m.renderOrder = 8; this.group.add(m); }
    this.group.add(this.tilesHolder);
  }

  private cloneTemplate(type: TileAssetId): THREE.Object3D {
    const t = this.library.get(type).scene.clone(true);
    const meshes: THREE.Mesh[] = [];
    t.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      if (o.userData.noAO) o.visible = false;
      else meshes.push(o as THREE.Mesh);
    });
    for (const m of meshes) {
      m.castShadow = false; m.receiveShadow = false; m.layers.set(0);
      const clear = m.clone(false), pre = m.clone(false);
      clear.material = this.clear; clear.renderOrder = 9;
      pre.material = this.depth; pre.renderOrder = 10;
      m.material = this.color; m.renderOrder = 11;
      m.parent?.add(clear, pre);
    }
    return t;
  }

  private acquire(type: TileAssetId, index: number): THREE.Object3D {
    let pool = this.pools.get(type);
    if (!pool) { pool = []; this.pools.set(type, pool); }
    while (pool.length <= index) pool.push(this.cloneTemplate(type));
    return pool[index];
  }

  /** Shows (or hides: empty list) all translucent tiles of a single or multi-cell welded placement ghost. */
  setTiles(entries: readonly { type: TileAssetId; matrix: THREE.Matrix4 }[]): void {
    for (const o of this.active) this.tilesHolder.remove(o);
    this.active.length = 0;
    const used = new Map<TileAssetId, number>();
    for (const e of entries) {
      const idx = used.get(e.type) ?? 0;
      used.set(e.type, idx + 1);
      const obj = this.acquire(e.type, idx);
      obj.matrixAutoUpdate = false;
      obj.matrix.copy(e.matrix);
      obj.matrixWorldNeedsUpdate = true;
      this.tilesHolder.add(obj);
      this.active.push(obj);
    }
  }

  /** Draws a single unified outer-perimeter highlight frame around `cells` (omitting internal seams). */
  setFrames(cells: readonly GhostCellFrame[]): void {
    if (!cells.length) {
      this.frame.visible = this.fill.visible = false;
      this.frameKey = "";
      return;
    }
    const key = cells.map((c) => `${c.gx},${c.gy}@${c.x.toFixed(3)},${c.y.toFixed(3)},${c.z.toFixed(3)}`).join("|");
    if (key === this.frameKey) {
      this.frame.visible = this.fill.visible = true;
      return;
    }
    this.frameKey = key;

    const occupied = new Set(cells.map((c) => `${c.gx},${c.gy}`));
    const has = (gx: number, gy: number): boolean => occupied.has(`${gx},${gy}`);

    const o = 0.494, t = 0.032, i = o - t;
    const ring: number[] = [];
    const fill: number[] = [];
    const quad = (buf: number[], y: number, x0: number, z0: number, x1: number, z1: number): void => {
      buf.push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0);
    };

    for (const c of cells) {
      const n = has(c.gx, c.gy - 1);
      const s = has(c.gx, c.gy + 1);
      const w = has(c.gx - 1, c.gy);
      const e = has(c.gx + 1, c.gy);
      // Extend fill all the way across internal weld seams (`0.50`) so the whole piece reads as one seamless wash
      const fx0 = c.x - (w ? 0.5 : i), fx1 = c.x + (e ? 0.5 : i);
      const fz0 = c.z - (n ? 0.5 : i), fz1 = c.z + (s ? 0.5 : i);
      quad(fill, c.y, fx0, fz0, fx1, fz1);

      // Draw ONLY outer perimeter edges (no double internal lines across welded cells!)
      if (!n) quad(ring, c.y, c.x - (w ? 0.5 : o), c.z - o, c.x + (e ? 0.5 : o), c.z - i);
      if (!s) quad(ring, c.y, c.x - (w ? 0.5 : o), c.z + i, c.x + (e ? 0.5 : o), c.z + o);
      if (!w) quad(ring, c.y, c.x - o, c.z - (n ? 0.5 : o), c.x - i, c.z + (s ? 0.5 : o));
      if (!e) quad(ring, c.y, c.x + i, c.z - (n ? 0.5 : o), c.x + o, c.z + (s ? 0.5 : o));

      // Fill concave inner L-corners where two perpendicular neighbors exist but the diagonal cell does not
      if (n && w && !has(c.gx - 1, c.gy - 1)) quad(ring, c.y, c.x - 0.5, c.z - 0.5, c.x - i, c.z - i);
      if (n && e && !has(c.gx + 1, c.gy - 1)) quad(ring, c.y, c.x + i, c.z - 0.5, c.x + 0.5, c.z - i);
      if (s && w && !has(c.gx - 1, c.gy + 1)) quad(ring, c.y, c.x - 0.5, c.z + i, c.x - i, c.z + 0.5);
      if (s && e && !has(c.gx + 1, c.gy + 1)) quad(ring, c.y, c.x + i, c.z + i, c.x + 0.5, c.z + 0.5);
    }

    this.frame.geometry.dispose();
    this.fill.geometry.dispose();
    const fg = new THREE.BufferGeometry();
    fg.setAttribute("position", new THREE.Float32BufferAttribute(ring, 3));
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(fill, 3));
    this.frame.geometry = fg;
    this.fill.geometry = lg;
    this.frame.visible = this.fill.visible = true;
  }

  setValid(valid: boolean): void {
    const c = valid ? VALID : INVALID;
    (this.color.uniforms.uColor.value as THREE.Color).copy(c);
    this.frame.material.color.copy(c).multiplyScalar(FRAME_GAIN);
    this.fill.material.color.copy(c);
  }

  dispose(): void {
    this.depth.dispose(); this.color.dispose(); this.clear.dispose();
    for (const m of [this.frame, this.fill]) { m.geometry.dispose(); m.material.dispose(); }
    this.pools.clear();
    this.active.length = 0;
  }
}
