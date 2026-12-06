import type { EncounterDefinition } from "../../../engine/types";

/**
 * ARC 3 · LEVEL 8 — MAINSPRING (Intro Open, M 6×5, target 20–36 ticks).
 *
 * Aha: "A loop through a wing keeps the clock running by itself — and tuned to the core's beat, it
 * concentrates all its growth onto one climbing beat."
 *
 * Distinct from Arc 2's *Flywheel*: there is no manual flip valve to dump. The returning wing cashes
 * out continuously climbing shots (`2, 4, 6, 8, 10, 12, 14, 16 …`) while the core keeps circulating,
 * and the feed wing simultaneously raises your `Aegis Clamp` on the even strike ticks.
 *
 * Player board (open 6×5 yard, flows North, y=0 = front row; 5 mana/turn; 84 HP vs 56 HP):
 *   Only ONE locked `Pulse Core` at `(1, 4)` (cadence 2, value 2 → `+1.00 / tick` total feed rate;
 *   fires on even ticks 2, 4, 6 …).
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0   .     .     .     .     .     .
 *   y=1   .     .     .     .     .     .
 *   y=2   .     .     .     .     .     .
 *   y=3   .     .     .     .     .     .
 *   y=4   .    PLS    .     .     .     .      PLS = locked Pulse Core (rot 0, out N)
 *
 * Bin (13 cards; 1 `resonator`, 1 `portal_in`, EXACTLY 1 `portal_out`, 1 `rail_cannon`,
 * 1 `aegis_clamp`, 4 `straight_pipe`, 4 `elbow_pipe`; ZERO `crossover_bridge` — structurally dead
 * on this open 6×5 single-core board — ZERO `combiner` — excluded because merging a Resonator's
 * core and wing back into `Portal In` creates an exponential `2X + 2` doubler — ZERO extra cores,
 * ZERO 2nd `rail_cannon`, ZERO Arc 2 compounding engines, boosters, capacitors, welds, Cryo, or Armor).
 *
 * Rival — *The Regulator* (static 6×5, flows South, y=4 = front row; 100% honest `rivalTwin` hardware):
 *
 *        x=0   x=1   x=2   x=3   x=4   x=5
 *   y=0  PLS   PLS▶  ELB  HVY▶   ═    ELB      Wall (left 3×5): two boosted Pulse lanes (`2 → 4`)
 *   y=1   ║     .     ║     .  P-OUT▶ CMB        staggered by 1 tile feed the two wings of `enemy_resonator`
 *   y=2  +2     .    +2   [WNG   RES   WNG]      at `(1, 3)` on alternating ticks → wing `4` + core `4`
 *   y=3 [WNG   RES   WNG]   .   P-IN   ║         raise a solid `⛨ 8` flat Wall on EVERY tick from tick 1!
 *   y=4  SHD   SHD   SHD    .     .   DMG      Fed Mainspring (right 3×5): honest tuned `P = 3` growing ring —
 *                                                `enemy_heavy_emitter (3,0, E)` → `conduit (4,0)` → `elbow (5,0)`
 *                                                → `enemy_combiner (5,1)` → east wing `(5,2)` of `enemy_resonator (4,2)`
 *                                                → core `(4,2)` → `enemy_portal_in (4,3)` ⟹ `enemy_portal_out (4,1, E)`
 *                                                → `enemy_combiner (5,1)` (exact period 3!). East wing `(5,2)` →
 *                                                `conduit (5,3)` → `enemy_cannon (5,4)` fires `3@7, 6@10, 9@13, 12@16,
 *                                                15@19, 18@22, 21@25, 24@28, 27@31, 30@34 …` (`+1.00 / tick`, 6 grace
 *                                                ticks, zero clashes, zero spills).
 *
 * Rate-separation theorem (why NO mistuned ring — even with per-tick Clamp/Cannon swapping — can win):
 * - Player total feed rate `F = 1.00 / tick` (one cadence-2 `Pulse Core`).
 * - **Tuned `P = 2` ring** concentrates 100% of `F` onto 1 climbing beat (`+1.00 / tick` → breaks `⛨ 8` on
 *   tick 14 and kills 56 HP on **tick 26**).
 * - **Aegis Clamp earns its slot:** *The Regulator* deals `3+6+9+12+15+18+21 = 84` damage through **tick 25**,
 *   so an **unshielded tuned `P = 2` ring** dies cleanly on tick 25 (`84 ≥ 84`) one tick before lethal; placing
 *   `Aegis Clamp` on the feed wing brings Hint 3 home at **6/84 HP**, phase-shifted rings to **8/84 HP**, and
 *   active right-wing guarding to **10/84 HP**.
 * - **Mistuned rings** split `F` across multiple beats (`P = 3`: `+0.33 / tick`, `P = 4`: `+0.50 / tick`,
 *   orthogonal pipe-only `P = 7` / `P = 9`: `≤ +0.14 / tick`). Because *The Regulator*'s fed ring climbs at
 *   **`+1.00 / tick`** on alternating odd & even ticks (`7, 10, 13, 16, 19, 22, 25, 28, 31 …`), every mistuned
 *   ring is strictly outgrown even under optimal per-tick `Clamp ↔ Cannon` sink-swapping or `Portal In → Rail Cannon`
 *   cash-out dumps, dying by tick 31 with `≥ 46/56` HP left on *The Regulator*.
 * - **Clever late cash-out on a tuned `P = 2` ring** (e.g. swapping `P-IN → Cannon` on Turn 25 to fire the
 *   `24`-orb straight from the core on tick 26) is an allowed live play and wins cleanly at **6/84 HP**.
 *
 * Verified tuned ring wins (all within 20–36 ticks, zero clashes):
 * - **A · Hint 3 (Tuned `P = 2` Portal Ring + Left-Wing Clamp, 2 turns / 10 mana, static after Turn 2):**
 *     `Resonator (2,3)`, `P-IN (2,2)`, `P-OUT (3,4)`, `Clamp (1,2)`, `Cannon (3,2)` → **victory tick 26 (6/84 HP)**;
 *     tolerates 1–2 turns of opening hesitation at full **6/84 HP**.
 * - **B · East-Facing Horizontal / Shifted-North Tuned `P = 2` Rings (3 turns / 11 mana, static):**
 *     `Pulse (1,4) → Elbow (1,3, N) → south wing (2,3)` of `Resonator (2,2, E) → Clamp (3,3, E)`;
 *     `core (2,2, E) → P-IN (3,2, E) ⟹ P-OUT (1,1, E) → north wing (2,1) → Cannon (3,1, E)` (or `Pipe (1,3)` into
 *     `Resonator (2,2)`) — phase-shifts the Clamp onto all 4 odd strikes (`t7, t13, t19, t25`) → **victory tick 27 (8/84 HP)**.
 * - **C · Tuned `P = 2` Ring + Active Right-Wing Clamp Guard (Turns 16 & 22):**
 *     Block tick-16's `12` and tick-22's `18` with the climbing orbs → **victory tick 28 (10/84 HP)**.
 * - **Live Retune:** starting mistuned (`P = 3` extra pipe), removing the pipe + sliding `P-IN` down on Turn 3
 *     (or Turn 4) → **victory tick 26 (6/84 HP)**.
 * - **Late Core Cash-Out (Tuned `P = 2`):** swapping `P-IN (2,2) → Cannon (2,2)` on Turn 25 → **victory tick 26 (6/84 HP)**.
 */
