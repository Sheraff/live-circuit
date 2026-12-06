# L02 — Lockstep

> **Arc 3 · Level 02** · `Intro` · **Board:** 5×4 (S) · **Mana:** 4 · **HP:** You 14 vs. Rival 18 · **Rival:** *The Shutter*

![L02 Lockstep](./l02-lockstep.png)

## Concept Taught ("Aha!")
> *"The early lane waits for the late one."*

Introduces **Sync Gate** (`2M`) with two locked, equal-cadence **Heavy Cores** (`3`-orbs on ticks `3, 6, 9…`) staggered one row apart at `(1, 2)` and `(2, 3)`. Because both cores sit on odd checkerboard squares (`1+2 = 3`, `2+3 = 5`) while adjacent `Sync Gate` tines have opposite parity, the early orb *must* arrive at least one tick ahead and visibly hold until its partner loads — then `sync_release` fires both lanes simultaneously into the rival's 1-tick gap.

## Rival Machine & Teaser
- **The Shutter** (static, 100% honest Arc 1 `rivalTwin` hardware ONLY — zero Arc 2/3/4 pieces or teases so the rhythm is the entire read):
  - **Shutter A (`x=0`):** `Heavy Core → +2 → +2` (pre-loaded `7`) `→ Aegis Clamp` raises **`⛨ 7` on `1, 4, 7, 10, 13, 16`**.
  - **Shutter B (`x=1 → 2`):** `Heavy Core → +2 → +2` (pre-loaded `7`) `→ Elbow (N → E) → Aegis Clamp` raises **`⛨ 7` on `2, 5, 8, 11, 14, 17`**.
  - **Combined Rhythm:** `⛨ 7` on two ticks out of every three, opening a single **`⛨ 0` gap on ticks `3, 6, 9, 12, 15`** (`≡ 0 mod 3`).
  - **Steady Clock (`x=4`):** `Pulse Core → Conduit ×2 → Rail Cannon` deals **2 dmg on every even tick from tick 4** (`4, 6, 8, 10, 12, 14, 16` → passive defeat on tick 16).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (5 cards, `8M` total, `4M`/turn):** `Sync Gate` (`2M`), `Rail Cannon` ×2 (`2M` each), `Straight Pipe` ×2 (`1M` each). Zero `Capacitor`, `Booster Coil`, `Portal`, `Combiner`, or detour padding.
- **Intended Sync Build (Hint 3):** Turn 1: `Straight Pipe (2, 2)` above the back core + `Sync Gate` across `(1, 1)–(2, 1)`. Turn 2: `Rail Cannon (1, 0)` + `Rail Cannon (2, 0)`. The front `3`-orb enters `(1, 1)` on tick 4 and holds on tick 5 while the back `3`-orb loads `(2, 1)`; `sync_release` fires **`3 + 3 = 6`** into the open gap on ticks `6, 9, 12` (`18` total) → **Victory on tick 12 with 4/14 HP** (flipped `Sync Gate` matches).
- **Late-Build Forgiveness:** Even built a full cycle late on Turn 5, the synchronized pair still wins on **tick 15 with 2/14 HP**.

## Playtest & Anti-Cheese Verification
- **Exhaustive `Sync Gate`-free search:** Across all line combinations, build orders, start delays, stray pipes, and rotated cannons, zero `Sync Gate`-free static builds win. Both cannons direct (`d=1`) or equalized (`d=2`) bounce `3 + 3 = 6` off `⛨ 7` (`0` dmg); piping only the back lane into the gap (`d=3`) deals `12/18` → **Defeat on tick 16 (6 HP left)**.
- **Every winning layout visibly holds:** Exhaustive verification confirms every winning `Sync Gate` placement holds the early orb and triggers `sync_release` on ticks `6, 9, 12`.
- **Live-edit guards:** Rotating a loaded `Sync Gate` never releases a half-loaded tine, and live pipe rotation/relocation micro cannot push both unsynced lanes to `d=3`.
