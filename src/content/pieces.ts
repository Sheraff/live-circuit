import { ports, rotateCellDef } from "../engine/geometry";
import type { PieceCellDef, PieceDefinition, PieceDefs, Rotation } from "../engine/types";

/*
 * Orientation reminder: player circuits flow NORTH (toward the enemy, front row y=0),
 * enemy circuits flow SOUTH (toward the player, front row y=height-1). Every piece is
 * authored in its rotation-0 frame; rotations re-aim it.
 *
 * One vocabulary: a piece that does the same job on both boards carries the exact same
 * `name` and `shortLabel`. Rival hardware is built from the very same physical modules,
 * pre-rotated (usually 180°) so it flows South.
 */

// ---------------------------------------------------------------------------
// Player kit — single tiles
// ---------------------------------------------------------------------------

const pulseCore: PieceDefinition = {
  id: "pulse_core",
  name: "Pulse Core",
  shortLabel: "PLS",
  description: "Producer. Emits a 2-orb northward every 2 ticks.",
  cost: 2,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "producer",
      ports: ports({ N: "output" }),
      producer: { cadence: 2, value: 2, initialCountdown: 2 },
    },
  ],
};

const heavyCore: PieceDefinition = {
  id: "heavy_core",
  name: "Heavy Core",
  shortLabel: "HVY",
  description: "Producer. Emits a 3-orb northward every 3 ticks.",
  cost: 2,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "producer",
      ports: ports({ N: "output" }),
      producer: { cadence: 3, value: 3, initialCountdown: 3 },
    },
  ],
};

const straightPipe: PieceDefinition = {
  id: "straight_pipe",
  name: "Straight Pipe",
  shortLabel: "PIPE",
  description: "Conduit. Carries an orb straight through (S → N).",
  cost: 1,
  owner: "both",
  cells: [{ dx: 0, dy: 0, kind: "conduit", ports: ports({ S: "input", N: "output" }) }],
};

const elbowPipe: PieceDefinition = {
  id: "elbow_pipe",
  name: "Elbow Pipe",
  shortLabel: "ELB",
  description: "Conduit. Turns an orb 90° (S → E). Rotate to steer.",
  cost: 1,
  owner: "both",
  cells: [{ dx: 0, dy: 0, kind: "conduit", ports: ports({ S: "input", E: "output" }) }],
};

const capacitor: PieceDefinition = {
  id: "capacitor",
  name: "Capacitor",
  shortLabel: "CAP",
  description:
    "Accumulator (in S & W, out N). First orb lights a 3-tick fuse; releases everything banked north as one blast on the 3rd tick.",
  cost: 2,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "accumulator",
      ports: ports({ S: "input", W: "input", N: "output" }),
      accumulator: { releaseEvery: 3 },
    },
  ],
};

const railCannon: PieceDefinition = {
  id: "rail_cannon",
  name: "Rail Cannon",
  shortLabel: "DMG",
  description: "Damage sink. Deals the orb's value to rival HP from any column (shields absorb first).",
  cost: 2,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "damage_sink", ports: ports({ S: "input" }) }],
};

const aegisClamp: PieceDefinition = {
  id: "aegis_clamp",
  name: "Aegis Clamp",
  shortLabel: "SHD",
  description: "Shield sink. Converts the orb into shield for this tick only.",
  cost: 2,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "shield_sink", ports: ports({ S: "input" }) }],
};

const cryoRail: PieceDefinition = {
  id: "cryo_rail",
  name: "Cryo Rail",
  shortLabel: "SLW",
  description:
    "Slow sink — piercing Cryo beam. Freezes EVERY rival tile in this column, from their front edge to the back (1 tick, or 2 ticks at value ≥ 4). Only an Armor tile stops the beam: it freezes, and shields every tile behind it.",
  cost: 2,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "slow_sink",
      ports: ports({ S: "input" }),
      slowSink: { baseFreezeTurns: 1, boostedThreshold: 4, boostedFreezeTurns: 2 },
    },
  ],
};

const siphon: PieceDefinition = {
  id: "siphon",
  name: "Siphon",
  shortLabel: "SPH",
  description:
    "Siphon sink (in S, out E). Fires a beam up its column that steals the first resting rival orb whole (never Capacitor storage) and drops it here to exit East next tick. Stopped by Armor; bounced back by a Reflector.",
  cost: 3,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "siphon_sink", ports: ports({ S: "input", E: "output" }) }],
};

const reflector: PieceDefinition = {
  id: "reflector",
  name: "Reflector",
  shortLabel: "RFL",
  description:
    "Optical mirror (out E). Bounces incoming Cryo and Siphon beams straight back up their column (one bounce max, never freezes). Reflected Siphon beams steal from the attacker and deliver the orb here to exit East next tick.",
  cost: 3,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "reflector", ports: ports({ E: "output" }) }],
};

const alternatorGate: PieceDefinition = {
  id: "alternator_gate",
  name: "Alternator Gate",
  shortLabel: "ALT",
  description:
    "Switchgate (in S). Sends each orb out ONE output, then flips: North, East, North, East… The switch position survives rotation and resets when moved.",
  cost: 2,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "alternator",
      ports: ports({ S: "input", N: "output", E: "output" }),
      alternator: { outputs: ["N", "E"] },
    },
  ],
};

const splitterWedge: PieceDefinition = {
  id: "splitter_wedge",
  name: "Splitter",
  shortLabel: "SPL",
  description:
    "Splitter (in S). Symmetric round-up split: every orb of value v sends ⌈v/2⌉ out BOTH West and East on the same tick (4 → 2 & 2, 3 → 2 & 2, 1 → 1 & 1).",
  cost: 2,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "splitter",
      ports: ports({ S: "input", W: "output", E: "output" }),
      splitter: { outputs: ["W", "E"] },
    },
  ],
};

