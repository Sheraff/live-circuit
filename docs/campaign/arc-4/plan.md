# Arc 4 — "Interference": Progression & Concept Plan (rev. 3 — Arc 4 Overhaul)

> High-level only: no coordinates, HP/mana numbers, exact Parts Bins, starter layouts or tick scripts.
> Those belong to the Step 3 per-level builders. Piece names and ids match `src/content/pieces.ts` at commit
> `5c35a58`. Every rule and UI behaviour named here is **built** and covered by tests in `src/` today (Phase 0 is
> complete, §9). Small worked sums (`1, 3, 5, 7 → 1, 4, 6, 8`; `4 → 6 → 8`) illustrate a rule. They are not level tuning.

**Why rev. 3: the creator's playtest of the first Arc 4 build (L01–L08)**

The creator stopped before L09–L10: Arc 4 v1 felt like the weakest arc so far. Rev. 3 fixes every diagnosed flaw at
the design level:

| Diagnosis (v1) | Rev. 3 answer |
|---|---|
| Intros played like Arc 1 tutorials ("drop 1 Armor in the 1 obvious slot", "place 3 obvious pieces") after 30 cleared levels | **Veteran bar (§5.1, D17):** every level, intros included, is a real machine to engineer, with routing, timing and column decisions |
| L2 boiled down to a Turn-2 Cryo hot-swap | **Hot-swap-only intros are banned (§8, D18).** L2 becomes a permanent Cryo-integrated machine |
| L6 and L7: "just smack down every tile and win" | **Lean, curated Bins (§8, D18)** plus a mandatory **dump test**: placing every card plausibly must lose |
| L8 *Counterplay* was a list of answers, not a level | L8 becomes **Feedback Loop**, built around the creator's own discovery: the rival's board is half of your value loop (§6, D19) |
| L9 and L10 Bins were cluttered | Both keep their structure, with trimmed, deliberate Bins |
| Rev. 2 leaned on the Time Spine forecast sidebar | **The Spine is retired.** **Unlimited Turn Rewind** (`◀ Back` / `←`) plus in-board readability replaces it (§4.6) |
| `Hijack Cannon` was planned as a vertical, path-mutating weld | It ships as a **pure-primitive `2×1` horizontal bar** (§3.3). No Arc 4 weld mutates a path |

---

## 1. Arc identity

**Fantasy:** you've left the clockmaker's bench for the front line. In Arcs 1–3 two machines raced side by side and
traded blows through two abstract numbers, HP and Shield. In Arc 4 the rigs face each other across **no man's land**,
and every column is a live wire between them. The rivals are saboteurs, pickpockets and duelists, and the last one is
a mirror.

**Thesis: in Arc 4, *where* you build matters as much as *what* you build.** Column `x` on your board faces column
`x` on theirs, because both boards share `boardWidth`.

- **Beams** (`Cryo Rail`, `Siphon`) fire down a column into the opposing board, front edge first.
- **Plates** (`Armor Block`, `Reflector`) decide what happens when a beam reaches you.
- **Reactive cores** (`Retaliation Core`, `Overflow Core`) turn what the rival does *to* you into fuel.

### 1.1 The paradigm shift

| | Arcs 1–3 | Arc 4 |
|---|---|---|
| What crosses the divider | Numbers (damage, shield) | Numbers, **beams**, and **whole orbs** |
| Does column `x` matter? | Never | Always: danger lanes, safe lanes, armored lanes, mirrored lanes |
| Whose clock do you set? | Your own (Arc 3) | **Theirs**: a freeze makes their whole machine run late |
| A rival hit is… | Damage to block | Damage to block, **ammunition** (Retaliation) or a **beam to send home** (Reflector) |
| The rival's machine is… | Scenery | **Half of your value loop** (L8) |

### 1.2 Pillars

| Pillar | Piece | Verb | What it does across the divider | Price |
|---|---|---|---|---|
| **Freeze** | `Cryo Rail` | jam | Freezes every occupied rival tile in its column, front to back, until Armor | Spends a lane; Armor or a Reflector ends it |
| **Guard** | `Armor Block` | block | Stops any beam; protects everything behind it in its column | Only protects what sits *behind* it |
| **Steal** | `Siphon` | rob | Takes the first resting rival orb in its column **whole** and brings it home | One trigger orb per shot; Armor stops it; Capacitor storage is immune |
| **Return** | `Reflector` | bounce | Sends a Cryo or Siphon beam back up the sender's own column | Only pays when they fire down that column; one bounce only |
| **Counter** | `Retaliation Core` | react | Every HP you lose comes back as an orb | You have to *take* the hit |
| **Recycle** | `Overflow Core` | react | Shield you raised that remains after blocking comes back as an orb | Needs a seed; a frozen core skips its emission |

### 1.3 "What happens in column `x`": the arc's taxonomy table

