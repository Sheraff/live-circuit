import { describe, expect, it } from "vitest";
import { placePiece } from "../../../engine/actions";
import { getFootprint } from "../../../engine/geometry";
import { PLAYER_TO_ENEMY_TWIN } from "../../../engine/mirror";
import { createCombatState, stepTick } from "../../../engine/simulation";
import type { CombatState, EncounterDefinition, Rotation, TickEvent } from "../../../engine/types";
import { PIECE_DEFS } from "../../pieces";
import { ARC4_L04_LOOKING_GLASS } from "./l04_looking_glass";

const HORIZON = 36;

type BeamReflectEvent = Extract<TickEvent, { type: "beam_reflect" }>;
type SiphonTapEvent = Extract<TickEvent, { type: "siphon_tap" }>;
type SlowHitEvent = Extract<TickEvent, { type: "slow_hit" }>;
type DamageEvent = Extract<TickEvent, { type: "damage" }>;
type ShieldEvent = Extract<TickEvent, { type: "shield" }>;

interface Placement {
  defId: string;
  x: number;
  y: number;
  rot: Rotation;
  flip?: boolean;
}

const at = (defId: string, x: number, y: number, rot: Rotation = 0, flip = false): Placement => ({
  defId,
  x,
  y,
  rot,
  ...(flip ? { flip } : {}),
});

interface RunLog {
  final: CombatState;
  ticks: number;
  events: Array<{ tick: number; event: TickEvent }>;
  playerClashes: number;
  rivalClashes: number;
  rivalSpills: number;
  reflections: Array<{ tick: number; event: BeamReflectEvent }>;
  reflectedTaps: Array<{ tick: number; event: SiphonTapEvent }>;
  slowHits: Array<{ tick: number; event: SlowHitEvent }>;
  playerHits: Array<{ tick: number; event: DamageEvent }>;
  rivalHits: Array<{ tick: number; event: DamageEvent }>;
  rivalShieldsByTick: Map<number, number>;
  playerShieldsByTick: Map<number, number>;
}

function dropFromTray(state: CombatState, p: Placement): CombatState {
  const item = state.tray.find((t) => t.defId === p.defId);
  if (!item) throw new Error(`No "${p.defId}" left in Bin on turn ${state.turn}`);
  const res = placePiece(state, PIECE_DEFS, item.trayId, p.x, p.y, p.rot, Boolean(p.flip));
  if (!res.ok) throw new Error(`Illegal placement ${p.defId} at (${p.x},${p.y}) on turn ${state.turn}: ${res.reason}`);
  return res.state;
}

function runEncounter(
  enc: EncounterDefinition = ARC4_L04_LOOKING_GLASS,
  onTurn?: (state: CombatState) => CombatState,
): RunLog {
  let state = createCombatState(enc, PIECE_DEFS);
  const log: RunLog = {
    final: state,
    ticks: 0,
    events: [],
    playerClashes: 0,
    rivalClashes: 0,
    rivalSpills: 0,
    reflections: [],
    reflectedTaps: [],
    slowHits: [],
    playerHits: [],
    rivalHits: [],
    rivalShieldsByTick: new Map(),
    playerShieldsByTick: new Map(),
  };

  while (state.outcome === "ongoing" && log.ticks < HORIZON) {
    if (onTurn) state = onTurn(state);
    const tick = state.turn;
    const res = stepTick(state, PIECE_DEFS, enc);
    log.ticks = tick;
    for (const event of res.events) {
      log.events.push({ tick, event });
      if (event.type === "orb_clash") {
        if (event.side === "player") log.playerClashes++;
        else log.rivalClashes++;
      } else if (event.type === "orb_spill" && event.side === "enemy") {
        log.rivalSpills++;
      } else if (event.type === "beam_reflect") {
        log.reflections.push({ tick, event });
      } else if (event.type === "siphon_tap" && event.reflected) {
        log.reflectedTaps.push({ tick, event });
      } else if (event.type === "slow_hit") {
        log.slowHits.push({ tick, event });
      } else if (event.type === "damage") {
        if (event.sourceSide === "player") log.playerHits.push({ tick, event });
        else log.rivalHits.push({ tick, event });
      } else if (event.type === "shield") {
        const shd = event as ShieldEvent;
        const map = shd.side === "enemy" ? log.rivalShieldsByTick : log.playerShieldsByTick;
        map.set(tick, (map.get(tick) ?? 0) + shd.value);
      }
    }
    state = res.nextState;
  }

  log.final = state;
  return log;
}

/**
 * Literal Hint-3 Center-Spine Machine (follows written turn order T1–T4 verbatim):
 *   T1 (6M): Center Reflector (2,0) + Left Reflector (1,1, out E)
 *   T2 (6M): Right Reflector (3,1, out S) + Elbow Pipe (2,1, W ↔ S) + Combiner (2,2, N & E → S)
 *   T3 (6M): Elbow Pipe (3,2, N ↔ W) + Alternator (2,3, in N → 1st S, 2nd W) + Aegis Clamp (1,3, in E) + Elbow Pipe (2,4, N ↔ E)
 *   T4 (4M): Booster Coil (3,4, W ↔ E) + Rail Cannon (4,4, in W)
 */
