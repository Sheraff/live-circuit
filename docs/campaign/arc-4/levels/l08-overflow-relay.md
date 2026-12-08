# L08 — Overflow Relay

> **Arc 4 · Level 08** · `Intro` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 22 vs. Rival 16 · **Rival:** *The Bastion*

![L08 Overflow Relay](./l08-overflow-relay.png)

## Concept Taught ("Aha!")
> *"Many Aegis Clamps across the board all teleport into one Overflow Core — acting as both a wireless portal and a combiner, while my stacked shields make me untouchable on the heavy volley beat."*

Expands on L07 *Standing Wave*'s **Overflow Core** (`3M`) by shifting from **temporal** shield looping to **spatial** wireless teleportation and combining. Eight blocked pylons seal your boosted left and right **Pulse Cores** (`4`-orbs on even ticks) inside separate wing bunkers with no physical pipe exit, while a third locked **Pulse Core** sits in the center bay. Because every `Aegis Clamp` firing on the same tick adds into one shared shield pool, wiring multiple scattered `Aegis Clamp`s across the board teleports and sums their combined surplus (`shieldGained − damageBlocked`) into a single consolidated orb at your `Overflow Core` on the open relay deck — while simultaneously soaking The Bastion's heavy even-tick barrage with `0` HP lost.

## Rival Machine & Threats
- **The Bastion** (static, 5×5, 100% honest `rivalTwin` hardware ONLY, zero clashes/spills):
  - **Armored Continuous `⛨ 6` Shield Wall:** Even Wall (`Pulse (0,0) → 2× (0,1) → +2 (0,2) → Barrier (0,3)` behind `Armor (0,4)`) raises **`⛨ 6` on even ticks** (`4, 6, 8, 10…`), while Odd Wall (`Pulse (4,0) → 2× (4,1) → Barrier (4,2)` + `Pulse (3,0) → Pipe (3,1) → Barrier (3,2)` behind `Armor (3,4)` & `(4,4)`) raises **`⛨ 4 + ⛨ 2 = ⛨ 6` on odd ticks** (`3, 5, 7, 9…`). No single lane (`2` or `4` dmg) can scratch it, and enemy Armor blocks `Cryo Rail` cheese against the Wall.
  - **Unarmored Center Even-Tick Barrage (`x=2`):** `Pulse (2,0) → +2 (2,1) → Pipe (2,2) → Cannon (2,3)` fires **`4` dmg on even ticks** (`4, 6, 8, 10…`) — landing on the exact same beat as your wing clamps and eating directly out of your wireless `Overflow Core` payload unless you stack a 3rd synced clamp OR suppress column 2 with `Cryo Rail`.
  - **Center Cryo Turret (`x=2`):** `Pulse (1,4) → Cryo Rail (2,4)` fires on **`2, 4, 6, 8…`**, freezing unarmored column 2 on every odd tick (`3, 5, 7, 9…`) to desync your center bay unless guarded by `Armor Block` at `(2, 0)`.
  - **Odd-Tick Chip (`x=1`):** `Pulse (1,0) → Pipe (1,1) → Cannon (1,2)` deals **`2` dmg on odd ticks** (`3, 5, 7, 9…`), ensuring passive, incomplete, and defense-only builds die cleanly instead of stalling.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (10 cards: 9 non-pipe + 1 `straight_pipe`, `4M`/turn; every non-pipe card passes strict single-card deletion):** `Overflow Core` (`3M`), `Aegis Clamp` ×3 (`2M`), `Rail Cannon` (`2M`), `Booster Coil` (`2M`), `Capacitor` (`2M`), `Cryo Rail` (`2M`), `Armor Block` (`1M`), `Straight Pipe` (`1M`).
- **Win 1 — 3-Clamp Boosted Wireless Bus (Hint 3 literal, all default rotation 0):** `Aegis Clamp (0, 2)` & `(4, 2)` + `Armor Block (2, 0)` + `Booster Coil (2, 3) → Aegis Clamp (2, 2)` (`⛨ 4 + ⛨ 4 + ⛨ 4 = ⛨ 12` on even ticks, blocking every `4`-dmg barrage with `0` HP lost and teleporting consolidated `8`-orbs) + `Overflow Core (1, 1) → Rail Cannon (1, 0)` → **Victory on tick 19 with 4/22 HP** (`0` clashes).
- **Win 2 — 3-Clamp Capacitor Bus (NO `Booster Coil`):** `Straight Pipe (2, 3) → Aegis Clamp (2, 2)` (`⛨ 10`, surplus `6`) + `Overflow Core (1, 1) → Capacitor (2, 1) → Rail Cannon (3, 1)` (banking `6 + 6 = 12`-orb blasts) → **Victory on tick 16 with 8/22 HP** (`0` clashes).
- **Win 3 — 2-Clamp Cryo Barrage Suppression (NO 3rd `Aegis Clamp`):** Wing `Aegis Clamp`s (`⛨ 8`) + `Armor Block (2, 0)` + `Booster Coil (2, 3) → Cryo Rail (2, 2)` (perma-freezing The Bastion's `4`-dmg barrage so untouched `8`-orbs teleport straight to `Overflow Core (1, 1) → Rail Cannon (1, 0)`) → **Victory on tick 21 with 2/22 HP** (`0` player clashes).
- **Win 4 — 2-Clamp Boosted Capacitor Bus:** Wing `Aegis Clamp`s (`⛨ 8`, surplus `4`) + `Armor Block (2, 0)` + `Overflow Core (1, 1) → Booster Coil (2, 1) → Capacitor (3, 1) → Rail Cannon (3, 0)` (`12`-orb blasts) → **Victory on tick 17 with 6/22 HP** (`0` clashes).

## Playtest & Anti-Cheese Verification (`17/17` Vitest tests)
- **All shortcuts & incomplete buses closed:** Passive play loses on **tick 10**; direct cannons in any bay deal **`0` damage** past the armored `⛨ 6` Wall; non-Overflow center `Booster → Capacitor → Cannon` loses cleanly; single-Clamp Overflow (`⛨ 4 − 4 = 0` surplus) emits `0` orbs and loses; 2-Clamp direct (and even 2-Clamp boosted `4 + 2 = 6`) deals `0` damage; unarmored Cryo-lane placement and defense-only buses lose cleanly; `Cryo Rail` aimed at the armored Shield Wall is stopped by enemy Armor; all 3 plausible 10-card D18 Bin dumps lose cleanly.
- **Strict single-card utility verified (`9/9`):** Deleting any single non-pipe card instance from its verified winning build flips Victory to literal Defeat.
