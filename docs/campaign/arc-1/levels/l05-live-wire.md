# L05 — Live Wire

> **Arc 1 · Level 05** · `Intro` · **Board:** 5×4 (S) · **Mana:** 1 · **HP:** You 10 vs. Rival 6 · **Rival:** *Quickdraw*

![L05 Live Wire](./l05-live-wire.png)

## Concept Taught ("Aha!")
> *"You can re-route a live circuit mid-fight — an in-place flip (`F`, `1M`) keeps the orb inside the piece and swings it from shield to cannon the moment the rival shifts."*

Introduces mid-fight adaptation, the Time Spine's `+3` scripted-shift telegraph, and the critical rule difference between **in-place flip/rotate (keeps resting orb)** vs. **moving a piece (drops its orb)**.

## Rival Machine & Teaser
- **Quickdraw** (100% `rivalTwin` hardware, 1 scripted shift):
  - **Phase 1 (ticks 1–7):** Its mirrored `Elbow Pipe` feeds a `2`-barrier on even ticks (2, 4, 6) while a side `Pulse Core` pings **2 dmg on odd ticks** (3, 5, 7). Your starting **Corner Core** feeds your locked `Aegis Clamp`, blocking every ping.
  - **Turn-8 Shift (previewed on Spine from Turn 5):** Quickdraw flips its own loaded elbow (`flipped: true → false`), dropping its guard and drawing a second cannon — hitting for **4 dmg per odd tick** from tick 9 onward.

## Curated Bin & Verified Winning Line(s)
- **Curated Bin:** Empty (0 cards) — the entire decision is timing one `1M` flip of your starter **Corner Core** (`2M`).
- **Clutch Flip (optimal):** Hold guard through Phase 1, then press `F` on Turn 7 or Turn 8 (keeping the orb inside the piece). Shots land on ticks 8, 10, 12 while you absorb 4+4 on ticks 9, 11 → **Victory on tick 12 with 2/10 HP**.

## Playtest & Anti-Cheese Verification
- **Rotation & re-place physically sealed:** Four pylons at `(2,1)`, `(2,3)`, `(0,2)`, `(4,2)` block every rotation and alternative anchor; Corner Core costs `2M > 1M` max mana so removing it is irreversible.
- **Move-instead-of-flip punished:** The Corner Core holds an orb during every action phase; every legal move on any turn (even directly into the flipped pose on Turn 8) drops the carried orb and loses.
- **Timing & anti-toggle verified:** Never flipping loses tick 17; Turn-1 flip feeds the barrier and loses tick 9; one beat early (Turn 5/6) loses tick 11; one beat late (Turn 9/10) loses tick 13; toggling every turn loses.
