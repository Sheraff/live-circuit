# L04 — Brace

> **Arc 1 · Level 04** · `Intro` · **Board:** 4×4 (S) · **Mana:** 3 · **HP:** You 9 vs. Rival 10 · **Rival:** *The Pendulum*

![L04 Brace](./l04-brace.png)

## Concept Taught ("Aha!")
> *"A shield lasts ONE tick only — read the Time Spine (`Tab`) and set your lane length so the barrier lands on the exact impact tick."*

Introduces the **Aegis Clamp** (`2M`) and lane-length phase timing. Placing the clamp directly on the **Heavy Core**'s nose copies the attack lane's silhouette — and fires one tick *early* on every empty beat. Inserting a **Straight Pipe** delays each 3-orb by 1 tick so the shield lands directly on impact, flipping `↓ 3` to `↓ ⛨3` live on the Time Spine.

## Rival Machine & Teaser
- **The Pendulum** (static, 100% `rivalTwin` hardware): a `Heavy Core` feeding straight into a `Rail Cannon` in column 2, swinging for **3 dmg every 3 ticks** (ticks 2, 5, 8, 11, 14).
- Its first hit sits visibly at `+2` on the Turn-1 Time Spine, giving instant live feedback as you test placements.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (2 cards):** `Aegis Clamp` (2M), `Straight Pipe` (1M) — `3M` lets you build the whole guard lane on Turn 1.
- **Intended Line:** Place `Straight Pipe` at `(2, 1)` and `Aegis Clamp` at `(2, 0)` on Turn 1. Every 3-hit is fully blocked while your locked `Pulse Core → Rail Cannon` deals 2 on ticks 3, 5, 7, 9, 11 → **Victory on tick 11 with 9/9 HP (full HP)**.
- **Learning Room:** Eating 1 or 2 misaligned hits (down to 3 HP) and then correcting the lane length still recovers to win.

## Playtest & Anti-Cheese Verification
- **No delay-cheesing the phase:** Both starter cores are locked and ticking from Turn 1; delaying a nose-mounted clamp by any number of turns can never shift the core's beat (always 1 tick early → defeat on tick 8).
- **Pure cannon race loses:** Passive play deals only 6 dmg before The Pendulum's third 3-hit kills you on tick 8.
- **Exhaustive Turn-1 verification:** No Turn-1 placement of the Bin wins except `Heavy Core → Straight Pipe → Aegis Clamp`.
