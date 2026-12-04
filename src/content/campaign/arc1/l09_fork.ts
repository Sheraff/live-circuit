import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 9 — FORK (Pre-Boss Intro, S/M 5×4, 10–16 ticks).
 *
 * Aha: "unlike an elbow or an `Alternator Gate` (one job per orb), a `Splitter` makes ONE orb shield
 * AND attack on the exact same tick — and an odd orb even GAINS value when split (`5 → 3 & 3`)."
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   SHD   ◀═   [ELB]  ═▶   DMG      [ELB] = Elbow Pipe (UNLOCKED starter, S → E: cannon)
 *   y=1    .     .    +2     .     .      +2  = Booster Coil (locked): 3 + 2 = 5
 *   y=2    .     .    HVY    .     .      HVY = Heavy Core (locked): 3 every 3 ticks from tick 3
 *   y=3    .     .     .     .     .      ◀═ / ═▶ = Straight Pipes (locked) — EQUAL travel both ways
 *                                         SHD / DMG = Aegis Clamp / Rail Cannon (locked)
 *
 * Every orb is a 5 by the time it reaches the slot (2,0) and lands on ticks 7, 10, 13, 16… The Bin holds
 * ONE base `Splitter` (no `Split Guard` weld — that's L10). Swap it into the slot: each 5-orb splits into
 * `3 & 3` (symmetric round-up: one free point!) — 3 shield AND 3 damage on the same tick.
 *
 * Rival (*Twin-Split*, static, real `rivalTwin` hardware only):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .    HVY      HVY (x=4) = enemy_heavy_emitter: 3 every 3 ticks from tick 1
 *   y=1    .     .    HVY    .     ║       ║ = enemy_conduit ×2 → DMG (x=4): hits 3 on ticks 4, 7, 10, 13
 *   y=2    .    SHD ◀ SPL    .     ║       SPL+SHD = enemy_split_guard: 3 → 2 & 2 (shield 2 West + 2 South)
 *   y=3    .     .    DMG    .    DMG      DMG (x=2): the split-off 2 hits on ticks 3, 6, 9, 12
 *
 * Twin-Split runs its own Split Guard: on ticks 3, 6, 9, 12 it shields 2 AND hits 2 on the same tick
 * (its heavy 3 splits to 2 & 2 — it gains a point too). Its guard sits one beat BEFORE yours, so your
 * shots land clean; its heavy cannon (3) lands EXACTLY on your beat (ticks 7, 10, 13).
 *
 * Intended (Splitter in the slot by turn 5): 3-shield eats the heavy cannon on 7/10, 3-hits on 7/10/13
 * → Twin-Split (9 HP) falls on tick 13; the player (12 HP) takes 2+3+2+2+2 = 11 → victory at 1 HP.
 *   - Passive (the starter elbow feeds the cannon = pure rush): full 5-hits but every 3-cannon lands → defeat t9.
 *   - Flip the elbow to the clamp (pure turtle): never hits; Split-Guard 2-hits bleed you out → defeat t15.
 *   - Any per-orb elbow toggling (incl. strict alternating = an `Alternator Gate`): always defeat.
 */
export const FORK: EncounterDefinition = {
  id: "arc1-09-fork",
  name: "Fork",
  subtitle: "One orb, two jobs",
  difficulty: 3,
  arcId: "arc-1",
  levelIndex: 9,
  levelKind: "intro",
  description:
    "Twin-Split's Split Guard shields AND hits on the very same tick — and its heavy cannon lands exactly on your beat. Your elbow can only pick one job per orb: all-in attacks get shot down, all-in shields never win. Swap in the Splitter: every 5-orb forks into 3 & 3 (odd orbs round UP — a free point!) to shield and strike on the same tick.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 12,
  enemyMaxHp: 9,
  playerMaxMana: 2,
  playerStarterPieces: [
    { instanceId: "l09-core", defId: "heavy_core", x: 2, y: 2, rotation: 0, locked: true },
    { instanceId: "l09-coil", defId: "booster_coil", x: 2, y: 1, rotation: 0, locked: true },
    { instanceId: "l09-elbow", defId: "elbow_pipe", x: 2, y: 0, rotation: 0 },
    { instanceId: "l09-shield-pipe", defId: "straight_pipe", x: 1, y: 0, rotation: 3, locked: true },
    { instanceId: "l09-clamp", defId: "aegis_clamp", x: 0, y: 0, rotation: 3, locked: true },
    { instanceId: "l09-cannon-pipe", defId: "straight_pipe", x: 3, y: 0, rotation: 1, locked: true },
    { instanceId: "l09-cannon", defId: "rail_cannon", x: 4, y: 0, rotation: 1, locked: true },
  ],
  playerTrayDefIds: ["splitter_wedge"],
  enemyInitialPieces: [
    { instanceId: "l09-ts-guard-core", defId: "enemy_heavy_emitter", x: 2, y: 1, rotation: 0 },
    { instanceId: "l09-ts-split-guard", defId: "enemy_split_guard", x: 2, y: 2, rotation: 0 },
    { instanceId: "l09-ts-guard-cannon", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
    { instanceId: "l09-ts-heavy-core", defId: "enemy_heavy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "l09-ts-heavy-pipe-a", defId: "enemy_conduit", x: 4, y: 1, rotation: 0 },
    { instanceId: "l09-ts-heavy-pipe-b", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "l09-ts-heavy-cannon", defId: "enemy_cannon", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
