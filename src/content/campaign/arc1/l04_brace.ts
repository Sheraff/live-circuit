import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 4 — BRACE (Intro, S 4×4, 8–14 ticks).
 *
 * Aha: "a shield only lasts ONE tick, so it has to arrive on the exact impact tick — read the Time
 * Spine and set the lane length so it does."
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0   DMG    .    [B]    .        DMG = Rail Cannon (locked, in S)
 *   y=1   PLS    .    [A]    .        PLS = Pulse Core (locked): 2 every 2 ticks → hits on ticks 3, 5, 7, 9, 11
 *   y=2    .     .    HVY    .        HVY = Heavy Core (locked, primed 3-orb): 3 every 3 ticks
 *   y=3    .     .     .     .        [A] / [B] = the two Aegis Clamp spots, one step apart
 *
 * Both producers are locked starters, so their beats are fixed from tick 1 (a placed Aegis Clamp has
 * no countdown: placing it late can never shift its phase — only the lane LENGTH can).
 * The primed Heavy Core's 3-orbs reach:
 *   - [A] (clamp on the core's nose, distance 1) on ticks 1, 4, 7, 10, 13 → always one tick EARLY;
 *   - [B] (Straight Pipe on [A], clamp on [B], distance 2) on ticks 2, 5, 8, 11, 14 → ON the beat.
 * Copying the attack lane's silhouette (core → sink, nose to nose) is exactly the wrong phase.
 *
 * Rival (*The Pendulum*, static): a Heavy Core (`enemy_heavy_emitter`, fires tick 1, every 3) straight
 * into its Rail Cannon (`enemy_cannon`) in column 2, so 3-damage hits land on ticks 2, 5, 8, 11, 14.
 * The first hit sits at `+2` on the turn-1 Spine; dropping Pipe + Clamp turns `↓ 3` into `↓ ⛨3` live.
 * Matching cadences (both period 3, value 3) means an aligned clamp blocks every hit completely.
 *
 * HP / pacing: the player has 9 HP (two misaligned hits are survivable, the third is lethal on tick 8);
 * the rival has 10 HP, so the locked attack lane wins on tick 11 if the player is still standing.
 *   - Passive / pure cannon race / clamp on the nose: defeat on tick 8 (rival dealt 9, player only 6).
 *   - Pipe + Clamp on turn 1: every hit blocked → victory on tick 11 at full HP.
 * Mana 3 = exactly Pipe (1) + Clamp (2) on the turn-1 decision.
 */
export const BRACE: EncounterDefinition = {
  id: "arc1-04-brace",
  name: "Brace",
  subtitle: "Time the barrier",
  difficulty: 2,
  arcId: "arc-1",
  levelIndex: 4,
  levelKind: "intro",
  hints: [
    "Open the Time Spine (Tab): The Pendulum's 3-hits land on ticks 2, 5, 8 and 11 — and an Aegis Clamp's shield only lasts the single tick it arrives.",
    "Every tile between your Heavy Core and the clamp delays the shield by one tick. Right on the core's nose it fires one tick early; one tile farther out, it lands exactly on every hit.",
    "On turn 1, put the Straight Pipe directly above your Heavy Core and the Aegis Clamp directly above that pipe. Every hit gets blocked, and your cannon finishes The Pendulum on tick 11.",
  ],
  description:
    "The Pendulum swings a heavy 3-hit every third tick — watch it on the Time Spine (Tab). An Aegis Clamp shields for one tick only, so it must land exactly on the impact. Each pipe in your lane delays the shield by one tick: line it up and let your cannon do the rest.",
  boardWidth: 4,
  boardHeight: 4,
  playerMaxHp: 9,
  enemyMaxHp: 10,
  playerMaxMana: 3,
  playerStarterPieces: [
    { instanceId: "l04-attack-core", defId: "pulse_core", x: 0, y: 1, rotation: 0, locked: true },
    { instanceId: "l04-attack-cannon", defId: "rail_cannon", x: 0, y: 0, rotation: 0, locked: true },
    {
      instanceId: "l04-guard-core",
      defId: "heavy_core",
      x: 2,
      y: 2,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 3 }],
    },
  ],
  playerTrayDefIds: ["aegis_clamp", "straight_pipe"],
  enemyInitialPieces: [
    { instanceId: "l04-pendulum-core", defId: "enemy_heavy_emitter", x: 2, y: 2, rotation: 0 },
    { instanceId: "l04-pendulum-cannon", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
