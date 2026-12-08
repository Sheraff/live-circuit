import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 4 · LEVEL 1 — COLD FRONT (Veteran Intro, S+ 5×4, two locked Pulse Cores, ONE Armor Block; wins on tick 11).
 *
 * Aha: "Plates are scarce; I decide which lane deserves one."
 * Quiet second lesson (Siphon tease +2 for L3): Cryo freezes any tile in its column (so a locked
 * core under Cryo MUST sit behind Armor), whereas a Siphon only steals an orb still resting in its
 * column at the end of a tick — a sink plugged directly onto that core spends its orb immediately
 * and leaves the Siphon empty-handed, while leaving a Booster Coil or pipe there hands Frostline
 * your orb to fire straight back at you!
 *
 * Rival — *Frostline* (static, 5×4, flows South, y=3 = front row facing the center divider).
 * 100% honest `rivalTwin` hardware ONLY (zero enemy_spacer or later-arc spoilers):
 *
 *        x=0    x=1    x=2    x=3    x=4
 *   y=0   .      .      .      .      .
 *   y=1  PLS     .      .     PLS    PLS     Col 0 (Heavy Strike): PLS (0,1) → +2 (0,2) → DMG (0,3)
 *   y=2  +2     PLS     .     PIPE   PIPE      ⇒ 4 dmg on odd ticks (3, 5, 7, 9, 11 …)
 *   y=3  DMG    SLW   DMG◀    SPH    DMG     Col 1 (Cryo Turret):  PLS (1,2) → SLW (1,3)
 *                                              ⇒ Cryo down col 1 on even ticks (2, 4, 6, 8, 10 …)
 *                                            Col 3 (Siphon + Return Gun): PLS (3,1) → PIPE (3,2) → SPH (3,3) → DMG◀ (2,3)
 *                                              ⇒ Siphon down col 3 on odd ticks (3, 5, 7, 9, 11 …);
 *                                                any stolen orb exits W into DMG◀ (2,3) and blasts you next tick!
 *                                            Col 4 (Flank Strike): PLS (4,1) → PIPE (4,2) → DMG (4,3)
 *                                              ⇒ 2 dmg on odd ticks (3, 5, 7, 9, 11 …); total 6 dmg/odd tick.
 *
 * Player board (5×4, flows North, y=0 = front row facing the center divider):
 *
 *        x=0    x=1    x=2    x=3    x=4
 *   y=0   .     (•)   [DMG]    .      .      front row facing Frostline (Armor also shields at (1,0))
 *   y=1   .    [BLK]  [+2 ]  [SHD]    .      Hint 3 machine (5 pieces, 8 mana across Turns 1–2):
 *   y=2   .    PLS ▶  [ELB]  PLS ▲    .        - Left locked Pulse Core (1,2) out E (under Cryo col 1)
 *   y=3   .     (✗)     .      .      .        - Right locked Pulse Core (3,2) out N (under Siphon col 3)
 *
 * Parts Bin (6 lean cards, 9 mana total, 5 mana/turn = crisp 2-turn build):
 *   Armor Block (1), Booster Coil (2), Rail Cannon (2), Aegis Clamp (2), Elbow Pipe (1), Straight Pipe (1).
 *   ONLY ONE Armor Block for TWO threatened columns; every non-pipe card passes strict single-card deletion.
 *
 * Verified winning machines (zero clashes, zero rival clashes/spills):
 *   1. Hint 3 — Boosted Offense + Direct Shield (5 pieces, wins on tick 11 with 4/24 HP):
 *        - Armor Block (1,1) [or (1,0)] stops Cryo (`slow_hit`, `stoppedByArmor: true`).
 *        - Left Core (1,2) → Elbow (2,2, W→N) → Booster Coil (2,1) → Rail Cannon (2,0) in SAFE col 2:
 *            fires 4 dmg on ticks 5, 7, 9, 11 (16 ≥ 14 HP).
 *        - Right Core (3,2) → Aegis Clamp (3,1) directly in col 3:
 *            raises 2 shield on ticks 3, 5, 7, 9, 11 (reducing 6 → 4 dmg/beat) and spends the orb in
 *            Step 4a before Siphon scans in Step 6b (`siphon_miss`).
 *   2. Alt Win — Boosted Shield + Direct Offense (5 pieces, wins on tick 15 with 6/24 HP):
 *        - Armor Block (1,1) + Left Core → Elbow (2,2) → Booster Coil (2,1) → Aegis Clamp (2,0)
 *          (4 shield on ticks 5, 7, 9, 11, 13, 15) + Right Core → Rail Cannon (3,1) (2 dmg × 7 = 14 HP).
 *   3. Mid-run recovery: forget Armor Turn 1, watch tick 2 freeze Left Core, drop Armor Turn 3 →
 *        Victory on tick 12 with 4/24 HP.
 *
 * Veteran naive losses (all verified):
 *   - Tempting straight-ahead Siphon trap: Armor (1,1) + Clamp (2,2) + Right Core → Booster (3,1) → Cannon (3,0):
 *       Siphon steals every boosted 4-orb off (3,1) (`siphon_tap`, value 4!) and Frostline blasts you with it!
 *   - Wrong column Armor (armoring Siphon col 3 at (3,0) instead of Cryo col 1):
 *       Left Core freezes every 2 ticks, shifting output off-beat and cutting output in half → Defeat.
 *   - Armor behind core (1,3), one column over, or plain pipe in front of core → Defeat.
 *   - Skipping Defense (no Clamp) or Offense (no Cannon / no Booster) → Defeat.
 *   - Sloppy dump of all 6 cards (e.g. extending Right Core with Straight Pipe into Siphon col) → Defeat.
 */
