import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 8 — THE SWITCHYARD ★ (Mid-Arc Open Milestone, M 5×5, 16–24 ticks).
 *
 * Aha: "I can design my own machine — timing, defense, switching and boosting together — and adapt
 * when the rival shifts gears."
 *
 * First open level: one unlocked, primed Pulse Core, an empty 5×5 yard (one central pylon) and a
 * curated 9-card Bin. 4 mana per turn, and the rival does nothing that hurts for two ticks.
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     ##    .     .      ## = pylon (blocked)
 *   y=3    .     .     .     .     .
 *   y=4    .    PLS    .     .     .      PLS = Pulse Core (UNLOCKED, primed 2-orb: fires on tick 1)
 *
 * Bin (9 cards): Heavy Core, Corner Core, Shield Switch, Boost Cannon (the four new arrivals) plus
 * Booster Coil, Rail Cannon, Aegis Clamp, Elbow Pipe, Straight Pipe.
 *
 * Rival — *The Switchyard* (flows South, y=4 = front row), all real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .    EMT      Guard (odd):  EMT → conduit → BAR  → 2 shield on ticks 3, 5, 7…
 *   y=1    .     .     .     .     ║
 *   y=2    .    HVY    .     .    BAR
 *   y=3   DMG◀─ SW ─▶ MBN    .    EMT      Guard (even): EMT → BAR → 2 shield on ticks 2, 4, 6…
 *   y=4   DMG◀─ +2 ◀─ MBN    .    BAR      (together: a 2-point guard on EVERY tick)
 *
 *   HVY = enemy_heavy_emitter (3 every 3 ticks)   SW = enemy_elbow "the switch" (in N)
 *   MBN = two chained enemy_momentum_elbows: (2,3) rot 3 (W → S, +1) → (2,4) rot 0 (N → W, +2)
 *   +2 = enemy_adder (a Booster Coil turned West) feeding the Momentum cannon at (0,4)
 *
 * Phase 1 (ticks 1–10): the switch points West — the heavy line hits for 3 on ticks 3 and 6 (≡ 0 mod 3)
 * behind a guard that eats 2 of every tick's damage. Plain 2-orbs do nothing; boosted or stacked hits
 * (two cannons landing on the same tick share ONE guard) get through. The boosted Momentum track sits
 * idle in plain sight the whole time.
 *
 * THE SHIFT (turn 9, previewed at Spine `+3` from turn 6): the Switchyard FLIPS its loaded switch
 * (`S → W ↔ S → E`) and the heavy line now runs through two chained Momentum Bends AND a Booster
 * Coil: 3 →(+1) 4 →(+2) 6 →(+2) **8**, three tiles longer — the tick-9 hit vanishes and **8 damage
 * lands on ticks 12, 15, 18, 21…** (still the ≡ 0 beat). An unshielded machine dies on tick 15
 * (3 + 3 + 8 + 8 = 22 HP), and a flat 2-shield only trims each 8 to a 6: the playtest machine (Heavy
 * → Rail, Pulse → Booster → Boost Cannon, Corner Core → Shield Switch → two clamps) now dies on
 * tick 18 a few HP short.
 *
 * Verified winning lines (see the test file), against 44 rival HP with 22 player HP:
 *   A · Static "twin-rail + aegis" (wins tick 17, 9 HP, zero edits after turn 4):
 *       Pulse → Booster Coil → Boost Cannon (6s on odd ticks), Corner Core → Rail Cannon synced onto the
 *       same odd ticks (6 + 2 vs ONE 2-guard), Heavy Core → Aegis Clamp placed on turn 3 so its 3-shield
 *       lands on every heavy beat (6, 9, 12, 15…) — before the shift even happens.
 *   A′ · Static "boosted aegis" (wins tick 24, 4 HP): Pulse → Boost Cannon and Corner Core → Rail Cannon
 *       stacked on even ticks; Heavy Core → Booster Coil → Aegis Clamp = a 5-shield on every 8-hit.
 *   C · Adaptive "race, then brace" (wins tick 17, 6 HP, ONE clutch turn): build the pure twin-cannon
 *       race, then drop Heavy Core → Aegis Clamp the turn the Spine shows the shift (6) or the very turn
 *       it flips (9) so its first orb shields the first 8-hit. Off-beat drops (turns 7, 8, 10, 11) die.
 *   D · The playtest machine, adapted: Heavy → Aegis Clamp on the beat instead of Heavy → Rail, and the
 *       Shield Switch's North branch into the Rail Cannon (wins tick 19, 6 HP).
 * Losing lines: passive, naive Pulse → Rail Cannon, single Boost Cannon drop, every no-shield race
 * (the twin-cannon race and a single Rail Cannon shuttled between two feeds both die on tick 15),
 * the flat 2-shield playtest machine (in every build order and timing), the single-lane "own
 * switchyard" elbow flip (its rail cannon idles after the flip: too little damage), toggling one elbow
 * every turn.
 */
