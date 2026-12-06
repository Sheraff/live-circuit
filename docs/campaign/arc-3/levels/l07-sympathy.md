# L07 — Sympathy

> **Arc 3 · Level 07** · `Intro` · **Board:** 5×5 (S) · **Mana:** 4 · **HP:** You 30 vs. Rival 21 · **Rival:** *Bellringer*

![L07 Sympathy](./l07-sympathy.png)

## Concept Taught ("Aha!")
> *"Lanes that pass together ring a third orb into being."*

Brings Arc 1 *The Foreman*'s spectacle — **Resonator** (`4M`) — into the player's hands, teaching *"together is better, not together or nothing."* On a **100% open 5×5 board (0 pylons)**, three locked front-row **Rail Cannons** `(1, 0)`, `(2, 0)`, `(3, 0)` sit above two locked cadence-3 **Heavy Cores** (`3`-orbs on ticks `3, 6, 9, 12, 15`: left `(0, 2)` facing East, right `(3, 4)` facing North) placed at unequal distances from the Resonator's wings (`d = 2` vs. `d = 3`). Solo wings still ring a `3` (`3 + 3 = 6` vs `⛨ 5 = 1` chip), giving clear partial-success feedback — but adding a `+2` elbow detour (East OR mirrored West!) synchronizes both wings (`5 ≡ 2 mod 3`) to ring a `6` in the center (`3 + 6 + 3 = 12` vs `⛨ 5 = 7`).

## Rival Machine & Teaser
- **Bellringer** (static, 100% `rivalTwin` hardware, zero `enemy_resonator` spoiler, zero `initialOrbs`; recalls Arc 3's **Portal** and **Sync Gate**):
  - **Flat `⛨ 5` Wall (`x=0..2`):** Three staggered boosted Heavy barrier lanes (`3 → +2 → ⛨ 5`) — direct (`3, 6, 9…`), piped (`4, 7, 10…`), and Portal-warped (`5, 8, 11…`) — hold **`⛨ 5` on every tick starting on tick 3**.
  - **Twin Bell Chime (`x=3..4`):** Unequal Heavy legs latch in `enemy_sync_gate` to toll **`3 + 3 = 6` pooled dmg on ticks `4, 7, 10, 13, 16`** (`30 HP` gone on tick 16).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (8 cards, `11M` total, `4M`/turn):** `Resonator` (`4M`), `Straight Pipe` ×2 (`1M` each), `Elbow Pipe` ×5 (`1M` each). Zero movable `Rail Cannon`, Portals, `Capacitor`, `Fuse Cannon`, `Tuning Fork`, `Booster Coil`, `Combiner`, `Sync Gate`, or `Aegis Clamp`.
- **Intended `+2` East (or Mirrored West) Elbow Detour (Hint 3, 6 cards / `9M` across 3 turns):**
  - Turn 1 (`4M`): `Resonator (2, 1)` directly beneath the 3 locked Rail Cannons (wings `(1, 1)` & `(3, 1)`).
  - Turn 2 (`4M`): `Elbow (1, 2)` (`W → N`, `d = 2`) + three elbows `(3, 3) → (4, 3) → (4, 2)` starting the `+2` East detour on the right (or mirrored West through `(2, 3) → (2, 2)` on the open board!).
  - Turn 3 (`1M`): final `Elbow (3, 2)` (`E → N`, `d = 5 ≡ 2 mod 3`).
  - Tick 5 left wing rings `3` solo (`1` chip on t6); ticks `8, 11, 14` both `3`-orbs cross together, ringing `6` in the center (`3 + 6 + 3 = 12` cracks `⛨ 5` for `7` on ticks `9, 12, 15`; `1 + 7 + 7 + 6 = 21`, and even missing tick 6's chip still deals `7 + 7 + 7 = 21`) → **Victory on tick 15 with 6/30 HP** (zero clashes).

## Playtest & Anti-Cheese Verification
- **Partial-success feedback vs. unison:** Naive direct routing (`d = 2` vs. `d = 3`) rings solo `3`s and visibly chips `1` per active beat (`8/21` total) before **Defeat on tick 16**, nudging the player to sync the wings. Single-wing Resonators chip only `4/21` and lose on tick 16.
- **Exhaustive Resonator-free search:** Across every reachable Resonator-free pipe/elbow pair into the 3 locked cannons, `0` builds win (max `3/21` dmg → Defeat tick 16).
- **Open-board static integrity (0 pylons):** Static misplaced and 1-source Resonator builds on the open 5×5 yard (vertical `(1, 3)`, vertical `(3, 2)`, or row-2 `(2, 2)`) all lose decisively on tick 16.
