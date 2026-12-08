# L01 — Cold Front

> **Arc 4 · Level 01** · `Intro` · **Board:** 5×4 (S+) · **Mana:** 5 · **HP:** You 24 vs. Rival 14 · **Rival:** *Frostline*

![L01 Cold Front](./l01-cold-front.png)

## Concept Taught ("Aha!")
> *"Plates are scarce; I decide which lane deserves one."*

Introduces **Armor Block** (`1M`) and **column-based cross-divider interference** on a 5×4 board with two locked **Pulse Cores** sitting directly in threatened columns: left core at `(1, 2)` facing East (under Cryo) and right core at `(3, 2)` facing North (under Siphon). With **only one `Armor Block`** for two threatened columns, you must spend the plate in front of the Cryo-targeted core (`(1, 1)` or `(1, 0)`) so piercing Cryo halts at the plate (`stoppedByArmor: true`), while starving Frostline's Siphon in column 3 by plugging a sink (`Aegis Clamp` or `Rail Cannon`) straight onto `(3, 2)` so its orb is spent in Step 4a before Siphon scans in Step 6b — leaving a `Booster Coil` or pipe resting in column 3 hands Frostline your orb to shoot straight back at you.

## Rival Machine & Teaser
- **Frostline** (static, 100% honest `rivalTwin` hardware, zero clashes/spills, debuting enemy **Cryo Rail** and teasing **Siphon** +2 for L03):
  - **Left Flank Heavy Strike (`x=0`):** `Pulse Core (0,1) → +2 Adder (0,2) → Rail Cannon (0,3)` fires **`4` dmg on odd ticks** (`3, 5, 7, 9, 11…`).
  - **Cryo Turret (`x=1`):** `Pulse Core (1,2) → Cryo Rail (1,3)` fires a piercing `d = 1` Cryo beam down column 1 on **even ticks** (`2, 4, 6, 8, 10…`), freezing every unarmored tile in column 1 on the following odd tick.
  - **Siphon + Return Gun (`x=2..3`):** `Pulse Core (3,1) → Conduit (3,2) → Siphon (3,3) → Rail Cannon (2,3)` fires Siphon down column 3 on **odd ticks** (`3, 5, 7, 9, 11…`); any stolen orb exits West into `(2, 3)` and blasts you next tick.
  - **Right Flank Strike (`x=4`):** `Pulse Core (4,1) → Conduit (4,2) → Rail Cannon (4,3)` fires **`2` dmg on odd ticks** (`3, 5, 7, 9, 11…`), combining with column 0 for **`6` total dmg every odd tick**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (6 cards, `9M` total, `5M`/turn — crisp 2-turn build; every non-pipe card passes strict single-card deletion):** `Armor Block` (`1M`), `Booster Coil` (`2M`), `Rail Cannon` (`2M`), `Aegis Clamp` (`2M`), `Elbow Pipe` (`1M`), `Straight Pipe` (`1M`).
- **Intended Win — Boosted Offense + Direct Shield (Hint 3 literal, 5 pieces, `8M` over Turns 1–2):** `Armor Block (1, 1)` (or front-edge `(1, 0)`) stops Cryo; right core `(3, 2) → Aegis Clamp (3, 1)` directly in column 3 raises `⛨ 2` on ticks `3, 5, 7, 9, 11` and yields clean `siphon_miss` events; left core `(1, 2) → Elbow (2, 2) → Booster Coil (2, 1) → Rail Cannon (2, 0)` up the safe middle column fires `4` dmg on ticks `5, 7, 9, 11` (`16 ≥ 14 HP`) → **Victory on tick 11 with 4/24 HP** (`0` clashes).
- **Alt Win — Boosted Shield + Direct Offense (5 pieces):** `Armor Block (1, 1)` + left core `→ Elbow (2, 2) → Booster Coil (2, 1) → Aegis Clamp (2, 0)` (`⛨ 4` on `5, 7, 9, 11, 13, 15`) + right core `→ Rail Cannon (3, 1)` (`2 × 7 = 14 HP`) → **Victory on tick 15 with 6/24 HP** (`0` clashes).
- **Mid-Run Recovery:** Skip Armor on Turns 1–2, watch tick 2 freeze the left core, drop `Armor Block` on Turn 3 (or use Turn Rewind) → **Victory on tick 12 with 4/24 HP**.

## Playtest & Anti-Cheese Verification (`30/30` Vitest tests)
- **Passive play** dies on **tick 9** with Frostline untouched (`14/14 HP`).
- **Siphon trap & wrong-column Armor closed:** Boosting straight ahead in column 3 gets robbed (`siphon_tap` value `4`) and blasted back → **Defeat**; exhaustive search confirms **0 legal connected builds** win when armoring Siphon column 3 instead of Cryo column 1.
- **Exact front-of-column & anti-dump rules verified:** Armor behind `(1, 3)`, a plain `Straight Pipe` in front of `(1, 2)`, skipping `Aegis Clamp`, skipping `Rail Cannon`, skipping `Booster Coil`, and sloppy 6-card dumps all lose cleanly.
