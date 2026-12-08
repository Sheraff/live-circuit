// Diegetic flat tabletop HP bars:
//   Two razor-crisp flat graphic gauge bars printed directly onto the studio tabletop along the East
//   (bottom-right in isometric view) edge of the player and rival boards, matching each board's
//   exact grid length with 0 HP anchored toward the center engagement lane:
//     - Player bar (south / +Z): flat Braun graphite fill draining toward the center (+DUEL_GAP/2)
//     - Rival bar  (north / -Z): flat Braun crimson fill draining toward the center (-DUEL_GAP/2)
//   Right outside each bar's center end, crisp high-DPI canvas typography lies flat on the same
//   tabletop plane parallel to the board edge (`10 / 15` next to `44 / 44`), zero floating HUD
//   boxes and 0 fps when idle.
import * as THREE from "three";
import { BOARD_MARGIN, DUEL_GAP } from "./boardCoords";
import { clamp01 } from "./trackMath";
import type { BoardSide, BoardSize, HpBars3D, HpSide3D } from "./types";

const BAR_OFFSET_X = 0.145; // gap from slab East bevel edge to bar centerline
const BAR_WIDTH = 0.115; // flat ribbon width across X
const BORDER_PAD = 0.012; // crisp thin hairline border around the flat track
const LABEL_OFFSET_X = 0.35; // centerline of the tabletop numerals outside the bar
const LABEL_W = 1.72; // world length along Z
const LABEL_H = 0.44; // world height across X
const LABEL_CANVAS_W = 512;
const LABEL_CANVAS_H = 132;

const PLAYER_FILL = new THREE.Color(0x2f2d2a);
const PLAYER_FLASH = new THREE.Color(0xdc2626);
const ENEMY_FILL = new THREE.Color(0xd62820);
const ENEMY_FLASH = new THREE.Color(0xff4d42);
const TRACK_COLOR = new THREE.Color(0xdfd8c7);
const BORDER_COLOR = new THREE.Color(0x5a554c);
const PREVIEW_COLOR = new THREE.Color(0xf59e0b);
const LAST_LOSS_COLOR = new THREE.Color(0xc5bcab);

// Preserve the scene render target's alpha channel (AO mask) for flat tabletop decals.
const KEEP_ALPHA = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

interface SideGauge {
  readonly side: BoardSide;
  readonly group: THREE.Group;
  readonly border: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly track: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly fill: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly preview: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly lastLoss: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly zeroTick: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly labelMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly labelCanvas: HTMLCanvasElement | null;
  readonly labelCtx: CanvasRenderingContext2D | null;
  readonly labelTex: THREE.CanvasTexture | null;
  lastLabelKey: string;
}

/**
 * Orientation matrix that lays a PlaneGeometry flat on the tabletop (+Y normal) with:
 *   local +X (text reading left->right) -> world -Z (bottom-left to top-right in isometric view)
 *   local +Y (text upward)              -> world -X (pointing toward the board edge)
 */
const LABEL_QUAT = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0),
  ),
);

function createSideGauge(side: BoardSide): SideGauge {
  const group = new THREE.Group();
  group.name = `HpGauge_${side}`;
  // Unit flat quad lying directly on the XZ tabletop plane (+Y normal)
  const quad = new THREE.PlaneGeometry(1, 1);
  quad.rotateX(-Math.PI / 2);

  const makeFlat = (color: THREE.Color, order: number, offset: number): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> => {
    const mat = new THREE.MeshBasicMaterial({
      color: color.clone(),
      transparent: true,
      opacity: 1,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -offset,
      polygonOffsetUnits: -offset,
      ...KEEP_ALPHA,
    });
    const m = new THREE.Mesh(quad, mat);
    m.renderOrder = order;
    m.castShadow = false;
    m.receiveShadow = false;
    return m;
  };

  const border = makeFlat(BORDER_COLOR, 1, 1);
  const track = makeFlat(TRACK_COLOR, 2, 2);
  const lastLoss = makeFlat(LAST_LOSS_COLOR, 3, 3);
  const fill = makeFlat(side === "player" ? PLAYER_FILL : ENEMY_FILL, 4, 4);
  const preview = makeFlat(PREVIEW_COLOR, 5, 5);
  const zeroTick = makeFlat(BORDER_COLOR, 6, 6);

  preview.visible = false;
  lastLoss.visible = false;

  let labelCanvas: HTMLCanvasElement | null = null;
  let labelCtx: CanvasRenderingContext2D | null = null;
  let labelTex: THREE.CanvasTexture | null = null;
  if (typeof document !== "undefined") {
    labelCanvas = document.createElement("canvas");
    labelCanvas.width = LABEL_CANVAS_W;
    labelCanvas.height = LABEL_CANVAS_H;
    labelCtx = labelCanvas.getContext("2d");
    labelTex = new THREE.CanvasTexture(labelCanvas);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    labelTex.anisotropy = 8;
    labelTex.generateMipmaps = true;
    labelTex.minFilter = THREE.LinearMipmapLinearFilter;
  }

  const labelMat = new THREE.MeshBasicMaterial({
    map: labelTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    ...KEEP_ALPHA,
  });
  const labelMesh = new THREE.Mesh(new THREE.PlaneGeometry(LABEL_W, LABEL_H), labelMat);
  labelMesh.quaternion.copy(LABEL_QUAT);
  labelMesh.renderOrder = 5;
  labelMesh.castShadow = false;
  labelMesh.receiveShadow = false;
  labelMesh.visible = labelTex !== null;

  group.add(border, track, lastLoss, fill, preview, zeroTick, labelMesh);
  return {
    side,
    group,
    border,
    track,
    fill,
    preview,
    lastLoss,
    zeroTick,
    labelMesh,
    labelCanvas,
    labelCtx,
    labelTex,
    lastLabelKey: "",
  };
}

