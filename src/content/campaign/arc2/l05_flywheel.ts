import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 5 — FLYWHEEL (Intro, S 5×4, 10–16 ticks).
 *
 * Aha: "Close the Overclock Arm into a 2×2 doubling loop (2 → 4 → 8 → 16…), cut the feed so it
 * doesn't clash, let it spin, and pop one elbow valve outward on the right tick."
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    ARM◥  ELB   DMG    .     ARM = Overclock Arm (locked, rot 3): 2× at (1,1) [in S/E → out N],
 *   y=1   BLK   2×    ELB    .     .           its elbow at (1,0) [in S → out E], Armor counterweight (0,1)
 *   y=2    .    ║      .     .     .     ELB (2,0) = VALVE Elbow Pipe (UNLOCKED, rot 1: in W → out S)
 *   y=3    .    PLS    .     .     .     ELB (2,1) = closing Elbow Pipe (locked, rot 2: in N → out W)
 *                                        DMG (3,0) = Rail Cannon (locked, rot 1: in W)
 *                                        ║   (1,2) = FEED Straight Pipe (UNLOCKED) between core and 2×
 *                                        PLS (1,3) = Pulse Core (locked, unprimed): 2 on ticks 2, 4, 6…
 *
 * The 2×2 ring 2× → arm elbow → valve → closing elbow → 2× is pre-built: every lap is 4 ticks and
 * doubles the orb. The Pulse Core's 2-orbs enter the 2× on EVEN ticks (4, 6, 8, …) — exactly when the
 * looping orb comes home — so a connected feed clashes on lap 1 (tick 8) and every lap after: the ring
 * never holds more than a 4.
 *
 * Orb 1 (born t2): pipe t3 → 2× t4 (4) → t8 (8) → t12 (16). It rests in the valve elbow during the
 * action phases of turns 7, 11, 15, 19. Rotating the LOADED valve once CCW (rot 1 → 0, out E) shoots it
 * straight into the cannon on that tick. Pre-turning an EMPTY valve is useless: its W side is then
 * closed and the arriving orb spills.
 *
 * Rival (*The Spinner*), 100% real `rivalTwin` hardware (enemy front row = y=3):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   EMT   ═     SPR   SPR   MBN     row 0: EMT → conduit → Rail Spur → Momentum Bend → ⛨ (4,1):
 *   y=1   EMT   SPR   SPR   MBN   SHD            2 → 2 → 3 → 5 → 8, barrier 8 on EVEN ticks 6, 8, 10…
 *   y=2   BLK   2×    ELB   SHD    .     row 1: EMT → Rail Spur → Momentum Bend → ⛨ (3,2):
 *   y=3    .    ARM   ELB   ═     DMG           2 → 3 → 5 → 8, barrier 8 on ODD ticks 5, 7, 9…
 *                                        → a constant ⛨ 8 on EVERY tick from tick 6 (both parities).
 *
 * The Spinner's ring is the player's ring mirrored across the center gap (a flipped
 * `enemy_overclock_arm` + two flipped `enemy_elbow`s, same columns), pre-seeded with a 2-orb in its 2×
 * so it spins exactly in phase with the player's first orb: 4 (t4), 8 (t8), 16 (t12), resting in its
 * valve elbow (2,3) after tick 14.
 *
 * THE SHIFT (turn 15): the Spinner turns its LOADED valve elbow (flipped rot 3 → 0, out N → out E) —
 * the exact same clutch valve as the player's. Its 16 travels one more tile (conduit (3,3)) and hits
 * the player on tick 16. The turn-15 rotation enters the Time Spine's `+3` window on turn 12; the
 * 16-damage hit shows up from turn 14.
 *
 * HP / mana: player 12, Spinner 8, mana 1 (one paid edit per turn; removing an untouched piece is free).
 *
 * The answer — two clutch edits on ONE payload:
 *   1. Cut the feed once orb 1 is inside the 2× (turn 5–6: pull the pipe for 0M or turn it for 1M).
 *   2. Turn the valve CCW on turn 15 while the 16 rests in it: 16 − ⛨8 = 8 → the Spinner falls on
 *      tick 15, one tick before its own valve shot lands. Every player hit lands on an ODD tick.
 *   - Passive / feed left connected: lap-1 clash at tick 8, the ring never exceeds 4 → defeat t16.
 *   - Feed cut too early (turn ≤ 4): orb 1 is dropped/diverted, the ring stays empty → defeat t16.
 *   - Feed cut late (turn 9+): orb 3 already clashed orb 1 away; the next 16 is 2 ticks late → t16 loss.
 *   - Fire on lap 1 (turn 7: 4) or lap 2 (turn 11: 8): bounces off ⛨8, ring empty → defeat t16.
 *   - Spin too long (turn 19: 32): the Spinner's 16 lands first on tick 16 → defeat.
 *   - Cutting on turn 7–8 admits a harmless second train (2× on ticks 6, 10, 14): train 1 still pays
 *     the same 16 on tick 15 and nothing lands earlier, so it is the same win, never a shortcut.
 */
