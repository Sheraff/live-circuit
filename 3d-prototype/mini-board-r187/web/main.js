// Mini-board viewer: eight tiles from one kit, six of them snapped into a live 3x3 circuit (Three.js r187,
// orthographic).
//
//   frame   scene (half-float, MSAA) -> AO composite (cached GTAO) -> UnrealBloomPass (HDR threshold)
//           -> finish (tone mapping + sRGB + warm vignette + dither)
//   static  the key's VSM shadow map and the GTAO buffer hold only things that do not move, so they are
//           built once and kept until a tile turns, the view changes or the camera moves ("static bake").
//           While a tile turns or the camera travels the GTAO is suspended (faded out, not re-traced) and
//           the turning tile gets a quarter-size shadow map; one clean rebuild follows when it settles.
//           Marbles are not in the GTAO buffer: the kit shades their contact analytically (kit.js).
//   budget  a live window draws at most 60 frames a second, at most 1.5 device pixels per CSS pixel, with
//           the bloom chain at most 960 px wide (?fps= ?dpr= ?bloomMax=). Captures (?size=) are exempt.
//   light   one Cycles-baked HDR softbox studio (assets/studio_env.hdr) for everything + a shadowed key
//
//   view "board"  Pulse Core -> Straight -> Elbow -> Booster Coil -> Elbow -> Straight -> Rail Cannon
//   solo views    one tile on the concept plinth, running the same animation code on a one-tile circuit
//                 (keys 8 / 9: the two Arc 1 mechanisms that are not on the board yet, Heavy Core and Aegis Clamp)
//
// Everything that moves is a pure function of the timeline `t`, so `?t=<seconds>` reproduces a frame
// exactly. Tracks are not authored here: each tile's metadata JSON carries the very segments its
// rails were swept on in Blender (assets/<tile>.json), and the circuit is those segments chained
// through the placements. Blender is Z-up, glTF/Three is Y-up: blender (x, y, z) -> three (x, z, -y).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { b2t, createKit, createShieldMaterial, MAX_ORBS } from './kit.js';
import { createMarbleMaterial, createGlowTexture } from './marble.js';

const params = new URLSearchParams(location.search);
const FIXED_SIZE = Number(params.get('size')) || 0;        // ?size=1024 -> exact square canvas (captures)
const FREEZE_T = params.has('t') ? Number(params.get('t')) : null;   // ?t=4.2 -> frozen timeline
const ZOOM = Number(params.get('zoom')) || 1;              // ?zoom=2.4 -> look-dev close-up
const SS = Number(params.get('ss')) || 1;                   // ?ss=2 -> supersampled fixed-size capture (what a 2x display shows)
const TONE = params.get('tm') || 'neutral';                // ?tm=aces|agx|neutral|linear -> tone-mapping comparison
const ROT0 = Number(params.get('rot')) || 0;                // ?rot=1 -> solo tile starts N quarter turns round
const flag = (name, dflt = true) => (params.has(name) ? params.get(name) !== '0' : dflt);
const FX = { bloom: flag('bloom'), gtao: flag('gtao'), vignette: flag('vig'), orbs: flag('orbs') };   // ?bloom=0 ?gtao=0 ?vig=0 ?orbs=0 (keys B / G / V)
// ?msaa=0|2|4|8 samples of the HDR scene target. Default: 4, or 2 on a 2x (Retina) display, where a CSS
// pixel already holds four device pixels. Fixed-size captures (?size=) always default to 4.
const MSAA = params.has('msaa') ? Number(params.get('msaa')) : null;
const msaaFor = (pixelRatio) => MSAA ?? (!FIXED_SIZE && pixelRatio >= 1.5 ? 2 : 4);
// Interactive pixel budget (README, "GPU budget"). None of it applies to a fixed-size capture.
//   ?dpr=2        exact device pixel ratio of the canvas. Default: the display's, at most 1.5, and at most
//                 4.5 M pixels in all (a 2x Retina panel at 1.5 is 56 % of the fragments, still above 1:1)
//   ?fps=0        uncapped (display rate). Default 60: a 120 Hz panel would do all of this twice
//   ?bloomMax=0   bloom chain at its stock size. Default: first mip at most 960 px on its longer side
const DPR = Number(params.get('dpr')) || 0, DPR_MAX = 1.5, PIXELS_MAX = 4.5e6;
const FPS_CAP = params.has('fps') ? Math.max(0, Number(params.get('fps')) || 0) : (FIXED_SIZE ? 0 : 60);
const BLOOM_MAX = params.has('bloomMax') ? Number(params.get('bloomMax')) || 0 : (FIXED_SIZE ? 0 : 960);
const pixelRatioFor = (w, h) => (FIXED_SIZE ? SS : DPR || +Math.min(window.devicePixelRatio, DPR_MAX, Math.sqrt(PIXELS_MAX / (w * h))).toFixed(3));
// GPU budget switches (README, "GPU budget"). Both caches on = the shipping path; 0 = the old per-frame path.
const CACHE = { gtao: flag('gtaoCache'), shadow: flag('shadowCache') };   // ?gtaoCache=0 ?shadowCache=0
// ?liveGtao=1 -> re-trace the AO around every marble and moving part, every frame (the previous default).
// It copies depth out of the full-size AO buffers each frame, which a tile-based GPU pays dearly for.
const LIVE_GTAO = flag('liveGtao', false);
const SEAT_SHADE = CACHE.gtao && !LIVE_GTAO && FX.gtao;     // a seated marble's contact shade is analytic instead (G does not toggle it)
const BLOOM_RES = Number(params.get('bloomRes')) || 1;      // ?bloomRes=0.5 -> bloom chain at half its stock size (stock: mip 0 is half the frame)
const ON_DEMAND = flag('idle');                             // ?idle=0 -> redraw every frame even when nothing changes
const PERF_HUD = params.get('perf') === '1';                // ?perf=1 -> frame time, draw calls, cache state
const DEBUG = params.get('debug') || '';                    // ?debug=ao|aoraw|normal|depth|bright -> look at one buffer
if (params.get('ui') === '0') document.body.classList.add('clean');
// ?look=file.json -> look-dev overrides merged over the glTF material extras (iteration without a re-export)
const LOOK = params.get('look') ? await (await fetch('./' + params.get('look'))).json() : {};

const TILE_TYPES = ['pulse_core', 'booster_coil', 'rail_cannon', 'straight_pipe', 'elbow_pipe', 'empty_ceramic', 'heavy_core', 'aegis_clamp', 'splitter'];
const VIEW_KEYS = ['board', ...TILE_TYPES.slice(0, 5), 'pipes', 'empty_ceramic', 'heavy_core', 'aegis_clamp', 'splitter'];   // keys 0..9, then S
const VIEW0 = VIEW_KEYS.includes(params.get('view')) ? params.get('view') : 'board';

// ---- studio rig: the same file drives blender/render_cycles.py --------------------------------
const rig = await (await fetch('./assets/studio_rig.json')).json();
const RIG = {
  elevation: rig.camera.elevationDeg, azimuth: rig.camera.azimuthDeg, orthoScale: rig.camera.orthoScale,
  target: b2t(...rig.camera.target),
  keyDir: b2t(...rig.key.dir).normalize(), keyStrength: rig.key.strength, keyColor: new THREE.Color(...rig.key.color),
  ground: new THREE.Color('#ECE8DC'),
};

// ---- renderer ------------------------------------------------------------------------------
const stage = document.getElementById('stage');
// (no canvas antialiasing: the scene is drawn into a multisampled half-float target and resolved there)
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!FIXED_SIZE });
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Khronos PBR Neutral keeps base-colour hue and saturation (README, "Tone mapping"). With the composer
// the scene is rendered scene-linear; the last pass ("finish") applies this operator and the sRGB transfer.
renderer.toneMapping = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, linear: THREE.LinearToneMapping }[TONE] || THREE.NeutralToneMapping;
renderer.toneMappingExposure = Number(params.get('exp')) || rig.post?.exposure || 1.0;
renderer.info.autoReset = false;                            // one composer frame = many render calls; count them all
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;              // wide, soft studio penumbra
// Nothing that casts into the shadow map moves on its own (marbles are shaded analytically), so three
// must not redraw and re-blur it every frame: bakeStatic() refreshes it when a caster really moved.
renderer.shadowMap.autoUpdate = !CACHE.shadow;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = RIG.ground.clone().multiplyScalar(0.985);

// ---- camera --------------------------------------------------------------------------------
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 4, 28);   // tight depth range: GTAO reads this buffer
const el = THREE.MathUtils.degToRad(RIG.elevation), az = THREE.MathUtils.degToRad(RIG.azimuth);
const camDir = b2t(Math.cos(el) * Math.sin(az), -Math.cos(el) * Math.cos(az), Math.sin(el)); // toward camera
const FRAME = { ortho: RIG.orthoScale, target: RIG.target.clone(), iso: new THREE.Vector3() };   // set per view
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minZoom = 0.5; controls.maxZoom = 8;
controls.enabled = false;

function resize() {
  const w = FIXED_SIZE || window.innerWidth, h = FIXED_SIZE || window.innerHeight;
  const pr = pixelRatioFor(w, h);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  composer.setPixelRatio(pr); composer.setSize(w, h);
  const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
  if (sceneRT.samples !== msaaFor(pr)) { sceneRT.samples = msaaFor(pr); sceneRT.dispose(); }   // (a window dragged to another display)
  sceneRT.setSize(buf.x, buf.y);
  gtao.setSize(buf.x, buf.y);
  if (LIVE_GTAO) for (const rt of [liveG, liveAO, livePD]) rt.setSize(buf.x, buf.y);
  // (the pass takes the frame size and starts its chain at half of it)
  const bloomScale = BLOOM_RES !== 1 ? BLOOM_RES : BLOOM_MAX > 0 ? Math.min(1, 2 * BLOOM_MAX / Math.max(buf.x, buf.y)) : 1;
  if (bloomScale !== 1) bloom.setSize(buf.x * bloomScale, buf.y * bloomScale);
  gtao.updatePdMaterial({ radius: POST.gtao.denoise.radius * pr });   // the denoise kernel is in pixels: keep its footprint on the board
  STATIC.ao = STATIC.snap = true; invalidate();                        // new buffers: the cached AO is gone
  const half = FRAME.ortho / 2, aspect = w / h;
  const hw = aspect >= 1 ? half * aspect : half, hh = aspect >= 1 ? half : half / aspect;
  camera.left = -hw; camera.right = hw; camera.top = hh; camera.bottom = -hh;
  camera.updateProjectionMatrix();
  settleCamera();
}
window.addEventListener('resize', resize);

// ---- environment: the Cycles-baked softbox studio (blender/bake_studio_hdr.py), shared by every tile -----
// One real HDR for everything: metals mirror its softboxes, cards and flags at full strength, dielectrics
// take it dimmer (their key is the shadowed directional light below, which stands in for the key softbox).
const ENV = { file: 'studio_env.hdr', diffuse: 0.5, metal: 1.0, ...(rig.env || {}), ...(LOOK.env || {}) };
const hdr = await new HDRLoader().loadAsync('./assets/' + ENV.file);
hdr.mapping = THREE.EquirectangularReflectionMapping;
const pmrem = new THREE.PMREMGenerator(renderer);
const envMap = pmrem.fromEquirectangular(hdr).texture;
scene.environment = envMap;
scene.environmentIntensity = ENV.diffuse;
// small mip-mapped cube of the same studio for the marble shader (blurred lookups via mip bias)
// (pre-blurred through PMREM: box-filtered mips of hard-edged softboxes would show as facets on the ball)
const cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
{
  const blurred = new THREE.Scene();
  blurred.background = hdr; blurred.backgroundBlurriness = 0.06;
  new THREE.CubeCamera(0.1, 10, cubeRT).update(renderer, blurred);
}

// shared micro-surface textures (tools/make_textures.py): RG slope, B satin mask, A albedo clouds + flecks
const texLoader = new THREE.TextureLoader();
const micro = Object.fromEntries(await Promise.all(['ceramic', 'board', 'slate', 'metal'].map(async (n) => {
  const t = await texLoader.loadAsync(`./assets/textures/micro_${n}.png`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return [n, t];
})));

const kit = createKit({ micro, keyAngleDeg: rig.key.angleDeg, env: envMap, envGain: ENV, keyDir: RIG.keyDir, look: { ...rig.look, ...(LOOK.look || {}) } });

// ---- lights --------------------------------------------------------------------------------
const key = new THREE.DirectionalLight(RIG.keyColor, RIG.keyStrength);
key.castShadow = true;
key.shadow.radius = LOOK.shadowRadius ?? 16; key.shadow.blurSamples = 32;
key.shadow.bias = -0.0006; key.shadow.normalBias = 0.004;
scene.add(key, key.target);
// The shadow frustum follows the view. Texel density is kept the same for one tile (2048 over 3.2)
// and for the board (4096 over 6.4), so the VSM penumbra has the same width in world units.
function setShadow(extent, size, centre) {
  if (key.shadow.mapSize.x !== size) {
    key.shadow.dispose(); key.shadow.map = null; key.shadow.mapPass = null;
    key.shadow.mapSize.set(size, size);
  }
  key.target.position.copy(centre);
  key.position.copy(centre).addScaledVector(RIG.keyDir, 8);
  Object.assign(key.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: 16 });
  key.shadow.camera.updateProjectionMatrix();
}

// ---- ground --------------------------------------------------------------------------------
// Most of the frame is empty tabletop. Only a rectangle around the board can show a shadow, a marble's
// light or (at any size that matters) the micro-grain, so only that rectangle runs the full kit
// material. The rest is the same material with those extras compiled out: no tri-planar grain (six
// texture reads), no shadow map, no marble loop. Lighting code and uniforms are otherwise identical,
// and the near material fades its extras to exactly zero along its rim (KIT_FADE), so the two meet
// on the same number: there is no seam to see. ?ground=full -> the old single plane; ?ground=debug
// tints the far part.
const GROUND = { mode: params.get('ground') || 'split', margin: 0.9, fade: 0.4, size: 30 };
const groundMaterial = (extras) => kit.upgrade(new THREE.MeshStandardMaterial({ name: 'Ground', color: RIG.ground, roughness: 0.9, metalness: 0 }), extras);
const groundNear = new THREE.Mesh(new THREE.BufferGeometry(), groundMaterial(
  { micro: 'board', grain: 0.16, grainRough: 0.08, mottle: 0.012, ...(GROUND.mode === 'full' ? {} : { fade: GROUND.fade }), ...((LOOK.materials || {}).Ground || {}) }));
