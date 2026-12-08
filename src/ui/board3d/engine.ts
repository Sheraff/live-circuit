// Board3DEngine: Renderer v3 of the verified prototype (3d-prototype/mini-board-r187/web/main.js) behind
// a small API. What a frame is made of:
//   every frame   the scene into ONE half-float target; the bloom pyramid (a quarter of the frame) read
//                 straight from it; ONE full-screen draw to the canvas that does everything else: scene x
//                 cached AO + bloom, tone mapping, sRGB, FXAA, vignette, dither
//   on change     the key's shadow map and the GTAO buffer (bakeStatic): when the board size or the placed
//                 tiles change, and when the camera has settled after an orbit. Never because a marble
//                 rolled or a mechanism moved
//   movers        the small coverage + height map of the parts that move, on frames one of them moved
// Nothing runs on its own: a frame is drawn when something was invalidated, and for as long as the
// engine's own motion lasts (inspect orbit, the camera gliding home, the AO fading back in). Idle, the
// engine holds no animation frame at all.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { loadBoard3DAssets } from "./assets";
import type { BloomSettings, Board3DAssets, GtaoSettings, VignetteSettings } from "./assets";
import { BloomPyramid } from "./bloom";
import { cellToWorld, dualBoardHalfExtents, normalizeQuarterTurns, tileFootprintCells, worldToCell } from "./boardCoords";
import { createFinalMaterial } from "./composite";
import type { FinalUniforms } from "./composite";
import { CombatFxLayer } from "./combatFx";
import { createController, createRingTexture, createStreakTexture } from "./controllers";
import type { ControllerContext, TileController } from "./controllers";
import { GhostLayer } from "./ghost";
import { Ground } from "./ground";
import { GtaoBaker } from "./gtaoBake";
import { HpBarsLayer } from "./hpBars";
import { b2t, createKit } from "./kit";
import type { Kit } from "./kit";
import { LockBolts } from "./lockBolts";
import { createGlowTexture } from "./marble";
import { MARBLE_POOL, MarblePool } from "./marbles";
import { MoverShadow } from "./moverShadow";
import { CAMERA_PRESETS, ProceduralBoards, cameraDirection, fitOrthoFrustum, frameDualBoard, framePerspectiveDualBoard, shadowFrustum } from "./proceduralBoard";
import { QuadDrawer } from "./quad";
import { ShiftFxLayer } from "./shiftFx";
import { StaticBatcher, TileLibrary } from "./tileLibrary";
import type { TileInstance } from "./tileLibrary";
import { PieceThumbnailRenderer } from "./thumbRenderer";
import type {
  Board3DEngine, Board3DOptions, Board3DSpec, Board3DStats, BoardSide, BoardSize, CameraPresetId, CameraReadout, CombatFx3D, Ghost3D, GhostTile3D, HpBars3D, Orb3D, PickedCell, PlacedTile3D, ScreenPoint,
  ShiftFx3D, TileAssetId, TileMechanismState, TileMeta, ViewInsets,
} from "./types";
import { WeldBridges } from "./weldBridges";
import type { WeldSeam } from "./weldBridges";

const GTAO_DEFAULTS: GtaoSettings = {
  radius: 0.13, thickness: 0.30, distanceExponent: 1.0, distanceFallOff: 1.0, scale: 1.0, samples: 16, intensity: 0.80,
  // depthPhi is a distance in world units: the stock 2.0 would blur AO straight across a 0.1-high tray wall
  denoise: { lumaPhi: 10, depthPhi: 0.04, normalPhi: 3, radius: 5, rings: 2, samples: 12 },
};
const BLOOM_DEFAULTS: BloomSettings = { threshold: 1.15, knee: 0.35, strength: 0.42, radius: 0.55 };
const VIGNETTE_DEFAULTS: VignetteSettings = { inner: 0.62, outer: 1.42, strength: 0.34, tint: [0.80, 0.70, 0.56] };

const CAMERA_DISTANCE = 14, CAMERA_NEAR = 4, CAMERA_FAR = 28; // tight depth range: the GTAO reads this buffer
const LIGHT_DISTANCE = 8;
// camStill: seconds since the camera last moved; fade: how much of the AO the composite shows (0 while it is stale)
const MOTION = { settle: 0.15, fadeOut: 0.08, fadeIn: 0.22 };
const RETURN_RATE = 6; // the camera glides home: 1 - exp(-dt * rate) of the way a frame
const FX_WARM = new THREE.Color(1.0, 0.72, 0.34);
const GHOST_LIFT = 0.003;

interface Placement {
  tile: PlacedTile3D;
  readonly inst: TileInstance;
  readonly ctl: TileController | null;
  state: TileMechanismState | undefined;
  readonly cells: readonly { x: number; y: number }[];
}

const cellKey = (side: BoardSide, x: number, y: number): string => `${side}:${x}:${y}`;
const samePose = (a: PlacedTile3D, b: PlacedTile3D): boolean =>
  a.assetId === b.assetId && a.side === b.side && a.x === b.x && a.y === b.y &&
  normalizeQuarterTurns(a.quarterTurnsCCW) === normalizeQuarterTurns(b.quarterTurnsCCW) && !!a.flipped === !!b.flipped;

