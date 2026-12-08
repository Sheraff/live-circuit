import { describe, expect, it, vi } from "vitest";
import {
  BASE_TICK_SEC,
  DISTANT_CUTOFF_HZ,
  DISTANT_HIGHPASS_HZ,
  DISTANT_Q,
  DISTANT_VOLUME_SCALE,
  DISTANT_WET_SCALE,
  ENEMY_SHIFT_CHIME_RATIO,
  ENEMY_SHIFT_MOTIF,
  ENEMY_SHIFT_RATCHET_AT,
  ENEMY_SHIFT_THUNK_AT,
  HIGHPASS_Q,
  NORMAL_CUTOFF_HZ,
  NORMAL_HIGHPASS_HZ,
  NORMAL_Q,
  ORB_CLASH_CRACKLE_HZ,
  ORB_CLASH_CRACKLE_SEC,
  ORB_CLASH_DUD_HZ,
  ORB_CLASH_DUD_SEC,
  ORB_CLASH_HEAVY_TOTAL,
  ORB_CLASH_PING_HZ,
  ORB_CLASH_PING_RATIO,
  ORB_CLASH_SPUTTER_HZ,
  RESONATOR_ARC_SEC,
  RESONATOR_BAND_HZ,
  RESONATOR_BUZZ_HZ,
  RESONATOR_ROOT_HZ,
  STAGGER_RIVAL_START,
  STAGGER_SHIFT_AT,
  STAG_AUDIO_BEATS,
  SYNC_AUDIO_BEATS,
  SoundEngine,
  fillRoomImpulse,
  soundEngine,
} from "./soundEngine";

interface ParamCall {
  method:
    | "setValueAtTime"
    | "linearRampToValueAtTime"
    | "exponentialRampToValueAtTime"
    | "cancelScheduledValues";
  value?: number;
  time: number;
}

class MockAudioParam {
  value = 0;
  readonly calls: ParamCall[] = [];

