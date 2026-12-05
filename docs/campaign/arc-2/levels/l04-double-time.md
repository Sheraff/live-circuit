# L04 — Double Time

> **Arc 2 · Level 04** · `Intro` · **Board:** 5×4 (S) · **Mana:** 4 · **HP:** You 54 vs. Rival 6 · **Rival:** *Double-Down*

![L04 Double Time](./l04-double-time.png)

## Concept Taught ("Aha!")
> *"Add first, double last. `(2 + 1 + 2) × 2 = 10` punches through a 7-shield; `(2 + 1) × 2 + 1 = 7` bounces off it."*

Introduces the **Overclock Arm** (`3M`, bolted down here): a 3-cell L-piece combining a **`2×` multiplier**, a **turn elbow**, and an **Armor counterweight**. With a locked **Pulse Core** `(1, 3)`, locked **Momentum Rail** `(1, 2)`, locked **Overclock Arm** `(2, 1)`, and a blocked dead socket `(2, 2)`, the entire puzzle boils down to which corner piece sits in the pre-`2×` socket `(1, 1)`.

## Rival Machine & Teaser
- **Double-Down** (static, 100% `rivalTwin` hardware): displays both orders directly on its own board while holding **`⛨ 7` on every tick from tick 4**:
  - **Lane A (Far Right — Double First):** `Pulse → Overclock Arm (4) → Bend (5) → Rail (7) → Aegis Clamp` → **`⛨ 7` on even ticks** (`4, 6, 8…`).
  - **Lane B (Centre — Accelerate First):** `Pulse → Rail (3) → Bend (5) → Overclock Arm (10) → Rail Cannon` → **10 dmg on even ticks** (`6, 8, 10, 12, 14, 16`), killing you on tick 16.
  - **Lane D (Far Left — Cover):** `Pulse → +2 (4) → Rail (5) → Bend (7) → Aegis Clamp` → **`⛨ 7` on odd ticks** (`5, 7, 9…`).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (3 cards, `4M`/turn):** `Momentum Bend` (`1M`), `Elbow Pipe` (`1M`), `Rail Cannon` (`2M`).
- **Right Order (`3M`, Turn 1):** Place `Momentum Bend` in the pre-`2×` socket `(1, 1)` (`S → E`) and `Rail Cannon` at `(3, 2)` facing South (`in N`):
  - `2 → rail 3 → bend 5 → 2× 10 → elbow → 10 dmg` on ticks `7` and `9` (`3 + 3` through `⛨ 7`) → **Victory on tick 9 with 34/54 HP**.
  - (Using `Elbow Pipe` as an extra turn at `(3, 2)` and `Rail Cannon` at `(4, 2)` also hits `10` on ticks `8` and `10`.)
- **Learning & Recovery Room:** Building the wrong order first (`Elbow Pipe` in socket, `Momentum Bend` after the Arm → `7 vs ⛨ 7` bounce on tick 8) and swapping on Turn 9 or 10 still wins on **tick 15 with 4/54 HP**.

## Playtest & Anti-Cheese Verification
- **Zero double-doubling / zero loop cheese:** The locked column `(2, 0)–(2, 2)` splits pre-`2×` and post-`2×` space into disconnected regions, and the dead socket `(2, 2)` blocks the Arm's 2×2 ring.
- **Wrong order strictly loses:** Keeping `Elbow Pipe` before the `2×` caps every shot at `7` vs constant `⛨ 7` (0 dmg) → **Defeat on tick 16**.
