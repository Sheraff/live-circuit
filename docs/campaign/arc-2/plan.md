# Arc 2 — "Overdrive": Progression & Concept Plan (rev. 3 — Final)

> High-level only: no coordinates, HP/mana numbers, exact Parts Bins, starter layouts or tick scripts.
> Those belong to the per-level builders. Piece names match `src/content/pieces.ts`.
> Rev. 3 folds in all user sign-offs (`Flywheel Base` adopted, `Skim Rail` deferred, symmetric Piercing `Cryo Rail`
> adopted) and GPT-6.2 Astra's Step 2 simulation checks. Every loop claim in §2 was **verified in `stepTick`**.

---

## 1. Arc identity

**Fantasy:** the apprentice moves from the workbench to the dyno shop. Arc 1 made a current *do things*;
Arc 2 makes it **compound**. Every rival is a hot-rodder tuning the same parts in plain sight.

**Thesis: four ways to grow a current, each with its own price.**

| Lever | Pieces | Grows by… | Price |
|---|---|---|---|
| **Distance** | `Momentum Rail` / `Momentum Bend` / `Rail Spur` | `+1, +2, +3…` per unbroken tile, per orb | travel time; any other tile is a seam |
| **Value** | `Overclock Arm` (2×) | doubling: *add first, double last* | awkward L + armor footprint; feed clashes |
| **Taps** | `Skim Pipe` | peels a `1` that gets the full momentum ride | `−1` on the main payload |
| **Feedback** | `Combiner` | merges a returning orb with fresh ones, no clash | spin-up time; rings are fragile (Cryo) |

Arc 1 ended on "value beats count once shields exist". Arc 2 reopens it: momentum makes **count** pay again,
doubling makes **value** explode, and `Combiner` closes both into **hands-free feedback loops**. The boss makes
the player choose a lever per phase.

**Entry assumption:** all of Arc 1 (flow, rotate/`F`, Time Spine, single-tick shields, clutch live edit,
`Alternator Gate`, `Booster Coil`, `Heavy Core`, `Splitter` + Arc 1 welds). Zero Arc 3/4 knowledge.

**Player kit added:** `Momentum Rail`, `Momentum Bend`, `Skim Pipe`, `Overclock Arm`, `Combiner`;
welds `Rail Spur` (exists) and `Flywheel Base` (new L9 weld, §7). `Skim Rail` is deferred unless L7 proves a need.

**Cut from Arc 2:** `Dynamo`, `Tap Dynamo` (mana stops mattering after turns 1–4), `Relief Valve` (arbitrary
threshold; `Combiner` loops are better), the forced sealed Momentum Ring level (old L9 *Centrifuge*).
`Crossover` stays **Workbench-only**. **Deferred:** Arc 3: `Portal In/Out`, `Sync Gate`, `Forge Junction`,
`Capacitor`/`Banked Elbow`, `Resonator`, `Rotary Core` (player). Arc 4: `Cryo Rail`, `Armor Block`,
`Retaliation Core`/`Counter Arm`, `Overflow Core`/`Aegis Converter`.
**Rival-only spectacle:** `Capacitor` (L7, Arc 3 tease) and **piercing** `Cryo Rail` (L9, Arc 4 tease).

---

## 2. Engine truths that shape this arc (verified in `simulation.ts`)

1. **Momentum is per orb and value-blind.** `n` unbroken momentum tiles add `n(n+1)/2` to *any* orb. Every
   non-momentum tile is a seam: `Skim Pipe`, `Splitter`, `Combiner` and `Overclock Arm` outputs are all plain.
   Streaks are **uncapped** (kept: an emergent combo on open boards, never a forced puzzle).
2. **Combiner = merge, never clash, while live and empty.** Two or more same-tick arrivals become one orb worth
   the sum; a lone arrival passes through as a plain conduit. A **frozen** Combiner clashes like any tile.
3. **Merging is not piercing.** Shields are a per-tick pool, so two hits landing on one tick deal exactly what
   their merged sum deals. And merging *before* rails forfeits one orb's momentum bonus. Merge to **feed a
   transformer or a loop**, not to beat a barrier.
