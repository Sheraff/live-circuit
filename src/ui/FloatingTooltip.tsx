import { createEffect, For, Show } from "solid-js";
import type { PieceDefinition, PlacedPiece, Side, TileKind } from "../engine/types";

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
  /** Optional permanent hardware/cell mechanic note (e.g. Armor stopping piercing Cryo beams). */
  mechanicNote?: string;
  /** Optional calm one-line edit-persistence note (e.g. orb or switch persistence across edits). */
  note?: string;
  /** Render the footer hint as a crisp bolted-down tag instead of edit instructions. */
  lockedTag?: boolean;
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

const ARMOR_MECHANIC_NOTE = "Armor — stops Cryo & Siphon beams behind it";
const SIPHON_MECHANIC_NOTE = "Armor blocks beam · Capacitor bank is safe";

/**
 * Concise 3–6 word functional taglines for EVERY piece. The tooltip title is always the canonical
 * `def.name` from `pieces.ts`; these only describe what the part does.
 */
const BRIEF_DESC: Record<string, string> = {
  // Player kit — single tiles
  pulse_core: "Emits a 2-orb every 2 ticks",
  heavy_core: "Emits a 3-orb every 3 ticks",
  straight_pipe: "Carries orbs straight through",
  elbow_pipe: "Bends orbs 90 degrees",
  capacitor: "First orb lights a 3-tick fuse; releases sum",
  rail_cannon: "Orb value hits rival HP",
  aegis_clamp: "Orb becomes a 1-tick shield",
  cryo_rail: "Pierces column · Armor stops beam",
  siphon: "Tractor beam · steals 1st orb in column, exits side",
  reflector: "Mirror plate · bounces Cryo & Siphon back · outputs loot",
  alternator_gate: "Alternates orbs between two outputs",
  splitter_wedge: "Splits each orb in half",
  crossover_bridge: "Two lanes cross without clashing",
  booster_coil: "Adds +2 to every orb",
  doubler: "Doubles every passing orb (2×)",
  echo_frame: "Echoes orbs back once · +IN merges arrivals",
  harmonic_resonator: "Equal-value twin arrivals both double",
  shuttle_doubler: "2× head slides to sibling track on trigger",
  pingpong_shuttle: "Skim + Shuttle 2×: doubled main & side lanes",
  // Player kit — multi-tile modules
  overclock_arm: "2× multiplier, elbow & Armor counterweight",
  t_regulator: "Every second orb shields you",
  boost_elbow: "+2, then shifts one column east",
  boost_cannon: "+2 boost straight into cannon",
  split_guard: "Half shields you, half flows",
  core_elbow: "Pulse core with built-in bend",
  cap_elbow: "Capacitor (3-tick lit fuse) with built-in bend",
  fuse_cannon: "Capacitor (3-tick fuse) welded into cannon",
  tuning_fork: "Latched tines ring Resonator: 3-lane volley",
  hijack_cannon: "Siphon + Cannon · steals orb & fires it next tick",
  lightning_rod: "Retaliation + Cryo · HP lost freezes their column",
  // Player kit — automation parts
  armor_block: ARMOR_MECHANIC_NOTE,
  combiner: "Merges simultaneous orbs into one",
  mana_sink: "Orb banks +1 mana next turn",
  sync_gate: "Holds orbs, fires both together",
  resonator: "Wings pass, core emits their sum",
  retaliation_core: "Emits the HP you lost",
  overflow_core: "Emits your unused shield",
  skim_pipe: "Peels a 1-orb off sideways",
  portal_in: "Warps orbs to Portal Out",
  portal_out: "Wormhole exit, emits next tick",
  rotary_core: "2-orb core alternating N / E",
  momentum_straight: "Adds +1 momentum (+1, +2, +3… · fades −1 off-rail)",
  momentum_elbow: "Turns +1 momentum (+1, +2, +3… · fades −1 off-rail)",
  // Player kit — welded automation modules
  momentum_bar: "Two Momentum Rails (+1, then +2)",
  skim_dynamo: "Peels 1-orb into welded +1M Dynamo",
  forge_junction: "Merges simultaneous orbs, then +2",
  retaliation_elbow: "HP lost fires back +1 & streaking",
  overflow_cannon: "Unused shield fires back next tick",
  flywheel_base: "Combiner + reversed Splitter loop base",
  // Rival kit
  enemy_emitter: "Emits a 2-orb every 2 ticks",
  enemy_heavy_emitter: "Emits a 3-orb every 3 ticks",
  enemy_slow_emitter: "Emits a 2-orb every 3 ticks",
  enemy_conduit: "Carries orbs toward you",
  enemy_elbow: "Bends orbs 90 degrees",
  enemy_multiplier: "Doubles every passing orb",
  enemy_adder: "Adds +2 to every orb",
  enemy_accumulator: "First orb lights a 3-tick fuse; releases sum",
  enemy_alternator: "Alternates orbs between two outputs",
  enemy_splitter: "Splits each orb in half",
  enemy_crossover: "Two lanes cross without clashing",
  enemy_cannon: "Orb value hits your HP",
  enemy_barrier: "Orb becomes a rival shield",
  enemy_cryo: "Pierces your column · Armor stops beam",
  enemy_siphon: "Tractor beam · steals 1st orb in column, exits side",
  enemy_reflector: "Mirror plate · bounces Cryo & Siphon back · outputs loot",
  enemy_spacer: ARMOR_MECHANIC_NOTE,
  enemy_boost_cannon: "+2 boost straight into cannon",
  enemy_split_guard: "Half shields rival, half flows",
  enemy_t_shield: "Every second orb shields rival",
  enemy_overclock_arm: "2× multiplier, elbow & Armor counterweight",
  enemy_boost_cryo: "+2 boost into 2-tick piercing freeze",
  enemy_core_doubler: "Heavy core doubled: 6-orb blasts",
  enemy_rail_spur: "Two Momentum Rails (+1, then +2)",
  enemy_resonator: "Wings pass, core emits their sum",
  enemy_momentum_straight: "Adds +1 momentum (+1, +2, +3… · fades −1 off-rail)",
  enemy_momentum_elbow: "Turns +1 momentum (+1, +2, +3… · fades −1 off-rail)",
  enemy_skim_pipe: "Peels a 1-orb off sideways",
  enemy_combiner: "Merges simultaneous orbs into one",
  enemy_capacitor: "First orb lights a 3-tick fuse; releases sum",
  enemy_flywheel_base: "Combiner + reversed Splitter loop base",
  enemy_rotary_core: "2-orb core alternating S / W",
  enemy_shuttle_doubler: "2× head slides to sibling track on trigger",
  enemy_echo_frame: "Echoes orbs back once · +IN merges arrivals",
  enemy_pingpong_shuttle: "Skim + Shuttle 2×: doubled main & side lanes",
  enemy_sync_gate: "Holds orbs, fires both together",
  enemy_portal_in: "Warps orbs to rival Portal Out",
  enemy_portal_out: "Rival wormhole exit, emits next tick",
  enemy_retaliation_core: "Emits the HP rival lost",
  enemy_overflow_core: "Emits rival unused shield",
  enemy_fuse_cannon: "Capacitor (3-tick fuse) welded into cannon",
  enemy_tuning_fork: "Latched tines ring Resonator: 3-lane volley",
  enemy_hijack_cannon: "Siphon + Cannon · steals orb & fires it next tick",
  enemy_lightning_rod: "Retaliation + Cryo · HP lost freezes their column",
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

/** Live status pills for a placed piece, only when meaningful. */
export function pieceStats(piece: PlacedPiece, def: PieceDefinition): TooltipStat[] {
  const stats: TooltipStat[] = [];
  const orbs = piece.cellStates.filter((c) => c.orb).map((c) => c.orb!.value);
  if (orbs.length > 0) stats.push({ label: `Orb ${orbs.join(" · ")}`, tone: "orb" });
  const maxStreak = piece.cellStates.reduce((m, c) => Math.max(m, c.orb?.momentumStreak ?? 0), 0);
  if (maxStreak > 0) {
    stats.push({ label: `Streak »${maxStreak} · next +${maxStreak + 1}`, tone: "charge" });
  }
  def.cells.forEach((cell, i) => {
    const st = piece.cellStates[i];
    if (!st) return;
    if (cell.kind === "accumulator") {
      if (st.storedValue > 0) {
        stats.push({ label: `Charge ${st.storedValue}`, tone: "charge" });
        if (st.countdown > 0) {
          stats.push({ label: st.countdown === 1 ? "Releases next tick" : `Fuse ${st.countdown}t`, tone: "charge" });
        }
      } else if (st.orb !== null) {
        stats.push({ label: "Released · exits next tick", tone: "charge" });
      } else {
        stats.push({ label: "Idle until charged", tone: "neutral" });
      }
      return;
    }
    if ((cell.kind === "producer" || cell.kind === "rotary_producer") && st.countdown > 0) {
      stats.push({ label: st.countdown === 1 ? "Fires next tick" : `Fires in ${st.countdown}`, tone: "neutral" });
    }
  });
  const syncIndices = def.cells.flatMap((c, i) => (c.kind === "sync_gate" ? [i] : []));
  if (syncIndices.length >= 2) {
    const loadedCount = syncIndices.filter((i) => {
      const st = piece.cellStates[i];
      return st && st.orb !== null && st.frozenTurns === 0;
    }).length;
    if (loadedCount > 0 && loadedCount < syncIndices.length) {
      stats.push({ label: "Holding · awaiting partner", tone: "charge" });
    }
  }
  const frozen = frozenTurns(piece);
  if (frozen > 0) stats.push({ label: `Frozen ${frozen}t`, tone: "ice" });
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
  hoveredCellKind?: TileKind,
): TooltipContent {
  const hasArmorCell = def.cells.length > 1 && def.cells.some((c) => c.kind === "spacer");
  const hasSiphonCell = def.cells.some((c) => c.kind === "siphon_sink");
  const mechanicNote =
    hoveredCellKind === "spacer" && def.cells.length > 1
      ? ARMOR_MECHANIC_NOTE
      : hasArmorCell
        ? ARMOR_MECHANIC_NOTE
        : hasSiphonCell
          ? SIPHON_MECHANIC_NOTE
          : undefined;
  const base = {
    key: `${side}:${piece.instanceId}:${hoveredCellKind ?? "all"}`,
    title: def.name,
    desc: plainDescription(def),
    stats: pieceStats(piece, def),
    mechanicNote,
  };
  if (side !== "player") return { ...base, hint: "Rival part" };
  if (piece.locked) return { ...base, hint: "🔒 Bolted down", lockedTag: true };
  if (frozenTurns(piece) > 0) return { ...base, hint: "Frozen · can't edit" };
  const stats = removeCost < 0 ? [...base.stats, { label: `Drop ${costLabel(removeCost)}`, tone: "neutral" as const }] : base.stats;
  const hasOrb = piece.cellStates.some((c) => c.orb !== null || c.secondaryOrb !== null);
  const hasCharge = piece.cellStates.some((c) => c.storedValue > 0);
  const hasSwitch = def.cells.some((c) => c.kind === "alternator" || c.kind === "rotary_producer");
  const hasShuttle = def.cells.some((c) => c.kind === "shuttle_doubler");
  let note: string | undefined;
  if (hasOrb && hasCharge) note = "Rotate/flip keeps orb & fuse · move resets";
  else if (hasCharge) note = "Rotate/flip keeps charge & fuse · move resets";
  else if (hasOrb && hasSwitch) note = "Rotate/flip keeps orb & switch · move resets";
  else if (hasOrb && hasShuttle) note = "Rotate/flip keeps orb & 2× head · move resets";
  else if (hasOrb) note = "Rotate/flip keeps orb · move drops it";
  else if (hasSwitch) note = "Switch survives rotate/flip · resets on move";
  else if (hasShuttle) note = "2× head survives rotate/flip · resets on move";
  return {
    ...base,
    stats,
    costLabel: costLabel(rotateCost),
    costTitle: rotateCost < 0 ? "Rotate back: refund" : "Rotate cost",
    note,
    hint: rotateHint(rotateCost),
  };
}

/** Tooltip content for a part waiting in the Left Parts Bin. */
export function dockPieceTooltip(trayId: string, def: PieceDefinition, mana: number): TooltipContent {
  const hasArmorCell = def.cells.length > 1 && def.cells.some((c) => c.kind === "spacer");
  const hasSiphonCell = def.cells.some((c) => c.kind === "siphon_sink");
  return {
    key: `dock:${trayId}`,
    title: def.name,
    costLabel: costLabel(def.cost),
    costTitle: "Place cost",
    desc: plainDescription(def),
    stats: [],
    mechanicNote: hasArmorCell ? ARMOR_MECHANIC_NOTE : hasSiphonCell ? SIPHON_MECHANIC_NOTE : undefined,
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
          <Show when={c().mechanicNote}>
            {(m) => <div class="float-tip-mechanic">{m()}</div>}
          </Show>
          <Show when={c().note}>
            {(n) => <div class="float-tip-note">{n()}</div>}
          </Show>
          <div class="float-tip-hint">
            <Show when={c().lockedTag} fallback={c().hint}>
              <span class="float-tip-locked-tag">{c().hint}</span>
            </Show>
          </div>
        </div>
      )}
    </Show>
  );
}