function playIntendedCenterSpine(state: CombatState): CombatState {
  if (state.turn === 1) {
    let s = dropFromTray(state, at("reflector", 2, 0, 0));
    s = dropFromTray(s, at("reflector", 1, 1, 0)); // out E
    return s;
  }
  if (state.turn === 2) {
    let s = dropFromTray(state, at("reflector", 3, 1, 1)); // out S
    s = dropFromTray(s, at("elbow_pipe", 2, 1, 1)); // W ↔ S
    s = dropFromTray(s, at("combiner", 2, 2, 2, true)); // N & E → S
    return s;
  }
  if (state.turn === 3) {
    let s = dropFromTray(state, at("elbow_pipe", 3, 2, 2)); // N ↔ W
    s = dropFromTray(s, at("alternator_gate", 2, 3, 2)); // in N → 1st S, 2nd W
    s = dropFromTray(s, at("aegis_clamp", 1, 3, 3)); // in E
    s = dropFromTray(s, at("elbow_pipe", 2, 4, 3)); // N ↔ E
    return s;
  }
  if (state.turn === 4) {
    let s = dropFromTray(state, at("booster_coil", 3, 4, 1)); // W ↔ E
    s = dropFromTray(s, at("rail_cannon", 4, 4, 1)); // in W
    return s;
  }
  return state;
}

