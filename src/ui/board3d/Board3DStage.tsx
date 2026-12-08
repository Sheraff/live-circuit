// <Board3DStage />: the playable 3D board (Renderer v3 behind Board3DEngine) in place of the 2D
// Enemy board + Engagement Bus + Player board stack. Lazy-loaded by App.tsx, so three.js and the tile
// assets live in their own chunk and a 2D player never downloads them.
//
// The stage owns the engine and the scene adapter; App keeps every rule of the build phase. Pointer
// events on the canvas are turned into cells with `engine.pickCell()` and handed to the very callbacks
// PcbBoard uses; App's own pointer geometry (drag targets, drop cells, tooltip anchors) reaches the
// engine through the `Board3DHostApi` the stage hands back with `onReady`.
// Rendering is on demand: nothing is drawn while nothing changes (0 fps idle); during a tick the
// animation signal drives one engine frame per animation frame.
import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js";
import { getFootprint, getPieceCells } from "../../engine/geometry";
import type { BoardState, PieceDefinition, PieceDefs, Rotation, Side, TickEvent, TickResult } from "../../engine/types";
import type { GhostFootprint, TickAnimationState } from "../uiTypes";
import { KIT_SPEC } from "./assetMeta";
import { Board3DOverlay } from "./Board3DOverlay";
import { cellToWorld } from "./boardCoords";
import { createBoard3DEngine } from "./engine";
import { ghostTilesFor, piecePortArrows } from "./pieceMapping";
import { SceneAdapter } from "./sceneAdapter";
import type { SceneFrame } from "./sceneAdapter";
import type { Board3DEngine, CameraPresetId, Ghost3D, HpBars3D, PickedCell } from "./types";
import "./board3d.css";

const CAM_PRESETS: readonly CameraPresetId[] = ["iso-ortho", "tabletop", "angled", "iso-persp", "wide-iso"];

function insetsForPreset(preset: CameraPresetId): { top: number; right: number; bottom: number; left: number } {
  if (preset === "wide-iso") return { top: 10, right: 14, bottom: 10, left: 236 };
  return { top: 10, right: 14, bottom: 10, left: 14 };
}

function initialCameraPreset(): CameraPresetId {
  if (typeof window !== "undefined") {
    const q = new URLSearchParams(window.location.search).get("cam");
    if (q && (CAM_PRESETS as readonly string[]).includes(q)) return q as CameraPresetId;
  }
  return "iso-ortho";
}

/** What App's pointer geometry needs from the 3D stage. */
export interface Board3DHostApi {
  /** The cell under a client point (either board), or null. */
  pickCell(clientX: number, clientY: number): PickedCell | null;
  /** The point is over the 3D stage (a drop there that hits no cell is a cancel, not a return). */
  overStage(clientX: number, clientY: number): boolean;
  /** Client rect of a cell's top face (tooltip anchor). */
  cellClientRect(side: Side, x: number, y: number): { left: number; top: number; right: number; bottom: number } | null;
  /** Offscreen studio-rendered 3D thumbnail PNG data URL for a Parts Bin card or drag cursor (cached). */
  renderPieceThumbnail(def: PieceDefinition, rotation: Rotation, flipped: boolean): string | null;
}

export interface Board3DStageProps {
  width: number;
  height: number;
  pieceDefs: PieceDefs;
  boards: { player: BoardState; enemy: BoardState };
  shields: { player: number; enemy: number };
  hp?: HpBars3D;
  animation: TickAnimationState | null;
  previewTick: TickResult | null;
  lastTickEvents?: readonly TickEvent[] | null;
  hiddenInstanceId: string | null;
  ghost: GhostFootprint | null;
  hoverCell: { side: Side; x: number; y: number } | null;
  /** Projected forecast board shown (+2 / +3). */
  forecast?: string | null;
  onCellPointerDown: (side: Side, x: number, y: number, e: PointerEvent) => void;
  onCellHover: (cell: PickedCell | null, e: PointerEvent) => void;
  onCellContextMenu: (side: Side, x: number, y: number, e: MouseEvent) => void;
  onReady: (api: Board3DHostApi | null) => void;
  onFallback2D: () => void;
}

const now = (): number => (typeof performance === "undefined" ? Date.now() : performance.now()) / 1000;

