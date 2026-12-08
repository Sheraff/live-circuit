# L03 — Pickpocket

> **Arc 4 · Level 03** · `Intro` · **Board:** 5×4 (S+) · **Mana:** 4 · **HP:** You 7 vs. Rival 12 · **Rival:** *The Hauler*

![L03 Pickpocket](./l03-pickpocket.png)

## Concept Taught ("Aha!")
> *"Their big orb can become my big orb — and my shield too."*

Introduces the player's **Siphon** (`3M`) on a 5×4 board with one locked bottom-left **Pulse Core** at `(0, 3)` facing East (`2`-orbs on even ticks `2, 4, 6…`), zero `Cryo Rail`, and zero `Booster Coil` / `Heavy Core` / `Capacitor`. Because `Siphon` scans **front-to-back** and ignores charge banked inside a `Capacitor` (`storedValue > 0, orb === null` — the **Capacitor Vault rule**), firing on even ticks keeps robbing `2`-orb decoys crossing `(2, 3)`. Routing a **3-step odd-tick feed** triggers `Siphon` on ticks `5, 7, 9, 11, 13…` right after each decoy clears — snatching The Hauler's released **`12`-orb** whole and splitting it (`Splitter`) into **`6` shield** (absorbing the far-left `8`-dmg Counter-Swing) and **`6` damage** (punching `4` HP through its continuous `⛨ 2` Wall).

## Rival Machine & Teaser
- **The Hauler** (static, 100% honest `rivalTwin` hardware ONLY, zero clashes/spills, recalling Arc 3's `enemy_capacitor`):
  - **Center Haul Lane (`x=2..4`):** Twin feeds (`Pulse (3,0) → Elbow (2,0)` [`2`] and `Pulse (4,1) → +2 Adder (3,1)` [`4`]) bank `Σ6` inside `enemy_capacitor (2,1)` on ticks `3, 7, 11, 15` (Vault locked — `siphon_miss`!) and **release a `12`-orb on ticks `5, 9, 13, 17`**, walking through `Elbow (2,2)` into `Rail Cannon (3,2)` for `12` dmg on `7, 11, 15, 19` if unstolen.
  - **Front Decoy + Odd-Tick Wall (`y=3`):** `Pulse (3,3) → Conduit (2,3) → Barrier (1,3)` marches a **`2`-orb decoy across `(2, 3)` on every even tick** (`2, 4, 6, 8…`) directly in front of the Capacitor before raising `⛨ 2` on odd ticks (`3, 5, 7, 9…`).
  - **Even-Tick Wall (`x=4`):** `Pulse (4,2) → Barrier (4,3)` raises `⛨ 2` on even ticks (`2, 4, 6, 8…`) so a continuous `⛨ 2` Wall holds every tick from tick 2 onward.
  - **Far-Left Counter-Swing (`x=0..1`):** `Rotary Core (1,0)` alternates South into `Barrier (1,1)` (`1, 5, 9, 13`) and West through `Elbow (0,0) → +2 Adder (0,1) → 2× Doubler (0,2) → Rail Cannon (0,3)` for **`8` dmg on ticks `7, 11, 15, 19`**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (8 cards, `4M`/turn — zero `Cryo Rail`, every non-pipe card strictly required):** `Siphon` (`3M`), `Splitter` (`2M`), `Aegis Clamp` (`2M`), `Rail Cannon` (`2M`), `Straight Pipe` ×2 (`1M`), `Elbow Pipe` ×2 (`1M`).
- **Intended Hint-3 Build (`11M` across Turns 1–3):**
  - **Turn 1 (`4M`):** `Straight Pipe (1, 3)` + `Siphon (2, 2)` (input S, side out E).
  - **Turn 2 (`3M`):** `Elbow Pipe (2, 3)` (W→N) + `Splitter (3, 2)` (input W, outputs N & S).
  - **Turn 3 (`4M`):** `Rail Cannon (3, 1)` (in S) + `Aegis Clamp (3, 3)` (in N).
  - **Execution:** Odd-tick Siphon steals `12`-orbs on ticks `5, 9, 13` (observing clean Vault `siphon_miss` on `7, 11, 15`), splitting each into `⛨ 6` vs. `8` Counter-Swing (`7 → 5 → 3 → 1 HP`) and `6` vs. `⛨ 2` (`12 → 8 → 4 → 0 HP`) → **Victory on tick 15 with 1/7 HP** (`0` clashes).
- **Alternate Legal Routings:** Swapped Clamp/Cannon positions, 2-elbow upright `Splitter` variants, and upright-then-`rotatePiece` builds all win cleanly.

## Playtest & Anti-Cheese Verification (`17/17` Vitest tests)
- **Passive, direct-fire, and decoy-trap losses closed:** Passive play and naive direct shooting without `Siphon` lose on **tick 7**; early 2-step or over-extended 4-step front-row Siphons fire on even ticks, steal only `2`-orb decoys, and lose on **tick 7**.
- **Vault rule, column swaps, single-job & dump checks verified:** Probing `enemy_capacitor (2,1)` on tick 3 confirms `storedValue: 6, orbValue: null` yields `siphon_miss`; shifting `Siphon` left, right, or onto col 0 loses on **tick 7**; pure-offense loot (no `Aegis Clamp`), pure-defense loot (no `Rail Cannon`), 8-card sloppy dumps, and deleting any single non-pipe Bin card all lose cleanly.
