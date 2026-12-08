import type { EncounterDefinition } from "../../../engine/types";
import type { CampaignArc } from "../arc1";
import { ARC4_L01_COLD_FRONT } from "./l01_cold_front";
import { ARC4_L02_COLD_SNAP } from "./l02_cold_snap";
import { ARC4_L03_PICKPOCKET } from "./l03_pickpocket";
import { ARC4_L04_LOOKING_GLASS } from "./l04_looking_glass";
import { ARC4_L05_RETURN_FIRE } from "./l05_return_fire";
import { ARC4_L06_CROSSFIRE } from "./l06_crossfire";
import { ARC4_L07_STANDING_WAVE } from "./l07_standing_wave";
import { ARC4_L08_OVERFLOW_RELAY } from "./l08_overflow_relay";
import { ARC4_L08_FEEDBACK_LOOP } from "./l08_feedback_loop";
import { ARC4_L09_NO_MANS_LAND } from "./l09_no_mans_land";
import { ARC4_L10_THE_REFLECTION } from "./l10_the_reflection";

export {
  ARC4_L01_COLD_FRONT,
  ARC4_L02_COLD_SNAP,
  ARC4_L03_PICKPOCKET,
  ARC4_L04_LOOKING_GLASS,
  ARC4_L05_RETURN_FIRE,
  ARC4_L06_CROSSFIRE,
  ARC4_L07_STANDING_WAVE,
  ARC4_L08_OVERFLOW_RELAY,
  ARC4_L08_FEEDBACK_LOOP,
  ARC4_L09_NO_MANS_LAND,
  ARC4_L10_THE_REFLECTION,
};

export const ARC4_ENCOUNTERS: readonly EncounterDefinition[] = [
  ARC4_L01_COLD_FRONT,
  ARC4_L02_COLD_SNAP,
  ARC4_L03_PICKPOCKET,
  ARC4_L04_LOOKING_GLASS,
  ARC4_L05_RETURN_FIRE,
  ARC4_L06_CROSSFIRE,
  ARC4_L07_STANDING_WAVE,
  ARC4_L08_OVERFLOW_RELAY,
  ARC4_L08_FEEDBACK_LOOP,
  ARC4_L09_NO_MANS_LAND,
  ARC4_L10_THE_REFLECTION,
];

export const ARC4: CampaignArc = {
  id: "arc-4",
  index: 4,
  title: "Interference",
  subtitle: "Freeze, steal, reflect & react across the divider",
  levels: ARC4_ENCOUNTERS,
};
