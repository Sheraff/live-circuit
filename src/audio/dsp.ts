/**
 * Pure utilities, deterministic PRNG, procedural room IR, master bus builder,
 * voice-level DSP primitives, and tick-batch aggregation helpers.
 */

import {
  DISTANT_CUTOFF_HZ,
  DISTANT_HIGHPASS_HZ,
  DISTANT_Q,
  HIGHPASS_Q,
  MECH_JITTER,
  MIN_GAIN,
  NOISE_DURATION_SEC,
  NORMAL_CUTOFF_HZ,
  NORMAL_HIGHPASS_HZ,
  NORMAL_Q,
  ROOM_PREDELAY_SEC,
  ROOM_SECONDS,
  TICK_PHASE_NAMES,
} from "./constants";
import type {
  ArcZapSpec,
  AudioEventLike,
  BellSpec,
  MasterBusNodes,
  NoiseSpec,
  SideBatch,
  SputterNoiseSpec,
  SynthBus,
  SynthBusHost,
  TickPhaseName,
  ToneSpec,
  VoiceRouting,
} from "./types";

// -----------------------------------------------------------------------------
// Pure math & event helpers
// -----------------------------------------------------------------------------

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** Summed magnitude of the orbs a clash cancelled (`cancelledValues`, else `value` / `amount`). */
export function clashTotalOf(event: AudioEventLike): number {
  const values = Array.isArray(event.cancelledValues) ? event.cancelledValues : null;
  if (values && values.length > 0) {
    let total = 0;
    for (const v of values) if (typeof v === "number" && Number.isFinite(v)) total += Math.abs(v);
    return total;
  }
  const fallback = event.value ?? event.amount ?? 0;
  return Number.isFinite(fallback) ? Math.max(0, fallback) : 0;
}

export function normalizeEventType(raw: string): string {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[-\s]+/g, "_")
    .toLowerCase();
}

