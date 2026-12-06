import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 1 — SLOW FUSE (Intro, S 4×4, two locked Pulse Cores, ONE Capacitor; wins on tick 12).
 *
 * Aha: "The first orb lights the fuse, and the blast carries everything caught until it goes off."
 * Quiet second lesson: an empty Capacitor stays inert — its fuse starts on the first accepted orb,
 * so placing the Capacitor on turn 1, 2 or 3 (before the first orb reaches it) gives the exact same
 * blast beat.
 *
 * Player board (4×4, flows North, y=0 = front row facing Bastion). Two locked Pulse Cores on the
 * back row, firing North (no warm-up orbs; each produces a 2-orb on ticks 2, 4, 6 …):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .     .     .     .
 *   y=1    .     .     .     .
 *   y=2    .     .     .     .
 *   y=3    .    PLS   PLS    .      PLS = Pulse Core (locked, rot 0 → out N): 2 every 2 ticks
 *
 * Parts Bin (5 cards, 7 mana total, 4 mana/turn = clean 2-turn build):
 *   Capacitor (2), Rail Cannon (2), Elbow Pipe (1), Straight Pipe (1), Straight Pipe (1).
 *   Zero Booster Coil, Heavy Core, boost welds, Momentum, Arc 2 engines, Cryo or Armor — every raw
 *   orb has value 2 unless banked through the Capacitor.
 *
 * Rival — *Bastion* (static, 4×4, flows South, y=3 = front row). 100% honest `rivalTwin` hardware;
 * NO `enemy_capacitor` spoiler. Previews L4 *Wormhole* by warping its odd-tick clamp lane from the
 * back row (`enemy_portal_in`) across empty space to the front (`enemy_portal_out`):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .     .   P-IN ◀ PLS     Warped Wall (odd):  PLS (3,0) → P-IN (2,0) ⇝ P-OUT (3,2) → SHD (3,3)
 *   y=1   PLS    .     .     .        ⇒ real `portal_warp` on 2, 4, 6 … → ⛨ 2 on ODD ticks 3, 5, 7, 9 …
 *   y=2   PIPE  PLS    .   P-OUT    Direct Wall (even): PLS (1,2) → SHD (1,3) → ⛨ 2 on EVEN ticks 2, 4, 6, 8 …
 *   y=3   DMG   SHD    .    SHD     Steady Poke (odd):  PLS (0,1) → PIPE (0,2) → DMG (0,3) → 2 dmg on 3, 5, 7 …
 *
 *   ⇒ Flat ⛨ 2 Wall on EVERY tick from tick 2 onward (every reachable player shot lands at tick ≥ 3),
 *     plus 2 damage on every odd tick (14 HP gone on tick 15).
 *
 * Intended 2-lane `S + W` banking (hint 3; Bastion 10 HP, you 14 HP):
 *
 *        x=0   x=1   x=2   x=3
 *   y=0    .     .     .     .
 *   y=1    .     .    DMG    .      Right core (2,3) feeds Capacitor (2,2) South on ticks 3, 5, 7, 9 …
 *   y=2    .    ELB ▶ CAP    .      Left core (1,3) turns via Elbow (1,2) into West on ticks 4, 6, 8, 10 …
 *   y=3    .    PLS   PLS    .      Tick 3: S lights fuse (+2, cd 3→2). Tick 4: W caught mid-fuse (+2 = 4).
 *                                   Tick 5: S joins release tick (+2 = 6 → BLAST 6). Tick 6: Cannon hits
 *                                   6 vs ⛨ 2 (4 HP), while W immediately lights the next fuse!
 *   ⇒ 6-blasts on ticks 6, 9, 12 (4 HP each = 12 HP) → Victory on tick 12 with 4/14 HP left.
 *
 * Pacing & losing lines (every unbanked build is mathematically capped at 2 raw → 0 HP):
 *   - Passive play / direct `Pulse → Cannon` / any unbanked layout: 0 HP dealt → Defeat on tick 15.
 *   - 1-lane banking (`Pulse → Capacitor → Cannon`): fires 4 on ticks 6, 10, 14 (2 HP each = 6/10 HP)
 *     → clear partial-pierce feedback, then Defeat on tick 15 (4 HP short) — inviting the W input.
 *   - Recovery line (build 1-lane T1, watch tick 6 pierce for 2, add Elbow on Turn 7): hits 4 (t6),
 *     6 (t10), 6 (t13) = 10 HP → Victory on tick 13 with 2/14 HP left.
 *   - Front-row Cannon variants (`Cap → Pipe → Cannon` or `Pipe + Pipe + Elbow → Cap → Cannon`):
 *     6-blasts on ticks 7, 10, 13 → Victory on tick 13 with 2/14 HP left.
 */
