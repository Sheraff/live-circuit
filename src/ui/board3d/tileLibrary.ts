// One library entry per tile type. Placements are clones: geometry, materials and textures are shared,
// so a board costs zero extra bytes. Kit v2: everything in a tile that never moves arrives as ONE mesh per
// material (nodes "S_<Material>", blender/export_glb.py merge_static); only what a controller moves (a
// plunger, a gear, a clamp arm: meta.movers) is still a node of its own. meta.casters / meta.emissive name
// those nodes.
//   mats   the type's shared materials, by name: what a placement's static parts are drawn with
//   live   the "moving part" twin of a material that a tile uses on static AND on moving parts
//   make   name -> a fresh material of that recipe: a placement gets its own copy of everything its
//          controller animates (TileInstance.material), so two Rail Cannons charge and fire on their own
//   dim    the darker, greyer twin of a shared material (PlacedTile3D.dimmed), made on first use
// Tiles that stand more than once: every static mesh they share (the same geometry with the same material)
// becomes ONE InstancedMesh (StaticBatcher). A flipped tile is a mirrored placement (scale.x = -1): three
// flips the front face of a mesh whose world matrix has a negative determinant, so shading and culling
// stay right; mirrored instances are batched apart, under a mirrored InstancedMesh, for the same reason.
import * as THREE from "three";
import type { ContactAsset, TileAsset } from "./assets";
import { createEnergyMaterial, createGlassMaterial, createShieldMaterial } from "./kit";
import type { Kit, KitExtras, KitMaterial } from "./kit";
import { MOVER_LAYER } from "./moverShadow";
import type { TileAssetId, TileMeta } from "./types";

type MaterialFactory = (extra?: KitExtras) => THREE.Material;

export interface TileLibEntry {
  readonly type: TileAssetId;
  readonly meta: TileMeta;
  readonly scene: THREE.Object3D;
  readonly mats: Record<string, THREE.Material>;
  readonly live: Record<string, THREE.Material>;
  readonly make: Record<string, MaterialFactory>;
  readonly liveOnly: Set<string>;
  readonly dim: Map<THREE.Material, THREE.Material>;
  readonly tris: number;
}

export interface TileInstance {
  readonly type: TileAssetId;
  readonly entry: TileLibEntry;
  readonly root: THREE.Object3D;
  /** Nodes by name (the first of each name). */
  readonly part: Record<string, THREE.Object3D>;
  /** Nodes a controller moves: kept out of the static bake. */
  readonly live: THREE.Object3D[];
  /** Their shadow-casting meshes: drawn into the movers' own map. */
  readonly solid: THREE.Mesh[];
  /** Meshes that never move (candidates for instancing). */
  readonly statics: THREE.Mesh[];
  /** Everything that must stay out of the depth / normal buffer of the GTAO and of the shadow map. */
  readonly excluded: THREE.Object3D[];
  readonly sprites: THREE.Sprite[];
  /** This placement's own copies of the materials its controller animates. */
  readonly own: Map<string, THREE.Material>;
  /** Things made for this placement alone (halos, ribbons): disposed with it. */
  readonly disposables: { dispose(): void }[];
  flipped: boolean;
  dimmed: boolean;
  /** This placement's own copy of a material of its type (made on first use, swapped onto its meshes). */
  material(name: string): THREE.Material | undefined;
}

const DIM_GAIN = 0.5, DIM_GREY = 0.4, DIM_ENV = 0.6;
const LUMA = new THREE.Color(0.2126, 0.7152, 0.0722);
/** Runtime tone shift for `CopperRail` only (non-destructive; set desat=0, gain=1 to restore full GLB copper). */
const COPPER_RAIL_TONE: { readonly desat: number; readonly gain: number } = { desat: 0.85, gain: 0.88 };
/** Side gears on `alternator_gate` recessed into the well and finished in frosted white-silver so the golden cam wedge stays the sole brass focal point. */
const ALTERNATOR_SIDE_GEARS = new Set(["GearIdler", "GearDriven", "GearPinion"]);
const ALTERNATOR_GEAR_SILVER = {
  color: 0xdbe0e4,
  metalness: 0.45,
  roughness: 0.42,
  env: 0.55,
  keySpec: 0.45,
} as const;
/** Vertical recess applied once to each side gear mover node in `alternator_gate` (top face 0.106 -> 0.092, just below the 0.100 ceramic lip). */
const ALTERNATOR_GEAR_RECESS = 0.014;

