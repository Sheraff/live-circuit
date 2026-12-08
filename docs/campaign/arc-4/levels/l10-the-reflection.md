# L10 — The Reflection ☠

> **Arc 4 · Level 10** · `Boss ☠` · **Board:** 5×5 (M) · **Mana:** 7 · **HP:** You 34 vs. Rival 52 (`≤ 26 HP` Mirror Gate) · **Rival:** *The Reflection*

![L10 The Reflection](./l10-the-reflection.png)

## Concept Taught ("Aha!")
> *"I can read any machine — even my own, one turn ago."*

Arc 4's **grand finale** on a completely open 5×5 board with **zero starter pieces**, `7M`/turn, and a lean, zero-clutter **19-card Bin** debuting the 2-tile welded **`Lightning Rod`** (`4M`: a `Retaliation Core` welded directly beneath a `Cryo Rail` — every tick you lose HP, it fires a piercing Cryo beam up its column next tick, with a `2`-tick freeze at `≥ 4` HP lost). **Phase 1** confronts you with a five-column **Crossfire Rig** combining every Interference mechanic; the instant damage drops the boss to **`≤ 26 HP`** (50% HP-gate notch visible on the rival HP bar — with **NO artificial damage cap**, so a huge Phase-1 burst can even overrun straight to `0 HP`!), **Phase 2 ("The Reflection")** wipes the boss's rig and switches into live **1-turn-lag mirror mode** (`mirrorPlayerLag: 1`), copying your own board 1 turn behind with 100% honest twins.

## Rival Machine & Phases
- **The Reflection** (100% honest `rivalTwin` hardware, 2 phases, `0` dmg on ticks `1–2`, `3` dmg on tick 3, `5`-dmg Hammer from tick 4):

  ```
        x=0         x=1         x=2         x=3         x=4
  y=0  PLS▼        HVY▶        MELB▼       PLS▼        HVY▼
  y=1  +2▼         HVY▼        SLW         +2▼         CON▼
  y=2  SLW         +2▼         RET▼  ┐Rod  CON▼        DMG
  y=3  PLS▼        CON▼        SLW   ┘     SPH(E)───▶  DMG(W)
  y=4  SHD         DMG         RFL         .           BLK
  ```
  - **Phase 1 — Crossfire Rig (`52 HP → > 26 HP`):**
    - **Col 0 (Leftmost):** Boosted `4`-orb Cryo turret (`2`-tick freeze on `3, 5, 7…`) + exposed `⛨ 2` Wall (`2, 4, 6…`); unarmored (`Armor Block` stops it or `Reflector` bounces it).
    - **Col 1 (Left-Center):** Unarmored **`5`-dmg Hammer** (`4, 7, 10…`) with zero incoming rival beam — prime target for your debut **`Lightning Rod`**, `Hijack Cannon`, `Siphon`, or `Cryo Rail`.
    - **Col 2 (Center):** Heavy `4`-orb Cryo turret (`3, 6, 9…`) + **`enemy_lightning_rod`** guarded behind **`enemy_reflector`** — freezes column 2 on boss HP loss (`2`-tick freeze at `≥ 4`) and bounces blind center-column beams back.
    - **Col 3 (Right-Center):** `Siphon` turret (`4, 6, 8…`) fed by boosted `4`-orbs routing loot East to `(4, 3)`; a `Reflector` in column 3 steals `4`-orbs straight off its own `+2` Booster!
    - **Col 4 (Rightmost):** Armored `3`-dmg Cannon (`3, 6, 9…`) + Siphon loot Cannon behind `enemy_spacer` (Armor).
  - **Phase 2 — The Reflection (`mirrorPlayerBelowHp: 26`, `mirrorPlayerLag: 1`):** Wipes the Crossfire Rig at `≤ 26 HP` (while still alive) and mirrors every piece you place, move, or rotate 1 turn later — rewarding both **static anticipating builds** and **1–2-edit live pivots** that stay one turn ahead of your shadow.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (19 cards — 15 distinct non-pipe defs: 18 non-pipe cards + 1 `Straight Pipe`, `7M`/turn; 100% of non-pipe cards pass strict single-card deletion):** `Lightning Rod` (`4M`), `Hijack Cannon` (`4M`), `Armor Block` (`1M`), `Cryo Rail` (`2M`), `Siphon` (`3M`), `Reflector` (`3M`), `Retaliation Core` (`3M`), `Overflow Core` (`3M`), `Pulse Core` ×2 (`2M`), `Heavy Core` (`2M`), `Rail Cannon` ×2 (`2M`), `Aegis Clamp` ×2 (`2M`), `Booster Coil` (`2M`), `Splitter` (`2M`), `Capacitor` (`2M`), `Straight Pipe` (`1M`).
