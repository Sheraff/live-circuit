import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { cellKey, DIR_DELTA, DIRECTIONS, getBoardCellMap, getFootprint } from "../engine";
import type {
  BoardState,
  CombatState,
  PieceDefs,
  ScriptedChange,
  ScriptedEnemyEvent,
  Side,
  TickEvent,
  TickResult,
  TileKind,
} from "../engine";
import type { LastTickRecord, OrbBreadcrumbTrail } from "./uiTypes";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** `0` = NOW, `1` = NOW board with +1 chips, `2` / `3` = projected boards. */
export type ScrubStep = 0 | 1 | 2 | 3;

/** `shd-idle`: a shield raised on a tick with nothing to block (rendered dashed / muted). */
export type ChipTone = "dmg" | "out" | "shd" | "shd-idle" | "ice" | "mult" | "warn" | "script" | "neutral";

/** Causal footprint of one outcome: which cells / columns produced it. */
export interface ProvenanceFocus {
  key: string;
  playerCells: Set<string>;
  enemyCells: Set<string>;
  columns: Set<number>;
  affectedFighter?: "player" | "enemy" | "both";
}

export interface OutcomeChip extends ProvenanceFocus {
  label: string;
  tone: ChipTone;
  title: string;
}

export interface SpineTag {
  key: string;
  label: string;
  tone: ChipTone;
  /** Concise hover clarification of the iconic label. */
  title?: string;
}

export interface TimeSpineProps {
  lastTickRecord: LastTickRecord | null;
  /** NOW state the forecast was computed from (live hypothetical while editing). */
  baseState: CombatState;
  /** `simulateAhead(baseState, …, 3)`. */
  forecast: readonly TickResult[];
  pieceDefs: PieceDefs;
  scriptedEvents: readonly ScriptedEnemyEvent[];
  scrubStep: ScrubStep;
  /** Pinned (clicked) scrub step, to style the row as committed. */
  pinnedScrub: ScrubStep;
  canReplay: boolean;
  focusedKey: string | null;
  pinnedKey: string | null;
  onReplay: () => void;
  onScrubHover: (step: ScrubStep | null) => void;
  onScrubPin: (step: ScrubStep) => void;
  onChipHover: (chip: OutcomeChip | null) => void;
  onChipPin: (chip: OutcomeChip) => void;
}

/**
 * Conveyor hold (ms) after a real turn advances: the previous `+1` row stays mounted with
 * `.spine-row--leaving` while it collapses out the top, and the new `+3` row carries
 * `.spine-row--entering` while it slides in at the bottom.
 */
export const SPINE_CONVEYOR_MS = 300;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MAX_CHIPS = 8;

export function turnTag(turn: number): string {
  return `T${String(Math.max(0, turn)).padStart(2, "0")}`;
}

/** On-screen column label (1-based, matching the EngagementBus `C1…C5` ruler). */
export function columnLabel(x: number): string {
  return `C${x + 1}`;
}

/**
 * Column targeted by a scripted announcement. Content announcements use the engine's
 * 0-based column index (`"… Column C1 targeted"` → `x = 1`).
 */
export function scriptColumn(announcement: string): number | null {
  const col = /\bC(\d+)\b/.exec(announcement);
  return col ? Number(col[1]) : null;
}

/**
 * `"METRONOME OVERCLOCK: Left rail boosted"` → `"Overclock"`,
 * `"CRYO ARRAY SHIFT: Column C1 targeted"` → `"Cryo C2"` (on-screen column label).
 */
export function scriptShortLabel(announcement: string, withColumn = true): string {
  const head = (announcement.split(":")[0] ?? announcement).trim();
  const words = head.split(/\s+/).filter(Boolean);
  const pick = /CRYO/i.test(head) ? "Cryo" : (words[words.length - 1] ?? head);
  const word = pick.charAt(0).toUpperCase() + pick.slice(1).toLowerCase();
  const col = scriptColumn(announcement);
  return withColumn && col !== null ? `${word} ${columnLabel(col)}` : word;
}

interface SideCell {
  side: Side;
  key: string;
}

type Lineage = Map<number, SideCell[]>;

function addCell(lineage: Lineage, orbId: number, side: Side, x: number, y: number) {
  const list = lineage.get(orbId);
  const cell = { side, key: cellKey(x, y) };
  if (list) list.push(cell);
  else lineage.set(orbId, [cell]);
}

/** `orbId → every (side, cell)` the orb touched in the given events. */
function buildLineage(events: readonly TickEvent[], into: Lineage = new Map()): Lineage {
  for (const ev of events) {
    switch (ev.type) {
      case "produce":
      case "accumulate_release":
      case "transform":
      case "overheat":
        addCell(into, ev.orbId, ev.side, ev.x, ev.y);
        break;
      case "orb_move":
      case "orb_blocked":
        addCell(into, ev.orbId, ev.side, ev.fromX, ev.fromY);
        addCell(into, ev.orbId, ev.side, ev.toX, ev.toY);
        break;
      case "orb_spill":
        addCell(into, ev.orbId, ev.side, ev.fromX, ev.fromY);
        break;
      default:
        break;
    }
  }
  return into;
}

