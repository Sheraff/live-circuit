/**
 * UI / Action-phase foley cues: pickup, rotate, place, move, remove, undo, invalid, hover.
 */

import { WET } from "../constants";
import type { SynthBus } from "../types";

/** Lifting a piece to drag: crisp upward lift-click + tiny muted rising body tap. */
export function playPickupCue(bus: SynthBus): void {
  const ready = bus.prepareCue();
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();
  const cutoff = bus.vary();
  const pan = bus.nudge(0.08);

  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
export function playRotateCue(bus: SynthBus): void {
  const ready = bus.prepareCue();
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();
  const cutoff = bus.vary();
  const pan = bus.nudge(0.08);

  // Layer 1: shutter impulse
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
export function playPlaceCue(bus: SynthBus): void {
  const ready = bus.prepareCue();
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();
  const cutoff = bus.vary();
  const pan = bus.nudge(0.06);

  // Crisp brass contact
  bus.noise(ctx, {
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
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.bell(ctx, {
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
export function playMoveCue(bus: SynthBus): void {
  const ready = bus.prepareCue();
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();
  const cutoff = bus.vary();
  const pan = bus.nudge(0.1);

  // Brushed glide
  bus.noise(ctx, {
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
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
export function playRemoveCue(bus: SynthBus): void {
  const ready = bus.prepareCue();
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary(0.02);

  bus.noise(ctx, {
    startTime: t,
    duration: 0.008,
    attack: 0.0005,
    gain: 0.09,
    filterType: "highpass",
    filterFreq: 4200,
    q: 0.7,
    wet: WET.click,
  });
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
export function playUndoCue(bus: SynthBus): void {
  const ready = bus.prepareCue();
  if (!ready) return;
  const { ctx, t } = ready;

  for (const [offset, cutoff] of [
    [0, 1500],
    [0.05, 1250],
  ] as const) {
    bus.noise(ctx, {
      startTime: t + offset,
      duration: 0.008,
      attack: 0.0005,
      gain: 0.09,
      filterType: "bandpass",
      filterFreq: cutoff * bus.vary(0.02),
      q: 3,
      wet: WET.click,
    });
  }
  bus.bell(ctx, {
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
  bus.bell(ctx, {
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
export function playInvalidCue(bus: SynthBus): void {
  const ready = bus.prepareCue();
  if (!ready) return;
  const { ctx, t } = ready;

  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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

/** Synthesizes the whisper-quiet tactile hover tick (throttling is handled by `SoundEngine`). */
export function playHoverVoice(bus: SynthBus, ctx: AudioContext, t: number): void {
  const pitch = bus.vary();
  const cutoff = bus.vary();

  bus.noise(ctx, {
    startTime: t,
    duration: 0.006,
    attack: 0.0005,
    gain: 0.04,
    filterType: "bandpass",
    filterFreq: 4200 * cutoff,
    q: 2.5,
  });
  bus.tone(ctx, {
    type: "sine",
    freq: 2400 * pitch,
    startTime: t,
    duration: 0.008,
    attack: 0.0008,
    gain: 0.012,
  });
}
