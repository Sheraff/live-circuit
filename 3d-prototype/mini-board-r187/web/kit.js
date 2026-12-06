// Shared look-dev kit for every block-game tile (Three.js r187).
//
//   createGrainTexture()        tiny procedural tileable grain, now only stretched into the lathe-brush streaks
//   createShieldMaterial(m)     the Aegis Clamp's energy pane: one alpha-blended layer with a Fresnel edge and
//                               HDR rims along its outline (material extras `shield`)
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
//                               Every one of these is a uniform of ONE shader (no #define per feature): a board
//                               compiles four kit programs, whatever its tiles are made of
//                                 groove [r0, pitch, crown]                -> analytic, band-limited windings
//                                                                             (concentric, around the lathe axis)
//                                 wind [x0, pitch, crown]                  -> the same windings stacked along one
//                                                                             object-space axis (a band wound
//                                                                             across an arch), windAxis [x, y, z]
//                                 under  "#hex"                            -> what the part sits on: tints the
//                                                                             downward half of its reflections
//                                 vignette [cx, cz, hx, hz, width, amount] -> soft edge burn on a slab (object space)
//                                 fade width / orbs false                  -> the two halves of the ground: the
//                                                                             near one fades its extras out along
//                                                                             its rim (uKitFade), the far one has
//                                                                             none (no grain, no marble loop)
//                                 ao / aoOpen                              -> baked-AO strength; aoOpen frees the
//                                                                             upward reflections of convex parts
//                                 env / area / keySpec                     -> per-material studio balance:
//                                                                             environment gain, key softbox size,
//                                                                             key specular gain
//                               and gives every material a softbox-sized key highlight plus the multi-scale
//                               occlusion model (multi-bounce AO, crevice shadowing of the key, warm bounce)
//                               plus, for every material, the moving marbles (uKitOrb*): a soft key shadow with
//                               a golden focused core, contact occlusion, and the ball as a small warm light
//                               that metals mirror
//
// Blender is Z-up, glTF/Three is Y-up: blender (x, y, z) -> three (x, z, -y).
import * as THREE from 'three';

export const b2t = (x, y, z) => new THREE.Vector3(x, z, -y);

