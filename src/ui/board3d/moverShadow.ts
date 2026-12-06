// Moving parts: their own small shadow map.
// Everything a controller moves is drawn from the key light into a small half-float target: r = 1 (a solid
// is here), g = its height. One blur pass turns that into a soft silhouette and a locally averaged height
// (g / r). Every kit material reads it (kit.ts, uKitMov): a point below a part, along the light, is in its
// shadow; a point just below it also loses ambient light. The static shadow map and the GTAO buffer never
// hear of it, so a jaw can swing and a carriage can slide for as long as they like without a rebuild.
// At most 512 px on its longer side, multisampled 4x (a silhouette still crosses a texel smoothly), blurred
// with five bilinear taps in one pass. It is redrawn only when a part's matrix really changed (by more
// than 1e-4), not because a controller wrote the same pose again.
import * as THREE from "three";
import type { KitMoverUniforms } from "./kit";
import { quadMaterial } from "./quad";
import type { QuadDrawer } from "./quad";

/** Solid moving parts are also on this layer: the movers' map draws only it. */
export const MOVER_LAYER = 2;
const MAX_SIZE = 512;
const TEXEL = 0.0126; // 12 mm a texel where the frustum allows it
const SIGMA_WORLD = 0.011; // the penumbra wanted, world units (as wide as the texels allow)

export class MoverShadow {
  readonly map = new THREE.WebGLRenderTarget(4, 4, { format: THREE.RGFormat, type: THREE.HalfFloatType, depthBuffer: false });
  readonly size = new THREE.Vector2(0, 0);
  draws = 0;
  private readonly target = new THREE.WebGLRenderTarget(4, 4, { format: THREE.RGFormat, type: THREE.HalfFloatType, depthBuffer: true, samples: 4 });
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 16);
  private pose = new Float32Array(0);
  private stale = true;
  private readonly clear = new THREE.Color();
  private readonly blur = quadMaterial(
    "MoverBlur",
    { tSrc: { value: null }, uTap: { value: new THREE.Vector2() } },
    /* glsl */ `
    uniform sampler2D tSrc;
    uniform vec2 uTap;
    varying vec2 vUv;
    void main() {
      vec2 d = vec2( uTap.x, - uTap.y );
      gl_FragColor = 0.5 * texture2D( tSrc, vUv ) + 0.125 * ( texture2D( tSrc, vUv + uTap ) + texture2D( tSrc, vUv - uTap ) + texture2D( tSrc, vUv + d ) + texture2D( tSrc, vUv - d ) );
    }`,
  );
  private readonly depth = new THREE.ShaderMaterial({
    name: "MoverHeight",
    blending: THREE.NoBlending,
    vertexShader: /* glsl */ `varying float vY; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `varying float vY; void main() { gl_FragColor = vec4( 1.0, vY, 0.0, 1.0 ); }`,
  });

  constructor(private readonly uniforms: KitMoverUniforms) {
    this.camera.layers.set(MOVER_LAYER);
    uniforms.uKitMov.value = this.map.texture;
  }

  /** The frustum of the static shadow map (half extents `ex` x `ey` in the light's own frame, around `centre`). */
  setFrustum(ex: number, ey: number, centre: THREE.Vector3, keyDir: THREE.Vector3): void {
    const c = this.camera;
    c.position.copy(centre).addScaledVector(keyDir, 8); c.up.set(0, 1, 0); c.lookAt(centre);
    c.left = -ex; c.right = ex; c.top = ey; c.bottom = -ey;
    c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    // the same texel on both axes, 12 mm where 512 px allow it
    const density = Math.min(1 / TEXEL, MAX_SIZE / (2 * Math.max(ex, ey)));
    const w = Math.max(4, Math.ceil(2 * ex * density)), h = Math.max(4, Math.ceil(2 * ey * density));
    if (this.size.x !== w || this.size.y !== h) { this.size.set(w, h); this.map.setSize(w, h); this.target.setSize(w, h); }
    // five taps: the centre (half the weight) and four diagonal ones `tap` texels out. Variance tap^2 / 2:
    // the taps go out as far as the wanted penumbra asks, between 1 texel (a 3 x 3 tent) and 1.5 (no gaps yet)
    const texel = (2 * ex) / w, tap = Math.min(1.5, Math.max(1, (Math.SQRT2 * SIGMA_WORLD) / texel));
    this.blur.uniforms.uTap.value.set(tap / w, tap / h);
    this.uniforms.uKitMovMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    this.stale = true;
  }

  /** The set of parts changed (tiles added / removed): the next draw is not skipped. */
  invalidate(): void {
    this.stale = true;
  }

  /** Redraws the map if a mover is somewhere else than when it was last drawn (their world matrices are the whole state). */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, parts: readonly THREE.Object3D[], quad: QuadDrawer): boolean {
    const n = parts.length * 16;
    let moved = this.stale || this.pose.length !== n;
    if (this.pose.length !== n) this.pose = new Float32Array(n);
    for (let p = 0; p < parts.length; p++) {
      parts[p].updateWorldMatrix(true, false);
      const e = parts[p].matrixWorld.elements;
      if (!moved) for (let i = 0; i < 16; i++) if (Math.abs(e[i] - this.pose[16 * p + i]) > 1e-4) { moved = true; break; }
    }
    if (!moved) return false;
    for (let p = 0; p < parts.length; p++) this.pose.set(parts[p].matrixWorld.elements, 16 * p);
    this.stale = false;
    const auto = renderer.shadowMap.autoUpdate, background = scene.background, clear = renderer.getClearColor(this.clear).getHex(), alpha = renderer.getClearAlpha();
    renderer.shadowMap.autoUpdate = false; scene.background = null; scene.overrideMaterial = this.depth;
    renderer.setRenderTarget(this.target); renderer.setClearColor(0x000000, 0); renderer.clear();
    if (parts.length) renderer.render(scene, this.camera);
    scene.overrideMaterial = null; scene.background = background; renderer.shadowMap.autoUpdate = auto; renderer.setClearColor(clear, alpha);
    this.blur.uniforms.tSrc.value = this.target.texture;
    quad.draw(this.blur, this.map);
    this.draws++;
    return true;
  }

  dispose(): void {
    this.map.dispose(); this.target.dispose(); this.blur.dispose(); this.depth.dispose();
  }
}
