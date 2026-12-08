// Offscreen studio 3D thumbnail renderer for the Parts Bin (PieceDock).
// Reuses the engine's already-loaded WebGLRenderer, TileLibrary, PMREM environment, and QuadDrawer:
// zero extra WebGL contexts, zero duplicate assets, 4x MSAA, Khronos Neutral tone mapping, transparent
// background, and cached forever by `(defId, rotation, flipped)`.
import * as THREE from "three";
import { normalizeQuarterTurns } from "./boardCoords";
import { cameraDirection } from "./proceduralBoard";
import type { QuadDrawer } from "./quad";
import type { TileLibrary } from "./tileLibrary";
import type { GhostTile3D, KitSpec } from "./types";
import { buildThumbnailWeldMeshes } from "./weldBridges";
import type { WeldSeam } from "./weldBridges";

const THUMB_AZIMUTH_DEG = 47.9;
const THUMB_ELEVATION_DEG = 55;
const THUMB_WIDTH_PX = 224;
const THUMB_HEIGHT_PX = 196;
const THUMB_PAD = 1.03;

export class PieceThumbnailRenderer {
  private readonly cache = new Map<string, string>();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 30);
  private readonly holder = new THREE.Group();
  private readonly dir = cameraDirection(THUMB_ELEVATION_DEG, THUMB_AZIMUTH_DEG).normalize();
  private readonly hdrRT: THREE.WebGLRenderTarget;
  private readonly outRT: THREE.WebGLRenderTarget;
  private readonly blitMat: THREE.ShaderMaterial;
  private readonly widthPx: number;
  private readonly heightPx: number;
  private readonly pixels: Uint8Array;
  private canvas: HTMLCanvasElement | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly library: TileLibrary,
    private readonly quad: QuadDrawer,
    private readonly spec: KitSpec,
    envMap: THREE.Texture,
    keyDir: THREE.Vector3,
    keyColor: THREE.Color,
    keyStrength: number,
    widthPx = THUMB_WIDTH_PX,
    heightPx = THUMB_HEIGHT_PX,
  ) {
    this.widthPx = widthPx;
    this.heightPx = heightPx;
    this.scene.background = null;
    this.scene.environment = envMap;
    this.scene.environmentIntensity = 0.58;

    const key = new THREE.DirectionalLight(keyColor, keyStrength);
    key.position.copy(keyDir).multiplyScalar(8);
    const fill = new THREE.HemisphereLight(0xfff9ef, 0xd8cbb8, 0.42);
    this.scene.add(key, fill, this.holder);

    this.hdrRT = new THREE.WebGLRenderTarget(widthPx, heightPx, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthBuffer: true,
    });
    this.outRT = new THREE.WebGLRenderTarget(widthPx, heightPx, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
    });
    // Tone-map linear HDR -> sRGB with alpha preserved so the thumbnail floats cleanly on the Parts Bin card.
    this.blitMat = new THREE.ShaderMaterial({
      name: "ThumbToneMap",
      uniforms: { tSrc: { value: this.hdrRT.texture } },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tSrc;
        varying vec2 vUv;
        vec3 neutralTone(vec3 color) {
          const float startCompression = 0.8 - 0.04;
          const float desaturation = 0.15;
          float x = min(color.r, min(color.g, color.b));
          float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
          color -= offset;
          float peak = max(color.r, max(color.g, color.b));
          if (peak < startCompression) return color;
          const float d = 1.0 - startCompression;
          float newPeak = 1.0 - d * d / (peak + d - startCompression);
          color *= newPeak / peak;
          float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
          return mix(color, vec3(newPeak), g);
        }
        vec3 toSrgb(vec3 c) {
          c = max(c, vec3(0.0));
          return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
        }
        void main() {
          vec4 s = texture2D(tSrc, vUv);
          if (s.a < 0.004) { gl_FragColor = vec4(0.0); return; }
          vec3 rgb = toSrgb(clamp(neutralTone(s.rgb / max(s.a, 1e-4)), 0.0, 1.0));
          gl_FragColor = vec4(rgb, clamp(s.a, 0.0, 1.0));
        }
      `,
    });
    this.pixels = new Uint8Array(widthPx * heightPx * 4);
  }

  render(tiles: readonly GhostTile3D[], cacheKey: string): string | null {
    const hit = this.cache.get(cacheKey);
    if (hit !== undefined) return hit;
    if (!tiles.length || typeof document === "undefined") return null;

    this.holder.clear();
    const cellCoords: { x: number; y: number }[] = [];
    for (const t of tiles) {
      const entry = this.library.get(t.assetId);
      const clone = entry.scene.clone(true);
      const toDrop: THREE.Object3D[] = [];
      clone.traverse((o) => {
        // Drop contact shadows, energy/shield panes, and hidden FX nodes so the icon stays crisp and Box3
        // fits only visible hardware (keep LabGlass visible so Combiner tubes & Capacitor domes gleam!).
        const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (
          o.name === "ContactShadow" ||
          o.name === "ShieldPane" ||
          o.name === "Spark" ||
          !o.visible ||
          mat?.userData?.shield ||
          mat?.userData?.energy
        ) {
          toDrop.push(o);
        }
      });
      for (const o of toDrop) o.removeFromParent();
      clone.position.set(t.x, 0, t.y);
      clone.rotation.y = (normalizeQuarterTurns(t.quarterTurnsCCW) * Math.PI) / 2;
      clone.scale.x = t.flipped ? -1 : 1;
      this.holder.add(clone);
      cellCoords.push({ x: t.x, y: t.y });
    }

    // Add ceramic weld bridges between adjacent cells of a multi-cell welded piece
    const weldSeams: WeldSeam[] = [];
    if (tiles.length > 1) {
      for (let i = 0; i < cellCoords.length; i++) {
        for (let j = i + 1; j < cellCoords.length; j++) {
          const dx = cellCoords[j].x - cellCoords[i].x;
          const dy = cellCoords[j].y - cellCoords[i].y;
          if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
          weldSeams.push({
            x: (cellCoords[i].x + cellCoords[j].x) * 0.5,
            z: (cellCoords[i].y + cellCoords[j].y) * 0.5,
            orientation: dx !== 0 ? "horizontal" : "vertical",
          });
        }
      }
    }
    const welds = buildThumbnailWeldMeshes(weldSeams, this.spec);
    if (weldSeams.length) this.holder.add(welds.group);

    this.holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.holder);
    if (box.isEmpty()) {
      welds.dispose();
      return null;
    }

    // Fit orthographic frustum tightly to the piece's projected 3D bounding box
    const center = box.getCenter(new THREE.Vector3());
    this.camera.position.copy(center).addScaledVector(this.dir, 10);
    this.camera.lookAt(center);
    this.camera.updateMatrixWorld(true);

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    let maxR = 0.01, maxU = 0.01;
    const corner = new THREE.Vector3();
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          corner.set(x, y, z).sub(center);
          maxR = Math.max(maxR, Math.abs(corner.dot(right)));
          maxU = Math.max(maxU, Math.abs(corner.dot(up)));
        }
      }
    }
    const aspect = this.widthPx / this.heightPx;
    const halfH = Math.max(maxU, maxR / aspect) * THUMB_PAD;
    const halfW = halfH * aspect;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.near = 0.5;
    this.camera.far = 25;
    this.camera.updateProjectionMatrix();

    // Save renderer state & temporarily set uKitAlpha = 1 on moving parts so 4x MSAA alpha coverage is exact
    const savedAlpha: Array<{ u: { value: number }; prev: number }> = [];
    this.holder.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      const u = m?.userData?.kit?.uKitAlpha as { value: number } | undefined;
      if (u && u.value !== 1) {
        savedAlpha.push({ u, prev: u.value });
        u.value = 1;
      }
    });

    const prevTarget = this.renderer.getRenderTarget();
    const prevClearColor = new THREE.Color();
    this.renderer.getClearColor(prevClearColor);
    const prevClearAlpha = this.renderer.getClearAlpha();
    const prevShadowAuto = this.renderer.shadowMap.autoUpdate;

    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setRenderTarget(this.hdrRT);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.scene, this.camera);

    for (const s of savedAlpha) s.u.value = s.prev;

    this.quad.draw(this.blitMat, this.outRT);
    this.renderer.readRenderTargetPixels(this.outRT, 0, 0, this.widthPx, this.heightPx, this.pixels);

    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(prevClearColor, prevClearAlpha);
    this.renderer.shadowMap.autoUpdate = prevShadowAuto;

    this.holder.clear();
    welds.dispose();

    // Flip vertically into an offscreen 2D canvas -> PNG data URL
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.canvas.width = this.widthPx;
      this.canvas.height = this.heightPx;
      this.ctx2d = this.canvas.getContext("2d");
    }
    if (!this.ctx2d) return null;
    const W = this.widthPx;
    const H = this.heightPx;
    const img = this.ctx2d.createImageData(W, H);
    const rowBytes = W * 4;
    for (let y = 0; y < H; y++) {
      const srcOff = (H - 1 - y) * rowBytes;
      img.data.set(this.pixels.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
    }
    this.ctx2d.putImageData(img, 0, 0);
    const url = this.canvas.toDataURL("image/png");
    this.cache.set(cacheKey, url);
    return url;
  }

  dispose(): void {
    this.holder.clear();
    this.hdrRT.dispose();
    this.outRT.dispose();
    this.blitMat.dispose();
    this.cache.clear();
  }
}
