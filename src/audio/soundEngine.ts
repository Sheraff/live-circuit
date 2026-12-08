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

import {
  DISTANT_CUTOFF_HZ,
  DISTANT_HIGHPASS_HZ,
  DISTANT_Q,
  DISTANT_RAMP_SEC,
  DISTANT_VOLUME_SCALE,
  DISTANT_WET_SCALE,
  MUTE_STORAGE_KEY,
  NORMAL_CUTOFF_HZ,
  NORMAL_HIGHPASS_HZ,
  NORMAL_Q,
  NORMAL_WET_RETURN,
} from "./constants";
import {
  playDamageCue,
  playOverheatCue,
  playReflectCue,
  playShieldCue,
  playSiphonCue,
  playSlowCue,
} from "./cues/combatCues";
import {
  playAltFlipCue,
  playBlockedCue,
  playOrbClashCue,
  playSkimCue,
  playSpillCue,
  playSplitCue,
  playSyncReleaseCue,
  playTickPulseCue,
} from "./cues/flowCues";
import {
  playAccumulateChargeCue,
  playAccumulateReleaseCue,
  playCombineCue,
  playManaGainCue,
  playPortalWarpCue,
  playProduceCue,
  playShuttleSlideCue,
  playTransformCue,
  playWrapperEchoCue,
} from "./cues/machineCues";
import {
  playDefeatCue,
  playEnemyShiftCue,
  playVictoryCue,
} from "./cues/shiftAndOutcomeCues";
import {
  playMomentumCue,
  playOverflowRecycleCue,
  playResonateCue,
  playRetaliateCue,
} from "./cues/specialMachineCues";
import {
  playHoverVoice,
  playInvalidCue,
  playMoveCue,
  playPickupCue,
  playPlaceCue,
  playRemoveCue,
  playRotateCue,
  playUndoCue,
} from "./cues/uiCues";
import {
  buildMasterChain,
  buildRoomReverb,
  clamp,
  createNoiseBuffer,
  createSynthBus,
  defaultCreateAudioContext,
  defaultNow,
  rampAudioParam,
  readPersistedMute,
  safeDisconnect,
  scheduleCleanup,
  writePersistedMute,
} from "./dsp";
import { dispatchCueForEvent } from "./eventDispatch";
import { scheduleTickBatch } from "./tickBatch";
import type {
  AudioEventLike,
  SoundEngineOptions,
  SynthBus,
  TickBatchOptions,
  TickBatchSummary,
} from "./types";

