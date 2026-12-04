# LIVE CIRCUIT

A deterministic turn-based circuit-building battler (*Opus Magnum* meets *Into the Breach*): wire, rotate, flip, and re-tune a ticking polyomino orb contraption while facing a fully visible rival machine.

**[Play live → sheraff.github.io/live-circuit](https://sheraff.github.io/live-circuit/)**

---

## Gameplay

Both boards tick simultaneously in a deterministic sequence with **zero hidden randomness** — hover the **Time Spine** (`+1`, `+2`, `+3`) or hold `Tab` to inspect every upcoming impact, shield, freeze, and rival shift before you step.

### Tick Resolution Order
1. **Flow** — Resting orbs step 1 tile along matching `output ▶` → `input ∪` ports (`Sync Gates` hold until both latches load; `Splitters` and `Skim Pipes` branch; unlinked exits spill; simultaneous entries into standard tiles clash).
2. **Shields** — Both sides' `Aegis Clamps` lock in single-tick cobalt barriers along their front edges.
3. **Offense** — `Rail Cannons` fire (absorbed by shields first; player hits resolve before rival hits on simultaneous `0 HP` KOs) and `Cryo Rails` freeze the first tile in their column.
4. **Machines** — `Multipliers` (`2×`), `Boosters` (`+2`), `Momentum Rails` (`+1, +2, +3…` streaks), `Combiners` (summing simultaneous arrivals), `Portals`, `Capacitors`, `Dynamos` (`+1` bonus mana next turn), `Resonators`, `Retaliation Cores`, `Overflow Cores`, and `Pulse` / `Heavy` / `Rotary Cores` resolve.
5. **Rival Shift** — Any telegraphed scripted rival reconfiguration triggers and mana refreshes.

### Action Economy
- **Place** pieces from the Parts Bin by spending their mana cost; freshly placed pieces can be rotated, flipped, moved, or returned for a full refund on the same turn.
- **Rewire** existing pieces on the board for **1 mana total per piece per turn** (any combination of moves, rotations, and horizontal flips — returning a piece to its turn-start pose or removing it refunds the mana).

---

## Encounters

| Encounter | Grid | Mana | Theme |
|---|---:|---:|---|
| **The Metronome** | `5×5` | `3M` | Pendulum rival shields on even ticks — build Momentum chains, Overclock loops, or Tap Dynamos timed to odd beats. |
| **The Bridge** | `6×4` | `4M` | Split pylons and twin back-corner cores — teleport with Portals, cross lanes, and fuse orbs through a Forge Junction. |
| **The Crucible** | `4×6` | `4M` | Twin alternating Cryo projectors and armored heavy fire — soak beams with Armor Blocks and counter-punch with Retaliation & Overflow cores. |
| **The Twin Foundry** | `6×5` | `4M` | Two-wing boss that escalates mid-fight with a Heavy Core and its own Resonator — overwhelm it with a Resonator rig or Overclock loop. |
| **Workbench** | `7×6` | `10M` | Infinite-HP sandbox with the full automation & polyomino catalog and a sparring rival for experimenting with Rube Goldberg machines. |

---

## Controls

| Input | Action |
|---|---|
| `Drag` or `Click` (Bin → Board) | Place part |
| `Click` / `Right-Click` on piece | Rotate CW / CCW |
| `Drag` placed piece | Move (drag to Parts Bin to return) |
| `R` / `Q` | Rotate carried or hovered piece CW / CCW |
| `F` | Flip carried or hovered piece horizontally |
| `1` – `8` | Pick part slot from bin |
| `Space` | Step tick (tap again to skip animation; Pause/Watch post-game) |
| `A` | Toggle auto-run (any edit pauses) |
| `P` | Replay last tick |
| `Tab` | Hold to peek `+3` forecast |
| `Z` / `X` | Undo last action / reset turn |
| `Del` / `Backspace` | Return hovered piece |
| `Esc` | Cancel drag / close overlays |

---

## Architecture & Stack

Pure client-side app with **zero external art or audio assets** — every board, ceramic polyomino slab, beam, and animation is pure SVG + CSS, and every sound effect is procedurally synthesized via the Web Audio API.

- **Runtime:** [SolidJS v2](https://www.solidjs.com/) (`solid-js@2.0.4`, `@solidjs/web@2.0.4`)
- **Build & Tooling:** Vite 8, TypeScript 7, Vitest 5, plain CSS, `pnpm`
- **Layout:**
  - [`src/engine/`](src/engine/) — Pure deterministic simulation (`types.ts`, `geometry.ts`, `simulation.ts`, `actions.ts`) with full $D_4$ rotation/mirror math and unit tests
  - [`src/content/`](src/content/) — Piece & polyomino definitions (`pieces.ts`), campaign encounters + Workbench (`encounters.ts`), and deterministic playtest verification (`encounters.test.ts`)
  - [`src/audio/`](src/audio/) — Procedural Web Audio synthesizer (`soundEngine.ts`) with room reverb, beat-synced cues, and muffled post-game Watch mode
  - [`src/ui/`](src/ui/) — SVG board renderer (`PcbBoard.tsx`), column alignment bus (`EngagementBus.tsx`), nameless Parts Bin (`PieceDock.tsx`, `PieceMiniSvg.tsx`), forecast spine (`TimeSpine.tsx`), and tooltips/shortcuts
  - [`src/styles/theme.css`](src/styles/theme.css) — Bone-white drafting-mat styling and GPU keyframe animations

---

## Future Ideas

- **Acid Damage (DoT) & Multi-Type Orbs:** A corrosive status stack added in small amounts that deals its current stack value as damage every tick and decays by `1` per tick. One possible model: introduce a distinct **Acid orb** type that can only be synthesized by combining two regular orbs simultaneously inside a special catalyst/reaction transformer (taking `min(a, b)` as the Acid orb's value), then routing it into an **Acid Sink** (or exploring further elemental/alchemical orb synthesis chains).
- **Volatile / Decay Orbs:** An **Unstable Core** or **Overcharger** produces a huge orb (`+6` or `2×`), but the orb loses `1` value for every tile it travels (fizzling at `0`), forcing cramped front-row engineering right under enemy `Cryo` fire instead of safe backline factories.
- **Turbine / Clockwork:** Either a regular `S → N` pipe that speeds up adjacent `E` / `W` tiles by `1` tick whenever an orb passes through, or an `S`-input sink that speeds up adjacent `E` / `N` / `W` tiles by `1` tick.
- **Harmonic Resonator:** A 2-tile transformer pair where receiving equal-value orbs on both tiles in the same tick doubles both orbs' values.
- **Roguelike Run / Draft Progression:** Multi-encounter runs where you draft new polyomino modules, upgrade existing cores, or pick relics between fights while carrying a persistent Parts Bin.
- **Custom Level Editor & Shareable Blueprints:** Export/import contraptions and custom rival encounters as compact shareable codes right from the Workbench.

---

## Local Development

Requires Node.js 22+ and [`pnpm`](https://pnpm.io/).

```bash
pnpm install
pnpm dev          # Start local dev server
pnpm typecheck    # TypeScript check (tsc --noEmit)
pnpm test         # Run deterministic engine, content & audio test suite
pnpm build        # Production build to dist/
pnpm preview      # Preview production build locally
```

Pushes to `main` automatically typecheck, test, build, and deploy to GitHub Pages via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).