function dimColor(c: THREE.Color): void {
  const l = c.r * LUMA.r + c.g * LUMA.g + c.b * LUMA.b;
  c.setRGB(THREE.MathUtils.lerp(c.r, l, DIM_GREY) * DIM_GAIN, THREE.MathUtils.lerp(c.g, l, DIM_GREY) * DIM_GAIN, THREE.MathUtils.lerp(c.b, l, DIM_GREY) * DIM_GAIN);
}

export class TileLibrary {
  readonly entries = new Map<TileAssetId, TileLibEntry>();
  private readonly contactDecals = new Map<string, { asset: ContactAsset; material: THREE.MeshBasicMaterial; geometries: Map<string, THREE.BufferGeometry> }>();

  constructor(
    assets: readonly TileAsset[],
    contacts: readonly ContactAsset[],
    private readonly kit: Kit,
    private readonly env: { map: THREE.Texture; metal: number },
    private readonly keyDir: THREE.Vector3,
  ) {
    // One material and one quad geometry per decal; a tile of the same footprint turned the other way (a
    // 2x1 piece under a 1x2 decal) gets the same texture with its UVs a quarter turn round.
    for (const asset of contacts) {
      // an unlit multiply-style decal: lighting must not brighten it
      const material = new THREE.MeshBasicMaterial({ map: asset.texture, transparent: true, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, name: "ContactShadow" });
      this.contactDecals.set(asset.key, { asset, material, geometries: new Map() });
    }
    for (const asset of assets) this.entries.set(asset.type, this.buildEntry(asset));
  }

  get(type: TileAssetId): TileLibEntry {
    const entry = this.entries.get(type);
    if (!entry) throw new Error(`board3d: unknown tile asset "${type}"`);
    return entry;
  }

