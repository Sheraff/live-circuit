// Shared look-dev kit for every block-game tile (Three.js r187).
//
//   createGrainTexture()        tiny procedural tileable grain, now only stretched into the lathe-brush streaks
//   createShieldMaterial(m)     the Aegis Clamp's energy pane: one alpha-blended layer with a Fresnel edge and
//                               HDR rims along its outline (material extras `shield`)
//   createGlassMaterial(m)      laboratory glass (the Combiner's tube, the Capacitor's dome): one blended layer,
//                               softbox reflections + a Fresnel rim over a clear middle (material extras `glass`)
//   createKit(...).upgrade(m)   turns a glTF material into its kit version, driven by the material `extras`
//                               written by blender/materials.py:
//                                 micro "ceramic|board|slate|metal"         -> which shared micro-surface texture
//                                                                             (assets/textures/micro_*.png)
//                                 grain / microScale / grainRough / mottle  -> tri-planar micro-surface
//                                 speck                                    -> the flecks baked in its alpha
//                                                                             (iron specks, fibres, mica glints)
//                                 coat / coatRough                         -> sealed-anodising clearcoat
//                                 spin                                     -> radial (lathe-turned) anisotropy
//                                 spinAxis [x, y, z]                       -> a point on that (vertical) lathe axis,
//                                                                             in the space of the node the material
//                                                                             is drawn on (default: its origin)
//                                 brush [relief, tiles/unit, tiles/turn, contrast]
//                                                                          -> visible lathe-brushed scratches
//                                                                             around the same axis
//                               Every one of these is a uniform of the kit shader (no #define per feature).
//                               It comes in two tiers: `base` for most of the frame (ceramic, board, slate,
//                               ground, shells: ONE texture read for the micro-surface and nothing about
//                               marbles), and `detail` for metals and for wound or lathe-brushed parts,
//                               which alone carry the marbles' mirror image and the three entries below
//                                 groove [r0, pitch, crown]                -> analytic, band-limited windings
//                                                                             (concentric, around the lathe axis)
//                                 wind [x0, pitch, crown]                  -> the same windings stacked along one
//                                                                             object-space axis (a band wound
//                                                                             across an arch), windAxis [x, y, z]
//                                 under  "#hex"                            -> what the part sits on: tints the
//                                                                             downward half of its reflections
//                                 vignette [cx, cz, hx, hz, width, amount] -> soft edge burn on a slab (object space)
//                                 fade width                               -> the near ground fades its extras out
//                                                                             along its rim (uKitFade), where the
//                                                                             flat far ground takes over
//                                 gleam false                              -> a metal that must not mirror marbles
//                                 ao / aoOpen                              -> baked-AO strength; aoOpen frees the
//                                                                             upward reflections of convex parts
//                                 env / area / keySpec                     -> per-material studio balance:
//                                                                             environment gain, key softbox size,
//                                                                             key specular gain
//                               and gives every material a softbox-sized key highlight plus the multi-scale
//                               occlusion model (multi-bounce AO, crevice shadowing of the key, warm bounce)
//   createMarbleDecals(...)     what a marble does to its surroundings (soft key shadow with a golden focused
//                               core, contact occlusion, its own warm light, the seat shade in a dish): two
//                               instanced quads per marble, drawn over the finished static picture. No material
//                               loops over marbles any more, so there is no limit on how many there are
//
// Blender is Z-up, glTF/Three is Y-up: blender (x, y, z) -> three (x, z, -y).
import * as THREE from "three";

export const b2t = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, z, -y);

export type U<T> = { value: T };
type ShaderParams = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Material extras written by blender/materials.py (glTF `extras` -> `material.userData`), plus overrides. */
export interface KitExtras {
  micro?: MicroFamily;
  grain?: number;
  microScale?: number;
  grainRough?: number;
  mottle?: number;
  speck?: number;
  coat?: number;
  coatRough?: number;
  spin?: number;
  spinAxis?: readonly number[] | THREE.Vector3;
  brush?: readonly number[];
  groove?: readonly number[];
  grooveTilt?: number;
  grooveLine?: number;
  wind?: readonly number[];
  windAxis?: readonly number[];
  windTilt?: number;
  windLine?: number;
  under?: string;
  underAmount?: number;
  vignette?: readonly number[];
  fade?: number;
  gleam?: boolean;
  ao?: number;
  aoOpen?: number;
  env?: number;
  area?: number;
  keySpec?: number;
  /** false: a surface no moving part can shade */
  movers?: boolean;
  /** true: a part that moves (not in the cached GTAO buffer) */
  live?: boolean;
  shield?: readonly number[];
  glass?: readonly number[];
  streak?: readonly number[];
  energy?: readonly number[];
  layer?: number;
  opacity?: number;
  roughness?: number;
}

/** Look-dev numbers of the occlusion model and of the marbles' decals (studio_rig.json `look`). */
export interface KitLook {
  creviceKnee?: number;
  creviceKey?: number;
  warmGain?: number;
  multiBounce?: number;
  warmColor?: readonly number[];
  moverShadow?: number;
  moverContact?: number;
  moverBias?: number;
  moverReach?: number;
  orbMirror?: number;
  orbBody?: readonly number[];
  orbContact?: number;
  orbPenumbra?: number;
  orbShadow?: number;
  orbPool?: number;
  seatShade?: number;
  seatTight?: number;
  orbPoolColor?: readonly number[];
  orbDirect?: number;
  orbLight?: number;
  orbGleam?: number;
}

export type MicroFamily = "ceramic" | "board" | "slate" | "metal";
export type MicroTextures = Partial<Record<MicroFamily, THREE.Texture>>;

export interface ShieldUniforms {
  uShield: U<THREE.Vector4>;
  uShieldDim: U<THREE.Vector3>;
  uShieldT: U<number>;
  uShieldFizz: U<number>;
}

export interface GlassUniforms {
  uGlass: U<THREE.Vector4>;
  uGlassStreak: U<THREE.Vector4>;
  uGlassKey: U<THREE.Vector3>;
  uGlassGlow: U<THREE.Vector4>;
}

export interface EnergyUniforms {
  uEnergyCover: U<THREE.Vector2>;
  uEnergyHeat: U<number>;
  uEnergy: U<THREE.Vector4>;
  uEnergyFlow: U<THREE.Vector4>;
  uEnergyAt: U<THREE.Vector3>;
  uEnergyAxis: U<THREE.Vector3>;
  uEnergyT: U<THREE.Vector3>;
  uEnergyB: U<THREE.Vector3>;
  uEnergyHot: U<THREE.Color>;
  uEnergyRamp: U<THREE.Vector3>;
}

export interface EnergyMaterialData {
  fx: EnergyUniforms;
  setAxis: (axis: THREE.Vector3, at?: THREE.Vector3) => void;
}

export interface KitMoverUniforms {
  uKitMov: U<THREE.Texture | null>;
  uKitMovMat: U<THREE.Matrix4>;
  uKitMovP: U<THREE.Vector4>;
}

export interface KitGleamUniforms {
  uKitGleam: U<THREE.Texture | null>;
  uKitGleamGrid: U<THREE.Vector4>;
  uKitOrbBody: U<THREE.Color>;
  uKitKeyW: U<THREE.Vector3>;
  uKitPool: U<THREE.Color>;
  uKitOrbMix: U<THREE.Vector3>;
  uKitOrbP: U<THREE.Vector4>;
}

/** Every uniform of the kit shader, as held in `material.userData.kit`. */
export interface KitUniforms extends KitMoverUniforms, KitGleamUniforms {
  uKitBrushTex: U<THREE.Texture>;
  uKitArea: U<number>;
  uKitAO: U<THREE.Vector4>;
  uKitWarm: U<THREE.Color>;
  uKitAlpha: U<number>;
  uKitGrain: U<THREE.Texture>;
  uKitGrainOn: U<number>;
  uKitGrainP: U<THREE.Vector4>;
  uKitSpeck: U<number>;
  uKitSpinAxis: U<THREE.Vector3>;
  uKitGlow: U<THREE.Vector4>;
  uKitGlowColor: U<THREE.Color>;
  uKitOcc: U<THREE.Vector4>;
  uKitOccTint: U<THREE.Color>;
  uKitAoOpen: U<number>;
  uKitKeySpec: U<number>;
  uKitGroove: U<THREE.Vector4>;
  uKitGrooveMode: U<number>;
  uKitWindAxis: U<THREE.Vector3>;
  uKitBrush: U<THREE.Vector4>;
  uKitUnder: U<THREE.Vector4>;
  uKitVigA: U<THREE.Vector4>;
  uKitVigB: U<THREE.Vector2>;
  uKitFade: U<THREE.Vector4>;
  uKitFadeW: U<number>;
}

export type KitMaterial = THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;

/** The kit uniforms of an upgraded material (`createKit().upgrade()`). */
export const kitUniforms = (m: THREE.Material): KitUniforms => m.userData.kit as KitUniforms;
export const shieldUniforms = (m: THREE.Material): ShieldUniforms => m.userData.shield as ShieldUniforms;
export const glassUniforms = (m: THREE.Material): GlassUniforms => m.userData.lab as GlassUniforms;
export const energyData = (m: THREE.Material): EnergyMaterialData => m.userData as EnergyMaterialData;

const vec3Of = (a: readonly number[]): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);
const colorOf = (a: readonly number[]): THREE.Color => new THREE.Color().setRGB(a[0], a[1], a[2]);

