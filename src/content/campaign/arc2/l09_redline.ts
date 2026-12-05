import type { EncounterDefinition, ScriptedEnemyEvent } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 9 — REDLINE (Pre-Boss Open Showpiece, M/L 7×6, wins on ticks 37–49).
 *
 * Aha: "The same mega-orb can be my sword OR my shield — and a Split Guard turns one reactor cascade
 * into BOTH at once! (And two Echo Frames around one Shuttle 2× quadruple every orb, hands-free.)"
 *
 * Player board: open 7×6 yard, ONLY the primed Pulse Core is locked (3,5) — its 2-orb leaves on
 * tick 1, then a fresh 2 every odd tick. 5 mana a turn, 70 HP. Bin (25): 2 Combiners, Shuttle 2×,
 * Skim Pipe, 2 Echo Frames, Split Guard, Alternator Gate, Splitter, Rail Spur, 2 Momentum Bends,
 * 5 Elbow Pipes, 4 Straight Pipes, 2 Rail Cannons, 2 Aegis Clamps. ZERO Overclock Arm, Flywheel
 * Base or Cryo Rail.
 *
 * Deliberately NO loose Momentum Rails: with Spur + 2 Rails + 2 Bends a straight Pulse line hits 23,
 * and 23 → Skim → Shuttle 2× = 44 every 2 ticks (~790 by tick 43) — a straight line would out-damage
 * every reactor before Redline's cascade. With Spur + 2 Bends the best straight line is 22–24 every
 * 2 ticks (≤ 438 by tick 43), and those same 4 Momentum tiles are worth far more INSIDE a ring.
 *
 * Rival — *Redline* (flows South, front row y=5), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5   x=6
 *   y=0    .     .     .    PLS    .     .     .      Redline's reactor: the 8-tick Skim-Shuttle
 *   y=1    .     .     .    CMB ◀ VLV ▶  ═  ▶ DMG     ring from Flywheel, mirrored. PLS → CMB →
 *   y=2   HVY    .    ELB ◀ SKM    ║                   SKM → track A → ELB → ELB → 2 pipes → VALVE
 *   y=3    ║     .   [2×B][2×A]    ║                   (4,1) → back into CMB. The skimmed 1 rides
 *   y=4    ║     .    SHD   ELB ▶ ELB                  track B into its barrier: ⛨2 on EVEN ticks.
 *   y=5   DMG    .     .     .     .     .     .      Chip gun (x=0): Heavy → 2 pipes → cannon,
 *                                                        3 dmg on ticks 4, 7, 10… (≈1 per tick).
 *
 *   Its four trains climb visibly every lap: 2 → 6 → 14 → 30 → 62 → 126.
 *
 * THE REDLINE (forecast on the Time Spine from turn 39): the valve flips (F) East into the Rail
 * Cannon on turn 42 — 62 on tick 43 and 62 on tick 45 (+ the 3-dmg chip on 43). It snaps shut on
 * turn 46 (the last two trains keep spinning) and flips again on turn 54: 126 on ticks 55 and 57.
 * At ~28 HP by tick 43, one unshielded 62 is lethal.
 *
 * The intended ring — Momentum Reactor (8 ticks, 4 trains, 15 mana = turns 1–3 at 5 mana):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=1    .     .    MBN ◀ MBN    .       MBN (3,1) S → W (+1) · MBN (2,1) E → S (+2)
 *   y=2    .     .   SPUR  [2×A][2×B]      SPUR (2,2)–(2,3) flowing South (+3, +4)
 *   y=3    .     .   SPUR   SKM ▶ ELB      SKM (3,3) main N, tap E · ELB (4,3) W → N into track B
 *   y=4    .    DMG ◀ VLV ▶ CMB    .       VALVE (2,4): N → E into CMB (3,4: S + W → N); F → W
 *   y=5    .     .     .    PLS    .
 *
 *   Every lap: v → +2 (fresh core orb) → −1 (skim) → ×2 → +10 (Momentum) = 2v + 12. The valve emits
 *   36 → 84 → 180 → 372 (a plain-pipe ring only reaches 14 → 30 → 62: too slow, it dies on tick 43
 *   or 55). Trains reach the valve on odd ticks — the same beat as Redline's cascade.
 *
 * Verified wins (see the tests; every build is placed at 5 mana a turn):
 *   A · SHIELD, THEN SWORD (two valves): Aegis Clamp West of the valve (1,4); Combiner (4,1) (W + S
 *       → N) above track B's output and a Rail Cannon (4,0). F the valve on turn 42 (⛨372 eats the
 *       62 on tick 43, ⛨372 the 62 on 45), F the top Momentum Bend (3,1) on turn 43 (it now turns
 *       East): 365 on tick 44, 749 on tick 46 → victory tick 46 with 28 HP. (One-valve variant: swap
 *       the Clamp for a Rail Cannon on turn 46 → 372 + 756 → victory tick 49.)
 *   B · SPLIT GUARD: valve → Elbow (1,4) E → N → Split Guard (1,3) (clamp West at (0,3)) → Rail
 *       Cannon (1,2). The splitter fires one tick after the orb lands, which shifts it onto the
 *       cascade beat. F on turn 38: 90 (⛨90), 186 (⛨186 eats 62 + 3), 186 (⛨186 eats 62), 186 →
 *       victory tick 47 with 28 HP. (F on turn 40 wins on 49; F on 36 spends the 180s too early.)
 *   C · RACE (sword only): Rail Cannon West of the valve; F on turn 30, 32, 34 or 36 → 84/180/180/
 *       180…, Redline falls on tick 37–41, before its valve ever opens. F on turn 28 dumps the lap-3
 *       trains (84) too early: Redline survives on 24 HP and kills you on tick 43.
 *   C2 · TWIN ECHO QUADRUPLER (hands-free): Pulse → Momentum Bend → Spur → Bend (12) → Alternator →
 *       two Echo Frames wrapping both tracks of one Shuttle 2× → two Rail Cannons: each orb doubles
 *       on BOTH passes (×4): 48 + 48 every 4 ticks → victory tick 39, zero flips.
 *
 * Why everything else loses (all verified in the tests): passive play and a held reactor die to the
 * tick-43 cascade; a straight Momentum → Skim → Shuttle ping-pong (22 every 2 ticks) or Alternator →
 * Shuttle line (24 every 2 ticks) leaves Redline on 182 / 162 HP and a ⛨22 is no answer to a 62;
 * dumping the 372s into a cannon ON the cascade beat leaves Redline on 228 and you dead; a plain-pipe
 * ring races to 110 damage, or clamps the 62s and then dies to the 126s on tick 55.
 */

