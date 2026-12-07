import { describe, expect, it } from "vitest";
import { PIECE_DEFS } from "../../content/pieces";
import { cellKey } from "../../engine/geometry";
import { createCombatState, getBoardCellMap, stepTick } from "../../engine/simulation";
import type { CombatState, EncounterDefinition, PiecePlacementSpec, TickResult } from "../../engine/types";
import { boardSvgHeight, cellCenter } from "../svgHelpers";
import type { TickAnimationState } from "../uiTypes";
import { computeNewlyFrozenHitTime, computeOrbOccupiedCells, computeMomentumTickMeta } from "./pcbBoardCompute";
import { computeCausalBeamsFx, computePhaseCalloutsAndBursts } from "./pcbFxCompute";
import { computeRenderOrbs } from "./pcbOrbs";

function makeEncounterState(
  player: PiecePlacementSpec[],
  enemy: PiecePlacementSpec[],
): CombatState {
  const encounter: EncounterDefinition = {
    id: "reflected-beam-timing-test",
    name: "Reflected Beam Timing Test",
    subtitle: "",
    difficulty: 1,
    description: "",
    boardWidth: 5,
    boardHeight: 5,
    playerMaxHp: 100,
    enemyMaxHp: 100,
    playerMaxMana: 3,
    playerStarterPieces: player,
    playerTrayDefIds: [],
    enemyInitialPieces: enemy,
    scriptedEvents: [],
  };
  return createCombatState(encounter, PIECE_DEFS);
}

function makeOffenseAnim(
  prevState: CombatState,
  tick: TickResult,
  phaseProgress: number,
  offenseMs: number,
): TickAnimationState {
  return {
    tickId: 1,
    prevState,
    nextState: tick.nextState,
    events: tick.events,
    delta: tick.delta,
    progress: phaseProgress,
    phase: "offense_player",
    phaseProgress,
    staggered: true,
    phaseWindows: {
      offense_player: { start: 0, end: 1 },
    },
    durationMs: offenseMs,
  };
}

function renderOrbsAt(anim: TickAnimationState, side: "player" | "enemy") {
  const map = getBoardCellMap(anim.nextState[side].board, PIECE_DEFS);
  return computeRenderOrbs({
    anim,
    hiddenInstanceId: null,
    side,
    pieceDefs: PIECE_DEFS,
    cellMap: map,
    cellForecasts: { orbHeadings: new Map(), orbHeadingsById: new Map() },
    cellDimOpacity: () => 1,
    momentumTickMeta: () => computeMomentumTickMeta(anim, side, PIECE_DEFS),
    shiftTouchedCellKeys: () => new Set(),
    shiftSpotlightDim: () => 1,
  });
}

