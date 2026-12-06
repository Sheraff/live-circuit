"""Tile registry + lean baked-AO .glb export. Every tile runs through the very same pipeline.

    blender -b --factory-startup --python blender/export_glb.py -- --tile all
    blender -b --factory-startup --python blender/export_glb.py -- --tile booster_coil [--samples 128]

    --tile NAME|all   pulse_core, straight_pipe, elbow_pipe, booster_coil, rail_cannon, empty_ceramic,
                      heavy_core, aegis_clamp, splitter, alternator_gate, momentum_bend, resonator
                      (default: all)
    --samples N       Cycles AO samples (default 128)
    --ao-size N       override the tile's AO atlas size
    --no-boards       skip the board slabs (they are re-exported by default)
    --materials-only  no build, no bake: patch the material numbers + kit extras of the existing .glb
                      files from materials.PALETTE (look-dev round trips in seconds). With --tile NAME
                      only that tile's .glb is touched

Per tile -> assets/<tile>.glb + assets/<tile>.json (+ its AO atlas in assets/textures/, for inspection)
  1. build the tile with flat PBR materials (no procedural nodes) from its module (blender/<tile>.py)
  2. verify the ports: rails, liner and slate end exactly on the shared port plane with the shared
     gauge / rail radius / rail height (the numbers go into the JSON)
  3. ray-cast visibility cull: faces no camera above the horizon can ever see (tray underside,
     pockets under a mechanism, buried liner faces...) are deleted, so they cost neither
     triangles nor UV / AO texels
  4. one shared UV atlas for every static part (lathe-aware where the tile asks for it; mechanism
     parts get more texel density)
  5. multi-scale Cycles AO bake -> one near-lossless WebP atlas (2048 px for the mechanism tiles,
     1024 px for the pipes; EXT_texture_webp), glTF occlusionTexture:
       R = G  broad studio AO (d 0.24) x tight crevice AO (d 0.05)  -> standard glTF occlusion
       B      the same minus 0.5 x "warm bounce" (how much nearby copper / brass a texel sees);
              it rides in chroma, costs a few KB, and web/kit.js decodes it as (R - B) * 2
  6. static batching (kit v2): every part that never moves is merged, per material, into ONE mesh
     ("S_<Material>"). What stays a node of its own is what the runtime moves (TILE["movers"]: a
     plunger, a barrel, a gear, a clamp arm). A part the runtime only LIGHTS needs no node: it has a
     material of its own (materials.variant), so it is a batch of its own anyway. A tile is then one
     draw call per material instead of one per part per material
  7. native bpy.ops.export_scene.gltf with Draco mesh compression. The reference Marble of the two
     cores is not exported (the runtime pools its own orbs), nor is any contact-shadow decal:
  8. the contact shadow is ONE shared two-scale decal per footprint, assets/textures/contact_1x1.png /
     contact_1x2.png / contact_1x3.png (baked off the bare tray of CONTACT_SOURCE), listed in the
     manifest and laid under every tile by the viewer
  9. metadata JSON: ports, track path (the segments the rails were swept on), animation anchors,
     shadow casters, triangle counts (per source part and per batch), byte sizes, the port check

Multi-cell pieces (polyominoes) run through the same eight steps. TILE["cells"] lists the cells the
piece covers, as (i, j) offsets from its origin cell (spec.cell_origin); its ports are dicts
(cell, side, role) instead of bare sides. Every cell has its own tray, the track parts of all cells are
joined per kind (Tray, TroughLiner, TroughSlate, Rails), and each port is measured in its own cell's
frame, off the vertices that lie in that cell. The contact-shadow decal covers the whole footprint.

A tile module provides TILE (name, root, ports, bake settings, part roles), build(mats, procedural),
metadata() and optionally decorate(root, mats) for extra glTF extras. TILE["kit"] (optional) holds what
this tile's use of a palette material adds to the palette recipe (materials.apply_tile_kit). TILE["bake_hidden"] (optional)
names parts that never occlude the others in the bake: arms that swing away at runtime, a pane of
light. They still get their own AO if they are baked at all.
"""
import argparse
import importlib
import json
import math
import os
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(HERE)
ASSETS = os.path.join(ROOT, "assets")

import materials as M  # noqa: E402
import parts as P      # noqa: E402
import spec as S       # noqa: E402

# registry: tile name -> module in blender/ (order = the order "all" builds them in)
TILES = ["pulse_core", "straight_pipe", "elbow_pipe", "booster_coil", "rail_cannon", "empty_ceramic",
         "heavy_core", "aegis_clamp", "splitter", "alternator_gate", "momentum_bend", "resonator", "shuttle_2x"]
# board slabs: file -> (cells, cell size, origin)
BOARDS = {
    "board_showcase": ((S.SHOWCASE_CELLS, S.SHOWCASE_CELLS), S.SHOWCASE_CELL, S.SHOWCASE_BOARD_OFFSET),   # solo plinth
    "board_3x3": ((3, 3), S.BOARD_PITCH, (0.0, 0.0)),                                                       # mini-board
    "board_2x1": ((2, 1), S.BOARD_PITCH, (0.0, 0.0)),                                                       # pipes preview
}
# The duel: two 4x4 slabs in one file, facing each other across an engagement lane. DUEL_GAP is the distance
# between the two grids (frame line to frame line); the open table between the slabs is that less two margins.
DUEL_CELLS, DUEL_GAP = (4, 4), 0.94
DUEL_OFFSET = DUEL_CELLS[1] * S.BOARD_PITCH / 2 + DUEL_GAP / 2      # board centre -> lane centre
BOARD_SETS = {
    "board_duel": [("BoardPlayer", DUEL_CELLS, S.BOARD_PITCH, (0.0, -DUEL_OFFSET)),
                   ("BoardRival", DUEL_CELLS, S.BOARD_PITCH, (0.0, DUEL_OFFSET))],
}

