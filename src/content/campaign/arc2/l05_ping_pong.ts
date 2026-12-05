import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 5 — PING-PONG (Intro, S/M 5×6, wins on tick 17).
 *
 * Aha: "One Heavy Core + a Skim Pipe → Shuttle 2×. The main orb hits track A, the skimmed 1 reaches
 * track B one tick later, so the 2× head bounces back and forth by itself: a doubled attack AND a
 * doubled shield from ONE core."
 *
 * Player board (flows North, y=0 = front row). Only the Heavy Core is pre-built; `##` are two pylons.
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2   ##     .     .     .    ##       ## = pylons (blocked cells)
 *   y=3    .     .     .     .     .
 *   y=4    .     .     .     .     .
 *   y=5    .     .    HVY    .     .       HVY = Heavy Core (locked): 3 every 3 ticks from tick 3
 *
 * Bin (9 cards, 4 mana per turn): Skim Pipe, Shuttle 2×, 2× Momentum Rail, 1× Momentum Bend, Elbow
 * Pipe, Straight Pipe, Rail Cannon, Aegis Clamp. NO Splitter, Alternator, Overclock Arm, Combiner or
 * Cryo. The straight `Heavy → Rail → Rail → Skim → Shuttle → Cannon` column is 6 cells: the board is
 * exactly 6 tall, with a free column on both sides of the core.
 *
 * Rival — *Counterweight* (static, flows South, y=5 = front row), 100% real `rivalTwin` hardware: a
 * Skim + Shuttle ping-pong in the middle (the lesson, run backwards), hung between two counterweights.
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   HVY    .    HVY    .    HVY      Centre (the ping-pong): 3 → rail 4 → skim 3 + 1. The 3 hits
 *   y=1   MOM    .    MOM   ELB ◀ SKM        track A: ×2 = 6 → its Clamp, ⛨ 6 on ticks ≡ 2 (mod 3). The
 *   y=2   MOM   MBN ◀ SKM   PIPE  MOM        skimmed 1 bends (1 → 2) into track B a tick later: ×2 = 4 →
 *   y=3   SHD   2×B   2×A   DMG   MOM        its Cannon, a 4-hit on ticks ≡ 0 (6, 9, 12 …).
 *   y=4    .    DMG   SHD   SHD ◀ MBN      Left counterweight: 3 → 4 → 6 → ⛨ 6 on ticks ≡ 1 (4, 7, 10 …).
 *   y=5    .     .     .     .     .      Right counterweight: 3 → skim 2 + 1; the 2 rides two rails and
 *                                           a Bend (2 → 3 → 5 → 8) → ⛨ 8 on ticks ≡ 0; the bare 1 crawls
 *                                           Elbow → Pipe into a 1-chip on ticks ≡ 2 (5, 8, 11 …).
 *
 * So Counterweight guards EVERY tick from tick 4 (⛨ 6 / 6 / 8), hits for 4 on ≡ 0 and chips 1 on ≡ 2.
 * Its own ping-pong is the worked example: its doubled main orb is its barrier, its doubled skim its hit.
 *
 * Intended (Counterweight 16 HP, you 10 HP), live from the very first orb (3 turns of 4 mana):
 *
 *        x=0   x=1   x=2   x=3   x=4             (or the mirror: Skim Pipe and Shuttle flipped,
 *   y=0    .     .    DMG   SHD    .              the skim lane West through (1,2) → (1,1))
 *   y=1    .     .    2×A   2×B    .
 *   y=2   ##     .    SKM ═▶ MBN   ##
 *   y=3    .     .    MOM    .     .
 *   y=4    .     .    MOM    .     .
 *   y=5    .     .    HVY    .     .
 *
 *   main  3 → 4 → 6 → skim 5 → track A ×2 = 10 → DMG on ticks 8, 11, 14, 17 (≡ 2): 10 − ⛨ 6 = 4 a beat.
 *   skim  1 → Bend 2 → track B ×2 = 4 → ⛨ 4 on ticks 9, 12, 15 (≡ 0): eats every 4-hit whole.
 *   You take the tick-6 hit (nothing can block it in time) and five 1-chips (the last one lands in your
 *   winning tick) → victory on tick 17 at 1 HP.
 *
 * Why 16 HP: the most ANY line can deal by tick 9 is 12 (one 18 through the ⛨ 6 on tick 8 — e.g. the
 * Rail → Rail → Momentum Bend 9 hand-rotated North into the lit Shuttle track on turn 7), and without a
 * ⛨ 4 on tick 9 you die on tick 9. So Counterweight needs > 12 HP; every value 13–16 keeps the intended
 * line at four 4-point beats (tick 17), and 16 leaves the 12-point burst a full beat short (4 HP).
 * You stay at 10 HP: at 11, a Clamp-less rig survives tick 9 and a second hand-rotated 18 on tick 11
 * would win on the shared KO.
 *
 * Why everything else loses (verified in the test file):
 *   - Passive: 1 + 4 + 1 + 4 = 10 → dead on tick 9. ANY machine without ⛨ 4 on tick 9 dies on tick 9.
 *   - Undoubled Skim line (no Shuttle): the 5 bounces off every guard and the ⛨ 2 leaks → dead on tick 12.
 *   - Pure attack rushes — the doubled 10 without a Clamp, a single-track 12, the max-streak 18 — all
 *     die on tick 9, and nothing can deal 16 by then. The 18 (Rail → Rail → Bend → Shuttle) only fits
 *     on the attack beat by firing East/West off the Bend's row: the pylons take exactly those cells,
 *     so a static one lands a beat later, into ⛨ 8 (10 damage, Counterweight on 6 HP).
 *   - Live-rotation bursts: hand-rotating the loaded Bend North into the lit track on turn 7 lands the 18
 *     on the attack beat (12 damage on tick 8) — Counterweight on 4 HP, you dead on tick 9. Without a
 *     Skim, one orb per beat either blocks the 4-hit or attacks, so two 12-bursts cost two unblocked
 *     4-hits plus the chips: dead on tick 9 or 12 every time. Exhaustively verified over every Bend
 *     rotation / Shuttle re-arm schedule on the burst rigs (with or without a Clamp lane): none wins.
 *   - Re-arming the Shuttle head by hand (move it every beat) is legal, but still has no shield.
 *   - Same-tick arrivals are impossible here: the skimmed orb always has an odd number of extra cells to
 *     travel (grid parity), so a Skim can only feed the two tracks on different ticks. Exhaustively
 *     verified: no static machine ever lands orbs on both tracks on the same tick.
 *   - Of 176,581 behaviourally distinct static machines with a Cannon, exactly 20 win and every one
 *     doubles on BOTH tracks (Skim + Shuttle + Clamp); the fastest are the two intended mirrors (tick 17).
 *     Slower ping-pongs also win (cannon detour: tick 19; main on the unlit track B: a shared KO on tick
 *     20; swapped jobs — doubled main shields, doubled 1 rides all three momentum tiles into the cannon:
 *     ticks 31–32).
 */
