// Public API of the 3D board (`Board3DEngine`): everything the SolidJS layer needs to drive Renderer v3.
//
// Conventions (see boardCoords.ts for the pure helpers that implement them):
//   * World space is three.js space: +X east, +Y up, +Z south. One cell is one world unit.
//   * A grid cell is `(x, y)` with `x` in `[0, width - 1]` running west -> east (+X) and `y` in
//     `[0, height - 1]` running north -> south (+Z), exactly as `src/engine/` counts them.
//   * The enemy board lies north (-Z) with its row `y = height - 1` on the engagement lane; the player
//     board lies south (+Z) with its row `y = 0` on the lane. `DUEL_GAP` separates the two grids.
//   * Tile metadata (`TileMeta`) is in the tile's own Blender frame: +x east, +y NORTH, +z up. Use
//     `tileLocalToWorld()` to place an anchor or a track point of a placed tile in the world.

export type BoardSide = "player" | "enemy";

/** The finalized tile set bundled from `src/ui/board3d/assets/`. */
export const TILE_ASSET_IDS = [
  "pulse_core",
  "heavy_core",
  "booster_coil",
  "rail_cannon",
  "aegis_clamp",
  "splitter",
  "skim_pipe",
  "alternator_gate",
  "momentum_bend",
  "momentum_rail",
  "resonator",
  "shuttle_2x",
  "echo_frame",
  "combiner",
  "capacitor",
  "straight_pipe",
  "elbow_pipe",
  "empty_ceramic",
] as const;

export type TileAssetId = (typeof TILE_ASSET_IDS)[number];

export interface BoardSize {
  readonly width: number;
  readonly height: number;
}

// ---------------------------------------------------------------------------------------------
// kit numbers
// ---------------------------------------------------------------------------------------------

/** The numbers every tile was modelled on (`blender/spec.py`), world units. */
export interface KitSpec {
  readonly tileSize: number;
  /** Distance from a tile centre to its port plane (rails of two neighbours meet exactly there). */
  readonly portPlane: number;
  readonly traySize: number;
  /** Top of the ceramic tray rim. */
  readonly trayH: number;
  readonly floorZ: number;
  readonly portW: number;
  /** Top of the slate bed the rails run over. */
  readonly slateTopZ: number;
  /** Rail centre to rail centre. */
  readonly railGauge: number;
  readonly railR: number;
  /** Height of the rail centre lines. */
  readonly railZ: number;
  readonly marbleR: number;
  /** Centre height of a plain marble riding both rails. */
  readonly marbleRideZ: number;
  /** Size of a boosted marble, as a factor of `marbleR`. */
  readonly marbleBoost: number;
}

/** The numbers the procedural boards are generated from (`blender/spec.py`, `export_glb.py`). */
export interface BoardSpec {
  readonly pitch: number;
  readonly thickness: number;
  readonly edgeBevel: number;
  readonly cornerR: number;
  /** Slab edge -> engraved frame line. */
  readonly margin: number;
  readonly gridLineW: number;
  readonly crossArm: number;
  /** Distance between the two grids, frame line to frame line. */
  readonly duelGap: number;
}

export interface Board3DSpec extends KitSpec {
  readonly board: BoardSpec;
}

// ---------------------------------------------------------------------------------------------
// tile metadata (assets/<tile>.json), in the tile's Blender frame: +x east, +y north, +z up
// ---------------------------------------------------------------------------------------------

export type PortSide = "N" | "E" | "S" | "W";
export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

/** One piece of a track centre line: a straight run or a true circular arc (angles in radians). */
export type TrackSegment =
  | { readonly type: "line"; readonly a: Vec2; readonly b: Vec2 }
  | { readonly type: "arc"; readonly c: Vec2; readonly r: number; readonly a0: number; readonly a1: number };

/** A port of a multi-cell piece: which side of which of its cells. */
export interface TilePortRef {
  readonly key: string;
  readonly side: PortSide;
  readonly cell: Vec2;
  readonly role: "in" | "out";
}

export type TileKind = "source" | "through" | "sink" | "blank" | "splitter" | "skim" | "gate" | "resonator" | "shuttle" | "combiner" | "capacitor" | "echo";

