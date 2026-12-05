# L07 — Pit Lane ★

> **Arc 2 · Level 07** · `Mid-Arc ★` · **Board:** 5×5 (M) · **Mana:** 4 · **HP:** You 15 vs. Rival 140 · **Rival:** *The Pit Boss*

![L07 Pit Lane](./l07-pit-lane.png)

## Concept Taught ("Aha!")
> *"Count or value — I design my own Arc 2 engine and adapt when the rival shifts from fast small hits to banked Capacitor slams!"*

Arc 2's **open mid-arc milestone**: an uncluttered 5×5 pit with two **unlocked starter seeds** — a primed **Pulse Core** `(1, 4)` and a **Heavy Core** `(3, 4)` — `4M`/turn, and a 9-card Bin debuting the player **Rail Spur** (`2M`, two welded Momentum Rails). With only one **Rail Cannon** and one **Aegis Clamp**, every scarce amplifier (`Rail Spur`, `Momentum Rail`, `Momentum Bend` ×2, `Overclock Arm`) goes either into your offense or into your beat-aligned shield.

## Rival Machine & Teaser
- **The Pit Boss** (100% `rivalTwin` hardware, 1 permanent scripted shift, teasing Arc 3's **Capacitor**):
  - **Phase 1 — The Swarm (ticks 3–6):** Two Pulse lanes (`x=1` odd ticks, `x=2→3` even ticks), each through one momentum tile, ping **3 dmg on every tick** after 2 grace ticks.
  - **Turn-6 Shift (on Time Spine `+3` from Turn 3):** Removes its empty West `Momentum Rail`, bolts a real **Capacitor** into `(1, 1)`, and swings its East switch West into the Capacitor's East input. Both lanes now bank their raw `2`-orbs (`2 + 2 + 2`) into one **6-slam every 3 ticks** (`9, 12, 15, 18, 21…`, `≡ 0 mod 3` — **the beat**). The Capacitor stays permanently.
- **Why the beat matters:** Your Heavy Core fires on `3, 6, 9…`, so any 2-tile amplifier lane in front of it (`Overclock Arm`, `Rail Spur`, or `Rail + Bend`) lands a **`⛨ 6` shield on ticks `9, 12, 15…`**, erasing every single slam! (A bare `Heavy → Aegis Clamp` fires `⛨ 3` off-beat on `4, 7, 10…`.)

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (9 cards, `4M`/turn):** `Rail Spur`, `Momentum Rail`, `Momentum Bend` ×2, `Skim Pipe`, `Overclock Arm`, `Splitter`, `Rail Cannon`, `Aegis Clamp`.
- **Line A — Count Engine + Overclocked Shield (static):** All momentum on Pulse (`Spur → Rail → Bend → Bend`: `2 → 17` every 2 ticks from t6) + `Heavy → Overclock Arm → Aegis Clamp` (`⛨ 6` on the beat) → **Victory on tick 22 with 6/15 HP**.
- **Line B — Overclock Engine + Momentum Shield (static):** `Pulse → Spur → Bend → Overclock Arm` (`2 → 8 → 16`) + `Heavy → Rail → Bend → Aegis Clamp` (`⛨ 6` on the beat) — or `B′` with `Heavy → Rail Spur → Clamp` → **Victory on tick 22 with 6/15 HP**.
- **Line C — Adaptive Re-Tune:** Start with the Arc 1 reflex `Heavy → Aegis Clamp` (`⛨ 3` soaks a tick-4 swarm hit), then on Turns `3–7` (when the Spine reveals the Capacitor) slide the clamp forward and slot `Overclock Arm` in front (`1 + 3M`) → **Victory on tick 22 with 6/15 HP**.
- **Line D — Overclock Swap (adaptive):** Open with the greedy `34`-dmg Pulse + Overclock line, then on Turn `6–7` move `Overclock Arm` over to Heavy, slide the cannon up, and drop `Aegis Clamp` (`4M`) → **Victory on tick 22/24 with 3/15 HP**.

## Playtest & Anti-Cheese Verification
- **Pure offense dies on tick 9:** The opening swarm costs `9–12 HP`; every unshielded build (including the greedy `34`-dmg line) eats `12 + 6 = 18` on tick 9 far short of `140 HP`.
- **Unamplified 3-shield dies:** Even re-timed onto the beat, a bare `⛨ 3` leaks `3` per slam and dies by ticks `12–15`.
- **No Combiner shortcut:** Omitting `Combiner` from L07's Bin preserves the "offense vs. shield amplifier" split (it returns in L08 and L09).
