// The tabletop. Most of the frame is empty table. Only a rectangle around the boards can show a shadow, a
// marble's light or (at any size that matters) the micro-grain, so only that rectangle runs the kit
// material. The rest is ONE colour: a flat plane without grain, without shadow and without a moving part
// over it, under a distant key, an environment and an orthographic camera, looks the same everywhere. So
// the far ground writes a constant and computes nothing: no environment lookup, no light, no texture.
// The constant is not derived by hand: a small quad of the kit's own ground material (extras off) is
// drawn far from the boards into a 1 x 1 target whenever the camera turns (probe), and the far ground's
// vertex shader reads that texel. The near material fades its extras to exactly zero along its rim
// (uKitFade), so the two meet on the same number: there is no seam to see.
import * as THREE from "three";
import { kitUniforms } from "./kit";
import type { Kit, KitExtras } from "./kit";

const MARGIN = 0.9; // near ground: the slabs' footprint plus this much, for their shadow and the marbles' light
const FADE = 0.4;
const SIZE = 80;

export class Ground {
  readonly near: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  readonly far: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  probes = 0;
  private readonly probeQuad: THREE.Mesh<THREE.PlaneGeometry, THREE.Material>;
  private readonly probeTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly probeCamera = new THREE.OrthographicCamera(-0.05, 0.05, 0.05, -0.05, 1, 20);
  private readonly seen = new THREE.Quaternion(0, 0, 0, 0);
  private stale = true;
  private readonly dir = new THREE.Vector3();

  /** `y`: the height of the table (the underside of the slabs). */
  constructor(kit: Kit, color: THREE.Color, y: number) {
    const material = (extras: KitExtras): THREE.Material => kit.upgrade(new THREE.MeshStandardMaterial({ name: "Ground", color, roughness: 0.9, metalness: 0 }), extras);
    this.near = new THREE.Mesh(new THREE.BufferGeometry(), material({ micro: "board", grain: 0.16, grainRough: 0.08, mottle: 0.012, fade: FADE }));
    this.probeQuad = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), material({ micro: "board", grain: 0, movers: false }));
    this.probeTarget.texture.minFilter = this.probeTarget.texture.magFilter = THREE.NearestFilter;
    this.far = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        name: "GroundFar",
        toneMapped: false,
        uniforms: { tProbe: { value: this.probeTarget.texture }, uTint: { value: new THREE.Color("#FFFFFF") } },
        vertexShader: /* glsl */ `uniform sampler2D tProbe; uniform vec3 uTint; flat varying vec3 vColor;
    void main() { vColor = texture2D( tProbe, vec2( 0.5 ) ).rgb * uTint; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
        fragmentShader: /* glsl */ `flat varying vec3 vColor; void main() { gl_FragColor = vec4( vColor, 1.0 ); }`,
      }),
    );
    this.near.receiveShadow = true; this.far.receiveShadow = false; this.probeQuad.receiveShadow = false;
    for (const g of [this.near, this.far, this.probeQuad]) { g.rotation.x = -Math.PI / 2; g.position.y = y; g.castShadow = false; }
    this.probeQuad.position.set(SIZE - 3, y, SIZE - 3); this.probeQuad.visible = false;
  }

  get objects(): THREE.Object3D[] {
    return [this.near, this.far, this.probeQuad];
  }

  // near: the rectangle (+-hx, +-hz) around the origin in world xz, grown by the margin; far: four trapezoids
  // from its corners out to +-SIZE. Both meshes use the very same corner coordinates, so the shared edges
  // rasterise watertight.
  setRect(halfX: number, halfZ: number): void {
    const hx = halfX + MARGIN, hz = halfZ + MARGIN, S = SIZE;
    const inner: [number, number][] = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]]; // (the planes lie in their own XY: y = -world z)
    const outer: [number, number][] = [[-S, -S], [S, -S], [S, S], [-S, S]];
    const fill = (mesh: THREE.Mesh, quads: [number, number][][]): void => {
      const pos: number[] = [], nrm: number[] = [];
      for (const [a, b, c, d] of quads) for (const p of [a, b, c, a, c, d]) { pos.push(p[0], p[1], 0); nrm.push(0, 0, 1); }
      mesh.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      mesh.geometry.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
      mesh.geometry.computeBoundingSphere();
    };
    fill(this.near, [inner]);
    fill(this.far, [0, 1, 2, 3].map((i) => [outer[i], outer[(i + 1) % 4], inner[(i + 1) % 4], inner[i]]));
    kitUniforms(this.near.material).uKitFade.value.set(0, 0, hx, hz);
    this.stale = true;
  }

  /**
   * The far ground's colour: the kit's ground material as this camera sees it, measured (one draw, one
   * pixel). Only when the camera has turned. `hide`: what must not be in that draw (the marbles' decals).
   */
  probe(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, hide: readonly THREE.Object3D[]): boolean {
    if (!this.stale && this.seen.equals(camera.quaternion)) return false;
    this.stale = false; this.seen.copy(camera.quaternion);
    const shown = [this.near, this.far, ...hide].map((o) => [o, o.visible] as const);
    for (const [o] of shown) o.visible = false;
    this.probeQuad.visible = true;
    const P = this.probeCamera;
    P.quaternion.copy(camera.quaternion);
    P.position.copy(this.probeQuad.position).addScaledVector(camera.getWorldDirection(this.dir), -8); P.updateMatrixWorld(true);
    const auto = renderer.shadowMap.autoUpdate, background = scene.background;
    renderer.shadowMap.autoUpdate = false; scene.background = null;
    renderer.setRenderTarget(this.probeTarget); renderer.render(scene, P);
    renderer.shadowMap.autoUpdate = auto; scene.background = background;
    this.probeQuad.visible = false;
    for (const [o, v] of shown) o.visible = v;
    this.probes++;
    return true;
  }

  dispose(): void {
    for (const m of [this.near, this.far, this.probeQuad]) { m.geometry.dispose(); m.material.dispose(); }
    this.probeTarget.dispose();
  }
}
