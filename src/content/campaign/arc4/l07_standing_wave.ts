import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 4 · LEVEL 7 — STANDING WAVE (Veteran Intro, S+ 5×4; wins on ticks 16 / 22).
 *
 * Aha: "Unused shield comes back. Loop it, and my shield waits for the hit."
 * Payoff: Arc 3 L10 *Clockmaker* & Arc 4 L6 *Crossfire* teased `enemy_overflow_core`; now
 * `Overflow Core` (`overflow_core`) is in the player's hands inside a real multi-job contraption.
 *
 * Engine truths:
 *   1. Seed required: starting shield decays in Step 1 before `Overflow Core` reads Step 6
 *      (`shieldGained - damageBlocked`), so an unseeded `Overflow Core → Aegis Clamp` loop sits
 *      idle forever. The player must wire a real seed (`Heavy Core → Aegis Clamp`) that raises
 *      `⛨ 3` during ticks `4, 7, 10, 13, 16…`.
 *   2. Frozen `Overflow Core` precision: ice *holds* an already-staged orb on `Overflow Core`
 *      (resuming on thaw), whereas freezing an *empty* `Overflow Core` on a tick when unused shield
 *      returns suppresses its emission (`reactive_suppressed`, `❄⊘N`) and breaks a single-seed
 *      Standing Wave until re-seeded. Hailstorm's center `Cryo Rail` fires on ticks `3, 6, 9, 12,
 *      15, 18…`, freezing column 2 on every seed tick (`4, 7, 10, 13, 16, 19…`).
 *
 * Player board (5×4, flows North, y=0 = front row facing Hailstorm):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .    PLS ◀   (4,2) locked Pulse Core (rot 3 → out W)
 *   y=3   HVY    .     .    PLS    .      (0,3) locked Heavy Core (seed) · (3,3) locked Pulse Core (out N)
 *
 *   Both right-side locked Pulse Cores fire `2` into `(3,2)` on the exact same ticks (`3, 5, 7, 9…`),
 *   inviting `Combiner` at `(3,2)` (`4` every 2t) to punch through Hailstorm's continuous Shield Wall.
 *
 * Lean Parts Bin (9 cards — 0 pipe filler, 4 mana/turn; EVERY card passes strict single-card deletion!):
 *   `Overflow Core` (3M), `Aegis Clamp` ×2 (2M each), `Rail Cannon` ×2 (2M each), `Combiner` (2M),
 *   `Booster Coil` (2M), `Splitter` (2M), `Armor Block` (1M).
 *   - 4 mana/turn fields ONE coherent strategy cleanly, while attempting to smack down all 9 cards
 *     (even the greedy kitchen-sink `Splitter + Booster + Armor` dump!) loses cleanly.
 *   - Every non-Overflow build (including `Heavy → Booster → Clamp` + `Combiner → Cannon` AND
 *     `Heavy → Booster → Cannon` + `Combiner → Cannon`) loses cleanly because Hailstorm's heaviest
 *     strikes land on `t ≡ 0 (mod 3)` (`9, 12, 15, 18…`), missing BOTH `Heavy → Clamp` (`4, 7, 10…`)
 *     and `Heavy → Booster → Clamp` (`5, 8, 11…`)!
 *
 * Celebrated verified wins (ALL three positive HP, ALL zero player clashes):
 *   1. Hint-3 Growing Standing Wall (`Combiner → Cannon` + `Armor (2,0)` + `Heavy → Clamp` +
 *      `Overflow (2,3) → Booster (2,2) → Clamp (2,1)`): **Victory on tick 22 (`11/18` HP)**,
 *      growing shield up to `⛨ 14`. Safe-column sibling (`x=1`, no `Armor Block`) also wins on
 *      tick 22 with `11/18` HP.
 *   2. `Overflow → Splitter → Clamp + Cannon` ("insurance that pays out", paired with `Combiner → Cannon`,
 *      NO `Booster Coil`): **Victory on tick 16 (`2/18` HP)**.
 *   3. Pure Standing Wave (`Heavy → Booster → Clamp` + `Overflow → Clamp` + `Combiner → Cannon`,
 *      NO `Splitter`): **Victory on tick 22 (`10/18` HP)** in either armored col `x=2` or safe col `x=1`.
 *
 * Rival — *Hailstorm* (static, 5×4, flows South, y=3 = front row; 100% honest earlier/Arc 4
 * `rivalTwin` hardware ONLY — NO `enemy_overflow_core` spoiler, ZERO clashes, ZERO spills):
 *
 *        x=0     x=1     x=2     x=3     x=4
 *   y=0  PLS ▶   SHD     HVY ▶   CAP ▼   PLS      Even Wall (⛨ 2 on 2,4,6,8…): (0,0)→(1,0)
 *   y=1  PLS     .       HVY     MOM     +2       Odd Wall  (⛨ 4 on 3,5,7,9…): (4,0)→(4,1)→(4,2)
 *   y=2  ALT ▶   CAP     PIPE    CAP     SHD      Center Cryo (col 2 on 3,6,9,12,15,18…): (2,1)→(2,2)→(2,3)
 *   y=3  DMG     DMG     SLW     DMG     .        Left Strikes: 2 on 3,7,11,15…; 2 on 8,12,16,20…
 *                                                 Right Heavy:  4 on 9,12,15,18,21… (t ≡ 0 mod 3)
 *
 *   Exact hit schedule (spans both even & odd beats; quiet gaps on t4, t5, t6, t10):
 *     `t3: 2 · t4: — · t5: — · t6: — · t7: 2 · t8: 2 · t9: 4 · t10: — · t11: 2 · t12: 4+2 · t13: — · t14: — · t15: 4+2`
 */
export const ARC4_L07_STANDING_WAVE: EncounterDefinition = {
  id: "arc4-07-standing-wave",
  name: "Standing Wave",
  subtitle: "Shield that waits",
  difficulty: 2,
  arcId: "arc-4",
  levelIndex: 7,
  levelKind: "intro",
  hints: [
    "Run a few ticks and rewind to read Hailstorm's rig. Its barrier lanes hold a continuous Shield Wall every tick (⛨ 2 on even ticks, ⛨ 4 on odd ticks), so raw 2-damage shots bounce off completely. Its center Cryo Rail freezes the middle column every third tick, while its staggered cannons hit across both even and odd beats — leaving quiet gaps on ticks 4, 5, 6, and 10 before its heaviest strikes land off your starter Heavy Core's cadence.",
    "Wire three jobs together. First, place an Aegis Clamp directly in front of your locked Heavy Core on the far left to seed a real shield during the tick (starting shield decays before Overflow Core reads unused shield). Second, loop that unused shield through Overflow Core (directly into a second Aegis Clamp, via Booster Coil for a growing wall, or via Splitter to share with a Rail Cannon) in a safe column or behind your Armor Block in the middle column. Third, fuse your two right-side locked Pulse Cores in the Combiner into a Rail Cannon so your finisher punches through the even-tick Wall.",
    "Turn 1: place the Combiner where both right-side Pulse Cores meet, and a Rail Cannon in front of it. Turn 2: place the Armor Block at the front of the middle column facing Hailstorm's Cryo Rail, and the Overflow Core on the back row of that middle column pointing toward the divider. Turn 3: place one Aegis Clamp in front of your locked Heavy Core on the far left to seed the wave, and the Booster Coil in front of the Overflow Core. Turn 4: place your second Aegis Clamp in front of the Booster Coil — your growing Standing Wave carries your shield across every quiet gap to victory.",
  ],
  description:
    "Hailstorm holds a continuous Shield Wall that soaks weak shots, fires staggered strikes across both even and odd beats whose heaviest volleys miss plain Heavy Core cadences, and aims a Cryo Rail straight down the middle column right when your seed shield arrives. Wire a seed, loop unused shield through Overflow Core in a safe or armored column so your defense waits for each hit, and fuse a Wall-clearing finisher.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 18,
  enemyMaxHp: 19,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a4l07-seed-core", defId: "heavy_core", x: 0, y: 3, rotation: 0, locked: true },
    { instanceId: "a4l07-atk-core-a", defId: "pulse_core", x: 3, y: 3, rotation: 0, locked: true },
    { instanceId: "a4l07-atk-core-b", defId: "pulse_core", x: 4, y: 2, rotation: 3, locked: true },
  ],
  playerTrayDefIds: [
    "overflow_core",
    "aegis_clamp",
    "aegis_clamp",
    "rail_cannon",
    "rail_cannon",
    "combiner",
    "booster_coil",
    "splitter_wedge",
    "armor_block",
  ],
  enemyInitialPieces: [
    // Continuous Shield Wall (every tick from tick 2 onward):
    // Even Wall (⛨ 2 on 2, 4, 6, 8, 10…)
    { instanceId: "a4l07-hs-wall-e-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 3 },
    { instanceId: "a4l07-hs-wall-e-shd", defId: "enemy_barrier", x: 1, y: 0, rotation: 3 },
    // Odd Wall (⛨ 4 on 3, 5, 7, 9, 11… via honest Arc 1 twin enemy_adder: 2 + 2 = 4)
    { instanceId: "a4l07-hs-wall-o-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a4l07-hs-wall-o-add", defId: "enemy_adder", x: 4, y: 1, rotation: 0 },
    { instanceId: "a4l07-hs-wall-o-shd", defId: "enemy_barrier", x: 4, y: 2, rotation: 0 },

    // Center Cryo (fires down col 2 on ticks 3, 6, 9, 12, 15, 18… → freezes col 2 on seed ticks 4, 7, 10, 13, 16, 19…)
    { instanceId: "a4l07-hs-cryo-core", defId: "enemy_heavy_emitter", x: 2, y: 1, rotation: 0 },
    { instanceId: "a4l07-hs-cryo-pipe", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "a4l07-hs-cryo-beam", defId: "enemy_cryo", x: 2, y: 3, rotation: 0 },

    // Left Staggered Strikes: Emitter (0,1) → Alternator (0,2, S & E):
    //   - S branch → Cannon (0,3): 2 dmg on ticks 3, 7, 11, 15, 19…
    //   - E branch → Capacitor (1,2, in W, out S) → Cannon (1,3): 2 dmg on ticks 8, 12, 16, 20…
    { instanceId: "a4l07-hs-left-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "a4l07-hs-left-alt", defId: "enemy_alternator", x: 0, y: 2, rotation: 0, flipped: true },
    { instanceId: "a4l07-hs-left-dmg-s", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },
    { instanceId: "a4l07-hs-left-cap", defId: "enemy_capacitor", x: 1, y: 2, rotation: 0, flipped: true },
    { instanceId: "a4l07-hs-left-dmg-e", defId: "enemy_cannon", x: 1, y: 3, rotation: 0 },

    // Right Heavy Strike: Heavy (2,0, out E) → Cap (3,0, in W, out S) → Mom (3,1, +1=4) → Cap (3,2) → Cannon (3,3):
    //   - 4 dmg on ticks 9, 12, 15, 18, 21… (t ≡ 0 mod 3 — off BOTH Heavy→Clamp and Heavy→Booster→Clamp beats!)
    { instanceId: "a4l07-hs-right-core", defId: "enemy_heavy_emitter", x: 2, y: 0, rotation: 3 },
    { instanceId: "a4l07-hs-right-cap1", defId: "enemy_capacitor", x: 3, y: 0, rotation: 0, flipped: true },
    { instanceId: "a4l07-hs-right-mom", defId: "enemy_momentum_straight", x: 3, y: 1, rotation: 0 },
    { instanceId: "a4l07-hs-right-cap2", defId: "enemy_capacitor", x: 3, y: 2, rotation: 0 },
    { instanceId: "a4l07-hs-right-dmg", defId: "enemy_cannon", x: 3, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
