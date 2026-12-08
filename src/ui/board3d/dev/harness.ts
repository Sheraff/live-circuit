// Dev harness of the 3D board (board3d-dev.html; `npm run dev`, then /board3d-dev.html). Not imported by
// the app and not part of the production build: a board of every tile type, driven through the public
// Board3DEngine API only, the way Phase 3B's stage will drive it.
//   ?size=5x4   board size            ?play=1   run the clock (otherwise one still frame at ?t=)
//   ?dpr=2 ?aa=fxaa|msaa|none         ?hud=1    counters
import { createBoard3DEngine } from "../engine";
import { cellToWorld, tileLocalToWorld } from "../boardCoords";
import { clamp01, proximityPulse, smooth } from "../trackMath";
import type { Board3DEngine, BoardSide, Ghost3D, Orb3D, PlacedTile3D, TileAssetId, TileMechanismState } from "../types";

const params = new URLSearchParams(location.search);
const [W, H] = (params.get("size") ?? "4x4").split("x").map(Number);
const canvas = document.getElementById("stage") as HTMLCanvasElement;
const hud = document.getElementById("hud") as HTMLDivElement;

const engine = await createBoard3DEngine(canvas, {
  boardWidth: W, boardHeight: H,
  pixelRatio: params.has("dpr") ? Number(params.get("dpr")) : undefined,
  antialias: (params.get("aa") as "fxaa" | "msaa" | "none" | null) ?? "auto",
  bloom: params.get("bloom") !== "0", gtao: params.get("gtao") !== "0", vignette: params.get("vig") !== "0",
});
window.addEventListener("resize", () => engine.resize(canvas.clientWidth, canvas.clientHeight));

// ---- a board with every tile type ---------------------------------------------------------------------
const SINGLES: TileAssetId[] = ["pulse_core", "straight_pipe", "booster_coil", "rail_cannon", "heavy_core", "elbow_pipe", "momentum_bend", "aegis_clamp", "splitter", "alternator_gate", "empty_ceramic"];
function layout(side: BoardSide, width: number, height: number): PlacedTile3D[] {
  const tiles: PlacedTile3D[] = [], taken = new Set<string>(), mirror = side === "enemy";
  const put = (assetId: TileAssetId, x: number, y: number, q: number, cells: [number, number][], extra: Partial<PlacedTile3D> = {}): void => {
    for (const [cx, cy] of cells) taken.add(`${cx},${cy}`);
    tiles.push({ id: `${side}:${assetId}:${x},${y}`, side, assetId, x, y, quarterTurnsCCW: q, ...extra });
  };
  if (height >= 3) put("resonator", 0, 1, 0, [[0, 0], [0, 1], [0, 2]], { flipped: mirror });
  put("shuttle_2x", width - 1, 1, 0, [[width - 1, 0], [width - 1, 1]], { flipped: mirror, locked: true });
  let n = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (taken.has(`${x},${y}`)) continue;
    const assetId = SINGLES[n % SINGLES.length];
    put(assetId, x, y, mirror ? (n + 2) % 4 : n % 2 ? 0 : (n >> 1) % 4, [[x, y]], { flipped: mirror && n % 3 === 0, locked: n % 5 === 1, dimmed: n % 7 === 6 });
    n++;
  }
  return tiles;
}
// ?layout=duel: the prototype's 27-tile duel benchmark (13 types on two 4 x 4 boards), for like-for-like counts
function duel(): PlacedTile3D[] {
  const P: [TileAssetId, number, number, number][] = [
    ["pulse_core", 0, 0, 1], ["straight_pipe", 0, 1, 1], ["booster_coil", 0, 2, 1], ["rail_cannon", 0, 3, 1], ["resonator", 2, 1, 1], ["straight_pipe", 1, 0, 1], ["straight_pipe", 3, 0, 1],
    ["empty_ceramic", 2, 0, 0], ["straight_pipe", 1, 2, 1], ["rail_cannon", 1, 3, 1], ["booster_coil", 2, 2, 1], ["aegis_clamp", 2, 3, 1], ["straight_pipe", 3, 2, 1], ["alternator_gate", 3, 3, 1],
  ];
  const R: [TileAssetId, number, number, number][] = [
    ["heavy_core", 1, 3, 3], ["momentum_bend", 1, 2, 3], ["elbow_pipe", 0, 2, 3], ["booster_coil", 0, 1, 3], ["splitter", 0, 0, 3], ["empty_ceramic", 0, 3, 0], ["shuttle_2x", 2, 2, 3],
    ["straight_pipe", 2, 3, 3], ["straight_pipe", 3, 3, 3], ["straight_pipe", 2, 1, 3], ["rail_cannon", 2, 0, 3], ["straight_pipe", 3, 1, 3], ["aegis_clamp", 3, 0, 3],
  ];
  const make = (side: BoardSide, list: [TileAssetId, number, number, number][]): PlacedTile3D[] => list.map(([assetId, col, row, q]) => ({ id: `${side}:${assetId}:${col},${row}`, side, assetId, x: col, y: 3 - row, quarterTurnsCCW: q }));
  return [...make("player", P), ...make("enemy", R)];
}
const tiles = params.get("layout") === "duel" ? duel() : [...layout("player", W, H), ...layout("enemy", W, H)];
engine.syncTiles(tiles);

