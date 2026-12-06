// Bloom: a quarter-size pyramid, read straight from the scene target (Renderer v3).
//   prefilter  the scene straight down to a QUARTER of the frame. Every one of the 16 scene texels under a
//              bloom texel is read exactly once and thresholded on its own, so a two-pixel LED strip gives
//              all of its light whatever its position. No AO read.
//   down       5 bilinear taps a level (centre + four diagonals: a [1 3 3 1] filter), halving down to a few texels
//   up         4 bilinear taps a level (a quadratic B-spline), each level adding its own share on the way up
// The shares (`fit`) are fitted, level by level, to the five gaussians Renderer v2 summed: same energy, same
// widths. The result is ONE quarter-size texture the final composite reads with a single tap.
// Only what lies ABOVE the threshold passes, with a soft knee, so surfaces lit by the studio stay razor
// sharp and emitters carry the glow.
import * as THREE from "three";
import type { BloomSettings } from "./assets";
import { hdrTarget, quadMaterial } from "./quad";
import type { QuadDrawer } from "./quad";

const BLOOM_PASS = /* glsl */ `
  uniform float uThreshold, uKnee;
  vec3 above( vec3 c ) {
    c = clamp( c, 0.0, 48.0 );
    float v = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ), k = max( v - uThreshold, 0.0 );
    return c * ( k * k / ( ( k + uKnee ) * max( v, 1e-4 ) ) );
  }`;

/** What one level adds to the picture, as the sigma of a gaussian in frame pixels (a 1D simulation of this very chain). */
const SIGMA = [3.28, 6.54, 14.24, 29.03, 58.33, 116.8, 233.67, 467.38];
const MAX_LEVELS = 8;

export class BloomPyramid {
  enabled = true;
  levels = 2;
  /** UV scale of the composite's read (a frame that is not a multiple of 4: the last texel hangs over). */
  readonly uvScale = new THREE.Vector2(1, 1);
  readonly sizes: [number, number][] = [];
  private weights: number[] = [];
  private readonly down: THREE.WebGLRenderTarget[] = [];
  private readonly up: THREE.WebGLRenderTarget[] = [];
  private readonly prefilter: THREE.ShaderMaterial;
  private readonly downMaterial: THREE.ShaderMaterial;
  private readonly upFirst: THREE.ShaderMaterial;
  private readonly upRest: THREE.ShaderMaterial;

