# L04 — Wormhole

> **Arc 3 · Level 04** · `Intro` · **Board:** 5×4 (S) · **Mana:** 4 · **HP:** You 14 vs. Rival 10 · **Rival:** *The Courier*

![L04 Wormhole](./l04-wormhole.png)

## Concept Taught ("Aha!")
> *"A warp costs no travel whether it crosses one cell or six, so I can fix timing that pipes can't."*

Introduces **Portal In** (`1M`) and **Portal Out** (`1M`) on a pylon-split 5×4 board. Blocked pylons at `(2, 0)–(2, 2)` leave one back-row corridor at `(2, 3)`. Both locked West **Pulse Cores** (`(0, 2)` North, `(1, 3)` East) sit on **even** checkerboard parity, while the locked East **Rail Cannon** `(3, 0)` sits on **odd** parity — so every pipe-only path has odd length and lands straight into the rival's odd-tick Shutter. Because `Portal In ⟹ Portal Out` transfers an orb on the same tick with zero travel, placing endpoints an **odd** Manhattan distance apart flips parity into the even-tick gap regardless of span.

## Rival Machine & Teaser
- **The Courier** (static, 100% `rivalTwin` hardware, recalling L02 *Lockstep* with a real `enemy_sync_gate` and zero future spoilers):
  - **Shutter Wall (`x=4`):** `Pulse Core (4,1) → Conduit (4,2) → Aegis Clamp (4,3)` raises **`⛨ 2` on every ODD tick** (`3, 5, 7, 9…`), leaving every EVEN tick wide open.
  - **Latched Strike (`x=1..2`):** Unequal Pulse legs (`(1,0) → Conduit (1,1) → Sync L (1,2)` and `(2,1) → Sync R (2,2)` holding 1 tick) release **`2 + 2 = 4` on every EVEN tick** (`4, 6, 8, 10…`) with zero clashes.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (9 cards, `10M` total, `4M`/turn):** `Portal In` (`1M`), `Portal Out` (`1M`), `Aegis Clamp` (`2M`), `Straight Pipe` ×3 (`1M` each), `Elbow Pipe` ×3 (`1M` each). Zero spare `Rail Cannon`, `Booster Coil`, `Capacitor`, or `Combiner`.
- **Intended 3-Cell Cross-Pylon Warp (Hint 3):**
  - Turn 1 (`3M`): `Portal In (0, 1)` + `Portal Out (3, 1)` (`M = 3`, odd Manhattan distance) + `Straight Pipe (2, 3)` (East).
  - Turn 2 (`2M`): `Aegis Clamp (3, 3)` (East, `d = 2` → `⛨ 2` on EVEN ticks `4, 6, 8, 10, 12`, halving every `4`-strike to `2`).
  - Warped `2`-orbs punch through the open Shutter on ticks `4, 6, 8, 10, 12` (`10` dmg) → **Victory on tick 12 with 4/14 HP** (swapping core roles also wins tick 12 at `4/14 HP`).
- **Distance-Invariance Variants:** Both a **1-cell warp (`M = 1`)** and a **5-cell warp (`M = 5`)** flip parity identically and win on **tick 14 with 2/14 HP**.

## Playtest & Anti-Cheese Verification
- **Exhaustive parity proof:** Every portal-free pipe route from either Pulse Core to `(3, 0)` has odd length (`7, 9, 11…`) and bounces off `⛨ 2` for `0` dmg — `+2` pipe detours preserve odd parity → **Defeat on tick 16** even with a perfect shield.
- **Exhaustive single-hop portal search:** Across all `Portal In → Portal Out` pairs (up to 2 pipes per leg), **only odd-Manhattan warps** pierce the Shutter and win; even-Manhattan warps (`M = 2` or `M = 4`) keep odd parity → `0` dmg → **Defeat on tick 16**.
- **Shield timing mandatory:** Unshielded winning warps or off-beat `d = 1` Clamps (odd ticks) die to `4`-volleys on **tick 10** (`8/10` dmg dealt); putting the portal on defense only deals `0` dmg → **Defeat on tick 16**.