  setValueAtTime(value: number, time: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(time)) throw new Error("non-finite param");
    this.value = value;
    this.calls.push({ method: "setValueAtTime", value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(time)) throw new Error("non-finite param");
    this.value = value;
    this.calls.push({ method: "linearRampToValueAtTime", value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    if (!(value > 0)) {
      throw new Error("exponentialRampToValueAtTime requires positive target value");
    }
    this.value = value;
    this.calls.push({ method: "exponentialRampToValueAtTime", value, time });
    return this;
  }

  cancelScheduledValues(time: number): this {
    this.calls.push({ method: "cancelScheduledValues", time });
    return this;
  }
}

class MockNode {
  readonly connections: unknown[] = [];
  disconnected = false;
  connect(dest: unknown): unknown {
    this.connections.push(dest);
    return dest;
  }
  disconnect(): void {
    this.disconnected = true;
  }
}

class MockGainNode extends MockNode {
  readonly gain = new MockAudioParam();
}

class MockBiquadFilterNode extends MockNode {
  type: BiquadFilterType = "lowpass";
  readonly frequency = new MockAudioParam();
  readonly Q = new MockAudioParam();
  readonly gain = new MockAudioParam();
}

class MockDynamicsCompressorNode extends MockNode {
  readonly threshold = new MockAudioParam();
  readonly knee = new MockAudioParam();
  readonly ratio = new MockAudioParam();
  readonly attack = new MockAudioParam();
  readonly release = new MockAudioParam();
}

class MockConvolverNode extends MockNode {
  buffer: MockAudioBuffer | null = null;
  normalize = false;
}

class MockStereoPannerNode extends MockNode {
  readonly pan = new MockAudioParam();
}

class MockScheduledSource extends MockNode {
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;

  start(when = 0): void {
    this.startedAt = when;
  }

  stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class MockOscillatorNode extends MockScheduledSource {
  type: OscillatorType = "sine";
  readonly frequency = new MockAudioParam();
  readonly detune = new MockAudioParam();
}

class MockBufferSourceNode extends MockScheduledSource {
  buffer: MockAudioBuffer | null = null;
  startOffset: number | null = null;

  override start(when = 0, offset = 0): void {
    this.startedAt = when;
    this.startOffset = offset;
  }
}

class MockAudioBuffer {
  readonly length: number;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  readonly duration: number;
  private readonly channelData: Float32Array[];

  constructor(channels: number, length: number, sampleRate: number) {
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.channelData = Array.from({ length: channels }, () => new Float32Array(length));
  }

  getChannelData(channel: number): Float32Array {
    return this.channelData[channel];
  }
}

interface MockFeatures {
  convolver?: boolean;
  panner?: boolean;
}

class MockAudioContext {
  currentTime = 10.0;
  sampleRate = 48000;
  state: AudioContextState = "suspended";
  readonly destination = { kind: "destination" };

  readonly oscillators: MockOscillatorNode[] = [];
  readonly bufferSources: MockBufferSourceNode[] = [];
  readonly gains: MockGainNode[] = [];
  readonly filters: MockBiquadFilterNode[] = [];
  readonly compressors: MockDynamicsCompressorNode[] = [];
  readonly convolvers: MockConvolverNode[] = [];
  readonly panners: MockStereoPannerNode[] = [];
  readonly buffers: MockAudioBuffer[] = [];

  readonly resume = vi.fn(async () => {
    this.state = "running";
  });
  readonly close = vi.fn(async () => {
    this.state = "closed";
  });

  createConvolver?: () => MockConvolverNode;
  createStereoPanner?: () => MockStereoPannerNode;

  constructor(features: MockFeatures = {}) {
    if (features.convolver !== false) {
      this.createConvolver = () => {
        const node = new MockConvolverNode();
        this.convolvers.push(node);
        return node;
      };
    }
    if (features.panner !== false) {
      this.createStereoPanner = () => {
        const node = new MockStereoPannerNode();
        this.panners.push(node);
        return node;
      };
    }
  }

  createOscillator(): MockOscillatorNode {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  createGain(): MockGainNode {
    const node = new MockGainNode();
    this.gains.push(node);
    return node;
  }

  createBiquadFilter(): MockBiquadFilterNode {
    const node = new MockBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  createDynamicsCompressor(): MockDynamicsCompressorNode {
    const node = new MockDynamicsCompressorNode();
    this.compressors.push(node);
    return node;
  }

  createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
    const buf = new MockAudioBuffer(channels, length, sampleRate);
    this.buffers.push(buf);
    return buf;
  }

  createBufferSource(): MockBufferSourceNode {
    const node = new MockBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  }
}

function createHarness(
  options: {
    muted?: boolean;
    volume?: number;
    hoverThrottleMs?: number;
    random?: () => number;
    features?: MockFeatures;
  } = {},
) {
  let clockMs = 1000;
  let mockCtx: MockAudioContext | null = null;
  const { features, ...engineOptions } = options;
  const createContext = vi.fn(() => {
    mockCtx = new MockAudioContext(features);
    return mockCtx as unknown as AudioContext;
  });

  const engine = new SoundEngine({
    random: () => 0.5,
    ...engineOptions,
    createContext,
    now: () => clockMs,
  });

  return {
    engine,
    createContext,
    getCtx: () => mockCtx,
    advanceClock: (ms: number) => {
      clockMs += ms;
    },
  };
}

/** Follows the first outgoing connection from `start` until a node with no outputs. */
function followChain(start: MockNode): unknown[] {
  const path: unknown[] = [start];
  let node: unknown = start;
  for (let i = 0; i < 16 && node instanceof MockNode && node.connections.length > 0; i++) {
    node = node.connections[0];
    path.push(node);
  }
  return path;
}

function startFreq(osc: MockOscillatorNode): number {
  return osc.frequency.calls[0].value!;
}

function playEveryCue(engine: SoundEngine): void {
  engine.playPickup();
  engine.playRotate();
  engine.playPlace();
  engine.playMove();
  engine.playRemove();
  engine.playUndo();
  engine.playInvalid();
  engine.playHover();
  engine.playTickPulse(0.01);
  engine.playProduce(0.02);
  engine.playTransform(4, 0.05);
  engine.playTransform(64, 0.06);
  engine.playAccumulateCharge(0.07);
  engine.playAccumulateRelease(10, 0.1);
  engine.playShield(6, 0.12);
  engine.playDamage(8, 2, false, 0.15);
  engine.playDamage(6, 0, true, 0.17);
  engine.playDamage(0, 5, true, 0.19);
  engine.playSlow(true, 0.2);
  engine.playSlow(false, 0.21);
  engine.playBlocked(0.215);
  engine.playOverheat(0.22);
  engine.playSpill(0.23);
  engine.playOrbClash(3, 0.24);
  engine.playOrbClash(12, 0.245, 0.68);
  engine.playClash(0.248);
  engine.playEnemyShift(0.25);
  engine.playAltFlip(0.26);
  engine.playSplit(0.27);
  engine.playManaGain(0.28);
  engine.playPortalWarp(0.29);
  engine.playSkim(0.3);
  engine.playCombine(5, 0.31);
  engine.playCombine(64, 0.32);
  engine.playSyncRelease(0.33);
  engine.playRetaliate(3, 0.34);
  engine.playRetaliate(40, 0.35);
  engine.playOverflowRecycle(2, 0.36);
  engine.playResonate(6, 0.37);
  engine.playResonate(48, 0.38);
  engine.playMomentum(1, 2, 0.39);
  engine.playMomentum(5, 12, 0.4);
  engine.playVictory();
  engine.playDefeat();
}

describe("SoundEngine", () => {
  it("exports a singleton SoundEngine instance with the full cue API", () => {
    expect(soundEngine).toBeInstanceOf(SoundEngine);
    expect(typeof soundEngine.playPickup).toBe("function");
  });

  it("gracefully no-ops when Web Audio API is unavailable (SSR / Node)", () => {
    const engine = new SoundEngine({ createContext: () => null });

    expect(engine.unlock()).toBe(false);
    expect(() => {
      playEveryCue(engine);
      engine.playCueForEvent({ type: "transform", toValue: 4 });
      engine.playCueForEvent({ type: "pickup" });
      engine.playTickBatch([{ type: "produce" }, { type: "damage", hpLoss: 3 }]);
      engine.setMuted(true);
      engine.setVolume(0.5);
      engine.dispose();
    }).not.toThrow();
  });

  it("never throws with the real default factory under Node (no global AudioContext)", () => {
    const engine = new SoundEngine();
    expect(() => {
      expect(engine.unlock()).toBe(false);
      playEveryCue(engine);
      engine.dispose();
    }).not.toThrow();
  });

  it("stays silent (no throw) if the context implementation is broken", () => {
    const engine = new SoundEngine({
      createContext: () =>
        ({
          currentTime: 0,
          state: "running",
          createGain: () => {
            throw new Error("boom");
          },
        }) as unknown as AudioContext,
    });
    expect(() => playEveryCue(engine)).not.toThrow();
    expect(engine.unlock()).toBe(false);
  });

  it("builds the master bus: dry + room send → master → warm shelf → 2× cascaded 15 kHz LP → compressor", () => {
    const { engine, createContext, getCtx } = createHarness();

    expect(createContext).not.toHaveBeenCalled();
    engine.playPlace();
    expect(createContext).toHaveBeenCalledTimes(1);

    const ctx = getCtx()!;
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.compressors).toHaveLength(1);
    expect(ctx.convolvers).toHaveLength(1);

    const masterGain = ctx.gains[0];
    const dryBus = ctx.gains[1];
    expect(dryBus.connections).toContain(masterGain);

    // masterGain → subsonic HP → high-shelf → room HP 20 Hz → air lowpass 15 kHz → compressor → destination
    const chain = followChain(masterGain);
    expect(chain[chain.length - 1]).toBe(ctx.destination);
    expect(chain[chain.length - 2]).toBe(ctx.compressors[0]);
    const chainFilters = chain.filter(
      (n): n is MockBiquadFilterNode => n instanceof MockBiquadFilterNode,
    );
    expect(chainFilters.map((f) => f.type)).toEqual(["highpass", "highshelf", "highpass", "lowpass"]);
    expect(chainFilters[1].gain.value).toBeLessThan(0);
    expect(chainFilters[2].frequency.value).toBe(NORMAL_HIGHPASS_HZ);
    expect(chainFilters[2].Q.value).toBe(HIGHPASS_Q);
    expect(chainFilters[3].frequency.value).toBe(15000);
    expect(chainFilters[3].Q.value).toBe(NORMAL_Q);

    // Room: wetIn → tone LP → convolver → return → masterGain
    const convolver = ctx.convolvers[0];
    expect(convolver.normalize).toBe(true);
    expect(convolver.buffer).not.toBeNull();
    const ret = convolver.connections[0] as MockGainNode;
    expect(ret.connections).toContain(masterGain);

    // Reuses same AudioContext, cached noise buffer and IR on subsequent cues
    engine.playRotate();
    engine.playShield(4);
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(ctx.buffers).toHaveLength(2); // room IR + shared noise
    expect(ctx.convolvers).toHaveLength(1);
  });

  it("generates a deterministic, decaying, darkening stereo ~0.32 s room impulse", () => {
    const sr = 48000;
    const a = new MockAudioBuffer(2, Math.floor(sr * 0.324), sr);
    const b = new MockAudioBuffer(2, Math.floor(sr * 0.324), sr);
    fillRoomImpulse(a as unknown as AudioBuffer);
    fillRoomImpulse(b as unknown as AudioBuffer);

    const left = a.getChannelData(0);
    const right = a.getChannelData(1);
    expect(Array.from(left)).toEqual(Array.from(b.getChannelData(0)));
    expect(Array.from(left)).not.toEqual(Array.from(right)); // decorrelated stereo
    expect(left.every((v) => Number.isFinite(v))).toBe(true);

    const energy = (data: Float32Array, from: number, to: number) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += data[i] * data[i];
      return sum;
    };
    const tenth = Math.floor(left.length / 10);
    const head = energy(left, 0, tenth);
    const tail = energy(left, left.length - tenth, left.length);
    expect(head).toBeGreaterThan(0);
    expect(tail).toBeLessThan(head * 0.001); // ~−60 dB by the end of the room
  });

  it("degrades to a dry-only bus when ConvolverNode / StereoPanner are unavailable", () => {
    const { engine, getCtx } = createHarness({ features: { convolver: false, panner: false } });

    expect(() => playEveryCue(engine)).not.toThrow();
    const ctx = getCtx()!;
    expect(ctx.convolvers).toHaveLength(0);
    expect(ctx.panners).toHaveLength(0);
    expect(ctx.buffers).toHaveLength(1); // noise only, no IR
    expect(ctx.oscillators.length).toBeGreaterThan(40);
    const masterGain = ctx.gains[0];
    expect(followChain(masterGain).pop()).toBe(ctx.destination);
  });

  it("keeps mechanical clicks nearly dry and gives harmonic cues lush room air", () => {
    const { engine, getCtx } = createHarness();
    engine.unlock();
    const ctx = getCtx()!;
    const convolver = ctx.convolvers[0];
    const wetIn = ctx.gains.find((g) =>
      g.connections.some(
        (c) => c instanceof MockBiquadFilterNode && c.connections.includes(convolver),
      ),
    )!;
    expect(wetIn).toBeDefined();

    const sendLevelsFor = (play: () => void): number[] => {
      const before = ctx.gains.length;
      play();
      return ctx.gains
        .slice(before)
        .filter((g) => g.connections.includes(wetIn))
        .map((g) => g.gain.calls[0].value!);
    };

    const rotateSends = sendLevelsFor(() => engine.playRotate());
    expect(rotateSends.length).toBeGreaterThan(0);
    expect(Math.max(...rotateSends)).toBeLessThanOrEqual(0.06);

    for (const play of [
      () => engine.playSlow(true),
      () => engine.playVictory(),
      () => engine.playPortalWarp(),
    ]) {
      const sends = sendLevelsFor(play);
      expect(Math.max(...sends)).toBeGreaterThanOrEqual(0.28);
      expect(Math.max(...sends)).toBeLessThanOrEqual(0.38);
    }
    // Routine mechanical/shield/produce cues stay dry and grounded (zero bell-wash!)
    for (const play of [() => engine.playProduce(), () => engine.playSplit(), () => engine.playShield(6)]) {
      const sends = sendLevelsFor(play);
      expect(Math.max(...sends)).toBeLessThanOrEqual(0.18);
    }

    // Hover is fully dry
    expect(sendLevelsFor(() => engine.playHover())).toHaveLength(0);
  });

  it("applies subtle ±3–4 % organic micro-variation to repeated mechanical clicks", () => {
    const values = [0, 1, 1, 0, 0.5, 0.5];
    let i = 0;
    const { engine, getCtx } = createHarness({ random: () => values[i++ % values.length] });

    engine.playRotate(); // pitch jitter = random()[0], cutoff jitter = random()[1]
    const ctx = getCtx()!;
    const first = startFreq(ctx.oscillators[0]);
    const firstCutoff = ctx.filters.find((f) => f.type === "highpass" && f.frequency.value > 3000)!;

    engine.playRotate();
    const second = startFreq(ctx.oscillators[1]);

    expect(first).not.toBe(second);
    for (const f of [first, second]) {
      expect(f / 240).toBeGreaterThanOrEqual(0.96);
      expect(f / 240).toBeLessThanOrEqual(1.04);
    }
    expect(firstCutoff.frequency.calls[0].value! / 3200).toBeGreaterThanOrEqual(0.96);
    expect(firstCutoff.frequency.calls[0].value! / 3200).toBeLessThanOrEqual(1.04);
  });

  it("voices rotate as a two-layer shutter/detent: 6 ms HP impulse, then a 14 ms-late 240→110 Hz body", () => {
    const { engine, getCtx } = createHarness();
    engine.playRotate();
    const ctx = getCtx()!;
    const t0 = ctx.currentTime;

    const impulse = ctx.bufferSources[0];
    expect(impulse.startedAt).toBeCloseTo(t0);
    expect(impulse.stoppedAt! - impulse.startedAt!).toBeLessThan(0.03);
    expect(ctx.filters.some((f) => f.type === "highpass" && f.frequency.calls[0]?.value === 3200)).toBe(true);

    const body = ctx.oscillators[0];
    expect(body.startedAt).toBeCloseTo(t0 + 0.014);
    expect(startFreq(body)).toBeCloseTo(240);
    const drop = body.frequency.calls.find((c) => c.method === "exponentialRampToValueAtTime")!;
    expect(drop.value).toBeCloseTo(110);
  });

  it("voices pickup as a 1.8 kHz snap over a rising 260→340 Hz body tap", () => {
    const { engine, getCtx } = createHarness();
    engine.playPickup();
    const ctx = getCtx()!;

    expect(ctx.filters.some((f) => f.type === "bandpass" && f.frequency.calls[0]?.value === 1800)).toBe(true);
    const body = ctx.oscillators[0];
    expect(startFreq(body)).toBeCloseTo(260);
    const lift = body.frequency.calls.find((c) => c.method === "exponentialRampToValueAtTime")!;
    expect(lift.value).toBeCloseTo(340);
  });

  it("voices place as a heavy 150→58 Hz thock with a 2.4 kHz contact click and sparkle", () => {
    const { engine, getCtx } = createHarness();
    engine.playPlace();
    const ctx = getCtx()!;

    expect(ctx.filters.some((f) => f.type === "bandpass" && f.frequency.calls[0]?.value === 2400)).toBe(true);
    const sub = ctx.oscillators.find((o) => Math.abs(startFreq(o) - 150) < 0.01)!;
    expect(sub).toBeDefined();
    expect(sub.frequency.calls.find((c) => c.method === "exponentialRampToValueAtTime")!.value).toBeCloseTo(58);
    expect(Math.max(...ctx.oscillators.map(startFreq))).toBeGreaterThan(1500); // sparkle
  });

  it("throttles playHover (65 ms default) and keeps it whisper-quiet", () => {
    const { engine, getCtx, advanceClock } = createHarness({});

    engine.playHover();
    const ctx = getCtx()!;
    expect(ctx.oscillators).toHaveLength(1);
    expect(ctx.bufferSources).toHaveLength(1);

    // Every voice peak in the hover cue stays at or below 0.04
    const peaks = ctx.gains
      .slice(2)
      .flatMap((g) => g.gain.calls.filter((c) => c.method === "linearRampToValueAtTime"))
      .map((c) => c.value!);
    expect(Math.max(...peaks)).toBeLessThanOrEqual(0.04);

    advanceClock(30);
    engine.playHover();
    advanceClock(30);
    engine.playHover();
    expect(ctx.oscillators).toHaveLength(1);

    advanceClock(6);
    engine.playHover();
    expect(ctx.oscillators).toHaveLength(2);
    expect(ctx.bufferSources).toHaveLength(2);
  });

  it("manages mute and volume state cleanly and suppresses voices when muted or silent", () => {
    const { engine, createContext, getCtx } = createHarness({ volume: 0.8 });

    expect(engine.isMuted()).toBe(false);
    expect(engine.getVolume()).toBeCloseTo(0.8);

    engine.setVolume(1.7);
    expect(engine.getVolume()).toBe(1);
    engine.setVolume(-0.4);
    expect(engine.getVolume()).toBe(0);
    engine.setVolume(Number.NaN);
    expect(engine.getVolume()).toBe(0);

    engine.playPlace();
    expect(createContext).not.toHaveBeenCalled();

    engine.setVolume(0.6);
    expect(engine.toggleMute()).toBe(true);
    engine.playPlace();
    engine.playPickup();
    expect(createContext).not.toHaveBeenCalled();

    expect(engine.toggleMute()).toBe(false);
    engine.playPlace();
    const ctx = getCtx()!;
    const masterGain = ctx.gains[0];
    expect(masterGain.gain.value).toBeCloseTo(0.6);

    const oscBeforeMute = ctx.oscillators.length;
    engine.setMuted(true);
    // De-clicked ramp to silence
    const last = masterGain.gain.calls[masterGain.gain.calls.length - 1];
    expect(last.method).toBe("linearRampToValueAtTime");
    expect(last.value).toBe(0);
    expect(masterGain.gain.value).toBe(0);
    engine.playDamage(5, 0, true);
    engine.playTickBatch([{ type: "produce" }]);
    expect(ctx.oscillators.length).toBe(oscBeforeMute);
  });

  it("synthesizes every cue with valid scheduling, positive ramps and offsetSec support", () => {
    const { engine, getCtx } = createHarness();
    playEveryCue(engine);

    const ctx = getCtx()!;
    expect(ctx.oscillators.length).toBeGreaterThan(60);
    expect(ctx.bufferSources.length).toBeGreaterThan(25);
    expect(ctx.panners.length).toBeGreaterThan(0);

    for (const osc of [...ctx.oscillators, ...ctx.bufferSources]) {
      expect(osc.startedAt).not.toBeNull();
      expect(osc.stoppedAt).not.toBeNull();
      expect(osc.startedAt!).toBeGreaterThanOrEqual(ctx.currentTime);
      expect(osc.stoppedAt!).toBeGreaterThan(osc.startedAt!);
    }
    // Every voice owns a cleanup hook (FM bells hang it on their carrier only)
    const withCleanup = ctx.oscillators.filter((o) => typeof o.onended === "function");
    expect(withCleanup.length).toBeGreaterThan(ctx.oscillators.length / 2);
    for (const src of ctx.bufferSources) {
      expect(typeof src.onended).toBe("function");
      expect(src.buffer).not.toBeNull();
      expect(src.startOffset!).toBeGreaterThanOrEqual(0);
      expect(src.startOffset! + (src.stoppedAt! - src.startedAt!)).toBeLessThanOrEqual(src.buffer!.duration);
    }

    // Finished voices release their private nodes
    const osc = ctx.oscillators[0];
    osc.onended!();
    expect(osc.disconnected).toBe(true);
  });

  it("climbs a bright musical ladder with toValue and gets richer, capped at G6", () => {
    const { engine, getCtx } = createHarness();
    engine.unlock();
    const ctx = getCtx()!;

    const probe = (value: number) => {
      const before = ctx.oscillators.length;
      engine.playTransform(value, 0);
      const created = ctx.oscillators.slice(before);
      return { fundamental: startFreq(created[0]), voices: created.length };
    };

    const ladder = [2, 4, 8, 16].map(probe);
    for (let i = 1; i < ladder.length; i++) {
      expect(ladder[i].fundamental).toBeGreaterThan(ladder[i - 1].fundamental);
    }
    expect(ladder[0].fundamental).toBeCloseTo(659.25); // E5
    expect(ladder[3].fundamental).toBeCloseTo(1318.51); // E6
    // Stays clean & damped (no extra shrill sparkle bell layer at high tiers)
    expect(ladder[3].voices).toBe(ladder[0].voices);

    const high = probe(64);
    const extreme = probe(99999);
    const junk = probe(Number.NaN);
    expect(extreme.fundamental).toBe(high.fundamental);
    expect(extreme.fundamental).toBeLessThanOrEqual(1600);
    expect(junk.fundamental).toBeCloseTo(523.25);
  });

  it("schedules distinct timbres for fully blocked vs partial vs player hit vs rival hit damage", () => {
    const { engine, getCtx } = createHarness();
    engine.unlock();
    const ctx = getCtx()!;
    const created = (play: () => void) => {
      const before = ctx.oscillators.length;
      play();
      return ctx.oscillators.slice(before);
    };

    // Fully blocked → metallic ricochet ping, no 808 sub
    const blocked = created(() => engine.playDamage(0, 5, false, 0));
    expect(Math.max(...blocked.map(startFreq))).toBeGreaterThan(1500);
    expect(blocked.some((o) => startFreq(o) === 130)).toBe(false);

    // Rival hit → 130 Hz sub dropping toward ~38 Hz, deeper for bigger hits
    const small = created(() => engine.playDamage(1, 0, false, 0.1));
    const big = created(() => engine.playDamage(30, 0, false, 0.2));
    expect(startFreq(small[0])).toBe(130);
    const dropOf = (o: MockOscillatorNode) =>
      o.frequency.calls.find((c) => c.method === "exponentialRampToValueAtTime")!.value!;
    expect(dropOf(big[0])).toBeLessThan(dropOf(small[0]));
    expect(dropOf(big[0])).toBeGreaterThanOrEqual(38);
    expect(dropOf(big[0])).toBeLessThan(42);
    expect(big[0].stoppedAt! - big[0].startedAt!).toBeGreaterThan(small[0].stoppedAt! - small[0].startedAt!);

    // Player hit → darker sub than rival hit
    const player = created(() => engine.playDamage(5, 0, true, 0.3));
    const rival = created(() => engine.playDamage(5, 0, false, 0.4));
    expect(startFreq(player[0])).toBeLessThan(startFreq(rival[0]));

    // Partial block → deflection ping layered on a tighter punch
    const partial = created(() => engine.playDamage(5, 3, false, 0.5));
    expect(partial.some((o) => startFreq(o) > 2000)).toBe(true);
    expect(partial[0].stoppedAt! - partial[0].startedAt!).toBeLessThan(rival[0].stoppedAt! - rival[0].startedAt!);
  });

  it("dispatches duck-typed events via playCueForEvent (including pickup)", () => {
    const { engine, getCtx } = createHarness();
    const pickupSpy = vi.spyOn(engine, "playPickup");

    expect(engine.playCueForEvent({ type: "orbTransformed", toValue: 6 }, 0.05)).toBe(true);
    expect(engine.playCueForEvent({ type: "accumulate-release", amount: 12 }, 0.1)).toBe(true);
    expect(engine.playCueForEvent({ type: "damage", damage: 4, target: "player" }, 0.15)).toBe(true);
    expect(engine.playCueForEvent({ type: "dragStart" })).toBe(true);
    expect(engine.playCueForEvent({ type: "pickup" })).toBe(true);
    expect(engine.playCueForEvent({ type: "unknown_custom_event" })).toBe(false);
    expect(pickupSpy).toHaveBeenCalledTimes(2);

    const ctx = getCtx()!;
    // Transform's grace note lands exactly on the requested offset
    const earliest = Math.min(...ctx.oscillators.slice(0, 6).map((o) => o.startedAt!));
    expect(earliest).toBeCloseTo(ctx.currentTime + 0.05);
  });

  it("schedules playTickBatch in engine order (flow → shields → offense → machines) and caps dense events", () => {
    const { engine, getCtx } = createHarness();

    const pulseSpy = vi.spyOn(engine, "playTickPulse");
    const produceSpy = vi.spyOn(engine, "playProduce");
    const transformSpy = vi.spyOn(engine, "playTransform");
    const shieldSpy = vi.spyOn(engine, "playShield");
    const overheatSpy = vi.spyOn(engine, "playOverheat");
    const damageSpy = vi.spyOn(engine, "playDamage");
    const slowSpy = vi.spyOn(engine, "playSlow");
    const victorySpy = vi.spyOn(engine, "playVictory");

    engine.playTickBatch([
      ...Array.from({ length: 6 }, () => ({ type: "orb_moved" })),
      ...Array.from({ length: 5 }, () => ({ type: "produce" })),
      ...[2, 3, 4, 6, 8, 12].map((toValue) => ({ type: "transform", toValue })),
      { type: "shield", value: 2 },
      { type: "shield", value: 9 },
      { type: "shield", value: 5 },
      { type: "overheat" },
      { type: "overheat" },
      { type: "overheat" },
      { type: "damage", hpLoss: 2, blocked: 1, isPlayerHit: false },
      { type: "damage", hpLoss: 3, blocked: 0, isPlayerHit: false },
      { type: "damage", hpLoss: 4, blocked: 2, isPlayerHit: true },
      { type: "damage", hpLoss: 1, blocked: 1, isPlayerHit: true },
      { type: "slow", hit: false },
      { type: "slow", hit: true },
      { type: "slow", hit: true },
      { type: "combat_end", outcome: "victory" },
    ]);

    expect(pulseSpy).toHaveBeenCalledTimes(1);
    expect(produceSpy).toHaveBeenCalledTimes(2);
    expect(transformSpy).toHaveBeenCalledTimes(3);
    expect(transformSpy.mock.calls.map((c) => c[0])).toEqual([2, 6, 12]);
    expect(shieldSpy.mock.calls.map((c) => c[0])).toEqual([9, 5]);
    expect(overheatSpy).toHaveBeenCalledTimes(1);
    expect(damageSpy).toHaveBeenCalledTimes(2);
    expect(damageSpy).toHaveBeenNthCalledWith(1, 5, 1, false, expect.any(Number));
    expect(damageSpy).toHaveBeenNthCalledWith(2, 5, 3, true, expect.any(Number));
    expect(slowSpy.mock.calls.map((c) => c[0])).toEqual([true, true]);
    expect(victorySpy).toHaveBeenCalledTimes(1);

    const pulse = pulseSpy.mock.calls[0][0]!;
    const produce = produceSpy.mock.calls[0][0]!;
    const transform = transformSpy.mock.calls[0][1]!;
    const shield = shieldSpy.mock.calls[0][1]!;
    const damage = damageSpy.mock.calls[0][3]!;
    const slow = slowSpy.mock.calls[0][1]!;
    const outcome = victorySpy.mock.calls[0][0]!;

    expect(pulse).toBe(0);
    expect(shield).toBeGreaterThan(pulse);
    expect(damage).toBeGreaterThan(shield);
    expect(slow).toBeGreaterThan(shield);
    expect(transform).toBeGreaterThan(damage);
    expect(produce).toBeGreaterThan(damage);
    expect(outcome).toBeGreaterThan(transform);
    expect(outcome).toBeLessThanOrEqual(BASE_TICK_SEC);
    expect(getCtx()!.oscillators.length).toBeGreaterThan(0);
  });

  it("stretches every playTickBatch beat offset by options.timeScale", () => {
    const batch = [
      { type: "orb_moved" },
      { type: "produce" },
      { type: "produce" },
      { type: "transform", toValue: 4 },
      { type: "orb_spill" },
      { type: "shield", value: 3 },
      { type: "damage", hpLoss: 4, blocked: 0, isPlayerHit: false },
      { type: "damage", hpLoss: 2, blocked: 0, isPlayerHit: true },
      { type: "slow", hit: true },
      { type: "combat_end", outcome: "victory" },
    ];
    const capture = (options?: { timeScale?: number }) => {
      const { engine } = createHarness();
      const spies = {
        pulse: vi.spyOn(engine, "playTickPulse"),
        produce: vi.spyOn(engine, "playProduce"),
        transform: vi.spyOn(engine, "playTransform"),
        spill: vi.spyOn(engine, "playSpill"),
        shield: vi.spyOn(engine, "playShield"),
        damage: vi.spyOn(engine, "playDamage"),
        slow: vi.spyOn(engine, "playSlow"),
        victory: vi.spyOn(engine, "playVictory"),
      };
      engine.playTickBatch(batch, options);
      return {
        pulse: spies.pulse.mock.calls[0][0]!,
        produce: spies.produce.mock.calls.map((c) => c[0]!),
        transform: spies.transform.mock.calls[0][1]!,
        spill: spies.spill.mock.calls[0][0]!,
        shield: spies.shield.mock.calls[0][1]!,
        damage: spies.damage.mock.calls.map((c) => c[3]!),
        slow: spies.slow.mock.calls[0][1]!,
        victory: spies.victory.mock.calls[0][0]!,
      };
    };

    const base = capture();
    const explicitOne = capture({ timeScale: 1 });
    const slow = capture({ timeScale: 2.1 });
    const fast = capture({ timeScale: 1.05 });
    const invalid = capture({ timeScale: -3 });

    expect(explicitOne).toEqual(base);
    expect(invalid).toEqual(base);
    expect(slow.pulse).toBe(0);
    expect(fast.pulse).toBe(0);
    expect(base.produce).toHaveLength(2);
    expect(base.damage).toHaveLength(2);
    for (const [scaled, factor] of [
      [slow, 2.1],
      [fast, 1.05],
    ] as const) {
      scaled.produce.forEach((v, i) => expect(v).toBeCloseTo(base.produce[i] * factor, 6));
      scaled.damage.forEach((v, i) => expect(v).toBeCloseTo(base.damage[i] * factor, 6));
      expect(scaled.transform).toBeCloseTo(base.transform * factor, 6);
      expect(scaled.spill).toBeCloseTo(base.spill * factor, 6);
      expect(scaled.shield).toBeCloseTo(base.shield * factor, 6);
      expect(scaled.slow).toBeCloseTo(base.slow * factor, 6);
      expect(scaled.victory).toBeCloseTo(base.victory * factor, 6);
    }
    // At 2.1× the phrase spans 2.1 × BASE_TICK_SEC: impacts on the Sync offense beat, outcome inside it.
    expect(slow.damage[0]).toBeCloseTo(SYNC_AUDIO_BEATS.offensePlayer * BASE_TICK_SEC * 2.1, 6);
    expect(slow.victory).toBeLessThan(BASE_TICK_SEC * 2.1);
  });

  it("scales every beat onto options.durationMs (overriding timeScale)", () => {
    const batch = [
      { type: "orb_move" },
      { type: "shield", value: 3 },
      { type: "damage", hpLoss: 4, blocked: 0, isPlayerHit: false },
      { type: "transform", toValue: 4 },
      { type: "script_event" },
    ];
    for (const [durationMs, staggered] of [
      [700, false],
      [940, false],
      [1350, true],
      [1600, true],
    ] as const) {
      const { engine } = createHarness();
      const shield = vi.spyOn(engine, "playShield");
      const damage = vi.spyOn(engine, "playDamage");
      const transform = vi.spyOn(engine, "playTransform");
      const shift = vi.spyOn(engine, "playEnemyShift");
      engine.playTickBatch(batch, { durationMs, staggered, timeScale: 9 });
      const beats = staggered ? STAG_AUDIO_BEATS : SYNC_AUDIO_BEATS;
      const sec = durationMs / 1000;
      expect(shield.mock.calls[0][1]!).toBeCloseTo(beats.shields * sec, 6);
      expect(damage.mock.calls[0][3]!).toBeCloseTo(beats.offensePlayer * sec, 6);
      expect(transform.mock.calls[0][1]!).toBeCloseTo(beats.machines * sec, 6);
      expect(shift.mock.calls[0][0]!).toBeCloseTo(beats.shift * sec, 6);
    }
  });

  it("locks every cue onto exact phaseTimingsMs starts of a dynamic (skipped-beat) Stag timeline", () => {
    // Stag tick with no shields: flow 0 → player offense 250 → rival offense 540 → machine 830 (1050 ms).
    const batch = [
      { type: "orb_move" },
      { type: "damage", hpLoss: 4, blocked: 0, isPlayerHit: false },
      { type: "damage", hpLoss: 2, blocked: 0, isPlayerHit: true },
      { type: "transform", toValue: 4 },
    ];
    const durationMs = 1050;
    const { engine } = createHarness();
    const pulse = vi.spyOn(engine, "playTickPulse");
    const damage = vi.spyOn(engine, "playDamage");
    const transform = vi.spyOn(engine, "playTransform");
    engine.playTickBatch(batch, {
      durationMs,
      staggered: true,
      phaseTimingsMs: { flow: 0, offense_player: 250, offense_rival: 540, machine: 830 },
    });
    expect(pulse.mock.calls.map((c) => c[0])).toEqual([0, expect.closeTo(0.54, 6)]);
    expect(damage).toHaveBeenNthCalledWith(1, 4, 0, false, expect.closeTo(0.25, 6));
    expect(damage).toHaveBeenNthCalledWith(2, 2, 0, true, expect.closeTo(0.54, 6));
    expect(transform.mock.calls[0][1]!).toBeCloseTo(0.83, 6);
  });

  it("phaseTimingsMs: skipped beats drop the rival tock and fall back to the latest earlier beat", () => {
    // Only the player fires: no offense_rival beat, so no second "tock" pulse.
    const { engine } = createHarness();
    const pulse = vi.spyOn(engine, "playTickPulse");
    const damage = vi.spyOn(engine, "playDamage");
    engine.playTickBatch([{ type: "orb_move" }, { type: "damage", hpLoss: 3, isPlayerHit: false }], {
      durationMs: 540,
      staggered: true,
      phaseTimingsMs: { flow: 0, offense_player: 250 },
    });
    expect(pulse).toHaveBeenCalledTimes(1);
    expect(damage.mock.calls[0][3]!).toBeCloseTo(0.25, 6);

    // A cue whose beat is missing from the map lands on the latest earlier beat that plays.
    const { engine: e2 } = createHarness();
    const shield = vi.spyOn(e2, "playShield");
    const transform = vi.spyOn(e2, "playTransform");
    e2.playTickBatch([{ type: "shield", value: 3 }, { type: "transform", toValue: 4 }], {
      durationMs: 460,
      phaseTimingsMs: { shields: 0, machine: 240 },
    });
    expect(shield.mock.calls[0][1]!).toBeCloseTo(0, 6);
    expect(transform.mock.calls[0][1]!).toBeCloseTo(0.24, 6);

    // Sync: both sides' hits share the single offense_player start.
    const { engine: e3 } = createHarness();
    const syncDamage = vi.spyOn(e3, "playDamage");
    e3.playTickBatch(
      [
        { type: "damage", hpLoss: 3, isPlayerHit: false },
        { type: "damage", hpLoss: 2, isPlayerHit: true },
      ],
      { durationMs: 290, phaseTimingsMs: { offense_player: 0 } },
    );
    expect(syncDamage.mock.calls[0][3]!).toBeCloseTo(0, 6);
    expect(syncDamage.mock.calls[1][3]!).toBeGreaterThan(0);
    expect(syncDamage.mock.calls[1][3]!).toBeLessThan(0.29);
  });

  it("ignores empty or invalid phaseTimingsMs and keeps the fixed beat fractions", () => {
    const batch = [{ type: "shield", value: 3 }, { type: "damage", hpLoss: 4, isPlayerHit: false }];
    for (const phaseTimingsMs of [{}, { shields: Number.NaN, offense_player: -5 }]) {
      const { engine } = createHarness();
      const shield = vi.spyOn(engine, "playShield");
      const damage = vi.spyOn(engine, "playDamage");
      engine.playTickBatch(batch, { durationMs: 700, phaseTimingsMs });
      expect(shield.mock.calls[0][1]!).toBeCloseTo(SYNC_AUDIO_BEATS.shields * 0.7, 6);
      expect(damage.mock.calls[0][3]!).toBeCloseTo(SYNC_AUDIO_BEATS.offensePlayer * 0.7, 6);
    }
  });

  it("always plays shield chords before damage and cryo impacts, in both Sync and Stag", () => {
    const batch = [
      { type: "orb_move" },
      { type: "damage", hpLoss: 3, blocked: 2, isPlayerHit: true },
      { type: "damage", hpLoss: 5, blocked: 0, isPlayerHit: false },
      { type: "slow", hit: true, side: "player" },
      { type: "slow", hit: true, side: "enemy" },
      // Rival shield listed last: it must still lock in first.
      { type: "shield", value: 2, side: "enemy" },
      { type: "shield", value: 4, side: "player" },
    ];
    for (const staggered of [false, true]) {
      const { engine } = createHarness();
      const shield = vi.spyOn(engine, "playShield");
      const damage = vi.spyOn(engine, "playDamage");
      const slow = vi.spyOn(engine, "playSlow");
      engine.playTickBatch(batch, { durationMs: staggered ? 1350 : 700, staggered });
      expect(shield).toHaveBeenCalledTimes(2);
      const lastShield = Math.max(...shield.mock.calls.map((c) => c[1]!));
      const firstImpact = Math.min(...damage.mock.calls.map((c) => c[3]!), ...slow.mock.calls.map((c) => c[1]!));
      expect(lastShield).toBeLessThan(firstImpact);
    }
  });

  it("accepts a pre-aggregated TickBatchSummary and respects includePulse: false", () => {
    const { engine } = createHarness();
    const pulseSpy = vi.spyOn(engine, "playTickPulse");
    const chargeSpy = vi.spyOn(engine, "playAccumulateCharge");
    const releaseSpy = vi.spyOn(engine, "playAccumulateRelease");
    const spillSpy = vi.spyOn(engine, "playSpill");
    const clashSpy = vi.spyOn(engine, "playOrbClash");

    engine.playTickBatch({
      includePulse: false,
      accumulateCharges: 4,
      accumulateReleases: [3, 16, 8],
      spills: 1,
      clashes: 5,
    });

    expect(pulseSpy).not.toHaveBeenCalled();
    expect(chargeSpy).toHaveBeenCalledTimes(2);
    expect(releaseSpy.mock.calls.map((c) => c[0])).toEqual([16, 8]);
    expect(spillSpy).toHaveBeenCalledTimes(1);
    expect(clashSpy).toHaveBeenCalledTimes(2);
  });

  it("plays a muted icy thud + crystal tap for orbs swallowed by a frozen sink", () => {
    const { engine, getCtx } = createHarness();

    engine.playBlocked(0.03);
    const ctx = getCtx()!;
    expect(startFreq(ctx.oscillators[0])).toBeLessThan(250);
    expect(ctx.oscillators[0].startedAt).toBeCloseTo(ctx.currentTime + 0.03);
    expect(Math.max(...ctx.oscillators.map(startFreq))).toBeGreaterThan(2000);

    const blockedSpy = vi.spyOn(engine, "playBlocked");
    const clashSpy = vi.spyOn(engine, "playOrbClash");
    expect(engine.playCueForEvent({ type: "orb_blocked", value: 4, side: "player" }, 0.01)).toBe(true);
    expect(blockedSpy).toHaveBeenCalledWith(0.01);

    blockedSpy.mockClear();
    engine.playTickBatch([{ type: "orb_blocked" }, { type: "orb_blocked" }, { type: "orb_blocked" }]);
    expect(blockedSpy).toHaveBeenCalledTimes(2);
    expect(clashSpy).not.toHaveBeenCalled();
    // Frozen-sink blocks happen as orbs flow, before the shields beat.
    expect(blockedSpy.mock.calls[0][0]!).toBeGreaterThan(0);
    expect(blockedSpy.mock.calls[0][0]!).toBeLessThan(SYNC_AUDIO_BEATS.shields * BASE_TICK_SEC);
  });

  describe("orb clash (playOrbClash)", () => {
    const OFFSET = 0.05;

    /** Plays one clash on a fresh unlocked harness and returns only the nodes it created. */
    const clashGraph = (total = 5, emphasis = 1) => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      const mark = {
        osc: ctx.oscillators.length,
        src: ctx.bufferSources.length,
        gain: ctx.gains.length,
        filter: ctx.filters.length,
        panner: ctx.panners.length,
      };
      engine.playOrbClash(total, OFFSET, emphasis);
      const t0 = ctx.currentTime + OFFSET;
      return {
        engine,
        ctx,
        t0,
        oscs: ctx.oscillators.slice(mark.osc),
        sources: ctx.bufferSources.slice(mark.src),
        gains: ctx.gains.slice(mark.gain),
        filters: ctx.filters.slice(mark.filter),
        panners: ctx.panners.slice(mark.panner),
      };
    };
    const rampTarget = (p: MockAudioParam) =>
      p.calls.find((c) => c.method === "exponentialRampToValueAtTime" || c.method === "linearRampToValueAtTime")?.value;
    const envPeak = (g: MockGainNode) => Math.max(...g.gain.calls.map((c) => c.value ?? 0));
    const pingCarriers = (oscs: MockOscillatorNode[]) =>
      oscs.filter((o) =>
        ORB_CLASH_PING_HZ.some((hz) => Math.abs(startFreq(o) - hz) < hz * 0.03),
      );

    it("opens with a twin ceramic clack: two tritone pings struck together and panned apart", () => {
      const { oscs, t0 } = clashGraph();
      const [low, high] = pingCarriers(oscs);
      expect(low).toBeDefined();
      expect(high).toBeDefined();
      // Dissonant tritone pair (√2), never a consonant chime interval.
      expect(startFreq(high) / startFreq(low)).toBeCloseTo(Math.SQRT2, 2);
      expect(startFreq(low)).toBeGreaterThan(1200);
      expect(startFreq(high)).toBeLessThan(3200);
      // Both land inside the first 20 ms of the cue.
      for (const ping of [low, high]) {
        expect(ping.startedAt! - t0).toBeGreaterThanOrEqual(0);
        expect(ping.startedAt! - t0).toBeLessThan(0.02);
        // Short clack, not a ringing bell.
        expect(ping.stoppedAt! - ping.startedAt!).toBeLessThan(0.12);
      }
      // Each ping is FM-modulated at the inharmonic ceramic ratio no other cue uses.
      const mods = oscs.filter((o) =>
        [low, high].some((c) => Math.abs(startFreq(o) / startFreq(c) - ORB_CLASH_PING_RATIO) < 1e-6),
      );
      expect(mods).toHaveLength(2);
      // Hard-panned to opposite sides like two marbles meeting.
      const panOf = (o: MockOscillatorNode) => {
        const panner = followChain(o).find((n) => n instanceof MockStereoPannerNode) as MockStereoPannerNode;
        return panner.pan.calls[0].value!;
      };
      expect(panOf(low)).toBeLessThan(-0.2);
      expect(panOf(high)).toBeGreaterThan(0.2);
    });

    it("crackles a sputtering 4.5 → 1.8 kHz bandpass short-circuit between 15 and 110 ms", () => {
      const { sources, oscs, t0 } = clashGraph();
      // A contact transient at the impact + the crackle.
      expect(sources).toHaveLength(2);
      const [transient, crackle] = [...sources].sort((a, b) => a.startedAt! - b.startedAt!);
      expect(transient.startedAt!).toBeCloseTo(t0, 6);
      expect(transient.stoppedAt! - transient.startedAt!).toBeLessThan(0.04);
      expect(crackle.startedAt! - t0).toBeCloseTo(ORB_CLASH_CRACKLE_SEC[0], 6);
      expect(crackle.stoppedAt! - t0).toBeGreaterThanOrEqual(ORB_CLASH_CRACKLE_SEC[1]);
      expect(crackle.stoppedAt! - t0).toBeLessThanOrEqual(ORB_CLASH_CRACKLE_SEC[1] + 0.03);

      // Crackle chain: source → bandpass sweep → sputter gain → envelope.
      const band = crackle.connections[0] as MockBiquadFilterNode;
      expect(band.type).toBe("bandpass");
      expect(band.frequency.calls[0].value).toBe(ORB_CLASH_CRACKLE_HZ[0]);
      expect(rampTarget(band.frequency)).toBe(ORB_CLASH_CRACKLE_HZ[1]);
      const sputter = band.connections[0] as MockGainNode;
      expect(sputter).toBeInstanceOf(MockGainNode);

      // A smooth triangle LFO (no hard gating → no speaker crackle) modulates the sputter gain.
      const lfo = oscs.find((o) => o.type === "triangle" && startFreq(o) < 200)!;
      expect(lfo).toBeDefined();
      expect(startFreq(lfo) / ORB_CLASH_SPUTTER_HZ).toBeGreaterThan(0.9);
      expect(startFreq(lfo) / ORB_CLASH_SPUTTER_HZ).toBeLessThan(1.1);
      const lfoDepth = lfo.connections[0] as MockGainNode;
      expect(lfoDepth.connections).toContain(sputter.gain);
      const centre = sputter.gain.calls[0].value!;
      const swing = lfoDepth.gain.calls[0].value!;
      expect(centre - swing).toBeGreaterThan(0); // never fully gated
      expect(centre + swing).toBeLessThanOrEqual(1.0001); // never boosted past unity
      expect(lfo.startedAt).toBe(crackle.startedAt);
      expect(lfo.stoppedAt).toBe(crackle.stoppedAt);

      // Pitch-dropping FM arc zap riding the crackle.
      const zap = oscs.find((o) => o.type === "sawtooth")!;
      expect(zap).toBeDefined();
      expect(startFreq(zap)).toBeGreaterThan(1800);
      expect(rampTarget(zap.frequency)!).toBeLessThan(startFreq(zap));
      expect(zap.startedAt! - t0).toBeGreaterThanOrEqual(ORB_CLASH_CRACKLE_SEC[0]);
      expect(zap.stoppedAt! - t0).toBeLessThan(ORB_CLASH_CRACKLE_SEC[1]);
    });

    it("ends with a damped 320 → 140 Hz power-down dud from 40 to 240 ms (~260 ms total)", () => {
      const { oscs, sources, t0 } = clashGraph();
      const dud = oscs.find((o) => o.type === "triangle" && startFreq(o) === ORB_CLASH_DUD_HZ[0])!;
      expect(dud).toBeDefined();
      expect(rampTarget(dud.frequency)).toBe(ORB_CLASH_DUD_HZ[1]);
      expect(dud.startedAt! - t0).toBeCloseTo(ORB_CLASH_DUD_SEC[0], 6);
      expect(dud.stoppedAt! - t0).toBeGreaterThanOrEqual(ORB_CLASH_DUD_SEC[1]);
      // Damped: the body runs through a closing lowpass.
      const lp = dud.connections[0] as MockBiquadFilterNode;
      expect(lp.type).toBe("lowpass");
      expect(rampTarget(lp.frequency)!).toBeLessThan(lp.frequency.calls[0].value!);
      // Not a bass cannon: nothing in a normal clash starts below 140 Hz (LFO excluded).
      const bodies = oscs.filter((o) => o.type !== "triangle" || startFreq(o) >= 200);
      expect(Math.min(...bodies.map(startFreq))).toBeGreaterThanOrEqual(140);
      // Whole cue lives in the 220–300 ms window.
      const end = Math.max(...[...oscs, ...sources].map((n) => n.stoppedAt!)) - t0;
      expect(end).toBeGreaterThanOrEqual(0.22);
      expect(end).toBeLessThanOrEqual(0.3);
      for (const n of [...oscs, ...sources]) expect(n.startedAt!).toBeGreaterThanOrEqual(t0);
    });

    it("is a dedicated graph clearly distinct from the orb_spill puff", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      const before = { osc: ctx.oscillators.length, src: ctx.bufferSources.length, f: ctx.filters.length };
      engine.playSpill(0.01);
      const spill = {
        osc: ctx.oscillators.length - before.osc,
        src: ctx.bufferSources.length - before.src,
        filters: ctx.filters.slice(before.f),
      };
      const clash = clashGraph();
      // Spill is a lone airy noise puff; clash is a pitched multi-layer impact.
      expect(spill.osc).toBe(0);
      expect(spill.src).toBe(1);
      expect(clash.oscs.length).toBeGreaterThanOrEqual(7);
      expect(clash.sources.length).toBe(2);
      const sweep = (f: MockBiquadFilterNode) => [f.frequency.calls[0].value, rampTarget(f.frequency)];
      const spillSweep = sweep(spill.filters.find((f) => f.type === "bandpass")!);
      expect(clash.filters.map(sweep)).not.toContainEqual(spillSweep);
      // And it is much louder at the impact than the spill.
      const spillPeak = Math.max(
        ...ctx.gains.filter((g) => g.connections.some((c) => c instanceof MockStereoPannerNode)).map(envPeak),
      );
      const clashPeak = Math.max(...clash.gains.map(envPeak));
      expect(clashPeak).toBeGreaterThan(spillPeak);
    });

    it(`gets a fuller punch at cancelled totals ≥ ${ORB_CLASH_HEAVY_TOTAL} while staying headroom-safe`, () => {
      const light = clashGraph(3);
      const heavy = clashGraph(ORB_CLASH_HEAVY_TOTAL + 4);
      expect(heavy.oscs.length).toBe(light.oscs.length + 1);
      const sub = heavy.oscs.find((o) => o.type === "sine" && startFreq(o) === ORB_CLASH_DUD_HZ[0] / 2);
      expect(sub).toBeDefined();
      expect(light.oscs.some((o) => startFreq(o) < 140 && o.type === "sine")).toBe(false);

      const dudPeak = (g: ReturnType<typeof clashGraph>) => {
        const dud = g.oscs.find((o) => o.type === "triangle" && startFreq(o) === ORB_CLASH_DUD_HZ[0])!;
        const env = followChain(dud).find((n) => n instanceof MockGainNode) as MockGainNode;
        return envPeak(env);
      };
      expect(dudPeak(heavy)).toBeGreaterThan(dudPeak(light));

      // No layer ever exceeds a balanced peak, even for absurd totals.
      const huge = clashGraph(1e9);
      const voicePeaks = (g: ReturnType<typeof clashGraph>) =>
        g.gains
          // Amplitude envelopes start from the 0.0001 floor (FM depth gains do not).
          .filter((n) => n.gain.calls[0]?.value === 0.0001)
          .map(envPeak);
      expect(Math.max(...voicePeaks(huge))).toBeLessThanOrEqual(0.16);
      // The softer echo clash is quieter than the main hit.
      const echo = clashGraph(3, 0.68);
      expect(Math.max(...voicePeaks(echo))).toBeLessThan(Math.max(...voicePeaks(light)));
      // Junk totals fall back to the base clash without throwing.
      expect(() => clashGraph(Number.NaN)).not.toThrow();
      expect(clashGraph(Number.NaN).oscs.length).toBe(light.oscs.length);
      expect(() => clashGraph(-5, Number.NaN)).not.toThrow();
    });

    it("dispatches orb_clash (and aliases) with the summed cancelledValues", () => {
      const { engine } = createHarness();
      const spy = vi.spyOn(engine, "playOrbClash");
      expect(
        engine.playCueForEvent({ type: "orb_clash", side: "player", cancelledValues: [9, 3] }, 0.02),
      ).toBe(true);
      expect(spy).toHaveBeenLastCalledWith(12, 0.02);
      expect(engine.playCueForEvent({ type: "clash", value: 4 })).toBe(true);
      expect(spy).toHaveBeenLastCalledWith(4, 0);
      expect(engine.playCueForEvent({ type: "collide" })).toBe(true);
      expect(spy).toHaveBeenLastCalledWith(0, 0);
      expect(
        engine.playCueForEvent({ type: "orb_clash", cancelledValues: [Number.NaN, -3, 2] }),
      ).toBe(true);
      expect(spy).toHaveBeenLastCalledWith(5, 0);
      // The legacy alias still sounds the dedicated cue.
      spy.mockClear();
      engine.playClash(0.01);
      expect(spy).toHaveBeenCalledWith(0, 0.01);
    });

    it("schedules multiple clashes on the flow beat: heaviest first, then a softer double clack", () => {
      const { engine, getCtx } = createHarness();
      const spy = vi.spyOn(engine, "playOrbClash");
      const spillSpy = vi.spyOn(engine, "playSpill");
      engine.playTickBatch([
        { type: "orb_clash", side: "player", cancelledValues: [2, 3] },
        { type: "orb_clash", side: "enemy", cancelledValues: [9, 7] },
        { type: "orb_clash", side: "player", cancelledValues: [1, 1] },
        { type: "orb_spill", side: "player" },
      ]);
      expect(spy).toHaveBeenCalledTimes(2);
      const [[firstTotal, firstAt, firstEmph], [secondTotal, secondAt, secondEmph]] = spy.mock.calls;
      expect(firstTotal).toBe(16);
      expect(secondTotal).toBe(5);
      expect(firstEmph).toBe(1);
      expect(secondEmph!).toBeLessThan(1);
      expect(secondAt! - firstAt!).toBeCloseTo(0.045, 6);
      // Both clashes happen as orbs flow, before the shields beat.
      expect(firstAt!).toBeGreaterThan(0);
      expect(secondAt!).toBeLessThan(SYNC_AUDIO_BEATS.shields * BASE_TICK_SEC);
      expect(spillSpy).toHaveBeenCalledTimes(1);

      // A dense batch schedules a valid graph (mock params throw on bad ramps).
      const ctx = getCtx()!;
      for (const n of [...ctx.oscillators, ...ctx.bufferSources]) {
        expect(n.startedAt!).toBeGreaterThanOrEqual(ctx.currentTime);
        expect(n.stoppedAt!).toBeGreaterThan(n.startedAt!);
      }
      for (const src of ctx.bufferSources) {
        expect(src.startOffset! + (src.stoppedAt! - src.startedAt!)).toBeLessThanOrEqual(src.buffer!.duration);
      }
      // Finished clash voices release every private node (including the sputter LFO).
      for (const src of ctx.bufferSources) src.onended!();
      const lfo = ctx.oscillators.find((o) => o.type === "triangle" && startFreq(o) < 200)!;
      expect(lfo.disconnected).toBe(true);
    });

    it("accepts pre-aggregated clash counts and totals in a TickBatchSummary", () => {
      const { engine } = createHarness();
      const spy = vi.spyOn(engine, "playOrbClash");
      engine.playTickBatch({ includePulse: false, clashTotals: [4, 20, 6] });
      expect(spy.mock.calls.map((c) => c[0])).toEqual([20, 6]);
      spy.mockClear();
      engine.playTickBatch({ includePulse: false, clashes: 1 });
      expect(spy.mock.calls.map((c) => c[0])).toEqual([0]);
    });

    it("routes through the master bus (volume, distant muffle) and stays silent when muted", () => {
      const { ctx, sources, oscs } = clashGraph();
      const masterGain = ctx.gains[0];
      for (const voice of [...sources, ...oscs.filter((o) => typeof o.onended === "function")]) {
        const path = followChain(voice);
        expect(path).toContain(masterGain);
        expect(path[path.length - 1]).toBe(ctx.destination);
      }

      const distant = createHarness();
      distant.engine.unlock();
      distant.engine.setDistantMode(true);
      expect(() => distant.engine.playOrbClash(12, 0.01)).not.toThrow();

      const muted = createHarness({ muted: true });
      muted.engine.playOrbClash(12);
      muted.engine.playCueForEvent({ type: "orb_clash", cancelledValues: [5, 5] });
      expect(muted.getCtx()?.oscillators.length ?? 0).toBe(0);
      const silent = createHarness({ volume: 0 });
      silent.engine.playOrbClash(12);
      expect(silent.getCtx()?.bufferSources.length ?? 0).toBe(0);
    });
  });

  describe("rival shift fanfare (playEnemyShift)", () => {
    const OFFSET = 0.04;

    /** FM pairs: bell() creates the carrier immediately followed by its modulator. */
    function fmPairs(oscs: MockOscillatorNode[]): { carrier: MockOscillatorNode; ratio: number }[] {
      const pairs: { carrier: MockOscillatorNode; ratio: number }[] = [];
      for (let i = 0; i + 1 < oscs.length; i++) {
        const [a, b] = [oscs[i], oscs[i + 1]];
        if (a.type !== "sine" || b.type !== "sine") continue;
        if (!a.connections.length || !b.connections.length) continue;
        // Modulator feeds the carrier's frequency param via its depth gain.
        const depth = b.connections[0];
        if (depth instanceof MockGainNode && depth.connections.includes(a.frequency)) {
          pairs.push({ carrier: a, ratio: startFreq(b) / startFreq(a) });
        }
      }
      return pairs;
    }

    function playShift() {
      const harness = createHarness();
      harness.engine.playEnemyShift(OFFSET);
      const ctx = harness.getCtx()!;
      return { ...harness, ctx, t0: ctx.currentTime + OFFSET };
    }

    it("opens with a servo whir, a crisp double bolt-ratchet and a low chassis thunk inside 110 ms", () => {
      const { ctx, t0 } = playShift();
      // Servo whir: rising saw starting exactly on the offset
      const whir = ctx.oscillators.find((o) => o.type === "sawtooth" && o.startedAt === t0)!;
      expect(whir).toBeDefined();
      const glide = whir.frequency.calls.find((c) => c.method !== "setValueAtTime")!;
      expect(glide.value!).toBeGreaterThan(startFreq(whir));

      // Double ratchet: two distinct high bandpassed noise ticks within the attack window
      const ticks = ctx.bufferSources.filter((src) => {
        const filter = src.connections[0] as MockBiquadFilterNode;
        return filter.type === "bandpass" && filter.frequency.calls[0].value! > 2000;
      });
      expect(ticks.length).toBe(ENEMY_SHIFT_RATCHET_AT.length);
      ticks.forEach((tick, idx) => {
        expect(tick.startedAt!).toBeCloseTo(t0 + ENEMY_SHIFT_RATCHET_AT[idx], 6);
        expect(tick.stoppedAt! - tick.startedAt!).toBeLessThan(0.03);
      });
      expect(ticks[1].startedAt! - ticks[0].startedAt!).toBeGreaterThan(0.02);

      // Chassis thunk: low sine body dropping below 60 Hz, landing before the call
      const thunk = ctx.oscillators.find((o) => o.type === "sine" && startFreq(o) < 150)!;
      expect(thunk).toBeDefined();
      expect(thunk.startedAt!).toBeCloseTo(t0 + ENEMY_SHIFT_THUNK_AT, 6);
      expect(thunk.startedAt! - t0).toBeLessThan(0.11);
      const drop = thunk.frequency.calls.find((c) => c.method === "exponentialRampToValueAtTime")!;
      expect(drop.value!).toBeLessThan(60);
      // A midrange knock rides the thunk so it survives the distant-mode highpass
      const knock = ctx.oscillators.find((o) => o.type === "triangle" && o.startedAt === thunk.startedAt)!;
      expect(startFreq(knock)).toBeGreaterThan(DISTANT_HIGHPASS_HZ * 1.5);
    });

    it("sounds a rising minor-third → fifth brass/FM call between 80 and 500 ms", () => {
      const { ctx, t0 } = playShift();
      const brass = ctx.oscillators.filter((o) => o.type === "sawtooth" && o.startedAt! > t0 + 0.05);
      expect(brass.length).toBe(ENEMY_SHIFT_MOTIF.length * 2);
      const onsets = [...new Set(brass.map((o) => +(o.startedAt! - t0).toFixed(6)))];
      expect(onsets).toEqual(ENEMY_SHIFT_MOTIF.map((n) => n.at));
      for (const at of onsets) {
        expect(at).toBeGreaterThanOrEqual(0.08);
        expect(at).toBeLessThan(0.48);
      }
      // Pitch: root → minor third → fifth (equal-tempered), steady (no glide), detuned in pairs
      const notes = onsets.map((at) => brass.filter((o) => Math.abs(o.startedAt! - t0 - at) < 1e-6));
      const roots = notes.map((pair) => startFreq(pair[0]));
      expect(roots[1] / roots[0]).toBeCloseTo(2 ** (3 / 12), 3);
      expect(roots[2] / roots[0]).toBeCloseTo(2 ** (7 / 12), 3);
      for (const pair of notes) {
        expect(pair.map((o) => o.detune.calls[0].value)).toEqual([-7, 7]);
        for (const o of pair) expect(o.frequency.calls.length).toBe(1);
      }
      // Rhythm: short-short-long, with the landing note ringing longest
      const lengths = notes.map((pair) => pair[0].stoppedAt! - pair[0].startedAt!);
      expect(lengths[2]).toBeGreaterThan(lengths[0] * 1.5);
      expect(lengths[2]).toBeGreaterThan(lengths[1] * 1.5);
      // Brass voices sit under a mellowing lowpass (never a raw, siren-y saw)
      for (const o of brass) {
        const lp = o.connections[0] as MockBiquadFilterNode;
        expect(lp).toBeInstanceOf(MockBiquadFilterNode);
        expect(lp.type).toBe("lowpass");
        const open = lp.frequency.calls[0].value!;
        const settle = lp.frequency.calls.find((c) => c.method === "exponentialRampToValueAtTime")!.value!;
        expect(open).toBeLessThanOrEqual(2600);
        expect(settle).toBeLessThan(open);
      }

      // Whole fanfare stays inside ~550 ms
      const lastStop = Math.max(
        ...ctx.oscillators.map((o) => o.stoppedAt!),
        ...ctx.bufferSources.map((s) => s.stoppedAt!),
      );
      expect(lastStop - t0).toBeGreaterThan(0.45);
      expect(lastStop - t0).toBeLessThan(0.65);
      const lastOnset = Math.max(...ctx.oscillators.map((o) => o.startedAt!));
      expect(lastOnset - t0).toBeLessThan(0.48);
    });

    it("doubles the call with a √2 FM chime timbre no player orb bell uses", () => {
      const { ctx, t0 } = playShift();
      const pairs = fmPairs(ctx.oscillators);
      const chimes = pairs.filter((p) => p.carrier.startedAt! > t0 + 0.08);
      expect(chimes.length).toBe(ENEMY_SHIFT_MOTIF.length);
      for (const chime of chimes) expect(chime.ratio).toBeCloseTo(ENEMY_SHIFT_CHIME_RATIO, 3);
      // Each chime sits an octave above its brass note
      ENEMY_SHIFT_MOTIF.forEach((note, idx) => {
        expect(startFreq(chimes[idx].carrier) / note.freq).toBeCloseTo(2, 1);
      });

      // Player orb cues only ever use the 1 / 2 / 2.76 / 3.5 bell ratios.
      const { engine: player, getCtx: playerCtx } = createHarness();
      player.playProduce();
      player.playTransform(4);
      player.playTransform(64);
      player.playCombine(5);
      player.playManaGain();
      player.playSplit();
      player.playPortalWarp();
      player.playSkim();
      const playerRatios = fmPairs(playerCtx()!.oscillators).map((p) => p.ratio);
      expect(playerRatios.length).toBeGreaterThan(0);
      for (const r of playerRatios) expect(Math.abs(r - ENEMY_SHIFT_CHIME_RATIO)).toBeGreaterThan(0.05);
    });

    it("blooms the call into the velvet room while the mechanics stay mostly dry", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      const convolver = ctx.convolvers[0];
      const wetIn = ctx.gains.find((g) =>
        g.connections.some((c) => c instanceof MockBiquadFilterNode && c.connections.includes(convolver)),
      )!;
      const before = ctx.gains.length;
      engine.playEnemyShift(OFFSET);
      const t0 = ctx.currentTime + OFFSET;
      const sends = ctx.gains
        .slice(before)
        .filter((g) => g.connections.includes(wetIn))
        .map((g) => ({ at: g.gain.calls[0].time - t0, level: g.gain.calls[0].value! }));
      const mech = sends.filter((s) => s.at < 0.08).map((s) => s.level);
      const call = sends.filter((s) => s.at >= 0.08).map((s) => s.level);
      expect(mech.length).toBeGreaterThan(0);
      expect(call.length).toBeGreaterThanOrEqual(ENEMY_SHIFT_MOTIF.length * 3);
      expect(Math.max(...mech)).toBeLessThanOrEqual(0.12);
      expect(Math.min(...call)).toBeGreaterThanOrEqual(0.28);
    });

    it("respects mute, master volume and distant mode", () => {
      const muted = createHarness({ muted: true });
      muted.engine.playEnemyShift(OFFSET);
      expect(muted.getCtx()?.oscillators.length ?? 0).toBe(0);
      expect(muted.getCtx()?.bufferSources.length ?? 0).toBe(0);

      const silent = createHarness({ volume: 0 });
      silent.engine.playEnemyShift(OFFSET);
      expect(silent.getCtx()?.oscillators.length ?? 0).toBe(0);

      // Every voice lands on the shared dry bus (→ master gain → distant-mode filters).
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      const masterGain = ctx.gains[0];
      const dryBus = ctx.gains.find((g) => g.connections.includes(masterGain))!;
      const before = ctx.gains.length;
      engine.setVolume(0.5);
      engine.setDistantMode(true);
      expect(() => engine.playEnemyShift(OFFSET)).not.toThrow();
      const voiceOuts = ctx.gains.slice(before).filter((g) => {
        const path = followChain(g);
        return path.includes(dryBus);
      });
      expect(voiceOuts.length).toBeGreaterThan(10);
      // Every audible source reaches the destination only through the master gain chain
      // (FM modulators terminate on their carrier's frequency param instead).
      for (const src of [...ctx.oscillators, ...ctx.bufferSources]) {
        const path = followChain(src);
        const end = path[path.length - 1];
        if (end instanceof MockAudioParam) continue;
        expect(path).toContain(masterGain);
        expect(end).toBe(ctx.destination);
      }
    });
  });

