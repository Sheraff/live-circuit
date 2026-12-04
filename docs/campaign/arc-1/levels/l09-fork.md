# L09 — Fork

> **Arc 1 · Level 09** · `Intro` · **Board:** 5×4 (S/M) · **Mana:** 4 · **HP:** You 8 vs. Rival 9 · **Rival:** *Twin-Split*

![L09 Fork](./l09-fork.png)

## Concept Taught ("Aha!")
> *"Boost BEFORE you split: a Splitter rounds odd orbs UP (`3 + 2 = 5 → 3 & 3`), whereas splitting first only boosts one branch (`4 & 2`). And while both halves leave on the same tick, each branch's length decides when it lands."*

Pre-boss open-floor intro to the base **Splitter** (`2M`). Only your locked `Heavy Core` `(2, 3)` starts on the board; you build the entire rig from scratch. Putting `Booster Coil` *before* `Splitter` turns every 3-orb into `5 → 3 & 3`, and staggering the two output lengths lets one orb block Twin-Split's heavy beat while striking cleanly one tick after its guard decays.

## Rival Machine & Teaser
- **Twin-Split** (static, 100% `rivalTwin` hardware):
  - **Center guard line (`x=2`):** `Heavy Core → Split Guard` (`3 → 2 & 2`, previewing L10's weld) raises **`⛨ 2` on ticks 3, 6, 9, 12…**, then sends its spare `2` into a second `Splitter` (`2 → 1 & 1`) → two elbows → **`⛨ 1` and a `1 dmg` chip off-beat on ticks 5, 8, 11, 14…**.
  - **East heavy lane (`x=4`):** `Heavy Core → Straight Pipe → Rail Cannon` fires **3 dmg on ticks 3, 6, 9, 12…** — the exact beat `⛨ 2` is up.
- Only **one clean window per 3-tick beat** (`≡ 1 mod 3`: ticks `4, 7, 10, 13…`), right after its guard decays.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (8 cards, `4M`/turn):** `Splitter` (base wedge — `Split Guard` weld reserved for L10), `Booster Coil`, `Aegis Clamp`, `Rail Cannon`, `Elbow Pipe` ×2, `Straight Pipe` ×2 (no `Alternator Gate`).
- **Boost → Split + Staggered Branches (optimal, 9M total, live by Turn 3):** `Heavy Core (2, 3) → Booster Coil (2, 2) → Splitter (2, 1)`, with `Aegis Clamp` **adjacent** to the Splitter (blocks every 3-hit on ticks `6, 9, 12`) and `Rail Cannon` **one tile further out** via a `Straight Pipe` or `Elbow Pipe` (strikes unblocked on ticks `7, 10, 13`), in either West/East mirror → **Victory on tick 13 with 2/8 HP** (taking only the pre-rig tick-3 3-hit + three 1-chips).

## Playtest & Anti-Cheese Verification
- **Exhaustive static machine proof (>5,000 / ~9.6k static trees):** Every winning static machine boosts **before** splitting (`Booster` at step 1, `Splitter` at step 2), puts `Aegis Clamp` adjacent (step 3), and puts `Rail Cannon` 1 or 4 tiles further (step 4 → tick 13 / 2 HP; step 7 → tick 16 / 1 HP). Both West and East mirrors win.
- **Split-then-boost fails both ways:** `4 dmg + 2 shd` leaks 1 through every 3-hit and dies on tick 11 (rival at 1 HP); `2 dmg + 4 shd` blocks every 3-hit but bleeds out to off-beat chips on tick 17. All `3^6 = 729` per-orb schedules on the split-first frame (including "split once, then all-in") lose.
- **Wrong timing & non-split lines all lose:** Compact boost-then-split (cannon adjacent to Splitter) slams into `⛨ 2`; a pipe in the trunk delays both branches by 1 tick; pure 5-dmg cannon rush (any timing) dies on tick 8; all `2^8 = 256` hand-toggled one-job-per-orb schedules (including Alternator rhythm) lose; and on the boost-first frame, no winning `3^6` schedule ever sends an orb all-in to cannon.