4. **Skim needs `v ≥ 3` to read.** At `v = 2` it outputs `1 + 1`, identical to `Splitter`. At `Heavy` `3` it
   gives a visibly asymmetric `2 + 1`. Note `Splitter` *mints* (`3 → 2/2`), so Skim only beats it when the
   main payload matters: `v ≥ 5` (`4 + 1` vs `3/3`).
5. **Grid rings have even length `L`, and cadence vs. `L` decides everything.** A continuously fed ring retaining a
   positive return holds `L / gcd(L, c)` independent orb "trains" (`f` = feed value, `c` = cadence, `T` = per-lap
   momentum bonus; Splitter round-up bumps settled throughput slightly above the continuous formula — e.g. `13/3`
   vs `4` for Heavy Splitter).
   - `Pulse` (`c = 2`) into **any** grid ring: `c | L`, every train merges every lap, and the ring converges to
     **exactly** the same rails laid in a straight line (`f + T` per `c` ticks), just later. No free lunch.
   - `Heavy` (`c = 3`) into a 4- or 8-ring: trains never all merge, the ring **saturates and fires every single
     tick** starting at tick 14. Into a 6-ring (`3 | 6`): straight-line equivalent again.
6. **Momentum sequencing:** two routes differing by a `+2` detour keep the same parity, so a rival that opens
   every other tick cannot tell them apart. Timing lessons need a period-3 rhythm or a hard deadline that excludes
   short routes waiting for an opening.
7. **Order of operations:** `2 → Rail Spur (5) → 2× = 10` vs. `2 → 2× (4) → Rail Spur = 7`. `2×` only beats
   `+2` once `v > 2`.
8. **Overclock feed clash:** the multiplier has two inputs (W/S) and is *not* a Combiner. Any even ring with a
   `Pulse` feed clashes on lap 1 unless the feed is cut; the manual valve is cut-feed + open-exit (2 edits).
9. **Symmetric Piercing Cryo (Phase 0, §8):** freezes every occupied tile of a column from the front edge back,
   stopped **only** by a `spacer` cell (Armor), symmetrically for both player and rival. The struck armor cell
   itself freezes (locking edits on that piece temporarily), while every cell behind it stays live. Movement,
   clashes, shields and damage resolve *before* Cryo: a newly frozen tile can catch an arriving orb without
   applying its transform, and a subsequent arrival onto a held orb clashes (sparse trains may thaw and survive).
   `Overclock Arm`'s spacer *is* Armor: in its default pose it sits directly in front of its own multiplier,
   shielding the multiplier, Combiner, and core behind it!

### 2.1 Verified feedback-loop rigs (48-tick runs, cannon damage, no rival shields)

| Rig (2×2 unless noted) | Pulse feed | Heavy feed | Verdict |
|---|---|---|---|
| Straight line, 2 rails (reference) | `5` / 2t (110 total) | `6` / 3t (90) | baseline |
| Straight line, 3 rails (reference) | `8` / 2t (176) | `9` / 3t (126) | baseline |
| **Momentum Reactor** — `Combiner` + 2 `Momentum Bend` + `Splitter` | ramps `3,3,4,4,5…` → `5` / 2t (99) | **every tick** `3–5` (150) | Pulse = straight line; **Heavy = machine gun** |
| **Pilot Light** — `Combiner` + 2 Bends + `Skim Pipe` (skimmed `1` loops, main exits) | `4,4,5,5…` / 2t (103) | **every tick** `6,3,3` from t20 (152) | same law, fast ramp |
| **Runaway Reactor** — `Overclock Arm` + `Combiner` + `Splitter` | `2,2,4,4,6,6…` / 2t, no ceiling (242) | every tick, `+3` per train / 12t (243) | lossless: `2×` cancels `½` |
| **Skim Battery** (6-ring, main loops, skim exits) | constant `2` drip (28 / 36t) | constant drip | battery **never pays** without a manual valve |

