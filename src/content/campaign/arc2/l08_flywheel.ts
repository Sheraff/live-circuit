import type { EncounterDefinition, ScriptedEnemyEvent } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 8 — FLYWHEEL (Intro Open, M 6×6, ~46–50 ticks).
 *
 * Aha: "A Combiner MERGES a returning orb with the fresh one instead of clashing — so a Shuttle 2×
 * ring compounds every lap (2 → 6 → 14 → 30 → 62). Spin it past the wall, then ONE flip (F) of an
 * elbow valve unleashes the whole flywheel."
 *
 * Player board: open 6×6 yard, ONLY the primed Pulse Core is locked (2,5) — fires on tick 1, then
 * a fresh 2 every odd tick. 6 mana a turn. Bin (16): 2 Combiners, Skim Pipe, Shuttle 2×, Alternator
 * Gate, 5 Elbow Pipes, 4 Straight Pipes, Rail Cannon, Aegis Clamp. (No Overclock Arm, Flywheel Base,
 * Cryo Rail or Splitter.)
 *
 * Rival — *The Spinner* (flows South, front row y=5), 100% real `rivalTwin` hardware, board FULL:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0   MBN ◀ MOM ◀ ═  ◀  ═  ◀  ═  ◀ PLS     governor lane 1: PLS → 3 pipes → 5 Momentum tiles
 *   y=1   MOM   MBN ◀ MOM ◀ MOM ◀ PLS   PLS     governor lane 2: PLS → 5 Momentum tiles (2 → 17)
 *   y=2   MOM   MOM   SHD ◀ VLV ▶ ═  ▶ CMB     both lanes land 17 on the shared Shuttle 2× (row 4),
 *   y=3   MOM   MOM   HVY   ║    ELB ◀ SKM     one track each, one tick apart: the head ping-pongs
 *   y=4  [2×B][2×A]   ║    ║   [2×B][2×A]     and BOTH barriers raise ⛨34 — ⛨34 on EVERY tick
 *   y=5   SHD   SHD   DMG   ELB ◀ CMB ◀ ELB     (pre-seeded `initialOrbs`: steady from tick 1).
 *
 *   The Spinner's flywheel (right): a 10-tick 2-Combiner Skim-Shuttle ring (the player's own Win B,
 *   mirrored), pre-spun with a visible 12-orb in its valve elbow (3,2): that train runs
 *   12 → 28 → 60 → 124 → 252. Its valve faces East (back into the ring) — until…
 *   Chip lane (x=2): Heavy → pipe → cannon = 3 dmg every 3 ticks (ticks 3, 6, 9…).
 *
 * THE SPIKE (turn 41, forecast on the Time Spine from turn 38): the Spinner flips (F) its loaded
 * valve West into its own barrier (2,2): ⛨252 on top of the ⛨34 — a ⛨286 wall on tick 41 only.
 * On turn 42 it flips the (empty) valve back and keeps spinning. Any shot fired into tick 41 dies.
 *
 * Numbers that make the lesson:
 *   - ⛨34 every tick: straight lines (4s, 8s), lap 1–3 (2/6/14/30 · 4/12/28) all bounce to 0.
 *   - Lap 4 punches through: 62 − 34 = 28, 60 − 34 = 26. Lap 5: 126 − 34 = 92 (one-shot lethal).
 *   - Spinner HP 90: needs 4 lap-4 trains (or 3 + a lap-5 train). Player HP 57: passive dies t57.
 *
 * Verified winning reactors (see the tests; fast build = lossless from the primed orb):
 *   A · GENTLE 8-TICK 1-COMBINER LOOP: Combiner(F) above the core → Skim → Shuttle track A → elbow
 *       West → down column 1 (elbow, 2 pipes) → VALVE elbow (1,4) (N → E into the Combiner's West
 *       input) · skim 1 → elbow → track B → Aegis Clamp (⛨2 every odd tick). 4 trains:
 *       2 → 6 → 14 → 30 → 62 → 126. The valve holds the 62s on turns 41/43/45/47 and 126 on 49.
 *       ONE F on turn 43 (valve → West, Rail Cannon at (0,4)): 28, 28, 28, 92 → victory tick 49.
 *       F on turn 49 alone: 126 → 92 → victory tick 49 in ONE shot. F on turn 41 (into the spike):
 *       0, 28, 28, 28 → the Spinner survives on 6 HP → defeat.
 *   B · FULL 10-TICK 2-COMBINER SKIM-SHUTTLE LOOP: Combiner → Skim → Shuttle; track A → elbow East
 *       and track B both into Combiner 2 (3,1) (rot 1: in W & S → out E) → elbow → 2 pipes → VALVE
 *       elbow (4,4) (N → W) → pipe → Combiner 1's East input. 5 trains: 4 → 12 → 28 → 60 → 124
 *       (nothing leaks). The valve holds the 60s on turns 40–48 (even). ONE F on turn 40 (valve →
 *       East, Rail Cannon at (5,4)): 26 × 4 → victory tick 46. (The 12-tick variant wins on t49.)
 *   C · ALTERNATOR-SHUTTLE RING (Prototype-style, valve at the top): 88, 120 … → victory tick 46.
 */