export const ARC4_L01_COLD_FRONT: EncounterDefinition = {
  id: "arc4-01-cold-front",
  name: "Cold Front",
  subtitle: "Guard what matters",
  difficulty: 1,
  arcId: "arc-4",
  levelIndex: 1,
  levelKind: "intro",
  hints: [
    "Frostline attacks down both outer edges for 6 total damage every two ticks while aiming two beams across the divider: a Cryo Rail straight at your left Pulse Core, and a Siphon straight at your right Pulse Core with a Rail Cannon wired beside it. Run a couple of ticks, watch, and rewind — if you leave a boosted orb resting in the Siphon's column, Frostline steals it whole and shoots it right back at you.",
    "You only have one Armor Block for two threatened columns, so spend it where a beam hits a locked tile. Cryo freezes your left Pulse Core every two ticks unless an Armor Block sits in front of it, closer to the center divider. A Siphon only steals an orb still resting in its column at the end of a tick — plug a sink like an Aegis Clamp directly onto your right Pulse Core so each orb is spent immediately, leaving the Siphon empty-handed, and route your Booster Coil up the safe middle column instead.",
    "Turn 1: place your Armor Block directly in front of your left Pulse Core (closer to the center divider), plug the Aegis Clamp directly onto your right Pulse Core's output so it absorbs part of every strike without leaving an orb for the Siphon, and place the Elbow Pipe directly beside your left Pulse Core's output turning up toward the center divider. Turn 2: place the Booster Coil directly above that Elbow Pipe and the Rail Cannon right above the Booster Coil along the front edge. Your armored left lane fires boosted shots up the safe middle column and wins on tick 11.",
  ],
  description:
    "Frostline fires twin flank cannons for 6 damage every two ticks while aiming a Cryo Rail at your left Pulse Core and a Siphon — wired straight into a side Rail Cannon — at your right Pulse Core. With only one Armor Block for two threatened columns, decide which lane needs the plate, keep valuable resting orbs out of the Siphon's reach, and build a rig that both blocks and hits hard enough to win.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 24,
  enemyMaxHp: 14,
  playerMaxMana: 5,
  playerStarterPieces: [
    // Left locked core (col 1, Cryo column): faces right into the safe middle column.
    { instanceId: "a4l01-core-left", defId: "pulse_core", x: 1, y: 2, rotation: 1, locked: true },
    // Right locked core (col 3, Siphon column): faces up toward the center divider.
    { instanceId: "a4l01-core-right", defId: "pulse_core", x: 3, y: 2, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "armor_block",
    "booster_coil",
    "rail_cannon",
    "aegis_clamp",
    "elbow_pipe",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    // Left flank heavy strike (col 0): 4 damage on odd ticks (3, 5, 7, 9, 11 …).
    { instanceId: "a4l01-fl-heavy-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "a4l01-fl-heavy-boost", defId: "enemy_adder", x: 0, y: 2, rotation: 0 },
    { instanceId: "a4l01-fl-heavy-gun", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },
    // Cryo turret (col 1): piercing Cryo beam down col 1 on even ticks (2, 4, 6, 8, 10 …).
    { instanceId: "a4l01-fl-cryo-core", defId: "enemy_emitter", x: 1, y: 2, rotation: 0 },
    { instanceId: "a4l01-fl-cryo", defId: "enemy_cryo", x: 1, y: 3, rotation: 0 },
    // Siphon turret (col 3) + side-wired return cannon (col 2, input facing Siphon's outlet):
    // fires Siphon down col 3 on odd ticks (3, 5, 7, 9, 11 …) and blasts back any stolen orb!
    { instanceId: "a4l01-fl-siphon-core", defId: "enemy_emitter", x: 3, y: 1, rotation: 0 },
    { instanceId: "a4l01-fl-siphon-pipe", defId: "enemy_conduit", x: 3, y: 2, rotation: 0 },
    { instanceId: "a4l01-fl-siphon", defId: "enemy_siphon", x: 3, y: 3, rotation: 0 },
    { instanceId: "a4l01-fl-siphon-gun", defId: "enemy_cannon", x: 2, y: 3, rotation: 1 },
    // Right flank strike (col 4): 2 damage on odd ticks (3, 5, 7, 9, 11 …).
    { instanceId: "a4l01-fl-flank-core", defId: "enemy_emitter", x: 4, y: 1, rotation: 0 },
    { instanceId: "a4l01-fl-flank-pipe", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l01-fl-flank-gun", defId: "enemy_cannon", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
