# L10 — The Foreman ☠

> **Arc 1 · Level 10** · `Boss ☠` · **Board:** 6×5 (L) · **Mana:** 4 · **HP:** You 28 vs. Rival 48 · **Rival:** *The Foreman*

![L10 The Foreman](./l10-the-foreman.png)

## Concept Taught ("Aha!")
> *"I can read a complex multi-phase rival contraption, build my own full Arc 1 engine, and outplay mid-fight shifts live!"*

Arc 1's grand finale: a 6×5 yard framed by two front-centre pylons `(2, 0)` & `(3, 0)` with two **unlocked starter cores already on the board** — `Heavy Core` `(1, 4)` and `Twin Bus` `(3, 4)/(4, 4)` — `4M`/turn, and a 10-card Bin completing the Arc 1 toolkit (unlocking **Twin Bus**, **Boost Elbow**, and **Split Guard**). Both starter cores warm up on cadence 3 (first orbs tick 3, then `6, 9…`), so Turn 1 goes straight into building lanes on them.

## Rival Machine & Teaser
- **The Foreman** (100% `rivalTwin` hardware, 3 grace ticks, 4 scripted shifts telegraphed 3 turns ahead on the Time Spine, teasing Arc 2's **Resonator**):
  - **Spin-Up (Turn 2, telegraphed Turn 1):** Bolts on its East `Heavy Core` at `(3, 0)` (fires on ticks `2, 5, 8…`).
  - **Phase 1 (ticks 1–7):** West `Shield Switch` (2 dmg ticks `4, 8, 12…`; `⛨ 2` ticks `5, 9, 13…`) + East `Heavy → Split Guard` (`⛨ 2` ticks `5, 8, 11…`; 2 dmg ticks `6, 9, 12…`).
  - **Phase 2 (Turn 8, telegraphed Turn 5):** Swaps its East feed pipe for a `Booster Coil` (`5 → 3 & 3`), upgrading East to **`⛨ 3` and 3 dmg**.
  - **Phase 3 — Resonance Storm (Turn 10, telegraphed Turn 7):** Pulls both wing pipes and bolts a real **Resonator** across both wings (`x=1` / `x=3`, core `x=2`) with a fresh centre cannon — every wing orb still lands AND echoes into an extra centre shot (`6` dmg on East beats, and `3 + 2 + 5 = 10` dmg on tick 12 when both wings ring together).
  - **Phase 4 — Overload Burnout (Turn 17, telegraphed Turn 14):** The Resonator overloads and burns out — the Foreman pulls it and its centre cannon and patches plain pipes back into both wings, exposing the boss at Phase 2 strength.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (10 cards, `4M`/turn):** `Booster Coil`, `Splitter`, `Split Guard`, `Boost Cannon`, `Boost Elbow`, `Shield Switch`, `Alternator Gate`, `Elbow Pipe`, `Rail Cannon`, `Aegis Clamp` (no third producer in Bin).
- **Line 1 — Static Split Guard Machine:** `Heavy Core → Booster Coil → Split Guard (3/3) → Boost Cannon (5)` + `Twin Bus → Boost Elbow → Rail Cannon (4)` → **Victory on tick 22 with 8/28 HP**.
- **Line 2 — Hammer + Clutch Flip:** `Heavy → Booster → Boost Cannon (7)` + `Twin Bus → Boost Elbow → Rail Cannon (4)` with an `Aegis Clamp` parked opposite the elbow; ONE live `F` (`1M`) on Turn 7 (when Phase 3 enters the Spine) swings Twin Bus into a 4-shield on every storm beat → **Victory on tick 24 with 7/28 HP** (forgiving flip window: turns `4–6` win tick 27 / 9 HP; turns `7–9` tick 24 / 7 HP; turns `10–12` tick 24 / 5 HP; turns `13–15` tick 21 / 2 HP; turn 16+ is too late).
- **Line 3 — Splitter Burst + Bulwark:** `Heavy → Booster (5) → Splitter (3/3)` into synced `Elbow → Rail Cannon (3)` + `Boost Cannon (5)` + static `Twin Bus → Boost Elbow → Aegis Clamp (4-shield)` → **Victory on tick 25 with 9/28 HP**.
- **Bonus — Static Bulwark Hammer:** `Heavy → Booster → Boost Cannon (7)` + static `Twin Bus → Boost Elbow → Aegis Clamp (4-shield)` (zero flips) → **Victory on tick 27 with 9/28 HP**.

## Playtest & Anti-Cheese Verification
- **Human-forgiving build verification:** All three primary lines win cleanly (`18–28` ticks, `4–14` HP) across **`30+` natural lane build orders** AND with **any 1-turn hesitation** on turns 2–5.
- **Closed Twin Bus reseat spam:** `Twin Bus` enforces `initialCountdown = cadence = 3` (warms up like any core), so pulling and re-placing it every odd turn never fires a single orb.
- **Closed all 16 zero-shield pure-offense allocations (`150+` distinct schedules):** At `28 vs. 48` HP, every allocation of `Booster Coil`, `Boost Elbow`, `Boost Cannon`, and `Rail Cannon` across `Heavy Core` & `Twin Bus` (seeds in place or swapped, every build order) dies inside the storm — the fastest dies on tick 16 with The Foreman alive at **6 HP**.
- **Clean rival shifts & no single-lane cheese:** Every removed rival piece is verified empty at swap time; passive play, naive cannon-on-seed rushes, a 9-dmg fully boosted single lane, unflipped Hammer, and unshielded Splitter Burst all lose.
