import type { EncounterDefinition, PiecePlacementSpec } from "../engine/types";

/*
 * Board sizes vary per encounter (both fighters share the same width × height so columns line up).
 * Enemy on TOP (y=0 back row, y=height-1 front row facing the player, circuits flow S).
 * Player on BOTTOM (y=0 front row facing the enemy, y=height-1 back row, circuits flow N).
 *
 * Both fighters build from the same modular hardware: every rival board carries multi-tile modules
 * (Core Doubler, Boost Cannon, Shield Switch, Split Guard, Overclock Arm, Boost Cryo) that mirror the
 * player's own kit.
 *
 * Anti-cheese rule: every rival damage lane is either fronted by an Armor Block (`enemy_spacer`)
 * or backed up by a second, independent threat — a player cryo rail can disrupt timing, but can
 * never switch the whole rival off.
 *
 * Balance: every encounter is lost by passive play and won by several distinct, tight lines (see
 * `encounters.test.ts` → "winning lines").
 */

const clonePlacements = (specs: PiecePlacementSpec[]): PiecePlacementSpec[] =>
  specs.map((p) => ({ ...p, initialOrbs: p.initialOrbs?.map((o) => ({ ...o })) }));

/**
 * Classic 5×5 opener lane (The Metronome): a primed pulse core feeding a straight pipe into a
 * rail cannon. Tick 1 pushes the 2-orb into the pipe and tick 2 fires the cannon.
 */