class FocusBuilder {
  readonly playerCells = new Set<string>();
  readonly enemyCells = new Set<string>();
  readonly columns = new Set<number>();

  constructor(
    private readonly lineage: Lineage,
    private readonly events: readonly TickEvent[],
  ) {}

  cell(side: Side, x: number, y: number): this {
    (side === "player" ? this.playerCells : this.enemyCells).add(cellKey(x, y));
    return this;
  }

  column(x: number): this {
    this.columns.add(x);
    return this;
  }

  orb(orbId: number): this {
    for (const c of this.lineage.get(orbId) ?? []) {
      (c.side === "player" ? this.playerCells : this.enemyCells).add(c.key);
    }
    return this;
  }

  /** Adds the sink cell plus the full lineage of every orb that arrived there this tick. */
  arrivalsAt(side: Side, x: number, y: number): this {
    this.cell(side, x, y);
    for (const ev of this.events) {
      if (ev.type === "orb_move" && ev.side === side && ev.toX === x && ev.toY === y) this.orb(ev.orbId);
    }
    return this;
  }

  build(key: string, affectedFighter?: "player" | "enemy" | "both"): ProvenanceFocus {
    return {
      key,
      playerCells: this.playerCells,
      enemyCells: this.enemyCells,
      columns: this.columns,
      affectedFighter,
    };
  }
}

function ownerLabel(side: Side): string {
  return side === "player" ? "You" : "Rival";
}

function possessive(side: Side): string {
  return side === "player" ? "Your" : "Rival";
}

/** `"orb"` / `"2 orbs"`. */
function countNoun(count: number, noun: string): string {
  return count > 1 ? `${count} ${noun}s` : noun;
}

// ---------------------------------------------------------------------------
// Icon-first badge vocabulary (shared by LAST chips and NEXT forecast tags)
//
// Direction: `↓` hits / affects the bottom board (you), `↑` the top board (the rival).
// ---------------------------------------------------------------------------

interface BadgeText {
  label: string;
  tone: ChipTone;
  /** Short hover clarification. */
  title: string;
}

/** `↓` for the player (bottom board), `↑` for the rival (top board). */
export function sideArrow(side: Side): "↓" | "↑" {
  return side === "player" ? "↓" : "↑";
}

/** Damage + shield on one target side, combined into a single unmistakable badge. */
export function damageBadge(target: Side, hpLoss: number, blocked: number): BadgeText | null {
  const arrow = sideArrow(target);
  const who = ownerLabel(target);
  if (hpLoss > 0) {
    return {
      label: blocked > 0 ? `${arrow} ${hpLoss} · ⛨${blocked}` : `${arrow} ${hpLoss}`,
      tone: target === "player" ? "dmg" : "out",
      title: `${who} −${hpLoss} HP${blocked > 0 ? ` (shield blocks ${blocked})` : ""}`,
    };
  }
  if (blocked > 0) return { label: `${arrow} ⛨${blocked}`, tone: "shd", title: `${possessive(target)} shield blocks ${blocked}` };
  return null;
}

/** Shield raised with nothing to block (any shield that did block is covered by {@link damageBadge}). */
export function unusedShieldBadge(side: Side, shieldGained: number, damageBlocked: number): BadgeText | null {
  if (shieldGained <= 0 || damageBlocked > 0) return null;
  return {
    label: `${sideArrow(side)} ⛨${shieldGained} ⊘`,
    tone: "shd-idle",
    title: `${possessive(side)} shield ${shieldGained} · nothing to block`,
  };
}

/**
 * Orb transform on `side`. The arrow points where the boosted orb is headed: the player's
 * orbs fly up at the rival (`↑`), the rival's down at you (`↓`).
 */
export function transformBadge(side: Side, fromValue: number, toValue: number): BadgeText {
  const arrow = side === "player" ? "↑" : "↓";
  return {
    label: `${arrow} ${fromValue}→${toValue}`,
    tone: "mult",
    title: `${possessive(side)} orb boosted ${fromValue} → ${toValue}`,
  };
}

function freezeBadge(target: Side, column: number): BadgeText {
  return {
    label: `${sideArrow(target)} ❄${columnLabel(column)}`,
    tone: "ice",
    title: `${possessive(target)} ${columnLabel(column)} frozen`,
  };
}

function orbBlockedBadge(side: Side, count: number): BadgeText {
  return {
    label: `${sideArrow(side)} ✕❄`,
    tone: "ice",
    title: `${possessive(side)} ${countNoun(count, "orb")} stopped by a frozen sink`,
  };
}

function overheatBadge(side: Side): BadgeText {
  return { label: "🔥", tone: "dmg", title: `${possessive(side)} ×2 overheated` };
}

function spillBadge(side: Side, count: number, value: number): BadgeText {
  return {
    label: `⤻ ${value}`,
    tone: "warn",
    title: `${possessive(side)} ${countNoun(count, "orb")} spilled (${value} lost)`,
  };
}