export interface SeatAnchors {
  readonly marbleRest: Vec3;
  readonly railStart: number;
  readonly hopZ: number;
  readonly socketR: number;
  readonly socketRimZ: number;
  readonly plungerAxis: Vec3;
}
export interface PulseCoreAnchors extends SeatAnchors {
  readonly chargeBars: readonly Vec3[];
  readonly chargeBarSize: Vec2;
  readonly ticks: number;
}
export interface HeavyCoreAnchors extends SeatAnchors {
  readonly plungerStroke: number;
  readonly chargeBars: readonly Vec3[];
  readonly chargeBarSize: Vec2;
  readonly ticks: number;
}
export interface BoosterCoilAnchors {
  readonly arches: readonly Vec3[];
  readonly archInnerR: number;
  readonly archOuterR: number;
  readonly archDepth: number;
}
export interface CupAnchors {
  readonly cup: Vec3;
  readonly cupFloorZ: number;
  readonly cupRimR: number;
  readonly cupRimZ: number;
  readonly ringR: number;
  readonly bedRadius: number;
}
export interface RailCannonAnchors extends CupAnchors {
  readonly jewel: Vec3;
  readonly jewelR: number;
  readonly muzzle: Vec3;
  readonly muzzleDir: Vec3;
  readonly barrelStart: number;
  readonly barrelR: number;
}
export interface AegisClampAnchors extends CupAnchors {
  readonly clamps: readonly {
    readonly name: string;
    readonly head: string;
    readonly pivot: Vec3;
    readonly hinge: Vec3;
    readonly openDeg: number;
    readonly liftDeg: number;
  }[];
  readonly padFaceY: number;
  readonly pane: {
    readonly origin: Vec3;
    readonly halfWidth: number;
    readonly height: number;
    readonly thickness: number;
    readonly chamfer: number;
  };
}
export interface SplitterAnchors {
  /** The two tracks the halves leave on (left of travel, right of travel). */
  readonly branches: readonly (readonly TrackSegment[])[];
  readonly childScale: number;
  readonly hit: Vec2;
  readonly tip: Vec3;
  readonly bendCentreX: number;
  readonly bendCentreY: number;
  readonly innerRailR: number;
  readonly rollZ: number;
}
export interface SkimPipeAnchors {
  readonly branches: {
    readonly primary: readonly TrackSegment[];
    readonly skim: readonly TrackSegment[];
  };
  readonly childScale: number;
  readonly mainScale: number;
  readonly hit: Vec2;
  readonly tip: Vec3;
  readonly point: Vec3;
  readonly rest: { readonly station: number; readonly at: Vec3; readonly clearance: number };
  readonly rails: readonly (readonly Vec2[])[];
  readonly railR: number;
  readonly railZ: number;
  readonly bedZ: number;
  readonly blade?: {
    readonly z0: number;
    readonly z1: number;
    readonly back: readonly Vec2[];
    readonly cut: readonly Vec2[];
  };
}
export interface AlternatorGateAnchors {
  /** The other lane (straight on); `TileMeta.path` is the turned one. */
  readonly straight: readonly TrackSegment[];
  readonly pivot: Vec2;
  readonly swingRadius: number;
  /** Radians the cam turns per switch. */
  readonly switchAngle: number;
  readonly switchSeconds: number;
  readonly gears: readonly { readonly name: string; readonly teeth: number; readonly ratio: number; readonly origin: Vec2 }[];
  readonly swing: { readonly turn: Vec2; readonly straight: Vec2 };
  readonly rails: readonly (readonly Vec2[])[];
  readonly railR: number;
  readonly railZ: number;
  readonly bedZ: number;
  readonly leds: { readonly turn: Vec3; readonly straight: Vec3 };
}
export interface MomentumBendAnchors {
  readonly bendCentre: Vec2;
  readonly bendRadius: number;
  /** The four coil bands: arc length along `TileMeta.path` and position. */
  readonly coils: readonly { readonly s: number; readonly at: Vec3 }[];
  /** Exit speed / entry speed. */
  readonly gain: number;
  readonly bendStart: number;
  readonly bendEnd: number;
  /** The track is banked through the bend, about `pivot` ([across, z]). */
  readonly bank: { readonly deg: number; readonly ramp: number; readonly pivot: Vec2 };
}
export interface MomentumRailAnchors {
  /** The three coil pod pairs: arc length along `TileMeta.path`, center, and both pod slit positions. */
  readonly coils: readonly { readonly s: number; readonly at: Vec3; readonly ats: readonly Vec3[] }[];
  /** Exit speed / entry speed. */
  readonly gain: number;
  readonly runStart: number;
  readonly runEnd: number;
  readonly podTop: number;
  readonly collarLip: number;
  readonly rest: { readonly station: number; readonly at: Vec3 };
}
export interface EchoFrameAnchors {
  readonly socket: {
    readonly cell: Vec2;
    readonly footprint: readonly [number, number, number, number];
    readonly tray: number;
  };
  readonly caps: {
    readonly entry: {
      readonly cell: Vec2;
      readonly path: readonly TrackSegment[];
      readonly centre: Vec2;
      readonly ring: Vec3;
      readonly ringR: number;
      readonly catcherR: number;
      readonly catcherZ: number;
      readonly catcherY: number;
      readonly rest: { readonly station: number; readonly at: Vec3 };
    };
    readonly exit: {
      readonly cell: Vec2;
      readonly path: readonly TrackSegment[];
      readonly centre: Vec2;
      readonly ring: Vec3;
      readonly ringR: number;
      readonly muzzles: readonly Vec3[];
      readonly axis: Vec3;
      readonly rest: { readonly station: number; readonly at: Vec3 };
    };
  };
  readonly flight: {
    readonly start: Vec2;
    readonly end: Vec2;
    readonly apex: number;
  };
  readonly ties: readonly {
    readonly y: number;
    readonly x: Vec2;
    readonly z: number;
    readonly halfWidth: number;
  }[];
}
export interface ResonatorAnchors {
  readonly wings: readonly {
    readonly name: string;
    readonly cell: Vec2;
    readonly path: readonly TrackSegment[];
    readonly arch: Vec3;
    readonly archS: number;
    readonly archLed: Vec3;
    readonly couplerLed: Vec3;
    readonly coupler: readonly [Vec3, Vec3];
  }[];
  readonly core: {
    readonly cell: Vec2;
    readonly path: readonly TrackSegment[];
    readonly marbleRest: Vec3;
    readonly grow: number;
    readonly railStart: number;
    readonly hopZ: number;
    readonly hopRise: number;
    readonly hopDown: Vec2;
    readonly ring: Vec3;
  };
  readonly archInnerR: number;
  readonly archOuterR: number;
  readonly archDepth: number;
}
export interface Shuttle2xAnchors {
  readonly lanes: readonly {
    readonly name: string;
    readonly cell: Vec2;
    readonly path: readonly TrackSegment[];
    readonly dockS: number;
    readonly pad: Vec3;
    readonly padR: number;
    readonly padGlow: string;
  }[];
  /** The carriage's travel from lane 0 to lane 1. */
  readonly travel: Vec3;
  readonly grow: number;
  readonly growSpan: Vec2;
  readonly head: { readonly hx: number; readonly z0: number; readonly z1: number };
}
export interface CombinerAnchors {
  readonly inputs: readonly {
    readonly name: string;
    readonly port: PortSide;
    readonly path: readonly TrackSegment[];
    readonly lift: Vec2;
    readonly hidden: Vec2;
  }[];
  readonly exit: {
    readonly path: readonly TrackSegment[];
    readonly nozzle: Vec2;
  };
  readonly grow: number;
  readonly axisZ: number;
  readonly fuse: Vec3;
  readonly tube: { readonly x0: number; readonly x1: number; readonly r: number; readonly wall: number };
  readonly plasma: { readonly x0: number; readonly x1: number; readonly r: number; readonly core: number };
  readonly collarR: number;
  readonly funnelMouthR: number;
  readonly nozzleMouthR: number;
  readonly bridgeZ: number;
  readonly wellZ: number;
}
export interface CapacitorAnchors {
  readonly inputs: readonly {
    readonly name: string;
    readonly port: PortSide;
    readonly path: readonly TrackSegment[];
    readonly mouth: Vec3;
  }[];
  readonly exit: {
    readonly path: readonly TrackSegment[];
    readonly mouth: Vec3;
  };
  readonly grow: number;
  readonly ticks: readonly Vec3[];
  readonly tickNormal: Vec3;
  readonly tickCount: number;
  readonly gauges: readonly { readonly ticks: readonly Vec3[]; readonly normal: Vec3 }[];
  readonly railStop: number;
  readonly mouthS: number;
  readonly tunnel: { readonly hw: number; readonly crest: number };
  readonly bodyR: number;
  readonly bodyTop: number;
  readonly emitter: Vec3;
  readonly coil: Vec3;
  readonly coilR: number;
  readonly dome: Vec3;
  readonly domeR: number;
  readonly bowlRim: number;
  readonly vortex: Vec3;
  readonly motes: { readonly r: number; readonly orbit: Vec2; readonly per: number };
}
export interface ElbowPipeAnchors {
  readonly bendCentre: Vec2;
  readonly bendRadius: number;
}

