import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 4 — HEAD SWAP (Intro, S+ 5×4, wins on tick 17).
 *
 * Aha: "Shuttle 2×'s emerald head slides to the sibling track after every double — one lane is a
 * one-shot (4, 2, 2…). Wire an Alternator Gate + Elbow into BOTH tracks of your Shuttle 2× so every
 * orb doubles: Track A fires doubled 4-shots through ⛨ 2, while Track B raises a doubled ⛨ 4 one
 * tick later right on Twin-Beat's 4-slam beat."
 *
 * Player board (open 5×4, flows North, y=0 = front row). Only the Pulse Core is locked; the player
 * places and wires Shuttle 2× themselves:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    DMG   SHD    .      Intended build (5 cards, 10 mana across Turns 1–3; mirror West also wins):
 *   y=1    .     .    2×⇄ ══ 2×⇄   .        - Track A (2,1) → Rail Cannon (2,0): 4 dmg on ticks 5, 9, 13, 17
 *   y=2    .     .    ALT ─▶ ELB   .        - Track B (3,1) → Aegis Clamp (3,0): ⛨ 4 on ticks 8, 12, 16
 *   y=3    .     .    PLS    .     .      PLS = Pulse Core (locked): a 2 every 2 ticks from tick 2
 *
 * Bin (6 lean cards, 11 mana total, 4 mana/turn):
 *   Shuttle 2× (3), Alternator Gate (2), Elbow Pipe (1), Straight Pipe (1, decoy), Rail Cannon (2), Aegis Clamp (2).
 *   Every non-pipe card (Shuttle 2×, Alternator Gate, Rail Cannon, Aegis Clamp) — and Elbow Pipe — passes
 *   strict single-card deletion across ALL static connected builds.
 *
 * Rival — *Twin-Beat* (static, flows South, y=3 = front row), 100% real `rivalTwin` hardware — no
 * Shuttle on its side, and a first look at the Echo Frame that L06 *Encore* hands to the player:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    EMT   EMT    .     .       Guard: two plain lines hold a flat ⛨ 2 on EVERY tick from tick 2.
 *   y=1    .    SHD   PIPE   .     .       Every plain 2 bounces; every doubled 4 lands for 2 HP.
 *   y=2   EMT    .    SHD    .     .
 *   y=3   ELB ▶ FRM [PIPE] FRM ▶ DMG       Attack: Emitter → Elbow → Echo Frame [Pipe] → Cannon.
 *                                          Two honest 2-orbs already cycling in the loop merge (2 + 2 = 4)
 *                                          on ticks 1, 5, 9, 13… and fire a 4-slam on ticks 4, 8, 12, 16…
 *
 * Pacing (you 8 HP, Twin-Beat 8 HP, 4 mana/turn):
 *   - Intended build (East or West mirror, any natural 3-turn order):
 *       You eat the tick-4 slam (8 → 4 HP) while the machine spins up, then Track B's doubled ⛨ 4
 *       catches every slam from tick 8 onward whole while Track A's 4-shots chip 2 HP on ticks 5, 9,
 *       13, 17 ⇒ **Victory on tick 17 at 4/8 HP** (0 spills).
 *   - Unshielded / manual 1M Shuttle re-arming (`Pulse → Shuttle → Cannon`): hits ticks 4, 6, 8 = 6 < 8 HP
 *     when Twin-Beat's tick-8 slam finishes you ⇒ **Defeat on tick 8**.
 *   - Undoubled (`ALT → Cannon + Clamp`, no Shuttle): plain 2s bounce off ⛨ 2 (0 HP) and ⛨ 2 leaks ⇒ **Defeat**.
 *   - Swapped sinks (`Clamp` on Track A, `Cannon` on Track B): ⛨ 4 lands off-beat (ticks 5, 9) ⇒ **Defeat on tick 8**.
 *   - D18 Bin-dump (wiring Straight Pipe into either lane): breaks alignment or shifts shield off-beat ⇒ **Defeat**.
 */
