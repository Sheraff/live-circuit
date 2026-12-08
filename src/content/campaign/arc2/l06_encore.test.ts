import { describe, expect, it } from "vitest";
import { movePiece, placePiece, removePiece } from "../../../engine/actions";
import { rotateCellDef } from "../../../engine/geometry";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { ENEMY_PIECES, PIECE_DEFS } from "../../pieces";
import { ENCORE } from "./l06_encore";

/** Generous horizon: every line here is decided by tick 20. */
const HORIZON = 40;

type Dir = Rotation; // 0 N, 1 E, 2 S, 3 W (a straight tile's rotation IS its flow direction)
const N: Dir = 0;
const E: Dir = 1;
const W: Dir = 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const PULSE = { x: 1, y: 4 };
const HEAVY = { x: 3, y: 4 };

type CombineEvent = Extract<TickEvent, { type: "combine" }>;

interface Placement {
  defId: string;
  x: number;
  y: number;
  rot: Rotation;
  flip?: boolean;
}

const at = (defId: string, x: number, y: number, rot: Rotation = N, flip = false): Placement => ({
  defId,
  x,
  y,
  rot,
  ...(flip ? { flip } : {}),
});
/** The Echo Frame is anchored on its +IN cell; facing North its socket is (x, y−1) and its exit cap (x, y−2). */
const Frame = (x: number, y: number) => at("echo_frame", x, y);
const Boost = (x: number, y: number, rot: Rotation = N) => at("booster_coil", x, y, rot);
const Rail = (x: number, y: number, rot: Rotation = N) => at("momentum_straight", x, y, rot);
/** Momentum Bend entered heading `heading`: turns right (clockwise) by default, left when `left`. */
const Bend = (x: number, y: number, heading: Rotation, left = false) => at("momentum_elbow", x, y, heading, left);
const Cannon = (x: number, y: number, heading: Rotation = N) => at("rail_cannon", x, y, heading);
const Clamp = (x: number, y: number, heading: Rotation = N) => at("aegis_clamp", x, y, heading);

// ---------------------------------------------------------------------------
// Machines (Pulse Core at (1,4), Heavy Core at (3,4), both firing North)
// ---------------------------------------------------------------------------

/** The discovery: Echo Frame [Booster] on the PULSE Core → Cannon. 2 → 4, merge with the next 2 → 6 → 8. */
const PULSE_ECHO_BOOSTER = [Frame(1, 3), Boost(1, 2), Cannon(1, 0)];
/** The beat shield: Heavy → Rail (4) → Bend (6) → Aegis Clamp, landing 3 tiles out = on every slam. */
const SHIELD_EAST = [Rail(3, 3), Bend(3, 2, N), Clamp(4, 2, E)];
const SHIELD_WEST = [Rail(3, 3), Bend(3, 2, N, true), Clamp(2, 2, W)];
const INTENDED = [...PULSE_ECHO_BOOSTER, ...SHIELD_EAST];

/** The intuitive trap: the frame on the stronger HEAVY Core. 3 → 5, echoes ALONE → 7: bounces off ⛨ 7. */
const HEAVY_ECHO_BOOSTER = [Frame(3, 3), Boost(3, 2), Cannon(3, 0)];
/** The trap's best follow-up: Momentum AFTER the frame, 7 → 8 → 10, turned along the front row. */
const HEAVY_ECHO_BOOSTER_BEND_RAIL = [Frame(3, 3), Boost(3, 2), Bend(3, 0, N, true), Rail(2, 0, W), Cannon(1, 0, W)];
/** Frameless Heavy line: 3 → 4 → 6 → 8 every 3 ticks — the right number, but it spends every Momentum tile. */
const HEAVY_RAIL_BEND_BOOST = [Rail(3, 3), Bend(3, 2, N, true), Boost(2, 2, W), Cannon(1, 2, W)];

function freshState(enc: EncounterDefinition = ENCORE): CombatState {
  return createCombatState(enc, PIECE_DEFS);
}

