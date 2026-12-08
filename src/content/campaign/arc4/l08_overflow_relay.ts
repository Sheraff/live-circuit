import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 4 · LEVEL 8 — OVERFLOW RELAY (Veteran Intro, M 5×5, target 14–22 ticks).
 *
 * Aha: "Many Aegis Clamps across the board all teleport into one Overflow Core —
 *       both a wireless portal AND a combiner, while my stacked shields make me
 *       nearly untouchable on the heavy volley beat."
 *
 * Engine truths:
 *   1. Wireless multi-source teleport + combiner: every `Aegis Clamp` that receives
 *      an orb on tick T adds into `delta.playerShieldGained`. In Step 6, `Overflow Core`
 *      emits ONE consolidated orb worth `shieldGained − damageBlocked` — wirelessly
 *      teleporting and summing scattered isolated lanes without any pipe or `Combiner`.
 *   2. Incoming fire eats directly out of your wireless payload: The Bastion's `4`-dmg
 *      even-tick barrage hits on the exact same beat as your wing clamps (`4, 6, 8, 10…`),
 *      so 1 Clamp (`⛨ 4`) yields `0` surplus, 2 Clamps (`⛨ 8`) yield `4` surplus (still
 *      bouncing off the armored `⛨ 6` Shield Wall), and 3 synced Clamps (`⛨ 10` or `⛨ 12`)
 *      block every barrage shot (`0` HP lost!) while teleporting a `6`- or `8`-orb payload
 *      straight to your `Overflow Core` on the open relay deck.
 *
 * Player board (5×5, flows North, y=0 = front row facing The Bastion):
 *
 *        x=0    x=1    x=2    x=3    x=4
 *   y=0   .      .      .      .      .
 *   y=1   █      .      .      .      █     █ = 8 blocked pylons sealing two wing bunkers
 *   y=2   .      █      .      █      .     Left bunker (0,2):  PLS(0,4) → +2(0,3) delivers 4 on even ticks
 *   y=3  +2      █      .      █     +2     Right bunker (4,2): PLS(4,4) → +2(4,3) delivers 4 on even ticks
 *   y=4  PLS     █     PLS     █     PLS    Center bay (2,4):   PLS(2,4) delivers 2 on odd ticks
 *                                                               (or 2/4 on even ticks via Pipe/Booster)
 *
 * Lean Curated Bin (10 cards: 9 non-pipe cards + 1 `straight_pipe`, 4 mana/turn;
 * EVERY non-pipe card passes strict single-card deletion):
 *   `Overflow Core` (3M), `Aegis Clamp` ×3 (2M each), `Rail Cannon` (2M),
 *   `Booster Coil` (2M), `Capacitor` (2M), `Cryo Rail` (2M), `Armor Block` (1M),
 *   `Straight Pipe` (1M).
 *
 * Verified winning builds (ALL 14–22 ticks, ALL positive HP, ALL zero player clashes):
 *   1. Hint-3 Boosted 3-Clamp Wireless Bus (`Aegis Clamp` ×3 + `Booster` in center + `Armor (2,0)` +
 *      `Overflow (1,1) → Cannon (1,0)`): **Victory on tick 19 (`4/22` HP)**; sums `4 + 4 + 4 = ⛨ 12`
 *      on every even tick, blocking every 4-dmg barrage (`0` HP lost) and teleporting consolidated `8`-orbs.
 *   2. 3-Clamp Capacitor Bus (NO `Booster Coil`; `Straight Pipe` in center → `⛨ 10`, surplus `6` →
 *      `Overflow → Capacitor (12) → Cannon`): **Victory on tick 16 (`8/22` HP)**.
 *   3. 2-Clamp Cryo Barrage Suppression (NO 3rd Clamp; `Booster → Cryo Rail` perma-freezes Col 2 so
 *      wing clamps teleport untouched `8`-orbs): **Victory on tick 21 (`2/22` HP)**.
 *   4. 2-Clamp Boosted Capacitor Bus (`⛨ 8`, surplus `4` → `Overflow → Booster (6) → Capacitor (12) →
 *      Cannon`): **Victory on tick 17 (`6/22` HP)**.
 *
 * Rival — *The Bastion* (static, 5×5, flows South, y=4 = front row; 100% honest
 * `rivalTwin` hardware ONLY, ZERO clashes, ZERO spills):
 *
 *        x=0     x=1     x=2     x=3     x=4
 *   y=0  PLS▼    PLS▼    PLS▼    PLS▼    PLS▼   Col 0: Armored Even Wall  (⛨ 6 on 4,6,8,10…)
 *   y=1  2×▼     PIPE▼   +2▼     PIPE▼   2×▼    Col 1: Odd Chip (2 dmg on 3,5,7,9…) + Cryo feeder
 *   y=2  +2▼     DMG     PIPE▼   SHD     SHD    Col 2: Unarmored Even Barrage (4 dmg on 4,6,8,10…)
 *   y=3  SHD      .      DMG      .       .            + Col 2 Cryo (fires 2,4,6,8… → freezes odd ticks)
 *   y=4  BLK     PLS▶    SLW(W)  BLK     BLK    Col 3+4: Armored Odd Wall (⛨ 2 + ⛨ 4 = ⛨ 6 on 3,5,7,9…)
 */
