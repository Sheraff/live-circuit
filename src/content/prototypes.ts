import type { EncounterDefinition } from "../engine/types";

/**
 * LOOP PROTOTYPE LAB — 3 sandbox-style showcase encounters, each starting with a
 * fully built loop around one candidate mechanic so you can immediately see, feel,
 * and tinker with how it plays before designing a campaign arc around it.
 *
 *   1. `proto-01-doubler`  — 1-Tile Doubler (`doubler`, `2×`)
 *   2. `proto-02-wrapper`  — 3-Tile Wrapper (`echo_frame`, `[IN] [socket] [OUT]`)
 *   3. `proto-03-harmonic` — 2-Tile Harmonic Resonator (`harmonic_resonator`, `[≈ | ≈]`)
 */

/**
 * PROTOTYPE 1 — 1-TILE DOUBLER (5×5, 10M, 99/250 HP).
 *
 * Pre-built Self-Charging 2×3 Flywheel:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .     .    DMG    .     .     DMG (2,0) rot 0 (in S)
 *   y=1   .    ELB ◀ VLV    .     .     VLV (2,1) rot 0 F (in S → out W; 1 CW click → out N into DMG!)
 *   y=2   .    PIP    2×    .     .     2×  (2,2) doubler rot 0 (in S → out N)
 *   y=3   .    ELB ▶ CMB    .     .     CMB (2,3) rot 0 F (in S & W → out N)
 *   y=4   .     .    PLS    .     .     PLS (2,4) primed 2-orb
 *
 * Three interleaved orb trains all merge +2 and double every 6 ticks with zero clashes:
 * 4 → 12 → 28 → 60 → 124 → 252… Left-click the top valve elbow once to fire straight North.
 */
