# L08 — Feedback Loop

> **Arc 4 · Level 08** · `Intro` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 44 vs. Rival 80 · **Rival:** *Feedback*

![L08 Feedback Loop](./l08-feedback-loop.png)

## Concept Taught ("Aha!")
> *"The rival's board is half of my value loop."*

Arc 4's **signature cross-board synthesis encounter** on a 5×5 board with two locked back-row starter cores (`Pulse Core (1, 4)` and `Heavy Core (3, 4)`). Feedback's wide-open center column is a reactive amplifier (`enemy_retaliation_core → +2 Adder → Rail Cannon`): racing raw guns loses because every blow you deal comes back `+2` bigger straight at your board. Instead, treat Feedback's center column as **half of your own escalation loop** — land an opening seed, steal its `+2`-grown retaliation orb whole in Step 6b with your **`2×1` `Hijack Cannon`** (or primitive `Siphon → Booster Coil → Rail Cannon` for `+4` per lap!), fire it straight back, and watch every consecutive lap climb (`3 → 5 → 7 → 9 → 11 → 20 → 22`) while guarding both flanking Cryo columns.

## Rival Machine & Teaser
- **Feedback** (static, 5×5, 100% honest `rivalTwin` hardware ONLY, zero clashes/spills):
  - **Cryo Turret + Steady Strike (`x=0..1`):** `Heavy (0,4) → Cryo Rail (1,4)` fires a 1-tick Cryo beam down column 1 on `2, 5, 8, 11…` (threatening your left starter `Pulse Core`), while `Pulse (1,0) → Conduit (1,1) → Rail Cannon (1,2)` deals `2` dmg on odd ticks `3, 5, 7, 9…`. Bouncing column 1's Cryo with `Reflector` stalls **both** the turret and the striker behind it.
  - **Exposed Reactive Amplifier (`x=2` — Star Column):** **`enemy_retaliation_core (2,2) → +2 Adder (2,3) → Rail Cannon (2,4)`** — 100% unarmored! Any HP Feedback loses on tick `T` emits on `(2, 2)` (Step 6), steps into `(2, 3)` and grows by `+2` on `T+1` (Step 5), and blasts you on `T+2` unless stolen in Step 6b or pre-frozen (`reactive_suppressed`, `❄⊘N`).
  - **Armored Overflow + Col-3 Cryo + Off-Beat Shield (`x=3..4`):** `Heavy (4,0) → Alternator (4,1)` alternates South (`+2 → Conduit → Barrier` raising `⛨ 5` on `5, 11, 17, 23…` — strictly OFF both 2-tick and 3-tick stolen returns so snowballing hits land unblocked!) and West (`Cryo Rail (3,1)` down column 3 on `6, 12, 18, 24…`). Behind `enemy_spacer (3,4)`, `enemy_overflow_core (3,2) → Rail Cannon (3,3)` fires unused `⛨ 5` on `6, 12, 18, 24…`.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (12 cards: 10 non-pipe across 9 distinct defs + 2 `Elbow Pipe`, `4M`/turn — zero dead cards; every non-pipe card passes strict single-card deletion):** `Hijack Cannon` (`4M`), `Siphon` (`3M`), `Armor Block` (`1M`), `Reflector` (`3M`), `Cryo Rail` (`2M`), `Retaliation Core` (`3M`), `Aegis Clamp` (`2M`), `Rail Cannon` ×2 (`2M`), `Booster Coil` (`2M`), `Elbow Pipe` ×2 (`1M`).
- **Signature Win 1 — Compact `2×1` `Hijack Cannon` Escalation Loop (Hint 3 literal):** `Reflector (1, 0)` + `Armor Block (3, 0)` + `Retaliation Core (0, 3) → Rail Cannon (0, 2)` (seed) + `Pulse (1, 4) → Elbow → Elbow → Hijack Cannon (2, 2)` + `Heavy (3, 4) → Aegis Clamp (3, 3)` → **Victory on tick 20 with 22/44 HP** (`0` clashes); stolen orbs strictly climb across **7 consecutive laps: `3 → 5 → 7 → 9 → 11 → 20 → 22`**. Alternate Hijack flavors (flipped behind Col 1 plate, or Heavy-seeded without `Retaliation Core`) also win with strictly climbing laps.
- **Signature Win 2 — Turbo Primitive `Siphon → Booster Coil → Rail Cannon` (NO `Hijack Cannon`):** `Reflector (1, 0)` + `Armor Block (3, 0)` + `Retaliation Core (0, 3) → Rail Cannon (0, 2)` + `Heavy → Elbow → Siphon (2, 3) → Booster Coil (2, 2) → Rail Cannon (2, 1)` + `Pulse → Aegis Clamp (1, 3)` → **Victory on tick 16 with 12/44 HP** (`0` clashes); stolen orbs strictly climb across **4 consecutive laps: `4 → 11 → 15 → 22`**.
- **Sibling Win 3 — Pre-Freeze `Cryo Rail` + `Reflector` + Col-4 Heist (NO `Hijack Cannon`):** `Reflector (1, 0)` + `Pulse → Booster Coil → Elbow → Cryo Rail (2, 2)` (perma-freezing `enemy_retaliation_core`, `30+` `reactive_suppressed` `❄⊘N` events) + `Heavy → Elbow → Siphon (4, 3) → Rail Cannon (4, 2)` + `Retaliation Core (0, 3) → Rail Cannon (0, 2)` → **Victory with 7/44 HP** (`0` clashes; swapping `Reflector` for `Armor Block` loses).

## Playtest & Anti-Cheese Verification (`13/13` Vitest tests)
- **Raw damage rushes, wrong columns, & full-Bin dumps closed:** Passive play loses on **tick 25** (`0` dmg dealt); raw damage rushes trigger Feedback's amplified retaliation and bleed out; parking `Hijack Cannon` in column 1 steals flat `2`-orbs and loses; plausibly placing all 12 Bin cards loses cleanly.
- **Strict single-card utility verified:** Deleting any single non-pipe card from its verified winning build flips Victory into Defeat.
