import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 4 · LEVEL 5 — RETURN FIRE (Veteran Intro, M 5×5; wins on tick 17).
 *
 * Aha: "Block the chip, take the Hammer, bank the pain, return it through the gap."
 * Payoff: Arc 3 L6 ★ *The Clocktower* teased `enemy_retaliation_core`; now `Retaliation Core`
 * (`retaliation_core`) is in the player's hands inside a real two-job contraption.
 *
 * Player board (5×5, flows North, y=0 = front row facing The Brawler). One locked Pulse Core on
 * the far-left back row (emits a 2-orb on ticks 2, 4, 6, 8 …):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3    .     .     .     .     .
 *   y=4   PLS    .     .     .     .      PLS = Pulse Core (locked, rot 0 → out N): 2 every 2t
 *
 * Lean Parts Bin (7 cards, 6 non-pipe + 1 Elbow Pipe, 4 mana/turn = crisp 3-turn curve):
 *   Retaliation Core (3), Capacitor (2), Rail Cannon (2), Aegis Clamp (2), Booster Coil (2),
 *   Armor Block (1), Elbow Pipe (1).
 *   - Every non-pipe Bin card earns its slot across verified wins (zero dead cards).
 *   - Job 1 (Partial Shield): `Pulse Core → Booster Coil → Aegis Clamp` raises ⛨ 4 on EVERY even
 *     tick (4, 6, 8, 10 …), blocking 100% of The Brawler's 4-dmg side chip while leaving ⛨ 0 on
 *     odd Hammer ticks (5, 9, 13, 17) so the full 6-dmg Hammer pierces into `Retaliation Core`.
 *     Skipping `Booster Coil` (`Pulse → Elbow → Clamp`) leaks 2 chip every even tick, tripping
 *     `Retaliation Core` early and dying before a second gap volley; skipping `Aegis Clamp` bleeds
 *     out on tick 12; over-shielding the Hammer beat starves `Retaliation Core`.
 *   - Job 2 (Safe or Armored Return): place `Retaliation Core → Capacitor → Rail Cannon` either
 *     behind `Armor Block` at `(2,0)` in the Cryo center column OR in a safe flank column (`x=1`,
 *     `x=3`, or `x=4`). Unarmored `Retaliation Core` in col 2 is frozen on every Hammer beat
 *     (`reactive_suppressed`, ❄⊘6) and deals 0 damage; raw `Retaliation → Cannon` or pipe-delayed
 *     returns bounce off the Shutter; stealing `Booster Coil` into `Retaliation → Booster →
 *     Capacitor → Cannon` starts its fuse on the tick-5 Hammer and dumps into the ⛨ 16 tick-10
 *     Even Shutter for 0 damage, losing cleanly.
 *
 * Rival — *The Brawler* (static, 5×5, flows South, y=4 = front row; 100% honest `rivalTwin`
 * hardware ONLY, zero clashes, zero spills; recalls `enemy_fuse_cannon` from Arc 3):
 *
 *        x=0     x=1     x=2     x=3     x=4
 *   y=0  PLS      .      PLS     PLS ▶   ELB ▼    Col 0–1: Even Shutter (⛨ 16 on 6, 8, 10, 12 …)
 *   y=1   2×     PLS     ELB ▶   CAP      +2      Col 1–2: Fuse Cannon Hammer (6 dmg on 5, 9, 13, 17 …)
 *   y=2   2×    F-CAP ◀  ROT ◀    2×     PIPE              + Center Cryo (col 2 on 4, 8, 12, 16 …)
 *   y=3   2×    F-DMG    SLW     SHD     PIPE     Col 2–3: Odd-3 Shutter (⛨ 8 on 7, 11, 15, 19 …)
 *   y=4  ELB ▶   SHD      .       .      DMG      Col 4:   Side Chip (4 dmg on 6, 8, 10, 12 …)
 *
 *   Exact output from tick 5 onward (period 4):
 *     - `t ≡ 1 mod 4` (**5, 9, 13, 17, 21 …**): **⛨ 0 Shutter GAP** + **6-dmg Hammer** + col 2 FROZEN
 *     - `t ≡ 2 mod 4` (**6, 10, 14, 18 …**):    **⛨ 16 Even Shutter** + **4-dmg Side Chip**
 *     - `t ≡ 3 mod 4` (**7, 11, 15, 19 …**):    **⛨ 8 Odd-3 Shutter**
 *     - `t ≡ 0 mod 4` (**8, 12, 16, 20 …**):    **⛨ 16 Even Shutter** + **4-dmg Side Chip** + **Cryo beam (col 2, starts tick 4)**
 */
