# L08 — The Switchyard ★

> **Arc 1 · Level 08** · `Mid-Arc ★` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 19 vs. Rival 44 · **Rival:** *The Switchyard*

![L08 The Switchyard](./l08-the-switchyard.png)

## Concept Taught ("Aha!")
> *"I can design my own multi-lane machine — combining timing, defense, switching, and boosting — and adapt when the rival shifts gears."*

Arc 1's first **open sandbox milestone**: one unlocked primed `Pulse Core` seed `(1, 4)`, one central pylon `(2, 2)`, `4M`/turn, 5 grace ticks, and a 9-card Bin debuting four mid-arc arrivals (**Heavy Core**, **Corner Core**, **Shield Switch**, **Boost Cannon**). Multiple genuinely distinct engines win — headlined by a native **Shield Switch** showcase (`LINE S`) — while pure offense and flat `⛨ 2` coasting both die to the alternating 8-damage surges.

## Rival Machine & Teaser
- **The Switchyard** (100% `rivalTwin` hardware, zero `initialOrbs`, zero spills/clashes, 1 scripted shift, teasing Arc 2's **Momentum Bend**):
  - **Constant Guard (`x=4`):** Offset twin emitters hold **`⛨ 2` on every tick** (from tick 2), forcing boosted orbs or same-tick stacked hits (two cannons landing on one tick share a single guard).
  - **Opening Branch (`x=0`):** `Heavy Core (1,0)` feeds an `Elbow (1,1)` into a 4-tile plain lane (`3` dmg on tick 6 — 5 grace ticks).
  - **Turn-5 Empty Alternator Shift (previewed on Spine `+3` from Turn 2):** While `(1, 1)` is completely empty at the end of tick 4, *The Switchyard* bolts on a real **`enemy_alternator`** (recalling L06!), routing every second heavy orb down an equal-length 4-tile surge branch through **two chained `Momentum Bend`s** (`(1,2)` `N → E` `3 → 4`, `(2,2)` `W → S` `4 → 6`) and a **`Booster Coil`** (`(2,3)` `6 → 8`) into `(2,4)` cannon:
    - Plain **`3`-hits** land on **ticks `6, 12, 18, 24…`**.
    - Streaking **`8`-hits** land on **ticks `9, 15, 21, 27…`** (period 6 — first `8`-hit enters Spine `+3` on Turn 7, return to `3` on Turn 10).
- **Why `Shield Switch` shines:** Because the `8`-damage surges arrive every **6 ticks** with `3`-hits halfway between, a `Heavy Core` (period 3) into the newly debuted **`Shield Switch`** (`t_regulator`, period 6 per branch) syncs natively to clamp every `8`-hit while firing the in-between beats!

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (9 cards):** `Heavy Core`, `Corner Core`, `Shield Switch`, `Boost Cannon`, `Booster Coil`, `Rail Cannon`, `Aegis Clamp`, `Elbow Pipe`, `Straight Pipe`.
- **Line S — Showcase `Shield Switch` Rhythm (static after Turn 5):** `Heavy Core (1,1, E) → Booster Coil (2,1, E) → Shield Switch (3,1, E) → Rail Cannon (4,1, E)` raises `⛨ 5` on all three consecutive `8`-hits (`9, 15, 21`) while stacking `5`-dmg hits (`6, 12, 18, 24`) with `Pulse → Boost Cannon` (`4`s on even ticks); `Corner Core → Aegis Clamp` trims the `3`-beats (`6, 12, 18, 24`) to `1` → **Victory on tick 26 with 6/19 HP**. Swapping `Shield Switch` for `Straight Pipe`, `Rail Cannon`, or `Aegis Clamp` loses; misphasing it loses on tick 21, and ONE `1M` move on Turn 10 resets `altIndex` (`1 → 0`) to recover a win!
- **Line A — Static Twin-Rail + Aegis:** `Pulse → Booster Coil → Boost Cannon` (`6`s on odd ticks) + stacked `Corner Core → Rail Cannon` + `Heavy Core` (Turn 3) `→ Aegis Clamp` (`⛨ 3` on every `≡ 0` beat) → **Victory on tick 17 with 9/19 HP** (zero edits after Turn 4).
- **Line A′ — Static Boosted Aegis:** Stacked even-tick cannons (`Pulse → Boost Cannon` + `Corner Core → Rail Cannon`) + `Heavy Core → Booster Coil → Aegis Clamp` (`⛨ 5` on every beat) → **Victory on tick 24 with 10/19 HP**.
- **Line B — Thematic Own-Switchyard Loaded Elbow Flip:** `Heavy → Elbow` fires a stacked `3`-hit on tick 6, then ONE `1M` flip on Turn 9 (while loaded!) swings it into `Aegis Clamp` for `9, 12, 15, 18, 21, 24` (with `Corner → Shield Switch` adding `⛨ 2` on `9 & 21`) → **Victory on tick 24 with 5/19 HP** (unflipped dies on tick 15).
- **Line C — Adaptive "Race, Then Brace":** Build the twin-cannon race, then drop `Heavy Core → Aegis Clamp` on Turn 6 right after the Alternator bolts on → **Victory on tick 17 with 6/19 HP** (a beat-late Turn 9 drop still scrapes a 3 HP photo finish; off-beat drops `4, 5, 7, 8, 10, 11` die on tick 15).
- **Line D — Adapted Playtest Machine:** `Heavy Core → Aegis Clamp` on the beat + `Corner Core → Shield Switch → Rail Cannon` + `Pulse → Booster → Boost Cannon` → **Victory on tick 19 with 11/19 HP**.

## Playtest & Anti-Cheese Verification
- **Closed flat `⛨ 2` coasting:** Exhaustive sweep over `300` build orders and producer timings proves the un-adapted flat `⛨ 2` `Shield Switch` + `Heavy → Rail` machine has **0 wins** (closest dies on tick 18 with rival on `3 HP`).
- **Closed cannon-shuttling & zero-shield races:** Exhaustive check over all `2^9 = 512` zero-shield Rail Cannon shuttle schedules (turns 5–13) and the static twin-cannon race proves **every unshielded race dies on tick 15** (`3 + 8 + 3 + 8 = 22 ≥ 19`, leaving rival at `4 HP`).
- **Off-beat / lazy builds lose:** Passive play (`44` rival HP), naive `Pulse → Rail Cannon` (`42`), single `Boost Cannon` (`30`), single boosted rush (`16`), unflipped own-switchyard, and per-turn elbow micro all lose.
