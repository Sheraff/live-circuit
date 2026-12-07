// Programmatic ceramic base welding across internal seams of welded multi-cell pieces (e.g. Corner Core,
// Boost Elbow, Split Guard, T-Regulator, Double Bend). Native multi-cell hero models (Resonator, Shuttle 2x)
// are authored as single continuous meshes so they never generate weld bridges.
//
// Each internal seam between two adjacent cells of the same piece gets:
//   - Two bevelled ceramic rim shoulders bridging the 8 mm tray gap (leaving the central 0.262 port channel
//     completely clear so copper rails and rolling marbles never clip)
//   - Two tiny dark-brass weld rivets seated cleanly on top of the bridged rim shoulders so welded pieces
//     read immediately as one unified movable hardware block.
// Static hardware: casts/receives shadows and participates in the cached GTAO bake just like the trays.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Kit } from "./kit";
import type { KitSpec } from "./types";

export interface WeldSeam {
  /** World centre X of the seam between the two welded cells. */
  readonly x: number;
  /** World centre Z of the seam between the two welded cells. */
  readonly z: number;
  /** `horizontal`: cells sit side-by-side along X (seam runs along Z). `vertical`: cells sit along Z (seam runs along X). */
  readonly orientation: "horizontal" | "vertical";
}

function makeShoulderGeometry(spec: KitSpec): THREE.BufferGeometry {
  const gapSpan = 0.072; // bridges the 8 mm gap and nests cleanly inside both bevelled ceramic walls
  const h = spec.trayH - 0.002;
  const inner = spec.portW * 0.5 + 0.016; // stay clear of the port channel + copper rails
  const outer = spec.traySize * 0.5 - 0.055; // stay clear of the rounded corner chamfers
  const segLen = Math.max(0.06, outer - inner);
  const mid = (inner + outer) * 0.5;
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    // Main ceramic rim bridge block on each side of the port slot
    const body = new THREE.BoxGeometry(gapSpan, h, segLen)
      .translate(0, h * 0.5, s * mid)
      .toNonIndexed();
    parts.push(body);
  }
  // Recessed base tie plate under the central rail channel (sits flush below slateTopZ)
  const floorH = Math.max(0.02, spec.slateTopZ - 0.006);
  const floorTie = new THREE.BoxGeometry(gapSpan, floorH, inner * 2 + 0.01)
    .translate(0, floorH * 0.5, 0)
    .toNonIndexed();
  parts.push(floorTie);

  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

function makeRivetGeometry(spec: KitSpec): THREE.BufferGeometry {
  const inner = spec.portW * 0.5 + 0.016;
  const outer = spec.traySize * 0.5 - 0.055;
  const mid = (inner + outer) * 0.5;
  const y = spec.trayH - 0.001;
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    // Slim machined brass weld staple across the ceramic seam
    const bar = new THREE.BoxGeometry(0.095, 0.009, 0.036)
      .translate(0, y + 0.0045, s * mid)
      .toNonIndexed();
    parts.push(bar);
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

export class WeldBridges {
  readonly group = new THREE.Group();
  private ceramicMesh: THREE.InstancedMesh | null = null;
  private rivetMesh: THREE.InstancedMesh | null = null;
  private readonly ceramicGeo: THREE.BufferGeometry;
  private readonly rivetGeo: THREE.BufferGeometry;
  private readonly ceramicMat: THREE.Material;
  private readonly rivetMat: THREE.Material;

  constructor(kit: Kit, spec: KitSpec) {
    this.group.name = "WeldBridges";
    this.ceramicGeo = makeShoulderGeometry(spec);
    this.rivetGeo = makeRivetGeometry(spec);
    // Matches the exact warm stoneware Ceramic kit material used by every tile tray
    this.ceramicMat = kit.upgrade(
      new THREE.MeshStandardMaterial({
        name: "WeldCeramic",
        color: new THREE.Color("#EAE4D6"),
        metalness: 0,
        roughness: 0.62,
      }),
      { micro: "ceramic", grain: 0.30, grainRough: 0.24, mottle: 0.035, speck: 0.10 },
    );
    this.rivetMat = kit.upgrade(
      new THREE.MeshStandardMaterial({
        name: "WeldStaple",
        color: new THREE.Color("#B89558"),
        metalness: 0.88,
        roughness: 0.34,
      }),
      { area: 0.4, grain: 0.04, grainRough: 0.12, keySpec: 0.6 },
    );
  }

  set(seams: readonly WeldSeam[]): void {
    this.clearMeshes();
    if (!seams.length) return;
    const n = seams.length;
    const ceramic = new THREE.InstancedMesh(this.ceramicGeo, this.ceramicMat, n);
    const rivet = new THREE.InstancedMesh(this.rivetGeo, this.rivetMat, n);
    const m = new THREE.Matrix4();
    seams.forEach((s, i) => {
      m.makeRotationY(s.orientation === "vertical" ? Math.PI / 2 : 0).setPosition(s.x, 0, s.z);
      ceramic.setMatrixAt(i, m);
      rivet.setMatrixAt(i, m);
    });
    for (const mesh of [ceramic, rivet]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    ceramic.name = "WeldCeramic";
    rivet.name = "WeldStaples";
    this.group.add(ceramic, rivet);
    this.ceramicMesh = ceramic;
    this.rivetMesh = rivet;
  }

  private clearMeshes(): void {
    if (this.ceramicMesh) { this.group.remove(this.ceramicMesh); this.ceramicMesh.dispose(); this.ceramicMesh = null; }
    if (this.rivetMesh) { this.group.remove(this.rivetMesh); this.rivetMesh.dispose(); this.rivetMesh = null; }
  }

  dispose(): void {
    this.clearMeshes();
    this.ceramicGeo.dispose();
    this.rivetGeo.dispose();
    this.ceramicMat.dispose();
    this.rivetMat.dispose();
  }
}

/** Creates lightweight standalone weld bridge meshes for a thumbnail preview scene. */
export function buildThumbnailWeldMeshes(
  seams: readonly WeldSeam[],
  spec: KitSpec,
): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  if (!seams.length) return { group, dispose: () => {} };
  const cGeo = makeShoulderGeometry(spec);
  const rGeo = makeRivetGeometry(spec);
  const cMat = new THREE.MeshStandardMaterial({ color: new THREE.Color("#EAE4D6"), metalness: 0, roughness: 0.62 });
  const rMat = new THREE.MeshStandardMaterial({ color: new THREE.Color("#B89558"), metalness: 0.88, roughness: 0.34 });
  for (const s of seams) {
    const cm = new THREE.Mesh(cGeo, cMat);
    const rm = new THREE.Mesh(rGeo, rMat);
    const ry = s.orientation === "vertical" ? Math.PI / 2 : 0;
    cm.rotation.y = rm.rotation.y = ry;
    cm.position.set(s.x, 0, s.z);
    rm.position.set(s.x, 0, s.z);
    group.add(cm, rm);
  }
  return {
    group,
    dispose: () => {
      cGeo.dispose(); rGeo.dispose(); cMat.dispose(); rMat.dispose();
    },
  };
}
