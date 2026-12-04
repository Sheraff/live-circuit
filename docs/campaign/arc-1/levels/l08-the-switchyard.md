# L08 — The Switchyard ★

> **Arc 1 · Level 08** · `Mid-Arc ★` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 18 vs. Rival 44 · **Rival:** *The Switchyard*

![L08 The Switchyard](./l08-the-switchyard.png)

## Concept Taught ("Aha!")
> *"I can design my own multi-lane machine — combining timing, defense, switching, and boosting — and adapt when the rival shifts gears."*

Arc 1's first **open sandbox milestone**: one unlocked primed `Pulse Core` seed, one central pylon `(2, 2)`, `4M`/turn, and a 9-card Bin debuting four mid-arc arrivals (**Heavy Core**, **Corner Core**, **Shield Switch**, **Boost Cannon**). Multiple genuinely distinct engines win, but pure offense cannot survive Phase 2.

## Rival Machine & Teaser
- **The Switchyard** (100% `rivalTwin` hardware, 1 scripted shift, teasing Arc 2's 3-cell **Overclock Arm** `2×`):
  - **Constant Guard:** Offset twin emitters hold **`⛨ 2` on every tick**, forcing boosted orbs or same-tick stacked hits (two cannons landing on one tick share a single guard).
  - **Phase 1 (ticks 1–10):** Switch points West → **3 dmg on ticks 3 & 6** (`≡ 0 mod 3`, 2 grace ticks at start).
  - **Turn-9 Shift (previewed on Spine from Turn 6):** Flips its loaded switch (`S→W` to `S→E`) onto the **Overclock Arm** (`2×`, two tiles longer), shifting the beat to `≡ 2 mod 3` for **6 dmg on ticks 11, 14, 17, 20…**

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (9 cards):** `Heavy Core`, `Corner Core`, `Shield Switch`, `Boost Cannon`, `Booster Coil`, `Rail Cannon`, `Aegis Clamp`, `Elbow Pipe`, `Straight Pipe`.
- **Line A — Static Twin-Rail + Aegis:** `Pulse → Booster Coil → Boost Cannon` (6s on odd ticks) + synced `Corner Core → Rail Cannon` (6+2 vs one 2-guard) + `Heavy Core → Aegis Clamp` (built Turn 5, 3-shield on every 6-hit) → **Victory on tick 17 with 3/18 HP** (zero edits once built).
- **Line A′ — Static Heavy Aegis:** Stacked even-tick cannons + `Heavy Core → Booster Coil → Aegis Clamp` (5-shield on every 6-hit) → **Victory on tick 24 with 7/18 HP**.
- **Line C — Adaptive "Race, Then Brace":** Build twin cannons first, then react to the Spine telegraph by dropping `Heavy Core → Aegis Clamp` on Turn 8 (or anticipating Turn 5) to block tick 11+ → **Victory on tick 17 with 3/18 HP**.

## Playtest & Anti-Cheese Verification
- **Closed cannon-shuttling exploit:** Earlier tests allowed shuttling one `Rail Cannon` between two feeds on alternating turns with zero shields. Exhaustive check over all `2^9 = 512` zero-shield shuttle schedules (turns 5–13) now proves **every unshielded race dies on tick 14** (`3 + 3 + 6 + 6 = 18`).
- **Off-beat / lazy builds lose:** Passive play, naive `Pulse → Cannon`, single `Boost Cannon`, single boosted lane, unflipped single-lane switchyard, per-turn elbow micro, and bracing off-beat (turns 6, 7, 9, 10, 11) all lose.