export const ARC4_L05_RETURN_FIRE: EncounterDefinition = {
  id: "arc4-05-return-fire",
  name: "Return Fire",
  subtitle: "Block the chip, bank the blow",
  difficulty: 2,
  arcId: "arc-4",
  levelIndex: 5,
  levelKind: "intro",
  hints: [
    "Watch The Brawler for six ticks, then rewind: its far-right Cannon chips you for 4 damage on every even tick starting on tick 6, its Fuse Cannon Hammer swings for 6 every fourth tick starting on tick 5, and its Cryo Rail shoots straight down the center column right before each Hammer so any unarmored tile there freezes on the Hammer beat. Its Shutter wall (⛨ 16 on even ticks, ⛨ 8 on off-beat odd ticks) stays up on every tick from tick 6 onward except the exact beat the Hammer swings.",
    "Your rig has two jobs at once. First, route your locked Pulse Core through the Booster Coil into the Aegis Clamp so you raise ⛨ 4 on every even tick — blocking all side chip while deliberately leaving your shield down on the Hammer beat so the full 6-damage blow pierces. Second, keep your Retaliation Core out of the Cryo column (or put the Armor Block at the front of the center column to stop the beam), then feed the Retaliation Core's 6-orb through the Capacitor into the Rail Cannon so the Capacitor's 3-tick delay drops every return squarely into the next open Shutter gap.",
    "Turn 1: place the Booster Coil directly in front of your locked Pulse Core and the Aegis Clamp directly in front of the Booster Coil, both pointing toward the divider — this blocks every 4-damage even-tick chip. Turn 2: place the Armor Block on the front row of the center column facing The Brawler's Cryo Rail, and place the Retaliation Core on the back row of that same center column pointing toward the divider. Turn 3: place the Capacitor directly in front of the Retaliation Core and the Rail Cannon directly in front of the Capacitor, both pointing toward the divider. (Alternatively, skip the Armor Block and build the Retaliation Core, Capacitor, and Rail Cannon stacked straight up any safe non-Cryo column.) Three banked 6-damage returns land through the Shutter gaps and win on tick 17.",
  ],
  description:
    "The Brawler batters you on two clocks: a 4-damage side Cannon chips every even tick, while a 6-damage Fuse Cannon Hammer swings every fourth tick on the one beat its Shutter drops — right as a Cryo Rail freezes the center column. Build a partial shield to eat the even-tick chip while letting the Hammer pierce, protect your Retaliation Core from the Cryo lane, and bank each blow through a Capacitor straight back through the Shutter gap.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 28,
  enemyMaxHp: 18,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a4l05-pulse-starter", defId: "pulse_core", x: 0, y: 4, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "retaliation_core",
    "capacitor",
    "rail_cannon",
    "aegis_clamp",
    "booster_coil",
    "armor_block",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Col 0–1 — Even Shutter: 2 → 2× → 2× → 2× → Elbow → Aegis Clamp raises ⛨ 16 on even ticks 6, 8, 10, 12, 14, 16, 18…
    { instanceId: "a4l05-br-even-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "a4l05-br-even-mul1", defId: "enemy_multiplier", x: 0, y: 1, rotation: 0 },
    { instanceId: "a4l05-br-even-mul2", defId: "enemy_multiplier", x: 0, y: 2, rotation: 0 },
    { instanceId: "a4l05-br-even-mul3", defId: "enemy_multiplier", x: 0, y: 3, rotation: 0 },
    { instanceId: "a4l05-br-even-elb", defId: "enemy_elbow", x: 0, y: 4, rotation: 0, flipped: true },
    { instanceId: "a4l05-br-even-wall", defId: "enemy_barrier", x: 1, y: 4, rotation: 3 },

    // Col 1 & (2,2)-(2,3) — Fuse Cannon Hammer (6 dmg on 5, 9, 13, 17…) + Center Cryo (fires 4, 8, 12, 16…).
    // Rotary Core at (2,2) (rot 1, flipped → outputs [W, S]) sends 2 West into Fuse Cannon on 2, 6, 10, 14…
    // and 2 South into Cryo Rail on 4, 8, 12, 16…, freezing col 2 on every Hammer tick (5, 9, 13, 17…).
    { instanceId: "a4l05-br-hammer-core", defId: "enemy_emitter", x: 1, y: 1, rotation: 0 },
    { instanceId: "a4l05-br-fuse-cannon", defId: "enemy_fuse_cannon", x: 1, y: 2, rotation: 0 },
    { instanceId: "a4l05-br-rotary", defId: "enemy_rotary_core", x: 2, y: 2, rotation: 1, flipped: true },
    { instanceId: "a4l05-br-cryo", defId: "enemy_cryo", x: 2, y: 3, rotation: 0 },

    // Col 2–3 — Odd-3 Shutter: Pulse → Elbow (N→E) → Capacitor (releases 4 on 5, 9, 13, 17…) → 2× → Aegis Clamp
    // raises ⛨ 8 on ticks 7, 11, 15, 19…
    { instanceId: "a4l05-br-odd-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a4l05-br-odd-elb", defId: "enemy_elbow", x: 2, y: 1, rotation: 0, flipped: true },
    { instanceId: "a4l05-br-odd-cap", defId: "enemy_capacitor", x: 3, y: 1, rotation: 0, flipped: true },
    { instanceId: "a4l05-br-odd-mul", defId: "enemy_multiplier", x: 3, y: 2, rotation: 0 },
    { instanceId: "a4l05-br-odd-wall", defId: "enemy_barrier", x: 3, y: 3, rotation: 0 },

    // Col 4 — Side Chip: Pulse (3,0) → Elbow (4,0) → +2 Booster (4,1) → Conduit ×2 (4,2–4,3) → Cannon (4,4)
    // deals 4 dmg on even ticks starting on tick 6 (6, 8, 10, 12, 14, 16, 18…).
    { instanceId: "a4l05-br-chip-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 3 },
    { instanceId: "a4l05-br-chip-elb", defId: "enemy_elbow", x: 4, y: 0, rotation: 3 },
    { instanceId: "a4l05-br-chip-add", defId: "enemy_adder", x: 4, y: 1, rotation: 0 },
    { instanceId: "a4l05-br-chip-pipe1", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l05-br-chip-pipe2", defId: "enemy_conduit", x: 4, y: 3, rotation: 0 },
    { instanceId: "a4l05-br-chip-gun", defId: "enemy_cannon", x: 4, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
