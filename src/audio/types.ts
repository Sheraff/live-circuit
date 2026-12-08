/**
 * Shared public and internal types for the procedural Web Audio engine.
 */

export interface AudioEventLike {
  type: string;
  value?: number;
  toValue?: number;
  /** Combiner fused value (`combine`). */
  outputValue?: number;
  amount?: number;
  hpLoss?: number;
  damage?: number;
  blocked?: number;
  shieldBlocked?: number;
  isPlayerHit?: boolean;
  target?: string;
  side?: string;
  owner?: string;
  hit?: boolean;
  applied?: boolean;
  outcome?: string;
  winner?: string;
  /** `produce` origin: `"retaliation"` / `"overflow"` / `"resonator"` get bespoke cues. */
  source?: string;
  /** `transform` from a momentum rail: the orb's streak after the rail. */
  momentumStreak?: number;
  /** `orb_clash`: the values of the orbs that cancelled each other. */
  cancelledValues?: readonly number[];
}

/** A momentum-rail step: the streak reached and the boosted value. */
export interface MomentumCueInput {
  streak: number;
  toValue: number;
}

export interface DamageCueInput {
  hpLoss: number;
  blocked?: number;
  isPlayerHit?: boolean;
}

export interface SlowCueInput {
  hit: boolean;
}

export interface SiphonCueInput {
  hit: boolean;
  value?: number;
}

export interface TickBatchSummary {
  events?: readonly AudioEventLike[];
  /** Alternator / switchgate flips. */
  altFlips?: number;
  /** Splitter input values. */
  splits?: readonly number[];
  /** Play the rim/metronome clock pulse at tick offset 0. Defaults to true. */
  includePulse?: boolean;
  produced?: number;
  transformedValues?: readonly number[];
  accumulateCharges?: number;
  accumulateReleases?: readonly number[];
  shields?: readonly number[];
  damages?: readonly DamageCueInput[];
  slows?: readonly SlowCueInput[];
  siphons?: readonly SiphonCueInput[];
  reflects?: number;
  overheats?: number;
  spills?: number;
  clashes?: number;
  /** Summed cancelled values per clash (louder clashes for bigger totals; flow beat). */
  clashTotals?: readonly number[];
  /** Orbs swallowed by a frozen sink. */
  blocked?: number;
  /** Scripted rival board changes (played once, on the `shift` beat). */
  shifts?: number;
  /** Dynamo mana banks (machine beat). */
  manaGains?: number;
  /** Wormhole warps (machine beat). */
  portalWarps?: number;
  /** Echo Frame spring-jump returns (machine beat). */
  wrapperEchoes?: readonly number[];
  /** Shuttle 2× rail slides (machine beat). */
  shuttleSlides?: readonly number[];
  /** Skim-pipe taps (flow beat). */
  skims?: number;
  /** Combiner fused output values (machine beat). */
  combines?: readonly number[];
  /** Sync-gate latch releases (flow beat). */
  syncReleases?: number;
  /** Retaliation Core orb values (machine beat). */
  retaliations?: readonly number[];
  /** Overflow Core orb values (machine beat). */
  overflowRecycles?: readonly number[];
  /** Resonator orb values (machine beat). */
  resonances?: readonly number[];
  /** Momentum-rail steps (machine beat). */
  momentumSteps?: readonly MomentumCueInput[];
}

export interface TickBatchOptions {
  /**
   * Multiplies the whole tick phrase (default `1` ≈ `BASE_TICK_SEC` s). Ignored when
   * `durationMs` is given. Non-finite or non-positive values fall back to `1`.
   */
  timeScale?: number;
  /**
   * `Stag` choreography: Flow → Shields → Player Offense → Rival Offense → Machines → Shift
   * (`STAG_AUDIO_BEATS`). Otherwise `Sync`: Flow → Shields → All Offense → Machines → Shift
   * (`SYNC_AUDIO_BEATS`). Shield chords always land before every damage / cryo impact.
   */
  staggered?: boolean;
  /**
   * Total visual tick length in milliseconds. When set, every beat fraction is scaled onto
   * `durationMs / 1000` seconds so cues lock onto the matching animation phase.
   */
  durationMs?: number;
  /**
   * Exact start (ms from the tick start) of every beat the visual timeline actually plays, keyed
   * by animation phase name (`"flow" | "shields" | "offense_player" | "offense_rival" | "machine"
   * | "shift"` — duck-typed so audio stays decoupled from the UI). When given, each cue family
   * lands on its phase's start instead of the fixed `STAG_AUDIO_BEATS` / `SYNC_AUDIO_BEATS`
   * fractions; a beat missing from the map (skipped visually) falls back to the latest earlier
   * beat that is present.
   */
  phaseTimingsMs?: Partial<Record<TickPhaseName, number>>;
}

