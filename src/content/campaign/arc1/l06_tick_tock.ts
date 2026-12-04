import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 6 — TICK-TOCK (Intro, S 4×4, 8–15 ticks).
 *
 * Aha: "the split I just made by hand (L5's clutch flip) comes back on a rhythm, and an
 * `Alternator Gate` makes it for me: straight, side, straight, side…"
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .    DMG    .     .      DMG = Rail Cannon (locked, in S): the starter attack lane
 *   y=1    .    [J2]   .     .      PLS = Pulse Core (locked, primed 2-orb): orbs leave on ticks 1, 3, 5, 7…
 *   y=2    .    [J1]  SHD    .      SHD = Aegis Clamp (locked, rot 1 = in W): fed ONLY from [J1]
 *   y=3    .    PLS    .     .      [J1] / [J2] = the two lane cells between core and cannon
 *
 * Bin: `Alternator Gate` + `Straight Pipe`, 3 mana = exactly both on turn 1. No `Elbow Pipe` (no
 * hand switch) and no `Shield Switch` weld (saved for L8). The lane needs TWO fillers, and only an
 * upright gate on [J1] (`S → N / E`) reaches both the cannon (N, via the pipe on [J2]) and the clamp
 * (E). A fresh gate always fires its straight (`N`) output first.
 *
 * The clamp is a locked starter, not a Bin piece (playtest fix): with a loose clamp, a player could
 * park the gate on [J2] and swap the clamp onto the rail on hit turns (moving the gate resets its
 * switch each time), beating the level without ever letting the gate alternate.
 *
 * The intended wiring mirrors the rival's own machine: **gate on [J1], pipe on [J2]**, left alone.
 *   - Orb 0 (leaves the core on tick 1): gate → N → pipe → cannon on tick 3.
 *   - Orb 1: gate → E → clamp on tick 4.  Orb 2: cannon on tick 7.  Orb 3: clamp on tick 8 …
 * Each branch fires every 4 ticks (Pulse period 2 × 2 branches): cannon 3, 7, 11 · clamp 4, 8, 12.
 *
 * Rival (*The Relay*, static, all real `rivalTwin` hardware) runs the same machine flowing South:
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .     .    PLS    .      PLS = enemy_emitter (2 every 2 ticks, fires tick 1)
 *   y=1    .    SHD ══ ALT   .      ALT+SHD = enemy_t_shield (Shield Switch: S first, then W → barrier)
 *   y=2    .     .    BST    .      BST = enemy_adder (Booster Coil, +2): 2 → 4
 *   y=3    .     .    DMG    .      DMG = enemy_cannon
 *
 *   Heavy 4-hits on ticks 4, 8, 12, 16 · barrier shields 2 on ticks 5, 9, 13 — a steady 4-tick beat.
 *
 * In phase, the player's clamp catches 2 of every 4-hit and the cannon slips between the rival's
 * barrier beats: Relay (6 HP) falls on tick 11, the player (6 HP) ends on 2 HP.
 *   - Passive: every orb spills, 4-hits land → defeat on tick 8.
 *   - Wrong slot (pipe on [J1], gate on [J2]) or a flipped gate: the side output misses the clamp → defeat t8.
 *   - Late gate (placed after orb 0 has spilled): the cannon falls onto the barrier beat → defeat t8.
 *   - Re-placing / re-seating the gate every beat (switch always N): no shields, extra shots hit the
 *     barrier, and re-seating a loaded gate drops its orb → defeat t8.
 *   - Hand-steering (re-seat the empty gate, rotate the loaded one to aim N at the clamp on hit
 *     turns) can at best TIE tick 11 / 2 HP, paying mana every hit turn. An exhaustive multi-turn
 *     search (tests) shows nothing beats the hands-off gate: tick 11 / 2 HP is the ceiling.
 */
export const TICK_TOCK: EncounterDefinition = {
  id: "arc1-06-tick-tock",
  name: "Tick-Tock",
  subtitle: "Automate the rhythm",
  difficulty: 2,
  arcId: "arc-1",
  levelIndex: 6,
  levelKind: "intro",
  description:
    "The Relay swings a heavy 4-hit every fourth tick and raises its barrier in between — its Shield Switch alternates for it. Do the same: an Alternator Gate sends one orb straight, the next to its side, and so on. It always fires straight first. Feed your Rail Cannon on one branch and the Aegis Clamp on the other, and line the beats up on the Time Spine (Tab).",
  boardWidth: 4,
  boardHeight: 4,
  playerMaxHp: 6,
  enemyMaxHp: 6,
  playerMaxMana: 3,
  playerStarterPieces: [
    {
      instanceId: "l06-core",
      defId: "pulse_core",
      x: 1,
      y: 3,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "l06-cannon", defId: "rail_cannon", x: 1, y: 0, rotation: 0, locked: true },
    // Locked beside [J1], fed from the West: only a gate on [J1] can reach it. Locking it keeps it
    // off the lane, so it can never be swapped onto the main rail on hit ticks.
    { instanceId: "l06-clamp", defId: "aegis_clamp", x: 2, y: 2, rotation: 1, locked: true },
  ],
  playerTrayDefIds: ["alternator_gate", "straight_pipe"],
  enemyInitialPieces: [
    { instanceId: "l06-relay-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "l06-relay-switch", defId: "enemy_t_shield", x: 2, y: 1, rotation: 0 },
    { instanceId: "l06-relay-booster", defId: "enemy_adder", x: 2, y: 2, rotation: 0 },
    { instanceId: "l06-relay-cannon", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