  private contactShadow(meta: TileMeta): THREE.Object3D | null {
    const d = meta.contact && this.contactDecals.get(meta.contact.key);
    if (!d || !meta.contact) return null;
    const z = meta.contact.z, cells = d.asset.info.cells;
    const makeQuad = (quad: readonly [number, number, number, number]): THREE.Mesh => {
      const [x0, x1, y0, y1] = quad;
      const turned = (x1 - x0 > y1 - y0) !== (cells[0] > cells[1]) && cells[0] !== cells[1];
      const key = quad.join() + turned;
      let geo = d.geometries.get(key);
      if (!geo) {
        geo = new THREE.BufferGeometry(); // blender (x, y, z) -> three (x, z, -y); UV (0, 0) at (x0, y0), as it was baked
        geo.setAttribute("position", new THREE.Float32BufferAttribute([x0, z, -y0, x1, z, -y0, x1, z, -y1, x0, z, -y1], 3));
        geo.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(turned ? [0, 1, 0, 0, 1, 0, 1, 1] : [0, 0, 1, 0, 1, 1, 0, 1], 2));
        geo.setIndex([0, 1, 2, 0, 2, 3]);
        d.geometries.set(key, geo);
      }
      const o = new THREE.Mesh(geo, d.material);
      o.name = "ContactShadow"; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 2; o.userData.noAO = true;
      return o;
    };
    if (meta.contact.quads?.length) {
      const g = new THREE.Group();
      g.name = "ContactShadow";
      g.userData.noAO = true;
      for (const quad of meta.contact.quads) g.add(makeQuad(quad));
      return g;
    }
    return makeQuad(meta.contact.quad);
  }

  private buildEntry({ type, gltf, meta }: TileAsset): TileLibEntry {
    const { kit, env, keyDir } = this;
    const mats: Record<string, THREE.Material> = {}, live: Record<string, THREE.Material> = {}, make: Record<string, MaterialFactory> = {};
    const liveOnly = new Set<string>(), casters = new Set(meta.casters), moverNames = new Set(meta.movers);
    let tris = 0;
    const moverOf = (o: THREE.Object3D): string | null => {
      for (let p: THREE.Object3D | null = o; p && p !== gltf.scene; p = p.parent) if (moverNames.has(p.name)) return p.name;
      return null;
    };
    const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>);
    });
    const staticNames = new Set(meshes.filter((o) => !moverOf(o)).map((o) => o.material.name));
    const steelSource = type === "alternator_gate"
      ? meshes.find((o) => o.material.name === "Steel")?.material
      : undefined;
    for (const o of meshes) {
      const m = o.material, name = m.name, moverName = moverOf(o), mover = moverName !== null;
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      // multi-material meshes arrive as a Group of primitives named after the node: inherit the flag
      const parent = o.parent;
      const owner = parent && (parent as THREE.Group).isGroup && parent !== gltf.scene && (casters.has(parent.name) || moverNames.has(parent.name)) ? parent.name : o.name;
      o.castShadow = casters.has(owner); o.receiveShadow = true;
      if (meta.emissive.includes(owner)) { o.castShadow = false; o.receiveShadow = false; }
      o.userData.live = mover; // not in the static bake, never instanced
      if (steelSource && moverName && ALTERNATOR_SIDE_GEARS.has(moverName) && name === "Brass") {
        let gearSteel = live.GearSteel;
        if (!gearSteel) {
          const copy = steelSource.clone();
          copy.name = "GearSteel";
          copy.color.setHex(ALTERNATOR_GEAR_SILVER.color);
          copy.metalness = ALTERNATOR_GEAR_SILVER.metalness;
          copy.roughness = ALTERNATOR_GEAR_SILVER.roughness;
          gearSteel = live.GearSteel = kit.upgrade(copy as KitMaterial, {
            live: true,
            env: ALTERNATOR_GEAR_SILVER.env,
            keySpec: ALTERNATOR_GEAR_SILVER.keySpec,
          });
        }
        o.material = gearSteel as THREE.MeshStandardMaterial;
        continue;
      }
      if (name === "SparkWarm") {
        // the Splitter's glint: light, not a surface. One additive HDR star drawn over everything; its
        // controller turns it to the camera, scales it and sets its level. Hidden until a marble parts
        make[name] ||= () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.76, 0.42), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, name });
        o.material = (mats[name] ||= make[name]()) as THREE.MeshStandardMaterial;
        o.castShadow = false; o.receiveShadow = false; o.userData.noAO = true; o.renderOrder = 6; o.visible = false;
        continue;
      }
      if (m.userData.shield) {
        // the Aegis Clamp's energy pane: one blended layer (kit.ts createShieldMaterial). It is light, not
        // a solid: it stays out of the depth / normal buffer the GTAO is traced in, like the halos.
        make[name] ||= () => createShieldMaterial(m, { env: env.map, envIntensity: env.metal });
        o.material = (mats[name] ||= make[name]()) as THREE.MeshStandardMaterial;
        o.userData.noAO = true; o.renderOrder = 4;
        continue;
      }
      if (m.userData.glass) {
        // laboratory glass (kit.ts createGlassMaterial): one blended layer drawn after the marbles (3) and
        // before the halos (5). It writes no depth, stays out of the GTAO buffer, casts and takes no shadow
        make[name] ||= () => createGlassMaterial(m, { env: env.map, envIntensity: env.metal, keyDir });
        o.material = (mats[name] ||= make[name]()) as THREE.MeshStandardMaterial;
        o.castShadow = false; o.receiveShadow = false; o.userData.noAO = true; o.renderOrder = 4;
        continue;
      }
      if (m.userData.energy) {
        // light with no body (kit.ts createEnergyMaterial): the Capacitor's vortex, the Combiner's reaction,
        // and the haze each burns in. Blended layers drawn with the marbles (3: haze, 3.5: core), under the
        // glass (4); out of the shadow map and GTAO, and hidden until their controller lights them.
        make[name] ||= () => createEnergyMaterial(m);
        o.material = (mats[name] ||= make[name]()) as unknown as THREE.MeshStandardMaterial;
        o.castShadow = false; o.receiveShadow = false; o.userData.noAO = true;
        o.renderOrder = 3 + 0.5 * ((m.userData.layer as number) || 0);
        o.visible = false;
        continue;
      }
      if (!make[name]) {
        const source = m.clone(); // (kit.upgrade works in place: every material starts from this copy)
        if (name === "CopperRail" && (COPPER_RAIL_TONE.desat > 0 || COPPER_RAIL_TONE.gain !== 1)) {
          const c = source.color;
          const l = c.r * LUMA.r + c.g * LUMA.g + c.b * LUMA.b;
          c.setRGB(
            THREE.MathUtils.lerp(c.r, l, COPPER_RAIL_TONE.desat) * COPPER_RAIL_TONE.gain,
            THREE.MathUtils.lerp(c.g, l, COPPER_RAIL_TONE.desat) * COPPER_RAIL_TONE.gain,
            THREE.MathUtils.lerp(c.b, l, COPPER_RAIL_TONE.desat) * COPPER_RAIL_TONE.gain,
          );
        }
        make[name] = (extra) => kit.upgrade(source.clone() as KitMaterial, extra);
      }
      // a material only moving parts use IS the live one (controllers find a BarrelGlow under its own name)
      let material: THREE.Material;
      if (!mover) material = mats[name] ||= make[name]();
      else if (staticNames.has(name)) material = live[name] ||= make[name]({ live: true });
      else { material = mats[name] ||= make[name]({ live: true }); liveOnly.add(name); }
      o.material = material as THREE.MeshStandardMaterial;
    }
    if (type === "alternator_gate") {
      for (const name of ALTERNATOR_SIDE_GEARS) {
        const node = gltf.scene.getObjectByName(name);
        if (node) node.position.y -= ALTERNATOR_GEAR_RECESS;
      }
    }
    const decal = this.contactShadow(meta);
    if (decal) { (gltf.scene.getObjectByName(meta.root) || gltf.scene).add(decal); tris += 2 * (meta.contact?.quads?.length || 1); }
    return { type, meta, scene: gltf.scene, mats, live, make, liveOnly, dim: new Map(), tris };
  }

  /** A placement of a tile type: a clone of its scene (shared geometry and materials). */
  instantiate(type: TileAssetId): TileInstance {
    const entry = this.get(type), root = entry.scene.clone(true), part: Record<string, THREE.Object3D> = {};
    const live: THREE.Object3D[] = [], solid: THREE.Mesh[] = [], statics: THREE.Mesh[] = [], excluded: THREE.Object3D[] = [];
    root.traverse((o) => {
      if (o.name && !part[o.name]) part[o.name] = o;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !o.userData.live) statics.push(mesh);
      if (o.userData.noAO) excluded.push(o);
    });
    for (const n of entry.meta.movers) {
      const node = part[n];
      if (!node) continue;
      live.push(node); excluded.push(node);
      node.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && mesh.castShadow) { mesh.layers.enable(MOVER_LAYER); solid.push(mesh); }
      });
    }
    const own = new Map<string, THREE.Material>();
    const inst: TileInstance = {
      type, entry, root, part, live, solid, statics, excluded, sprites: [], own, disposables: [], flipped: false, dimmed: false,
      material: (name) => {
        const shared = entry.mats[name];
        if (!shared) return undefined;
        let mine = own.get(name);
        if (!mine) {
          mine = entry.make[name](entry.liveOnly.has(name) ? { live: true } : undefined);
          own.set(name, mine);
          const made = mine;
          root.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (mesh.isMesh && mesh.material === shared) mesh.material = made;
          });
        }
        return mine;
      },
    };
    return inst;
  }

  /**
   * Draws a placement dimmed or not: its shared static materials are swapped for their dim twins, its
   * own (animated) ones are darkened in place. Geometry does not change: the static bake stays valid.
   */
  setDimmed(inst: TileInstance, dimmed: boolean): void {
    if (inst.dimmed === dimmed) return;
    inst.dimmed = dimmed;
    const { entry } = inst, back = new Map<THREE.Material, THREE.Material>();
    for (const [shared, twin] of entry.dim) back.set(twin, shared);
    for (const mesh of inst.statics) {
      const m = mesh.material as THREE.Material;
      if (dimmed) {
        const shared = entry.mats[m.name];
        if (m !== shared || !m.userData.kit) continue;
        let twin = entry.dim.get(shared);
        if (!twin) {
          twin = entry.make[m.name]();
          const std = twin as THREE.MeshStandardMaterial;
          dimColor(std.color); std.envMapIntensity *= DIM_ENV;
          entry.dim.set(shared, twin);
        }
        mesh.material = twin;
      } else {
        const shared = back.get(m);
        if (shared) mesh.material = shared;
      }
    }
    for (const m of inst.own.values()) {
      const std = m as THREE.MeshStandardMaterial;
      if (!m.userData.kit) continue;
      if (dimmed) { m.userData.undimmed = { color: std.color.clone(), env: std.envMapIntensity }; dimColor(std.color); std.envMapIntensity *= DIM_ENV; }
      else if (m.userData.undimmed) { std.color.copy(m.userData.undimmed.color as THREE.Color); std.envMapIntensity = m.userData.undimmed.env as number; delete m.userData.undimmed; }
    }
  }

  /** Frees what was made for one placement (its own materials, halos, ribbons). Shared assets stay. */
  release(inst: TileInstance): void {
    inst.root.removeFromParent();
    for (const m of inst.own.values()) m.dispose();
    for (const d of inst.disposables) d.dispose();
    inst.own.clear(); inst.disposables.length = 0;
  }

  dispose(): void {
    const seen = new Set<{ dispose(): void }>();
    for (const e of this.entries.values()) {
      e.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        seen.add(mesh.geometry);
        const m = mesh.material as THREE.MeshStandardMaterial;
        seen.add(m);
        for (const t of [m.map, m.aoMap, m.normalMap, m.roughnessMap, m.metalnessMap, m.emissiveMap]) if (t) seen.add(t);
      });
      for (const m of [...Object.values(e.mats), ...Object.values(e.live), ...e.dim.values()]) seen.add(m);
    }
    for (const d of this.contactDecals.values()) { seen.add(d.material); seen.add(d.asset.texture); for (const g of d.geometries.values()) seen.add(g); }
    for (const d of seen) d.dispose();
    this.entries.clear(); this.contactDecals.clear();
  }
}