/** Animation phase names understood by {@link TickBatchOptions.phaseTimingsMs}. */
export type TickPhaseName =
  | "flow"
  | "shields"
  | "offense_player"
  | "offense_rival"
  | "machine"
  | "shift";

/** Engine-order beat starts, as fractions of the whole tick. */
export interface AudioBeatFractions {
  flow: number;
  shields: number;
  offensePlayer: number;
  offenseRival: number;
  machines: number;
  shift: number;
}

export interface SoundEngineOptions {
  /** Initial master volume in [0, 1]. Defaults to 0.72. */
  volume?: number;
  /** Initial mute state. Defaults to the persisted preference (when enabled), else false. */
  muted?: boolean;
  /**
   * `localStorage` key used to persist the mute preference across sessions.
   * Omit (or pass null) to disable persistence. Storage failures are always swallowed.
   */
  persistMuteKey?: string | null;
  /** Minimum milliseconds between hover ticks. Defaults to 65. */
  hoverThrottleMs?: number;
  /** Optional AudioContext factory (primarily for tests). */
  createContext?: () => AudioContext | null;
  /** Optional monotonic clock in ms (primarily for tests). */
  now?: () => number;
  /** Optional [0, 1) random source used for organic micro-variation (primarily for tests). */
  random?: () => number;
}

// -----------------------------------------------------------------------------
// Internal synthesis & routing specs
// -----------------------------------------------------------------------------

export interface VoiceRouting {
  /** Reverb send level in [0, 1]. 0 = fully dry. */
  wet?: number;
  /** Stereo position in [-1, 1]. Ignored when StereoPannerNode is unavailable. */
  pan?: number;
}

export interface ToneSpec extends VoiceRouting {
  type: OscillatorType;
  freq: number;
  endFreq?: number;
  /** Seconds the pitch glide takes (defaults to the full duration). */
  pitchTime?: number;
  /** Pitch glide shape. "exp" = drum/body drop, "linear" = tape-stop deceleration. */
  pitchCurve?: "exp" | "linear";
  startTime: number;
  duration: number;
  attack?: number;
  gain: number;
  filterType?: BiquadFilterType;
  filterFreq?: number;
  filterEndFreq?: number;
  q?: number;
  detune?: number;
}

export interface NoiseSpec extends VoiceRouting {
  startTime: number;
  duration: number;
  attack?: number;
  gain: number;
  filterType: BiquadFilterType;
  filterFreq: number;
  filterEndFreq?: number;
  q?: number;
}

export interface SputterNoiseSpec extends VoiceRouting {
  startTime: number;
  duration: number;
  gain: number;
  filterFreq: number;
  filterEndFreq: number;
  q: number;
  sputterHz: number;
  depth: number;
}

export interface BellSpec extends VoiceRouting {
  /** Carrier (fundamental) frequency in Hz. */
  freq: number;
  startTime: number;
  duration: number;
  gain: number;
  attack?: number;
  /** Modulator:carrier ratio. 1 = Rhodes, 2 = woody/marimba, ~2.76–3.5 = glass/kalimba. */
  ratio?: number;
  /** Peak FM index (brightness of the strike). */
  index?: number;
  /** Seconds for the FM brightness to settle into a near-pure tone. */
  indexDecay?: number;
  /** Relative level of a fast-decaying 2× harmonic partial (0 disables). */
  harmonic?: number;
  /** Optional lowpass to round off the strike. */
  lowpass?: number;
  detune?: number;
}

export interface ArcZapSpec extends VoiceRouting {
  freq: number;
  startTime: number;
  duration: number;
  gain: number;
}

export interface MasterBusNodes {
  masterGain: GainNode;
  dryBus: GainNode;
  wetIn: GainNode | null;
  wetReturn: GainNode | null;
  roomHighpass: BiquadFilterNode;
  airLowpass: BiquadFilterNode;
  reverbNodes: AudioNode[];
}