function place(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" in the Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement of ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function moveTo(state: CombatState, from: [number, number], to: [number, number], rot?: Rotation): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === from[0] && p.y === from[1]);
  if (!piece) throw new Error(`No player piece at (${from}) on turn ${state.turn}`);
  const res = movePiece(state, PIECE_DEFS, piece.instanceId, to[0], to[1], rot);
  if (!res.ok) throw new Error(`Cannot move (${from}) → (${to}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function removeAt(state: CombatState, pos: [number, number]): CombatState {
  const piece = state.player.board.pieces.find((p) => p.x === pos[0] && p.y === pos[1]);
  if (!piece) throw new Error(`No player piece at (${pos}) on turn ${state.turn}`);
  const res = removePiece(state, PIECE_DEFS, piece.instanceId);
  if (!res.ok) throw new Error(`Cannot remove (${pos}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

interface Hit {
  tick: number;
  raw: number;
  blocked: number;
  hpLoss: number;
}

interface Merge {
  tick: number;
  inputValues: number[];
  outputValue: number;
  x: number;
  y: number;
}

interface RunLog {
  final: CombatState;
  ticks: number;
  /** Turn on which the last piece of the machine went down. */
  builtOnTurn: number;
  playerHits: Hit[];
  rivalHits: Hit[];
  playerShields: Array<{ tick: number; value: number }>;
  rivalShields: Array<{ tick: number; value: number; x: number; y: number }>;
  rivalMerges: Merge[];
  playerMerges: Merge[];
}

/**
 * Plays the build either by explicit turn (`turns[0]` on turn 1 …) or, for a flat list, first-fit:
 * every turn places each queued piece (in order) that the 4 mana still covers. `actions[turn]` runs
 * after the build step. Turn `n` is followed by tick `n`.
 */
function play(
  build: Placement[] | Placement[][],
  actions: Record<number, (s: CombatState) => CombatState> = {},
  enc: EncounterDefinition = ENCORE,
): RunLog {
  let state = freshState(enc);
  const byTurn = Array.isArray(build[0]) ? (build as Placement[][]).map((t) => [...t]) : null;
  const queue = byTurn ? [] : [...(build as Placement[])];
  const log: RunLog = {
    final: state,
    ticks: 0,
    builtOnTurn: 0,
    playerHits: [],
    rivalHits: [],
    playerShields: [],
    rivalShields: [],
    rivalMerges: [],
    playerMerges: [],
  };
  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    if (byTurn) {
      const todo = byTurn[state.turn - 1];
      if (todo) {
        for (const p of todo) state = place(state, p);
        if (todo.length > 0) log.builtOnTurn = state.turn;
      }
    } else {
      for (let i = 0; i < queue.length; ) {
        if (state.player.mana >= PIECE_DEFS[queue[i].defId].cost) {
          state = place(state, queue.splice(i, 1)[0]);
          if (queue.length === 0) log.builtOnTurn = state.turn;
        } else i++;
      }
    }
    const act = actions[state.turn];
    if (act) state = act(state);
    const r = stepTick(state, PIECE_DEFS, enc);
    const tick = ++log.ticks;
    for (const e of r.events) {
      if (e.type === "damage") {
        const hit = { tick, raw: e.raw, blocked: e.blocked, hpLoss: e.hpLoss };
        (e.sourceSide === "player" ? log.playerHits : log.rivalHits).push(hit);
      }
      if (e.type === "shield" && e.side === "enemy") log.rivalShields.push({ tick, value: e.value, x: e.x, y: e.y });
      if (e.type === "shield" && e.side === "player") log.playerShields.push({ tick, value: e.value });
      if (e.type === "combine") {
        const c = e as CombineEvent;
        const m = { tick, inputValues: [...c.inputValues].sort((a, b) => a - b), outputValue: c.outputValue, x: c.x, y: c.y };
        (c.side === "enemy" ? log.rivalMerges : log.playerMerges).push(m);
      }
    }
    state = r.nextState;
  }
  log.final = state;
  return log;
}

function expectDefeat(r: RunLog, tick: number, enemyHpLeft: number) {
  expect(r.final.outcome).toBe("defeat");
  expect(r.ticks).toBe(tick);
  expect(r.final.player.hp).toBe(0);
  expect(r.final.enemy.hp).toBe(enemyHpLeft);
}

const SLAMS = [3, 6, 9, 12, 15, 18];

// ---------------------------------------------------------------------------
// Exhaustive static search: every core-fed line the Bin can lay on the 5×5 board
// ---------------------------------------------------------------------------

interface Line {
  sig: string;
  sink: "rail_cannon" | "aegis_clamp";
  pieces: Placement[];
  cells: string[];
}

const ABBR: Record<string, string> = {
  echo_frame: "E",
  booster_coil: "B",
  momentum_straight: "R",
  momentum_elbow: "M",
  rail_cannon: "C",
  aegis_clamp: "S",
};

/**
 * Every line an orb from `core` can follow through Bin tiles into a sink: straight tiles in line,
 * the Bend turning either way, and the Echo Frame (+IN, socket, exit cap in line) with a Rail or
 * Booster in its socket — or the Bend, which turns the orb out of the socket.
 */
function enumerateLines(core: { x: number; y: number }, label: string): Line[] {
  const out: Line[] = [];
  const inv: Record<string, number> = {};
  for (const d of ENCORE.playerTrayDefIds) inv[d] = (inv[d] ?? 0) + 1;
  const used = new Set([`${PULSE.x},${PULSE.y}`, `${HEAVY.x},${HEAVY.y}`]);
  const free = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < ENCORE.boardWidth && y < ENCORE.boardHeight && !used.has(`${x},${y}`);
  const take = (defId: string, then: () => void) => {
    if (!inv[defId]) return;
    inv[defId]--;
    then();
    inv[defId]++;
  };
  const turnings = (d: Dir) => [[((d + 1) % 4) as Dir, false] as const, [((d + 3) % 4) as Dir, true] as const];
  const rec = (x: number, y: number, d: Dir, pieces: Placement[], cells: string[], sig: string) => {
    const nx = x + DX[d];
    const ny = y + DY[d];
    if (!free(nx, ny)) return;
    const k = `${nx},${ny}`;
    for (const sink of ["rail_cannon", "aegis_clamp"] as const) {
      take(sink, () => out.push({ sig: sig + ABBR[sink], sink, pieces: [...pieces, at(sink, nx, ny, d)], cells: [...cells, k] }));
    }
    used.add(k);
    for (const straight of ["momentum_straight", "booster_coil"]) {
      take(straight, () => rec(nx, ny, d, [...pieces, at(straight, nx, ny, d)], [...cells, k], sig + ABBR[straight]));
    }
    take("momentum_elbow", () => {
      for (const [nd, left] of turnings(d)) rec(nx, ny, nd, [...pieces, Bend(nx, ny, d, left)], [...cells, k], `${sig}M`);
    });
    const [sx, sy, ox, oy] = [nx + DX[d], ny + DY[d], nx + 2 * DX[d], ny + 2 * DY[d]];
    if (free(sx, sy) && free(ox, oy)) {
      take("echo_frame", () => {
        const frame = at("echo_frame", nx, ny, d);
        const fc = [...cells, k, `${sx},${sy}`, `${ox},${oy}`];
        used.add(`${sx},${sy}`);
        used.add(`${ox},${oy}`);
        for (const straight of ["momentum_straight", "booster_coil"]) {
          take(straight, () => rec(ox, oy, d, [...pieces, frame, at(straight, sx, sy, d)], fc, `${sig}E[${ABBR[straight]}]`));
        }
        take("momentum_elbow", () => {
          for (const [nd, left] of turnings(d)) rec(sx, sy, nd, [...pieces, frame, Bend(sx, sy, d, left)], fc, `${sig}E[M>]`);
        });
        used.delete(`${sx},${sy}`);
        used.delete(`${ox},${oy}`);
      });
    }
    used.delete(k);
  };
  rec(core.x, core.y, N, [], [], `${label}>`);
  return out;
}

/** Player-built twins of each rival piece used here (same physical module, pre-rotated 180°). */
const TWIN_OF: Record<string, string> = {
  enemy_emitter: "pulse_core",
  enemy_heavy_emitter: "heavy_core",
  enemy_momentum_straight: "momentum_straight",
  enemy_adder: "booster_coil",
  enemy_elbow: "elbow_pipe",
  enemy_combiner: "combiner",
  enemy_cannon: "rail_cannon",
  enemy_barrier: "aegis_clamp",
};

describe("Arc 2 · L6 Encore", () => {
  it("is tagged as the sixth Arc 2 level: an intro on an open 5×5 board with 3 progressive hints", () => {
    expect(ENCORE.id).toBe("arc2-06-encore");
    expect(ENCORE.name).toBe("Encore");
    expect(ENCORE.arcId).toBe("arc-2");
    expect(ENCORE.levelIndex).toBe(6);
    expect(ENCORE.levelKind).toBe("intro");
    expect([ENCORE.boardWidth, ENCORE.boardHeight]).toEqual([5, 5]);
    expect(ENCORE.playerBlockedCells ?? []).toEqual([]);
    expect(ENCORE.scriptedEvents).toEqual([]);
    expect([ENCORE.playerMaxHp, ENCORE.enemyMaxHp, ENCORE.playerMaxMana]).toEqual([14, 4, 4]);
    expect(ENCORE.hints).toHaveLength(3);
    for (const text of [ENCORE.description, ...(ENCORE.hints ?? [])]) {
      expect(text.length).toBeGreaterThan(40);
      expect(text, text).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
      expect(text, text).not.toMatch(/\b(?:col(?:umn)?|row)\s*\d+\b/i);
      expect(text, text).not.toMatch(/\b(?:north|south|east|west)(?:ward)?\b/i);
      expect(text, text).not.toMatch(/time\s+spine/i);
    }
  });

  describe("legality", () => {
    it("starts from TWO locked cores on the back row: Pulse (2 / 2 ticks) at (1,4), Heavy (3 / 3 ticks) at (3,4)", () => {
      const s = freshState();
      expect(s.player.board.pieces).toHaveLength(2);
      expect(s.player.board.pieces).toEqual([
        expect.objectContaining({ defId: "pulse_core", x: 1, y: 4, rotation: N, locked: true }),
        expect.objectContaining({ defId: "heavy_core", x: 3, y: 4, rotation: N, locked: true }),
      ]);
      expect(PIECE_DEFS.pulse_core.cells[0].producer).toMatchObject({ cadence: 2, value: 2, initialCountdown: 2 });
      expect(PIECE_DEFS.heavy_core.cells[0].producer).toMatchObject({ cadence: 3, value: 3, initialCountdown: 3 });
      expect(s.player.mana).toBe(4);
      expect(s.enemy.board.pieces).toHaveLength(ENCORE.enemyInitialPieces.length);
    });

    it("curates a 6-card Bin — ONE Echo Frame, one Booster, two Momentum tiles, one Cannon, one Clamp — 11 mana, no filler", () => {
      const tray = freshState().tray.map((t) => t.defId);
      expect([...tray].sort()).toEqual(
        ["echo_frame", "booster_coil", "momentum_straight", "momentum_elbow", "rail_cannon", "aegis_clamp"].sort(),
      );
      expect(tray.reduce((sum, id) => sum + PIECE_DEFS[id].cost, 0)).toBe(11);
      for (const banned of [
        "overclock_arm",
        "doubler",
        "flywheel_base",
        "cryo_rail",
        "combiner",
        "shuttle_doubler",
        "straight_pipe",
        "elbow_pipe",
        "momentum_bar",
        "pulse_core",
        "heavy_core",
      ]) {
        expect(tray, banned).not.toContain(banned);
      }
    });

    it("builds Call & Response from real rivalTwin hardware — a Combiner, and NO Echo Frame / Overclock / Cryo", () => {
      const rivalIds = new Set(ENEMY_PIECES.map((d) => d.id));
      const used = ENCORE.enemyInitialPieces.map((p) => p.defId);
      for (const banned of [
        "enemy_echo_frame",
        "enemy_overclock_arm",
        "enemy_multiplier",
        "enemy_core_doubler",
        "enemy_flywheel_base",
        "enemy_cryo",
        "enemy_boost_cryo",
      ]) {
        expect(used, banned).not.toContain(banned);
      }
      expect(used.filter((id) => id === "enemy_combiner")).toHaveLength(1);
      expect(used.filter((id) => id === "enemy_heavy_emitter")).toHaveLength(2);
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

    it("there is no room for Momentum BEFORE a working frame: it must sit right on a core (its exit needs the front row)", () => {
      // A North frame after one more tile ends on y=0 and dumps its orbs off the board.
      const r = play([Rail(3, 3), Frame(3, 2), Boost(3, 1), Bend(1, 3, N), Clamp(2, 3, E)]);
      expect(r.playerHits).toEqual([]);
      // … and in the exhaustive search, every frame that replays its socket (a Rail or Booster in it,
      // so the exit cap is reached) is the core's very first tile.
      for (const [core, label] of [[PULSE, "Pls"], [HEAVY, "Hvy"]] as const) {
        for (const line of enumerateLines(core, label)) {
          if (/E\[[RB]\]/.test(line.sig)) expect(line.sig.startsWith(`${label}>E[`), line.sig).toBe(true);
        }
      }
    });
  });

  describe("Call & Response's machine (static, every beat readable)", () => {
    const r = play([]); // passive: absorbs two 6-slams and dies on tick 9

    it("walls off EVERY tick from tick 3 with ⛨ 7 (Wall B on 3, 6, 8 …; pre-loaded Wall A on 4, 5, 7 …)", () => {
      expect(r.rivalShields.map((s) => s.tick)).toEqual([3, 4, 5, 6, 7, 8, 9]);
      for (const s of r.rivalShields) {
        expect(s, `tick ${s.tick}`).toMatchObject(
          s.tick === 3 || (s.tick >= 6 && s.tick % 2 === 0) ? { value: 7, x: 2, y: 4 } : { value: 7, x: 4, y: 0 },
        );
      }
      // Longer runs keep it up on every tick (checked on the intended win, which lasts to tick 20).
      const long = play(INTENDED);
      expect(long.rivalShields.map((s) => s.tick)).toEqual(Array.from({ length: 18 }, (_, i) => i + 3));
      for (const s of long.rivalShields) expect(s.value, `tick ${s.tick}`).toBe(7);
    });

    it("Call and Response — two Heavy cores — MERGE in the Combiner (3 + 3 = 6) one tick before each slam", () => {
      expect(r.rivalMerges).toEqual([2, 5, 8].map((tick) => ({ tick, inputValues: [3, 3], outputValue: 6, x: 3, y: 3 })));
    });

    it("… and its cannon slams 6 on the Heavy beat (3, 6, 9): 14 HP absorbs two slams, dies on tick 9", () => {
      expect(r.rivalHits).toEqual([
        { tick: 3, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 6, raw: 6, blocked: 0, hpLoss: 6 },
        { tick: 9, raw: 6, blocked: 0, hpLoss: 2 },
      ]);
      expectDefeat(r, 9, 4);
    });
  });

  describe("losing lines", () => {
    const SANDBOX_HP = { ...ENCORE, playerMaxHp: 99 };

    it("THE TRAP — Echo Frame [Booster] on the stronger Heavy Core: 3 → 5, echoes ALONE → 7, bounces off ⛨ 7 forever", () => {
      // The Momentum tiles move to the Pulse Core instead — and a Pulse shield can't follow the Heavy beat.
      // At 14 HP you survive tick 6 (2 HP) and tick 9 (1 HP, watching the 7 bounce off ⛨ 7) before dying on tick 12.
      const trap = [...HEAVY_ECHO_BOOSTER, Rail(1, 3), Bend(1, 2, N), Clamp(2, 2, E)];
      const r = play(trap);
      expect(r.playerMerges).toEqual([]);
      expect(r.playerHits).toEqual([9, 12].map((tick) => ({ tick, raw: 7, blocked: 7, hpLoss: 0 })));
      expectDefeat(r, 12, 4);
      // Even with infinite HP, the Heavy frame never merges and its 7s bounce off ⛨ 7 forever.
      const long = play(trap, {}, SANDBOX_HP);
      expect(long.playerMerges).toEqual([]);
      expect(long.playerHits.slice(0, 3)).toEqual([9, 12, 15].map((tick) => ({ tick, raw: 7, blocked: 7, hpLoss: 0 })));
      expect(long.playerShields.slice(0, 4)).toEqual([5, 7, 9, 11].map((tick) => ({ tick, value: 5 })));
      expect(long.final.enemy.hp).toBe(4);
    });

    it("the trap's best follow-up — Momentum AFTER the Heavy frame (7 → 8 → 10) — dies on tick 9 behind a bare Pulse Clamp", () => {
      const r = play([...HEAVY_ECHO_BOOSTER_BEND_RAIL, Clamp(1, 3)]);
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 9, 4);
    });

    it.each([
      ["Pulse → Echo[Booster] → Cannon alone (8s, no shield)", PULSE_ECHO_BOOSTER, 9, 3],
      ["Heavy → Rail → Bend → Booster → Cannon alone (8 every 3 ticks)", HEAVY_RAIL_BEND_BOOST, 9, 3],
      ["reversed roles: Heavy → Rail → Bend → Booster → Cannon + Pulse → Clamp (⛨ 2 off the beat)", [...HEAVY_RAIL_BEND_BOOST, Clamp(1, 3)], 9, 3],
      [
        "the Bend on offense: Pulse → Echo[Booster] → Bend → Cannon (9) + Heavy → Rail → Clamp (⛨ 4 lands OFF the beat)",
        [Frame(1, 3), Boost(1, 2), Bend(1, 0, N), Cannon(2, 0, E), Rail(3, 3), Clamp(3, 2)],
        9,
        2,
      ],
    ] as const)("PURE OFFENSE — %s — dies to the 6-slams", (_label, machine, tick, enemyHp) => {
      const r = play([...machine]);
      for (const h of r.rivalHits) expect(h.raw).toBe(6);
      expectDefeat(r, tick, enemyHp);
    });

    it("the off-beat Clamp: Heavy → Rail → Clamp lands on ticks 5, 8, 11 — between the slams, never on them", () => {
      const r = play([Frame(1, 3), Boost(1, 2), Bend(1, 0, N), Cannon(2, 0, E), Rail(3, 3), Clamp(3, 2)], {}, SANDBOX_HP);
      expect(r.playerShields.slice(0, 3).map((s) => s.tick)).toEqual([5, 8, 11]);
      expect(r.playerShields.every((s) => !SLAMS.includes(s.tick))).toBe(true);
    });

    it.each([
      ["Pulse → Booster (4)", [Boost(1, 3), Cannon(1, 2)], 4],
      ["Heavy → Rail → Bend (6)", [Rail(3, 3), Bend(3, 2, N), Cannon(4, 2, E)], 6],
      ["Pulse → Rail → Bend → Booster (7)", [Rail(1, 3), Bend(1, 2, N), Boost(2, 2, E), Cannon(3, 2, E)], 7],
      ["Pulse → Booster → Rail → Bend (7)", [Boost(1, 3), Rail(1, 2), Bend(1, 1, N), Cannon(2, 1, E)], 7],
      ["Pulse → Echo[Rail] (3 merges with 2 → Rail 6)", [Frame(1, 3), Rail(1, 2), Cannon(1, 0)], 6],
    ] as const)("FRAMELESS / wrong socket — %s — bounces off ⛨ 7 on every beat", (_label, machine, value) => {
      const real = play([...machine]);
      expect(real.final.outcome).toBe("defeat");
      expect(real.final.enemy.hp).toBe(4);
      // Confirm the shot itself bounces off ⛨ 7 (even for slower lines whose first shot lands past tick 9).
      const probe = play([...machine], {}, SANDBOX_HP);
      expect(probe.playerHits.length).toBeGreaterThan(0);
      for (const h of probe.playerHits) expect(h, `tick ${h.tick}`).toMatchObject({ raw: value, hpLoss: 0 });
      expect(probe.final.enemy.hp).toBe(4);
    });

    it("D18 Bin-dump: plausibly placing all 6 Bin cards into sloppy layouts (wrong core, wrong socket, or off-beat Bend) loses", () => {
      // Dump A: Echo Frame[Booster] on Heavy Core + Rail → Bend → Clamp on Pulse Core.
      const dumpA = [...HEAVY_ECHO_BOOSTER, Rail(1, 3), Bend(1, 2, N), Clamp(2, 2, E)];
      expect(dumpA).toHaveLength(ENCORE.playerTrayDefIds.length);
      expect(play(dumpA).final.outcome).toBe("defeat");

      // Dump B: Wrong socket — Echo Frame[Rail] on Pulse Core (bounces off ⛨ 7) + Booster → Bend → Clamp on Heavy Core (never scores).
      const dumpB = [Frame(1, 3), Rail(1, 2), Cannon(1, 0), Boost(3, 3), Bend(3, 2, N), Clamp(4, 2, E)];
      expect(dumpB).toHaveLength(ENCORE.playerTrayDefIds.length);
      const rB = play(dumpB);
      expect(rB.final.outcome).not.toBe("victory");
      expect(rB.final.enemy.hp).toBe(ENCORE.enemyMaxHp);

      // Dump C: Bend spent on offense (9-shots) leaving Heavy → Rail → Clamp off-beat.
      const dumpC = [Frame(1, 3), Boost(1, 2), Bend(1, 0, N), Cannon(2, 0, E), Rail(3, 3), Clamp(3, 2)];
      expect(dumpC).toHaveLength(ENCORE.playerTrayDefIds.length);
      expect(play(dumpC).final.outcome).toBe("defeat");
    });

    it("the right shield with a frameless attack: Heavy → Rail → Bend → Clamp + Pulse → Booster (4) survives, never scratches ⛨ 7", () => {
      // The shield holds every slam from tick 6, but without the frame the Booster rides only once.
      const r = play([...SHIELD_EAST, Boost(1, 3), Cannon(1, 2)]);
      expect(r.rivalHits.filter((h) => h.tick > 3).every((h) => h.hpLoss === 0)).toBe(true);
      expect(r.playerHits.every((h) => h.hpLoss === 0)).toBe(true);
      // A dead heat: nobody scores after the tick-3 slam, so it never ends.
      expect([r.final.outcome, r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual(["ongoing", HORIZON, 8, 4]);
    });

    /**
     * BOOSTER REPLAY micro (frameless): Pulse → Booster (1,3) → Rail → Bend East → [Booster again] → Cannon.
     * Both Momentum tiles are spent on the attack, so no Clamp can catch the slams: lands one 9 on tick 7,
     * then dies on tick 9 with Call & Response still at 2 HP.
     */
    it("BOOSTER REPLAY micro (B R M B: 2 → 4 → 5 → 7 → 9) dies on tick 9 after chipping only 2 HP", () => {
      const acts: Record<number, (s: CombatState) => CombatState> = {};
      for (let k = 0; k < 24; k += 6) {
        acts[5 + k] = (s) => moveTo(s, [1, 3], [2, 1], E);
        acts[8 + k] = (s) => moveTo(s, [2, 1], [1, 3], N);
      }
      const r = play([Boost(1, 3), Rail(1, 2), Bend(1, 1, N), Cannon(3, 1, E)], acts);
      expect(r.playerHits).toEqual([{ tick: 7, raw: 9, blocked: 7, hpLoss: 2 }]);
      expectDefeat(r, 9, 2);
    });

    /**
     * BOOSTER REPLAY micro (framed): Pulse → Echo[Booster] → Bend East → [Booster moved out of the
     * socket] → Cannon: 8 → 9 → 11. Unshielded, dies on tick 9 before the 11 can land.
     */
    it("BOOSTER REPLAY micro (Echo[B] → Bend → B: 8 → 9 → 11) dies on tick 9", () => {
      const r = play([Frame(1, 3), Boost(1, 2), Bend(1, 0, N), Cannon(3, 0, E)], {
        8: (s) => moveTo(s, [1, 2], [2, 0], E),
      });
      expect(r.playerHits).toEqual([]);
      expectDefeat(r, 9, 4);
    });

    /*
     * Lane 2 anti-cheese note (documented, intentionally NOT enforced with an 8 HP cliff):
     *   Previously, `playerMaxHp` was pushed down from 14 → 8 solely to block 5 tedious per-turn
     *   micro traces discovered by Astra:
     *     1. Frameless Booster/Rail 180°-shuttle on Heavy (tick-11 line, rotating Booster+Rail 180°
     *        every turn for 4+ turns).
     *     2. Frameless Booster/Rail 180°-shuttle on Heavy (tick-12 no-Bend line, 6 turns of 180° flips).
     *     3. Frameless Booster/Rail 180°-shuttle + Pulse Bend-juggle (tick-15 line, 10 turns of flips
     *        plus mid-fight Clamp/Bend shuffling).
     *     4. Heavy-Echo + Pulse Clamp/Rail juggle (tick-14 no-merge line, shuffling Rail between Pulse
     *        shielding and the Heavy Echo tail).
     *     5. Maximum Pulse-only shield juggling (Clamp → Rail+Clamp → Rail+Bend+Clamp: ⛨ 2 on tick 3,
     *        ⛨ 3 on tick 6, ⛨ 5 on tick 9 = 8 dmg by tick 9, 14 dmg by tick 12).
     *   Forcing 8 HP to eliminate 10-turn per-turn micro left canonical play at 2/8 HP for 17 ticks
     *   and killed learners on tick 6 before they could watch the Heavy-Echo teaching trap fail to
     *   merge and bounce off ⛨ 7. Under our Lane 2 standard, we keep `playerMaxHp: 14` (canonical wins
     *   at 8/14 HP = 57%, every static alternative still loses in the exhaustive search, and learners
     *   can test Heavy-Echo and recover mid-fight).
     */
  });

  describe("winning lines", () => {
    it("THE DISCOVERY: Pulse → Echo[Booster] → Cannon + Heavy → Rail → Bend → Clamp — 8s through ⛨ 7, ⛨ 6 on every slam: tick 20 at 8/14 HP", () => {
      const r = play(INTENDED);
      // The returning 4 meets a fresh 2 at +IN (1,3) every lap: they merge into 6.
      expect(r.playerMerges).toEqual([5, 9, 13, 17].map((tick) => ({ tick, inputValues: [2, 4], outputValue: 6, x: 1, y: 3 })));
      expect(r.playerHits).toEqual([8, 12, 16, 20].map((tick) => ({ tick, raw: 8, blocked: 7, hpLoss: 1 })));
      // Heavy 3 → Rail 4 → Bend 6 → Clamp, exactly 3 tiles out: on the Heavy beat, every slam from tick 6.
      expect(r.playerShields).toEqual([6, 9, 12, 15, 18].map((tick) => ({ tick, value: 6 })));
      expect(r.rivalHits).toEqual(
        [3, 6, 9, 12, 15, 18].map((tick) => ({ tick, raw: 6, blocked: tick === 3 ? 0 : 6, hpLoss: tick === 3 ? 6 : 0 })),
      );
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([20, 8, 0]);
    });

    it.each([
      ["frame first, shield last", [[Frame(1, 3), Rail(3, 3)], [Boost(1, 2), Cannon(1, 0)], [Bend(3, 2, N), Clamp(4, 2, E)]]],
      ["shield first", [[Rail(3, 3), Bend(3, 2, N), Clamp(4, 2, E)], [Frame(1, 3)], [Boost(1, 2), Cannon(1, 0)]]],
      ["shield split, attack on turns 2–3", [[Frame(1, 3), Rail(3, 3)], [Bend(3, 2, N), Clamp(4, 2, E)], [Boost(1, 2), Cannon(1, 0)]]],
      ["mirrored: Bend turning West", [[Frame(1, 3), Rail(3, 3)], [Boost(1, 2), Cannon(1, 0)], SHIELD_WEST.slice(1)]],
      ["mirrored, shield first", [SHIELD_WEST, [Frame(1, 3)], [Boost(1, 2), Cannon(1, 0)]]],
    ] as const)("the discovery wins in any natural turn-1–3 build (%s): tick 20 at 8/14 HP", (_label, turns) => {
      const r = play(turns.map((t) => [...t]));
      expect(r.builtOnTurn).toBe(3);
      expect(r.playerHits.map((h) => [h.tick, h.raw, h.hpLoss])).toEqual([8, 12, 16, 20].map((t) => [t, 8, 1]));
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([20, 8, 0]);
    });

    it("hint 3, played literally (T1 frame + Rail, T2 Booster + Cannon, T3 Bend + Clamp), wins on tick 20 at 8/14 HP", () => {
      let s = freshState();
      s = place(s, Frame(1, 3));
      s = place(s, Rail(3, 3));
      expect(s.player.mana).toBe(0);
      s = stepTick(s, PIECE_DEFS, ENCORE).nextState;
      s = place(s, Boost(1, 2));
      s = place(s, Cannon(1, 0));
      expect(s.player.mana).toBe(0);
      s = stepTick(s, PIECE_DEFS, ENCORE).nextState;
      s = place(s, Bend(3, 2, N));
      s = place(s, Clamp(4, 2, E));
      expect(s.player.mana).toBe(1);
      let ticks = 2;
      while (s.outcome === "ongoing" && ticks < HORIZON) {
        s = stepTick(s, PIECE_DEFS, ENCORE).nextState;
        ticks++;
      }
      expect(s.outcome).toBe("victory");
      expect(ticks).toBe(20);
      expect([s.player.hp, s.enemy.hp]).toEqual([8, 0]);
    });

    it("TEACHING RECOVERY — tries Heavy-Echo trap first, survives tick 6 at 2/14 HP after watching the echo fail to merge, pivots onto Pulse and wins", () => {
      // Turns 1–2: intuitive trap — Echo Frame [Booster] → Cannon on Heavy (leaving the shield kit in the Bin).
      // Tick 3 slam: 14 → 8 HP. Tick 6: Heavy's echoed 5 hops back to +IN ALONE (no merge) & slam hits 8 → 2 HP.
      // (At the old 8 HP cliff, the player died right here on tick 6 before they could pivot.)
      // Turn 7 (4 mana): strip Heavy's Frame+Booster and place Heavy's Rail → Bend → Clamp shield;
      // Turns 8–9: move Cannon to Pulse and rebuild Echo Frame [Booster] on Pulse.
      const trapTurns: Placement[][] = [
        [Frame(3, 3)],
        [Boost(3, 2), Cannon(3, 0)],
      ];
      let hpAtTick6 = -1;
      const r = play(trapTurns, {
        7: (s) => {
          hpAtTick6 = s.player.hp;
          let next = removeAt(s, [3, 2]); // Booster → Bin (0 mana)
          next = removeAt(next, [3, 3]); // Echo Frame → Bin (0 mana)
          next = place(next, Rail(3, 3)); // 1 mana
          next = place(next, Bend(3, 2, N)); // 1 mana
          next = place(next, Clamp(4, 2, E)); // 2 mana
          return next;
        },
        8: (s) => place(moveTo(s, [3, 0], [1, 0]), Frame(1, 3)),
        9: (s) => place(s, Boost(1, 2)),
      });
      expect(hpAtTick6).toBe(2);
      // No merges happened on Heavy; every merge happens on Pulse after the pivot.
      expect(r.playerMerges.every((m) => m.x === 1 && m.y === 3)).toBe(true);
      expect(r.playerMerges).toHaveLength(4);
      // Heavy's beat shield catches every slam from tick 9 onward, holding at 2/14 HP.
      expect(r.rivalHits.filter((h) => h.tick >= 9).every((h) => h.blocked === 6 && h.hpLoss === 0)).toBe(true);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([26, 2, 0]);
    });

    it("TEACHING RECOVERY (with Pulse Clamp) — watches Heavy's unmerged 7 bounce off ⛨ 7 on tick 9 (6/14 HP), then moves Echo Frame onto Pulse mid-fight and wins", () => {
      // Turns 1–3: Heavy-Echo trap + Clamp on Pulse (blocks 2 on tick 3 → 10 HP), then adds Rail & Bend
      // on Pulse so the player survives to watch Heavy's unmerged 7 bounce off ⛨ 7 on tick 9 (6/14 HP).
      // Turn 10–12: swaps Echo Frame onto Pulse and Heavy's shield line onto Heavy — recovers and wins!
      const trapTurns: Placement[][] = [
        [Frame(3, 3)],
        [Boost(3, 2), Clamp(1, 3)],
        [Cannon(3, 0)],
      ];
      let hpAtTick9 = -1;
      const r = play(trapTurns, {
        4: (s) => place(moveTo(s, [1, 3], [1, 2], N), Rail(1, 3)),
        7: (s) => place(moveTo(s, [1, 2], [2, 2], E), Bend(1, 2, N)),
        10: (s) => {
          hpAtTick9 = s.player.hp;
          let next = removeAt(s, [3, 2]);
          next = removeAt(next, [3, 3]);
          next = moveTo(next, [1, 3], [3, 3]);
          next = moveTo(next, [1, 2], [3, 2]);
          next = moveTo(next, [2, 2], [4, 2], E);
          next = moveTo(next, [3, 0], [1, 0]);
          return next;
        },
        11: (s) => place(s, Frame(1, 3)),
        12: (s) => place(s, Boost(1, 2)),
      });
      expect(hpAtTick9).toBe(6);
      // Confirmed: player literally watched Heavy's unmerged 7 bounce off ⛨ 7 on tick 9 before pivoting!
      expect(r.playerHits[0]).toEqual({ tick: 9, raw: 7, blocked: 7, hpLoss: 0 });
      expect(r.playerMerges.every((m) => m.x === 1 && m.y === 3)).toBe(true);
      expect(r.playerMerges).toHaveLength(4);
      // Moved Rail is unsettled on tick 10 (⛨ 4 on tick 12 → 4 HP), then ⛨ 6 holds every slam from tick 15.
      expect(r.rivalHits.filter((h) => h.tick >= 15).every((h) => h.blocked === 6 && h.hpLoss === 0)).toBe(true);
      expect(r.final.outcome).toBe("victory");
      expect([r.ticks, r.final.player.hp, r.final.enemy.hp]).toEqual([28, 4, 0]);
    });

    it("of EVERY static two-core machine the Bin can lay, the discovery is the ONLY winner", () => {
      const pulse = enumerateLines(PULSE, "Pls");
      const heavy = enumerateLines(HEAVY, "Hvy");
      const count: Record<string, number> = {};
      for (const d of ENCORE.playerTrayDefIds) count[d] = (count[d] ?? 0) + 1;
      const fits = (a: Line, b: Line) => {
        if (a.sink === b.sink || a.cells.some((c) => b.cells.includes(c))) return false;
        const left = { ...count };
        return [...a.pieces, ...b.pieces].every((p) => left[p.defId]-- > 0);
      };
      // One representative layout per pair of line signatures (geometry never changes the numbers).
      const pairs = new Map<string, Placement[][]>();
      for (const a of [null, ...pulse]) {
        for (const b of [null, ...heavy]) {
          if ((!a && !b) || (a && b && !fits(a, b))) continue;
          const key = `${a?.sig ?? "—"} + ${b?.sig ?? "—"}`;
          if (!pairs.has(key)) pairs.set(key, [a?.pieces ?? [], b?.pieces ?? []]);
        }
      }
      expect(pairs.size).toBeGreaterThan(250);
      const winners: string[] = [];
      for (const [key, [a, b]] of pairs) {
        // Either build order (Pulse line first, or Heavy line first).
        for (const r of [play([...a, ...b]), play([...b, ...a])]) {
          if (r.final.outcome !== "victory") continue;
          winners.push(key);
          expect([r.ticks, r.final.player.hp], key).toEqual([20, 8]);
          break;
        }
      }
      expect(winners).toEqual(["Pls>E[B]C + Hvy>RMS"]);
    });
  });
});
