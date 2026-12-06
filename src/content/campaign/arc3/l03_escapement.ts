import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 3 — ESCAPEMENT (Intro, S 5×5, 10–16 ticks; canonical build wins on tick 15).
 *
 * Aha: "I can bank my shield on the off-beat and release it on the hit."
 *
 * Flip of L1's Capacitor from offense to defense. Two Capacitors face each other in column 1:
 * *The Hammer* banks two steady Pulse feeds in a real `enemy_fuse_cannon` (previewing L6's
 * `Fuse Cannon` weld three levels early) to slam for 8 every 4 ticks (7, 11, 15 …). Unbanked
 * shields (⛨ 2) — and even a single-core bank (⛨ 4) — are crushed on tick 7. Mirroring the
 * Hammer on defense with both left Pulse Cores into `Capacitor → Aegis Clamp` raises `⛨ 8` on
 * the exact strike tick (7, 11, 15 …) while the right Pulse Core finishes The Hammer.
 *
 * Player board (5×5, flows North, y=0 = front row facing the rival). All three locked Pulse
 * Cores share odd Manhattan parity (`(0,3)`: 3, `(1,4)`: 5, `(3,4)`: 7), so any pair of cores
 * entering any Capacitor cell always arrives on the same parity ticks:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3   PLS    .     .     .     .      PLS = Pulse Core (locked, N: 2 every 2 ticks, out on 2, 4, 6 …)
 *   y=4    .    PLS    .    PLS    .      All three cores face North (rot 0).
 *
 * Bin (7 cards, 10 mana, 4 mana/turn — a crisp 2-turn canonical build):
 *   `capacitor` (×1, 2), `aegis_clamp` (×1, 2), `rail_cannon` (×1, 2),
 *   `straight_pipe` (×2, 1), `elbow_pipe` (×2, 1).
 * Zero `sync_gate`, zero `fuse_cannon`, zero boosters/Arc 2 engines.
 *
 * Rival — *The Hammer* (static, 5×5, flows South, y=4 = front row, 100% real `rivalTwin`
 * hardware). Two straight 3-step Pulse feeds march into `enemy_fuse_cannon`'s N & E inputs:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    PLS    .     .     .      North feed: (1,0) → (1,1) → (1,2) → Cap (1,3) N  [d = 3]
 *   y=1    .   PIPE    .     .     .      East feed:  (4,3) → (3,3) → (2,3) → Cap (1,3) E  [d = 3]
 *   y=2    .   PIPE    .     .     .
 *   y=3    .   [CAP] ◀PIPE ◀PIPE ◀PLS     enemy_fuse_cannon: Cap at (1,3), Cannon at (1,4).
 *   y=4    .   [DMG]   .     .     .
 *
 * Exact rival timing (every `enemy_emitter` produces on ticks 1, 3, 5, 7 …):
 *   - Distance 3 → both 2-orbs arrive at `enemy_fuse_cannon` Cap (1,3) on ticks 4, 6, 8, 10 …
 *   - Tick 4: 2 + 2 = 4 banked (`accumulate_charge`, fuse lights: cd 3 → 2).
 *   - Tick 6: 2 + 2 = 4 banked (stored 8) → `accumulate_release` of 8 on tick 6!
 *   - Tick 7: 8 steps South into Cannon (1,4) → **8 damage on ticks 7, 11, 15, 19 …**
 *
 * Canonical solution (hint 3; all 5 pieces at default rot 0, 8 mana across turns 1–2):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .    SHD    .     .     .      Clamp at (1,1) — directly adjacent to Cap (k = 1)
 *   y=2   ELB ▶ CAP    .     .     .      Core A (0,3) → Elbow (0,2) → Cap (1,2) W  [d = 2]
 *   y=3   PLS  PIPE    .    DMG    .      Core B (1,4) → Pipe  (1,3) → Cap (1,2) S  [d = 2]
 *   y=4    .    PLS    .    PLS    .      Core C (3,4) → Cannon (3,3)               [d = 1]
 *
 * Exact player timing (every `pulse_core` produces on ticks 2, 4, 6, 8 …):
 *   - Distance 2 → both 2-orbs arrive at `Cap (1,2)` on ticks 4, 6, 8, 10 …
 *   - Tick 4: 2 + 2 = 4 banked (fuse lights in lockstep with The Hammer!).
 *   - Tick 6: 2 + 2 = 4 banked → `accumulate_release` of 8 on tick 6 (`T - 1`).
 *   - Tick 7: 8 steps North into `Clamp (1,1)` → **`⛨ 8` on ticks 7, 11, 15 … (`T`)**, blocking
 *     every Hammer strike for 0 HP loss!
 *   - Offense: Core C → `Cannon (3,3)` deals 2 on ticks 3, 5, 7, 9, 11, 13, 15 = 14 → **Victory on
 *     tick 15 with 4/4 HP** (a 2-step Cannon lane wins on tick 16, blocking all three Hammers).
 *
 * Why every cheese / naive / live-edit build loses (player 4 HP, The Hammer 14 HP):
 *   - Passive / pure offense (1 core → Cannon = 6 dmg by tick 7, or 2 cores → Cap → Cannon =
 *     8 dmg on tick 7): enemy survives with 6–8 HP; tick-7 Hammer (8) kills you on tick 7.
 *   - Live-edit pure-offense bypasses (Astra's Turn-7 Cannon-move: `2` on t3 + `2` on t5 +
 *     banked `8` on t7 = `12`; or asymmetric Cap `6` on t6 + Cannon shuttles `2+2+2` = `12`):
 *     by orb conservation (6 orbs from ticks 2 & 4 = 12 max energy, and any tick-7 Cap release
 *     precludes catching a tick-6 orb on tick 7), `12` is the hard upper bound on damage by
 *     tick 7 — leaving The Hammer at 2 HP while the tick-7 Hammer kills you.
 *   - Unbanked Clamp (`⛨ 2` on tick 7, or off-beat `⛨ 2` on tick 6): Hammer deals 6–8 unblocked
 *     on tick 7 → Defeat on tick 7.
 *   - Single-core banked Clamp (`⛨ 4` on tick 7): takes 8 − 4 = 4 → exact Defeat on tick 7
 *     (which also seals any single-core `⛨ 4` + Turn-8 offensive-pivot line).
 *   - Off-beat 2-core bank (`d + k = 4`, e.g. extra pipe between Cap and Clamp → `⛨ 8` on
 *     ticks 8, 12, 16; or `d_B = 1, d_C = 3, k = 1` → `⛨ 6, 8, 8` on ticks 6, 10, 14): shield
 *     decays early or arrives late → Defeat on tick 7.
 *   - Skipped-first-arrival placement: skipping a Pulse Core arrival shifts the 4-tick cycle by
 *     +2 (even), NEVER changing parity — so an even-tick lane (`6, 10, 14…`) stays even
 *     (`8, 12, 16…`) and still misses odd tick 7, while skipping tick 4 on a tick-7 lane pushes
 *     its first shield to tick 9 → Defeat on tick 7.
 */