// ---------------------------------------------------------------------------------------------
// instancing
// ---------------------------------------------------------------------------------------------

/**
 * Static meshes that several placements share (same geometry, same material, same handedness) are drawn
 * as ONE InstancedMesh. What a controller animates has a material of its own per placement and what moves
 * is a node of its own, so both are left as they are. Rebuilt whenever the layout changes: `release()`
 * puts every mesh back under its tile, `rebuild()` merges again.
 */
export class StaticBatcher {
  batches = 0;
  merged = 0;
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly detached: { mesh: THREE.Mesh; parent: THREE.Object3D }[] = [];

  constructor(private readonly parent: THREE.Object3D, private readonly excluded: Set<THREE.Object3D>) {}

  release(): void {
    for (const { mesh, parent } of this.detached) parent.add(mesh);
    this.detached.length = 0;
    for (const im of this.meshes) { im.removeFromParent(); this.excluded.delete(im); im.dispose(); }
    this.meshes.length = 0;
    this.batches = this.merged = 0;
  }

  rebuild(instances: Iterable<TileInstance>): void {
    this.release();
    const groups = new Map<string, THREE.Mesh[]>();
    this.parent.updateMatrixWorld(true);
    for (const inst of instances) {
      for (const o of inst.statics) {
        const key = `${o.geometry.uuid}|${(o.material as THREE.Material).uuid}|${inst.flipped ? 1 : 0}`;
        let list = groups.get(key);
        if (!list) groups.set(key, (list = []));
        list.push(o);
      }
    }
    const inv = new THREE.Matrix4().copy(this.parent.matrixWorld).invert(), m = new THREE.Matrix4();
    const mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
    for (const [key, list] of groups) {
      if (list.length < 2) continue;
      const o = list[0], flipped = key.endsWith("|1"), im = new THREE.InstancedMesh(o.geometry, o.material, list.length);
      // A mirrored placement has a world matrix of negative determinant. three decides the front face from
      // the InstancedMesh's OWN matrix, so the mirror goes there and the instances keep a proper rotation.
      if (flipped) { im.scale.x = -1; im.updateMatrix(); }
      list.forEach((src, i) => {
        m.multiplyMatrices(inv, src.matrixWorld);
        if (flipped) m.premultiply(mirror);
        im.setMatrixAt(i, m);
      });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingBox(); im.computeBoundingSphere();
      im.name = o.name; im.castShadow = o.castShadow; im.receiveShadow = o.receiveShadow; im.renderOrder = o.renderOrder; im.visible = o.visible;
      im.userData = { ...o.userData };
      this.parent.add(im);
      if (im.userData.noAO) this.excluded.add(im);
      for (const src of list) {
        if (src.parent) { this.detached.push({ mesh: src, parent: src.parent }); src.removeFromParent(); }
      }
      this.meshes.push(im);
      this.batches++; this.merged += list.length;
    }
  }
}