const CLASH_BADGE: BadgeText = { label: "⚡", tone: "warn", title: "Orbs clashed and cancelled" };

/** Outcome tags: `★` win, `✕` loss, `=` draw. */
export function outcomeBadge(outcome: CombatState["outcome"]): BadgeText | null {
  if (outcome === "victory") return { label: "★", tone: "mult", title: "You win" };
  if (outcome === "defeat") return { label: "✕", tone: "dmg", title: "You lose" };
  if (outcome === "draw") return { label: "=", tone: "warn", title: "Draw" };
  return null;
}

/** Plain noun for a tile kind, as players read it on the board. */
const KIND_NOUN: Record<TileKind, string> = {
  multiplier: "2×",
  adder: "+2 booster",
  shield_sink: "shield",
  damage_sink: "cannon",
  slow_sink: "Cryo",
  accumulator: "capacitor",
  alternator: "switch",
  splitter: "splitter",
  crossover: "crossover",
  producer: "emitter",
  conduit: "pipe",
  spacer: "block",
};

/** Glyph for a tile kind, for the iconic rival-shift badges (`+ ×2`, `+ ⛨`, `− +2`). */
const KIND_ICON: Record<TileKind, string> = {
  multiplier: "×2",
  adder: "+2",
  shield_sink: "⛨",
  damage_sink: "✹",
  slow_sink: "❄",
  accumulator: "▮",
  alternator: "⇄",
  splitter: "⑂",
  crossover: "✚",
  producer: "◉",
  conduit: "│",
  spacer: "▪",
};

/** Most meaningful kinds first: a piece is named after its highest-signal cell. */
const KIND_PRIORITY: readonly TileKind[] = [
  "multiplier",
  "adder",
  "shield_sink",
  "damage_sink",
  "slow_sink",
  "splitter",
  "alternator",
  "accumulator",
  "crossover",
  "producer",
  "conduit",
  "spacer",
];

function kindRank(kind: TileKind): number {
  const i = KIND_PRIORITY.indexOf(kind);
  return i < 0 ? KIND_PRIORITY.length : i;
}

function pieceKind(defId: string, pieceDefs: PieceDefs): TileKind | null {
  const def = pieceDefs[defId];
  if (!def || def.cells.length === 0) return null;
  return def.cells.reduce((best, c) => (kindRank(c.kind) < kindRank(best) ? c.kind : best), def.cells[0].kind);
}

function pieceNoun(defId: string, pieceDefs: PieceDefs): string {
  const kind = pieceKind(defId, pieceDefs);
  return kind ? KIND_NOUN[kind] : "part";
}

function pieceIcon(defId: string, pieceDefs: PieceDefs): string {
  const kind = pieceKind(defId, pieceDefs);
  return kind ? KIND_ICON[kind] : "▪";
}

/** First tile a rotated piece now feeds into on `board` (what the rival "aimed"). */
function aimTarget(
  change: Extract<ScriptedChange, { kind: "rotate" }>,
  board: BoardState,
  pieceDefs: PieceDefs,
): { noun: string; column: number } | null {
  const def = pieceDefs[change.defId];
  if (!def) return null;
  const map = getBoardCellMap(board, pieceDefs);
  for (const cell of getFootprint(def, change.x, change.y, change.toRotation)) {
    for (const dir of DIRECTIONS) {
      if (cell.ports[dir] !== "output") continue;
      const nx = cell.x + DIR_DELTA[dir].dx;
      const ny = cell.y + DIR_DELTA[dir].dy;
      const ref = map.get(cellKey(nx, ny));
      if (!ref || ref.piece.instanceId === change.instanceId) continue;
      return { noun: KIND_NOUN[ref.cellDef.kind], column: nx };
    }
  }
  return null;
}

/**
 * Plain-English text for a scripted rival change, e.g. `"Rival added 2×"`, `"Rival aimed Cryo C2"`
 * (past) or `"Rival adds shield"`, `"Rival aims Cryo C2"` (future). `board` is the rival board
 * right after the change. Falls back to the announcement's short label.
 */
export function scriptedChangeText(
  event: Extract<TickEvent, { type: "script_event" }>,
  board: BoardState | null,
  pieceDefs: PieceDefs | null,
  tense: "past" | "future",
): string {
  const past = tense === "past";
  const actions = event.actions ?? [];
  if (pieceDefs && actions.length > 0) {
    const rotate = actions.find((a): a is Extract<ScriptedChange, { kind: "rotate" }> => a.kind === "rotate");
    const placed = actions
      .filter((a) => a.kind === "place")
      .sort((a, b) => kindRank(pieceKind(a.defId, pieceDefs) ?? "spacer") - kindRank(pieceKind(b.defId, pieceDefs) ?? "spacer"));
    if (rotate) {
      const target = board ? aimTarget(rotate, board, pieceDefs) : null;
      if (target) return `Rival ${past ? "aimed" : "aims"} ${target.noun} ${columnLabel(target.column)}`;
      return `Rival ${past ? "turned" : "turns"} ${pieceNoun(rotate.defId, pieceDefs)}`;
    }
    if (placed.length > 0) return `Rival ${past ? "added" : "adds"} ${pieceNoun(placed[0].defId, pieceDefs)}`;
    const removed = actions[0];
    return `Rival ${past ? "removed" : "removes"} ${pieceNoun(removed.defId, pieceDefs)}`;
  }
  return `Rival: ${scriptShortLabel(event.announcement)}`;
}

