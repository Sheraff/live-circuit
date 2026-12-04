import { createEffect, For, Show } from "solid-js";
import type { PieceDefinition, PlacedPiece, Side } from "../engine/types";

const VIEWPORT_PAD = 12;
const ANCHOR_GAP = 10;

export interface TooltipAnchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type TooltipStatTone = "orb" | "charge" | "ice" | "hot" | "neutral";

export interface TooltipStat {
  label: string;
  tone: TooltipStatTone;
}

export interface TooltipContent {
  /** Stable identity of the hovered target (used to re-measure on change). */
  key: string;
  title: string;
  /** Live mana label: `"1M"`, `"free"` or a refund `"+1M"`. */
  costLabel?: string;
  /** Hover clarification for the cost badge. */
  costTitle?: string;
  /** 3–6 word functional hint. */
  desc: string;
  stats: TooltipStat[];
  hint: string;
}

export interface FloatingTooltipProps {
  content: TooltipContent | null;
  anchor: TooltipAnchor | null;
  /** `side`: right beside the anchor (flips left near the edge). `above`: centered over it. Defaults to `side`. */
  placement?: "side" | "above";
}

/** Flat paper/ink status tags: tinted rectangle + single-meaning signal ink (never circular badges). */
const STAT_TONE_STYLE: Record<TooltipStatTone, Record<string, string>> = {
  orb: { color: "var(--ink)", background: "#FDF3DC", "border-color": "var(--orb)" },
  charge: { color: "var(--acc)", background: "#FBF1E3", "border-color": "rgba(180, 83, 9, 0.45)" },
  ice: { color: "var(--slow)", background: "#EFEAFB", "border-color": "rgba(110, 66, 217, 0.45)" },
  hot: { color: "var(--dmg)", background: "#FCEAE7", "border-color": "rgba(222, 59, 38, 0.5)" },
  neutral: {},
};

/** 3–6 word functional hints. Falls back to the definition's short label. */
const BRIEF_DESC: Record<string, string> = {
  pulse_core: "2-orb every 2 ticks",
  heavy_core: "3-orb every 3 ticks",
  twin_bus: "Slow core + 1-tick shield",
  straight_pipe: "Carries orbs straight",
  elbow_pipe: "Bends orbs 90°",
  overclock_arm: "×2 orbs · burns out >16",
  booster_coil: "+2 to every orb",
  boost_elbow: "+2, then shifts east",
  alternator_gate: "Alternates two outputs",
  splitter_wedge: "Splits orbs in half",
  crossover_bridge: "Two lanes cross freely",
  capacitor: "Stores, releases every 3",
  t_regulator: "Switch feeding a shield",
  rail_cannon: "Orb → rival damage",
  aegis_clamp: "Orb → 1-tick shield",
  cryo_rail: "Freezes first rival tile",
  enemy_emitter: "2-orb every 2 ticks",
  enemy_heavy_emitter: "3-orb every 3 ticks",
  enemy_slow_emitter: "2-orb every 3 ticks",
  enemy_conduit: "Carries orbs to you",
  enemy_elbow: "Bends orbs 90°",
  enemy_multiplier: "×2 orbs · burns out >16",
  enemy_adder: "+2 to every orb",
  enemy_accumulator: "Stores, releases every 3",
  enemy_alternator: "Alternates two outputs",
  enemy_splitter: "Splits orbs in half",
  enemy_crossover: "Two lanes cross freely",
  enemy_cannon: "Orb → your damage",
  enemy_barrier: "Orb → rival shield",
  enemy_cryo: "Freezes your first tile",
  enemy_spacer: "Armor · soaks your cryo",
};

export function plainDescription(def: PieceDefinition): string {
  return BRIEF_DESC[def.id] ?? def.shortLabel;
}

/** Live mana label for an edit: `"1M"`, `"free"`, or a refund `"+1M"`. */
export function costLabel(cost: number): string {
  if (cost < 0) return `+${-cost}M`;
  return cost === 0 ? "free" : `${cost}M`;
}

function frozenTurns(piece: PlacedPiece): number {
  return piece.cellStates.reduce((m, c) => Math.max(m, c.frozenTurns), 0);
}

function overheatTurns(piece: PlacedPiece): number {
  return piece.cellStates.reduce((m, c) => Math.max(m, c.overheatTurns), 0);
}

/** Live status pills for a placed piece, only when meaningful. */
export function pieceStats(piece: PlacedPiece, def: PieceDefinition): TooltipStat[] {
  const stats: TooltipStat[] = [];
  const orbs = piece.cellStates.filter((c) => c.orb).map((c) => c.orb!.value);
  if (orbs.length > 0) stats.push({ label: `Orb ${orbs.join(" · ")}`, tone: "orb" });
  def.cells.forEach((cell, i) => {
    const st = piece.cellStates[i];
    if (!st) return;
    if (cell.kind === "accumulator" && st.storedValue > 0) stats.push({ label: `Charge ${st.storedValue}`, tone: "charge" });
    if ((cell.kind === "producer" || cell.kind === "accumulator") && st.countdown > 0) {
      stats.push({ label: st.countdown === 1 ? "Fires next tick" : `Fires in ${st.countdown}`, tone: "neutral" });
    }
  });
  const frozen = frozenTurns(piece);
  if (frozen > 0) stats.push({ label: `Frozen ${frozen}t`, tone: "ice" });
  const hot = overheatTurns(piece);
  if (hot > 0) stats.push({ label: `Overheated ${hot}t`, tone: "hot" });
  if (piece.locked) stats.push({ label: "Locked", tone: "neutral" });
  const seen = new Set<string>();
  return stats.filter((s) => (seen.has(s.label) ? false : (seen.add(s.label), true)));
}

