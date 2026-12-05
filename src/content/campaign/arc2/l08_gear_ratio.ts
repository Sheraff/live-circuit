import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 8 — GEAR RATIO (Pre-Boss Intro, S/M 5×4, wins on tick 20).
 *
 * Aha: "A ring the core's beat doesn't divide fills up and fires EVERY SINGLE TICK. Heavy (cadence 3)
 * into a 4-tile ring saturates to four orb trains and never misses a beat from tick 14 on, while a
 * Pulse (cadence 2 divides 4) just runs a late straight line with a gap on every other beat."
 *
 * Player board (flows North, y=0 = front row). Both cores AND the Rail Cannon are locked:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .   ▶DMG     DMG = Rail Cannon (locked, faces East: fed only from (3,2))
 *   y=3   PLS    .    HVY    .     .      PLS = Pulse Core (2 every 2 ticks from t2), HVY = Heavy Core
 *                                          (3 every 3 ticks from t3) — both locked: pick your gear.
 *
 * Bin (6 cards, 3 mana per turn): Combiner, 2× Momentum Bend, Splitter, 2× Straight Pipe.
 * No Elbow Pipe, no Skim Pipe, no Momentum Rail: one exit type (Splitter), two Bends.
 *
 * Rival — *Low Gear* (static, flows South, y=3 = front row), all real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    PLS    .     .     .      The WRONG gear, in plain sight: a Pulse-fed 2×2 Momentum ring
 *   y=1   PLS   CMB ◀ SPL ─▶ +2 ─▶ SHD     (Combiner → Bend → Bend → Splitter, West half loops back)
 *   y=2    ║    MB ─▶ MB                   whose East half is Boosted into an Aegis barrier.
 *   y=3   DMG    .     .     .     .      Gun: a plain Pulse lane, 2 dmg on every odd tick from t3.
 *
 * Low Gear's ring has c = 2 | L = 4, so it only ever pays on one parity: its barrier rises on EVERY
 * ODD BEAT from tick 7 (⛨ 5, 5, 6, 6, then 7 forever) and never on an even one.
 *
 * Gate (consecutive-tick fire): your locked Pulse Core fires on even ticks and sits an ODD Manhattan
 * distance (5) from the cannon, so EVERY Pulse-carried orb — straight, 2-Bend, ringed, merged, built
 * late — lands on an odd beat, right into Low Gear's barrier (≤ 5 or 6 vs ⛨ 5–7: zero damage). Only
 * even beats are open, and only a machine that fires on consecutive ticks owns every one of them.
 *
 * Intended (you 22 HP, Low Gear 20 HP) — the Heavy Momentum Reactor, 6 mana over turns 1–2:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=1    .     .    MB ─▶ MB
 *   y=2    .     .    CMB ◀ SPL ─▶ DMG     CMB (2,2) S & E → N · MB (2,1) N→E · MB (3,1) E→S
 *   y=3   PLS    .    HVY                  · SPL (3,2) in N → West (back into CMB) & East (cannon)
 *
 *   cannon fires 3 at t8, t11, t12, then EVERY tick from t14 (3,3,3,3,3,3, 5 at t20…). The odd
 *   beats bounce off Low Gear's barrier; the even beats t8, t12, t14, t16, t18 (3 each) and t20 (5)
 *   all land: 20 dmg → Low Gear falls on tick 20, you keep 4 HP (its gun would kill you on t23).
 *   The ring must catch the Heavy Core's FIRST orb, i.e. the Combiner is down by turn 4 — at 3 mana a
 *   turn for a 2-mana card, any natural build does that, so the description no longer says it. Seeded
 *   one orb later, the whole train pattern shifts 3 ticks (odd!) and its big shots land on guarded beats.
 *
 * Why everything else loses (all verified in the test file):
 *   - Pulse 4-ring (Low Gear's own rig): fires on odd ticks only — every shot is fully blocked (0 dmg).
 *   - Open Pulse straight / 2-Bend routes, completed on any turn: odd beats only, 0 dmg.
 *   - Open Heavy straight (best: pipe → Bend → Bend → Combiner-as-corner, 6 every 3 ticks): only one
 *     shot in two lands (t8, t14, t20 → 18), Low Gear survives on 2 HP and you fall on tick 23.
 *   - Heavy 6-ring (3 | 6): straight-line equivalent, one shot every 3 ticks → 14 dmg.
 *   - Both cores together: the single Combiner cannot take a Pulse feed AND the loop return, so
 *     feeding both breaks the ring; merged no-loop feeds deal ≤ 10.
 *   - A Splitter fanning into two lanes: one cannon, one lane spills.
 *   - Of all 25,134 static machines the Bin can grow from the two cores, the only winners are the
 *     Heavy 4-ring above (plus inert Pulse-side pipes).
 *
 * Live-edit micro on the two Bends (no ring), all regression-tested as MUST-LOSE:
 *   - Astra's tick-10 ping-pong (Bends (2,2) + (3,2), re-oriented back and forth T6–T9, fired T10): the
 *     engine drops the streak of an orb resting on a re-oriented piece, so it lands 10, not 24.
 *   - The same ping-pong held to a later even beat, and "leapfrogging" the UNLOADED Bend in front of
 *     the orb every turn (the loaded one is never touched, so no re-orientation reset applies).
 *   - An exhaustive search of every Bends-only line (place / rotate / flip / move / remove, loaded or
 *     not, every turn up to Low Gear's lethal tick 23).
 */
export const GEAR_RATIO: EncounterDefinition = {
  id: "arc2-08-gear-ratio",
  name: "Gear Ratio",
  subtitle: "Match cadence to the ring",
  difficulty: 4,
  arcId: "arc-2",
  levelIndex: 8,
  levelKind: "intro",
  hints: [
    "Low Gear's barrier rises on every odd tick, and because your locked Pulse Core sits an odd distance from the locked Rail Cannon, every Pulse route — straight or looped — lands on guarded odd beats and deals 0 damage.",
    "Leave the Pulse Core idle and build a 2×2 ring on the Heavy Core instead (Combiner → two Momentum Bends → Splitter feeding the Rail Cannon). Because cadence 3 doesn't divide a 4-tile loop, the ring saturates with four orb trains and fires every single tick from tick 14.",
    "Turn 1–2: place the Combiner directly above the Heavy Core (default orientation: South + East → North), two Momentum Bends across the row above it turning East then South, and the Splitter directly to the right of the Combiner (rotated 180° so North splits West back into the Combiner and East into the locked Rail Cannon).",
  ],
  description:
    "Low Gear runs a Pulse-fed Momentum ring in plain sight, and its Boosted barrier rises on every odd beat — exactly the beats your locked Pulse Core lands on, whatever the route. Shift gears: close the 2×2 ring (Combiner, two Momentum Bends, Splitter) over the Heavy Core instead. Cadence 3 doesn't divide a 4-tile loop, so the ring fills with four trains and fires EVERY single tick from tick 14 — and every even-beat shot gets through.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 22,
  enemyMaxHp: 20,
  playerMaxMana: 3,
  playerStarterPieces: [
    { instanceId: "l08-pulse-core", defId: "pulse_core", x: 0, y: 3, rotation: 0, locked: true },
    { instanceId: "l08-heavy-core", defId: "heavy_core", x: 2, y: 3, rotation: 0, locked: true },
    { instanceId: "l08-cannon", defId: "rail_cannon", x: 4, y: 2, rotation: 1, locked: true },
  ],
  playerTrayDefIds: ["combiner", "momentum_elbow", "momentum_elbow", "splitter_wedge", "straight_pipe", "straight_pipe"],
  enemyInitialPieces: [
    // Low Gear's ring: Pulse → Combiner → Bend → Bend → Splitter (West half loops back, East half out).
    { instanceId: "l08-lg-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "l08-lg-combiner", defId: "enemy_combiner", x: 1, y: 1, rotation: 0, flipped: true },
    { instanceId: "l08-lg-bend-w", defId: "enemy_momentum_elbow", x: 1, y: 2, rotation: 0, flipped: true },
    { instanceId: "l08-lg-bend-e", defId: "enemy_momentum_elbow", x: 2, y: 2, rotation: 3, flipped: true },
    { instanceId: "l08-lg-splitter", defId: "enemy_splitter", x: 2, y: 1, rotation: 2 },
    // The ring's East half, Boosted (+2) into its barrier: ⛨ 5, 5, 6, 6, 7, 7… on every odd beat.
    { instanceId: "l08-lg-booster", defId: "enemy_adder", x: 3, y: 1, rotation: 3 },
    { instanceId: "l08-lg-barrier", defId: "enemy_barrier", x: 4, y: 1, rotation: 3 },
    // Gun lane: a plain Pulse, 2 dmg on every odd tick from tick 3.
    { instanceId: "l08-gun-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "l08-gun-pipe", defId: "enemy_conduit", x: 0, y: 2, rotation: 0 },
    { instanceId: "l08-gun-cannon", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