export const FLYWHEEL: EncounterDefinition = {
  id: "arc2-05-flywheel",
  name: "Flywheel",
  subtitle: "Spin it up, pop the valve",
  difficulty: 3,
  arcId: "arc-2",
  levelIndex: 5,
  levelKind: "intro",
  hints: [
    "Your 2×2 ring doubles the orb every 4 ticks (4 → 8 → 16), but if the feed pipe stays open, orb 3 crashes into orb 1 at the 2× on tick 8 and wipes both out.",
    "Once your first orb enters the 2× (turns 5–8), pull the feed pipe for free so the ring spins solo. Wait until the orb grows to 16 (enough to pierce ⛨ 8 for 8 lethal), then turn the top-right valve elbow outward on the exact turn the 16 rests inside it.",
    "Turn 5 (or 6): right-click/remove the Straight Pipe between the Pulse Core and the 2×. Advance until turn 15, when the 16-orb sits in the top-right Elbow Pipe — press Q (rotate CCW once) so it shoots straight East into the Rail Cannon for lethal before the Spinner's 16 lands.",
  ],
  description:
    "Your Overclock Arm is closed into a 2×2 ring: every lap doubles the orb (4 → 8 → 16…). The first orb comes home on tick 8 — if the feed is still open, the third orb meets it at the multiplier and both disappear. Cut the feed once your first orb is inside, let it spin past the Spinner's ⛨8 barrier, and turn the loaded valve elbow into the Rail Cannon on the right lap. Watch the Time Spine: the Spinner is spinning up the exact same valve.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 12,
  enemyMaxHp: 8,
  playerMaxMana: 1,
  playerStarterPieces: [
    { instanceId: "l05-core", defId: "pulse_core", x: 1, y: 3, rotation: 0, locked: true },
    { instanceId: "l05-feed", defId: "straight_pipe", x: 1, y: 2, rotation: 0 },
    { instanceId: "l05-arm", defId: "overclock_arm", x: 1, y: 1, rotation: 3, locked: true },
    { instanceId: "l05-valve", defId: "elbow_pipe", x: 2, y: 0, rotation: 1 },
    { instanceId: "l05-return", defId: "elbow_pipe", x: 2, y: 1, rotation: 2, locked: true },
    { instanceId: "l05-cannon", defId: "rail_cannon", x: 3, y: 0, rotation: 1, locked: true },
  ],
  playerTrayDefIds: [],
  enemyInitialPieces: [
    // The Spinner's sealed ring — the player's ring mirrored across the gap, pre-seeded with a 2.
    {
      instanceId: "l05-sp-arm",
      defId: "enemy_overclock_arm",
      x: 1,
      y: 2,
      rotation: 0,
      flipped: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "l05-sp-valve", defId: "enemy_elbow", x: 2, y: 3, rotation: 3, flipped: true },
    { instanceId: "l05-sp-return", defId: "enemy_elbow", x: 2, y: 2, rotation: 2, flipped: true },
    // Valve exit: one conduit of travel lead, then the cannon.
    { instanceId: "l05-sp-lead", defId: "enemy_conduit", x: 3, y: 3, rotation: 3 },
    { instanceId: "l05-sp-cannon", defId: "enemy_cannon", x: 4, y: 3, rotation: 3 },
    // Even-tick barrier lane (row 0): 2 → 2 → 3 → 5 → 8, ⛨8 on ticks 6, 8, 10, …
    { instanceId: "l05-sp-even-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 3 },
    { instanceId: "l05-sp-even-pipe", defId: "enemy_conduit", x: 1, y: 0, rotation: 3 },
    { instanceId: "l05-sp-even-spur", defId: "enemy_rail_spur", x: 2, y: 0, rotation: 3 },
    { instanceId: "l05-sp-even-bend", defId: "enemy_momentum_elbow", x: 4, y: 0, rotation: 3 },
    { instanceId: "l05-sp-even-barrier", defId: "enemy_barrier", x: 4, y: 1, rotation: 0 },
    // Odd-tick barrier lane (row 1): 2 → 3 → 5 → 8, ⛨8 on ticks 5, 7, 9, …
    { instanceId: "l05-sp-odd-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 3 },
    { instanceId: "l05-sp-odd-spur", defId: "enemy_rail_spur", x: 1, y: 1, rotation: 3 },
    { instanceId: "l05-sp-odd-bend", defId: "enemy_momentum_elbow", x: 3, y: 1, rotation: 3 },
    { instanceId: "l05-sp-odd-barrier", defId: "enemy_barrier", x: 3, y: 2, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 15,
      announcement: "The Spinner pops its valve ⟳ — its 16 is on the way!",
      action: { type: "rotate_piece", instanceId: "l05-sp-valve", rotation: 0, flipped: true },
    },
  ],
};
