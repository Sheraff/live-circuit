// 3D Rival Shift layer:
//   1. Choreographed 3D rival tiles during the live `shift` beat (dropping in, lifting out, or
//      lifting & rotating smoothly in 3D with a grounded hover shadow disc underneath) — pooled from
//      TileLibrary and excluded from shadow/GTAO bakes so the 60fps shift beat triggers zero rebakes.
//   2. Unified outer-perimeter violet-amber highlight frames around shifting / recently-shifted rival
//      pieces (matching 2D's Braun violet + warm amber palette, omitting internal seams on multi-cell
//      pieces, and persisting cleanly at 0 fps idle during the following build phase).
import * as THREE from "three";
import { cellToWorld } from "./boardCoords";
import type { TileLibrary } from "./tileLibrary";
import { clamp01 } from "./trackMath";
import type { BoardSize, ShiftFx3D, ShiftHighlightGroup3D, TileAssetId } from "./types";

const AMBER = new THREE.Color(0xf59e0b);
const VIOLET = new THREE.Color(0x7c3aed);
const REMOVE_CORAL = new THREE.Color(0xdb2777);

// Preserve the scene render target's alpha channel (AO mask) just like GhostLayer.
const KEEP_ALPHA = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

interface HighlightSlot {
  readonly group: THREE.Group;
  readonly amberOuter: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly violetInner: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly washFill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly pulseRing: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  geomKey: string;
}

function makeShadowDiscTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
  g.addColorStop(0, "rgba(24, 21, 18, 0.34)");
  g.addColorStop(0.55, "rgba(24, 21, 18, 0.16)");
  g.addColorStop(1, "rgba(24, 21, 18, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildPolyominoRingBuffers(
  cells: readonly { gx: number; gy: number; x: number; z: number }[],
  y: number,
  outerHalf: number,
  thickness: number,
  includeFill: boolean,
): { ring: Float32Array; fill: Float32Array } {
  const occupied = new Set(cells.map((c) => `${c.gx},${c.gy}`));
  const has = (gx: number, gy: number): boolean => occupied.has(`${gx},${gy}`);
  const o = outerHalf;
  const i = Math.max(0.05, outerHalf - thickness);
  const ring: number[] = [];
  const fill: number[] = [];
  const quad = (buf: number[], x0: number, z0: number, x1: number, z1: number): void => {
    buf.push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0);
  };

  for (const c of cells) {
    const n = has(c.gx, c.gy - 1);
    const s = has(c.gx, c.gy + 1);
    const w = has(c.gx - 1, c.gy);
    const e = has(c.gx + 1, c.gy);
    if (includeFill) {
      const fx0 = c.x - (w ? 0.5 : i);
      const fx1 = c.x + (e ? 0.5 : i);
      const fz0 = c.z - (n ? 0.5 : i);
      const fz1 = c.z + (s ? 0.5 : i);
      quad(fill, fx0, fz0, fx1, fz1);
    }
    if (!n) quad(ring, c.x - (w ? 0.5 : o), c.z - o, c.x + (e ? 0.5 : o), c.z - i);
    if (!s) quad(ring, c.x - (w ? 0.5 : o), c.z + i, c.x + (e ? 0.5 : o), c.z + o);
    if (!w) quad(ring, c.x - o, c.z - (n ? 0.5 : i), c.x - i, c.z + (s ? 0.5 : i));
    if (!e) quad(ring, c.x + i, c.z - (n ? 0.5 : i), c.x + o, c.z + (s ? 0.5 : i));

    // Fill concave inner L-corners cleanly so multi-cell shapes form one continuous perimeter
    if (n && w && !has(c.gx - 1, c.gy - 1)) quad(ring, c.x - 0.5, c.z - 0.5, c.x - i, c.z - i);
    if (n && e && !has(c.gx + 1, c.gy - 1)) quad(ring, c.x + i, c.z - 0.5, c.x + 0.5, c.z - i);
    if (s && w && !has(c.gx - 1, c.gy + 1)) quad(ring, c.x - 0.5, c.z + i, c.x - i, c.z + 0.5);
    if (s && e && !has(c.gx + 1, c.gy + 1)) quad(ring, c.x + i, c.z + i, c.x + 0.5, c.z + 0.5);
  }
  return { ring: new Float32Array(ring), fill: new Float32Array(fill) };
}

function setPosGeom(geom: THREE.BufferGeometry, data: Float32Array): void {
  geom.setAttribute("position", new THREE.BufferAttribute(data, 3));
  geom.computeBoundingSphere();
}

export class ShiftFxLayer {
  readonly group = new THREE.Group();
  private readonly movingHolder = new THREE.Group();
  private readonly shadowHolder = new THREE.Group();
  private readonly highlightsHolder = new THREE.Group();
  private readonly tilePools = new Map<TileAssetId, THREE.Object3D[]>();
  private readonly activeTiles: THREE.Object3D[] = [];
  private readonly shadowPool: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly shadowGeom = new THREE.PlaneGeometry(1.06, 1.06);
  private readonly shadowTex: THREE.CanvasTexture | null;
  private readonly highlightSlots: HighlightSlot[] = [];
  private size: BoardSize = { width: 4, height: 4 };
  private lastStateKey = "";

