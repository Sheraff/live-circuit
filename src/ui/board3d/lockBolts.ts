// Bolted-down tiles: four dark-steel hex anchors on the corners of a locked tile's tray rim. Every bolt on
// the table is one instance of ONE mesh. They are static, solid hardware: in the shadow map and in the
// GTAO buffer like the trays they hold down (locking a tile is a layout change).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Kit } from "./kit";

const INSET = 0.05; // footprint edge -> bolt centre (the middle of the tray's chamfered corner)
const HEAD_R = 0.021, HEAD_H = 0.011, WASHER_R = 0.0275, WASHER_H = 0.003;

export class LockBolts {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.Material;

  constructor(kit: Kit) {
    const washer = new THREE.CylinderGeometry(WASHER_R, WASHER_R, WASHER_H, 20).translate(0, WASHER_H / 2, 0).toNonIndexed();
    // a hex head with flat faces and a small socket-less crown
    const head = new THREE.CylinderGeometry(HEAD_R * 0.9, HEAD_R, HEAD_H, 6).translate(0, WASHER_H + HEAD_H / 2, 0).toNonIndexed();
    head.computeVertexNormals();
    this.geometry = mergeGeometries([washer, head]);
    washer.dispose(); head.dispose();
    this.material = kit.upgrade(new THREE.MeshStandardMaterial({ name: "LockBolt", color: new THREE.Color("#3A3D44"), metalness: 1, roughness: 0.36 }));
    this.group.name = "LockBolts";
  }

  /** `rects`: the world footprint `[x0, x1, z0, z1]` of every locked tile; `y`: the top of the tray rim. */
  set(rects: readonly (readonly [number, number, number, number])[], y: number): void {
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.dispose(); this.mesh = null; }
    if (!rects.length) return;
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, rects.length * 4), m = new THREE.Matrix4();
    let i = 0;
    for (const [x0, x1, z0, z1] of rects) {
      for (const [x, z] of [[x0 + INSET, z0 + INSET], [x1 - INSET, z0 + INSET], [x1 - INSET, z1 - INSET], [x0 + INSET, z1 - INSET]]) {
        // (each head turned a little differently: bolts tightened by hand never line up)
        m.makeRotationY(((i * 2.399963) % 1.0472) - 0.5236).setPosition(x, y, z);
        mesh.setMatrixAt(i++, m);
      }
    }
    mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = "LockBolts";
    this.group.add(mesh);
    this.mesh = mesh;
  }

  get count(): number {
    return this.mesh ? this.mesh.count : 0;
  }

  dispose(): void {
    if (this.mesh) this.mesh.dispose();
    this.geometry.dispose(); this.material.dispose();
  }
}
