# L02 — Cold Snap

> **Arc 4 · Level 02** · `Intro` · **Board:** 5×4 (S+) · **Mana:** 4 · **HP:** You 18 vs. Rival 24 · **Rival:** *The Drummer*

![L02 Cold Snap](./l02-cold-snap.png)

## Concept Taught ("Aha!")
> *"A Cryo lane in my machine is a metronome I impose on them."*

Introduces the player's **Cryo Rail** (`2M`) as a **permanent, wired-in component** of your contraption — zero hot-swaps required. Under uniform end-of-tick Cryo, firing base `Cryo Rail` (`d = 1`, orb `< 4`) every 2 ticks on even ticks (`2, 4, 6, 8…`) into The Drummer's cadence-2 `Pulse Core` freezes it on every odd tick (`3, 5, 7, 9…`), stretching its `6`-dmg heavy beat from cadence `2` (`5, 7, 9, 11, 13, 15…`) into cadence `4` (`5, 9, 13, 17…`) so **every single heavy strike lands squarely on your locked `⛨ 6` shield column**. Because a steady side cannon chips you down from column 4, you must split your free `Pulse Core` (`(1, 3)`) before boosting — feeding permanent `Cryo Rail` on the left and a boosted `Rail Cannon` (`3` dmg/beat) on the right.

## Rival Machine & Teaser
- **The Drummer** (static, 100% honest Arc 1 `rivalTwin` hardware ONLY, zero clashes/spills):
  - **Main Heavy Beat (`x=0..3`):** `Pulse Core (0,1) → +2 Adder (1,1) → +2 Adder (2,1) → Elbow (3,1) → Rail Cannon (3,2)` fires **`6` dmg on odd ticks** (`5, 7, 9, 11, 13, 15…`) — twice as fast as your locked 4-beat `⛨ 6` shield column.
  - **Steady Side Poke (`x=4`):** `Pulse Core (4,2) → Rail Cannon (4,3)` fires **`2` dmg on even ticks** (`2, 4, 6, 8, 10, 12, 14, 16…`), putting a real clock on Cryo-only turtling.
- **Player Starters (locked):**
  - **Free Action Core (`(1, 3)`):** Primed `Pulse Core` (starts holding `2`, facing North) between column 0 (rival producer) and open offense columns 2–3.
  - **Locked 4-Beat Shield Column (`x=4`):** Primed `Pulse Core (4,3) → Capacitor (4,2, flipped) → Booster Coil (4,1) → Aegis Clamp (4,0)` raises **`⛨ 6` on ticks `5, 9, 13, 17…`**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (6 cards, `4M`/turn — zero dead cards; every non-pipe card passes strict single-card deletion):** `Splitter` (`2M`), `Cryo Rail` (`2M`), `Booster Coil` (`2M`), `Rail Cannon` (`2M`), `Elbow Pipe` (`1M`), `Straight Pipe` (`1M`).
- **Intended Permanent-Cryo Build (Hint 3 literal, 2 turns, `8M` total):**
  - **Turn 1 (`4M`):** `Splitter (1, 2)` directly above the free core + `Cryo Rail (0, 2)` catching its West output — **left wired permanently** in column 0 for the entire fight (`4/4` heavy strikes 100% blocked on ticks `5, 9, 13, 17`).
  - **Turn 2 (`4M`):** `Booster Coil (2, 2)` catching the Splitter's East output + `Rail Cannon (3, 2)` catching the Booster (`1 → +2 = 3` dmg on `3, 5, 7, 9, 11, 13, 15, 17` = `24 HP`).
  - **Result:** **Victory on tick 17 with 2/18 HP** (`0` clashes, `0` spills).
- **Alternate Permanent-Cryo Lines:** 3-turn paced builds, alternate Turn-1 build orders, and 1-elbow offense routes also win cleanly.

## Playtest & Anti-Cheese Verification (`11/11` Vitest tests)
- **Passive play & naive races closed:** Passive play loses on **tick 11**; naive no-Cryo `Booster + Cannon` (deals `20/24`) dies on **tick 11**; old one-shot Turn-2 hot-swap leaves cadence `2` intact and dies on **tick 10**; Cryo-only (`d = 1` or boosted `d = 2` perma-freeze) deals `0` dmg and dies to the side poke on **tick 18**.
- **Column sensitivity & anti-dump verified:** Aiming Cryo at rival Boosters (cols `1–2`) or Cannon (col `3`) leaves the producer at cadence `2` → **Defeat**; boosting before splitting or boosting Cryo loses cleanly; plausibly wiring all 6 Bin cards delays Cryo or Cannon → **Defeat**.
