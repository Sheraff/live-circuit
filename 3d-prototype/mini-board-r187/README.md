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

The pass before last built nothing new: [Kit v2 consolidation](#kit-v2-consolidation) folds the 13
tiles into one 28-entry palette, shared bowls and hardware, one static mesh per material and three
shared contact-shadow decals. Sections after it describe each tile as it was first built and still
use the material names of the time; that section has the table that maps them.

The latest pass is [Renderer v3](#renderer-v3-half-the-frame): the four parts an M3 profile showed
the frame time going to (bloom, multisampling, the marble loop, the moving parts' map) are replaced,
and the limit of 16 marbles is gone. Before it came the renderer itself: [Renderer v2 and the duel](#renderer-v2-and-the-duel). One
composite pass instead of a composer chain, one kit shader instead of one per feature set, moving
parts that no longer force a shadow or GTAO rebuild, sixteen marbles, and a 27-tile scene on two
facing 4×4 boards to measure it with. Where an older section describes the composer, the 60 fps
cap, the 1.5 pixel-ratio cap or `liveGtao`, that section is the record of its time and Renderer v2
is what runs.

| Plate | File |
|---|---|
| The duel: 27 tiles of all 13 types on two facing 4×4 boards, live, 1024² | `renders/duel_board_hero.png` |
| The same instant up close: the engagement lane, bolts leaving both sides, both shields up | `renders/duel_board_closeup.png` |
| Kit v2 contact sheet: six consolidated tiles with their draw calls and material counts | `renders/consolidation_check.png` |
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

## Renderer v3: half the frame

Renderer v2 was profiled on an Apple M3 MacBook Pro (3600×2190 buffer, 2× Retina, 120 Hz) with
`?view=duel&perf=1`: **9.38 ms of GPU a frame**, 90 to 95 % GPU residency at 120 fps. Switching one
part off at a time gave its share:

| Switch | GPU ms | What it removed | Share |
|---|---|---|---|
| (none) | 9.38 | | |
| `bloom=0` | 6.0 | the bloom chain | 3.4 ms |
| `msaa=0` | 6.75 | 2× multisampling of the scene target | 2.6 ms |
| `orbs=0` | 8.0 | the 16-marble loop in every kit pixel | 1.4 ms |
| `movers=0` | 8.5 | the moving parts' 1536² map | 0.9 ms |

Those four are 8.3 of the 9.4 ms. This pass replaces each of them, and it lifts the limit of 16
marbles. The picture is meant to be the same: lights as bright, edges as clean.

![Renderer v2 against v3](renders/perf_v3_before_after.png)

Top to bottom: the duel and its close-up, v2 on the left (kept as `renders/duel_v2_hero.png` and
`renders/duel_v2_closeup.png`) and v3 on the right, same instant; crops of the close-up pair, the
marble's gleam in the copper rails and the emitters; then the edges at native pixels (a 2048 px
frame, magnified ×3) without anti-aliasing, with FXAA and with 4× MSAA, and `?stress=24`.
`python3 tools/make_plates.py perf` rebuilds it.

**None of this was timed on a GPU.** Everything here ran in headless Chromium on SwiftShader, which
measures nothing about an M3. What follows counts the work (draw calls, programs, texture reads);
the milliseconds have to come from the same page on the same machine:
`python3 tools/serve.py 8788`, then `http://127.0.0.1:8788/?view=duel&perf=1`.

### v2 against v3

Fresh page per view, frozen at `t=32.11`, 1024² (`node tools/capture.mjs info`).

| | Renderer v2 | Renderer v3 |
|---|---|---|
| Marbles shaded at once | 16 (`MAX_ORBS`, a loop in every kit pixel) | **64** (the pool; nothing loops over them) |
| Marble work per pixel | up to 16 loop iterations, everywhere | **none** on ceramic, board, slate and ground; 2 to 4 `texelFetch` on metals; 2 reads under a marble's decal |
| Micro-surface reads per pixel | 6 `textureGrad` (tri-planar) | **1** `texture2D` with the hardware's mips |
| Far ground, per pixel | the kit material: environment, key light, the marble loop | **a constant** (no texture, no light) |
| Bloom reads a frame, 3600×2190 | 19.7 M (8 per pixel of the high-pass, 14 to 46 per pixel of five gaussians, 5 to add them) | **13.5 M** (16 exact + 5 a level down + 4 or 5 a level up, 8 at the top); 7.6 M with `?bloom=fast` |
| Bloom's largest target | 960×584 (capped), 12 draws | 900×548 (a quarter of the frame), 15 draws |
| Moving parts' map, duel | 1536², two blur passes: 23.6 M reads on every frame a part moved | **512²**, 4× multisampled, one 5-tap pass: 1.3 M reads |
| Scene target on a 2× display | 2× MSAA: 15.8 M samples, then a resolve | **no multisampling**: 7.9 M; FXAA in the composite |
| Composite reads per pixel | 3 | 7 on a flat pixel, 11 on an edge (FXAA: 4 more, then 4 more) |
| Kit programs: board / duel | 4 / 7 | 5 / 9 |
| All programs: board / duel | 23 / 30 | 29 / 37 |
| Steady draw calls: board / duel | 102 / 258 | 107 / 263 |
| Duel stepped through two periods | 306 calls on average, most 320 | 310, most 324 |
| Duel, a frame that rebuilds shadow map + GTAO | 599 calls | 604 calls |
| Triangles, duel | 226,587 | 226,622 |
| Textures: board / duel | 46 / 54 | 50 / 58 |
| Materials in the scene: board / duel | 98 / 269 | 194 / 365 (the pool: 64 marbles and their halos) |

Draw calls and programs went **up**, not down: five more calls a frame (three more bloom levels, two
decal draws) and six more programs on the board (the two decals, the flat ground, the movers' blur, one
more bloom program, one more kit tier). What went down is the work per pixel, which is what the M3
profile showed the time going to. The bloom figure is the least certain of them: reads fell by a
third (by three fifths with `?bloom=fast`), most of what is left are single-texel fetches or reads
of textures a quarter the frame's size, but whether that lands under the 0.6 ms asked for has to be
measured.

### Marbles: decals, and a grid for the metals

v2 had every kit material loop over up to 16 marbles on every pixel of the frame: shadow, contact
shade, light, mirror image. v3 has no such loop (`MAX_ORBS` is gone) and splits the work in two.

**Decals** (`createMarbleDecals` in `web/kit.js`). Two instanced, camera-facing quads per marble,
drawn after everything static and before the marbles: all marbles in two draw calls.

- `MarbleShade` multiplies what is already in the target: the soft key shadow whose penumbra opens
  with distance, the contact occlusion under and beside the ball, the seat shade of a ball in a dish,
  and (a multiplier above 1) the ball's own warm light and the golden pool it focuses.
- `MarblePool` adds the gleam of that pool, which the dark slate carries too.

A flat quad on the slate would float 5 cm under a marble that rides the rails, so each fragment looks
up the static surface behind it in the depth and normal buffer the GTAO bake already keeps, and
evaluates the old formulas on that surface. It writes that surface's depth, so a jaw, a carriage or
the marble itself in front is left alone. While that buffer is stale (camera moving, a tile turning)
or absent (`gtao=0`) the surface is taken to be the slate plane.

**The gleam grid.** A decal can shade a rail but cannot put the marble's mirror image in it: that
needs the surface's own roughness and reflection vector. So metals read marbles again, without a
loop. Every frame the CPU fills a 32×32 grid over the board (cells of 0.3 units or more; a 128×32
float texture) with, per cell, the **two nearest marbles**: position, radius, light, grounding. A
metal pixel finds its cell with one `texelFetch` per marble (two more for the light of those in
reach) and adds the v2 mirror term for those two. The decal is about to multiply that pixel, so the
mirror image is divided by the same factor first and comes out as bright as v2 drew it.

This code exists only in the **detail tier** of the kit shader, which is what metals compile.
Ceramic, board, slate and both grounds do not contain it.

`?orbs=0` switches decals and grid off. `?stress=24` adds marbles: at least that many at once, the
extra ones riding every circuit's rails between the regular ones (they are not launched, caught or
fired). The smoke test runs it: 30 to 40 marbles through two periods, each with its decals, 0
rebuilds, 0 console messages.

### Two tiers, one read

- **Tiers.** `KIT_DETAIL` is a compile-time define: metals (the mirror image above) and whatever is
  wound or lathe-brushed (`groove`, `wind`, `brush`: ten reads with explicit gradients). Everything
  else is the base tier and has none of that code. Within a tier every feature is still a uniform,
  as in v2. Kit programs: 5 on the 3×3 board, 4 in most solo views, 9 in the duel (four of the five
  also exist in an instanced form).
- **Micro-surface.** v2 read the micro texture six times per pixel with explicit gradients and blended
  three projections. v3 reads it once, projected along the axis the face looks down most, with the
  hardware's mip chain (bias −0.5; the 8× anisotropic filter is off). The slow albedo clouds that hid the
  tile repeat were a second, larger read of the same texture: now two warped sines.
- **Far ground.** A flat plane with no grain, no shadow and nothing moving over it, under a distant
  key, an environment and an orthographic camera, is one colour. The far ground now writes that
  colour and computes nothing. It is measured, not derived: a small quad of the kit's own ground
  material is drawn far from the board into a 1×1 target when the view changes or the camera turns,
  and the far ground reads that texel in its vertex shader. The smoke test compares it with
  `?ground=full` on the board: 3 of 589,824 pixels differ by more than 4 / 255. On the duel at the
  instant of both muzzle flashes the largest difference anywhere is 4 / 255.

### Bloom: a quarter-size pyramid

v2: a high-pass at half the frame (capped at 960 px), four taps of the scene and four of the AO per
pixel, then five separable gaussians of 7 to 23 taps in two passes each.

v3:

1. **Prefilter** straight to a quarter of the frame. Each of the 16 scene texels under a bloom texel
   is fetched exactly once and thresholded on its own (same threshold and soft knee). A two-pixel LED
   strip gives all of its light wherever it lies. v2 averaged before it thresholded, which cost a thin
   emitter part of its light, and a cap below half the frame (`bloomMax=480`) skipped texels
   outright: that is the dimming seen on the M3. There is no cap any more and no AO read.
2. **Down**: 5 bilinear taps a level (centre and four diagonals, a `[1 3 3 1]` filter), halving to a
   few texels. 8 levels at every size tried.
3. **Up**: 4 bilinear taps a level, each level adding its own share; the finest goes through a 3×3
   tent first so it does not show blocks when magnified.
4. The composite reads the result, a quarter-size texture, with one tap.

The shares are fitted to v2, not tuned by eye. v2 summed five gaussians of known width and weight;
`BLOOM.fit` splits each over the two pyramid levels that bracket it so that energy and variance are
kept (the widths of the levels come from a 1D simulation of this chain). Measured on the close-up
pair, the five emitter crops are 1 to 4 / 255 brighter than v2 on average, none dimmer: the exact
prefilter passes a little more of a thin strip, and the AO no longer darkens what the bloom sees.

`?bloom=fast` swaps the prefilter for 4 bilinear taps (each the mean of 2×2 texels, thresholded per
tap): every texel still counts, a quarter of the reads. On the same close-up it is within 0.3 / 255
of the exact one on average and still brighter than v2 around the Aegis pane. A thin emitter that
moves can lose or gain a little as it crosses the 2×2 groups; that was not judged in motion. It is
there to be compared on the M3.

### Moving parts' map and edges

- **Map.** At most 512² (256² for one tile, 512² for the board and the duel; it was 512 / 1024 /
  1536). The target is 4× multisampled, so a silhouette still crosses a texel smoothly, and the blur
  is one pass of five bilinear taps. It is redrawn only when a part's world matrix changed by more
  than `1e-4` since it was last drawn. `?moversMap=1536` brings the old size back for an A/B.
- **Edges.** `?aa=fxaa|msaa|none`. On a display of 1.5 device pixels per CSS pixel or more the
  default is now `fxaa` with **no multisampling**: the composite runs FXAA 3.11's console kernel
  (four corner taps find an edge, a flat pixel leaves at once, an edge pixel takes four more along
  the edge) on a range-compressed copy of the HDR scene, before AO and bloom, in the draw it makes
  anyway. On a 1× display and in `?size=` captures the default stays 4× MSAA without FXAA, so the
  plates and the tests compare what they always did. `?msaa=N` alone means exactly N samples and no
  FXAA, as in v2.

### Honest notes

- **No GPU time was measured here.** The 9.38 ms → under 4 ms target is a prediction from the work
  removed, not a result. The four parts profiled at 8.3 ms are replaced by cheaper ones, but FXAA adds
  4 reads to every pixel of the composite and the bloom still reads the whole scene once.
- **Draw calls and programs rose** (table above). The kit is 5 to 9 programs, not the 6 to 8 asked for
  in every view: the duel has 9.
- **Metals mirror the two nearest marbles**, not all of them. Where three or more crowd within a
  marble's reach of one grid cell, the third has no mirror image there (its shadow, contact shade
  and light are decals and are always drawn).
- **Decals shade the finished pixel**, so a marble's shadow dims key and ambient light in a fixed
  proportion (55 % key) instead of dimming the key alone, and its light is tinted by the lit colour
  under it, not the albedo. Against the v2 close-up the mean difference is 1.1 / 255 and 0.07 % of
  pixels differ by more than 24.
- **Non-metals lost the marble's mirror image.** The honed slate under the rails carried a faint one
  in v2; it keeps the pool and the warm light.
- **Decals on a 2× display read a half-size depth buffer** (the GTAO's). Along a silhouette inside a
  marble's decal the shade can be a device pixel off. Captures use a full-size buffer, so the plates
  do not show what that looks like on the M3.
- **FXAA is not MSAA.** It softens edges it finds by contrast; a thin bright line can lose a little
  contrast, and sub-pixel geometry is not recovered. Judged only on captures at native pixels, never
  on a Retina panel. `?aa=msaa` is the v2 behaviour.
- **Moving parts' shadows are softer in the duel**: a texel is 21 mm there (it was 7 mm), so their
  penumbra is about half again as wide.
- **`bloomMax` and `bloomRes` are gone.** The pyramid always starts at a quarter of the frame.

## Renderer v2 and the duel

The 3×3 board is eight tiles and a marble or two. A match is two boards, two dozen tiles, a marble on
every circuit and every mechanism at work at once, on a 2× display at 120 Hz. This pass rebuilds
the frame for that load and adds the scene that measures it: `?view=duel` (key `D`), two facing 4×4
boards with all 13 tile types. [Renderer v3](#renderer-v3-half-the-frame) has since replaced four
of its parts (the marble loop, the bloom chain, the moving parts' map and the multisampling on a 2×
display); where this section describes those, it describes v2. The two plates below are v3.

![The duel, 27 tiles on two 4×4 boards](renders/duel_board_hero.png)

![The engagement lane up close](renders/duel_board_closeup.png)

Both plates are the live viewer at `t = 41.60`, 1024², `ss=2`; the second is the same instant with
`zoom=2.3`. On the M3: `python3 tools/serve.py 8788`, then
`http://127.0.0.1:8788/?view=duel&perf=1`.

### Before and after

Fresh page per view, frozen at `t=32.11`, 1024², headless Chromium on SwiftShader
(`node tools/capture.mjs info`). "Before" is the viewer as [Kit v2 consolidation](#kit-v2-consolidation)
left it.

| View | Steady frame: draw calls | Triangles | Shader programs (kit + the rest) | Textures | Materials |
|---|---|---|---|---|---|
| `board` (8 tiles) | 106 → **102** | 46,835 → 46,829 | 40 (16 + 24) → **23 (4 + 19)** | 44 → 46 | 73 → 98 |
| `resonator` | 52 → **42** | 28,294 → 28,276 | 34 (12 + 22) → **19 (3 + 16)** | 37 → 40 | 41 → 65 |
| `shuttle_2x` | 44 → **38** | 10,763 → 10,753 | 33 (11 + 22) → **20 (3 + 17)** | 37 → 40 | 30 → 57 |
| `aegis_clamp` | 48 → **43** | 17,752 → 17,744 | 37 (13 + 24) → **23 (4 + 19)** | 38 → 40 | 28 → 55 |
| `duel` (27 tiles), new | **258** | 226,587 | **30 (7 + 23)** | 54 | 269 |
| `duel` with `?instancing=0` | 368 | 226,587 | 24 (4 + 20) | 54 | 269 |

| | Before | After |
|---|---|---|
| Full-size passes after the scene | 3: AO blend and bloom blend into half-float buffers, finish to the canvas | **1**, to the canvas |
| Kit programs, every non-duel view shown in one session | 17 | **4** |
| All programs, the same session | 43 | **25** |
| Shadow-map / GTAO rebuilds while the simulation runs | one shadow redraw per frame of a moving jaw, cam or carriage; a GTAO trace when it stops | **0 / 0** |
| Marbles the kit can shade at once | 4 | **16** |
| Board, a frame that rebuilds shadow map + GTAO | 236 calls, 135,231 triangles | 229 calls, 133,709 triangles |
| Board on the per-frame path (`?gtaoCache=0&shadowCache=0`) | 239 calls, 137,203 triangles | 235 calls, 137,197 triangles |
| Duel, a frame that rebuilds both | | 599 calls, 634,039 triangles |
| Duel on the per-frame path | | 649 calls, 664,337 triangles |
| Live window, 1200×750 CSS px on a 2× display | 1800×1125 target (dpr 1.5), 60 fps cap, AO 1800×1125 RGBA16F | **2400×1500 target (dpr 2), no cap, AO 1200×750 R8**, bloom 960×600 |
| Whole download: `.glb`, metadata, HDR, micro textures, decals | 13,583,812 B | 13,591,220 B (`board_duel.glb`, 6,928 B, and its manifest entry) |
| Tiles + boards + decals (`manifest.totalBytes`) | 8,571,229 B | 8,578,221 B |

The duel row is one frozen instant on a fresh page, with 8 marbles and the moving parts' map already drawn; its
programs reach 33 (7 + 26) once every effect has fired. Stepped through two
periods it averages 306 calls (most 320): more marbles, their halos, effects, and the moving parts'
map, which is 38 draws and two blurs on a frame in which something moved. Triangles barely move
anywhere because no geometry changed; the few that went are sprites that are now hidden when dark.
Textures count render targets, and the moving parts' map is three of them. Materials are counted
over the whole scene; `info` prints the view's own, two fewer (the ground).

What the brief asked for and what was reached:

| Asked | Reached |
|---|---|
| One final composite pass instead of three full-size half-float composer passes | Yes. After the scene, the only full-size draw is the one to the canvas |
| Bloom chain at most 960 px, read from the scene target | Yes: 960×600 for a 2400×1500 frame |
| Native defaults: dpr up to 2, no fps cap | Yes; `?dpr=`, `?fps=`, `?msaa=`, `?bloom=`, `?gtao=` still override |
| Kit shader permutations collapsed to about 6 to 8 | **4** on the 3×3 board and in every solo view (was 16, 17 across all views); **7** in the duel, where three of the four also exist in an instanced form |
| At most 16 programs in total | **No: 23 on the board, 30 to 33 in the duel** (was 40). 19 to 26 of them are not the kit's and cannot be merged with it: see [the count](#one-kit-shader) |
| No shadow-map or GTAO rebuild while the simulation runs | Yes: 0 and 0 over two stepped periods of the duel, with 38 parts in motion |
| No snap when an animation ends | Yes. There is no rest pose any more and nothing is rebuilt when a part stops |
| 16 marbles, repeated static tiles batched | Yes: a pool of 16, and 145 meshes of the duel drawn as 35 `InstancedMesh` |
| Duel: 24 to 28 tiles, all 13 types, 8 to 12 marbles | 27 tiles (14 + 13), 13 types, 8 to 12 marbles (10.1 on average) |

### One composite pass

Before, the frame went through `EffectComposer`: the scene into a multisampled half-float target,
a full-size pass that multiplied the cached AO onto it, `UnrealBloomPass` (whose last step blends
the glow back over the full-size buffer), then a full-size pass for tone mapping, vignette and
dither. At 2700×1688 a half-float buffer is 36 MB; the chain wrote two of them and read them
back, every frame, after the scene itself.

Now (`web/main.js`, no composer):

1. The scene, once, into `sceneRT` (half-float, MSAA).
2. Bloom, read straight from `sceneRT`. A soft-knee high-pass writes a target at most 960 px on
   its longer side, with four taps per pixel so nothing between them is skipped; five mips of
   separable gaussian follow, then one small draw sums them into `bloomTex`. Twelve draws, the
   largest 960×600. One blur program serves all five mips and the moving parts' map: the kernel is
   a uniform.
3. One full-screen draw to the canvas: `scene × AO + bloom → Neutral tone mapping → sRGB → warm
   vignette → triangular dither`.

The cached GTAO buffer is what step 3 multiplies in. It used to be a full-size RGBA half-float
texture; the denoise now writes one 8-bit channel, and on a 2× display the trace runs at half the
frame (one AO texel per CSS pixel): 1200×750 bytes instead of 2400×1500 × 8. `aoScale=1` puts it
back to full size.

A live window now draws at the display's pixel ratio up to 2 (it was capped at 1.5 and 4.5 M
pixels) and at every refresh (it was capped at 60 fps). MSAA is still 2× at a pixel ratio of 1.5
or more, 4× below. A 1200×750 window on a 2× display: 2400×1500 target, 2× MSAA, bloom 960×600,
AO 1200×750. None of this applies to a fixed-size capture (`?size=`), which keeps 4× MSAA,
half-frame bloom and full-size AO, so the plates did not change for that reason.

The picture is the old one. Every plate was rendered again and compared with its predecessor.
Tiles with no moving part (Booster Coil, Splitter, Momentum Bend, Resonator, the pipes, the blank
tray) differ by at most 4 / 255 in any channel of any pixel. The board hero differs on 0.05 % of
its pixels by more than 8 / 255, the Pulse Core, Heavy Core and Rail Cannon on 0.13 to 0.23 %, the
Aegis Clamp, Alternator Gate and Shuttle on 0.9 to 1.3 %: in each case the moving part and the
shadow it casts ([below](#moving-parts)).

### One kit shader

`web/kit.js` used to switch each feature with a `#define` (`KIT_SPECK`, `KIT_UNDER`,
`KIT_VIGNETTE`, `KIT_FADE`, grooves, windings, lathe brush, micro texture ...), so every
combination a material happened to use compiled its own program: 16 on the board, 17 after every
view had been shown. Every feature is now a uniform of one shader body, and
`customProgramCacheKey` is the same for all of them. What still splits it is three.js itself:

| Kit program | Used by |
|---|---|
| standard + AO atlas | tile parts |
| standard, no atlas | boards, ground |
| physical + anisotropy | lathe-turned metal |
| physical + clearcoat | anodised parts |

The duel adds an instanced form of the first, third and fourth: 7.

The count that the brief capped at 16 is all programs, and that was not reached. The board
compiles 23 (was 40) and the duel 30 to 33. The ones that are not the kit:

| Program | Count |
|---|---|
| PMREM at start-up: equirect → cube, GGX convolution, GGX integration | 3 |
| Background | 1 |
| Key shadow map: VSM depth, two blur directions | 3 |
| GTAO bake: normals, trace, denoise | 3 |
| Moving parts' map: height | 1 |
| Blur (five bloom mips and the moving parts' map) | 1 |
| Marble | 1 |
| Contact decal | 1 |
| Halo sprite; additive effects (bolt, flash) | 2 |
| Bloom high-pass, bloom sum | 2 |
| Final composite | 1 |
| **Board** | **19** |

The duel has the instanced forms of the shadow depth, the GTAO normals and the decal, plus the
Aegis shield and the Splitter spark: 23 on its first frame, 26 once every effect has fired (three more forms of the additive effects), which makes 33 with the kit's 7.

Each is a different job with a different vertex layout or output. Folding them into fewer
programs would mean branches in full-screen shaders that run on millions of pixels, which is the
cost this pass set out to remove. The three PMREM programs are used once, at start-up.

Material objects went up, not down: 73 → 98 on the board. The marble pool grew from 4 to 16
(one `ShaderMaterial` each, one program between them), and every material on a moving part has a
twin that reads no cached AO. Objects are cheap; programs and draw calls are what the table counts.

### Moving parts

Before, the Aegis Clamp's jaws, the Alternator Gate's cam and gears and the Shuttle's carriage
were in the cached shadow map and the cached GTAO buffer as they stood. Every frame in which one
of them moved redrew the whole 4096² shadow map. The GTAO was traced again once the part came to
rest, which showed as a step in its grounding, and on every frame of its travel for the carriage.
The plunger and the barrel were baked at rest and their shadows never moved at all.

Now nothing that a controller moves is in either cache (`ClampLeft/Right`, `HeadLeft/Right`,
`Turntable`, `Gear*`, `ShuttleHead`, `Plunger`, `Barrel` and the nodes under them; marbles never
were). The caches hold the static scene only and are built once per view. In their place:

- **Their own map.** The moving solids are on a layer of their own and are drawn from the key
  light into a small `RG16F` target: coverage and height. Two blur passes soften it. Every kit
  material reads it: a point under a part along the light is in its shadow, and a point just
  under it also loses ambient light, which is the contact shade the GTAO used to give. 512 px in
  a solo view, 1024 on the 3×3 board, 1536 in the duel.
- **Redrawn only when something moved.** The parts' world matrices are summed each frame; the map
  is redrawn when the sum changes. In the duel that is 38 small draws and two blurs on most
  frames, none when everything rests.
- **No AO at their pixels.** A moving part writes alpha 0 into the scene target and the composite
  skips the cached AO there, since that AO belongs to whatever is behind the part.

`?movers=0` switches the map off for an A/B; `?debug=movers` shows it. `?shadowCache=0` still
draws everything into the key's own map every frame, as a reference.

### Sixteen marbles, instanced tiles

`MAX_ORBS` is 16 (was 4): the kit shades the shadow, contact and light of up to 16 marbles in one
loop bounded by a uniform, so a view with one marble pays for one. The viewer keeps a pool of 16
marbles; a dark halo sprite is hidden instead of drawn at opacity 0.

A layout may set `instanced: true` (the duel does; `?instancing=0|1` forces it either way). Every
static mesh that occurs more than once with the same geometry and material becomes one
`InstancedMesh`: 145 meshes of the duel in 35 batches, 368 → 258 draw calls on the frozen frame. That counts three times, because the same
meshes are drawn into the shadow map and the GTAO buffer when those are built. Anything a
controller animates keeps a material of its own per placement, and moving nodes stay nodes.

### The duel

`assets/board_duel.glb` (6,928 B, `blender/export_glb.py`) is two engraved 4×4 slabs, `BoardPlayer`
and `BoardRival`, 0.94 apart centre to edge, which leaves a 0.80 channel between their rims. The
camera is the locked orthographic one, framed to keep both boards whole in any window shape.

```
            RIVAL (faces the lane)                 row
   .            heavy_core   feed ─┐   feed ─┐      3     . = empty_ceramic
   elbow ◄───── momentum     [  shuttle_2x  ]       2     · = bare board
   booster      ·            straight  straight     1
   splitter     ·            CANNON    CLAMP        0
   ═══════════════ engagement lane ═══════════════
   CANNON       CANNON       CLAMP     gate         3
   booster      straight     booster   straight     2
   straight     [       resonator          ]        1
   pulse_core   feed         .         feed         0
            PLAYER
```

27 tiles: 14 on the player's board, 13 on the rival's, every one of the 13 types at least once.
Nine circuits, each on its own clock inside a 3.6 s loop:

- Player: `pulse_core → straight → booster_coil → rail_cannon`, and the 1×3 Resonator, fed by
  two pipes, whose three orbs leave into three lanes: `straight → rail_cannon`,
  `booster_coil → aegis_clamp`, `straight → alternator_gate`.
- Rival: `heavy_core → momentum_bend → elbow → booster_coil → splitter`, and the 1×2 Shuttle, fed
  by two pipes, whose two tracks continue as `straight → rail_cannon` and `straight → aegis_clamp`.

A multi-cell piece hands its marble to the circuit behind it: the fed circuit starts where the
piece's track ends, at the same speed, size and glow, with no fade. Positions are continuous
across every handoff and every tile seam (largest gap and kink over two periods: 0). The rival's
shuttle clock is set so that both sides fire across the lane within the same half second, into
raised shields.

The Rail Cannon's bolt changed with this view: its outer layer is now laid over the picture in
amber instead of added to it. Light added to the pale floor between two boards is white on cream
and could not be seen.

### Benchmark HUD

`?perf=1` (any view):

```
fps      frames per second, ms a frame, the cap if one is set
gpu/cpu  GPU ms from a timer query where the browser has one (Chrome on macOS does), CPU ms
draw     calls and triangles of the last frame
steady   the same for an ordinary animated frame
shaders  programs (kit + pipeline), textures, geometries
scene    tiles, types, marbles alive (pool 64), instanced batches
shadow   cached | REBUILT, builds so far, "N during simulation"
gtao     the same, and the size of the AO buffer
movers   moving parts, size of their map, redrawn | kept
target   drawing buffer, megapixels, dpr, aa (fxaa | msaa Nx | none)
bloom    size and levels of the pyramid, "post: 1 full-screen pass"
frames   drawn / skipped
```

"N during simulation" counts rebuilds nobody asked for: not a view switch, a resize, a turn or a
camera move. It has to read 0, and the smoke test fails if it does not.

### Checks

`node tools/capture.mjs test`: 192 checks, console clean. New or changed for this pass: the frame is
one composite pass and the kit at most 8 programs; the plunger, barrel, jaws, cam, gears and
carriage are grounded by their own map with no static rebuild; `?movers=0` changes those pixels
and no others; a live 2× window gets dpr 2, no fps cap, bloom at most 960 px and a half-size AO
buffer, and the overrides still work. For the duel: key `D` and the button, 13 types, 20 to 28
tiles, no seam gap or kink, 8 or more marbles at every instant of two periods with no jump, every
mechanism seen at work, two stepped periods with 0 shadow and 0 GTAO rebuilds, instanced batches
present, draw calls and programs bounded, `?view=duel&perf=1` showing the HUD.

### Not measured, not reached

- **Nothing here was timed on a GPU.** Every number is a count from headless Chromium on a
  software rasteriser. Frame time on the M3 has to be read off `?perf=1`.
- **Total programs are 23 on the board and up to 33 in the duel, not 16.** See above.
- **Mover shadows are an approximation**: blurred coverage and a locally averaged height, not a
  depth comparison. A part shadows the static scene and its own flanks; two moving parts do not
  shadow each other correctly where they overlap along the light, and a moving part gets no
  screen-space AO. That is the whole difference between the old plates and the new ones.
- **Half-size AO on a 2× display** was not judged on a real display. `aoScale=1` is the
  comparison.
- **The duel is a showcase, not a simulation.** Circuits are authored loops on fixed clocks; a
  bolt does not hit anything, and a shield rises for its own marble, not for the shot.
- Instancing is on in the duel only. The other views have no repeated tile worth batching, and
  the 3×3 board's numbers are easier to compare with it off.

## Kit v2 consolidation

The 13 tiles were built one at a time, and each brought its own materials, its own copy of the
bowl it shares with a neighbour, its own screws and its own contact shadow. This pass folds them
into one kit, before the renderer work that follows it. No silhouette or proportion changed: a
fingerprint of every part (vertices, triangles, area, bounding box, faces per material) is
identical before and after for all 13 tiles, except the four Alternator Gate gear parts, which
gained a 1.4 mm chamfer on their top edges inside an unchanged bounding box.

![Kit v2 contact sheet](renders/consolidation_check.png)

### Before and after

| | Before | After |
|---|---|---|
| Palette entries a tile may use (`blender/materials.py`) | 62 | **28**: 22 surfaces + 6 emissive presets |
| Runtime clones (a part the viewer drives on its own) | 30 | 31: 22 lit parts, 8 analytic windings, 1 dish ring |
| Primitives (draw calls) in the 13 `.glb` | 231 | **170** (−26 %) |
| Steady board frame, draw calls | 113 | **106** |
| Board frame on the per-frame path (`?gtaoCache=0&shadowCache=0`) | 260 | **239** |
| Contact-shadow decals | 13, one embedded per `.glb` (622,339 B) | **3 shared files** (245,777 B) |
| Preview marble meshes shipped | 2 (`pulse_core`, `heavy_core`) | 0 |
| The 13 tile `.glb` | 8,987,608 B | **8,314,196 B** (−7 %) |
| Tiles + boards + decals (`manifest.totalBytes`) | 8,998,864 B | **8,571,229 B** (−5 %) |
| Whole download: `.glb`, metadata, HDR, micro textures, decals | 13,980,774 B | **13,583,812 B** (−3 %) |
| `assets/` on disk (with the inspection copies of the atlases) | 21,924,299 B | 20,905,312 B |
| Ports checked against the shared spec, worst error | 27, < 2e-6 | 27, 4.7e-8 |

| Tile | Primitives (draw calls) | Materials | `.glb` bytes | Steady solo frame, calls | Per-frame path, calls |
|---|---|---|---|---|---|
| `pulse_core` | 18 → **13** | 17 → 13 | 774,164 → **721,960** (−7 %) | 43 → 40 | 85 → 76 |
| `heavy_core` | 27 → **19** | 22 → 17 | 882,440 → **827,592** (−6 %) | 51 → 45 | 109 → 91 |
| `resonator` | 37 → **21** | 26 → 21 | 1,111,660 → **994,944** (−10 %) | 67 → 52 | 144 → 99 |
| `rail_cannon` | 18 → **16** | 16 → 15 | 690,080 → **649,852** (−6 %) | 43 → 42 | 85 → 82 |
| `aegis_clamp` | 26 → **22** | 15 → 14 | 889,888 → **844,556** (−5 %) | 51 → 48 | 109 → 100 |
| `booster_coil` | 16 → **12** | 13 → 12 | 819,720 → **775,812** (−5 %) | 41 → 38 | 79 → 70 |
| `splitter` | 15 → **9** | 13 → 9 | 763,748 → **718,712** (−6 %) | 39 → 34 | 75 → 60 |
| `alternator_gate` | 20 → **15** | 14 → 11 | 884,100 → **853,244** (−3 %) | 45 → 41 | 91 → 79 |
| `momentum_bend` | 19 → **15** | 16 → 14 | 900,584 → **850,752** (−6 %) | 47 → 44 | 89 → 80 |
| `shuttle_2x` | 20 → **16** | 15 → 13 | 848,456 → **780,360** (−8 %) | 47 → 44 | 92 → 83 |
| `straight_pipe` | 6 → **5** | 6 → 5 | 139,152 → **99,648** (−28 %) | 29 → 29 | 49 → 49 |
| `elbow_pipe` | 6 → **5** | 6 → 5 | 202,200 → **160,192** (−21 %) | 29 → 29 | 49 → 49 |
| `empty_ceramic` | 3 → **2** | 3 → 2 | 81,416 → **36,572** (−55 %) | 26 → 26 | 40 → 40 |
| **All 13** | 231 → **170** | | 8,987,608 → **8,314,196** | | |

A solo frame also draws the showcase board, the ground, one marble and the post chain, which is
why its count moves less than the tile's own primitives; the pipes and the blank tray trade their
embedded decal for the shared one, so their frame is unchanged. The download barely moves because
88 % of the tile bytes are the baked AO atlases (7,321,154 B of WebP in the 13 `.glb`), which this
pass did not touch.

### One palette

`PALETTE` in `blender/materials.py` is now the whole list of things a tile can be made of:

| Family | Materials |
|---|---|
| Ceramic (6) | `Ceramic`, `CeramicFloor`, `CeramicFloorMint`, `CeramicFloorBlush`, `CeramicFloorBlue`, `CeramicFloorCream` |
| Core track (4) | `Slate`, `CopperRail`, `Steel`, `Bore` |
| Brasses and golds (3) | `Gold`, `Brass`, `Champagne` |
| Coppers and bronzes (2) | `CopperCoil`, `ArmorBronze` |
| Steels and gunmetals (3) | `SteelFunnel`, `Gunmetal`, `Heatsink` |
| Anodised accents (4) | `AnodTeal`, `AnodRed`, `AnodBlue`, `AnodGreen` (one recipe, four dyes) |
| Emissive presets (6) | `LEDAmber`, `LEDCyan`, `LEDEmerald`, `EnergyGold`, `SparkWarm`, `ShieldGlass` |

Every bare metal is now a real metal: metallic 0.88 to 0.96, roughness 0.20 to 0.36. The old
palette had several at metallic 0.65 to 0.80 or roughness 0.44 to 0.52, which is what made them
read as paint.

| Material | Colour | Metallic | Roughness |
|---|---|---|---|
| `CopperRail` | #B28672 | 0.96 | 0.20 |
| `Gold` | #C9A04C | 0.96 | 0.22 |
| `Brass` | #BFA262 | 0.96 | 0.26 |
| `Steel` | #C2BDB4 | 0.96 | 0.30 |
| `Champagne` | #A88A5C | 0.96 | 0.32 |
| `CopperCoil` | #B06E4A | 0.96 | 0.32 |
| `ArmorBronze` | #9C7C5E | 0.94 | 0.34 |
| `SteelFunnel` | #8A847E | 0.96 | 0.36 |
| `Gunmetal` | #56534F | 0.90 | 0.36 |
| `Heatsink` | #3B3A37 | 0.88 | 0.36 |
| `AnodTeal` / `AnodRed` / `AnodBlue` / `AnodGreen` | #0D6763 / #B2553E / #5875A9 / #137A4C | 0.88 | 0.32 |

**The Alternator Gate gears.** They were `GearBrass` #96744E and `CamBrass` #A07C56 at roughness
0.34: a dark bronze with square-cut edges, so nothing on them could catch a softbox. They are now
`Brass` (#BFA262, roughness 0.26, a stronger key highlight), the top edge of every gear outline and
bore has a 1.4 mm chamfer that rolls a highlight line, and the tile asks for the lathe-turned finish
(`kit={"Brass": dict(spin=0.55)}`), which draws the highlight as an arc around each axle.

Three mechanisms keep the palette small without losing what the tiles needed their own entries for:

- `M.variant(mats, base, name, **own)` makes a runtime clone of a palette entry. A clone exists only
  where the viewer drives a part on its own (22 lit parts: `ChargeBar1`, `LEDTurnGlow`, …) or where a
  winding is analytic and needs its own numbers (8: `CoreCoilWind`, `Arch1Wind`, `ShuttleWind`, …),
  plus `ReceiverRing`, the sink dish ring the marble lights. Each carries `base` in its glTF extras.
- `TILE["kit"] = {material: {extra: value}}` lets a tile adjust a kit extra of a shared material
  without a new entry: the lathe finish of `Gunmetal` on the two cores, of `Brass` on the gate, the
  lathe axis of the two sinks (`spinAxis`, now that the bowl is merged into a batch whose origin is
  the tile's).
- `assets/manifest.json` lists the palette (`palette.surfaces`, `palette.emissive`,
  `palette.clones`, `palette.unused`); the smoke test fails if a tile uses a material outside it or
  if an entry is unused.

Old names, for reading the sections below (they describe each tile as it was first built):

| Now | Was |
|---|---|
| `Steel` | `Steel`, `HeatsinkRib`, `WallSteel`, `BladeSteel`, `BladeSatin`, `CollarSteel`, `ResonSteel`, `ResonRim` |
| `SteelFunnel` | `SteelFunnel`, `Pewter` |
| `Gunmetal` | `Gunmetal`, `RingBore`, `ArmorSteel`, `AccelGunmetal`, `GateDeck`, `GunSteel` |
| `Heatsink` | `Heatsink`, `RubberCharcoal` |
| `Brass` | `Brass`, `BrassClamp`, `AccelBrass`, `GearBrass`, `CamBrass`, `ResonBrass` |
| `Gold` | `Gold`, `HingeGold` |
| `CopperCoil` | `CopperCoil`, `CopperWind`, `AccelCopper`, `StatorCopper`, `ResonCopper` |
| `ArmorBronze` | `ArmorBronze`, `BronzeTarnish`, `CopperPlate` |
| `CeramicFloor` | `CeramicFloor`, `CeramicFloorPale`, `CeramicFloorIvory` |
| `LEDAmber` | `LED`, `JewelAmber`, `ChargeAmber`, `CoilAmber`, `GateAmber`, `ResonAmber` |
| `LEDCyan` | `LEDCyan`, `ShieldCyan` |

What that changes on screen, beyond brighter metal: the Heavy Core's four corner bumpers went from
a mottled mid-grey cast steel to the darker `Gunmetal`; the Splitter's floor from near-white to the
shared cream; the Shuttle's posts lost their blue cast; the ribs of the two heatsinks are brighter.

### Shared bowls and hardware (`blender/parts.py`)

| Builder | Used by | What it replaces |
|---|---|---|
| `build_core_bowl` (coil cone + steel skirt) and `build_socket` (gold dish + champagne cup) | `pulse_core`, `heavy_core`, `resonator` | the Pulse Core's own builders, imported by the other two; the Resonator passes its deeper cone as a profile |
| `build_sink_bowl` (brushed funnel), `build_receiver_cup` (ring + dish), `trim_sink_trough` | `rail_cannon`, `aegis_clamp` | the Rail Cannon's own builders, imported by the Aegis Clamp |
| `build_screw` (hex socket screw, any head profile) | every screw: `build_socket_screws` loops over it; the Booster Coil's arch bosses | per-tile screw code |
| `build_led` + `capsule` (pill LED: lens clone of an emissive preset) | `alternator_gate`, `resonator` | two private copies |

The emitters now share one bowl by construction and the sinks one receiver, so a change to either
lands on every tile that has it. `pulse_core.glb` and `heavy_core.glb` no longer ship a marble: the
viewer always drew its own pooled orb (`web/marble.js`) and now builds that sphere itself.

### Static batches

`export_glb.py` gained a last step, `merge_static`. After the cull and the bake (which still work
part by part, so the atlas and the AO are unchanged), every mesh that never moves is split by
material and joined into one mesh per material:

| Node | Holds |
|---|---|
| `S_<Material>` | everything static in that material that casts a shadow |
| `S_<Material>_NoShadow` | the same for parts that never cast (trough floors, bores) |
| `S_<Material>_Lit` | an emissive part (no baked AO), one per runtime clone |
| a named node (`Plunger`, `GearDriven`, `ShuttleHead`, …) | a mover from `TILE["movers"]`, and its children |

The viewer already animated lights and glows through materials (`L.mats.<name>`), so only movers
are still looked up as nodes (`inst.part.<name>`). The metadata JSON records what went into each
batch (`batches`: material, source parts, triangles, caster, emissive), the per-part triangle
counts from before the merge, and `drawCalls`. Anything a shader measured in a part's own space
(the lathe axis of a sink bowl, the centre of a dish decal) is now given in tile space.

### Shared contact shadows

A contact shadow depends on the tray's footprint and on nothing else, and there are three
footprints. The export bakes one decal per footprint, from the tray alone, and the manifest points
every tile at it:

| File | Baked from | Bytes | Tiles |
|---|---|---|---|
| `assets/textures/contact_1x1.png` | `empty_ceramic` | 43,782 | the 11 single-cell tiles |
| `assets/textures/contact_1x2.png` | `shuttle_2x` | 80,899 | `shuttle_2x` |
| `assets/textures/contact_1x3.png` | `resonator` | 121,096 | `resonator` |

`manifest.contact` gives each file its cell count, pad and height; a tile names its key
(`"contact": "1x1"`) and its metadata the quad. `web/main.js` loads the three textures once and
gives every tile a quad on one shared `ContactShadow` material per footprint.

### Checks

`node tools/capture.mjs test` (177 checks at the time, console clean) gained three: the palette holds at most 24
surfaces and 6 emissive presets, all in use, nothing outside it; every mesh that is not a mover is
an `S_` batch and no tile ships a marble; the three decals exist and every tile of a footprint
draws the same material and texture. The stanchion, glow and rotation checks now find their parts
through `batches`.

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

# 3. every tile: build -> hidden-face cull -> two-scale AO + warm-bounce bake -> shared contact decal
#    (one per footprint) -> static batches (one mesh per material) -> Draco .glb + metadata JSON,
#    then the four boards and assets/manifest.json  (about 20 min for the 13 tiles)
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
#    heavy aegis splitter gate bend resonator shuttle consolidation duel). Both tools talk to port 8786 unless PORT is set: PORT=8787 node tools/capture.mjs test
python3 tools/make_plates.py

# single stills
node tools/capture.mjs shot renders/mini_board_hero.png "view=board&t=32.11&ss=2"
node tools/capture.mjs shot /tmp/cannon.png             "view=rail_cannon&t=1.10&ss=2&zoom=2.2"
node tools/capture.mjs shot /tmp/ao.png                 "view=board&t=32.11&debug=ao"
node tools/capture.mjs shot /tmp/duel.png               "view=duel&t=41.60&ss=2"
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
| `D` | the duel: two facing 4×4 boards, 27 tiles, all 13 types |
| `R` | rotate the solo tile 90° (ignored on the board) |
| `O` | orbit camera on / back to the locked isometric view |
| `Space` | pause / resume |
| `B` | bloom on / off |
| `G` | GTAO on / off |
| `V` | vignette on / off |

| Query | Effect |
|---|---|
| `view=board\|pulse_core\|booster_coil\|rail_cannon\|straight_pipe\|elbow_pipe\|pipes\|empty_ceramic\|heavy_core\|aegis_clamp\|splitter\|alternator_gate\|momentum_bend\|resonator\|shuttle_2x\|duel` | start in that view |
| `bloom=0\|1\|fast`, `gtao=0\|1`, `vig=0\|1` | start with that pass off / on (default on); `bloom=fast`: the bloom's first pass with 4 bilinear taps instead of 16 exact ones |
| `orbs=0` | switch off what marbles do to their surroundings: the decals (shadow, contact, light pool) and their mirror image in metals |
| `stress=24` | at least that many marbles at once: extra ones ride every circuit's rails (the pool holds 64) |
| `aa=fxaa\|msaa\|none` | edges: FXAA in the composite without multisampling (default at 1.5 device pixels per CSS pixel or more), a multisampled scene target (default otherwise, and for `size=` captures: 4×), or neither |
| `msaa=0\|2\|4\|8` | samples of the half-float scene target; alone it also switches FXAA off (the v2 path) |
| `fps=60` | cap a live window at that many frames a second (default 0: every display refresh) |
| `dpr=1.5` | exact device pixel ratio of a live window (default: the display's, at most 2) |
| `aoScale=1` | size of the cached GTAO buffer as a fraction of the frame (default 0.5 at 1.5 device pixels per CSS pixel or more, else 1) |
| `movers=0` | moving parts cast no shadow (default: they are grounded by a small map of their own) |
| `moversMap=1536` | size of that map (default: 12 mm a texel, at most 512 px) |
| `instancing=0\|1` | never / always draw repeated static meshes as `InstancedMesh` (default: only where the layout asks, which is the duel) |
| `ground=full\|debug` | one full-material ground plane as before / tint the flat far ground |
| `shadowCache=0` | redraw the key's shadow map every frame, moving parts included, as before (default: built once per view, and again after a turn) |
| `gtaoCache=0` | re-trace the full-frame GTAO every frame, as before (default: cached, suspended while a tile turns or the camera moves) |
| `idle=0` | redraw every frame even when paused and still (default: render on demand) |
| `perf=1` | benchmark HUD: fps, GPU and CPU ms, draw calls and triangles, shader programs, tiles and marbles, shadow / GTAO rebuilds (and how many the simulation caused: 0), the moving parts' map, target size, dpr, anti-aliasing, the bloom pyramid |
| `debug=ao\|aoraw\|normal\|depth\|bright\|movers` | show one buffer: denoised AO, raw AO, GTAO normals, depth, bloom input ×4, the moving parts' map |
| `tm=neutral\|agx\|aces\|linear` | tone mapping (default `neutral`) |
| `exp=1.0` | exposure |
| `t=<seconds>` | freeze the timeline (the loop repeats every 3 s; 3.6 s in the duel) |
| `ui=0` | hide the HUD |
| `size=1024` | exact square canvas |
| `ss=2` | render at 2× and downsample; used for all plates |
| `zoom=2.2` | close-up |
| `rot=1` | solo tile starts N quarter turns round |
| `look=file.json` | JSON in `web/` merged over the glTF material extras and the rig (`env`, `post`, `orb`), to try a look without a re-export |

## GPU budget

This section is the first two budget passes as they were written. [Renderer v2](#renderer-v2-and-the-duel)
replaced the composer chain they describe, lifted the 60 fps and 1.5 pixel-ratio caps they
introduced and removed `liveGtao`; the static bake of the shadow map and the GTAO buffer, the
analytic marble shading and render-on-demand are still how the viewer works.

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

| Tile | `.glb` bytes, r170 | `.glb` bytes, r187 | Triangles | AO atlas | Primitives | Draw calls solo |
|---|---|---|---|---|---|---|
| `pulse_core` | 219,172 | 721,960 | 10,062 | 2048² WebP | 13 | 76 |
| `straight_pipe` | 63,900 | 99,648 | 2,482 | 1024² WebP | 5 | 49 |
| `elbow_pipe` | 84,236 | 160,192 | 4,877 | 1024² WebP | 5 | 49 |
| `booster_coil` | 220,168 | 775,812 | 7,538 | 2048² WebP | 12 | 70 |
| `rail_cannon` | 224,200 | 649,852 | 11,130 | 2048² WebP | 16 | 82 |
| `empty_ceramic` | n/a | 36,572 | 822 | 1024² WebP | 2 | 40 |
| `heavy_core` | n/a | 827,592 | 15,716 | 2048² WebP | 19 | 91 |
| `aegis_clamp` | n/a | 844,556 | 16,179 | 2048² WebP | 22 | 100 |
| `splitter` | n/a | 718,712 | 7,293 | 2048² WebP | 9 | 60 |
| `alternator_gate` | n/a | 853,244 | 18,122 | 2048² WebP | 15 | 79 |
| `momentum_bend` | n/a | 850,752 | 11,339 | 2048² WebP | 15 | 80 |
| `resonator` (3 cells) | n/a | 994,944 | 27,669 | 2048² WebP (833,890 B) | 21 | 99 (with `board_3x3`) |
| `shuttle_2x` (2 cells) | n/a | 780,360 | 10,144 | 2048² WebP (703,840 B) | 16 | 83 (with `board_3x3`) |

These are the numbers after [Kit v2 consolidation](#kit-v2-consolidation), which has the table of
what each was before. The draw-call column is the per-frame path; see [GPU budget](#measured) for what a frame costs
now (the tables there were measured before the consolidation). Every tile is under the 1–2 MB budget; the heaviest single-cell tile is 0.85 MB, the 3-cell Resonator 0.99 MB. Geometry of the r170 tiles is
unchanged, so their growth is the AO atlas alone. Each `.glb` embeds its atlas; the copy
in `assets/textures/<tile>_ao.webp` is for inspection and is not downloaded. The contact-shadow
decals are three shared files, `assets/textures/contact_{1x1,1x2,1x3}.png` (245,777 bytes), loaded once.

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

Solo draw calls include the showcase board, one marble and the same chain. No tile ships a marble
any more: the viewer draws its own pooled one. Every placement of a tile type is a clone that shares
geometry, materials and textures. Static geometry is merged into one mesh per material inside each
tile. Across tiles, a layout may ask for instancing (the duel does: 145 static meshes in 35
`InstancedMesh`, see [Renderer v2](#sixteen-marbles-instanced-tiles)); the other views draw each
placement on its own.

**Frame rate on a real GPU was not measured.** Every capture and the smoke test ran in headless
Chromium on SwiftShader (about 0.5 fps on the board at 768 px with the full per-frame chain, about
3 fps since the GPU budget change), which says nothing about hardware. `?gtao=0`, `?bloom=0`,
`?msaa=0`, `?gtaoCache=0`, `?shadowCache=0`, `?movers=0`, `?aoScale=1` and `?instancing=0` exist
to measure each part, and `?perf=1` shows the numbers in the page:
`http://127.0.0.1:8788/?view=duel&perf=1` is the heaviest scene the kit has.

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
blender/materials.py        the 28-entry palette + kit extras; variant() runtime clones, per-tile kit overrides
blender/export_glb.py       tile registry -> cull -> AO bake -> shared contact decals -> static batches
                            -> Draco glb + JSON + manifest (palette, contact); 2048² WebP atlas, --materials-only
blender/spec.py             shared dimensions and ports
blender/parts.py            shared builders: tray, rails, trough, producer bowl (build_core_bowl, build_socket),
                            sink receiver (build_sink_bowl, build_receiver_cup), build_screw, build_led
blender/empty_ceramic.py    the blank tray: build_base_tray(ports=()), nothing else              NEW
blender/heavy_core.py       Arc 1 source: Pulse Core interior in a steel + bronze body, 3 charge bars  NEW
blender/aegis_clamp.py      Arc 1 sink: receiver cup, two arms with hammer heads, wall + plasma barrier  NEW
blender/splitter.py         T-junction: two elbow bends + one straight rail, hinge, head, tongue, spark  NEW
blender/alternator_gate.py  T-junction with a turntable cam, a meshing 4-gear train, bridge, two tell-tales  NEW
blender/momentum_bend.py    banked elbow + rubber accelerator tube, 4 copper clamps with LED slits, stator  NEW
blender/resonator.py        1x3 piece: two pickup arches, two spring couplers over the seams, ringed coil core  NEW
blender/shuttle_2x.py       1x2 piece: two tracks with ring pads, stanchions + guide rods, sliding tear-drop carriage  NEW
blender/studio.py, render_cycles.py    Round 3 Cycles rig, unchanged
web/main.js                 viewer: scene -> pyramid bloom -> one composite pass (with FXAA on a 2x display); static
                            bake (shadow map + GTAO), the moving parts' own map, HDR environment, 64-marble
                            pool, multi-circuit timeline (duel), instanced statics, controls, ?perf=1 HUD
web/kit.js                  shared material kit: ONE uber-shader in two tiers (features are uniforms), micro
                            textures, AO model, marble decals + the metals' gleam grid, the moving parts' shadow
web/marble.js               the marble shader
web/vendor/                 three r187: three.module.js, three.core.js,
                            addons/loaders/{GLTFLoader,DRACOLoader,HDRLoader}.js,
                            addons/controls/OrbitControls.js,
                            addons/postprocessing/{Pass,GTAOPass}.js,
                            addons/shaders/{Copy,GTAO,PoissonDenoise}Shader.js,
                            (EffectComposer, RenderPass, ShaderPass, MaskPass, OutputPass, UnrealBloomPass and
                             the LuminosityHighPass / Output shaders are still in the folder, no longer loaded)
                            addons/math/SimplexNoise.js, addons/utils/{BufferGeometryUtils,SkeletonUtils}.js,
                            draco/ (glTF decoder)
tools/make_textures.py      the four micro-surface textures                                        NEW
tools/capture.mjs           shot / series / eval / test / info (headless Chromium), default port 8786
tools/make_plates.py        the proof plates
tools/serve.py              static server, default port 8786
assets/                     <tile>.glb + <tile>.json, four boards (board_duel.glb: the two 4x4 slabs), manifest.json,
                            studio_rig.json (studio, env, key, post), studio_env.hdr,
                            textures/ (micro_*.png, contact_{1x1,1x2,1x3}.png, <tile>_ao.webp inspection copies)
renders/                    plates (make_plates.py keeps its raw captures in renders/.frames/, safe to delete;
                            the smoke test writes renders/test_*.png)
```
