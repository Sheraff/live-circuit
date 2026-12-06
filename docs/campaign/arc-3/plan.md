# Arc 3 — "Clockwork": Progression & Concept Plan (rev. 3 — Signed off)

> High-level only: no coordinates, HP/mana numbers, exact Parts Bins, starter layouts or tick scripts.
> Those belong to the Step 3 per-level builders. Piece names match `src/content/pieces.ts`.
> Small worked sums (`2 + 2 → 4`) illustrate a mechanic. They are not level tuning. Anything marked **(verify)** is
> a geometric or engine prediction that Phase 0 must confirm with `stepTick` before a builder relies on it.

**What changed since rev. 1**
- **New L1–L5.** The arc now opens on `Capacitor` (*Slow Fuse*) instead of a "place one `Crossover`" level.
  `Crossover` is folded into **L5 *Switchboard***, where crossing lanes is the only way to keep a shield lane apart
  from the portal funnel. The freed slot becomes **L3 *Escapement***, a defensive-banking, off-beat level.
- **Teases are staggered.** They no longer march `N → N+1`. Some reach 2–3 levels ahead, one previews a weld, some
  recall pieces the player already owns, and some levels show no new hardware at all (§4).
- **Arc 2 engines are out by default.** `Combiner` returns from L8. `Shuttle 2×`, `Echo Frame` and Momentum stay out,
  L9 included.
- **Review fixes:** honest ring maths at L8; a mandatory pooled shield at L9; legible tempo and overflow trades at
  L10; exact Portal and Capacitor contracts; corrected L7 arithmetic; Retaliation wording at L6; anti-cheese rule
  rewritten as "prove the stated lesson"; §10 now records locked decisions.

---

## 1. Arc identity

**Fantasy:** you've left the dyno shop for the clockmaker's bench. Arc 1 made a current *do things*, and Arc 2 made it
*compound*. Arc 3 makes it **keep time**. Each rival is a horologist whose machine you can read like a watch face:
every gear is visible, and every beat is forecast on the Spine.

**Thesis: Arc 3 pieces decide *when* and *where* an orb arrives.**
In Arc 1, time was a side effect of the path: length = travel time, and detours add `+2`. In Arc 3, time is
something you **build**. You can hold an orb, latch two lanes together, warp across the board in zero travel, cross
lanes without clashing, and make lanes that arrive *together* create something new.

**The skill being trained:** reading the rival's beat on the Time Spine and making **all of your value land on the
right tick**, for attack *and* defence. Shields are a shared per-tick pool that lasts one tick (Arc 1), so *same
tick = one punch*: simultaneous hits share one shield, landing in a shield gap costs nothing, and a shield raised
on the wrong tick is wasted. Arc 3 turns that pooling rule, which has been in the game since Arc 1, into the core
of an arc.

### 1.1 Pillars

| Pillar | Piece | Verb | What it does to time/space | Price |
|---|---|---|---|---|
| **Hold** | `Capacitor` *(new fuse rule, §5)* | bank | First charge lights a fuse. The blast carries everything caught until it goes off | It's a delay. The blast's phase follows the stream |
| **Latch** | `Sync Gate` | sync | The early lane waits for the late one, then both fire together | A second orb into a waiting gate clashes |
| **Warp** | `Portal In` / `Portal Out` | warp | Zero travel at any distance. Can change parity. Many entrances can share one exit | Same-tick warps clash at the exit |
| **Cross** | `Crossover` | cross | Two lanes share one tile and never clash | Both lanes must run straight through it |
| **Induce** | `Resonator` | ring | Orbs passing its wings ring a fresh orb worth their sum. Lanes that arrive together ring one big orb | Needs coordinated lanes to be worth it |

### 1.2 "Lanes in time": the taxonomy the arc teaches

Arc 3 gives the player five ways to bring lanes together, each with its own timing contract. If the player comes
away remembering one table from Arc 3, it should be this one:

| Junction | Lanes must arrive… | Result | Arc |
|---|---|---|---|
| `Combiner` | on the **same tick** | one orb = sum, now | 2 |
| `Capacitor` | **any time inside the fuse** (lighting tick through release tick) | one orb = sum, **later** | 3 |
| `Sync Gate` | **any time** (one each) | two orbs, **together** | 3 |
| `Portal` funnel (many In → one Out) | on **different ticks** | orbs stay **separate** and share one exit, from anywhere on the board | 3 |
| `Resonator` wings | ideally **together** | originals pass, **plus** a new orb = sum | 3 |

`Crossover` is the odd one out on purpose: it's the junction where lanes *don't* meet.

### 1.3 Player kit

**Arc 3 debuts (6 primitives):** `Capacitor` (re-debuts under the fuse rule), `Sync Gate`, `Portal In`, `Portal Out`,
`Crossover`, `Resonator`.
**Purpose-built Arc 3 welds (2, new):** `Fuse Cannon` (mid-arc ★ reward) and `Tuning Fork` (boss ☠ reward). See §6.

**Carried in:** the campaign is played in order (Arc 1 → 2 → 3 → 4), so the player owns everything earlier. Arc 3's
Bins still lean on **Arc 1 fundamentals and welds plus Arc 3 hardware**. `Combiner` returns from **L8**, where it
makes ring machines more fun. The heavy Arc 2 compounding engines (`Shuttle 2×`, `Echo Frame`, Momentum) are **out
by default** in every Arc 3 Bin, L9 and L10 included, so timing stays king. Any later exception needs its own
power check (§7).

