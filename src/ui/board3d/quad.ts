// Full-screen passes of the pipeline: one shared triangle, plain shader materials.
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

export const QUAD_VS = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;

export type Uniforms = Record<string, THREE.IUniform>;

export const quadMaterial = (name: string, uniforms: Uniforms, fragmentShader: string): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ name, uniforms, vertexShader: QUAD_VS, fragmentShader, blending: THREE.NoBlending, depthTest: false, depthWrite: false, toneMapped: false });

export class QuadDrawer {
  private readonly quad = new FullScreenQuad();

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  draw(material: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.renderer.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(this.renderer);
  }

  dispose(): void {
    this.quad.dispose();
  }
}

export const hdrTarget = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