const crossoverBridge: PieceDefinition = {
  id: "crossover_bridge",
  name: "Crossover",
  shortLabel: "XOV",
  description:
    "Two independent conduits on one tile: S → N and W → E. Orbs on different lanes pass straight through each other without clashing.",
  cost: 1,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "crossover",
      ports: ports({ S: "input", N: "output", W: "input", E: "output" }),
      crossover: { laneA: { in: "S", out: "N" }, laneB: { in: "W", out: "E" } },
    },
  ],
};

const boosterCoil: PieceDefinition = {
  id: "booster_coil",
  name: "Booster Coil",
  shortLabel: "+2",
  description: "Adder (S → N). Adds +2 to every orb passing through.",
  cost: 2,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "adder", ports: ports({ S: "input", N: "output" }), adder: { delta: 2 } }],
};

const doubler: PieceDefinition = {
  id: "doubler",
  name: "Doubler",
  shortLabel: "2×",
  description: "1-tile multiplier (S → N). Doubles every orb passing through with no ceiling.",
  cost: 3,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "multiplier",
      ports: ports({ S: "input", N: "output" }),
      multiplier: { factor: 2 },
    },
  ],
};

const echoFrame: PieceDefinition = {
  id: "echo_frame",
  name: "Echo Frame",
  shortLabel: "FRM",
  description:
    "3-tile wrapping bracket: occupies entry (+IN, S → N) and exit (⟲×2, S → N) caps with an open 1-tile socket in the middle. Orbs leaving the socket hop back to +IN once so the slotted tile runs twice, then exit on pass 2. If a returning echo meets a fresh arrival at +IN, they merge (sum of values) instead of clashing!",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "wrapper_in", ports: ports({ S: "input", N: "output" }) },
    { dx: 0, dy: -2, kind: "wrapper_out", ports: ports({ S: "input", N: "output" }) },
  ],
};

const harmonicResonator: PieceDefinition = {
  id: "harmonic_resonator",
  name: "Harmonic Resonator",
  shortLabel: "HRM",
  description:
    "2-tile paired transformer (two parallel S → N lanes). Whenever equal-value orbs arrive on both tiles on the same tick, BOTH orbs double.",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "harmonic", ports: ports({ S: "input", N: "output" }) },
    { dx: 1, dy: 0, kind: "harmonic", ports: ports({ S: "input", N: "output" }) },
  ],
};

const shuttleDoubler: PieceDefinition = {
  id: "shuttle_doubler",
  name: "Shuttle 2×",
  shortLabel: "2×⇄",
  description:
    "2-tile sliding doubler (two parallel S → N tracks). The emerald 2× head sits on one track, doubles the orb crossing it, and physically slides onto the other track. Alternate both tracks (with a loop, Alternator, or Skim Pipe) to keep doubling!",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "shuttle_doubler", ports: ports({ S: "input", N: "output" }), multiplier: { factor: 2 } },
    { dx: 1, dy: 0, kind: "shuttle_doubler", ports: ports({ S: "input", N: "output" }), multiplier: { factor: 2 } },
  ],
};

// ---------------------------------------------------------------------------
// Player kit — multi-tile modules
// ---------------------------------------------------------------------------

/**
 * 3-tile L-piece. The multiplier accepts orbs from W (main feed) and S (loop return).
 *
 * Valve loop: drop the arm at rotation 3 (one Q) on the end of a lane — the multiplier takes the
 * lane from S and fires N into the arm's own elbow, which turns E. Two Elbow Pipes on its east side
 * (rot 1 above, rot 2 below) close a tight 2×2 loop back into the multiplier's E input: every lap
 * doubles the orb (2 → 4 → 8 → 16 → 32 → 64…) with no ceiling. Rotate an elbow mid-flight to open the
 * valve toward a sink. Watch out for feed clashes: a new lane orb entering the multiplier on the
 * same tick as the looping orb cancels both.
 */
const overclockArm: PieceDefinition = {
  id: "overclock_arm",
  name: "Overclock Arm",
  shortLabel: "OVR",
  description:
    "L-piece: a 2× multiplier (in W/S → out E) feeding an elbow conduit (W → S), with an Armor counterweight that stops piercing Cryo beams, shielding the tiles behind it. Tip: rotate once CCW (Q) onto a lane and add two elbows to form a 2×2 doubling loop — no ceiling, so let it spin for a mega combo, but beware feed clashes.",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "multiplier", ports: ports({ W: "input", S: "input", E: "output" }), multiplier: { factor: 2 } },
    { dx: 1, dy: 0, kind: "conduit", ports: ports({ W: "input", S: "output" }) },
    { dx: 0, dy: -1, kind: "spacer", ports: ports() },
  ],
};

const tRegulator: PieceDefinition = {
  id: "t_regulator",
  name: "Shield Switch",
  shortLabel: "S-SW",
  description:
    "2-tile bar: an Alternator Gate (in S → N / E) welded to an Aegis Clamp on its East branch. Every second orb automatically becomes shield.",
  cost: 3,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "alternator",
      ports: ports({ S: "input", N: "output", E: "output" }),
      alternator: { outputs: ["N", "E"] },
    },
    { dx: 1, dy: 0, kind: "shield_sink", ports: ports({ W: "input" }) },
  ],
};

const boostElbow: PieceDefinition = {
  id: "boost_elbow",
  name: "Boost Elbow",
  shortLabel: "B-ELB",
  description: "2-tile S-bend: a +2 Booster Coil (S → E) feeding a conduit (W → N). Shifts a lane one column east and adds 2.",
  cost: 2,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "adder", ports: ports({ S: "input", E: "output" }), adder: { delta: 2 } },
    { dx: 1, dy: 0, kind: "conduit", ports: ports({ W: "input", N: "output" }) },
  ],
};

const boostCannon: PieceDefinition = {
  id: "boost_cannon",
  name: "Boost Cannon",
  shortLabel: "B-DMG",
  description: "2-tile bar: a +2 Booster Coil (S → N) welded straight into a Rail Cannon. Every orb hits for 2 more.",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "adder", ports: ports({ S: "input", N: "output" }), adder: { delta: 2 } },
    { dx: 0, dy: -1, kind: "damage_sink", ports: ports({ S: "input" }) },
  ],
};