// ---- a clock: every mechanism and a handful of orbs as plain functions of time ---------------------------
const PERIOD = 3.2;
function sceneAt(t: number): { states: Map<string, TileMechanismState>; orbs: Orb3D[] } {
  const states = new Map<string, TileMechanismState>(), orbs: Orb3D[] = [], spec = engine.getSpec(), size = engine.getBoardSize();
  tiles.forEach((tile, i) => {
    const tt = (t + i * 0.37) % PERIOD, u = tt / PERIOD, id = tile.id;
    const local = (x: number, y: number, z: number, more: Partial<Orb3D> = {}): void => {
      const p = tileLocalToWorld(size, tile, x, y, z);
      orbs.push({ x: p.x, y: p.y, z: p.z, ...more });
    };
    switch (tile.assetId) {
      case "pulse_core": {
        const fire = 1.5, charge = tt < fire ? smooth((tt - 0.35) / (fire - 0.35)) : 0, rest = engine.getTileMeta("pulse_core").anchors.marbleRest;
        states.set(id, { kind: "pulse_core", charge, sinceFire: tt >= fire ? tt - fire : undefined, seat: tt < fire ? 1 : 0, barSince: [tt - 0.35, tt - 0.925], time: t });
        if (tt < fire) local(rest[0], rest[1], rest[2], { seated: 1, below: 0, glow: 0.12 + 0.6 * charge, hot: charge });
        else local(rest[0] + (tt - fire) * 0.9, 0, spec.marbleRideZ, { glow: 0.5, opacity: clamp01((0.6 - (tt - fire)) / 0.2), roll: { headingX: 1, headingZ: 0, distance: (tt - fire) * 0.9 } });
        break;
      }
      case "heavy_core": {
        const fire = 2.4, charge = tt < fire ? smooth((tt - 0.3) / (fire - 0.3)) : 0, rest = engine.getTileMeta("heavy_core").anchors.marbleRest;
        states.set(id, { kind: "heavy_core", charge, sinceFire: tt >= fire ? tt - fire : undefined, seat: tt < fire ? 1 : 0, barSince: [tt - 0.3, tt - 1.0, tt - 1.7], time: t });
        if (tt < fire) local(rest[0], rest[1], rest[2], { seated: 1, below: 0, radiusScale: spec.marbleBoost, glow: 0.12 + 0.7 * charge, hot: charge });
        break;
      }
      case "booster_coil": {
        const s = -0.7 + 1.4 * u, arches = engine.getTileMeta("booster_coil").anchors.arches;
        states.set(id, { kind: "booster_coil", pulse: [proximityPulse(s - arches[0][0], 0.085, 0.24), proximityPulse(s - arches[1][0], 0.085, 0.24)] });
        if (Math.abs(s) < 0.5) local(s, 0, spec.marbleRideZ, { glow: 0.3, below: 1, roll: { headingX: 1, headingZ: 0, distance: s } });
        break;
      }
      case "straight_pipe": {
        const s = -0.5 + u;
        local(s, 0, spec.marbleRideZ, { glow: 0.16, opacity: smooth(u / 0.1) * smooth((1 - u) / 0.1), roll: { headingX: 1, headingZ: 0, distance: s } });
        break;
      }
      case "rail_cannon": {
        const shot = 1.6, cup = engine.getTileMeta("rail_cannon").anchors;
        states.set(id, { kind: "rail_cannon", charge: tt < shot ? smooth(tt / shot) : 0, sinceShot: tt >= shot ? tt - shot : undefined, seat: tt < shot ? 1 : 0, boltReach: i % 2 ? 3.2 : undefined });
        if (tt < shot) local(cup.cup[0], cup.cup[1], cup.cupFloorZ + spec.marbleR, { seated: 1, seatKind: "cup", glow: 0.2 + 0.75 * smooth(tt / shot), hot: smooth(tt / shot), opacity: 1 - smooth((tt - shot + 0.3) / 0.3) });
        break;
      }
      case "aegis_clamp": {
        const grip = smooth((tt - 0.2) / 0.26) * (1 - smooth((tt - 2.36) / 0.26)), shield = smooth((tt - 0.42) / 0.34) * (1 - smooth((tt - 2.34) / 0.4)), cup = engine.getTileMeta("aegis_clamp").anchors;
        states.set(id, { kind: "aegis_clamp", grip, shield, sinceRaise: tt - 0.42, sinceSpent: tt - 2.4, seat: tt < 2.4 ? 1 : 0, time: t });
        if (tt < 2.4) local(cup.cup[0], cup.cup[1], cup.cupFloorZ + spec.marbleR, { seated: 1, seatKind: "cup", glow: 0.25 });
        break;
      }
      case "splitter":
        states.set(id, { kind: "splitter", sinceSplit: tt - 0.8, time: t });
        break;
      case "alternator_gate": {
        const k = Math.floor(t / PERIOD), f0 = k % 2, move = smooth((tt - 1.0) / 0.5);
        states.set(id, { kind: "alternator_gate", f: f0 ? 1 - move : move, turns: k + move });
        break;
      }
      case "momentum_bend": {
        const meta = engine.getTileMeta("momentum_bend"), s = -0.2 + 1.9 * u, coils = meta.anchors.coils;
        states.set(id, {
          kind: "momentum_bend",
          pulse: [0, 1, 2, 3].map((j) => proximityPulse(s - coils[j].s, 0.07, 0.3)) as [number, number, number, number],
          lead: s > 0 && s < 1.2 ? { s, rush: clamp01(s / 0.9) } : null,
          sinceExit: s - 1.2 > 0 ? (s - 1.2) / (1.9 / PERIOD) : undefined,
        });
        break;
      }
      case "resonator":
        states.set(id, { kind: "resonator", arch: [proximityPulse(u - 0.3, 0.12, 0.24), proximityPulse(u - 0.4, 0.12, 0.24)], coupler: [smooth((u - 0.35) / 0.1) * (1 - smooth((u - 0.6) / 0.2)), smooth((u - 0.45) / 0.1) * (1 - smooth((u - 0.7) / 0.2))], run: u > 0.4 && u < 0.6 ? (u - 0.4) / 0.2 : -1, ring: smooth((u - 0.55) / 0.1) * (1 - smooth((u - 0.8) / 0.2)), charge: smooth((u - 0.55) / 0.2), seat: u > 0.55 && u < 0.9 ? 1 : 0 });
        break;
      case "shuttle_2x": {
        const slide = clamp01((tt - 1.0) / 0.6), back = clamp01((tt - 2.4) / 0.6);
        states.set(id, { kind: "shuttle_2x", f: smooth(slide) - smooth(back), slide: slide > 0 && slide < 1 ? slide : back > 0 && back < 1 ? back : undefined, flare: Math.exp(-Math.abs(tt - 0.8) / 0.25) });
        break;
      }
      default:
        break;
    }
  });
  return { states, orbs };
}

