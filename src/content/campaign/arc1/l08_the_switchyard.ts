import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 8 — THE SWITCHYARD ★ (Mid-Arc Open Milestone, M 5×5, 16–26 ticks).
 *
 * Aha: "I can design my own machine — timing, defense, switching and boosting together — and adapt
 * when the rival shifts gears."
 *
 * First open level: one unlocked, primed Pulse Core, an empty 5×5 yard (one central pylon) and a
 * curated 9-card Bin (debuting Shield Switch / `t_regulator`). 4 mana per turn, and the rival's
 * first heavy orb takes 5 ticks to reach its cannon so you have real breathing room to lay track.
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     ##    .     .      ## = pylon (blocked)
 *   y=3    .     .     .     .     .
 *   y=4    .    PLS    .     .     .      PLS = Pulse Core (UNLOCKED, primed 2-orb: fires on tick 1)
 *
 * Bin (9 cards): Heavy Core, Corner Core, Shield Switch, Boost Cannon (the four new arrivals) plus
 * Booster Coil, Rail Cannon, Aegis Clamp, Elbow Pipe, Straight Pipe.
 *
 * Rival — *The Switchyard* (flows South, y=4 = front row), 100% honest `rivalTwin` hardware with
 * zero primed `initialOrbs` and zero spills/clashes:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    HVY    .     .    EMT      Guard (odd):  EMT → conduit → BAR → 2 shield on ticks 3, 5, 7…
 *   y=1    ┌─── SW     .     .     ║
 *   y=2    ║    MBN ──▶MBN   .    BAR
 *   y=3    ║     .     +2    .    EMT      Guard (even): EMT → BAR → 2 shield on ticks 2, 4, 6…
 *   y=4   DMG    .    DMG    .    BAR      (together: a 2-point guard on EVERY tick from tick 2)
 *
 *   HVY = enemy_heavy_emitter (3 every 3 ticks, ticks 1, 4, 7, 10…)
 *   SW  = enemy_elbow (in N, out W) at (1,1) — replaced while EMPTY on turn 5 with `enemy_alternator`
 *         (recalling L06!): `out[0] = S` (Momentum branch), `out[1] = W` (plain branch).
 *   Plain branch (length 4): (0,1) elbow E→S → (0,2) conduit → (0,3) conduit → (0,4) cannon (3 dmg).
 *   Momentum branch (length 4): (1,2) MBN N→E (+1: 3→4) → (2,2) MBN W→S (+2: 4→6) → (2,3) Booster
 *         Coil N→S (+2: 6→8) → (2,4) cannon (**8 dmg**).
 *
 * THE SHIFT (turn 5, previewed 3 ticks ahead from turn 2): while (1,1) is completely EMPTY at the
 * end of tick 4, the Switchyard bolts on a real `enemy_alternator` (`SW` → `ALT`). Both branches
 * have equal length (4 tiles), so the heavy beat stays locked on ≡ 0 (mod 3) and cleanly alternates:
 *   - Plain 3-hits on **ticks 6, 12, 18, 24…**
 *   - Momentum 8-hits on **ticks 9, 15, 21, 27…** (every **6 ticks** — first 8-hit is forecast 3
 *     ticks ahead on turn 7, and the return to plain 3 is forecast 3 ticks ahead on turn 10).
 *
 * Because the rival's heavy 8-hits now arrive every 6 ticks (period 6) with 3-hits halfway between,
 * a Heavy Core (period 3) into the newly debuted **Shield Switch** (period 6 per branch!) syncs
 * natively to the rival's exact rhythm: clamping the 8-hits while firing the in-between beats!
 *
 * Verified winning lines (see the test file), against 44 rival HP with 19 player HP (25% = 5 HP):
 *   S · Showcase "Shield Switch rhythm" (wins tick 26, 6/19 HP = 31.6%, zero edits after turn 5):
 *       Heavy Core (1,1,r1) → Booster Coil (2,1,r1) → Shield Switch (3,1,r1) → Rail Cannon (4,1,r1):
 *       welded clamp at (3,2) raises ⛨ 5 on all 3 consecutive 8-hits (9, 15, 21), while the straight
 *       branch stacks 5-dmg hits (6, 12, 18, 24) with Pulse → Boost Cannon (4s on even ticks).
 *       Corner Core → Aegis Clamp trims each small beat (6, 12, 18, 24) from 3 to 1.
 *       Swapping Shield Switch for Straight Pipe, Rail Cannon, or Aegis Clamp loses hard; misphasing
 *       it loses on tick 21, and a single 1-mana move on turn 10 resets `altIndex` and recovers a win!
 *   A · Static "twin-rail + aegis" (wins tick 17, 9/19 HP = 47.4%, zero edits after turn 4):
 *       Pulse → Booster Coil → Boost Cannon (6s on odd ticks), Corner Core → Rail Cannon stacked on
 *       the same odd ticks, Heavy Core → Aegis Clamp (turn 3) raising ⛨ 3 on every ≡ 0 beat.
 *   A′ · Static "boosted aegis" (wins tick 24, 10/19 HP = 52.6%): Pulse → Boost Cannon + Corner →
 *       Rail Cannon stacked on even ticks; Heavy → Booster → Aegis Clamp raises ⛨ 5 on every beat.
 *   B · Thematic "own-switchyard" loaded elbow flip (wins tick 24, 5/19 HP = 26.3%): Heavy → Elbow
 *       fires a stacked 3-hit into Rail Cannon on tick 6, then ONE 1-mana flip on turn 9 (while the
 *       elbow is loaded!) swings it into Aegis Clamp for 9, 12, 15, 18, 21, 24 (with Corner → Shield
 *       Switch adding ⛨ 2 on 9 & 21). Without the flip, it dies on tick 15.
 *   C · Adaptive "race, then brace" (wins tick 17, 6/19 HP = 31.6%, ONE clutch turn): build the pure
 *       twin-cannon race, then drop Heavy Core → Aegis Clamp on turn 6 right after the Alternator
 *       bolts on so its first shield catches the tick-9 8-hit. Off-beat drops (4, 5, 7, 8, 10, 11)
 *       all die on tick 15; a beat-late drop (turn 9) scrapes a 3-HP photo finish.
 *   D · Playtest machine, adapted (wins tick 19, 11/19 HP = 57.9%): Heavy → Aegis Clamp on the beat
 *       and Corner → Shield Switch → Rail Cannon.
 *
 * Losing lines (all beaten by at least one full hit): passive (44 rival HP), naive Pulse → Rail (42),
 * single Boost Cannon (30), boosted single-lane rush (16), static zero-shield twin-cannon race (dies
 * tick 15 with rival on 4 HP), the flat ⛨ 2 playtest machine (0 wins across all 300 build orders and
 * timings; closest dies tick 18 with rival on 3 HP), and toggling an elbow every turn.
 */