export interface TileAnchorsMap {
  pulse_core: PulseCoreAnchors;
  heavy_core: HeavyCoreAnchors;
  booster_coil: BoosterCoilAnchors;
  rail_cannon: RailCannonAnchors;
  aegis_clamp: AegisClampAnchors;
  splitter: SplitterAnchors;
  skim_pipe: SkimPipeAnchors;
  alternator_gate: AlternatorGateAnchors;
  momentum_bend: MomentumBendAnchors;
  momentum_rail: MomentumRailAnchors;
  resonator: ResonatorAnchors;
  shuttle_2x: Shuttle2xAnchors;
  echo_frame: EchoFrameAnchors;
  combiner: CombinerAnchors;
  capacitor: CapacitorAnchors;
  straight_pipe: Record<string, never>;
  elbow_pipe: ElbowPipeAnchors;
  empty_ceramic: Record<string, never>;
}

/** Metadata of one tile type: its ports, the very segments its rails were swept on, its anchors. */
export interface TileMeta<K extends TileAssetId = TileAssetId> {
  readonly tile: K;
  readonly title: string;
  /** Name of the root node inside the glTF. */
  readonly root: string;
  readonly kind: TileKind;
  /** Sides of the origin cell, or (multi-cell pieces) side + cell. */
  readonly ports: readonly (PortSide | TilePortRef)[];
  readonly spec: KitSpec;
  /** Cells of a multi-cell piece as `[i, j]` in its own frame (j counts NORTH). Absent: one cell. */
  readonly cells?: readonly Vec2[];
  /** `[x0, x1, y0, y1]` of a multi-cell piece. */
  readonly footprint?: readonly [number, number, number, number];
  /** The tile's main track centre line (tile space, travel order). */
  readonly path: readonly TrackSegment[];
  readonly anchors: TileAnchorsMap[K];
  /** Names of the nodes that cast into the static shadow map / that a controller moves / that only emit. */
  readonly casters: readonly string[];
  readonly movers: readonly string[];
  readonly emissive: readonly string[];
  readonly contact?: {
    readonly key: string;
    readonly quad: readonly [number, number, number, number];
    readonly quads?: readonly (readonly [number, number, number, number])[];
    readonly z: number;
  };
  readonly trianglesTotal: number;
}

// ---------------------------------------------------------------------------------------------
// tiles
// ---------------------------------------------------------------------------------------------

