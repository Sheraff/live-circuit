import type { EncounterDefinition, ScriptedEnemyEvent } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 9 — SYNCHROMESH (Pre-Boss Open Showpiece, M/L 6×6, target 24–36 ticks).
 *
 * Aha: "My shields have to be a volley too."
 *
 * Player board (6×6, open yard, flows North, y=0 = front row). Four UNLOCKED starter Pulse Cores
 * (`(0,4)`, `(1,5)`, `(2,4)` on the left; `(5,5)` on the right — all share even parity and emit 2
 * on ticks 2, 4, 6…), 5 mana/turn, 4 HP, 7 grace ticks before the first volley on tick 8:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .     .     .     .     .
 *   y=1    .     .     .     .     .     .
 *   y=2    .     .     .     .     .     .
 *   y=3    .     .     .     .     .     .
 *   y=4   PLS    .    PLS    .     .     .      PLS = Pulse Core (UNLOCKED, rot 0, 2 every 2 ticks)
 *   y=5    .    PLS    .     .     .    PLS
 *
 * Bin (23 cards): pure Arc 3 clockwork kit (`capacitor` ×2, `sync_gate`, `resonator`, `portal_in` ×1,
 * `portal_out` ×1), Arc 3 mid-arc weld (`fuse_cannon`), `shuttle_doubler` ×1, `combiner` ×2, and Arc 1
 * routing/sink staples (`aegis_clamp` ×3, `rail_cannon` ×2, `straight_pipe` ×4, `elbow_pipe` ×4). ZERO
 * `booster_coil`, ZERO other Arc 2 engines, ZERO `tuning_fork`, ZERO Cryo/Armor, and a single
 * `portal_in` / `portal_out` pair.
 *
 * Rival — *Synchromesh* (6×6, flows South, front row y=5, 112 HP, 100% honest `rivalTwin` hardware,
 * ZERO Cryo/Armor, zero spills, zero clashes):
 *
 *        x=0    x=1    x=2    x=3    x=4    x=5
 *   y=0   EMT    EMT ▶  +2  ▶  +2  ▶  CAP     .      Left (x=0..2): real `enemy_tuning_fork`
 *   y=1   ALT ▶  P-IN    .      .      +2     .        - Phase 1 (ticks 8, 12): 2 | 4 | 2 = 8 dmg
 *   y=2  PIPE*    .    P-OUT   EMT     +2    EMT       - Turn 11 shift: PIPE* → +2 → 4 | 6 | 2 = 12 dmg
 *   y=3  [SNC]    .    [SNC]    +2    SHD     +2         on ticks 16, 20, 24, 28, 32, 36… (EVEN ticks!)
 *   y=4  [WNG]  [RES]  [WNG]  [WNG]  [RES]  [WNG]    Odd-beat Shutter (1,0→4,3): ⛨ 16 on 9, 13, 17, 21…
 *   y=5   DMG    DMG    DMG    SHD    SHD    SHD     Even-beat Shutter (x=3..5, y=2..5): ⛨ 16 on 4, 6, 8…
 *                                                    Open gap (t ≡ 3 mod 4: 7, 11, 15, 19, 23, 27, 31…): ⛨ 0!
 *
 * Why BOTH adversarial bypasses are dead by construction:
 *   - Parity separation: Volleys hit EVEN ticks (`8, 12, 16, 20…`), while the Shutter seals EVERY
 *     even tick with `⛨ 16` and opens ONLY on ODD `t ≡ 3 mod 4` (`7, 11, 15, 19…`). Swapping an
 *     even-tick defensive ring's Clamp to a Rail Cannon dumps straight into `⛨ 16` for 0 damage!
 *   - Zero `booster_coil`s + `4` player HP + `112` rival HP + Turn 11 shift (parity proof — every
 *     player orb is even, so ONE small 2-damage leak is survivable, while two aren't!):
 *     * Ticks 8 & 12 (`8` dmg): `0, 2, 4` (passive, pure offense, raw clamp, 2-core unbanked) die
 *       on tick 8; max 3-core unbanked (`2× Combiner → Clamp = ⛨ 6`) dies on tick 12 (`2 + 2 = 4`)!
 *     * Tick 16+ (`12` dmg): static `⛨ 8` (including `partialCap8` Turn-15/19 dumps AND the
 *       double-Combiner-seeded Turn-15 burst leaving 12 HP!) dies on tick 16 (`12 - 8 = 4`);
 *       persistent static `⛨ 10` dies on tick 20 (`2 + 2 = 4`)! One 2-damage slip on tick 16 is
 *       survivable if you adapt to `⛨ 12` before tick 20 (or execute a high-skill Turn-14 `⛨ 10`
 *       pivot + Turn-19 late cash-out dump at 2/4 HP).
 *
 * Verified defensive-sync wins (ALL ≥ 24 ticks, ALL face Turn 11's upgraded 12-damage volleys!):
 *   1. Banked Capacitor (`⛨ 12`, Hint 3 literal replay + natural build orders): 3 left cores into
 *      Combiner + flipped Capacitor → Clamp (`⛨ 12` on 8, 12, 16, 20, 24, 28…) + Core D (5,5) unboosted
 *      Portal-Resonator ring → Victory on tick 31 at 4/4 HP (zero core moves!).
 *   2. Synced-Clamp Wall (`Sync Gate → 2 Capacitors → 2 Clamps` = `⛨ 12`) + Core D Portal-Resonator
 *      ring → Victory on tick 31 at 4/4 HP.
 *   3. Resonator + 2 Capacitors Wall (`⛨ 12` from 2 cores, zero moves on A & C!) + 2-core Combiner
 *      & warped right wing into Fuse Cannon (`12/gap`) → Victory on tick 43 at 4/4 HP.
 *   4. Resonance Mainspring Shield (1-core even-tick `Resonator + Portal In/Out` ring into 2 Clamps:
 *      `⛨ 6` on t8 → `2/4 HP`, then `⛨ 10, 14, 18, 22, 26…` out-scaling every volley) + 3-core banked
 *      offense (`12/gap`) → Victory on tick 43 statically, or tick 31 with a Turn-30 Mainspring cash-out!
 *   5. Adaptive 2-piece Turn 12 response (and Late Adapt): start with 2-core Banked Cap (`⛨ 8`,
 *      holds Phase 1 at 4/4 HP) + Core D Portal-Resonator ring — unadapted dies on tick 16; dropping
 *      `Capacitor (2,3)` + `Aegis Clamp (2,2)` on Turn 12 (`⛨ 8 + ⛨ 4 = ⛨ 12`) wins on tick 31 at
 *      4/4 HP, and even a late `⛨ 10` scramble on tick 16 upgraded before tick 20 wins at 2/4 HP!
 *   6. Synchromesh Pendulum (`Shuttle 2×` Defense ↔ Offense Gearbox): two staggered Capacitors
 *      (even-beat defense bank `8` + odd-gap offense bank `8`) bridged by one `Shuttle 2×` whose `2×`
 *      head ping-pongs back and forth every 4-tick cycle — doubling `8 → 16` into the `t ≡ 3 mod 4`
 *      open Shutter gap and `8 → ⛨ 16` onto the `t ≡ 0 mod 4` Tuning Fork volley → exact 112/112
 *      Victory on tick 31 at 4/4 HP (or tick 35 with zero core moves via Portal In/Out)! Also pairs
 *      with a zero-Capacitor Staggered-Re-Sync `Shuttle 2×` Shield Wall (`⛨ 8 + ⛨ 4 = ⛨ 12` on every
 *      volley) + Core D Portal-Resonator ring → Victory on tick 33 at 4/4 HP.
 */

export const SYNCHROMESH_SHIFT_TURN = 11;

const LEFT_TINE_PIPE = "a3l09-sm-left-pipe";
const LEFT_TINE_BOOSTER = "a3l09-sm-left-booster";
const SHIFT_ANNOUNCEMENT =
  "Synchromesh bolts a +2 Booster Coil onto its left Tuning Fork tine — from tick 16 its three-column volley jumps from 8 (2 | 4 | 2) to 12 (4 | 6 | 2)!";

const scriptedEvents: ScriptedEnemyEvent[] = [
  {
    turn: SYNCHROMESH_SHIFT_TURN,
    announcement: SHIFT_ANNOUNCEMENT,
    action: { type: "remove_piece", instanceId: LEFT_TINE_PIPE },
  },
  {
    turn: SYNCHROMESH_SHIFT_TURN,
    announcement: SHIFT_ANNOUNCEMENT,
    action: {
      type: "place_piece",
      piece: { instanceId: LEFT_TINE_BOOSTER, defId: "enemy_adder", x: 0, y: 2, rotation: 0 },
    },
  },
];

export const SYNCHROMESH: EncounterDefinition = {
  id: "arc3-09-synchromesh",
  name: "Synchromesh",
  subtitle: "Volley for volley",
  difficulty: 4,
  arcId: "arc-3",
  levelIndex: 9,
  // Pre-Boss Showpiece. `EncounterDefinition.levelKind` uses `"mid"` (same as Arc 2 L09 Redline).
  levelKind: "mid",
  hints: [
    "Read Synchromesh's rhythm: its Tuning Fork slams on EVEN beats every 4 ticks — 8 damage on ticks 8 and 12, then on turn 11 it bolts on a +2 Booster Coil to hit for 12 from tick 16 onward. Its heavy ⛨ 16 Shutter seals every even tick and every other odd beat, leaving only the t ≡ 3 mod 4 gaps (7, 11, 15, 19…) wide open. With 4 HP and no Booster Coils, you can survive one small 2-damage slip, not two — you need synced shields that scale to ⛨ 12.",
    "Raise a pooled ⛨ 12 shield volley on the exact EVEN volley beat (ticks 8, 12, 16, 20, 24…): merge two left cores in a Combiner and bank them with your third left core in a Capacitor → Aegis Clamp, OR latch three cores in a Sync Gate driving two Capacitors into two Aegis Clamps, OR ring the outer two left cores through a Resonator into two Capacitors + two Clamps (⛨ 8 + ⛨ 4 = ⛨ 12), OR wind an EVEN-tick Portal-Resonator Mainspring ring into Aegis Clamps to out-scale every volley, OR bridge staggered offense and defense Capacitors through Shuttle 2× so its sliding 2× head ping-pongs between doubling your open-gap shots and doubling your even-beat shields (⛨ 16). For the fast, clean finish (~tick 31), spin an ODD-tick Portal-Resonator ring (or time a Fuse Cannon + banked cannons, or a Shuttle 2× pendulum) straight into the open Shutter gaps (7, 11, 15, 19…).",
    "Turn 1 (4 mana): place an Elbow Pipe (turning right) directly above the far-left core, a Straight Pipe directly above the back-left core, and a Combiner directly above that Straight Pipe so both left cores merge upward. Turn 2 (4 mana): place a Straight Pipe above the third left core, an Elbow Pipe (turning left) above that pipe, and a flipped Capacitor directly above the Combiner so all three left cores feed it. Turn 3 (3 mana): cap the Capacitor with an Aegis Clamp — raising ⛨ 12 on every volley (8, 12, 16, 20, 24, 28) at full HP! — and place a Straight Pipe directly above your far-right Pulse Core. Turn 4 (5 mana): place a Resonator above that right-side Straight Pipe so its right wing sits on top of the pipe, and place Portal In directly above the Resonator's center core. Turn 5 (5 mana): place Portal Out directly beneath the Resonator's left wing, plus Rail Cannons directly above both wings — your odd-tick ring punches through the open gaps and wins on tick 31 at full HP!",
  ],
  description:
    "Synchromesh previews the Tuning Fork weld on its left flank: two asymmetric lanes latch in its Sync Gate tines, ring its Resonator core, and slam all three columns on every fourth EVEN tick (8 and 12 for 8 damage — escalating to 12 from tick 16 after turn 11's bolt-on). On its right flank, a heavy Shutter raises ⛨ 16 on every even tick starting on tick 4 and on every 4th odd tick starting on tick 9, leaving tick 5 and odd ticks 7, 11, 15, 19… wide open. With 4 HP and no Booster Coils in your Bin, one small 2-damage leak is survivable, but two aren't — unbanked defenses fall to ticks 8–12 and unscaled shields shatter on ticks 16–20. Synchronize your shields into a ⛨ 12 volley while timing your offense for the open gaps.",
  boardWidth: 6,
  boardHeight: 6,
  playerMaxHp: 4,
  enemyMaxHp: 112,
  playerMaxMana: 5,
  playerStarterPieces: [
    { instanceId: "a3l09-core-a", defId: "pulse_core", x: 0, y: 4, rotation: 0 },
    { instanceId: "a3l09-core-b", defId: "pulse_core", x: 1, y: 5, rotation: 0 },
    { instanceId: "a3l09-core-c", defId: "pulse_core", x: 2, y: 4, rotation: 0 },
    { instanceId: "a3l09-core-d", defId: "pulse_core", x: 5, y: 5, rotation: 0 },
  ],
  playerTrayDefIds: [
    "capacitor",
    "capacitor",
    "sync_gate",
    "resonator",
    "portal_in",
    "portal_out",
    "fuse_cannon",
    "shuttle_doubler",
    "combiner",
    "combiner",
    "aegis_clamp",
    "aegis_clamp",
    "aegis_clamp",
    "rail_cannon",
    "rail_cannon",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Left half (x=0..2): real `enemy_tuning_fork` three-column volley on EVEN ticks 8, 12, 16, 20…
    { instanceId: "a3l09-sm-fork-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "a3l09-sm-fork-alt", defId: "enemy_alternator", x: 0, y: 1, rotation: 0, flipped: true },
    { instanceId: LEFT_TINE_PIPE, defId: "enemy_conduit", x: 0, y: 2, rotation: 0 },
    { instanceId: "a3l09-sm-portal-in", defId: "enemy_portal_in", x: 1, y: 1, rotation: 3 },
    { instanceId: "a3l09-sm-portal-out", defId: "enemy_portal_out", x: 2, y: 2, rotation: 0 },
    { instanceId: "a3l09-sm-tuning-fork", defId: "enemy_tuning_fork", x: 1, y: 4, rotation: 0 },
    { instanceId: "a3l09-sm-cannon-l", defId: "enemy_cannon", x: 0, y: 5, rotation: 0 },
    { instanceId: "a3l09-sm-cannon-c", defId: "enemy_cannon", x: 1, y: 5, rotation: 0 },
    { instanceId: "a3l09-sm-cannon-r", defId: "enemy_cannon", x: 2, y: 5, rotation: 0 },
    // Odd-beat Shutter (1,0 → 4,3): ⛨ 16 on t ≡ 1 mod 4 (ticks 9, 13, 17, 21, 25…).
    { instanceId: "a3l09-sm-odd-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 3 },
    { instanceId: "a3l09-sm-odd-add1", defId: "enemy_adder", x: 2, y: 0, rotation: 3 },
    { instanceId: "a3l09-sm-odd-add2", defId: "enemy_adder", x: 3, y: 0, rotation: 3 },
    { instanceId: "a3l09-sm-odd-cap", defId: "enemy_capacitor", x: 4, y: 0, rotation: 0, flipped: true },
    { instanceId: "a3l09-sm-odd-add3", defId: "enemy_adder", x: 4, y: 1, rotation: 0 },
    { instanceId: "a3l09-sm-odd-add4", defId: "enemy_adder", x: 4, y: 2, rotation: 0 },
    { instanceId: "a3l09-sm-odd-bar", defId: "enemy_barrier", x: 4, y: 3, rotation: 0 },
    // Even-beat Shutter (x=3..5, y=2..5): ⛨ 16 on ALL even ticks (4, 6, 8, 10, 12…).
    { instanceId: "a3l09-sm-even-l", defId: "enemy_emitter", x: 3, y: 2, rotation: 0 },
    { instanceId: "a3l09-sm-even-ladd", defId: "enemy_adder", x: 3, y: 3, rotation: 0 },
    { instanceId: "a3l09-sm-even-r", defId: "enemy_emitter", x: 5, y: 2, rotation: 0 },
    { instanceId: "a3l09-sm-even-radd", defId: "enemy_adder", x: 5, y: 3, rotation: 0 },
    { instanceId: "a3l09-sm-even-res", defId: "enemy_resonator", x: 4, y: 4, rotation: 0 },
    { instanceId: "a3l09-sm-even-bar-l", defId: "enemy_barrier", x: 3, y: 5, rotation: 0 },
    { instanceId: "a3l09-sm-even-bar-c", defId: "enemy_barrier", x: 4, y: 5, rotation: 0 },
    { instanceId: "a3l09-sm-even-bar-r", defId: "enemy_barrier", x: 5, y: 5, rotation: 0 },
  ],
  scriptedEvents,
};
