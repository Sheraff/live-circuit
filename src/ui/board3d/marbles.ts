// Marbles: a small pool of meshes. No shader counts them (kit.ts createMarbleDecals): what a marble does
// to its surroundings (its shadow, its contact occlusion, the light it throws, its mirror image in the
// metals near it) is two instanced quads each, drawn over the static picture. A marble is never in the
// shadow map nor in the GTAO buffer, so it can roll for as long as it likes without a rebuild.
import * as THREE from "three";
import { cellToWorld, rollQuaternion } from "./boardCoords";
import { createMarbleDecals } from "./kit";
import type { Kit, MarbleDecals } from "./kit";
import { createMarbleMaterial } from "./marble";
import { clamp01, rollRadius, smooth } from "./trackMath";
import type { BoardSize, KitSpec, Orb3D } from "./types";

/** Marbles at once. */
export const MARBLE_POOL = 64;

const BELOW = { gold: new THREE.Color(0.80, 0.45, 0.11), coil: new THREE.Color(0.52, 0.27, 0.15), rail: new THREE.Color(0.26, 0.17, 0.11) };
const GLOW_COOL = new THREE.Color(1.0, 0.40, 0.04), GLOW_HOT = new THREE.Color(1.0, 0.52, 0.10);
// the marble as a light on its surroundings (kit.ts, createMarbleDecals): colour x (base + gain * glow)
const ORB = { light: [1.0, 0.50, 0.11], base: 0.10, gain: 2.6, dish: 0.7 };

export interface MarblePoolOptions {
  readonly spec: KitSpec;
  readonly kit: Kit;
  readonly envCube: THREE.CubeTexture;
  readonly lightDir: THREE.Vector3;
  readonly fillDir: THREE.Vector3;
  readonly lightColor: THREE.Color;
  readonly viewDir: THREE.Vector3;
  readonly glowTexture: THREE.Texture;
}

interface Marble {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly halo: THREE.Sprite;
}

export class MarblePool {
  /** The marbles and their halos. */
  readonly group = new THREE.Group();
  readonly decals: MarbleDecals;
  /** Everything here stays out of the static bake (shadow map, GTAO buffer). */
  readonly excluded: THREE.Object3D[] = [];
  count = 0;
  /** A seated marble's contact shade is analytic: on while the GTAO is (it stands in for it). */
  seatShade = true;
  /** false: the marbles throw no light and no shadow (look-dev). */
  decalsOn = true;
  private readonly marbles: Marble[];
  private readonly geometry: THREE.SphereGeometry;
  private readonly spec: KitSpec;
  private readonly tmp = new THREE.Color();

  constructor({ spec, kit, envCube, lightDir, fillDir, lightColor, viewDir, glowTexture }: MarblePoolOptions) {
    this.spec = spec;
    this.geometry = new THREE.SphereGeometry(spec.marbleR, 32, 16);
    this.marbles = Array.from({ length: MARBLE_POOL }, () => {
      // the marble's satin blooms are the same two softboxes the metals mirror
      const mesh = new THREE.Mesh(this.geometry, createMarbleMaterial({ envCube, lightDir, fillDir, lightColor, viewDir, ortho: true }));
      // no shadow-map caster: its decals carry its shadow, contact occlusion and glow
      mesh.castShadow = false; mesh.receiveShadow = false; mesh.visible = false; mesh.renderOrder = 3;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, color: new THREE.Color(1.0, 0.55, 0.15), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      halo.renderOrder = 5; halo.visible = false;
      this.group.add(mesh, halo);
      this.excluded.push(mesh, halo);
      return { mesh, halo };
    });
    // what a marble does to its surroundings: two instanced quads each, over the static picture
    this.decals = createMarbleDecals({ max: MARBLE_POOL, keyDir: kit.keyDir, look: kit.look, gleam: kit.gleam });
    this.excluded.push(this.decals.shade, this.decals.pool);
  }

  setViewDir(viewDir: THREE.Vector3): void {
    for (const m of this.marbles) (m.mesh.material.uniforms.uViewDir.value as THREE.Vector3).copy(viewDir);
  }

  setOrtho(ortho: boolean): void {
    const v = ortho ? 1 : 0;
    for (const m of this.marbles) m.mesh.material.uniforms.uOrtho.value = v;
  }

  /** Poses the pool: `orbs` beyond the pool's size are not drawn. */
  sync(orbs: readonly Orb3D[], size: BoardSize): void {
    const { spec, decals, tmp } = this, n = Math.min(orbs.length, MARBLE_POOL);
    this.count = n;
    decals.begin();
    for (let i = 0; i < MARBLE_POOL; i++) {
      const m = this.marbles[i], orb = i < n ? orbs[i] : undefined;
      m.mesh.visible = !!orb;
      if (!orb) { m.halo.material.opacity = 0; m.halo.visible = false; continue; }
      const presence = orb.opacity ?? 1, grow = orb.radiusScale ?? 1, glow = orb.glow ?? 0.12, seat = clamp01(orb.seated ?? 0), shown = clamp01(presence);
      let x = orb.x, z = orb.z;
      if (orb.cell) { const c = cellToWorld(size, orb.cell.side, orb.cell.x, orb.cell.y); x += c.x; z += c.z; }
      m.mesh.position.set(x, orb.y, z);
      if (orb.quaternion) m.mesh.quaternion.fromArray(orb.quaternion);
      else if (orb.roll) m.mesh.quaternion.fromArray(rollQuaternion(orb.roll.headingX, orb.roll.headingZ, orb.roll.distance, rollRadius(spec, spec.marbleR * grow)));
      else m.mesh.quaternion.identity();
      const scale = presence * grow;
      m.mesh.scale.setScalar(Math.max(scale, 1e-4));
      const u = m.mesh.material.uniforms;
      u.uGlow.value = glow;
      (u.uGlowColor.value as THREE.Color).copy(GLOW_COOL).lerp(GLOW_HOT, clamp01(orb.hot ?? 0));
      // what the orb is sitting on tints the body: champagne dish -> copper coil -> dark slate
      const below = orb.below ?? 2;
      tmp.copy(BELOW.gold).lerp(BELOW.coil, smooth(below)).lerp(BELOW.rail, smooth(below - 1));
      (u.uBelow.value as THREE.Color).copy(tmp);
      u.uSeated.value = seat * shown;
      u.uContact.value = this.seatShade ? 1 : 0;
      m.halo.position.copy(m.mesh.position);
      m.halo.material.opacity = clamp01(0.30 * (glow - 0.12)) * shown; // the bloom carries most of the glow
      m.halo.visible = m.halo.material.opacity > 0.003;
      m.halo.scale.setScalar((0.30 + 0.30 * glow) * grow);
      // world-space ball for its decals: radius, the light it throws, and how much it grounds itself (a ball
      // seated in a dish is already shaded by the dish's own decals, and the dish's caustic already carries
      // most of its light)
      const dish = seat > 0 && (orb.seatKind ?? "dish") === "dish" ? 1 - ORB.dish * seat : 1;
      const lit = (ORB.base + ORB.gain * glow) * shown * dish;
      if (this.decalsOn && scale > 0.02) {
        decals.add(x, orb.y, z, spec.marbleR * scale, ORB.light[0] * lit, ORB.light[1] * lit, ORB.light[2] * lit, shown * (1 - 0.85 * seat), this.seatShade ? seat * shown : 0);
      }
    }
    decals.end();
  }

  dispose(): void {
    this.geometry.dispose();
    for (const m of this.marbles) { m.mesh.material.dispose(); m.halo.material.dispose(); }
    this.decals.dispose();
  }
}