  it("dispatches script_event via playCueForEvent and schedules it on the shift beat of playTickBatch", () => {
    const { engine } = createHarness();
    const shiftSpy = vi.spyOn(engine, "playEnemyShift");
    const damageSpy = vi.spyOn(engine, "playDamage");
    const slowSpy = vi.spyOn(engine, "playSlow");

    expect(engine.playCueForEvent({ type: "script_event" }, 0.02)).toBe(true);
    expect(shiftSpy).toHaveBeenCalledWith(0.02);
    shiftSpy.mockClear();

    engine.playTickBatch(
      [
        { type: "orb_move" },
        { type: "damage", hpLoss: 2, blocked: 0, isPlayerHit: true },
        { type: "slow", hit: true },
        { type: "script_event" },
        { type: "script_event" },
      ],
      { durationMs: 940 },
    );
    expect(shiftSpy).toHaveBeenCalledTimes(1);
    const shiftAt = shiftSpy.mock.calls[0][0]!;
    expect(shiftAt).toBeGreaterThan(damageSpy.mock.calls[0][3]!);
    expect(shiftAt).toBeGreaterThan(slowSpy.mock.calls[0][1]!);
    // Lands on the Sync shift mark (0.86) of a 940 ms tick.
    expect(shiftAt).toBeCloseTo(0.94 * SYNC_AUDIO_BEATS.shift, 6);
    // Fast Stag speed (800 ms tick) lands on the Stag shift mark (0.91).
    shiftSpy.mockClear();
    engine.playTickBatch([{ type: "script_event" }], { durationMs: 800, staggered: true });
    const fast = shiftSpy.mock.calls[0][0]!;
    expect(fast).toBeCloseTo(0.8 * STAG_AUDIO_BEATS.shift, 6);
    expect(fast).toBeLessThan(0.8);

    // Ticks without a scripted change never play it.
    shiftSpy.mockClear();
    engine.playTickBatch([{ type: "orb_move" }, { type: "produce" }]);
    expect(shiftSpy).not.toHaveBeenCalled();
  });

