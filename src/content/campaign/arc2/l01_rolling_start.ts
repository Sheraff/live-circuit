import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 1 — ROLLING START (Intro, XS 3×5, 4–8 ticks).
 *
 * Aha: "Momentum Rails in a row accelerate (+1, +2, +3…) — and a single plain tile breaks the streak!"
 *
 * Player board (3×5, flows North, y=0 = front row facing the rival):
 *
 *        x=0   x=1   x=2
 *   y=0   .    DMG    .       DMG  = Rail Cannon (locked, rot 0 → in S)
 *   y=1  ###   [ ]   ###      [ ]  = open runway slot 3 (Momentum Rail: +3 → 8, streak 3)
 *   y=2   .    MOM*   .       MOM* = Momentum Rail (locked, rot 0: +2 → 5, streak 2)
 *   y=3  ###   [ ]   ###      [ ]  = open runway slot 1 (Momentum Rail: +1 → 3, streak 1)
 *   y=4   .    PLS    .       PLS  = Pulse Core (locked, rot 0 → out N, primed 2-orb)
 *                             ###  = structural pylons flanking the two open runway slots
 *
 * Parts Bin (scalpel): 2 × `Momentum Rail` (cost 1 each) + 1 × `Straight Pipe` decoy (cost 1).
 * No Booster Coil, no Heavy Core, no extra cannons. Mana is 2 so both open runway slots drop on Turn 1.
 *
 * Anti-juggle geometry (double-belt-and-suspenders alongside the engine's rotate-breaks-streak rule):
 * - Locking the middle rail at `(1, 2)` prevents reversing two vertical rails to ping-pong an orb
 *   through extra rail entries while keeping the decoy Straight Pipe at `(1, 1)`.
 * - Structural pylons at `(0, 1), (2, 1), (0, 3), (2, 3)` box both open runway slots so neither can
 *   be rotated sideways into a side-column Momentum Rail to ping-pong an orb to `11` by tick 10.
 *
 * Streak math along the 3-tile runway (core emits 2; middle `(1, 2)` is locked `MOM*`):
 * - `MOM → MOM* → MOM` (unbroken): `2 → (+1)=3 → (+2)=5 → (+3)=8` ⇒ **8 raw** → punches `⛨ 5` for **3 HP**!
 * - `PIPE → MOM* → MOM` (seam 1):  `2 → 2 → (+1)=3 → (+2)=5`      ⇒ **5 raw** → bounces off `⛨ 5` (**0 HP**)
 * - `MOM → MOM* → PIPE` (seam 3):  `2 → (+1)=3 → (+2)=5 → 5`      ⇒ **5 raw** → bounces off `⛨ 5` (**0 HP**)
 *
 * Rival (*Pace Car*, static, 3×5, flows South, y=4 = front row, 100% real `rivalTwin` hardware):
 *
 *        x=0   x=1   x=2
 *   y=0   .     .     .
 *   y=1   .    PLS    .       x=1: PLS → SPUR (+1, +2) → SHD  ⇒ ⛨ 5 on EVERY even tick (4, 6, 8, 10…)
 *   y=2  PLS  SPUR    .       x=0: PLS → PIPE → DMG           ⇒ 2 dmg on EVERY odd tick (3, 5, 7, 9, 11…)
 *   y=3  PIPE SPUR    .
 *   y=4  DMG   SHD    .
 *
 * *Pace Car* previews the `Rail Spur` weld (`enemy_rail_spur`, two welded Momentum Rails: +1, +2)
 * directly across from the player's runway, contrasting its `2 → 3 → 5` shield feed against its
 * plain `Straight Pipe` (`2 → 2`) gun lane. Because the player's locked core at `(1, 4)` emits only
 * on odd ticks (1, 3, 5, …) and the grid distance to `(1, 0)` is even (4 steps), every reachable
 * player shot lands on an even tick `≥ 4` — so `⛨ 5` covers 100% of reachable attack beats.
 *
 * Pacing (player 10 HP, Pace Car 6 HP, 2 mana):
 * - Intended Turn-1 build (`MOM` at `(1, 3)` & `(1, 1)`, rot 0): hits `8` vs `⛨ 5` (`3` HP)
 *   on ticks 4 & 6 → **Victory on tick 6** with **6/10 HP** remaining.
 * - Wait-1-turn build (build Turn 2): hits ticks 6 & 8 → **Victory on tick 8** with **4/10 HP**.
 * - Seam mistake on Turn 1 (watch tick-4 bounce, swap `PIPE → MOM` on Turn 5): recovers cleanly
 *   and wins on **tick 10** (Pipe at `(1, 3)`) or **tick 8** (Pipe at `(1, 1)`).
 * - Passive play, any static/delayed/staggered/rotated placement using `Straight Pipe`, or
 *   misaligned rails: 0 damage dealt → **Defeat on tick 11**.
 */
export const ROLLING_START: EncounterDefinition = {
  id: "arc2-01-rolling-start",
  name: "Rolling Start",
  subtitle: "Build the streak",
  difficulty: 2,
  arcId: "arc-2",
  levelIndex: 1,
  levelKind: "intro",
  hints: [
    "Consecutive Momentum Rails add +1, +2, +3… — three in a row turn a 2-orb into 8, punching through Pace Car's ⛨ 5 barrier. Any plain tile ticks momentum down by 1 (so a single rail's »1 fades to 0).",
    "Drop both Momentum Rails into the two empty slots directly below and above the locked middle rail, pointing North. Leave the Straight Pipe in the Bin.",
  ],
  description:
    "Pace Car runs a welded Rail Spur into its barrier to hold ⛨ 5 on every attack beat. Your middle Momentum Rail is already bolted in — fill both open runway slots with Momentum Rails (+1, +2, +3 → 8) to keep the streak unbroken and punch through. A single Straight Pipe in either gap breaks the streak and bounces off.",
  boardWidth: 3,
  boardHeight: 5,
  playerMaxHp: 10,
  enemyMaxHp: 6,
  playerMaxMana: 2,
  playerBlockedCells: [
    { x: 0, y: 1 },
    { x: 2, y: 1 },
    { x: 0, y: 3 },
    { x: 2, y: 3 },
  ],
  playerStarterPieces: [
    {
      instanceId: "a2l01-core",
      defId: "pulse_core",
      x: 1,
      y: 4,
      rotation: 0,
      locked: true,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    {
      instanceId: "a2l01-mid-rail",
      defId: "momentum_straight",
      x: 1,
      y: 2,
      rotation: 0,
      locked: true,
    },
    {
      instanceId: "a2l01-cannon",
      defId: "rail_cannon",
      x: 1,
      y: 0,
      rotation: 0,
      locked: true,
    },
  ],
  playerTrayDefIds: ["momentum_straight", "momentum_straight", "straight_pipe"],
  enemyInitialPieces: [
    // Shield lane: real Rail Spur (+1, +2) turning 2 into ⛨ 5 on every even tick (4, 6, 8, …).
    { instanceId: "a2l01-pc-shd-core", defId: "enemy_emitter", x: 1, y: 1, rotation: 0 },
    { instanceId: "a2l01-pc-spur", defId: "enemy_rail_spur", x: 1, y: 2, rotation: 0 },
    { instanceId: "a2l01-pc-barrier", defId: "enemy_barrier", x: 1, y: 4, rotation: 0 },
    // Steady offense: plain Straight Pipe lane dealing 2 on every odd tick (3, 5, 7, 9, 11…).
    { instanceId: "a2l01-pc-gun-core", defId: "enemy_emitter", x: 0, y: 2, rotation: 0 },
    { instanceId: "a2l01-pc-gun-pipe", defId: "enemy_conduit", x: 0, y: 3, rotation: 0 },
    { instanceId: "a2l01-pc-cannon", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
