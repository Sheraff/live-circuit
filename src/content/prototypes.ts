import type { EncounterDefinition } from "../engine/types";

/**
 * PROTOTYPE LAB — 10 sandbox-style showcase encounters, each starting with a
 * fully built machine around a candidate mechanic so you can immediately feel
 * how it plays, looks, and sounds.
 *
 *   1. `proto-01-shuttle-loop`     — Shuttle 2× (`shuttle_doubler`) in an Alternating Flywheel Loop
 *   2. `proto-02-shuttle-pingpong` — Shuttle 2× (`shuttle_doubler`) in a 1-Core Skim Attack/Shield Ping-Pong
 *   3. `proto-03-wrapper`          — 3-Tile Wrapper (`echo_frame`) in a 12-tick Heavy Echo Reactor
 *   4. `proto-04-siphon-heist`     — Siphon (`siphon_sink`) Vault Heist against a Rival Capacitor
 *   5. `proto-05-siphon-battery`   — Siphon (`siphon_sink`) + Splitter running offense & defense off rival power
 *   6. `proto-06-reflector-cryo`   — Reflector (`reflector`) bouncing piercing Cryo straight back up C3
 *   7. `proto-07-reflector-heist`  — Reflector (`reflector`) bouncing Rival Siphon back to steal their 5-orbs
 *   8. `proto-08-live-mirror`      — Boss · Live Mirror (`mirrorPlayerFromTurn: 1, mirrorPlayerLag: 1`), 40 HP vs 50 HP 1-turn-lag duel
 *   9. `proto-11-hijack-cannon`    — Weld · Hijack Cannon (`hijack_cannon`) stealing rival 5-orbs and firing them straight back
 *  10. `proto-12-lightning-rod`    — Weld · Lightning Rod (`lightning_rod`) turning every 4-dmg hit into a boosted 2-tick Cryo beam
 */

/**
 * PROTOTYPE 1 — SHUTTLE 2×: LOOP (5×6, 10M, 99/300 HP).
 *
 * Pre-built Alternating Shuttle Flywheel:
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0  DMG ◀ VLV ◀ ELB    .     .     DMG (0,0) rot 3 (in E)
 *                                       VLV (1,0) rot 3 F (in E → out S; 1 CW click → out W into DMG!)
 *                                       ELB (2,0) rot 0 F (in S → out W)
 *   y=1   .    PIP   CMB ◀ ELB    .     CMB_top (2,1) rot 0 (in S & E → out N)
 *                                       ELB (3,1) rot 0 F (in S → out W)
 *   y=2   .    PIP  [2×]  [  ]    .     shuttle_doubler (2,2) rot 0: Track A (2,2) & Track B (3,2), both S → N!
 *   y=3   .    PIP   ALT ▶ ELB    .     ALT (2,3) rot 0 (in S → out N into Track A & out E into ELB(3,3)!)
 *                                       ELB (3,3) rot 1 F (in W → out N into Track B!)
 *   y=4   .    ELB ▶ CMB    .     .     CMB_bot (2,4) rot 0 F (in S & W → out N into ALT!)
 *   y=5   .     .    PLS    .     .     PLS (2,5) primed 2-orb
 *
 * The Alternator sends consecutive orbs alternately into Track A (2×!) and Track B (2×!), so the
 * physical emerald 2× cartridge slides left ↔ right on every trigger — and because Track B is 2
 * tiles longer (matching Pulse cadence 2), paired doubled orbs fuse together at CMB_top and loop
 * back to escalate into triple digits! Click VLV (1,0) ONCE to dump a megabeam West into DMG (0,0).
 */
