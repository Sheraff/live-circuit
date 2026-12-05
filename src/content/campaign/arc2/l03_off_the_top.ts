import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 3 — OFF THE TOP (Intro, S 5×4, wins on tick 12).
 *
 * Aha: "Skim a 1 off the Heavy's 3 (3 → 2 + 1), and let that tiny 1 ride the rails: 1 → 2 → 4. The
 * little orb gets the FULL momentum ride — so the 2 can strike while the 1 becomes a big shield."
 *
 * Player board (flows North, y=0 = front row) — open floor, only the Heavy Core is pre-built:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3    .     .    HVY    .     .      HVY = Heavy Core (locked): 3 every 3 ticks from tick 3
 *
 * Bin (7 cards, 4 mana per turn): Skim Pipe, 2× Momentum Rail, 1× Momentum Bend (3 momentum tiles, a
 * single Bend: no ring), Rail Cannon, Aegis Clamp, and one plain Straight Pipe (the decoy seam).
 * NO Splitter: at v = 3 it mints 2 & 2 and would bury the lesson.
 *
 * Rival — *The Skimmer* (static, flows South, y=3 = front row), all real `rivalTwin` hardware. Two
 * Heavy-fed Skim lines, side by side: the RIGHT way round and the WRONG way round.
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    HVY    .    HVY    .      Left line  (the lesson): HVY → SKM, main 2 → MOM (3) → DMG:
 *   y=1   MBN ◀ SKM   ELB ◀ SKM    .        a 3-hit on ticks 4, 7, 10, 13 … while the skimmed 1 rides
 *   y=2   MOM   MOM   PIPE  MOM    .        MBN → MOM (1 → 2 → 4) into its barrier: ⛨ 4 on ticks 5, 8, 11.
 *   y=3   SHD   DMG   DMG   SHD    .      Right line (swapped jobs): HVY → SKM, main 2 → MOM (3) → SHD:
 *                                           ⛨ 3 on ticks 4, 7, 10 … while the bare skimmed 1 crawls
 *                                           through a plain Elbow + Pipe: a 1-chip on ticks 5, 8, 11.
 *
 * The Skimmer guards AND strikes on the same beat (≡ 1 mod 3: a 3-hit behind ⛨ 3), then guards and
 * chips one tick later (≡ 2: a 1-chip behind ⛨ 4). Its only open window is ≡ 0 (ticks 6, 9, 12): the
 * tick right BEFORE each strike. Its right line is the lesson's foil: the main payload sits in a
 * shield and the 1 never touches a rail, so it only ever chips for 1.
 *
 * Intended (The Skimmer 9 HP, you 7 HP): Skim Pipe RIGHT on the core (skim first, so it never breaks a
 * streak), the main 2 rides ONE rail into the Rail Cannon, the skimmed 1 rides TWO momentum tiles into
 * the Aegis Clamp:
 *
 *        x=0   x=1   x=2   x=3   x=4             (any of 6 layouts: the skim branch East or West —
 *   y=0    .     .    DMG    .     .              flip the Skim Pipe — and the Bend turning North
 *   y=1    .     .    MOM    .     .              or South, or leading the chain)
 *   y=2    .     .    SKM ═▶ MOM ═▶ MBN
 *   y=3    .     .    HVY    .    SHD
 *
 *   main   2 → 3 lands on ticks 6, 9, 12 (the open window): 3 + 3 + 3 = 9 → The Skimmer falls on tick 12.
 *   skim   1 → 2 → 4 lands on ticks 7, 10 WITH the 3-hit and eats all of it.
 *   You take the tick-4 hit (the rig isn't live yet) and three 1-chips → you finish on 1 HP.
 *
 * Why everything else loses (all verified in the test file):
 *   - Swapped jobs (the 2 rides 2 rails into a ⛨ 5, the 1 rides 1 rail into a 2-hit): blocks every
 *     strike but deals 2 per beat — The Skimmer is on 3 HP when its chips finish you on tick 14.
 *   - A plain Straight Pipe on either branch (a seam): the main only deals 2 (dead on t14, rival on
 *     3 HP), or the skimmed 1 only reaches ⛨ 2 and every strike leaks.
 *   - Skim mid-chain (Heavy → Rail → Skim): the rail's +1 is spent on the main payload, the skimmed
 *     1 starts its streak from scratch one tile late — its ⛨ 4 lands on the chip beat, not the strike.
 *   - Pure damage race (every rail into the cannon, no clamp): 6s in the open window would kill on
 *     tick 9, 9s land on its guard — either way the unshielded 3 + 1 + 3 kills you on tick 7.
 *   - Pure defense (Heavy → 3 rails → ⛨ 9): never scores; the chips grind you down on tick 14.
 *   - Of all ~3.2k static machines the Bin can build, exactly the 6 intended layouts win.
 *
 * 7 HP, not 8 (Astra fix): at 8 HP a no-Skim, no-Clamp momentum micro survived to tick 8 — re-seat
 * the spent Rail ahead of the Heavy (3 → 4 → 6 → 9 → 13, and 13 − ⛨ 4 = 9). At 7 HP the unshielded
 * 3 + 1 + 3 kills on tick 7 first, and by tick 7 no lone Heavy can net more than 6. (Hand-turning a
 * LOADED tile — Astra's Rail ping-pong — already breaks the streak in the engine.)
 */
export const OFF_THE_TOP: EncounterDefinition = {
  id: "arc2-03-off-the-top",
  name: "Off the Top",
  subtitle: "Skim one, accelerate it",
  difficulty: 2,
  arcId: "arc-2",
  levelIndex: 3,
  levelKind: "intro",
  hints: [
    "Put the Skim Pipe directly on top of your Heavy Core so you skim before any rail (3 → 2 + 1). Send the main 2 through one Momentum Rail into the Rail Cannon to hit on the open beats, and send the skimmed 1 through two Momentum tiles into your Aegis Clamp (1 → 2 → 4) to block every 3-hit.",
    "Place Skim Pipe directly above your Heavy Core, Momentum Rail above it, and Rail Cannon at the top. Off the Skim Pipe's side port, chain your second Momentum Rail into a Momentum Bend turning into an Aegis Clamp — skip the plain Straight Pipe.",
  ],
  description:
    "The Skimmer peels a 1 off every Heavy orb and lets it ride the rails into its own barrier: 1 → 2 → 4. Do the same. Put the Skim Pipe right on your Heavy Core (3 → 2 + 1), send the 2 down a rail into your Rail Cannon, and let the little 1 ride two momentum tiles into your Aegis Clamp, just in time to catch the 3-hit. Its only open window is the tick before each strike. A plain pipe in the chain, or a rail before the Skim, costs the 1 its ride.",
  boardWidth: 5,
  boardHeight: 4,
  playerBlockedCells: [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
  ],
  playerMaxHp: 7,
  enemyMaxHp: 9,
  playerMaxMana: 4,
  playerStarterPieces: [{ instanceId: "a2l03-core", defId: "heavy_core", x: 2, y: 3, rotation: 0, locked: true }],
  playerTrayDefIds: [
    "skim_pipe",
    "momentum_straight",
    "momentum_straight",
    "momentum_elbow",
    "rail_cannon",
    "aegis_clamp",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    // Left line, the lesson: main 2 → rail → 3-hit (≡ 1); skimmed 1 → Bend → Rail → ⛨ 4 (≡ 2).
    { instanceId: "a2l03-sk-core-l", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a2l03-sk-skim-l", defId: "enemy_skim_pipe", x: 1, y: 1, rotation: 0 },
    { instanceId: "a2l03-sk-rail-l", defId: "enemy_momentum_straight", x: 1, y: 2, rotation: 0 },
    { instanceId: "a2l03-sk-cannon", defId: "enemy_cannon", x: 1, y: 3, rotation: 0 },
    { instanceId: "a2l03-sk-bend", defId: "enemy_momentum_elbow", x: 0, y: 1, rotation: 1, flipped: true },
    { instanceId: "a2l03-sk-rail-skim", defId: "enemy_momentum_straight", x: 0, y: 2, rotation: 0 },
    { instanceId: "a2l03-sk-barrier-l", defId: "enemy_barrier", x: 0, y: 3, rotation: 0 },
    // Right line, swapped jobs: main 2 → rail → ⛨ 3 (≡ 1); the bare skimmed 1 → Elbow → Pipe → 1-chip (≡ 2).
    { instanceId: "a2l03-sk-core-r", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "a2l03-sk-skim-r", defId: "enemy_skim_pipe", x: 3, y: 1, rotation: 0 },
    { instanceId: "a2l03-sk-rail-r", defId: "enemy_momentum_straight", x: 3, y: 2, rotation: 0 },
    { instanceId: "a2l03-sk-barrier-r", defId: "enemy_barrier", x: 3, y: 3, rotation: 0 },
    { instanceId: "a2l03-sk-elbow", defId: "enemy_elbow", x: 2, y: 1, rotation: 1, flipped: true },
    { instanceId: "a2l03-sk-pipe", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "a2l03-sk-chip-cannon", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
