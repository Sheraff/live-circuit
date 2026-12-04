# L06 — Tick-Tock

> **Arc 1 · Level 06** · `Intro` · **Board:** 4×4 (S) · **Mana:** 3 · **HP:** You 6 vs. Rival 6 · **Rival:** *The Relay*

![L06 Tick-Tock](./l06-tick-tock.png)

## Concept Taught ("Aha!")
> *"An Alternator Gate automates the split you just did by hand: straight, side, straight, side — firing straight first."*

Introduces the **Alternator Gate** (`2M`) and compound period math (`Pulse Core` period 2 × 2 branches = **4-tick beat per branch**). By placing the gate at `[J1]` `(1, 2)` and the pipe above it at `[J2]` `(1, 1)`, one core automatically feeds both your cannon (ticks 3, 7, 11) and your side-mounted clamp (ticks 4, 8, 12).

## Rival Machine & Teaser
- **The Relay** (static, 100% `rivalTwin` hardware): mirrors the alternating rhythm with its **Shield Switch** (`enemy_t_shield`, previewing the L08 weld) feeding a **Booster Coil** (`+2`) into its `Rail Cannon`.
- Deals **4 dmg on ticks 4, 8, 12, 16** and raises a **2-shield on ticks 5, 9, 13** — a steady 4-tick clock that your gate naturally phase-locks against.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (2 cards):** `Alternator Gate` (2M), `Straight Pipe` (1M) — `3M` builds the whole lane on Turn 1.
- **Hands-Off Rhythm (optimal):** Place upright `Alternator Gate` (`S → N / E`) at `(1, 2)` and `Straight Pipe` at `(1, 1)` on Turn 1, then leave it alone. Clamp catches 2 of every 4-hit while cannons slip cleanly between barrier beats → **Victory on tick 11 with 2/6 HP**.

## Playtest & Anti-Cheese Verification
- **Closed clamp-swap exploit:** Locking the `Aegis Clamp` at `(2, 2)` (`in W`, fed only from `[J1]`) and keeping clamps out of the Bin removes the old exploit where players parked the gate on `[J2]` and swapped a clamp onto the rail on hit turns.
- **Closed re-seat / hand-micro exploits:** Re-seating the gate to force "all cannon" loses on tick 8 (extra shots bounce off the barrier and moving a loaded gate drops its orb). Exhaustive multi-turn adversarial search proves **nothing beats tick 11 / 2 HP** — manual steering can at best tie while burning mana on every hit turn.
- **Wrong slot / flipped / late gate:** Pipe-low/gate-high, flipped gate, or placing after orb 0 spills all lose on tick 8.
