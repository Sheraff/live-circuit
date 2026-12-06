import type { EncounterDefinition } from "../../../engine/types";
import type { CampaignArc } from "../arc1";
import { SLOW_FUSE } from "./l01_slow_fuse";
import { LOCKSTEP } from "./l02_lockstep";
import { ESCAPEMENT } from "./l03_escapement";
import { WORMHOLE } from "./l04_wormhole";
import { SWITCHBOARD } from "./l05_switchboard";
import { THE_CLOCKTOWER } from "./l06_the_clocktower";
import { SYMPATHY } from "./l07_sympathy";
import { MAINSPRING } from "./l08_mainspring";
import { SYNCHROMESH } from "./l09_synchromesh";
import { THE_CLOCKMAKER } from "./l10_the_clockmaker";

export {
  SLOW_FUSE,
  LOCKSTEP,
  ESCAPEMENT,
  WORMHOLE,
  SWITCHBOARD,
  THE_CLOCKTOWER,
  SYMPATHY,
  MAINSPRING,
  SYNCHROMESH,
  THE_CLOCKMAKER,
};

export const ARC3_ENCOUNTERS: readonly EncounterDefinition[] = [
  SLOW_FUSE,
  LOCKSTEP,
  ESCAPEMENT,
  WORMHOLE,
  SWITCHBOARD,
  THE_CLOCKTOWER,
  SYMPATHY,
  MAINSPRING,
  SYNCHROMESH,
  THE_CLOCKMAKER,
];

export const ARC3: CampaignArc = {
  id: "arc-3",
  index: 3,
  title: "Clockwork",
  subtitle: "Store, sync, warp & resonate",
  levels: ARC3_ENCOUNTERS,
};
