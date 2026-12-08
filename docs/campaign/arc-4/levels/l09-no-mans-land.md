# L10 — No Man's Land ★

> **Arc 4 · Level 10** · `Pre-Boss ★` · **Board:** 5×5 (M) · **Mana:** 5 · **HP:** You 40 vs. Rival 70 · **Rival:** *Barrage*

![L10 No Man's Land](./l09-no-mans-land.png)

## Concept Taught ("Aha!")
> *"My board is a map: safe columns, armored columns, mirrored columns."*

Arc 4's **Pre-Boss Showpiece** turns the entire 5×5 board into a **five-column tactical danger map** with three unlocked back-row starter cores (`Pulse Core (0,4)`, `Heavy Core (2,4)`, `Pulse Core (4,4)`) and **scarce defensive plates** — only **1 `Armor Block`** and **1 `Reflector`** for **three** incoming danger columns (`Cryo`, `Hijack Siphon`, and `Lightning Rod`). Every column demands an intentional call: armor what you hold, mirror what pays back, jump stolen loot across kill zones with **Portals** into safe right-hand lanes (where **`Echo Frame`** or **`Shuttle 2×`** can amplify it in peace), vacate what isn't worth guarding, never fire blind beams up Barrage's mirrored column 3, and raid Barrage's exposed Shield Wall on column 4.

## Rival Machine & Teaser
- **Barrage** (static, 5×5, 100% honest `rivalTwin` hardware ONLY, zero clashes/spills, previewing **`enemy_lightning_rod`** as weld tease `+1` for L11 ☠ and **`enemy_reflector`**):
  - **Col 0 — Cryo Danger:** `Heavy → +2 → Conduit → Cryo Rail` fires a **`2`-tick Cryo beam** on `4, 7, 10, 13, 16…` (freezing 2 of every 3 ticks).
  - **Col 1 — Siphon Danger:** Real **`enemy_hijack_cannon`** at `(1,0)+(1,1)` fires Siphon on `3, 6, 9, 12…` directly ahead of a **`5`-dmg Heavy+Booster barrel** (`4, 7, 10, 13…`). Unarmored player lanes feed Barrage your own orbs; a `Reflector` bounces its Siphon into its own `5`-orb barrel, denying `5` dmg and handing you the `5`-orb every 3 ticks!
  - **Col 2 — Reactive `Lightning Rod` (`enemy_lightning_rod`):** Occupying `(2,3)+(2,4)` — every tick `T` you deal unblocked HP damage, it fires Cryo down column 2 on `T+1` (freezing column 2 on `T+2`, for `2` ticks at `≥ 4` dmg).
  - **Col 3 — Mirrored Safe Lane:** **`enemy_reflector (3,4)`** guards a **`6`-dmg Capacitor Hammer** (`6, 10, 14, 18…`). Safe from incoming rival beams, but firing Cryo freezes your own column and firing Siphon feeds Barrage's trap `Rail Cannon` at `(4, 4)`!
  - **Col 4 — Safe & Exposed:** Zero incoming rival beam, and Barrage's **`⛨ 4` even-tick Shield Wall** (`4, 6, 8, 10…`) sits wide open to player `Cryo Rail`, `Siphon`, or `Hijack Cannon` (above the Col-3 Reflector's trap Cannon at `(4, 4)`).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (18 cards — 15 distinct non-pipe defs: 17 non-pipe cards + 1 `Straight Pipe`, `5M`/turn; NO `lightning_rod` — debuts at L11 ☠; all 17 non-pipe instances pass strict single-card deletion):** `Armor Block` (`1M`), `Reflector` (`3M`), `Cryo Rail` (`2M`), `Siphon` (`3M`), `Hijack Cannon` (`4M`), `Retaliation Core` (`3M`), `Overflow Core` (`3M`), `Echo Frame` (`3M`), `Shuttle 2×` (`3M`), `Capacitor` (`2M`), `Portal In` (`1M`), `Portal Out` (`1M`), `Booster Coil` (`2M`), `Rail Cannon` ×2 (`2M`), `Aegis Clamp` ×2 (`2M`), `Straight Pipe` (`1M`).
