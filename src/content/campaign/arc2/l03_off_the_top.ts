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
 * Rival — *The Split-Beat* (static, flows South, y=3 = front row), all real Arc 1 `rivalTwin`
 * hardware (NO Skim Pipe on its board: the player discovers the Skim on their own). Three Heavies:
 * two piped straight down onto the beat, one forked twice to make the off-beat.
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    HVY    ·    HVY   HVY     Off-beat fork: HVY → SPL (3 → 2 & 2, one tile sideways = a tick
 *   y=1   ELB ◀ SPL ▶ SPL   PIPE  PIPE      late). West 2 → Elbow → Booster (+2) → SHD: ⛨ 4 on ticks 5, 8,
 *   y=2   BST    .   PIPE   PIPE  PIPE      11. East 2 → a second SPL (2 → 1 & 1): the South 1 → Pipe →
 *   y=3   SHD    .    DMG   DMG   SHD       DMG: a 1-chip on ticks 5, 8, 11 (the North 1 spills at ·).
 *                                         On-beat columns: HVY → Pipe → Pipe → DMG / SHD: a 3-hit behind
 *                                           ⛨ 3 on ticks 4, 7, 10, 13 …
 *
 * The Split-Beat guards AND strikes on the same beat (≡ 1 mod 3: a 3-hit behind ⛨ 3), then guards and
 * chips one tick later (≡ 2: a 1-chip behind ⛨ 4). Its only open window is ≡ 0 (ticks 6, 9, 12): the
 * tick right BEFORE each strike. Its fork is the lesson's foil: a Splitter halves the Heavy (and its
 * 1 needs a second Splitter), so its off-beat can only guard through a Booster and chip for 1.
 *
 * Intended (The Split-Beat 9 HP, you 7 HP): Skim Pipe RIGHT on the core (skim first, so it never breaks a
 * streak), the main 2 rides ONE rail into the Rail Cannon, the skimmed 1 rides TWO momentum tiles into
 * the Aegis Clamp:
 *
 *        x=0   x=1   x=2   x=3   x=4             (any of 6 layouts: the skim branch East or West —
 *   y=0    .     .    DMG    .     .              flip the Skim Pipe — and the Bend turning North
 *   y=1    .     .    MOM    .     .              or South, or leading the chain)
 *   y=2    .     .    SKM ═▶ MOM ═▶ MBN
 *   y=3    .     .    HVY    .    SHD
 *
 *   main   2 → 3 lands on ticks 6, 9, 12 (the open window): 3 + 3 + 3 = 9 → The Split-Beat falls on tick 12.
 *   skim   1 → 2 → 4 lands on ticks 7, 10 WITH the 3-hit and eats all of it.
 *   You take the tick-4 hit (the rig isn't live yet) and three 1-chips → you finish on 1 HP.
 *
 * Why everything else loses (all verified in the test file):
 *   - Swapped jobs (the 2 rides 2 rails into a ⛨ 5, the 1 rides 1 rail into a 2-hit): blocks every
 *     strike but deals 2 per beat — The Split-Beat is on 3 HP when its chips finish you on tick 14.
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
    "Watch the rival's rhythm: a 3-hit behind ⛨ 3, then a 1-chip behind ⛨ 4 one tick later, then one tick wide open. Your single Heavy Core must hit that open tick AND shield the 3-hit right after it — one orb can't be in two places, so make two orbs.",
    "Peel a 1 off your Heavy's 3 with the Skim Pipe BEFORE any rail (3 → 2 + 1): the 2 rides one Momentum Rail into the Rail Cannon (2 → 3) on the open beat, and the little 1 rides two momentum tiles into your Aegis Clamp (1 → 2 → 4) just in time to eat the 3-hit.",
    "Place the Skim Pipe directly above your Heavy Core, a Momentum Rail above it, and the Rail Cannon at the top. Off the Skim Pipe's side port, chain your second Momentum Rail and the Momentum Bend into the Aegis Clamp — skip the plain Straight Pipe.",
  ],
  description:
    "The Split-Beat strikes for 3 behind a ⛨ 3, then chips for 1 behind a ⛨ 4 one tick later. Its only open window is the tick right before each strike. With one Heavy Core you must land 3 in that window AND have a shield up for the 3-hit a tick later. Momentum doesn't care how small an orb is: a tiny one gets the same ride.",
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
    // Off-beat fork (≡ 2): Heavy 3 → Splitter → 2 & 2. West 2 → Elbow → Booster (+2) → ⛨ 4;
    // East 2 → second Splitter → 1 & 1: the South 1 → Pipe → 1-chip (the North 1 spills off the top).
    { instanceId: "a2l03-sb-core-fork", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a2l03-sb-split", defId: "enemy_splitter", x: 1, y: 1, rotation: 0 },
    { instanceId: "a2l03-sb-elbow", defId: "enemy_elbow", x: 0, y: 1, rotation: 1, flipped: true },
    { instanceId: "a2l03-sb-booster", defId: "enemy_adder", x: 0, y: 2, rotation: 0 },
    { instanceId: "a2l03-sb-barrier-off", defId: "enemy_barrier", x: 0, y: 3, rotation: 0 },
    { instanceId: "a2l03-sb-split-chip", defId: "enemy_splitter", x: 2, y: 1, rotation: 3 },
    { instanceId: "a2l03-sb-pipe-chip", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "a2l03-sb-cannon-chip", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
    // On-beat columns (≡ 1): two Heavies piped straight down — a 3-hit beside a ⛨ 3.
    { instanceId: "a2l03-sb-core-strike", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "a2l03-sb-pipe-strike-1", defId: "enemy_conduit", x: 3, y: 1, rotation: 0 },
    { instanceId: "a2l03-sb-pipe-strike-2", defId: "enemy_conduit", x: 3, y: 2, rotation: 0 },
    { instanceId: "a2l03-sb-cannon", defId: "enemy_cannon", x: 3, y: 3, rotation: 0 },
    { instanceId: "a2l03-sb-core-guard", defId: "enemy_heavy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a2l03-sb-pipe-guard-1", defId: "enemy_conduit", x: 4, y: 1, rotation: 0 },
    { instanceId: "a2l03-sb-pipe-guard-2", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "a2l03-sb-barrier", defId: "enemy_barrier", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
