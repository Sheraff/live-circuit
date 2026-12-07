/**
 * Duck-typed single-event cue dispatcher for `SoundEngine.playCueForEvent`.
 */

import { clashTotalOf, normalizeEventType } from "./dsp";
import type { AudioEventLike, CuePlayer } from "./types";

/**
 * Plays an appropriate cue on `player` for a single duck-typed event object.
 * Returns true if a cue was matched and dispatched.
 */
export function dispatchCueForEvent(
  player: CuePlayer,
  event: AudioEventLike,
  offsetSec = 0,
): boolean {
  if (!event || typeof event.type !== "string") return false;
  const kind = normalizeEventType(event.type);

  switch (kind) {
    case "pickup":
    case "pick_up":
    case "lift":
    case "drag_start":
    case "module_pickup":
    case "module_picked_up":
      player.playPickup();
      return true;

    case "rotate":
    case "module_rotate":
    case "module_rotated":
      player.playRotate();
      return true;

    case "place":
    case "module_place":
    case "module_placed":
      player.playPlace();
      return true;

    case "move":
    case "module_move":
    case "module_moved":
      player.playMove();
      return true;

    case "remove":
    case "module_remove":
    case "module_removed":
      player.playRemove();
      return true;

    case "undo":
      player.playUndo();
      return true;

    case "invalid":
    case "error":
    case "rejected":
      player.playInvalid();
      return true;

    case "hover":
      player.playHover();
      return true;

    case "tick":
    case "tick_start":
    case "pulse":
    case "orb_move":
    case "orb_moved":
    case "move_orb":
      player.playTickPulse(offsetSec);
      return true;

    case "produce":
    case "produced":
    case "spawn":
    case "orb_produced":
    case "orb_spawned":
    case "generate": {
      const val = event.value ?? event.amount ?? 1;
      if (event.source === "retaliation") player.playRetaliate(val, offsetSec);
      else if (event.source === "overflow") player.playOverflowRecycle(val, offsetSec);
      else if (event.source === "resonator") player.playResonate(val, offsetSec);
      else player.playProduce(offsetSec);
      return true;
    }

    case "transform":
    case "transformed":
    case "orb_transformed":
    case "amplify":
    case "boost": {
      const toValue = event.toValue ?? event.value ?? event.amount ?? 1;
      if (event.momentumStreak != null) player.playMomentum(event.momentumStreak, toValue, offsetSec);
      else player.playTransform(toValue, offsetSec);
      return true;
    }

    case "split":
    case "splitter":
    case "orb_split":
      player.playSplit(offsetSec);
      return true;

    case "alt_flip":
    case "alternator_flip":
    case "switch_flip":
    case "diverter":
      player.playAltFlip(offsetSec);
      return true;

    case "mana_gain":
    case "mana_bank":
    case "dynamo":
      player.playManaGain(offsetSec);
      return true;

    case "portal_warp":
    case "warp":
    case "teleport":
      player.playPortalWarp(offsetSec);
      return true;

    case "wrapper_echo": {
      const val = event.value ?? event.toValue ?? event.amount ?? 2;
      player.playWrapperEcho(val, offsetSec);
      return true;
    }

    case "shuttle_slide": {
      const val = event.toValue ?? event.value ?? event.amount ?? 4;
      player.playShuttleSlide(val, offsetSec);
      return true;
    }

    case "skim":
    case "skimmer":
    case "orb_skim":
      player.playSkim(offsetSec);
      return true;

    case "combine":
    case "combiner":
    case "fuse":
    case "merge": {
      const val = event.outputValue ?? event.value ?? event.toValue ?? event.amount ?? 2;
      player.playCombine(val, offsetSec);
      return true;
    }

    case "sync_release":
    case "sync_gate":
    case "latch_release":
      player.playSyncRelease(offsetSec);
      return true;

    case "accumulate_charge":
    case "capacitor_charge":
    case "accumulator_charge":
    case "charge":
      player.playAccumulateCharge(offsetSec);
      return true;

    case "accumulate_release":
    case "capacitor_release":
    case "accumulator_release":
    case "discharge":
    case "release": {
      const val = event.value ?? event.amount ?? event.toValue ?? 4;
      player.playAccumulateRelease(val, offsetSec);
      return true;
    }

    case "shield":
    case "shield_gain":
    case "gain_shield":
    case "barrier":
    case "block": {
      const val = event.value ?? event.amount ?? 3;
      player.playShield(val, offsetSec);
      return true;
    }

    case "damage":
    case "hit":
    case "attack":
    case "impact":
    case "deal_damage": {
      const hpLoss = event.hpLoss ?? event.damage ?? event.value ?? 0;
      const blocked = event.blocked ?? event.shieldBlocked ?? 0;
      const isPlayerHit =
        typeof event.isPlayerHit === "boolean"
          ? event.isPlayerHit
          : event.target === "player" || event.side === "player";
      player.playDamage(hpLoss, blocked, isPlayerHit, offsetSec);
      return true;
    }

    case "slow":
    case "chill":
    case "freeze":
    case "apply_slow": {
      const hit =
        typeof event.hit === "boolean"
          ? event.hit
          : typeof event.applied === "boolean"
            ? event.applied
            : true;
      player.playSlow(hit, offsetSec);
      return true;
    }

    case "siphon_tap":
    case "siphon": {
      const val = event.value ?? event.amount ?? 4;
      player.playSiphon(true, val, offsetSec);
      return true;
    }

    case "siphon_miss":
      player.playSiphon(false, 0, offsetSec);
      return true;

    case "beam_reflect":
    case "reflect":
      player.playReflect(offsetSec);
      return true;

    case "overheat":
    case "overload":
    case "short_circuit":
      player.playOverheat(offsetSec);
      return true;

    case "spill":
    case "spilled":
    case "orb_spill":
    case "orb_spilled":
    case "edge_spill":
      player.playSpill(offsetSec);
      return true;

    case "orb_blocked":
    case "blocked":
    case "frozen_sink":
      player.playBlocked(offsetSec);
      return true;

    case "clash":
    case "clashed":
    case "orb_clash":
    case "collide":
    case "cancel":
      player.playOrbClash(clashTotalOf(event), offsetSec);
      return true;

    case "script_event":
    case "enemy_shift":
    case "rival_shift":
    case "scripted_change":
      player.playEnemyShift(offsetSec);
      return true;

    case "victory":
    case "win":
    case "player_win":
      player.playVictory(offsetSec);
      return true;

    case "defeat":
    case "lose":
    case "loss":
    case "player_loss":
      player.playDefeat(offsetSec);
      return true;

    case "combat_end":
    case "battle_end": {
      const won = event.outcome === "victory" || event.winner === "player";
      if (won) {
        player.playVictory(offsetSec);
      } else {
        player.playDefeat(offsetSec);
      }
      return true;
    }

    default:
      return false;
  }
}
