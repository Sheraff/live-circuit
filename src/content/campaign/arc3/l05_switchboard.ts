import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 5 — SWITCHBOARD (Intro, 5×5, target 12–20 ticks; intended wins on tick 15 at 6/18 HP).
 *
 * Aha: "Many lanes can share one exit as long as they take turns — and a Crossover lets my shield
 * lane cut straight through the trunk."
 *
 * Player board (5×5, flows North, y=0 = front row). Three locked cores (two Pulse Cores on the back
 * corners, one Heavy Core on the shield line) plus ONE locked endpoint (`Rail Cannon` at `(2, 0)`),
 * cleanly divided by a crisp 5-pylon V-chevron bulkhead (`█`, 1 pylon per column — leaving 16 open
 * cells and completely symmetric West/East Pulse bays):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .     .    DMG*   .     .      DMG* = locked Rail Cannon (2,0), rot 0 (in S)
 *   y=1   █    HVY→   .     .     █      HVY→ = locked Heavy Core (1,1), rot 1 (out E); (2,1) = XOV; (3,1) = Clamp
 *   y=2   .     █     .     █     .      (2,2) = Portal Out; BOTH (0,2) & (4,2) open for West OR East stagger!
 *   y=3   .     .     █     .     .      5-pylon V-chevron seals both Pulse bays from the upper Cannon chamber
 *   y=4  PLS1   .     .     .    PLS2    PLS1 & PLS2 = locked Pulse Cores (rot 0, out N)
 *
 * Why BOTH lessons are mandatory for every clean static build:
 * 1. **Portal Funnel + Stagger (`2 portal_in` → `1 portal_out`):** The 5-pylon V-chevron bulkhead
 *    disconnects both side Pulse Cores from the locked `Rail Cannon (2, 0)` (zero orthogonal paths),
 *    so the ONLY way to feed `DMG*` is through the single `Portal Out`. Against The Operator's `⛨ 1`
 *    Wall every tick, each `2`-orb deals `1` net damage. A single funneled Pulse Core deals only `8`
 *    damage before defeat on tick 20 (3 HP short of 11). Both side cores must warp into the ONE
 *    `Portal Out`:
 *    - Equal distance (`Portal In` at `(0, 3)` AND `(4, 3)`): both warps land at `Portal Out` on
 *      ticks 3, 5, 7 … and **visibly clash (`orb_clash`)**, dealing 0 damage.
 *    - Staggered by 1 tile on EITHER side (`Pipe (0,3) → PIn (0,2)` + `PIn (4,3)` OR symmetric
 *      `PIn (0,3)` + `Pipe (4,3) → PIn (4,2)`): warps alternate cleanly (3, 4, 5, 6 …) into
 *      `Portal Out (2,2) → Crossover (2,1) → DMG* (2,0)`, dealing `1` net damage on EVERY tick from
 *      tick 5 through tick 15 (`11` damage = Victory on tick 15!).
 * 2. **Mandatory `Crossover` (`crossover_bridge` at `(2, 1)`):** Putting `Portal Out` directly at
 *    `(2, 1)` cuts off `HVY→ (1, 1)`: without a shield you die on tick 11 (`8/11` dmg), and putting
 *    `Aegis Clamp` on a Pulse Core raises only `⛨ 2` on alternating beats (dying on tick 14 at `6/11`
 *    dmg). With `Crossover` at `(2, 1)` (`S → N` & `W → E`), the funnel's `2`-orb (lane A) and
 *    `HVY→`'s `3`-orb (lane B) cross `(2, 1)` simultaneously on ticks 4, 7, 10, 13, delivering `⛨ 3`
 *    to `Aegis Clamp (3, 1)` on every strike tick (5, 8, 11, 14).
 *    (Per-tick live Pipe-rotation micro juggling is intentionally left uncaged rather than burying
 *    the board in pegboard pylons.)
 *
 * Bin (6 cards, 7 mana total — zero filler, every piece is used in both symmetric 2-turn builds at 4 mana/turn):
 *   2 × `portal_in`, 1 × `portal_out`, 1 × `crossover_bridge`, 1 × `aegis_clamp`, 1 × `straight_pipe`.
 *   NO `booster_coil`, NO `elbow_pipe`, NO `combiner`, NO `capacitor`, NO 2nd `portal_out`, NO 2nd cannon.
 *
 * Rival — *The Operator* (static, 5×5, flows South, y=4 = front row; 100% honest `rivalTwin` hardware;
 * teases `enemy_resonator` two levels ahead of L7 *Sympathy*, recalling Arc 1 L10 *The Foreman*):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .    HVY    .    PLS    .       x=3: PLS (3,0) → SPL (3,1) splits 2 → 1 W into SHD (2,1) [odd 3,5,7…]
 *   y=1   .     ║    SHD◀  SPL  ▶ELB        and 1 E into ELB (4,1) → SHD (4,2) [even 4,6,8…] ⇒ steady ⛨ 1 Wall!
 *   y=2   .   [WNG   RES   WNG]  SHD      x=1: HVY (1,0) → pipe (1,1) → WNG (1,2) of `enemy_resonator` (2,2):
 *   y=3   .     ║     ║     .     .         rings fresh 3 (`source:"resonator"`) on ticks 3, 6, 9 …!
 *   y=4   .    DMG   DMG    .     .       Wing 3 + Core 3 land together on ticks 5, 8, 11, 14 … ⇒ 6-volley!
 *
 * Intended builds (Hint 3; 18 HP vs 11 HP, 4 mana/turn — West-staggered OR East-staggered):
 *   - Turn 1 (4 mana): `Portal Out` at `(2, 2)`, `Crossover` at `(2, 1)`, `Aegis Clamp` at `(3, 1)` (rot 1).
 *   - Turn 2 (3 mana):
 *       • West stagger: `Straight Pipe` at `(0, 3)`, `Portal In` at `(0, 2)`, `Portal In` at `(4, 3)`.
 *       • East stagger: `Portal In` at `(0, 3)`, `Straight Pipe` at `(4, 3)`, `Portal In` at `(4, 2)`.
 *   - Hits `2` (`1` net through `⛨ 1`) on ticks 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 → **11 damage,
 *     Victory on tick 15**.
 *   - Blocks `3` of each `3 + 3 = 6` volley on ticks 5, 8, 11, 14 (12 damage taken) → **6/18 HP left (33%)**.
 */