/** Click-to-rotate hint for a placed player piece, from the engine's live rotate cost. */
export function rotateHint(rotateCost: number): string {
  return `Click ↻ ${costLabel(rotateCost)} · drag to move`;
}

/**
 * Tooltip content for a piece sitting on a board. `rotateCost` / `removeCost` are the engine's
 * live costs of a click-rotate / a drop back into the bin (`< 0` = refund).
 */
export function boardPieceTooltip(
  side: Side,
  piece: PlacedPiece,
  def: PieceDefinition,
  rotateCost = 1,
  removeCost = 0,
): TooltipContent {
  const base = {
    key: `${side}:${piece.instanceId}`,
    title: def.name,
    desc: plainDescription(def),
    stats: pieceStats(piece, def),
  };
  if (side !== "player") return { ...base, hint: "Rival part" };
  if (piece.locked) return { ...base, hint: "Locked" };
  if (frozenTurns(piece) > 0) return { ...base, hint: "Frozen · can't edit" };
  if (overheatTurns(piece) > 0) return { ...base, hint: "Overheated · can't edit" };
  const stats = removeCost < 0 ? [...base.stats, { label: `Drop ${costLabel(removeCost)}`, tone: "neutral" as const }] : base.stats;
  return {
    ...base,
    stats,
    costLabel: costLabel(rotateCost),
    costTitle: rotateCost < 0 ? "Rotate back: refund" : "Rotate cost",
    hint: rotateHint(rotateCost),
  };
}

/** Tooltip content for a part waiting in the Left Parts Bin. */
export function dockPieceTooltip(trayId: string, def: PieceDefinition, mana: number): TooltipContent {
  return {
    key: `dock:${trayId}`,
    title: def.name,
    costLabel: costLabel(def.cost),
    costTitle: "Place cost",
    desc: plainDescription(def),
    stats: [],
    hint: def.cost > mana ? `Need ${def.cost}M · have ${mana}M` : "Drag to board · R rotate",
  };
}

/** Swiss paper/ink popover pinned right beside the hovered tile or part card; clamped to the viewport. */
export function FloatingTooltip(props: FloatingTooltipProps) {
  let el: HTMLDivElement | undefined;

  createEffect(
    () => ({ anchor: props.anchor, content: props.content, placement: props.placement ?? "side" }),
    ({ anchor, content, placement }) => {
      if (!el || !anchor || !content) return;
      const box = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left: number;
      let top: number;
      if (placement === "side") {
        left = anchor.right + ANCHOR_GAP;
        if (left + box.width > vw - VIEWPORT_PAD) left = anchor.left - ANCHOR_GAP - box.width;
        top = (anchor.top + anchor.bottom) / 2 - box.height / 2;
      } else {
        left = (anchor.left + anchor.right) / 2 - box.width / 2;
        top = anchor.top - ANCHOR_GAP - box.height;
        if (top < VIEWPORT_PAD) top = anchor.bottom + ANCHOR_GAP;
      }
      left = Math.min(Math.max(VIEWPORT_PAD, left), Math.max(VIEWPORT_PAD, vw - VIEWPORT_PAD - box.width));
      top = Math.min(Math.max(VIEWPORT_PAD, top), Math.max(VIEWPORT_PAD, vh - VIEWPORT_PAD - box.height));
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(top)}px`;
      el.style.visibility = "visible";
    },
  );

  return (
    <Show when={props.content && props.anchor ? props.content : null}>
      {(c) => (
        <div
          ref={(node) => {
            el = node;
          }}
          class="float-tip"
          role="tooltip"
          style={{ left: "0px", top: "0px", visibility: "hidden" }}
        >
          <div class="float-tip-header">
            <span class="float-tip-title">{c().title}</span>
            <Show when={c().costLabel !== undefined}>
              <span class="float-tip-cost" title={c().costTitle ?? "Mana cost"}>
                {c().costLabel}
              </span>
            </Show>
          </div>
          <p class="float-tip-desc">{c().desc}</p>
          <Show when={c().stats.length > 0}>
            <div class="float-tip-stats">
              <For each={c().stats} keyed={(s) => s.label}>
                {(s) => (
                  <span class="float-tip-stat" style={STAT_TONE_STYLE[s().tone]}>
                    {s().label}
                  </span>
                )}
              </For>
            </div>
          </Show>
          <div class="float-tip-hint">{c().hint}</div>
        </div>
      )}
    </Show>
  );
}