describe("reflected beam sequential timing", () => {
  const vbHeight = boardSvgHeight(5);

  it("sequences reflected Siphon Tap cleanly across 3 beats (inbound -> bounce -> orb pull)", () => {
    // Player fires Siphon in col 2 (trigger orb enters from (2,3) -> (2,2)), also has a victim orb
    // resting on (2,0) (a straight pipe whose orb enters from (2,1) -> (2,0), wait: keep it resting on a capacitor or closed pipe!)
    // Actually an orb on a pipe with blocked/unconnected exit or a straight pipe moving into (2,0) rests on (2,0) after flow!
    const prev = makeEncounterState(
      [
        // Victim orb moves from (2,1) -> (2,0) during flow, resting at (2,0) when offense fires!
        { instanceId: "p-vic-src", defId: "straight_pipe", x: 2, y: 1, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 7 }] },
        { instanceId: "p-vic-dst", defId: "elbow_pipe", x: 2, y: 0, rotation: 0 },
        // Trigger orb moves from (2,4) -> (2,3) into Siphon sink
        { instanceId: "p-trig", defId: "straight_pipe", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "p-siphon", defId: "siphon", x: 2, y: 3, rotation: 0 },
      ],
      [
        // Enemy Reflector in col 2 reflects the Siphon back onto Player's resting orb at (2,0)
        { instanceId: "e-refl", defId: "reflector", x: 2, y: 4, rotation: 0 },
      ],
    );

    const tick = stepTick(prev, PIECE_DEFS);
    const reflectEv = tick.events.find((e) => e.type === "beam_reflect" && e.beamKind === "siphon");
    const tapEv = tick.events.find((e) => e.type === "siphon_tap" && e.reflected);
    expect(reflectEv).toBeDefined();
    expect(tapEv).toBeDefined();
    if (!tapEv || tapEv.type !== "siphon_tap") throw new Error("Expected reflected siphon_tap");

    const victimKey = cellKey(tapEv.targetX, tapEv.targetY);
    const receiverKey = cellKey(tapEv.receiverX, tapEv.receiverY);
    const victimCenter = cellCenter(tapEv.targetX, tapEv.targetY);
    const receiverCenter = cellCenter(tapEv.receiverX, tapEv.receiverY);

    // Beat 1 (t = 0.28): Inbound hits Reflector + mirror flashes; NO bounced beam yet; victim orb calm!
    const animB1 = makeOffenseAnim(prev, tick, 0.28, 720);
    const playerBeamsB1 = computeCausalBeamsFx(animB1, "player", vbHeight);
    const enemyBeamsB1 = computeCausalBeamsFx(animB1, "enemy", vbHeight);
    expect(playerBeamsB1.some((b) => b.kind === "siphon_out")).toBe(true);
    expect(playerBeamsB1.some((b) => b.kind === "siphon_in" && b.reflected)).toBe(false);
    expect(enemyBeamsB1.some((b) => b.kind === "siphon_in")).toBe(true);
    expect(enemyBeamsB1.some((b) => b.kind === "reflect_flash")).toBe(true);
    expect(enemyBeamsB1.some((b) => b.kind === "siphon_out" && b.reflected)).toBe(false);

    const playerOrbsB1 = renderOrbsAt(animB1, "player");
    const enemyOrbsB1 = renderOrbsAt(animB1, "enemy");
    expect(playerOrbsB1.some((o) => o.cellKeyStr === victimKey && o.y === victimCenter.y)).toBe(true);
    expect(enemyOrbsB1.some((o) => o.cellKeyStr === receiverKey)).toBe(false);
    expect(computeOrbOccupiedCells(animB1, "player", getBoardCellMap(tick.nextState.player.board, PIECE_DEFS), null).has(victimKey)).toBe(true);

    // Beat 2 (t = 0.62): Reflected bounce locks onto victim; victim orb STILL seated calmly until t >= 0.66!
    const animB2 = makeOffenseAnim(prev, tick, 0.62, 720);
    const playerBeamsB2 = computeCausalBeamsFx(animB2, "player", vbHeight);
    const enemyBeamsB2 = computeCausalBeamsFx(animB2, "enemy", vbHeight);
    expect(enemyBeamsB2.some((b) => b.kind === "siphon_out" && b.reflected)).toBe(true);
    const bounceIn = playerBeamsB2.find((b) => b.kind === "siphon_in" && b.reflected);
    expect(bounceIn).toBeDefined();
    expect(bounceIn!.flareT).toBeGreaterThan(0);
    expect(renderOrbsAt(animB2, "player").some((o) => o.cellKeyStr === victimKey && o.y === victimCenter.y)).toBe(true);
    expect(renderOrbsAt(animB2, "enemy").some((o) => o.cellKeyStr === receiverKey)).toBe(false);

    // Beat 3a (t = 0.72): Victim orb has lifted off & is travelling up attacker column toward top edge (y < victimCenter.y)
    const animB3Lift = makeOffenseAnim(prev, tick, 0.72, 720);
    expect(computeOrbOccupiedCells(animB3Lift, "player", getBoardCellMap(tick.nextState.player.board, PIECE_DEFS), null).has(victimKey)).toBe(false);
    const liftedOrb = renderOrbsAt(animB3Lift, "player").find((o) => o.key.startsWith("sph-vic-pull-"));
    expect(liftedOrb).toBeDefined();
    expect(liftedOrb!.y).toBeLessThan(victimCenter.y);

    // Beat 3b (t = 0.92): Receiver orb glides down enemy column from bottom edge (vbHeight) toward Reflector
    const animB3Glide = makeOffenseAnim(prev, tick, 0.92, 720);
    const glidingOrb = renderOrbsAt(animB3Glide, "enemy").find((o) => o.key.startsWith("sph-rcv-in-"));
    expect(glidingOrb).toBeDefined();
    expect(glidingOrb!.y).toBeGreaterThan(receiverCenter.y);
    expect(computeOrbOccupiedCells(animB3Glide, "enemy", getBoardCellMap(tick.nextState.enemy.board, PIECE_DEFS), null).has(receiverKey)).toBe(false);

    // Beat 3c (t = 0.98): Receiver orb settled squarely on Reflector!
    const animB3Settle = makeOffenseAnim(prev, tick, 0.98, 720);
    const settledOrb = renderOrbsAt(animB3Settle, "enemy").find((o) => o.key.startsWith("sph-rcv-settle-"));
    expect(settledOrb).toBeDefined();
    expect(settledOrb!.y).toBe(receiverCenter.y);
    expect(computeOrbOccupiedCells(animB3Settle, "enemy", getBoardCellMap(tick.nextState.enemy.board, PIECE_DEFS), null).has(receiverKey)).toBe(true);

    // Callout delays match 3-beat progression on a 720ms offense window
    const enemyCallouts = computePhaseCalloutsAndBursts({
      anim: animB1,
      side: "enemy",
      pieceDefs: PIECE_DEFS,
      width: 500,
      barrierY: vbHeight - 10,
    }).batch;
    const playerCallouts = computePhaseCalloutsAndBursts({
      anim: animB1,
      side: "player",
      pieceDefs: PIECE_DEFS,
      width: 500,
      barrierY: 10,
    }).batch;
    const mirrorDelay = enemyCallouts.find((c) => c.text === "⇄")?.delayMs ?? 0;
    const stealDelay = playerCallouts.find((c) => c.text.startsWith("⤒−"))?.delayMs ?? 0;
    const landDelay = enemyCallouts.find((c) => c.text.startsWith("⤒+"))?.delayMs ?? 0;
    expect(mirrorDelay).toBeGreaterThan(150);
    expect(stealDelay).toBeGreaterThan(mirrorDelay + 150);
    expect(landDelay).toBeGreaterThan(stealDelay + 150);
  });

  it("sequences reflected Siphon Miss cleanly into 2 beats ([0.00, 0.42] -> [0.42, 1.00])", () => {
    const prev = makeEncounterState(
      [
        { instanceId: "p-armor", defId: "armor_block", x: 2, y: 0, rotation: 0 },
        { instanceId: "p-trig", defId: "straight_pipe", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "p-siphon", defId: "siphon", x: 2, y: 3, rotation: 0 },
      ],
      [
        { instanceId: "e-refl", defId: "reflector", x: 2, y: 4, rotation: 0 },
      ],
    );

    const tick = stepTick(prev, PIECE_DEFS);
    expect(tick.events.some((e) => e.type === "siphon_miss" && e.reflected)).toBe(true);

    // Beat 1 (t = 0.36): mirror flashes, bounce NOT started yet!
    const animB1 = makeOffenseAnim(prev, tick, 0.36, 720);
    expect(computeCausalBeamsFx(animB1, "enemy", vbHeight).some((b) => b.kind === "reflect_flash")).toBe(true);
    expect(computeCausalBeamsFx(animB1, "enemy", vbHeight).some((b) => b.kind === "siphon_out" && b.reflected)).toBe(false);
    expect(computeCausalBeamsFx(animB1, "player", vbHeight).some((b) => b.kind === "siphon_in" && b.reflected)).toBe(false);

    // Beat 2 (t = 0.46 -> defender bounce starts; t = 0.75 -> attacker bounce hits Armor)
    const animB2Start = makeOffenseAnim(prev, tick, 0.46, 720);
    expect(computeCausalBeamsFx(animB2Start, "enemy", vbHeight).some((b) => b.kind === "siphon_out" && b.reflected)).toBe(true);

    const animB2Hit = makeOffenseAnim(prev, tick, 0.75, 720);
    const bounceMiss = computeCausalBeamsFx(animB2Hit, "player", vbHeight).find((b) => b.kind === "siphon_in" && b.reflected);
    expect(bounceMiss).toBeDefined();
    expect(bounceMiss!.stoppedByArmor).toBe(true);
  });

  it("sequences reflected Cryo into 2 beats and delays attacker tile freeze until after bounce (t >= 0.46 + travel)", () => {
    const prev = makeEncounterState(
      [
        { instanceId: "p-front", defId: "straight_pipe", x: 2, y: 0, rotation: 0 },
        { instanceId: "p-trig", defId: "straight_pipe", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
        { instanceId: "p-cryo", defId: "cryo_rail", x: 2, y: 3, rotation: 0 },
      ],
      [
        // Enemy has a front pipe in front of the Reflector so Beat 1 freezes it before hitting mirror!
        { instanceId: "e-front", defId: "straight_pipe", x: 2, y: 4, rotation: 0 },
        { instanceId: "e-refl", defId: "reflector", x: 2, y: 3, rotation: 0 },
      ],
    );

    const tick = stepTick(prev, PIECE_DEFS);
    expect(tick.events.some((e) => e.type === "beam_reflect" && e.beamKind === "cryo")).toBe(true);
    expect(tick.events.some((e) => e.type === "slow_hit" && !e.reflected && e.targetSide === "enemy")).toBe(true);
    expect(tick.events.some((e) => e.type === "slow_hit" && e.reflected && e.targetSide === "player")).toBe(true);

    const animB1 = makeOffenseAnim(prev, tick, 0.4, 560);
    // Beat 1 (t = 0.40): Mirror flashes; bounced Cryo has NOT started yet!
    expect(computeCausalBeamsFx(animB1, "enemy", vbHeight).some((b) => b.kind === "reflect_flash" && b.beamKind === "cryo")).toBe(true);
    expect(computeCausalBeamsFx(animB1, "enemy", vbHeight).some((b) => b.kind === "cryo_out" && b.reflected)).toBe(false);
    expect(computeCausalBeamsFx(animB1, "player", vbHeight).some((b) => b.kind === "cryo_in" && b.reflected)).toBe(false);

    // Freeze hit times: enemy front tile freezes in Beat 1 (< 0.46), attacker tile freezes AFTER bounce (>= 0.62)!
    const enemyFreezeMap = computeNewlyFrozenHitTime(animB1, "enemy", vbHeight);
    const playerFreezeMap = computeNewlyFrozenHitTime(animB1, "player", vbHeight);
    const enemyFrontFreeze = enemyFreezeMap.get(cellKey(2, 4));
    const playerFrontFreeze = playerFreezeMap.get(cellKey(2, 0));
    expect(enemyFrontFreeze).toBeDefined();
    expect(enemyFrontFreeze!.hitAt).toBeLessThan(0.46);
    expect(playerFrontFreeze).toBeDefined();
    expect(playerFrontFreeze!.hitAt).toBeGreaterThanOrEqual(0.62);

    // Beat 2 (t = 0.50 -> defender bounces back; t = 0.76 -> attacker tile hit & flaring)
    const animB2Bounce = makeOffenseAnim(prev, tick, 0.5, 560);
    expect(computeCausalBeamsFx(animB2Bounce, "enemy", vbHeight).some((b) => b.kind === "cryo_out" && b.reflected)).toBe(true);

    const animB2Hit = makeOffenseAnim(prev, tick, 0.76, 560);
    const playerBounceCryo = computeCausalBeamsFx(animB2Hit, "player", vbHeight).find((b) => b.kind === "cryo_in" && b.reflected);
    expect(playerBounceCryo).toBeDefined();
    expect(playerBounceCryo!.targets?.some((tgt) => tgt.flareT > 0)).toBe(true);
  });

  it("keeps normal (non-reflected) Siphon cleanly 2-step ([0.00, 0.50] lock-on -> [0.50, 1.00] pull home)", () => {
    const prev = makeEncounterState(
      [
        { instanceId: "p-trig", defId: "straight_pipe", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
        { instanceId: "p-siphon", defId: "siphon", x: 2, y: 3, rotation: 0 },
      ],
      [
        { instanceId: "e-vic-src", defId: "straight_pipe", x: 2, y: 3, rotation: 2, initialOrbs: [{ cellIndex: 0, value: 5 }] },
        { instanceId: "e-vic-dst", defId: "elbow_pipe", x: 2, y: 4, rotation: 2 },
      ],
    );

    const tick = stepTick(prev, PIECE_DEFS);
    const tapEv = tick.events.find((e) => e.type === "siphon_tap" && !e.reflected);
    expect(tapEv).toBeDefined();
    if (!tapEv || tapEv.type !== "siphon_tap") throw new Error("Expected direct siphon_tap");

    const victimKey = cellKey(tapEv.targetX, tapEv.targetY);
    const receiverKey = cellKey(tapEv.receiverX, tapEv.receiverY);
    const victimCenter = cellCenter(tapEv.targetX, tapEv.targetY);
    const receiverCenter = cellCenter(tapEv.receiverX, tapEv.receiverY);

    // Beat 1 (t = 0.46): lock-on flare active, victim orb STILL seated on enemy tile; stolen orb NOT yet on Siphon!
    const animB1 = makeOffenseAnim(prev, tick, 0.46, 440);
    const enemyInB1 = computeCausalBeamsFx(animB1, "enemy", vbHeight).find((b) => b.kind === "siphon_in");
    expect(enemyInB1).toBeDefined();
    expect(enemyInB1!.flareT).toBeGreaterThan(0);
    expect(renderOrbsAt(animB1, "enemy").some((o) => o.cellKeyStr === victimKey && o.y === victimCenter.y)).toBe(true);
    expect(
      renderOrbsAt(animB1, "player").some(
        (o) => o.cellKeyStr === receiverKey && !o.key.startsWith("off-dive-"),
      ),
    ).toBe(false);

    // Beat 2a (t = 0.58): victim orb lifted off and moving toward enemy bottom edge (vbHeight)
    const animB2Lift = makeOffenseAnim(prev, tick, 0.58, 440);
    const pulled = renderOrbsAt(animB2Lift, "enemy").find((o) => o.key.startsWith("sph-vic-pull-"));
    expect(pulled).toBeDefined();
    expect(pulled!.y).toBeGreaterThan(victimCenter.y);

    // Beat 2b (t = 0.95): receiver orb settled squarely on player's Siphon bay
    const animB2Settle = makeOffenseAnim(prev, tick, 0.95, 440);
    const settled = renderOrbsAt(animB2Settle, "player").find((o) => o.key.startsWith("sph-rcv-settle-"));
    expect(settled).toBeDefined();
    expect(settled!.y).toBe(receiverCenter.y);
  });
});
