/**
 * Standard & Rube Goldberg machine-beat cues: produce, transform, accumulator
 * charge/release, Dynamo mana gain, portal warp, wrapper echo, shuttle slide, and combine.
 */

import { TRANSFORM_LADDER_HZ, WET } from "../constants";
import { clamp, finiteOr } from "../dsp";
import type { SynthBus } from "../types";

/** Soft muted wooden-felt pop when a generator emits an orb (grounded, zero ringing bell). */
export function playProduceCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();

  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
export function playTransformCue(bus: SynthBus, toValue: number, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  const safeVal = Number.isFinite(toValue) ? Math.max(1, toValue) : 1;
  const lastRung = TRANSFORM_LADDER_HZ.length - 1;
  const rung = clamp(Math.round(Math.log2(safeVal) * 2), 0, lastRung);
  const target = TRANSFORM_LADDER_HZ[rung];
  const energy = rung / lastRung; // 0 → 1
  const pan = (rung % 2 === 0 ? -1 : 1) * (0.1 + energy * 0.14);

  // Single warm damped wooden-pluck voice (tight lowpass so high tiers stay silky, never piercing)
  bus.bell(ctx, {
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
  bus.tone(ctx, {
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
export function playAccumulateChargeCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
export function playAccumulateReleaseCue(bus: SynthBus, value: number, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  const power = clamp(finiteOr(value, 4) / 16, 0.25, 1);

  // Crisp release transient
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
    bus.tone(ctx, {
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
  bus.bell(ctx, {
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

/**
 * Dynamo banks bonus mana: a bright ascending electric battery-charge arpeggio — warm FM bell
 * notes climbing A5 → C#6 → E6 over a soft rising charge hum and a tiny contact spark.
 */
export function playManaGainCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  const notes = [880.0, 1108.73, 1318.51]; // A5 → C#6 → E6
  notes.forEach((freq, idx) => {
    bus.bell(ctx, {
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
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
export function playPortalWarpCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  // Resonant phase-shift sweep (created first, exactly on the offset)
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
  bus.bell(ctx, {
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
export function playWrapperEchoCue(bus: SynthBus, value = 2, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();
  const boost = Math.min(1.18, 1 + Math.log2(Math.max(1, value)) * 0.03);

  // 1. Muted spring-hop upward glide
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
export function playShuttleSlideCue(bus: SynthBus, toValue = 4, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();
  const energy = clamp(Math.log2(Math.max(1, finiteOr(toValue, 4))) / 6, 0, 1);

  // 1. Dry machined rail slide friction
  bus.noise(ctx, {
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
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
 * Combiner fusion: two warm low-mid magnetic voices pull together into a single grounded
 * wooden-bass thump + crisp contact clack (zero high bells).
 */
export function playCombineCue(bus: SynthBus, outputValue: number, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  const safeVal = Number.isFinite(outputValue) ? Math.max(1, outputValue) : 1;
  const energy = clamp(Math.log2(safeVal) / 5, 0, 1); // 1 → 0, 32+ → 1
  const root = 174.61 * Math.pow(2, (energy * 6) / 12); // F3 → up to B3

  // Left & right converging warm glides
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
