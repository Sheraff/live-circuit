import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 10 — THE FOREMAN ☠ (Boss, Open, L 6×5, ~27–30 ticks).
 *
 * Aha: "I can read a complex rival contraption, build my own full Arc 1 engine, and outplay
 * mid-fight shifts live!"
 *
 * Open boss: empty player board (two front-centre pylons split it into a West and an East wing),
 * 4 mana per turn and the full Arc 1 toolkit in the Bin — including the last three welds,
 * `Twin Bus` (2 every 3 ticks; warms up like any core, so reseating it never speeds it up),
 * `Boost Elbow` (re-aim it with `F`) and `Split Guard`.
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .    ███   ███    .     .      ███ = pylons (2,0) & (3,0)
 *   y1..4  .     .     .     .     .     .
 *
 * Rival — *The Foreman* (flows South, front row y=4), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .     .    HVY    .     .      HVY = enemy_heavy_emitter (3 every 3, from tick 1)
 *   y=1    .    EMT    .     ║     .     .      EMT = enemy_emitter (2 every 2, from tick 1)
 *   y=2   SHD   ALT   SHD   SPL    .     .      ALT+SHD(x=0) = enemy_t_shield (Shield Switch)
 *   y=3    .     ║     .     ║     .     .      SPL+SHD(x=2) = enemy_split_guard (Split Guard)
 *   y=4    .    DMG    .    DMG    .     .      ║ = enemy_conduit, DMG = enemy_cannon
 *
 * PHASE 1 (ticks 1–6) — clean rhythmic pressure, 3 grace ticks:
 *   West wing (Shield Switch): hits 2 on ticks 4, 8, 12…; shields 2 on ticks 5, 9, 13…
 *   East wing (Split Guard):   shields 2 on ticks 4, 7, 10…; hits 2 on ticks 5, 8, 11…
 *
 * PHASE 2 (turn 7) — the Foreman swaps its East feed pipe for a Booster Coil (`enemy_adder`):
 *   every Heavy orb becomes a 5 → Split Guard 3/3. The East barrier now soaks 3 (every tick ≡ 1
 *   mod 3) and East hits for 3 — loose 2-orbs and 3-orbs stop mattering; orb VALUE does.
 *
 * PHASE 3 (turn 10) — the clutch reconfiguration: both wing pipes come out and a real
 *   `enemy_resonator` is bolted across them (wings on x=1 / x=3, core on x=2) with a fresh centre
 *   cannon. Every wing orb still lands, and the core copies it into an EXTRA shot one tick later
 *   in the same beat — East + echo = 6 on every tick ≡ 2 mod 3, and when both wings ring at once
 *   the echo is the sum (2 + 3 = 5). Everything is plain `↓ N` on the Time Spine.
 *   The shift enters the Spine's `+3` window on turn 7 — before a single resonant orb exists.
 *
 * HP 44 vs 58 — tuned so that EVERY zero-shield race dies on tick 20, when the Phase 3 beat lands:
 * the best of them (Heavy → Boost Cannon + Twin Bus → Booster → Boost Elbow → Rail, 11 every 3
 * ticks) leaves the Foreman on 2 HP instead of tying 0–0. You MUST shield the Phase 3 beats.
 * (60+ starves Line 1; a 45th player HP lets the zero-shield race survive tick 20 and win.)
 *
 * Winning machines (all verified in the tests):
 *   1. ROBUST STATIC — Heavy Core → Booster Coil → Split Guard (3 shield + 3 on) → Boost Cannon (5),
 *      plus Twin Bus → Boost Elbow → Rail Cannon (4). Built by turn 5, never touched: the Split
 *      Guard's 3-shield lands on every big East/echo beat. Wins on tick 27 at 5 HP.
 *   2. HAMMER + CLUTCH FLIP — Heavy Core → Booster Coil → Boost Cannon (7) and Twin Bus →
 *      Boost Elbow → Rail Cannon (4), with an Aegis Clamp parked on the other side of the elbow.
 *      Pure offense loses the race on tick 20; ONE `F` on the Boost Elbow swings every Twin Bus
 *      orb into a 4-shield exactly on the 6-damage beats. Flipping by the Spine telegraph (turn
 *      ≤ 7–8) wins on tick 30 at 6 HP; as Phase 3 lands (9–11) a 2-HP photo finish; turns 12–14
 *      win on tick 27 at 4 HP; turn 15+ is too late. The hammer-first build is a turn too slow.
 *   3. SPLITTER BURST + BULWARK — Heavy → Booster (5) → Splitter 3/3 → Rail & Boost Cannon on the
 *      same tick, plus a static Twin Bus → Boost Elbow → Aegis Clamp wing. Wins on tick 30 at 6 HP.
 * Passive play, every 2-piece rush, a fully boosted single 9-damage lane, every zero-shield
 * allocation of the two cores in any build order and Twin Bus reseat spam all lose.
 */

const PHASE_2 = "Phase 2 — the Foreman bolts a Booster Coil into its East wing: 3-shields & 3-hits!";
const PHASE_3 = "Phase 3 — the Foreman rewires both wings through a Resonator: every orb echoes!";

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

export const THE_FOREMAN_PHASE_2_TURN = 7;
export const THE_FOREMAN_PHASE_3_TURN = 10;

export const THE_FOREMAN: EncounterDefinition = {
  id: "arc1-10-the-foreman",
  name: "The Foreman",
  subtitle: "Master the current",
  difficulty: 4,
  arcId: "arc-1",
  levelIndex: 10,
  levelKind: "boss",
  description:
    "The Foreman runs a two-wing machine and rewires it twice mid-fight — watch the Time Spine. Turn 7 a Booster Coil makes its East wing shield and hit for 3; turn 10 a Resonator copies every wing orb into an extra shot. Build an engine that shields on its big beats, or out-hit it and flip your Boost Elbow (F) into an Aegis Clamp when the Resonator lands.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 44,
  enemyMaxHp: 58,
  playerMaxMana: 4,
  playerBlockedCells: [
    { x: 2, y: 0 },
    { x: 3, y: 0 },
  ],
  playerStarterPieces: [],
  playerTrayDefIds: [
    "heavy_core",
    "twin_bus",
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
    // East wing — warming up (Heavy Core → Split Guard).
    { instanceId: "fm-e-core", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "fm-e-feed", defId: "enemy_conduit", x: 3, y: 1, rotation: 0 },
    { instanceId: "fm-e-guard", defId: "enemy_split_guard", x: 3, y: 2, rotation: 0 },
    { instanceId: "fm-e-pipe", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
    { instanceId: "fm-e-cannon", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    ...phase2.map((action) => ({ turn: THE_FOREMAN_PHASE_2_TURN, announcement: PHASE_2, action })),
    ...phase3.map((action) => ({ turn: THE_FOREMAN_PHASE_3_TURN, announcement: PHASE_3, action })),
  ],
};