const splitGuard: PieceDefinition = {
  id: "split_guard",
  name: "Split Guard",
  shortLabel: "S-GRD",
  description:
    "2-tile bar: a Splitter (in S) sends ⌈v/2⌉ out BOTH North and East (into a welded Aegis Clamp) — 4 → 2 & 2, 3 → 2 & 2, 1 → 1 & 1. Every orb shields you AND keeps moving.",
  cost: 3,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "splitter",
      ports: ports({ S: "input", N: "output", E: "output" }),
      splitter: { outputs: ["N", "E"] },
    },
    { dx: 1, dy: 0, kind: "shield_sink", ports: ports({ W: "input" }) },
  ],
};

const coreElbow: PieceDefinition = {
  id: "core_elbow",
  name: "Corner Core",
  shortLabel: "C-PLS",
  description: "2-tile bar: a Pulse Core (2 every 2 ticks, out E) feeding an Elbow Pipe (W → N). A ready-made offset core.",
  cost: 2,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "producer",
      ports: ports({ E: "output" }),
      producer: { cadence: 2, value: 2, initialCountdown: 2 },
    },
    { dx: 1, dy: 0, kind: "conduit", ports: ports({ W: "input", N: "output" }) },
  ],
};

const capElbow: PieceDefinition = {
  id: "cap_elbow",
  name: "Banked Elbow",
  shortLabel: "B-CAP",
  description:
    "2-tile bar: a Capacitor (in S & W; first orb lights a 3-tick fuse and releases everything banked east on the 3rd tick) feeding an Elbow Pipe (W → N). A compact accumulator bend.",
  cost: 3,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "accumulator",
      ports: ports({ S: "input", W: "input", E: "output" }),
      accumulator: { releaseEvery: 3 },
    },
    { dx: 1, dy: 0, kind: "conduit", ports: ports({ W: "input", N: "output" }) },
  ],
};

// ---------------------------------------------------------------------------
// Automation kit — Rube Goldberg primitives
// ---------------------------------------------------------------------------

const armorBlock: PieceDefinition = {
  id: "armor_block",
  name: "Armor Block",
  shortLabel: "BLK",
  description:
    "Armor plate. Physically stops piercing Cryo beams: it freezes in their place, shielding every tile behind it in its column. Also fills gaps.",
  cost: 1,
  owner: "both",
  cells: [{ dx: 0, dy: 0, kind: "spacer", ports: ports() }],
};

const combiner: PieceDefinition = {
  id: "combiner",
  name: "Combiner",
  shortLabel: "CMB",
  description: "Summing junction (S & E → N). Orbs arriving on the same tick merge into one orb worth their sum instead of clashing.",
  cost: 2,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "combiner", ports: ports({ S: "input", E: "input", N: "output" }) }],
};

const dynamo: PieceDefinition = {
  id: "mana_sink",
  name: "Dynamo",
  shortLabel: "MNA",
  description: "Mana sink (in S). Consumes any orb and banks +1 mana for your next turn (it can exceed your cap).",
  cost: 2,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "mana_sink", ports: ports({ S: "input" }), manaSink: { manaGain: 1 } }],
};

const syncGate: PieceDefinition = {
  id: "sync_gate",
  name: "Sync Gate",
  shortLabel: "SNC",
  description:
    "2-tile latch (both S → N). Each gate holds its orb until BOTH gates are loaded, then fires them together. A second orb into a waiting gate clashes.",
  cost: 2,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "sync_gate", ports: ports({ S: "input", N: "output" }) },
    { dx: 1, dy: 0, kind: "sync_gate", ports: ports({ S: "input", N: "output" }) },
  ],
};

const resonator: PieceDefinition = {
  id: "resonator",
  name: "Resonator",
  shortLabel: "RES",
  description:
    "3-tile bar: two conduit wings (S → N) flank an inductive core (out N). Whenever orbs pass the wings, the core emits a fresh orb worth their sum — the wing orbs travel on untouched.",
  cost: 4,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "resonator", ports: ports({ N: "output" }), resonator: { wingCellIndices: [1, 2] } },
    { dx: -1, dy: 0, kind: "conduit", ports: ports({ S: "input", N: "output" }) },
    { dx: 1, dy: 0, kind: "conduit", ports: ports({ S: "input", N: "output" }) },
  ],
};

const retaliationCore: PieceDefinition = {
  id: "retaliation_core",
  name: "Retaliation Core",
  shortLabel: "RET",
  description: "Reactive producer (out N). Each tick you lose HP, emits an orb worth the HP you just lost.",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "reactive_producer", ports: ports({ N: "output" }), reactiveProducer: { trigger: "damage_taken" } },
  ],
};

const overflowCore: PieceDefinition = {
  id: "overflow_core",
  name: "Overflow Core",
  shortLabel: "OVF",
  description: "Reactive producer (out N). Each tick, emits an orb worth the shield you raised but never had to use.",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "reactive_producer", ports: ports({ N: "output" }), reactiveProducer: { trigger: "shield_wasted" } },
  ],
};

const skimPipe: PieceDefinition = {
  id: "skim_pipe",
  name: "Skim Pipe",
  shortLabel: "SKM",
  description: "Tap (in S). Peels a 1-orb off every orb v ≥ 2 out East and sends v − 1 on North. A 1-orb passes North whole.",
  cost: 2,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "skimmer",
      ports: ports({ S: "input", N: "output", E: "output" }),
      skimmer: { primaryDir: "N", skimDir: "E", skimAmount: 1 },
    },
  ],
};

const portalIn: PieceDefinition = {
  id: "portal_in",
  name: "Portal In",
  shortLabel: "P-IN",
  description: "Wormhole entrance (in S). Warps every orb straight into your Portal Out, anywhere on the board. No exit: the orb is lost.",
  cost: 1,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "portal_in", ports: ports({ S: "input" }), portal: { channel: 0 } }],
};

