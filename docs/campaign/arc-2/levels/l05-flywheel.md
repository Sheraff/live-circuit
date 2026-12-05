# L05 — Flywheel

> **Arc 2 · Level 05** · `Intro` · **Board:** 5×4 (S) · **Mana:** 1 · **HP:** You 12 vs. Rival 8 · **Rival:** *The Spinner*

![L05 Flywheel](./l05-flywheel.png)

## Concept Taught ("Aha!")
> *"Close the Overclock Arm into a 2×2 doubling loop (`2 → 4 → 8 → 16…`), cut the feed so it doesn't clash, let it spin, and pop one elbow valve outward on the right tick."*

Zero cards in the Bin and `1M`/turn — pure live machine choreography! Your board comes pre-wired with a 2×2 **Overclock Arm** doubling ring (`4` ticks per lap) plus two unlocked pieces: the **feed pipe** `(1, 2)` and the **valve elbow** `(2, 0)`. Leaving the feed open causes orb 3 to clash with orb 1 on lap 1 (tick 8); cutting the feed after orb 1 enters lets it double unhindered until you pop the loaded valve into the cannon.

## Rival Machine & Teaser
- **The Spinner** (100% `rivalTwin` hardware, 1 scripted shift): mirrors your exact 2×2 doubling ring across the gap, pre-seeded in phase with your first orb (`4` on t4 → `8` on t8 → `16` on t12):
  - **Constant Guard (`y=0–1`):** Two Rail Spur + Momentum Bend lanes raise **`⛨ 8` on every tick from tick 6** (even & odd parities).
  - **Turn-15 Valve Pop (on Time Spine `+3` from Turn 12):** Rotates its loaded valve elbow (`(2, 3)`) into its cannon conduit, firing a lethal **16 dmg** shot that lands on **tick 16**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (0 cards, `1M`/turn):** Live-edit puzzle using only the unlocked `Straight Pipe` feed `(1, 2)` and unlocked `Elbow Pipe` valve `(2, 0)`.
- **Two Clutch Edits (optimal):**
  1. **Cut the feed** once orb 1 enters the `2×` (Turn `5–6`: remove the pipe for `0M` or rotate it for `1M`) — prevents the tick-8 clash.
  2. **Pop the valve** (`Q` CCW on `(2, 0)`) on **Turn 15** while the `16`-orb rests inside it → fires `16 vs ⛨ 8` (**8 dmg**) on **tick 15**, one tick before The Spinner's own 16 lands → **Victory on tick 15 with 12/12 HP**.

## Playtest & Anti-Cheese Verification
- **Feed timing matters:** Leaving the feed open clashes on tick 8 (ring never exceeds `4`); cutting on Turn `≤ 4` drops orb 1 (empty ring); cutting on Turn `9+` loses orb 1 to the tick-8 clash (next `16` arrives too late) → all lose on tick 16.
- **Lap timing matters:** Firing on lap 1 (Turn 7, `4`) or lap 2 (Turn 11, `8`) bounces off `⛨ 8`; spinning to lap 4 (Turn 19, `32`) dies to The Spinner's tick-16 shot.
- **Pre-turning empty valve spills:** Turning the valve before the orb arrives closes its West input and spills the orb.
