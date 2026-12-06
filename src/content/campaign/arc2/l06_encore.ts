import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 2 · LEVEL 6 — ENCORE (Intro, open 5×5, two cores, ONE Echo Frame; hint line wins on tick 20).
 *
 * Aha (the Cadence Discovery): "An Echo Frame only MERGES when the next fresh orb reaches +IN on the
 * exact tick the echo hops back — two ticks after the first pass. My Pulse Core (every 2 ticks) does
 * that; my stronger Heavy Core (every 3 ticks) never does. So the frame goes on the SMALL core, and
 * the Heavy Core — which beats in time with the rival's slam — gets the shield."
 *
 * Player board (flows North, y=0 = front row). Both cores are locked on the back row, firing North:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .     .     .     .     .
 *   y=1    .     .     .     .     .
 *   y=2    .     .     .     .     .
 *   y=3    .     .     .     .     .
 *   y=4    .    PLS    .    HVY    .      PLS = Pulse Core: 2 every 2 ticks (orbs out on 2, 4, 6 …)
 *                                         HVY = Heavy Core: 3 every 3 ticks (orbs out on 3, 6, 9 …)
 *
 * Bin (6 cards, 11 mana, 4 mana per turn = a three-turn build; one of each, zero filler): Echo Frame,
 * Booster Coil, Momentum Rail, Momentum Bend, Rail Cannon, Aegis Clamp. One Cannon + one Clamp means
 * one attack line and one shield line; the Booster and the two Momentum tiles are the resource fight.
 *
 * Rival — *Call & Response* (static, flows South, y=4 = front row). All honest `rivalTwin` hardware;
 * NO Echo Frame / Overclock Arm / Cryo — it merges on a Combiner instead (teasing L08):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   PLS ▶ MOM ▶ MOM ▶ +2  ▶ SHD     Wall A: 2 → 3 → 5 → 7 → ⛨ 7 on odd ticks (pre-loaded core: +4)
 *   y=1   PLS    .     .     .     .
 *   y=2   MOM    .     .    HVY    .     Wall B: down column 0, then East along the front row:
 *   y=3   MOM    .    HVY ▶ CMB    .       2 → 3 → 5 → (elbow) 5 → 7 → ⛨ 7 on even ticks (pre-loaded 5: +3)
 *   y=4   ELB ▶ +2  ▶ SHD   DMG    .     ⇒ a ⛨ 7 is up on EVERY tick from tick 3.
 *
 *   Call (3,2) and Response (2,3) are Heavy cores: both orbs reach the Combiner together → 3 + 3 = 6,
 *   a 6-SLAM on the Heavy beat (ticks 3, 6, 9 …). 14 HP = absorbs two 6-slams (8 HP after tick 3,
 *   2 HP after tick 6; unshielded play dies on tick 9). That headroom lets a player who tests the
 *   intended Heavy-Echo trap survive past tick 6 (and even tick 9 behind a Pulse shield) to watch
 *   the Heavy echo fail to merge and bounce off ⛨ 7, then swap Echo Frame onto Pulse mid-fight and
 *   recover — while still killing every unshielded or off-beat static line decisively.
 *
 * Intended (hint 3; Call & Response 4 HP, you 14 HP):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0    .    DMG    .     .     .
 *   y=1    .    FRM⟲   .     .     .      Attack: Pulse → Echo Frame [Booster] → Cannon.
 *   y=2    .   [+2 ]   .    MBN ▶ SHD       2 → 4 → hops back to +IN just as the next 2 arrives →
 *   y=3    .    FRM+   .    MOM    .        MERGE 6 → Booster again → 8, every 4 ticks: 1 through ⛨ 7
 *   y=4    .    PLS    .    HVY    .        on ticks 8, 12, 16, 20.
 *                                         Shield: Heavy → Rail 4 → Bend 6 → Clamp (the Bend may turn
 *                                         either way): exactly 3 tiles out, so ⛨ 6 lands ON the beat
 *                                         (6, 9, 12 …) and eats every slam after the first.
 *   → Call & Response falls on tick 20; you took one slam: 8/14 HP (57%) left. Any natural turn-1–3
 *     build order gets the same result (the Heavy orb of tick 3 meets the Clamp on tick 6 as long as
 *     the Rail is down by turn 4, the Bend by turn 5 and the Clamp by turn 6).
 *
 * Why every static alternative loses (an exhaustive search of every two-line machine in the test file
 * still finds exactly ONE winning shape at 14 HP):
 *   - THE TRAP — Echo Frame [Booster] on the Heavy Core: the echo is back at +IN two ticks after the
 *     first pass, but the next Heavy orb is three ticks behind: no merge, 3 → 5 → 7, bounces off ⛨ 7
 *     forever. Behind Pulse → Rail → Bend → Clamp, you survive tick 6 (2 HP) and tick 9 (1 HP, watching
 *     the 7 bounce off ⛨ 7 for 0 damage) before dying on tick 12 — giving you a real window to pivot
 *     Echo Frame onto Pulse and win, while static play still loses cleanly.
 *     Its best follow-up (Bend + Rail AFTER the frame: 7 → 8 → 10) spends everything but a bare Pulse
 *     Clamp and dies on tick 9 before its first shot lands.
 *   - No Momentum BEFORE a working frame: on a 5-row board a frame needs y=3…1 with its Cannon on the
 *     front row, so it can only sit right on a core — the merge never gets to count a Rail twice.
 *   - Frameless lines top out at 7 (Pulse → Booster → Rail → Bend) — except Heavy → Rail → Bend →
 *     Booster = 8 every 3 ticks, which spends both Momentum tiles AND the Booster: nothing is left
 *     for the beat, so the slams kill you on tick 9.
 *   - Pure offense (any 8 with no shield, or the Bend on offense: Echo[Booster] → Bend → Cannon 9
 *     with Heavy → Rail → Clamp, whose ⛨ 4 lands 2 tiles out, on ticks 5, 8, 11 — BETWEEN the slams)
 *     dies on tick 9.
 *   - Lane 2 note: tedious 10-turn 180°-rotated Booster/Rail shuttling micro traces are intentionally
 *     not used to force an 8 HP cliff back onto this intro level; 14 HP keeps the teaching recovery
 *     window open and canonical play above half HP.
 */
