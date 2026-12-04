# L10 — The Foreman ☠

> **Arc 1 · Level 10** · `Boss ☠` · **Board:** 6×5 (L) · **Mana:** 4 · **HP:** You 44 vs. Rival 58 · **Rival:** *The Foreman*

![L10 The Foreman](./l10-the-foreman.png)

## Concept Taught ("Aha!")
> *"I can read a complex multi-phase rival contraption, build my own full Arc 1 engine, and outplay mid-fight reconfigurations live!"*

Arc 1's grand finale: an empty 6×5 yard split into West and East wings by two front-centre pylons `(2, 0)` & `(3, 0)`, `4M`/turn, and the complete 12-card Arc 1 toolkit — unlocking the final three welds (**Twin Bus**, **Boost Elbow**, **Split Guard**).

## Rival Machine & Teaser
- **The Foreman** (100% `rivalTwin` hardware, 3 grace ticks, 2 scripted reconfigurations, teasing Arc 2's **Resonator**):
  - **Phase 1 (ticks 1–6):** West `Shield Switch` (2 dmg ticks 4, 8, 12…; `⛨ 2` ticks 5, 9, 13…) + East `Heavy → Split Guard` (`⛨ 2` ticks 4, 7, 10…; 2 dmg ticks 5, 8, 11…).
  - **Phase 2 (Turn 7, telegraphed Turn 4):** Swaps its East pipe for a `Booster Coil` (`5 → 3 & 3`), upgrading East to **`⛨ 3` and 3 dmg**.
  - **Phase 3 (Turn 10, telegraphed Turn 7):** Bolts a real **Resonator** across both wings with a centre cannon — every wing orb echoes into an extra shot (`6` dmg on every `≡ 2 mod 3` beat, and `2 + 3 = 5` echoes when both wings ring together).

## Curated Bin & Verified Winning Line(s)
- **Curated Bin (12 cards):** `Heavy Core`, `Twin Bus`, `Booster Coil`, `Splitter`, `Split Guard`, `Boost Cannon`, `Boost Elbow`, `Shield Switch`, `Alternator Gate`, `Elbow Pipe`, `Rail Cannon`, `Aegis Clamp`.
- **Line 1 — Robust Static Split Guard:** `Heavy Core → Booster Coil → Split Guard (3/3) → Boost Cannon (5)` + `Twin Bus → Boost Elbow → Rail Cannon (4)`. Built by Turn 5, never touched → **Victory on tick 27 with 5/44 HP**.
- **Line 2 — Hammer + Clutch Flip:** `Heavy → Booster → Boost Cannon (7)` + `Twin Bus → Boost Elbow → Rail Cannon (4)` with an `Aegis Clamp` parked opposite the elbow; ONE live `F` (`1M`) on turns 4–8 (when Phase 3 enters the Spine) swings Twin Bus into a 4-shield on every 6-hit → **Victory on tick 30 with 6/44 HP** (flipping on turns 9–14 still wins cleanly at `2–4 HP`).
- **Line 3 — Splitter Burst + Bulwark:** `Heavy → Booster (5) → Splitter (3/3)` into synced `Rail + Boost Cannon` + static `Twin Bus → Boost Elbow → Aegis Clamp` → **Victory on tick 30 with 6/44 HP**.

## Playtest & Anti-Cheese Verification
- **Closed Twin Bus reseat spam:** `Twin Bus` enforces `initialCountdown = cadence = 3` (warms up like any core), so pulling and re-placing it every odd turn never fires a single orb.
- **Closed all zero-shield pure-offense races:** Tuning HP to 44 vs. 58 closes all 16 ways to allocate `Booster Coil`, `Boost Elbow`, and both cannons across `Heavy Core` & `Twin Bus` (every build order dies on tick 20 with The Foreman alive at `2+ HP`).
- **Clean rival shifts & no single-lane cheese:** Every removed enemy pipe is verified empty at swap time; passive play, 2-piece rushes, a 9-dmg boosted single lane, unflipped Hammer, and unshielded Splitter Burst all lose.
