import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/** Turn on which The Duelist relocates its Cryo Rail from the middle column to the Wall/Overflow column (after tick 8 settles). */
export const CROSSFIRE_RELOCATE_TURN = 9;

const RELOCATE_ANNOUNCEMENT =
  "The Duelist relocates its Cryo Rail! Its center freeze turret unbolts and locks into the Wall column, aiming straight down your right starter Core.";

const relocateActions: readonly ScriptedEnemyAction[] = [
  { type: "remove_piece", instanceId: "a4l06-e-cryo-feed-1" },
  { type: "remove_piece", instanceId: "a4l06-e-cryo-1" },
  {
    type: "place_piece",
    piece: { instanceId: "a4l06-e-cryo-feed-2", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
  },
  {
    type: "place_piece",
    piece: { instanceId: "a4l06-e-cryo-2", defId: "enemy_cryo", x: 3, y: 1, rotation: 0 },
  },
];

/**
 * ARC 4 · LEVEL 6 — CROSSFIRE ★ (Mid-Arc Open, M 5×5, target 18–28 ticks).
 *
 * Aha: "I can fight their machine, not just their HP."
 *
 * Mid-arc ★ pure-primitive weld debut: `Hijack Cannon` (`hijack_cannon`, 4M — a `2×1` horizontal
 * bar welding an unchanged `Siphon` (in S, out E) side-by-side to an unchanged `Rail Cannon` (in W)).
 * Only the Siphon cell's column beams; the welded Cannon cell occupies the neighbouring column and
 * must be flipped safely out of Cryo's reach!
 *
 * Player board (5×5, flows North, y=0 = front row facing The Duelist). Two locked starter Pulse Cores
 * at `(1,4)` (Strike column) and `(3,4)` (Wall/Overflow + Phase-2 Cryo column):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3    .     .     .     .     .
 *   y=4    .    PLS    .    PLS    .      Two locked Pulse Cores (2 every 2t: ticks 2, 4, 6…)
 *
 * Lean, curated Parts Bin (10 cards: 8 non-pipe + 2 tight pipes, 4 mana/turn — ZERO dead cards):
 *   `Hijack Cannon` (4M), `Siphon` (3M), `Cryo Rail` (2M), `Reflector` (3M), `Armor Block` (1M),
 *   `Booster Coil` (2M), `Aegis Clamp` (2M), `Rail Cannon` (2M), `Straight Pipe` (1M), `Elbow Pipe` (1M).
 *
 * Rival — *The Duelist* (5×5, flows South, y=4 = front row; 100% honest `rivalTwin` hardware,
 * recalling Arc 3 L10's `enemy_overflow_core` under its Wall and teasing Arc 4 L7 *Standing Wave*):
 *
 *        x=0       x=1       x=2           x=3            x=4
 *   y=0   .        PLS      [PLS P1]      [HVY P2 T9]     PLS
 *   y=1   .        +2       [SLW P1]      [SLW P2 T9]     +2
 *   y=2   .        +2        PLS           SHD ◀───────── ELB
 *   y=3   .       PIPE       +2            OVF             .
 *   y=4   .        DMG       DMG           DMG             .
 *
 *   - 2 grace ticks (ticks 1–2 deal ZERO rival damage).
 *   - Col 0 (Far-Left): 100% safe from rival beams in BOTH phases — the clean home for a flipped
 *     `Hijack Cannon`'s welded Cannon cell (or routed primitive `Siphon` loot).
 *   - Col 1 (Strike Hammer): `PLS → +2 → +2 → PIPE → DMG` swings for 6 dmg on odd ticks `5, 7, 9…`.
 *     From tick 3 onward, a resting 6-orb sits at the front of Col 1 on EVERY tick (`+2` odd, `PIPE` even).
 *   - Col 2 (Phase-1 Cryo + Center Jab): `PLS (2,0) → SLW (2,1)` fires 1-tick Cryo down Col 2 on
 *     even ticks `2, 4, 6, 8` (both tiles 100% unloaded at end of tick 8 whether reflected or not!).
 *     Below it, `PLS → +2 → DMG` strikes for 4 dmg on odd ticks `3, 5, 7…` — reflecting Phase-1 Cryo
 *     freezes it on ticks `3, 6, 9`!
 *   - Col 3–4 (Wall + `enemy_overflow_core` + Phase-2 Cryo): `PLS (4,0) → +2 (4,1) → ELB (4,2) →
 *     SHD (3,2)` raises a `⛨ 4` Wall on even ticks `4, 6, 8…`. Directly beneath it, `OVF (3,3) →
 *     DMG (3,4)` turns every unused Wall point into Overflow damage on odd ticks `5, 7, 9…`.
 *   - Turn 9 Relocation (`CROSSFIRE_RELOCATE_TURN = 9`): `PLS` + `SLW` unbolt cleanly from Col 2 and
 *     re-mount as `HVY (3,0) → SLW (3,1)`, firing Cryo down Col 3 on ticks `10, 13, 16, 19…`.
 */
export const ARC4_L06_CROSSFIRE: EncounterDefinition = {
  id: "arc4-06-crossfire",
  name: "Crossfire",
  subtitle: "Fight their machine",
  difficulty: 3,
  arcId: "arc-4",
  levelIndex: 6,
  levelKind: "mid",
  hints: [
    "Run a few ticks and watch The Duelist's machine, then rewind. Its second column from the left marches a boosted 6-orb Hammer toward you; its middle column fires a Cryo beam every second tick above a steady 4-damage Cannon; and its right side raises a ⛨ 4 Wall on even ticks with an Overflow Core tucked directly beneath it that shoots every unused point of shield back at you. On turn 9, its Cryo Rail relocates from the middle column into the Wall column above your right starter Core.",
    "Racing raw guns loses to the Hammer and unchecked Overflow. Fight the machine instead: wire your left starter Core through a one-tile delay into your new Hijack Cannon in the Hammer's column — flipped so its Cannon side hangs safely into the empty far-left column, out of Cryo's reach in both phases — so every stolen 6-orb fires on the open odd-tick gap. Meanwhile, answer the ⛨ 4 Wall on even ticks with a boosted Rail Cannon (or freeze their middle Cannon with Cryo Rail), bounce the middle Cryo back onto their Cannon with your Reflector, and guard the right starter Core's column before turn 9.",
    "One clean static plan that wins with zero live edits. Turn 1: put the Reflector at the very front of the middle column facing their Cryo Rail, and the Straight Pipe directly in front of your left starter Core. Turn 2: place the Hijack Cannon directly in front of that Straight Pipe, flipped so its Siphon cell sits in the Hammer's column and its Cannon cell hangs safely into the far-left column. Turn 3: place the Booster Coil directly in front of your right starter Core and the Rail Cannon directly in front of the Booster Coil. Turn 4: place the Armor Block at the very front of your right starter Core's column so turn 9's relocated Cryo cannot touch your Wall-breaker. Every stolen 6-orb punches straight through the open gap while your boosted right lane starves their Overflow Core, winning on tick 19.",
  ],
  description:
    "Your first Arc 4 open yard — and the debut of your welded Hijack Cannon. The Duelist opens with a 6-orb Hammer in its second column, a Cryo turret over a 4-damage Cannon in the middle, and a ⛨ 4 Wall backed by an Overflow Core on the right; on turn 9, its Cryo Rail relocates into the Wall column above your right starter Core. Steal the Hammer, starve or freeze the Overflow, and keep your machine out of the freeze lanes.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 32,
  enemyMaxHp: 44,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a4l06-p-core-left", defId: "pulse_core", x: 1, y: 4, rotation: 0, locked: true },
    { instanceId: "a4l06-p-core-right", defId: "pulse_core", x: 3, y: 4, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "hijack_cannon",
    "siphon",
    "cryo_rail",
    "reflector",
    "armor_block",
    "booster_coil",
    "aegis_clamp",
    "rail_cannon",
    "straight_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Col 1 (Strike Hammer): Pulse → +2 → +2 → Pipe → Cannon = 6 dmg on odd ticks 5, 7, 9, 11…
    // Resting 6-orb at front of Col 1 on EVERY tick from tick 3 onward (`+2` odd, `PIPE` even).
    { instanceId: "a4l06-e-ham-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a4l06-e-ham-add1", defId: "enemy_adder", x: 1, y: 1, rotation: 0 },
    { instanceId: "a4l06-e-ham-add2", defId: "enemy_adder", x: 1, y: 2, rotation: 0 },
    { instanceId: "a4l06-e-ham-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
    { instanceId: "a4l06-e-ham-gun", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 },

    // Col 2 (Phase 1 Cryo + Center Jab):
    // Cryo turret PLS (2,0) → SLW (2,1) fires ticks 2, 4, 6, 8 (100% empty at end of tick 8, reflected or not!).
    // Jab PLS (2,2) → +2 (2,3) → DMG (2,4) deals 4 dmg on odd ticks 3, 5, 7…
    { instanceId: "a4l06-e-cryo-feed-1", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a4l06-e-cryo-1", defId: "enemy_cryo", x: 2, y: 1, rotation: 0 },
    { instanceId: "a4l06-e-jab-core", defId: "enemy_emitter", x: 2, y: 2, rotation: 0 },
    { instanceId: "a4l06-e-jab-add", defId: "enemy_adder", x: 2, y: 3, rotation: 0 },
    { instanceId: "a4l06-e-jab-gun", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 },

    // Col 3–4 (Wall + enemy_overflow_core):
    // PLS (4,0) → +2 (4,1) → ELB (4,2) → SHD (3,2) raises ⛨ 4 on even ticks 4, 6, 8, 10…
    // OVF (3,3) → DMG (3,4) fires any unused Wall shield on odd ticks 5, 7, 9, 11…
    { instanceId: "a4l06-e-wall-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a4l06-e-wall-add", defId: "enemy_adder", x: 4, y: 1, rotation: 0 },
    { instanceId: "a4l06-e-wall-elb", defId: "enemy_elbow", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l06-e-wall-shd", defId: "enemy_barrier", x: 3, y: 2, rotation: 1 },
    { instanceId: "a4l06-e-ovf-core", defId: "enemy_overflow_core", x: 3, y: 3, rotation: 0 },
    { instanceId: "a4l06-e-ovf-gun", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: relocateActions.map((action) => ({
    turn: CROSSFIRE_RELOCATE_TURN,
    announcement: RELOCATE_ANNOUNCEMENT,
    action,
  })),
};
