import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 2 — LONG WAY ROUND (Intro, S 4×4, 6–12 ticks).
 *
 * Aha: "A longer winding Momentum Bend road hits MUCH harder, though it lands later — and a single
 * plain Elbow Pipe in either corner decays the streak and loses the race."
 *
 * Player board (open 4×4, flows North, y=0 = front row). The Pulse Core is mounted BACKWARDS
 * (facing South), so every road to the cannon is a U-turn:
 *
 *        x=0   x=1   x=2   x=3
 *   y=0   PLS   DMG    .     .        PLS = Pulse Core (locked, rot 2 → fires South): orbs leave on ticks 3, 5, 7…
 *   y=1    .     .     .     .        DMG = Rail Cannon (locked): fed from (1,1) below it
 *   y=2    .     .     .     .
 *   y=3    .     .     .     .
 *
 * Bin (5 lean cards, 4 mana/turn): `Momentum Bend` ×2, `Momentum Rail` ×2, `Elbow Pipe` ×1 (decoy).
 * Every non-pipe card (`Momentum Bend` ×2, `Momentum Rail` ×2) is 100% required (strict single-card
 * deletion). Because Momentum Bends are bidirectional 90° conduits, rotating with R/click cleanly
 * reaches all four corner orientations.
 *
 * Orb k (produced on tick 2k) reaches a cannon `n` tiles away on tick 2k + n + 1, worth 2 + n(n+1)/2:
 *   Tight U-turn (n = 2):    PLS → Bend (0,1) → Bend (1,1) → DMG                   = 5  on 5, 7, 9, 11
 *   Long Way Round (n = 4):  PLS → Rail (0,1) → Bend (0,2) → Bend (1,2) → Rail (1,1) → DMG
 *                            2 → 3 → 5 → 8 → 12  (+1 +2 +3 +4 = +10)               = 12 on 7, 9, 11
 *
 * Rival (*Hairpin*, static, 100% real `rivalTwin` hardware). Two identical hairpins:
 * Heavy Core (`enemy_heavy_emitter`, fires tick 1, every 3) → `enemy_momentum_straight` →
 * 2 × `enemy_momentum_elbow` → `enemy_momentum_straight` = 3 + 10 = 13 on ticks 6, 9, 12.
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .     .     .     .
 *   y=1   MB ══ MB    MB ══ MB        MB = Momentum Bend, MR = Momentum Rail
 *   y=2   MR    MR    MR    MR
 *   y=3   HVY   DMG   HVY   SHD       attack hairpin (x 0→1): 13-hits on 6, 9, 12 · barrier hairpin (x 2→3): 13-shield on 6, 9, 12
 *
 * HP / pacing: player 30 (13 + 13 + 13 kills on tick 12), rival 24 (exactly two clean 12-hits).
 *   - Tight U-turn: 5 + 5 + (5 blocked) + 5 = 15 by tick 11 → defeat on tick 12.
 *   - Plain Elbow Pipe in either corner (a seam): 6 or 7 per shot → defeat on tick 12.
 *   - Long Way Round: 12 (t7) + 0 (t9, barrier) + 12 (t11) = 24 → victory on tick 11 at 4 HP.
 * The long road must be down by turn 3 (the first orb leaves the core on tick 3); later loses.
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
    "Hairpin's twin loops fire 13-damage hits and raise a ⛨ 13 barrier on every third tick (6, 9, 12…), so its third hit finishes you on tick 12 and its barrier swallows your tick-9 shot. A tight two-bend U-turn right below your core only reaches 5 damage — too weak before tick 12.",
    "Momentum Bends keep an unbroken streak climbing around corners (+1, +2, +3, +4…), while a plain Elbow Pipe decays momentum and caps your shots. Stretch the U-turn one tile deeper with both Momentum Rails and both Momentum Bends so every orb climbs 2 → 3 → 5 → 8 → 12 and lands two clean 12-hits on ticks 7 and 11.",
    "Turn 1: place a Momentum Rail directly below your backwards Pulse Core, two Momentum Bends side by side beneath that turning right and back up, and your second Momentum Rail straight up into the Rail Cannon. Leave the plain Elbow Pipe in the Bin.",
  ],
  description:
    "Your Pulse Core is mounted backwards, so every road to the Rail Cannon is a U-turn. Momentum Bends keep a streak climbing around corners (+1, +2, +3…): a longer road hits much harder, though it lands later. Hairpin's third 13-hit finishes you on tick 12, and its barrier swallows your tick-9 shot — stretch the U-turn deep enough to win before tick 12 without breaking the streak.",
  boardWidth: 4,
  boardHeight: 4,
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
