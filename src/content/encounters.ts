import type { EncounterDefinition, PiecePlacementSpec } from "../engine/types";

/*
 * Board sizes vary per encounter (both fighters share the same width × height so columns line up).
 * Enemy on TOP (y=0 back row, y=height-1 front row facing the player, circuits flow S).
 * Player on BOTTOM (y=0 front row facing the enemy, y=height-1 back row, circuits flow N).
 *
 * Anti-cheese rule: every rival damage lane is either fronted by an armor bumper (`enemy_spacer`)
 * or backed up by a second, independent threat — a player cryo rail can disrupt timing, but can
 * never switch the whole rival off.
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

/** The Metronome's tray. */
export const PLAYER_TRAY_DEF_IDS: string[] = [
  "elbow_pipe",
  "elbow_pipe",
  "straight_pipe",
  "alternator_gate",
  "booster_coil",
  "overclock_arm",
  "aegis_clamp",
  "cryo_rail",
  "heavy_core",
];

/**
 * 1. THE METRONOME (5×5, open) — learn to read rhythms.
 * Left rail (x=1): 2 dmg on ticks 1 and 3; the turn-5 overclock swaps its pipe for a doubler,
 * so after a silent tick 5 it deals 4 on every odd tick from 7.
 * Right rail (x=3): a telegraphed 3 → 6 spike on ticks 4, 7, 10… Its front is an armor bumper
 * at (3,4): a cryo rail in column 3 freezes the bumper, never the spike.
 */
export const METRONOME: EncounterDefinition = {
  id: "metronome",
  name: "The Metronome",
  subtitle: "Keep time or lose it",
  difficulty: 1,
  description:
    "A clockwork rival with two steady rails. The left rail pings every other tick; the right rail doubles a heavy orb into a 6-damage spike every 3 ticks behind an armor bumper. Learn the beat, then out-scale it.",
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
    { instanceId: "m-right-emitter", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "m-right-doubler", defId: "enemy_multiplier", x: 3, y: 1, rotation: 0 },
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
      action: {
        type: "place_piece",
        piece: { instanceId: "m-left-doubler", defId: "enemy_multiplier", x: 1, y: 1, rotation: 0 },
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
 * (ticks 5, 8, 11…). The east wing switchgate alternates its feeder between a 2-dmg cannon
 * (ticks 4, 10…) and a +2 boosted 4-shield (ticks 7, 13…). Turn 5 swaps the wing's pipe for a
 * booster, so the wing cannon hits for 4 from tick 10.
 */
export const BRIDGE: EncounterDefinition = {
  id: "bridge",
  name: "The Bridge",
  subtitle: "Two cores, one crossing",
  difficulty: 2,
  description:
    "A wide, shallow arena split by pylons. Your twin cores fire at each other with no cannon in place — bridge the lanes, cross them, and out-pace a capacitor that dumps a 4-damage burst every 3 ticks while its switchgate wing trades blows for shields.",
  boardWidth: 6,
  boardHeight: 4,
  playerMaxHp: 24,
  enemyMaxHp: 26,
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
    "elbow_pipe",
    "elbow_pipe",
    "splitter_wedge",
    "overclock_arm",
    "capacitor",
    "rail_cannon",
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
    // East wing: emitter → switchgate → (S) pipe → cannon | (W) booster → barrier.
    { instanceId: "b-wing-emitter", defId: "enemy_slow_emitter", x: 5, y: 0, rotation: 0 },
    { instanceId: "b-wing-gate", defId: "enemy_alternator", x: 5, y: 1, rotation: 0 },
    { instanceId: "b-wing-pipe", defId: "enemy_conduit", x: 5, y: 2, rotation: 0 },
    { instanceId: "b-wing-cannon", defId: "enemy_cannon", x: 5, y: 3, rotation: 0 },
    // Rotation 1 re-aims N → E inputs / S → W outputs: fed from the gate's West branch.
    { instanceId: "b-wing-booster", defId: "enemy_adder", x: 4, y: 1, rotation: 1 },
    { instanceId: "b-wing-barrier", defId: "enemy_barrier", x: 3, y: 1, rotation: 1 },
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
      action: {
        type: "place_piece",
        piece: { instanceId: "b-wing-booster-2", defId: "enemy_adder", x: 5, y: 2, rotation: 0 },
      },
    },
  ],
};

