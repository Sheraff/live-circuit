import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 6 — ENCORE (Intro, 6×4, the hint line wins on tick 13).
 *
 * Aha: "The Echo Frame plays its socket tile TWICE — and the orb hopping back to +IN MERGES with the
 * next fresh orb. A Booster in the socket turns two 2s into one 8: 2 → 4 → (merge + 2) 6 → 8."
 *
 * Player board (flows North, y=0 = front row) — one East-bound lane, only the Pulse Core is pre-built.
 * Every card in the Bin is a straight tile, so the whole machine lives on row 2:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0    .     .     .     .     .     .
 *   y=1    .     .     .     .     .     .
 *   y=2   PLS▶   .     .     .     .     .      PLS = Pulse Core (locked, facing East):
 *   y=3    .     .     .     .     .     .            2 every 2 ticks, first orb out on tick 3
 *
 * Bin (5 cards, 4 mana per turn): Echo Frame, Booster Coil, Momentum Rail, Straight Pipe (decoy),
 * Rail Cannon. One of each — no second Booster, no Combiner, no Elbow, no Overclock Arm / Doubler /
 * Flywheel / Cryo.
 *
 * Rival — *Call & Response* (static, flows South, y=3 = front row; every row is turned to run East).
 * All honest `rivalTwin` hardware, and NO Echo Frame: the rival shows the merge on a Combiner instead.
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0   PLS ▶ MOM ▶ +2  ▶ MOM ▶ SHD    .      Wall A: 2 → 3 → 5 → 6 (the Booster bleeds the streak, the
 *   y=1   PLS ▶ PIPE▶ MOM ▶ +2  ▶ MOM ▶ SHD             2nd Rail starts again at +1): ⛨ 6 on odd ticks.
 *   y=2   PLS ▶ PIPE▶ PIPE▶ CMB ▶ DMG    .      Wall B: the same 6, one tile longer: ⛨ 6 on even ticks.
 *   y=3    .    PLS ▶ PIPE▶ ELB ▲   .    .       Both walls are pre-loaded (the machine is already humming),
 *                                                so a ⛨ 6 is up on EVERY tick from tick 3.
 *
 *   Call (row 2) and Response (row 3) reach the Combiner on the same tick and MERGE: 2 + 2 = 4, a
 *   4-hit on ticks 5, 7, 9 … — your 36 HP are gone on tick 21. (Combiner preview for later in the arc.)
 *
 * The frameless ceiling is 5 (Pulse + Booster + Rail, in either order): it never scratches ⛨ 6.
 *
 * Intended (hint 3; Call & Response 6 HP, you 36 HP): Echo Frame [Booster] → Rail → Cannon:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=2   PLS ▶ FRM [ +2  ] FRM ▶ MOM ▶ DMG
 *
 *   Orb 1: 2 → +IN → Booster 4 → exit cap → hops back to +IN just as orb 2 (a fresh 2) arrives there:
 *   MERGE 4 + 2 = 6 → Booster again 8 → exits → Rail 9. A 9 every 4 ticks (two 2s in, one 9 out):
 *   ticks 9 and 13 through ⛨ 6 → 3 + 3 → Call & Response falls on tick 13, you on 16 HP.
 *
 *   Every Echo-Frame-plus-Booster seating wins (all verified in the test file):
 *     E[B] → C                     8 on ticks 8, 12, 16   → tick 16, 12 HP (the bare lesson)
 *     E[B] → R → C, R → E[B] → C,  9 / 10 / 10 on 9, 13   → tick 13, 16 HP (the Rail's +1 BEFORE
 *     B → E[R] → C                                          the frame is counted twice by the merge)
 *     E[B] → P, P → E[B], B → E[P], E[R] → B  (8s)        → tick 17,  8 HP
 *
 * Why everything else loses (every loser dies on tick 21, Call & Response untouched unless noted):
 *   - Passive / any frameless line: 4 or 5 into ⛨ 6, every time.
 *   - Echo Frame without the Booster: E[P] = 2 + 2 = 4, E[R] = (3 merges with 2) 5 → Rail 6,
 *     E[P] → B = 6, E[P] → R = 5 — merges, but nothing worth replaying: all bounce.
 *   - Booster REPLAY micro (move the spent Booster ahead of its orb: B R B = 2 → 4 → 5 → 7, ZERO
 *     frame): one Booster can only serve every OTHER Pulse orb (it still holds orb n when orb n+1
 *     needs it at x=1), so a 7 lands every 4 ticks for 7 − 6 = 1: 4 of 6 HP by tick 18, dead on 21.
 *     Turning the loaded Booster North into an off-row Cannon lands on the very same ticks.
 *
 * Why 36 HP / 6 HP: two 9s (or three 8s) — a two-turn build — finish Call & Response by tick 16 with
 * at least 12 HP to spare; the frameless replay's 1-point pokes need six hits and only get four.
 */
