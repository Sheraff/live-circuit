/**
 * Combat tick-batch aggregation and beat scheduling in true engine resolution order:
 * Flow → Shields → Offense (Player / Rival) → Machines → Shift → Outcome.
 */

import {
  BASE_TICK_SEC,
  DAMAGE_KINDS,
  INTRA,
  STAG_AUDIO_BEATS,
  SYNC_AUDIO_BEATS,
} from "./constants";
import {
  clashTotalOf,
  emptySideBatch,
  finiteOr,
  isRivalSide,
  normalizeEventType,
  resolvePhaseStartSec,
  sanitizePhaseTimings,
} from "./dsp";
import type {
  AudioEventLike,
  SideBatch,
  TickBatchOptions,
  TickBatchSummary,
  TickCuePlayer,
  TickPhaseName,
} from "./types";

/** Flow beat: sync latches, splitter chimes, skim taps, alternator latches, clashes, spills, frozen-sink blocks. */
function scheduleFlowBeat(
  player: TickCuePlayer,
  b: SideBatch,
  at: (intraSec: number) => number,
): void {
  if (b.syncReleases > 0) player.playSyncRelease(at(INTRA.syncRelease));

  const skimCount = Math.min(2, Math.max(0, b.skims));
  for (let i = 0; i < skimCount; i++) player.playSkim(at(INTRA.skim + i * 0.02));

  const splitCount = Math.min(2, b.splits.length);
  for (let i = 0; i < splitCount; i++) player.playSplit(at(INTRA.split + i * 0.03));

  const flipCount = Math.min(2, Math.max(0, b.altFlips));
  for (let i = 0; i < flipCount; i++) player.playAltFlip(at(INTRA.altFlip + i * 0.018));

  // Clashes: the two heaviest, the second a softer mirrored "double clack" 45 ms later.
  const clashCount = Math.min(2, Math.max(0, b.clashes));
  const clashTotals = [...b.clashTotals].sort((x, y) => y - x);
  for (let i = 0; i < clashCount; i++) {
    player.playOrbClash(clashTotals[i] ?? 0, at(INTRA.clash + i * 0.045), i === 0 ? 1 : 0.68);
  }

  const spillCount = Math.min(2, Math.max(0, b.spills));
  for (let i = 0; i < spillCount; i++) player.playSpill(at(INTRA.spill + i * 0.022));

  const blockedCount = Math.min(2, Math.max(0, b.blocked));
  for (let i = 0; i < blockedCount; i++) player.playBlocked(at(INTRA.blocked + i * 0.022));
}

/** Shields beat: the two largest shield chords. */
function scheduleShieldBeat(
  player: TickCuePlayer,
  b: SideBatch,
  at: (intraSec: number) => number,
): void {
  if (b.shields.length === 0) return;
  const topShields = [...b.shields].sort((x, y) => y - x).slice(0, 2);
  topShields.forEach((val, idx) => player.playShield(val, at(idx * 0.024)));
}

/** Offense beat: impacts (aggregated per target so simultaneous hits stay punchy) & cryo shots. */
function scheduleOffenseBeat(
  player: TickCuePlayer,
  b: SideBatch,
  at: (intraSec: number) => number,
): void {
  if (b.damages.length > 0) {
    let playerLoss = 0;
    let playerBlocked = 0;
    let hasPlayerHit = false;
    let enemyLoss = 0;
    let enemyBlocked = 0;
    let hasEnemyHit = false;

    for (const dmg of b.damages) {
      if (dmg.isPlayerHit) {
        hasPlayerHit = true;
        playerLoss += Math.max(0, finiteOr(dmg.hpLoss, 0));
        playerBlocked += Math.max(0, finiteOr(dmg.blocked ?? 0, 0));
      } else {
        hasEnemyHit = true;
        enemyLoss += Math.max(0, finiteOr(dmg.hpLoss, 0));
        enemyBlocked += Math.max(0, finiteOr(dmg.blocked ?? 0, 0));
      }
    }

    let intra: number = INTRA.damage;
    if (hasEnemyHit) {
      player.playDamage(enemyLoss, enemyBlocked, false, at(intra));
      intra += 0.036;
    }
    if (hasPlayerHit) {
      player.playDamage(playerLoss, playerBlocked, true, at(intra));
    }
  }

  if (b.reflects > 0) {
    const reflectCount = Math.min(2, b.reflects);
    for (let i = 0; i < reflectCount; i++) player.playReflect(at(INTRA.reflect + i * 0.025));
  }

  if (b.slows.length > 0) {
    const orderedSlows = [...b.slows].sort((x, y) => Number(y.hit) - Number(x.hit)).slice(0, 2);
    orderedSlows.forEach((slow, idx) => player.playSlow(slow.hit, at(INTRA.slow + idx * 0.028)));
  }

  if (b.siphons.length > 0) {
    const orderedSiphons = [...b.siphons]
      .sort((x, y) => Number(y.hit) - Number(x.hit) || (y.value ?? 0) - (x.value ?? 0))
      .slice(0, 2);
    orderedSiphons.forEach((s, idx) =>
      player.playSiphon(s.hit, s.value ?? 4, at(INTRA.siphon + idx * 0.03)),
    );
  }
}