export const PING_PONG: EncounterDefinition = {
  id: "arc2-05-ping-pong",
  name: "Ping-Pong",
  subtitle: "One core, both tracks doubled",
  difficulty: 3,
  arcId: "arc-2",
  levelIndex: 5,
  levelKind: "intro",
  hints: [
    "From tick 4 Counterweight guards every tick (⛨ 6 on the beat your cannon will fire) and hits for 4 every third tick, so from ONE Heavy Core you need a hit above 6 AND a ⛨ 4 on its strike. Its own machine shows how: a Skim Pipe splits each orb into a main orb and a 1, and the 1 has one extra cell to travel, so it trails exactly one tick behind. Feed the two into the two tracks of a Shuttle 2× and the head bounces between them, doubling BOTH.",
    "Charge the main orb with both Momentum Rails BEFORE the Skim Pipe (3 → 4 → 6, skimmed to 5 + 1). Send the 5 straight into the Shuttle's lit track A (× 2 = 10, through the ⛨ 6) and bend the skimmed 1 through the Momentum Bend into track B a tick later (1 → 2, × 2 = ⛨ 4, the whole 4-hit). Rail Cannon above track A, Aegis Clamp above track B — skip the plain Elbow and Straight Pipe.",
    "Turn 1: both Momentum Rails straight above your Heavy Core, the Skim Pipe above them (side port East). Turn 2: the Shuttle 2× right above the Skim Pipe — lit track A over the Skim, track B to its East — and the Momentum Bend East of the Skim, turning North into track B. Turn 3: Rail Cannon above track A, Aegis Clamp above track B. Your 10s land on ticks 8, 11, 14 and 17; your ⛨ 4 eats the hits on 9, 12 and 15.",
  ],
  description:
    "Counterweight runs the machine you need, backwards: a Skim Pipe splits its Heavy orb, the main orb crosses its Shuttle 2× on track A and the skimmed 1 crosses track B one tick later, so the head bounces and BOTH get doubled — its 6 is a barrier, its 4 a hit. Turn it around: rails before the Skim, the doubled 10 into your Rail Cannon, the skimmed 1 through a Momentum Bend and the Shuttle into a ⛨ 4. One core, doubled attack AND doubled shield.",
  boardWidth: 5,
  boardHeight: 6,
  playerBlockedCells: [
    { x: 0, y: 2 },
    { x: 4, y: 2 },
  ],
  playerMaxHp: 10,
  enemyMaxHp: 16,
  playerMaxMana: 4,
  playerStarterPieces: [{ instanceId: "a2l05-core", defId: "heavy_core", x: 2, y: 5, rotation: 0, locked: true }],
  playerTrayDefIds: [
    "skim_pipe",
    "shuttle_doubler",
    "momentum_straight",
    "momentum_straight",
    "momentum_elbow",
    "elbow_pipe",
    "straight_pipe",
    "rail_cannon",
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // Centre — the ping-pong: 3 → rail 4 → skim 3 + 1. Main → track A 6 → ⛨ 6 (≡ 2); skim 1 → Bend 2 → track B 4 → 4-hit (≡ 0).
    { instanceId: "a2l05-cw-core", defId: "enemy_heavy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a2l05-cw-rail", defId: "enemy_momentum_straight", x: 2, y: 1, rotation: 0 },
    { instanceId: "a2l05-cw-skim", defId: "enemy_skim_pipe", x: 2, y: 2, rotation: 0 },
    { instanceId: "a2l05-cw-bend", defId: "enemy_momentum_elbow", x: 1, y: 2, rotation: 1, flipped: true },
    { instanceId: "a2l05-cw-shuttle", defId: "enemy_shuttle_doubler", x: 2, y: 3, rotation: 0 },
    { instanceId: "a2l05-cw-barrier", defId: "enemy_barrier", x: 2, y: 4, rotation: 0 },
    { instanceId: "a2l05-cw-cannon", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 },
    // Left counterweight: 3 → 4 → 6 → ⛨ 6 (≡ 1).
    { instanceId: "a2l05-cw-core-l", defId: "enemy_heavy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "a2l05-cw-rail-l1", defId: "enemy_momentum_straight", x: 0, y: 1, rotation: 0 },
    { instanceId: "a2l05-cw-rail-l2", defId: "enemy_momentum_straight", x: 0, y: 2, rotation: 0 },
    { instanceId: "a2l05-cw-barrier-l", defId: "enemy_barrier", x: 0, y: 3, rotation: 0 },
    // Right counterweight: 3 → skim 2 + 1. Main 2 → 3 → 5 → Bend 8 → ⛨ 8 (≡ 0); the bare 1 → Elbow → Pipe → 1-chip (≡ 2).
    { instanceId: "a2l05-cw-core-r", defId: "enemy_heavy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a2l05-cw-skim-r", defId: "enemy_skim_pipe", x: 4, y: 1, rotation: 0 },
    { instanceId: "a2l05-cw-rail-r1", defId: "enemy_momentum_straight", x: 4, y: 2, rotation: 0 },
    { instanceId: "a2l05-cw-rail-r2", defId: "enemy_momentum_straight", x: 4, y: 3, rotation: 0 },
    { instanceId: "a2l05-cw-bend-r", defId: "enemy_momentum_elbow", x: 4, y: 4, rotation: 0 },
    { instanceId: "a2l05-cw-barrier-r", defId: "enemy_barrier", x: 3, y: 4, rotation: 1 },
    { instanceId: "a2l05-cw-elbow-r", defId: "enemy_elbow", x: 3, y: 1, rotation: 1, flipped: true },
    { instanceId: "a2l05-cw-pipe-r", defId: "enemy_conduit", x: 3, y: 2, rotation: 0 },
    { instanceId: "a2l05-cw-chip", defId: "enemy_cannon", x: 3, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
