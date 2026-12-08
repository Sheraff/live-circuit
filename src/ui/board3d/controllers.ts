// Tile controllers: everything a tile animates, driven by plain numbers (types.ts, TileMechanismState).
// A controller holds no clock: a state describes one instant and always draws the same frame. Each
// placement animates its OWN copies of the materials it touches (TileInstance.material), so two Rail
// Cannons on one board charge and fire on their own; everything else stays shared and instanced.
// Positions are in the tile's own frame, so a turned or mirrored placement needs nothing special.
import * as THREE from "three";
import { b2t, energyData, glassUniforms, kitUniforms, shieldUniforms } from "./kit";
import type { TileInstance } from "./tileLibrary";
import { bendBankAngle, clamp01, easeOutCubic, lerp, rideZ, sampleSegments, smooth, trackAt } from "./trackMath";
import type { TrackPoint, TrackPolyline } from "./trackMath";
import type {
  AegisClampAnchors, AegisClampState, AlternatorGateAnchors, AlternatorGateState, BoosterCoilAnchors, BoosterCoilState,
  CapacitorAnchors, CapacitorState, CombinerAnchors, CombinerState, EchoFrameAnchors, EchoFrameState, HeavyCoreAnchors,
  HeavyCoreState, KitSpec, MomentumBendAnchors, MomentumBendState, MomentumRailAnchors, MomentumRailState,
  PulseCoreAnchors, PulseCoreState, RailCannonAnchors, RailCannonState, ResonatorAnchors, ResonatorState,
  Shuttle2xAnchors, Shuttle2xState, SkimPipeAnchors, SkimPipeState, SplitterAnchors, SplitterState, TileMechanismKind, TileMechanismState, Vec3,
} from "./types";

/** What the controllers share: the kit's dimensions, the camera, shared effect textures. */
export interface ControllerContext {
  readonly spec: KitSpec;
  camera: THREE.Camera;
  /** From the scene towards the camera (kept current by the engine). */
  readonly viewDir: THREE.Vector3;
  /** The key light's direction on the table (world x, z), unit length. */
  readonly keyXZ: THREE.Vector2;
  readonly glowTexture: THREE.Texture;
  readonly streakTexture: THREE.Texture;
  readonly ringTexture: THREE.Texture;
  /** Look-dev overrides of the seated orb's dish decals (studio_rig.json `look.socket`). */
  readonly socket?: Partial<DishLook>;
}

export interface TileController {
  readonly kind: TileMechanismKind;
  /** Ribbons and stars that face the camera: the state is applied again when the camera turns. */
  readonly viewDependent: boolean;
  /** Poses the tile. `undefined`: the tile at rest. */
  apply(state: TileMechanismState | undefined): void;
  /** Level of the warm flash the tile throws on its surroundings right now (the shared flash light). */
  flash: number;
  /** Where that flash is (tile space) and which way it points. */
  readonly muzzle?: THREE.Vector3;
  readonly dir?: THREE.Vector3;
  /** Shuttle 2x: the lamp under its carriage (tile space), its colour and level. */
  readonly lamp?: THREE.Vector3;
  readonly tint?: THREE.Color;
  lampLevel?: number;
}

// (the prototype's timeline constants that shape a curve rather than time it)
const HEAVY = { on: 0.10, cock: -0.018 };
const AEGIS_RISE = 0.34; // seconds the barrier takes to form
const SPLIT = { flash: 0.15, glint: 0.80 };
const BEND = { trail: [0.12, 0.58] as const, streak: 0.22 };
const BOLT = { reach: 2.1, seconds: 0.5 };
const CAPA_TRAIL = [1.0, 1.5] as const;
const ECHO = { flight: 0.92, tail: 0.44 };

interface DishLook { glow: number; glowSigma: number; glowOffset: number; occ: number; occSigma: number; occOffset: number }
const DISH: DishLook = { glow: 0.50, glowSigma: 0.040, glowOffset: 0.045, occ: 0.90, occSigma: 0.080, occOffset: 0.006 };
/** The materials of each type that a seated orb lights and shades. */
const DISH_MATERIALS: Partial<Record<TileMechanismKind, readonly string[]>> = {
  pulse_core: ["Gold", "Champagne"], heavy_core: ["Gold", "Champagne"], resonator: ["Gold", "Champagne"],
  rail_cannon: ["ReceiverRing", "Champagne"], aegis_clamp: ["ReceiverRing", "Champagne"],
};

type Std = THREE.MeshStandardMaterial;
type Rgb = readonly [number, number, number];
const rgb = (c: Rgb): THREE.Color => new THREE.Color().setRGB(c[0], c[1], c[2]);
const at = (p: Vec3): THREE.Vector3 => b2t(p[0], p[1], p[2]);