const groundFar = new THREE.Mesh(new THREE.BufferGeometry(), groundMaterial({ micro: 'board', grain: 0, orbs: false }));
if (GROUND.mode === 'debug') groundFar.material.color.set('#E0B0C8');
groundNear.receiveShadow = true; groundFar.receiveShadow = false;
for (const g of [groundNear, groundFar]) { g.rotation.x = -Math.PI / 2; g.position.y = -0.03; scene.add(g); }
groundFar.visible = GROUND.mode !== 'full';
// near: the rectangle (cx +- hx, cz +- hz) in world xz; far: four trapezoids from its corners out to
// +-size. Both meshes use the very same corner coordinates, so the shared edges rasterise watertight.
function setGround(cx, cz, hx, hz) {
  if (GROUND.mode === 'full') { hx = hz = GROUND.size; cx = cz = 0; }
  const S = GROUND.size, cy = -cz;                              // the planes lie in their own XY: y = -world z
  const inner = [[cx - hx, cy - hz], [cx + hx, cy - hz], [cx + hx, cy + hz], [cx - hx, cy + hz]];
  const outer = [[-S, -S], [S, -S], [S, S], [-S, S]];
  const fill = (mesh, quads) => {
    const pos = [], nrm = [];
    for (const [a, b, c, d] of quads) for (const p of [a, b, c, a, c, d]) { pos.push(p[0], p[1], 0); nrm.push(0, 0, 1); }
    mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    mesh.geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    mesh.geometry.computeBoundingSphere();
  };
  fill(groundNear, [inner]);
  fill(groundFar, [0, 1, 2, 3].map((i) => [outer[i], outer[(i + 1) % 4], inner[(i + 1) % 4], inner[i]]));
  groundNear.material.userData.kit.uKitFade.value.set(cx, cy, hx, hz);
}

// ---- post-processing ---------------------------------------------------------------------------
// Scene-linear half-float all the way to the last pass, so an LED at radiance 6 is still 6 when the
// bloom reads it, and the same code path runs on SwiftShader and on any real GPU.
const POST = {
  gtao: { radius: 0.13, thickness: 0.30, distanceExponent: 1.0, distanceFallOff: 1.0, scale: 1.0, samples: 16, intensity: 0.80,
    // depthPhi is a distance in world units: the stock 2.0 would blur AO straight across a 0.1-high tray wall
    denoise: { lumaPhi: 10, depthPhi: 0.04, normalPhi: 3, radius: 5, rings: 2, samples: 12 } },
  bloom: { threshold: 1.15, knee: 0.35, strength: 0.42, radius: 0.55 },
  vignette: { inner: 0.62, outer: 1.42, strength: 0.34, tint: [0.80, 0.70, 0.56] },
  ...(rig.post || {}), ...(LOOK.post || {}),
};
// What is drawn every frame and what is not (README, "GPU budget"):
//   every frame   the scene into ONE multisampled half-float target, then four full-screen draws
//                 (AO composite, bloom, tone map + finish). The composer's own ping-pong targets carry
//                 no MSAA and no depth: only the scene needs either.
//                 (?liveGtao=1 only: + per moving thing, its AO re-traced in a rectangle around it)
//   on change     the key's shadow map and the GTAO buffer, in bakeStatic() further down
//   in motion     (a tile turning, the camera travelling) no GTAO at all, a quarter-size shadow map
const STATIC = { shadow: true, ao: true, snap: true };                  // dirty flags of the static bake (snap: no cross-fade, the old AO is of another picture)
// camStill: seconds since the camera last moved; fade: how much of the AO the composite shows (0 while it is stale)
const MOTION = { camStill: Infinity, fade: 1, settle: 0.15, fadeOut: 0.08, fadeIn: 0.22 };
const RENDER = { dirty: true };                                          // something on screen changed while paused
const invalidate = () => { RENDER.dirty = true; };
const sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: msaaFor(pixelRatioFor(window.innerWidth, window.innerHeight)) });
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
{
  const scenePass = new RenderPass(scene, camera), draw = scenePass.render.bind(scenePass);
  scenePass.render = (r, write, _read, dt, mask) => draw(r, write, sceneRT, dt, mask);
  composer.addPass(scenePass);
}

// GTAOPass is not a composer pass any more: it is the baker. bakeStatic() runs its depth / normal redraw,
// its AO trace and its denoise only when the static scene or the camera changed, and the composite
// below multiplies the kept result onto every frame (one full-screen draw instead of 70-odd).
// Marbles are not in that buffer (they would leave ghosts): the kit shader grounds them analytically.
// The Pulse Core plunger and the cannon barrel are in it, posed at rest, like in the shadow map.
// ?liveGtao=1 leaves those out as well and traces all of them live, in a rectangle around each one:
// traceLiveAO().
const gtao = new GTAOPass(scene, camera, 4, 4, undefined,
  { radius: POST.gtao.radius, thickness: POST.gtao.thickness, distanceExponent: POST.gtao.distanceExponent, distanceFallOff: POST.gtao.distanceFallOff, scale: POST.gtao.scale, samples: POST.gtao.samples, screenSpaceRadius: false },
  POST.gtao.denoise);
gtao.blendIntensity = POST.gtao.intensity;
gtao.output = GTAOPass.OUTPUT.Off;                          // trace + denoise only; the composite pass shows it
{
  // GTAOPass seeds the rotation noise of its denoise from Math.random, so no two page loads drew the
  // same picture. A fixed seed makes a frozen frame reproducible (and before / after diffs exact).
  let seed = 0x2F6E2B1;
  const random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const simplex = new SimplexNoise({ random }), n = 64, data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const k = (i * n + j) * 4;
    data[k] = (simplex.noise(i, j) * 0.5 + 0.5) * 255; data[k + 1] = (simplex.noise(i + n, j) * 0.5 + 0.5) * 255;
    data[k + 2] = (simplex.noise(i, j + n) * 0.5 + 0.5) * 255; data[k + 3] = (simplex.noise(i + n, j + n) * 0.5 + 0.5) * 255;
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.needsUpdate = true;
  gtao.pdNoiseTexture.dispose(); gtao.pdNoiseTexture = tex; gtao.pdMaterial.uniforms.tNoise.value = tex;
}
const aoFull = gtao.gtaoMaterial;
// Only solid, static geometry may write the depth / normal buffer the AO is traced in: additive halos,
// the energy bolt and the baked contact decals would cast occlusion as if they were cards, and a marble
// or a plunger mid-stroke would leave its ghost in the cached buffer.
const noAO = new Set();
const LIVE_LAYER = 1;                                       // what moves is also on this layer: marbles + the current view's movers
const liveObjects = function* () { for (const m of marbles) yield m.mesh; if (LIVE_GTAO && current) for (const m of current.movers) yield m.obj; };
{
  const hide = gtao._overrideVisibility.bind(gtao);
  gtao._overrideVisibility = () => {
    hide();
    for (const o of noAO) if (o.visible) { o.visible = false; gtao._visibilityCache.push(o); }
    if (CACHE.gtao && !gtao.keepLive) for (const o of liveObjects()) if (o.visible) { o.visible = false; gtao._visibilityCache.push(o); }
  };
}
// AO composite: scene x mix(1, AO, intensity), the arithmetic of GTAOPass's own blend, in one draw.
// The scene's alpha is 1 everywhere except on a marble (marble.js writes 0): a marble is not in the
// cached buffer, so the AO found at its pixels belongs to the rails behind it and is skipped (uMask).
const QUAD_VS = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;
const AO_BLEND_FS = /* glsl */`
  uniform sampler2D tScene, tAO;
  uniform float uIntensity, uMask;
  varying vec2 vUv;
  void main() {
    vec4 scene = texture2D( tScene, vUv );
    float k = uIntensity * mix( 1.0, clamp( scene.a, 0.0, 1.0 ), uMask );
    gl_FragColor = vec4( scene.rgb * mix( vec3( 1.0 ), texture2D( tAO, vUv ).rgb, k ), 1.0 );
  }`;
const aoPass = new ShaderPass({ name: 'AOComposite', uniforms: { tScene: { value: null }, tAO: { value: null }, uIntensity: { value: 0 }, uMask: { value: CACHE.gtao && !LIVE_GTAO ? 1 : 0 } }, vertexShader: QUAD_VS, fragmentShader: AO_BLEND_FS }, 'none');
const aoBlend = aoPass.material;
aoBlend.uniforms.tScene.value = sceneRT.texture;            // (set here: ShaderPass clones its uniforms, and a render-target texture cannot be cloned)
aoBlend.uniforms.tAO.value = gtao.pdRenderTarget.texture;

// ---- live AO: marbles and moving parts (?liveGtao=1 only) ----------------------------------------------
// A moving thing changes the AO only within the AO radius of itself on screen. So, per frame: copy the
// static depth + normals of that neighbourhood, draw the thing into the copy, re-run the AO trace and
// the denoise there, and let the composite read those pixels from the live buffers. Same shaders, same
// noise, same inputs as a full-frame pass: the pixels are the ones a per-frame GTAO would have
// produced, for a few percent of its fragments and four full-screen-quad draws per rectangle.
const liveDepth = new THREE.DepthTexture();
liveDepth.format = THREE.DepthStencilFormat; liveDepth.type = THREE.UnsignedInt248Type;
const liveG = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType, depthTexture: liveDepth });
const liveAO = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
const livePD = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
const gCopy = new THREE.ShaderMaterial({
  uniforms: { tNormal: { value: gtao.normalRenderTarget.texture }, tDepth: { value: gtao.normalRenderTarget.depthTexture } },
  vertexShader: QUAD_VS,
  fragmentShader: /* glsl */`
    uniform sampler2D tNormal;
    uniform highp sampler2D tDepth;
    varying vec2 vUv;
    void main() { gl_FragColor = texture2D( tNormal, vUv ); gl_FragDepth = texture2D( tDepth, vUv ).r; }`,
  blending: THREE.NoBlending, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true });
// the baker's own trace / denoise programs, reading the live G-buffer (every other uniform is shared)
const aoLive = new THREE.ShaderMaterial({ defines: { ...aoFull.defines }, vertexShader: aoFull.vertexShader, fragmentShader: aoFull.fragmentShader,
  blending: THREE.NoBlending, depthTest: false, depthWrite: false });
aoLive.uniforms = { ...aoFull.uniforms, tNormal: { value: liveG.texture }, tDepth: { value: liveDepth } };
const pdLive = new THREE.ShaderMaterial({ defines: { ...gtao.pdMaterial.defines }, vertexShader: gtao.pdMaterial.vertexShader, fragmentShader: gtao.pdMaterial.fragmentShader,
  depthTest: false, depthWrite: false });
pdLive.uniforms = { ...gtao.pdMaterial.uniforms, tDiffuse: { value: liveAO.texture }, tNormal: { value: liveG.texture }, tDepth: { value: liveDepth } };
const aoBlendLive = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: AO_BLEND_FS });
aoBlendLive.uniforms = { ...aoBlend.uniforms, tAO: { value: livePD.texture } };

// Rectangles (x0, y0, x1, y1 in pixels of the AO buffers): `o` holds the pixels whose raw AO a moving
// thing can change; each later stage reads a margin of the one before it, hence c / a / g.
const LIVE = { n: 0, o: [], c: [], a: [], g: [] };
const _v = new THREE.Vector3();
function liveRects() {
  const W = gtao.width, H = gtao.height, ppw = H * camera.zoom / (camera.top - camera.bottom);      // pixels per world unit
  const reach = Math.ceil(POST.gtao.radius * ppw) + 2, blur = Math.ceil(gtao.pdMaterial.uniforms.radius.value) + 2;   // AO radius, denoise radius
  let n = 0;
  const add = (x0, y0, x1, y1) => {
    x0 -= reach; y0 -= reach; x1 += reach; y1 += reach;
    if (x1 <= 0 || y1 <= 0 || x0 >= W || y0 >= H) return;                 // off screen
    for (let i = 0; i < n; i++) {                                         // overlapping neighbourhoods (barrel + its glow strip, plunger + seated marble) share one
      const r = LIVE.o[i];
      if (x0 > r.z + 2 * blur || x1 < r.x - 2 * blur || y0 > r.w + 2 * blur || y1 < r.y - 2 * blur) continue;
      x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.z); y1 = Math.max(y1, r.w);
      LIVE.o[i].copy(LIVE.o[--n]); i = -1;                                // merged: drop it and test the union against the rest again
    }
    (LIVE.o[n++] ||= new THREE.Vector4()).set(x0, y0, x1, y1);
  };
  const px = (v) => { v.project(camera); v.x = (v.x * 0.5 + 0.5) * W; v.y = (v.y * 0.5 + 0.5) * H; return v; };
  for (const m of marbles) {
    if (!m.mesh.visible) continue;
    const r = SPEC.marbleR * m.mesh.scale.x * ppw;
    px(_v.setFromMatrixPosition(m.mesh.matrixWorld));
    add(_v.x - r, _v.y - r, _v.x + r, _v.y + r);
  }
  for (const m of current.movers) {
    m.obj.updateWorldMatrix(false, false);                                // (its controller just moved it)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < 8; k++) {
      px(_v.set(k & 1 ? m.box.max.x : m.box.min.x, k & 2 ? m.box.max.y : m.box.min.y, k & 4 ? m.box.max.z : m.box.min.z).applyMatrix4(m.obj.matrixWorld));
      x0 = Math.min(x0, _v.x); y0 = Math.min(y0, _v.y); x1 = Math.max(x1, _v.x); y1 = Math.max(y1, _v.y);
    }
    add(x0, y0, x1, y1);
  }
  const grow = (list, i, r, d) => (list[i] ||= new THREE.Vector4()).set(Math.max(0, Math.floor(r.x - d)), Math.max(0, Math.floor(r.y - d)), Math.min(W, Math.ceil(r.z + d)), Math.min(H, Math.ceil(r.w + d)));
  for (let i = 0; i < n; i++) { grow(LIVE.c, i, LIVE.o[i], blur); grow(LIVE.a, i, LIVE.o[i], 2 * blur); grow(LIVE.g, i, LIVE.o[i], 2 * blur + reach + 1); }
  return (LIVE.n = n);
}
const scissored = (target, r, material, clear) => {
  target.scissor.set(r.x, r.y, r.z - r.x, r.w - r.y); target.scissorTest = true;
  gtao._renderPass(renderer, material, target, clear, 1.0);
  target.scissorTest = false;
};
function traceLiveAO() {
  if (!liveRects()) return 0;
  for (let i = 0; i < LIVE.n; i++) scissored(liveG, LIVE.g[i], gCopy);                    // static depth + normals around each of them
  // + the moving things themselves: the scene again, but only its LIVE_LAYER, as normals
  const auto = renderer.autoClear, background = scene.background;
  renderer.autoClear = false; scene.background = null;                                    // (a colour background would clear the copy)
  scene.overrideMaterial = gtao.normalMaterial; camera.layers.set(LIVE_LAYER);
  renderer.setRenderTarget(liveG); renderer.render(scene, camera);
  camera.layers.set(0); scene.overrideMaterial = null;
  renderer.autoClear = auto; scene.background = background;
  for (let i = 0; i < LIVE.n; i++) scissored(liveAO, LIVE.a[i], aoLive, 0xffffff);         // AO trace
  for (let i = 0; i < LIVE.n; i++) scissored(livePD, LIVE.c[i], pdLive, 0xffffff);         // denoise
  return LIVE.n;
}
// ?debug=ao|aoraw|normal|depth: show one of the baker's buffers instead of the composite
const aoDebug = (live = false) => {
  if (DEBUG === 'depth') return live ? null : gtao.depthRenderMaterial;
  const tex = (live ? { ao: livePD.texture, aoraw: liveAO.texture, normal: liveG.texture }
    : { ao: gtao.pdRenderTarget.texture, aoraw: gtao.gtaoRenderTarget.texture, normal: gtao.normalRenderTarget.texture })[DEBUG];
  if (!tex) return null;
  gtao.copyMaterial.uniforms.tDiffuse.value = tex; gtao.copyMaterial.blending = THREE.NoBlending;
  return gtao.copyMaterial;
};
{
  // the composite, then the same draw again inside each live rectangle, reading the live AO
  const blend = aoPass.render.bind(aoPass);
  aoPass.render = (r, write, read, dt, mask) => {
    blend(r, write, read, dt, mask);
    if (!LIVE.n) return;
    const material = aoPass.material === aoBlend ? aoBlendLive : aoDebug(true);
    if (material) for (let i = 0; i < LIVE.n; i++) scissored(write, LIVE.c[i], material);
  };
}
composer.addPass(aoPass);