// ---------------------------------------------------------------------------------------------
// micro-grain: one 128x128 RGBA8 texture shared by all materials
//   R,G  slope of the fine height field (d/du, d/dv)      -> micro normal
//   B    fine height                                       -> roughness break-up / pore tint
//   A    low-frequency cloud                               -> stoneware / travertine mottle
// ---------------------------------------------------------------------------------------------
export function createGrainTexture(size = 128, seed = 1337) {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const N = size, wrap = (i) => (i + N) % N;
  const white = () => Float32Array.from({ length: N * N }, rnd);
  const blur = (src, radius) => {                      // separable periodic box blur x3 ~ gaussian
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
  const normalize = (a) => {
    let mean = 0; for (const v of a) mean += v; mean /= a.length;
    let sd = 0; for (const v of a) sd += (v - mean) ** 2; sd = Math.sqrt(sd / a.length) || 1;
    return a.map((v) => (v - mean) / sd);
  };
  const fine = normalize(blur(white(), 1)), mid = normalize(blur(white(), 3)), low = normalize(blur(white(), 9));
  const h = new Float32Array(N * N);
  for (let i = 0; i < h.length; i++) h[i] = 0.90 * fine[i] + 0.28 * mid[i];
  const hn = normalize(h);
  const data = new Uint8Array(N * N * 4);
  const q = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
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
export function createShieldMaterial(src, { env = null, envIntensity = 1, overrides = {} } = {}) {
  const k = { ...(src.userData || {}), ...overrides }, sh = k.shield || [0.014, 3.0, 1.4];
  const m = new THREE.MeshStandardMaterial({
    name: src.name, color: src.color, metalness: 0, roughness: src.roughness, envMap: env, envMapIntensity: envIntensity,
    emissive: src.emissive, emissiveIntensity: src.emissiveIntensity, opacity: k.opacity ?? src.opacity,
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const u = {
    uShield: { value: new THREE.Vector4(sh[0], sh[1], sh[2], 1) },
    uShieldDim: { value: new THREE.Vector3(0.28, 0.1, 0.02) },
    uShieldT: { value: 0 },
    uShieldFizz: { value: 1 },   // 0 = not there .. 1 = fully formed: the plasma fizzles in and out, cell by cell
  };
  m.userData = { ...src.userData, shield: u };
  m.onBeforeCompile = (shader) => {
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
// material upgrade
// ---------------------------------------------------------------------------------------------
// ONE shader per kind of three.js material, not one per combination of extras. Every kit feature is
// switched by a uniform (a branch on a uniform costs nothing when it is not taken; texture reads inside
// one use explicit gradients), so the only things that still make a new program are three's own:
//   standard + AO atlas (tile parts)   standard, no atlas (board, ground)
//   physical + anisotropy (spun)       physical + clearcoat (anodised)        (x instanced, where used)
// It was one program per set of #defines: 16 on the 3x3 board, 17 once every view had been shown.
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
export const MAX_ORBS = 16;
const FRAG_PARS = /* glsl */`
#define KIT_MAX_ORBS ${MAX_ORBS}
varying vec3 vKitPos;
varying vec3 vKitNrm;
varying vec3 vKitWPos;
flat varying mat3 vKitNM;
uniform sampler2D uKitGrain;  // the material's micro-surface: RG slope, B satin mask, A albedo clouds + flecks
uniform sampler2D uKitBrushTex;
uniform vec4 uKitGrainP;      // normal strength, tiles per unit, roughness break-up, mottle
uniform float uKitGrainOn;    // 1: the tri-planar micro-surface is sampled at all
uniform float uKitSpeck;      // strength of the flecks in the micro texture's alpha
uniform int uKitOrbN;         // how many marbles are live (0 on a material that ignores them)
uniform vec4 uKitOrb[ KIT_MAX_ORBS ];     // marbles: world position, radius
uniform vec4 uKitOrbGlow[ KIT_MAX_ORBS ]; // rgb: the marble as a light, a: how much it grounds itself (0 while seated in a dish)
uniform float uKitOrbSeat[ KIT_MAX_ORBS ]; // how firmly each marble sits in a dish: the tight contact shade GTAO used to trace there
uniform vec3 uKitKeyW;        // world, toward the key softbox
uniform vec4 uKitOrbP;        // contact occlusion, penumbra slope, key-shadow depth, golden-pool gain
uniform vec2 uKitSeat;        // seated contact shade: depth, tightness (exponent on the solid-angle term)
uniform vec3 uKitOrbBody;     // the lit amber body, as a metal mirrors it
uniform vec3 uKitPool;        // colour of the light the ball focuses
uniform vec3 uKitSpinAxis;    // a point on the (vertical) lathe axis, object space
uniform float uKitArea;       // softbox size of the key light (added to GGX alpha)
uniform vec4 uKitGlow;        // xz centre (object space), 1/(2 sigma^2), amount
uniform vec3 uKitGlowColor;
uniform vec4 uKitOcc;         // xz centre (object space), 1/(2 sigma^2), amount: soft contact occlusion
uniform vec3 uKitOccTint;     // what the occluder leaves behind (a seated amber orb shades its cup amber, not grey)
uniform float uKitAoOpen;     // convex parts: reflections that leave upward are not occluded by what the part rests on
uniform float uKitKeySpec;    // key-light specular gain (metals already mirror the key softbox in the tent)
uniform vec4 uKitGroove;      // r0 (or x0), pitch, flank tilt, cavity darkening
uniform float uKitGrooveMode; // 0: none, 1: wound around the lathe axis, 2: stacked along uKitWindAxis
uniform vec3 uKitWindAxis;    // object-space axis the turns of a wound band stack along
uniform vec4 uKitBrush;       // scratch relief, tiles per unit across the scratches, tiles per turn, tone contrast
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
float kitSawI( float p ) { float f = fract( p ); return f * f - f; }                 // integral of 2 fract(p) - 1
float kitPulseI( float q, float e ) { return floor( q ) * 2.0 * e + clamp( fract( q ) - ( 0.5 - e ), 0.0, 2.0 * e ); }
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
vec3 kN = normalize( vKitNrm ), kW = vec3( 0.0 );
vec4 kGx = vec4( 0.5 ), kGy = vec4( 0.5 ), kGz = vec4( 0.5 );
float kFine = 0.0, kLow = 0.0;
if ( uKitGrainOn > 0.5 ) {
  kW = abs( kN ); kW = kW * kW; kW = kW * kW; kW /= ( kW.x + kW.y + kW.z );
  vec3 kP = vKitPos * uKitGrainP.y, kPx = dFdx( kP ), kPy = dFdy( kP );
  kGx = textureGrad( uKitGrain, kP.zy, kPx.zy, kPy.zy ); kGy = textureGrad( uKitGrain, kP.xz, kPx.xz, kPy.xz ); kGz = textureGrad( uKitGrain, kP.xy, kPx.xy, kPy.xy );
  vec4 kG = kW.x * kGx + kW.y * kGy + kW.z * kGz;
  kFine = kG.b - 0.5;
  float kFleckA = kG.a - 0.5;
  // the same clouds once more, four times larger: no visible repeat across a board
  vec3 kQ = kP * 0.23 + 0.37, kQx = kPx * 0.23, kQy = kPy * 0.23;
  kLow = dot( kW, vec3( textureGrad( uKitGrain, kQ.zy, kQx.zy, kQy.zy ).a, textureGrad( uKitGrain, kQ.xz, kQx.xz, kQy.xz ).a, textureGrad( uKitGrain, kQ.xy, kQx.xy, kQy.xy ).a ) ) - 0.5;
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
  vec3 kB = kW.x * vec3( 0.0, kGx.g - 0.5, kGx.r - 0.5 ) + kW.y * vec3( kGy.r - 0.5, 0.0, kGy.g - 0.5 ) + kW.z * vec3( kGz.r - 0.5, kGz.g - 0.5, 0.0 );
  kB -= kN * dot( kB, kN );
  normal = normalize( normal - vKitNM * kB * ( 0.55 * uKitGrainP.x * kFade ) );
}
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
if ( uKitOrbN > 0 ) {
  // Every marble, analytically (no shadow map can keep a 7 mm ball crisp on a 3 m board):
  //   * it shadows the key: a soft disc along the light axis whose penumbra opens with distance,
  //     and, being amber glass, it focuses a golden pool into the middle of that shadow
  //   * it occludes the ambient light right under and beside it (contact shadow on slate and rails)
  //   * it is itself a small warm light (more so once boosted), and glossy metal mirrors it
  vec3 kNw = inverseTransformDirection( geometryNormal, viewMatrix );
  vec3 kRw = reflect( - inverseTransformDirection( geometryViewDir, viewMatrix ), kNw );
  float kA2 = max( material.roughness * material.roughness, 0.02 );
  float kOrbSh = 1.0, kOrbOc = 1.0, kOrbPool = 0.0, kOrbSeat = 1.0;
  vec3 kOrbD = vec3( 0.0 ), kOrbS = vec3( 0.0 );
  for ( int kI = 0; kI < KIT_MAX_ORBS; kI ++ ) {
    if ( kI >= uKitOrbN ) break;
    vec4 kO = uKitOrb[ kI ];
    vec3 kOc = kO.xyz - vKitWPos;
    float kD2 = dot( kOc, kOc ), kR = kO.w;
    if ( kR > 0.0 && kD2 < 200.0 * kR * kR ) {
      vec4 kOg = uKitOrbGlow[ kI ];
      float kD = sqrt( kD2 );
      float kForm = ( kR * kR / max( kD2, kR * kR ) ) * clamp( dot( kNw, kOc ) / kD * 0.8 + 0.2, 0.0, 1.0 );
      kOrbOc *= 1.0 - min( uKitOrbP.x * kOg.a * kForm, 0.95 );
      // seated: the ball closes the cup it rests in. Screen-space AO darkened every kind of light
      // there, so this does too; it is tighter than kForm (it has to stay under the ball).
      float kNear = kR * kR / max( kD2, kR * kR );
      kOrbSeat *= 1.0 - min( uKitSeat.x * uKitOrbSeat[ kI ] * pow( kNear, uKitSeat.y ) * clamp( dot( kNw, kOc ) / kD * 0.5 + 0.5, 0.0, 1.0 ), 0.92 );
      float kT = dot( kOc, uKitKeyW );
      if ( kT > 0.0 ) {
        float kDl = length( kOc - kT * uKitKeyW );
        float kPen = uKitOrbP.y * kT + 0.003;
        float kUm = ( 1.0 - smoothstep( kR - kPen, kR + kPen, kDl ) ) * min( 1.0, kR / ( 0.35 * kR + kPen ) );
        kOrbSh *= 1.0 - uKitOrbP.z * kOg.a * kUm;
        kOrbPool += kOg.a * exp( - kDl * kDl / ( 0.16 * kR * kR ) ) * smoothstep( 4.5 * kR, 1.4 * kR, kT ) * smoothstep( 0.0, 0.35, dot( kNw, uKitKeyW ) );
      }
      kOrbD += kOg.rgb * kForm;
      float kTr = dot( kOc, kRw );
      if ( kTr > 0.0 ) {
        float kCone = kR + kA2 * kTr * 1.6;
        kOrbS += ( uKitOrbBody * kOg.a + kOg.rgb * 2.5 ) * ( kR * kR / ( kCone * kCone ) ) * ( 1.0 - smoothstep( 0.55 * kCone, 1.25 * kCone, length( kOc - kTr * kRw ) ) );
      }
    }
  }
  kOrbSh = mix( 1.0, kOrbSh, kFade ); kOrbOc = mix( 1.0, kOrbOc, kFade ); kOrbPool *= kFade; kOrbD *= kFade; kOrbS *= kFade;
  kOrbSeat = mix( 1.0, kOrbSeat, kFade );
  reflectedLight.directDiffuse *= kOrbSh;
  reflectedLight.directSpecular *= kOrbSh;
  reflectedLight.indirectDiffuse *= kOrbOc;
  reflectedLight.indirectSpecular *= mix( 1.0, kOrbOc, 0.75 );
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect *= mix( 1.0, kOrbOc, 0.75 );
  #endif
  vec3 kPoolL = uKitPool * ( uKitOrbP.w * kOrbPool );
  reflectedLight.indirectDiffuse += material.diffuseContribution * ( kOrbD + kPoolL );
  // (a honed dark slate is still glossy enough to carry the pool; a metal shows it as a tinted glint)
  // (a brushed or satin metal has no diffuse term, but it scatters the ball's light broadly all the same:
  //  that is the amber wash a steel funnel takes when a charged marble sits in its cup)
  reflectedLight.indirectSpecular += material.specularColorBlended * ( kOrbS + kOrbD * ( material.metalness * mix( 0.25, 0.95, material.roughness ) ) )
    + mix( vec3( 0.10 ), material.specularColorBlended * 0.5, material.metalness ) * kPoolL;
  // last, over everything (the ball's own light and the dish's emissive caustic decal included), as the
  // screen-space AO did
  vec3 kSeat3 = mix( vec3( 0.20, 0.15, 0.10 ), vec3( 1.0 ), kOrbSeat );   // (a touch warm: the ball is amber glass)
  reflectedLight.directDiffuse *= kSeat3; reflectedLight.directSpecular *= kSeat3;
  reflectedLight.indirectDiffuse *= kSeat3; reflectedLight.indirectSpecular *= kSeat3;
  totalEmissiveRadiance *= kSeat3;                                    // (the dish's caustic decal is emissive)
}
`;
const FRAG_GLOW = /* glsl */`
if ( uKitGlow.w > 0.0 ) {
  vec2 kD = vKitPos.xz - uKitGlow.xy;
  totalEmissiveRadiance += uKitGlowColor * ( uKitGlow.w * exp( - dot( kD, kD ) * uKitGlow.z ) );
}
`;

function inject(src, anchor, code, mode = 'after') {
  if (!src.includes(anchor)) throw new Error('kit: shader anchor missing: ' + anchor);
  return src.replace(anchor, mode === 'replace' ? code : mode === 'before' ? code + '\n' + anchor : anchor + '\n' + code);
}

// which shared micro-surface a material uses when its extras do not say, and how often that texture
// tiles per world unit (512 px each: ~1500 texels per tile edge, repeating every third of a tile)
const MICRO_TILES = { ceramic: 3.0, board: 2.6, slate: 3.6, metal: 4.2 };
const microOf = (m) => (m.metalness > 0.4 ? 'metal' : /^Slate|^Bore/.test(m.name) ? 'slate' : /^Board|^Ground/.test(m.name) ? 'board' : 'ceramic');

// micro: { ceramic, board, slate, metal } textures; env: PMREM of the HDR studio, envGain: { diffuse, metal }
export function createKit({ micro = {}, brushGrain = createGrainTexture(), keyAngleDeg = 34, spinAxis = new THREE.Vector3(), env = null, envGain = {}, keyDir = new THREE.Vector3(0, 1, 0), look = {} } = {}) {
  // Karis: alpha' = alpha + tan(half angle) / 2 (we add in alpha^2 space, which is a touch softer)
  const area = { value: Math.tan(THREE.MathUtils.degToRad(keyAngleDeg / 2)) * 0.5 };
  const ao = { value: new THREE.Vector4(look.creviceKnee ?? 0.45, look.creviceKey ?? 0.75, look.warmGain ?? 0.5, look.multiBounce ?? 1.0) };
  const warm = { value: new THREE.Color(...(look.warmColor ?? [1.0, 0.56, 0.34])) };
  // the marbles, shared by every material: written once per frame by the viewer (the live ones first)
  const orbs = {
    uKitOrbN: { value: 0 },
    uKitOrb: { value: Array.from({ length: MAX_ORBS }, () => new THREE.Vector4()) },
    uKitOrbGlow: { value: Array.from({ length: MAX_ORBS }, () => new THREE.Vector4()) },
    uKitOrbSeat: { value: new Array(MAX_ORBS).fill(0) },
    uKitSeat: { value: new THREE.Vector2(look.seatShade ?? 2.5, look.seatTight ?? 1.3) },
    uKitKeyW: { value: keyDir.clone().normalize() },
    uKitOrbP: { value: new THREE.Vector4(look.orbContact ?? 0.9, look.orbPenumbra ?? 0.22, look.orbShadow ?? 0.62, look.orbPool ?? 1.0) },
    uKitOrbBody: { value: new THREE.Color(...(look.orbBody ?? [0.62, 0.30, 0.05])) },
    uKitPool: { value: new THREE.Color(...(look.orbPoolColor ?? [1.0, 0.60, 0.16])) },
  };
  // the moving parts' own little shadow map (the viewer draws it and sets the texture and the matrix)
  const movers = {
    uKitMov: { value: null },
    uKitMovMat: { value: new THREE.Matrix4() },
    uKitMovP: { value: new THREE.Vector4(look.moverShadow ?? 0.80, look.moverContact ?? 0.45, look.moverBias ?? 0.006, look.moverReach ?? 0.05) },
  };
  const OFF = { n: { value: 0 }, mov: { value: new THREE.Vector4(0, 0, 1, 1) } };
  const shared = { uKitBrushTex: { value: brushGrain }, uKitArea: area, uKitAO: ao, uKitWarm: warm, ...orbs, ...movers };

  // overrides (beyond the glTF extras): `orbs: false` a surface no marble lights or shades; `live: true` a
  // part that moves (it is not in the cached GTAO buffer; the movers' map shades it like everything else:
  // the height test keeps a part's top out of its own shadow and puts its flanks in it)
  function upgrade(src, overrides = {}) {
    const k = { ...(src.userData || {}), ...overrides };
    let m = src;
    if ((k.spin || k.coat) && !src.isMeshPhysicalMaterial) {
      m = new THREE.MeshPhysicalMaterial({
        name: src.name, color: src.color, metalness: src.metalness, roughness: src.roughness,
        aoMap: src.aoMap, aoMapIntensity: src.aoMapIntensity, map: src.map,
        emissive: src.emissive, emissiveIntensity: src.emissiveIntensity, side: src.side,
      });
      m.userData = src.userData;
    }
    if (k.spin) m.anisotropy = k.spin;
    if (k.coat) { m.clearcoat = k.coat; m.clearcoatRoughness = k.coatRough ?? 0.18; }
    if (k.ao !== undefined) m.aoMapIntensity = k.ao;
    // one studio for everything; dielectrics take it dimmer (their key is the shadowed light)
    const metal = m.metalness > 0.4;
    if (env) { m.envMap = env; m.envMapIntensity = (metal ? envGain.metal ?? 1 : envGain.diffuse ?? 1) * (k.env ?? 1.0); }
    const family = k.micro || microOf(m), grain = !!(k.grain && micro[family]);
    const g = k.groove || k.wind || [0, 1, 0.2], v = k.vignette || [0, 0, 1, 1, 0.1, 0];
    const tilt = k.wind ? k.windTilt : k.grooveTilt, line = k.wind ? k.windLine : k.grooveLine;
    const u = {
      ...shared,
      ...(k.orbs === false ? { uKitOrbN: OFF.n } : {}),
      ...(k.orbs === false ? { uKitMovP: OFF.mov } : {}),
      uKitAlpha: { value: k.live ? 0 : 1 },
      uKitGrain: { value: micro[family] || brushGrain },
      uKitGrainOn: { value: grain ? 1 : 0 },
      // spun metals keep a tighter key lobe: that is what draws the radial bow-tie streak
      uKitArea: (k.area ?? (k.spin ? 0.30 : 1)) === 1 ? area : { value: area.value * (k.area ?? 0.30) },
      uKitGrainP: { value: new THREE.Vector4(grain ? k.grain : 0, (MICRO_TILES[family] || 3) * (k.microScale ?? 1), grain ? k.grainRough || 0 : 0, grain ? k.mottle || 0 : 0) },
      uKitSpeck: { value: grain ? k.speck || 0 : 0 },
      // (a batch of several parts is drawn in the tile's space: its lathe axis then comes with the material)
      uKitSpinAxis: { value: Array.isArray(k.spinAxis) ? new THREE.Vector3(...k.spinAxis) : k.spinAxis || spinAxis },
      uKitGlow: { value: new THREE.Vector4(0, 0, 1, 0) },
      uKitGlowColor: { value: new THREE.Color(1.0, 0.5, 0.12) },
      uKitOcc: { value: new THREE.Vector4(0, 0, 1, 0) },
      uKitOccTint: { value: new THREE.Color(0.30, 0.17, 0.07) },
      uKitAoOpen: { value: k.aoOpen ?? 0 },
      uKitKeySpec: { value: k.keySpec ?? (metal ? 0.35 : 1.0) },
      // crown (height / pitch of the wire) -> flank tilt and how dark the line between two wires is
      uKitGroove: { value: new THREE.Vector4(g[0], g[1], tilt ?? g[2] * 3.2, line ?? 0.55) },
      uKitGrooveMode: { value: k.wind ? 2 : k.groove ? 1 : 0 },
      uKitWindAxis: { value: new THREE.Vector3(...(k.windAxis || [1, 0, 0])) },
      uKitBrush: { value: new THREE.Vector4(...(k.brush || [0, 1, 1, 0])) },
      uKitUnder: { value: new THREE.Vector4(...new THREE.Color(k.under || '#000000').toArray(), k.under ? k.underAmount ?? 1 : 0) },
      uKitVigA: { value: new THREE.Vector4(v[0], v[1], v[2], v[3]) },
      uKitVigB: { value: new THREE.Vector2(v[4], v[5]) },
      uKitFade: { value: new THREE.Vector4(0, 0, 1, 1) },
      uKitFadeW: { value: k.fade || 0 },
    };
    m.userData.kit = u;
    m.onBeforeCompile = (shader) => {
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
  return { upgrade, micro, area, ao, warm, orbs, movers };
}
