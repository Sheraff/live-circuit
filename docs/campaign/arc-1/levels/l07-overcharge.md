# L07 — Overcharge

> **Arc 1 · Level 07** · `Intro` · **Board:** 4×4 (S) · **Mana:** 2 · **HP:** You 12 vs. Rival 10 · **Rival:** *Ironclad*

![L07 Overcharge](./l07-overcharge.png)

## Concept Taught ("Aha!")
> *"Shields absorb damage first — a plain 2-orb bounces off a 2-shield for 0, so a Booster Coil (`+2`) turns 2 into 4 to punch through for 2."*

Introduces orb value scaling with the **Booster Coil** (`2M`). The starter lane (`Pulse Core → Straight Pipe → Rail Cannon`) is already wired and leak-free — and the Turn-1 Time Spine immediately reveals every 2-orb bouncing harmlessly off Ironclad's `⛨ 2`. Pulling the pipe (free) and slotting the coil preserves the lane length while breaking the shield threshold.

## Rival Machine & Teaser
- **Ironclad** (static, 100% `rivalTwin` hardware):
  - Two offset barrier emitters (direct 1-step even lane + 2-step odd lane) hold **exactly `⛨ 2` on every single tick from tick 2 onward** — zero parity gaps to dodge into.
  - A steady side cannon deals **2 dmg on odd ticks** (3, 5, 7, 9, 11, 13), giving a clean 13-tick clock.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (1 card):** `Booster Coil` (2M) — primitive-first (no Heavy Core or boost welds yet).
- **Turn-1 Swap (optimal):** Remove starter `Straight Pipe` at `(1, 1)` (free) and place `Booster Coil` (`2M`) in its slot. Boosted 4-orbs punch through `⛨ 2` for 2 net dmg on ticks 2, 4, 6, 8, 10 → **Victory on tick 10 with 4/12 HP**.
- **Observe-First Recovery:** Watching the first bounce on tick 2 and swapping on Turn 2 or Turn 3 still wins → **Victory on tick 12 with 2/12 HP**.

## Playtest & Anti-Cheese Verification
- **Zero unboosted wins:** Exhaustive check over every unboosted gap schedule (Pipe in/out across turns 1–13) deals **0 total damage** and loses on tick 13.
- **No parity dodge:** No player orb can arrive on unshielded tick 1, and every tick ≥ 2 has `⛨ 2`.
- **Late swap / misplacement punished:** Placing the coil outside `(1, 1)` or backwards deals 0 and loses; waiting until Turn 4+ drops the resting orb when removing the loaded pipe, falling one shot short on tick 13.
