import type { EncounterDefinition } from "../../../engine/types";
import type { CampaignArc } from "../arc1";
import { ROLLING_START } from "./l01_rolling_start";
import { LONG_WAY_ROUND } from "./l02_long_way_round";
import { OFF_THE_TOP } from "./l03_off_the_top";
import { HEAD_SWAP } from "./l04_head_swap";
import { PING_PONG } from "./l05_ping_pong";
import { ENCORE } from "./l06_encore";
import { PIT_LANE } from "./l07_pit_lane";
import { FLYWHEEL } from "./l08_flywheel";
import { REDLINE } from "./l09_redline";
import { THE_GOVERNOR } from "./l10_the_governor";

export {
  ROLLING_START,
  LONG_WAY_ROUND,
  OFF_THE_TOP,
  HEAD_SWAP,
  PING_PONG,
  ENCORE,
  PIT_LANE,
  FLYWHEEL,
  REDLINE,
  THE_GOVERNOR,
};

export const ARC2_ENCOUNTERS: readonly EncounterDefinition[] = [
  ROLLING_START,
  LONG_WAY_ROUND,
  OFF_THE_TOP,
  HEAD_SWAP,
  PING_PONG,
  ENCORE,
  PIT_LANE,
  FLYWHEEL,
  REDLINE,
  THE_GOVERNOR,
];

export const ARC2: CampaignArc = {
  id: "arc-2",
  index: 2,
  title: "Overdrive",
  subtitle: "Momentum, shuttles & flywheels",
  levels: ARC2_ENCOUNTERS,
};
