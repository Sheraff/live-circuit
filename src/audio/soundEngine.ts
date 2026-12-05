/**
 * Procedural Web Audio sound design for LIVE CIRCUIT.
 *
 * Aesthetic: boutique tactile hardware — Mini Metro / Balatro / Opus Magnum / Teenage
 * Engineering. Zero audio assets: every cue is synthesized from FM bells, pitch-enveloped
 * bodies and filtered noise, then placed in a small procedural "velvet" studio room.
 *
 * Signal flow
 * ───────────
 *   voice ─┬─▶ [pan] ─▶ dryBus ───────────────────────────────┐
 *          └─▶ send(wet) ─▶ wetIn ─▶ Convolver(room IR) ─▶ wetReturn ─┤
 *                                                              ▼
 *   masterGain ─▶ subsonic HP (24 Hz) ─▶ warm high-shelf (−2.5 dB @ 7 kHz)
 *              ─▶ room highpass (20 Hz; 145 Hz in distant mode — sheds low thump/mud)
 *              ─▶ air lowpass (single 12 dB/oct, 15 kHz; warm 1.2 kHz in distant mode)
 *              ─▶ glue compressor ─▶ destination
 *
 * - Mechanical clicks stay almost dry (wet ≈ 0.06) for razor-sharp immediacy.
 * - Musical cues (bells, shields, cryo, victory) get restrained room air (wet 0.28–0.38).
 * - Repeated mechanical clicks get ±3.5 % pitch / cutoff jitter so they feel physical.
 * - Missing Web Audio features (no AudioContext, no ConvolverNode, no StereoPanner) are
 *   feature-detected and degrade silently — never throw under SSR / Node / Vitest.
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
   * Multiplies the whole tick phrase (default `1` ≈ {@link BASE_TICK_SEC} s). Ignored when
   * `durationMs` is given. Non-finite or non-positive values fall back to `1`.
   */
  timeScale?: number;
  /**
   * `Stag` choreography: Flow → Shields → Player Offense → Rival Offense → Machines → Shift
   * ({@link STAG_AUDIO_BEATS}). Otherwise `Sync`: Flow → Shields → All Offense → Machines → Shift
   * ({@link SYNC_AUDIO_BEATS}). Shield chords always land before every damage / cryo impact.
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
   * lands on its phase's start instead of the fixed {@link STAG_AUDIO_BEATS} / {@link SYNC_AUDIO_BEATS}
   * fractions; a beat missing from the map (skipped visually) falls back to the latest earlier
   * beat that is present.
   */
  phaseTimingsMs?: Partial<Record<TickPhaseName, number>>;
}

/** Animation phase names understood by {@link TickBatchOptions.phaseTimingsMs}. */
export type TickPhaseName = "flow" | "shields" | "offense_player" | "offense_rival" | "machine" | "shift";

/** Engine-order phase names, in order. */
const TICK_PHASE_NAMES: readonly TickPhaseName[] = [
  "flow",
  "shields",
  "offense_player",
  "offense_rival",
  "machine",
  "shift",
];

/** Engine-order beat starts, as fractions of the whole tick. */
export interface AudioBeatFractions {
  flow: number;
  shields: number;
  offensePlayer: number;
  offenseRival: number;
  machines: number;
  shift: number;
}

/** `Stag`: Flow (0.00) → Shields (0.22) → Player Offense (0.42) → Rival Offense (0.66) → Machines (0.84) → Shift (0.91). */
export const STAG_AUDIO_BEATS: Readonly<AudioBeatFractions> = {
  flow: 0,
  shields: 0.22,
  offensePlayer: 0.42,
  offenseRival: 0.66,
  machines: 0.84,
  shift: 0.91,
};

/** `Sync`: Flow (0.00) → Shields (0.30) → All Offense (0.52) → Machines (0.76) → Shift (0.86). */
export const SYNC_AUDIO_BEATS: Readonly<AudioBeatFractions> = {
  flow: 0,
  shields: 0.3,
  offensePlayer: 0.52,
  offenseRival: 0.52,
  machines: 0.76,
  shift: 0.86,
};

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
// Voice specs
// -----------------------------------------------------------------------------

interface VoiceRouting {
  /** Reverb send level in [0, 1]. 0 = fully dry. */
  wet?: number;
  /** Stereo position in [-1, 1]. Ignored when StereoPannerNode is unavailable. */
  pan?: number;
}

interface ToneSpec extends VoiceRouting {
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

interface NoiseSpec extends VoiceRouting {
  startTime: number;
  duration: number;
  attack?: number;
  gain: number;
  filterType: BiquadFilterType;
  filterFreq: number;
  filterEndFreq?: number;
  q?: number;
}

interface BellSpec extends VoiceRouting {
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

// -----------------------------------------------------------------------------
// Constants
// -----------------------------------------------------------------------------

/**
 * Bright major / Lydian-flavoured ladder for `playTransform`. Value doublings climb
 * two rungs: 1→C5, 2→E5, 4→A5, 8→C6, 16→E6, 32+→G6 (capped so it never turns shrill).
 */
const TRANSFORM_LADDER_HZ = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0, // A5
  987.77, // B5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
  1479.98, // F#6 (Lydian colour)
  1567.98, // G6
] as const;

/** Momentum-rail streak ladder (semitones above G4): a bright major arpeggio, 1 → 5+. */
const MOMENTUM_LADDER_SEMITONES = [0, 4, 7, 12, 16] as const;

/** Length (seconds) of one tick phrase at `timeScale = 1`. */
export const BASE_TICK_SEC = 0.4;

/**
 * Intra-beat offsets (seconds at `timeScale = 1`) of each cue after its engine-order beat start.
 * They scale with the phrase so dense beats stay crisp at any speed.
 */
const INTRA = {
  // Flow beat: routing happens as orbs leave their cells.
  split: 0.012,
  syncRelease: 0.004,
  skim: 0.016,
  altFlip: 0.022,
  clash: 0.03,
  spill: 0.036,
  blocked: 0.042,
  // Offense beat.
  damage: 0,
  slow: 0.018,
  // Machines beat.
  transform: 0,
  momentum: 0,
  resonate: 0.004,
  retaliate: 0.012,
  overflow: 0.016,
  charge: 0.006,
  release: 0.014,
  produce: 0.02,
  overheat: 0.024,
  combine: 0.008,
  portalWarp: 0.01,
  manaGain: 0.03,
  // After the last beat.
  outcome: 0.02,
} as const;

/** Base-phrase offset (seconds, before `timeScale`) where the rival offense of a staggered tick starts. */
export const STAGGER_RIVAL_START = STAG_AUDIO_BEATS.offenseRival * BASE_TICK_SEC;
/** Scripted shift offset (seconds, before `timeScale`) of a staggered tick. */
export const STAGGER_SHIFT_AT = STAG_AUDIO_BEATS.shift * BASE_TICK_SEC;

/**
 * Post-game Watch "distant" master settings — the machine humming warmly from the next room.
 *
 * A single gentle 12 dB/oct lowpass glides to {@link DISTANT_CUTOFF_HZ}: it softens harsh highs
 * but keeps every chime, ping, bell and spark fundamental recognizable. (The previous 460 Hz
 * 24 dB/oct cascade stripped the melodic content and left only low transient thumps, which read
 * as low crackling rather than a muffled original.) A companion highpass glides
 * {@link NORMAL_HIGHPASS_HZ} → {@link DISTANT_HIGHPASS_HZ} to shed that low thump/mud.
 */
export const DISTANT_CUTOFF_HZ = 1200;
export const NORMAL_CUTOFF_HZ = 15000;
/** Resonance of the air lowpass in distant mode (soft, no peak). */
export const DISTANT_Q = 0.55;
/** Resonance of the air lowpass in the normal mix (Butterworth: transparent). */
export const NORMAL_Q = 0.707;
/** Room highpass cutoff in distant mode (removes low-frequency thump / crackle mud). */
export const DISTANT_HIGHPASS_HZ = 145;
/** Room highpass cutoff in the normal mix (effectively transparent). */
export const NORMAL_HIGHPASS_HZ = 20;
/** Resonance of the room highpass (gentle, no bump). */
export const HIGHPASS_Q = 0.6;
export const DISTANT_VOLUME_SCALE = 0.42;
export const DISTANT_WET_SCALE = 1.45;
const NORMAL_WET_RETURN = 0.85;
const DISTANT_RAMP_SEC = 0.2;

/** Reverb send levels. */
const WET = {
  click: 0.06,
  body: 0.1,
  bell: 0.3,
  glass: 0.36,
  bloom: 0.38,
} as const;

/** Resonator coil fundamental at value 1 (C4); climbs up to a fifth (G4) with value. */
export const RESONATOR_ROOT_HZ = 261.63;
/** Resonator coil bandpass sweep: open → bright peak → settle (Hz, before value brightness). */
export const RESONATOR_BAND_HZ = [850, 2400, 1400] as const;
/** Resonator electric buzz modulation range (Hz), low → high value. */
export const RESONATOR_BUZZ_HZ = [60, 90] as const;
/** Length of the Resonator's arc-crackle transient (seconds). */
export const RESONATOR_ARC_SEC = 0.045;
/** Resonator arc micro-zaps: irregular onsets inside the ~45 ms transient, 2.2–4.0 kHz. */
const RESONATOR_ZAPS = [
  { at: 0, freq: 3400, dur: 0.009, gain: 0.022 },
  { at: 0.009, freq: 2600, dur: 0.008, gain: 0.017 },
  { at: 0.019, freq: 3900, dur: 0.007, gain: 0.014 },
  { at: 0.031, freq: 2900, dur: 0.011, gain: 0.01 },
] as const;

/** Rival-shift fanfare: onsets (s) of the double bolt-ratchet ticks. */
export const ENEMY_SHIFT_RATCHET_AT = [0, 0.034] as const;
/** Rival-shift fanfare: onset (s) of the chassis thunk that ends the servo whir. */
export const ENEMY_SHIFT_THUNK_AT = 0.068;
/** Rival-shift fanfare call: D4 → F4 → A4 (minor third → fifth), short-short-long. */
export const ENEMY_SHIFT_MOTIF = [
  { at: 0.09, freq: 293.66, dur: 0.12 },
  { at: 0.185, freq: 349.23, dur: 0.12 },
  { at: 0.28, freq: 440.0, dur: 0.22 },
] as const;
/** √2 FM ratio: an inharmonic electromechanical clang no player orb bell uses. */
export const ENEMY_SHIFT_CHIME_RATIO = 1.414;

/**
 * Orb clash: twin ceramic clack pings, a tritone apart (G6 + C#7) — dissonant, and a pairing
 * no musical cue in the game uses, so a clash reads instantly over the routing chatter.
 */
export const ORB_CLASH_PING_HZ = [1567.98, 2217.46] as const;
/** Inharmonic FM ratio for the clack pings: dry glazed ceramic, distinct from every bell timbre. */
export const ORB_CLASH_PING_RATIO = 4.13;
/** Short-circuit crackle: bandpass noise sweeping from 4.5 kHz down to 1.8 kHz. */
export const ORB_CLASH_CRACKLE_HZ = [4500, 1800] as const;
/** Short-circuit crackle window (s, from the impact). */
export const ORB_CLASH_CRACKLE_SEC = [0.015, 0.11] as const;
/** Amplitude sputter rate (Hz) of the crackle — a smooth triangle LFO, never a hard gate. */
export const ORB_CLASH_SPUTTER_HZ = 62;
/** Power-down dud: pitch-bent damped body gliding from 320 Hz down to 140 Hz. */
export const ORB_CLASH_DUD_HZ = [320, 140] as const;
/** Power-down dud window (s, from the impact). */
export const ORB_CLASH_DUD_SEC = [0.04, 0.24] as const;
/** Summed cancelled value at which a clash gets a fuller punch (extra octave-down body). */
export const ORB_CLASH_HEAVY_TOTAL = 8;

/** ±3.5 % organic jitter on mechanical clicks. */
const MECH_JITTER = 0.035;

const MIN_GAIN = 0.0001;
const NOISE_DURATION_SEC = 1.0;
const ROOM_SECONDS = 0.32;
const ROOM_PREDELAY_SEC = 0.004;

export const MUTE_STORAGE_KEY = "live-circuit:muted";

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** Summed magnitude of the orbs a clash cancelled (`cancelledValues`, else `value` / `amount`). */
function clashTotalOf(event: AudioEventLike): number {
  const values = Array.isArray(event.cancelledValues) ? event.cancelledValues : null;
  if (values && values.length > 0) {
    let total = 0;
    for (const v of values) if (typeof v === "number" && Number.isFinite(v)) total += Math.abs(v);
    return total;
  }
  const fallback = event.value ?? event.amount ?? 0;
  return Number.isFinite(fallback) ? Math.max(0, fallback) : 0;
}

function normalizeEventType(raw: string): string {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[-\s]+/g, "_")
    .toLowerCase();
}

function defaultNow(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

/** Browser-only storage accessor: null under Node/SSR, sandboxed iframes, or blocked storage. */
function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function readPersistedMute(key: string): boolean | null {
  try {
    const raw = getStorage()?.getItem(key);
    if (raw === "1") return true;
    if (raw === "0") return false;
    return null;
  } catch {
    return null;
  }
}

function writePersistedMute(key: string, muted: boolean): void {
  try {
    getStorage()?.setItem(key, muted ? "1" : "0");
  } catch {
    // Private mode / quota / disabled storage: preference simply isn't persisted.
  }
}

function defaultCreateAudioContext(): AudioContext | null {
  if (typeof globalThis === "undefined") return null;
  const scope = globalThis as typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (typeof Ctor !== "function") return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

/** Deterministic xorshift32 PRNG returning floats in [-1, 1]. */
function makeXorshift(seed: number): () => number {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
}

/**
 * Fills a buffer with a warm, damped small-room impulse response:
 * decorrelated noise per channel, an exponential −60 dB decay over `ROOM_SECONDS`,
 * a one-pole lowpass whose cutoff glides 9.5 kHz → 1.6 kHz (air absorption — the tail
 * darkens as it dies), a soft onset, and a few sparse early reflections for "room" cues.
 * Fully deterministic so every session sounds identical.
 */
export function fillRoomImpulse(buffer: AudioBuffer): void {
  const sr = buffer.sampleRate || 44100;
  const length = buffer.length;
  const predelay = Math.floor(ROOM_PREDELAY_SEC * sr);
  const decayRate = 6.91 / ROOM_SECONDS; // ln(1000): −60 dB at ROOM_SECONDS
  const earlyReflections: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
    [
      [0.0071, 0.32],
      [0.0133, -0.24],
      [0.0197, 0.17],
      [0.0283, -0.11],
    ],
    [
      [0.0089, 0.3],
      [0.0151, -0.22],
      [0.0229, 0.15],
      [0.0311, -0.1],
    ],
  ];

  const channels = Math.max(1, Math.min(2, buffer.numberOfChannels || 1));
  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    const rand = makeXorshift(ch === 0 ? 0x2545f491 : 0x6c8e9cf5);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const white = rand();
      if (i < predelay) {
        data[i] = 0;
        continue;
      }
      const t = (i - predelay) / sr;
      const progress = i / length;
      const cutoff = 9500 * Math.pow(1600 / 9500, progress);
      const a = Math.exp((-2 * Math.PI * cutoff) / sr);
      lp = (1 - a) * white + a * lp;
      const env = Math.exp(-t * decayRate);
      const fadeIn = Math.min(1, t / 0.003);
      data[i] = lp * env * fadeIn;
    }
    for (const [time, amp] of earlyReflections[ch % 2]) {
      const idx = Math.floor((time + ROOM_PREDELAY_SEC) * sr);
      if (idx < length) data[idx] += amp * Math.exp(-time * decayRate);
    }
  }
}

function safeDisconnect(node: AudioNode): void {
  try {
    if (typeof node.disconnect === "function") node.disconnect();
  } catch {
    // Already disconnected / mock node.
  }
}

// -----------------------------------------------------------------------------
// Engine
// -----------------------------------------------------------------------------