export const MAINSPRING: EncounterDefinition = {
  id: "arc3-08-mainspring",
  name: "Mainspring",
  subtitle: "Tune the loop",
  difficulty: 3,
  arcId: "arc-3",
  levelIndex: 8,
  levelKind: "intro",
  hints: [
    "The Regulator holds a solid ⛨ 8 Wall on every single tick, so no straight-line (non-looping) build can break through — while the fed Resonator ring on its right climbs +3 every 3 ticks (3, 6, 9, 12, 15 … starting on tick 7). Loop your own Resonator's core back into one of its wings so every lap adds fresh charge from your Pulse Core and climbs past ⛨ 8, while your other wing feeds an Aegis Clamp to survive tick 25.",
    "Matching the ring's period to your Pulse Core's 2-tick beat is everything. A tight Portal loop (Core → Portal In ⟹ Portal Out → right wing) has exact period 2 and concentrates all +1.0/tick onto one climbing beat, breaking through ⛨ 8 before The Regulator's +1.0/tick Heavy ring overwhelms you. Adding extra pipes (period 3 or 4) or looping orthogonally with pipes alone (period 7+) splits your growth across multiple beats (+0.50/tick or less), so The Regulator's growing strikes strictly outpace you even if you swap your Aegis Clamp in on strike ticks.",
    "Turn 1 (5 mana): place the Resonator directly above your locked Pulse Core (left wing at column 2, row 4; core at column 3, row 4; right wing at column 4, row 4), and Portal In directly above the core (column 3, row 3). Turn 2 (5 mana): place Portal Out directly below the right wing (column 4, row 5), Aegis Clamp above the left wing (column 2, row 3), and Rail Cannon above the right wing (column 4, row 3). Hands-free from there — the loop climbs +2 every 2 ticks and wins on tick 26 with 6 HP to spare.",
  ],
  description:
    "The Regulator holds a ⛨ 8 Wall on every tick and runs a fed Heavy Resonator ring on its right flank that climbs +3 every 3 ticks (3, 6, 9, 12, 15 … from tick 7). Straight-line builds bounce off ⛨ 8 forever. Build a Resonator feedback loop on your open yard and tune its period to your Pulse Core's 2-tick cadence so every lap concentrates onto one climbing beat — while clamping the strikes before The Regulator's ring outgrows you.",
  boardWidth: 6,
  boardHeight: 5,
  playerMaxHp: 84,
  enemyMaxHp: 56,
  playerMaxMana: 5,
  playerStarterPieces: [
    { instanceId: "a3l08-core-starter", defId: "pulse_core", x: 1, y: 4, rotation: 0, locked: true },
  ],
  playerTrayDefIds: [
    "resonator",
    "portal_in",
    "portal_out",
    "rail_cannon",
    "aegis_clamp",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "straight_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
    "elbow_pipe",
  ],
  enemyInitialPieces: [
    // Left 3×5: Honest `⛨ 8` flat Wall on EVERY tick from tick 1.
    // West leg: Pulse (0,0) → Pipe (0,1) → +2 (0,2) → west wing (0,3) [4 on even ticks → ⛨ 8 on odd].
    { instanceId: "a3l08-reg-w-core", defId: "enemy_emitter", x: 0, y: 0, rotation: 0 },
    {
      instanceId: "a3l08-reg-w-pipe",
      defId: "enemy_conduit",
      x: 0,
      y: 1,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "a3l08-reg-w-add", defId: "enemy_adder", x: 0, y: 2, rotation: 0 },
    // East leg (+1 tile via elbow): Pulse (1,0, out E) → Elbow (2,0, W→S) → Pipe (2,1) → +2 (2,2) → east wing (2,3).
    { instanceId: "a3l08-reg-e-core", defId: "enemy_emitter", x: 1, y: 0, rotation: 3 },
    {
      instanceId: "a3l08-reg-e-elb",
      defId: "enemy_elbow",
      x: 2,
      y: 0,
      rotation: 3,
      initialOrbs: [{ cellIndex: 0, value: 2 }],
    },
    { instanceId: "a3l08-reg-e-pipe", defId: "enemy_conduit", x: 2, y: 1, rotation: 0 },
    {
      instanceId: "a3l08-reg-e-add",
      defId: "enemy_adder",
      x: 2,
      y: 2,
      rotation: 0,
      initialOrbs: [{ cellIndex: 0, value: 4 }],
    },
    // Shared Wall Resonator at (1,3): cell 0 = core (1,3), cell 1 = east wing (2,3), cell 2 = west wing (0,3).
    // Seeded with 4 in core + west wing so tick 1 already raises ⛨ 8.
    {
      instanceId: "a3l08-reg-wall-res",
      defId: "enemy_resonator",
      x: 1,
      y: 3,
      rotation: 0,
      initialOrbs: [
        { cellIndex: 0, value: 4 },
        { cellIndex: 2, value: 4 },
      ],
    },
    { instanceId: "a3l08-reg-wall-shd0", defId: "enemy_barrier", x: 0, y: 4, rotation: 0 },
    { instanceId: "a3l08-reg-wall-shd1", defId: "enemy_barrier", x: 1, y: 4, rotation: 0 },
    { instanceId: "a3l08-reg-wall-shd2", defId: "enemy_barrier", x: 2, y: 4, rotation: 0 },

    // Right 3×5: Honest Tuned `P = 3` Heavy Fed Growing Ring (`+1.00 / tick`: 3@7, 6@10, 9@13, 12@16 …).
    // Heavy (3,0, E) → Pipe (4,0, E) → Elbow (5,0, W→S) → Combiner (5,1, N & W → S) → east wing (5,2)
    // of Resonator (4,2); core (4,2) → P-IN (4,3) ⟹ P-OUT (4,1, E) → Combiner (5,1) [exact period 3!].
    // East wing (5,2) → Pipe (5,3) → Cannon (5,4). Zero clashes, zero spills, 6 grace ticks.
    { instanceId: "a3l08-reg-ring-core", defId: "enemy_heavy_emitter", x: 3, y: 0, rotation: 3 },
    { instanceId: "a3l08-reg-ring-in-p", defId: "enemy_conduit", x: 4, y: 0, rotation: 3 },
    { instanceId: "a3l08-reg-ring-in-e", defId: "enemy_elbow", x: 5, y: 0, rotation: 3 },
    { instanceId: "a3l08-reg-ring-pout", defId: "enemy_portal_out", x: 4, y: 1, rotation: 3 },
    { instanceId: "a3l08-reg-ring-cmb", defId: "enemy_combiner", x: 5, y: 1, rotation: 0 },
    { instanceId: "a3l08-reg-ring-res", defId: "enemy_resonator", x: 4, y: 2, rotation: 0 },
    { instanceId: "a3l08-reg-ring-pin", defId: "enemy_portal_in", x: 4, y: 3, rotation: 0 },
    { instanceId: "a3l08-reg-ring-out-p", defId: "enemy_conduit", x: 5, y: 3, rotation: 0 },
    { instanceId: "a3l08-reg-ring-gun", defId: "enemy_cannon", x: 5, y: 4, rotation: 0 },
  ],
  scriptedEvents: [],
};
