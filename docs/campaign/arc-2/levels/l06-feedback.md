# L06 — Feedback

> **Arc 2 · Level 06** · `Intro` · **Board:** 4×4 (S) · **Mana:** 5 · **HP:** You 22 vs. Rival 8 · **Rival:** *Confluence*

![L06 Feedback](./l06-feedback.png)

## Concept Taught ("Aha!")
> *"A `Combiner` MERGES orbs that arrive together instead of clashing — so the Splitter's spare half can loop back beside a fresh orb, and `Overclock Arm` + `Combiner` + `Splitter` close into a hands-free Runaway Reactor (`2, 2, 4, 4, 6, 6, 8, 8…`) that climbs right through a wall no single pass can dent."*

Introduces the **Combiner** (`2M`) and automates L05's manual flywheel into a self-escalating **Runaway Reactor**. Your board bolts down three pieces: **Pulse Core** `(0, 3)`, **Splitter** `(1, 2)` (in N → W & E), and **Rail Cannon** `(2, 2)`. The Splitter aims its spare West half straight at the empty tile above your core — inviting a Combiner to merge it with fresh 2-orbs and feed the loop through an **Overclock Arm**.

## Rival Machine & Teaser
- **Confluence** (static, 100% `rivalTwin` hardware): demonstrates Combiner merging directly across the gap:
  - **Odd Confluence (`x=0–1`):** Two cores one step from a `Combiner` merge `2 + 2 = ⛨ 4` on every **odd tick** (`3, 5, 7…`).
  - **Even Confluence (`x=2–3`):** Two cores two steps from a mirrored `Combiner` raise **`⛨ 4` on every even tick** (`4, 6, 8…`). Together they hold a constant `⛨ 4` wall on every reachable tick.
  - **Steady Clock (`x=0`):** Plain `Pulse Core → Rail Cannon` deals **2 dmg on every even tick** (`2, 4, 6…`), killing you on tick 22.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (2 cards, `5M`/turn):** `Combiner` (`2M`), `Overclock Arm` (`3M`) — both drop on Turn 1.
- **Hands-Free Runaway Reactor:** Place `Combiner` (`rot 0`, S & E → N) at `(0, 2)` and `Overclock Arm` (`rot 0`, 2× at `(0, 1)`, elbow at `(1, 1)`, Armor at `(0, 0)`):
  - Two interleaved trains orbit the 4-tile ring (`Combiner → 2× → Arm elbow → Splitter → Combiner`). Every lap, each returning half merges with a fresh `2`, doubles (`2c`), and splits `c / c` (one loops, one fires).
  - Cannon fires `2` (t7, t9), `4` (t11, t13 — all bounce off `⛨ 4`), **`6`** (t15, t17 — `2 + 2` dmg), and **`8`** (t19 — `4` dmg) → **Victory on tick 19 with 4/22 HP**.
- **Grace Room:** Missing the first orb shifts both trains one orb late and still wins on **tick 21 with 2/22 HP**.

## Playtest & Anti-Cheese Verification
- **Exhaustive static proof:** Across every legal placement of the Bin, *only* the closed Runaway Reactor deals damage (no other placement fires a shot).
- **Closed manual-valve micro:** Locking both the `Splitter` and `Rail Cannon` prevents cashing out the Arm's doubled `2c` whole; wedged against the West edge, the Arm cannot rotate or flip in place, and exhaustive 1- and 2-action live-edit sweeps at best tie tick 19.
