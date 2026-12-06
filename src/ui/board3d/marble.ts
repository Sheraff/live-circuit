// Frosted honey-amber marble: ONE opaque draw call, no transmission pass, no render target per orb.
// Everything is analytic in the fragment shader, so 20+ rolling orbs cost 20 small draws.
//
// The concept marble is cloudy cast glass, not a clear lens and not a painted ball. Sampled from
// pulse-core.jpg it has: a deep amber core, a lighter milky edge with NO dark outline, two broad
// satin softbox blooms (upper-left key, upper-right fill), a darker lower-left, and a golden pool
// low on the side away from the key where the ball focuses the light it swallowed. Each cue:
//
//   1. body            scattering medium: albedo runs thin-edge honey -> thick-core amber along the
//                      refracted chord, lit by a wrapped key + the blurred tent (translucent wrap,
//                      no terminator), with slow object-space clouds that roll with the ball
//   2. see-through     a little of what the exit ray lands on (dish / coil / slate), Beer-Lambert
//                      absorbed and already blurred by the frost
//   3. caustic pool    focused key light, low and opposite the key, plus the gold of the dish
//                      glowing up into the lower cap while the marble is seated
//   4. satin coat      roughness ~0.2: wide gaussian softbox lobes with a misty skirt and a blurred
//                      tent reflection; the grazing edge mirrors the surroundings, so it goes pale
//                      and warm instead of drawing a dark Fresnel stroke
import * as THREE from "three";

const vertexShader = /* glsl */`
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vObjDir;
void main() {
  vObjDir = normalize(position);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const fragmentShader = /* glsl */`
precision highp float;
uniform samplerCube uEnv;
uniform vec3 uLightDir;      // world, toward the key softbox
uniform vec3 uFillDir;       // world, toward the fill softbox
uniform vec3 uLightColor;
uniform vec3 uThin;          // body albedo through the thin edge (linear)
uniform vec3 uDeep;          // body albedo through the thick core (linear)
uniform vec3 uBody;          // ambient scatter, key scatter, see-through weight
uniform vec3 uSigma;         // absorption per radius for the see-through term
uniform vec3 uBelow;         // what the ball sits on (linear)
uniform vec3 uAround;        // what lies around it at floor level (linear)
uniform vec3 uCausticColor;
uniform vec2 uCausticBias;   // where the focused light pools: sideways bias, pull toward the viewer
uniform vec3 uGlowColor;
uniform float uGlow;         // charge / launch emission
uniform float uGlowHDR;      // how far a hot orb climbs above white (what the bloom pass picks up)
uniform float uCaustic;      // caustic pool strength
uniform float uSeated;       // 1 in the dish, 0 once launched
uniform float uContact;      // how much the dish shades the lower cap (stands in for the screen-space AO a marble no longer gets)
uniform float uEnvIntensity;
uniform vec4 uLobes;         // key core, key skirt, fill core, fill skirt
uniform vec2 uLobeWidth;     // gaussian widths (1 - cos) of core / skirt
uniform vec3 uViewDir;       // world, toward the camera (orthographic)
uniform float uOrtho;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vObjDir;

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