// ---------------------------------------------------------------------------------------------
// micro-grain: one 128x128 RGBA8 texture shared by all materials
//   R,G  slope of the fine height field (d/du, d/dv)      -> micro normal
//   B    fine height                                       -> roughness break-up / pore tint
//   A    low-frequency cloud                               -> stoneware / travertine mottle
// ---------------------------------------------------------------------------------------------
export function createGrainTexture(size = 128, seed = 1337): THREE.DataTexture {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const N = size, wrap = (i: number): number => (i + N) % N;
  const white = () => Float32Array.from({ length: N * N }, rnd);
  const blur = (src: Float32Array, radius: number): Float32Array => {                      // separable periodic box blur x3 ~ gaussian
    let a = Float32Array.from(src), b = new Float32Array(N * N);
    for (let pass = 0; pass < 3; pass++) {
      for (const horizontal of [true, false]) {
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          let acc = 0;
          for (let k = -radius; k <= radius; k++) acc += horizontal ? a[y * N + wrap(x + k)] : a[wrap(y + k) * N + x];
          b[y * N + x] = acc / (2 * radius + 1);
        }
        [a, b] = [b, a];
      }
    }
    return a;
  };
  const normalize = (a: Float32Array): Float32Array => {
    let mean = 0; for (const v of a) mean += v; mean /= a.length;
    let sd = 0; for (const v of a) sd += (v - mean) ** 2; sd = Math.sqrt(sd / a.length) || 1;
    return a.map((v) => (v - mean) / sd);
  };
  const fine = normalize(blur(white(), 1)), mid = normalize(blur(white(), 3)), low = normalize(blur(white(), 9));
  const h = new Float32Array(N * N);
  for (let i = 0; i < h.length; i++) h[i] = 0.90 * fine[i] + 0.28 * mid[i];
  const hn = normalize(h);
  const data = new Uint8Array(N * N * 4);
  const q = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const dx = (hn[y * N + wrap(x + 1)] - hn[y * N + wrap(x - 1)]) * 0.5;
    const dy = (hn[wrap(y + 1) * N + x] - hn[wrap(y - 1) * N + x]) * 0.5;
    data[i * 4] = q(0.5 + dx * 0.42);
    data[i * 4 + 1] = q(0.5 + dy * 0.42);
    data[i * 4 + 2] = q(0.5 + hn[i] * 0.17);
    data[i * 4 + 3] = q(0.5 + low[i] * 0.19);
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------------------------
// energy pane (material extras `shield` = [rim width, rim gain, fresnel gain]): the Aegis Clamp's shield
// ---------------------------------------------------------------------------------------------
// One alpha-blended layer, drawn once: no transmission pass, no second scene render, no depth write.
//   body   the glTF tint at the glTF opacity, lit like any dielectric (so it reads as ice, not as a decal)
//   glass  the studio's softboxes mirrored at full strength (a pane of glass keeps its reflections however
//          clear it is): specular is added on top of the blend, not faded with it
//   light  the emissive colour, strongest in a rim along the pane's own outline (a rectangle with its two
//          top corners cut, from the tile's anchors) and at grazing angles (Fresnel). The rim is HDR: it
//          is what the bloom picks up.
// Output is premultiplied (ONE, ONE_MINUS_SRC_ALPHA); the target's alpha is left alone, because the AO
// composite reads it as "a marble is here" (main.js). userData.shield holds the uniforms:
//   uShield     rim width, rim gain, fresnel gain, level (0 = off .. 1 = up; above 1 while it flares)
//   uShieldDim  half width, height, corner chamfer of the pane, in its own space (its origin is the
//               middle of its base)
//   uShieldT    seconds, for the slow shimmer that climbs the pane
export function createShieldMaterial(
  src: THREE.MeshStandardMaterial,
  { env = null, envIntensity = 1, overrides = {} }: { env?: THREE.Texture | null; envIntensity?: number; overrides?: KitExtras } = {},
): THREE.MeshStandardMaterial {
  const k: KitExtras = { ...((src.userData || {}) as KitExtras), ...overrides }, sh = k.shield || [0.014, 3.0, 1.4];
  const m = new THREE.MeshStandardMaterial({
    name: src.name, color: src.color, metalness: 0, roughness: src.roughness, envMap: env, envMapIntensity: envIntensity,
    emissive: src.emissive, emissiveIntensity: src.emissiveIntensity, opacity: k.opacity ?? src.opacity,
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const u: ShieldUniforms = {
    uShield: { value: new THREE.Vector4(sh[0], sh[1], sh[2], 1) },
    uShieldDim: { value: new THREE.Vector3(0.28, 0.1, 0.02) },
    uShieldT: { value: 0 },
    uShieldFizz: { value: 1 },   // 0 = not there .. 1 = fully formed: the plasma fizzles in and out, cell by cell
  };
  m.userData = { ...src.userData, shield: u };
  m.onBeforeCompile = (shader: ShaderParams) => {
    Object.assign(shader.uniforms, u);
    let vs = shader.vertexShader, fs = shader.fragmentShader;
    vs = inject(vs, '#include <common>', 'varying vec3 vShieldPos;');
    vs = inject(vs, '#include <begin_vertex>', 'vShieldPos = position;');
    fs = inject(fs, '#include <common>', 'varying vec3 vShieldPos;\nuniform vec4 uShield;\nuniform vec3 uShieldDim;\nuniform float uShieldT;\nuniform float uShieldFizz;\nfloat kShieldHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }');
    fs = inject(fs, '#include <opaque_fragment>', /* glsl */`
    {
      // distance to the outline, inside the pane's own plane (y up, z across)
      float kSide = uShieldDim.x - abs( vShieldPos.z ), kTop = uShieldDim.y - vShieldPos.y;
      float kCut = ( kSide + kTop - uShieldDim.z ) * 0.70710678;
      float kW = uShield.x, kUp = clamp( vShieldPos.y / uShieldDim.y, 0.0, 1.0 );
      float kRim = max( exp( - max( min( kTop, kCut ), 0.0 ) / kW ), exp( - max( vShieldPos.y, 0.0 ) / ( 1.4 * kW ) ) ) + 0.45 * exp( - max( kSide, 0.0 ) / kW );
      float kFres = pow( 1.0 - saturate( abs( dot( normal, geometryViewDir ) ) ), 3.0 );
      // the light wells up from the emitter slot and thins toward the top; a slow shimmer climbs it
      float kBody = mix( 1.0, 0.42, smoothstep( 0.0, 0.85, kUp ) ) * ( 0.93 + 0.07 * sin( vShieldPos.y * 150.0 - uShieldT * 4.0 ) );
      float kLvl = uShield.w;
      float kA = clamp( diffuseColor.a * min( kLvl, 1.0 ) * ( 0.70 + 0.55 * kBody ) + 0.45 * kFres * min( kLvl, 1.0 ), 0.0, 0.92 );
      vec3 kGlow = totalEmissiveRadiance * kLvl * ( 0.55 * kBody + uShield.y * kRim + uShield.z * kFres );
      vec3 kSpec = ( reflectedLight.directSpecular + reflectedLight.indirectSpecular ) * min( kLvl, 1.0 );
      // fizzle: the sheet forms and dies in flickering cells (two scales of them), bright where it is tearing
      float kN = 0.62 * kShieldHash( floor( vShieldPos.zy * 120.0 ) + floor( uShieldT * 26.0 ) * 7.0 )
               + 0.38 * kShieldHash( floor( vShieldPos.zy * vec2( 22.0, 34.0 ) ) + floor( uShieldT * 12.0 ) * 3.0 );
      float kOn = smoothstep( kN - 0.07, kN + 0.07, uShieldFizz * 1.16 - 0.08 );
      float kTear = ( 1.0 - abs( 2.0 * kOn - 1.0 ) ) + 0.6 * kOn * ( 1.0 - uShieldFizz );
      kA *= kOn;
      kGlow = kGlow * kOn + totalEmissiveRadiance * 1.6 * kTear * step( uShieldFizz, 0.995 );
      gl_FragColor = vec4( ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * kA + kSpec * kOn + kGlow, kA );
    }`, 'replace');
    shader.vertexShader = vs; shader.fragmentShader = fs;
  };
  m.customProgramCacheKey = () => 'kit:shield';
  return m;
}

// ---------------------------------------------------------------------------------------------
// laboratory glass: the Combiner's mixing tube, the Capacitor's dome. Material extras
//   glass  = [opacity face-on, opacity at the rim, rim exponent, environment gain]
//   streak = [gain, half angle (degrees), feather (degrees), environment kept face-on (0 .. 1)]
// ---------------------------------------------------------------------------------------------
// Clear borosilicate as ONE blended layer, drawn once after the marbles and whatever else glows inside it: no
// transmission pass, no second scene render, no depth write, nothing to sort (the two walls of a tube or a
// dome are one mesh, front faces only: the near wall's outside and the far wall's inside).
//   streak  the key softbox, mirrored: an analytic, hard-edged window of light (the reflected view ray within
//           `half angle` of the key direction). On a tube it is one crisp white line along it, on a dome one
//           bright window. It is the same softbox the HDR holds, drawn sharp instead of through the PMREM
//   rim     where the wall is seen along its length (Fresnel) the studio is mirrored at full strength and the
//           wall itself shows, a little opaque and grey-green: the silhouette of the glass. Face-on only
//           `environment kept` of the mirrored studio is left and the wall is all but invisible, so an orb or
//           a vortex inside reads at full strength instead of under a veil of softbox
//   glow    uGlassGlow (rgb, level): the light of what is inside, caught in the wall, strongest at the rim.
//           The tile's controller sets it (a fusion flash, a charging vortex)
// Rim reflections are ADDED on top of the blend: a clear wall keeps them however little of it there is to see.
// The streak instead COVERS what lies behind it (it raises alpha, gain <= 1): added over a bright orb it would
// sum past the bloom threshold and the bloom would wash the whole orb pale.
// Output is premultiplied (ONE, ONE_MINUS_SRC_ALPHA); the target's alpha is left alone (see the shield).
export function createGlassMaterial(
  src: THREE.MeshStandardMaterial,
  { env = null, envIntensity = 1, keyDir = new THREE.Vector3(0, 1, 0), overrides = {} }: { env?: THREE.Texture | null; envIntensity?: number; keyDir?: THREE.Vector3; overrides?: KitExtras } = {},
): THREE.MeshStandardMaterial {
  const k: KitExtras = { ...((src.userData || {}) as KitExtras), ...overrides }, g = k.glass || [0.04, 0.72, 2.4, 1.5], sk = k.streak || [0.95, 8.5, 1.5, 0.02];
  const rad = THREE.MathUtils.degToRad;
  const m = new THREE.MeshStandardMaterial({
    name: src.name, color: src.color, metalness: 0, roughness: k.roughness ?? src.roughness, envMap: env, envMapIntensity: envIntensity,
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const u: GlassUniforms = {
    uGlass: { value: new THREE.Vector4(g[0], g[1], g[2], g[3]) },
    uGlassStreak: { value: new THREE.Vector4(sk[0], Math.cos(rad(sk[1] + sk[2])), Math.cos(rad(Math.max(sk[1] - sk[2], 0))), sk[3]) },   // gain, cos(outer), cos(inner), face-on environment
    uGlassKey: { value: keyDir.clone().normalize() },          // toward the key softbox (world space)
    uGlassGlow: { value: new THREE.Vector4(1.0, 0.62, 0.22, 0) },
  };
  m.userData = { ...src.userData, lab: u };
  m.onBeforeCompile = (shader: ShaderParams) => {
    Object.assign(shader.uniforms, u);
    let fs = shader.fragmentShader;
    fs = inject(fs, '#include <common>', 'uniform vec4 uGlass;\nuniform vec4 uGlassStreak;\nuniform vec3 uGlassKey;\nuniform vec4 uGlassGlow;');
    fs = inject(fs, '#include <opaque_fragment>', /* glsl */`
    {
      float kNV = saturate( abs( dot( normal, geometryViewDir ) ) );
      float kFres = pow( 1.0 - kNV, uGlass.z );
      float kA = mix( uGlass.x, uGlass.y, kFres );
      vec3 kBody = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * mix( 1.0, 0.45, kFres );   // the edge of the wall is the darker line a real one shows
      // the studio, mirrored: all of it at the rim, a remnant face-on
      vec3 kEnv = reflectedLight.indirectSpecular * uGlass.w * mix( uGlassStreak.w, 1.0, pow( 1.0 - kNV, 3.0 ) );
      // the key softbox: a hard-edged window (view space)
      vec3 kR = reflect( - geometryViewDir, normal );
      float kKey = smoothstep( uGlassStreak.y, uGlassStreak.z, dot( kR, normalize( ( viewMatrix * vec4( uGlassKey, 0.0 ) ).xyz ) ) );
      vec3 kGlow = uGlassGlow.rgb * uGlassGlow.w * ( 0.10 + 0.90 * kFres );
      float kS = min( uGlassStreak.x * kKey, 1.0 );   // the streak COVERS what is behind it (alpha), so it never sums into HDR over a bright orb: no bloom veil
      gl_FragColor = vec4( kBody * kA + kEnv + vec3( kS ) + kGlow, min( kA + kS, 1.0 ) );
    }`, 'replace');
    shader.fragmentShader = fs;
  };
  m.customProgramCacheKey = () => 'kit:glass';
  return m;
}

// ---------------------------------------------------------------------------------------------
// light with no body: the Capacitor's vortex motes & haze, the Combiner's plasma column & haze.
// Material extras:
//   energy = [softness, bands round the axis, twist (rad/unit), depth of bands, cover, hot-core gain]
// ---------------------------------------------------------------------------------------------
export function createEnergyMaterial(
  src: THREE.MeshStandardMaterial,
  { axis = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), overrides = {} }: { axis?: THREE.Vector3; at?: THREE.Vector3; overrides?: KitExtras } = {},
): THREE.MeshBasicMaterial {
  const k: KitExtras = { ...((src.userData || {}) as KitExtras), ...overrides }, e = k.energy || [1.8, 3, 12, 0.6, 0.9, 0.6];
  const m = new THREE.MeshBasicMaterial({
    name: src.name, color: new THREE.Color(1.0, 0.30, 0.014), transparent: true, depthWrite: false, side: THREE.FrontSide, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const u: EnergyUniforms = {
    uEnergyCover: { value: new THREE.Vector2(e[4] ?? 0.9, e[5] ?? 0.6) },
    uEnergyHeat: { value: 0 },
    uEnergy: { value: new THREE.Vector4(e[0], Math.round(e[1]), e[2], e[3]) },
    uEnergyFlow: { value: new THREE.Vector4(0, 1e3, 0.05, 0) }, // phase, fill, feather of the fill, level
    uEnergyAt: { value: at.clone() },
    uEnergyAxis: { value: axis.clone().normalize() },
    uEnergyT: { value: new THREE.Vector3() },
    uEnergyB: { value: new THREE.Vector3() },
    uEnergyHot: { value: new THREE.Color(1.0, 0.75, 0.30) },
    uEnergyRamp: { value: new THREE.Vector3(0.85, 1.05, 0.9) },
  };
  const setAxis = (ax: THREE.Vector3, o?: THREE.Vector3): void => {
    u.uEnergyAxis.value.copy(ax).normalize();
    if (o) u.uEnergyAt.value.copy(o);
    const ref = Math.abs(u.uEnergyAxis.value.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    u.uEnergyT.value.crossVectors(ref, u.uEnergyAxis.value).normalize();
    u.uEnergyB.value.crossVectors(u.uEnergyAxis.value, u.uEnergyT.value);
  };
  setAxis(axis, at);
  m.userData = { ...src.userData, fx: u, setAxis };
  m.onBeforeCompile = (shader: ShaderParams) => {
    Object.assign(shader.uniforms, u);
    let vs = shader.vertexShader, fs = shader.fragmentShader;
    vs = inject(vs, '#include <common>', 'varying vec3 kEP;\nvarying vec3 kEN;\nvarying vec3 kEV;');
    vs = inject(vs, '#include <project_vertex>', 'kEP = position;\n#ifdef USE_INSTANCING\n  mat3 kIM = mat3( instanceMatrix );\n  kEN = normalize( normalMatrix * ( kIM * ( normal / vec3( dot( kIM[ 0 ], kIM[ 0 ] ), dot( kIM[ 1 ], kIM[ 1 ] ), dot( kIM[ 2 ], kIM[ 2 ] ) ) ) ) );\n#else\n  kEN = normalize( normalMatrix * normal );\n#endif\nkEV = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( - mvPosition.xyz );');
    fs = inject(fs, '#include <common>', 'varying vec3 kEP;\nvarying vec3 kEN;\nvarying vec3 kEV;\nuniform vec4 uEnergy;\nuniform vec4 uEnergyFlow;\nuniform vec3 uEnergyAt;\nuniform vec3 uEnergyAxis;\nuniform vec3 uEnergyT;\nuniform vec3 uEnergyB;\nuniform vec3 uEnergyHot;\nuniform vec2 uEnergyCover;\nuniform float uEnergyHeat;\nuniform vec3 uEnergyRamp;');
    fs = inject(fs, '#include <opaque_fragment>', /* glsl */`
    {
      vec3 kD = kEP - uEnergyAt;
      float kAlong = dot( kD, uEnergyAxis );
      vec3 kR = kD - kAlong * uEnergyAxis;
      float kSoft = pow( abs( dot( normalize( kEN ), normalize( kEV ) ) ), uEnergy.x );
      float kTh = atan( dot( kR, uEnergyB ), dot( kR, uEnergyT ) );
      float kB1 = 0.5 + 0.5 * sin( uEnergy.y * kTh + uEnergy.z * kAlong + uEnergyFlow.x );
      float kB2 = 0.5 + 0.5 * sin( - ( uEnergy.y + 1.0 ) * kTh + 1.7 * uEnergy.z * kAlong - 1.31 * uEnergyFlow.x );
      float kBand = mix( 1.0, ( 0.20 + 1.60 * kB1 * kB1 ) * ( 0.55 + 0.45 * kB2 ), uEnergy.w );
      float kFill = 1.0 - smoothstep( uEnergyFlow.y - uEnergyFlow.z, uEnergyFlow.y, abs( kAlong ) );
      float kI = uEnergyFlow.w * kSoft * kBand * kFill;
      float kA = saturate( uEnergyCover.x * kI );
      vec3 kCol = mix( diffuseColor.rgb * vec3( 0.72, 0.36, 0.30 ), diffuseColor.rgb, smoothstep( 0.15, uEnergyRamp.x, kI ) );
      float kHot = smoothstep( uEnergyRamp.y, uEnergyRamp.y + uEnergyRamp.z, kI );
      gl_FragColor = vec4( kCol * kA + uEnergyHot * ( uEnergyCover.y * kHot + 1.9 * uEnergyHeat * kA ), kA );
    }`, 'replace');
    shader.vertexShader = vs; shader.fragmentShader = fs;
  };
  m.customProgramCacheKey = () => 'kit:energy';
  return m;
}

// ---------------------------------------------------------------------------------------------
// material upgrade
// ---------------------------------------------------------------------------------------------
// ONE shader per kind of three.js material, not one per combination of extras. Every kit feature is
// switched by a uniform, so the only things that still make a new program are three's own:
//   standard + AO atlas (tile parts)   standard, no atlas (board, ground)
//   physical + anisotropy (spun)       physical + clearcoat (anodised)        (x instanced, where used)
// and the tier: KIT_DETAIL adds the marbles' mirror image (metals), the windings and the lathe brush (ten
// reads with explicit gradients). Everything else is the base tier, which has none of it, no loop and
// one micro-surface read. (Renderer v2 compiled all of it into every tile's shader; before that it
// was one program per set of #defines: 16 on the 3x3 board.)
const VERT_PARS = /* glsl */`
varying vec3 vKitPos;
varying vec3 vKitNrm;
varying vec3 vKitWPos;
flat varying mat3 vKitNM;     // object-space direction -> view space (with the instance's own turn, when instanced)
`;
const VERT_MAIN = /* glsl */`
vKitPos = position; vKitNrm = normal;
#ifdef USE_INSTANCING
  vKitWPos = ( modelMatrix * instanceMatrix * vec4( position, 1.0 ) ).xyz;
  vKitNM = normalMatrix * mat3( instanceMatrix );
#else
  vKitWPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  vKitNM = normalMatrix;
#endif
`;
const FRAG_PARS = /* glsl */`
varying vec3 vKitPos;
varying vec3 vKitNrm;
varying vec3 vKitWPos;
flat varying mat3 vKitNM;
uniform sampler2D uKitGrain;  // the material's micro-surface: RG slope, B satin mask, A albedo clouds + flecks
uniform vec4 uKitGrainP;      // normal strength, tiles per unit, roughness break-up, mottle
uniform float uKitGrainOn;    // 1: the micro-surface is sampled at all
uniform float uKitSpeck;      // strength of the flecks in the micro texture's alpha
uniform vec3 uKitSpinAxis;    // a point on the (vertical) lathe axis, object space
uniform float uKitArea;       // softbox size of the key light (added to GGX alpha)
uniform vec4 uKitGlow;        // xz centre (object space), 1/(2 sigma^2), amount
uniform vec3 uKitGlowColor;
uniform vec4 uKitOcc;         // xz centre (object space), 1/(2 sigma^2), amount: soft contact occlusion
uniform vec3 uKitOccTint;     // what the occluder leaves behind (a seated amber orb shades its cup amber, not grey)
uniform float uKitAoOpen;     // convex parts: reflections that leave upward are not occluded by what the part rests on
uniform float uKitKeySpec;    // key-light specular gain (metals already mirror the key softbox in the tent)
#ifdef KIT_DETAIL
uniform sampler2D uKitBrushTex;
uniform vec4 uKitGroove;      // r0 (or x0), pitch, flank tilt, cavity darkening
uniform float uKitGrooveMode; // 0: none, 1: wound around the lathe axis, 2: stacked along uKitWindAxis
uniform vec3 uKitWindAxis;    // object-space axis the turns of a wound band stack along
uniform vec4 uKitBrush;       // scratch relief, tiles per unit across the scratches, tiles per turn, tone contrast
float kitSawI( float p ) { float f = fract( p ); return f * f - f; }                 // integral of 2 fract(p) - 1
float kitPulseI( float q, float e ) { return floor( q ) * 2.0 * e + clamp( fract( q ) - ( 0.5 - e ), 0.0, 2.0 * e ); }
#endif
uniform vec4 uKitUnder;       // rgb: what the part rests on, a: amount
uniform vec4 uKitVigA;        // slab centre xz, half extents xz
uniform vec2 uKitVigB;        // width, amount
uniform vec4 uKitFade;        // centre xy, half extents xy of a plane in its own XY (the near ground)
uniform float uKitFadeW;      // ... and the width of the band along its rim over which the extras fade out (0: no fade)
uniform vec4 uKitAO;          // crevice knee, key shadowing by crevices, warm bounce gain, multi-bounce amount
uniform vec3 uKitWarm;        // colour of the light bounced off nearby copper / brass
uniform float uKitAlpha;      // written to the target's alpha: 0 = "not in the cached GTAO buffer" (a moving part)
uniform sampler2D uKitMov;    // moving parts seen from the key: r = blurred coverage, g = blurred coverage x height
uniform mat4 uKitMovMat;      // world -> that map
uniform vec4 uKitMovP;        // key shadow depth, ambient (contact) shade, height bias, contact fall-off height
#ifdef KIT_DETAIL
// Metals mirror the marbles. Which marbles: a small grid over the board holds, per cell, the two nearest
// ones (createMarbleDecals fills it every frame), so a pixel reads its two and never loops over them all.
uniform highp sampler2D uKitGleam;  // per cell and slot, two texels: world position + radius | light rgb + grounding
uniform vec4 uKitGleamGrid;   // world xz of the grid's corner, cells per unit, gain of the mirrored marble
uniform vec3 uKitOrbBody;     // the lit amber body, as a metal mirrors it
uniform vec3 uKitKeyW;        // world, toward the key softbox
uniform vec3 uKitPool;        // colour of the light the ball focuses
uniform vec3 uKitOrbMix;      // the decals' mix (key share, light gain, gleam)
uniform vec4 uKitOrbP;        // the decals' contact occlusion, penumbra slope, key-shadow depth, pool gain
void kitGleam( ivec2 kAt, vec3 kP, vec3 kNw, vec3 kRw, float kA2, inout vec3 kS, inout vec3 kM ) {
  vec4 kO = texelFetch( uKitGleam, kAt, 0 );
  vec3 kOc = kO.xyz - kP;
  float kR = kO.w, kD2 = dot( kOc, kOc );
  if ( kR <= 0.0 || kD2 >= 200.0 * kR * kR ) return;
  vec4 kOg = texelFetch( uKitGleam, kAt + ivec2( 1, 0 ), 0 );
  float kD = sqrt( kD2 ), kTr = dot( kOc, kRw );
  if ( kTr > 0.0 ) {
    // the ball seen in the metal: a disc around the mirror direction that widens with roughness and distance
    float kCone = kR + kA2 * kTr * 1.6;
    kS += ( 1.0 - smoothstep( 120.0, 200.0, kD2 / ( kR * kR ) ) ) * ( uKitOrbBody * kOg.a + kOg.rgb * 2.5 ) * ( kR * kR / ( kCone * kCone ) )
      * ( 1.0 - smoothstep( 0.55 * kCone, 1.25 * kCone, length( kOc - kTr * kRw ) ) );
  }
  // ... and what this marble's decal is about to multiply this very pixel by (the same arithmetic as in
  // createMarbleDecals): the mirror image is divided by it, so the decal's shade does not dim it
  float kExt = KIT_DECAL_REACH * kR;
  if ( kD < kExt ) {
    float kNear = kR * kR / max( kD2, kR * kR ), kForm = kNear * clamp( dot( kNw, kOc ) / max( kD, 1e-5 ) * 0.8 + 0.2, 0.0, 1.0 );
    float kSh = 1.0, kPl = 0.0, kT = dot( kOc, uKitKeyW ), kLit = dot( kNw, uKitKeyW );
    if ( kT > 0.0 ) {
      float kDl = length( kOc - kT * uKitKeyW ), kPen = uKitOrbP.y * kT + 0.003;
      kSh = 1.0 - uKitOrbP.z * kOg.a * ( 1.0 - smoothstep( kR - kPen, kR + kPen, kDl ) ) * min( 1.0, kR / ( 0.35 * kR + kPen ) );
      kPl = kOg.a * exp( - kDl * kDl / ( 0.16 * kR * kR ) ) * smoothstep( 4.5 * kR, 1.4 * kR, kT ) * smoothstep( 0.0, 0.35, kLit );
    }
    float kDir = uKitOrbMix.x * smoothstep( 0.0, 0.3, kLit );
    vec3 kMi = vec3( kDir * kSh + ( 1.0 - kDir ) ) * ( 1.0 - min( uKitOrbP.x * kOg.a * kForm, 0.95 ) ) + uKitOrbMix.y * ( kOg.rgb * kForm + uKitPool * ( uKitOrbP.w * kPl ) );
    kM *= mix( vec3( 1.0 ), kMi, 1.0 - smoothstep( 0.62 * kExt, kExt, kD ) );
  }
}
#endif
`;
// sampled once, right after the base colour, reused for roughness + normal
const FRAG_GRAIN_SAMPLE = /* glsl */`
// fade: grain, mottle and the marbles' light / shadow all reach exactly zero at the rim of the
// plane, so the far ground (the same program with everything switched off) carries on without a seam.
float kFade = 1.0;
if ( uKitFadeW > 0.0 ) {
  vec2 kFd = uKitFade.zw - abs( vKitPos.xy - uKitFade.xy );
  kFade = smoothstep( 0.0, uKitFadeW, min( kFd.x, kFd.y ) );
}
// The micro-surface: ONE read of the material's texture, projected along the axis the face looks down
// most (a top face reads it in object XZ, a wall in the plane it stands in), with the hardware's own
// mip chain. It was six reads with explicit gradients, blended over three axes; on a tabletop seen from
// above nearly every pixel is a top face, which looks the same. The slow albedo clouds that hide the
// tile repeat were a second, larger read of the same texture: now two warped sines, no read at all.
vec3 kN = normalize( vKitNrm ), kA = abs( kN );
vec4 kG = vec4( 0.5 );
float kFine = 0.0, kLow = 0.0;
if ( uKitGrainOn > 0.5 ) {
  vec3 kP = vKitPos * uKitGrainP.y;
  vec2 kUv = kA.y >= max( kA.x, kA.z ) ? kP.xz : ( kA.x > kA.z ? kP.zy : kP.xy );
  kG = texture2D( uKitGrain, kUv, -0.5 );
  kFine = kG.b - 0.5;
  float kFleckA = kG.a - 0.5;
  vec2 kQ = kUv * 0.23;
  kLow = 0.085 * ( sin( 19.5 * kQ.x + 1.7 * sin( 13.2 * kQ.y + 0.9 ) ) + sin( 33.3 * kQ.y + 1.3 * sin( 21.0 * kQ.x + 2.1 ) ) );
  diffuseColor.rgb *= 1.0 + kFade * uKitGrainP.w * ( 2.4 * kLow + 1.2 * kFleckA );
  // flecks sit at the two ends of the alpha range: dark iron specks / shives, pale fibres / mica
  float kFl = smoothstep( 0.20, 0.40, abs( kFleckA ) );
  diffuseColor.rgb *= kFleckA < 0.0 ? vec3( 1.0 ) - uKitSpeck * vec3( 0.75, 0.9, 1.0 ) * kFl : vec3( 1.0 + uKitSpeck * 0.8 * kFl );
}
if ( uKitVigB.y > 0.0 ) {
  vec2 kVd = uKitVigA.zw - abs( vKitPos.xz - uKitVigA.xy );
  float kVig = 1.0 - smoothstep( 0.0, uKitVigB.x, min( kVd.x, kVd.y ) );
  diffuseColor.rgb *= 1.0 - uKitVigB.y * kVig * kVig * vec3( 0.75, 0.95, 1.25 );      // a warm burn, not a grey one
}
if ( uKitOcc.w > 0.0 ) {
  vec2 kO = vKitPos.xz - uKitOcc.xy;
  diffuseColor.rgb *= mix( vec3( 1.0 ), uKitOccTint, uKitOcc.w * exp( - dot( kO, kO ) * uKitOcc.z ) );
}
`;
const FRAG_GRAIN_ROUGH = /* glsl */`
roughnessFactor = clamp( roughnessFactor * ( 1.0 + kFade * uKitGrainP.z * ( 2.6 * kFine + 1.4 * kLow ) ), 0.045, 1.0 );
`;
const FRAG_GRAIN_NORMAL = /* glsl */`
if ( uKitGrainOn > 0.5 ) {
  vec2 kS = kG.rg - 0.5;
  vec3 kB = kA.y >= max( kA.x, kA.z ) ? vec3( kS.x, 0.0, kS.y ) : ( kA.x > kA.z ? vec3( 0.0, kS.y, kS.x ) : vec3( kS.x, kS.y, 0.0 ) );
  kB -= kN * dot( kB, kN );
  normal = normalize( normal - vKitNM * kB * ( 0.55 * uKitGrainP.x * kFade ) );
}
#ifdef KIT_DETAIL
if ( uKitGrooveMode > 0.5 && uKitGrooveMode < 1.5 ) {
  // Round-wire windings around the lathe axis, drawn analytically. Both the flank slope (a sawtooth
  // in the radius) and the dark line between two wires (a pulse train) are box-filtered over the
  // pixel footprint in closed form, so the coil cannot alias or moire at any zoom; what the filter
  // removes from the normal comes back as roughness.
  vec3 kGr = vKitPos - uKitSpinAxis;
  float kPh = ( length( kGr.xz ) - uKitGroove.x ) / uKitGroove.y;
  float kFw = max( fwidth( kPh ), 1e-3 );
  float kSaw = ( kitSawI( kPh + 0.5 * kFw ) - kitSawI( kPh - 0.5 * kFw ) ) / kFw;
  float kCav = ( kitPulseI( kPh + 0.5 + 0.5 * kFw, 0.15 ) - kitPulseI( kPh + 0.5 - 0.5 * kFw, 0.15 ) ) / kFw;
  vec3 kRadial = vKitNM * vec3( kGr.x, 0.0, kGr.z );
  kRadial -= normal * dot( kRadial, normal );
  float kRl = length( kRadial );
  float kTop = smoothstep( 0.35, 0.75, normalize( vKitNrm ).y );          // windings lie on the cone, not on its risers
  if ( kRl > 1e-6 ) normal = normalize( normal + ( kRadial / kRl ) * ( uKitGroove.z * kSaw * kTop ) );
  diffuseColor.rgb *= 1.0 - uKitGroove.w * kCav * kTop;
  roughnessFactor = min( 1.0, roughnessFactor + 0.22 * uKitGroove.z * kTop * smoothstep( 0.25, 1.5, kFw ) );
}
if ( uKitBrush.x + uKitBrush.w > 0.0 ) {
  // Lathe-brushed metal: scratches that run around the lathe axis. The shared grain texture is read
  // in (radius, angle) with the angle stretched far out, so every grain becomes a long concentric
  // streak. Explicit gradients keep the mip level sane across the atan seam.
  vec3 kBp = vKitPos - uKitSpinAxis;
  float kBr2 = max( dot( kBp.xz, kBp.xz ), 1e-8 );
  float kBrad = sqrt( kBr2 ) + 0.6 * kBp.y;
  vec2 kBuv = vec2( kBrad * uKitBrush.y, atan( kBp.z, kBp.x ) * 0.15915494 * uKitBrush.z );
  vec3 kBdx = dFdx( kBp ), kBdy = dFdy( kBp );
  float kBk = 0.15915494 * uKitBrush.z / kBr2;
  vec2 kBgx = vec2( dFdx( kBrad ) * uKitBrush.y, ( kBp.x * kBdx.z - kBp.z * kBdx.x ) * kBk );
  vec2 kBgy = vec2( dFdy( kBrad ) * uKitBrush.y, ( kBp.x * kBdy.z - kBp.z * kBdy.x ) * kBk );
  // five taps along the scratch: the round grains smear into long, continuous lines
  vec4 kB1 = vec4( 0.0 ), kB2 = vec4( 0.0 );
  for ( int kBi = -2; kBi <= 2; kBi ++ ) {
    vec2 kBo = vec2( 0.0, float( kBi ) * 0.0195 );
    kB1 += textureGrad( uKitBrushTex, kBuv + kBo, kBgx, kBgy );
    kB2 += textureGrad( uKitBrushTex, kBuv * vec2( 2.3, 2.0 ) + vec2( 0.37, 0.19 ) + kBo, kBgx * vec2( 2.3, 2.0 ), kBgy * vec2( 2.3, 2.0 ) );
  }
  kB1 = ( kB1 * 0.2 - 0.5 ) * 2.2; kB2 = ( kB2 * 0.2 - 0.5 ) * 2.2;
  float kBf = kB1.b + 0.6 * kB2.b;
  vec3 kBdir = vKitNM * vec3( kBp.x, 0.0, kBp.z );
  kBdir -= normal * dot( kBdir, normal );
  float kBl = length( kBdir );
  if ( kBl > 1e-4 ) normal = normalize( normal + ( kBdir / kBl ) * ( uKitBrush.x * ( kB1.r + 0.6 * kB2.r ) ) );
  diffuseColor.rgb *= 1.0 + uKitBrush.w * 1.6 * kBf;
  roughnessFactor = clamp( roughnessFactor * ( 1.0 + uKitBrush.w * 2.2 * kBf ), 0.045, 1.0 );
}
if ( uKitGrooveMode > 1.5 ) {
  // The same wire, wound across an arch instead of around a lathe axis: the turns stack along one
  // object-space axis, so the phase is linear in the position. Same closed-form box filter.
  float kWp = ( dot( vKitPos, uKitWindAxis ) - uKitGroove.x ) / uKitGroove.y;
  float kWf = max( fwidth( kWp ), 1e-3 );
  float kWs = ( kitSawI( kWp + 0.5 * kWf ) - kitSawI( kWp - 0.5 * kWf ) ) / kWf;
  float kWc = ( kitPulseI( kWp + 0.5 + 0.5 * kWf, 0.15 ) - kitPulseI( kWp + 0.5 - 0.5 * kWf, 0.15 ) ) / kWf;
  vec3 kWa = vKitNM * uKitWindAxis;
  kWa -= normal * dot( kWa, normal );
  float kWl = length( kWa );
  if ( kWl > 0.2 ) {                                                      // (not on a face that looks along the axis)
    normal = normalize( normal + ( kWa / kWl ) * ( uKitGroove.z * kWs ) );
    diffuseColor.rgb *= 1.0 - uKitGroove.w * kWc;
    roughnessFactor = min( 1.0, roughnessFactor + 0.22 * uKitGroove.z * smoothstep( 0.25, 1.5, kWf ) );
  }
}
#endif
`;
// lathe-turned metal (any material with anisotropy): grooves run around the axis, so the rough direction is the meridian
const FRAG_SPIN = /* glsl */`
#ifdef USE_ANISOTROPY
  vec3 kR = vKitPos - uKitSpinAxis;
  vec3 kGroove = vKitNM * vec3( kR.z, 0.0, - kR.x );
  kGroove -= normal * dot( kGroove, normal );
  float kGl = length( kGroove );
  if ( kGl > 1e-6 ) {
    kGroove /= kGl;
    material.anisotropyB = kGroove;
    material.anisotropyT = normalize( cross( kGroove, normal ) );
  }
#endif
`;
// The key is a softbox, not a point: widen the GGX lobe of the punctual lights (Karis' area-light
// trick). Image-based lighting keeps the real roughness.
const FRAG_AREA_BEGIN = /* glsl */`
  float kRough0 = material.roughness;
  material.roughness = sqrt( min( 1.0, kRough0 * kRough0 + uKitArea ) );
  #ifdef USE_ANISOTROPY
    float kAlphaT0 = material.alphaT;
    material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );
  #endif
`;
const FRAG_AREA_END = /* glsl */`
  material.roughness = kRough0;
  material.dfg = texture2D( dfgLUT, vec2( material.roughness, saturate( dot( geometryNormal, geometryViewDir ) ) ) ).rg;
  #ifdef USE_ANISOTROPY
    material.alphaT = kAlphaT0;
  #endif
`;
// Occlusion model. The atlas is baked at two scales (blender/export_glb.py):
//   R  broad studio AO x tight crevice AO      B  = R - 0.5 * warm bounce (copper / brass nearby)
// * a metal's reflections are occluded by the same map, except the upward ones of convex parts
//   (aoOpen), and the downward ones of a seated part take the colour of what it rests on (under)
// * ambient light gets the multi-bounce form of AO (Jimenez et al. 2016): bright albedos keep their
//   inter-reflected light, so cream ceramic corners go warm, not grey
// * the key light is also shadowed where occlusion is deep: the shadow map is far too soft to
//   resolve the crevice under a rail or where the plunger overhangs the coil
// * texels that see copper / brass pick up its bounce
const FRAG_AO = /* glsl */`
reflectedLight.directSpecular *= uKitKeySpec;
#ifdef USE_CLEARCOAT
  // the lacquer mirrors the real softboxes of the HDR studio; a second, point-like key glint would double them
  clearcoatSpecularDirect *= 0.0;
#endif
#ifdef USE_AOMAP
  vec3 kAoTex = texture2D( aoMap, vAoMapUv ).rgb;
  float ambientOcclusion = ( kAoTex.r - 1.0 ) * aoMapIntensity + 1.0;
  vec3 kAlb = material.diffuseContribution;
  vec3 kAoMB = max( vec3( ambientOcclusion ), ( ( ambientOcclusion * ( 2.0404 * kAlb - 0.3324 ) + ( 0.6417 - 4.7951 * kAlb ) ) * ambientOcclusion + ( 2.7552 * kAlb + 0.6903 ) ) * ambientOcclusion );
  reflectedLight.indirectDiffuse *= mix( vec3( ambientOcclusion ), kAoMB, uKitAO.w );
  float kCrevice = mix( 1.0, smoothstep( 0.0, uKitAO.x, ambientOcclusion ), uKitAO.y );
  reflectedLight.directDiffuse *= kCrevice;
  reflectedLight.directSpecular *= kCrevice;
  #if defined( USE_ENVMAP ) && defined( STANDARD )
    float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
    float kRy = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix ).y;
    // a crevice is never a black hole: it still sees the lit parts around it
    float kSpecOcc = max( computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness ), 0.10 );
    vec3 kOcc3 = vec3( mix( kSpecOcc, 1.0, uKitAoOpen * smoothstep( -0.05, 0.45, kRy ) ) );
    #ifdef USE_CLEARCOAT
      clearcoatSpecularIndirect *= mix( max( computeSpecularOcclusion( dotNV, ambientOcclusion, material.clearcoatRoughness ), 0.10 ), 1.0, uKitAoOpen * smoothstep( -0.05, 0.45, kRy ) );
    #endif
    // A part that rests on something dark (rails on slate, the plunger over the coil) cannot mirror
    // the bright studio floor in the downward half of its reflections: tint that half with what is
    // really there, the more so the more enclosed the texel is (an open end cap still sees the board).
    kOcc3 = mix( kOcc3, uKitUnder.rgb, uKitUnder.a * smoothstep( 0.15, -0.30, kRy ) * smoothstep( 0.92, 0.40, ambientOcclusion ) );
    reflectedLight.indirectSpecular *= kOcc3;
  #endif
  float kWarm = clamp( ( kAoTex.r - kAoTex.b ) * 2.0, 0.0, 1.0 ) * uKitAO.z;
  reflectedLight.indirectDiffuse += material.diffuseContribution * uKitWarm * kWarm;
  reflectedLight.indirectSpecular += material.specularColorBlended * uKitWarm * ( kWarm * 0.6 );
#endif
if ( uKitMovP.x + uKitMovP.y > 0.0 ) {
  // Parts that move (clamp jaws, a cam, a carriage, a plunger) are in neither the cached shadow map nor
  // the cached GTAO buffer. A small map drawn from the key holds them: their silhouette, blurred, and
  // their height. A texel shadows what lies under it along the light; close under it, it also shades
  // the ambient light (the contact the GTAO would have traced). Nothing here is ever rebuilt in full.
  vec4 kMc = uKitMovMat * vec4( vKitWPos, 1.0 );
  if ( kMc.x > 0.0 && kMc.x < 1.0 && kMc.y > 0.0 && kMc.y < 1.0 ) {
    vec2 kMv = textureLod( uKitMov, kMc.xy, 0.0 ).rg;
    if ( kMv.r > 0.004 ) {
      float kMh = kMv.g / kMv.r - vKitWPos.y;                              // how far above this point the part is
      float kMg = smoothstep( uKitMovP.z, 3.0 * uKitMovP.z, kMh ) * smoothstep( 0.0, 0.85, kMv.r );
      float kMs = 1.0 - uKitMovP.x * kMg;
      reflectedLight.directDiffuse *= kMs; reflectedLight.directSpecular *= kMs;
      float kMa = 1.0 - uKitMovP.y * kMg * exp( - max( kMh, 0.0 ) / uKitMovP.w );
      reflectedLight.indirectDiffuse *= kMa; reflectedLight.indirectSpecular *= mix( 1.0, kMa, 0.75 );
    }
  }
}
#ifdef KIT_DETAIL
{
  // The golden gleam a marble leaves in a copper rail, an arch leg, a steel funnel as it passes: its mirror
  // image, view-dependent, from the two marbles nearest this pixel. (Its shadow, its contact shade and its
  // warm wash are the decals' work, on metal as on everything else; a moving part has no decal on it.)
  vec2 kGc = ( vKitWPos.xz - uKitGleamGrid.xy ) * uKitGleamGrid.z;
  if ( uKitGleamGrid.w > 0.0 && min( kGc.x, kGc.y ) >= 0.0 && max( kGc.x, kGc.y ) < float( KIT_GLEAM_CELLS ) ) {
    ivec2 kGi = ivec2( int( kGc.x ) * 4, int( kGc.y ) );
    vec3 kNw = inverseTransformDirection( geometryNormal, viewMatrix );
    vec3 kRw = reflect( - inverseTransformDirection( geometryViewDir, viewMatrix ), kNw );
    float kA2 = max( material.roughness * material.roughness, 0.02 );
    vec3 kOrbS = vec3( 0.0 ), kOrbM = vec3( 1.0 );
    kitGleam( kGi, vKitWPos, kNw, kRw, kA2, kOrbS, kOrbM );
    kitGleam( kGi + ivec2( 2, 0 ), vKitWPos, kNw, kRw, kA2, kOrbS, kOrbM );
    reflectedLight.indirectSpecular += material.specularColorBlended * kOrbS * ( uKitGleamGrid.w * kFade ) / mix( vec3( 1.0 ), clamp( kOrbM, 0.2, 4.0 ), uKitAlpha );
  }
}
#endif
`;
const FRAG_GLOW = /* glsl */`
if ( uKitGlow.w > 0.0 ) {
  vec2 kD = vKitPos.xz - uKitGlow.xy;
  totalEmissiveRadiance += uKitGlowColor * ( uKitGlow.w * exp( - dot( kD, kD ) * uKitGlow.z ) );
}
`;

// ---------------------------------------------------------------------------------------------
// marbles on their surroundings: instanced decals
// ---------------------------------------------------------------------------------------------
// Renderer v2 had every kit material loop over 16 marbles on every pixel of the frame. This draws, per
// marble, two small camera-facing quads over the finished picture of everything static:
//   shade  multiplies what is there: the soft key shadow whose penumbra opens with distance, the contact
//          occlusion under and beside the ball, the seat shade of a ball in a dish, and (a multiplier
//          above 1) the ball's own warm light and the golden pool it focuses, in the surface's own colour
//   pool   adds the gleam of that pool, which a dark honed slate carries too
// Each fragment finds the static surface behind it in the cached depth + normal buffer of the GTAO bake
// (the camera is locked; the buffer holds neither marbles nor moving parts) and evaluates the very
// formulas the loop used, on that surface. It writes that surface's depth, so a jaw, a carriage or the
// marble itself in front of it is left alone. While the buffer is stale or absent (camera travelling, a
// tile turning, GTAO off) the surface is taken to be the slate plane instead.
//   iOrb   world position, radius      iGlow  rgb: the ball as a light, a: how much it grounds itself
//   iSeat  how firmly it sits in a dish
const DECAL_REACH = 4.6;          // half-size of a marble's shade quad, in marble radii
const GLEAM_CELLS = 32, GLEAM_SLOTS = 2, GLEAM_REACH = Math.sqrt(200);   // grid side, marbles per cell, how far a metal mirrors one (radii)
export interface MarbleDecalUniforms {
  tDepth: U<THREE.Texture | null>;
  tNormal: U<THREE.Texture | null>;
  uRes: U<THREE.Vector2>;
  uInvProj: U<THREE.Matrix4>;
  uCamWorld: U<THREE.Matrix4>;
  uViewProj: U<THREE.Matrix4>;
  uCamDir: U<THREE.Vector3>;
  uHasDepth: U<number>;
  uPlaneY: U<number>;
  uBias: U<number>;
  uKeyW: U<THREE.Vector3>;
  uOrbP: U<THREE.Vector4>;
  uSeat: U<THREE.Vector2>;
  uPool: U<THREE.Color>;
  uMix: U<THREE.Vector3>;
}

export interface MarbleDecals {
  readonly shade: THREE.Mesh;
  readonly pool: THREE.Mesh;
  readonly uniforms: MarbleDecalUniforms;
  readonly max: number;
  readonly grid: THREE.DataTexture;
  readonly cells: { x0: number; z0: number; size: number; dirty: boolean };
  /** the grid covers a square of this half-size around (cx, cz), world units (cells at least 0.3 wide) */
  setArea(cx: number, cz: number, half: number): void;
  begin(): void;
  add(x: number, y: number, z: number, r: number, lr: number, lg: number, lb: number, ground: number, seated: number): void;
  end(): number;
  readonly count: number;
  dispose(): void;
}

export function createMarbleDecals({ max = 64, keyDir, look = {}, gleam = null }: { max?: number; keyDir: THREE.Vector3; look?: KitLook; gleam?: KitGleamUniforms | null }): MarbleDecals {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  const orb = new THREE.InstancedBufferAttribute(new Float32Array(4 * max), 4), glow = new THREE.InstancedBufferAttribute(new Float32Array(4 * max), 4);
  const seat = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
  for (const a of [orb, glow, seat]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iOrb', orb); geo.setAttribute('iGlow', glow); geo.setAttribute('iSeat', seat);
  geo.instanceCount = 0;
  const u: MarbleDecalUniforms = {
    tDepth: { value: null }, tNormal: { value: null }, uRes: { value: new THREE.Vector2(1, 1) },
    uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uViewProj: { value: new THREE.Matrix4() },
    uCamDir: { value: new THREE.Vector3(0, -1, 0) },                        // world, the way the camera looks
    uHasDepth: { value: 0 }, uPlaneY: { value: 0.09 }, uBias: { value: 6e-4 },
    uKeyW: { value: keyDir.clone().normalize() },
    uOrbP: { value: new THREE.Vector4(look.orbContact ?? 0.9, look.orbPenumbra ?? 0.22, look.orbShadow ?? 0.62, look.orbPool ?? 1.0) },
    uSeat: { value: new THREE.Vector2(look.seatShade ?? 2.5, look.seatTight ?? 1.3) },
    uPool: { value: colorOf(look.orbPoolColor ?? [1.0, 0.60, 0.16]) },
    // share of a surface's light that is the key's (the rest is ambient), gain of the ball's light on it, gain of the gleam
    uMix: { value: new THREE.Vector3(look.orbDirect ?? 0.55, look.orbLight ?? 1.3, look.orbGleam ?? 0.10) },
  };
  const vertexShader = /* glsl */`
    attribute vec4 iOrb, iGlow; attribute float iSeat;
    varying vec4 vOrb, vGlow; varying float vSeat;
    void main() {
      vOrb = iOrb; vGlow = iGlow; vSeat = iSeat;
      vec4 mv = viewMatrix * vec4( iOrb.xyz, 1.0 );
      mv.xy += position.xy * ( KIT_DECAL_EXT * iOrb.w );
      gl_Position = iOrb.w > 0.0 ? projectionMatrix * mv : vec4( 2.0, 2.0, 2.0, 1.0 );
    }`;
  const fragmentShader = /* glsl */`
    uniform sampler2D tDepth, tNormal;
    uniform vec2 uRes, uSeat;
    uniform mat4 uInvProj, uCamWorld, uViewProj;
    uniform vec3 uCamDir, uKeyW, uPool, uMix;
    uniform vec4 uOrbP;
    uniform float uHasDepth, uPlaneY, uBias;
    varying vec4 vOrb, vGlow; varying float vSeat;
    void main() {
      vec2 uv = gl_FragCoord.xy / uRes;
      vec3 P, N; float depth;
      if ( uHasDepth > 0.5 ) {
        depth = texture2D( tDepth, uv ).x;
        vec4 v = uInvProj * vec4( uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0 );
        P = ( uCamWorld * vec4( v.xyz / v.w, 1.0 ) ).xyz;
        N = normalize( mat3( uCamWorld ) * ( texture2D( tNormal, uv ).xyz * 2.0 - 1.0 ) );
      } else {
        vec4 v0 = uInvProj * vec4( uv * 2.0 - 1.0, -1.0, 1.0 );
        vec4 v1 = uInvProj * vec4( uv * 2.0 - 1.0,  1.0, 1.0 );
        vec3 o = ( uCamWorld * vec4( v0.xyz / v0.w, 1.0 ) ).xyz;
        vec3 rd = normalize( ( uCamWorld * vec4( v1.xyz / v1.w, 1.0 ) ).xyz - o );
        P = o + rd * ( ( uPlaneY - o.y ) / rd.y );
        N = vec3( 0.0, 1.0, 0.0 );
        vec4 c = uViewProj * vec4( P, 1.0 );
        depth = c.z / c.w * 0.5 + 0.5;
      }
      vec3 oc = vOrb.xyz - P;
      float R = vOrb.w, D2 = dot( oc, oc ), ext = KIT_DECAL_EXT * R;
      if ( D2 > ext * ext ) discard;
      gl_FragDepth = depth - uBias;
      float D = sqrt( D2 ), win = 1.0 - smoothstep( 0.62 * ext, ext, D );
      float near = R * R / max( D2, R * R ), facing = dot( N, oc ) / max( D, 1e-5 ), a = vGlow.a;
      // seated: the ball closes the cup it rests in, for every kind of light (what the GTAO traced there)
      float seat = 1.0 - min( uSeat.x * vSeat * pow( near, uSeat.y ) * clamp( facing * 0.5 + 0.5, 0.0, 1.0 ), 0.92 );
      vec3 seat3 = mix( vec3( 0.20, 0.15, 0.10 ), vec3( 1.0 ), seat );       // (a touch warm: the ball is amber glass)
      float pool = 0.0, shadow = 1.0, T = dot( oc, uKeyW );
      if ( T > 0.0 ) {
        float dl = length( oc - T * uKeyW ), pen = uOrbP.y * T + 0.003;
        shadow = 1.0 - uOrbP.z * a * ( 1.0 - smoothstep( R - pen, R + pen, dl ) ) * min( 1.0, R / ( 0.35 * R + pen ) );
        pool = a * exp( - dl * dl / ( 0.16 * R * R ) ) * smoothstep( 4.5 * R, 1.4 * R, T ) * smoothstep( 0.0, 0.35, dot( N, uKeyW ) );
      }
      vec3 poolL = uPool * ( uOrbP.w * pool );
      #ifdef KIT_DECAL_ADD
        gl_FragColor = vec4( uMix.z * poolL * seat3 * win, 1.0 );
      #else
        float form = near * clamp( facing * 0.8 + 0.2, 0.0, 1.0 );
        float occ = 1.0 - min( uOrbP.x * a * form, 0.95 );
        float direct = uMix.x * smoothstep( 0.0, 0.3, dot( N, uKeyW ) );     // a face turned from the key has no key light to lose
        vec3 M = vec3( direct * shadow + ( 1.0 - direct ) ) * occ + uMix.y * ( vGlow.rgb * form + poolL );
        gl_FragColor = vec4( mix( vec3( 1.0 ), M * seat3, win ), 1.0 );
      #endif
    }`;
  const material = (add: boolean): THREE.ShaderMaterial => new THREE.ShaderMaterial({
    name: add ? 'MarblePool' : 'MarbleShade', uniforms: u as unknown as Record<string, THREE.IUniform>, vertexShader, fragmentShader,
    defines: { KIT_DECAL_EXT: add ? '2.6' : DECAL_REACH.toFixed(2), ...(add ? { KIT_DECAL_ADD: '' } : {}) },
    transparent: false, depthTest: true, depthWrite: false, toneMapped: false,
    // shade: dst x src (a float target: the multiplier may exceed 1). pool: dst + src. Neither touches the
    // target's alpha, which marks what the cached AO does not cover.
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: add ? THREE.OneFactor : THREE.ZeroFactor, blendDst: add ? THREE.OneFactor : THREE.SrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const shade = new THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>(geo, material(false)), pool = new THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>(geo, material(true));
  for (const m of [shade, pool]) { m.frustumCulled = false; m.castShadow = m.receiveShadow = false; m.matrixAutoUpdate = false; }
  // (drawn with the opaque things, after everything static and moving, before the marbles themselves)
  shade.renderOrder = 1; pool.renderOrder = 2;
  // The grid the metals read (kit.js, KIT_GLEAM): GLEAM_CELLS x GLEAM_CELLS cells over the board, each with
  // the two marbles nearest its centre among those close enough to show in a metal anywhere in the cell.
  // Per cell and slot two texels: (x, y, z, radius), (light r, g, b, grounding). A float texture read with
  // texelFetch, rewritten every frame: a few thousand comparisons for 64 marbles.
  const G = GLEAM_CELLS, grid = new Float32Array(G * G * GLEAM_SLOTS * 8), rank = new Float32Array(G * G * GLEAM_SLOTS);
  const gridTex = new THREE.DataTexture(grid, G * GLEAM_SLOTS * 2, G, THREE.RGBAFormat, THREE.FloatType);
  gridTex.minFilter = gridTex.magFilter = THREE.NearestFilter; gridTex.generateMipmaps = false; gridTex.needsUpdate = true;
  const cells = { x0: 0, z0: 0, size: 0.3, dirty: false };
  if (gleam) {
    gleam.uKitGleam.value = gridTex;
    gleam.uKitOrbP.value = u.uOrbP.value; gleam.uKitOrbMix.value = u.uMix.value; gleam.uKitPool.value = u.uPool.value; gleam.uKitKeyW.value = u.uKeyW.value;
  }
  function fillGrid(count: number): void {
    if (!count && !cells.dirty) return;                       // (it is already empty)
    grid.fill(0); rank.fill(Infinity);
    const { x0, z0, size } = cells, o = orb.array as Float32Array, g = glow.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const x = o[4 * i], z = o[4 * i + 2], reach = GLEAM_REACH * o[4 * i + 3] + 0.7072 * size;
      const ca = Math.max(0, Math.floor((x - reach - x0) / size)), cb = Math.min(G - 1, Math.floor((x + reach - x0) / size));
      const ra = Math.max(0, Math.floor((z - reach - z0) / size)), rb = Math.min(G - 1, Math.floor((z + reach - z0) / size));
      for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) {
        const dx = x0 + (c + 0.5) * size - x, dz = z0 + (r + 0.5) * size - z, d2 = dx * dx + dz * dz, k = (r * G + c) * GLEAM_SLOTS;
        if (d2 > reach * reach || d2 >= rank[k + 1]) continue;
        let slot = 1;
        if (d2 < rank[k]) { rank[k + 1] = rank[k]; grid.copyWithin((k + 1) * 8, k * 8, k * 8 + 8); slot = 0; }
        rank[k + slot] = d2;
        const at = (k + slot) * 8;
        grid[at] = x; grid[at + 1] = o[4 * i + 1]; grid[at + 2] = z; grid[at + 3] = o[4 * i + 3];
        grid[at + 4] = g[4 * i]; grid[at + 5] = g[4 * i + 1]; grid[at + 6] = g[4 * i + 2]; grid[at + 7] = g[4 * i + 3];
      }
    }
    cells.dirty = count > 0; gridTex.needsUpdate = true;
  }
  let n = 0;
  return {
    shade, pool, uniforms: u, max, grid: gridTex, cells,
    // the grid covers a square of this half-size around (cx, cz), world units (cells at least 0.3 wide)
    setArea(cx: number, cz: number, half: number) {
      cells.size = Math.max(0.3, 2 * half / G); cells.x0 = cx - G * cells.size / 2; cells.z0 = cz - G * cells.size / 2; cells.dirty = true;
      if (gleam) { const v = gleam.uKitGleamGrid.value; v.x = cells.x0; v.y = cells.z0; v.z = 1 / cells.size; }
    },
    begin() { n = 0; },
    add(x: number, y: number, z: number, r: number, lr: number, lg: number, lb: number, ground: number, seated: number) {
      if (n >= max || !(r > 0)) return;
      const o = orb.array as Float32Array, g = glow.array as Float32Array, k = 4 * n;
      o[k] = x; o[k + 1] = y; o[k + 2] = z; o[k + 3] = r;
      g[k] = lr; g[k + 1] = lg; g[k + 2] = lb; g[k + 3] = ground;
      (seat.array as Float32Array)[n] = seated; n++;
    },
    end() { geo.instanceCount = n; orb.needsUpdate = glow.needsUpdate = seat.needsUpdate = true; shade.visible = pool.visible = n > 0; fillGrid(n); return n; },
    get count() { return n; },
    dispose() { geo.dispose(); shade.material.dispose(); pool.material.dispose(); gridTex.dispose(); },
  };
}

function inject(src: string, anchor: string, code: string, mode: 'after' | 'before' | 'replace' = 'after'): string {
  if (!src.includes(anchor)) throw new Error('kit: shader anchor missing: ' + anchor);
  return src.replace(anchor, mode === 'replace' ? code : mode === 'before' ? code + '\n' + anchor : anchor + '\n' + code);
}

// which shared micro-surface a material uses when its extras do not say, and how often that texture
// tiles per world unit (512 px each: ~1500 texels per tile edge, repeating every third of a tile)
const MICRO_TILES: Record<MicroFamily, number> = { ceramic: 3.0, board: 2.6, slate: 3.6, metal: 4.2 };
const microOf = (m: KitMaterial): MicroFamily => (m.metalness > 0.4 ? 'metal' : /^Slate|^Bore/.test(m.name) ? 'slate' : /^Board|^Ground/.test(m.name) ? 'board' : 'ceramic');

// micro: { ceramic, board, slate, metal } textures; env: PMREM of the HDR studio, envGain: { diffuse, metal }
export interface KitOptions {
  micro?: MicroTextures;
  brushGrain?: THREE.Texture;
  keyAngleDeg?: number;
  spinAxis?: THREE.Vector3;
  env?: THREE.Texture | null;
  envGain?: { diffuse?: number; metal?: number };
  keyDir?: THREE.Vector3;
  look?: KitLook;
}

export interface Kit {
  /** turns a glTF material into its kit version, in place (or into a physical twin when it is spun / coated) */
  upgrade(src: KitMaterial, overrides?: KitExtras): KitMaterial;
  readonly micro: MicroTextures;
  readonly brushGrain: THREE.Texture;
  readonly area: U<number>;
  readonly ao: U<THREE.Vector4>;
  readonly warm: U<THREE.Color>;
  readonly movers: KitMoverUniforms;
  readonly gleam: KitGleamUniforms;
  readonly look: KitLook;
  readonly keyDir: THREE.Vector3;
}

export function createKit({ micro = {}, brushGrain = createGrainTexture(), keyAngleDeg = 34, spinAxis = new THREE.Vector3(), env = null, envGain = {}, keyDir = new THREE.Vector3(0, 1, 0), look = {} }: KitOptions = {}): Kit {
  // Karis: alpha' = alpha + tan(half angle) / 2 (we add in alpha^2 space, which is a touch softer)
  const area = { value: Math.tan(THREE.MathUtils.degToRad(keyAngleDeg / 2)) * 0.5 };
  const ao = { value: new THREE.Vector4(look.creviceKnee ?? 0.45, look.creviceKey ?? 0.75, look.warmGain ?? 0.5, look.multiBounce ?? 1.0) };
  const warm = { value: colorOf(look.warmColor ?? [1.0, 0.56, 0.34]) };
  // the moving parts' own little shadow map (the viewer draws it and sets the texture and the matrix)
  const movers: KitMoverUniforms = {
    uKitMov: { value: null },
    uKitMovMat: { value: new THREE.Matrix4() },
    uKitMovP: { value: new THREE.Vector4(look.moverShadow ?? 0.80, look.moverContact ?? 0.45, look.moverBias ?? 0.006, look.moverReach ?? 0.05) },
  };
  const OFF = { mov: { value: new THREE.Vector4(0, 0, 1, 1) }, gleam: { value: new THREE.Vector4(0, 0, 1, 0) } };
  // metals mirror the marbles (KIT_GLEAM): the grid and the decals' own numbers, wired by createMarbleDecals
  const gleam: KitGleamUniforms = {
    uKitGleam: { value: null },
    uKitGleamGrid: { value: new THREE.Vector4(0, 0, 1, look.orbMirror ?? 1.0) },
    uKitOrbBody: { value: colorOf(look.orbBody ?? [0.62, 0.30, 0.05]) },
    uKitKeyW: { value: keyDir.clone().normalize() }, uKitPool: { value: new THREE.Color(1.0, 0.60, 0.16) },
    uKitOrbMix: { value: new THREE.Vector3(0.55, 1.0, 0.10) }, uKitOrbP: { value: new THREE.Vector4(0.9, 0.22, 0.62, 1.0) },
  };
  const shared = { uKitBrushTex: { value: brushGrain }, uKitArea: area, uKitAO: ao, uKitWarm: warm, ...movers };

  // overrides (beyond the glTF extras): `movers: false` a surface no moving part can shade; `live: true` a
  // part that moves (it is not in the cached GTAO buffer; the movers' map shades it like everything else:
  // the height test keeps a part's top out of its own shadow and puts its flanks in it)
  function upgrade(src: KitMaterial, overrides: KitExtras = {}): KitMaterial {
    const k: KitExtras = { ...((src.userData || {}) as KitExtras), ...overrides };
    let m: KitMaterial = src;
    if ((k.spin || k.coat) && !(src as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
      m = new THREE.MeshPhysicalMaterial({
        name: src.name, color: src.color, metalness: src.metalness, roughness: src.roughness,
        aoMap: src.aoMap, aoMapIntensity: src.aoMapIntensity, map: src.map,
        emissive: src.emissive, emissiveIntensity: src.emissiveIntensity, side: src.side,
      });
      m.userData = src.userData;
    }
    const pm = m as THREE.MeshPhysicalMaterial;
    if (k.spin) pm.anisotropy = k.spin;
    if (k.coat) { pm.clearcoat = k.coat; pm.clearcoatRoughness = k.coatRough ?? 0.18; }
    if (k.ao !== undefined) m.aoMapIntensity = k.ao;
    // one studio for everything; dielectrics take it dimmer (their key is the shadowed light)
    const metal = m.metalness > 0.4;
    if (env) { m.envMap = env; m.envMapIntensity = (metal ? envGain.metal ?? 1 : envGain.diffuse ?? 1) * (k.env ?? 1.0); }
    const family = k.micro || microOf(m), grain = !!(k.grain && micro[family]);
    const g = k.groove || k.wind || [0, 1, 0.2], v = k.vignette || [0, 0, 1, 1, 0.1, 0];
    const tilt = k.wind ? k.windTilt : k.grooveTilt, line = k.wind ? k.windLine : k.grooveLine;
    const mirror = metal && k.gleam !== false;                 // metals alone carry the marbles' mirror image
    const u: KitUniforms = {
      ...shared,
      ...gleam,
      ...(mirror ? {} : { uKitGleamGrid: OFF.gleam }),
      ...(k.movers === false ? { uKitMovP: OFF.mov } : {}),
      uKitAlpha: { value: k.live ? 0 : 1 },
      uKitGrain: { value: micro[family] || brushGrain },
      uKitGrainOn: { value: grain ? 1 : 0 },
      // spun metals keep a tighter key lobe: that is what draws the radial bow-tie streak
      uKitArea: (k.area ?? (k.spin ? 0.30 : 1)) === 1 ? area : { value: area.value * (k.area ?? 0.30) },
      uKitGrainP: { value: new THREE.Vector4(grain ? k.grain ?? 0 : 0, (MICRO_TILES[family] || 3) * (k.microScale ?? 1), grain ? k.grainRough || 0 : 0, grain ? k.mottle || 0 : 0) },
      uKitSpeck: { value: grain ? k.speck || 0 : 0 },
      // (a batch of several parts is drawn in the tile's space: its lathe axis then comes with the material)
      uKitSpinAxis: { value: k.spinAxis instanceof THREE.Vector3 ? k.spinAxis : k.spinAxis ? vec3Of(k.spinAxis as readonly number[]) : spinAxis },
      uKitGlow: { value: new THREE.Vector4(0, 0, 1, 0) },
      uKitGlowColor: { value: new THREE.Color(1.0, 0.5, 0.12) },
      uKitOcc: { value: new THREE.Vector4(0, 0, 1, 0) },
      uKitOccTint: { value: new THREE.Color(0.30, 0.17, 0.07) },
      uKitAoOpen: { value: k.aoOpen ?? 0 },
      uKitKeySpec: { value: k.keySpec ?? (metal ? 0.35 : 1.0) },
      // crown (height / pitch of the wire) -> flank tilt and how dark the line between two wires is
      uKitGroove: { value: new THREE.Vector4(g[0], g[1], tilt ?? g[2] * 3.2, line ?? 0.55) },
      uKitGrooveMode: { value: k.wind ? 2 : k.groove ? 1 : 0 },
      uKitWindAxis: { value: vec3Of(k.windAxis || [1, 0, 0]) },
      uKitBrush: { value: new THREE.Vector4().fromArray((k.brush || [0, 1, 1, 0]) as number[]) },
      uKitUnder: { value: ((c: THREE.Color) => new THREE.Vector4(c.r, c.g, c.b, k.under ? k.underAmount ?? 1 : 0))(new THREE.Color(k.under || '#000000')) },
      uKitVigA: { value: new THREE.Vector4(v[0], v[1], v[2], v[3]) },
      uKitVigB: { value: new THREE.Vector2(v[4], v[5]) },
      uKitFade: { value: new THREE.Vector4(0, 0, 1, 1) },
      uKitFadeW: { value: k.fade || 0 },
    };
    m.userData.kit = u;
    // the detail tier: metals (they mirror the marbles) and whatever is wound or lathe-brushed. Only they
    // compile that code; in it, each feature is still a uniform switch
    const detail = mirror || !!(k.brush || k.groove || k.wind);
    if (detail) m.defines = { ...(m.defines || {}), KIT_DETAIL: '', KIT_GLEAM_CELLS: GLEAM_CELLS, KIT_DECAL_REACH: DECAL_REACH.toFixed(2) };
    m.userData.kitTier = detail ? 'detail' : 'base';
    m.onBeforeCompile = (shader: ShaderParams) => {
      Object.assign(shader.uniforms, u);
      let vs = shader.vertexShader, fs = shader.fragmentShader;
      vs = inject(vs, '#include <common>', VERT_PARS);
      vs = inject(vs, '#include <begin_vertex>', VERT_MAIN);
      fs = inject(fs, '#include <common>', FRAG_PARS);
      fs = inject(fs, '#include <map_fragment>', FRAG_GRAIN_SAMPLE);
      fs = inject(fs, '#include <roughnessmap_fragment>', FRAG_GRAIN_ROUGH);
      fs = inject(fs, '#include <normal_fragment_maps>', FRAG_GRAIN_NORMAL);
      fs = inject(fs, '#include <lights_physical_fragment>', FRAG_SPIN);
      fs = inject(fs, '#include <lights_fragment_begin>', FRAG_AREA_BEGIN, 'before');
      fs = inject(fs, '#include <lights_fragment_begin>', FRAG_AREA_END);
      fs = inject(fs, '#include <aomap_fragment>', FRAG_AO, 'replace');
      fs = inject(fs, '#include <emissivemap_fragment>', FRAG_GLOW);
      fs = inject(fs, '#include <dithering_fragment>', 'gl_FragColor.a = uKitAlpha;');
      shader.vertexShader = vs;
      shader.fragmentShader = fs;
    };
    m.customProgramCacheKey = () => 'kit';
    m.needsUpdate = true;
    return m;
  }
  return { upgrade, micro, brushGrain, area, ao, warm, movers, gleam, look, keyDir: keyDir.clone().normalize() };
}