/** Soft streak for the energy bolts (bright core, long tail). */
export function createStreakTexture(w = 256, h = 64): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!, img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / (w - 1), v = (y / (h - 1)) * 2 - 1;
    const along = Math.pow(u, 1.6) * smooth((1 - u) / 0.10); // tail -> head, rounded nose
    const a = along * Math.exp((-v * v * 9.0) / (0.15 + 0.85 * u));
    const i = (y * w + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(255 * clamp01(a));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft-edged ring for the Echo Frame's launch / catch pulses on the bed. */
export function createRingTexture(n = 128): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!, img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot((x / (n - 1)) * 2 - 1, (y / (n - 1)) * 2 - 1), i = (y * n + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = Math.round(255 * smooth((r - 0.76) / 0.07) * smooth((1.0 - r) / 0.05));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The tools a controller is built with: its placement's own materials, glows and ribbons. */
class Build {
  private readonly keyLocal: THREE.Vector2;

  constructor(readonly inst: TileInstance, readonly ctx: ControllerContext) {
    // the key light's direction in the tile's own frame (the dish decals are drawn in object space)
    inst.root.updateWorldMatrix(true, false);
    const v = new THREE.Vector3(ctx.keyXZ.x, 0, ctx.keyXZ.y).applyMatrix3(new THREE.Matrix3().setFromMatrix4(inst.root.matrixWorld).invert());
    this.keyLocal = new THREE.Vector2(v.x, v.z).normalize();
  }

  /** This placement's own copy of a material of its type. */
  mat(name: string): Std {
    const m = this.inst.material(name);
    if (!m) throw new Error(`board3d: ${this.inst.type} has no material "${name}"`);
    return m as Std;
  }

  part(name: string): THREE.Object3D {
    const o = this.inst.part[name];
    if (!o) throw new Error(`board3d: ${this.inst.type} has no part "${name}"`);
    return o;
  }

  /** An additive glow: light, not a surface (never in the AO buffer or a shadow map; hidden while dark). */
  sprite(color: Rgb, order = 5, parent: THREE.Object3D = this.inst.root): THREE.Sprite {
    const material = new THREE.SpriteMaterial({ map: this.ctx.glowTexture, color: rgb(color), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
    const s = new THREE.Sprite(material);
    s.renderOrder = order; s.userData.noAO = true; s.visible = false;
    parent.add(s);
    this.inst.sprites.push(s); this.inst.excluded.push(s); this.inst.disposables.push(material);
    return s;
  }

  /** A streak: a unit quad with the streak texture, laid along a direction by its controller. */
  bolt<T>(color: Rgb, blending: THREE.Blending, data: T): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> & { userData: { fx: T } } {
    const material = new THREE.MeshBasicMaterial({ map: this.ctx.streakTexture, color: rgb(color), blending, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    this.fx(mesh, data);
    return mesh as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> & { userData: { fx: T } };
  }

  fx<T>(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, data: T): void {
    mesh.userData.fx = data; mesh.userData.noAO = true;
    mesh.visible = false; mesh.castShadow = false; mesh.receiveShadow = false;
    this.inst.root.add(mesh);
    this.inst.excluded.push(mesh); this.inst.disposables.push(mesh.geometry, mesh.material);
  }

  /** Caustic + contact-shade decals of a seated orb, drawn by the dish's own shader (no extra draw call). */
  dish(centre: THREE.Vector3): { glow: THREE.Vector4; occ: THREE.Vector4; D: DishLook } {
    const D = { ...DISH, ...this.ctx.socket }, k = this.keyLocal;
    const glow = new THREE.Vector4(centre.x - k.x * D.glowOffset, centre.z - k.y * D.glowOffset, 1 / (2 * D.glowSigma ** 2), 0);
    const occ = new THREE.Vector4(centre.x + k.x * D.occOffset, centre.z + k.y * D.occOffset, 1 / (2 * D.occSigma ** 2), 0);
    for (const name of DISH_MATERIALS[this.inst.type as TileMechanismKind] ?? []) {
      const m = this.inst.material(name), u = m && kitUniforms(m);
      if (!u) continue;
      u.uKitGlow.value = glow; u.uKitOcc.value = occ; u.uKitGlowColor.value.setRGB(1.0, 0.56, 0.14);
    }
    return { glow, occ, D };
  }
}

const opacity = (s: THREE.Sprite, v: number): void => { s.material.opacity = v; };
const since = (v: number | undefined): number => (v === undefined || !Number.isFinite(v) ? -1 : v);

type Factory<S extends TileMechanismState> = (b: Build) => Omit<TileController, "kind" | "apply" | "flash" | "viewDependent"> & { viewDependent?: boolean; update(state: S | undefined): number | void };

// Pulse Core: coil heat, status LEDs, plunger stroke, dish caustic
const pulseCore: Factory<PulseCoreState> = (b) => {
  const A = b.inst.entry.meta.anchors as PulseCoreAnchors;
  const coil = b.mat("CoreCoilWind"), led = b.mat("LEDAmber");
  coil.emissive = new THREE.Color(1.0, 0.30, 0.05); coil.emissiveIntensity = 0;
  const dish = b.dish(at(A.marbleRest));
  const plunger = b.part("Plunger"), plungerRest = plunger.position.clone();
  const dots = A.leds.map((p) => { const s = b.sprite([1.0, 0.66, 0.28]); s.position.copy(at(p)); s.position.y += 0.004; s.scale.setScalar(0.055); return s; });
  return {
    update(s) {
      const charge = clamp01(s?.charge ?? 0), sinceFire = since(s?.sinceFire), fired = sinceFire >= 0, seat = s?.seat ?? 0, t = s?.time ?? 0;
      const after = fired ? Math.exp(-sinceFire * 3.2) : 0;
      // coil + LEDs: warm pulse that ripples while charging, flashes on fire, then cools
      const ripple = 0.5 + 0.5 * Math.sin(t * 18.0);
      coil.emissiveIntensity = 0.40 * Math.max(after * 1.25, charge * (0.75 + 0.25 * ripple));
      const lv = 0.35 + Math.max(1.4 * after, charge * (0.9 + 0.5 * ripple));
      led.emissiveIntensity = 1.3 + 5.0 * lv;
      dots.forEach((d, i) => opacity(d, 0.05 + 0.25 * clamp01(lv - 0.35 - 0.25 * i)));
      // plunger: slow cock back, snap forward into the marble, relax cleanly back to cock position
      let px = -0.016 * charge;
      if (fired) { const k = sinceFire / 0.07; px = k < 1 ? lerp(-0.016, 0.030, easeOutCubic(k)) : lerp(0.030, -0.016 * charge, smooth((sinceFire - 0.07) / 0.55)); }
      plunger.position.set(plungerRest.x + px, plungerRest.y, plungerRest.z);
      // the caustic pooled on the dish and the contact shadow both fade the moment the marble leaves its seat
      dish.glow.w = (dish.D.glow + 1.5 * charge) * seat;
      dish.occ.w = dish.D.occ * seat;
    },
  };
};

// Heavy Core: three charge bars counting the ticks, coil heat, twin-yoke plunger, dish caustic
const heavyCore: Factory<HeavyCoreState> = (b) => {
  const A = b.inst.entry.meta.anchors as HeavyCoreAnchors;
  const coil = b.mat("CoreCoilWind");
  coil.emissive = new THREE.Color(1.0, 0.30, 0.05); coil.emissiveIntensity = 0;
  const OFF = new THREE.Color(0.028, 0.026, 0.026); // unlit: dark matte charcoal (high contrast against lit amber)
  const bars = [1, 2, 3].map((n, i) => {
    const mat = b.mat(`ChargeBar${n}`);
    const dot = b.sprite([1.0, 0.72, 0.24]);
    dot.position.copy(at(A.chargeBars[i]));
    dot.position.y += 0.012;
    return { mat, base: Math.max(mat.emissiveIntensity, 1.0), litColor: mat.color.clone(), dot };
  });
  const dish = b.dish(at(A.marbleRest));
  const plunger = b.part("Plunger"), plungerRest = plunger.position.clone();
  const halo = b.sprite([1.0, 0.70, 0.24]); // wide soft wash over the charge panel
  halo.position.copy(at(A.chargeBars[1])); halo.position.y += 0.022;
  return {
    update(s) {
      const charge = clamp01(s?.charge ?? 0), sinceFire = since(s?.sinceFire), fired = sinceFire >= 0, seat = s?.seat ?? 0, t = s?.time ?? 0;
      const after = fired ? Math.exp(-sinceFire * 3.2) : 0;
      const ripple = 0.5 + 0.5 * Math.sin(t * 18.0);
      coil.emissiveIntensity = 0.40 * Math.max(after * 1.25, charge * (0.75 + 0.25 * ripple));
      // bar i: direct continuous levels when provided (live game), else prototype `barSince` curve
      let lit = 0, litCount = 0;
      const levels = bars.map((_, i) => {
        if (s?.bars) {
          const lv = Math.max(0, s.bars[i]);
          if (lv > 0.5) litCount++;
          lit += Math.min(lv, 1.5);
          return lv;
        }
        const on = since(s?.barSince[i]);
        const held = on >= 0 && (!fired || on < sinceFire) ? smooth(on / HEAVY.on) * (1 + 0.45 * Math.exp(-Math.max(on - HEAVY.on, 0) * 9.0)) : 0;
        const lv = Math.max(fired ? 1.8 * Math.exp(-sinceFire * 4.2) : 0, held);
        if (lv > 0.5) litCount++;
        lit += Math.min(lv, 1.5);
        return lv;
      });
      const readyBoost = litCount === 3 ? 1.35 : 1.0; // all 3 pips on = fires next tick (extra crisp pop)
      bars.forEach((bar, i) => {
        const lv = levels[i], k = clamp01(lv);
        bar.mat.color.copy(OFF).lerp(bar.litColor, k);
        bar.mat.emissiveIntensity = bar.base * 3.0 * lv * readyBoost; // unlit: 0 (charcoal); lit: well over bloom threshold
        opacity(bar.dot, 0.32 * Math.min(lv, 1.2) * readyBoost);
        bar.dot.scale.setScalar(0.085 + 0.025 * Math.min(lv, 1.2));
      });
      opacity(halo, 0.055 * lit * readyBoost); halo.scale.setScalar(0.22 + 0.03 * lit);
      // the plunger (the Pulse Core's, between the two static arms): slow cock back, snap forward into the marble, relax cleanly
      let px = HEAVY.cock * charge;
      if (fired) { const k = sinceFire / 0.07; px = k < 1 ? lerp(HEAVY.cock, A.plungerStroke, easeOutCubic(k)) : lerp(A.plungerStroke, HEAVY.cock * charge, smooth((sinceFire - 0.07) / 0.6)); }
      plunger.position.set(plungerRest.x + px, plungerRest.y, plungerRest.z);
      dish.glow.w = (dish.D.glow + 1.5 * charge) * seat;
      dish.occ.w = dish.D.occ * seat;
    },
  };
};

// Booster Coil: each arch owns its LED strip + winding material, so they pulse one after the other
// and crackle with HDR cyan-teal lightning arcs as orbs pass through or receive the +2 induction surge
const boosterCoil: Factory<BoosterCoilState> = (b) => {
  const A = b.inst.entry.meta.anchors as BoosterCoilAnchors;
  const orbY = b.ctx.spec.marbleRideZ;
  const arches = [1, 2].map((n, j) => {
    const led = b.mat(`Arch${n}Glow`), wind = b.mat(`Arch${n}Wind`), base = led.emissiveIntensity, p = A.arches[j];
    wind.emissive = new THREE.Color(1.0, 0.34, 0.07); wind.emissiveIntensity = 0;
    const halo = b.sprite([0.45, 1.0, 0.88]);
    halo.position.copy(b2t(p[0], p[1], p[2] + 0.5 * (A.archInnerR + A.archOuterR)));
    return { led, wind, base, halo, anchor: p };
  });
  const core = b.sprite([0.75, 1.8, 1.65], 6);
  core.position.set(0, orbY + 0.02, 0);

  // Twin-layer (electric teal aura + white-hot HDR core) crossed-quad lightning ribbon meshes
  const SEGS = 7, PTS = SEGS + 1, LAYERS = 2, PLANES = 2;
  const STRIP_VERTS = PTS * 2;
  const ARC_STRIPS = LAYERS * PLANES;
  const LAYER_RGB: readonly [Rgb, Rgb] = [
    [0.26, 0.34, 0.34], // outer teal aura (multiplied by HDR material color)
    [1.25, 1.12, 1.10], // white-hot HDR core (multiplied by HDR material color)
  ];
  const hash = (n: number): number => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  };
  const createArcGroup = (arcCount: number) => {
    const totalVerts = arcCount * ARC_STRIPS * STRIP_VERTS;
    const pos = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    const idx: number[] = [];
    let vBase = 0;
    for (let a = 0; a < arcCount; a++) {
      for (let l = 0; l < LAYERS; l++) {
        const [cr, cg, cb] = LAYER_RGB[l];
        for (let pl = 0; pl < PLANES; pl++) {
          for (let i = 0; i < PTS; i++) {
            const vi = vBase + i * 2;
            colors[vi * 3] = cr; colors[vi * 3 + 1] = cg; colors[vi * 3 + 2] = cb;
            colors[(vi + 1) * 3] = cr; colors[(vi + 1) * 3 + 1] = cg; colors[(vi + 1) * 3 + 2] = cb;
            if (i < SEGS) idx.push(vi, vi + 1, vi + 2, vi + 1, vi + 3, vi + 2);
          }
          vBase += STRIP_VERTS;
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(pos, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", posAttr);
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.30, 2.9, 2.6),
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    b.fx(mesh, null);
    return { mesh, mat, posAttr };
  };

  const archArcs = [createArcGroup(2), createArcGroup(2)];
  const bridgeArcs = createArcGroup(2);

  // Reusable scratch vectors (zero per-frame allocations)
  const pts = Array.from({ length: PTS }, () => new THREE.Vector3());
  const startV = new THREE.Vector3(), endV = new THREE.Vector3();
  const chord = new THREE.Vector3(), uAxis = new THREE.Vector3(), vAxis = new THREE.Vector3();
  const tang = new THREE.Vector3(), pu = new THREE.Vector3(), pv = new THREE.Vector3();

  const writeArc = (
    posAttr: THREE.BufferAttribute,
    arcIndex: number,
    start: THREE.Vector3,
    end: THREE.Vector3,
    p: number,
    seed: number,
    bowUp: number,
  ): void => {
    chord.subVectors(end, start);
    const len = chord.length();
    if (len < 1e-5) {
      const startVert = arcIndex * ARC_STRIPS * STRIP_VERTS;
      for (let v = 0; v < ARC_STRIPS * STRIP_VERTS; v++) posAttr.setXYZ(startVert + v, start.x, start.y, start.z);
      return;
    }
    chord.multiplyScalar(1 / len);
    if (Math.abs(chord.y) < 0.9) uAxis.set(0, 1, 0).cross(chord).normalize();
    else uAxis.set(1, 0, 0).cross(chord).normalize();
    vAxis.crossVectors(chord, uAxis).normalize();

    pts[0].copy(start);
    pts[SEGS].copy(end);
    for (let i = 1; i < SEGS; i++) {
      const u = i / SEGS;
      const env = Math.sin(Math.PI * u);
      const jit = (0.024 + 0.014 * p) * env;
      pts[i].lerpVectors(start, end, u)
        .addScaledVector(uAxis, hash(seed + i * 17.3) * jit)
        .addScaledVector(vAxis, hash(seed + i * 31.7 + 7.1) * jit);
      if (bowUp !== 0) pts[i].y += bowUp * env;
    }

    for (let l = 0; l < LAYERS; l++) {
      const baseHW = l === 0 ? 0.010 + 0.007 * p : 0.0046 + 0.0038 * p;
      const strip0 = (arcIndex * ARC_STRIPS + l * PLANES) * STRIP_VERTS;
      const strip1 = strip0 + STRIP_VERTS;
      for (let i = 0; i < PTS; i++) {
        const pt = pts[i];
        tang.subVectors(pts[Math.min(i + 1, SEGS)], pts[Math.max(i - 1, 0)]).normalize();
        pu.copy(uAxis).addScaledVector(tang, -uAxis.dot(tang));
        if (pu.lengthSq() < 1e-6) pu.copy(vAxis).addScaledVector(tang, -vAxis.dot(tang));
        pu.normalize();
        pv.crossVectors(tang, pu).normalize();
        const hw = baseHW * (0.40 + 0.60 * Math.sin(Math.PI * (i / SEGS)));
        const vi0 = strip0 + i * 2;
        posAttr.setXYZ(vi0, pt.x - pu.x * hw, pt.y - pu.y * hw, pt.z - pu.z * hw);
        posAttr.setXYZ(vi0 + 1, pt.x + pu.x * hw, pt.y + pu.y * hw, pt.z + pu.z * hw);
        const vi1 = strip1 + i * 2;
        posAttr.setXYZ(vi1, pt.x - pv.x * hw, pt.y - pv.y * hw, pt.z - pv.z * hw);
        posAttr.setXYZ(vi1 + 1, pt.x + pv.x * hw, pt.y + pv.y * hw, pt.z + pv.z * hw);
      }
    }
  };

  return {
    update(s) {
      const p0 = clamp01(s?.pulse[0] ?? 0);
      const p1 = clamp01(s?.pulse[1] ?? 0);
      const pulses = [p0, p1] as const;
      const peak = Math.max(p0, p1);
      const both = Math.min(p0, p1);
      const step = Math.floor((s?.time ?? 0) * 26);
      const anchorStep = Math.floor(step / 2);

      arches.forEach((a, j) => {
        const p = pulses[j];
        a.led.emissiveIntensity = a.base * (1.35 + 6.8 * p); // blasts strongly into HDR bloom during boost, calm at 1.35 idle
        a.wind.emissiveIntensity = 0.55 * p; // copper windings warm during surge
        opacity(a.halo, 0.52 * p); a.halo.scale.setScalar(0.46 + 0.36 * p);

        const grp = archArcs[j];
        if (p > 0.04) {
          const [ax, ay, az] = a.anchor;
          const pOther = pulses[1 - j];
          const solo = clamp01(1 - pOther / Math.max(p, 1e-4));
          const targetX = ax * 0.35 * solo;
          const innerFaceX = ax - Math.sign(ax) * 0.024;
          for (let k = 0; k < 2; k++) {
            const sideSign = k === 0 ? 1 : -1;
            const ang = Math.PI * 0.5 + sideSign * (0.34 + 0.34 * (0.5 + 0.5 * hash(anchorStep * 13.7 + j * 41.3 + k * 79.1)));
            const sx = innerFaceX + 0.014 * hash(anchorStep * 9.7 + j * 37.1 + k * 59.3);
            startV.set(sx, az + A.archInnerR * Math.sin(ang), -(ay + A.archInnerR * Math.cos(ang)));
            endV.set(
              targetX + 0.022 * hash(anchorStep * 19.1 + j * 53.7 + k * 97.3),
              orbY + 0.026 + 0.016 * hash(anchorStep * 23.3 + j * 61.1 + k * 103.9),
              -sideSign * 0.022 + 0.015 * hash(anchorStep * 29.7 + j * 67.3 + k * 113.1),
            );
            writeArc(grp.posAttr, k, startV, endV, p, step * 53.1 + j * 197.3 + k * 389.7, 0);
          }
          grp.posAttr.needsUpdate = true;
          grp.mat.opacity = smooth((p - 0.04) / 0.24) * (0.45 + 0.55 * p);
          grp.mesh.visible = true;
        } else {
          grp.mesh.visible = false;
        }
      });

      opacity(core, 0.58 * peak * peak);
      core.scale.setScalar(0.24 + 0.28 * peak);

      const pBridge = Math.max(smooth((both - 0.15) / 0.25) * both, smooth((peak - 0.35) / 0.35) * peak * 0.85);
      if (pBridge > 0.04) {
        const x0 = A.arches[0][0] + 0.045;
        const x1 = A.arches[1][0] - 0.045;
        const az = 0.5 * (A.arches[0][2] + A.arches[1][2]);
        const rBridge = A.archInnerR * 0.95;
        for (let k = 0; k < 2; k++) {
          const sideSign = k === 0 ? 1 : -1;
          const ang0 = Math.PI * 0.5 + sideSign * (0.20 + 0.34 * (0.5 + 0.5 * hash(anchorStep * 11.3 + k * 67.7)));
          const ang1 = Math.PI * 0.5 + sideSign * (0.20 + 0.34 * (0.5 + 0.5 * hash(anchorStep * 17.9 + k * 83.1 + 5.2)));
          startV.set(x0, az + rBridge * Math.sin(ang0), -(rBridge * Math.cos(ang0)));
          endV.set(x1, az + rBridge * Math.sin(ang1), -(rBridge * Math.cos(ang1)));
          writeArc(bridgeArcs.posAttr, k, startV, endV, pBridge, step * 71.3 + k * 431.9 + 11.4, 0.012);
        }
        bridgeArcs.posAttr.needsUpdate = true;
        bridgeArcs.mat.opacity = smooth((pBridge - 0.04) / 0.24) * (0.45 + 0.55 * pBridge);
        bridgeArcs.mesh.visible = true;
      } else {
        bridgeArcs.mesh.visible = false;
      }
    },
  };
};

// Rail Cannon: capacitor jewel, barrel recoil, energy slot, muzzle flash + bolt
const railCannon: Factory<RailCannonState> = (b) => {
  const A = b.inst.entry.meta.anchors as RailCannonAnchors;
  const jewel = b.mat("CapacitorLED"), slot = b.mat("BarrelGlow"), jewel0 = jewel.emissiveIntensity, slot0 = slot.emissiveIntensity;
  const dish = b.dish(b2t(A.cup[0], A.cup[1], A.cupFloorZ)); // tile space: the receiver is a static part
  const barrel = b.part("Barrel"), glowPart = b.part("BarrelGlow"), barrelX = barrel.position.x, glowX = glowPart.position.x;
  const muzzle = at(A.muzzle), dir = at(A.muzzleDir).normalize();
  const jewelHalo = b.sprite([1.0, 0.80, 0.42]); jewelHalo.position.copy(at(A.jewel)); jewelHalo.position.y += 0.012;
  const flash = b.sprite([3.2, 2.4, 1.2], 6); // radiance above white: a light source for the bloom
  flash.position.copy(muzzle).addScaledVector(dir, 0.03);
  // amber sheath + hot (HDR) core. The sheath is laid OVER the picture, not added to it: light added to the
  // pale floor between two boards is white on cream and cannot be seen, an amber tracer can
  const bolts = [b.bolt([1.0, 0.50, 0.10], THREE.NormalBlending, 0.9), b.bolt([3.4, 2.9, 1.9], THREE.AdditiveBlending, 1.0)];
  bolts.forEach((m, i) => { m.renderOrder = 6 + i; });
  const head = new THREE.Vector3(), mid = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), V = new THREE.Vector3(), basis = new THREE.Matrix4(), inv = new THREE.Matrix3();
  return {
    muzzle, dir, viewDependent: true,
    update(s) {
      const f = since(s?.sinceShot), charge = clamp01(s?.charge ?? 0), seat = s?.seat ?? 0;
      const after = f >= 0 ? Math.exp(-f * 3.4) : 0, snap = f >= 0 ? Math.exp(-f * 9.0) : 0;
      jewel.emissiveIntensity = jewel0 * (1 + 1.5 * charge + 2.4 * after);
      opacity(jewelHalo, 0.05 + 0.22 * charge + 0.3 * after); jewelHalo.scale.setScalar(0.11 + 0.07 * charge + 0.10 * snap);
      slot.emissiveIntensity = slot0 * (1.5 + 1.6 * charge + 4.0 * snap + 1.4 * after);
      // crisp mechanical kick: back in 50 ms, home in half a second
      let rx = 0;
      if (f >= 0) { const k = f / 0.05; rx = k < 1 ? -0.022 * easeOutCubic(k) : -0.022 * (1 - smooth((f - 0.05) / 0.5)); }
      barrel.position.x = barrelX + rx; glowPart.position.x = glowX + rx;
      // muzzle flash + bolt
      const fl = f >= 0 ? Math.exp(-f * 16.0) : 0;
      opacity(flash, 0.95 * fl); flash.scale.setScalar(0.16 + 0.42 * (1 - Math.exp(-Math.max(f, 0) * 30.0)));
      const range = s?.boltReach ?? BOLT.reach, u = f / Math.max(s?.boltSeconds ?? BOLT.seconds, 1e-3), on = f >= 0 && u < 1 && range > 0;
      if (on) {
        const len = 0.45 + 0.55 * u, reach = 0.06 + range * (0.65 * u + 0.35 * easeOutCubic(u));
        head.copy(muzzle).addScaledVector(dir, reach + rx); mid.copy(head).addScaledVector(dir, -0.5 * Math.min(len, reach));
        // a ribbon along the shot that turns about its own axis to face the camera
        inv.setFromMatrix4(b.inst.root.matrixWorld).invert();
        V.copy(b.ctx.viewDir).applyMatrix3(inv).normalize();
        X.copy(dir); Z.copy(V).addScaledVector(X, -V.dot(X)).normalize(); Y.crossVectors(Z, X);
        basis.makeBasis(X, Y, Z);
        bolts.forEach((m, i) => {
          m.visible = true; m.position.copy(mid); m.quaternion.setFromRotationMatrix(basis);
          m.scale.set(Math.min(len, reach), (i ? 0.055 : 0.17) * (1 - 0.3 * u), 1);
          m.material.opacity = m.userData.fx * (1 - smooth((u - 0.6) / 0.4));
        });
      } else for (const m of bolts) m.visible = false;
      dish.glow.w = dish.D.glow * (1 + 2.0 * charge) * seat;
      dish.occ.w = dish.D.occ * seat;
      return fl;
    },
  };
};

// Aegis Clamp: two arms with hinged hammer heads, the LED bar, the plasma barrier
const aegisClamp: Factory<AegisClampState> = (b) => {
  const A = b.inst.entry.meta.anchors as AegisClampAnchors, marbleR = b.ctx.spec.marbleR;
  const led = b.mat("ShieldLED"), led0 = led.emissiveIntensity, glass = shieldUniforms(b.mat("ShieldGlass"));
  glass.uShieldDim.value.set(A.pane.halfWidth, A.pane.height, A.pane.chamfer);
  const dish = b.dish(b2t(A.cup[0], A.cup[1], A.cupFloorZ)); // tile space: the receiver is a static part
  // each clamp: an arm that turns about its stud (the part's origin, vertical axis) + a head hinged on the arm
  // (horizontal axis along the track; the hinge rides on the arm). Modelled closed.
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), qa = new THREE.Quaternion(), qh = new THREE.Quaternion();
  const jaws = A.clamps.map((c) => {
    const arm = b.part(c.name), head = b.part(c.head);
    return {
      arm, head, open: THREE.MathUtils.degToRad(c.openDeg), lift: THREE.MathUtils.degToRad(c.liftDeg),
      rel: head.position.clone().sub(arm.position), lever: Math.hypot(c.pivot[0] - A.cup[0], Math.abs(c.pivot[1]) - A.padFaceY),
    };
  });
  const pane = b.part("ShieldPane");
  const halo = b.sprite([0.30, 0.92, 1.0]); // wide, faint: the bloom does the near glow
  halo.position.copy(b2t(A.pane.origin[0], A.pane.origin[1], A.pane.origin[2] + 0.5 * A.pane.height));
  return {
    update(s) {
      const g = clamp01(s?.grip ?? 0), size = s?.orbScale ?? 1, seat = s?.seat ?? 0, t = s?.time ?? 0;
      // opening (u: 0 closed .. 1 open): the arm swings out first, the head lifts over the rim as it goes;
      // closing is the same in reverse. A boosted marble is 15 % bigger: the arms stop that much earlier
      const u = 1 - g, swing = smooth(u / 0.7), lift = smooth((u - 0.3) / 0.7);
      for (const j of jaws) {
        const th = j.open * swing + Math.sign(j.open) * g * Math.asin(Math.min(1, (Math.max(0, size - 1) * marbleR) / j.lever));
        j.arm.rotation.y = th;
        qa.setFromAxisAngle(Y, th); qh.setFromAxisAngle(X, j.lift * lift);
        j.head.position.copy(j.rel).applyQuaternion(qa).add(j.arm.position);
        j.head.quaternion.copy(qa).multiply(qh);
      }
      const rise = clamp01(s?.shield ?? 0), raised = since(s?.sinceRaise);
      let level = 0;
      if (rise > 0) {
        const flare = raised > 0 ? Math.exp(-Math.max(raised - AEGIS_RISE, 0) * 4.0) * smooth(raised / 0.2) : 0; // it snaps up bright, then settles
        const spent = s?.sinceSpent === undefined ? 0 : Math.exp(-((s.sinceSpent / 0.16) ** 2)); // the marble goes into the shield
        level = rise * (1 + 0.55 * flare + 0.9 * spent + 0.04 * Math.sin(t * 7.0));
      }
      pane.visible = rise > 0.004; // off: there is no barrier at all
      glass.uShieldFizz.value = rise; // it does not retract: it fizzles in, and out
      glass.uShield.value.w = level; glass.uShieldT.value = t % 1000;
      led.emissiveIntensity = led0 * (0.55 + 2.3 * level); // idles under white, crosses the bloom threshold with the shield
      opacity(halo, 0.10 * level); halo.scale.set(0.62, 0.30 + 0.08 * level, 1);
      dish.glow.w = dish.D.glow * (1 + 0.8 * g) * seat;
      dish.occ.w = dish.D.occ * seat;
    },
  };
};

// Momentum Bend & Momentum Rail: coil bands/pod pairs, each with its own LED material, that flare one after
// the other as the marble sweeps past; a boost trail along the track behind the marble; a streak out of the exit
const momentumAccelerator = <S extends MomentumBendState | MomentumRailState>(b: Build) => {
  const meta = b.inst.entry.meta, A = meta.anchors as MomentumBendAnchors | MomentumRailAnchors, spec = b.ctx.spec;
  const coils = A.coils.map((c, j) => {
    const led = b.mat(`CoilGlow${j + 1}`), base = led.emissiveIntensity;
    // (a Momentum Rail lights a pair of pods at once: `ats`, one halo over each slit)
    const halos = ("ats" in c ? c.ats : [c.at]).map((p) => {
      const halo = b.sprite([1.0, 0.60, 0.20]);
      halo.position.copy(at(p)); halo.position.y += 0.012;
      return halo;
    });
    return { led, base, halos };
  });
  // the trail: two ribbons (warm halo + hot HDR core) laid along the track behind the marble, turned to the camera
  const N = 14;
  const ribbon = (color: Rgb, level: number, width: number) => {
    const geo = new THREE.BufferGeometry(), pos = new Float32Array((N + 1) * 6), uv = new Float32Array((N + 1) * 4), idx: number[] = [];
    for (let i = 0; i <= N; i++) { uv.set([1 - i / N, 0, 1 - i / N, 1], i * 4); if (i < N) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: b.ctx.streakTexture, color: rgb(color), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide }));
    m.frustumCulled = false;
    b.fx(m, { level, width });
    return m as typeof m & { userData: { fx: { level: number; width: number } } };
  };
  const ribbons = [ribbon([1.9, 0.92, 0.22], 1.0, 0.150), ribbon([7.0, 4.8, 1.8], 1.0, 0.044)];
  // the streak: a warm halo, a hot core and two thinner lines beside it. [width, offset across, length, lag]
  type Shape = { level: number; shape: readonly [number, number, number, number] };
  const bolts = [
    b.bolt<Shape>([1.8, 0.90, 0.22], THREE.AdditiveBlending, { level: 1.0, shape: [0.210, 0, 1, 0] }), b.bolt<Shape>([7.0, 5.0, 2.0], THREE.AdditiveBlending, { level: 1.0, shape: [0.052, 0, 1, 0] }),
    b.bolt<Shape>([4.4, 2.9, 1.0], THREE.AdditiveBlending, { level: 0.95, shape: [0.024, 0.040, 0.74, 0.05] }), b.bolt<Shape>([4.4, 2.9, 1.0], THREE.AdditiveBlending, { level: 0.95, shape: [0.024, -0.036, 0.62, 0.09] }),
  ];
  [...ribbons, ...bolts].forEach((m, i) => { m.renderOrder = 6 + (i & 1); });
  const flash = b.sprite([3.0, 2.1, 0.9], 6); // let go: a glint on the rails at the exit
  // the track in the tile's own frame, either way round; the bend/run span along each
  const tracks: (TrackPolyline | null)[] = [null, null];
  const trackOf = (reverse: boolean): TrackPolyline => (tracks[+reverse] ??= sampleSegments(meta.path, reverse));
  const inv3 = new THREE.Matrix3(), V = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), side = new THREE.Vector3();
  const pts = Array.from({ length: N + 1 }, () => new THREE.Vector3()), q: TrackPoint = { x: 0, y: 0, tx: 0, ty: 0, s: 0 };
  const head = new THREE.Vector3(), basis = new THREE.Matrix4();
  const spanStart = "bendStart" in A ? A.bendStart : A.runStart;
  const spanEnd = "bendEnd" in A ? A.bendEnd : A.runEnd;
  // Momentum Bend's track is banked through the bend and dead flat at both ends (Momentum Rail has no bank).
  const bank = (track: TrackPolyline, reverse: boolean, p: TrackPoint, z: number, out: THREE.Vector3): void => {
    if (!("bank" in A)) return;
    const s0 = reverse ? track.length - spanEnd : spanStart, s1 = reverse ? track.length - spanStart : spanEnd;
    const th = bendBankAngle(p.s, s0, s1, A.bank.deg, A.bank.ramp);
    if (!th) return;
    const [up, zp] = A.bank.pivot, du = -up, dz = z - zp, u = up + du * Math.cos(th) - dz * Math.sin(th), across = reverse ? -u : u;
    out.set(p.x - p.ty * across, zp + du * Math.sin(th) + dz * Math.cos(th), -(p.y + p.tx * across));
  };
  return {
    viewDependent: true,
    update(s: S | undefined) {
      coils.forEach((c, j) => {
        const p = s?.pulse[j] ?? 0;
        c.led.emissiveIntensity = c.base * (0.50 + 3.6 * p); // idles as a dull amber slit, flares far over the bloom threshold
        for (const halo of c.halos) { opacity(halo, 0.26 * p); halo.scale.setScalar(0.20 + 0.16 * p); }
      });
      const reverse = !!s?.reverse, track = trackOf(reverse), lead = s?.lead ?? null, exited = since(s?.sinceExit);
      inv3.setFromMatrix4(b.inst.root.matrixWorld).invert();
      V.copy(b.ctx.viewDir).applyMatrix3(inv3).normalize();
      const level = lead ? smooth((lead.rush - BEND.trail[0]) / (BEND.trail[1] - BEND.trail[0])) * clamp01(lead.opacity ?? 1) : 0;
      if (lead && level > 0.004) {
        const headS = Math.max(0.04, lead.s - 0.02);
        const len = Math.min(0.18 + 0.40 * level, headS - 0.02), z = rideZ(spec, spec.marbleR * (lead.radiusScale ?? 1)); // stay cleanly behind the marble on this tile
        for (let i = 0; i <= N; i++) { trackAt(track, headS - (len * i) / N, q); pts[i].set(q.x, z, -q.y); bank(track, reverse, q, z, pts[i]); }
        for (const rb of ribbons) {
          const pos = rb.geometry.attributes.position as THREE.BufferAttribute, hw = 0.5 * rb.userData.fx.width * (0.75 + 0.25 * level);
          for (let i = 0; i <= N; i++) {
            X.subVectors(pts[Math.max(i - 1, 0)], pts[Math.min(i + 1, N)]);
            side.crossVectors(X, V).normalize().multiplyScalar(hw);
            pos.setXYZ(2 * i, pts[i].x - side.x, pts[i].y - side.y, pts[i].z - side.z);
            pos.setXYZ(2 * i + 1, pts[i].x + side.x, pts[i].y + side.y, pts[i].z + side.z);
          }
          pos.needsUpdate = true; rb.visible = true; rb.material.opacity = rb.userData.fx.level * level;
        }
      } else for (const rb of ribbons) rb.visible = false;
      // Exit burst: crisp glint & short speed streaks contained inside the exit mouth (never overshooting past a stopped orb in the next tile)
      const u = exited / BEND.streak, on = exited >= 0 && u < 1;
      trackAt(track, track.length, q);
      X.set(q.tx, 0, -q.ty);
      head.set(q.x, rideZ(spec, spec.marbleR), -q.y);
      flash.position.copy(head);
      opacity(flash, exited >= 0 ? 0.80 * Math.exp(-exited / 0.09) : 0); flash.scale.setScalar(0.18 + 0.24 * clamp01(u));
      if (on) {
        Z.copy(V).addScaledVector(X, -V.dot(X)).normalize(); Y.crossVectors(Z, X);
        basis.makeBasis(X, Y, Z);
        for (const m of bolts) {
          const [w, off, part, lag] = m.userData.fx.shape, v = clamp01((u - lag) / (1 - lag));
          const reach = 0.04 + 0.24 * part * easeOutCubic(v), len = Math.min((0.18 + 0.16 * v) * part, reach + 0.12);
          m.visible = u >= lag;
          m.position.copy(head).addScaledVector(X, reach - 0.5 * len).addScaledVector(Y, off); m.quaternion.setFromRotationMatrix(basis);
          m.scale.set(len, w * (1 - 0.35 * v), 1);
          m.material.opacity = m.userData.fx.level * (1 - smooth((v - 0.22) / 0.78));
        }
      } else for (const m of bolts) m.visible = false;
    },
  };
};

const momentumBend: Factory<MomentumBendState> = momentumAccelerator;
const momentumRail: Factory<MomentumRailState> = momentumAccelerator;

// Echo Frame: three sets of cyan tell-tales (catchers, launchers, the two strips across the socket),
// an expanding launch ring and contracting catch ring on the bed, muzzle/ring halos, and the parabolic
// flight arc (whole-arc guide ribbon + covering saturated blue tail + bright cyan HDR additive core).
const echoFrame: Factory<EchoFrameState> = (b) => {
  const A = b.inst.entry.meta.anchors as EchoFrameAnchors, F = A.flight;
  const HDR: Rgb = [0.55, 3.2, 5.2];
  const lamp = (name: string) => { const m = b.mat(name); return { m, base: m.emissiveIntensity }; };
  const leds = { catch: lamp("CatchGlow"), launch: lamp("LaunchGlow"), tie: lamp("TieGlow") };
  const mkRing = (pos: Vec3, r: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial({
        map: b.ctx.ringTexture,
        color: rgb(HDR),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        side: THREE.DoubleSide,
      }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.copy(b2t(pos[0], pos[1], pos[2] + 0.004));
    m.renderOrder = 5;
    b.fx(m, { r });
    return m as typeof m & { userData: { fx: { r: number } } };
  };
  const rings = {
    launch: mkRing(A.caps.exit.ring, A.caps.exit.ringR),
    catch: mkRing(A.caps.entry.ring, A.caps.entry.ringR),
  };
  const halo = (pos: Vec3, dz = 0.02) => {
    const h = b.sprite([0.20, 0.80, 1.0]);
    h.position.copy(b2t(pos[0], pos[1], pos[2] + dz));
    return h;
  };
  const halos = {
    launch: halo(A.caps.exit.ring),
    catch: halo(A.caps.entry.ring),
    muzzles: A.caps.exit.muzzles.map((p) => halo(p, 0.0)),
  };
  // Over a pale board added light is all but lost: the guide line and tail COVER in saturated blue, preserving
  // target alpha so the GTAO alpha mask stays spotless; only the bright cyan core is additive.
  const keepAlpha = {
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  } as const;
  const N = 30;
  const start = b2t(F.start[0], F.start[1], b.ctx.spec.marbleRideZ);
  const end = b2t(F.end[0], F.end[1], b.ctx.spec.marbleRideZ);
  const mkRibbon = (color: Rgb, width: number, whole: boolean, additive = false) => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array((N + 1) * 6), uv = new Float32Array((N + 1) * 4), idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      uv.set([whole ? 0.86 : 1 - i / N, 0, whole ? 0.86 : 1 - i / N, 1], i * 4);
      if (i < N) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        map: b.ctx.streakTexture,
        color: rgb(color),
        ...(additive ? { blending: THREE.AdditiveBlending } : keepAlpha),
        transparent: true,
        depthWrite: false,
        opacity: 0,
        side: THREE.DoubleSide,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = additive ? 7 : 6;
    b.fx(m, { width, whole });
    return m as typeof m & { userData: { fx: { width: number; whole: boolean } } };
  };
  const ribbons = [
    mkRibbon([0.02, 0.36, 1.0], 0.034, true, false),
    mkRibbon([0.0, 0.40, 1.0], 0.230, false, false),
    mkRibbon([0.30, 1.9, 3.1], 0.060, false, true),
  ];
  const inv3 = new THREE.Matrix3(), V = new THREE.Vector3(), X = new THREE.Vector3(), side = new THREE.Vector3();
  const pts = Array.from({ length: N + 1 }, () => new THREE.Vector3());
  const arc = (t: number, out: THREE.Vector3): THREE.Vector3 => out.lerpVectors(start, end, t).setY(start.y + 4 * F.apex * t * (1 - t));
  return {
    viewDependent: true,
    update(s) {
      const charge = clamp01(s?.charge ?? 0);
      const launch = Math.max(0, s?.launch ?? 0);
      const land = Math.max(0, s?.land ?? 0);
      const u = s?.u ?? -1;
      const sinceLaunch = s?.since ?? -1;
      const landed = s?.landed ?? -1;
      const near = clamp01(s?.near ?? 0);
      const pass0 = clamp01(s?.pass[0] ?? 0);
      const pass1 = clamp01(s?.pass[1] ?? 0);
      const tie = Math.max(0, s?.tie ?? 0);
      const merge = Math.max(0, s?.merge ?? 0);

      const lv = {
        catch: Math.max(land, 0.55 * near, pass0) + 0.9 * merge,
        launch: Math.max(launch, 0.75 * charge, pass1),
        tie,
      };
      leds.catch.m.emissiveIntensity = leds.catch.base * (0.42 + 4.6 * Math.min(lv.catch, 1.6));
      leds.launch.m.emissiveIntensity = leds.launch.base * (0.42 + 4.6 * Math.min(lv.launch, 1.6));
      leds.tie.m.emissiveIntensity = leds.tie.base * (0.42 + 4.6 * Math.min(lv.tie, 1.6));

      // Bed rings: one expands with launch, one contracts into catch
      const open = sinceLaunch >= 0 ? clamp01(sinceLaunch / 0.34) : -1;
      const close = u >= 0 && landed < 0.10 ? clamp01((ECHO.flight * (1 - Math.min(u, 1)) - Math.max(landed, 0)) / 0.30) : -1;
      const setRing = (m: typeof rings.launch, r: number, a: number): void => {
        m.visible = a > 0.01;
        m.material.opacity = a;
        m.scale.setScalar(Math.max(r, 1e-3));
      };
      setRing(
        rings.launch,
        open >= 0 && open < 1 ? lerp(rings.launch.userData.fx.r, 0.30, easeOutCubic(open)) : 0,
        open >= 0 && open < 1 ? 0.9 * (1 - open) ** 1.4 : 0,
      );
      setRing(
        rings.catch,
        close >= 0 && close < 1 ? lerp(rings.catch.userData.fx.r, 0.30, close) : 0,
        close >= 0 && close < 1 ? 0.9 * (1 - close) ** 1.2 : 0,
      );

      opacity(halos.launch, Math.min(0.55 * launch + 0.22 * charge + 0.3 * pass1, 0.7));
      halos.launch.scale.setScalar(0.22 + 0.30 * launch);
      opacity(halos.catch, Math.min(0.55 * land + 0.16 * near + 0.3 * pass0 + 0.3 * merge, 0.8));
      halos.catch.scale.setScalar(0.22 + 0.30 * land + 0.2 * merge);
      for (const h of halos.muzzles) {
        opacity(h, Math.min(0.5 * launch + 0.30 * charge, 0.6));
        h.scale.setScalar(0.14 + 0.16 * launch);
      }

      // Parabolic arc ribbons
      const flying = u >= 0 && u < 1 + ECHO.tail;
      const head = Math.min(u, 1), tail = clamp01(u - ECHO.tail);
      if (flying) {
        inv3.setFromMatrix4(b.inst.root.matrixWorld).invert();
        V.copy(b.ctx.viewDir).applyMatrix3(inv3).normalize();
        for (const rb of ribbons) {
          const { width, whole } = rb.userData.fx;
          const a = whole ? 0 : tail, bEnd = whole ? 1 : head;
          const pos = rb.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i <= N; i++) arc(lerp(bEnd, a, i / N), pts[i]);
          for (let i = 0; i <= N; i++) {
            X.subVectors(pts[Math.max(i - 1, 0)], pts[Math.min(i + 1, N)]);
            side.crossVectors(X, V).normalize().multiplyScalar(0.5 * width);
            pos.setXYZ(2 * i, pts[i].x - side.x, pts[i].y - side.y, pts[i].z - side.z);
            pos.setXYZ(2 * i + 1, pts[i].x + side.x, pts[i].y + side.y, pts[i].z + side.z);
          }
          pos.needsUpdate = true;
          rb.visible = bEnd - a > 0.004;
          rb.material.opacity = whole
            ? 0.9 * (u < 1 ? smooth(u / 0.08) : 1 - smooth((u - 1) / (0.6 * ECHO.tail)))
            : smooth((bEnd - a) / 0.10);
        }
      } else {
        for (const rb of ribbons) rb.visible = false;
      }
      return 0;
    },
  };
};

// Resonator: every tell-tale and every copper winding has its own material. The two arches, the two couplers
// and the core ring are lit from plain levels; a small glow runs in along each coupler with the pulse
const resonator: Factory<ResonatorState> = (b) => {
  const A = b.inst.entry.meta.anchors as ResonatorAnchors, heat = new THREE.Color(1.0, 0.34, 0.07), cap = (n: string): string => n[0].toUpperCase() + n.slice(1);
  const lamp = (glow: string, wind: string, pos: THREE.Vector3, size: number) => {
    const led = b.mat(glow), cu = b.mat(wind), halo = b.sprite([1.0, 0.62, 0.22]);
    cu.emissive = heat.clone(); cu.emissiveIntensity = 0;
    halo.position.copy(pos);
    return { led, base: led.emissiveIntensity, cu, halo, size };
  };
  const arches = A.wings.map((w) => lamp(`Arch${cap(w.name)}Glow`, `Arch${cap(w.name)}Wind`, b2t(w.arch[0], w.arch[1], w.arch[2] + 0.85 * A.archOuterR), 0.44));
  const couplers = A.wings.map((w) => {
    const c = lamp(`Coupler${cap(w.name)}Glow`, `Coupler${cap(w.name)}Wind`, b2t(w.couplerLed[0], w.couplerLed[1], w.couplerLed[2] + 0.012), 0.26);
    const from = at(w.coupler[0]), to = at(w.coupler[1]);
    from.y += 0.034; to.y += 0.034;
    return { ...c, from, to, spark: b.sprite([2.6, 1.7, 0.7], 6) };
  });
  const ring = lamp("CoreRingGlow", "CoreCoilWind", b2t(A.core.ring[0], A.core.ring[1], A.core.ring[2] + 0.02), 0.80);
  const dish = b.dish(at(A.core.marbleRest));
  const set = (o: ReturnType<typeof lamp>, p: number, gain: number, heatGain: number, glow: number): void => {
    o.led.emissiveIntensity = o.base * (0.55 + gain * p); // idles as dull amber, flares far over the bloom threshold
    o.cu.emissiveIntensity = heatGain * p; // the copper under it warms for a moment
    opacity(o.halo, glow * p); o.halo.scale.setScalar(o.size * (0.75 + 0.25 * p));
  };
  return {
    update(s) {
      const charge = s?.charge ?? 0, seat = s?.seat ?? 0;
      arches.forEach((a, i) => set(a, s?.arch[i] ?? 0, 3.4, 0.30, 0.20));
      couplers.forEach((c, i) => {
        set(c, s?.coupler[i] ?? 0, 3.2, 0.30, 0.20);
        const rawRun = s?.run;
        const r = typeof rawRun === "number" ? since(rawRun) : rawRun ? since(rawRun[i]) : -1;
        const on = r >= 0;
        opacity(c.spark, on ? 0.85 * Math.sin(Math.PI * clamp01(r)) : 0);
        if (on) { c.spark.position.lerpVectors(c.from, c.to, r); c.spark.scale.setScalar(0.13 + 0.05 * Math.sin(Math.PI * clamp01(r))); }
      });
      set(ring, s?.ring ?? 0, 2.6, 0.10, 0.10);
      dish.glow.w = (dish.D.glow + 1.4 * charge) * seat; // the caustic pooled on the dish, and the contact shade,
      dish.occ.w = dish.D.occ * seat; // go the moment the orb leaves its seat
    },
  };
};

// Shuttle 2x: the carriage and its strips are two parts with one origin, slid together along the rods. The
// strips have a material of their own, and so has the ring in each track
const shuttle2x: Factory<Shuttle2xState> = (b) => {
  const A = b.inst.entry.meta.anchors as Shuttle2xAnchors;
  const parts = [b.part("ShuttleHead"), b.inst.part.ShuttleLED].filter((o): o is THREE.Object3D => !!o), home = parts.map((o) => o.position.clone());
  const travel = at(A.travel), glow = b.mat("ShuttleGlow"), g0 = glow.emissiveIntensity, tint = new THREE.Color(0.20, 1.0, 0.50);
  const pads = A.lanes.map((l) => {
    const mat = b.mat(l.padGlow), halo = b.sprite([0.18, 1.0, 0.48]);
    halo.position.copy(b2t(l.pad[0], l.pad[1], l.pad[2] + 0.010));
    return { mat, base: mat.emissiveIntensity, halo };
  });
  const mouths = [-1, 1].map((sx) => { const h = b.sprite([0.18, 1.0, 0.48], 5, parts[0]); h.position.copy(b2t(sx * (A.head.hx + 0.01), 0, A.head.z0 + 0.045)); return h; });
  const rest = b2t(0, 0, A.head.z0 + 0.03), lamp = rest.clone();
  const ctl = {
    tint, lamp, lampLevel: 0,
    update(s: Shuttle2xState | undefined) {
      const f = clamp01(s?.f ?? 0), u = s?.slide, flare = s?.flare ?? 0;
      parts.forEach((o, i) => o.position.copy(home[i]).addScaledVector(travel, f));
      lamp.copy(rest).addScaledVector(travel, f);
      const drive = u !== undefined && u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0; // a low glow while it travels
      const level = 0.55 + 3.5 * flare + 0.75 * drive; // idles as dull emerald, flares far over the bloom threshold
      glow.emissiveIntensity = g0 * level;
      for (const h of mouths) { opacity(h, 0.05 + 0.34 * flare + 0.08 * drive); h.scale.setScalar(0.34 + 0.10 * flare); }
      // the ring under the carriage is the bright one; they cross over as it slides
      const lv = [1 - smooth(f / 0.35), smooth((f - 0.65) / 0.35)];
      pads.forEach((p, i) => {
        p.mat.emissiveIntensity = p.base * (0.90 + 2.3 * lv[i]);
        opacity(p.halo, 0.10 + 0.20 * lv[i]); p.halo.scale.setScalar(0.20 + 0.04 * lv[i]);
      });
      ctl.lampLevel = flare;
    },
  };
  return ctl;
};

// Alternator Gate: the turntable (cam and all) and the three gears that mesh with it, all posed from one
// angle in their tooth ratios; the two tell-tales in the bed
const alternatorGate: Factory<AlternatorGateState> = (b) => {
  const A = b.inst.entry.meta.anchors as AlternatorGateAnchors;
  const train = A.gears.map((g) => ({ obj: b.inst.part[g.name], ratio: g.ratio })).filter((g) => !!g.obj);
  const OFF = new THREE.Color(0.030, 0.029, 0.031); // unlit: dark matte charcoal
  const leds = ([["LEDTurnGlow", A.leds.turn], ["LEDStraightGlow", A.leds.straight]] as const).map(([name, p]) => {
    const mat = b.mat(name), halo = b.sprite([1.0, 0.60, 0.20]);
    halo.position.copy(at(p)); halo.position.y += 0.008;
    return { mat, base: mat.emissiveIntensity, lit: mat.color.clone(), halo };
  });
  return {
    // f: 0 = Turn .. 1 = Straight; turns: half turns made so far. The cam only ever turns CLOCKWISE (seen
    // from above: -Y in three.js), half a turn per marble: the two states are the same as if it swung back,
    // the gears run on instead of reversing
    update(s) {
      const f = clamp01(s?.f ?? 0), a = -(s?.turns ?? f) * A.switchAngle;
      for (const g of train) g.obj.rotation.y = g.ratio * a;
      // the tell-tale of the way the NEXT marble will go: they swap as the cam starts to turn
      const lv = [1 - smooth(f / 0.3), smooth((f - 0.7) / 0.3)];
      leds.forEach((l, i) => {
        l.mat.color.copy(OFF).lerp(l.lit, lv[i]);
        l.mat.emissiveIntensity = l.base * 2.7 * lv[i]; // lit: far over the bloom threshold
        opacity(l.halo, 0.34 * lv[i]); l.halo.scale.setScalar(0.19);
      });
    },
  };
};

// Splitter & Skim Pipe: the glint at the prow / paring blade. A flat star turned to the camera + a soft
// halo: a crisp flash as the marble parts or is pared, then a small ember that lingers on the edge
const bladeSpark = <S extends SplitterState | SkimPipeState>(b: Build) => {
  const A = b.inst.entry.meta.anchors as SplitterAnchors | SkimPipeAnchors, tip = at(A.tip);
  const spark = b.part("Spark"), mat = b.mat("SparkWarm") as unknown as THREE.MeshBasicMaterial, base = mat.color.clone();
  const halo = b.sprite([1.0, 0.70, 0.34]); halo.position.copy(tip);
  const q = new THREE.Quaternion();
  return {
    muzzle: tip.clone(), dir: new THREE.Vector3(0, 1, 0), viewDependent: true, // where the flash lights the blade and the rails from
    update(s: S | undefined) {
      const raw = !s ? undefined : s.kind === "skim_pipe" ? s.sinceSkim : s.sinceSplit;
      const ph = since(raw), t = s?.time ?? 0;
      let fl = 0, glint = 0;
      if (ph >= 0) {
        fl = Math.exp(-ph / SPLIT.flash);
        glint = 0.26 * Math.exp(-ph / SPLIT.glint) * (0.86 + 0.14 * Math.sin(t * 29.0));
      }
      const lv = Math.max(fl, glint);
      spark.visible = lv > 0.012;
      if (spark.visible && spark.parent) {
        // flat on the screen, whatever the turn / orbit. Under a mirrored placement the parent's world
        // matrix is R * S(-1, 1, 1): the star's own turn is then the mirror image S R' S of the one wanted
        spark.parent.getWorldQuaternion(q).invert().multiply(b.ctx.camera.quaternion);
        if (b.inst.flipped) q.set(q.x, -q.y, -q.z, q.w);
        spark.quaternion.copy(q);
        spark.scale.setScalar(0.34 + 0.66 * Math.pow(lv, 0.6));
        mat.color.copy(base).multiplyScalar(1.3 + 5.2 * lv); // HDR: over the bloom threshold from the ember up
      }
      opacity(halo, 0.40 * fl + 0.55 * glint); halo.scale.setScalar(0.17 + 0.15 * fl);
      return 0.42 * fl;
    },
  };
};

const splitter: Factory<SplitterState> = bladeSpark;
const skimPipe: Factory<SkimPipeState> = bladeSpark;

// Combiner: nothing moves. The fusion is light: the plasma column & haze filling the borosilicate tube
// (kit.ts createEnergyMaterial), a soft halo + hot core where the two orbs meet, the glass catching it
// (uGlassGlow), and the shared flash light over the brass and slate bed.
const combiner: Factory<CombinerState> = (b) => {
  const A = b.inst.entry.meta.anchors as CombinerAnchors, fuseAt = at(A.fuse);
  const glass = glassUniforms(b.mat("LabGlass"));
  glass.uGlassGlow.value.set(1.0, 0.34, 0.04, 0);
  const halo = b.sprite([1.0, 0.60, 0.20]), core = b.sprite([2.4, 1.6, 0.7], 6);
  halo.position.copy(fuseAt); core.position.copy(fuseAt);
  const plasma = b.mat("CombPlasma") as unknown as THREE.MeshBasicMaterial;
  const mist = b.mat("CombHaze") as unknown as THREE.MeshBasicMaterial;
  const fx = energyData(plasma).fx, hx = energyData(mist).fx;
  const P = A.plasma, half = (P.x1 - P.x0) / 2;
  const tubeCenter = b2t((P.x0 + P.x1) / 2, 0, A.axisZ);
  energyData(plasma).setAxis(new THREE.Vector3(1, 0, 0), tubeCenter);
  energyData(mist).setAxis(new THREE.Vector3(1, 0, 0), tubeCenter);
  plasma.color.setRGB(1.0, 0.66, 0.06);
  mist.color.setRGB(1.0, 0.28, 0.010);
  fx.uEnergyRamp.value.set(0.45, 0.75, 0.6);
  fx.uEnergyHot.value.setRGB(1.0, 0.80, 0.20);
  const columns: THREE.Mesh[] = [];
  b.inst.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (m.material === plasma || m.material === mist)) columns.push(m);
  });
  return {
    muzzle: fuseAt.clone(), dir: new THREE.Vector3(0, 1, 0),
    update(s) {
      const flash = clamp01(s?.flash ?? 0);
      const warm = clamp01(s?.warm ?? 0);
      const x = s?.x ?? 0;
      const react = Math.max(0, s?.react ?? 0);
      const fill = clamp01(s?.fill ?? 0);
      const flow = s?.flow ?? 0;
      const lit = react > 0.004;
      for (const o of columns) o.visible = lit;
      const span = lerp(0.045, half + 0.03, fill);
      fx.uEnergyFlow.value.set(flow, span, 0.05, 2.0 * react);
      fx.uEnergyHeat.value = clamp01(0.9 * flash + 0.25 * (react - 1));
      hx.uEnergyFlow.value.set(-0.6 * flow, span + 0.012, 0.07, 1.15 * Math.min(react, 1.6));
      hx.uEnergyHeat.value = clamp01(0.55 * flash);
      halo.position.x = fuseAt.x + x; core.position.x = fuseAt.x + x;
      opacity(halo, Math.min(0.40 * flash + 0.10 * react + 0.14 * warm, 0.6));
      halo.scale.setScalar(0.32 + 0.26 * flash + 0.22 * fill);
      opacity(core, 0.85 * flash);
      core.scale.setScalar(0.09 + 0.15 * flash);
      glass.uGlassGlow.value.w = 1.1 * flash + 0.70 * Math.min(react, 1.5) + 0.30 * warm;
      return Math.min(0.75 * flash + 0.34 * Math.min(react, 1.4) + 0.10 * warm, 1);
    },
  };
};

