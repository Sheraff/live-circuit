import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 9 — FORK (Pre-Boss Intro, open S/M 5×4, wins on tick 13).
 *
 * Aha #1 (order of operations): "Boost BEFORE you split. A Splitter rounds odd orbs UP, so
 * `3 + 2 = 5 → 3 & 3` (6 points out of a 5-orb) — split first and the +2 only reaches ONE branch
 * (`3 → 2 & 2`, then `4 & 2` or `2 & 4`)."
 * Aha #2 (routing & travel time): "both Splitter outputs leave on the same tick — but each branch's
 * LENGTH decides when it lands. Shield on the rival's strike beat, strike one tick after its guard."
 *
 * Player board (flows North, y=0 = front row) — open floor, only the Heavy Core is pre-built:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3    .     .    HVY    .     .      HVY = Heavy Core (locked): 3 every 3 ticks from tick 3
 *
 * Bin (8 cards, 4 mana per turn): Booster Coil, Splitter (base wedge — NO Split Guard weld, that's
 * L10), Aegis Clamp, Rail Cannon, 2× Elbow Pipe, 2× Straight Pipe.
 *
 * Rival — *Twin-Split* (static, flows South, y=3 = front row), all real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .    HVY    .     .      Guard line: HVY → enemy_split_guard (3 → 2 & 2):
 *   y=1    .    SHD ◀ SPL    .    HVY       ⛨ 2 on ticks 3, 6, 9, 12… (welded clamp, West)
 *   y=2    .    ┌◀── SPL ──▶┐     ║       the spare 2 → enemy_splitter (2 → 1 & 1) → two elbows:
 *   y=3    .    BAR         DMG   DMG       ⛨ 1 (barrier) AND a 1-hit on ticks 5, 8, 11, 14…
 *                                         Heavy line (x=4): HVY → conduit → DMG: 3 on ticks 3, 6, 9, 12…
 *
 * Twin-Split guards AND strikes on the very same beat (ticks ≡ 0 mod 3: ⛨ 2 + a 3-hit), then
 * half-guards and chips one tick off-beat (≡ 2: ⛨ 1 + a 1-hit). The only clean window for your hit is
 * the tick right after its strike (≡ 1).
 *
 * Intended (Twin-Split 9 HP, you 8 HP): Heavy → Booster → Splitter, the Aegis Clamp RIGHT next to the
 * Splitter and the Rail Cannon ONE tile further out (a Straight Pipe or an Elbow in between):
 *
 *        x=0   x=1   x=2   x=3   x=4             (or the mirror: cannon West, clamp East; or the
 *   y=1    .    SHD ◀ SPL ═▶ PIPE ═▶ DMG          cannon one Elbow away, North or South)
 *   y=2    .     .    +2     .     .
 *   y=3    .     .    HVY    .     .
 *
 *   every 5-orb forks into 3 & 3: the 3-shield lands with Twin-Split's 3-hit on ticks 6, 9, 12 (all
 *   blocked) and the 3-hit lands one tick later on 7, 10, 13, after its ⛨ 2 has decayed →
 *   Twin-Split falls on tick 13; you take 3 (tick 3, before your rig is live) + three 1-chips → 2 HP.
 *
 * Why everything else loses (all verified in the test file):
 *   - Split, THEN boost (4 dmg + 2 shd): every 3-hit leaks 1 through the 2-shield → dead on tick 11.
 *     Even "split once, then all-in" (4 + 5 = 9 by tick 10) eats an unshielded 3-hit first → dead t9.
 *   - Split, THEN boost (2 dmg + 4 shd): blocks everything on the beat but needs five 2-hits (t19);
 *     the off-beat chips finish you on tick 17.
 *   - Pure rush (Heavy → Booster → Cannon, 5s): every 3-hit lands → dead on tick 8, whatever the timing.
 *   - Alternating all-in shots and all-in shields (Alternator rhythm, hand-flipped elbow): loses.
 *   - Boost-then-split but a compact rig (cannon right next to the Splitter): your 3-hit lands ON the
 *     guard beat and Twin-Split's ⛨ 2 eats 2 of it → you deal 1 per beat and lose.
 *   - Of all ~9.6k static machines the Bin can build, every winner is Booster-before-Splitter, clamp
 *     adjacent, cannon one (or four) tiles further.
 */
export const FORK: EncounterDefinition = {
  id: "arc1-09-fork",
  name: "Fork",
  subtitle: "One orb, two jobs",
  difficulty: 3,
  arcId: "arc-1",
  levelIndex: 9,
  levelKind: "intro",
  hints: [
    "Twin-Split raises a ⛨ 2 guard on the very ticks its heavy cannon hits you for 3 (3, 6, 9, 12…). Its guard is down the tick right after each strike — that's your window.",
    "Boost BEFORE splitting: 3 + 2 = 5 splits into 3 & 3, because a Splitter rounds up. Then put the Aegis Clamp right next to the Splitter and the Rail Cannon one tile farther out, so your shield lands with its strike and your shot lands one tick later.",
    "Build straight up from your Heavy Core: Booster Coil, then Splitter. Put the Aegis Clamp directly left of the Splitter, and a Straight Pipe then the Rail Cannon to its right (turn the clamp and cannon to face the Splitter). It's live by turn 3 and wins on tick 13.",
  ],
  description:
    "Twin-Split raises its Split Guard on the very beat its heavy cannon fires. Build a Splitter rig from scratch so one orb shields AND strikes — but mind the order: a Splitter rounds odd orbs UP (5 → 3 & 3), and a Booster after the fork only feeds one branch. Then mind the timing: each branch lands one tick later per tile — catch its strike with your shield, and hit once its guard is down.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 8,
  enemyMaxHp: 9,
  playerMaxMana: 4,
  playerStarterPieces: [{ instanceId: "l09-core", defId: "heavy_core", x: 2, y: 3, rotation: 0, locked: true }],
  playerTrayDefIds: [
    "splitter_wedge",
    "booster_coil",
    "aegis_clamp",
    "rail_cannon",
    "elbow_pipe",
    "elbow_pipe",
    "straight_pipe",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    // Guard line: Split Guard (⛨ 2 on the beat) whose spare half forks again into ⛨ 1 + a 1-hit off-beat.
    { instanceId: "l09-ts-guard-core", defId: "enemy_heavy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "l09-ts-split-guard", defId: "enemy_split_guard", x: 2, y: 1, rotation: 0 },
    { instanceId: "l09-ts-splitter", defId: "enemy_splitter", x: 2, y: 2, rotation: 0 },
    { instanceId: "l09-ts-elbow-w", defId: "enemy_elbow", x: 1, y: 2, rotation: 1, flipped: true },
    { instanceId: "l09-ts-barrier", defId: "enemy_barrier", x: 1, y: 3, rotation: 0 },
    { instanceId: "l09-ts-elbow-e", defId: "enemy_elbow", x: 3, y: 2, rotation: 3 },
    { instanceId: "l09-ts-chip-cannon", defId: "enemy_cannon", x: 3, y: 3, rotation: 0 },
    // Heavy line: a 3-hit on the guard beat.
    { instanceId: "l09-ts-heavy-core", defId: "enemy_heavy_emitter", x: 4, y: 1, rotation: 0 },
    { instanceId: "l09-ts-heavy-pipe", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "l09-ts-heavy-cannon", defId: "enemy_cannon", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};
