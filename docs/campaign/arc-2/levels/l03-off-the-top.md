# L03 — Off the Top

> **Arc 2 · Level 03** · `Intro` · **Board:** 5×4 (S) · **Mana:** 4 · **HP:** You 7 vs. Rival 9 · **Rival:** *The Skimmer*

![L03 Off the Top](./l03-off-the-top.png)

## Concept Taught ("Aha!")
> *"Skim a `1` off the Heavy's `3` (`3 → 2 + 1`), and let that tiny `1` ride the rails: `1 → 2 → 4`. The little orb gets the FULL momentum ride — so the `2` can strike while the `1` becomes a big shield."*

Introduces **Skim Pipe** (`2M`) on an open 5×4 floor with only a locked **Heavy Core** `(2, 3)` pre-built (no **Splitter** in the Bin). Momentum bonuses (`+1, +2, +3…`) depend only on streak length, not starting orb size — so peeling a `1` off at the root turns a single core into both an attack lane and a fat beat-aligned shield.

## Rival Machine & Teaser
- **The Skimmer** (static, 100% `rivalTwin` hardware): displays two Heavy-fed Skim lines side by side — the **right way** and the **wrong way** round:
  - **Left Line (the lesson):** `Heavy → Skim` sends main `2 → Momentum Rail (3) → Rail Cannon` (**3 dmg on ticks `4, 7, 10, 13…`**, `≡ 1 mod 3`), while the skimmed `1 → Momentum Bend → Momentum Rail (1 → 2 → 4) → Aegis Clamp` (**`⛨ 4` on ticks `5, 8, 11…`**, `≡ 2 mod 3`).
  - **Right Line (the foil):** Swaps the jobs — main `2 → Rail → ⛨ 3` (`≡ 1`) and bare skimmed `1 → Elbow → Pipe → 1-chip` (`≡ 2`). Leaves only `≡ 0 mod 3` (`6, 9, 12`) unguarded!

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (7 cards, `4M`/turn):** `Skim Pipe` (`2M`), `Momentum Rail` ×2 (`1M`), `Momentum Bend` (`1M`), `Rail Cannon` (`2M`), `Aegis Clamp` (`2M`), `Straight Pipe` (`1M`, decoy seam).
- **Intended Line (6 symmetric layouts):** Seat `Skim Pipe` directly on `Heavy Core (2, 3)` (`3 → 2 + 1`):
  - **Main `2`:** `1` Momentum Rail (`2 → 3`) into `Rail Cannon` — lands **3 dmg** on the open window (`6, 9, 12`: `3 + 3 + 3 = 9`).
  - **Skimmed `1`:** `2` momentum tiles (`Momentum Rail + Momentum Bend`, `1 → 2 → 4`) into `Aegis Clamp` — lands **`⛨ 4` on ticks `7, 10`** directly onto the rival's 3-hits.
  - Absorbs the initial tick-4 hit and three 1-chips → **Victory on tick 12 with 1/7 HP**.

## Playtest & Anti-Cheese Verification
- **Exhaustive static sweep (~3,200 builds):** Exactly the 6 symmetric intended layouts win.
- **Wrong order / swapped jobs lose:** Putting a rail *before* `Skim Pipe` leaves the skimmed `1` one tile late (shielding the 1-chip instead of the 3-hit); swapping jobs (main `2` into `⛨ 5`, skimmed `1` into `2`-dmg) leaves The Skimmer at `3 HP` on tick 14; inserting `Straight Pipe` breaks the streak; pure offense races die on tick 7 (`3 + 1 + 3 = 7`) before scoring enough.
- **Closed no-Skim rail reseat micro:** At `7 HP` (not `8 HP`), the unshielded `3 + 1 + 3` kills on tick 7 before a single-Heavy rail-reseat micro can reach tick 8.