AO_BROAD = 0.24                     # broad studio occlusion (tile == 1.0)
AO_CREVICE = 0.05                   # tight seated-part occlusion: under rails, plunger on coil, bore seams
AO_CREVICE_MIX = 0.85               # combined = broad * mix(1, crevice, AO_CREVICE_MIX)
WARM_DISTANCE = 0.11                # reach of the copper / brass bounce mask
PORT_TOL = 2e-6                     # port check tolerance (Blender float32 mesh data)
STATIC_PREFIX = "S_"                # node name of a static batch: S_<Material>[_NoShadow | _Lit]
# the shared contact-shadow decals: footprint key -> the tile whose bare tray it is baked from
CONTACT_SOURCE = {"1x1": "empty_ceramic", "1x2": "shuttle_2x", "1x3": "resonator"}
CONTACT_PAD, CONTACT_Z = 0.16, 0.0012   # the decal reaches this far beyond the port planes; its height over the board
# materials that never cast a shadow, whatever part they are on: Bore is by definition the dark inside of
# a socket or a pocket. (Otherwise the hex sockets of a casting bracket and the floor of a pocket, the same
# material, would be two batches for the sake of a flag nobody can see.)
NEVER_CASTS = {"Bore"}


# ----------------------------------------------------------------- port check
def port_list(ports):
    """TILE["ports"] as (key, side, cell, role): bare sides for a plain tile, dicts for a multi-cell piece."""
    out = []
    for p in ports:
        if isinstance(p, str):
            out.append((p, p, None, None))
        else:
            out.append((S.port_key(p["side"], p["cell"]), p["side"], tuple(p["cell"]), p.get("role")))
    return out


def verify_ports(objs, ports):
    """Measure every port off the built meshes; raise if anything misses the shared port spec.
    A port of a multi-cell piece is measured in its own cell's frame, off the vertices inside that cell."""
    out = {}
    for p, side, cell, _ in port_list(ports):
        ang = -S.PORT_ANGLE[side]
        ca, sa = math.cos(ang), math.sin(ang)

        def local(ob):
            v = np.array([ob.matrix_world @ v.co for v in ob.data.vertices], dtype=np.float64)
            if cell is not None:
                ox, oy = S.cell_origin(cell)
                v = v - np.array([ox, oy, 0.0])
                v = v[(np.abs(v[:, 0]) <= S.TILE_SIZE / 2 + 1e-5) & (np.abs(v[:, 1]) <= S.TILE_SIZE / 2 + 1e-5)]
            return np.stack([v[:, 0] * ca - v[:, 1] * sa, v[:, 0] * sa + v[:, 1] * ca, v[:, 2]], axis=1)

        r = local(objs["Rails"])
        ring = r[np.abs(r[:, 0] - (S.PORT_PLANE - S.RAIL_CAP_CHAMFER)) < 1e-5]      # last full-radius section
        res = dict(railEnd=float(r[:, 0].max()))
        cy, cz, rad = [], [], []
        for side in (-1, 1):
            q = ring[ring[:, 1] * side > 0]
            cy.append(float((q[:, 1].max() + q[:, 1].min()) / 2))
            cz.append(float((q[:, 2].max() + q[:, 2].min()) / 2))
            rad.append(float((q[:, 2].max() - q[:, 2].min()) / 2))
        sl, li, tr = local(objs["TroughSlate"]), local(objs["TroughLiner"]), local(objs["Tray"])
        edge = sl[np.abs(sl[:, 0] - sl[:, 0].max()) < 1e-6]
        res.update(railCentreY=cy, railCentreZ=cz, railRadius=rad, slateEnd=float(sl[:, 0].max()),
                   slateTopZ=float(edge[:, 2].max()), slateHalfWidth=float(np.abs(edge[:, 1]).max()),
                   linerEnd=float(li[:, 0].max()), linerHalfWidth=float(np.abs(li[li[:, 0] > li[:, 0].max() - 0.01][:, 1]).max()),   # (its end edge is bevelled)
                   trayEdge=float(tr[:, 0].max()))
        err = max(abs(res["railEnd"] - S.PORT_PLANE), abs(res["slateEnd"] - S.PORT_PLANE), abs(res["linerEnd"] - S.PORT_PLANE),
                  abs(cy[0] + S.RAIL_GAUGE / 2), abs(cy[1] - S.RAIL_GAUGE / 2), max(abs(z - S.RAIL_Z) for z in cz),
                  max(abs(x - S.RAIL_R) for x in rad), abs(res["slateTopZ"] - S.SLATE_TOP_Z),
                  abs(res["slateHalfWidth"] - S.PORT_W / 2), abs(res["linerHalfWidth"] - S.PORT_CUT_W / 2))
        res["maxError"] = err
        out[p] = res
        print(f"PORT {p}: rails end {res['railEnd']:.6f}, centres y {cy[0]:+.6f} / {cy[1]:+.6f}, z {cz[0]:.6f}, "
              f"r {rad[0]:.6f}; slate {res['slateEnd']:.6f}, liner {res['linerEnd']:.6f}; max error {err:.2e}")
        if err > PORT_TOL:
            raise RuntimeError(f"port {p} misses the shared port spec by {err:.3e}")
    return out


# ----------------------------------------------------------- visibility cull
def _hemisphere_dirs(n=220, min_z=0.10):
    dirs = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        z = 1 - (i + 0.5) / n
        r = math.sqrt(max(0.0, 1 - z * z))
        if z >= min_z:
            dirs.append(Vector((r * math.cos(golden * i), r * math.sin(golden * i), z)))
    return dirs


def _world_tris(objs):
    verts, tris = [], []
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        base = len(verts)
        verts.extend(o.matrix_world @ v.co for v in me.vertices)
        tris.extend(tuple(base + i for i in t.vertices) for t in me.loop_triangles)
    return verts, tris