/**
 * Iconic label for a scripted rival change: `+ ×2` (adds a part), `− ×2` (removes one), `↻ C2`
 * (re-aims at a column). `board` is the rival board right after the change.
 */
export function scriptedChangeIcon(
  event: Extract<TickEvent, { type: "script_event" }>,
  board: BoardState | null,
  pieceDefs: PieceDefs | null,
): string {
  const actions = event.actions ?? [];
  if (pieceDefs && actions.length > 0) {
    const rotate = actions.find((a): a is Extract<ScriptedChange, { kind: "rotate" }> => a.kind === "rotate");
    const placed = actions
      .filter((a) => a.kind === "place")
      .sort((a, b) => kindRank(pieceKind(a.defId, pieceDefs) ?? "spacer") - kindRank(pieceKind(b.defId, pieceDefs) ?? "spacer"));
    if (rotate) {
      const target = board ? aimTarget(rotate, board, pieceDefs) : null;
      return `↻ ${target ? columnLabel(target.column) : pieceIcon(rotate.defId, pieceDefs)}`;
    }
    if (placed.length > 0) return `+ ${pieceIcon(placed[0].defId, pieceDefs)}`;
    return `− ${pieceIcon(actions[0].defId, pieceDefs)}`;
  }
  const col = scriptColumn(event.announcement);
  return col !== null ? `↻ ${columnLabel(col)}` : "↻";
}

/** Rival cells touched by a scripted event: from its spatial `actions`, else from the encounter script. */
function scriptedCells(
  event: Extract<TickEvent, { type: "script_event" }>,
  scripted: readonly ScriptedEnemyEvent[],
  state: CombatState,
  pieceDefs: PieceDefs,
): string[] {
  const out = new Set<string>();
  for (const a of event.actions ?? []) {
    const def = pieceDefs[a.defId];
    if (!def) continue;
    const rotation = a.kind === "rotate" ? a.toRotation : a.rotation;
    for (const c of getFootprint(def, a.x, a.y, rotation)) out.add(cellKey(c.x, c.y));
  }
  if (out.size > 0) return [...out];
  const ids = new Set<string>();
  for (const ev of scripted) {
    if (ev.turn !== event.turn) continue;
    const a = ev.action;
    ids.add(a.type === "place_piece" ? a.piece.instanceId : a.instanceId);
  }
  for (const ref of getBoardCellMap(state.enemy.board, pieceDefs).values()) {
    if (ids.has(ref.piece.instanceId)) out.add(cellKey(ref.x, ref.y));
  }
  return [...out];
}

function scriptedColumns(event: Extract<TickEvent, { type: "script_event" }>, pieceDefs: PieceDefs): number[] {
  const cols = new Set<number>();
  const col = scriptColumn(event.announcement);
  if (col !== null) cols.add(col);
  for (const a of event.actions ?? []) {
    if (a.kind !== "rotate") continue;
    const def = pieceDefs[a.defId];
    if (def) for (const c of getFootprint(def, a.x, a.y, a.toRotation)) cols.add(c.x);
  }
  return [...cols];
}

