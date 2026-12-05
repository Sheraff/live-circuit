import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 4 — DOUBLE TIME (Intro, S 5×4, wins on tick 9).
 *
 * Aha: "Add first, double last. `(2 + 1 + 2) × 2 = 10` punches through a 7-shield; `(2 + 1) × 2 + 1 = 7`
 * bounces off it." The Overclock Arm is bolted down; the only question is which corner goes in the socket
 * between the rail and its 2×: the Momentum Bend (accelerate, THEN double) or the plain Elbow Pipe (double
 * first, and the Bend can only add +1 after the Arm's elbow).
 *
 * Player board (flows North, y=0 = front row). Locked: Pulse Core, Momentum Rail, Overclock Arm; `###` is a
 * dead socket (blocked cell) under the 2×.
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     ▣     .     .        ▣  = the Arm's Armor counterweight
 *   y=1    .     ?  ─▶ 2× ─▶  ┐     .        ?  = THE socket: rail output, the 2×'s only open input
 *   y=2    .    MOM   ###    X     Y        X  = where the Arm's elbow fires (South)
 *   y=3    .    PLS    .     .     .
 *
 * Bin (3 cards, 4 mana per turn): Momentum Bend (1), Elbow Pipe (1), Rail Cannon (2).
 *
 *   RIGHT order (3 mana): Bend in `?`, Cannon in `X` facing South —
 *     2 → rail 3 → bend 5 → 2× 10 → elbow → DMG 10 (ticks 7, 9, …).
 *   (Same order with the Pipe as a spare corner in `X` and the Cannon in `Y`: 10s on ticks 8, 10, … .)
 *   WRONG order (4 mana): Pipe in `?`, Bend in `X` turning East, Cannon in `Y` —
 *     2 → rail 3 → pipe 3 → 2× 6 → elbow (streak reset) → bend 7 → DMG 7 (ticks 8, 10, …).
 *
 * Why it's airtight:
 *   - The Arm is locked, so no orb can be doubled twice (the Arm can't be relocated in front of an orb that
 *     already left it), and the locked column x=2 (counterweight, 2×, dead socket) plus the core/rail wall
 *     split the free cells into a pre-2× region and a post-2× region that never touch — nothing can loop
 *     back into the 2×, and the dead socket kills the Arm's 2×2 doubling ring.
 *   - The only free momentum tile is the one Bend (its partner rail is locked), so it can't ping-pong; the
 *     engine also drops the streak of any orb whose piece is re-oriented.
 *   - Without leaving the Bend before the 2×, every static machine tops out at 7 (3, 4, 5, 6 or 7), and
 *     Double-Down holds ⛨ 7 on EVERY tick from tick 4 — only a 10 deals damage (3 through the ⛨ 7).
 *
 * Rival — *Double-Down* (static, flows South, y=3 = front row), 100% real `rivalTwin` hardware, running the
 * player's two orders on its own board:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   EMT   EMT    ▣    2× ◀── EMT      Lane A (far right, DOUBLE FIRST): EMT → 2× 4 → elbow → bend 5 →
 *   y=1   +2    MOM    ▣     └──▶ MBN        rail 7 → far-right Clamp: ⛨ 7 on EVEN ticks 4, 6, 8, … (its
 *   y=2   MOM   MBN ─▶ 2× ──▶ ┐    MOM        2× is primed with an already-doubled 4 for tick 4)
 *   y=3   MBN ─▶ SHD    .    DMG   SHD      Lane B (centre, ACCELERATE FIRST): EMT → rail 3 → bend 5 → 2× 10 →
 *                                             elbow → Cannon (x=3): a 10-hit on EVEN ticks 6, 8, 10, …
 *                                           Lane D (far left, cover): EMT → +2 4 → rail 5 → bend 7 → the
 *                                             left Clamp (x=1): ⛨ 7 on ODD ticks 5, 7, 9, …
 *
 * HP / pacing (you 54, Double-Down 6, 4 mana): Double-Down's 10s land on ticks 6, 8, 10, 12, 14 and the
 * sixth (tick 16) kills you.
 *   - Right order on turn 1: 10s land on ticks 7 and 9 (3 + 3 through ⛨ 7) → victory on tick 9 at 34 HP.
 *   - Wrong order, watch the first 7 bounce on tick 8, rebuild on turn 9 or 10 (pull the Pipe, move the
 *     Bend into the socket and the Cannon into `X`): 10s on ticks 13 and 15 → victory on tick 15 at 4 HP.
 *     Rebuilding on turn 11 or later is one orb too late → dead on tick 16.
 *   - Passive / wrong order kept / Pipe-into-Arm only / Bend only / Cannon only: 0 damage → dead on tick 16.
 */
export const DOUBLE_TIME: EncounterDefinition = {
  id: "arc2-04-double-time",
  name: "Double Time",
  subtitle: "Add first, double last",
  difficulty: 3,
  arcId: "arc-2",
  levelIndex: 4,
  levelKind: "intro",
  hints: [
    "Double-Down holds ⛨ 7 on every tick, so a 7-orb bounces completely. Doubling last beats doubling first: (2 + 1 + 2) × 2 = 10 punches through, while (2 + 1) × 2 + 1 = 7 bounces.",
    "The corner socket directly above your locked Momentum Rail feeds the Overclock Arm's 2× input — put the Momentum Bend there so the orb reaches 5 before doubling to 10.",
    "Turn 1: place the Momentum Bend directly above the locked Momentum Rail (turning East into the 2×), and place the Rail Cannon directly below the Arm's right-hand elbow (rotated 180° to catch its southbound 10-orb). Leave the Elbow Pipe in the Bin.",
  ],
  description:
    "Double-Down runs your two possible orders on its own board. Trace its far-right Clamp backward: 2 doubled FIRST is 4, then +1 and +2 — only 7. Trace its Cannon backward: 2 + 1 + 2 = 5, THEN doubled — 10. Its Clamps hold ⛨ 7 on every beat from tick 4, so only a 10 gets through. Your Overclock Arm is bolted down: whichever corner sits between your rail and its 2× decides the order. Momentum Bend there: (2 + 1 + 2) × 2 = 10. Elbow Pipe there, Bend after the Arm: (2 + 1) × 2 + 1 = 7.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 54,
  enemyMaxHp: 6,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "l04-core", defId: "pulse_core", x: 1, y: 3, rotation: 0, locked: true },
    { instanceId: "l04-rail", defId: "momentum_straight", x: 1, y: 2, rotation: 0, locked: true },
    { instanceId: "l04-arm", defId: "overclock_arm", x: 2, y: 1, rotation: 0, locked: true },
  ],
  playerBlockedCells: [{ x: 2, y: 2 }],
  playerTrayDefIds: ["momentum_elbow", "elbow_pipe", "rail_cannon"],
  enemyInitialPieces: [
    // Lane A — DOUBLE FIRST (far right): 2 → 2× 4 → elbow → bend 5 → rail 7 → ⛨ 7 on every even tick from 4.
    { instanceId: "l04-dd-wrong-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 1 },
    {
      instanceId: "l04-dd-wrong-arm",
      defId: "enemy_overclock_arm",
      x: 3,
      y: 0,
      rotation: 0,
      flipped: true,
      initialOrbs: [{ cellIndex: 0, value: 4 }],
    },
    { instanceId: "l04-dd-wrong-bend", defId: "enemy_momentum_elbow", x: 4, y: 1, rotation: 3 },
    { instanceId: "l04-dd-wrong-rail", defId: "enemy_momentum_straight", x: 4, y: 2, rotation: 0 },
    { instanceId: "l04-dd-wrong-clamp", defId: "enemy_barrier", x: 4, y: 3, rotation: 0 },
    // Lane B — ACCELERATE FIRST (centre): 2 → rail 3 → bend 5 → 2× 10 → elbow → a 10-hit on every even tick from 6.
    { instanceId: "l04-dd-right-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "l04-dd-right-rail", defId: "enemy_momentum_straight", x: 1, y: 1, rotation: 0 },
    { instanceId: "l04-dd-right-bend", defId: "enemy_momentum_elbow", x: 1, y: 2, rotation: 0, flipped: true },
    { instanceId: "l04-dd-right-arm", defId: "enemy_overclock_arm", x: 2, y: 2, rotation: 3 },
    { instanceId: "l04-dd-right-cannon", defId: "enemy_cannon", x: 3, y: 3, rotation: 0 },
    // Lane D — odd-beat cover (far left): 2 → +2 4 → rail 5 → bend 7 → ⛨ 7 on every odd tick from 5.
    { instanceId: "l04-dd-cover-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "l04-dd-cover-boost", defId: "enemy_adder", x: 0, y: 1, rotation: 0 },
    { instanceId: "l04-dd-cover-rail", defId: "enemy_momentum_straight", x: 0, y: 2, rotation: 0 },
    { instanceId: "l04-dd-cover-bend", defId: "enemy_momentum_elbow", x: 0, y: 3, rotation: 0, flipped: true },
    { instanceId: "l04-dd-cover-clamp", defId: "enemy_barrier", x: 1, y: 3, rotation: 3 },
  ],
  scriptedEvents: [],
};
