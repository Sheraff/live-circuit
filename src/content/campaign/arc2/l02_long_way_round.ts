import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 2 — LONG WAY ROUND (Intro, S 4×4, 6–12 ticks).
 *
 * Aha: "a longer winding Momentum Bend road hits MUCH harder, but lands later — and left-handed
 * Momentum Bends need `F`."
 *
 * Player board (flows North, y=0 = front row). The Pulse Core is mounted BACKWARDS (facing South),
 * so every road to the cannon is a hairpin:
 *
 *        x=0   x=1   x=2   x=3
 *   y=0   PLS   DMG    .     .        PLS = Pulse Core (locked, rot 2 → fires South): orbs leave on ticks 3, 5, 7…
 *   y=1    .     .     .     .        DMG = Rail Cannon (locked): fed from (1,1) below it
 *   y=2    .     .     .     .
 *   y=3    .     .     .     .
 *
 * Bin: `Momentum Bend` ×3, `Momentum Rail` ×2, `Elbow Pipe` ×1 (decoy) — 4 mana a turn, every piece costs 1.
 * Heading South from x=0, the only way back is a LEFT turn (East), then another LEFT (North): both
 * hairpin bends must be flipped (`F`). Unflipped bends are right-handed and steer off the West edge.
 * Orb k (produced on tick 2k) reaches a cannon `n` tiles away on tick 2k + n + 1, worth 2 + n(n+1)/2.
 *
 *   Tight hairpin (n = 2):   PLS → [Bend F] (0,1) → [Bend F] (1,1) → DMG            = 5  on 5, 7, 9, 11
 *   Long Way Round (n = 4):  PLS → Rail (0,1) → Bend F (0,2) → Bend F (1,2) → Rail (1,1) → DMG
 *                            2 → 3 → 5 → 8 → 12  (+1 +2 +3 +4 = +10)              = 12 on 7, 9, 11
 *   Wide 4-turn loop (n = 6, needs the Elbow Pipe as its 4th turn): at best 17 on 9, 11
 *
 * Rival (*Hairpin*, static, 100% real `rivalTwin` hardware). Two identical right-handed hairpins, the
 * mirror of the player's left-handed one: Heavy Core (`enemy_heavy_emitter`, fires tick 1, every 3) →
 * `enemy_momentum_straight` → 2 × `enemy_momentum_elbow` → `enemy_momentum_straight` = 3 + 10 = 13.
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .     .     .     .
 *   y=1   MB ══ MB    MB ══ MB        MB = Momentum Bend, MR = Momentum Rail (all unflipped)
 *   y=2   MR    MR    MR    MR
 *   y=3   HVY   DMG   HVY   SHD       attack hairpin (x 0→1): 13-hits on 6, 9, 12 · barrier hairpin (x 2→3): 13-shield on 6, 9, 12
 *
 * Period-3 barrier (Astra fix): the player's shots only ever land on ODD ticks (a +2 detour keeps the
 * parity), so an every-other-tick rhythm couldn't tell routes apart. Hairpin's 13-barrier rises every
 * 3 ticks and eats exactly the tick-9 shot; Hairpin's third 13-hit is lethal on tick 12 — a hard
 * deadline. Waiting for an opening can't help: tick 11 is the last odd tick before it.
 *
 * HP / pacing: player 30 (13 + 13 + 13 kills on tick 12), rival 24 (exactly two clean 12-hits).
 *   - Tight hairpin: 5 + 5 + (5 blocked) + 5 = 15 by tick 11 → defeat on tick 12.
 *   - Elbow Pipe in the hairpin (a seam): 6 per shot (or 3 on the tight one) → defeat.
 *   - Wide loop with the Elbow as its tail: 17 on tick 9 (13 blocked) + 17 on tick 11 = 21 → defeat.
 *   - Long Way Round: 12 (t7) + 0 (t9, barrier) + 12 (t11) = 24 → victory on tick 11 at 4 HP.
 * The long road must be down by turn 3 (the first orb leaves the core on tick 3); later loses.
 *
 * No `F`, no shortcut (Astra fix): right-handed Bends hand-spun between catching and throwing each
 * orb used to keep the whole +1 +2 +3 +4 ride. Re-orienting a LOADED piece now breaks its streak, so
 * that line tops out at 2 → 3 → 5 ⟲ 6 ⟲ 7 and loses on tick 12.
 */
