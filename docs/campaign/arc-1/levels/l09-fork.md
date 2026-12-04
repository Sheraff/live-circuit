# L09 — Fork

> **Arc 1 · Level 09** · `Intro` · **Board:** 5×4 (S/M) · **Mana:** 2 · **HP:** You 12 vs. Rival 9 · **Rival:** *Twin-Split*

![L09 Fork](./l09-fork.png)

## Concept Taught ("Aha!")
> *"Unlike an elbow or Alternator Gate (one job per orb), a Splitter makes ONE orb shield AND attack on the exact same tick — and an odd orb gains a free point (`5 → 3 & 3`)."*

Pre-boss intro to the base **Splitter** (`2M`). Your locked `Heavy Core → Booster Coil` feeds a **5-orb** every 3 ticks into a symmetric fork: equal-length pipes lead West to an `Aegis Clamp` and East to a `Rail Cannon`. Swapping the unlocked starter `Elbow Pipe` for the `Splitter` splits `5 → 3 & 3` (symmetric ceiling round-up!) so both endpoints fire simultaneously on ticks 7, 10, 13.

## Rival Machine & Teaser
- **Twin-Split** (static, 100% `rivalTwin` hardware):
  - Center lane showcases L10's **Split Guard** weld (`3 → 2 & 2`): shields 2 AND hits for **2 dmg on ticks 3, 6, 9, 12** (one beat ahead of your shots, so your damage always lands unblocked).
  - East heavy lane fires **3 dmg on ticks 4, 7, 10, 13** — landing on the exact beat your Splitter's 3-shield arrives.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (1 card):** `Splitter` (2M) — keeps the `Split Guard` weld reserved for L10.
- **Swap to Splitter (optimal):** Remove the starter `Elbow Pipe` at `(2, 0)` (free) and place `Splitter` (`2M`) by Turn 5. Every 5-orb forks into `3 & 3` (3-shield blocks the heavy cannon on ticks 7 & 10; 3-damage hits on ticks 7, 10, 13) → **Victory on tick 13 with 1/12 HP**.

## Playtest & Anti-Cheese Verification
- **All-in rush & all-in turtle both fail:** Leaving the elbow aimed at the cannon dies on tick 9; flipping it permanently to the clamp bleeds out to Split Guard 2-hits on tick 15.
- **Exhaustive schedule proof:** Every hand-toggled elbow schedule across the first 8 orbs (including strict alternation mimicking an `Alternator Gate`) loses; across all `3^6 = 729` per-orb job schedules (`cannon / shield / split`), **every winning line splits the first two orbs**.
- **Late swap punished:** Waiting until Turn 6 (while the first 5-orb rests inside the elbow) drops that orb on removal and loses.