- **Line 1 — Static Anticipating Landmark Build (Hint 3 literal, `0` Phase-2 edits):** `Lightning Rod (1, 0)` opposite the Hammer + `Reflector (3, 0, E) → Rail Cannon (4, 0, W)` stealing `4`-orbs from column 3 + `Armor Block (0, 0)` + `Pulse (1, 4) → Booster (1, 3) → Cannon (1, 2)` + Standing Wave `Overflow (4, 4) → Clamp (4, 3)` seeded by `Pulse (0, 4) → Clamp (0, 3)`. `Lightning Rod` fires Cryo in both phases → **Victory on tick 43 with 6/34 HP** (`0` clashes; removing `Lightning Rod` loses on tick 27).
- **Line 2 — Adaptive 2-Edit Live Pivot (breaks the 1-turn mirror):** Phase-1 `Heavy/Booster + Rod + Reflector + Standing Wave` enters Phase 2 and loses on tick 50 if left static — **2 sharp edits on Phase-2 entry** (`movePiece` on the idle Reflector OR `rotatePiece` on the waiting Rail Cannon, plus `placePiece` feeding a `Pulse Core` 1 turn ahead of your shadow) flip it to **Victory on tick 30** (`3/34 HP`).
- **Line 3 — Static `Hijack Cannon` + Standing Wave (`Overflow → Splitter → Booster → Cannon + Clamp`):** **Victory on tick 27 with 25/34 HP** (`0` clashes).
- **Line 4 — Primitive `Siphon` + `Retaliation Core` + `Capacitor` + `Reflector`:** **Victory on tick 27** (`0` clashes).
- **Line 5 — Static 1-Tile Timing Offset (`Heavy → Splitter → Cannon / Pipe → Clamp` + `Hijack Cannon` + `Reflector`):** **Victory on tick 45 with 16/34 HP** (`0` Phase-2 edits, `0` clashes).
- **Line 6 — Phase 1+2 `Cryo Rail` Lock + 2-Edit Phase-2 Pivot:** `Pulse → Cryo Rail` locks down the Col-1 Hammer in Phase 1 before pivoting on Phase-2 entry (omitting only `cryo_rail` loses).
- **Line 7 — Lethal Phase-1 Overrun (D16):** Growing Standing Wave `Overflow → Booster → Clamp` fueled by Reflector `4`-orbs while Siphon steals the Hammer, then swapping `Clamp → Rail Cannon` to burst straight from `52 HP` (`> 26 HP` gate) to `0 HP` in Phase 1 with **no artificial HP cap**.

## Playtest & Anti-Cheese Verification (`20/20` Vitest tests)
- **Phase-1 pressure, naive rushes, & bare Hijack skips closed:** Passive play dies on **tick 15**; naive center rushes into `enemy_lightning_rod` and `enemy_siphon` die on **tick 13**; unarmored 2-gun and 3-gun flank rushes, bare 2–3-piece Turn-1 `Hijack Cannon` skips (flipped & unflipped across Col 1, even with Armor), and D18 full 19-card dumps all lose cleanly.
- **100% non-pipe Bin utility verified:** Every non-pipe Bin card passes a strict single-card deletion test, and strict ablations confirm `Lightning Rod`, `Cryo Rail`, and Phase-2 adaptation each decide victory vs. defeat.
