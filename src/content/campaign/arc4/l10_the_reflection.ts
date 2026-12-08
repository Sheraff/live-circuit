import type { EncounterDefinition } from "../../../engine/types";

export const THE_REFLECTION_MIRROR_ANNOUNCEMENT =
  "Phase 2 — The Reflection! The boss wipes its rig and mirrors your board 1 turn behind.";

/**
 * ARC 4 · LEVEL 11 — THE REFLECTION ☠ (Arc 4 Boss, Open, M 5×5, target 30–45 ticks).
 *
 * Aha: "I can read any machine — even my own, one turn ago."
 *
 * Clean 2-Phase Boss Structure (`5×5`, `mirrorPlayerLag: 1`, `mirrorPlayerBelowHp: 26` = half of 52 HP):
 *   - Phase 1 — Crossfire Rig (52 HP down to ≤ 26 HP):
 *     Full Arc 4 rival machine built from 100% honest `rivalTwin` hardware across all 5 columns,
 *     with 2–3 grace ticks before strikes land (0 dmg on ticks 1–2; 3 dmg on tick 3; 5-dmg Hammer
 *     starts on tick 4):
 *
 *            x=0         x=1         x=2         x=3         x=4
 *       y=0  PLS▼        HVY▶        MELB▼       PLS▼        HVY▼
 *       y=1  +2▼         HVY▼        SLW         +2▼         CON▼
 *       y=2  SLW         +2▼         RET▼  ┐Rod  CON▼        DMG
 *       y=3  PLS▼        CON▼        SLW   ┘     SPH(E)───▶  DMG(W)
 *       y=4  SHD         DMG         RFL         .           BLK
 *
 *       - Col 0 (Leftmost):     Boosted 4-orb Cryo Turret (2-tick freeze on ticks 3, 5, 7…) + exposed
 *                               ⛨ 2 Wall (ticks 2, 4, 6…). Unarmored: Armor stops it or Reflector bounces it!
 *       - Col 1 (Left-Center):  Unarmored 5-dmg Hammer (ticks 4, 7, 10…) with NO incoming rival beam.
 *                               Prime lane for Lightning Rod (boss debut!), Hijack Cannon, Siphon, or Cryo.
 *       - Col 2 (Center):       Heavy 4-orb Cryo Turret (ticks 3, 6, 9…) + `enemy_lightning_rod` behind
 *                               `enemy_reflector`! Locks down unarmored Col 2 barrels and punishes boss HP loss
 *                               with piercing 2-tick freezes; blind Cryo up the center bounces off its Reflector.
 *       - Col 3 (Right-Center): Siphon Turret (ticks 4, 6, 8…) feeding a loot Cannon at (4, 3).
 *                               A Reflector in Col 3 bounces its Siphon into its own +2 Booster, stealing 4-orbs!
 *       - Col 4 (Rightmost):    Armored 3-dmg Cannon (ticks 3, 6, 9…) behind `enemy_spacer` (Armor) +
 *                               the Siphon's stolen-loot Cannon.
 *
 *   - Phase 2 — The Reflection (`mirrorPlayerBelowHp: 26`, `mirrorPlayerLag: 1`):
 *     As soon as Phase 1 damage drops the boss to ≤ 26 HP while still alive (NO artificial HP cap),
 *     the boss wipes its Phase 1 Crossfire Rig and switches into 1-turn-lag live mirror mode,
 *     copying your board 1 turn behind with 100% honest twins.
 *
 * Curated Parts Bin (19 cards — 15 distinct non-pipe defIds + 1 `straight_pipe`, zero clutter):
 *   - Arc 4 welds (2): `lightning_rod` (boss debut!), `hijack_cannon`
 *   - Arc 4 primitives (6): `armor_block`, `cryo_rail`, `siphon`, `reflector`, `retaliation_core`,
 *     `overflow_core`
 *   - Arc 1 fundamentals + Arc 3 Capacitor (10): `pulse_core` ×2, `heavy_core`, `rail_cannon` ×2,
 *     `aegis_clamp` ×2, `booster_coil`, `splitter_wedge`, `capacitor`
 *   - Routing (1): `straight_pipe`
 *
 * Verified winning builds (0 player clashes, every non-pipe Bin card backed by a strict single-card
 * deletion test, plus mandatory D18 dump losses and a D16 Phase-1 lethal overrun win):
 *   1. Static Anticipating & Hint-3 Landmark Build (wins tick 43, 6/34 HP, 0 P2 edits; Lightning Rod
 *      fires Cryo in both phases; removing Lightning Rod loses on tick 27).
 *   2. Adaptive 2-Edit Live Pivot (Phase 1 Heavy/Booster + Rod + Reflector + Standing Wave loses on
 *      tick 50 with no P2 edits, then WINS on tick 30 with 2 sharp P2 edits — moving the idle
 *      Reflector or rotating the waiting Rail Cannon and feeding it a Pulse Core 1 turn ahead).
 *   3. Static Hijack Cannon + Standing Wave `Overflow → Splitter → Booster → Cannon + Clamp` (wins
 *      tick 27, 25/34 HP).
 *   4. Primitive Siphon + Retaliation Core + Capacitor + Reflector (wins tick 27, 0 clashes).
 *   5. Static 1-Tile Timing Offset `Heavy → Splitter → Cannon / Pipe → Clamp` + Hijack Cannon +
 *      Reflector (wins tick 45, 16/34 HP, 0 P2 edits).
 *   6. Phase 1 Cryo Lock (`Pulse → Cryo Rail` freezing the Col 1 Hammer) + 2-edit Phase 2 pivot
 *      (wins cleanly with 0 clashes; strict single-card deletion omitting ONLY `cryo_rail` loses).
 *   7. Lethal Phase-1 Overrun (D16): Growing Standing Wave `Overflow → Booster → Clamp` fueled by
 *      Reflector 4-orbs while Siphon steals the Hammer, then swapping Clamp → Rail Cannon to burst
 *      straight from 52 HP (> 26 HP gate) to 0 HP in Phase 1 with NO artificial damage cap.
 */
