import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 4 · LEVEL 10 — NO MAN'S LAND (Pre-Boss Showpiece, M 5×5, target 22–34 ticks).
 *
 * Aha: "My board is a map: safe columns, armored columns, mirrored columns."
 *
 * Player board (5×5, flows North, y=0 = front row facing Barrage). Three unlocked starter cores
 * on the back row — two directly in danger columns (Cryo & Lightning Rod) and one in the safe
 * right lane:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3    .     .     .     .     .
 *   y=4   PLS    .    HVY    .    PLS     PLS = Pulse Core (2 every 2t), HVY = Heavy Core (3 every 3t)
 *
 * Parts Bin (18 cards — 15 distinct non-pipe defIds: 17 non-pipe cards + 1 phase-shift pipe;
 * NO `lightning_rod`, which debuts for the player at L11 ☠; EVERY remaining non-pipe card —
 * including `echo_frame`, `shuttle_doubler`, and both copies of `rail_cannon` and `aegis_clamp` —
 * passes a strict single-card deletion test):
 *   - Arc 4 full kit (scarce plates: 1 Armor + 1 Reflector for 3 danger columns): `armor_block`,
 *     `reflector`, `cryo_rail`, `siphon`, `retaliation_core`, `overflow_core`
 *   - Arc 4 mid-arc weld: `hijack_cannon`
 *   - Cross-arc Arc 2/3 safe-lane engines & column-map tools: `echo_frame`, `shuttle_doubler`,
 *     `capacitor`, `portal_in`, `portal_out`
 *   - Fundamentals: `booster_coil`, `rail_cannon` ×2, `aegis_clamp` ×2, `straight_pipe`
 *
 * Rival — *Barrage* (5×5, flows South, y=4 = front row; 100% honest `rivalTwin` hardware ONLY,
 * zero spills, zero clashes; previews `enemy_lightning_rod` as weld tease +1 for L11 ☠ and hides
 * a real `enemy_reflector` guarding its Hammer column):
 *
 *        x=0          x=1          x=2          x=3          x=4
 *   y=0   .          [H-SPH(E→S)] ELB(S→W)      PLS▼         PLS▼
 *   y=1   HVY▼       [H-DMG(N)  ] HVY▲          CAP▼          +2▼
 *   y=2    +2▼        ELB(E→S)    HVY◀           +2▼         PIPE▼
 *   y=3   PIPE▼        +2▼       [L-RET]        DMG          SHD
 *   y=4   SLW         DMG        [L-SLW]        RFL▶         DMG◀
 *
 * Five-column tactical map (front-to-back across the divider):
 *   - Col 0 (Cryo Danger):     2-tick Cryo beam on ticks 4, 7, 10, 13, 16… (freezes 2 of every 3t).
 *                              Armor blocks it; Reflector bounces it back up Col 0.
 *   - Col 1 (Siphon Danger):   Hijack Cannon fires Siphon on ticks 3, 6, 9, 12… directly ahead of
 *                              a 5-dmg Heavy+Booster barrel (fires on 4, 7, 10, 13…). Leaving an
 *                              unarmored lane here feeds Barrage your own orbs; a Reflector bounces
 *                              its Siphon into its own 5-orb barrel, denying 5 dmg and handing you
 *                              the 5-orb every 3 ticks!
 *   - Col 2 (Lightning Rod):   Real `enemy_lightning_rod` (tease +1 for L11 ☠). Every tick you deal
 *                              unblocked HP damage (T), it fires Cryo down Col 2 on T+1 (freezing
 *                              Col 2 on T+2, for 2 ticks at ≥ 4 dmg). Armor absorbs every pulse;
 *                              Reflector bounces it back into the Rod and the Col-1 Siphon feeder.
 *   - Col 3 (Mirrored Safe):   `enemy_reflector` guards a 6-dmg Capacitor Hammer (ticks 6, 10, 14,
 *                              18…). Safe from rival beams (ideal for Portals, Standing Wave, or a
 *                              Retaliation bank), but firing Cryo or Siphon up Col 3 bounces right
 *                              back — and a reflected Siphon dumps your orb into the trap Cannon!
 *   - Col 4 (Safe & Exposed):  No incoming beam, and Barrage's ⛨ 4 even-tick Shield Wall (ticks
 *                              4, 6, 8, 10…) sits completely exposed to player Cryo, Siphon, or
 *                              Hijack Cannon.
 *
 * Verified winning builds (ALL 0 player clashes, ALL 22–34 ticks):
 *   1. Armor, Mirror & Portal Map (Hint-3 primary, static):  Victory tick 29 (16/40 HP).
 *   2. Reflector & Hijack Economy (static):                  Victory tick 22 (16/40 HP).
 *   3. Primitive Siphon-to-Clamp + Cryo + Retaliation:       Victory tick 23 (0 spills).
 *   4. Standing Wave + Retaliation Capacitor Bank + Hijack:  Victory tick 26 (12/40 HP).
 *   5. Adaptive 2-edit (`movePiece` + `rotatePiece` on T7):  Flips t18 Defeat → Victory tick 22.
 *   6. Adaptive 2-edit (`placePiece` Armor + Reflector T6):  Flips t18 Defeat → Victory tick 22.
 *   7. Cross-Arc Echo Frame Double-Boost (static):           Victory tick 34 (1/40 HP, 5 → 7 → 9 dmg).
 *   8. Cross-Arc Shuttle 2× Safe Bridge (static):            Victory tick 30 (20/40 HP, 5 → 10 dmg & 2 → ⛨ 4).
 */
