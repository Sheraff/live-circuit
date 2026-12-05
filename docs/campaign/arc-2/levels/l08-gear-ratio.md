# L08 — Gear Ratio

> **Arc 2 · Level 08** · `Intro` · **Board:** 5×4 (S/M) · **Mana:** 3 · **HP:** You 22 vs. Rival 20 · **Rival:** *Low Gear*

![L08 Gear Ratio](./l08-gear-ratio.png)

## Concept Taught ("Aha!")
> *"A ring the core's beat doesn't divide fills up and fires EVERY SINGLE TICK. Heavy (cadence `3`) into a `4`-tile ring saturates to four orb trains and never misses a beat from tick 14 on, while a Pulse (cadence `2` divides `4`) just runs a late straight line with a gap on every other beat."*

Pre-boss capstone on **cadence vs. loop length (`gcd(cadence, L) = 1`)**. Both cores — **Pulse Core** `(0, 3)` and **Heavy Core** `(2, 3)` — and the East-side **Rail Cannon** `(4, 2)` are bolted down. Because your Pulse Core sits an odd Manhattan distance (`5`) from the cannon, *every* Pulse-carried orb lands on an odd beat directly into Low Gear's shield. Shifting gears to the Heavy Core in a 4-tile Momentum ring saturates the loop and fires on every consecutive tick, claiming every unguarded even beat.

## Rival Machine & Teaser
- **Low Gear** (static, 100% `rivalTwin` hardware): builds the **wrong gear** right across the gap so you can read the lesson live:
  - **Pulse 4-Ring Barrier (`x=1–4`):** `Pulse Core → Combiner → Bend → Bend → Splitter` (`c = 2 | L = 4`), with its East output Boosted (`+2`) into an `Aegis Clamp` — raises **`⛨ 5, 5, 6, 6, 7, 7…` on every odd beat from tick 7**, and *never* on an even beat.
  - **Steady Gun (`x=0`):** Plain `Pulse Core → Straight Pipe → Rail Cannon` deals **2 dmg on every odd tick from tick 3**, killing you on tick 23.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (6 cards, `3M`/turn):** `Combiner` (`2M`), `Momentum Bend` ×2 (`1M`), `Splitter` (`2M`), `Straight Pipe` ×2 (`1M`).
- **Heavy Momentum Reactor (`6M` across Turns 1–2):** Close the 2×2 ring directly on `Heavy Core (2, 3)`:
  - `Combiner` at `(2, 2)` (`S & E → N`), `Momentum Bend` at `(2, 1)` (`S → E`), `Momentum Bend` at `(3, 1)` (`W → S`), `Splitter` at `(3, 2)` (`in N → W` back to Combiner, `E` into `Rail Cannon (4, 2)`).
  - Fires `3` on ticks `8, 11, 12`, then **every single tick from tick 14** (`3, 3, 3, 3, 3, 3, 5` at t20…). Odd beats bounce, even beats (`8, 12, 14, 16, 18` ×3 + `20` ×5 = `20 dmg`) all land → **Victory on tick 20 with 4/22 HP**.

## Playtest & Anti-Cheese Verification
- **Exhaustive static sweep (`25,134` builds):** Only the Heavy 4-ring above (plus inert Pulse-side pipes) wins.
- **Wrong gears lose:** Pulse 4-ring or any Pulse route hits odd beats only (`0 dmg`); Heavy straight/2-Bend route (`6` every 3 ticks) hits only half the beats (`18 dmg`, Low Gear lives on `2 HP`); Heavy 6-ring (`3 | 6`) drops back to every 3 ticks (`14 dmg`).
- **Closed Bend ping-pong & leapfrog micro:** Exhaustive live-edit search (including loaded Bend ping-pong — stopped by the engine's re-orientation streak reset — and unloaded Bend leapfrogging) proves every Bends-only line loses before tick 23.
