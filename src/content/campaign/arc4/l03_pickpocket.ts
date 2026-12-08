import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 4 · LEVEL 3 — PICKPOCKET (Veteran Intro, S+ 5×4, target 12–18 ticks; wins on tick 15).
 *
 * Aha: "Their big orb can become my big orb — and my shield too."
 * Quiet second & third lessons:
 *   - Decoy timing: Siphon scans front-to-back, so 2-orb decoys crossing the front edge on even
 *     ticks block any careless/early tap. Timing a 3-step odd-tick feed catches the 12-orb blast
 *     right after each decoy clears.
 *   - Vault rule: charge banked inside `enemy_capacitor` (`storedValue > 0, orb === null`) cannot
 *     be touched — only the released 12-orb is stealable whole.
 *
 * Player board (5×4, flows North toward the divider at y=0). One locked Pulse Core in the
 * bottom-left corner pointing East along the back row (emits a 2-orb on ticks 2, 4, 6, …):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3   PLS▶   .     .     .     .    PLS = Pulse Core (locked, rot 1 → out E): 2 every 2 ticks
 *
 * Parts Bin (8 cards, 4 mana/turn; every non-pipe card strictly required):
 *   Siphon (3), Splitter (2), Aegis Clamp (2), Rail Cannon (2),
 *   Straight Pipe (1) × 2, Elbow Pipe (1) × 2.
 *   Zero Cryo Rail ("freeze and frisk" waits for L6 ★), zero Booster Coil / Heavy Core / Capacitor.
 *
 * Rival — *The Hauler* (static, 5×4, flows South toward the divider at y=3). 100% honest
 * `rivalTwin` hardware ONLY, zero clashes, zero spills; Arc 3 recall with `enemy_capacitor`:
 *
 *        x=0    x=1    x=2    x=3    x=4
 *   y=0  ELB▼   ROT◀   ELB▼   PLS◀    .
 *   y=1  +2▼    SHD▼   CAP▼   +2◀    PLS◀
 *   y=2  2×▼     .     ELB▶   DMG◀   PLS▼
 *   y=3  DMG▼   SHD◀   PIP◀   PLS◀   SHD▼
 *
 *   1. Center Haul lane (cols 2–4):
 *        (3,0) PLS (W) → (2,0) ELB (E→S) ↘
 *        (4,1) PLS (W) → (3,1) +2  (E→W) → (2,1) CAP (in N & E, out S) → (2,2) ELB (N→E) → (3,2) DMG
 *        Banks 2+4 = 6 inside Vault on ticks 3, 7, 11, 15 (storedValue=6, orb=null — untouchable!),
 *        then +6 → RELEASES 12-orb on ticks 5, 9, 13, 17 → steps to (2,2) on 6, 10, 14 → fires 12
 *        damage on ticks 7, 11, 15, 19 if unstolen!
 *   2. Front Decoy + Odd-Tick Shield Wall (row 3):
 *        (3,3) PLS (W) → (2,3) PIP (E→W) → (1,3) SHD (in E)
 *        A 2-orb decoy sits at (2,3) — directly in front of the Capacitor in col 2 — on EVERY EVEN
 *        tick (2, 4, 6, 8, 10, 12, 14 …) and clears on EVERY ODD tick, raising ⛨ 2 on odd ticks
 *        (3, 5, 7, 9, 11, 13, 15 …).
 *   3. Even-Tick Shield Wall (col 4):
 *        (4,2) PLS (S) → (4,3) SHD (in N) → raises ⛨ 2 on even ticks (2, 4, 6, 8, 10, 12, 14 …).
 *   4. Distinct Counter-Swing turret (cols 0–1):
 *        (1,0) ROT (out S on 1, 5, 9, 13 → (1,1) SHD; out W on 3, 7, 11, 15 → (0,0) ELB →
 *        (0,1) +2 [4] → (0,2) 2× [8] → (0,3) DMG): fires 8 damage on ticks 7, 11, 15, 19!
 *
 * Intended Hint-3 turn-by-turn landmark build (11 mana across Turns 1–3; Hauler 12 HP, player 7 HP):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .    DMG    .    T3: Rail Cannon (3,1, rot 0: in S)
 *   y=2    .     .    SPH▶  SPL    .    T1: Siphon (2,2, rot 0: in S, out E); T2: Splitter (3,2, rot 1: in W, out N & S)
 *   y=3   PLS▶  PIP▶  ELB▲  SHD    .    T1: Pipe (1,3, rot 1); T2: Elbow (2,3, rot 2: W→N); T3: Clamp (3,3, rot 2: in N)
 *
 *   Trigger hits Siphon on odd ticks 5, 7, 9, 11, 13, 15 … (decoy at (2,3) is clear on every odd tick):
 *     - Tick 5:  Steals released 12-orb whole from (2,1) → Tick 6 into Splitter →
 *                Tick 7: 6 → Clamp (blocks 6 of 8 Counter-Swing, player 7→5 HP) &
 *                        6 → Cannon (6 vs ⛨ 2 = 4 HP, rival 12→8 HP).
 *     - Tick 7:  Capacitor holds Vault Σ6 (orb=null) → Siphon misses (`siphon_miss`).
 *     - Tick 9:  Steals 12-orb → Tick 11: ⛨ 6 vs 8 (player 5→3 HP) & 6 vs ⛨ 2 (rival 8→4 HP).
 *     - Tick 11: Capacitor holds Vault Σ6 (orb=null) → Siphon misses (`siphon_miss`).
 *     - Tick 13: Steals 12-orb → Tick 15: ⛨ 6 vs 8 (player 3→1 HP) & 6 vs ⛨ 2 (rival 4→0 HP)
 *                → Victory on tick 15 at 1/7 HP with zero clashes!
 */