export function defaultNow(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

/** Browser-only storage accessor: null under Node/SSR, sandboxed iframes, or blocked storage. */
export function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readPersistedMute(key: string): boolean | null {
  try {
    const raw = getStorage()?.getItem(key);
    if (raw === "1") return true;
    if (raw === "0") return false;
    return null;
  } catch {
    return null;
  }
}

export function writePersistedMute(key: string, muted: boolean): void {
  try {
    getStorage()?.setItem(key, muted ? "1" : "0");
  } catch {
    // Private mode / quota / disabled storage: preference simply isn't persisted.
  }
}

export function defaultCreateAudioContext(): AudioContext | null {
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

// -----------------------------------------------------------------------------
// PRNG, Room Impulse & Node Utilities
// -----------------------------------------------------------------------------

/** Deterministic xorshift32 PRNG returning floats in [-1, 1]. */
export function makeXorshift(seed: number): () => number {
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

export function safeDisconnect(node: AudioNode): void {
  try {
    if (typeof node.disconnect === "function") node.disconnect();
  } catch {
    // Already disconnected / mock node.
  }
}

export function createNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const frameCount = Math.max(256, Math.floor(sampleRate * NOISE_DURATION_SEC));
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  const rand = makeXorshift(0x13579bdf);
  for (let i = 0; i < frameCount; i++) data[i] = rand();
  return buffer;
}

// -----------------------------------------------------------------------------
// Batch Aggregation & Phase Timing Helpers
// -----------------------------------------------------------------------------

export function emptySideBatch(): SideBatch {
  return {
    produced: 0,
    transformedValues: [],
    accumulateCharges: 0,
    accumulateReleases: [],
    shields: [],
    damages: [],
    slows: [],
    siphons: [],
    reflects: 0,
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

/** `side` / `owner` naming the rival machine (`"enemy"` / `"rival"` / `"opponent"`). */
export function isRivalSide(ev: AudioEventLike): boolean {
  const who = ev.side ?? ev.owner;
  return who === "enemy" || who === "rival" || who === "opponent";
}

/** Keeps only finite, non-negative phase starts; `null` when nothing usable was given. */
export function sanitizePhaseTimings(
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
export function resolvePhaseStartSec(
  timings: Partial<Record<TickPhaseName, number>>,
  phase: TickPhaseName,
): number {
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

// -----------------------------------------------------------------------------
// Master Bus & Room Reverb Graph Builders
// -----------------------------------------------------------------------------

/** Builds the procedural velvet-room send. Returns its input/return pair, or null if unsupported. */
export function buildRoomReverb(
  ctx: AudioContext,
  output: AudioNode,
  wetReturnLevel: number,
): { wetIn: GainNode; wetReturn: GainNode; nodes: AudioNode[] } | null {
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
    wetReturn.gain.setValueAtTime(wetReturnLevel, ctx.currentTime);

    wetIn.connect(sendTone);
    sendTone.connect(convolver);
    convolver.connect(wetReturn);
    wetReturn.connect(output);
    return { wetIn, wetReturn, nodes: [wetIn, sendTone, convolver, wetReturn] };
  } catch {
    return null;
  }
}

export function buildMasterChain(
  ctx: AudioContext,
  initialGain: number,
  distant: boolean,
  wetReturnLevel: number,
): MasterBusNodes {
  const t0 = ctx.currentTime;

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(initialGain, t0);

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
  roomHp.frequency.setValueAtTime(distant ? DISTANT_HIGHPASS_HZ : NORMAL_HIGHPASS_HZ, t0);
  roomHp.Q.setValueAtTime(HIGHPASS_Q, t0);

  // Single gentle 12 dB/oct air lowpass: transparent at 15 kHz, warmly softened when distant.
  const airLp = ctx.createBiquadFilter();
  airLp.type = "lowpass";
  airLp.frequency.setValueAtTime(distant ? DISTANT_CUTOFF_HZ : NORMAL_CUTOFF_HZ, t0);
  airLp.Q.setValueAtTime(distant ? DISTANT_Q : NORMAL_Q, t0);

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

  const reverb = buildRoomReverb(ctx, masterGain, wetReturnLevel);
  return {
    masterGain,
    dryBus,
    wetIn: reverb?.wetIn ?? null,
    wetReturn: reverb?.wetReturn ?? null,
    roomHighpass: roomHp,
    airLowpass: airLp,
    reverbNodes: reverb?.nodes ?? [],
  };
}

/** Smoothly ramps `param` from its current value to `target` over `seconds`. */
export function rampAudioParam(
  ctx: AudioContext,
  param: AudioParam,
  target: number,
  seconds: number,
  exponential = false,
): void {
  const now = ctx.currentTime;
  const current = param.value;
  if (typeof param.cancelScheduledValues === "function") param.cancelScheduledValues(now);
  param.setValueAtTime(Number.isFinite(current) ? current : target, now);
  if (exponential && current > 0 && target > 0) param.exponentialRampToValueAtTime(target, now + seconds);
  else param.linearRampToValueAtTime(target, now + seconds);
}

// -----------------------------------------------------------------------------
// Voice Routing, Envelopes & Synthesis Primitives
// -----------------------------------------------------------------------------

/** Routes a finished voice to the dry bus (optionally panned) and the room send. */
export function routeVoice(
  ctx: AudioContext,
  dryBus: GainNode | null,
  wetIn: GainNode | null,
  voiceOut: AudioNode,
  routing: VoiceRouting,
  start: number,
  nodes: AudioNode[],
): void {
  if (!dryBus) return;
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

  out.connect(dryBus);

  const wet = clamp(routing.wet ?? 0, 0, 1);
  if (wet > 0 && wetIn) {
    const send = ctx.createGain();
    send.gain.setValueAtTime(wet, start);
    out.connect(send);
    send.connect(wetIn);
    nodes.push(send);
  }
}

/** Disconnects a voice's private nodes once its source has finished. */
export function scheduleCleanup(
  source: AudioScheduledSourceNode,
  nodes: readonly AudioNode[],
  onCleanup?: () => void,
): void {
  try {
    source.onended = () => {
      onCleanup?.();
      for (const node of nodes) safeDisconnect(node);
    };
  } catch {
    // Mock nodes without onended support.
  }
}

function trackOrCleanup(
  host: SynthBusHost,
  primary: AudioScheduledSourceNode,
  sources: readonly AudioScheduledSourceNode[],
  nodes: readonly AudioNode[],
): void {
  if (host.trackVoice) host.trackVoice(primary, sources, nodes);
  else scheduleCleanup(primary, nodes);
}

export function applyEnvelope(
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
export function synthTone(host: SynthBusHost, ctx: AudioContext, spec: ToneSpec): void {
  const dryBus = host.getDryBus();
  if (!dryBus) return;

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

  applyEnvelope(env.gain, start, attack, spec.gain, start + dur);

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

  routeVoice(ctx, dryBus, host.getWetIn(), env, spec, start, nodes);
  osc.start(start);
  osc.stop(start + dur + 0.02);
  trackOrCleanup(host, osc, [osc], nodes);
}

/** Filtered noise burst read from a random point of the shared buffer (natural grain). */
export function synthNoise(host: SynthBusHost, ctx: AudioContext, spec: NoiseSpec): void {
  const dryBus = host.getDryBus();
  if (!dryBus) return;

  const source = ctx.createBufferSource();
  const buffer = host.getNoiseBuffer(ctx);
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

  applyEnvelope(env.gain, start, attack, spec.gain, start + dur);

  source.connect(filter);
  filter.connect(env);
  routeVoice(ctx, dryBus, host.getWetIn(), env, spec, start, nodes);

  const bufferDur = buffer.duration || NOISE_DURATION_SEC;
  const maxOffset = Math.max(0, bufferDur - dur - 0.03);
  const offset = maxOffset > 0 ? clamp(host.random(), 0, 1) * maxOffset : 0;
  source.start(start, offset);
  source.stop(start + dur + 0.02);
  trackOrCleanup(host, source, [source], nodes);
}

/**
 * Bandpass noise burst whose amplitude "sputters": a smooth triangle LFO modulates a gain
 * stage between `1 − depth` and 1 (no hard gating, so no clicks), under a percussive envelope.
 */
export function synthSputterNoise(
  host: SynthBusHost,
  ctx: AudioContext,
  spec: SputterNoiseSpec,
): void {
  const dryBus = host.getDryBus();
  if (!dryBus) return;

  const source = ctx.createBufferSource();
  const buffer = host.getNoiseBuffer(ctx);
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

  applyEnvelope(env.gain, start, 0.002, spec.gain, start + dur);

  source.connect(band);
  band.connect(sputter);
  sputter.connect(env);
  routeVoice(ctx, dryBus, host.getWetIn(), env, spec, start, nodes);

  const bufferDur = buffer.duration || NOISE_DURATION_SEC;
  const maxOffset = Math.max(0, bufferDur - dur - 0.03);
  const offset = maxOffset > 0 ? clamp(host.random(), 0, 1) * maxOffset : 0;
  const stopAt = start + dur + 0.02;
  source.start(start, offset);
  lfo.start(start);
  source.stop(stopAt);
  lfo.stop(stopAt);
  trackOrCleanup(host, source, [source, lfo], nodes);
}

/**
 * Two-operator FM bell: Rhodes / marimba / kalimba / glass depending on ratio.
 * The FM index decays quickly so each strike is bright and then settles into a warm,
 * near-sinusoidal tail. The carrier oscillator is always created first.
 */
export function synthBell(host: SynthBusHost, ctx: AudioContext, spec: BellSpec): void {
  const dryBus = host.getDryBus();
  if (!dryBus) return;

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

  applyEnvelope(env.gain, start, attack, spec.gain, start + dur);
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
    applyEnvelope(
      partialEnv.gain,
      start,
      attack,
      spec.gain * harmonic,
      start + Math.max(0.02, dur * 0.28),
    );
    partial.connect(partialEnv);
    partialEnv.connect(sum);
  }

  routeVoice(ctx, dryBus, host.getWetIn(), sum, spec, start, nodes);

  const stopAt = start + dur + 0.02;
  carrier.start(start);
  modulator.start(start);
  carrier.stop(stopAt);
  modulator.stop(stopAt);
  if (partial) {
    partial.start(start);
    partial.stop(start + Math.max(0.02, dur * 0.28) + 0.02);
  }
  trackOrCleanup(host, carrier, partial ? [carrier, modulator, partial] : [carrier, modulator], nodes);
}

/**
 * One high-voltage micro-zap: a sawtooth crackled by an inharmonic square modulator whose FM
 * depth collapses within the zap, dropping ~28 % in pitch through a tight bandpass.
 */
export function synthArcZap(host: SynthBusHost, ctx: AudioContext, spec: ArcZapSpec): void {
  const dryBus = host.getDryBus();
  if (!dryBus) return;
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

  applyEnvelope(env.gain, start, 0.0004, spec.gain, start + dur);
  carrier.connect(band);
  band.connect(env);
  routeVoice(ctx, dryBus, host.getWetIn(), env, spec, start, nodes);

  carrier.start(start);
  modulator.start(start);
  carrier.stop(start + dur + 0.02);
  modulator.stop(start + dur + 0.02);
  trackOrCleanup(host, carrier, [carrier, modulator], nodes);
}

/** Wraps a `SynthBusHost` into the `SynthBus` facade consumed by cue modules. */
export function createSynthBus(host: SynthBusHost): SynthBus {
  return {
    prepareCue: (offsetSec = 0) => host.prepareCue(offsetSec),
    getDryBus: () => host.getDryBus(),
    vary: (amount = MECH_JITTER) => {
      const r = clamp(host.random(), 0, 1);
      return 1 + (r * 2 - 1) * amount;
    },
    nudge: (spread: number) => {
      const r = clamp(host.random(), 0, 1);
      return (r * 2 - 1) * spread;
    },
    routeVoice: (ctx, voiceOut, routing, start, nodes) =>
      routeVoice(ctx, host.getDryBus(), host.getWetIn(), voiceOut, routing, start, nodes),
    trackVoice: (primary, sources, nodes) => trackOrCleanup(host, primary, sources, nodes),
    tone: (ctx, spec) => synthTone(host, ctx, spec),
    noise: (ctx, spec) => synthNoise(host, ctx, spec),
    sputterNoise: (ctx, spec) => synthSputterNoise(host, ctx, spec),
    bell: (ctx, spec) => synthBell(host, ctx, spec),
    arcZap: (ctx, spec) => synthArcZap(host, ctx, spec),
  };
}
