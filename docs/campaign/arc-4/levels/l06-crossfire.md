# L06 — Crossfire ★

> **Arc 4 · Level 06** · `Mid-Arc ★` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 32 vs. Rival 44 · **Rival:** *The Duelist*

![L06 Crossfire](./l06-crossfire.png)

## Concept Taught ("Aha!")
> *"I can fight their machine, not just their HP."*

Arc 4's **first open mid-arc yard** on a 5×5 board with two locked back-row **Pulse Cores** at `(1, 4)` (Hammer column) and `(3, 4)` (Wall/Overflow + Phase-2 Cryo column), `4M`/turn, and a lean 10-card Bin debuting the **`2×1` horizontal welded `Hijack Cannon`** (`4M`: an unchanged `Siphon` welded side-by-side to an unchanged `Rail Cannon`). Only the `Siphon` cell's column beams, while the welded `Cannon` cell occupies the adjacent column — meaning you must flip it safely into empty column 0, out of Cryo's reach in both phases. Racing raw cannons dies to The Duelist's `6`-orb Hammer and unchecked `Overflow Core`; winning means dismantling its rig, starving or freezing its `⛨ 4` Wall's Overflow, and guarding your right starter Core before **Turn 9's Cryo relocation**.

## Rival Machine & Teaser
- **The Duelist** (100% honest `rivalTwin` hardware, `2` grace ticks with `0` dmg on ticks `1–2`, 1 clean Turn-9 relocation, recalling Arc 3 L10's `enemy_overflow_core` and teasing Arc 4 L07 *Standing Wave*):
  - **Far-Left (`x=0`):** 100% safe from rival beams in **both** phases — the clean home for a flipped `Hijack Cannon`'s Cannon half (or routed primitive `Siphon` loot).
  - **Strike Hammer (`x=1`):** `Pulse → +2 → +2 → Conduit → Rail Cannon` swings for **`6` dmg on odd ticks (`5, 7, 9, 11…`)**, leaving a full **`6`-orb resting at the front of column 1 on every tick from tick 3 onward**.
  - **Phase-1 Cryo + Center Jab (`x=2`):** `Pulse (2,0) → Cryo Rail (2,1)` fires `d = 1` Cryo down column 2 on even ticks (`2, 4, 6, 8`, 100% unloaded at end of tick 8 whether reflected or not). Below it, `Pulse → +2 → Rail Cannon` deals `4` dmg on odd ticks (`3, 5, 7…`); reflecting Phase-1 Cryo freezes it on `3, 6, 9`.
  - **Right Wing (`x=3..4`) — `⛨ 4` Wall + `enemy_overflow_core`:** `Pulse (4,0) → +2 (4,1) → Elbow (4,2) → Barrier (3,2)` raises **`⛨ 4` on even ticks (`4, 6, 8, 10…`)**, while **`enemy_overflow_core (3,3) → Rail Cannon (3,4)`** converts every unused shield point into Overflow damage on odd ticks (`5, 7, 9, 11…`).
  - **Turn-9 Cryo Relocation (`CROSSFIRE_RELOCATE_TURN = 9`):** The unloaded column-2 Cryo turret unbolts cleanly and re-mounts in column 3 (`Heavy (3,0) → Cryo Rail (3,1)`), firing Cryo down your right starter Core on ticks `10, 13, 16, 19…`.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (10 cards: 8 non-pipe + 2 tight pipes, `4M`/turn — zero dead cards; every non-pipe card passes strict single-card deletion):** `Hijack Cannon` (`4M`), `Siphon` (`3M`), `Cryo Rail` (`2M`), `Reflector` (`3M`), `Armor Block` (`1M`), `Booster Coil` (`2M`), `Aegis Clamp` (`2M`), `Rail Cannon` (`2M`), `Straight Pipe` (`1M`), `Elbow Pipe` (`1M`).
- **Build 1 — Static `Hijack Cannon` + Dual-Column Guard (Hint 3 literal, `0` live edits):** `Reflector (2, 0)` bounces Phase-1 Cryo onto the Center Jab; left starter Core `→ Straight Pipe (1, 3)` → flipped `2×1` `Hijack Cannon` (Siphon in col 1, Cannon hanging safely into col 0) steals `6`-orbs on open odd-tick gaps; right starter Core `→ Booster Coil → Rail Cannon` neutralizes the `⛨ 4` Wall every even tick behind `Armor Block (3, 0)` (blocking Turn-9 Cryo) → **Victory on tick 19 with 4/32 HP** (`0` clashes).
- **Build 2 / 2B — Adaptive 1–2-Edit Live Slide:** Sliding `Reflector` into column 3 on Turn 9 (or sliding + `rotatePiece`) wins on **tick 19 (`4/32 HP`)**; skipping the Turn-9 slide **loses**.
- **Build 3A — Primitive `Siphon → Aegis Clamp` + Odd-Tick Boosted Cannon (NO `Hijack Cannon`):** **Victory on tick 25 with 6/32 HP**.
- **Build 3B — Primitive `Siphon → Booster → Cannon` + `Cryo Rail` (NO `Hijack Cannon`):** **Victory on tick 26 with 4/32 HP**.

## Playtest & Anti-Cheese Verification (`14/14` Vitest tests)
- **Raw races, mis-columned Hijacks, & full-Bin dumps closed:** Passive play and naive raw-gun races lose cleanly; placing `Hijack Cannon` in the wrong column or leaving its welded Cannon cell unflipped inside Cryo column 2 fails; plausibly dumping all 10 Bin cards (0 cards left) loses cleanly.
- **100% non-pipe Bin utility verified:** Every single non-pipe card in the 10-card Bin fails a strict single-card deletion test when removed from its verified winning build.
