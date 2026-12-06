# L06 — The Clocktower ★

> **Arc 3 · Level 06** · `Mid-Arc ★` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 8 vs. Rival 24 · **Rival:** *The Clocktower*

![L06 The Clocktower](./l06-the-clocktower.png)

## Concept Taught ("Aha!")
> *"I can read the clock and set my own."*

Arc 3's **first open mid-arc yard**: an uncluttered 5×5 board with zero blocked cells, two **unlocked Pulse Cores** `(1, 4)` and `(3, 4)`, `4M`/turn, and a pure-timing Arc 3 Bin debuting the welded **Fuse Cannon** (`3M`, a `Capacitor` welded directly into a `Rail Cannon`). With zero `Booster Coil`s, you read the rival's chime/shutter watchface and — once Turn 6 bolts on a Retaliation Core — **choose when the counterpunch lands** by timing your volleys one tick before your banked `⛨ 8` shield beat.

## Rival Machine & Teaser
- **The Clocktower** (100% `rivalTwin` hardware, 1 permanent scripted shift, teasing Arc 4's **Retaliation Core**):
  - **Phase 1 — Chime & Shutter (ticks 1–5, 3 grace ticks):**
    - **West Chime (`x=0`):** `Pulse Core → pre-loaded Conduit → Fuse Cannon` chimes for **`4` dmg every fourth tick** (`4, 8, 12, 16, 20, 24, 28`, `t ≡ 0 mod 4`).
    - **East Shutter (`x=4`):** `Pulse Core → +2 → Conduit → Aegis Clamp` holds **`⛨ 4` on every even tick from tick 4** (`4, 6, 8, 10…`), leaving **all odd ticks wide open (`⛨ 0`)**.
  - **Turn-6 Shift (telegraphed `+3` on the Time Spine from Turn 3; zero removals):** Bolts `enemy_retaliation_core (2,2) → enemy_cannon (2,3)` into the center column (`k = 0`). Every tick The Clocktower loses `D` HP, a `D`-orb counterpunches you on **`t + 1`**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (12 cards, `4M`/turn):** `Fuse Cannon` (`3M`), `Capacitor` ×2 (`2M`), `Sync Gate` (`2M`), `Portal In` (`1M`), `Portal Out` (`1M`), `Crossover` (`1M`), `Pulse Core` (`2M`), `Rail Cannon` (`2M`), `Aegis Clamp` (`2M`), `Straight Pipe` (`1M`), `Elbow Pipe` (`1M`). Zero `Booster Coil`, Arc 2 compounding engines, `Resonator`, `Tuning Fork`, Cryo, or Armor.
- **Line 1 — Fuse Cannon + Banked `⛨ 8` (static / Hint 3):** `Core A (1,4) → Crossover (1,3) → Fuse Cannon (1,2)/(1,1)` fires `4` into open `t ≡ 3 mod 4` gaps (`7, 11, 15, 19, 23, 27`); `Core B (3,4)` + Bin `Pulse Core (2,3, E)` bank into `Capacitor (3,3) → Pipe (3,2) → Elbow (3,1) → Clamp (4,1)` for **`⛨ 8` on `8, 12, 16, 20, 24`** (`t ≡ 0 mod 4`). Every `4`-counterpunch stacks with the `4`-Chime (`4 + 4 = 8`) directly onto your `⛨ 8` shield (`0 HP` lost) → **Victory on tick 27 with 4/8 HP**.
- **Line 2 — No-Fuse Portal Re-Phased `Capacitor → Rail Cannon` + Banked `⛨ 8` (static):** Warping `Core A` through `Portal In → Portal Out → Capacitor → Rail Cannon` hits the exact same `t ≡ 3` gaps without touching `Fuse Cannon` → **Victory on tick 27 with 4/8 HP**.
- **Line 3 — No-Fuse `Sync Gate` + `Portal` + `Crossover` Lockstep (static):** Latches `Core A` & `Core B` through `Sync Gate` into banked `⛨ 8` while Bin Core fires `Crossover → Capacitor #2 → Rail Cannon` on `t ≡ 3` → **Victory on tick 27 with 4/8 HP**.
- **Line 4 — Adaptive Retunes (4A/4B/4C):** Starting with Phase-1 odd-tick spam (`Rail Cannon`) and swapping in one `4M` turn (T3, T6–7, or even T10–11) to `Crossover + Fuse Cannon` (4A) or `Portal + Cap → Cannon` (4C), or 1-edit re-phasing off-beat `Cap → Crossover` (4B), all win on **tick 27 with 2–4/8 HP** (natural build orders and 1-turn hesitations win cleanly inside `18–28` ticks).

## Playtest & Anti-Cheese Verification
- **Naive & off-beat lines lose cleanly:** Passive play and unshielded 3-core rushes die on tick 8; naive odd-tick spam triggers unshielded `2`-counterpunches (`t10, t14`) and dies by tick 12–14; 2-core offense (`8`) + 1-core `⛨ 4` dies on tick 8; off-beat `t ≡ 1` volleys trigger unshielded `4`-counterpunches on tick 10 while even-tick volleys bounce off `⛨ 4`.
- **Adversarial micro regressions closed:** Removing `Booster Coil` and tuning `8 vs. 24 HP` closes live-rotating shared conduits, early-Clamp pivots (t8), Turn-16 Cannon swaps into the `⛨ 8` lane (t16), and exact Tick-15 / Tick-19 Elbow-intercept swaps.
