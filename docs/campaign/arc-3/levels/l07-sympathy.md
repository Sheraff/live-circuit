# L07 — Sympathy

> **Arc 3 · Level 07** · `Intro` · **Board:** 5×5 (S) · **Mana:** 4 · **HP:** You 30 vs. Rival 15 · **Rival:** *Bellringer*

![L07 Sympathy](./l07-sympathy.png)

## Concept Taught ("Aha!")
> *"Lanes that pass together ring a third orb into being."*

Brings Arc 1 *The Foreman*'s spectacle — **Resonator** (`4M`) — into the player's hands, teaching *"together is better, not together or nothing."* Three locked front-row **Rail Cannons** `(1, 0)`, `(2, 0)`, `(3, 0)` sit above a twin-chamber layout (corner pylons + 2-tile center divider `(2, 2)–(2, 3)`), fed by two locked cadence-3 **Twin Buses** (`2`-orbs on ticks `3, 6, 9, 12, 15`; their welded shield sinks face off-board) placed at unequal distances (`d = 2` vs. `d = 3`). Solo wings still ring a `2` (`2 + 2 = 4` vs `⛨ 3 = 1` chip), giving clear partial-success feedback — but adding a `+2` detour synchronizes both wings (`5 ≡ 2 mod 3`) to ring a `4` in the center (`2 + 4 + 2 = 8` vs `⛨ 3 = 5`).

## Rival Machine & Teaser
- **Bellringer** (static, 100% `rivalTwin` hardware, zero `enemy_resonator` spoiler; recalls Arc 3's **Portal** and **Sync Gate**):
  - **Flat `⛨ 3` Wall (`x=0..2`):** Three staggered Heavy barrier lanes — direct (`2, 5, 8…`), piped (`3, 6, 9…`), and Portal-warped (`4, 7, 10…`) — hold **`⛨ 3` on every tick starting on tick 2**.
  - **Twin Bell Chime (`x=3..4`):** Unequal Heavy legs latch in `enemy_sync_gate` to toll **`3 + 3 = 6` pooled dmg on ticks `4, 7, 10, 13, 16`** (`30 HP` gone on tick 16).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (8 cards, `11M` total, `4M`/turn):** `Resonator` (`4M`), `Straight Pipe` ×2 (`1M` each), `Elbow Pipe` ×5 (`1M` each). Zero movable `Rail Cannon`, Portals, `Capacitor`, `Booster Coil`, `Combiner`, `Sync Gate`, or `Aegis Clamp`.
- **Intended `+2` East Elbow Detour (Hint 3, 6 cards / `9M` across 3 turns):**
  - Turn 1 (`4M`): `Resonator (2, 1)` directly beneath the 3 locked Rail Cannons (wings `(1, 1)` & `(3, 1)`).
  - Turn 2 (`4M`): `Elbow (1, 2)` (`W → N`, `d = 2`) + three elbows `(3, 3) → (4, 3) → (4, 2)` starting the `+2` detour on the right.
  - Turn 3 (`1M`): final `Elbow (3, 2)` (`E → N`, `d = 5 ≡ 2 mod 3`).
  - Tick 5 left wing rings `2` solo (`1` chip on t6); ticks `8, 11, 14` both `2`-orbs cross together, ringing `4` in the center (`2 + 4 + 2 = 8` cracks `⛨ 3` for `5` on ticks `9, 12, 15`; `1 + 5 + 5 + 4 = 15`) → **Victory on tick 15 with 6/30 HP** (zero clashes).
- **Mid-Run Recovery:** Building naive straight pipes on Turn 2 and swapping to the `+2` elbow detour on Turn 4 still wins on **tick 15**.

## Playtest & Anti-Cheese Verification
- **Partial-success feedback vs. unison:** Naive direct routing (`d = 2` vs. `d = 3`) visibly chips `1` per active beat (`8/15` total) before **Defeat on tick 16**, nudging the player to sync the wings.
- **Exhaustive Resonator-free search:** Across every reachable Resonator-free pipe/elbow pair into the 3 locked cannons, `0` builds win (max `3/15` dmg → Defeat tick 16).
- **Loop & orientation locks:** Both horizontal Resonator slots `(2, 1)` and `(1, 4)` are physically locked against flip/rotate; vertical slots `(1, 2)/(1, 3)` are sealed by the `(2, 2)/(2, 3)` divider (`0` dmg); and vertical slot `(3, 2)` flip-loops never overlap opposing wing entries (`0` dmg).