const portalOut: PieceDefinition = {
  id: "portal_out",
  name: "Portal Out",
  shortLabel: "P-OUT",
  description: "Wormhole exit (out N). Warped orbs appear here and leave North on the next tick. Two warps at once clash.",
  cost: 1,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "portal_out", ports: ports({ N: "output" }), portal: { channel: 0 } }],
};

const rotaryCore: PieceDefinition = {
  id: "rotary_core",
  name: "Rotary Core",
  shortLabel: "ROT",
  description: "Producer + switch. Emits a 2-orb every 2 ticks, alternating its output: North, East, North, East…",
  cost: 3,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "rotary_producer",
      ports: ports({ N: "output", E: "output" }),
      producer: { cadence: 2, value: 2, initialCountdown: 2 },
      alternator: { outputs: ["N", "E"] },
    },
  ],
};

const momentumRail: PieceDefinition = {
  id: "momentum_straight",
  name: "Momentum Rail",
  shortLabel: "MOM",
  description:
    "Accelerating conduit (S → N). Adds +1 momentum and boosts the orb by its momentum (+1, +2, +3…). Any non-momentum tile ticks momentum down by 1; merges reset it to 0.",
  cost: 1,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "momentum", ports: ports({ S: "input", N: "output" }) }],
};

const momentumBend: PieceDefinition = {
  id: "momentum_elbow",
  name: "Momentum Bend",
  shortLabel: "MBN",
  description:
    "Accelerating elbow (S → E). Adds +1 momentum around corners (+1, +2, +3…). Any non-momentum tile ticks momentum down by 1; merges reset it to 0.",
  cost: 1,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "momentum", ports: ports({ S: "input", E: "output" }) }],
};

// ---------------------------------------------------------------------------
// Automation kit — welded multi-tile modules
// ---------------------------------------------------------------------------

/** Two welded Momentum Rails: an instant +1, +2 (+3 total) strip that keeps the streak alive. */
const railSpur: PieceDefinition = {
  id: "momentum_bar",
  name: "Rail Spur",
  shortLabel: "SPUR",
  description:
    "2-tile bar: two welded Momentum Rails (S → N). Adds +1 then +2 (+3 total: 2 → 5) and hands its momentum on (non-momentum tiles tick it down by 1).",
  cost: 2,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "momentum", ports: ports({ S: "input", N: "output" }) },
    { dx: 0, dy: -1, kind: "momentum", ports: ports({ S: "input", N: "output" }) },
  ],
};

/** A Skim Pipe welded into a Dynamo: every orb ≥ 2 pays a 1-mana toll and marches on as `v − 1`. */
const tapDynamo: PieceDefinition = {
  id: "skim_dynamo",
  name: "Tap Dynamo",
  shortLabel: "T-DYN",
  description:
    "2-tile bar: a Skim Pipe (S → N) peels 1 off every orb ≥ 2 into a welded Dynamo on its East side (+1 mana next turn) while v − 1 marches on North.",
  cost: 3,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "skimmer",
      ports: ports({ S: "input", N: "output", E: "output" }),
      skimmer: { primaryDir: "N", skimDir: "E", skimAmount: 1 },
    },
    { dx: 1, dy: 0, kind: "mana_sink", ports: ports({ W: "input" }), manaSink: { manaGain: 1 } },
  ],
};

/** A Combiner welded into a +2 Booster Coil: merge two simultaneous lanes, then boost the fused orb. */
const forgeJunction: PieceDefinition = {
  id: "forge_junction",
  name: "Forge Junction",
  shortLabel: "FORGE",
  description:
    "2-tile bar: a Combiner (S & E → N) welded into a +2 Booster Coil (S → N). Orbs arriving together fuse into their sum, then gain +2.",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "combiner", ports: ports({ S: "input", E: "input", N: "output" }) },
    { dx: 0, dy: -1, kind: "adder", ports: ports({ S: "input", N: "output" }), adder: { delta: 2 } },
  ],
};

/** A Retaliation Core welded into a Momentum Bend: every HP you lose comes back +1 and streaking. */
const counterArm: PieceDefinition = {
  id: "retaliation_elbow",
  name: "Counter Arm",
  shortLabel: "C-ARM",
  description:
    "2-tile bar: a Retaliation Core (out E) welded into a Momentum Bend (W → N). Each tick you lose HP it fires an orb worth that HP, +1 — and the streak chains into further Momentum tiles.",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "reactive_producer", ports: ports({ E: "output" }), reactiveProducer: { trigger: "damage_taken" } },
    { dx: 1, dy: 0, kind: "momentum", ports: ports({ W: "input", N: "output" }) },
  ],
};

/** An Overflow Core welded straight into a Rail Cannon: every unused shield point fires back next tick. */
const aegisConverter: PieceDefinition = {
  id: "overflow_cannon",
  name: "Aegis Converter",
  shortLabel: "A-CNV",
  description:
    "2-tile bar: an Overflow Core (out N) welded into a Rail Cannon. Each tick, the shield you raised but never had to use becomes an orb that hits the rival on the next tick.",
  cost: 4,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "reactive_producer", ports: ports({ N: "output" }), reactiveProducer: { trigger: "shield_wasted" } },
    { dx: 0, dy: -1, kind: "damage_sink", ports: ports({ S: "input" }) },
  ],
};

/**
 * Flywheel Base: the floor of a 2×2 reactor. A Combiner (S & E → N) welded to a 180°-rotated
 * Splitter (in N → out W & E). The splitter's West half feeds back into the combiner's East input.
 *
 * - Runaway Reactor: drop a default Overclock Arm directly above — its multiplier (S in) sits over
 *   the combiner (N out), its elbow (S out) over the splitter (N in). `(0, 1)` stays open for a core
 *   feeding the combiner, `(2, 0)` for the cannon exit on the splitter's East branch.
 * - Gear Ratio: two Momentum Bends above (rot 0 over the combiner, rot 1 over the splitter) close a
 *   2×2 Momentum ring.
 */
