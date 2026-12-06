# L06 — The Clocktower ★

> **Arc 3 · Level 06** · `Mid-Arc ★` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 10 vs. Rival 20 · **Rival:** *The Clocktower*

![L06 The Clocktower](./l06-the-clocktower.png)

## Concept Taught ("Aha!")
> *"I can read the clock and set my own."*

Arc 3's **first open mid-arc yard**: a 100% open 5×5 board with zero blocked cells, two **unlocked Pulse Cores** `(1, 4)` and `(3, 4)`, `4M`/turn, and a curated **14-card pure-timing Bin** debuting the welded **Fuse Cannon** (`3M`, a `Capacitor` welded directly into a `Rail Cannon`). With zero `Booster Coil`s (and `Sync Gate` trimmed — all three cores share cadence 2; it shines in L09/L10), you read the rival's chime/shutter watchface and — once Turn 6 bolts on a Retaliation Core — **choose when the counterpunch lands** by timing your volleys one tick before your banked `⛨ 8` shield beat.

## Rival Machine & Teaser
- **The Clocktower** (100% `rivalTwin` hardware, 1 permanent scripted shift, teasing Arc 4's **Retaliation Core**):
  - **Phase 1 — Chime & Shutter (ticks 1–5, 3 grace ticks):**
    - **West Chime (`x=0`):** `Pulse Core → pre-loaded Conduit → Fuse Cannon` chimes for **`4` dmg every fourth tick** (`4, 8, 12, 16, 20, 24, 28`, `t ≡ 0 mod 4`).
    - **East Shutter (`x=4`):** `Pulse Core → +2 → Conduit → Aegis Clamp` holds **`⛨ 4` on every even tick from tick 4** (`4, 6, 8, 10…`), leaving **all odd ticks wide open (`⛨ 0`)**.
  - **Turn-6 Shift (telegraphed `+3` on the Time Spine from Turn 3; zero removals):** Bolts `enemy_retaliation_core (2,2) → enemy_cannon (2,3)` into the center column (`k = 0`). Every tick The Clocktower loses `D` HP, a `D`-orb counterpunches you on **`t + 1`**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (14 cards, `4M`/turn):** `Fuse Cannon` (`3M`), `Capacitor` ×2 (`2M`), `Portal In` (`1M`), `Portal Out` (`1M`), `Crossover` (`1M`), `Pulse Core` (`2M`), `Rail Cannon` (`2M`), `Aegis Clamp` (`2M`), `Straight Pipe` ×3 (`1M`), `Elbow Pipe` ×2 (`1M`). Zero `Sync Gate`, `Booster Coil`, Arc 2 compounding engines, `Resonator`, `Tuning Fork`, Cryo, or Armor; max 1 `Portal Out`.
- **Line 1 — Straight Pipes + `Fuse Cannon` (static / Hint 3, `12M`, 1 rotation total):** `Core B (3,4)` & Bin `Pulse Core (2,3, E)` → `Capacitor (3,3) → Pipe (3,2) → Pipe (3,1) → Aegis Clamp (3,0)` (`⛨ 8` on `8, 12, 16, 20`); `Core A (1,4) → Pipe (1,3) → Fuse Cannon (1,2)/(1,1)` fires `4` into open `t ≡ 3 mod 4` gaps (`7, 11, 15, 19, 23`). Every `4`-counterpunch stacks with the `4`-Chime (`4 + 4 = 8`) directly onto your `⛨ 8` shield (`0 HP` lost) → **Victory on tick 23 with 6/10 HP**.
- **Line 2 — Compact 2-Lane `Crossover` + `Fuse Cannon` (`11M`):** Weaves the banked `⛨ 8` lane straight across `Core A`'s `Fuse Cannon` column through `Crossover (1,3)` (both lanes overlap simultaneously on `7, 11, 15, 19, 23`) → **Victory on tick 23 with 6/10 HP**.
- **Line 3A/3B — Portal Re-Phase (with `Fuse Cannon` OR no-Fuse `Cap #2 → Rail Cannon`):** Col-1 banked `⛨ 8` + `Core B (3,4) → Portal In (3,3) ⟹ Portal Out (2,1, E)` feeding either `Fuse Cannon (3,1)/(3,0)` (3A) or `Cap #2 (3,1) → Rail Cannon (3,0)` (3B) → **Victory on tick 23 with 6/10 HP**.
- **Line 4 — Adaptive 1–2-Edit Retunes (4A/4B/4C):** Swapping Phase-1 spam `Rail Cannon (1,3)` to `Pipe + Fuse Cannon` in one `4M` turn on turns `3, 6, 7` (`6/10 HP`) or `10, 11` (`4/10 HP`) (4A), 1-edit re-phasing off-beat `Cap #2 (1,3) → Pipe (1,3)` (`1M`) on turn 3 (`tick 23, 6/10 HP`) or turn 6 (`tick 27, 6/10 HP`) (4B), or no-Fuse Portal retune on turns 6–7 (4C, `tick 23, 6/10 HP`).

## Playtest & Anti-Cheese Verification
- **Naive & off-beat lines lose cleanly:** Passive play dies on tick 12; unshielded 3-core rushes die on tick 8; naive every-odd-tick spam dies to unshielded `2`-counterpunches on `10, 14, 18` (tick 18 against banked `⛨ 8`, tick 12 against unbanked `⛨ 2`, and tick 22 even with an early Clamp swap); off-beat `t ≡ 1` volleys trigger unshielded `4`-counterpunches on `10, 14` → defeat tick 14; even-tick volleys bounce off `⛨ 4` forever.
- **Generous canonical headroom:** Relaxing `10 vs 20 HP` gives every core archetype a crisp **tick-23 finish with `6/10 HP` (60%)** and tolerates natural build orders and 1-turn hesitations inside `18–26` ticks.