  it("voices the alternator flip as a crisp dry latch click: snap + metal tongue + detent knock", () => {
    const { engine, getCtx } = createHarness();
    engine.playAltFlip(0.03);
    const ctx = getCtx()!;
    const oscs = ctx.oscillators;
    expect(oscs.length).toBe(2);
    // Metal tongue starts exactly on the offset and drops in pitch.
    expect(oscs[0].startedAt).toBeCloseTo(ctx.currentTime + 0.03);
    const glide = oscs[0].frequency.calls.find((c) => c.method === "exponentialRampToValueAtTime")!;
    expect(glide.value!).toBeLessThan(startFreq(oscs[0]));
    expect(startFreq(oscs[0])).toBeGreaterThan(1000);
    // Detent knock is lower and lands a hair later.
    expect(startFreq(oscs[1])).toBeLessThan(400);
    expect(oscs[1].startedAt!).toBeGreaterThan(oscs[0].startedAt!);
    // Mechanical, so short and nearly dry: every voice ends within ~50 ms.
    for (const v of [...oscs, ...ctx.bufferSources]) expect(v.stoppedAt! - ctx.currentTime).toBeLessThan(0.1);
    expect(ctx.bufferSources.length).toBeGreaterThanOrEqual(1);
  });

  it("voices the splitter as a dry twin caliper-snap panned apart (zero metallic bells)", () => {
    const { engine, getCtx } = createHarness();
    engine.unlock();
    const ctx = getCtx()!;
    engine.playSplit(0.02);
    const freqs = ctx.oscillators.map(startFreq);
    expect(freqs).toHaveLength(2);
    expect(Math.max(...freqs)).toBeLessThan(600);
    const [tapA, tapB] = ctx.oscillators;
    expect(tapA.startedAt).toBeCloseTo(ctx.currentTime + 0.02);
    expect(tapB.startedAt!).toBeGreaterThan(tapA.startedAt!);
    // Panned apart like the two outgoing lanes.
    const pans = ctx.panners.map((p) => p.pan.value);
    expect(pans.some((v) => v < -0.2)).toBe(true);
    expect(pans.some((v) => v > 0.2)).toBe(true);
  });