const flywheelBase: PieceDefinition = {
  id: "flywheel_base",
  name: "Flywheel Base",
  shortLabel: "FWB",
  description:
    "2-tile bar: a Combiner (S & E → N) welded to a reversed Splitter (in N → ⌈v/2⌉ out BOTH West, back into the Combiner, and East). Cap it with an Overclock Arm or two Momentum Bends to close a 2×2 reactor loop that bleeds half its charge out East every lap.",
  cost: 3,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "combiner", ports: ports({ S: "input", E: "input", N: "output" }) },
    {
      dx: 1,
      dy: 0,
      kind: "splitter",
      ports: ports({ N: "input", W: "output", E: "output" }),
      splitter: { outputs: ["W", "E"] },
    },
  ],
};

/**
 * Ping-Pong Shuttle: 2×2 welded Arc 2 boss module.
 * A Skim Pipe (0,1) + conduit elbow (1,1) welded straight into a Shuttle 2× (0,0)-(1,0).
 * One feed splits into `v−1` on track 0 and `1` one tick later on track 1, so the 2× head
 * ping-pongs automatically and doubles BOTH lanes (`2(v−1)` North on col 0, `2` North on col 1).
 *
 * IMPORTANT: the two `shuttle_doubler` cells MUST remain indices 0 and 1 because `simulation.ts`
 * reads the active lane from `cellStates[0].altIndex` and compares `cellIndex === activeLane`.
 */
const pingpongShuttle: PieceDefinition = {
  id: "pingpong_shuttle",
  name: "Ping-Pong Shuttle",
  shortLabel: "PP-2×",
  description:
    "2×2 module: a Skim Pipe + elbow welded into a Shuttle 2×. Feed the bottom-left inlet (S) — every orb v ≥ 2 splits into a doubled main orb (2(v−1)) on the left outlet and a doubled 2-orb one tick later on the right.",
  cost: 4,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "shuttle_doubler", ports: ports({ S: "input", N: "output" }), multiplier: { factor: 2 } },
    { dx: 1, dy: 0, kind: "shuttle_doubler", ports: ports({ S: "input", N: "output" }), multiplier: { factor: 2 } },
    {
      dx: 0,
      dy: 1,
      kind: "skimmer",
      ports: ports({ S: "input", N: "output", E: "output" }),
      skimmer: { primaryDir: "N", skimDir: "E", skimAmount: 1 },
    },
    { dx: 1, dy: 1, kind: "conduit", ports: ports({ W: "input", N: "output" }) },
  ],
};

/**
 * Fuse Cannon: 2-tile Arc 3 mid-arc weld.
 * A Capacitor (in S & W, out N) welded straight into a Rail Cannon: any two lanes bank into one
 * timed volley blast.
 */
const fuseCannon: PieceDefinition = {
  id: "fuse_cannon",
  name: "Fuse Cannon",
  shortLabel: "F-DMG",
  description:
    "2-tile bar: a Capacitor (in S & W; first orb lights a 3-tick fuse and releases everything banked north on the 3rd tick) welded straight into a Rail Cannon.",
  cost: 3,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "accumulator",
      ports: ports({ S: "input", W: "input", N: "output" }),
      accumulator: { releaseEvery: 3 },
    },
    { dx: 0, dy: -1, kind: "damage_sink", ports: ports({ S: "input" }) },
  ],
};

/**
 * Tuning Fork: 5-cell U-shaped Arc 3 boss weld.
 * Top row: Resonator (core at (0,0) flanked by conduit wings at (-1,0) and (1,0)).
 * Bottom row: two welded Sync Gate tines at (-1,1) and (1,1), leaving (0,1) open.
 *
 * IMPORTANT: the `resonator` core MUST remain cell index 0, with wings at indices 1 and 2.
 */
const tuningFork: PieceDefinition = {
  id: "tuning_fork",
  name: "Tuning Fork",
  shortLabel: "FORK",
  description:
    "5-tile U-weld: two Sync Gate tines (S → N) welded beneath a Resonator's wings. The tines latch until both are loaded, then fire together through the wings so the core rings their sum — releasing a | a+b | b north on one tick.",
  cost: 5,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "resonator", ports: ports({ N: "output" }), resonator: { wingCellIndices: [1, 2] } },
    { dx: -1, dy: 0, kind: "conduit", ports: ports({ S: "input", N: "output" }) },
    { dx: 1, dy: 0, kind: "conduit", ports: ports({ S: "input", N: "output" }) },
    { dx: -1, dy: 1, kind: "sync_gate", ports: ports({ S: "input", N: "output" }) },
    { dx: 1, dy: 1, kind: "sync_gate", ports: ports({ S: "input", N: "output" }) },
  ],
};

/**
 * Hijack Cannon: 2-tile Arc 4 weld.
 * A Siphon (in S, out E) welded side-by-side to a Rail Cannon (in W): stolen orbs load straight
 * into the welded cannon and fire back on the very next tick.
 */
const hijackCannon: PieceDefinition = {
  id: "hijack_cannon",
  name: "Hijack Cannon",
  shortLabel: "H-SPH",
  description:
    "2-tile bar: a Siphon (in S, out E) welded side-by-side to a Rail Cannon. Steals the first resting rival orb whole and fires it next tick.",
  cost: 4,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "siphon_sink", ports: ports({ S: "input", E: "output" }) },
    { dx: 1, dy: 0, kind: "damage_sink", ports: ports({ W: "input" }) },
  ],
};

/**
 * Lightning Rod: 2-tile Arc 4 weld.
 * A Retaliation Core (out N) welded directly beneath a Cryo Rail (in S): every unblocked HP loss
 * emits a retaliation orb that fires a piercing Cryo beam up its column next tick (2-tick freeze at ≥ 4 HP lost).
 */
const lightningRod: PieceDefinition = {
  id: "lightning_rod",
  name: "Lightning Rod",
  shortLabel: "L-ROD",
  description:
    "2-tile bar: a Retaliation Core (out N) welded straight beneath a Cryo Rail. Every tick you lose HP, it fires a piercing Cryo beam up its column next tick (2-tick freeze at 4+ HP lost).",
  cost: 4,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "slow_sink",
      ports: ports({ S: "input" }),
      slowSink: { baseFreezeTurns: 1, boostedThreshold: 4, boostedFreezeTurns: 2 },
    },
    {
      dx: 0,
      dy: 1,
      kind: "reactive_producer",
      ports: ports({ N: "output" }),
      reactiveProducer: { trigger: "damage_taken" },
    },
  ],
};

