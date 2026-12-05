# L09 — The Governor ☠

> **Arc 2 · Level 09** · `Boss ☠` · **Board:** 6×5 (L) · **Mana:** 5 · **HP:** You 28 vs. Rival 105 · **Rival:** *The Governor*

![L09 The Governor](./l09-the-governor.png)

## Concept Taught ("Aha!")
> *"Read which Arc 2 lever each phase demands, snap together a reactor with `Flywheel Base`, and protect your engine against a piercing full-column `Cryo Rail`!"*

Arc 2's grand finale on a 6×5 board with `5M`/turn, two **unlocked Heavy Core seeds** already on the back row — guard seed `(0, 4)` and reactor seed `(2, 4)` — and a 15-card Bin debuting the welded **Flywheel Base** (`3M`, Combiner + reversed Splitter in one 2-tile bar). Because the reactor seed sits directly under the Governor's dormant **Cryo Rail** in column 2, the level's core architectural choice is staring you in the face from Turn 1: **armor in**, **route around**, or **adapt live**.

## Rival Machine & Teaser
- **The Governor** (100% `rivalTwin` hardware, 4 escalating phases, zero pieces ever removed, teasing Arc 3's piercing **Cryo Rail**):

  ```
        x=0   x=1   x=2   x=3   x=4   x=5
  y=0    .     .   (PLS)   .   (HVY)   .      (…) = bolted on by a scripted shift
  y=1   HVY    .   SPUR    .   SPUR  (HVY)    HVY = Heavy Core, PLS = Pulse Core
  y=2   MOM    .   SPUR    .   SPUR   MOM     SPUR = Rail Spur, MOM = Momentum Rail
  y=3    ║     .     ║     .     ║     ║      ║ = Straight Pipe
  y=4   DMG    .    SLW    .    SHD   DMG*    SLW = piercing Cryo Rail, SHD = Aegis Clamp
                                              DMG* = East swarm cannon (swung off T13–T33)
  ```
  - **Phase 1 — Swarm (Turn 1 + East core bolted Turn 2):** Twin `Heavy → Momentum Rail` lanes hit **4 dmg on `≡ 1 mod 3`** (`4, 7, 10…`) and **4 dmg on `≡ 2 mod 3`** (`5, 8, 11…`) — two beats out of three against `28 HP`. Hard shield check: zero-shield builds die on tick 13.
  - **Phase 2 — Wall (Turn 7):** Bolts a `Heavy Core` onto its `Rail Spur` barrier lane (`x=4`) → **`⛨ 6` on ticks `11, 14, 17…`** (`≡ 2 mod 3`), shutting down unscaled Heavy lines.
  - **Phase 3 — Jam (Turn 13, permanent):** Bolts a `Pulse Core` onto the dormant `Cryo Rail` over **column 2** and swings its East swarm cannon off-lane. From tick 17, a `5`-orb fires a **piercing full-column Cryo beam (2-tick freeze)** every other tick — freezing *every* occupied tile down column 2 until it hits **Armor** (`Overclock Arm`'s counterweight).
  - **Phase 4 — Overdrive (Turn 34):** Swings the East swarm cannon back on-lane (`4`-hits on `≡ 2` return on tick 35), ending frozen or stalled engines by tick 37.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (15 cards, `5M`/turn):** `Flywheel Base` (`3M`), `Overclock Arm` (`3M`), `Momentum Bend` ×3 (`1M`), `Rail Spur` (`2M`), `Skim Pipe` (`2M`), `Splitter` (`2M`), `Combiner` (`2M`), `Rail Cannon` ×2 (`2M`), `Aegis Clamp` ×2 (`2M`), `Straight Pipe` (`1M`), `Elbow Pipe` (`1M`). No extra core in the Bin; no loose `Momentum Rail`.
- **Line 1 — Armor In (Armored Runaway Reactor):** Guard seed `(0, 4) → Aegis Clamp` (`⛨ 3` on `≡ 1`). On reactor seed `(2, 4)`: `Flywheel Base (2, 3)` capped by `Overclock Arm (2, 2)` — its **Armor counterweight lands at `(2, 1)`** fronting column 2 — exiting via `Momentum Bend (4, 3) → Rail Spur → Rail Cannon (4, 0)`. The piercing Cryo beam stops cold on the Armor; the reactor behind it never freezes → **Victory on tick 28 with 7/28 HP** (20/20 natural build orders & hesitations win).
- **Line 2 — Route Around (Heavy Gear-Ratio Ring):** Guard seed `(0, 4) → Aegis Clamp`. Shift reactor seed to `(3, 4)`, build `Flywheel Base (3, 3)` + two `Momentum Bends` → `Bend (5, 3) → Rail Spur → Rail Cannon (5, 0)`. Column 2 stays empty so the beam whiffs → **Victory on tick 29 with 7/28 HP** (20/20 build orders & hesitations win).
- **Line 3 — Live Adapt:** Build the Gear-Ratio ring straight on column 2 and, once Phase 3 bolts on (Turns `13–17`), drop `Overclock Arm` at `(2, 1)` so its Armor sits at `(2, 0)` (one edit) → **Victory on tick 29 with 7/28 HP** (even reacting *after* the first freeze on Turns `18–19` recovers to win on **tick 34 with 5/28 HP**).

## Playtest & Anti-Cheese Verification
- **Human-forgiving build verification:** All three lines win cleanly across varied build orders and 1-turn hesitations.
- **No junk-pipe decoy cheese:** Because `Cryo Rail` pierces every non-Armor tile in column 2, parking a `1M` `Straight Pipe` in front of an unprotected column-2 reactor freezes *both* the pipe and the reactor behind it → defeat.
- **Closed zero-shield & unscaled lines:** Every zero-shield race (including staggered & merged twin-Heavy Combiner sprints, static Momentum → Overclock Arm, Skim splits, manual valves, and Bend ping-pong), every unarmored column-2 reactor, and every reactor-free Heavy momentum snake lose decisively.
