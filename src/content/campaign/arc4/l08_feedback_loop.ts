import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 4 · LEVEL 9 — FEEDBACK LOOP (Signature Arc 4 Synthesis, M 5×5, target 20–30 ticks).
 *
 * Aha: "The rival's board is half of my value loop."
 *
 * Built around the cross-board Retaliation + Siphon escalation loop:
 *   An opening seed hits Feedback → `enemy_retaliation_core` emits that damage (Step 6) →
 *   next tick `enemy_adder` boosts it by `+2` (Step 5) → your `Siphon` (or `2×1` `Hijack Cannon`)
 *   steals the grown orb whole (Step 6b) before it reaches `enemy_cannon` → you fire it back
 *   (optionally through your own `Booster Coil` for `+4` per lap!) → Feedback's Retaliation Core
 *   emits the bigger hit → every stolen lap climbs cleanly!
 *
 * Player board (5×5, flows North, y=0 = front row facing Feedback):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3    .     .     .     .     .
 *   y=4    .    PLS    .    HVY    .      PLS = locked Pulse Core (2 every 2t: 2, 4, 6…)
 *                                         HVY = locked Heavy Core (3 every 3t: 3, 6, 9…)
 *
 * Parts Bin (12 cards: 10 non-pipe cards across 9 distinct defs + 2 `elbow_pipe`s; 4 mana/turn;
 * ZERO dead cards — every single non-pipe card passes strict single-card deletion):
 *   `Hijack Cannon` (4M), `Siphon` (3M), `Armor Block` (1M), `Reflector` (3M), `Cryo Rail` (2M),
 *   `Retaliation Core` (3M), `Aegis Clamp` (2M), `Rail Cannon` ×2 (2M each), `Booster Coil` (2M),
 *   `Elbow Pipe` ×2 (1M each).
 *
 * Rival — *Feedback* (5×5, flows South, y=4 = front row; 100% honest `rivalTwin` hardware ONLY,
 * zero clashes, zero spills):
 *
 *        x=0         x=1         x=2         x=3         x=4
 *   y=0   .          PLS          .           .          HVY
 *   y=1   .         PIPE          .          SLW ◀────── ALT
 *   y=2   .          DMG         RET         OVF          +2
 *   y=3   .           .           +2         DMG         PIPE
 *   y=4  HVY ▶─────▶ SLW         DMG         BLK         SHD
 *
 *   - Col 0–1 (Cryo Turret + Steady Strike):
 *       - `HVY (0,4) → SLW (1,4)` fires a 1-tick Cryo beam down Col 1 on ticks `2, 5, 8, 11…`
 *         (freezing your left starter Pulse Core unless blocked by `Armor Block` or bounced back
 *         up Col 1 by `Reflector`).
 *       - `PLS (1,0) → PIPE (1,1) → DMG (1,2)` deals 2 dmg on odd ticks `3, 5, 7, 9…`. Bouncing
 *         Col 1's Cryo with `Reflector` stalls BOTH the Cryo turret and this striker behind it.
 *   - Col 2 (Exposed Reactive Amplifier — the Star Column):
 *       - `enemy_retaliation_core (2,2) → enemy_adder (2,3) → enemy_cannon (2,4)` — 100% exposed!
 *       - Any HP Feedback loses on tick T emits on `(2,2)` (Step 6), moves to `(2,3)` and grows by
 *         `+2` on tick T+1 (Step 5), and fires at you from `(2,4)` on tick T+2 unless stolen in
 *         Step 6b or pre-frozen one tick early (`❄⊘N`).
 *   - Col 3–4 (Armored Overflow + Col 3 Cryo + Off-Beat Shield):
 *       - `HVY (4,0) → ALT (4,1)` alternates 3-orbs between:
 *           - South: `+2 (4,2) → PIPE (4,3) → SHD (4,4)` raising `⛨ 5` on `5, 11, 17, 23…`
 *             (strictly OFF both even 2-tick returns and `1 mod 3` 3-tick returns so stolen
 *             returns land unblocked and keep snowballing!).
 *           - West: `SLW (3,1)` firing a 1-tick Cryo beam down Col 3 on `6, 12, 18, 24…`,
 *             threatening your right starter Heavy Core.
 *       - Behind `BLK (3,4)`, `OVF (3,2) → DMG (3,3)` converts unused `⛨ 5` shield into 5 dmg on
 *         `6, 12, 18, 24…`.
 *
 * Verified winning builds (all zero player clashes, zero rival clashes/spills):
 *   1. Signature Win 1 (Hint 3 — Compact `2×1` `Hijack Cannon` Escalation Loop):
 *      `Reflector (1,0)` + `Armor Block (3,0)` + `Retaliation Core (0,3) → Rail Cannon (0,2)` +
 *      `Pulse → Elbow → Elbow → Hijack Cannon (2,2)` + `Heavy → Aegis Clamp (3,3)`.
 *      **Victory on tick 20** (`22/44` HP); stolen orbs strictly climb across 7 consecutive laps:
 *      `3 → 5 → 7 → 9 → 11 → 20 → 22`.
 *   2. Signature Win 2 (Turbo Primitive `Siphon → Booster Coil → Rail Cannon`, NO `Hijack Cannon`):
 *      `Armor Block (3,0)` + `Reflector (1,0)` + `Retaliation Core (0,3) → Rail Cannon (0,2)` +
 *      `Heavy → Elbow → Siphon (2,3) → Booster Coil (2,2) → Rail Cannon (2,1)` + `Pulse → Aegis Clamp (1,3)`.
 *      **Victory on tick 16** (`12/44` HP); stolen orbs strictly climb across 4 consecutive laps:
 *      `4 → 11 → 15 → 22`.
 *   3. Sibling Win 3 (Pre-Freeze `Cryo Rail` + `Reflector` + Col-4 Heist, NO `Hijack Cannon`):
 *      `Reflector (1,0)` + `Pulse → Booster Coil → Elbow → Cryo Rail (2,2)` (perma-freezing
 *      `enemy_retaliation_core`, 30+ `reactive_suppressed` `❄⊘N` events) + `Heavy → Elbow → Siphon (4,3)
 *      → Rail Cannon (4,2)` + `Retaliation Core (0,3) → Rail Cannon (0,2)`.
 *      **Victory** (`7/44` HP, 0 clashes); replacing `Reflector` with `Armor Block` loses.
 */
