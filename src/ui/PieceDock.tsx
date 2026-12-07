import { createMemo, For, Show } from "solid-js";
import type { PieceDefinition, PieceDefs, Rotation, TrayItem } from "../engine/types";
import { PieceMiniSvg } from "./PieceMiniSvg";

/** Number of parts reachable with the `1`–`8` hotkeys. */
export const DOCK_HOTKEY_SLOTS = 8;

/** Part-card icon size (px): generous, nameless silhouettes — the shape IS the label. */
const CARD_ICON_SIZE = 68;

/** `"Drop · +2M"` (refund) / `"Drop · free"` for the remove overlay, from the engine's remove cost. */
export function dropLabel(removeCost: number): string {
  return removeCost < 0 ? `Drop · +${-removeCost}M` : "Drop · free";
}

export interface DockHoverInfo {
  trayId: string;
  defId: string;
  rect: { left: number; top: number; right: number; bottom: number };
}

export interface PieceDockProps {
  tray: readonly TrayItem[];
  pieceDefs: PieceDefs;
  mana: number;
  maxMana: number;
  /** Mana the hovered / carried action would spend (drawn as hatched battery segments). */
  previewCost: number;
  /** Tray item currently carried in click-pick mode. */
  pickedTrayId: string | null;
  /** Tray item currently being dragged out of the bin. */
  draggingTrayId: string | null;
  /** Rotation of the carried part, mirrored on its card icon. */
  carriedRotation?: Rotation;
  /** Horizontal flip of the carried part, mirrored on its card icon. */
  carriedFlipped?: boolean;
  /** A placed board piece is being dragged: the bin becomes a "return" drop zone. */
  removeZone: boolean;
  /** Engine cost of returning the dragged piece (`< 0` = refund, e.g. a piece placed this turn). */
  removeCost?: number;
  /** Tick animation in progress or combat over. */
  locked: boolean;
  /** Optional custom thumbnail renderer (used in 3D mode to show offscreen-rendered 3D part cards). */
  renderIcon?: (def: PieceDefinition, rotation: Rotation, flipped: boolean) => string | null;
  railRef?: (el: HTMLElement) => void;
  onItemPointerDown: (trayId: string, defId: string, e: PointerEvent) => void;
  onItemHover: (info: DockHoverInfo | null) => void;
}

type ManaSegState = "filled" | "preview" | "empty";

export interface ManaSeg {
  i: number;
  state: ManaSegState;
  /** Dynamo surplus above `maxMana` (glowing emerald-teal `.mana-seg--bonus`). */
  bonus: boolean;
}

/**
 * Battery segments: `max(maxMana, mana)` cells. Indices `< maxMana` are the regular cap; any
 * Dynamo surplus beyond it renders as bonus segments. The action preview spends from the top
 * (bonus first), so hovering a part dims exactly the cells it would consume.
 */
export function manaSegments(mana: number, maxMana: number, previewCost: number): ManaSeg[] {
  const have = Math.max(0, Math.floor(mana));
  const cap = Math.max(0, Math.floor(maxMana));
  const spend = Math.min(Math.max(0, previewCost), have);
  return Array.from({ length: Math.max(cap, have) }, (_, i) => {
    const state: ManaSegState = i < have - spend ? "filled" : i < have ? "preview" : "empty";
    return { i, state, bonus: i >= cap };
  });
}

/**
 * Left Parts Bin: a 2-column grid of nameless large-silhouette part cards under a rectangular ink
 * mana battery. Canonical names live in the hover tooltip and in `aria-label` / `title`.
 */
