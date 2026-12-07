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

/** `shd-idle`: a shield raised on a tick with nothing to block; `gap`: unshielded Shutter gap tick. */
export type ChipTone = "dmg" | "out" | "shd" | "shd-idle" | "gap" | "ice" | "mult" | "warn" | "script" | "neutral";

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

/** Appends `fromId`'s whole lineage to `toId` (a child orb inherits its parent's provenance). */
function inheritLineage(lineage: Lineage, fromId: number, toId: number) {
  if (fromId === toId) return;
  const parent = lineage.get(fromId);
  if (!parent || parent.length === 0) return;
  const list = lineage.get(toId);
  if (list) list.push(...parent);
  else lineage.set(toId, [...parent]);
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
      case "portal_warp":
      case "wrapper_echo":
        // The orb jumps straight through the wormhole / wrapper bracket: both caps join its trail.
        addCell(into, ev.orbId, ev.side, ev.fromX, ev.fromY);
        addCell(into, ev.orbId, ev.side, ev.toX, ev.toY);
        break;
      case "harmonic_resonate":
        for (const cell of ev.cells) {
          addCell(into, cell.orbId, ev.side, cell.x, cell.y);
        }
        break;
      case "shuttle_slide":
        addCell(into, ev.orbId, ev.side, ev.fromX, ev.fromY);
        break;
      case "skim":
        // The peeled orb is born from the main orb: it inherits its whole provenance.
        addCell(into, ev.orbId, ev.side, ev.x, ev.y);
        inheritLineage(into, ev.orbId, ev.skimOrbId);
        addCell(into, ev.skimOrbId, ev.side, ev.x, ev.y);
        break;
      case "split":
        addCell(into, ev.orbId, ev.side, ev.x, ev.y);
        inheritLineage(into, ev.orbId, ev.secondaryOrbId);
        addCell(into, ev.secondaryOrbId, ev.side, ev.x, ev.y);
        break;
      case "combine":
        // Every orb that fused into the combiner feeds the surviving orb's provenance.
        addCell(into, ev.orbId, ev.side, ev.x, ev.y);
        for (const m of events) {
          if (m.type === "orb_move" && m.side === ev.side && m.toX === ev.x && m.toY === ev.y) {
            inheritLineage(into, m.orbId, ev.orbId);
          }
        }
        break;
      default:
        break;
    }
  }
  // Sync gates fire as one: an orb released by one gate lights up every sibling gate of its piece.
  for (const ev of events) {
    if (ev.type !== "sync_release") continue;
    const gateKeys = new Set(ev.cells.map((c) => cellKey(c.x, c.y)));
    for (const m of events) {
      if (m.type !== "orb_move" || m.side !== ev.side || !gateKeys.has(cellKey(m.fromX, m.fromY))) continue;
      for (const c of ev.cells) addCell(into, m.orbId, ev.side, c.x, c.y);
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

/**
 * Damage + shield on one target side, combined into a single unmistakable badge. On an
 * infinite-HP (sandbox) target the exact `−N` is still shown — only the hover reads `∞ HP`.
 */
export function damageBadge(target: Side, hpLoss: number, blocked: number, infiniteHp = false): BadgeText | null {
  const arrow = sideArrow(target);
  const who = ownerLabel(target);
  if (hpLoss > 0) {
    const hpText = infiniteHp ? `takes ${hpLoss} (∞ HP)` : `−${hpLoss} HP`;
    return {
      label: blocked > 0 ? `${arrow} ${hpLoss} · ⛨${blocked}` : `${arrow} ${hpLoss}`,
      tone: target === "player" ? "dmg" : "out",
      title: `${who} ${hpText}${blocked > 0 ? ` (shield blocks ${blocked})` : ""}`,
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

interface GroupedCryoShot {
  key: string;
  sourceSide: Side;
  targetSide: Side;
  fromX: number;
  fromY: number;
  column: number;
  targets: Array<{ x: number; y: number; stoppedByArmor: boolean }>;
  duration: number;
  stoppedByArmor: boolean;
  piercedThrough: boolean;
}

/**
 * Groups piercing Cryo `slow_hit` events by shot (`sourceSide:fromX:fromY:targetX`) so a
 * multi-tile column pierce renders ONE badge and highlights ALL frozen tiles in that column.
 */
function groupCryoShots(events: readonly TickEvent[]): GroupedCryoShot[] {
  const byShot = new Map<string, GroupedCryoShot>();
  for (const e of events) {
    if (e.type !== "slow_hit") continue;
    const key = `${e.sourceSide}:${e.fromX}:${e.fromY}:${e.targetX}`;
    let shot = byShot.get(key);
    if (!shot) {
      shot = {
        key,
        sourceSide: e.sourceSide,
        targetSide: e.targetSide,
        fromX: e.fromX,
        fromY: e.fromY,
        column: e.targetX,
        targets: [],
        duration: e.duration,
        stoppedByArmor: false,
        piercedThrough: Boolean(e.piercedThrough),
      };
      byShot.set(key, shot);
    }
    shot.targets.push({ x: e.targetX, y: e.targetY, stoppedByArmor: Boolean(e.stoppedByArmor) });
    shot.duration = Math.max(shot.duration, e.duration);
    if (e.stoppedByArmor) {
      shot.stoppedByArmor = true;
      shot.piercedThrough = false;
    }
  }
  return Array.from(byShot.values());
}

function freezeBadge(shot: GroupedCryoShot): BadgeText {
  const count = shot.targets.length;
  const countSuffix = count > 1 ? `×${count}` : "";
  const armorSuffix = shot.stoppedByArmor ? "🛡" : "";
  const armorNote = shot.stoppedByArmor ? ", stopped by Armor" : "";
  return {
    label: `${sideArrow(shot.targetSide)} ❄ ${columnLabel(shot.column)}${countSuffix}${armorSuffix}`,
    tone: "ice",
    title: `${possessive(shot.targetSide)} ${columnLabel(shot.column)} frozen (${countNoun(count, "tile")}${armorNote} · ${shot.duration}t)`,
  };
}

function siphonTapBadge(ev: Extract<TickEvent, { type: "siphon_tap" }>): BadgeText {
  const arrow = sideArrow(ev.receiverSide);
  const reflectedTag = ev.reflected ? "⇄" : "";
  const who = ev.receiverSide === "player" ? "You" : "Rival";
  const victim = ev.targetSide === "player" ? "your" : "Rival";
  return {
    label: `${arrow} ⤒ ${columnLabel(ev.column)}·${ev.value}${reflectedTag}`,
    tone: ev.receiverSide === "player" ? "mult" : "dmg",
    title: `${who} ${ev.reflected ? "reflected Siphon and " : ""}stole ${ev.value}-orb from ${victim} ${columnLabel(ev.column)}`,
  };
}

function siphonMissBadge(ev: Extract<TickEvent, { type: "siphon_miss" }>): BadgeText {
  const who = ev.sourceSide === "player" ? "Your" : "Rival";
  if (ev.stoppedByArmor) {
    return {
      label: `🛡⤒ ${columnLabel(ev.column)}`,
      tone: "shd",
      title: `Armor blocked ${who.toLowerCase()} Siphon on ${columnLabel(ev.column)}`,
    };
  }
  return {
    label: `⤒⊘ ${columnLabel(ev.column)}`,
    tone: "neutral",
    title: `${who} Siphon found no resting orb on ${columnLabel(ev.column)}`,
  };
}

function beamReflectBadge(ev: Extract<TickEvent, { type: "beam_reflect" }>): BadgeText {
  const arrow = sideArrow(ev.reflectorSide);
  const who = ev.reflectorSide === "player" ? "Your Reflector" : "Rival Reflector";
  const kind = ev.beamKind === "siphon" ? "Siphon" : "Cryo";
  return {
    label: `${arrow} ⇄ ${columnLabel(ev.column)}`,
    tone: "shd",
    title: `${who} bounced ${kind} back along ${columnLabel(ev.column)}`,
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

/** Dynamo mana banked for the next turn. */
export function manaGainBadge(side: Side, amount: number): BadgeText {
  return {
    label: side === "player" ? `+${amount}M` : `↑ +${amount}M`,
    tone: side === "player" ? "mult" : "shd",
    title: `${side === "player" ? "Dynamo" : "Rival Dynamo"} generated +${amount} mana for next turn`,
  };
}

/** Combiner fusion: `⊕ 5` (`2+3 → 5`). */
export function combineBadge(side: Side, inputValues: readonly number[], outputValue: number): BadgeText {
  return {
    label: `⊕ ${outputValue}`,
    tone: "mult",
    title: `${side === "player" ? "Combiner" : "Rival combiner"} fused ${inputValues.join("+")} → ${outputValue}`,
  };
}

/** Non-classic orb sources that deserve their own chip. */
export type SpecialProduceSource = "retaliation" | "overflow" | "resonator";

export function isSpecialProduceSource(source: string | undefined): source is SpecialProduceSource {
  return source === "retaliation" || source === "overflow" || source === "resonator";
}

/**
 * Orb conjured by a reactive core or a resonator. The arrow points where the new orb is headed:
 * the player's orbs fly up at the rival (`↑`), the rival's down at you (`↓`).
 */
export function produceSourceBadge(side: Side, source: SpecialProduceSource, value: number, count = 1): BadgeText {
  const arrow = side === "player" ? "↑" : "↓";
  const who = side === "player" ? "" : "Rival ";
  const many = count > 1 ? ` (${count} orbs)` : "";
  switch (source) {
    case "retaliation":
      return {
        label: `${arrow} ⚡${value}`,
        tone: "out",
        title: `${who}Retaliation Core fired a ${value}-orb from HP lost${many}`,
      };
    case "overflow":
      return {
        label: `${arrow} ⛨→${value}`,
        tone: "shd",
        title: `${who}Overflow Core recycled ${value} unused shield into an orb${many}`,
      };
    case "resonator":
      return {
        label: `${arrow} ◎${value}`,
        tone: "mult",
        title: `${who}Resonator emitted a ${value}-orb from its wings${many}`,
      };
  }
}

/** A frozen Retaliation Core or Overflow Core had its counter silenced this tick. */
export function reactiveSuppressedBadge(
  side: Side,
  trigger: "damage_taken" | "unused_shield",
  suppressedValue: number,
  count = 1,
): BadgeText {
  const arrow = sideArrow(side);
  const who = side === "player" ? "Your " : "Rival ";
  const coreName = trigger === "damage_taken" ? "Retaliation Core" : "Overflow Core";
  const many = count > 1 ? ` (${count} cores)` : "";
  return {
    label: `${arrow} ❄⊘${suppressedValue}`,
    tone: "ice",
    title: `${who}${coreName} counter suppressed ❄ (${suppressedValue} silenced)${many}`,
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
  mana_sink: "Dynamo",
  sync_gate: "sync gate",
  resonator: "resonator",
  reactive_producer: "reactive core",
  skimmer: "skim pipe",
  portal_in: "portal",
  portal_out: "portal exit",
  rotary_producer: "rotary core",
  momentum: "momentum rail",
  combiner: "combiner",
  wrapper_in: "echo frame",
  wrapper_out: "echo frame",
  harmonic: "harmonic",
  shuttle_doubler: "shuttle 2×",
  siphon_sink: "Siphon",
  reflector: "Reflector",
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
  mana_sink: "M",
  sync_gate: "⇉",
  resonator: "◎",
  reactive_producer: "⚡",
  skimmer: "⤚",
  portal_in: "◌",
  portal_out: "◍",
  rotary_producer: "↻",
  momentum: "»",
  combiner: "⊕",
  wrapper_in: "⟲",
  wrapper_out: "⟲",
  harmonic: "≈",
  shuttle_doubler: "⇄2×",
  siphon_sink: "⤒",
  reflector: "⇄",
};

/** Most meaningful kinds first: a piece is named after its highest-signal cell. */
const KIND_PRIORITY: readonly TileKind[] = [
  "multiplier",
  "adder",
  "momentum",
  "shield_sink",
  "damage_sink",
  "slow_sink",
  "siphon_sink",
  "reflector",
  "mana_sink",
  "resonator",
  "reactive_producer",
  "combiner",
  "splitter",
  "skimmer",
  "alternator",
  "sync_gate",
  "accumulator",
  "portal_in",
  "portal_out",
  "crossover",
  "rotary_producer",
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

/** Every cell of the piece covering `(x, y)` on `board` (empty when nothing is there). */
function pieceCellsAt(board: BoardState, pieceDefs: PieceDefs, x: number, y: number): Array<{ x: number; y: number }> {
  const map = getBoardCellMap(board, pieceDefs);
  const ref = map.get(cellKey(x, y));
  if (!ref) return [];
  const out: Array<{ x: number; y: number }> = [];
  for (const other of map.values()) {
    if (other.piece.instanceId === ref.piece.instanceId) out.push({ x: other.x, y: other.y });
  }
  return out;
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
  for (const cell of getFootprint(def, change.x, change.y, change.toRotation, Boolean(change.toFlipped))) {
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
      const isFlip = Boolean(rotate.fromFlipped) !== Boolean(rotate.toFlipped);
      const target = board ? aimTarget(rotate, board, pieceDefs) : null;
      if (isFlip) {
        if (target) {
          return `Rival ${past ? "flipped" : "flips"} ${pieceNoun(rotate.defId, pieceDefs)} → ${target.noun} ${columnLabel(target.column)}`;
        }
        return `Rival ${past ? "flipped" : "flips"} ${pieceNoun(rotate.defId, pieceDefs)}`;
      }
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
      const isFlip = Boolean(rotate.fromFlipped) !== Boolean(rotate.toFlipped);
      const glyph = isFlip ? "⇄" : "↻";
      const target = board ? aimTarget(rotate, board, pieceDefs) : null;
      return `${glyph} ${target ? columnLabel(target.column) : pieceIcon(rotate.defId, pieceDefs)}`;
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
    const flipped = a.kind === "rotate" ? Boolean(a.toFlipped) : Boolean(a.flipped);
    for (const c of getFootprint(def, a.x, a.y, rotation, flipped)) out.add(cellKey(c.x, c.y));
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
    if (def) for (const c of getFootprint(def, a.x, a.y, a.toRotation, Boolean(a.toFlipped))) cols.add(c.x);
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

    const dmg = damageBadge(target, hp, blocked, record.nextState[target].infiniteHp === true);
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

  // Dynamo mana banked for next turn (per side).
  for (const side of ["player", "enemy"] as const) {
    const gains = ofSide("mana_gain", side, (e) => e.side);
    if (gains.length === 0) continue;
    const fb = new FocusBuilder(lineage, events);
    for (const e of gains) fb.arrivalsAt(side, e.x, e.y);
    const amount = gains.reduce((sum, e) => sum + e.amount, 0);
    push(`mana-${side}`, manaGainBadge(side, amount), fb, side);
  }

  // Combiner fusions (per side, biggest fusion named).
  for (const side of ["player", "enemy"] as const) {
    const fused = ofSide("combine", side, (e) => e.side);
    if (fused.length === 0) continue;
    const fb = new FocusBuilder(lineage, events);
    for (const e of fused) fb.cell(side, e.x, e.y).orb(e.orbId);
    const top = fused.reduce((a, b) => (b.outputValue > a.outputValue ? b : a));
    const badge = combineBadge(side, top.inputValues, top.outputValue);
    if (fused.length > 1) badge.title += ` (${fused.length} fusions)`;
    push(`cmb-${side}`, badge, fb);
  }

  // Reactive cores & resonators (per side and source).
  for (const side of ["player", "enemy"] as const) {
    for (const source of ["retaliation", "overflow", "resonator"] as const) {
      const made = ofSide("produce", side, (e) => e.side).filter((e) => e.source === source);
      if (made.length === 0) continue;
      const fb = new FocusBuilder(lineage, events);
      for (const e of made) {
        for (const k of pieceCellsAt(record.nextState[side].board, pieceDefs, e.x, e.y)) fb.cell(side, k.x, k.y);
        fb.cell(side, e.x, e.y).orb(e.orbId);
      }
      // What triggered it: the hits it retaliates, or the shield that idled.
      if (source === "retaliation") {
        for (const h of events) {
          if (h.type === "damage" && h.targetSide === side && h.hpLoss > 0) fb.arrivalsAt(h.sourceSide, h.x, h.y).column(h.x);
        }
      } else if (source === "overflow") {
        for (const sh of events) if (sh.type === "shield" && sh.side === side) fb.arrivalsAt(side, sh.x, sh.y);
      }
      const value = made.reduce((m, e) => Math.max(m, e.value), 0);
      push(`src-${source}-${side}`, produceSourceBadge(side, source, value, made.length), fb);
    }
    for (const trigger of ["damage_taken", "unused_shield"] as const) {
      const suppressed = ofSide("reactive_suppressed", side, (e) => e.side).filter((e) => e.trigger === trigger);
      if (suppressed.length === 0) continue;
      const fb = new FocusBuilder(lineage, events);
      for (const e of suppressed) {
        for (const k of pieceCellsAt(record.nextState[side].board, pieceDefs, e.x, e.y)) fb.cell(side, k.x, k.y);
        fb.cell(side, e.x, e.y).column(e.x);
      }
      if (trigger === "damage_taken") {
        for (const h of events) {
          if (h.type === "damage" && h.targetSide === side && h.hpLoss > 0) fb.arrivalsAt(h.sourceSide, h.x, h.y).column(h.x);
        }
      } else {
        for (const sh of events) if (sh.type === "shield" && sh.side === side) fb.arrivalsAt(side, sh.x, sh.y);
      }
      const value = suppressed.reduce((m, e) => Math.max(m, e.suppressedValue), 0);
      push(`sup-${trigger}-${side}`, reactiveSuppressedBadge(side, trigger, value, suppressed.length), fb);
    }
  }

  // Reflector bounces.
  events.forEach((ev, idx) => {
    if (ev.type !== "beam_reflect") return;
    const fb = new FocusBuilder(lineage, events)
      .arrivalsAt(ev.sourceSide, ev.fromX, ev.fromY)
      .cell(ev.reflectorSide, ev.reflectorX, ev.reflectorY)
      .column(ev.column);
    push(`refl-${idx}`, beamReflectBadge(ev), fb);
  });

  // Siphon steals & misses.
  events.forEach((ev, idx) => {
    if (ev.type === "siphon_tap") {
      const fb = new FocusBuilder(lineage, events)
        .arrivalsAt(ev.sourceSide, ev.fromX, ev.fromY)
        .cell(ev.targetSide, ev.targetX, ev.targetY)
        .cell(ev.receiverSide, ev.receiverX, ev.receiverY)
        .column(ev.column);
      push(`sph-tap-${idx}`, siphonTapBadge(ev), fb);
    } else if (ev.type === "siphon_miss" && !ev.reflected) {
      const fb = new FocusBuilder(lineage, events)
        .arrivalsAt(ev.sourceSide, ev.fromX, ev.fromY)
        .column(ev.column);
      if (ev.stopX !== undefined && ev.stopY !== undefined) fb.cell(ev.targetSide, ev.stopX, ev.stopY);
      push(`sph-miss-${idx}`, siphonMissBadge(ev), fb);
    }
  });

  // Freezes (grouped per piercing shot; hovering highlights every frozen tile in the column).
  for (const shot of groupCryoShots(events)) {
    const fb = new FocusBuilder(lineage, events)
      .arrivalsAt(shot.sourceSide, shot.fromX, shot.fromY)
      .column(shot.column);
    for (const t of shot.targets) fb.cell(shot.targetSide, t.x, t.y);
    push(`ice-${shot.key}`, freezeBadge(shot), fb);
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
export function deriveForecastTags(
  tick: TickResult | undefined,
  pieceDefs?: PieceDefs,
  opts?: { enemyHasShieldInWindow?: boolean },
): SpineTag[] {
  if (!tick) return [];
  const { delta, events } = tick;
  const tags: SpineTag[] = [];
  const add = (key: string, badge: BadgeText | null) => {
    if (badge) tags.push({ key, label: badge.label, tone: badge.tone, title: badge.title });
  };

  const inf = (side: Side) => tick.nextState[side].infiniteHp === true;
  add("in", damageBadge("player", -delta.playerHpDelta, delta.playerDamageBlocked, inf("player")));
  add("out", damageBadge("enemy", -delta.enemyHpDelta, delta.enemyDamageBlocked, inf("enemy")));
  add("shd-player", unusedShieldBadge("player", delta.playerShieldGained, delta.playerDamageBlocked));
  add("shd-enemy", unusedShieldBadge("enemy", delta.enemyShieldGained, delta.enemyDamageBlocked));
  if (opts?.enemyHasShieldInWindow && delta.enemyShieldGained === 0 && tick.nextState.outcome === "ongoing") {
    add("gap-enemy", {
      label: "↑ ⛨0",
      tone: "gap",
      title: "Rival shield gap — unshielded tick",
    });
  }

  for (const side of ["player", "enemy"] as const) {
    const transforms = events.filter(
      (e): e is Extract<TickEvent, { type: "transform" }> => e.type === "transform" && e.side === side,
    );
    if (transforms.length > 0) {
      const top = transforms.reduce((a, b) => (b.toValue > a.toValue ? b : a));
      add(`mult-${side}`, transformBadge(side, top.fromValue, top.toValue));
    }
  }

  if (delta.playerManaGained > 0) add("mana-player", manaGainBadge("player", delta.playerManaGained));
  if (delta.enemyManaGained > 0) add("mana-enemy", manaGainBadge("enemy", delta.enemyManaGained));

  for (const side of ["player", "enemy"] as const) {
    const fused = events.filter((e): e is Extract<TickEvent, { type: "combine" }> => e.type === "combine" && e.side === side);
    if (fused.length > 0) {
      const top = fused.reduce((a, b) => (b.outputValue > a.outputValue ? b : a));
      add(`cmb-${side}`, combineBadge(side, top.inputValues, top.outputValue));
    }
    for (const source of ["retaliation", "overflow", "resonator"] as const) {
      const made = events.filter(
        (e): e is Extract<TickEvent, { type: "produce" }> => e.type === "produce" && e.side === side && e.source === source,
      );
      if (made.length === 0) continue;
      const value = made.reduce((m, e) => Math.max(m, e.value), 0);
      add(`src-${source}-${side}`, produceSourceBadge(side, source, value, made.length));
    }
    for (const trigger of ["damage_taken", "unused_shield"] as const) {
      const suppressed = events.filter(
        (e): e is Extract<TickEvent, { type: "reactive_suppressed" }> =>
          e.type === "reactive_suppressed" && e.side === side && e.trigger === trigger,
      );
      if (suppressed.length === 0) continue;
      const value = suppressed.reduce((m, e) => Math.max(m, e.suppressedValue), 0);
      add(`sup-${trigger}-${side}`, reactiveSuppressedBadge(side, trigger, value, suppressed.length));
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
  }
  events.forEach((e, idx) => {
    if (e.type === "beam_reflect") add(`refl-${idx}`, beamReflectBadge(e));
    else if (e.type === "siphon_tap") add(`sph-tap-${idx}`, siphonTapBadge(e));
    else if (e.type === "siphon_miss" && !e.reflected) add(`sph-miss-${idx}`, siphonMissBadge(e));
  });
  for (const shot of groupCryoShots(events)) {
    add(`ice-${shot.key}`, freezeBadge(shot));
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
  gap: null,
  ice: "ice",
  mult: "mult",
  warn: "warn",
  script: "script",
  neutral: null,
};

const GAP_TAG_STYLE = {
  background: "rgba(20, 143, 78, 0.07)",
  "border-style": "dashed",
  "border-color": "rgba(20, 143, 78, 0.48)",
  color: "#147A44",
} as const;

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
    if ((ev.type === "slow_hit" || ev.type === "slow_miss") && !ev.reflected && ev.sourceSide === side && at(ev.fromX, ev.fromY)) return "ice";
    if (ev.type === "beam_reflect" && ev.sourceSide === side && at(ev.fromX, ev.fromY)) {
      return ev.beamKind === "siphon" ? "siphon" : "ice";
    }
    if ((ev.type === "siphon_tap" || ev.type === "siphon_miss") && ev.sourceSide === side && at(ev.fromX, ev.fromY)) return "siphon";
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
        // Walk the tick backwards: a wormhole warp or wrapper echo (machine beat) lands after the flow
        // move into the portal/exit cap, so it is unwound first.
        const warp = events.find(
          (ev): ev is Extract<TickEvent, { type: "portal_warp" | "wrapper_echo" }> =>
            (ev.type === "portal_warp" || ev.type === "wrapper_echo") &&
            ev.side === side &&
            ev.orbId === orb.id &&
            ev.toX === cur.x &&
            ev.toY === cur.y,
        );
        if (warp) {
          cur = { x: warp.fromX, y: warp.fromY };
          points.unshift(cur);
        }
        const move = events.find(
          (ev): ev is Extract<TickEvent, { type: "orb_move" }> =>
            ev.type === "orb_move" && ev.side === side && ev.orbId === orb.id && ev.toX === cur.x && ev.toY === cur.y,
        );
        // No move: the orb rested (or sat frozen) through that tick.
        if (!move) continue;
        cur = { x: move.fromX, y: move.fromY };
        points.unshift(cur);
        // Peeled off by a skim pipe (or split off a splitter) this tick: that cell is its birthplace.
        const spawned = events.some(
          (ev) =>
            (ev.type === "skim" && ev.side === side && ev.skimOrbId === orb.id) ||
            (ev.type === "split" && ev.side === side && ev.secondaryOrbId === orb.id),
        );
        if (spawned) break;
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
    const enemyHasShieldInWindow = props.forecast.some((t) => (t?.delta.enemyShieldGained ?? 0) > 0);
    for (const step of [1, 2, 3] as const) {
      const tick = props.forecast[step - 1];
      const targetTurn = base.turn + step;
      out.push({
        key: `t-${targetTurn}`,
        step,
        label: `+${step}`,
        turnLabel: `→${turnTag(targetTurn)}`,
        tags: deriveForecastTags(tick, props.pieceDefs, { enemyHasShieldInWindow }),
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
                          style={tag().tone === "gap" ? GAP_TAG_STYLE : undefined}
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