const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), POST.bloom.strength, POST.bloom.radius, POST.bloom.threshold);
// Stock high-pass lets a pixel through whole once it crosses the threshold, so a ceramic bevel at 1.2
// would bloom as hard as an LED at 1.2. This one passes only what lies ABOVE the threshold, with a
// soft knee: surfaces lit by the studio stay razor sharp, emitters carry the glow.
bloom.materialHighPassFilter.fragmentShader = /* glsl */`
  uniform sampler2D tDiffuse;
  uniform float luminosityThreshold;
  uniform float smoothWidth;
  varying vec2 vUv;
  void main() {
    vec3 c = clamp( texture2D( tDiffuse, vUv ).rgb, 0.0, 48.0 );
    float v = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    float k = max( v - luminosityThreshold, 0.0 );
    k = k * k / ( k + smoothWidth );
    gl_FragColor = vec4( c * ( k / max( v, 1e-4 ) ), 1.0 );
  }`;
bloom.highPassUniforms.smoothWidth.value = POST.bloom.knee;
bloom.enabled = FX.bloom;
composer.addPass(bloom);

// Last pass, straight to the canvas: tone mapping + sRGB (three's own chunks, the ones OutputPass
// uses: this material is drawn to the screen, so the renderer hands it its tone mapping and output
// colour space), then the photographic finish in display space: a delicate warm fall-off toward the
// corners of the frame (the concept sheets have it) and a triangular dither, so the long cream
// gradients cannot band. One full-screen draw; it used to be OutputPass + a second pass.
const finish = new ShaderPass({
  name: 'Finish',
  uniforms: { tDiffuse: { value: null }, uVig: { value: new THREE.Vector3(POST.vignette.inner, POST.vignette.outer, FX.vignette ? POST.vignette.strength : 0) },
    uTint: { value: new THREE.Color(...POST.vignette.tint) } },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec3 uVig, uTint;
    varying vec2 vUv;
    float hash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
    void main() {
      gl_FragColor = texture2D( tDiffuse, vUv );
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
composer.addPass(finish);
if (DEBUG === 'bright') {            // what the bloom sees (x4, so faint contributions show)
  composer.removePass(bloom); FX.gtao = false;                  // (the AO composite stays, as a plain copy of the scene)
  const bright = new ShaderPass({ uniforms: { tDiffuse: { value: null }, luminosityThreshold: bloom.highPassUniforms.luminosityThreshold, smoothWidth: bloom.highPassUniforms.smoothWidth },
    vertexShader: finish.material.vertexShader, fragmentShader: bloom.materialHighPassFilter.fragmentShader.replace('vec4( c * ( k / max( v, 1e-4 ) ), 1.0 )', 'vec4( c * ( k / max( v, 1e-4 ) ) * 4.0, 1.0 )') });
  composer.insertPass(bright, 2);
}

// ---- assets --------------------------------------------------------------------------------
const draco = new DRACOLoader().setDecoderPath('./vendor/draco/');
const loader = new GLTFLoader().setDRACOLoader(draco);
const manifest = await (await fetch('./assets/manifest.json')).json();
const SPEC = manifest.spec;                                 // the kit numbers the tiles were built on
const BOARD_FILES = ['board_showcase', 'board_3x3', 'board_2x1'];
const [tileAssets, boardAssets] = await Promise.all([
  Promise.all(TILE_TYPES.map(async (t) => [t, await loader.loadAsync(`./assets/${t}.glb`), await (await fetch(`./assets/${t}.json`)).json()])),
  Promise.all(BOARD_FILES.map(async (b) => [b, await loader.loadAsync(`./assets/${b}.glb`)])),
]);

// look-dev overrides: { materials: { Name: { color, roughness, metalness, ...kit extras } } }
function applyLook(m) {
  const o = (LOOK.materials || {})[m.name];
  if (!o) return {};
  if (o.color) m.color.set(o.color);
  if (o.roughness !== undefined) m.roughness = o.roughness;
  if (o.metalness !== undefined) m.metalness = o.metalness;
  return o;
}
// materials that carry the "something is seated here" shader decals (caustic + contact occlusion)
const DISH_MATERIALS = { pulse_core: ['Gold', 'Champagne'], rail_cannon: ['Brass', 'Champagne'], heavy_core: ['Gold', 'Champagne'], aegis_clamp: ['Brass', 'Champagne'] };

// One library entry per tile type. Placements are clones: geometry, materials and textures are shared,
// so a board costs one draw per part per tile and zero extra bytes.
const lib = {};
let marbleGeometry = null;
for (const [type, gltf, meta] of tileAssets) {
  const mats = {}, casters = new Set(meta.casters);
  let tris = 0;
  const drop = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.name === 'MarbleGlass') { marbleGeometry = o.geometry; drop.push(o); return; }   // marbles are pooled below
    tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    // multi-material meshes arrive as a Group of primitives named after the node: inherit the flag
    const owner = o.parent && o.parent.isGroup && casters.has(o.parent.name) ? o.parent.name : o.name;
    o.castShadow = casters.has(owner); o.receiveShadow = true;
    if (m.name === 'ContactShadow') {
      // an unlit multiply-style decal: lighting must not brighten it
      o.castShadow = false; o.receiveShadow = false; o.renderOrder = 2;
      o.material = mats.ContactShadow ||= new THREE.MeshBasicMaterial({ map: m.map, transparent: true, depthWrite: false, opacity: (LOOK.contact ?? 0.50),
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, name: 'ContactShadow' });
      o.userData.noAO = true;
      return;
    }
    if (meta.emissive.includes(owner)) { o.castShadow = false; o.receiveShadow = false; }
    if (m.name === 'SparkWarm') {
      // the Splitter's glint: light, not a surface. One additive HDR star drawn over everything; its
      // controller turns it to the camera, scales it and sets its level. Hidden until a marble parts
      o.material = mats[m.name] ||= new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.76, 0.42), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, name: m.name });
      o.castShadow = false; o.receiveShadow = false; o.userData.noAO = true; o.renderOrder = 6; o.visible = false;
      return;
    }
    if (m.userData.shield) {
      // the Aegis Clamp's energy pane: one blended layer (kit.js createShieldMaterial). It is light, not
      // a solid: it stays out of the depth / normal buffer the GTAO is traced in, like the halos.
      o.material = mats[m.name] ||= createShieldMaterial(m, { env: envMap, envIntensity: ENV.metal, overrides: applyLook(m) });
      o.userData.noAO = true; o.renderOrder = 4;
      return;
    }
    o.material = mats[m.name] ||= kit.upgrade(m, { glow: (DISH_MATERIALS[type] || []).includes(m.name), ...applyLook(m) });
  });
  drop.forEach((o) => o.removeFromParent());
  lib[type] = { type, meta, scene: gltf.scene, mats, tris };
}
const boards = {};
for (const [name, gltf] of boardAssets) {
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.receiveShadow = true;
    o.castShadow = o.name === 'Board';
    if (o.name === 'Board') {
      // delicate warm burn toward the slab edge, sized from the slab itself (any board gets it)
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox, c = bb.getCenter(new THREE.Vector3()), h = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      o.material = kit.upgrade(o.material, { vignette: [c.x, c.z, h.x, h.z, 0.42, 0.075], ...applyLook(o.material) });
    } else {
      o.material = kit.upgrade(o.material, applyLook(o.material));
      o.material.polygonOffset = true; o.material.polygonOffsetFactor = -2; o.material.polygonOffsetUnits = -2; o.castShadow = false;
      o.userData.noAO = true;
    }
  });
  boards[name] = gltf.scene;
}

// ---- small math ------------------------------------------------------------------------------
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const easeOutCubic = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const easeOutBack = (x) => { x = clamp01(x); const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const lerp = (a, b, t) => a + (b - a) * t;
const PORT_DIR = { E: [1, 0], N: [0, 1], W: [-1, 0], S: [0, -1] };
const rot2 = (x, y, q) => { q = ((q % 4) + 4) % 4; return q === 0 ? [x, y] : q === 1 ? [-y, x] : q === 2 ? [-x, -y] : [y, -x]; };
const portOf = (dx, dy) => Object.keys(PORT_DIR).find((p) => PORT_DIR[p][0] === Math.round(dx) && PORT_DIR[p][1] === Math.round(dy));
// centre height of a marble of radius r riding both rails (same formula as blender/spec.py)
const rideZ = (r) => SPEC.railZ + Math.sqrt((r + SPEC.railR) ** 2 - (SPEC.railGauge / 2) ** 2);
const ROLL_R = SPEC.marbleRideZ - SPEC.railZ;               // rolling radius: centre above the two contact points

// ---- timeline constants --------------------------------------------------------------------------
// One marble every `period`. The Pulse Core cycle (charge -> kick -> respawn) is phase-locked to it.
const T = { period: 3.0, chargeStart: 0.35, fire: 1.5, respawn: 2.35, respawnDur: 0.5, v0: 0.85, v1: 1.15 };
T.launchDur = 0.5 * 1.225 / T.v0;                           // the launch curve ends at the port with speed v0
const SINK = { drop: 0.24, absorb: 0.56, fire: 0.80, bolt: 0.50 };   // Rail Cannon, seconds after the marble leaves the rails
// Aegis Clamp, on the same clock: the marble drops into the cup, the jaws grip it, the shield rises and
// holds; then the marble is spent into the shield (`absorb` .. `fire`), the jaws let go and the pane sinks
// back into its slot in time for the next marble.
const AEGIS = { drop: 0.24, grip: [0.20, 0.46], rise: [0.42, 0.76], absorb: 2.02, fire: 2.40, release: [2.36, 2.62], sink: [2.34, 2.74] };
const SINKS = { rail_cannon: SINK, aegis_clamp: AEGIS };
// Heavy Core: the Pulse Core's cycle, counted out loud. Its three charge bars light one per tick between
// chargeStart and fire; all three flash on the kick and go dark.
const HEAVY = { ticks: 3, on: 0.10, cock: -0.018 };
const LEAD = 0.12;                                          // fade-in / fade-out run outside an open port
// Splitter: the marble is gone `swap` seconds after it meets the prow, its two halves are there by then;
// the spark is a flash (time constant `flash`) over a small ember that lingers on the edge (`glint`)
const SPLIT = { swap: 0.05, flash: 0.15, glint: 0.80 };

// ---- circuits -----------------------------------------------------------------------------------
// layout: tiles in travel order as [type, column, row, quarter turns CCW]
const LAYOUTS = {
  board: { board: 'board_3x3', cells: [3, 3], ortho: 4.72, target: [0.0, 0.0, 0.08], shadow: [3.2, 4096],
    tiles: [['pulse_core', 0, 0, 1], ['straight_pipe', 0, 1, 1], ['elbow_pipe', 0, 2, 3], ['booster_coil', 1, 2, 0],
      ['elbow_pipe', 2, 2, 2], ['straight_pipe', 2, 1, 1], ['rail_cannon', 2, 0, 3]],
    // off the circuit: a blank tray between the Pulse Core and the Rail Cannon; the centre cell stays bare board
    decor: [['empty_ceramic', 1, 0, 0]] },
  pipes: { board: 'board_2x1', cells: [2, 1], ortho: 3.1, target: [0.0, 0.0, 0.05], shadow: [2.2, 4096],
    tiles: [['straight_pipe', 0, 0, 0], ['elbow_pipe', 1, 0, 2]] },
};
// (a tile with no track, kind "blank", is decor: it is placed and lit like any other but owns no circuit)
for (const [t, , meta] of tileAssets) LAYOUTS[t] = { board: 'board_showcase', cells: [1, 1], ortho: RIG.orthoScale, target: rig.camera.target, shadow: [1.6, 2048],
  tiles: meta.kind === 'blank' ? [] : [[t, 0, 0, 0]], decor: meta.kind === 'blank' ? [[t, 0, 0, 0]] : [], solo: true };

function sampleSegments(segs, reverse, ds = 0.004) {
  const pts = [];
  for (const g of segs) {
    if (g.type === 'line') {
      const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1], len = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(len / ds));
      for (let i = pts.length ? 1 : 0; i <= n; i++) pts.push({ x: g.a[0] + dx * i / n, y: g.a[1] + dy * i / n, tx: dx / len, ty: dy / len });
    } else {
      const sweep = g.a1 - g.a0, sg = Math.sign(sweep), n = Math.max(1, Math.ceil(Math.abs(sweep) * g.r / ds));
      for (let i = pts.length ? 1 : 0; i <= n; i++) {
        const a = g.a0 + sweep * i / n;
        pts.push({ x: g.c[0] + g.r * Math.cos(a), y: g.c[1] + g.r * Math.sin(a), tx: -sg * Math.sin(a), ty: sg * Math.cos(a) });
      }
    }
  }
  if (reverse) { pts.reverse(); for (const p of pts) { p.tx = -p.tx; p.ty = -p.ty; } }
  return pts;
}