export const PROTO_SHUTTLE_LOOP: EncounterDefinition = {
  id: "proto-01-shuttle-loop",
  name: "Shuttle 2× · Loop",
  subtitle: "Alternating sliding-2× flywheel",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch the emerald 2× cartridge physically slide left ↔ right between Track A and Track B as the Alternator feeds them in turn.",
    "Because Track B is 2 tiles longer (matching your Pulse Core's cadence), consecutive doubled orbs arrive together at the top Combiner, fuse, and loop back to climb into huge orbs!",
    "Left-click the top-left valve elbow (right next to the Rail Cannon) ONCE to point it West and fire a megabeam — or swap the valve for a Splitter from the Bin.",
  ],
  description:
    "Prototype 1 (Shuttle 2×): a 2-tile sliding doubler whose emerald 2× head shifts to the sibling track every time it doubles an orb. Here an Alternator Gate feeds both tracks in turn so the 2× head shuttles left ↔ right continuously, fusing paired doubled orbs at the top Combiner and looping them into triple digits. Left-click the elbow beside the Rail Cannon ONCE to pop the valve!",
  boardWidth: 5,
  boardHeight: 6,
  playerMaxHp: 99,
  enemyMaxHp: 300,
  playerMaxMana: 10,
  playerStarterPieces: [
    { instanceId: "p1-core", defId: "pulse_core", x: 2, y: 5, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "p1-cmb-bot", defId: "combiner", x: 2, y: 4, rotation: 0, flipped: true },
    { instanceId: "p1-alt", defId: "alternator_gate", x: 2, y: 3, rotation: 0 },
    { instanceId: "p1-elb-br", defId: "elbow_pipe", x: 3, y: 3, rotation: 1, flipped: true },
    { instanceId: "p1-shuttle", defId: "shuttle_doubler", x: 2, y: 2, rotation: 0 },
    { instanceId: "p1-elb-tr", defId: "elbow_pipe", x: 3, y: 1, rotation: 0, flipped: true },
    { instanceId: "p1-cmb-top", defId: "combiner", x: 2, y: 1, rotation: 0 },
    { instanceId: "p1-elb-top", defId: "elbow_pipe", x: 2, y: 0, rotation: 0, flipped: true },
    { instanceId: "p1-valve", defId: "elbow_pipe", x: 1, y: 0, rotation: 3, flipped: true },
    { instanceId: "p1-cannon", defId: "rail_cannon", x: 0, y: 0, rotation: 3 },
    { instanceId: "p1-pip-1", defId: "straight_pipe", x: 1, y: 1, rotation: 2 },
    { instanceId: "p1-pip-2", defId: "straight_pipe", x: 1, y: 2, rotation: 2 },
    { instanceId: "p1-pip-3", defId: "straight_pipe", x: 1, y: 3, rotation: 2 },
    { instanceId: "p1-elb-bl", defId: "elbow_pipe", x: 1, y: 4, rotation: 2, flipped: true },
  ],
  playerTrayDefIds: [
    "shuttle_doubler",
    "splitter_wedge",
    "combiner",
    "alternator_gate",
    "momentum_straight",
    "momentum_straight",
    "momentum_elbow",
    "booster_coil",
    "heavy_core",
    "elbow_pipe",
    "rail_cannon",
  ],
  enemyInitialPieces: [
    // Sparring shield dummy: ⛨ 7 on every even tick.
    { instanceId: "p1-e-shd-core", defId: "enemy_emitter", x: 2, y: 1, rotation: 0 },
    { instanceId: "p1-e-shd-spur", defId: "enemy_rail_spur", x: 2, y: 2, rotation: 0 },
    { instanceId: "p1-e-shd-boost", defId: "enemy_adder", x: 2, y: 4, rotation: 0 },
    { instanceId: "p1-e-shd-clamp", defId: "enemy_barrier", x: 2, y: 5, rotation: 0 },
    // Gentle clock on x=0.
    { instanceId: "p1-e-gun-core", defId: "enemy_slow_emitter", x: 0, y: 4, rotation: 0 },
    { instanceId: "p1-e-gun", defId: "enemy_cannon", x: 0, y: 5, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 2 — SHUTTLE 2×: SKIM PING-PONG (5×5, 10M, 99/120 HP).
 *
 * Pre-built 1-Core Clockwork Tower (NO loop — pure two-lane synergy!):
 *
 *        x=0   x=1   x=2   x=3   x=4
 *   y=0   .     .    DMG   SHD    .     DMG (2,0) rot 0 (in S), SHD (3,0) rot 0 (in S)
 *   y=1   .     .   [2×]  [  ]    .     shuttle_doubler (2,1) rot 0: Track A (2,1) & Track B (3,1)
 *   y=2   .     .    MOM   MOM    .     MOM_L (2,2) rot 0, MOM_R (3,2) rot 0
 *   y=3   .     .    SKM ▶ ELB    .     SKM (2,3) rot 0 (main N, skim E), ELB (3,3) rot 1 F (W → N)
 *   y=4   .     .    HVY    .     .     HVY (2,4) primed 3-orb
 *
 * One Heavy Core feeds Skim Pipe: main 2 rides Momentum (+1 = 3) into Track A on tick 3 → DOUBLES
 * to 6 dmg and slides the 2× head right onto Track B! One tick later (tick 4), the skimmed 1 rides
 * Momentum (+1 = 2) into Track B → DOUBLES to ⛨ 4 shield and slides the 2× head RIGHT BACK onto
 * Track A! Catches every rival 4-hit cleanly while firing 6-dmg shots every 3 ticks.
 */
export const PROTO_SHUTTLE_PINGPONG: EncounterDefinition = {
  id: "proto-02-shuttle-pingpong",
  name: "Shuttle 2× · Ping-Pong",
  subtitle: "1-core offense/shield shuttle",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch ONE Heavy Core drive BOTH lanes: the main orb hits Track A (doubling to 6 dmg and kicking the 2× head right), then one tick later the skimmed 1-orb hits Track B (doubling to ⛨ 4 shield and kicking the 2× head right back left!).",
    "Notice the rival fires 4-dmg shots on ticks 5, 8, 11… — your doubled ⛨ 4 shield blocks 100% of them!",
    "Try stretching either lane with Momentum Bends or a Rail Spur from the Bin — notice how if both orbs arrive on the same tick or the wrong order, the shuttle falls out of ping-pong rhythm!",
  ],
  description:
    "Prototype 2 (Shuttle 2× without a loop): a single Heavy Core + Skim Pipe feeds both tracks of Shuttle 2× staggered by 1 tick. The main orb hits Track A first (3 → 6 dmg, kicking the 2× head right), and one tick later the skimmed 1-orb hits Track B (2 → ⛨ 4 shield, kicking the 2× head right back onto Track A). Pure two-lane clockwork!",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 120,
  playerMaxMana: 10,
  playerStarterPieces: [
    { instanceId: "p2s-core", defId: "heavy_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
    { instanceId: "p2s-skim", defId: "skim_pipe", x: 2, y: 3, rotation: 0 },
    { instanceId: "p2s-elb", defId: "elbow_pipe", x: 3, y: 3, rotation: 1, flipped: true },
    { instanceId: "p2s-mom-l", defId: "momentum_straight", x: 2, y: 2, rotation: 0 },
    { instanceId: "p2s-mom-r", defId: "momentum_straight", x: 3, y: 2, rotation: 0 },
    { instanceId: "p2s-shuttle", defId: "shuttle_doubler", x: 2, y: 1, rotation: 0 },
    { instanceId: "p2s-cannon", defId: "rail_cannon", x: 2, y: 0, rotation: 0 },
    { instanceId: "p2s-clamp", defId: "aegis_clamp", x: 3, y: 0, rotation: 0 },
  ],
  playerTrayDefIds: [
    "shuttle_doubler",
    "momentum_bar",
    "momentum_straight",
    "momentum_elbow",
    "momentum_elbow",
    "alternator_gate",
    "splitter_wedge",
    "combiner",
    "booster_coil",
    "pulse_core",
    "elbow_pipe",
    "rail_cannon",
  ],
  enemyInitialPieces: [
    // Fires 4-dmg shots on ticks 5, 8, 11… — perfectly caught by the player's doubled ⛨ 4 shield!
    { instanceId: "p2s-e-core", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "p2s-e-mom", defId: "enemy_momentum_straight", x: 3, y: 1, rotation: 0 },
    { instanceId: "p2s-e-p1", defId: "enemy_conduit", x: 3, y: 2, rotation: 0 },
    { instanceId: "p2s-e-p2", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
    { instanceId: "p2s-e-gun", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 3 — 3-TILE WRAPPER / ECHO FRAME (6×5, 10M, 99/450 HP).
 *
 * Pre-built 12-tick Heavy Echo Reactor (Echo Frame wrapping a 1-tile Doubler):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0   .     .     .     .     .     .
 *   y=1   .     .     .     .     .    DMG    rail_cannon (5,1) rot 0 (in S)
 *   y=2  HVY ▶ CMB ▶ [IN] [2×] [OUT] ▶ SPL    echo_frame (2,2) rot 1 wrapping doubler (3,2) rot 1!
 *   y=3   .    ELB ◀ PIP ◀ PIP ◀ PIP ◀ ELB    12-tick cycle matches Heavy Core cadence 3!
 *   y=4   .     .     .     .     .     .
 */
export const PROTO_WRAPPER: EncounterDefinition = {
  id: "proto-03-wrapper",
  name: "3-Tile Wrapper",
  subtitle: "Slotted Echo Frame loop",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch each orb enter the Echo Frame, cross the slotted 2× Doubler, hop back to +IN, and cross 2× a SECOND time (4× total) — climbing 6 → 18 → 42 → 90 hands-free!",
    "Drag the 2× Doubler right OUT of the Echo Frame's open middle socket and drop in a Momentum Rail (+1 then +2), a Booster Coil (+2 then +2), a Skim Pipe, or an Alternator Gate from the Bin.",
    "Try feeding a second Echo Frame directly from the Pulse Core in the Bin: instead of clashing on tick 3, +IN merges the returning echo with the fresh 2-orb (sum of values) and sends the merged orb through one more time!",
  ],
  description:
    "Prototype 3: the 3-tile Echo Frame occupies its +IN and ⟲×2 caps while leaving the middle cell open as a socket. Orbs leaving the socket hop back to +IN once — merging (sum of values) with any fresh arrival on the same tick instead of clashing! Pull the middle tile out to swap in a Momentum Rail, Booster Coil, Skim Pipe, or Alternator Gate, or test a Pulse Core straight into the spare Echo Frame.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 450,
  playerMaxMana: 10,
  playerStarterPieces: [
    { instanceId: "p2-core", defId: "heavy_core", x: 0, y: 2, rotation: 1, initialOrbs: [{ cellIndex: 0, value: 3 }] },
    { instanceId: "p2-combiner", defId: "combiner", x: 1, y: 2, rotation: 1 },
    { instanceId: "p2-wrapper", defId: "echo_frame", x: 2, y: 2, rotation: 1 },
    { instanceId: "p2-socket-doubler", defId: "doubler", x: 3, y: 2, rotation: 1 },
    { instanceId: "p2-splitter", defId: "splitter_wedge", x: 5, y: 2, rotation: 1 },
    { instanceId: "p2-cannon", defId: "rail_cannon", x: 5, y: 1, rotation: 0 },
    { instanceId: "p2-elbow-br", defId: "elbow_pipe", x: 5, y: 3, rotation: 2 },
    { instanceId: "p2-pipe-1", defId: "straight_pipe", x: 4, y: 3, rotation: 3 },
    { instanceId: "p2-pipe-2", defId: "straight_pipe", x: 3, y: 3, rotation: 3 },
    { instanceId: "p2-pipe-3", defId: "straight_pipe", x: 2, y: 3, rotation: 3 },
    { instanceId: "p2-elbow-bl", defId: "elbow_pipe", x: 1, y: 3, rotation: 3 },
  ],
  playerTrayDefIds: [
    "momentum_straight",
    "momentum_straight",
    "booster_coil",
    "skim_pipe",
    "alternator_gate",
    "straight_pipe",
    "echo_frame",
    "pulse_core",
    "doubler",
    "momentum_elbow",
    "elbow_pipe",
    "aegis_clamp",
    "rail_cannon",
  ],
  enemyInitialPieces: [
    // Sparring shield dummy: ⛨ 6 every 3 ticks.
    { instanceId: "p2-e-shd-core", defId: "enemy_heavy_emitter", x: 5, y: 1, rotation: 0 },
    { instanceId: "p2-e-shd-mom", defId: "enemy_momentum_straight", x: 5, y: 2, rotation: 0 },
    { instanceId: "p2-e-shd-boost", defId: "enemy_adder", x: 5, y: 3, rotation: 0 },
    { instanceId: "p2-e-shd-clamp", defId: "enemy_barrier", x: 5, y: 4, rotation: 0 },
    // Gentle clock on x=0.
    { instanceId: "p2-e-gun-core", defId: "enemy_slow_emitter", x: 0, y: 3, rotation: 0 },
    { instanceId: "p2-e-gun", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 4 — SIPHON · VAULT HEIST (5×5, 12M, 99/120 HP).
 *
 * Rival banks twin Heavy Cores into a Capacitor at (2,1) (safe while charging!),
 * then walks the released 6-orb through a +2 Booster (→ 8-orb) down C3 toward a Cannon.
 *
 * Player's Heavy Core triggers Siphon (2,1) every 3 ticks:
 *   - Tick 3: Capacitor is still charging (stored=6, orb=null) → Siphon misses (bank is safe!).
 *   - Tick 6, 9, 12…: the giant 8-orb rides onto (2,3) → Siphon yanks it whole across the
 *     divider, exits East into Booster Coil (+2 → 10) → Rail Cannon (10 dmg)!
 */
export const PROTO_SIPHON_HEIST: EncounterDefinition = {
  id: "proto-04-siphon-heist",
  name: "Siphon · Vault Heist",
  subtitle: "Steal the rival's giant Capacitor blast",
  difficulty: 1,
  hints: [
    "Hit Space (or A): on Tick 3 your Siphon scans C3 while the rival's Capacitor is still charging (Σ6 inside) and misses — Capacitor storage is safe until release!",
    "On Ticks 6, 9, 12… the rival's released 8-orb steps onto C3 right before their cannon — your Siphon yanks the entire 8-orb across the divider and fires it East through your +2 Booster for 10 damage!",
    "Experiment with the Bin: drop an Armor Plate in front, route the stolen 8-orb into a Combiner or Splitter, or time a Cryo shot alongside it.",
  ],
  description:
    "Prototype 4 (Siphon Vault Heist): the rival banks twin Heavy Cores in a C3 Capacitor and walks the boosted 8-orb down column C3 toward a Rail Cannon. Watch your Siphon miss the safe charging Capacitor on Tick 3, then heist every single released 8-orb whole on Ticks 6, 9, 12… — starving the rival cannon while firing 10-dmg boosted shots back!",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 120,
  playerMaxMana: 12,
  playerStarterPieces: [
    { instanceId: "p4-core", defId: "heavy_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
    { instanceId: "p4-p1", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
    { instanceId: "p4-p2", defId: "straight_pipe", x: 2, y: 2, rotation: 0 },
    { instanceId: "p4-siphon", defId: "siphon", x: 2, y: 1, rotation: 0 },
    { instanceId: "p4-boost", defId: "booster_coil", x: 3, y: 1, rotation: 1 },
    { instanceId: "p4-cannon", defId: "rail_cannon", x: 4, y: 1, rotation: 1 },
  ],
  playerTrayDefIds: [
    "siphon",
    "aegis_clamp",
    "booster_coil",
    "combiner",
    "cryo_rail",
    "armor_block",
    "reflector",
    "splitter_wedge",
    "straight_pipe",
    "elbow_pipe",
    "pulse_core",
    "heavy_core",
  ],
  enemyInitialPieces: [
    // Twin Heavy Cores banking 3+3=6 in Capacitor (2,1), boosted to 8 at (2,2), walking to Cannon (2,4).
    { instanceId: "p4-e-h1", defId: "enemy_heavy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "p4-e-h2", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "p4-e-elb", defId: "enemy_elbow", x: 3, y: 1, rotation: 0 },
    { instanceId: "p4-e-cap", defId: "enemy_capacitor", x: 2, y: 1, rotation: 0 },
    { instanceId: "p4-e-add", defId: "enemy_adder", x: 2, y: 2, rotation: 0 },
    { instanceId: "p4-e-pipe", defId: "enemy_conduit", x: 2, y: 3, rotation: 0 },
    { instanceId: "p4-e-gun", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 },
    // Light side clock on x=0 so combat feels alive.
    { instanceId: "p4-e-side-core", defId: "enemy_slow_emitter", x: 0, y: 3, rotation: 0 },
    { instanceId: "p4-e-side-gun", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 5 — SIPHON · ENEMY BATTERY (5×5, 12M, 99/100 HP).
 *
 * Rival builds 5-orbs (Heavy + Booster) off to the left and walks them down C3
 * toward a Cannon, plus a steady 2-dmg Pulse cannon on C1.
 *
 * Player runs ONE tiny Pulse Core → Siphon (2,1) → Splitter (3,1) → Rail Cannon (3,0) + Aegis Clamp (3,2).
 * Every rival 5-orb entering C3 is stolen whole and split into 3 damage + ⛨ 3 shield!
 */
export const PROTO_SIPHON_BATTERY: EncounterDefinition = {
  id: "proto-05-siphon-battery",
  name: "Siphon · Enemy Battery",
  subtitle: "Power attack & shield off stolen orbs",
  difficulty: 1,
  hints: [
    "Hit Space (or A): your ENTIRE offense and defense runs off ONE Pulse Core triggering Siphon in C3 — every rival 5-orb is stolen whole and split into 3 damage + ⛨ 3 shield!",
    "Watch the rival's C3 cannon stay completely starved (0 shots fired!) while their own 5-orbs fund your shield against their C1 gun.",
    "Try swapping the Splitter for an Alternator Gate or adding a Booster Coil from the Bin to amplify the stolen battery.",
  ],
  description:
    "Prototype 5 (Siphon Enemy Battery): a single Pulse Core triggers Siphon in C3, feeding a Splitter wired into both a Rail Cannon and an Aegis Clamp. Every time the rival's boosted 5-orb enters column C3, your Siphon steals it whole and splits it into 3 damage + ⛨ 3 shield — powering your whole machine off the rival's energy!",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 100,
  playerMaxMana: 12,
  playerStarterPieces: [
    { instanceId: "p5-core", defId: "pulse_core", x: 2, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "p5-pipe", defId: "straight_pipe", x: 2, y: 2, rotation: 0 },
    { instanceId: "p5-siphon", defId: "siphon", x: 2, y: 1, rotation: 0 },
    { instanceId: "p5-split", defId: "splitter_wedge", x: 3, y: 1, rotation: 1 },
    { instanceId: "p5-cannon", defId: "rail_cannon", x: 3, y: 0, rotation: 0 },
    { instanceId: "p5-clamp", defId: "aegis_clamp", x: 3, y: 2, rotation: 2 },
  ],
  playerTrayDefIds: [
    "siphon",
    "splitter_wedge",
    "alternator_gate",
    "booster_coil",
    "aegis_clamp",
    "rail_cannon",
    "armor_block",
    "reflector",
    "straight_pipe",
    "elbow_pipe",
    "pulse_core",
    "heavy_core",
  ],
  enemyInitialPieces: [
    // Heavy + Booster (5-orb) lane walking down C3 toward Cannon (2,4).
    { instanceId: "p5-e-hvy", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "p5-e-add", defId: "enemy_adder", x: 1, y: 1, rotation: 0 },
    { instanceId: "p5-e-elb1", defId: "enemy_elbow", x: 1, y: 2, rotation: 0, flipped: true },
    { instanceId: "p5-e-elb2", defId: "enemy_elbow", x: 2, y: 2, rotation: 3 },
    { instanceId: "p5-e-pipe", defId: "enemy_conduit", x: 2, y: 3, rotation: 0 },
    { instanceId: "p5-e-gun", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 },
    // Steady 2-dmg Pulse cannon on C1.
    { instanceId: "p5-e-pcore", defId: "enemy_emitter", x: 0, y: 3, rotation: 0 },
    { instanceId: "p5-e-pgun", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 6 — REFLECTOR · RETURN TO SENDER (5×5, 12M, 99/80 HP).
 *
 * Rival fires piercing 2-tick Cryo beams straight down C3 at your main engine —
 * with their own Cryo Rail, Booster, and Pulse Core lined up unarmored in C3!
 *
 * Player's Reflector at (2,0) never freezes and bounces every Cryo beam straight back
 * up C3, freezing the rival's entire C3 engine while your own engine runs uninterrupted!
 */
export const PROTO_REFLECTOR_CRYO: EncounterDefinition = {
  id: "proto-06-reflector-cryo",
  name: "Reflector · Return to Sender",
  subtitle: "Bounce piercing Cryo back at the rival",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch the rival's piercing Cryo beam slam into your front-row Reflector on C3 and bounce straight back — freezing their ENTIRE C3 lane while zero of your tiles freeze!",
    "Try dragging the Reflector off C3 (or swapping it for the Armor Plate in the Bin): Armor stops the beam cleanly, while Reflector turns it into counter-offense!",
    "Your Pulse → +2 Booster → Rail Cannon engine runs uninterrupted right behind the Reflector while your C5 Aegis catches the rival's Heavy Cannon.",
  ],
  description:
    "Prototype 6 (Reflector Return to Sender): the rival fires boosted 2-tick piercing Cryo beams down C3 right at your main engine. Your front-row Reflector never freezes — it bounces every Cryo beam straight back up C3 to freeze the rival's own emitter, booster, and Cryo Rail!",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 80,
  playerMaxMana: 12,
  playerStarterPieces: [
    // Front-row Reflector protecting C3 engine behind it.
    { instanceId: "p6-refl", defId: "reflector", x: 2, y: 0, rotation: 0 },
    { instanceId: "p6-cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
    { instanceId: "p6-boost", defId: "booster_coil", x: 2, y: 3, rotation: 0 },
    { instanceId: "p6-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    // Steady shield lane on C5 against rival Heavy Cannon.
    { instanceId: "p6-shd-core", defId: "heavy_core", x: 4, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 3 }] },
    { instanceId: "p6-shd-pipe", defId: "straight_pipe", x: 4, y: 3, rotation: 0 },
    { instanceId: "p6-shd-clamp", defId: "aegis_clamp", x: 4, y: 2, rotation: 0 },
  ],
  playerTrayDefIds: [
    "armor_block",
    "reflector",
    "cryo_rail",
    "siphon",
    "booster_coil",
    "aegis_clamp",
    "rail_cannon",
    "straight_pipe",
    "elbow_pipe",
    "pulse_core",
    "heavy_core",
  ],
  enemyInitialPieces: [
    // Unarmored C3 Cryo lane: Pulse → +2 Booster → Cryo Rail (4-orb = 2-tick piercing freeze!).
    { instanceId: "p6-e-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "p6-e-add", defId: "enemy_adder", x: 2, y: 1, rotation: 0 },
    { instanceId: "p6-e-pipe", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "p6-e-cryo", defId: "enemy_cryo", x: 2, y: 3, rotation: 0 },
    // Heavy cannon pressure on C5.
    { instanceId: "p6-e-hvy", defId: "enemy_heavy_emitter", x: 4, y: 2, rotation: 0 },
    { instanceId: "p6-e-hpipe", defId: "enemy_conduit", x: 4, y: 3, rotation: 0 },
    { instanceId: "p6-e-hgun", defId: "enemy_cannon", x: 4, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 7 — REFLECTOR · COUNTER-HEIST (5×5, 12M, 99/100 HP).
 *
 * Rival fires an Enemy Siphon down C3 trying to pickpocket your boosted C3 engine —
 * while their own Heavy + Booster (5-orb) conveyor rides down C3 right behind their Siphon!
 *
 * Player's Reflector at (2,0) bounces every Rival Siphon back up C3, stealing the rival's
 * own 5-orbs onto (2,0) and outputting them East into Booster Coil (+2 → 7) → Rail Cannon!
 */
export const PROTO_REFLECTOR_HEIST: EncounterDefinition = {
  id: "proto-07-reflector-heist",
  name: "Reflector · Counter-Heist",
  subtitle: "Bounce rival Siphon to loot their 5-orbs",
  difficulty: 1,
  hints: [
    "Hit Space (or A): every time the rival fires their C3 Siphon at your boosted engine, your Reflector bounces the tractor beam straight back — yanking the rival's own 5-orb into your Reflector!",
    "Watch each stolen 5-orb exit East out of your Reflector into your +2 Booster and fire 7 damage back from your second Rail Cannon — zero of your orbs ever get stolen!",
    "Try dragging the Reflector off C3 to feel the rival immediately pickpocket your 4-orbs, or wire the Reflector's East output into a Splitter or Aegis Clamp from the Bin.",
  ],
  description:
    "Prototype 7 (Reflector Counter-Heist): the rival fires a Siphon down C3 trying to pickpocket your boosted engine while their own 5-orb conveyor runs right behind it. Your front-row Reflector bounces every Siphon beam back up C3, stealing their 5-orbs into your Reflector and firing them East through a +2 Booster into a second Rail Cannon!",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 99,
  enemyMaxHp: 100,
  playerMaxMana: 12,
  playerStarterPieces: [
    // Front-row Reflector on C3 wired East into +2 Booster → Rail Cannon for counter-heist loot!
    { instanceId: "p7-refl", defId: "reflector", x: 2, y: 0, rotation: 0 },
    { instanceId: "p7-loot-boost", defId: "booster_coil", x: 3, y: 0, rotation: 1 },
    { instanceId: "p7-loot-gun", defId: "rail_cannon", x: 4, y: 0, rotation: 1 },
    // Player's own boosted engine sitting safely behind the Reflector on C3 (routes West to Cannon).
    { instanceId: "p7-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "p7-boost", defId: "booster_coil", x: 2, y: 3, rotation: 0 },
    { instanceId: "p7-elb", defId: "elbow_pipe", x: 2, y: 2, rotation: 0, flipped: true },
    { instanceId: "p7-gun", defId: "rail_cannon", x: 1, y: 2, rotation: 3 },
  ],
  playerTrayDefIds: [
    "reflector",
    "siphon",
    "armor_block",
    "booster_coil",
    "aegis_clamp",
    "rail_cannon",
    "splitter_wedge",
    "straight_pipe",
    "elbow_pipe",
    "pulse_core",
    "heavy_core",
  ],
  enemyInitialPieces: [
    // Rival Siphon at (2,4) fed from the West every 3 ticks (T3, T6, T9…).
    { instanceId: "p7-e-sp-core", defId: "enemy_slow_emitter", x: 1, y: 3, rotation: 0 },
    { instanceId: "p7-e-sp-elb", defId: "enemy_elbow", x: 1, y: 4, rotation: 0, flipped: true },
    { instanceId: "p7-e-siphon", defId: "enemy_siphon", x: 2, y: 4, rotation: 3 },
    // Rival Heavy + Booster (5-orb) lane walking down C3 right behind their Siphon!
    { instanceId: "p7-e-hvy", defId: "enemy_heavy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "p7-e-add", defId: "enemy_adder", x: 2, y: 1, rotation: 0 },
    { instanceId: "p7-e-pipe", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "p7-e-elb", defId: "enemy_elbow", x: 2, y: 3, rotation: 0, flipped: true },
    { instanceId: "p7-e-gun", defId: "enemy_cannon", x: 3, y: 3, rotation: 3 },
    // Light side clock on C1.
    { instanceId: "p7-e-side-core", defId: "enemy_slow_emitter", x: 0, y: 3, rotation: 0 },
    { instanceId: "p7-e-side-gun", defId: "enemy_cannon", x: 0, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 8 — BOSS · LIVE MIRROR (5×5, 16M, 40/50 HP, `mirrorPlayerFromTurn: 1, mirrorPlayerLag: 1`).
 *
 * Every structural edit you make on Turn T — place, move, rotate, flip, or remove — is mirrored
 * across the center divider onto the boss at the end of Tick T (entering Turn T+1), while untouched
 * tiles keep their live orbs, countdowns, capacitor charge, and freeze timers.
 *
 * You are always **1 turn ahead** of your reflection — anything you build today, you have to face
 * tomorrow! Doing nothing trades 2-dmg shots identically and loses (you hit 0 HP while the boss
 * still has 10 HP left). Exploit your 1-turn lead with Cryo Rail, Booster Coils, Armor/Reflector
 * timing, or Siphoning their 1-turn-lagged orbs!
 */
export const PROTO_LIVE_MIRROR: EncounterDefinition = {
  id: "proto-08-live-mirror",
  name: "Boss · Live Mirror",
  subtitle: "Copies your board 1 turn later",
  difficulty: 1,
  mirrorPlayerFromTurn: 1,
  mirrorPlayerLag: 1,
  hints: [
    "Every piece you place, move, rotate, flip, or remove on Turn T is copied onto the boss at the end of Tick T (entering Turn T+1) — untouched tiles keep their orbs, timers, and freeze.",
    "You are always 1 turn ahead of your reflection, so anything you build today you have to face tomorrow! Drop a Booster Coil or Cryo Rail 1 turn ahead to strike first, or slip an Armor Plate / Reflector in front right before their copied beam fires.",
    "Try building a 1-turn-ahead Cryo lock (Pulse Core → +2 Booster → Cryo Rail in the same column as a Heavy Cannon), or wire a Siphon to hijack the boss's 1-turn-lagged orbs right before they fire!",
  ],
  description:
    "Prototype 8 (Live-Mirror Boss · 1-Turn Lag): every piece you place, move, rotate, flip, or remove on Turn T is mirrored onto the boss at the end of the tick (for Turn T+1), while untouched tiles keep their live orbs, timers, and freeze. You are always 1 turn ahead of your reflection — anything you build today, you have to face tomorrow!",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 40,
  enemyMaxHp: 50,
  playerMaxMana: 16,
  playerStarterPieces: [
    { instanceId: "p8-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "p8-pipe", defId: "straight_pipe", x: 2, y: 3, rotation: 0 },
    { instanceId: "p8-cannon", defId: "rail_cannon", x: 2, y: 2, rotation: 0 },
  ],
  playerTrayDefIds: [
    "cryo_rail",
    "siphon",
    "reflector",
    "armor_block",
    "aegis_clamp",
    "retaliation_core",
    "overflow_core",
    "booster_coil",
    "splitter_wedge",
    "alternator_gate",
    "capacitor",
    "pulse_core",
    "heavy_core",
    "rail_cannon",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 9 — WELD · HIJACK CANNON (5×4, 10M, 99/80 HP).
 *
 * Rival builds boosted 5-orbs (Heavy + Booster) off to the left and walks them down a 2-tile
 * column-2 runway toward a Rail Cannon. Player's single Pulse Core feeds a 2-tile Hijack Cannon
 * (`hijack_cannon`) in col 2: on T3, T7, T9, T13… its welded Siphon yanks every single 5-orb
 * across the divider and shoots it straight out the welded Rail Cannon for 5 damage next tick!
 */
export const PROTO_HIJACK_CANNON: EncounterDefinition = {
  id: "proto-11-hijack-cannon",
  name: "Weld · Hijack Cannon",
  subtitle: "Steal their big orb and shoot it straight back",
  difficulty: 1,
  hints: [
    "Hit Space (or A) and watch your 2-tile Hijack Cannon spanning C3–C4: its left Siphon steals the rival's boosted 5-orb whole, then feeds it East into its welded Rail Cannon to fire 5 damage on the very next tick!",
    "Because the rival's 5-orb spends two ticks walking down C3, your single cadence-2 Pulse Core catches every single 5-orb — their C3 Rail Cannon never fires once.",
    "Experiment with the Bin: drop a second Hijack Cannon, swap in a Heavy Core for exact 3-tick cadence, or test how Armor or a Reflector interacts with the column.",
  ],
  description:
    "Weld Showcase (Hijack Cannon): a 2-tile Siphon welded side-by-side to a Rail Cannon (4M vs 5M separate). Press Space to watch your single Pulse Core yank every rival 5-orb down C3 and fire 5 damage straight back on the next tick!",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 99,
  enemyMaxHp: 80,
  playerMaxMana: 10,
  playerStarterPieces: [
    { instanceId: "p11-core", defId: "pulse_core", x: 2, y: 3, rotation: 0 },
    { instanceId: "p11-hijack", defId: "hijack_cannon", x: 2, y: 2, rotation: 0 },
  ],
  playerTrayDefIds: [
    "hijack_cannon",
    "siphon",
    "reflector",
    "armor_block",
    "booster_coil",
    "aegis_clamp",
    "rail_cannon",
    "pulse_core",
    "heavy_core",
    "straight_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Heavy + Booster (5-orb) lane turning down a 2-tile C3 runway toward Cannon (2,3).
    { instanceId: "p11-e-hvy", defId: "enemy_heavy_emitter", x: 0, y: 1, rotation: 3 },
    { instanceId: "p11-e-add", defId: "enemy_adder", x: 1, y: 1, rotation: 3 },
    { instanceId: "p11-e-elb", defId: "enemy_elbow", x: 2, y: 1, rotation: 3 },
    { instanceId: "p11-e-pipe", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "p11-e-gun", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
    // Gentle side clock on C5 so combat feels alive.
    { instanceId: "p11-e-side-core", defId: "enemy_slow_emitter", x: 4, y: 2, rotation: 0 },
    { instanceId: "p11-e-side-gun", defId: "enemy_cannon", x: 4, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * PROTOTYPE 10 — WELD · LIGHTNING ROD (5×4, 10M, 40/60 HP).
 *
 * Rival fires a heavy 4-dmg Hammer (Pulse Core → +2 Booster → Pipe → Rail Cannon) straight down C3.
 * Without a Lightning Rod, 4 dmg every 2 ticks kills you before your C5 cannon can win.
 * With your 2-tile Lightning Rod (`lightning_rod`) in C3, every 4-dmg hit immediately generates a
 * 4-orb retaliation charge that fires a **boosted 2-tick piercing Cryo beam** up C3 next tick —
 * freezing the rival's entire Hammer column for 2 full ticks and letting your C5 cannon win cleanly!
 */
export const PROTO_LIGHTNING_ROD: EncounterDefinition = {
  id: "proto-12-lightning-rod",
  name: "Weld · Lightning Rod",
  subtitle: "Every hit you take freezes their column",
  difficulty: 1,
  hints: [
    "Hit Space (or A): on Tick 4 the rival's C3 Hammer hits you for 4 HP — and your Lightning Rod's bottom Retaliation Core instantly spawns a 4-orb!",
    "On Tick 5 that 4-orb steps straight into the welded Cryo Rail and fires a boosted 2-tick piercing Cryo beam up C3, freezing their ENTIRE Hammer column for Ticks 6 & 7!",
    "Try dragging the Lightning Rod off C3 to see the rival's uncontested Hammer drain all 40 HP by Tick 22 — or move it to freeze a different column while shielding with Aegis Clamp.",
  ],
  description:
    "Weld Showcase (Lightning Rod): a 2-tile Retaliation Core welded straight beneath a Cryo Rail (4M vs 5M separate). Press Space to watch taking 4 damage from the rival's C3 Hammer trigger a boosted 2-tick Cryo beam straight back up C3 next tick, cutting their Hammer's fire rate in half!",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 40,
  enemyMaxHp: 60,
  playerMaxMana: 10,
  playerStarterPieces: [
    // Lightning Rod in C3: slow_sink at (2,1), reactive_producer at (2,2).
    { instanceId: "p12-rod", defId: "lightning_rod", x: 2, y: 1, rotation: 0 },
    // Side cannon on C5: Pulse Core → +2 Booster → Rail Cannon (4 dmg every 2 ticks).
    { instanceId: "p12-core", defId: "pulse_core", x: 4, y: 3, rotation: 0, initialOrbs: [{ cellIndex: 0, value: 2 }] },
    { instanceId: "p12-boost", defId: "booster_coil", x: 4, y: 2, rotation: 0 },
    { instanceId: "p12-gun", defId: "rail_cannon", x: 4, y: 1, rotation: 0 },
  ],
  playerTrayDefIds: [
    "lightning_rod",
    "retaliation_core",
    "cryo_rail",
    "aegis_clamp",
    "armor_block",
    "reflector",
    "booster_coil",
    "rail_cannon",
    "pulse_core",
    "straight_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Unarmored 4-dmg Hammer straight down C3: Pulse → +2 Booster → Pipe → Cannon.
    { instanceId: "p12-e-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "p12-e-add", defId: "enemy_adder", x: 2, y: 1, rotation: 0 },
    { instanceId: "p12-e-pipe", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "p12-e-gun", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
  ],
  scriptedEvents: [],
};

export const PROTOTYPE_ENCOUNTERS: readonly EncounterDefinition[] = [
  PROTO_SHUTTLE_LOOP,
  PROTO_SHUTTLE_PINGPONG,
  PROTO_WRAPPER,
  PROTO_SIPHON_HEIST,
  PROTO_SIPHON_BATTERY,
  PROTO_REFLECTOR_CRYO,
  PROTO_REFLECTOR_HEIST,
  PROTO_LIVE_MIRROR,
  PROTO_HIJACK_CANNON,
  PROTO_LIGHTNING_ROD,
];

// ---------------------------------------------------------------------------
// Reflector Audition (Playable Puzzles)
// ---------------------------------------------------------------------------

/**
 * AUDITION 1 — THE MISSING BEAT (4×4, 5M, 17/8 HP).
 *
 * Rival shields 2 on every even tick (x=0 short lane) AND every odd tick (x=1..3 long lane),
 * covering every beat while firing a Heavy Cannon (3 dmg every 3 ticks) on x=3 and a Cryo Rail
 * down x=1 on even ticks.
 *
 * Bouncing the x=1 Cryo beam with a Reflector freezes the rival's long-feed Clamp on even ticks
 * so its arriving odd-tick orb fires one beat late (on the even beat alongside the short Clamp),
 * leaving odd ticks completely unshielded for the player's Rail Cannon.
 */
export const MISSING_BEAT: EncounterDefinition = {
  id: "proto-reflector-missing-beat",
  name: "The Missing Beat",
  subtitle: "Two shields cover every beat. Make them cover the same one.",
  difficulty: 1,
  hints: [
    "Watch the Clamps on ticks 2 and 3. Which one takes the long feed?",
    "A frozen Clamp holds its arriving orb. When it thaws, the shield comes up one beat late.",
    "Put the Reflector in front of your Cannon in column 2. Turn the Core’s eastbound shot north with an Elbow, then fill the gap below the Cannon.",
  ],
  description:
    "Follow the two shield feeds. One Clamp has a pipe in front of it and shares a column with a Cryo Rail. Your Cannon has a clear shot if you can make those Clamps fire together.",
  boardWidth: 4,
  boardHeight: 4,
  playerMaxHp: 17,
  enemyMaxHp: 8,
  playerMaxMana: 5,
  playerStarterPieces: [
    { instanceId: "mb-core", defId: "pulse_core", x: 0, y: 3, rotation: 1, locked: true },
    { instanceId: "mb-cannon", defId: "rail_cannon", x: 1, y: 1, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["reflector", "straight_pipe", "elbow_pipe"],
  enemyInitialPieces: [
    { instanceId: "mb-e-shd1-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "mb-e-shd1-clamp", defId: "enemy_barrier", x: 0, y: 1, rotation: 0 },
    { instanceId: "mb-e-shd2-core", defId: "enemy_emitter", x: 3, y: 3, rotation: 1 },
    { instanceId: "mb-e-shd2-pipe", defId: "enemy_conduit", x: 2, y: 3, rotation: 1 },
    { instanceId: "mb-e-shd2-clamp", defId: "enemy_barrier", x: 1, y: 3, rotation: 1 },
    { instanceId: "mb-e-cryo-core", defId: "enemy_emitter", x: 2, y: 1, rotation: 1 },
    { instanceId: "mb-e-cryo", defId: "enemy_cryo", x: 1, y: 1, rotation: 1 },
    { instanceId: "mb-e-gun-core", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "mb-e-gun", defId: "enemy_cannon", x: 3, y: 1, rotation: 0 },
  ],
  scriptedEvents: [],
};

/**
 * AUDITION 2 — SLEIGHT OF HAND (4×4, 4M, 6/18 HP).
 *
 * Twin rival Siphons fire every 3 ticks down x=1 (empty player column) and x=3 (player Aegis lane).
 * Behind the rival's left Siphon sits their Heavy + Booster 5-orb barrel. Mirroring x=1 steals
 * their 5-orb straight into a Rail Cannon while Armor on x=3 stops the right Siphon cheaply.
 */
export const PROTO_REFLECTOR_SLEIGHT: EncounterDefinition = {
  id: "proto-09-reflector-sleight",
  name: "Sleight of Hand",
  subtitle: "Their beam, your bullet",
  difficulty: 2,
  hints: [
    "You have no gun, and the rival has two Siphons. The right one robs your Aegis lane. The left one fires at your EMPTY second column and finds nothing. Watch what sits in THEIR column right behind that left Siphon every time it fires.",
    "A Reflector bounces a Siphon beam straight back up the column, and the beam then robs whatever the rival has resting there. Behind the left Siphon is their Heavy + Booster barrel, which holds a 5-orb on every Siphon tick. Mirror that column and aim the Reflector's side port at a Rail Cannon. Armor is the cheap fix for the right Siphon: it only needs to block.",
    "Turn 1 (4 mana): put the Reflector at the front of your second column (x=1, y=0), facing East, and the Armor Block at the front of your Aegis column (x=3, y=0). Turn 2: put the Rail Cannon right of the Reflector (x=2, y=0), rotated so its input faces West. Every 3 ticks you steal their 5-orb and fire it back, and they never land a hit.",
  ],
  description:
    "The rival's twin Siphons fire every 3 ticks. The right one picks your Aegis lane's pocket, and the left one scans your empty second column and comes up dry. Right behind that 'harmless' left Siphon, their Heavy Core + Booster barrel carries a 5-orb straight into a Rail Cannon. You have no weapon of your own. Put a mirror where their beam is missing, rob their barrel with their own Siphon, and fire their bullets back at them.",
  boardWidth: 4,
  boardHeight: 4,
  playerMaxHp: 6,
  enemyMaxHp: 18,
  playerMaxMana: 4,
  playerStarterPieces: [
    { instanceId: "p9-core", defId: "pulse_core", x: 3, y: 3, rotation: 0, locked: true },
    { instanceId: "p9-pipe", defId: "straight_pipe", x: 3, y: 2, rotation: 0, locked: true },
    { instanceId: "p9-clamp", defId: "aegis_clamp", x: 3, y: 1, rotation: 0, locked: true },
  ],
  playerTrayDefIds: ["reflector", "armor_block", "rail_cannon", "elbow_pipe", "straight_pipe"],
  enemyInitialPieces: [
    { instanceId: "p9-e-hvy", defId: "enemy_heavy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "p9-e-add", defId: "enemy_adder", x: 1, y: 1, rotation: 0 },
    { instanceId: "p9-e-elb", defId: "enemy_elbow", x: 1, y: 2, rotation: 0 },
    { instanceId: "p9-e-gun-l", defId: "enemy_cannon", x: 0, y: 2, rotation: 1 },
    { instanceId: "p9-e-feed", defId: "enemy_slow_emitter", x: 2, y: 2, rotation: 0 },
    { instanceId: "p9-e-split", defId: "enemy_splitter", x: 2, y: 3, rotation: 0 },
    { instanceId: "p9-e-siphon-l", defId: "enemy_siphon", x: 1, y: 3, rotation: 1 },
    { instanceId: "p9-e-siphon-r", defId: "enemy_siphon", x: 3, y: 3, rotation: 3, flipped: true },
    { instanceId: "p9-e-gun-r", defId: "enemy_cannon", x: 3, y: 2, rotation: 2 },
  ],
  scriptedEvents: [],
};

/**
 * AUDITION 3 — HOUSE MONEY (5×4, 5M, 15/16 HP).
 *
 * Open-ended Reflector puzzle with one mirror and one Armor Block between two rival beam columns:
 * x=1 fires a Siphon just as a 4-orb rolls off the rival's shield-supply Booster, while x=3 fires
 * Cryo down the same column as the rival's 4-damage gun deck. Supports multiple winning lines
 * (Heist Burst, Shield Heist, Live Rotate Bank-Shot, and Gun Jam).
 */
export const HOUSE_MONEY: EncounterDefinition = {
  id: "proto-reflector-house-money",
  name: "House Money",
  subtitle: "One mirror between the shield supply and the gun deck",
  difficulty: 3,
  hints: [
    "Step through tick 2. Find the 4-orb headed for the rival Clamp, then look down the column of the rival gun.",
    "Returning the Siphon buys a 4-orb every even tick. Sent straight to your Clamp, it arrives on the same tick as their 4-damage shot.",
    "Try a west-facing Reflector in column 2 with a Clamp on its left and a Cannon above. Or Armor your Core in column 2, reflect Cryo in column 4, and feed a short boosted Cannon line.",
  ],
  description:
    "The rival Siphon fires just as a 4-orb rolls off their Booster. Their Cryo Rail shares a column with their main gun. You have one Reflector, one Armor Block, and time to choose what happens to the next shot.",
  boardWidth: 5,
  boardHeight: 4,
  playerMaxHp: 15,
  enemyMaxHp: 16,
  playerMaxMana: 5,
  playerStarterPieces: [
    { instanceId: "hm-core", defId: "pulse_core", x: 1, y: 3, rotation: 1, locked: true },
    { instanceId: "hm-cannon", defId: "rail_cannon", x: 4, y: 3, rotation: 1, locked: true },
  ],
  playerTrayDefIds: ["reflector", "armor_block", "booster_coil", "straight_pipe", "rail_cannon", "aegis_clamp"],
  enemyInitialPieces: [
    { instanceId: "hm-e-sph-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 3 },
    { instanceId: "hm-e-siphon", defId: "enemy_siphon", x: 1, y: 0, rotation: 3 },
    { instanceId: "hm-e-sph-gun", defId: "enemy_cannon", x: 1, y: 1, rotation: 0 },
    { instanceId: "hm-e-shd-core", defId: "enemy_emitter", x: 0, y: 2, rotation: 3 },
    { instanceId: "hm-e-shd-add", defId: "enemy_adder", x: 1, y: 2, rotation: 3 },
    { instanceId: "hm-e-shd-clamp", defId: "enemy_barrier", x: 2, y: 2, rotation: 3 },
    { instanceId: "hm-e-gun-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "hm-e-gun-add", defId: "enemy_adder", x: 3, y: 1, rotation: 0 },
    { instanceId: "hm-e-gun", defId: "enemy_cannon", x: 3, y: 2, rotation: 0 },
    { instanceId: "hm-e-cryo-core", defId: "enemy_emitter", x: 4, y: 3, rotation: 1 },
    { instanceId: "hm-e-cryo", defId: "enemy_cryo", x: 3, y: 3, rotation: 1 },
  ],
  scriptedEvents: [],
};

/**
 * AUDITION 4 — HALL OF MIRRORS (5×5, 5M, 16/30 HP).
 *
 * Zero player Cores: every orb fired is stolen via Reflectors. The rival runs a Hammer (6-orb
 * Core Doubler) on x=1 behind a Cryo turret, a 2-tick Boost Cryo on x=2, and a Vault (5-orb
 * Heavy + Booster) on x=3 behind a Siphon turret. On turn 10 the x=1 and x=3 turrets swap,
 * turning the left mirror into a Hammer-heist gun and the right mirror into a Vault freezer.
 */
export const PROTO_REFLECTOR_HALL: EncounterDefinition = {
  id: "proto-10-reflector-hall",
  name: "Hall of Mirrors",
  subtitle: "Their machine is your engine",
  difficulty: 4,
  hints: [
    "You have no Core. Every orb you fire will be one you stole. The rival runs three towers: a Hammer (6s) on the left with a Cryo turret behind it, a Vault (5s) on the right with a Siphon turret behind it, and a 2-tick Cryo in the middle. A Reflector's payoff depends on what sits in THEIR column behind the beam it bounces.",
    "Mirror both tower columns. On the Hammer column, the bounced Cryo freezes their whole Hammer barrel. On the Vault column, the bounced Siphon robs every 5-orb. Save the Armor for the middle column, where nothing of theirs is worth bouncing into. Route BOTH Reflectors' side ports into your single Rail Cannon, because on turn 10 the turrets swap and your loot starts coming from the OTHER mirror.",
    "T1: Reflector at (3,2) facing West, Armor at (2,0). T2: Reflector at (1,3) facing East, Rail Cannon at (2,1). T3: Combiner at (2,2) and an Elbow at (2,3) turning West → North. After the swap, the left mirror steals Hammer orbs straight into the same Combiner. Alternative: mirrors at (1,1)/(3,1) flank a Cannon at (2,1), then rotate the Cannon West on turn 10.",
  ],
  description:
    "You have no Core, only mirrors. The Hall fires a Cryo down its Hammer column, a Siphon down its Vault column, and a 2-tick Cryo down the middle. Bounce the Cryo to freeze their own Hammer and bounce the Siphon to rob their Vault. On turn 10 the turrets swap columns. A mirror bets on a column, not a beam, so the same mirrors keep paying off — as long as both feed your one Rail Cannon.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 16,
  enemyMaxHp: 30,
  playerMaxMana: 5,
  playerStarterPieces: [],
  playerTrayDefIds: [
    "reflector",
    "reflector",
    "armor_block",
    "combiner",
    "rail_cannon",
    "elbow_pipe",
    "elbow_pipe",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    { instanceId: "p10-e-turret-l-feed", defId: "enemy_emitter", x: 0, y: 0, rotation: 3 },
    { instanceId: "p10-e-turret-l", defId: "enemy_cryo", x: 1, y: 0, rotation: 3 },
    { instanceId: "p10-e-hammer", defId: "enemy_core_doubler", x: 1, y: 1, rotation: 0 },
    { instanceId: "p10-e-hammer-pipe", defId: "enemy_conduit", x: 1, y: 3, rotation: 0 },
    { instanceId: "p10-e-hammer-gun", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 },
    { instanceId: "p10-e-mid-feed", defId: "enemy_slow_emitter", x: 2, y: 2, rotation: 0 },
    { instanceId: "p10-e-mid-cryo", defId: "enemy_boost_cryo", x: 2, y: 3, rotation: 0 },
    { instanceId: "p10-e-vault", defId: "enemy_heavy_emitter", x: 3, y: 1, rotation: 0 },
    { instanceId: "p10-e-vault-add", defId: "enemy_adder", x: 3, y: 2, rotation: 0 },
    { instanceId: "p10-e-vault-pipe", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
    { instanceId: "p10-e-vault-gun", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },
    { instanceId: "p10-e-turret-r-feed", defId: "enemy_slow_emitter", x: 4, y: 0, rotation: 1 },
    { instanceId: "p10-e-turret-r", defId: "enemy_siphon", x: 3, y: 0, rotation: 1 },
  ],
  scriptedEvents: (
    [
      { type: "remove_piece", instanceId: "p10-e-turret-l" },
      { type: "remove_piece", instanceId: "p10-e-turret-r" },
      {
        type: "place_piece",
        piece: { instanceId: "p10-e-turret-l2", defId: "enemy_siphon", x: 1, y: 0, rotation: 3 },
      },
      {
        type: "place_piece",
        piece: { instanceId: "p10-e-turret-r2", defId: "enemy_cryo", x: 3, y: 0, rotation: 1 },
      },
    ] as const
  ).map((action) => ({
    turn: 10,
    announcement:
      "The Hall turns! Its turrets trade places: the Siphon now fires down the Hammer's column and the Cryo down the Vault's column.",
    action,
  })),
};

export const REFLECTOR_AUDITION_ENCOUNTERS: readonly EncounterDefinition[] = [
  MISSING_BEAT,
  PROTO_REFLECTOR_SLEIGHT,
  HOUSE_MONEY,
  PROTO_REFLECTOR_HALL,
];