  constructor(sceneTexture: THREE.Texture, private readonly settings: BloomSettings) {
    this.prefilter = quadMaterial(
      "BloomPrefilter",
      { tScene: { value: sceneTexture }, uThreshold: { value: settings.threshold }, uKnee: { value: settings.knee }, uLast: { value: new THREE.Vector2() } },
      BLOOM_PASS + /* glsl */ `
    uniform sampler2D tScene;
    uniform vec2 uLast;
    void main() {
      vec3 sum = vec3( 0.0 );
      ivec2 at = ivec2( gl_FragCoord.xy ) * 4, last = ivec2( uLast );
      for ( int j = 0; j < 4; j ++ ) for ( int i = 0; i < 4; i ++ )
        sum += above( texelFetch( tScene, min( at + ivec2( i, j ), last ), 0 ).rgb );
      gl_FragColor = vec4( sum * 0.0625, 1.0 );
    }`,
    );
    this.downMaterial = quadMaterial(
      "BloomDown",
      { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } },
      /* glsl */ `
    uniform sampler2D tSrc;
    uniform vec2 uTexel;
    varying vec2 vUv;
    void main() {
      vec2 d = vec2( uTexel.x, - uTexel.y );
      gl_FragColor = vec4( 0.5 * texture2D( tSrc, vUv ).rgb + 0.125 * ( texture2D( tSrc, vUv + uTexel ).rgb + texture2D( tSrc, vUv - uTexel ).rgb
        + texture2D( tSrc, vUv + d ).rgb + texture2D( tSrc, vUv - d ).rgb ), 1.0 );
    }`,
    );
    this.upFirst = this.upMaterial(true);
    this.upRest = this.upMaterial(false);
  }

  /** The one texture the composite reads. */
  get texture(): THREE.Texture {
    return this.up[0].texture;
  }

  /** What the bloom sees (the thresholded quarter-size scene). */
  get brightTexture(): THREE.Texture {
    return this.down[0].texture;
  }

  // out = own share of this level + the coarser levels, magnified (uGain: the coarsest level's share, when tSrc is it)
  private upMaterial(first: boolean): THREE.ShaderMaterial {
    const m = quadMaterial(
      first ? "BloomUpFirst" : "BloomUp",
      { tSrc: { value: null }, tOwn: { value: null }, uTexel: { value: new THREE.Vector2() }, uOwnTexel: { value: new THREE.Vector2() }, uShare: { value: 1 }, uGain: { value: 1 } },
      /* glsl */ `
      uniform sampler2D tSrc, tOwn;
      uniform vec2 uTexel, uOwnTexel;
      uniform float uShare, uGain;
      varying vec2 vUv;
      vec3 four( sampler2D t, vec2 o ) {
        vec2 d = vec2( o.x, - o.y );
        return 0.25 * ( texture2D( t, vUv + o ).rgb + texture2D( t, vUv - o ).rgb + texture2D( t, vUv + d ).rgb + texture2D( t, vUv - d ).rgb );
      }
      void main() {
        #ifdef BLOOM_FIRST
          vec3 own = four( tOwn, uOwnTexel );            // the finest level, through a 3 x 3 tent: no blocks when magnified 4x
        #else
          vec3 own = texture2D( tOwn, vUv ).rgb;
        #endif
        gl_FragColor = vec4( uShare * own + uGain * four( tSrc, uTexel ), 1.0 );
      }`,
    );
    if (first) m.defines = { BLOOM_FIRST: "" };
    return m;
  }

  // Shares of the levels for a frame `long` pixels on its longer side. v2 summed five gaussians, each worth
  // 3 x strength x w(i); in frame pixels their sigmas were q x [2, 6.96, 19.9, 52, 128.3], q being the
  // size of a v2 bloom texel (2 px, more on a window past 1920: its chain was capped at 960). Each is
  // split over the two pyramid levels that bracket it so that energy and variance are kept.
  private fit(long: number): number[] {
    const q = Math.max(2, long / 960), S = SIGMA, n = this.levels, w = new Array<number>(n).fill(0);
    const { strength, radius } = this.settings;
    const mix = (f: number): number => f + (1.2 - 2 * f) * radius;
    for (const [sigma, f] of [[2, 1.0], [6.96, 0.8], [19.9, 0.6], [51.97, 0.4], [128.3, 0.2]]) {
      const t = sigma * q, g = 3 * strength * mix(f);
      let k = 0;
      while (k < n - 1 && S[k + 1] <= t) k++;
      if (k === n - 1 || t <= S[k]) { w[k] += g; continue; }
      const a = (S[k + 1] ** 2 - t * t) / (S[k + 1] ** 2 - S[k] ** 2);
      w[k] += g * a; w[k + 1] += g * (1 - a);
    }
    return w;
  }

  /** `width` x `height`: the frame (the pyramid starts at a quarter of it, whatever its size). */
  setSize(width: number, height: number): void {
    let w = Math.max(1, Math.ceil(width / 4)), h = Math.max(1, Math.ceil(height / 4));
    this.prefilter.uniforms.uLast.value.set(width - 1, height - 1);
    this.uvScale.set(width / (4 * w), height / (4 * h));
    // as many levels as the widest v2 gaussian needs, as long as there are texels to halve
    const widest = 128.3 * Math.max(2, Math.max(width, height) / 960);
    let n = 2;
    while (n < MAX_LEVELS && SIGMA[n - 1] < widest && Math.min(w, h) >> (n - 1) >= 1) n++;
    this.levels = n;
    for (let i = 0; i < n; i++) {
      this.sizes[i] = [w, h];
      (this.down[i] ||= hdrTarget()).setSize(w, h);
      if (i < n - 1) (this.up[i] ||= hdrTarget()).setSize(w, h);
      w = Math.max(1, Math.ceil(w / 2)); h = Math.max(1, Math.ceil(h / 2));
    }
    this.weights = this.fit(Math.max(width, height));
  }

  render(quad: QuadDrawer): void {
    quad.draw(this.prefilter, this.down[0]);
    const D = this.downMaterial.uniforms, n = this.levels;
    for (let i = 1; i < n; i++) {
      D.tSrc.value = this.down[i - 1].texture; D.uTexel.value.set(1 / this.sizes[i - 1][0], 1 / this.sizes[i - 1][1]);
      quad.draw(this.downMaterial, this.down[i]);
    }
    for (let i = n - 2; i >= 0; i--) {
      const m = i === 0 ? this.upFirst : this.upRest, U = m.uniforms, coarsest = i === n - 2;
      U.tSrc.value = (coarsest ? this.down[i + 1] : this.up[i + 1]).texture; U.uGain.value = coarsest ? this.weights[i + 1] : 1;
      U.uTexel.value.set(0.5 / this.sizes[i + 1][0], 0.5 / this.sizes[i + 1][1]);
      U.tOwn.value = this.down[i].texture; U.uOwnTexel.value.set(0.5 / this.sizes[i][0], 0.5 / this.sizes[i][1]); U.uShare.value = this.weights[i];
      quad.draw(m, this.up[i]);
    }
  }

  dispose(): void {
    for (const t of [...this.down, ...this.up]) t?.dispose();
    for (const m of [this.prefilter, this.downMaterial, this.upFirst, this.upRest]) m.dispose();
  }
}
