import type { EncounterDefinition } from "../engine/types";

/**
 * LOOP PROTOTYPE LAB — 3 sandbox-style showcase encounters, each starting with a
 * fully built machine around a candidate mechanic so you can immediately feel
 * how it plays, looks, and sounds.
 *
 *   1. `proto-01-shuttle-loop`     — Shuttle 2× (`shuttle_doubler`) in an Alternating Flywheel Loop
 *   2. `proto-02-shuttle-pingpong` — Shuttle 2× (`shuttle_doubler`) in a 1-Core Skim Attack/Shield Ping-Pong
 *   3. `proto-03-wrapper`          — 3-Tile Wrapper (`echo_frame`) in a 12-tick Heavy Echo Reactor
 */

/**
 * PROTOTYPE 1 — SHUTTLE 2×: LOOP (5×6, 10M, 99/300 HP).
 *
 * Pre-built Alternating Shuttle Flywheel:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0  DMG ◀ VLV ◀ ELB    .     .     DMG (0,0) rot 3 (in E)
 *                                       VLV (1,0) rot 3 F (in E → out S; 1 CW click → out W into DMG!)
 *                                       ELB (2,0) rot 0 F (in S → out W)
 *   y=1   .    PIP   CMB ◀ ELB    .     CMB_top (2,1) rot 0 (in S & E → out N)
 *                                       ELB (3,1) rot 0 F (in S → out W)
 *   y=2   .    PIP  [2×]  [  ]    .     shuttle_doubler (2,2) rot 0: Track A (2,2) & Track B (3,2), both S → N!
 *   y=3   .    PIP   ALT ▶ ELB    .     ALT (2,3) rot 0 (in S → out N into Track A & out E into ELB(3,3)!)
 *                                       ELB (3,3) rot 1 F (in W → out N into Track B!)
 *   y=4   .    ELB ▶ CMB    .     .     CMB_bot (2,4) rot 0 F (in S & W → out N into ALT!)
 *   y=5   .     .    PLS    .     .     PLS (2,5) primed 2-orb
 *
 * The Alternator sends consecutive orbs alternately into Track A (2×!) and Track B (2×!), so the
 * physical emerald 2× cartridge slides left ↔ right on every trigger — and because Track B is 2
 * tiles longer (matching Pulse cadence 2), paired doubled orbs fuse together at CMB_top and loop
 * back to escalate into triple digits! Click VLV (1,0) ONCE to dump a megabeam West into DMG (0,0).
 */