**Explicitly not in Arc 3:**
- **Zero `Cryo Rail` and zero `Armor Block`**, on either board. Both debut together in Arc 4.
- **Workbench-only (benched):** `Rotary Core`, `Banked Elbow`, `Forge Junction`.
- **Still retired:** `Dynamo`, `Tap Dynamo`, `Harmonic Resonator`, `Overclock Arm`, `Doubler`, `Flywheel Base`.

**Roster update** (amends the Arc 2 plan §1). Arc 3 owns 6 primitives + 2 new welds = **8**.
Count: 14 Arc 1 + 8 Arc 2 + 8 Arc 3 + 6 Arc 4 + 6 retired + 3 benched = **45** (43 existing + 2 new welds) ✓.

---

## 2. Progression ladder (10 levels)

One new idea per level. The ladder runs in three movements:
- **Hold & latch (L1–L3):** bank, sync, then bank *defensively*. The arc opens on a real timing toy.
- **Warp & cross (L4–L5):** distance, parity, time-sharing, and crossing the lanes a funnel can't carry.
- **Induction (L7–L8):** ring, then self-running clocks.

The **mid-arc ★** at L6 synthesises the first two movements. The **pre-boss** at L9 turns synchronisation into
defence at scale, which L3 seeded. The **boss** at L10 inverts the arc's favourite trick.

Sizes follow Arc 1: **XS** ≈ 3×3–4×3 · **S** ≈ 4×4–5×4 · **M** ≈ 5×5–6×5 · **L** ≈ 6×6–7×6.

| # | Title | Type | Size | Target | New thing in hand | Rival (honest `rivalTwin`) · tease |
|---:|---|---|:-:|:-:|---|---|
| 1 | **Slow Fuse** | Intro | S | 8–14t | `Capacitor` (fuse rule): bank small orbs into one blast | *Bastion*: flat Wall · its clamp lane **warps** in from the back row (`enemy_portal_in/out`, pays off L4) |
| 2 | **Lockstep** | Intro | S | 10–16t | `Sync Gate`: land two unequal lanes in a one-tick gap | *The Shutter*: Shutter wall · familiar hardware only, no new tease |
| 3 | **Escapement** | Intro | S | 10–16t | Defensive banking: a `Capacitor` holds your shield and releases it on the strike beat | *The Hammer*: rare, heavy off-beat strike from a real **`enemy_fuse_cannon`** (weld tease, pays off L6) |
| 4 | **Wormhole** | Intro | S/M | 10–16t | `Portal In/Out`: zero travel at any distance; the right endpoints flip parity | *The Courier*: Shutter + strike · recalls the player's own `Sync Gate` (`enemy_sync_gate`) |
| 5 | **Switchboard** | Intro | M | 12–20t | Portal **funnel** + `Crossover`: many entrances share one exit; the shield lane crosses the trunk | *The Operator*: Wall + strike · `enemy_resonator` reminder (pays off L7, recalls Arc 1 L10) |
| 6 | **The Clocktower ★** | **Mid-Arc** | M | 18–28t | Open synthesis of L1–L5 + **`Fuse Cannon`** weld | *The Clocktower*: Shutter → scripted **`enemy_retaliation_core`** (Arc 4 tease) |
| 7 | **Sympathy** | Intro | S | 10–16t | `Resonator`: synchronised wings ring one big orb | *Bellringer*: flat Wall · callback hardware only (no spoiler) |
| 8 | **Mainspring** | Intro Open | M | 20–36t | Resonance ring: a self-running clock, tuned so its value lands on the right beat (+ `Combiner` returns) | *The Regulator*: runs an honest **untuned** ring (concept shown, tuning not) |
| 9 | **Synchromesh** | **Pre-Boss Showpiece** | M/L | 24–36t | Defensive sync at scale: enough pooled shield on the volley tick | *Synchromesh*: three-column volleys from a real **`enemy_tuning_fork`** |
| 10 | **The Clockmaker ☠** | **Boss** | L | 34–50t | Full synthesis + **`Tuning Fork`** weld | 3 phases: Tick → Tempo → Overflow (real **`enemy_overflow_core`**, Arc 4 tease) |

**Curve:**
- **L1** opens with a toy that changes how a lane *feels*: a fuse that eats small orbs and spits out one big one.
- **L2** adds the latch against a gap. **L3** points the hold at defence, because surviving the beat is half of
  timing. L3 is the seed of L6's counterpunch and L9's volleys.
- **L4–L5** give the Portal two levels because it does two distinct jobs: *re-phase* and *time-share*. L5 also
  hands over the `Crossover` at the one moment the player can't warp their way around a crossing.
- **L6** is the first "breathe and build" level.
- **L7–L8** move from *coordination* to *induction*: synchronised lanes create value, then sustain themselves.
- **L9** scales L3's defensive sync up to a three-column volley.
- **L10** asks for every skill at once, retunes itself mid-fight, then punishes the arc's own favourite habit
  (hitting between shields).

---

## 3. Level briefs

**1 · Slow Fuse (Intro, S).** *Aha: "the first orb lights the fuse, and the blast carries everything caught until it goes off."*
- **The hook:** against *Bastion*'s flat Wall, every raw small orb bounces, and the board has no boost route. A
  `Capacitor` banks those orbs, from one lane or from both inputs (`S` + `W`), into one blast that pierces. It's the
  arc's first "my lane now runs at a different *rate*" moment.
- **Second, quieter lesson:** the fuse is lit by the *charge*, not by empty-cell placement. For the same first
  accepted arrival, placing the Capacitor early or late doesn't change its beat; only the stream does. That makes the
  beat readable from the lanes alone and removes empty-countdown placement drift.