**Corrections to the pitch, now canon:** (1) *Momentum Reactor:* terminal velocity is set by **rail count**, not
loop length, and equals the same rails laid straight; its payoff is **orb count** when cadence doesn't divide `L`.
(2) *Runaway Reactor:* confirmed, but a Pulse-fed 2×2 runs **two interleaved trains** (`2,2,4,4…`); cumulative
damage is quadratic and overtakes a 3-rail line around tick 36: a **slow burn**. (3) *Skim loop:* if the main
payload loops, it's a **battery** that only drips `1`s until a Clutch Valve dumps it; if the skimmed `1` loops (the
natural 2×2 pose) it's the *Pilot Light*. (4) The *Manual Clutch Valve* stays the optional single mega-burst.

---

## 3. Progression ladder (9 levels)

One new idea per level. **Intro** = XS/S, short, 1–3 solutions, the new thing is mandatory: a step brisker than
Arc 1 (no controls tutorial). **Open** = M/L, many valid machines.
Sizes: **XS** ≈ 3×3–4×3 · **S** ≈ 4×4 · **M** ≈ 5×5 · **L** ≈ 6×5–7×6.

| # | Title | Type | Size | Target Length | New thing in hand | Rival role |
|---:|---|---|:-:|:-:|---|---|
| 1 | **Rolling Start** | Intro | XS | 4–8t | `Momentum Rail` (streak + seam reset) | *Pace Car*: runs a `Rail Spur` |
| 2 | **Long Way Round** | Intro | S | 6–12t | `Momentum Bend` (longer = harder **and** later) | *Hairpin*: period-3 barrier rhythm |
| 3 | **Off the Top** | Intro | S | 8–12t | `Skim Pipe` on a `Heavy` (`3 → 2 + 1`) | *The Skimmer*: skims into its own barrier |
| 4 | **Double Time** | Intro | S | 8–12t | `Overclock Arm`, single pass (add first, double last) | *Double-Down*: wrong vs. right order |
| 5 | **Flywheel** | Intro | S | 10–16t | Manual Clutch Valve loop (cut feed, spin, open) | *The Spinner*: **first scripted shift** |
| 6 | **Feedback** | Intro | S | 14–19t | `Combiner`: the Runaway Reactor (automate L5) | *Confluence*: merges two lanes |
| 7 | **Pit Lane ★** | **Mid-Arc** | M | 18–26t | Open synthesis + `Rail Spur` | *The Pit Boss*: swarm → `Capacitor` |
| 8 | **Gear Ratio** | Pre-Boss Intro | S/M | 14–20t | Heavy-fed 4-ring fires **consecutive ticks** | *Low Gear*: a Pulse-fed ring |
| 9 | **The Governor ☠** | **Boss** | L | 24–36t | Synthesis + `Flywheel Base`: Swarm → Wall → Jam | *The Governor*: piercing `Cryo Rail` |

All welds in this ladder (`Overclock Arm`, `Rail Spur`, `Flywheel Base`) are locked in (§7).

**Curve:** 1→3 *distance & taps* (cheap, readable, satisfying). 4→5 *value* (single pass, then the clutch loop).
6 automates 5 exactly like Arc 1's Tick-Tock automated Live Wire. 7 breathes. 8 reveals the arc's deepest rule
(cadence vs. loop length). 9 makes the player switch levers and defend a machine against a column freeze.

---

## 4. Level briefs

**1 · Rolling Start (Intro, XS, 4–8t).** *Aha: "rails in a row speed up, and one plain tile kills it."* Locked
core and cannon a few tiles apart against a barrier a plain route can't beat. Rails plus exactly one
`Straight Pipe` decoy, which visibly resets the `+N` chip mid-chain. *Pace Car* runs a real `Rail Spur`.
*Watchouts:* no `Booster Coil`/`Heavy Core` (they substitute for the lesson); barrier sits between "all rails"
and "rails with a seam".

**2 · Long Way Round (Intro, S, 6–12t).** *Aha: "a longer road hits harder, but lands later."* The short route is
too weak; a winding Bend route punches through but lands later. **Astra fix:** the rival's barrier rhythm has
**period 3** (or the fight has a hard deadline), because a `+2` detour keeps parity and an every-other-tick
barrier can't distinguish routes. One required bend is left-handed (`F`). *Watchouts:* plain `Elbow Pipe` as a
decoy seam; **≤3 Bends** (no sealed ring); check delayed-placement phase tricks.