export const SLOW_FUSE: EncounterDefinition = {
  id: "arc3-01-slow-fuse",
  name: "Slow Fuse",
  subtitle: "Hold the charge",
  difficulty: 1,
  arcId: "arc-3",
  levelIndex: 1,
  levelKind: "intro",
  hints: [
    "Bastion holds a ⛨ 2 wall on every single tick — one direct lane on even ticks, and a back-row lane warping to the front on odd ticks — so raw 2-orbs bounce off for 0. Your Capacitor sits inert while empty: the first orb that enters lights a 3-tick fuse, and everything caught until it goes off fires north as one blast.",
    "One Pulse Core through a Capacitor banks two orbs into a 4 every 4 ticks — enough to pierce ⛨ 2 for 2, but too slow to beat Bastion's pokes. Look at the Capacitor's second input on its West side: turning your other Pulse Core into that port drops a third 2-orb right into the burning fuse, firing a 6 every 3 ticks.",
    "Turn 1: place the Capacitor right above the right Pulse Core (pointing North) and the Rail Cannon directly above the Capacitor. Turn 2: place the Elbow Pipe above the left Pulse Core, turning East into the Capacitor's West input. Both lanes interleave into 6-blasts on ticks 6, 9 and 12, beating Bastion with 4 HP to spare.",
  ],
  description:
    "Bastion keeps a flat ⛨ 2 wall up on every tick — its odd-tick lane vanishes into a back-row portal and reappears at the front — and there's no Booster Coil in sight. A Capacitor stays inert until the first orb lights its 3-tick fuse, then fires everything caught inside as one blast. Bank both Pulse Cores into it to punch through.",
  boardWidth: 4,
  boardHeight: 4,
  playerMaxHp: 14,
  enemyMaxHp: 10,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a3l01-pulse-left", defId: "pulse_core", x: 1, y: 3, rotation: 0, locked: true },
    { instanceId: "a3l01-pulse-right", defId: "pulse_core", x: 2, y: 3, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["capacitor", "rail_cannon", "elbow_pipe", "straight_pipe", "straight_pipe"],
  enemyInitialPieces: [
    // Odd-tick Wall (L4 Wormhole tease): back-row emitter fires West into Portal In, warps across
    // empty space to Portal Out on the front lane, and powers the right Aegis Clamp on 3, 5, 7 …
    { instanceId: "a3l01-bs-warp-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 1 },
    { instanceId: "a3l01-bs-portal-in", defId: "enemy_portal_in", x: 2, y: 0, rotation: 1 },
    { instanceId: "a3l01-bs-portal-out", defId: "enemy_portal_out", x: 3, y: 2, rotation: 0 },
    { instanceId: "a3l01-bs-warp-wall", defId: "enemy_barrier", x: 3, y: 3, rotation: 0 },
    // Even-tick Wall: direct emitter → Aegis Clamp raises ⛨ 2 on ticks 2, 4, 6, 8 …
    { instanceId: "a3l01-bs-even-core", defId: "enemy_emitter", x: 1, y: 2, rotation: 0 },
    { instanceId: "a3l01-bs-even-wall", defId: "enemy_barrier", x: 1, y: 3, rotation: 0 },
    // Steady offense: 2 damage on every odd tick (3, 5, 7, 9, 11, 13, 15).
    { instanceId: "a3l01-bs-gun-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "a3l01-bs-gun-pipe", defId: "enemy_conduit", x: 0, y: 2, rotation: 0 },
    { instanceId: "a3l01-bs-cannon", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