/** Low-level host backing DSP synthesis primitives. */
export interface SynthBusHost {
  prepareCue(offsetSec?: number): { ctx: AudioContext; t: number } | null;
  getDryBus(): GainNode | null;
  getWetIn(): GainNode | null;
  getNoiseBuffer(ctx: AudioContext): AudioBuffer;
  random(): number;
  trackVoice?(
    primary: AudioScheduledSourceNode,
    sources: readonly AudioScheduledSourceNode[],
    nodes: readonly AudioNode[],
  ): void;
}

/** Lightweight synth-bus context passed to cue modules. */
export interface SynthBus {
  prepareCue(offsetSec?: number): { ctx: AudioContext; t: number } | null;
  getDryBus(): GainNode | null;
  vary(amount?: number): number;
  nudge(spread: number): number;
  routeVoice(
    ctx: AudioContext,
    voiceOut: AudioNode,
    routing: VoiceRouting,
    start: number,
    nodes: AudioNode[],
  ): void;
  trackVoice(
    primary: AudioScheduledSourceNode,
    sources: readonly AudioScheduledSourceNode[],
    nodes: readonly AudioNode[],
  ): void;
  tone(ctx: AudioContext, spec: ToneSpec): void;
  noise(ctx: AudioContext, spec: NoiseSpec): void;
  sputterNoise(ctx: AudioContext, spec: SputterNoiseSpec): void;
  bell(ctx: AudioContext, spec: BellSpec): void;
  arcZap(ctx: AudioContext, spec: ArcZapSpec): void;
}

/** One side's aggregated cue counts inside a tick batch. */
export interface SideBatch {
  produced: number;
  transformedValues: number[];
  accumulateCharges: number;
  accumulateReleases: number[];
  shields: number[];
  damages: DamageCueInput[];
  slows: SlowCueInput[];
  siphons: SiphonCueInput[];
  reflects: number;
  overheats: number;
  spills: number;
  clashes: number;
  clashTotals: number[];
  blocked: number;
  altFlips: number;
  splits: number[];
  manaGains: number;
  portalWarps: number;
  wrapperEchoes: number[];
  shuttleSlides: number[];
  skims: number;
  combines: number[];
  syncReleases: number;
  retaliations: number[];
  overflowRecycles: number[];
  resonances: number[];
  momentumSteps: MomentumCueInput[];
}

/** Public cue methods invoked by tick-batch scheduling (implemented by `SoundEngine`). */
export interface TickCuePlayer {
  playTickPulse(offsetSec?: number): void;
  playProduce(offsetSec?: number): void;
  playTransform(toValue: number, offsetSec?: number): void;
  playAccumulateCharge(offsetSec?: number): void;
  playAccumulateRelease(value: number, offsetSec?: number): void;
  playShield(value: number, offsetSec?: number): void;
  playDamage(hpLoss: number, blocked: number, isPlayerHit: boolean, offsetSec?: number): void;
  playSlow(hit: boolean, offsetSec?: number): void;
  playSiphon(hit: boolean, value?: number, offsetSec?: number): void;
  playReflect(offsetSec?: number): void;
  playBlocked(offsetSec?: number): void;
  playOverheat(offsetSec?: number): void;
  playSpill(offsetSec?: number): void;
  playOrbClash(cancelledTotal?: number, offsetSec?: number, emphasis?: number): void;
  playAltFlip(offsetSec?: number): void;
  playSplit(offsetSec?: number): void;
  playManaGain(offsetSec?: number): void;
  playPortalWarp(offsetSec?: number): void;
  playWrapperEcho(value?: number, offsetSec?: number): void;
  playShuttleSlide(toValue?: number, offsetSec?: number): void;
  playSkim(offsetSec?: number): void;
  playCombine(outputValue: number, offsetSec?: number): void;
  playSyncRelease(offsetSec?: number): void;
  playRetaliate(value: number, offsetSec?: number): void;
  playOverflowRecycle(value: number, offsetSec?: number): void;
  playResonate(value: number, offsetSec?: number): void;
  playMomentum(streak: number, toValue: number, offsetSec?: number): void;
  playEnemyShift(offsetSec?: number): void;
  playVictory(offsetSec?: number): void;
  playDefeat(offsetSec?: number): void;
}

/** Full cue-player surface used by single-event duck-typed dispatch (`SoundEngine`). */
export interface CuePlayer extends TickCuePlayer {
  playPickup(): void;
  playRotate(): void;
  playPlace(): void;
  playMove(): void;
  playRemove(): void;
  playUndo(): void;
  playInvalid(): void;
  playHover(): void;
}
