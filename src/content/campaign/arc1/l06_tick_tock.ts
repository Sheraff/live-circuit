import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 6 — TICK-TOCK (Intro, S 5×4, 8–15 ticks).
 *
 * Aha: "an `Alternator Gate` sends its orbs straight, side, straight, side… — straight FIRST. So
 * WHICH sink sits on which branch, and HOW FAR down each branch, decides what lands on which tick."
 *
 * Playtest fix: the old L6 locked the core, cannon and clamp around a 2-cell lane, so the gate and
 * pipe had exactly one place to go and the level was beatable without reading the gate. Now only the
 * Pulse Core is placed; the whole machine comes from the Bin, on an open board, and the two "obvious"
 * clean wirings both lose.
 *
 * Player board (flows North, y=0 = front row). Only the core is placed:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3    .     .    PLS    .     .      PLS = Pulse Core (locked, primed 2-orb): orb k leaves on tick 2k+1
 *
 * Bin: `Alternator Gate` (2), `Aegis Clamp` (2), `Rail Cannon` (2), `Straight Pipe` ×2 (1 each) — no
 * Elbow, no Shield Switch weld. 3 mana a turn (no carry-over) = one 2-cost module per turn, so the
 * machine takes three turns to build and the build order matters. Orb k reaches a tile `d` steps up
 * its path on tick 2k + d (one step per tick).
 *
 * Rival (*The Relay*, static, 100% real `rivalTwin` hardware):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    PLS    .     .      x=2: PLS → Shield Switch (S first, then W → SHD) → BST (+2) → DMG
 *   y=1    .    SHD ══ ALT   .     .          = heavy 4-hits on ticks 4, 8, 12 · Switch barrier on 5, 9, 13
 *   y=2    .     .    BST    .    PLS*    x=4: primed PLS* straight onto SHD = barrier on ticks 1, 2, 4, 6, 8…
 *   y=3    .     .    DMG    .    SHD
 *
 * Together: The Relay's 2-barrier is up on EVERY tick except ONE per beat — 3, 7, 11, 15, the tick right
 * before each heavy hit. Shots must land in those gaps (a plain 2 bounces off a 2-barrier), shields
 * must land ON the hits (4, 8, 12).
 *
 * The answer (gate on turn 1; mirror it with a flipped gate for the West side):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    DMG    .     .      orb 0 → gate → N (straight, first) → pipe → cannon: tick 3 ✓ gap
 *   y=1    .     .     ║     .     .      orb 1 → gate → E (side, second)  → clamp:          tick 4 ✓ hit
 *   y=2    .     .    ALT   SHD    .      … cannon 3, 7, 11 · clamp 4, 8, 12 (each branch fires every 4 ticks)
 *   y=3    .     .    PLS    .     .
 *
 *   Relay (6 HP) falls on tick 11; the player (6 HP) ends on 2 HP. Any build order works as long as
 *   the gate is down on turn 1 (it must catch orb 0), the pipe by turn 2, the cannon by turn 3 and
 *   the clamp by turn 4.
 *
 * Why every OTHER clean (zero-spill) wiring loses — the player has to read the gate:
 *   - Swapped jobs (clamp straight, cannon on the side): the clamp shields empty ticks 2, 6 and the
 *     cannon fires into the barrier on 4, 8 → defeat on tick 8.
 *   - Cannon straight but too close (no pipe): it fires on 2, 6 — barrier ticks → no damage.
 *   - Clamp one pipe out on the side: shields on 5, 9 — one tick late, every heavy hit lands.
 *   - Pipe under the gate (whole machine one row up): every beat slides 1 tick → defeat.
 *   - Gate placed after turn 1: orb 0 spills, the gap at 3 is lost, the switch is out of step.
 *   - Pure cannon (no gate): 3, 7, 11 slip through, but the unshielded 4-hits kill on tick 8.
 * An exhaustive search over every connected wiring × every build schedule (tests) finds only the
 * East/West mirror pair winning.
 *
 * Hand-steering can't beat it: the Relay's board can't be touched (no Cryo in the Bin) and every
 * player orb stays a 2, so tick 11 is the earliest any line can land its third shot, and one clamp
 * can only soak 2 of each heavy hit — every win, steered or not, is exactly tick 11 at 2 HP. Swap-micro
 * (clamp onto the rail on hit turns) at best ties the hands-off gate while paying mana every beat.
 */
export const TICK_TOCK: EncounterDefinition = {
  id: "arc1-06-tick-tock",
  name: "Tick-Tock",
  subtitle: "Automate the rhythm",
  difficulty: 2,
  arcId: "arc-1",
  levelIndex: 6,
  levelKind: "intro",
  hints: [
    "The Relay's barrier drops on only one tick per beat — ticks 3, 7 and 11 — right before each heavy 4-hit on ticks 4, 8 and 12. Shots must land in those gaps; your shield must land on the hits.",
    "An Alternator Gate sends its first orb straight, the next to the side, and so on. Give the straight branch the cannon two tiles out (one pipe) and the side branch a clamp right next to the gate: shots land on 3, 7, 11 and shields on 4, 8, 12. The gate must be down on turn 1 to catch your very first orb.",
    "Turn 1: Alternator Gate directly above your Pulse Core, plus a Straight Pipe above the gate. Turn 2: Rail Cannon on top of the pipe. Turn 3: Aegis Clamp just right of the gate, turned to face it (or flip the gate with F and put the clamp on its left).",
  ],
  description:
    "The Relay's barrier is up on every tick but one per beat: the tick right before each heavy 4-hit. Your shots must slip through those gaps, and your Aegis Clamp must fire on the hits themselves. Build the machine on your Pulse Core: an Alternator Gate sends one orb straight, the next to its side, and so on — always straight first. Which branch feeds the Rail Cannon, which feeds the Clamp, and how long should each branch be? Count the ticks on the Time Spine (Tab) — every orb counts, starting with the first.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 6,
  enemyMaxHp: 6,
  playerMaxMana: 3,
  playerStarterPieces: [
    {
      instanceId: "l06-core",
      defId: "pulse_core",
      x: 2,
      y: 3,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
  ],
  playerTrayDefIds: ["alternator_gate", "aegis_clamp", "rail_cannon", "straight_pipe", "straight_pipe"],
  enemyInitialPieces: [
    // The heavy beat: its own Shield Switch alternates hit (S, via the +2 coil) and barrier (W).
    { instanceId: "l06-relay-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "l06-relay-switch", defId: "enemy_t_shield", x: 2, y: 1, rotation: 0 },
    { instanceId: "l06-relay-booster", defId: "enemy_adder", x: 2, y: 2, rotation: 0 },
    { instanceId: "l06-relay-cannon", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
    // The guard: a primed core straight onto a clamp = barrier on tick 1 and every even tick.
    {
      instanceId: "l06-relay-guard-core",
      defId: "enemy_emitter",
      x: 4,
      y: 2,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "l06-relay-guard", defId: "enemy_barrier", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