**3 · Off the Top (Intro, S, 8–12t).** *Aha: "skim one off, and the little orb gets the full ride."* One locked
**`Heavy Core`** must feed both a cannon and a clamp: `Skim Pipe` sends `2` on to attack and peels a `1` that
rides a short rail chain into the clamp (`1 → 2 → 4`). Visibly unlike Arc 1's even `Splitter` halves.
*The Skimmer* skims into its own barrier. *Watchouts:* **no `Splitter`** in the Bin (at `v = 3` it mints `2/2`
and dominates); a skim placed mid-chain must visibly lose the main streak; "everything into one lane" loses.

**4 · Double Time (Intro, S, 8–12t).** *Aha: "boost first, double last."* The `Overclock Arm` arrives (the arc's
only 2× source; its armor counterweight is just a footprint for now). The player orders one short rail chain
or `Booster Coil` around it; the wrong order misses a barrier threshold by a visible margin. *Double-Down* runs
`enemy_overclock_arm` in the wrong order on one lane and the right order on another. *Watchouts:* source
`v ≥ 3` or pre-boosted where `2×` vs `+2` is compared; no spare elbows or `Combiner` (no loop yet).

**5 · Flywheel (Intro, S, 10–16t).** *Aha: "let it spin, then open the valve on the right tick."* One mega-orb
must pierce a barrier covering every beat. The 2×2 Overclock ring is buildable; the trap is the visible lap-1
feed clash (`Pulse` feed, §2.8). Provide a legal removable/rotatable feed link even under the locked-starter
convention. Winning = **two clutch edits**: cut the feed, then turn one ring elbow toward the cannon on a lap
that is big enough *and* on time. *The Spinner* performs the same valve on its own pre-seeded ring: the arc's
**first scripted rival shift**, previewed with travel lead time.
*Watchouts:* "spin forever" loses to the rival clock, "fire on lap 1" is too weak, no per-tick toggling; test
early feed-cuts (admitting a second train) and early loaded-elbow turns.

**6 · Feedback (Intro, S, 14–19t).** *Aha: "merge instead of clash, and the loop feeds and pays itself."* The
`Combiner` closes L5's ring with zero micro: locked **`Pulse Core`** + `Overclock Arm` + `Combiner` + `Splitter`
form the **Runaway Reactor** (2×3 bounding box including the Arm's spacer), paying `2,2,4,4,6,6,8,8…` (first `6`
hits at t15, first `8` at t19) and climbing through a barrier that no fixed machine of this Bin can beat.
*Confluence* merges two lanes with a real `enemy_combiner`, demonstrating the base rule next door.
*Watchouts:* locked Pulse only (no Heavy direct `6` bypass); omit loose elbows AND test live-rotating the rig's
own rotatable cells as a loaded-piece valve; barrier tuned so laps 1–2 (`2`s and `4`s) bounce and the first `6`s
(or `8`) pierce for the kill.

**7 · Pit Lane ★ (Mid-Arc, Open, M, 18–26t).** *Aha: "count or value: I choose my engine."* 2–3 grace ticks,
curated ~9-card Bin (≤3 Bends) mixing the arc kit with Arc 1 basics, plus weld **`Rail Spur`**. *The Pit Boss*
opens with many small hits **spread across beats** (rewards *frequent coverage*: skim-fed clamps, a reactor
splitting into a clamp), then **one clear shift** to a real `Capacitor` that banks and releases a big hit every
few ticks (rewards *one big timed shield* or a value spike). **Astra fix:** shields sum per tick, so the two
phases differ by **beats**, never by stacking shots on one tick. Both a static anticipating build and a 1–2 edit
re-tune must win. Skim beats Splitter here only on big payloads (§2.4).