export const ARC4_L09_NO_MANS_LAND: EncounterDefinition = {
  id: "arc4-09-no-mans-land",
  name: "No Man's Land",
  subtitle: "Read the five lanes",
  difficulty: 4,
  arcId: "arc-4",
  levelIndex: 10,
  // Pre-Boss Showpiece. `EncounterDefinition.levelKind` uses `"mid"` (same as Arc 2 L09 & Arc 3 L09).
  levelKind: "mid",
  hints: [
    "Read Barrage column by column before you build. Its far-left column fires a heavy Cryo beam every third tick, the second column has a Hijack Cannon at the back that fires Siphon down that column with a loaded 5-damage barrel in front of it, and the middle column houses a welded Lightning Rod that fires Cryo down the middle whenever you hurt Barrage. On the right side, the fourth column fires a 6-damage Hammer every fourth tick from behind a Reflector wired into a trap Cannon (safe to build in, but any beam you fire up it bounces straight back), while the far-right column has no incoming beam and leaves Barrage's shield lane wide open. Run a few ticks, watch each column fire, and rewind to plan your counter.",
    "Treat your board as a map — you only have one Armor Block and one Reflector for three danger columns, so decide which column to armor, which to mirror, and which to vacate. Put your Armor Block at the front of the danger column you want to build behind, place your Reflector in the Siphon column to bounce Barrage's theft back into its own 5-orb barrel (denying its 5-damage shot and handing you the orb), and use your Portal pair to jump that loot cleanly over the Lightning Rod column into the safe fourth column — where an Echo Frame or a Shuttle 2× bridging the two safe right-hand lanes can amplify it in peace. Never fire Cryo or Siphon up the fourth column's Reflector — aim your own Hijack Cannon, Siphon, or Cryo Rail up the exposed far-right shield lane instead.",
    "Turn 1: in the second column, place your Reflector on the second row from the divider with its side port pointing toward your back row, put Portal In directly behind it turned so its opening faces the Reflector, and put your Armor Block at the very front of the middle column. Turn 2: put Portal Out in the fourth column on the same row as Portal In, place a Rail Cannon directly in front of Portal Out, and put your Straight Pipe directly in front of your far-right Pulse Core to align its rhythm with Barrage's Hammer. Turn 3: put an Aegis Clamp directly in front of that Straight Pipe, and place your Booster Coil directly in front of your middle Heavy Core. Turn 4: put your second Rail Cannon directly in front of the Booster Coil, and leave your far-left Pulse Core idle and build nothing else in the Cryo column.",
  ],
  description:
    "Barrage turns the entire five-column board into a crossfire map: a 2-tick Cryo battery on the far left, a Hijack Siphon over a 5-damage barrel beside it, a reactive Lightning Rod down the middle that freezes your center lane every time you draw blood, a mirrored Hammer on the fourth column that punishes blind beam spam, and an exposed shield wall on the far right. With scarce plates, every column is a choice — armor what you hold, mirror what pays back, jump past the kill zones, vacate what isn't worth guarding, and leave the mirrored lane's Reflector alone.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 40,
  enemyMaxHp: 70,
  playerMaxMana: 5,
  playerStarterPieces: [
    { instanceId: "a4l09-core-l", defId: "pulse_core", x: 0, y: 4, rotation: 0 },
    { instanceId: "a4l09-core-m", defId: "heavy_core", x: 2, y: 4, rotation: 0 },
    { instanceId: "a4l09-core-r", defId: "pulse_core", x: 4, y: 4, rotation: 0 },
  ],
  playerTrayDefIds: [
    "armor_block",
    "reflector",
    "cryo_rail",
    "siphon",
    "hijack_cannon",
    "retaliation_core",
    "overflow_core",
    "echo_frame",
    "shuttle_doubler",
    "capacitor",
    "portal_in",
    "portal_out",
    "booster_coil",
    "rail_cannon",
    "rail_cannon",
    "aegis_clamp",
    "aegis_clamp",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    // Col 1 top: real `enemy_hijack_cannon` — Siphon at (1,0) [in E, out S] fires down Col 1 on
    // ticks 3,6,9… and routes any stolen player orb South into its welded Rail Cannon at (1,1).
    { instanceId: "a4l09-br-hijack", defId: "enemy_hijack_cannon", x: 1, y: 0, rotation: 1, flipped: true },

    // Col 0 (Cryo Battery): Heavy Core → +2 Booster → Pipe → Cryo Rail.
    // Fires 5-orb (2-tick freeze) down Col 0 on ticks 4, 7, 10, 13, 16…
    { instanceId: "a4l09-br-c0-core", defId: "enemy_heavy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "a4l09-br-c0-add", defId: "enemy_adder", x: 0, y: 2, rotation: 0 },
    { instanceId: "a4l09-br-c0-pipe", defId: "enemy_conduit", x: 0, y: 3, rotation: 0 },
    { instanceId: "a4l09-br-c0-cryo", defId: "enemy_cryo", x: 0, y: 4, rotation: 0 },

    // Col 1 (Loaded Barrel behind Siphon): Heavy Core (2,2) → Elbow (1,2) → +2 Booster (1,3) → Rail Cannon (1,4).
    // Deals 5 dmg on ticks 4, 7, 10, 13… — with a 5-orb resting at (1,3) on ticks 3, 6, 9, 12…
    { instanceId: "a4l09-br-c1-core", defId: "enemy_heavy_emitter", x: 2, y: 2, rotation: 1 },
    { instanceId: "a4l09-br-c1-elb", defId: "enemy_elbow", x: 1, y: 2, rotation: 1, flipped: true },
    { instanceId: "a4l09-br-c1-add", defId: "enemy_adder", x: 1, y: 3, rotation: 0 },
    { instanceId: "a4l09-br-c1-gun", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 },

    // Col 2 (Siphon Feeder + real `enemy_lightning_rod` weld tease +1 for L11 ☠):
    // Heavy Core at (2,1) feeds Elbow (2,0) → Siphon (1,0) on ticks 3, 6, 9, 12…
    // Lightning Rod occupies (2,3) Retaliation Core + (2,4) Cryo Rail: any unblocked HP loss on
    // tick T fires Cryo down Col 2 on T+1 (freezing Col 2 on T+2, 2 ticks at ≥ 4 HP lost).
    { instanceId: "a4l09-br-c2-elbow", defId: "enemy_elbow", x: 2, y: 0, rotation: 2, flipped: true },
    { instanceId: "a4l09-br-c2-feed", defId: "enemy_heavy_emitter", x: 2, y: 1, rotation: 2 },
    { instanceId: "a4l09-br-c2-rod", defId: "enemy_lightning_rod", x: 2, y: 4, rotation: 0 },

    // Col 3 (Mirrored Hammer): Pulse → Capacitor (4) → +2 Booster (6) → Rail Cannon (6 dmg on
    // ticks 6, 10, 14, 18, 22…) guarded at the front by a real `enemy_reflector` outputting East
    // into a trap Rail Cannon at (4,4).
    { instanceId: "a4l09-br-c3-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "a4l09-br-c3-cap", defId: "enemy_capacitor", x: 3, y: 1, rotation: 0 },
    { instanceId: "a4l09-br-c3-add", defId: "enemy_adder", x: 3, y: 2, rotation: 0 },
    { instanceId: "a4l09-br-c3-gun", defId: "enemy_cannon", x: 3, y: 3, rotation: 0 },
    { instanceId: "a4l09-br-c3-rfl", defId: "enemy_reflector", x: 3, y: 4, rotation: 2 },

    // Col 4 (Exposed Shield Wall + Reflector Trap Cannon): Pulse → +2 Booster (4) → Pipe → Barrier
    // raises ⛨ 4 on every even tick (4, 6, 8, 10…), wide open to player Cryo, Siphon, or Hijack.
    // Trap Rail Cannon at (4,4) (input W) only fires if the player shoots Siphon into Col 3's Reflector.
    { instanceId: "a4l09-br-c4-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a4l09-br-c4-add", defId: "enemy_adder", x: 4, y: 1, rotation: 0 },
    { instanceId: "a4l09-br-c4-pipe", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l09-br-c4-wall", defId: "enemy_barrier", x: 4, y: 3, rotation: 0 },
    { instanceId: "a4l09-br-c4-trap", defId: "enemy_cannon", x: 4, y: 4, rotation: 3 },
  ],
  scriptedEvents: [],
};