export default function Board3DStage(props: Board3DStageProps) {
  let wrap: HTMLDivElement | undefined;
  let canvas: HTMLCanvasElement | undefined;
  const adapter = new SceneAdapter();
  const [engine, setEngine] = createSignal<Board3DEngine | null>(null);
  const [failed, setFailed] = createSignal<string | null>(null);
  const [viewVersion, setViewVersion] = createSignal(0);
  const [orbit, setOrbit] = createSignal(false);
  const [cameraPreset] = createSignal<CameraPresetId>(initialCameraPreset());
  const [settleTick, setSettleTick] = createSignal(0);
  let idleTime = now();
  let settling = false;
  let settleRaf = 0;

  // ---- the scene, one adapter frame per change of the game / per animation frame -------------------
  const frame = createMemo<SceneFrame>(() => {
    const anim = props.animation;
    const forecast = !!props.forecast;
    if (!anim && !forecast) settleTick();
    const liveClock = !!anim || (settling && !forecast);
    const time = liveClock ? now() : idleTime;
    if (liveClock) idleTime = time;
    const res = adapter.frame({
      size: { width: props.width, height: props.height },
      pieceDefs: props.pieceDefs,
      boards: props.boards,
      shields: props.shields,
      anim,
      hiddenInstanceId: props.hiddenInstanceId,
      ghost: props.ghost,
      lastTickEvents: props.lastTickEvents ?? null,
      settled: forecast,
      time,
    });
    settling = !forecast && res.animating;
    return res;
  });

  const ghost = createMemo<Ghost3D | null>(() => {
    const g = props.ghost, hover = props.hoverCell;
    if (g) {
      const def = props.pieceDefs[g.defId];
      const foot = def ? getFootprint(def, g.x, g.y, g.rotation, !!g.flipped) : [];
      const tiles = def
        ? ghostTilesFor(def, g.x, g.y, g.rotation, !!g.flipped).map((t) => ({ ...t, side: "player" as const }))
        : [];
      const hoverCells = def
        ? foot.map((c) => ({ side: "player" as const, x: c.x, y: c.y }))
        : [{ side: "player" as const, x: g.x, y: g.y }];
      const portArrows = def ? piecePortArrows(foot, "player") : [];
      return { valid: g.valid, tiles, hoverCells, portArrows };
    }
    if (hover && !props.animation) {
      const board = props.boards[hover.side];
      for (const piece of board.pieces) {
        if (hover.side === "player" && piece.instanceId === props.hiddenInstanceId) continue;
        const def = props.pieceDefs[piece.defId];
        if (!def) continue;
        const cells = getPieceCells(piece, def);
        if (cells.some((c) => c.x === hover.x && c.y === hover.y)) {
          return {
            valid: true,
            hoverCells: cells.map((c) => ({ side: hover.side, x: c.x, y: c.y })),
            portArrows: piecePortArrows(cells, hover.side),
          };
        }
      }
      return { valid: true, hoverCells: [{ side: hover.side, x: hover.x, y: hover.y }] };
    }
    return null;
  });

  let tilesKey = "";
  createEffect(
    () => ({ e: engine(), f: frame(), w: props.width, h: props.height, hp: props.hp }),
    ({ e, f, w, h, hp }) => {
      if (!e) return;
      const size = e.getBoardSize();
      if (size.width !== w || size.height !== h) {
        e.setBoardSize(w, h);
        tilesKey = "";
      }
      if (f.tilesKey !== tilesKey) {
        tilesKey = f.tilesKey;
        e.syncTiles(f.tiles);
      }
      e.syncMechanisms(f.mechanisms);
      e.syncOrbs(f.orbs);
      e.syncCombatFx(f.combatFx);
      e.syncShiftFx(f.shiftFx);
      if (hp) e.syncHpBars(hp);
      // Keep advancing wall-clock post-tick settle tails (recoil, plunger, shield dissolve, streaks) until settled, then drop to 0 fps.
      if (f.animating && !props.animation && !props.forecast) {
        if (!settleRaf) {
          settleRaf = requestAnimationFrame(() => {
            settleRaf = 0;
            setSettleTick((n) => n + 1);
          });
        }
      } else if (settleRaf) {
        cancelAnimationFrame(settleRaf);
        settleRaf = 0;
      }
    },
  );
  createEffect(
    () => ({ e: engine(), g: ghost() }),
    ({ e, g }) => {
      e?.setGhost(g);
    },
  );
  createEffect(
    () => ({ e: engine(), o: orbit() }),
    ({ e, o }) => {
      e?.setOrbitEnabled(o);
    },
  );
  createEffect(
    () => ({ e: engine(), p: cameraPreset() }),
    ({ e, p }) => {
      if (!e) return;
      e.setViewInsets(insetsForPreset(p));
      e.setCameraPreset(p);
    },
  );

  // ---- engine lifecycle -----------------------------------------------------------------------------
  onSettled(() => {
    let disposed = false;
    let live: Board3DEngine | null = null;
    const el = canvas!;
    const host = wrap!;
    const api: Board3DHostApi = {
      pickCell: (x, y) => live?.pickCell(x, y) ?? null,
      overStage: (x, y) => {
        const r = host.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      },
      cellClientRect: (side, x, y) => {
        if (!live) return null;
        const r = el.getBoundingClientRect(), z = KIT_SPEC.trayH;
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        for (const [lx, ly] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const) {
          const w = cellToWorld(live.getBoardSize(), side, x, y, lx, ly, z);
          const p = live.projectWorldToScreen(w.x, w.y, w.z);
          left = Math.min(left, p.x); right = Math.max(right, p.x); top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
        }
        return { left: r.left + left, top: r.top + top, right: r.left + right, bottom: r.top + bottom };
      },
      renderPieceThumbnail: (def, rotation, flipped) => {
        if (!live) return null;
        const tiles = ghostTilesFor(def, 0, 0, rotation, flipped).map((t) => ({ ...t, side: "player" as const }));
        return live.renderPieceThumbnail(tiles, `${def.id}:${rotation}:${flipped ? 1 : 0}`);
      },
    };
    createBoard3DEngine(el, {
      boardWidth: props.width,
      boardHeight: props.height,
      width: host.clientWidth,
      height: host.clientHeight,
      cameraPreset: cameraPreset(),
      viewInsets: insetsForPreset(cameraPreset()),
      autoRender: true,
      onViewChange: () => setViewVersion((v) => v + 1),
    })
      .then((e) => {
        if (disposed) {
          e.dispose();
          return;
        }
        live = e;
        setEngine(e);
        props.onReady(api);
      })
      .catch((err: unknown) => {
        console.error("board3d: could not start the 3D board", err);
        if (!disposed) setFailed(err instanceof Error ? err.message : String(err));
      });
    const onSizeOrDpr = () => {
      live?.resize(host.clientWidth, host.clientHeight);
    };
    let dprMql: MediaQueryList | null = null;
    const onDprChange = () => {
      watchDpr();
      onSizeOrDpr();
    };
    const watchDpr = () => {
      dprMql?.removeEventListener("change", onDprChange);
      dprMql =
        typeof window !== "undefined" && typeof window.matchMedia === "function"
          ? window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
          : null;
      dprMql?.addEventListener("change", onDprChange);
    };
    watchDpr();
    window.addEventListener("resize", onSizeOrDpr);
    const ro = new ResizeObserver(onSizeOrDpr);
    ro.observe(host);
    return () => {
      disposed = true;
      if (settleRaf) {
        cancelAnimationFrame(settleRaf);
        settleRaf = 0;
      }
      ro.disconnect();
      window.removeEventListener("resize", onSizeOrDpr);
      dprMql?.removeEventListener("change", onDprChange);
      dprMql = null;
      props.onReady(null);
      live?.dispose();
      live = null;
    };
  });

  // ---- pointer -> cells --------------------------------------------------------------------------------
  const editingBlocked = (e: PointerEvent | MouseEvent): boolean => e.shiftKey || orbit();
  const pick = (e: PointerEvent | MouseEvent): PickedCell | null => engine()?.pickCell(e.clientX, e.clientY) ?? null;

  let lastHover = "";
  const onPointerMove = (e: PointerEvent) => {
    if (editingBlocked(e) && e.buttons) return;
    const cell = editingBlocked(e) ? null : pick(e);
    const k = cell ? `${cell.side}:${cell.x},${cell.y}` : "";
    if (k === lastHover) return;
    lastHover = k;
    props.onCellHover(cell, e);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (editingBlocked(e)) return;
    const cell = pick(e);
    if (!cell) return;
    e.preventDefault();
    props.onCellPointerDown(cell.side, cell.x, cell.y, e);
  };
  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    if (editingBlocked(e)) return;
    const cell = pick(e);
    if (cell) props.onCellContextMenu(cell.side, cell.x, cell.y, e);
  };
  const onPointerLeave = (e: PointerEvent) => {
    if (!lastHover) return;
    lastHover = "";
    props.onCellHover(null, e);
  };

  return (
    <div
      class={["board3d-stage", { "board3d-stage--orbit": orbit(), "board3d-stage--forecast": !!props.forecast }]}
      ref={(el) => {
        wrap = el;
      }}
      onPointerMove={onPointerMove}
      onPointerDown={onPointerDown}
      onPointerLeave={onPointerLeave}
      onContextMenu={onContextMenu}
    >
      <canvas
        class="board3d-canvas"
        ref={(el) => {
          canvas = el;
        }}
      />
      <Show when={engine()}>
        {(e) => (
          <Board3DOverlay
            engine={e()}
            frame={frame()}
            viewVersion={viewVersion()}
            animation={props.animation}
            orbit={orbit()}
            onToggleOrbit={() => setOrbit(!orbit())}
            onResetView={() => {
              setOrbit(false);
              e().resetCamera();
            }}
          />
        )}
      </Show>
      <Show when={!engine() && !failed()}>
        <div class="board3d-status">Loading 3D board…</div>
      </Show>
      <Show when={failed()}>
        {(msg) => (
          <div class="board3d-status board3d-status--error">
            <span>3D view unavailable: {msg()}</span>
            <button type="button" class="aux-btn" onClick={() => props.onFallback2D()}>
              Back to 2D
            </button>
          </div>
        )}
      </Show>
    </div>
  );
}