export const THE_SWITCHYARD: EncounterDefinition = {
  id: "arc1-08-the-switchyard",
  name: "The Switchyard",
  subtitle: "Build your own machine",
  difficulty: 3,
  arcId: "arc-1",
  levelIndex: 8,
  levelKind: "mid",
  hints: [
    "The Switchyard's guard soaks 2 on every tick, so plain 2-orbs do nothing. Watch the Time Spine: on turn 9 it flips its switch, and from tick 12 its heavy line hits for 8 every 3 ticks (12, 15, 18…) — a flat ⛨ 2 shield won't survive that.",
    "Beat the guard by boosting your hits, or by stacking them: two cannons landing on the same tick share a single guard. For defense, a Heavy Core straight into an Aegis Clamp makes a 3-shield every 3 ticks — place that Heavy Core on turn 3, 6 or 9 so its shields land on the 8-hit beat.",
    "Turn 1: Booster Coil directly above your Pulse Core, and an Aegis Clamp in the tile to its left. Turn 2: Boost Cannon on top of the Booster. Turn 3: Heavy Core in the bottom-left corner, right under the clamp. Turn 4: Corner Core just right of your Pulse Core, with a Rail Cannon on top of its elbow — then sit back and watch it win.",
  ],
  description:
    "An open yard, a full Bin and 4 mana a turn: build your own machine. The Switchyard's guard shields 2 on every tick, so stack or boost your hits. Watch the Time Spine: it will flip its switch and route its heavy line through two Momentum Bends and a Booster Coil — 8 damage every 3 ticks. A flat 2-shield won't cut it: put a big shield on that beat — build it in early, or drop one in the moment the Spine shows the flip. Pure offense dies to it.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 22,
  enemyMaxHp: 45,
  playerMaxMana: 4,
  playerBlockedCells: [{ x: 2, y: 2 }],
  playerStarterPieces: [
    {
      instanceId: "l08-seed-core",
      defId: "pulse_core",
      x: 1,
      y: 4,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
  ],
  playerTrayDefIds: [
    "heavy_core",
    "core_elbow",
    "t_regulator",
    "boost_cannon",
    "booster_coil",
    "rail_cannon",
    "aegis_clamp",
    "elbow_pipe",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    // The heavy line and its switch.
    { instanceId: "l08-sy-heavy", defId: "enemy_heavy_emitter", x: 1, y: 2, rotation: 0 },
    { instanceId: "l08-sy-switch", defId: "enemy_elbow", x: 1, y: 3, rotation: 0 },
    { instanceId: "l08-sy-gun", defId: "enemy_cannon", x: 0, y: 3, rotation: 1 },
    // The Momentum track: two chained Momentum Bends (2,3) W→S (+1) and (2,4) N→W (+2)…
    { instanceId: "l08-sy-bend-1", defId: "enemy_momentum_elbow", x: 2, y: 3, rotation: 3 },
    { instanceId: "l08-sy-bend-2", defId: "enemy_momentum_elbow", x: 2, y: 4, rotation: 0 },
    // …then a Booster Coil (turned West) into the heavy cannon: 3 → 4 → 6 → 8.
    { instanceId: "l08-sy-overclock-coil", defId: "enemy_adder", x: 1, y: 4, rotation: 1 },
    { instanceId: "l08-sy-overclock-gun", defId: "enemy_cannon", x: 0, y: 4, rotation: 1 },
    // The tick-tock guard: odd ticks (one conduit) + even ticks (direct).
    { instanceId: "l08-sy-guard-odd-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "l08-sy-guard-odd-pipe", defId: "enemy_conduit", x: 4, y: 1, rotation: 0 },
    { instanceId: "l08-sy-guard-odd", defId: "enemy_barrier", x: 4, y: 2, rotation: 0 },
    { instanceId: "l08-sy-guard-even-core", defId: "enemy_emitter", x: 4, y: 3, rotation: 0 },
    { instanceId: "l08-sy-guard-even", defId: "enemy_barrier", x: 4, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 9,
      announcement:
        "The Switchyard flips its switch ⇄ — the heavy line runs through two Momentum Bends (+1, +2) and a Booster Coil: 8 damage!",
      action: { type: "rotate_piece", instanceId: "l08-sy-switch", rotation: 0, flipped: true },
    },
  ],
};
