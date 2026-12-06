# L10 — The Clockmaker ☠

> **Arc 3 · Level 10** · `Boss ☠` · **Board:** 7×6 (L) · **Mana:** 5 · **HP:** You 22 vs. Rival 136 · **Rival:** *The Clockmaker*

![L10 The Clockmaker](./l10-the-clockmaker.png)

## Concept Taught ("Aha!")
> *"I can read any clock, retune mine live, and know when to stop dodging."*

Arc 3's **grand finale** on an open 7×6 board with `5M`/turn (matching the boss weld's cost), three **unlocked starter cores** — `Pulse Core (1,5)`, `Heavy Core (3,5)`, and a **staggered east `Heavy Core` at `(5,4)`** (1 row closer so their straight North lanes arrive 1 tick apart, making `Tuning Fork` and `Sync Gate` visibly latch and hold `≥ 1` tick every cycle!) — and a trimmed **24-card Bin** debuting the 5-cell U-welded **Tuning Fork** (`5M`: two `Sync Gate` tines welded beneath a `Resonator`'s wings, latching `(a, b)` and releasing `a | a+b | b` north on one tick worth `2(a + b)`). Zero Cryo or Armor anywhere: the entire boss fight is pure clockwork rhythm, tempo shifts, and choosing whether to **meet the wall** to starve Overflow or bank a Capacitor shield against its return.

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
- **Curated Bin (24 cards, `5M`/turn — every non-pipe card earns a verified winning role):** `Tuning Fork` (`5M`), `Resonator` (`4M`), `Capacitor` (`2M`), `Sync Gate` (`2M`), `Portal In` (`1M`), `Portal Out` (`1M`), `Boost Cannon` ×2 (`3M`), `Split Guard` (`3M`), `Rail Cannon` ×3 (`2M`), `Aegis Clamp` ×3 (`2M`), `Straight Pipe` ×5 (`1M`), `Elbow Pipe` ×4 (`1M`). Trimmed `Fuse Cannon`, `Crossover` ×2, `Alternator Gate`, `Splitter`, 2nd `Capacitor`, and 2nd `Portal In`; zero `Combiner`, zero `Booster Coil`, zero Arc 2 compounding engines, zero Cryo/Armor.
- **Line 1 — `Tuning Fork` Wall-Breaker ("Meet the Wall", Hint 3 literal, zero Portal, zero live retunes):** `Boost Cannon (1,4)-(1,3)` sits above `Pulse (1,5)` (`4` on every even tick). `Pipe (3,4)` feeds `Tuning Fork (4,2)`'s left tine while east `Heavy (5,4)` plugs straight into its right tine (visibly holding 1 tick every cycle before `sync_release`!). `Resonator (2,1)` bridges the left wing into `Clamps (2,0) & (3,0)` (`⛨ 6` = 100% Phase 2/3 Strike immunity); core `(4,2) → Pipe (4,1) → Elbow (4,0) → Rail Cannon (5,0)` lands `6` on every `≡ 0` Shutter (`0` Overflow!), while right wing `(5,2) → Rail Cannon (5,1)` fires `3` into every `≡ 1` gap → **Victory on tick 48 with 6/22 HP** (`0` Overflow; Fork-first & 1-turn delay match; ablation without Fork loses tick 20 at `77/136` rival HP).
- **Line 2 — `Resonator` Mainspring Ring + Defense:** `Heavy (5,4) → Pipe (5,3)` drives a period-3 Portal Mainspring Ring at `Resonator (4,2)` landing climbing volleys (`9 → 12 → 15 → … → 33`) on every `≡ 0` Shutter (`0` Overflow), while `Heavy (3,5)` (rotated West) guards `≡ 2` Strikes (`⛨ 3`) and `Pulse (1,5)` guards even ticks (`⛨ 2`) → **Victory on tick 36 with 6/22 HP** (1-turn delay matches).
- **Line 3 — Live Re-Phase (Read → Dodge → Stop Dodging; no Fork, no Ring):** Turn 1 slides east `Heavy (5,4) → (5,5)` so `Resonator (4,4)` bridges both Heavy Cores into Phase-1 `Pipe (4,3) → Rail Cannon (4,2)` and twin `Boost Cannon`s `(3,3)/(5,3)` while Pulse Clamp guards Phase 1. Turn 13 swaps `Pipe (4,3) → Clamp (4,3)` (`⛨ 6` Strike immunity); Turns 13–16 slide both Boost Cannons up to `(3,2)/(5,2)` to dodge Phase 2's Shutter and swap Pulse Clamp to `Rail Cannon`; Turn 17 **stops dodging** and slides `(5,2)` back to `(5,3)` (`5` on `≡ 0` Shutter) → **Victory on tick 49 with 7/22 HP** (1-turn delay matches; unhurried one-edit-per-turn wins tick 52 at `6/22 HP`; skipping Turn 17 dies to Overflow on tick 25).
- **Line 4 — `Sync Gate` Fork-less Wall-Breaker:** `Sync Gate (4,3)-(5,3)` latches both uneven Heavy Cores (right gate visibly holds 2 ticks every cycle!) into `2 × Boost Cannon (4,1)-(4,0) & (5,1)-(5,0)`, landing `5 + 5 = 10` on every `≡ 0` Shutter (`0` Overflow across 7 cycles!), paired with `Pulse → Resonator (1,4) → Split Guard (2,2)` + Turn-13 Clamp slide → **Victory on tick 34 with 7/22 HP** (ablation replacing `Sync Gate` with pipes breaks the volley and leaks Overflow).
- **Line 5 — `Capacitor` Overflow-Dodge Line:** `Heavy (5,4)` (rotated East) runs a gap-dodging period-3 Portal Ring whose `Boost Cannon (4,1)-(4,0)` lands 100% of Phase 3 damage outside `≡ 0` ticks (letting 6 full `6`-Overflow returns fire on `≡ 1`: `19, 22, 25, 28, 31, 34`!) while its right wing clamps `≡ 2` Strikes (`⛨ 3`). `Heavy (3,5) → Split Guard (3,4)` adds `⛨ 2` on `≡ 2` (100% Phase 2/3 Strike immunity) and merges with `Pulse` (Turn 13/15 retune) inside `Capacitor (2,2) → Aegis Clamp (2,1)`, blocking `≥ 4` (`6/4/6/4/6/4`) of every `≡ 1` Overflow return → **Victory on tick 35 with 10/22 HP** (T13; `8/22 HP` on T15, `6/22 HP` on 1-turn delay; removing `Capacitor` loses tick 25, removing `Split Guard` loses tick 34).

## Playtest & Anti-Cheese Verification
- **Zero-shield & Pulse-ring bypasses closed:** Passive play and unshielded rushes (including Turn-11/12/14 Portal→Cannon dumps and unshielded Fork) die on **tick 14**; pre-Phase-3 Turn-16 phase-skip dumps die on **tick 17** (`≥ 60/136` rival HP); static Pulse Period-2 Rings and non-Phase-2-adapted Heavy-Clamp pairs all lose cleanly.
- **Overflow-ignoring races & gap-dodgers closed:** Fork→Resonator+Ring Overflow-ignoring races die on **tick 22** (`≥ 8–12` rival HP standing); gap-dodging Period-3 Rings without an Overflow answer die on **tick 23**; Phase-1-only builds die on **tick 19**; Line 3 without Turn 17's stop-dodging dies on **tick 25**.
