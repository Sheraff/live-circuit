import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 4 — HEAD SWAP (Intro, S 5×4, wins on tick 13).
 *
 * Aha: "The Shuttle 2×'s head slides to the sibling track after every double — one lane is a one-shot
 * (4, 2, 2…). Feed BOTH tracks with an Alternator Gate and every orb doubles (4, 4, 4…)."
 *
 * Player board (flows North, y=0 = front row). Two pieces are bolted down: the Pulse Core and the
 * Shuttle 2× itself (facing North, empty, head on its West track). Everything between and above is open:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .    2×⇄ ══ 2×⇄   .      2×⇄ = Shuttle 2× (locked): head starts on track 0 (x=2)
 *   y=2    .     .     .     .     .
 *   y=3    .     .    PLS    .     .      PLS = Pulse Core (locked): a 2 every 2 ticks from tick 2
 *
 * Bin (4 cards, 7 mana, 4 mana per turn): Alternator Gate, Elbow Pipe, 2× Rail Cannon.
 *
 * Rival — *Twin-Beat* (static, flows South, y=3 = front row), 100% real `rivalTwin` hardware — no
 * Shuttle on its side, and a first look at the Echo Frame that L06 *Encore* hands to the player:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    EMT   EMT    .     .       Guard: two plain lines (x=1 straight into its Aegis on even
 *   y=1    .    SHD   PIPE   .     .       ticks from tick 2, x=2 one Pipe longer on odd ticks from
 *   y=2   EMT    .    SHD    .     .       tick 3) hold a flat ⛨ 2 on EVERY tick from tick 2.
 *   y=3   ELB ▶ FRM [PIPE] FRM ▶ DMG       Every plain 2 bounces; every 4 lands for 2.
 *
 *   Attack (front row): Emitter → Elbow → Echo Frame [Pipe] → Rail Cannon. Each 2 runs the socket,
 *   hops back to +IN and MERGES with the next fresh 2 there (2 + 2 = 4, flashing every lap), then
 *   exits: a 4 every 4 ticks. The Elbow starts with a 2 already in flight (the machine is humming),
 *   which puts the merges on ticks 3, 7, 11 and the hits on ticks 6, 10, 14: 12 by tick 14.
 *
 * Intended (you 12 HP, Twin-Beat 10 HP): Alternator right on the core, its East branch turned North by
 * the Elbow into the Shuttle's second track, a Rail Cannon on top of each track:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    DMG   DMG    .
 *   y=1    .     .    2×⇄ ══ 2×⇄   .
 *   y=2    .     .    ALT ─▶ ELB   .
 *   y=3    .     .    PLS    .     .
 *
 *   Lane A (North): 4s on ticks 5, 9, 13…  Lane B (East, one tile longer): 4s on ticks 8, 12, 16…
 *   4 − 2 = 2 per orb → 2 + 2 + 2 + 2 + 2 = 10 → Twin-Beat falls on tick 13.
 *   You take 4 + 4 = 8 by then (ticks 6, 10) → you finish on 4 HP. Twin-Beat's third 4 on tick 14
 *   would finish you, so the rig must be down before orb #2 reaches the Alternator (turn 3); at 7 mana
 *   and 4 per turn it is naturally down by turn 2.
 *
 * Why the Shuttle is locked (adversarial review): a loose Shuttle could be re-seated every other turn
 * (flip-move in place for 1M, or lift and re-place) to reset its head, and — worse — juggled: a loaded
 * Elbow above it rotated to fire South into a Shuttle turned South, the Shuttle then rotated 180° while
 * loaded, and so on (2 → 4 → 8 → 16 on ONE orb, tick-9 win, no Alternator). Bolted down facing North it
 * cannot be moved, rotated, flipped or removed, and its North ports are outputs: an orb sent back
 * South into it spills. Its head only ever moves by feeding its two tracks from below.
 *
 * Why everything else loses (all verified in the test file):
 *   - Passive / plain Pulse → Cannon: every 2 bounces off the flat ⛨ 2 — you die on tick 14.
 *   - Single track (Alternator flipped West, or the Elbow missing): one 4, then the head parks on the
 *     dead track and every 2 bounces — dead on tick 14.
 *   - One Cannon under the two-track Shuttle: every orb doubles but half of them spill — 6 damage.
 *   - Shield pairing: a ⛨ 2 only soaks the FIRST hit of a tick, so two Cannons landing on the same
 *     tick get the second one through whole. The best such line (Alternator, North lane through track 0
 *     and an Elbow, East lane straight into a Cannon, both landing together) deals 4 + 2 + 2 = 8 by
 *     tick 14 — which is why Twin-Beat has 10 HP, not 8: ties go to the player.
 *   - Without the Alternator the East track is unreachable: only the Alternator can split the core's
 *     single North lane, and the one Elbow can't both leave the core's column and turn back North.
 *     Even hand-steering a loaded Elbow on the core only ever feeds track 0: one 4, ever.
 *   - Of all 62 static machines the Bin can grow from the core, exactly one wins: the intended rig.
 *
 * No Straight Pipe on purpose: a loaded Straight Pipe on the core, rotated East and back every other
 * orb, would hand-steer orbs into an Elbow-fed track 1 — a manual Alternator (also covered in tests).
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
    "Twin-Beat's guard holds a flat ⛨ 2 on every tick from tick 2: plain 2s always bounce, every 4 lands for 2 (its own Echo Frame merges two 2s into a 4 every 4 ticks). Now watch your Shuttle 2×: the emerald head doubles the orb on its track, then slides onto the sibling track — fed on one track only, it doubles ONE orb and parks on the empty track for good.",
    "Your Shuttle 2× is bolted down with its head on the left track, so you have to keep BOTH tracks busy. Put the Alternator Gate on your Pulse Core so the orbs take turns: North into the left track, East (turned North by the Elbow Pipe) into the right track. The head swaps tracks every orb, so every orb doubles. Build it in your first two turns.",
    "Place the Alternator Gate directly above your Pulse Core and the Elbow Pipe to its right, turning North into the Shuttle's right track. Then put a Rail Cannon on top of each track.",
  ],
  description:
    "Twin-Beat's guard holds ⛨ 2 on every tick, so plain 2s never land — and its Echo Frame merges two 2s into a 4 every 4 ticks. Your Shuttle 2× is bolted in place: its emerald head doubles an orb, then slides onto the sibling track. Fed on one track it doubles once and parks; feed BOTH tracks with the Alternator Gate and the head swaps tracks every orb — every orb doubles.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 12,
  enemyMaxHp: 10,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a2l04-core", defId: "pulse_core", x: 2, y: 3, rotation: 0, locked: true },
    { instanceId: "a2l04-shuttle", defId: "shuttle_doubler", x: 2, y: 1, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["alternator_gate", "elbow_pipe", "rail_cannon", "rail_cannon"],
  enemyInitialPieces: [
    // Attack (front row): Emitter → Elbow → Echo Frame [Pipe] → Cannon. Each 2 hops back to +IN and
    // merges with the next fresh 2 (4) on ticks 3, 7, 11…; the Elbow's pre-loaded 2 sets that beat.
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
    { instanceId: "a2l04-tb-echo-pipe", defId: "enemy_conduit", x: 2, y: 3, rotation: 3 },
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
