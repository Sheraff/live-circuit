import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 7 — SYMPATHY (Intro, open 5×5, two staggered Heavy Cores, unlocked sinks,
 * ONE Resonator; wins on tick 15 [Sword Core] / tick 30 [Shield Core] / tick 14 [Mid-Row Counter]).
 *
 * Aha: "Lanes that pass together ring a third orb worth their sum — and you decide whether that
 * bigger center orb cracks the wall or catches the chime."
 * Payoff: Arc 1's *Foreman* spectacle (recalled by Arc 3 L5 *The Operator*) finally reaches the
 * player's hands on an open 5×5 yard with unlocked sinks, turning Resonator placement, wing
 * synchronization, and outlet allocation (2× Rail Cannon + 1× Aegis Clamp) into one cohesive puzzle.
 *
 * Player board (100% open 5×5, 0 pylons, flows North, y=0 = front row facing Bellringer). ZERO
 * locked sinks — only two equal-cadence Heavy Cores (each emits a 3-orb on ticks 3, 6, 9, 12, 15…)
 * staggered in row and column:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .     .     .     .     .
 *   y=1   .     .     .     .     .      100% open 5×5 yard (0 pylons, 0 locked sinks)
 *   y=2   .     .     .     .     .
 *   y=3   .     .     .     .   [HVY]    Right Heavy Core (4,3) rot 0: 3 every 3 ticks out N
 *   y=4 [HVY]   .     .     .     .      Left  Heavy Core (0,4) rot 0: 3 every 3 ticks out N
 *
 * Parts Bin (9 cards, 15 mana total, 4 mana/turn; lean — canonical front-row builds use ALL 9 cards):
 *   ONE `resonator` (4), TWO `rail_cannon` (2 each), ONE `aegis_clamp` (2),
 *   THREE `straight_pipe` (1 each), TWO `elbow_pipe` (1 each).
 *   ZERO `portal_in` / `portal_out`, ZERO Capacitor, Fuse Cannon, Tuning Fork, Booster, Combiner,
 *   Sync Gate, or Arc 2 engines.
 *
 * Why Resonator placement + wing sync + sink allocation all matter:
 *   - Naive centered placement `Resonator (2,1)` (wings `(1,1)` & `(3,1)`):
 *       · Left  lane `(0,4) → (1,1)`: `d = 4` (arrives ticks 7, 10, 13…).
 *       · Right lane `(4,3) → (3,1)`: `d = 3` (arrives ticks 6, 9, 12…).
 *       · `4 ≢ 3 (mod 3)` → UNSYNCED! Each solo wing rings only `3` (`3 + 3 = 6` max pooled, or
 *         `⛨ 3` off-beat) — never breaking ⛨ 4 fast enough to outrace Bellringer's 6-chime.
 *   - Synchronized right-shifted placement `Resonator (3,1)` (wings `(2,1)` & `(4,1)`):
 *       · Left  lane `(0,4) → (0,3) → (0,2) → (1,2) → (2,2) → (2,1)`: `d = 5` (arrives 8, 11, 14…).
 *       · Right lane `(4,3) → (4,2) → (4,1)`: `d = 2` (arrives 5, 8, 11, 14…).
 *       · `5 ≡ 2 (mod 3)` → SYNCED from tick 8 onward! Both 3-orbs cross the wings together and
 *         ring a fresh `6` (`source: "resonator"`) in the center core, producing `3 | 6 | 3` on
 *         Bellringer's exact chime ticks (`9, 12, 15, 18…`, after tick 6's opening `3` solo guard)!
 *       · **Sword Core (Hint 3):** Cannons on left `(2,0)` & center `(3,0)` (`3 + 6 = 9` vs `⛨ 4` =
 *         `5` dmg on ticks 9, 12, 15 = 15 HP) + Clamp on right `(4,0)` (`⛨ 3` halves every 6-chime
 *         from tick 6 onward) → **Victory on tick 15 at 3/15 HP**.
 *       · **Shield Core (Fortress):** Clamp on center `(3,0)` (`⛨ 6` blocks 100% of every 6-chime
 *         from tick 9 onward!) + Cannons on both wings `(2,0)` & `(4,0)` (`3 + 3 = 6` vs `⛨ 4` =
 *         `2` dmg every 3 ticks) → **Victory on tick 30 at 12/15 HP**.
 *   - Synchronized mid-row placement `Resonator (3,2)` (wings `(2,2)` & `(4,2)`):
 *       · Left `d = 4` (`(0,4) → (0,3) → (1,3) → (2,3) → (2,2)`) & Right `d = 1` (`(4,3) → (4,2)`):
 *         `4 ≡ 1 (mod 3)` → SYNCED on ticks 7, 10, 13! Direct sinks fire on `8, 11, 14` (one tick
 *         early for Bellringer's `6, 9, 12` chime), so adding ONE Straight Pipe before the Clamp
 *         delays the shield onto the exact chime ticks → **Victory on tick 14 at 6/15 HP** (Sword
 *         Core) or **tick 29 at 12/15 HP** (Shield Core).
 *
 * Rival — *Bellringer* (static 5×5, flows South, y=4 = front row). 100% honest earlier Arc 1 / Arc 3
 * `rivalTwin` hardware (ZERO `enemy_resonator` spoiler, ZERO `initialOrbs`, 0 clashes, 0 spills):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .    PLS   HVY ▶ ELB   HVY      Wall A (col 0): PLS (0,1) → +2 (0,2) → SHD (0,3) ⇒ ⛨ 4 on 3, 5, 7…
 *   y=1  PLS   PIPE   .    PIPE  PIPE     Wall B (col 1): PLS (1,0) → PIPE (1,1) → +2 (1,2) → SHD (1,3) ⇒ ⛨ 4 on 4, 6, 8…
 *   y=2   +2    +2    .    PIPE  PIPE       ⇒ Flat ⛨ 4 Wall on EVERY tick starting on tick 3!
 *   y=3  SHD   SHD    .   [SNC═══SNC]     Twin Bell Chime (cols 2–4, Sync Gate callback):
 *   y=4   .     .     .    DMG   DMG        Long:  HVY (2,0, E) → ELB (3,0) → PIPE (3,1) → PIPE (3,2) → SNC_L (3,3) [d=4]
 *                                           Short: HVY (4,0, S) → PIPE (4,1) → PIPE (4,2) → SNC_R (4,3) [d=3, waits 1t]
 *                                           ⇒ latched 3 + 3 = 6 on ticks 6, 9, 12, 15, 18, 21… (5 grace ticks!).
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
    "Bellringer holds a flat ⛨ 4 wall on every tick starting on tick 3 while its Sync Gate tolls a heavy 3 + 3 twin-bell chime every 3 ticks (6, 9, 12, 15…). Raw 3-orbs bounce off ⛨ 4, and going unshielded loses on tick 12. Your Resonator lets orbs pass straight through both wings untouched while its center rings a fresh orb worth their sum — and you place the two Rail Cannons and Aegis Clamp yourself.",
    "Putting the Resonator dead-center leaves the two Heavy Core lanes 1 step off on their 3-tick beat, so the wings arrive on different ticks and only ring a 3. Shift the Resonator one tile right so the far-left core travels 5 steps into the left wing while the right core travels 2 steps straight up into the right wing: both 3-orbs cross together on ticks 8, 11 and 14, ringing a 6 in the center (3 | 6 | 3) right on Bellringer's chime beat!",
    "Turn 1: place the Resonator one row behind the front edge, shifted to the right side so its right wing sits above the right Heavy Core. Turn 2: place a Straight Pipe straight up from the right Heavy Core into that right wing, then start the left Heavy Core's lane going up one Straight Pipe, turning right through an Elbow Pipe, and continuing one Straight Pipe toward the center. Turn 3: place the final Elbow Pipe turning up into the Resonator's left wing, and cap the right outlet with the Aegis Clamp to halve every 6-chime starting on tick 6. Turn 4: place both Rail Cannons above the left wing and center core to fire 3 + 6 = 9 through ⛨ 4 on ticks 9, 12 and 15 (or put the Aegis Clamp on the center 6 for full chime immunity and fire both wings!).",
  ],
  description:
    "Bellringer keeps a flat ⛨ 4 wall up from tick 3 and tolls 3 + 3 every third beat (6, 9, 12, 15…). Your Resonator lets wing orbs pass through untouched while its center rings a fresh orb worth their sum — and all three outlets are yours to wire. Align both staggered Heavy Cores onto the same 3-tick beat so their wings ring a 6 in unison, then split your two Rail Cannons and Aegis Clamp between offense and defense.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 15,
  enemyMaxHp: 15,
  playerMaxMana: 4,
  playerBlockedCells: [],
  playerStarterPieces: [
    // Left Heavy Core: emits a 3-orb N into (0,3) every 3 ticks (3, 6, 9, 12, 15…).
    { instanceId: "a3l07-core-left", defId: "heavy_core", x: 0, y: 4, rotation: 0, locked: true },
    // Right Heavy Core: emits a 3-orb N into (4,2) every 3 ticks (3, 6, 9, 12, 15…).
    { instanceId: "a3l07-core-right", defId: "heavy_core", x: 4, y: 3, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "resonator",
    "rail_cannon",
    "rail_cannon",
    "aegis_clamp",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Wall Lane A (col 0): Pulse 2 → +2 → Clamp ⇒ ⛨ 4 on odd ticks 3, 5, 7, 9, 11…
    { instanceId: "a3l07-br-wall-a-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-wall-a-adder", defId: "enemy_adder", x: 0, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-wall-a-clamp", defId: "enemy_barrier", x: 0, y: 3, rotation: 0 },
    // Wall Lane B (col 1): Pulse 2 → Pipe → +2 → Clamp ⇒ ⛨ 4 on even ticks 4, 6, 8, 10, 12…
    { instanceId: "a3l07-br-wall-b-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a3l07-br-wall-b-pipe", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-wall-b-adder", defId: "enemy_adder", x: 1, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-wall-b-clamp", defId: "enemy_barrier", x: 1, y: 3, rotation: 0 },
    // Twin Bell Chime (cols 2–4, Sync Gate callback): unequal Heavy legs latch in enemy_sync_gate
    // at (4,3)+(3,3) (right tine waits 1 tick!) and toll 3 + 3 = 6 on ticks 6, 9, 12, 15, 18, 21…
    { instanceId: "a3l07-br-bell-long", defId: "enemy_heavy_emitter", x: 2, y: 0, rotation: 3 },
    { instanceId: "a3l07-br-bell-elbow", defId: "enemy_elbow", x: 3, y: 0, rotation: 3 },
    { instanceId: "a3l07-br-bell-lead-1", defId: "enemy_conduit", x: 3, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-bell-lead-2", defId: "enemy_conduit", x: 3, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-bell-short", defId: "enemy_heavy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a3l07-br-bell-short-p1", defId: "enemy_conduit", x: 4, y: 1, rotation: 0 },
    { instanceId: "a3l07-br-bell-short-p2", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "a3l07-br-bell-sync", defId: "enemy_sync_gate", x: 4, y: 3, rotation: 0 },
    { instanceId: "a3l07-br-bell-cannon-l", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },
    { instanceId: "a3l07-br-bell-cannon-r", defId: "enemy_cannon", x: 4, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