/** Concise, grouped, high-signal causal chips for the last resolved tick, in plain English. */
export function deriveOutcomeChips(
  record: LastTickRecord | null,
  pieceDefs: PieceDefs,
  scripted: readonly ScriptedEnemyEvent[],
): OutcomeChip[] {
  if (!record) return [];
  const events = record.events;
  // Two ticks of lineage: the orb's previous hop plus this tick's hop.
  const lineage = buildLineage(events, buildLineage(record.prevState.lastTickEvents ?? []));
  const chips: OutcomeChip[] = [];
  const push = (key: string, badge: BadgeText, fb: FocusBuilder, affectedFighter?: "player" | "enemy" | "both") => {
    chips.push({ ...fb.build(key, affectedFighter), label: badge.label, tone: badge.tone, title: badge.title });
  };

  const ofSide = <T extends TickEvent["type"]>(type: T, side: Side, sideOf: (e: Extract<TickEvent, { type: T }>) => Side) =>
    events.filter((e): e is Extract<TickEvent, { type: T }> => e.type === type && sideOf(e as Extract<TickEvent, { type: T }>) === side);

  // Damage + shield, combined per target side.
  for (const target of ["player", "enemy"] as const) {
    const hits = ofSide("damage", target, (e) => e.targetSide);
    const shields = ofSide("shield", target, (e) => e.side);
    let hp = 0;
    let blocked = 0;
    for (const h of hits) {
      hp += h.hpLoss;
      blocked += h.blocked;
    }
    const gained = shields.reduce((sum, e) => sum + e.value, 0);

    const dmg = damageBadge(target, hp, blocked);
    if (dmg) {
      const fb = new FocusBuilder(lineage, events);
      for (const h of hits) fb.arrivalsAt(h.sourceSide, h.x, h.y).column(h.x);
      if (blocked > 0) for (const e of shields) fb.arrivalsAt(e.side, e.x, e.y);
      push(`dmg-${target}`, dmg, fb, target);
    }

    const idle = unusedShieldBadge(target, gained, blocked);
    if (idle) {
      const fb = new FocusBuilder(lineage, events);
      for (const e of shields) fb.arrivalsAt(target, e.x, e.y).column(e.x);
      push(`shd-${target}`, idle, fb, target);
    }
  }

  // Transforms (per side).
  for (const side of ["player", "enemy"] as const) {
    const tr = ofSide("transform", side, (e) => e.side);
    if (tr.length === 0) continue;
    const fb = new FocusBuilder(lineage, events);
    for (const e of tr) fb.cell(side, e.x, e.y).orb(e.orbId);
    const top = tr.reduce((a, b) => (b.toValue > a.toValue ? b : a));
    const badge = transformBadge(side, top.fromValue, top.toValue);
    if (tr.length > 1) badge.title += ` (${tr.length} orbs)`;
    push(`mult-${side}`, badge, fb);
  }

  // Freezes.
  for (const e of events) {
    if (e.type !== "slow_hit") continue;
    const fb = new FocusBuilder(lineage, events)
      .arrivalsAt(e.sourceSide, e.fromX, e.fromY)
      .cell(e.targetSide, e.targetX, e.targetY)
      .column(e.targetX);
    const badge = freezeBadge(e.targetSide, e.targetX);
    badge.title += ` · ${e.duration}t`;
    push(`ice-${e.sourceSide}-${e.targetX}-${e.targetY}`, badge, fb);
  }

  // Overheat (per side).
  for (const side of ["player", "enemy"] as const) {
    const hot = ofSide("overheat", side, (e) => e.side);
    if (hot.length === 0) continue;
    const fb = new FocusBuilder(lineage, events);
    for (const e of hot) fb.cell(e.side, e.x, e.y).orb(e.orbId);
    push(`hot-${side}`, overheatBadge(side), fb);
  }

  // Frozen-sink blocks (per side).
  for (const side of ["player", "enemy"] as const) {
    const blk = ofSide("orb_blocked", side, (e) => e.side);
    if (blk.length === 0) continue;
    const fb = new FocusBuilder(lineage, events);
    for (const e of blk) fb.orb(e.orbId).column(e.toX);
    push(`blk-${side}`, orbBlockedBadge(side, blk.length), fb);
  }

  // Clashes.
  const clashes = events.filter((e): e is Extract<TickEvent, { type: "orb_clash" }> => e.type === "orb_clash");
  if (clashes.length > 0) {
    const fb = new FocusBuilder(lineage, events);
    for (const e of clashes) fb.arrivalsAt(e.side, e.x, e.y);
    push("clash", CLASH_BADGE, fb);
  }

  // Spills (player first; rival spills are lower signal).
  for (const side of ["player", "enemy"] as const) {
    const sp = ofSide("orb_spill", side, (e) => e.side);
    if (sp.length === 0) continue;
    const fb = new FocusBuilder(lineage, events);
    for (const e of sp) fb.orb(e.orbId).cell(side, e.fromX, e.fromY);
    const lost = sp.reduce((sum, e) => sum + e.value, 0);
    push(`spill-${side}`, spillBadge(side, sp.length, lost), fb);
  }

  // Scripted rival change that fired at the end of this tick.
  const script = events.find((e): e is Extract<TickEvent, { type: "script_event" }> => e.type === "script_event");
  if (script) {
    const fb = new FocusBuilder(lineage, events);
    for (const k of scriptedCells(script, scripted, record.nextState, pieceDefs)) fb.enemyCells.add(k);
    for (const col of scriptedColumns(script, pieceDefs)) fb.column(col);
    push(
      "script",
      {
        label: scriptedChangeIcon(script, record.nextState.enemy.board, pieceDefs),
        tone: "script",
        title: scriptedChangeText(script, record.nextState.enemy.board, pieceDefs, "past"),
      },
      fb,
    );
  }

  // Keep the most important chips, always retaining the scripted pill.
  if (chips.length <= MAX_CHIPS) return chips;
  const scriptChip = chips.find((c) => c.key === "script");
  const rest = chips.filter((c) => c.key !== "script").slice(0, scriptChip ? MAX_CHIPS - 1 : MAX_CHIPS);
  return scriptChip ? [...rest, scriptChip] : rest;
}