function buildTrack(placed) {
  if (!placed.length) return { pts: [], length: 0, source: false, sink: false, split: false, sOn: 0, sOff: 0, seamGap: 0, seamKink: 0, problems: [] };   // decor only
  const P = [];
  let seamGap = 0, seamKink = 0;
  const problems = [];
  placed.forEach((pl, i) => {
    const meta = lib[pl.type].meta, prev = placed[i - 1];
    let reverse = false;
    if (meta.kind === 'through') {
      // which of its two ports does the marble come in through? (the side facing the previous tile)
      const inWorld = prev ? portOf(prev.cx - pl.cx, prev.cy - pl.cy) : null;
      const inLocal = inWorld ? portOf(...rot2(...PORT_DIR[inWorld], -pl.q)) : meta.ports[0];
      if (inLocal === meta.ports[1]) reverse = true;
      else if (inLocal !== meta.ports[0]) problems.push(`${pl.type}@${pl.c},${pl.r}: no port faces the previous tile`);
    }
    pl.reverse = reverse;
    const local = sampleSegments(meta.path, reverse);
    pl.i0 = P.length;
    local.forEach((p, j) => {
      const [x, y] = rot2(p.x, p.y, pl.q), [tx, ty] = rot2(p.tx, p.ty, pl.q);
      const w = { x: x + pl.cx, y: y + pl.cy, tx, ty };
      if (j === 0 && P.length) {                             // a seam: the two tiles must agree on it
        const e = P[P.length - 1];
        seamGap = Math.max(seamGap, Math.hypot(e.x - w.x, e.y - w.y));
        seamKink = Math.max(seamKink, 1 - (e.tx * w.tx + e.ty * w.ty));
        return;
      }
      P.push(w);
    });
    pl.i1 = P.length - 1;
  });
  const first = placed[0], last = placed[placed.length - 1];
  const source = lib[first.type].meta.kind === 'source', sink = lib[last.type].meta.kind === 'sink';
  const split = lib[last.type].meta.kind === 'splitter';     // the track ends on its blade; two short tracks leave it (buildView)
  // open ends: a short straight run outside the port, where the marble fades in / out
  const run = (p, sign, n = 30) => Array.from({ length: n }, (_, i) => {
    const d = sign * LEAD * (sign < 0 ? (n - i) / n : (i + 1) / n);
    return { x: p.x + p.tx * d, y: p.y + p.ty * d, tx: p.tx, ty: p.ty };
  });
  const head = source ? [] : run(P[0], -1), tail = sink || split ? [] : run(P[P.length - 1], 1);
  const pts = [...head, ...P, ...tail];
  let s = 0;
  const q = new THREE.Quaternion(), dq = new THREE.Quaternion(), axis = new THREE.Vector3();
  pts.forEach((p, i) => {
    if (i) {
      const a = pts[i - 1], d = Math.hypot(p.x - a.x, p.y - a.y);
      s += d;
      axis.set(-p.ty, 0, -p.tx).normalize();                // up x travel, in three space (travel = (tx, 0, -ty))
      q.premultiply(dq.setFromAxisAngle(axis, d / ROLL_R));
    }
    p.s = s; p.q = q.clone();
  });
  placed.forEach((pl) => { pl.s0 = pts[pl.i0 + head.length].s; pl.s1 = pts[pl.i1 + head.length].s; });
  return { pts, length: s, source, sink, split, sOn: head.length ? pts[head.length].s : 0, sOff: pts[pts.length - 1 - tail.length].s, seamGap, seamKink, problems };
}

function locate(arr, key, v) {                              // largest i with arr[i][key] <= v
  let lo = 0, hi = arr.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (arr[mid][key] <= v) lo = mid; else hi = mid - 1; }
  return lo;
}
const _qa = new THREE.Quaternion();
function trackAt(track, key, v, out) {
  const P = track.pts, i = Math.min(locate(P, key, v), P.length - 2), a = P[i], b = P[i + 1];
  const f = clamp01((v - a[key]) / Math.max(b[key] - a[key], 1e-9));
  out.x = lerp(a.x, b.x, f); out.y = lerp(a.y, b.y, f); out.tx = lerp(a.tx, b.tx, f); out.ty = lerp(a.ty, b.ty, f);
  out.s = lerp(a.s, b.s, f);
  out.q.copy(a.q).slerp(_qa.copy(b.q), f);
  return out;
}

// ---- marbles: a small pool shared by every view ------------------------------------------------------
const POOL = 4;
const boxes = (rig.studio || rig.tent).softboxes;            // the panels baked into the HDR
const keyCard = boxes.find((c) => c.name.startsWith('key softbox'));
const fillCard = boxes.find((c) => c.name.startsWith('fill'));
const glowTex = createGlowTexture();
const BELOW = { gold: new THREE.Color(0.80, 0.45, 0.11), coil: new THREE.Color(0.52, 0.27, 0.15), rail: new THREE.Color(0.26, 0.17, 0.11) };
const GLOW_COOL = new THREE.Color(1.0, 0.40, 0.04), GLOW_HOT = new THREE.Color(1.0, 0.52, 0.10);
// the marble as a light on its surroundings (kit.js KIT_ORBS): colour x (base + gain * glow)
const ORB = { light: [1.0, 0.50, 0.11], base: 0.10, gain: 2.6, ...(LOOK.orb || {}) };
const _wp = new THREE.Vector3();
const marbles = Array.from({ length: POOL }, () => {
  // the marble's satin blooms are the same two softboxes the metals mirror
  const mat = createMarbleMaterial({ envCube: cubeRT.texture, lightDir: b2t(...(keyCard ? keyCard.dir : rig.key.dir)), fillDir: b2t(...(fillCard ? fillCard.dir : rig.key.dir)), lightColor: RIG.keyColor, viewDir: camDir, ortho: true });
  for (const [k, v] of Object.entries(LOOK.marble || {})) {
    const u = mat.uniforms[k].value;
    if (typeof v === 'number') mat.uniforms[k].value = v; else u.fromArray ? u.fromArray(v) : u.setRGB(...v);
  }
  const mesh = new THREE.Mesh(marbleGeometry, mat);
  // no shadow-map caster: the kit shades every surface with the ball's analytic shadow, contact occlusion and glow
  mesh.castShadow = false; mesh.receiveShadow = false; mesh.visible = false;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(1.0, 0.55, 0.15), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  halo.renderOrder = 5; noAO.add(halo);
  mesh.layers.enable(LIVE_LAYER);                              // cached AO: a marble is traced apart, see traceLiveAO()
  return { mesh, mat, halo, st: null };
});
const fxLight = new THREE.PointLight(new THREE.Color(1.0, 0.72, 0.34), 0, 1.6, 2);    // muzzle flash

// soft streak for the energy bolt (bright core, long tail)
function createStreakTexture(w = 256, h = 64) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / (w - 1), v = (y / (h - 1)) * 2 - 1;
    const along = Math.pow(u, 1.6) * smooth((1 - u) / 0.10);                // tail -> head, rounded nose
    const a = along * Math.exp(-v * v * 9.0 / (0.15 + 0.85 * u));
    const i = (y * w + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(255 * clamp01(a));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const streakTex = createStreakTexture();
const sprite = (color, order = 5) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(...color), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  s.renderOrder = order; s.userData.noAO = true;
  return s;
};

// ---- tile controllers: everything a tile animates, driven by plain numbers -----------------------------
const keyXZ = new THREE.Vector2(RIG.keyDir.x, RIG.keyDir.z).normalize();
// caustic + contact-shadow decals of a seated orb, drawn by the dish's own shader (no extra draw call)
function dishDecals(mats, names, centre) {
  const D = { glow: 0.50, glowSigma: 0.040, glowOffset: 0.045, occ: 0.90, occSigma: 0.080, occOffset: 0.006, ...(LOOK.socket || {}) };
  const glow = new THREE.Vector4(centre.x - keyXZ.x * D.glowOffset, centre.z - keyXZ.y * D.glowOffset, 1 / (2 * D.glowSigma ** 2), 0);
  const occ = new THREE.Vector4(centre.x + keyXZ.x * D.occOffset, centre.z + keyXZ.y * D.occOffset, 1 / (2 * D.occSigma ** 2), 0);
  for (const n of names) {
    const u = mats[n] && mats[n].userData.kit;
    if (!u) continue;
    u.uKitGlow.value = glow; u.uKitOcc.value = occ; u.uKitGlowColor.value.setRGB(1.0, 0.56, 0.14);
  }
  return { glow, occ, D };
}

