/**
 * Flow-beat & clock cues: tick pulse, frozen-sink block, spill, orb clash,
 * alternator flip, splitter cleave, skim shear, and sync-gate release.
 */

import {
  ORB_CLASH_CRACKLE_HZ,
  ORB_CLASH_CRACKLE_SEC,
  ORB_CLASH_DUD_HZ,
  ORB_CLASH_DUD_SEC,
  ORB_CLASH_HEAVY_TOTAL,
  ORB_CLASH_PING_HZ,
  ORB_CLASH_PING_RATIO,
  ORB_CLASH_SPUTTER_HZ,
  WET,
} from "../constants";
import { clamp, finiteOr } from "../dsp";
import type { SynthBus } from "../types";

/** Ultra-tight warm analog rim / woodblock metronome pulse. */
export function playTickPulseCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary(0.015);

  // Stick contact
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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

/** "Orb hit frozen glass": muted icy thud + crisp crystal tap + frost crackle. */
export function playBlockedCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  // Muted icy thud (created first)
  bus.tone(ctx, {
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
  bus.noise(ctx, {
    startTime: t + 0.002,
    duration: 0.025,
    attack: 0.0008,
    gain: 0.05,
    filterType: "highpass",
    filterFreq: 5200,
    wet: 0.12,
  });
  // Frozen crystal tap
  bus.bell(ctx, {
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

/** Gentle short airy release puff (downward bandpass noise sweep). */
export function playSpillCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  bus.noise(ctx, {
    startTime: t,
    duration: 0.11,
    attack: 0.01,
    gain: 0.07,
    filterType: "bandpass",
    filterFreq: 2600,
    filterEndFreq: 700,
    q: 1.3,
    wet: 0.12,
    pan: bus.nudge(0.3),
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
export function playOrbClashCue(
  bus: SynthBus,
  cancelledTotal = 0,
  offsetSec = 0,
  emphasis = 1,
): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  const total = Math.max(0, finiteOr(cancelledTotal, 0));
  const weight = clamp(Math.log2(1 + total) / 5, 0, 1); // 0 → 31+
  const heavy = total >= ORB_CLASH_HEAVY_TOTAL;
  const level = clamp(finiteOr(emphasis, 1), 0.2, 1) * (0.86 + weight * 0.18);
  const pitch = bus.vary(0.02);
  const side = bus.nudge(0.06);
  const [pingLow, pingHigh] = ORB_CLASH_PING_HZ;

  // Impact clack — ceramic ping A (carrier created first), left
  bus.bell(ctx, {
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
  bus.bell(ctx, {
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
  bus.noise(ctx, {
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
  bus.sputterNoise(ctx, {
    startTime: t + crackleAt,
    duration: crackleEnd - crackleAt,
    gain: 0.075 * level,
    filterFreq: ORB_CLASH_CRACKLE_HZ[0],
    filterEndFreq: ORB_CLASH_CRACKLE_HZ[1],
    q: 2.4,
    sputterHz: ORB_CLASH_SPUTTER_HZ * bus.vary(0.08),
    depth: 0.7,
    wet: 0.1,
    pan: -side,
  });
  // Pitch-drop zap riding the crackle
  bus.arcZap(ctx, {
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
  bus.tone(ctx, {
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
    bus.tone(ctx, {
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

/**
 * Alternator / switchgate flip: a crisp mechanical diverter latch — a tight high-passed
 * snap, a short 1.4 kHz → 900 Hz metal tongue, and a tiny low detent knock 12 ms later.
 */
export function playAltFlipCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();
  const pan = bus.nudge(0.18);

  // Metal tongue (created first)
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
export function playSplitCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();

  // Left wood-tap
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
 * Skim pipe: a crisp metallic shear — a blade click (tight bandpassed noise + a short metal
 * tongue) with a bright high ping — over a soft main pulse (the remainder carrying on), then
 * ~35 ms later a delicate side-tap ping as the peeled 1-orb slides off to the side.
 */
export function playSkimCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();
  const side = 0.42 + Math.abs(bus.nudge(0.06));

  // Soft main pulse (created first): the remainder carries straight on
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.bell(ctx, {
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
  bus.noise(ctx, {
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
 * Sync gate release — the heavy dual-bolt pneumatic unclamp: a crisp twin mechanical
 * latch-snap (two tight clicks 18 ms apart, panned to either bolt), a brief pressurized release
 * breath with a low release thunk, then a bold unison fifth chime as both orbs fire together.
 */
export function playSyncReleaseCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const pitch = bus.vary();
  const spread = 0.22 + Math.abs(bus.nudge(0.06));

  // Twin latch snaps (bolt A left, bolt B right)
  [0, 0.018].forEach((dt, idx) => {
    const pan = (idx === 0 ? -1 : 1) * spread;
    bus.tone(ctx, {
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
    bus.noise(ctx, {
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
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
  bus.bell(ctx, {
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
  bus.bell(ctx, {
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
  bus.tone(ctx, {
    type: "sine",
    freq: root / 2,
    startTime: t + 0.04,
    duration: 0.22,
    attack: 0.004,
    gain: 0.03,
    wet: WET.body,
  });
}
