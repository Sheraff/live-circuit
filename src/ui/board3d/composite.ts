// The final composite: the ONLY full-screen draw after the scene, straight to the canvas.
// scene x mix(1, AO, intensity) (the arithmetic of GTAOPass's own blend) + bloom, then tone mapping + sRGB
// (three's own chunks: this material is drawn to the screen, so the renderer hands it its tone mapping and
// output colour space), then the photographic finish in display space: a delicate warm fall-off toward the
// corners of the frame and a triangular dither, so the long cream gradients cannot band. The scene's alpha
// is 1 everywhere except on a marble or a moving part (they write 0): those are not in the cached AO
// buffer, so the AO found at their pixels belongs to what is behind them and is skipped (uMask).
// FXAA (the default on a 2x display, where the scene target is then NOT multisampled): the edges are
// smoothed here, in the same draw. It is FXAA 3.11's console kernel (Timothy Lottes): four corner taps find
// an edge and its direction, a flat pixel leaves at once, an edge pixel takes four more taps along the edge.
// It runs on the HDR scene before AO and bloom, in a range-compressed copy (c / (1 + luma), undone after),
// so an edge between an LED at 6 and a shadow at 0.1 is blended the way the eye will see it tone-mapped.
import * as THREE from "three";
import type { VignetteSettings } from "./assets";
import { QUAD_VS } from "./quad";

export interface FinalUniforms {
  tScene: THREE.IUniform<THREE.Texture>;
  tAO: THREE.IUniform<THREE.Texture>;
  tBloom: THREE.IUniform<THREE.Texture | null>;
  uBloomUv: THREE.IUniform<THREE.Vector2>;
  uAO: THREE.IUniform<number>;
  uMask: THREE.IUniform<number>;
  uBloom: THREE.IUniform<number>;
  uFxaa: THREE.IUniform<number>;
  uPx: THREE.IUniform<THREE.Vector2>;
  uVig: THREE.IUniform<THREE.Vector3>;
  uTint: THREE.IUniform<THREE.Color>;
}

export function createFinalMaterial(sceneTexture: THREE.Texture, aoTexture: THREE.Texture, vignette: VignetteSettings, vignetteOn: boolean): { material: THREE.ShaderMaterial; uniforms: FinalUniforms } {
  const uniforms: FinalUniforms = {
    tScene: { value: sceneTexture },
    tAO: { value: aoTexture },
    tBloom: { value: null },
    uBloomUv: { value: new THREE.Vector2(1, 1) },
    uAO: { value: 0 },
    uMask: { value: 1 },
    uBloom: { value: 1 },
    uFxaa: { value: 0 },
    uPx: { value: new THREE.Vector2() },
    uVig: { value: new THREE.Vector3(vignette.inner, vignette.outer, vignetteOn ? vignette.strength : 0) },
    uTint: { value: new THREE.Color().setRGB(vignette.tint[0], vignette.tint[1], vignette.tint[2]) },
  };
  const material = new THREE.ShaderMaterial({
    name: "Final",
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader: QUAD_VS,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    fragmentShader: /* glsl */ `
    uniform sampler2D tScene, tAO, tBloom;
    uniform float uAO, uMask, uBloom, uFxaa;
    uniform vec2 uPx, uBloomUv;
    uniform vec3 uVig, uTint;
    varying vec2 vUv;
    const vec3 LUMA = vec3( 0.2126, 0.7152, 0.0722 );
    float hash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
    vec3 squash( vec2 uv ) { vec3 c = max( texture2D( tScene, uv ).rgb, 0.0 ); return c / ( 1.0 + dot( c, LUMA ) ); }
    float luma( vec3 c ) { return sqrt( dot( c, LUMA ) ); }                 // (of a squashed colour: about perceptual)
    void main() {
      vec4 scene = texture2D( tScene, vUv );
      if ( uFxaa > 0.5 ) {
        vec3 m = max( scene.rgb, 0.0 ); m /= 1.0 + dot( m, LUMA );
        float lM = luma( m ), lNw = luma( squash( vUv - 0.5 * uPx ) ), lSe = luma( squash( vUv + 0.5 * uPx ) );
        float lNe = luma( squash( vUv + vec2( 0.5, - 0.5 ) * uPx ) ), lSw = luma( squash( vUv + vec2( - 0.5, 0.5 ) * uPx ) );
        float lMin = min( lM, min( min( lNw, lNe ), min( lSw, lSe ) ) ), lMax = max( lM, max( max( lNw, lNe ), max( lSw, lSe ) ) );
        if ( lMax - lMin > max( 0.04, 0.125 * lMax ) ) {
          vec2 dir = vec2( ( lSw + lSe ) - ( lNw + lNe ), ( lNw + lSw ) - ( lNe + lSe ) );   // along the edge
          vec2 d1 = dir / max( length( dir ), 1e-5 );
          vec3 a = squash( vUv - 0.5 * d1 * uPx ) + squash( vUv + 0.5 * d1 * uPx );
          vec2 d2 = clamp( d1 / ( 8.0 * min( abs( d1.x ), abs( d1.y ) ) + 1e-5 ), - 2.0, 2.0 );
          vec3 b = 0.25 * ( a + squash( vUv - 2.0 * d2 * uPx ) + squash( vUv + 2.0 * d2 * uPx ) );
          float lB = luma( b );
          vec3 r = ( lB < lMin || lB > lMax ) ? 0.5 * a : b;
          scene.rgb = r / max( 1.0 - dot( r, LUMA ), 1e-3 );
        }
      }
      float k = uAO * mix( 1.0, clamp( scene.a, 0.0, 1.0 ), uMask );
      gl_FragColor = vec4( scene.rgb * mix( 1.0, texture2D( tAO, vUv ).r, k ) + uBloom * texture2D( tBloom, vUv * uBloomUv ).rgb, 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec4 c = gl_FragColor;
      vec2 p = ( vUv - 0.5 ) * 2.0;
      float v = smoothstep( uVig.x, uVig.y, length( p ) );
      c.rgb *= mix( vec3( 1.0 ), uTint, uVig.z * v * v );
      c.rgb += ( hash( gl_FragCoord.xy ) + hash( gl_FragCoord.xy + 71.7 ) - 1.0 ) / 255.0;
      gl_FragColor = vec4( c.rgb, 1.0 );
    }`,
  });
  return { material, uniforms };
}