  it("dispatches alt_flip and split via playCueForEvent and schedules them in playTickBatch", () => {
    const { engine } = createHarness();
    const flipSpy = vi.spyOn(engine, "playAltFlip");
    const splitSpy = vi.spyOn(engine, "playSplit");
    const transformSpy = vi.spyOn(engine, "playTransform");

    expect(engine.playCueForEvent({ type: "alt_flip", side: "player" }, 0.01)).toBe(true);
    expect(engine.playCueForEvent({ type: "split", value: 4 }, 0.02)).toBe(true);
    expect(flipSpy).toHaveBeenCalledWith(0.01);
    expect(splitSpy).toHaveBeenCalledWith(0.02);
    // A split is its own cue now, never a transform pluck.
    expect(transformSpy).not.toHaveBeenCalled();
    flipSpy.mockClear();
    splitSpy.mockClear();

    engine.playTickBatch([
      { type: "orb_move" },
      { type: "transform", toValue: 4 },
      { type: "split", value: 4 },
      { type: "split", value: 6 },
      { type: "split", value: 8 },
      { type: "alt_flip" },
      { type: "alt_flip" },
      { type: "alt_flip" },
      { type: "damage", hpLoss: 2, isPlayerHit: false },
    ]);
    expect(splitSpy).toHaveBeenCalledTimes(2);
    expect(flipSpy).toHaveBeenCalledTimes(2);
    expect(transformSpy).toHaveBeenCalledTimes(1);
    const transformAt = transformSpy.mock.calls[0][1]!;
    const splitAt = splitSpy.mock.calls[0][0]!;
    const flipAt = flipSpy.mock.calls[0][0]!;
    // Routing resolves on the flow beat, well before the machines beat transforms.
    expect(flipAt).toBeGreaterThan(splitAt);
    expect(flipAt).toBeLessThan(SYNC_AUDIO_BEATS.shields * BASE_TICK_SEC);
    expect(transformAt).toBeGreaterThan(flipAt);
  });

