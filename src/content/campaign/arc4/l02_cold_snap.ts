import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 4 · LEVEL 2 — COLD SNAP (Veteran Intro, S+ 5×4, target 12–18 ticks).
 *
 * Aha: "A Cryo lane in my machine is a metronome I impose on them."
 *
 * Zero hot-swaps: `Cryo Rail` stays wired permanently into the player's contraption for the
 * entire fight.
 *
 * Engine truth (uniform end-of-tick Cryo):
 *   Base Cryo (`d = 1`, orb < 4) firing every 2 ticks on even ticks (`2, 4, 6, 8 …`) into
 *   The Drummer's cadence-2 `enemy_emitter` freezes it on every odd tick (`3, 5, 7, 9 …`),
 *   alternating between pausing its countdown and holding its fresh orb in ice. That stretches
 *   The Drummer's 6-damage heavy beat from cadence 2 (`5, 7, 9, 11, 13, 15 …`) into cadence 4
 *   (`5, 9, 13, 17 …`) — so every heavy strike lands squarely on the player's locked ⛨ 6 shield.
 *
 * Rival — *The Drummer* (5×4, flows South, y=3 = front row facing player; 100% honest familiar
 * Arc 1 `rivalTwin` hardware ONLY — zero enemy Cryo/Siphon spoilers):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1   PLS ▶ +2  ▶ +2  ▶ ELB    .     Main heavy beat (cols 0–3):
 *   y=2    .     .     .    DMG   PLS      (0,1) enemy_emitter (out E): 2 on ticks 1, 3, 5, 7 …
 *   y=3    .     .     .     .    DMG      (1,1) enemy_adder (W→E): 2 → 4
 *                                          (2,1) enemy_adder (W→E): 4 → 6
 *                                          (3,1) enemy_elbow (W→S) → (3,2) enemy_cannon (in N):
 *                                            fires 6 dmg on ODD ticks 5, 7, 9, 11, 13, 15 …
 *                                        Second threat (col 4 — steady side poke Cryo can't cover):
 *                                          (4,2) enemy_emitter (out S) → (4,3) enemy_cannon (in N):
 *                                            fires 2 dmg on EVEN ticks 2, 4, 6, 8, 10, 12, 14, 16 …
 *
 * Player board (5×4, flows North, y=0 = front row facing rival):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .    SHD    Locked Shield Column (col 4, self-contained):
 *   y=1    .     .     .     .    +2       Pulse Core (4,3, primed 2) → Capacitor (4,2, flipped)
 *   y=2  [SLW]◀[SPL] ▶[+2] ▶[DMG] CAP      → Booster Coil (4,1) → Aegis Clamp (4,0)
 *   y=3    .    PLS    .     .    PLS      ⇒ Raises ⛨ 6 on ticks 5, 9, 13, 17 … (cadence 4).
 *                                        Locked Action Core (col 1):
 *                                          Pulse Core (1,3, primed 2, out N).
 *
 * Parts Bin (6 cards, 4 mana/turn — lean, zero dead cards):
 *   Splitter (2), Cryo Rail (2), Booster Coil (2), Rail Cannon (2), Elbow Pipe (1), Straight Pipe (1).
 *
 * Intended permanent-Cryo build (Hint 3 — wins on tick 17 with 2/18 HP, zero clashes, zero spills):
 *   - Turn 1 (4 mana): Splitter at (1,2) [rot 0] + Cryo Rail at (0,2) [rot 3, in E].
 *     Cryo Rail stays wired permanently in col 0 for the ENTIRE fight, firing d = 1 (orb = 1) on
 *     ticks 2, 4, 6, 8, 10, 12, 14, 16 → locks The Drummer's 6-dmg strikes onto ticks 5, 9, 13, 17
 *     (4/4 heavy strikes 100% blocked by the locked ⛨ 6 shield!).
 *   - Turn 2 (4 mana): Booster Coil at (2,2) [rot 1, W→E] + Rail Cannon at (3,2) [rot 1, in W].
 *     Split-before-boost sends 1 → +2 = 3 dmg on ticks 3, 5, 7, 9, 11, 13, 15, 17 (8 × 3 = 24 HP)
 *     → Victory on tick 17 before col 4's side poke can finish you!
 *
 * Readable contrasts (all verified in tests):
 *   - Passive play: heavy hits on ticks 7 & 11 slip between shields → Defeat on tick 11.
 *   - Naive no-Cryo attack (Booster + Cannon on col 1): deals 20/24 by tick 10 → Defeat on tick 11.
 *   - Cryo-only (base or boosted d = 2 perma-freeze): deals 0 dmg; side poke kills on tick 18.
 *   - One-shot Turn-2 hot-swap: leaves The Drummer at cadence 2 (8, 10, 12…) → Defeat on tick 10.
 *   - Column swaps (Cryo on col 1 Booster, col 2 Booster, or col 3 Cannon): producer stays at
 *     cadence 2 and beats slip past your 4-beat shield → Defeat.
 *   - Wrong routing order (Booster before Splitter, or Booster on Cryo branch): loses cleanly.
 *   - Dump test (plausibly wiring all 6 Bin cards): delays Cryo off-beat or slows Cannon → Defeat.
 */
export const ARC4_L02_COLD_SNAP: EncounterDefinition = {
  id: "arc4-02-cold-snap",
  name: "Cold Snap",
  subtitle: "Set their rhythm",
  difficulty: 1,
  arcId: "arc-4",
  levelIndex: 2,
  levelKind: "intro",
  hints: [
    "Run a few ticks, watch, and rewind: The Drummer's big 6-damage line across the first four columns fires twice as fast as your locked 6-shield column on the right, so every second heavy blow slips straight between your shields while their right-edge side cannon chips you down.",
    "A Cryo Rail wired permanently into the leftmost column (across from The Drummer's Pulse Core) freezes their core every other tick, stretching their 6-damage beat so every heavy strike lands squarely on your 6-shield. Freezing their Boosters or Cannon leaves their core running at full speed, and Cryo alone lets their side cannon bleed you out — split your free Pulse Core so it feeds Cryo on the left and a boosted Cannon on the right (split before boosting so the Booster empowers your Cannon, not Cryo).",
    "Turn 1: place the Splitter directly in front of your free Pulse Core, and place the Cryo Rail right beside the Splitter's left output facing it — leave that Cryo Rail wired in for the entire fight. Turn 2: place the Booster Coil right beside the Splitter's right output and the Rail Cannon right beside the Booster Coil catching its output. Every heavy strike lands on your 6-shield while your boosted shots win on tick 17.",
  ],
  description:
    "The Drummer hammers for 6 every two ticks — twice as fast as your locked 6-shield column — while a steady side cannon chips you from the right edge. Wire a Cryo Rail permanently across from their main Pulse Core to stretch their heavy beat onto your shield rhythm, and split the same core into a boosted Rail Cannon to outrace their side cannon.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 18,
  enemyMaxHp: 24,
  playerMaxMana: 4,
  playerStarterPieces: [
    // Free action core (col 1): sits between rival's Producer column (col 0) and open offense columns (cols 2–3).
    {
      instanceId: "a4l02-action-core",
      defId: "pulse_core",
      x: 1,
      y: 3,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    // Locked 4-beat Shield Column (col 4): raises ⛨ 6 on ticks 5, 9, 13, 17 …
    {
      instanceId: "a4l02-shield-core",
      defId: "pulse_core",
      x: 4,
      y: 3,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    {
      instanceId: "a4l02-shield-cap",
      defId: "capacitor",
      x: 4,
      y: 2,
      rotation: 0,
      flipped: true,
      locked: true,
    },
    { instanceId: "a4l02-shield-boost", defId: "booster_coil", x: 4, y: 1, rotation: 0, locked: true },
    { instanceId: "a4l02-shield-clamp", defId: "aegis_clamp", x: 4, y: 0, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["splitter_wedge", "cryo_rail", "booster_coil", "rail_cannon", "elbow_pipe", "straight_pipe"],
  enemyInitialPieces: [
    // Main heavy beat (cols 0–3): Pulse Core → +2 → +2 → Elbow → Rail Cannon (6 dmg on odd ticks 5, 7, 9, 11 …).
    { instanceId: "a4l02-drummer-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 3 },
    { instanceId: "a4l02-drummer-boost1", defId: "enemy_adder", x: 1, y: 1, rotation: 3 },
    { instanceId: "a4l02-drummer-boost2", defId: "enemy_adder", x: 2, y: 1, rotation: 3 },
    { instanceId: "a4l02-drummer-elbow", defId: "enemy_elbow", x: 3, y: 1, rotation: 3 },
    { instanceId: "a4l02-drummer-cannon", defId: "enemy_cannon", x: 3, y: 2, rotation: 0 },
    // Second threat (col 4): steady side poke (2 dmg on even ticks 2, 4, 6, 8 …) Cryo cannot cover.
    { instanceId: "a4l02-poke-core", defId: "enemy_emitter", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l02-poke-cannon", defId: "enemy_cannon", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