export const REDLINE_FLIP_TURN = 42;
export const REDLINE_SHUT_TURN = 46;
export const REDLINE_SECOND_FLIP_TURN = 54;

const VALVE = "l09-rl-valve";
const FLIP = "Redline hits the redline! It flips (F) its valve into its Rail Cannon — 62 on tick 43, 62 on tick 45.";
const SHUT = "Redline snaps its valve shut — its last two trains keep climbing toward 126…";
const SECOND = "Redline redlines again: its valve flips open — 126 on tick 55, 126 on tick 57!";

/** Valve (4,1): South → West back into the Combiner; flipped, South → East into the Rail Cannon. */
const scriptedEvents: ScriptedEnemyEvent[] = [
  { turn: REDLINE_FLIP_TURN, announcement: FLIP, action: { type: "rotate_piece", instanceId: VALVE, rotation: 2, flipped: false } },
  { turn: REDLINE_SHUT_TURN, announcement: SHUT, action: { type: "rotate_piece", instanceId: VALVE, rotation: 2, flipped: true } },
  {
    turn: REDLINE_SECOND_FLIP_TURN,
    announcement: SECOND,
    action: { type: "rotate_piece", instanceId: VALVE, rotation: 2, flipped: false },
  },
];

export const REDLINE: EncounterDefinition = {
  id: "arc2-09-redline",
  name: "Redline",
  subtitle: "Sword or shield — or both",
  difficulty: 5,
  arcId: "arc-2",
  levelIndex: 9,
  // Pre-Boss Showpiece. `EncounterDefinition.levelKind` has no "preboss" variant yet.
  levelKind: "mid",
  hints: [
    "Watch Redline's reactor: four orb trains doubling every lap, 2 → 6 → 14 → 30 → 62. The Time Spine shows its valve flip three ticks ahead: on turn 42 it fires a 62 at you on tick 43 and another on tick 45 (and its last two trains come back as 126s on ticks 55 and 57). By then its chip gun has you near 28 HP — one unshielded 62 ends it. Neither a straight Momentum → Shuttle line (~24/2t) nor a bare L08-style ring without Momentum drops 600 HP in time — you need Momentum woven INTO your reactor (or upstream of a Twin Echo) so your trains out-climb Redline.",
    "Build your own Skim-Shuttle ring (Combiner → Skim Pipe → Shuttle 2×: track A loops back to the Combiner, the skimmed 1 crosses track B), and run the way back through your two Momentum Bends and the Rail Spur: +10 every lap, so the trains read 36 → 84 → 180 → 372. Make a corner elbow your valve (F), then give the mega-orb a job. Sword: dump it into a Rail Cannon before tick 43 (not before turn 30 — 84s are wasted). Shield: flip it into an Aegis Clamp so it lands ON ticks 43 and 45, then send the rest into a cannon. Both: a Split Guard + Rail Cannon turns each orb into half shield, half damage (it splits one tick after the orb lands, so put one elbow in front). Or run a hands-free Twin Echo: feed a 12-orb from your Momentum run (Bend → Rail Spur → Bend) into an Alternator feeding two Echo Frames wrapped around both Shuttle 2× tracks (48 dmg every 4 ticks, zero flips).",
    "Verified (5 mana a turn): turn 1 — Combiner directly above your Pulse Core, flipped to take South + West; Skim Pipe above it (tap East); Elbow right of the Skim turning West → North. Turn 2 — Shuttle 2× above the Skim (track B over that Elbow); Momentum Bend above track A turning West; Momentum Bend left of it turning South. Turn 3 — Rail Spur below that Bend flowing South; Elbow at its foot turning North → East into the Combiner (your valve); Rail Cannon left of the valve, facing East. On turn 32 hover the valve and press F: 180 lands on ticks 33, 35, 37 and 39 — Redline (600) falls on tick 39 before its valve ever opens. (Shield line instead: Aegis Clamp there, F on turn 42, then swap in the Rail Cannon on turn 46 — victory on tick 49.)",
  ],
  description:
    "Redline spins the Skim-Shuttle reactor you built last level, in plain sight: four trains climbing 2 → 6 → 14 → 30 → 62. On turn 42 it flips its valve at you — 62 on tick 43, 62 on tick 45, and two 126s on ticks 55 and 57. Build your own ring (Momentum inside it climbs faster: 36 → 84 → 180 → 372) and decide what the mega-orb is for: a sword (race it into a Rail Cannon before tick 43), a shield (flip it into an Aegis Clamp on the cascade beats, then into a cannon), or both at once with a Split Guard.",
  boardWidth: 7,
  boardHeight: 6,
  playerMaxHp: 70,
  enemyMaxHp: 600,
  playerMaxMana: 5,
  playerStarterPieces: [
    {
      instanceId: "l09-pulse-core",
      defId: "pulse_core",
      x: 3,
      y: 5,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
  ],
  playerTrayDefIds: [
    "combiner",
    "combiner",
    "shuttle_doubler",
    "skim_pipe",
    "echo_frame",
    "echo_frame",
    "split_guard",
    "alternator_gate",
    "splitter_wedge",
    "momentum_bar",
    "momentum_elbow",
    "momentum_elbow",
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
    // Redline's reactor: 8-tick Skim-Shuttle ring (Pulse → Combiner → Skim → track A → around → valve).
    { instanceId: "l09-rl-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "l09-rl-combiner", defId: "enemy_combiner", x: 3, y: 1, rotation: 0, flipped: true },
    { instanceId: "l09-rl-skim", defId: "enemy_skim_pipe", x: 3, y: 2, rotation: 0 },
    { instanceId: "l09-rl-skim-elbow", defId: "enemy_elbow", x: 2, y: 2, rotation: 1, flipped: true },
    { instanceId: "l09-rl-shuttle", defId: "enemy_shuttle_doubler", x: 3, y: 3, rotation: 0 },
    { instanceId: "l09-rl-ring-turn", defId: "enemy_elbow", x: 3, y: 4, rotation: 0, flipped: true },
    { instanceId: "l09-rl-ring-up", defId: "enemy_elbow", x: 4, y: 4, rotation: 3, flipped: true },
    { instanceId: "l09-rl-ring-p1", defId: "enemy_conduit", x: 4, y: 3, rotation: 2 },
    { instanceId: "l09-rl-ring-p2", defId: "enemy_conduit", x: 4, y: 2, rotation: 2 },
    { instanceId: VALVE, defId: "enemy_elbow", x: 4, y: 1, rotation: 2, flipped: true },
    // The cascade line: valve → pipe → Rail Cannon (the pipe puts the hits on odd ticks).
    { instanceId: "l09-rl-feed", defId: "enemy_conduit", x: 5, y: 1, rotation: 3 },
    { instanceId: "l09-rl-cannon", defId: "enemy_cannon", x: 6, y: 1, rotation: 3 },
    // The skimmed 1 → track B → ⛨2 on every even tick.
    { instanceId: "l09-rl-barrier", defId: "enemy_barrier", x: 2, y: 4, rotation: 0 },
    // Chip gun: Heavy → 2 pipes → cannon, 3 dmg on ticks 4, 7, 10…
    { instanceId: "l09-gun-core", defId: "enemy_heavy_emitter", x: 0, y: 2, rotation: 0 },
    { instanceId: "l09-gun-pipe-1", defId: "enemy_conduit", x: 0, y: 3, rotation: 0 },
    { instanceId: "l09-gun-pipe-2", defId: "enemy_conduit", x: 0, y: 4, rotation: 0 },
    { instanceId: "l09-gun-cannon", defId: "enemy_cannon", x: 0, y: 5, rotation: 0 },
  ],
  scriptedEvents,
};