export interface PlacedTile3D {
  /** Stable id of the placement (the engine diffs on it; mechanism states are keyed by it). */
  readonly id: string;
  readonly side: BoardSide;
  readonly assetId: TileAssetId;
  /** The cell the tile's origin cell stands on. */
  readonly x: number;
  readonly y: number;
  /**
   * Quarter turns counter-clockwise seen from above (E -> N -> W -> S). The 2D engine's `rotation` is
   * clockwise: use `quarterTurnsCCWFromClockwise()`.
   */
  readonly quarterTurnsCCW: number;
  /** Mirrored east <-> west in the tile's own frame, BEFORE the turn (as `PlacedPiece.flipped`). */
  readonly flipped?: boolean;
  /** Bolted down: four dark hex anchors on the corners of its footprint. */
  readonly locked?: boolean;
  /** Drawn darker and greyer (an inactive / unpowered tile). */
  readonly dimmed?: boolean;
  /** Piece instance id shared by sibling cells of a welded multi-cell piece (drives ceramic weld bridges). */
  readonly groupId?: string;
}

// ---------------------------------------------------------------------------------------------
// mechanisms: what each animated tile shows, as plain numbers
// ---------------------------------------------------------------------------------------------
// Every state is a pure description of ONE instant: levels in 0..1 and "seconds since" clocks. A clock
// that is negative (or left out) means "has not happened". The engine holds no timeline of its own, so
// the same state always draws the same frame. `time` (seconds, any monotonic clock) only drives the
// small ripples and shimmers; leave it out and they stand still.

interface MechanismBase {
  readonly time?: number;
}

/** Pulse Core: coil heat, two charge bars, plunger stroke, the caustic of the seated orb. */
export interface PulseCoreState extends MechanismBase {
  readonly kind: "pulse_core";
  /**
   * Charge of the cycle under way, 0..1 (the plunger cocks back with it): back to 0 at the kick. It may
   * rise again while `sinceFire` still runs (the next cycle): the two simply add up.
   */
  readonly charge: number;
  /** Seconds since the plunger kicked the orb out (it snaps forward, the coil flashes, then both relax). */
  readonly sinceFire?: number;
  /** How firmly an orb sits in the dish, 0..1 (its caustic and contact shade on the dish). */
  readonly seat?: number;
  /**
   * Seconds since each charge bar switched on (negative: still dark). Both flash with the kick and
   * go out; a bar lit again after it (`barSince[i] < sinceFire`) counts for the next cycle.
   */
  readonly barSince?: readonly [number, number];
  /** Optional direct per-bar level (0 = dark charcoal, 1 = steady lit, >1 = produce pulse). Overrides `barSince` when set. */
  readonly bars?: readonly [number, number];
}

/** Heavy Core: the Pulse Core's cycle counted out on three charge bars. */
export interface HeavyCoreState extends MechanismBase {
  readonly kind: "heavy_core";
  readonly charge: number;
  readonly sinceFire?: number;
  readonly seat?: number;
  /**
   * Seconds since each charge bar switched on (negative: still dark). All three flash with the kick and
   * go out; a bar lit again after it (`barSince[i] < sinceFire`) counts for the next cycle.
   */
  readonly barSince: readonly [number, number, number];
  /** Optional direct per-bar level (0 = dark charcoal, 1 = steady lit, >1 = produce pulse). Overrides `barSince` when set. */
  readonly bars?: readonly [number, number, number];
}

/** Booster Coil: each arch flares as an orb passes under it (`proximityPulse()` gives the level). */
export interface BoosterCoilState extends MechanismBase {
  readonly kind: "booster_coil";
  readonly pulse: readonly [number, number];
}

/** Rail Cannon: capacitor jewel, barrel recoil, energy slot, muzzle flash and the bolt it fires. */
export interface RailCannonState extends MechanismBase {
  readonly kind: "rail_cannon";
  /** Charge drawn out of the orb in the cup, 0..1: back to 0 at the shot. */
  readonly charge: number;
  /** Seconds since the shot. */
  readonly sinceShot?: number;
  /** How firmly an orb sits in the receiver cup, 0..1. */
  readonly seat?: number;
  /**
   * The bolt: how far past the muzzle it flies (world units) and for how long. Defaults are the kit's
   * (2.1 units in 0.5 s); pass the distance to the target across the lane for a cross-lane beam, or
   * `boltReach: 0` for a shot without a bolt.
   */
  readonly boltReach?: number;
  readonly boltSeconds?: number;
}

/** Aegis Clamp: the two jaws, the LED bar, the plasma barrier. */
export interface AegisClampState extends MechanismBase {
  readonly kind: "aegis_clamp";
  /** Jaws: 0 open .. 1 gripping the orb. */
  readonly grip: number;
  /** The barrier: 0 gone .. 1 fully formed (it fizzles in and out). */
  readonly shield: number;
  /** Seconds since the barrier began to form (it snaps up bright, then settles). */
  readonly sinceRaise?: number;
  /** Seconds since the orb was spent into the barrier (a short flare around 0; may be negative just before). */
  readonly sinceSpent?: number;
  readonly seat?: number;
  /** Size of the held orb as a factor of the kit marble (the jaws stop earlier on a bigger one). */
  readonly orbScale?: number;
}

/** Splitter: the glint on the prow as an orb parts. */
export interface SplitterState extends MechanismBase {
  readonly kind: "splitter";
  /** Seconds since an orb met the prow. */
  readonly sinceSplit?: number;
}

/** Skim Pipe: the glint on the paring blade as an orb is skimmed. */
export interface SkimPipeState extends MechanismBase {
  readonly kind: "skim_pipe";
  /** Seconds since an orb met the paring blade. */
  readonly sinceSkim?: number;
}

