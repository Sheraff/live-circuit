import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 7 — SYMPATHY (Intro, open S 5×5, two staggered Heavy Cores, 3 locked front-row cannons,
 * ONE Resonator; wins on tick 15).
 *
 * Aha: "Lanes that pass together ring a third orb into being."
 * Payoff: Arc 1's *Foreman* spectacle (recalled by Arc 3 L5 *The Operator*) finally reaches the
 * player's hands — and teaches the partial-success lesson "together is better, not together or nothing."
 *
 * Player board (100% open 5×5, 0 pylons, flows North, y=0 = front row facing Bellringer). Three Rail
 * Cannons are locked across the front row `(1,0)`, `(2,0)`, `(3,0)`. Two equal-cadence Heavy Cores
 * (each emits a 3-orb every 3 ticks: 3, 6, 9, 12, 15) sit at unequal distances from the Resonator's wings:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .    DMG   DMG   DMG    .      Locked Rail Cannons at (1,0), (2,0), (3,0) (input S)
 *   y=1   .     .     .     .     .      100% open 5×5 yard (0 pylons)
 *   y=2 [HVY]▶  .     .     .     .      Left  Heavy Core (0,2) rot 1: 3 every 3 ticks out E
 *   y=3   .     .     .     .     .
 *   y=4   .     .     .   [HVY]   .      Right Heavy Core (3,4) rot 0: 3 every 3 ticks out N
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
 *       · `2 ≢ 3 (mod 3)` → UNSYNCED! Each wing arrives alone and rings a `3` in the core →
 *         `3 + 3 = 6` vs ⛨ 5 = 1 dmg on ticks 6, 7, 9, 10, 12, 13, 15, 16 (8/21 total → defeat on tick 16).
 *         Clear partial-success feedback (visibly chips 1 on every active beat, NOT zero), yet too slow.
 *   - Synchronized routing (+2 elbow detour on the right lane — either East via col 4 or mirrored West via col 2):
 *       · East detour: `(3,4) → (3,3) → (4,3) → (4,2) → (3,2) → wing (3,1)` = `d = 5 ≡ 2 (mod 3)`!
 *       · West detour: `(3,4) → (3,3) → (2,3) → (2,2) → (3,2) → wing (3,1)` = `d = 5 ≡ 2 (mod 3)`!
 *       · Tick 5: opening left 3-orb rings `3` alone → tick 6 chips `1` (6 vs ⛨ 5).
 *       · Ticks 8, 11, 14: BOTH 3-orbs cross the wings together → `produce (source: "resonator", value: 6)`
 *         → `3 + 6 + 3 = 12` pooled volley cracks ⛨ 5 for 7 dmg on ticks 9, 12, 15 (1 + 7 + 7 + 6 = 21 HP;
 *         even missing tick 6's chip still deals 7 + 7 + 7 = 21 HP!).
 *
 * Rival — *Bellringer* (static 5×5, flows South, y=4 = front row). 100% honest earlier Arc 3 / Arc 1
 * `rivalTwin` hardware (ZERO `enemy_resonator` spoiler, ZERO `initialOrbs`; recalls `enemy_adder`,
 * `enemy_portal_in/out`, and `enemy_sync_gate`):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0  HVY    .     .    HVY    .      Wall A (col 0): HVY (0,2) → +2 → SHD ⇒ ⛨ 5 on 3, 6, 9, 12, 15 …
 *   y=1  P-IN  HVY  P-OUT  PIPE  HVY     Wall B (col 1): HVY (1,1) → PIPE → +2 → SHD ⇒ ⛨ 5 on 4, 7, 10, 13, 16 …
 *   y=2  HVY   PIPE  PIPE  SNC═══SNC     Wall C (0→2):   HVY (0,0) → P-IN (0,1) ⇝ P-OUT (2,1) → PIPE → +2 → SHD ⇒ ⛨ 5 on 5, 8, 11, 14 …
 *   y=3  +2    +2    +2    DMG   DMG       ⇒ Flat ⛨ 5 Wall on EVERY tick starting on tick 3!
 *   y=4  SHD   SHD   SHD    .     .      Twin Bell Chime (cols 3–4): HVY (3,0) → PIPE → SNC_L & HVY (4,1) → SNC_R
 *                                          → DMG/DMG ⇒ latched 3 + 3 = 6 on ticks 4, 7, 10, 13, 16 (30 HP gone on tick 16!).
 *
 * Intended build (Hint 3; Bellringer 21 HP, you 30 HP; mirrored West detour via col 2 wins identically):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .    DMG   DMG   DMG    .       T1 (4 mana): Resonator at (2,1) [wings (1,1) & (3,1), core (2,1)]
 *   y=1   .    [W]   [C]   [W]    .       T2 (4 mana): Elbows at (1,2) [W→N], (3,3) [S→E], (4,3) [W→N], (4,2) [S→W]
 *   y=2 [HVY]▶ ELB    .    ELB ◀ ELB      T3 (1 mana): Elbow at (3,2) [E→N]
 *   y=3   .     .     .    ELB ▶ ELB
 *   y=4   .     .     .   [HVY]   .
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
    "Bellringer holds a flat ⛨ 5 wall on every tick starting on tick 3 while its Sync Gate tolls a heavy 3 + 3 twin-bell chime every 3 ticks (4, 7, 10, 13, 16). Raw 3-orbs from your two Heavy Cores bounce off ⛨ 5, and even two synced cannons only deal 1 per cycle. Your Resonator sits right beneath all three locked Rail Cannons: wing orbs pass straight through while the center core rings a fresh orb worth their sum.",
    "Routing both Heavy Cores straight into the Resonator's wings leaves the right lane 1 step longer than the left (3 steps vs 2 steps on a 3-tick beat), so the wings arrive on different ticks. Each solo wing only rings a 3 (3 + 3 = 6 vs ⛨ 5 = 1 damage per beat) — visibly chipping, yet too slow to beat Bellringer. Add a +2 elbow detour to the right lane (5 steps ≡ 2 mod 3 — bending either east or west): now both 3-orbs cross the wings together on ticks 8, 11 and 14, ringing a 6 in the center so 3 + 6 + 3 = 12 cracks ⛨ 5 for 7.",
    "Turn 1: place the Resonator directly beneath the three locked Rail Cannons (second row from the front, centered on column 3). Turn 2: place an Elbow Pipe east of the left Heavy Core turning north into the left wing, then start a 4-elbow detour above the right Heavy Core turning east, north, and west back toward column 4 (or mirror it west, north, and east). Turn 3: place the final Elbow Pipe turning north into the right wing. Both wings ring a 6 together on ticks 8, 11 and 14, cracking ⛨ 5 for 7 on ticks 9, 12 and 15.",
  ],
  description:
    "Bellringer keeps a flat ⛨ 5 wall up starting on tick 3 and tolls 3 + 3 every third beat. Your Resonator fits directly beneath the three locked Rail Cannons: wing orbs pass through untouched while the center core rings a fresh orb worth their sum. Your two Heavy Cores sit at unequal distances — separate wings only chip 1 per beat, so add a +2 detour to bring them onto the same tick, ring a 6, and crack ⛨ 5 for 7.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 30,
  enemyMaxHp: 21,
  playerMaxMana: 4,
  playerBlockedCells: [],
  playerStarterPieces: [
    // Locked 3-cannon battery along the front row (all input S).
    { instanceId: "a3l07-cannon-l", defId: "rail_cannon", x: 1, y: 0, rotation: 0, locked: true },
    { instanceId: "a3l07-cannon-c", defId: "rail_cannon", x: 2, y: 0, rotation: 0, locked: true },
    { instanceId: "a3l07-cannon-r", defId: "rail_cannon", x: 3, y: 0, rotation: 0, locked: true },
    // Left Heavy Core: emits a 3-orb E into (1,2) every 3 ticks (3, 6, 9, 12, 15).
    { instanceId: "a3l07-core-left", defId: "heavy_core", x: 0, y: 2, rotation: 1, locked: true },
    // Right Heavy Core: emits a 3-orb N into (3,3) every 3 ticks (3, 6, 9, 12, 15).
    { instanceId: "a3l07-core-right", defId: "heavy_core", x: 3, y: 4, rotation: 0, locked: true },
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
    // Wall Lane A (col 0): Heavy 3 → +2 → Clamp ⇒ ⛨ 5 on ticks 3, 6, 9, 12, 15 …
    { instanceId: "a3l07-br-wall-a-core", defId: "enemy_heavy_emitter", x: 0, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-wall-a-adder", defId: "enemy_adder", x: 0, y: 3, rotation: 0 },
    { instanceId: "a3l07-br-wall-a-clamp", defId: "enemy_barrier", x: 0, y: 4, rotation: 0 },
    // Wall Lane B (col 1): Heavy 3 → Pipe → +2 → Clamp ⇒ ⛨ 5 on ticks 4, 7, 10, 13, 16 …
    { instanceId: "a3l07-br-wall-b-core", defId: "enemy_heavy_emitter", x: 1, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-wall-b-pipe", defId: "enemy_conduit", x: 1, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-wall-b-adder", defId: "enemy_adder", x: 1, y: 3, rotation: 0 },
    { instanceId: "a3l07-br-wall-b-clamp", defId: "enemy_barrier", x: 1, y: 4, rotation: 0 },
    // Wall Lane C (col 0 → Portal → col 2): Heavy 3 → Portal In ⇝ Portal Out → Pipe → +2 → Clamp ⇒ ⛨ 5 on 5, 8, 11, 14 …
    { instanceId: "a3l07-br-wall-c-core", defId: "enemy_heavy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "a3l07-br-wall-c-pin", defId: "enemy_portal_in", x: 0, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-wall-c-pout", defId: "enemy_portal_out", x: 2, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-wall-c-pipe", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-wall-c-adder", defId: "enemy_adder", x: 2, y: 3, rotation: 0 },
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