function drawLabel(g: SideGauge, data: HpSide3D): void {
  if (!g.labelCtx || !g.labelTex || !g.labelCanvas) return;
  const hp = Math.max(0, Math.round(data.hp));
  const maxHp = Math.max(1, Math.round(data.maxHp));
  const prev = Math.max(0, Math.round(data.previewLoss ?? 0));
  const inf = Boolean(data.infiniteHp);
  const flash = Boolean(data.flash);
  const key = `${hp}|${maxHp}|${inf ? 1 : 0}|${prev}|${flash ? 1 : 0}`;
  if (key === g.lastLabelKey) return;
  g.lastLabelKey = key;

  const ctx = g.labelCtx;
  const W = g.labelCanvas.width;
  const H = g.labelCanvas.height;
  ctx.clearRect(0, 0, W, H);

  const isPlayer = g.side === "player";
  const mainText = inf ? "∞" : String(hp);
  const subText = inf ? "" : ` / ${maxHp}`;
  const deltaText = !inf && prev > 0 ? ` −${prev}` : "";

  const mainColor = isPlayer
    ? flash
      ? "#dc2626"
      : hp === 0
        ? "#b91c1c"
        : "#2b2926"
    : flash
      ? "#ff3b30"
      : "#c8231c";
  const subColor = isPlayer ? "rgba(74, 70, 62, 0.72)" : "rgba(185, 38, 30, 0.62)";
  const deltaColor = "#d97706";

  const mainFont = `800 84px "JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, monospace`;
  const subFont = `600 50px "JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, monospace`;
  const deltaFont = `800 46px "JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, monospace`;

  ctx.textBaseline = "alphabetic";
  ctx.font = mainFont;
  const mainW = ctx.measureText(mainText).width;
  ctx.font = subFont;
  const subW = subText ? ctx.measureText(subText).width : 0;
  ctx.font = deltaFont;
  const deltaW = deltaText ? ctx.measureText(deltaText).width : 0;
  const totalW = mainW + subW + deltaW;

  // Player label hugs the RIGHT end of its canvas (closest to center gap along -Z);
  // Rival label hugs the LEFT end of its canvas (closest to center gap along -Z).
  const pad = 16;
  const startX = isPlayer ? Math.max(pad, W - pad - totalW) : pad;
  const baseY = H * 0.76;

  ctx.lineJoin = "round";
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(236, 232, 220, 0.85)";

  let x = startX;
  ctx.font = mainFont;
  ctx.fillStyle = mainColor;
  ctx.strokeText(mainText, x, baseY);
  ctx.fillText(mainText, x, baseY);
  x += mainW;

  if (subText) {
    ctx.font = subFont;
    ctx.fillStyle = subColor;
    ctx.strokeText(subText, x, baseY - 2);
    ctx.fillText(subText, x, baseY - 2);
    x += subW;
  }

  if (deltaText) {
    ctx.font = deltaFont;
    ctx.fillStyle = deltaColor;
    ctx.strokeText(deltaText, x, baseY - 4);
    ctx.fillText(deltaText, x, baseY - 4);
  }

  g.labelTex.needsUpdate = true;
}

export class HpBarsLayer {
  readonly group = new THREE.Group();
  private readonly sides: Record<BoardSide, SideGauge>;
  private size: BoardSize = { width: 4, height: 4 };
  private readonly tableY: number;
  private lastKey = "";
  private lastHp: HpBars3D | null = null;

  constructor(boardThickness: number, _envMap?: THREE.Texture | null) {
    this.group.name = "HpBars";
    this.group.userData.noAO = true;
    this.tableY = -boardThickness;
    this.sides = {
      player: createSideGauge("player"),
      enemy: createSideGauge("enemy"),
    };
    this.group.add(this.sides.player.group, this.sides.enemy.group);
    this.group.visible = false;
  }

