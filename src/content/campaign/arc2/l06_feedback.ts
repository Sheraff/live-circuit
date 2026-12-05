import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 6 — FEEDBACK (Intro, S 4×4, wins on tick 19).
 *
 * Aha: "a `Combiner` MERGES orbs that arrive together instead of clashing — so the Splitter's spare
 * half can loop back beside a fresh orb, and `Overclock Arm` + `Combiner` + `Splitter` close into a
 * hands-free Runaway Reactor (2, 2, 4, 4, 6, 6, 8, 8…) that climbs right through a wall no single
 * pass can dent." L5 made the player spin a ring by hand; L6 automates it, exactly like Arc 1's
 * Tick-Tock automated Live Wire.
 *
 * Player board (flows North, y=0 = front row). The core, the Splitter and the cannon outlet are
 * bolted down (all three locked):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .     .     .     .
 *   y=1    .     .     .     .
 *   y=2    .    SPL ▶ DMG    .      SPL = Splitter r2 (in N → W & E), DMG = Rail Cannon r1 (in W)
 *   y=3   PLS    .     .     .      PLS = Pulse Core (unprimed): a 2 leaves on ticks 3, 5, 7…
 *
 * The Splitter's spare (West) half is aimed at the empty tile right above the core — exactly where a
 * Combiner can merge it with a fresh 2. The core sits in the West corner on purpose: the West edge is
 * what makes the Arm un-dumpable (see "micro" below), and it leaves no room for a mirrored reactor.
 *
 * Why the Splitter AND the cannon are locked (adversarial playtest, Astra): the doubled orb riding the
 * Arm is the reactor's whole bank (2c), and any free router on the Splitter's tile cashes it out at
 * once instead of halving it. With a loose cannon: remove the Splitter on T10 and seat the cannon at
 * (1,2) r2 → raw 8s on ticks 10 and 12, win on 12. With only the cannon locked: remove the Splitter on
 * T13 and move the Combiner to (1,2) r1F (in N & W → out E) → the Arm's 12 fires whole on tick 15.
 * Bolting the Splitter to its tile closes every such valve: the only free pieces left are the
 * Combiner (needed above the core) and the Arm (wedged in, see "micro").
 *
 * Bin (5 mana of cards, 5 mana a turn): `Combiner` (2) and `Overclock Arm` (3) — the new card and
 * L4's doubler. No `Heavy Core` (a direct 3 → 6 single pass), no loose elbows or pipes (no L5 hand
 * valve), no clamp.
 *
 * Rival — *Confluence* (static, flows South, y=3 = front row), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .    PLS   PLS    .      Odd confluence (x=0–1): two cores ONE step from a Combiner,
 *   y=1   PLS ▶ CMB   PIPE  PLS       2 + 2 merge on even ticks → ⛨ 4 on every ODD tick from 3.
 *   y=2   PLS   SHD   CMB ◀ ELB     Even confluence (x=2–3): two cores TWO steps from a mirrored
 *   y=3   DMG    .    SHD    .        Combiner → ⛨ 4 on every EVEN tick from 4.
 *                                   The clock (x=0): core → cannon, 2 on every even tick from 2.
 *
 * Together: a constant ⛨ 4 wall on EVERY tick a player orb can reach the cannon (3 onward) — built
 * from the very merge the player is about to learn — and a steady 1 HP/tick clock.
 *
 * The answer (5 mana, turn 1 — or one card a turn, so long as the ring catches the first orb):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0   ARM    .     .     .      ARM = the Arm's Armor counterweight
 *   y=1   2× ▶ ELB     .     .      Overclock Arm r0 at (0,1): 2× (in S) → its elbow (W → S)
 *   y=2   CMB ◀ SPL ▶ DMG    .      Combiner r0 at (0,2): S (core) & E (spare half) → N
 *   y=3   PLS    .     .     .
 *
 *   A 4-tile ring (Combiner → 2× → elbow → Splitter → Combiner) fed every 2 ticks holds two
 *   interleaved trains. Each lap a train's returning half MERGES with a fresh 2 (c → c + 2), doubles
 *   (2c), and splits c / c: one c loops, one c fires. Cannon: 2 (t7, t9), 4 (t11, t13), 6 (t15,
 *   t17), 8 (t19)… The 2s and 4s bounce off ⛨ 4; the 6s pierce for 2 each and the first 8 for 4 →
 *   Confluence (8 HP) falls on tick 19; the player (22 HP) has taken nine 2-hits → 4 HP.
 *
 * Why everything else loses (all verified in the test file):
 *   - The Arm can't sit on the core at all (its elbow would land on the Splitter or off the board),
 *     so every orb must pass a Combiner above the core first; a Combiner alone leaks (N), spills
 *     into the Splitter's output side (E) or off the board (W). No machine without the full ring
 *     ever fires a shot.
 *   - Of every static placement of the Bin (any subset, any legal pose), ONLY the reactor deals damage.
 *   - Build order is free so long as the ring catches the first orb: win on 19. Missing the first
 *     orb shifts both trains one orb late: win on 21 at 2 HP (the intro's grace). Two orbs late: dead
 *     on 22.
 *
 * Micro can't beat the hands-free reactor (exhaustive in the tests). The L5 valve would be to turn
 * the loaded Arm and dump its doubled 2c straight into a cannon — but wedged between the West edge,
 * the Combiner and the Splitter, the Arm can't rotate or flip at all, and a Move drops its orb. The
 * locked Splitter always halves, the locked cannon can't be re-seated, and the Combiner can only face
 * the Arm or spill. Every edit sequence of up to two actions (rotate / flip / move / remove / place)
 * on any turn, and every edit followed by another edit up to 6 turns later, at best ties 19.
 */
export const FEEDBACK: EncounterDefinition = {
  id: "arc2-06-feedback",
  name: "Feedback",
  subtitle: "Merge to multiply",
  difficulty: 3,
  arcId: "arc-2",
  levelIndex: 6,
  levelKind: "intro",
  hints: [
    "Unlike an Overclock Arm, a Combiner merges two orbs arriving together instead of clashing. Your locked Splitter already aims its left half straight back toward the column above your Pulse Core.",
    "Catch that returning half with a Combiner directly above the Pulse Core, then feed it up through the Overclock Arm and back into the locked Splitter — each lap the loop merges +2, doubles, and fires 2, 4, 6, 8…",
    "Turn 1: place the Combiner directly above the Pulse Core (default orientation: South + East → North), and place the Overclock Arm directly above the Combiner (default orientation: 2× on the left, elbow over the locked Splitter, Armor plate in the top-left corner). Then sit back and let it climb.",
  ],
  description:
    "Confluence merges two cores into each of its Combiners — 2 + 2 = ⛨ 4 — and holds that wall on every single tick. One pass through an Overclock Arm only makes a 4: it bounces. But a Combiner merges orbs that arrive together instead of clashing: your bolted-down Splitter halves into the bolted-down Rail Cannon and aims its spare half back beside your core. Catch it there with a Combiner, close the loop through your Arm, and each lap the returning orb merges with a fresh one, doubles, and grows — 2, 4, 6, 8… Build the loop once; it climbs on its own.",
  boardWidth: 4,
  boardHeight: 4,
  playerMaxHp: 22,
  enemyMaxHp: 8,
  playerMaxMana: 5,
  playerStarterPieces: [
    { instanceId: "a2l06-core", defId: "pulse_core", x: 0, y: 3, rotation: 0, locked: true },
    // The reactor's outlet: locked so no free router can cash the Arm's doubled orb out whole (see above).
    { instanceId: "a2l06-splitter", defId: "splitter_wedge", x: 1, y: 2, rotation: 2, locked: true },
    { instanceId: "a2l06-cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 1, locked: true },
  ],
  playerTrayDefIds: ["combiner", "overclock_arm"],
  enemyInitialPieces: [
    // Odd confluence: two cores one step from a Combiner → 2 + 2 = ⛨ 4 on every odd tick (3, 5, 7…).
    { instanceId: "a2l06-cf-odd-core-n", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a2l06-cf-odd-core-w", defId: "enemy_emitter", x: 0, y: 1, rotation: 3 },
    { instanceId: "a2l06-cf-odd-combiner", defId: "enemy_combiner", x: 1, y: 1, rotation: 0 },
    { instanceId: "a2l06-cf-odd-barrier", defId: "enemy_barrier", x: 1, y: 2, rotation: 0 },
    // Even confluence: two cores two steps from a mirrored Combiner → ⛨ 4 on every even tick (4, 6, 8…).
    { instanceId: "a2l06-cf-even-core-n", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a2l06-cf-even-pipe", defId: "enemy_conduit", x: 2, y: 1, rotation: 0 },
    { instanceId: "a2l06-cf-even-core-e", defId: "enemy_emitter", x: 3, y: 1, rotation: 0 },
    { instanceId: "a2l06-cf-even-elbow", defId: "enemy_elbow", x: 3, y: 2, rotation: 0 },
    { instanceId: "a2l06-cf-even-combiner", defId: "enemy_combiner", x: 2, y: 2, rotation: 0, flipped: true },
    { instanceId: "a2l06-cf-even-barrier", defId: "enemy_barrier", x: 2, y: 3, rotation: 0 },
    // The clock: a plain core straight into a cannon, 2 on every even tick (2, 4, 6…).
    { instanceId: "a2l06-cf-gun-core", defId: "enemy_emitter", x: 0, y: 2, rotation: 0 },
    { instanceId: "a2l06-cf-gun", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
