// Board-level 3D combat effects:
//   1. Translucent holographic cobalt Shield Barriers along the engagement-lane front edge of each slab
//      (never covering any tile or Aegis Clamp), with strength-scaled height/density, cell-by-cell plasma
//      fizzle-in/out, and expanding bright cobalt-white impact ripples when intercepting cannon lances.
//   2. Elevated crimson Laser Lances firing cleanly above front tiles across the engagement lane, with
//      a NormalBlending ruby sheath (high contrast on the pale cream table) + HDR incandescent core,
//      muzzle ignition flash, and cobalt (blocked) or crimson (unblocked HP hit) impact bursts.
// Everything is pre-allocated, excluded from GTAO/shadow maps, and hidden with zero draw cost when idle.
import * as THREE from "three";
import { DUEL_GAP } from "./boardCoords";
import { clamp01, easeOutCubic, lerp, smooth } from "./trackMath";
import type { BoardSide, BoardSize, CombatFx3D, LaserBeam3D } from "./types";

const MAX_BEAMS = 12;
const BEAM_LIFE = 0.44;
const BEAM_FLIGHT = 0.085; // fast, punchy lance zip across the lane
const SHIELD_Z_OFFSET = DUEL_GAP / 2 - 0.032; // just inside the lane, right along each slab's front edge
const EDGE_HIT_Z_OFFSET = DUEL_GAP / 2 + 0.012;

interface ShieldUniforms {
  uDim: { value: THREE.Vector3 }; // halfWidth, height, chamfer
  uFizz: { value: number }; // 0..1 plasma dissolve
  uStrength: { value: number }; // normalized 0..1 visual density/glow boost
  uTime: { value: number };
  uHit: { value: THREE.Vector4 }; // localX, age, intensity, active
}

interface EdgeHitUniforms {
  uHalfW: { value: number };
  uHit: { value: THREE.Vector3 }; // localX, age, intensity
}

interface BeamSlot {
  sheath: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  core: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  muzzle: THREE.Sprite;
  impact: THREE.Sprite;
  impactRing: THREE.Sprite;
}