// Capacitor: 3-tick charge gauges on all 4 pillars, swirling instanced mote swarm + amber haze inside the
// borosilicate dome, warming copper coil, archway underglow, and bright discharge flare.
const capacitor: Factory<CapacitorState> = (b) => {
  const A = b.inst.entry.meta.anchors as CapacitorAnchors;
  const OFF = new THREE.Color(0.030, 0.029, 0.031);
  const ticks = A.ticks.map((_, i) => {
    const mat = b.mat(`Tick${i + 1}Glow`);
    return { mat, base: mat.emissiveIntensity, lit: mat.color.clone() };
  });
  const gauges = A.gauges.map((g) => ({
    n: new THREE.Vector3(g.normal[0], g.normal[2], -g.normal[1]),
    halos: g.ticks.map((p) => {
      const h = b.sprite([1.0, 0.60, 0.20]);
      h.position.copy(b2t(p[0] + 0.010 * g.normal[0], p[1] + 0.010 * g.normal[1], p[2]));
      return h;
    }),
  }));
  const mote = b.part("Mote") as THREE.Mesh;
  const glow = b.mat("VortexGlow") as unknown as THREE.MeshBasicMaterial;
  const fx = energyData(glow).fx;
  const DIM = new THREE.Color(1.0, 0.56, 0.05), LIT = new THREE.Color(1.0, 0.69, 0.06);
  const haze = b.part("VortexHaze");
  const mist = b.mat("VortexHaze") as unknown as THREE.MeshBasicMaterial;
  const hx = energyData(mist).fx;
  energyData(glow).setAxis(new THREE.Vector3(0, 1, 0), new THREE.Vector3());
  energyData(mist).setAxis(new THREE.Vector3(0, 1, 0), new THREE.Vector3());
  mist.color.setRGB(0.42, 0.07, 0.003);
  fx.uEnergyRamp.value.set(0.45, 0.75, 0.6);
  fx.uEnergyHot.value.setRGB(1.0, 0.80, 0.20);

  const MT = A.motes, N = MT.per * A.tickCount;
  const rnd = (i: number, seed: number): number => {
    const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const TAIL = [1, 0.70, 0.46];
  const swarm = new THREE.InstancedMesh(mote.geometry, glow, N * TAIL.length);
  swarm.name = "Motes";
  swarm.position.copy(mote.position);
  swarm.renderOrder = mote.renderOrder;
  swarm.frustumCulled = false;
  swarm.castShadow = false;
  swarm.receiveShadow = false;
  swarm.userData.noAO = true;
  swarm.count = 0;
  swarm.visible = false;
  mote.visible = false;
  mote.parent?.add(swarm);
  b.inst.excluded.push(swarm);
  b.inst.disposables.push(swarm);

  const orbits = Array.from({ length: N }, (_, i) => {
    const tilt = lerp(0.12, 1.05, rnd(i, 2)), az = 2 * Math.PI * rnd(i, 3);
    const f = clamp01(((i % MT.per) + 0.5 + 0.7 * (rnd(i, 1) - 0.5)) / MT.per);
    const n = new THREE.Vector3(Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az));
    const u = new THREE.Vector3(0, 1, 0).cross(n).normalize();
    const v = new THREE.Vector3().crossVectors(n, u);
    return {
      g: Math.floor(i / MT.per), u, v, R: lerp(MT.orbit[0], MT.orbit[1], f),
      ph: 2 * Math.PI * rnd(i, 4), w: lerp(1.55, 0.80, f) * lerp(0.9, 1.1, rnd(i, 5)),
      wob: 2 * Math.PI * rnd(i, 6), sz: lerp(0.8, 1.2, rnd(i, 7)),
    };
  });
  const vp = new THREE.Vector3(), mm = new THREE.Matrix4(), eye = new THREE.Vector3(), gn = new THREE.Vector3();
  const pad = b.mat("CapUnderGlow"), p0 = pad.emissiveIntensity;
  const coil = b.mat("CapCoilWind");
  const glass = glassUniforms(b.mat("LabGlass"));
  coil.emissive = new THREE.Color(1.0, 0.34, 0.07); coil.emissiveIntensity = 0;
  glass.uGlassGlow.value.set(1.0, 0.56, 0.16, 0);
  const mouths = [...A.inputs.map((i) => i.mouth), A.exit.mouth].map((p) => {
    const h = b.sprite([1.0, 0.52, 0.14]);
    h.position.copy(b2t(0.80 * p[0], 0.80 * p[1], p[2] + 0.035));
    return h;
  });
  const heart = b.sprite([1.0, 0.66, 0.24]);
  heart.position.copy(at(A.vortex));

  return {
    muzzle: at(A.vortex), dir: new THREE.Vector3(0, 1, 0), viewDependent: true,
    update(s) {
      const lv = s?.ticks ?? [0, 0, 0];
      const charge = clamp01(s?.charge ?? 0);
      const flare = clamp01(s?.flare ?? 0);
      const angle = s?.angle ?? 0;
      const size = Math.max(0, s?.size ?? 0);
      const motes = s?.motes ?? [0, 0, 0];

      const on = clamp01(size * 6), level = on * (1.0 + 0.2 * charge) + 1.2 * flare;
      const shown = size > 0.012 && level > 0.004;
      const lag = MT.r * (CAPA_TRAIL[0] + CAPA_TRAIL[1] * charge);
      let count = 0;
      for (const o of orbits) {
        const a = motes[o.g] ?? 0;
        if (a <= 0.004) continue;
        for (let j = 0; j < TAIL.length; j++) {
          const th = o.ph + o.w * angle + (j * lag) / o.R;
          const r = o.R * (1 + 0.12 * Math.sin(2.3 * th + o.wob)) * smooth(a);
          const sc = o.sz * TAIL[j] * Math.min(1, 2.5 * a) * (1 + 0.5 * flare);
          vp.copy(o.u).multiplyScalar(r * Math.cos(th)).addScaledVector(o.v, r * Math.sin(th));
          swarm.setMatrixAt(count++, mm.makeScale(sc, sc, sc).setPosition(vp));
        }
      }
      swarm.count = count;
      swarm.visible = count > 0;
      if (count) swarm.instanceMatrix.needsUpdate = true;

      fx.uEnergyFlow.value.set(0, 1e3, 0.05, level);
      fx.uEnergyHeat.value = clamp01(1.1 * flare + 0.08 * charge);
      glow.color.copy(DIM).lerp(LIT, clamp01(charge + flare));

      haze.visible = shown;
      haze.rotation.y = 0.35 * angle;
      haze.scale.setScalar(Math.max(Math.min(size, 1), 0.001));
      hx.uEnergyFlow.value.set(-0.8 * angle, 1e3, 0.05, on * (0.62 + 0.22 * charge) + 0.9 * flare);
      hx.uEnergyHeat.value = clamp01(0.6 * flare);

      opacity(heart, shown ? Math.min(0.04 * charge + 0.55 * flare, 0.7) : 0);
      heart.scale.setScalar(0.10 + 0.20 * size + 0.20 * flare);

      b.ctx.camera.getWorldDirection(eye);
      for (const g of gauges) {
        const seen = gn.copy(g.n).transformDirection(b.inst.root.matrixWorld).dot(eye) < -0.08;
        g.halos.forEach((h, i) => {
          const v = lv[i] ?? 0;
          opacity(h, seen ? 0.30 * clamp01(v) : 0);
          h.scale.setScalar(0.11 + 0.03 * Math.max(v - 1, 0));
        });
      }
      ticks.forEach((tk, i) => {
        const v = lv[i] ?? 0;
        tk.mat.color.copy(OFF).lerp(tk.lit, clamp01(v));
        tk.mat.emissiveIntensity = tk.base * 2.6 * v;
      });

      const under = 0.30 + 0.90 * charge + 2.4 * flare;
      pad.emissiveIntensity = p0 * (0.6 + 1.6 * under);
      for (const h of mouths) {
        opacity(h, Math.min(0.10 * under, 0.42));
        h.scale.setScalar(0.40 + 0.06 * under);
      }
      coil.emissiveIntensity = 0.10 * charge + 0.55 * flare;
      glass.uGlassGlow.value.w = 0.10 * charge * clamp01(size * 4) + 1.3 * flare;
      return 0.85 * flare;
    },
  };
};

