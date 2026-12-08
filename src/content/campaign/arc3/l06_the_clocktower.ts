import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 6 — THE CLOCKTOWER ★ (Mid-Arc Open, M 5×5, target 18–26 ticks; wins on tick 23).
 *
 * Aha: "I can read the clock and set my own."
 *
 * First open "breathe and build" yard in Arc 3: a clean 100% open 5×5 board (zero blocked cells),
 * two UNLOCKED Pulse Cores at `(1, 4)` and `(3, 4)`, 4 mana a turn, and a curated pure-timing Arc 3
 * Bin featuring the brand-new `Fuse Cannon` weld (`Capacitor` welded straight into `Rail Cannon`),
 * generous basic pipes (`3 × Straight Pipe`, `2 × Elbow Pipe`), plus `Echo Frame`, `Crossover`, and
 * `Portal` as optional echo-merging, compact-routing, and re-phasing tools. Zero `Sync Gate`
 * (trimmed — all three cores share cadence 2, so it conflicts with the 4-tick counterpunch beat; it
 * shines in L09 and L10 instead), zero `Booster Coil` (prevents a static 1-core `Booster → Cap`
 * `⛨ 8` skip), zero compounding engines (`Shuttle 2×`, Momentum, `Combiner`, `Skim Pipe`), zero
 * `Resonator` / `Tuning Fork`, zero Cryo or Armor, and exactly ONE `Portal Out`.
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
 *   - **Defensive Banking (`⛨ 8` on `t ≡ 0 mod 4`):** feed two `Pulse Core`s into `Capacitor` →
 *     2 transit tiles → `Aegis Clamp` (`L = 2`) to raise **`⛨ 8` on every chime beat
 *     (`8, 12, 16, 20`)**.
 *   - **Volley Timing (`4` on `t ≡ 3 mod 4`):** time `Fuse Cannon` (or `Capacitor → Rail Cannon`)
 *     at `L = 1` to fire **`4` into the open `t ≡ 3 mod 4` gaps (`7, 11, 15, 19, 23`)**. Every
 *     counterpunch (`4`) lands 1 tick later on **`t ≡ 0 mod 4` (`8, 12, 16, 20`)** — stacking with
 *     the `4`-Chime (`4 + 4 = 8`) directly into your banked `⛨ 8` shield for **0 HP lost**!
 *   - **Why wrong beats & naive spam lose (HP 10 vs 20, 4 mana/turn):**
 *     - Passive play dies on tick 12; unshielded 3-core rush dies on tick 8.
 *     - Naive every-odd-tick spam (`2` on `3, 5, 7, 9 …`) dies to unshielded `2`-counterpunches on
 *       `10, 14, 18` (tick 18 against banked `⛨ 8`, tick 12 against unbanked `⛨ 2`, and even
 *       early-Clamp-swap naive spam dies on tick 22).
 *     - Off-beat `t ≡ 1` `Fuse Cannon` fires on `9, 13`, triggering unshielded `4`-counterpunches
 *       on `10, 14` → defeat on tick 14! Even-tick volleys bounce off the `⛨ 4` Shutter for `0`
 *       damage forever.
 *     - Relaxed `10 vs 20` HP gives main winning lines a generous **`6/10 HP` (60%)** margin and
 *       snappy **23-tick** finish (instead of squeezing HP down to `8 vs 24` solely to block
 *       multi-turn live Elbow-intercept micro cash-outs).
 *
 * Verified winning archetypes (all 23–27 ticks, 4–6/10 HP):
 *   1. **STRAIGHT PIPES + FUSE CANNON (static & Hint 3 literal, 12 mana, 1 rotation total):**
 *      `Core B (3,4)` & `Bin Core (2,3, rot 1)` → `Capacitor (3,3)` → `Pipe (3,2)` → `Pipe (3,1)` →
 *      `Clamp (3,0)` (`⛨ 8` on `8, 12, 16, 20`); `Core A (1,4)` → `Pipe (1,3)` → `Fuse Cannon
 *      (1,2)/(1,1)` (`4` on `7, 11, 15, 19, 23`). Wins on **tick 23, 6/10 HP**.
 *   2. **COMPACT 2-LANE CROSSOVER + FUSE CANNON (11 mana, simultaneous 2-lane weave):**
 *      `Core B (3,4)` & `Bin Core (4,3, rot 3)` → `Capacitor (3,3, rot 3)` → `Pipe (2,3, rot 3)` →
 *      `Crossover (1,3, rot 3)` → `Clamp (0,3, rot 3)`; `Core A (1,4)` → `Crossover (1,3, rot 3)` →
 *      `Fuse Cannon (1,2)/(1,1)`. Both Crossover lanes overlap on `7, 11, 15, 19, 23`. Wins on
 *      **tick 23, 6/10 HP**.
 *   3A. **PORTAL RE-PHASE + FUSE CANNON (NO Crossover):**
 *       Col-1 banked `⛨ 8` + `Core B (3,4) → P-IN (3,3) ⟹ P-OUT (2,1, rot 1) → Fuse Cannon
 *       (3,1)/(3,0)` (`10+` warps). Wins on **tick 23, 6/10 HP**.
 *   3B. **NO FUSE CANNON — PORTAL + `Cap #2 → Rail Cannon`:**
 *       Col-1 banked `⛨ 8` + `Core B (3,4) → P-IN (3,3) ⟹ P-OUT (2,1, rot 1) → Cap #2 (3,1) → Rail
 *       Cannon (3,0)`. Wins on **tick 23, 6/10 HP**.
 *   4. **ADAPTIVE 1–2-EDIT RETUNES:**
 *      - **4A (Spam → `Fuse Cannon`):** swap `Rail Cannon (1,3)` for `Pipe + Fuse Cannon` in ONE
 *        4-mana turn on turns 3, 6, 7 (`6/10 HP`) or turns 10, 11 (`4/10 HP`) → **tick 23**.
 *      - **4B (1-Edit Re-Phase):** swap off-beat `Cap #2 (1,3)` → `Pipe (1,3)` (1 mana) on turn 3
 *        (**tick 23, 6/10 HP**) or turn 6 (**tick 27, 6/10 HP**).
 *      - **4C (No-Fuse Portal Retune):** swap `Rail Cannon (3,3)` for `Portal In/Out + Cap #2` on
 *        turn 6 + `Rail Cannon (3,0)` on turn 7 → **tick 23, 6/10 HP**.
 *   5. **ECHO FRAME SIBLING LINES (`wrapper_echo` + `+IN` echo-merge onto the 4-tick beat):**
 *      - **5A (Static `Echo Frame` Defense):** `Core B (3,4) → Echo Frame (3,3)` wrapping `Pipe (3,2)`
 *        merges returning `2`-echoes into `4`-orbs on `8, 12, 16, 20, 24`, feeding `Capacitor (3,0)`
 *        alongside `Bin Core (4,0)` to raise `⛨ 4` on tick 8 and `⛨ 8` on `12, 16, 20, 24`; `Core A`
 *        routes `L = 3` into `Fuse Cannon` (`4` on `11, 15, 19, 23, 27`). Wins on **tick 27, 6/10 HP**
 *        (deleting ONLY `echo_frame` flips Victory → literal Defeat on tick 16).
 *      - **5B (Static `Echo Frame` Offense — NO `Fuse Cannon`, NO 2nd `Capacitor`, NO `Portal`):**
 *        Col-3 banked `⛨ 8` + `Core A (1,4) → Echo Frame (1,3)` wrapping `Pipe (1,2)` → `Elbow (1,0)` →
 *        `Elbow (0,0)` → `Crossover (0,1)` → `Rail Cannon (0,2)` (`4` on `11, 15, 19, 23, 27`). Wins on
 *        **tick 27, 6/10 HP**.
 *      - **5C (Adaptive `Echo Frame` Defense — tick 23):** Turn-1 early `Rail Cannon (1,3)` chip (`2`
 *        on t3 & t5) + `Echo Frame` banked `⛨ 8` defense + Turn-6 Shift swap to `Crossover + Fuse
 *        Cannon` (`4` on `11, 15, 19, 23`). Wins on **tick 23, 6/10 HP** (deleting ONLY `echo_frame`
 *        flips Victory → literal Defeat on tick 16).
 */

