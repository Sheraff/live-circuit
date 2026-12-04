import { ports } from "../engine/geometry";
import type { PieceDefinition, PieceDefs } from "../engine/types";

/*
 * Orientation reminder: player circuits flow NORTH (toward the enemy, front row y=0),
 * enemy circuits flow SOUTH (toward the player, front row y=height-1). Every piece is
 * authored in its rotation-0 frame; rotations re-aim it.
 */

// ---------------------------------------------------------------------------
// Player kit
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

/**
 * 3-tile L-piece. The multiplier accepts orbs from W (main feed) and S (loop return).
 *
 * Valve loop: drop the arm at rotation 3 (one Q) on the end of the starter lane — the
 * multiplier takes the lane from S and fires N into the arm's own elbow, which turns E.
 * Two Elbow Pipes on its east side (rot 1 above, rot 2 below) close a tight 2×2 loop back
 * into the multiplier's E input: every lap doubles the orb (2 → 4 → 8 → 16). Rotate an
 * elbow mid-flight to open the valve toward a sink. Watch out for (a) feed clashes — a new
 * lane orb entering the multiplier on the same tick as the looping orb cancels both — and
 * (b) overheat: doubling a 16 would exceed 16, so the orb is destroyed and the arm locks.
 */
const overclockArm: PieceDefinition = {
  id: "overclock_arm",
  name: "Overclock Arm",
  shortLabel: "OVR",
  description:
    "L-piece: a 2× multiplier (in W/S → out E) feeding an elbow conduit (W → S), with a dead spacer counterweight. Tip: rotate once CCW (Q) onto the starter lane and add two elbows to form a 2×2 doubling loop — beware feed clashes, and it overheats above 16.",
  cost: 3,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "multiplier",
      ports: ports({ W: "input", S: "input", E: "output" }),
      multiplier: { factor: 2, overheatThreshold: 16, overheatLockTurns: 2 },
    },
    { dx: 1, dy: 0, kind: "conduit", ports: ports({ W: "input", S: "output" }) },
    { dx: 0, dy: -1, kind: "spacer", ports: ports() },
  ],
};

const twinBus: PieceDefinition = {
  id: "twin_bus",
  name: "Twin Bus",
  shortLabel: "BUS",
  description: "2-tile bar: a slow producer (2 every 3 ticks, out N) welded to a shield sink (in S).",
  cost: 2,
  owner: "player",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "producer",
      ports: ports({ N: "output" }),
      producer: { cadence: 3, value: 2 },
    },
    { dx: 1, dy: 0, kind: "shield_sink", ports: ports({ S: "input" }) },
  ],
};

const capacitor: PieceDefinition = {
  id: "capacitor",
  name: "Capacitor",
  shortLabel: "CAP",
  description: "Accumulator. Sums everything entering from S and W, releases the charge north every 3 ticks.",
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
    "Slow sink. Freezes the first enemy tile in this column (from their front edge) for 1 tick, or 2 ticks at value ≥ 4.",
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
  name: "Splitter Wedge",
  shortLabel: "SPL",
  description:
    "Splitter (in S). Divides an orb of value v ≥ 2 into ⌈v/2⌉ out West and ⌊v/2⌋ out East on the same tick. A 1-orb exits West whole.",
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
  name: "Crossover Bridge",
  shortLabel: "X",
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
  description: "Adder (S → N). Adds +2 to every orb passing through. Never overheats.",
  cost: 2,
  owner: "player",
  cells: [{ dx: 0, dy: 0, kind: "adder", ports: ports({ S: "input", N: "output" }), adder: { delta: 2 } }],
};

const tRegulator: PieceDefinition = {
  id: "t_regulator",
  name: "T-Regulator",
  shortLabel: "T-REG",
  description:
    "2-tile bar: an alternator (in S → N / E) welded to a shield sink on its East branch. Every second orb automatically becomes shield.",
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
  description: "2-tile S-bend: a +2 adder (S → E) feeding a conduit (W → N). Shifts a lane one column east and adds 2.",
  cost: 2,
  owner: "player",
  cells: [
    { dx: 0, dy: 0, kind: "adder", ports: ports({ S: "input", E: "output" }), adder: { delta: 2 } },
    { dx: 1, dy: 0, kind: "conduit", ports: ports({ W: "input", N: "output" }) },
  ],
};

// ---------------------------------------------------------------------------
// Enemy kit (authored flowing SOUTH)
// ---------------------------------------------------------------------------

const enemyEmitter: PieceDefinition = {
  id: "enemy_emitter",
  name: "Hostile Emitter",
  shortLabel: "EMT",
  description: "Enemy producer: 2 every 2 ticks (out S).",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "producer", ports: ports({ S: "output" }), producer: { cadence: 2, value: 2 } }],
};

const enemyHeavyEmitter: PieceDefinition = {
  id: "enemy_heavy_emitter",
  name: "Heavy Emitter",
  shortLabel: "HVY",
  description: "Enemy producer: 3 every 3 ticks (out S).",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "producer", ports: ports({ S: "output" }), producer: { cadence: 3, value: 3 } }],
};