function apply(t: number): void {
  const { states, orbs } = sceneAt(t);
  engine.syncMechanisms(states);
  engine.syncOrbs(orbs);
}

const ghost: Ghost3D = { valid: true, tile: { assetId: "elbow_pipe", x: 0, y: 0, quarterTurnsCCW: 1 }, hoverCell: { x: 0, y: 0 } };
let hover: Ghost3D | null = params.get("ghost") === "1" ? ghost : null;
engine.setGhost(hover);
canvas.addEventListener("pointermove", (e) => {
  if (params.get("ghost") !== "1" || e.shiftKey || e.buttons) return;
  const cell = engine.pickCell(e.clientX, e.clientY);
  hover = cell ? { valid: cell.side === "player", tile: { assetId: "elbow_pipe", side: cell.side, x: cell.x, y: cell.y, quarterTurnsCCW: 1 }, hoverCell: cell } : null;
  engine.setGhost(hover);
});

let time = Number(params.get("t") ?? 1.2);
apply(time);
if (params.get("play") === "1") {
  let last = performance.now();
  const loop = (now: number): void => {
    time += Math.min((now - last) / 1000, 0.1); last = now;
    apply(time);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
if (params.get("hud") === "1") {
  setInterval(() => {
    const s = engine.getStats();
    hud.textContent = `${s.bufferSize.join("x")} dpr ${s.pixelRatio} aa ${s.antialias}${s.msaaSamples ? ` ${s.msaaSamples}x` : ""}  bloom ${s.bloomLevels} levels\n${s.tiles} tiles, ${s.orbs} orbs, ${s.instancedBatches} batches (${s.instancedMeshes} meshes)\n${s.drawCalls} calls, ${s.triangles} tris\nframes ${s.framesDrawn} drawn, ${s.framesSkipped} skipped${s.pending ? "" : "  (idle)"}\nshadow ${s.shadowMapSize.join("x")}: ${s.shadowBakes} bakes   gtao: ${s.aoBakes} bakes   movers ${s.moverMapSize.join("x")}: ${s.moverDraws} draws`;
  }, 250);
}

declare global {
  interface Window {
    __board3d: { engine: Board3DEngine; apply(t: number): void; tiles: PlacedTile3D[]; cellToWorld: typeof cellToWorld };
  }
}
window.__board3d = { engine, apply: (t) => { time = t; apply(t); }, tiles, cellToWorld };
