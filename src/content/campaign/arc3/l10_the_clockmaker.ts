import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 10 — THE CLOCKMAKER ☠ (Boss, Open L 7×6, ZERO Cryo, target 32–50 ticks).
 *
 * Aha: "I can read any clock, retune mine live, and know when to stop dodging."
 *
 * Boss weld debut: `Tuning Fork` (`tuning_fork`, 5-cell U-weld: two `Sync Gate` tines welded under
 * a `Resonator`'s wings — latches `(a, b)` and releases `a | a+b | b` north on one tick, worth
 * `2(a + b)`). `playerMaxMana: 5` matches `Tuning Fork`'s 5-mana cost. Curated 24-card Arc 3 Bin
 * where every non-pipe card has a verified winning role (at most 1 `Portal Out`; zero `Combiner`
 * and zero `Booster Coil` so Portal Mainspring rings grow at honest `+3` per lap and cannot skip
 * Phase 3; zero Arc 2 compounding engines, zero Cryo/Armor anywhere).
 *
 * Player board (7×6, flows North, y=0 = front row facing the rival). Three unlocked starter cores
 * already sit on the board so turn 1 builds immediately: one Pulse Core (cadence 2) and two
 * Heavy Cores (cadence 3) **offset by 1 row** (`(3,5)` and `(5,4)`) so their straight North lanes
 * naturally arrive **1 tick apart** at `Tuning Fork` or `Sync Gate` — making the latch visibly
 * hold `≥ 1` tick every cycle before releasing together (while leaving a 1-mana move to re-sync
 * them manually as a legal player choice):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5   x=6
 *   y=0..3 .     .     .     .     .     .     .
 *   y=4    .     .     .     .     .    HVY    .      HVY (5,4): 3 on ticks 3, 6, 9… (1 row closer!)
 *   y=5    .    PLS    .    HVY    .     .     .      PLS (1,5): 2 on ticks 2, 4, 6…
 *                                                     HVY (3,5): 3 on ticks 3, 6, 9…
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
 * Five distinct verified winning archetypes (player 22 HP vs The Clockmaker 136 HP; all finish
 * comfortably at 6–10 HP [27%–45% HP] in 34–49 ticks, exercising every non-pipe card in the Bin):
 *   1. TUNING FORK WALL-BREAKER ("Meet the Wall" — literal Hint 3, zero Portal, zero live retunes):
 *      Boost Cannon (1,4)-(1,3) sits directly above Pulse (1,5) (4 on every even tick — hammering
 *      Phase 1 gaps and spilling through even Shutters). Pipe (3,4) feeds Tuning Fork (4,2)'s left
 *      tine while east Heavy (5,4) plugs straight into its right tine — visibly holding 1 tick
 *      every cycle before `sync_release` fires both together! Resonator (2,1) bridges left wing
 *      (3,2) into Clamps (2,0) & (3,0) (⛨ 6 on every ≡ 2 Strike = 100% Phase 2/3 Strike immunity!).
 *      Core (4,2) → Pipe (4,1) → Elbow (4,0) (S→E) → Rail Cannon (5,0) (W-in) lands 6 on every ≡ 0
 *      Shutter (0 Overflow!), while right wing (5,2) → Rail Cannon (5,1) fires 3 into every ≡ 1
 *      open gap. Wins on tick 48 (6/22 HP, 0 Overflow; Fork-first & 1-turn delay: tick 48, 6/22 HP;
 *      ablation without Fork loses on tick 20 with eHP = 77/136).
 *   2. RESONATOR MAINSPRING RING + DEFENSE: Heavy (5,4) → Pipe (5,3) feeds a period-3 Portal
 *      Mainspring Ring at Resonator (4,2) landing climbing volleys (9 → 12 → 15 → … → 33) on
 *      every ≡ 0 Shutter (0 Overflow!), while Heavy (3,5) (rotated West) guards ≡ 2 Strikes (⛨ 3)
 *      and Pulse (1,5) guards even ticks (⛨ 2). Wins on tick 36 (6/22 HP; 1-turn delay: tick 36,
 *      6/22 HP; 0 Overflow).
 *   3. LIVE RE-PHASE: READ → DODGE → STOP DODGING (NO Tuning Fork, NO Mainspring Ring): Turn 1
 *      slides east Heavy (5,4) → (5,5) so Resonator (4,4) bridges both Heavy Cores into Phase-1
 *      Pipe (4,3) → Rail Cannon (4,2) (aligning all 3 cannons onto open ticks 6 & 12!) and twin
 *      Boost Cannons (3,3) & (5,3) while Pulse Clamp (1,3) guards Phase 1. Turn 13 (Tempo) swaps
 *      empty Pipe (4,3) → Aegis Clamp (4,3) (⛨ 6 = 100% Phase 2/3 Strike immunity); Turns 13–16
 *      slide both Boost Cannons up to (3,2)/(5,2) to dodge Phase 2's ≡ 0 Shutter and swap Clamp
 *      (1,3) → Rail Cannon (1,3); Turn 17 STOPS DODGING and slides (5,2) back to (5,3) (5 on ≡ 0
 *      Shutter). Wins on tick 49 (7/22 HP; 1-turn delay: tick 49, 7/22 HP; unhurried one-edit-
 *      per-turn order wins tick 52 at 6/22 HP; skipping Turn 17 dies to Overflow on tick 25).
 *   4. SYNC GATE FORK-LESS WALL-BREAKER: Sync Gate (4,3)-(5,3) latches both uneven Heavy Cores
 *      (right gate visibly holds 2 ticks every cycle!) into 2× Boost Cannon (4,1)-(4,0) &
 *      (5,1)-(5,0), landing 5 + 5 = 10 on every ≡ 0 Shutter (7 cycles, 0 Overflow!), paired with
 *      Pulse → Resonator (1,4) → Split Guard (2,2) + Turn-13 Clamp slide. Wins on tick 34 (7/22 HP,
 *      0 Overflow). Ablation (replacing Sync Gate with pipes) breaks every 5+5=10 Shutter volley
 *      and leaks Overflow on odd Shutters.
 *   5. CAPACITOR OVERFLOW-DODGE LINE: Heavy (5,4) (rotated East) runs a gap-dodging period-3
 *      Portal Ring whose Boost Cannon (4,1)-(4,0) lands 100% of Phase 3 damage outside ≡ 0 ticks
 *      (letting 6 full 6-Overflow returns fire on ≡ 1: ticks 19, 22, 25, 28, 31, 34!) while its
 *      right wing clamps ≡ 2 Strikes (⛨ 3). Heavy (3,5) → Split Guard (3,4) adds ⛨ 2 on ≡ 2 (100%
 *      Phase 2/3 Strike immunity!) and merges with Pulse (Turn 13/15 retune) inside Capacitor
 *      (2,2) → Aegis Clamp (2,1), holding charge every cycle and blocking ≥ 4 (6/4/6/4/6/4) of
 *      every ≡ 1 Overflow return! Wins on tick 35 (10/22 HP on T13 / 8/22 HP on T15 / 6/22 HP on
 *      1-turn delay). Removing Capacitor loses on tick 25; removing Split Guard loses on tick 34.
 *
 * Verified losing lines (anti-cheese): passive play (defeat t14), unshielded rushes including
 * Turn-11/12/14 Portal→Cannon dumps and unshielded Fork (all defeat t14), pre-Phase-3 Turn-16
 * phase-skip dumps (defeat t17, eHP ≥ 60/136), Astra's tick-22 Fork→Resonator+Ring Overflow-
 * ignoring races (exact T1-Cannon trace defeats t22 with 12 rival HP standing; T15-Cannon variant
 * defeats t22 with 8 rival HP standing), Astra's Turn-4 static Pulse Period-2 Ring (1,0) and
 * non-Phase-2-adapted static Heavy-Clamp pairs (all defeat), Phase-1-only static builds (defeat
 * t19), and Phase-2-adapted builds that ignore Phase 3 Overflow (gap-dodging Period-3 Rings
 * with/without dumps defeat t23; Line 3 without Turn-17 stop-dodging defeats t25).
 */