  it("staggered ticks follow Flow → Shields → Player Offense → Rival Offense → Machines → Shift", () => {
    const batch = [
      { type: "orb_move" },
      { type: "produce", side: "player" },
      { type: "produce", side: "enemy" },
      { type: "transform", toValue: 4, side: "player" },
      { type: "transform", toValue: 8, side: "enemy" },
      { type: "shield", value: 3, side: "enemy" },
      { type: "alt_flip", side: "enemy" },
      { type: "split", value: 4, side: "player" },
      { type: "damage", hpLoss: 4, blocked: 0, isPlayerHit: false },
      { type: "damage", hpLoss: 2, blocked: 3, isPlayerHit: true },
      { type: "slow", hit: true, side: "enemy" },
      { type: "script_event" },
    ];
    const scale = 1.4;
    const { engine } = createHarness();
    const spies = {
      pulse: vi.spyOn(engine, "playTickPulse"),
      produce: vi.spyOn(engine, "playProduce"),
      transform: vi.spyOn(engine, "playTransform"),
      shield: vi.spyOn(engine, "playShield"),
      flip: vi.spyOn(engine, "playAltFlip"),
      split: vi.spyOn(engine, "playSplit"),
      damage: vi.spyOn(engine, "playDamage"),
      slow: vi.spyOn(engine, "playSlow"),
      shift: vi.spyOn(engine, "playEnemyShift"),
    };
    engine.playTickBatch(batch, { timeScale: scale, staggered: true });

    const sec = (fraction: number) => fraction * BASE_TICK_SEC * scale;
    const rivalStart = STAGGER_RIVAL_START * scale;
    expect(rivalStart).toBeCloseTo(sec(STAG_AUDIO_BEATS.offenseRival), 6);
    // Tick-tock clock: flow pulse + a second pulse on the rival offense beat.
    expect(spies.pulse.mock.calls.map((c) => c[0])).toEqual([0, expect.closeTo(rivalStart, 6)]);
    // Flow-beat routing from both sides before the shields beat.
    expect(spies.split.mock.calls[0][0]!).toBeLessThan(sec(STAG_AUDIO_BEATS.shields));
    expect(spies.flip.mock.calls[0][0]!).toBeLessThan(sec(STAG_AUDIO_BEATS.shields));
    // Rival shield still locks in on the shields beat, before the player's offense.
    expect(spies.shield.mock.calls[0][1]!).toBeCloseTo(sec(STAG_AUDIO_BEATS.shields), 6);
    // Player hit on the rival on the player offense beat; rival hit on the player on the rival beat.
    expect(spies.damage).toHaveBeenCalledTimes(2);
    expect(spies.damage).toHaveBeenNthCalledWith(1, 4, 0, false, expect.closeTo(sec(STAG_AUDIO_BEATS.offensePlayer), 6));
    expect(spies.damage).toHaveBeenNthCalledWith(2, 2, 3, true, expect.closeTo(rivalStart, 6));
    expect(spies.slow.mock.calls[0][1]!).toBeGreaterThan(rivalStart);
    expect(spies.slow.mock.calls[0][1]!).toBeLessThan(sec(STAG_AUDIO_BEATS.machines));
    // Both sides' machines after all offense.
    expect(spies.transform.mock.calls.map((c) => c[0])).toEqual([4, 8]);
    for (const c of spies.transform.mock.calls) expect(c[1]!).toBeGreaterThanOrEqual(sec(STAG_AUDIO_BEATS.machines) - 1e-9);
    for (const c of spies.produce.mock.calls) expect(c[0]!).toBeGreaterThan(sec(STAG_AUDIO_BEATS.machines));
    // Scripted shift last.
    expect(spies.shift.mock.calls[0][0]!).toBeCloseTo(STAGGER_SHIFT_AT * scale, 6);
    expect(spies.shift.mock.calls[0][0]!).toBeGreaterThan(spies.produce.mock.calls[0][0]!);
  });

  it("staggered: false keeps the simultaneous single-phrase schedule", () => {
    const batch = [
      { type: "orb_move" },
      { type: "produce", side: "enemy" },
      { type: "damage", hpLoss: 2, isPlayerHit: true },
    ];
    const run = (staggered?: boolean) => {
      const { engine } = createHarness();
      const pulse = vi.spyOn(engine, "playTickPulse");
      const produce = vi.spyOn(engine, "playProduce");
      const damage = vi.spyOn(engine, "playDamage");
      engine.playTickBatch(batch, { timeScale: 2, staggered });
      return { pulses: pulse.mock.calls.length, produce: produce.mock.calls[0][0], damage: damage.mock.calls[0][3] };
    };
    expect(run(false)).toEqual(run());
    expect(run().pulses).toBe(1);
    expect(run(true).pulses).toBe(2);
    expect(run(true).produce!).toBeGreaterThan(run().produce!);
  });

  it("setDistantMode warms the mix (single 12 dB/oct lowpass → 1.2 kHz, highpass → 145 Hz), quiets and widens the room over 200 ms, then restores it", () => {
    expect(DISTANT_CUTOFF_HZ).toBe(1200);
    expect(DISTANT_Q).toBe(0.55);
    expect(DISTANT_HIGHPASS_HZ).toBe(145);
    expect(NORMAL_HIGHPASS_HZ).toBe(20);
    expect(HIGHPASS_Q).toBe(0.6);
    expect(DISTANT_VOLUME_SCALE).toBe(0.42);
    expect(DISTANT_WET_SCALE).toBe(1.45);
    // Warm, not choked: melodic chimes (≥ 1 kHz) survive; the low thump band is shed.
    expect(DISTANT_CUTOFF_HZ).toBeGreaterThanOrEqual(1000);

    const { engine, getCtx } = createHarness({ volume: 0.8 });
    expect(engine.isDistantMode()).toBe(false);
    engine.playPlace();
    const ctx = getCtx()!;
    const masterGain = ctx.gains[0];
    const chainFilters = followChain(masterGain).filter(
      (n): n is MockBiquadFilterNode => n instanceof MockBiquadFilterNode,
    );
    const lowpasses = chainFilters.filter((f) => f.type === "lowpass");
    // A single gentle stage (12 dB/oct), no longer a choking 24 dB/oct cascade.
    expect(lowpasses).toHaveLength(1);
    const lp = lowpasses[0];
    const roomHp = chainFilters[2];
    expect(roomHp.type).toBe("highpass");
    expect(roomHp.connections).toContain(lp);
    expect(lp.frequency.value).toBe(NORMAL_CUTOFF_HZ);
    expect(roomHp.frequency.value).toBe(NORMAL_HIGHPASS_HZ);
    const subsonic = chainFilters[0];
    const subsonicHz = subsonic.frequency.value;
    const wetReturn = ctx.convolvers[0].connections[0] as MockGainNode;
    const normalWet = wetReturn.gain.value;

    engine.setDistantMode(true);
    expect(engine.isDistantMode()).toBe(true);
    const lastCall = (p: MockAudioParam) => p.calls[p.calls.length - 1];
    expect(lp.frequency.value).toBe(DISTANT_CUTOFF_HZ);
    expect(lastCall(lp.frequency).method).toBe("exponentialRampToValueAtTime");
    expect(lastCall(lp.frequency).time).toBeCloseTo(ctx.currentTime + 0.2, 6);
    expect(lp.Q.value).toBeCloseTo(DISTANT_Q, 6);
    expect(roomHp.frequency.value).toBe(DISTANT_HIGHPASS_HZ);
    expect(lastCall(roomHp.frequency).method).toBe("exponentialRampToValueAtTime");
    expect(lastCall(roomHp.frequency).time).toBeCloseTo(ctx.currentTime + 0.2, 6);
    expect(roomHp.Q.value).toBeCloseTo(HIGHPASS_Q, 6);
    // The subsonic guard is untouched.
    expect(subsonic.frequency.value).toBe(subsonicHz);
    expect(masterGain.gain.value).toBeCloseTo(0.8 * DISTANT_VOLUME_SCALE, 6);
    expect(lastCall(masterGain.gain).method).toBe("linearRampToValueAtTime");
    expect(lastCall(masterGain.gain).time).toBeCloseTo(ctx.currentTime + 0.2, 6);
    expect(wetReturn.gain.value).toBeCloseTo(normalWet * DISTANT_WET_SCALE, 6);
    expect(lastCall(wetReturn.gain).time).toBeCloseTo(ctx.currentTime + 0.2, 6);

    // Volume changes respect the distant scale; muting still silences.
    engine.setVolume(0.5);
    expect(masterGain.gain.value).toBeCloseTo(0.5 * DISTANT_VOLUME_SCALE, 6);

    engine.setDistantMode(false);
    expect(engine.isDistantMode()).toBe(false);
    expect(lp.frequency.value).toBe(NORMAL_CUTOFF_HZ);
    expect(lp.Q.value).toBeCloseTo(NORMAL_Q, 6);
    expect(roomHp.frequency.value).toBe(NORMAL_HIGHPASS_HZ);
    expect(masterGain.gain.value).toBeCloseTo(0.5, 6);
    expect(wetReturn.gain.value).toBeCloseTo(normalWet, 6);
  });

  it("setDistantMode is a graceful no-op without Web Audio and applies once the context is built", () => {
    const silent = new SoundEngine({ createContext: () => null });
    expect(() => silent.setDistantMode(true)).not.toThrow();
    expect(silent.isDistantMode()).toBe(true);
    expect(() => silent.setDistantMode(false)).not.toThrow();

    const { engine, getCtx } = createHarness({ volume: 1 });
    engine.setDistantMode(true);
    expect(getCtx()).toBeNull();
    engine.playPlace();
    const ctx = getCtx()!;
    expect(ctx.gains[0].gain.value).toBeCloseTo(DISTANT_VOLUME_SCALE, 6);
    const distantLowpasses = ctx.filters.filter(
      (f) => f.type === "lowpass" && f.frequency.calls[0]?.value === DISTANT_CUTOFF_HZ,
    );
    expect(distantLowpasses).toHaveLength(1);
    expect(distantLowpasses[0].Q.calls[0]?.value).toBe(DISTANT_Q);
    const distantHighpasses = ctx.filters.filter(
      (f) => f.type === "highpass" && f.frequency.calls[0]?.value === DISTANT_HIGHPASS_HZ,
    );
    expect(distantHighpasses).toHaveLength(1);
    expect(distantHighpasses[0].Q.calls[0]?.value).toBe(HIGHPASS_Q);
  });

