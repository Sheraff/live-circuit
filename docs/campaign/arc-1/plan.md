# Arc 1 — "First Current": Progression & Concept Plan (rev. 3 — Final)

> High-level only: no coordinates, HP/mana numbers, exact Parts Bins, starter layouts or tick scripts.
> Those belong to the per-level builders. Piece names match `src/content/pieces.ts`.
> Rev. 3 folds in both Step 2 reviews (GPT-6.2 Astra & Neon) and locks all open conventions for builders.

---

## 1. Arc identity

**Fantasy:** you're an apprentice on a workbench, learning to make a current *do things*. Every rival is a
fellow tinkerer whose machine is fully visible and built from the same hardware as yours.

**Promise:** prove that *Live Circuit* is deep with **only the fundamentals**.

| Pillar | What the player owns by the boss |
|---|---|
| **Flow** | `output ▶ → input ∪` grammar, red leak caps (spills), path length = travel time |
| **Orientation** | Rotate (`click`/`R`/`Q`) and flip (`F`), all learned before any combat timing |
| **Timing** | Reading the Time Spine (`+1/+2/+3`, `Tab`), single-tick shields, 1-step phase alignment |
| **Defense** | `Aegis Clamp` placed so a shield lands on the impact tick; shields are a shared per-tick pool |
| **Switching** | One clutch live edit, then automating the split with `Alternator Gate` / `Shield Switch` |
| **Basic scaling** | `Booster Coil`, `Heavy Core`: orb *value* beats orb *count* once shields exist |
| **Splitting** | `Splitter` / `Split Guard`: one orb shields and hits on the same tick |

**Player kit (final):** `Pulse Core`, `Heavy Core`, `Straight Pipe`, `Elbow Pipe`, `Rail Cannon`, `Aegis Clamp`,
`Alternator Gate`, `Booster Coil`, `Splitter`, plus fundamentals-only welds as rewards/shortcuts: `Corner Core`,
`Shield Switch`, `Boost Cannon`, `Boost Elbow`, `Split Guard`.

