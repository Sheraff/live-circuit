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
 * Rival — *Counterweight* (static, flows South, y=5 = front row), five plain lanes of honest Arc 1 +
 * Momentum rival hardware. NO Skim Pipe and NO Shuttle 2× anywhere: the rival shows the numbers you must
 * beat, never the machine that beats them.
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   HVY   HVY   HVY   HVY ▶ SPL ▲    x=0  ⛨ 8 on ≡ 0: 3 → Rail 4 → Rail 6 → Adder 8 → Pipe → Barrier.
 *   y=1   MOM   PIPE  PIPE  ELB ◀ SPL ▷   x=1  4-hit on ≡ 0: 3 → Pipe → Pipe → Pipe → Rail 4 → Cannon.
 *   y=2   MOM   PIPE  MOM   DMG   HVY      x=2  ⛨ 6 on ≡ 2: 3 → Pipe → Rail 4 → Rail 6 → Barrier.
 *   y=3   ADD   PIPE  MOM    .    MOM      x=4  ⛨ 6 on ≡ 1: 3 → Rail 4 → Rail 6 → Barrier (core at y=2).
 *   y=4   PIPE  MOM   SHD    .    MOM      x=3 → x=4 → x=3  1-chip on ≡ 2: Heavy 3 → Splitter 2 + 2 (North
 *   y=5   SHD   DMG    .     .    SHD          spills off top edge) → Splitter 1 + 1 (East spills off right
 *                                              edge) → Elbow → Cannon. Zero interior spills.
 *
 * So Counterweight guards EVERY tick from tick 4 (⛨ 6 on 4, 7, 10 …; ⛨ 6 on 5, 8, 11 …; ⛨ 8 on 6, 9,
 * 12 …), hits for 4 on ≡ 0 (6, 9, 12 …) and chips 1 on ≡ 2 (5, 8, 11 …). Every beat is one lane long,
 * and every single rival piece is an honest 180° twin of player hardware (zero custom rival-only pieces).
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
 * You stay at 10 HP: at 11+, a Clamp-less rig survives tick 9 and a cheap 4-click Bend-rotation +
 * Shuttle re-arm skip would win on tick 11 (faster than intended tick 17, skipping Skim Pipe & Clamp).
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
    "From tick 4 Counterweight guards EVERY tick — ⛨ 6, ⛨ 6, ⛨ 8, round and round — and hits for 4 every third tick (6, 9, 12 …), with a 1-chip in between. Your one Heavy Core fires once per 3 ticks, so each orb must do TWO jobs: land a hit above the ⛨ 6 AND, one tick later, a ⛨ 4 on the 4-hit. A Skim Pipe makes two orbs out of one, and the skimmed 1 has one extra cell to travel, so it trails exactly one tick behind. Can one Shuttle 2× double both?",
    "Charge the main orb with both Momentum Rails BEFORE the Skim Pipe (3 → 4 → 6, skimmed to 5 + 1). Send the 5 straight into the Shuttle's lit track A (× 2 = 10, through the ⛨ 6) and bend the skimmed 1 through the Momentum Bend into track B a tick later (1 → 2, × 2 = ⛨ 4, the whole 4-hit). The head bounces back by itself. Rail Cannon above track A, Aegis Clamp above track B — skip the plain Elbow and Straight Pipe.",
    "Turn 1: both Momentum Rails straight above your Heavy Core, the Skim Pipe above them (side port facing right). Turn 2: the Shuttle 2× right above the Skim Pipe — lit track A over the Skim, track B to its right — and the Momentum Bend directly right of the Skim, turning up into track B. Turn 3: Rail Cannon above track A, Aegis Clamp above track B. Your 10s land on ticks 8, 11, 14 and 17; your ⛨ 4 eats the hits on 9, 12 and 15.",
  ],
  description:
    "Counterweight never drops its guard: five plain lanes put ⛨ 6, ⛨ 6 and ⛨ 8 up on every tick from tick 4, a 4-hit lands every third tick and a 1-chip sneaks in between. One Heavy Core, one orb every 3 ticks — so every orb has to do two jobs: punch through a ⛨ 6 AND, one tick later, raise a ⛨ 4. Make one orb into two, and make one Shuttle 2× double them both.",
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
    // x=0 — ⛨ 8 on ≡ 0: 3 → Rail 4 → Rail 6 → Adder 8 → Pipe → Barrier (6 cells: ticks 6, 9, 12 …).
    { instanceId: "a2l05-cw-core-g0", defId: "enemy_heavy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "a2l05-cw-rail-g0a", defId: "enemy_momentum_straight", x: 0, y: 1, rotation: 0 },
    { instanceId: "a2l05-cw-rail-g0b", defId: "enemy_momentum_straight", x: 0, y: 2, rotation: 0 },
    { instanceId: "a2l05-cw-adder-g0", defId: "enemy_adder", x: 0, y: 3, rotation: 0 },
    { instanceId: "a2l05-cw-pipe-g0", defId: "enemy_conduit", x: 0, y: 4, rotation: 0 },
    { instanceId: "a2l05-cw-barrier-g0", defId: "enemy_barrier", x: 0, y: 5, rotation: 0 },
    // x=1 — the 4-hit on ≡ 0: 3 → Pipe → Pipe → Pipe → Rail 4 → Cannon (6 cells: ticks 6, 9, 12 …).
    { instanceId: "a2l05-cw-core-hit", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a2l05-cw-pipe-hit1", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "a2l05-cw-pipe-hit2", defId: "enemy_conduit", x: 1, y: 2, rotation: 0 },
    { instanceId: "a2l05-cw-pipe-hit3", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
    { instanceId: "a2l05-cw-rail-hit", defId: "enemy_momentum_straight", x: 1, y: 4, rotation: 0 },
    { instanceId: "a2l05-cw-cannon", defId: "enemy_cannon", x: 1, y: 5, rotation: 0 },
    // x=2 — ⛨ 6 on ≡ 2: 3 → Pipe → Rail 4 → Rail 6 → Barrier (5 cells: ticks 5, 8, 11 …).
    { instanceId: "a2l05-cw-core-g2", defId: "enemy_heavy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a2l05-cw-pipe-g2", defId: "enemy_conduit", x: 2, y: 1, rotation: 0 },
    { instanceId: "a2l05-cw-rail-g2a", defId: "enemy_momentum_straight", x: 2, y: 2, rotation: 0 },
    { instanceId: "a2l05-cw-rail-g2b", defId: "enemy_momentum_straight", x: 2, y: 3, rotation: 0 },
    { instanceId: "a2l05-cw-barrier-g2", defId: "enemy_barrier", x: 2, y: 4, rotation: 0 },
    // x=3 → x=4 → x=3 — the 1-chip on ≡ 2: Heavy Core 3 (East) → Splitter 2 + 2 (North spills off top
    // edge) → Splitter 1 + 1 (East spills off right edge) → Elbow → Cannon (5 cells: ticks 5, 8, 11 …).
    { instanceId: "a2l05-cw-core-chip", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 3 },
    { instanceId: "a2l05-cw-splitter-chip1", defId: "enemy_splitter", x: 4, y: 0, rotation: 3 },
    { instanceId: "a2l05-cw-splitter-chip2", defId: "enemy_splitter", x: 4, y: 1, rotation: 0 },
    { instanceId: "a2l05-cw-elbow-chip", defId: "enemy_elbow", x: 3, y: 1, rotation: 1, flipped: true },
    { instanceId: "a2l05-cw-chip", defId: "enemy_cannon", x: 3, y: 2, rotation: 0 },
    // x=4 — ⛨ 6 on ≡ 1: 3 → Rail 4 → Rail 6 → Barrier (4 cells: ticks 4, 7, 10 …).
    { instanceId: "a2l05-cw-core-g1", defId: "enemy_heavy_emitter", x: 4, y: 2, rotation: 0 },
    { instanceId: "a2l05-cw-rail-g1a", defId: "enemy_momentum_straight", x: 4, y: 3, rotation: 0 },
    { instanceId: "a2l05-cw-rail-g1b", defId: "enemy_momentum_straight", x: 4, y: 4, rotation: 0 },
    { instanceId: "a2l05-cw-barrier-g1", defId: "enemy_barrier", x: 4, y: 5, rotation: 0 },
  ],
  scriptedEvents: [],
};