export const CLOCKTOWER_SHIFT_TURN = 6;

const SHIFT_ANNOUNCEMENT =
  "The Clocktower bolts on a Retaliation Core — every hit returns down its center lane on the very next tick. Time your volleys onto your shield beat!";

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
    "Read The Clocktower's watchface first: its left Fuse Cannon chimes for 4 every fourth tick (4, 8, 12, 16…) while its right Shutter raises ⛨ 4 on every even tick starting on tick 4 and opens on every odd tick. On turn 6 it bolts a Retaliation Core into the middle lane that returns every HP it loses on the very next tick.",
    "You have no Booster Coil here, so one core can't block both the 4-chime and a counterpunch. Bank TWO Pulse Cores into one Capacitor → 2 tiles → Aegis Clamp to raise ⛨ 8 on the chime beat (8, 12, 16, 20…). Then time your third core's Fuse Cannon (or Capacitor → Rail Cannon) with 1 tile of travel so your 4-volleys land on ticks 7, 11, 15, 19 and 23 — sending every 4-counterpunch straight onto your ⛨ 8 shield! Crossover, Portal, and Echo Frame are also in the Bin if you want to weave compact crossings, re-phase lanes across the yard, or merge returning echoes into 4-orbs on the 4-tick beat.",
    "Turn 1 (4 mana): place the Bin's Pulse Core one tile left of the cell above your right starter core (rotated once clockwise to face right), and place a Capacitor directly above your right starter core so both cores feed its bottom and left inputs. Turn 2 (4 mana): place two Straight Pipes straight ahead above that Capacitor and cap them with Aegis Clamp on the front row — raising ⛨ 8 on ticks 8, 12, 16 and 20. Turn 3 (4 mana): place a Straight Pipe directly above your left starter core and Fuse Cannon right above that pipe. Your 4-volleys land in the open gaps on ticks 7, 11, 15, 19 and 23, every counterpunch stacks into your ⛨ 8 shield on 8, 12, 16 and 20, and you win on tick 23 with 6/10 HP.",
  ],
  description:
    "An open 5×5 yard, two unlocked Pulse Cores, and your new Fuse Cannon weld. The Clocktower chimes for 4 every fourth tick (4, 8, 12, 16…) and closes a ⛨ 4 Shutter on every even tick starting on tick 4, leaving odd ticks wide open. On turn 6, it bolts a Retaliation Core into its center lane — returning every HP it loses on the very next tick. Bank a ⛨ 8 shield on the chime beat and time your 4-volleys onto ticks 7, 11, 15, 19, 23 so every counterpunch lands directly on your shield.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 10,
  enemyMaxHp: 20,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a3l06-core-left", defId: "pulse_core", x: 1, y: 4, rotation: 0 },
    { instanceId: "a3l06-core-right", defId: "pulse_core", x: 3, y: 4, rotation: 0 },
  ],
  playerTrayDefIds: [
    "fuse_cannon",
    "echo_frame",
    "capacitor",
    "capacitor",
    "portal_in",
    "portal_out",
    "crossover_bridge",
    "pulse_core",
    "rail_cannon",
    "aegis_clamp",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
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