class Engine implements Board3DEngine {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly opts: Board3DOptions;
  private readonly spec: Board3DSpec;
  private readonly scene = new THREE.Scene();
  private readonly orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, CAMERA_NEAR, CAMERA_FAR);
  private readonly perspCamera = new THREE.PerspectiveCamera(34, 1, 0.5, 60);
  private camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  private preset: CameraPresetId;
  private fovOverride: number | null = null;
  private controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly rig: { elevation: number; azimuth: number; keyDir: THREE.Vector3; camDir: THREE.Vector3 };
  private readonly home = { target: new THREE.Vector3(), iso: new THREE.Vector3() };

  // look
  private readonly kit: Kit;
  private readonly envMap: THREE.Texture;
  private readonly cubeRT: THREE.WebGLCubeRenderTarget;
  private readonly glowTexture: THREE.Texture;
  private readonly streakTexture: THREE.Texture;
  private readonly ringTexture: THREE.Texture;
  private readonly key: THREE.DirectionalLight;
  private readonly fxLight = new THREE.PointLight(FX_WARM.clone(), 0, 1.6, 2); // muzzle / splitter flash
  private readonly shuttleLight = new THREE.PointLight(0x33ff80, 0, 1.6, 2); // Shuttle 2x tunnel glow (never stolen by a cannon's flash)

  // pipeline
  private readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly quad: QuadDrawer;
  private readonly gtao: GtaoBaker;
  private readonly bloom: BloomPyramid;
  private readonly finish: { material: THREE.ShaderMaterial; uniforms: FinalUniforms };
  private readonly movers: MoverShadow;
  private readonly tiny = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly nullMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
  // three draws the shadow map from the light, whatever the camera of that render sees; this one sees
  // nothing (it looks at empty space), so the throwaway draw costs no draw calls of its own.
  private readonly nullCamera = new THREE.OrthographicCamera(-0.01, 0.01, 0.01, -0.01, 0.1, 0.2);
  private readonly fx: { bloom: boolean; gtao: boolean; vignette: boolean };

  // content
  private readonly ground: Ground;
  private readonly boards: ProceduralBoards;
  private readonly library: TileLibrary;
  private readonly tilesGroup = new THREE.Group();
  private readonly batcher: StaticBatcher;
  private readonly bolts: LockBolts;
  private readonly welds: WeldBridges;
  private readonly marbles: MarblePool;
  private readonly combatFx: CombatFxLayer;
  private readonly shiftFx: ShiftFxLayer;
  private readonly hpBars: HpBarsLayer;
  private readonly ghost: GhostLayer;
  private readonly thumbs: PieceThumbnailRenderer;
  private readonly controllerContext: ControllerContext;
  /** Never in the shadow map nor in the buffer the GTAO is traced in (GtaoBaker). */
  private readonly excluded = new Set<THREE.Object3D>();
  private readonly placements = new Map<string, Placement>();
  private readonly occupied = new Map<string, string>();
  private moverParts: THREE.Object3D[] = [];
  private size: BoardSize;
  private ghostState: Ghost3D | null = null;

  // state of the frame loop
  // dirty flags of the static bake (snap: no cross-fade, the old AO is of another picture)
  private readonly stale = { shadow: true, ao: true, snap: true };
  private dirty = true;
  private mechDirty = true;
  private camStill = Infinity;
  private fade = 1;
  private readonly camSeen = new Float64Array(32);
  private readonly viewDir = new THREE.Vector3();
  private raf = 0;
  private lastFrame = 0;
  private wasIdle = true;
  private inFrame = false;
  private viewChanged = true;
  private disposed = false;
  private contextLost = false;

  // camera
  private orbitEnabled = false;
  private shiftOrbit = false;
  private returning = false;
  private insets: Required<ViewInsets>;
  private cssWidth = 0;
  private cssHeight = 0;
  private pixelRatio = 1;
  private antialias: "fxaa" | "msaa" | "none" = "none";
  private readonly touchAction: string;

  private readonly counters = { drawn: 0, skipped: 0, shadowBakes: 0, aoBakes: 0, calls: 0, triangles: 0 };
  private readonly tmp = { v: new THREE.Vector3(), d: new THREE.Vector3(), m: new THREE.Matrix4(), buf: new THREE.Vector2() };
  private readonly unlisten: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer, assets: Board3DAssets, opts: Board3DOptions) {
    const { rig, manifest } = assets, { scene } = this;
    this.canvas = canvas; this.renderer = renderer; this.opts = opts;
    this.spec = { ...manifest.spec, board: manifest.board };
    this.preset = opts.cameraPreset ?? "iso-ortho";
    const presetSpec = CAMERA_PRESETS[this.preset];
    this.camera = presetSpec.projection === "orthographic" ? this.orthoCamera : this.perspCamera;
    const camera = this.camera;
    this.size = { width: Math.max(1, Math.round(opts.boardWidth ?? 4)), height: Math.max(1, Math.round(opts.boardHeight ?? 4)) };
    this.insets = { top: 0, right: 0, bottom: 0, left: 0, ...opts.viewInsets };
    this.fx = { bloom: opts.bloom ?? true, gtao: opts.gtao ?? true, vignette: opts.vignette ?? true };

    // ---- studio rig: the same file drives the Blender reference renders ---------------------------------
    const keyDir = b2t(rig.key.dir[0], rig.key.dir[1], rig.key.dir[2]).normalize();
    const keyColor = new THREE.Color().setRGB(rig.key.color[0], rig.key.color[1], rig.key.color[2]);
    const groundColor = new THREE.Color("#ECE8DC");
    this.rig = { elevation: rig.camera.elevationDeg, azimuth: rig.camera.azimuthDeg, keyDir, camDir: cameraDirection(presetSpec.elevationDeg, presetSpec.azimuthDeg) };

    // ---- renderer -----------------------------------------------------------------------------------
    // (no canvas antialiasing: the scene is drawn into a half-float target and resolved in the composite)
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Khronos PBR Neutral keeps base-colour hue and saturation. The scene is rendered scene-linear; the
    // final composite applies this operator and the sRGB transfer.
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = rig.post?.exposure ?? 1.0;
    renderer.info.autoReset = false; // one frame = several render calls; count them all
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap; // wide, soft studio penumbra
    // Nothing that casts into the shadow map moves on its own (marbles are shaded analytically, moving parts
    // have their own map), so three must not redraw and re-blur it every frame: bakeStatic() refreshes it.
    renderer.shadowMap.autoUpdate = false;
    scene.background = groundColor.clone().multiplyScalar(0.985);
    this.nullCamera.position.set(0, 500, 0); this.nullCamera.updateMatrixWorld();

    // ---- environment: the Cycles-baked softbox studio, shared by every tile ---------------------------
    // One real HDR for everything: metals mirror its softboxes, cards and flags at full strength, dielectrics
    // take it dimmer (their key is the shadowed directional light below, which stands in for the key softbox).
    const env = { diffuse: 0.5, metal: 1.0, ...rig.env };
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envMap = pmrem.fromEquirectangular(assets.hdr).texture;
    pmrem.dispose(); // (its working targets and materials are not needed again)
    scene.environment = this.envMap;
    scene.environmentIntensity = env.diffuse;
    // small mip-mapped cube of the same studio for the marble shader (blurred lookups via mip bias; pre-blurred:
    // box-filtered mips of hard-edged softboxes would show as facets on the ball)
    this.cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    {
      const blurred = new THREE.Scene();
      blurred.background = assets.hdr; blurred.backgroundBlurriness = 0.06;
      new THREE.CubeCamera(0.1, 10, this.cubeRT).update(renderer, blurred);
    }
    assets.hdr.dispose(); // (the PMREM and the cube are what is used from here on)

    const kit = (this.kit = createKit({ micro: assets.micro, keyAngleDeg: rig.key.angleDeg, env: this.envMap, envGain: env, keyDir, look: { ...rig.look } }));

    // ---- lights -------------------------------------------------------------------------------------
    const key = (this.key = new THREE.DirectionalLight(keyColor, rig.key.strength));
    key.castShadow = true;
    key.shadow.blurSamples = 32; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.004;
    scene.add(key, key.target, this.fxLight, this.shuttleLight);

    // ---- post-processing ----------------------------------------------------------------------------
    // Scene-linear half-float all the way to the last pass, so an LED at radiance 6 is still 6 when the
    // bloom reads it.
    const post = rig.post ?? {};
    const gtaoSettings: GtaoSettings = { ...GTAO_DEFAULTS, ...post.gtao, denoise: { ...GTAO_DEFAULTS.denoise, ...post.gtao?.denoise } };
    this.sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
    this.quad = new QuadDrawer(renderer);
    this.gtao = new GtaoBaker(scene, camera, gtaoSettings, () => this.excluded);
    this.bloom = new BloomPyramid(this.sceneRT.texture, { ...BLOOM_DEFAULTS, ...post.bloom });
    this.bloom.enabled = this.fx.bloom;
    this.finish = createFinalMaterial(this.sceneRT.texture, this.gtao.aoTexture, { ...VIGNETTE_DEFAULTS, ...post.vignette }, this.fx.vignette);
    this.movers = new MoverShadow(kit.movers);

    // ---- the table, the boards, the tiles ----------------------------------------------------------------
    this.ground = new Ground(kit, groundColor, -manifest.board.thickness);
    this.boards = new ProceduralBoards(kit, manifest.board, presetSpec.elevationDeg, presetSpec.azimuthDeg);
    this.library = new TileLibrary(assets.tiles, assets.contacts, kit, { map: this.envMap, metal: env.metal }, keyDir);
    this.tilesGroup.name = "Tiles";
    this.batcher = new StaticBatcher(this.tilesGroup, this.excluded);
    this.bolts = new LockBolts(kit);
    this.welds = new WeldBridges(kit, this.spec);
    scene.add(...this.ground.objects, this.boards.group, this.tilesGroup, this.bolts.group, this.welds.group);

    // ---- marbles ------------------------------------------------------------------------------------------
    this.glowTexture = createGlowTexture();
    this.streakTexture = createStreakTexture();
    this.ringTexture = createRingTexture();
    const boxes = (rig.studio ?? rig.tent)?.softboxes ?? []; // the panels baked into the HDR
    const keyCard = boxes.find((c) => c.name.startsWith("key softbox")), fillCard = boxes.find((c) => c.name.startsWith("fill"));
    const cardDir = (card: { dir: readonly [number, number, number] } | undefined): THREE.Vector3 => (card ? b2t(card.dir[0], card.dir[1], card.dir[2]) : b2t(rig.key.dir[0], rig.key.dir[1], rig.key.dir[2]));
    this.marbles = new MarblePool({ spec: this.spec, kit, envCube: this.cubeRT.texture, lightDir: cardDir(keyCard), fillDir: cardDir(fillCard), lightColor: keyColor, viewDir: this.rig.camDir, glowTexture: this.glowTexture });
    this.marbles.setOrtho(presetSpec.projection === "orthographic");
    this.marbles.seatShade = this.fx.gtao;
    scene.add(this.marbles.group, this.marbles.decals.shade, this.marbles.decals.pool);
    for (const o of this.marbles.excluded) this.excluded.add(o);
    this.marbles.decals.uniforms.uPlaneY.value = this.spec.slateTopZ + 0.012;

    this.controllerContext = { spec: this.spec, camera, viewDir: this.viewDir, keyXZ: new THREE.Vector2(keyDir.x, keyDir.z).normalize(), glowTexture: this.glowTexture, streakTexture: this.streakTexture, ringTexture: this.ringTexture };

    // ---- combat fx (board shield barriers + cross-lane elevated laser lances) ---------------------------
    this.combatFx = new CombatFxLayer(this.glowTexture, this.streakTexture);
    scene.add(this.combatFx.group);
    for (const o of this.combatFx.excluded) this.excluded.add(o);

    // ---- rival shift fx (3D lift/drop/spin choreography + violet-amber change highlights) ---------------
    this.shiftFx = new ShiftFxLayer(this.library);
    scene.add(this.shiftFx.group);
    this.excluded.add(this.shiftFx.group);

    // ---- diegetic tabletop HP gauge bars (along East edge of both slabs, 0 toward center) ---------------
    this.hpBars = new HpBarsLayer(manifest.board.thickness, this.envMap);
    scene.add(this.hpBars.group);
    this.excluded.add(this.hpBars.group);

    // ---- ghost ------------------------------------------------------------------------------------------
    this.ghost = new GhostLayer(this.library, keyDir);
    scene.add(this.ghost.group);
    this.excluded.add(this.ghost.group);

    // ---- offscreen studio 3D thumbnails for the Parts Bin -----------------------------------------------
    this.thumbs = new PieceThumbnailRenderer(renderer, this.library, this.quad, this.spec, this.envMap, keyDir, keyColor, rig.key.strength);

    // ---- camera -------------------------------------------------------------------------------------------
    this.touchAction = canvas.style.touchAction;
    const onPointerDown = (e: PointerEvent): void => this.onPointerDown(e);
    // (capture: this runs before the controls' own listener on the same canvas, whichever was added first)
    canvas.addEventListener("pointerdown", onPointerDown, { capture: true });
    this.unlisten.push(() => canvas.removeEventListener("pointerdown", onPointerDown, { capture: true }));
    this.controls = this.createControls();

    const onLost = (e: Event): void => { e.preventDefault(); this.contextLost = true; };
    const onRestored = (): void => {
      // every cached buffer is gone with the context
      this.contextLost = false;
      this.stale.shadow = this.stale.ao = this.stale.snap = true;
      this.movers.invalidate(); this.applyBoardSize(); this.settleCamera(); this.invalidate();
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    this.unlisten.push(() => { canvas.removeEventListener("webglcontextlost", onLost); canvas.removeEventListener("webglcontextrestored", onRestored); });

    this.applyBoardSize();
    this.resize(opts.width ?? canvas.clientWidth, opts.height ?? canvas.clientHeight);
    this.snapCamera();
    this.settleCamera();
  }

  // ---------------------------------------------------------------------------------------------
  // board
  // ---------------------------------------------------------------------------------------------

  setBoardSize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
    if (w === this.size.width && h === this.size.height) return;
    this.size = { width: w, height: h };
    this.applyBoardSize();
    // tiles stand on cells: every placement moves with its grid
    const tiles = [...this.placements.values()].map((p) => p.tile);
    this.syncTiles([]);
    this.syncTiles(tiles);
    this.applyGhost();
    this.applyFraming();
    if (!this.orbitEnabled && !this.shiftOrbit) { this.returning = false; this.snapCamera(); }
    this.settleCamera();
    this.invalidate();
  }

  getBoardSize(): BoardSize {
    return { ...this.size };
  }

  /** Slabs, ground, the key's frustum, the movers' map and the marbles' grid, all sized from the grid. */
  private applyBoardSize(): void {
    const { size, spec, rig, key } = this;
    for (const o of this.boards.lines) this.excluded.delete(o);
    this.boards.build(size);
    for (const o of this.boards.lines) this.excluded.add(o);
    const { halfX, halfZ } = dualBoardHalfExtents(size);
    this.ground.setRect(halfX, halfZ);
    this.combatFx.setBoardSize(size);
    this.shiftFx.setBoardSize(size);
    this.hpBars.setBoardSize(size);
    this.marbles.decals.setArea(0, 0, Math.max(halfX, halfZ) + 0.3); // the grid in which metals find the marbles near them

    // The shadow frustum follows the boards. Texel density is kept that of the prototype's views (or what a
    // 4096 map allows), so the VSM penumbra has the same width in world units; the blur radius is in texels.
    const f = shadowFrustum(size, spec.board, rig.keyDir);
    if (key.shadow.mapSize.x !== f.mapWidth || key.shadow.mapSize.y !== f.mapHeight) {
      key.shadow.dispose(); key.shadow.map = null;
      (key.shadow as unknown as { mapPass: unknown }).mapPass = null;
      key.shadow.mapSize.set(f.mapWidth, f.mapHeight);
    }
    key.shadow.radius = f.radius;
    key.target.position.copy(f.centre);
    key.position.copy(f.centre).addScaledVector(rig.keyDir, LIGHT_DISTANCE);
    key.target.updateMatrixWorld(); key.updateMatrixWorld();
    // (depth range: the prototype's 1 .. 16, wider only if a very large board asks for it)
    const depth = Math.abs(rig.keyDir.x) * halfX + Math.abs(rig.keyDir.z) * halfZ + 1;
    Object.assign(key.shadow.camera, { left: -f.halfX, right: f.halfX, top: f.halfY, bottom: -f.halfY, near: Math.max(0.1, Math.min(1, LIGHT_DISTANCE - depth)), far: Math.max(16, LIGHT_DISTANCE + depth) });
    key.shadow.camera.updateProjectionMatrix();
    // the movers' map: the same frustum, 12 mm a texel where 512 px allow it
    this.movers.setFrustum(f.halfX, f.halfY, f.centre, rig.keyDir);
    this.stale.shadow = this.stale.ao = this.stale.snap = true;
  }

  // ---------------------------------------------------------------------------------------------
  // tiles
  // ---------------------------------------------------------------------------------------------

  syncTiles(tiles: readonly PlacedTile3D[]): void {
    let layout = false, look = false, released = false;
    const touch = (): void => { if (!released) { this.batcher.release(); released = true; } };
    const seen = new Set<string>();
    for (const tile of tiles) {
      if (seen.has(tile.id)) continue; // (a repeated id: the first one stands)
      seen.add(tile.id);
      const p = this.placements.get(tile.id);
      if (p && samePose(p.tile, tile)) {
        if (!!p.tile.locked !== !!tile.locked) layout = true;
        if (p.inst.dimmed !== !!tile.dimmed) { touch(); this.library.setDimmed(p.inst, !!tile.dimmed); look = true; }
        p.tile = tile;
        continue;
      }
      touch();
      if (p) this.removePlacement(p);
      this.addPlacement(tile);
      layout = true;
    }
    for (const [id, p] of this.placements) {
      if (seen.has(id)) continue;
      touch(); this.removePlacement(p); layout = true;
    }
    if (!layout && !look) return;
    if (released) this.batcher.rebuild([...this.placements.values()].map((p) => p.inst));
    if (layout) {
      // Casters changed: the one time the key's shadow map and the GTAO buffer are rebuilt for the board.
      this.occupied.clear();
      this.moverParts = [];
      const locked: [number, number, number, number][] = [];
      const weldedGroups = new Map<string, { side: BoardSide; tileId: string; x: number; y: number }[]>();
      for (const p of this.placements.values()) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const c of p.cells) {
          this.occupied.set(cellKey(p.tile.side, c.x, c.y), p.tile.id);
          const w = cellToWorld(this.size, p.tile.side, c.x, c.y);
          x0 = Math.min(x0, w.x - 0.5); x1 = Math.max(x1, w.x + 0.5); z0 = Math.min(z0, w.z - 0.5); z1 = Math.max(z1, w.z + 0.5);
          if (p.tile.groupId) {
            let list = weldedGroups.get(p.tile.groupId);
            if (!list) weldedGroups.set(p.tile.groupId, (list = []));
            list.push({ side: p.tile.side, tileId: p.tile.id, x: c.x, y: c.y });
          }
        }
        if (p.tile.locked) locked.push([x0, x1, z0, z1]);
        for (const part of p.inst.solid) this.moverParts.push(part);
      }
      // Build ceramic weld bridges ONLY across internal seams between distinct sibling tiles of a welded piece
      // (native multi-cell hero models like Resonator/Shuttle share one tileId so they never get synthetic bridges).
      const weldSeams: WeldSeam[] = [];
      for (const list of weldedGroups.values()) {
        if (list.length < 2) continue;
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const a = list[i], b = list[j];
            if (a.tileId === b.tileId || a.side !== b.side) continue;
            const dx = b.x - a.x, dy = b.y - a.y;
            if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
            const wa = cellToWorld(this.size, a.side, a.x, a.y);
            const wb = cellToWorld(this.size, b.side, b.x, b.y);
            weldSeams.push({ x: (wa.x + wb.x) * 0.5, z: (wa.z + wb.z) * 0.5, orientation: dx !== 0 ? "horizontal" : "vertical" });
          }
        }
      }
      this.bolts.set(locked, this.spec.trayH);
      this.welds.set(weldSeams);
      this.movers.invalidate();
      this.stale.shadow = this.stale.ao = true;
      this.mechDirty = true;
      this.applyGhost(); // (the hovered cell's frame sits on the tile, if there is one now)
    }
    this.invalidate();
  }

  private addPlacement(tile: PlacedTile3D): void {
    const inst = this.library.instantiate(tile.assetId), root = inst.root, q = normalizeQuarterTurns(tile.quarterTurnsCCW);
    const at = cellToWorld(this.size, tile.side, tile.x, tile.y);
    // pose: mirror east <-> west in the tile's own frame, THEN the turn. A mirrored root has a world matrix of
    // negative determinant: three flips the front face for it, so culling and shading stay right.
    root.position.set(at.x, 0, at.z);
    root.rotation.y = (q * Math.PI) / 2;
    root.scale.x = tile.flipped ? -1 : 1;
    inst.flipped = !!tile.flipped;
    this.tilesGroup.add(root);
    root.updateMatrixWorld(true);
    const ctl = createController(inst, this.controllerContext);
    if (tile.dimmed) this.library.setDimmed(inst, true);
    for (const o of inst.excluded) this.excluded.add(o);
    const cells = tileFootprintCells({ x: tile.x, y: tile.y, quarterTurnsCCW: q, flipped: tile.flipped }, inst.entry.meta.cells);
    this.placements.set(tile.id, { tile, inst, ctl, state: undefined, cells });
  }

  private removePlacement(p: Placement): void {
    for (const o of p.inst.excluded) this.excluded.delete(o);
    this.library.release(p.inst);
    this.placements.delete(p.tile.id);
  }

  syncMechanisms(states: ReadonlyMap<string, TileMechanismState>): void {
    for (const [id, p] of this.placements) if (p.ctl) p.state = states.get(id);
    this.mechDirty = true;
    this.invalidate();
  }

  /** Poses the mechanisms (all of them, or only those that face the camera) and the two shared lights. */
  private applyMechanisms(all: boolean): void {
    let flash = 0, flashAt: Placement | null = null, lamp: Placement | null = null, lampLevel = -1;
    for (const p of this.placements.values()) {
      const ctl = p.ctl;
      if (!ctl) continue;
      if (all || ctl.viewDependent) ctl.apply(p.state);
      if (ctl.flash > flash && ctl.muzzle) { flash = ctl.flash; flashAt = p; }
      if (ctl.lamp && (ctl.lampLevel ?? 0) > lampLevel) { lamp = p; lampLevel = ctl.lampLevel ?? 0; }
      // a glow that is off is not drawn at all (a board has dozens of them, most of them dark at any one time)
      for (const s of p.inst.sprites) s.visible = s.material.opacity > 0.003;
    }
    // muzzle / splitter flash light (never shared with the Shuttle, so cannon shots cannot blink its tunnel)
    this.fxLight.intensity = 0.55 * flash;
    if (flashAt?.ctl?.muzzle) this.fxLight.position.copy(flashAt.ctl.muzzle).addScaledVector(flashAt.ctl.dir ?? this.tmp.v.set(0, 1, 0), 0.06).applyMatrix4(flashAt.inst.root.matrixWorld);
    if (lamp?.ctl?.lamp) {
      // the strips light the track and the orb under the carriage: its own small emerald point light in the tunnel
      if (lamp.ctl.tint) this.shuttleLight.color.copy(lamp.ctl.tint);
      this.shuttleLight.intensity = 0.10 + 0.50 * Math.max(lampLevel, 0);
      this.shuttleLight.position.copy(lamp.ctl.lamp).applyMatrix4(lamp.inst.root.matrixWorld);
    } else this.shuttleLight.intensity = 0;
  }

  // ---------------------------------------------------------------------------------------------
  // orbs, ghost
  // ---------------------------------------------------------------------------------------------

  syncOrbs(orbs: readonly Orb3D[]): void {
    this.marbles.sync(orbs, this.size);
    this.invalidate();
  }

  syncCombatFx(fx: CombatFx3D): void {
    this.camera.getWorldDirection(this.viewDir).negate();
    this.combatFx.sync(fx, this.viewDir);
    this.invalidate();
  }

  syncShiftFx(fx: ShiftFx3D): void {
    if (this.shiftFx.sync(fx)) this.invalidate();
  }

  syncHpBars(hp: HpBars3D): void {
    if (this.hpBars.sync(hp)) this.invalidate();
  }

  setGhost(ghost: Ghost3D | null): void {
    this.ghostState = ghost;
    this.applyGhost();
    this.invalidate();
  }

  private applyGhost(): void {
    const g = this.ghostState, layer = this.ghost;
    if (!g) { layer.setTiles([]); layer.setFrames([]); layer.setPortArrows([]); return; }
    layer.setValid(g.valid);
    const tileList = g.tiles ?? (g.tile ? [g.tile] : []);
    if (tileList.length > 0) {
      const entries = tileList.map((t) => {
        const at = cellToWorld(this.size, t.side ?? "player", t.x, t.y);
        const m = new THREE.Matrix4().makeRotationY((normalizeQuarterTurns(t.quarterTurnsCCW) * Math.PI) / 2);
        if (t.flipped) m.scale(this.tmp.v.set(-1, 1, 1));
        m.setPosition(at.x, GHOST_LIFT, at.z);
        return { type: t.assetId, matrix: m };
      });
      layer.setTiles(entries);
    } else layer.setTiles([]);

    const hoverList = g.hoverCells ?? (g.hoverCell ? [g.hoverCell] : []);
    const anyOccupied = hoverList.some((h) => this.occupied.has(cellKey(h.side ?? "player", h.x, h.y)));
    const frameY = anyOccupied && tileList.length === 0 ? this.spec.trayH + GHOST_LIFT : GHOST_LIFT;
    if (hoverList.length > 0) {
      layer.setFrames(hoverList.map((h) => {
        const side = h.side ?? "player";
        const at = cellToWorld(this.size, side, h.x, h.y);
        return { gx: h.x, gy: h.y, x: at.x, y: frameY, z: at.z };
      }));
    } else layer.setFrames([]);

    const arrows = g.portArrows ?? [];
    if (arrows.length > 0) {
      layer.setPortArrows(arrows.map((a) => {
        const at = cellToWorld(this.size, a.side ?? "player", a.x, a.y);
        return { x: at.x, y: frameY, z: at.z, dir: a.dir, role: a.role };
      }));
    } else layer.setPortArrows([]);
  }

  // ---------------------------------------------------------------------------------------------
  // camera
  // ---------------------------------------------------------------------------------------------

  setOrbitEnabled(enabled: boolean): void {
    if (this.orbitEnabled === enabled) return;
    this.orbitEnabled = enabled;
    this.controls.enabled = enabled || this.shiftOrbit;
    this.canvas.style.touchAction = enabled ? "none" : this.touchAction;
    if (enabled) { this.returning = false; this.controls.target.copy(this.home.target); this.controls.update(); }
    else if (!this.shiftOrbit) this.returning = true; // inspection over: the camera glides home
    this.invalidate();
  }

  isOrbitEnabled(): boolean {
    return this.orbitEnabled;
  }

  resetCamera(): void {
    this.returning = true;
    this.invalidate();
  }

  private createControls(): OrbitControls {
    const controls = new OrbitControls(this.camera, this.canvas);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minZoom = 0.5; controls.maxZoom = 8;
    controls.minDistance = 4; controls.maxDistance = 240;
    controls.enabled = this.orbitEnabled || this.shiftOrbit;
    this.canvas.style.touchAction = this.orbitEnabled ? "none" : this.touchAction;
    controls.addEventListener("start", () => { this.returning = false; this.invalidate(); });
    controls.addEventListener("change", () => { if (!this.inFrame) this.invalidate(); });
    controls.addEventListener("end", () => {
      if (!this.shiftOrbit) return;
      this.shiftOrbit = false;
      controls.enabled = this.orbitEnabled;
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      if (!this.orbitEnabled) this.returning = true;
      this.invalidate();
    });
    return controls;
  }

  setCameraPreset(preset: CameraPresetId): void {
    if (this.preset === preset) return;
    this.preset = preset;
    this.fovOverride = null;
    const ps = CAMERA_PRESETS[preset];
    const isOrtho = ps.projection === "orthographic";
    this.camera = isOrtho ? this.orthoCamera : this.perspCamera;
    this.controllerContext.camera = this.camera;
    this.gtao.setCamera(this.camera);
    this.marbles.setOrtho(isOrtho);
    this.boards.setCameraAngles(ps.elevationDeg, ps.azimuthDeg);
    for (const o of this.boards.lines) this.excluded.delete(o);
    this.boards.build(this.size);
    for (const o of this.boards.lines) this.excluded.add(o);
    this.controls.dispose();
    this.controls = this.createControls();
    this.applyFraming();
    this.returning = false;
    this.snapCamera();
    this.settleCamera();
    this.stale.ao = this.stale.snap = true;
    this.invalidate();
  }

  getCameraPreset(): CameraPresetId {
    return this.preset;
  }

  setFov(fovDeg: number): void {
    const clamped = THREE.MathUtils.clamp(fovDeg, 4, 60);
    this.fovOverride = clamped;
    if (!(this.camera instanceof THREE.PerspectiveCamera)) return;
    const oldFov = this.camera.fov;
    if (Math.abs(oldFov - clamped) < 1e-3) return;
    if (this.orbitEnabled || this.shiftOrbit) {
      // Dolly-zoom along the current orbit ray so the user keeps their exact angle & screen framing.
      const scale = Math.tan(THREE.MathUtils.degToRad(oldFov) / 2) / Math.tan(THREE.MathUtils.degToRad(clamped) / 2);
      const off = this.tmp.v.copy(this.camera.position).sub(this.controls.target);
      const newDist = THREE.MathUtils.clamp(off.length() * scale, this.controls.minDistance, this.controls.maxDistance);
      off.normalize().multiplyScalar(newDist);
      this.camera.position.copy(this.controls.target).add(off);
      this.camera.fov = clamped;
      this.camera.near = Math.max(0.5, newDist - 12);
      this.camera.far = Math.max(45, newDist + 55);
      this.camera.updateProjectionMatrix();
      this.controls.update();
      this.applyFraming();
      // Keep the user's inspected camera pose instead of snapping home:
      this.camera.fov = clamped;
      this.camera.near = Math.max(0.5, newDist - 12);
      this.camera.far = Math.max(45, newDist + 55);
      this.camera.updateProjectionMatrix();
    } else {
      this.applyFraming();
      this.returning = false;
      this.snapCamera();
    }
    this.settleCamera();
    this.stale.ao = this.stale.snap = true;
    this.invalidate();
  }

  getCameraReadout(): CameraReadout {
    const cam = this.camera;
    const off = this.tmp.v.copy(cam.position).sub(this.controls.target);
    const distance = off.length();
    const horiz = Math.hypot(off.x, off.z);
    const elevationDeg = THREE.MathUtils.radToDeg(Math.atan2(off.y, horiz));
    const azimuthDeg = THREE.MathUtils.radToDeg(Math.atan2(off.x, off.z));
    const isPersp = cam instanceof THREE.PerspectiveCamera;
    return {
      projection: isPersp ? "perspective" : "orthographic",
      azimuthDeg,
      elevationDeg,
      fovDeg: isPersp ? cam.fov : null,
      distance,
      zoom: cam.zoom,
    };
  }

  setViewInsets(insets: ViewInsets | null): void {
    this.insets = { top: 0, right: 0, bottom: 0, left: 0, ...insets };
    this.applyFraming();
    this.settleCamera();
    this.invalidate();
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.disposed) return;
    const controls = this.controls;
    if (!this.orbitEnabled && !this.shiftOrbit && (this.opts.shiftDragOrbit ?? true) && e.shiftKey && e.button === 0) {
      // Inspect orbit: Shift + drag. (The controls pan on Shift + their rotate button and rotate on Shift +
      // their pan button: the left button is their pan button for the length of this drag.)
      this.shiftOrbit = true; this.returning = false;
      controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
      controls.target.copy(this.home.target);
      controls.enabled = true;
    } else if (this.orbitEnabled) {
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      this.returning = false;
    }
  }

  /** The frame that holds both boards, whatever the canvas' shape, in what the insets leave free. */
  private applyFraming(): void {
    const { size, spec } = this;
    const ps = CAMERA_PRESETS[this.preset];
    const W = Math.max(1, this.cssWidth), H = Math.max(1, this.cssHeight);
    if (ps.projection === "perspective") {
      const fov = this.fovOverride ?? ps.fovDeg ?? 34;
      const f = framePerspectiveDualBoard(size, spec.board, ps.elevationDeg, ps.azimuthDeg, fov, W, H, this.insets);
      this.perspCamera.fov = fov;
      this.perspCamera.aspect = W / H;
      this.perspCamera.near = f.near;
      this.perspCamera.far = f.far;
      this.perspCamera.updateProjectionMatrix();
      this.home.target.copy(f.target);
      this.home.iso.copy(f.position);
    } else {
      const frame = frameDualBoard(size, spec.board, ps.elevationDeg, ps.azimuthDeg);
      const f = fitOrthoFrustum(frame.fitWidth, frame.fitHeight, W, H, this.insets);
      this.orthoCamera.left = f.left; this.orthoCamera.right = f.right;
      this.orthoCamera.top = f.top; this.orthoCamera.bottom = f.bottom;
      const el = THREE.MathUtils.degToRad(ps.elevationDeg), reach = (0.5 * (f.top - f.bottom)) / Math.max(Math.tan(el), 0.2) + 2;
      this.orthoCamera.near = Math.max(0.5, Math.min(CAMERA_NEAR, CAMERA_DISTANCE - reach));
      this.orthoCamera.far = Math.max(CAMERA_FAR, CAMERA_DISTANCE + reach);
      this.orthoCamera.updateProjectionMatrix();
      this.home.target.copy(frame.target);
      this.home.iso.copy(frame.target).addScaledVector(cameraDirection(ps.elevationDeg, ps.azimuthDeg), CAMERA_DISTANCE);
    }
    this.viewChanged = true;
  }

  private snapCamera(): void {
    const { camera, controls, home } = this;
    camera.position.copy(home.iso); camera.zoom = 1; camera.updateProjectionMatrix();
    controls.target.copy(home.target); camera.lookAt(home.target);
  }

  // Has the camera left the pose it was last seen in? With a tolerance of about a twentieth of a pixel:
  // OrbitControls' damping keeps nudging the camera by ever smaller steps for seconds after a drag. Once
  // the camera has settled and the AO has been traced, the tolerance is four times wider (`slack`), so
  // the last few of those steps cannot fade the AO out and back in again.
  private cameraMoved(slack: number): boolean {
    const { camera, camSeen } = this;
    camera.updateMatrixWorld();
    const a = camera.matrixWorld.elements, b = camera.projectionMatrix.elements;
    let moved = false;
    for (let i = 0; i < 16 && !moved; i++) moved = Math.abs(camSeen[i] - a[i]) > slack * (i >= 12 ? 1e-4 : 1e-5) || Math.abs(camSeen[16 + i] - b[i]) > slack * 1e-6;
    if (moved) { camSeen.set(a, 0); camSeen.set(b, 16); }
    return moved;
  }

  /** A cut, not a move (board size, resize): take the pose as it is, the next frame rebuilds at once. */
  private settleCamera(): void {
    this.cameraMoved(0);
    this.camStill = Infinity;
    this.stale.ao = true;
    this.viewChanged = true;
  }

  // ---------------------------------------------------------------------------------------------
  // picking, projection
  // ---------------------------------------------------------------------------------------------

  pickCell(clientX: number, clientY: number): PickedCell | null {
    const rect = this.canvas.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return null;
    const { camera, size, raycaster } = this;
    camera.updateMatrixWorld();
    const ndc = this.tmp.buf.set(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
    raycaster.setFromCamera(ndc, camera);
    const { origin, direction: dir } = raycaster.ray;
    if (Math.abs(dir.y) < 1e-6) return null;
    // a tile's tray stands above the board: the cell under the pointer is the one whose TOP is there, if a
    // tile stands on it; the bare board otherwise
    for (const planeY of [this.spec.trayH, 0]) {
      const t = (planeY - origin.y) / dir.y, hit = worldToCell(size, origin.x + dir.x * t, origin.z + dir.z * t);
      if (hit && (planeY === 0 || this.occupied.has(cellKey(hit.side, hit.x, hit.y)))) return { side: hit.side, x: hit.x, y: hit.y };
    }
    return null;
  }

  projectWorldToScreen(worldX: number, worldY: number, worldZ: number): ScreenPoint {
    const { camera } = this, v = this.tmp.v;
    camera.updateMatrixWorld();
    v.set(worldX, worldY, worldZ).project(camera);
    return { x: ((v.x + 1) / 2) * this.cssWidth, y: ((1 - v.y) / 2) * this.cssHeight, visible: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && Math.abs(v.z) <= 1 };
  }

  projectCellToScreen(side: BoardSide, x: number, y: number, localX = 0, localY = 0, worldY = 0): ScreenPoint {
    const p = cellToWorld(this.size, side, x, y, localX, localY, worldY);
    return this.projectWorldToScreen(p.x, p.y, p.z);
  }

  getSpec(): Board3DSpec {
    return this.spec;
  }

  getTileMeta<K extends TileAssetId>(assetId: K): TileMeta<K> {
    return this.library.get(assetId).meta as unknown as TileMeta<K>;
  }

  renderPieceThumbnail(tiles: readonly GhostTile3D[], cacheKey: string): string | null {
    if (this.disposed || this.contextLost) return null;
    return this.thumbs.render(tiles, cacheKey);
  }

  // ---------------------------------------------------------------------------------------------
  // size
  // ---------------------------------------------------------------------------------------------

  resize(width: number, height: number): void {
    const { renderer, opts } = this;
    this.cssWidth = Math.max(0, Math.floor(width)); this.cssHeight = Math.max(0, Math.floor(height));
    const display = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    const pr = (this.pixelRatio = opts.pixelRatio ?? +Math.min(display, opts.maxPixelRatio ?? 2).toFixed(3));
    // Edges. At 2x the scene target is 4x the pixels and multisampling it is the frame's largest cost: FXAA
    // in the composite does the job there. At 1x a 4x multisampled target is cheap and sharper.
    const want = opts.antialias ?? "auto", retina = pr >= 1.5;
    const aa = (this.antialias = want === "auto" ? (retina ? "fxaa" : "msaa") : want);
    const samples = aa === "msaa" ? (retina ? 2 : 4) : 0;
    renderer.setPixelRatio(pr);
    renderer.setSize(Math.max(1, this.cssWidth), Math.max(1, this.cssHeight), false);
    const buf = renderer.getDrawingBufferSize(this.tmp.buf);
    if (this.sceneRT.samples !== samples) { this.sceneRT.samples = samples; this.sceneRT.dispose(); } // (a window dragged to another display)
    this.sceneRT.setSize(buf.x, buf.y);
    // the AO is traced at half the frame on a 2x display (it is a soft, low-frequency signal)
    const aoScale = retina ? 0.5 : 1;
    this.gtao.setSize(Math.max(1, Math.round(buf.x * aoScale)), Math.max(1, Math.round(buf.y * aoScale)), pr * aoScale);
    this.bloom.setSize(buf.x, buf.y); // (a quarter of the frame, whatever its size)
    const u = this.finish.uniforms;
    u.uPx.value.set(1 / buf.x, 1 / buf.y); u.uFxaa.value = aa === "fxaa" ? 1 : 0;
    u.tAO.value = this.gtao.aoTexture; u.tBloom.value = this.bloom.texture; u.uBloomUv.value.copy(this.bloom.uvScale);
    this.stale.ao = this.stale.snap = true; // new buffers: the cached AO is gone
    this.applyFraming();
    this.settleCamera();
    this.invalidate();
  }

  // ---------------------------------------------------------------------------------------------
  // frames
  // ---------------------------------------------------------------------------------------------

  invalidate(): void {
    this.dirty = true;
    if (this.opts.autoRender ?? true) this.schedule();
  }

  renderIfDirty(): boolean {
    const { drawn, more } = this.frame(typeof performance === "undefined" ? Date.now() : performance.now());
    if (more) this.schedule(); // (the engine's own motion: the host need not spin a loop for it)
    return drawn;
  }

  private schedule(): void {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame((now) => {
      this.raf = 0;
      if (this.frame(now).more) this.schedule();
    });
  }

  // ---- static bake: the key's shadow map + the GTAO buffer ---------------------------------------------
  // Both are a function of the static scene (boards, tiles) and, for the AO, of the camera. Neither depends
  // on the simulation, so neither is redrawn while it runs:
  //   shadow map   every caster that never moves. Marbles and moving parts are hidden for the draw (with VSM
  //                a receiver is drawn into the map too, so hiding is the only way to keep them out)
  //   GTAO         the same static geometry
  // What moves is grounded by other means: marbles analytically, parts by the movers' map.
  private bakeStatic(shadow: boolean, ao: boolean): void {
    const { renderer, scene, gtao } = this;
    if (shadow) { // one throwaway draw of the scene, just for three's shadow pass
      renderer.shadowMap.needsUpdate = true;
      gtao.hideExcluded(); // (sprites, decals, marbles and moving parts out)
      scene.overrideMaterial = this.nullMaterial;
      renderer.setRenderTarget(this.tiny); renderer.render(scene, this.nullCamera);
      scene.overrideMaterial = null;
      gtao.restore();
      this.counters.shadowBakes++;
    }
    renderer.shadowMap.needsUpdate = false;
    if (ao) { gtao.bake(renderer); this.counters.aoBakes++; } // depth + normals, AO trace, denoise
  }

  private frame(now: number, force = false): { drawn: boolean; more: boolean } {
    if (this.disposed || this.contextLost || this.cssWidth < 1 || this.cssHeight < 1) return { drawn: false, more: false };
    const { camera, controls, stale, renderer, scene, marbles } = this;
    // (a frame after a rest: the time spent idle is not a time step)
    const dt = this.wasIdle ? 1 / 60 : Math.min(Math.max((now - this.lastFrame) / 1000, 0), 0.1);
    this.lastFrame = now; this.wasIdle = false;

    if (this.returning) {
      const k = 1 - Math.exp(-dt * RETURN_RATE), home = this.home;
      camera.position.lerp(home.iso, k); controls.target.lerp(home.target, k);
      camera.zoom = THREE.MathUtils.lerp(camera.zoom, 1, k);
      camera.updateProjectionMatrix();
      camera.lookAt(controls.target);
      if (camera.position.distanceTo(home.iso) < 1e-3 && controls.target.distanceTo(home.target) < 1e-3 && Math.abs(camera.zoom - 1) < 1e-3) { this.snapCamera(); this.returning = false; }
    } else if (controls.enabled) {
      this.inFrame = true;
      controls.update();
      if (camera instanceof THREE.PerspectiveCamera) {
        const dist = camera.position.distanceTo(controls.target);
        const wantNear = Math.max(0.5, dist - 14);
        const wantFar = Math.max(60, dist + 60);
        if (Math.abs(camera.near - wantNear) > 0.25 || Math.abs(camera.far - wantFar) > 1.0) {
          camera.near = wantNear;
          camera.far = wantFar;
          camera.updateProjectionMatrix();
        }
      }
      this.inFrame = false;
    }

    let camMoved = false;
    if (this.cameraMoved(this.camStill >= MOTION.settle ? 4 : 1)) { stale.ao = true; this.camStill = 0; camMoved = this.viewChanged = true; }
    else this.camStill += dt;
    // In motion nothing static is rebuilt: the GTAO waits (a screen-space buffer traced for another pose
    // would swim, so the composite fades it out). A forced frame is always complete.
    const inMotion = !force && this.camStill < MOTION.settle;

    const wantAO = this.fx.gtao;
    const needShadow = stale.shadow;
    const needAO = wantAO && stale.ao && !inMotion;
    const aoStale = wantAO && stale.ao && !needAO;
    const fadeTo = aoStale ? 0 : 1;

    // Render on demand: nothing moving, nothing dirty -> the canvas already shows this frame.
    if (!force && !inMotion && !this.returning && !needShadow && !needAO && !this.dirty && this.fade === fadeTo) {
      this.counters.skipped++; this.wasIdle = true;
      return { drawn: false, more: false };
    }
    this.dirty = false;
    if (force || stale.snap) this.fade = fadeTo;
    else this.fade = fadeTo ? Math.min(1, this.fade + dt / MOTION.fadeIn) : Math.max(0, this.fade - dt / MOTION.fadeOut);
    if (!aoStale) stale.snap = false;

    camera.getWorldDirection(this.viewDir).negate();
    if (this.mechDirty || camMoved) this.applyMechanisms(this.mechDirty);
    if (camMoved) this.combatFx.updateView(this.viewDir);
    this.mechDirty = false;
    marbles.setViewDir(this.viewDir);
    renderer.info.reset();
    if (needShadow || needAO) this.bakeStatic(needShadow, needAO);
    if (needShadow) stale.shadow = false;
    if (needAO) stale.ao = false;

    // what moved: the parts' own shadow map, if one of them is somewhere else than when it was last drawn
    this.movers.draw(renderer, scene, this.moverParts, this.quad);
    this.ground.probe(renderer, scene, camera, [marbles.decals.shade, marbles.decals.pool, this.combatFx.group, this.ghost.group]); // (only when the camera has turned)
    {
      // the marbles' decals read the static depth + normals of the GTAO bake, when it is of this very picture
      const u = marbles.decals.uniforms;
      u.tDepth.value = this.gtao.depthTexture; u.tNormal.value = this.gtao.normalTexture;
      u.uHasDepth.value = wantAO && !aoStale && this.counters.aoBakes > 0 && u.tDepth.value ? 1 : 0;
      u.uRes.value.set(this.sceneRT.width, this.sceneRT.height);
      u.uInvProj.value.copy(camera.projectionMatrixInverse); u.uCamWorld.value.copy(camera.matrixWorld);
      u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      camera.getWorldDirection(u.uCamDir.value);
    }
    // the frame: scene -> bloom (small) -> one composite to the canvas
    renderer.setRenderTarget(this.sceneRT); renderer.render(scene, camera);
    if (this.bloom.enabled) this.bloom.render(this.quad);
    const f = this.finish.uniforms;
    f.uAO.value = wantAO ? this.gtao.intensity * this.fade : 0; f.uBloom.value = this.bloom.enabled ? 1 : 0;
    this.quad.draw(this.finish.material, null);

    this.counters.calls = renderer.info.render.calls; this.counters.triangles = renderer.info.render.triangles;
    this.counters.drawn++;
    if (this.viewChanged) { this.viewChanged = false; this.opts.onViewChange?.(); }
    const more = inMotion || this.returning || this.fade !== fadeTo || aoStale || this.dirty;
    this.wasIdle = !more;
    return { drawn: true, more };
  }

  getStats(): Board3DStats {
    const c = this.counters, shadow = this.key.shadow.mapSize;
    return {
      framesDrawn: c.drawn, framesSkipped: c.skipped, shadowBakes: c.shadowBakes, aoBakes: c.aoBakes, moverDraws: this.movers.draws, groundProbes: this.ground.probes,
      drawCalls: c.calls, triangles: c.triangles, tiles: this.placements.size, orbs: this.marbles.count, instancedBatches: this.batcher.batches, instancedMeshes: this.batcher.merged,
      pixelRatio: this.pixelRatio, antialias: this.antialias, msaaSamples: this.sceneRT.samples, bloomLevels: this.bloom.enabled ? this.bloom.levels : 0,
      bufferSize: [this.sceneRT.width, this.sceneRT.height], shadowMapSize: [shadow.x, shadow.y], moverMapSize: [this.movers.size.x, this.movers.size.y],
      pending: this.raf !== 0 || this.dirty,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const off of this.unlisten) off();
    this.controls.dispose();
    this.canvas.style.touchAction = this.touchAction;
    this.batcher.release();
    for (const p of [...this.placements.values()]) this.removePlacement(p);
    this.ghost.dispose(); this.thumbs.dispose(); this.combatFx.dispose(); this.shiftFx.dispose(); this.hpBars.dispose(); this.marbles.dispose(); this.bolts.dispose(); this.welds.dispose(); this.library.dispose(); this.boards.dispose(); this.ground.dispose();
    this.movers.dispose(); this.bloom.dispose(); this.gtao.dispose(); this.finish.material.dispose(); this.quad.dispose();
    this.sceneRT.dispose(); this.tiny.dispose(); this.nullMaterial.dispose();
    this.key.shadow.dispose(); this.key.dispose(); this.fxLight.dispose(); this.shuttleLight.dispose();
    this.glowTexture.dispose(); this.streakTexture.dispose(); this.ringTexture.dispose(); this.cubeRT.dispose(); this.envMap.dispose();
    for (const t of Object.values(this.kit.micro)) t?.dispose();
    this.kit.brushGrain.dispose();
    this.renderer.dispose();
  }
}

/**
 * Loads the bundled runtime assets (`./assets/`) and builds the engine on `canvas`. The canvas is the host's:
 * the engine sets its drawing-buffer size (never its CSS size) and draws one frame as soon as it is ready.
 */
export async function createBoard3DEngine(canvas: HTMLCanvasElement, opts: Board3DOptions = {}): Promise<Board3DEngine> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  try {
    const assets = await loadBoard3DAssets(renderer.capabilities.getMaxAnisotropy());
    return new Engine(canvas, renderer, assets, opts);
  } catch (error) {
    renderer.dispose();
    throw error;
  }
}

export { MARBLE_POOL };
