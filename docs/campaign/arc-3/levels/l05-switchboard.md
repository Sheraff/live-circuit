# L05 — Switchboard

> **Arc 3 · Level 05** · `Intro` · **Board:** 5×5 (S/M) · **Mana:** 4 · **HP:** You 18 vs. Rival 11 · **Rival:** *The Operator*

![L05 Switchboard](./l05-switchboard.png)

## Concept Taught ("Aha!")
> *"Many lanes can share one exit as long as they take turns — and a Crossover lets my shield lane cut straight through the trunk."*

Introduces **2→1 Portal Funneling** and **Crossover** (`1M`) on a 5×5 board cleanly divided by a **5-pylon V-chevron bulkhead** (`(0,1)`, `(1,2)`, `(2,3)`, `(3,2)`, `(4,1)` — 1 pylon per column, leaving 16 open cells and completely symmetric West/East Pulse bays). Two locked back-corner **Pulse Cores** `(0, 4)` and `(4, 4)` are sealed off from the sole locked **Rail Cannon** `(2, 0)`, while a locked middle **Heavy Core** `(1, 1)` fires East across `(2, 1)` toward `(3, 1)`. You must stagger two `Portal In`s by one tile (on either the West OR East side!) so they alternate cleanly into one `Portal Out` without clashing, AND slot `Crossover` at `(2, 1)` so your shield lane crosses the vertical cannon trunk simultaneously.

## Rival Machine & Teaser
- **The Operator** (static, 100% `rivalTwin` hardware, teasing L07's **Resonator** two levels ahead and recalling Arc 1's *The Foreman*):
  - **Steady `⛨ 1` Wall (`x=2..4`):** `Pulse Core (3,0) → Splitter (3,1)` feeds `1` West into `Aegis Clamp (2,1)` (odd ticks `3, 5, 7…`) and `1` East via `Elbow (4,1)` into `Aegis Clamp (4,2)` (even ticks `4, 6, 8…`) → **`⛨ 1` on every tick from tick 3**.
  - **Resonator Heavy Volley (`x=1..2`):** `Heavy Core (1,0) → Conduit (1,1) → West wing (1,2)` of `enemy_resonator (2,2)` rings a fresh `3` on ticks `3, 6, 9…`; wing `3` + core `3` land together as a **`3 + 3 = 6` volley on ticks `5, 8, 11, 14…`**.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (6 cards, `7M` total, `4M`/turn — zero filler):** `Portal In` ×2 (`1M` each), `Portal Out` (`1M`), `Crossover` (`1M`), `Aegis Clamp` (`2M`), `Straight Pipe` (`1M`). Zero `Booster Coil`, `Elbow Pipe`, `Combiner`, `Capacitor`, 2nd `Portal Out`, or 2nd Cannon.
- **Symmetric Staggered `2 → 1` Portal Funnel + `Crossover` (Hint 3, 2 turns / `7M`):**
  - Turn 1 (`4M`): `Portal Out (2, 2)`, `Crossover (2, 1)` (`rot 0`: `S → N` & `W → E`), `Aegis Clamp (3, 1)` (`rot 1`).
  - Turn 2 (`3M`):
    - **West stagger:** `Straight Pipe (0, 3)`, `Portal In (0, 2)`, `Portal In (4, 3)`.
    - **East stagger:** `Portal In (0, 3)`, `Straight Pipe (4, 3)`, `Portal In (4, 2)`.
  - Staggered warps alternate cleanly (`3, 4, 5, 6…`) through `Portal Out → Crossover → Rail Cannon` for `1` net dmg every single tick `5–15` (`11` dmg), while `Heavy Core (1, 1)` crosses `(2, 1)` simultaneously on ticks `4, 7, 10, 13` to raise `⛨ 3` on every `6`-volley (`5, 8, 11, 14`, taking `12` total) → **Victory on tick 15 with 6/18 HP** (`33%`, zero clashes).

## Playtest & Anti-Cheese Verification
- **Portal stagger mandatory:** Equal-distance `Portal In`s at `(0, 3)` and `(4, 3)` visibly clash (`orb_clash`) at `Portal Out` (`0` dmg); a single funneled core deals only `8/11` before tick-20 defeat; zero-portal static builds deal `0` dmg (zero orthogonal paths across the V-chevron).
- **Crossover strictly mandatory for static builds:** Exhaustive static search proves zero builds omitting `Crossover` win. Putting `Portal Out` directly at `(2, 1)` cuts off `Heavy Core (1, 1)` and dies unshielded on tick 11 (`8/11` dmg); putting `Aegis Clamp` on a Pulse Core (`⛨ 2`) dies on tick 14 (`6/11` dmg).