const CONTROLLERS = {
  // Pulse Core: coil heat, status LEDs, plunger stroke, dish caustic
  pulse_core(inst, L) {
    const A = L.meta.anchors, rest = b2t(...A.marbleRest);
    const coil = L.mats.CopperCoil, led = L.mats.LED;
    coil.emissive = new THREE.Color(1.0, 0.30, 0.05); coil.emissiveIntensity = 0;
    const dish = dishDecals(L.mats, DISH_MATERIALS.pulse_core, rest);
    const plunger = inst.part.Plunger, plungerRest = plunger.position.clone();
    const dots = A.leds.map((p) => { const s = sprite([1.0, 0.66, 0.28]); s.position.copy(b2t(...p)); s.position.y += 0.004; s.scale.setScalar(0.055); inst.root.add(s); return s; });
    const st = { plungerX: 0, charge: 0 };
    return {
      st,
      update({ tt, seat }) {
        const charge = tt < T.fire ? smooth((tt - T.chargeStart) / (T.fire - T.chargeStart)) : 0;
        const fired = tt >= T.fire, sinceFire = tt - T.fire, after = fired ? Math.exp(-sinceFire * 3.2) : 0;
        // coil + LEDs: warm pulse that ripples while charging, flashes on fire, then cools
        const ripple = 0.5 + 0.5 * Math.sin(tt * 18.0);
        coil.emissiveIntensity = 0.40 * (fired ? after * 1.25 : charge * (0.75 + 0.25 * ripple));
        const lv = fired ? 0.35 + 1.4 * after : 0.35 + charge * (0.9 + 0.5 * ripple);
        led.emissiveIntensity = 1.3 + 5.0 * lv;
        dots.forEach((s, i) => { s.material.opacity = 0.05 + 0.25 * clamp01(lv - 0.35 - 0.25 * i); });
        // plunger: slow cock back, snap forward into the marble, relax
        let px = -0.016 * charge;
        if (fired) { const k = sinceFire / 0.07; px = k < 1 ? lerp(-0.016, 0.030, easeOutCubic(k)) : lerp(0.030, 0, smooth((sinceFire - 0.07) / 0.55)); }
        plunger.position.set(plungerRest.x + px, plungerRest.y, plungerRest.z);
        // the caustic pooled on the dish and the contact shadow both fade the moment the marble leaves its seat
        dish.glow.w = (dish.D.glow + 1.5 * charge) * seat;
        dish.occ.w = dish.D.occ * seat;
        st.plungerX = px; st.charge = charge;
      },
    };
  },
  // Booster Coil: each arch owns its LED strip + winding material, so they pulse one after the other
  booster_coil(inst, L) {
    const arches = [1, 2].map((n, j) => {
      const led = L.mats[`Arch${n}Glow`], wind = L.mats[`Arch${n}Wind`];
      const base = led.emissiveIntensity;
      wind.emissive = new THREE.Color(1.0, 0.34, 0.07); wind.emissiveIntensity = 0;
      const a = L.meta.anchors, p = a.arches[j];
      const halo = sprite([0.45, 1.0, 0.88]);
      halo.position.copy(b2t(p[0], p[1], p[2] + 0.5 * (a.archInnerR + a.archOuterR)));
      inst.root.add(halo);
      return { led, wind, base, halo, x: p[0] };
    });
    const st = { pulse: [0, 0] };
    return {
      st, arches,
      update({ pulse }) {
        arches.forEach((a, j) => {
          const p = pulse[j];
          a.led.emissiveIntensity = a.base * (1.35 + 2.9 * p);       // idles just above white (a soft bloom), flares as the orb passes under it
          a.wind.emissiveIntensity = 0.42 * p;                        // the copper winding heats for a moment
          a.halo.material.opacity = 0.22 * p; a.halo.scale.setScalar(0.40 + 0.24 * p);    // wide, faint: the bloom does the near glow
          st.pulse[j] = p;
        });
      },
    };
  },
  // Rail Cannon: capacitor jewel, barrel recoil, energy slot, muzzle flash + bolt
  rail_cannon(inst, L) {
    const A = L.meta.anchors, cup = b2t(0, 0, A.cupFloorZ);          // in the Cup part's own space: its origin is its axis
    const jewel = L.mats.CapacitorLED, slot = L.mats.BarrelGlow, jewel0 = jewel.emissiveIntensity, slot0 = slot.emissiveIntensity;
    const dish = dishDecals(L.mats, DISH_MATERIALS.rail_cannon, cup);
    const barrel = inst.part.Barrel, glowPart = inst.part.BarrelGlow;
    const muzzle = b2t(...A.muzzle), dir = b2t(...A.muzzleDir).normalize();
    const jewelHalo = sprite([1.0, 0.80, 0.42]); jewelHalo.position.copy(b2t(...A.jewel)); jewelHalo.position.y += 0.012;
    const flash = sprite([3.2, 2.4, 1.2], 6);                         // radiance above white: a light source for the bloom flash.position.copy(muzzle).addScaledVector(dir, 0.03);
    const mkBolt = (color, opacity) => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: streakTex, color: new THREE.Color(...color), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide, userData: { opacity } }));
    const bolts = [mkBolt([1.0, 0.62, 0.20], 0.85), mkBolt([3.4, 2.9, 1.9], 1.0)];         // warm halo + hot (HDR) core
    bolts.forEach((b, i) => { b.renderOrder = 6 + i; b.visible = false; b.castShadow = b.receiveShadow = false; b.userData.noAO = true; });
    inst.root.add(jewelHalo, flash, ...bolts);
    const st = { recoil: 0, charge: 0, bolt: 0, phase: -1 };
    const head = new THREE.Vector3(), mid = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), V = new THREE.Vector3(), basis = new THREE.Matrix4(), inv = new THREE.Matrix3();
    return {
      st, muzzle, dir,
      // phase: seconds since a marble left the entry rails (negative / large = idle)
      update({ phase, seat }) {
        const f = phase - SINK.fire;                                   // seconds since the shot
        const charge = phase >= 0 && f < 0 ? smooth((phase - SINK.drop * 0.6) / (SINK.fire - SINK.drop * 0.6)) : 0;
        const after = f >= 0 ? Math.exp(-f * 3.4) : 0, snap = f >= 0 ? Math.exp(-f * 9.0) : 0;
        jewel.emissiveIntensity = jewel0 * (1 + 1.5 * charge + 2.4 * after);
        jewelHalo.material.opacity = 0.05 + 0.22 * charge + 0.3 * after; jewelHalo.scale.setScalar(0.11 + 0.07 * charge + 0.10 * snap);
        slot.emissiveIntensity = slot0 * (1.5 + 1.6 * charge + 4.0 * snap + 1.4 * after);
        // crisp mechanical kick: back in 50 ms, home in half a second
        let rx = 0;
        if (f >= 0) { const k = f / 0.05; rx = k < 1 ? -0.022 * easeOutCubic(k) : -0.022 * (1 - smooth((f - 0.05) / 0.5)); }
        barrel.position.x = rx; glowPart.position.x = rx;
        // muzzle flash + bolt
        const fl = f >= 0 ? Math.exp(-f * 16.0) : 0;
        flash.material.opacity = 0.95 * fl; flash.scale.setScalar(0.16 + 0.42 * (1 - Math.exp(-Math.max(f, 0) * 30.0)));
        const u = f / SINK.bolt, on = f >= 0 && u < 1;
        st.bolt = on ? u : 0;
        if (on) {
          const len = 0.45 + 0.55 * u, reach = 0.06 + 2.1 * (0.65 * u + 0.35 * easeOutCubic(u));
          head.copy(muzzle).addScaledVector(dir, reach + rx); mid.copy(head).addScaledVector(dir, -0.5 * Math.min(len, reach));
          // a ribbon along the shot that turns about its own axis to face the camera
          inv.setFromMatrix4(inst.root.matrixWorld).invert();
          V.copy(viewDirNow).applyMatrix3(inv).normalize();
          X.copy(dir); Z.copy(V).addScaledVector(X, -V.dot(X)).normalize(); Y.crossVectors(Z, X);
          basis.makeBasis(X, Y, Z);
          bolts.forEach((b, i) => {
            b.visible = true; b.position.copy(mid); b.quaternion.setFromRotationMatrix(basis);
            b.scale.set(Math.min(len, reach), (i ? 0.055 : 0.17) * (1 - 0.3 * u), 1);
            b.material.opacity = b.material.userData.opacity * (1 - smooth((u - 0.6) / 0.4));
          });
        } else bolts.forEach((b) => { b.visible = false; });
        dish.glow.w = dish.D.glow * (1 + 2.0 * charge) * seat;
        dish.occ.w = dish.D.occ * seat;
        Object.assign(st, { recoil: rx, charge, phase, flash: fl });
        return fl;
      },
    };
  },
  // Heavy Core: three charge bars counting the ticks, coil heat, twin-yoke plunger, dish caustic
  heavy_core(inst, L) {
    const A = L.meta.anchors, rest = b2t(...A.marbleRest);
    const coil = L.mats.CopperCoil;
    coil.emissive = new THREE.Color(1.0, 0.30, 0.05); coil.emissiveIntensity = 0;
    const bars = [1, 2, 3].map((n) => L.mats[`ChargeBar${n}`]), bar0 = bars[0].emissiveIntensity;
    const dish = dishDecals(L.mats, DISH_MATERIALS.heavy_core, rest);
    const plunger = inst.part.Plunger, plungerRest = plunger.position.clone();
    const halo = sprite([1.0, 0.70, 0.24]);                           // one wide, faint wash over the charge panel
    halo.position.copy(b2t(...A.chargeBars[1])); halo.position.y += 0.02; inst.root.add(halo);
    const st = { plungerX: 0, charge: 0, bars: [0, 0, 0] };
    const step = (T.fire - T.chargeStart) / HEAVY.ticks;
    return {
      st,
      update({ tt, seat }) {
        const charge = tt < T.fire ? smooth((tt - T.chargeStart) / (T.fire - T.chargeStart)) : 0;
        const fired = tt >= T.fire, sinceFire = tt - T.fire, after = fired ? Math.exp(-sinceFire * 3.2) : 0;
        const ripple = 0.5 + 0.5 * Math.sin(tt * 18.0);
        coil.emissiveIntensity = 0.40 * (fired ? after * 1.25 : charge * (0.75 + 0.25 * ripple));
        // bar i switches on at its tick (a crisp 100 ms ramp, a small overshoot), holds, flashes with the kick
        let lit = 0;
        bars.forEach((bar, i) => {
          const since = tt - (T.chargeStart + i * step);
          const on = fired ? 0 : smooth(since / HEAVY.on) * (1 + 0.55 * Math.exp(-Math.max(since - HEAVY.on, 0) * 9.0));
          const lv = fired ? 1.9 * Math.exp(-sinceFire * 4.2) : on;
          bar.emissiveIntensity = bar0 * (0.05 + 1.10 * lv);        // unlit: a dull amber light guide; lit: above white, into the bloom
          st.bars[i] = lv; lit += Math.min(lv, 1.5);
        });
        halo.material.opacity = 0.035 * lit; halo.scale.setScalar(0.20 + 0.03 * lit);
        // the plunger (the Pulse Core's, between the two static arms): slow cock back, snap forward into the marble, relax
        let px = HEAVY.cock * charge;
        if (fired) { const k = sinceFire / 0.07; px = k < 1 ? lerp(HEAVY.cock, A.plungerStroke, easeOutCubic(k)) : lerp(A.plungerStroke, 0, smooth((sinceFire - 0.07) / 0.6)); }
        plunger.position.set(plungerRest.x + px, plungerRest.y, plungerRest.z);
        dish.glow.w = (dish.D.glow + 1.5 * charge) * seat;
        dish.occ.w = dish.D.occ * seat;
        st.plungerX = px; st.charge = charge;
      },
    };
  },
  // Aegis Clamp: two arms with hinged hammer heads, the LED bar, the plasma barrier
  aegis_clamp(inst, L) {
    const A = L.meta.anchors, cup = b2t(0, 0, A.cupFloorZ);          // in the Cup part's own space: its origin is its axis
    const led = L.mats.ShieldLED, led0 = led.emissiveIntensity, glass = L.mats.ShieldGlass.userData.shield;
    glass.uShieldDim.value.set(A.pane.halfWidth, A.pane.height, A.pane.chamfer);
    const dish = dishDecals(L.mats, DISH_MATERIALS.aegis_clamp, cup);
    // each clamp: an arm that turns about its stud (the part's origin, vertical axis) + a head hinged on the arm
    // (horizontal axis along the track; the hinge rides on the arm). Modelled closed.
    const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), qa = new THREE.Quaternion(), qh = new THREE.Quaternion();
    const jaws = A.clamps.map((c) => {
      const arm = inst.part[c.name], head = inst.part[c.head];
      return { arm, head, open: THREE.MathUtils.degToRad(c.openDeg), lift: THREE.MathUtils.degToRad(c.liftDeg),
        rel: head.position.clone().sub(arm.position), lever: Math.hypot(c.pivot[0] - A.cup[0], Math.abs(c.pivot[1]) - A.padFaceY) };
    });
    const pane = inst.part.ShieldPane;
    const halo = sprite([0.30, 0.92, 1.0]);                           // wide, faint: the bloom does the near glow
    halo.position.copy(b2t(A.pane.origin[0], A.pane.origin[1], A.pane.origin[2] + 0.5 * A.pane.height)); inst.root.add(halo);
    const st = { phase: -1, grip: 0, shield: 0, rise: 0, swing: 0, lift: 0 };
    const gripAt = (ph) => (ph < 0 ? 0 : smooth((ph - AEGIS.grip[0]) / (AEGIS.grip[1] - AEGIS.grip[0])) * (1 - smooth((ph - AEGIS.release[0]) / (AEGIS.release[1] - AEGIS.release[0]))));
    return {
      st,
      // 0 = jaws open .. 1 = gripping: the one pose that moves shadow casters (see poseStatic)
      poseAt: gripAt,
      // phase: seconds since a marble left the entry rails (negative = idle); size: that marble's scale
      update({ phase, seat, size = 1, t = 0 }) {
        const g = gripAt(phase);
        // opening (u: 0 closed .. 1 open): the arm swings out first, the head lifts over the rim as it goes;
        // closing is the same in reverse. A boosted marble is 15 % bigger: the arms stop that much earlier
        const u = 1 - g, swing = smooth(u / 0.7), lift = smooth((u - 0.3) / 0.7);
        for (const j of jaws) {
          const th = j.open * swing + Math.sign(j.open) * g * Math.asin(Math.min(1, Math.max(0, size - 1) * SPEC.marbleR / j.lever));
          j.arm.rotation.y = th;
          qa.setFromAxisAngle(Y, th); qh.setFromAxisAngle(X, j.lift * lift);
          j.head.position.copy(j.rel).applyQuaternion(qa).add(j.arm.position);
          j.head.quaternion.copy(qa).multiply(qh);
        }
        let rise = 0, level = 0;
        if (phase >= 0) {
          rise = smooth((phase - AEGIS.rise[0]) / (AEGIS.rise[1] - AEGIS.rise[0])) * (1 - smooth((phase - AEGIS.sink[0]) / (AEGIS.sink[1] - AEGIS.sink[0])));
          const flare = phase > AEGIS.rise[0] ? Math.exp(-Math.max(phase - AEGIS.rise[1], 0) * 4.0) * smooth((phase - AEGIS.rise[0]) / 0.2) : 0;   // it snaps up bright, then settles
          const spent = Math.exp(-(((phase - AEGIS.fire) / 0.16) ** 2));                              // the marble goes into the shield
          level = rise * (1 + 0.55 * flare + 0.9 * spent + 0.04 * Math.sin(t * 7.0));
        }
        pane.visible = rise > 0.004;                                 // off: there is no barrier at all
        glass.uShieldFizz.value = rise;                              // it does not retract: it fizzles in, and out
        glass.uShield.value.w = level; glass.uShieldT.value = t;
        led.emissiveIntensity = led0 * (0.55 + 2.3 * level);         // idles under white, crosses the bloom threshold with the shield
        halo.material.opacity = 0.10 * level; halo.scale.set(0.62, 0.30 + 0.08 * level, 1);
        dish.glow.w = dish.D.glow * (1 + 0.8 * g) * seat;
        dish.occ.w = dish.D.occ * seat;
        Object.assign(st, { phase, grip: g, shield: level, rise, swing, lift, paneScaleY: pane.scale.y, paneVisible: pane.visible });
      },
    };
  },
  // Splitter: the glint at the prow. A flat star turned to the camera + a soft halo: a crisp flash as the
  // marble parts, then a small ember that lingers on the edge while the two halves roll out
  splitter(inst, L) {
    const A = L.meta.anchors, tip = b2t(...A.tip);
    const spark = inst.part.Spark, mat = L.mats.SparkWarm, base = mat.color.clone();
    const halo = sprite([1.0, 0.70, 0.34]); halo.position.copy(tip); inst.root.add(halo);
    const st = { spark: 0, flash: 0, ph: -1 }, _q = new THREE.Quaternion();
    return {
      st, muzzle: tip.clone(), dir: new THREE.Vector3(0, 1, 0),     // where the flash lights the blade and the rails from
      // ph: seconds since a marble met the prow (negative: none yet)
      update({ ph, t = 0 }) {
        let fl = 0, glint = 0;
        if (ph >= 0) {
          fl = Math.exp(-ph / SPLIT.flash);
          glint = 0.26 * Math.exp(-ph / SPLIT.glint) * (0.86 + 0.14 * Math.sin(t * 29.0));
        }
        const lv = Math.max(fl, glint);
        spark.visible = lv > 0.012;
        if (spark.visible) {
          spark.parent.getWorldQuaternion(_q).invert();
          spark.quaternion.copy(_q).multiply(camera.quaternion);        // flat on the screen, whatever the turn / orbit
          spark.scale.setScalar(0.34 + 0.66 * Math.pow(lv, 0.6));
          mat.color.copy(base).multiplyScalar(1.3 + 5.2 * lv);          // HDR: over the bloom threshold from the ember up
        }
        halo.material.opacity = 0.40 * fl + 0.55 * glint; halo.scale.setScalar(0.17 + 0.15 * fl);
        Object.assign(st, { spark: lv, flash: fl, ph });
        return 0.42 * fl;
      },
    };
  },
};

// ---- views ------------------------------------------------------------------------------------
function instantiate(type) {
  const root = lib[type].scene.clone(true), part = {};
  root.traverse((o) => { if (o.name && !part[o.name]) part[o.name] = o; });
  return { type, root, part };
}

