import type { EncounterDefinition, ScriptedEnemyAction } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 7 — PIT LANE ★ (Mid-Arc Open, M 5×5, ~19–26 ticks).
 *
 * Aha: "Count or value — I design my own Arc 2 engine and adapt when the rival shifts from fast
 * small hits to banked Capacitor slams!"
 *
 * Open yard, two UNLOCKED seeds (a primed Pulse Core and a Heavy Core), a curated 9-card Arc 2 v2
 * Bin and 4 mana a turn. The Rail Spur weld makes its first player appearance.
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y1..3  .     .     .     .     .
 *   y=4    .    PLS    .    HVY    .      PLS = Pulse Core (primed: fires on tick 1), HVY = Heavy Core
 *
 * The Heavy seed fires on ticks 3, 6, 9… so ANY 2-tile lane in front of it lands its orb in the
 * third tile on ticks 6, 9, 12… — THE BEAT (tick ≡ 0 mod 3). A bare Heavy → Aegis Clamp (the
 * Arc 1 reflex) shields 3 on ticks 4, 7, 10… — off the beat. Two momentum steps make it ⛨ 6 on the
 * beat (Rail Spur, or Rail + Bend: 3 → 4 → 6). Two budget beat shields also hold the line while
 * freeing extra momentum for offense:
 *   • Echo Frame[Momentum Rail] replays the Rail (3 → 4, hop decays to 0, 4 → 5) for ⛨ 5 on every
 *     slam from tick 9, freeing Rail Spur + both Bends for 12-dmg Pulse offense.
 *   • Skim Pipe + Shuttle 2× Ping-Pong (Heavy → Skim → Shuttle 2× → Clamp, with the skimmed 1-orb
 *     bending onto the second track to swing the 2× head home) raises ⛨ 4 on every beat from tick 6,
 *     freeing Rail Spur + Rail + Bend for 12-dmg Pulse offense.
 *
 * Bin (9): Rail Spur, Momentum Rail, 2 Momentum Bends, Skim Pipe, Shuttle 2×, Echo Frame,
 * Rail Cannon, Aegis Clamp. ONE cannon, ONE clamp: the Spur, Rail and Bends are the scarce
 * momentum, and every one of them goes either into your offense or into your beat shield — unless
 * a Shuttle 2× swings between both lanes, an Echo Frame replays a single Rail, or a Skim Pipe
 * ping-pongs the Shuttle on Heavy. ZERO Overclock Arm (the old 34-line erased the choice), ZERO
 * Combiner (the Heavy would ride the Pulse's momentum line), ZERO Splitter / Alternator (with two
 * cores and one cannon + one clamp they had no role; they return in L09/L10).
 *
 * Rival — *The Pit Boss* (flows South, y=4 = front row), 100% real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    PLS   PLS    .     .      PLS = enemy_emitter (2 every 2 ticks, from tick 1)
 *   y=1    .    MOM   ELB ─▶MBN    .      MOM = Momentum Rail · ELB = the switch (Elbow Pipe, N → E)
 *   y=2    .    DMG    .    DMG    .      MBN = Momentum Bend (W → S) · DMG = enemy_cannon
 *
 * PHASE 1 — THE SWARM (ticks 3–6): two Pulse lanes, each through one Momentum tile, hit for 3 on
 *   alternating beats (West lane odd ticks, East lane even ticks): a small hit on EVERY tick.
 *   Shields last one tick, so only frequent cover answers it. Two grace ticks.
 * THE SHIFT (turn 6, on the Time Spine's +3 slot from turn 3): the Pit Boss pulls the West lane's
 *   (empty) Momentum Rail, bolts a real `enemy_capacitor` into its slot, and swings its switch West
 *   into the Capacitor's East input. Both lanes now bank their RAW 2-orbs (before any momentum):
 *   2 + 2 + 2 = one 6-SLAM every 3 ticks — ticks 9, 12, 15, 18, 21… exactly on THE BEAT. The
 *   Capacitor stays for good (an Arc 3 preview in plain sight).
 * Same damage per tick, different beats: a 6-shield on the beat erases every slam.
 *
 * HP 20 vs 88. The swarm costs everyone 9–12 HP; after that, two unblocked slams are lethal
 * (12 + 6 + 6 = 24 ≥ 20). Any build without a clamp dies on tick 12 — no clampless machine deals
 * 88 by then (17s deals 68, skimmed Shuttle 22s deals 44). An off-beat ⛨ 3 reflex with no clutch
 * also dies on tick 12 (9 + 6 + 6 = 21). Meanwhile the ⛨ 5 Echo Frame and ⛨ 4 Skim Pipe Ping-Pong
 * lines have enough breathing room to finish with their stacked 12-dmg Pulse cannons on tick 19.
 *
 * Verified winning machines (see the tests):
 *   A · COUNT ENGINE + RAIL SPUR SHIELD (static): Pulse → Rail → Bend → Bend → Rail Cannon
 *       (2 → 3 → 5 → 8, from tick 4), Heavy → Rail Spur → Aegis Clamp (⛨ 6 on the beat from tick 6).
 *       Tick 24, 11 HP.
 *   B · SHARED SHUTTLE (static): Pulse → Bend → Bend → Shuttle 2× (left track) → Rail Cannon,
 *       Heavy → Rail → Shuttle 2× (right track) → Aegis Clamp. The Pulse's orbs swing the head back
 *       for every Heavy orb: ⛨ 4 → 8 on the beat, and hits of 10 / 5. Tick 24, 11 HP.
 *   D · ECHO FRAME ("Replay Shield, Stacked Sword", static): Pulse → Rail Spur → Bend → Bend →
 *       Rail Cannon (12s from tick 5), Heavy → Echo Frame[Momentum Rail] → Aegis Clamp (⛨ 5 on
 *       every slam from tick 9, leaking 1 per slam). Tick 19, 4 HP.
 *   E · SPUR OFFENSE + RAIL-BEND SHIELD (static): Pulse → Rail Spur → Bend → Rail Cannon (8 from
 *       tick 4), Heavy → Rail → Bend → Aegis Clamp (⛨ 6 on the beat from tick 6). Swaps where the
 *       Rail Spur goes relative to A. Tick 24, 11 HP.
 *   F · SKIM PIPE PING-PONG (static): Pulse → Rail Spur → Rail → Bend → Rail Cannon (12s from
 *       tick 5), Heavy → Skim Pipe → Shuttle 2× (3,2)/(4,2) [Bend (4,3) swings the skim 1-orb onto
 *       the right track] → Aegis Clamp (⛨ 4 on the beat from tick 6, leaking 2 per slam).
 *       Tick 19, 3 HP.
 *   C · ADAPTIVE RE-TUNE: A's count line plus the Arc 1 reflex Heavy → Aegis Clamp (3, off the
 *       beat). When the Spine shows the Capacitor, ONE clutch turn (turns 3–7): move the clamp two
 *       tiles North and slot the Rail Spur in front of it (1 + 2 mana). Tick 24, 11 HP.
 *       C2: the same clutch on B's Shuttle line (move the clamp, slot the Rail): tick 24–26, 11 HP.
 */

