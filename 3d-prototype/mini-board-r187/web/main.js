// Mini-board viewer: thirteen tiles from one kit, on a 3x3 circuit, alone on a plinth, or all together on
// the two facing 4x4 boards of a duel (Three.js r187, orthographic).
//
//   frame   scene (half-float, MSAA) once -> a compact bloom chain read straight from it (at most 960 px)
//           -> ONE full-screen draw to the canvas: scene x cached AO + bloom -> tone mapping + sRGB
//           -> warm vignette + dither. No full-size intermediate buffer is written after the scene.
//   static  the key's VSM shadow map and the GTAO buffer hold only things that do not move, so they are
//           built once and kept until a tile turns, the view changes or the camera moves ("static bake").
//           While a tile turns or the camera travels the GTAO is suspended (faded out, not re-traced) and
//           the turning tile gets a quarter-size shadow map; one clean rebuild follows when it settles.
//   moving  marbles are in neither: two instanced decals per marble lay its shadow, its contact shade and its
//           light over the static picture, and metals find the two marbles nearest them in a small grid
//           texture and mirror them (kit.js). No shader loops over marbles: the pool holds 64.
//           Parts a controller moves (jaws, cam, gears, carriage, plunger, barrel) are in neither as well:
//           they are drawn from the key into a small map of their own (coverage + height, blurred) that
//           every material reads for their shadow and their contact shade. It is redrawn only on frames
//           in which one of them moved; nothing static is ever rebuilt for them.
//   budget  a live window draws at the display's rate and at its pixel ratio (up to 2); on a 2x display
//           the edges are smoothed in the composite (FXAA) instead of by multisampling; the bloom is a
//           quarter-size pyramid (?fps= ?dpr= ?aa= ?bloom=). Captures (?size=) keep 4x multisampling.
//   light   one Cycles-baked HDR softbox studio (assets/studio_env.hdr) for everything + a shadowed key
//
//   view "board"  Pulse Core -> Straight -> Elbow -> Booster Coil -> Elbow -> Straight -> Rail Cannon
//   view "duel"   two 4x4 boards across an engagement lane: all thirteen tile types, eleven circuits
//   solo views    one tile on the concept plinth, running the same animation code on a one-tile circuit
//
// Everything that moves is a pure function of the timeline `t`, so `?t=<seconds>` reproduces a frame
// exactly. Tracks are not authored here: each tile's metadata JSON carries the very segments its
// rails were swept on in Blender (assets/<tile>.json), and a circuit is those segments chained
// through the placements. Blender is Z-up, glTF/Three is Y-up: blender (x, y, z) -> three (x, z, -y).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { b2t, createKit, createShieldMaterial, createMarbleDecals } from './kit.js';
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
// Edges. ?aa=fxaa|msaa|none, ?msaa=0|2|4|8 (samples of the HDR scene target).
//   2x (Retina) display   fxaa: the scene target is not multisampled at all (at 8 megapixels the 2x
//                         multisampling of v2 was a quarter of the frame's GPU time), the composite smooths
//                         the edges it finds, in the draw it makes anyway
//   1x display, ?size=    msaa 4x, no fxaa (captures are what the plates and the tests compare)
//   ?aa=msaa              multisampling as in v2 (2x on a 2x display, 4x otherwise), ?aa=none neither
//   ?msaa=N alone         exactly N samples and no fxaa (the v2 switch, for A/B); with ?aa=fxaa: both
const AA = ['fxaa', 'msaa', 'none'].includes(params.get('aa')) ? params.get('aa') : null;
const MSAA = params.has('msaa') ? Number(params.get('msaa')) : null;
const retina = (pixelRatio) => !FIXED_SIZE && pixelRatio >= 1.5;
const aaFor = (pixelRatio) => AA || (MSAA !== null ? (MSAA > 0 ? 'msaa' : 'none') : retina(pixelRatio) ? 'fxaa' : 'msaa');
const msaaFor = (pixelRatio) => MSAA ?? (aaFor(pixelRatio) === 'msaa' ? (retina(pixelRatio) ? 2 : 4) : 0);
// Interactive pixel budget (README, "Renderer v2"). None of it applies to a fixed-size capture.
//   ?dpr=1.5      exact device pixel ratio of the canvas. Default: the display's, at most 2 (native Retina)
//   ?fps=60       frame cap. Default 0: every display refresh (120 on a ProMotion panel)
//   ?bloom=fast   the bloom's first pass with 4 bilinear taps instead of 16 exact ones (A/B; ?bloom=0: no bloom)
//   ?aoScale=1    resolution of the cached GTAO buffer, as a fraction of the frame. Default: 0.5 on a 2x
//                 display (one AO texel per CSS pixel), 1 otherwise
const DPR = Number(params.get('dpr')) || 0, DPR_MAX = 2;
const FPS_CAP = params.has('fps') ? Math.max(0, Number(params.get('fps')) || 0) : 0;
const BLOOM_FAST = params.get('bloom') === 'fast';
const AO_SCALE = Number(params.get('aoScale')) || 0;
const aoScaleFor = (pixelRatio) => AO_SCALE || (!FIXED_SIZE && pixelRatio >= 1.5 ? 0.5 : 1);
const pixelRatioFor = () => (FIXED_SIZE ? SS : DPR || +Math.min(window.devicePixelRatio, DPR_MAX).toFixed(3));
// GPU budget switches (README, "GPU budget"). Both caches on = the shipping path; 0 = the old per-frame path.
const CACHE = { gtao: flag('gtaoCache'), shadow: flag('shadowCache') };   // ?gtaoCache=0 ?shadowCache=0
const SEAT_SHADE = CACHE.gtao && FX.gtao;                   // a seated marble's contact shade is analytic (G does not toggle it)
const MOVER_SHADOW = flag('movers');                        // ?movers=0 -> moving parts cast no shadow at all (A/B)
const MOVERS_MAP = Number(params.get('moversMap')) || 0;    // ?moversMap=1536 -> size of the moving parts' map (default: at most 512)
// ?instancing=0|1 -> never / always draw repeated static tiles as InstancedMesh. Default: where the layout asks (the duel)
const INSTANCING = params.has('instancing') ? flag('instancing') : null;
// ?stress=24 -> at least that many marbles at once: extra ones ride every circuit's rails between the
// regular ones (they are not launched, caught or fired: a load test of the marble pool and its decals)
const STRESS = Math.max(0, Number(params.get('stress')) || 0);
const ON_DEMAND = flag('idle');                             // ?idle=0 -> redraw every frame even when nothing changes
const PERF_HUD = params.get('perf') === '1';                // ?perf=1 -> frame time, draw calls, cache state
const DEBUG = params.get('debug') || '';                    // ?debug=ao|aoraw|normal|depth|bright|movers -> look at one buffer
if (params.get('ui') === '0') document.body.classList.add('clean');
// ?look=file.json -> look-dev overrides merged over the glTF material extras (iteration without a re-export)
const LOOK = params.get('look') ? await (await fetch('./' + params.get('look'))).json() : {};

const TILE_TYPES = ['pulse_core', 'booster_coil', 'rail_cannon', 'straight_pipe', 'elbow_pipe', 'empty_ceramic', 'heavy_core', 'aegis_clamp', 'splitter', 'alternator_gate', 'momentum_bend', 'resonator', 'shuttle_2x'];
const VIEW_KEYS = ['board', ...TILE_TYPES.slice(0, 5), 'pipes', 'empty_ceramic', 'heavy_core', 'aegis_clamp', 'splitter'];   // keys 0..9, then S (and A, M, N, X, D: see the key handler)
const LETTER_VIEWS = { s: 'splitter', a: 'alternator_gate', m: 'momentum_bend', n: 'resonator', x: 'shuttle_2x', d: 'duel' };
const VIEW0 = [...VIEW_KEYS, ...Object.values(LETTER_VIEWS)].includes(params.get('view')) ? params.get('view') : 'board';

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
// Khronos PBR Neutral keeps base-colour hue and saturation (README, "Tone mapping").
// the scene is rendered scene-linear; the final composite applies this operator and the sRGB transfer.
renderer.toneMapping = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, linear: THREE.LinearToneMapping }[TONE] || THREE.NeutralToneMapping;
renderer.toneMappingExposure = Number(params.get('exp')) || rig.post?.exposure || 1.0;
renderer.info.autoReset = false;                            // one frame = several render calls; count them all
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
const FRAME = { ortho: RIG.orthoScale, fit: null, target: RIG.target.clone(), iso: new THREE.Vector3() };   // set per view
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minZoom = 0.5; controls.maxZoom = 8;
controls.enabled = false;