// ---------------------------------------------------------------------------
// Rival kit (authored flowing SOUTH)
// ---------------------------------------------------------------------------

/**
 * Builds the rival twin of a player module: same name, label and cells, re-authored in a frame
 * rotated `rotation` quarter turns clockwise (180° by default, so a North-flowing module flows
 * South). `patchCell` can tweak per-cell tuning (e.g. a rival producer firing on tick 1).
 */
function rivalTwin(
  base: PieceDefinition,
  id: string,
  description: string,
  rotation: Rotation = 2,
  patchCell?: (cell: PieceCellDef) => PieceCellDef,
): PieceDefinition {
  return {
    id,
    name: base.name,
    shortLabel: base.shortLabel,
    description,
    cost: 0,
    owner: "enemy",
    cells: base.cells.map((c) => {
      const rotated = rotateCellDef(c, rotation);
      return patchCell ? patchCell(rotated) : rotated;
    }),
  };
}

/** Rival producers fire on their very first tick (no warm-up countdown). */
const firesImmediately = (cell: PieceCellDef): PieceCellDef =>
  cell.producer ? { ...cell, producer: { cadence: cell.producer.cadence, value: cell.producer.value } } : cell;

const enemyEmitter = rivalTwin(pulseCore, "enemy_emitter", "Rival producer: 2 every 2 ticks (out S).", 2, firesImmediately);
const enemyHeavyEmitter = rivalTwin(heavyCore, "enemy_heavy_emitter", "Rival producer: 3 every 3 ticks (out S).", 2, firesImmediately);

const enemySlowEmitter: PieceDefinition = {
  id: "enemy_slow_emitter",
  name: "Feeder Core",
  shortLabel: "FED",
  description: "Rival producer: 2 every 3 ticks (out S).",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "producer", ports: ports({ S: "output" }), producer: { cadence: 3, value: 2 } }],
};

const enemyConduit = rivalTwin(straightPipe, "enemy_conduit", "Rival conduit (N → S).");
const enemyElbow = rivalTwin(elbowPipe, "enemy_elbow", "Rival conduit turning 90° (N → W).");
const enemyCannon = rivalTwin(railCannon, "enemy_cannon", "Rival damage sink (in N): hits your HP.");
const enemyBarrier = rivalTwin(aegisClamp, "enemy_barrier", "Rival shield sink (in N): shields the rival for one tick.");
const enemyCryo = rivalTwin(cryoRail, "enemy_cryo", "Rival slow sink (in N) — piercing Cryo beam. Freezes EVERY player tile in its column, from your front edge to the back (1 tick, or 2 ticks at value ≥ 4). Only an Armor tile stops the beam, shielding every tile behind it.");
const enemyAlternator = rivalTwin(
  alternatorGate,
  "enemy_alternator",
  "Rival switchgate (in N): alternates every orb between South and West.",
);
const enemySplitter = rivalTwin(splitterWedge, "enemy_splitter", "Rival splitter (in N): symmetric round-up split, ⌈v/2⌉ out BOTH East and West (4 → 2 & 2, 3 → 2 & 2, 1 → 1 & 1).");
const enemyAdder = rivalTwin(boosterCoil, "enemy_adder", "Rival adder (N → S): +2 to every orb.");
const enemyCrossover = rivalTwin(
  crossoverBridge,
  "enemy_crossover",
  "Rival crossover: N → S and E → W lanes that never clash with each other.",
);

const enemyAccumulator: PieceDefinition = {
  id: "enemy_accumulator",
  name: "Capacitor",
  shortLabel: "CAP",
  description:
    "Rival accumulator (in W & E, out S). First orb lights a 3-tick fuse; releases everything banked south as one blast on the 3rd tick.",
  cost: 0,
  owner: "enemy",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "accumulator",
      ports: ports({ W: "input", E: "input", S: "output" }),
      accumulator: { releaseEvery: 3 },
    },
  ],
};

const enemyMultiplier: PieceDefinition = {
  id: "enemy_multiplier",
  name: "Doubler",
  shortLabel: "2×",
  description: "Rival 2× multiplier (N → S).",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "multiplier", ports: ports({ N: "input", S: "output" }), multiplier: { factor: 2 } }],
};

const enemySpacer: PieceDefinition = {
  id: "enemy_spacer",
  name: "Armor Block",
  shortLabel: "BLK",
  description:
    "Rival Armor plate. Physically stops piercing Cryo beams: it freezes in their place, shielding every rival tile behind it in its column.",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "spacer", ports: ports() }],
};

// Rival multi-tile modules — the same physical hardware as the player's.

const enemyBoostCannon = rivalTwin(
  boostCannon,
  "enemy_boost_cannon",
  "Rival 2-tile bar: a +2 Booster Coil (N → S) welded into a Rail Cannon. Every orb hits you for 2 more.",
);

const enemySplitGuard = rivalTwin(
  splitGuard,
  "enemy_split_guard",
  "Rival 2-tile bar: a Splitter (in N) sends ⌈v/2⌉ out BOTH South and West (into a welded Aegis Clamp) — 4 → 2 & 2, 3 → 2 & 2, 1 → 1 & 1.",
);

const enemyShieldSwitch = rivalTwin(
  tRegulator,
  "enemy_t_shield",
  "Rival 2-tile bar: an Alternator Gate (in N → S / W) welded to an Aegis Clamp on its West branch. Every second orb shields the rival.",
);

/** The player's Overclock Arm turned one quarter clockwise: 2× (in N/W → out S) into an elbow (N → W), spacer to the East. */
const enemyOverclockArm = rivalTwin(
  overclockArm,
  "enemy_overclock_arm",
  "Rival L-piece: a 2× multiplier (in N/W → out S) feeding an elbow conduit (N → W), with an Armor counterweight on its East flank that stops piercing Cryo beams, shielding the tiles behind it.",
  1,
);