export const ENCORE: EncounterDefinition = {
  id: "arc2-06-encore",
  name: "Encore",
  subtitle: "Play it again",
  difficulty: 2,
  arcId: "arc-2",
  levelIndex: 6,
  levelKind: "intro",
  hints: [
    "Call & Response raises a ⛨ 6 on EVERY tick from tick 3, and your best straight line — Pulse → Booster → Momentum Rail — only makes 5. Watch its rows of Pulse Cores: Call and Response reach the Combiner on the same tick and MERGE into one bigger orb. Your Echo Frame can merge too: it plays the tile in its middle socket twice, and an orb hopping back to +IN merges with the next fresh orb arriving there.",
    "Slot the Booster Coil in the Echo Frame's socket. Your first 2 is boosted to 4, hops back to +IN just as the next 2 arrives — they merge into 6 — and the 6 rides the Booster a second time: 8 every 4 ticks, 2 through the ⛨ 6. A plain pipe or a Rail in the socket only merges into 4 or 6. Want more? Put the Momentum Rail right after the frame for 9.",
    "Turn 1: the Echo Frame facing East right after your Pulse Core, and the Momentum Rail right after the frame. Turn 2: the Booster Coil in the frame's socket and the Rail Cannon at the end of the row. 2 → 4 → (merge with the next 2) 6 → 8 → Rail 9 lands through ⛨ 6 on ticks 9 and 13: 3 + 3, and Call & Response falls.",
  ],
  description:
    "Call & Response holds a ⛨ 6 up on every tick, and your Pulse Core's best straight line (Booster + Momentum Rail) only reaches 5. Its Combiner shows the trick: two orbs arriving together become one. Slot your Booster in an Echo Frame: each boosted orb hops back to +IN, merges with the next fresh 2 and rides the Booster again — 2 → 4 → 6 → 8.",
  boardWidth: 6,
  boardHeight: 4,
  playerMaxHp: 36,
  enemyMaxHp: 6,
  playerMaxMana: 4,
  playerStarterPieces: [{ instanceId: "a2l06-core", defId: "pulse_core", x: 0, y: 2, rotation: 1, locked: true }],
  playerTrayDefIds: ["echo_frame", "booster_coil", "momentum_straight", "straight_pipe", "rail_cannon"],
  enemyInitialPieces: [
    // Wall A (odd ticks): Pulse → Rail 3 → Booster 5 → Rail 6 → ⛨ 6 on ticks 3 (pre-loaded), 5, 7 …
    { instanceId: "a2l06-cr-core-a", defId: "enemy_emitter", x: 0, y: 0, rotation: 3 },
    {
      instanceId: "a2l06-cr-rail-a1",
      defId: "enemy_momentum_straight",
      x: 1,
      y: 0,
      rotation: 3,
      initialOrbs: [{ cellIndex: 0, value: 3 }],
    },
    { instanceId: "a2l06-cr-boost-a", defId: "enemy_adder", x: 2, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-rail-a2", defId: "enemy_momentum_straight", x: 3, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-wall-a", defId: "enemy_barrier", x: 4, y: 0, rotation: 3 },
    // Wall B (even ticks): the same 6 behind one more pipe → ⛨ 6 on ticks 4 (pre-loaded), 6, 8 …
    { instanceId: "a2l06-cr-core-b", defId: "enemy_emitter", x: 0, y: 1, rotation: 3 },
    {
      instanceId: "a2l06-cr-pipe-b",
      defId: "enemy_conduit",
      x: 1,
      y: 1,
      rotation: 3,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "a2l06-cr-rail-b1", defId: "enemy_momentum_straight", x: 2, y: 1, rotation: 3 },
    { instanceId: "a2l06-cr-boost-b", defId: "enemy_adder", x: 3, y: 1, rotation: 3 },
    { instanceId: "a2l06-cr-rail-b2", defId: "enemy_momentum_straight", x: 4, y: 1, rotation: 3 },
    { instanceId: "a2l06-cr-wall-b", defId: "enemy_barrier", x: 5, y: 1, rotation: 3 },
    // Call & Response: two Pulse orbs reach the Combiner together (2 + 2 = 4) → 4-hit on ticks 5, 7, 9 …
    { instanceId: "a2l06-cr-call", defId: "enemy_emitter", x: 0, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-call-pipe1", defId: "enemy_conduit", x: 1, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-call-pipe2", defId: "enemy_conduit", x: 2, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-combiner", defId: "enemy_combiner", x: 3, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-cannon", defId: "enemy_cannon", x: 4, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-response", defId: "enemy_emitter", x: 1, y: 3, rotation: 3 },
    { instanceId: "a2l06-cr-response-pipe", defId: "enemy_conduit", x: 2, y: 3, rotation: 3 },
    { instanceId: "a2l06-cr-response-elbow", defId: "enemy_elbow", x: 3, y: 3, rotation: 3, flipped: true },
  ],
  scriptedEvents: [],
};