- **Rival:** its clamp lane starts in the back row, vanishes into a real `enemy_portal_in`, and reappears at the
  front through an `enemy_portal_out`. It's a "what was that?" moment that pays off three levels later. The Wall
  itself is honest Arc 1 hardware.
- **Watchouts:** no `Booster Coil`, `Heavy Core` or boost welds in the Bin (those are the Arc 1 L7 answer). A
  never-lit Capacitor must read as inert, not as counting down (Phase 0 UI).

**2 · Lockstep (Intro, S).** *Aha: "the early lane waits for the late one."*
- **Setup:** *The Shutter* raises a shield on every tick except a one-tick gap each cycle. Two equal-cadence locked
  cores feed two cannons, but the board forces their lanes to unequal lengths (detours only add `+2`, so the
  difference can't be piped away).
- **The lesson:** separately, each lane spends half its life bouncing off the shutter. A `Sync Gate` releases both
  together into the gap.
- **Rival:** familiar Arc 1 hardware only. No new tease, so the Shutter's rhythm is the whole read.
- **Watchouts:** the cores must share a cadence, because mismatched cadences into a Sync Gate shed orbs (§10). The
  pooled-shield maths must make "one lane hits every gap" lose to "both lanes hit the same gap".

**3 · Escapement (Intro, S).** *Aha: "I can bank my shield on the off-beat and release it on the hit."*
- **Why it's here:** the player already owns the Capacitor. L3 flips it from offence to defence. That's a new idea,
  not a new piece, and it gives the early arc a level that is about *surviving* a beat.
- **Setup:** *The Hammer* strikes rarely but hard: one heavy hit every few ticks, out of step with the player's
  steady cadence. A plain clamp lane puts small shields on the wrong ticks, and each one decays unused. Even a lucky
  tick is too small to hold the hit. Builder note: the hammer must sit on a parity the player's lanes can reach,
  because the Capacitor's `+2` hold moves phase within a cycle, never parity (§5).
- **The lesson:** route the shield lanes into a `Capacitor` in front of the clamp. Time the *first* charge so the
  blast **reaches the clamp** on the strike tick (meaning the Capacitor releases one tick earlier, since a released orb
  rests in the Capacitor and steps into the clamp on the next tick). The blast becomes one big shield on the one tick
  that matters.
- **Rival:** the hammer is a real `enemy_fuse_cannon`. It visibly charges, then fires, and it shows the weld three
  levels before the player earns it. It also mirrors the player's own fix: two Capacitors facing each other.
- **Attack side:** kept simple, either a light rival shield or a single honest cannon lane, so that defence is the
  lesson.
- **Watchouts:** no `Sync Gate` shortcut to a big enough synced shield (or prove it loses). "Clamp every tick" must
  visibly lose. Also check skipped-first-arrival placement (placing the Capacitor after an early orb passes) so lane
  tuning — not waiting empty for a turn — earns the win. The Spine must make the strike tick and the clamp-arrival
  tick glanceable side by side.

**4 · Wormhole (Intro, S/M).** *Aha: "a warp costs no travel whether it crosses one cell or six, so I can fix timing that pipes can't."*
- **The callback:** Arc 1 taught that detours shift timing by exactly `+2`, so pipes never change parity.
- **Contract:** an orb arriving at `Portal In` lands at `Portal Out` on the **same simulation tick**. It leaves
  `Portal Out` on the next tick, as if In and Out were one cell. Whether the shortcut **changes parity** depends on
  where the endpoints sit: it does exactly when the pipe route it replaces had odd length (verify per board).
- **Setup:** a column of blocked pylons splits the board. The only pipe route around it lands on *The Courier*'s
  shielded beat, and every pipe variant keeps the same parity.
- **The lesson:** a `Portal In → Portal Out` hop with the right endpoints drops the hit into the gap. It also frees the
  back rows for a shield lane against the Courier's strike.
- **Rival:** strikes with a latched pair from a real `enemy_sync_gate`. This recalls L2 and has the player read their
  own piece in someone else's hands, with no new tease. The two-column strike is a gentle, one-clamp preview of
  pooled defence.
- **Watchouts:** exactly **one** `Portal Out` in the Bin. The "long way round" pipe route must exist and visibly fail
  by one tick. An endpoint pair that *doesn't* flip parity must be placeable and must visibly fail too, which teaches
  that endpoint placement matters.

**5 · Switchboard (Intro, M).** *Aha: "many lanes can share one exit as long as they take turns, and anything the funnel can't carry has to cross it."*
- **What's unique:** the funnel's job is **remote fan-in**, with no converging pipework, plus a **hard exit clash**.
  A `Combiner` fed on staggered ticks also lets lanes share an output, but its lanes must physically meet at one
  junction. A Portal funnel pulls lanes from anywhere on the board, and it punishes same-tick arrivals instead of
  summing them.
- **Setup:** a **constrained output lane** (for example the only open front column into the cannon). Several cores
  warp into it through multiple `Portal In`s and the board's one `Portal Out`.
- **The lesson (stagger):** same-tick warps clash at the exit, so the player staggers arrivals. This is the opposite
  of L2, and that contrast is the point: *sync when they must be one punch, stagger when they must share a lane*.
- **The lesson (cross):** the Operator's strike needs a shield lane, and its clamp sits on the far side of the funnel
  trunk. The tempting shortcut is to warp the shield orb too, but there's one exit and it feeds the cannon. A
  `Crossover` lets the shield lane pass straight through the trunk. Both lanes can occupy the tile on the same tick,
  so the crossing never constrains the stagger. Crossing earns its place here because it's the only answer.
- **Rival:** *The Operator* keeps a real `enemy_resonator` (the Foreman's piece from Arc 1 L10) on screen, two levels
  before the player gets one.
- **Watchouts:** a naive "everything on the same phase" funnel must visibly clash. No `Combiner` in the Bin (it would
  blur the "separate, not summed" distinction). No second `Portal Out`. Every shield route must need the crossing.

**6 · The Clocktower ★ (Mid-Arc, Open, M).** *Aha: "I can read the clock and set my own."*
- **Format:** first open level, 2–3 grace ticks, a curated Bin (~8–9 cards) of L1–L5 primitives plus the
  **`Fuse Cannon`** weld (a 2-input "volley sink"). No Arc 2 engines.
- **Rival pattern:** a Shutter with strikes.
- **The shift:** mid-fight, the Clocktower bolts on a real **`enemy_retaliation_core`** (Arc 4 tease). From then on,
  each tick it loses HP, it returns **one orb worth the total HP lost that tick** down its own visible lane.
  There's no per-hit surcharge. Splitting a volley into many small hits doesn't shrink the total return, and one big
  hit doesn't inflate it.
- **The clockwork twist:** the counter lands a fixed, readable number of ticks after the player's hit. *The player
  chooses which tick they hit, and so chooses which tick the counter lands.* The payoff is to time volleys so the
  return arrives on the player's own shield beat, ideally into a banked L3-style shield.
- **Why volley, honestly:** many small hits mean many small counters on many ticks, and each one needs its own shield.
  One volley means one counter on one known tick, which one banked shield can cover.
- **Win conditions:** both must win: a static build that anticipates the counter, and an adaptive line with 1–2
  re-phases (move a `Portal Out`, rotate an elbow, re-light a fuse).

**7 · Sympathy (Intro, S).** *Aha: "lanes that pass together ring a third orb into being."*
- **Payoff:** Arc 1's Foreman spectacle (teased again at L5) finally reaches the player's hands.
- **Setup:** two equal locked cores, one `Resonator`, and *Bellringer*'s flat Wall.
- **The lesson:** the wing orbs pass on untouched and the core rings a fresh orb worth the wings' sum, so every
  ringing tick lands wing(s) + core together against one pooled shield. Illustration against a Wall of `3`:
  - **Unsynchronised:** a `2`-orb on one wing plus its `2`-orb copy = `4`, dealing **1**. That happens on each of two
    ticks, so **2** in total.
  - **Synchronised** (equal paths, or the L2 `Sync Gate`): both wings plus their `4`-orb copy = `8` on one tick,
    dealing **5** together.
- **Rival:** uses only earlier Arc 3 hardware (sync, portal) and gives nothing away about the Resonator.
- **Watchouts:** the unsynced build must deal visibly less, not zero. That partial success is the feedback: the lesson
  is "together is better", not "together or nothing".

**8 · Mainspring (Intro Open, M).** *Aha: "a loop through a wing keeps the clock running by itself, and when its period matches the feed, all its value lands on one beat."*
- **The ring:** route the Resonator core's output back around into one of its own wings. Every lap, that wing passes
  the old orb on (to a sink) while the core rings a new one. It's a self-sustaining clock.
- **Honest maths:** with a loop period `P` and a core feeding the other wing, the core's output obeys
  `output[t] = output[t − P] + fresh[t]`. **A fed ring always grows.** Tuning decides *where the growth lands*:
  - **Tuned** (the ring period matches the feed's cadence): every fresh orb adds to the same beat, so one orb per lap
    climbs and lands on one predictable tick.
  - **Untuned** (for example an odd ring fed by a cadence-2 core): the fresh orbs land on different residues, so the
    same total growth is **spread across several beats** as medium orbs. Against a Wall or a Shutter gap, spread
    value bounces where concentrated value pierces.
  - The lesson is *concentration on the right beat*, not "constant vs. growing".
- **Not Arc 2's Flywheel:** the Flywheel grew one orb and dumped it once. The Mainspring never stores; it pays out
  every lap. The skill is **which beat** the payout lands on, not how long to let it grow.
- **Hidden geometry (verify):** a plain ring from the core's North port back to a wing's South port has an **odd**
  period. A `Heavy Core` (cadence 3) can tune natively. A `Pulse Core` (cadence 2) needs a **Portal** to break parity
  (a tight Portal ring may reach period 2). The Capacitor's hold keeps parity (§5), so it is not the fix here.
- **`Combiner` returns:** it gives the ring a second feed point, which makes multi-core rings and tidy builds
  possible.
- **Crossover payoff:** the ring's return path usually has to cross the wing's outgoing lane, and a `Crossover` is the
  clean way through.
- **Rival:** *The Regulator* shows the loop honestly, without the tuning aha. The recommended version is a **singly
  seeded, unfed ring**, which ticks forever at a constant value. A builder may instead use a fed ring whose growth is
  visibly spread across the wrong beats, but it must never be presented as "not growing".
- **Spike required:** this level needs a Phase 0 simulation spike. If clean rings don't fit on M, the fallback is a
  Crossover figure-8 clock (§10).

**9 · Synchromesh (Pre-Boss Showpiece, M/L).** *Aha: "my shields have to be a volley too."*
- **Rival:** *Synchromesh* fires **three-column volleys** from a real `enemy_tuning_fork`: its latched pair rings a big
  centre orb, and all three land on one tick. This previews the boss weld.
- **The lesson (mandatory):** one unbanked clamp can't hold a volley. Shields pool per tick and last one tick, so the
  player **must raise enough pooled shield on the volley tick**. Every intended win does this. The shield can come from:
  - synced clamps (a `Sync Gate` into two clamps);
  - a banked `Capacitor` dump into a clamp (L3's escapement, scaled up);
  - a Resonator ringing into clamps.
  Meanwhile, attack lanes hit between the rival's shields.
- **Funnel note:** a Portal funnel alone delivers its orbs on *separate* ticks, so it can't build a volley shield by
  itself. It needs a downstream bank or latch (a `Capacitor` or `Sync Gate`) to turn the staggered stream into one
  burst.
- **Format:** open M/L board. The full Arc 3 kit, `Fuse Cannon`, and `Combiner`. **No Arc 2 engines** (no
  `Shuttle 2×`, no figure-8 race), so defensive timing owns the spotlight.
- **Win conditions:** several distinct verified wins, **all** of which hold the volley: a synced-clamp wall, a
  banked-Capacitor shield, a funnel → bank shield, and a resonance shield. There is no "pure race" win: an
  out-racing build that ignores the volley must lose.

**10 · The Clockmaker ☠ (Boss, Open, L).** *Aha: "I can read any clock, retune mine live, and know when to stop dodging."*
- **Format:** long, three phases, 2–3 grace ticks, the full Arc 3 kit plus the **`Tuning Fork`** weld. Arc 2 engines
  stay out by default.
- **Phase 1, Tick:** a steady Strike beat plus a Shutter. The player answers with shields on the beat and volleys
  in the gaps.
- **Phase 2, Tempo:** the boss **visibly swaps its clock**, for example by replacing (or rerouting off-board) its
  cadence-2 strike feed and bolting a cadence-3 feed into the same lane. The beat cleanly moves from 2 to 3. It must
  never stack a 3-beat onto a continuing 2-beat, which would make a messy 6-tick composite that nobody can read.
  Every gap moves, and the Spine forecasts the new beat with lead time. The answer is a robust build or 1–2 live
  re-phases. Rotating a lit Capacitor keeps its charge; moving it resets the fuse (§5).
- **Phase 3, Overflow:** the boss bolts a real **`enemy_overflow_core`** under its wall (Arc 4 tease). Each tick, it
  returns an orb worth **the shield it raised minus the shield it used**. With a player attack `A` landing on a wall
  tick of `S`:
  - **Meet the wall:** `min(A, S)` of the attack is spent on the wall instead of on boss HP, and the return shrinks by
    exactly that much (`S − min(A, S)`). A `Tuning Fork` volley that fully uses the wall overflows nothing.
  - **Dodge (gap attack):** full damage to the boss, but the full `S` comes back, and the player must shield it on its
    forecast tick (a timed clamp, or an L3 / L9 bank).
  - **Why it's a real choice:** meeting the wall becomes right when the raw return would kill the player or
    overwhelm shields they've already committed elsewhere. Otherwise, gap attack plus a timed clamp stays viable.
    Both lines must be verified wins.
  - **On the Spine:** the overflow return is forecast with its value, and it visibly shrinks as the player's build
    lands more of its attack on the wall tick, so the trade is read, not guessed.
- **Forecasting:** every shift is forecast on the Spine with lead time that covers orb travel. A simultaneous KO
  (`0–0`) is a valid dramatic finish.

---

## 4. Rival schedule & tease ledger

Conventions carried from Arc 2: **an intro rival never runs the current level's solution**, and open levels may show
a concept but not its trick (L8's untuned ring). New in rev. 2: **teases are staggered, not a conveyor belt.** A
rival may preview hardware 2–3 levels ahead, preview a weld, preview Arc 4, recall something the player already
owns, or show nothing new at all.

| Level | Rival pattern | Scripted shift? | Rival hardware note (real `rivalTwin`) | Kind | Pays off |
|---:|---|:-:|---|---|---|
| 1 | Wall | — | `enemy_portal_in/out` *(new twins)* | tease +3 | L4 |
| 2 | Shutter | — | familiar Arc 1 hardware | none | — |
| 3 | Rare heavy Strike | — | `enemy_fuse_cannon` *(new weld twin)* | weld tease +3 | L6 |
| 4 | Shutter + Strike | — | `enemy_sync_gate` *(new twin)* | recall (L2) | — |
| 5 | Wall + Strike | — | `enemy_resonator` | tease +2, recalls Arc 1 L10 | L7 |
| 6 ★ | Shutter + Strike | ✔ | **`enemy_retaliation_core`** *(new twin)* | Arc 4 tease | **Arc 4** |
| 7 | Wall | — | earlier Arc 3 hardware only | none (no spoiler) | — |
| 8 | Strike + untuned ring | — | `enemy_resonator` ring (concept) | concept | L8 itself |
| 9 | Volley + Shutter | ✔ | `enemy_tuning_fork` *(new weld twin)* | weld tease +1 | L10 |
| 10 ☠ | Tick → Tempo → Overflow | ✔✔ | **`enemy_overflow_core`** *(new twin)* | Arc 4 tease | **Arc 4** |

**Arc-level payoffs:**

| Earlier tease | Where | Arc 3 payoff |
|---|---|---|
| `Resonator` | Arc 1 L10 (and Arc 3 L5) | L7 intro, then L8 rings |
| `Capacitor` | Arc 2 L7 | L1 with the fuse rule, L3 used defensively |
| `Crossover` figure-8 | Arc 2 L10 | L5 (crossing the funnel), L8 (ring escape) |

**Teases forward to Arc 4:** two reactive cores, never Cryo or Armor. They suit Arc 4 because both punish timing
choices the player has just learned to make.

### 4.1 Rival pattern language (for builders)

| Pattern | Shape | What it rewards |
|---|---|---|
| **Strike** | Hits on a fixed beat | A shield on the beat (Arc 1) |
| **Hammer** | Rare, heavy strike off the player's natural beat | A banked shield released on the beat (L3) |
| **Wall** | Flat shield every tick | Value per tick: bank, sync, ring |
| **Shutter** | Shield on every tick but a short gap per cycle | Landing everything in the gap |
| **Volley** | Several columns hit on the same tick | Enough pooled, *synchronised* shield on that tick |
| **Tempo shift** | A visible hardware swap that changes cadence | Robust builds or 1–2-edit retunes |
| **Counterpunch / Overflow** | Arc 4 reactive cores | Choosing when, and whether, to hit |

---

## 5. Capacitor rule change (locked by creator)

**New rule: the countdown runs only while the Capacitor holds charge.**
- An empty Capacitor is **inert**: no countdown, nothing shown.
- The first arrival into an empty Capacitor **lights the fuse** (countdown = `releaseEvery`).
- Further arrivals, from `S` or `W`, at any time, never clash. They add to the charge.
- When the fuse runs out, the whole charge leaves North as one orb. If the cell is still occupied, it waits.
- After a release the Capacitor is empty and inert again.

**Locked edge cases:**
- **(a) The lighting tick counts.** The tick of the first charge consumes one count. A 3-tick fuse therefore releases
  on the **3rd unfrozen tick, counting the charging tick as the 1st**. The blast sits in the cell on that tick and
  leaves North on the next.
- **(b) Arrivals on the release tick join the blast.** The engine already sums arrivals before its release check, so a
  same-tick arrival is banked into the departing charge rather than lighting the next fuse.
- **(c) Edits.** A committed `movePiece` clears the charge, any resting orb (and any echo tag), and resets `countdown`
  to `releaseEvery` so a moved Capacitor is cleanly inert until its next arrival. `rotatePiece` preserves charge and
  countdown; an exact move-and-return undo restores both.

**Consequences builders can rely on (verify the exact tables in Phase 0):**
1. **Phase follows the first accepted arrival, not empty-cell placement.** For the same first accepted arrival,
   placing the Capacitor early or late produces the exact same beat, with the blast releasing `releaseEvery − 1` ticks
   after first charge (and landing in an adjacent sink one tick later). Note: delaying placement past an earlier orb
   can still select a *later* arrival on a multi-beat cycle, so builders of cycle-timed levels (like L3) should test
   skipped-first-arrival builds too.
2. **A lone orb becomes a pure delay line.** With the standard 3-tick fuse it holds the orb **2 extra ticks**
   compared to a conduit. That's an even shift, so the Capacitor **does not change parity**: it moves *phase within a
   cycle* (which matters against period-3+ beats like L3's hammer), not parity. Portal is Arc 3's parity tool.
3. **A steady stream becomes a reduction gear.** A cadence-2 stream lights on one arrival and catches the next one
   exactly on the release tick (rule b), so it banks **two arrivals per blast**: half rate, double value. A cadence-3
   stream gets no gearing (one orb per blast, just delayed). A cadence-1 feed banks three.

---

## 6. Purpose-built Arc 3 welds

Both welds use only existing cell semantics. No new engine rules are needed, only piece definitions, art, audio
and twins.

**`Fuse Cannon` (`fuse_cannon`), mid-arc ★ reward (L6, previewed by L3's rival).**
- **Shape:** 2-tile bar. A `Capacitor` (`S` & `W` in) welded straight into a `Rail Cannon`, in the Boost Cannon
  family.
- **Why it earns a slot:** L1–L5 teach "make several lanes into one punch". The Fuse Cannon is that idea as a sink.
  Any two lanes go in, on any ticks, and one timed blast comes out. It makes L6's volley machines compact. As rival
  hardware (L3's hammer) it's a very readable spectacle: *it charges… it fires*.

**`Tuning Fork` (`tuning_fork`), boss ☠ reward (L10, previewed by L9's rival).**
- **Shape:** 5-cell **U**, which also gives it a literal tuning-fork silhouette.
  - Top row: a `Resonator` (core flanked by two wings).
  - Bottom row: two welded `Sync Gate` tines, one under each wing.
  - The cell under the core is open.
  ```
   W  C  W     wings S→N, core rings N
   G  ·  G     latched tines S→N (open notch under the core)
  ```
- **Behaviour (verify):** the tines latch until both are loaded. Both orbs then cross the wings on the same tick, and
  the core rings their sum. From a pair `(a, b)`, three orbs leave North together in three adjacent columns,
  `a | a+b | b`, worth `2(a + b)` on one tick.
- **Why it earns a slot:** it's Arc 3 in one piece (latch + induce). It's also exactly the tool the Phase 3 Overflow
  climax asks for: a guaranteed, on-beat volley big enough to *use up* a wall. And it's L9's threat handed to the
  player.
- **Engine check:** sync release already checks "all `sync_gate` cells of the piece". Resonator wings are indexed by
  `wingCellIndices`. Keep the core at cell index 0.

---

## 7. Anti-cheese & builder conventions

- **Bins as scalpels; primitive-first intros.** Welds (`Fuse Cannon`, `Tuning Fork`) only appear in open levels.
  Rivals may preview them earlier (L3, L9).
- **Warm-up convention:** same as Arcs 1–2. Intros lock producers, plus at most one endpoint or **constrained lane**
  (L5 constrains the output lane instead of locking an amplifier). Open levels get 2–3 grace ticks. Every level ships
  2–3 progressive hints.
- **Prove each level's stated lesson.** For each intro, prove that the build embodying the lesson beats the naive
  build *because of* the timing rule it teaches, and prove the naive build loses against **every** reachable beat.
  The lessons differ: L2 rewards syncing, L5 rewards staggering, L3 rewards *withholding*, L7 rewards syncing for
  partial-to-full credit. The proof must match the level, not a blanket "together beats apart".
- **Parity audit:** Portal is Arc 3's only parity breaker. The Capacitor holds for an even `+2` (§5). Check every
  level for an unintended re-phase through a portal endpoint on the other parity, or any odd-step source in the Arc 1
  kit (verify). Empty-countdown drift no longer re-phases a Capacitor (though skipped-first-arrival placement should
  still be checked where a multi-beat cycle makes later arrivals useful).
- **Sync Gate hygiene:** feed it equal cadences unless a level is *about* the mismatch. The forecast must warn about
  a double-load clash (Phase 0).
- **One `Portal Out` per board** in Arc 3.
- **Arc 2 out by default.** `Combiner` from L8 only. If a future tuning pass ever wants a `Shuttle 2×`, `Echo Frame` or
  Momentum card in an Arc 3 Bin, it must prove that an untimed mega-orb does *not* beat the intended timing play.
- **Static vs. live:** from L6 on, both a well-anticipating static build and a 1–2-edit live retune must win.
- **Test contract:** unchanged from Arc 1 §6.7: legality, passive loss, naive/cheese losses, and verified intended
  wins within the target lengths.

---

## 8. Phase 0 prerequisites (before any level build)

**Engine & data**
- [ ] **Capacitor fuse rule** (§5, including edge cases a–c) in `simulation.ts`, covering the `accumulator` kind. That
      affects `capacitor`, `cap_elbow`, `enemy_capacitor`, and legacy `enemy_accumulator`. Update the piece
      descriptions ("lights a fuse when charged…").
- [ ] **Edit contract tests:** a committed `movePiece` explicitly resets accumulator `countdown` to `releaseEvery`
      and clears charge, resting orb, and echo tag (test moving a nearly expired fuse, waiting empty, and charging
      again for a full fuse); `rotatePiece` preserves charge and countdown; move-and-return undo restores both.
- [ ] **Regression:** re-verify Arc 2 L07 *Pit Lane* (its `enemy_capacitor` slam beat), Arc 1 L08 Switchyard tests that
      touch the Capacitor, legacy encounters, and the `simulation.test.ts` accumulator cases under the new rule.
- [ ] **New rival twins:** `enemy_sync_gate`, `enemy_portal_in`, `enemy_portal_out`, `enemy_retaliation_core`,
      `enemy_overflow_core`, `enemy_fuse_cannon`, `enemy_tuning_fork`. Confirm that rival portal channels resolve
      per board (they should, since warps resolve per side).
- [ ] **New welds:** `fuse_cannon`, `tuning_fork`. Piece defs, SVG art, audio cues, unit tests.
- [ ] **Campaign manifest:** `arc3` index ("Clockwork"). Optionally add a `preboss` `levelKind` (Arc 2 L09 already
      notes the gap).

**Simulation spikes** (numbers that builders then rely on)
- [ ] **Capacitor:** release tables for `Pulse` and `Heavy` streams, a lone orb (confirm the `+2` delay), and
      two-input feeds.
- [ ] **Portal:** the same-tick landing / next-tick departure contract; which endpoint pairs flip parity; funnel clash
      behaviour; momentum decay through a warp (`coastOrb`).
- [ ] **Escapement (L3):** confirm a two-lane bank's **clamp arrival** (1 tick after Capacitor release) reaches the
      hammer's strike tick from the locked cores, and that no unbanked clamp layout or skipped-first-arrival shortcut
      survives.
- [ ] **Resonator ring (L8):** smallest clean ring periods on M boards. Confirm the odd-period claim, native `Heavy`
      tuning, the `Pulse` + Portal tuning, and how untuned growth spreads across beats. Check ring stability (no
      runaway clashes when untuned).
- [ ] **`Tuning Fork`:** output timing and the `2(a + b)` volley.
- [ ] **Reactive cores on the rival side:** counter delays and values for Retaliation (total HP lost per tick) and
      Overflow (raised − used, per tick).

**UI / readability**
- [ ] **Capacitor:** a lit-fuse visual that shows the countdown only while charged; an inert empty state.
- [ ] **Sync Gate:** a "waiting ⏳" state on a loaded tine, a partner highlight, and a forecast warning on a double-load
      clash.
- [ ] **Portal:** a faint In→Out link (and a funnel fan-in); exit-clash VFX.
- [ ] **Spine:** make *shield gaps* and *strike ticks* glanceable (the Shutter and the Hammer are the arc's main reads).
      Make sure Retaliation and Overflow counters forecast with their trigger and value, and that the Overflow
      forecast updates live as the player's attack meets the wall. Spine labels for both already exist.

---

## 9. Hand-off to Arc 4 (*Interference*)

Arc 3 stays strictly board-internal. It leaves the player fluent in *when* their value lands, on attack and defence,
and leaves two reactive cores on rival boards as a promise. **Arc 4** then gives the player `Retaliation Core` and
`Overflow Core`, and debuts `Cryo Rail` together with `Armor Block`. Arc 3's timing skills become the counterplay
there: freezing a column on the beat, and making sure no shield is ever wasted.

---

## 10. Locked decisions (creator, after rev. 1)

| # | Topic | Decision |
|---|---|---|
| Q1 | `Rotary Core` | **Benched** (Workbench-only). It's `Pulse Core` + `Alternator Gate` on one tile; the "Clock Hand" rethink is shelved. |
| Q2 | `Banked Elbow`, `Forge Junction` | **Benched** (Workbench-only). Arc 3's rewards are the purpose-built welds. |
| Q3 | Sync Gate with mismatched cadences | **Keep the clash.** Add a forecast warning; equal cadences everywhere except as a visible naive-fail. |
| Q4 | Portal channels | **One `Portal Out` per board** in Arc 3, plus a link visual. Multi-channel portals are a possible later feature. |
| Q5 | `Fuse Cannon` | **Kept** as the mid-arc ★ weld (L6), previewed by L3's rival. |
| Q6 | Arc 4 teases & boss inversion | **Both kept:** `Retaliation Core` at L6 ★ and `Overflow Core` at L10 ☠ Phase 3 ("meet the wall"). `Tuning Fork` kept as the boss weld. |
| Q7 | L8 ring | **Spike first.** The fallback is a Crossover figure-8 clock; a small Resonator rule tweak is considered only if the spike fails. |
| Q8 | Tempo primitive | **None added.** Pairings stay same-cadence; the L10 tempo shift is a visible hardware swap. No `Long Fuse` variant. |
| Q9 | Arc 2 in Arc 3 | Arcs are played **in order**. Arc 3 Bins use Arc 1 + Arc 3 hardware, plus `Combiner` from L8. `Shuttle 2×`, `Echo Frame` and Momentum are **out by default**, L9–L10 included. |
| — | Retired / excluded | `Dynamo`, `Tap Dynamo`, `Harmonic Resonator`, `Overclock Arm`, `Doubler`, `Flywheel Base` stay retired. **Zero `Cryo Rail` / `Armor Block`** in Arc 3. |

**New note (not blocking).** Under the locked fuse rule (§5a), a lone orb through a 3-tick Capacitor is delayed `+2`,
which is even. So, contrary to rev. 1, the Capacitor is **not** a parity re-phaser, and Portal is Arc 3's only one.
This plan already assumes that (L4's lesson, L8's tuning). If the creator ever *wants* the Capacitor to break parity,
the only knob is the fuse length, and that is a deliberate non-goal for Arc 3 (Q8).

**Post-build ledger note (Step 4, Step 7 & 2-Lane Polish adjustments).**
- **`Combiner` placement:** Removed from **L8** and **L10** Bins after Step 4 playtesting uncovered exponential `Resonator + Combiner` (`2X + 2`) doubling and `+6/lap` ring rushes that bypassed period tuning (L8) and Phase 3 Overflow (L10). `Combiner` now returns at **L9 (*Synchromesh*)** (and appears on L8's rival).
- **L3 (*Escapement*):** Tuned to **`8 vs 20 HP`** (canonical win on **tick 21** at `8/8 HP`). `8 HP` turns a single-core banked `⛨ 4` into an L01-style partial-credit stepping stone (`4/8 HP` after tick 7) with a verified Turn-8 recovery (`⛨ 6` on tick 11 → `2/8 HP`, then `⛨ 8` on ticks 15 & 19 to win on tick 21).
- **L5 (*Switchboard*):** Replaced pegboard caging with a clean **5-pylon V-chevron bulkhead** (`1` pylon per column, symmetric West/East stagger bays) and **`18 HP`** (`6/18 HP` win on tick 15).
- **L6 (*The Clocktower ★*):** Relaxed to **`10 vs 20 HP`** on a 100% open 5×5 yard (`6/10 HP` win on tick 23). Trimmed `sync_gate` (all three cores share cadence 2; it shines in L9/L10 instead) and tuned a crisp **14-card Bin** (`3 × Straight Pipe`, `2 × Elbow Pipe`, `Fuse Cannon`, `2 × Capacitor`, `Portal In/Out`, `Crossover`, `Pulse Core`, `Rail Cannon`, `Aegis Clamp`).
- **L7 (*Sympathy*):** Opened to **0 pylons** on 5×5 with **`2 × Heavy Core`** starters (`3`-orbs every 3 ticks) vs. *Bellringer*'s flat **`⛨ 5` Wall (`21 HP`)** — unsynced solo wings chip `1` (`3 + 3 = 6` vs `⛨ 5`), while a `+2` detour (East or West) rings `6` (`3 + 6 + 3 = 12` vs `⛨ 5 = 7` on ticks 9, 12, 15).
- **L8 (*Mainspring*):** Rival (*The Regulator*) upgraded to a fed period-3 `Heavy Core` ring (`+1.0/tick`) so mistuned period-3/4 player rings (`≤ +0.5/tick`) cannot stall forever via per-tick Clamp↔Cannon swapping. Player tuned to **`84 HP`** with a **13-card Bin** (`crossover_bridge` trimmed as structurally dead on the open 6×5 single-core board).
- **L9 (*Synchromesh ★*):** Tuned to **`4 HP`** (single 2-damage slip buffer while still killing persistent `⛨ 8` / `⛨ 10` shortfalls) and a trimmed **22-card Bin** (`crossover_bridge` ×2, `alternator_gate`, and 2nd `portal_in` removed).
- **L10 (*The Clockmaker ☠*):** Tuned to **`22 vs 136 HP`** with a **staggered east `Heavy Core` at `(5, 4)`** (1 row closer than `(3, 5)` so `Tuning Fork` and `Sync Gate` visibly hold every cycle) and a trimmed **24-card Bin** (`fuse_cannon`, `crossover_bridge` ×2, `alternator_gate`, `splitter_wedge`, 2nd `capacitor`, and 2nd `portal_in` removed; every non-pipe card earns its slot). Verified across **5 distinct winning archetypes**: `Tuning Fork` Wall-Breaker (tick 48), `Resonator` Mainspring Ring (tick 36), Live Re-Phase (tick 49), `Sync Gate` Fork-less Wall-Breaker (tick 34), and **`Capacitor` Overflow-Dodge** (tick 35).
