import { For, Show } from "solid-js";
import type { CampaignArc } from "../content";
import type { EncounterDefinition } from "../engine";

export interface CampaignModalProps {
  arcs: readonly CampaignArc[];
  reflectorAuditionLevels: readonly EncounterDefinition[];
  prototypeLevels: readonly EncounterDefinition[];
  legacyLevels: readonly EncounterDefinition[];
  workbench: EncounterDefinition;
  currentEncounterId: string;
  completedIds: ReadonlySet<string>;
  onSelect: (encounterId: string) => void;
  onClose: () => void;
}

type TierKind = "mid" | "boss" | null;

function levelTier(enc: EncounterDefinition): TierKind {
  if (enc.levelKind === "mid") return "mid";
  if (enc.levelKind === "boss") return "boss";
  return null;
}

function padTwo(n: number): string {
  return String(n).padStart(2, "0");
}

/** Braun-minimal campaign rail & sandbox/test-lab level selector modal. */
export function CampaignModal(props: CampaignModalProps) {
  const countCleared = (levels: readonly EncounterDefinition[]) =>
    levels.reduce((acc, enc) => acc + (props.completedIds.has(enc.id) ? 1 : 0), 0);

  const totalCampaignLevels = () => props.arcs.reduce((sum, a) => sum + a.levels.length, 0);
  const totalCampaignCleared = () => props.arcs.reduce((sum, a) => sum + countCleared(a.levels), 0);

  return (
    <div class="modal-backdrop" onClick={() => props.onClose()}>
      <div
        class="modal-card campaign-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Campaign and level selector"
        onClick={(e) => e.stopPropagation()}
      >
        <header class="modal-header campaign-modal-header">
          <div class="campaign-modal-heading">
            <h2 class="modal-title">Campaign</h2>
            <span
              class={[
                "campaign-progress-pill",
                {
                  "campaign-progress-pill--done":
                    totalCampaignLevels() > 0 && totalCampaignCleared() === totalCampaignLevels(),
                },
              ]}
            >
              {totalCampaignCleared()} / {totalCampaignLevels()} cleared
            </span>
          </div>
          <button
            type="button"
            class="icon-btn"
            aria-label="Close"
            title="Close (Esc)"
            onClick={() => props.onClose()}
          >
            ✕
          </button>
        </header>

        <div class="modal-body campaign-body">
          <For each={props.arcs} keyed={(arc) => arc.id}>
            {(arc) => {
              const cleared = () => countCleared(arc().levels);
              return (
                <section class="campaign-arc" aria-label={`Arc ${arc().index}: ${arc().title}`}>
                  <div class="campaign-arc-head">
                    <div class="campaign-arc-identity">
                      <span class="campaign-arc-tag">ARC {arc().index}</span>
                      <h3 class="campaign-arc-title">{arc().title}</h3>
                      <span class="campaign-arc-sub">{arc().subtitle}</span>
                    </div>
                    <span class="campaign-arc-count">
                      {cleared()}/{arc().levels.length}
                    </span>
                  </div>

                  <div class="campaign-grid">
                    <For each={arc().levels} keyed={(enc) => enc.id}>
                      {(enc, idx) => {
                        const isActive = () => props.currentEncounterId === enc().id;
                        const isDone = () => props.completedIds.has(enc().id);
                        const tier = () => levelTier(enc());
                        return (
                          <button
                            type="button"
                            class={[
                              "campaign-card",
                              {
                                "campaign-card--active": isActive(),
                                "campaign-card--completed": isDone(),
                                "campaign-card--mid": tier() === "mid",
                                "campaign-card--boss": tier() === "boss",
                              },
                            ]}
                            aria-current={isActive() ? "page" : undefined}
                            title={`${padTwo(idx() + 1)} · ${enc().name} — ${enc().subtitle} (${enc().boardWidth}×${enc().boardHeight})`}
                            onClick={() => props.onSelect(enc().id)}
                          >
                            <div class="campaign-card-top">
                              <span class="campaign-card-num">{padTwo(idx() + 1)}</span>
                              <span class="campaign-card-badges">
                                <Show when={tier() === "mid"}>
                                  <span class="campaign-tier campaign-tier--mid">MID ★</span>
                                </Show>
                                <Show when={tier() === "boss"}>
                                  <span class="campaign-tier campaign-tier--boss">BOSS ☠</span>
                                </Show>
                                <Show when={isDone()}>
                                  <span class="campaign-check" aria-label="Completed" title="Completed">
                                    ✓
                                  </span>
                                </Show>
                              </span>
                            </div>

                            <div class="campaign-card-main">
                              <span class="campaign-card-title">{enc().name}</span>
                              <span class="campaign-card-sub">{enc().subtitle}</span>
                            </div>

                            <div class="campaign-card-foot">
                              <span class="campaign-card-grid">
                                {enc().boardWidth}×{enc().boardHeight}
                              </span>
                              <Show when={isActive()}>
                                <span class="campaign-card-now">NOW</span>
                              </Show>
                            </div>
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </section>
              );
            }}
          </For>

          <section class="campaign-lab" aria-label="Sandbox and Test Lab">
            <div class="campaign-lab-head">
              <span class="campaign-lab-label">Sandbox &amp; Test Lab</span>
            </div>

            <button
              type="button"
              class={[
                "campaign-workbench-card",
                { "campaign-workbench-card--active": props.currentEncounterId === props.workbench.id },
              ]}
              aria-current={props.currentEncounterId === props.workbench.id ? "page" : undefined}
              onClick={() => props.onSelect(props.workbench.id)}
            >
              <span class="campaign-workbench-left">
                <span class="campaign-workbench-dot" aria-hidden="true" />
                <span class="campaign-workbench-name">{props.workbench.name}</span>
                <span class="campaign-workbench-meta">
                  {props.workbench.boardWidth}×{props.workbench.boardHeight} · ∞ HP · Sandbox
                </span>
              </span>
              <span class="campaign-workbench-action">
                {props.currentEncounterId === props.workbench.id ? "ACTIVE" : "OPEN →"}
              </span>
            </button>

            <Show when={props.reflectorAuditionLevels.length > 0}>
              <div class="campaign-legacy-group">
                <span class="campaign-legacy-label">Reflector Audition (Playable Puzzles)</span>
                <div class="campaign-legacy-grid">
                  <For each={props.reflectorAuditionLevels} keyed={(enc) => enc.id}>
                    {(enc, idx) => {
                      const isActive = () => props.currentEncounterId === enc().id;
                      const isDone = () => props.completedIds.has(enc().id);
                      return (
                        <button
                          type="button"
                          class={[
                            "campaign-legacy-card",
                            {
                              "campaign-legacy-card--active": isActive(),
                              "campaign-legacy-card--completed": isDone(),
                            },
                          ]}
                          aria-current={isActive() ? "page" : undefined}
                          title={`Audition ${idx() + 1} · ${enc().name} — ${enc().subtitle} (${enc().boardWidth}×${enc().boardHeight})`}
                          onClick={() => props.onSelect(enc().id)}
                        >
                          <div class="campaign-legacy-top">
                            <span class="campaign-legacy-name">
                              {idx() + 1}. {enc().name}
                            </span>
                            <Show when={isDone()}>
                              <span class="campaign-check" aria-label="Completed" title="Completed">
                                ✓
                              </span>
                            </Show>
                          </div>
                          <div class="campaign-legacy-foot">
                            <span class="campaign-legacy-sub">{enc().subtitle}</span>
                            <span class="campaign-card-grid">
                              {enc().boardWidth}×{enc().boardHeight}
                            </span>
                          </div>
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>
            </Show>

            <Show when={props.prototypeLevels.length > 0}>
              <div class="campaign-legacy-group">
                <span class="campaign-legacy-label">Prototype Lab (Pre-Built Test Machines)</span>
                <div class="campaign-legacy-grid">
                  <For each={props.prototypeLevels} keyed={(enc) => enc.id}>
                    {(enc, idx) => {
                      const isActive = () => props.currentEncounterId === enc().id;
                      const isDone = () => props.completedIds.has(enc().id);
                      return (
                        <button
                          type="button"
                          class={[
                            "campaign-legacy-card",
                            {
                              "campaign-legacy-card--active": isActive(),
                              "campaign-legacy-card--completed": isDone(),
                            },
                          ]}
                          aria-current={isActive() ? "page" : undefined}
                          title={`Proto ${idx() + 1} · ${enc().name} — ${enc().subtitle} (${enc().boardWidth}×${enc().boardHeight})`}
                          onClick={() => props.onSelect(enc().id)}
                        >
                          <div class="campaign-legacy-top">
                            <span class="campaign-legacy-name">
                              {idx() + 1}. {enc().name}
                            </span>
                            <Show when={isDone()}>
                              <span class="campaign-check" aria-label="Completed" title="Completed">
                                ✓
                              </span>
                            </Show>
                          </div>
                          <div class="campaign-legacy-foot">
                            <span class="campaign-legacy-sub">{enc().subtitle}</span>
                            <span class="campaign-card-grid">
                              {enc().boardWidth}×{enc().boardHeight}
                            </span>
                          </div>
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>
            </Show>

            <div class="campaign-legacy-group">
              <span class="campaign-legacy-label">Legacy Test Levels</span>
              <div class="campaign-legacy-grid">
                <For each={props.legacyLevels} keyed={(enc) => enc.id}>
                  {(enc) => {
                    const isActive = () => props.currentEncounterId === enc().id;
                    const isDone = () => props.completedIds.has(enc().id);
                    return (
                      <button
                        type="button"
                        class={[
                          "campaign-legacy-card",
                          {
                            "campaign-legacy-card--active": isActive(),
                            "campaign-legacy-card--completed": isDone(),
                          },
                        ]}
                        aria-current={isActive() ? "page" : undefined}
                        title={`${enc().name} — ${enc().subtitle} (${enc().boardWidth}×${enc().boardHeight})`}
                        onClick={() => props.onSelect(enc().id)}
                      >
                        <div class="campaign-legacy-top">
                          <span class="campaign-legacy-name">{enc().name}</span>
                          <Show when={isDone()}>
                            <span class="campaign-check" aria-label="Completed" title="Completed">
                              ✓
                            </span>
                          </Show>
                        </div>
                        <div class="campaign-legacy-foot">
                          <span class="campaign-legacy-sub">{enc().subtitle}</span>
                          <span class="campaign-card-grid">
                            {enc().boardWidth}×{enc().boardHeight}
                          </span>
                        </div>
                      </button>
                    );
                  }}
                </For>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