export const ARC4_L08_FEEDBACK_LOOP: EncounterDefinition = {
  id: "arc4-08-feedback-loop",
  name: "Feedback Loop",
  subtitle: "Borrow their amplifier",
  difficulty: 3,
  arcId: "arc-4",
  levelIndex: 9,
  levelKind: "intro",
  hints: [
    "Watch Feedback's center column whenever you land a hit: its Retaliation Core emits the damage it just took, feeds it into a +2 Booster Coil on the next tick, and blasts it right back through its Cannon. Meanwhile its left column fires a Cryo beam at your left starter Core (with a steady striker behind it), and its right side fires a second Cryo beam down your right starter Core's column alongside an armored Overflow burst every sixth tick.",
    "Racing raw cannons loses — every blow you deal comes back +2 bigger aimed at you. Treat Feedback's center column as half of your own loop instead: aim a Hijack Cannon (or a primitive Siphon feeding your own Booster Coil and Rail Cannon) up the center column to steal the boosted orb whole on the beat after each hit, and guard your starter Core columns with Reflector and Armor Block while an Aegis Clamp cushions the bursts. You can also pre-freeze their center Retaliation Core with a boosted Cryo Rail.",
    "One clean cross-board escalation build. Turn 1: place the Reflector at the very front of your left starter Core's column (bouncing their Cryo back onto their striker) and the Armor Block at the very front of your right starter Core's column. Turn 2: place your Retaliation Core one row ahead of the back row in the far-left column, and an Elbow Pipe directly in front of your left starter Core turning toward the center. Turn 3: place the Hijack Cannon horizontally in the middle row with its Siphon cell in the center column and its Cannon cell to the right. Turn 4: place a Rail Cannon directly in front of your Retaliation Core to seed the loop, and your second Elbow Pipe directly behind the Hijack Cannon's Siphon turning the left Elbow's orb forward into it. Turn 5: place the Aegis Clamp directly in front of your right starter Core. Run it and watch each stolen orb climb lap after lap to victory on tick 20.",
  ],
  description:
    "Feedback's center column is an exposed reactive amplifier: every hit you land emits from its Retaliation Core, grows by +2 in its Booster Coil, and swings back at your rig. Guard your starter Cores against its flanking Cryo beams and armored Overflow bursts, then hijack its center column so every stolen lap comes back bigger in your hands.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 44,
  enemyMaxHp: 80,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a4l08-p-pulse", defId: "pulse_core", x: 1, y: 4, rotation: 0, locked: true },
    { instanceId: "a4l08-p-heavy", defId: "heavy_core", x: 3, y: 4, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "hijack_cannon",
    "siphon",
    "armor_block",
    "reflector",
    "cryo_rail",
    "retaliation_core",
    "aegis_clamp",
    "rail_cannon",
    "rail_cannon",
    "booster_coil",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Col 0–1 (Cryo Turret): Heavy (0,4, out E) → Cryo Rail (1,4, in W). Fires ticks 2, 5, 8, 11…
    { instanceId: "a4l08-e-cryo-feed", defId: "enemy_heavy_emitter", x: 0, y: 4, rotation: 3 },
    { instanceId: "a4l08-e-cryo", defId: "enemy_cryo", x: 1, y: 4, rotation: 3 },

    // Col 1 (Steady Strike behind Cryo): Pulse → Pipe → Cannon = 2 dmg on odd ticks 3, 5, 7, 9…
    { instanceId: "a4l08-e-strike-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a4l08-e-strike-pipe", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "a4l08-e-strike-gun", defId: "enemy_cannon", x: 1, y: 2, rotation: 0 },

    // Col 2 (Star Column — Exposed Reactive Amplifier): Retaliation Core → +2 Adder → Cannon.
    { instanceId: "a4l08-e-ret-core", defId: "enemy_retaliation_core", x: 2, y: 2, rotation: 0 },
    { instanceId: "a4l08-e-ret-add", defId: "enemy_adder", x: 2, y: 3, rotation: 0 },
    { instanceId: "a4l08-e-ret-gun", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 },

    // Col 3–4 (Armored Overflow + Col 3 Cryo + Off-Beat Shield):
    //   Heavy (4,0) → Alternator (4,1):
    //     - South: +2 (4,2) → Pipe (4,3) → Barrier (4,4) raises ⛨ 5 on ticks 5, 11, 17, 23…
    //     - West: Cryo Rail (3,1, in E) fires Cryo down Col 3 on ticks 6, 12, 18, 24…
    //   Behind Armor Block (3,4): Overflow Core (3,2) → Cannon (3,3) fires unused ⛨ 5 on 6, 12, 18, 24…
    { instanceId: "a4l08-e-wall-core", defId: "enemy_heavy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a4l08-e-wall-alt", defId: "enemy_alternator", x: 4, y: 1, rotation: 0 },
    { instanceId: "a4l08-e-wall-add", defId: "enemy_adder", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l08-e-wall-pipe", defId: "enemy_conduit", x: 4, y: 3, rotation: 0 },
    { instanceId: "a4l08-e-wall-shd", defId: "enemy_barrier", x: 4, y: 4, rotation: 0 },
    { instanceId: "a4l08-e-wall-cryo", defId: "enemy_cryo", x: 3, y: 1, rotation: 1 },
    { instanceId: "a4l08-e-ovf-core", defId: "enemy_overflow_core", x: 3, y: 2, rotation: 0 },
    { instanceId: "a4l08-e-ovf-gun", defId: "enemy_cannon", x: 3, y: 3, rotation: 0 },
    { instanceId: "a4l08-e-ovf-armor", defId: "enemy_spacer", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
