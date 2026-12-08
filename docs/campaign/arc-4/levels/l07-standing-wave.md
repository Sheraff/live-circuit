# L07 — Standing Wave

> **Arc 4 · Level 07** · `Intro` · **Board:** 5×4 (S+) · **Mana:** 4 · **HP:** You 18 vs. Rival 19 · **Rival:** *Hailstorm*

![L07 Standing Wave](./l07-standing-wave.png)

## Concept Taught ("Aha!")
> *"Unused shield comes back. Loop it, and my shield waits for the hit."*

Pays off Arc 3 L10 & Arc 4 L06's `enemy_overflow_core` tease by putting **Overflow Core** (`3M`) in your hands inside a multi-job 5×4 contraption. Two engine truths define the puzzle: (1) starting shield decays in Step 1 before `Overflow Core` reads Step 6 (`shieldGained - damageBlocked`), so you must wire a **real seed** (`Heavy Core → Aegis Clamp`) to kick-start the wave; and (2) while ice *holds* an already-staged orb on `Overflow Core`, freezing an *empty* `Overflow Core` when unused shield returns suppresses its emission (`reactive_suppressed`, `❄⊘N`) and breaks the wave — so you must run your Standing Wave in a safe column or behind `Armor Block` while fusing your two right-side locked **Pulse Cores** (`(3, 3)` and `(4, 2)`) through `Combiner` to clear Hailstorm's continuous Shield Wall.

## Rival Machine & Teaser
- **Hailstorm** (static, 5×4, 100% honest earlier/Arc 4 `rivalTwin` hardware ONLY — NO `enemy_overflow_core` spoiler, zero clashes/spills):
  - **Continuous Shield Wall:** Even Wall (`Pulse (0,0) → Barrier (1,0)`) raises **`⛨ 2` on even ticks** (`2, 4, 6, 8…`), while Odd Wall (`Pulse (4,0) → +2 Adder (4,1) → Barrier (4,2)`) raises **`⛨ 4` on odd ticks** (`3, 5, 7, 9…`), soaking raw `2`-dmg shots every tick.
  - **Center Cryo (`x=2`):** `Heavy (2,1) → Conduit (2,2) → Cryo Rail (2,3)` fires on **`3, 6, 9, 12, 15, 18…`**, freezing column 2 on every seed tick (`4, 7, 10, 13, 16, 19…`).
  - **Left Staggered Strikes (`x=0..1`):** `Pulse (0,1) → Alternator (0,2)` sends `2` dmg via `(0,3)` on `3, 7, 11, 15…` and `2` dmg via `Capacitor (1,2) → Cannon (1,3)` on `8, 12, 16, 20…`.
  - **Right Heavy (`x=2..3`):** `Heavy (2,0) → Capacitor (3,0) → Momentum (3,1, +1=4) → Capacitor (3,2) → Cannon (3,3)` hits for **`4` dmg on `9, 12, 15, 18, 21…`** (`t ≡ 0 mod 3`, missing both `Heavy → Clamp` and `Heavy → Booster → Clamp`), leaving quiet gaps on ticks `4, 5, 6, 10` before heavy volleys arrive.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (9 cards — zero pipe filler, `4M`/turn; every card passes strict single-card deletion):** `Overflow Core` (`3M`), `Aegis Clamp` ×2 (`2M`), `Rail Cannon` ×2 (`2M`), `Combiner` (`2M`), `Booster Coil` (`2M`), `Splitter` (`2M`), `Armor Block` (`1M`).
- **Celebrated Win 1 — Armored Growing Standing Wall (Hint 3 literal):** `Combiner (3, 2) → Rail Cannon (3, 1)` + `Armor Block (2, 0)` + `Heavy (0, 3) → Aegis Clamp (0, 2)` + `Overflow Core (2, 3) → Booster Coil (2, 2) → Aegis Clamp (2, 1)` (growing shield up to `⛨ 14`) → **Victory on tick 22 with 11/18 HP** (`0` clashes). Building the loop in safe column `x=1` without `Armor Block` also wins on **tick 22 (`11/18 HP`)**.
- **Celebrated Win 2 — "Insurance That Pays Out" (NO `Booster Coil`):** `Overflow → Splitter → Aegis Clamp + Rail Cannon` paired with `Combiner → Rail Cannon` → **Victory on tick 16 with 2/18 HP** (`0` clashes).
- **Celebrated Win 3 — Pure Standing Wave (NO `Splitter`):** `Heavy → Booster → Clamp` + `Overflow → Clamp` + `Combiner → Cannon` → **Victory on tick 22 with 10/18 HP** (in armored col 2 or safe col 1).

## Playtest & Anti-Cheese Verification (`17/17` Vitest tests)
- **Non-Overflow & unseeded shortcuts closed:** Passive play dies on **tick 12**; plain cadence clamps (even/odd/boosted/Heavy-only), no-Overflow `Heavy → Booster → Clamp/Cannon + Combiner → Cannon` builds, defense-only Standing Waves, weak raw-Pulse finishers, and unseeded Overflow loops (`0` orbs emitted) all lose cleanly.
- **Cryo suppression, anti-dump, & strict card utility verified:** Unarmored empty `Overflow Core` in column 2 triggers `reactive_suppressed` (`❄⊘N`) and loses; dumping all 9 Bin cards loses across all dump strategies; deleting any single non-pipe card turns victory into defeat.
