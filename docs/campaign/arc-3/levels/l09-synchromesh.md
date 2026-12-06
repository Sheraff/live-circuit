# L09 — Synchromesh ★

> **Arc 3 · Level 09** · `Pre-Boss ★` · **Board:** 6×6 (M/L) · **Mana:** 5 · **HP:** You 2 vs. Rival 112 · **Rival:** *Synchromesh*

![L09 Synchromesh](./l09-synchromesh.png)

## Concept Taught ("Aha!")
> *"My shields have to be a volley too."*

Arc 3's **pre-boss open showpiece** on a 6×6 yard with four **unlocked Pulse Cores** (`(0,4)`, `(1,5)`, `(2,4)` left; `(5,5)` right — all even parity), `5M`/turn, `2 HP`, and 7 grace ticks before the first volley on tick 8. With zero `Booster Coil`s in the Bin, every orb is even, so *any* shortfall below the rival's `8`-damage (ticks `8, 12`) or `12`-damage (tick `16+`) three-column volleys leaks `≥ 2` and is immediately lethal — forcing you to synthesize a pooled **`⛨ 12` defensive volley** on the exact even strike beat while firing into the rival's open odd gaps.

## Rival Machine & Teaser
- **Synchromesh** (100% honest `rivalTwin` hardware, 1 permanent shift, previewing L10's welded **Tuning Fork**, zero Cryo/Armor, zero spills/clashes):
  - **Left Flank (`x=0..2`) — `enemy_tuning_fork` Three-Column Volley:** Two asymmetric lanes (`Alternator → Pipe` vs. `Portal In ⟹ Portal Out`) latch in the Tuning Fork's Sync Gate tines and ring its Resonator core, slamming all three columns on every fourth **EVEN** tick:
    - **Phase 1 (ticks `8, 12`):** `2 | 4 | 2 = 8` dmg.
    - **Turn-11 Shift:** Swaps the left tine's `Pipe` for a `+2` Booster Coil, escalating the volley to **`4 | 6 | 2 = 12` dmg (`4 | 6 | 2`) on ticks `16, 20, 24, 28, 32…`**.
  - **Right Flank (`x=3..5`) — Twin `⛨ 16` Shutters:**
    - **Even-Beat Shutter (`x=3..5, y=2..5`):** Two boosted Pulse lanes through `enemy_resonator` raise **`⛨ 16` on every even tick from tick 4** (`4, 6, 8, 10…`).
    - **Odd-Beat Shutter (`(1,0) → (4,3)`):** `Pulse → +2 → +2 → Capacitor → +2 → +2 → Aegis Clamp` raises **`⛨ 16` on every 4th odd tick (`t ≡ 1 mod 4`: `9, 13, 17, 21, 25…`)**, leaving tick 5 and **`t ≡ 3 mod 4` (`7, 11, 15, 19, 23, 27, 31…`) wide open at `⛨ 0`**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (26 cards, `5M`/turn):** `Capacitor` ×2 (`2M`), `Sync Gate` (`2M`), `Resonator` (`4M`), `Portal In` ×2 (`1M`), `Portal Out` (`1M`), `Crossover` ×2 (`1M`), `Fuse Cannon` (`3M`), `Combiner` ×2 (`2M`), `Alternator Gate` (`2M`), `Aegis Clamp` ×3 (`2M`), `Rail Cannon` ×2 (`2M`), `Straight Pipe` ×4 (`1M`), `Elbow Pipe` ×4 (`1M`). Zero `Booster Coil`, `Tuning Fork`, Arc 2 engines, Cryo, or Armor; max 1 `Portal Out`.
- **Line 1 — 3-Core Banked Capacitor (`⛨ 12`, Hint 3 literal + natural build orders):** Merge two left cores via `Combiner (1,3)` and feed with the third left core into flipped `Capacitor (1,2) → Aegis Clamp (1,1)` (`⛨ 12` on `8, 12, 16, 20, 24, 28`), while Core D `(5,5)` spins an odd-tick Portal-Resonator ring into the `t ≡ 3` gaps → **Victory on tick 31 with 2/2 HP**.
- **Line 2 — Synced-Clamp Wall:** `Sync Gate → 2 Capacitors → 2 Clamps` (`⛨ 12`) + Core D Portal-Resonator ring → **Victory on tick 31 with 2/2 HP**.
- **Line 3 — Resonator + 2 Capacitors Wall:** Two left cores ring `⛨ 12` while the right wing warps into 2-core `Combiner → Fuse Cannon` (`12/gap`) → **Victory on tick 43 with 2/2 HP**.
- **Line 4 — Portal Funnel → Capacitor:** Three cores funneled via `Alternator + 2× Portal In ⟹ Portal Out → Capacitor` (`⛨ 12`) + Resonator-Fuse offense → **Victory with 2/2 HP**.
- **Line 5 — Adaptive Turn-12 2-Piece Response:** Open with 2-core Banked Cap (`⛨ 8`, holds Phase 1 at `2/2 HP`) + Core D ring; adding `Capacitor (2,3) + Aegis Clamp (2,2)` on Turn 12 (`⛨ 8 + ⛨ 4 = ⛨ 12`) → **Victory on tick 31 with 2/2 HP** (unadapted dies tick 16).

## Playtest & Anti-Cheese Verification
- **Parity separation blocks ring-dump swaps:** Because volleys hit EVEN ticks while the Shutter seals every even tick with `⛨ 16`, swapping an even-tick defensive ring's `Aegis Clamp` to a `Rail Cannon` dumps straight into `⛨ 16` for `0` damage, and pre-shift kills cannot skip Turn 11.
- **Strict `⛨ 8` / `⛨ 12` ceilings:** Passive play, pure-offense rushes, raw clamps (`⛨ 2`), 2-core unbanked Combiner (`⛨ 4`), 3-core unbanked double-Combiner (`⛨ 6`), unbanked Portal funnels, and off-beat Capacitors all die on **tick 8**. Unadapted `⛨ 8` (including Turn-15/19 dumps), Turn-14 `⛨ 10` pivots, and Turn-15 double-Combiner bursts (`92 < 112`) all die on **tick 16**.