**Deferred to Arc 2+** (none in the player's Bin in Arc 1): `Crossover`, `Capacitor`/`Banked Elbow`, `Combiner`,
`Sync Gate`, `Forge Junction`, `Cryo Rail`/`Armor Block`, `Momentum Rail`/`Momentum Bend`/`Rail Spur`,
`Overclock Arm`, `Resonator`, `Portal In`/`Portal Out`, `Skim Pipe`, `Dynamo`/`Tap Dynamo`,
`Retaliation Core`/`Counter Arm`, `Overflow Core`/`Aegis Converter`, `Rotary Core`.
Only two of these appear at all, as **rival-only** spectacle built from real `rivalTwin` hardware:
`Momentum Bend` (L8) and `Resonator` (L10).

---

## 2. Progression ladder (10 levels)

One new idea per level. **Intro** = XS/S board, short fight, 1–3 solutions, the new thing is mandatory.
**Open** = M/L board, longer fight, many valid machines.
Sizes: **XS** ≈ 3×3–4×3 · **S** ≈ 4×4 · **M** ≈ 5×5 · **L** ≈ 6×5–7×6.

| # | Title | Type | Size | Target Length | New thing in hand | Rival role |
|---:|---|---|:-:|:-:|---|---|
| 1 | **First Light** | Intro | XS | 4–8t | `▶→∪` grammar, `Straight Pipe`, red leak caps | *Test Rig 01* — slow target dummy |
| 2 | **Right Turn** | Intro | XS | 4–8t | `Elbow Pipe` + rotate (non-default turn!) | *Corner Bench* — mirrors an elbow in its lane |
| 3 | **Left Hand** | Intro | S | 4–8t | `F` flip (pylon blocks rotation detours) | *Mirror Rig* — static mirrored elbow (no shift) |
| 4 | **Brace** | Intro | S | 8–14t | `Aegis Clamp`, Time Spine/`Tab`, 1-step phase alignment | *The Pendulum* — heavy hits on a fixed beat |
| 5 | **Live Wire** | Intro | S | 8–14t | One clutch live flip (`1M`, Shape (a)) | *Quickdraw* — **First scripted shift**: the same clutch flip |
| 6 | **Tick-Tock** | Intro | S | 8–15t | `Alternator Gate` (automate L5) | *The Relay* — runs its own `Shield Switch` |
| 7 | **Overcharge** | Intro | S | 8–15t | `Booster Coil` (`+2`) | *Ironclad* — barrier covering every reachable attack beat |
| 8 | **The Switchyard ★** | **Mid-Arc** | M | 16–26t | Open synthesis + `Heavy Core`, `Corner Core`, `Shield Switch`, `Boost Cannon` | *The Switchyard* — Turn-5 `enemy_alternator` shift (`3` / `8` rhythm); chained `Momentum Bend`s |
| 9 | **Fork** | Pre-Boss Intro | S/M | 10–16t | `Splitter` (+ odd-value splits with `Heavy Core` / `Booster Coil`) | *Twin-Split* — runs its own `Split Guard` |
| 10 | **The Foreman ☠** | **Boss** | L | 25–33t | Synthesis on `2 × Heavy Core` seeds + `Boost Elbow`, `Split Guard` (8-card Bin) | *The Foreman* — 3 phases, twin rival Shield Switches; permanent `Resonator` |

**Curve:** 1→3 finish all orientation controls in snappy 30–60s puzzles before timing pressure exists. 4→7 add one combat idea each. 8 is the first "breathe and build" open level (curated to ~8–9 Bin cards). 9 is an S/M Pre-Boss Gauntlet pairing `Splitter` with higher-value payloads (symmetric round-up: `3 → 2/2`, `4 → 2/2`). 10 is long, open and multi-phase.

---

## 3. Level briefs

**1 · First Light (Intro, XS).** *Aha: "the arrow has to point into the cup."* The `Pulse Core` **and** the
`Rail Cannon` are both locked, two steps apart, with a single `Straight Pipe` in the Bin, so a loose cannon
can never be plugged straight onto the core. A wrong orientation shows red leak caps and visibly spills,
so the grammar teaches itself through failure. The rival is a slow dummy whose hits only matter if the
player idles. *Watchouts:* no way to bypass the pipe; the rival can't beat a correct machine.

**2 · Right Turn (Intro, XS, 4–8t).** *Aha: "pieces rotate, and rotation steers the flow."* Source and sink are
locked; the Bin holds exactly **one** `Elbow Pipe`, which rules out multi-elbow workarounds. **Rotation-forced rule:**
the required turn MUST be a **non-default** right-hand pose (`W → S`, `N → W`, or `E → N` — NOT default `rot 0` `S → E`),
so the player must rotate at least once and `F` is never needed. The rival (*Corner Bench*) mirrors an elbow in its own lane.

**3 · Left Hand (Intro, S, 4–8t).** *Aha: "some shapes need mirroring; rotation can't make them."* Repeat the
familiar source → elbow → sink silhouette from L2 with the **opposite handedness**, plus a structural blocked pylon
that visually differentiates the board from L2 and physically prevents any rotation-only detour. `F` is the only answer.
The rival (*Mirror Rig*) is a **static** mirrored build (no scripted shift; L5 keeps the "first rival shift" moment).
The Bin holds only the base `Elbow Pipe` (`Corner Core` first enters the player's Bin in L8). A subtle clickable/contextual
`F` cue appears here (see §7). *Watchouts:* no rotation-only route; flipping *everything* must not be rewarded.

**4 · Brace (Intro, S, 8–14t).** *Aha: "a shield only lasts one tick, so it has to arrive on time."* The rival
(*The Pendulum*) fires telegraphed heavy hits on a fixed beat entering the Time Spine's `+1/+2/+3` window on the
decision turn so players see `↓ N` flip to `↓ ⛨N` live while placing. **Parity fix:** an orthogonal detour between
fixed endpoints always adds `+2`; instead, lock the starter producers on the player board (closing delayed-placement
phase cheese!) and offer **two selectable `Aegis Clamp` placements one step apart** fed by compatible cadences, plus
an already-functioning player attack lane so surviving leads to winning. *Watchouts:* the correct phase must not be
the most obvious layout by accident; a pure cannon race must lose; HP allows 1–2 misaligned hits as learning room.

**5 · Live Wire (Intro, S, 8–14t).** *Aha: "I can change the machine while it runs, at exactly the right moment."*
Locked to **Shape (a)**: **flipping** a connected loaded upright elbow (`S→E ↔ S→W`, `1M`) at a single phase boundary
so its South feed stays connected AND the resting orb survives to block/hit next tick (which naturally anti-cheeses
`move`, since moving drops the orb!). **First scripted rival shift:** *Quickdraw* performs the *exact same* clutch
flip on its own board, previewed inside the Spine's `+1/+2/+3` window with enough lead time to cover orb travel.
*Watchouts:* zero repetitive toggling; one well-timed flip wins, a late or early flip visibly fails; mana can't fund
a parallel second lane that makes the edit unnecessary.

**6 · Tick-Tock (Intro, S, 8–15t).** *Aha: "automate the decision I just made by hand."* Right after Live Wire, the
same split decision recurs on a rhythm. The rival (*The Relay*) matches a **Pulse-fed alternator's real 4-tick
per-branch period** and runs its own `Shield Switch` (previewing the weld that joins the player's Bin in L8). The
player's Bin holds the base `Alternator Gate` (plus sinks/pipes, **omitting any loose elbow** that could act as a hand
switch). Note: `altIndex` always starts at `0` (local `N`, straight); flipping `S→N/E` to `S→N/W` still fires `N` first,
so wiring `N` vs `E`/`W` selects initial phase, while moving resets `altIndex` to `0` and drops any resting orb.

**7 · Overcharge (Intro, S, 8–15t).** *Aha: "shields absorb; bigger orbs punch through."* Shields are a **shared
per-tick pool**, so this intro uses **one locked player source** against *Ironclad*'s barrier covering **every tick
(both parities)** — or locked path length — so players cannot phase-dodge around the shield instead of boosting.
Accounting for the `+1` tile of travel `Booster Coil` adds, an unboosted `2` bounces off `2` shield while a boosted
`4` punches through for `2`. `Heavy Core` and boost welds stay out of the Bin (saved for L8/L10).

**8 · The Switchyard ★ (Mid-Arc, Open, M, 16–26t, 19 / 44 HP).** *Aha: "I can design my own machine."* First open level: bigger
board, 5 rival grace ticks for build-up, and a crisp curated 9-card Bin combining L1–L7 basics with **`Heavy Core`**,
**`Corner Core`**, **`Shield Switch`**, and **`Boost Cannon`** (holding `Boost Elbow` and `Split Guard` for
L10 so the dock doesn't overflow!). On Turn 5 (while its switch cell is empty), the rival bolts on a real `enemy_alternator`
routing every second heavy orb through two chained `Momentum Bend`s (`enemy_momentum_elbow`) and a `Booster Coil`,
alternating plain `3`-hits (`6, 12, 18, 24…`) with `8`-damage surges (`9, 15, 21, 27…`). That period-6 surge rhythm
makes **`Shield Switch`** (`LINE S` showcase: `Heavy Core → Booster Coil → Shield Switch → Rail Cannon`) sync natively
to clamp every `8`-hit while firing the in-between beats — alongside static twin-rail builds and 1–2 clutch re-tunes.

**9 · Fork (Pre-Boss Intro, S/M, 10–16t).** *Aha: "one orb can do two jobs on the same tick."* Upgraded to an S/M
board (`5×4` or `5×5`) pairing the base **`Splitter`** (`in S`, out **W** and **E**) with L8's higher-value kit
(`Heavy Core` / `Booster Coil`). Splitting is **symmetric round-up**: every orb sends `⌈v/2⌉` out **both** outputs
(`4 → 2/2`, `3 → 2/2`, `1 → 1/1`), so there is zero primary-output ambiguity (an upright `Splitter` is mirror-symmetric
under `F`) and odd-value `Heavy Core` / boosted splits are *rewarded* with a free extra point of total value. Tune
**equal travel times** to clamp and cannon, and include a beat where both halves matter so alternating full-strength
hits/shields loses over the fight. *Twin-Split* runs its own `Split Guard` (`in S`, `⌈v/2⌉` out **N** and **E** into the
welded clamp — still chiral thanks to that clamp, noting the T-shape vs L-branch contrast!).

**10 · The Foreman ☠ (Boss, Open, L, 25–33t, 24 / 70 HP).** *Aha: "I can read a machine, outbuild it, and outplay it live."*
A long, three-phase synthesis fight with 5 rival grace ticks, **`2 × Heavy Core`** unlocked starter seeds, and a curated
8-card Bin introducing the remaining Arc 1 welds (**`Boost Elbow`** and **`Split Guard`**; `t_regulator` and
`alternator_gate` are held out of the player Bin as strictly dominated against the every-beat storm, while The Foreman
still runs two rival `Shield Switch` wings). Every shift (Spin-Up Turn 2, Phase 2 Turn 5, permanent Phase 3 `Resonator`
storm Turn 10) is forecast on the Spine and answerable by either a robust adaptive machine or 1–2 clutch live rewires.
**Single spectacle:** a real rival `Resonator` (`enemy_resonator`) bridged across both wings whose extra shot reads
cleanly from ordinary damage forecasts. Simultaneous lethal KO (`0–0`) is a valid dramatic finish.

---

## 4. Rival schedule

| Level | Rival teaches by… | Scripted shift? | Rival-only spectacle |
|---:|---|:-:|---|
| 1 | Being a harmless, readable mirror of the grammar | — | — |
| 2 | Using an elbow in its own lane | — | — |
| 3 | Showing the mirrored elbow (static) | — | — |
| 4 | Hitting on a strict beat (Spine practice) | — | — |
| 5 | Performing the player's exact clutch edit | ✔ first | — |
| 6 | Running a `Shield Switch` | — | — |
| 7 | Holding a barrier over every attack beat | — | — |
| 8 | One clear beat shift mid-fight | ✔ | `Momentum Bend` |
| 9 | Running a `Split Guard` | — | — |
| 10 | All of the above, 3 phases with clutch edits | ✔✔ | `Resonator` |

**Rules for builders:** every rival piece is real `rivalTwin` hardware; no hand-authored stand-ins (no
1-tile Doubler, `Capacitor` or dormant `Cryo` teasers in Arc 1). Every shift is visible on the Spine **before**
it fires, with lead time covering orb travel. Spectacle is something you **read and survive**, never replicate.

---

## 5. Anti-micro & anti-cheese checklist

- **Clutch, not toggle:** L5 teaches a *single* timed edit. From L6 on, playtest that automation beats micro;
  if a level is won by toggling one piece every beat, tighten mana or the rhythm.
- **Orientation:** `F` is mandatory only in L3; it reappears naturally in L5 (flip edit) and L8 (`Boost Elbow`).
  Before L3, rotation-only routes must suffice and no 3-turn loop may fake a left turn.
- **Phase tuning:** pipe detours shift timing by `+2`; any 1-step alignment must come from placement choice
  (L4) or a deliberate +1 piece (L7's coil). Check delayed-placement phase tricks per level.
- **Shield pool:** shields sum per tick across all clamps. Budget rival barriers against *every* reachable beat.
- **Bins as scalpels:** omit any piece that substitutes for the lesson (extra elbows in L2, loose elbows in L6,
  `Corner Core` before discovery in L3, `Heavy Core`/boost welds in L7).
- **Static vs. live:** from L8 on, both a well-anticipating static build and a live re-tune must be viable.

---

## 6. Locked decisions & builder conventions

1. **10-level ladder** as in §2; `Crossover` and all other §1 deferrals move to Arc 2+.
2. **No stalemate / tick-cap rule.** Single-player PvE needs no artificial timer against indefinite shielding:
   a player who turtles forever simply doesn't progress and can hit **Restart Level**.
3. **Honest rival hardware.** Mirrored or teased rival pieces are always real `rivalTwin`s
   (`enemy_overclock_arm`, `enemy_split_guard`, `enemy_t_shield`, `enemy_resonator`, …).
4. **Live-edit semantics are canon:** orbs are preserved on rotate/flip and dropped on move; `Alternator Gate`
   state survives rotate/flip and resets on move.
5. **Primitive-first intro Bins:** Intro levels put ONLY the base primitive in the player's Bin (`Elbow Pipe` in L2/L3,
   `Alternator Gate` in L6, `Splitter` in L9); welded shortcuts (`Corner Core`, `Shield Switch`, `Boost Cannon` in L8;
   `Boost Elbow`, `Split Guard` in L10) appear in open levels while rivals may preview them earlier.
6. **Warm-up convention:** Intros (L1–L7, L9) place locked starter core(s) (and starter attack lane where appropriate)
   on the player board; Open levels (L8, L10) give 2–3 rival grace ticks for construction.
7. **Test contract per level:** Every level ships automated Vitest checks proving legality, passive loss, naive/cheese
   losses (including flip/micro checks), and verified intended winning line(s) within target turn budgets.

---

## 7. UI / data-model prerequisites (Phase 0 — before level builds)

- [ ] **Campaign manifest:** ordered `arc` + `levelIndex` (with `arcId`, `subtitle`, and legacy/sandbox separation),
      separate from the `difficulty` rating. *(Data model done: optional `arcId`, `levelIndex`, `levelKind`,
      `isLegacyTest` on `EncounterDefinition`; encounters/UI not yet wired.)*
- [ ] **Campaign / Level selector UI** with a clear, labeled **Restart Level** button and `localStorage` completion
      checkmarks (moving legacy test levels + Workbench to a quiet Sandbox/Lab drawer, with all levels accessible while iterating).
- [ ] **Rival flip animation (`PcbBoard.tsx`):** animate scripted rival flips (`fromFlipped !== toFlipped` even when
      `fromRotation === toRotation`, via smooth `scaleX` mirror animation) — currently snaps invisibly!
- [ ] **TimeSpine wording:** scripted shifts say `"flips"` vs. `"turns"` distinctly with a crisp `⇄` icon for flips.
- [ ] **Dedicated `locked` piece visual cue:** bolted-down corner rivets / lock hardware on `locked` pieces so players
      see why starter pieces can't move/rotate/flip.
- [ ] **Gate `· F flip` tooltip hint** behind `!isPoseEquivalent(...)` so symmetric pieces (`Straight Pipe`, `Pulse Core`,
      `Rail Cannon`) never advertise a no-op flip that triggers a rejection toast.
- [ ] **Contextual first-time orientation chips:** subtle `Click ↻ / R` cue on leaking elbow in L2 and clickable `F ⇄`
      cue on leaking elbow in L3 (dismissing cleanly once used), plus subtle `▶ Step` pulse in L1 once wired cleanly.
- [ ] **Loaded-piece edit clarity:** tooltip/hint explaining orbs preserved on rotate/flip, dropped on move, and
      Alternator survives rotate/flip, resets on move.
- [ ] **"Rival rewired!" highlight** on the rival board for scripted edits (L5 teaches through one).
- [x] **Verified:** `locked` pieces already refuse flips (`actions.ts:203` via `canOrientPiece`), with explicit unit test
      coverage (`actions.test.ts`: locked chiral piece refuses `flipPiece` without spending mana).
