# L08 — Mainspring

> **Arc 3 · Level 08** · `Intro` · **Board:** 6×5 (M) · **Mana:** 5 · **HP:** You 82 vs. Rival 56 · **Rival:** *The Regulator*

![L08 Mainspring](./l08-mainspring.png)

## Concept Taught ("Aha!")
> *"A loop through a wing keeps the clock running by itself — and tuned to the core's beat, it concentrates all its growth onto one climbing beat."*

Introduces the **hands-free Resonator Portal Mainspring** on an open 6×5 yard with a single locked **Pulse Core** at `(1, 4)` (`2`-orb every 2 ticks = `+1.00 / tick` total feed rate) and `5M`/turn. Unlike Arc 2's manual-valve *Flywheel*, looping a `Resonator`'s core back into its own right wing via `Portal In ⟹ Portal Out` continuously cashes out climbing shots (`2, 4, 6, 8, 10, 12, 14, 16…`) while the left feed wing shields even strikes — and matching the loop's period (`P = 2`) to the core's cadence is mandatory to outpace the rival's own growing ring.

## Rival Machine & Teaser
- **The Regulator** (static, 100% `rivalTwin` hardware, zero clashes/spills):
  - **Flat `⛨ 8` Wall (left 3×5):** Two staggered boosted Pulse lanes (`2 → 4`) feed a seeded `enemy_resonator (1, 3)` → **`⛨ 8` on every single tick from tick 1**, shutting down every non-looping build.
  - **Tuned `P = 3` Heavy Fed Mainspring (right 3×5):** `Heavy Core (3,0) → Pipe → Elbow → Combiner (5,1) → east wing (5,2)` of `enemy_resonator (4,2)` loops `core (4,2) → Portal In (4,3) ⟹ Portal Out (4,1) → Combiner (5,1)` (exact period 3), while the east wing fires **`3@7, 6@10, 9@13, 12@16, 15@19, 18@22, 21@25, 24@28, 27@31…`** (`+1.00 / tick`, 6 grace ticks).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (14 cards, `5M`/turn):** `Resonator` (`4M`), `Portal In` (`1M`), `Portal Out` (`1M`), `Crossover` (`1M`), `Rail Cannon` (`2M`), `Aegis Clamp` (`2M`), `Straight Pipe` ×4 (`1M`), `Elbow Pipe` ×4 (`1M`). Zero `Combiner` (blocks exponential `2X + 2` doublers), zero extra cores, zero 2nd cannon, zero boosters/Capacitors/Arc 2 engines.
- **Line A — Tuned `P = 2` Portal Ring + Left-Wing Clamp (Hint 3, 2 turns / `10M`, static after Turn 2):**
  - Turn 1 (`5M`): `Resonator (2, 3)` (left wing above `(1, 4)`) + `Portal In (2, 2)` above the core.
  - Turn 2 (`5M`): `Portal Out (3, 4)` below the right wing + `Aegis Clamp (1, 2)` + `Rail Cannon (3, 2)`.
  - Concentrates 100% of `+1.00/tick` onto one beat (`P = 2`), breaking `⛨ 8` on tick 14 while shielding even strikes → **Victory on tick 26 with 4/82 HP** (greedy, shield-first, and late-clamp build orders all match).
- **Line B — `Crossover`-Assisted Tuned `P = 2` Ring:** Crossing the left-wing shield lane across the vertical cannon trunk wins statically on **tick 28** (or **tick 30 with 4/82 HP** guarding t16+t22).
- **Line C — Active Right-Wing Clamp Guard:** Blocking tick-16 (`12`) and tick-22 (`18`) strikes with climbing orbs wins on **tick 28 with 8/82 HP**.
- **Live Retune:** Starting mistuned (`P = 3` extra pipe), removing the pipe and sliding `Portal In` down on Turn 3 snaps into tune and wins on **tick 26 with 4/82 HP**.

## Playtest & Anti-Cheese Verification
- **Rate-separation theorem:** Mistuned rings split the `+1.00/t` feed across multiple beats (`P = 3`: `+0.33/t`, `P = 4`: `+0.50/t`, orthogonal `P = 7` pipe-only: `+0.14/t`) and are strictly outgrown by The Regulator's `+1.00/t` Heavy ring — even under optimal per-tick `Clamp ↔ Cannon` sink-swapping (all lose by ticks `28–31`).
- **Shield & loop integrity required:** An unshielded tuned `P = 2` ring takes `3+6+9+12+15+18+21 = 84 ≥ 82` on **tick 25** (one tick before its tick-26 kill); early core cash-out dumps (replacing `Portal In` with `Rail Cannon`) destroy the ring and lose on both tuned and mistuned rings.
