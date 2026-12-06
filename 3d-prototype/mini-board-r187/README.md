# Mini-board r187 — look-dev and post-processing pass

`Blender 5.3.0 → baked-AO Draco .glb → orthographic Three.js r187`. A clone of
`3d-prototype/mini-board-fable/` (Three.js r170) with the same five tiles, the same geometry and
the same 3×3 circuit:

Pulse Core → Straight → Elbow → Booster Coil → Elbow → Straight → Rail Cannon

Nothing was remodelled. This pass changes how the board is lit, shaded and finished: a
path-traced HDR studio, real-time GTAO, selective HDR bloom, analytic marble shadows and light
pools, shared micro-surface textures, clear-coated anodised metals and a 2048² AO atlas.

Two later additions are described first, under [GPU budget](#gpu-budget) and
[The `empty_ceramic` tile](#the-empty_ceramic-tile): the viewer no longer redraws its shadow map
and its GTAO buffer every frame, and the kit has a sixth tile, the blank tray. Two Arc 1 mechanisms
came after that, the Heavy Core and the Aegis Clamp: see
[Heavy Core and Aegis Clamp](#heavy-core-and-aegis-clamp). Then a three-port tile, the
[Splitter](#splitter), and two more track tiles with a mechanism of their own:
[Alternator Gate and Momentum Bend](#alternator-gate-and-momentum-bend). The latest is the first
piece that covers more than one cell, the 1×3 [Resonator](#resonator-the-first-multi-cell-piece),
and after it a 1×2 piece with a part that travels, the [Shuttle 2×](#shuttle-2).

| Plate | File |
|---|---|
| Live r187 3×3 circuit, 1024² (with one `empty_ceramic` tile) | `renders/mini_board_hero.png` |
| `empty_ceramic` alone on the showcase plinth | `renders/empty_ceramic_threejs.png` |
| Old per-frame path vs cached path, same frames, difference ×16 | `renders/gpu_cache_before_after.png` |
| r170 vs r187, same frame, same `t` | `renders/before_after_mini_board.png` |
| Booster Coil: concept, r170, r187 | `renders/before_after_booster_coil.png` |
| Rail Cannon: concept, r170, r187 | `renders/before_after_rail_cannon.png` |
| Pulse Core: concept, r170, r187 | `renders/before_after_pulse_core.png` |
| Heavy Core: concept, r187 solo (and the 1024² solo alone) | `renders/heavy_core_comparison.png`, `renders/heavy_core_threejs.png` |
| Aegis Clamp: concept, r187 solo (and the 1024² solo alone) | `renders/aegis_clamp_comparison.png`, `renders/aegis_clamp_threejs.png` |
| Splitter: concept, r187 solo (and the 1024² solo alone) | `renders/splitter_comparison.png`, `renders/splitter_threejs.png` |
| Alternator Gate, 2×2: each concept (Turn, Straight) beside the r187 solo in that state | `renders/alternator_gate_comparison.png`, `renders/alternator_gate_threejs.png`, `renders/alternator_gate_straight_threejs.png` |
| Momentum Bend: concept, r187 mid-curve, r187 launch | `renders/momentum_bend_comparison.png`, `renders/momentum_bend_threejs.png`, `renders/momentum_bend_launch_threejs.png` |
| Resonator (1×3): concept, r187 solo on the 3×3 board with all three orbs in play | `renders/resonator_comparison.png`, `renders/resonator_threejs.png` |
| Shuttle 2× (1×2): concept, r187 solo on the 3×3 board, carriage over track B | `renders/shuttle_2x_comparison.png`, `renders/shuttle_2x_threejs.png` |
| Six beats of the loop | `renders/mini_board_strip.png` |
| The same frame with bloom, GTAO, then everything switched off | `renders/ab_post.png` |
| Straight + Elbow snapped together | `renders/pipes_preview.png` |
| The baked studio, tone-mapped equirect | `renders/studio_env_preview.png` |

The r170 halves are read from `../mini-board-fable/renders/`; nothing in that folder is written.
Concept references: `concept-art/isometric-3d/{pulse-core,booster-coil,rail-cannon,board-mockup-4x4}.jpg`.

## Rebuild and launch

Run from this folder (`3d-prototype/mini-board-r187/`). Blender is the 5.3.0 build at
`/home/flo/.local/bin/blender`. Steps 1 to 3 are only needed after changing the studio, the
textures or the tiles; the checked-out `assets/` already hold their output.

```sh
# 1. studio environment: softboxes, cards, flags, room and tabletop path-traced into an equirect HDR
#    -> assets/studio_env.hdr + studio_env.json (measured radiances) + renders/studio_env_preview.png
#    (about 30 s; the rig is the "studio" block of assets/studio_rig.json)
/home/flo/.local/bin/blender -b --factory-startup --python blender/bake_studio_hdr.py -- --width 1024 --samples 256

# 2. shared micro-surface textures -> assets/textures/micro_{ceramic,board,slate,metal}.png
#    (numpy only; Blender is just the interpreter that ships it)
/home/flo/.local/bin/blender -b --factory-startup --python tools/make_textures.py -- --size 512

# 3. every tile: build -> hidden-face cull -> two-scale AO + warm-bounce bake -> contact decal
#    -> Draco .glb + metadata JSON, then the three boards and assets/manifest.json  (about 8 min)
/home/flo/.local/bin/blender -b --factory-startup --python blender/export_glb.py -- --tile all --samples 128

#    one tile while iterating (--no-boards skips boards + manifest)
/home/flo/.local/bin/blender -b --factory-startup --python blender/export_glb.py -- --tile rail_cannon --samples 32 --no-boards

#    material numbers only (colour, metallic, roughness, kit extras from blender/materials.py),
#    patched into the existing .glb files with no rebuild and no bake  (a few seconds)
/home/flo/.local/bin/blender -b --factory-startup --python blender/export_glb.py -- --materials-only

# 4. viewer (static, no build step; three.js r187 + Draco decoder vendored in web/vendor)
python3 tools/serve.py 8786            # open http://127.0.0.1:8786/

# 5. interaction smoke test + render stats (headless Chromium; needs the server from step 4)
node tools/capture.mjs test
node tools/capture.mjs info

# 6. all proof plates -> renders/   (or name some: hero empty board booster cannon pulse strip pipes ab
#    heavy aegis splitter gate bend). Both tools talk to port 8786 unless PORT is set: PORT=8787 node tools/capture.mjs test
python3 tools/make_plates.py

# single stills
node tools/capture.mjs shot renders/mini_board_hero.png "view=board&t=32.11&ss=2"
node tools/capture.mjs shot /tmp/cannon.png             "view=rail_cannon&t=1.10&ss=2&zoom=2.2"
node tools/capture.mjs shot /tmp/ao.png                 "view=board&t=32.11&debug=ao"
```

`--tile` takes `pulse_core`, `straight_pipe`, `elbow_pipe`, `booster_coil`, `rail_cannon`,
`empty_ceramic`, `heavy_core`, `aegis_clamp`, `splitter`, `alternator_gate`, `momentum_bend`, `resonator`, `shuttle_2x`, `all` or `none` (boards and manifest only). The export stops with an error if any port is more than 2e-6 off
the shared spec. `capture.mjs` needs `playwright-core` and a Chromium binary (it probes
`~/.npm/_npx` and `~/.cache/ms-playwright`; override with `PLAYWRIGHT_CORE=` / `CHROMIUM=`). The
Python tools need Pillow. Run one capture at a time: two software-GL contexts at once stall each
other. The durations are rough, read off this machine.

### Controls

| Key / button | Effect |
|---|---|
| `0` | the 3×3 mini-board (default) |
| `1` … `5` | solo `pulse_core`, `booster_coil`, `rail_cannon`, `straight_pipe`, `elbow_pipe` |
| `6` | straight + elbow snapped together |
| `7` | solo `empty_ceramic` |
| `8` | solo `heavy_core` |
| `9` | solo `aegis_clamp` |
| `S` | solo `splitter` |
| `A` | solo `alternator_gate` |
| `M` | solo `momentum_bend` |
| `N` | `resonator`, the 1×3 piece alone on the 3×3 board |
| `X` | `shuttle_2x`, the 1×2 piece alone on the 3×3 board |
| `R` | rotate the solo tile 90° (ignored on the board) |
| `O` | orbit camera on / back to the locked isometric view |
| `Space` | pause / resume |
| `B` | bloom on / off |
| `G` | GTAO on / off |
| `V` | vignette on / off |

| Query | Effect |
|---|---|
| `view=board\|pulse_core\|booster_coil\|rail_cannon\|straight_pipe\|elbow_pipe\|pipes\|empty_ceramic\|heavy_core\|aegis_clamp\|splitter\|alternator_gate\|momentum_bend\|resonator\|shuttle_2x` | start in that view |
| `bloom=0\|1`, `gtao=0\|1`, `vig=0\|1` | start with that pass off / on (default on) |
| `orbs=0` | switch off the analytic marble shading (shadow, light pool, reflection in metals) |
| `msaa=0\|2\|4\|8` | samples of the half-float scene target (default 4; 2 in a live window at 1.5 device pixels per CSS pixel or more) |
| `fps=0` | lift the 60 fps cap of a live window (`fps=30` etc. sets another) |
| `dpr=2` | exact device pixel ratio of a live window (default: the display's, at most 1.5 and at most 4.5 M pixels) |
| `bloomMax=0` | lift the 960 px cap on the bloom chain of a live window |
| `liveGtao=1` | re-trace the AO around marbles and moving parts every frame (the previous default) |
| `ground=full\|debug` | one full-material ground plane as before / tint the cheap far ground |
| `shadowCache=0` | redraw the key's shadow map every frame, as before (default: only when a caster moved) |
| `gtaoCache=0` | re-trace the full-frame GTAO every frame, as before (default: cached, suspended while something moves) |
| `bloomRes=0.5` | run the bloom chain at half its stock size (default 1: mip 0 is already half the frame) |
| `idle=0` | redraw every frame even when paused and still (default: render on demand) |
| `perf=1` | HUD: frame time and fps cap, GPU time where the browser exposes it, draw calls, rebuild counts, target size, dpr, bloom size |
| `debug=ao\|aoraw\|normal\|depth\|bright` | show one buffer: denoised AO, raw AO, GTAO normals, depth, bloom input ×4 |
| `tm=neutral\|agx\|aces\|linear` | tone mapping (default `neutral`) |
| `exp=1.0` | exposure |
| `t=<seconds>` | freeze the timeline (the loop repeats every 3 s) |
| `ui=0` | hide the HUD |
| `size=1024` | exact square canvas |
| `ss=2` | render at 2× and downsample; used for all plates |
| `zoom=2.2` | close-up |
| `rot=1` | solo tile starts N quarter turns round |
| `look=file.json` | JSON in `web/` merged over the glTF material extras and the rig (`env`, `post`, `orb`), to try a look without a re-export |

## GPU budget

On an M3 MacBook (120 Hz, 2× display) the viewer ran smoothly but kept the GPU at its limit. The
cause was work repeated every frame for things that do not change between frames. The camera is
fixed and the tiles stand still; only marbles, the Pulse Core plunger and the cannon barrel move.

| Per frame, before | Now |
|---|---|
| Key-light shadow map: 68 draws into 4096², then two 32-tap VSM blur passes over all 16.7 M texels | Drawn when a caster moved (view switch, `R`), otherwise kept. `renderer.shadowMap.autoUpdate = false` |
| GTAO: depth + normal redraw of the scene, 16-sample trace and 12-tap denoise, all at full device resolution | Traced when the static scene or the camera changed, otherwise kept. Marbles are shaded analytically instead (below) |
| Every full-screen pass drawn into a 4× MSAA half-float target with a depth buffer, and resolved | Only the scene target is multisampled; the composer's two ping-pong targets have no MSAA and no depth |
| `OutputPass` (tone map + sRGB), then a second full-screen pass (vignette + dither) | One pass does both |
| GTAO copy + blend: two full-screen draws | One |
| 4× MSAA at 2× device pixel ratio | 2× MSAA from 1.5 device pixels per CSS pixel up; 4× below that and in every capture |
| Paused: the same frame redrawn at display rate | Paused and still: nothing is drawn until something changes |

### Second pass: what the M3 still paid for

Measured on the M3 MacBook (120 Hz, 2×) with `?perf=1` after the caches above: **8.3 ms frames
(120 fps), GPU 9.58 ms, 129 calls / 52,189 triangles, target 3600×2190, bloom 1800 px, 3 live AO
patches.** The GPU needed more than the 8.3 ms it had, and the fans came on while a tile turned.
Five changes, all in `web/` (no asset was re-baked):

| Was | Now |
|---|---|
| Live AO patches: every frame, depth + normals copied out of the full-size AO buffers around each marble and moving part, then re-traced. On a tile-based GPU each copy flushes a 3600×2190 target | Off. 0 patches, 0 depth copies per frame. `liveGtao=1` brings them back |
| A turning tile (`R`) rebuilt the full shadow map and the full-size GTAO on every frame of the 0.7 s turn; an orbiting camera (`O`) re-traced the GTAO every frame | GTAO is suspended while anything moves (faded out in 80 ms, so no stale AO swims over the picture) and re-traced **once**, 150 ms after the motion stops, then faded back in. A turning tile gets a half-size shadow map (1024², same penumbra width); the frame the turn ends on rebuilds the full one |
| One 60×60 ground plane with the full kit material: six tri-planar grain reads, shadow map, the 4-marble loop, on every empty pixel of the frame | Two meshes. A rectangle 0.9 units around the board keeps the full material; the rest uses the same material with grain, shadow map and marble loop compiled out |
| 120 frames a second on a 120 Hz panel | 60 (`fps=0` lifts it) |
| Device pixel ratio 2: 7.9 M pixels | At most 1.5, and at most 4.5 M pixels: 2700×1643 = 4.4 M on that window, 56 % of the fragments. 2× MSAA from 1.5 up (`dpr=2` lifts it) |
| Bloom chain from 1800 px | First mip at most 960 px on its longer side (`bloomMax=0` lifts it) |

The caps apply to a live window only. A capture (`size=`, with or without `ss=2`) renders exactly
as before: no fps cap, its own pixel ratio, 4× MSAA, stock bloom size.

**Marbles without live AO.** A cached AO buffer must not contain anything that moves, or it leaves
a ghost, and the buffer's occlusion of the rails *behind* a marble must not print through it. So
the marble shader writes alpha 0 and the AO composite skips those pixels. A marble on the rails
already had analytic contact occlusion in `kit.js`. A marble seated in a dish did not (the first
attempt at caching showed it: the dish went visibly bright), so two terms stand in for what GTAO
traced there: `uKitOrbSeat` in `kit.js` shades everything near a seated ball, and `uContact` in
`marble.js` shades the ball's lower cap. They were tuned by eye against the old close-ups and are
close, not identical: on the 1024 px board frame 0.3 % of the pixels differ by more than 4 levels,
all of them on the three marbles. The plunger and the barrel are now in the cached AO buffer at
rest, as they are in the shadow map.

**No seam in the ground.** The far material runs the same lighting code with the same uniforms,
and the near one fades grain, mottle and the marbles' light to exactly zero over the last 0.4
units before its rim, so both sides of the edge compute the same number. Against the single
full-material plane (`ground=full`), zoomed out to show the rim, the largest difference is 2
levels of 255 (grain that the far part no longer has) and no line is visible; `ground=debug`
tints the far part to show where the edge runs.

**Shadows of moving parts.** The shadow map is baked with the plunger and the barrel at rest, so
their shadows do not follow a 2 to 3 cm stroke. Re-drawing the map for it would give the whole
saving back.

**While something moves.** OrbitControls' damping keeps the camera creeping for a second or two
after a drag. The camera counts as still once it has stayed within about a twentieth of a pixel
for 150 ms; after the re-trace the tolerance is four times wider, so the tail of the damping
cannot fade the AO out again. A forced frame (every capture) is always complete: full shadow map,
fresh GTAO.

**Bloom.** `UnrealBloomPass` starts at half the frame size and halves four more times. Capped at
960 px, a 2700 px frame feeds it through one bilinear tap that covers 2.8 pixels, so a
one-pixel-wide emitter could shimmer. That was not judged on a real display; `bloomMax=0` is the
comparison.

### Measured

Board view, frozen at `t=32.11`, 1024 px, `node tools/capture.mjs info`.

| | Draw calls | Triangles |
|---|---|---|
| Before any caching (no `empty_ceramic`) | 253 | 134,721 |
| Per-frame path today (`gtaoCache=0&shadowCache=0`) | 260 | 137,203 |
| Steady animated frame, first pass (3 live AO patches) | 131 | 50,277 |
| **Steady animated frame today** | **113** | **46,835** |
| A frame that rebuilds shadow map + GTAO (view switch, end of a turn, camera settled) | 257 (was 343) | 135,231 (was 183,863) |
| Paused and still | 0 | 0 |

Where the 113 go: 98 scene (one more than before: the ground is two meshes), 13 bloom, 1 AO
composite, 1 finish. The rebuild frame lost 86 calls because the throwaway draw that drives
three's shadow pass now uses a camera that sees nothing.

| View | Per-frame path | Steady frame | Frame of a turn (`R`) | Rebuild frame |
|---|---|---|---|---|
| `board` | 260 calls / 137,203 tris | 113 / 46,835 | does not turn | 257 / 135,231 |
| `pulse_core` | 85 / 33,637 | 43 / 11,637 | 62 / 22,027 | 83 / 32,625 |
| `booster_coil` | 79 / 23,557 | 41 / 8,153 | 58 / 15,431 | 78 / 23,505 |
| `rail_cannon` | 85 / 34,901 | 43 / 11,745 | 62 / 23,183 | 84 / 34,849 |
| `straight_pipe` | 49 / 9,173 | 29 / 3,093 | 38 / 6,103 | 48 / 9,121 |
| `elbow_pipe` | 49 / 16,358 | 29 / 5,488 | 38 / 10,893 | 48 / 16,306 |
| `pipes` | 67 / 25,658 | 36 / 8,898 | does not turn | 65 / 24,680 |
| `empty_ceramic` | 40 / 4,193 | 26 / 1,433 | 32 / 2,783 | 39 / 4,141 |
| `heavy_core` | 109 / 50,611 | 51 / 17,289 | 77 / 33,347 | 107 / 49,599 |
| `aegis_clamp` | 109 / 52,100 | 51 / 17,752 | 78 / 34,403 | 107 / 51,088 |
| `splitter` | 75 / 23,576 | 39 / 7,906 | 56 / 15,711 | 74 / 23,524 |
| `alternator_gate` | 91 / 51,577 | 45 / 17,297 | 66 / 34,307 | 90 / 51,525 |
| `momentum_bend` | 89 / 35,402 | 47 / 11,960 | 65 / 23,475 | 88 / 35,350 |
| `resonator` (on `board_3x3`) | 144 / 82,768 | 67 / 28,294 | 102 / 54,511 | 143 / 82,716 |
| `shuttle_2x` (on `board_3x3`) | 92 / 30,971 | 47 / 10,763 | 67 / 20,239 | 91 / 30,919 |

The steady frame of `alternator_gate` is the one with the cam at rest; the 0.42 s it swings cost
the frame of a turn (the casters into the shadow map). The steady frame of `momentum_bend` does not
include its trail and streak: up to seven small blended quads and ribbons, for under a second of each loop.

A frame of a turn used to be the rebuild frame (93 calls / 31,553 triangles on `booster_coil`,
with a 2048² shadow map blurred twice and a full-size GTAO trace). It is now the steady frame plus
the casters drawn into a 1024² shadow map, and the turn ends on one rebuild frame.

**Not measured here: the M3 itself.** These are draw-call and triangle counts from headless
Chromium on a software rasteriser. The GPU milliseconds on the MacBook have to be read off
`?perf=1` there; nothing in this section claims a figure for them. To compare in the same build:
`?perf=1` (new defaults) against `?perf=1&fps=0&dpr=2&bloomMax=0&liveGtao=1&ground=full` (the
first-pass behaviour, except that a turn and an orbit no longer rebuild every frame).

Draw calls understate the change, because the passes that went were the fragment-heavy ones. The
only timing available here is headless Chromium on SwiftShader, a CPU rasteriser, board at 768 px,
averaged over 30 s of the running animation (taken after the first pass, not repeated since):

| | ms per frame |
|---|---|
| Per-frame shadow map + GTAO (`gtaoCache=0&shadowCache=0`) | 2,000 |
| Shadow map cached, GTAO per frame (`gtaoCache=0`) | 455 |
| GTAO cached, shadow map per frame (`shadowCache=0`) | 2,000 |
| **Both cached (default)** | **341** |

So in software the shadow map was most of the frame. **Nothing was measured on a real GPU.** The
proportions will differ there, and the MSAA change only applies at 2× device pixel ratio, which
no capture here uses. Open `?perf=1` on the MacBook: it shows frame time, GPU time where the
browser exposes `EXT_disjoint_timer_query_webgl2`, draw calls, and whether the shadow map and the
GTAO buffer were cached or rebuilt in the last frame. `?perf=1&gtaoCache=0&shadowCache=0` shows the
old path in the same build for comparison.

### Same picture

`GTAOPass` seeded its denoise noise from `Math.random`, so two loads of the old build never drew
the same frame. The noise now has a fixed seed and a frozen frame is reproducible bit for bit,
which is what makes the comparison below possible.

1024² plates at `ss=2`, largest channel difference per pixel, out of 1,048,576 pixels:

| Compared | Max | Pixels off by more than 4 / 255 |
|---|---|---|
| Old build vs old build, `rail_cannon` (its own noise) | 28 | 694 |
| Old build vs new default, `rail_cannon` | 29 | 699 |
| Old build vs new default, `booster_coil` | 17 | 773 |
| Old build vs new default, `pulse_core` | 37 | 662 |
| New per-frame path vs new default, `rail_cannon` | 4 | 0 |
| New per-frame path vs new default, `booster_coil` | 4 | 0 |
| New per-frame path vs new default, `pulse_core` | 6 | 1 |
| New per-frame path vs new default, `board` (the hero plate) | 5 | 1 |
| New default vs new default (two loads) | 0 | 0 |

The new build differs from the old one by no more than the old one differs from itself. Within
the new build, where the noise is fixed, the cached path is within 6 levels of the per-frame path
everywhere. `renders/gpu_cache_before_after.png` shows two of the pairs. The hero plate itself
cannot be compared with the old one pixel for pixel, because it now has a tile the old one lacks.

## The `empty_ceramic` tile

`blender/empty_ceramic.py` is the kit's base tray with all four walls closed and nothing in it:
`parts.build_base_tray(mats, ports=())`, so the footprint, rim height, corner chamfers, edge break
and recessed floor inlay are the ones every other tile is cut from. No dimple and no border line
were added. It is `kind: "blank"` with an empty track, so no circuit routes through it; the viewer
places it as decor. 824 triangles, 81,416 bytes, 1024² AO atlas, contact-shadow decal.

On the mini-board it sits in the cell between the Pulse Core and the Rail Cannon. The centre cell
is left as bare board. Key `7` or `?view=empty_ceramic` shows it alone; `R` turns it.

One change to the shared pipeline came with it: `bake_multiscale()` skips the two warm-bounce
bakes for a tile with no copper or brass. The other five tiles were not re-baked.

## Heavy Core and Aegis Clamp

Two Arc 1 mechanisms, modelled from `concept-art/isometric-3d/heavy-core.jpg` and `aegis-clamp.jpg`.
Neither is on the 3×3 circuit; each has a solo view. The six earlier tiles were not rebuilt or
re-baked (their `.glb` files are byte-identical).

**`heavy_core`** (`blender/heavy_core.py`, key `8`, `?view=heavy_core`) is a source with the Pulse
Core's interior and the same `E` port: ring, coil, socket and plunger are the Pulse Core's own
builders. Around it stands ONE armour body, built in one piece and then cut into its two metals, so
steel and bronze are flush: same height (`HC_PLATE_TOP_Z`), same pronounced top chamfer
(`HC_TOP_CHAMFER`), same edge break. `Bumpers` is its four `ArmorSteel` corners, `Armor` its two
`ArmorBronze` flanks. The seam between them is an angled line (`HC_SEAM_BACK`, `HC_SEAM_FRONT`: in
from the flank, a 45° turn, then along the tile), which leaves the whole back face (either side of the
housing) and the whole front face in steel. The flanks carry six wide air intakes on top and four big
niches across the full width of their outer face. `Screws` are one size, in countersunk seats: one
per steel corner, four per flank. At the back the heatsink `Housing` with the three amber charge bars;
out of it come two static brass `Arms` (straight out, a rounded 90° bend about midway along the
plunger, down to the coil) either side of the `Plunger`. Named parts: `ChargeBar1`, `ChargeBar2`,
`ChargeBar3`, `Plunger`, `Arms`, `Coil`, `Socket`. The bars light one per tick (three ticks between
`T.chargeStart` and `T.fire`), all three flash with the kick, the plunger cocks and snaps forward,
the marble leaves over the coil exactly as it does from the Pulse Core.

**`aegis_clamp`** (`blender/aegis_clamp.py`, key `9`, `?view=aegis_clamp`) is a sink with the Rail
Cannon's `W` port, entry rails, funnel and cup, on a `CeramicFloorBlue` floor, inside a cobalt
`AnodBlue` collar. Each clamp is two parts. The arm (`ClampLeft`, `ClampRight`) is a flat curved
plate lying on the collar's rim and following its curve; it turns horizontally about a brass stud
(`ClampPins`) at its very end, 28° round the rim from the wall axis, and that end is rounded about
the stud (no tail). The head (`HeadLeft`, `HeadRight`) is a hammer head hinged on the upper side of
the arm's other end, about an axis along the track; the hinge (barrel, pin, end caps) is the studs'
`Brass`. Its face dips into the bowl beside the orb and is faced with thick `RubberCharcoal` cut in
horizontal sawteeth. To open, the arm swings out 13° and the head lifts 27° over the rim as it goes;
closing is the reverse, and the arms stop earlier on a boosted marble. The front wall (`Bumper`) is
one body of the same blue metal, in two thicknesses. The upper wall is thin: two pillars and a low
bridge that stop midway through the front ceramic border, and end where the side borders start. The
pillars' inner faces are flat up to a 10 mm break at the top, and the barrier runs into a groove in
each. The foot (LED bar, two rubber pads, a shallow panel with a steel strip) is thicker: it takes
the place of the border's front edge, but only as far as the middle of each pillar; beyond that the
ceramic border stays and the pillars stand in it. A 45° bevel joins the two thicknesses. A
`WallSteel` slab is let into each pillar from its outer side (a blue U around it, so the whole outer
side is steel), and a steel table, 12 mm of side under its bevel, lies between the pillars. Four
recessed socket screws (44 mm heads) hold it: one in each thin pillar, one in each end of the foot.
`ShieldLED` is the LED bar under the table plus the emitter strip; `ShieldPane` is the plasma
barrier between the pillars: only its top edge is free, and it is lower than the pillars. On, it is glass with blue light in it. Off, it is not drawn at all. It
never retracts: `uShieldFizz` in the shield shader forms and dissolves it in flickering cells.

What they added to the shared code:

- `materials.py`: `ArmorBronze` and `ArmorSteel` (patinated: mottle, flecks and grain from the `metal`
  micro texture, roughness 0.5, no lathe brush), `ChargeAmber`, `CeramicFloorBlue`, `AnodBlue` (the
  lacquer of `AnodTeal` / `AnodRed`: same coat, grain and key glint, dyed cobalt), `WallSteel`,
  `RubberCharcoal`, `ShieldCyan`, `ShieldGlass`. A palette entry may carry `alpha`; it is exported as `alphaMode: BLEND`.
- `export_glb.py`: `TILE["bake_hidden"]` names parts that are baked for themselves but hidden while
  the others bake (the clamps swing and the barrier is light: neither may leave a dark print in the atlas).
  `--materials-only --tile NAME` patches that one `.glb`.
- `kit.js`: `createShieldMaterial()`, the barrier. One premultiplied alpha-blended layer, no
  transmission pass and no second scene render: a faint tinted body, a Fresnel edge and HDR rims
  along its outline that cross the bloom threshold, and the fizzle (`uShieldFizz`, two scales of
  hashed cells). It writes no depth and is left out of the GTAO.
- `main.js`: `meta.posed` lists parts a controller poses that have no rest pose (the arms, the heads,
  the barrier). They are not "movers": the shadow map and the GTAO are baked with them as they stand,
  and `poseStatic()` asks for a new shadow map on each frame the clamps move and for a new GTAO once
  they have stopped. The heads are not children of the arms in the `.glb`: the controller carries each
  head's hinge round its arm's stud (`anchors.clamps[i].pivot / hinge / openDeg / liftDeg`). That is about half a second of shadow-map redraws per three-second loop in the
  Aegis Clamp view, and none anywhere else: the numbers of the other views are the ones measured
  before.

## Splitter

`blender/splitter.py`, modelled from `concept-art/isometric-3d/splitter.jpg` (the steel blade
variant), key `S`, `?view=splitter`. A T-junction with three ports on the shared port planes: in
at `W`, out at `N` and `S`, a closed rear wall. `kind: "splitter"`; it has a solo view and is not
on the 3×3 circuit. No other tile was rebuilt or re-baked.

- **Track.** Each branch is the Elbow Pipe's own bend (`EL_LEAD` through the wall, `EL_R` centre
  line), so each curved rail is an elbow's inner rail. The elbows' outer rails are replaced by one
  straight rail between the two outputs. Every port still shows two rails at ±`RAIL_GAUGE / 2`; all
  three measure 3.5e-09 off the spec. One slate slab and one steel liner cover the whole T; the
  three basins (a quarter disc inside each bend, a long one behind the junction) have the paler
  `CeramicFloorPale` floor.
- **Mechanism.** `Blade` is the head, held by the hinge 22 mm clear of the bed. Against the hinge it
  is a plain block as thick as a rail (48 mm) and about half a rail long (some 30 mm of it shows in
  front of the hinge), with only an edge break
  (`BladeSatin`); the two small titanium socket screws sit flush in it, one at either end. The blade
  is ground out of that block, an isosceles shark tooth sharp in two axes (`SP_BLADE`): both faces
  are ground at one angle (`BladeSteel`, no edge break), so its two side edges lie at mid height and
  meet in the point, and its top and bottom fall to that same point, at about 17° a side against the
  35° of the two sides in plan. Where the tooth is wider than the grind a flat satin land is left, a
  triangle opening out to the block. The point is 26 mm below the centre of the orb it splits.
  `Collar` is the hinge on the straight rail: three equal thirds of
  one section (round over the rail, flat feet on the bed), titanium, gold, titanium
  (`CollarSteel`, `HingeGold`), the titanium ends chamfered. `Tang` is the tongue behind it, in two
  layers: a copper plate 2/3 of the hinge wide with a rounded end, and on it a strip as wide as the
  gold third, copper for its first half and titanium for its rounded half; the plate reaches a little
  further back than the strip. `Spark`: a flat eight-point star at the point, hidden at rest.
- **Animation.** The marble comes in on both curved rails; they spread at once, so it settles the
  9.5 mm onto the slate and rolls up to the point. There it is gone in 50 ms and two halves, each 0.8
  of the radius, are born side by side on the two branch centre lines (that is where the two
  centre lines are exactly one half-marble apart, 30° round the bend) and roll out on the slate
  through the two side ports. `Spark` is turned to the camera every frame, drawn additively over
  everything at up to 6.5× white, with a soft halo and a short point-light flash on the head and
  rails; after the flash a small ember stays on the edge for about a second.

What it added to the shared code: `TILE["no_cull"]` in `export_glb.py` (parts the runtime
re-orients are not visibility-culled); in `main.js` a track may end on a splitter (`track.split`),
which gives the view two short branch tracks and two extra marble states per marble
(`splitState()`), all still pure functions of `t`. The marble pool is unchanged (four; a solo
Splitter shows at most two at once).

## Alternator Gate and Momentum Bend

Two track tiles, each in its own solo view; neither is on the 3×3 circuit, and no other tile was
rebuilt or re-baked. Both were iterated with `--samples 32` exports (hero view and the view from
behind) before the final `--samples 128` bake.

### Alternator Gate

`blender/alternator_gate.py`, from `alternator-gate.jpg` (Turn) and `alternator-gate-straight.jpg`
(Straight), key `A`, `?view=alternator_gate`. Three ports on the shared port planes: in at `W`,
straight on out of `E`, turned 90° out of `S`; `N` is closed and holds the gear train.
`kind: "gate"`. All three ports measure 3.5e-09 off the spec.

- **Track.** One slate slab and one steel liner cover the T; its two inner ceramic corners are
  chamfered; three pale ice-blue basins (`CeramicFloorBlue`). Four single copper rails: the elbow
  between input and side exit, the elbow between side exit and straight exit (both a tight 45 mm
  bend), and the two far rails, which stop 178 mm either side of the centre under dark caps
  (`RailCaps`). Inside the junction the marble is on the bed and on the turntable deck, which is
  flush with it. Two capsule tell-tales are sunk in the bed, `LEDTurn` in the side arm and
  `LEDStraight` in the straight arm, each with its own material.
- **Turntable and cam.** `Turntable` is one moving part with its origin on its axis: a dark gunmetal
  deck rimmed with 56 brass teeth and the cam, a plain slab (no pivot pin and no dot on it, after
  review). The cam is the two schematics
  (`divert-orb`, `let-orb-through`), with "the channel" read as the lane a marble needs, 170 mm
  wide (`AG_WALL` = 85 mm either side of the track). The pivot is on the far side of that lane,
  opposite the middle of the side branch. The cam has a straight edge along the far side, through
  the pivot; a concave guide face that is a circle about the inner corner of the junction with the
  lane width for radius, so it is tangent to the far side upstream and leads the marble 82.5° round;
  and a convex back that is a circle about the pivot through the tip, which comes out at the lane
  width too (169.8 mm). Turned 180° it lies wholly outside the lane with its straight edge along
  it. The feather where face and edge meet is cut off at 4 mm of metal. The plate is 80 mm thick
  (it was 104 mm: the cam now stands 81 % as high over the bed) and stands 26 mm clear of the bed
  on a foot that stays on the deck, because outside the deck it swings over the liner, the bay
  floor and the idler. Cam and gears are a bronze-brass, no longer a yellow gold (`CamBrass`
  #A07C56, `GearBrass` #96744E).
- **Gear train.** One module (5 mm) and one level for all four gears, so they really mesh:
  turntable 56 teeth → `GearIdler` 24 → `GearDriven` 32 (spoked) → `GearPinion` 12. Each gear has
  its origin on its own axis and is built at the phase that meshes with the gear driving it. Their
  wells are sunk in the bay to the depth of the turntable pocket, glazed like the basin; the pointed
  ceramic horns between two wells are cut back to a flat. `Bridge` is a brushed-steel strap over the
  driven gear and the pinion on two posts, with the axle pins and dark fasteners; the idler turns on
  a capped stud of its own. Tooth counts, ratios and axes are in the metadata
  (`anchors.gears`: `ratio` is `-N1/N2` chained from the turntable: −56/24, +56/32, −56/12).
- **Animation.** Marble *k* takes lane *k* mod 2. The first rolls in, leaves the rails, runs round
  the cam's concave face (4 mm off it at the closest) and out of the side port, `LEDTurn` lit. The
  moment it is out of the circle the cam swings through, the turntable turns over 180° in 0.42 s,
  clockwise seen from above; every gear turns with it in its tooth ratio (the pinion more
  than two full turns), and the tell-tales swap. The next marble rolls straight past the parked
  cam, and the turntable turns another 180° the same way: it never swings back, so the two
  states are what they were and the train runs on instead of reversing. The marble's height is the highest
  thing under it at every point (bed, deck, or a rail it still touches), so it settles 9.5 mm as
  the rails leave it and climbs back onto them at the exit. The smoke test rolls both marbles past
  the cam outline as built, the four rails and the bed: nothing is cut into.
- **Cost.** The gate angle is exactly 0 or π at rest, so the shadow map and the GTAO stay cached;
  the shadow map is redrawn on the frames the cam moves (0.42 s out of every 3 s) and the GTAO once
  it has stopped, the same rule as the Aegis Clamp's jaws.

### Momentum Bend

`blender/momentum_bend.py`, from `momentum-bend.jpg`, key `M`, `?view=momentum_bend`. The Elbow
Pipe's bend (same lead through the wall, same 430 mm centre line), in at `W`, out at `S`;
`kind: "through"`. Both ports measure 3.5e-09 off the spec. Reworked after review: what the
painting added to the track (copper brackets on the exit, a gold kerb, a dark trim, a basin in the
inner corner) is gone, and the track is banked instead.

- **Tray and track ends.** The Elbow Pipe's tray: the inner corner is solid ceramic. Both ends
  are the plain kit ends: steel liner, slate bed, two copper rails with their machined caps on the
  port plane.
- **Banking.** Through the bend the whole cross-section of the track (liner, bed, rails, slats)
  tips into the turn about the inner lip of the trough: 0° at either end of the arc, on the
  straights through the walls and at both ports, 8° over the middle (`MB_BANK`: a smoothstep ramp
  over the first and last 28 % of the bend). At full bank the outer rail is 23 mm higher than the
  inner one and the outer lip of the liner stands 41 mm above its flat height. It is one function,
  `bank(phi)`, in `momentum_bend.py` (the trough and rails are the kit's own sections swept on a
  `BankedPath`) and in `main.js` (`bankAt` / `bendBank`), so the marble sits on both rails all the
  way: the smoke test finds it within 0.12 mm of them.
- **Track dressing.** `Stator`: 30 radial copper slats inlaid in the bed all round the bend, under
  the rails, banked with it.
- **Accelerator.** `Spine` is a fat charcoal rubber tube (`RubberCharcoal`, 168 mm across) lying on
  the floor against the outer lip of the trough, concentric with the bend. It stops 5° short of
  either wall, so both ends are on the floor, 50 mm clear of the rim, each in a machined champagne
  ferrule. `Coil1` … `Coil4` are no longer rings but copper clamps over the tube, 18° apart,
  numbered in travel order: a strap over the crest with a raised lip at either end and a groove
  across the middle; on the inside of the turn its leg comes down onto the steel lip of the track
  (following the bank), on the outside it comes down to a flanged foot on the ceramic, held by two
  socket screws (`ClampScrews`). `CoilLED1` … `CoilLED4` are the amber slits in those grooves over
  the crest, one material each.
- **Animation.** The marble comes in at the kit's 0.85 tiles/s and leaves at 2.1 times that
  (`MB_GAIN`), the speed rising all the way round the bend; it leans into the turn with the track
  and rides 20 mm higher over the middle. Each clamp's slit idles as dull amber (0.8, under the
  bloom threshold) and flares to about 6.5 as the marble comes level with it, then cools behind it,
  so the four light one after the other. The marble does not grow; it glows brighter and a shade
  more golden. From about a fifth of the way up a boost trail follows the banked track behind it
  (two camera-facing ribbons, a warm halo and a hot core; its tail never leaves the tile), and
  70 mm before the port a streak of four lines shoots out over the board ahead of it and fades in
  about half a second. In a solo view the marble itself fades out within 110 mm of the port, like
  on every last tile.

What the two added to the shared code: in `main.js` a view may have momentum bends (`view.speed(s)`
multiplies the kit speed, `view.rush(s)` drives glow and trail) and one gate (`view.gate`: a second
track built from `anchors.straight`, one lane per marble parity, `gatePose()` and `gateRideZ()`),
all still pure functions of `t`; `poseStatic()` passes the time to a controller's `poseAt`.
`export_glb.py` only gained the two registry entries.

## Resonator: the first multi-cell piece

`blender/resonator.py`, from `resonator.jpg`, key `N`, `?view=resonator`. A bar of three cells:
two wing cells that are straight pipes under a pickup arch, and a core cell between them that
induces a third orb whenever two pass at once. No other tile was rebuilt or re-baked (their `.glb`
files are byte-identical). It was iterated with `--samples 32` exports (hero view, a close-up and
the view from behind), then baked once at `--samples 128`.

![Resonator](renders/resonator_comparison.png)

### Multi-cell pieces in the kit

- **Declaration.** A tile module lists its cells as `(i, j)` offsets from its origin cell
  (`TILE["cells"]`, x = i, y = j; the Resonator's are `(0, -1)`, `(0, 0)`, `(0, 1)`) and its ports
  as `dict(cell, side, role)`. Single-cell tiles are untouched: no `cells` means `((0, 0),)`, and
  their port lists stay plain side letters.
- **Building.** Each cell gets its own `parts.build_base_tray` / trough / rails in its own frame,
  moved with `parts.to_cell(obj, cell, mirror_y)` and merged with `parts.join_finished` (which keeps
  custom normals). The trays are not fused: neighbours keep the kit's 4 mm hairline (2 mm clearance
  each), and only the mechanism bridges it. New helpers in `spec.py`: `cell_origin`, `footprint`,
  `port_key` (`"E@0,-1"`).
- **Port check.** `export_glb.verify_ports` measures every port in the frame of its own cell, from
  the vertices inside that cell, against the same shared spec and the same 2e-6 limit. All five of
  the Resonator's pass: `W@0,-1`, `E@0,-1`, `W@0,1`, `E@0,1` at 4.2e-08, `E@0,0` at 3.5e-09.
- **Export.** The contact-shadow decal covers the footprint at 256 px per cell plus the margin
  (256 × 644 for 1×3). The metadata JSON and the manifest carry `cells`, `footprint` and the
  structured `ports`. One 2048² AO atlas for the whole piece (37 % filled).
- **Viewer.** A tile with `meta.cells` gets a layout of its own: the piece on `board_3x3`, its
  origin cell on the middle cell, framed like its concept (`ortho: 3.55`). It is placed through
  `pieces` (not `tiles`: it is not a link of the circuit), and `pieceTrack()` builds one track per
  path of the piece. `R` turns the whole piece about its origin cell, `O` orbits.

### The piece

- **Wings** (`ArchLeft` / `ArchRight` and their `…Coil`, `…LED`). The Straight Pipe's trough and
  rails, port to port, in an ivory basin. Over each stands a pickup arch: two brushed-steel flanges
  (a true half circle, 60 mm of steel radially), 21 round copper bars between them, an amber arc
  inset in each outward face, on two steel feet. A boosted marble clears the bars by 118 mm.
- **Couplers** (`CouplerLeft` / `CouplerRight`, `…LED`). Two brass rods run from a terminal on the
  arch's inner foot over both tray walls into the bezel, each carrying an open copper spring in two
  sections. A steel saddle with a gunmetal cap stands on both rims, over the seam, with an amber
  bar in a pocket on top.
- **Core** (`Bezel`, `Lugs`, `CoreRingLED`, `CoreCoil`, `Socket`). A cream basin; a gunmetal ring
  with a broad dark land and a narrow amber rim inside it; four L-shaped steel lugs with an amber
  slot each; a copper-lined bowl (`CoreCoil`, its turns drawn analytically by `kit.js` like the
  Pulse Core's) with the Pulse Core's golden dish at its bottom. Reworked after review: the lip of
  the bowl is flush with the slate bed of the exit (both at z = 84 mm, no step), the bed ends on
  the lip along its arc, and the bowl falls 18 mm from there to the dish. Nothing crosses the
  copper: the exit rails start 240 mm out, just outside the lip, and leave through a 238 mm gap in
  the bezel, whose walls now stand in the bed. The dish is 30 mm lower than the Pulse Core's, so
  the well under the core is cut deeper than the kit's.
- **Animation** (`RESON` in `main.js`, a pure function of `t` like everything else). Two marbles
  enter the wings together and roll straight through at the kit's 0.85 tiles/s, untouched. As they
  come in under the flanges the arch arcs flare (0.9 idle, 6.3 at the peak, the copper under them
  warming); 0.13 s before they are under the middle a pulse sets off along both couplers (a small
  glow runs inward over 0.1 s, the coupler bars flare to 6.0); the core ring lights; a third orb
  grows in the dish, 12 % larger than the others (`RS_GROW`), and takes the charge for half a
  second while the dish glows under it; then it is lifted out of the bowl to just over its riding
  height, let down onto the rails as it crosses the lip and rolls out of the core's `+X` port while
  the other two leave theirs. All
  three are full size together for 0.6 s of each 3 s loop, and each is one of the kit's analytic
  orbs (shadow, light pool, reflections; the pool holds four).

## Shuttle 2×

`blender/shuttle_2x.py`, from `shuttle-2x.jpg` (not `shuttle_2x_alt.jpg`), key `X`,
`?view=shuttle_2x`. A 1×2 piece: two parallel straight tracks and a carriage that slides on two
guide rods from over the one to over the other, making the orb under it 18 % larger. No other tile
was rebuilt or re-baked (their `.glb` files are byte-identical). Iterated with `--samples 32`
exports, then baked once at `--samples 128`.

![Shuttle 2x](renders/shuttle_2x_comparison.png)

- **Footprint.** Cells `(0, 0)` (track A, the origin) and `(0, 1)` (track B), the multi-cell
  conventions of the Resonator unchanged: one standard tray per cell with the kit's seam between
  them, mint basins (`CeramicFloorMint`), the Straight Pipe's trough and rails in each. Four ports,
  each measured in its own cell: `W@0,0` and `E@0,0` at 3.5e-09, `W@0,1` and `E@0,1` at 4.2e-08.
- **Palette.** Three new entries: `AnodGreen` (the lacquer of `AnodTeal` / `AnodRed` /
  `AnodBlue`, dyed emerald), `LEDEmerald`, and after review `GunSteel` for the posts (#5C6067, a
  dark blue-grey gunmetal steel; they were the lighter `ResonSteel`). Everything else is shared:
  `Gunmetal`, `Brass`, `Steel`, `Bore`, and `CopperWind` (the Booster Coil's analytic winding,
  here stacked along the rods through `windAxis`).
- **Static parts.** `PadLeftLED` / `PadRightLED`: an emerald ring flush in the slate of each track,
  between the rails. `Stanchions`: a chamfered dark-steel post on a bolted foot on the outer floor
  of each cell, 240 mm wide (it was 316 mm: no more room beside the rods than it needs), with a
  gunmetal seat round either rod end. The two posts are the same and carry no
  brass: the bronze is all on the carriage. `GuideRods`: two brushed steel rods from post to
  post, 32 mm thick (they were 25 mm), 100 mm apart (they were 200 mm); the tubes round them pass
  55 mm clear over a grown orb.
- **Carriage** (`ShuttleHead`, with `ShuttleLED` on the same origin). Rebuilt from the user's
  schematic and seven rounds of notes: an all-bevel block of anodised emerald, 526 mm long and
  320 mm wide, riding on two bronze bearing tubes (70 mm across, 100 mm apart). It is not
  symmetric. The tunnel is where the track is, and from it the pointy nose reaches 316 mm toward
  track A's stanchion (the lower-left end from the fixed camera) and the blunt tail 210 mm the
  other way. The housing is the intersection of 21 planes (`shuttle_2x.hull_planes`, solved in
  `_polytope`), so every face is flat and every edge a crease, then broken with a 3.4 mm bevel. The facets from the top down to the nose meet at 24° or more, the shallowest crease anywhere
  (crown against taper) is 12°, and every edge over 9° is shaded as a hard crease (the first
  builds smoothed anything under 30°, which made the top of the nose read as rounded):
  - nose: an upright face 175 mm wide and 98 mm tall that the two rods enter through bronze
    bushes (37 mm of face beside each rod), long tapering cheeks, a chin at about 40° down to the
    base, and over it a forehead at 48°, a brow at 24° up to the top, and a facet across either
    top corner;
  - tail: an upright face, short steep cheeks, a heel, and a deck the two bearing tubes leave by:
    two stubs round the two rods, 14 mm beyond the tail;
  - crown: the flanks are upright only up to z = 345 mm; from there one long bevel (113 mm on the
    slope, 57° from the horizontal) runs up to a flat top 196 mm wide, wider than the nose face;
  - taper: the top is that wide only at the nose. From 61 mm behind its front edge a second,
    oblique facet on each side (47° from the horizontal, turned 9° toward the tail) narrows it
    to 108 mm at the tail, and comes further down the flank the further back it goes, clear of
    the tunnel mouth and its LED. The tubes lie 22 to 37 mm under those facets;
  - an opening in each taper facet over the tunnel mouth, a 46 mm deep pocket: the bearing tube
    stands 9 to 24 mm proud of its floor and fills most of it;
  - air vents: two slots in each crown bevel ahead of that opening, three in each nose cheek (the
    side);
  - an arched tunnel for the orb (34 mm over a grown one, 33 mm either side);
  - a narrow stepped hexagonal bay in the top (80 mm wide), pointing at the nose, with a copper
    coil in the saddle between the two tubes.
  `ShuttleLED` is a strip round each tunnel mouth and one continuous line round the front: up the
  chin edge of one cheek, across the foot of the nose face, down the chin edge of the other. It
  hangs from the rods and touches nothing else: 12 mm over both rims and both pairs of rails on
  its way across.
- **Export.** Both movers are `bake_hidden` (and `no_cull`): the carriage is in nobody else's
  baked AO, and it is now hidden for the contact-shadow decal too (`export_glb.py`; the decal of
  a tile with moving parts no longer depends on where they were built). The pockets of the
  carriage (vents, bevel openings, top bay) are flagged in a face attribute `uv_own`, and
  `export_glb._own_islands` gives each of their flat faces a UV island of its own. Smart UV
  Project had laid the floor and walls of a bevel opening over the facet it is cut into, so the
  bake painted the pocket's occlusion onto that facet: a hard dark panel beside the opening, on
  one side only. A tile without the attribute unwraps exactly as before.
- **Animation** (`SHUT`, `shuttlePose()`, `shuttleState()` in `main.js`; pure functions of `t`).
  Each 3 s period a pair of marbles runs the two tracks, the one on the open track 0.16 s behind.
  The carriage is docked over track `k mod 2` for the `k`-th pair: the orb under it grows to
  118 % inside the tunnel, glows brighter and a shade more golden, and rides 21 mm higher on the
  same rails; the strips flare from 0.8 to 5.9 as it passes and a small emerald point light in the
  tunnel lights track and orb. The other orb rolls past its ring as it came. 1.25 s into the
  period, when its orb is clear, the carriage slides to the other track in 0.9 s (ease in, ease
  out) and the two rings cross over: the one under the carriage is the bright one (4.7), the other
  a dim glow (1.3).
- **Shadow and GTAO while it slides.** A part that travels a whole tile cannot use the rule of the
  Aegis Clamp's jaws (shadow map every frame, GTAO once at rest): its occlusion would stay behind
  for most of a second and snap on arrival. A controller can now ask for both on every frame its
  pose changes (`liveAO`, see `poseStatic`), and `poseStatic` looks at pieces as well as tiles. So
  for 0.9 s of every 3 s this view pays the rebuild frame; docked, both are cached as everywhere
  else (the smoke test checks both halves).
- **Viewer.** `pieceLayout()` replaces the Resonator's fixed layout: a piece sits as near the
  middle of the 3×3 board as the grid allows (an even span on the middle cell and the one nearer
  the camera), the camera frames the piece's own centre, and the shadow frustum grows by the
  offset so that it still holds the piece after `R` (which turns it about the middle of the board).

## What changed against r170

**1. Three.js r170 → r187.** `web/vendor/` holds `three@0.187.0`: `three.module.js` +
`three.core.js` (the npm package ships no minified build), the loaders, `OrbitControls`, the
post-processing passes and shaders listed under Layout, and the matching Draco glTF decoder. The
root `package.json` is untouched. The frame is drawn by `WebGLRenderer` through an `EffectComposer`
on a half-float, 4× MSAA target:

`RenderPass → GTAOPass → UnrealBloomPass → OutputPass (tone map + sRGB) → finish (vignette + dither)`

(That was the chain of this pass. Since the GPU budget change it is
`scene → AO composite → UnrealBloomPass → finish (tone map + sRGB + vignette + dither)`, with
`GTAOPass` used as a baker outside the composer.)

The kit's `onBeforeCompile` injections had to be ported: r187's physical shader keeps the albedo
in `material.diffuseContribution`, the specular tint in `material.specularColorBlended`, and reads
the DFG term once up front (`material.dfg`), which the softbox roughness trick has to recompute.

**2. A real HDR studio.** `blender/bake_studio_hdr.py` builds a small photo studio in Cycles and
path-traces it from the centre of the board into `assets/studio_env.hdr` (1024×512 RGBE): a key
softbox overhead left (radiance 6.9 measured), a fill strip (3.5), a low rim strip (2.3), a top
scrim, two white cards, three black flags, pale walls and the warm cream tabletop with the board
on it. The viewer PMREM-filters it for all image-based lighting. It replaces the procedural white
tent, whose brightest texel was barely above 1: metals now have something bright, shaped and
contrasty to mirror, and the lower hemisphere bounces warm cream instead of grey.

**3. Selective HDR bloom.** The scene is rendered in linear HDR, so "is a light source" is simply
"is brighter than 1.15". The stock luminance high-pass lets a whole pixel through once it crosses
the threshold; it is replaced by a soft-knee subtractive one, so only the excess blooms. With
`?debug=bright` the bloom input shows the cyan LED arcs, the cannon's barrel slot, bolt and muzzle
flash, and faint glints on the copper beside a boosted marble; the ceramic and the board
contribute nothing. Emissive levels were re-authored in HDR (arc ×1.35 idle to ×4.25 at a pulse).
The arches, the capacitor jewel, the Pulse Core LEDs and the marbles also keep their additive
halo sprites from r170, at about half the old opacity; the bloom carries the rest.

**4. GTAO + 2048² baked AO.** `GTAOPass` works in the orthographic camera (radius 0.14 and
thickness 0.30 in world units, 16 samples). Its Poisson denoise needed a much tighter depth
tolerance than stock (0.04 instead of 2.0 world units), or it blurs across a tray wall. Sprites,
contact decals, board lines and the energy bolt are hidden from its normal pass. The baked AO atlas
went from a 1024² JPEG to a 2048² near-lossless WebP (1024² for the pipes, `EXT_texture_webp`),
baked without supersampling at 2048.

**5. Marble grounding and light pools.** Marbles no longer cast shadow-map shadows or carry point
lights. Every kit material receives the positions of up to four marbles and shades them
analytically: a soft key shadow with a distance-based penumbra, contact occlusion under the
sphere, a warm golden pool that scales with the marble's glow, the marble as an area light on
nearby surfaces, and its mirror image in metals (rails, arch legs, the cannon's steel funnel).
A marble seated in the Pulse Core throws only 30 % of that light: the coil already carries the
r170 seated-marble caustic, and the two together flooded the copper and hid its windings.

**6. Micro-textures, anodised metals, finish.** `tools/make_textures.py` synthesises four
exactly tileable 512² RGBA textures in the Fourier domain (slope in RG, satin mask in B, albedo
clouds and flecks in A) for ceramic, board stock, slate and blasted metal. The kit samples them
tri-planar and feeds normal, roughness and albedo. They replace the 128² start-up noise.
`AnodTeal` and `AnodRed` became clear-coated physical materials (metallic 0.86 / 0.82, roughness
0.34 / 0.36, clearcoat 0.55 / 0.50); brass, copper and the steel funnel were retuned for the HDR.
A warm radial vignette and a triangular dither finish the frame.

**Tone mapping.** `NeutralToneMapping` stays the default. `?tm=agx` was compared on the same
frame: it turns the cream board grey and desaturates the teal, the terracotta and the copper,
which is the opposite of the concept palette.

## Metrics

From `assets/manifest.json`, file sizes and `renderer.info` (`node tools/capture.mjs info`).

| Tile | `.glb` bytes, r170 | `.glb` bytes, r187 | Triangles | AO atlas | Draw calls solo |
|---|---|---|---|---|---|
| `pulse_core` | 219,172 | 774,164 | 11,024 | 2048² WebP | 85 |
| `straight_pipe` | 63,900 | 139,152 | 2,484 | 1024² WebP | 49 |
| `elbow_pipe` | 84,236 | 202,200 | 4,879 | 1024² WebP | 49 |
| `booster_coil` | 220,168 | 819,720 | 7,540 | 2048² WebP | 79 |
| `rail_cannon` | 224,200 | 690,080 | 11,132 | 2048² WebP | 85 |
| `empty_ceramic` | n/a | 81,416 | 824 | 1024² WebP | 38 |
| `heavy_core` | n/a | 882,440 | 16,678 | 2048² WebP | 109 |
| `aegis_clamp` | n/a | 889,888 | 16,181 | 2048² WebP | 109 |
| `splitter` | n/a | 763,748 | 7,295 | 2048² WebP | 75 |
| `alternator_gate` | n/a | 884,100 | 16,684 | 2048² WebP | 91 |
| `momentum_bend` | n/a | 900,584 | 11,341 | 2048² WebP | 89 |
| `resonator` (3 cells) | n/a | 1,111,660 | 27,671 | 2048² WebP (835,612 B) | 144 (with `board_3x3`) |
| `shuttle_2x` (2 cells) | n/a | 848,456 | 10,146 | 2048² WebP (704,036 B) | 92 (with `board_3x3`) |

The draw-call column is the per-frame path; see [GPU budget](#measured) for what a frame costs
now. Every tile is under the 1–2 MB budget; the heaviest single-cell tile is 0.90 MB, the 3-cell Resonator 1.11 MB. Geometry of the r170 tiles is
unchanged, so their growth is the AO atlas alone. Each `.glb` embeds its atlas and its contact-shadow decal; the copies
in `assets/textures/<tile>_ao.webp` and `<tile>_contact.png` are for inspection and are not
downloaded.

Shared look-dev assets (budget 2–5 MB):

| | Bytes |
|---|---|
| `assets/studio_env.hdr`, 1024×512 RGBE | 2,097,202 |
| `assets/textures/micro_ceramic.png`, 512² RGBA | 686,966 |
| `assets/textures/micro_board.png` | 719,135 |
| `assets/textures/micro_slate.png` | 721,151 |
| `assets/textures/micro_metal.png` | 683,929 |
| Total | **4,908,383** |

That is at the top of the budget. The HDR is flat RGBE (the format has no better compression) and
the micro textures are noise, which PNG barely compresses; see the rough edges below.

Full mini-board (7 tiles, board, up to 3 marbles), as measured in the look-dev pass, before the
GPU budget change and before `empty_ceramic` (which adds 81,416 bytes to the download):

| | r170 | r187 |
|---|---|---|
| Draw calls per frame | 90–91 | **253** |
| Triangles submitted per frame | about 46,900 | about 134,700 |
| Shader programs / textures | 22 / 18 | 41 / 46 |
| Tiles on the wire | 811,676 | 2,625,316 |
| Whole download: tiles, boards, metadata, rig, HDR, micro textures | 842,814 | **7,567,945** |
| `web/vendor/` (three + addons + Draco), uncompressed | 1,643,944 | 3,243,599 |

Where the 253 draw calls of a board frame go (measured by switching passes off, and by timing
`renderer.render` with and without shadow maps):

| Pass | Draw calls | Triangles |
|---|---|---|
| Colour (`RenderPass`) | 94 | 46,000 |
| Key-light shadow map (VSM) | 68 | 42,800 |
| GTAO: depth + normal redraw of the solid geometry, AO, denoise, blend | 76 | 45,900 |
| Bloom: high-pass, 5 mips × 2 blur directions, composite, blend | 13 | 13 |
| Output + finish | 2 | 2 |

The r170 column is copied from that build's README and was not re-measured. Its 90 calls and
46,900 triangles match this build's colour pass alone, so it very likely did not count the shadow
pass, which both builds have. Like for like, the new cost is the GTAO and bloom rows: 89 draw calls
and one more pass over the geometry. The GTAO pass does not redraw the shadow map (stock, it
would: 320 calls); `web/main.js` suspends shadow auto-update around it.

Solo draw calls include the showcase board, one marble and the same chain. The `pulse_core`
triangle count in the manifest includes its own marble mesh, which the viewer replaces with the
pooled marble (10,064 triangles on screen). Every placement of a tile type is a clone that shares
geometry, materials and textures. There is still no instancing or mesh merging.

**Frame rate on a real GPU was not measured.** Every capture and the smoke test ran in headless
Chromium on SwiftShader (about 0.5 fps on the board at 768 px with the full per-frame chain, about
3 fps since the GPU budget change), which says nothing about hardware. `?gtao=0`, `?bloom=0`,
`?msaa=0`, `?gtaoCache=0` and `?shadowCache=0` exist to measure each part, and `?perf=1` shows the
numbers in the page.

## Honest notes

**What made the biggest visual difference, largest first.**

1. **Marble shadows and light pools, with GTAO.** This is what makes the board read as objects
   sitting on a desk. In r170 a marble floated over its track; now it presses a soft shadow into
   the slate, lights the rail flanks gold, and shows up in the copper beside it. GTAO adds the
   contact shading the baked atlas cannot have between separate tiles and under moving parts.
   `renders/ab_post.png` shows the corner of the board with each of them switched off.
2. **The HDR studio.** The lustre of the teal flanges, the copper rails and the brass comes from
   mirroring a 7× softbox next to a black flag. No material change did as much as giving the
   metals something to reflect. It also took the most tuning: the first bake had dark walls and
   every metal went dull, so the room now has a faint uniform glow.
3. **HDR bloom on true emitters.** Small in area, large in effect: the cyan arcs and the muzzle
   flash now read as light. It is deliberately weak (strength 0.36); stronger made the arcs milky.
4. **Clear-coated anodised metals.** Visible on the arch flanges and the cannon bezel as a second,
   sharper highlight over the satin base.
5. **Micro-textures.** Clearly visible in a solo tile or a close-up (ceramic orange-peel, slate
   grain, board fibres), barely at the default board zoom. They cost 2.8 MB for the smallest
   on-screen effect of the six.
6. **2048² AO atlas.** Crisper crevices around the tray rims and the arch feet at close zoom,
   invisible at board zoom, and the reason the tiles are 3–4× heavier.
7. **The r187 upgrade itself** changed nothing visible. It cost a shader port and bought the
   current `GTAOPass`, `HDRLoader` and `OutputPass`.

**Against the concept art.** Closer in grounding, glow and metal lustre. Still short of it in two
ways: the concept's ceramic has a softer, more photographic falloff across each tray (ours is
flatter), and the concept marble is a clearer amber glass with a visible interior, where ours is
a glowing translucent ball. The cannon barrel reads lighter and more orange than the concept's
deep red, mostly because the bloom of its charged slot spills over it (`renders/ab_post.png`,
first two panels).

**Rough edges.**

- Verified only in headless Chromium on SwiftShader. Not opened in a desktop browser or on a real
  GPU: no frame rate, and no check of half-float MSAA targets, `textureGrad` or GTAO on real
  drivers.
- The smoke test (174 checks, 0 console errors or warnings) reads viewer state and checks that the
  `B` / `G` / `V` toggles change and restore the picture, that animated frames rebuild neither the
  shadow map nor the GTAO buffer, that a forced rebuild reproduces the cached frame bit for bit,
  and that the cached frame matches the per-frame path. It does not compare against reference
  images.
- Captures of the look-dev pass were reproducible only up to the AO noise (`GTAOPass` seeded its
  noise texture with `Math.random`: 0.09 levels on average, about 1,000 of 1,048,576 pixels more
  than 4 levels apart). The seed is fixed now and a frozen frame is identical on every load. The
  plates other than the hero and `empty_ceramic` were not regenerated and still carry old noise.
- The live AO patches copy depth through a shader (`gl_FragDepth`), which can be one 24-bit step
  off, and they add three full-resolution half-float targets. The composer's two targets lost
  their MSAA and depth buffers in the same change, which by arithmetic frees more than the patches
  take; GPU memory was not measured.
- The 8-sample AO while orbiting or turning, the 2× MSAA default on 2× displays and
  `bloomRes` were checked for errors, not judged by eye on a real display.
- `empty_ceramic` shows the same micro-texture grain as every other tile of its type would; with
  nothing on it, a row of blank trays will show the repeat sooner than the mechanism tiles do.
- GTAO leaves a few one-pixel dark specks at depth discontinuities (`?debug=ao`); they are below
  visibility in the composed frame at `ss=2`, not verified at 1× on a real display.
- The micro textures are sampled in object space, so every tile of one type shows the same grain
  in the same place. A two-scale read hides the 512² repeat within a tile.
- The shared assets total 4.9 MB against a 2–5 MB budget. A 512×256 HDR (0.5 MB) would probably
  do, since the viewer only uses it PMREM-filtered and blurred for the marble, and the micro PNGs
  would shrink a lot as lossy WebP. Neither was tried.
- The marble light pool and shadow are analytic and per-material: a marble does not shadow another
  marble, and nothing but the marbles gets this treatment (the cannon's bolt lights nothing).
- At most four marbles are shaded (`MAX_ORBS`); the board runs three.
- `blender/studio.py` and `blender/render_cycles.py` still use the Round 3 dome / tent, so a Cycles
  reference still would not match the new studio. No Cycles plates were made in this pass.
- The first plates of this pass were made after a `--materials-only` patch that dropped the two
  geometry-derived extras (the analytic copper windings of the arches and of the Pulse Core coil).
  The patch now recomputes them (`geometry_extras()` in `blender/export_glb.py`) and every plate
  was regenerated; a new geometry-derived extra would have to be added there too.
- `heavy_core`, `aegis_clamp` and `splitter` were first modelled by eye, then reworked twice from
  written lists of corrections against the concepts (body, seams, screws, intakes, niches, arms and
  metals of the Heavy Core; arms, heads and front wall of the Aegis Clamp; head, hinge and tongue of
  the Splitter). Still only seen in headless software GL: not on a real display, frame time not
  measured on a GPU.
- Heavy Core: the concept's body is a little larger against its ring than the kit's basin allows, so
  the screws are about three quarters of the painted size and the bronze beside the exit channel is
  narrower. The plunger is the Pulse Core's, which stops 37 mm short of the marble at rest; the
  painting shows it touching.
- Aegis Clamp: arm, stud and head follow the written corrections, not a measurement of the painting
  (there the studs read nearer 70° round the rim; here they are at 28°, close to the wall, as asked).
  The head bodies are the arm's blue; the painting may show them greyer. The pillars are slimmer
  along the wall than painted and their upper screws sit toward the inner side. The foot's front is
  1.5 mm behind the tray's own front face, not proud of it (only the rubber pads are): the port plane
  is 4 mm away and belongs to the neighbouring tile. The outer half of each pillar simply stands in
  the ceramic border (the two solids overlap; there is no machined seat).
- The Aegis clamps redraw the shadow map on every frame they move (about 0.5 s of each 3 s loop) and
  the GTAO once they stop. That is the full bake of one tile, and it was not profiled.
- The plasma barrier is a single blended layer: it does not refract or blur what is behind it, it is
  left out of the GTAO and it casts no shadow. Nothing sorts it against a second transparent
  object, because the kit has none.
- The Splitter is not physical where it matters least: the half marbles roll on the slate between
  one rail and nothing (the straight rail only joins them at the port), and a neighbouring tile
  would receive a 0.8 marble that sits between its rails instead of on them. Only the solo view
  exists; nothing downstream of a splitter was built. Its slate is the kit's, darker than the
  concept's. The head is shorter than painted: its point has to be where the marble is when it
  splits and its hinge is on the straight rail, which leaves 175 mm in front of the hinge for block and blade together.
  From the fixed camera the blade's far face is seen at a grazing angle and reads darker than the near one.
- Alternator Gate, where it departs from the brief and the paintings. In the Straight state the cam
  does not stand in the side port: it parks outside the lane, as in both the concept and the
  schematic, and the side exit is simply not taken. Lane and guide face are sized for the
  standard marble (4.3 mm off the cam); a marble grown 15 % by a Booster Coil
  would graze it, and no view sends one. Through the junction the marble rolls on the bed and the
  turntable deck, for about 70 mm either side with one rail only. The gears are not where they are
  painted (their centres follow from the tooth counts and one module), the bridge is a simpler strap,
  and the white ceramic half-ring round the turntable is not built. The three small gears stand
  22 mm proud of their wells while the turntable's teeth are flush with the bed. With the pivot
  pin gone nothing marks the turntable's axis; the cam is thinner and browner than painted, as asked.
- The Alternator Gate redraws the shadow map on every frame the cam swings (0.42 s of each 3 s) and
  the GTAO once it stops, so the ambient occlusion under the cam is stale for that long. Not
  profiled. The gate only exists as the last tile of its solo view: nothing downstream of either
  exit was built.
- Momentum Bend: only the top of the track is banked. The trough tips inside its flat channel, so
  under the raised outer side there is a hidden void, and the liner's outer wall leans out of the
  floor (the tube hides most of it). The clamps' inner legs are sunk 3 mm into the steel lip rather
  than bolted to it, and from the fixed camera they are mostly behind the tube. The tube is plain:
  no ribbing, and it lies 10 mm into the floor. The streak is a handful of additive quads, thinner
  and shorter than the painted burst. It shoots out ahead of the marble,
  which is not how a trail behaves; it was put there so that it shows at all in a solo view, where
  the marble is gone 110 mm past the port. The bend was only run `W` to `S`; the reversed direction
  the Elbow Pipe supports was not tried, and the tile is not on a board.
- Resonator, against the painting: the four lugs stand on the diagonals of the cell (where they are
  painted; on the axes they would sit in the exit and on the couplers), and the bezel is cut open
  over the exit, where the painting shows a closed ring with the rails running under it: a marble
  riding the rails is taller than the bezel. The arch's "turns" are 21 separate bars, not a wound
  coil; the core coil is a smooth dished surface with concentric analytic grooves, not a spiral.
  The clamp has no bright end plates, the springs are a shade thinner than painted, and the piece
  stands on the 3×3 board while the painting shows a larger one.
- The induced orb does not roll out of the bowl: it is lifted (88 mm, from its seat to riding
  height) and let down onto the rails, clearing the dish by 2.1 mm at the closest point. With the
  lip at bed level the bowl is 116 mm below the top of the bezel: it reads as a deeper pot than the
  painted one, and the seated orb sits wholly inside it. It appears out of
  nothing in the dish; there is no arc or beam from the couplers to it.
- The Resonator is the heaviest asset by far (27,671 triangles, 1.11 MB; the two couplers alone are
  7,104 triangles of spring). Its view draws 67 calls a steady frame on a 3×3 shadow frustum with a
  4096² shadow map. Not profiled on a GPU.
- Multi-cell support was exercised with this one 1×3 bar only: no L-shape, no 2×1, no piece on a
  circuit with other tiles (nothing feeds the wings or takes the three exits), and `R` was checked
  for one quarter turn in the solo view.
- Shuttle 2×, the loop: the brief's loop sends one marble at a time (A, then B). The painting shows
  a marble on the open track while the carriage doubles the other, which that loop cannot produce,
  so every period sends a pair, one per track, and the carriage alternates. The orb on the open
  track is not doubled.
- Shuttle 2×, against the schematic: its proportions were not followed exactly (length : width
  1.6 where the sketch has 1.3; 290 mm tall, nearly as tall as it is wide, because the tunnel
  has to clear a grown orb and the rods run above the tunnel). The nose face is 175 mm wide (both
  rods enter it), so the point is made by the chin, the forehead and the taper of the cheeks, not
  by a narrow tip. "Narrower on the axis of the rails" was read as a narrower top opening, still
  long along the rods. The three-slot vents are in the nose cheeks, the vertical side faces of the
  nose; the flank proper has no room for them beside the tunnel mouth. The coil is from the
  painting, not from the schematic. Docked over track B, 100 mm of bare rod shows between the tail
  and its post. The
  rings are 110 mm across
  (they must fit between the rails) and the marble mostly hides the one on the open track in the
  plate; the board is 3×3, not the painted 3×4, so the piece is off the middle of it.
- Shuttle 2×, cost: while the carriage slides (0.9 s of every 3 s) every frame redraws the 4096²
  shadow map and re-traces the GTAO, 91 calls / 30,919 triangles against 47 / 10,763 docked. Not
  profiled on a GPU. The carriage's baked AO was taken where it was built, over track A, with the
  stanchion beside it; it is not re-baked for track B. The emerald point light casts no shadow and
  spills a little past the carriage onto the floor.
- Shuttle 2×: `R` was checked for one quarter turn; nothing feeds the two tracks or takes the two
  exits, and the piece is not on a circuit.
- With a splitter last on a longer circuit the pool of four marbles could run out (one marble
  becomes two); the solo view never needs more than two.
- Neither Arc 1 tile is on a board with other tiles yet. The source / sink logic is shared with the
  Pulse Core and the Rail Cannon, but only the solo views were exercised.
- Everything listed under "Rough edges" in `../mini-board-fable/README.md` about the models
  (eased marble drop, barrel recoil intersecting the bezel, no LODs, no instancing) still holds.

## Layout

```
blender/bake_studio_hdr.py  the softbox studio -> assets/studio_env.hdr (+ .json, preview)        NEW
blender/materials.py        palette + kit extras (micro family, coat / coatRough)
blender/export_glb.py       tile registry -> cull -> AO bake -> decal -> Draco glb + JSON + manifest;
                            2048² WebP atlas, --materials-only
blender/spec.py, parts.py, <tile>.py   unchanged geometry (only the per-tile ao_size)
blender/empty_ceramic.py    the blank tray: build_base_tray(ports=()), nothing else              NEW
blender/heavy_core.py       Arc 1 source: Pulse Core interior in a steel + bronze body, 3 charge bars  NEW
blender/aegis_clamp.py      Arc 1 sink: receiver cup, two arms with hammer heads, wall + plasma barrier  NEW
blender/splitter.py         T-junction: two elbow bends + one straight rail, hinge, head, tongue, spark  NEW
blender/alternator_gate.py  T-junction with a turntable cam, a meshing 4-gear train, bridge, two tell-tales  NEW
blender/momentum_bend.py    banked elbow + rubber accelerator tube, 4 copper clamps with LED slits, stator  NEW
blender/resonator.py        1x3 piece: two pickup arches, two spring couplers over the seams, ringed coil core  NEW
blender/shuttle_2x.py       1x2 piece: two tracks with ring pads, stanchions + guide rods, sliding tear-drop carriage  NEW
blender/studio.py, render_cycles.py    Round 3 Cycles rig, unchanged
web/main.js                 viewer: composer chain, static bake (shadow map + GTAO), live AO patches,
                            HDR environment, marbles, timeline, controls, ?perf=1 HUD
web/kit.js                  shared material kit: micro textures, AO model, analytic marble shading
web/marble.js               the marble shader
web/vendor/                 three r187: three.module.js, three.core.js,
                            addons/loaders/{GLTFLoader,DRACOLoader,HDRLoader}.js,
                            addons/controls/OrbitControls.js,
                            addons/postprocessing/{EffectComposer,RenderPass,ShaderPass,MaskPass,Pass,
                              OutputPass,UnrealBloomPass,GTAOPass}.js,
                            addons/shaders/{Copy,LuminosityHighPass,Output,GTAO,PoissonDenoise}Shader.js,
                            addons/math/SimplexNoise.js, addons/utils/{BufferGeometryUtils,SkeletonUtils}.js,
                            draco/ (glTF decoder)
tools/make_textures.py      the four micro-surface textures                                        NEW
tools/capture.mjs           shot / series / eval / test / info (headless Chromium), default port 8786
tools/make_plates.py        the proof plates
tools/serve.py              static server, default port 8786
assets/                     <tile>.glb + <tile>.json, three boards, manifest.json,
                            studio_rig.json (studio, env, key, post), studio_env.hdr, textures/
renders/                    plates (make_plates.py keeps its raw captures in renders/.frames/, safe to delete;
                            the smoke test writes renders/test_*.png)
```
