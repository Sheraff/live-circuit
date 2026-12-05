# L02 — Long Way Round

> **Arc 2 · Level 02** · `Intro` · **Board:** 4×4 (S) · **Mana:** 4 · **HP:** You 30 vs. Rival 24 · **Rival:** *Hairpin*

![L02 Long Way Round](./l02-long-way-round.png)

## Concept Taught ("Aha!")
> *"A longer winding Momentum Bend road hits MUCH harder, but lands later — and left-handed Momentum Bends need `F`."*

Introduces **Momentum Bend** (`1M`) and the distance-vs-timing tradeoff of momentum streaks. Your locked **Pulse Core** `(0, 0)` is mounted **backwards** (facing South) beside your locked **Rail Cannon** `(1, 0)`, so every path is a hairpin. Turning South → East → North requires two **left-handed** bends (`F` flip) — unflipped right-handed bends steer off the West edge.

## Rival Machine & Teaser
- **Hairpin** (static, 100% `rivalTwin` hardware): runs two identical right-handed 4-tile momentum hairpins (`Heavy Core → Rail → Bend → Bend → Rail`: `3 → 4 → 6 → 9 → 13`) as a visual mirror of the player's road:
  - **Attack Hairpin (`x=0→1`):** Slams **13 dmg on ticks 6, 9, 12** — the third hit on tick 12 is lethal (`39 vs 30 HP`).
  - **Barrier Hairpin (`x=2→3`):** Raises **`⛨ 13` on ticks 6, 9, 12**, swallowing the player's tick-9 shot and leaving tick 11 as the last odd beat before Hairpin's lethal swing.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (6 cards, `4M`/turn):** `Momentum Bend` ×3 (`1M`), `Momentum Rail` ×2 (`1M`), `Elbow Pipe` ×1 (`1M`, decoy seam).
- **Long Way Round (4-tile streak):** `Pulse Core (0,0) → Momentum Rail (0,1) → Momentum Bend [F] (0,2) → Momentum Bend [F] (1,2) → Momentum Rail (1,1) → Rail Cannon (1,0)`:
  - `2 → (+1) 3 → (+2) 5 → (+3) 8 → (+4) 12` hits **12** on tick `7`, bounces off `⛨ 13` on tick `9`, and lands **12** on tick `11` (`24 dmg`) → **Victory on tick 11 with 4/30 HP**.
  - Must be wired by Turn 3 (when the first orb leaves the core).

## Playtest & Anti-Cheese Verification
- **Tight hairpin falls short:** 2-tile bend hairpin hits `5` on ticks `5, 7, (9 blocked), 11` = `15 dmg` → **Defeat on tick 12**.
- **Too long / seam loses:** A 6-tile loop needing the plain `Elbow Pipe` as its 4th turn hits `17` on tick 9 (only `4` through `⛨ 13`) + `17` on tick 11 = `21 dmg` → **Defeat on tick 12**; putting `Elbow Pipe` inside the 4-tile hairpin resets the streak to `6` → defeat.
- **No `F`-skip micro:** Hand-spinning right-handed bends while loaded breaks the momentum streak (`2 → 3 → 5 ⟲ 6 ⟲ 7`) → **Defeat on tick 12**.
