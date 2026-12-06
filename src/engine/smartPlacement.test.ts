import { describe, expect, it } from "vitest";
import { LONG_WAY_ROUND } from "../content/campaign/arc2/l02_long_way_round";
import { PIECE_DEFS } from "../content/pieces";
import { getFootprint } from "./geometry";
import { createCombatState } from "./simulation";
import { suggestSmartPose } from "./smartPlacement";
import type { CombatState, EncounterDefinition, PiecePlacementSpec, Rotation } from "./types";

const DEFS = PIECE_DEFS;

function makeBoardState(
  pieces: PiecePlacementSpec[],
  options: { width?: number; height?: number; blockedCells?: Array<{ x: number; y: number }> } = {},
): CombatState {
  const encounter: EncounterDefinition = {
    id: "smart-placement-test",
    name: "Smart Placement Test",
    subtitle: "",
    difficulty: 0,
    description: "",
    boardWidth: options.width ?? 5,
    boardHeight: options.height ?? 5,
    playerMaxHp: 20,
    enemyMaxHp: 20,
    playerMaxMana: 10,
    playerBlockedCells: options.blockedCells,
    playerStarterPieces: pieces,
    playerTrayDefIds: [],
    enemyInitialPieces: [],
    scriptedEvents: [],
  };
  return createCombatState(encounter, DEFS);
}

function portsAt(defId: string, rotation: Rotation, flipped: boolean) {
  return getFootprint(DEFS[defId], 0, 0, rotation, flipped)[0].ports;
}