// What a ray leaving the ball lands on. Seated in the bowl, everything up to well above the horizon
// is the dish / coil / bore wall the orb rests in, never the studio; that side of it which faces
// away from the key is the brighter one (it is where the ball throws its light).
vec3 surroundings(vec3 d, float lod) {
  vec3 sky = textureLod(uEnv, d, lod).rgb * uEnvIntensity;
  float down = -d.y;
  vec3 local = mix(uAround, uBelow, smoothstep(0.45, 0.92, down));
  float away = dot(normalize(d.xz + 1e-4), -normalize(uLightDir.xz));
  local *= mix(0.55, 1.15, smoothstep(-0.7, 0.7, away));
  return mix(sky, local, smoothstep(mix(-0.10, -0.50, uSeated), mix(0.22, 0.02, uSeated), down));
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(mix(cameraPosition - vWorldPos, uViewDir, uOrtho));
  vec3 L = normalize(uLightDir);
  float ndv = clamp(dot(N, V), 0.0, 1.0);

  // --- path through the ball (unit sphere: surface point == normal)
  vec3 T1 = refract(-V, N, 1.0 / 1.5);
  float chord = 2.0 * dot(-T1, N);                 // in radii: ~1.5 at the rim .. 2 through the centre
  vec3 N2 = normalize(N + T1 * chord);             // outward normal at the exit point (far inner wall)
  vec3 T2 = refract(T1, -N2, 1.5);
  if (dot(T2, T2) < 0.5) T2 = reflect(T1, -N2);
  float thick = smoothstep(1.50, 2.0, chord);

  // --- 1. cloudy body: slow object-space clouds, so they roll with the ball
  float cloud = 0.50 * vnoise(vObjDir * 2.6 + 4.0) + 0.32 * vnoise(vObjDir * 5.9 + 9.0) + 0.18 * vnoise(vObjDir * 12.5 + 2.0);
  vec3 albedo = mix(uThin, uDeep, thick) * (0.72 + 0.56 * cloud);
  vec3 tent = min(surroundings(N, 3.2), vec3(0.95)) * mix(1.0, 0.55, uSeated * smoothstep(0.35, -0.45, N.y));   // the cup shades the lower cap
  float wrap = clamp((dot(N, L) + 0.75) / 1.75, 0.0, 1.0);
  vec3 col = albedo * (uBody.x * tent + uBody.y * uLightColor * wrap * wrap);

  // --- 2. see-through, pre-blurred by the frost
  col += surroundings(T2, 2.2) * exp(-uSigma * chord * (0.9 + 0.2 * cloud)) * uBody.z;

  // --- 3. focused light: a soft pool low on the far side from the key ...
  vec3 Lp = L - dot(L, V) * V;                     // the key as seen on screen
  vec3 G = normalize(-Lp + uCausticBias.x * normalize(cross(vec3(0.0, 1.0, 0.0), V)) + uCausticBias.y * V);
  float pool = pow(clamp(dot(N, G), 0.0, 1.0), 5.0);
  col += uCausticColor * uLightColor * (uCaustic * pool) * (0.85 + 0.3 * cloud);
  //     ... and the dish glowing up into the lower cap
  col += uBelow * (0.26 * uSeated * smoothstep(0.10, -0.62, N.y));

  // --- charge glow: hot core, softer toward the silhouette
  col += uGlowColor * uGlow * (1.0 + uGlowHDR * uGlow) * (0.28 + 1.0 * ndv * ndv) * (0.85 + 0.3 * cloud);

  // --- 4. satin coat. The grazing edge mirrors what is around the ball: pale and warm, no outline.
  float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N);
  col = mix(col, surroundings(R, 0.0), min(fres, 0.55) * 0.85);
  float rl = 1.0 - dot(R, L), rf = 1.0 - dot(R, normalize(uFillDir));
  col += uLightColor * (uLobes.x * exp(-rl / uLobeWidth.x) + uLobes.y * exp(-rl / uLobeWidth.y)
                      + uLobes.z * exp(-rf / uLobeWidth.x) + uLobes.w * exp(-rf / uLobeWidth.y));

  col *= 1.0 - 0.86 * uContact * uSeated * pow(smoothstep(0.30, -0.70, N.y), 1.3);

  // alpha 0 marks "not in the cached GTAO buffer": the viewer's AO composite leaves these pixels alone
  // (the buffer holds the occlusion of whatever lies behind the ball, which must not print through it)
  gl_FragColor = vec4(col, 0.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface MarbleMaterialOptions {
  envCube: THREE.CubeTexture;
  lightDir: THREE.Vector3;
  fillDir?: THREE.Vector3 | null;
  lightColor: THREE.Color;
  viewDir: THREE.Vector3;
  ortho?: boolean;
}

export function createMarbleMaterial({ envCube, lightDir, fillDir, lightColor, viewDir, ortho = true }: MarbleMaterialOptions): THREE.ShaderMaterial {
  const L = lightDir.clone().normalize(), V = viewDir.clone().normalize();
  return new THREE.ShaderMaterial({
    name: 'MarbleHoney',
    vertexShader,
    fragmentShader,
    uniforms: {
      uEnv: { value: envCube },
      uLightDir: { value: L },
      uFillDir: { value: (fillDir || lightDir).clone().normalize() },
      uLightColor: { value: new THREE.Color().copy(lightColor) },
      uThin: { value: new THREE.Color(0.40, 0.185, 0.030) },
      uDeep: { value: new THREE.Color(0.42, 0.135, 0.0040) },
      uBody: { value: new THREE.Vector3(0.60, 0.10, 0.80) },
      uSigma: { value: new THREE.Vector3(0.42, 0.72, 4.2) },
      uBelow: { value: new THREE.Color(0.80, 0.45, 0.11) },
      uAround: { value: new THREE.Color(0.34, 0.205, 0.090) },
      uCausticColor: { value: new THREE.Color(1.0, 0.50, 0.08) },
      uCausticBias: { value: new THREE.Vector2(0.45, 0.75) },
      uGlowColor: { value: new THREE.Color(1.0, 0.40, 0.04) },
      uGlow: { value: 0.0 },
      uGlowHDR: { value: 1.1 },
      uCaustic: { value: 0.24 },
      uSeated: { value: 1.0 },
      uContact: { value: 0.0 },
      uEnvIntensity: { value: 1.0 },
      uLobes: { value: new THREE.Vector4(1.1, 0.10, 0.55, 0.05) },
      uLobeWidth: { value: new THREE.Vector2(0.016, 0.10) },
      uViewDir: { value: V },
      uOrtho: { value: ortho ? 1.0 : 0.0 },
    },
  });
}

// Radial falloff sprite texture for additive halos (marble glow, LEDs).
export function createGlowTexture(size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.10)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
