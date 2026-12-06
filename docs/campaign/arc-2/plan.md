# Arc 2 — "Overdrive": Progression & Concept Plan (v2 — signed off)

> High-level design plan and verified engine contract for Arc 2 (*Overdrive*). Piece names match `src/content/pieces.ts`.
> **Status:** Signed off by creator and independently verified against `stepTick` (including Astra's adversarial simulation review).
> **Grounding:** Every number tagged ✅ was produced by `stepTick` on real `PIECE_DEFS`.

**What changed since rev. 3, in one breath:** `Overclock Arm`, the 1-tile `Doubler`, `Harmonic Resonator`, and `Flywheel Base` are retired from the campaign (kept in code & Workbench). The playtest winners **`Shuttle 2×`** and **`Echo Frame`** (`+IN` merge) are in, joined by the new 2×2 boss weld **`Ping-Pong Shuttle`**. **No Cryo in Arc 2** (Cryo + Armor Block debut together in Arc 4). The big payoff loop is the **Skim + Shuttle reactor**: an exact ×2 per lap with no ceiling, emptied by **one flip (`F`)**.

---

## 1. Campaign Roster Map (all 43 pre-Arc-3-weld player pieces; 45 total with Arc 3's `Fuse Cannon` & `Tuning Fork`)

| Arc | Name | Verb | Question the player answers |
|---|---|---|---|
| 1 | *First Current* | **route** | "What does each tile do to an orb?" |
| 2 | *Overdrive* | **compound** | "How does an orb grow from its own history: distance, rhythm, replay, feedback?" |
| 3 | *Clockwork* (proposed) | **store, sync, warp, cross** | "How do I bend time and space: hold, release, latch, teleport, cross lanes?" |
| 4 | *Interference* (proposed) | **disrupt & react** | "How do I fight the rival's machine and turn its hits into fuel?" |

| Piece (`id`) | Arc | Role / why there |
|---|---|---|
| `Pulse Core`, `Heavy Core`, `Straight Pipe`, `Elbow Pipe`, `Rail Cannon`, `Aegis Clamp`, `Alternator Gate`, `Booster Coil`, `Splitter` | 1 | Fundamentals (9). `Elbow Pipe` is Arc 2's one-flip valve; `Alternator Gate` is Shuttle's first partner; `Heavy Core` is Echo's lone-replay gear. |
| `Corner Core`, `Boost Cannon`, `Boost Elbow`, `Shield Switch`, `Split Guard` | 1 (welds) | Arc 1 rewards (5). `Split Guard` returns as L9's star (mega-orb → half attack, half shield). |
| **`Momentum Rail`** (`momentum_straight`) | **2** | Distance → value (`+1, +2, +3…`). |
| **`Momentum Bend`** (`momentum_elbow`) | **2** | Streak around corners; also Arc 1 L8 *The Switchyard*'s rival hardware. |
| **`Rail Spur`** (`momentum_bar`) | **2 (weld, L7)** | Instant `+1, +2` (+3 total) streak starter. |
| **`Skim Pipe`** (`skim_pipe`) | **2** | Lane-maker: splits `v → (v−1)` + `1` one tick apart — exact Shuttle ping-pong rhythm. |
| **`Shuttle 2×`** (`shuttle_doubler`) | **2 ★** | Arc 2's only doubler; doubles only when both tracks take turns. |
| **`Echo Frame`** (`echo_frame`) | **2 ★** | Replays one socket tile; `+IN` merges simultaneous arrivals (previews Combiner). |
| **`Combiner`** (`combiner`) | **2** | Closes feedback rings with no ceiling. |
| **`Ping-Pong Shuttle`** (`pingpong_shuttle`) | **2 (weld, L10)** | New 2×2 boss weld: `Skim Pipe` + elbow + `Shuttle 2×`. One inlet → doubled main + doubled side lane. |
| `Capacitor`, `Banked Elbow`, `Sync Gate`, `Portal In`, `Portal Out`, `Crossover`, `Rotary Core`, `Resonator`, `Forge Junction` | 3 | Store, sync, warp, cross (9). `Capacitor` (L7) & `Crossover` figure-8 reactor (L10) appear as honest rival-only teases in Arc 2. |
| `Cryo Rail`, `Armor Block`, `Retaliation Core`, `Counter Arm`, `Overflow Core`, `Aegis Converter` | 4 | Frost & counter-fire (6). Cryo debuts strictly alongside Armor Block. |
| `Overclock Arm`, `Doubler`, `Harmonic Resonator`, `Flywheel Base`, `Dynamo`, `Tap Dynamo` | **retired** (Workbench) | Kept in code, Workbench, and Legacy Test Levels; removed from all campaign levels. |

Count check: 14 Arc 1 + 8 Arc 2 + 9 Arc 3 + 6 Arc 4 + 6 retired = **43** ✓ (45 total after Arc 3 adds `Fuse Cannon` and `Tuning Fork`).

---

## 2. Arc 2 Identity & Thesis

**Fantasy:** From workbench to dyno shop. Arc 1 made a current *do things*; Arc 2 makes it **compound**. Every rival is a hot-rodder tuning the same parts in plain sight.

**Thesis: Arc 2 pieces have *memory*.**

| Lever | Piece | What it remembers | Grows by… | Price |
|---|---|---|---|---|
| **Distance** | `Momentum Rail` / `Bend` | Orb remembers its unbroken streak | `+1, +2, +3…` | Travel time; any other tile is a seam |
| **Rhythm** | `Shuttle 2×` | Piece remembers which track fired last | `×2` | Both tracks must take turns; one lane = one-shot |
| **Replay** | `Echo Frame` | Orb remembers it already looped once | Runs socket tile twice | `+2` ticks; Pulse cadence merges at `+IN` |
| **Taps** | `Skim Pipe` | — (splits one lane into two staggered lanes) | `v → (v−1)` + `1` | `−1` on main payload |
| **Feedback** | `Combiner` | Ring remembers every lap | Merges instead of clashing: exponential loops | Spin-up time; needs a flip valve (`F`) |

---

## 3. Verified Engine Truths & Reactor Math

### 3.1 Engine Safeguards & Decaying Momentum (Phase 0)
- **Decaying Momentum (`src/engine/simulation.ts`):** Entering a Momentum tile increments momentum by `+1` and boosts the orb by its momentum (`+1, +2, +3…`). Entering **any** non-Momentum tile ticks momentum down by `1` (`m → max(0, m − 1)`), with **zero arbitrary exceptions** (fast orbs coast further than slow ones; `»1` fades to `0`, `»2` coasts across 1 tile, `»3` coasts across 2). Merging two orbs (`Combiner` or `Echo +IN` merge) resets momentum to `0`.
- **No free move-back reset (`src/engine/actions.ts`):** Returning a moved `Shuttle 2×` or `Alternator` to its exact turn-start cell & pose refunds mana **and restores its turn-start `cellStates` (`altIndex`)**. Genuine moves to another cell still cost `1M` and reset `altIndex` to `0`.
- **Clean tiles (no extra tile chrome):** Valve flips use the existing **`F`** keybind (same verb as Arc 1 L3 & L5) — no clickable `F` button/chip added to tiles.
- **Unsettled Momentum:** Moving/rotating a Momentum tile acts as a plain pipe (`+0`, resets streak) for that tick (prevents leapfrog streak farming).

### 3.2 Echo Frame (`echo_frame`)
- **Zero Momentum special-casing:** `Echo Frame` caps (`+IN` / `⟲×2`) follow the exact same decaying-momentum law (`−1` per tick) as every other non-Momentum tile.
- **Core identity — Replay + `+IN` Merge:** With a `Pulse Core` (cadence 2), the returning echo arrives at `+IN` on the same tick as the next fresh orb and merges (`sum`, streak `0`), running the socket one more time before exiting (`Echo[Pipe]` = `4`/4t; `Echo[Booster]` = `2 → 4 → +2 merge = 6 → 8`/4t!). With a `Heavy Core` (cadence 3), orbs echo solo without merging (`Echo[Booster]` = `7`/3t).

### 3.3 Shuttle 2× & Reactors ✅
- **Single-track Shuttle:** `4, 2, 2, 2…` (one-shot; head parks on dead track).
- **Alternator → Shuttle:** every orb doubles (`4, 4, 4…`).
- **Skim → Shuttle Ping-Pong:** `Heavy → Rail → Rail → Skim → A ; skim → Bend → B` = **`10` dmg + `⛨ 4`** every 3t (straight axis is **6 cells long** — size L05 accordingly or fold via Bend).
- **8-Tick 1-Combiner Shuttle Loop (gentle L08 entry!):** Skim tap feeds a sink (cannon/clamp) directly while ONLY the main track recirculates through **1 `Combiner`** → main orb grows **`2 → 6 → 14 → 30 → 62 → 126…`** every 8 ticks (one flip empties!).
- **10-Tick & 12-Tick 2-Combiner Shuttle Loops (exact ×2 per lap):**
  - 10-tick Pulse loop: `4 → 12 → 28 → 60 → 124`, 5 trains (`60 × 5` on turn-42 flip).
  - 12-tick Pulse/Heavy loop: `4 → 12 → 28 → 60` (`328` cascade) / `6 → 18 → 42 → 90` (`312` cascade) on **one flip `F`**.
- **Hands-Free Exponential `Twin Echo` Reactor (L09 / L10 discovery!):**
  - `Pulse → Alternator → two Echo Frames wrapping one Shuttle 2× → top Combiner → Splitter → feedback Combiner` in `4×7` fires **`32@48, 56@52, 72@64, 120@68, 248@84, 504@100`** completely hands-free with zero clashes! Providing 2 `Echo Frame`s in L09/L10 Bins unlocks this discovery.
- **Rival Figure-8 `Crossover` + `Shuttle 2×` Reactor (L10 *The Governor* spectacle ✅):**
  - Verified clash-free in `stepTick`: one loop routes Track A → `Crossover` → Track B → `Crossover` → injector Combiner → Track A (mirrored 180° for the enemy board).

---

## 4. Arc 1 L8 (*The Switchyard*) Rebalance — Applied ✅

Replaced `enemy_overclock_arm` with two chained `enemy_momentum_elbow`s (`l08-sy-bend-1` at `(1,2)` `N → E`, `3 → 4`; `l08-sy-bend-2` at `(2,2)` `W → S`, `4 → 6`) feeding `enemy_adder` `(2,3)` (`6 → 8`) → `enemy_cannon` `(2,4)`. In the subsequent polish pass (`19 / 44 HP`), the Turn-5 empty `enemy_alternator` shift cleanly alternates plain `3`-hits (`6, 12, 18, 24…`) with `8`-hits (`9, 15, 21, 27…`), making `Shield Switch` (`LINE S`) sync natively to the rival's period-6 rhythm — zero Overclock Arm anywhere in Arc 1.

---

## 5. Progression Ladder (10 Levels)

**Anti-over-locking rule:** Lock **only producers** (and at most one endpoint) on intros. Never pre-lock a solution outline that leaves one obvious hole. Bins are the scalpel, not locks. Every level ships with **2–3 progressive `hints`**.

| # | Title | Type | Size | Target | New thing in hand | Rival role (honest `rivalTwin` hardware) |
|---:|---|---|:-:|:-:|---|---|
| 1 | **Rolling Start** *(keep)* | Intro | XS | 4–8t | `Momentum Rail` (streak + seam) | *Pace Car*: `enemy_rail_spur` |
| 2 | **Long Way Round** *(keep)* | Intro | S | 6–12t | `Momentum Bend` (longer = harder & later) | *Hairpin*: period-3 barrier, `enemy_momentum_*` |
| 3 | **Off the Top** *(non-spoiler rival)* | Intro | S | 8–12t | `Skim Pipe` (`3 → 2 + 1`, the 1 gets the full ride) | *The Split-Beat*: Arc 1 Splitters & Booster (no Skim spoiler) |
| 4 | **Head Swap** *(non-spoiler rival)* | Intro | S | 10–15t | `Shuttle 2×`: feed both tracks (`Alternator Gate`) | *Twin-Beat*: flat `⛨ 2` guard + teases L06 `enemy_echo_frame` (`+IN` merge) |
| 5 | **Ping-Pong** *(non-spoiler rival)* | Intro | S/M | 14–20t | `Skim` → `Shuttle 2×`: one core, doubled attack & shield | *Counterweight*: `⛨ 6/6/8` armor + `4`-hit beat (no Skim/Shuttle spoiler) |
| 6 | **Encore** *(rebuilt)* | Intro | S | 10–18t | `Echo Frame`: socket replay + `+IN` merge (`Echo[Booster]` = `8`) | *Call & Response*: non-spoiler barrier + teases L08 `enemy_combiner` |
| 7 | **Pit Lane ★** *(rebuild Bin)* | **Mid-Arc** | M | 18–26t | Open synthesis + `Rail Spur` weld (zero Overclock/Combiner) | *The Pit Boss*: Swarm → scripted real `enemy_capacitor` (Arc 3 tease) |
| 8 | **Flywheel** *(new)* | Intro Open | M | 30–48t | `Combiner`: 1-Combiner 8t or 2-Combiner 10/12t reactor + one-flip `F` valve | *The Spinner*: pre-spun ring + **scripted valve flip** into its clamp |
| 9 | **Redline** *(new)* | **Pre-Boss Showpiece** | M/L | 30–45t | Reactor duel: mega-orb as sword, shield, `Split Guard`, or `Twin Echo` | *Redline*: visible rival reactor cascading at you on a forecast tick |
| 10 | **The Governor ☠** *(rewrite)* | **Boss** | L | 36–54t | Full Arc 2 synthesis + **`Ping-Pong Shuttle`** weld (ZERO Cryo!) | 3 phases: Swarm → independent Wall → Overdrive (`enemy_crossover` figure-8 reactor!) |

---

## 6. Level Design Constraints (Verified)

- **L04 · Head Swap:** Locked `Pulse Core` + locked `Shuttle 2×` on an open `5×4` board (eliminates orb-recycling & reset micro cleanly). No Booster/Momentum/Heavy/Straight Pipe. Rival barrier covers every tick from tick 2 at a clean flat `⛨ 2` (100% Arc 1/2 rival hardware, zero Arc 3 leakage).
- **L05 · Ping-Pong:** Locked `Heavy Core`. Board sized cleanly (e.g. `5×6` or `6×5` — straight `Heavy → Rail → Rail → Skim → Shuttle → Cannon` is 6 cells!) or bent cleanly with `Momentum Bend`. Bin has `Skim`, `Shuttle`, Momentum Rails/Bends, elbow, cannon, clamp (**no Splitter, no Alternator**). Avoid naming collision with legacy *The Metronome* (name rival *Counterweight*). Both doubled attack (`10`) AND doubled shield (`⛨ 4`) are mandatory (pure attack rush dies to rival beats; undoubled `5 + ⛨ 2` loses).
- **L06 · Encore:** Two-core cadence discovery (`5×5`, locked `Pulse Core` + locked `Heavy Core`, ONE `Echo Frame`, **`14 / 4 HP`**). Putting `Echo[Booster]` on the Heavy Core only reaches `7` (solo replay, bounces off `⛨ 7`), while putting it on the *smaller* `Pulse Core` triggers `+IN` merging (`2 → 4 → merge +2 = 6 → 8`), piercing `⛨ 7` using zero Momentum tiles — freeing Momentum for `Heavy → Rail → Bend → Clamp` (`⛨ 6` on the beat) against *Call & Response*'s `enemy_combiner` slams. `14 HP` gives a teaching recovery window if a player tests the Heavy-Echo trap first, while every static alternative still loses cleanly.
- **L07 · Pit Lane ★:** Keep rival structure (Swarm → Turn-6 `enemy_capacitor` banking a `6`-slam on the heavy beat), tuned to **`20 / 88 HP`** with a crisp **9-card Bin**: `momentum_bar` (`Rail Spur`), `momentum_straight`, `2 × momentum_elbow`, `skim_pipe`, `shuttle_doubler`, `echo_frame`, `rail_cannon`, `aegis_clamp` (`overclock_arm` & `combiner` excluded; `splitter_wedge` & `alternator_gate` trimmed as dead weight here, returning in L09/L10). Restores verified **`Echo Frame`** (`Heavy → Echo[Rail] → Clamp` `⛨ 5`, tick 19 win) and **`Skim Pipe`** (`Heavy → Skim → Shuttle 2× → Clamp` `⛨ 4`, tick 19 win) archetypes alongside Rail Spur shield, Shared Shuttle, Spur offense, and Adaptive re-tune wins.
- **L08 · Flywheel:** Open M board (`5×6` or `6×6`), ONLY primed core locked. Bin includes `2 combiners`, `skim_pipe`, `shuttle_doubler`, `alternator_gate`, elbows, pipes, cannon. Barrier tuned so **BOTH** the gentler **8-tick 1-Combiner Shuttle loop** (`2→6→14→30→62`) AND the **10/12-tick 2-Combiner Shuttle loop** (`4→12→28→60`) win cleanly via **one `F` flip**, while straight lines and Splitter bleed bounce! Rival *The Spinner* pre-spins its own ring and executes a forecast scripted flip into its own clamp.
- **L09 · Redline:** Open M/L board (`6×6` or `7×6`), locked primed core for designable parity. Full Arc 2 kit + `Split Guard` + **2 `Echo Frame`s** (enabling `Twin Echo` hands-free reactor!). Rival *Redline* spins a visible Skim-Shuttle reactor and flips it at the player on a forecast tick. Multiple distinct verified wins: reactor-into-clamp, reactor-into-`Split Guard` (remember `Split Guard` halves `v → ⌈v/2⌉` shield + `⌈v/2⌉` cannon!), early-dump race kill, or `Twin Echo` exponential reactor.
- **L10 · The Governor ☠:** Open L board (`7×6`), 2–3 grace ticks, full Arc 2 kit + **`pingpong_shuttle`** weld + 2 `Echo Frame`s, **ZERO Cryo**. Three phases:
  1. **Swarm:** frequent small pressure with survivable gaps (answerable by `Ping-Pong Shuttle`, skim clamps, etc.).
  2. **Wall:** independent visible barrier feed (so flipping the reactor in Phase 3 does NOT accidentally drop the boss's wall!).
  3. **Overdrive:** the boss's visible **figure-8 `enemy_crossover` + `enemy_shuttle_doubler` reactor** flips at the player on a forecast tick!
  Prove static anticipating win, 1–2 edit adaptive win, and anti-cheese losses.