const PHASE_2_TEMPO =
  "Phase 2 — Tempo: The Clockmaker swaps out its empty Pulse Core for a Heavy Core — the entire clock cleanly shifts from cadence 2 to cadence 3 (5-Strikes on ≡2, ⛨ 6 Shutters on ≡0)!";
const PHASE_3_OVERFLOW =
  "Phase 3 — Overflow: The Clockmaker bolts an Overflow Core above its waiting cannon — every unused Shutter shield point fires back +1 tick later on ≡1. Meet the wall to starve it, or shield the return!";

const phase2Tempo: ScriptedEnemyAction[] = [
  { type: "remove_piece", instanceId: "cm-clock-p1" },
  { type: "place_piece", piece: { instanceId: "cm-clock-p2", defId: "enemy_heavy_emitter", x: 2, y: 1, rotation: 0 } },
];

const phase3Overflow: ScriptedEnemyAction[] = [
  { type: "place_piece", piece: { instanceId: "cm-overflow-core", defId: "enemy_overflow_core", x: 1, y: 4, rotation: 0 } },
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
    "Read all three phases of The Clockmaker's escapement. Phase 1 (Tick) runs on cadence 2: 4-Strikes on even ticks (4, 6, 8, 10, 12) and ⛨ 4 Shutters on odd ticks (5, 7, 9, 11, 13). On turn 11 (Tempo) The Clockmaker cleanly swaps its Pulse Core for a Heavy Core, shifting to cadence 3: 5-Strikes on ≡2 (14, 17, 20…), ⛨ 6 Shutters on ≡0 (15, 18, 21…), and open gaps on ≡1. On turn 17 (Overflow) it bolts an Overflow Core above its waiting cannon: every unused point of ⛨ 6 fires back +1 tick later on ≡1 (19, 22, 25…).",
    "Your two Heavy Cores start staggered by 1 row (the middle core sits on the back row, while the right core sits one row ahead), so their lanes arrive 1 tick apart — a Tuning Fork or Sync Gate holds the early orb until both release together! In Phase 3 you have two real answers: MEET THE WALL on ≡0 (Tuning Fork, Sync Gate → 2× Boost Cannon, or a period-3 Portal Mainspring Ring) to spend all ⛨ 6 and starve Overflow to 0, OR attack the open gaps and bank two lanes through Capacitor → Aegis Clamp to block the ≡1 Overflow return.",
    "Tuning Fork wall-breaker (zero live retunes): place a Boost Cannon directly above the far-left Pulse Core to hammer every even gap. Place a Straight Pipe directly above the middle Heavy Core, then drop the Tuning Fork so its left tine sits above that Straight Pipe and its right tine sits directly above the right Heavy Core (the right tine holds 1 tick every cycle!). Place a Resonator to the left of the Fork's left outlet so its right wing sits right above that left outlet, and cap the Resonator's center and right outlets on the front row with two Aegis Clamps (⛨ 6 on every ≡2 Strike = full Phase 2/3 Strike immunity!). Route the Fork's center outlet up one Straight Pipe and an Elbow turning right on the front row into a Rail Cannon (6 on every ≡0 Shutter for zero Overflow!), and cap the Fork's right outlet directly with a Rail Cannon. Wins on tick 48.",
  ],
  description:
    "The Clockmaker drives Strike and Shutter from one visible escapement. Phase 1 ticks on cadence 2 (4-Strikes on even ticks, ⛨ 4 Shutters on odd ticks). Turn 11 cleanly swaps the core to cadence 3 (5-Strikes on ≡2, ⛨ 6 Shutters on ≡0). Turn 17 bolts on an Overflow Core: every unused Shutter point fires back +1 tick later on ≡1. Your two Heavy Cores start staggered by 1 row — latch them with your new Tuning Fork or Sync Gate to starve the wall, build a period-3 Mainspring Ring, retune live, or bank a Capacitor shield against the Overflow return.",
  boardWidth: 6,
  boardHeight: 6,
  playerMaxHp: 22,
  enemyMaxHp: 136,
  playerMaxMana: 5,
  playerStarterPieces: [
    { instanceId: "cm-seed-pulse-w", defId: "pulse_core", x: 0, y: 5, rotation: 0 },
    { instanceId: "cm-seed-heavy-c", defId: "heavy_core", x: 2, y: 5, rotation: 0 },
    { instanceId: "cm-seed-heavy-e", defId: "heavy_core", x: 4, y: 4, rotation: 0 },
  ],
  playerTrayDefIds: [
    "tuning_fork",
    "resonator",
    "capacitor",
    "sync_gate",
    "portal_in",
    "portal_out",
    "boost_cannon",
    "boost_cannon",
    "split_guard",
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
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Master escapement: Pulse Core (swapped to Heavy Core on turn 11) → Resonator #1.
    { instanceId: "cm-clock-p1", defId: "enemy_emitter", x: 2, y: 1, rotation: 0 },
    { instanceId: "cm-res-1", defId: "enemy_resonator", x: 3, y: 2, rotation: 0 },
    // Strike branch (3 steps from clock): Left Wing (2,2) → Boost Cannon (2,3)-(2,4) → 4 (P1) / 5 (P2+) on tick 4.
    { instanceId: "cm-strike-cannon", defId: "enemy_boost_cannon", x: 2, y: 3, rotation: 0 },
    // Shutter branch (4 steps from clock): Core #1 (3,2) → Conduit (3,3) → Resonator #2 (4,4) → Clamps (3,5) & (4,5) → ⛨ 4 / ⛨ 6 on tick 5.
    { instanceId: "cm-shutter-feed", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
    { instanceId: "cm-res-2", defId: "enemy_resonator", x: 4, y: 4, rotation: 0 },
    { instanceId: "cm-shutter-l", defId: "enemy_barrier", x: 3, y: 5, rotation: 0 },
    { instanceId: "cm-shutter-r", defId: "enemy_barrier", x: 4, y: 5, rotation: 0 },
    // Overflow cannon (idle until Phase 3 bolts enemy_overflow_core directly above it at (1,4)).
    { instanceId: "cm-overflow-cannon", defId: "enemy_cannon", x: 1, y: 5, rotation: 0 },
  ],
  scriptedEvents: [
    ...phase2Tempo.map((action) => ({ turn: THE_CLOCKMAKER_TEMPO_TURN, announcement: PHASE_2_TEMPO, action })),
    ...phase3Overflow.map((action) => ({ turn: THE_CLOCKMAKER_OVERFLOW_TURN, announcement: PHASE_3_OVERFLOW, action })),
  ],
};
