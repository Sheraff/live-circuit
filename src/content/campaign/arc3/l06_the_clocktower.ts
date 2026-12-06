import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 6 — THE CLOCKTOWER ★ (Mid-Arc Open, M 5×5, target 18–28 ticks).
 *
 * Aha: "I can read the clock and set my own."
 *
 * First open "breathe and build" yard in Arc 3: a clean 5×5 board with zero blocked cells, two
 * UNLOCKED Pulse Cores, 4 mana a turn, and a curated pure-timing Arc 3 Bin of L1–L5 primitives
 * plus the brand-new `Fuse Cannon` weld (`Capacitor` welded straight into `Rail Cannon`).
 * Zero `Booster Coil` (so no rotatable damage/shield-amp micro exists!), zero Arc 2 compounding
 * engines (`Shuttle 2×`, `Echo Frame`, Momentum, `Combiner`, `Skim Pipe`), zero `Resonator` /
 * `Tuning Fork`, zero Cryo or Armor, and exactly ONE `Portal Out`.
 *
 * Player board (5×5, flows North, y=0 = front row facing the rival):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3    .     .     .     .     .
 *   y=4    .    PLS    .    PLS    .      Two UNLOCKED Pulse Cores (2 every 2t: 2, 4, 6 …)
 *
 * Rival — *The Clocktower* (5×5, flows South, y=4 = front row; 100% honest `rivalTwin` hardware):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0  PLS    .     .     .    PLS      Col 0: Fuse Cannon Chime (4 on 4, 8, 12, 16, 20, 24 …)
 *   y=1  PIPE*  .     .     .    +2       Col 4: Even-tick Shutter (⛨ 4 on 4, 6, 8, 10 …)
 *   y=2  [CAP]  .   [RET]   .    PIPE     Col 2: Turn-6 Shift bolts [RET (2,2) → DMG (2,3)]
 *   y=3  [DMG]  .   [DMG]   .    SHD
 *   y=4   .     .     .     .     .
 *
 * PHASE 1 — CHIME & SHUTTER (ticks 1–5):
 *   - **3 grace ticks (`1, 2, 3`).**
 *   - **West Chime (Steady Strike):** `PLS (0,0) → PIPE* (0,1, pre-loaded 2) → enemy_fuse_cannon
 *     (0,2)/(0,3)` chimes for **`4` damage every 4th tick: 4, 8, 12, 16, 20, 24, 28** (`t ≡ 0 mod 4`).
 *   - **East Shutter:** `PLS (4,0) → +2 (4,1) → PIPE (4,2) → SHD (4,3)` holds a solid **`⛨ 4`
 *     Shutter on EVERY even tick from tick 4** (`4, 6, 8, 10 …`), leaving **wide-open `⛨ 0`
 *     gaps on ALL odd ticks** (`1, 3, 5, 7, 9, 11 …`).
 *
 * THE SHIFT (turn 6, telegraphed on the Time Spine's `+3` slot from turn 3; ZERO removals):
 *   - *The Clocktower* bolts a real **`enemy_retaliation_core`** (Arc 4 tease!) into the open
 *     center column: `RET (2,2) → DMG (2,3)` (`k = 0`, counterpunch lands on tick **`t + 1`**).
 *   - From tick 6 onward, every tick *The Clocktower* loses `D` HP (`t`), a `D`-orb steps straight
 *     into `DMG (2,3)` and hits the player on tick **`t + 1`**.
 *
 * THE CLOCKWORK TWIST — *you choose when the counterpunch lands*:
 *   - **Defensive Banking (`⛨ 8` on `t ≡ 0 mod 4`):** feed two `Pulse Core`s (`Core B` + the Bin's
 *     `Pulse Core`) into `Capacitor` (`S` & `W` inputs) → 2 tiles → `Aegis Clamp` to raise **`⛨ 8`
 *     on every chime beat (`8, 12, 16, 20, 24`)**.
 *   - **Volley Timing (`4` on `t ≡ 3 mod 4`):** time `Fuse Cannon` (or `Capacitor → Rail Cannon`)
 *     to fire **`4` into the open `t ≡ 3 mod 4` gaps (`7, 11, 15, 19, 23`)**. Every counterpunch
 *     (`4`) lands 1 tick later on **`t ≡ 0 mod 4` (`8, 12, 16, 20`)** — stacking with the `4`-Chime
 *     (`4 + 4 = 8`) directly into your banked `⛨ 8` shield for **0 HP lost**!
 *   - **Why wrong beats & naive spam lose:**
 *     - Hitting `4` on `t ≡ 1 mod 4` (`9, 13, 17 …`) sends a `4`-counterpunch onto unshielded
 *       `t ≡ 2 mod 4` (`10, 14, 18 …`), killing you on tick 10!
 *     - Hitting `4` on even ticks (`6, 10, 14 …`) bounces harmlessly off the `⛨ 4` Shutter!
 *     - Naive every-odd-tick spam (`Pulse → Rail Cannon` on `3, 5, 7, 9, 11, 13 …`) triggers
 *       unshielded `2`-counterpunches on `10, 14`, killing you on tick 14 (and even skipping tick
 *       13 to swap `Rail Cannon` into the `⛨ 8` lane on Turn 16 hits the `⛨ 4` even-tick Shutter
 *       for only `4` net damage, losing on tick 16 with *The Clocktower* standing!).
 *
 * HP 8 vs 24, 4 mana/turn. Verified winning archetypes (all 23–27 ticks, inside 18–28t):
 *   1. **FUSE CANNON + BANKED `⛨ 8` (static & Hint 3 literal):**
 *      `Core A (1,4) → Crossover (1,3) → Fuse Cannon (1,2)/(1,1)` hits `4` on `7, 11, 15, 19, 23, 27`;
 *      `Core B (3,4)` & `Bin Core (2,3, rot 1)` → `Capacitor (3,3)` → `Pipe (3,2)` → `Elbow (3,1, S→E)`
 *      → `Clamp (4,1, rot 1)` raises `⛨ 8` on `8, 12, 16, 20, 24`. Wins on **tick 27, 4/8 HP**.
 *   2. **NO `Fuse Cannon` — `Portal` Re-Phased `Capacitor → Rail Cannon` + Banked `⛨ 8` (static):**
 *      `Core A (1,4) → Portal In (1,3) → Portal Out (0,2) → Capacitor (0,1) → Rail Cannon (0,0)`
 *      hits `4` on `7, 11, 15, 19, 23, 27` without touching `Fuse Cannon`. Wins on **tick 27, 4/8 HP**.
 *   3. **NO `Fuse Cannon` — `Sync Gate` + `Portal` + `Crossover` Lockstep Build (static):**
 *      `Core A` & `Core B` latch through `Sync Gate (2,3)-(3,3)` into `Capacitor (3,1) → Clamp (3,0)`
 *      via `Pipe` and `Portal In/Out` for `⛨ 8` on `8, 12, 16, 20, 24`, while `Bin Core` fires through
 *      `Crossover → Capacitor #2 → Rail Cannon` on `7, 11, 15, 19, 23, 27`. Wins on **tick 27, 4/8 HP**.
 *   4. **ADAPTIVE 1–2-EDIT RETUNES:**
 *      - **4A (Spam → `Fuse Cannon`):** start with Phase 1 `Core A → Rail Cannon` + banked `⛨ 8`,
 *        then in ONE 4-mana turn (turns 3, 6, 7 — or even turns 10–11 after taking 1 off-beat
 *        counterpunch!) swap `Rail Cannon` for `Crossover + Fuse Cannon` → wins on **tick 27, 2–4/8 HP**.
 *      - **4B (1-Edit Re-Phase):** start with off-beat `t ≡ 1` `Fuse Cannon` + banked `⛨ 8`, then
 *        swap `Capacitor #2 (1,3)` → `Crossover (1,3)` (1 mana) onto `t ≡ 3` → wins on **tick 27, 4/8 HP**.
 *      - **4C (No-Fuse Adaptive Retune):** start with Phase 1 spam + banked `⛨ 8`, then swap
 *        `Rail Cannon` for `Portal + Capacitor → Rail Cannon` on turns 6–7 → wins on **tick 27, 4/8 HP**.
 */

export const CLOCKTOWER_SHIFT_TURN = 6;

const SHIFT_ANNOUNCEMENT =
  "The Clocktower bolts on a Retaliation Core — every hit returns down column 3 on the very next tick. Time your volleys onto your shield beat!";

const shiftActions: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "a3l06-ct-retal-core", defId: "enemy_retaliation_core", x: 2, y: 2, rotation: 0 } },
  { type: "place_piece", piece: { instanceId: "a3l06-ct-retal-gun", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 } },
];