export const PIT_LANE_SHIFT_TURN = 6;

const SHIFT = "The Pit Boss bolts on a Capacitor — wire your Heavy shield by turn 7 to catch the tick-9 6-slam!";

const shift: ScriptedEnemyAction[] = [
  // The West lane's Momentum Rail is always empty at the end of an odd tick (it holds orbs on even ticks).
  { type: "remove_piece", instanceId: "pl-a-rail" },
  { type: "place_piece", piece: { instanceId: "pl-capacitor", defId: "enemy_capacitor", x: 1, y: 1, rotation: 0 } },
  // The switch swings from N → E (into its Momentum Bend) to N → W (into the Capacitor's East input).
  { type: "rotate_piece", instanceId: "pl-b-switch", rotation: 0, flipped: false },
];

export const PIT_LANE: EncounterDefinition = {
  id: "arc2-07-pit-lane",
  name: "Pit Lane",
  subtitle: "Count or value",
  difficulty: 3,
  arcId: "arc-2",
  levelIndex: 7,
  levelKind: "mid",
  hints: [
    "Pure offense dies on tick 12. Watch the Time Spine: on turn 6 the Pit Boss bolts on a Capacitor that banks both lanes into a 6-slam every 3 ticks (ticks 9, 12, 15…) — the exact rhythm of your Heavy Core.",
    "A bare Heavy Core → Aegis Clamp lands off the beat and is too small. Put a 2-tile lane between them so the Clamp lands on every slam: two momentum steps erase the slam completely, or you can stretch a lighter beat shield with your other Bin tools to keep more momentum on your Pulse cannon.",
    "Verified build: on your left Pulse Core, a Momentum Rail straight North, a Momentum Bend turning East, a second Momentum Bend (mirrored) turning back North, and the Rail Cannon on top (8 dmg every 2 ticks). On your right Heavy Core, the Rail Spur straight North into the Aegis Clamp (⛨ 6 on every slam). Lay the Pulse line first and the Spur shield right after (all done by turn 3): wins on tick 24 with 11 HP.",
  ],
  description:
    "An open pit, two seeds and a curated 9-card Bin: build your own engine. The Pit Boss swarms you with a 3-hit on every tick — then, on turn 6 (watch the Time Spine), it bolts on a Capacitor that banks both lanes into one 6-slam every 3 ticks: ticks 9, 12, 15… Your Heavy Core fires on that exact beat, and momentum is scarce — split it between shield and sword, or find a cleverer way to stretch your Bin. Pure offense dies on tick 12.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 20,
  enemyMaxHp: 88,
  playerMaxMana: 4,
  playerStarterPieces: [
    {
      instanceId: "pl-seed-pulse",
      defId: "pulse_core",
      x: 1,
      y: 4,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "pl-seed-heavy", defId: "heavy_core", x: 3, y: 4, rotation: 0 },
  ],
  playerTrayDefIds: [
    "momentum_bar",
    "momentum_straight",
    "momentum_elbow",
    "momentum_elbow",
    "skim_pipe",
    "shuttle_doubler",
    "echo_frame",
    "rail_cannon",
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // West lane (odd ticks): Pulse → Momentum Rail (2 → 3) → cannon. Its rail becomes the Capacitor.
    { instanceId: "pl-a-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "pl-a-rail", defId: "enemy_momentum_straight", x: 1, y: 1, rotation: 0 },
    { instanceId: "pl-a-gun", defId: "enemy_cannon", x: 1, y: 2, rotation: 0 },
    // East lane (even ticks): Pulse → the switch (Elbow, N → E) → Momentum Bend (W → S, 2 → 3) → cannon.
    { instanceId: "pl-b-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "pl-b-switch", defId: "enemy_elbow", x: 2, y: 1, rotation: 0, flipped: true },
    { instanceId: "pl-b-bend", defId: "enemy_momentum_elbow", x: 3, y: 1, rotation: 3 },
    { instanceId: "pl-b-gun", defId: "enemy_cannon", x: 3, y: 2, rotation: 0 },
  ],
  scriptedEvents: shift.map((action) => ({ turn: PIT_LANE_SHIFT_TURN, announcement: SHIFT, action })),
};
