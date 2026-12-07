/**
 * Combat & defense cues: shield lock, damage (blocked / partial / player / rival),
 * cryo slow, and thermal overheat warning.
 */

import { WET } from "../constants";
import { clamp, finiteOr } from "../dsp";
import type { SynthBus } from "../types";

/** Solid damped ceramic-brass barrier lock when a shield raises (warm low-mid, zero high wind-chimes). */
export function playShieldCue(bus: SynthBus, value: number, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  const strength = clamp(finiteOr(value, 3) / 12, 0.25, 1);

  // Crisp pneumatic clamp click
  bus.noise(ctx, {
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
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
export function playDamageCue(
  bus: SynthBus,
  hpLoss: number,
  blocked: number,
  isPlayerHit: boolean,
  offsetSec = 0,
): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  const safeLoss = Math.max(0, finiteOr(hpLoss, 0));
  const safeBlocked = Math.max(0, finiteOr(blocked, 0));

  // Fully blocked → ricochet ping
  if (safeLoss <= 0 && safeBlocked > 0) {
    const intensity = clamp(0.4 + Math.log2(1 + safeBlocked) * 0.18, 0.4, 1);
    bus.bell(ctx, {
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
    bus.tone(ctx, {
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
    bus.noise(ctx, {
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
    bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.tone(ctx, {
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
  bus.noise(ctx, {
    startTime: t,
    duration: 0.02,
    attack: 0.0005,
    gain: 0.15 * intensity,
    filterType: "bandpass",
    filterFreq: isPlayerHit ? 1700 : 3000,
    q: 1.2,
    wet: 0.06,
  });
  bus.noise(ctx, {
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
    bus.tone(ctx, {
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
    bus.bell(ctx, {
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
    bus.bell(ctx, {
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
export function playSlowCue(bus: SynthBus, hit: boolean, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  if (hit) {
    const notes = [2093.0, 1760.0, 1318.51, 1174.66]; // C7 → A6 → E6 → D6
    notes.forEach((freq, idx) => {
      bus.bell(ctx, {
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
    bus.noise(ctx, {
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
    bus.noise(ctx, {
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
    bus.bell(ctx, {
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

/** Punchy short thermal hiss + warm dual-interval hardware warning chime. */
export function playOverheatCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  // Thermal hiss
  bus.noise(ctx, {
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
  bus.noise(ctx, {
    startTime: t,
    duration: 0.05,
    attack: 0.002,
    gain: 0.035,
    filterType: "highpass",
    filterFreq: 7000,
    wet: 0.1,
  });
  // Dual-interval warning chime: D6 → A5 (falling fourth — urgent, not grating)
  bus.bell(ctx, {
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
  bus.bell(ctx, {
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

/**
 * Siphon magnetic tractor cue:
 * - hit: rising magnetic tractor pull (260 → 740 Hz) + airy sweep + warm latch ping as stolen orb snaps in.
 * - miss: muted hollow magnetic hum falling softly.
 */
export function playSiphonCue(bus: SynthBus, hit: boolean, value = 4, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  if (hit) {
    const richness = clamp(Math.log2(1 + Math.max(1, finiteOr(value, 4))) / 4, 0.25, 1);
    const endHz = 620 + richness * 260;
    // Rising magnetic pull body
    bus.tone(ctx, {
      type: "triangle",
      freq: 240,
      endFreq: endHz,
      pitchTime: 0.13,
      startTime: t,
      duration: 0.16,
      attack: 0.006,
      gain: 0.075 + richness * 0.025,
      filterType: "bandpass",
      filterFreq: 680,
      filterEndFreq: 2100,
      q: 2.2,
      wet: 0.22,
    });
    // Airy magnetic sweep shimmer
    bus.noise(ctx, {
      startTime: t,
      duration: 0.14,
      attack: 0.014,
      gain: 0.032,
      filterType: "bandpass",
      filterFreq: 1800,
      filterEndFreq: 4800,
      q: 1.8,
      wet: 0.28,
    });
    // Crisp magnetic capture bell when the stolen orb seats in the receiver
    bus.bell(ctx, {
      freq: 880 + richness * 294, // A5..D6
      startTime: t + 0.095,
      duration: 0.22,
      gain: 0.065 + richness * 0.02,
      ratio: 2.0,
      index: 1.1,
      indexDecay: 0.035,
      wet: WET.bell,
      pan: 0.14,
    });
  } else {
    bus.tone(ctx, {
      type: "sine",
      freq: 300,
      endFreq: 195,
      pitchTime: 0.11,
      startTime: t,
      duration: 0.12,
      attack: 0.008,
      gain: 0.036,
      filterType: "lowpass",
      filterFreq: 900,
      wet: 0.18,
    });
  }
}

/** Crisp metallic prism ricochet shimmer when a Reflector bounces Cryo or Siphon back. */
export function playReflectCue(bus: SynthBus, offsetSec = 0): void {
  const ready = bus.prepareCue(offsetSec);
  if (!ready) return;
  const { ctx, t } = ready;

  // Ultra-crisp optical mirror transient click
  bus.noise(ctx, {
    startTime: t,
    duration: 0.011,
    attack: 0.0005,
    gain: 0.075,
    filterType: "highpass",
    filterFreq: 4800,
    q: 1.2,
    wet: 0.16,
  });
  // Twin silver-glass prism ricochet bells (B6 + E7 fifth)
  bus.bell(ctx, {
    freq: 1975.53, // B6
    startTime: t,
    duration: 0.26,
    gain: 0.072,
    ratio: 2.76,
    index: 1.2,
    indexDecay: 0.032,
    wet: WET.glass,
    pan: -0.22,
  });
  bus.bell(ctx, {
    freq: 2637.02, // E7
    startTime: t + 0.018,
    duration: 0.24,
    gain: 0.052,
    ratio: 2.76,
    index: 0.9,
    indexDecay: 0.028,
    wet: WET.glass,
    pan: 0.22,
  });
}