export const THE_CLOCKTOWER: EncounterDefinition = {
  id: "arc3-06-the-clocktower",
  name: "The Clocktower",
  subtitle: "Set your own clock",
  difficulty: 3,
  arcId: "arc-3",
  levelIndex: 6,
  levelKind: "mid",
  hints: [
    "Read The Clocktower's watchface first: its left Fuse Cannon chimes for 4 every fourth tick (4, 8, 12, 16…) while its right Shutter raises ⛨ 4 on every even tick starting on tick 4 and opens on every odd tick. Watch the Time Spine — on turn 6 it bolts a Retaliation Core into the middle column that returns every HP it loses on the very next tick.",
    "You have no Booster Coil here, so one core can't block both the 4-chime and a counterpunch. Bank TWO Pulse Cores (your right starter + the Bin's Pulse Core) into one Capacitor → 2 tiles → Aegis Clamp to raise ⛨ 8 on the chime beat (8, 12, 16, 20, 24…). Then time your left core's Fuse Cannon (or Capacitor → Rail Cannon) to fire 4 on ticks 7, 11, 15, 19, 23, 27 so every 4-counterpunch lands on 8, 12, 16, 20, 24 — right into your ⛨ 8 shield!",
    "Turn 1 (4 mana): place the Bin's Pulse Core directly left of the cell above your right starter core (rotated once clockwise to face east), and place a Capacitor directly above your right starter core so both cores feed its south and west inputs. Turn 2 (4 mana): place Straight Pipe above that Capacitor, Elbow Pipe above that turning east, and Aegis Clamp to the east of the Elbow (rotated once clockwise to accept from the west) — raising ⛨ 8 on ticks 8, 12, 16, 20 and 24. Turn 3 (4 mana): on your left Pulse Core, place Crossover directly above it and Fuse Cannon right above the Crossover. Your 4-volleys land in the open gaps on ticks 7, 11, 15, 19, 23 and 27, every counterpunch stacks into your ⛨ 8 shield on 8, 12, 16, 20 and 24, and you win on tick 27 with 4/8 HP.",
  ],
  description:
    "An open yard, two unlocked Pulse Cores, and your new Fuse Cannon weld. The Clocktower chimes for 4 every fourth tick (4, 8, 12, 16…) and closes a ⛨ 4 Shutter on every even tick starting on tick 4, leaving odd ticks wide open. On turn 6 (watch the Time Spine), it bolts a Retaliation Core into its central column — returning every HP it loses on the very next tick. Bank a ⛨ 8 shield on the chime beat and time your 4-volleys onto ticks 7, 11, 15, 19… so every counterpunch lands directly on your shield.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 8,
  enemyMaxHp: 24,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a3l06-core-left", defId: "pulse_core", x: 1, y: 4, rotation: 0 },
    { instanceId: "a3l06-core-right", defId: "pulse_core", x: 3, y: 4, rotation: 0 },
  ],
  playerTrayDefIds: [
    "fuse_cannon",
    "capacitor",
    "capacitor",
    "sync_gate",
    "portal_in",
    "portal_out",
    "crossover_bridge",
    "pulse_core",
    "rail_cannon",
    "aegis_clamp",
    "straight_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // West Chime (col 0): Pulse → pre-loaded Pipe → Fuse Cannon = 4 damage on 4, 8, 12, 16, 20, 24, 28 (3 grace ticks).
    { instanceId: "a3l06-ct-chime-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    {
      instanceId: "a3l06-ct-chime-pipe",
      defId: "enemy_conduit",
      x: 0,
      y: 1,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "a3l06-ct-chime-fuse", defId: "enemy_fuse_cannon", x: 0, y: 2, rotation: 0 },
    // East Shutter (col 4): Pulse → +2 → Pipe → Clamp = ⛨ 4 on EVERY even tick from tick 4 (4, 6, 8 …), open on ALL odd ticks.
    { instanceId: "a3l06-ct-shut-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a3l06-ct-shut-add", defId: "enemy_adder", x: 4, y: 1, rotation: 0 },
    { instanceId: "a3l06-ct-shut-pipe", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "a3l06-ct-shut-wall", defId: "enemy_barrier", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: shiftActions.map((action) => ({
    turn: CLOCKTOWER_SHIFT_TURN,
    announcement: SHIFT_ANNOUNCEMENT,
    action,
  })),
};
