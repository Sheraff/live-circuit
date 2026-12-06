// GTAOPass as a baker. Its depth / normal redraw, its AO trace and its denoise run only when the static
// scene or the camera changed; the final composite multiplies the kept result onto every frame. The kept
// result is ONE 8-bit channel (the denoise writes straight into it), at half the frame on a 2x display.
// Marbles and moving parts are not in it (they would leave ghosts): the kit grounds them itself.
import * as THREE from "three";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { SimplexNoise } from "three/examples/jsm/math/SimplexNoise.js";
import type { GtaoSettings } from "./assets";

/** The parts of GTAOPass this module reaches into (three r187; the version is pinned). */
interface GTAOInternals {
  _overrideVisibility(): void;
  _restoreVisibility(): void;
  _visibilityCache: THREE.Object3D[];
  normalRenderTarget: THREE.WebGLRenderTarget;
}

export class GtaoBaker {
  readonly pass: GTAOPass;
  private readonly internals: GTAOInternals;
  private readonly noise: THREE.DataTexture;

  /**
   * `excluded`: objects that must never write the depth / normal buffer the AO is traced in, nor the
   * cached shadow map: additive halos, energy bolts and contact decals would cast occlusion as if they
   * were cards, and a marble or a jaw in mid-swing would leave its ghost in a buffer that is kept.
   */
  constructor(scene: THREE.Scene, camera: THREE.Camera, private readonly settings: GtaoSettings, excluded: () => Iterable<THREE.Object3D>) {
    const pass = new GTAOPass(scene, camera, 4, 4);
    pass.updateGtaoMaterial({ radius: settings.radius, thickness: settings.thickness, distanceExponent: settings.distanceExponent, distanceFallOff: settings.distanceFallOff, scale: settings.scale, samples: settings.samples, screenSpaceRadius: false });
    // depthPhi is a distance in world units: the stock 2.0 would blur AO straight across a 0.1-high tray wall
    pass.updatePdMaterial(settings.denoise);
    pass.blendIntensity = settings.intensity;
    pass.output = GTAOPass.OUTPUT.Off; // trace + denoise only; the final composite shows it
    pass.pdRenderTarget.dispose();
    pass.pdRenderTarget = new THREE.WebGLRenderTarget(4, 4, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false });
    {
      // GTAOPass seeds the rotation noise of its denoise from Math.random, so no two page loads drew the
      // same picture. A fixed seed makes a frame reproducible.
      let seed = 0x2f6e2b1;
      const random = (): number => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const simplex = new SimplexNoise({ random }), n = 64, data = new Uint8Array(n * n * 4);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const k = (i * n + j) * 4;
        data[k] = (simplex.noise(i, j) * 0.5 + 0.5) * 255; data[k + 1] = (simplex.noise(i + n, j) * 0.5 + 0.5) * 255;
        data[k + 2] = (simplex.noise(i, j + n) * 0.5 + 0.5) * 255; data[k + 3] = (simplex.noise(i + n, j + n) * 0.5 + 0.5) * 255;
      }
      const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.needsUpdate = true;
      pass.pdNoiseTexture.dispose(); pass.pdNoiseTexture = tex; pass.pdMaterial.uniforms.tNoise.value = tex;
      this.noise = tex;
    }
    const internals = pass as unknown as GTAOInternals;
    const hide = internals._overrideVisibility.bind(pass);
    internals._overrideVisibility = () => {
      hide();
      for (const o of excluded()) if (o.visible) { o.visible = false; internals._visibilityCache.push(o); }
    };
    this.pass = pass;
    this.internals = internals;
  }

  get intensity(): number {
    return this.pass.blendIntensity;
  }

  /** The cached AO: one 8-bit channel. */
  get aoTexture(): THREE.Texture {
    return this.pass.pdRenderTarget.texture;
  }

  get aoSize(): [number, number] {
    return [this.pass.pdRenderTarget.width, this.pass.pdRenderTarget.height];
  }

  /** Static depth + view normals of the last bake (what the marbles' decals read). */
  get depthTexture(): THREE.Texture | null {
    return this.internals.normalRenderTarget?.depthTexture ?? null;
  }

  get normalTexture(): THREE.Texture | null {
    return this.internals.normalRenderTarget?.texture ?? null;
  }

  /** `pixelScale`: device pixels of the AO buffer per CSS pixel (the denoise kernel is in pixels: keep its footprint on the board). */
  setSize(width: number, height: number, pixelScale: number): void {
    this.pass.setSize(width, height);
    this.pass.updatePdMaterial({ radius: this.settings.denoise.radius * pixelScale });
  }

  /** Hides everything that is not static and solid (for the shadow-map draw). Pair with `restore()`. */
  hideExcluded(): void {
    this.internals._overrideVisibility();
  }

  restore(): void {
    this.internals._restoreVisibility();
  }

  /** Switches the camera GTAOPass renders from (recompiling depth/AO shaders only if projection type changed). */
  setCamera(camera: THREE.Camera): void {
    const persp = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? 1 : 0;
    this.pass.camera = camera;
    if (this.pass.gtaoMaterial.defines.PERSPECTIVE_CAMERA !== persp) {
      this.pass.gtaoMaterial.defines.PERSPECTIVE_CAMERA = persp;
      this.pass.gtaoMaterial.needsUpdate = true;
    }
    if (this.pass.depthRenderMaterial.defines.PERSPECTIVE_CAMERA !== persp) {
      this.pass.depthRenderMaterial.defines.PERSPECTIVE_CAMERA = persp;
      this.pass.depthRenderMaterial.needsUpdate = true;
    }
  }

  /** Depth + normals, AO trace, denoise. */
  bake(renderer: THREE.WebGLRenderer): void {
    // (output Off: the pass traces and denoises into its own targets and never touches the buffers it is handed)
    (this.pass.render as unknown as (r: THREE.WebGLRenderer, w: null, rb: null) => void).call(this.pass, renderer, null, null);
  }

  dispose(): void {
    this.pass.dispose();
    this.noise.dispose();
  }
}