const FACTORIES: { [K in TileMechanismKind]: Factory<Extract<TileMechanismState, { kind: K }>> } = {
  pulse_core: pulseCore, heavy_core: heavyCore, booster_coil: boosterCoil, rail_cannon: railCannon, aegis_clamp: aegisClamp,
  splitter, skim_pipe: skimPipe, alternator_gate: alternatorGate, momentum_bend: momentumBend, momentum_rail: momentumRail, resonator,
  shuttle_2x: shuttle2x, echo_frame: echoFrame, combiner, capacitor,
};

export const isMechanismKind = (type: string): type is TileMechanismKind => Object.prototype.hasOwnProperty.call(FACTORIES, type);

/** The controller of a placement (null: a tile with nothing to animate). Leaves the tile posed at rest. */
export function createController(inst: TileInstance, ctx: ControllerContext): TileController | null {
  if (!isMechanismKind(inst.type)) return null;
  const kind = inst.type;
  const impl = (FACTORIES[kind] as Factory<TileMechanismState>)(new Build(inst, ctx));
  const ctl: TileController = {
    kind, viewDependent: !!impl.viewDependent, flash: 0, muzzle: impl.muzzle, dir: impl.dir, lamp: impl.lamp, tint: impl.tint,
    get lampLevel() { return impl.lampLevel; },
    apply(state) {
      // (a state of another kind is a caller's slip: the tile rests rather than read fields it does not have)
      ctl.flash = impl.update(state && state.kind === kind ? state : undefined) || 0;
    },
  };
  ctl.apply(undefined);
  return ctl;
}