  constructor(private readonly library: TileLibrary) {
    this.group.name = "ShiftFx";
    this.group.userData.noAO = true;
    this.shadowGeom.rotateX(-Math.PI / 2);
    this.shadowTex = makeShadowDiscTexture();
    this.group.add(this.shadowHolder, this.highlightsHolder, this.movingHolder);
  }

  setBoardSize(size: BoardSize): void {
    this.size = { ...size };
    for (const slot of this.highlightSlots) slot.geomKey = "";
    this.lastStateKey = "";
  }

  private cloneMovingTile(assetId: TileAssetId): THREE.Object3D {
    const clone = this.library.get(assetId).scene.clone(true);
    clone.traverse((o) => {
      if (o.userData.noAO || o.name === "ContactShadow" || o.name === "ShieldPane" || o.name === "Spark") {
        o.visible = false;
      }
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = false;
        m.receiveShadow = false;
      }
    });
    return clone;
  }

  private acquireTile(assetId: TileAssetId, index: number): THREE.Object3D {
    let pool = this.tilePools.get(assetId);
    if (!pool) {
      pool = [];
      this.tilePools.set(assetId, pool);
    }
    while (pool.length <= index) pool.push(this.cloneMovingTile(assetId));
    return pool[index];
  }

  private acquireShadow(index: number): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
    while (this.shadowPool.length <= index) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        ...KEEP_ALPHA,
      });
      const mesh = new THREE.Mesh(this.shadowGeom, mat);
      mesh.visible = false;
      mesh.renderOrder = 6;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.shadowHolder.add(mesh);
      this.shadowPool.push(mesh);
    }
    return this.shadowPool[index];
  }

  private acquireHighlightSlot(index: number): HighlightSlot {
    while (this.highlightSlots.length <= index) {
      const makeMat = (color: THREE.Color, opacity: number, offset: number): THREE.MeshBasicMaterial =>
        new THREE.MeshBasicMaterial({
          color: color.clone(),
          transparent: true,
          opacity,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -offset,
          polygonOffsetUnits: -offset,
          ...KEEP_ALPHA,
        });
      const group = new THREE.Group();
      const washFill = new THREE.Mesh(new THREE.BufferGeometry(), makeMat(AMBER, 0.12, 5));
      const amberOuter = new THREE.Mesh(new THREE.BufferGeometry(), makeMat(AMBER, 0.55, 6));
      const violetInner = new THREE.Mesh(new THREE.BufferGeometry(), makeMat(VIOLET, 0.92, 7));
      const pulseRing = new THREE.Mesh(new THREE.BufferGeometry(), makeMat(AMBER, 0.45, 5));
      washFill.renderOrder = 7;
      amberOuter.renderOrder = 8;
      pulseRing.renderOrder = 8;
      violetInner.renderOrder = 9;
      for (const m of [washFill, amberOuter, pulseRing, violetInner]) {
        m.castShadow = false;
        m.receiveShadow = false;
      }
      group.add(washFill, amberOuter, pulseRing, violetInner);
      group.visible = false;
      this.highlightsHolder.add(group);
      this.highlightSlots.push({ group, amberOuter, violetInner, washFill, pulseRing, geomKey: "" });
    }
    return this.highlightSlots[index];
  }

  /** Updates moving shift tiles & violet-amber highlight frames. Returns true if visual state changed. */
  sync(fx: ShiftFx3D): boolean {
    // Fast equality check so idle frames with identical persistent highlights do zero work.
    const stateKey =
      fx.movingTiles.length === 0 && fx.highlights.length === 0
        ? "empty"
        : `${fx.movingTiles.map((t) => `${t.assetId}@${t.x.toFixed(3)},${t.y.toFixed(3)},${t.z.toFixed(3)},${t.rotY.toFixed(3)},${t.scaleX.toFixed(3)},${t.scale.toFixed(3)}`).join(";")}|${fx.highlights.map((h) => `${h.id}:${h.kind}:${h.live ? 1 : 0}:${h.intensity.toFixed(3)}:${(h.pulseT ?? 0).toFixed(3)}:${h.elevation.toFixed(3)}:${h.cells.map((c) => `${c.x},${c.y}`).join(".")}`).join(";")}`;
    if (stateKey === this.lastStateKey) return false;
    this.lastStateKey = stateKey;

    // 1. Sync animated moving rival tiles + hover shadows underneath
    for (const o of this.activeTiles) this.movingHolder.remove(o);
    this.activeTiles.length = 0;
    const usedByAsset = new Map<TileAssetId, number>();
    let shadowIdx = 0;

    for (const mt of fx.movingTiles) {
      if (mt.scale <= 0.01) continue;
      const idx = usedByAsset.get(mt.assetId) ?? 0;
      usedByAsset.set(mt.assetId, idx + 1);
      const obj = this.acquireTile(mt.assetId, idx);
      obj.position.set(mt.x, mt.y, mt.z);
      obj.rotation.set(0, mt.rotY, 0);
      obj.scale.set(mt.scaleX * mt.scale, mt.scale, mt.scale);
      obj.updateMatrixWorld(true);
      this.movingHolder.add(obj);
      this.activeTiles.push(obj);

      if (this.shadowTex) {
        const sh = this.acquireShadow(shadowIdx++);
        const liftK = clamp01(mt.lift / 0.65);
        sh.position.set(mt.x, 0.005, mt.z);
        const s = mt.scale * (0.92 + 0.24 * liftK);
        sh.scale.set(s, 1, s);
        sh.material.opacity = (0.72 - 0.42 * liftK) * clamp01(mt.scale * 1.2);
        sh.visible = true;
      }
    }
    for (let i = shadowIdx; i < this.shadowPool.length; i++) {
      this.shadowPool[i].visible = false;
    }

    // 2. Sync unified outer-perimeter violet-amber highlight frames
    for (let i = 0; i < fx.highlights.length; i++) {
      const h = fx.highlights[i];
      const slot = this.acquireHighlightSlot(i);
      this.applyHighlight(slot, h);
    }
    for (let i = fx.highlights.length; i < this.highlightSlots.length; i++) {
      this.highlightSlots[i].group.visible = false;
    }
    return true;
  }

  private applyHighlight(slot: HighlightSlot, h: ShiftHighlightGroup3D): void {
    if (!h.cells.length || h.intensity <= 0.01) {
      slot.group.visible = false;
      return;
    }
    const worldCells = h.cells.map((c) => {
      const w = cellToWorld(this.size, "enemy", c.x, c.y);
      return { gx: c.x, gy: c.y, x: w.x, z: w.z };
    });
    const geomKey = `${this.size.width}x${this.size.height}|${h.elevation.toFixed(3)}|${h.cells.map((c) => `${c.x},${c.y}`).join(".")}`;
    if (slot.geomKey !== geomKey) {
      slot.geomKey = geomKey;
      const inner = buildPolyominoRingBuffers(worldCells, h.elevation, 0.494, 0.036, true);
      const outer = buildPolyominoRingBuffers(worldCells, Math.max(0.004, h.elevation - 0.002), 0.526, 0.056, false);
      setPosGeom(slot.violetInner.geometry, inner.ring);
      setPosGeom(slot.washFill.geometry, inner.fill);
      setPosGeom(slot.amberOuter.geometry, outer.ring);
      setPosGeom(slot.pulseRing.geometry, outer.ring);
    }

    const isRemove = h.kind === "remove";
    const accent = isRemove ? REMOVE_CORAL : VIOLET;
    const inten = clamp01(h.intensity);

    slot.violetInner.material.color.copy(accent);
    slot.violetInner.material.opacity = (h.live ? 0.96 : 0.86) * inten;

    slot.amberOuter.material.color.copy(isRemove ? REMOVE_CORAL : AMBER);
    slot.amberOuter.material.opacity = (h.live ? 0.68 : 0.44) * inten;

    slot.washFill.material.color.copy(isRemove ? REMOVE_CORAL : AMBER);
    slot.washFill.material.opacity = (h.live ? 0.16 : 0.09) * inten;

    // Gentle expanding beacon pulse during the live `shift` beat (hidden at idle so 0 fps stays razor-crisp)
    if (h.live && h.pulseT !== undefined) {
      let cx = 0, cz = 0;
      for (const wc of worldCells) { cx += wc.x; cz += wc.z; }
      cx /= worldCells.length;
      cz /= worldCells.length;
      const pt = clamp01(h.pulseT);
      const expand = 1 + 0.18 * pt;
      slot.pulseRing.position.set(cx * (1 - expand), 0, cz * (1 - expand));
      slot.pulseRing.scale.set(expand, 1, expand);
      slot.pulseRing.material.color.copy(isRemove ? REMOVE_CORAL : AMBER);
      slot.pulseRing.material.opacity = (1 - pt) * 0.52 * inten;
      slot.pulseRing.visible = slot.pulseRing.material.opacity > 0.01;
    } else {
      slot.pulseRing.visible = false;
    }

    slot.group.visible = true;
  }

  dispose(): void {
    for (const o of this.activeTiles) this.movingHolder.remove(o);
    this.activeTiles.length = 0;
    this.tilePools.clear();
    for (const s of this.shadowPool) s.material.dispose();
    this.shadowPool.length = 0;
    this.shadowGeom.dispose();
    this.shadowTex?.dispose();
    for (const slot of this.highlightSlots) {
      slot.amberOuter.geometry.dispose();
      slot.amberOuter.material.dispose();
      slot.violetInner.geometry.dispose();
      slot.violetInner.material.dispose();
      slot.washFill.geometry.dispose();
      slot.washFill.material.dispose();
      slot.pulseRing.geometry.dispose();
      slot.pulseRing.material.dispose();
    }
    this.highlightSlots.length = 0;
  }
}
