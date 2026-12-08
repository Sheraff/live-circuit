import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 1 — ROLLING START (Intro, S+ 5×4, wins on tick 10).
 *
 * Aha: "Consecutive Momentum Rails accelerate (+1, +2, +3…) — a single plain tile breaks the streak,
 * and dropping an extra pipe onto a beat-matched defense lane shifts your shield off-beat!"
 *
 * Player board (5×4, open floor, flows North, y=0 = front row facing the divider):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0  PLS ▶ [MOM] [MOM] [MOM] [DMG]   PLS(0,0) = Pulse Core (locked, rot 1 → out E, unprimed)
 *   y=1   .     .     .     .     .      3× MOM across row 0: 2 → 3 → 5 → 8 into Rail Cannon (4,0)
 *   y=2   .     .    [SHD]  .     .      SHD(2,2) = Aegis Clamp directly on back core (⛨ 2 on odd ticks)
 *   y=3   .     .    PLS ▲  .     .      PLS(2,3) = Pulse Core (locked, rot 0 → out N, unprimed)
 *
 * Parts Bin (6 lean cards, 8 mana total, 4 mana/turn = crisp 2-turn build):
 *   3 × Momentum Rail (1), 1 × Straight Pipe (1, decoy), 1 × Rail Cannon (2), 1 × Aegis Clamp (2).
 *   Every non-pipe card (all 3 Momentum Rails, Rail Cannon, Aegis Clamp) passes strict single-card
 *   deletion across ALL static connected builds.
 *
 * Rival (*Pace Car*, static, 5×4, flows South, y=3 = front row, 100% honest `rivalTwin` hardware):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .    PLS ▶ ELB   PLS    .      Col 0:     PLS(0,1) → +2(0,2) → DMG(0,3) ⇒ 4 dmg on odd ticks (3, 5, 7, 9…)
 *   y=1  PLS    .    SPUR  SPUR   .      Col 1→2:   PLS(1,0) → ELB(2,0)* → SPUR(2,1..2) → SHD(2,3) ⇒ ⛨ 5 on odd ticks (3, 5, 7, 9…)
 *   y=2  +2     .    SPUR  SPUR   .      Col 3:     PLS(3,0) → SPUR(3,1..2) → SHD(3,3) ⇒ ⛨ 5 on even ticks (4, 6, 8, 10…)
 *   y=3  DMG    .    SHD   SHD    .      ⇒ Unbroken ⛨ 5 on EVERY tick from tick 3 (zero spills, zero clashes).
 *
 * Streak math along the 3-tile front runway (core emits 2 on ticks 2, 4, 6, …):
 *   - `MOM → MOM → MOM` (unbroken): `2 → (+1)=3 → (+2)=5 → (+3)=8` ⇒ **8 raw** → punches `⛨ 5` for **3 HP**!
 *   - `PIPE → MOM → MOM` (seam 1):  `2 → 2 → (+1)=3 → (+2)=5`      ⇒ **5 raw** → bounces off `⛨ 5` (**0 HP**)
 *   - `MOM → PIPE → MOM` (seam 2):  `2 → (+1)=3 → 3 (»0) → (+1)=4` ⇒ **4 raw** → bounces off `⛨ 5` (**0 HP**)
 *   - `MOM → MOM → PIPE` (seam 3):  `2 → (+1)=3 → (+2)=5 → 5`      ⇒ **5 raw** → bounces off `⛨ 5` (**0 HP**)
 *   - 2-rail shortcut (`MOM → MOM → DMG`): `5 raw` → bounces off `⛨ 5` (**0 HP**)
 *
 * Pacing (player 14 HP, Pace Car 9 HP, 4 mana/turn):
 *   - Intended 2-turn build (any natural Turn 1–2 order): 8 vs ⛨ 5 (3 HP) on ticks 6, 8, 10;
 *     ⛨ 2 on odd ticks 3, 5, 7, 9 cuts 4 → 2 dmg/beat ⇒ **Victory on tick 10 at 6/14 HP** (0 spills).
 *   - Mistake-and-recover (Straight Pipe in attack runway Turn 1, watch tick-6 bounce, swap in 3rd rail Turn 7):
 *     still recovers and wins on tick 12 (4/14 HP) or tick 14 (2/14 HP).
 *   - No Aegis Clamp (pure offense): takes 4 dmg on ticks 3, 5, 7, 9 ⇒ **Defeat on tick 9** (Pace Car at 3/9 HP).
 *   - D18 Bin-dump (putting Straight Pipe on defense lane shifts ⛨ 2 onto even ticks, missing every odd-tick strike;
 *     putting Straight Pipe into the attack runway breaks the streak to ≤ 5) ⇒ **Defeat on tick 9**.
 */