**8 · Gear Ratio (Pre-Boss Intro, S/M, 14–20t).** *Aha: "a ring the core's beat doesn't divide fills up, and
fires every single tick."* Offer one active core choice (`Pulse` vs `Heavy` — constrained so both cannot simply
be deployed together) with `Combiner` + two `Momentum Bend`s + **`Splitter`**. A Pulse-fed 2×2 ring leaves empty
gap ticks (just a delayed straight line); a **Heavy-fed 4-ring saturates to four trains and fires uninterrupted
every single tick from t14**. **Astra fix:** gate the win on **consecutive ticks** (e.g., rival opens on
consecutive beats like t14–16 while shielded earlier, or threatens consecutive beats) so an open 2-Bend Pulse
route (which wins a raw-damage race before t18!) cannot bypass the ring. *Low Gear* runs the Pulse-fed ring on
its own board, the wrong gear in plain sight. *Watchouts:* lock/constrain endpoints against open 2-Bend bypasses;
6-rings are a trap for Heavy (`3 | 6`); ≤3 Bends.

**9 · The Governor ☠ (Boss, Open, L, 24–36t).** *Aha: "I read which lever this phase wants, and protect my
engine."* A flyball governor caps engine speed; this rival punishes whichever lever the player over-leans on.
2–3 grace ticks; full Arc 2 kit + **`Flywheel Base`** (one-placement Combiner+Splitter bar — pick your 2-tile
cap!). Make **which column Phase 3's piercing Cryo will target readable early** (distinct from L7's opening) so
players can architect around it before committing a reactor footprint.
**Phase 1, Swarm:** small hits across beats demanding cheap frequent coverage *now*. **Phase 2, Wall:** a heavy
barrier on a strict beat rewarding a matured reactor, a Clutch Valve dump, or off-beat timing. **Phase 3, Jam:**
a real rival **piercing** `Cryo Rail` fires down a forecast column front-to-back, freezing every occupied cell
until it hits Armor (`spacer`) — threatening missed transforms and clashes on unprotected rings/lanes while an
`Overclock Arm`'s spacer parked at the front shields its own multiplier, Combiner, and core behind it. Answers:
route around, time around, or **armor in**. Real damage pressure **continues** through Phase 3, **zero pity
removals**, every shift forecast on the Spine, simultaneous KO valid. *Watchouts:* write the boss test contract
around the exact shot tick, frozen cells, disrupted vs. protected replay; verify both an anticipatory static win
and a 1–2 edit adaptation; verify zero 1M pipe-decoy bypasses.

---

## 5. Rival schedule

| Level | Rival teaches by… | Scripted shift? | Rival-only spectacle |
|---:|---|:-:|---|
| 1 | Running a `Rail Spur` | — | — |
| 2 | A period-3 barrier rhythm vs. a slow winding route | — | — |
| 3 | Skimming into its own barrier | — | — |
| 4 | Two lanes: wrong vs. right order around `2×` | — | — |
| 5 | Performing the player's exact Clutch Valve | ✔ first | — |
| 6 | Merging two lanes with a `Combiner` | — | — |
| 7 | Swarm across beats → one shift to banked big hits | ✔ | `Capacitor` (Arc 3) |
| 8 | Running the *wrong* gear (Pulse-fed ring) | — | — |
| 9 | Swarm → Wall → Jam, 3 phases with clutch edits | ✔✔ | piercing `Cryo Rail` (Arc 4) |

**`rivalTwin` defs to add in `pieces.ts`:** `enemy_momentum_straight`, `enemy_momentum_elbow`, `enemy_skim_pipe`,
`enemy_combiner`, `enemy_capacitor` (a **true rotated twin** of `capacitor`; the hand-authored W/E
`enemy_accumulator` stays legacy), `enemy_flywheel_base`, and optional `enemy_rotary_core`. **Already available:**
`enemy_rail_spur`, `enemy_overclock_arm`, `enemy_splitter`, `enemy_cryo` (piercing semantics, §8), `enemy_adder`.
**Not used:** 1-tile `enemy_multiplier`, `enemy_core_doubler`, `enemy_boost_cryo` (no player twins = dishonest).
Combiner rival rings need **no** pre-seeding; only L5's valve ring uses `initialOrbs` + a scripted rotate.

---

## 6. Anti-micro & anti-cheese checklist

- **Bend count is the dial:** ≤3 `Momentum Bend` in every Intro Bin. Open levels may deliberately offer 4+
  (an emergent sealed ring is a reward, never required); the boss answers rings with Swarm and Cryo.
