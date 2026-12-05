import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 3 — LEFT HAND (Intro, S 4×4, 6–8 ticks).
 *
 * Aha: "some shapes need mirroring (`F`); rotation alone can never make a left-hand turn."
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0   .     .    DMG    .        DMG  = Rail Cannons (locked, in S)
 *   y=1   .    PLS▶  [A]   ███       PLS▶ = Pulse Cores (locked, rot 1 → out E, both primed 2-orb)
 *   y=2   .     .    DMG    .        [A] [B] = the two corners: each needs a W → N elbow
 *   y=3   .    PLS▶  [B]   ███       ███  = structural pylons boxing each corner in
 *
 * Two identical, synchronized left-turn lanes: both cores are primed, so orbs reach corners A and
 * B on the very same ticks (1, 3, 5, …). The Elbow Pipe's four rotations are all right-hand turns
 * (`S→E`, `W→S`, `N→W`, `E→N`); only the mirrored pose (`flipped: true`, rotation 1 → `W→N`)
 * closes either circuit. Every unflipped pose leaks: `W→S` at A runs into the back of Cannon B,
 * `W→S` at B runs off the board, and the other three poses do not even accept the orb.
 *
 * Anti-micro: `playerMaxMana: 1` and the Bin holds exactly two Elbow Pipes (1M each). An
 * unflipped elbow can still be "micro'd" (catch in `W→S`, spend 1M to swing it to `E→N` on the
 * tick the orb must leave, spend 1M to swing it back before the next orb) — but that costs 1M on
 * EVERY turn for ONE lane, so the second lane necessarily stays dead. Half damage loses.
 *
 * Rival (*Mirror Rig*, static): the same machine turned to face you (180° point-mirror of the
 * player silhouette) — two Pulse Cores firing West into mirrored `enemy_elbow`s (`flipped: true`,
 * rotation 1 → `E→S`) and down into two Rail Cannons. Its two pylons mirror yours. It hits for
 * 2 + 2 = 4 on ticks 3, 5, 7 → a 12-HP player falls on tick 7.
 *
 * Intended line: turn 1 place a mirrored Elbow at A (or B); turn 2 place the second mirrored Elbow
 * at the other corner (turn 3 also still makes it). Hits: 2 on tick 2, 4 on tick 4, 4 on tick 6 →
 * the rival (10 HP) falls on tick 6 with the player at 4/12. One lane alone (flipped or micro'd)
 * deals 2 / 4 / 6 by ticks 2 / 4 / 6 and dies on tick 7.
 */
export const LEFT_HAND: EncounterDefinition = {
  id: "arc1-03-left-hand",
  name: "Left Hand",
  subtitle: "Some turns need a mirror",
  difficulty: 1,
  arcId: "arc-1",
  levelIndex: 3,
  levelKind: "intro",
  hints: [
    "Both corners need a LEFT turn — and no matter how you spin an Elbow Pipe, it only ever turns right.",
    "Mirror each Elbow with F, then rotate it until it takes the current from the left and sends it up into the cannon above. You can afford one per turn: fill both corners by turn 3, because one lane alone is too slow.",
  ],
  description:
    "The Mirror Rig's twin currents turn left — and so must yours. Spin your Elbow Pipes all you like: every rotation is a right-hand turn. Mirror them with F to bend both flows up into your cannons.",
  boardWidth: 4,
  boardHeight: 4,
  playerMaxHp: 12,
  enemyMaxHp: 10,
  playerMaxMana: 1,
  playerBlockedCells: [
    { x: 3, y: 1 },
    { x: 3, y: 3 },
  ],
  enemyBlockedCells: [
    { x: 0, y: 2 },
    { x: 0, y: 0 },
  ],
  playerStarterPieces: [
    {
      instanceId: "l03-core-a",
      defId: "pulse_core",
      x: 1,
      y: 1,
      rotation: 1,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "l03-cannon-a", defId: "rail_cannon", x: 2, y: 0, rotation: 0, locked: true },
    {
      instanceId: "l03-core-b",
      defId: "pulse_core",
      x: 1,
      y: 3,
      rotation: 1,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "l03-cannon-b", defId: "rail_cannon", x: 2, y: 2, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["elbow_pipe", "elbow_pipe"],
  enemyInitialPieces: [
    { instanceId: "mirror-core-a", defId: "enemy_emitter", x: 2, y: 2, rotation: 1 },
    { instanceId: "mirror-elbow-a", defId: "enemy_elbow", x: 1, y: 2, rotation: 1, flipped: true },
    { instanceId: "mirror-cannon-a", defId: "enemy_cannon", x: 1, y: 3, rotation: 0 },
    { instanceId: "mirror-core-b", defId: "enemy_emitter", x: 2, y: 0, rotation: 1 },
    { instanceId: "mirror-elbow-b", defId: "enemy_elbow", x: 1, y: 0, rotation: 1, flipped: true },
    { instanceId: "mirror-cannon-b", defId: "enemy_cannon", x: 1, y: 1, rotation: 0 },
  ],
  scriptedEvents: [],
};
