import { For, Match, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";

export interface HelpModalProps {
  onClose: () => void;
}

type GlyphKind =
  | "orb"
  | "socket"
  | "track"
  | "cold"
  | "leak"
  | "order"
  | "echo"
  | "forecast"
  | "spine"
  | "battery"
  | "lap";

interface GrammarRow {
  glyph: GlyphKind;
  title: string;
  body: string;
}

const GRAMMAR: GrammarRow[] = [
  { glyph: "orb", title: "Amber circle = orb", body: "The number is its value. Amber is used for live orbs only." },
  { glyph: "socket", title: "Nozzle ▶ into socket ∪", body: "An orb only passes where an output nozzle meets the next tile's input socket." },
  { glyph: "track", title: "Ink track = powered", body: "Solid ink is a live path from a producer. Grey is idle." },
  { glyph: "leak", title: "Vermilion cap = leak", body: "An open output port. Orbs that leave through it are lost." },
  { glyph: "order", title: "Shields before damage", body: "Each tick: orbs flow → shields lock in → cannons & cryo fire → machines (boosts, fusions, portals, Dynamos) → rival shifts." },
  { glyph: "echo", title: "Bottom-left grey = past", body: "What each tile did last tick." },
  { glyph: "forecast", title: "Bottom-right colour = next", body: "What each tile will do on the next tick. Updates as you build." },
  { glyph: "battery", title: "Ink battery = mana", body: "Refills every tick. Hatched = what the action costs. Teal = Dynamo bonus above the cap, this turn only." },
  { glyph: "spine", title: "Time Spine", body: "↓ hits you · ↑ hits the rival · ⛨ shield · ❄ freeze · ⊘ unused · +M mana · ⊕ fusion. Hover a chip to trace its cause; hover +1 / +2 / +3 to preview what fires." },
  { glyph: "lap", title: "Victory lap", body: "Win and your machine keeps running, muffled. ❚❚ Pause / ▶ Watch from the banner." },
];

const GESTURES: Array<{ keys: string[]; label: string }> = [
  { keys: ["Drag"], label: "Part → board: place" },
  { keys: ["Click"], label: "Part, then cell: place" },
  { keys: ["Click"], label: "Your piece: rotate ↻" },
  { keys: ["RMB"], label: "Your piece: rotate ↺" },
  { keys: ["Drag"], label: "Your piece: move" },
  { keys: ["1M"], label: "First edit of a piece · then free" },
  { keys: ["+M"], label: "Undo an edit: refund" },
  { keys: ["Drag → bin"], label: "Return · refunds this turn's cost" },
  { keys: ["Space"], label: "Step · tap again to skip animation" },
  { keys: ["A"], label: "▶▶ Auto-run · any edit pauses" },
  { keys: ["P"], label: "Replay last tick" },
  { keys: ["R", "Q"], label: "Rotate carried / hovered" },
  { keys: ["F"], label: "Flip carried / hovered horizontally" },
  { keys: ["1", "…", "8"], label: "Pick a part" },
  { keys: ["Tab"], label: "Hold to peek +3" },
  { keys: ["Z", "X"], label: "Undo / reset turn · free" },
  { keys: ["Del"], label: "Return hovered piece" },
  { keys: ["Esc"], label: "Cancel / exit scrub / close" },
];

function Glyph(props: { kind: GlyphKind }): JSX.Element {
  return (
    <svg width="34" height="22" viewBox="0 0 34 22" aria-hidden="true" style={{ "flex-shrink": "0" }}>
      <Switch>
        <Match when={props.kind === "orb"}>
          <circle cx="17" cy="11" r="8.5" fill="var(--orb)" stroke="var(--ink)" stroke-width="1.5" />
          <text x="17" y="14.5" text-anchor="middle" font-size="10" font-weight="800" fill="var(--ink)">
            4
          </text>
        </Match>
        <Match when={props.kind === "socket"}>
          <polygon points="3,5 13,11 3,17" fill="var(--ink)" />
          <path d="M19 5 V13 A4 4 0 0 0 27 13 V5" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linecap="round" />
        </Match>
        <Match when={props.kind === "order"}>
          <rect x="2" y="3" width="12" height="16" rx="2" fill="#E8EEFB" stroke="var(--shield)" stroke-width="1.5" />
          <line x1="17" y1="11" x2="23" y2="11" stroke="var(--ink-3)" stroke-width="1.5" stroke-linecap="round" />
          <rect x="24" y="3" width="8" height="16" rx="2" fill="#FCEAE7" stroke="var(--dmg)" stroke-width="1.5" />
        </Match>
        <Match when={props.kind === "lap"}>
          <circle cx="17" cy="11" r="8" fill="none" stroke="var(--mult)" stroke-width="2" stroke-dasharray="11 3" />
          <polygon points="15,7.5 21,11 15,14.5" fill="var(--mult)" />
        </Match>
        <Match when={props.kind === "track"}>
          <line x1="2" y1="7" x2="32" y2="7" stroke="var(--ink)" stroke-width="3.5" stroke-linecap="round" />
          <line x1="2" y1="16" x2="32" y2="16" stroke="var(--ink-3)" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 3" />
        </Match>
        <Match when={props.kind === "leak"}>
          <line x1="2" y1="11" x2="24" y2="11" stroke="var(--ink)" stroke-width="3.5" stroke-linecap="round" />
          <rect x="24" y="5" width="6" height="12" rx="1.5" fill="var(--dmg)" />
        </Match>
        <Match when={props.kind === "echo"}>
          <rect x="1" y="1" width="32" height="20" rx="3" fill="var(--slab)" stroke="var(--hairline)" />
          <rect x="3" y="12" width="16" height="7" rx="1.5" fill="var(--paper)" stroke="var(--ink-3)" stroke-width="0.8" />
          <text x="11" y="17.6" text-anchor="middle" font-size="5.5" font-weight="700" fill="var(--ink-2)">
            −4
          </text>
        </Match>
        <Match when={props.kind === "forecast"}>
          <rect x="1" y="1" width="32" height="20" rx="3" fill="var(--slab)" stroke="var(--hairline)" />
          <rect x="15" y="12" width="16" height="7" rx="1.5" fill="#FCEAE7" stroke="var(--dmg)" stroke-width="0.8" />
          <text x="23" y="17.6" text-anchor="middle" font-size="5.5" font-weight="700" fill="var(--dmg)">
            −6
          </text>
        </Match>
        <Match when={props.kind === "battery"}>
          <rect x="2" y="4" width="8" height="14" rx="1.5" fill="var(--ink)" />
          <rect x="13" y="4" width="8" height="14" rx="1.5" fill="none" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="2 1.5" />
          <rect x="24" y="4" width="8" height="14" rx="1.5" fill="none" stroke="var(--mat-mark)" stroke-width="1.5" />
        </Match>
        <Match when={props.kind === "spine"}>
          <rect x="1" y="2" width="32" height="7" rx="1.5" fill="var(--slab)" stroke="var(--hairline)" />
          <rect x="1" y="13" width="32" height="7" rx="1.5" fill="#FFFFFF" stroke="var(--ink)" stroke-dasharray="2.5 1.5" />
          <text x="4" y="18.4" font-size="5.5" font-weight="800" fill="var(--ink)">
            +2
          </text>
        </Match>
      </Switch>
    </svg>
  );
}

/** Concise paper/ink visual quick reference for the bone-white grammar and direct gestures. */
export function HelpModal(props: HelpModalProps) {
  return (
    <div class="modal-backdrop" onClick={() => props.onClose()}>
      <div
        class="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Quick reference"
        onClick={(e) => e.stopPropagation()}
      >
        <header class="modal-header">
          <h2 class="modal-title">Quick Reference</h2>
          <button type="button" class="icon-btn" aria-label="Close" title="Close (Esc)" onClick={() => props.onClose()}>
            ✕
          </button>
        </header>
        <div class="modal-body">
          <p style={{ margin: 0, color: "var(--ink-2)", "font-size": "12px", "line-height": "1.5" }}>
            Route orbs from producers into cannons, shields and cryo rails. Nothing moves until you press STEP.
            Reduce the rival to 0 HP — if you both drop on the same tick, you still win.
          </p>
          <div style={{ display: "flex", "flex-direction": "column", gap: "7px" }}>
            <For each={GRAMMAR} keyed={(g) => g.glyph}>
              {(g) => (
                <div style={{ display: "flex", "align-items": "center", gap: "10px" }}>
                  <Glyph kind={g().glyph} />
                  <span style={{ "font-size": "11.5px", "line-height": "1.4", color: "var(--ink-2)" }}>
                    <strong style={{ color: "var(--ink)", "font-weight": "700" }}>{g().title}</strong> · {g().body}
                  </span>
                </div>
              )}
            </For>
          </div>
          <div
            style={{
              display: "grid",
              "grid-template-columns": "repeat(2, minmax(0, 1fr))",
              gap: "6px 14px",
              "padding-top": "10px",
              "border-top": "1px solid var(--hairline)",
            }}
          >
            <For each={GESTURES} keyed={(g) => `${g.keys.join("+")}:${g.label}`}>
              {(g) => (
                <div style={{ display: "flex", "align-items": "center", gap: "7px", "font-size": "11px", "min-width": "0" }}>
                  <span style={{ display: "inline-flex", gap: "3px", "flex-shrink": "0", "min-width": "62px" }}>
                    <For each={g().keys} keyed={(k) => k}>
                      {(k) => <span class="kbd">{k()}</span>}
                    </For>
                  </span>
                  <span style={{ color: "var(--ink-2)" }}>{g().label}</span>
                </div>
              )}
            </For>
          </div>
        </div>
        <footer class="modal-footer">
          <button type="button" class="btn btn--primary" onClick={() => props.onClose()}>
            Got it
          </button>
        </footer>
      </div>
    </div>
  );
}
