# L05 — Return Fire

> **Arc 4 · Level 05** · `Intro` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 28 vs. Rival 18 · **Rival:** *The Brawler*

![L05 Return Fire](./l05-return-fire.png)

## Concept Taught ("Aha!")
> *"Block the chip, take the Hammer, bank the pain, return it through the gap."*

Pays off Arc 3 L06 ★'s `enemy_retaliation_core` tease by putting **Retaliation Core** (`3M`) in the player's hands inside a real **two-job contraption** on a 5×5 board with one locked far-left **Pulse Core** at `(0, 4)`. First, wire a **partial shield** (`Pulse Core → Booster Coil → Aegis Clamp`) that raises `⛨ 4` on every even tick — blocking 100% of The Brawler's `4`-dmg side chip while deliberately leaving `⛨ 0` on odd Hammer beats (`5, 9, 13, 17`) so the full `6`-dmg Fuse Hammer pierces into `Retaliation Core`. Second, keep `Retaliation Core` out of the center Cryo beam (or guard it behind `Armor Block`) and route its `6`-orb through a **`Capacitor`** (`3`-tick fuse) into `Rail Cannon` so three banked `6`-dmg returns land squarely inside the `⛨ 0` Shutter gap (`9, 13, 17`).

## Rival Machine & Teaser
- **The Brawler** (static, 5×5, 100% honest `rivalTwin` hardware ONLY, zero clashes/spills, recalling Arc 3's `enemy_fuse_cannon`):
  - **Even Shutter (`x=0..1`):** `Pulse → 2× → 2× → 2× → Elbow → Barrier` raises **`⛨ 16` on every even tick** (`6, 8, 10, 12…`).
  - **Fuse Cannon Hammer + Center Cryo (`x=1..2`):** `Pulse (1,1)` + `Rotary Core (2,2)` feed `enemy_fuse_cannon (1,2–1,3)` for **`6` dmg on `5, 9, 13, 17…`**, while the Rotary Core's South port fires `enemy_cryo (2,3)` down column 2 on **`4, 8, 12, 16…`** — freezing any unarmored tile in column 2 on the exact Hammer beat (`reactive_suppressed`, `❄⊘6`).
  - **Odd-3 Shutter (`x=2..3`):** `Pulse → Elbow → Capacitor → 2× → Barrier` raises **`⛨ 8` on `7, 11, 15, 19…`**, leaving **ONLY `t ≡ 1 mod 4` (`5, 9, 13, 17…`)** at `⛨ 0` (Shutter gap).
  - **Side Chip (`x=3..4`):** `Pulse (3,0) → Elbow (4,0) → +2 Adder (4,1) → Conduit ×2 → Rail Cannon (4,4)` deals **`4` dmg on every even tick** starting tick 6 (`6, 8, 10, 12…`).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (7 cards, `4M`/turn — crisp 3-turn curve; every non-pipe card passes strict single-card deletion):** `Retaliation Core` (`3M`), `Capacitor` (`2M`), `Rail Cannon` (`2M`), `Aegis Clamp` (`2M`), `Booster Coil` (`2M`), `Armor Block` (`1M`), `Elbow Pipe` (`1M`).
- **Intended Armored Center Contraption (Hint 3 literal, 3 turns):**
  - **Turn 1 (`4M`):** `Booster Coil (0, 3) → Aegis Clamp (0, 2)` above the locked Pulse Core (`⛨ 4` on every even tick).
  - **Turn 2 (`4M`):** `Armor Block (2, 0)` at the front of column 2 + `Retaliation Core (2, 4)` at the back.
  - **Turn 3 (`4M`):** `Capacitor (2, 3) → Rail Cannon (2, 2)` directly in front of `Retaliation Core`.
  - **Result:** Three banked `6`-dmg returns hit the `⛨ 0` gaps on ticks `9, 13, 17` (`18/18 HP`) → **Victory on tick 17 with 4/28 HP** (`0` clashes).
- **Sibling Wins:** Building `Retaliation Core → Capacitor → Rail Cannon` in any safe non-Cryo column (`x=1, 3, 4` without `Armor Block`), routing `Retaliation` in col 1 East into armored `Capacitor` in col 2 (using `Elbow Pipe`), or flipping Turn 1/Turn 2 build order all win cleanly on **tick 17**.

## Playtest & Anti-Cheese Verification (`16/16` Vitest tests)
- **Passive, over-shielding, & under-shielding closed:** Passive play loses on **tick 12** (`0` dmg dealt); full turtling (or banking `Capacitor` into `Aegis Clamp` to block the Hammer) starves `Retaliation Core` and loses; skipping `Aegis Clamp` or skipping `Booster Coil` leaks even-tick chip and bleeds out.
- **Timing, Cryo, no-Retaliation & dump checks verified:** Raw `Retaliation → Cannon` or pipe-delayed returns bounce off the Shutter; unarmored `Retaliation Core` in column 2 triggers `reactive_suppressed` (`❄⊘6`) and deals `0` dmg; no-Retaliation builds and 7-card Booster-Retaliation dumps break gap timing and lose cleanly.
