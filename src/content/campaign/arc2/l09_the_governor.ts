import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 09 — THE GOVERNOR ☠ (Boss, Open, L 6×5, ~28–34 ticks).
 *
 * Aha: "Read which Arc 2 lever each phase demands, snap together a reactor with `Flywheel Base`,
 * and protect your engine against a piercing full-column `Cryo Rail`!"
 *
 * Friendly opening (like Arc 1's Foreman): two UNLOCKED Heavy Core seeds already sit on the board,
 * so turn 1 is spent building, not buying. 5 mana per turn, no core in the Bin.
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .     ▼     .     .     .      ▼ = column 2: the Governor's Cryo Rail is mounted
 *   y1..3  .     .     ▼     .     .     .          over it from turn 1 (dormant until the Jam)
 *   y=4   HVY    .    HVY    .     .     .      HVY (0,4) = guard seed, HVY (2,4) = reactor seed
 *
 * Both seeds fire on ticks 3, 6, 9… The reactor seed sits IN the Cryo column — the level's first
 * architectural decision: armor in, or route around.
 *
 * Rival — *The Governor* (flows South, front row y=4), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .   (PLS)    .   (HVY)   .      (…) = bolted on by a scripted shift
 *   y=1   HVY    .   SPUR     .   SPUR  (HVY)    HVY = enemy_heavy_emitter, PLS = enemy_emitter
 *   y=2   MOM    .   SPUR     .   SPUR   MOM     SPUR = enemy_rail_spur, MOM = enemy_momentum_straight
 *   y=3    ║     .     ║      .     ║     ║      ║ = enemy_conduit
 *   y=4   DMG    .    SLW     .    SHD   DMG*    SLW = enemy_cryo (piercing), SHD = enemy_barrier
 *                                                DMG* = the East swarm cannon, swung off-lane T13–T31
 *
 * PHASE 1 — SWARM (from turn 1, East core bolted on turn 2): two Heavy lanes through a Momentum
 *   Rail hit 4 on ticks ≡ 1 (mod 3) from tick 4 and 4 on ticks ≡ 2 from tick 5. Three grace ticks,
 *   then a hit on two beats out of three against only 28 HP: the opening is a hard shield check.
 *   A cheap guard (guard seed → Aegis Clamp, a 3-shield on ticks ≡ 1) is mandatory — every
 *   zero-shield line, however fast its engine, dies on tick 13 (seven unshielded 4-hits), before
 *   its volleys add up: even a twin-Heavy Combiner streak (36s on ticks 12, 13, 15, 16…) only
 *   lands two of them.
 * PHASE 2 — WALL (turn 7): a Heavy Core bolts onto the idle Rail Spur barrier lane — a 6-shield on
 *   ticks 11, 14, 17… (≡ 2, the beat a natural 4-tile Heavy momentum snake lands on). It eats a
 *   third of a reactor's machine-gun fire, but every unscaled Heavy line loses to it.
 * PHASE 3 — JAM (turn 13), PERMANENT: a core bolts onto the dormant Cryo lane above column 2, and
 *   the Governor swings its East swarm cannon off-lane (rotated, never removed) to feed it. From
 *   tick 17 a 5-orb (2-tick freeze) fires every other tick: a piercing beam that freezes EVERY
 *   occupied tile of the player's column 2, front to back, until it hits Armor (`spacer`). Only the
 *   West swarm lane keeps hitting — room to read a freeze and recover from it.
 * PHASE 4 — OVERDRIVE (turn 34): the East swarm cannon swings back on-lane (4-hits on ticks ≡ 2
 *   again from tick 35). A soft enrage: frozen, unprotected or unscaled engines that are still
 *   grinding die by tick 37 instead of crawling past tick 50. Nothing is ever removed.
 *
 * Answers (all verified in the tests, across build orders and 1-turn hesitations):
 *   1. ARMOR IN — Armored Runaway Reactor on the reactor seed: Flywheel Base (2,3), Overclock Arm
 *      (2,2) — its Armor counterweight lands on (2,1), fronting column 2 — exit Momentum Bend (4,3)
 *      (F + rotate) → Rail Spur → Rail Cannon (4,0). The beam stops on the spacer; the multiplier,
 *      Combiner and core behind it never freeze. Wins on tick 28 at 7 HP.
 *   2. ROUTE AROUND — Heavy Gear-Ratio Ring: move the reactor seed to (3,4), Flywheel Base (3,3) +
 *      two Momentum Bends, exit Bend (5,3) → Rail Spur → Rail Cannon (5,0); column 2 stays empty
 *      (the beam misses). Wins on tick 29 at 7 HP.
 *   3. ADAPT — build the ring straight on the seed in column 2 and, once the Jam is bolted on, drop
 *      the Overclock Arm at (2,1) so its Armor sits at (2,0): one edit. Turns 13–17 win on tick 29
 *      at 7 HP; even right after the first freeze (turns 18–19) it recovers to win on tick 34 at 5.
 * Passive play, every zero-shield race (static Momentum → Overclock Arm lines, Skim splits, manual
 * Overclock valves, Bend ping-pong, twin-Heavy Combiner streaks — staggered or merged), the same reactors with column 2 unarmored, a 1-mana junk pipe
 * "decoy" in front of column 2 (the beam pierces straight through it) and unscaled Heavy momentum
 * lines (which beat a Wall-less Governor) all lose.
 *
 * Bin scalpel: no loose Momentum Rail and only three Momentum Bends + one Rail Spur, so a long
 * reactor-free momentum snake cannot fit outside column 2.
 */

const SWARM = "The Governor bolts on its East Heavy Core — the swarm now hits on two beats out of three!";
const WALL = "Phase 2 — the Wall: a Heavy Core feeds the Rail Spur barrier — a 6-shield on every third beat (ticks 11, 14, 17…)!";
const JAM =
  "Phase 3 — the Jam: the Governor swings its East gun away to power the Cryo Rail over your column 2, for good — a piercing beam freezes every tile down column 2 until it hits Armor!";
const OVERDRIVE = "Phase 4 — Overdrive: the East swarm cannon swings back onto you — finish the Governor before the swarm finishes you!";

const swarm: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "gv-swarm-e-core", defId: "enemy_heavy_emitter", x: 5, y: 1, rotation: 0 } },
];