/** Alternator Gate: turntable + gear train and the two tell-tales. */
export interface AlternatorGateState extends MechanismBase {
  readonly kind: "alternator_gate";
  /** 0 = the next orb turns out of the side port .. 1 = it goes straight on. */
  readonly f: number;
  /** Half turns the cam has made so far (it only ever turns one way). Default: `f`. */
  readonly turns?: number;
}

/** Momentum Bend: four coil bands, the boost trail behind the orb, the streak out of the exit. */
export interface MomentumBendState extends MechanismBase {
  readonly kind: "momentum_bend";
  /** Level of each coil band, in the order of `anchors.coils`. */
  readonly pulse: readonly [number, number, number, number];
  /** The orb that drags the trail, if one is in the bend. */
  readonly lead?: {
    /** Its arc length along the tile's path, from the port it came in through. */
    readonly s: number;
    /** 0..1: how far it is up to its exit speed. */
    readonly rush: number;
    /** Its presence (`Orb3D.opacity`) and its size class (`Orb3D.radiusScale`). */
    readonly opacity?: number;
    readonly radiusScale?: number;
  } | null;
  /** Seconds since an orb shot out of the exit. */
  readonly sinceExit?: number;
  /** The orbs run the path backwards (in through its last port). */
  readonly reverse?: boolean;
}

/** Momentum Rail: three coil pod pairs, the boost trail behind the orb, the streak out of the exit. */
export interface MomentumRailState extends MechanismBase {
  readonly kind: "momentum_rail";
  /** Level of each coil pod pair, in the order of `anchors.coils`. */
  readonly pulse: readonly [number, number, number];
  /** The orb that drags the trail, if one is in the rail. */
  readonly lead?: {
    /** Its arc length along the tile's path, from the port it came in through. */
    readonly s: number;
    /** 0..1: how far it is up to its exit speed. */
    readonly rush: number;
    /** Its presence (`Orb3D.opacity`) and its size class (`Orb3D.radiusScale`). */
    readonly opacity?: number;
    readonly radiusScale?: number;
  } | null;
  /** Seconds since an orb shot out of the exit. */
  readonly sinceExit?: number;
  /** The orbs run the path backwards (in through its last port). */
  readonly reverse?: boolean;
}

/** Echo Frame: cyan catcher/launcher/tie strips, launch & catch bed rings, and the parabolic echo arc. */
export interface EchoFrameState extends MechanismBase {
  readonly kind: "echo_frame";
  /** Launchers winding up before throwing (0..1). */
  readonly charge: number;
  /** Launch flash intensity (0..1). */
  readonly launch: number;
  /** Catch/landing flash intensity (0..1). */
  readonly land: number;
  /** Progress along the parabolic echo arc (< 0: not flying; runs past 1 while tail closes). */
  readonly u: number;
  /** Seconds since the orb was launched (< 0: none). */
  readonly since: number;
  /** Seconds since the orb landed (< 0: still in flight or none). */
  readonly landed: number;
  /** Catcher wake-up intensity as the orb approaches (0..1). */
  readonly near: number;
  /** Glint of [entry, exit] bed rings as an orb rolls across them (0..1). */
  readonly pass: readonly [number, number];
  /** Illumination of the two tie strips spanning the open socket (0..1). */
  readonly tie: number;
  /** Extra flare when a returning echo merges with a fresh arrival at entry (0..1). */
  readonly merge: number;
}

/** Resonator: the two arches, the two couplers, the core ring and the dish. */
export interface ResonatorState extends MechanismBase {
  readonly kind: "resonator";
  readonly arch: readonly [number, number];
  readonly coupler: readonly [number, number];
  /** 0..1: how far the pickup pulse has run in along each coupler (scalar or per-wing tuple); negative: no pulse. */
  readonly run?: number | readonly [number, number];
  readonly ring: number;
  readonly charge?: number;
  readonly seat?: number;
}

/** Shuttle 2x: the carriage on its rods, its strips, the ring in each track. */
export interface Shuttle2xState extends MechanismBase {
  readonly kind: "shuttle_2x";
  /** Carriage position: 0 over lane 0 .. 1 over lane 1. */
  readonly f: number;
  /** Progress of the slide under way, 0..1 (drives a low glow while it travels). */
  readonly slide?: number;
  /** How hard the strips flare, 0..1 (an orb under the carriage). */
  readonly flare?: number;
}

/** Combiner: plasma reaction column, haze, glass tube glow, and fusion flash. */
export interface CombinerState extends MechanismBase {
  readonly kind: "combiner";
  /** Ignition / condensation flash (0..1). */
  readonly flash: number;
  /** Residual warmth cast onto the borosilicate glass wall by an orb inside the tube (0..1). */
  readonly warm: number;
  /** Local X offset of the orb/halo along the tube axis (0 = fuse center). */
  readonly x: number;
  /** Plasma reaction intensity (0..2.5). */
  readonly react: number;
  /** How far the plasma column has spread from the center toward both collars (0..1). */
  readonly fill: number;
  /** Phase angle of the churning plasma bands (radians). */
  readonly flow: number;
}