export const HEAD_SWAP: EncounterDefinition = {
  id: "arc2-04-head-swap",
  name: "Head Swap",
  subtitle: "Feed both tracks",
  difficulty: 2,
  arcId: "arc-2",
  levelIndex: 4,
  levelKind: "intro",
  hints: [
    "Twin-Beat raises ⛨ 2 on every tick from tick 2 — so plain 2-orbs always bounce while doubled 4-orbs punch through for 2 — and its Echo Frame fires a 4-damage slam every four ticks (4, 8, 12…). Watch how Shuttle 2× works: its emerald head doubles an orb on one track, then slides onto the sibling track. Fed on only one track, it doubles once and parks for good.",
    "Your single Pulse Core has to do two jobs through the same Shuttle 2×: punch through Twin-Beat's barrier AND block every 4-slam after the first. Put the Alternator Gate right above your Pulse Core so orbs take turns — one straight up into the lit track (doubled into your Rail Cannon), the next out the side through an Elbow Pipe into the sibling track (doubled into your Aegis Clamp one tick later, right on Twin-Beat's slam beat). Skip the plain Straight Pipe.",
    "Turn 1: place the Alternator Gate directly above your Pulse Core and the Elbow Pipe right beside its side output, turning up toward the center divider. Turn 2: drop Shuttle 2× right above the Alternator Gate and Elbow Pipe so its lit track sits over the Alternator and its sibling track sits over the Elbow. Turn 3: cap the straight track with your Rail Cannon and the side track with your Aegis Clamp — your doubled ⛨ 4 blocks every slam from tick 8 while your 4-shots win on tick 17.",
  ],
  description:
    "Twin-Beat holds ⛨ 2 on every tick — bouncing every plain 2-orb — while its Echo Frame fires a 4-damage slam every four ticks. Shuttle 2×'s emerald head doubles an orb, then slides onto its sibling track: fed on one track it doubles once and parks. Wire both tracks from your single Pulse Core so every orb doubles — one track to break through, the other to catch the slams.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 8,
  enemyMaxHp: 8,
  playerMaxMana: 4,
  playerStarterPieces: [{ instanceId: "a2l04-core", defId: "pulse_core", x: 2, y: 3, rotation: 0, locked: true }],
  playerTrayDefIds: [
    "shuttle_doubler",
    "alternator_gate",
    "elbow_pipe",
    "straight_pipe",
    "rail_cannon",
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // Attack (front row): Emitter → Elbow → Echo Frame [Pipe] → Cannon.
    // Two honest 2-orbs cycling in the frame merge (2 + 2 = 4) on ticks 1, 5, 9, 13… → 4-slams on 4, 8, 12, 16…
    { instanceId: "a2l04-tb-core", defId: "enemy_emitter", x: 0, y: 2, rotation: 0 },
    {
      instanceId: "a2l04-tb-elbow",
      defId: "enemy_elbow",
      x: 0,
      y: 3,
      rotation: 0,
      flipped: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "a2l04-tb-echo", defId: "enemy_echo_frame", x: 1, y: 3, rotation: 3 },
    {
      instanceId: "a2l04-tb-echo-pipe",
      defId: "enemy_conduit",
      x: 2,
      y: 3,
      rotation: 3,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "a2l04-tb-cannon", defId: "enemy_cannon", x: 4, y: 3, rotation: 3 },
    // Guard: ⛨ 2 on even ticks (2, 4, 6…) …
    { instanceId: "a2l04-tb-core-even", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a2l04-tb-barrier-even", defId: "enemy_barrier", x: 1, y: 1, rotation: 0 },
    // … and on odd ticks (3, 5, 7…): a flat ⛨ 2 on every tick from tick 2.
    { instanceId: "a2l04-tb-core-odd", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a2l04-tb-pipe-odd", defId: "enemy_conduit", x: 2, y: 1, rotation: 0 },
    { instanceId: "a2l04-tb-barrier-odd", defId: "enemy_barrier", x: 2, y: 2, rotation: 0 },
  ],
  scriptedEvents: [],
};