/** One side's aggregated cue counts inside a tick batch. */
interface SideBatch {
  produced: number;
  transformedValues: number[];
  accumulateCharges: number;
  accumulateReleases: number[];
  shields: number[];
  damages: DamageCueInput[];
  slows: SlowCueInput[];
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

function emptySideBatch(): SideBatch {
  return {
    produced: 0,
    transformedValues: [],
    accumulateCharges: 0,
    accumulateReleases: [],
    shields: [],
    damages: [],
    slows: [],
    overheats: 0,
    spills: 0,
    clashes: 0,
    clashTotals: [],
    blocked: 0,
    altFlips: 0,
    splits: [],
    manaGains: 0,
    portalWarps: 0,
    wrapperEchoes: [],
    shuttleSlides: [],
    skims: 0,
    combines: [],
    syncReleases: 0,
    retaliations: [],
    overflowRecycles: [],
    resonances: [],
    momentumSteps: [],
  };
}

const DAMAGE_KINDS: ReadonlySet<string> = new Set(["damage", "hit", "attack", "impact", "deal_damage"]);

/** `side` / `owner` naming the rival machine (`"enemy"` / `"rival"` / `"opponent"`). */
function isRivalSide(ev: AudioEventLike): boolean {
  const who = ev.side ?? ev.owner;
  return who === "enemy" || who === "rival" || who === "opponent";
}

/** Keeps only finite, non-negative phase starts; `null` when nothing usable was given. */
function sanitizePhaseTimings(
  raw: Partial<Record<TickPhaseName, number>> | undefined,
): Partial<Record<TickPhaseName, number>> | null {
  if (!raw) return null;
  const out: Partial<Record<TickPhaseName, number>> = {};
  let any = false;
  for (const phase of TICK_PHASE_NAMES) {
    const ms = raw[phase];
    if (typeof ms === "number" && Number.isFinite(ms) && ms >= 0) {
      out[phase] = ms;
      any = true;
    }
  }
  return any ? out : null;
}

/**
 * Start (seconds) of `phase` in a dynamic timeline. A phase that was skipped visually falls back
 * to the latest earlier phase that plays (or the first one that plays, else `0`).
 */
function resolvePhaseStartSec(timings: Partial<Record<TickPhaseName, number>>, phase: TickPhaseName): number {
  const idx = TICK_PHASE_NAMES.indexOf(phase);
  for (let i = idx; i >= 0; i--) {
    const ms = timings[TICK_PHASE_NAMES[i]];
    if (ms !== undefined) return ms / 1000;
  }
  for (const name of TICK_PHASE_NAMES) {
    const ms = timings[name];
    if (ms !== undefined) return ms / 1000;
  }
  return 0;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetIn: GainNode | null = null;
  private wetReturn: GainNode | null = null;
  /** Master room highpass (20 Hz normal → 145 Hz distant). */
  private roomHighpass: BiquadFilterNode | null = null;
  /** Single master air lowpass (12 dB/oct; 15 kHz normal → 1.2 kHz distant). */
  private airLowpass: BiquadFilterNode | null = null;
  private distant = false;
  private noiseBuffer: AudioBuffer | null = null;

  private muted: boolean;
  private volume: number;
  private readonly persistMuteKey: string | null;
  private readonly hoverThrottleMs: number;
  private readonly createContext: () => AudioContext | null;
  private readonly now: () => number;
  private readonly random: () => number;

  private lastHoverMs = Number.NEGATIVE_INFINITY;
  private unlockListenersBound = false;
  private readonly handleUserGesture: () => void;

  constructor(options: SoundEngineOptions = {}) {
    this.volume = clamp(options.volume ?? 0.72, 0, 1);
    this.persistMuteKey = options.persistMuteKey ?? null;
    const persisted = this.persistMuteKey ? readPersistedMute(this.persistMuteKey) : null;
    this.muted = Boolean(options.muted ?? persisted ?? false);
    this.hoverThrottleMs = Math.max(0, options.hoverThrottleMs ?? 65);
    this.createContext = options.createContext ?? defaultCreateAudioContext;
    this.now = options.now ?? defaultNow;
    this.random = options.random ?? Math.random;

    this.handleUserGesture = () => {
      this.unbindUnlockListeners();
      if (!this.muted) {
        this.unlock();
      }
    };
  }

  // ---------------------------------------------------------------------------
  // State & Lifecycle
  // ---------------------------------------------------------------------------

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    const next = Boolean(muted);
    if (this.muted === next) return;
    this.muted = next;
    if (this.persistMuteKey) writePersistedMute(this.persistMuteKey, next);
    this.syncMasterGain();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  getVolume(): number {
    return this.volume;
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.volume = clamp(volume, 0, 1);
    this.syncMasterGain();
  }

  /**
   * Explicitly initializes and resumes the AudioContext if available.
   * Safe to call from any user gesture handler or ignored in SSR/Node.
   */
  unlock(): boolean {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    this.resumeIfSuspended(ctx);
    return true;
  }

  /** Releases listeners and closes the AudioContext (useful for teardown/tests). */
  dispose(): void {
    this.unbindUnlockListeners();
    const ctx = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.dryBus = null;
    this.wetIn = null;
    this.wetReturn = null;
    this.roomHighpass = null;
    this.airLowpass = null;
    this.noiseBuffer = null;
    if (ctx && typeof ctx.close === "function") {
      try {
        const result = ctx.close();
        if (result && typeof result.catch === "function") result.catch(() => undefined);
      } catch {
        // Ignore close errors in mock/suspended environments
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      this.resumeIfSuspended(this.ctx);
      return this.ctx;
    }

    const ctx = this.createContext();
    if (!ctx) return null;

    try {
      this.buildMasterChain(ctx);
    } catch {
      // A broken/partial Web Audio implementation: stay silent rather than throw.
      this.masterGain = null;
      this.dryBus = null;
      this.wetIn = null;
      this.wetReturn = null;
      this.roomHighpass = null;
      this.airLowpass = null;
      return null;
    }

    this.ctx = ctx;
    this.resumeIfSuspended(ctx);
    return ctx;
  }

  private buildMasterChain(ctx: AudioContext): void {
    const t0 = ctx.currentTime;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(this.effectiveGain(), t0);

    const dryBus = ctx.createGain();
    dryBus.gain.setValueAtTime(1, t0);
    dryBus.connect(masterGain);

    // Remove inaudible sub-sonic energy so the 808 drops stay tight under the compressor.
    const subsonic = ctx.createBiquadFilter();
    subsonic.type = "highpass";
    subsonic.frequency.setValueAtTime(24, t0);
    subsonic.Q.setValueAtTime(0.7, t0);

    // Warm tilt: gently tame the top octave like analog hardware.
    const warmShelf = ctx.createBiquadFilter();
    warmShelf.type = "highshelf";
    warmShelf.frequency.setValueAtTime(7000, t0);
    warmShelf.gain?.setValueAtTime(-2.5, t0);

    // Room highpass: transparent at 20 Hz, sheds low thump/mud when distant.
    const roomHp = ctx.createBiquadFilter();
    roomHp.type = "highpass";
    roomHp.frequency.setValueAtTime(this.distant ? DISTANT_HIGHPASS_HZ : NORMAL_HIGHPASS_HZ, t0);
    roomHp.Q.setValueAtTime(HIGHPASS_Q, t0);

    // Single gentle 12 dB/oct air lowpass: transparent at 15 kHz, warmly softened when distant.
    const airLp = ctx.createBiquadFilter();
    airLp.type = "lowpass";
    airLp.frequency.setValueAtTime(this.distant ? DISTANT_CUTOFF_HZ : NORMAL_CUTOFF_HZ, t0);
    airLp.Q.setValueAtTime(this.distant ? DISTANT_Q : NORMAL_Q, t0);

    // Glue compressor / soft limiter so dense ticks stay punchy without clipping.
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.setValueAtTime(-15, t0);
    glue.knee.setValueAtTime(10, t0);
    glue.ratio.setValueAtTime(4.5, t0);
    glue.attack.setValueAtTime(0.003, t0);
    glue.release.setValueAtTime(0.14, t0);

    masterGain.connect(subsonic);
    subsonic.connect(warmShelf);
    warmShelf.connect(roomHp);
    roomHp.connect(airLp);
    airLp.connect(glue);
    glue.connect(ctx.destination);

    this.masterGain = masterGain;
    this.dryBus = dryBus;
    this.roomHighpass = roomHp;
    this.airLowpass = airLp;
    this.wetIn = this.buildRoomReverb(ctx, masterGain);
  }

  /** Builds the procedural velvet-room send. Returns its input, or null if unsupported. */
  private buildRoomReverb(ctx: AudioContext, output: AudioNode): GainNode | null {
    if (typeof ctx.createConvolver !== "function" || typeof ctx.createBuffer !== "function") {
      return null;
    }
    try {
      const sr = ctx.sampleRate || 44100;
      const length = Math.max(256, Math.floor(sr * (ROOM_SECONDS + ROOM_PREDELAY_SEC)));
      const impulse = ctx.createBuffer(2, length, sr);
      fillRoomImpulse(impulse);

      const convolver = ctx.createConvolver();
      convolver.normalize = true;
      convolver.buffer = impulse;

      const wetIn = ctx.createGain();
      wetIn.gain.setValueAtTime(1, ctx.currentTime);
      // Darken the send slightly before the room: velvet, never splashy.
      const sendTone = ctx.createBiquadFilter();
      sendTone.type = "lowpass";
      sendTone.frequency.setValueAtTime(6500, ctx.currentTime);
      sendTone.Q.setValueAtTime(0.5, ctx.currentTime);
      const wetReturn = ctx.createGain();
      wetReturn.gain.setValueAtTime(this.wetReturnLevel(), ctx.currentTime);

      wetIn.connect(sendTone);
      sendTone.connect(convolver);
      convolver.connect(wetReturn);
      wetReturn.connect(output);
      this.wetReturn = wetReturn;
      return wetIn;
    } catch {
      return null;
    }
  }

  private resumeIfSuspended(ctx: AudioContext): void {
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      this.bindUnlockListeners();
      try {
        const result = ctx.resume();
        if (result && typeof result.catch === "function") {
          result.catch(() => {
            // Browser blocked autoplay before user gesture; gesture listener will retry.
          });
        }
      } catch {
        // Safe no-op
      }
    }
  }

  private bindUnlockListeners(): void {
    if (this.unlockListenersBound) return;
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
      return;
    }
    this.unlockListenersBound = true;
    window.addEventListener("pointerdown", this.handleUserGesture, {
      passive: true,
      once: true,
    });
    window.addEventListener("keydown", this.handleUserGesture, {
      passive: true,
      once: true,
    });
  }

  private unbindUnlockListeners(): void {
    if (!this.unlockListenersBound) return;
    this.unlockListenersBound = false;
    if (typeof window === "undefined" || typeof window.removeEventListener !== "function") {
      return;
    }
    window.removeEventListener("pointerdown", this.handleUserGesture);
    window.removeEventListener("keydown", this.handleUserGesture);
  }

  private effectiveGain(): number {
    if (this.muted) return 0;
    return this.volume * (this.distant ? DISTANT_VOLUME_SCALE : 1);
  }

  private wetReturnLevel(): number {
    return NORMAL_WET_RETURN * (this.distant ? DISTANT_WET_SCALE : 1);
  }