const views = {};
function buildView(name) {
  const L = LAYOUTS[name];
  const group = new THREE.Group(), spin = new THREE.Group();     // spin: what R rotates (tiles, marbles, effects)
  const slab = boards[L.board].clone(true);
  group.add(slab, spin);
  const bounds = new THREE.Box3().setFromObject(slab);
  // Parts a controller moves (plunger, barrel). The shadow map is baked with them at rest; the cached
  // AO leaves them out and traceLiveAO() adds them every frame, inside `box` (their own space).
  const movers = [];
  const localBox = (obj) => {
    const box = new THREE.Box3(), b = new THREE.Box3(), inv = new THREE.Matrix4().copy(obj.matrixWorld).invert(), m = new THREE.Matrix4();
    obj.traverse((o) => {
      o.layers.enable(LIVE_LAYER);
      if (!o.isMesh) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(b.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld)));
    });
    return box;
  };
  const place = ([type, c, r, q]) => {
    const cx = c - (L.cells[0] - 1) / 2, cy = r - (L.cells[1] - 1) / 2;
    const inst = instantiate(type);
    inst.root.position.copy(b2t(cx, cy, 0));
    inst.root.rotation.y = q * Math.PI / 2;
    spin.add(inst.root);
    inst.root.updateMatrixWorld(true);
    // (`posed` parts are not sliders with a rest position: their controller turns or scales them, and
    //  they are baked as they stand, see poseStatic)
    for (const n of lib[type].meta.movers) if (inst.part[n] && !(lib[type].meta.posed || []).includes(n)) movers.push({ obj: inst.part[n], rest: inst.part[n].position.clone(), live: new THREE.Vector3(), box: localBox(inst.part[n]) });
    return { type, c, r, q, cx, cy, inst, ctl: CONTROLLERS[type] ? CONTROLLERS[type](inst, lib[type]) : null };
  };
  const placed = L.tiles.map(place);                              // the circuit, in travel order
  const decor = (L.decor || []).map(place);                       // tiles beside it (blank trays)
  const track = buildTrack(placed);
  track.problems.forEach((p) => console.error('circuit: ' + p));
  if (track.seamGap > 1e-6 || track.seamKink > 1e-9) console.error(`circuit: tiles do not meet (gap ${track.seamGap}, kink ${track.seamKink})`);

  // boosters on the way: where each arch sits on the track, in travel order
  const arches = [];
  placed.forEach((pl) => {
    if (pl.type !== 'booster_coil') return;
    pl.ctl.arches.forEach((a, j) => arches.push({ pl, j, s: pl.s0 + (pl.reverse ? SPEC.portPlane - a.x : a.x + SPEC.portPlane) }));
  });
  arches.sort((a, b) => a.s - b.s);
  const boost = (s) => arches.length ? arches.reduce((acc, a) => acc + smooth((s - a.s + 0.04) / 0.14), 0) / arches.length : 0;

  // travel time along the track: v0 until the first arch, v1 once boosted
  const sCruise = track.source ? placed[0].s1 : 0;
  let tau = 0;
  track.pts.forEach((p, i) => {
    if (i && p.s > sCruise) { const a = track.pts[i - 1]; tau += (p.s - Math.max(a.s, sCruise)) / lerp(T.v0, T.v1, boost(0.5 * (a.s + p.s))); }
    p.tau = tau;
  });
  // a splitter ends the track: its two halves leave on their own short tracks, the tile's two bends from
  // where the halves are born to the port, plus the usual fade-out run outside it
  let split = null;
  if (track.split) {
    const pl = placed[placed.length - 1], A = lib[pl.type].meta.anchors, hot = boost(track.length);
    const r = SPEC.marbleR * A.childScale * (1 + (SPEC.marbleBoost - 1) * hot);
    const branches = A.branches.map((segs) => {
      const pts = sampleSegments(segs, false).map((p) => { const [x, y] = rot2(p.x, p.y, pl.q), [tx, ty] = rot2(p.tx, p.ty, pl.q); return { x: x + pl.cx, y: y + pl.cy, tx, ty }; });
      const e = pts[pts.length - 1];
      for (let i = 1; i <= 30; i++) pts.push({ x: e.x + e.tx * LEAD * i / 30, y: e.y + e.ty * LEAD * i / 30, tx: e.tx, ty: e.ty });
      let s = 0;
      const q = new THREE.Quaternion(), dq = new THREE.Quaternion(), axis = new THREE.Vector3();
      pts.forEach((p, i) => {
        if (i) { const a = pts[i - 1], d = Math.hypot(p.x - a.x, p.y - a.y); s += d; axis.set(-p.ty, 0, -p.tx).normalize(); q.premultiply(dq.setFromAxisAngle(axis, d / r)); }   // (they roll on the slate)
        p.s = s; p.q = q.clone();
      });
      return { pts, length: s, sOff: s - LEAD };
    });
    const v = lerp(T.v0, T.v1, hot);
    split = { pl, A, r, hot, branches, v, dur: branches[0].length / v };
  }
  const view = { name, L, group, spin, bounds, placed, decor, movers, track, arches, boost, sCruise, split, tauEnd: tau, spinTo: 0, spinFrom: 0, spinT: 1,
    tris: [...placed, ...decor].reduce((n, pl) => n + lib[pl.type].tris, 0),
    source: track.source ? placed[0] : null, sink: track.sink ? placed[placed.length - 1] : null };
  view.life = (track.source ? T.period - T.respawn + T.fire + T.launchDur : 0) + view.tauEnd + (track.sink ? SINKS[view.sink.type].fire : 0) + (split ? split.dur : 0);
  if (ROT0 && L.solo) { view.spinTo = -ROT0 * Math.PI / 2; spin.rotation.y = view.spinTo; }
  group.traverse((o) => { if (o.isSprite || o.userData.noAO) noAO.add(o); });
  return view;
}

// ---- one marble at time t (pure) ------------------------------------------------------------------
const _p = { x: 0, y: 0, tx: 0, ty: 0, s: 0, q: new THREE.Quaternion() };
function marbleState(view, k, t, st) {
  const { track, source, sink } = view, R0 = SPEC.marbleR;
  let F = k * T.period, pos = st.pos, tSince;
  Object.assign(st, { k, scale: 1, grow: 1, glow: 0.12, seat: 0, cup: 0, below: 2, light: 0.012, s: 0, hot: 0, phase: 'track' });
  if (source) {
    F += T.fire;
    const born = F - T.period + T.respawn, A = lib[source.type].meta.anchors;
    if (t < born) return false;
    const rest = A.marbleRest, sp = source;
    const toWorld = (lx, lz) => { const [x, y] = rot2(lx, 0, sp.q); pos.set(x + sp.cx, lz, -(y + sp.cy)); };
    if (t < F) {                                             // seated: pop in, then charge
      const r = (t - born) / T.respawnDur, charge = smooth((t - (F - T.fire + T.chargeStart)) / (T.fire - T.chargeStart));
      toWorld(0, rest[2] + 0.0012 * charge * Math.sin(t * 61.0));         // barely-there shiver while charging
      st.scale = easeOutBack(r); st.seat = smooth(r); st.below = 0;
      st.glow = 0.40 * (1 - smooth(r)) + 0.38 * charge; st.light = 0.004 + 0.016 * charge; st.phase = 'seated';
      st.q.identity();
      return true;
    }
    if (t < F + T.launchDur) {                               // kicked out of the cup, over the coil, onto the rails
      const u = (t - F) / T.launchDur, x = SPEC.portPlane * (0.9 * Math.pow(u, 1.25) + 0.1 * u);
      const up = lerp(rest[2], A.hopZ, smooth(x / 0.105)), settle = smooth((x - 0.185) / 0.085);
      toWorld(x, lerp(up, SPEC.marbleRideZ, settle) + 0.0045 * Math.sin(Math.PI * clamp01((x - 0.27) / 0.07)));   // one tiny settle bounce
      trackAt(track, 's', x, _p); st.q.copy(_p.q);
      st.seat = 1 - smooth(x / 0.09); st.below = 2 * smooth((x - 0.03) / 0.22);
      st.glow = 0.50 - 0.22 * u; st.light = 0.034; st.s = x; st.phase = 'launch';
      return true;
    }
    tSince = t - F - T.launchDur;
  } else {
    if (t < F) return false;
    tSince = t - F;
  }
  const grown = (s) => 1 + (SPEC.marbleBoost - 1) * view.boost(s);
  if (tSince < view.tauEnd) {                                // riding the rails
    trackAt(track, 'tau', tSince, _p);
    const b = view.boost(_p.s);
    st.grow = grown(_p.s);
    pos.set(_p.x, rideZ(R0 * st.grow), -_p.y); st.q.copy(_p.q); st.s = _p.s; st.hot = b;
    if (view.split && _p.s >= view.split.pl.s0) pos.y = splitRideZ(view.split, _p, R0 * st.grow);
    // boosted orbs are bigger, brighter and a shade more golden
    st.glow = lerp(source ? lerp(0.28, 0.13, smooth(tSince / 0.6)) : 0.13, 0.46, b);
    st.light = lerp(0.016, 0.048, b);
    if (!source) st.scale = easeOutCubic(_p.s / LEAD);
    if (!sink) st.scale *= 1 - smooth((_p.s - track.sOff) / (LEAD * 0.9));
    return st.scale > 0.002;
  }
  if (view.split) {                                          // met the prow: gone in a blink, the two halves take over (splitState)
    const ph = tSince - view.tauEnd;
    if (ph >= SPLIT.swap) return false;
    const end = track.pts[track.pts.length - 1];
    st.grow = grown(end.s); st.hot = view.boost(end.s);
    pos.set(end.x, SPEC.slateTopZ + R0 * st.grow, -end.y); st.q.copy(end.q); st.s = end.s;
    st.scale = 1 - smooth(ph / SPLIT.swap); st.glow = 0.50; st.light = 0.03; st.phase = 'split';
    return st.scale > 0.002;
  }
  if (!sink) return false;
  const ph = tSince - view.tauEnd;                           // off the rail noses, into the cup, into the capacitor (or the shield)
  const K = SINKS[sink.type];
  if (ph >= K.fire) return false;
  const end = track.pts[track.pts.length - 1], A = lib[sink.type].meta.anchors;
  st.grow = grown(end.s); st.hot = view.boost(end.s);
  const r = R0 * st.grow, d = clamp01(ph / K.drop), fall = d * d, slide = 1 - (1 - d) * (1 - d);
  const z0 = rideZ(r), z1 = A.cupFloorZ + r;
  const shrink = smooth((ph - K.absorb) / (K.fire - K.absorb));
  const [cupX, cupY] = rot2(A.cup[0], A.cup[1], sink.q);       // the dish is not on the tile centre
  pos.set(lerp(end.x, sink.cx + cupX, slide), lerp(z0, z1, fall) + 0.005 * Math.sin(Math.PI * clamp01((ph - K.drop) / 0.12)) * (ph > K.drop ? 1 : 0) - 0.012 * shrink, -lerp(end.y, sink.cy + cupY, slide));
  st.q.copy(end.q);
  st.cup = smooth(d * 1.4 - 0.4); st.seat = st.cup; st.below = 2 * (1 - st.cup);
  // the cannon draws the charge out of the marble from the moment it lands; the clamp just holds it
  // (a low, steady glow) until it is spent into the shield
  const pull = K === SINK ? smooth((ph - K.drop) / (K.fire - K.drop)) : Math.max(0.22 * smooth((ph - AEGIS.grip[1]) / 0.3), smooth((ph - K.absorb + 0.12) / (K.fire - K.absorb)));
  st.scale = 1 - shrink; st.glow = lerp(lerp(0.13, 0.46, st.hot), 0.95, pull); st.light = lerp(0.03, 0.09, pull) * (1 - shrink);
  st.s = end.s; st.phase = 'cup';
  return st.scale > 0.002;
}

// Inside a splitter the two inner rails spread apart (each follows its bend): the marble sinks between
// them and rolls on the slate. Its centre height for the half gap at this point of the track.
function splitRideZ(sp, p, r) {
  const { pl, A } = sp, [lx] = rot2(p.x - pl.cx, p.y - pl.cy, -pl.q), dx = lx - A.bendCentreX;
  const gap = dx <= 0 ? SPEC.railGauge / 2 : A.bendCentreY - Math.sqrt(Math.max(A.innerRailR ** 2 - dx * dx, 0));
  const onRails = gap < r + SPEC.railR ? SPEC.railZ + Math.sqrt((r + SPEC.railR) ** 2 - gap * gap) : 0;
  return Math.max(SPEC.slateTopZ + r, onRails);
}
// seconds since the most recent marble met the prow of the view's splitter (-1: none yet)
function splitPhase(view, t) {
  const a0 = (view.source ? T.fire + T.launchDur : 0) + view.tauEnd;
  return t < a0 ? -1 : (t - a0) % T.period;
}
// One half (i = 0: left of travel, 1: right) of marble k at time t (pure): born beside its twin where the
// parent stopped, it rolls out along its bend on the slate and fades outside the port.
function splitState(view, k, i, t, st) {
  const sp = view.split, br = sp.branches[i];
  const ph = t - (k * T.period + (view.source ? T.fire + T.launchDur : 0) + view.tauEnd);
  if (ph < 0 || ph >= sp.dur) return false;
  Object.assign(st, { k, scale: 1, grow: sp.r / SPEC.marbleR, glow: 0.13, seat: 0, cup: 0, below: 2, light: 0.016, s: 0, hot: sp.hot, phase: 'half', side: i });
  trackAt(br, 's', ph * sp.v, _p);
  st.pos.set(_p.x, SPEC.slateTopZ + sp.r, -_p.y); st.q.copy(_p.q); st.s = view.track.length + _p.s;
  const fresh = Math.exp(-ph / 0.22);                        // freshly cut: bright, then the usual ember
  st.glow = lerp(0.13, 0.46, sp.hot) + 0.45 * fresh; st.light = 0.016 + 0.03 * fresh;
  st.scale = smooth((ph + 0.02) / (SPLIT.swap + 0.02)) * (1 - smooth((_p.s - br.sOff) / (LEAD * 0.9)));
  return st.scale > 0.002;
}

// ---- frame -------------------------------------------------------------------------------------
let current = null, simTime = FREEZE_T ?? 0, paused = FREEZE_T !== null, returning = false;
const viewDirNow = new THREE.Vector3(), tmpColor = new THREE.Color();
const states = Array.from({ length: POOL }, () => ({ pos: new THREE.Vector3(), q: new THREE.Quaternion() }));
let alive = [];

