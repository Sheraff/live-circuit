# L06 — Tick-Tock

> **Arc 1 · Level 06** · `Intro` · **Board:** 5×4 (S) · **Mana:** 3 · **HP:** You 6 vs. Rival 6 · **Rival:** *The Relay*

![L06 Tick-Tock](./l06-tick-tock.png)

## Concept Taught ("Aha!")
> *"An Alternator Gate sends its orbs straight, side, straight, side… — always straight FIRST. So WHICH sink sits on which branch, and HOW FAR down each branch, decides what lands on which tick."*

Introduces the **Alternator Gate** (`2M`) and compound period math (`Pulse Core` period 2 × 2 branches = **4-tick beat per branch**) on an **open 5×4 board** where only your locked, primed `Pulse Core` `(2, 3)` is pre-placed. Because the whole machine comes from the Bin, you must read the gate's straight-first alternation and branch lengths to land shots in the barrier gaps (ticks 3, 7, 11) and shields on the heavy hits (ticks 4, 8).

## Rival Machine & Teaser
- **The Relay** (static, 100% `rivalTwin` hardware):
  - **Center heavy lane (`x=2`):** `Pulse Core → Shield Switch` (`enemy_t_shield`, previewing the L08 weld) `→ Booster Coil (+2) → Rail Cannon` — deals **4 dmg on ticks 4, 8, 12, 16** and raises a **`⛨ 2` barrier on ticks 5, 9, 13**.
  - **East guard lane (`x=4`):** primed `Pulse Core → Aegis Clamp` — raises a **`⛨ 2` barrier on tick 1 and every even tick** (`2, 4, 6, 8…`).
- Together, The Relay's `⛨ 2` barrier is up on **every tick except one gap per 4-tick beat** (`3, 7, 11, 15` — the tick right before each heavy 4-hit).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (5 cards):** `Alternator Gate` (2M), `Aegis Clamp` (2M), `Rail Cannon` (2M), `Straight Pipe` ×2 (1M each) — no `Elbow Pipe`, no `Shield Switch` weld. At `3M`/turn (one 2-cost module per turn), the build takes 3 turns and build order matters.
- **Hands-Off Rhythm — East or West Mirror (optimal, zero spills):** Place `Alternator Gate` at `(2, 2)` on Turn 1 (upright `S → N/E`, or flipped `S → N/W` for the West mirror), `Straight Pipe` at `(2, 1)` + `Rail Cannon` at `(2, 0)` on the straight branch (hits gaps `3, 7, 11`), and `Aegis Clamp` right beside the gate at `(3, 2)` or `(1, 2)` (blocks `2` of each heavy hit on `4, 8`) → **Victory on tick 11 with 2/6 HP** (any build order works as long as the gate is down Turn 1, pipe by Turn 2, cannon by Turn 3, and clamp by Turn 4).

## Playtest & Anti-Cheese Verification
- **Exhaustive wiring × schedule proof:** Across all **117 connected wirings** (30 leak-free, 24 gated) and every build schedule, **only the East/West mirror pair ever wins** (8 valid build schedules each, always Turn-1 gate, **tick 11 at 2 HP**). All leaky wirings lose.
- **Zero-spill traps all lose:** Swapped jobs (clamp straight, cannon side), cannon straight with no pipe (fires into barriers on 2, 6), clamp one pipe out (shields 1 tick late on 5, 9), pipe under the gate (slides every beat 1 tick late), pure cannon (dies on tick 8), and late Turn-2/3 gates (orb 0 spills and breaks phase) all lose.
- **Hard ceiling & hand-steering closed:** Every player orb is `2` with no Cryo, making tick 11 / 2 HP a hard ceiling for *any* line. Exhaustive multi-turn loaded-gate steering cannot beat tick 11 / 2 HP (and cannot rescue the swapped wiring); `Clamp ↔ Pipe` or `Gate ↔ Clamp` swap-micro at best ties while paying `2M` every hit beat; free gate re-seat ("all cannon") starves the clamp and loses on tick 8.