export const ENCORE: EncounterDefinition = {
  id: "arc2-06-encore",
  name: "Encore",
  subtitle: "Play it again",
  difficulty: 2,
  arcId: "arc-2",
  levelIndex: 6,
  levelKind: "intro",
  hints: [
    "Call & Response raises a ⛨ 7 on EVERY tick, and its two Heavy cores merge in a Combiner to slam you for 6 every 3 ticks (3, 6, 9 …). Your Echo Frame plays its socket tile twice, and an orb hopping back to +IN merges with a fresh orb — but only if one arrives there on that very tick. Which of your two cores keeps that rhythm?",
    "Put the Echo Frame on the SMALLER Pulse Core. On the Heavy Core the echo is back at +IN a tick before the next Heavy orb: no merge, 3 → 5 → 7, and 7 bounces off ⛨ 7. Every 2 ticks, the Pulse's boosted 4 meets the next fresh 2: they merge into 6 and ride the Booster again — 8. That spends no Momentum, so both Momentum tiles go to the Heavy Core, which beats in time with the slam.",
    "Turn 1: the Echo Frame right on top of the Pulse Core, and the Momentum Rail right on top of the Heavy Core. Turn 2: the Booster Coil in the frame's socket and the Rail Cannon just past the frame. Turn 3: the Momentum Bend after the Rail, turning into the Aegis Clamp. Heavy 3 → 4 → 6 reaches the Clamp 3 tiles out, on every slam from tick 6, while your 8s chip 1 through ⛨ 7 on ticks 8, 12, 16 and 20.",
  ],
  description:
    "Two cores, one Echo Frame. Call & Response walls off every tick with ⛨ 7 and slams 6 on the Heavy beat. An Echo Frame only merges when the next orb reaches +IN just as the echo hops back — pick the core whose rhythm makes it, and give the other one the shield.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 14,
  enemyMaxHp: 4,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "a2l06-pulse", defId: "pulse_core", x: 1, y: 4, rotation: 0, locked: true },
    { instanceId: "a2l06-heavy", defId: "heavy_core", x: 3, y: 4, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["echo_frame", "booster_coil", "momentum_straight", "momentum_elbow", "rail_cannon", "aegis_clamp"],
  enemyInitialPieces: [
    // Wall A (row 0, East): 2 → Rail 3 → Rail 5 → Booster 7 → ⛨ 7 on ticks 5, 7, 9 … The core is
    // pre-loaded (the machine is already humming), so its first 7 also lands on tick 4.
    {
      instanceId: "a2l06-cr-core-a",
      defId: "enemy_emitter",
      x: 0,
      y: 0,
      rotation: 3,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "a2l06-cr-rail-a1", defId: "enemy_momentum_straight", x: 1, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-rail-a2", defId: "enemy_momentum_straight", x: 2, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-boost-a", defId: "enemy_adder", x: 3, y: 0, rotation: 3 },
    { instanceId: "a2l06-cr-wall-a", defId: "enemy_barrier", x: 4, y: 0, rotation: 3 },
    // Wall B (column 0 South, then East): 2 → 3 → 5 → (elbow) 5 → Booster 7 → ⛨ 7 on ticks 6, 8, 10 …
    // A pre-loaded 5 on its second Rail covers tick 3.
    { instanceId: "a2l06-cr-core-b", defId: "enemy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "a2l06-cr-rail-b1", defId: "enemy_momentum_straight", x: 0, y: 2, rotation: 0 },
    {
      instanceId: "a2l06-cr-rail-b2",
      defId: "enemy_momentum_straight",
      x: 0,
      y: 3,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 5 }],
    },
    { instanceId: "a2l06-cr-elbow-b", defId: "enemy_elbow", x: 0, y: 4, rotation: 0, flipped: true },
    { instanceId: "a2l06-cr-boost-b", defId: "enemy_adder", x: 1, y: 4, rotation: 3 },
    { instanceId: "a2l06-cr-wall-b", defId: "enemy_barrier", x: 2, y: 4, rotation: 3 },
    // Call & Response: two Heavy cores reach the Combiner together (3 + 3 = 6) → 6-slam on ticks 3, 6, 9 …
    { instanceId: "a2l06-cr-call", defId: "enemy_heavy_emitter", x: 3, y: 2, rotation: 0 },
    { instanceId: "a2l06-cr-response", defId: "enemy_heavy_emitter", x: 2, y: 3, rotation: 3 },
    { instanceId: "a2l06-cr-combiner", defId: "enemy_combiner", x: 3, y: 3, rotation: 0 },
    { instanceId: "a2l06-cr-cannon", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
