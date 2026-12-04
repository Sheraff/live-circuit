import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 10 — THE FOREMAN ☠ (Boss, Open, L 6×5, ~22–28 ticks).
 *
 * Aha: "I can read a complex rival contraption, build my own full Arc 1 engine, and outplay
 * mid-fight shifts live!"
 *
 * Open boss with a friendly opening: two UNLOCKED starter cores already sit on the board — a
 * Heavy Core (3 every 3 ticks) and a Twin Bus (2 every 3 ticks, warming up like any core) — so
 * turn 1 is spent building on them, not buying them. 4 mana per turn and the rest of the Arc 1
 * toolkit in the Bin, including the last two welds, `Boost Elbow` (re-aim it with `F`) and
 * `Split Guard`.
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .    ███   ███    .     .      ███ = pylons (2,0) & (3,0)
 *   y1..3  .     .     .     .     .     .
 *   y=4    .    HVY    .    BUS   BUS    .      HVY = Heavy Core, BUS = Twin Bus (both unlocked)
 *
 * Both seeds fire on ticks 3, 6, 9… so a natural 3-tile lane built on either lands on the
 * Foreman's beat no matter which order (or which turn) the player builds it in.
 *
 * Rival — *The Foreman* (flows South, front row y=4), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .     .    HVY    .     .      HVY = enemy_heavy_emitter (bolted on turn 2)
 *   y=1    .    EMT    .     ║     .     .      EMT = enemy_emitter (2 every 2, from tick 1)
 *   y=2   SHD   ALT   SHD   SPL    .     .      ALT+SHD(x=0) = enemy_t_shield (Shield Switch)
 *   y=3    .     ║     .     ║     .     .      SPL+SHD(x=2) = enemy_split_guard (Split Guard)
 *   y=4    .    DMG    .    DMG    .     .      ║ = enemy_conduit, DMG = enemy_cannon
 *
 * SPIN-UP (turn 2) — the Foreman bolts its East Heavy Core on (it fires on ticks 2, 5, 8…).
 * PHASE 1 (ticks 1–7) — clean rhythmic pressure, 3 grace ticks:
 *   West wing (Shield Switch): hits 2 on ticks 4, 8, 12…; shields 2 on ticks 5, 9, 13…
 *   East wing (Split Guard):   shields 2 on ticks 5, 8, 11…; hits 2 on ticks 6, 9, 12…
 *
 * PHASE 2 (turn 8) — the Foreman swaps its East feed pipe for a Booster Coil (`enemy_adder`):
 *   every Heavy orb becomes a 5 → Split Guard 3/3. The East barrier now soaks 3 (every tick ≡ 2
 *   mod 3) and East hits for 3 — loose 2-orbs and 3-orbs stop mattering; orb VALUE does.
 *
 * PHASE 3 (turn 10) — THE RESONANCE STORM: both wing pipes come out and a real `enemy_resonator`
 *   is bolted across them (wings on x=1 / x=3, core on x=2) with a fresh centre cannon. Every wing
 *   orb still lands AND is copied into an extra shot on the same beat — East + echo = 6 on every
 *   tick ≡ 0 mod 3, and when both wings ring at once the echo is the sum (2 + 3 = 5 → 10 that tick).
 *
 * PHASE 4 (turn 17) — the Resonator overloads and BURNS OUT: the Foreman pulls it (and its cannon)
 *   and patches plain pipes back into both wings. Survive the storm and the Foreman is exposed.
 *   Every shift is plain `↓ N` / script text on the Time Spine, three turns ahead.
 *
 * HP 28 vs 48 — tuned so that EVERY zero-shield race dies inside the storm: the best of them
 * (Heavy → Booster → Boost Cannon + Bus → Boost Elbow → Rail, 11 on every beat) dies on tick 16
 * with the Foreman on 6 HP. You MUST shield the storm's beats — and a seed lane that does wins
 * with room to spare.
 *
 * Winning machines (all verified in the tests, every build order AND every 1-turn delay):
 *   1. SPLIT GUARD MACHINE — Heavy → Booster Coil → Split Guard (3 shield + 3 on) → Boost Cannon
 *      (5), plus Twin Bus → Boost Elbow → Rail Cannon (4). Wins on tick 22 at 8 HP.
 *   2. HAMMER + CLUTCH FLIP — Heavy → Booster → Boost Cannon (7) and Twin Bus → Boost Elbow → Rail
 *      Cannon (4), with an Aegis Clamp parked on the other side of the elbow. Pure offense dies in
 *      the storm; ONE `F` on the Boost Elbow swings every Twin Bus orb into a 4-shield on the beat.
 *      Flipping by the Spine telegraph (turn 7) wins on tick 24 at 7 HP; any flip up to turn 15
 *      still wins; turn 16+ is too late.
 *   3. SPLITTER BURST + BULWARK — Heavy → Booster (5) → Splitter 3/3 → Rail & Boost Cannon on the
 *      same tick, plus a static Twin Bus → Boost Elbow → Aegis Clamp wing. Wins on tick 25 at 9 HP.
 *   (Also: the hammer with a STATIC bulwark, tick 27 at 9 HP; the Split Guard lane with a Twin Bus
 *   Shield Switch wing, ticks 28–31.)
 * Passive play, every 1-piece-per-seed rush, a fully boosted single 9-damage lane, every
 * zero-shield allocation of the boost parts across the two seeds (in any build order, seeds in place
 * or swapped) and Twin Bus reseat spam all lose.
 */