  it("persists the mute preference to localStorage only when opted in, and survives broken storage", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    vi.stubGlobal("window", { localStorage: storage });
    try {
      const plain = new SoundEngine({ createContext: () => null });
      plain.setMuted(true);
      expect(store.size).toBe(0);

      const a = new SoundEngine({ createContext: () => null, persistMuteKey: "live-circuit:muted" });
      expect(a.isMuted()).toBe(false);
      a.toggleMute();
      expect(store.get("live-circuit:muted")).toBe("1");
      const b = new SoundEngine({ createContext: () => null, persistMuteKey: "live-circuit:muted" });
      expect(b.isMuted()).toBe(true);
      b.setMuted(false);
      expect(store.get("live-circuit:muted")).toBe("0");

      vi.stubGlobal("window", {
        get localStorage(): Storage {
          throw new Error("SecurityError");
        },
      });
      const c = new SoundEngine({ createContext: () => null, persistMuteKey: "live-circuit:muted" });
      expect(c.isMuted()).toBe(false);
      expect(() => c.setMuted(true)).not.toThrow();
      expect(c.isMuted()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("closes the context on dispose and lazily rebuilds a fresh one afterwards", () => {
    const { engine, getCtx, createContext } = createHarness();
    engine.unlock();
    const first = getCtx()!;
    engine.dispose();
    expect(first.close).toHaveBeenCalledTimes(1);

    engine.playPlace();
    expect(createContext).toHaveBeenCalledTimes(2);
    const second = getCtx()!;
    expect(second).not.toBe(first);
    expect(second.convolvers).toHaveLength(1);
    expect(second.oscillators.length).toBeGreaterThan(0);
  });

  describe("Rube Goldberg cues (mana_gain, portal_warp, skim, combine, sync_release)", () => {
    it("voices the Dynamo as an ascending A5 → C#6 → E6 FM-bell charge arpeggio", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      engine.playManaGain(0.05);
      const bells = [880, 1108.73, 1318.51].map(
        (hz) => ctx.oscillators.find((o) => Math.abs(startFreq(o) - hz) < 0.01)!,
      );
      for (const b of bells) expect(b).toBeDefined();
      expect(bells[0].startedAt).toBeCloseTo(ctx.currentTime + 0.05);
      expect(bells[1].startedAt!).toBeGreaterThan(bells[0].startedAt!);
      expect(bells[2].startedAt!).toBeGreaterThan(bells[1].startedAt!);
    });

    it("voices the portal warp as a resonant bandpass sweep landing on a high-fifth bell", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      const filtersBefore = ctx.filters.length;
      engine.playPortalWarp(0.02);
      const sweep = ctx.filters.slice(filtersBefore).find((f) => f.type === "bandpass")!;
      expect(sweep).toBeDefined();
      const freqs = sweep.frequency.calls.filter((c) => c.value !== undefined).map((c) => c.value!);
      expect(Math.max(...freqs)).toBeGreaterThan(Math.min(...freqs) * 3);
      const shimmer = ctx.oscillators.find((o) => Math.abs(startFreq(o) - 1975.53) < 0.01)!;
      expect(shimmer.startedAt!).toBeGreaterThan(ctx.currentTime + 0.02);
    });

    it("voices the skim as a blade shear + high ping, then a side-tap ping ~35 ms later off to the side", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      engine.playSkim(0.01);
      const t0 = ctx.currentTime + 0.01;
      const freqs = ctx.oscillators.map(startFreq);
      expect(freqs.some((f) => f < 500)).toBe(true);
      expect(freqs.some((f) => f > 3000)).toBe(true);
      // Blade shear: a tight bandpassed noise slice right on the strike.
      const shear = ctx.bufferSources.find((b) => Math.abs(b.startedAt! - t0) < 1e-6)!;
      expect(shear).toBeDefined();
      // Side tap: an FM ping + tick ~35 ms later, panned off to the side.
      const tapPing = ctx.oscillators.find((o) => Math.abs(startFreq(o) - 1760) < 0.01)!;
      expect(tapPing.startedAt! - t0).toBeCloseTo(0.035, 5);
      expect(ctx.bufferSources.some((b) => Math.abs(b.startedAt! - t0 - 0.035) < 1e-6)).toBe(true);
      expect(ctx.panners.some((p) => p.pan.value > 0.3)).toBe(true);
    });

    it("voices the combiner as a grounded low-mid magnetic thump that climbs gently with outputValue", () => {
      const lowRoot = (() => {
        const { engine, getCtx } = createHarness();
        engine.unlock();
        engine.playCombine(2);
        return Math.min(...getCtx()!.oscillators.map(startFreq).filter((f) => f > 120));
      })();
      const { engine, getCtx } = createHarness();
      engine.unlock();
      engine.playCombine(32);
      const highRoot = Math.min(...getCtx()!.oscillators.map(startFreq).filter((f) => f > 120));
      expect(highRoot).toBeGreaterThan(lowRoot);
      // Never shrill: stays warmly in the low-mid register even for huge fusions.
      const { engine: e3, getCtx: g3 } = createHarness();
      e3.unlock();
      e3.playCombine(10_000);
      expect(Math.max(...g3()!.oscillators.map(startFreq))).toBeLessThan(500);
      // Non-finite input never throws.
      expect(() => e3.playCombine(Number.NaN)).not.toThrow();
    });

    it("voices wrapper_echo (spring-hop) and shuttle_slide (rail slide + detent) as dry non-bell cues", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      expect(engine.playCueForEvent({ type: "wrapper_echo", value: 6 }, 0.02)).toBe(true);
      const echoMaxFreq = Math.max(...ctx.oscillators.map(startFreq));
      expect(echoMaxFreq).toBeLessThan(650);

      const before = ctx.oscillators.length;
      const beforeBuf = ctx.bufferSources.length;
      expect(engine.playCueForEvent({ type: "shuttle_slide", toValue: 12 }, 0.04)).toBe(true);
      expect(ctx.oscillators.slice(before).length).toBeGreaterThanOrEqual(2);
      expect(ctx.bufferSources.slice(beforeBuf).length).toBeGreaterThanOrEqual(2);
      expect(Math.max(...ctx.oscillators.slice(before).map(startFreq))).toBeLessThan(650);
    });

    it("voices the sync release as a twin latch snap 18 ms apart, a release breath and a unison fifth", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      engine.playSyncRelease(0.03);
      const sources = [...ctx.bufferSources].sort((a, b) => a.startedAt! - b.startedAt!);
      expect(sources).toHaveLength(3);
      const [snapA, snapB, breath] = sources;
      expect(snapA.startedAt!).toBeCloseTo(ctx.currentTime + 0.03);
      expect(snapB.startedAt! - snapA.startedAt!).toBeCloseTo(0.018, 5);
      // The pressurized breath lasts far longer than the snaps.
      expect(breath.stoppedAt! - breath.startedAt!).toBeGreaterThan((snapA.stoppedAt! - snapA.startedAt!) * 3);
      // Bold unison fifth: D5 + A5 strike together.
      const root = ctx.oscillators.find((o) => Math.abs(startFreq(o) - 587.33) < 0.01)!;
      const fifth = ctx.oscillators.find((o) => Math.abs(startFreq(o) - 587.33 * 1.5) < 0.01)!;
      expect(root).toBeDefined();
      expect(fifth).toBeDefined();
      expect(root.startedAt!).toBeCloseTo(fifth.startedAt!, 6);
      expect(root.startedAt!).toBeGreaterThan(snapB.startedAt!);
    });

    it("dispatches all five new events via playCueForEvent", () => {
      const { engine } = createHarness();
      const mana = vi.spyOn(engine, "playManaGain");
      const warp = vi.spyOn(engine, "playPortalWarp");
      const skim = vi.spyOn(engine, "playSkim");
      const combine = vi.spyOn(engine, "playCombine");
      const sync = vi.spyOn(engine, "playSyncRelease");
      expect(engine.playCueForEvent({ type: "mana_gain", amount: 1 }, 0.01)).toBe(true);
      expect(engine.playCueForEvent({ type: "portal_warp", value: 3 }, 0.02)).toBe(true);
      expect(engine.playCueForEvent({ type: "skim", value: 4 }, 0.03)).toBe(true);
      expect(engine.playCueForEvent({ type: "combine", outputValue: 7 }, 0.04)).toBe(true);
      expect(engine.playCueForEvent({ type: "sync_release" }, 0.05)).toBe(true);
      expect(mana).toHaveBeenCalledWith(0.01);
      expect(warp).toHaveBeenCalledWith(0.02);
      expect(skim).toHaveBeenCalledWith(0.03);
      expect(combine).toHaveBeenCalledWith(7, 0.04);
      expect(sync).toHaveBeenCalledWith(0.05);
    });

    it("schedules skim & sync_release on the flow beat, combine / portal_warp / mana_gain on the machine beat", () => {
      const { engine } = createHarness();
      const mana = vi.spyOn(engine, "playManaGain");
      const warp = vi.spyOn(engine, "playPortalWarp");
      const skim = vi.spyOn(engine, "playSkim");
      const combine = vi.spyOn(engine, "playCombine");
      const sync = vi.spyOn(engine, "playSyncRelease");
      const transform = vi.spyOn(engine, "playTransform");
      engine.playTickBatch(
        [
          { type: "orb_move" },
          { type: "sync_release" },
          { type: "sync_release" },
          { type: "skim" },
          { type: "skim" },
          { type: "skim" },
          { type: "transform", toValue: 4 },
          { type: "combine", outputValue: 3 },
          { type: "combine", outputValue: 9 },
          { type: "portal_warp" },
          { type: "portal_warp" },
          { type: "portal_warp" },
          { type: "mana_gain", amount: 1 },
          { type: "mana_gain", amount: 1 },
        ],
        { durationMs: 470, phaseTimingsMs: { flow: 0, machine: 250 } },
      );
      // Deduplicated / capped so dense ticks stay crisp.
      expect(sync).toHaveBeenCalledTimes(1);
      expect(skim).toHaveBeenCalledTimes(2);
      expect(combine).toHaveBeenCalledTimes(1);
      expect(combine.mock.calls[0][0]).toBe(9);
      expect(warp).toHaveBeenCalledTimes(2);
      expect(mana).toHaveBeenCalledTimes(1);
      // Flow beat (before the machine beat starts at 0.25 s).
      expect(sync.mock.calls[0][0]!).toBeLessThan(0.25);
      for (const c of skim.mock.calls) expect(c[0]!).toBeLessThan(0.25);
      // Machine beat, after the transform pluck lands.
      const machineAt = transform.mock.calls[0][1]!;
      expect(machineAt).toBeCloseTo(0.25, 6);
      expect(combine.mock.calls[0][1]!).toBeGreaterThanOrEqual(machineAt);
      for (const c of warp.mock.calls) expect(c[0]!).toBeGreaterThanOrEqual(machineAt);
      expect(mana.mock.calls[0][0]!).toBeGreaterThan(machineAt);
      expect(mana.mock.calls[0][0]!).toBeLessThan(0.47);
    });

    it("accepts pre-aggregated counts for the new cues in a TickBatchSummary", () => {
      const { engine } = createHarness();
      const mana = vi.spyOn(engine, "playManaGain");
      const warp = vi.spyOn(engine, "playPortalWarp");
      const skim = vi.spyOn(engine, "playSkim");
      const combine = vi.spyOn(engine, "playCombine");
      const sync = vi.spyOn(engine, "playSyncRelease");
      engine.playTickBatch({ includePulse: false, manaGains: 3, portalWarps: 1, skims: 1, combines: [4, 2], syncReleases: 1 });
      expect(mana).toHaveBeenCalledTimes(1);
      expect(warp).toHaveBeenCalledTimes(1);
      expect(skim).toHaveBeenCalledTimes(1);
      expect(combine).toHaveBeenCalledWith(4, expect.any(Number));
      expect(sync).toHaveBeenCalledTimes(1);
      // Fixed fractions: flow cues before the machine beat.
      expect(skim.mock.calls[0][0]!).toBeLessThan(SYNC_AUDIO_BEATS.machines * BASE_TICK_SEC);
      expect(mana.mock.calls[0][0]!).toBeGreaterThanOrEqual(SYNC_AUDIO_BEATS.machines * BASE_TICK_SEC);
    });