def cull_hidden_faces(objs, occluders):
    bpy.context.view_layer.update()
    verts, tris = _world_tris(occluders)
    bvh = BVHTree.FromPolygons(verts, tris, all_triangles=True)
    dirs = _hemisphere_dirs()
    stats = {}
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        mw = o.matrix_world
        rot = mw.to_3x3()
        visible = [False] * len(me.polygons)
        for t in me.loop_triangles:
            if visible[t.polygon_index]:
                continue
            n = (rot @ t.normal).normalized()
            cand = [d for d in dirs if d.dot(n) > 0.03]
            if not cand:
                continue
            a, b, c = (mw @ me.vertices[i].co for i in t.vertices)
            cen = (a + b + c) / 3
            pts = [cen] + [p.lerp(cen, 0.2) for p in (a, b, c)] + [(a + b) / 2, (b + c) / 2, (c + a) / 2]
            pts = [p.lerp(cen, 0.02) for p in pts]
            seen = False
            for p in pts:
                org = p + n * 2e-4
                for d in cand:
                    if bvh.ray_cast(org, d)[0] is None:
                        seen = True
                        break
                if seen:
                    break
            visible[t.polygon_index] = seen
        before = P.tri_count(o)
        _rebuild_keep(o, visible)
        stats[o.name] = (before, P.tri_count(o))
    return stats


def _rebuild_keep(obj, keep):
    """Rebuild the mesh with only `keep` polygons, preserving shading normals + materials."""
    me = obj.data
    cn = [n.vector.copy() for n in me.corner_normals]
    remap, verts, faces, lnors, mats = {}, [], [], [], []
    for p in me.polygons:
        if not keep[p.index]:
            continue
        f = []
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            if vi not in remap:
                remap[vi] = len(verts)
                verts.append(me.vertices[vi].co.copy())
            f.append(remap[vi])
            lnors.append(cn[li])
        faces.append(f)
        mats.append(p.material_index)
    new = bpy.data.meshes.new(me.name)
    new.from_pydata(verts, [], faces)
    for m in me.materials:
        new.materials.append(m)
    new.polygons.foreach_set("material_index", mats)
    new.polygons.foreach_set("use_smooth", [True] * len(faces))
    new.update()
    new.normals_split_custom_set(lnors)
    obj.data = new
    bpy.data.meshes.remove(me)


def drop_unused_material_slots(objs):
    for o in objs:
        me = o.data
        used = sorted({p.material_index for p in me.polygons})
        if len(used) == len(me.materials):
            continue
        keep = [me.materials[i] for i in used]
        idx = {old: new for new, old in enumerate(used)}
        new_idx = [idx[p.material_index] for p in me.polygons]
        me.materials.clear()
        for m in keep:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", new_idx)


# ------------------------------------------------------------------ uv + bake
def _select(objs):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def _lathe_uv(obj):  # noqa: C901
    """UVs for a part revolved around its local Z axis.

    Faces that look up get a true-scale top-down disc; everything steeper is unrolled
    (u = arc length, v = height) so skirts, risers and bore walls own real AO texels.
    """
    me = obj.data
    uvs = me.uv_layers.active.data
    walls = [p for p in me.polygons if abs(p.normal.z) < 0.45]
    radii = sorted({round(math.hypot(p.center.x, p.center.y), 4) for p in walls})
    bands = []                                   # cluster wall rings by radius: one strip each
    for r in radii:
        if not bands or r - bands[-1] > 0.002:
            bands.append(r)
    wall_ids = {p.index for p in walls}
    for poly in me.polygons:
        c = poly.center
        if poly.index not in wall_ids:
            for li in poly.loop_indices:
                co = me.vertices[me.loops[li].vertex_index].co
                uvs[li].uv = (co.x, co.y)
            continue
        a0, r0 = math.atan2(c.y, c.x), math.hypot(c.x, c.y)
        band = min(range(len(bands)), key=lambda i: abs(bands[i] - r0))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            a = math.atan2(co.y, co.x)
            a = a0 + ((a - a0 + math.pi) % (2 * math.pi) - math.pi)   # continuous across the +-pi seam
            uvs[li].uv = (10.0 + a * bands[band], 10.0 + band * 1.0 + co.z)


def _scale_islands_by_object(objs, density):
    """Re-scale every object's UVs about its own centroid by its relative texel density (before packing)."""
    for o in objs:
        k = density.get(o.name, 1.0)
        n = len(o.data.loops)
        uv = np.empty(n * 2, dtype=np.float32)
        o.data.uv_layers.active.data.foreach_get("uv", uv)
        o.data.uv_layers.active.data.foreach_set("uv", (uv * k).astype(np.float32))


def atlas_gap(size):
    """Gap between two UV islands as a fraction of the atlas: 4 texels at any atlas size.

    Each object is baked on its own, and Blender's bake margin paints over whatever lies around an
    island, including the islands of objects baked earlier. So the bake margin (bake_margin) must
    stay within half of this gap, or one part's occlusion bleeds onto its neighbours in the atlas.
    """
    return 4.0 / size


def supersample(size):
    """2x2 supersampling up to 1024 px; a 2048 px atlas is baked 1:1 (4096^2 Cycles bakes cost too much)."""
    return 2 if size <= 1024 else 1


def bake_margin(size, supersample=2):
    return max(1, int(atlas_gap(size) * size * supersample / 2))


def _own_islands(o):
    """Faces flagged in the FACE attribute `uv_own` leave the smart projection: every flat patch of them is
    projected along its own normal and becomes an island of its own.

    Smart UV Project throws all faces within its angle limit onto one plane. The floor and the walls of a
    pocket then land ON the face the pocket is cut into, and the bake paints the pocket's occlusion over that
    face: a hard dark panel beside the opening (the Shuttle's bevel windows). No tile without the attribute
    is touched.
    """
    att = o.data.attributes.get("uv_own")
    if att is None:
        return 0
    flags = np.zeros(len(o.data.polygons), dtype=np.int32)
    att.data.foreach_get("value", flags)
    o.data.attributes.remove(att)
    if not flags.any():
        return 0
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    uvl = bm.loops.layers.uv.active
    seen, patches = set(), 0
    for f in bm.faces:
        if not flags[f.index] or f.index in seen:
            continue
        patch, stack = [f], [f]
        seen.add(f.index)
        while stack:                                          # flood over flagged neighbours in the same plane
            for e in stack.pop().edges:
                for h in e.link_faces:
                    if h.index not in seen and flags[h.index] and h.normal.dot(f.normal) > 0.9995:
                        seen.add(h.index)
                        patch.append(h)
                        stack.append(h)
        a = f.normal.orthogonal().normalized()
        b = f.normal.cross(a)
        for g in patch:                                       # (anywhere clear of the rest: the pack places it)
            for l in g.loops:
                l[uvl].uv = (4.0 + 2.0 * patches + l.vert.co.dot(a), 4.0 + l.vert.co.dot(b))
        patches += 1
    bm.to_mesh(o.data)
    bm.free()
    print(f"UV {o.name}: {int(flags.sum())} pocket faces in {patches} islands of their own")
    return patches


