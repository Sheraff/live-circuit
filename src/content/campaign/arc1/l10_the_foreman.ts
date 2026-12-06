import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 10 — THE FOREMAN ☠ (Boss, Open, L 6×5, ~25–33 ticks).
 *
 * Aha: "I can read a complex rival contraption, build my own full Arc 1 engine, and outplay
 * mid-fight shifts live!"
 *
 * Open boss with a friendly opening: two UNLOCKED starter Heavy Cores (3 every 3 ticks, warming up
 * like any core) already sit on the board — mirroring the Foreman's own twin Heavy Cores — so turn
 * 1 is spent building on them, not buying them. 4 mana per turn and a curated 8-card Arc 1 Bin —
 * including the last two welds `Boost Elbow` (re-aim it with `F`) and `Split Guard` (every-other-
 * beat parts `t_regulator` and `alternator_gate` are trimmed as strictly dominated against the
 * Foreman's every-beat storm).
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .    ███   ███    .     .      ███ = pylons (2,0) & (3,0)
 *   y1..3  .     .     .     .     .     .
 *   y=4    .    HVY    .    HVY    .     .      HVY = Heavy Core (both unlocked)
 *
 * Both seeds fire on ticks 3, 6, 9… so a natural 3-tile shield lane built on either (Split Guard,
 * or Boost Elbow → Aegis Clamp) raises its shield on ticks 6, 9, 12… — THE BEAT (tick ≡ 0 mod 3).
 *
 * Rival — *The Foreman* (flows South, front row y=4), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .    HVY    .    HVY    .     .      HVY = enemy_heavy_emitter (East bolted T2, West T5)
 *   y=1    .     ║     .     ║     .     .      ║ = enemy_conduit
 *   y=2   SHD   ALT   SHD   ALT    .     .      ALT+SHD = enemy_t_shield (Shield Switch, clamp West)
 *   y=3    .    WNG   RES   WNG    .     .      T10: both wing pipes out → ONE enemy_resonator
 *   y=4    .    DMG   DMG   DMG    .     .      (core (2,3), wings (1,3) & (3,3)) + centre cannon (2,4)
 *
 * Two Shield-Switch wings, each fed by a Heavy Core: every other orb drops to its cannon, the rest
 * go into its clamp. The wings are spun up three ticks apart, so they TAKE TURNS on the beat — every
 * single rival hit lands on a tick ≡ 0 (mod 3), exactly when the player's seed shields land, and
 * every rival shield goes up between beats (tick ≡ 2).
 *
 * SPIN-UP (turn 2) — the Foreman bolts its East Heavy Core on (fires on ticks 2, 5, 8…):
 *   East wing hits 3 on ticks 6, 12, 18…; shields 3 on ticks 8, 14, 20… (5 grace ticks).
 * PHASE 2 (turn 5) — the West wing joins with its own Heavy Core (fires on ticks 5, 8, 11…):
 *   West wing hits 3 on ticks 9, 15, 21…; shields 3 on ticks 11, 17, 23…
 *   Now there is a rival hit on EVERY beat.
 * PHASE 3 (turn 10) — THE RESONANCE STORM, PERMANENT: both wing pipes (1,3) and (3,3) come out
 *   (both empty on that turn) and ONE real `enemy_resonator` is bolted across them — its wings ARE
 *   the two lanes, its core sits between them at (2,3) over a fresh centre cannon at (2,4). Every
 *   orb from EITHER wing passes a Resonator wing: the core echoes it on the very tick it passes, so
 *   wing hit and echo land TOGETHER on the next beat — 3 + 3 = 6 on ticks 12, 15, 18, 21… (East,
 *   West, East, West…). No idle wing, no pity: every single rival orb doubles. It never leaves.
 * Every shift is plain `↓ N` / script text on the Time Spine, three turns ahead.
 *
 * HP 24 vs 70 — unshielded, the Foreman deals 3 + 3 + 6 + 6 + 6 = 24 by tick 18: EXACTLY your HP.
 * The storm's 6 comes as one blockable volley: ONE seed shield on the beat covers wing hit and echo
 * alike — a 3-shield (Split Guard) halves it to 3, a 5-shield (Boost Elbow → Aegis Clamp) cuts it
 * to 1. No zero-shield machine can deal more than 5 × 12 = 60 statically (or 63 via rotating a
 * shared Boost Cannon between both cores) by tick 18, and even blocking tick 6 before flipping into
 * pure offense only deals 67 by tick 21, so you MUST shield the storm itself.
 *
 * Winning machines (all verified in the tests, every build order AND every 1-turn delay):
 *   1. SPLIT GUARD MACHINE — West Heavy → Booster Coil → Split Guard (3 shield + 3 on) → Boost
 *      Cannon (5), plus East Heavy → Boost Elbow → Rail Cannon (5). Wins on tick 25 at 9 HP.
 *   2. HAMMER + CLUTCH FLIP — West Heavy → Booster → Boost Cannon (7) and East Heavy → Boost Elbow
 *      → Rail Cannon (5), with an Aegis Clamp parked on the other side of the elbow. Pure offense
 *      dies on tick 18; ONE `F` on the Boost Elbow swings every East Heavy orb into a 5-shield on
 *      the beat. Flipping by the Spine telegraph (turn 7) wins on tick 33 at 13 HP; turns 4–12 all
 *      finish at 11–16 HP, turns 13–15 finish at 7 HP, and even a last-gasp turn 16–18 flip
 *      survives on tick 27 at 2 HP.
 *   3. SPLITTER BURST + BULWARK — West Heavy → Booster (5) → Splitter 3/3 → Rail & Boost Cannon on
 *      the same tick, plus a static East Heavy → Boost Elbow → Aegis Clamp (5-shield) wing. Wins on
 *      tick 31 at 17 HP.
 *   (Also: the hammer with a STATIC bulwark, tick 33 at 16 HP.)
 * Passive play, every 1-piece-per-seed rush, a fully boosted single 9-damage lane, every
 * zero-shield allocation of the boost parts across the two seeds (in any build order, seeds in place
 * or swapped) and Heavy Core reseat spam all lose.
 */

const SPIN_UP = "The Foreman bolts on its East Heavy Core — its Shield Switch starts swinging!";
const PHASE_2 = "Phase 2 — the West wing joins with its own Heavy Core: now a hit lands on every beat!";
const PHASE_3 =
  "Phase 3 — the Resonance Storm: one Resonator bolted across BOTH wings — every orb echoes, 6 on every beat, for good!";

const spinUp: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "fm-e-core", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 } },
];