function resize() {
  const w = FIXED_SIZE || window.innerWidth, h = FIXED_SIZE || window.innerHeight;
  const pr = pixelRatioFor();
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
  if (sceneRT.samples !== msaaFor(pr)) { sceneRT.samples = msaaFor(pr); sceneRT.dispose(); }   // (a window dragged to another display)
  sceneRT.setSize(buf.x, buf.y);
  const aoS = aoScaleFor(pr);
  gtao.setSize(Math.max(1, Math.round(buf.x * aoS)), Math.max(1, Math.round(buf.y * aoS)));
  BLOOM.setSize(buf.x, buf.y);                                  // (a quarter of the frame, whatever its size)
  finish.uniforms.uPx.value.set(1 / buf.x, 1 / buf.y); finish.uniforms.uFxaa.value = aaFor(pr) === 'fxaa' ? 1 : 0;
  gtao.updatePdMaterial({ radius: POST.gtao.denoise.radius * pr * aoS });   // the denoise kernel is in pixels: keep its footprint on the board
  STATIC.ao = STATIC.snap = STATIC.told = true; invalidate();          // new buffers: the cached AO is gone
  // (a `fit` frame, [wide, high] in world units, is kept whole whatever the window's shape)
  const aspect = w / h, fit = FRAME.fit;
  const half = (fit ? (aspect >= 1 ? Math.max(fit[1], fit[0] / aspect) : Math.max(fit[0], fit[1] * aspect)) : FRAME.ortho) / 2;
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
pmrem.dispose();                                            // (its working targets and materials are not needed again)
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
// light or (at any size that matters) the micro-grain, so only that rectangle runs the kit material.
// The rest is ONE colour: a flat plane without grain, without shadow and without a moving part over it,
// under a distant key, an environment and an orthographic camera, looks the same everywhere. So the far
// ground writes a constant and computes nothing: no environment lookup, no light, no texture per pixel.
// The constant is not derived by hand: a small quad of the kit's own ground material (extras off) is
// drawn far from the board into a 1 x 1 target whenever the camera turns or the view changes
// (probeGround), and the far ground's vertex shader reads that texel. The near material fades its
// extras to exactly zero along its rim (uKitFade), so the two meet on the same number: there is no
// seam to see. ?ground=full -> the old single plane; ?ground=debug tints the far part.
const GROUND = { mode: params.get('ground') || 'split', margin: 0.9, fade: 0.4, size: 30 };
const groundMaterial = (extras) => kit.upgrade(new THREE.MeshStandardMaterial({ name: 'Ground', color: RIG.ground, roughness: 0.9, metalness: 0 }), extras);
const groundNear = new THREE.Mesh(new THREE.BufferGeometry(), groundMaterial(
  { micro: 'board', grain: 0.16, grainRough: 0.08, mottle: 0.012, ...(GROUND.mode === 'full' ? {} : { fade: GROUND.fade }), ...((LOOK.materials || {}).Ground || {}) }));
const GROUND_PROBE = {
  rt: new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }),
  quad: new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), groundMaterial({ micro: 'board', grain: 0, movers: false })),
  camera: new THREE.OrthographicCamera(-0.05, 0.05, 0.05, -0.05, 1, 20),
  seen: new THREE.Quaternion(0, 0, 0, 0), stale: true, draws: 0,
};
GROUND_PROBE.rt.texture.minFilter = GROUND_PROBE.rt.texture.magFilter = THREE.NearestFilter;
const groundFar = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
  name: 'GroundFar', toneMapped: false,
  uniforms: { tProbe: { value: GROUND_PROBE.rt.texture }, uTint: { value: new THREE.Color(GROUND.mode === 'debug' ? '#F2B8D2' : '#FFFFFF') } },
  vertexShader: /* glsl */`uniform sampler2D tProbe; uniform vec3 uTint; flat varying vec3 vColor;
    void main() { vColor = texture2D( tProbe, vec2( 0.5 ) ).rgb * uTint; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
  fragmentShader: /* glsl */`flat varying vec3 vColor; void main() { gl_FragColor = vec4( vColor, 1.0 ); }`,
}));
groundNear.receiveShadow = true; groundFar.receiveShadow = false; GROUND_PROBE.quad.receiveShadow = false;
for (const g of [groundNear, groundFar, GROUND_PROBE.quad]) { g.rotation.x = -Math.PI / 2; g.position.y = -0.03; scene.add(g); }
GROUND_PROBE.quad.position.set(GROUND.size - 3, -0.03, GROUND.size - 3); GROUND_PROBE.quad.visible = false; GROUND_PROBE.quad.castShadow = false;
// the far ground's colour: the kit's ground material as this camera sees it, measured (one draw, one pixel)
function probeGround() {
  const P = GROUND_PROBE;
  if (!groundFar.visible || (!P.stale && P.seen.equals(camera.quaternion))) return false;
  P.stale = false; P.seen.copy(camera.quaternion);
  const shown = [groundNear, groundFar, DECALS.shade, DECALS.pool].map((o) => [o, o.visible]);
  for (const [o] of shown) o.visible = false;
  P.quad.visible = true;
  P.camera.quaternion.copy(camera.quaternion);
  P.camera.position.copy(P.quad.position).addScaledVector(camera.getWorldDirection(new THREE.Vector3()), -8); P.camera.updateMatrixWorld(true);
  const auto = renderer.shadowMap.autoUpdate, background = scene.background;
  renderer.shadowMap.autoUpdate = false; scene.background = null;
  renderer.setRenderTarget(P.rt); renderer.render(scene, P.camera);
  renderer.shadowMap.autoUpdate = auto; scene.background = background;
  P.quad.visible = false;
  for (const [o, v] of shown) o.visible = v;
  P.draws++;
  return true;
}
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
// What is drawn every frame and what is not (README, "Renderer v2"):
//   every frame   the scene into ONE multisampled half-float target; the bloom chain (12 small draws, the
//                 largest 960 px wide) read straight from it; ONE full-screen draw to the canvas that does
//                 everything else: scene x cached AO + bloom, tone mapping, sRGB, vignette, dither
//   on change     the key's shadow map and the GTAO buffer, in bakeStatic() further down
//   in motion     (a tile turning, the camera travelling) no GTAO at all, a quarter-size shadow map
//   movers        the small coverage + height map of the parts that move, on frames one of them moved
// dirty flags of the static bake (snap: no cross-fade, the old AO is of another picture; told: the cause is a
// view switch, a resize, a turn or the camera. A rebuild nobody announced is counted apart: PERF.unasked)
const STATIC = { shadow: true, ao: true, snap: true, told: true };
// camStill: seconds since the camera last moved; fade: how much of the AO the composite shows (0 while it is stale)
const MOTION = { camStill: Infinity, fade: 1, settle: 0.15, fadeOut: 0.08, fadeIn: 0.22 };
const RENDER = { dirty: true };                                          // something on screen changed while paused
const invalidate = () => { RENDER.dirty = true; };
const sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: msaaFor(pixelRatioFor()) });
const fsQuad = new FullScreenQuad(null);
const QUAD_VS = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;
const quadMaterial = (name, uniforms, fragmentShader) => new THREE.ShaderMaterial({ name, uniforms, vertexShader: QUAD_VS, fragmentShader, blending: THREE.NoBlending, depthTest: false, depthWrite: false, toneMapped: false });
const drawQuad = (material, target) => { renderer.setRenderTarget(target); fsQuad.material = material; fsQuad.render(renderer); };

// GTAOPass is the baker. bakeStatic() runs its depth / normal redraw, its AO trace and its denoise only
// when the static scene or the camera changed; the final composite multiplies the kept result onto every
// frame. The kept result is ONE 8-bit channel (the denoise writes straight into it), at half the frame
// on a 2x display: a fraction of a megabyte to read per frame instead of a full-size half-float buffer.
// Marbles and moving parts are not in it (they would leave ghosts): the kit grounds them itself.
const gtao = new GTAOPass(scene, camera, 4, 4, undefined,
  { radius: POST.gtao.radius, thickness: POST.gtao.thickness, distanceExponent: POST.gtao.distanceExponent, distanceFallOff: POST.gtao.distanceFallOff, scale: POST.gtao.scale, samples: POST.gtao.samples, screenSpaceRadius: false },
  POST.gtao.denoise);
gtao.blendIntensity = POST.gtao.intensity;
gtao.output = GTAOPass.OUTPUT.Off;                          // trace + denoise only; the final composite shows it
gtao.pdRenderTarget.dispose();
gtao.pdRenderTarget = new THREE.WebGLRenderTarget(4, 4, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false });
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
// Only solid, static geometry may write the depth / normal buffer the AO is traced in (and the cached
// shadow map): additive halos, the energy bolt and the contact decals would cast occlusion as if they
// were cards, and a marble or a jaw in mid-swing would leave its ghost in a buffer that is kept.
const noAO = new Set();
const MOVER_LAYER = 2;                                      // solid moving parts are also on this layer: the movers' map draws only it
{
  const hide = gtao._overrideVisibility.bind(gtao);
  gtao._overrideVisibility = () => {
    hide();
    const out = (o) => { if (o.visible) { o.visible = false; gtao._visibilityCache.push(o); } };
    for (const o of noAO) out(o);
    if (CACHE.gtao || gtao.forShadow) { for (const m of marbles) out(m.mesh); if (current) for (const o of current.live) out(o); }
  };
}

// ---- bloom: a quarter-size pyramid, read straight from the scene target ---------------------------------------
// v2 was a high-pass at half the frame (four taps of the scene and four of the AO per pixel) and five
// separable gaussians of 7 to 23 taps, two passes each. v3 is a pyramid:
//   prefilter  the scene straight down to a QUARTER of the frame. Every one of the 16 scene texels under a
//              bloom texel is read exactly once and thresholded on its own, so a two-pixel LED strip gives
//              all of its light whatever its position (v2 averaged first: a thin emitter lost part of it;
//              and a cap on the chain's size, ?bloomMax=, skipped texels outright). No AO read.
//   down       5 bilinear taps a level (centre + four diagonals: a [1 3 3 1] filter), halving down to a few texels
//   up         4 bilinear taps a level (a quadratic B-spline), each level adding its own share on the way up
// The shares (BLOOM.fit) are fitted, level by level, to the five gaussians v2 summed: same energy, same
// widths. The result is ONE quarter-size texture the final composite reads with a single tap.
// The threshold is unchanged: only what lies ABOVE it passes, with a soft knee, so surfaces lit by the
// studio stay razor sharp and emitters carry the glow.
const hdrTarget = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
const BLOOM_PASS = /* glsl */`
  uniform float uThreshold, uKnee;
  vec3 above( vec3 c ) {
    c = clamp( c, 0.0, 48.0 );
    float v = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ), k = max( v - uThreshold, 0.0 );
    return c * ( k * k / ( ( k + uKnee ) * max( v, 1e-4 ) ) );
  }`;
const BLOOM = {
  enabled: FX.bloom, fast: BLOOM_FAST, max: 8, levels: 2, down: [], up: [], sizes: [], weights: [],
  // what one level adds to the picture, as the sigma of a gaussian in frame pixels (a 1D simulation of this very chain)
  sigma: [3.28, 6.54, 14.24, 29.03, 58.33, 116.8, 233.67, 467.38],
  prefilter: quadMaterial('BloomPrefilter', { tScene: { value: sceneRT.texture }, uThreshold: { value: POST.bloom.threshold }, uKnee: { value: POST.bloom.knee },
    uLast: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() } }, BLOOM_PASS + /* glsl */`
    uniform sampler2D tScene;
    uniform vec2 uLast, uPx;
    void main() {
      vec3 sum = vec3( 0.0 );
      #ifdef BLOOM_FAST
        // ?bloom=fast: four bilinear taps, each the mean of 2 x 2 scene texels, thresholded per tap
        vec2 at = floor( gl_FragCoord.xy ) * 4.0;
        for ( int j = 0; j < 2; j ++ ) for ( int i = 0; i < 2; i ++ )
          sum += above( texture2D( tScene, min( at + vec2( 1.0 + 2.0 * float( i ), 1.0 + 2.0 * float( j ) ), uLast ) * uPx ).rgb );
        gl_FragColor = vec4( sum * 0.25, 1.0 );
      #else
        ivec2 at = ivec2( gl_FragCoord.xy ) * 4, last = ivec2( uLast );
        for ( int j = 0; j < 4; j ++ ) for ( int i = 0; i < 4; i ++ )
          sum += above( texelFetch( tScene, min( at + ivec2( i, j ), last ), 0 ).rgb );
        gl_FragColor = vec4( sum * 0.0625, 1.0 );
      #endif
    }`),
  downMaterial: quadMaterial('BloomDown', { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, /* glsl */`
    uniform sampler2D tSrc;
    uniform vec2 uTexel;
    varying vec2 vUv;
    void main() {
      vec2 d = vec2( uTexel.x, - uTexel.y );
      gl_FragColor = vec4( 0.5 * texture2D( tSrc, vUv ).rgb + 0.125 * ( texture2D( tSrc, vUv + uTexel ).rgb + texture2D( tSrc, vUv - uTexel ).rgb
        + texture2D( tSrc, vUv + d ).rgb + texture2D( tSrc, vUv - d ).rgb ), 1.0 );
    }`),
  // out = own share of this level + the coarser levels, magnified (uGain: the coarsest level's share, when tSrc is it)
  upMaterial: (first) => {
    const m = quadMaterial(first ? 'BloomUpFirst' : 'BloomUp', { tSrc: { value: null }, tOwn: { value: null }, uTexel: { value: new THREE.Vector2() }, uOwnTexel: { value: new THREE.Vector2() },
      uShare: { value: 1 }, uGain: { value: 1 } }, /* glsl */`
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
      }`);
    if (first) m.defines = { BLOOM_FIRST: '' };
    return m;
  },
  // Shares of the levels for a frame `long` pixels on its longer side. v2 summed five gaussians, each worth
  // 3 x strength x w(i); in frame pixels their sigmas were q x [2, 6.96, 19.9, 52, 128.3], q being the
  // size of a v2 bloom texel (2 px, more on a window past 1920: its chain was capped at 960). Each is
  // split over the two pyramid levels that bracket it so that energy and variance are kept.
  fit(long) {
    const q = FIXED_SIZE ? 2 : Math.max(2, long / 960), S = this.sigma, n = this.levels, w = new Array(n).fill(0);
    const mix = (f) => f + (1.2 - 2 * f) * POST.bloom.radius;
    [[2, 1.0], [6.96, 0.8], [19.9, 0.6], [51.97, 0.4], [128.3, 0.2]].forEach(([sigma, f]) => {
      const t = sigma * q, g = 3 * POST.bloom.strength * mix(f);
      let k = 0;
      while (k < n - 1 && S[k + 1] <= t) k++;
      if (k === n - 1 || t <= S[k]) { w[k] += g; return; }
      const a = (S[k + 1] ** 2 - t * t) / (S[k + 1] ** 2 - S[k] ** 2);
      w[k] += g * a; w[k + 1] += g * (1 - a);
    });
    return w;
  },
  setSize(width, height) {
    let w = Math.max(1, Math.ceil(width / 4)), h = Math.max(1, Math.ceil(height / 4));
    this.prefilter.uniforms.uLast.value.set(width - 1, height - 1); this.prefilter.uniforms.uPx.value.set(1 / width, 1 / height);
    finish.uniforms.uBloomUv.value.set(width / (4 * w), height / (4 * h));   // (a frame that is not a multiple of 4: the last texel hangs over)
    // as many levels as the widest v2 gaussian needs, as long as there are texels to halve
    const widest = 128.3 * (FIXED_SIZE ? 2 : Math.max(2, Math.max(width, height) / 960));
    let n = 2;
    while (n < this.max && this.sigma[n - 1] < widest && Math.min(w, h) >> (n - 1) >= 1) n++;
    this.levels = n;
    for (let i = 0; i < n; i++) {
      this.sizes[i] = [w, h];
      (this.down[i] ||= hdrTarget()).setSize(w, h);
      if (i < n - 1) (this.up[i] ||= hdrTarget()).setSize(w, h);
      w = Math.max(1, Math.ceil(w / 2)); h = Math.max(1, Math.ceil(h / 2));
    }
    this.weights = this.fit(Math.max(width, height));
    finish.uniforms.tBloom.value = this.up[0].texture;
  },
  render() {
    drawQuad(this.prefilter, this.down[0]);
    const D = this.downMaterial.uniforms, n = this.levels;
    for (let i = 1; i < n; i++) { D.tSrc.value = this.down[i - 1].texture; D.uTexel.value.set(1 / this.sizes[i - 1][0], 1 / this.sizes[i - 1][1]); drawQuad(this.downMaterial, this.down[i]); }
    for (let i = n - 2; i >= 0; i--) {
      const m = i === 0 ? this.upFirst : this.upRest, U = m.uniforms, coarsest = i === n - 2;
      U.tSrc.value = (coarsest ? this.down[i + 1] : this.up[i + 1]).texture; U.uGain.value = coarsest ? this.weights[i + 1] : 1;
      U.uTexel.value.set(0.5 / this.sizes[i + 1][0], 0.5 / this.sizes[i + 1][1]);
      U.tOwn.value = this.down[i].texture; U.uOwnTexel.value.set(0.5 / this.sizes[i][0], 0.5 / this.sizes[i][1]); U.uShare.value = this.weights[i];
      drawQuad(m, this.up[i]);
    }
  },
};
if (BLOOM.fast) BLOOM.prefilter.defines = { BLOOM_FAST: '' };
BLOOM.upFirst = BLOOM.upMaterial(true); BLOOM.upRest = BLOOM.upMaterial(false);

// ---- the final composite: the ONLY full-screen draw after the scene, straight to the canvas -------------------
// scene x mix(1, AO, intensity) (the arithmetic of GTAOPass's own blend) + bloom, then tone mapping + sRGB
// (three's own chunks: this material is drawn to the screen, so the renderer hands it its tone mapping and
// output colour space), then the photographic finish in display space: a delicate warm fall-off toward the
// corners of the frame (the concept sheets have it) and a triangular dither, so the long cream gradients
// cannot band. The scene's alpha is 1 everywhere except on a marble or a moving part (they write 0): those
// are not in the cached AO buffer, so the AO found at their pixels belongs to what is behind them and is
// skipped (uMask).
// ?aa=fxaa (the default on a 2x display, where the scene target is then NOT multisampled): the edges are
// smoothed here, in the same draw. It is FXAA 3.11's console kernel (Timothy Lottes): four corner taps find
// an edge and its direction, a flat pixel leaves at once, an edge pixel takes four more taps along the edge.
// It runs on the HDR scene before AO and bloom, in a range-compressed copy (c / (1 + luma), undone after),
// so an edge between an LED at 6 and a shadow at 0.1 is blended the way the eye will see it tone-mapped.
const finish = new THREE.ShaderMaterial({
  name: 'Final',
  uniforms: { tScene: { value: sceneRT.texture }, tAO: { value: gtao.pdRenderTarget.texture }, tBloom: { value: null }, uBloomUv: { value: new THREE.Vector2(1, 1) },
    uAO: { value: 0 }, uMask: { value: CACHE.gtao ? 1 : 0 }, uBloom: { value: 1 }, uFxaa: { value: 0 }, uPx: { value: new THREE.Vector2() },
    uVig: { value: new THREE.Vector3(POST.vignette.inner, POST.vignette.outer, FX.vignette ? POST.vignette.strength : 0) }, uTint: { value: new THREE.Color(...POST.vignette.tint) } },
  vertexShader: QUAD_VS, blending: THREE.NoBlending, depthTest: false, depthWrite: false,
  fragmentShader: /* glsl */`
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
// ?debug=ao|aoraw|normal|depth|bright|movers: one buffer on the canvas instead of the composite
const debugMaterial = DEBUG ? quadMaterial('Debug', { tDiffuse: { value: null }, uGain: { value: new THREE.Vector4(1, 1, 1, 0) } }, /* glsl */`
  uniform sampler2D tDiffuse; uniform vec4 uGain; varying vec2 vUv;
  void main() { vec4 t = texture2D( tDiffuse, vUv ); gl_FragColor = vec4( mix( t.rgb, t.rrr, uGain.w ) * uGain.rgb, 1.0 ); }`) : null;
function debugView() {
  const u = debugMaterial.uniforms;
  u.uGain.value.set(1, 1, 1, 0);
  if (DEBUG === 'depth') { const d = gtao.depthRenderMaterial.uniforms; d.cameraNear.value = camera.near; d.cameraFar.value = camera.far; return gtao.depthRenderMaterial; }
  if (DEBUG === 'ao') { u.tDiffuse.value = gtao.pdRenderTarget.texture; u.uGain.value.w = 1; }
  else if (DEBUG === 'aoraw') u.tDiffuse.value = gtao.gtaoRenderTarget.texture;
  else if (DEBUG === 'normal') u.tDiffuse.value = gtao.normalRenderTarget.texture;
  else if (DEBUG === 'bright') { u.tDiffuse.value = BLOOM.down[0].texture; u.uGain.value.set(4, 4, 4, 0); }   // what the bloom sees (x4, so faint contributions show)
  else if (DEBUG === 'movers') { u.tDiffuse.value = MOVERS.map.texture; u.uGain.value.set(1, 4, 1, 0); }
  else return null;
  return debugMaterial;
}