export const FLYWHEEL_SPIKE_TURN = 41;

const SPIKE = "The Spinner flips its flywheel valve (F) into its own barrier — adding +252 shield (⛨286 total) on tick 41. Don't fire into it!";
const RESET = "The Spinner flips its valve back — its flywheel keeps spinning.";

const scriptedEvents: ScriptedEnemyEvent[] = [
  {
    turn: FLYWHEEL_SPIKE_TURN,
    announcement: SPIKE,
    action: { type: "rotate_piece", instanceId: "l08-sp-ring-valve", rotation: 2, flipped: true },
  },
  {
    turn: FLYWHEEL_SPIKE_TURN + 1,
    announcement: RESET,
    action: { type: "rotate_piece", instanceId: "l08-sp-ring-valve", rotation: 2, flipped: false },
  },
];

export const FLYWHEEL: EncounterDefinition = {
  id: "arc2-08-flywheel",
  name: "Flywheel",
  subtitle: "Spin it up, flip it once",
  difficulty: 3,
  arcId: "arc-2",
  levelIndex: 8,
  levelKind: "intro",
  hints: [
    "The Spinner holds ⛨34 on EVERY tick, so a straight line (Pulse → Alternator → Shuttle 2× → Rail Cannon = 4s) bounces forever. You need a feedback ring: a Combiner MERGES an orb coming back around with the fresh orb arriving on the same tick (sum!) instead of clashing — so a Shuttle 2× ring compounds every lap: 2 → 6 → 14 → 30 → 62. Lap 3 (30) still bounces; lap 4 (62) punches through.",
    "Stack Combiner → Skim Pipe → Shuttle 2× above your core: the skim's 1-orb crosses track B one tick after the main orb crosses track A, sliding the 2× head back every time. Gentle ring: send track A around back into the Combiner (8 ticks) and track B into your Aegis Clamp. Full ring: send BOTH tracks into a second Combiner, then around (10–12 ticks, nothing leaks). Make one elbow on the ring your valve — orb enters from above or below, leaves sideways — with the Rail Cannon on its other side: hover it and press F once the orb inside reads 60+. Watch the Time Spine: never fire into the Spinner's tick-41 wall.",
    "Gentle 8-tick ring (verified): Combiner directly above your core, flipped (F) so it takes South + West; Skim Pipe above it; an Elbow right of the Skim turning West → North; Shuttle 2× above the Skim (track A over the Skim, track B over that Elbow); Aegis Clamp above track B; above track A an Elbow turning South → West; then down the column to its left: Elbow (East → South), two Straight Pipes flowing South, and the valve Elbow (North → East into the Combiner) with the Rail Cannon (facing East) on the board's left edge beside it. Build it in turns 1–3 (Combiner, Skim and Elbow first, to catch your primed orb), then hover the valve and press F on turn 43, when it holds a 62: 62, 62, 62 then 126 — victory on tick 49. (Or wait and press F on turn 49: one 126 shot wins.)",
  ],
  description:
    "Open yard, one primed Pulse Core, two Combiners and a Shuttle 2×. The Spinner holds ⛨34 on every tick — nothing you can build in a straight line gets through. A Combiner merges the orb coming back around your ring with the fresh one instead of clashing, so a Shuttle 2× ring compounds every lap: 2 → 6 → 14 → 30 → 62. Spin it until lap 4 tops the wall, then hover one elbow valve and press F to dump the whole flywheel into your Rail Cannon. Read the Time Spine: on tick 41 the Spinner flips its own valve into its barrier — a one-tick ⛨286 wall.",
  boardWidth: 6,
  boardHeight: 6,
  playerMaxHp: 57,
  enemyMaxHp: 90,
  playerMaxMana: 6,
  playerStarterPieces: [
    {
      instanceId: "l08-core",
      defId: "pulse_core",
      x: 2,
      y: 5,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
  ],
  playerTrayDefIds: [
    "combiner",
    "combiner",
    "skim_pipe",
    "shuttle_doubler",
    "alternator_gate",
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
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // Governor lane 1 → Shuttle track B → ⛨34 on ODD ticks. Seeds keep the wall up from tick 1.
    { instanceId: "l08-sp-g1-core", defId: "enemy_emitter", x: 5, y: 0, rotation: 1 },
    { instanceId: "l08-sp-g1-p1", defId: "enemy_conduit", x: 4, y: 0, rotation: 1, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "l08-sp-g1-p2", defId: "enemy_conduit", x: 3, y: 0, rotation: 1 },
    { instanceId: "l08-sp-g1-p3", defId: "enemy_conduit", x: 2, y: 0, rotation: 1, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "l08-sp-g1-m1", defId: "enemy_momentum_straight", x: 1, y: 0, rotation: 1 },
    {
      instanceId: "l08-sp-g1-bend",
      defId: "enemy_momentum_elbow",
      x: 0,
      y: 0,
      rotation: 1,
      flipped: true,
      initialOrbs: [{ cellIndex: 0, value: 11 }],
    },
    { instanceId: "l08-sp-g1-m2", defId: "enemy_momentum_straight", x: 0, y: 1, rotation: 0 },
    { instanceId: "l08-sp-g1-m3", defId: "enemy_momentum_straight", x: 0, y: 2, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 16 }] },
    { instanceId: "l08-sp-g1-m4", defId: "enemy_momentum_straight", x: 0, y: 3, rotation: 0 },
    // Governor lane 2 → Shuttle track A → ⛨34 on EVEN ticks.
    { instanceId: "l08-sp-g2-core", defId: "enemy_emitter", x: 4, y: 1, rotation: 1 },
    { instanceId: "l08-sp-g2-m1", defId: "enemy_momentum_straight", x: 3, y: 1, rotation: 1, initialOrbs: [{ cellIndex: 0, value: 7 }] },
    { instanceId: "l08-sp-g2-m2", defId: "enemy_momentum_straight", x: 2, y: 1, rotation: 1 },
    {
      instanceId: "l08-sp-g2-bend",
      defId: "enemy_momentum_elbow",
      x: 1,
      y: 1,
      rotation: 1,
      flipped: true,
      initialOrbs: [{ cellIndex: 0, value: 14 }],
    },
    { instanceId: "l08-sp-g2-m3", defId: "enemy_momentum_straight", x: 1, y: 2, rotation: 0 },
    { instanceId: "l08-sp-g2-m4", defId: "enemy_momentum_straight", x: 1, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 17 }] },
    // The shared Shuttle 2×: track A (1,4) ← lane 2, track B (0,4) ← lane 1; 17 → 34 on both.
    {
      instanceId: "l08-sp-gov-shuttle",
      defId: "enemy_shuttle_doubler",
      x: 1,
      y: 4,
      rotation: 0,
      initialOrbs: [{ cellIndex: 1, value: 34 }],
    },
    { instanceId: "l08-sp-gov-shd-a", defId: "enemy_barrier", x: 1, y: 5, rotation: 0 },
    { instanceId: "l08-sp-gov-shd-b", defId: "enemy_barrier", x: 0, y: 5, rotation: 0 },
    // The Spinner's flywheel: 10-tick 2-Combiner Skim-Shuttle ring, pre-spun with a 12 in its valve.
    { instanceId: "l08-sp-ring-core", defId: "enemy_emitter", x: 5, y: 1, rotation: 0 },
    { instanceId: "l08-sp-ring-cmb1", defId: "enemy_combiner", x: 5, y: 2, rotation: 0 },
    { instanceId: "l08-sp-ring-skim", defId: "enemy_skim_pipe", x: 5, y: 3, rotation: 0 },
    { instanceId: "l08-sp-ring-skim-elb", defId: "enemy_elbow", x: 4, y: 3, rotation: 1, flipped: true },
    { instanceId: "l08-sp-ring-shuttle", defId: "enemy_shuttle_doubler", x: 5, y: 4, rotation: 0 },
    { instanceId: "l08-sp-ring-turn", defId: "enemy_elbow", x: 5, y: 5, rotation: 0 },
    { instanceId: "l08-sp-ring-cmb2", defId: "enemy_combiner", x: 4, y: 5, rotation: 1 },
    { instanceId: "l08-sp-ring-up", defId: "enemy_elbow", x: 3, y: 5, rotation: 1 },
    { instanceId: "l08-sp-ring-p1", defId: "enemy_conduit", x: 3, y: 4, rotation: 2 },
    { instanceId: "l08-sp-ring-p2", defId: "enemy_conduit", x: 3, y: 3, rotation: 2 },
    {
      instanceId: "l08-sp-ring-valve",
      defId: "enemy_elbow",
      x: 3,
      y: 2,
      rotation: 2,
      initialOrbs: [{ cellIndex: 0, value: 12 }],
    },
    { instanceId: "l08-sp-ring-p3", defId: "enemy_conduit", x: 4, y: 2, rotation: 3 },
    { instanceId: "l08-sp-ring-clamp", defId: "enemy_barrier", x: 2, y: 2, rotation: 1 },
    // Gentle chip: Heavy → pipe → cannon, 3 dmg on ticks 3, 6, 9…
    { instanceId: "l08-sp-chip-core", defId: "enemy_heavy_emitter", x: 2, y: 3, rotation: 0 },
    { instanceId: "l08-sp-chip-pipe", defId: "enemy_conduit", x: 2, y: 4, rotation: 0 },
    { instanceId: "l08-sp-chip-gun", defId: "enemy_cannon", x: 2, y: 5, rotation: 0 },
  ],
  scriptedEvents,
};