const phase2: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "fm-w-core", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 } },
];

const phase3: ScriptedEnemyAction[] = [
  { type: "remove_piece", instanceId: "fm-w-pipe" },
  { type: "remove_piece", instanceId: "fm-e-pipe" },
  { type: "place_piece", piece: { instanceId: "fm-resonator", defId: "enemy_resonator", x: 2, y: 3, rotation: 0 } },
  { type: "place_piece", piece: { instanceId: "fm-res-cannon", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 } },
];

export const THE_FOREMAN_SPIN_UP_TURN = 2;
export const THE_FOREMAN_PHASE_2_TURN = 5;
export const THE_FOREMAN_PHASE_3_TURN = 10;

export const THE_FOREMAN: EncounterDefinition = {
  id: "arc1-10-the-foreman",
  name: "The Foreman",
  subtitle: "Master the current",
  difficulty: 4,
  arcId: "arc-1",
  levelIndex: 10,
  levelKind: "boss",
  hints: [
    "Every Foreman hit lands on the beat — ticks 6, 9, 12… On turn 10 a permanent Resonator bolts across BOTH of its lanes and echoes every orb: 6 damage on every single beat. Unshielded, 3 + 3 + 6 + 6 + 6 = 24 kills you on tick 18 — you must shield the beat.",
    "Both of your starting Heavy Cores fire on that same beat, and each wing hit and its echo land together, so ONE shield on the beat blocks both: a 3-shield (Split Guard) halves the 6, a boosted 5-shield (Boost Elbow → Aegis Clamp) cuts it to 1. Split Guard wins faster; a boosted clamp is safer but slower. Boost before splitting: Heavy 3 + 2 = 5, and a Split Guard turns that into a 3-shield plus a 3 that keeps on going.",
    "On your West Heavy Core, stack Booster Coil → Split Guard → Boost Cannon straight up; on your East Heavy Core, place the Boost Elbow directly on top and a Rail Cannon above the elbow's right end. Rather race? Run West Heavy → Booster → Boost Cannon, park an Aegis Clamp where the East Boost Elbow points when mirrored, and press F on the elbow when the Spine shows the storm (around turn 7).",
  ],
  description:
    "The Foreman runs two Shield-Switch wings that take turns hitting you on the beat (ticks 6, 9, 12…) — watch the Time Spine. You start with two Heavy Cores already on the board. Turn 5 the West wing joins; turn 10 a Resonator bolts across BOTH wings for good and echoes every orb into an extra shot — 6 on every beat. Your Heavy Cores' shields land on that same beat, and one shield covers a hit and its echo: shield it (Split Guard, a bulwark clamp, or flip your Boost Elbow (F) into an Aegis Clamp) and outlast the storm — pure offense dies on tick 18.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 24,
  enemyMaxHp: 70,
  playerMaxMana: 4,
  playerBlockedCells: [
    { x: 2, y: 0 },
    { x: 3, y: 0 },
  ],
  playerStarterPieces: [
    { instanceId: "fm-seed-west", defId: "heavy_core", x: 1, y: 4, rotation: 0 },
    { instanceId: "fm-seed-east", defId: "heavy_core", x: 3, y: 4, rotation: 0 },
  ],
  playerTrayDefIds: [
    "booster_coil",
    "splitter_wedge",
    "split_guard",
    "boost_cannon",
    "boost_elbow",
    "elbow_pipe",
    "rail_cannon",
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // West wing — Shield Switch; its Heavy Core is bolted on in Phase 2 (turn 5).
    { instanceId: "fm-w-feed", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "fm-w-switch", defId: "enemy_t_shield", x: 1, y: 2, rotation: 0 },
    // Both wing pipes make way for the Resonator's wings in Phase 3 (turn 10).
    { instanceId: "fm-w-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
    { instanceId: "fm-w-cannon", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 },
    // East wing — Shield Switch; its Heavy Core is bolted on at the spin-up (turn 2).
    { instanceId: "fm-e-feed", defId: "enemy_conduit", x: 3, y: 1, rotation: 0 },
    { instanceId: "fm-e-switch", defId: "enemy_t_shield", x: 3, y: 2, rotation: 0 },
    { instanceId: "fm-e-pipe", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
    { instanceId: "fm-e-cannon", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    ...spinUp.map((action) => ({ turn: THE_FOREMAN_SPIN_UP_TURN, announcement: SPIN_UP, action })),
    ...phase2.map((action) => ({ turn: THE_FOREMAN_PHASE_2_TURN, announcement: PHASE_2, action })),
    ...phase3.map((action) => ({ turn: THE_FOREMAN_PHASE_3_TURN, announcement: PHASE_3, action })),
  ],
};