| A beam meets… | `Cryo` beam | `Siphon` beam |
|---|---|---|
| an empty cell, or a tile with no orb on it | empty cells: passes · occupied tiles: freezes it and keeps going | passes |
| a tile with a resting orb (including one held in ice, or a core's fresh output) | freezes it and keeps going | **steals the orb whole** and stops |
| a `Capacitor` | freezes it (banked charge is safe) | ignores the banked charge; it can only steal the orb the Capacitor has released |
| `Armor Block` | freezes it and **stops** | **stops** |
| `Reflector` | **bounces** up the sender's column and freezes it from their front edge (the Reflector never freezes) | **bounces**: steals the first resting orb in the sender's column and delivers it to the Reflector |
| a second Reflector on the bounce | stops **at the plate** (tiles already crossed still freeze) | stops **at the plate**; nothing behind it is stolen |
| nothing at all | misses (`slow_miss`, `❄⊘` echo) | misses (`siphon_miss`, `⤒⊘` echo) |

### 1.4 Player kit

- **Arc 4 primitives (6):** `Armor Block`, `Cryo Rail`, `Siphon`, `Reflector`, `Retaliation Core`, `Overflow Core`.
- **Arc 4 welds (2, built):** `Hijack Cannon` (mid-arc ★) and `Lightning Rod` (boss ☠). Both are **pure-primitive
  welds** (§3.3–3.4).
- **Carried in:** Arc 4 Bins lean on **Arc 1 fundamentals plus Arc 4 hardware**. `Splitter`, `Booster Coil`,
  `Aegis Clamp` and `Rail Cannon` are what turn stolen or reactive orbs into machines. Arc 3 pieces return only where
  they serve a column puzzle: `Capacitor` (a Siphon-proof vault and a release timer), `Portal In/Out` (carry a lane past
  a danger column), `Sync Gate` and `Combiner` (volleys against Walls; merging two Reflectors' loot).
- **Out of Arc 4 player Bins:** `Shuttle 2×`, `Echo Frame`, Momentum, retired pieces, and the benched `Counter Arm`
  (`retaliation_elbow`) and `Aegis Converter` (`overflow_cannon`) (§3.6).
- **Roster:** `PLAYER_PIECES` holds **49** pieces today, both Arc 4 welds included. Arc 4 owns 6 primitives + 2 welds.

---

## 2. Why the arc needs this kit

1. **Orbs never changed hands** before Arc 4. → `Siphon`.
2. **Defence was binary.** Turning the rival's weapon back on them is the column version of Arc 1's live clutch flip.
   → `Reflector`.
3. **Disruption and reaction never met.** A piece that *reacts with a beam* welds the two halves together, the way
   `Tuning Fork` did in Arc 3. → `Lightning Rod`.
4. **Theft had no compact tempo package** for open levels. → `Hijack Cannon`.

**Emergent discoveries we celebrate (no extra hardware, no nerfs):**
- **Standing Wave:** an `Overflow Core` feeding its own `Aegis Clamp`. Seed it once, and the unused shield comes back
  as next tick's shield: a shield that *waits* for the hit.
- **`Overflow → Splitter → Clamp + Cannon`:** the Splitter rounds up (`⌈v/2⌉` each side), so even a `1` keeps both a
  shield and a shot alive.
- **`Overflow → Booster → Clamp`:** a standing shield that grows while nobody hits it.
- **Stacked reactive cores:** every core reads the same per-tick total and fires in full.
- **The cross-board feedback loop (new in rev. 3):** their `Retaliation Core` + `Booster` grows the orb you just hit
  them with, and your `Siphon` steals it back bigger, lap after lap. L8 is built around it.

---

## 3. Hardware

Every piece follows the Braun PCB grammar: one tile, one job, a short label, a single accent colour, and an honest
`rivalTwin`. **Weld rule (Arc 4): a weld is unchanged primitives welded together.** It behaves exactly like its parts
placed side by side and only saves a card and a cell of routing. No Arc 4 weld changes a path or a rule.

### 3.1 `Siphon` — `siphon` / `enemy_siphon`, label `SPH`, cost 3

- **Rule:** a sink with an input (`S`) and a side outlet (`E`); the piece rotates. The trigger orb is consumed in Step
  4e. In Step 6b the beam settles against **one shared snapshot of the board after Step 6**: it scans the opposing column
  from the front edge back and takes the **first resting orb, whole and uncapped**. The loot rests on the Siphon and
  leaves its side port next tick.
- **Can steal:** any resting orb: a conduit's orb, a core's output from this very tick, an orb held in ice in a frozen
  sink, a Capacitor's *released* blast. In a Crossover it checks lane A, then lane B.
- **Can't steal:** Capacitor storage (the vault rule), anything behind Armor, or loot another Siphon delivered on the
  same tick. Two deliveries onto one receiver clash.
- **Play:** a timing read (be there when their lane is loaded) inside a column read (be in the right column). Front
  orbs shield the ones behind, so **decoys** are part of the read.
- **Twin:** `enemy_siphon` (in `N`, out `W`). Readable threat: *"keep your big orbs out of that column."*

### 3.2 `Reflector` — `reflector` / `enemy_reflector`, label `RFL`, cost 3

- **Rule:** a passive plate with one rotatable side outlet (`E`). It **never freezes**.
  - **Cryo:** tiles in front of the Reflector freeze; the Reflector and everything behind it don't. The beam then fires
    back up the sender's column from their front edge until their Armor (which freezes and stops it).
  - **Siphon:** an orb resting in front of the Reflector is stolen first, as usual. Otherwise the beam bounces and steals
    the first resting orb in the **sender's** column. The loot lands on the Reflector in Step 6b and leaves its side
    port on the next **unfrozen** move.
  - **One bounce only:** a second Reflector on the return path stops the beam at the plate.
- **Why not just Armor:** Armor (cost 1) is the cheap, final block. The Reflector (cost 3) turns *reading which of their
  tiles sits in that column* into a counter-punch, and its side port is a **free feed** you must aim into your machine.
- **Audition lessons:** *Sleight of Hand* (mirror an "empty" column and their own Siphon robs their barrel for you) and
  *Hall of Mirrors* (*"a mirror bets on a column, not a beam"*) are hits. *The Missing Beat* (a cryptic Cryo-only
  re-phase stunt) flopped: Reflector levels stay **punchy and instantly readable**.

### 3.3 `Hijack Cannon` — `hijack_cannon` / `enemy_hijack_cannon`, label `H-SPH`, cost 4 *(mid-arc ★ reward)*

- **Shape:** a **`2×1` horizontal bar**: an unchanged `Siphon` (in `S`, out `E`) welded side by side to an unchanged
  `Rail Cannon` (in `W`). Its honest 180° twin `enemy_hijack_cannon` is also `2×1` horizontal: `Siphon` (in `N`, out
  `W`) + `Rail Cannon` (in `E`).
- **Behaviour:** *"Steal their orb, hit them with it next tick."* Exactly what a primitive Siphon whose side port faces a
  Cannon does: the loot settles in Step 6b, crosses into the cannon cell on the next tick's move and fires.
- **Column read:** the bar spans **two columns**, but only the **Siphon cell's column** beams. The cannon cell is just
  a cell in the neighbouring column, and it is exposed to that column's rival beams like any tile.
- **Why it earns a slot:** one card, no routing, for the theft-to-damage line L3–L5 prove out. The primitive `Siphon`
  stays strictly more flexible: it can route loot into a Clamp, Splitter, Booster or Capacitor, which the weld can't.
- **Tease and return:** a real `enemy_hijack_cannon` fires at the player in L4 (tease +2). The player earns it at L6 ★.
  It may return in later open levels (L8–L10).

### 3.4 `Lightning Rod` — `lightning_rod` / `enemy_lightning_rod`, label `L-ROD`, cost 4 *(boss ☠ reward)*

- **Shape:** a `1×2` vertical bar: an unchanged `Retaliation Core` (out `N`) welded straight under an unchanged
  `Cryo Rail` (in `S`).
- **Behaviour:** *"Every time they hurt you, their column freezes."* Total unblocked HP lost that tick becomes one
  trigger orb; on a continuing fight it fires Cryo on T+1 and the first frozen tick is T+2. HP loss `≥ 4` crosses Cryo's
  threshold for a 2-tick freeze.
- **Why it earns a slot:** react + disrupt in one card, as `Tuning Fork` was Arc 3 in one piece.
- **Tease and debut:** a rival runs `enemy_lightning_rod` at L9 (tease +1); the player gets it at L10 ☠.

### 3.5 Considered and cut

| Idea | Verdict |
|---|---|
| **Phase Jammer** (flip beam) | **Cut** |
| **Vertical / path-mutating Hijack Cannon** (rev. 2) | **Replaced** by the pure-primitive `2×1` bar |
| **Acid Melt** (orb-shrinking column ray) | Future-arc idea list |
| **Lance**, **Rift**, **Provoker** | On file (shield-model blur; Siphon covers orbs crossing; Cryo covers *when* rival strikes land) |

### 3.6 Keep, bench, or keep out of campaign levels

| Piece | Verdict | Why |
|---|---|---|
| `Armor Block`, `Cryo Rail` | **Keep** (L1, L2) | Core; L1 is the campaign's first Cryo encounter |
| `Siphon`, `Reflector` | **Keep** (L3, L4) | Built, playtested, liked |
| `Retaliation Core`, `Overflow Core` | **Keep** (L5, L7) | Pay off Arc 3 *Clocktower* and *Clockmaker* |
| `Counter Arm`, `Aegis Converter` | **Bench** for Arc 4 Bins | Momentum-dependent / hard-wires overflow and hides Standing Wave |
| `enemy_boost_cryo`, `enemy_core_doubler`, `enemy_slow_emitter` | **Out of campaign levels** | No honest player twin. Rivals build `Booster Coil` + `Cryo Rail` or `Heavy Core` + `Booster Coil` from primitives |

Every rival piece in Arc 4 is an honest twin listed in `PLAYER_TO_ENEMY_TWIN` (`src/engine/mirror.ts`), both welds
included. Armor's twin is `enemy_spacer`, `Booster Coil`'s is `enemy_adder`, `Rail Cannon`'s is `enemy_cannon`.

---

## 4. Engine & UI truths Arc 4 stands on (all built at `5c35a58`)

**Tick order** (`stepTick`): **1** shield decay → **2** movement → **3** collisions (frozen tiles catch and hold) →
**4a** shields → **4b** damage (player first) → **4c** Cryo beams + reflections (freezes *queued*) → **4d** Dynamos →
**4e** Siphon triggers consumed and queued → **5** conduits, transformers, Capacitors, portals → **6** producers,
resonators, reactive cores → **6b** Siphons settle against one shared snapshot → **6c** queued freezes apply → **7**
timers, outcome, scripts, mirror sync.

### 4.1 Uniform end-of-tick Cryo

Every tile that started tick T unfrozen **finishes tick T normally**; the hit column then freezes for **exactly `d`
full ticks** from T+1. `d = 1`, or `d = 2` when the trigger orb is `≥ 4`. Shift math (a cadence-2 producer hit on tick
1): `1, 3, 5, 7 → 1, 4, 6, 8` (`+1`, parity flips); boosted `→ 1, 5, 7, 9` (`+2`, parity unchanged). **A bigger
freeze isn't always the better freeze**, and a Cryo lane that fires *repeatedly* re-phases the rival every time.

### 4.2 The freeze table

| Frozen tile | Effect | Arc 4 lesson |
|---|---|---|
| Producer | Countdown **pauses** for `d` ticks; its beat shifts later by `d`, permanently | **Set their clock** (L2) |
| Sink (`Rail Cannon`, `Aegis Clamp`, `Cryo Rail`, `Dynamo`, `Siphon`) | An arriving orb is **held in ice** in plain view; a surviving held trigger fires **once on thaw**. A second arrival while occupied clashes both | Freezing their cannon **delays** a hit, never deletes it. "Freeze and frisk": rob the orb held in ice |
| Conduit, router, transformer | Catches and holds its orb; a second arrival clashes | Freeze-jams; a held orb is easy to steal |
| `Capacitor` | Keeps banking and never clashes; releases the full sum after thaw | Banked charge survives freezes and Siphons |
| `Sync Gate` | Won't release while a loaded sibling is frozen | A freeze delays a latched volley |
| Reactive core | Skips that tick's emission; the counter is **lost** (`❄⊘N` echo) | **Pre-freeze** the core one tick early; protect your own cores' columns |
| `Armor Block` | Freezes and stops the beam | — |
| `Reflector` | Never freezes; bounces | — |

### 4.3 Beams

Cryo resolves in 4c. Siphon triggers are consumed in 4e and settle in 6b, after producers and reactive cores, so a
Siphon can steal a counter-orb **the same tick it appears**. Both beams scan front to back, both stop at Armor, and a
Reflector bounces each once.

### 4.4 Reactive cores

Both read **global per-tick totals** (HP lost; `shieldGained − damageBlocked`). **Every** core of a kind emits the full
amount: no pool, no cap. A core needs its own cell clear to emit, and a frozen core skips its emission.

### 4.5 Live mirror (`src/engine/mirror.ts`)

- `mirrorPlayerLag: 1`: the rival becomes an exact reflection of your board (same `x`) built from honest twins,
  **one turn behind you**. Switching it on wipes the rival's own rig. Unchanged pieces keep runtime state; new or moved
  pieces start fresh.
- **Triggers:** turn-based (`mirrorPlayerFromTurn`) or **HP-based** (`mirrorPlayerBelowHp`, with an optional
  `mirrorAnnouncement`). The HP gate has **no artificial damage cap**: if the fight is still ongoing and rival HP is at or
  below the gate after a tick, Phase 2 activates once and stays on. A lethal burst from above the gate simply wins.

### 4.6 Readability: Rewind replaces forecasting

**The Time Spine sidebar is retired.** Players learn Arc 4 timings the way they'd debug a real machine: **run a few
ticks, watch, and rewind**. **Unlimited Turn Rewind** (`◀ Back` / `←`) pops back one turn at a time, as far as needed,
even from Victory or Defeat, and keeps the edits made on each turn.

Levels must therefore be **readable on the board itself**, with no forecast text (the beam sequences, threat tints,
and Engagement Bus column ruler below are active on the default **2D board** at `5c35a58`):
- **Beam VFX:** Cryo and Siphon beams cross the divider visibly. A reflected Siphon plays as a **3-step sequence**
  (beam down → bounce up their column → loot flies to the Reflector); a reflected Cryo as a **2-step sequence** (beam
  down → freeze sweeps up their column).
- **On-board echoes:** `❄⊘N` on a reactive core that lost an `N` counter to a freeze; `❄⊘` / `⤒⊘` on missed Cryo and
  Siphon shots; ice-held orbs stay visible in frozen sinks.
- **Column guides:** hovering or dragging over a column lights it on **both** boards; **threat tints** mark player
  columns that rival beams target. The Engagement Bus keeps its column ruler.
- **Boss HP-gate notch** on the rival HP bar marks where Phase 2 begins.

Design consequence: every timing a level asks for must be **discoverable within a few ticks of running the machine**
and verifiable with one or two rewinds. No lesson may depend on reading a forecast.

---

## 5. Progression ladder (10 levels)

Three movements, a mid-arc ★, a pre-boss showpiece, and a boss:
- **Beams & plates (L1–L4):** guard the column, set their clock through it, rob across it, send it home.
- **Reactions & synthesis (L5–L8):** pain is fuel, waste is fuel, and the rival's reactions can be *your* fuel.
- **Showpiece & boss (L9–L10):** the whole board becomes a column map, then the rival becomes you.

**Boards:** **S** = 4×4 · **S+** = 5×4 · **M** = 5×5 (the ceiling). No empty camera-framing rows, but always room to try
more than one idea.

| # | Title | Type | Size | Target | New thing in hand | Rival (honest twins) · tease |
|---:|---|---|:-:|:-:|---|---|
| 1 | **Cold Front** | Intro | S/S+ | 10–16t | `Armor Block`: scarce plates decide which lane survives | *Frostline*: `enemy_cryo` down one column + **`enemy_siphon`** down another · Cryo debut, Siphon tease +2 |
| 2 | **Cold Snap** | Intro | S/S+ | 12–18t | `Cryo Rail`: a Cryo lane wired permanently into your machine sets their rhythm | *The Drummer*: strikes off your beat, a second threat Cryo can't cover · familiar hardware |
| 3 | **Pickpocket** | Intro | S+ | 12–18t | `Siphon`: rob past the decoys, split the loot into offense *and* defense | *The Hauler*: Capacitor blast down a long lane behind decoys + Wall · Arc 3 recall, pays off L1 |
| 4 | **Looking Glass** | Intro | S+/M | 14–20t | `Reflector`: engineer a manifold that turns their beams into your feed | *The Sniper*: Cryo + Siphon turrets incl. `2×1` **`enemy_hijack_cannon`**, then a turret swap · weld tease +2 |
| 5 | **Return Fire** | Intro | S+ | 14–20t | `Retaliation Core`: a partial-shield + pain-bank contraption | *The Brawler*: side chip + a Hammer behind a Shutter, a beam on your bank column · `enemy_fuse_cannon` recall |
| 6 | **Crossfire ★** | **Mid-Arc Open** | M | 18–28t | Lean synthesis of L1–L5 + **`Hijack Cannon`** | *The Duelist*: sharp Wall + Strike + relocating Cryo · `enemy_overflow_core` tease +1 |
| 7 | **Standing Wave** | Intro | S+ | 14–20t | `Overflow Core`: design seed + loop + finisher | *Hailstorm*: multi-beat pressure + Wall + a beam that threatens the loop column · no spoiler |
| 8 | **Feedback Loop** | **Signature Synthesis** | S+/M | 20–30t | Cross-board escalation: their reaction feeds your theft | *Feedback*: exposed `enemy_retaliation_core → enemy_adder → enemy_cannon` + armored pressure |
| 9 | **No Man's Land** | **Pre-Boss Showpiece** | M | 22–34t | A five-column map: armor, reflect, rob or vacate | *Barrage*: staggered Cryo/Siphon + `enemy_reflector` trap + **`enemy_lightning_rod`** · weld tease +1 |
| 10 | **The Reflection ☠** | **Boss** | M | 30–45t | **`Lightning Rod`** + curated full kit | **2 phases:** Crossfire Rig → at ≤ 50% HP, a **1-turn-lag live mirror** |

### 5.1 The veteran bar (applies to every level, L1 included)

By Arc 4 the player has cleared 30 levels. An intro still *teaches* one new piece, fairly and readably, but it does so
inside a **real contraption**:
- **Two jobs at once.** The winning machine always does at least two things that compete for space or orbs (offense +
  defense, offense + denial, a loop + a finisher). One new piece in one obvious slot is never the whole answer.
- **A genuine column decision.** At least two plausible columns for the key piece, and the wrong one visibly loses.
- **A genuine routing decision.** Splitter / Booster / Clamp / Cannon / Capacitor choices change the outcome, not just
  the speed.
- **A timing read learnable by run-and-rewind** (§4.6): the player can watch it happen within a few ticks.
- **A tempting naive build that fails visibly**, so the lesson build wins *because of* the new rule.
- **More than one winning machine** when the level allows it; the hint ladder walks one of them.

**Curve:**
- **L1** plates before beams: you defend two kinds of beam with fewer plates than columns.
- **L2** is the thesis moment: Arc 3 taught "set your clock"; your machine now sets **theirs**, continuously.
- **L3** pays off L1's Siphon tease. **L4** lands the Reflector only after the player has been frozen (L1–L2) and has
  robbed (L3).
- **L5** flips defence: build to let the *right* hit through.
- **L6** breathes and builds, with a lean Bin and the column relocation.
- **L7** completes the reactive pair. **L8** is Arc 4's signature: the two boards form one loop.
- **L9** makes the board a five-column map. **L10** makes you fight your own shadow.

---

## 6. Level briefs

**1 · Cold Front (Intro, S/S+).** *Aha: "plates are scarce; I decide which lane deserves one."*
- **Rival *Frostline*:** `enemy_cryo` down one column and `enemy_siphon` down another, on readable beats, plus enough
  pressure that the player must both attack and defend. The Siphon is a **tease** (the player gets one at L3): watching
  their payload get pickpocketed is the hook.
- **The player:** builds a compact multi-piece rig from Arc 1 parts (offense + shielding or boosting) behind **fewer
  `Armor Block`s than threatened columns**.
- **The decisions:** what deserves the armored column (the producer the Cryo would stall, or the big payload the Siphon
  would rob); what can run in a safe column; how to keep valuable orbs out of the Siphon's column or behind a plate, or to
  leave only cheap decoys there.
- **Naive losses:** armor behind the producer (a plate only protects what's behind it); a fat payload left resting in
  the Siphon column; spreading thin and armoring nothing that matters.
- **Hint style:** *"Their Siphon only robs the first orb it finds in its column. What's in that column right now?"*

**2 · Cold Snap (Intro, S/S+).** *Aha: "a Cryo lane in my machine is a metronome I impose on them."*
- **No hot-swaps.** `Cryo Rail` is **wired into the player's contraption for the whole fight**, never swapped in or out
  on a scripted turn.
- **Rival *The Drummer*:** a strike producer whose natural beat misses the player's shield beat, plus a **second threat
  in another column** Cryo can't usefully cover, so "freeze everything" isn't a plan. Familiar Arc 1 hardware keeps the
  rival crisp; the lesson is the player's machine.
- **The machine:** a shared core split or alternated between a Cryo lane and the gun/shield lanes (`Splitter`,
  `Alternator Gate`), or a dedicated Cryo lane beside them. Every freeze pauses their producer again, so the machine keeps
  dragging their strikes onto the player's shield rhythm while the offense wins.
- **The decisions:** which rival tile to aim at (producer re-phases; a frozen cannon holds its shot and can clash with
  the next arrival); the trigger value (`d = 1` shifts rival shots onto shield beats; a boosted `d = 2` lock is a valid
  alternative only if spending that lane still leaves enough offense); the Cryo cadence relative to their cadence; what
  the rest of the core's output does.
- **Naive losses:** freezing their cannon (it fires on thaw); a boosted freeze that starves your offense or preserves
  the wrong parity; a Cryo-only build that never kills.
- **Creator check:** does continuous end-of-tick Cryo feel punchy?

**3 · Pickpocket (Intro, S+).** *Aha: "their big orb can become my big orb, and my shield too."*
- **Pays off L1's Siphon tease.**
- **Rival *The Hauler*:** banks a fat `enemy_capacitor` blast and walks it down a long lane, with **smaller decoy orbs
  nearer the divider** and a Wall that soaks the player's small shots.
- **The machine:** a Siphon fed by a trigger lane whose cadence catches the blast **after the decoys have cleared**,
  and loot routing that serves **both** offense and defense: `Splitter` (half to a Clamp against a distinct rival
  counter-swing, half to a Cannon), a `Booster` before the Cannon to pierce the Wall, or a Clamp timed against their
  counter-swing (since a stolen blast cannot also hit the player).
- **The vault rule on screen:** charge banked *inside* the Capacitor can't be touched; the released blast is stolen
  whole. Tapping on the wrong cadence visibly misses the valuable orb or takes a decoy (`⤒⊘`), readable in one run and
  one rewind.
- **Naive losses:** a mistimed Siphon feed that keeps stealing decoys or missing the blast; pure-offense loot that
  leaves the player open to the rival's distinct counter-swing; pure denial that never pierces the Wall.

**4 · Looking Glass (Intro, S+/M).** *Aha: "a Reflector is a free feed. Where I aim its side port is my machine."*
- **Rival *The Sniper*:** Cryo down one column and Siphon down another, one of them a real `2×1`
  **`enemy_hijack_cannon`** (tease +2 for L6). A loaded rival feeder or conduit sits up the Siphon column behind the
  consumed trigger on the tap beat, so a reflected Siphon supplies loot while a reflected Cryo supplies a freeze.
- **The machine:** a manifold. Reflector where a bounce pays (a reflected Siphon delivers their orb; a reflected Cryo
  freezes their column from the front back), cheap `Armor` where it doesn't. Aim each Reflector's rotatable side port
  into `Booster` / `Combiner` / `Clamp` / `Cannon`.
- **Second beat, turret swap:** mid-fight the turrets trade columns. A manifold whose Reflectors both feed one gun (a
  `Combiner`, or converging routes) keeps paying statically; an adaptive player moves one plate. *A mirror bets on a
  column, not a beam.*
- **Watchouts:** exactly as many Reflectors as the lesson needs; the one-bounce rule stays visible; no Cryo-only timing
  stunts (*Missing Beat*); honest twins only.

**5 · Return Fire (Intro, S+).** *Aha: "block the chip, take the Hammer, bank the pain, return it through the gap."*
- **Payoff:** Arc 3 *Clocktower*'s Retaliation Core, now in the player's hands.
- **Rival *The Brawler*:** steady side chip damage, a rare heavy Hammer tied with a Shutter gap to one recognizable
  rhythm, and a Cryo beam threatening the column where a careless player would place their `Retaliation Core` on the
  Hammer beat.
- **The machine:** a **partial shield** that eats the chip but deliberately lets the Hammer pierce; a `Retaliation
  Core` in a safe or armored column (a frozen core loses its counter, `❄⊘N`, whereas a frozen Capacitor keeps banking);
  a `Capacitor` (plus optional `Booster`) that banks and times the return into the Shutter's gap.
- **Naive losses:** full turtling stalls; no shield bleeds out; a raw return bounces off the closed Shutter; placing the
  Retaliation Core unarmored in the Cryo column suppresses its counter (`❄⊘N`).

**6 · Crossfire ★ (Mid-Arc Open, M).** *Aha: "I can fight their machine, not just their HP."*
- **Rival *The Duelist* (sharper than v1):** one clean Wall + Strike + Cryo machine with an `enemy_overflow_core` under
  the Wall (tease +1 for L7). Mid-fight its Cryo **relocates** (a scripted remove + place). The machine is legible in one
  run, and each of its parts is a target worth a plan.
- **Lean, intentional Bin (~8–9 cards, not 13):** L1–L5 primitives with roles, plus the **`Hijack Cannon`**. The budget
  fields one coherent strategy, not all of them.
- **Distinct strategies (each a verified win):**
  - **Hijack line:** the `2×1` bar with its Siphon cell on the strike column, its cannon cell placed out of the Cryo's
    reach (before *and* after the relocation).
  - **Primitive Siphon line:** "freeze and frisk" their cannon, routing the loot somewhere the weld can't (a Clamp, a
    Splitter, a Capacitor).
  - **Plate & Cryo line:** Armor/Reflector covers the Cryo columns while `Cryo Rail` + boosted `Rail Cannon` / primitive `Siphon` finish the Duelist.
- **Dump test:** placing every card fails. Extra tiles in Cryo columns get frozen out of time and stray routes clash or
  mistime against the Wall.
- **Win conditions:** a static build that plans ahead and an adaptive line of 1–2 edits both win.

**7 · Standing Wave (Intro, S+).** *Aha: "unused shield comes back. Loop it, and my shield waits for the hit."*
- **Payoff:** Arc 3 *Clockmaker*'s Overflow Core, now in the player's hands.
- **Rival *Hailstorm* (clean):** strikes on several beats (a clamp per beat is too expensive), a Wall that soaks weak
  finishers, and one Cryo beam aimed at the column where a careless loop would sit (**ice holds a staged orb**, whereas
  **freezing an empty Overflow Core on a tick when unused shield returns suppresses it with `❄⊘N` and breaks a
  single-seed wave until re-seeded**). Give the player a visible seed or a safe routing choice so the interaction reads
  clearly.
- **The machine the player designs:** a **seed** (something that raises shield *during* a tick: starting shield decays
  before Overflow reads it), the **loop**, and a **finisher** that clears the Wall. All celebrated variants are wins:
  pure `Overflow → Clamp`, `Overflow → Splitter → Clamp + Cannon`, `Overflow → Booster → Clamp` beside a gun.
- **Lean Bin:** every card is a seed, a loop part or a finisher. Sloppy dumps clash into the loop, put it in the beam
  column, or leave the finisher too weak for the Wall.
- **Naive losses:** a loop with no finisher stalls; a gun with no loop bleeds; an unseeded loop never starts.

**8 · Feedback Loop (Signature Arc 4 Synthesis, S+/M).** *Aha: "the rival's board is half of my value loop."*
- **Replaces v1's *Counterplay*.** Built directly around the creator's playtest discovery.
- **Rival *Feedback*:** an exposed **`enemy_retaliation_core → enemy_adder (+2) → enemy_cannon`** lane, plus armored
  pressure (an `enemy_spacer`-guarded `enemy_overflow_core` or a Cryo turret) so the player must also defend.
- **Higher HP on both sides** than a normal level, so the escalation has room to visibly climb.
- **The signature loop:** an explicit opening seed hits them → their Retaliation Core emits that damage → their Booster
  adds `+2` (exposed on the tap beat, with rival shield off the return-hit beat) → your `Siphon` steals the bigger orb
  → you fire it back → it comes back `+2` again → `4 → 6 → 8 → 10 → 12…`. The player engineers the lap: **where** in
  their lane to rob (an early tap steals the raw counter; after the Booster steals the grown orb, and the front-to-back
  scan decides what's first), a Siphon trigger cadence that matches the lap, and a return path (`Hijack Cannon` for the
  compact loop; a primitive Siphon with their own `Booster` grows it faster).
- **Staying alive:** every unstolen lap hits *you*. `Armor` protects your rig from rival **beams**, an `Aegis Clamp` or
  Standing Wave absorbs missed-lap cannon damage, and your own `Retaliation Core` converts HP loss into counter
  ammunition while the loop climbs.
- **Sibling wins (welcome, not the star):** pre-freeze their Retaliation Core one tick early (`❄⊘N`); reflect their
  beam into their reactive column; out-trade with your own reactive cores.
- **Naive loss:** racing them raw. Every hit comes back bigger, aimed at you.

**9 · No Man's Land (Pre-Boss Showpiece, M).** *Aha: "my board is a map: safe, armored, mirrored and robbed columns."*
- **Rival *Barrage*:** each of the five columns has an identity: staggered Cryo and Siphon lanes, an `enemy_reflector`
  trap that punishes blind beam spam, and a real `enemy_lightning_rod` that freezes the player's column across from it
  whenever the player lands a hit (tease +1).
- **Tight Bin:** the full Arc 4 kit, the earned `Hijack Cannon` and one or two proven Arc 3 cards (`Capacitor`,
  `Portal`), with pipe and card bloat trimmed. **No `Lightning Rod` yet.**
- **The lesson (mandatory):** every win *plans columns*. A strong build in the wrong columns loses, and so does a dump.
- **Wins:** several distinct verified lines (armor fortress, reflector counter-punch, theft economy, Retaliation bank).

**10 · The Reflection ☠ (2-Phase Boss, M).** *Aha: "I can read any machine, even my own one turn ago."*
- **Clean, curated Bin:** the Arc 4 kit, `Hijack Cannon`, the **`Lightning Rod`** debut and a few Arc 3 cards with proven
  roles. Zero bloat.
- **Phase 1, Crossfire Rig:** a crisp, one-run-readable Arc 4 machine (Cryo, Siphon, Armor, Reflector,
  `enemy_lightning_rod`). The player chews through the first half of the boss's HP with real board control.
- **Phase 2, The Reflection:** at ≤ 50% HP (`mirrorPlayerBelowHp`, telegraphed by the HP-gate notch and an
  announcement) the boss wipes its rig and becomes a **1-turn-lag live mirror** (`mirrorPlayerLag: 1`). **No artificial
  damage cap:** a lethal burst from above the gate wins cleanly.
- **Breaking the symmetry:** one-tile timing offsets (the playtest's `Heavy → Splitter → Cannon / Pipe → Clamp`
  counter); Cryo or Siphon one turn ahead of your shadow; `Lightning Rod`, which the shadow gets a turn late.
- **Wins:** a static build and an adaptive line of 1–2 edits both win. Player-first damage keeps a simultaneous KO a
  player win.

---

## 7. Rival schedule & tease ledger

Conventions: an intro rival never runs the current level's solution; teases are **staggered**; every rival piece is
honest-twin hardware.

| Level | Rival pattern | Shift? | Rival hardware note | Kind | Pays off |
|---:|---|:-:|---|---|---|
| 1 | Beam (Cryo) + Steal + Strike | — | `enemy_cryo`, **`enemy_siphon`** | Cryo debut · **Siphon tease +2** | L1 · **L3** |
| 2 | Strike off-beat + second threat | — | familiar Arc 1 hardware | none | — |
| 3 | Haul behind decoys + Wall | — | `enemy_capacitor` | recall (Arc 3) | pays off L1 |
| 4 | Beam + Steal | ✔ turret swap | `enemy_cryo`, `enemy_siphon`, **`enemy_hijack_cannon`** (`2×1`) | weld tease +2 | L6 |
| 5 | Chip + Hammer + Shutter + beam | — | `enemy_fuse_cannon` | recall (Arc 3) | — |
| 6 ★ | Wall + Strike + Beam | ✔ column relocation | `enemy_overflow_core` | recall Arc 3 L10, tease +1 | L7 |
| 7 | Hailstorm + Wall + beam | — | earlier hardware only | none (no spoiler) | — |
| 8 | Reactive amplifier lane + armored pressure | — | `enemy_retaliation_core`, `enemy_adder`, `enemy_cannon`, `enemy_spacer` (+ `enemy_overflow_core` or `enemy_cryo`) | concept | L8 itself |
| 9 | Barrage | — | **`enemy_lightning_rod`**, `enemy_siphon`, `enemy_cryo`, `enemy_reflector` | weld tease +1 | L10 |
| 10 ☠ | Crossfire Rig → Reflection | ✔ HP gate | full Arc 4 rig, then twins of the player's own board | boss | — |

**Earlier teases closed by Arc 4:** `Retaliation Core` (Arc 3 L6 ★ *Clocktower*) → L5, L8, L10 (`Lightning Rod`).
`Overflow Core` (Arc 3 L10 ☠ *Clockmaker*) → L6 recall, L7 hand-over, L8.

### 7.1 Rival pattern language (for builders)

| Pattern | Shape | What it rewards |
|---|---|---|
| **Beam** | Cryo or Siphon down a fixed column on a beat | Armor, a Reflector, or leaving the column |
| **Haul** | A big orb walking a long, stealable lane, often behind decoys | Siphon timing |
| **Turret swap** | Two beam turrets trade columns | Manifolds that pay whichever column fires |
| **Column relocation** | A beam is removed and placed in another column | Robust plating, or a 1-edit move |
| **Reactive amplifier** | A rival reactive core feeding a Booster toward its cannon | Robbing the grown orb (cross-board loop), pre-freezing, out-trading |
| **Barrage** | Several beam columns on staggered beats | Column planning |
| **Reflection** | The rival becomes your board, one turn late | Timing offsets and staying one turn ahead |

---

## 8. Builder conventions (fun first, veteran grade)

- **Prove the stated lesson.** The lesson build must beat the naive build *because of* the column or reaction rule it
  teaches.
- **Veteran bar (§5.1).** Every level, intros included, ships a real machine to engineer: two competing jobs, a real
  column decision, a real routing decision, and a timing read learnable by run-and-rewind.
- **Banned: hot-swap-only intros.** No level whose core solution is "place X, then swap it on turn N". Arc 4 is about
  building machines. Mid-fight adaptation (turret swap, relocation) is only ever a second beat that a well-engineered
  static machine can also absorb.
- **Banned: smack-down-all-tiles Bins.** Bins are **lean and curated**: every card has a role in at least one verified
  win or is a deliberate, visibly failing temptation. Budget and board space field one coherent strategy, not all of
  them. Trim pipe filler; routing pieces appear in the quantities the intended machines need, plus little slack.
- **No anti-fun policing.** Getting frozen or robbed already carries the tension. Emergent synergies (Standing Wave,
  the Overflow Splitter and Booster loops, stacked reactive cores, the cross-board feedback loop) are verified as *wins*.
  If one overshadows a lesson, tune the encounter's pressure, not the piece.
- **Rival freeze-locks:** the rival never perma-freezes the player's only viable column without an answer in the Bin. A
  player perma-freezing a rival column is fine; it costs them a lane.
- **Readability without forecasts (§4.6):** no level relies on the retired Time Spine. Every timing must show up on the
  board within a few ticks (beam VFX, ice-held orbs, `❄⊘N`, threat tints) and be checkable with a rewind.
- **Plain, landmark-based hints:** a three-step ladder (what to watch → the mechanism → the build), using landmarks
  (*"the column their Siphon fires down"*, *"side port toward your Cannon"*), never compass coordinates. Hints may say
  *"run it, watch, rewind"*.
- **Lean boards:** 4×4, 5×4 or 5×5.
- **Welds:** both are pure-primitive. `Hijack Cannon` is earned at L6 ★ and may return at L8–L10; remember its cannon
  cell occupies the neighbouring column. `Lightning Rod` debuts for the player at L10 ☠ after the L9 rival preview.
  Intros stay primitive-first.
- **Honest twins only:** no `enemy_boost_cryo`, `enemy_core_doubler` or `enemy_slow_emitter`.
- **Static vs. live:** from L6 on, a static build and an adaptive line of 1–2 edits both win.
- **Test contract:** the usual checks (legality, passive loss, naive and cheese losses, verified intended wins), **plus:**
  - **Veteran check:** every intro's intended win places a multi-piece machine and beats a "new piece in the obvious
    slot" build, which must lose.
  - **Dump test:** a "place every card plausibly" build loses (L6, L7, L9, L10 mandatory; recommended everywhere).
  - **Column swap:** for every placement lesson, moving the key piece one column over visibly fails.
  - **Hint ladder:** the final hint's landmark-described build wins.
  - **Twins:** every rival `defId` is an honest twin in `PLAYER_TO_ENEMY_TWIN`.
  - **L1:** the rival Siphon steals an exposed payload in the naive build.
  - **L2:** Cryo stays placed all fight (no scripted swap in the intended win); assert several rival shots still fire
    and land on shield beats.
  - **L3:** an early tap steals a decoy; the intended tap steals the released blast whole; banked charge is never stolen.
  - **L8:** the stolen orb's value strictly grows across at least three laps; racing raw loses.
  - **L10:** Phase 2 is reached by intended lines; a lethal overrun from above the gate wins in Phase 1; the shadow is
    beatable both statically and live.

---

## 9. Phase 0: complete (`5c35a58`)

**Every engine, piece and UI prerequisite for Arc 4 is built, tested and pushed. Zero engine work is pending before
Step 3.**

- [x] **`Siphon` / `enemy_siphon`**: uncapped whole-orb theft, 4e consume / 6b shared-snapshot settle, resting orbs only,
      Capacitor storage immune, Armor stops it, Crossover lane A then B, `siphon_tap` / `siphon_miss`.
- [x] **`Reflector` / `enemy_reflector`**: never freezes, one bounce for Cryo and Siphon, loot leaves the side port on
      the next unfrozen move, `beam_reflect`.
- [x] **Uniform end-of-tick Cryo** (Step 6c) with tested `+1` / `+2` shifts.
- [x] **Pause-on-thaw sinks**: frozen sinks hold in ice and fire once on thaw; a second arrival clashes.
- [x] **Pure-primitive welds**: `hijack_cannon` / `enemy_hijack_cannon` (`2×1` horizontal) and `lightning_rod` /
      `enemy_lightning_rod` (`1×2` vertical), with twin-map entries.
- [x] **1-turn-lag live mirror** plus the **HP-threshold trigger** (`mirrorPlayerBelowHp`, `mirrorAnnouncement`) with no
      damage cap.
- [x] **Unlimited Turn Rewind** (`◀ Back` / `←`), replacing the Time Spine sidebar.
- [x] **Readability**: sequential reflected-beam VFX, `❄⊘N` / `❄⊘` / `⤒⊘` echoes, column hover guides on both
      boards, threat tints, the Engagement Bus column ruler, the boss HP-gate notch.
- [x] **Lab prototypes and auditions** (Siphon Heist / Battery, Reflector Cryo / Heist, *Missing Beat*, *Sleight of
      Hand*, *House Money*, *Hall of Mirrors*, *Boss · Live Mirror*).

**Next (Step 3):** rebuild L01–L10 against rev. 3. The v1 level files in `src/content/campaign/arc4/` (uncommitted)
are rebuilt, not patched. **Playtest watch items (non-blocking):** continuous end-of-tick Cryo punch (L2), Standing Wave
seeding and drain (L7), feedback-loop climb rate versus HP (L8).

---

## 10. Locked decisions & future-arc notes

| # | Topic | Decision |
|---|---|---|
| D1 | Arc 4's place | **A regular arc, not the finale.** More arcs follow |
| D2 | `Siphon` | Uncapped whole-orb theft, resting orbs only, Capacitor storage immune, Armor stops it, a Reflector bounces it |
| D3 | `Reflector` | Cryo + Siphon, one bounce, never freezes. Debuts at L4, after Cryo and theft |
| D4 | Cryo timing | **Uniform end-of-tick**, exactly `d` ticks |
| D5 | Frozen sinks | **Hold in ice and fire once on thaw** |
| D6 | Reactive cores | **Every core fires in full.** No pool, no cap |
| D7 | Emergent synergies | **Celebrated:** Standing Wave, the Overflow Splitter/Booster loops, stacked cores, the cross-board feedback loop |
| D8 | `Phase Jammer` | **Cut** |
| D9 | Welds | **Pure-primitive only.** `Hijack Cannon` = `2×1` horizontal `Siphon` + `Rail Cannon` (★ L6, may return L8–L10); `Lightning Rod` = `Retaliation Core` under `Cryo Rail` (☠ L10, rival preview L9). No path-mutating welds |
| D10 | Roster hygiene | Bench `Counter Arm` and `Aegis Converter`; `enemy_boost_cryo`, `enemy_core_doubler`, `enemy_slow_emitter` stay out of campaign levels |
| D11 | Governor tease | **Dropped.** L1 is simply the first Cryo + Armor encounter |
| D12 | Boss | **2 phases:** Crossfire Rig → at ≤ 50% HP, a **1-turn-lag live mirror** |
| D13 | Arc 2 engines | Out of Arc 4 player Bins; no reactor-loot phase |
| D14 | Boards, hints & readability | Lean 4×4 / 5×4 / 5×5 boards; landmark hints; **Time Spine retired**, Unlimited Turn Rewind + in-board VFX carry all timing reads |
| D15 | Level order | Armor before Cryo (L1 defence-first); L1 also teases `enemy_siphon` for L3 |
| D16 | Boss 50% HP gate | **No damage cap (skip allowed):** `mirrorPlayerBelowHp` activates Phase 2 while the boss is alive; a lethal burst wins cleanly |
| D17 | Difficulty | **Veteran bar:** every level, intros included, is a real multi-piece machine puzzle with column, routing and timing decisions |
| D18 | Machines, not swaps or dumps | **Banned:** hot-swap-only intros and smack-down-all-tiles Bins. Bins are lean and curated (L6 ~8–9 cards); a dump test is part of the contract |
| D19 | L8 | **Feedback Loop** replaces *Counterplay*: higher HP both sides, rival Retaliation → Adder → Cannon, the cross-board Siphon escalation loop is the star |

**Future-arc notes (not Arc 4):** `Acid Melt` (orb-shrinking column ray); an Arc 1–3 board-trim audit; `Lance`,
`Rift`, `Provoker` stay on file.
