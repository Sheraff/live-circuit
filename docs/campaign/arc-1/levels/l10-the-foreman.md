# L10 — The Foreman ☠

> **Arc 1 · Level 10** · `Boss ☠` · **Board:** 6×5 (L) · **Mana:** 4 · **HP:** You 24 vs. Rival 70 · **Rival:** *The Foreman*

![L10 The Foreman](./l10-the-foreman.png)

## Concept Taught ("Aha!")
> *"I can read a complex multi-phase rival contraption, build my own full Arc 1 engine, and outplay mid-fight shifts live!"*

Arc 1's grand finale: a 6×5 yard framed by two front-centre pylons `(2, 0)` & `(3, 0)` with **two unlocked starter `Heavy Core`s already on the board** at `(1, 4)` and `(3, 4)` — mirroring The Foreman's own twin `Heavy Core`s. You get `4M`/turn and a curated **8-card Bin** introducing the final two Arc 1 welds (**Boost Elbow** and **Split Guard**; every-other-beat parts `Shield Switch` and `Alternator Gate` are held out of the player Bin as strictly dominated against the Foreman's every-beat storm, while The Foreman still showcases two rival `Shield Switch` wings). Both starter cores warm up on cadence 3 (first orbs tick 3, then `6, 9…`), so Turn 1 goes straight into building lanes on them. Every natural 3-tile shield lane on either seed (`Split Guard`, or `Boost Elbow → Aegis Clamp`) raises its shield on ticks `6, 9, 12…`. That is **the beat**, and it is exactly where every Foreman hit lands.

## Rival Machine & Teaser
- **The Foreman** (100% `rivalTwin` hardware, 5 grace ticks, 3 scripted shifts telegraphed 3 turns ahead on the Time Spine, teasing Arc 3's **Resonator**). It runs two `Shield Switch` wings, each fed by its own `Heavy Core`. Every other orb drops to the wing's cannon and the rest go into its clamp. The wings are spun up 3 ticks apart, so they **take turns on the beat**: every rival hit lands on a tick `≡ 0 (mod 3)` and every rival shield goes up between beats (`≡ 2`).

  ```
        x=0   x=1   x=2   x=3   x=4   x=5
  y=0    .    HVY    .    HVY    .     .     HVY = Heavy Core (East bolted T2, West T5)
  y=1    .     ║     .     ║     .     .     ║ = conduit
  y=2   SHD   ALT   SHD   ALT    .     .     ALT+SHD = Shield Switch (clamp West)
  y=3    .    WNG   RES   WNG    .     .     T10: both wing pipes out → ONE enemy_resonator
  y=4    .    DMG   DMG   DMG    .     .     (core (2,3), wings (1,3) & (3,3)) + centre cannon (2,4)
  ```
  - **Spin-Up (Turn 2, telegraphed Turn 1):** Bolts its East `Heavy Core` onto `(3, 0)`. The East Switch hits **3** on ticks `6, 12, 18…` and raises `⛨ 3` on ticks `8, 14, 20…`.
  - **Phase 2 (Turn 5, telegraphed Turn 2):** The West wing joins with its own `Heavy Core` at `(1, 0)`. The West Switch hits **3** on ticks `9, 15, 21…` and raises `⛨ 3` on ticks `11, 17, 23…`. From here on there is a rival hit on **every** beat.
  - **Phase 3: Permanent Resonance Storm (Turn 10, telegraphed Turn 7):** Both wing pipes `(1, 3)` and `(3, 3)` come out (both empty on that turn) and **one real `enemy_resonator`** is bolted across BOTH wings (core `(2, 3)` over a fresh centre cannon at `(2, 4)`). Every orb from EITHER wing echoes on the same beat, so every beat becomes **`3 + 3 = 6`** on ticks `12, 15, 18, 21…` (East, West, East, West…). **The Resonator never leaves:** it storms permanently until the fight ends.
- **Why shields win:** Unshielded, the Foreman deals `3 + 3 + 6 + 6 + 6 = 24` by **tick 18** — exactly your `24 HP`. Each storm beat (`3 + 3 = 6`) lands as one blockable volley right on your shield beat: a `Split Guard`'s `⛨ 3` halves it to `3`, and a `Boost Elbow → Aegis Clamp`'s `⛨ 5` cuts it to `1`. No zero-shield machine can deal more than `60` statically (or `63` via rotating a shared Boost Cannon) by tick 18 against `70 HP`.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (8 cards, `4M`/turn):** `Booster Coil`, `Splitter`, `Split Guard`, `Boost Cannon`, `Boost Elbow`, `Elbow Pipe`, `Rail Cannon`, `Aegis Clamp`. There is no third producer in the Bin.
- **Line 1 — Static Split Guard Machine:** `West Heavy → Booster Coil → Split Guard (⛨ 3 / 3 on) → Boost Cannon (5)` + `East Heavy → Boost Elbow → Rail Cannon (5)`. The `⛨ 3` lands on every storm beat → **Victory on tick 25 with 9/24 HP**.
- **Line 2 — Hammer + Clutch Flip:** `West Heavy → Booster → Boost Cannon (7)` + `East Heavy → Boost Elbow → Rail Cannon (5)`, with an `Aegis Clamp` parked opposite the elbow. ONE live `F` (`1M`) on Turn 7, when the Resonator enters the Spine, swings the East `Heavy Core` into a `⛨ 5` on every storm beat → **Victory on tick 33 with 13/24 HP**. The flip window is wide and forgiving:

  | Flip on turns | Result |
  |---|---|
  | `4–6` | tick 33, 16 HP |
  | `7–9` | tick 33, 13 HP |
  | `10–12` | tick 30, 11 HP |
  | `13–15` | tick 27, 7 HP |
  | `16–18` | tick 27, 2 HP (desperate, still a win) |
  | `19+` / never | too late, dead on tick 18 |
- **Line 3 — Splitter Burst + Bulwark:** `West Heavy → Booster (5) → Splitter (3/3)` into synced `Elbow → Rail Cannon (3)` + `Boost Cannon (5)`, plus a static `East Heavy → Boost Elbow → Aegis Clamp (⛨ 5)` → **Victory on tick 31 with 17/24 HP**.
- **Bonus — Static Bulwark Hammer:** `West Heavy → Booster → Boost Cannon (7)` + a static `East Heavy → Boost Elbow → Aegis Clamp (⛨ 5)`, with zero flips → **Victory on tick 33 with 16/24 HP**.

## Playtest & Anti-Cheese Verification
- **Human-forgiving build verification:** All three primary lines win cleanly (`20–36` ticks, `3–17` HP) across **`30+` natural lane build orders** AND with **any 1-turn hesitation**.
- **On-beat storm:** Every rival hit lands on `≡ 0 (mod 3)` (every beat from tick 9 on), every rival shield lands between beats (`≡ 2`), and the permanent `Resonator` bridges both wings for the rest of the fight.
- **Closed Heavy Core reseat spam:** Re-placing a `Heavy Core` restarts its cadence-3 warm-up (`initialCountdown = 3`), so pulling and re-placing every odd turn never fires a single orb.
- **Closed every zero-shield & pre-storm skip:** Every zero-shield allocation of the boost parts across both `Heavy Core` seeds (in every build order), rotating a shared `Boost Cannon` between both cores (`63` by tick 18, Foreman at `7 HP`), and blocking only tick 6 before flipping into pure offense (`67` by tick 21, Foreman at `3 HP`) all lose — you must shield the storm itself.
- **Clean rival shifts & no single-lane cheese:** Both removed wing pipes are verified empty at Turn 10. Passive play, 1-piece-per-seed rushes, a `9`-dmg fully boosted single lane, unflipped Hammer, and unshielded Splitter Burst all lose.