// Re-export public types, constants, and utilities for backwards compatibility.
export type {
  AudioBeatFractions,
  AudioEventLike,
  DamageCueInput,
  MomentumCueInput,
  SlowCueInput,
  SoundEngineOptions,
  TickBatchOptions,
  TickBatchSummary,
  TickPhaseName,
} from "./types";
export {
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
  MUTE_STORAGE_KEY,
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
} from "./constants";
export { fillRoomImpulse } from "./dsp";

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetIn: GainNode | null = null;
  private wetReturn: GainNode | null = null;
  private reverbNodes: AudioNode[] = [];
  /** Master room highpass (20 Hz normal → 145 Hz distant). */
  private roomHighpass: BiquadFilterNode | null = null;
  /** Single master air lowpass (12 dB/oct; 15 kHz normal → 1.2 kHz distant). */
  private airLowpass: BiquadFilterNode | null = null;
  private distant = false;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly activeVoices = new Set<() => void>();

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
  private readonly bus: SynthBus;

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

    this.bus = createSynthBus({
      prepareCue: (offsetSec = 0) => this.prepareCue(offsetSec),
      getDryBus: () => this.dryBus,
      getWetIn: () => this.wetIn,
      getNoiseBuffer: (ctx) => this.getNoiseBuffer(ctx),
      random: () => this.random(),
      trackVoice: (primary, sources, nodes) => this.trackVoice(primary, sources, nodes),
    });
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
    this.activeVoices.clear();
    this.reverbNodes = [];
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
      const nodes = buildMasterChain(
        ctx,
        this.effectiveGain(),
        this.distant,
        this.wetReturnLevel(),
      );
      this.masterGain = nodes.masterGain;
      this.dryBus = nodes.dryBus;
      this.wetIn = nodes.wetIn;
      this.wetReturn = nodes.wetReturn;
      this.reverbNodes = nodes.reverbNodes;
      this.roomHighpass = nodes.roomHighpass;
      this.airLowpass = nodes.airLowpass;
    } catch {
      // A broken/partial Web Audio implementation: stay silent rather than throw.
      this.masterGain = null;
      this.dryBus = null;
      this.wetIn = null;
      this.wetReturn = null;
      this.reverbNodes = [];
      this.roomHighpass = null;
      this.airLowpass = null;
      return null;
    }

    this.ctx = ctx;
    this.resumeIfSuspended(ctx);
    return ctx;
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

  // ---------------------------------------------------------------------------
  // Distant (victory-lap) mode
  // ---------------------------------------------------------------------------

  /**
   * Immediately cuts every playing or future-scheduled voice and flushes any lingering room
   * reverb tail (e.g. when leaving Watch Mode or changing encounters so stale cues never bleed
   * into the next screen).
   */
  stopAllSounds(): void {
    if (this.activeVoices.size > 0) {
      const stoppers = [...this.activeVoices];
      this.activeVoices.clear();
      for (const stop of stoppers) stop();
    }
    if (this.ctx && this.masterGain && this.reverbNodes.length > 0) {
      for (const node of this.reverbNodes) safeDisconnect(node);
      const reverb = buildRoomReverb(this.ctx, this.masterGain, this.wetReturnLevel());
      this.wetIn = reverb?.wetIn ?? null;
      this.wetReturn = reverb?.wetReturn ?? null;
      this.reverbNodes = reverb?.nodes ?? [];
    }
  }

  private trackVoice(
    primary: AudioScheduledSourceNode,
    sources: readonly AudioScheduledSourceNode[],
    nodes: readonly AudioNode[],
  ): void {
    let cleaned = false;
    const stop = () => {
      if (cleaned) return;
      cleaned = true;
      this.activeVoices.delete(stop);
      for (const src of sources) {
        try {
          src.onended = null;
        } catch {
          // Ignore mock nodes without onended.
        }
        try {
          if (typeof src.stop === "function") src.stop(0);
        } catch {
          // Already stopped or not yet started in strict engines.
        }
      }
      for (const node of nodes) safeDisconnect(node);
    };
    this.activeVoices.add(stop);
    scheduleCleanup(primary, nodes, () => {
      cleaned = true;
      this.activeVoices.delete(stop);
    });
  }

  /**
   * Post-game Watch "next room" mix: ramps the single master air lowpass to
   * {@link DISTANT_CUTOFF_HZ} (Q {@link DISTANT_Q}, 12 dB/oct) and the room highpass to
   * {@link DISTANT_HIGHPASS_HZ} (warm, recognizable, no low crackle), scales the master volume by
   * {@link DISTANT_VOLUME_SCALE} and boosts the velvet reverb return by {@link DISTANT_WET_SCALE}
   * over 200 ms. `false` restores the bright, full, normal mix (or snaps instantaneously when
   * `options.immediate` is `true`, e.g. right after {@link stopAllSounds} on level transition).
   * Safe before the AudioContext exists (applied when it is built).
   */
  setDistantMode(enabled: boolean, options?: { immediate?: boolean }): void {
    const next = Boolean(enabled);
    const immediate = options?.immediate === true;
    if (this.distant === next && !immediate) return;
    this.distant = next;
    if (!this.ctx) return;
    try {
      if (immediate) {
        const now = this.ctx.currentTime;
        const snap = (param: AudioParam | undefined, value: number) => {
          if (!param) return;
          if (typeof param.cancelScheduledValues === "function") param.cancelScheduledValues(now);
          param.setValueAtTime(value, now);
        };
        snap(this.masterGain?.gain, this.effectiveGain());
        snap(this.airLowpass?.frequency, next ? DISTANT_CUTOFF_HZ : NORMAL_CUTOFF_HZ);
        snap(this.airLowpass?.Q, next ? DISTANT_Q : NORMAL_Q);
        snap(this.roomHighpass?.frequency, next ? DISTANT_HIGHPASS_HZ : NORMAL_HIGHPASS_HZ);
        snap(this.wetReturn?.gain, this.wetReturnLevel());
        return;
      }
      if (this.masterGain) {
        rampAudioParam(this.ctx, this.masterGain.gain, this.effectiveGain(), DISTANT_RAMP_SEC);
      }
      if (this.airLowpass) {
        const lp = this.airLowpass;
        rampAudioParam(
          this.ctx,
          lp.frequency,
          next ? DISTANT_CUTOFF_HZ : NORMAL_CUTOFF_HZ,
          DISTANT_RAMP_SEC,
          true,
        );
        rampAudioParam(this.ctx, lp.Q, next ? DISTANT_Q : NORMAL_Q, DISTANT_RAMP_SEC);
      }
      if (this.roomHighpass) {
        rampAudioParam(
          this.ctx,
          this.roomHighpass.frequency,
          next ? DISTANT_HIGHPASS_HZ : NORMAL_HIGHPASS_HZ,
          DISTANT_RAMP_SEC,
          true,
        );
      }
      if (this.wetReturn) {
        rampAudioParam(this.ctx, this.wetReturn.gain, this.wetReturnLevel(), DISTANT_RAMP_SEC);
      }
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
    const buffer = createNoiseBuffer(ctx);
    this.noiseBuffer = buffer;
    return buffer;
  }

  // ---------------------------------------------------------------------------
  // UI / Action Phase Cues (tactile foley)
  // ---------------------------------------------------------------------------

  playPickup(): void {
    playPickupCue(this.bus);
  }

  playRotate(): void {
    playRotateCue(this.bus);
  }

  playPlace(): void {
    playPlaceCue(this.bus);
  }

  playMove(): void {
    playMoveCue(this.bus);
  }

  playRemove(): void {
    playRemoveCue(this.bus);
  }

  playUndo(): void {
    playUndoCue(this.bus);
  }

  playInvalid(): void {
    playInvalidCue(this.bus);
  }

  /** Whisper-quiet tactile tick for hover feedback, throttled against rapid pointer sweeps. */
  playHover(): void {
    const nowMs = this.now();
    if (nowMs - this.lastHoverMs < this.hoverThrottleMs) return;

    const ready = this.prepareCue();
    if (!ready) return;
    this.lastHoverMs = nowMs;
    playHoverVoice(this.bus, ready.ctx, ready.t);
  }

  // ---------------------------------------------------------------------------
  // Simultaneous Drum-Machine Tick Cues
  // ---------------------------------------------------------------------------

  playTickPulse(offsetSec = 0): void {
    playTickPulseCue(this.bus, offsetSec);
  }

  playProduce(offsetSec = 0): void {
    playProduceCue(this.bus, offsetSec);
  }

  playTransform(toValue: number, offsetSec = 0): void {
    playTransformCue(this.bus, toValue, offsetSec);
  }

  playAccumulateCharge(offsetSec = 0): void {
    playAccumulateChargeCue(this.bus, offsetSec);
  }

  playAccumulateRelease(value: number, offsetSec = 0): void {
    playAccumulateReleaseCue(this.bus, value, offsetSec);
  }

  playShield(value: number, offsetSec = 0): void {
    playShieldCue(this.bus, value, offsetSec);
  }

  playDamage(hpLoss: number, blocked: number, isPlayerHit: boolean, offsetSec = 0): void {
    playDamageCue(this.bus, hpLoss, blocked, isPlayerHit, offsetSec);
  }

  playSlow(hit: boolean, offsetSec = 0): void {
    playSlowCue(this.bus, hit, offsetSec);
  }

  playSiphon(hit: boolean, value = 4, offsetSec = 0): void {
    playSiphonCue(this.bus, hit, value, offsetSec);
  }

  playReflect(offsetSec = 0): void {
    playReflectCue(this.bus, offsetSec);
  }

  playBlocked(offsetSec = 0): void {
    playBlockedCue(this.bus, offsetSec);
  }

  playOverheat(offsetSec = 0): void {
    playOverheatCue(this.bus, offsetSec);
  }

  playSpill(offsetSec = 0): void {
    playSpillCue(this.bus, offsetSec);
  }

  playOrbClash(cancelledTotal = 0, offsetSec = 0, emphasis = 1): void {
    playOrbClashCue(this.bus, cancelledTotal, offsetSec, emphasis);
  }

  /** @deprecated Use {@link playOrbClash}; kept as a value-less alias. */
  playClash(offsetSec = 0): void {
    this.playOrbClash(0, offsetSec);
  }

  playAltFlip(offsetSec = 0): void {
    playAltFlipCue(this.bus, offsetSec);
  }

  playSplit(offsetSec = 0): void {
    playSplitCue(this.bus, offsetSec);
  }

  playManaGain(offsetSec = 0): void {
    playManaGainCue(this.bus, offsetSec);
  }

  playPortalWarp(offsetSec = 0): void {
    playPortalWarpCue(this.bus, offsetSec);
  }

  playWrapperEcho(value = 2, offsetSec = 0): void {
    playWrapperEchoCue(this.bus, value, offsetSec);
  }

  playShuttleSlide(toValue = 4, offsetSec = 0): void {
    playShuttleSlideCue(this.bus, toValue, offsetSec);
  }

  playSkim(offsetSec = 0): void {
    playSkimCue(this.bus, offsetSec);
  }

  playCombine(outputValue: number, offsetSec = 0): void {
    playCombineCue(this.bus, outputValue, offsetSec);
  }

  playSyncRelease(offsetSec = 0): void {
    playSyncReleaseCue(this.bus, offsetSec);
  }

  playRetaliate(value: number, offsetSec = 0): void {
    playRetaliateCue(this.bus, value, offsetSec);
  }

  playOverflowRecycle(value: number, offsetSec = 0): void {
    playOverflowRecycleCue(this.bus, value, offsetSec);
  }

  playResonate(value: number, offsetSec = 0): void {
    playResonateCue(this.bus, value, offsetSec);
  }

  playMomentum(streak: number, toValue: number, offsetSec = 0): void {
    playMomentumCue(this.bus, streak, toValue, offsetSec);
  }

  playEnemyShift(offsetSec = 0): void {
    playEnemyShiftCue(this.bus, offsetSec);
  }

  playVictory(offsetSec = 0): void {
    playVictoryCue(this.bus, offsetSec);
  }

  playDefeat(offsetSec = 0): void {
    playDefeatCue(this.bus, offsetSec);
  }

  // ---------------------------------------------------------------------------
  // Convenience Duck-Typed Event & Tick Batch Dispatchers
  // ---------------------------------------------------------------------------

  /**
   * Plays an appropriate cue for a single duck-typed event object.
   * Returns true if a cue was matched and dispatched.
   */
  playCueForEvent(event: AudioEventLike, offsetSec = 0): boolean {
    return dispatchCueForEvent(this, event, offsetSec);
  }

  /**
   * Schedules one combat tick as a short phrase locked to the **true engine resolution order**:
   *
   *   `Stag` (`staggered: true`)  — Flow 0.00 → Shields 0.22 → Player Offense 0.42 → Rival Offense 0.66
   *                                → Machines 0.84 → Shift 0.91
   *   `Sync` (default)            — Flow 0.00 → Shields 0.30 → All Offense 0.52 → Machines 0.76 → Shift 0.86
   *
   * Simultaneous events are deduplicated and capped so dense ticks stay crisp and musical.
   */
  playTickBatch(
    input: TickBatchSummary | readonly AudioEventLike[],
    options?: TickBatchOptions,
  ): void {
    if (this.muted || this.volume <= 0) return;
    scheduleTickBatch(this, input, options);
  }
}

export const soundEngine = new SoundEngine({ persistMuteKey: MUTE_STORAGE_KEY });
