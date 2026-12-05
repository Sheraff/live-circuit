import { describe, expect, it } from "vitest";
import { flipPiece, movePiece, removePiece, placePiece, rotatePiece } from "../../../engine/actions";
import { DIRECTIONS, DIR_DELTA, getFootprint, rotateCellDef, rotateDir } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, Direction, EncounterDefinition, PlacedPiece, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { HEAD_SWAP } from "./l04_head_swap";

/** Generous horizon: every line here is decided by tick 14. */
const HORIZON = 30;
const CORE = { x: 2, y: 3 };
/** The locked Shuttle 2×: anchor (track 0, head start) at (2,1), sibling track 1 at (3,1), facing North. */
const SHUTTLE = { x: 2, y: 1 };

type SlideEvent = Extract<TickEvent, { type: "shuttle_slide" }>;

interface Placement {
  defId: string;
  x: number;
  y: number;
  rotation: Rotation;
  flipped: boolean;
}

/*
 * Placement vocabulary: every piece is described by the direction the orb TRAVELS when it enters
 * (`N`, `E`, `S`, `W`). In-line pieces (sinks, pipes) face that way; the Elbow then turns Right
 * (clockwise) or Left. The Alternator sends its first orb straight on and its second to its Right
 * (East when facing North), or to its Left once flipped.
 */
const rot = (dir: Direction) => DIRECTIONS.indexOf(dir) as Rotation;
const piece = (defId: string, x: number, y: number, dir: Direction, flipped = false): Placement => ({
  defId,
  x,
  y,
  rotation: rot(dir),
  flipped,
});
const alt = (x: number, y: number, dir: Direction, side: "R" | "L" = "R") => piece("alternator_gate", x, y, dir, side === "L");
const elbow = (x: number, y: number, dir: Direction, turn: "R" | "L") => piece("elbow_pipe", x, y, dir, turn === "L");
const cannon = (x: number, y: number, dir: Direction) => piece("rail_cannon", x, y, dir);
const pipe = (x: number, y: number, dir: Direction) => piece("straight_pipe", x, y, dir);

function freshState(encounter: EncounterDefinition = HEAD_SWAP): CombatState {
  return createCombatState(encounter, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rotation, p.flipped);
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function canAfford(state: CombatState, p: Placement): boolean {
  return state.player.mana >= PIECE_DEFS[p.defId].cost;
}

function playerShuttle(state: CombatState): PlacedPiece {
  const sh = state.player.board.pieces.find((p) => p.defId === "shuttle_doubler");
  if (!sh) throw new Error(`No Shuttle 2× on the board on turn ${state.turn}`);
  return sh;
}

function pieceAt(state: CombatState, defId: string, x: number, y: number): PlacedPiece {
  const p = state.player.board.pieces.find((q) => q.defId === defId && q.x === x && q.y === y);
  if (!p) throw new Error(`No ${defId} at (${x},${y}) on turn ${state.turn}`);
  return p;
}

const holdsOrb = (p: PlacedPiece) => p.cellStates.some((c) => c.orb !== null);

function ok(res: { ok: boolean; state: CombatState; reason?: string }, what: string): CombatState {
  if (!res.ok) throw new Error(`${what} failed: ${res.reason}`);
  return res.state;
}

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  /** Turn on which the last piece of the machine went down. */
  builtOnTurn: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  /** Twin-Beat's Echo Frame merges at +IN (returning echo + fresh orb). */
  rivalMerges: Array<{ tick: number; x: number; y: number; inputValues: number[]; outputValue: number }>;
  /** Twin-Beat's Echo Frame hops (exit cap → +IN). */
  rivalEchoes: Array<{ tick: number; value: number }>;
  /** Total rival shield standing on each tick (after its barriers fire), keyed by tick. */
  rivalShieldByTick: Map<number, number>;
  slides: Array<{ tick: number; side: string; from: number; to: number; toLane: 0 | 1; x: number }>;
  /** Player cells some orb moved into (`"x,y"`). */
  playerOrbCells: Set<string>;
  playerSpills: Array<{ tick: number; value: number; fromX: number; fromY: number; dir: Direction; reason: string }>;
  /** Mana spent on live edits (rotations) after the machine was built. */
  microMana: number;
}

/**
 * Builds `machine` in order, as fast as 4 mana per turn allows, then lets it run. `actions[turn]` is
 * applied during that turn's action phase, after the build step. Turn `n` is followed by tick `n`.
 */
