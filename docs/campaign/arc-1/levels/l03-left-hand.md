# L03 — Left Hand

> **Arc 1 · Level 03** · `Intro` · **Board:** 4×4 (S) · **Mana:** 1 · **HP:** You 12 vs. Rival 10 · **Rival:** *Mirror Rig*

![L03 Left Hand](./l03-left-hand.png)

## Concept Taught ("Aha!")
> *"Some shapes need mirroring (`F`) — rotation alone can never make a left-hand turn."*

Every rotation of an **Elbow Pipe** is a right-hand turn (`S→E`, `W→S`, `N→W`, `E→N`). Only mirroring (`F` or clicking the on-board `F ⇄` cue chip) yields the `W → N` left-hand corner needed to close both synchronized lanes.

## Rival Machine & Teaser
- **Mirror Rig** (static, 100% `rivalTwin` hardware): a 180° point-mirror of your twin-lane rig — two `Pulse Core`s firing West into genuinely mirrored `Elbow Pipe`s (`flipped: true, rot 1 → E→S`) and down into twin `Rail Cannon`s, framed by two matching pylons.
- Fires **2 + 2 = 4 dmg on ticks 3, 5, 7** (lethal on tick 7 against 12 HP).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (2 cards):** `Elbow Pipe` (1M) ×2, with **1 mana/turn** (place one corner per turn).
- **Intended Line:** Turn 1 place mirrored `Elbow Pipe` (`rot 1, flipped: true`) at corner A `(2, 1)` (or B `(2, 3)`); Turn 2 place the second mirrored elbow at the other corner. Deals 2 on tick 2, 4 on tick 4, 4 on tick 6 → **Victory on tick 6 with 4/12 HP**.
- **Recovery / Late Corner:** Dropping unflipped and flipping free on the same turn, fixing Turn 2 + placing B on Turn 3, or delaying corner B to Turn 3 all still win on **tick 6**. Waiting until Turn 4 loses.

## Playtest & Anti-Cheese Verification
- **Closed rotation-micro exploit:** Earlier single-lane builds allowed catching an orb in an unflipped `W→S` elbow and rotating it to `E→N` every tick. Twin synchronized lanes + `1M` max mana + structural pylons at `(3, 1)` & `(3, 3)` make rotation-only micro mathematically impossible: swinging one lane spends the turn's entire mana and leaves the second lane dead (max 6 dmg dealt; rival survives at 4 HP).
- **Exhaustive F-free search proof:** Over 1,000+ explored multi-turn place/rotate-only branches with zero flips, **0 winning lines exist** (best rival HP = 4); enabling `F` immediately finds the tick-6 victory.