const enemySlowEmitter: PieceDefinition = {
  id: "enemy_slow_emitter",
  name: "Feeder Emitter",
  shortLabel: "FED",
  description: "Enemy producer: 2 every 3 ticks (out S).",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "producer", ports: ports({ S: "output" }), producer: { cadence: 3, value: 2 } }],
};

const enemyConduit: PieceDefinition = {
  id: "enemy_conduit",
  name: "Hostile Conduit",
  shortLabel: "PIPE",
  description: "Enemy conduit (N → S).",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "conduit", ports: ports({ N: "input", S: "output" }) }],
};

const enemyMultiplier: PieceDefinition = {
  id: "enemy_multiplier",
  name: "Hostile Doubler",
  shortLabel: "2×",
  description: "Enemy 2× multiplier (N → S). Overheats above 16.",
  cost: 0,
  owner: "enemy",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "multiplier",
      ports: ports({ N: "input", S: "output" }),
      multiplier: { factor: 2, overheatThreshold: 16, overheatLockTurns: 2 },
    },
  ],
};

const enemyAccumulator: PieceDefinition = {
  id: "enemy_accumulator",
  name: "Mega Capacitor",
  shortLabel: "CAP",
  description: "Enemy accumulator: sums W and E feeds, releases south every 3 ticks.",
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

const enemyCannon: PieceDefinition = {
  id: "enemy_cannon",
  name: "Hostile Cannon",
  shortLabel: "DMG",
  description: "Enemy damage sink (in N).",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "damage_sink", ports: ports({ N: "input" }) }],
};

const enemyBarrier: PieceDefinition = {
  id: "enemy_barrier",
  name: "Hostile Barrier",
  shortLabel: "SHD",
  description: "Enemy shield sink (in N).",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "shield_sink", ports: ports({ N: "input" }) }],
};

const enemyCryo: PieceDefinition = {
  id: "enemy_cryo",
  name: "Frost Projector",
  shortLabel: "SLW",
  description: "Enemy slow sink (in N): freezes the first player tile in its column.",
  cost: 0,
  owner: "enemy",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "slow_sink",
      ports: ports({ N: "input" }),
      slowSink: { baseFreezeTurns: 1, boostedThreshold: 4, boostedFreezeTurns: 2 },
    },
  ],
};

const enemyAlternator: PieceDefinition = {
  id: "enemy_alternator",
  name: "Hostile Switchgate",
  shortLabel: "ALT",
  description: "Enemy alternator (in N): alternates every orb between South and West.",
  cost: 0,
  owner: "enemy",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "alternator",
      ports: ports({ N: "input", S: "output", W: "output" }),
      alternator: { outputs: ["S", "W"] },
    },
  ],
};

const enemySplitter: PieceDefinition = {
  id: "enemy_splitter",
  name: "Hostile Splitter",
  shortLabel: "SPL",
  description: "Enemy splitter (in N): ⌈v/2⌉ out East, ⌊v/2⌋ out West.",
  cost: 0,
  owner: "enemy",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "splitter",
      ports: ports({ N: "input", E: "output", W: "output" }),
      splitter: { outputs: ["E", "W"] },
    },
  ],
};

const enemyAdder: PieceDefinition = {
  id: "enemy_adder",
  name: "Hostile Booster",
  shortLabel: "+2",
  description: "Enemy adder (N → S): +2 to every orb.",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "adder", ports: ports({ N: "input", S: "output" }), adder: { delta: 2 } }],
};

const enemySpacer: PieceDefinition = {
  id: "enemy_spacer",
  name: "Armor Bumper",
  shortLabel: "ARM",
  description: "Inert armor plate. Soaks cryo shots aimed down its column.",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "spacer", ports: ports() }],
};

const enemyElbow: PieceDefinition = {
  id: "enemy_elbow",
  name: "Hostile Elbow",
  shortLabel: "ELB",
  description: "Enemy conduit turning 90° (N → W).",
  cost: 0,
  owner: "enemy",
  cells: [{ dx: 0, dy: 0, kind: "conduit", ports: ports({ N: "input", W: "output" }) }],
};

const enemyCrossover: PieceDefinition = {
  id: "enemy_crossover",
  name: "Hostile Crossover",
  shortLabel: "X",
  description: "Enemy crossover: N → S and E → W lanes that never clash with each other.",
  cost: 0,
  owner: "enemy",
  cells: [
    {
      dx: 0,
      dy: 0,
      kind: "crossover",
      ports: ports({ N: "input", S: "output", E: "input", W: "output" }),
      crossover: { laneA: { in: "N", out: "S" }, laneB: { in: "E", out: "W" } },
    },
  ],
};

export const PLAYER_PIECES: readonly PieceDefinition[] = [
  pulseCore,
  straightPipe,
  elbowPipe,
  overclockArm,
  twinBus,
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
];

export const PIECE_DEFS: PieceDefs = Object.fromEntries(
  [...PLAYER_PIECES, ...ENEMY_PIECES].map((def) => [def.id, def]),
);

export function getPieceDef(id: string): PieceDefinition {
  const def = PIECE_DEFS[id];
  if (!def) throw new Error(`Unknown piece "${id}"`);
  return def;
}
