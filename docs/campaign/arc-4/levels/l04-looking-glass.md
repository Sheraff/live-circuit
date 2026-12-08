# L04 — Looking Glass

> **Arc 4 · Level 04** · `Intro` · **Board:** 5×5 (M) · **Mana:** 6 · **HP:** You 11 vs. Rival 8 · **Rival:** *The Sniper*

![L04 Looking Glass](./l04-looking-glass.png)

## Concept Taught ("Aha!")
> *"A Reflector is a free feed, a Cryo counter, and a shield wall all at once — merge BOTH stolen wing feeds in lockstep, then alternate between bracing for the Sniper's slowed 6-damage blast and punching boosted 7-orbs past its continuous ⛨ 5 Shield Wall."*

Showcases **all three Reflector powers** on a **5×5 open board with ZERO player Cores**. Every single orb you route comes from bouncing The Sniper's twin wing Siphon beams back into its own loaded barrels (`3`-orb Momentum barrel on the left wing, `2`-orb barrel on the right wing) while disarming both wing cannons. Meanwhile, a third Reflector at the front of the unarmored middle column bounces Cryo back into The Sniper's Heavy Sniper column — locking its `6`-damage blasts onto a crisp 4-tick beat (`T4, T8, T12, T16, T20`) — while never freezing and shielding every tile tucked behind it. Because both outer flanks maintain a continuous `⛨ 5` Shield Wall on every tick from T3 onward, no single stolen orb (even boosted to `5`) and no un-boosted `Combiner` (`3 + 2 = 5`) can deal a single point of damage; you must merge both wing feeds in equal-hop lockstep (`5`), then run an `Alternator Gate` synced to catch the Sniper's `T8, T12, T16, T20` beat with `Aegis Clamp` (`⛨ 5`, cutting `6 → 1` chip) while sending the interleaved beat through `Booster Coil` (`+2 → 7`) into `Rail Cannon` (`7 vs ⛨ 5 = 2 dmg`).

## Rival Machine & Teaser
- **The Sniper** (5×5, 100% honest `rivalTwin` hardware, zero clashes/spills, teasing the **`2×1` horizontal `enemy_hijack_cannon`** +2 ahead of L06 ★):
  - **Left Flank (`x=0`):** Even-tick **`⛨ 5` Shield Wall** (`Pulse → Momentum (+1→3) → Momentum (+2→5) → Barrier` on `T4, T6, T8…`), leaving `(0, 0)` open for the welded Cannon cell of `enemy_hijack_cannon`.
  - **Left Wing (`x=0..1`):** Pure-primitive **`2×1` horizontal `enemy_hijack_cannon`** (`(1, 0)` Siphon welded to `(0, 0)` Cannon) fed by `Pulse (1, 1)` + loaded `3`-orb barrel (`Pulse → Momentum (+1→3) → Rail Cannon`). Reflecting Siphon steals the `3`-orb every even tick (`T2, T4, T6…`) AND disarms `(1, 4)`.
  - **Unarmored Middle Column (`x=2`):** `Heavy Core → Cryo Rail (2, 1)` + `Heavy Core → 2× Doubler → Rail Cannon (2, 4)` (`6` dmg). Unreflected, it freezes your central bridge and blasts `6` dmg every 3 ticks (`T3, T6, T9…`); reflected, col 2 freezes every 4th tick (`T3, T7, T11…`), locking the Sniper onto `T4, T8, T12, T16, T20`.
  - **Right Wing (`x=3`):** `Siphon (3, 0)` fed by `Pulse (3, 1)` + loaded `2`-orb barrel (`Pulse → Conduit → Rail Cannon`). Reflecting Siphon steals the `2`-orb every even tick (`T2, T4, T6…`) AND disarms `(3, 4)`.
  - **Right Flank (`x=4`):** Odd-tick **`⛨ 5` Shield Wall** (`Pulse → Conduit [init 2] → Momentum (+1→3) → Momentum (+2→5) → Barrier` on `T3, T5, T7…`), completing a continuous `⛨ 5` Shield Wall on EVERY tick from T3 onward.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (11 cards, `6M`/turn — every non-pipe card passes strict single-card deletion flipping Victory → literal Defeat):** `Reflector` ×3 (`3M`), `Combiner` (`2M`), `Alternator Gate` (`2M`), `Booster Coil` (`2M`), `Aegis Clamp` (`2M`), `Rail Cannon` (`2M`), `Elbow Pipe` ×3 (`1M`).
- **Intended Center-Spine Machine (Hint 3 literal, `0` live edits):**
  - `Reflector (2, 0)` bounces Cryo and shields the entire central spine; `Reflector (1, 1, out E) → Elbow (2, 1, W↔S)` and `Reflector (3, 1, out S) → Elbow (3, 2, N↔W)` deliver equal 2-hop feeds into `Combiner (2, 2)` (`3 + 2 = 5` on `T4, T6, T8…`).
  - `Alternator Gate (2, 3, in N)` sends its 1st beat South `→ Elbow (2, 4) → Booster Coil (3, 4) → Rail Cannon (4, 4)` (`7 vs ⛨ 5 = 2 dmg` on `T8, T12, T16, T20`) and its 2nd beat West `→ Aegis Clamp (1, 3)` (`⛨ 5` on `T8, T12, T16, T20`, cutting every post-setup Sniper blast from `6 → 1`).
  - **Result:** **Victory on tick 20 with 1/11 HP** (`0` clashes, `0` player freezes, `0` wing damage taken).
- **Distinct Sibling Wins (all winning on tick 20 at `1/11 HP`, `0` clashes):**
  - Horizontally mirrored Center-Spine (`Aegis Clamp` at `(3, 3)`, `Elbow (2, 4) → Booster (1, 4) → Cannon (0, 4)`).
  - Left-Flank Wrapping build (`Combiner (2, 2)` out W `→ Alternator (1, 2)` tucked behind Left Reflector `(1, 1)` `→ Aegis Clamp (1, 3)` & `Elbow (0, 2) → Booster (0, 3) → Cannon (0, 4)`).
  - Right-Flank Wrapping build (`Combiner (2, 2)` out E `→ Alternator (3, 2)` tucked behind Right Reflector `(3, 1)` `→ Aegis Clamp (3, 3)` & `Elbow (4, 2) → Booster (4, 3) → Cannon (4, 4)`).

## Playtest & Anti-Cheese Verification (`16/16` Vitest tests)
- **Hijack proof & continuous Wall verified:** Continuous `⛨ 5` Shield Wall confirmed on every tick `T3–T24`; leaving an unguarded orb in the `enemy_hijack_cannon` column gets stolen on T2 and blasted back on T3.
- **Anti-skip & naive losses closed:** Passive play, the creator's 5-piece linear stick skip (`Reflector → Booster → Pipe/Elbow → Cannon` on either wing, even with a hypothetical `Straight Pipe` — literally `0` damage!), missing the center Cryo counter, wrong-column Reflectors, pure offense (`Combiner → Booster → Cannon`, including the fastest theoretical 3-hop upstream-Booster build), unequal-hop un-synced `Combiner` (`0` damage), and wrong-phase `Alternator` all lose cleanly.
- **Anti-dump & strict card utility verified:** Careless row dump and wrong-phase 11-card dump (placing every Bin card) lose cleanly, and deleting ANY single non-pipe Bin card (`Reflector` #1/#2/#3, `Combiner`, `Alternator Gate`, `Booster Coil`, `Aegis Clamp`, or `Rail Cannon`) flips Victory → literal Defeat.
