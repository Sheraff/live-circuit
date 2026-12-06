# L03 — Escapement

> **Arc 3 · Level 03** · `Intro` · **Board:** 5×5 (S) · **Mana:** 4 · **HP:** You 8 vs. Rival 20 · **Rival:** *The Hammer*

![L03 Escapement](./l03-escapement.png)

## Concept Taught ("Aha!")
> *"I can bank my shield on the off-beat and release it on the hit."*

Flips L01's **Capacitor** from offense to defense on a 5×5 board with three locked **Pulse Cores** sharing odd Manhattan parity (`(0, 3)`, `(1, 4)`, `(3, 4)`). Against a lethal 8-damage strike every fourth tick and `8 HP`, unshielded builds die on tick 7 and raw `⛨ 2` clamps shatter by tick 11 — while a single-core bank (`⛨ 4`) survives tick 7 at `4/8 HP` for L01-style partial-credit feedback (letting you recover on Turn 7–8!). Mirroring the rival by banking both left cores into `Capacitor → Aegis Clamp` raises a single `⛨ 8` on the exact strike tick (`T`), releasing from the Capacitor on `T - 1`.

## Rival Machine & Teaser
- **The Hammer** (static, 100% `rivalTwin` hardware, teasing L06's welded **Fuse Cannon** three levels early):
  - Two equal 3-step Pulse feeds — North `(1,0) → (1,1) → (1,2)` and East `(4,3) → (3,3) → (2,3)` — enter a real `enemy_fuse_cannon` (`Cap (1,3)` welded to `Cannon (1,4)`).
  - Both `2`-orbs arrive on ticks `4, 6, 8, 10…`: tick 4 banks `4` and lights the fuse, tick 6 adds `4` and releases `8`, and **tick 7** (then `11, 15, 19…`) slams for **8 damage**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (7 cards, `10M` total, `4M`/turn):** `Capacitor` (`2M`), `Aegis Clamp` (`2M`), `Rail Cannon` (`2M`), `Straight Pipe` ×2 (`1M` each), `Elbow Pipe` ×2 (`1M` each). Zero `Sync Gate`, `Fuse Cannon`, boosters, or Arc 2 engines.
- **Canonical Defensive Bank (Hint 3, `8M` in 2 turns, all `rot 0`):**
  - Turn 1 (`4M`): `Elbow Pipe (0, 2)` (`S → E`), `Straight Pipe (1, 3)`, `Capacitor (1, 2)` (`S & W → N`).
  - Turn 2 (`4M`): `Aegis Clamp (1, 1)` directly above the Capacitor + `Rail Cannon (3, 3)` above the rightmost Pulse Core.
  - Both left cores arrive at `Cap (1, 2)` on `4, 6, 8…`, releasing `8` on `6, 10, 14, 18` so `Aegis Clamp (1, 1)` raises **`⛨ 8` on ticks `7, 11, 15, 19`** (`0 HP` lost), while `Rail Cannon (3, 3)` chips `2` on `3, 5, 7…21` (`20` dmg) → **Victory on tick 21 with 8/8 HP** (a 2-step Cannon lane wins on **tick 22 with 8/8 HP**).
- **Partial-Credit Recovery (L01-style):** Opening with a 1-core banked `⛨ 4` survives tick 7 at `4/8 HP`; adding the 2nd core (`Elbow` at `(0, 2)`) on **Turn 8** raises `⛨ 6` on tick 11 (`2/8 HP`) and `⛨ 8` on ticks `15 & 19` → **Victory on tick 21 with 2/8 HP** (upgrading on Turn 7 catches Core A's tick-6 orb for `⛨ 8` on tick 11 → **tick 21 with 4/8 HP**).

## Playtest & Anti-Cheese Verification
- **Exhaustive static search:** Zero `Capacitor`-free static builds and zero 1-core `Capacitor` static builds win; **every** winning 2-core static `Capacitor` layout banks into `Aegis Clamp` and catches the tick-7 Hammer.
- **Orb-conservation & shuttle ceilings closed:** By tick 7, `12` is the hard upper bound (`< 20 HP`), killing pure-offense live Cannon-move/shuttle bypasses on tick 7. Even a 4-move 1-core Cap shuttle + unbanked `⛨ 2` Clamp only deals `18 < 20` by tick 11 (defeat tick 11), and a 1-core banked `⛨ 4` + Turn-8 Clamp→Cannon pivot only deals `14 < 20` (defeat tick 11).
- **Shield sizing & beat strictness:** Unbanked `⛨ 2` dies on tick 11 (off-beat `⛨ 2` on tick 7); un-upgraded 1-core banked `⛨ 4` dies on tick 11 (`4 + 4 = 8`); off-beat 2-core banks (`6, 10, 14…` or `8, 12, 16…`) and skipped-first-arrival delays (even `+2` shifts never flip parity) lose on tick 7.