const SPIN_UP = "The Foreman bolts on its East Heavy Core and spins it up!";
const PHASE_2 = "Phase 2 — the Foreman bolts a Booster Coil into its East wing: 3-shields & 3-hits!";
const PHASE_3 = "Phase 3 — the Resonance Storm: both wings rewired through a Resonator — every orb echoes!";
const PHASE_4 = "Phase 4 — the Resonator overloads and burns out: the Foreman is exposed!";

const spinUp: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "fm-e-core", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 } },
];

const phase2: ScriptedEnemyAction[] = [
  { type: "remove_piece", instanceId: "fm-e-feed" },
  { type: "place_piece", piece: { instanceId: "fm-e-boost", defId: "enemy_adder", x: 3, y: 1, rotation: 0 } },
];

const phase3: ScriptedEnemyAction[] = [
  { type: "remove_piece", instanceId: "fm-w-pipe" },
  { type: "remove_piece", instanceId: "fm-e-pipe" },
  { type: "place_piece", piece: { instanceId: "fm-resonator", defId: "enemy_resonator", x: 2, y: 3, rotation: 0 } },
  { type: "place_piece", piece: { instanceId: "fm-res-cannon", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 } },
];

const phase4: ScriptedEnemyAction[] = [
  { type: "remove_piece", instanceId: "fm-resonator" },
  { type: "remove_piece", instanceId: "fm-res-cannon" },
  { type: "place_piece", piece: { instanceId: "fm-w-patch", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 } },
  { type: "place_piece", piece: { instanceId: "fm-e-patch", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 } },
];

export const THE_FOREMAN_SPIN_UP_TURN = 2;
export const THE_FOREMAN_PHASE_2_TURN = 8;
export const THE_FOREMAN_PHASE_3_TURN = 10;
export const THE_FOREMAN_PHASE_4_TURN = 17;

export const THE_FOREMAN: EncounterDefinition = {
  id: "arc1-10-the-foreman",
  name: "The Foreman",
  subtitle: "Master the current",
  difficulty: 4,
  arcId: "arc-1",
  levelIndex: 10,
  levelKind: "boss",
  description:
    "The Foreman runs a two-wing machine and rewires it mid-fight — watch the Time Spine. You start with a Heavy Core and a Twin Bus already on the board. Turn 8 a Booster Coil makes its East wing shield and hit for 3; turn 10 a Resonator storm copies every wing orb into an extra shot until it burns out on turn 17. Shield the storm's beats (Split Guard, a bulwark clamp, or flip your Boost Elbow (F) into an Aegis Clamp) and outlast it — pure offense dies in the storm.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 28,
  enemyMaxHp: 48,
  playerMaxMana: 4,
  playerBlockedCells: [
    { x: 2, y: 0 },
    { x: 3, y: 0 },
  ],
  playerStarterPieces: [
    { instanceId: "fm-seed-heavy", defId: "heavy_core", x: 1, y: 4, rotation: 0 },
    { instanceId: "fm-seed-bus", defId: "twin_bus", x: 3, y: 4, rotation: 0 },
  ],
  playerTrayDefIds: [
    "booster_coil",
    "splitter_wedge",
    "split_guard",
    "boost_cannon",
    "boost_elbow",
    "t_regulator",
    "alternator_gate",
    "elbow_pipe",
    "rail_cannon",
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // West wing — attack / shield rhythm (Shield Switch).
    { instanceId: "fm-w-core", defId: "enemy_emitter", x: 1, y: 1, rotation: 0 },
    { instanceId: "fm-w-switch", defId: "enemy_t_shield", x: 1, y: 2, rotation: 0 },
    { instanceId: "fm-w-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
    { instanceId: "fm-w-cannon", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 },
    // East wing — its Heavy Core is bolted on at the spin-up (turn 2) → Split Guard.
    { instanceId: "fm-e-feed", defId: "enemy_conduit", x: 3, y: 1, rotation: 0 },
    { instanceId: "fm-e-guard", defId: "enemy_split_guard", x: 3, y: 2, rotation: 0 },
    { instanceId: "fm-e-pipe", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
    { instanceId: "fm-e-cannon", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    ...spinUp.map((action) => ({ turn: THE_FOREMAN_SPIN_UP_TURN, announcement: SPIN_UP, action })),
    ...phase2.map((action) => ({ turn: THE_FOREMAN_PHASE_2_TURN, announcement: PHASE_2, action })),
    ...phase3.map((action) => ({ turn: THE_FOREMAN_PHASE_3_TURN, announcement: PHASE_3, action })),
    ...phase4.map((action) => ({ turn: THE_FOREMAN_PHASE_4_TURN, announcement: PHASE_4, action })),
  ],
};
