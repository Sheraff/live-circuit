import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 2 — LOCKSTEP (Intro, S 5×4, two staggered Heavy Cores, ONE Sync Gate; wins on tick 12).
 *
 * Aha: "The early lane waits for the late one."
 *
 * Player board (flows North, y=0 = front row). Two equal-cadence Heavy Cores are locked one row
 * apart, both firing North:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .    HVY    .     .     .      Front core (1,2): 3 every 3 ticks (produced on 3, 6, 9 …)
 *   y=3    .     .    HVY    .     .      Back  core (2,3): 3 every 3 ticks (produced on 3, 6, 9 …)
 *
 * Bin (5 cards, 8 mana total, 4 mana/turn = clean 2-turn build): Sync Gate (2), Rail Cannon ×2 (2
 * each), Straight Pipe ×2 (1 each). Zero Capacitor, Booster, Portal, Combiner, or detour padding.
 *
 * Why the stagger can never be piped away:
 *   - Both cores sit on ODD checkerboard cells (`1+2 = 3`, `2+3 = 5`), while any two adjacent
 *     Sync Gate tines have OPPOSITE checkerboard parity — so the early lane MUST arrive at least
 *     1 tick before the late one and visibly hold for its partner (`1 < 3`, no double-load clash).
 *   - Hitting The Shutter's open gap (`≡ 0 mod 3`, ticks 6, 9, 12, 15) without Sync Gate needs
 *     path length `d = 3` (2 pipes per lane = 4 pipes total), and the front core only has two cells
 *     above it anyway. With 2 pipes in the Bin, at most ONE lane can ever reach the gap unsynced.
 *
 * Rival — *The Shutter* (static, flows South, y=3 = front row). 100% honest Arc 1 `rivalTwin`
 * hardware (zero Arc 2/3/4 pieces or teases, so the Shutter's beat is the entire read):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   HVY   HVY    .     .    PLS     Col 0: HVY → +2 → +2*7 → SHD  ⇒ ⛨ 7 on 1, 4, 7, 10, 13, 16
 *   y=1   +2    +2     .     .     ║      Col 1: HVY → +2 → +2*7 → ELB ▶ SHD ⇒ ⛨ 7 on 2, 5, 8, 11, 14, 17
 *   y=2   +2*   +2*    .     .     ║      ⇒ ⛨ 7 on EVERY tick EXCEPT the 1-tick gap on 3, 6, 9, 12, 15!
 *   y=3   SHD   ELB ▶ SHD    .    DMG     Col 4: PLS → ║ → ║ → DMG      ⇒ 2-strike on 4, 6, 8, 10, 12, 14, 16
 *
 * Intended (Hint 3; The Shutter 18 HP, you 14 HP):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    DMG   DMG    .     .      Tick 4: front 3-orb enters Sync Gate (1,1) and WAITS;
 *   y=1    .    SNC═══SNC    .     .              back  3-orb enters Straight Pipe (2,2).
 *   y=2    .    HVY    ║     .     .      Tick 5: left tine (1,1) holds; back 3-orb loads (2,1).
 *   y=3    .     .    HVY    .     .      Tick 6: `sync_release` fires BOTH into (1,0) & (2,0) →
 *                                                 3 + 3 = 6 unblocked damage in the gap!
 *   → 6 damage on ticks 6, 9, 12 (18 total): The Shutter falls on tick 12; you finish with 4 HP
 *     left (having absorbed five 2-strikes on ticks 4, 6, 8, 10, 12).
 *     Even a 1-cycle-late setup still wins on tick 15 with 2 HP left.
 *
 * Why every Sync-Gate-free build loses:
 *   - Passive play: 2-strikes on 4, 6, 8, 10, 12, 14, 16 kill you on tick 16 (Shutter at 18 HP).
 *   - Both cannons direct (`d=1`, ticks 4, 7, 10, 13): 3 + 3 = 6 bounces cleanly off ⛨ 7 → 0 dmg.
 *   - One pipe per lane (`d=2`, ticks 5, 8, 11, 14): 3 + 3 = 6 bounces cleanly off ⛨ 7 → 0 dmg.
 *   - Unsynced dual-cannon (both pipes on the back core for `d=3`, front cannon direct at `d=1`):
 *     back lane lands 3 in every gap (6, 9, 12, 15 = 12 total) while the front lane bounces off
 *     ⛨ 7 on 4, 7, 10, 13 → dies on tick 16 with The Shutter still at 6 HP.
 *   - Rotating or relocating a loaded Sync Gate never releases a half-loaded gate or lets both
 *     lanes reach `d=3` without waiting.
 */
export const LOCKSTEP: EncounterDefinition = {
  id: "arc3-02-lockstep",
  name: "Lockstep",
  subtitle: "Wait for your partner",
  difficulty: 1,
  arcId: "arc-3",
  levelIndex: 2,
  levelKind: "intro",
  hints: [
    "Watch The Shutter on the Time Spine (Tab): its ⛨ 7 barrier is up on two ticks out of every three and opens for a single tick on 3, 6, 9, 12 and 15. Any shot landing on a closed tick bounces off ⛨ 7 — and one lane hitting the gaps alone only deals 12 before The Shutter's steady 2-strikes finish you on tick 16.",
    "A Sync Gate holds the first orb that arrives until its partner tine is loaded, then fires BOTH orbs together on the next tick. Bridge the two lanes at row 2: your front Heavy Core loads the left tine on tick 4 and waits one tick while the back core's orb travels through a single Straight Pipe to load the right tine on tick 5 — releasing both into the tick-6 gap.",
    "Turn 1: place a Straight Pipe directly above your back Heavy Core (col 3, row 3) and place the Sync Gate across row 2 (col 2 and col 3), sitting directly above the front core and the pipe. Turn 2: place both Rail Cannons on the front row right above the Sync Gate's two outlets. Both 3-orbs fire together on ticks 6, 9 and 12 for 18 damage.",
  ],
  description:
    "The Shutter raises ⛨ 7 on every tick except a single open gap every third beat (ticks 3, 6, 9, 12, 15). Your two Heavy Cores share the same 3-tick cadence, but they sit staggered a row apart — one lane alone can't outrace The Shutter's strikes. Use a Sync Gate so the early orb waits for its partner and both cannons fire together into every gap.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 14,
  enemyMaxHp: 18,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a3l02-front-heavy", defId: "heavy_core", x: 1, y: 2, rotation: 0, locked: true },
    { instanceId: "a3l02-back-heavy", defId: "heavy_core", x: 2, y: 3, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["sync_gate", "rail_cannon", "rail_cannon", "straight_pipe", "straight_pipe"],
  enemyInitialPieces: [
    // Shutter A (col 0): Heavy 3 → +2 → +2 → Clamp = ⛨ 7 on ticks 1, 4, 7, 10, 13, 16 (pre-loaded 7 covers tick 1).
    { instanceId: "a3l02-sh-core-a", defId: "enemy_heavy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "a3l02-sh-add-a1", defId: "enemy_adder", x: 0, y: 1, rotation: 0 },
    {
      instanceId: "a3l02-sh-add-a2",
      defId: "enemy_adder",
      x: 0,
      y: 2,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 7 }],
    },
    { instanceId: "a3l02-sh-wall-a", defId: "enemy_barrier", x: 0, y: 3, rotation: 0 },
    // Shutter B (col 1 → East into col 2): Heavy 3 → +2 → +2 → Elbow (N→E) → Clamp = ⛨ 7 on ticks 2, 5, 8, 11, 14, 17.
    { instanceId: "a3l02-sh-core-b", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a3l02-sh-add-b1", defId: "enemy_adder", x: 1, y: 1, rotation: 0 },
    {
      instanceId: "a3l02-sh-add-b2",
      defId: "enemy_adder",
      x: 1,
      y: 2,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 7 }],
    },
    { instanceId: "a3l02-sh-elbow-b", defId: "enemy_elbow", x: 1, y: 3, rotation: 0, flipped: true },
    { instanceId: "a3l02-sh-wall-b", defId: "enemy_barrier", x: 2, y: 3, rotation: 3 },
    // Steady clock pressure (col 4): Pulse 2 → Conduit → Conduit → Cannon = 2 damage on ticks 4, 6, 8, 10, 12, 14, 16.
    { instanceId: "a3l02-sh-strike-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a3l02-sh-strike-pipe1", defId: "enemy_conduit", x: 4, y: 1, rotation: 0 },
    { instanceId: "a3l02-sh-strike-pipe2", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "a3l02-sh-strike-cannon", defId: "enemy_cannon", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