export const PLAYER_STARTER_PIECES: PiecePlacementSpec[] = [
  { instanceId: "starter-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
  { instanceId: "starter-pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
  { instanceId: "starter-cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
];

/** The Metronome's tray: ready-made modules to learn from, plus two nimble elbows for live rewiring. */
export const PLAYER_TRAY_DEF_IDS: string[] = [
  "boost_cannon",
  "overclock_arm",
  "t_regulator",
  "core_elbow",
  "elbow_pipe",
  "elbow_pipe",
  "aegis_clamp",
  "cryo_rail",
];

/**
 * 1. THE METRONOME (5×5, open) — learn to read rhythms.
 * Left rail (x=1): 2 dmg on ticks 1 and 3; the turn-5 overclock swaps its pipe + cannon for a
 * Boost Cannon module, so after a silent tick 5 it deals 4 on every odd tick from 7. Its cannon is
 * the column's front tile: a well-timed player cryo (hits on even ticks) blanks it.
 * Right rail (x=3): a Core Doubler module telegraphs a 3 → 6 spike on ticks 4, 7, 10… Its front is
 * an Armor Block at (3,4): a cryo rail in column 3 freezes the block, never the spike.
 */
export const METRONOME: EncounterDefinition = {
  id: "metronome",
  name: "The Metronome",
  subtitle: "Keep time or lose it",
  difficulty: 1,
  description:
    "A clockwork rival with two steady rails. The left rail pings every other tick until it bolts on a Boost Cannon; the right rail's Core Doubler spits a 6-damage spike every 3 ticks behind an Armor Block. Learn the beat, then out-scale it.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 26,
  enemyMaxHp: 22,
  playerMaxMana: 3,
  playerStarterPieces: clonePlacements(PLAYER_STARTER_PIECES),
  playerTrayDefIds: [...PLAYER_TRAY_DEF_IDS],
  enemyInitialPieces: [
    { instanceId: "m-left-emitter", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "m-left-pipe", defId: "enemy_conduit", x: 1, y: 1, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "m-left-cannon", defId: "enemy_cannon", x: 1, y: 2, rotation: 0 },
    // Core Doubler module: heavy core welded onto a 2× (3 → 6).
    { instanceId: "m-right-core", defId: "enemy_core_doubler", x: 3, y: 0, rotation: 0 },
    { instanceId: "m-right-pipe", defId: "enemy_conduit", x: 3, y: 2, rotation: 0 },
    { instanceId: "m-right-cannon", defId: "enemy_cannon", x: 3, y: 3, rotation: 0 },
    { instanceId: "m-right-bumper", defId: "enemy_spacer", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 5,
      announcement: "METRONOME OVERCLOCK: Left rail boosted",
      action: { type: "remove_piece", instanceId: "m-left-pipe" },
    },
    {
      turn: 5,
      announcement: "METRONOME OVERCLOCK: Left rail boosted",
      action: { type: "remove_piece", instanceId: "m-left-cannon" },
    },
    {
      turn: 5,
      announcement: "METRONOME OVERCLOCK: Left rail boosted",
      action: {
        type: "place_piece",
        piece: { instanceId: "m-left-boost", defId: "enemy_boost_cannon", x: 1, y: 1, rotation: 0 },
      },
    },
  ],
};

/**
 * 2. THE BRIDGE (6×4, wide & shallow) — route two cores across a cluttered floor.
 * The player starts with two back-corner pulse cores firing toward each other and NO cannon.
 * Player obstacles (2,1) & (3,2) carve diagonal corridors; crossovers let lanes pass through.
 *
 * Rival: two feeders charge a central capacitor that dumps a 4-dmg burst every 3 ticks
 * (ticks 5, 8, 11…). The east wing's Shield Switch module alternates its feeder between a 2-dmg
 * cannon (tick 4) and a 2-shield (ticks 6, 12…). Turn 5 swaps the wing's pipe + cannon for a Boost
 * Cannon module, so the wing hits for 4 from tick 10 (then 16, 22…).
 */
export const BRIDGE: EncounterDefinition = {
  id: "bridge",
  name: "The Bridge",
  subtitle: "Two cores, one crossing",
  difficulty: 2,
  description:
    "A wide, shallow arena split by pylons. Your twin cores fire at each other with no cannon in place — bend, boost or loop the lanes and out-pace a capacitor that dumps a 4-damage burst every 3 ticks while its Shield Switch wing trades blows for shields.",
  boardWidth: 6,
  boardHeight: 4,
  playerMaxHp: 24,
  enemyMaxHp: 30,
  playerMaxMana: 4,
  playerBlockedCells: [
    { x: 2, y: 1 },
    { x: 3, y: 2 },
  ],
  enemyBlockedCells: [
    { x: 1, y: 2 },
    { x: 4, y: 2 },
  ],
  playerStarterPieces: [
    { instanceId: "starter-core-west", defId: "pulse_core", x: 0, y: 3, rotation: 1, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "starter-core-east", defId: "pulse_core", x: 5, y: 3, rotation: 3 },
  ],
  playerTrayDefIds: [
    "crossover_bridge",
    "crossover_bridge",
    "cap_elbow",
    "split_guard",
    "overclock_arm",
    "boost_elbow",
    "elbow_pipe",
    "elbow_pipe",
    "rail_cannon",
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // Center: two feeders → capacitor → pipe → cannon.
    { instanceId: "b-feed-west", defId: "enemy_slow_emitter", x: 1, y: 0, rotation: 3 },
    { instanceId: "b-capacitor", defId: "enemy_accumulator", x: 2, y: 0, rotation: 0 },
    { instanceId: "b-feed-east", defId: "enemy_slow_emitter", x: 3, y: 0, rotation: 1 },
    { instanceId: "b-center-pipe", defId: "enemy_conduit", x: 2, y: 1, rotation: 0 },
    { instanceId: "b-center-cannon", defId: "enemy_cannon", x: 2, y: 2, rotation: 0 },
    // East wing: feeder → Shield Switch module (switchgate (5,1) + welded clamp (4,1)) → (S) pipe → cannon.
    { instanceId: "b-wing-emitter", defId: "enemy_slow_emitter", x: 5, y: 0, rotation: 0 },
    { instanceId: "b-wing-switch", defId: "enemy_t_shield", x: 5, y: 1, rotation: 0 },
    { instanceId: "b-wing-pipe", defId: "enemy_conduit", x: 5, y: 2, rotation: 0 },
    { instanceId: "b-wing-cannon", defId: "enemy_cannon", x: 5, y: 3, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 5,
      announcement: "BRIDGE SURGE: Wing cannon boosted",
      action: { type: "remove_piece", instanceId: "b-wing-pipe" },
    },
    {
      turn: 5,
      announcement: "BRIDGE SURGE: Wing cannon boosted",
      action: { type: "remove_piece", instanceId: "b-wing-cannon" },
    },
    {
      turn: 5,
      announcement: "BRIDGE SURGE: Wing cannon boosted",
      action: {
        type: "place_piece",
        piece: { instanceId: "b-wing-boost", defId: "enemy_boost_cannon", x: 5, y: 2, rotation: 0 },
      },
    },
  ],
};

/**
 * 3. THE CRUCIBLE (4×6, narrow & tall) — fight through control.
 * Player starts with a heavy core (column 1) already feeding a +2 booster (3 → 5) but no sink.
 * Rival heavy lane: heavy core → Overclock Arm module (2× then a west elbow) → cannon at (0,2):
 * 6 dmg on ticks 4, 7, 10, 13, fronted by an Armor Block at (0,5).
 * Rival column 2: a long cryo rail freezing the player's frontmost column-2 tile on ticks 4, 6, 8…
 * Turn 4: a standby core swings onto a Boost Cryo module aimed down column 3 (ticks 5, 7, 9…): its
 * 4-orbs freeze for 2 turns, so the two frost beams alternate ticks. Decoys on the player's front
 * row soak the beams.
 */
export const CRUCIBLE: EncounterDefinition = {
  id: "crucible",
  name: "The Crucible",
  subtitle: "Cold beams, long fuses",
  difficulty: 3,
  description:
    "A narrow, deep furnace. Two frost projectors take turns freezing your lanes while an armored heavy cannon pounds away. Feed them decoys, reroute through the cold, and land your boosted orbs between beams.",
  boardWidth: 4,
  boardHeight: 6,
  playerMaxHp: 24,
  enemyMaxHp: 24,
  playerMaxMana: 3,
  playerBlockedCells: [
    { x: 0, y: 2 },
    { x: 3, y: 3 },
  ],
  enemyBlockedCells: [
    { x: 0, y: 3 },
    { x: 3, y: 2 },
  ],
  playerStarterPieces: [
    { instanceId: "starter-heavy", defId: "heavy_core", x: 1, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
    { instanceId: "starter-booster", defId: "booster_coil", x: 1, y: 4, rotation: 0 },
  ],
  playerTrayDefIds: [
    "split_guard",
    "boost_elbow",
    "overclock_arm",
    "t_regulator",
    "elbow_pipe",
    "elbow_pipe",
    "straight_pipe",
    "straight_pipe",
    "rail_cannon",
    "cryo_rail",
  ],
  enemyInitialPieces: [
    // Armored Overclock lane: heavy core → Overclock Arm (2× (1,1) → elbow (1,2) → W) → cannon (0,2).
    { instanceId: "c-heavy-emitter", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "c-heavy-arm", defId: "enemy_overclock_arm", x: 1, y: 1, rotation: 0 },
    // Rotation 1 turns the cannon's N input to E: fed by the arm's elbow.
    { instanceId: "c-heavy-cannon", defId: "enemy_cannon", x: 0, y: 2, rotation: 1 },
    { instanceId: "c-heavy-bumper", defId: "enemy_spacer", x: 0, y: 5, rotation: 0 },
    // Column 2: long cryo rail.
    { instanceId: "c-frost-emitter", defId: "enemy_emitter", x: 2, y: 2, rotation: 0 },
    { instanceId: "c-frost-pipe-1", defId: "enemy_conduit", x: 2, y: 3, rotation: 0 },
    { instanceId: "c-frost-pipe-2", defId: "enemy_conduit", x: 2, y: 4, rotation: 0 },
    { instanceId: "c-frost-cryo", defId: "enemy_cryo", x: 2, y: 5, rotation: 0 },
    // Column 3: standby — aimed West into the frost pipe's closed side, so its orbs spill.
    // Once online, its Boost Cryo module turns every 2-orb into a 4-orb: a boosted 2-turn freeze.
    { instanceId: "c-standby-emitter", defId: "enemy_emitter", x: 3, y: 3, rotation: 1 },
    { instanceId: "c-standby-cryo", defId: "enemy_boost_cryo", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 4,
      announcement: "CRYO ARRAY SHIFT: Column C4 targeted",
      action: { type: "rotate_piece", instanceId: "c-standby-emitter", rotation: 0 },
    },
  ],
};

/**
 * 4. THE TWIN FOUNDRY (6×5, central pillars) — a full factory boss.
 * Both boards have pillars at (2,2) & (3,2), splitting them into West & East wings.
 *
 * Rival West wing: pulse core → doubler → Shield Switch module alternating a 4-dmg cannon (S; ticks
 * 4, 8, 12…) and a 4-shield clamp (W; ticks 6, 10, 14…). Armor Block at (1,4).
 * Rival East wing: feeder → doubler → Split Guard module: every 4 is split into a 2-dmg cannon (S)
 * and a 2-shield clamp (W) on the very same tick (ticks 4, 7). Armor Block at (5,4). Turn 6 swaps
 * the feeder for a heavy core: 6 → 3 dmg + 3 shield on ticks 9, 12, 15…
 * The rival's shields only last their tick, so the player's hits must land on the off-beat.
 */
export const FOUNDRY: EncounterDefinition = {
  id: "foundry",
  name: "The Twin Foundry",
  subtitle: "Split, switch, scale",
  difficulty: 4,
  description:
    "A twin-winged factory boss. One wing's Shield Switch trades cannon and barrier every orb; the other's Split Guard turns doubled orbs into simultaneous damage and shield. Its armored lanes shrug off cryo — land your hits between its shields.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 28,
  enemyMaxHp: 32,
  playerMaxMana: 4,
  playerBlockedCells: [
    { x: 2, y: 2 },
    { x: 3, y: 2 },
  ],
  enemyBlockedCells: [
    { x: 2, y: 2 },
    { x: 3, y: 2 },
  ],
  playerStarterPieces: [
    { instanceId: "starter-core", defId: "pulse_core", x: 1, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "starter-gate", defId: "alternator_gate", x: 1, y: 3, rotation: 0 },
    // Rotation 1 turns the clamp's S input to W: it catches the gate's East branch.
    { instanceId: "starter-clamp", defId: "aegis_clamp", x: 2, y: 3, rotation: 1 },
  ],
  playerTrayDefIds: [
    "core_elbow",
    "boost_cannon",
    "boost_elbow",
    "t_regulator",
    "split_guard",
    "overclock_arm",
    "cap_elbow",
    "crossover_bridge",
    "elbow_pipe",
    "elbow_pipe",
    "rail_cannon",
    "cryo_rail",
  ],
  enemyInitialPieces: [
    // West wing: pulse core → doubler → Shield Switch module (switchgate (1,2) + welded clamp (0,2)).
    { instanceId: "f-west-emitter", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "f-west-doubler", defId: "enemy_multiplier", x: 1, y: 1, rotation: 0 },
    { instanceId: "f-west-switch", defId: "enemy_t_shield", x: 1, y: 2, rotation: 0 },
    { instanceId: "f-west-cannon", defId: "enemy_cannon", x: 1, y: 3, rotation: 0 },
    { instanceId: "f-west-bumper", defId: "enemy_spacer", x: 1, y: 4, rotation: 0 },
    // East wing: feeder → doubler → Split Guard module (splitter (5,2) + welded clamp (4,2)) → cannon.
    { instanceId: "f-east-emitter", defId: "enemy_slow_emitter", x: 5, y: 0, rotation: 0 },
    { instanceId: "f-east-doubler", defId: "enemy_multiplier", x: 5, y: 1, rotation: 0 },
    { instanceId: "f-east-guard", defId: "enemy_split_guard", x: 5, y: 2, rotation: 0 },
    { instanceId: "f-east-cannon", defId: "enemy_cannon", x: 5, y: 3, rotation: 0 },
    { instanceId: "f-east-bumper", defId: "enemy_spacer", x: 5, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 6,
      announcement: "FOUNDRY BOOST: East splitter overfed",
      action: { type: "remove_piece", instanceId: "f-east-emitter" },
    },
    {
      turn: 6,
      announcement: "FOUNDRY BOOST: East splitter overfed",
      action: {
        type: "place_piece",
        piece: { instanceId: "f-east-heavy", defId: "enemy_heavy_emitter", x: 5, y: 0, rotation: 0 },
      },
    },
  ],
};

/**
 * 5. THE WORKBENCH (7×6, wide open) — sandbox playground for the automation kit.
 * No obstacles, infinite HP on both sides (combat never ends) and 10 mana: build giant spirals, resonators, wormholes and momentum
 * runs without pressure. The player starts with a single primed Pulse Core at (3,5).
 *
 * Sparring rival: two short, readable wings so every reactive piece has something to react to.
 * Left wing (x=1): Pulse Core → Rail Cannon — 2 dmg on every even tick (feeds Retaliation Cores and
 * tests your shields). Right wing (x=5): Pulse Core → Aegis Clamp — 2 rival shield on every even
 * tick, so you can practise landing hits on the off-beat.
 */
export const WORKBENCH: EncounterDefinition = {
  id: "workbench",
  name: "Workbench",
  subtitle: "Sandbox: build anything",
  difficulty: 0,
  isSandbox: true,
  infiniteHp: true,
  description:
    "An open 7×6 playground with the full automation kit: momentum rails, combiners, sync gates, resonators, reactive cores, skim pipes, wormholes and more. Both sides have infinite HP, and a sparring rival pings 2 damage and raises 2 shield on every even tick — perfect for testing contraptions.",
  boardWidth: 7,
  boardHeight: 6,
  playerMaxHp: 120,
  enemyMaxHp: 200,
  playerMaxMana: 10,
  playerStarterPieces: [
    { instanceId: "starter-core", defId: "pulse_core", x: 3, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
  ],
  playerTrayDefIds: [
    "momentum_straight",
    "momentum_straight",
    "momentum_straight",
    "momentum_elbow",
    "momentum_elbow",
    "momentum_elbow",
    "combiner",
    "combiner",
    "skim_pipe",
    "mana_sink",
    "sync_gate",
    "resonator",
    "retaliation_core",
    "overflow_core",
    "portal_in",
    "portal_out",
    "rotary_core",
    "armor_block",
    "overclock_arm",
    "split_guard",
    "t_regulator",
    "boost_cannon",
    "boost_elbow",
    "crossover_bridge",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "straight_pipe",
    "straight_pipe",
    "rail_cannon",
    "rail_cannon",
    "aegis_clamp",
    "aegis_clamp",
    "cryo_rail",
    "capacitor",
    "pulse_core",
  ],
  enemyInitialPieces: [
    // Left wing: Pulse Core → Rail Cannon (2 dmg on even ticks).
    { instanceId: "w-left-emitter", defId: "enemy_emitter", x: 1, y: 4, rotation: 0 },
    { instanceId: "w-left-cannon", defId: "enemy_cannon", x: 1, y: 5, rotation: 0 },
    // Right wing: Pulse Core → Aegis Clamp (2 rival shield on even ticks).
    { instanceId: "w-right-emitter", defId: "enemy_emitter", x: 5, y: 4, rotation: 0 },
    { instanceId: "w-right-clamp", defId: "enemy_barrier", x: 5, y: 5, rotation: 0 },
  ],
  scriptedEvents: [],
};

export const ENCOUNTERS: readonly EncounterDefinition[] = [METRONOME, BRIDGE, CRUCIBLE, FOUNDRY, WORKBENCH];

/** The difficulty-ramped campaign (every non-sandbox encounter, in order). */
export const CAMPAIGN_ENCOUNTERS: readonly EncounterDefinition[] = ENCOUNTERS.filter((e) => !e.isSandbox);

export const ENCOUNTERS_BY_ID: Readonly<Record<string, EncounterDefinition>> = Object.fromEntries(
  ENCOUNTERS.map((e) => [e.id, e]),
);

export function getEncounter(id: string): EncounterDefinition {
  const enc = ENCOUNTERS_BY_ID[id];
  if (!enc) throw new Error(`Unknown encounter "${id}"`);
  return enc;
}