- **Win 1 — Armor, Mirror & Portal Map (Hint 3 literal, static):** `Reflector (1, 1) → Portal In (1, 2) ⟹ Portal Out (3, 2) → Rail Cannon (3, 1)` jumps stolen `5`-orbs cleanly over the Lightning Rod column; `Armor Block (2, 0)` guards `Heavy (2, 4) → Booster Coil (2, 3) → Rail Cannon (2, 2)`; `Pulse (4, 4) → Straight Pipe (4, 3) → Aegis Clamp (4, 2)` aligns with the Hammer; Col 0 vacated → **Victory on tick 29 with 16/40 HP** (`0` clashes).
- **Win 2 — Reflector Counter-Punch & Hijack Economy (static):** **Victory on tick 22 with 16/40 HP** (`0` clashes).
- **Win 3 — Primitive `Siphon → Clamp` + `Cryo Rail` Disruption + `Retaliation`:** **Victory on tick 23** (`0` clashes, `0` spills).
- **Win 4 — Standing Wave (`Overflow Core`) + Retaliation Capacitor Bank + `Hijack Cannon` (static):** **Victory on tick 26 with 12/40 HP** (`0` clashes).
- **Win 5a & 5b — Adaptive 2-Edit Live Pivots:** Re-aiming a misplaced Reflector on Turn 7 (`movePiece + rotatePiece`) OR bolting `Armor + Reflector` on Turn 6 (`placePiece`) flips a tick-18 Defeat into **Victory on tick 22**.
- **Win 6 — Cross-Arc `Echo Frame` Double-Boost (static):** `Reflector (1, 1) → Portal In (1, 2) ⟹ Portal Out (3, 4) → Echo Frame (3, 3)[Booster Coil (3, 2)] → Rail Cannon (3, 0)` double-dips every stolen `5`-orb (`5 → 7 → 9` dmg, `10` `wrapper_echo` hops) while `Cryo Rail (4, 3)` disrupts Col 4's Shield Wall and `Armor Block (2, 0)` guards `Heavy (2, 4) → Aegis Clamp (2, 3)` → **Victory on tick 34 with 1/40 HP** (`0` clashes; both deleting `Echo Frame` alone AND replacing it with direct `Portal → Booster → Cannon` lose cleanly).
- **Win 7 — Cross-Arc `Shuttle 2×` Safe Bridge (static):** 6-card minimalist line where `Shuttle 2× (3, 3)+(4, 3)` bridges both safe right-hand lanes — stolen Col-1 `5`-orbs warp via `Portal Out (3, 4)` to double **`5 → 10` dmg** on Track A (`Rail Cannon (3, 2)`) while Col 4's starter `Pulse Core (4, 4)` doubles **`2 → ⛨ 4` Hammer-aligned shield** on Track B (`Aegis Clamp (4, 2)`) and slides the `2×` head straight back (`9` Track-A slides & `8` Track-B slides) → **Victory on tick 30 with 20/40 HP** (`0` clashes; both deleting `Shuttle 2×` alone AND replacing it with straight wiring lose cleanly).

## Playtest & Anti-Cheese Verification (`21/21` Vitest tests)
- **Map discipline, blind-beam traps, & full-Bin dumps verified:** Passive play dies on **tick 16** (`70/70` rival HP); naive unarmored builds and five D18 full 18-card dumps (including Astra regression & active `Echo Frame` / `Shuttle 2×` placed in unarmored danger columns) lose cleanly; shifting Win 1's Reflector/Portal into Col 0, shifting Win 4 into unarmored danger lanes, or shifting `Hijack Cannon` from Col 4 into mirrored Col 3 all trigger defeat; blind Cryo/Siphon up Col 3 freezes your own lane or feeds Barrage's trap Cannon.
- **100% non-pipe instance utility verified:** Deleting any single non-pipe card (all 17 instances, including `Echo Frame`, `Shuttle 2×`, both `Rail Cannon`s, and both `Aegis Clamp`s) from its verified winning build flips Victory to Defeat.
