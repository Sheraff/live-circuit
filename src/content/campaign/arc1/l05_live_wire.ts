import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 1 · LEVEL 5 — LIVE WIRE (Intro, S 5×4, 8–14 ticks).
 *
 * Aha: "I can edit a live circuit mid-fight — one flip (`F`, 1M) keeps the orb inside the piece and
 * swings it from shield to cannon at the exact moment the rival changes the fight."
 *
 * The player's only unlocked piece is a pylon-bracketed Corner Core (`core_elbow`, 2M): a Pulse Core
 * welded to its own Elbow Pipe. Unflipped it bends East into the shield lane; flipped it bends West
 * into the cannon. It always carries exactly one orb (in its core or its elbow) during every action
 * phase, so ANY move drops an orb — only an in-place flip keeps it.
 *
 * Player board (flows North, y=0 = front row):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .    SHD    .     SHD = Aegis Clamp (locked, in S)
 *   y=1    .    DMG   ###    ║     .     ║   = Straight Pipe (locked, S → N) — clamp is 2 steps away
 *   y=2   ###  [ · ]  C-PLS ELB   ###    DMG = Rail Cannon (locked, in S) — 1 step from the flipped elbow
 *   y=3    .     .    ###    .     .     C-PLS+ELB = Corner Core (UNLOCKED, rot 0, primed 2-orb)
 *                                        ### = pylons
 *
 *  - Pylons N/S of the core, (2,1) and (2,3), block every rotation (CW or CCW, flipped or not).
 *  - Pylons (0,2) and (4,2) block the only other anchors whose elbow could feed the cannon / pipe.
 *  - Cost 2M > max mana 1M: once removed, the Corner Core can never be placed again.
 *
 * Orb rhythm: the core emits on even ticks, so its elbow holds an orb during every EVEN action phase
 * (2, 4, 6, …) and the core holds one during every ODD one. That orb leaves the elbow on the even
 * tick: West = 2 damage on that same EVEN tick, East = shield on the next ODD tick.
 *
 * Rival (*Quickdraw*) mirrors the player, all real `rivalTwin` hardware:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .    EMT    .    EMT    EMT (x=2) = enemy_emitter, conduit below primed with a 2-orb
 *   y=2    .     .     ║     .     ║     ELB = enemy_elbow (starts flipped: N → E)
 *   y=3   DMG   ═▶    ELB   SHD   DMG    SHD = enemy_barrier — 1 step: shields 2 on EVEN ticks 2, 4, 6
 *                                        ═▶ + DMG (x=0) = conduit + cannon — 2 steps: hits ODD ticks
 *                                        x=4 = ping lane: 2 damage on every ODD tick from tick 3
 *
 * Phase 1 (ticks 1–7): Quickdraw's guard is up (barrier eats every even-tick shot) and it pings 2 on
 * ticks 3, 5, 7. The starting pose (Corner Core → East clamp) blocks every ping.
 *
 * THE SHIFT (turn 8): Quickdraw flips its OWN loaded elbow (`flipped: true → false`) — its guard drops
 * and its tick-8 orb swings into its cannon, so from tick 9 it hits for 4 per odd tick (ping + cannon).
 * The flip is forecast 3 ticks ahead on turn 5, before the player's answering orb even exists.
 *
 * The answer: flip your Corner Core on turn 8 (orb in the elbow) or turn 7 (orb still in the core):
 * shots land on ticks 8, 10, 12 → Quickdraw (6 HP) falls on tick 12 after the player (10 HP) has
 * taken exactly 8 (ticks 9, 11) — victory at 2 HP.
 *   - Passive (never flip): the clamp only halves Quickdraw's 4-hits → defeat on tick 17.
 *   - Flip on turn 1: every phase-1 shot is eaten by the barrier while pings land → defeat on tick 9.
 *   - One beat early (turn 5/6): the tick-6 shot is eaten AND the tick-7 ping lands → defeat tick 11.
 *   - One beat late (turn 9/10): one shot short, the race runs to tick 14 → defeat on tick 13.
 *   - Rotation: blocked by pylons. Remove + re-place: unaffordable (2M > 1M).
 *   - MOVE instead of flip (even straight into the flipped pose): the carried orb is dropped → defeat.
 */
export const LIVE_WIRE: EncounterDefinition = {
  id: "arc1-05-live-wire",
  name: "Live Wire",
  subtitle: "Flip mid-flight",
  difficulty: 2,
  arcId: "arc-1",
  levelIndex: 5,
  levelKind: "intro",
  hints: [
    "Your Corner Core already feeds your shield, so hold steady. Watch Quickdraw's board as the fight runs: on turn 8, Quickdraw flips its own elbow — its barrier drops and its cannon comes online.",
    "Flip (F) your Corner Core in place to swing its orb from the clamp into your cannon — a flip keeps the orb, but moving the piece spills it. Flip too early and the barrier eats your shots; too late and you lose the race.",
    "Leave everything alone for turns 1–6. On turn 7 or 8, select your Corner Core and press F once (never move it): your shots land on ticks 8, 10 and 12 and Quickdraw falls first.",
  ],
  description:
    "Quickdraw hides behind its barrier and pings you — your Corner Core feeds your Aegis Clamp, so hold steady. Watch Quickdraw's board: on turn 8 it flips its own elbow and draws its cannon. Flip yours (F) at that exact moment: a flip keeps the orb inside the piece and swings it into your Rail Cannon. Too early hits the barrier, too late loses the race — and moving the piece spills its orb.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 10,
  enemyMaxHp: 6,
  playerMaxMana: 1,
  playerBlockedCells: [
    { x: 2, y: 1 },
    { x: 2, y: 3 },
    { x: 0, y: 2 },
    { x: 4, y: 2 },
  ],
  playerStarterPieces: [
    {
      instanceId: "l05-core",
      defId: "core_elbow",
      x: 2,
      y: 2,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "l05-shield-pipe", defId: "straight_pipe", x: 3, y: 1, rotation: 0, locked: true },
    { instanceId: "l05-clamp", defId: "aegis_clamp", x: 3, y: 0, rotation: 0, locked: true },
    { instanceId: "l05-cannon", defId: "rail_cannon", x: 1, y: 1, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [],
  enemyInitialPieces: [
    { instanceId: "l05-qd-core", defId: "enemy_emitter", x: 2, y: 1, rotation: 0 },
    {
      instanceId: "l05-qd-feed",
      defId: "enemy_conduit",
      x: 2,
      y: 2,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "l05-qd-elbow", defId: "enemy_elbow", x: 2, y: 3, rotation: 0, flipped: true },
    { instanceId: "l05-qd-barrier", defId: "enemy_barrier", x: 3, y: 3, rotation: 3 },
    { instanceId: "l05-qd-gun-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 1 },
    { instanceId: "l05-qd-cannon", defId: "enemy_cannon", x: 0, y: 3, rotation: 1 },
    { instanceId: "l05-qd-ping-core", defId: "enemy_emitter", x: 4, y: 1, rotation: 0 },
    { instanceId: "l05-qd-ping-pipe", defId: "enemy_conduit", x: 4, y: 2, rotation: 0 },
    { instanceId: "l05-qd-ping-cannon", defId: "enemy_cannon", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [
    {
      turn: 8,
      announcement: "Quickdraw flips its elbow ⇄ — guard down, cannon drawn!",
      action: { type: "rotate_piece", instanceId: "l05-qd-elbow", rotation: 0, flipped: false },
    },
  ],
};