/** Capacitor: 3-tick fuse gauge on all 4 pillars, swirling dome motes + haze (ingested orb count), underglow & discharge flare. */
export interface CapacitorState extends MechanismBase {
  readonly kind: "capacitor";
  /** Glow level of each of the 3 fuse/turn gauge ticks (0 dark .. 1 lit .. >1 discharge flash). */
  readonly ticks: readonly [number, number, number];
  /** Overall normalized dome charge from ingested orbs (0..1). */
  readonly charge: number;
  /** Discharge flare (0..1). */
  readonly flare: number;
  /** Cumulative vortex rotation angle (radians). */
  readonly angle: number;
  /** Vortex haze & heart size (0..1.2). */
  readonly size: number;
  /** Visibility / orbit expansion of each of the 3 ingested-orb mote tiers (0..1). */
  readonly motes: readonly [number, number, number];
}

export type TileMechanismState =
  | PulseCoreState
  | HeavyCoreState
  | BoosterCoilState
  | RailCannonState
  | AegisClampState
  | SplitterState
  | SkimPipeState
  | AlternatorGateState
  | MomentumBendState
  | MomentumRailState
  | ResonatorState
  | Shuttle2xState
  | EchoFrameState
  | CombinerState
  | CapacitorState;

export type TileMechanismKind = TileMechanismState["kind"];

// ---------------------------------------------------------------------------------------------
// orbs
// ---------------------------------------------------------------------------------------------

export interface Orb3D {
  /**
   * Centre of the orb. World coordinates by default. With `cell` set, `x` and `z` are offsets from the
   * centre of that cell instead (+x east, +z south) and `y` is still the world height.
   */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly cell?: { readonly side: BoardSide; readonly x: number; readonly y: number };
  /** Size class as a factor of the kit marble (1; 1.15 boosted; 0.8 a splitter half ...). */
  readonly radiusScale?: number;
  /**
   * Presence, 0..1: an orb fades in and out by growing and shrinking, and its light fades with it.
   * Values a little above 1 are a pop (overshoot) of the size alone.
   */
  readonly opacity?: number;
  /** Charge emission, about 0.12 (idle ember) .. 0.95 (being drawn into a cannon). */
  readonly glow?: number;
  /** 0 cool amber .. 1 hot gold. */
  readonly hot?: number;
  /** What it sits on, tinting its body: 0 golden dish .. 1 copper coil .. 2 slate under rails (default). */
  readonly below?: number;
  /** How firmly it sits in a dish or a cup, 0..1. */
  readonly seated?: number;
  /**
   * What it is seated in. "dish": a producer's golden dish, whose own caustic already carries most of
   * the orb's light (default). "cup": a sink's receiver.
   */
  readonly seatKind?: "dish" | "cup";
  /** Orientation (its clouds roll with it): `[x, y, z, w]`. See `advanceRoll()`. */
  readonly quaternion?: readonly [number, number, number, number];
  /**
   * Or a rolling basis: the orb has rolled `distance` world units along the horizontal heading
   * `(headingX, headingZ)`. Exact on a straight run; use `quaternion` to carry a roll round bends.
   */
  readonly roll?: { readonly headingX: number; readonly headingZ: number; readonly distance: number };
}

// ---------------------------------------------------------------------------------------------
// ghost
// ---------------------------------------------------------------------------------------------

export interface GhostTile3D {
  readonly assetId: TileAssetId;
  /** Default "player". */
  readonly side?: BoardSide;
  readonly x: number;
  readonly y: number;
  readonly quarterTurnsCCW: number;
  readonly flipped?: boolean;
}

export interface GhostPortArrow {
  /** Default "player". */
  readonly side?: BoardSide;
  readonly x: number;
  readonly y: number;
  /** External port side of `(x, y)` where the indicator sits. */
  readonly dir: PortSide;
  /** `"input"` points inward toward the tile; `"output"` points outward away from the tile. */
  readonly role: "input" | "output";
}

export interface Ghost3D {
  /** Emerald when the placement is legal, crimson when it is not. */
  readonly valid: boolean;
  /** Single translucent tile (legacy shortcut; prefer `tiles` for multi-cell welds). */
  readonly tile?: GhostTile3D;
  /** All translucent 3D tiles of a placement ghost (including every cell of a welded piece). */
  readonly tiles?: readonly GhostTile3D[];
  /** A frame drawn round a single hovered cell. */
  readonly hoverCell?: { readonly side?: BoardSide; readonly x: number; readonly y: number } | null;
  /** Unified outer-perimeter frame drawn around an entire hovered or dragged multi-cell piece. */
  readonly hoverCells?: readonly { readonly side?: BoardSide; readonly x: number; readonly y: number }[];
  /** External directional port indicators (entries / exits) for non-bidirectional pieces. */
  readonly portArrows?: readonly GhostPortArrow[];
}

// ---------------------------------------------------------------------------------------------
// combat fx: board-edge holographic shield barriers + cross-lane elevated laser lances
// ---------------------------------------------------------------------------------------------

export interface BoardShield3D {
  /** Total shield strength held (0 = hidden). */
  readonly strength: number;
  /** Fizzle / visibility progress 0..1 (smoothly fizzles in on raise and out on decay/break). */
  readonly level: number;
  /** Recent impact ripple on this barrier when blocking a cannon lance. */
  readonly hit?: {
    /** World X of the impact along the barrier width. */
    readonly x: number;
    /** Seconds since impact (0..0.48). */
    readonly age: number;
    /** Normalized intensity 0..1 (scaled by damage blocked). */
    readonly intensity: number;
  } | null;
}