const enemyBoostCryo: PieceDefinition = {
  id: "enemy_boost_cryo",
  name: "Boost Cryo",
  shortLabel: "B-SLW",
  description: "Rival 2-tile bar: a +2 Booster Coil (N → S) welded into a Cryo Rail. Every 2-orb lands as a 4: a 2-tick freeze.",
  cost: 0,
  owner: "enemy",
  cells: [
    { dx: 0, dy: 0, kind: "adder", ports: ports({ N: "input", S: "output" }), adder: { delta: 2 } },
    {
      dx: 0,
      dy: 1,
      kind: "slow_sink",
      ports: ports({ N: "input" }),
      slowSink: { baseFreezeTurns: 1, boostedThreshold: 4, boostedFreezeTurns: 2 },
    },
  ],
};

const enemyCoreDoubler: PieceDefinition = {
  id: "enemy_core_doubler",
  name: "Core Doubler",
  shortLabel: "H-2×",
  description: "Rival 2-tile bar: a Heavy Core (3 every 3 ticks, out S) welded onto a 2× Doubler. Spits a 6-orb every 3 ticks.",
  cost: 0,
  owner: "enemy",
  cells: [
    { dx: 0, dy: 0, kind: "producer", ports: ports({ S: "output" }), producer: { cadence: 3, value: 3 } },
    { dx: 0, dy: 1, kind: "multiplier", ports: ports({ N: "input", S: "output" }), multiplier: { factor: 2 } },
  ],
};

/** The player's Rail Spur flowing South: +1 then +2 on every orb. */
const enemyRailSpur = rivalTwin(
  railSpur,
  "enemy_rail_spur",
  "Rival 2-tile bar: two welded Momentum Rails (N → S). Adds +1 then +2 to every orb (2 → 5).",
);

/** The player's Resonator flowing South: two conduit wings flank an inductive core. */
const enemyResonator = rivalTwin(
  resonator,
  "enemy_resonator",
  "Rival 3-tile bar: two conduit wings (N → S) flank an inductive core (out S) that emits the sum of the orbs passing its wings.",
);

// Honest rival twins of the Arc 2 automation kit — same hardware, rotated 180° to flow South.

const enemyMomentumRail = rivalTwin(
  momentumRail,
  "enemy_momentum_straight",
  "Rival accelerating conduit (N → S). Adds +1 momentum (+1, +2, +3…); non-momentum tiles tick momentum down by 1.",
);
const enemyMomentumBend = rivalTwin(
  momentumBend,
  "enemy_momentum_elbow",
  "Rival accelerating elbow (N → W). Adds +1 momentum around corners (+1, +2, +3…); non-momentum tiles tick momentum down by 1.",
);
const enemySkimPipe = rivalTwin(
  skimPipe,
  "enemy_skim_pipe",
  "Rival tap (in N). Peels a 1-orb off every orb v ≥ 2 out West and sends v − 1 on South. A 1-orb passes South whole.",
);
const enemyCombiner = rivalTwin(
  combiner,
  "enemy_combiner",
  "Rival summing junction (N & W → S). Orbs arriving on the same tick merge into one orb worth their sum instead of clashing.",
);
/** True 180° twin of the player's Capacitor (the legacy `enemy_accumulator` keeps its W/E feeds). */
const enemyCapacitor = rivalTwin(
  capacitor,
  "enemy_capacitor",
  "Rival accumulator (in N & E, out S). First orb lights a 3-tick fuse; releases everything banked south as one blast on the 3rd tick.",
);
const enemyFlywheelBase = rivalTwin(
  flywheelBase,
  "enemy_flywheel_base",
  "Rival 2-tile bar: a Combiner (N & W → S) welded to a reversed Splitter (in S → ⌈v/2⌉ out BOTH East, back into the Combiner, and West). The floor of a rival 2×2 reactor loop.",
);
const enemyRotaryCore = rivalTwin(
  rotaryCore,
  "enemy_rotary_core",
  "Rival producer + switch. Emits a 2-orb every 2 ticks (from its first tick), alternating its output: South, West, South, West…",
  2,
  firesImmediately,
);
const enemyShuttleDoubler = rivalTwin(
  shuttleDoubler,
  "enemy_shuttle_doubler",
  "Rival 2-tile bar: two parallel N → S tracks share ONE sliding 2× doubler. Whichever track holds the head doubles its orb and slides the head to the sibling track.",
);
const enemyEchoFrame = rivalTwin(
  echoFrame,
  "enemy_echo_frame",
  "Rival 2-tile U-bracket spanning a 1-tile open socket (N → S). Sends each orb through the socket, loops it back once into +IN (merging simultaneous arrivals), then lets it exit South.",
);
const enemyPingpongShuttle = rivalTwin(
  pingpongShuttle,
  "enemy_pingpong_shuttle",
  "Rival 2×2 module: a Skim Pipe + elbow welded into a Shuttle 2×. Splits each orb v ≥ 2 into doubled main and side lanes, one tick apart.",
);

// Honest rival twins for Arc 3 ("Clockwork") and Arc 4 reactive core previews — rotated 180° to flow South.

