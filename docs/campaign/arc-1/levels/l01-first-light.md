# L01 — First Light

> **Arc 1 · Level 01** · `Intro` · **Board:** 3×3 (XS) · **Mana:** 2 · **HP:** You 10 vs. Rival 6 · **Rival:** *Test Rig 01*

![L01 First Light](./l01-first-light.png)

## Concept Taught ("Aha!")
> *"The arrow (`▶`) has to point into the cup (`∪`)."*

Teaches basic piece placement, the **Straight Pipe** (`1M`), red leak caps / spills when a nozzle isn't caught, and pressing **Step** (`Space`) — all with zero prose walls. Locked starter hardware (bolted-down **Pulse Core** and **Rail Cannon**) frames a single open gap so the puzzle reads at a glance.

## Rival Machine & Teaser
- **Test Rig 01** (static, 100% `rivalTwin` hardware): a working 180° mirror of the exact 3-tile grammar (`Pulse Core → Straight Pipe → Rail Cannon`) across the gap, firing **2 dmg on odd ticks** (3, 5, 7, 9, 11).
- Shows a leak-free reference circuit right opposite your board so new players can match the flow visually.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (1 card):** `Straight Pipe` (1M).
- **Turn-1 Wire (optimal):** Drop `Straight Pipe` at `(1, 1)` (`rot 0`, `S → N`). Player hits for 2 on ticks 2, 4, 6 → **Victory on tick 6 with 6/10 HP**.
- **Turn-2 Recovery:** Dropping the pipe sideways on Turn 1 (visibly spilling the primed orb on tick 1) and rotating upright on Turn 2 still wins → **Victory on tick 8 with 4/10 HP**.

## Playtest & Anti-Cheese Verification
- **Locked starters:** Both the primed `Pulse Core` `(1, 2)` and `Rail Cannon` `(1, 0)` refuse rotate, flip, move, and remove so the player cannot sidestep the gap.
- **No loose cannons:** Bin holds only one `Straight Pipe`, eliminating raw cannon spam.
- **Exhaustive D4 proof:** Tested every legal cell × all 8 D4 orientations — **only** `(1, 1)` at `S → N` wins; passive play and every misaligned pose visibly spill and lose on tick 11.
