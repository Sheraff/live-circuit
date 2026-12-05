import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 7 — OVERCHARGE (Intro, S 4×4, 8–15 ticks).
 *
 * Aha: "shields absorb damage first — a plain 2-orb bounces harmlessly off a 2-shield, so a Booster
 * Coil (+2) turns the 2 into a 4 that punches through for 2."
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .    DMG    .     .      DMG  = Rail Cannon (locked, in S)
 *   y=1    .    ║      .     .      ║    = Straight Pipe (UNLOCKED starter — the slot the coil wants)
 *   y=2    .    PLS    .     .      PLS  = Pulse Core (locked, primed 2-orb): 2 every 2 ticks
 *   y=3    .     .     .     .
 *
 * The starter lane already works: the primed orb reaches the cannon on tick 2, then one every
 * 2 ticks (4, 6, 8, …) — and every one of them bounces off Ironclad's `⛨ 2` (blocked 2, 0 damage).
 * The Spine shows that first bounce at `+2` on turn 1. Core and cannon are locked, one gap apart, and
 * both face straight at each other, so the gap tile is the ONLY possible lane: it holds the Pipe (2),
 * nothing (spill), or the Booster Coil (2 + 2 = 4 → 2 damage through the barrier). Swapping Pipe for
 * Coil keeps the lane length, so the swap never shifts the beat — and the beat doesn't matter anyway.
 *
 * Rival (*Ironclad*, static, 100% real `rivalTwin` hardware) holds a 2-shield on EVERY tick from 2 on:
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .     .     .     .
 *   y=1   EMT    .    EMT    .      x=1: EMT → SHD           (1 step)  → ⛨2 on EVEN ticks 2, 4, 6, …
 *   y=2    ║    EMT    ║     .      x=2: EMT → ║ → SHD       (2 steps) → ⛨2 on ODD  ticks 3, 5, 7, …
 *   y=3   DMG   SHD   SHD    .      x=0: EMT → ║ → DMG       (2 steps) → 2 damage on ticks 3, 5, 7, …
 *
 * The two barrier emitters are offset by one tile, so the shield pool is exactly 2 on every tick
 * (no parity to dodge into; tick 1 is unshielded but the player's first orb can't arrive before tick 2).
 *
 * HP / pacing (player 12, Ironclad 10, mana 2 = exactly one Booster Coil per turn):
 *   - Passive / Pipe only / any unboosted lane at any time: 0 damage → defeat on tick 13.
 *   - Swap Pipe → Coil on turn 1 (remove is free): hits 2, 4, 6, 8, 10 → victory on tick 10 at 4 HP.
 *   - Watch the first bounce, swap on turn 2 or 3: hits 4 … 12 → victory on tick 12 at 2 HP.
 *   - Swap on turn 4+ (removing the loaded pipe drops its orb): one hit short → defeat on tick 13.
 * The Bin holds only the base `Booster Coil` — no Heavy Core, no boost welds (saved for L8/L10).
 */
export const OVERCHARGE: EncounterDefinition = {
  id: "arc1-07-overcharge",
  name: "Overcharge",
  subtitle: "Punch through the barrier",
  difficulty: 2,
  arcId: "arc-1",
  levelIndex: 7,
  levelKind: "intro",
  hints: [
    "Watch the Time Spine: your 2-orbs reach the cannon, but Ironclad keeps a ⛨ 2 barrier up on every tick, so each one bounces off for 0.",
    "Shields soak damage first, so you need hits bigger than 2. A Booster Coil adds +2, turning each 2 into a 4 that punches 2 through — and removing a piece costs nothing.",
    "On turn 1, remove the Straight Pipe between your core and cannon and drop the Booster Coil into that same tile. Make the swap by turn 3 at the latest — any later and you'll fall one hit short.",
  ],
  description:
    "Ironclad keeps a 2-point barrier up on every single tick — watch your 2-orbs bounce off it on the Time Spine. Shields absorb damage first, so a plain 2 does nothing. Pull out your Straight Pipe (free) and drop a Booster Coil in its place: +2 turns every orb into a 4 that punches through for 2.",
  boardWidth: 4,
  boardHeight: 4,
  playerMaxHp: 12,
  enemyMaxHp: 10,
  playerMaxMana: 2,
  playerStarterPieces: [
    {
      instanceId: "l07-core",
      defId: "pulse_core",
      x: 1,
      y: 2,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "l07-pipe", defId: "straight_pipe", x: 1, y: 1, rotation: 0 },
    { instanceId: "l07-cannon", defId: "rail_cannon", x: 1, y: 0, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["booster_coil"],
  enemyInitialPieces: [
    // Even-tick barrier: emitter straight onto the clamp.
    { instanceId: "l07-ic-even-core", defId: "enemy_emitter", x: 1, y: 2, rotation: 0 },
    { instanceId: "l07-ic-even-barrier", defId: "enemy_barrier", x: 1, y: 3, rotation: 0 },
    // Odd-tick barrier: one conduit longer, so it lands one tick later.
    { instanceId: "l07-ic-odd-core", defId: "enemy_emitter", x: 2, y: 1, rotation: 0 },
    { instanceId: "l07-ic-odd-pipe", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "l07-ic-odd-barrier", defId: "enemy_barrier", x: 2, y: 3, rotation: 0 },
    // Light offense: 2 damage every odd tick from tick 3.
    { instanceId: "l07-ic-gun-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "l07-ic-gun-pipe", defId: "enemy_conduit", x: 0, y: 2, rotation: 0 },
    { instanceId: "l07-ic-cannon", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
