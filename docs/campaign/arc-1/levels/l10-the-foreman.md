# L10 — The Foreman ☠

> **Arc 1 · Level 10** · `Boss ☠` · **Board:** 6×5 (L) · **Mana:** 4 · **HP:** You 19 vs. Rival 48 · **Rival:** *The Foreman*

![L10 The Foreman](./l10-the-foreman.png)

## Concept Taught ("Aha!")
> *"I can read a complex multi-phase rival contraption, build my own full Arc 1 engine, and outplay mid-fight shifts live!"*

Arc 1's grand finale: a 6×5 yard framed by two front-centre pylons `(2, 0)` & `(3, 0)` with two **unlocked starter cores already on the board**: `Heavy Core` `(1, 4)` and `Twin Bus` `(3, 4)/(4, 4)`. You get `4M`/turn and a 10-card Bin that completes the Arc 1 toolkit (unlocking **Twin Bus**, **Boost Elbow**, and **Split Guard**). Both starter cores warm up on cadence 3 (first orbs tick 3, then `6, 9…`), so Turn 1 goes straight into building lanes on them. Every natural 3-tile shield lane on a seed (`Split Guard`, or `Boost Elbow → Aegis Clamp`) raises its shield on ticks `6, 9, 12…`. That is **the beat**, and it is exactly where every Foreman hit lands.

