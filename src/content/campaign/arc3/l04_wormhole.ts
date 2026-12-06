import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 4 — WORMHOLE (Intro, S 5×4, target 10–16 ticks; intended line wins on tick 12).
 *
 * Aha: "A warp costs no travel whether it crosses one cell or six, so I can fix timing that pipes can't."
 *
 * Portal contract: an orb arriving at `Portal In` lands at `Portal Out` on the SAME simulation tick
 * and leaves `Portal Out` on the next tick — as if `Portal In` and `Portal Out` were a single cell.
 * Orthogonal pipe detours always add an even `+2`, so pipes can never flip checkerboard parity. A
 * warp flips parity if and only if the Manhattan distance `|x_out - x_in| + |y_out - y_in|` between
 * its endpoints is ODD (replacing an odd-length pipe route with zero travel).
 *
 * Player board (5×4, flows North, y=0 = front row). A column of blocked pylons at (2,0)–(2,2) splits
 * the board with a single back-row corridor at (2,3). Both locked Pulse Cores share EVEN checkerboard
 * parity (`x + y` even: `(0,2) → 2`, `(1,3) → 4`), while the far-side locked Rail Cannon sits on ODD
 * parity (`(3,0) → 3`):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     █    DMG    .     DMG  = Rail Cannon (locked, rot 0, input S = (3,1))
 *   y=1    .     .     █     .     .     █    = blocked pylons at (2,0), (2,1), (2,2)
 *   y=2  PLS1    .     █     .     .     PLS1 = Pulse Core (locked, rot 0 → fires N into (0,1))
 *   y=3    .   PLS2▶   .     .     .     PLS2 = Pulse Core (locked, rot 1 → fires E into (2,3))
 *
 * Parity theorem (airtight, even under live pipe edits): every pipe-only path from EITHER Pulse Core
 * to the locked Rail Cannon has ODD length (`d ≡ 1 mod 2`). Since Pulse Cores emit on even ticks
 * (2, 4, 6 …), every portal-free shot lands on an ODD tick (7, 9, 11 …) — straight into The Courier's
 * ⛨ 2 Shutter. No Booster, Capacitor, Combiner or spare Rail Cannon sits in the Bin.
 *
 * Bin (9 cards, 10 mana, 4 mana/turn): ONE `Portal In`, ONE `Portal Out`, ONE `Aegis Clamp`,
 * `Straight Pipe` ×3, `Elbow Pipe` ×3.
 *
 * Rival — *The Courier* (static 5×4, flows South, y=3 = front row). 100% honest `rivalTwin` hardware,
 * recalling L2 *Lockstep* with a real `enemy_sync_gate` and zero future spoilers:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    PLS    .     .     .     Strike long leg:  (1,0) PLS → (1,1) PIPE → (1,2) SNC_L
 *   y=1    .   PIPE   PLS    .    PLS    Strike short leg: (2,1) PLS → (2,2) SNC_R (waits 1 tick!)
 *   y=2    .   SNC_L SNC_R   .   PIPE    Shutter (col 4):  (4,1) PLS → (4,2) PIPE → (4,3) SHD
 *   y=3    .   DMG   DMG     .    SHD
 *
 * Tick-tock watch face:
 *   - ODD ticks (3, 5, 7, 9 …):  Shutter UP (⛨ 2). Every portal-free shot bounces harmlessly.
 *   - EVEN ticks (4, 6, 8, 10 …): Shutter OPEN (⛨ 0), and `enemy_sync_gate` releases a latched
 *     `2 + 2 = 4` strike from columns 1 & 2.
 *
 * Intended build (Hint 3; you 14 HP, The Courier 10 HP):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     █    DMG    .
 *   y=1  P-IN    .     █   P-OUT   .     Attack: PLS1 → P-IN (0,1) ⟹ P-OUT (3,1) → DMG (M = 3, ODD!)
 *   y=2  PLS1    .     █     .     .             hits open Shutter on EVEN ticks 4, 6, 8, 10, 12 (10 dmg).
 *   y=3    .   PLS2▶  PIPE  SHD    .     Shield: PLS2 → PIPE (2,3) → SHD (3,3) (d = 2, EVEN!)
 *                                                raises ⛨ 2 on EVEN ticks 4, 6, 8, 10, 12 (halves 4 → 2).
 *   → Victory on tick 12 at 4 HP! Swapping cores (`PLS2 → P-IN (2,3) ⟹ P-OUT (3,1)` + `PLS1` shield)
 *     also wins on tick 12 at 4 HP; 1-cell (`M = 1`) and 5-cell (`M = 5`) odd warps win on tick 14 at 2 HP.
 *
 * Why everything else loses:
 *   - Passive / unshielded / off-beat Clamp (`d = 1`, odd ticks): 4 dmg on 4, 6, 8, 10 → defeat on tick 10.
 *   - Long way round (`PLS2 → (2,3) → (3,3) → (3,2) → (3,1) → DMG`, `d = 5`) or any `+2` pipe detour:
 *     hits ODD ticks 7, 9, 11 … (0 damage through ⛨ 2); even with a perfect shield, 2 dmg/strike kills on tick 16.
 *   - Wrong-parity portal endpoints (even Manhattan distance, e.g. `(2,3) ⟹ (3,2)` `M = 2`, or
 *     `(0,1) ⟹ (3,2)` `M = 4`, or `(0,0) ⟹ (3,1)` `M = 4`): still ODD arrival ticks → 0 dmg → defeat on tick 16.
 */