function createShieldBarrierMaterial(): { material: THREE.ShaderMaterial; uniforms: ShieldUniforms } {
  const uniforms: ShieldUniforms = {
    uDim: { value: new THREE.Vector3(2.0, 0.28, 0.045) },
    uFizz: { value: 0 },
    uStrength: { value: 0.5 },
    uTime: { value: 0 },
    uHit: { value: new THREE.Vector4(0, 10, 0, 0) },
  };
  const material = new THREE.ShaderMaterial({
    name: "BoardShieldBarrier",
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    toneMapped: false,
    vertexShader: /* glsl */ `
      uniform vec3 uDim;
      varying vec2 vLocal;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vLocal = vec2(position.x, position.y * uDim.y);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uDim;
      uniform float uFizz;
      uniform float uStrength;
      uniform float uTime;
      uniform vec4 uHit;
      varying vec2 vLocal;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        float hw = uDim.x;
        float h = uDim.y;
        float ch = uDim.z;

        // Chamfered rectangle SDF in local (x across, y up from 0..h)
        float dSide = hw - abs(vLocal.x);
        float dTop = h - vLocal.y;
        float dCut = (dSide + dTop - ch) * 0.70710678;
        float dOuter = min(min(dSide, dTop), dCut);
        if (dOuter < 0.0 || vLocal.y < 0.0) discard;

        float up = clamp(vLocal.y / max(h, 1e-4), 0.0, 1.0);
        float rimTop = exp(-max(min(dTop, dCut), 0.0) / 0.015);
        float rimBot = exp(-max(vLocal.y, 0.0) / 0.024);
        float rimSide = 0.65 * exp(-max(dSide, 0.0) / 0.018);
        float rim = max(max(rimTop, rimBot), rimSide);

        // Subtle architectural holographic lattice + slow rising scan shimmer
        float gx = abs(fract(vLocal.x * 4.0 + 0.5) - 0.5);
        float gy = abs(fract(vLocal.y * 12.0 - uTime * 0.35) - 0.5);
        float grid = (smoothstep(0.055, 0.01, gx) + 0.6 * smoothstep(0.08, 0.015, gy)) * (1.0 - 0.35 * up);
        float scan = 0.88 + 0.12 * sin(vLocal.y * 95.0 - uTime * 5.2);
        float fres = pow(1.0 - clamp(abs(dot(normalize(vWorldNormal), normalize(vViewDir))), 0.0, 1.0), 2.2);

        // Cobalt-sapphire body with electric cyan rims (matches Aegis Clamp language, stands out cleanly on warm cream)
        vec3 deepCobalt = vec3(0.09, 0.38, 0.94);
        vec3 brightCyan = vec3(0.30, 0.86, 1.00);
        vec3 hotWhite = vec3(0.86, 0.97, 1.00);

        float bodyGrad = mix(1.0, 0.34, smoothstep(0.0, 0.92, up)) * scan;
        float lvl = mix(0.78, 1.18, uStrength);

        // Impact ripple shockwave when blocking a cannon lance
        float rippleRing = 0.0;
        float rippleSpot = 0.0;
        float rippleWake = 0.0;
        if (uHit.w > 0.5) {
          float hitAge = uHit.y;
          float hitInt = uHit.z;
          vec2 delta = vec2(vLocal.x - uHit.x, (vLocal.y - h * 0.55) * 1.45);
          float dist = length(delta);
          float rad = 0.06 + hitAge * 4.4;
          float env = exp(-hitAge * 4.8) * hitInt;
          rippleRing = exp(-pow((dist - rad) / 0.085, 2.0)) * env * 2.6;
          rippleSpot = exp(-dist * dist * 16.0) * exp(-hitAge * 9.5) * hitInt * 3.2;
          rippleWake = smoothstep(rad + 0.06, rad - 0.14, dist) * exp(-dist * 1.4) * env * (0.45 + 0.55 * grid);
        }

        // Cell-by-cell plasma fizzle in / out (same tactile language as Aegis Clamp)
        float n = 0.62 * hash2(floor(vLocal * vec2(26.0, 42.0)) + floor(uTime * 24.0) * 7.0)
                + 0.38 * hash2(floor(vLocal * vec2(7.0, 12.0)) + floor(uTime * 11.0) * 3.0);
        float on = smoothstep(n - 0.07, n + 0.07, uFizz * 1.16 - 0.08);
        float tear = ((1.0 - abs(2.0 * on - 1.0)) + 0.55 * on * (1.0 - uFizz)) * step(uFizz, 0.995);

        // Translucent cobalt tint + HDR rim & impact bloom
        float alpha = clamp((0.26 * bodyGrad + 0.16 * grid + 0.34 * rim + 0.22 * fres) * lvl + 0.30 * (rippleRing + rippleSpot + rippleWake), 0.0, 0.90);
        alpha *= on * smoothstep(0.0, 0.014, dOuter);

        vec3 baseCol = mix(deepCobalt, brightCyan, clamp(0.24 + 0.68 * rim + 0.32 * fres + 0.24 * grid, 0.0, 1.0));
        vec3 glow = baseCol * lvl * (0.66 * bodyGrad + 0.48 * grid + 2.45 * rim + 0.90 * fres);
        glow += mix(brightCyan, hotWhite, 0.70) * (rippleRing + rippleSpot) + brightCyan * rippleWake * 1.45;
        glow = glow * on + brightCyan * 2.0 * tear;

        gl_FragColor = vec4(glow, alpha);
      }
    `,
  });
  return { material, uniforms };
}

