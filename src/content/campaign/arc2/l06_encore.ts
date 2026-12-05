import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 6 — ENCORE (Intro, 7×4, wins on tick 17).
 *
 * Aha: "The Echo Frame plays its socket tile twice — and a Momentum streak survives the hop! Three
 * Momentum Rails become FOUR rail passes: 3 → 4 → 6 → 9 → 13."
 *
 * Player board (flows North, y=0 = front row) — one long East-bound lane, only the Heavy Core is
 * pre-built. Every card in the Bin is a straight tile, so the whole machine lives on row 2:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5   x=6
 *   y=0    .     .     .     .     .     .     .
 *   y=1    .     .     .     .     .     .     .
 *   y=2   HVY▶   .     .     .     .     .     .      HVY = Heavy Core (locked, facing East):
 *   y=3    .     .     .     .     .     .     .            3 every 3 ticks from tick 3
 *
 * Bin (7 cards, 4 mana per turn): Echo Frame, 3× Momentum Rail, Booster Coil, Straight Pipe (decoy),
 * Rail Cannon. NO Bend (a 4th momentum tile would make a frameless 13), no spare core, no Shuttle,
 * no Combiner.
 *
 * Rival — *Call & Response* (static, flows South, y=3 = front row), all real `rivalTwin` hardware.
 * Three Heavy-fed walls, one per beat of the player's 3-tick cadence, and a Pulse-fed Echo Frame:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5   x=6
 *   y=0   HVY ▶ MOM ▶ MOM ▶ MOM ▶ MOM ▶ SHD    .      Wall A: 3 → 4 → 6 → 9 → 13: ⛨ 13 on ticks ≡ 0 (6, 9, 12 …)
 *   y=1   HVY ▶ PIPE▶ +2  ▶ MOM ▶ MOM ▶ MOM ▶ SHD    Wall B: 3 → 5 → 6 → 8 → 11: ⛨ 11 on ticks ≡ 1 (4, 7, 10 …)
 *   y=2   HVY ▶ PIPE▶ +2  ▶ MOM ▶ MOM ▶ MOM ▶ ELB    Wall C: the same 11, one tile longer: ⛨ 11 on ticks ≡ 2
 *   y=3   PLS ▶ FRM [ +2 ] FRM ▶ DMG    .    SHD      (5, 8, 11 …). The Booster of B and C is pre-loaded
 *                                                     with a 5 (the machine is already humming), so the
 *                                                     wall is up on EVERY tick from tick 4.
 *
 *   Front row, the call & response: Pulse → Echo Frame [Booster] → Rail Cannon. Each 2 is boosted to
 *   4, hops back to +IN and MERGES with the next fresh 2 (4 + 2 = 6) — the merge flashes every lap —
 *   then rides the Booster again: an 8-hit on ticks 7, 11, 15, 19 — your 32 HP are gone on tick 19.
 *
 * Walls B and C are literally the player's best straight line (Heavy + Booster + 3 Rails = 11): no
 * frameless build ever scratches the rival. Wall A shows the answer: FOUR rail passes make 13. It sits
 * at ⛨ 13 (not 11) so a hand-replayed Booster (moved ahead of its orb: B R R R B = 13) kept on the row
 * bounces; the replay variants that dodge it are capped by cadence instead (see below).
 *
 * Intended (Call & Response 6 HP, you 32 HP): Rail → Echo Frame [Rail] → Rail → Cannon:
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5   x=6
 *   y=2   HVY ▶ MOM ▶ FRM [ MOM ] FRM ▶ MOM ▶ DMG        3 → 4 → 6 → (hop) → 9 → 13
 *
 *   EVERY Heavy orb becomes a 13: ticks 11, 14 and 17 (≡ 2) through ⛨ 11: 2 + 2 + 2 → Call & Response
 *   falls on tick 17, you finish on 8 HP (8-hits on ticks 7, 11, 15). Seating all three Rails around
 *   the frame — E[R] R R and R R E[R] — is the same 13 on the same beat; those are the only 3 static
 *   machines that win.
 *
 * Why everything else loses (all verified in the test file, every loser dies on tick 19):
 *   - Passive: the 8-hits grind you down on tick 19.
 *   - Frameless R R R (9, ≡ 1) and R R R B (11, ≡ 2) and B R R R P (11, ≡ 0) all bounce for 0.
 *   - Echo[Booster] (7, copying the rival's front row): the Heavy has no partner to merge with — 7
 *     (or 10 with two Rails after it) bounces.
 *   - Booster replay micro (move the spent Booster ahead of its orb: B R R R B = 13, ZERO frame): one
 *     Booster can only serve every OTHER Heavy orb (it still holds orb n+1 at x=1 when orb n needs it
 *     at x=5), so a replayed 13 fires every 6 ticks, never every 3. Straight on, or turned North/South
 *     (while loaded) into a Cannon at (5,1)/(5,3), it lands on ≡ 0 (ticks 9, 15) into Wall A's ⛨ 13.
 *     Turned North through the decoy pipe into a Cannon at (5,0) it lands on ≡ 1 (ticks 10, 16) and
 *     pierces ⛨ 11 — but only 2 + 2 = 4 of 6 HP before tick 19. That cadence gap is what the 6 HP / 32
 *     HP tuning is for (at 4 HP this frameless micro won on tick 16).
 *   - Rail leapfrog micro: re-seated / moved Rails are unsettled (plain pipe for a tick) — no streak.
 *   - A moved tile drops the orb it holds, so no orb can be carried back for a second ride.
 *
 * Why 32 HP / 6 HP: the win needs three 13s, i.e. the Echo rig's every-3-ticks cadence from the very
 * first Heavy orb (one 8-hit of slack: you finish on 8 HP). Any frameless replay gets two shots at most
 * before the fourth 8-hit on tick 19; so does an Echo rig that misses its first orb (building the 11
 * line first and converting it after the tick-8 bounce lands only one 13, on tick 17).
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
    "Call & Response guards EVERY tick with a wall at least ⛨ 11 — exactly what your Heavy Core reaches through three Momentum Rails and the Booster (3 → 4 → 6 → 9 → 11), so no straight line can scratch it. Watch its front row: the Echo Frame plays the tile in its middle socket TWICE before letting the orb go.",
    "A Momentum streak survives the Echo Frame's hop back to +IN. Put a Momentum Rail inside the socket and the orb rides it twice, so three Rails become four rail passes: 3 → 4 → 6 → 9 → 13. Seat one Rail before the frame, one inside it, and one after it. You won't need the Booster or the plain pipe.",
    "Turn 1: a Momentum Rail right after your Heavy Core, then the Echo Frame facing East right after it. Turn 2: a Momentum Rail in the frame's socket, your last Momentum Rail after the frame, and the Rail Cannon at the end of the row. Every Heavy orb becomes a 13 and lands through its ⛨ 11 on ticks 11, 14 and 17: 2 + 2 + 2, and Call & Response falls.",
  ],
  description:
    "Call & Response walls you off with at least ⛨ 11 on every tick: your best straight line (Heavy + three Momentum Rails + Booster = 11) never scratches it. Its front row shows the trick: an Echo Frame plays its middle socket TWICE. Slot a Momentum Rail in yours: the streak survives the hop, so three Rails ride like four (3 → 4 → 6 → 9 → 13), and 13 pierces.",
  boardWidth: 7,
  boardHeight: 4,
  playerMaxHp: 32,
  enemyMaxHp: 6,
  playerMaxMana: 4,
  playerStarterPieces: [{ instanceId: "a2l06-core", defId: "heavy_core", x: 0, y: 2, rotation: 1, locked: true }],
  playerTrayDefIds: [
    "echo_frame",
    "momentum_straight",
    "momentum_straight",
    "momentum_straight",
    "booster_coil",
    "straight_pipe",
    "rail_cannon",
  ],
  enemyInitialPieces: [
    // Wall A (≡ 0): Heavy → 4 Rails → ⛨ 13 on ticks 6, 9, 12 … — four rail passes, the answer in plain sight.
    { instanceId: "a2l06-cr-core-a", defId: "enemy_heavy_emitter", x: 0, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-rail-a1", defId: "enemy_momentum_straight", x: 1, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-rail-a2", defId: "enemy_momentum_straight", x: 2, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-rail-a3", defId: "enemy_momentum_straight", x: 3, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-rail-a4", defId: "enemy_momentum_straight", x: 4, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-wall-a", defId: "enemy_barrier", x: 5, y: 0, rotation: 3 },
    // Wall B (≡ 1): Heavy → Pipe → Booster → 3 Rails → ⛨ 11 on ticks 4 (pre-loaded 5), 7, 10 …
    { instanceId: "a2l06-cr-core-b", defId: "enemy_heavy_emitter", x: 0, y: 1, rotation: 3 },
    { instanceId: "a2l06-cr-pipe-b", defId: "enemy_conduit", x: 1, y: 1, rotation: 3 },
    {
      instanceId: "a2l06-cr-boost-b",
      defId: "enemy_adder",
      x: 2,
      y: 1,
      rotation: 3,
      initialOrbs: [{ cellIndex: 0, value: 5 }],
    },
    { instanceId: "a2l06-cr-rail-b1", defId: "enemy_momentum_straight", x: 3, y: 1, rotation: 3 },
    { instanceId: "a2l06-cr-rail-b2", defId: "enemy_momentum_straight", x: 4, y: 1, rotation: 3 },
    { instanceId: "a2l06-cr-rail-b3", defId: "enemy_momentum_straight", x: 5, y: 1, rotation: 3 },
    { instanceId: "a2l06-cr-wall-b", defId: "enemy_barrier", x: 6, y: 1, rotation: 3 },
    // Wall C (≡ 2): the same line plus an Elbow down into ⛨ 11 on ticks 5 (pre-loaded 5), 8, 11 …
    { instanceId: "a2l06-cr-core-c", defId: "enemy_heavy_emitter", x: 0, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-pipe-c", defId: "enemy_conduit", x: 1, y: 2, rotation: 3 },
    {
      instanceId: "a2l06-cr-boost-c",
      defId: "enemy_adder",
      x: 2,
      y: 2,
      rotation: 3,
      initialOrbs: [{ cellIndex: 0, value: 5 }],
    },
    { instanceId: "a2l06-cr-rail-c1", defId: "enemy_momentum_straight", x: 3, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-rail-c2", defId: "enemy_momentum_straight", x: 4, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-rail-c3", defId: "enemy_momentum_straight", x: 5, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-elbow-c", defId: "enemy_elbow", x: 6, y: 2, rotation: 3 },
    { instanceId: "a2l06-cr-wall-c", defId: "enemy_barrier", x: 6, y: 3, rotation: 0 },
    // Front row, the call & response: Pulse → Echo Frame [Booster] → Rail Cannon. Every lap the
    // returning 4 merges with a fresh 2 at +IN (6), rides the Booster again: 8 on ticks 7, 11, 15 …
    { instanceId: "a2l06-cr-pulse", defId: "enemy_emitter", x: 0, y: 3, rotation: 3 },
    { instanceId: "a2l06-cr-echo", defId: "enemy_echo_frame", x: 1, y: 3, rotation: 3 },
    { instanceId: "a2l06-cr-echo-boost", defId: "enemy_adder", x: 2, y: 3, rotation: 3 },
    { instanceId: "a2l06-cr-cannon", defId: "enemy_cannon", x: 4, y: 3, rotation: 3 },
  ],
  scriptedEvents: [],
};
