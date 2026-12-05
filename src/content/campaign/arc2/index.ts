import type { EncounterDefinition } from "../../../engine/types";
import type { CampaignArc } from "../arc1";
import { ROLLING_START } from "./l01_rolling_start";
import { LONG_WAY_ROUND } from "./l02_long_way_round";
import { OFF_THE_TOP } from "./l03_off_the_top";
import { DOUBLE_TIME } from "./l04_double_time";
import { FLYWHEEL } from "./l05_flywheel";
import { FEEDBACK } from "./l06_feedback";
import { PIT_LANE } from "./l07_pit_lane";
import { GEAR_RATIO } from "./l08_gear_ratio";
import { THE_GOVERNOR } from "./l09_the_governor";

export {
  ROLLING_START,
  LONG_WAY_ROUND,
  OFF_THE_TOP,
  DOUBLE_TIME,
  FLYWHEEL,
  FEEDBACK,
  PIT_LANE,
  GEAR_RATIO,
  THE_GOVERNOR,
};

export const ARC2_ENCOUNTERS: readonly EncounterDefinition[] = [
  ROLLING_START,
  LONG_WAY_ROUND,
  OFF_THE_TOP,
  DOUBLE_TIME,
  FLYWHEEL,
  FEEDBACK,
  PIT_LANE,
  GEAR_RATIO,
  THE_GOVERNOR,
];

export const ARC2: CampaignArc = {
  id: "arc-2",
  index: 2,
  title: "Overdrive",
  subtitle: "Momentum, loops & feedback",
  levels: ARC2_ENCOUNTERS,
};
