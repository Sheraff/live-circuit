import { createMemo, For, Show } from "solid-js";
import type { PieceDefinition, PieceDefs, Rotation, TrayItem } from "../engine/types";
import { PieceMiniSvg } from "./PieceMiniSvg";

/** Number of parts reachable with the `1`–`8` hotkeys. */
export const DOCK_HOTKEY_SLOTS = 8;

/** Part-card icon size (px). */
const CARD_ICON_SIZE = 50;

/** Ultra-short Parts Bin labels: the icon carries the shape, the label just names it. */
const PART_LABEL: Record<string, string> = {
  elbow_pipe: "Elbow",
  straight_pipe: "Pipe",
  overclock_arm: "×2 Arm",
  booster_coil: "+2 Coil",
  boost_elbow: "+2 Bend",
  alternator_gate: "Switch",
  splitter_wedge: "Split",
  crossover_bridge: "Cross",
  capacitor: "Cap",
  t_regulator: "T-Shield",
  pulse_core: "Core",
  heavy_core: "Heavy",
  rail_cannon: "Cannon",
  aegis_clamp: "Shield",
  cryo_rail: "Cryo",
  twin_bus: "Twin",
};

export function partLabel(def: PieceDefinition): string {
  return PART_LABEL[def.id] ?? def.name;
}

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
  /** A placed board piece is being dragged: the bin becomes a "return" drop zone. */
  removeZone: boolean;
  /** Engine cost of returning the dragged piece (`< 0` = refund, e.g. a piece placed this turn). */
  removeCost?: number;
  /** Tick animation in progress or combat over. */
  locked: boolean;
  railRef?: (el: HTMLElement) => void;
  onItemPointerDown: (trayId: string, defId: string, e: PointerEvent) => void;
  onItemHover: (info: DockHoverInfo | null) => void;
}

type ManaSegState = "filled" | "preview" | "empty";

/** Left Parts Bin: vertical rail of flat real-shape part cards under a rectangular ink mana battery. */
export function PieceDock(props: PieceDockProps) {
  const manaSegs = createMemo(() => {
    const mana = Math.max(0, props.mana);
    const spend = Math.min(Math.max(0, props.previewCost), mana);
    return Array.from({ length: Math.max(0, props.maxMana) }, (_, i) => {
      const state: ManaSegState = i < mana - spend ? "filled" : i < mana ? "preview" : "empty";
      return { i, state };
    });
  });

  return (
    <aside
      ref={(el) => props.railRef?.(el)}
      class={["parts-rail", { "parts-rail--remove-zone": props.removeZone }]}
      aria-label="Parts bin"
    >
      <header class="parts-header">
        <span class="parts-title">Parts</span>
        <span
          class="mana-battery"
          title={`${props.mana} / ${props.maxMana} mana`}
          aria-label={`${props.mana} of ${props.maxMana} mana`}
        >
          <span class="mana-segs">
            <For each={manaSegs()} keyed={(seg) => seg.i}>
              {(seg) => <span class={["mana-seg", `mana-seg--${seg().state}`]} />}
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
            const costSegs = () => Array.from({ length: def()?.cost ?? 0 }, (_, i) => i);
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
                    aria-label={`${d().name}, costs ${d().cost} mana`}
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
                    <span class="part-card-icon">
                      <PieceMiniSvg def={d()} rotation={iconRotation()} size={CARD_ICON_SIZE} />
                    </span>
                    <span class="part-card-body">
                      <span class="part-card-name">{partLabel(d())}</span>
                      <span class="part-card-meta">
                        <span class="part-cost-segs" aria-hidden="true">
                          <For each={costSegs()} keyed={(n) => n}>
                            {() => <span class="part-cost-seg" />}
                          </For>
                          <span class="part-cost-num">{d().cost}</span>
                        </span>
                        <Show when={index() < DOCK_HOTKEY_SLOTS}>
                          <span class="part-hotkey" aria-hidden="true">
                            {index() + 1}
                          </span>
                        </Show>
                      </span>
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