- **No free lunch from Pulse momentum rings:** never design a level whose answer is "Pulse into a **momentum**
  ring" (§2.5) — L6 deliberately uses Pulse in a **doubling** ring.
- **Runaway Reactor has no ceiling:** the rival clock caps it. Tune so it pays from ~lap 3; Swarm phases punish
  spin-up; piercing Cryo disrupts an unarmored ring. Overkill is fine.
- **Merge ≠ pierce:** never gate a barrier on "merge two lanes"; same-tick hits already pool (§2.3).
- **Shield pool by beats:** budget rival barriers against every reachable beat; differentiate defense needs by
  *when* hits land, not by stacking hits on one tick.
- **Clutch per payload, not per tick:** L5 takes exactly 2 edits per mega-orb; from L6 on, automation must beat
  micro. If toggling a ring tile every lap wins, tighten mana or the rhythm.
- **Visible failures only:** feed clashes (L5), seams (L1/L3) and wrong gears (L8) must flash on the player's
  board. Never a hidden clash as the sole failure mode.
- **Bins as scalpels:** no `Splitter` in L3, no loose elbows in L6, no `Combiner` before L6, no `Booster Coil`
  in L1, no standalone 2×, ever (only the Arm's awkward L).
- **Delayed-placement tricks:** verify per level (especially L1/L2 seam deadlines and L8 ring entry).

---

## 7. Polyomino welds (locked)

Base primitives are taught first (`Momentum Rail`, `Momentum Bend`, `Skim Pipe`, `Combiner`, and 2× via
`Overclock Arm`, whose awkward L + armor is the price of 2×). Welds are a design palette, not a sacred set.

| Weld | Status | Cells (existing `TileKind`s) | Role | Enters |
|---|---|---|---|---|
| `Overclock Arm` | exists | `multiplier` + `conduit` elbow + `spacer` | the only 2×; built-in Cryo armor | L4 (primitive) |
| `Rail Spur` | exists | 2 × `momentum` (straight bar) | instant `+1 +2` | L7 |
| **`Flywheel Base`** | **adopted** | `combiner` at `(0,0)` (`S&E→N`) + 180° `splitter` at `(1,0)` (`N→W&E`) | drop `Overclock Arm` or 2 `Momentum Bend`s straight on top = instant 2×2 reactor; feed at `(0,1)`, exit at `(2,0)` | L9 |

`Skim Rail` is **deferred** (loose `Skim Pipe` + `Momentum Rail` gives identical values/timing with more flexible
routing). `Forge Junction` (`combiner` + `adder`) stays in Arc 3. No new armored welds: Armor stays scarce until
Arc 4, so the Arm's spacer is the boss's clever answer.

---

## 8. Builder conventions & Phase 0 prerequisites

1. Arc 1 §6 conventions hold: honest `rivalTwin` hardware, live-edit canon (orbs kept on rotate/flip, dropped on
   move), no tick cap, primitive-first Intro Bins, warm-up convention, Vitest contract per level (including a
   **loop-math check** for every ring level and a **zero-loaded-removal check** for scripted bosses).
2. **Welds only in open levels** (L7, L9); rivals may preview earlier. Arc 1 pieces are fair game in any Bin.

**Phase 0 (engine/content/UI, before level builds):**
- [ ] **Symmetric Piercing `Cryo Rail`:** step 4c freezes **every occupied tile** from the target board's front
      edge back, stopping at the first `spacer` cell (which freezes and blocks the rest of the beam). Emits one
      `slow_hit` per frozen cell (`stoppedByArmor` / `piercedThrough` flags) or `slow_miss` if zero occupied cells.
      Applies identically to player and rival `Cryo Rail`. Update descriptions, `simulation.test.ts`, and legacy
      *The Crucible* tests.
- [ ] Add **`Flywheel Base`** (`flywheel_base`) + new `rivalTwin`s (§5) in `src/content/pieces.ts`.
- [ ] **UI:** whole-column piercing Cryo beam & forecast highlight stopping cleanly at Armor (`spacer`) with
      deflection spark; deduped column Cryo audio & TimeSpine badge; tooltip on `Overclock Arm`'s spacer
      ("Armor: blocks Cryo"); crisp momentum streak chip (`+N` next).
