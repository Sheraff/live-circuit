// The placement ghost: the tile under the pointer as translucent emerald (legal) or crimson (not) glass,
// and a frame round the hovered cell. Both are light: never in the shadow map, never in the buffer the
// GTAO is traced in, so showing, moving or hiding them rebuilds nothing.
// A tile is many overlapping shells. Blended as they come they would show their insides, so each mesh is
// drawn three times: its silhouette pushes the depth buffer back to the far plane (the ghost is drawn over
// whatever stands there: a tile already on the cell, a tall neighbour in front), then depth only, then
// colour where it is the nearest ghost surface.
import * as THREE from "three";
import type { TileLibrary } from "./tileLibrary";
import type { TileAssetId } from "./types";

const VALID = new THREE.Color(0.05, 0.62, 0.3), INVALID = new THREE.Color(0.78, 0.045, 0.07);
const FRAME_GAIN = 1.25;

// (the scene target's alpha is the AO mask of the frame: every blend here leaves it as it is)
const keepAlpha = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;

export class GhostLayer {
  readonly group = new THREE.Group();
  private readonly tileHolder = new THREE.Group();
  private readonly templates = new Map<TileAssetId, THREE.Object3D>();
  private shown: THREE.Object3D | null = null;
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
        float lit = 0.26 + 0.84 * wrap * wrap; // (strong enough to read the tray's walls from its floor)
        float rim = pow( 1.0 - clamp( abs( normalize( vV ).z ), 0.0, 1.0 ), 2.0 );
        gl_FragColor = vec4( uColor * ( lit + 0.55 * rim ), uOpacity * ( 0.82 + 0.18 * rim ) );
      }`,
  });
  private readonly frame: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly fill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  constructor(private readonly library: TileLibrary, keyDir: THREE.Vector3) {
    this.group.name = "Ghost"; this.group.userData.noAO = true;
    // The depth-only pass is the SAME program as the colour pass: two different vertex shaders need not
    // land on the very same depth, and the colour pass is drawn only where it does.
    this.depth = this.color.clone();
    this.depth.name = "GhostDepth"; this.depth.colorWrite = false; this.depth.depthWrite = true;
    this.clear = new THREE.ShaderMaterial({
      name: "GhostClear", transparent: true, colorWrite: false, depthWrite: true, depthFunc: THREE.AlwaysDepth,
      vertexShader: /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: /* glsl */ `void main() { gl_FragDepth = 1.0; gl_FragColor = vec4( 0.0 ); }`,
    });
    (this.color.uniforms.uKey.value as THREE.Vector3).copy(keyDir).normalize();
    // the cell frame: a flat square ring a little inside the cell, and a faint wash over the cell
    const o = 0.492, i = 0.462, ring: number[] = [];
    const quad = (x0: number, z0: number, x1: number, z1: number): void => { ring.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0); };
    quad(-o, -o, o, -i); quad(-o, i, o, o); quad(-o, -i, -i, i); quad(i, -i, o, i);
    const ringGeo = new THREE.BufferGeometry(), fillGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute("position", new THREE.Float32BufferAttribute(ring, 3));
    fillGeo.setAttribute("position", new THREE.Float32BufferAttribute([-i, 0, -i, -i, 0, i, i, 0, i, -i, 0, -i, i, 0, i, i, 0, -i], 3));
    const flat = (opacity: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ name: "GhostFrame", transparent: true, depthWrite: false, opacity, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, ...keepAlpha });
    this.frame = new THREE.Mesh(ringGeo, flat(0.9));
    this.fill = new THREE.Mesh(fillGeo, flat(0.16));
    for (const m of [this.fill, this.frame]) { m.castShadow = false; m.receiveShadow = false; m.visible = false; m.renderOrder = 8; this.group.add(m); }
    this.group.add(this.tileHolder);
  }

  private template(type: TileAssetId): THREE.Object3D {
    let t = this.templates.get(type);
    if (!t) {
      t = this.library.get(type).scene.clone(true);
      const meshes: THREE.Mesh[] = [];
      t.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        // (decals, the splitter's glint, energy panes and glass are light: a ghost has none)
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
      this.templates.set(type, t);
    }
    return t;
  }

  /** Shows (or hides: `null`) the translucent tile. `matrix`: the placement's world matrix. */
  setTile(type: TileAssetId | null, matrix?: THREE.Matrix4): void {
    const next = type ? this.template(type) : null;
    if (this.shown !== next) {
      if (this.shown) this.tileHolder.remove(this.shown);
      if (next) this.tileHolder.add(next);
      this.shown = next;
    }
    if (next && matrix) {
      this.tileHolder.matrixAutoUpdate = false;
      this.tileHolder.matrix.copy(matrix);
      this.tileHolder.matrixWorldNeedsUpdate = true;
    }
  }

  /** Shows (or hides: `null`) the frame round a cell centred on world `(x, z)` at height `y`. */
  setFrame(at: { x: number; y: number; z: number } | null): void {
    for (const m of [this.frame, this.fill]) {
      m.visible = !!at;
      if (at) m.position.set(at.x, at.y, at.z);
    }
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
    this.templates.clear();
  }
}