export const PROTO_SHUTTLE_LOOP: EncounterDefinition = {
  id: "proto-01-shuttle-loop",
  name: "Shuttle 2× · Loop",
  subtitle: "Alternating sliding-2× flywheel",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch the emerald 2× cartridge physically slide left ↔ right between Track A and Track B as the Alternator feeds them in turn.",
    "Because Track B is 2 tiles longer (matching your Pulse Core's cadence), consecutive doubled orbs arrive together at the top Combiner, fuse, and loop back to climb into huge orbs!",
    "Left-click the top-left valve elbow (right next to the Rail Cannon) ONCE to point it West and fire a megabeam — or swap the valve for a Splitter from the Bin.",
  ],
  description:
    "Prototype 1 (Shuttle 2×): a 2-tile sliding doubler whose emerald 2× head shifts to the sibling track every time it doubles an orb. Here an Alternator Gate feeds both tracks in turn so the 2× head shuttles left ↔ right continuously, fusing paired doubled orbs at the top Combiner and looping them into triple digits. Left-click the elbow beside the Rail Cannon ONCE to pop the valve!",
  boardWidth: 5,
  boardHeight: 6,
  playerMaxHp: 99,
  enemyMaxHp: 300,
  playerMaxMana: 10,
  playerStarterPieces: [
    { instanceId: "p1-core", defId: "pulse_core", x: 2, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "p1-cmb-bot", defId: "combiner", x: 2, y: 4, rotation: 0, flipped: true },
    { instanceId: "p1-alt", defId: "alternator_gate", x: 2, y: 3, rotation: 0 },
    { instanceId: "p1-elb-br", defId: "elbow_pipe", x: 3, y: 3, rotation: 1, flipped: true },
    { instanceId: "p1-shuttle", defId: "shuttle_doubler", x: 2, y: 2, rotation: 0 },
    { instanceId: "p1-elb-tr", defId: "elbow_pipe", x: 3, y: 1, rotation: 0, flipped: true },
    { instanceId: "p1-cmb-top", defId: "combiner", x: 2, y: 1, rotation: 0 },
    { instanceId: "p1-elb-top", defId: "elbow_pipe", x: 2, y: 0, rotation: 0, flipped: true },
    { instanceId: "p1-valve", defId: "elbow_pipe", x: 1, y: 0, rotation: 3, flipped: true },
    { instanceId: "p1-cannon", defId: "rail_cannon", x: 0, y: 0, rotation: 3 },
    { instanceId: "p1-pip-1", defId: "straight_pipe", x: 1, y: 1, rotation: 2 },
    { instanceId: "p1-pip-2", defId: "straight_pipe", x: 1, y: 2, rotation: 2 },
    { instanceId: "p1-pip-3", defId: "straight_pipe", x: 1, y: 3, rotation: 2 },
    { instanceId: "p1-elb-bl", defId: "elbow_pipe", x: 1, y: 4, rotation: 2, flipped: true },
  ],
  playerTrayDefIds: [
    "shuttle_doubler",
    "splitter_wedge",
    "combiner",
    "alternator_gate",
    "momentum_straight",
    "momentum_straight",
    "momentum_elbow",
    "booster_coil",
    "heavy_core",
    "elbow_pipe",
    "rail_cannon",
  ],
  enemyInitialPieces: [
    // Sparring shield dummy: ⛨ 7 on every even tick.
    { instanceId: "p1-e-shd-core", defId: "enemy_emitter", x: 2, y: 1, rotation: 0 },
    { instanceId: "p1-e-shd-spur", defId: "enemy_rail_spur", x: 2, y: 2, rotation: 0 },
    { instanceId: "p1-e-shd-boost", defId: "enemy_adder", x: 2, y: 4, rotation: 0 },
    { instanceId: "p1-e-shd-clamp", defId: "enemy_barrier", x: 2, y: 5, rotation: 0 },
    // Gentle clock on x=0.
    { instanceId: "p1-e-gun-core", defId: "enemy_slow_emitter", x: 0, y: 4, rotation: 0 },
    { instanceId: "p1-e-gun", defId: "enemy_cannon", x: 0, y: 5, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 2 — SHUTTLE 2×: SKIM PING-PONG (5×5, 10M, 99/120 HP).
 *
 * Pre-built 1-Core Clockwork Tower (NO loop — pure two-lane synergy!):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .     .    DMG   SHD    .     DMG (2,0) rot 0 (in S), SHD (3,0) rot 0 (in S)
 *   y=1   .     .   [2×]  [  ]    .     shuttle_doubler (2,1) rot 0: Track A (2,1) & Track B (3,1)
 *   y=2   .     .    MOM   MOM    .     MOM_L (2,2) rot 0, MOM_R (3,2) rot 0
 *   y=3   .     .    SKM ▶ ELB    .     SKM (2,3) rot 0 (main N, skim E), ELB (3,3) rot 1 F (W → N)
 *   y=4   .     .    HVY    .     .     HVY (2,4) primed 3-orb
 *
 * One Heavy Core feeds Skim Pipe: main 2 rides Momentum (+1 = 3) into Track A on tick 3 → DOUBLES
 * to 6 dmg and slides the 2× head right onto Track B! One tick later (tick 4), the skimmed 1 rides
 * Momentum (+1 = 2) into Track B → DOUBLES to ⛨ 4 shield and slides the 2× head RIGHT BACK onto
 * Track A! Catches every rival 4-hit cleanly while firing 6-dmg shots every 3 ticks.
 */
export const PROTO_SHUTTLE_PINGPONG: EncounterDefinition = {
  id: "proto-02-shuttle-pingpong",
  name: "Shuttle 2× · Ping-Pong",
  subtitle: "1-core offense/shield shuttle",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch ONE Heavy Core drive BOTH lanes: the main orb hits Track A (doubling to 6 dmg and kicking the 2× head right), then one tick later the skimmed 1-orb hits Track B (doubling to ⛨ 4 shield and kicking the 2× head right back left!).",
    "Notice the rival fires 4-dmg shots on ticks 5, 8, 11… — your doubled ⛨ 4 shield blocks 100% of them!",
    "Try stretching either lane with Momentum Bends or a Rail Spur from the Bin — notice how if both orbs arrive on the same tick or the wrong order, the shuttle falls out of ping-pong rhythm!",
  ],
  description:
    "Prototype 2 (Shuttle 2× without a loop): a single Heavy Core + Skim Pipe feeds both tracks of Shuttle 2× staggered by 1 tick. The main orb hits Track A first (3 → 6 dmg, kicking the 2× head right), and one tick later the skimmed 1-orb hits Track B (2 → ⛨ 4 shield, kicking the 2× head right back onto Track A). Pure two-lane clockwork!",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 120,
  playerMaxMana: 10,
  playerStarterPieces: [
    { instanceId: "p2s-core", defId: "heavy_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
    { instanceId: "p2s-skim", defId: "skim_pipe", x: 2, y: 3, rotation: 0 },
    { instanceId: "p2s-elb", defId: "elbow_pipe", x: 3, y: 3, rotation: 1, flipped: true },
    { instanceId: "p2s-mom-l", defId: "momentum_straight", x: 2, y: 2, rotation: 0 },
    { instanceId: "p2s-mom-r", defId: "momentum_straight", x: 3, y: 2, rotation: 0 },
    { instanceId: "p2s-shuttle", defId: "shuttle_doubler", x: 2, y: 1, rotation: 0 },
    { instanceId: "p2s-cannon", defId: "rail_cannon", x: 2, y: 0, rotation: 0 },
    { instanceId: "p2s-clamp", defId: "aegis_clamp", x: 3, y: 0, rotation: 0 },
  ],
  playerTrayDefIds: [
    "shuttle_doubler",
    "momentum_bar",
    "momentum_straight",
    "momentum_elbow",
    "momentum_elbow",
    "alternator_gate",
    "splitter_wedge",
    "combiner",
    "booster_coil",
    "pulse_core",
    "elbow_pipe",
    "rail_cannon",
  ],
  enemyInitialPieces: [
    // Fires 4-dmg shots on ticks 5, 8, 11… — perfectly caught by the player's doubled ⛨ 4 shield!
    { instanceId: "p2s-e-core", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "p2s-e-mom", defId: "enemy_momentum_straight", x: 3, y: 1, rotation: 0 },
    { instanceId: "p2s-e-p1", defId: "enemy_conduit", x: 3, y: 2, rotation: 0 },
    { instanceId: "p2s-e-p2", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
    { instanceId: "p2s-e-gun", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 3 — 3-TILE WRAPPER / ECHO FRAME (6×5, 10M, 99/450 HP).
 *
 * Pre-built 12-tick Heavy Echo Reactor (Echo Frame wrapping a 1-tile Doubler):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0   .     .     .     .     .     .
 *   y=1   .     .     .     .     .    DMG    rail_cannon (5,1) rot 0 (in S)
 *   y=2  HVY ▶ CMB ▶ [IN] [2×] [OUT] ▶ SPL    echo_frame (2,2) rot 1 wrapping doubler (3,2) rot 1!
 *   y=3   .    ELB ◀ PIP ◀ PIP ◀ PIP ◀ ELB    12-tick cycle matches Heavy Core cadence 3!
 *   y=4   .     .     .     .     .     .
 */
export const PROTO_WRAPPER: EncounterDefinition = {
  id: "proto-03-wrapper",
  name: "3-Tile Wrapper",
  subtitle: "Slotted Echo Frame loop",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch each orb enter the Echo Frame, cross the slotted 2× Doubler, hop back to +IN, and cross 2× a SECOND time (4× total) — climbing 6 → 18 → 42 → 90 hands-free!",
    "Drag the 2× Doubler right OUT of the Echo Frame's open middle socket and drop in a Momentum Rail (+1 then +2), a Booster Coil (+2 then +2), a Skim Pipe, or an Alternator Gate from the Bin.",
    "Try feeding a second Echo Frame directly from the Pulse Core in the Bin: instead of clashing on tick 3, +IN merges the returning echo with the fresh 2-orb (sum of values) and sends the merged orb through one more time!",
  ],
  description:
    "Prototype 3: the 3-tile Echo Frame occupies its +IN and ⟲×2 caps while leaving the middle cell open as a socket. Orbs leaving the socket hop back to +IN once — merging (sum of values) with any fresh arrival on the same tick instead of clashing! Pull the middle tile out to swap in a Momentum Rail, Booster Coil, Skim Pipe, or Alternator Gate, or test a Pulse Core straight into the spare Echo Frame.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 450,
  playerMaxMana: 10,
  playerStarterPieces: [
    { instanceId: "p2-core", defId: "heavy_core", x: 0, y: 2, rotation: 1, initialOrbs: [{ cellIndex: 0, value: 3 }] },
    { instanceId: "p2-combiner", defId: "combiner", x: 1, y: 2, rotation: 1 },
    { instanceId: "p2-wrapper", defId: "echo_frame", x: 2, y: 2, rotation: 1 },
    { instanceId: "p2-socket-doubler", defId: "doubler", x: 3, y: 2, rotation: 1 },
    { instanceId: "p2-splitter", defId: "splitter_wedge", x: 5, y: 2, rotation: 1 },
    { instanceId: "p2-cannon", defId: "rail_cannon", x: 5, y: 1, rotation: 0 },
    { instanceId: "p2-elbow-br", defId: "elbow_pipe", x: 5, y: 3, rotation: 2 },
    { instanceId: "p2-pipe-1", defId: "straight_pipe", x: 4, y: 3, rotation: 3 },
    { instanceId: "p2-pipe-2", defId: "straight_pipe", x: 3, y: 3, rotation: 3 },
    { instanceId: "p2-pipe-3", defId: "straight_pipe", x: 2, y: 3, rotation: 3 },
    { instanceId: "p2-elbow-bl", defId: "elbow_pipe", x: 1, y: 3, rotation: 3 },
  ],
  playerTrayDefIds: [
    "momentum_straight",
    "momentum_straight",
    "booster_coil",
    "skim_pipe",
    "alternator_gate",
    "straight_pipe",
    "echo_frame",
    "pulse_core",
    "doubler",
    "momentum_elbow",
    "elbow_pipe",
    "aegis_clamp",
    "rail_cannon",
  ],
  enemyInitialPieces: [
    // Sparring shield dummy: ⛨ 6 every 3 ticks.
    { instanceId: "p2-e-shd-core", defId: "enemy_heavy_emitter", x: 5, y: 1, rotation: 0 },
    { instanceId: "p2-e-shd-mom", defId: "enemy_momentum_straight", x: 5, y: 2, rotation: 0 },
    { instanceId: "p2-e-shd-boost", defId: "enemy_adder", x: 5, y: 3, rotation: 0 },
    { instanceId: "p2-e-shd-clamp", defId: "enemy_barrier", x: 5, y: 4, rotation: 0 },
    // Gentle clock on x=0.
    { instanceId: "p2-e-gun-core", defId: "enemy_slow_emitter", x: 0, y: 3, rotation: 0 },
    { instanceId: "p2-e-gun", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

export const PROTOTYPE_ENCOUNTERS: readonly EncounterDefinition[] = [
  PROTO_SHUTTLE_LOOP,
  PROTO_SHUTTLE_PINGPONG,
  PROTO_WRAPPER,
];