    it("stays silent for the new cues when muted", () => {
      const { engine, getCtx } = createHarness({ muted: true });
      engine.playManaGain();
      engine.playPortalWarp();
      engine.playSkim();
      engine.playCombine(4);
      engine.playSyncRelease();
      expect(getCtx()?.oscillators.length ?? 0).toBe(0);
    });
  });

  describe("special-tile cues (retaliation, overflow, resonator, momentum)", () => {
    it("voices the Retaliation Core as a gritty swell snapping into a brass bell that climbs with value", () => {
      const brassRoot = (value: number) => {
        const { engine, getCtx } = createHarness();
        engine.unlock();
        engine.playRetaliate(value, 0.02);
        const ctx = getCtx()!;
        // The brass bell carrier is the first oscillator; it strikes after the swell.
        const carrier = ctx.oscillators[0];
        expect(carrier.startedAt!).toBeCloseTo(ctx.currentTime + 0.02 + 0.07, 6);
        const swell = ctx.oscillators.find((o) => o.type === "sawtooth")!;
        expect(swell.startedAt!).toBeCloseTo(ctx.currentTime + 0.02, 6);
        const glide = swell.frequency.calls.at(-1)!.value!;
        expect(glide).toBeGreaterThan(startFreq(swell));
        return startFreq(carrier);
      };
      const low = brassRoot(1);
      const high = brassRoot(32);
      expect(high).toBeGreaterThan(low);
      expect(brassRoot(1_000_000)).toBeCloseTo(high, 6);
    });

    it("voices the Overflow Core as an upward glass sweep into a bright shield-glass chime", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      engine.playOverflowRecycle(2, 0.01);
      const chime = ctx.oscillators[0];
      expect(chime.startedAt!).toBeCloseTo(ctx.currentTime + 0.01 + 0.085, 6);
      // FM glass ratio (2.76) matches the shield chime being recycled.
      const modulator = ctx.oscillators[1];
      expect(startFreq(modulator) / startFreq(chime)).toBeCloseTo(2.76, 6);
      const sweeps = ctx.oscillators.filter((o) => o.startedAt === ctx.currentTime + 0.01 && o.type === "sine");
      expect(sweeps.length).toBeGreaterThanOrEqual(2);
      for (const sw of sweeps) expect(sw.frequency.calls.at(-1)!.value!).toBeCloseTo(startFreq(chime), 6);
    });

    it("voices the Resonator as an electric arc crackle into a buzzing bandpass-swept coil hum", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      const oscBefore = ctx.oscillators.length;
      const filterBefore = ctx.filters.length;
      const noiseBefore = ctx.bufferSources.length;
      engine.playResonate(1, 0.02);
      const t = ctx.currentTime + 0.02;
      const oscs = ctx.oscillators.slice(oscBefore);
      const filters = ctx.filters.slice(filterBefore);
      const root = RESONATOR_ROOT_HZ;

      // Coil: the root sawtooth is created first; a detuned pair beats on the fundamental.
      expect(oscs[0].type).toBe("sawtooth");
      expect(oscs[0].frequency.calls.at(-1)!.value!).toBeCloseTo(root, 2);
      const rootSaws = oscs.filter(
        (o) => o.type === "sawtooth" && Math.abs(o.frequency.calls.at(-1)!.value! - root) < 0.01,
      );
      expect(rootSaws).toHaveLength(2);
      expect(rootSaws.map((o) => o.detune.calls[0].value!).sort((a, b) => a - b)).toEqual([-7, 7]);
      const settled = oscs.map((o) => o.frequency.calls.find((c) => c.method !== "setValueAtTime")?.value ?? startFreq(o));
      const has = (hz: number) => settled.some((f) => Math.abs(f - hz) < 0.01);
      expect(has(root * 1.5)).toBe(true); // bright fifth
      expect(has(root * 2)).toBe(true); // octave shimmer
      expect(oscs.some((o) => o.type === "sine" && startFreq(o) === root)).toBe(true); // pitch anchor

      // Sweeping resonant bandpass 850 → 2400 → 1400 Hz.
      const coilBand = filters.find(
        (f) => f.type === "bandpass" && f.frequency.calls.filter((c) => c.method === "exponentialRampToValueAtTime").length === 2,
      )!;
      expect(coilBand).toBeDefined();
      const sweep = coilBand.frequency.calls.map((c) => c.value!);
      const b = sweep[0] / RESONATOR_BAND_HZ[0];
      expect(sweep[1] / b).toBeCloseTo(RESONATOR_BAND_HZ[1], 6);
      expect(sweep[2] / b).toBeCloseTo(RESONATOR_BAND_HZ[2], 6);
      expect(sweep[1]).toBeGreaterThan(sweep[2]);
      expect(sweep[2]).toBeGreaterThan(sweep[0]);
      expect(coilBand.Q.calls[0].value!).toBeGreaterThan(2);

      // 60–90 Hz electric buzz LFO modulating a gain param.
      const buzz = oscs.find((o) => startFreq(o) >= RESONATOR_BUZZ_HZ[0] && startFreq(o) <= RESONATOR_BUZZ_HZ[1])!;
      expect(buzz).toBeDefined();
      expect(startFreq(buzz)).toBeCloseTo(RESONATOR_BUZZ_HZ[0], 6);
      const buzzDepth = buzz.connections[0] as MockGainNode;
      expect(buzzDepth.connections[0]).toBeInstanceOf(MockAudioParam);

      // Arc transient: bandpassed noise spark in 2.2–4.0 kHz plus FM micro-zaps, all ~45 ms.
      const sparks = ctx.bufferSources.slice(noiseBefore);
      expect(sparks).toHaveLength(1);
      expect(sparks[0].startedAt!).toBeCloseTo(t, 6);
      expect(sparks[0].stoppedAt! - t).toBeCloseTo(RESONATOR_ARC_SEC + 0.02, 6);
      const sparkBand = sparks[0].connections[0] as MockBiquadFilterNode;
      expect(sparkBand.type).toBe("bandpass");
      for (const c of sparkBand.frequency.calls) {
        expect(c.value!).toBeGreaterThanOrEqual(2200);
        expect(c.value!).toBeLessThanOrEqual(4000);
      }
      const zaps = oscs.filter((o) => o.type === "sawtooth" && startFreq(o) >= 2200);
      expect(zaps.length).toBeGreaterThanOrEqual(3);
      for (const z of zaps) {
        expect(startFreq(z)).toBeLessThanOrEqual(4000);
        expect(z.startedAt! - t).toBeLessThan(RESONATOR_ARC_SEC);
        expect(z.stoppedAt! - t).toBeLessThanOrEqual(RESONATOR_ARC_SEC + 0.02 + 0.005);
        // FM-modulated: something drives the carrier's frequency param.
        expect(oscs.some((m) => m.type === "square" && (m.connections[0] as MockNode).connections.includes(z.frequency))).toBe(true);
      }

      // Tight: every voice ends within ~280 ms (+ stop padding).
      for (const o of oscs) expect(o.stoppedAt! - t).toBeLessThanOrEqual(0.3);
      expect(Math.max(...oscs.map((o) => o.stoppedAt! - t))).toBeGreaterThan(0.24);

      // Bigger values raise the register, brighten the coil and quicken the buzz.
      const { engine: e2, getCtx: g2 } = createHarness();
      e2.unlock();
      const c2 = g2()!;
      const o2 = c2.oscillators.length;
      const f2 = c2.filters.length;
      e2.playResonate(32);
      const hot = c2.oscillators.slice(o2);
      expect(hot[0].frequency.calls.at(-1)!.value!).toBeGreaterThan(root);
      const hotBand = c2.filters
        .slice(f2)
        .find((f) => f.type === "bandpass" && f.frequency.calls.filter((c) => c.method === "exponentialRampToValueAtTime").length === 2)!;
      expect(hotBand.frequency.calls[1].value!).toBeGreaterThan(sweep[1]);
      expect(hot.some((o) => startFreq(o) === RESONATOR_BUZZ_HZ[1])).toBe(true);
    });

    it("voices Momentum rails as an induction click + zip landing on a ladder rung that climbs with streak", () => {
      const rungFor = (streak: number) => {
        const { engine, getCtx } = createHarness();
        engine.unlock();
        engine.playMomentum(streak, 4);
        const ctx = getCtx()!;
        expect(ctx.bufferSources.length).toBeGreaterThan(0); // induction click
        expect(ctx.oscillators.some((o) => o.type === "sawtooth")).toBe(true); // zip
        return startFreq(ctx.oscillators[0]);
      };
      const ladder = [1, 2, 3, 4, 5].map(rungFor);
      for (let i = 1; i < ladder.length; i++) expect(ladder[i]).toBeGreaterThan(ladder[i - 1]);
      expect(ladder[0]).toBeCloseTo(392, 2);
      expect(rungFor(9)).toBeCloseTo(ladder[4], 6); // 5+ caps
      expect(rungFor(0)).toBeCloseTo(ladder[0], 6);
      expect(() => rungFor(Number.NaN)).not.toThrow();
    });

    it("routes produce by source and transform by momentumStreak in playCueForEvent", () => {
      const { engine } = createHarness();
      const produce = vi.spyOn(engine, "playProduce");
      const retaliate = vi.spyOn(engine, "playRetaliate");
      const overflow = vi.spyOn(engine, "playOverflowRecycle");
      const resonate = vi.spyOn(engine, "playResonate");
      const transform = vi.spyOn(engine, "playTransform");
      const momentum = vi.spyOn(engine, "playMomentum");
      expect(engine.playCueForEvent({ type: "produce", value: 2 }, 0.01)).toBe(true);
      expect(engine.playCueForEvent({ type: "produce", value: 2, source: "producer" }, 0.015)).toBe(true);
      expect(engine.playCueForEvent({ type: "produce", value: 5, source: "retaliation" }, 0.02)).toBe(true);
      expect(engine.playCueForEvent({ type: "produce", value: 3, source: "overflow" }, 0.03)).toBe(true);
      expect(engine.playCueForEvent({ type: "produce", value: 8, source: "resonator" }, 0.04)).toBe(true);
      expect(engine.playCueForEvent({ type: "transform", toValue: 8 }, 0.05)).toBe(true);
      expect(engine.playCueForEvent({ type: "transform", toValue: 6, momentumStreak: 3 }, 0.06)).toBe(true);
      expect(produce.mock.calls).toEqual([[0.01], [0.015]]);
      expect(retaliate).toHaveBeenCalledWith(5, 0.02);
      expect(overflow).toHaveBeenCalledWith(3, 0.03);
      expect(resonate).toHaveBeenCalledWith(8, 0.04);
      expect(transform.mock.calls).toEqual([[8, 0.05]]);
      expect(momentum).toHaveBeenCalledWith(3, 6, 0.06);
    });

    it("schedules the special cues on the machine beat of playTickBatch, deduplicated", () => {
      const { engine } = createHarness();
      const produce = vi.spyOn(engine, "playProduce");
      const retaliate = vi.spyOn(engine, "playRetaliate");
      const overflow = vi.spyOn(engine, "playOverflowRecycle");
      const resonate = vi.spyOn(engine, "playResonate");
      const transform = vi.spyOn(engine, "playTransform");
      const momentum = vi.spyOn(engine, "playMomentum");
      engine.playTickBatch(
        [
          { type: "orb_move" },
          { type: "produce", value: 2 },
          { type: "produce", value: 4, source: "retaliation" },
          { type: "produce", value: 9, source: "retaliation" },
          { type: "produce", value: 3, source: "overflow" },
          { type: "produce", value: 6, source: "resonator" },
          { type: "transform", toValue: 4 },
          { type: "transform", toValue: 7, momentumStreak: 4 },
          { type: "transform", toValue: 2, momentumStreak: 1 },
          { type: "transform", toValue: 5, momentumStreak: 2 },
        ],
        { durationMs: 470, phaseTimingsMs: { flow: 0, machine: 250 } },
      );
      expect(produce).toHaveBeenCalledTimes(1);
      expect(retaliate).toHaveBeenCalledTimes(1);
      expect(retaliate.mock.calls[0][0]).toBe(9);
      expect(overflow.mock.calls[0][0]).toBe(3);
      expect(resonate.mock.calls[0][0]).toBe(6);
      expect(transform.mock.calls.map((c) => c[0])).toEqual([4]);
      // Two momentum zips, lowest → highest streak so the ladder climbs.
      expect(momentum.mock.calls.map((c) => [c[0], c[1]])).toEqual([
        [1, 2],
        [4, 7],
      ]);
      expect(momentum.mock.calls[1][2]!).toBeGreaterThan(momentum.mock.calls[0][2]!);
      for (const spy of [retaliate, overflow, resonate]) {
        expect(spy.mock.calls[0][1]!).toBeGreaterThanOrEqual(0.25);
        expect(spy.mock.calls[0][1]!).toBeLessThan(0.47);
      }
      for (const c of momentum.mock.calls) expect(c[2]!).toBeGreaterThanOrEqual(0.25);
    });

    it("accepts pre-aggregated special-cue lists in a TickBatchSummary", () => {
      const { engine } = createHarness();
      const retaliate = vi.spyOn(engine, "playRetaliate");
      const overflow = vi.spyOn(engine, "playOverflowRecycle");
      const resonate = vi.spyOn(engine, "playResonate");
      const momentum = vi.spyOn(engine, "playMomentum");
      engine.playTickBatch({
        includePulse: false,
        retaliations: [2, 5],
        overflowRecycles: [1],
        resonances: [4],
        momentumSteps: [{ streak: 2, toValue: 3 }],
      });
      expect(retaliate).toHaveBeenCalledWith(5, expect.any(Number));
      expect(overflow).toHaveBeenCalledWith(1, expect.any(Number));
      expect(resonate).toHaveBeenCalledWith(4, expect.any(Number));
      expect(momentum).toHaveBeenCalledWith(2, 3, expect.any(Number));
      expect(momentum.mock.calls[0][2]!).toBeGreaterThanOrEqual(SYNC_AUDIO_BEATS.machines * BASE_TICK_SEC);
    });

    it("routes the special cues through the reverb send and the distant-mode filter bus", () => {
      const { engine, getCtx } = createHarness();
      engine.unlock();
      const ctx = getCtx()!;
      const convolver = ctx.convolvers[0];
      const wetIn = ctx.gains.find((g) =>
        g.connections.some((c) => c instanceof MockBiquadFilterNode && c.connections.includes(convolver)),
      )!;
      for (const play of [
        () => engine.playRetaliate(4),
        () => engine.playOverflowRecycle(4),
        () => engine.playResonate(4),
        () => engine.playMomentum(3, 4),
      ]) {
        const before = ctx.gains.length;
        play();
        const sends = ctx.gains
          .slice(before)
          .filter((g) => g.connections.includes(wetIn))
          .map((g) => g.gain.calls[0].value!);
        expect(sends.length).toBeGreaterThan(0);
        expect(Math.max(...sends)).toBeGreaterThanOrEqual(0.28);
      }
      // Distant mode still muffles the shared bus these voices feed.
      expect(() => engine.setDistantMode(true)).not.toThrow();
      expect(() => engine.playResonate(4, 0.01)).not.toThrow();
    });

    it("stays silent for the special cues when muted", () => {
      const { engine, getCtx } = createHarness({ muted: true });
      engine.playRetaliate(4);
      engine.playOverflowRecycle(4);
      engine.playResonate(4);
      engine.playMomentum(3, 4);
      expect(getCtx()?.oscillators.length ?? 0).toBe(0);
    });

    it("synthesizes and schedules Siphon tractor pull & Reflector ricochet cues cleanly", () => {
      const { engine, getCtx } = createHarness();
      expect(engine.playCueForEvent({ type: "siphon_tap", value: 8 })).toBe(true);
      expect(engine.playCueForEvent({ type: "siphon_miss" })).toBe(true);
      expect(engine.playCueForEvent({ type: "beam_reflect" })).toBe(true);
      expect(getCtx()!.oscillators.length).toBeGreaterThan(0);

      const siphonSpy = vi.spyOn(engine, "playSiphon");
      const reflectSpy = vi.spyOn(engine, "playReflect");
      engine.playTickBatch(
        [
          { type: "beam_reflect", side: "enemy" },
          { type: "siphon_tap", value: 5, side: "enemy" },
        ],
        {
          staggered: true,
          durationMs: 650,
          phaseTimingsMs: { flow: 0, offense_rival: 250 },
        },
      );
      expect(reflectSpy).toHaveBeenCalledTimes(1);
      expect(siphonSpy).toHaveBeenCalledWith(true, 5, expect.any(Number));
      expect(reflectSpy.mock.calls[0][0]!).toBeGreaterThanOrEqual(0.25);
      expect(siphonSpy.mock.calls[0][2]!).toBeGreaterThanOrEqual(0.25);
    });

    it("stopAllSounds immediately stops playing/future-scheduled voices and flushes reverb, and immediate setDistantMode snaps without ramping", () => {
      const { engine, getCtx } = createHarness();
      engine.setDistantMode(true);
      engine.playTickBatch(
        [
          { type: "produce", side: "player" },
          { type: "damage", side: "player", hpLoss: 5, blocked: 0, isPlayerHit: false },
          { type: "harmonic_resonate", side: "player", value: 6 },
        ],
        { durationMs: 800, staggered: true },
      );
      const ctx = getCtx()!;
      const oscCountBefore = ctx.oscillators.length;
      const convolverCountBefore = ctx.convolvers.length;
      expect(oscCountBefore).toBeGreaterThan(0);
      expect(ctx.oscillators.some((o) => o.stoppedAt! > 0.1)).toBe(true);

      // Cut every scheduled voice before unmuffling (level change from Watch Mode).
      engine.stopAllSounds();
      for (const osc of ctx.oscillators) {
        expect(osc.stoppedAt).toBe(0);
      }
      // Reverb convolver was cleanly flushed/rebuilt so zero muffled tail survives.
      expect(ctx.convolvers.length).toBe(convolverCountBefore + 1);

      // Immediate distant-mode reset snaps filter cutoff & master gain at currentTime with no ramp.
      engine.setDistantMode(false, { immediate: true });
      expect(engine.isDistantMode()).toBe(false);
      const airLp = ctx.filters.find((f) => f.type === "lowpass" && f.frequency.calls.some((c) => c.value === NORMAL_CUTOFF_HZ));
      expect(airLp).toBeDefined();
      const lastLpCall = airLp!.frequency.calls[airLp!.frequency.calls.length - 1];
      expect(lastLpCall.method).toBe("setValueAtTime");
      expect(lastLpCall.value).toBe(NORMAL_CUTOFF_HZ);
    });
  });
});