function applyTimeline(view, t) {
  const P = T.period, tt = ((t % P) + P) % P;
  // which marbles exist right now: every k whose life span covers t
  alive = [];
  const kHi = Math.floor(t / P) + 1, kLo = Math.floor((t - view.life) / P) - 1;
  for (let k = kHi; view.track.pts.length && k >= kLo && alive.length < POOL; k--) {
    const st = states[alive.length];
    if (marbleState(view, k, t, st)) alive.push(st);
    for (let i = 0; view.split && i < 2 && alive.length < POOL; i++) { const half = states[alive.length]; if (splitState(view, k, i, t, half)) alive.push(half); }
  }
  marbles.forEach((m, i) => {
    const st = alive[i];
    m.mesh.visible = !!st; m.st = st || null;
    const orb = kit.orbs.uKitOrb.value[i], og = kit.orbs.uKitOrbGlow.value[i];
    if (!st) { m.halo.material.opacity = 0; orb.set(0, 0, 0, 0); og.set(0, 0, 0, 0); kit.orbs.uKitOrbSeat.value[i] = 0; return; }
    m.mesh.position.copy(st.pos); m.mesh.quaternion.copy(st.q);
    m.mesh.scale.setScalar(Math.max(st.scale * st.grow, 1e-4));
    const u = m.mat.uniforms;
    u.uGlow.value = st.glow;
    u.uGlowColor.value.copy(GLOW_COOL).lerp(GLOW_HOT, st.hot);
    // what the orb is sitting on tints the body: champagne dish -> copper coil -> dark slate
    tmpColor.copy(BELOW.gold).lerp(BELOW.coil, smooth(st.below)).lerp(BELOW.rail, smooth(st.below - 1));
    u.uBelow.value.copy(tmpColor);
    u.uSeated.value = st.seat * clamp01(st.scale);
    u.uContact.value = SEAT_SHADE ? 1 : 0;
    m.halo.position.copy(st.pos);
    m.halo.material.opacity = clamp01(0.30 * (st.glow - 0.12)) * clamp01(st.scale);       // the bloom carries most of the glow now
    m.halo.scale.setScalar((0.30 + 0.30 * st.glow) * st.grow);
    // world-space ball for the kit: radius, light it throws, and how much it grounds itself (a ball
    // seated in a dish is already shaded by the dish's own decals)
    // (and the Pulse Core's coil already carries the seated-marble caustic: most of the ball's light is in that decal)
    const dish = (st.phase === 'seated' || st.phase === 'launch') ? 1 - (ORB.dish ?? 0.7) * st.seat : 1;
    const size = st.scale * st.grow, lit = (ORB.base + ORB.gain * st.glow) * clamp01(st.scale) * dish;
    m.mesh.updateWorldMatrix(true, false); _wp.setFromMatrixPosition(m.mesh.matrixWorld);
    orb.set(_wp.x, _wp.y, _wp.z, FX.orbs && size > 0.02 ? SPEC.marbleR * size : 0);
    // without live AO patches the kit and the marble shade the seat themselves (kit.js uKitOrbSeat, marble.js uContact)
    kit.orbs.uKitOrbSeat.value[i] = SEAT_SHADE ? st.seat * clamp01(st.scale) : 0;
    og.set(ORB.light[0] * lit, ORB.light[1] * lit, ORB.light[2] * lit, clamp01(st.scale) * (1 - 0.85 * st.seat));
  });

  let flash = 0, flashAt = null;
  for (const pl of view.placed) {
    if (!pl.ctl) continue;
    if (pl.type === 'pulse_core' || pl.type === 'heavy_core') {
      const seat = alive.reduce((a, st) => Math.max(a, (st.phase === 'seated' || st.phase === 'launch') ? st.seat * clamp01(st.scale) : 0), 0);
      pl.ctl.update({ tt, seat: view.source === pl ? seat : 0 });
    } else if (pl.type === 'booster_coil') {
      // an arch flares as an orb comes under it and cools as the orb rolls on
      const pulse = [0, 0];
      for (const a of view.arches) {
        if (a.pl !== pl) continue;
        for (const st of alive) {
          if (st.phase !== 'track') continue;
          const d = st.s - a.s;
          pulse[a.j] = Math.max(pulse[a.j], (d < 0 ? Math.exp(-((d / 0.085) ** 2)) : Math.exp(-d / 0.24)) * clamp01(st.scale));
        }
      }
      pl.ctl.update({ pulse });
    } else if (pl.type === 'rail_cannon') {
      // seconds since the most recent marble left the entry rails
      let phase = -1;
      if (view.sink === pl) {
        const a0 = (view.source ? T.fire + T.launchDur : 0) + view.tauEnd;
        phase = ((t - a0) % P + P) % P;
      }
      const seat = alive.reduce((a, st) => Math.max(a, st.phase === 'cup' ? st.cup * clamp01(st.scale) : 0), 0);
      const fl = pl.ctl.update({ phase, seat });
      if (fl > flash) { flash = fl; flashAt = pl; }
    } else if (pl.type === 'splitter') {
      const fl = pl.ctl.update({ ph: view.split && view.split.pl === pl ? splitPhase(view, t) : -1, t });
      if (fl > flash) { flash = fl; flashAt = pl; }
    } else if (pl.type === 'aegis_clamp') {
      const held = alive.find((st) => st.phase === 'cup');
      pl.ctl.update({ phase: sinkPhase(view, pl, t), seat: held ? held.cup * clamp01(held.scale) : 0, size: held ? held.grow : 1, t });
    }
  }
  fxLight.intensity = 0.55 * flash;
  if (flashAt) fxLight.position.copy(flashAt.ctl.muzzle).addScaledVector(flashAt.ctl.dir, 0.06).applyMatrix4(flashAt.inst.root.matrix);
}

// seconds since the most recent marble left the entry rails of sink `pl` (-1: not a sink here, or none yet)
function sinkPhase(view, pl, t) {
  if (view.sink !== pl) return -1;
  const a0 = (view.source ? T.fire + T.launchDur : 0) + view.tauEnd;
  return t < a0 ? -1 : (t - a0) % T.period;
}
// Parts a controller turns on its own (the Aegis Clamp's jaws) are real shadow casters and occluders, and
// unlike a plunger's 2 cm stroke their swing shows. They are not posed "at rest" for the static bake:
// the bake takes them as they stand, and this marks it dirty when they have moved. The shadow map follows
// them frame by frame while they swing (a quarter of a second, twice per marble); the GTAO buffer is
// re-traced once, when they have come to rest. A forced frame (captures) is always complete.
function poseStatic(view, t, force) {
  for (const pl of view.placed) {
    if (!pl.ctl || !pl.ctl.poseAt) continue;
    const g = pl.ctl.poseAt(sinkPhase(view, pl, t));
    if (g !== pl.poseShadow) { pl.poseShadow = g; pl.poseStill = 0; STATIC.shadow = true; } else pl.poseStill++;
    if (g !== pl.poseAO && (force || pl.poseStill >= 2)) { pl.poseAO = g; STATIC.ao = true; }
  }
}

// ---- static bake: the key's shadow map + the GTAO buffer ---------------------------------------------
// Both are a function of the static scene (tiles, board, turn of a solo tile) and, for the AO, of the
// camera. Neither depends on the timeline, so neither is redrawn while marbles roll.
//   shadow map   every caster, moving parts posed at rest: the result does not depend on WHEN it was
//                baked (a plunger's shadow does not follow its 2 cm stroke; nothing shows)
//   GTAO         static geometry, moving parts at rest too; no marbles
//   light        a tile in mid-turn: the shadow map at half its edge length (same penumbra on the board),
//                and the GTAO is not traced at all. The frame the turn ends on rebuilds both in full.
const SHADOW_RADIUS = key.shadow.radius;
function shadowDetail(light) {
  const full = current.L.shadow[1], size = light ? full / 2 : full;
  if (key.shadow.mapSize.x !== size) {
    key.shadow.dispose(); key.shadow.map = null; key.shadow.mapPass = null;
    key.shadow.mapSize.set(size, size);
  }
  key.shadow.radius = SHADOW_RADIUS * size / full;                // the blur radius is in texels
}
const tiny = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
const nullMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
// three draws the shadow map from the light, whatever the camera of that render sees; this one sees
// nothing (it looks at empty space), so the throwaway draw costs no draw calls of its own.
const nullCamera = new THREE.OrthographicCamera(-0.01, 0.01, 0.01, -0.01, 0.1, 0.2);
nullCamera.position.set(0, 500, 0); nullCamera.updateMatrixWorld();
function bakeStatic(shadow, ao, light) {
  const auto = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;           // (every renderer.render() below would otherwise redraw the shadow map)
  const aoRest = ao && CACHE.gtao && !LIVE_GTAO, pose = (at) => { for (const m of current.movers) m.obj.position.copy(m[at]); };
  for (const m of current.movers) m.live.copy(m.obj.position);
  if (shadow || aoRest) pose('rest');
  if (shadow) {                                    // one throwaway draw of the scene, just for three's shadow pass
    shadowDetail(light);
    renderer.shadowMap.needsUpdate = true;
    gtao.keepLive = true; gtao._overrideVisibility(); gtao.keepLive = false;   // (sprites and decals out, every caster in)
    scene.overrideMaterial = nullMaterial;
    renderer.setRenderTarget(tiny); renderer.render(scene, nullCamera);
    scene.overrideMaterial = null;
    gtao._restoreVisibility();
  }
  renderer.shadowMap.needsUpdate = false;
  if (!aoRest) pose('live');
  if (ao) gtao.render(renderer, null, null);       // depth + normals, AO trace, denoise (?gtaoCache=0: of the whole frame as it stands)
  pose('live');
  renderer.shadowMap.autoUpdate = auto;
}
// Has the camera left the pose it was last seen in? With a tolerance of about a twentieth of a pixel:
// OrbitControls' damping keeps nudging the camera by ever smaller steps for seconds after a drag. Once
// the camera has settled and the AO has been traced, the tolerance is four times wider (`slack`), so
// the last few of those steps cannot fade the AO out and back in again.
const camSeen = new Float64Array(32);
function cameraMoved(slack = 1) {
  camera.updateMatrixWorld();
  const a = camera.matrixWorld.elements, b = camera.projectionMatrix.elements;
  let moved = false;
  for (let i = 0; i < 16 && !moved; i++) moved = Math.abs(camSeen[i] - a[i]) > slack * (i >= 12 ? 1e-4 : 1e-5) || Math.abs(camSeen[16 + i] - b[i]) > slack * 1e-6;
  if (moved) { camSeen.set(a, 0); camSeen.set(b, 16); }
  return moved;
}
// A cut, not a move (view switch, resize): take the pose as it is, the next frame rebuilds at once.
function settleCamera() { cameraMoved(0); MOTION.camStill = Infinity; }

// ---- ?perf=1: what a frame costs ---------------------------------------------------------------------
const ema = (old, v, k = 0.1) => (old === null ? v : old + (v - old) * k);
const PERF = { frames: 0, skipped: 0, shadowBakes: 0, shadowLight: 0, aoBakes: 0, tick: null, cpu: null, gpu: null,
  last: { calls: 0, triangles: 0, bakeCalls: 0, bakeTriangles: 0, shadow: false, light: false, ao: false, aoStale: false, patches: 0, idle: false },
  steady: { calls: 0, triangles: 0 }, moving: { calls: 0, triangles: 0 }, bake: { calls: 0, triangles: 0, shadow: false, ao: false } };
const bloomSize = () => [bloom.renderTargetBright.width, bloom.renderTargetBright.height];
const perfHud = PERF_HUD ? (() => {
  const box = document.createElement('pre');
  box.id = 'perf';
  box.style.cssText = 'position:fixed;right:12px;top:12px;margin:0;padding:8px 10px;font:11px/1.45 ui-monospace,monospace;color:#f4efe6;background:rgba(40,34,26,.82);border-radius:8px;pointer-events:none;z-index:9;white-space:pre';
  document.body.appendChild(box);
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');   // real GPU time, where the browser exposes it
  let active = null, pending = null, shown = 0;
  const cached = (hit, n) => `${hit ? 'REBUILT this frame' : 'cached'}  (${n} rebuild${n === 1 ? '' : 's'} so far)`;
  return {
    begin() {
      if (!ext) return;
      if (pending && gl.getQueryParameter(pending, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) PERF.gpu = ema(PERF.gpu, gl.getQueryParameter(pending, gl.QUERY_RESULT) / 1e6, 0.25);
        gl.deleteQuery(pending); pending = null;
      }
      if (!pending) { active = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, active); }
    },
    end() { if (active) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending = active; active = null; } },
    show(now) {
      if (now - shown < 250) return;
      shown = now;
      const L = PERF.last, buf = renderer.getDrawingBufferSize(new THREE.Vector2()), pr = renderer.getPixelRatio(), dpr = window.devicePixelRatio;
      const tris = (o) => `${o.calls} calls, ${Math.round(o.triangles).toLocaleString()} tris`;
      box.textContent = [
        `frame   ${PERF.tick === null ? '-' : PERF.tick.toFixed(1)} ms  (${PERF.tick ? Math.round(1000 / PERF.tick) : '-'} fps, ${FPS_CAP ? `cap ${FPS_CAP}, ?fps=0 lifts it` : 'uncapped'})`,
        `cost    cpu ${PERF.cpu === null ? '-' : PERF.cpu.toFixed(2)} ms   gpu ${PERF.gpu === null ? 'n/a (no timer query here)' : PERF.gpu.toFixed(2) + ' ms'}   per drawn frame`,
        L.idle ? 'draw    idle: nothing changed, nothing drawn' : `draw    ${tris(L)}` + (L.bakeCalls ? `  (of which rebuild ${L.bakeCalls})` : ''),
        `steady  ${PERF.steady.calls ? `${tris(PERF.steady)} per animated frame` : '-'}` + (PERF.moving.calls ? `\nmoving  ${tris(PERF.moving)} per frame of a turn / orbit` : ''),
        `shadow  ${!CACHE.shadow ? 'REDRAWN every frame (?shadowCache=0)' : L.light && !L.idle ? `half-size while the tile turns  (${PERF.shadowLight} so far)` : cached(L.shadow && !L.idle, PERF.shadowBakes)}`,
        `gtao    ${!FX.gtao ? 'off' : !CACHE.gtao ? 'RE-TRACED every frame (?gtaoCache=0)' : L.aoStale && !L.idle ? `suspended while moving  (${PERF.aoBakes} rebuilds so far)` : cached(L.ao && !L.idle, PERF.aoBakes) + (LIVE_GTAO ? `  + ${L.patches} live patch${L.patches === 1 ? '' : 'es'} (?liveGtao=1)` : '')}`,
        `target  ${buf.x}x${buf.y} (${(buf.x * buf.y / 1e6).toFixed(2)} MP)  dpr ${pr}${FIXED_SIZE ? '' : pr < dpr ? ` (display ${dpr}, capped: ?dpr=${dpr} lifts it)` : ` (display ${dpr})`}  msaa ${sceneRT.samples}x`,
        `bloom   ${bloom.enabled ? bloomSize().join('x') + (BLOOM_MAX && !FIXED_SIZE ? `  (cap ${BLOOM_MAX} px)` : '') : 'off'}`,
        `frames  ${PERF.frames} drawn, ${PERF.skipped} skipped`,
      ].join('\n');
    },
  };
})() : null;

