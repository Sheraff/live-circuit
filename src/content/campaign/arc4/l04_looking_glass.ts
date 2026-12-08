import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 4 · LEVEL 4 — LOOKING GLASS (Veteran Intro, M 5×5, target 14–22 ticks).
 *
 * Aha: "A Reflector is a free feed, a Cryo counter, and a shield wall all at once —
 * merge BOTH stolen wing feeds in lockstep, then alternate between bracing for the Sniper's
 * slowed 6-damage blast and punching boosted 7-orbs past its continuous ⛨ 5 Shield Wall."
 *
 * Player board (5×5, flows North, y=0 = front row): completely open, ZERO player Cores.
 * Every single orb you route comes from bouncing The Sniper's twin wing Siphon beams back
 * into its own loaded barrels (`3`-orb left, `2`-orb right), while a third Reflector at the
 * front of the middle column bounces Cryo back into the Sniper's Heavy gun AND shields your
 * central spine.
 *
 * Lean Bin (11 cards, 6 mana/turn — EVERY non-pipe card passes strict single-card deletion
 * flipping Victory → literal Defeat):
 *   `Reflector` ×3 (3M each), `Combiner` (2M), `Alternator Gate` (2M),
 *   `Booster Coil` (2M), `Aegis Clamp` (2M), `Rail Cannon` (2M), `Elbow Pipe` ×3 (1M each).
 *
 * Rival — *The Sniper* (5×5, flows South, y=4 = front row). 100% honest `rivalTwin` hardware,
 * including a pure-primitive 2×1 horizontal `enemy_hijack_cannon` (weld tease +2 for L06 ★):
 *
 *        x=0          x=1          x=2          x=3          x=4
 *   y=0  [H-DMG ◀]    [H-SPH ◀]    HVY▼         SPH(S)       PLS▼
 *   y=1  PLS▼         PLS▲         SLW(N)       PLS▲         PIPE▼ [init:2]
 *   y=2  MOM▼ (+1→3)  PLS▼         HVY▼         PLS▼         MOM▼ (+1→3)
 *   y=3  MOM▼ (+2→5)  MOM▼ (+1→3)  2×▼          PIPE▼        MOM▼ (+2→5)
 *   y=4  SHD(N)       DMG(N)       DMG(N)       DMG(N)       SHD(N)
 *        [even ⛨ 5]                                          [odd ⛨ 5 from T3]
 *
 *   - Outer flanks (cols 0 & 4): Continuous `⛨ 5` Shield Wall on EVERY tick from T3 onward
 *     (col 4 fires `⛨ 5` on odd ticks `T3, T5, T7…`; col 0 fires `⛨ 5` on even ticks `T4, T6, T8…`).
 *     ANY single-Reflector stick (`3 + 2 = 5` or `2 + 2 = 4`) OR un-boosted Combiner (`3 + 2 = 5`)
 *     deals literally ZERO damage against `⛨ 5`!
 *   - Left wing (cols 0–1): Pure-primitive `2×1` horizontal `enemy_hijack_cannon` (`(1,0)` Siphon
 *     welded to `(0,0)` Cannon) fed by `PLS▲ (1,1)` + loaded `3`-orb barrel (`PLS → MOM → DMG`).
 *     Reflecting Siphon steals the `3`-orb every even tick (`T2, T4, T6…`) AND disarms `(1,4)`.
 *   - Right wing (col 3): `enemy_siphon` at `(3,0)` fed by `PLS▲ (3,1)` + loaded `2`-orb barrel
 *     (`PLS → PIPE → DMG`). Reflecting Siphon steals the `2`-orb every even tick AND disarms `(3,4)`.
 *   - Unarmored middle column (col 2): `HVY → SLW` Cryo + heavy `HVY → 2× → DMG` (`6` dmg) Sniper.
 *     Unreflected, it freezes your central bridge and fires `6` dmg every 3 ticks (`T3, T6, T9…`).
 *     Bouncing Cryo with a front Reflector freezes col 2 every 4th tick (`T3, T7, T11…`), locking
 *     the Sniper onto a crisp 4-tick beat (`T4, T8, T12, T16, T20`) while shielding every tile behind it!
 *     Because your merged `5`-orb shield absorbs `5` of the `6` dmg (bleeding `1` chip HP every 4 ticks),
 *     stalling without piercing the Wall loses cleanly on T24 — every offensive & defensive card is mandatory!
 *
 * Intended Hint-3 Center-Spine Machine (wins cleanly on Tick 20 at 1/11 HP, 0 clashes):
 *
 *        x=0   x=1    x=2    x=3    x=4
 *   y=0   .     .    RFL      .      .     Front Reflector bounces Cryo & shields central spine
 *   y=1   .   RFL▶   ELB▼   RFL▼     .     Left (3) & right (2) mirrors steal in lockstep (2 hops each)
 *   y=2   .     .    CMB▼   ELB◀     .     Combiner merges 3 + 2 = 5 on T4, T6, T8…
 *   y=3   .   SHD◀   ALT▼     .      .     Alternator: 1st beat → back row (+2 → DMG = 7 vs ⛨ 5 = 2 dmg);
 *   y=4   .     .    ELB▶   +2▶    DMG◀    2nd beat → Aegis Clamp (⛨ 5 on T8, T12, T16, T20 cuts Sniper 6→1!)
 */
