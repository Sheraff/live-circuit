/**
 * Shift & match-outcome cues: rival-shift fanfare, victory arpeggio, and defeat tape-stop.
 */

import {
  ENEMY_SHIFT_CHIME_RATIO,
  ENEMY_SHIFT_MOTIF,
  ENEMY_SHIFT_RATCHET_AT,
  ENEMY_SHIFT_THUNK_AT,
  WET,
} from "../constants";
import type { SynthBus } from "../types";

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
export function playEnemyShiftCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const mech = bus.vary(0.02);
  // Tiny shared detune for the call: intervals stay exact, the instrument never sounds sampled.
  const tune = bus.vary(0.006);

  // --- 1. Servo-ratchet / relay clunk -----------------------------------------------------
  const thunkAt = t + ENEMY_SHIFT_THUNK_AT;
  // Servo whir spinning up into the latch
  bus.tone(ctx, {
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
    bus.noise(ctx, {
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
    bus.bell(ctx, {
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
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
      bus.tone(ctx, {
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
    bus.bell(ctx, {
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
  bus.tone(ctx, {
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
export function playVictoryCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  // Warm root bed
  bus.tone(ctx, {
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
    bus.bell(ctx, {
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
  bus.bell(ctx, {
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
export function playDefeatCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  // Soft relay click-off
  bus.noise(ctx, {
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
    bus.tone(ctx, {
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
  bus.tone(ctx, {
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