export const ARC4_L10_THE_REFLECTION: EncounterDefinition = {
  id: "arc4-10-the-reflection",
  name: "The Reflection",
  subtitle: "Fight your own shadow",
  difficulty: 5,
  arcId: "arc-4",
  levelIndex: 11,
  levelKind: "boss",
  hints: [
    "Read all five columns of the Crossfire Rig before building: the leftmost column fires heavy Cryo over a light shield wall, the next column marches an unarmored 5-damage Hammer, the center column fires Cryo over a Reflector-guarded Lightning Rod that freezes your center column whenever the boss loses HP, the next column fires Siphon from a boosted 4-orb barrel, and the rightmost column fires an armored 3-damage gun. At half HP the boss wipes its rig and mirrors your own board one turn behind.",
    "Your new Lightning Rod turns every hit you take into a piercing Cryo beam up its column — line it up opposite the unarmored 5-damage Hammer so every strike freezes the boss's heaviest gun (or steal those 5-orbs with your Hijack Cannon). Put a Reflector in the Siphon column to steal 4-orbs straight from the boss's own barrel, and seed a Standing Wave shield with Overflow Core into an Aegis Clamp. In Phase 2 you can beat your shadow statically by planning ahead, or pivot with 1–2 sharp edits like repurposing your idle Reflector's gun or dropping Cryo a turn early.",
    "Turn 1: place your Lightning Rod at the very front of the Hammer's column (second from the left), and a Reflector at the very front of the Siphon column (second from the right) with its side port toward the rightmost column. Turn 2: put a Rail Cannon on the rightmost column's front tile, turned to catch the Reflector's loot. Put a Pulse Core on the back row of the Hammer column with a Booster Coil directly in front of it, and an Armor Block at the very front of the leftmost column. Turn 3: fill the gap between that Booster Coil and your Lightning Rod with a Rail Cannon. Put an Overflow Core on the back row of the rightmost column with an Aegis Clamp directly in front of it. Turn 4: put a Pulse Core on the back row of the leftmost column with an Aegis Clamp directly in front of it to seed your Standing Wave.",
  ],
  description:
    "Phase 1 — Crossfire Rig: face the full Interference arsenal across all five columns (Cryo, Siphon, Armor, Reflector, and an enemy Lightning Rod guarding the center). At half HP, Phase 2 begins: the boss wipes its entire rig and mirrors your board one turn behind. Debut your new Lightning Rod, read every column, and outthink your own shadow.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 34,
  enemyMaxHp: 52,
  playerMaxMana: 7,
  mirrorPlayerBelowHp: 26,
  mirrorPlayerLag: 1,
  mirrorAnnouncement: THE_REFLECTION_MIRROR_ANNOUNCEMENT,
  playerStarterPieces: [],
  playerTrayDefIds: [
    "lightning_rod",
    "hijack_cannon",
    "armor_block",
    "cryo_rail",
    "siphon",
    "reflector",
    "retaliation_core",
    "overflow_core",
    "pulse_core",
    "pulse_core",
    "heavy_core",
    "rail_cannon",
    "rail_cannon",
    "aegis_clamp",
    "aegis_clamp",
    "booster_coil",
    "splitter_wedge",
    "capacitor",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    // Col 0 (leftmost): boosted 4-orb Cryo turret (2-tick freeze on ticks 3, 5, 7…) + exposed ⛨ 2 wall (ticks 2, 4, 6…).
    { instanceId: "a4l10-e-c0-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "a4l10-e-c0-add", defId: "enemy_adder", x: 0, y: 1, rotation: 0 },
    { instanceId: "a4l10-e-c0-cryo", defId: "enemy_cryo", x: 0, y: 2, rotation: 0 },
    { instanceId: "a4l10-e-c0-wcore", defId: "enemy_emitter", x: 0, y: 3, rotation: 0 },
    { instanceId: "a4l10-e-c0-wall", defId: "enemy_barrier", x: 0, y: 4, rotation: 0 },

    // Col 1 (left-center): unarmored 5-dmg Hammer (ticks 4, 7, 10…) — 3 grace ticks!
    { instanceId: "a4l10-e-c1-hvy", defId: "enemy_heavy_emitter", x: 1, y: 1, rotation: 0 },
    { instanceId: "a4l10-e-c1-add", defId: "enemy_adder", x: 1, y: 2, rotation: 0 },
    { instanceId: "a4l10-e-c1-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
    { instanceId: "a4l10-e-c1-gun", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 },

    // Col 2 (center): Heavy 4-orb Cryo turret (ticks 3, 6, 9…) + Reflector-guarded enemy_lightning_rod.
    { instanceId: "a4l10-e-c2-core", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 3 },
    { instanceId: "a4l10-e-c2-melb", defId: "enemy_momentum_elbow", x: 2, y: 0, rotation: 3 },
    { instanceId: "a4l10-e-c2-cryo", defId: "enemy_cryo", x: 2, y: 1, rotation: 0 },
    { instanceId: "a4l10-e-c2-rod", defId: "enemy_lightning_rod", x: 2, y: 3, rotation: 0 },
    { instanceId: "a4l10-e-c2-rfl", defId: "enemy_reflector", x: 2, y: 4, rotation: 0 },

    // Col 3 (right-center): Siphon turret (ticks 4, 6, 8…) fed by boosted 4-orbs; loot fires out (4,3).
    { instanceId: "a4l10-e-c3-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "a4l10-e-c3-add", defId: "enemy_adder", x: 3, y: 1, rotation: 0 },
    { instanceId: "a4l10-e-c3-pipe", defId: "enemy_conduit", x: 3, y: 2, rotation: 0 },
    { instanceId: "a4l10-e-c3-sph", defId: "enemy_siphon", x: 3, y: 3, rotation: 0, flipped: true },

    // Col 4 (rightmost): armored 3-dmg Cannon (ticks 3, 6, 9…) + Siphon loot Cannon behind Armor.
    { instanceId: "a4l10-e-c4-hvy", defId: "enemy_heavy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a4l10-e-c4-pipe", defId: "enemy_conduit", x: 4, y: 1, rotation: 0 },
    { instanceId: "a4l10-e-c4-gun", defId: "enemy_cannon", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l10-e-c4-lootgun", defId: "enemy_cannon", x: 4, y: 3, rotation: 3 },
    { instanceId: "a4l10-e-c4-armor", defId: "enemy_spacer", x: 4, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