  /** Smoothly ramps `param` from its current value to `target` over `seconds`. */
  private rampParam(param: AudioParam, target: number, seconds: number, exponential = false): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const current = param.value;
    if (typeof param.cancelScheduledValues === "function") param.cancelScheduledValues(now);
    param.setValueAtTime(Number.isFinite(current) ? current : target, now);
    if (exponential && current > 0 && target > 0) param.exponentialRampToValueAtTime(target, now + seconds);
    else param.linearRampToValueAtTime(target, now + seconds);
  }

  // ---------------------------------------------------------------------------
  // Distant (victory-lap) mode
  // ---------------------------------------------------------------------------

  /**
   * Post-game Watch "next room" mix: ramps the single master air lowpass to
   * {@link DISTANT_CUTOFF_HZ} (Q {@link DISTANT_Q}, 12 dB/oct) and the room highpass to
   * {@link DISTANT_HIGHPASS_HZ} (warm, recognizable, no low crackle), scales the master volume by
   * {@link DISTANT_VOLUME_SCALE} and boosts the velvet reverb return by {@link DISTANT_WET_SCALE}
   * over 200 ms. `false` restores the bright, full, normal mix. Safe before the AudioContext
   * exists (applied when it is built).
   */
  setDistantMode(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.distant === next) return;
    this.distant = next;
    if (!this.ctx) return;
    try {
      if (this.masterGain) this.rampParam(this.masterGain.gain, this.effectiveGain(), DISTANT_RAMP_SEC);
      if (this.airLowpass) {
        const lp = this.airLowpass;
        this.rampParam(lp.frequency, next ? DISTANT_CUTOFF_HZ : NORMAL_CUTOFF_HZ, DISTANT_RAMP_SEC, true);
        this.rampParam(lp.Q, next ? DISTANT_Q : NORMAL_Q, DISTANT_RAMP_SEC);
      }
      if (this.roomHighpass) {
        this.rampParam(
          this.roomHighpass.frequency,
          next ? DISTANT_HIGHPASS_HZ : NORMAL_HIGHPASS_HZ,
          DISTANT_RAMP_SEC,
          true,
        );
      }
      if (this.wetReturn) this.rampParam(this.wetReturn.gain, this.wetReturnLevel(), DISTANT_RAMP_SEC);
    } catch {
      // Partial Web Audio implementations: stay silent rather than throw.
    }
  }

  isDistantMode(): boolean {
    return this.distant;
  }

  /** De-clicked master gain change (12 ms ramp). */
  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const gainParam = this.masterGain.gain;
    const current = gainParam.value;
    if (typeof gainParam.cancelScheduledValues === "function") {
      gainParam.cancelScheduledValues(now);
    }
    gainParam.setValueAtTime(Number.isFinite(current) ? current : 0, now);
    gainParam.linearRampToValueAtTime(this.effectiveGain(), now + 0.012);
  }

  private prepareCue(offsetSec = 0): { ctx: AudioContext; t: number } | null {
    if (this.muted || this.volume <= 0) return null;
    const ctx = this.ensureContext();
    if (!ctx || !this.dryBus) return null;
    const safeOffset = Number.isFinite(offsetSec) ? Math.max(0, offsetSec) : 0;
    return { ctx, t: ctx.currentTime + safeOffset };
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;

    const sampleRate = ctx.sampleRate || 44100;
    const frameCount = Math.max(256, Math.floor(sampleRate * NOISE_DURATION_SEC));
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    const rand = makeXorshift(0x13579bdf);
    for (let i = 0; i < frameCount; i++) data[i] = rand();

    this.noiseBuffer = buffer;
    return buffer;
  }

  // ---------------------------------------------------------------------------
  // Organic micro-variation
  // ---------------------------------------------------------------------------

  /** Multiplicative jitter factor in [1 − amount, 1 + amount]. */
  private vary(amount = MECH_JITTER): number {
    const r = clamp(this.random(), 0, 1);
    return 1 + (r * 2 - 1) * amount;
  }

  /** Small random stereo nudge in [−spread, spread]. */
  private nudge(spread: number): number {
    const r = clamp(this.random(), 0, 1);
    return (r * 2 - 1) * spread;
  }

  // ---------------------------------------------------------------------------
  // Synthesis Primitives
  // ---------------------------------------------------------------------------

  /** Routes a finished voice to the dry bus (optionally panned) and the room send. */
  private routeVoice(
    ctx: AudioContext,
    voiceOut: AudioNode,
    routing: VoiceRouting,
    start: number,
    nodes: AudioNode[],
  ): void {
    if (!this.dryBus) return;
    let out: AudioNode = voiceOut;

    const pan = clamp(routing.pan ?? 0, -1, 1);
    if (Math.abs(pan) > 0.001 && typeof ctx.createStereoPanner === "function") {
      try {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(pan, start);
        voiceOut.connect(panner);
        out = panner;
        nodes.push(panner);
      } catch {
        out = voiceOut;
      }
    }

    out.connect(this.dryBus);

    const wet = clamp(routing.wet ?? 0, 0, 1);
    if (wet > 0 && this.wetIn) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(wet, start);
      out.connect(send);
      send.connect(this.wetIn);
      nodes.push(send);
    }
  }

  /** Disconnects a voice's private nodes once its source has finished. */
  private scheduleCleanup(source: AudioScheduledSourceNode, nodes: AudioNode[]): void {
    try {
      source.onended = () => {
        for (const node of nodes) safeDisconnect(node);
      };
    } catch {
      // Mock nodes without onended support.
    }
  }

  private applyEnvelope(
    param: AudioParam,
    start: number,
    attack: number,
    peak: number,
    end: number,
  ): void {
    param.setValueAtTime(MIN_GAIN, start);
    param.linearRampToValueAtTime(Math.max(MIN_GAIN * 2, peak), start + attack);
    param.exponentialRampToValueAtTime(MIN_GAIN, Math.max(start + attack + 0.001, end));
  }

  /** Single oscillator with pitch glide, optional filter sweep and percussive envelope. */
  private tone(ctx: AudioContext, spec: ToneSpec): void {
    if (!this.dryBus) return;

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const nodes: AudioNode[] = [osc, env];
    const start = spec.startTime;
    const dur = Math.max(0.008, spec.duration);
    const attack = clamp(spec.attack ?? 0.002, 0.0005, dur * 0.45);

    osc.type = spec.type;
    osc.frequency.setValueAtTime(Math.max(20, spec.freq), start);
    if (spec.endFreq !== undefined && spec.endFreq !== spec.freq) {
      const glideEnd = start + clamp(spec.pitchTime ?? dur, 0.002, dur);
      const target = Math.max(20, spec.endFreq);
      if (spec.pitchCurve === "linear") {
        osc.frequency.linearRampToValueAtTime(target, glideEnd);
      } else {
        osc.frequency.exponentialRampToValueAtTime(target, glideEnd);
      }
    }
    if (spec.detune !== undefined && osc.detune) {
      osc.detune.setValueAtTime(spec.detune, start);
    }

    this.applyEnvelope(env.gain, start, attack, spec.gain, start + dur);

    if (spec.filterType && spec.filterFreq !== undefined) {
      const filter = ctx.createBiquadFilter();
      nodes.push(filter);
      filter.type = spec.filterType;
      filter.frequency.setValueAtTime(clamp(spec.filterFreq, 20, 20000), start);
      if (spec.filterEndFreq !== undefined && spec.filterEndFreq !== spec.filterFreq) {
        filter.frequency.exponentialRampToValueAtTime(
          clamp(spec.filterEndFreq, 20, 20000),
          start + dur,
        );
      }
      if (spec.q !== undefined) filter.Q.setValueAtTime(spec.q, start);
      osc.connect(filter);
      filter.connect(env);
    } else {
      osc.connect(env);
    }

    this.routeVoice(ctx, env, spec, start, nodes);
    osc.start(start);
    osc.stop(start + dur + 0.02);
    this.scheduleCleanup(osc, nodes);
  }

  /** Filtered noise burst read from a random point of the shared buffer (natural grain). */
  private noise(ctx: AudioContext, spec: NoiseSpec): void {
    if (!this.dryBus) return;

    const source = ctx.createBufferSource();
    const buffer = this.getNoiseBuffer(ctx);
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    const nodes: AudioNode[] = [source, filter, env];
    const start = spec.startTime;
    const dur = Math.max(0.004, spec.duration);
    const attack = clamp(spec.attack ?? 0.001, 0.0005, dur * 0.4);

    filter.type = spec.filterType;
    filter.frequency.setValueAtTime(clamp(spec.filterFreq, 40, 20000), start);
    if (spec.filterEndFreq !== undefined && spec.filterEndFreq !== spec.filterFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        clamp(spec.filterEndFreq, 40, 20000),
        start + dur,
      );
    }
    if (spec.q !== undefined) filter.Q.setValueAtTime(spec.q, start);

    this.applyEnvelope(env.gain, start, attack, spec.gain, start + dur);

    source.connect(filter);
    filter.connect(env);
    this.routeVoice(ctx, env, spec, start, nodes);

    const bufferDur = buffer.duration || NOISE_DURATION_SEC;
    const maxOffset = Math.max(0, bufferDur - dur - 0.03);
    const offset = maxOffset > 0 ? clamp(this.random(), 0, 1) * maxOffset : 0;
    source.start(start, offset);
    source.stop(start + dur + 0.02);
    this.scheduleCleanup(source, nodes);
  }

  /**
   * Bandpass noise burst whose amplitude "sputters": a smooth triangle LFO modulates a gain
   * stage between `1 − depth` and 1 (no hard gating, so no clicks), under a percussive envelope.
   */
  private sputterNoise(
    ctx: AudioContext,
    spec: VoiceRouting & {
      startTime: number;
      duration: number;
      gain: number;
      filterFreq: number;
      filterEndFreq: number;
      q: number;
      sputterHz: number;
      depth: number;
    },
  ): void {
    if (!this.dryBus) return;

    const source = ctx.createBufferSource();
    const buffer = this.getNoiseBuffer(ctx);
    source.buffer = buffer;
    const band = ctx.createBiquadFilter();
    const sputter = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    const env = ctx.createGain();
    const nodes: AudioNode[] = [source, band, sputter, lfo, lfoDepth, env];
    const start = spec.startTime;
    const dur = Math.max(0.01, spec.duration);
    const depth = clamp(spec.depth, 0, 0.95);

    band.type = "bandpass";
    band.frequency.setValueAtTime(clamp(spec.filterFreq, 40, 20000), start);
    band.frequency.exponentialRampToValueAtTime(clamp(spec.filterEndFreq, 40, 20000), start + dur);
    band.Q.setValueAtTime(spec.q, start);

    // Sputter gain swings between (1 − depth) and 1 around its (1 − depth / 2) centre.
    sputter.gain.setValueAtTime(1 - depth / 2, start);
    lfo.type = "triangle";
    lfo.frequency.setValueAtTime(clamp(spec.sputterHz, 1, 400), start);
    lfoDepth.gain.setValueAtTime(depth / 2, start);
    lfo.connect(lfoDepth);
    lfoDepth.connect(sputter.gain);

    this.applyEnvelope(env.gain, start, 0.002, spec.gain, start + dur);

    source.connect(band);
    band.connect(sputter);
    sputter.connect(env);
    this.routeVoice(ctx, env, spec, start, nodes);

    const bufferDur = buffer.duration || NOISE_DURATION_SEC;
    const maxOffset = Math.max(0, bufferDur - dur - 0.03);
    const offset = maxOffset > 0 ? clamp(this.random(), 0, 1) * maxOffset : 0;
    const stopAt = start + dur + 0.02;
    source.start(start, offset);
    lfo.start(start);
    source.stop(stopAt);
    lfo.stop(stopAt);
    this.scheduleCleanup(source, nodes);
  }

  /**
   * Two-operator FM bell: Rhodes / marimba / kalimba / glass depending on ratio.
   * The FM index decays quickly so each strike is bright and then settles into a warm,
   * near-sinusoidal tail. The carrier oscillator is always created first.
   */
  private bell(ctx: AudioContext, spec: BellSpec): void {
    if (!this.dryBus) return;

    const start = spec.startTime;
    const dur = Math.max(0.03, spec.duration);
    const freq = Math.max(20, spec.freq);
    const ratio = spec.ratio ?? 1;
    const index = Math.max(0, spec.index ?? 1.2);
    const indexDecay = clamp(spec.indexDecay ?? dur * 0.3, 0.005, dur);
    const attack = clamp(spec.attack ?? 0.0015, 0.0005, dur * 0.3);

    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const modDepth = ctx.createGain();
    const env = ctx.createGain();
    const nodes: AudioNode[] = [carrier, modulator, modDepth, env];

    carrier.type = "sine";
    carrier.frequency.setValueAtTime(freq, start);
    modulator.type = "sine";
    modulator.frequency.setValueAtTime(freq * ratio, start);
    if (spec.detune !== undefined) {
      carrier.detune?.setValueAtTime(spec.detune, start);
      modulator.detune?.setValueAtTime(spec.detune, start);
    }

    const peakDeviation = Math.max(MIN_GAIN * 2, freq * index);
    modDepth.gain.setValueAtTime(peakDeviation, start);
    modDepth.gain.exponentialRampToValueAtTime(
      Math.max(MIN_GAIN, peakDeviation * 0.03),
      start + indexDecay,
    );
    modulator.connect(modDepth);
    modDepth.connect(carrier.frequency);

    this.applyEnvelope(env.gain, start, attack, spec.gain, start + dur);
    carrier.connect(env);

    let sum: AudioNode = env;
    if (spec.lowpass !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(clamp(spec.lowpass, 200, 20000), start);
      filter.Q.setValueAtTime(0.6, start);
      env.connect(filter);
      sum = filter;
      nodes.push(filter);
    }

    let partial: OscillatorNode | null = null;
    const harmonic = spec.harmonic ?? 0;
    if (harmonic > 0 && freq * 2 < 18000) {
      partial = ctx.createOscillator();
      const partialEnv = ctx.createGain();
      nodes.push(partial, partialEnv);
      partial.type = "sine";
      partial.frequency.setValueAtTime(freq * 2, start);
      if (spec.detune !== undefined) partial.detune?.setValueAtTime(spec.detune, start);
      this.applyEnvelope(
        partialEnv.gain,
        start,
        attack,
        spec.gain * harmonic,
        start + Math.max(0.02, dur * 0.28),
      );
      partial.connect(partialEnv);
      partialEnv.connect(sum);
    }

    this.routeVoice(ctx, sum, spec, start, nodes);

    const stopAt = start + dur + 0.02;
    carrier.start(start);
    modulator.start(start);
    carrier.stop(stopAt);
    modulator.stop(stopAt);
    if (partial) {
      partial.start(start);
      partial.stop(start + Math.max(0.02, dur * 0.28) + 0.02);
    }
    this.scheduleCleanup(carrier, nodes);
  }

  // ---------------------------------------------------------------------------
  // UI / Action Phase Cues (tactile foley)
  // ---------------------------------------------------------------------------

  /** Lifting a piece to drag: crisp upward lift-click + tiny muted rising body tap. */
  playPickup(): void {
    const ready = this.prepareCue();
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const cutoff = this.vary();
    const pan = this.nudge(0.08);

    this.noise(ctx, {
      startTime: t,
      duration: 0.01,
      attack: 0.0006,
      gain: 0.13,
      filterType: "bandpass",
      filterFreq: 1800 * cutoff,
      q: 4.5,
      wet: WET.click,
      pan,
    });
    this.tone(ctx, {
      type: "triangle",
      freq: 260 * pitch,
      endFreq: 340 * pitch,
      pitchTime: 0.02,
      startTime: t + 0.003,
      duration: 0.032,
      attack: 0.0015,
      gain: 0.1,
      filterType: "lowpass",
      filterFreq: 900 * cutoff,
      q: 0.7,
      wet: WET.click,
      pan,
    });
  }

  /**
   * Camera-shutter / rotary detent: a super-tight 6 ms high-passed impulse, then 14 ms
   * later a damped anodized body click with a fast 240 → 110 Hz drop.
   */
  playRotate(): void {
    const ready = this.prepareCue();
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const cutoff = this.vary();
    const pan = this.nudge(0.08);

    // Layer 1: shutter impulse
    this.noise(ctx, {
      startTime: t,
      duration: 0.006,
      attack: 0.0005,
      gain: 0.16,
      filterType: "highpass",
      filterFreq: 3200 * cutoff,
      q: 0.9,
      wet: WET.click,
      pan,
    });
    // Layer 2: woody/anodized body click
    this.tone(ctx, {
      type: "triangle",
      freq: 240 * pitch,
      endFreq: 110 * pitch,
      pitchTime: 0.018,
      startTime: t + 0.014,
      duration: 0.028,
      attack: 0.0008,
      gain: 0.17,
      filterType: "lowpass",
      filterFreq: 1400 * cutoff,
      q: 0.8,
      wet: WET.click,
      pan,
    });
    // Woody grain riding on the body click
    this.noise(ctx, {
      startTime: t + 0.014,
      duration: 0.01,
      attack: 0.0006,
      gain: 0.05,
      filterType: "bandpass",
      filterFreq: 950 * cutoff,
      q: 3,
      wet: WET.click,
      pan,
    });
  }

  /**
   * Keycap / magnetic socket thock: machined brass contact click, keycap body resonance,
   * warm 150 → 58 Hz sub thump, and a tiny confirmation sparkle.
   */
  playPlace(): void {
    const ready = this.prepareCue();
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const cutoff = this.vary();
    const pan = this.nudge(0.06);

    // Crisp brass contact
    this.noise(ctx, {
      startTime: t,
      duration: 0.009,
      attack: 0.0005,
      gain: 0.17,
      filterType: "bandpass",
      filterFreq: 2400 * cutoff,
      q: 3.2,
      wet: WET.click,
      pan,
    });
    // Keycap body resonance (the "thock")
    this.noise(ctx, {
      startTime: t + 0.003,
      duration: 0.03,
      attack: 0.0015,
      gain: 0.1,
      filterType: "bandpass",
      filterFreq: 430 * cutoff,
      q: 2.4,
      wet: WET.click,
      pan,
    });
    // Warm sub-body thump
    this.tone(ctx, {
      type: "sine",
      freq: 150 * pitch,
      endFreq: 58,
      pitchTime: 0.045,
      startTime: t + 0.003,
      duration: 0.065,
      attack: 0.0015,
      gain: 0.34,
      wet: 0.04,
    });
    // 2nd-harmonic body so the thump reads on small laptop speakers
    this.tone(ctx, {
      type: "triangle",
      freq: 300 * pitch,
      endFreq: 120,
      pitchTime: 0.03,
      startTime: t + 0.003,
      duration: 0.04,
      attack: 0.0015,
      gain: 0.07,
      filterType: "lowpass",
      filterFreq: 760 * cutoff,
      wet: WET.click,
      pan,
    });
    // Tiny confirmation sparkle
    this.bell(ctx, {
      freq: 1567.98, // G6
      startTime: t + 0.028,
      duration: 0.16,
      gain: 0.028,
      ratio: 2,
      index: 0.6,
      indexDecay: 0.03,
      wet: WET.bell,
      pan: pan + 0.15,
    });
  }

  /** Brushed glide-snap: quick airy slide then a lighter tactile settle than place. */
  playMove(): void {
    const ready = this.prepareCue();
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const cutoff = this.vary();
    const pan = this.nudge(0.1);

    // Brushed glide
    this.noise(ctx, {
      startTime: t,
      duration: 0.04,
      attack: 0.012,
      gain: 0.075,
      filterType: "bandpass",
      filterFreq: 1250 * cutoff,
      filterEndFreq: 2600 * cutoff,
      q: 1.8,
      wet: WET.click,
      pan: pan - 0.08,
    });
    // Settle snap
    this.noise(ctx, {
      startTime: t + 0.038,
      duration: 0.008,
      attack: 0.0005,
      gain: 0.12,
      filterType: "bandpass",
      filterFreq: 2100 * cutoff,
      q: 3,
      wet: WET.click,
      pan,
    });
    this.tone(ctx, {
      type: "sine",
      freq: 190 * pitch,
      endFreq: 92 * pitch,
      pitchTime: 0.03,
      startTime: t + 0.038,
      duration: 0.045,
      attack: 0.0012,
      gain: 0.18,
      wet: WET.click,
      pan,
    });
  }

  /** Soft spring-release pop: airy click + downward muted 280 → 140 Hz body. */
  playRemove(): void {
    const ready = this.prepareCue();
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary(0.02);

    this.noise(ctx, {
      startTime: t,
      duration: 0.008,
      attack: 0.0005,
      gain: 0.09,
      filterType: "highpass",
      filterFreq: 4200,
      q: 0.7,
      wet: WET.click,
    });
    this.tone(ctx, {
      type: "triangle",
      freq: 280 * pitch,
      endFreq: 140 * pitch,
      pitchTime: 0.04,
      startTime: t + 0.004,
      duration: 0.06,
      attack: 0.0015,
      gain: 0.13,
      filterType: "lowpass",
      filterFreq: 900,
      q: 0.7,
      wet: WET.body,
    });
    // Little springy "pop" overtone
    this.tone(ctx, {
      type: "sine",
      freq: 620 * pitch,
      endFreq: 400 * pitch,
      pitchTime: 0.02,
      startTime: t + 0.004,
      duration: 0.03,
      attack: 0.001,
      gain: 0.04,
      wet: WET.body,
    });
  }

  /** Mechanical ratchet / rewind double-tap with a descending E5 → B4 harmonic tap. */
  playUndo(): void {
    const ready = this.prepareCue();
    if (!ready) return;
    const { ctx, t } = ready;

    for (const [offset, cutoff] of [
      [0, 1500],
      [0.05, 1250],
    ] as const) {
      this.noise(ctx, {
        startTime: t + offset,
        duration: 0.008,
        attack: 0.0005,
        gain: 0.09,
        filterType: "bandpass",
        filterFreq: cutoff * this.vary(0.02),
        q: 3,
        wet: WET.click,
      });
    }
    this.bell(ctx, {
      freq: 659.25, // E5
      startTime: t + 0.002,
      duration: 0.12,
      gain: 0.07,
      ratio: 1,
      index: 1.1,
      indexDecay: 0.03,
      wet: 0.12,
      pan: 0.1,
    });
    this.bell(ctx, {
      freq: 493.88, // B4
      startTime: t + 0.052,
      duration: 0.17,
      gain: 0.075,
      ratio: 1,
      index: 1.0,
      indexDecay: 0.04,
      wet: 0.12,
      pan: -0.1,
    });
  }

  /** Warm muffled rubber bump (110 → 75 Hz), never harsh or buzzing. */
  playInvalid(): void {
    const ready = this.prepareCue();
    if (!ready) return;
    const { ctx, t } = ready;

    this.tone(ctx, {
      type: "sine",
      freq: 110,
      endFreq: 75,
      pitchTime: 0.08,
      startTime: t,
      duration: 0.12,
      attack: 0.004,
      gain: 0.28,
      filterType: "lowpass",
      filterFreq: 260,
      q: 0.6,
      wet: 0.04,
    });
    // Soft upper body so it reads on small speakers without buzzing
    this.tone(ctx, {
      type: "triangle",
      freq: 220,
      endFreq: 150,
      pitchTime: 0.05,
      startTime: t,
      duration: 0.06,
      attack: 0.004,
      gain: 0.05,
      filterType: "lowpass",
      filterFreq: 420,
      wet: 0.04,
    });
    // Rubber squish
    this.noise(ctx, {
      startTime: t + 0.002,
      duration: 0.04,
      attack: 0.005,
      gain: 0.05,
      filterType: "bandpass",
      filterFreq: 380,
      q: 1.6,
      wet: 0.04,
    });
  }

  /** Whisper-quiet tactile tick for hover feedback, throttled against rapid pointer sweeps. */
  playHover(): void {
    const nowMs = this.now();
    if (nowMs - this.lastHoverMs < this.hoverThrottleMs) return;

    const ready = this.prepareCue();
    if (!ready) return;
    this.lastHoverMs = nowMs;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const cutoff = this.vary();

    this.noise(ctx, {
      startTime: t,
      duration: 0.006,
      attack: 0.0005,
      gain: 0.04,
      filterType: "bandpass",
      filterFreq: 4200 * cutoff,
      q: 2.5,
    });
    this.tone(ctx, {
      type: "sine",
      freq: 2400 * pitch,
      startTime: t,
      duration: 0.008,
      attack: 0.0008,
      gain: 0.012,
    });
  }

  // ---------------------------------------------------------------------------
  // Simultaneous Drum-Machine Tick Cues
  // ---------------------------------------------------------------------------

  /** Ultra-tight warm analog rim / woodblock metronome pulse. */
  playTickPulse(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary(0.015);

    // Stick contact
    this.noise(ctx, {
      startTime: t,
      duration: 0.005,
      attack: 0.0004,
      gain: 0.07,
      filterType: "bandpass",
      filterFreq: 2200,
      q: 2.6,
      wet: 0.04,
    });
    // Woodblock resonance
    this.tone(ctx, {
      type: "triangle",
      freq: 1020 * pitch,
      endFreq: 860 * pitch,
      pitchTime: 0.01,
      startTime: t,
      duration: 0.03,
      attack: 0.0006,
      gain: 0.07,
      filterType: "bandpass",
      filterFreq: 1000,
      q: 4,
      wet: 0.04,
    });
    // Grounding body
    this.tone(ctx, {
      type: "sine",
      freq: 190 * pitch,
      endFreq: 140 * pitch,
      pitchTime: 0.02,
      startTime: t,
      duration: 0.024,
      attack: 0.0008,
      gain: 0.06,
    });
  }

  /** Soft muted wooden-felt pop when a generator emits an orb (grounded, zero ringing bell). */
  playProduce(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();

    this.tone(ctx, {
      type: "sine",
      freq: 196 * pitch,
      endFreq: 262 * pitch,
      pitchTime: 0.032,
      pitchCurve: "exp",
      startTime: t,
      duration: 0.055,
      attack: 0.002,
      gain: 0.052,
      filterType: "lowpass",
      filterFreq: 900,
      wet: 0.07,
      pan: -0.1,
    });
    // Soft felt mallet tick
    this.noise(ctx, {
      startTime: t,
      duration: 0.005,
      attack: 0.0005,
      gain: 0.022,
      filterType: "bandpass",
      filterFreq: 1800,
      q: 1.8,
      wet: WET.click,
    });
  }

  /**
   * Escalating warm marimba/wood-key pluck for value transforms (`+2`, `2×`, etc.).
   * Climbs the Lydian ladder cleanly in ONE crisp damped voice — musical without bell fatigue.
   */
  playTransform(toValue: number, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    const safeVal = Number.isFinite(toValue) ? Math.max(1, toValue) : 1;
    const lastRung = TRANSFORM_LADDER_HZ.length - 1;
    const rung = clamp(Math.round(Math.log2(safeVal) * 2), 0, lastRung);
    const target = TRANSFORM_LADDER_HZ[rung];
    const energy = rung / lastRung; // 0 → 1
    const pan = (rung % 2 === 0 ? -1 : 1) * (0.1 + energy * 0.14);

    // Single warm damped wooden-pluck voice (tight lowpass so high tiers stay silky, never piercing)
    this.bell(ctx, {
      freq: target,
      startTime: t + 0.012,
      duration: 0.16 + energy * 0.1,
      gain: 0.078 + energy * 0.018,
      ratio: 1,
      index: 0.75 + energy * 0.9,
      indexDecay: 0.028 + energy * 0.015,
      harmonic: 0.12 + energy * 0.14,
      lowpass: Math.min(2800, target * 2.8),
      wet: 0.14 + energy * 0.05,
      pan,
    });
    // Subtle lower wood-body anchor a fifth below (dry triangle, not a ringing bell)
    this.tone(ctx, {
      type: "triangle",
      freq: target * 0.5,
      startTime: t,
      duration: 0.065,
      attack: 0.003,
      gain: 0.036 + energy * 0.012,
      filterType: "lowpass",
      filterFreq: 1100,
      wet: 0.08,
      pan: -pan * 0.6,
    });
  }

  /** Subtle warm capacitor hum-swell + dry relay click (no high bell). */
  playAccumulateCharge(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    this.tone(ctx, {
      type: "triangle",
      freq: 196,
      endFreq: 310,
      pitchTime: 0.09,
      startTime: t,
      duration: 0.1,
      attack: 0.01,
      gain: 0.085,
      filterType: "bandpass",
      filterFreq: 560,
      filterEndFreq: 1400,
      q: 4,
      wet: 0.1,
    });
    this.noise(ctx, {
      startTime: t + 0.045,
      duration: 0.006,
      attack: 0.0005,
      gain: 0.028,
      filterType: "bandpass",
      filterFreq: 2200,
      q: 3,
      wet: WET.click,
    });
  }

  /** Rich warm synth chord swell + crisp transient when an accumulator discharges. */
  playAccumulateRelease(value: number, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    const power = clamp(finiteOr(value, 4) / 16, 0.25, 1);

    // Crisp release transient
    this.noise(ctx, {
      startTime: t,
      duration: 0.016,
      attack: 0.0005,
      gain: 0.08 + power * 0.05,
      filterType: "bandpass",
      filterFreq: 3200,
      q: 1.2,
      wet: 0.1,
    });
    // Sub punch
    this.tone(ctx, {
      type: "sine",
      freq: 120,
      endFreq: 52,
      pitchTime: 0.07,
      startTime: t,
      duration: 0.14,
      attack: 0.0015,
      gain: 0.18 + power * 0.08,
    });
    // Warm Cmaj7 (open voicing) swell: detuned saws through a closing lowpass
    const chord = [261.63, 392.0, 493.88, 659.25];
    chord.forEach((freq, idx) => {
      this.tone(ctx, {
        type: "sawtooth",
        freq,
        startTime: t + 0.004,
        duration: 0.32 + power * 0.1,
        attack: 0.022,
        gain: (0.03 + power * 0.012) * (idx === 0 ? 1.2 : 1),
        filterType: "lowpass",
        filterFreq: 1600 + power * 1400,
        filterEndFreq: 420,
        q: 1.2,
        detune: idx % 2 === 0 ? -6 : 6,
        wet: 0.32,
        pan: -0.3 + (idx / (chord.length - 1)) * 0.6,
      });
    });
    // Bell glint on top
    this.bell(ctx, {
      freq: 1318.51, // E6
      startTime: t + 0.01,
      duration: 0.28,
      gain: 0.03 + power * 0.015,
      ratio: 2,
      index: 0.8,
      indexDecay: 0.04,
      wet: WET.glass,
    });
  }

  /** Solid damped ceramic-brass barrier lock when a shield raises (warm low-mid, zero high wind-chimes). */
  playShield(value: number, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    const strength = clamp(finiteOr(value, 3) / 12, 0.25, 1);

    // Crisp pneumatic clamp click
    this.noise(ctx, {
      startTime: t,
      duration: 0.012,
      attack: 0.001,
      gain: 0.055,
      filterType: "bandpass",
      filterFreq: 2600,
      q: 2.2,
      wet: 0.08,
    });
    // Warm low-mid damped fifth chord (A3 + E4) — feels like a solid cobalt barrier locking shut
    this.tone(ctx, {
      type: "triangle",
      freq: 220, // A3
      startTime: t + 0.003,
      duration: 0.16 + strength * 0.06,
      attack: 0.004,
      gain: 0.08 + strength * 0.025,
      filterType: "lowpass",
      filterFreq: 1100 + strength * 400,
      wet: 0.14,
      pan: -0.18,
    });
    this.tone(ctx, {
      type: "sine",
      freq: 329.63, // E4 (warm fifth)
      startTime: t + 0.008,
      duration: 0.14 + strength * 0.05,
      attack: 0.004,
      gain: 0.058 + strength * 0.02,
      filterType: "lowpass",
      filterFreq: 1400,
      wet: 0.16,
      pan: 0.18,
    });
  }

  /**
   * Damage cue.
   * - hpLoss > 0: weighty 808 sub drop (130 → 38 Hz, deeper & longer with impact) + crack.
   *   Darker low-mid warning resonance when the player is hit, brighter punch on the rival.
   * - Fully blocked: metallic-glass ricochet ping.
   * - Partially blocked: deflection ping layered on a tighter punch.
   */
  playDamage(hpLoss: number, blocked: number, isPlayerHit: boolean, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    const safeLoss = Math.max(0, finiteOr(hpLoss, 0));
    const safeBlocked = Math.max(0, finiteOr(blocked, 0));

    // Fully blocked → ricochet ping
    if (safeLoss <= 0 && safeBlocked > 0) {
      const intensity = clamp(0.4 + Math.log2(1 + safeBlocked) * 0.18, 0.4, 1);
      this.bell(ctx, {
        freq: 1760, // A6
        startTime: t,
        duration: 0.3,
        gain: 0.09 * intensity,
        ratio: 2.76,
        index: 1.3,
        indexDecay: 0.04,
        wet: 0.28,
        pan: isPlayerHit ? -0.15 : 0.15,
      });
      // Ricochet "zing" glancing away
      this.tone(ctx, {
        type: "sine",
        freq: 2400,
        endFreq: 2150,
        startTime: t + 0.006,
        duration: 0.12,
        attack: 0.001,
        gain: 0.035 * intensity,
        wet: 0.3,
        pan: isPlayerHit ? 0.25 : -0.25,
      });
      this.noise(ctx, {
        startTime: t,
        duration: 0.012,
        attack: 0.0005,
        gain: 0.11 * intensity,
        filterType: "highpass",
        filterFreq: 4000,
        q: 1.2,
        wet: 0.12,
      });
      // Absorbed energy knock
      this.tone(ctx, {
        type: "sine",
        freq: 160,
        endFreq: 95,
        pitchTime: 0.03,
        startTime: t,
        duration: 0.05,
        attack: 0.0015,
        gain: 0.07 * intensity,
      });
      return;
    }

    const impactEnergy = Math.max(1, safeLoss + safeBlocked * 0.25);
    const intensity = clamp(0.38 + Math.log2(1 + impactEnergy) * 0.2, 0.38, 1);
    const partial = safeBlocked > 0;
    const tighten = partial ? 0.75 : 1;
    const subStart = isPlayerHit ? 108 : 130;
    const subEnd = 38 + (1 - intensity) * 18; // bigger hits drop deeper
    const subDur = (0.16 + intensity * 0.14) * tighten;

    // 808 sub drop (created first)
    this.tone(ctx, {
      type: "sine",
      freq: subStart,
      endFreq: subEnd,
      pitchTime: subDur * 0.55,
      startTime: t,
      duration: subDur,
      attack: 0.0015,
      gain: 0.34 * intensity,
    });
    // 2nd-harmonic knock so the punch reads on small speakers
    this.tone(ctx, {
      type: "triangle",
      freq: subStart * 2,
      endFreq: subEnd * 2,
      pitchTime: 0.04,
      startTime: t,
      duration: 0.06 * tighten,
      attack: 0.0012,
      gain: 0.09 * intensity,
      filterType: "lowpass",
      filterFreq: 650,
    });
    // Filtered transient crack
    this.noise(ctx, {
      startTime: t,
      duration: 0.02,
      attack: 0.0005,
      gain: 0.15 * intensity,
      filterType: "bandpass",
      filterFreq: isPlayerHit ? 1700 : 3000,
      q: 1.2,
      wet: 0.06,
    });
    this.noise(ctx, {
      startTime: t,
      duration: 0.007,
      attack: 0.0004,
      gain: 0.06 * intensity,
      filterType: "highpass",
      filterFreq: 5200,
      wet: 0.06,
    });

    if (isPlayerHit) {
      // Darker low-mid warning resonance
      this.tone(ctx, {
        type: "sawtooth",
        freq: 164.81, // E3
        endFreq: 98,
        pitchTime: 0.14,
        startTime: t + 0.004,
        duration: 0.17 * tighten,
        attack: 0.003,
        gain: 0.06 * intensity,
        filterType: "bandpass",
        filterFreq: 340,
        filterEndFreq: 200,
        q: 3.5,
        wet: 0.12,
      });
    } else {
      // Brighter triumphant punch on the rival
      this.bell(ctx, {
        freq: 783.99, // G5
        startTime: t + 0.012,
        duration: 0.16,
        gain: 0.045 * intensity,
        ratio: 1,
        index: 1.4,
        indexDecay: 0.03,
        wet: 0.2,
        pan: 0.18,
      });
    }

    if (partial) {
      // Deflection ping riding on top of the punch
      this.bell(ctx, {
        freq: 2093.0, // C7
        startTime: t + 0.004,
        duration: 0.14,
        gain: 0.04,
        ratio: 2.76,
        index: 1.0,
        indexDecay: 0.03,
        wet: 0.24,
        pan: isPlayerHit ? -0.2 : 0.2,
      });
    }
  }

  /** Icy crystalline descending bell cluster + airy frost whoosh (soft whoosh on miss). */
  playSlow(hit: boolean, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    if (hit) {
      const notes = [2093.0, 1760.0, 1318.51, 1174.66]; // C7 → A6 → E6 → D6
      notes.forEach((freq, idx) => {
        this.bell(ctx, {
          freq,
          startTime: t + idx * 0.03,
          duration: 0.42 - idx * 0.03,
          gain: 0.055 - idx * 0.006,
          ratio: 3.5,
          index: 0.7,
          indexDecay: 0.035,
          wet: WET.bloom,
          pan: idx % 2 === 0 ? -0.25 : 0.25,
        });
      });
      this.noise(ctx, {
        startTime: t,
        duration: 0.2,
        attack: 0.025,
        gain: 0.04,
        filterType: "bandpass",
        filterFreq: 7000,
        filterEndFreq: 3200,
        q: 1.4,
        wet: 0.34,
      });
    } else {
      this.noise(ctx, {
        startTime: t,
        duration: 0.14,
        attack: 0.02,
        gain: 0.03,
        filterType: "bandpass",
        filterFreq: 5200,
        filterEndFreq: 2400,
        q: 1.2,
        wet: 0.3,
      });
      this.bell(ctx, {
        freq: 1318.51,
        startTime: t + 0.02,
        duration: 0.18,
        gain: 0.018,
        ratio: 3.5,
        index: 0.5,
        indexDecay: 0.03,
        wet: WET.glass,
      });
    }
  }

  /** "Orb hit frozen glass": muted icy thud + crisp crystal tap + frost crackle. */
  playBlocked(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    // Muted icy thud (created first)
    this.tone(ctx, {
      type: "sine",
      freq: 180,
      endFreq: 88,
      pitchTime: 0.05,
      startTime: t,
      duration: 0.09,
      attack: 0.0015,
      gain: 0.16,
      filterType: "lowpass",
      filterFreq: 520,
      wet: 0.06,
    });
    // Frost crackle
    this.noise(ctx, {
      startTime: t + 0.002,
      duration: 0.025,
      attack: 0.0008,
      gain: 0.05,
      filterType: "highpass",
      filterFreq: 5200,
      wet: 0.12,
    });
    // Frozen crystal tap
    this.bell(ctx, {
      freq: 2637.02, // E7
      startTime: t + 0.006,
      duration: 0.14,
      gain: 0.03,
      ratio: 3.5,
      index: 0.5,
      indexDecay: 0.02,
      wet: 0.3,
    });
  }

  /** Punchy short thermal hiss + warm dual-interval hardware warning chime. */
  playOverheat(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    // Thermal hiss
    this.noise(ctx, {
      startTime: t,
      duration: 0.12,
      attack: 0.004,
      gain: 0.09,
      filterType: "bandpass",
      filterFreq: 4800,
      filterEndFreq: 2600,
      q: 0.7,
      wet: 0.1,
    });
    this.noise(ctx, {
      startTime: t,
      duration: 0.05,
      attack: 0.002,
      gain: 0.035,
      filterType: "highpass",
      filterFreq: 7000,
      wet: 0.1,
    });
    // Dual-interval warning chime: D6 → A5 (falling fourth — urgent, not grating)
    this.bell(ctx, {
      freq: 1174.66,
      startTime: t + 0.02,
      duration: 0.14,
      gain: 0.07,
      ratio: 2,
      index: 1.4,
      indexDecay: 0.03,
      lowpass: 3400,
      wet: 0.18,
      pan: 0.12,
    });
    this.bell(ctx, {
      freq: 880.0,
      startTime: t + 0.095,
      duration: 0.16,
      gain: 0.07,
      ratio: 2,
      index: 1.4,
      indexDecay: 0.03,
      lowpass: 3400,
      wet: 0.18,
      pan: -0.12,
    });
  }

  /** Gentle short airy release puff (downward bandpass noise sweep). */
  playSpill(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    this.noise(ctx, {
      startTime: t,
      duration: 0.11,
      attack: 0.01,
      gain: 0.07,
      filterType: "bandpass",
      filterFreq: 2600,
      filterEndFreq: 700,
      q: 1.3,
      wet: 0.12,
      pan: this.nudge(0.3),
    });
  }

  /**
   * Orb clash (~260 ms): two energy orbs collide, short-circuit and cancel each other out.
   *
   *  - 0–20 ms  Impact clack: a contact transient + twin ceramic FM pings a tritone apart
   *             (G6 / C#7, inharmonic 4.13 ratio), hard-panned apart like two marbles meeting.
   *  - 15–110 ms Short-circuit crackle: 4.5 → 1.8 kHz bandpass noise with a smooth triangle
   *             amplitude sputter, plus a pitch-dropping FM arc zap.
   *  - 40–240 ms Power-down dud: a damped triangle body bending 320 → 140 Hz ("both gone").
   *
   * `cancelledTotal` (sum of cancelled orb values) scales the punch gently; totals ≥
   * {@link ORB_CLASH_HEAVY_TOTAL} add an octave-down body. `emphasis` (0–1) softens echoes.
   */
  playOrbClash(cancelledTotal = 0, offsetSec = 0, emphasis = 1): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    const total = Math.max(0, finiteOr(cancelledTotal, 0));
    const weight = clamp(Math.log2(1 + total) / 5, 0, 1); // 0 → 31+
    const heavy = total >= ORB_CLASH_HEAVY_TOTAL;
    const level = clamp(finiteOr(emphasis, 1), 0.2, 1) * (0.86 + weight * 0.18);
    const pitch = this.vary(0.02);
    const side = this.nudge(0.06);
    const [pingLow, pingHigh] = ORB_CLASH_PING_HZ;

    // Impact clack — ceramic ping A (carrier created first), left
    this.bell(ctx, {
      freq: pingLow * pitch,
      startTime: t,
      duration: 0.075,
      gain: 0.1 * level,
      ratio: ORB_CLASH_PING_RATIO,
      index: 2.4,
      indexDecay: 0.012,
      lowpass: 9000,
      wet: 0.08,
      pan: -0.32 + side,
    });
    // Ceramic ping B a tritone up, right — 2 ms flam so both marbles are heard
    this.bell(ctx, {
      freq: pingHigh * pitch,
      startTime: t + 0.002,
      duration: 0.065,
      gain: 0.085 * level,
      ratio: ORB_CLASH_PING_RATIO,
      index: 2.1,
      indexDecay: 0.01,
      lowpass: 9000,
      wet: 0.08,
      pan: 0.32 + side,
    });
    // Contact transient: the hard "tick" of the collision itself
    this.noise(ctx, {
      startTime: t,
      duration: 0.014,
      attack: 0.0004,
      gain: 0.11 * level,
      filterType: "bandpass",
      filterFreq: 3800 * pitch,
      q: 4,
      wet: 0.04,
      pan: side,
    });

    // Short-circuit crackle — sputtering bandpass arc discharge
    const [crackleAt, crackleEnd] = ORB_CLASH_CRACKLE_SEC;
    this.sputterNoise(ctx, {
      startTime: t + crackleAt,
      duration: crackleEnd - crackleAt,
      gain: 0.075 * level,
      filterFreq: ORB_CLASH_CRACKLE_HZ[0],
      filterEndFreq: ORB_CLASH_CRACKLE_HZ[1],
      q: 2.4,
      sputterHz: ORB_CLASH_SPUTTER_HZ * this.vary(0.08),
      depth: 0.7,
      wet: 0.1,
      pan: -side,
    });
    // Pitch-drop zap riding the crackle
    this.arcZap(ctx, {
      freq: 2700 * pitch,
      startTime: t + 0.018,
      duration: 0.05,
      gain: 0.045 * level,
      wet: 0.08,
      pan: side * 2,
    });

    // Power-down dud — damped body bending down as both orbs vanish
    const [dudAt, dudEnd] = ORB_CLASH_DUD_SEC;
    const dudDur = dudEnd - dudAt;
    this.tone(ctx, {
      type: "triangle",
      freq: ORB_CLASH_DUD_HZ[0],
      endFreq: ORB_CLASH_DUD_HZ[1],
      pitchTime: dudDur * 0.8,
      startTime: t + dudAt,
      duration: dudDur,
      attack: 0.006,
      gain: (heavy ? 0.13 : 0.11) * level,
      filterType: "lowpass",
      filterFreq: 1400,
      filterEndFreq: 420,
      q: 1.1,
      wet: 0.12,
    });
    if (heavy) {
      // Fuller punch for big cancellations: an octave-down sine body under the dud
      this.tone(ctx, {
        type: "sine",
        freq: ORB_CLASH_DUD_HZ[0] / 2,
        endFreq: ORB_CLASH_DUD_HZ[1] / 2,
        pitchTime: dudDur * 0.7,
        startTime: t + dudAt,
        duration: dudDur * 0.85,
        attack: 0.006,
        gain: 0.08 * level,
        wet: 0.06,
      });
    }
  }

  /** @deprecated Use {@link playOrbClash}; kept as a value-less alias. */
  playClash(offsetSec = 0): void {
    this.playOrbClash(0, offsetSec);
  }

  /**
   * Alternator / switchgate flip: a crisp mechanical diverter latch — a tight high-passed
   * snap, a short 1.4 kHz → 900 Hz metal tongue, and a tiny low detent knock 12 ms later.
   */
  playAltFlip(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const pan = this.nudge(0.18);

    // Metal tongue (created first)
    this.tone(ctx, {
      type: "square",
      freq: 1400 * pitch,
      endFreq: 900 * pitch,
      pitchTime: 0.012,
      startTime: t,
      duration: 0.022,
      attack: 0.0005,
      gain: 0.045,
      filterType: "bandpass",
      filterFreq: 1800,
      q: 3.5,
      wet: WET.click,
      pan,
    });
    // Latch snap
    this.noise(ctx, {
      startTime: t,
      duration: 0.005,
      attack: 0.0004,
      gain: 0.1,
      filterType: "highpass",
      filterFreq: 4200,
      q: 1,
      wet: WET.click,
      pan,
    });
    // Detent knock as the arm seats on its new stop
    this.tone(ctx, {
      type: "triangle",
      freq: 320 * pitch,
      endFreq: 180 * pitch,
      pitchTime: 0.014,
      startTime: t + 0.012,
      duration: 0.026,
      attack: 0.0008,
      gain: 0.09,
      filterType: "lowpass",
      filterFreq: 1600,
      wet: WET.click,
      pan: -pan,
    });
  }

  /**
   * Splitter: crisp dry twin mechanical caliper-snaps panned L/R (tactile wood/ceramic cleave,
   * zero metallic ringing bells).
   */
  playSplit(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();

    // Left wood-tap
    this.tone(ctx, {
      type: "triangle",
      freq: 360 * pitch,
      endFreq: 280 * pitch,
      pitchTime: 0.02,
      startTime: t,
      duration: 0.034,
      attack: 0.001,
      gain: 0.06,
      filterType: "lowpass",
      filterFreq: 1400,
      wet: 0.06,
      pan: -0.34,
    });
    // Right wood-tap, 16 ms later so the ear hears the physical cleave
    this.tone(ctx, {
      type: "triangle",
      freq: 460 * pitch,
      endFreq: 350 * pitch,
      pitchTime: 0.02,
      startTime: t + 0.016,
      duration: 0.034,
      attack: 0.001,
      gain: 0.055,
      filterType: "lowpass",
      filterFreq: 1600,
      wet: 0.06,
      pan: 0.34,
    });
    // Tight dry cleave tick
    this.noise(ctx, {
      startTime: t,
      duration: 0.007,
      attack: 0.0005,
      gain: 0.042,
      filterType: "bandpass",
      filterFreq: 3200,
      q: 2.5,
      wet: WET.click,
    });
  }

  /**
   * Dynamo banks bonus mana: a bright ascending electric battery-charge arpeggio — warm FM bell
   * notes climbing A5 → C#6 → E6 over a soft rising charge hum and a tiny contact spark.
   */
  playManaGain(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    const notes = [880.0, 1108.73, 1318.51]; // A5 → C#6 → E6
    notes.forEach((freq, idx) => {
      this.bell(ctx, {
        freq,
        startTime: t + idx * 0.028,
        duration: 0.22 + idx * 0.06,
        gain: 0.055 + idx * 0.008,
        ratio: 1,
        index: 1.2 + idx * 0.25,
        indexDecay: 0.04,
        harmonic: 0.25,
        lowpass: 6500,
        wet: WET.bell,
        pan: -0.2 + idx * 0.2,
      });
    });
    // Rising charge hum under the arpeggio
    this.tone(ctx, {
      type: "triangle",
      freq: 220,
      endFreq: 440,
      pitchTime: 0.08,
      startTime: t,
      duration: 0.1,
      attack: 0.006,
      gain: 0.03,
      filterType: "lowpass",
      filterFreq: 1800,
      wet: WET.body,
    });
    // Contact spark
    this.noise(ctx, {
      startTime: t,
      duration: 0.005,
      attack: 0.0004,
      gain: 0.035,
      filterType: "highpass",
      filterFreq: 5200,
      wet: WET.click,
    });
  }

  /**
   * Portal warp: a sleek harmonic phase-shift whoosh — a short resonant bandpass noise sweep
   * (low → high) panned across the field, landing on a shimmering high-fifth glass bell.
   */
  playPortalWarp(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    // Resonant phase-shift sweep (created first, exactly on the offset)
    this.noise(ctx, {
      startTime: t,
      duration: 0.09,
      attack: 0.01,
      gain: 0.05,
      filterType: "bandpass",
      filterFreq: 900,
      filterEndFreq: 4800,
      q: 6,
      wet: WET.glass,
      pan: -0.3,
    });
    // Phasing sine glide underneath
    this.tone(ctx, {
      type: "sine",
      freq: 660,
      endFreq: 1320,
      pitchTime: 0.07,
      pitchCurve: "exp",
      startTime: t,
      duration: 0.08,
      attack: 0.008,
      gain: 0.022,
      detune: 9,
      wet: WET.glass,
      pan: 0.3,
    });
    // Shimmering high fifth as the orb re-materializes
    this.bell(ctx, {
      freq: 1975.53, // B6 (a fifth over E6)
      startTime: t + 0.07,
      duration: 0.22,
      gain: 0.035,
      ratio: 3.5,
      index: 0.8,
      indexDecay: 0.03,
      harmonic: 0.15,
      lowpass: 8000,
      wet: WET.bloom,
      pan: 0.3,
    });
  }

  /**
   * Echo Frame jump-back: tactile non-bell spring-hop — a muted wooden launch upward glide
   * (Exit → Entry) landing 62 ms later on a soft ceramic seat knock.
   */
  playWrapperEcho(value = 2, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const boost = Math.min(1.18, 1 + Math.log2(Math.max(1, value)) * 0.03);

    // 1. Muted spring-hop upward glide
    this.tone(ctx, {
      type: "triangle",
      freq: 260 * pitch * boost,
      endFreq: 420 * pitch * boost,
      pitchTime: 0.052,
      pitchCurve: "exp",
      startTime: t,
      duration: 0.062,
      attack: 0.003,
      gain: 0.062,
      filterType: "lowpass",
      filterFreq: 1600,
      wet: 0.08,
      pan: 0.2,
    });
    // 2. Soft ceramic rebound knock as the orb lands back in Entry
    this.tone(ctx, {
      type: "sine",
      freq: 392 * pitch * boost,
      endFreq: 310 * pitch * boost,
      pitchTime: 0.03,
      startTime: t + 0.062,
      duration: 0.045,
      attack: 0.002,
      gain: 0.058,
      filterType: "lowpass",
      filterFreq: 1400,
      wet: 0.08,
      pan: -0.2,
    });
    this.noise(ctx, {
      startTime: t + 0.062,
      duration: 0.008,
      attack: 0.0006,
      gain: 0.028,
      filterType: "bandpass",
      filterFreq: 2100,
      q: 2.5,
      wet: WET.click,
      pan: -0.2,
    });
  }

  /**
   * Shuttle 2× rail slide (*ka-chk!*): dry metallic rail glide + crisp mechanical detent stop
   * + warm low-mid 2× boost thrum (zero high ringing bells).
   */
  playShuttleSlide(toValue = 4, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const energy = clamp(Math.log2(Math.max(1, finiteOr(toValue, 4))) / 6, 0, 1);

    // 1. Dry machined rail slide friction
    this.noise(ctx, {
      startTime: t,
      duration: 0.036,
      attack: 0.003,
      gain: 0.048,
      filterType: "bandpass",
      filterFreq: 1200,
      filterEndFreq: 2400,
      q: 3.2,
      wet: 0.06,
      pan: -0.22,
    });
    // 2. Crisp mechanical detent stop click + low chassis knock at end of travel
    this.noise(ctx, {
      startTime: t + 0.026,
      duration: 0.008,
      attack: 0.0005,
      gain: 0.062,
      filterType: "bandpass",
      filterFreq: 2800,
      q: 2.6,
      wet: WET.click,
      pan: 0.22,
    });
    this.tone(ctx, {
      type: "sine",
      freq: 190 * pitch,
      endFreq: 95 * pitch,
      pitchTime: 0.028,
      pitchCurve: "exp",
      startTime: t + 0.026,
      duration: 0.042,
      attack: 0.001,
      gain: 0.075,
      filterType: "lowpass",
      filterFreq: 650,
      wet: 0.06,
      pan: 0.22,
    });
    // 3. Warm mid-range 2× boost thrum (climbs gently with doubled value)
    this.tone(ctx, {
      type: "triangle",
      freq: (246.94 + energy * 190) * pitch,
      endFreq: (293.66 + energy * 230) * pitch,
      pitchTime: 0.045,
      startTime: t + 0.008,
      duration: 0.11,
      attack: 0.004,
      gain: 0.068 + energy * 0.018,
      filterType: "lowpass",
      filterFreq: 1500 + energy * 900,
      wet: 0.12,
    });
  }

  /**
   * Skim pipe: a crisp metallic shear — a blade click (tight bandpassed noise + a short metal
   * tongue) with a bright high ping — over a soft main pulse (the remainder carrying on), then
   * ~35 ms later a delicate side-tap ping as the peeled 1-orb slides off to the side.
   */
  playSkim(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const side = 0.42 + Math.abs(this.nudge(0.06));

    // Soft main pulse (created first): the remainder carries straight on
    this.tone(ctx, {
      type: "sine",
      freq: 392 * pitch,
      endFreq: 330 * pitch,
      pitchTime: 0.03,
      startTime: t,
      duration: 0.05,
      attack: 0.002,
      gain: 0.045,
      filterType: "lowpass",
      filterFreq: 2200,
      wet: WET.body,
      pan: -0.08,
    });
    // Blade shear: tight bandpassed noise slice + a short metal tongue
    this.noise(ctx, {
      startTime: t,
      duration: 0.007,
      attack: 0.0003,
      gain: 0.075,
      filterType: "bandpass",
      filterFreq: 7200 * pitch,
      filterEndFreq: 4800 * pitch,
      q: 2.4,
      wet: WET.click,
      pan: 0.1,
    });
    this.tone(ctx, {
      type: "square",
      freq: 2600 * pitch,
      endFreq: 1800 * pitch,
      pitchTime: 0.006,
      startTime: t + 0.001,
      duration: 0.01,
      attack: 0.0004,
      gain: 0.022,
      filterType: "bandpass",
      filterFreq: 3000,
      q: 3,
      wet: WET.click,
      pan: 0.1,
    });
    // Bright high ping off the blade edge
    this.tone(ctx, {
      type: "sine",
      freq: 3520 * pitch,
      startTime: t + 0.002,
      duration: 0.05,
      attack: 0.0006,
      gain: 0.028,
      wet: WET.glass,
      pan: 0.18,
    });
    // Delicate side-tap ping ~35 ms later: the 1-orb peeling off to the side
    this.bell(ctx, {
      freq: 1760 * pitch,
      startTime: t + 0.035,
      duration: 0.14,
      gain: 0.04,
      ratio: 3.5,
      index: 0.6,
      indexDecay: 0.02,
      wet: WET.glass,
      pan: side,
    });
    this.noise(ctx, {
      startTime: t + 0.035,
      duration: 0.004,
      attack: 0.0003,
      gain: 0.035,
      filterType: "highpass",
      filterFreq: 6000,
      wet: WET.click,
      pan: side,
    });
  }

  /**
   * Combiner fusion: two warm low-mid magnetic voices pull together into a single grounded
   * wooden-bass thump + crisp contact clack (zero high bells).
   */
  playCombine(outputValue: number, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    const safeVal = Number.isFinite(outputValue) ? Math.max(1, outputValue) : 1;
    const energy = clamp(Math.log2(safeVal) / 5, 0, 1); // 1 → 0, 32+ → 1
    const root = 174.61 * Math.pow(2, (energy * 6) / 12); // F3 → up to B3

    // Left & right converging warm glides
    this.tone(ctx, {
      type: "triangle",
      freq: root * 0.92,
      endFreq: root,
      pitchTime: 0.042,
      pitchCurve: "linear",
      startTime: t,
      duration: 0.075,
      attack: 0.004,
      gain: 0.045,
      filterType: "lowpass",
      filterFreq: 900,
      wet: WET.body,
      pan: -0.32,
    });
    this.tone(ctx, {
      type: "triangle",
      freq: root * 1.56,
      endFreq: root * 1.5,
      pitchTime: 0.042,
      pitchCurve: "linear",
      startTime: t,
      duration: 0.075,
      attack: 0.004,
      gain: 0.036,
      filterType: "lowpass",
      filterFreq: 1100,
      wet: WET.body,
      pan: 0.32,
    });
    // Grounded magnetic thump + subtle ceramic click at the fusion moment
    this.tone(ctx, {
      type: "sine",
      freq: root * 1.25,
      endFreq: root * 0.85,
      pitchTime: 0.065,
      pitchCurve: "exp",
      startTime: t + 0.042,
      duration: 0.11 + energy * 0.04,
      attack: 0.002,
      gain: 0.095 + energy * 0.02,
      filterType: "lowpass",
      filterFreq: 950,
      wet: 0.1,
    });
    this.noise(ctx, {
      startTime: t + 0.042,
      duration: 0.007,
      attack: 0.0005,
      gain: 0.032,
      filterType: "bandpass",
      filterFreq: 2000,
      q: 2.2,
      wet: WET.click,
    });
  }

  /**
   * Sync gate release — the heavy dual-bolt pneumatic unclamp: a crisp twin mechanical
   * latch-snap (two tight clicks 18 ms apart, panned to either bolt), a brief pressurized release
   * breath with a low release thunk, then a bold unison fifth chime as both orbs fire together.
   */
  playSyncRelease(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const pitch = this.vary();
    const spread = 0.22 + Math.abs(this.nudge(0.06));

    // Twin latch snaps (bolt A left, bolt B right)
    [0, 0.018].forEach((dt, idx) => {
      const pan = (idx === 0 ? -1 : 1) * spread;
      this.tone(ctx, {
        type: "square",
        freq: (1650 - idx * 220) * pitch,
        endFreq: (1050 - idx * 140) * pitch,
        pitchTime: 0.01,
        startTime: t + dt,
        duration: 0.018,
        attack: 0.0005,
        gain: 0.05,
        filterType: "bandpass",
        filterFreq: 2000,
        q: 3,
        wet: WET.click,
        pan,
      });
      this.noise(ctx, {
        startTime: t + dt,
        duration: 0.005,
        attack: 0.0004,
        gain: 0.11,
        filterType: "highpass",
        filterFreq: 4600,
        q: 1,
        wet: WET.click,
        pan,
      });
    });
    // Pressurized release breath as both clamps open
    this.noise(ctx, {
      startTime: t + 0.02,
      duration: 0.09,
      attack: 0.008,
      gain: 0.05,
      filterType: "bandpass",
      filterFreq: 2600,
      filterEndFreq: 700,
      q: 0.9,
      wet: WET.body,
    });
    // Heavy release thunk
    this.tone(ctx, {
      type: "triangle",
      freq: 240 * pitch,
      endFreq: 110 * pitch,
      pitchTime: 0.025,
      startTime: t + 0.022,
      duration: 0.05,
      attack: 0.001,
      gain: 0.09,
      filterType: "lowpass",
      filterFreq: 1300,
      wet: WET.click,
    });
    // Bold synchronized unison fifth (D5 + A5) as both orbs fire, with a soft octave-down body
    const root = 587.33;
    this.bell(ctx, {
      freq: root,
      startTime: t + 0.04,
      duration: 0.38,
      gain: 0.08,
      ratio: 1,
      index: 1.7,
      indexDecay: 0.05,
      harmonic: 0.3,
      lowpass: 5200,
      wet: WET.bell,
      pan: -spread * 0.6,
    });
    this.bell(ctx, {
      freq: root * 1.5,
      startTime: t + 0.04,
      duration: 0.34,
      gain: 0.06,
      ratio: 1,
      index: 1.4,
      indexDecay: 0.045,
      harmonic: 0.22,
      lowpass: 6000,
      wet: WET.bell,
      pan: spread * 0.6,
    });
    this.tone(ctx, {
      type: "sine",
      freq: root / 2,
      startTime: t + 0.04,
      duration: 0.22,
      attack: 0.004,
      gain: 0.03,
      wet: WET.body,
    });
  }

  /**
   * Retaliation Core: a crimson counter-surge — a quick gritty metallic swell (saw through a
   * rising bandpass + grit noise) snapping into a taut brass-bell strike. Intensity and register
   * climb gently with `value` (log scale, capped).
   */
  playRetaliate(value: number, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const safeVal = Number.isFinite(value) ? Math.max(1, value) : 1;
    const energy = clamp(Math.log2(safeVal) / 5, 0, 1);
    const pitch = this.vary(0.02);
    const root = 349.23 * Math.pow(2, (energy * 5) / 12) * pitch; // F4 → up to A#4
    const pan = 0.16 + this.nudge(0.05);
    const snapAt = t + 0.07;

    // Brass-bell snap (carrier created first): bright FM strike, ratio 1 = brassy
    this.bell(ctx, {
      freq: root,
      startTime: snapAt,
      duration: 0.32 + energy * 0.14,
      gain: 0.095 + energy * 0.025,
      ratio: 1,
      index: 2.6 + energy * 1.6,
      indexDecay: 0.04,
      harmonic: 0.45,
      lowpass: 4800 + energy * 1400,
      wet: WET.bell,
      pan,
    });
    // Gritty metallic swell rising into the snap
    this.tone(ctx, {
      type: "sawtooth",
      freq: root * 0.5,
      endFreq: root,
      pitchTime: 0.07,
      pitchCurve: "linear",
      startTime: t,
      duration: 0.075,
      attack: 0.055,
      gain: 0.03 + energy * 0.012,
      filterType: "bandpass",
      filterFreq: 800,
      filterEndFreq: 2600 + energy * 1200,
      q: 2.2,
      wet: WET.body,
      pan: -pan * 0.5,
    });
    this.noise(ctx, {
      startTime: t,
      duration: 0.072,
      attack: 0.05,
      gain: 0.026 + energy * 0.012,
      filterType: "bandpass",
      filterFreq: 1200,
      filterEndFreq: 4200,
      q: 1.6,
      wet: WET.body,
      pan: -pan * 0.5,
    });
    // Taut snap click on the strike
    this.noise(ctx, {
      startTime: snapAt,
      duration: 0.005,
      attack: 0.0003,
      gain: 0.07,
      filterType: "highpass",
      filterFreq: 3600,
      wet: WET.click,
      pan,
    });
    // Short low counter-punch body
    this.tone(ctx, {
      type: "triangle",
      freq: root / 2,
      endFreq: (root / 2) * 0.82,
      pitchTime: 0.05,
      startTime: snapAt,
      duration: 0.1,
      attack: 0.001,
      gain: 0.04 + energy * 0.015,
      filterType: "lowpass",
      filterFreq: 900,
      wet: WET.body,
    });
    // High tiers: a fifth partial for extra bite
    if (energy >= 0.5) {
      this.bell(ctx, {
        freq: root * 1.5,
        startTime: snapAt + 0.012,
        duration: 0.22,
        gain: 0.03 * energy,
        ratio: 1,
        index: 1.8,
        indexDecay: 0.03,
        wet: WET.bell,
        pan: -pan,
      });
    }
  }

  /**
   * Overflow Core: a crystalline cobalt shield-reclaim — a liquid glass-shimmer sweep sliding
   * upward (two slightly detuned sines + airy resonant noise) into a bright pure chime that echoes
   * the shield's A5/E6 glass voicing. Lands gently higher with `value`.
   */
  playOverflowRecycle(value: number, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const safeVal = Number.isFinite(value) ? Math.max(1, value) : 1;
    const energy = clamp(Math.log2(safeVal) / 5, 0, 1);
    const chime = 1318.51 * Math.pow(2, (energy * 4) / 12); // E6 → up to G#6
    const chimeAt = t + 0.085;

    // Bright pure glass chime (carrier created first) — same ratio as the shield bells
    this.bell(ctx, {
      freq: chime,
      startTime: chimeAt,
      duration: 0.48 + energy * 0.14,
      gain: 0.07 + energy * 0.015,
      ratio: 2.76,
      index: 0.8,
      indexDecay: 0.04,
      harmonic: 0.12,
      wet: WET.glass,
      pan: 0.18,
    });
    // Its A5 shield-root partner a fourth below
    this.bell(ctx, {
      freq: chime * 0.6674,
      startTime: chimeAt + 0.006,
      duration: 0.4,
      gain: 0.04,
      ratio: 2.76,
      index: 0.7,
      indexDecay: 0.04,
      wet: WET.glass,
      pan: -0.18,
    });
    // Liquid glass sweep sliding upward (left → right pair, a hair detuned)
    [-1, 1].forEach((dir) => {
      this.tone(ctx, {
        type: "sine",
        freq: chime * 0.5,
        endFreq: chime,
        pitchTime: 0.085,
        startTime: t,
        duration: 0.095,
        attack: 0.03,
        gain: 0.024,
        detune: dir * 9,
        wet: WET.glass,
        pan: dir * 0.3,
      });
    });
    this.noise(ctx, {
      startTime: t + 0.01,
      duration: 0.085,
      attack: 0.04,
      gain: 0.018,
      filterType: "bandpass",
      filterFreq: 3000,
      filterEndFreq: 9000,
      q: 4,
      wet: WET.bloom,
    });
    // Pure sine octave body under the chime
    this.tone(ctx, {
      type: "sine",
      freq: chime / 2,
      startTime: chimeAt,
      duration: 0.32,
      attack: 0.006,
      gain: 0.026,
      wet: WET.bell,
    });
  }

  /**
   * Resonator: a high-voltage electromagnetic induction arc (~260 ms). The attack crackles like
   * a Tesla pickup — a bandpassed noise spark plus four FM-modulated sawtooth micro-zaps in the
   * 2.2–4.0 kHz band (~45 ms) — then an electrified harmonic coil hum: a detuned sawtooth pair on
   * the fundamental, a fifth and an FM octave shimmer, swept through a resonant bandpass
   * (850 Hz → 2.4 kHz → 1.4 kHz) and amplitude-buzzed at 60–90 Hz like a live transformer, over
   * a soft sine anchor so the pitch stays musical. Register, brightness, buzz rate and shimmer all
   * climb smoothly with `value`.
   */
  playResonate(value: number, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const safeVal = Number.isFinite(value) ? Math.max(1, value) : 1;
    const energy = clamp(Math.log2(safeVal) / 5, 0, 1);
    const root = RESONATOR_ROOT_HZ * Math.pow(2, (energy * 7) / 12); // C4 → up to G4
    const spark = this.vary(0.03);
    const pan = this.nudge(0.12);

    // Electrified harmonic coil hum (root saw created first).
    this.resonatorCoil(ctx, t + 0.004, root, energy, pan);

    // Soft sine anchor: keeps the coil's pitch clearly musical under the buzz.
    this.tone(ctx, {
      type: "sine",
      freq: root,
      startTime: t + 0.006,
      duration: 0.24 + energy * 0.02,
      attack: 0.012,
      gain: 0.03 + energy * 0.008,
      wet: WET.bloom,
      pan,
    });

    // Electric arc transient: bandpassed spark noise sliding down the 2.2–4.0 kHz band…
    this.noise(ctx, {
      startTime: t,
      duration: RESONATOR_ARC_SEC,
      attack: 0.0006,
      gain: 0.042 + energy * 0.012,
      filterType: "bandpass",
      filterFreq: clamp(3800 * spark, 2200, 4000),
      filterEndFreq: clamp(2300 * spark, 2200, 4000),
      q: 1.8,
      wet: WET.body,
      pan: pan - 0.08,
    });
    // …crackled by irregular FM micro-zaps, decaying into the coil.
    const zapLevel = 0.9 + energy * 0.25;
    for (let i = 0; i < RESONATOR_ZAPS.length; i++) {
      const zap = RESONATOR_ZAPS[i];
      this.arcZap(ctx, {
        freq: clamp(zap.freq * spark, 2200, 4000),
        startTime: t + zap.at * this.vary(0.08),
        duration: zap.dur,
        gain: zap.gain * zapLevel,
        wet: WET.click * 2,
        pan: pan + (i % 2 === 0 ? -0.18 : 0.18),
      });
    }
  }

  /**
   * Resonator coil hum: detuned saw pair + fifth + FM octave shimmer summed into a resonant
   * bandpass sweeping 850 Hz → 2.4 kHz → 1.4 kHz (scaled by `energy`), then amplitude-buzzed by a
   * 60–90 Hz sine like mains-coupled transformer hum. Routed through the velvet room.
   */
  private resonatorCoil(ctx: AudioContext, start: number, root: number, energy: number, pan: number): void {
    if (!this.dryBus) return;
    const dur = 0.25 + energy * 0.02;
    const end = start + dur;
    const stopAt = end + 0.02;
    const nodes: AudioNode[] = [];
    const sources: OscillatorNode[] = [];

    const coilSum = ctx.createGain();
    coilSum.gain.setValueAtTime(1, start);
    nodes.push(coilSum);

    const addSaw = (freq: number, cents: number, level: number, type: OscillatorType = "sawtooth"): OscillatorNode => {
      const osc = ctx.createOscillator();
      const mix = ctx.createGain();
      osc.type = type;
      // Induction "zing": each partial is pulled ~1.5 % up into pitch as the coil energizes.
      osc.frequency.setValueAtTime(freq * 0.985, start);
      osc.frequency.exponentialRampToValueAtTime(freq, start + 0.022);
      osc.detune?.setValueAtTime(cents, start);
      mix.gain.setValueAtTime(level, start);
      osc.connect(mix);
      mix.connect(coilSum);
      nodes.push(osc, mix);
      sources.push(osc);
      return osc;
    };

    // Slightly detuned fundamental pair → slow electric beating; bright fifth on top.
    const rootOsc = addSaw(root, -7, 0.5);
    addSaw(root, 7, 0.5);
    addSaw(root * 1.5, 3, 0.3 + energy * 0.08);
    // FM octave shimmer: a sine on 2× root, lightly modulated at 3× for metallic sparkle.
    const shimmer = addSaw(root * 2, 0, 0.16 + energy * 0.16, "sine");
    const shimmerMod = ctx.createOscillator();
    const shimmerDepth = ctx.createGain();
    shimmerMod.type = "sine";
    shimmerMod.frequency.setValueAtTime(root * 3, start);
    const deviation = root * (0.8 + energy * 0.9);
    shimmerDepth.gain.setValueAtTime(deviation, start);
    shimmerDepth.gain.exponentialRampToValueAtTime(Math.max(MIN_GAIN, deviation * 0.15), end);
    shimmerMod.connect(shimmerDepth);
    shimmerDepth.connect(shimmer.frequency);
    nodes.push(shimmerMod, shimmerDepth);
    sources.push(shimmerMod);

    // Sweeping resonant bandpass: the coil "opens" bright, then settles.
    const bright = 0.9 + energy * 0.2;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.setValueAtTime(RESONATOR_BAND_HZ[0] * bright, start);
    band.frequency.exponentialRampToValueAtTime(RESONATOR_BAND_HZ[1] * bright, start + 0.06);
    band.frequency.exponentialRampToValueAtTime(RESONATOR_BAND_HZ[2] * bright, end);
    band.Q.setValueAtTime(2.6 + energy * 1.0, start);
    nodes.push(band);

    // 60–90 Hz electric buzz: amplitude modulation around a 0.72 base level.
    const buzz = ctx.createGain();
    buzz.gain.setValueAtTime(0.72, start);
    const buzzLfo = ctx.createOscillator();
    const buzzDepth = ctx.createGain();
    buzzLfo.type = "sine";
    buzzLfo.frequency.setValueAtTime(RESONATOR_BUZZ_HZ[0] + energy * (RESONATOR_BUZZ_HZ[1] - RESONATOR_BUZZ_HZ[0]), start);
    buzzDepth.gain.setValueAtTime(0.26, start);
    buzzLfo.connect(buzzDepth);
    buzzDepth.connect(buzz.gain);
    nodes.push(buzz, buzzLfo, buzzDepth);
    sources.push(buzzLfo);

    const env = ctx.createGain();
    this.applyEnvelope(env.gain, start, 0.006, 0.06 + energy * 0.02, end);
    nodes.push(env);

    coilSum.connect(band);
    band.connect(buzz);
    buzz.connect(env);
    this.routeVoice(ctx, env, { wet: WET.bloom, pan }, start, nodes);

    for (const src of sources) {
      src.start(start);
      src.stop(stopAt);
    }
    this.scheduleCleanup(rootOsc, nodes);
  }

  /**
   * One high-voltage micro-zap: a sawtooth crackled by an inharmonic square modulator whose FM
   * depth collapses within the zap, dropping ~28 % in pitch through a tight bandpass.
   */
  private arcZap(
    ctx: AudioContext,
    spec: VoiceRouting & { freq: number; startTime: number; duration: number; gain: number },
  ): void {
    if (!this.dryBus) return;
    const start = spec.startTime;
    const dur = Math.max(0.004, spec.duration);
    const freq = Math.max(20, spec.freq);

    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const modDepth = ctx.createGain();
    const band = ctx.createBiquadFilter();
    const env = ctx.createGain();
    const nodes: AudioNode[] = [carrier, modulator, modDepth, band, env];

    carrier.type = "sawtooth";
    carrier.frequency.setValueAtTime(freq, start);
    carrier.frequency.exponentialRampToValueAtTime(freq * 0.72, start + dur);
    modulator.type = "square";
    modulator.frequency.setValueAtTime(freq * 0.41, start);
    const deviation = freq * 0.55;
    modDepth.gain.setValueAtTime(deviation, start);
    modDepth.gain.exponentialRampToValueAtTime(Math.max(MIN_GAIN, deviation * 0.04), start + dur);
    modulator.connect(modDepth);
    modDepth.connect(carrier.frequency);

    band.type = "bandpass";
    band.frequency.setValueAtTime(clamp(freq, 200, 20000), start);
    band.Q.setValueAtTime(3.2, start);

    this.applyEnvelope(env.gain, start, 0.0004, spec.gain, start + dur);
    carrier.connect(band);
    band.connect(env);
    this.routeVoice(ctx, env, spec, start, nodes);

    carrier.start(start);
    modulator.start(start);
    carrier.stop(start + dur + 0.02);
    modulator.stop(start + dur + 0.02);
    this.scheduleCleanup(carrier, nodes);
  }

  /**
   * Momentum rail: an accelerating railgun zip — a crisp induction click, then a pitched FM chirp
   * that glides up onto a rung of a major ladder chosen by `streak` (1 → 2 → 3 → 4 → 5+), so
   * chained rails play an exhilarating ascending arpeggio. `toValue` adds strike brightness.
   */
  playMomentum(streak: number, toValue: number, offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const rung = clamp(Math.round(Number.isFinite(streak) ? streak : 1), 1, MOMENTUM_LADDER_SEMITONES.length) - 1;
    const target = 392.0 * Math.pow(2, MOMENTUM_LADDER_SEMITONES[rung] / 12); // G4 ladder
    const safeVal = Number.isFinite(toValue) ? Math.max(1, toValue) : 1;
    const bright = clamp(Math.log2(safeVal) / 5, 0, 1);
    const climb = rung / (MOMENTUM_LADDER_SEMITONES.length - 1);
    const pan = -0.3 + climb * 0.6;
    const pitch = this.vary(0.015);
    const landAt = t + 0.03;

    // Rung strike (carrier created first): woody FM pluck on the ladder note
    this.bell(ctx, {
      freq: target,
      startTime: landAt,
      duration: 0.18 + climb * 0.14,
      gain: 0.07 + climb * 0.015,
      ratio: 2,
      index: 1.2 + bright * 0.8 + climb * 0.6,
      indexDecay: 0.03,
      harmonic: 0.25 + climb * 0.15,
      lowpass: Math.min(7500, target * 5),
      wet: WET.bell,
      pan,
    });
    // Induction click
    this.noise(ctx, {
      startTime: t,
      duration: 0.004,
      attack: 0.0003,
      gain: 0.055,
      filterType: "highpass",
      filterFreq: 5200 * pitch,
      wet: WET.click,
      pan: pan * 0.5,
    });
    this.tone(ctx, {
      type: "square",
      freq: 3200 * pitch,
      endFreq: 2400 * pitch,
      pitchTime: 0.006,
      startTime: t,
      duration: 0.008,
      attack: 0.0004,
      gain: 0.018,
      filterType: "bandpass",
      filterFreq: 3000,
      q: 4,
      wet: WET.click,
      pan: pan * 0.5,
    });
    // Ascending electromagnetic zip into the rung
    this.tone(ctx, {
      type: "sawtooth",
      freq: target * 0.5,
      endFreq: target,
      pitchTime: 0.032,
      startTime: t + 0.002,
      duration: 0.045,
      attack: 0.004,
      gain: 0.026 + climb * 0.01,
      filterType: "lowpass",
      filterFreq: 1200,
      filterEndFreq: 6000,
      q: 3,
      wet: WET.body,
      pan,
    });
    // Top rungs: an octave sparkle for the "railgun at full charge" feel
    if (rung >= 3) {
      this.tone(ctx, {
        type: "sine",
        freq: target * 2,
        startTime: landAt + 0.01,
        duration: 0.12 + climb * 0.08,
        attack: 0.003,
        gain: 0.02 + climb * 0.012,
        wet: WET.glass,
        pan: -pan,
      });
    }
  }

  /**
   * Rival rewires its board — a ~500 ms Braun industrial fanfare built to pull the player's
   * eyes up to the rival board:
   *
   * 1. **Servo-ratchet / relay clunk** (0–110 ms): a short servo whir, a crisp double metallic
   *    bolt-ratchet (bandpassed ticks + inharmonic √2 pings, panned apart), then a low machined
   *    chassis thunk with a midrange knock that still reads through the distant-mode highpass.
   * 2. **Rising minor-third → fifth call** (80–500 ms): D4 → F4 → A4, short-short-long, each
   *    note a warm detuned-saw "brass" voice under a lowpass that mellows as it decays, doubled
   *    an octave up by an FM chime at the √2 ratio — a bright electromechanical clang no player
   *    orb cue uses (those sit on 1, 2, 2.76, 3.5). A soft D3 root anchors the final note. The
   *    call is sent generously to the velvet room so it blooms rather than barks.
   *
   * Everything rides the shared dry/wet buses, so mute, master volume and distant mode apply.
   */
  playEnemyShift(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;
    const mech = this.vary(0.02);
    // Tiny shared detune for the call: intervals stay exact, the instrument never sounds sampled.
    const tune = this.vary(0.006);

    // --- 1. Servo-ratchet / relay clunk -----------------------------------------------------
    const thunkAt = t + ENEMY_SHIFT_THUNK_AT;
    // Servo whir spinning up into the latch
    this.tone(ctx, {
      type: "sawtooth",
      freq: 96 * mech,
      endFreq: 168 * mech,
      pitchCurve: "linear",
      startTime: t,
      duration: ENEMY_SHIFT_THUNK_AT,
      attack: 0.01,
      gain: 0.04,
      filterType: "bandpass",
      filterFreq: 700,
      filterEndFreq: 1500,
      q: 2.4,
      wet: WET.body,
    });
    // Double bolt-ratchet: two crisp metallic ticks, panned apart like a pawl walking a gear
    ENEMY_SHIFT_RATCHET_AT.forEach((at, idx) => {
      const pan = idx === 0 ? -0.16 : 0.16;
      this.noise(ctx, {
        startTime: t + at,
        duration: 0.007,
        attack: 0.0004,
        gain: 0.12,
        filterType: "bandpass",
        filterFreq: (idx === 0 ? 3300 : 2700) * mech,
        q: 6,
        wet: WET.click,
        pan,
      });
      this.bell(ctx, {
        freq: (idx === 0 ? 1900 : 1650) * mech,
        startTime: t + at + 0.001,
        duration: 0.035,
        gain: 0.03,
        ratio: ENEMY_SHIFT_CHIME_RATIO,
        index: 2.5,
        indexDecay: 0.008,
        lowpass: 5000,
        wet: WET.click,
        pan,
      });
    });
    // Machined chassis thunk: heavy body drop …
    this.tone(ctx, {
      type: "sine",
      freq: 128 * mech,
      endFreq: 46 * mech,
      pitchTime: 0.05,
      startTime: thunkAt,
      duration: 0.13,
      attack: 0.0012,
      gain: 0.26,
      filterType: "lowpass",
      filterFreq: 900,
      wet: WET.body,
    });
    // … a midrange knock so the clunk survives the distant-mode highpass …
    this.tone(ctx, {
      type: "triangle",
      freq: 280 * mech,
      endFreq: 150 * mech,
      pitchTime: 0.03,
      startTime: thunkAt,
      duration: 0.05,
      attack: 0.001,
      gain: 0.08,
      filterType: "lowpass",
      filterFreq: 1400,
      wet: WET.body,
    });
    // … and a short muffled impact puff.
    this.noise(ctx, {
      startTime: thunkAt,
      duration: 0.03,
      attack: 0.0008,
      gain: 0.09,
      filterType: "lowpass",
      filterFreq: 420,
      wet: WET.body,
    });

    // --- 2. Rising minor-third → fifth brass/FM call ----------------------------------------
    ENEMY_SHIFT_MOTIF.forEach((note, idx) => {
      const start = t + note.at;
      const freq = note.freq * tune;
      const pan = (idx - 1) * 0.12;
      // Warm "brass": two detuned saws, lowpass opening bright then mellowing as it decays
      for (const detune of [-7, 7]) {
        this.tone(ctx, {
          type: "sawtooth",
          freq,
          startTime: start,
          duration: note.dur,
          attack: 0.014,
          gain: 0.045,
          filterType: "lowpass",
          filterFreq: Math.min(2600, freq * 6),
          filterEndFreq: freq * 2,
          q: 1.2,
          detune,
          wet: WET.bell,
          pan: pan + detune * 0.012,
        });
      }
      // Electromechanical FM chime an octave up at the √2 ratio
      this.bell(ctx, {
        freq: freq * 2,
        startTime: start + 0.002,
        duration: note.dur + 0.12,
        gain: 0.05,
        ratio: ENEMY_SHIFT_CHIME_RATIO,
        index: 1.4,
        indexDecay: 0.05,
        lowpass: 4200,
        wet: WET.glass,
        pan,
      });
    });
    // Soft D3 root under the landing fifth: bold, never strident
    const landing = ENEMY_SHIFT_MOTIF[ENEMY_SHIFT_MOTIF.length - 1];
    this.tone(ctx, {
      type: "triangle",
      freq: ENEMY_SHIFT_MOTIF[0].freq * 0.5 * tune,
      startTime: t + landing.at,
      duration: landing.dur,
      attack: 0.02,
      gain: 0.07,
      filterType: "lowpass",
      filterFreq: 900,
      wet: WET.bell,
    });
  }

  /** Lush warm Cmaj9 Rhodes/bell arpeggio blooming into the room. */
  playVictory(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    // Warm root bed
    this.tone(ctx, {
      type: "sine",
      freq: 130.81, // C3
      startTime: t,
      duration: 1.2,
      attack: 0.03,
      gain: 0.06,
      wet: 0.3,
    });
    // Cmaj9 arpeggio: C4 E4 G4 B4 D5 G5
    const notes = [261.63, 329.63, 392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, idx) => {
      this.bell(ctx, {
        freq,
        startTime: t + idx * 0.065,
        duration: 1.0 + idx * 0.05,
        gain: 0.075 - idx * 0.004,
        ratio: 1,
        index: 1.5,
        indexDecay: 0.16,
        harmonic: 0.25,
        lowpass: 4200,
        detune: idx % 2 === 0 ? -3 : 3,
        wet: WET.bloom,
        pan: -0.35 + (idx / (notes.length - 1)) * 0.7,
      });
    });
    // Crowning shimmer
    this.bell(ctx, {
      freq: 1318.51, // E6
      startTime: t + notes.length * 0.065 + 0.03,
      duration: 0.7,
      gain: 0.03,
      ratio: 2.76,
      index: 0.6,
      indexDecay: 0.05,
      wet: WET.bloom,
      pan: 0.2,
    });
  }

  /** Tasteful warm filtered tape-stop / power-down chord settle. */
  playDefeat(offsetSec = 0): void {
    const ready = this.prepareCue(offsetSec);
    if (!ready) return;
    const { ctx, t } = ready;

    // Soft relay click-off
    this.noise(ctx, {
      startTime: t,
      duration: 0.01,
      attack: 0.0005,
      gain: 0.08,
      filterType: "bandpass",
      filterFreq: 2100,
      q: 2,
      wet: 0.06,
    });

    // Dm9-ish voicing decelerating like a tape stop (linear pitch fall), filter closing.
    const chord = [146.83, 220.0, 261.63, 349.23]; // D3 A3 C4 F4
    chord.forEach((freq, idx) => {
      this.tone(ctx, {
        type: idx === 0 ? "triangle" : "sawtooth",
        freq,
        endFreq: freq * 0.42,
        pitchTime: 0.55,
        pitchCurve: "linear",
        startTime: t + 0.016,
        duration: 0.7,
        attack: 0.012,
        gain: idx === 0 ? 0.13 : 0.05,
        filterType: "lowpass",
        filterFreq: 1800,
        filterEndFreq: 140,
        q: 1.1,
        detune: idx % 2 === 0 ? -5 : 5,
        wet: 0.22,
        pan: -0.25 + (idx / (chord.length - 1)) * 0.5,
      });
    });
    // Final low settle
    this.tone(ctx, {
      type: "sine",
      freq: 73.42, // D2
      endFreq: 55,
      pitchTime: 0.2,
      startTime: t + 0.45,
      duration: 0.32,
      attack: 0.01,
      gain: 0.07,
    });
  }

  // ---------------------------------------------------------------------------
  // Convenience Duck-Typed Event & Tick Batch Dispatchers
  // ---------------------------------------------------------------------------

  /**
   * Plays an appropriate cue for a single duck-typed event object.
   * Returns true if a cue was matched and dispatched.
   */
  playCueForEvent(event: AudioEventLike, offsetSec = 0): boolean {
    if (!event || typeof event.type !== "string") return false;
    const kind = normalizeEventType(event.type);

    switch (kind) {
      case "pickup":
      case "pick_up":
      case "lift":
      case "drag_start":
      case "module_pickup":
      case "module_picked_up":
        this.playPickup();
        return true;

      case "rotate":
      case "module_rotate":
      case "module_rotated":
        this.playRotate();
        return true;

      case "place":
      case "module_place":
      case "module_placed":
        this.playPlace();
        return true;

      case "move":
      case "module_move":
      case "module_moved":
        this.playMove();
        return true;

      case "remove":
      case "module_remove":
      case "module_removed":
        this.playRemove();
        return true;

      case "undo":
        this.playUndo();
        return true;

      case "invalid":
      case "error":
      case "rejected":
        this.playInvalid();
        return true;

      case "hover":
        this.playHover();
        return true;

      case "tick":
      case "tick_start":
      case "pulse":
      case "orb_move":
      case "orb_moved":
      case "move_orb":
        this.playTickPulse(offsetSec);
        return true;

      case "produce":
      case "produced":
      case "spawn":
      case "orb_produced":
      case "orb_spawned":
      case "generate": {
        const val = event.value ?? event.amount ?? 1;
        if (event.source === "retaliation") this.playRetaliate(val, offsetSec);
        else if (event.source === "overflow") this.playOverflowRecycle(val, offsetSec);
        else if (event.source === "resonator") this.playResonate(val, offsetSec);
        else this.playProduce(offsetSec);
        return true;
      }

      case "transform":
      case "transformed":
      case "orb_transformed":
      case "amplify":
      case "boost": {
        const toValue = event.toValue ?? event.value ?? event.amount ?? 1;
        if (event.momentumStreak != null) this.playMomentum(event.momentumStreak, toValue, offsetSec);
        else this.playTransform(toValue, offsetSec);
        return true;
      }

      case "split":
      case "splitter":
      case "orb_split":
        this.playSplit(offsetSec);
        return true;

      case "alt_flip":
      case "alternator_flip":
      case "switch_flip":
      case "diverter":
        this.playAltFlip(offsetSec);
        return true;

      case "mana_gain":
      case "mana_bank":
      case "dynamo":
        this.playManaGain(offsetSec);
        return true;

      case "portal_warp":
      case "warp":
      case "teleport":
        this.playPortalWarp(offsetSec);
        return true;

      case "wrapper_echo": {
        const val = event.value ?? event.toValue ?? event.amount ?? 2;
        this.playWrapperEcho(val, offsetSec);
        return true;
      }

      case "shuttle_slide": {
        const val = event.toValue ?? event.value ?? event.amount ?? 4;
        this.playShuttleSlide(val, offsetSec);
        return true;
      }

      case "skim":
      case "skimmer":
      case "orb_skim":
        this.playSkim(offsetSec);
        return true;

      case "combine":
      case "combiner":
      case "fuse":
      case "merge": {
        const val = event.outputValue ?? event.value ?? event.toValue ?? event.amount ?? 2;
        this.playCombine(val, offsetSec);
        return true;
      }

      case "sync_release":
      case "sync_gate":
      case "latch_release":
        this.playSyncRelease(offsetSec);
        return true;

      case "accumulate_charge":
      case "capacitor_charge":
      case "accumulator_charge":
      case "charge":
        this.playAccumulateCharge(offsetSec);
        return true;

      case "accumulate_release":
      case "capacitor_release":
      case "accumulator_release":
      case "discharge":
      case "release": {
        const val = event.value ?? event.amount ?? event.toValue ?? 4;
        this.playAccumulateRelease(val, offsetSec);
        return true;
      }

      case "shield":
      case "shield_gain":
      case "gain_shield":
      case "barrier":
      case "block": {
        const val = event.value ?? event.amount ?? 3;
        this.playShield(val, offsetSec);
        return true;
      }

      case "damage":
      case "hit":
      case "attack":
      case "impact":
      case "deal_damage": {
        const hpLoss = event.hpLoss ?? event.damage ?? event.value ?? 0;
        const blocked = event.blocked ?? event.shieldBlocked ?? 0;
        const isPlayerHit =
          typeof event.isPlayerHit === "boolean"
            ? event.isPlayerHit
            : event.target === "player" || event.side === "player";
        this.playDamage(hpLoss, blocked, isPlayerHit, offsetSec);
        return true;
      }

      case "slow":
      case "chill":
      case "freeze":
      case "apply_slow": {
        const hit =
          typeof event.hit === "boolean"
            ? event.hit
            : typeof event.applied === "boolean"
              ? event.applied
              : true;
        this.playSlow(hit, offsetSec);
        return true;
      }

      case "overheat":
      case "overload":
      case "short_circuit":
        this.playOverheat(offsetSec);
        return true;

      case "spill":
      case "spilled":
      case "orb_spill":
      case "orb_spilled":
      case "edge_spill":
        this.playSpill(offsetSec);
        return true;

      case "orb_blocked":
      case "blocked":
      case "frozen_sink":
        this.playBlocked(offsetSec);
        return true;

      case "clash":
      case "clashed":
      case "orb_clash":
      case "collide":
      case "cancel":
        this.playOrbClash(clashTotalOf(event), offsetSec);
        return true;

      case "script_event":
      case "enemy_shift":
      case "rival_shift":
      case "scripted_change":
        this.playEnemyShift(offsetSec);
        return true;

      case "victory":
      case "win":
      case "player_win":
        this.playVictory(offsetSec);
        return true;

      case "defeat":
      case "lose":
      case "loss":
      case "player_loss":
        this.playDefeat(offsetSec);
        return true;

      case "combat_end":
      case "battle_end": {
        const won = event.outcome === "victory" || event.winner === "player";
        if (won) {
          this.playVictory(offsetSec);
        } else {
          this.playDefeat(offsetSec);
        }
        return true;
      }

      default:
        return false;
    }
  }

  /**
   * Schedules one combat tick as a short phrase locked to the **true engine resolution order**:
   *
   *   `Stag` (`staggered: true`)  — Flow 0.00 → Shields 0.22 → Player Offense 0.42 → Rival Offense 0.66
   *                                → Machines 0.84 → Shift 0.91
   *   `Sync` (default)            — Flow 0.00 → Shields 0.30 → All Offense 0.52 → Machines 0.76 → Shift 0.86
   *
   * Fractions are of the whole tick: `durationMs / 1000` seconds when given, otherwise
   * `BASE_TICK_SEC × timeScale`. Cue families per beat:
   *   - Flow:     rim pulse, sync-gate latches, skim taps, splitter chimes, alternator latches,
   *               clashes, spills, frozen-sink blocks
   *   - Shields:  shield chords from BOTH sides (always before any impact)
   *   - Offense:  damage impacts & cryo shots (player offense = hits on the rival and player-side
   *               cryo; rival offense = hits on the player and rival-side cryo). `Stag` adds a
   *               second soft pulse ("tock") on the rival offense beat.
   *   - Machines: transforms, momentum-rail zips, capacitor charges / releases, producers
   *               (bespoke resonator / retaliation / overflow cues), combiner fusions, portal
   *               warps, Dynamo mana gains
   *   - Shift:    scripted rival board change
   *   - Outcome:  victory / defeat (if the batch carries an outcome event), after the last beat
   *
   * Simultaneous events are deduplicated and capped so dense ticks stay crisp and musical.
   */
  playTickBatch(input: TickBatchSummary | readonly AudioEventLike[], options?: TickBatchOptions): void {
    if (this.muted || this.volume <= 0) return;

    const staggered = options?.staggered === true;
    const beats = staggered ? STAG_AUDIO_BEATS : SYNC_AUDIO_BEATS;
    const rawScale = options?.timeScale ?? 1;
    const timeScale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
    const rawDuration = options?.durationMs;
    const totalSec =
      typeof rawDuration === "number" && Number.isFinite(rawDuration) && rawDuration > 0
        ? rawDuration / 1000
        : BASE_TICK_SEC * timeScale;
    /** Intra-beat spacing scales with the phrase length. */
    const k = totalSec / BASE_TICK_SEC;
    const timings = sanitizePhaseTimings(options?.phaseTimingsMs);
    /**
     * Absolute offset (seconds) of a beat start: the exact visual phase start when
     * `phaseTimingsMs` is given, otherwise `fraction` of the whole tick.
     */
    const beatStart = (fraction: number, phase: TickPhaseName): number => {
      if (!timings) return fraction * totalSec;
      return resolvePhaseStartSec(timings, phase);
    };
    /** Absolute offset (seconds) of `intraSec` after the beat starting at `fraction` of the tick. */
    const at = (fraction: number, intraSec = 0, phase?: TickPhaseName): number =>
      (phase ? beatStart(fraction, phase) : fraction * totalSec) + intraSec * k;

    const summary: TickBatchSummary = Array.isArray(input)
      ? { events: input, includePulse: true }
      : (input as TickBatchSummary);

    // Pre-aggregated counts carry no side: their offense lands on the player-offense beat.
    const all: SideBatch = {
      produced: summary.produced ?? 0,
      transformedValues: [...(summary.transformedValues ?? [])],
      accumulateCharges: summary.accumulateCharges ?? 0,
      accumulateReleases: [...(summary.accumulateReleases ?? [])],
      shields: [...(summary.shields ?? [])],
      damages: [...(summary.damages ?? [])],
      slows: [...(summary.slows ?? [])],
      overheats: summary.overheats ?? 0,
      spills: summary.spills ?? 0,
      clashes: Math.max(summary.clashes ?? 0, summary.clashTotals?.length ?? 0),
      clashTotals: [...(summary.clashTotals ?? [])],
      blocked: summary.blocked ?? 0,
      altFlips: summary.altFlips ?? 0,
      splits: [...(summary.splits ?? [])],
      manaGains: summary.manaGains ?? 0,
      portalWarps: summary.portalWarps ?? 0,
      wrapperEchoes: [...(summary.wrapperEchoes ?? [])],
      shuttleSlides: [...(summary.shuttleSlides ?? [])],
      skims: summary.skims ?? 0,
      combines: [...(summary.combines ?? [])],
      syncReleases: summary.syncReleases ?? 0,
      retaliations: [...(summary.retaliations ?? [])],
      overflowRecycles: [...(summary.overflowRecycles ?? [])],
      resonances: [...(summary.resonances ?? [])],
      momentumSteps: [...(summary.momentumSteps ?? [])],
    };
    /** Rival-offense impacts (hits on the player, rival-side cryo). */
    const rivalOffense = emptySideBatch();
    let shifts = summary.shifts ?? 0;
    let sawOrbMotion = false;
    let endOutcome: "victory" | "defeat" | null = null;

    if (summary.events) {
      for (const ev of summary.events) {
        if (!ev || typeof ev.type !== "string") continue;
        const kind = normalizeEventType(ev.type);
        const isDamage = DAMAGE_KINDS.has(kind);
        const isPlayerHit = isDamage
          ? typeof ev.isPlayerHit === "boolean"
            ? ev.isPlayerHit
            : ev.target === "player" || ev.side === "player"
          : false;
        const b = all;

        switch (kind) {
          case "tick":
          case "tick_start":
          case "pulse":
          case "orb_move":
          case "orb_moved":
          case "move_orb":
          case "move":
            sawOrbMotion = true;
            break;

          case "produce":
          case "produced":
          case "spawn":
          case "orb_produced":
          case "orb_spawned":
          case "generate": {
            const val = ev.value ?? ev.amount ?? 1;
            if (ev.source === "retaliation") b.retaliations.push(val);
            else if (ev.source === "overflow") b.overflowRecycles.push(val);
            else if (ev.source === "resonator") b.resonances.push(val);
            else b.produced += 1;
            break;
          }

          case "transform":
          case "transformed":
          case "orb_transformed":
          case "amplify":
          case "boost": {
            const toValue = ev.toValue ?? ev.value ?? ev.amount ?? 1;
            if (ev.momentumStreak != null) b.momentumSteps.push({ streak: ev.momentumStreak, toValue });
            else b.transformedValues.push(toValue);
            break;
          }

          case "split":
          case "splitter":
          case "orb_split":
            b.splits.push(ev.value ?? ev.amount ?? 2);
            break;

          case "alt_flip":
          case "alternator_flip":
          case "switch_flip":
          case "diverter":
            b.altFlips += 1;
            break;

          case "mana_gain":
          case "mana_bank":
          case "dynamo":
            b.manaGains += 1;
            break;

          case "portal_warp":
          case "warp":
          case "teleport":
            b.portalWarps += 1;
            break;

          case "wrapper_echo":
            b.wrapperEchoes.push(ev.value ?? ev.toValue ?? ev.amount ?? 2);
            break;

          case "shuttle_slide":
            b.shuttleSlides.push(ev.toValue ?? ev.value ?? ev.amount ?? 4);
            break;

          case "skim":
          case "skimmer":
          case "orb_skim":
            b.skims += 1;
            break;

          case "combine":
          case "combiner":
          case "fuse":
          case "merge":
            b.combines.push(ev.outputValue ?? ev.value ?? ev.toValue ?? ev.amount ?? 2);
            break;

          case "sync_release":
          case "sync_gate":
          case "latch_release":
            b.syncReleases += 1;
            break;

          case "accumulate_charge":
          case "capacitor_charge":
          case "accumulator_charge":
          case "charge":
            b.accumulateCharges += 1;
            break;

          case "accumulate_release":
          case "capacitor_release":
          case "accumulator_release":
          case "discharge":
          case "release":
            b.accumulateReleases.push(ev.value ?? ev.amount ?? ev.toValue ?? 4);
            break;

          case "shield":
          case "shield_gain":
          case "gain_shield":
          case "barrier":
          case "block":
            b.shields.push(ev.value ?? ev.amount ?? 3);
            break;

          case "damage":
          case "hit":
          case "attack":
          case "impact":
          case "deal_damage":
            (isPlayerHit ? rivalOffense : b).damages.push({
              hpLoss: ev.hpLoss ?? ev.damage ?? ev.value ?? 0,
              blocked: ev.blocked ?? ev.shieldBlocked ?? 0,
              isPlayerHit,
            });
            break;

          case "slow":
          case "chill":
          case "freeze":
          case "apply_slow":
            (isRivalSide(ev) ? rivalOffense : b).slows.push({
              hit:
                typeof ev.hit === "boolean"
                  ? ev.hit
                  : typeof ev.applied === "boolean"
                    ? ev.applied
                    : true,
            });
            break;

          case "overheat":
          case "overload":
          case "short_circuit":
            b.overheats += 1;
            break;

          case "spill":
          case "spilled":
          case "orb_spill":
          case "orb_spilled":
          case "edge_spill":
            b.spills += 1;
            break;

          case "clash":
          case "clashed":
          case "orb_clash":
          case "collide":
          case "cancel":
            b.clashes += 1;
            b.clashTotals.push(clashTotalOf(ev));
            break;

          case "orb_blocked":
          case "blocked":
          case "frozen_sink":
            b.blocked += 1;
            break;

          case "script_event":
          case "enemy_shift":
          case "rival_shift":
          case "scripted_change":
            shifts += 1;
            break;

          case "victory":
          case "win":
          case "player_win":
            endOutcome = "victory";
            break;

          case "defeat":
          case "lose":
          case "loss":
          case "player_loss":
            endOutcome = "defeat";
            break;

          case "combat_end":
          case "battle_end":
            endOutcome =
              ev.outcome === "victory" || ev.winner === "player" ? "victory" : "defeat";
            break;

          default:
            break;
        }
      }
    }

    const withPulse = summary.includePulse !== false || sawOrbMotion;

    // Beat 1 — Flow: rim pulse (deduplicated) + routing cues as orbs leave their cells.
    if (withPulse) this.playTickPulse(at(beats.flow, 0, "flow"));
    this.scheduleFlowBeat(all, (intra) => at(beats.flow, intra, "flow"));

    // Beat 2 — Shields: both sides lock in strictly before any impact.
    this.scheduleShieldBeat(all, (intra) => at(beats.shields, intra, "shields"));

    // Beat 3 — Offense. In `Sync` both lists share one beat (rival hits a hair after the player's).
    if (staggered) {
      this.scheduleOffenseBeat(all, (intra) => at(beats.offensePlayer, intra, "offense_player"));
      // The rival "tock" only sounds when the rival offense beat actually plays.
      if (withPulse && (!timings || timings.offense_rival !== undefined)) {
        this.playTickPulse(at(beats.offenseRival, 0, "offense_rival"));
      }
      this.scheduleOffenseBeat(rivalOffense, (intra) => at(beats.offenseRival, intra, "offense_rival"));
    } else {
      const merged: SideBatch = {
        ...emptySideBatch(),
        damages: [...all.damages, ...rivalOffense.damages],
        slows: [...all.slows, ...rivalOffense.slows],
      };
      this.scheduleOffenseBeat(merged, (intra) => at(beats.offensePlayer, intra, "offense_player"));
    }

    // Beat 4 — Machines: transforms, capacitors, producers.
    this.scheduleMachineBeat(all, (intra) => at(beats.machines, intra, "machine"));

    // Beat 5 — Shift: one servo + latch, however many scripted changes fired.
    if (shifts > 0) this.playEnemyShift(at(beats.shift, 0, "shift"));

    // Outcome lands after the last beat: the last played phase start (or the shift fraction).
    const outcomeAt = timings
      ? Math.max(resolvePhaseStartSec(timings, "shift"), beats.shift * totalSec) + INTRA.outcome * k
      : at(beats.shift, INTRA.outcome);
    if (endOutcome === "victory") {
      this.playVictory(outcomeAt);
    } else if (endOutcome === "defeat") {
      this.playDefeat(outcomeAt);
    }
  }

  /** Flow beat: sync latches, splitter chimes, skim taps, alternator latches, clashes, spills, frozen-sink blocks. */
  private scheduleFlowBeat(b: SideBatch, at: (intraSec: number) => number): void {
    if (b.syncReleases > 0) this.playSyncRelease(at(INTRA.syncRelease));

    const skimCount = Math.min(2, Math.max(0, b.skims));
    for (let i = 0; i < skimCount; i++) this.playSkim(at(INTRA.skim + i * 0.02));

    const splitCount = Math.min(2, b.splits.length);
    for (let i = 0; i < splitCount; i++) this.playSplit(at(INTRA.split + i * 0.03));

    const flipCount = Math.min(2, Math.max(0, b.altFlips));
    for (let i = 0; i < flipCount; i++) this.playAltFlip(at(INTRA.altFlip + i * 0.018));

    // Clashes: the two heaviest, the second a softer mirrored "double clack" 45 ms later.
    const clashCount = Math.min(2, Math.max(0, b.clashes));
    const clashTotals = [...b.clashTotals].sort((x, y) => y - x);
    for (let i = 0; i < clashCount; i++) {
      this.playOrbClash(clashTotals[i] ?? 0, at(INTRA.clash + i * 0.045), i === 0 ? 1 : 0.68);
    }

    const spillCount = Math.min(2, Math.max(0, b.spills));
    for (let i = 0; i < spillCount; i++) this.playSpill(at(INTRA.spill + i * 0.022));

    const blockedCount = Math.min(2, Math.max(0, b.blocked));
    for (let i = 0; i < blockedCount; i++) this.playBlocked(at(INTRA.blocked + i * 0.022));
  }

  /** Shields beat: the two largest shield chords. */
  private scheduleShieldBeat(b: SideBatch, at: (intraSec: number) => number): void {
    if (b.shields.length === 0) return;
    const topShields = [...b.shields].sort((x, y) => y - x).slice(0, 2);
    topShields.forEach((val, idx) => this.playShield(val, at(idx * 0.024)));
  }

  /** Offense beat: impacts (aggregated per target so simultaneous hits stay punchy) & cryo shots. */
  private scheduleOffenseBeat(b: SideBatch, at: (intraSec: number) => number): void {
    if (b.damages.length > 0) {
      let playerLoss = 0;
      let playerBlocked = 0;
      let hasPlayerHit = false;
      let enemyLoss = 0;
      let enemyBlocked = 0;
      let hasEnemyHit = false;

      for (const dmg of b.damages) {
        if (dmg.isPlayerHit) {
          hasPlayerHit = true;
          playerLoss += Math.max(0, finiteOr(dmg.hpLoss, 0));
          playerBlocked += Math.max(0, finiteOr(dmg.blocked ?? 0, 0));
        } else {
          hasEnemyHit = true;
          enemyLoss += Math.max(0, finiteOr(dmg.hpLoss, 0));
          enemyBlocked += Math.max(0, finiteOr(dmg.blocked ?? 0, 0));
        }
      }

      let intra: number = INTRA.damage;
      if (hasEnemyHit) {
        this.playDamage(enemyLoss, enemyBlocked, false, at(intra));
        intra += 0.036;
      }
      if (hasPlayerHit) {
        this.playDamage(playerLoss, playerBlocked, true, at(intra));
      }
    }

    if (b.slows.length > 0) {
      const orderedSlows = [...b.slows].sort((x, y) => Number(y.hit) - Number(x.hit)).slice(0, 2);
      orderedSlows.forEach((slow, idx) => this.playSlow(slow.hit, at(INTRA.slow + idx * 0.028)));
    }
  }

  /** Machines beat: transforms (ascending ladder), momentum zips, special producers, capacitor charges / releases, producers, fusions, warps, mana. */
  private scheduleMachineBeat(b: SideBatch, at: (intraSec: number) => number): void {
    if (b.transformedValues.length > 0) {
      const sorted = [...b.transformedValues].sort((x, y) => x - y);
      const picked =
        sorted.length <= 3
          ? sorted
          : [sorted[0], sorted[Math.floor(sorted.length / 2)], sorted[sorted.length - 1]];
      picked.forEach((val, idx) => this.playTransform(val, at(INTRA.transform + idx * 0.026)));
    }

    // Momentum rails: up to two steps, ascending by streak so chained rails climb the ladder.
    if (b.momentumSteps.length > 0) {
      const sorted = [...b.momentumSteps]
        .map((m) => ({ streak: finiteOr(m.streak, 1), toValue: finiteOr(m.toValue, 1) }))
        .sort((x, y) => x.streak - y.streak || x.toValue - y.toValue);
      const picked = sorted.length <= 2 ? sorted : [sorted[0], sorted[sorted.length - 1]];
      picked.forEach((m, idx) => this.playMomentum(m.streak, m.toValue, at(INTRA.momentum + idx * 0.03)));
    }

    // Special producers: one bespoke cue each (the largest value), however many fired.
    if (b.resonances.length > 0) {
      this.playResonate(Math.max(...b.resonances.map((v) => finiteOr(v, 1))), at(INTRA.resonate));
    }
    if (b.retaliations.length > 0) {
      this.playRetaliate(Math.max(...b.retaliations.map((v) => finiteOr(v, 1))), at(INTRA.retaliate));
    }
    if (b.overflowRecycles.length > 0) {
      this.playOverflowRecycle(Math.max(...b.overflowRecycles.map((v) => finiteOr(v, 1))), at(INTRA.overflow));
    }

    const chargeCount = Math.min(2, Math.max(0, b.accumulateCharges));
    for (let i = 0; i < chargeCount; i++) this.playAccumulateCharge(at(INTRA.charge + i * 0.024));

    if (b.accumulateReleases.length > 0) {
      const topReleases = [...b.accumulateReleases].sort((x, y) => y - x).slice(0, 2);
      topReleases.forEach((val, idx) => this.playAccumulateRelease(val, at(INTRA.release + idx * 0.028)));
    }

    const produceCount = Math.min(2, Math.max(0, b.produced));
    for (let i = 0; i < produceCount; i++) this.playProduce(at(INTRA.produce + i * 0.022));

    if (b.overheats > 0) this.playOverheat(at(INTRA.overheat));

    if (b.combines.length > 0) {
      const topCombine = Math.max(...b.combines.map((v) => finiteOr(v, 2)));
      this.playCombine(topCombine, at(INTRA.combine));
    }

    const warpCount = Math.min(2, Math.max(0, b.portalWarps));
    for (let i = 0; i < warpCount; i++) this.playPortalWarp(at(INTRA.portalWarp + i * 0.03));

    if (b.wrapperEchoes.length > 0) {
      const topEchoes = [...b.wrapperEchoes].sort((x, y) => y - x).slice(0, 2);
      topEchoes.forEach((val, idx) => this.playWrapperEcho(val, at(INTRA.portalWarp + idx * 0.035)));
    }

    if (b.shuttleSlides.length > 0) {
      const topSlides = [...b.shuttleSlides].sort((x, y) => y - x).slice(0, 2);
      topSlides.forEach((val, idx) => this.playShuttleSlide(val, at(INTRA.transform + idx * 0.03)));
    }

    // One charge arpeggio however many Dynamos banked mana this tick.
    if (b.manaGains > 0) this.playManaGain(at(INTRA.manaGain));
  }
}

export const soundEngine = new SoundEngine({ persistMuteKey: MUTE_STORAGE_KEY });
