/**
 * Special-tile machine cues: Retaliation Core, Overflow Core, Resonator coil, and Momentum rails.
 */

import {
  MIN_GAIN,
  MOMENTUM_LADDER_SEMITONES,
  RESONATOR_ARC_SEC,
  RESONATOR_BAND_HZ,
  RESONATOR_BUZZ_HZ,
  RESONATOR_ROOT_HZ,
  RESONATOR_ZAPS,
  WET,
} from "../constants";
import { applyEnvelope, clamp, scheduleCleanup } from "../dsp";
import type { SynthBus } from "../types";

/**
 * Retaliation Core: a crimson counter-surge — a quick gritty metallic swell (saw through a
 * rising bandpass + grit noise) snapping into a taut brass-bell strike. Intensity and register
 * climb gently with `value` (log scale, capped).
 */
export function playRetaliateCue(bus: SynthBus, value: number, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const safeVal = Number.isFinite(value) ? Math.max(1, value) : 1;
  const energy = clamp(Math.log2(safeVal) / 5, 0, 1);
  const pitch = bus.vary(0.02);
  const root = 349.23 * Math.pow(2, (energy * 5) / 12) * pitch; // F4 → up to A#4
  const pan = 0.16 + bus.nudge(0.05);
  const snapAt = t + 0.07;

  // Brass-bell snap (carrier created first): bright FM strike, ratio 1 = brassy
  bus.bell(ctx, {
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
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
    bus.bell(ctx, {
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
export function playOverflowRecycleCue(bus: SynthBus, value: number, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const safeVal = Number.isFinite(value) ? Math.max(1, value) : 1;
  const energy = clamp(Math.log2(safeVal) / 5, 0, 1);
  const chime = 1318.51 * Math.pow(2, (energy * 4) / 12); // E6 → up to G#6
  const chimeAt = t + 0.085;

  // Bright pure glass chime (carrier created first) — same ratio as the shield bells
  bus.bell(ctx, {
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
  bus.bell(ctx, {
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
    bus.tone(ctx, {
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
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
 * Resonator coil hum: detuned saw pair + fifth + FM octave shimmer summed into a resonant
 * bandpass sweeping 850 Hz → 2.4 kHz → 1.4 kHz (scaled by `energy`), then amplitude-buzzed by a
 * 60–90 Hz sine like mains-coupled transformer hum. Routed through the velvet room.
 */
function resonatorCoil(
  bus: SynthBus,
  ctx: AudioContext,
  start: number,
  root: number,
  energy: number,
  pan: number,
): void {
  if (!bus.getDryBus()) return;
  const dur = 0.25 + energy * 0.02;
  const end = start + dur;
  const stopAt = end + 0.02;
  const nodes: AudioNode[] = [];
  const sources: OscillatorNode[] = [];

  const coilSum = ctx.createGain();
  coilSum.gain.setValueAtTime(1, start);
  nodes.push(coilSum);

  const addSaw = (
    freq: number,
    cents: number,
    level: number,
    type: OscillatorType = "sawtooth",
  ): OscillatorNode => {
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
  buzzLfo.frequency.setValueAtTime(
    RESONATOR_BUZZ_HZ[0] + energy * (RESONATOR_BUZZ_HZ[1] - RESONATOR_BUZZ_HZ[0]),
    start,
  );
  buzzDepth.gain.setValueAtTime(0.26, start);
  buzzLfo.connect(buzzDepth);
  buzzDepth.connect(buzz.gain);
  nodes.push(buzz, buzzLfo, buzzDepth);
  sources.push(buzzLfo);

  const env = ctx.createGain();
  applyEnvelope(env.gain, start, 0.006, 0.06 + energy * 0.02, end);
  nodes.push(env);

  coilSum.connect(band);
  band.connect(buzz);
  buzz.connect(env);
  bus.routeVoice(ctx, env, { wet: WET.bloom, pan }, start, nodes);

  for (const src of sources) {
    src.start(start);
    src.stop(stopAt);
  }
  scheduleCleanup(rootOsc, nodes);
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
export function playResonateCue(bus: SynthBus, value: number, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const safeVal = Number.isFinite(value) ? Math.max(1, value) : 1;
  const energy = clamp(Math.log2(safeVal) / 5, 0, 1);
  const root = RESONATOR_ROOT_HZ * Math.pow(2, (energy * 7) / 12); // C4 → up to G4
  const spark = bus.vary(0.03);
  const pan = bus.nudge(0.12);

  // Electrified harmonic coil hum (root saw created first).
  resonatorCoil(bus, ctx, t + 0.004, root, energy, pan);

  // Soft sine anchor: keeps the coil's pitch clearly musical under the buzz.
  bus.tone(ctx, {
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
  bus.noise(ctx, {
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
    bus.arcZap(ctx, {
      freq: clamp(zap.freq * spark, 2200, 4000),
      startTime: t + zap.at * bus.vary(0.08),
      duration: zap.dur,
      gain: zap.gain * zapLevel,
      wet: WET.click * 2,
      pan: pan + (i % 2 === 0 ? -0.18 : 0.18),
    });
  }
}

/**
 * Momentum rail: an accelerating railgun zip — a crisp induction click, then a pitched FM chirp
 * that glides up onto a rung of a major ladder chosen by `streak` (1 → 2 → 3 → 4 → 5+), so
 * chained rails play an exhilarating ascending arpeggio. `toValue` adds strike brightness.
 */
export function playMomentumCue(
  bus: SynthBus,
  streak: number,
  toValue: number,
  offsetSec = 0,
): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;
  const rung =
    clamp(Math.round(Number.isFinite(streak) ? streak : 1), 1, MOMENTUM_LADDER_SEMITONES.length) -
    1;
  const target = 392.0 * Math.pow(2, MOMENTUM_LADDER_SEMITONES[rung] / 12); // G4 ladder
  const safeVal = Number.isFinite(toValue) ? Math.max(1, toValue) : 1;
  const bright = clamp(Math.log2(safeVal) / 5, 0, 1);
  const climb = rung / (MOMENTUM_LADDER_SEMITONES.length - 1);
  const pan = -0.3 + climb * 0.6;
  const pitch = bus.vary(0.015);
  const landAt = t + 0.03;

  // Rung strike (carrier created first): woody FM pluck on the ladder note
  bus.bell(ctx, {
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
  bus.noise(ctx, {
    startTime: t,
    duration: 0.004,
    attack: 0.0003,
    gain: 0.055,
    filterType: "highpass",
    filterFreq: 5200 * pitch,
    wet: WET.click,
    pan: pan * 0.5,
  });
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
    bus.tone(ctx, {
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
