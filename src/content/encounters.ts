import type { EncounterDefinition, PiecePlacementSpec } from "../engine/types";
import { ARC1, ARC1_ENCOUNTERS } from "./campaign/arc1";
import type { CampaignArc } from "./campaign/arc1";
import { ARC2, ARC2_ENCOUNTERS } from "./campaign/arc2";
import { ARC3, ARC3_ENCOUNTERS } from "./campaign/arc3";
import { ARC4, ARC4_ENCOUNTERS } from "./campaign/arc4";
import {
  HOUSE_MONEY,
  MISSING_BEAT,
  PROTO_HIJACK_CANNON,
  PROTO_LIGHTNING_ROD,
  PROTO_LIVE_MIRROR,
  PROTO_REFLECTOR_CRYO,
  PROTO_REFLECTOR_HALL,
  PROTO_REFLECTOR_HEIST,
  PROTO_REFLECTOR_SLEIGHT,
  PROTO_SHUTTLE_LOOP,
  PROTO_SHUTTLE_PINGPONG,
  PROTO_SIPHON_BATTERY,
  PROTO_SIPHON_HEIST,
  PROTO_WRAPPER,
  PROTOTYPE_ENCOUNTERS,
  REFLECTOR_AUDITION_ENCOUNTERS,
} from "./prototypes";
export {
  ARC1,
  ARC1_ENCOUNTERS,
  ARC2,
  ARC2_ENCOUNTERS,
  ARC3,
  ARC3_ENCOUNTERS,
  ARC4,
  ARC4_ENCOUNTERS,
  HOUSE_MONEY,
  MISSING_BEAT,
  PROTO_HIJACK_CANNON,
  PROTO_LIGHTNING_ROD,
  PROTO_LIVE_MIRROR,
  PROTO_REFLECTOR_CRYO,
  PROTO_REFLECTOR_HALL,
  PROTO_REFLECTOR_HEIST,
  PROTO_REFLECTOR_SLEIGHT,
  PROTO_SHUTTLE_LOOP,
  PROTO_SHUTTLE_PINGPONG,
  PROTO_SIPHON_BATTERY,
  PROTO_SIPHON_HEIST,
  PROTO_WRAPPER,
  PROTOTYPE_ENCOUNTERS,
  REFLECTOR_AUDITION_ENCOUNTERS,
};
export type { CampaignArc };

export const CAMPAIGN_ARCS: readonly CampaignArc[] = [ARC1, ARC2, ARC3, ARC4];

/*
 * Board sizes vary per encounter (both fighters share the same width × height so columns line up).
 * Enemy on TOP (y=0 back row, y=height-1 front row facing the player, circuits flow S).
 * Player on BOTTOM (y=0 front row facing the enemy, y=height-1 back row, circuits flow N).
 *
 * Both fighters build from the same modular hardware: every rival board carries multi-tile modules
 * (Core Doubler, Rail Spur, Forge Junction, Shield Switch, Split Guard, Overclock Arm, Boost Cryo,
 * Resonator…) that mirror the player's own kit.
 *
 * Each campaign fight has one mechanical identity:
 *   1. The Metronome — momentum & parity: a pendulum shield eats even-tick hits, so the LENGTH of
 *      your (momentum) lane decides whether it lands.
 *   2. The Bridge    — fusion: the rival shields every odd tick, so twin 2-orbs fizzle; teleport or
 *      rally the two cores into one Forge Junction and land the fused orb on the even beat.
 *   3. The Crucible  — counter-engines: frost beams lock the cryo columns; behind an Armor Block
 *      decoy, turn the rival's own heavy hits into momentum-boosted retaliation.
 *   4. The Foundry   — high output: shields pulse on most beats and the west wing grows a
 *      Resonator mid-fight; only a real engine (valve loop or resonance lance) outpaces it.
 *
 * Anti-cheese rule: the rival's offense always spans independent columns or hides behind an Armor
 * Block (`enemy_spacer`) — a single player cryo rail can disrupt timing but never switch it off.
 *
 * Balance (see `encounters.test.ts` → "balance"): passive play and naive single-module play lose
 * every fight, while at least two distinct lines per fight win with only a few HP to spare.
 */

const clonePlacements = (specs: PiecePlacementSpec[]): PiecePlacementSpec[] =>
  specs.map((p) => ({ ...p, initialOrbs: p.initialOrbs?.map((o) => ({ ...o })) }));

/**
 * Classic 5×5 opener lane (The Metronome): a primed pulse core feeding a straight pipe into a
 * rail cannon. Tick 1 pushes the 2-orb into the pipe and tick 2 fires the cannon — straight into
 * the rival's even-tick pendulum shield.
 */
