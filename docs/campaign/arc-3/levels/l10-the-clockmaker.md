# L10 — The Clockmaker ☠

> **Arc 3 · Level 10** · `Boss ☠` · **Board:** 7×6 (L) · **Mana:** 5 · **HP:** You 18 vs. Rival 124 · **Rival:** *The Clockmaker*

![L10 The Clockmaker](./l10-the-clockmaker.png)

## Concept Taught ("Aha!")
> *"I can read any clock, retune mine live, and know when to stop dodging."*

Arc 3's **grand finale** on an open 7×6 board with `5M`/turn (matching the boss weld's cost), three **unlocked starter cores** — `Pulse Core (1,5)`, `Heavy Core (3,5)`, and `Heavy Core (5,5)` — and a 33-card Bin debuting the 5-cell U-welded **Tuning Fork** (`5M`: two `Sync Gate` tines welded beneath a `Resonator`'s wings, latching `(a, b)` and releasing `a | a+b | b` north on one tick worth `2(a + b)`). Zero Cryo or Armor anywhere: the entire boss fight is pure clockwork rhythm, tempo shifts, and knowing when to stop dodging a Shutter and **meet the wall** to starve Overflow.

## Rival Machine & Teaser
- **The Clockmaker** (100% `rivalTwin` hardware, 3 cleanly telegraphed phases, zero loaded pieces ever removed, zero rival clashes/spills, teasing Arc 4's **Overflow Core**):

  ```
        x=0   x=1   x=2   x=3   x=4   x=5   x=6
  y=0    .     .     .     .     .     .     .
  y=1    .     .     .  [CLK]    .     .     .     [CLK] = P1 Pulse Core → T11 Heavy Core
  y=2    .     .     .   WNG1  RES1  WNG1    .     Resonator #1 splits Strike & Shutter (+1t)
  y=3    .     .     .  [+2 ]   ║     .     .      Boost Cannon (3,3)-(3,4); Conduit (4,3)
  y=4    .     .  (OVF) [DMG]  WNG2  RES2  WNG2    (OVF) bolted T17 at (2,4); Resonator #2 (5,4)
  y=5    .     .   DMG    .    SHD   SHD    .      Overflow Cannon (2,5); Shutter Clamps (4,5)&(5,5)
  ```
  - **Phase 1 — Tick (Turns 1–10, 3 grace ticks):** `Pulse Core` at `(3,1)` drives cadence 2 → **4-Strikes on even ticks** (`4, 6, 8, 10, 12`) and **`⛨ 4` Shutters on odd ticks** (`5, 7, 9, 11, 13`).
  - **Phase 2 — Tempo (Turn 11, telegraphed `+3` from Turn 8):** Swaps the empty `Pulse Core` at `(3,1)` for a `Heavy Core` with zero overlap → pure cadence 3: **5-Strikes on `≡ 2 mod 3`** (`14, 17, 20…`), **`⛨ 6` Shutters on `≡ 0 mod 3`** (`15, 18, 21…`), open gaps on `≡ 1` and `≡ 2`.
  - **Phase 3 — Overflow (Turn 17, telegraphed `+3` from Turn 14):** Bolts `enemy_overflow_core` into `(2,4)` above its waiting cannon. On every `≡ 0` Shutter tick (from tick 18), every unused shield point (`6 − min(A, 6)`) emits an Overflow orb (`source: "overflow"`) hitting `+1` tick later on **`≡ 1`** (`19, 22, 25…`). Meeting the wall with attack `A` cancels Overflow 1:1.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (33 cards, `5M`/turn):** `Tuning Fork` (`5M`), `Fuse Cannon` (`3M`), `Resonator` (`4M`), `Capacitor` ×2 (`2M`), `Sync Gate` (`2M`), `Portal In` ×2 (`1M`), `Portal Out` (`1M`), `Crossover` ×2 (`1M`), `Boost Cannon` ×2 (`3M`), `Split Guard` (`3M`), `Splitter` (`2M`), `Alternator Gate` (`2M`), `Rail Cannon` ×3 (`2M`), `Aegis Clamp` ×3 (`2M`), `Straight Pipe` ×6 (`1M`), `Elbow Pipe` ×5 (`1M`). Zero `Combiner`, zero `Booster Coil`, zero Arc 2 compounding engines, zero Cryo/Armor.
- **Line 1 — Tuning Fork Volley ("Meet the Wall", Hint 3, 1 live retune):** `Pulse (1,5) → Pipe → Clamp (1,3)` guards Phase 1 even Strikes. Anchor `Tuning Fork (4,3)` over `Heavy (3,5)` & `Heavy (5,5)` with `Rail Cannon`s at `(4,2)` & `(5,2)` (`6 + 3 = 9` on every `≡ 0` Shutter → `0` Overflow, `+3` spill). Bridge the Fork's left wing `(3,3)` through `Resonator (2,2)` into `Boost Cannon (3,1)` (`5` on `≡ 2` gaps) and `Pipe (2,1) → Clamp (2,0)` (`⛨ 3` on every `≡ 2` Strike). Turn 13 swaps `Clamp (1,3)` → `Pipe (1,3) + Boost Cannon (1,1)` → **Victory on tick 35 with 2/18 HP** (`0` Overflow; Fork-first and 1-turn delay match).
- **Line 2 — Resonator Mainspring Ring + Defense:** `Heavy (5,5)` drives a period-3 Portal Mainspring Ring landing climbing volleys (`9 → 12 → 15 → 18 → 21 → 24 → 27 → 30`) on every `≡ 0` Shutter (`0` Overflow), while `Heavy (3,5)` (rotated West) guards `≡ 2` Strikes (`⛨ 3`) and `Pulse (1,5)` guards even ticks (`⛨ 2`) → **Victory on tick 36 with 2/18 HP** (1-turn delay matches).
- **Line 3 — Live Re-Phase (Read → Dodge → Stop Dodging; no Tuning Fork, no Mainspring Ring):** `Resonator (4,4)` bridges both Heavy Cores into `Clamp (4,3)` (`⛨ 6` on every `≡ 2` Strike) and twin `Boost Cannon`s `(3,3)/(5,3)` on Phase 1 even gaps, while Pulse Clamp guards Phase 1. Turn 12 swaps Pulse Clamp to `Rail Cannon`; Turns 13–14 slide both Boost Cannons up to `(3,2)/(5,2)` to dodge Phase 2's `≡ 0` Shutter; Turn 17 **stops dodging** and slides `(5,2)` back to `(5,3)` to meet the `≡ 0` Shutter (`5 + 2 = 7 ≥ 6` starves even Shutters and shaves odd Shutters to `1`) → **Victory on tick 50 with 3/18 HP** (T11 flex & 1-turn delay match).

## Playtest & Anti-Cheese Verification
- **Zero-shield & Pulse-ring bypasses closed:** Passive play and unshielded Period-2 Ring + Turn-11/12 Portal→Cannon cash-out dumps die on tick 12; all 6 static Heavy-Clamp pairs with a Pulse Period-2 Ring (including odd-ring, Boost-ring, and T18/20/22 dumps) lose on ticks `17–23` (`≤ 116/124` dealt).
- **Gap-dodging rings & unadapted builds lose:** Combiner-free gap-dodging Period-3 Resonator Rings (with/without side Boost Cannon, boosted output, Portal→Cannon dumps, or Capacitor-merged `+6/lap` rings) all lose on ticks `18–22`. Phase-1-only static builds and Phase-2-adapted builds that skip Turn 17's Overflow answer lose on **tick 22**.
