// The crisp 2D HUD over the 3D board: value badges that follow the orbs, short-label badges over the
// stand-in tiles, the engagement-lane HUD between the two boards (shields, the next tick's HP preview,
// the beat callouts of a playing tick) and the camera controls. Pointer-transparent except for the
// controls; every anchor is projected through the engine (`projectWorldToScreen`), re-projected whenever
// the scene or the camera changes.
import { createMemo, createSignal, For, Show } from "solid-js";
import { formatClashCallout } from "../pcb/pcbTypes";
import type { TickAnimationState } from "../uiTypes";
import { KIT_SPEC } from "./assetMeta";
import { DUEL_GAP } from "./boardCoords";
import type { SceneFrame } from "./sceneAdapter";
import type { Board3DEngine, BoardSide } from "./types";

export interface Board3DOverlayProps {
  engine: Board3DEngine;
  frame: SceneFrame;
  viewVersion: number;
  animation: TickAnimationState | null;
  orbit: boolean;
  onToggleOrbit: () => void;
  onResetView: () => void;
}

interface Placed {
  key: string;
  x: number;
  y: number;
}

interface OrbTag extends Placed {
  value: number;
  streak: number;
  opacity: number;
  tone: "cool" | "hot" | "crit";
}

interface Callout {
  key: string;
  text: string;
  tone: "dmg" | "shd" | "mult" | "warn" | "neutral";
  side: BoardSide | "lane";
}

const toneOf = (v: number): OrbTag["tone"] => (v >= 12 ? "crit" : v >= 8 ? "hot" : "cool");