export interface LaserBeam3D {
  readonly from: Vec3;
  readonly to: Vec3;
  /** Seconds since firing (0..0.44). */
  readonly age: number;
  /** Raw damage value (scales lance thickness & impact flash). */
  readonly damage: number;
  /** True if intercepted by the opposing shield barrier (cobalt ripple); false = HP hit (crimson flash). */
  readonly blocked: boolean;
}

export interface BoardHitFlash3D {
  /** World X of an unblocked strike on the board front edge. */
  readonly x: number;
  /** Seconds since impact (0..0.42). */
  readonly age: number;
  /** Normalized intensity 0..1. */
  readonly intensity: number;
}

export interface CombatFx3D {
  readonly shields: Readonly<Record<BoardSide, BoardShield3D>>;
  readonly beams: readonly LaserBeam3D[];
  readonly edgeHits?: Readonly<Partial<Record<BoardSide, BoardHitFlash3D | null>>>;
  readonly time: number;
}

// ---------------------------------------------------------------------------------------------
// rival shift fx: 3D choreographed lift/drop/spin tiles + violet-amber change highlights
// ---------------------------------------------------------------------------------------------

export type ShiftChangeKind = "place" | "remove" | "rotate" | "upgrade";

/** One Rival Shift tile mesh choreographed in 3D during the live `shift` beat. */
export interface ShiftMovingTile3D {
  readonly assetId: TileAssetId;
  /** World-space position of this tile (anchor cell center + vertical lift). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** World-space Y rotation in radians (Three.js CCW convention). */
  readonly rotY: number;
  /** Signed X scale (negative when mirrored, or smoothly animated across a flip). */
  readonly scaleX: number;
  /** Uniform scale (0..1.06; pops in on drop, shrinks out on remove). */
  readonly scale: number;
  /** Height above tabletop (world units, drives the soft hover drop shadow disc underneath). */
  readonly lift: number;
}

/** Unified outer-perimeter highlight for a rival piece that is shifting or just shifted. */
export interface ShiftHighlightGroup3D {
  readonly id: string;
  readonly kind: ShiftChangeKind;
  readonly cells: readonly { readonly x: number; readonly y: number }[];
  /** World height of the border (tile top for live/placed/rotated tiles, slab surface for vacated removals). */
  readonly elevation: number;
  /** 0..1 intensity (bright & pulsing during live `shift`, calm & steady during post-shift build phase). */
  readonly intensity: number;
  /** Live `shift` beat (`true`) vs persistent post-shift build-phase indicator (`false`). */
  readonly live: boolean;
  /** Optional 0..1 expanding beacon pulse phase during the live `shift` beat. */
  readonly pulseT?: number;
}

export interface ShiftFx3D {
  readonly movingTiles: readonly ShiftMovingTile3D[];
  readonly highlights: readonly ShiftHighlightGroup3D[];
}

// ---------------------------------------------------------------------------------------------
// diegetic 3D tabletop HP bars (along the East / bottom-right edge of each slab, 0 toward center)
// ---------------------------------------------------------------------------------------------

export interface HpSide3D {
  readonly hp: number;
  readonly maxHp: number;
  readonly infiniteHp?: boolean;
  /** Previewed HP loss on the next tick (rendered as a striped warning chunk at the outer tip). */
  readonly previewLoss?: number;
  /** HP lost on the just-finished tick (brief subtle notch). */
  readonly lastLoss?: number;
  /** Brief impact highlight flash when this side just took HP damage. */
  readonly flash?: boolean;
}

export interface HpBars3D {
  readonly player: HpSide3D;
  readonly enemy: HpSide3D;
}

// ---------------------------------------------------------------------------------------------
// engine
// ---------------------------------------------------------------------------------------------

export interface ViewInsets {
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
  readonly left?: number;
}

export type CameraPresetId = "tabletop" | "angled" | "iso-persp" | "wide-iso" | "iso-ortho";

export interface CameraReadout {
  readonly projection: "perspective" | "orthographic";
  /** Azimuth in degrees (0° = straight behind player looking north, +45° = southeast iso). */
  readonly azimuthDeg: number;
  /** Elevation above the tabletop in degrees (0° = horizon, 90° = top-down). */
  readonly elevationDeg: number;
  /** Vertical FOV in degrees (perspective only). */
  readonly fovDeg: number | null;
  /** World distance from camera to orbit target. */
  readonly distance: number;
  /** Camera zoom factor (relevant for orthographic zoom). */
  readonly zoom: number;
}

export interface Board3DOptions {
  /** Initial board size (default 4 x 4) and canvas size in CSS pixels (default: the canvas' client size). */
  readonly boardWidth?: number;
  readonly boardHeight?: number;
  readonly width?: number;
  readonly height?: number;
  /** Camera projection & angle preset. Default: `"tabletop"`. */
  readonly cameraPreset?: CameraPresetId;
  /** Device pixel ratio of the canvas. Default: the display's, at most `maxPixelRatio` (2). */
  readonly pixelRatio?: number;
  readonly maxPixelRatio?: number;
  /** Edges. "auto": FXAA in the composite at dpr >= 1.5, 4x MSAA of the scene target below. */
  readonly antialias?: "auto" | "fxaa" | "msaa" | "none";
  readonly bloom?: boolean;
  readonly gtao?: boolean;
  readonly vignette?: boolean;
  /**
   * true (default): `invalidate()` schedules ONE animation frame that draws; nothing runs while idle.
   * false: the host calls `renderIfDirty()` from its own loop (the engine still schedules the frames
   * its own motion needs: inspect orbit, camera return, the AO fading back in).
   */
  readonly autoRender?: boolean;
  /** Holding Shift while dragging orbits the camera; it glides back on release. Default true. */
  readonly shiftDragOrbit?: boolean;
  /** CSS pixels of the canvas covered by HUD: the boards are framed in what is left. */
  readonly viewInsets?: ViewInsets;
  /** Called after a frame in which the camera or the framing changed (re-project HUD anchors here). */
  readonly onViewChange?: () => void;
}