/** Icon-first tags for one forecast tick (each with a concise hover `title`). */
export function deriveForecastTags(tick: TickResult | undefined, pieceDefs?: PieceDefs): SpineTag[] {
  if (!tick) return [];
  const { delta, events } = tick;
  const tags: SpineTag[] = [];
  const add = (key: string, badge: BadgeText | null) => {
    if (badge) tags.push({ key, label: badge.label, tone: badge.tone, title: badge.title });
  };

  add("in", damageBadge("player", -delta.playerHpDelta, delta.playerDamageBlocked));
  add("out", damageBadge("enemy", -delta.enemyHpDelta, delta.enemyDamageBlocked));
  add("shd-player", unusedShieldBadge("player", delta.playerShieldGained, delta.playerDamageBlocked));
  add("shd-enemy", unusedShieldBadge("enemy", delta.enemyShieldGained, delta.enemyDamageBlocked));

  for (const side of ["player", "enemy"] as const) {
    const transforms = events.filter(
      (e): e is Extract<TickEvent, { type: "transform" }> => e.type === "transform" && e.side === side,
    );
    if (transforms.length > 0) {
      const top = transforms.reduce((a, b) => (b.toValue > a.toValue ? b : a));
      add(`mult-${side}`, transformBadge(side, top.fromValue, top.toValue));
    }
  }

  let spill = 0;
  let spillValue = 0;
  let clash = 0;
  const hot: Record<Side, number> = { player: 0, enemy: 0 };
  const blockedOrbs: Record<Side, number> = { player: 0, enemy: 0 };
  for (const e of events) {
    if (e.type === "orb_spill" && e.side === "player") {
      spill += 1;
      spillValue += e.value;
    }
    if (e.type === "orb_clash" && e.side === "player") clash += 1;
    if (e.type === "overheat") hot[e.side] += 1;
    if (e.type === "orb_blocked") blockedOrbs[e.side] += 1;
    if (e.type === "slow_hit") add(`ice-${e.sourceSide}-${e.targetX}-${e.targetY}`, freezeBadge(e.targetSide, e.targetX));
  }
  for (const side of ["player", "enemy"] as const) {
    if (blockedOrbs[side] > 0) add(`blk-${side}`, orbBlockedBadge(side, blockedOrbs[side]));
    if (hot[side] > 0) add(`hot-${side}`, overheatBadge(side));
  }
  if (spill > 0) add("spill", spillBadge("player", spill, spillValue));
  if (clash > 0) add("clash", CLASH_BADGE);

  let scripts = 0;
  for (const e of events) {
    if (e.type !== "script_event") continue;
    scripts += 1;
    add(`script-${scripts}`, {
      label: scriptedChangeIcon(e, tick.nextState.enemy.board, pieceDefs ?? null),
      tone: "script",
      title: scriptedChangeText(e, tick.nextState.enemy.board, pieceDefs ?? null, "future"),
    });
  }

  add("end", outcomeBadge(tick.nextState.outcome));
  return tags;
}

