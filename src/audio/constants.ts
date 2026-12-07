/**
 * Timing, DSP, reverb, and musical constants for LIVE CIRCUIT's audio engine.
 */

import type { AudioBeatFractions, TickPhaseName } from "./types";

/** Engine-order phase names, in order. */
export const TICK_PHASE_NAMES: readonly TickPhaseName[] = [
  "flow",
  "shields",
  "offense_player",
  "offense_rival",
  "machine",
  "shift",
];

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

/**
 * Bright major / Lydian-flavoured ladder for `playTransform`. Value doublings climb
 * two rungs: 1→C5, 2→E5, 4→A5, 8→C6, 16→E6, 32+→G6 (capped so it never turns shrill).
 */
export const TRANSFORM_LADDER_HZ = [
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
export const MOMENTUM_LADDER_SEMITONES = [0, 4, 7, 12, 16] as const;

/** Length (seconds) of one tick phrase at `timeScale = 1`. */
export const BASE_TICK_SEC = 0.4;

/**
 * Intra-beat offsets (seconds at `timeScale = 1`) of each cue after its engine-order beat start.
 * They scale with the phrase so dense beats stay crisp at any speed.
 */
export const INTRA = {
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
  reflect: 0.012,
  slow: 0.018,
  siphon: 0.022,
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
export const NORMAL_WET_RETURN = 0.85;
export const DISTANT_RAMP_SEC = 0.2;

/** Reverb send levels. */
export const WET = {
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
export const RESONATOR_ZAPS = [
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
export const MECH_JITTER = 0.035;

export const MIN_GAIN = 0.0001;
export const NOISE_DURATION_SEC = 1.0;
export const ROOM_SECONDS = 0.32;
export const ROOM_PREDELAY_SEC = 0.004;

export const MUTE_STORAGE_KEY = "live-circuit:muted";

export const DAMAGE_KINDS: ReadonlySet<string> = new Set([
  "damage",
  "hit",
  "attack",
  "impact",
  "deal_damage",
]);