export interface PickedCell {
  readonly side: BoardSide;
  readonly x: number;
  readonly y: number;
}

export interface ScreenPoint {
  /** CSS pixels from the canvas' top-left corner. */
  readonly x: number;
  readonly y: number;
  /** Inside the canvas and inside the camera's depth range. */
  readonly visible: boolean;
}

/** Counters for tests and a perf HUD. `unasked*` must stay 0: rebuilds the simulation caused. */
export interface Board3DStats {
  readonly framesDrawn: number;
  readonly framesSkipped: number;
  readonly shadowBakes: number;
  readonly aoBakes: number;
  readonly moverDraws: number;
  readonly groundProbes: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly tiles: number;
  readonly orbs: number;
  readonly instancedBatches: number;
  readonly instancedMeshes: number;
  readonly pixelRatio: number;
  readonly antialias: "fxaa" | "msaa" | "none";
  readonly msaaSamples: number;
  readonly bloomLevels: number;
  readonly bufferSize: readonly [number, number];
  readonly shadowMapSize: readonly [number, number];
  readonly moverMapSize: readonly [number, number];
  /** A frame is scheduled or needed (false: the engine is idle and draws nothing). */
  readonly pending: boolean;
}

export interface Board3DEngine {
  readonly canvas: HTMLCanvasElement;

  /** Rebuilds the two procedural boards, re-frames the camera, re-fits the shadow frustums. Clears tiles and orbs. */
  setBoardSize(width: number, height: number): void;
  getBoardSize(): BoardSize;

  /**
   * The tiles on both boards. Diffed by `id`: only a real change of layout (a tile added, removed, moved,
   * turned, flipped or swapped) rebuilds the static shadow map and the GTAO buffer; `locked` / `dimmed`
   * changes do not.
   */
  syncTiles(tiles: readonly PlacedTile3D[]): void;

  /** Mechanism state per tile id. A tile without an entry rests in its idle pose. */
  syncMechanisms(states: ReadonlyMap<string, TileMechanismState>): void;

  /** Up to 64 orbs (the rest are dropped): meshes, pooled shadow / light decals, the metals' gleam grid. */
  syncOrbs(orbs: readonly Orb3D[]): void;

  /** Board-edge holographic shield barriers and cross-lane crimson laser lances. Never rebuilds static bake. */
  syncCombatFx(fx: CombatFx3D): void;

  /** Live Rival Shift 3D tile choreography + persistent post-shift highlight outlines. Never rebuilds static bake. */
  syncShiftFx(fx: ShiftFx3D): void;

  /** Diegetic tabletop HP gauge bars & isometric numbers along the East edge of both slabs. Never rebuilds static bake. */
  syncHpBars(hp: HpBars3D): void;

  /** The placement ghost and / or the hovered-cell frame. Never rebuilds the static bake. */
  setGhost(ghost: Ghost3D | null): void;

  /** Inspect orbit on / off. Turning it off glides the camera back to the fixed isometric view. */
  setOrbitEnabled(enabled: boolean): void;
  isOrbitEnabled(): boolean;
  /** Snaps back to the fixed view at once. */
  resetCamera(): void;
  setCameraPreset(preset: CameraPresetId): void;
  getCameraPreset(): CameraPresetId;
  /** Overrides vertical FOV (degrees, perspective presets only) and dolly-zooms smoothly to preserve framing. */
  setFov(fovDeg: number): void;
  getCameraReadout(): CameraReadout;
  setViewInsets(insets: ViewInsets | null): void;

  /** The cell under a pointer event's `clientX` / `clientY`, or null (the lane, the table). */
  pickCell(clientX: number, clientY: number): PickedCell | null;
  projectWorldToScreen(worldX: number, worldY: number, worldZ: number): ScreenPoint;
  projectCellToScreen(side: BoardSide, x: number, y: number, localX?: number, localY?: number, worldY?: number): ScreenPoint;

  getSpec(): Board3DSpec;
  getTileMeta<K extends TileAssetId>(assetId: K): TileMeta<K>;
  /** Renders (and caches) a crisp offscreen studio 3D thumbnail data-URL of a piece at the given pose. */
  renderPieceThumbnail(
    tiles: readonly GhostTile3D[],
    cacheKey: string,
    sizePx?: number,
  ): string | null;

  /** New canvas size in CSS pixels. */
  resize(width: number, height: number): void;
  /** Something changed: draw a frame (on the next animation frame when `autoRender` is on). */
  invalidate(): void;
  /** Draws a frame now if one is due. Returns whether it drew. */
  renderIfDirty(): boolean;
  getStats(): Board3DStats;
  dispose(): void;
}