// ---- moving parts: their own small shadow map --------------------------------------------------------------
// Everything a controller moves is drawn from the key light into a small half-float target: r = 1 (a solid
// is here), g = its height. One blur pass turns that into a soft silhouette and a locally averaged height
// (g / r). Every kit material reads it (kit.js, uKitMov): a point below a part, along the light, is in its
// shadow; a point just below it also loses ambient light. The static shadow map and the GTAO buffer never
// hear of it, so a jaw can swing and a carriage can slide for as long as they like without a rebuild.
// v3: at most 512 x 512 (it was 1536 on the duel, blurred in two passes of five taps: 23.6 million texture
// reads on every frame a jaw moved; now 1.3 million). The target is multisampled, so a silhouette still
// crosses a texel smoothly, and the blur is five bilinear taps in one pass. It is redrawn only when a part's matrix
// really changed (by more than 1e-4), not because a controller wrote the same pose again.
const MOVERS = {
  map: new THREE.WebGLRenderTarget(4, 4, { format: THREE.RGFormat, type: THREE.HalfFloatType, depthBuffer: false }),
  target: new THREE.WebGLRenderTarget(4, 4, { format: THREE.RGFormat, type: THREE.HalfFloatType, depthBuffer: true, samples: 4 }),
  size: 0, max: 512, draws: 0, stamp: null, pose: new Float32Array(0), on: null,
  camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 16),
  sigmaWorld: 0.011,                                          // the penumbra wanted, world units (as wide as the texels allow)
  blur: quadMaterial('MoverBlur', { tSrc: { value: null }, uTap: { value: new THREE.Vector2() } }, /* glsl */`
    uniform sampler2D tSrc;
    uniform vec2 uTap;
    varying vec2 vUv;
    void main() {
      vec2 d = vec2( uTap.x, - uTap.y );
      gl_FragColor = 0.5 * texture2D( tSrc, vUv ) + 0.125 * ( texture2D( tSrc, vUv + uTap ) + texture2D( tSrc, vUv - uTap ) + texture2D( tSrc, vUv + d ) + texture2D( tSrc, vUv - d ) );
    }`),
  depth: new THREE.ShaderMaterial({ name: 'MoverHeight', blending: THREE.NoBlending,
    vertexShader: /* glsl */`varying float vY; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`varying float vY; void main() { gl_FragColor = vec4( 1.0, vY, 0.0, 1.0 ); }` }),
};
MOVERS.camera.layers.set(MOVER_LAYER);
kit.movers.uKitMov.value = MOVERS.map.texture;
MOVERS.look = kit.movers.uKitMovP.value.clone();              // (?shadowCache=0 draws the parts into the key's own map instead)
// the frustum of the view's shadow map; a texel is 12 mm on one tile and on the board, 21 mm on the duel
function setMovers(extent, centre, size) {
  const M = MOVERS, c = M.camera;
  c.position.copy(centre).addScaledVector(RIG.keyDir, 8); c.up.set(0, 1, 0); c.lookAt(centre);
  Object.assign(c, { left: -extent, right: extent, top: extent, bottom: -extent }); c.updateProjectionMatrix(); c.updateMatrixWorld(true);
  if (M.size !== size) { M.size = size; M.map.setSize(size, size); M.target.setSize(size, size); }
  // five taps: the centre (half the weight) and four diagonal ones `tap` texels out. Variance tap^2 / 2:
  // the taps go out as far as the wanted penumbra asks, between 1 texel (a 3 x 3 tent) and 1.5 (no gaps yet)
  const texel = 2 * extent / size, tap = Math.min(1.5, Math.max(1, Math.SQRT2 * M.sigmaWorld / texel));
  M.blur.uniforms.uTap.value.set(tap / size, tap / size);
  kit.movers.uKitMovMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
  M.stamp = null;
}
const _clear = new THREE.Color();
// redraw it if a mover is somewhere else than when it was last drawn (their world matrices are the whole state)
function drawMovers(view) {
  const M = MOVERS, parts = MOVER_SHADOW ? view.solid : [], n = parts.length * 16;
  let moved = M.stamp !== view || M.pose.length !== n || M.on !== MOVER_SHADOW;
  if (M.pose.length !== n) M.pose = new Float32Array(n);
  for (let p = 0; p < parts.length; p++) {
    parts[p].updateWorldMatrix(true, false);
    const e = parts[p].matrixWorld.elements;
    if (!moved) for (let i = 0; i < 16; i++) if (Math.abs(e[i] - M.pose[16 * p + i]) > 1e-4) { moved = true; break; }
  }
  if (!moved) return false;
  for (let p = 0; p < parts.length; p++) M.pose.set(parts[p].matrixWorld.elements, 16 * p);
  M.stamp = view; M.on = MOVER_SHADOW;
  const auto = renderer.shadowMap.autoUpdate, background = scene.background, clear = renderer.getClearColor(_clear).getHex(), alpha = renderer.getClearAlpha();
  renderer.shadowMap.autoUpdate = false; scene.background = null; scene.overrideMaterial = M.depth;
  renderer.setRenderTarget(M.target); renderer.setClearColor(0x000000, 0); renderer.clear();
  if (parts.length) renderer.render(scene, M.camera);
  scene.overrideMaterial = null; scene.background = background; renderer.shadowMap.autoUpdate = auto; renderer.setClearColor(clear, alpha);
  M.blur.uniforms.tSrc.value = M.target.texture; drawQuad(M.blur, M.map);
  M.draws++;
  return true;
}

// ---- assets --------------------------------------------------------------------------------
const draco = new DRACOLoader().setDecoderPath('./vendor/draco/');
const loader = new GLTFLoader().setDRACOLoader(draco);
const manifest = await (await fetch('./assets/manifest.json')).json();
const SPEC = manifest.spec;                                 // the kit numbers the tiles were built on
const BOARD_FILES = ['board_showcase', 'board_3x3', 'board_2x1', 'board_duel'];
// contact-shadow decals: ONE per footprint (1x1, 1x2, 1x3), shared by every tile that stands on it
const textureLoader = new THREE.TextureLoader();
const [tileAssets, boardAssets, contactAssets] = await Promise.all([
  Promise.all(TILE_TYPES.map(async (t) => [t, await loader.loadAsync(`./assets/${t}.glb`), await (await fetch(`./assets/${t}.json`)).json()])),
  Promise.all(BOARD_FILES.map(async (b) => [b, await loader.loadAsync(`./assets/${b}.glb`)])),
  Promise.all(Object.entries(manifest.contact || {}).map(async ([k, c]) => [k, c, await textureLoader.loadAsync(`./assets/${c.file}`)])),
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
// (kit v2: the two bowls of the kit. Producers: the golden dish; sinks: the receiver's contact ring + dish)
const PRODUCER_DISH = ['Gold', 'Champagne'], SINK_DISH = ['ReceiverRing', 'Champagne'];
const DISH_MATERIALS = { pulse_core: PRODUCER_DISH, heavy_core: PRODUCER_DISH, resonator: PRODUCER_DISH, rail_cannon: SINK_DISH, aegis_clamp: SINK_DISH };

// One material and one quad geometry per decal; a tile of the same footprint turned the other way (a 2x1
// piece under a 1x2 decal) gets the same texture with its UVs a quarter turn round.
const contactDecals = {};
for (const [key, c, tex] of contactAssets) {
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  // an unlit multiply-style decal: lighting must not brighten it
  contactDecals[key] = { ...c, geometries: {}, material: new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: (LOOK.contact ?? 0.50),
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, name: 'ContactShadow' }) };
}
function contactShadow(meta) {
  const d = meta.contact && contactDecals[meta.contact.key];
  if (!d) return null;
  const [x0, x1, y0, y1] = meta.contact.quad, z = meta.contact.z;
  const turned = (x1 - x0 > y1 - y0) !== (d.cells[0] > d.cells[1]) && d.cells[0] !== d.cells[1];
  const geo = d.geometries[meta.contact.quad.join() + turned] ||= (() => {
    const g = new THREE.BufferGeometry();          // blender (x, y, z) -> three (x, z, -y); UV (0, 0) at (x0, y0), as it was baked
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, z, -y0, x1, z, -y0, x1, z, -y1, x0, z, -y1], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(turned ? [0, 1, 0, 0, 1, 0, 1, 1] : [0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  })();
  const o = new THREE.Mesh(geo, d.material);
  o.name = 'ContactShadow'; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 2; o.userData.noAO = true;
  return o;
}

// One library entry per tile type. Placements are clones: geometry, materials and textures are shared,
// so a board costs zero extra bytes. Kit v2: everything in a tile that never moves arrives as ONE mesh per
// material (nodes "S_<Material>", blender/export_glb.py merge_static); only what a controller moves (a
// plunger, a gear, a clamp arm: meta.movers) is still a node of its own. meta.casters / meta.emissive name
// those nodes.
//   mats   the type's materials, by name: what a placement is drawn with, and what its controller animates
//   live   the "moving part" twin of a material that a tile uses on static AND on moving parts
//   make   name -> a fresh material of that recipe: a second placement of a type in one view gets its own
//          copy of everything its controller animates (see controllerFor)
const lib = {};
// the marbles are pooled (below): no tile carries one
const marbleGeometry = new THREE.SphereGeometry(SPEC.marbleR, 32, 16);
for (const [type, gltf, meta] of tileAssets) {
  const mats = {}, live = {}, make = {}, rest = {}, liveOnly = new Set(), casters = new Set(meta.casters), moverNames = new Set(meta.movers);
  let tris = 0;
  const moving = (o) => { for (let p = o; p && p !== gltf.scene; p = p.parent) if (moverNames.has(p.name)) return true; return false; };
  const meshes = [];
  gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const staticNames = new Set(meshes.filter((o) => !moving(o)).map((o) => o.material.name));
  for (const o of meshes) {
    const m = o.material, name = m.name, mover = moving(o);
    tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    // multi-material meshes arrive as a Group of primitives named after the node: inherit the flag
    const owner = o.parent && o.parent.isGroup && o.parent !== gltf.scene && (casters.has(o.parent.name) || meta.movers.includes(o.parent.name)) ? o.parent.name : o.name;
    o.castShadow = casters.has(owner); o.receiveShadow = true;
    if (meta.emissive.includes(owner)) { o.castShadow = false; o.receiveShadow = false; }
    o.userData.live = mover;                                     // not in the static bake, never instanced
    if (name === 'SparkWarm') {
      // the Splitter's glint: light, not a surface. One additive HDR star drawn over everything; its
      // controller turns it to the camera, scales it and sets its level. Hidden until a marble parts
      make[name] ||= () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.76, 0.42), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, name });
      o.material = mats[name] ||= make[name]();
      o.castShadow = false; o.receiveShadow = false; o.userData.noAO = true; o.renderOrder = 6; o.visible = false;
      continue;
    }
    if (m.userData.shield) {
      // the Aegis Clamp's energy pane: one blended layer (kit.js createShieldMaterial). It is light, not
      // a solid: it stays out of the depth / normal buffer the GTAO is traced in, like the halos.
      if (!make[name]) { const look = applyLook(m); make[name] = () => createShieldMaterial(m, { env: envMap, envIntensity: ENV.metal, overrides: look }); }
      o.material = mats[name] ||= make[name]();
      o.userData.noAO = true; o.renderOrder = 4;
      continue;
    }
    if (!make[name]) {
      const source = m.clone(), look = applyLook(source);         // (kit.upgrade works in place: every material starts from this copy)
      make[name] = (extra) => kit.upgrade(source.clone(), { ...look, ...extra });
    }
    // a material only moving parts use IS the live one (controllers find a BarrelGlow under its own name)
    if (!mover) o.material = mats[name] ||= make[name]();
    else if (staticNames.has(name)) o.material = live[name] ||= make[name]({ live: true });
    else { o.material = mats[name] ||= make[name]({ live: true }); liveOnly.add(name); }
  }
  for (const [name, m] of Object.entries(mats)) rest[name] = { emissiveIntensity: m.emissiveIntensity, color: m.color.clone(), emissive: m.emissive ? m.emissive.clone() : null };
  const decal = contactShadow(meta);
  if (decal) { (gltf.scene.getObjectByName(meta.root) || gltf.scene).add(decal); tris += 2; }
  lib[type] = { type, meta, scene: gltf.scene, mats, live, make, rest, liveOnly, animated: new Set(), tris };
}
const boards = {};
for (const [name, gltf] of boardAssets) {
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.receiveShadow = true;
    const slab = o.name.startsWith('Board') && !o.name.endsWith('Lines');
    o.castShadow = slab;
    const source = o.material.clone(), look = applyLook(source);  // (two slabs in one file share a material: each gets its own burn)
    if (slab) {
      // delicate warm burn toward the slab edge, sized from the slab itself (any board gets it)
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox, c = bb.getCenter(new THREE.Vector3()), h = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      o.material = kit.upgrade(source, { vignette: [c.x, c.z, h.x, h.z, 0.42, 0.075], ...look });
    } else {
      o.material = kit.upgrade(source, look);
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
const T = { period: 3.0, period0: 3.0, chargeStart: 0.35, fire: 1.5, respawn: 2.35, respawnDur: 0.5, v0: 0.85, v1: 1.15 };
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
// Momentum Bend: a coil band flares as the marble comes level with it (`near`, track units) and cools behind
// it (`cool`); the boost trail shows from `trail` of the way up to full speed; the streak that shoots out of
// the exit lasts `streak` seconds
const BEND = { near: 0.07, cool: 0.30, trail: [0.12, 0.62], streak: 0.55, fire: 0.07 };   // fire: tiles before the port, between the clamps
// Resonator, in seconds from the moment the two wing orbs are under the middle of their arches: the pickup pulse
// sets off as they come in under the flanges (`lead` earlier) and runs in along the couplers (over `ripple`), the
// ring charges, the induced orb grows in the dish (`born`, over `grow`) and is launched (`fire`). An arch flares
// as its orb comes under it (`near`, track units) and cools behind it (`cool`)
const RESON = { lead: 0.13, ripple: 0.10, born: -0.05, grow: 0.26, fire: 0.52, near: 0.12, cool: 0.24 };
// Shuttle 2x, in seconds of a period: a pair of marbles runs the two tracks, the one on the plain track `lag`
// behind the one under the carriage; when both have left, the carriage slides to the other track (`slide`: from,
// to). Its strips flare as the orb comes under it (`near`, track units) and cool behind it (`cool`)
const SHUT = { lag: 0.16, slide: [1.25, 2.15], near: 0.15, cool: 0.30 };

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
// The duel: two 4x4 boards that face each other across an engagement lane (assets/board_duel.glb), all thirteen
// tile types at work at once. A view like this one is several circuits, each on its own clock (`t0`, seconds):
//   tiles    a circuit as above: a source or an open end first, a sink, a splitter, a gate or an open end last
//   pieces   a multi-cell piece and the plain pipes that lead into / out of its tracks (`pipes`)
//   from     the circuit starts where a track of that piece ends: the piece hands its marble over (no fade,
//            same instant, same size), so a Resonator or a Shuttle feeds real consumers
// `at` names the board a circuit stands on; cells are [column, row] on that board, row 3 of the player's
// and row 0 of the rival's being the ones on the lane. q = 1 runs toward the rival, q = 3 back at the player.
const DUEL_GAP = 0.94;                                      // between the two grids (blender/export_glb.py DUEL_GAP)
LAYOUTS.duel = { board: 'board_duel', cells: [4, 4], fit: [9.9, 6.3], ortho: 6.3, target: [0.0, 0.0, 0.06], shadow: [5.3, 4096, 0.60],
  period: 3.6, instanced: true, title: 'Duel: two 4×4 boards',
  origins: { P: [0, -(2 + DUEL_GAP / 2)], R: [0, 2 + DUEL_GAP / 2] },
  circuits: [
    // ---- player (flows toward the lane) ----
    { id: 'P-core', at: 'P', t0: 0.0, tiles: [['pulse_core', 0, 0, 1], ['straight_pipe', 0, 1, 1], ['booster_coil', 0, 2, 1], ['rail_cannon', 0, 3, 1]] },
    { id: 'P-reson', at: 'P', t0: 0.9, pieces: [['resonator', 2, 1, 1]], pipes: [['straight_pipe', 1, 0, 1], ['straight_pipe', 3, 0, 1]], decor: [['empty_ceramic', 2, 0, 0]] },
    { id: 'P-wingA', at: 'P', from: 'P-reson', tiles: [['straight_pipe', 1, 2, 1], ['rail_cannon', 1, 3, 1]] },
    { id: 'P-coreOut', at: 'P', from: 'P-reson', tiles: [['booster_coil', 2, 2, 1], ['aegis_clamp', 2, 3, 1]] },
    { id: 'P-wingB', at: 'P', from: 'P-reson', tiles: [['straight_pipe', 3, 2, 1], ['alternator_gate', 3, 3, 1]] },
    // ---- rival (flows back at the player) ----
    { id: 'R-core', at: 'R', t0: 1.7, tiles: [['heavy_core', 1, 3, 3], ['momentum_bend', 1, 2, 3], ['elbow_pipe', 0, 2, 3], ['booster_coil', 0, 1, 3], ['splitter', 0, 0, 3]],
      decor: [['empty_ceramic', 0, 3, 0]] },
    { id: 'R-shuttle', at: 'R', t0: 1.8, lag: 0, pieces: [['shuttle_2x', 2, 2, 3]], pipes: [['straight_pipe', 2, 3, 3], ['straight_pipe', 3, 3, 3]] },
    { id: 'R-laneA', at: 'R', from: 'R-shuttle', tiles: [['straight_pipe', 2, 1, 3], ['rail_cannon', 2, 0, 3]] },
    { id: 'R-laneB', at: 'R', from: 'R-shuttle', tiles: [['straight_pipe', 3, 1, 3], ['aegis_clamp', 3, 0, 3]] },
  ] };
// (a tile with no track, kind "blank", is decor: it is placed and lit like any other but owns no circuit)
// (a multi-cell piece, `meta.cells`, is not a link of a circuit either: it is shown on the 3x3 board, as near
//  the middle as the grid allows (an odd span sits on the middle cell, an even one on it and the cell nearer the
//  camera), framed on its own centre like its concept; it runs its own tracks, see `pieces` in buildView.
//  R turns it about the middle of the board, so an even span needs a wider shadow frustum)
const PIECE_ORTHO = { shuttle_2x: 3.70 };
const pieceLayout = (t, meta) => {
  const mid = (a) => { const v = meta.cells.map((c) => c[a]); return (Math.min(...v) + Math.max(...v)) / 2; };
  const ci = mid(0), cj = mid(1), c0 = Math.floor(1 - ci + 1e-9), r0 = Math.floor(1 - cj + 1e-9), off = Math.max(Math.abs(c0 - 1 + ci), Math.abs(r0 - 1 + cj));
  return { board: 'board_3x3', cells: [3, 3], ortho: PIECE_ORTHO[t] || 3.55, target: [c0 - 1 + ci, r0 - 1 + cj, 0.09], shadow: [3.2 + 2 * off, 4096],
    tiles: [], decor: [], pieces: [[t, c0, r0, 0]], solo: true };
};
for (const [t, , meta] of tileAssets) LAYOUTS[t] = meta.cells
  ? pieceLayout(t, meta)
  : { board: 'board_showcase', cells: [1, 1], ortho: RIG.orthoScale, target: rig.camera.target, shadow: [1.6, 2048],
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

// alt: the lane every other marble takes through an Alternator Gate (straight on instead of turned)
function buildTrack(placed, alt = false, fed = false) {       // fed: a piece hands its marble over at the first port (no fade-in run)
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
    const local = sampleSegments(alt && meta.kind === 'gate' ? meta.anchors.straight : meta.path, reverse);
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
  const head = source || fed ? [] : run(P[0], -1), tail = sink || split ? [] : run(P[P.length - 1], 1);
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
function tauAtS(track, s) {                                  // when (seconds after it starts) a marble is at arc length s
  const P = track.pts, i = Math.min(locate(P, 's', s), P.length - 2), a = P[i], b = P[i + 1];
  return lerp(a.tau, b.tau, clamp01((s - a.s) / Math.max(b.s - a.s, 1e-9)));
}
// A track of its own inside a multi-cell piece: its segments (piece space) placed with `pl`, with the usual
// fade run outside an open end. r: the orb that rolls on it; every point is timed at the kit speed.
// pipes: plain pipes placed beside the piece. Those that meet an end of the track become part of it (and so
// on, pipe after pipe); the clock still reads 0 where the marble comes into the PIECE, so nothing the piece
// does depends on what leads up to it (tau is negative on the way in).
// handoffs: points where another circuit takes the marble over: a track that ends on one has no fade-out run.
function pieceTrack(pl, segs, { head = true, tail = true, r = SPEC.marbleR, pipes = [], handoffs = [] } = {}) {
  const world = (pts, o) => pts.map((p) => { const [x, y] = rot2(p.x, p.y, o.q), [tx, ty] = rot2(p.tx, p.ty, o.q); return { x: x + o.cx, y: y + o.cy, tx, ty }; });
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6 && a.tx * b.tx + a.ty * b.ty > 1 - 1e-9;
  let inner = world(sampleSegments(segs, false), pl), lead = 0;
  for (let grew = true; grew;) {
    grew = false;
    for (const pp of pipes) {
      if (pp.used) continue;
      for (const rev of [false, true]) {
        const pts = world(sampleSegments(lib[pp.type].meta.path, rev), pp);
        if (head && near(pts[pts.length - 1], inner[0])) { lead += pts.length - 1; inner = [...pts.slice(0, -1), ...inner]; pp.used = grew = true; break; }
        if (tail && near(inner[inner.length - 1], pts[0])) { inner = [...inner, ...pts.slice(1)]; pp.used = grew = true; break; }
      }
    }
  }
  const run = (p, sign, n = 30) => Array.from({ length: n }, (_, i) => {
    const d = sign * LEAD * (sign < 0 ? (n - i) / n : (i + 1) / n);
    return { x: p.x + p.tx * d, y: p.y + p.ty * d, tx: p.tx, ty: p.ty };
  });
  const end = inner[inner.length - 1], handoff = tail ? handoffs.find((h) => !h.lane && near(end, h.at)) : null;
  const a = head ? run(inner[0], -1) : [], b = tail && !handoff ? run(end, 1) : [], pts = [...a, ...inner, ...b];
  const roll = rideZ(r) - SPEC.railZ, q = new THREE.Quaternion(), dq = new THREE.Quaternion(), axis = new THREE.Vector3();
  let s = 0;
  pts.forEach((p, i) => {
    if (i) { const o = pts[i - 1], d = Math.hypot(p.x - o.x, p.y - o.y); s += d; axis.set(-p.ty, 0, -p.tx).normalize(); q.premultiply(dq.setFromAxisAngle(axis, d / roll)); }
    p.s = s; p.q = q.clone();
  });
  const sIn = pts[a.length + lead].s - (a.length ? pts[a.length].s : 0);   // how much pipe leads up to the piece
  for (const p of pts) p.tau = (p.s - sIn) / T.v0;
  // sOn: where the piece's own track begins (its anchors count from here); tau0 / tauEnd: the marble's life on it
  const track = { pts, length: s, sIn, sOn: pts[a.length + lead].s, sOff: pts[pts.length - 1 - b.length].s, tau0: pts[0].tau, tauEnd: pts[pts.length - 1].tau, handoff };
  if (handoff) handoff.lane = track;
  return track;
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
const POOL = 64;                                             // marbles at once. No shader counts them (kit.js createMarbleDecals): raise it at will
const boxes = (rig.studio || rig.tent).softboxes;            // the panels baked into the HDR
const keyCard = boxes.find((c) => c.name.startsWith('key softbox'));
const fillCard = boxes.find((c) => c.name.startsWith('fill'));
const glowTex = createGlowTexture();
const BELOW = { gold: new THREE.Color(0.80, 0.45, 0.11), coil: new THREE.Color(0.52, 0.27, 0.15), rail: new THREE.Color(0.26, 0.17, 0.11) };
const GLOW_COOL = new THREE.Color(1.0, 0.40, 0.04), GLOW_HOT = new THREE.Color(1.0, 0.52, 0.10);
// the marble as a light on its surroundings (kit.js, createMarbleDecals): colour x (base + gain * glow)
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
  // no shadow-map caster: its decals (below) carry its shadow, contact occlusion and glow
  mesh.castShadow = false; mesh.receiveShadow = false; mesh.visible = false; mesh.renderOrder = 3;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(1.0, 0.55, 0.15), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  halo.renderOrder = 5; noAO.add(halo);
  return { mesh, mat, halo, st: null };
});
// what a marble does to its surroundings: two instanced quads each, over the static picture (kit.js)
const DECALS = createMarbleDecals({ max: POOL, keyDir: RIG.keyDir, look: kit.look, gleam: kit.gleam });
scene.add(DECALS.shade, DECALS.pool); noAO.add(DECALS.shade); noAO.add(DECALS.pool);
const FX_WARM = new THREE.Color(1.0, 0.72, 0.34);
const fxLight = new THREE.PointLight(FX_WARM.clone(), 0, 1.6, 2);                    // muzzle / splitter flash
const shuttleLight = new THREE.PointLight(0x33ff80, 0, 1.6, 2);                      // Shuttle 2x tunnel glow (dedicated: never stolen by cannon flashes)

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
  // (the vectors stay the uniforms' own: every view that shows this type writes the same two)
  const first = names.map((n) => mats[n] && mats[n].userData.kit).find(Boolean);
  const glow = first.uKitGlow.value.set(centre.x - keyXZ.x * D.glowOffset, centre.z - keyXZ.y * D.glowOffset, 1 / (2 * D.glowSigma ** 2), 0);
  const occ = first.uKitOcc.value.set(centre.x + keyXZ.x * D.occOffset, centre.z + keyXZ.y * D.occOffset, 1 / (2 * D.occSigma ** 2), 0);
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
    const coil = L.mats.CoreCoilWind, led = L.mats.LEDAmber;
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
    const A = L.meta.anchors, cup = b2t(A.cup[0], A.cup[1], A.cupFloorZ);   // tile space: the receiver is part of the static batches
    const jewel = L.mats.CapacitorLED, slot = L.mats.BarrelGlow, jewel0 = jewel.emissiveIntensity, slot0 = slot.emissiveIntensity;
    const dish = dishDecals(L.mats, DISH_MATERIALS.rail_cannon, cup);
    const barrel = inst.part.Barrel, glowPart = inst.part.BarrelGlow;
    const muzzle = b2t(...A.muzzle), dir = b2t(...A.muzzleDir).normalize();
    const jewelHalo = sprite([1.0, 0.80, 0.42]); jewelHalo.position.copy(b2t(...A.jewel)); jewelHalo.position.y += 0.012;
    const flash = sprite([3.2, 2.4, 1.2], 6);                         // radiance above white: a light source for the bloom flash.position.copy(muzzle).addScaledVector(dir, 0.03);
    const mkBolt = (color, opacity, blending = THREE.AdditiveBlending) => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: streakTex, color: new THREE.Color(...color), blending, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide, userData: { opacity } }));
    // amber sheath + hot (HDR) core. The sheath is laid OVER the picture, not added to it: light added to the
    // pale floor between two boards is white on cream and cannot be seen, an amber tracer can
    const bolts = [mkBolt([1.0, 0.50, 0.10], 0.9, THREE.NormalBlending), mkBolt([3.4, 2.9, 1.9], 1.0)];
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
    const coil = L.mats.CoreCoilWind;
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
    const A = L.meta.anchors, cup = b2t(A.cup[0], A.cup[1], A.cupFloorZ);   // tile space: the receiver is part of the static batches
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
  // Momentum Bend: four coil bands, each with its own LED material, that flare one after the other as the
  // marble sweeps past; a boost trail that follows the curve behind the marble; a streak out of the exit
  momentum_bend(inst, L) {
    const A = L.meta.anchors;
    const coils = A.coils.map((c, j) => {
      const led = L.mats[`CoilGlow${j + 1}`], base = led.emissiveIntensity;
      const halo = sprite([1.0, 0.60, 0.20]);
      halo.position.copy(b2t(...c.at)); halo.position.y += 0.012; inst.root.add(halo);
      return { led, base, halo };
    });
    // the trail: two ribbons (warm halo + hot HDR core) laid along the track behind the marble, turned to the camera
    const N = 14;
    const mkRibbon = (color, opacity, width) => {
      const geo = new THREE.BufferGeometry(), pos = new Float32Array((N + 1) * 6), uv = new Float32Array((N + 1) * 4), idx = [];
      for (let i = 0; i <= N; i++) { uv.set([1 - i / N, 0, 1 - i / N, 1], i * 4); if (i < N) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: streakTex, color: new THREE.Color(...color), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide, userData: { opacity, width } }));
      m.frustumCulled = false; m.visible = false; m.castShadow = m.receiveShadow = false; m.userData.noAO = true;
      return m;
    };
    const ribbons = [mkRibbon([1.9, 0.92, 0.22], 1.0, 0.150), mkRibbon([7.0, 4.8, 1.8], 1.0, 0.044)];
    // the streak: a warm halo, a hot core and two thinner lines beside it. [width, offset across, length, lag]
    const mkBolt = (color, opacity, shape) => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: streakTex, color: new THREE.Color(...color), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide, userData: { opacity, shape } }));
    const bolts = [mkBolt([1.8, 0.90, 0.22], 1.0, [0.210, 0, 1, 0]), mkBolt([7.0, 5.0, 2.0], 1.0, [0.052, 0, 1, 0]),
      mkBolt([4.4, 2.9, 1.0], 0.95, [0.024, 0.040, 0.74, 0.05]), mkBolt([4.4, 2.9, 1.0], 0.95, [0.024, -0.036, 0.62, 0.09])];
    [...ribbons, ...bolts].forEach((b, i) => { b.renderOrder = 6 + (i & 1); b.visible = false; b.castShadow = b.receiveShadow = false; b.userData.noAO = true; });
    const flash = sprite([3.0, 2.1, 0.9], 6);                          // let go: a glint on the rails at the exit
    inst.root.add(...ribbons, ...bolts, flash);
    const st = { pulse: [0, 0, 0, 0], rush: 0, trail: 0, streak: 0 };
    const inv = new THREE.Matrix4(), inv3 = new THREE.Matrix3(), V = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), side = new THREE.Vector3();
    const pts = Array.from({ length: N + 1 }, () => new THREE.Vector3()), q = { x: 0, y: 0, tx: 0, ty: 0, s: 0, q: new THREE.Quaternion() };
    const head = new THREE.Vector3(), basis = new THREE.Matrix4();
    return {
      st,
      // pulse: level per band; lead: the marble that drags the trail (or null); since: seconds since a marble
      // passed out of the tile (negative: none yet); exit: the track at the port; from: where the trail may start
      update({ pulse, lead, since, exit, from, bank }) {
        coils.forEach((c, j) => {
          const p = pulse[j];
          c.led.emissiveIntensity = c.base * (0.50 + 3.6 * p);          // idles as a dull amber slit, flares far over the bloom threshold
          c.halo.material.opacity = 0.26 * p; c.halo.scale.setScalar(0.20 + 0.16 * p);
          st.pulse[j] = p;
        });
        inv.copy(inst.root.matrix).invert();                             // the marbles' space (the view's spin group) -> this tile
        inv3.setFromMatrix4(inst.root.matrixWorld).invert();
        V.copy(viewDirNow).applyMatrix3(inv3).normalize();
        const level = lead ? smooth((lead.rush - BEND.trail[0]) / (BEND.trail[1] - BEND.trail[0])) * clamp01(lead.scale) : 0;
        st.rush = lead ? lead.rush : 0; st.trail = level;
        if (level > 0.004) {
          const len = Math.min(0.18 + 0.44 * level, lead.s + 0.035 - from), z = rideZ(SPEC.marbleR * lead.grow);   // the tail stays on this tile
          for (let i = 0; i <= N; i++) { trackAt(lead.track, 's', lead.s + 0.035 - len * i / N, q); pts[i].set(q.x, z, -q.y); bank(q, z, pts[i]); pts[i].applyMatrix4(inv); }
          ribbons.forEach((rb) => {
            const pos = rb.geometry.attributes.position, hw = 0.5 * rb.material.userData.width * (0.75 + 0.25 * level);
            for (let i = 0; i <= N; i++) {
              X.subVectors(pts[Math.max(i - 1, 0)], pts[Math.min(i + 1, N)]);
              side.crossVectors(X, V).normalize().multiplyScalar(hw);
              pos.setXYZ(2 * i, pts[i].x - side.x, pts[i].y - side.y, pts[i].z - side.z);
              pos.setXYZ(2 * i + 1, pts[i].x + side.x, pts[i].y + side.y, pts[i].z + side.z);
            }
            pos.needsUpdate = true; rb.visible = true; rb.material.opacity = rb.material.userData.opacity * level;
          });
        } else ribbons.forEach((rb) => { rb.visible = false; });
        // the streak: it leaves with the marble and outruns the fade-out run, over the board
        const u = since / BEND.streak, on = since >= 0 && u < 1;
        st.streak = on ? 1 - u : 0;
        X.set(exit.tx, 0, -exit.ty).transformDirection(inv);
        head.set(exit.x, rideZ(SPEC.marbleR), -exit.y).applyMatrix4(inv);
        flash.position.copy(head);
        flash.material.opacity = since >= 0 ? 0.85 * Math.exp(-since / 0.11) : 0; flash.scale.setScalar(0.20 + 0.30 * clamp01(u));
        if (on) {
          Z.copy(V).addScaledVector(X, -V.dot(X)).normalize(); Y.crossVectors(Z, X);
          basis.makeBasis(X, Y, Z);
          bolts.forEach((b) => {
            const [w, off, part, lag] = b.material.userData.shape, v = clamp01((u - lag) / (1 - lag));
            const reach = 0.10 + 0.95 * part * easeOutCubic(v), len = Math.min((0.34 + 0.50 * v) * part, reach + 0.16);
            b.visible = u >= lag;
            b.position.copy(head).addScaledVector(X, reach - 0.5 * len).addScaledVector(Y, off); b.quaternion.setFromRotationMatrix(basis);
            b.scale.set(len, w * (1 - 0.35 * v), 1);
            b.material.opacity = b.material.userData.opacity * (1 - smooth((v - 0.30) / 0.70));
          });
        } else bolts.forEach((b) => { b.visible = false; });
      },
    };
  },
  // Resonator: every tell-tale and every copper winding has its own material. The two arches, the two couplers
  // and the core ring are lit from plain levels; a small glow runs in along each coupler with the pulse
  resonator(inst, L) {
    const A = L.meta.anchors, heat = new THREE.Color(1.0, 0.34, 0.07), cap = (n) => n[0].toUpperCase() + n.slice(1);
    const lamp = (glow, wind, at, size) => {
      const led = L.mats[glow], cu = wind ? L.mats[wind] : null, halo = sprite([1.0, 0.62, 0.22]);
      if (cu) { cu.emissive = heat.clone(); cu.emissiveIntensity = 0; }
      halo.position.copy(at); inst.root.add(halo);
      return { led, base: led.emissiveIntensity, cu, halo, size };
    };
    const arches = A.wings.map((w) => lamp(`Arch${cap(w.name)}Glow`, `Arch${cap(w.name)}Wind`, b2t(w.arch[0], w.arch[1], w.arch[2] + 0.85 * A.archOuterR), 0.44));
    const couplers = A.wings.map((w) => {
      const c = lamp(`Coupler${cap(w.name)}Glow`, `Coupler${cap(w.name)}Wind`, b2t(w.couplerLed[0], w.couplerLed[1], w.couplerLed[2] + 0.012), 0.26);
      c.from = b2t(...w.coupler[0]); c.to = b2t(...w.coupler[1]); c.from.y += 0.034; c.to.y += 0.034;
      c.spark = sprite([2.6, 1.7, 0.7], 6); inst.root.add(c.spark);
      return c;
    });
    const ring = lamp('CoreRingGlow', 'CoreCoilWind', b2t(A.core.ring[0], A.core.ring[1], A.core.ring[2] + 0.02), 0.80);
    const dish = dishDecals(L.mats, DISH_MATERIALS.resonator, b2t(...A.core.marbleRest));
    const set = (o, p, gain, heatGain, glow) => {
      o.led.emissiveIntensity = o.base * (0.55 + gain * p);          // idles as dull amber, flares far over the bloom threshold
      if (o.cu) o.cu.emissiveIntensity = heatGain * p;               // the copper under it warms for a moment
      o.halo.material.opacity = glow * p; o.halo.scale.setScalar(o.size * (0.75 + 0.25 * p));
    };
    const st = { arch: [0, 0], coupler: [0, 0], run: -1, ring: 0, charge: 0, seat: 0 };
    return {
      st,
      update(lv) {
        arches.forEach((a, i) => { set(a, lv.arch[i], 3.4, 0.30, 0.20); st.arch[i] = lv.arch[i]; });
        couplers.forEach((c, i) => {
          set(c, lv.coupler[i], 3.2, 0.30, 0.20); st.coupler[i] = lv.coupler[i];
          const on = lv.run >= 0;
          c.spark.material.opacity = on ? 0.85 * Math.sin(Math.PI * lv.run) : 0;
          if (on) { c.spark.position.lerpVectors(c.from, c.to, lv.run); c.spark.scale.setScalar(0.13 + 0.05 * Math.sin(Math.PI * lv.run)); }
        });
        set(ring, lv.ring, 2.6, 0.10, 0.10);
        dish.glow.w = (dish.D.glow + 1.4 * lv.charge) * lv.seat;       // the caustic pooled on the dish, and the contact shade,
        dish.occ.w = dish.D.occ * lv.seat;                             // go the moment the orb leaves its seat
        Object.assign(st, { run: lv.run, ring: lv.ring, charge: lv.charge, seat: lv.seat });
      },
    };
  },
  // Shuttle 2x: the carriage and its strips are two parts with one origin, slid together along the rods. The
  // strips have a material of their own, and so has the ring in each track
  shuttle_2x(inst, L) {
    const A = L.meta.anchors, parts = [inst.part.ShuttleHead, inst.part.ShuttleLED].filter(Boolean), home = parts.map((o) => o.position.clone());
    const travel = b2t(...A.travel), glow = L.mats.ShuttleGlow, g0 = glow.emissiveIntensity, tint = new THREE.Color(0.20, 1.0, 0.50);
    const pads = A.lanes.map((l) => {
      const mat = L.mats[l.padGlow], halo = sprite([0.18, 1.0, 0.48]);
      halo.position.copy(b2t(l.pad[0], l.pad[1], l.pad[2] + 0.010)); inst.root.add(halo);
      return { mat, base: mat.emissiveIntensity, halo };
    });
    const mouths = [-1, 1].map((sx) => { const h = sprite([0.18, 1.0, 0.48]); h.position.copy(b2t(sx * (A.head.hx + 0.01), 0, A.head.z0 + 0.045)); parts[0].add(h); return h; });
    const rest = b2t(0, 0, A.head.z0 + 0.03), lamp = rest.clone();
    const st = { f: 0, u: 1, lane: 0, k: 0, moving: false, flare: 0, glow: 0, pads: [1, 0] };
    return {
      st, tint, lamp,
      update({ f, u, k, lane, moving, flare }) {
        parts.forEach((o, i) => o.position.copy(home[i]).addScaledVector(travel, f));
        lamp.copy(rest).addScaledVector(travel, f);
        const drive = moving ? Math.sin(Math.PI * u) : 0;                 // a low glow while it travels
        const level = 0.55 + 3.5 * flare + 0.75 * drive;                 // idles as dull emerald, flares far over the bloom threshold
        glow.emissiveIntensity = g0 * level;
        for (const h of mouths) { h.material.opacity = 0.05 + 0.34 * flare + 0.08 * drive; h.scale.setScalar(0.34 + 0.10 * flare); }
        // the ring under the carriage is the bright one; they cross over as it slides
        const lv = [1 - smooth(f / 0.35), smooth((f - 0.65) / 0.35)];
        pads.forEach((p, i) => {
          p.mat.emissiveIntensity = p.base * (0.90 + 2.3 * lv[i]);
          p.halo.material.opacity = 0.10 + 0.20 * lv[i]; p.halo.scale.setScalar(0.20 + 0.04 * lv[i]);
        });
        Object.assign(st, { f, u, k, lane, moving, flare, glow: g0 * level, pads: lv });
      },
    };
  },
  // Alternator Gate: the turntable (cam and all) and the three gears that mesh with it, all posed from one
  // angle in their tooth ratios; the two tell-tales in the bed
  alternator_gate(inst, L) {
    const A = L.meta.anchors;
    const train = A.gears.map((g) => ({ obj: inst.part[g.name], ratio: g.ratio, name: g.name })).filter((g) => g.obj);
    const OFF = new THREE.Color(0.030, 0.029, 0.031);                  // unlit: dark matte charcoal
    const leds = [['LEDTurnGlow', A.leds.turn], ['LEDStraightGlow', A.leds.straight]].map(([name, at]) => {
      const mat = L.mats[name], halo = sprite([1.0, 0.60, 0.20]);
      halo.position.copy(b2t(...at)); halo.position.y += 0.008; inst.root.add(halo);
      return { mat, base: mat.emissiveIntensity, lit: mat.color.clone(), halo };
    });
    const st = { f: 0, angleDeg: 0, state: 'turn', k: 0, leds: [1, 0], gears: {} };
    return {
      st,
      // f: 0 = Turn .. 1 = Straight; u: progress of the switch under way (1 = at rest); turns: half turns made
      // so far. The cam only ever turns CLOCKWISE (seen from above: -Y in three.js), half a turn per marble:
      // the two states are the same as if it swung back, the gears run on instead of reversing
      update({ f, k, u, moving, turns = f }) {
        const a = -turns * A.switchAngle;
        for (const g of train) { g.obj.rotation.y = g.ratio * a; st.gears[g.name] = +THREE.MathUtils.radToDeg(g.ratio * a).toFixed(3); }
        // the tell-tale of the way the NEXT marble will go: they swap as the cam starts to turn
        const lv = [1 - smooth(f / 0.3), smooth((f - 0.7) / 0.3)];
        leds.forEach((l, i) => {
          l.mat.color.copy(OFF).lerp(l.lit, lv[i]);
          l.mat.emissiveIntensity = l.base * 2.7 * lv[i];                  // lit: far over the bloom threshold
          l.halo.material.opacity = 0.34 * lv[i]; l.halo.scale.setScalar(0.19);
        });
        Object.assign(st, { f, angleDeg: +THREE.MathUtils.radToDeg(a).toFixed(3), state: moving ? 'switching' : f > 0.5 ? 'straight' : 'turn', k, leds: lv.map((x) => +x.toFixed(3)) });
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
// A placement's controller. The first placement of a type in a view animates the type's own materials (every
// view that shows the type shares them, and only one view is on screen). Any further one gets its own copy
// of each material its controller asks for, so two Rail Cannons on one board charge and fire on their own.
function controllerFor(inst, again) {
  const L = lib[inst.type], make = CONTROLLERS[inst.type];
  if (!make) return null;
  if (!again) {
    // (another view's controller may have left these mid-flash: a controller reads its base levels here)
    for (const [name, m] of Object.entries(L.mats)) {
      const r = L.rest[name];
      m.color.copy(r.color);
      if (r.emissive) { m.emissive.copy(r.emissive); m.emissiveIntensity = r.emissiveIntensity; }
    }
    const mats = new Proxy(L.mats, { get(target, name) { if (typeof name === 'string' && target[name]) L.animated.add(name); return target[name]; } });
    return make(inst, { ...L, mats });
  }
  const own = {};
  const mats = new Proxy(L.mats, { get(target, name) {
    if (typeof name !== 'string' || !target[name]) return target[name];
    if (!own[name]) {
      own[name] = L.make[name](L.liveOnly.has(name) ? { live: true } : undefined);
      inst.root.traverse((o) => { if (o.isMesh && o.material === target[name]) o.material = own[name]; });
    }
    return own[name];
  } });
  return make(inst, { ...L, mats });
}

// One circuit: tiles in travel order and everything the timeline needs to run marbles through them.
// fed: its first port is where a track of a multi-cell piece ends (the piece hands its marble over).
function buildCircuit(spec, place) {
  const fed = !!spec.from;
  const placed = (spec.tiles || []).map(place);                   // the circuit, in travel order
  const decor = (spec.decor || []).map(place);                    // tiles beside it (blank trays)
  const pieces = (spec.pieces || []).map(place);                  // multi-cell pieces: their own tracks, their own marbles
  const pipes = (spec.pipes || []).map(place);                    // plain pipes into / out of a piece's tracks
  const gatePl = placed.find((pl) => lib[pl.type].meta.kind === 'gate');
  const straight = gatePl ? buildTrack(placed, true, fed) : null; // (built first: `placed` keeps the main track's numbers)
  const track = buildTrack(placed, false, fed);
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

  // momentum bends on the way: the marble leaves each of them `gain` times faster than it came in
  const bends = [];
  placed.forEach((pl) => {
    if (pl.type !== 'momentum_bend') return;
    const A = lib[pl.type].meta.anchors, len = pl.s1 - pl.s0, at = (s) => pl.s0 + (pl.reverse ? len - s : s);
    const coils = A.coils.map((c, j) => ({ s: at(c.s), j })).sort((a, b) => a.s - b.s);
    bends.push({ pl, gain: A.gain, bank: A.bank, reverse: !!pl.reverse, s0: Math.min(at(A.bendStart), at(A.bendEnd)), s1: Math.max(at(A.bendStart), at(A.bendEnd)), coils });
  });
  const rush = (s) => bends.reduce((acc, b) => Math.max(acc, smooth((s - b.s0) / (b.s1 - b.s0))), 0);
  const speed = (s) => bends.reduce((v, b) => v * lerp(1, b.gain, smooth((s - b.s0) / (b.s1 - b.s0))), lerp(T.v0, T.v1, boost(s)));

  // travel time along a track: v0 until the first arch, v1 once boosted, faster still out of a momentum bend
  const sCruise = track.source ? placed[0].s1 : 0;
  const clock = (trk) => {
    let tau = 0;
    trk.pts.forEach((p, i) => {
      if (i && p.s > sCruise) { const a = trk.pts[i - 1]; tau += (p.s - Math.max(a.s, sCruise)) / speed(0.5 * (a.s + p.s)); }
      p.tau = tau;
    });
    return tau;
  };
  let tau = clock(track);
  // an alternator gate: two lanes, the same up to the gate. Marble k takes lane k mod 2 (0 = turned out of the
  // side port, 1 = straight on). enter / clear: when (seconds after it starts) a marble comes into and is out of
  // the circle the cam swings through
  let gate = null;
  if (gatePl) {
    const A = lib[gatePl.type].meta.anchors;
    const lanes = [{ track, tauEnd: tau, swing: A.swing.turn }, { track: straight, tauEnd: clock(straight), swing: A.swing.straight }];
    lanes.forEach((ln) => { ln.enter = tauAtS(ln.track, gatePl.s0 + ln.swing[0]); ln.clear = tauAtS(ln.track, gatePl.s0 + ln.swing[1]); });
    gate = { pl: gatePl, A, lanes };
    tau = Math.max(lanes[0].tauEnd, lanes[1].tauEnd);
  }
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
  const c = { id: spec.id || '', spec, t0: spec.t0 || 0, fed, pre: null, placed, decor, pieces, pipes, track, arches, boost, bends, rush, speed, gate, sCruise, split, reson: null, shuttle: null, tauEnd: tau,
    source: track.source ? placed[0] : null, sink: track.sink ? placed[placed.length - 1] : null };
  c.life = (track.source ? T.period - T.respawn + T.fire + T.launchDur : 0) + c.tauEnd + (track.sink ? SINKS[c.sink.type].fire : 0) + (split ? split.dur : 0);
  return c;
}
// The tracks of a circuit's multi-cell piece. handoffs: [{ at, circuit }], where the circuits it feeds begin.
// What a marble is like when it is handed over: [size, glow, light, hot] (see marbleState)
const PRE_CORE = (grow) => ({ size: grow, glow: 0.30, light: 0.034, hot: 0.5 }), PRE_SHUTTLE = (grow) => ({ size: grow, glow: 0.48, light: 0.050, hot: 0.9 });
function buildPieces(c, handoffs) {
  // a resonator: two wing tracks (port to port, under an arch each) and the core's exit track. Both wing orbs
  // start together, so both are under their arches at `tArch`; everything else is counted from there
  const rpl = c.pieces.find((pl) => pl.type === 'resonator');
  if (rpl) {
    const A = lib[rpl.type].meta.anchors, grown = SPEC.marbleR * A.core.grow;
    const wings = A.wings.map((w) => { const trk = pieceTrack(rpl, w.path, { pipes: c.pipes, handoffs }); return { ...w, track: trk, sArch: trk.sOn + w.archS, tau0: trk.tau0, tauEnd: trk.tauEnd }; });
    const core = { pl: rpl, A: A.core, track: pieceTrack(rpl, A.core.path, { head: false, r: grown, pipes: c.pipes, handoffs }), ride: rideZ(grown), r: grown };
    const tArch = (wings[0].sArch - wings[0].track.sIn) / T.v0, out = tArch + RESON.fire + T.launchDur + (core.track.length - SPEC.portPlane) / T.v0;
    c.reson = { pl: rpl, A, wings, core, tArch, life: Math.max(out, ...wings.map((w) => w.tauEnd)) };
    const pre = PRE_CORE(A.core.grow);
    for (const h of handoffs) {
      if (h.lane === core.track) { h.circuit.t0 = c.t0 + out; h.circuit.pre = () => pre; }
      else if (h.lane) h.circuit.t0 = c.t0 + h.lane.tauEnd;
    }
  }
  // a shuttle: one track per lane, port to port. A pair of marbles runs both; the carriage doubles the one under it
  const spl = c.pieces.find((pl) => pl.type === 'shuttle_2x');
  if (spl) {
    const A = lib[spl.type].meta.anchors, lag = c.spec.lag ?? SHUT.lag;
    const lanes = A.lanes.map((l) => { const trk = pieceTrack(spl, l.path, { pipes: c.pipes, handoffs }); return { ...l, track: trk, sDock: trk.sOn + l.dockS, tau0: trk.tau0, tauEnd: trk.tauEnd }; });
    c.shuttle = { pl: spl, A, lanes, lag, life: lag + Math.max(...lanes.map((l) => l.tauEnd)) };
    const pre = PRE_SHUTTLE(A.grow);
    for (const h of handoffs) {
      const i = lanes.findIndex((l) => l.track === h.lane);
      if (i < 0) continue;
      // (marble k of the fed circuit is marble k here: the carriage is over lane k mod 2, and that one comes out grown)
      h.circuit.t0 = c.t0 + h.lane.tauEnd; h.circuit.pre = (k) => ((((k % 2) + 2) % 2) === i ? pre : null);
    }
  }
  for (const h of handoffs) if (!h.lane) console.error(`circuit ${h.circuit.id}: no track of ${c.id} ends where it begins`);
  for (const pp of c.pipes) if (!pp.used) console.error(`circuit ${c.id}: the ${pp.type} at ${pp.c},${pp.r} meets no track`);
}
// Tiles that stand more than once in a view: every static mesh they share (the same geometry with the same
// material: placements are clones) becomes ONE InstancedMesh. What a controller animates has a material of
// its own per placement and what moves is a node of its own, so both are left as they are.
function instanceStatics(view) {
  const groups = new Map();
  view.spin.updateMatrixWorld(true);
  for (const pl of view.all) pl.inst.root.traverse((o) => {
    if (!o.isMesh || o.userData.live) return;
    const key = o.geometry.uuid + '|' + o.material.uuid;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  const inv = new THREE.Matrix4().copy(view.spin.matrixWorld).invert(), m = new THREE.Matrix4();
  let batches = 0, merged = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const o = list[0], im = new THREE.InstancedMesh(o.geometry, o.material, list.length);
    list.forEach((src, i) => im.setMatrixAt(i, m.multiplyMatrices(inv, src.matrixWorld)));
    im.instanceMatrix.needsUpdate = true; im.computeBoundingBox(); im.computeBoundingSphere();
    Object.assign(im, { name: o.name, castShadow: o.castShadow, receiveShadow: o.receiveShadow, renderOrder: o.renderOrder, visible: o.visible });
    im.userData = { ...o.userData };
    view.spin.add(im);
    list.forEach((src) => src.removeFromParent());
    batches++; merged += list.length;
  }
  return { batches, merged };
}

const views = {};
function buildView(name) {
  const L = LAYOUTS[name];
  T.period = L.period || T.period0;
  const group = new THREE.Group(), spin = new THREE.Group();     // spin: what R rotates (tiles, marbles, effects)
  const slab = boards[L.board].clone(true);
  group.add(slab, spin);
  const bounds = new THREE.Box3().setFromObject(slab);
  // Parts a controller moves (plunger, barrel, jaws, gears, carriage): `live`, the nodes that are kept out
  // of the static bake; `solid`, their shadow-casting meshes, drawn into the movers' own map (MOVERS)
  const all = [], live = [], solid = [], seen = new Set();
  const placeAt = (origin) => ([type, c, r, q]) => {
    const cx = origin[0] + c - (L.cells[0] - 1) / 2, cy = origin[1] + r - (L.cells[1] - 1) / 2;
    const inst = instantiate(type);
    inst.root.position.copy(b2t(cx, cy, 0));
    inst.root.rotation.y = q * Math.PI / 2;
    spin.add(inst.root);
    inst.root.updateMatrixWorld(true);
    for (const n of lib[type].meta.movers) {
      if (!inst.part[n]) continue;
      live.push(inst.part[n]);
      inst.part[n].traverse((o) => { if (o.isMesh && o.castShadow) { o.layers.enable(MOVER_LAYER); solid.push(o); } });
    }
    const pl = { type, c, r, q, cx, cy, inst, ctl: controllerFor(inst, seen.has(type)) };
    seen.add(type); all.push(pl);
    return pl;
  };
  const circuits = (L.circuits || [L]).map((spec) => buildCircuit(spec, placeAt((L.origins || {})[spec.at] || [0, 0])));
  for (const c of circuits) {
    if (!c.pieces.length) continue;
    const handoffs = circuits.filter((f) => f.fed && f.spec.from === c.id).map((f) => ({ at: f.track.pts[0], circuit: f, lane: null }));
    buildPieces(c, handoffs);
  }
  const first = (k) => (circuits.find((c) => c[k]) || {})[k] || null;
  // (a view of one circuit reads like that circuit: track, source, sink, gate ... are its own)
  const view = { ...circuits[0], name, L, group, spin, bounds, circuits, all, live, solid, spinTo: 0, spinFrom: 0, spinT: 1,
    placed: circuits.flatMap((c) => c.placed), decor: circuits.flatMap((c) => [...c.decor, ...c.pipes]), pieces: circuits.flatMap((c) => c.pieces),
    reson: first('reson'), shuttle: first('shuttle'), gate: first('gate'), split: first('split'),
    tris: all.reduce((n, pl) => n + lib[pl.type].tris, 0) };
  view.batched = (INSTANCING ?? !!L.instanced) ? instanceStatics(view) : { batches: 0, merged: 0 };
  // ?stress=N: riders per circuit and period, enough of them that N marbles are out at any one time
  {
    const riding = view.circuits.filter((c) => c.track.pts.length && !c.reson && !c.shuttle), share = riding.reduce((a, c) => a + c.tauEnd / T.period, 0);
    view.stress = STRESS && share > 0 ? Math.min(12, Math.ceil(STRESS / share) + 1) : 0;
  }
  if (ROT0 && L.solo) { view.spinTo = -ROT0 * Math.PI / 2; spin.rotation.y = view.spinTo; }
  view.sprites = [];
  group.traverse((o) => { if (o.isSprite) view.sprites.push(o); if (o.isSprite || o.userData.noAO) noAO.add(o); });
  return view;
}

// ---- one marble at time t (pure) ------------------------------------------------------------------
const _p = { x: 0, y: 0, tx: 0, ty: 0, s: 0, q: new THREE.Quaternion() };
function marbleState(view, k, t, st) {
  const { source, sink } = view, R0 = SPEC.marbleR;
  const lane = view.gate ? ((k % 2) + 2) % 2 : 0, { track, tauEnd } = view.gate ? view.gate.lanes[lane] : view;
  let F = k * T.period, pos = st.pos, tSince;
  Object.assign(st, { k, scale: 1, grow: 1, glow: 0.12, seat: 0, cup: 0, below: 2, light: 0.012, s: 0, hot: 0, rush: 0, lane, track, phase: 'track' });
  const pre = view.pre ? view.pre(k) : null;                  // what a piece handed over: a marble that is already grown and lit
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
  const grown = (s) => (pre ? pre.size : 1) * (1 + (SPEC.marbleBoost - 1) * view.boost(s));
  if (tSince < tauEnd) {                                     // riding the rails
    trackAt(track, 'tau', tSince, _p);
    const b = view.boost(_p.s), ru = view.rush(_p.s);
    st.grow = grown(_p.s);
    pos.set(_p.x, rideZ(R0 * st.grow), -_p.y); st.q.copy(_p.q); st.s = _p.s; st.hot = Math.max(b, ru); st.rush = ru;
    st.bank = bendBank(view, _p, pos.y, pos);
    if (view.split && _p.s >= view.split.pl.s0) pos.y = splitRideZ(view.split, _p, R0 * st.grow);
    if (view.gate && _p.s >= view.gate.pl.s0) pos.y = gateRideZ(view.gate, _p, R0 * st.grow);
    // boosted orbs are bigger, brighter and a shade more golden; out of a momentum bend they are the same size, and brighter still
    st.glow = lerp(lerp(source ? lerp(0.28, 0.13, smooth(tSince / 0.6)) : 0.13, 0.46, b), 0.70, ru);
    st.light = lerp(lerp(0.016, 0.048, b), 0.066, ru);
    if (pre) { st.glow = Math.max(st.glow, pre.glow); st.light = Math.max(st.light, pre.light); st.hot = Math.max(st.hot, pre.hot); }
    if (!source && !view.fed) st.scale = easeOutCubic(_p.s / LEAD);
    if (!sink) st.scale *= 1 - smooth((_p.s - track.sOff) / (LEAD * 0.9));
    return st.scale > 0.002;
  }
  if (view.split) {                                          // met the prow: gone in a blink, the two halves take over (splitState)
    const ph = tSince - tauEnd;
    if (ph >= SPLIT.swap) return false;
    const end = track.pts[track.pts.length - 1];
    st.grow = grown(end.s); st.hot = view.boost(end.s);
    pos.set(end.x, SPEC.slateTopZ + R0 * st.grow, -end.y); st.q.copy(end.q); st.s = end.s;
    st.scale = 1 - smooth(ph / SPLIT.swap); st.glow = 0.50; st.light = 0.03; st.phase = 'split';
    return st.scale > 0.002;
  }
  if (!sink) return false;
  const ph = tSince - tauEnd;                                // off the rail noses, into the cup, into the capacitor (or the shield)
  const K = SINKS[sink.type];
  if (ph >= K.fire) return false;
  const end = track.pts[track.pts.length - 1], A = lib[sink.type].meta.anchors;
  st.grow = grown(end.s); st.hot = Math.max(view.boost(end.s), pre ? pre.hot : 0);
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

// ?stress: one more marble on a circuit's rails, `t` being its own (shifted) clock. It fades in where the
// rails begin and out where they end; the tiles react to it as to any other.
function riderState(c, k, t, st) {
  const rider = c.rider ||= Object.assign(Object.create(c), { source: null, sink: null, pre: null, fed: false, split: null });
  if (!marbleState(rider, k, t, st)) return false;
  const since = t - k * T.period;
  st.scale *= smooth(since / 0.22) * smooth((c.tauEnd - since) / 0.22); st.rider = true;
  return st.scale > 0.002;
}

// Inside a splitter the two inner rails spread apart (each follows its bend): the marble sinks between
// them and rolls on the slate. Its centre height for the half gap at this point of the track.
// Momentum Bend: the track is banked through the bend and dead flat at both ends. The very rotation of the
// cross-section that blender/momentum_bend.py sweeps its trough and rails with: about the inner lip of the
// trough (pivot: [u = away from the bend centre, z]), by deg * smooth(phi / ramp) * smooth((1 - phi) / ramp)
function bankAt(b, s) {
  const phi = (s - b.s0) / (b.s1 - b.s0);
  return phi <= 0 || phi >= 1 ? 0 : THREE.MathUtils.degToRad(b.bank.deg) * smooth(phi / b.bank.ramp) * smooth((1 - phi) / b.bank.ramp);
}
// p: a trackAt() sample; z: the height on a flat track; pos: the three.js point to tip with the track
function bendBank(view, p, z, pos) {
  for (const b of view.bends) {
    const th = bankAt(b, p.s);
    if (!th) continue;
    const [up, zp] = b.bank.pivot, du = -up, dz = z - zp, u = up + du * Math.cos(th) - dz * Math.sin(th), side = b.reverse ? -u : u;
    pos.set(p.x - p.ty * side, zp + du * Math.sin(th) + dz * Math.cos(th), -(p.y + p.tx * side));
    return th;
  }
  return 0;
}
function splitRideZ(sp, p, r) {
  const { pl, A } = sp, [lx] = rot2(p.x - pl.cx, p.y - pl.cy, -pl.q), dx = lx - A.bendCentreX;
  const gap = dx <= 0 ? SPEC.railGauge / 2 : A.bendCentreY - Math.sqrt(Math.max(A.innerRailR ** 2 - dx * dx, 0));
  const onRails = gap < r + SPEC.railR ? SPEC.railZ + Math.sqrt((r + SPEC.railR) ** 2 - gap * gap) : 0;
  return Math.max(SPEC.slateTopZ + r, onRails);
}
// Inside an Alternator Gate the rails part company with the marble: the two far rails stop either side of
// the turntable, the two near ones turn away. It rests on whatever is highest under it: the bed (and the deck,
// which is flush with it), or a rail it still touches. Nothing is ever cut into.
function gateRideZ(g, p, r) {
  const { pl, A } = g, h = SPEC.portPlane, reach = r + A.railR;
  let [lx, ly] = rot2(p.x - pl.cx, p.y - pl.cy, -pl.q);
  lx = Math.min(h, Math.max(-h, lx)); ly = Math.min(h, Math.max(-h, ly));     // (outside a port: as on the port plane)
  let z = A.bedZ + r;
  for (const rail of A.rails) for (let i = 1; i < rail.length; i++) {
    const a = rail[i - 1], b = rail[i], dx = b[0] - a[0], dy = b[1] - a[1];
    const u = clamp01(((lx - a[0]) * dx + (ly - a[1]) * dy) / (dx * dx + dy * dy)), d = Math.hypot(lx - a[0] - dx * u, ly - a[1] - dy * u);
    if (d < reach) z = Math.max(z, A.railZ + Math.sqrt(reach * reach - d * d));
  }
  return z;
}
// The Alternator Gate at time t (pure). Every marble flips it, once it is out of the cam's way: f = 0 is the
// Turn state, 1 the Straight state; k is the marble that set it going, u the progress of that switch.
function gatePose(view, t) {
  const g = view.gate, P = T.period, a0 = view.source ? T.fire + T.launchDur : 0;
  const par = (k) => ((k % 2) + 2) % 2, done = (k) => k * P + a0 + g.lanes[par(k)].clear;
  let k = Math.floor((t - a0) / P) + 1;
  while (done(k) > t) k--;
  const u = clamp01((t - done(k)) / g.A.switchSeconds), e = u < 0.5 ? 4 * u ** 3 : 1 - Math.pow(-2 * u + 2, 3) / 2;
  return { f: par(k) ? 1 - e : e, k, u, moving: u < 1, turns: Math.max(0, k + e) };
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

// One orb of a Resonator at time t (pure). i = 0 / 1: the orb that runs through the left / right wing, under its
// arch; i = 2: the one their passing induces in the core. It grows in the dish (a little bigger: the sum of the
// two), is lifted over the coil and let down onto the exit rails, and leaves the same way the other two do.
function resonState(view, i, k, t, st) {
  const R = view.reson, tl = t - k * T.period;
  Object.assign(st, { k, scale: 1, grow: 1, glow: 0.13, seat: 0, cup: 0, below: 2, light: 0.016, s: 0, hot: 0, rush: 0, lane: i, phase: 'track' });
  if (i < 2) {
    const w = R.wings[i];
    if (tl < w.tau0 || tl >= w.tauEnd) return false;
    trackAt(w.track, 'tau', tl, _p);
    st.pos.set(_p.x, SPEC.marbleRideZ, -_p.y); st.q.copy(_p.q); st.s = _p.s; st.track = w.track;
    const under = Math.exp(-(((_p.s - w.sArch) / 0.11) ** 2));          // the pickup draws on it: it lights up for a moment
    st.glow = 0.13 + 0.17 * under; st.light = 0.016 + 0.014 * under;
    st.scale = easeOutCubic(_p.s / LEAD) * (1 - smooth((_p.s - w.track.sOff) / (LEAD * 0.9)));
    return st.scale > 0.002;
  }
  const c = R.core, A = c.A, born = R.tArch + RESON.born, fire = R.tArch + RESON.fire;
  if (tl < born) return false;
  st.grow = A.grow; st.hot = 0.5; st.track = c.track;
  const toWorld = (lx, lz) => { const [x, y] = rot2(lx, 0, c.pl.q); st.pos.set(x + c.pl.cx, lz, -(y + c.pl.cy)); };
  if (tl < fire) {                                             // seated: it grows out of nothing, then takes the charge
    const g = (tl - born) / RESON.grow, charge = smooth((tl - born) / (fire - born));
    toWorld(0, A.marbleRest[2] + 0.0012 * charge * Math.sin(t * 61.0));
    st.scale = easeOutBack(g); st.seat = smooth(g); st.below = 0;
    st.glow = 0.20 + 0.50 * (1 - smooth(g)) + 0.30 * charge; st.light = 0.008 + 0.020 * charge; st.phase = 'seated';
    st.q.identity();
    return true;
  }
  if (tl < fire + T.launchDur) {                               // out of the cup, over the coil, down onto the rails
    const u = (tl - fire) / T.launchDur, x = SPEC.portPlane * (0.9 * Math.pow(u, 1.25) + 0.1 * u);
    const up = lerp(A.marbleRest[2], A.hopZ, smooth(x / A.hopRise)), settle = smooth((x - A.hopDown[0]) / (A.hopDown[1] - A.hopDown[0]));
    toWorld(x, lerp(up, c.ride, settle) + 0.004 * Math.sin(Math.PI * clamp01((x - A.hopDown[1]) / 0.07)));
    trackAt(c.track, 's', x, _p); st.q.copy(_p.q);
    st.seat = 1 - smooth(x / 0.09); st.below = 2 * smooth((x - 0.03) / 0.22);
    st.glow = 0.50 - 0.20 * u; st.light = 0.036; st.s = x; st.phase = 'launch';
    return true;
  }
  const s = SPEC.portPlane + (tl - fire - T.launchDur) * T.v0;
  if (s >= c.track.length) return false;
  trackAt(c.track, 's', s, _p);
  st.pos.set(_p.x, c.ride, -_p.y); st.q.copy(_p.q); st.s = s; st.glow = 0.30; st.light = 0.034;
  st.scale = 1 - smooth((s - c.track.sOff) / (LEAD * 0.9));
  return st.scale > 0.002;
}
// Where a Shuttle's carriage is at time t (pure): f = 0 over track A .. 1 over track B. It is docked over lane
// k mod 2 while the k-th pair of marbles passes, then slides to the other one (u: how far along, 1 = docked there)
const _sp = { f: 0, u: 1, k: 0, lane: 0, moving: false, flare: 0 };
function shuttlePose(t) {
  const P = T.period, k = Math.floor(t / P), tl = t - k * P, lane = ((k % 2) + 2) % 2;
  const u = clamp01((tl - SHUT.slide[0]) / (SHUT.slide[1] - SHUT.slide[0])), e = u < 0.5 ? 4 * u ** 3 : 1 - Math.pow(-2 * u + 2, 3) / 2;
  _sp.f = lane ? 1 - e : e; _sp.u = u; _sp.k = k; _sp.lane = lane; _sp.moving = u > 0 && u < 1;
  return _sp;
}
// One marble of the k-th pair on a Shuttle (pure). i = 0: the one on the carriage's track, which leaves it
// `grow` times larger, brighter and a shade more golden; i = 1: the one on the other track, which rolls past
// its ring as it came.
function shuttleState(view, i, k, t, st) {
  const S2 = view.shuttle, A = S2.A, d = ((k % 2) + 2) % 2, lane = i ? 1 - d : d, L = S2.lanes[lane], tl = t - k * T.period - (i ? S2.lag : 0);
  Object.assign(st, { k, scale: 1, grow: 1, glow: 0.13, seat: 0, cup: 0, below: 2, light: 0.016, s: 0, hot: 0, rush: 0, lane, track: L.track, phase: 'track' });
  if (tl < L.tau0 || tl >= L.tauEnd) return false;
  trackAt(L.track, 'tau', tl, _p);
  const x = _p.s - L.sDock, g = i ? 0 : smooth((x - A.growSpan[0]) / (A.growSpan[1] - A.growSpan[0]));
  const under = i ? 0 : Math.exp(-((x / 0.13) ** 2));                   // taking the charge: it lights up under the carriage
  st.grow = 1 + (A.grow - 1) * g;
  st.pos.set(_p.x, rideZ(SPEC.marbleR * st.grow), -_p.y); st.q.copy(_p.q); st.s = _p.s; st.hot = 0.9 * g;
  st.glow = 0.13 + 0.35 * g + 0.20 * under; st.light = 0.016 + 0.034 * g;
  st.scale = easeOutCubic(_p.s / LEAD) * (1 - smooth((_p.s - L.track.sOff) / (LEAD * 0.9)));
  return st.scale > 0.002;
}
// + how hard the carriage's strips flare: with the orb that runs under it (smooth past handoff / slide start)
function shuttleLevels(view, t) {
  const S2 = view.shuttle, p = shuttlePose(t);
  const L = S2.lanes[p.lane], tl = t - p.k * T.period;
  const d = (tl - (L.sDock - L.track.sIn) / T.v0) * T.v0;
  const fadeOut = 1 - smooth((tl - SHUT.slide[0]) / 0.18);
  p.flare = (d < 0 ? Math.exp(-((d / SHUT.near) ** 2)) : Math.exp(-d / SHUT.cool)) * fadeOut;
  return p;
}

// What a Resonator shows at time t (pure, given the orbs alive): each arch flares with the orb under it; the pulse
// runs in along both couplers; the ring charges while the induced orb sits in it, flashes as it leaves, and cools.
const _lv = { arch: [0, 0], coupler: [0, 0], run: -1, ring: 0, charge: 0, seat: 0 };
function resonLevels(view, t) {
  const R = view.reson, P = T.period, tt = ((t % P) + P) % P, tau = tt - R.tArch, fire = RESON.fire, rip = RESON.ripple, tp = tau + RESON.lead;
  _lv.arch[0] = _lv.arch[1] = 0; _lv.seat = 0;
  for (const st of alive) {
    if (st.lane === 2) { if (st.phase !== 'track') _lv.seat = Math.max(_lv.seat, st.seat * clamp01(st.scale)); continue; }
    const d = st.s - R.wings[st.lane].sArch;
    _lv.arch[st.lane] = Math.max(_lv.arch[st.lane], (d < 0 ? Math.exp(-((d / RESON.near) ** 2)) : Math.exp(-d / RESON.cool)) * clamp01(st.scale));
  }
  // couplers: a quick rise as the pulse sets off, a glow that holds while the ring charges, gone soon after the launch
  const hold = tau < fire ? 1 : Math.exp(-(tau - fire) / 0.30);
  const cpl = tp < 0 ? 0 : smooth(tp / 0.07) * (0.50 + 0.50 * Math.exp(-Math.max(tp - rip, 0) / 0.22)) * hold;
  _lv.coupler[0] = _lv.coupler[1] = cpl;
  _lv.run = tp >= 0 && tp < rip ? tp / rip : -1;                                   // how far in the pulse has run (0 .. 1)
  _lv.charge = tau < RESON.born ? 0 : tau < fire ? smooth((tau - RESON.born) / (fire - RESON.born)) : 0;
  _lv.ring = tp < 0 ? 0 : tau < fire
    ? smooth((tp - 0.4 * rip) / (0.6 * rip)) * (0.50 + 0.38 * _lv.charge + 0.05 * Math.sin(tt * 19.0))
    : 0.88 * Math.exp(-(tau - fire) / 0.42) + 0.32 * Math.exp(-(tau - fire) / 0.07);
  return _lv;
}

// ---- frame -------------------------------------------------------------------------------------
let current = null, simTime = FREEZE_T ?? 0, paused = FREEZE_T !== null, returning = false;
const viewDirNow = new THREE.Vector3(), tmpColor = new THREE.Color();
const states = Array.from({ length: POOL }, () => ({ pos: new THREE.Vector3(), q: new THREE.Quaternion() }));
let alive = [];

function applyTimeline(view, t) {
  const P = T.period = view.L.period || T.period0;
  const all = [];
  let flash = 0, flashAt = null, lamp = null, lampLevel = 0;
  // every circuit on its own clock; the pool is shared (a marble past the last of POOL is not shown)
  for (const c of view.circuits) {
    const tc = t - c.t0, tt = ((tc % P) + P) % P;
    alive = [];                                                     // this circuit's marbles: what its tiles react to
    const room = () => all.length + alive.length < POOL, next = () => states[all.length + alive.length];
    // which marbles exist right now: every k whose life span covers t
    const kHi = Math.floor(tc / P) + 1, kLo = Math.floor((tc - c.life) / P) - 1;
    for (let k = kHi; c.track.pts.length && k >= kLo && room(); k--) {
      const st = next();
      if (marbleState(c, k, tc, st)) alive.push(st);
      for (let i = 0; c.split && i < 2 && room(); i++) { const half = next(); if (splitState(c, k, i, tc, half)) alive.push(half); }
    }
    // a shuttle runs a pair at a time, one on each track
    for (let k = kHi; c.shuttle && k >= Math.floor((tc - c.shuttle.life) / P) - 1; k--) {
      for (let i = 0; i < 2 && room(); i++) { const st = next(); if (shuttleState(c, i, k, tc, st)) alive.push(st); }
    }
    // a resonator runs three at once: one through each wing, one out of the core
    for (let k = kHi; c.reson && k >= Math.floor((tc - c.reson.life) / P) - 1; k--) {
      for (let i = 0; i < 3 && room(); i++) { const st = next(); if (resonState(c, i, k, tc, st)) alive.push(st); }
    }

    // ?stress: riders between the regular marbles, evenly spaced in time
    for (let j = 1; j < view.stress && c.track.pts.length && !c.reson && !c.shuttle; j++) {
      const tr = tc - j * P / view.stress;
      for (let k = Math.floor(tr / P) + 1; k >= Math.floor((tr - c.tauEnd) / P) - 1 && room(); k--) { const st = next(); if (riderState(c, k, tr, st)) alive.push(st); }
    }

    for (const pl of c.placed) {
      if (!pl.ctl) continue;
      if (pl.type === 'pulse_core' || pl.type === 'heavy_core') {
        const seat = alive.reduce((a, st) => Math.max(a, (st.phase === 'seated' || st.phase === 'launch') ? st.seat * clamp01(st.scale) : 0), 0);
        pl.ctl.update({ tt, seat: c.source === pl ? seat : 0 });
      } else if (pl.type === 'booster_coil') {
        // an arch flares as an orb comes under it and cools as the orb rolls on
        const pulse = [0, 0];
        for (const a of c.arches) {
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
        if (c.sink === pl) {
          const a0 = (c.source ? T.fire + T.launchDur : 0) + c.tauEnd;
          phase = ((tc - a0) % P + P) % P;
        }
        const seat = alive.reduce((a, st) => Math.max(a, st.phase === 'cup' ? st.cup * clamp01(st.scale) : 0), 0);
        const fl = pl.ctl.update({ phase, seat });
        if (fl > flash) { flash = fl; flashAt = pl; }
      } else if (pl.type === 'splitter') {
        const fl = pl.ctl.update({ ph: c.split && c.split.pl === pl ? splitPhase(c, tc) : -1, t: tc });
        if (fl > flash) { flash = fl; flashAt = pl; }
      } else if (pl.type === 'aegis_clamp') {
        const held = alive.find((st) => st.phase === 'cup');
        pl.ctl.update({ phase: sinkPhase(c, pl, tc), seat: held ? held.cup * clamp01(held.scale) : 0, size: held ? held.grow : 1, t: tc });
      } else if (pl.type === 'momentum_bend') {
        // a band flares as an orb comes level with it and cools as the orb runs on; the orb furthest along the
        // bend drags the boost trail; a streak shoots out of the exit as an orb passes between the clamps
        const b = c.bends.find((x) => x.pl === pl), pulse = [0, 0, 0, 0];
        let lead = null;
        for (const st of alive) {
          if (st.phase !== 'track') continue;
          for (const coil of b.coils) {
            const d = st.s - coil.s;
            pulse[coil.j] = Math.max(pulse[coil.j], (d < 0 ? Math.exp(-((d / BEND.near) ** 2)) : Math.exp(-d / BEND.cool)) * clamp01(st.scale));
          }
          if (st.s > b.s0 && (!lead || st.rush * st.scale > lead.rush * lead.scale)) lead = st;
        }
        const a0 = (c.source ? T.fire + T.launchDur : 0) + tauAtS(c.track, pl.s1 - BEND.fire);
        pl.ctl.update({ pulse, lead, since: tc < a0 ? -1 : (tc - a0) % P, exit: trackAt(c.track, 's', pl.s1, _p), from: pl.s0 + 0.03, bank: (q, z, v) => bendBank(c, q, z, v) });
      } else if (pl.type === 'alternator_gate') {
        pl.ctl.update(c.gate && c.gate.pl === pl ? gatePose(c, tc) : { f: 0, k: 0, u: 1, moving: false, turns: 0 });
      }
    }
    for (const pl of c.pieces) {
      if (pl.type === 'resonator' && c.reson && c.reson.pl === pl) pl.ctl.update(resonLevels(c, tc));
      if (pl.type === 'shuttle_2x' && c.shuttle && c.shuttle.pl === pl) { const lv = shuttleLevels(c, tc); pl.ctl.update(lv); lamp = pl; lampLevel = lv.flare; }
    }
    for (const st of alive) all.push(st);
  }
  alive = all;

  DECALS.begin();
  marbles.forEach((m, i) => {
    const st = alive[i];
    m.mesh.visible = !!st; m.st = st || null;
    if (!st) { m.halo.material.opacity = 0; m.halo.visible = false; return; }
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
    m.halo.visible = m.halo.material.opacity > 0.003;
    m.halo.scale.setScalar((0.30 + 0.30 * st.glow) * st.grow);
    // world-space ball for its decals: radius, light it throws, and how much it grounds itself (a ball
    // seated in a dish is already shaded by the dish's own decals)
    // (and the Pulse Core's coil already carries the seated-marble caustic: most of the ball's light is in that decal)
    const dish = (st.phase === 'seated' || st.phase === 'launch') ? 1 - (ORB.dish ?? 0.7) * st.seat : 1;
    const size = st.scale * st.grow, lit = (ORB.base + ORB.gain * st.glow) * clamp01(st.scale) * dish;
    m.mesh.updateWorldMatrix(true, false); _wp.setFromMatrixPosition(m.mesh.matrixWorld);
    // (the decal and the marble shade the seat themselves: kit.js iSeat, marble.js uContact)
    if (FX.orbs && size > 0.02) DECALS.add(_wp.x, _wp.y, _wp.z, SPEC.marbleR * size, ORB.light[0] * lit, ORB.light[1] * lit, ORB.light[2] * lit,
      clamp01(st.scale) * (1 - 0.85 * st.seat), SEAT_SHADE ? st.seat * clamp01(st.scale) : 0);
  });
  DECALS.end();

  // a glow that is off is not drawn at all (a view has dozens of them, most of them dark at any one time)
  for (const sp of view.sprites) sp.visible = sp.material.opacity > 0.003;

  // muzzle / splitter flash light (never shared with the Shuttle, so cannon shots cannot blink its tunnel)
  fxLight.color.copy(FX_WARM);
  fxLight.intensity = 0.55 * flash;
  if (flashAt) fxLight.position.copy(flashAt.ctl.muzzle).addScaledVector(flashAt.ctl.dir, 0.06).applyMatrix4(flashAt.inst.root.matrix);
  if (lamp) {
    // the strips light the track and the orb under the carriage: its own small emerald point light in the tunnel
    shuttleLight.color.copy(lamp.ctl.tint); shuttleLight.intensity = 0.10 + 0.50 * lampLevel;
    shuttleLight.position.copy(lamp.ctl.lamp).applyMatrix4(lamp.inst.root.matrix);
  } else {
    shuttleLight.intensity = 0;
  }
}

// seconds since the most recent marble left the entry rails of sink `pl` (-1: not a sink here, or none yet)
function sinkPhase(view, pl, t) {
  if (view.sink !== pl) return -1;
  const a0 = (view.source ? T.fire + T.launchDur : 0) + view.tauEnd;
  return t < a0 ? -1 : (t - a0) % T.period;
}
// ---- static bake: the key's shadow map + the GTAO buffer ---------------------------------------------
// Both are a function of the static scene (tiles, board, turn of a solo tile) and, for the AO, of the
// camera. Neither depends on the timeline, so neither is redrawn while the simulation runs:
//   shadow map   every caster that never moves. Marbles and moving parts are hidden for the draw (with VSM
//                a receiver is drawn into the map too, so hiding is the only way to keep them out)
//   GTAO         the same static geometry
//   light        a tile in mid-turn: the shadow map at half its edge length (same penumbra on the board),
//                and the GTAO is not traced at all. The frame the turn ends on rebuilds both in full.
// What moves is grounded by other means: marbles analytically, parts by the movers' map (drawMovers).
const SHADOW_RADIUS = key.shadow.radius;
function shadowDetail(light) {
  const full = current.L.shadow[1], size = light ? full / 2 : full;
  if (key.shadow.mapSize.x !== size) {
    key.shadow.dispose(); key.shadow.map = null; key.shadow.mapPass = null;
    key.shadow.mapSize.set(size, size);
  }
  key.shadow.radius = SHADOW_RADIUS * (current.L.shadow[2] ?? 1) * size / full;   // the blur radius is in texels ([2]: a wider frustum, coarser texels)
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
  if (shadow) {                                    // one throwaway draw of the scene, just for three's shadow pass
    shadowDetail(light);
    renderer.shadowMap.needsUpdate = true;
    gtao.forShadow = true; gtao._overrideVisibility(); gtao.forShadow = false;   // (sprites, decals, marbles and moving parts out)
    scene.overrideMaterial = nullMaterial;
    renderer.setRenderTarget(tiny); renderer.render(scene, nullCamera);
    scene.overrideMaterial = null;
    gtao._restoreVisibility();
  }
  renderer.shadowMap.needsUpdate = false;
  if (ao) gtao.render(renderer, null, null);       // depth + normals, AO trace, denoise (?gtaoCache=0: of the whole frame as it stands)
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
// shadowBakes / aoBakes: every rebuild of the static bake. unasked: those nobody announced (no view switch, no
// resize, no turn, no camera move), i.e. rebuilds the running simulation caused. It has to stay at 0.
const PERF = { frames: 0, skipped: 0, shadowBakes: 0, shadowLight: 0, aoBakes: 0, unasked: { shadow: 0, ao: 0 }, tick: null, cpu: null, gpu: null,
  last: { calls: 0, triangles: 0, bakeCalls: 0, bakeTriangles: 0, shadow: false, light: false, ao: false, aoStale: false, movers: false, idle: false },
  steady: { calls: 0, triangles: 0 }, moving: { calls: 0, triangles: 0 }, bake: { calls: 0, triangles: 0, shadow: false, ao: false } };
const bloomSize = () => [...BLOOM.sizes[0]];
// programs three has compiled so far: the kit's (every tile surface, the board, the ground) and the rest
// (shadow depth + blur, GTAO, bloom, composite, marble, sprites, decals, shield)
const programCount = () => { const all = renderer.info.programs || [], kitN = all.filter((p) => p.cacheKey.split(',').includes('kit')).length; return { all: all.length, kit: kitN, other: all.length - kitN }; };
const materialCount = (root) => { const set = new Set(); root.traverse((o) => { if (o.material) set.add(o.material); }); return set.size; };
const perfHud = PERF_HUD ? (() => {
  const box = document.createElement('pre');
  box.id = 'perf';
  box.style.cssText = 'position:fixed;right:12px;top:12px;margin:0;padding:8px 10px;font:11px/1.45 ui-monospace,monospace;color:#f4efe6;background:rgba(40,34,26,.82);border-radius:8px;pointer-events:none;z-index:9;white-space:pre';
  document.body.appendChild(box);
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');   // real GPU time, where the browser exposes it
  let active = null, pending = null, shown = 0;
  const cached = (hit, n, bad) => `${hit ? 'REBUILT this frame' : 'cached'}  (${n} build${n === 1 ? '' : 's'}, ${bad} during simulation)`;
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
      const pc = programCount(), v = current, ao = [gtao.pdRenderTarget.width, gtao.pdRenderTarget.height];
      box.textContent = [
        `fps     ${PERF.tick ? Math.round(1000 / PERF.tick) : '-'}   (${PERF.tick === null ? '-' : PERF.tick.toFixed(1)} ms a frame, ${FPS_CAP ? `capped at ${FPS_CAP}: ?fps=0 lifts it` : 'display rate, ?fps=60 caps it'})`,
        `gpu     ${PERF.gpu === null ? 'n/a (no timer query in this browser)' : PERF.gpu.toFixed(2) + ' ms'}     cpu ${PERF.cpu === null ? '-' : PERF.cpu.toFixed(2)} ms   per drawn frame`,
        L.idle ? 'draw    idle: nothing changed, nothing drawn' : `draw    ${tris(L)}` + (L.bakeCalls ? `  (of which rebuild ${L.bakeCalls})` : ''),
        `steady  ${PERF.steady.calls ? `${tris(PERF.steady)} per animated frame` : '-'}` + (PERF.moving.calls ? `\nmoving  ${tris(PERF.moving)} per frame of a turn / orbit` : ''),
        `shaders ${pc.all} programs (${pc.kit} kit + ${pc.other} pipeline)   ${renderer.info.memory.textures} textures   ${renderer.info.memory.geometries} geometries`,
        `scene   ${v.all.length} tiles of ${new Set(v.all.map((p) => p.type)).size} types   ${alive.length} marbles (pool ${POOL})` + (v.batched.batches ? `   ${v.batched.merged} meshes in ${v.batched.batches} instanced batches` : ''),
        `shadow  ${!CACHE.shadow ? 'REDRAWN every frame (?shadowCache=0)' : L.light && !L.idle ? `half-size while the tile turns  (${PERF.shadowLight} so far)` : cached(L.shadow && !L.idle, PERF.shadowBakes, PERF.unasked.shadow)}`,
        `gtao    ${!FX.gtao ? 'off' : !CACHE.gtao ? 'RE-TRACED every frame (?gtaoCache=0)' : L.aoStale && !L.idle ? `suspended while moving  (${PERF.aoBakes} builds so far)` : cached(L.ao && !L.idle, PERF.aoBakes, PERF.unasked.ao) + `  ${ao.join('x')}`}`,
        `movers  ${v.solid.length} parts, own ${MOVERS.size}px map: ${L.movers && !L.idle ? 'redrawn' : 'kept'}  (${MOVERS.draws} draws; never a static rebuild)`,
        `target  ${buf.x}x${buf.y} (${(buf.x * buf.y / 1e6).toFixed(2)} MP)  dpr ${pr}${FIXED_SIZE ? '' : pr < dpr ? ` (display ${dpr}: ?dpr=${dpr} lifts the cap)` : ` (display ${dpr})`}  aa ${aaFor(pr)}${sceneRT.samples ? ` (msaa ${sceneRT.samples}x)` : ''}`,
        `bloom   ${BLOOM.enabled ? `${bloomSize().join('x')} pyramid, ${BLOOM.levels} levels${BLOOM.fast ? ' (fast first pass)' : ''}` : 'off'}   post: 1 full-screen pass`,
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
    STATIC.shadow = STATIC.ao = STATIC.told = true; turning = v.spinT < 1;   // casters moved (the frame it lands on is not "turning": it rebuilds in full)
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
  if (cameraMoved(MOTION.camStill >= MOTION.settle ? 4 : 1)) { STATIC.ao = STATIC.told = true; MOTION.camStill = 0; }
  else MOTION.camStill += dt;
  // In motion nothing static is rebuilt in full: the GTAO waits (a screen-space buffer traced for
  // another pose would swim, so the composite fades it out), a turning tile gets the light shadow map.
  // A forced frame (captures, setTime) is always complete.
  const inMotion = !force && (turning || MOTION.camStill < MOTION.settle);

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
  if (needShadow) { STATIC.shadow = light; if (light) PERF.shadowLight++; else PERF.shadowBakes++; if (!STATIC.told) PERF.unasked.shadow++; }   // (a light map still owes the full one)
  if (needAO) { STATIC.ao = false; PERF.aoBakes++; if (!STATIC.told && CACHE.gtao) PERF.unasked.ao++; }
  if (!STATIC.shadow && !STATIC.ao) STATIC.told = false;
  const bakeCalls = renderer.info.render.calls, bakeTriangles = renderer.info.render.triangles;

  // what moved: the parts' own shadow map, if one of them is somewhere else than when it was last drawn
  const movers = CACHE.shadow ? drawMovers(v) : false;
  probeGround();                                                  // (only when the camera has turned: the far ground's colour)
  {
    // the marbles' decals read the static depth + normals of the GTAO bake, when it is of this very picture
    const u = DECALS.uniforms;
    u.tDepth.value = gtao.normalRenderTarget.depthTexture; u.tNormal.value = gtao.normalRenderTarget.texture;
    u.uHasDepth.value = wantAO && CACHE.gtao && !aoStale && PERF.aoBakes > 0 ? 1 : 0;
    u.uRes.value.set(sceneRT.width, sceneRT.height);
    u.uInvProj.value.copy(camera.projectionMatrixInverse); u.uCamWorld.value.copy(camera.matrixWorld);
    u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    camera.getWorldDirection(u.uCamDir.value);
    u.uPlaneY.value = SPEC.slateTopZ + 0.012 + v.spin.position.y;
  }
  // the frame: scene -> bloom (small) -> one composite to the canvas
  renderer.setRenderTarget(sceneRT); renderer.render(scene, camera);
  const aoLevel = wantAO ? gtao.blendIntensity * (CACHE.gtao ? MOTION.fade : 1) : 0;
  if (BLOOM.enabled || DEBUG === 'bright') BLOOM.render();
  finish.uniforms.uAO.value = aoLevel; finish.uniforms.uBloom.value = BLOOM.enabled ? 1 : 0;
  drawQuad((DEBUG && debugView()) || finish, null);
  if (perfHud) perfHud.end();

  const calls = renderer.info.render.calls, triangles = renderer.info.render.triangles;
  Object.assign(PERF.last, { calls, triangles, bakeCalls, bakeTriangles, shadow: needShadow && !light, light, ao: needAO, aoStale, movers, idle: false });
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
  STATIC.shadow = STATIC.ao = STATIC.snap = STATIC.told = true; invalidate();   // other casters, other frustum: rebuild the static bake
  GROUND_PROBE.stale = true;
  T.period = current.L.period || T.period0;
  PERF.moving.calls = PERF.moving.triangles = 0;
  for (const m of marbles) current.spin.add(m.mesh, m.halo);
  current.spin.add(fxLight, shuttleLight);
  const L = current.L;
  FRAME.ortho = L.ortho; FRAME.fit = L.fit || null; FRAME.target.copy(b2t(...L.target)); FRAME.iso.copy(FRAME.target).addScaledVector(camDir, 14);
  setShadow(L.shadow[0], L.shadow[1], FRAME.target);
  // the movers' map: the same frustum, 12 mm a texel (256 px for one tile), never more than 512 px (?moversMap=)
  setMovers(L.shadow[0], FRAME.target, MOVERS_MAP || Math.min(MOVERS.max, 2 ** Math.ceil(Math.log2(2 * L.shadow[0] / 0.0126))));
  kit.movers.uKitMovP.value.x = MOVERS.look.x * (CACHE.shadow ? 1 : 0); kit.movers.uKitMovP.value.y = MOVERS.look.y * (CACHE.shadow ? 1 : 0);
  {
    // near ground: the slab's footprint plus a margin wide enough for its shadow and the marbles' light
    const c = current.bounds.getCenter(new THREE.Vector3()), h = current.bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    setGround(c.x, c.z, h.x + GROUND.margin, h.z + GROUND.margin);
    DECALS.setArea(c.x, c.z, Math.max(h.x, h.z) + 0.3);          // the grid in which metals find the marbles near them
  }
  resize();
  if (controls.enabled) { controls.target.copy(FRAME.target); camera.position.copy(FRAME.iso); camera.zoom = ZOOM; camera.updateProjectionMatrix(); controls.update(); }
  else { returning = false; snapCamera(); }
  settleCamera();
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
  document.getElementById('btn-rotate').disabled = !L.solo;
  const title = L.title || (name === 'board' ? '3×3 mini-board' : name === 'pipes' ? 'Straight + Elbow' : lib[name].meta.title);
  document.getElementById('title').textContent = title;
  const count = current.all.length;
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
  if (name === 'bloom') BLOOM.enabled = on;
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
  else if (LETTER_VIEWS[e.key.toLowerCase()]) setView(LETTER_VIEWS[e.key.toLowerCase()]);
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
  ready: true, T, SINK, AEGIS, HEAVY, SPLIT, BEND, RESON, SHUT, rig, kit, lib, views, scene, camera, renderer, marbles, manifest, gtao, bloom: BLOOM, finish, POST, FX, setFx, key, ENV, MOVERS, LAYOUTS,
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
    const mb = ctl('momentum_bend'), ag = ctl('alternator_gate'), rs = v.reson ? v.reson.pl.ctl.st : null, sh = v.shuttle ? v.shuttle.pl.ctl.st : null;
    return {
      view: v.name, t: r3(simTime), paused, orbit: controls.enabled, returning, revision: THREE.REVISION,
      fx: { bloom: BLOOM.enabled, gtao: FX.gtao, vignette: finish.uniforms.uVig.value.z > 0, msaa: sceneRT.samples, aa: aaFor(renderer.getPixelRatio()), fxaa: finish.uniforms.uFxaa.value > 0, hdr: sceneRT.texture.type === THREE.HalfFloatType },
      cache: { ...CACHE, shadowAuto: renderer.shadowMap.autoUpdate, shadowBakes: PERF.shadowBakes, aoBakes: PERF.aoBakes, drawn: PERF.frames, skipped: PERF.skipped,
        shadowLight: PERF.shadowLight, lastShadow: PERF.last.shadow, lastLight: PERF.last.light, lastAO: PERF.last.ao, aoStale: PERF.last.aoStale, aoFade: +MOTION.fade.toFixed(3),
        unasked: { ...PERF.unasked }, moverDraws: MOVERS.draws, moverMap: MOVERS.size, movers: v.solid.length, liveNodes: v.live.length, shadowMap: key.shadow.mapSize.x,
        aoBuffer: [gtao.pdRenderTarget.width, gtao.pdRenderTarget.height] },
      orbs: DECALS.count, pool: POOL, stress: v.stress, groundProbes: GROUND_PROBE.draws,
      spinDeg: +THREE.MathUtils.radToDeg(v.spin.rotation.y).toFixed(1), lift: +v.spin.position.y.toFixed(4),
      cam: camera.position.toArray().map(r3),
      tiles: v.placed.map((p) => p.type), decor: v.decor.map((p) => p.type), pieces: v.pieces.map((p) => p.type), loaded: Object.keys(lib),
      placed: v.all.length, types: [...new Set(v.all.map((p) => p.type))].sort(), period: T.period,
      circuits: v.circuits.map((c) => ({ id: c.id, t0: r3(c.t0), fed: c.fed, tiles: c.placed.length + c.pieces.length + c.pipes.length + c.decor.length, length: r3(c.track.length) })),
      // (a view of several circuits: every placement's mechanism, where it stands)
      mech: v.circuits.length > 1 ? v.all.filter((p) => p.ctl).map((p) => ({ type: p.type, at: [r3(p.cx), r3(p.cy)], ...p.ctl.st })) : undefined,
      seamGap: Math.max(...v.circuits.map((c) => c.track.seamGap)), seamKink: Math.max(...v.circuits.map((c) => c.track.seamKink)), trackLength: r3(v.track.length), problems: v.circuits.flatMap((c) => c.track.problems),
      marbles: alive.map((st) => ({ k: st.k, phase: st.phase, lane: st.lane || 0, s: r3(st.s), pos: st.pos.toArray().map((v) => +v.toFixed(4)), size: r3(st.scale * st.grow), glow: r3(st.glow), rush: r3(st.rush || 0) })),
      pulse: pc && { plungerX: +pc.plungerX.toFixed(4), charge: r3(pc.charge) },
      arches: bc && bc.pulse.map(r3),
      cannon: rc && { phase: r3(rc.phase), charge: r3(rc.charge), recoil: +rc.recoil.toFixed(4), bolt: r3(rc.bolt) },
      heavy: hc && { plungerX: +hc.plungerX.toFixed(4), charge: r3(hc.charge), bars: hc.bars.map(r3) },
      aegis: ac && { phase: r3(ac.phase), grip: r3(ac.grip), shield: r3(ac.shield), rise: r3(ac.rise), swing: r3(ac.swing), lift: r3(ac.lift), paneScaleY: ac.paneScaleY, paneVisible: ac.paneVisible },
      splitter: sc && { ph: r3(sc.ph), spark: r3(sc.spark), flash: r3(sc.flash) },
      bend: mb && { pulse: mb.pulse.map(r3), rush: r3(mb.rush), trail: r3(mb.trail), streak: r3(mb.streak) },
      gate: ag && { f: +ag.f.toFixed(4), angleDeg: ag.angleDeg, state: ag.state, k: ag.k, leds: ag.leds, gears: { ...ag.gears } },
      shuttle: sh && { f: +sh.f.toFixed(4), lane: sh.lane, k: sh.k, moving: sh.moving, flare: r3(sh.flare), glow: r3(sh.glow), pads: sh.pads.map(r3) },
      reson: rs && { arch: rs.arch.map(r3), coupler: rs.coupler.map(r3), run: r3(rs.run), ring: r3(rs.ring), charge: r3(rs.charge), seat: r3(rs.seat), tArch: r3(v.reson.tArch) },
    };
  },
  gl: () => { const g = renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; },
  // calls / frameTriangles: the frame drawn last (bakeCalls of them went into a shadow / GTAO rebuild);
  // steady: a frame of the running animation, with nothing to rebuild
  info: () => ({ view: current.name, triangles: current.tris, calls: PERF.last.calls, frameTriangles: PERF.last.triangles,
    bakeCalls: PERF.last.bakeCalls, bakeTriangles: PERF.last.bakeTriangles, rebuilt: { shadow: PERF.last.shadow, ao: PERF.last.ao },
    tiles: current.all.length, marbles: alive.length, batched: current.batched, materials: materialCount(current.group), kitPrograms: programCount().kit,
    steadyCalls: PERF.steady.calls, steadyTriangles: PERF.steady.triangles, movingCalls: PERF.moving.calls, movingTriangles: PERF.moving.triangles,
    dpr: renderer.getPixelRatio(), fpsCap: FPS_CAP, msaa: sceneRT.samples, aa: aaFor(renderer.getPixelRatio()), bloom: bloomSize(), bloomLevels: BLOOM.levels, bloomFast: BLOOM.fast, buffer: renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(),
    programs: renderer.info.programs.length, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries,
    size: renderer.getSize(new THREE.Vector2()).toArray() }),
};