  setBoardSize(size: BoardSize): void {
    this.size = { ...size };
    this.lastKey = "";
    if (this.lastHp) this.sync(this.lastHp);
  }

  /** Syncs both flat tabletop HP gauges. Returns true if anything visually changed. */
  sync(hp: HpBars3D): boolean {
    this.lastHp = hp;
    const key = `${this.size.width}x${this.size.height}|P:${hp.player.hp}/${hp.player.maxHp}/${hp.player.infiniteHp ? 1 : 0}/${hp.player.previewLoss ?? 0}/${hp.player.lastLoss ?? 0}/${hp.player.flash ? 1 : 0}|E:${hp.enemy.hp}/${hp.enemy.maxHp}/${hp.enemy.infiniteHp ? 1 : 0}/${hp.enemy.previewLoss ?? 0}/${hp.enemy.lastLoss ?? 0}/${hp.enemy.flash ? 1 : 0}`;
    if (key === this.lastKey) return false;
    this.lastKey = key;
    this.group.visible = true;

    this.layoutSide(this.sides.player, hp.player);
    this.layoutSide(this.sides.enemy, hp.enemy);
    return true;
  }

  private layoutSide(g: SideGauge, data: HpSide3D): void {
    const isPlayer = g.side === "player";
    // Grow outward from the engagement lane (`z0`) along `dirZ` (+1 for player, -1 for rival).
    const dirZ = isPlayer ? 1 : -1;
    const z0 = dirZ * (DUEL_GAP / 2);
    const barLen = this.size.height;
    const barX = this.size.width / 2 + BOARD_MARGIN + BAR_OFFSET_X;
    const flatY = this.tableY + 0.002;
    const centerZ = z0 + dirZ * (barLen / 2);

    // Flat hairline perimeter border + recessed track bed
    g.border.scale.set(BAR_WIDTH + BORDER_PAD * 2, 1, barLen + BORDER_PAD * 2);
    g.border.position.set(barX, flatY, centerZ);

    g.track.scale.set(BAR_WIDTH, 1, barLen);
    g.track.position.set(barX, flatY + 0.0002, centerZ);

    // Flat precision zero-anchor end tick at the center gap
    g.zeroTick.scale.set(BAR_WIDTH + 0.044, 1, 0.022);
    g.zeroTick.position.set(barX, flatY + 0.0008, z0 - dirZ * 0.004);

    const maxHp = Math.max(1, data.maxHp);
    const curRatio = data.infiniteHp ? 1 : clamp01(data.hp / maxHp);
    const previewLoss = data.infiniteHp ? 0 : Math.min(Math.max(0, data.previewLoss ?? 0), data.hp);
    const remRatio = data.infiniteHp ? 1 : clamp01((data.hp - previewLoss) / maxHp);
    const lastLoss = data.infiniteHp ? 0 : Math.min(Math.max(0, data.lastLoss ?? 0), maxHp - data.hp);
    const prevTopRatio = clamp01((data.hp + lastLoss) / maxHp);

    // Place a flat segment spanning fraction `[f0, f1]` along the bar (0 = center, 1 = outer end)
    const placeSeg = (mesh: THREE.Mesh, f0: number, f1: number, yOff: number): void => {
      const span = (f1 - f0) * barLen;
      if (span <= 0.004) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      mesh.scale.set(BAR_WIDTH, 1, span);
      mesh.position.set(barX, flatY + yOff, z0 + dirZ * ((f0 + f1) * 0.5 * barLen));
    };

    placeSeg(g.fill, 0, remRatio, 0.0005);
    g.fill.material.color.copy(
      isPlayer
        ? data.flash
          ? PLAYER_FLASH
          : PLAYER_FILL
        : data.flash
          ? ENEMY_FLASH
          : ENEMY_FILL,
    );
    placeSeg(g.preview, remRatio, curRatio, 0.0006);
    placeSeg(g.lastLoss, curRatio, prevTopRatio, 0.0004);

    // Diegetic flat tabletop numeral decal anchored right beside the center gap
    drawLabel(g, data);
    const labelZ = z0 + dirZ * (LABEL_W / 2 - 0.06);
    g.labelMesh.position.set(barX + LABEL_OFFSET_X, flatY, labelZ);
  }

  dispose(): void {
    const geomSet = new Set<THREE.BufferGeometry>();
    for (const g of Object.values(this.sides)) {
      geomSet.add(g.border.geometry);
      geomSet.add(g.labelMesh.geometry);
      g.border.material.dispose();
      g.track.material.dispose();
      g.fill.material.dispose();
      g.preview.material.dispose();
      g.lastLoss.material.dispose();
      g.zeroTick.material.dispose();
      g.labelMesh.material.dispose();
      g.labelTex?.dispose();
    }
    for (const geom of geomSet) geom.dispose();
  }
}
