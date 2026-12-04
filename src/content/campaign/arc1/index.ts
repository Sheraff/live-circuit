import type { EncounterDefinition } from "../../../engine/types";
import { FIRST_LIGHT } from "./l01_first_light";
import { ARC1_L02_RIGHT_TURN } from "./l02_right_turn";
import { LEFT_HAND } from "./l03_left_hand";
import { BRACE } from "./l04_brace";
import { LIVE_WIRE } from "./l05_live_wire";
import { TICK_TOCK } from "./l06_tick_tock";
import { OVERCHARGE } from "./l07_overcharge";
import { THE_SWITCHYARD } from "./l08_the_switchyard";
import { FORK } from "./l09_fork";
import { THE_FOREMAN } from "./l10_the_foreman";

export {
  FIRST_LIGHT,
  ARC1_L02_RIGHT_TURN as RIGHT_TURN,
  LEFT_HAND,
  BRACE,
  LIVE_WIRE,
  TICK_TOCK,
  OVERCHARGE,
  THE_SWITCHYARD,
  FORK,
  THE_FOREMAN,
};

export interface CampaignArc {
  id: string;
  index: number;
  title: string;
  subtitle: string;
  levels: readonly EncounterDefinition[];
}

export const ARC1_ENCOUNTERS: readonly EncounterDefinition[] = [
  FIRST_LIGHT,
  ARC1_L02_RIGHT_TURN,
  LEFT_HAND,
  BRACE,
  LIVE_WIRE,
  TICK_TOCK,
  OVERCHARGE,
  THE_SWITCHYARD,
  FORK,
  THE_FOREMAN,
];

export const ARC1: CampaignArc = {
  id: "arc-1",
  index: 1,
  title: "First Current",
  subtitle: "Flow, timing & defense",
  levels: ARC1_ENCOUNTERS,
};

export const CAMPAIGN_ARCS: readonly CampaignArc[] = [ARC1];
