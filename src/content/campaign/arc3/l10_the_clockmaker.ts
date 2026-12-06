import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 10 — THE CLOCKMAKER ☠ (Boss, Open L 7×6, ZERO Cryo, target 34–50 ticks).
 *
 * Aha: "I can read any clock, retune mine live, and know when to stop dodging."
 *
 * Boss weld debut: `Tuning Fork` (`tuning_fork`, 5-cell U-weld: two `Sync Gate` tines welded under
 * a `Resonator`'s wings — latches `(a, b)` and releases `a | a+b | b` north on one tick, worth
 * `2(a + b)`). `playerMaxMana: 5` matches `Tuning Fork`'s 5-mana cost. Full Arc 3 kit + `Fuse
 * Cannon` + Arc 1 staples (at most 1 `Portal Out`; zero `Combiner` and zero `Booster Coil` so
 * Portal Mainspring rings grow at honest `+3` per lap and cannot burst past Phase 3, compensated
 * by two `Boost Cannon` sinks; zero Arc 2 compounding engines, zero Cryo/Armor anywhere).
 *
 * Player board (7×6, flows North, y=0 = front row facing the rival). Three unlocked starter cores
 * already sit on the back row so turn 1 builds immediately: one Pulse Core (cadence 2) and two
 * matched Heavy Cores (cadence 3, ready to plug straight into `Tuning Fork` or dual-wing Resonator):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5   x=6
 *   y=0    .     .     .     .     .     .     .
 *   ...
 *   y=5    .    PLS    .    HVY    .    HVY    .     PLS (1,5): 2 on ticks 2, 4, 6…
 *                                                     HVY (3,5) & (5,5): 3 on ticks 3, 6, 9… (≡ 0)
 *
 * Rival — *The Clockmaker* (7×6, flows South, front row y=5), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5   x=6
 *   y=0    .     .     .     .     .     .     .
 *   y=1    .     .     .  [CLK]    .     .     .     [CLK] = P1: enemy_emitter (2 every 2t)
 *                                                            T11: cleanly swapped → enemy_heavy_emitter (3 every 3t)
 *   y=2    .     .     .   WNG1  RES1  WNG1    .     enemy_resonator #1 at (4,2): splits beat into Strike + Shutter feed
 *   y=3    .     .     .  [+2 ]   ║     .     .      enemy_boost_cannon (3,3)-(3,4); conduit (4,3) delays Shutter +1t
 *   y=4    .     .  (OVF) [DMG]  WNG2  RES2  WNG2    (OVF) bolted T17 at (2,4); enemy_resonator #2 at (5,4)
 *   y=5    .     .   DMG    .    SHD   SHD    .      Overflow DMG (2,5); Shutter SHDs (4,5) & (5,5)
 *
 * Three cleanly telegraphed phases (every shift visible +3 on the Time Spine, zero loaded pieces
 * ever removed, zero rival clashes or spills):
 *
 * PHASE 1 — TICK (turns 1–10): `enemy_emitter` at (3,1) drives the whole clock on cadence 2.
 *   - 3 grace ticks (ticks 1–3 have zero rival damage).
 *   - Strikes: 4 damage on EVEN ticks (4, 6, 8, 10, 12).
 *   - Shutters: ⛨ 4 on ODD ticks (5, 7, 9, 11, 13), leaving open gaps on even ticks.
 *
 * PHASE 2 — TEMPO (turn 11, telegraphed +3 from turn 8): after tick 10 the Phase 1 Pulse Core at
 *   (3,1) is completely empty (`orb === null`) and is cleanly swapped for an `enemy_heavy_emitter`
 *   in the exact same socket. Its final Phase 1 orb clears cleanly (Strike t12, Shutter t13), and
 *   from tick 14 onward the entire machine runs pure cadence 3 (never stacking 3 onto 2):
 *   - Strikes: 5 damage on ticks ≡ 2 mod 3 (14, 17, 20, 23, 26, 29, 32, 35, 38, 41…).
 *   - Shutters: ⛨ 6 on ticks ≡ 0 mod 3 (15, 18, 21, 24, 27, 30, 33, 36, 39, 42…).
 *   - Open gaps: ticks ≡ 1 mod 3 (16, 19, 22…) and ≡ 2 mod 3.
 *
 * PHASE 3 — OVERFLOW (turn 17, telegraphed +3 from turn 14): `enemy_overflow_core` (Arc 4 tease)
 *   bolts into (2,4) directly above its waiting `enemy_cannon` at (2,5). On every Shutter tick
 *   (≡ 0 mod 3, starting tick 18), any unused portion of ⛨ 6 (`6 − min(A, 6)`) emits an Overflow
 *   orb (`produce`, `source: "overflow"`) that hits +1 tick later on ≡ 1 (19, 22, 25, 28, 31…).
 *   Every tick of the 3-beat cycle now owns a distinct role: Strike (≡ 2) → Shutter (≡ 0) →
 *   Overflow (≡ 1). Meeting the wall with attack `A` cancels `min(A, 6)` raw Overflow 1:1.
 *
 * Verified winning archetypes (player 18 HP vs The Clockmaker 124 HP; all finish cleanly in 35–50t):
 *   1. TUNING FORK VOLLEY ("Meet the Wall" — Hint 3): Pipe (1,4) → Clamp (1,3) guards Phase 1 even
 *      Strikes; Tuning Fork (4,3) sits directly on Heavy (3,5) & Heavy (5,5) with Rail Cannons at
 *      (4,2) & (5,2) (6 + 3 = 9 on every ≡ 0 Shutter — zero Overflow, +3 spill!). Resonator (2,2)
 *      bridges the Fork's left wing (3,3) into Boost Cannon (3,1) (5 on ≡ 2 gaps) and rings Pipe
 *      (2,1) → Clamp (2,0) (⛨ 3 on every ≡ 2 Strike). Turn 13 swaps Clamp (1,3) → Pipe (1,3) +
 *      Boost Cannon (1,1) so Pulse (1,5) fires 4 on odd ticks while pooling Clamp (2,0) to ⛨ 5 on
 *      odd ≡ 2 Strikes. Literal Hint 3 order, Fork-first, and 1-turn delay all win on tick 35 (2 HP,
 *      0 Overflow).
 *   2. RESONATOR MAINSPRING RING + DEFENSE: Heavy (5,5) feeds a period-3 Portal Mainspring Ring
 *      landing climbing volleys (9 → 12 → 15 → 18 → 21 → 24 → 27 → 30) on every ≡ 0 Shutter (zero
 *      Overflow!), while Heavy (3,5) (rotated West) guards ≡ 2 Strikes (⛨ 3) and Pulse (1,5) guards
 *      even ticks (⛨ 2). Wins on tick 36 (2 HP; 1-turn delay: tick 36, 2 HP; 0 Overflow).
 *   3. LIVE RE-PHASE: READ → DODGE → STOP DODGING (NO Tuning Fork, NO Mainspring Ring): Resonator
 *      (4,4) bridges Heavy (3,5) & Heavy (5,5) into Clamp (4,3) (⛨ 6 on every ≡ 2 Strike = 100%
 *      Phase 2 Strike immunity) and twin Boost Cannons (3,3)/(5,3) hammering Phase 1 even gaps (t6,
 *      t12), while Pulse Clamp (1,3) guards Phase 1. Turn 12 swaps Clamp (1,3) → Rail Cannon (1,3);
 *      Turns 13–14 slide both Boost Cannons up to (3,2)/(5,2) to dodge Phase 2's new ≡ 0 Shutter;
 *      Turn 17 STOPS DODGING and slides (5,2) back to (5,3) (5 on ≡ 0 Shutter, starving even
 *      Shutters 5+2=7≥6 to 0 Overflow and shaving odd Shutters to 1). Wins on tick 50 (3 HP; T11
 *      flex & 1-turn delay: tick 50, 3 HP; skipping Turn 17 dies to Overflow on tick 22).
 *
 * Verified losing lines (anti-cheese, zero Combiner in Bin): passive play (defeat t12), unshielded
 * Period-2 Ring + Turn-11/12 Portal→Cannon dumps (defeat t12), ALL 6 static Heavy-Clamp pairs with
 * a Pulse Period-2 Ring — including Astra's exact Turn-4 build, double-≡2 Clamps, odd-ring, Boost-
 * ring, and T18/20/22 dumps (ALL defeat t17–23, ≤ 116/124 dealt), Combiner-free gap-dodging
 * Period-3 Resonator Rings + side Boost Cannon + T16..24 dumps (ALL defeat t22), Capacitor-merged
 * +6/lap rings (ALL defeat t18–20), Phase-1-only static builds (defeat), and Phase-2-adapted builds
 * that ignore Phase 3 Overflow (defeat t22).
 */

const PHASE_2_TEMPO =
  "Phase 2 — Tempo: The Clockmaker swaps out its empty Pulse Core for a Heavy Core — the entire clock cleanly shifts from cadence 2 to cadence 3 (5-Strikes on ≡2, ⛨ 6 Shutters on ≡0)!";
const PHASE_3_OVERFLOW =
  "Phase 3 — Overflow: The Clockmaker bolts an Overflow Core above its waiting cannon — every unused Shutter shield point fires back +1 tick later on ≡1. Meet the wall to starve it, or shield the return!";

const phase2Tempo: ScriptedEnemyAction[] = [
  { type: "remove_piece", instanceId: "cm-clock-p1" },
  { type: "place_piece", piece: { instanceId: "cm-clock-p2", defId: "enemy_heavy_emitter", x: 3, y: 1, rotation: 0 } },
];

const phase3Overflow: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "cm-overflow-core", defId: "enemy_overflow_core", x: 2, y: 4, rotation: 0 } },
];

export const THE_CLOCKMAKER_TEMPO_TURN = 11;
export const THE_CLOCKMAKER_OVERFLOW_TURN = 17;

export const THE_CLOCKMAKER: EncounterDefinition = {
  id: "arc3-10-the-clockmaker",
  name: "The Clockmaker",
  subtitle: "Tick, Tempo, Overflow",
  difficulty: 5,
  arcId: "arc-3",
  levelIndex: 10,
  levelKind: "boss",
  hints: [
    "Read all three phases on the Time Spine. Phase 1 (Tick) runs on cadence 2: 4-Strikes on even ticks (4, 6, 8, 10, 12) and ⛨ 4 Shutters on odd ticks (5, 7, 9, 11, 13). On turn 11 (Tempo) The Clockmaker cleanly swaps its Pulse Core for a Heavy Core, shifting to cadence 3: 5-Strikes on ≡2 (14, 17, 20…), ⛨ 6 Shutters on ≡0 (15, 18, 21…), and open gaps on ≡1. On turn 17 (Overflow) it bolts an Overflow Core above its waiting cannon: every unused point of ⛨ 6 fires back +1 tick later on ≡1 (19, 22, 25…).",
    "In Phase 3, stop dodging blindly — you have two real answers. Either MEET THE WALL on ≡0 with a cadence-3 volley (your new Tuning Fork weld on both Heavy Cores, or a period-3 Portal Mainspring Ring) so your attack spends all ⛨ 6 and starves Overflow to 0, OR retune live for Phase 2 and shave/shield the forecast ≡1 Overflow return while hammering the gaps.",
    "Tuning Fork wall-breaker (1 live retune): put Straight Pipe → Aegis Clamp directly above the Pulse Core (col 2, rows 5–4) to guard Phase 1 even Strikes. Place the Tuning Fork with its tines directly above both Heavy Cores (centered on col 5, row 4), and cap its center and right wing with Rail Cannons (cols 5 & 6, row 3 — landing 6 + 3 = 9 on every ≡0 Shutter for zero Overflow and +3 spill!). Place a Resonator centered at col 3, row 3 (right wing above the Fork's left wing) with Straight Pipe → Aegis Clamp above its center (col 3, rows 2–1 for ⛨ 3 on every ≡2 Strike) and a Boost Cannon above its right wing (col 4, row 2 for 5 into ≡2 gaps). On turn 13, swap the Pulse Core's Clamp (col 2, row 4) to a Straight Pipe and place a Boost Cannon above the Resonator's left wing (col 2, row 2) so Pulse fires 4 on odd ticks while pooling the Clamp to ⛨ 5 on odd ≡2 Strikes. Wins on tick 35.",
  ],
  description:
    "The Clockmaker drives Strike and Shutter from one visible escapement. Phase 1 ticks on cadence 2 (4-Strikes on even ticks, ⛨ 4 Shutters on odd ticks). Turn 11 cleanly swaps the core to cadence 3 (5-Strikes on ≡2, ⛨ 6 Shutters on ≡0). Turn 17 bolts on an Overflow Core: every unused Shutter point fires back +1 tick later on ≡1. Read the clock, retune live or meet the wall with your new Tuning Fork weld, and starve or shield the Overflow.",
  boardWidth: 7,
  boardHeight: 6,
  playerMaxHp: 18,
  enemyMaxHp: 124,
  playerMaxMana: 5,
  playerStarterPieces: [
    { instanceId: "cm-seed-pulse-w", defId: "pulse_core", x: 1, y: 5, rotation: 0 },
    { instanceId: "cm-seed-heavy-c", defId: "heavy_core", x: 3, y: 5, rotation: 0 },
    { instanceId: "cm-seed-heavy-e", defId: "heavy_core", x: 5, y: 5, rotation: 0 },
  ],
  playerTrayDefIds: [
    "tuning_fork",
    "fuse_cannon",
    "resonator",
    "capacitor",
    "capacitor",
    "sync_gate",
    "portal_in",
    "portal_in",
    "portal_out",
    "crossover_bridge",
    "crossover_bridge",
    "boost_cannon",
    "boost_cannon",
    "split_guard",
    "splitter_wedge",
    "alternator_gate",
    "rail_cannon",
    "rail_cannon",
    "rail_cannon",
    "aegis_clamp",
    "aegis_clamp",
    "aegis_clamp",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Master escapement: Pulse Core (swapped to Heavy Core on turn 11) → Resonator #1.
    { instanceId: "cm-clock-p1", defId: "enemy_emitter", x: 3, y: 1, rotation: 0 },
    { instanceId: "cm-res-1", defId: "enemy_resonator", x: 4, y: 2, rotation: 0 },
    // Strike branch (3 steps from clock): Left Wing (3,2) → Boost Cannon (3,3)-(3,4) → 4 (P1) / 5 (P2+) on tick 4.
    { instanceId: "cm-strike-cannon", defId: "enemy_boost_cannon", x: 3, y: 3, rotation: 0 },
    // Shutter branch (4 steps from clock): Core #1 (4,2) → Conduit (4,3) → Resonator #2 (5,4) → Clamps (4,5) & (5,5) → ⛨ 4 / ⛨ 6 on tick 5.
    { instanceId: "cm-shutter-feed", defId: "enemy_conduit", x: 4, y: 3, rotation: 0 },
    { instanceId: "cm-res-2", defId: "enemy_resonator", x: 5, y: 4, rotation: 0 },
    { instanceId: "cm-shutter-l", defId: "enemy_barrier", x: 4, y: 5, rotation: 0 },
    { instanceId: "cm-shutter-r", defId: "enemy_barrier", x: 5, y: 5, rotation: 0 },
    // Overflow cannon (idle until Phase 3 bolts enemy_overflow_core directly above it at (2,4)).
    { instanceId: "cm-overflow-cannon", defId: "enemy_cannon", x: 2, y: 5, rotation: 0 },
  ],
  scriptedEvents: [
    ...phase2Tempo.map((action) => ({ turn: THE_CLOCKMAKER_TEMPO_TURN, announcement: PHASE_2_TEMPO, action })),
    ...phase3Overflow.map((action) => ({ turn: THE_CLOCKMAKER_OVERFLOW_TURN, announcement: PHASE_3_OVERFLOW, action })),
  ],
};