export const ROLLING_START: EncounterDefinition = {
  id: "arc2-01-rolling-start",
  name: "Rolling Start",
  subtitle: "Build the streak",
  difficulty: 2,
  arcId: "arc-2",
  levelIndex: 1,
  levelKind: "intro",
  hints: [
    "Pace Car raises a ⛨ 5 barrier on every tick from tick 3 while firing a 4-damage shot every two ticks. A single Pulse Core only makes 2-orbs, and two Momentum Rails only reach 5 (which bounces off ⛨ 5) — you need three consecutive Momentum Rails in a row (+1, +2, +3 → 8) to punch through, plus a shield on the exact beat of Pace Car's shots.",
    "Your top-left Pulse Core has three open tiles ahead of it across the front edge — just enough room for all three Momentum Rails straight into the Rail Cannon (2 → 3 → 5 → 8). Putting the plain Straight Pipe anywhere in that runway decays momentum and bounces off ⛨ 5. Meanwhile, your bottom Pulse Core already matches Pace Car's firing beat when you plug the Aegis Clamp directly onto it — inserting the Straight Pipe there shifts your shield one tick late.",
    "Turn 1: plug the Aegis Clamp directly above your bottom Pulse Core, and lay two Momentum Rails directly to the right of your top-left Pulse Core. Turn 2: add your third Momentum Rail right next to them and cap the end of that front line with the Rail Cannon. Leave the plain Straight Pipe in the Bin — your 8-shots punch through for 3 damage each and win on tick 10.",
  ],
  description:
    "Pace Car runs twin Rail Spurs to hold ⛨ 5 on every tick while firing a boosted 4-damage shot every two ticks. Consecutive Momentum Rails accelerate (+1, +2, +3…), while a single plain Straight Pipe decays the streak and shifts a lane's beat. Build an unbroken three-rail runway from your top-left core and match Pace Car's shots with your bottom core.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 14,
  enemyMaxHp: 9,
  playerMaxMana: 4,
  playerStarterPieces: [
    {
      instanceId: "a2l01-core-attack",
      defId: "pulse_core",
      x: 0,
      y: 0,
      rotation: 1,
      locked: true,
    },
    {
      instanceId: "a2l01-core-guard",
      defId: "pulse_core",
      x: 2,
      y: 3,
      rotation: 0,
      locked: true,
    },
  ],
  playerTrayDefIds: [
    "momentum_straight",
    "momentum_straight",
    "momentum_straight",
    "straight_pipe",
    "rail_cannon",
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // Attack lane: boosted 4-damage shot on every odd tick (3, 5, 7, 9, …).
    { instanceId: "a2l01-pc-gun-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "a2l01-pc-gun-boost", defId: "enemy_adder", x: 0, y: 2, rotation: 0 },
    { instanceId: "a2l01-pc-cannon", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },
    // Guard lane A (odd ticks 3, 5, 7, 9…): pre-loaded elbow feeds Rail Spur (+1, +2) → ⛨ 5.
    { instanceId: "a2l01-pc-shd-odd-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 3 },
    {
      instanceId: "a2l01-pc-shd-odd-elbow",
      defId: "enemy_elbow",
      x: 2,
      y: 0,
      rotation: 3,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "a2l01-pc-spur-odd", defId: "enemy_rail_spur", x: 2, y: 1, rotation: 0 },
    { instanceId: "a2l01-pc-barrier-odd", defId: "enemy_barrier", x: 2, y: 3, rotation: 0 },
    // Guard lane B (even ticks 4, 6, 8, 10…): Rail Spur (+1, +2) → ⛨ 5.
    { instanceId: "a2l01-pc-shd-even-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "a2l01-pc-spur-even", defId: "enemy_rail_spur", x: 3, y: 1, rotation: 0 },
    { instanceId: "a2l01-pc-barrier-even", defId: "enemy_barrier", x: 3, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