/** Machines beat: transforms (ascending ladder), momentum zips, special producers, capacitor charges / releases, producers, fusions, warps, mana. */
function scheduleMachineBeat(
  player: TickCuePlayer,
  b: SideBatch,
  at: (intraSec: number) => number,
): void {
  if (b.transformedValues.length > 0) {
    const sorted = [...b.transformedValues].sort((x, y) => x - y);
    const picked =
      sorted.length <= 3
        ? sorted
        : [sorted[0], sorted[Math.floor(sorted.length / 2)], sorted[sorted.length - 1]];
    picked.forEach((val, idx) => player.playTransform(val, at(INTRA.transform + idx * 0.026)));
  }

  // Momentum rails: up to two steps, ascending by streak so chained rails climb the ladder.
  if (b.momentumSteps.length > 0) {
    const sorted = [...b.momentumSteps]
      .map((m) => ({ streak: finiteOr(m.streak, 1), toValue: finiteOr(m.toValue, 1) }))
      .sort((x, y) => x.streak - y.streak || x.toValue - y.toValue);
    const picked = sorted.length <= 2 ? sorted : [sorted[0], sorted[sorted.length - 1]];
    picked.forEach((m, idx) =>
      player.playMomentum(m.streak, m.toValue, at(INTRA.momentum + idx * 0.03)),
    );
  }

  // Special producers: one bespoke cue each (the largest value), however many fired.
  if (b.resonances.length > 0) {
    player.playResonate(Math.max(...b.resonances.map((v) => finiteOr(v, 1))), at(INTRA.resonate));
  }
  if (b.retaliations.length > 0) {
    player.playRetaliate(
      Math.max(...b.retaliations.map((v) => finiteOr(v, 1))),
      at(INTRA.retaliate),
    );
  }
  if (b.overflowRecycles.length > 0) {
    player.playOverflowRecycle(
      Math.max(...b.overflowRecycles.map((v) => finiteOr(v, 1))),
      at(INTRA.overflow),
    );
  }

  const chargeCount = Math.min(2, Math.max(0, b.accumulateCharges));
  for (let i = 0; i < chargeCount; i++) {
    player.playAccumulateCharge(at(INTRA.charge + i * 0.024));
  }

  if (b.accumulateReleases.length > 0) {
    const topReleases = [...b.accumulateReleases].sort((x, y) => y - x).slice(0, 2);
    topReleases.forEach((val, idx) =>
      player.playAccumulateRelease(val, at(INTRA.release + idx * 0.028)),
    );
  }

  const produceCount = Math.min(2, Math.max(0, b.produced));
  for (let i = 0; i < produceCount; i++) player.playProduce(at(INTRA.produce + i * 0.022));

  if (b.overheats > 0) player.playOverheat(at(INTRA.overheat));

  if (b.combines.length > 0) {
    const topCombine = Math.max(...b.combines.map((v) => finiteOr(v, 2)));
    player.playCombine(topCombine, at(INTRA.combine));
  }

  const warpCount = Math.min(2, Math.max(0, b.portalWarps));
  for (let i = 0; i < warpCount; i++) player.playPortalWarp(at(INTRA.portalWarp + i * 0.03));

  if (b.wrapperEchoes.length > 0) {
    const topEchoes = [...b.wrapperEchoes].sort((x, y) => y - x).slice(0, 2);
    topEchoes.forEach((val, idx) =>
      player.playWrapperEcho(val, at(INTRA.portalWarp + idx * 0.035)),
    );
  }

  if (b.shuttleSlides.length > 0) {
    const topSlides = [...b.shuttleSlides].sort((x, y) => y - x).slice(0, 2);
    topSlides.forEach((val, idx) =>
      player.playShuttleSlide(val, at(INTRA.transform + idx * 0.03)),
    );
  }

  // One charge arpeggio however many Dynamos banked mana this tick.
  if (b.manaGains > 0) player.playManaGain(at(INTRA.manaGain));
}