## Rival Machine & Teaser
- **The Foreman** (100% `rivalTwin` hardware, 5 grace ticks, 3 scripted shifts telegraphed 3 turns ahead on the Time Spine, teasing Arc 2's **Resonator**). It runs two `Shield Switch` wings, each fed by its own `Heavy Core`. Every other orb drops to the wing's cannon and the rest go into its clamp. The wings are spun up 3 ticks apart, so they **take turns on the beat**: every rival hit lands on a tick `≡ 0 (mod 3)` and every rival shield goes up between beats (`≡ 2`).

  ```
        x=0   x=1   x=2   x=3   x=4   x=5
  y=0    .    HVY    .    HVY    .     .     HVY = Heavy Core (East bolted T2, West T5)
  y=1    .    +2     .     ║     .     .     +2 = Booster Coil (West feed swap, T5)
  y=2   SHD   ALT   SHD   ALT    .     .     ALT+SHD = Shield Switch (clamp on its West side)
  y=3    .     ║     .    WNG   RES   WNG    RES = Resonator (T10: core (4,3), wings (3,3)/(5,3))
  y=4    .    DMG    .    DMG   DMG    .     DMG = cannon (centre-East (4,4) arrives with the Resonator)
  ```
  - **Spin-Up (Turn 2, telegraphed Turn 1):** Bolts its East `Heavy Core` onto `(3, 0)`. The East Switch hits **3** on ticks `6, 12, 18…` and raises `⛨ 3` on ticks `8, 14, 20…`.
  - **Phase 2 (Turn 5, telegraphed Turn 2):** The West wing joins: a West `Heavy Core` at `(1, 0)` plus a `Booster Coil` swapped into its feed. The West Switch hits **5** on ticks `9, 15, 21…` and raises `⛨ 5` on ticks `11, 17, 23…`. From here on there is a rival hit on **every** beat.
  - **Phase 3: Permanent Resonance Storm (Turn 10, telegraphed Turn 7):** The East pipe comes out and a real **Resonator** is bolted across the East wing (core `(4, 3)` plus a fresh cannon at `(4, 4)`). Every East orb still lands AND echoes into an extra shot on the same beat, so the East beats become `3 + 3 =` **6** on ticks `12, 18, 24…`, trading beats with the West's **5** on `15, 21, 27…`. **The Resonator never leaves:** no burnout, it storms until the fight ends.
- **Why shields win:** the storm arrives in blockable chunks (5–6 per beat) right on your shield beat. A `Split Guard`'s `⛨ 3` cuts each beat to 2–3, and an `Aegis Clamp`'s `⛨ 4` cuts it to 1–2. A zero-shield build eats the full `3 + 5 + 6 + 5 = 19` by tick 15 and dies there. No zero-shield machine can deal more than `4 × 11 = 44` by then.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (10 cards, `4M`/turn):** `Booster Coil`, `Splitter`, `Split Guard`, `Boost Cannon`, `Boost Elbow`, `Shield Switch`, `Alternator Gate`, `Elbow Pipe`, `Rail Cannon`, `Aegis Clamp`. There is no third producer in the Bin.
- **Line 1 — Static Split Guard Machine:** `Heavy Core → Booster Coil → Split Guard (⛨ 3 / 3 on) → Boost Cannon (5)` + `Twin Bus → Boost Elbow → Rail Cannon (4)`. The `⛨ 3` lands on every storm beat. **Victory on tick 21 with 7/19 HP.**
- **Line 2 — Hammer + Clutch Flip:** `Heavy → Booster → Boost Cannon (7)` + `Twin Bus → Boost Elbow → Rail Cannon (4)`, with an `Aegis Clamp` parked opposite the elbow. ONE live `F` (`1M`) on Turn 7, when the Resonator enters the Spine, swings Twin Bus into a `⛨ 4` on every storm beat. **Victory on tick 24 with 7/19 HP.** The flip window is forgiving:

  | Flip on turns | Result |
  |---|---|
  | `4–6` | tick 24, 10 HP |
  | `7–9` | tick 24, 7 HP |
  | `10–12` | tick 21, 5 HP |
  | `13–15` | tick 21, 1 HP (desperate, still a win) |
  | `16+` | too late, dead on tick 15 |
- **Line 3 — Splitter Burst + Bulwark:** `Heavy → Booster (5) → Splitter (3/3)` into synced `Elbow → Rail Cannon (3)` + `Boost Cannon (5)`, plus a static `Twin Bus → Boost Elbow → Aegis Clamp (⛨ 4)`. **Victory on tick 22 with 12/19 HP.**
- **Bonus — Static Bulwark Hammer:** `Heavy → Booster → Boost Cannon (7)` + a static `Twin Bus → Boost Elbow → Aegis Clamp (⛨ 4)`, with zero flips. **Victory on tick 24 with 10/19 HP.**

## Playtest & Anti-Cheese Verification
- **Human-forgiving build verification:** All three primary lines win cleanly (`18–28` ticks, `4–14` HP) across **`30+` natural lane build orders** AND with **any 1-turn hesitation** on turns 2–5:

  | Line | Ticks | HP |
  |---|---|---|
  | Split Guard | `21–22` | `4–7` |
  | Hammer + flip | `24–27` | `6–7` |
  | Splitter Burst | `22–25` | `9–12` |
- **On-beat storm:** Every rival hit lands on a tick `≡ 0 (mod 3)`, with a hit on every beat from tick 9 on. The permanent Resonator echoes every East orb (ticks `11, 17, 23, 29…`), and it is still bolted on at tick 45. Every rival shield lands between beats.
- **Closed Twin Bus reseat spam:** `Twin Bus` enforces `initialCountdown = cadence = 3` (it warms up like any core), so pulling and re-placing it every odd turn never fires a single orb.
- **Closed all 16 zero-shield pure-offense allocations (`216` distinct schedules):** This covers every allocation of `Booster Coil`, `Boost Elbow`, `Boost Cannon`, and `Rail Cannon` across `Heavy Core` & `Twin Bus` (seeds in place or swapped, every build order). Each one dies on **tick 15** exactly. The fastest (11 on every beat) leaves The Foreman alive at **4 HP**.
- **Clean rival shifts & no single-lane cheese:** Every removed rival piece (the West feed pipe and the East wing pipe, never the Resonator) is verified empty at swap time. Passive play, naive cannon-on-seed rushes, a 9-dmg fully boosted single lane, the unflipped Hammer, and the unshielded Splitter Burst all lose.
