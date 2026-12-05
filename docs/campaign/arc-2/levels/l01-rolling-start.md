# L01 — Rolling Start

> **Arc 2 · Level 01** · `Intro` · **Board:** 3×5 (XS) · **Mana:** 2 · **HP:** You 10 vs. Rival 6 · **Rival:** *Pace Car*

![L01 Rolling Start](./l01-rolling-start.png)

## Concept Taught ("Aha!")
> *"Momentum Rails in a row accelerate (`+1`, `+2`, `+3…`) — and a single plain tile breaks the streak!"*

Introduces **Momentum Rail** (`1M`) on a boxed-in 3-tile runway between locked starter hardware: a primed **Pulse Core** `(1, 4)`, a middle **Momentum Rail** `(1, 2)`, and a **Rail Cannon** `(1, 0)`. Structural pylons flank both open runway slots `(1, 3)` and `(1, 1)` so the level asks one crystal-clear question: keep the streak unbroken (`2 → 3 → 5 → 8`) or break it with a plain **Straight Pipe** (`2 → 2 → 3 → 5`) and bounce off `⛨ 5`.

## Rival Machine & Teaser
- **Pace Car** (static, 100% `rivalTwin` hardware, teasing Arc 2's welded **Rail Spur**):
  - **Shield Lane (`x=1`):** `Pulse Core → Rail Spur (+1, +2) → Aegis Clamp` holds **`⛨ 5` on every even tick** (`4, 6, 8, 10…`) — covering 100% of reachable attack beats from your locked core.
  - **Gun Lane (`x=0`):** `Pulse Core → Straight Pipe → Rail Cannon` contrasts plain conduction (`2 → 2`), firing **2 dmg on every odd tick** (`3, 5, 7, 9, 11…`).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (3 cards, `2M`/turn):** `Momentum Rail` ×2 (`1M` each), `Straight Pipe` ×1 (`1M`, decoy seam).
- **Turn-1 Runway (optimal):** Drop both `Momentum Rail`s at `(1, 3)` and `(1, 1)` (`rot 0`). Unbroken streak `2 → (+1) 3 → (+2) 5 → (+3) 8` punches through `⛨ 5` for **3 HP** on ticks `4` and `6` → **Victory on tick 6 with 6/10 HP**.
- **Learning & Recovery Room:** Waiting a turn wins on **tick 8** (`4/10 HP`). Placing the decoy `Straight Pipe` in either gap on Turn 1, watching the tick-4 bounce (`5 vs ⛨ 5`), and swapping it for the second `Momentum Rail` on Turn 5 still recovers to win on **tick 8** or **tick 10**.

## Playtest & Anti-Cheese Verification
- **Double anti-juggle geometry:** Locking the middle `Momentum Rail` at `(1, 2)` and flanking `(1, 3)` / `(1, 1)` with pylons prevents sideways ping-pong or loaded-rail reversal (alongside the engine's rule that re-orienting a loaded tile resets its streak).
- **Seam mistakes bounce:** Any static, delayed, or rotated layout using `Straight Pipe` caps at `5` vs `⛨ 5` (0 dmg) → **Defeat on tick 11**.
