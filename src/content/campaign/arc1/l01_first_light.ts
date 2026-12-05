import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 1 — FIRST LIGHT (Intro, XS 3×3, 4–8 ticks).
 *
 * Pedagogical goal: "the arrow (`▶`) has to point into the cup (`∪`)."
 * Teaches basic placement, `Straight Pipe`, red leak caps (spills), and pressing `Step` with zero prose.
 *
 * Player board (3×3, flows North, y=0 = front row facing the rival):
 *
 *        x=0   x=1   x=2
 *   y=0   .    DMG    .       DMG  = Rail Cannon (locked, rot 0 → in S)
 *   y=1   .    [ ]    .       [ ]  = 1-tile gap: bridge with Straight Pipe (rot 0 → S → N)
 *   y=2   .    PLS    .       PLS  = Pulse Core (locked, rot 0 → out N, primed 2-orb)
 *
 * Parts Bin: exactly one `straight_pipe` (cost 1) — zero loose cannons, so the player MUST bridge
 * the gap between the locked core and cannon. Any misaligned orientation (sideways `rot 1/3` or
 * upside-down `rot 2`) shows red leak caps and spills the primed orb on tick 1.
 *
 * Rival (*Test Rig 01*, 3×3, flows South, y=2 = front row facing the player):
 *
 *        x=0   x=1   x=2
 *   y=0   .    PLS    .       PLS  = Pulse Core (`enemy_emitter`, 2 every 2 ticks, out S)
 *   y=1   .   PIPE    .       PIPE = Straight Pipe (`enemy_conduit`, N → S)
 *   y=2   .    DMG    .       DMG  = Rail Cannon (`enemy_cannon`, in N)
 *
 * The rival displays a working, leak-free 180° mirror of the exact 3-tile grammar directly across
 * the gap using honest `rivalTwin` hardware, firing on odd ticks (3, 5, 7, 9, 11).
 *
 * Pacing (player 10 HP, rival 6 HP, 2 mana):
 * - Wired on Turn 1 (`straight_pipe` at `(1, 1)`, `rot 0`): player deals 2 on ticks 2, 4, 6 →
 *   **Victory on tick 6** with **6/10 HP** remaining.
 * - Misaligned on Turn 1 (spill on tick 1), rotated upright on Turn 2: **Victory on tick 8**
 *   with **4/10 HP** remaining.
 * - Passive play or permanently misaligned pipe: **Defeat on tick 11**.
 */
export const FIRST_LIGHT: EncounterDefinition = {
  id: "arc1-01-first-light",
  name: "First Light",
  subtitle: "Connect the current",
  difficulty: 1,
  arcId: "arc-1",
  levelIndex: 1,
  levelKind: "intro",
  hints: [
    "The arrow on your Pulse Core has to point into the cup on your Rail Cannon — something has to fill the empty tile between them.",
    "Drop the Straight Pipe in the gap so it runs straight up from core to cannon. Red caps mean it's leaking: rotate it (R) until they disappear, then press Step.",
  ],
  description:
    "Test Rig 01 is live across the bench. Bridge the gap from your Pulse Core to your Rail Cannon with the Straight Pipe and press Step to fire.",
  boardWidth: 3,
  boardHeight: 3,
  playerMaxHp: 10,
  enemyMaxHp: 6,
  playerMaxMana: 2,
  playerStarterPieces: [
    {
      instanceId: "l01-core",
      defId: "pulse_core",
      x: 1,
      y: 2,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    {
      instanceId: "l01-cannon",
      defId: "rail_cannon",
      x: 1,
      y: 0,
      rotation: 0,
      locked: true,
    },
  ],
  playerTrayDefIds: ["straight_pipe"],
  enemyInitialPieces: [
    { instanceId: "rig01-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "rig01-pipe", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "rig01-cannon", defId: "enemy_cannon", x: 1, y: 2, rotation: 0 },
  ],
  scriptedEvents: [],
};