export const ARC4_L08_OVERFLOW_RELAY: EncounterDefinition = {
  id: "arc4-08-overflow-relay",
  name: "Overflow Relay",
  subtitle: "Wireless shield bus",
  difficulty: 3,
  arcId: "arc-4",
  levelIndex: 8,
  levelKind: "intro",
  hints: [
    "Run a few ticks and rewind to read The Bastion. Its armored outer lanes hold a continuous ⛨ 6 Shield Wall on every tick from tick 3 onward, so no single lane or bare Rail Cannon can ever scratch it. Meanwhile its middle column fires a 4-damage barrage on every even tick alongside a Cryo beam that freezes your middle bay on every odd tick, and its second column fires 2-damage odd-tick chip.",
    "Your left and right boosted Pulse Cores are sealed inside separate pylon bunkers with no way to pipe them together — so use Aegis Clamps as wireless transmitters and Overflow Core as both teleporter and combiner. Every Aegis Clamp firing on the same even tick adds into one shield pool, blocking the 4-damage barrage completely while teleporting the unused surplus straight into Overflow Core as one big orb. Guard your middle bay with Armor Block, then either sync a third Aegis Clamp on the even beat (boosted straight into Rail Cannon, or piped into Capacitor and Rail Cannon) or freeze the rival's middle barrage with a boosted Cryo Rail so your two wing clamps teleport their full payload.",
    "Turn 1: place an Aegis Clamp in the open cell of your left bunker and a second Aegis Clamp in the open cell of your right bunker. Turn 2: place your Armor Block at the very front of the middle column to stop the Cryo beam, and your Booster Coil directly in front of your middle Pulse Core. Turn 3: place your third Aegis Clamp directly in front of that Booster Coil (so all three bays raise ⛨ 12 together on every even tick), and your Rail Cannon at the very front of the second column from the left. Turn 4: place your Overflow Core directly behind that Rail Cannon — every even tick blocks the barrage cleanly and teleports a consolidated 8-orb straight into your Rail Cannon.",
  ],
  description:
    "Pylon bunkers isolate your boosted wing Pulse Cores from your middle bay, while The Bastion holds an armored continuous ⛨ 6 Shield Wall and fires a heavy even-tick barrage plus a Cryo beam down the center. Wire multiple Aegis Clamps across the board so they block the barrage and wirelessly teleport their combined surplus straight into one Overflow Core on the open deck.",
  boardWidth: 5,
  boardHeight: 5,
  playerBlockedCells: [
    { x: 0, y: 1 },
    { x: 1, y: 2 },
    { x: 1, y: 3 },
    { x: 1, y: 4 },
    { x: 4, y: 1 },
    { x: 3, y: 2 },
    { x: 3, y: 3 },
    { x: 3, y: 4 },
  ],
  playerMaxHp: 22,
  enemyMaxHp: 16,
  playerMaxMana: 4,
  playerStarterPieces: [
    // Left sealed bunker: Pulse Core (0,4) → Booster Coil (0,3) → delivers 4 into (0,2) on even ticks 4, 6, 8…
    { instanceId: "a4l08r-left-core", defId: "pulse_core", x: 0, y: 4, rotation: 0, locked: true },
    { instanceId: "a4l08r-left-boost", defId: "booster_coil", x: 0, y: 3, rotation: 0, locked: true },
    // Center bay: Pulse Core (2,4) → delivers 2 into (2,3) on odd ticks 3, 5, 7…
    { instanceId: "a4l08r-mid-core", defId: "pulse_core", x: 2, y: 4, rotation: 0, locked: true },
    // Right sealed bunker: Pulse Core (4,4) → Booster Coil (4,3) → delivers 4 into (4,2) on even ticks 4, 6, 8…
    { instanceId: "a4l08r-right-core", defId: "pulse_core", x: 4, y: 4, rotation: 0, locked: true },
    { instanceId: "a4l08r-right-boost", defId: "booster_coil", x: 4, y: 3, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "overflow_core",
    "aegis_clamp",
    "aegis_clamp",
    "aegis_clamp",
    "rail_cannon",
    "booster_coil",
    "capacitor",
    "cryo_rail",
    "armor_block",
    "straight_pipe",
  ],
  enemyInitialPieces: [
    // Col 0: Armored Even Shield Wall (⛨ 6 on even ticks 4, 6, 8, 10…)
    { instanceId: "a4l08r-e-ewall-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    { instanceId: "a4l08r-e-ewall-2x", defId: "enemy_multiplier", x: 0, y: 1, rotation: 0 },
    { instanceId: "a4l08r-e-ewall-add", defId: "enemy_adder", x: 0, y: 2, rotation: 0 },
    { instanceId: "a4l08r-e-ewall-shd", defId: "enemy_barrier", x: 0, y: 3, rotation: 0 },
    { instanceId: "a4l08r-e-ewall-blk", defId: "enemy_spacer", x: 0, y: 4, rotation: 0 },

    // Col 1: Odd-Tick Chip (2 dmg on odd ticks 3, 5, 7, 9…) + Col-2 Cryo feeder
    { instanceId: "a4l08r-e-chip-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 0 },
    { instanceId: "a4l08r-e-chip-pipe", defId: "enemy_conduit", x: 1, y: 1, rotation: 0 },
    { instanceId: "a4l08r-e-chip-dmg", defId: "enemy_cannon", x: 1, y: 2, rotation: 0 },
    { instanceId: "a4l08r-e-cryo-feed", defId: "enemy_emitter", x: 1, y: 4, rotation: 3 },

    // Col 2: Unarmored Even-Tick Barrage (4 dmg on even ticks 4, 6, 8, 10…) + Col-2 Cryo (fires 2, 4, 6, 8…)
    { instanceId: "a4l08r-e-barrage-core", defId: "enemy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a4l08r-e-barrage-add", defId: "enemy_adder", x: 2, y: 1, rotation: 0 },
    { instanceId: "a4l08r-e-barrage-pipe", defId: "enemy_conduit", x: 2, y: 2, rotation: 0 },
    { instanceId: "a4l08r-e-barrage-dmg", defId: "enemy_cannon", x: 2, y: 3, rotation: 0 },
    { instanceId: "a4l08r-e-cryo", defId: "enemy_cryo", x: 2, y: 4, rotation: 3 },

    // Col 3: Armored Odd Shield Wall Part B (⛨ 2 on odd ticks 3, 5, 7, 9…)
    { instanceId: "a4l08r-e-owallb-core", defId: "enemy_emitter", x: 3, y: 0, rotation: 0 },
    { instanceId: "a4l08r-e-owallb-pipe", defId: "enemy_conduit", x: 3, y: 1, rotation: 0 },
    { instanceId: "a4l08r-e-owallb-shd", defId: "enemy_barrier", x: 3, y: 2, rotation: 0 },
    { instanceId: "a4l08r-e-owallb-blk", defId: "enemy_spacer", x: 3, y: 4, rotation: 0 },

    // Col 4: Armored Odd Shield Wall Part A (⛨ 4 on odd ticks 3, 5, 7, 9…; 4 + 2 = ⛨ 6)
    { instanceId: "a4l08r-e-owalla-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 0 },
    { instanceId: "a4l08r-e-owalla-2x", defId: "enemy_multiplier", x: 4, y: 1, rotation: 0 },
    { instanceId: "a4l08r-e-owalla-shd", defId: "enemy_barrier", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l08r-e-owalla-blk", defId: "enemy_spacer", x: 4, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