export const ARC4_L04_LOOKING_GLASS: EncounterDefinition = {
  id: "arc4-04-looking-glass",
  name: "Looking Glass",
  subtitle: "Aim their own beams",
  difficulty: 2,
  arcId: "arc-4",
  levelIndex: 4,
  levelKind: "intro",
  hints: [
    "Run a few ticks and study all five columns of The Sniper, then rewind. Both outer edges pulse a continuous ⛨ 5 Shield Wall on every tick (right edge on odd ticks, left edge on even ticks), so no single stolen orb — even the left wing's 3-orb boosted to 5 — can scratch it. Both inner-wing towers fire Siphon down loaded barrels (a welded Hijack Cannon over a 3-orb Momentum barrel on the left wing, and a Siphon over a 2-orb barrel on the right wing), while the unarmored middle column fires Cryo and a 6-damage Heavy Sniper.",
    "Use all three Reflectors across the middle three columns so every power shines at once: the front middle Reflector bounces Cryo back into the Sniper (locking its 6-damage blasts to every fourth tick) and shields the entire middle column behind it, while both wing Reflectors steal the 3-orb and 2-orb simultaneously and disarm both wing cannons. Route BOTH wing mirrors into your Combiner in the exact same number of hops (2 hops each) so they merge into a 5-orb every two ticks, then feed an Alternator Gate that sends the first beat through your Booster Coil into your Rail Cannon (7 breaks the ⛨ 5 Wall for 2 damage) and the second beat straight into your Aegis Clamp to absorb 5 of every 6-damage Sniper blast.",
    "Turn 1: place one Reflector at the very front of the middle column to bounce Cryo and shield behind it, and a second Reflector on the second row of the second column from the left aiming toward the middle. Turn 2: place the third Reflector on the second row of the second column from the right aiming away from the divider, an Elbow Pipe directly behind the middle Reflector turning the left mirror's feed down the middle column, and the Combiner directly behind that Elbow Pipe taking both the middle and right-side inputs. Turn 3: place a second Elbow Pipe directly behind the right mirror turning its feed into the Combiner, the Alternator Gate directly behind the Combiner sending its first output straight toward the back and its second output to the left, the Aegis Clamp directly to the left of the Alternator Gate, and the third Elbow Pipe at the very back of the middle column turning toward the right. Turn 4: place the Booster Coil directly to the right of that back-row Elbow Pipe, and the Rail Cannon in the back-right corner catching the boosted orb.",
  ],
  description:
    "You have no Core of your own — only three mirrors. The Sniper raises a continuous ⛨ 5 Shield Wall across both outer flanks while firing twin Siphon beams (including a welded Hijack Cannon over a 3-orb barrel on the left wing) and an unarmored middle Cryo-and-Heavy-Sniper column. Bounce Cryo to shield your center and slow the Sniper's rhythm, rob BOTH wing barrels in lockstep into a Combiner, and alternate between bracing for the Sniper's blast and punching boosted 7-orbs through the Wall.",
  boardWidth: 5,
  boardHeight: 5,
  playerMaxHp: 11,
  enemyMaxHp: 8,
  playerMaxMana: 6,
  playerStarterPieces: [],
  playerTrayDefIds: [
    "reflector",
    "reflector",
    "reflector",
    "combiner",
    "alternator_gate",
    "booster_coil",
    "aegis_clamp",
    "rail_cannon",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Left flank (col 0): even-tick ⛨ 5 Shield Wall (PLS▼ → MOM▼ (+1→3) → MOM▼ (+2→5) → SHD on T4, T6, T8…);
    // (0,0) stays open for the welded Cannon cell of enemy_hijack_cannon.
    { instanceId: "a4l04-e-wall-l-core", defId: "enemy_emitter", x: 0, y: 1, rotation: 0 },
    { instanceId: "a4l04-e-wall-l-m1", defId: "enemy_momentum_straight", x: 0, y: 2, rotation: 0 },
    { instanceId: "a4l04-e-wall-l-m2", defId: "enemy_momentum_straight", x: 0, y: 3, rotation: 0 },
    { instanceId: "a4l04-e-wall-l-shd", defId: "enemy_barrier", x: 0, y: 4, rotation: 0 },

    // Left wing (cols 0–1): pure-primitive 2×1 horizontal enemy_hijack_cannon at (1,0)[Siphon in S, out W]
    // + (0,0)[Cannon in E], fed by PLS▲ (1,1); loaded 3-orb barrel PLS▼ (1,2) → MOM▼ (+1→3) (1,3) → DMG (1,4).
    { instanceId: "a4l04-e-hijack-l", defId: "enemy_hijack_cannon", x: 1, y: 0, rotation: 2, flipped: true },
    { instanceId: "a4l04-e-tfeed-l", defId: "enemy_emitter", x: 1, y: 1, rotation: 2 },
    { instanceId: "a4l04-e-core-l", defId: "enemy_emitter", x: 1, y: 2, rotation: 0 },
    { instanceId: "a4l04-e-mom-l", defId: "enemy_momentum_straight", x: 1, y: 3, rotation: 0 },
    { instanceId: "a4l04-e-gun-l", defId: "enemy_cannon", x: 1, y: 4, rotation: 0 },

    // Unarmored middle column (col 2): Heavy Cryo (HVY▼ → SLW) + Heavy Sniper (HVY▼ → 2×▼ → DMG = 6 dmg).
    // Unreflected: Cryo freezes col 2 and Sniper fires every 3 ticks (T3, T6, T9…).
    // Reflected: col 2 freezes every 4th tick (T3, T7, T11…), locking Sniper to T4, T8, T12, T16, T20!
    { instanceId: "a4l04-e-mid-cryo-core", defId: "enemy_heavy_emitter", x: 2, y: 0, rotation: 0 },
    { instanceId: "a4l04-e-mid-cryo", defId: "enemy_cryo", x: 2, y: 1, rotation: 0 },
    { instanceId: "a4l04-e-mid-gun-core", defId: "enemy_heavy_emitter", x: 2, y: 2, rotation: 0 },
    { instanceId: "a4l04-e-mid-gun-x2", defId: "enemy_multiplier", x: 2, y: 3, rotation: 0 },
    { instanceId: "a4l04-e-mid-gun", defId: "enemy_cannon", x: 2, y: 4, rotation: 0 },

    // Right wing (col 3): enemy_siphon at (3,0)[in S, out E] fed by PLS▲ (3,1);
    // loaded 2-orb barrel PLS▼ (3,2) → PIPE▼ (3,3) → DMG (3,4).
    { instanceId: "a4l04-e-siphon-r", defId: "enemy_siphon", x: 3, y: 0, rotation: 2 },
    { instanceId: "a4l04-e-tfeed-r", defId: "enemy_emitter", x: 3, y: 1, rotation: 2 },
    { instanceId: "a4l04-e-core-r", defId: "enemy_emitter", x: 3, y: 2, rotation: 0 },
    { instanceId: "a4l04-e-pipe-r", defId: "enemy_conduit", x: 3, y: 3, rotation: 0 },
    { instanceId: "a4l04-e-gun-r", defId: "enemy_cannon", x: 3, y: 4, rotation: 0 },

    // Right flank (col 4): odd-tick ⛨ 5 Shield Wall (PLS▼ → PIPE▼ [init 2] → MOM▼ (+1→3) → MOM▼ (+2→5) → SHD on T3, T5, T7…).
    { instanceId: "a4l04-e-wall-r-core", defId: "enemy_emitter", x: 4, y: 0, rotation: 0 },
    {
      instanceId: "a4l04-e-wall-r-pipe",
      defId: "enemy_conduit",
      x: 4,
      y: 1,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "a4l04-e-wall-r-m1", defId: "enemy_momentum_straight", x: 4, y: 2, rotation: 0 },
    { instanceId: "a4l04-e-wall-r-m2", defId: "enemy_momentum_straight", x: 4, y: 3, rotation: 0 },
    { instanceId: "a4l04-e-wall-r-shd", defId: "enemy_barrier", x: 4, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
