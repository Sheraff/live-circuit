import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 7 — SYMPATHY (Intro, S 5×5, two staggered Twin Buses, 3 locked front-row cannons,
 * twin-chamber center divider, ONE Resonator; wins on tick 15).
 *
 * Aha: "Lanes that pass together ring a third orb into being."
 * Payoff: Arc 1's *Foreman* spectacle (recalled by Arc 3 L5 *The Operator*) finally reaches the
 * player's hands — and teaches the partial-success lesson "together is better, not together or nothing."
 *
 * Player board (5×5, flows North, y=0 = front row facing Bellringer). Three Rail Cannons are locked
 * across the front row `(1,0)`, `(2,0)`, `(3,0)` flanked by corner pylons `(0,0)`, `(0,1)`, `(4,0)`,
 * `(4,1)` and a 2-tile center divider `(2,2)`, `(2,3)` directly beneath the Resonator's core (closing
 * every 1-source flip-loop, rotate-180° loop, and movable-cannon cashout while cleanly framing the
 * left and right chambers). Two equal-cadence Twin Buses (each emits a 2-orb every 3 ticks:
 * 3, 6, 9, 12, 15; both welded shield sinks face strictly off-board and are unreachable) sit at
 * unequal distances from the Resonator's wings:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   █    DMG   DMG   DMG    █      Locked Rail Cannons at (1,0), (2,0), (3,0) (input S)
 *   y=1   █     .     .     .     █      Corner pylons (0,0),(0,1),(4,0),(4,1) + center divider (2,2),(2,3)
 *   y=2 [BUS]▶  .     █     .     .      Left  Twin Bus (0,2) rot 1: 2 every 3 ticks out E (SHD (0,3) in W off-board)
 *   y=3 [SHD]   .     █     .     .
 *   y=4   .     .     .   [BUS] [SHD]    Right Twin Bus (3,4) rot 0: 2 every 3 ticks out N (SHD (4,4) in S off-board)
 *
 * Parts Bin (8 cards, 11 mana total, 4 mana/turn; intended build uses 6 cards = 9 mana in 3 turns):
 *   ONE `resonator` (4), TWO `straight_pipe` (1 each), FIVE `elbow_pipe` (1 each).
 *   ZERO movable `rail_cannon`, ZERO `portal_in` / `portal_out`, ZERO Capacitor, Fuse Cannon,
 *   Tuning Fork, Booster, Combiner, Sync Gate, Aegis Clamp, or Arc 2 engines.
 *
 * Cadence-3 synchronization & partial-success arithmetic:
 *   - Naive short routing into `Resonator (2,1)` (wings `(1,1)` & `(3,1)`):
 *       · Left  lane: `(0,2) → Elbow (1,2) → wing (1,1)` = `d = 2` (arrives ticks 5, 8, 11, 14).
 *       · Right lane: `(3,4) → Pipe (3,3) → Pipe (3,2) → wing (3,1)` = `d = 3` (arrives ticks 6, 9, 12, 15).
 *       · `2 ≢ 3 (mod 3)` → UNSYNCED! Each wing arrives alone and rings a `2` in the core →
 *         `2 + 2 = 4` vs ⛨ 3 = 1 dmg on ticks 6, 7, 9, 10, 12, 13, 15, 16 (8/15 total → defeat on tick 16).
 *         Clear partial-success feedback (visibly chips 1 on every active beat, NOT zero), yet too slow.
 *   - Synchronized routing (+2 East elbow detour on the right lane):
 *       · Right lane: `(3,4) → (3,3) → (4,3) → (4,2) → (3,2) → wing (3,1)` = `d = 5 ≡ 2 (mod 3)`!
 *       · Tick 5: opening left 2-orb rings `2` alone → tick 6 chips `1` (4 vs ⛨ 3).
 *       · Ticks 8, 11, 14: BOTH 2-orbs cross the wings together → `produce (source: "resonator", value: 4)`
 *         → `2 + 4 + 2 = 8` pooled volley cracks ⛨ 3 for 5 dmg on ticks 9, 12, 15 (1 + 5 + 5 + 4 = 15 HP!).
 *
 * Rival — *Bellringer* (static 5×5, flows South, y=4 = front row). 100% honest earlier Arc 3 / Arc 1
 * `rivalTwin` hardware (ZERO `enemy_resonator` spoiler, ZERO `initialOrbs`; recalls `enemy_portal_in/out`
 * and `enemy_sync_gate`):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    HVY   HVY    .      Wall A (col 0): HVY → SHD                 ⇒ ⛨ 3 on 2, 5, 8, 11, 14 …
 *   y=1    .     .    PIPE  PIPE  HVY     Wall B (col 1): HVY → PIPE → SHD          ⇒ ⛨ 3 on 3, 6, 9, 12, 15 …
 *   y=2    .    HVY   P-IN  SNC═══SNC     Wall C (col 2): HVY → PIPE → P-IN ⇝ P-OUT → SHD ⇒ ⛨ 3 on 4, 7, 10, 13, 16 …
 *   y=3   HVY   PIPE  P-OUT DMG   DMG       ⇒ Flat ⛨ 3 Wall on EVERY tick starting on tick 2!
 *   y=4   SHD   SHD   SHD    .     .      Twin Bell Chime (cols 3–4): HVY (3,0) → PIPE → SNC_L & HVY (4,1) → SNC_R
 *                                           → DMG/DMG ⇒ latched 3 + 3 = 6 on ticks 4, 7, 10, 13, 16 (30 HP gone on tick 16!).
 *
 * Intended build (Hint 3; Bellringer 15 HP, you 30 HP):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   █    DMG   DMG   DMG    █       T1 (4 mana): Resonator at (2,1) [wings (1,1) & (3,1), core (2,1)]
 *   y=1   █    [W]   [C]   [W]    █       T2 (4 mana): Elbows at (1,2) [W→N], (3,3) [S→E], (4,3) [W→N], (4,2) [S→W]
 *   y=2 [BUS]▶ ELB    █    ELB ◀ ELB      T3 (1 mana): Elbow at (3,2) [E→N]
 *   y=3 [SHD]   .     █    ELB ▶ ELB
 *   y=4   .     .     .   [BUS] [SHD]
 *
 *   ⇒ Victory on tick 15 with 6/30 HP left (chimes on 4, 7, 10, 13 = 24 dmg; Bellringer falls before tick 16).
 */