def unwrap_shared_atlas(objs, size, lathe_uv=(), density=None):
    for o in objs:
        o.data.uv_layers.new(name="UVMap")
    smart = [o for o in objs if o.name not in lathe_uv]
    _select(smart)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004,
                             area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in smart:
        _own_islands(o)
    for o in objs:
        if o.name in lathe_uv:
            _lathe_uv(o)
    _select(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    _scale_islands_by_object(objs, density or {})   # islands only grow / shrink; pack re-positions them
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=atlas_gap(size), scale=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    area = 0.0
    for o in objs:
        uv = np.empty(len(o.data.loops) * 2, dtype=np.float32)
        o.data.uv_layers.active.data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        a = 0.0
        for p in o.data.polygons:
            pts = uv[p.loop_start:p.loop_start + p.loop_total]
            x, y = pts[:, 0], pts[:, 1]
            a += 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))
        area += a
        print(f"UV {o.name:12s} bbox {uv.min(0).round(3)} {uv.max(0).round(3)} area {a:.3f}")
    print(f"UV atlas fill: {area:.2%}")
    return area


def setup_bake(scene, samples):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    world = bpy.data.worlds.new("BakeWorld")
    scene.world = world
    world.light_settings.distance = AO_BROAD
    scene.render.bake.use_clear = False
    scene.render.bake.use_selected_to_active = False


def new_image(name, size, value=1.0, height=None):
    height = height or size
    img = bpy.data.images.new(name, size, height, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    px = np.full(size * height * 4, value, dtype=np.float32)
    px[3::4] = 1.0
    img.pixels.foreach_set(px)
    return img


def bake_ao(objs, size, distance, label, hidden=()):
    """AO of `objs` at one occlusion distance -> (size, size) float array (2x supersampled).

    hidden: objects that must not occlude the others (TILE["bake_hidden"]); each one is only render-
    visible while it is the bake target itself."""
    ss = supersample(size)
    image = new_image("_ao_bake", size * ss)
    bpy.context.scene.world.light_settings.distance = distance
    mats = {m for o in objs for m in o.data.materials}
    for m in mats:
        M.attach_bake_image(m, image)
    for o in objs:
        for h in hidden:
            h.hide_render = h is not o
        _select([o])
        bpy.ops.object.bake(type="AO", margin=bake_margin(size, ss), use_clear=False)
    for h in hidden:
        h.hide_render = False
    print(f"baked {label} (d={distance}) for {len(objs)} objects")
    arr = image_to_array(image)
    out = (downsample2(arr) if ss == 2 else arr)[..., 0].copy()
    bpy.data.images.remove(image)
    return out


def bake_multiscale(static, size, warm_parts, hidden=()):
    """broad x crevice occlusion + the warm-bounce mask. Returns (combined, warm), both (size, size)."""
    broad = bake_ao(static, size, AO_BROAD, "broad AO", hidden)
    crevice = bake_ao(static, size, AO_CREVICE, "crevice AO", hidden)
    combined = broad * (1.0 - AO_CREVICE_MIX + AO_CREVICE_MIX * crevice)
    # warm bounce: occlusion that is caused by copper / brass specifically. Only the cool parts
    # receive it (a warm part next to another warm part already has the right colour).
    cool = [o for o in static if o.name not in warm_parts]
    warm_objs = [o for o in static if o.name in warm_parts]
    if warm_objs:
        near_all = bake_ao(cool, size, WARM_DISTANCE, "warm reach, all occluders", hidden)
        for o in warm_objs:
            o.hide_render = True
        near_cool = bake_ao(cool, size, WARM_DISTANCE, "warm reach, cool occluders only", hidden)
        for o in warm_objs:
            o.hide_render = False
        warm = np.clip((near_cool - near_all) * 1.6, 0.0, 1.0)
    else:                                   # a tile with no copper / brass (empty_ceramic): nothing to bounce
        warm = np.zeros_like(combined)
    print(f"AO stats: broad {broad.mean():.3f} crevice {crevice.mean():.3f} combined {combined.mean():.3f} "
          f"min {combined.min():.3f}; warm mean {warm.mean():.4f} max {warm.max():.3f}")
    return combined, warm


def image_to_array(img):
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)