function play(
  machine: Placement[],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  encounter: EncounterDefinition = HEAD_SWAP,
): RunLog {
  let state = freshState(encounter);
  const queue = [...machine];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    rivalHits: [],
    rivalMerges: [],
    rivalEchoes: [],
    rivalShieldByTick: new Map(),
    slides: [],
    playerOrbCells: new Set(),
    playerSpills: [],
    microMana: 0,
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    while (queue.length > 0 && canAfford(state, queue[0])) {
      state = place(state, queue.shift()!);
      if (queue.length === 0) log.builtOnTurn = state.turn;
    }
    const act = actions[state.turn];
    if (act) {
      const before = state.player.mana;
      state = act(state);
      log.microMana += before - state.player.mana;
    }
    const r = stepTick(state, PIECE_DEFS, encounter);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield" && e.side === "enemy") log.rivalShieldByTick.set(tick, e.totalShield);
      if (e.type === "combine" && e.side === "enemy") {
        log.rivalMerges.push({ tick, x: e.x, y: e.y, inputValues: [...e.inputValues], outputValue: e.outputValue });
      }
      if (e.type === "wrapper_echo" && e.side === "enemy") log.rivalEchoes.push({ tick, value: e.value });
      if (e.type === "orb_move" && e.side === "player") log.playerOrbCells.add(`${e.toX},${e.toY}`);
      if (e.type === "orb_spill" && e.side === "player") {
        log.playerSpills.push({ tick, value: e.value, fromX: e.fromX, fromY: e.fromY, dir: e.dir, reason: e.reason });
      }
      if (e.type === "shuttle_slide") {
        const s = e as SlideEvent;
        log.slides.push({ tick, side: s.side, from: s.fromValue, to: s.toValue, toLane: s.toLane, x: s.fromX });
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

const damageDealt = (r: RunLog) => r.playerHits.reduce((sum, h) => sum + h.hpLoss, 0);
const mySlides = (r: RunLog) => r.slides.filter((s) => s.side === "player");

const SHUTTLE_CELLS = getFootprint(PIECE_DEFS.shuttle_doubler, SHUTTLE.x, SHUTTLE.y, 0, false);

/** How many of the locked Shuttle 2×'s two tracks an orb actually ran through. */
function fedTracks(r: RunLog): number {
  return SHUTTLE_CELLS.filter((c) => r.playerOrbCells.has(`${c.x},${c.y}`)).length;
}

// ---------------------------------------------------------------------------
// Machines (the Shuttle 2× is already on the board)
// ---------------------------------------------------------------------------

/** The intended rig: Alternator on the core (N, then E), Elbow turning North, both tracks → Cannons. */
const INTENDED = [alt(2, 2, "N"), elbow(3, 2, "E", "L"), cannon(2, 0, "N"), cannon(3, 0, "N")];

/** Plain Pulse → Cannon: 2s into a guard that never drops below ⛨ 2. */
const PLAIN = [cannon(2, 2, "N")];
/** Alternator but no Elbow: track 0 only (every other orb; the East branch spills). */
const ALT_NO_ELBOW = [alt(2, 2, "N"), cannon(2, 0, "N"), cannon(3, 0, "N")];
/** Alternator flipped (N, then W): the West branch misses the Shuttle — track 0 only. */
const ALT_FLIPPED = [alt(2, 2, "N", "L"), elbow(1, 2, "W", "R"), cannon(2, 0, "N"), cannon(1, 1, "N")];
/** The Alternator straight into Cannons (no Shuttle in the path): 2s on both lanes. */
const ALT_BYPASS = [alt(2, 2, "N", "L"), elbow(1, 2, "W", "R"), cannon(1, 1, "N"), cannon(2, 0, "N")];
/** The intended frame with only one Cannon: every orb doubles, but the Elbow lane's 4s spill off the board. */
const ALT_ONE_CANNON = [alt(2, 2, "N"), elbow(3, 2, "E", "L"), cannon(2, 0, "N")];

// ---------------------------------------------------------------------------
// Live edits (micro)
// ---------------------------------------------------------------------------

type Actions = Record<number, (s: CombatState) => CombatState>;

/**
 * Hand-steers a loaded 1-tile piece: whenever `defId` at (x,y) holds an orb (and is in its base pose),
 * rotate it by `steer`; whenever it is empty and still steered, rotate it back. One action per turn.
 */
function steerer(defId: string, x: number, y: number, baseRotation: Rotation, steer: 1 | 3, shouldSteer: (n: number) => boolean = () => true) {
  let seen = 0;
  const actions: Actions = {};
  for (let turn = 1; turn <= HORIZON; turn++) {
    actions[turn] = (s) => {
      const p = s.player.board.pieces.find((q) => q.defId === defId && q.x === x && q.y === y);
      if (!p) return s;
      if (p.rotation === baseRotation && holdsOrb(p)) {
        seen++;
        if (!shouldSteer(seen)) return s;
        return ok(rotatePiece(s, PIECE_DEFS, p.instanceId, steer), `steer ${defId}`);
      }
      if (p.rotation !== baseRotation && !holdsOrb(p)) {
        return ok(rotatePiece(s, PIECE_DEFS, p.instanceId, steer === 1 ? 3 : 1), `unsteer ${defId}`);
      }
      return s;
    };
  }
  return actions;
}

// ---------------------------------------------------------------------------
// Exhaustive static machines
// ---------------------------------------------------------------------------

interface Machine {
  parts: Placement[];
  hasAlternator: boolean;
}

const keyOf = (parts: Placement[]) =>
  parts
    .map((p) => `${p.defId}@${p.x},${p.y}r${p.rotation}${p.flipped ? "f" : ""}`)
    .sort()
    .join("|");

/**
 * Every tree-shaped machine the Bin can grow from the Pulse Core's output: each open head is either
 * left empty (the orb spills) or capped with the Elbow (either turn), the Alternator (either side,
 * forking into two heads) or a Cannon. A head that reaches one of the locked Shuttle's tracks
 * travelling North runs through it and continues North; from any other side it spills.
 */
function allStaticMachines(): Machine[] {
  const inventory: Record<string, number> = {};
  for (const id of HEAD_SWAP.playerTrayDefIds) inventory[id] = (inventory[id] ?? 0) + 1;
  const shuttleKeys = new Set(SHUTTLE_CELLS.map((c) => `${c.x},${c.y}`));
  const occupied = new Set([`${CORE.x},${CORE.y}`, ...shuttleKeys]);
  const parts: Placement[] = [];
  const seen = new Set<string>();
  const machines: Machine[] = [];
  type Head = { x: number; y: number; dir: Direction };
  const next = (h: { x: number; y: number }, d: Direction): Head => ({ x: h.x + DIR_DELTA[d].dx, y: h.y + DIR_DELTA[d].dy, dir: d });
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < HEAD_SWAP.boardWidth && y < HEAD_SWAP.boardHeight;
  const grow = (heads: Head[]) => {
    if (heads.length === 0) {
      const key = keyOf(parts);
      if (!seen.has(key)) {
        seen.add(key);
        machines.push({ parts: [...parts], hasAlternator: parts.some((p) => p.defId === "alternator_gate") });
      }
      return;
    }
    const [h, ...rest] = heads;
    const key = `${h.x},${h.y}`;
    if (shuttleKeys.has(key)) {
      grow(h.dir === "N" ? [...rest, next(h, "N")] : rest);
      return;
    }
    grow(rest); // leave it empty (or let it spill into whatever is already there)
    if (!inBounds(h.x, h.y) || occupied.has(key)) return;
    const cap = (p: Placement, more: Head[]) => {
      if (!inventory[p.defId]) return;
      inventory[p.defId]--;
      occupied.add(key);
      parts.push(p);
      grow([...rest, ...more]);
      parts.pop();
      occupied.delete(key);
      inventory[p.defId]++;
    };
    const right = rotateDir(h.dir, 1);
    const left = rotateDir(h.dir, 3);
    cap(elbow(h.x, h.y, h.dir, "R"), [next(h, right)]);
    cap(elbow(h.x, h.y, h.dir, "L"), [next(h, left)]);
    cap(cannon(h.x, h.y, h.dir), []);
    cap(alt(h.x, h.y, h.dir, "R"), [next(h, h.dir), next(h, right)]);
    cap(alt(h.x, h.y, h.dir, "L"), [next(h, h.dir), next(h, left)]);
  };
  grow([{ x: CORE.x, y: CORE.y - 1, dir: "N" }]);
  return machines;
}

/** Player-built twins of each rival piece used here (same physical module, pre-rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_elbow: "elbow_pipe",
  enemy_echo_frame: "echo_frame",
  enemy_conduit: "straight_pipe",
  enemy_cannon: "rail_cannon",
  enemy_barrier: "aegis_clamp",
};

describe("Arc 2 · L4 Head Swap", () => {
  it("is tagged as the fourth Arc 2 level: an intro on a 5×4 board", () => {
    expect(HEAD_SWAP.id).toBe("arc2-04-head-swap");
    expect(HEAD_SWAP.name).toBe("Head Swap");
    expect(HEAD_SWAP.arcId).toBe("arc-2");
    expect(HEAD_SWAP.levelIndex).toBe(4);
    expect(HEAD_SWAP.levelKind).toBe("intro");
    expect([HEAD_SWAP.boardWidth, HEAD_SWAP.boardHeight]).toEqual([5, 4]);
    expect(HEAD_SWAP.playerBlockedCells ?? []).toEqual([]);
    expect(HEAD_SWAP.scriptedEvents).toEqual([]);
    expect([HEAD_SWAP.playerMaxHp, HEAD_SWAP.enemyMaxHp, HEAD_SWAP.playerMaxMana]).toEqual([12, 10, 4]);
  });

  it("ships 3 progressive hints: observation → strategy → the verified placement", () => {
    const hints = HEAD_SWAP.hints ?? [];
    expect(hints).toHaveLength(3);
    expect(hints[0]).toMatch(/slides/);
    expect(hints[0]).toMatch(/Echo Frame/);
    expect(hints[0]).toMatch(/flat ⛨ 2 on every tick from tick 2/);
    expect(hints[1]).toMatch(/bolted down/);
    expect(hints[1]).toMatch(/Alternator Gate/);
    expect(hints[1]).toMatch(/every orb doubles/);
    expect(hints[2]).toMatch(/directly above your Pulse Core/);
    expect(hints[2]).toMatch(/Rail Cannon on top of each track/);
    expect(hints[1]).toMatch(/first two turns/);
    for (const h of hints) expect(h).not.toMatch(/⛨ 4|stutters up|Stutter|Twin-Beat's Shuttle/);
    expect(HEAD_SWAP.description).toMatch(/Twin-Beat/);
    expect(HEAD_SWAP.description).toMatch(/Echo Frame/);
    expect(HEAD_SWAP.description).not.toMatch(/Stutter/);
  });

  describe("legality", () => {
    it("pre-builds exactly two locked pieces: the Pulse Core and the Shuttle 2× (North, unflipped, empty head on track 0)", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(2);
      expect(pieceAt(s, "pulse_core", CORE.x, CORE.y)).toMatchObject({ locked: true, rotation: 0 });
      const sh = playerShuttle(s);
      expect(sh).toMatchObject({ x: SHUTTLE.x, y: SHUTTLE.y, rotation: 0, locked: true });
      expect(Boolean(sh.flipped)).toBe(false);
      expect(sh.cellStates[0].altIndex).toBe(0);
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(HEAD_SWAP.enemyInitialPieces.length);
    });

    it("curates a 4-card Bin worth 7 mana: Alternator, one Elbow, two Rail Cannons — no Shuttle, no Straight Pipe", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(["alternator_gate", "elbow_pipe", "rail_cannon", "rail_cannon"]);
      expect(tray.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0)).toBe(7);
      for (const banned of [
        "shuttle_doubler",
        "straight_pipe",
        "booster_coil",
        "momentum_straight",
        "momentum_elbow",
        "rail_spur",
        "heavy_core",
        "combiner",
        "overclock_arm",
        "cryo_rail",
        "doubler",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds Twin-Beat strictly from real Arc-1/2 rivalTwin hardware — no Shuttle, no Rotary Core, one Echo Frame", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = HEAD_SWAP.enemyInitialPieces.map((p) => p.defId);
      expect(used).not.toContain("enemy_rotary_core");
      expect(used).not.toContain("enemy_shuttle_doubler");
      expect(used.filter((id) => id === "enemy_echo_frame")).toHaveLength(1);
      expect([...new Set(used)].sort()).toEqual(
        ["enemy_barrier", "enemy_cannon", "enemy_conduit", "enemy_echo_frame", "enemy_elbow", "enemy_emitter"].sort(),
      );
      for (const defId of new Set(used)) {
        expect(rivalIds.has(defId), defId).toBe(true);
        const def = PIECE_DEFS[defId];
        expect(def.owner).toBe("enemy");
        const twin = PIECE_DEFS[TWIN_OF[defId]];
        expect(twin, `${defId} has a player twin`).toBeDefined();
        expect(def.name).toBe(twin.name);
        expect(def.shortLabel).toBe(twin.shortLabel);
        expect(def.cells.map((c) => ({ dx: c.dx, dy: c.dy, kind: c.kind, ports: c.ports }))).toEqual(
          twin.cells.map((c) => {
            const r = rotateCellDef(c, 2);
            return { dx: r.dx, dy: r.dy, kind: r.kind, ports: r.ports };
          }),
        );
      }
    });

    it("the intended rig costs all 7 mana and is down by turn 2 at 4 mana per turn", () => {
      const r = play(INTENDED);
      expect(INTENDED.reduce((sum, p) => sum + PIECE_DEFS[p.defId].cost, 0)).toBe(7);
      expect(r.builtOnTurn).toBe(2);
    });
  });

  describe("Twin-Beat's machine (static, every beat readable — a preview of L06's Echo Frame)", () => {
    const live = play([]); // passive: survives to tick 14, watch every beat

    it("the front-row Echo Frame (+IN at (1,3), socket Pipe at (2,3)) MERGES at +IN every lap: 2 + 2 = 4 on ticks 3, 7, 11", () => {
      expect(live.ticks).toBe(14);
      expect(live.rivalMerges).toEqual([3, 7, 11].map((tick) => ({ tick, x: 1, y: 3, inputValues: [2, 2], outputValue: 4 })));
      // Each merge is a 2 hopping back from the exit cap onto a fresh 2.
      expect(live.rivalEchoes).toEqual([3, 7, 11].map((tick) => ({ tick, value: 2 })));
      const frame = live.final.enemy.board.pieces.find((p) => p.defId === "enemy_echo_frame")!;
      expect(frame).toMatchObject({ x: 1, y: 3, rotation: 3 });
      expect(live.final.enemy.board.pieces.find((p) => p.x === 2 && p.y === 3)?.defId).toBe("enemy_conduit");
    });

    it("so its Cannon hits a flat 4 every 4 ticks — ticks 6, 10, 14: 12 HP gone on tick 14", () => {
      expect(live.rivalHits).toEqual([6, 10, 14].map((tick) => ({ tick, raw: 4, blocked: 0, hpLoss: 4 })));
      expect(live.final.player.hp).toBe(0);
    });

    it("nothing on its side ever slides a Shuttle head", () => {
      expect(live.slides.filter((s) => s.side === "enemy")).toEqual([]);
    });

    it("guards with a flat ⛨ 2 on EVERY tick from tick 2 (none on tick 1) — never more", () => {
      expect(live.rivalShieldByTick.has(1)).toBe(false);
      for (let tick = 2; tick <= 14; tick++) expect(live.rivalShieldByTick.get(tick), `tick ${tick}`).toBe(2);
    });
  });

  describe("the locked Shuttle 2× (no head resets, no juggling)", () => {
    it("cannot be rotated, flipped, moved or removed", () => {
      const s = freshState();
      const id = playerShuttle(s).instanceId;
      for (const res of [
        rotatePiece(s, PIECE_DEFS, id, 1),
        rotatePiece(s, PIECE_DEFS, id, 3),
        flipPiece(s, PIECE_DEFS, id),
        movePiece(s, PIECE_DEFS, id, SHUTTLE.x, SHUTTLE.y, 0, true),
        movePiece(s, PIECE_DEFS, id, SHUTTLE.x, SHUTTLE.y, 2, false),
        movePiece(s, PIECE_DEFS, id, 0, 0, 0, false),
        removePiece(s, PIECE_DEFS, id),
      ]) {
        expect(res).toMatchObject({ ok: false, reason: "Piece is locked" });
      }
    });

    it("the orb-recycling juggle is dead: a loaded Elbow fired back South into the Shuttle spills on its output port", () => {
      // The 4 leaving track 0 is caught by an Elbow on (2,0); every time it holds an orb it is rotated
      // clockwise to fire South — straight back into the Shuttle's North (output) port.
      const r = play([alt(2, 2, "N"), elbow(2, 0, "N", "R")], steerer("elbow_pipe", 2, 0, rot("N"), 1));
      expect(r.microMana).toBeGreaterThan(0);
      const bounced = r.playerSpills.filter((s) => s.fromX === 2 && s.fromY === 0 && s.dir === "S");
      expect(bounced.length).toBeGreaterThan(0);
      for (const s of bounced) expect(s.reason).toBe("port_mismatch");
      // The Shuttle only ever doubles a 2: no orb is ever doubled twice.
      for (const s of mySlides(r)) expect(s).toMatchObject({ from: 2, to: 4 });
      expect(r.final.outcome).toBe("defeat");
      expect(damageDealt(r)).toBe(0);
    });
  });

  describe("losing lines", () => {
    it("passive play (just the Pulse Core): the orbs spill, dead on tick 14 without scratching Twin-Beat", () => {
      const r = play([]);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(r.final.enemy.hp).toBe(10);
    });

    it("plain Pulse → Cannon: every 2 bounces (0 damage) — dead on tick 14", () => {
      const r = play(PLAIN);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(r.playerHits.length).toBeGreaterThanOrEqual(6);
      for (const h of r.playerHits) expect(h).toMatchObject({ raw: 2, hpLoss: 0 });
      expect(r.final.enemy.hp).toBe(10);
    });

    it("Alternator without the Elbow (single track): one 4, then the head parks and the 2s bounce — dead on tick 14", () => {
      const r = play(ALT_NO_ELBOW);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(fedTracks(r)).toBe(1);
      expect(mySlides(r)).toEqual([{ tick: 4, side: "player", from: 2, to: 4, toLane: 1, x: 2 }]);
      expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
        [5, 4, 2],
        [9, 2, 0],
        [13, 2, 0],
      ]);
      expect(r.final.enemy.hp).toBe(8);
    });

    it("Alternator flipped West: the second lane misses the Shuttle — one 4, dead on tick 14", () => {
      const r = play(ALT_FLIPPED);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(fedTracks(r)).toBe(1);
      expect(mySlides(r)).toHaveLength(1);
      expect(r.final.enemy.hp).toBe(8);
    });

    it("Alternator lanes bypassing the Shuttle: 2s on both lanes, all bounce — dead on tick 14", () => {
      const r = play(ALT_BYPASS);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(r.final.enemy.hp).toBeGreaterThanOrEqual(8);
    });

    it("one Cannon under the two-track Shuttle: every orb doubles, but half of them spill — dead on tick 14", () => {
      const r = play(ALT_ONE_CANNON);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(fedTracks(r)).toBe(2);
      expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
        [5, 4, 2],
        [9, 4, 2],
        [13, 4, 2],
      ]);
      expect(r.final.enemy.hp).toBe(4);
    });

    it("shield pairing (a ⛨ 2 soaks only the first hit of a tick): one 4 + paired 2s = 8 by tick 14 — two short", () => {
      // North lane: track 0 → Elbow → Cannon turned East (3 moves); East lane: straight into a Cannon
      // (1 move). Both land on the same tick, so the guard soaks one and the other goes through whole.
      const r = play([alt(2, 2, "N"), elbow(2, 0, "N", "R"), cannon(3, 0, "E"), cannon(3, 2, "E")]);
      expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
        [6, 2, 0],
        [6, 4, 4],
        [10, 2, 0],
        [10, 2, 2],
        [14, 2, 0],
        [14, 2, 2],
      ]);
      expect(damageDealt(r)).toBe(8);
      expect(r.final.outcome).toBe("defeat");
      expect(r.ticks).toBe(14);
      expect(r.final.enemy.hp).toBe(2);
    });

    it("an Alternator dropped in late (turn 4): orb #2 is the first through, every hit slips two ticks — dead on tick 14", () => {
      const late = play(INTENDED.filter((p) => p.defId !== "alternator_gate"), { 4: (s) => place(s, alt(2, 2, "N")) });
      expect(late.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([
        [7, 4, 2],
        [10, 4, 2],
        [11, 4, 2],
        [14, 4, 2],
      ]);
      expect(late.final.outcome).toBe("defeat");
      expect(late.ticks).toBe(14);
      expect(late.final.enemy.hp).toBe(2);
    });

    it("hand-steering a loaded Elbow on the core (no Alternator): only track 0 is reachable — one 4, ever", () => {
      // The Elbow (S → E) catches each orb; rotated counter-clockwise while loaded it fires North into
      // track 0, then is turned back for the next orb. Track 1 needs a North turn at (3,2) that the Bin
      // no longer has, so the head parks after the first double.
      const r = play(
        [elbow(2, 2, "N", "R"), cannon(2, 0, "N"), cannon(3, 0, "N")],
        steerer("elbow_pipe", 2, 2, rot("N"), 3),
      );
      expect(r.microMana).toBeGreaterThan(0);
      expect(fedTracks(r)).toBe(1);
      expect(mySlides(r)).toHaveLength(1);
      expect(r.playerHits.filter((h) => h.raw === 4)).toHaveLength(1);
      expect(damageDealt(r)).toBe(2);
      expect(r.final.outcome).toBe("defeat");
    });
  });

  describe("winning lines", () => {
    it("Pulse → Alternator → both tracks → two Cannons: 4, 4, 4, 4, 4 → wins on tick 13 at 4 HP, hands-free", () => {
      const r = play(INTENDED);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(13);
      expect(r.final.enemy.hp).toBe(0);
      expect(r.final.player.hp).toBe(4);
      expect(r.rivalHits.map((h) => [h.tick, h.raw])).toEqual([
        [6, 4],
        [10, 4],
      ]);
      // The head swaps tracks on EVERY orb …
      const mine = mySlides(r);
      expect(mine.map((s) => s.tick)).toEqual([4, 7, 8, 11, 12]);
      expect(mine.map((s) => s.toLane)).toEqual([1, 0, 1, 0, 1]);
      for (const s of mine) expect(s).toMatchObject({ from: 2, to: 4 });
      // … and every 4 lands through the flat ⛨ 2 for 2.
      expect(r.playerHits).toEqual([5, 8, 9, 12, 13].map((tick) => ({ tick, raw: 4, blocked: 2, hpLoss: 2 })));
      expect(r.microMana).toBe(0);
    });

    it("building it Cannons-first (Alternator last, on turn 2) wins the same way: tick 13 at 4 HP", () => {
      const order = [cannon(2, 0, "N"), cannon(3, 0, "N"), elbow(3, 2, "E", "L"), alt(2, 2, "N")];
      const r = play(order);
      expect(r.builtOnTurn).toBe(2);
      expect(r.final.outcome).toBe("victory");
      expect(r.ticks).toBe(13);
      expect(r.final.player.hp).toBe(4);
    });
  });

  describe("every static machine the Bin can build", () => {
    const machines = allStaticMachines();
    const results = machines.map((m) => ({ m, r: play(m.parts) }));
    const winners = results.filter(({ r }) => r.final.outcome === "victory");

    it("enumerates a meaningful search space (62 machines)", () => {
      expect(machines).toHaveLength(62);
    });

    it("exactly one wins: the intended rig", () => {
      expect(winners.map(({ m }) => keyOf(m.parts))).toEqual([keyOf(INTENDED)]);
    });

    it("only Alternator-fed, two-track, two-Cannon rigs win — and the intended rig is among them", () => {
      expect(winners.length).toBeGreaterThan(0);
      for (const { m, r } of winners) {
        expect(m.hasAlternator, JSON.stringify(m.parts)).toBe(true);
        expect(fedTracks(r), JSON.stringify(m.parts)).toBe(2);
        expect(m.parts.filter((p) => p.defId === "rail_cannon")).toHaveLength(2);
        expect(r.ticks).toBeLessThanOrEqual(14);
        expect(r.final.player.hp).toBeGreaterThan(0);
      }
      expect(new Set(winners.map(({ m }) => keyOf(m.parts))).has(keyOf(INTENDED))).toBe(true);
    });

    it("no single-track machine deals more than one 4 (nothing re-arms the head)", () => {
      for (const { m, r } of results) {
        if (fedTracks(r) === 2) continue;
        expect(mySlides(r).length, JSON.stringify(m.parts)).toBeLessThanOrEqual(1);
        expect(r.final.outcome).toBe("defeat");
      }
    });
  });

  describe("design guard: why the Bin has no Straight Pipe", () => {
    it("a loaded Straight Pipe on the core, steered East every other orb into an Elbow, is a manual Alternator", () => {
      const withPipe: EncounterDefinition = { ...HEAD_SWAP, playerTrayDefIds: [...HEAD_SWAP.playerTrayDefIds, "straight_pipe"] };
      const r = play(
        [pipe(2, 2, "N"), elbow(3, 2, "E", "L"), cannon(2, 0, "N"), cannon(3, 0, "N")],
        steerer("straight_pipe", 2, 2, rot("N"), 1, (n) => n % 2 === 0),
        withPipe,
      );
      expect(fedTracks(r)).toBe(2);
      expect(r.final.outcome).toBe("victory");
    });
  });
});