const enemySyncGate = rivalTwin(
  syncGate,
  "enemy_sync_gate",
  "Rival 2-tile latch (both N → S). Each gate holds its orb until BOTH gates are loaded, then fires them together. A second orb into a waiting gate clashes.",
);
const enemyPortalIn = rivalTwin(
  portalIn,
  "enemy_portal_in",
  "Rival wormhole entrance (in N). Warps every orb straight into the rival's Portal Out, anywhere on their board. No exit: the orb is lost.",
);
const enemyPortalOut = rivalTwin(
  portalOut,
  "enemy_portal_out",
  "Rival wormhole exit (out S). Warped orbs appear here and leave South on the next tick. Two warps at once clash.",
);
const enemyRetaliationCore = rivalTwin(
  retaliationCore,
  "enemy_retaliation_core",
  "Rival reactive producer (out S). Each tick the rival loses HP, emits an orb worth the HP just lost.",
);
const enemyOverflowCore = rivalTwin(
  overflowCore,
  "enemy_overflow_core",
  "Rival reactive producer (out S). Each tick, emits an orb worth the shield the rival raised but never had to use.",
);
const enemyFuseCannon = rivalTwin(
  fuseCannon,
  "enemy_fuse_cannon",
  "Rival 2-tile bar: a Capacitor (in N & E; first orb lights a 3-tick fuse and releases everything banked south on the 3rd tick) welded straight into a Rail Cannon.",
);
const enemyTuningFork = rivalTwin(
  tuningFork,
  "enemy_tuning_fork",
  "Rival 5-tile U-weld: two Sync Gate tines (N → S) welded above a Resonator's wings. The tines latch until both are loaded, then fire together through the wings so the core rings their sum — releasing a | a+b | b south on one tick.",
);
const enemySiphon = rivalTwin(
  siphon,
  "enemy_siphon",
  "Rival siphon sink (in N, out W). Fires a beam down its column that steals the first resting player orb whole (never Capacitor storage) and drops it here to exit West next tick. Stopped by Armor; bounced back by a Reflector.",
);
const enemyReflector = rivalTwin(
  reflector,
  "enemy_reflector",
  "Rival optical mirror (out W). Bounces incoming Cryo and Siphon beams straight back down their column (one bounce max, never freezes). Reflected Siphon beams steal from you and deliver the orb here to exit West next tick.",
);
const enemyHijackCannon = rivalTwin(
  hijackCannon,
  "enemy_hijack_cannon",
  "Rival 2-tile bar: a Siphon (in N, out W) welded side-by-side to a Rail Cannon. Steals your first resting orb whole and fires it next tick.",
);
const enemyLightningRod = rivalTwin(
  lightningRod,
  "enemy_lightning_rod",
  "Rival 2-tile bar: a Retaliation Core (out S) welded straight above a Cryo Rail. Every tick the rival loses HP, it fires a piercing Cryo beam down its column next tick (2-tick freeze at 4+ HP lost).",
);

export const PLAYER_PIECES: readonly PieceDefinition[] = [
  pulseCore,
  straightPipe,
  elbowPipe,
  overclockArm,
  capacitor,
  railCannon,
  aegisClamp,
  cryoRail,
  heavyCore,
  alternatorGate,
  splitterWedge,
  crossoverBridge,
  boosterCoil,
  tRegulator,
  boostElbow,
  boostCannon,
  splitGuard,
  coreElbow,
  capElbow,
  armorBlock,
  combiner,
  dynamo,
  syncGate,
  resonator,
  retaliationCore,
  overflowCore,
  skimPipe,
  portalIn,
  portalOut,
  rotaryCore,
  momentumRail,
  momentumBend,
  railSpur,
  tapDynamo,
  forgeJunction,
  counterArm,
  aegisConverter,
  flywheelBase,
  doubler,
  echoFrame,
  harmonicResonator,
  shuttleDoubler,
  pingpongShuttle,
  fuseCannon,
  tuningFork,
  siphon,
  reflector,
  hijackCannon,
  lightningRod,
];

/** Welded automation modules (multi-tile polyominoes built from the Rube Goldberg primitives). */
export const AUTOMATION_MODULE_IDS: readonly string[] = [
  "momentum_bar",
  "skim_dynamo",
  "forge_junction",
  "retaliation_elbow",
  "overflow_cannon",
  "flywheel_base",
];

/** Wave-1 automation primitives (Rube Goldberg kit), showcased in the Workbench sandbox. */
export const AUTOMATION_PIECE_IDS: readonly string[] = [
  "armor_block",
  "combiner",
  "mana_sink",
  "sync_gate",
  "resonator",
  "retaliation_core",
  "overflow_core",
  "skim_pipe",
  "portal_in",
  "portal_out",
  "rotary_core",
  "momentum_straight",
  "momentum_elbow",
];

export const ENEMY_PIECES: readonly PieceDefinition[] = [
  enemyEmitter,
  enemyHeavyEmitter,
  enemySlowEmitter,
  enemyConduit,
  enemyMultiplier,
  enemyAccumulator,
  enemyCannon,
  enemyBarrier,
  enemyCryo,
  enemyAlternator,
  enemySplitter,
  enemyAdder,
  enemySpacer,
  enemyElbow,
  enemyCrossover,
  enemyBoostCannon,
  enemySplitGuard,
  enemyShieldSwitch,
  enemyOverclockArm,
  enemyBoostCryo,
  enemyCoreDoubler,
  enemyRailSpur,
  enemyResonator,
  enemyMomentumRail,
  enemyMomentumBend,
  enemySkimPipe,
  enemyCombiner,
  enemyCapacitor,
  enemyFlywheelBase,
  enemyRotaryCore,
  enemyShuttleDoubler,
  enemyEchoFrame,
  enemyPingpongShuttle,
  enemySyncGate,
  enemyPortalIn,
  enemyPortalOut,
  enemyRetaliationCore,
  enemyOverflowCore,
  enemyFuseCannon,
  enemyTuningFork,
  enemySiphon,
  enemyReflector,
  enemyHijackCannon,
  enemyLightningRod,
];

/** Multi-tile modules (2+ cells) — the polyomino hardware both fighters build with. */
export const MULTI_TILE_PIECE_IDS: readonly string[] = [...PLAYER_PIECES, ...ENEMY_PIECES]
  .filter((def) => def.cells.length > 1)
  .map((def) => def.id);

export const PIECE_DEFS: PieceDefs = Object.fromEntries(
  [...PLAYER_PIECES, ...ENEMY_PIECES].map((def) => [def.id, def]),
);

export function getPieceDef(id: string): PieceDefinition {
  const def = PIECE_DEFS[id];
  if (!def) throw new Error(`Unknown piece "${id}"`);
  return def;
}