export const PROTO_DOUBLER: EncounterDefinition = {
  id: "proto-01-doubler",
  name: "1-Tile Doubler",
  subtitle: "Self-charging 2× flywheel",
  difficulty: 1,
  hints: [
    "Hit Space (or A for auto-run) to watch the 3 orb trains climb 4 → 12 → 28 → 60 → 124 with zero clashes.",
    "Left-click the top-right valve elbow (just below the Rail Cannon) ONCE to point it North and launch the charged orb straight through the rival's ⛨ 7 shield.",
    "Try swapping the top valve elbow for a Splitter (hands-free linear escalation), or dropping a Momentum Rail / second Doubler into the return lane.",
  ],
  description:
    "Prototype 1: a clean 1-tile Doubler (2×, S → N) in a pre-built self-charging Combiner loop. Every lap, each returning orb merges +2 with a fresh Pulse orb and doubles (4 → 12 → 28 → 60 → 124…) with zero clashes. Click the valve elbow directly below the Rail Cannon ONCE to pop a megabeam — or remix the loop with the parts in the Bin.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 250,
  playerMaxMana: 10,
  playerStarterPieces: [
    { instanceId: "p1-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "p1-combiner", defId: "combiner", x: 2, y: 3, rotation: 0, flipped: true },
    { instanceId: "p1-doubler", defId: "doubler", x: 2, y: 2, rotation: 0 },
    { instanceId: "p1-valve", defId: "elbow_pipe", x: 2, y: 1, rotation: 0, flipped: true },
    { instanceId: "p1-elbow-tl", defId: "elbow_pipe", x: 1, y: 1, rotation: 3, flipped: true },
    { instanceId: "p1-pipe", defId: "straight_pipe", x: 1, y: 2, rotation: 2 },
    { instanceId: "p1-elbow-bl", defId: "elbow_pipe", x: 1, y: 3, rotation: 2, flipped: true },
    { instanceId: "p1-cannon", defId: "rail_cannon", x: 2, y: 0, rotation: 0 },
  ],
  playerTrayDefIds: [
    "doubler",
    "splitter_wedge",
    "combiner",
    "momentum_straight",
    "momentum_straight",
    "momentum_elbow",
    "momentum_elbow",
    "booster_coil",
    "heavy_core",
    "elbow_pipe",
    "elbow_pipe",
    "rail_cannon",
  ],
  enemyInitialPieces: [
    // Sparring shield dummy: 2 → Rail Spur (+1, +2 = 5) → Booster (+2 = 7) → ⛨ 7 on every even tick.
    { instanceId: "p1-e-shd-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "p1-e-shd-spur", defId: "enemy_rail_spur", x: 2, y: 1, rotation: 0 },
    { instanceId: "p1-e-shd-boost", defId: "enemy_adder", x: 2, y: 3, rotation: 0 },
    { instanceId: "p1-e-shd-clamp", defId: "enemy_barrier", x: 2, y: 4, rotation: 0 },
    // Gentle 2-dmg clock on x=0 so you have ~150 ticks to experiment.
    { instanceId: "p1-e-gun-core", defId: "enemy_slow_emitter", x: 0, y: 3, rotation: 0 },
    { instanceId: "p1-e-gun", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 2 — 3-TILE WRAPPER / ECHO FRAME (6×5, 10M, 99/250 HP).
 *
 * Pre-built 12-tick Heavy Echo Reactor (Echo Frame wrapping a 1-tile Doubler):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0   .     .     .     .     .     .
 *   y=1   .     .     .     .     .    DMG    rail_cannon (5,1) rot 0 (in S)
 *   y=2  HVY ▶ CMB ▶ [IN] [2×] [OUT] ▶ SPL    echo_frame (2,2) rot 1 wrapping doubler (3,2) rot 1!
 *   y=3   .    ELB ◀ PIP ◀ PIP ◀ PIP ◀ ELB    12-tick cycle matches Heavy Core cadence 3!
 *   y=4   .     .     .     .     .     .
 *
 * Every orb runs through the slotted tile inside the Echo Frame, zips back down the bracket rails,
 * runs through it a SECOND time (Doubler → 4×!), splits half into the Rail Cannon and half back
 * into the Combiner: hands-free exponential escalation (6 → 18 → 42 → 90 → 186…)!
 * Hot-swap the center socket (3,2) with Momentum Rail, Booster Coil, or Skim Pipe from the Bin!
 */
export const PROTO_WRAPPER: EncounterDefinition = {
  id: "proto-02-wrapper",
  name: "3-Tile Wrapper",
  subtitle: "Slotted Echo Frame loop",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch each orb enter the Echo Frame, cross the slotted 2× Doubler, zip back along the bracket rails, and cross 2× a SECOND time (4× total) — climbing 6 → 18 → 42 → 90 hands-free!",
    "Drag the 2× Doubler right OUT of the Echo Frame's open middle socket and drop in a Momentum Rail (+1 then +2), a Booster Coil (+2 then +2), or a Skim Pipe (double-skims!) from the Bin.",
    "Try placing a second Echo Frame from the Bin on a fresh lane to feel how the open socket snaps around existing tiles.",
  ],
  description:
    "Prototype 2: the 3-tile Echo Frame occupies its entry and exit caps while leaving the middle cell open as a socket. Every orb leaving the socket echoes back through it ONCE before exiting — turning the slotted 2× Doubler into a hands-free 4× reactor (6 → 18 → 42 → 90…). Pull the middle tile out and plug in a Momentum Rail, Booster Coil, or Skim Pipe to feel the socket mechanic!",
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
    "doubler",
    "momentum_elbow",
    "elbow_pipe",
    "aegis_clamp",
    "rail_cannon",
  ],
  enemyInitialPieces: [
    // Sparring shield dummy: 3 → Momentum (+1 = 4) → Booster (+2 = 6) → ⛨ 6 every 3 ticks.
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

/**
 * PROTOTYPE 3 — 2-TILE HARMONIC RESONATOR (6×5, 10M, 99/250 HP).
 *
 * Pre-built Symmetric Twin-Wing Butterfly Loop:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0   .     .    DMG    .     .     .     DMG (2,0) rot 0 (in S)
 *   y=1   .    ELB ◀ VLV   ELB ▶ ELB    .     VLV (2,1) rot 0 F (1 CW click → out N into DMG!)
 *   y=2   .    PIP   H_L   H_R   PIP    .     harmonic_resonator (2,2) rot 0 (H_L & H_R, S → N)
 *   y=3   .    ELB ▶ CMB   CMB ◀ ELB    .     mirrored 6-tile wings!
 *   y=4   .     .    PLS   PLS    .     .     two primed Pulse Cores
 *
 * Equal-value orbs hit H_L and H_R on the exact same tick, doubling BOTH (4 → 12 → 28 → 60 → 124…).
 * Left-click the left valve elbow once to fire — and watch how breaking symmetry silences resonance!
 */
export const PROTO_HARMONIC: EncounterDefinition = {
  id: "proto-03-harmonic",
  name: "Harmonic Resonator",
  subtitle: "Symmetric butterfly loop",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch both mirrored butterfly wings hit the 2-tile Harmonic Resonator on the same tick with equal values — doubling BOTH orbs every lap (4 → 12 → 28 → 60 → 124…).",
    "Left-click the left valve elbow (directly below the Rail Cannon) ONCE to fire a megabeam — and notice how breaking symmetry stops the next lap from resonating!",
    "For a hands-free symmetric rig: replace BOTH top elbows above the Resonator with Splitters, or add matching Booster Coils / Momentum Rails to both return lanes to keep them in harmony.",
  ],
  description:
    "Prototype 3: the 2-tile Harmonic Resonator doubles BOTH orbs whenever equal-value orbs arrive on its twin lanes on the same tick. Two mirrored Pulse wings share the Resonator down the center, climbing 4 → 12 → 28 → 60 → 124… in lockstep. Click the left valve elbow once to fire — or keep both wings symmetric with matching Splitters, Boosters, or Momentum Rails from the Bin.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 450,
  playerMaxMana: 10,
  playerStarterPieces: [
    // Twin primed Pulse Cores
    { instanceId: "p3-core-l", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "p3-core-r", defId: "pulse_core", x: 3, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    // Mirrored Combiners
    { instanceId: "p3-cmb-l", defId: "combiner", x: 2, y: 3, rotation: 0, flipped: true },
    { instanceId: "p3-cmb-r", defId: "combiner", x: 3, y: 3, rotation: 0 },
    // Central 2-tile Harmonic Resonator
    { instanceId: "p3-harmonic", defId: "harmonic_resonator", x: 2, y: 2, rotation: 0 },
    // Left wing (CCW, with 1-click valve below Rail Cannon)
    { instanceId: "p3-valve-l", defId: "elbow_pipe", x: 2, y: 1, rotation: 0, flipped: true },
    { instanceId: "p3-elbow-tl", defId: "elbow_pipe", x: 1, y: 1, rotation: 3, flipped: true },
    { instanceId: "p3-pipe-l", defId: "straight_pipe", x: 1, y: 2, rotation: 2 },
    { instanceId: "p3-elbow-bl", defId: "elbow_pipe", x: 1, y: 3, rotation: 2, flipped: true },
    { instanceId: "p3-cannon", defId: "rail_cannon", x: 2, y: 0, rotation: 0 },
    // Right wing (CW mirror)
    { instanceId: "p3-elbow-tr-in", defId: "elbow_pipe", x: 3, y: 1, rotation: 0 },
    { instanceId: "p3-elbow-tr-out", defId: "elbow_pipe", x: 4, y: 1, rotation: 1 },
    { instanceId: "p3-pipe-r", defId: "straight_pipe", x: 4, y: 2, rotation: 2 },
    { instanceId: "p3-elbow-br", defId: "elbow_pipe", x: 4, y: 3, rotation: 2 },
  ],
  playerTrayDefIds: [
    "harmonic_resonator",
    "splitter_wedge",
    "splitter_wedge",
    "booster_coil",
    "booster_coil",
    "momentum_straight",
    "momentum_straight",
    "rail_cannon",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Sparring shield dummy: 2 → Rail Spur (5) → Booster (7) → ⛨ 7 on every even tick.
    { instanceId: "p3-e-shd-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "p3-e-shd-spur", defId: "enemy_rail_spur", x: 2, y: 1, rotation: 0 },
    { instanceId: "p3-e-shd-boost", defId: "enemy_adder", x: 2, y: 3, rotation: 0 },
    { instanceId: "p3-e-shd-clamp", defId: "enemy_barrier", x: 2, y: 4, rotation: 0 },
    // Gentle clock on x=0.
    { instanceId: "p3-e-gun-core", defId: "enemy_slow_emitter", x: 0, y: 3, rotation: 0 },
    { instanceId: "p3-e-gun", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

export const PROTOTYPE_ENCOUNTERS: readonly EncounterDefinition[] = [
  PROTO_DOUBLER,
  PROTO_WRAPPER,
  PROTO_HARMONIC,
];