const TONE_CLASS: Record<ChipTone, string | null> = {
  dmg: "dmg",
  out: "out",
  shd: "shd",
  "shd-idle": "shd-idle",
  ice: "ice",
  mult: "mult",
  warn: "warn",
  script: "script",
  neutral: null,
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface SpineRowModel {
  /**
   * Stable conveyor identity: `"now"` for the NOW row, `"t-<targetTurn>"` for forecast rows, so a
   * forecast card keeps its exact DOM element as it glides `+3 → +2 → +1` across turns.
   */
  key: string;
  step: ScrubStep;
  label: string;
  turnLabel: string;
  tags: SpineTag[];
  available: boolean;
  /** Previous `+1` row collapsing out the top right after a real turn advanced. */
  leaving?: boolean;
  /** Freshly appeared `+3` row sliding in at the bottom right after a real turn advanced. */
  entering?: boolean;
}

interface ConveyorTransition {
  leaving: SpineRowModel;
  enteringKey: string;
}

// ---------------------------------------------------------------------------
// Journey breadcrumbs (+2 / +3 scrub)
// ---------------------------------------------------------------------------

/** Imminent fate of `orbId` (resting at `x, y` on `side`) on the tick about to fire. */
function orbFate(tick: TickResult | undefined, side: Side, orbId: number): OrbBreadcrumbTrail["kind"] {
  if (!tick) return "move";
  let dest: { x: number; y: number } | null = null;
  for (const ev of tick.events) {
    if (ev.type === "orb_spill" && ev.side === side && ev.orbId === orbId) return "spill";
    if (ev.type === "orb_blocked" && ev.side === side && ev.orbId === orbId) return "spill";
    if (ev.type === "orb_move" && ev.side === side && ev.orbId === orbId) dest = { x: ev.toX, y: ev.toY };
  }
  if (!dest) return "move";
  const at = (x: number, y: number) => x === dest!.x && y === dest!.y;
  for (const ev of tick.events) {
    if (ev.type === "damage" && ev.sourceSide === side && at(ev.x, ev.y)) return "dmg";
    if (ev.type === "shield" && ev.side === side && at(ev.x, ev.y)) return "shd";
    if ((ev.type === "slow_hit" || ev.type === "slow_miss") && ev.sourceSide === side && at(ev.fromX, ev.fromY)) return "ice";
  }
  return "move";
}

/**
 * Multi-turn orb journeys for the `+step` projected board (`step >= 2`): every orb resting on
 * `forecast[step - 2].nextState` is traced back through `forecast[0..step-2]` to where it sat at
 * `NOW` (or where it was produced / split / released), and tagged with its fate on
 * `forecast[step - 1]` (the tick about to fire from the projected board). Trails need ≥ 2 cells.
 */
export function computeScrubTrails(
  forecast: readonly TickResult[],
  step: number,
  side: Side,
  pieceDefs: PieceDefs,
): OrbBreadcrumbTrail[] {
  if (step < 2) return [];
  const projected = forecast[step - 2]?.nextState;
  if (!projected) return [];
  const upcoming = forecast[step - 1];
  const trails: OrbBreadcrumbTrail[] = [];
  for (const ref of getBoardCellMap(projected[side].board, pieceDefs).values()) {
    for (const orb of [ref.state.orb, ref.state.secondaryOrb]) {
      if (!orb) continue;
      const points: Array<{ x: number; y: number }> = [{ x: ref.x, y: ref.y }];
      let cur = { x: ref.x, y: ref.y };
      for (let i = step - 2; i >= 0; i--) {
        const events = forecast[i]?.events ?? [];
        const born = events.some(
          (ev) =>
            (ev.type === "produce" || ev.type === "accumulate_release") && ev.side === side && ev.orbId === orb.id,
        );
        if (born) break;
        const move = events.find(
          (ev): ev is Extract<TickEvent, { type: "orb_move" }> =>
            ev.type === "orb_move" && ev.side === side && ev.orbId === orb.id && ev.toX === cur.x && ev.toY === cur.y,
        );
        // No move: the orb rested (or sat frozen) through that tick.
        if (!move) continue;
        cur = { x: move.fromX, y: move.fromY };
        points.unshift(cur);
      }
      if (points.length < 2) continue;
      trails.push({ orbId: orb.id, points, finalValue: orb.value, kind: orbFate(upcoming, side, orb.id) });
    }
  }
  return trails;
}

/** Right-rail Time Spine: LAST tick causal chips + replay, and NOW / +1 / +2 / +3 scrubbable forecast rows. */
export function TimeSpine(props: TimeSpineProps) {
  const chips = createMemo(() => deriveOutcomeChips(props.lastTickRecord, props.pieceDefs, props.scriptedEvents));

  /** NOW + `+1..+3` rows, each forecast row keyed by its actual target turn. */
  const baseRows = createMemo<SpineRowModel[]>(() => {
    const base = props.baseState;
    const out: SpineRowModel[] = [
      {
        key: "now",
        step: 0,
        label: "Now",
        turnLabel: turnTag(base.turn),
        tags: [{ key: "mana", label: `${base.player.mana}M`, tone: "neutral", title: `${base.player.mana} mana to spend` }],
        available: true,
      },
    ];
    for (const step of [1, 2, 3] as const) {
      const tick = props.forecast[step - 1];
      const targetTurn = base.turn + step;
      out.push({
        key: `t-${targetTurn}`,
        step,
        label: `+${step}`,
        turnLabel: `→${turnTag(targetTurn)}`,
        tags: deriveForecastTags(tick, props.pieceDefs),
        available: tick !== undefined,
      });
    }
    return out;
  });

  // Physical conveyor: when a real turn lands (`turn + 1` from a live combat — never on resets,
  // encounter switches or post-game Watch ticks) the old `+1` card lingers on the exact same
  // render frame as a collapsing `leaving` row, so the surviving cards (same keys → same DOM
  // nodes) glide seamlessly up one slot with zero flicker and zero effect-relay writes.
  const [clearedSeq, setClearedSeq] = createSignal(0);
  const conveyorState = createMemo<{
    prevRows: SpineRowModel[];
    prevTurn: number;
    prevOngoing: boolean;
    seq: number;
    transition: ConveyorTransition | null;
  }>((prev) => {
    const curRows = baseRows();
    const curTurn = props.baseState.turn;
    const curOngoing = props.baseState.outcome === "ongoing";
    if (!prev) {
      return { prevRows: curRows, prevTurn: curTurn, prevOngoing: curOngoing, seq: 0, transition: null };
    }
    if (curTurn === prev.prevTurn + 1 && prev.prevOngoing) {
      const oldPlusOne = prev.prevRows[1];
      const newest = curRows[curRows.length - 1];
      if (oldPlusOne && newest) {
        return {
          prevRows: curRows,
          prevTurn: curTurn,
          prevOngoing: curOngoing,
          seq: prev.seq + 1,
          transition: {
            leaving: { ...oldPlusOne, leaving: true, available: false },
            enteringKey: newest.key,
          },
        };
      }
    }
    if (curTurn !== prev.prevTurn) {
      return { prevRows: curRows, prevTurn: curTurn, prevOngoing: curOngoing, seq: prev.seq + 1, transition: null };
    }
    return { ...prev, prevRows: curRows, prevOngoing: curOngoing };
  });

  createEffect(
    () => {
      const st = conveyorState();
      return st.transition ? st.seq : 0;
    },
    (seq) => {
      if (seq <= 0) return;
      const timer = setTimeout(() => setClearedSeq(seq), SPINE_CONVEYOR_MS);
      return () => clearTimeout(timer);
    },
  );

  const rows = createMemo<SpineRowModel[]>(() => {
    const base = baseRows();
    const st = conveyorState();
    const tr = st.transition && clearedSeq() < st.seq ? st.transition : null;
    if (!tr) return base;
    const out: SpineRowModel[] = [];
    for (const row of base) {
      out.push(row.key === tr.enteringKey ? { ...row, entering: true } : row);
      // The leaving card sits at the top of the future rows, right under NOW.
      if (row.step === 0 && !base.some((r) => r.key === tr.leaving.key)) out.push(tr.leaving);
    }
    return out;
  });

  return (
    <div class="time-spine">
      <section class="spine-section spine-section--past" aria-label="Last tick">
        <div class="spine-header">
          <span class="spine-title">
            Last
            <span class="spine-meta">{props.lastTickRecord ? turnTag(props.lastTickRecord.turn) : "—"}</span>
          </span>
          <button
            type="button"
            class="replay-btn"
            disabled={!props.canReplay}
            title="Replay last tick (P)"
            onClick={() => props.onReplay()}
          >
            ↺ Replay
          </button>
        </div>
        <Show
          when={chips().length > 0}
          fallback={
            <div class="spine-empty" title={props.lastTickRecord ? "Quiet tick" : "No tick yet"}>
              ·
            </div>
          }
        >
          <div class="event-chips" onPointerLeave={() => props.onChipHover(null)}>
            <For each={chips()} keyed={(c) => c.key}>
              {(chip) => (
                <button
                  type="button"
                  class={[
                    "event-chip",
                    TONE_CLASS[chip().tone] ? `event-chip--${TONE_CLASS[chip().tone]}` : "",
                    { "event-chip--active": props.focusedKey === chip().key || props.pinnedKey === chip().key },
                  ]}
                  title={chip().title}
                  aria-pressed={props.pinnedKey === chip().key ? "true" : "false"}
                  onPointerEnter={() => props.onChipHover(chip())}
                  onFocus={() => props.onChipHover(chip())}
                  onBlur={() => props.onChipHover(null)}
                  onClick={() => props.onChipPin(chip())}
                >
                  {chip().label}
                </button>
              )}
            </For>
          </div>
        </Show>
      </section>

      <section class="spine-section spine-section--future" aria-label="Forecast">
        <div class="spine-header">
          <span class="spine-title">
            Next
            <span class="spine-meta">hold Tab · +3</span>
          </span>
        </div>
        <div class="spine-rows" onPointerLeave={() => props.onScrubHover(null)}>
          <For each={rows()} keyed={(r) => r.key}>
            {(row) => (
              <button
                type="button"
                class={[
                  "spine-row",
                  {
                    "spine-row--now": row().step === 0,
                    "spine-row--active": !row().leaving && props.scrubStep === row().step && row().step < 2,
                    "spine-row--scrubbing": !row().leaving && props.scrubStep === row().step && row().step >= 2,
                    "spine-row--leaving": row().leaving === true,
                    "spine-row--entering": row().entering === true,
                  },
                ]}
                disabled={!row().available}
                aria-hidden={row().leaving ? "true" : undefined}
                tabindex={row().leaving ? -1 : undefined}
                aria-pressed={!row().leaving && props.pinnedScrub === row().step ? "true" : "false"}
                title={!row().leaving && row().step >= 2 ? `Scrub the boards to ${row().label}` : undefined}
                onPointerEnter={() => {
                  if (row().available && !row().leaving) props.onScrubHover(row().step);
                }}
                onClick={() => {
                  if (!row().leaving) props.onScrubPin(row().step);
                }}
              >
                <span class="spine-row-head">
                  <span class="spine-row-tick">{row().label}</span>
                  <span class="spine-row-turn">{row().turnLabel}</span>
                </span>
                <span class="spine-row-tags">
                  <Show
                    when={row().tags.length > 0}
                    fallback={
                      <span class="spine-tag spine-tag--quiet" title="Quiet tick">
                        ·
                      </span>
                    }
                  >
                    <For each={row().tags} keyed={(t) => t.key}>
                      {(tag) => (
                        <span
                          class={["spine-tag", TONE_CLASS[tag().tone] ? `spine-tag--${TONE_CLASS[tag().tone]}` : ""]}
                          title={tag().title}
                        >
                          {tag().label}
                        </span>
                      )}
                    </For>
                  </Show>
                </span>
              </button>
            )}
          </For>
        </div>
      </section>
    </div>
  );
}
