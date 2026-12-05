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
 * Rival — *The Stutter* (static, flows South, y=3 = front row), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   EMT    .    EMT    .     .       Attack (x=0): EMT → Shuttle 2× fed on ONE track → DMG. Its head
 *   y=1   2×⇄ ══ 2×⇄  PIPE   .     .       doubles the first orb (a 4 on tick 4), slides to the dead track
 *   y=2   PIPE   EMT   SHD    .     .       at x=1 and parks there for good: 2, 2, 2… on every even tick.
 *   y=3   DMG    SHD    .     .     .      Guard: two plain lines (x=1 on even ticks from tick 2, x=2 on odd
 *                                            ticks from tick 3) hold a flat ⛨ 2 on EVERY tick from tick 2.
 *                                            Every plain 2 bounces; every 4 lands for 2.
 *
 * Intended (you 14 HP, The Stutter 10 HP): Alternator right on the core, its East branch turned North by the
 * Elbow into the Shuttle's second track, a Rail Cannon on top of each track:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    DMG   DMG    .
 *   y=1    .     .    2×⇄ ══ 2×⇄   .
 *   y=2    .     .    ALT ─▶ ELB   .
 *   y=3    .     .    PLS    .     .
 *
 *   Lane A (North): 4s on ticks 5, 9, 13…  Lane B (East, one tile longer): 4s on ticks 8, 12, 16…
 *   4 − 2 = 2 per orb → 2 + 2 + 2 + 2 + 2 = 10 → The Stutter falls on tick 13.
 *   You take 4 + 2 + 2 + 2 + 2 = 12 by then → you finish on 2 HP. The Stutter's 2 on tick 14 would
 *   finish you, so the rig must be down before orb #2 reaches the Alternator (turn 3); at 7 mana and
 *   4 per turn it is naturally down by turn 2.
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
 *     tick 14 — which is why The Stutter has 10 HP, not 8: ties go to the player.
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
    "Watch The Stutter's Shuttle 2×: its first orb comes out as a 4, then the emerald head slides onto the empty sibling track and parks there — every orb after that is a plain 2. Its guard holds a flat ⛨ 2 on every tick from tick 2: plain 2s always bounce, every 4 lands for 2.",
    "Your Shuttle 2× is bolted down with its head on the left track. Fed on one track it doubles once and parks, just like The Stutter's. Put the Alternator Gate on your Pulse Core so the orbs take turns: North into the left track, East (turned North by the Elbow Pipe) into the right track. The head swaps tracks every orb, so every orb doubles. Build it in your first two turns.",
    "Place the Alternator Gate directly above your Pulse Core and the Elbow Pipe to its right, turning North into the Shuttle's right track. Then put a Rail Cannon on top of each track.",
  ],
  description:
    "The Stutter's Shuttle 2× is fed on one track only: it doubles its first orb to a 4, then the head slides onto the empty sibling track and parks — 2, 2, 2… Its guard holds ⛨ 2 on every tick, so plain 2s never land. Your own Shuttle 2× is bolted in place: feed BOTH of its tracks with the Alternator Gate and the head swaps tracks every orb — every orb doubles.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 14,
  enemyMaxHp: 10,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a2l04-core", defId: "pulse_core", x: 2, y: 3, rotation: 0, locked: true },
    { instanceId: "a2l04-shuttle", defId: "shuttle_doubler", x: 2, y: 1, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["alternator_gate", "elbow_pipe", "rail_cannon", "rail_cannon"],
  enemyInitialPieces: [
    // Attack: one track only — a 4 on tick 4, then the head parks on (1,1) and every hit is a 2.
    { instanceId: "a2l04-st-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "a2l04-st-shuttle", defId: "enemy_shuttle_doubler", x: 0, y: 1, rotation: 0, flipped: true },
    { instanceId: "a2l04-st-pipe", defId: "enemy_conduit", x: 0, y: 2, rotation: 0 },
    { instanceId: "a2l04-st-cannon", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },
    // Guard: ⛨ 2 on odd ticks (3, 5, 7…) …
    { instanceId: "a2l04-st-core-odd", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a2l04-st-pipe-odd", defId: "enemy_conduit", x: 2, y: 1, rotation: 0 },
    { instanceId: "a2l04-st-barrier-odd", defId: "enemy_barrier", x: 2, y: 2, rotation: 0 },
    // … and on even ticks (2, 4, 6…): a flat ⛨ 2 on every tick from tick 2.
    { instanceId: "a2l04-st-core-even", defId: "enemy_emitter", x: 1, y: 2, rotation: 0 },
    { instanceId: "a2l04-st-barrier-even", defId: "enemy_barrier", x: 1, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
