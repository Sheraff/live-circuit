# L02 — Right Turn

> **Arc 1 · Level 02** · `Intro` · **Board:** 3×3 (XS) · **Mana:** 2 · **HP:** You 10 vs. Rival 6 · **Rival:** *Corner Bench*

![L02 Right Turn](./l02-right-turn.png)

## Concept Taught ("Aha!")
> *"Pieces rotate (`Click` / `R` / `Q`), and rotation steers the current around a corner."*

Introduces the **Elbow Pipe** (`1M`) and active orientation. Because the default drop pose (`rot 0`, `S → E`) leaks immediately, the player discovers rotation naturally via the contextual `Click ↻ / R` cue chip without ever needing mirror-flip (`F`).

## Rival Machine & Teaser
- **Corner Bench** (static, 100% `rivalTwin` hardware): an exact 180° rotational twin (`Pulse Core` at `(0, 1)` out East → `Elbow Pipe` at `(1, 1)` turning `W → S` → `Rail Cannon` at `(1, 2)`), dealing **2 dmg on odd ticks** (3, 5, 7, 9, 11).
- Mirrors the corner geometry across the bus so the right-hand turn reads visually before the first tick.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (1 card):** `Elbow Pipe` (1M).
- **Turn-1 Corner (optimal):** Place `Elbow Pipe` at `(1, 1)` rotated to `rot 3` (`E → N`, unflipped). Hits for 2 on ticks 2, 4, 6 → **Victory on tick 6 with 6/10 HP**.
- **Turn-2 Recovery:** Dropping unrotated (`rot 0`) on Turn 1, watching the spill on tick 1, and rotating to `rot 3` on Turn 2 still wins → **Victory on tick 8 with 4/10 HP**.

## Playtest & Anti-Cheese Verification
- **Forced non-default rotation:** The unrotated default (`rot 0`) spills and loses on tick 11, guaranteeing the player uses rotation at least once.
- **Locked starters:** Locked `Pulse Core` `(2, 1)` and `Rail Cannon` `(1, 0)` block all edits.
- **Exhaustive D4 proof:** Checked every legal Turn-1 cell × all 8 D4 poses — **only** `(1, 1)` at `rot 3, flipped: false` wins; passive play loses on tick 11.