export const LONG_WAY_ROUND: EncounterDefinition = {
  id: "arc2-02-long-way-round",
  name: "Long Way Round",
  subtitle: "Speed takes distance",
  difficulty: 2,
  arcId: "arc-2",
  levelIndex: 2,
  levelKind: "intro",
  hints: [
    "A tight 2-bend U-turn only reaches 5 (too slow before tick 12). Stretch the hairpin one row deeper with both Momentum Rails so the unbroken 4-tile streak climbs 2 → 3 → 5 → 8 → 12, and skip the Elbow Pipe.",
    "Turn 1: place a Momentum Rail directly below the backwards Pulse Core, two Momentum Bends flipped with F (turning left → East, then left → North) across row 3, and the second Momentum Rail straight up into the Rail Cannon.",
  ],
  description:
    "Your Pulse Core is mounted backwards: every road to the Rail Cannon is a hairpin. Momentum Bends keep a streak going around corners (+1, +2, +3…), so a longer road hits much harder — but it also lands later. Hairpin's third heavy hit kills you on tick 12, and its barrier swallows the tick-9 shot. Turning back toward your cannon means turning LEFT: flip your bends with F.",
  boardWidth: 4,
  boardHeight: 4,
  playerBlockedCells: [
    { x: 3, y: 1 },
    { x: 3, y: 2 },
  ],
  playerMaxHp: 30,
  enemyMaxHp: 24,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "l02-core", defId: "pulse_core", x: 0, y: 0, rotation: 2, locked: true },
    { instanceId: "l02-cannon", defId: "rail_cannon", x: 1, y: 0, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "momentum_elbow",
    "momentum_elbow",
    "momentum_elbow",
    "momentum_straight",
    "momentum_straight",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Attack hairpin (x 0 → 1): 3 → 4 → 6 → 9 → 13 into the cannon on ticks 6, 9, 12.
    { instanceId: "l02-hairpin-core", defId: "enemy_heavy_emitter", x: 0, y: 3, rotation: 2 },
    { instanceId: "l02-hairpin-rail-out", defId: "enemy_momentum_straight", x: 0, y: 2, rotation: 2 },
    { instanceId: "l02-hairpin-bend-out", defId: "enemy_momentum_elbow", x: 0, y: 1, rotation: 2 },
    { instanceId: "l02-hairpin-bend-back", defId: "enemy_momentum_elbow", x: 1, y: 1, rotation: 3 },
    { instanceId: "l02-hairpin-rail-back", defId: "enemy_momentum_straight", x: 1, y: 2, rotation: 0 },
    { instanceId: "l02-hairpin-cannon", defId: "enemy_cannon", x: 1, y: 3, rotation: 0 },
    // Barrier hairpin (x 2 → 3): the same 13, raised as a shield on ticks 6, 9, 12.
    { instanceId: "l02-guard-core", defId: "enemy_heavy_emitter", x: 2, y: 3, rotation: 2 },
    { instanceId: "l02-guard-rail-out", defId: "enemy_momentum_straight", x: 2, y: 2, rotation: 2 },
    { instanceId: "l02-guard-bend-out", defId: "enemy_momentum_elbow", x: 2, y: 1, rotation: 2 },
    { instanceId: "l02-guard-bend-back", defId: "enemy_momentum_elbow", x: 3, y: 1, rotation: 3 },
    { instanceId: "l02-guard-rail-back", defId: "enemy_momentum_straight", x: 3, y: 2, rotation: 0 },
    { instanceId: "l02-guard-barrier", defId: "enemy_barrier", x: 3, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
