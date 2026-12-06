# L01 — Slow Fuse

> **Arc 3 · Level 01** · `Intro` · **Board:** 4×4 (S) · **Mana:** 4 · **HP:** You 14 vs. Rival 10 · **Rival:** *Bastion*

![L01 Slow Fuse](./l01-slow-fuse.png)

## Concept Taught ("Aha!")
> *"The first orb lights the fuse, and the blast carries everything caught until it goes off."*

Introduces **Capacitor** (`2M`) on a clean 4×4 board with two locked back-row **Pulse Cores** at `(1, 3)` and `(2, 3)` (`2`-orbs on ticks `2, 4, 6…`). An empty `Capacitor` stays inert — its 3-tick fuse only starts when the first orb enters, so placing it on Turn 1, 2, or 3 (before the first orb arrives) produces the exact same blast beat. Every orb caught during the countdown merges into one Northward blast, inviting you to feed **both** South and West inputs.

## Rival Machine & Teaser
- **Bastion** (static, 100% `rivalTwin` hardware, teasing L04 *Wormhole* with real **Portal In** / **Portal Out** and zero `Capacitor` spoiler):
  - **Warped Wall (odd ticks):** `Pulse Core (3,0) → Portal In (2,0) ⟹ Portal Out (3,2) → Aegis Clamp (3,3)` fires real `portal_warp` jumps on `2, 4, 6…`, raising **`⛨ 2` on every odd tick** (`3, 5, 7, 9…`).
  - **Direct Wall (even ticks):** `Pulse Core (1,2) → Aegis Clamp (1,3)` raises **`⛨ 2` on every even tick** (`2, 4, 6, 8…`) — sealing a flat `⛨ 2` Wall on every reachable attack tick.
  - **Steady Poke (`x=0`):** `Pulse Core (0,1) → Straight Pipe (0,2) → Rail Cannon (0,3)` deals **2 dmg on every odd tick** (`3, 5, 7, 9, 11, 13, 15`), draining `14 HP` on tick 15.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (5 cards, `7M` total, `4M`/turn):** `Capacitor` (`2M`), `Rail Cannon` (`2M`), `Elbow Pipe` (`1M`), `Straight Pipe` ×2 (`1M` each). Zero `Booster Coil`, `Heavy Core`, Arc 2 engines, Cryo, or Armor.
- **2-Lane `S + W` Banking (optimal / Hint 3):** Turn 1: `Capacitor (2, 2)` + `Rail Cannon (2, 1)`. Turn 2: `Elbow Pipe (1, 2)` (`S → E`) turning the left core into the Capacitor's West port. Interleaved arrivals (`S` on `3`, `W` on `4`, `S` on `5`) blast **`6`** on ticks `6, 9, 12` (`4` net each through `⛨ 2` = `12` dmg) → **Victory on tick 12 with 4/14 HP**.
- **Front-Row Cannon Variants:** Adding a `Straight Pipe` (`Cap → Pipe → Cannon` or `Pipe + Pipe + Elbow → Cap → Cannon`) blasts `6` on ticks `7, 10, 13` → **Victory on tick 13 with 2/14 HP**.
- **Mid-Run Discovery & Recovery:** Starting with 1-lane banking on Turn 1, watching tick 6 pierce `⛨ 2` for `2` (`4` vs `⛨ 2`), and adding `Elbow Pipe` on Turn 7 hits `4` (t6), `6` (t10), `6` (t13) (`10` net) → **Victory on tick 13 with 2/14 HP**.

## Playtest & Anti-Cheese Verification
- **Lit-fuse rule verified:** An empty `Capacitor` never ticks down or releases; placing it on Turns `1–3` (or `1–4` behind a pipe) lands on the exact same beat.
- **Unbanked builds deal `0 HP`:** Exhaustive static search confirms zero unbanked static builds from the Bin can deal even `1 HP` (`2 vs ⛨ 2` on every tick) → **Defeat on tick 15**.
- **1-lane banking gives partial-pierce feedback but falls short:** Single-core `Pulse → Capacitor → Cannon` fires `4` on ticks `6, 10, 14` (`6/10 HP`, or `7, 11, 15` with an extra pipe) → **Defeat on tick 15 (4 HP short)**. All 10 winning static `Capacitor` layouts feed both locked cores and win on ticks `12–13`.