export const SYMPATHY: EncounterDefinition = {
  id: "arc3-07-sympathy",
  name: "Sympathy",
  subtitle: "Ring in unison",
  difficulty: 2,
  arcId: "arc-3",
  levelIndex: 7,
  levelKind: "intro",
  hints: [
    "Bellringer holds a flat ⛨ 3 wall on every tick starting on tick 2 while its Sync Gate tolls a heavy 3 + 3 twin-bell chime every 3 ticks (4, 7, 10, 13, 16). Raw 2-orbs from your two Twin Buses bounce off ⛨ 3, and even two synced cannons only deal 1 per cycle. Your Resonator sits right beneath all three locked Rail Cannons: wing orbs pass straight through while the center core rings a fresh orb worth their sum.",
    "Routing both Twin Buses straight into the Resonator's wings leaves the right lane 1 step longer than the left (3 steps vs 2 steps on a 3-tick beat), so the wings arrive on different ticks. Each solo wing only rings a 2 (2 + 2 = 4 vs ⛨ 3 = 1 damage per beat) — visibly chipping, yet too slow to beat Bellringer. Add a +2 elbow detour to the right lane (5 steps ≡ 2 mod 3): now both 2-orbs cross the wings together on ticks 8, 11 and 14, ringing a 4 in the center so 2 + 4 + 2 = 8 cracks ⛨ 3 for 5.",
    "Turn 1: place the Resonator directly beneath the three locked Rail Cannons (second row from the front, centered on column 3). Turn 2: place an Elbow Pipe east of the left Twin Bus turning north into the left wing, then start a 4-elbow detour above the right Twin Bus turning east, north, and west back toward column 4. Turn 3: place the final Elbow Pipe turning north into the right wing. Both wings ring a 4 together on ticks 8, 11 and 14, cracking ⛨ 3 for 5 on ticks 9, 12 and 15.",
  ],
  description:
    "Bellringer keeps a flat ⛨ 3 wall up starting on tick 2 and tolls 3 + 3 every third beat. Your Resonator fits directly beneath the three locked Rail Cannons: wing orbs pass through untouched while the center core rings a fresh orb worth their sum. Your two Twin Buses sit at unequal distances — separate wings only chip 1 per beat, so add a +2 detour to bring them onto the same tick, ring a 4, and crack ⛨ 3 for 5.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 30,
  enemyMaxHp: 15,
  playerMaxMana: 4,
  playerBlockedCells: [
    // Corner pylons framing the 3-cannon battery
    { x: 0, y: 0 },
    { x: 0, y: 1 },
    { x: 4, y: 0 },
    { x: 4, y: 1 },
    // Center twin-chamber divider directly beneath the Resonator core
    { x: 2, y: 2 },
    { x: 2, y: 3 },
  ],
  playerStarterPieces: [
    // Locked 3-cannon battery along the front row (all input S).
    { instanceId: "a3l07-cannon-l", defId: "rail_cannon", x: 1, y: 0, rotation: 0, locked: true },
    { instanceId: "a3l07-cannon-c", defId: "rail_cannon", x: 2, y: 0, rotation: 0, locked: true },
    { instanceId: "a3l07-cannon-r", defId: "rail_cannon", x: 3, y: 0, rotation: 0, locked: true },
    // Left Twin Bus: producer at (0,2) fires E into (1,2) every 3 ticks (3, 6, 9, 12, 15);
    // its welded shield sink at (0,3) has input W (off-board, unreachable).
    { instanceId: "a3l07-bus-left", defId: "twin_bus", x: 0, y: 2, rotation: 1, locked: true },
    // Right Twin Bus: producer at (3,4) fires N into (3,3) every 3 ticks (3, 6, 9, 12, 15);
    // its welded shield sink at (4,4) has input S (off-board, unreachable).
    { instanceId: "a3l07-bus-right", defId: "twin_bus", x: 3, y: 4, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "resonator",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Wall Lane A (col 0): Heavy 3 → Clamp ⇒ ⛨ 3 on ticks 2, 5, 8, 11, 14 …
    { instanceId: "a3l07-br-wall-a-core", defId: "enemy_heavy_emitter", x: 0, y: 3, rotation: 0 },
    { instanceId: "a3l07-br-wall-a-clamp", defId: "enemy_barrier", x: 0, y: 4, rotation: 0 },
    // Wall Lane B (col 1): Heavy 3 → Pipe → Clamp ⇒ ⛨ 3 on ticks 3, 6, 9, 12, 15 …
    { instanceId: "a3l07-br-wall-b-core", defId: "enemy_heavy_emitter", x: 1, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-wall-b-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
    { instanceId: "a3l07-br-wall-b-clamp", defId: "enemy_barrier", x: 1, y: 4, rotation: 0 },
    // Wall Lane C (col 2, Portal callback): Heavy 3 → Pipe → Portal In ⇝ Portal Out → Clamp ⇒ ⛨ 3 on 4, 7, 10, 13, 16 …
    { instanceId: "a3l07-br-wall-c-core", defId: "enemy_heavy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a3l07-br-wall-c-pipe", defId: "enemy_conduit", x: 2, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-wall-c-pin", defId: "enemy_portal_in", x: 2, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-wall-c-pout", defId: "enemy_portal_out", x: 2, y: 3, rotation: 0 },
    { instanceId: "a3l07-br-wall-c-clamp", defId: "enemy_barrier", x: 2, y: 4, rotation: 0 },
    // Twin Bell Chime (cols 3–4, Sync Gate callback): unequal Heavy legs latch in enemy_sync_gate at (4,2)+(3,2)
    // and toll 3 + 3 = 6 pooled damage on ticks 4, 7, 10, 13, 16 (30 HP gone on tick 16).
    { instanceId: "a3l07-br-bell-long", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "a3l07-br-bell-lead", defId: "enemy_conduit", x: 3, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-bell-short", defId: "enemy_heavy_emitter", x: 4, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-bell-sync", defId: "enemy_sync_gate", x: 4, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-bell-cannon-l", defId: "enemy_cannon", x: 3, y: 3, rotation: 0 },
    { instanceId: "a3l07-br-bell-cannon-r", defId: "enemy_cannon", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