def downsample2(a):
    h, w, c = a.shape
    return a.reshape(h // 2, 2, w // 2, 2, c).mean(axis=(1, 3))


def save_image(arr, name, path, fmt, quality=85, alpha=False):
    h, w, _ = arr.shape
    img = bpy.data.images.new(name, w, h, alpha=alpha)
    img.colorspace_settings.name = "sRGB" if alpha else "Non-Color"
    img.pixels.foreach_set(arr.astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = fmt
    scene = bpy.context.scene
    s = scene.render.image_settings
    s.file_format = fmt
    s.color_mode = "RGBA" if alpha else "RGB"
    s.quality = quality
    s.compression = 100
    img.save(filepath=path, quality=quality)
    bpy.data.images.remove(img)
    out = bpy.data.images.load(path)
    out.name = name
    if not alpha:
        out.colorspace_settings.name = "Non-Color"
    return out


# ------------------------------------------------------------ contact shadow
def contact_key(cells=((0, 0),)):
    """Footprint key of a piece: "1x1", "1x2", "1x3" (the shorter side first)."""
    nx = max(c[0] for c in cells) - min(c[0] for c in cells) + 1
    ny = max(c[1] for c in cells) - min(c[1] for c in cells) + 1
    return f"{min(nx, ny)}x{max(nx, ny)}"


def contact_quad(cells=((0, 0),)):
    x0, x1, y0, y1 = S.footprint(cells)
    return [x0 - CONTACT_PAD, x1 + CONTACT_PAD, y0 - CONTACT_PAD, y1 + CONTACT_PAD]


def bake_contact_decal(scene, key, cells=((0, 0),), size=256, samples=256):
    """Soft grounding shadow of a bare tray of this footprint -> assets/textures/contact_<key>.png.

    Shared by every tile of that footprint (they all stand on the same tray): one small RGBA PNG on the
    wire instead of a near-identical one embedded in every .glb. One quad over the whole footprint of a
    multi-cell piece, at the same texel density (`size` px per cell). Whatever is render-visible in the
    scene casts it: the caller leaves only the tray on."""
    x0, x1, y0, y1 = contact_quad(cells)
    per_unit = size / (S.TILE_SIZE + 2 * CONTACT_PAD)
    w, h = (int(round((x1 - x0) * per_unit / 4)) * 4, int(round((y1 - y0) * per_unit / 4)) * 4)
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in ((x0, y0, CONTACT_Z), (x1, y0, CONTACT_Z), (x1, y1, CONTACT_Z), (x0, y1, CONTACT_Z))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new("UVMap")
    for loop, co in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = co
    mat = bpy.data.materials.new("_ContactBake")
    mat.use_nodes = True
    plane = P.obj_from_bmesh("_ContactBake", bm, mat)

    old_samples, world_d = scene.cycles.samples, scene.world.light_settings.distance
    scene.cycles.samples = samples
    layers = []
    for dist in (0.30, 0.07):                     # broad halo + tight seated line
        img = new_image("_contact_bake", w * 2, height=h * 2)
        M.attach_bake_image(mat, img)
        scene.world.light_settings.distance = dist
        _select([plane])
        bpy.ops.object.bake(type="AO", margin=0, use_clear=False)
        layers.append(downsample2(image_to_array(img))[:, :, 0])
        bpy.data.images.remove(img)
    scene.world.light_settings.distance, scene.cycles.samples = world_d, old_samples
    halo, tight = 1.0 - layers[0], 1.0 - layers[1]
    # fade to nothing at the quad border so the decal never shows an edge
    yy, xx = np.mgrid[0:h, 0:w]
    edge = np.minimum.reduce([xx, yy, w - 1 - xx, h - 1 - yy]) / (size * 0.08)
    alpha = np.clip(0.62 * np.clip(halo * 1.1, 0, 1) ** 1.35 + 0.55 * np.clip(tight * 1.2, 0, 1) ** 1.2, 0, 1) * np.clip(edge, 0, 1)
    rgba = np.empty((h, w, 4), dtype=np.float32)
    rgba[..., 0], rgba[..., 1], rgba[..., 2] = 0.30, 0.225, 0.16      # warm-neutral umber (sRGB), never grey mud
    rgba[..., 3] = alpha
    path = os.path.join(ASSETS, "textures", f"contact_{key}.png")
    out = save_image(rgba, f"contact_{key}", path, "PNG", alpha=True)
    bpy.data.images.remove(out)
    bpy.data.objects.remove(plane)
    bpy.data.materials.remove(mat)
    nx = max(c[0] for c in cells) - min(c[0] for c in cells) + 1
    ny = max(c[1] for c in cells) - min(c[1] for c in cells) + 1
    with open(os.path.join(ASSETS, "textures", f"contact_{key}.json"), "w") as f:     # read back by write_manifest
        json.dump(dict(file=f"textures/contact_{key}.png", cells=[nx, ny], size=[w, h], pad=CONTACT_PAD, z=CONTACT_Z,
                       bytes=os.path.getsize(path)), f)
    print(f"CONTACT {key}: {w}x{h} px, {os.path.getsize(path)} bytes")
    return path


# ------------------------------------------------------------ static batching
def merge_static(root, meshes, keep, casters, no_ao):
    """Merge every mesh that never moves into one mesh per material; returns (batches, kept, info).

    keep     names of the parts the runtime moves (TILE["movers"]): they, and whatever is parented to
             them, stay nodes of their own
    casters  names of the parts that cast a shadow (TILE["casters"]); no_ao: the emissive parts
    A batch is keyed by (material, casts a shadow, emissive): the two flags are per NODE at runtime
    (castShadow / receiveShadow), so parts that differ in them cannot share a mesh. Its name says so:
    S_<Material> casts, S_<Material>_NoShadow does not, S_<Material>_Lit is light (no AO, no shadow).

    Geometry goes into the root's space with its shading normals and atlas UVs untouched, so the baked
    AO still lands where it was baked. info: {batch: dict(material, triangles, parts, caster, emissive)}."""
    def moves(o):
        while o is not None:
            if o.name in keep:
                return True
            o = o.parent
        return False

    inv = root.matrix_world.inverted()
    groups, kept = {}, []
    for o in meshes:
        if moves(o):
            kept.append(o)
            continue
        me = o.data
        mw = inv @ o.matrix_world
        nm = mw.to_3x3().inverted_safe().transposed()
        co = [mw @ v.co for v in me.vertices]
        cn = [(nm @ n.vector).normalized() for n in me.corner_normals]
        uvl = me.uv_layers.active
        uv = [d.uv.copy() for d in uvl.data] if uvl else None
        emissive = o.name in no_ao
        casts = o.name in casters and not emissive
        local = {}                                  # (group, vertex of this object) -> vertex of the batch
        for p in me.polygons:
            mat = me.materials[p.material_index]
            caster = casts and mat.get("base", mat.name) not in NEVER_CASTS
            key = (mat.name, caster, emissive)
            g = groups.setdefault(key, dict(mat=mat, verts=[], faces=[], nors=[], uvs=[], has_uv=False, parts=[], tris=0))
            if o.name not in g["parts"]:
                g["parts"].append(o.name)
            g["has_uv"] |= uv is not None
            face = []
            for li in p.loop_indices:
                vi = me.loops[li].vertex_index
                k = (key, vi)
                if k not in local:
                    local[k] = len(g["verts"])
                    g["verts"].append(co[vi])
                face.append(local[k])
                g["nors"].append(cn[li])
                g["uvs"].append(uv[li] if uv is not None else (0.0, 0.0))
            g["faces"].append(face)
            g["tris"] += len(face) - 2
    batches, info = [], {}
    for (mname, caster, emissive), g in sorted(groups.items(), key=lambda kv: kv[0]):
        name = STATIC_PREFIX + mname + ("_Lit" if emissive else "" if caster else "_NoShadow")
        me = bpy.data.meshes.new(name)
        me.from_pydata(g["verts"], [], g["faces"])
        me.materials.append(g["mat"])
        me.polygons.foreach_set("use_smooth", [True] * len(g["faces"]))
        me.update()
        me.normals_split_custom_set(g["nors"])
        if g["has_uv"]:
            layer = me.uv_layers.new(name="UVMap")
            layer.data.foreach_set("uv", [c for t in g["uvs"] for c in t])
        ob = bpy.data.objects.new(name, me)
        P.link(ob, root)
        batches.append(ob)
        info[name] = dict(material=mname, triangles=g["tris"], parts=g["parts"], caster=caster, emissive=emissive)
    for o in meshes:
        if o not in kept:
            for ch in list(o.children):             # (a mover standing on a static part: it keeps its place)
                mw = ch.matrix_world.copy()
                ch.parent = root
                ch.matrix_world = mw
            bpy.data.objects.remove(o)
    return batches, kept, info


# --------------------------------------------------------------------- export
def export_glb(path, objs, draco=True):
    _select(objs)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True,
        export_yup=True, export_apply=False,
        export_texcoords=True, export_normals=True, export_tangents=False,
        export_materials="EXPORT", export_image_format="AUTO",
        export_extras=True, export_animations=False, export_cameras=False, export_lights=False,
        export_draco_mesh_compression_enable=draco,
        export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
    )
    return os.path.getsize(path)


def glb_summary(path):
    with open(path, "rb") as f:
        f.read(12)
        n, _ = struct.unpack("<I4s", f.read(8))
        js = json.loads(f.read(n))
    imgs = []
    for im in js.get("images", []):
        bv = js["bufferViews"][im["bufferView"]]
        imgs.append((im.get("name"), im.get("mimeType"), bv["byteLength"]))
    return dict(nodes=[n["name"] for n in js["nodes"]],
                primitives=sum(len(m["primitives"]) for m in js.get("meshes", [])),
                materials=[(m["name"], m.get("alphaMode", "OPAQUE"), "occlusionTexture" in m) for m in js["materials"]],
                images=imgs, extensions=js.get("extensionsUsed", []))


def _hide_all():
    for o in bpy.context.scene.objects:
        o.hide_set(True)


def export_boards():
    scene = P.reset_scene()
    mats = M.make_materials(procedural=False)
    out = {}
    for name, (cells, cell, origin) in BOARDS.items():
        _hide_all()
        for o in scene.objects:                       # free the names for the next slab
            o.name = "_" + o.name
        board, lines = P.build_board(mats, cells=cells, cell=cell, origin=origin, name="Board")
        size = export_glb(os.path.join(ASSETS, name + ".glb"), [board, lines], draco=True)
        out[name] = dict(bytes=size, triangles=P.tri_count(board) + P.tri_count(lines), cells=list(cells), cell=cell,
                         origin=list(origin))
        print(f"BOARD {name}: {size} bytes")
    for name, slabs in BOARD_SETS.items():
        _hide_all()
        for o in scene.objects:
            o.name = "_" + o.name
        objs, tris = [], 0
        for slab, cells, cell, origin in slabs:
            board, lines = P.build_board(mats, cells=cells, cell=cell, origin=origin, name=slab)
            objs += [board, lines]
            tris += P.tri_count(board) + P.tri_count(lines)
        size = export_glb(os.path.join(ASSETS, name + ".glb"), objs, draco=True)
        out[name] = dict(bytes=size, triangles=tris, cell=slabs[0][2], gap=DUEL_GAP, channel=round(DUEL_GAP - 2 * S.BOARD_MARGIN, 4),
                         slabs=[dict(name=slab, cells=list(cells), origin=list(origin)) for slab, cells, _, origin in slabs])
        print(f"BOARD {name}: {size} bytes")
    return out


def kit_spec():
    """The shared numbers every tile is built on (also handed to the runtime)."""
    return dict(tileSize=S.TILE_SIZE, portPlane=S.PORT_PLANE, traySize=S.TRAY_SIZE, trayH=S.TRAY_H, floorZ=S.FLOOR_Z,
                portW=S.PORT_W, slateTopZ=S.SLATE_TOP_Z, railGauge=S.RAIL_GAUGE, railR=S.RAIL_R, railZ=S.RAIL_Z,
                marbleR=S.MARBLE_R, marbleRideZ=S.MARBLE_RIDE_Z, marbleBoost=S.MARBLE_BOOST)


def export_tile(name, a):
    mod = importlib.import_module(name)
    T = mod.TILE
    scene = P.reset_scene()
    mats = M.make_materials(procedural=False)
    objs = mod.build(mats, procedural=False)
    M.apply_tile_kit(mats, T)                    # what this tile's use of a palette material adds to the recipe
    root = objs[T["root"]]
    meshes = [o for o in objs.values() if o.type == "MESH"]
    marble = objs.get("Marble")
    no_ao = set(T["no_ao"]) | {"Marble"}
    static = [o for o in meshes if o.name not in no_ao]

    # shared kit numbers as glTF extras on the root node (+ whatever the tile adds)
    root["tile"] = name
    for k, v in kit_spec().items():
        root[k] = v
    if hasattr(mod, "decorate"):
        mod.decorate(root, mats)

    # 2. ports
    ports = verify_ports(objs, T["ports"])

    # 3. cull what can never be seen. Moving parts never count as occluders: what they cover at
    #    rest shows when they move (and a marble leaves its cradle).
    occluders = [o for o in meshes if o.name not in set(T["movers"]) | {"Marble"}]
    #    TILE["no_cull"]: parts the runtime re-orients (a camera-facing glint), so "hidden" means nothing for them
    stats = cull_hidden_faces([o for o in meshes if o is not marble and o.name not in T.get("no_cull", ())], occluders)
    for n, (b, c) in stats.items():
        print(f"CULL {n:12s} {b:5d} -> {c:5d} tris")
    drop_unused_material_slots(meshes)

    # 4. + 5. shared atlas + AO
    ao_size = a.ao_size or T["ao_size"]
    fill = unwrap_shared_atlas(static, ao_size, T["lathe_uv"], T["uv_density"])
    setup_bake(scene, a.samples)
    if marble:
        marble.hide_render = True
    # (no ground occluder: the runtime environment models the board as a bright bounce
    #  surface, and the contact-shadow decal grounds the tile)
    hidden = [o for o in meshes if o.name in T.get("bake_hidden", ())]
    combined, warm = bake_multiscale(static, ao_size, T["warm_parts"], hidden)
    ao = np.ones((ao_size, ao_size, 4), dtype=np.float32)
    ao[..., 0] = ao[..., 1] = combined
    ao[..., 2] = np.clip(combined - 0.5 * warm, 0.0, 1.0)   # warm bounce rides in chroma
    # r187: no more 200 KB JPEG. A 2048 px atlas (1024 for the pipes) as near-lossless WebP keeps the
    # crevice lines under the rails and round the arch feet crisp; the warm mask still rides in chroma.
    ao_path = os.path.join(ASSETS, "textures", f"{name}_ao.webp")
    ao_img = save_image(ao, f"{name}_ao", ao_path, "WEBP", quality=T.get("ao_quality", 96))
    for m in {m for o in static for m in o.data.materials}:
        M.attach_bake_image(m, ao_img, as_occlusion=True)

    # 6. the shared contact-shadow decal of this footprint, if this is the tile it is baked from: its bare
    #    tray, no ground in the way
    cells = T.get("cells", ((0, 0),))
    ckey = contact_key(cells)
    if CONTACT_SOURCE.get(ckey) == name:
        for o in meshes:
            o.hide_render = o.name != "Tray"
        bake_contact_decal(scene, ckey, cells)
        for o in meshes:
            o.hide_render = False

    # 7. static batching: one mesh per material for everything that never moves. (The reference Marble of
    #    the cores is dropped here: the runtime pools its own orbs.)
    part_tris = {o.name: P.tri_count(o) for o in meshes if o is not marble}
    used = {m.name: m.get("base") for o in meshes if o is not marble for m in o.data.materials}
    materials = sorted(used)
    if marble:
        meshes.remove(marble)
        bpy.data.objects.remove(marble)
    casters = [c for c in T["casters"] if c != "Marble"]
    batches, kept, batch_info = merge_static(root, meshes, set(T["movers"]), set(casters), set(T["no_ao"]))
    for n, b in batch_info.items():
        print(f"BATCH {n:28s} {b['triangles']:6d} tris  <- {', '.join(b['parts'])}")

    # 8. export
    tile_path = os.path.join(ASSETS, name + ".glb")
    size = export_glb(tile_path, [root] + batches + kept, draco=True)

    # 9. metadata. casters / emissive name NODES of the .glb (batches and movers); triangles is per source
    #    part (what the tile is made of), batches is what is drawn
    node_casters = [n for n, b in batch_info.items() if b["caster"]] + [o.name for o in kept if o.name in casters]
    node_emissive = [n for n, b in batch_info.items() if b["emissive"]] + [o.name for o in kept if o.name in T["no_ao"]]
    tris = part_tris
    plist = port_list(T["ports"])
    meta = dict(tile=name, title=T.get("title", name), root=T["root"],
                ports=[key if cell is None else dict(key=key, side=side, cell=list(cell), role=role) for key, side, cell, role in plist],
                kind=T.get("kind", "through" if len(T["ports"]) == 2 else "end"), spec=kit_spec())
    if "cells" in T:                                 # a multi-cell piece: its cells and the port planes that bound it
        meta.update(cells=[list(c) for c in T["cells"]], footprint=list(S.footprint(T["cells"])))
    meta.update(mod.metadata())
    summary = glb_summary(tile_path)
    meta.update(
        casters=node_casters, movers=sorted(T["movers"]), emissive=sorted(node_emissive),
        contact=dict(key=ckey, quad=contact_quad(cells), z=CONTACT_Z),
        portCheck=ports,
        triangles=tris, trianglesTotal=sum(tris.values()),
        trianglesBeforeCull=sum(b for n, (b, _) in stats.items()),
        batches=batch_info, materials=materials,
        clones={n: b for n, b in sorted(used.items()) if b},      # runtime clone -> the palette material it is
        drawCalls=summary["primitives"],
        atlas=dict(size=ao_size, fill=round(float(fill), 3)),
        bytes=dict(glb=size, aoWebp=os.path.getsize(ao_path)),
        glb=summary,
    )
    with open(os.path.join(ASSETS, name + ".json"), "w") as f:
        json.dump(meta, f, indent=1)
    print(f"TILE {name}: {size} bytes, {meta['trianglesTotal']} triangles "
          f"(from {meta['trianglesBeforeCull']}), {summary['primitives']} primitives in {len(summary['nodes']) - 1} mesh nodes, "
          f"{len(materials)} materials, atlas {ao_size} px fill {fill:.0%}")
    return meta


def write_manifest(boards=None):
    """assets/manifest.json: what the viewer loads, with sizes (rebuilt from the per-tile JSON)."""
    path = os.path.join(ASSETS, "manifest.json")
    old = json.load(open(path)) if os.path.exists(path) else {}
    tiles, used, clones, contact = {}, set(), {}, {}
    for name in TILES:
        p = os.path.join(ASSETS, name + ".json")
        if os.path.exists(p):
            m = json.load(open(p))
            tiles[name] = dict(title=m["title"], glb=name + ".glb", meta=name + ".json", bytes=m["bytes"]["glb"],
                               triangles=m["trianglesTotal"], ports=m["ports"], kind=m["kind"])
            if "cells" in m:
                tiles[name]["cells"] = m["cells"]
            if "contact" in m:                       # kit v2: shared decal, batches, palette
                tiles[name].update(contact=m["contact"]["key"], drawCalls=m["drawCalls"], materials=m["materials"])
                used.update(m["materials"])
                clones.update(m.get("clones", {}))
                c = os.path.join(ASSETS, "textures", f"contact_{m['contact']['key']}.json")
                if not os.path.exists(c):
                    raise RuntimeError(f"no shared contact decal for footprint {m['contact']['key']}: export "
                                       f"{CONTACT_SOURCE.get(m['contact']['key'], '?')} first")
                contact[m["contact"]["key"]] = json.load(open(c))
    man = dict(spec=kit_spec(), tiles=tiles, boards=boards or old.get("boards", {}), contact=contact)
    # the palette as the tiles really use it: palette materials + the runtime clones drawn with them
    bases = {n for n in used if n in M.PALETTE} | set(clones.values())
    man["palette"] = dict(surfaces=[n for n in M.SURFACES if n in bases], emissive=[n for n in M.EMISSIVE if n in bases],
                          clones={n: clones[n] for n in sorted(clones)}, unused=[n for n in M.SURFACES + M.EMISSIVE if n not in bases])
    man["totalBytes"] = (sum(t["bytes"] for t in tiles.values()) + sum(b["bytes"] for b in man["boards"].values())
                         + sum(c["bytes"] for c in contact.values()))
    with open(path, "w") as f:
        json.dump(man, f, indent=1)
    print("MANIFEST", json.dumps({k: (v["bytes"], v["triangles"], v.get("drawCalls")) for k, v in tiles.items()}), "total", man["totalBytes"])
    print("PALETTE", len(man["palette"]["surfaces"]), "surfaces +", len(man["palette"]["emissive"]), "emissive presets in use;",
          len(man["palette"]["clones"]), "runtime clones; unused:", man["palette"]["unused"])


def patch_materials(only=None):
    """Rewrite only the material numbers of the existing .glb files from materials.PALETTE (seconds, no
    bake): base colour, metallic, roughness, emission, opacity and the kit extras. Geometry, UVs and the
    AO atlas stay. only: one tile name, or None for every tile and board."""
    for name in ([only] if only else TILES + list(BOARDS)):
        path = os.path.join(ASSETS, name + ".glb")
        with open(path, "rb") as f:
            magic, version, _ = struct.unpack("<4sII", f.read(12))
            n, tag = struct.unpack("<I4s", f.read(8))
            js = json.loads(f.read(n))
            rest = f.read()
        changed = []
        tile_kit = importlib.import_module(name).TILE.get("kit", {}) if name in TILES else {}
        for m in js["materials"]:
            extras = m.get("extras", {})
            base = extras.get("base", m["name"])
            p = M.PALETTE.get(base)
            if p is None:
                continue
            pbr = m.setdefault("pbrMetallicRoughness", {})
            pbr["baseColorFactor"] = list(M.srgb(p["color"]))
            pbr["metallicFactor"], pbr["roughnessFactor"] = p["metallic"], p["roughness"]
            if "alpha" in p:
                pbr["baseColorFactor"][3] = p["alpha"]
            if "emission" in p and "emissiveFactor" in m:
                m["emissiveFactor"] = list(M.srgb(p["emission"])[:3])
                m.setdefault("extensions", {}).setdefault("KHR_materials_emissive_strength", {})["emissiveStrength"] = p["emission_strength"]
            # palette recipe, then what is this clone's / this tile's own (materials.set_own)
            own = {k: extras[k] for k in extras.get("own", []) if k in extras}
            own.update({k: (0 if v is None else v) for k, v in tile_kit.get(m["name"], {}).items()})
            m["extras"] = dict(p.get("kit", {}), **({"base": extras["base"]} if "base" in extras else {}), **own)
            if own:
                m["extras"]["own"] = list(own)
            if not m["extras"]:
                del m["extras"]
            changed.append(m["name"])
        blob = json.dumps(js, separators=(",", ":")).encode()
        blob += b" " * (-len(blob) % 4)
        with open(path, "wb") as f:
            f.write(struct.pack("<4sII", magic, version, 12 + 8 + len(blob) + len(rest)))
            f.write(struct.pack("<I4s", len(blob), tag) + blob + rest)
        meta = os.path.join(ASSETS, name + ".json")
        if os.path.exists(meta):
            d = json.load(open(meta))
            d["bytes"]["glb"] = os.path.getsize(path)
            json.dump(d, open(meta, "w"), indent=1)
        print(f"PATCHED {name}: {len(changed)} materials, {os.path.getsize(path)} bytes")
    old = json.load(open(os.path.join(ASSETS, "manifest.json")))
    for b in old.get("boards", {}):
        old["boards"][b]["bytes"] = os.path.getsize(os.path.join(ASSETS, b + ".glb"))
    write_manifest(old.get("boards"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tile", default="all", choices=TILES + ["all", "none"])
    ap.add_argument("--ao-size", type=int, default=0)
    ap.add_argument("--samples", type=int, default=128)
    ap.add_argument("--no-boards", action="store_true")
    ap.add_argument("--materials-only", action="store_true")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = ap.parse_args(argv)
    os.makedirs(os.path.join(ASSETS, "textures"), exist_ok=True)
    if a.materials_only:
        patch_materials(None if a.tile in ("all", "none") else a.tile)
        return

    for name in (TILES if a.tile == "all" else [] if a.tile == "none" else [a.tile]):
        export_tile(name, a)
    write_manifest(None if a.no_boards else export_boards())


if __name__ == "__main__":
    main()