describe("Arc 4 · Level 4 — Looking Glass (Rev. 4 Three-Mirror Upgrade)", () => {
  describe("1. Structural integrity, honest rivalTwin hardware, continuous ⛨ 5 Wall & landmark hints", () => {
    it("exports required campaign metadata, M 5×5 open board, zero player Cores, and 11-card Bin", () => {
      expect(ARC4_L04_LOOKING_GLASS.id).toBe("arc4-04-looking-glass");
      expect(ARC4_L04_LOOKING_GLASS.name).toBe("Looking Glass");
      expect(ARC4_L04_LOOKING_GLASS.subtitle).toBe("Aim their own beams");
      expect(ARC4_L04_LOOKING_GLASS.difficulty).toBe(2);
      expect(ARC4_L04_LOOKING_GLASS.arcId).toBe("arc-4");
      expect(ARC4_L04_LOOKING_GLASS.levelIndex).toBe(4);
      expect(ARC4_L04_LOOKING_GLASS.levelKind).toBe("intro");
      expect(ARC4_L04_LOOKING_GLASS.boardWidth).toBe(5);
      expect(ARC4_L04_LOOKING_GLASS.boardHeight).toBe(5);
      expect(ARC4_L04_LOOKING_GLASS.playerStarterPieces).toHaveLength(0);
      expect(ARC4_L04_LOOKING_GLASS.playerTrayDefIds).toHaveLength(11);
      // Zero player Cores anywhere in the Bin!
      for (const id of ARC4_L04_LOOKING_GLASS.playerTrayDefIds) {
        expect(PIECE_DEFS[id].cells.some((c) => c.kind === "producer" || c.kind === "rotary_producer")).toBe(false);
      }
    });

    it("uses 100% honest rivalTwin hardware only and features 2×1 horizontal enemy_hijack_cannon", () => {
      const honestTwins = new Set(Object.values(PLAYER_TO_ENEMY_TWIN));
      const forbiddenLegacy = new Set(["enemy_core_doubler", "enemy_boost_cryo", "enemy_slow_emitter", "enemy_accumulator"]);

      const initialDefIds = ARC4_L04_LOOKING_GLASS.enemyInitialPieces.map((p) => p.defId);
      expect(initialDefIds.length).toBeGreaterThan(0);

      for (const defId of initialDefIds) {
        expect(PIECE_DEFS[defId], `Unknown enemy defId "${defId}"`).toBeDefined();
        expect(honestTwins.has(defId), `Enemy piece "${defId}" is not in PLAYER_TO_ENEMY_TWIN`).toBe(true);
        expect(forbiddenLegacy.has(defId), `Forbidden legacy enemy piece "${defId}"`).toBe(false);
      }

      // Weld tease +2 for L06 ★: pure-primitive 2×1 horizontal enemy_hijack_cannon at (1,0)+(0,0).
      expect(initialDefIds).toContain("enemy_hijack_cannon");
      const initHijack = ARC4_L04_LOOKING_GLASS.enemyInitialPieces.find((p) => p.defId === "enemy_hijack_cannon")!;
      const initCells = getFootprint(
        PIECE_DEFS[initHijack.defId],
        initHijack.x,
        initHijack.y,
        initHijack.rotation,
        Boolean(initHijack.flipped),
      );
      expect(initCells.map((c) => `${c.x},${c.y}`).sort()).toEqual(["0,0", "1,0"]);
      expect(initCells[0].cellDef.kind).toBe("siphon_sink");
      expect(initCells[0].ports).toEqual({ N: "closed", E: "closed", S: "input", W: "output" });
      expect(initCells[1].cellDef.kind).toBe("damage_sink");
      expect(initCells[1].ports).toEqual({ N: "closed", E: "input", S: "closed", W: "closed" });
    });

    it("has valid non-overlapping enemy footprints and maintains a continuous ⛨ 5 Shield Wall on EVERY tick from T3 onward", () => {
      const state0 = createCombatState(ARC4_L04_LOOKING_GLASS, PIECE_DEFS);
      expect(state0.enemy.board.pieces.length).toBe(ARC4_L04_LOOKING_GLASS.enemyInitialPieces.length);

      const seen = new Set<string>();
      for (const piece of state0.enemy.board.pieces) {
        const def = PIECE_DEFS[piece.defId];
        for (const c of getFootprint(def, piece.x, piece.y, piece.rotation, Boolean(piece.flipped))) {
          expect(c.x).toBeGreaterThanOrEqual(0);
          expect(c.x).toBeLessThan(ARC4_L04_LOOKING_GLASS.boardWidth);
          expect(c.y).toBeGreaterThanOrEqual(0);
          expect(c.y).toBeLessThan(ARC4_L04_LOOKING_GLASS.boardHeight);
          const key = `${c.x},${c.y}`;
          expect(seen.has(key), `Duplicate enemy cell at ${key}`).toBe(false);
          seen.add(key);
        }
      }

      // Immortal passive probe: rival maintains ⛨ 5 on EVERY tick from T3 through T24 with 0 clashes/spills!
      const immortal: EncounterDefinition = { ...ARC4_L04_LOOKING_GLASS, playerMaxHp: 999, enemyMaxHp: 999 };
      const probe = runEncounter(immortal);
      expect(probe.rivalClashes).toBe(0);
      expect(probe.rivalSpills).toBe(0);
      for (let t = 3; t <= 24; t++) {
        expect(probe.rivalShieldsByTick.get(t), `Expected rival ⛨ 5 on tick ${t}`).toBe(5);
      }
    });

    it("proves enemy_hijack_cannon steals and fires back when a player orb sits unguarded in its column", () => {
      const probe = runEncounter({
        ...ARC4_L04_LOOKING_GLASS,
        playerStarterPieces: [
          {
            instanceId: "probe-p2",
            defId: "straight_pipe",
            x: 1,
            y: 2,
            rotation: 0,
            initialOrbs: [{ cellIndex: 0, value: 4 }],
          },
          { instanceId: "probe-p1", defId: "straight_pipe", x: 1, y: 1, rotation: 0 },
          { instanceId: "probe-p0", defId: "straight_pipe", x: 1, y: 0, rotation: 0 },
        ],
      });
      const hijackSteal = probe.events.find(
        ({ event }) =>
          event.type === "siphon_tap" &&
          event.sourceSide === "enemy" &&
          event.targetSide === "player" &&
          !event.reflected &&
          event.fromX === 1 &&
          event.fromY === 0 &&
          event.value === 4,
      );
      expect(hijackSteal).toBeDefined();
      expect(hijackSteal!.tick).toBe(2);

      const hijackShot = probe.rivalHits.find(({ event }) => event.x === 0 && event.y === 0);
      expect(hijackShot).toBeDefined();
      expect(hijackShot!.tick).toBe(3);
      expect(hijackShot!.event.raw).toBe(4);
    });

    it("provides 3 plain landmark-based hints and description with zero coordinates, compass words, or Time Spine references", () => {
      const hints = ARC4_L04_LOOKING_GLASS.hints;
      expect(hints).toHaveLength(3);
      const texts = [...hints!, ARC4_L04_LOOKING_GLASS.description];
      for (const h of texts) {
        expect(h).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)/);
        expect(h).not.toMatch(/\b[xy]\s*=/i);
        expect(h).not.toMatch(/\bC[1-5]\b/);
        expect(h).not.toMatch(/\b(north|south|east|west|northward|southward|eastward|westward)\b/i);
        expect(h).not.toMatch(/\b(time\s*spine|spine\s*forecast)\b/i);
      }
    });
  });

  describe("2. Hard anti-skip: passive, creator's 5-piece linear stick, wrong columns, pure offense, unequal hops & dumps ALL lose cleanly", () => {
    it("defeats a passive player cleanly with zero rival clashes or spills", () => {
      const log = runEncounter();
      expect(log.final.outcome).toBe("defeat");
      expect(log.ticks).toBeLessThanOrEqual(5);
      expect(log.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);
      expect(log.rivalClashes).toBe(0);
      expect(log.rivalSpills).toBe(0);
    });

    it("completely stonewalls the creator's 5-piece linear stick skip on ANY column (0 damage dealt!)", () => {
      // Variant A: Left wing linear stick (RFL → +2 → DMG: 3+2=5 vs ⛨ 5 = 0 dmg!) + bare Center & Right Reflectors.
      const leftStick = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 1, 0, 1)); // out S
          st = dropFromTray(st, at("reflector", 2, 0, 0));
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 3, 0, 0));
          st = dropFromTray(st, at("booster_coil", 1, 1, 2)); // N ↔ S
          return st;
        }
        if (s.turn === 3) {
          return dropFromTray(s, at("rail_cannon", 1, 2, 2)); // in N
        }
        return s;
      });
      expect(leftStick.final.outcome).toBe("defeat");
      expect(leftStick.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp); // literally 0 damage!

      // Variant B: Left & Right wing 5-piece sticks with hypothetical Straight Pipe (RFL → +2 → PIPE → DMG + bare RFLs)
      // — even granting a Straight Pipe still deals literally 0 damage (5 vs continuous ⛨ 5)!
      const encWithPipe: EncounterDefinition = {
        ...ARC4_L04_LOOKING_GLASS,
        playerTrayDefIds: [...ARC4_L04_LOOKING_GLASS.playerTrayDefIds, "straight_pipe"],
      };
      for (const col of [1, 3] as const) {
        const otherCol = col === 1 ? 3 : 1;
        const stickWithPipe = runEncounter(encWithPipe, (s) => {
          if (s.turn === 1) {
            let st = dropFromTray(s, at("reflector", col, 0, 1)); // out S
            st = dropFromTray(st, at("reflector", 2, 0, 0));
            return st;
          }
          if (s.turn === 2) {
            let st = dropFromTray(s, at("reflector", otherCol, 0, 0));
            st = dropFromTray(st, at("booster_coil", col, 1, 2)); // N ↔ S
            st = dropFromTray(st, at("straight_pipe", col, 2, 2)); // N ↔ S
            return st;
          }
          if (s.turn === 3) {
            return dropFromTray(s, at("rail_cannon", col, 3, 2)); // in N
          }
          return s;
        });
        expect(stickWithPipe.final.outcome).toBe("defeat");
        expect(stickWithPipe.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp); // literally 0 damage!
      }

      // Variant C: Left wing stick with Elbow turn (RFL → +2 → ELB → DMG + bare RFLs).
      const leftElbowStick = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 1, 0, 1));
          st = dropFromTray(st, at("reflector", 2, 0, 0));
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 3, 0, 0));
          st = dropFromTray(st, at("booster_coil", 1, 1, 2));
          st = dropFromTray(st, at("elbow_pipe", 1, 2, 2)); // N ↔ W
          return st;
        }
        if (s.turn === 3) {
          return dropFromTray(s, at("rail_cannon", 0, 2, 3)); // in E
        }
        return s;
      });
      expect(leftElbowStick.final.outcome).toBe("defeat");
      expect(leftElbowStick.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);
    });

    it("loses cleanly when missing the center Cryo counter or placing Reflectors in the wrong columns", () => {
      // Missing center Reflector (only wing mirrors): Cryo freezes col 2 bridge AND Sniper fires every 3 ticks (T3, T6).
      const noCenterMirror = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 1, 1, 0));
          st = dropFromTray(st, at("reflector", 3, 1, 1));
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("elbow_pipe", 2, 1, 1));
          st = dropFromTray(st, at("combiner", 2, 2, 2, true));
          st = dropFromTray(st, at("elbow_pipe", 3, 2, 2));
          st = dropFromTray(st, at("alternator_gate", 2, 3, 2));
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("aegis_clamp", 1, 3, 3));
          st = dropFromTray(st, at("elbow_pipe", 2, 4, 3));
          st = dropFromTray(st, at("booster_coil", 3, 4, 1));
          return st;
        }
        return s;
      });
      expect(noCenterMirror.final.outcome).toBe("defeat");
      // Center Cryo actually froze player tiles in column 2!
      expect(noCenterMirror.slowHits.some((h) => h.event.targetSide === "player" && h.event.targetX === 2)).toBe(true);

      // Wrong-column Reflectors (shifted to outer walls cols 0, 2, 4): 0 Siphon steals, 0 damage.
      const wrongCols = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 0, 0, 0));
          st = dropFromTray(st, at("reflector", 2, 0, 0));
          return st;
        }
        if (s.turn === 2) {
          return dropFromTray(s, at("reflector", 4, 0, 2));
        }
        return s;
      });
      expect(wrongCols.final.outcome).toBe("defeat");
      expect(wrongCols.reflectedTaps).toHaveLength(0);
      expect(wrongCols.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);
    });

    it("loses cleanly with pure offense (Combiner → Booster → Cannon ignoring Aegis Clamp / defense)", () => {
      // Pure offense down the center spine (skips Alternator & Aegis Clamp).
      const pureOffCenter = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 2, 0, 0));
          st = dropFromTray(st, at("reflector", 1, 1, 0));
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 3, 1, 1));
          st = dropFromTray(st, at("elbow_pipe", 2, 1, 1));
          st = dropFromTray(st, at("combiner", 2, 2, 2, true));
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("elbow_pipe", 3, 2, 2));
          st = dropFromTray(st, at("booster_coil", 2, 3, 2));
          st = dropFromTray(st, at("rail_cannon", 2, 4, 2));
          return st;
        }
        return s;
      });
      expect(pureOffCenter.final.outcome).toBe("defeat");
      expect(pureOffCenter.ticks).toBe(8);
      expect(pureOffCenter.final.enemy.hp).toBeGreaterThan(0);

      // Even the fastest theoretically possible 3-hop pure-offense build (granting a hypothetical Straight Pipe
      // so Booster sits upstream of Combiner and Cannon fires on T5 & T7) STILL dies cleanly on T8!
      const encWithPipe: EncounterDefinition = {
        ...ARC4_L04_LOOKING_GLASS,
        playerTrayDefIds: [...ARC4_L04_LOOKING_GLASS.playerTrayDefIds, "straight_pipe"],
      };
      const fastestPureOff = runEncounter(encWithPipe, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 2, 0, 0));
          st = dropFromTray(st, at("reflector", 1, 0, 1)); // out S
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 3, 2, 2)); // out W
          st = dropFromTray(st, at("booster_coil", 1, 1, 2)); // N ↔ S
          st = dropFromTray(st, at("straight_pipe", 2, 2, 1)); // E ↔ W
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("combiner", 1, 2, 2, true)); // N & E → S
          st = dropFromTray(st, at("rail_cannon", 1, 3, 2)); // in N
          return st;
        }
        return s;
      });
      expect(fastestPureOff.final.outcome).toBe("defeat");
      expect(fastestPureOff.ticks).toBe(8);
      expect(fastestPureOff.final.enemy.hp).toBe(4);
    });

    it("loses cleanly with unequal-hop un-synced Combiner (0 damage dealt) and wrong-phase Alternator", () => {
      // Unequal hops: Left Reflector (1,2) feeds Combiner (2,2) in 1 hop while Right Reflector (3,1) → Elbow (2,1) takes 2 hops!
      // Orbs arrive on opposite ticks (3 & 2 never merge!) → max 3+2=5 vs ⛨ 5 = 0 damage!
      const unsyncedCombiner = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 2, 0, 0));
          st = dropFromTray(st, at("reflector", 1, 2, 0)); // out E directly into CMB(2,2) [1 hop!]
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 3, 1, 2)); // out W → ELB(2,1) → CMB(2,2) [2 hops!]
          st = dropFromTray(st, at("elbow_pipe", 2, 1, 0)); // E ↔ S
          st = dropFromTray(st, at("combiner", 2, 2, 2)); // N & W → S
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("alternator_gate", 2, 3, 2));
          st = dropFromTray(st, at("aegis_clamp", 1, 3, 3));
          st = dropFromTray(st, at("elbow_pipe", 2, 4, 3));
          return st;
        }
        if (s.turn === 4) {
          let st = dropFromTray(s, at("booster_coil", 3, 4, 1));
          st = dropFromTray(st, at("rail_cannon", 4, 4, 1));
          return st;
        }
        return s;
      });
      expect(unsyncedCombiner.final.outcome).toBe("defeat");
      expect(unsyncedCombiner.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);

      // Wrong Alternator phase: 1st beat (T6, T10, T14) goes straight South into Aegis Clamp (2,4),
      // while 2nd beat (T8, T12, T16) goes West into Booster → Cannon → misses T8 Sniper completely!
      const wrongAltPhase = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 2, 0, 0));
          st = dropFromTray(st, at("reflector", 1, 1, 0));
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 3, 1, 1));
          st = dropFromTray(st, at("elbow_pipe", 2, 1, 1));
          st = dropFromTray(st, at("combiner", 2, 2, 2, true));
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("elbow_pipe", 3, 2, 2));
          st = dropFromTray(st, at("alternator_gate", 2, 3, 2)); // 1st out S → SHD(2,4), 2nd out W → +2(1,3) → DMG(0,3)
          st = dropFromTray(st, at("aegis_clamp", 2, 4, 2)); // in N
          return st;
        }
        if (s.turn === 4) {
          let st = dropFromTray(s, at("booster_coil", 1, 3, 3)); // E ↔ W
          st = dropFromTray(st, at("rail_cannon", 0, 3, 3)); // in E
          return st;
        }
        return s;
      });
      expect(wrongAltPhase.final.outcome).toBe("defeat");
      expect(wrongAltPhase.ticks).toBe(8);
    });

    it("fails the dump test (carelessly placing every single Bin card loses cleanly)", () => {
      // Dump A: Careless front-to-back row dump of all 11 Bin cards without column/routing discipline.
      const rowDump = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("rail_cannon", 0, 0, 0));
          st = dropFromTray(st, at("aegis_clamp", 1, 0, 0));
          st = dropFromTray(st, at("booster_coil", 2, 0, 0));
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("combiner", 3, 0, 0));
          st = dropFromTray(st, at("alternator_gate", 4, 0, 0));
          st = dropFromTray(st, at("elbow_pipe", 0, 1, 0));
          st = dropFromTray(st, at("elbow_pipe", 1, 1, 0));
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("reflector", 2, 1, 0));
          st = dropFromTray(st, at("reflector", 3, 1, 0));
          return st;
        }
        if (s.turn === 4) {
          let st = dropFromTray(s, at("reflector", 4, 1, 0));
          st = dropFromTray(st, at("elbow_pipe", 0, 2, 0));
          return st;
        }
        return s;
      });
      expect(rowDump.final.outcome).toBe("defeat");

      // Dump B: Plausible-looking 11-card dump using all 3 Reflectors on the right columns, but wrong Alternator
      // phase (1st beat to Clamp, 2nd beat to Booster → Cannon) — places ALL 11 cards (tray empty!) and dies on T8!
      const allCardsWrongPhase = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 2, 0, 0));
          st = dropFromTray(st, at("reflector", 1, 1, 0));
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 3, 1, 1));
          st = dropFromTray(st, at("elbow_pipe", 2, 1, 1));
          st = dropFromTray(st, at("combiner", 2, 2, 2, true));
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("elbow_pipe", 3, 2, 2));
          st = dropFromTray(st, at("alternator_gate", 2, 3, 2));
          st = dropFromTray(st, at("aegis_clamp", 2, 4, 2));
          st = dropFromTray(st, at("elbow_pipe", 4, 0, 0)); // spare elbow parked
          return st;
        }
        if (s.turn === 4) {
          let st = dropFromTray(s, at("booster_coil", 1, 3, 3));
          st = dropFromTray(st, at("rail_cannon", 0, 3, 3));
          return st;
        }
        return s;
      });
      expect(allCardsWrongPhase.final.tray).toHaveLength(0);
      expect(allCardsWrongPhase.final.outcome).toBe("defeat");
      expect(allCardsWrongPhase.ticks).toBe(8);
    });
  });

  describe("3. Literal Hint-3 win proving all three Reflector powers", () => {
    it("wins cleanly on T20 at 1/11 HP with 0 clashes following Hint 3 verbatim", () => {
      const log = runEncounter(ARC4_L04_LOOKING_GLASS, playIntendedCenterSpine);
      expect(log.final.outcome).toBe("victory");
      expect(log.ticks).toBeGreaterThanOrEqual(14);
      expect(log.ticks).toBeLessThanOrEqual(22);
      expect(log.ticks).toBe(20);
      expect(log.final.enemy.hp).toBe(0);
      expect(log.final.player.hp).toBe(1);
      expect(log.playerClashes).toBe(0);
      expect(log.rivalClashes).toBe(0);
      expect(log.rivalSpills).toBe(0);

      // Power 1: Siphon reflection steals 3-orb (col 1) and 2-orb (col 3) AND disarms both wing cannons (0 wing damage!).
      const siphonReflects = log.reflections.filter((r) => r.event.beamKind === "siphon");
      expect(siphonReflects.some((r) => r.event.column === 1)).toBe(true);
      expect(siphonReflects.some((r) => r.event.column === 3)).toBe(true);
      expect(log.reflectedTaps.some((t) => t.event.column === 1 && t.event.value === 3)).toBe(true);
      expect(log.reflectedTaps.some((t) => t.event.column === 3 && t.event.value === 2)).toBe(true);
      expect(log.reflectedTaps.every((t) => t.event.reflected === true && t.event.receiverSide === "player")).toBe(true);
      expect(log.rivalHits.some((h) => h.event.x === 1 || h.event.x === 3)).toBe(false);

      // Power 2: Cryo reflection bounces back up col 2 and freezes The Sniper's Heavy Sniper column!
      const cryoReflects = log.reflections.filter((r) => r.event.beamKind === "cryo");
      expect(cryoReflects.some((r) => r.event.column === 2)).toBe(true);
      expect(
        log.slowHits.some((h) => h.event.reflected === true && h.event.targetSide === "enemy" && h.event.targetX === 2),
      ).toBe(true);
      // Reflected Cryo locks the Sniper onto T4, T8, T12, T16, T20 (Aegis Clamp raises ⛨ 5 on T8, T12, T16, T20!).
      expect(log.rivalHits.map((h) => h.tick)).toEqual([4, 8, 12, 16, 20]);
      for (const t of [8, 12, 16, 20]) {
        expect(log.playerShieldsByTick.get(t)).toBe(5);
      }

      // Power 3: Center Reflector never freezes and shields every player tile tucked behind it (0 player slow_hits!).
      expect(log.slowHits.some((h) => h.event.targetSide === "player")).toBe(false);
    });
  });

  describe("4. Distinct sibling wins & strict single-card deletion for every non-pipe Bin card", () => {
    it("wins cleanly on T20 with 0 clashes using the horizontally mirrored Center-Spine build", () => {
      const log = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 2, 0, 0));
          st = dropFromTray(st, at("reflector", 3, 1, 2)); // out W
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 1, 1, 1)); // out S
          st = dropFromTray(st, at("elbow_pipe", 2, 1, 0)); // E ↔ S
          st = dropFromTray(st, at("combiner", 2, 2, 2)); // N & W → S
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("elbow_pipe", 1, 2, 3)); // N ↔ E
          st = dropFromTray(st, at("alternator_gate", 2, 3, 2, true)); // in N → 1st S, 2nd E
          st = dropFromTray(st, at("aegis_clamp", 3, 3, 1)); // in W
          st = dropFromTray(st, at("elbow_pipe", 2, 4, 2)); // N ↔ W
          return st;
        }
        if (s.turn === 4) {
          let st = dropFromTray(s, at("booster_coil", 1, 4, 3)); // E ↔ W
          st = dropFromTray(st, at("rail_cannon", 0, 4, 3)); // in E
          return st;
        }
        return s;
      });
      expect(log.final.outcome).toBe("victory");
      expect(log.ticks).toBe(20);
      expect(log.final.player.hp).toBe(1);
      expect(log.playerClashes).toBe(0);
      expect(log.rivalClashes).toBe(0);
      expect(log.rivalSpills).toBe(0);
    });

    it("wins cleanly on T20 with 0 clashes using the Left-Flank Wrapping sibling (Alternator tucked behind Left Reflector)", () => {
      const log = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 2, 0, 0));
          st = dropFromTray(st, at("reflector", 1, 1, 0)); // out E (also shields (1,2) & (1,3) behind it from Siphon!)
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 3, 1, 1)); // out S
          st = dropFromTray(st, at("elbow_pipe", 2, 1, 1)); // W ↔ S
          st = dropFromTray(st, at("combiner", 2, 2, 3)); // N & E → W
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("elbow_pipe", 3, 2, 2)); // N ↔ W
          st = dropFromTray(st, at("alternator_gate", 1, 2, 3, true)); // in E → 1st W, 2nd S
          st = dropFromTray(st, at("aegis_clamp", 1, 3, 2)); // in N
          st = dropFromTray(st, at("elbow_pipe", 0, 2, 0)); // E ↔ S
          return st;
        }
        if (s.turn === 4) {
          let st = dropFromTray(s, at("booster_coil", 0, 3, 2)); // N ↔ S
          st = dropFromTray(st, at("rail_cannon", 0, 4, 2)); // in N
          return st;
        }
        return s;
      });
      expect(log.final.outcome).toBe("victory");
      expect(log.ticks).toBe(20);
      expect(log.final.player.hp).toBe(1);
      expect(log.playerClashes).toBe(0);
      expect(log.rivalClashes).toBe(0);
      expect(log.rivalSpills).toBe(0);
    });

    it("wins cleanly on T20 with 0 clashes using the Right-Flank Wrapping sibling (Alternator tucked behind Right Reflector)", () => {
      const log = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) {
          let st = dropFromTray(s, at("reflector", 2, 0, 0));
          st = dropFromTray(st, at("reflector", 3, 1, 2)); // out W (also shields (3,2) & (3,3) behind it from Siphon!)
          return st;
        }
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 1, 1, 1)); // out S
          st = dropFromTray(st, at("elbow_pipe", 2, 1, 0)); // E ↔ S
          st = dropFromTray(st, at("combiner", 2, 2, 1, true)); // N & W → E
          return st;
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("elbow_pipe", 1, 2, 3)); // N ↔ E
          st = dropFromTray(st, at("alternator_gate", 3, 2, 1)); // in W → 1st E, 2nd S
          st = dropFromTray(st, at("aegis_clamp", 3, 3, 2)); // in N
          st = dropFromTray(st, at("elbow_pipe", 4, 2, 1)); // W ↔ S
          return st;
        }
        if (s.turn === 4) {
          let st = dropFromTray(s, at("booster_coil", 4, 3, 2)); // N ↔ S
          st = dropFromTray(st, at("rail_cannon", 4, 4, 2)); // in N
          return st;
        }
        return s;
      });
      expect(log.final.outcome).toBe("victory");
      expect(log.ticks).toBe(20);
      expect(log.final.player.hp).toBe(1);
      expect(log.playerClashes).toBe(0);
      expect(log.rivalClashes).toBe(0);
      expect(log.rivalSpills).toBe(0);
    });

    it("proves EVERY non-pipe Bin card earns its slot via strict single-card deletion (Victory → literal Defeat)", () => {
      const nonPipeDefIds = ARC4_L04_LOOKING_GLASS.playerTrayDefIds.filter(
        (id) => id !== "straight_pipe" && id !== "elbow_pipe",
      );
      expect(nonPipeDefIds.sort()).toEqual([
        "aegis_clamp",
        "alternator_gate",
        "booster_coil",
        "combiner",
        "rail_cannon",
        "reflector",
        "reflector",
        "reflector",
      ]);

      // 1. Delete Center Reflector (reflector #1) → Cryo freezes central spine & Sniper fires T3+T6 → defeat.
      const noCenterReflector = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) return dropFromTray(s, at("reflector", 1, 1, 0));
        return playIntendedCenterSpine(s);
      });
      expect(noCenterReflector.final.outcome).toBe("defeat");

      // 2. Delete Left Reflector (reflector #2) → left wing fires 3 dmg & only 2-orbs reach Combiner (0 enemy dmg) → defeat.
      const noLeftReflector = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 1) return dropFromTray(s, at("reflector", 2, 0, 0));
        return playIntendedCenterSpine(s);
      });
      expect(noLeftReflector.final.outcome).toBe("defeat");
      expect(noLeftReflector.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);

      // 3. Delete Right Reflector (reflector #3) → right wing fires 2 dmg & only 3-orbs reach Combiner (3+2=5 vs ⛨ 5 = 0 dmg) → defeat.
      const noRightReflector = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 2) {
          let st = dropFromTray(s, at("elbow_pipe", 2, 1, 1));
          return dropFromTray(st, at("combiner", 2, 2, 2, true));
        }
        return playIntendedCenterSpine(s);
      });
      expect(noRightReflector.final.outcome).toBe("defeat");
      expect(noRightReflector.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);

      // 4. Delete Combiner (wire left 3-orb wing straight into Alternator) → max orb 3+2=5 vs ⛨ 5 = 0 enemy dmg → defeat.
      const noCombiner = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 2) {
          let st = dropFromTray(s, at("reflector", 3, 1, 1));
          return dropFromTray(st, at("elbow_pipe", 2, 1, 1));
        }
        if (s.turn === 3) {
          let st = dropFromTray(s, at("alternator_gate", 2, 2, 2));
          st = dropFromTray(st, at("aegis_clamp", 1, 2, 3));
          st = dropFromTray(st, at("elbow_pipe", 2, 3, 3));
          return st;
        }
        if (s.turn === 4) {
          let st = dropFromTray(s, at("booster_coil", 3, 3, 1));
          return dropFromTray(st, at("rail_cannon", 4, 3, 1));
        }
        return playIntendedCenterSpine(s);
      });
      expect(noCombiner.final.outcome).toBe("defeat");
      expect(noCombiner.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);

      // 5. Delete Alternator Gate (static build without Alternator can only feed offense OR defense, not both) → defeat!
      const noAlternatorOffense = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 3) {
          let st = dropFromTray(s, at("elbow_pipe", 3, 2, 2));
          st = dropFromTray(st, at("booster_coil", 2, 3, 2));
          return dropFromTray(st, at("rail_cannon", 2, 4, 2));
        }
        if (s.turn === 4) return s;
        return playIntendedCenterSpine(s);
      });
      expect(noAlternatorOffense.final.outcome).toBe("defeat");

      const noAlternatorDefense = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 3) {
          let st = dropFromTray(s, at("elbow_pipe", 3, 2, 2));
          return dropFromTray(st, at("aegis_clamp", 2, 3, 2));
        }
        if (s.turn === 4) return s;
        return playIntendedCenterSpine(s);
      });
      expect(noAlternatorDefense.final.outcome).toBe("defeat");
      expect(noAlternatorDefense.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);

      // 6. Delete Booster Coil (un-boosted 5-orb slams into ⛨ 5 Wall → 0 enemy dmg, Sniper bleeds 1 HP/4 ticks → defeat on T24!).
      const noBooster = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 4) return dropFromTray(s, at("rail_cannon", 3, 4, 1));
        return playIntendedCenterSpine(s);
      });
      expect(noBooster.final.outcome).toBe("defeat");
      expect(noBooster.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);

      // 7. Delete Aegis Clamp (keep Booster + Cannon + Alternator, skip shield sink) → dies on T8 → defeat.
      const noClamp = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 3) {
          let st = dropFromTray(s, at("elbow_pipe", 3, 2, 2));
          st = dropFromTray(st, at("alternator_gate", 2, 3, 2));
          return dropFromTray(st, at("elbow_pipe", 2, 4, 3));
        }
        return playIntendedCenterSpine(s);
      });
      expect(noClamp.final.outcome).toBe("defeat");
      expect(noClamp.ticks).toBe(8);

      // 8. Delete Rail Cannon (0 damage dealt, Sniper bleeds 1 HP/4 ticks → defeat on T24!).
      const noCannon = runEncounter(ARC4_L04_LOOKING_GLASS, (s) => {
        if (s.turn === 4) return dropFromTray(s, at("booster_coil", 3, 4, 1));
        return playIntendedCenterSpine(s);
      });
      expect(noCannon.final.outcome).toBe("defeat");
      expect(noCannon.final.enemy.hp).toBe(ARC4_L04_LOOKING_GLASS.enemyMaxHp);
    });
  });
});
