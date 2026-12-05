import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 10 — THE GOVERNOR ☠ (Boss, Open L 7×6, ZERO Cryo, decided between ticks 33 and 46).
 *
 * Aha: "I read which lever each phase wants — Swarm, Wall, Overdrive — and spend my flywheel at the
 * right moment!" Featuring the brand-new 2×2 `Ping-Pong Shuttle` weld (`pingpong_shuttle`).
 *
 * Friendly opening: two UNLOCKED seeds already sit on the board (Pulse Core and Heavy Core), three
 * grace ticks, 4 mana per turn, and the whole Arc 2 synthesis kit in the Bin.
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5   x=6
 *   y=0    .     .     .     .     .     .     .
 *   ...
 *   y=5    .     .     .    PLS    .    HVY    .     PLS (3,5) fires on even ticks from t2,
 *                                                     HVY (5,5) on ticks 3, 6, 9… (≡ 0 mod 3)
 *
 * Rival — *The Governor* (flows South, front row y=5), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5   x=6
 *   y=0    .    HVY    .   (PLS)▶ALT ─▶ SHD  (PLS)    (…) = bolted on by a scripted shift
 *   y=1   ELB◀─SKM   ELB ─▶ ELB  CMB ◀─ ELB  SPUR     SKM/ELB/2×⇄ (0..1, 1..2) = its own Ping-Pong
 *   y=2   2×⇄  2×⇄   ║    [B]   [A]    ║   SPUR       Shuttle (the Swarm); [A]/[B] = the two tracks
 *   y=3   DMG  DMG  ELB ◀─ XOV ◀─ ELB   ║    MOM       of its Shuttle 2×; XOV = Crossover
 *   y=4    .   (PLS) DMG ◀▶VLV ─▶ ═ ─▶ ELB  MOM       VLV = the reactor's valve elbow
 *   y=5    .    MBN ─▶ SPUR SPUR ─▶ MOM ─▶ SHD  SHD    SHD = enemy_barrier (Aegis Clamp)
 *
 * PHASE 1 — SWARM (from turn 1): the Governor's own Heavy-fed `Ping-Pong Shuttle` hits for 4 on
 *   ticks ≡ 1 (mod 3) from t4 and 2 on ticks ≡ 2 from t5, with a gap on every third tick: 2 HP a
 *   tick, so any zero-shield line is dead on tick 22. Its exact answer is the player's own weld:
 *   Heavy Core → one Straight Pipe → Ping-Pong Shuttle → two Aegis Clamps shields 4 on ≡ 1 and 2 on
 *   ≡ 2, blocking every hit from t7 on (the "+1 pipe" is the beat: the compact build without it
 *   shields on the wrong beats and still dies on tick 31).
 * PHASE 2 — WALL (turns 12–13): two INDEPENDENT Pulse Cores bolt onto two idle Momentum lanes
 *   (Pulse → Rail Spur → 2 Momentum Rails, and Pulse → Momentum Bend → Rail Spur → Momentum Rail),
 *   each feeding its own Aegis Clamp: ⛨ 12 on EVERY tick from t17, for good. Ordinary hits bounce.
 *   Turn 13 the Governor also bolts a Pulse Core onto its reactor's metering Alternator Gate, which
 *   sends every other orb into the reactor (one every 4 ticks) and bleeds the rest into a small
 *   2-shield (SHD at (5,0)).
 * PHASE 3 — OVERDRIVE (turn 36): the reactor is a figure-8 — Shuttle 2× track A → Crossover → loop →
 *   track B → Crossover → valve → loop → injector Combiner → track A — so every lap crosses BOTH
 *   tracks of one Shuttle 2× without a single clash (Arc 3's `Crossover`, teased). On turn 36 it
 *   flips the valve elbow onto its cannon: 8-blasts on t36 and t40, a 40-blast on t44, 24 on t48,
 *   then 8 every 4 ticks. The Wall has its own cores, so it never drops.
 *
 * Answers (all verified in the tests, you 40 HP, the Governor 244 HP):
 *   A. ADAPTIVE FLYWHEEL + PING-PONG SHUTTLE — guard the Swarm with the weld on the Heavy Core, and
 *      spin a Combiner + Skim Pipe + Shuttle 2× flywheel on the Pulse Core, with two Momentum Bends
 *      and two Momentum Rails inside its 8-tick loop (trains 36 → 84 → 180 → 372). One flip (`F`)
 *      of the valve elbow empties it through the Wall: any flip on turns 26–40 wins (turn 30: tick
 *      37 at 26 HP); flipping on turn 24 or earlier spends tiny trains (208 dealt), flipping on turn
 *      42 is too late for the tick-44 blast.
 *   B. STATIC ANTICIPATING MACHINE — zero edits after the build: the same guard plus a Pulse
 *      Momentum line (Rail Spur → Rail → Bend → Rail → Bend → Booster Coil → Rail Cannon, 25 every
 *      2 ticks, 13 through the Wall) wins on tick 42 at 18 HP, before the tick-44 blast.
 *   C. SPLIT GUARD OVERDRIVE DUEL — the same flywheel with a Split Guard on the valve exit: flipped
 *      as late as turn 42, its first mega-orb splits on tick 44 — half shield, half attack — and
 *      parries the 40-blast; the next one finishes the Governor on tick 46 (18 HP). The same late
 *      flip into a bare Rail Cannon dies on tick 44.
 * Passive play, every zero-shield line, the misaligned compact guard, and a guard with no value
 * growth (bounced by the Wall, then broken by the Overdrive on tick 44) all lose. So does skimping on
 * the guard: one bare Aegis Clamp on the Heavy Core leaks the Swarm's 2s, and the tick-36 8-blast
 * finishes the Momentum line at 230 dealt (Echo-boosted: 240) — short of 244.
 */

const SPIN_UP =
  "Phase 2 — the Wall's second lane comes alive: ⛨ 12 on EVERY tick from tick 17, fed by its own two cores. The Governor also bolts a feed core onto its figure-8 Crossover reactor — watch it spin up!";
const WALL =
  "Phase 2 — the Wall: the Governor bolts a Pulse Core onto its first idle Momentum lane — a 12-shield every other tick from tick 17 (its second lane fills the gaps next turn).";
const OVERDRIVE =
  "Phase 3 — Overdrive: the Governor flips its reactor valve onto you! 8-blasts on ticks 36 and 40, a 40-blast on tick 44, a 24 on tick 48, then 8s — and the Wall holds, because it has its own cores.";

const wall: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "gv-wall-col-core", defId: "enemy_emitter", x: 6, y: 0, rotation: 0 } },
];
const spinUp: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "gv-wall-row-core", defId: "enemy_emitter", x: 1, y: 4, rotation: 0 } },
  // Faces East, into the reactor's metering Alternator Gate.
  { type: "place_piece", piece: { instanceId: "gv-feed-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 3 } },
];
/** The valve elbow swings from "loop" (S → E) to "cannon" (S → W): the reactor fires at you. */
const overdrive: ScriptedEnemyAction[] = [{ type: "rotate_piece", instanceId: "gv-valve", rotation: 0, flipped: false }];

export const THE_GOVERNOR_WALL_TURN = 12;
export const THE_GOVERNOR_SPIN_UP_TURN = 13;
export const THE_GOVERNOR_OVERDRIVE_TURN = 36;

export const THE_GOVERNOR: EncounterDefinition = {
  id: "arc2-10-the-governor",
  name: "The Governor",
  subtitle: "Swarm, Wall, Overdrive",
  difficulty: 5,
  arcId: "arc-2",
  levelIndex: 10,
  levelKind: "boss",
  hints: [
    "Read all three phases on the Time Spine. Swarm: from tick 4 the Governor's own Ping-Pong Shuttle hits for 4, then 2, then skips a beat — forever. Wall: on turns 12–13 two separate cores raise ⛨ 12 on EVERY tick from tick 17, and it never drops. Overdrive: on turn 36 it flips the valve of its figure-8 Crossover reactor onto you — a 40-blast lands on tick 44.",
    "Answer the Swarm with your own Ping-Pong Shuttle on the Heavy Core, one Straight Pipe between them so its 4-shield lands on the Governor's 4-hit beat, both outlets into Aegis Clamps. Then spend the Pulse Core on value growth that pierces ⛨ 12: a Combiner + Skim Pipe + Shuttle 2× flywheel with Momentum Bends and Rails inside the loop (empty it with one F on its valve elbow), or a long Momentum line that needs no edits at all.",
    "Guard: Straight Pipe directly above the Heavy Core, Ping-Pong Shuttle above that (its inlet on the pipe), an Aegis Clamp on each outlet. Flywheel: Combiner directly above the Pulse Core (side input West); Skim Pipe above it; Elbow Pipe East of the Skim (West → North) and a Shuttle 2× above both; on the left track's outlet a Momentum Bend turning West, then a Momentum Bend turning South, two Momentum Rails heading South, and an Elbow Pipe turning East back into the Combiner — that elbow is the valve. Rail Cannons West of the valve and on the right track's outlet. Press F on the valve on turn 30 (wins on tick 37) — or, late, put a Split Guard West of the valve with the Cannon beyond it and flip on turn 42 to parry the tick-44 blast.",
  ],
  description:
    "The Governor runs every Arc 2 trick at once. From tick 4 its own Ping-Pong Shuttle swarms you with 4s and 2s; on turns 12–13 two separate cores raise a ⛨ 12 Wall on every tick from tick 17; on turn 36 it flips the valve of its figure-8 Crossover reactor onto you, with a 40-blast on tick 44. Mirror its Swarm with your own Ping-Pong Shuttle, grow something that pierces the Wall, and spend your flywheel at the right moment.",
  boardWidth: 7,
  boardHeight: 6,
  playerMaxHp: 40,
  enemyMaxHp: 244,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "gv-seed-pulse", defId: "pulse_core", x: 3, y: 5, rotation: 0 },
    { instanceId: "gv-seed-heavy", defId: "heavy_core", x: 5, y: 5, rotation: 0 },
  ],
  playerTrayDefIds: [
    "pingpong_shuttle",
    "shuttle_doubler",
    "echo_frame",
    "echo_frame",
    "combiner",
    "combiner",
    "skim_pipe",
    "momentum_bar",
    "momentum_straight",
    "momentum_straight",
    "momentum_elbow",
    "momentum_elbow",
    "alternator_gate",
    "splitter_wedge",
    "split_guard",
    "booster_coil",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "rail_cannon",
    "rail_cannon",
    "aegis_clamp",
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // Phase 1 — Swarm: Heavy Core → its own Ping-Pong Shuttle → two cannons (4 on ≡1, 2 on ≡2 from t4).
    { instanceId: "gv-swarm-core", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "gv-swarm-pp", defId: "enemy_pingpong_shuttle", x: 1, y: 2, rotation: 0 },
    { instanceId: "gv-swarm-cannon-main", defId: "enemy_cannon", x: 1, y: 3, rotation: 0 },
    { instanceId: "gv-swarm-cannon-side", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },
    // Phase 3 — the figure-8 reactor (idle until its feed core arrives on turn 13):
    // A (4,2) ↓ → (4,3) ← Crossover (3,3) ← (2,3) ↑ (2,2) ↑ (2,1) → (3,1) ↓ B (3,2) ↓ Crossover (3,3) ↓
    // valve (3,4) → (4,4) → (5,4) ↑ (5,3) ↑ (5,2) ↑ (5,1) ← injector Combiner (4,1) ↓ A.
    { instanceId: "gv-shuttle", defId: "enemy_shuttle_doubler", x: 4, y: 2, rotation: 0 },
    { instanceId: "gv-r1", defId: "enemy_elbow", x: 4, y: 3, rotation: 0 },
    { instanceId: "gv-cross", defId: "enemy_crossover", x: 3, y: 3, rotation: 0 },
    { instanceId: "gv-r2", defId: "enemy_elbow", x: 2, y: 3, rotation: 1 },
    { instanceId: "gv-r3", defId: "enemy_conduit", x: 2, y: 2, rotation: 2 },
    { instanceId: "gv-r4", defId: "enemy_elbow", x: 2, y: 1, rotation: 2 },
    { instanceId: "gv-r5", defId: "enemy_elbow", x: 3, y: 1, rotation: 3 },
    { instanceId: "gv-valve", defId: "enemy_elbow", x: 3, y: 4, rotation: 0, flipped: true },
    { instanceId: "gv-r6", defId: "enemy_conduit", x: 4, y: 4, rotation: 3 },
    { instanceId: "gv-r7", defId: "enemy_elbow", x: 5, y: 4, rotation: 3, flipped: true },
    { instanceId: "gv-r8", defId: "enemy_conduit", x: 5, y: 3, rotation: 2 },
    { instanceId: "gv-r9", defId: "enemy_conduit", x: 5, y: 2, rotation: 2 },
    { instanceId: "gv-r10", defId: "enemy_elbow", x: 5, y: 1, rotation: 2, flipped: true },
    { instanceId: "gv-inject", defId: "enemy_combiner", x: 4, y: 1, rotation: 0, flipped: true },
    { instanceId: "gv-od-cannon", defId: "enemy_cannon", x: 2, y: 4, rotation: 1 },
    // Reactor metering: Alternator Gate (in W → South into the injector / East into a bleed barrier).
    { instanceId: "gv-feed-alt", defId: "enemy_alternator", x: 4, y: 0, rotation: 3 },
    { instanceId: "gv-bleed", defId: "enemy_barrier", x: 5, y: 0, rotation: 3 },
    // Phase 2 — the Wall, column-6 lane (idle until turn 12): Pulse → Rail Spur → 2 Momentum Rails → ⛨ 12.
    { instanceId: "gv-wall-col-spur", defId: "enemy_rail_spur", x: 6, y: 1, rotation: 0 },
    { instanceId: "gv-wall-col-rail-1", defId: "enemy_momentum_straight", x: 6, y: 3, rotation: 0 },
    { instanceId: "gv-wall-col-rail-2", defId: "enemy_momentum_straight", x: 6, y: 4, rotation: 0 },
    { instanceId: "gv-wall-col-barrier", defId: "enemy_barrier", x: 6, y: 5, rotation: 0 },
    // Phase 2 — the Wall, front-row lane (idle until turn 13): Pulse → Bend → Rail Spur → Rail → ⛨ 12.
    { instanceId: "gv-wall-row-bend", defId: "enemy_momentum_elbow", x: 1, y: 5, rotation: 0, flipped: true },
    { instanceId: "gv-wall-row-spur", defId: "enemy_rail_spur", x: 2, y: 5, rotation: 3 },
    { instanceId: "gv-wall-row-rail", defId: "enemy_momentum_straight", x: 4, y: 5, rotation: 3 },
    { instanceId: "gv-wall-row-barrier", defId: "enemy_barrier", x: 5, y: 5, rotation: 3 },
  ],
  scriptedEvents: [
    ...wall.map((action) => ({ turn: THE_GOVERNOR_WALL_TURN, announcement: WALL, action })),
    ...spinUp.map((action) => ({ turn: THE_GOVERNOR_SPIN_UP_TURN, announcement: SPIN_UP, action })),
    ...overdrive.map((action) => ({ turn: THE_GOVERNOR_OVERDRIVE_TURN, announcement: OVERDRIVE, action })),
  ],
};
