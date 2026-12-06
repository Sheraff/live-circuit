# L03 — Escapement

> **Arc 3 · Level 03** · `Intro` · **Board:** 5×5 (S) · **Mana:** 4 · **HP:** You 4 vs. Rival 14 · **Rival:** *The Hammer*

![L03 Escapement](./l03-escapement.png)

## Concept Taught ("Aha!")
> *"I can bank my shield on the off-beat and release it on the hit."*

Flips L01's **Capacitor** from offense to defense on a 5×5 board with three locked **Pulse Cores** sharing odd Manhattan parity (`(0, 3)`, `(1, 4)`, `(3, 4)`). Against a lethal 8-damage strike every fourth tick and only `4 HP`, raw or single-core shields shatter on impact — you must mirror the rival by banking two cores into one `Capacitor → Aegis Clamp` so a single `⛨ 8` lands on the exact strike tick (`T`), releasing from the Capacitor on `T - 1`.

## Rival Machine & Teaser
- **The Hammer** (static, 100% `rivalTwin` hardware, teasing L06's welded **Fuse Cannon** three levels early):
  - Two equal 3-step Pulse feeds — North `(1,0) → (1,1) → (1,2)` and East `(4,3) → (3,3) → (2,3)` — enter a real `enemy_fuse_cannon` (`Cap (1,3)` welded to `Cannon (1,4)`).
  - Both `2`-orbs arrive on ticks `4, 6, 8, 10…`: tick 4 banks `4` and lights the fuse, tick 6 adds `4` and releases `8`, and **tick 7** (then `11, 15, 19…`) slams for **8 damage**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (7 cards, `10M` total, `4M`/turn):** `Capacitor` (`2M`), `Aegis Clamp` (`2M`), `Rail Cannon` (`2M`), `Straight Pipe` ×2 (`1M` each), `Elbow Pipe` ×2 (`1M` each). Zero `Sync Gate`, `Fuse Cannon`, boosters, or Arc 2 engines.
- **Canonical Defensive Bank (Hint 3, `8M` in 2 turns, all `rot 0`):**
  - Turn 1 (`4M`): `Elbow Pipe (0, 2)` (`S → E`), `Straight Pipe (1, 3)`, `Capacitor (1, 2)` (`S & W → N`).
  - Turn 2 (`4M`): `Aegis Clamp (1, 1)` directly above the Capacitor + `Rail Cannon (3, 3)` above the rightmost Pulse Core.
  - Both left cores arrive at `Cap (1, 2)` on `4, 6, 8…`, releasing `8` on `6, 10, 14` so `Aegis Clamp (1, 1)` raises **`⛨ 8` on ticks `7, 11, 15`** (`0 HP` lost), while `Rail Cannon (3, 3)` chips `2` on `3, 5, 7, 9, 11, 13, 15` (`14` dmg) → **Victory on tick 15 with 4/4 HP**.
- **2-Step Cannon Variant:** Routing the right core through a pipe into `Rail Cannon` wins on **tick 16 with 4/4 HP**, blocking all three Hammers.

## Playtest & Anti-Cheese Verification
- **Exhaustive static search:** Zero `Capacitor`-free static builds and zero 1-core `Capacitor` static builds win; **every** winning 2-core static `Capacitor` layout banks into `Aegis Clamp` (never offense) and catches the tick-7 Hammer.
- **Orb-conservation race ceiling:** By tick 7, all three cores only produce 6 orbs (`12` max total energy before tick 7). Even live-edit Cannon-move/shuttle pure-offense bypasses (`2 + 2 + 8 = 12` or `2 + 2 + 6 + 2 = 12 < 14 HP`) leave The Hammer standing at `2 HP` and die on tick 7.
- **Shield sizing & beat strictness:** Unbanked `⛨ 2`, 1-core banked `⛨ 4` (`8 - 4 = 4` = exact defeat on tick 7, sealing any Turn-8 pivot), off-beat 2-core banks (`6, 10, 14…` or `8, 12, 16…`), and skipped-first-arrival delays (even `+2` shifts never flip parity) all lose on tick 7.
