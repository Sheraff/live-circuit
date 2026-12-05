import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 2 — RIGHT TURN (Intro, 3×3 XS)
 *
 * Pedagogical goal: pieces rotate (`click` / `R` / `Q`), and rotation steers the flow.
 *
 * Player board (3×3, y=0 front row facing the rival):
 *   y=0:  .    DMG    .     Rail Cannon at (1,0), rot 0 (in S), locked
 *   y=1:  .     ?   ← PLS   Empty corner at (1,1); Pulse Core at (2,1), rot 3 (out W), locked, primed (2)
 *   y=2:  .     .     .
 *
 * Parts Bin: exactly one `elbow_pipe` (default rot 0 is S → E).
 * Required corner at (1,1) is E → N (`rotation: 3, flipped: false`) — a non-default right-hand
 * turn, so the player MUST rotate at least once (`rot 0` spills!) and NEVER needs `F` flip.
 *
 * Rival — Corner Bench (3×3, y=2 front row facing the player, 180° rotational twin):
 *   y=0:  .     .     .
 *   y=1: PLS → ELB    .     Pulse Core at (0,1), rot 3 (out E) → Elbow Pipe at (1,1), rot 3 (W → S)
 *   y=2:  .    DMG    .     Rail Cannon at (1,2), rot 0 (in N)
 *
 * Pacing (player 10 HP, rival 6 HP):
 * - Rival hits for 2 on odd ticks (3, 5, 7, 9, 11): passive / mis-rotated play loses on tick 11.
 * - Intended Turn-1 placement at (1,1) rot 3 hits for 2 on ticks 2, 4, 6 → victory on tick 6 (6/10 HP).
 * - Dropping unrotated on Turn 1 (spill on tick 1) and rotating to rot 3 on Turn 2 still wins on tick 8.
 */
export const ARC1_L02_RIGHT_TURN: EncounterDefinition = {
  id: "arc1-02-right-turn",
  name: "Right Turn",
  subtitle: "Turn the corner",
  difficulty: 1,
  arcId: "arc-1",
  levelIndex: 2,
  levelKind: "intro",
  hints: [
    "Your Pulse Core points left into the empty center tile, and your Rail Cannon waits just above that tile — the current has to turn the corner.",
    "Place the Elbow Pipe in the center and rotate it (click, R or Q) until it takes the current in from the right and sends it up into the cannon — no red caps.",
  ],
  description:
    "Corner Bench bends its current through an Elbow Pipe right across the gap. Drop your Elbow Pipe into the center corner and rotate it (click, R, or Q) until the Pulse Core feeds straight into your Rail Cannon.",
  boardWidth: 3,
  boardHeight: 3,
  playerMaxHp: 10,
  enemyMaxHp: 6,
  playerMaxMana: 2,
  playerStarterPieces: [
    {
      instanceId: "l02-player-core",
      defId: "pulse_core",
      x: 2,
      y: 1,
      rotation: 3,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    {
      instanceId: "l02-player-cannon",
      defId: "rail_cannon",
      x: 1,
      y: 0,
      rotation: 0,
      locked: true,
    },
  ],
  playerTrayDefIds: ["elbow_pipe"],
  enemyInitialPieces: [
    {
      instanceId: "l02-rival-core",
      defId: "enemy_emitter",
      x: 0,
      y: 1,
      rotation: 3,
    },
    {
      instanceId: "l02-rival-elbow",
      defId: "enemy_elbow",
      x: 1,
      y: 1,
      rotation: 3,
    },
    {
      instanceId: "l02-rival-cannon",
      defId: "enemy_cannon",
      x: 1,
      y: 2,
      rotation: 0,
    },
  ],
  scriptedEvents: [],
};
