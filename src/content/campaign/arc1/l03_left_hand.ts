import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 3 — LEFT HAND (Intro, S 4×4, 6–8 ticks).
 *
 * Aha: "some shapes are chiral and need mirroring (`F`); no rotation of a Corner Core can ever
 * match its mirror image."
 *
 * `core_elbow` (Corner Core) is a 2×1 welded module: a Pulse Core at `(0, 0)` firing East into
 * an Elbow Pipe at `(1, 0)` exiting North (`E → N`, a left-hand turn). Its four unflipped
 * rotations are ALL left-hand turns (`E→N`, `S→E`, `W→S`, `N→W`); pressing `F` mirrors it into
 * the four right-hand turns (`W→N`, `N→E`, `E→S`, `S→W`).
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0   .    DMG    .     .        DMG = Rail Cannons (locked, in S) at (1,0) and (2,2)
 *   y=1  ███  [ELB]◀[PLS]   .        ███ = structural pylons at (0,1) and (1,3) boxing each slot
 *   y=2   .     .    DMG    .        [ELB]◀[PLS] = flipped Corner Cores (rot 0, flipped: true)
 *   y=3   .    ███  [ELB]◀[PLS]                    anchored at (2,1) and (3,3)
 *
 * Why unflipped Corner Cores can NEVER fire a single orb into either cannon:
 *   To feed a North-facing Rail Cannon at `(cx, cy)`, a tile at `(cx, cy + 1)` must have an open
 *   North port. Checking all four unflipped rotations of `core_elbow`:
 *     - rot 0 (elbow out N): requires its Core at `(cx - 1, cy + 1)` — blocked by the pylon!
 *     - rot 1 (elbow port N): requires its Core at `(cx, cy)` — collides with the cannon!
 *     - rot 2 (core W, elbow E↔S): neither cell has a North port!
 *     - rot 3 (core out N): requires its Elbow at `(cx, cy)` — collides with the cannon!
 *   ONLY `flipped: true, rotation: 0` (Core at `(cx + 1, cy + 1)` out W → Elbow at `(cx, cy + 1)`
 *   out N) aligns with either cannon — and a single press of `F` before dropping snaps straight in
 *   with zero extra rotations!
 *
 * Rival (*Mirror Rig*, static, 100% honest `rivalTwin` hardware — 180° rotational twin):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0  PLS ▶ ELB   ███    .        Two Pulse Cores (rot 3 → out E) → Elbow Pipes (rot 3 → W→S)
 *   y=1   .    DMG    .     .        → Rail Cannons (in N), with mirrored pylons at (2,0) & (3,2).
 *   y=2   .    PLS ▶ ELB   ███       0 spills, 0 clashes; hits for 2 + 2 = 4 on ticks 3, 5, 7, 9…
 *   y=3   .     .    DMG    .
 *
 * Pacing (player 16 HP, rival 8 HP, 4 mana = both 2M Corner Cores affordable on turn 1):
 *   - Passive / any unflipped poses: 0 damage → defeat on tick 9 (4 × 4 = 16).
 *   - One flipped Corner Core only: hits 2 on ticks 4, 6, 8 = 6 < 8 → defeat on tick 9.
 *   - Both flipped Corner Cores on turn 1: hits 4 on ticks 4, 6 → victory on tick 6 at 8/16 HP.
 *   - Staggered (turn 1 + turn 2): hits 2 on ticks 4, 5, 6, 7 → victory on tick 7 at 4/16 HP.
 *   - Learning room (turn 2 + turn 3): hits 2 on ticks 5, 6, 7, 8 → victory on tick 8 at 4/16 HP.
 */
export const LEFT_HAND: EncounterDefinition = {
  id: "arc1-03-left-hand",
  name: "Left Hand",
  subtitle: "Some shapes need a mirror",
  difficulty: 1,
  arcId: "arc-1",
  levelIndex: 3,
  levelKind: "intro",
  hints: [
    "Spin a Corner Core with R or Q all you like — its elbow always bends the same way around its core, so the pylons block every unflipped angle beneath your cannons.",
    "Pick up a Corner Core from the Parts Bin and press F to mirror it so its elbow sits on the left side and points straight up into a Rail Cannon.",
    "Drop one mirrored Corner Core directly under the upper Rail Cannon and the second directly under the lower Rail Cannon (both fit on turn 1). One lane alone is too slow to beat the Mirror Rig.",
  ],
  description:
    "A Corner Core is a Pulse Core welded to an Elbow Pipe — and no matter how you spin it, it always bends the same way. Both of your Rail Cannons sit with a pylon boxing their left side, so an unflipped Corner Core can never reach them. Press F to mirror each Corner Core and snap both into place beneath your cannons.",
  boardWidth: 4,
  boardHeight: 4,
  playerMaxHp: 16,
  enemyMaxHp: 8,
  playerMaxMana: 4,
  playerBlockedCells: [
    { x: 0, y: 1 },
    { x: 1, y: 3 },
  ],
  enemyBlockedCells: [
    { x: 2, y: 0 },
    { x: 3, y: 2 },
  ],
  playerStarterPieces: [
    { instanceId: "l03-cannon-a", defId: "rail_cannon", x: 1, y: 0, rotation: 0, locked: true },
    { instanceId: "l03-cannon-b", defId: "rail_cannon", x: 2, y: 2, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["core_elbow", "core_elbow"],
  enemyInitialPieces: [
    { instanceId: "mirror-core-a", defId: "enemy_emitter", x: 0, y: 0, rotation: 3 },
    { instanceId: "mirror-elbow-a", defId: "enemy_elbow", x: 1, y: 0, rotation: 3 },
    { instanceId: "mirror-cannon-a", defId: "enemy_cannon", x: 1, y: 1, rotation: 0 },
    { instanceId: "mirror-core-b", defId: "enemy_emitter", x: 1, y: 2, rotation: 3 },
    { instanceId: "mirror-elbow-b", defId: "enemy_elbow", x: 2, y: 2, rotation: 3 },
    { instanceId: "mirror-cannon-b", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