export function PieceDock(props: PieceDockProps) {
  const manaSegs = createMemo(() => manaSegments(props.mana, props.maxMana, props.previewCost));
  const bonusMana = () => Math.max(0, props.mana - props.maxMana);

  return (
    <aside
      ref={(el) => props.railRef?.(el)}
      class={["parts-rail", { "parts-rail--remove-zone": props.removeZone }]}
      aria-label="Parts bin"
    >
      <header class="parts-header">
        <span class="parts-title">Parts</span>
        <span
          class={["mana-battery", { "mana-battery--bonus": bonusMana() > 0 }]}
          title={`${props.mana} / ${props.maxMana} mana${bonusMana() > 0 ? ` (+${bonusMana()} Dynamo bonus)` : ""}`}
          aria-label={`${props.mana} of ${props.maxMana} mana${bonusMana() > 0 ? `, ${bonusMana()} bonus` : ""}`}
        >
          <span class="mana-segs">
            <For each={manaSegs()} keyed={(seg) => seg.i}>
              {(seg) => (
                <span class={["mana-seg", `mana-seg--${seg().state}`, { "mana-seg--bonus": seg().bonus }]} />
              )}
            </For>
          </span>
          <span class="mana-readout">
            {props.mana}/{props.maxMana}
          </span>
        </span>
      </header>

      <div class="parts-list" role="toolbar" aria-label="Parts" aria-orientation="vertical">
        <For each={props.tray} keyed={(item) => item.trayId} fallback={<div class="parts-empty">Bin empty</div>}>
          {(item, index) => {
            const def = () => props.pieceDefs[item().defId];
            const affordable = () => (def()?.cost ?? 0) <= props.mana;
            const isPicked = () => props.pickedTrayId === item().trayId;
            const isDragging = () => props.draggingTrayId === item().trayId;
            const iconRotation = (): Rotation => (isPicked() || isDragging() ? (props.carriedRotation ?? 0) : 0);
            const iconFlipped = (): boolean => (isPicked() || isDragging() ? Boolean(props.carriedFlipped) : false);
            const costSegs = () => Array.from({ length: def()?.cost ?? 0 }, (_, i) => i);
            const thumbUrl = () => {
              const d = def();
              return d ? (props.renderIcon?.(d, iconRotation(), iconFlipped()) ?? null) : null;
            };
            return (
              <Show when={def()}>
                {(d) => (
                  <button
                    type="button"
                    class={[
                      "part-card",
                      {
                        "part-card--selected": isPicked(),
                        "part-card--dragging": isDragging(),
                        "part-card--disabled": !affordable() || props.locked,
                      },
                    ]}
                    aria-label={`${d().name}, costs ${d().cost} mana${index() < DOCK_HOTKEY_SLOTS ? `, hotkey ${index() + 1}` : ""}`}
                    title={d().name}
                    aria-pressed={isPicked() ? "true" : "false"}
                    onPointerDown={(e) => props.onItemPointerDown(item().trayId, item().defId, e)}
                    onPointerEnter={(e) => {
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      props.onItemHover({
                        trayId: item().trayId,
                        defId: item().defId,
                        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
                      });
                    }}
                    onPointerLeave={() => props.onItemHover(null)}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <Show when={index() < DOCK_HOTKEY_SLOTS}>
                      <span class="part-hotkey" aria-hidden="true">
                        {index() + 1}
                      </span>
                    </Show>
                    <span class="part-card-icon">
                      <Show
                        when={thumbUrl()}
                        fallback={<PieceMiniSvg def={d()} rotation={iconRotation()} flipped={iconFlipped()} size={CARD_ICON_SIZE} />}
                      >
                        {(url) => <img class="part-card-thumb3d" src={url()} alt="" draggable={false} />}
                      </Show>
                    </span>
                    <span class="part-card-footer" aria-hidden="true">
                      <span class="part-cost-segs">
                        <For each={costSegs()} keyed={(n) => n}>
                          {() => <span class="part-cost-seg" />}
                        </For>
                      </span>
                      <span class="part-cost-num">{d().cost}</span>
                    </span>
                  </button>
                )}
              </Show>
            );
          }}
        </For>
      </div>

      <Show when={props.removeZone}>
        <div class="parts-remove-overlay" role="status">
          <span>{dropLabel(props.removeCost ?? 0)}</span>
        </div>
      </Show>
    </aside>
  );
}