/**
 * Aggregates a tick's events/summary and schedules all cues onto `player` in engine order.
 */
export function scheduleTickBatch(
  player: TickCuePlayer,
  input: TickBatchSummary | readonly AudioEventLike[],
  options?: TickBatchOptions,
): void {
  const staggered = options?.staggered === true;
  const beats = staggered ? STAG_AUDIO_BEATS : SYNC_AUDIO_BEATS;
  const rawScale = options?.timeScale ?? 1;
  const timeScale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
  const rawDuration = options?.durationMs;
  const totalSec =
    typeof rawDuration === "number" && Number.isFinite(rawDuration) && rawDuration > 0
      ? rawDuration / 1000
      : BASE_TICK_SEC * timeScale;
  /** Intra-beat spacing scales with the phrase length. */
  const k = totalSec / BASE_TICK_SEC;
  const timings = sanitizePhaseTimings(options?.phaseTimingsMs);
  /**
   * Absolute offset (seconds) of a beat start: the exact visual phase start when
   * `phaseTimingsMs` is given, otherwise `fraction` of the whole tick.
   */
  const beatStart = (fraction: number, phase: TickPhaseName): number => {
    if (!timings) return fraction * totalSec;
    return resolvePhaseStartSec(timings, phase);
  };
  /** Absolute offset (seconds) of `intraSec` after the beat starting at `fraction` of the tick. */
  const at = (fraction: number, intraSec = 0, phase?: TickPhaseName): number =>
    (phase ? beatStart(fraction, phase) : fraction * totalSec) + intraSec * k;

  const summary: TickBatchSummary = Array.isArray(input)
    ? { events: input, includePulse: true }
    : (input as TickBatchSummary);

  // Pre-aggregated counts carry no side: their offense lands on the player-offense beat.
  const all: SideBatch = {
    produced: summary.produced ?? 0,
    transformedValues: [...(summary.transformedValues ?? [])],
    accumulateCharges: summary.accumulateCharges ?? 0,
    accumulateReleases: [...(summary.accumulateReleases ?? [])],
    shields: [...(summary.shields ?? [])],
    damages: [...(summary.damages ?? [])],
    slows: [...(summary.slows ?? [])],
    siphons: [...(summary.siphons ?? [])],
    reflects: summary.reflects ?? 0,
    overheats: summary.overheats ?? 0,
    spills: summary.spills ?? 0,
    clashes: Math.max(summary.clashes ?? 0, summary.clashTotals?.length ?? 0),
    clashTotals: [...(summary.clashTotals ?? [])],
    blocked: summary.blocked ?? 0,
    altFlips: summary.altFlips ?? 0,
    splits: [...(summary.splits ?? [])],
    manaGains: summary.manaGains ?? 0,
    portalWarps: summary.portalWarps ?? 0,
    wrapperEchoes: [...(summary.wrapperEchoes ?? [])],
    shuttleSlides: [...(summary.shuttleSlides ?? [])],
    skims: summary.skims ?? 0,
    combines: [...(summary.combines ?? [])],
    syncReleases: summary.syncReleases ?? 0,
    retaliations: [...(summary.retaliations ?? [])],
    overflowRecycles: [...(summary.overflowRecycles ?? [])],
    resonances: [...(summary.resonances ?? [])],
    momentumSteps: [...(summary.momentumSteps ?? [])],
  };
  /** Rival-offense impacts (hits on the player, rival-side cryo). */
  const rivalOffense = emptySideBatch();
  let shifts = summary.shifts ?? 0;
  let sawOrbMotion = false;
  let endOutcome: "victory" | "defeat" | null = null;

  if (summary.events) {
    for (const ev of summary.events) {
      if (!ev || typeof ev.type !== "string") continue;
      const kind = normalizeEventType(ev.type);
      const isDamage = DAMAGE_KINDS.has(kind);
      const isPlayerHit = isDamage
        ? typeof ev.isPlayerHit === "boolean"
          ? ev.isPlayerHit
          : ev.target === "player" || ev.side === "player"
        : false;
      const b = all;

      switch (kind) {
        case "tick":
        case "tick_start":
        case "pulse":
        case "orb_move":
        case "orb_moved":
        case "move_orb":
        case "move":
          sawOrbMotion = true;
          break;

        case "produce":
        case "produced":
        case "spawn":
        case "orb_produced":
        case "orb_spawned":
        case "generate": {
          const val = ev.value ?? ev.amount ?? 1;
          if (ev.source === "retaliation") b.retaliations.push(val);
          else if (ev.source === "overflow") b.overflowRecycles.push(val);
          else if (ev.source === "resonator") b.resonances.push(val);
          else b.produced += 1;
          break;
        }

        case "transform":
        case "transformed":
        case "orb_transformed":
        case "amplify":
        case "boost": {
          const toValue = ev.toValue ?? ev.value ?? ev.amount ?? 1;
          if (ev.momentumStreak != null)
            b.momentumSteps.push({ streak: ev.momentumStreak, toValue });
          else b.transformedValues.push(toValue);
          break;
        }

        case "split":
        case "splitter":
        case "orb_split":
          b.splits.push(ev.value ?? ev.amount ?? 2);
          break;

        case "alt_flip":
        case "alternator_flip":
        case "switch_flip":
        case "diverter":
          b.altFlips += 1;
          break;

        case "mana_gain":
        case "mana_bank":
        case "dynamo":
          b.manaGains += 1;
          break;

        case "portal_warp":
        case "warp":
        case "teleport":
          b.portalWarps += 1;
          break;

        case "wrapper_echo":
          b.wrapperEchoes.push(ev.value ?? ev.toValue ?? ev.amount ?? 2);
          break;

        case "shuttle_slide":
          b.shuttleSlides.push(ev.toValue ?? ev.value ?? ev.amount ?? 4);
          break;

        case "skim":
        case "skimmer":
        case "orb_skim":
          b.skims += 1;
          break;

        case "combine":
        case "combiner":
        case "fuse":
        case "merge":
          b.combines.push(ev.outputValue ?? ev.value ?? ev.toValue ?? ev.amount ?? 2);
          break;

        case "sync_release":
        case "sync_gate":
        case "latch_release":
          b.syncReleases += 1;
          break;

        case "accumulate_charge":
        case "capacitor_charge":
        case "accumulator_charge":
        case "charge":
          b.accumulateCharges += 1;
          break;

        case "accumulate_release":
        case "capacitor_release":
        case "accumulator_release":
        case "discharge":
        case "release":
          b.accumulateReleases.push(ev.value ?? ev.amount ?? ev.toValue ?? 4);
          break;

        case "shield":
        case "shield_gain":
        case "gain_shield":
        case "barrier":
        case "block":
          b.shields.push(ev.value ?? ev.amount ?? 3);
          break;

        case "damage":
        case "hit":
        case "attack":
        case "impact":
        case "deal_damage":
          (isPlayerHit ? rivalOffense : b).damages.push({
            hpLoss: ev.hpLoss ?? ev.damage ?? ev.value ?? 0,
            blocked: ev.blocked ?? ev.shieldBlocked ?? 0,
            isPlayerHit,
          });
          break;

        case "slow":
        case "chill":
        case "freeze":
        case "apply_slow":
          (isRivalSide(ev) ? rivalOffense : b).slows.push({
            hit:
              typeof ev.hit === "boolean"
                ? ev.hit
                : typeof ev.applied === "boolean"
                  ? ev.applied
                  : true,
          });
          break;

        case "siphon_tap":
        case "siphon":
          (isRivalSide(ev) ? rivalOffense : b).siphons.push({
            hit: true,
            value: ev.value ?? ev.amount ?? 4,
          });
          break;

        case "siphon_miss":
          (isRivalSide(ev) ? rivalOffense : b).siphons.push({ hit: false, value: 0 });
          break;

        case "beam_reflect":
        case "reflect":
          (isRivalSide(ev) ? rivalOffense : b).reflects += 1;
          break;

        case "overheat":
        case "overload":
        case "short_circuit":
          b.overheats += 1;
          break;

        case "spill":
        case "spilled":
        case "orb_spill":
        case "orb_spilled":
        case "edge_spill":
          b.spills += 1;
          break;

        case "clash":
        case "clashed":
        case "orb_clash":
        case "collide":
        case "cancel":
          b.clashes += 1;
          b.clashTotals.push(clashTotalOf(ev));
          break;

        case "orb_blocked":
        case "blocked":
        case "frozen_sink":
          b.blocked += 1;
          break;

        case "script_event":
        case "enemy_shift":
        case "rival_shift":
        case "scripted_change":
          shifts += 1;
          break;

        case "victory":
        case "win":
        case "player_win":
          endOutcome = "victory";
          break;

        case "defeat":
        case "lose":
        case "loss":
        case "player_loss":
          endOutcome = "defeat";
          break;

        case "combat_end":
        case "battle_end":
          endOutcome =
            ev.outcome === "victory" || ev.winner === "player" ? "victory" : "defeat";
          break;

        default:
          break;
      }
    }
  }

  const withPulse = summary.includePulse !== false || sawOrbMotion;

  // Beat 1 — Flow: rim pulse (deduplicated) + routing cues as orbs leave their cells.
  if (withPulse) player.playTickPulse(at(beats.flow, 0, "flow"));
  scheduleFlowBeat(player, all, (intra) => at(beats.flow, intra, "flow"));

  // Beat 2 — Shields: both sides lock in strictly before any impact.
  scheduleShieldBeat(player, all, (intra) => at(beats.shields, intra, "shields"));

  // Beat 3 — Offense. In `Sync` both lists share one beat (rival hits a hair after the player's).
  if (staggered) {
    scheduleOffenseBeat(player, all, (intra) =>
      at(beats.offensePlayer, intra, "offense_player"),
    );
    // The rival "tock" only sounds when the rival offense beat actually plays.
    if (withPulse && (!timings || timings.offense_rival !== undefined)) {
      player.playTickPulse(at(beats.offenseRival, 0, "offense_rival"));
    }
    scheduleOffenseBeat(player, rivalOffense, (intra) =>
      at(beats.offenseRival, intra, "offense_rival"),
    );
  } else {
    const merged: SideBatch = {
      ...emptySideBatch(),
      damages: [...all.damages, ...rivalOffense.damages],
      slows: [...all.slows, ...rivalOffense.slows],
      siphons: [...all.siphons, ...rivalOffense.siphons],
      reflects: all.reflects + rivalOffense.reflects,
    };
    scheduleOffenseBeat(player, merged, (intra) =>
      at(beats.offensePlayer, intra, "offense_player"),
    );
  }

  // Beat 4 — Machines: transforms, capacitors, producers.
  scheduleMachineBeat(player, all, (intra) => at(beats.machines, intra, "machine"));

  // Beat 5 — Shift: one servo + latch, however many scripted changes fired.
  if (shifts > 0) player.playEnemyShift(at(beats.shift, 0, "shift"));

  // Outcome lands after the last beat: the last played phase start (or the shift fraction).
  const outcomeAt = timings
    ? Math.max(resolvePhaseStartSec(timings, "shift"), beats.shift * totalSec) +
      INTRA.outcome * k
    : at(beats.shift, INTRA.outcome);
  if (endOutcome === "victory") {
    player.playVictory(outcomeAt);
  } else if (endOutcome === "defeat") {
    player.playDefeat(outcomeAt);
  }
}