function frame(force = false) {
  const now = performance.now(), dt = Math.min((now - lastFrame) / 1000, 0.1);
  PERF.tick = ema(PERF.tick, now - lastFrame);
  lastFrame = now;
  if (!paused) simTime += dt;
  const v = current;
  let turning = false;                                            // a solo tile is in mid-turn
  if (v.spinT < 1) {
    v.spinT = Math.min(1, v.spinT + dt / 0.7);
    const e = v.spinT < 0.5 ? 4 * v.spinT ** 3 : 1 - Math.pow(-2 * v.spinT + 2, 3) / 2;
    v.spin.rotation.y = lerp(v.spinFrom, v.spinTo, e);
    v.spin.position.y = 0.035 * Math.sin(Math.PI * v.spinT);        // lifts slightly while turning
    STATIC.shadow = STATIC.ao = true; turning = v.spinT < 1;        // casters moved (the frame it lands on is not "turning": it rebuilds in full)
  }
  if (controls.enabled) controls.update();
  else if (returning) {
    const k = 1 - Math.exp(-dt * 6);
    camera.position.lerp(FRAME.iso, k); controls.target.lerp(FRAME.target, k);
    camera.zoom = lerp(camera.zoom, ZOOM, k);
    camera.updateProjectionMatrix();
    camera.lookAt(controls.target);
    if (camera.position.distanceTo(FRAME.iso) < 1e-3) { snapCamera(); returning = false; }
  }
  if (cameraMoved(MOTION.camStill >= MOTION.settle ? 4 : 1)) { STATIC.ao = true; MOTION.camStill = 0; }
  else MOTION.camStill += dt;
  // In motion nothing static is rebuilt in full: the GTAO waits (a screen-space buffer traced for
  // another pose would swim, so the composite fades it out), a turning tile gets the light shadow map.
  // A forced frame (captures, setTime) is always complete.
  const inMotion = !force && (turning || MOTION.camStill < MOTION.settle);
  if (!paused || force || RENDER.dirty) poseStatic(v, simTime, force);   // a controller may have re-posed a caster

  const wantAO = FX.gtao;
  const needShadow = CACHE.shadow && STATIC.shadow, light = needShadow && turning && !force;
  const needAO = wantAO && (!CACHE.gtao || (STATIC.ao && !inMotion));
  const aoStale = wantAO && CACHE.gtao && STATIC.ao && !needAO;
  const fadeTo = aoStale ? 0 : 1;

  // Render on demand: paused, nothing moving, nothing dirty -> the canvas already shows this frame.
  if (ON_DEMAND && !force && paused && !inMotion && !needShadow && !needAO && !RENDER.dirty && MOTION.fade === fadeTo) {
    PERF.skipped++; PERF.last.idle = true;
    if (perfHud) perfHud.show(now);
    return;
  }
  RENDER.dirty = false;
  if (force || STATIC.snap) MOTION.fade = fadeTo;
  else MOTION.fade = fadeTo ? Math.min(1, MOTION.fade + dt / MOTION.fadeIn) : Math.max(0, MOTION.fade - dt / MOTION.fadeOut);
  if (!aoStale) STATIC.snap = false;

  camera.getWorldDirection(viewDirNow).negate();
  v.group.updateMatrixWorld(true);
  applyTimeline(v, simTime);
  for (const m of marbles) m.mat.uniforms.uViewDir.value.copy(viewDirNow);
  renderer.info.reset();
  if (perfHud) perfHud.begin();
  if (needShadow || needAO) bakeStatic(needShadow, needAO, light);
  if (needShadow) { STATIC.shadow = light; if (light) PERF.shadowLight++; else PERF.shadowBakes++; }   // (a light map still owes the full one)
  if (needAO) { STATIC.ao = false; PERF.aoBakes++; }
  const bakeCalls = renderer.info.render.calls, bakeTriangles = renderer.info.render.triangles;
  LIVE.n = 0;
  const patches = LIVE_GTAO && wantAO && CACHE.gtao && !aoStale ? traceLiveAO() : 0;
  aoBlend.uniforms.uIntensity.value = wantAO ? gtao.blendIntensity * (CACHE.gtao ? MOTION.fade : 1) : 0;
  aoPass.material = (wantAO && aoDebug()) || aoBlend;
  composer.render(dt);
  if (perfHud) perfHud.end();

  const calls = renderer.info.render.calls, triangles = renderer.info.render.triangles;
  Object.assign(PERF.last, { calls, triangles, bakeCalls, bakeTriangles, shadow: needShadow && !light, light, ao: needAO, aoStale, patches, idle: false });
  if (bakeCalls) Object.assign(PERF.bake, { calls: bakeCalls, triangles: bakeTriangles, shadow: needShadow || !CACHE.shadow, ao: needAO });
  if (inMotion && CACHE.gtao) Object.assign(PERF.moving, { calls, triangles });
  else if (!bakeCalls || !CACHE.gtao) Object.assign(PERF.steady, { calls, triangles });
  PERF.frames++;
  PERF.cpu = ema(PERF.cpu, performance.now() - now);
  if (perfHud) perfHud.show(now);
}

// ---- view switching, rotation (R), orbit (O), pause (Space) ---------------------------------------------
function snapCamera() {
  camera.position.copy(FRAME.iso); camera.zoom = ZOOM; camera.updateProjectionMatrix();
  controls.target.copy(FRAME.target); camera.lookAt(FRAME.target);
}
function setView(name) {
  if (!LAYOUTS[name]) return;
  if (current) scene.remove(current.group);
  current = views[name] ||= buildView(name);
  scene.add(current.group);
  STATIC.shadow = STATIC.ao = STATIC.snap = true; invalidate();   // other casters, other frustum: rebuild the static bake
  PERF.moving.calls = PERF.moving.triangles = 0;
  for (const m of marbles) current.spin.add(m.mesh, m.halo);
  current.spin.add(fxLight);
  const L = current.L;
  FRAME.ortho = L.ortho; FRAME.target.copy(b2t(...L.target)); FRAME.iso.copy(FRAME.target).addScaledVector(camDir, 14);
  setShadow(L.shadow[0], L.shadow[1], FRAME.target);
  {
    // near ground: the slab's footprint plus a margin wide enough for its shadow and the marbles' light
    const c = current.bounds.getCenter(new THREE.Vector3()), h = current.bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    setGround(c.x, c.z, h.x + GROUND.margin, h.z + GROUND.margin);
  }
  resize();
  if (controls.enabled) { controls.target.copy(FRAME.target); camera.position.copy(FRAME.iso); camera.zoom = ZOOM; camera.updateProjectionMatrix(); controls.update(); }
  else { returning = false; snapCamera(); }
  settleCamera();
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
  document.getElementById('btn-rotate').disabled = !L.solo;
  const title = name === 'board' ? '3×3 mini-board' : name === 'pipes' ? 'Straight + Elbow' : lib[name].meta.title;
  document.getElementById('title').textContent = title;
  const count = current.placed.length + current.decor.length;
  document.getElementById('stats').textContent =
    `${count} tile${count > 1 ? 's' : ''} · ${Math.round(current.tris).toLocaleString()} triangles · three r${THREE.REVISION} · HDR studio · ${TONE} tone mapping`;
}
function rotateTile() {
  const v = current;
  if (!v.L.solo) return;
  v.spinFrom = v.spin.rotation.y; v.spinTo -= Math.PI / 2; v.spinT = 0;      // queued presses accumulate
}
function toggleOrbit() {
  controls.enabled = !controls.enabled;
  returning = !controls.enabled;
  document.getElementById('btn-orbit').classList.toggle('on', controls.enabled);
  invalidate();
}
function togglePause() { paused = !paused; document.getElementById('btn-pause').classList.toggle('on', paused); invalidate(); }
// live A/B of the post chain (B / G / V); the same switches exist as ?bloom=0 ?gtao=0 ?vig=0
function setFx(name, on) {
  FX[name] = on;
  invalidate();
  if (name === 'bloom') bloom.enabled = on;
  if (name === 'vignette') finish.uniforms.uVig.value.z = on ? POST.vignette.strength : 0;
  const b = document.getElementById('btn-' + name);
  if (b) b.classList.toggle('on', on);
}
for (const n of ['bloom', 'gtao', 'vignette']) { setFx(n, FX[n]); const b = document.getElementById('btn-' + n); if (b) b.onclick = () => setFx(n, !FX[n]); }

document.querySelectorAll('#views button').forEach((b) => { b.onclick = () => setView(b.dataset.view); });
document.getElementById('btn-rotate').onclick = rotateTile;
document.getElementById('btn-orbit').onclick = toggleOrbit;
document.getElementById('btn-pause').onclick = togglePause;
document.getElementById('btn-pause').classList.toggle('on', paused);
window.addEventListener('keydown', (e) => {
  if (e.key >= '0' && e.key <= '9') setView(VIEW_KEYS[Number(e.key)]);
  else if (e.key === 's' || e.key === 'S') setView('splitter');
  else if (e.key === 'r' || e.key === 'R') rotateTile();
  else if (e.key === 'o' || e.key === 'O') toggleOrbit();
  else if (e.key === 'b' || e.key === 'B') setFx('bloom', !FX.bloom);
  else if (e.key === 'g' || e.key === 'G') setFx('gtao', !FX.gtao);
  else if (e.key === 'v' || e.key === 'V') setFx('vignette', !FX.vignette);
  else if (e.code === 'Space') { e.preventDefault(); togglePause(); }
});

let lastFrame = performance.now();
setView(VIEW0);
// At most FPS_CAP frames a second: on a 120 Hz panel every other display refresh is skipped whole.
let nextTick = 0;
renderer.setAnimationLoop((now) => {
  if (FPS_CAP > 0) {
    const step = 1000 / FPS_CAP;
    if (now < nextTick - step * 0.25) return;
    nextTick = Math.max(nextTick + step, now + step * 0.5);
  }
  frame();
});

// ---- automation hooks (captures + smoke test) -----------------------------------------------------------
const r3 = (v) => +v.toFixed(3);
window.viewer = {
  ready: true, T, SINK, AEGIS, HEAVY, SPLIT, rig, kit, lib, views, scene, camera, renderer, marbles, manifest, composer, gtao, bloom, finish, POST, FX, setFx, key, ENV,
  CACHE, STATIC, MOTION, PERF, sceneRT, frame,
  setTime(t) { paused = true; simTime = t; frame(true); },
  // timeline state at t without drawing a frame (the smoke test scans a whole period with this)
  sample(t) { paused = true; simTime = t; current.group.updateMatrixWorld(true); applyTimeline(current, t); return window.viewer.state(); },
  setView, play() { paused = false; }, rotate: rotateTile,
  dataURL() {
    frame(true);
    if (SS === 1) return renderer.domElement.toDataURL('image/png');
    const c = document.createElement('canvas'); c.width = c.height = FIXED_SIZE;      // resolve the supersamples
    const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(renderer.domElement, 0, 0, FIXED_SIZE, FIXED_SIZE);
    return c.toDataURL('image/png');
  },
  state: () => {
    const v = current, ctl = (type) => { const pl = v.placed.find((p) => p.type === type); return pl && pl.ctl ? pl.ctl.st : null; };
    const pc = ctl('pulse_core'), bc = ctl('booster_coil'), rc = ctl('rail_cannon'), hc = ctl('heavy_core'), ac = ctl('aegis_clamp'), sc = ctl('splitter');
    return {
      view: v.name, t: r3(simTime), paused, orbit: controls.enabled, returning, revision: THREE.REVISION,
      fx: { bloom: bloom.enabled, gtao: FX.gtao, vignette: finish.uniforms.uVig.value.z > 0, msaa: sceneRT.samples, hdr: sceneRT.texture.type === THREE.HalfFloatType },
      cache: { ...CACHE, shadowAuto: renderer.shadowMap.autoUpdate, shadowBakes: PERF.shadowBakes, aoBakes: PERF.aoBakes, drawn: PERF.frames, skipped: PERF.skipped,
        shadowLight: PERF.shadowLight, lastShadow: PERF.last.shadow, lastLight: PERF.last.light, lastAO: PERF.last.ao, aoStale: PERF.last.aoStale, aoFade: +MOTION.fade.toFixed(3),
        liveGtao: LIVE_GTAO, patches: PERF.last.patches, shadowMap: key.shadow.mapSize.x },
      orbs: kit.orbs.uKitOrb.value.filter((o) => o.w > 0).length,
      spinDeg: +THREE.MathUtils.radToDeg(v.spin.rotation.y).toFixed(1), lift: +v.spin.position.y.toFixed(4),
      cam: camera.position.toArray().map(r3),
      tiles: v.placed.map((p) => p.type), decor: v.decor.map((p) => p.type), loaded: Object.keys(lib),
      seamGap: v.track.seamGap, seamKink: v.track.seamKink, trackLength: r3(v.track.length), problems: v.track.problems,
      marbles: alive.map((st) => ({ k: st.k, phase: st.phase, s: r3(st.s), pos: st.pos.toArray().map(r3), size: r3(st.scale * st.grow), glow: r3(st.glow) })),
      pulse: pc && { plungerX: +pc.plungerX.toFixed(4), charge: r3(pc.charge) },
      arches: bc && bc.pulse.map(r3),
      cannon: rc && { phase: r3(rc.phase), charge: r3(rc.charge), recoil: +rc.recoil.toFixed(4), bolt: r3(rc.bolt) },
      heavy: hc && { plungerX: +hc.plungerX.toFixed(4), charge: r3(hc.charge), bars: hc.bars.map(r3) },
      aegis: ac && { phase: r3(ac.phase), grip: r3(ac.grip), shield: r3(ac.shield), rise: r3(ac.rise), swing: r3(ac.swing), lift: r3(ac.lift), paneScaleY: ac.paneScaleY, paneVisible: ac.paneVisible },
      splitter: sc && { ph: r3(sc.ph), spark: r3(sc.spark), flash: r3(sc.flash) },
    };
  },
  gl: () => { const g = renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; },
  // calls / frameTriangles: the frame drawn last (bakeCalls of them went into a shadow / GTAO rebuild);
  // steady: a frame of the running animation, with nothing to rebuild
  info: () => ({ view: current.name, triangles: current.tris, calls: PERF.last.calls, frameTriangles: PERF.last.triangles,
    bakeCalls: PERF.last.bakeCalls, bakeTriangles: PERF.last.bakeTriangles, rebuilt: { shadow: PERF.last.shadow, ao: PERF.last.ao }, livePatches: PERF.last.patches,
    steadyCalls: PERF.steady.calls, steadyTriangles: PERF.steady.triangles, movingCalls: PERF.moving.calls, movingTriangles: PERF.moving.triangles,
    dpr: renderer.getPixelRatio(), fpsCap: FPS_CAP, msaa: sceneRT.samples, bloom: bloomSize(), buffer: renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(),
    programs: renderer.info.programs.length, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries,
    size: renderer.getSize(new THREE.Vector2()).toArray() }),
};