/**
 * 3. THE CRUCIBLE (4×6, narrow & tall) — fight through control.
 * Player starts with a heavy core already feeding a +2 booster (3 → 5) but no sink.
 * Rival column 0: heavy 3 → 6 cannon on ticks 3, 6, 9, 12, fronted by an armor bumper at (0,5).
 * Rival column 1: a long cryo rail freezing the player's frontmost column-1 tile on ticks 4, 6, 8…
 * Turn 4: a standby emitter swings onto a second, +2-boosted cryo rail aimed down column 2
 * (ticks 5, 7, 9…): its 4-orbs freeze for 2 turns, so the two frost beams alternate ticks.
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
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "straight_pipe",
    "straight_pipe",
    "splitter_wedge",
    "alternator_gate",
    "overclock_arm",
    "rail_cannon",
    "aegis_clamp",
    "cryo_rail",
  ],
  enemyInitialPieces: [
    // Column 0: armored heavy cannon.
    { instanceId: "c-heavy-emitter", defId: "enemy_heavy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "c-heavy-doubler", defId: "enemy_multiplier", x: 0, y: 1, rotation: 0 },
    { instanceId: "c-heavy-cannon", defId: "enemy_cannon", x: 0, y: 2, rotation: 0 },
    { instanceId: "c-heavy-bumper", defId: "enemy_spacer", x: 0, y: 5, rotation: 0 },
    // Column 1: long cryo rail.
    { instanceId: "c-frost-emitter", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "c-frost-pipe-1", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "c-frost-pipe-2", defId: "enemy_conduit", x: 1, y: 2, rotation: 0 },
    { instanceId: "c-frost-cryo", defId: "enemy_cryo", x: 1, y: 3, rotation: 0 },
    // Column 2: standby — aimed West into the frost emitter's closed side, so its orbs spill.
    // Once online, its +2 booster turns every 2-orb into a 4-orb: a boosted 2-turn freeze.
    { instanceId: "c-standby-emitter", defId: "enemy_emitter", x: 2, y: 0, rotation: 1 },
    { instanceId: "c-standby-booster", defId: "enemy_adder", x: 2, y: 1, rotation: 0 },
    { instanceId: "c-standby-cryo", defId: "enemy_cryo", x: 2, y: 2, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 4,
      announcement: "CRYO ARRAY SHIFT: Column C3 targeted",
      action: { type: "rotate_piece", instanceId: "c-standby-emitter", rotation: 0 },
    },
  ],
};

/**
 * 4. THE TWIN FOUNDRY (6×5, central pillars) — a full factory boss.
 * Both boards have pillars at (2,2) & (3,2), splitting them into West & East wings.
 *
 * Rival West wing: emitter → doubler → switchgate alternating a 4-dmg cannon (S) and a 4-shield
 * barrier (W). Armor bumper at (1,4).
 * Rival East wing: feeder → doubler → pipe → splitter: every 4 is split into a 2-dmg cannon (E)
 * and a 2-shield barrier (W) on the very same tick, every 3 ticks. Armor bumper at (4,4). Turn 5
 * swaps the pipe for a +2 booster: 6 → 3 dmg + 3 shield.
 */
export const FOUNDRY: EncounterDefinition = {
  id: "foundry",
  name: "The Twin Foundry",
  subtitle: "Split, switch, scale",
  difficulty: 4,
  description:
    "A twin-winged factory boss. One wing switches between cannon and barrier every orb; the other splits doubled orbs into simultaneous damage and shield. Its armored lanes shrug off cryo — out-engineer it.",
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
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "straight_pipe",
    "crossover_bridge",
    "splitter_wedge",
    "t_regulator",
    "boost_elbow",
    "overclock_arm",
    "capacitor",
    "rail_cannon",
    "rail_cannon",
    "cryo_rail",
    "pulse_core",
  ],
  enemyInitialPieces: [
    // West wing.
    { instanceId: "f-west-emitter", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "f-west-doubler", defId: "enemy_multiplier", x: 1, y: 1, rotation: 0 },
    { instanceId: "f-west-gate", defId: "enemy_alternator", x: 1, y: 2, rotation: 0 },
    { instanceId: "f-west-cannon", defId: "enemy_cannon", x: 1, y: 3, rotation: 0 },
    // Rotation 1 turns the barrier's N input to E: fed by the gate's West branch.
    { instanceId: "f-west-barrier", defId: "enemy_barrier", x: 0, y: 2, rotation: 1 },
    { instanceId: "f-west-bumper", defId: "enemy_spacer", x: 1, y: 4, rotation: 0 },
    // East wing.
    { instanceId: "f-east-emitter", defId: "enemy_slow_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "f-east-doubler", defId: "enemy_multiplier", x: 4, y: 1, rotation: 0 },
    { instanceId: "f-east-pipe", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "f-east-splitter", defId: "enemy_splitter", x: 4, y: 3, rotation: 0 },
    // Rotation 3 turns N inputs to W (cannon, east of the splitter); rotation 1 turns them to E (barrier, west of it).
    { instanceId: "f-east-cannon", defId: "enemy_cannon", x: 5, y: 3, rotation: 3 },
    { instanceId: "f-east-barrier", defId: "enemy_barrier", x: 3, y: 3, rotation: 1 },
    { instanceId: "f-east-bumper", defId: "enemy_spacer", x: 4, y: 4, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 5,
      announcement: "FOUNDRY BOOST: East splitter overfed",
      action: { type: "remove_piece", instanceId: "f-east-pipe" },
    },
    {
      turn: 5,
      announcement: "FOUNDRY BOOST: East splitter overfed",
      action: {
        type: "place_piece",
        piece: { instanceId: "f-east-booster", defId: "enemy_adder", x: 4, y: 2, rotation: 0 },
      },
    },
  ],
};

export const ENCOUNTERS: readonly EncounterDefinition[] = [METRONOME, BRIDGE, CRUCIBLE, FOUNDRY];

export const ENCOUNTERS_BY_ID: Readonly<Record<string, EncounterDefinition>> = Object.fromEntries(
  ENCOUNTERS.map((e) => [e.id, e]),
);

export function getEncounter(id: string): EncounterDefinition {
  const enc = ENCOUNTERS_BY_ID[id];
  if (!enc) throw new Error(`Unknown encounter "${id}"`);
  return enc;
}