describe("suggestSmartPose", () => {
  describe("no-match and illegal placements stay unchanged", () => {
    it("returns current pose unchanged on an empty board", () => {
      const state = makeBoardState([]);
      expect(suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 2, true)).toEqual({
        rotation: 2,
        flipped: true,
        matched: false,
      });
    });

    it("returns current pose unchanged when existing pieces are not aligned on any cardinal ray", () => {
      const state = makeBoardState([{ instanceId: "p1", defId: "pulse_core", x: 0, y: 4, rotation: 0 }]);
      expect(suggestSmartPose(state, DEFS, "straight_pipe", 3, 1, 1, false)).toEqual({
        rotation: 1,
        flipped: false,
        matched: false,
      });
    });

    it("returns current pose unchanged for portless pieces like armor_block", () => {
      const state = makeBoardState([{ instanceId: "p1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }]);
      expect(suggestSmartPose(state, DEFS, "armor_block", 2, 2, 3, false)).toEqual({
        rotation: 3,
        flipped: false,
        matched: false,
      });
    });

    it("returns current pose unchanged when target cell is occupied or blocked", () => {
      const state = makeBoardState(
        [{ instanceId: "p1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }],
        { blockedCells: [{ x: 2, y: 2 }] },
      );
      expect(suggestSmartPose(state, DEFS, "rail_cannon", 2, 3, 2, false)).toEqual({
        rotation: 2,
        flipped: false,
        matched: false,
      });
      expect(suggestSmartPose(state, DEFS, "rail_cannon", 2, 2, 2, false)).toEqual({
        rotation: 2,
        flipped: false,
        matched: false,
      });
    });

    it("returns current pose unchanged for an unknown defId", () => {
      const state = makeBoardState([{ instanceId: "p1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }]);
      expect(suggestSmartPose(state, DEFS, "nonexistent_piece", 2, 2, 1, true)).toEqual({
        rotation: 1,
        flipped: true,
        matched: false,
      });
    });
  });

  describe("direct adjacent connections", () => {
    it("snaps a sink (rail_cannon / aegis_clamp) to face an adjacent emitter", () => {
      const stateNorth = makeBoardState([{ instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }]);
      expect(suggestSmartPose(stateNorth, DEFS, "rail_cannon", 2, 2, 2, false)).toEqual({
        rotation: 0,
        flipped: false,
        matched: true,
      });

      const stateEast = makeBoardState([{ instanceId: "c1", defId: "pulse_core", x: 1, y: 2, rotation: 1 }]);
      expect(suggestSmartPose(stateEast, DEFS, "rail_cannon", 2, 2, 0, false)).toEqual({
        rotation: 1,
        flipped: false,
        matched: true,
      });

      const stateWest = makeBoardState([{ instanceId: "c1", defId: "pulse_core", x: 3, y: 2, rotation: 3 }]);
      expect(suggestSmartPose(stateWest, DEFS, "aegis_clamp", 2, 2, 0, false)).toEqual({
        rotation: 3,
        flipped: false,
        matched: true,
      });
    });

    it("snaps a directed straight_pipe to match flow direction instead of clashing output-to-output", () => {
      const state = makeBoardState([{ instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }]);
      expect(suggestSmartPose(state, DEFS, "straight_pipe", 2, 2, 2, false)).toEqual({
        rotation: 0,
        flipped: false,
        matched: true,
      });
    });

    it("snaps a producer (pulse_core) to feed an adjacent sink", () => {
      const state = makeBoardState([{ instanceId: "s1", defId: "rail_cannon", x: 3, y: 2, rotation: 1 }]); // W input
      expect(suggestSmartPose(state, DEFS, "pulse_core", 2, 2, 0, false)).toEqual({
        rotation: 1,
        flipped: false,
        matched: true,
      });
    });

    it("snaps portal_in and portal_out to adjacent compatible ports", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 1, y: 2, rotation: 1 }, // E output
        { instanceId: "s1", defId: "rail_cannon", x: 3, y: 4, rotation: 2 }, // N input
      ]);
      expect(suggestSmartPose(state, DEFS, "portal_in", 2, 2, 0, false)).toEqual({
        rotation: 1,
        flipped: false,
        matched: true,
      });
      expect(suggestSmartPose(state, DEFS, "portal_out", 3, 3, 0, false)).toEqual({
        rotation: 2,
        flipped: false,
        matched: true,
      });
    });

    it("connects an elbow_pipe between South emitter and East sink (unflipped S→E)", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "s1", defId: "rail_cannon", x: 3, y: 2, rotation: 1 }, // W input
      ]);
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 2, true);
      expect(res.matched).toBe(true);
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "output",
        S: "input",
        W: "closed",
      });
    });

    it("auto-flips an elbow_pipe between South emitter and West sink (flipped S→W)", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "s1", defId: "rail_cannon", x: 1, y: 2, rotation: 3 }, // E input
      ]);
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 0, false);
      expect(res.matched).toBe(true);
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "closed",
        S: "input",
        W: "output",
      });
    });
  });

  describe("minimal-transformation tie-breaking", () => {
    it("Long Way Round: snaps default elbow_pipe at (1,1) below rail_cannon to rot 3 (1 rot beats 1 rot + 1 flip) and at (0,1) to N→E", () => {
      const state = createCombatState(LONG_WAY_ROUND, DEFS);

      // At (1,1) directly south of rail_cannon (1,0):
      // E→N (rot 3, false) = 1 CCW rot (total 1, flips 0) vs W→N (rot 1, true) = 1 flip + 1 rot (total 2, flips 1).
      const belowCannon = suggestSmartPose(state, DEFS, "elbow_pipe", 1, 1, 0, false);
      expect(belowCannon).toEqual({ rotation: 3, flipped: false, matched: true });
      expect(portsAt("elbow_pipe", belowCannon.rotation, belowCannon.flipped)).toEqual({
        N: "output",
        E: "input",
        S: "closed",
        W: "closed",
      });

      // At (0,1) directly south of pulse_core (0,0): N→W points off the left edge, so N→E (rot 2, true) uniquely wins.
      const belowCore = suggestSmartPose(state, DEFS, "elbow_pipe", 0, 1, 0, false);
      expect(belowCore).toEqual({ rotation: 2, flipped: true, matched: true });
      expect(portsAt("elbow_pipe", belowCore.rotation, belowCore.flipped)).toEqual({
        N: "input",
        E: "output",
        S: "closed",
        W: "closed",
      });
    });

    it("keeps an already-optimal pose at 0 transformations without jitter", () => {
      const state = makeBoardState([{ instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }]);
      // Both S→E (rot 0, false) and S→W (rot 0, true) tie on score; whichever we already hold stays put.
      expect(suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 0, false)).toEqual({
        rotation: 0,
        flipped: false,
        matched: true,
      });
      expect(suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 0, true)).toEqual({
        rotation: 0,
        flipped: true,
        matched: true,
      });
    });

    it("prefers 1 rotation (total 1, flips 0) over 1 rotation + 1 flip (total 2, flips 1)", () => {
      const state = makeBoardState([{ instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }]);
      // Carrying elbow_pipe at rot 1, false (W→S):
      // S→E (rot 0, false) takes 1 CCW rotation; S→W (rot 0, true) takes 1 flip + 1 rotation.
      expect(suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 1, false)).toEqual({
        rotation: 0,
        flipped: false,
        matched: true,
      });
    });

    it("prefers 1 flip (total 1, flips 1) over 2 rotations (total 2, flips 0)", () => {
      const state = makeBoardState([{ instanceId: "s1", defId: "rail_cannon", x: 3, y: 2, rotation: 1 }]); // W input
      // Carrying elbow_pipe at rot 2, false (N→W):
      // N→E (rot 2, true) = 1 flip (total 1); S→E (rot 0, false) = 2 rotations (total 2).
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 2, false);
      expect(res).toEqual({ rotation: 2, flipped: true, matched: true });
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "input",
        E: "output",
        S: "closed",
        W: "closed",
      });
    });

    it("prefers 1 rotation (total 1, flips 0) over 1 flip (total 1, flips 1) on a combiner tie", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "c2", defId: "pulse_core", x: 1, y: 2, rotation: 1 }, // E output
      ]);
      // Carrying default combiner (rot 0, false: S+E→N):
      // S+W→E (rot 1, false) = 1 CW rot, 0 flips vs S+W→N (rot 0, true) = 0 rots, 1 flip.
      const res = suggestSmartPose(state, DEFS, "combiner", 2, 2, 0, false);
      expect(res).toEqual({ rotation: 1, flipped: false, matched: true });
      expect(portsAt("combiner", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "output",
        S: "input",
        W: "input",
      });
    });

    it("deterministically prefers CW over CCW when two tied poses both cost 1 rotation and 0 flips", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "c2", defId: "pulse_core", x: 2, y: 1, rotation: 2 }, // S output
      ]);
      // Carrying straight_pipe at rot 1, false (W→E):
      // rot 2 (N→S, +1 CW) and rot 0 (S→N, +3 CCW) tie on score and cost (total 1, flips 0) → CW wins.
      expect(suggestSmartPose(state, DEFS, "straight_pipe", 2, 2, 1, false)).toEqual({
        rotation: 2,
        flipped: false,
        matched: true,
      });
    });

    it("uses minimum transform cost across equivalent poses while returning a clean unflipped pose for symmetric pieces", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 3, y: 2, rotation: 3 }, // W output → needs E input
        { instanceId: "c2", defId: "pulse_core", x: 2, y: 1, rotation: 2 }, // S output → needs N input
      ]);
      // Carrying rail_cannon at rot 1, false (W input):
      // N input (rot 2, false) = 1 CW rot (total 1, flips 0);
      // E input ({(3,false), (3,true)}) = 1 flip via (3,true) (total 1, flips 1).
      // 1 rotation beats 1 flip → rot 2, false wins.
      expect(suggestSmartPose(state, DEFS, "rail_cannon", 2, 2, 1, false)).toEqual({
        rotation: 2,
        flipped: false,
        matched: true,
      });
    });
  });

  describe("board edges, pylons, and walls disambiguate poses", () => {
    it("aims an elbow_pipe inward from the left board edge instead of pointing off-board", () => {
      const state = makeBoardState([{ instanceId: "c1", defId: "pulse_core", x: 0, y: 3, rotation: 0 }]);
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 0, 2, 2, true);
      expect(res.matched).toBe(true);
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "output",
        S: "input",
        W: "closed",
      });
    });

    it("aims an elbow_pipe away from an adjacent blocked pylon", () => {
      const state = makeBoardState(
        [{ instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }],
        { blockedCells: [{ x: 1, y: 2 }] },
      );
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 1, false);
      expect(res.matched).toBe(true);
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "output",
        S: "input",
        W: "closed",
      });
    });

    it("auto-flips an elbow_pipe away from an adjacent solid armor_block wall", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 },
        { instanceId: "w1", defId: "armor_block", x: 3, y: 2, rotation: 0 },
      ]);
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 0, false);
      expect(res.matched).toBe(true);
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "closed",
        S: "input",
        W: "output",
      });
    });
  });

  describe("conflict avoidance tries another rotation or flip", () => {
    it("flips an elbow_pipe to S→W to avoid a direct output-to-output clash on the East", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "c2", defId: "pulse_core", x: 3, y: 2, rotation: 3 }, // W output
        { instanceId: "w1", defId: "armor_block", x: 2, y: 1, rotation: 0 }, // blocks E→N
      ]);
      // S→E clashes with (3,2) W output; E→N points into armor wall; S→W is conflict-free!
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 0, false);
      expect(res.matched).toBe(true);
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "closed",
        S: "input",
        W: "output",
      });
    });

    it("flips an elbow_pipe to avoid a line-of-sight output-to-output clash at distance 2", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // d=1 S (N output)
        { instanceId: "c2", defId: "pulse_core", x: 4, y: 2, rotation: 3 }, // d=2 E (W output)
      ]);
      // S→E matches (2,3) at d=1 but clashes with (4,2) at d=2; S→W has 0 conflicts.
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 0, false);
      expect(res.matched).toBe(true);
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "closed",
        S: "input",
        W: "output",
      });
    });

    it("rotates a straight_pipe sideways to avoid vertical output-to-output clashes", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "c2", defId: "pulse_core", x: 2, y: 1, rotation: 2 }, // S output
        { instanceId: "s1", defId: "rail_cannon", x: 3, y: 2, rotation: 1 }, // W input
      ]);
      // rot 0 / rot 2 have directSameKindConflicts = 1; rot 1 (W→E) connects (3,2) with 0 conflicts.
      expect(suggestSmartPose(state, DEFS, "straight_pipe", 2, 2, 0, false)).toEqual({
        rotation: 1,
        flipped: false,
        matched: true,
      });
    });
  });

  describe("closest-first ray matching", () => {
    it("prefers the closer aligned emitter (d=2 over d=3)", () => {
      const state = makeBoardState([
        { instanceId: "far", defId: "pulse_core", x: 2, y: 4, rotation: 0 }, // d=3 S
        { instanceId: "near", defId: "pulse_core", x: 4, y: 1, rotation: 3 }, // d=2 E
      ]);
      expect(suggestSmartPose(state, DEFS, "rail_cannon", 2, 1, 0, false)).toEqual({
        rotation: 3,
        flipped: false,
        matched: true,
      });
    });

    it("prefers a direct d=1 connection over a distant d=2 alignment", () => {
      const state = makeBoardState([
        { instanceId: "adj", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // d=1 S
        { instanceId: "ray", defId: "pulse_core", x: 4, y: 2, rotation: 3 }, // d=2 E
      ]);
      expect(suggestSmartPose(state, DEFS, "rail_cannon", 2, 2, 2, false)).toEqual({
        rotation: 0,
        flipped: false,
        matched: true,
      });
    });

    it("turns an elbow_pipe toward a distant aligned sink to break a direct-match tie", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // d=1 S (N output)
        { instanceId: "s1", defId: "rail_cannon", x: 4, y: 2, rotation: 1 }, // d=2 E (W input)
      ]);
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 2, 2, 2, true);
      expect(res.matched).toBe(true);
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "output",
        S: "input",
        W: "closed",
      });
    });

    it("stops line-of-sight rays at blocked pylons and intervening pieces", () => {
      const state = makeBoardState(
        [
          { instanceId: "blocked_core", defId: "pulse_core", x: 2, y: 4, rotation: 0 },
          { instanceId: "clear_core", defId: "pulse_core", x: 4, y: 1, rotation: 3 },
        ],
        { blockedCells: [{ x: 2, y: 3 }] },
      );
      // Ray South from (2,1) hits blocked cell (2,3) before reaching (2,4); only (4,1) is visible.
      expect(suggestSmartPose(state, DEFS, "rail_cannon", 2, 1, 0, false)).toEqual({
        rotation: 3,
        flipped: false,
        matched: true,
      });
    });
  });

  describe("asymmetric pieces requiring flip and crossover", () => {
    it("auto-flips combiner (S+E→N → S+W→N) to connect South, West, and North", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "c2", defId: "pulse_core", x: 1, y: 2, rotation: 1 }, // E output
        { instanceId: "s1", defId: "rail_cannon", x: 2, y: 1, rotation: 0 }, // S input
      ]);
      const res = suggestSmartPose(state, DEFS, "combiner", 2, 2, 0, false);
      expect(res.matched).toBe(true);
      expect(res.flipped).toBe(true);
      expect(portsAt("combiner", res.rotation, res.flipped)).toEqual({
        N: "output",
        E: "closed",
        S: "input",
        W: "input",
      });
    });

    it("auto-flips capacitor (S+W→N → S+E→N) to connect South, East, and North", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "c2", defId: "pulse_core", x: 3, y: 2, rotation: 3 }, // W output
        { instanceId: "s1", defId: "rail_cannon", x: 2, y: 1, rotation: 0 }, // S input
      ]);
      const res = suggestSmartPose(state, DEFS, "capacitor", 2, 2, 0, false);
      expect(res.matched).toBe(true);
      expect(res.flipped).toBe(true);
      expect(portsAt("capacitor", res.rotation, res.flipped)).toEqual({
        N: "output",
        E: "input",
        S: "input",
        W: "closed",
      });
    });

    it("auto-flips alternator_gate (S→N,E → S→N,W) to feed a West sink from a South emitter", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "s1", defId: "rail_cannon", x: 1, y: 2, rotation: 3 }, // E input
      ]);
      const res = suggestSmartPose(state, DEFS, "alternator_gate", 2, 2, 0, false);
      expect(res.matched).toBe(true);
      expect(portsAt("alternator_gate", res.rotation, res.flipped)).toEqual({
        N: "output",
        E: "closed",
        S: "input",
        W: "output",
      });
    });

    it("rotates crossover_bridge cleanly without tying against its lane-swapped mirror", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 2, y: 3, rotation: 0 }, // N output
        { instanceId: "c2", defId: "pulse_core", x: 3, y: 2, rotation: 3 }, // W output
      ]);
      const res = suggestSmartPose(state, DEFS, "crossover_bridge", 2, 2, 0, false);
      expect(res).toEqual({ rotation: 3, flipped: false, matched: true });
      expect(portsAt("crossover_bridge", res.rotation, res.flipped)).toEqual({
        N: "output",
        E: "input",
        S: "input",
        W: "output",
      });
    });
  });

  describe("multi-cell pieces", () => {
    it("rotates and flips fuse_cannon on the top row to stay in bounds and avoid off-board ports", () => {
      const state = makeBoardState([{ instanceId: "c1", defId: "pulse_core", x: 1, y: 0, rotation: 1 }]); // E output
      const res = suggestSmartPose(state, DEFS, "fuse_cannon", 2, 0, 0, false);
      expect(res).toEqual({ rotation: 1, flipped: true, matched: true });
    });

    it("rotates resonator to align both wings with East-facing cores", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 1, y: 1, rotation: 1 }, // E output
        { instanceId: "c2", defId: "pulse_core", x: 1, y: 3, rotation: 1 }, // E output
      ]);
      const res = suggestSmartPose(state, DEFS, "resonator", 2, 2, 0, false);
      expect(res).toEqual({ rotation: 1, flipped: false, matched: true });
    });

    it("auto-flips sync_gate so both parallel cells connect to adjacent cores", () => {
      const state = makeBoardState([
        { instanceId: "c1", defId: "pulse_core", x: 1, y: 3, rotation: 0 },
        { instanceId: "c2", defId: "pulse_core", x: 2, y: 3, rotation: 0 },
      ]);
      const res = suggestSmartPose(state, DEFS, "sync_gate", 2, 2, 0, false);
      expect(res).toEqual({ rotation: 0, flipped: true, matched: true });
    });

    it("rotates echo_frame to wrap an existing rotated doubler and never matches its own opposite cap", () => {
      const empty = makeBoardState([]);
      expect(suggestSmartPose(empty, DEFS, "echo_frame", 2, 3, 0, false)).toEqual({
        rotation: 0,
        flipped: false,
        matched: false,
      });

      const withDoubler = makeBoardState([{ instanceId: "d1", defId: "doubler", x: 2, y: 2, rotation: 1 }]); // W→E
      const res = suggestSmartPose(withDoubler, DEFS, "echo_frame", 1, 2, 0, false);
      expect(res).toEqual({ rotation: 1, flipped: false, matched: true });
    });
  });

  describe("excludeInstanceId when moving an existing board piece", () => {
    it("ignores the dragged piece's own previous footprint", () => {
      const state = makeBoardState([{ instanceId: "p1", defId: "straight_pipe", x: 2, y: 2, rotation: 0 }]);
      // Without excluding p1, (2,1) would see p1's N output; with excludeInstanceId="p1", board is empty.
      expect(suggestSmartPose(state, DEFS, "straight_pipe", 2, 1, 2, false, "p1")).toEqual({
        rotation: 2,
        flipped: false,
        matched: false,
      });
    });

    it("matches real neighbors while ignoring the moved piece's old location", () => {
      const state = makeBoardState([
        { instanceId: "moved", defId: "elbow_pipe", x: 2, y: 2, rotation: 2 },
        { instanceId: "c1", defId: "pulse_core", x: 3, y: 3, rotation: 0 }, // N output
        { instanceId: "s1", defId: "rail_cannon", x: 4, y: 2, rotation: 1 }, // W input
      ]);
      const res = suggestSmartPose(state, DEFS, "elbow_pipe", 3, 2, 2, false, "moved");
      expect(res.matched).toBe(true);
      expect(portsAt("elbow_pipe", res.rotation, res.flipped)).toEqual({
        N: "closed",
        E: "output",
        S: "input",
        W: "closed",
      });
    });
  });
});