export const ESCAPEMENT: EncounterDefinition = {
  id: "arc3-03-escapement",
  name: "Escapement",
  subtitle: "Hold for impact",
  difficulty: 2,
  arcId: "arc-3",
  levelIndex: 3,
  levelKind: "intro",
  hints: [
    "Watch The Hammer's Fuse Cannon in column 1 and check the Time Spine: two Pulse lanes charge it on tick 4, release 8 on tick 6, and slam you for 8 on ticks 7, 11 and 15. A raw Aegis Clamp (⛨ 2) — or even banking a single core (⛨ 4) — can't survive that hit.",
    "Mirror The Hammer on defense. Route BOTH left Pulse Cores through equal 2-step lanes into your Capacitor's S and W inputs so it charges on tick 4 and releases 8 on tick 6 — landing ⛨ 8 in an adjacent Aegis Clamp one tick later on tick 7. Send your rightmost Pulse Core straight into the Rail Cannon.",
    "Turn 1 (4 mana): drop an Elbow Pipe (S → E) right above your leftmost Pulse Core, a Straight Pipe (S → N) right above your middle Pulse Core, and the Capacitor (S & W → N) directly above that pipe so both lanes feed it. Turn 2 (4 mana): drop the Aegis Clamp right above the Capacitor and the Rail Cannon right above your rightmost Pulse Core. Your banked ⛨ 8 catches every Hammer on ticks 7 and 11 while your cannon wins on tick 15 at full HP.",
  ],
  description:
    "The Hammer charges a welded Fuse Cannon across column 1 and slams for 8 every fourth tick (7, 11, 15 …). A steady Aegis Clamp wastes small shields between beats and shatters on impact. Flip your Capacitor from offense to defense: bank both left Pulse Cores so a single ⛨ 8 lands in your Clamp on the exact strike tick, while your right core chips The Hammer down.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 4,
  enemyMaxHp: 14,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a3l03-core-a", defId: "pulse_core", x: 0, y: 3, rotation: 0, locked: true },
    { instanceId: "a3l03-core-b", defId: "pulse_core", x: 1, y: 4, rotation: 0, locked: true },
    { instanceId: "a3l03-core-c", defId: "pulse_core", x: 3, y: 4, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "capacitor",
    "aegis_clamp",
    "rail_cannon",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // North feed into Fuse Cannon (d = 3): (1,0) → (1,1) → (1,2) → Cap (1,3) N.
    { instanceId: "a3l03-hm-north-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a3l03-hm-north-pipe-1", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "a3l03-hm-north-pipe-2", defId: "enemy_conduit", x: 1, y: 2, rotation: 0 },
    // East feed into Fuse Cannon (d = 3): (4,3) W → (3,3) W → (2,3) W → Cap (1,3) E.
    { instanceId: "a3l03-hm-east-core", defId: "enemy_emitter", x: 4, y: 3, rotation: 1 },
    { instanceId: "a3l03-hm-east-pipe-1", defId: "enemy_conduit", x: 3, y: 3, rotation: 1 },
    { instanceId: "a3l03-hm-east-pipe-2", defId: "enemy_conduit", x: 2, y: 3, rotation: 1 },
    // The Hammer: real `enemy_fuse_cannon` (Cap at (1,3) N & E in → Cannon at (1,4) N in).
    { instanceId: "a3l03-hm-fuse-cannon", defId: "enemy_fuse_cannon", x: 1, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