function createEdgeHitMaterial(): { material: THREE.ShaderMaterial; uniforms: EdgeHitUniforms } {
  const uniforms: EdgeHitUniforms = {
    uHalfW: { value: 2.0 },
    uHit: { value: new THREE.Vector3(0, 10, 0) },
  };
  const material = new THREE.ShaderMaterial({
    name: "BoardEdgeHitFlash",
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vX;
      void main() {
        vUv = uv;
        vX = position.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uHalfW;
      uniform vec3 uHit;
      varying vec2 vUv;
      varying float vX;
      void main() {
        float age = uHit.y;
        float intensity = uHit.z;
        float dist = abs(vX - uHit.x);
        float spread = 0.18 + age * 4.8;
        float env = exp(-age * 6.5) * intensity;
        float wave = exp(-pow((dist - spread) / 0.18, 2.0)) * 0.9;
        float core = exp(-dist * dist * 5.0) * exp(-age * 11.0) * 1.8;
        float across = sin(3.14159265 * clamp(vUv.y, 0.0, 1.0));
        float edgeMask = smoothstep(uHalfW, uHalfW - 0.14, abs(vX));
        float a = (wave + core) * env * across * across * edgeMask;
        vec3 col = mix(vec3(1.8, 0.22, 0.14), vec3(3.6, 1.4, 0.7), clamp(core, 0.0, 1.0));
        gl_FragColor = vec4(col * a, a);
      }
    `,
  });
  return { material, uniforms };
}

function createRingTexture(size = 128): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size * 2 - 1;
      const dy = (y + 0.5) / size * 2 - 1;
      const r = Math.hypot(dx, dy);
      const ring = Math.exp(-(((r - 0.68) / 0.13) ** 2));
      const inner = 0.35 * Math.exp(-((r / 0.38) ** 2));
      const a = clamp01(ring + inner) * smooth((1 - r) / 0.15);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * a);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CombatFxLayer {
  readonly group = new THREE.Group();
  readonly excluded: THREE.Object3D[] = [];

  private readonly barriers: Record<BoardSide, { mesh: THREE.Mesh; uniforms: ShieldUniforms; mat: THREE.ShaderMaterial }>;
  private readonly edgeHits: Record<BoardSide, { mesh: THREE.Mesh; uniforms: EdgeHitUniforms; mat: THREE.ShaderMaterial }>;
  private readonly beams: BeamSlot[] = [];
  private readonly ringTexture: THREE.CanvasTexture;
  private readonly disposables: { dispose(): void }[] = [];
  private lastFx: CombatFx3D | null = null;
  private boardWidth = 4;
  private readonly tmp = {
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    head: new THREE.Vector3(),
    tail: new THREE.Vector3(),
    mid: new THREE.Vector3(),
    X: new THREE.Vector3(),
    Y: new THREE.Vector3(),
    Z: new THREE.Vector3(),
    basis: new THREE.Matrix4(),
  };

  constructor(glowTexture: THREE.Texture, streakTexture: THREE.Texture) {
    this.group.name = "CombatFx";
    this.ringTexture = createRingTexture();
    this.disposables.push(this.ringTexture);

    const makeBarrier = (side: BoardSide) => {
      const { material, uniforms } = createShieldBarrierMaterial();
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.translate(0, 0.5, 0); // origin at bottom center (y = 0 .. 1)
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = side === "enemy" ? "EnemyShieldBarrier" : "PlayerShieldBarrier";
      mesh.renderOrder = 5;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      mesh.userData.noAO = true;
      this.group.add(mesh);
      this.excluded.push(mesh);
      this.disposables.push(geo, material);
      return { mesh, uniforms, mat: material };
    };

    const makeEdgeHit = (side: BoardSide) => {
      const { material, uniforms } = createEdgeHitMaterial();
      const geo = new THREE.PlaneGeometry(1, 0.24);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = side === "enemy" ? "EnemyEdgeHit" : "PlayerEdgeHit";
      mesh.renderOrder = 5;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      mesh.userData.noAO = true;
      this.group.add(mesh);
      this.excluded.push(mesh);
      this.disposables.push(geo, material);
      return { mesh, uniforms, mat: material };
    };

    this.barriers = { enemy: makeBarrier("enemy"), player: makeBarrier("player") };
    this.edgeHits = { enemy: makeEdgeHit("enemy"), player: makeEdgeHit("player") };

    // Pre-allocated beam pool (NormalBlending ruby sheath + AdditiveBlending HDR crimson-white core)
    const unitPlane = new THREE.PlaneGeometry(1, 1);
    this.disposables.push(unitPlane);
    for (let i = 0; i < MAX_BEAMS; i++) {
      const sheathMat = new THREE.MeshBasicMaterial({
        map: streakTexture,
        color: new THREE.Color().setRGB(0.86, 0.06, 0.10),
        blending: THREE.NormalBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        side: THREE.DoubleSide,
      });
      const coreMat = new THREE.MeshBasicMaterial({
        map: streakTexture,
        color: new THREE.Color().setRGB(6.4, 1.15, 0.72),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        side: THREE.DoubleSide,
      });
      const sheath = new THREE.Mesh(unitPlane, sheathMat);
      const core = new THREE.Mesh(unitPlane, coreMat);
      sheath.renderOrder = 7;
      core.renderOrder = 8;
      sheath.visible = core.visible = false;
      sheath.userData.noAO = core.userData.noAO = true;

      const mkSprite = (tex: THREE.Texture, order: number) => {
        const m = new THREE.SpriteMaterial({
          map: tex,
          color: new THREE.Color(1, 1, 1),
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
          opacity: 0,
        });
        const s = new THREE.Sprite(m);
        s.renderOrder = order;
        s.visible = false;
        s.userData.noAO = true;
        this.group.add(s);
        this.excluded.push(s);
        this.disposables.push(m);
        return s;
      };

      const muzzle = mkSprite(glowTexture, 8);
      const impact = mkSprite(glowTexture, 9);
      const impactRing = mkSprite(this.ringTexture, 9);
      this.group.add(sheath, core);
      this.excluded.push(sheath, core);
      this.disposables.push(sheathMat, coreMat);
      this.beams.push({ sheath, core, muzzle, impact, impactRing });
    }
  }

  setBoardSize(size: BoardSize): void {
    this.boardWidth = size.width;
    const width = Math.max(0.8, size.width - 0.10);
    for (const side of ["enemy", "player"] as const) {
      const zSign = side === "player" ? 1 : -1;
      const b = this.barriers[side];
      b.mesh.geometry.dispose();
      const geo = new THREE.PlaneGeometry(width, 1);
      geo.translate(0, 0.5, 0);
      b.mesh.geometry = geo;
      b.mesh.position.set(0, 0.008, zSign * SHIELD_Z_OFFSET);
      b.uniforms.uDim.value.x = width * 0.5;

      const e = this.edgeHits[side];
      e.mesh.geometry.dispose();
      const eGeo = new THREE.PlaneGeometry(width, 0.24);
      eGeo.rotateX(-Math.PI / 2);
      e.mesh.geometry = eGeo;
      e.mesh.position.set(0, 0.014, zSign * EDGE_HIT_Z_OFFSET);
      e.uniforms.uHalfW.value = width * 0.5;
    }
  }

  sync(fx: CombatFx3D, viewDir: THREE.Vector3): void {
    this.lastFx = fx;
    this.apply(fx, viewDir);
  }

  /** Re-aligns camera-facing ribbons when the camera orbits. */
  updateView(viewDir: THREE.Vector3): void {
    if (this.lastFx && this.lastFx.beams.length > 0) this.applyBeams(this.lastFx.beams, viewDir);
  }

  private apply(fx: CombatFx3D, viewDir: THREE.Vector3): void {
    const t = fx.time % 1000;
    const halfW = Math.max(0.4, (this.boardWidth - 0.10) * 0.5);

    for (const side of ["enemy", "player"] as const) {
      const s = fx.shields[side];
      const b = this.barriers[side];
      const fizz = clamp01(s.level);
      b.mesh.visible = fizz > 0.004;
      if (b.mesh.visible) {
        const strNorm = clamp01(Math.log2(Math.max(1, s.strength)) / 4);
        const h = lerp(0.24, 0.34, strNorm);
        b.mesh.scale.set(1, h, 1);
        b.uniforms.uDim.value.set(halfW, h, 0.045);
        b.uniforms.uFizz.value = fizz;
        b.uniforms.uStrength.value = strNorm;
        b.uniforms.uTime.value = t;
        if (s.hit && s.hit.age >= 0 && s.hit.age < 0.50) {
          b.uniforms.uHit.value.set(s.hit.x, s.hit.age, clamp01(s.hit.intensity), 1);
        } else {
          b.uniforms.uHit.value.set(0, 10, 0, 0);
        }
      }

      const eh = fx.edgeHits?.[side];
      const e = this.edgeHits[side];
      if (eh && eh.age >= 0 && eh.age < 0.44) {
        e.mesh.visible = true;
        e.uniforms.uHit.value.set(eh.x, eh.age, clamp01(eh.intensity));
      } else {
        e.mesh.visible = false;
      }
    }

    this.applyBeams(fx.beams, viewDir);
  }

  private applyBeams(beams: readonly LaserBeam3D[], viewDir: THREE.Vector3): void {
    const { a, b, dir, head, tail, mid, X, Y, Z, basis } = this.tmp;
    const count = Math.min(beams.length, MAX_BEAMS);
    for (let i = 0; i < MAX_BEAMS; i++) {
      const slot = this.beams[i];
      if (i >= count) {
        slot.sheath.visible = slot.core.visible = slot.muzzle.visible = slot.impact.visible = slot.impactRing.visible = false;
        continue;
      }
      const bm = beams[i];
      const age = bm.age;
      if (age < 0 || age >= BEAM_LIFE) {
        slot.sheath.visible = slot.core.visible = slot.muzzle.visible = slot.impact.visible = slot.impactRing.visible = false;
        continue;
      }
      a.set(bm.from[0], bm.from[1], bm.from[2]);
      b.set(bm.to[0], bm.to[1], bm.to[2]);
      dir.subVectors(b, a);
      const totalLen = dir.length();
      if (totalLen < 1e-4) {
        slot.sheath.visible = slot.core.visible = slot.muzzle.visible = slot.impact.visible = slot.impactRing.visible = false;
        continue;
      }
      dir.divideScalar(totalLen);

      // Weight scaling by damage value (a 2-dmg ping vs an 8-dmg heavy lance)
      const weight = lerp(0.85, 1.45, clamp01(Math.log2(Math.max(1, bm.damage)) / 4));

      // Fast lance head reaches target in BEAM_FLIGHT (85ms); full beam holds punchy briefly before tail sweeps in
      const headU = easeOutCubic(clamp01(age / BEAM_FLIGHT));
      const tailU = smooth((age - 0.095) / 0.22);
      const segLen = Math.max(0, (headU - tailU) * totalLen);
      const beamAlpha = 1 - smooth((age - 0.21) / 0.15);

      if (segLen > 0.02 && beamAlpha > 0.005) {
        head.copy(a).addScaledVector(dir, headU * totalLen);
        tail.copy(a).addScaledVector(dir, tailU * totalLen);
        mid.addVectors(head, tail).multiplyScalar(0.5);

        X.copy(dir);
        Z.copy(viewDir).addScaledVector(X, -viewDir.dot(X));
        if (Z.lengthSq() < 1e-6) Z.set(0, 1, 0);
        Z.normalize();
        Y.crossVectors(Z, X);
        basis.makeBasis(X, Y, Z);

        const taper = 1 - 0.30 * smooth((age - 0.10) / 0.22);
        slot.sheath.visible = true;
        slot.sheath.position.copy(mid);
        slot.sheath.quaternion.setFromRotationMatrix(basis);
        slot.sheath.scale.set(segLen, 0.21 * weight * taper, 1);
        slot.sheath.material.opacity = 0.95 * beamAlpha;

        slot.core.visible = true;
        slot.core.position.copy(mid);
        slot.core.quaternion.setFromRotationMatrix(basis);
        slot.core.scale.set(segLen, 0.075 * weight * taper, 1);
        slot.core.material.opacity = beamAlpha;
      } else {
        slot.sheath.visible = slot.core.visible = false;
      }

      // Muzzle ignition star at origin
      const mFlash = Math.exp(-age * 20.0);
      slot.muzzle.visible = mFlash > 0.01;
      if (slot.muzzle.visible) {
        slot.muzzle.position.copy(a);
        slot.muzzle.material.color.setRGB(4.5, 1.35, 0.85);
        slot.muzzle.material.opacity = 0.92 * mFlash;
        slot.muzzle.scale.setScalar((0.22 + 0.28 * (1 - mFlash)) * weight);
      }

      // Impact burst at target once the lance head lands
      const hitAge = age - BEAM_FLIGHT * 0.72;
      if (hitAge >= 0 && hitAge < 0.36) {
        const burst = Math.exp(-hitAge * 11.5);
        const ringFade = Math.exp(-hitAge * 7.2);
        slot.impact.visible = burst > 0.01;
        slot.impact.position.copy(b);
        slot.impactRing.visible = ringFade > 0.01;
        slot.impactRing.position.copy(b);
        if (bm.blocked) {
          // Bright electric cobalt-cyan shield intercept splash + expanding ring
          slot.impact.material.color.setRGB(0.65, 2.5, 4.6);
          slot.impact.material.opacity = 0.95 * burst;
          slot.impact.scale.setScalar((0.36 + 0.42 * easeOutCubic(hitAge / 0.24)) * weight);

          slot.impactRing.material.color.setRGB(0.55, 2.2, 4.4);
          slot.impactRing.material.opacity = 0.85 * ringFade;
          slot.impactRing.scale.setScalar((0.18 + 0.85 * easeOutCubic(hitAge / 0.32)) * weight);
        } else {
          // Sharp crimson-orange hull hit flare + shock ring
          slot.impact.material.color.setRGB(4.8, 1.25, 0.45);
          slot.impact.material.opacity = 0.95 * burst;
          slot.impact.scale.setScalar((0.34 + 0.46 * easeOutCubic(hitAge / 0.24)) * weight);

          slot.impactRing.material.color.setRGB(3.6, 0.55, 0.25);
          slot.impactRing.material.opacity = 0.80 * ringFade;
          slot.impactRing.scale.setScalar((0.16 + 0.72 * easeOutCubic(hitAge / 0.30)) * weight);
        }
      } else {
        slot.impact.visible = slot.impactRing.visible = false;
      }
    }
  }

  dispose(): void {
    this.group.clear();
    for (const b of Object.values(this.barriers)) b.mesh.geometry.dispose();
    for (const e of Object.values(this.edgeHits)) e.mesh.geometry.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
