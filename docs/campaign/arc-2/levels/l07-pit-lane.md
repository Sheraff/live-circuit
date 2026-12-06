# L07 — Pit Lane ★

> **Arc 2 · Level 07** · `Mid-Arc ★` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 20 vs. Rival 88 · **Rival:** *The Pit Boss*

![L07 Pit Lane](./l07-pit-lane.png)

## Concept Taught ("Aha!")
> *"Count or value — I design my own Arc 2 engine and adapt when the rival shifts from fast small hits to banked Capacitor slams!"*

Arc 2's **open mid-arc milestone**: an uncluttered 5×5 pit with two **unlocked starter seeds** — a primed **Pulse Core** `(1, 4)` and a **Heavy Core** `(3, 4)` — `4M`/turn, and a curated **9-card Arc 2 v2 Bin** debuting the player **Rail Spur** (`2M`, two welded Momentum Rails). With only one **Rail Cannon** and one **Aegis Clamp**, scarce momentum (`Rail Spur`, `Momentum Rail`, `Momentum Bend` ×2) must be split between sword and beat-aligned shield — unless you stretch your Bin with **`Shuttle 2×`**, **`Echo Frame`**, or **`Skim Pipe`**.

## Rival Machine & Teaser
- **The Pit Boss** (100% `rivalTwin` hardware, 1 permanent scripted shift, zero loaded removals, teasing Arc 3's **Capacitor**):
  - **Phase 1 — The Swarm (ticks 3–6):** Two Pulse lanes (`x=1` odd ticks, `x=2→3` even ticks), each through one momentum tile, ping **3 dmg on every tick** after 2 grace ticks.
  - **Turn-6 Shift (on Time Spine `+3` from Turn 3):** Removes its empty West `Momentum Rail`, bolts a real **Capacitor** into `(1, 1)`, and swings its East switch West into the Capacitor's East input. Both lanes now bank their raw `2`-orbs (`2 + 2 + 2`) into one **6-slam every 3 ticks** (`9, 12, 15, 18, 21…`, `≡ 0 mod 3` — **the beat**). The Capacitor stays permanently.
- **Why the beat matters:** Your Heavy Core fires on `3, 6, 9…`, so any 2-tile lane in front of it lands in the third tile on ticks `6, 9, 12…` (**the beat**). Two momentum steps (`Rail Spur`, or `Rail + Bend`) raise **`⛨ 6`** to erase every slam; budget beat shields via **`Echo Frame[Momentum Rail]`** (`⛨ 5` from tick 9) or **`Skim Pipe + Shuttle 2×`** (`⛨ 4` from tick 6) hold the line while freeing extra momentum for `12`-dmg Pulse cannons! (A bare `Heavy → Aegis Clamp` fires `⛨ 3` off-beat on `4, 7, 10…`.)

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (9 cards, `4M`/turn):** `Rail Spur`, `Momentum Rail`, `Momentum Bend` ×2, `Skim Pipe`, `Shuttle 2×`, `Echo Frame`, `Rail Cannon`, `Aegis Clamp`. Zero `Overclock Arm`, zero `Combiner`, zero `Cryo`; `Splitter` and `Alternator Gate` are trimmed as unused here (returning in L09/L10).
- **Line A — Count Engine + Rail Spur Beat Shield (static / Hint 3):** `Pulse → Rail → Bend → Bend → Rail Cannon` (`2 → 3 → 5 → 8` from tick 4) + `Heavy → Rail Spur → Aegis Clamp` (`⛨ 6` on the beat from tick 6) → **Victory on tick 24 with 11/20 HP** (tolerates every natural build order started on Turn 1 in `18–26` ticks).
- **Line B — Shared `Shuttle 2×` (static):** `Pulse → Bend → Bend → Shuttle 2× (left track) → Rail Cannon` + `Heavy → Rail → Shuttle 2× (right track) → Aegis Clamp` (`Pulse` swings the `2×` head back for every Heavy orb: `⛨ 4 → 8` on the beat, hits of `10 / 5`) → **Victory on tick 24 with 11/20 HP**.
- **Line D — `Echo Frame` ("Replay Shield, Stacked Sword", static):** `Pulse → Rail Spur → Bend → Bend → Rail Cannon` (`12`s from tick 5) + `Heavy → Echo Frame[Momentum Rail] → Aegis Clamp` (`⛨ 5` on every slam from tick 9, leaking `1`/slam) → **Victory on tick 19 with 4/20 HP** (ablation without `Echo Frame` dies on tick 12).
- **Line E — Spur Offense + Rail-Bend Shield (static):** `Pulse → Rail Spur → Bend → Rail Cannon` (`8` from tick 4) + `Heavy → Rail → Bend → Aegis Clamp` (`⛨ 6` on the beat) → **Victory on tick 24 with 11/20 HP**.
- **Line F — `Skim Pipe` Ping-Pong (static):** `Pulse → Rail Spur → Rail → Bend → Rail Cannon` (`12`s from tick 5) + `Heavy → Skim Pipe → Shuttle 2×` (with `Bend` swinging the skimmed `1` onto the right track) `→ Aegis Clamp` (`⛨ 4` on the beat from tick 6, leaking `2`/slam) → **Victory on tick 19 with 3/20 HP** (ablation swapping `Skim Pipe` for a plain pipe dies on tick 18).
- **Line C — Adaptive Re-Tune (`C` & `C2`):** Start with the Arc 1 reflex `Heavy → Aegis Clamp` (`⛨ 3` off-beat), then in ONE clutch turn (`3–7`) slide the clamp two tiles North and slot `Rail Spur` (`1 + 2M`) — or slot `Rail` on the Shuttle line (`C2`) → **Victory on tick 24–26 with 11/20 HP**.

## Playtest & Anti-Cheese Verification
- **Pure offense dies on tick 12:** The opening swarm costs `9–12 HP` and two unblocked `6`-slams deal `12 + 6 + 6 = 24 ≥ 20`. No clampless build deals `88` by tick 12 (all-momentum `17`s deal `68`, skimmed Shuttle `22`s deal `44`).
- **Off-beat reflex dies on tick 12:** Leaving `Heavy → Aegis Clamp` (`⛨ 3` on ticks `4, 7, 10`) without a clutch upgrade misses every slam (`9 + 6 + 6 = 21 ≥ 20`) and dies on tick 12.
- **Timing matters for budget shields:** Laying `Echo Frame` too late (Turn 5) misses the tick-9 slam and dies on tick 15.