export function Board3DOverlay(props: Board3DOverlayProps) {
  const orbTags = createMemo<OrbTag[]>(() => {
    props.viewVersion;
    const e = props.engine, out: OrbTag[] = [];
    for (const b of props.frame.orbBadges) {
      const p = e.projectWorldToScreen(b.x, b.y, b.z);
      if (!p.visible) continue;
      out.push({ key: b.key, x: p.x, y: p.y, value: b.value, streak: b.streak, opacity: b.opacity, tone: toneOf(b.value) });
    }
    return out;
  });

  const shieldTags = createMemo<Array<Placed & { side: BoardSide; strength: number; opacity: number }>>(() => {
    props.viewVersion;
    const e = props.engine, size = e.getBoardSize(), out: Array<Placed & { side: BoardSide; strength: number; opacity: number }> = [];
    const edgeZ = DUEL_GAP / 2 - 0.032;
    const anchorX = Math.max(0.4, size.width / 2 - 0.14);
    for (const side of ["enemy", "player"] as const) {
      const s = props.frame.combatFx.shields[side];
      if (s.level <= 0.15 || s.strength <= 0) continue;
      const z = side === "player" ? edgeZ : -edgeZ;
      const x = side === "player" ? -anchorX : anchorX;
      const p = e.projectWorldToScreen(x, 0.28, z);
      if (p.visible) out.push({ key: `shd:${side}`, side, x: p.x, y: p.y, strength: s.strength, opacity: Math.min(1, s.level) });
    }
    return out;
  });

  const mismatchTags = createMemo<Array<Placed & { kind: "out_out" | "in_in"; preview: boolean }>>(() => {
    props.viewVersion;
    const e = props.engine, out: Array<Placed & { kind: "out_out" | "in_in"; preview: boolean }> = [];
    for (const m of props.frame.mismatchSeams) {
      const p = e.projectWorldToScreen(m.x, m.y, m.z);
      if (p.visible) out.push({ key: m.key, kind: m.kind, x: p.x, y: p.y, preview: m.preview });
    }
    return out;
  });

  const tileTags = createMemo<(Placed & { label: string; side: BoardSide })[]>(() => {
    props.viewVersion;
    const e = props.engine, out: (Placed & { label: string; side: BoardSide })[] = [];
    for (const t of props.frame.tileBadges) {
      const p = e.projectCellToScreen(t.side, t.x, t.y, 0, 0, KIT_SPEC.trayH);
      if (p.visible) out.push({ key: t.key, x: p.x, y: p.y, label: t.label, side: t.side });
    }
    return out;
  });

  const shiftTags = createMemo<Array<Placed & { kind: string; label: string; live: boolean }>>(() => {
    props.viewVersion;
    const e = props.engine, out: Array<Placed & { kind: string; label: string; live: boolean }> = [];
    for (const s of props.frame.shiftBadges) {
      const p = e.projectWorldToScreen(s.x, s.y, s.z);
      if (p.visible) out.push({ key: s.key, kind: s.kind, label: s.label, x: p.x, y: p.y, live: s.live });
    }
    return out;
  });

  /** Open engagement-lane anchors (strictly in the open corridor between boards so callouts never obscure front-row tiles). */
  const lane = createMemo(() => {
    props.viewVersion;
    const e = props.engine, size = e.getBoardSize();
    const flank = Math.min(1.4, size.width * 0.24);
    const c = e.projectWorldToScreen(0, 0.22, 0);
    const enemy = e.projectWorldToScreen(flank, 0.24, -0.05);
    const player = e.projectWorldToScreen(-flank, 0.24, 0.05);
    return { x: c.x, y: c.y, enemy: { x: enemy.x, y: enemy.y }, player: { x: player.x, y: player.y } };
  });

  /** The callouts of the beat playing now (same objects for the whole beat: their CSS pop runs once). */
  let calloutCache: { key: string; list: Callout[] } = { key: "", list: [] };
  const callouts = createMemo<Callout[]>(() => {
    const anim = props.animation;
    if (!anim) return [];
    const key = `${anim.tickId}:${anim.phase}`;
    if (calloutCache.key === key) return calloutCache.list;
    const d = anim.delta, list: Callout[] = [];
    switch (anim.phase) {
      case "flow": {
        const clash = anim.events.find((e) => e.type === "orb_clash");
        if (clash && clash.type === "orb_clash") list.push({ key: `${key}:clash`, text: formatClashCallout(clash.cancelledValues), tone: "warn", side: clash.side });
        break;
      }
      case "shields":
        if (d.enemyShieldGained > 0) list.push({ key: `${key}:es`, text: `+${d.enemyShieldGained}🛡`, tone: "shd", side: "enemy" });
        if (d.playerShieldGained > 0) list.push({ key: `${key}:ps`, text: `+${d.playerShieldGained}🛡`, tone: "shd", side: "player" });
        break;
      case "offense_player":
      case "offense_rival": {
        const both = anim.phase === "offense_player" && !anim.staggered;
        if (anim.phase === "offense_player" || both) {
          if (d.enemyHpDelta < 0) list.push({ key: `${key}:eh`, text: `−${-d.enemyHpDelta}`, tone: "dmg", side: "enemy" });
          else if (d.enemyDamageBlocked > 0) list.push({ key: `${key}:eb`, text: `🛡 ${d.enemyDamageBlocked} blocked`, tone: "shd", side: "enemy" });
        }
        if (anim.phase === "offense_rival" || both) {
          if (d.playerHpDelta < 0) list.push({ key: `${key}:ph`, text: `−${-d.playerHpDelta}`, tone: "dmg", side: "player" });
          else if (d.playerDamageBlocked > 0) list.push({ key: `${key}:pb`, text: `🛡 ${d.playerDamageBlocked} blocked`, tone: "shd", side: "player" });
        }
        break;
      }
      case "machine": {
        for (const side of ["enemy", "player"] as const) {
          const tags = new Set<string>();
          for (const e of anim.events) {
            if (e.type === "transform" && e.side === side) {
              if (e.momentumStreak) tags.add(`+${e.momentumStreak}»`);
              else if (e.toValue === e.fromValue * 2) tags.add("×2");
              else tags.add(`+${e.toValue - e.fromValue}`);
            } else if (e.type === "shuttle_slide" && e.side === side) tags.add("×2");
            else if (e.type === "harmonic_resonate" && e.side === side) tags.add("×2");
            else if (e.type === "combine" && e.side === side) tags.add(`Σ${e.outputValue}`);
            else if (e.type === "accumulate_release" && e.side === side) tags.add(`⚡${e.value}`);
          }
          if (tags.size) list.push({ key: `${key}:${side}:m`, text: [...tags].slice(0, 3).join(" "), tone: "mult", side });
        }
        break;
      }
      case "shift":
        list.push({ key: `${key}:shift`, text: "RIVAL SHIFT", tone: "warn", side: "enemy" });
        break;
    }
    calloutCache = { key, list };
    return list;
  });

  const calloutPos = (side: Callout["side"]): { x: number; y: number } => {
    const l = lane();
    return side === "enemy" ? l.enemy : side === "player" ? l.player : l;
  };

  const camReadout = createMemo(() => {
    props.viewVersion;
    return props.engine.getCameraReadout();
  });

  const readout = createMemo(() => {
    const r = camReadout();
    const az = r.azimuthDeg.toFixed(1);
    const el = r.elevationDeg.toFixed(1);
    if (r.projection === "perspective") {
      return `persp · az ${az}° · el ${el}° · fov ${Math.round(r.fovDeg ?? 34)}° · d ${r.distance.toFixed(1)}`;
    }
    return `ortho · az ${az}° · el ${el}° · zoom ${r.zoom.toFixed(2)}×`;
  });

  const [copied, setCopied] = createSignal(false);
  let copyTimer: number | undefined;
  const copyReadout = () => {
    const text = readout();
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    setCopied(true);
    if (copyTimer !== undefined) window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => setCopied(false), 1100);
  };

  return (
    <div class="board3d-overlay" aria-hidden="false">
      <For each={tileTags()} keyed={(t) => t.key}>
        {(t) => (
          <div class={["b3d-tile-tag", `b3d-tile-tag--${t().side}`]} style={{ transform: `translate(${t().x}px, ${t().y}px)` }}>
            {t().label}
          </div>
        )}
      </For>

      <For each={mismatchTags()} keyed={(m) => m.key}>
        {(m) => (
          <div
            class={["b3d-mismatch", { "b3d-mismatch--preview": m().preview }]}
            style={{ transform: `translate(${m().x}px, ${m().y}px)` }}
            title={m().kind === "out_out" ? "Mismatched seam: two outputs facing each other" : "Mismatched seam: two inputs facing each other"}
          >
            ✕
          </div>
        )}
      </For>

      <For each={shieldTags()} keyed={(s) => s.key}>
        {(s) => (
          <div
            class={["b3d-shield-pill", `b3d-shield-pill--${s().side}`]}
            style={{ transform: `translate(${s().x}px, ${s().y}px)`, opacity: String(s().opacity) }}
          >
            🛡 {s().strength}
          </div>
        )}
      </For>

      <For each={orbTags()} keyed={(t) => t.key}>
        {(t) => (
          <div class={["b3d-orb-tag", `b3d-orb-tag--${t().tone}`]} style={{ transform: `translate(${t().x}px, ${t().y}px)`, opacity: String(t().opacity) }}>
            <span class="b3d-orb-tag-value">{t().value}</span>
            <Show when={t().streak > 0}>
              <span class="b3d-orb-tag-streak">»{t().streak}</span>
            </Show>
          </div>
        )}
      </For>

      <For each={shiftTags()} keyed={(s) => s.key}>
        {(s) => (
          <div
            class={["b3d-shift-tag", `b3d-shift-tag--${s().kind}`, { "b3d-shift-tag--live": s().live }]}
            style={{ transform: `translate(${s().x}px, ${s().y}px) translate(-50%, -100%)` }}
          >
            {s().label}
          </div>
        )}
      </For>

      <For each={callouts()} keyed={(c) => c.key}>
        {(c) => (
          <div
            class={["b3d-callout", `b3d-callout--${c().tone}`, `b3d-callout--${c().side}`]}
            style={{ left: `${calloutPos(c().side).x}px`, top: `${calloutPos(c().side).y}px` }}
          >
            {c().text}
          </div>
        )}
      </For>

      <div class="b3d-controls" onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
        <Show when={props.orbit}>
          <button
            type="button"
            class={["b3d-readout", { "b3d-readout--copied": copied() }]}
            title="Live camera angle (click to copy)"
            onClick={copyReadout}
          >
            {copied() ? "Copied!" : readout()}
          </button>
        </Show>
        <div class="b3d-controls-row">
          <button
            type="button"
            class={["b3d-ctl", { "b3d-ctl--on": props.orbit }]}
            title={props.orbit ? "Inspect orbit on: drag to orbit (click to leave)" : "Inspect orbit (or hold Shift and drag)"}
            aria-pressed={props.orbit ? "true" : "false"}
            onClick={() => props.onToggleOrbit()}
          >
            ⟲ Inspect
          </button>
          <button type="button" class="b3d-ctl" title="Reset the camera" onClick={() => props.onResetView()}>
            ⌂ Reset view
          </button>
        </div>
      </div>
    </div>
  );
}