export const PLAYER_STARTER_PIECES: PiecePlacementSpec[] = [
  { instanceId: "starter-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
  { instanceId: "starter-pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
  { instanceId: "starter-cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
];

/** The Metronome's tray: the momentum kit (Rail Spur + Momentum Bend), a Tap Dynamo, and classic modules. */
export const PLAYER_TRAY_DEF_IDS: string[] = [
  "momentum_bar",
  "momentum_elbow",
  "skim_dynamo",
  "overclock_arm",
  "boost_cannon",
  "aegis_clamp",
  "armor_block",
  "elbow_pipe",
  "elbow_pipe",
];

/**
 * 1. THE METRONOME (5×5, open) — momentum & parity.
 *
 * Rival (three columns):
 * - Left rail (x=1): 2 dmg on ticks 1 and 3; the turn-5 overclock swaps its pipe + cannon for a
 *   Boost Cannon module, so after a silent tick 5 it deals 4 on every odd tick from 7.
 * - Pendulum (x=2): a Pulse Core through a rival Rail Spur (2 → 5) into an Aegis Clamp: 5 shield on
 *   every even tick from 4. The starter lane (and any 4-step lane) hits straight into it.
 * - Right rail (x=3): an armored Core Doubler slams a 6-orb every 3 ticks (4, 7, 10…).
 *
 * Winning lines: a 5-step Momentum Express (Rail Spur + Momentum Bend + Boost Cannon: 2 → 10 on
 * odd ticks), its rail-cannon variant (8 on odd ticks), or a spur-fed Overclock valve loop that
 * fires two 20-orbs on odd ticks.
 */
export const METRONOME: EncounterDefinition = {
  id: "metronome",
  name: "The Metronome",
  subtitle: "Keep time or lose it",
  difficulty: 1,
  description:
    "A clockwork rival with two steady rails and a pendulum shield that swings up on every even tick. Your starter lane hits right into it: stretch your lane with Momentum rails until it lands on the off-beat — every rail in a row adds more than the last.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 46,
  enemyMaxHp: 40,
  playerMaxMana: 3,
  playerStarterPieces: clonePlacements(PLAYER_STARTER_PIECES),
  playerTrayDefIds: [...PLAYER_TRAY_DEF_IDS],
  enemyInitialPieces: [
    { instanceId: "m-left-emitter", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "m-left-pipe", defId: "enemy_conduit", x: 1, y: 1, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "m-left-cannon", defId: "enemy_cannon", x: 1, y: 2, rotation: 0 },
    // Pendulum: Pulse Core → Rail Spur module (2 → 3 → 5) → Aegis Clamp, 5 shield on even ticks.
    { instanceId: "m-pendulum-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "m-pendulum-spur", defId: "enemy_rail_spur", x: 2, y: 1, rotation: 0 },
    { instanceId: "m-pendulum-clamp", defId: "enemy_barrier", x: 2, y: 3, rotation: 0 },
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
 * 2. THE BRIDGE (6×4, wide & shallow) — fuse two cores across a cluttered floor.
 * The player starts with two back-corner pulse cores firing toward each other and NO cannon.
 * Player obstacles (2,1) & (3,2) carve diagonal corridors.
 *
 * Rival: two feeders charge a central capacitor that dumps a 4-dmg burst every 3 ticks (ticks 6,
 * 9, 12…). The east wing's Shield Switch module alternates its feeder between a 2-dmg cannon (tick
 * 4) and a 2-shield (ticks 6, 12…); turn 5 swaps its pipe + cannon for a Boost Cannon (4 dmg on
 * ticks 10, 16…). The west Aegis Pulse raises 2 shield on every odd tick from 3.
 *
 * Twin 2-orb lanes fizzle against those shields. Winning lines fuse both cores in a Forge
 * Junction ((2 + 2) + 2 = 6) and land it on the even beat: teleport the west core's orbs through a
 * Portal pair (Wormhole Forge), or rally both cores next to the junction (Rally Forge).
 */
export const BRIDGE: EncounterDefinition = {
  id: "bridge",
  name: "The Bridge",
  subtitle: "Two cores, one crossing",
  difficulty: 2,
  description:
    "A wide, shallow arena split by pylons. Your twin cores fire at each other with no cannon in place, and the rival's Aegis Pulse shields every odd tick. Teleport or rally the two lanes into one Forge Junction — a fused, boosted orb punches through where two small ones fizzle.",
  boardWidth: 6,
  boardHeight: 4,
  playerMaxHp: 30,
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
    "forge_junction",
    "portal_in",
    "portal_out",
    "sync_gate",
    "split_guard",
    "crossover_bridge",
    "crossover_bridge",
    "elbow_pipe",
    "elbow_pipe",
    "rail_cannon",
    "rail_cannon",
    "aegis_clamp",
  ],
  enemyInitialPieces: [
    // West Aegis Pulse: pulse core → pipe → Aegis Clamp, 2 shield on every odd tick from 3.
    { instanceId: "b-aegis-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "b-aegis-pipe", defId: "enemy_conduit", x: 0, y: 1, rotation: 0 },
    { instanceId: "b-aegis-clamp", defId: "enemy_barrier", x: 0, y: 2, rotation: 0 },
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
 * 3. THE CRUCIBLE (4×6, narrow & tall) — counter-engines under frost.
 * Player starts with a primed heavy lane in column 2: heavy core → +2 booster → pipe → cannon
 * (5 dmg every 3 ticks). Column 2 is a frost column: without an Armor Block decoy on its front row
 * the rival's beam freezes the cannon and swallows every other shot.
 *
 * Rival heavy lane: heavy core → Overclock Arm module (2× then a west elbow) → cannon at (0,2):
 * 6 dmg on ticks 4, 7, 10, 13…, fronted by an Armor Block at (0,5).
 * Rival column 2: a long cryo rail freezing the player's frontmost column-2 tile on ticks 4, 6, 8…
 * Turn 4: a standby core swings onto a Boost Cryo module aimed down column 3 (ticks 5, 7, 9…, 2-turn
 * freezes), so the two frost beams alternate ticks. Turn 13: the column-2 beam ignites into a
 * cannon (2 dmg on even ticks from 14) so pure turtling eventually cracks.
 *
 * Winning lines turn the heavy hits into counter-fire: a Counter Arm + Rail Spur reflects every
 * 6-dmg hit as a 12-orb (6 → 7 → 9 → 12), or a Rail Spur lance (8 every 3 ticks) behind a decoy
 * pairs with a plain Retaliation Core.
 */
export const CRUCIBLE: EncounterDefinition = {
  id: "crucible",
  name: "The Crucible",
  subtitle: "Cold beams, hot tempers",
  difficulty: 3,
  description:
    "A narrow, deep furnace. Two frost projectors take turns freezing your lanes while an armored heavy cannon pounds away. Feed the beams an Armor Block decoy, then turn every hit you take into counter-fire — a Counter Arm sends your pain back faster than it came.",
  boardWidth: 4,
  boardHeight: 6,
  playerMaxHp: 20,
  enemyMaxHp: 40,
  playerMaxMana: 4,
  playerBlockedCells: [
    { x: 0, y: 2 },
    { x: 3, y: 3 },
  ],
  enemyBlockedCells: [
    { x: 0, y: 3 },
    { x: 3, y: 2 },
  ],
  playerStarterPieces: [
    { instanceId: "starter-heavy", defId: "heavy_core", x: 2, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
    { instanceId: "starter-booster", defId: "booster_coil", x: 2, y: 4, rotation: 0 },
    { instanceId: "starter-pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
    { instanceId: "starter-cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
  ],
  playerTrayDefIds: [
    "armor_block",
    "armor_block",
    "retaliation_elbow",
    "momentum_bar",
    "retaliation_core",
    "overflow_cannon",
    "rotary_core",
    "skim_pipe",
    "aegis_clamp",
    "rail_cannon",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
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
    {
      turn: 13,
      announcement: "CRUCIBLE FLARE: Frost beam ignites",
      action: { type: "remove_piece", instanceId: "c-frost-cryo" },
    },
    {
      turn: 13,
      announcement: "CRUCIBLE FLARE: Frost beam ignites",
      action: {
        type: "place_piece",
        piece: { instanceId: "c-flare-cannon", defId: "enemy_cannon", x: 2, y: 5, rotation: 0 },
      },
    },
  ],
};

/**
 * 4. THE TWIN FOUNDRY (6×5, central pillars) — the high-output finale.
 * Both boards have pillars at (2,2) & (3,2), splitting them into West & East wings.
 *
 * Rival West wing: pulse core → doubler → Shield Switch module alternating a 4-dmg cannon (S; ticks
 * 4, 8…) and a 4-shield clamp (W; ticks 6, 10, 14…). Armor Block at (1,4).
 * Rival East wing: feeder → doubler → Split Guard module: every 4 is split into a 2-dmg cannon (S)
 * and a 2-shield clamp (W) on the very same tick (ticks 4, 7). Armor Block at (5,4). Turn 6 swaps
 * the feeder for a heavy core: 6 → 3 dmg + 3 shield on ticks 9, 12, 15…
 * Turn 9 "resonance": the west cannon becomes the wing of a rival Resonator, whose core copies every
 * west hit into a second cannon — 4 + 4 dmg on ticks 13, 17, 21…
 *
 * Winning lines need a real engine: a Rail Spur–fed Overclock valve loop that fires two 20-orbs on
 * shield-free odd ticks (Spur Valve), or a Rail Spur lane through a Resonator wing whose copy doubles
 * every 5-orb into twin cannons (Resonance Lance).
 */
export const FOUNDRY: EncounterDefinition = {
  id: "foundry",
  name: "The Twin Foundry",
  subtitle: "Resonate, overclock, overwhelm",
  difficulty: 4,
  description:
    "A twin-winged factory boss. One wing's Shield Switch trades cannon and barrier every orb; the other's Split Guard turns doubled orbs into damage and shield at once — and mid-fight the west wing grows a Resonator that copies every hit. Feed a boosted wing orb and its Resonator copy into twin cannons, or build an Overclock valve loop.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 30,
  enemyMaxHp: 34,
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
    "resonator",
    "momentum_bar",
    "overclock_arm",
    "forge_junction",
    "sync_gate",
    "portal_in",
    "portal_out",
    "skim_dynamo",
    "overflow_cannon",
    "t_regulator",
    "core_elbow",
    "crossover_bridge",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "rail_cannon",
    "rail_cannon",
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
    // Resonance: the west cannon becomes a Resonator wing; its core copies every hit into a twin cannon.
    ...(
      [
        { type: "remove_piece", instanceId: "f-west-cannon" },
        { type: "remove_piece", instanceId: "f-west-bumper" },
        { type: "place_piece", piece: { instanceId: "f-west-resonator", defId: "enemy_resonator", x: 2, y: 3, rotation: 0 } },
        { type: "place_piece", piece: { instanceId: "f-west-cannon-2", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 } },
        { type: "place_piece", piece: { instanceId: "f-core-cannon", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 } },
      ] as const
    ).map((action) => ({ turn: 9, announcement: "FOUNDRY RESONANCE: West wing induction", action })),
  ],
};

/**
 * 5. THE WORKBENCH (7×6, wide open) — sandbox playground for the automation kit.
 * No obstacles, infinite HP on both sides (combat never ends) and 10 mana: build giant spirals, resonators, wormholes and momentum
 * runs without pressure. The player starts with a single primed Pulse Core at (3,5). The tray holds
 * every player piece — classic kit, automation primitives and the welded automation modules (Rail
 * Spur, Tap Dynamo, Forge Junction, Counter Arm, Aegis Converter, Flywheel Base).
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
    "momentum_bar",
    "skim_dynamo",
    "forge_junction",
    "retaliation_elbow",
    "overflow_cannon",
    "flywheel_base",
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
    "siphon",
    "reflector",
    "hijack_cannon",
    "lightning_rod",
    "capacitor",
    "pulse_core",
    "heavy_core",
    "alternator_gate",
    "splitter_wedge",
    "booster_coil",
    "doubler",
    "echo_frame",
    "harmonic_resonator",
    "shuttle_doubler",
    "pingpong_shuttle",
    "fuse_cannon",
    "tuning_fork",
    "core_elbow",
    "cap_elbow",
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

/** The 4 original prototype test levels (preserved in Sandbox/Lab). */
export const LEGACY_TEST_ENCOUNTERS: readonly EncounterDefinition[] = [METRONOME, BRIDGE, CRUCIBLE, FOUNDRY];

/** Backward-compatible alias for the legacy 4 test encounters (used by `encounters.test.ts`). */
export const CAMPAIGN_ENCOUNTERS: readonly EncounterDefinition[] = ENCOUNTERS.filter((e) => !e.isSandbox);

/** Every playable encounter across Campaign arcs, Loop Prototypes, Legacy Test Levels, and Sandbox. */
export const ALL_ENCOUNTERS: readonly EncounterDefinition[] = [
  ...ARC1_ENCOUNTERS,
  ...ARC2_ENCOUNTERS,
  ...ARC3_ENCOUNTERS,
  ...ARC4_ENCOUNTERS,
  ...REFLECTOR_AUDITION_ENCOUNTERS,
  ...PROTOTYPE_ENCOUNTERS,
  ...LEGACY_TEST_ENCOUNTERS,
  WORKBENCH,
];

export const ENCOUNTERS_BY_ID: Readonly<Record<string, EncounterDefinition>> = Object.fromEntries(
  ALL_ENCOUNTERS.map((e) => [e.id, e]),
);

export function getEncounter(id: string): EncounterDefinition {
  const enc = ENCOUNTERS_BY_ID[id];
  if (!enc) throw new Error(`Unknown encounter "${id}"`);
  return enc;
}