export const WORMHOLE: EncounterDefinition = {
  id: "arc3-04-wormhole",
  name: "Wormhole",
  subtitle: "Skip the miles",
  difficulty: 2,
  arcId: "arc-3",
  levelIndex: 4,
  levelKind: "intro",
  hints: [
    "The Courier keeps a strict tick-tock beat: its ⛨ 2 Shutter is UP on every ODD tick (3, 5, 7 …) and OPEN on every EVEN tick (4, 6, 8 …), when its Sync Gate also fires a latched 2 + 2 strike. Any pipe route around the pylons from either Pulse Core to your locked Rail Cannon has an odd length, so every shot hits the Shutter — and pipe detours always add +2, never flipping parity.",
    "An orb entering Portal In lands at Portal Out on the same tick and leaves on the next — zero travel across any distance. Place Portal In and Portal Out an ODD number of grid steps apart (opposite checkerboard squares) to flip your shots into the EVEN Shutter gap, and run your other Pulse Core through one pipe into the Aegis Clamp so your ⛨ 2 lands on the EVEN strike beat.",
    "Turn 1: place Portal In directly north of the left Pulse Core, Portal Out directly below the locked Rail Cannon (a 3-cell warp straight across the pylons), and a Straight Pipe facing east right of the bottom Pulse Core through the gap. Turn 2: cap that Straight Pipe with the Aegis Clamp facing east. From tick 4 onward, every even tick lands a clean 2 through the open Shutter and raises ⛨ 2 against the latched pair — winning on tick 12.",
  ],
  description:
    "Pylons split the board, and the corridor around them lands every shot one tick off — straight into The Courier's odd-tick Shutter. A Portal warps orbs across any distance in zero travel: choose endpoints an odd number of grid steps apart to flip parity into the open gap, and time one Aegis Clamp to catch The Courier's latched even-tick strike.",
  boardWidth: 5,
  boardHeight: 4,
  playerBlockedCells: [
    { x: 2, y: 0 },
    { x: 2, y: 1 },
    { x: 2, y: 2 },
  ],
  playerMaxHp: 14,
  enemyMaxHp: 10,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a3l04-core-west", defId: "pulse_core", x: 0, y: 2, rotation: 0, locked: true },
    { instanceId: "a3l04-core-south", defId: "pulse_core", x: 1, y: 3, rotation: 1, locked: true },
    { instanceId: "a3l04-cannon", defId: "rail_cannon", x: 3, y: 0, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "portal_in",
    "portal_out",
    "aegis_clamp",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Latched strike (columns 1 & 2): unequal legs feed a real enemy_sync_gate so both 2-orbs fire
    // together on EVEN ticks (4, 6, 8, 10 …) — 2 + 2 = 4 pooled damage per volley.
    { instanceId: "a3l04-cr-strike-long", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a3l04-cr-strike-pipe", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "a3l04-cr-strike-short", defId: "enemy_emitter", x: 2, y: 1, rotation: 0 },
    { instanceId: "a3l04-cr-sync", defId: "enemy_sync_gate", x: 2, y: 2, rotation: 0 },
    { instanceId: "a3l04-cr-cannon-l", defId: "enemy_cannon", x: 1, y: 3, rotation: 0 },
    { instanceId: "a3l04-cr-cannon-r", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
    // Shutter wall (column 4): 2-orb → conduit → barrier raises ⛨ 2 on ODD ticks (3, 5, 7, 9 …).
    { instanceId: "a3l04-cr-shutter-core", defId: "enemy_emitter", x: 4, y: 1, rotation: 0 },
    { instanceId: "a3l04-cr-shutter-pipe", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "a3l04-cr-shutter-clamp", defId: "enemy_barrier", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