export const THE_SWITCHYARD: EncounterDefinition = {
  id: "arc1-08-the-switchyard",
  name: "The Switchyard",
  subtitle: "Build your own machine",
  difficulty: 3,
  arcId: "arc-1",
  levelIndex: 8,
  levelKind: "mid",
  hints: [
    "The Switchyard's guard soaks 2 on every tick, so plain 2-orbs do nothing. Step through the opening to read its shift, then rewind: on turn 5 it bolts on an Alternator, alternating plain 3-hits (6, 12, 18…) with 8-hits through two Momentum Bends and a Booster Coil (9, 15, 21…) — a flat ⛨ 2 shield won't survive that.",
    "Beat the guard by boosting your hits, or by stacking two cannons onto the same tick so they share one guard. Since the 8-hits land every 6 ticks (9, 15, 21…), a Heavy Core (every 3 ticks) into a Shield Switch (especially boosted by a Booster Coil) naturally alternates a big shield on every 8-hit with a heavy shot on the beat between — Shield Switch sends its first orb straight, so put the Heavy Core down on turn 1. Or drop Heavy Core → Aegis Clamp on turn 3 or 6.",
    "Static win (4 turns): Turn 1 — Booster Coil directly above your Pulse Core, and an Aegis Clamp in the tile to its left. Turn 2 — Boost Cannon on top of the Booster. Turn 3 — Heavy Core in the bottom-left corner, right under the clamp. Turn 4 — Corner Core just right of your Pulse Core, with a Rail Cannon on top of its elbow. Or showcase Shield Switch along the second row from the top: Heavy Core and Booster Coil on turn 1, all facing right into Shield Switch and Rail Cannon, paired with Boost Cannon directly above Pulse and Corner Core into Aegis Clamp.",
  ],
  description:
    "An open yard, a full Bin and 4 mana a turn: build your own machine. The Switchyard's guard shields 2 on every tick, so stack or boost your hits. Watch its board shift on turn 5: it bolts on an Alternator and sends every second heavy orb through two Momentum Bends and a Booster Coil — alternating 3-hits (6, 12, 18…) with 8-damage surges (9, 15, 21…). A flat 2-shield won't cut it: match the alternating beat with Shield Switch, build a heavy shield in early, or drop Heavy Core → Aegis Clamp on turn 3 or 6 so its shields land on 9, 12, 15…",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 19,
  enemyMaxHp: 44,
  playerMaxMana: 4,
  playerBlockedCells: [{ x: 2, y: 2 }],
  playerStarterPieces: [
    {
      instanceId: "l08-seed-core",
      defId: "pulse_core",
      x: 1,
      y: 4,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
  ],
  playerTrayDefIds: [
    "heavy_core",
    "core_elbow",
    "t_regulator",
    "boost_cannon",
    "booster_coil",
    "rail_cannon",
    "aegis_clamp",
    "elbow_pipe",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    // Heavy line & initial switch at (1,1) — swapped while EMPTY on turn 5 for enemy_alternator.
    { instanceId: "l08-sy-heavy", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "l08-sy-switch", defId: "enemy_elbow", x: 1, y: 1, rotation: 0 },
    // Plain branch (length 4): (0,1) E→S → (0,2) → (0,3) → (0,4) cannon (3 damage on 6, 12, 18…).
    { instanceId: "l08-sy-plain-turn", defId: "enemy_elbow", x: 0, y: 1, rotation: 1, flipped: true },
    { instanceId: "l08-sy-plain-pipe-1", defId: "enemy_conduit", x: 0, y: 2, rotation: 0 },
    { instanceId: "l08-sy-plain-pipe-2", defId: "enemy_conduit", x: 0, y: 3, rotation: 0 },
    { instanceId: "l08-sy-gun", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
    // Momentum branch (length 4): (1,2) N→E (+1) → (2,2) W→S (+2) → (2,3) +2 → (2,4) cannon (8 on 9, 15, 21…).
    { instanceId: "l08-sy-bend-1", defId: "enemy_momentum_elbow", x: 1, y: 2, rotation: 0, flipped: true },
    { instanceId: "l08-sy-bend-2", defId: "enemy_momentum_elbow", x: 2, y: 2, rotation: 3 },
    { instanceId: "l08-sy-overclock-coil", defId: "enemy_adder", x: 2, y: 3, rotation: 0 },
    { instanceId: "l08-sy-overclock-gun", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 },
    // The tick-tock guard: odd ticks (one conduit) + even ticks (direct) → 2 shield every tick from tick 2.
    { instanceId: "l08-sy-guard-odd-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "l08-sy-guard-odd-pipe", defId: "enemy_conduit", x: 4, y: 1, rotation: 0 },
    { instanceId: "l08-sy-guard-odd", defId: "enemy_barrier", x: 4, y: 2, rotation: 0 },
    { instanceId: "l08-sy-guard-even-core", defId: "enemy_emitter", x: 4, y: 3, rotation: 0 },
    { instanceId: "l08-sy-guard-even", defId: "enemy_barrier", x: 4, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 5,
      announcement:
        "The Switchyard bolts on an Alternator ⇄ — every second heavy orb surges through two Momentum Bends (+1, +2) and a Booster Coil: 8 damage!",
      action: { type: "remove_piece", instanceId: "l08-sy-switch" },
    },
    {
      turn: 5,
      announcement:
        "The Switchyard bolts on an Alternator ⇄ — every second heavy orb surges through two Momentum Bends (+1, +2) and a Booster Coil: 8 damage!",
      action: {
        type: "place_piece",
        piece: { instanceId: "l08-sy-alternator", defId: "enemy_alternator", x: 1, y: 1, rotation: 0 },
      },
    },
  ],
};
