# L08 — The Switchyard ★

> **Arc 1 · Level 08** · `Mid-Arc ★` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 22 vs. Rival 44 · **Rival:** *The Switchyard*

![L08 The Switchyard](./l08-the-switchyard.png)

## Concept Taught ("Aha!")
> *"I can design my own multi-lane machine — combining timing, defense, switching, and boosting — and adapt when the rival shifts gears."*

Arc 1's first **open sandbox milestone**: one unlocked primed `Pulse Core` seed `(1, 4)`, one central pylon `(2, 2)`, `4M`/turn, and a 9-card Bin debuting four mid-arc arrivals (**Heavy Core**, **Corner Core**, **Shield Switch**, **Boost Cannon**). Multiple genuinely distinct engines win, but pure offense and flat 2-shield coasting both die to Phase 2.

## Rival Machine & Teaser
- **The Switchyard** (100% `rivalTwin` hardware, 1 scripted shift, teasing Arc 2's 3-cell **Overclock Arm** `2×`):
  - **Constant Guard (`x=4`):** Offset twin emitters hold **`⛨ 2` on every tick** (from tick 2), forcing boosted orbs or same-tick stacked hits (two cannons landing on one tick share a single guard).
  - **Phase 1 (ticks 1–10):** Switch points West → **3 dmg on ticks 3 & 6** (`≡ 0 mod 3`, 2 grace ticks at start).
  - **Turn-9 Shift (previewed on Spine `+3` from Turn 6):** Flips its loaded switch (`S→W` to `S→E`) onto the **Overclock Arm (`2×`) AND a Booster Coil (`+2`)**: `3 → 6 → 8` (three tiles longer — the tick-9 hit vanishes, and **8 dmg lands on ticks 12, 15, 18, 21…**, keeping the `≡ 0 mod 3` beat).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (9 cards):** `Heavy Core`, `Corner Core`, `Shield Switch`, `Boost Cannon`, `Booster Coil`, `Rail Cannon`, `Aegis Clamp`, `Elbow Pipe`, `Straight Pipe`.
- **Line A — Static Twin-Rail + Aegis:** `Pulse → Booster Coil → Boost Cannon` (6s on odd ticks) + synced `Corner Core → Rail Cannon` (6+2 vs. one 2-guard) + `Heavy Core` (Turn 3) `→ Aegis Clamp` (3-shield on every heavy beat `6, 9, 12, 15…`) → **Victory on tick 17 with 9/22 HP** (zero edits after Turn 4).
- **Line A′ — Static Boosted Aegis:** Stacked even-tick cannons (`Pulse → Boost Cannon` + `Corner Core → Rail Cannon`) + `Heavy Core → Booster Coil → Aegis Clamp` (5-shield on every 8-hit) → **Victory on tick 24 with 4/22 HP**.
- **Line C — Adaptive "Race, Then Brace":** Build twin cannons first, then react to the Spine preview (Turn 6) or flip turn itself (Turn 9) by dropping `Heavy Core → Aegis Clamp` to block tick 12+ → **Victory on tick 17 with 6/22 HP** (bracing one beat late on Turn 12 still scrapes a 3 HP photo finish).
- **Line D — Adapted Playtest Machine:** `Heavy Core → Aegis Clamp` on the beat (Turn 3) + `Corner Core → Shield Switch → Rail Cannon` + `Pulse → Booster → Boost Cannon` → **Victory on tick 19 with 6/22 HP**.

## Playtest & Anti-Cheese Verification
- **Closed flat 2-shield coasting:** Exhaustive sweep over `250+` build orders and producer timings proves the un-adapted flat 2-shield `Shield Switch` + `Heavy → Rail` playtest machine now loses on tick 18 (closest leaves Switchyard at 3 HP) — a flat 2-shield only trims 8-hits to 6.
- **Closed cannon-shuttling & zero-shield races:** Exhaustive check over all `2^9 = 512` zero-shield shuttle schedules (turns 5–13) and the stacked twin-cannon race proves **every unshielded race dies on tick 15** (`3 + 3 + 8 + 8 = 22`, leaving rival at 3–4 HP).
- **Off-beat / lazy builds lose:** Passive play, naive `Pulse → Rail Cannon`, single `Boost Cannon`, single boosted rush, single-lane "own switchyard" elbow flip (even with loaded flip on turns 10–12), per-turn elbow micro, and bracing off-beat (turns 4, 5, 7, 8, 10, 11) all lose.