export const ARC4_L03_PICKPOCKET: EncounterDefinition = {
  id: "arc4-03-pickpocket",
  name: "Pickpocket",
  subtitle: "Steal past the decoys",
  difficulty: 2,
  arcId: "arc-4",
  levelIndex: 3,
  levelKind: "intro",
  hints: [
    "Run a few ticks and watch The Hauler across the center divider, then rewind. A flat 2-shield wall stays up every tick so raw 2-orbs from your Pulse Core bounce off for zero damage. In the middle column, two feeds bank a massive 12-orb inside their Capacitor — while smaller 2-orb decoys keep crossing the front tile right in front of it on every even tick. Meanwhile, their far-left turret charges an 8-damage counter-swing on ticks 7, 11, and 15.",
    "A Siphon steals the first resting orb in its matching column whole and sends it out its side port, while ignoring charge still locked inside a Capacitor. If you trigger Siphon too early (two steps from your Pulse Core), it lands on even ticks and keeps robbing 2-orb decoys instead of the 12-orb. Route a three-step feed into the middle column so Siphon fires on odd ticks right after each decoy clears, then run the stolen 12-orb into a Splitter so half shields you against the far-left 8-damage counter-swing and half punches through their wall.",
    "Turn 1: extend your locked bottom-left Pulse Core one tile right with a Straight Pipe, then place the Siphon directly in the middle column on the third row from the divider with its input facing down and its side port pointing right. Turn 2: place an Elbow Pipe directly below the Siphon to turn the Straight Pipe's orb up into it, and place the Splitter directly to the right of the Siphon's side port with its input facing left and its two outputs pointing up and down. Turn 3: place the Rail Cannon directly above the Splitter and the Aegis Clamp directly below the Splitter (each input facing the Splitter). Every released 12-orb is stolen past the cleared decoy lane and split into 6 shield and 6 damage to win on tick 15.",
  ],
  description:
    "The Hauler keeps a flat 2-shield wall up every tick while banking twin feeds into a central Capacitor for a massive 12-orb blast — screened by 2-orb decoys crossing the front edge on even ticks — and charges a separate 8-damage counter-swing on the far left. Time your Siphon past the decoys to snatch each released 12-orb whole, then split the loot to power both your shield and your cannon.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 7,
  enemyMaxHp: 12,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a4l03-core", defId: "pulse_core", x: 0, y: 3, rotation: 1, locked: true },
  ],
  playerTrayDefIds: [
    "siphon",
    "splitter_wedge",
    "aegis_clamp",
    "rail_cannon",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Counter-Swing turret (cols 0–1): Rotary Core (1,0) sends S branch into Barrier (1,1) on
    // ticks 1, 5, 9, 13 (zero spills) and W branch on ticks 3, 7, 11, 15 through Elbow (0,0) →
    // Booster +2 (0,1) → Doubler 2× (0,2) → Cannon (0,3) for 8 damage on ticks 7, 11, 15, 19.
    { instanceId: "a4l03-e-cs-rot", defId: "enemy_rotary_core", x: 1, y: 0, rotation: 0 },
    { instanceId: "a4l03-e-cs-shd", defId: "enemy_barrier", x: 1, y: 1, rotation: 0 },
    { instanceId: "a4l03-e-cs-elb", defId: "enemy_elbow", x: 0, y: 0, rotation: 2 },
    { instanceId: "a4l03-e-cs-add", defId: "enemy_adder", x: 0, y: 1, rotation: 0 },
    { instanceId: "a4l03-e-cs-dbl", defId: "enemy_multiplier", x: 0, y: 2, rotation: 0 },
    { instanceId: "a4l03-e-cs-gun", defId: "enemy_cannon", x: 0, y: 3, rotation: 0 },

    // Center Haul lane (cols 2–4): twin feeds (2 + 4 = 6 per beat) bank 6 inside Capacitor (2,1)
    // on ticks 3, 7, 11, 15 (Vault locked!) and release a 12-orb on ticks 5, 9, 13, 17, walking
    // through Elbow (2,2) into Cannon (3,2) for 12 damage on ticks 7, 11, 15, 19 if unstolen.
    { instanceId: "a4l03-e-haul-feed-n", defId: "enemy_emitter", x: 3, y: 0, rotation: 1 },
    { instanceId: "a4l03-e-haul-elb-n", defId: "enemy_elbow", x: 2, y: 0, rotation: 2 },
    { instanceId: "a4l03-e-haul-feed-e", defId: "enemy_emitter", x: 4, y: 1, rotation: 1 },
    { instanceId: "a4l03-e-haul-add-e", defId: "enemy_adder", x: 3, y: 1, rotation: 1 },
    { instanceId: "a4l03-e-cap", defId: "enemy_capacitor", x: 2, y: 1, rotation: 0 },
    { instanceId: "a4l03-e-haul-elb-s", defId: "enemy_elbow", x: 2, y: 2, rotation: 1 },
    { instanceId: "a4l03-e-haul-gun", defId: "enemy_cannon", x: 3, y: 2, rotation: 3 },

    // Front Decoy + Odd-Tick Wall (row 3): 2-orb decoy crosses (2,3) on every EVEN tick
    // (2, 4, 6, 8, 10, 12, 14 …) right in front of the Capacitor column, then raises ⛨ 2 on
    // every ODD tick (3, 5, 7, 9, 11, 13, 15 …) at (1,3).
    { instanceId: "a4l03-e-decoy-core", defId: "enemy_emitter", x: 3, y: 3, rotation: 1 },
    { instanceId: "a4l03-e-decoy-pipe", defId: "enemy_conduit", x: 2, y: 3, rotation: 1 },
    { instanceId: "a4l03-e-wall-odd-shd", defId: "enemy_barrier", x: 1, y: 3, rotation: 1 },

    // Even-Tick Shield Wall (col 4): raises ⛨ 2 on every EVEN tick (2, 4, 6, 8, 10, 12, 14 …).
    { instanceId: "a4l03-e-wall-even-core", defId: "enemy_emitter", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l03-e-wall-even-shd", defId: "enemy_barrier", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