export const SWITCHBOARD: EncounterDefinition = {
  id: "arc3-05-switchboard",
  name: "Switchboard",
  subtitle: "Share the line",
  difficulty: 2,
  arcId: "arc-3",
  levelIndex: 5,
  levelKind: "intro",
  hints: [
    "The Operator holds a ⛨ 1 Wall on every tick and rings its Resonator so two 3-shots land together as a 6-volley on every Heavy beat (5, 8, 11, 14 …). A V-shaped pylon bulkhead seals both bottom Pulse Cores off from your locked Rail Cannon — warp BOTH into your ONE Portal Out to fire every tick, while your middle Heavy Core shields the 6-volleys.",
    "Equal-distance Portal Ins warp on the same tick and clash at Portal Out! Delay EITHER Pulse Core by one tile with the Straight Pipe before its Portal In so both cores take turns every tick. Then drop the Crossover right under the Rail Cannon so your Heavy Core cuts straight across the trunk into the Aegis Clamp.",
    "Turn 1: place Portal Out at the bottom of the central pocket (two tiles below the locked Rail Cannon), place the Crossover right above Portal Out directly under the Rail Cannon, and place Aegis Clamp directly right of the Crossover (rotated once clockwise to accept from the left). Turn 2: place the Straight Pipe above either bottom Pulse Core, Portal In above that pipe, and the second Portal In directly above the other bottom Pulse Core.",
  ],
  description:
    "The Operator holds a ⛨ 1 Wall on every tick and echoes its Heavy lane through a Resonator for a 6-volley on every Heavy beat (5, 8, 11, 14 …). A V-shaped pylon bulkhead seals both bottom Pulse Cores off from your locked Rail Cannon. Funnel BOTH into your ONE Portal Out — staggering either side by one tile so their warps take turns instead of clashing — and slot a Crossover beneath the cannon so your Heavy Core cuts straight through to an Aegis Clamp.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 18,
  enemyMaxHp: 11,
  playerMaxMana: 4,
  playerBlockedCells: [
    // Crisp 5-pylon V-chevron bulkhead (1 pylon per column): cleanly separates both open bottom
    // Pulse bays from the upper Rail Cannon + Crossover chamber without pegboard caging.
    { x: 0, y: 1 },
    { x: 1, y: 2 },
    { x: 2, y: 3 },
    { x: 3, y: 2 },
    { x: 4, y: 1 },
  ],
  playerStarterPieces: [
    { instanceId: "a3l05-cannon", defId: "rail_cannon", x: 2, y: 0, rotation: 0, locked: true },
    { instanceId: "a3l05-core-shield", defId: "heavy_core", x: 1, y: 1, rotation: 1, locked: true },
    { instanceId: "a3l05-core-west", defId: "pulse_core", x: 0, y: 4, rotation: 0, locked: true },
    { instanceId: "a3l05-core-east", defId: "pulse_core", x: 4, y: 4, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "portal_in",
    "portal_in",
    "portal_out",
    "crossover_bridge",
    "aegis_clamp",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    // Steady ⛨ 1 Wall every tick from tick 3: Pulse Core (2 every 2 ticks) → Splitter (1 W & 1 E).
    // West 1 lands in Barrier (2,1) on odd ticks (3, 5, 7 …); East 1 turns South via Elbow (4,1)
    // into Barrier (4,2) on even ticks (4, 6, 8 …).
    { instanceId: "a3l05-op-wall-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "a3l05-op-wall-split", defId: "enemy_splitter", x: 3, y: 1, rotation: 0 },
    { instanceId: "a3l05-op-wall-odd", defId: "enemy_barrier", x: 2, y: 1, rotation: 1 },
    { instanceId: "a3l05-op-wall-elbow", defId: "enemy_elbow", x: 4, y: 1, rotation: 3 },
    { instanceId: "a3l05-op-wall-even", defId: "enemy_barrier", x: 4, y: 2, rotation: 0 },
    // Resonator Heavy volley (recalling Arc 1 L10 The Foreman, teasing L7 Sympathy):
    // Heavy Core (3 on ticks 1, 4, 7 …) → conduit (1,1) → West wing (1,2) of `enemy_resonator` (2,2),
    // ringing a fresh 3 (`source: "resonator"`) on ticks 3, 6, 9 … Wing 3 and Core 3 march down in
    // lockstep to hit together as a 3 + 3 = 6 volley on ticks 5, 8, 11, 14 …
    { instanceId: "a3l05-op-hvy-core", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a3l05-op-hvy-feed", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "a3l05-op-resonator", defId: "enemy_resonator", x: 2, y: 2, rotation: 0 },
    { instanceId: "a3l05-op-wing-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
    { instanceId: "a3l05-op-wing-cannon", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 },
    { instanceId: "a3l05-op-core-pipe", defId: "enemy_conduit", x: 2, y: 3, rotation: 0 },
    { instanceId: "a3l05-op-core-cannon", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