const wall: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "gv-wall-core", defId: "enemy_heavy_emitter", x: 4, y: 0, rotation: 0 } },
];

const jam: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "gv-cryo-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 } },
];

/** The East swarm cannon swung off its lane (it no longer takes the conduit's southbound orbs) — and back. */
const jamSwing: ScriptedEnemyAction[] = [{ type: "rotate_piece", instanceId: "gv-swarm-e-cannon", rotation: 1 }];
const overdrive: ScriptedEnemyAction[] = [{ type: "rotate_piece", instanceId: "gv-swarm-e-cannon", rotation: 0 }];

export const THE_GOVERNOR_SWARM_TURN = 2;
export const THE_GOVERNOR_WALL_TURN = 7;
export const THE_GOVERNOR_JAM_TURN = 13;
export const THE_GOVERNOR_OVERDRIVE_TURN = 34;
/** Player column the Governor's piercing Cryo Rail is mounted over (rival column 2 faces player column 2). */
export const THE_GOVERNOR_CRYO_COLUMN = 2;

export const THE_GOVERNOR: EncounterDefinition = {
  id: "arc2-09-the-governor",
  name: "The Governor",
  subtitle: "Tame the overdrive",
  difficulty: 5,
  arcId: "arc-2",
  levelIndex: 9,
  levelKind: "boss",
  hints: [
    "Zero-shield greed dies on tick 13 to the 4-hit Swarm — guard your left Heavy Core early with an Aegis Clamp. Also look across the gap: the dormant Cryo Rail is lined up with your third column (right over your second Heavy Core), and from turn 13 its piercing beam freezes every tile down that column until it hits Armor.",
    "Snap a Flywheel Base under either an Overclock Arm or two Momentum Bends for a Heavy reactor that fires every tick through the Turn-7 Wall. Beat Phase 3's piercing Cryo one of two ways: (A) Armor In — put the Overclock Arm's Armor counterweight at the front of column 3 so it blocks the whole frost beam; or (B) Route Around — move your second Heavy Core one column right and build safely outside column 3.",
    "Armored Runaway: put an Aegis Clamp directly above your left Heavy Core. On your column-3 Heavy Core, stack Flywheel Base directly above it and Overclock Arm directly above that (default orientation — its Armor counterweight lands in column 3, shielding the whole reactor!). Off the Flywheel Base's right output, place a Momentum Bend (flipped with F and rotated once CW so it turns West → North) → Rail Spur straight North → Rail Cannon at the top — wins on tick 28.",
  ],
  description:
    "The Governor swarms you with 4-hits on two beats out of three from tick 4 — guard them with your second Heavy Core, or die by tick 13. Turn 7 it raises a 6-shield Wall on every third beat; turn 13 it swings its East gun away to power the Cryo Rail over your column 2, for good: from tick 17 a piercing beam freezes every tile down column 2 until it hits Armor. Snap a Flywheel Base under an Overclock Arm or two Momentum Bends for a reactor that fires every tick — build it outside column 2, or park the Arm's Armor counterweight at the front of it — and finish the job before the East gun swings back on turn 34.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 28,
  enemyMaxHp: 105,
  playerMaxMana: 5,
  playerStarterPieces: [
    { instanceId: "gv-seed-heavy", defId: "heavy_core", x: 2, y: 4, rotation: 0 },
    { instanceId: "gv-seed-guard", defId: "heavy_core", x: 0, y: 4, rotation: 0 },
  ],
  playerTrayDefIds: [
    "flywheel_base",
    "overclock_arm",
    "momentum_elbow",
    "momentum_elbow",
    "momentum_elbow",
    "momentum_bar",
    "skim_pipe",
    "splitter_wedge",
    "combiner",
    "rail_cannon",
    "rail_cannon",
    "aegis_clamp",
    "aegis_clamp",
    "straight_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Swarm, West lane — live from tick 1: 3 → Momentum Rail → 4-hits on ticks 4, 7, 10…
    { instanceId: "gv-swarm-w-core", defId: "enemy_heavy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "gv-swarm-w-rail", defId: "enemy_momentum_straight", x: 0, y: 2, rotation: 0 },
    { instanceId: "gv-swarm-w-pipe", defId: "enemy_conduit", x: 0, y: 3, rotation: 0 },
    { instanceId: "gv-swarm-w-cannon", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
    // Swarm, East lane — its Heavy Core is bolted on turn 2: 4-hits on ticks 5, 8, 11; its cannon is
    // swung off-lane on turn 13 and back on turn 34 (4-hits again on ticks 35, 38, 41…).
    { instanceId: "gv-swarm-e-rail", defId: "enemy_momentum_straight", x: 5, y: 2, rotation: 0 },
    { instanceId: "gv-swarm-e-pipe", defId: "enemy_conduit", x: 5, y: 3, rotation: 0 },
    { instanceId: "gv-swarm-e-cannon", defId: "enemy_cannon", x: 5, y: 4, rotation: 0 },
    // Wall — idle Rail Spur barrier lane; its Heavy Core arrives in Phase 2: 6-shields on ticks 11, 14, 17…
    { instanceId: "gv-wall-spur", defId: "enemy_rail_spur", x: 4, y: 1, rotation: 0 },
    { instanceId: "gv-wall-pipe", defId: "enemy_conduit", x: 4, y: 3, rotation: 0 },
    { instanceId: "gv-wall-barrier", defId: "enemy_barrier", x: 4, y: 4, rotation: 0 },
    // Jam — the piercing Cryo Rail, mounted over column 2 from turn 1 (dormant until Phase 3):
    // 2 → Rail Spur → 5 (a 2-tick freeze) on ticks 17, 19, 21…
    { instanceId: "gv-cryo-spur", defId: "enemy_rail_spur", x: 2, y: 1, rotation: 0 },
    { instanceId: "gv-cryo-pipe", defId: "enemy_conduit", x: 2, y: 3, rotation: 0 },
    { instanceId: "gv-cryo", defId: "enemy_cryo", x: 2, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    ...swarm.map((action) => ({ turn: THE_GOVERNOR_SWARM_TURN, announcement: SWARM, action })),
    ...wall.map((action) => ({ turn: THE_GOVERNOR_WALL_TURN, announcement: WALL, action })),
    ...jam.map((action) => ({ turn: THE_GOVERNOR_JAM_TURN, announcement: JAM, action })),
    ...jamSwing.map((action) => ({ turn: THE_GOVERNOR_JAM_TURN, announcement: JAM, action })),
    ...overdrive.map((action) => ({ turn: THE_GOVERNOR_OVERDRIVE_TURN, announcement: OVERDRIVE, action })),
  ],
};
