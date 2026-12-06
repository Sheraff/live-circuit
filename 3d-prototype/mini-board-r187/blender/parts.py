"""Reusable parametric builders shared by every tile.

Low level : prism / lathe / box bmesh helpers, boolean + bevel + weighted-normal
            finishing (the "machined" look comes from 1-2 segment bevels shaded
            with face-weighted normals).
Sweeps    : Path (lines + arcs), add_loft / add_sweep / arch_rings: everything that follows a
            track (liner, slate, rails) or an arch is one profile skinned along one curve.
Kit parts : build_board, build_ground, build_base_tray, build_trough(_along),
            build_rails / build_exit_rails, build_marble.
Hardware  : build_screw / build_socket_screws (socket-head cap screws), capsule / build_led (pill
            tell-tales): one builder each, whatever tile they are bolted to.
Bowls     : build_core_bowl (+ build_socket): THE producer bowl, copper windings round the golden dish a
            marble is born in (Pulse Core, Heavy Core, Resonator);
            build_sink_bowl + build_receiver_cup (+ trim_sink_trough): THE sink receiver, a lathe-brushed
            steel funnel round the brass-and-champagne cup a marble drops into (Rail Cannon, Aegis Clamp).

Every track part ends exactly on the port plane (spec.PORT_PLANE), with the same gauge, rail
radius and rail height, so any two tiles snap together at any 90 deg rotation.
"""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector

import materials as M
import spec as S

# ------------------------------------------------------------------ scene io


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def link(obj, parent=None):
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def new_empty(name, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.1
    return link(e, parent)


def obj_from_bmesh(name, bm, material=None, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    if material is not None:
        me.materials.append(material)
    return link(ob, parent)


# ------------------------------------------------------------- 2D outlines


def rect(x0, x1, y0, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def chamfered_rect(x0, x1, y0, y1, c):
    return [(x0 + c, y0), (x1 - c, y0), (x1, y0 + c), (x1, y1 - c),
            (x1 - c, y1), (x0 + c, y1), (x0, y1 - c), (x0, y0 + c)]


def rounded_rect(hx, hy, r, n=8):
    pts = []
    for cx, cy, a0 in ((hx - r, -hy + r, -90), (hx - r, hy - r, 0),
                       (-hx + r, hy - r, 90), (-hx + r, -hy + r, 180)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def circle(r, n, cx=0.0, cy=0.0):
    return [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n))
            for i in range(n)]


# ---------------------------------------------------------- bmesh primitives


def add_prism(bm, poly, z0, z1, matrix=None):
    """Closed prism from a CCW XY polygon extruded z0..z1 (outward normals)."""
    lo = [bm.verts.new((x, y, z0)) for x, y in poly]
    hi = [bm.verts.new((x, y, z1)) for x, y in poly]
    n = len(poly)
    bm.faces.new(list(reversed(lo)))
    bm.faces.new(hi)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    if matrix is not None:
        bmesh.ops.transform(bm, matrix=matrix, verts=lo + hi)
    return lo + hi


def add_box(bm, x0, x1, y0, y1, z0, z1):
    return add_prism(bm, rect(x0, x1, y0, y1), z0, z1)


# maps a prism authored as (u, v, w) to world (w, u, v): extrusion runs along +X
PRISM_ALONG_X = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
# maps a lathe authored around +Z onto +X
LATHE_ALONG_X = Matrix(((0, 0, 1, 0), (0, 1, 0, 0), (-1, 0, 0, 0), (0, 0, 0, 1)))


def add_lathe(bm, profile, segments, close=False, matrix=None):
    """Revolve an (r, z) profile around +Z.

    Walk the profile counter-clockwise in the (r, z) half plane (up the outer
    wall, inward across the top, down the inner wall) for outward normals.
    Points with r == 0 collapse to a single pole vertex.
    """
    rings = []
    for r, z in profile:
        if r < 1e-9:
            rings.append([bm.verts.new((0.0, 0.0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * j / segments),
                                        r * math.sin(2 * math.pi * j / segments), z))
                          for j in range(segments)])
    n = len(profile)
    for i in range(n if close else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for j in range(segments):
            k = (j + 1) % segments
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new((a[0], b[k], b[j]))
            elif len(b) == 1:
                bm.faces.new((a[j], a[k], b[0]))
            else:
                bm.faces.new((a[j], a[k], b[k], b[j]))
    verts = [v for ring in rings for v in ring]
    if matrix is not None:
        bmesh.ops.transform(bm, matrix=matrix, verts=verts)
    return verts


def arc_profile(cx, cz, r, a0_deg, a1_deg, n):
    """Points on a circle in the (r, z) plane, inclusive of both ends."""
    return [(cx + r * math.cos(math.radians(a0_deg + (a1_deg - a0_deg) * i / n)),
             cz + r * math.sin(math.radians(a0_deg + (a1_deg - a0_deg) * i / n)))
            for i in range(n + 1)]


# ------------------------------------------------------- modifiers / finish


def apply_modifiers(obj):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    old = obj.data
    obj.modifiers.clear()
    me.name = old.name
    obj.data = me
    bpy.data.meshes.remove(old)
    return obj


def boolean(target, cutter, operation="DIFFERENCE"):
    """Exact boolean; `cutter` (an object) is consumed."""
    m = target.modifiers.new("bool", "BOOLEAN")
    m.object = cutter
    m.operation = operation
    m.solver = "EXACT"
    apply_modifiers(target)
    me = cutter.data
    bpy.data.objects.remove(cutter)
    bpy.data.meshes.remove(me)
    return target


def cutter_from_bmesh(bm):
    return obj_from_bmesh("_cutter", bm)


def weld(obj, dist=1e-5):
    """Merge coincident vertices (prisms built side by side share none)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def bevel(obj, width, segments=1, angle_deg=30.0):
    """Machined edge break on every edge sharper than `angle_deg`."""
    m = obj.modifiers.new("bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(angle_deg)
    m.use_clamp_overlap = False
    m.miter_outer = "MITER_ARC"
    return apply_modifiers(obj)


def finish(obj, sharp_deg=55.0, weighted=True):
    """Smooth shade, keep real creases sharp, face-weighted normals for bevels."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    lim = math.radians(sharp_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = (len(e.link_faces) != 2) or (e.calc_face_angle(0.0) <= lim)
    bm.to_mesh(me)
    bm.free()
    if weighted:
        m = obj.modifiers.new("wn", "WEIGHTED_NORMAL")
        m.keep_sharp = True
        m.weight = 50
        m.mode = "FACE_AREA"
        apply_modifiers(obj)
    return obj


def flatten_large_faces(obj, min_area=0.004):
    """Give every large flat face its true face normal at all of its corners.

    Face-weighted vertex normals still lean a little toward the bevels around a big n-gon (a tray
    floor, a rim top). Across the long triangles such a face is cut into, that lean shows as a faint
    lighter or darker wedge, both in the lighting and in the baked AO.
    """
    me = obj.data
    nors = [n.vector.copy() for n in me.corner_normals]
    for p in me.polygons:
        if p.area >= min_area:
            for li in p.loop_indices:
                nors[li] = p.normal.copy()
    me.normals_split_custom_set(nors)
    return obj


def rotate_mesh_z(obj, angle):
    if abs(angle) > 1e-9:
        obj.data.transform(Matrix.Rotation(angle, 4, "Z"))
    return obj


def join(objs, name):
    """Merge several mesh objects into the first one (data level, no ops)."""
    bm = bmesh.new()
    mats = []
    for o in objs:
        tmp = bmesh.new()
        tmp.from_mesh(o.data)
        remap = []
        for m in o.data.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        for f in tmp.faces:
            f.material_index = remap[f.material_index] if remap else 0
        me_tmp = bpy.data.meshes.new("_tmp")
        tmp.to_mesh(me_tmp)
        tmp.free()
        me_tmp.transform(o.matrix_world)
        bm.from_mesh(me_tmp)
        bpy.data.meshes.remove(me_tmp)
    base = objs[0]
    parent = base.parent
    for o in objs:
        me = o.data
        bpy.data.objects.remove(o)
        bpy.data.meshes.remove(me)
    ob = obj_from_bmesh(name, bm, parent=parent)
    for m in mats:
        ob.data.materials.append(m)
    return ob


def join_finished(objs, name):
    """Merge mesh objects that are already finished (custom normals and all) into the first one.
    join() goes through bmesh and is for raw parts; this one keeps weighted / flattened normals."""
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    objs[0].name = name
    objs[0].data.name = name
    return objs[0]


def to_cell(obj, cell=(0, 0), mirror_y=False):
    """Move a part built in one cell's own frame to that cell of a multi-cell piece (spec.cell_origin).
    mirror_y: built for the cell on the other side of the piece (only before finish(): the winding is
    flipped back, custom normals would not be)."""
    if mirror_y:
        obj.data.transform(Matrix.Scale(-1.0, 4, (0.0, 1.0, 0.0)))
        obj.data.flip_normals()
    ox, oy = S.cell_origin(cell)
    if ox or oy:
        obj.data.transform(Matrix.Translation((ox, oy, 0.0)))
    return obj


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def add_solid(bm, build):
    """Run `build(tmp)` on a scratch bmesh, make its normals consistent (outward), merge it into bm.
    For closed solids whose winding is awkward to author by hand (sections extruded along Y, mirrors)."""
    tmp = bmesh.new()
    build(tmp)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    me = bpy.data.meshes.new("_solid")
    tmp.to_mesh(me)
    tmp.free()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)


# maps a lathe authored around +Z onto +Y
LATHE_ALONG_Y = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))

# maps a prism authored as (u, v, w) to world (x=u, y=w, z=v): an (x, z) section extruded along Y
PRISM_ALONG_Y = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def add_section_y(bm, section, y0, y1):
    """Closed prism from an (x, z) outline (any winding) extruded along Y from y0 to y1."""
    add_solid(bm, lambda t: add_prism(t, section, y0, y1, PRISM_ALONG_Y))


def add_tapered_prism(bm, outline, z0, z1, chamfer):
    """Prism with a chamfered top: outline(inset) -> CCW XY polygon (same point count at any inset)."""
    rings = [[(x, y, z0) for x, y in outline(0.0)], [(x, y, z1 - chamfer) for x, y in outline(0.0)],
             [(x, y, z1) for x, y in outline(chamfer)]]
    add_loft(bm, rings, cap_start=True, cap_end=True)


def build_screw(mats, head_r=0.0115, head_h=0.006, hex_r=None, material="Steel", segments=16,
                profile=None, hex_depth=None):
    """ONE socket-head cap screw, in its own frame: seat at the origin, +Z out of the head. Head in
    `material`, hex socket in Bore. Not finished (the caller joins it into a part first).

    profile    optional (r, z) lathe profile of a special head (a belt lug under the head, say); it must
               end on the axis at the top of the head. Default: a plain chamfered cap `head_h` high.
    hex_depth  depth of the hex socket (default: 0.0045, at most 70 % of the head)."""
    hex_r = hex_r or head_r * 0.50
    if profile is None:
        c = min(0.0018, head_h * 0.35)
        profile = [(head_r, -0.004), (head_r, head_h - c), (head_r - c, head_h), (0.0, head_h)]
    top = profile[-1][1]
    if hex_depth is None:
        hex_depth = min(0.0045, head_h * 0.7)
    bm = bmesh.new()
    add_lathe(bm, profile, segments)
    head = obj_from_bmesh("_screw", bm, mats[material])
    head.data.materials.append(mats["Bore"])
    bm = bmesh.new()
    add_prism(bm, circle(hex_r, 6), top - hex_depth, top + 0.01)
    boolean(head, cutter_from_bmesh(bm))
    bore = list(head.data.materials).index(mats["Bore"])
    for poly in head.data.polygons:
        if math.hypot(poly.center.x, poly.center.y) < hex_r + 1e-4 and poly.center.z < top - 1e-4:
            poly.material_index = bore
    return head


def build_socket_screws(mats, placements, head_r=0.0115, head_h=0.006, hex_r=None, name="Screws",
                        material="Steel", parent=None, segments=16):
    """Socket-head cap screws. placements: 4x4 matrices taking the screw's own frame (seat at the
    origin, +Z out of the head) to tile space. Head in `material`, hex socket in Bore."""
    heads = []
    for m in placements:
        head = build_screw(mats, head_r, head_h, hex_r, material, segments)
        head.data.transform(m)
        heads.append(head)
    out = join(heads, name)
    out.parent = parent
    finish(out, 32.0, weighted=False)
    return out


def capsule(cx, cy, hl, hw, along_x=True, n=8):
    """CCW pill outline centred on (cx, cy): half length hl, half width hw, long axis along X (or Y)."""
    pts = [(hl - hw + hw * math.cos(math.radians(a)), hw * math.sin(math.radians(a))) for a in (-90 + 180 * i / (2 * n) for i in range(2 * n + 1))]
    pts += [(-(hl - hw) + hw * math.cos(math.radians(a)), hw * math.sin(math.radians(a))) for a in (90 + 180 * i / (2 * n) for i in range(2 * n + 1))]
    return [((x if along_x else -y) + cx, (y if along_x else x) + cy) for x, y in pts]


def build_led(mats, name, glow, outline, z0, z1, base="LEDAmber", parent=None, solid=False, cell=None):
    """A pill tell-tale: a flat lens over `outline` (see capsule) from z0 to z1.

    It is drawn with `glow`, a runtime clone of the emissive preset `base`: the same material as every
    other tell-tale of that colour, under a name of its own so the runtime can light this one alone.
    cell: (cell, mirror) of a multi-cell piece the lens is authored for (see to_cell)."""
    bm = bmesh.new()
    if solid:
        add_solid(bm, lambda t: add_prism(t, outline, z0, z1))
    else:
        add_prism(bm, outline, z0, z1)
    led = obj_from_bmesh(name, bm, M.variant(mats, base, glow), parent)
    if cell is not None:
        to_cell(led, *cell)
    finish(led, 50.0, weighted=False)
    return led


def face_matrix(point, normal):
    """Placement for build_socket_screws: seat at `point`, head pointing along `normal`."""
    n = Vector(normal).normalized()
    return Matrix.Translation(point) @ n.to_track_quat("Z", "Y").to_matrix().to_4x4()


# ---------------------------------------------------------------- kit: board


def build_board(mats, cells=(S.SHOWCASE_CELLS, S.SHOWCASE_CELLS), cell=S.SHOWCASE_CELL,
                origin=(0.0, 0.0), parent=None, name="Board"):
    """Sand-beige slab (top at z=0) with engraved frame, cell lines and centre crosses."""
    nx, ny = cells
    gx, gy = nx * cell / 2, ny * cell / 2            # half extents of the engraved frame
    hx, hy = gx + S.BOARD_MARGIN, gy + S.BOARD_MARGIN
    bm = bmesh.new()
    add_prism(bm, rounded_rect(hx, hy, S.BOARD_CORNER_R, 10), -S.BOARD_T, 0.0)
    board = obj_from_bmesh(name, bm, mats["Board"], parent)
    bevel(board, S.BOARD_EDGE_BEVEL, 2, 40.0)
    finish(board)

    # engraved markings: hair-thin inlays a whisker above the surface
    bm = bmesh.new()
    w, z0, z1 = S.GRID_LINE_W / 2, -0.001, 0.0005

    def bar(x0, x1, y0, y1):
        add_box(bm, x0, x1, y0, y1, z0, z1)

    for i in range(nx + 1):
        x = -gx + i * cell
        bar(x - w, x + w, -gy - w, gy + w)
    for j in range(ny + 1):
        y = -gy + j * cell
        bar(-gx - w, gx + w, y - w, y + w)
    # Cell-centre marks are engraved on the board diagonals so that the fixed isometric
    # camera (azimuth 45 deg) shows them as upright "+" crosshairs; the arm that runs
    # away from the camera is stretched by 1/sin(elevation) so both arms measure the
    # same on screen.
    a, cw = S.GRID_CROSS_ARM, S.GRID_LINE_W * 0.30
    az = math.radians(S.CAM_AZIMUTH_DEG)
    right = (math.cos(az), math.sin(az))                 # screen-horizontal on the board
    away = (-math.sin(az), math.cos(az))                 # screen-vertical on the board
    foreshorten = math.sin(math.radians(S.CAM_ELEVATION_DEG))

    def arm(cx, cy, d, half, hw):
        n = (-d[1], d[0])
        bm.faces.new([bm.verts.new((cx + sx * d[0] * half + sy * n[0] * hw,
                                    cy + sx * d[1] * half + sy * n[1] * hw, z1))
                      for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])

    for i in range(nx):
        for j in range(ny):
            cx, cy = -gx + (i + 0.5) * cell, -gy + (j + 0.5) * cell
            arm(cx, cy, right, a, cw / foreshorten)
            arm(cx, cy, away, a / foreshorten, cw)
    lines = obj_from_bmesh(name + "Lines", bm, mats["BoardLine"], parent)
    # only the top faces are ever visible
    bm = bmesh.new()
    bm.from_mesh(lines.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < 0.5], context="FACES")
    bm.to_mesh(lines.data)
    bm.free()
    for ob in (board, lines):
        ob.data.transform(Matrix.Translation((origin[0], origin[1], 0.0)))
    return board, lines


def build_ground(mats, size=60.0, z=-S.BOARD_T, parent=None):
    bm = bmesh.new()
    h = size / 2
    bm.faces.new([bm.verts.new(p) for p in ((-h, -h, z), (h, -h, z), (h, h, z), (-h, h, z))])
    return obj_from_bmesh("Ground", bm, mats["Ground"], parent)


# ------------------------------------------------------------ paths + sweeps


class Path:
    """Track centre line in tile-local XY: straight runs and true circular arcs.

    The very same segment list is written to the tile's metadata JSON, so the runtime rolls its
    marbles along exactly the curve the rails were swept on.
    """

    def __init__(self, segments):
        self.segments = list(segments)
        self._len = []
        for seg in self.segments:
            if seg[0] == "line":
                (x0, y0), (x1, y1) = seg[1], seg[2]
                self._len.append(math.hypot(x1 - x0, y1 - y0))
            else:
                _, _, r, a0, a1 = seg
                self._len.append(abs(a1 - a0) * r)
        self.length = sum(self._len)

    @staticmethod
    def line(p0, p1):
        return ("line", tuple(p0), tuple(p1))

    @staticmethod
    def arc(centre, r, a0_deg, a1_deg):
        return ("arc", tuple(centre), r, math.radians(a0_deg), math.radians(a1_deg))

    def at(self, s):
        """(x, y, tx, ty) at arc length s (clamped)."""
        s = min(max(s, 0.0), self.length)
        for seg, ln in zip(self.segments, self._len):
            if s <= ln + 1e-12 or seg is self.segments[-1]:
                t = 0.0 if ln == 0 else min(s / ln, 1.0)
                if seg[0] == "line":
                    (x0, y0), (x1, y1) = seg[1], seg[2]
                    return (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, (x1 - x0) / ln, (y1 - y0) / ln)
                _, (cx, cy), r, a0, a1 = seg
                a = a0 + (a1 - a0) * t
                sg = 1.0 if a1 > a0 else -1.0
                return (cx + r * math.cos(a), cy + r * math.sin(a), -sg * math.sin(a), sg * math.cos(a))
            s -= ln
        raise AssertionError

    def stations(self, s0=0.0, s1=None, step_deg=3.0):
        """Arc lengths to put a section at: segment joints + an even subdivision of every arc."""
        s1 = self.length if s1 is None else s1
        out, acc = {round(s0, 9), round(s1, 9)}, 0.0
        for seg, ln in zip(self.segments, self._len):
            n = 1 if seg[0] == "line" else max(1, int(math.ceil(abs(math.degrees(seg[4] - seg[3])) / step_deg)))
            for i in range(n + 1):
                s = acc + ln * i / n
                if s0 < s < s1:
                    out.add(round(s, 9))
            acc += ln
        return sorted(out)

    def point(self, s, u=0.0, z=0.0):
        """World point at arc length s, offset `u` to the left of travel, at height z."""
        x, y, tx, ty = self.at(s)
        return (x - ty * u, y + tx * u, z)

    def outline(self, half_width, step_deg=3.0):
        """CCW polygon of the band |u| <= half_width around the path."""
        st = self.stations(step_deg=step_deg)
        return [self.point(s, -half_width)[:2] for s in st] + [self.point(s, half_width)[:2] for s in reversed(st)]

    def to_json(self):
        out = []
        for seg in self.segments:
            if seg[0] == "line":
                out.append(dict(type="line", a=list(seg[1]), b=list(seg[2])))
            else:
                out.append(dict(type="arc", c=list(seg[1]), r=seg[2], a0=seg[3], a1=seg[4]))
        return out


def through_path(cell=(0, 0)):
    """W port -> E port, straight (of that cell of a multi-cell piece)."""
    ox, oy = S.cell_origin(cell)
    return Path([Path.line((ox - S.PORT_PLANE, oy), (ox + S.PORT_PLANE, oy))])


def port_path(start, end=S.PORT_PLANE):
    """From `start` on the +X axis out to the E port."""
    return Path([Path.line((start, 0.0), (end, 0.0))])


def elbow_path(extend=0.0):
    """E port -> N port: straight through the wall, one 90 deg arc, straight through the wall."""
    c, r, e = S.EL_CENTRE, S.EL_R, S.PORT_PLANE + extend
    return Path([Path.line((e, 0.0), (c[0], 0.0)), Path.arc(c, r, -90.0, -180.0), Path.line((0.0, c[1]), (0.0, e))])


def add_loft(bm, rings, closed=True, cap_start=False, cap_end=False):
    """Skin consecutive rings of points. A ring of one point is a pole.

    Rings run counter-clockwise in the (left, up) plane of the travel direction; that gives
    outward normals, and the same winding as add_lathe.
    """
    vr = [[bm.verts.new(p) for p in ring] for ring in rings]
    faces = []
    for a, b in zip(vr, vr[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        n = max(len(a), len(b))
        for j in range(n if closed else n - 1):
            k = (j + 1) % n
            if len(a) == 1:
                faces.append(bm.faces.new((a[0], b[k], b[j])))
            elif len(b) == 1:
                faces.append(bm.faces.new((a[j], a[k], b[0])))
            else:
                faces.append(bm.faces.new((a[j], a[k], b[k], b[j])))
    if cap_start and len(vr[0]) > 2:
        faces.append(bm.faces.new(list(reversed(vr[0]))))
    if cap_end and len(vr[-1]) > 2:
        faces.append(bm.faces.new(vr[-1]))
    return vr, faces


def add_sweep(bm, profile, path, s0=0.0, s1=None, caps=True, step_deg=3.0):
    """Extrude a CCW (u, z) profile along a Path (u = offset to the left of travel)."""
    rings = [[path.point(s, u, z) for u, z in profile] for s in path.stations(s0, s1, step_deg)]
    return add_loft(bm, rings, cap_start=caps, cap_end=caps)


def arch_rings(profile, zc, z_foot, x0=0.0, segments=32):
    """Sections of a half-ring arch standing in the YZ plane at x0, with straight legs to z_foot.

    profile: CCW (rho, x) outline, rho = radial distance from the arch axis. Travel runs from the
    -Y foot, over the top, to the +Y foot.
    """
    def ring(theta, z0):
        c, sn = math.cos(theta), math.sin(theta)
        return [(x0 + x, -rho * c, z0 + rho * sn) for rho, x in profile]
    rings = [ring(0.0, z_foot)]
    rings += [ring(math.pi * i / segments, zc) for i in range(segments + 1)]
    rings.append(ring(math.pi, z_foot))
    return rings


def box_profile(a0, a1, b0, b1, chamfers=0.0):
    """CCW rectangle in (a, b) with chamfered corners. chamfers: one size, or (c00, c10, c11, c01)."""
    c = (chamfers,) * 4 if not isinstance(chamfers, (tuple, list)) else chamfers
    pts = []
    for (a, b), (da, db), ck in (((a0, b0), (1, 1), c[0]), ((a1, b0), (-1, 1), c[1]),
                                 ((a1, b1), (-1, -1), c[2]), ((a0, b1), (1, -1), c[3])):
        if ck <= 0:
            pts.append((a, b))
        elif da * db > 0:
            pts += [(a, b + db * ck), (a + da * ck, b)]
        else:
            pts += [(a + da * ck, b), (a, b + db * ck)]
    return pts


# ----------------------------------------------------------------- kit: tray


def build_base_tray(mats, ports=("E",), channel_start=0.0, well_radius=None, well_z=0.025,
                    floor_material="CeramicFloor", parent=None, name="Tray", pocket=None, cuts=()):
    """Chamfered ceramic tray: recessed floor, one notch + floor channel per port.

    ports          iterable of "E" / "N" / "W" / "S" (straight notches)
    channel_start  distance from the tile centre where each port's trough begins (> 0 when a
                   mechanism owns the centre). A through tile cuts its whole channel, both notches
                   included, with ONE cutter: ports=("E",), channel_start=-0.6. Two cutters meeting
                   mid-tile leave a visible jog in the bevelled floor edge.
    well_radius    optional round pocket under a centre mechanism
    pocket         optional custom outline of the recessed floor (default: chamfered inner rect)
    cuts           extra (polygon, z_bottom) channels, e.g. the curved trough of an elbow
    """
    h = S.TRAY_SIZE / 2
    bm = bmesh.new()
    add_prism(bm, chamfered_rect(-h, h, -h, h, S.CORNER_CHAMFER), 0.0, S.TRAY_H)
    tray = obj_from_bmesh(name, bm, mats["Ceramic"], parent)
    tray.data.materials.append(mats[floor_material])

    hi = h - S.WALL_T
    bm = bmesh.new()
    add_prism(bm, pocket or chamfered_rect(-hi, hi, -hi, hi, S.INNER_CORNER_CHAMFER), S.FLOOR_Z, S.TRAY_H + 0.1)
    boolean(tray, cutter_from_bmesh(bm))

    for p in ports:
        bm = bmesh.new()
        add_box(bm, channel_start, h + 0.1, -S.PORT_CUT_W / 2, S.PORT_CUT_W / 2, S.NOTCH_Z, S.TRAY_H + 0.1)
        c = cutter_from_bmesh(bm)
        rotate_mesh_z(c, S.PORT_ANGLE[p])
        boolean(tray, c)
    for poly, z0 in cuts:
        bm = bmesh.new()
        add_prism(bm, poly, z0, S.TRAY_H + 0.1)
        boolean(tray, cutter_from_bmesh(bm))

    if well_radius:
        bm = bmesh.new()
        add_prism(bm, circle(well_radius, 48), well_z, S.FLOOR_Z + 0.05)
        boolean(tray, cutter_from_bmesh(bm))

    bevel(tray, S.EDGE_BEVEL, S.EDGE_BEVEL_SEGMENTS, 30.0)
    floor_slot = list(tray.data.materials).index(mats[floor_material])
    for poly in tray.data.polygons:   # tinted floor inlay
        if poly.normal.z > 0.99 and abs(poly.center.z - S.FLOOR_Z) < 1e-4:
            poly.material_index = floor_slot
    finish(tray)
    flatten_large_faces(tray)
    return tray


def build_trough_along(mats, path, cheeks=(False, True), parent=None, name="Trough"):
    """Brushed-steel U-channel + dark slate bed swept along `path`.

    cheeks  (start, end): where the path leaves through a wall notch, the liner grows tall cheeks
            that line the notch. Both liner and slate end exactly on the path ends, so two tiles
            meeting at a port plane form one continuous channel.
    """
    h = S.TRAY_SIZE / 2
    wo, wi = S.PORT_CUT_W / 2, S.PORT_W / 2
    zb, zl = S.NOTCH_Z, S.LINER_LIP_Z
    L = path.length
    bm = bmesh.new()
    u = [(-wo, zb), (wo, zb), (wo, zl), (wi, zl), (wi, zb + S.LINER_T),
         (-wi, zb + S.LINER_T), (-wi, zl), (-wo, zl)]
    add_sweep(bm, u, path)
    liner = obj_from_bmesh(name + "Liner", bm, mats["Steel"], parent)
    # tall cheeks lining the notch through the wall (unioned in: one clean machined part)
    reach = S.PORT_PLANE - (h - S.WALL_T - 0.006)
    bm = bmesh.new()
    for at_end, (s0, s1) in zip(cheeks, ((0.0, reach), (L - reach, L))):
        if not at_end:
            continue
        for sgn in (-1, 1):
            u0, u1 = sorted((sgn * wi, sgn * wo))
            add_sweep(bm, box_profile(u0, u1, zb + 0.002, S.NOTCH_CHEEK_Z), path, s0, s1)
    if any(cheeks):
        boolean(liner, cutter_from_bmesh(bm), "UNION")
    else:
        bm.free()
    bevel(liner, 0.0022, 1, 40.0)
    finish(liner)

    # the slab sits on the liner floor and covers it completely (that floor is culled on export);
    # only its two top edges are broken, so the bed stays one unbroken plane across a port
    c, zt = 0.003, S.SLATE_TOP_Z
    sl = [(-wi, zb + S.LINER_T), (wi, zb + S.LINER_T), (wi, zt - c), (wi - c, zt), (-wi + c, zt), (-wi, zt - c)]
    bm = bmesh.new()
    add_sweep(bm, sl, path)
    slate = obj_from_bmesh(name + "Slate", bm, mats["Slate"], parent)
    finish(slate)
    return liner, slate


def build_trough(mats, port="E", start=0.0, parent=None, name="Trough"):
    """Straight trough from `start` (distance from the tile centre) out to `port`."""
    liner, slate = build_trough_along(mats, port_path(start), (False, True), parent, name)
    for ob in (liner, slate):
        rotate_mesh_z(ob, S.PORT_ANGLE[port])
    return liner, slate


def _rail_stations(path, start_end, far_end, r, step_deg):
    """(radius, s) sections of one rail: end treatment, body, end treatment."""
    c, L = S.RAIL_CAP_CHAMFER, path.length

    def cap(s_face, d):
        # machined cap seen from the body toward the face: chamfer, a fine relief step (reads as a
        # dark rim on a free end), slightly dished face. The chamfer crest lies exactly on s_face.
        return [(r, s_face - d * c), (r - c, s_face), (r - c - 0.0022, s_face),
                (r - c - 0.0022, s_face - d * 0.0018), (r - c - 0.0036, s_face - d * 0.0018), (0.0, s_face - d * 0.0018)]

    def nose(s_tip, d):
        # soft bullet nose: it tucks into whatever mechanism feeds (or receives from) the rails
        return [(r * math.sin(math.radians(a)), s_tip + d * 0.012 * (1 - math.cos(math.radians(a)))) for a in (90, 60, 30, 0)]

    head = list(reversed(cap(0.0, -1.0) if start_end == "cap" else nose(0.0, 1.0)))
    tail = cap(L, 1.0) if far_end == "cap" else nose(L, -1.0)
    body = [(r, s) for s in path.stations(step_deg=step_deg) if head[-1][1] + 1e-6 < s < tail[0][1] - 1e-6]
    return head + body + tail


def build_rails(mats, path, ends=("cap", "cap"), parent=None, name="Rails", step_deg=3.0, segments=24):
    """Pair of parallel brushed-bronze rails following `path` at +-RAIL_GAUGE / 2.

    ends: "cap" (machined, flush on a port plane) or "nose" (bullet nose) for the start / far end.
    """
    bm = bmesh.new()
    for side in (-1, 1):
        off = side * S.RAIL_GAUGE / 2
        rings = []
        for rad, s in _rail_stations(path, ends[0], ends[1], S.RAIL_R, step_deg):
            if rad < 1e-9:
                rings.append([path.point(s, off, S.RAIL_Z)])
                continue
            x, y, tx, ty = path.at(s)
            cx, cy = x - ty * off, y + tx * off
            rings.append([(cx - ty * rad * math.cos(a), cy + tx * rad * math.cos(a), S.RAIL_Z + rad * math.sin(a))
                          for a in (2 * math.pi * j / segments for j in range(segments))])
        add_loft(bm, rings)
    rails = obj_from_bmesh(name, bm, mats["CopperRail"], parent)
    finish(rails, 30.0, weighted=False)
    return rails


def build_exit_rails(mats, port="E", start=0.0, end=S.RAIL_END, parent=None, name="Rails"):
    """Straight rails from `start` to the port: bullet nose inboard, machined cap on the port plane."""
    rails = build_rails(mats, port_path(start, end), ("nose", "cap"), parent, name)
    rotate_mesh_z(rails, S.PORT_ANGLE[port])
    return rails


def build_marble(mats, location, parent=None, name="Marble"):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=S.MARBLE_R)
    ob = obj_from_bmesh(name, bm, mats["MarbleGlass"], parent)
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.location = location
    return ob


# ------------------------------------------------- kit: the producer bowl
# Pulse Core, Heavy Core and Resonator are the three tiles a marble is born in. They share ONE bowl:
# copper windings on a concave cone (the turns are analytic, see web/kit.js KIT_GROOVE) with a steel
# skirt, round the two-tier golden dish the marble sits in. Same builder, same four materials:
#   CoreCoilWind   the windings: a runtime clone of CopperCoil (the coil heats as the core charges)
#   Steel          the skirt of the cone, seen through the exit gap
#   Gold           the polished outer tier of the dish
#   Champagne      the satin inner tier and the cup
# A tile only chooses the cone it is wound on (the Resonator's is a deeper bowl) and how high the dish sits.
def core_coil_groove(r_in=None, r_out=None, turns=None, crown=0.20):
    """(r_in, pitch, crown) of the windings: the runtime draws them analytically."""
    r_in, r_out, turns = r_in or S.PC_COIL_R_IN, r_out or S.PC_COIL_R_OUT, turns or S.PC_COIL_TURNS
    return r_in, (r_out - r_in) / turns, crown


def core_coil_profile(windings=False):
    """The standard cone (Pulse Core / Heavy Core): outside -> the lip of the dish.

    windings=True   real round-wire geometry (Cycles reference)
    windings=False  smooth cone for the real-time asset: the windings are an analytic, band-limited
                    groove normal in the shader (no moire at any zoom, ~6,000 triangles saved)"""
    r_in, r_out, n = S.PC_COIL_R_IN, S.PC_COIL_R_OUT, S.PC_COIL_TURNS
    pitch = (r_out - r_in) / n
    h = pitch * 0.20                                   # low crown: broad turns, fine grooves
    slope = (S.PC_COIL_OUT_Z - S.PC_COIL_IN_Z) / (r_out - r_in - pitch)

    def crest(r):
        return S.PC_COIL_IN_Z + (r - (r_in + pitch / 2)) * slope

    K = 4
    prof = [(r_out, S.SLATE_TOP_Z - 0.004)]            # steel skirt (seen through the exit gap)
    if windings:
        for k in range(n):
            rc = r_out - (k + 0.5) * pitch
            for i in range(K):
                phi = math.pi * i / K
                r = rc + pitch / 2 * math.cos(phi)
                prof.append((r, crest(r) - h + h * math.sin(phi) ** 0.55))
        prof.append((r_in, crest(r_in) - h))
    else:
        for i in range(5):                             # mean winding surface
            r = r_out + (r_in - r_out) * i / 4
            prof.append((r, crest(r) - h * 0.35))
    prof.append((r_in, S.PC_SOCKET_RIM_Z - 0.0050))    # short dark drop to the dish
    prof.append((S.PC_SOCKET_R - 0.0010, S.PC_SOCKET_RIM_Z - 0.0050))
    return prof


def socket_profile(lift=0.0):
    """(r, z) profile of the golden dish, outside -> centre, raised by `lift`."""
    R, rz = S.PC_SOCKET_R, S.PC_SOCKET_RIM_Z
    T, cr, cz, fz = S.PC_SOCKET_TIER_R, S.PC_SOCKET_CUP_R, S.PC_SOCKET_CUP_Z, S.PC_SOCKET_FLOOR_Z
    prof = [(R, rz - 0.0120), (R, rz - 0.0014), (R - 0.0014, rz),          # rim + edge break
            ((R + T) / 2, rz - 0.0013), (T + 0.0014, rz - 0.0020),        # tier 1: broad, barely concave
            (T, rz - 0.0034),                                              # crisp break
            (T - 0.0006, rz - 0.0056)]                                     # riser
    # tier 2: concave sweep down to the cup rim
    a, b = (T - 0.0012, rz - 0.0058), (cr + 0.0014, cz + 0.0012)
    for i in range(5):
        t = i / 4
        sag = 0.0026 * math.sin(math.pi * t)
        prof.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag))
    prof.append((cr, cz))                                                  # crisp break
    # cup: sphere through the rim and the floor (shallower than the marble: it rests on the floor)
    rc = (cr * cr + (cz - fz) ** 2) / (2 * (cz - fz))
    zc = fz + rc
    a0 = math.degrees(math.asin((cz - zc) / rc))
    prof += arc_profile(0.0, zc, rc, a0, -90.0, 9)[1:]
    prof[-1] = (0.0, fz)
    return [(r, z + lift) for r, z in prof] if lift else prof


def build_socket(mats, parent, lift=0.0, skirt_z=None, name="Socket"):
    """The golden marble receptacle: polished Gold outer tier, satin Champagne dish + cup.
    skirt_z: where its outer skirt ends (default: 12 mm under the rim)."""
    prof = socket_profile(lift)
    if skirt_z is not None:
        prof[0] = (prof[0][0], skirt_z)
    bm = bmesh.new()
    add_lathe(bm, prof, 64)
    sock = obj_from_bmesh(name, bm, mats["Gold"], parent)
    sock.data.materials.append(mats["Champagne"])
    for poly in sock.data.polygons:
        if math.hypot(poly.center.x, poly.center.y) < S.PC_SOCKET_TIER_R - 0.0002:
            poly.material_index = 1
    finish(sock, 22.0, weighted=False)
    return sock


def build_core_bowl(mats, parent, profile=None, groove=None, skirt_r=None, close=False, windings=False,
                    lift=0.0, skirt_z=None, coil_name="Coil", socket_name="Socket"):
    """The producer bowl: (coil, socket).

    profile   (r, z) cone the copper is wound on, outside -> the lip of the dish (default: the standard
              cone, core_coil_profile(windings)); close=True for a profile that walks back to its start
    groove    (r_in, pitch, crown) of its turns (default: core_coil_groove())
    skirt_r   faces steeper than a wall and farther out than this are the steel skirt
    lift      how far the dish is raised from the Pulse Core's; skirt_z: see build_socket"""
    groove = list(groove or core_coil_groove())
    if skirt_r is None:
        skirt_r = S.PC_COIL_R_OUT - groove[1] * 0.2
    bm = bmesh.new()
    add_lathe(bm, profile or core_coil_profile(windings), 72, close=close)
    wind = M.variant(mats, "CopperCoil", "CoreCoilWind", groove=groove, spin=0.50)
    coil = obj_from_bmesh(coil_name, bm, wind, parent)
    coil.data.materials.append(mats["Steel"])
    steel = list(coil.data.materials).index(mats["Steel"])
    for poly in coil.data.polygons:
        if abs(poly.normal.z) < 0.2 and math.hypot(poly.center.x, poly.center.y) > skirt_r:
            poly.material_index = steel
    finish(coil, 50.0, weighted=False)
    return coil, build_socket(mats, parent, lift, skirt_z, socket_name)


# ------------------------------------------------- kit: the sink receiver
# Rail Cannon and Aegis Clamp are the two tiles a marble ends in. They share ONE receiver, modelled round
# its own axis and placed at (cx, 0, 0), so the lathe UVs are centred on the object:
#   SteelFunnel    lathe-brushed steel: the flat land and the funnel the marble rolls down
#   ReceiverRing   the contact ring the entry rails are welded onto: a runtime clone of Brass (the viewer
#                  draws the seated orb's caustic and contact shade on the ring and the dish alone)
#   Champagne      the satin dish the marble drops into
# A tile chooses where the axis stands, how high the land is, how far out it reaches (to its own bezel /
# collar) and whether the land grows a boss toward the cup (the cannon's capacitor LED).
SINK_SEG = 96                                           # lathe resolution (the slate is trimmed on the same polygon)
_SK_R0, _SK_Z0 = S.RC_BOWL_R_BOTTOM, S.RC_BOWL_BOTTOM_Z
_SK_R1, _SK_Z1 = S.RC_LAND_R_IN - 0.003, S.RC_TOP_Z - 0.002


def sink_bowl_z(r):
    """Height of the funnel at radius r: a bowl, steeper at the rim."""
    t = min(max((r - _SK_R0) / (_SK_R1 - _SK_R0), 0.0), 1.0)
    return _SK_Z0 + (_SK_Z1 - _SK_Z0) * t ** S.RC_BOWL_POWER


def sink_bed_radius():
    """Where the funnel dips below the slate bed: the trough ends on this arc."""
    t = ((S.SLATE_TOP_Z - _SK_Z0) / (_SK_Z1 - _SK_Z0)) ** (1.0 / S.RC_BOWL_POWER)
    return _SK_R0 + (_SK_R1 - _SK_R0) * t


def sink_bed_end_x():
    """x (from the receiver axis) where that arc meets the edges of the slate: the channel through the
    funnel wall, and the cheeks of the liner, end square on this line."""
    return -math.sqrt(max(sink_bed_radius() ** 2 - (S.PORT_W / 2) ** 2, 0.0))


def build_sink_bowl(mats, parent, cx, top, r_out, boss=None, name="Bowl"):
    """Lathe-brushed steel land + funnel, cut by the entry trough from -X.

    top    height of the flat land;  r_out: its outer radius (a hairline short of the tile's bezel)
    boss   optional dict(x, r, root, pocket_r, pocket_depth): the land grown in toward the cup as a teardrop
           round (x, 0) (from the axis), `root` = (x, half width) where it leaves the land, with a round
           pocket for a recessed LED"""
    rc = sink_bed_radius()
    radii = sorted({round(_SK_R0 + (_SK_R1 - _SK_R0) * i / 12, 6) for i in range(1, 12)} | {round(rc, 6)}, reverse=True)
    prof = [(r_out, 0.030), (r_out, top), (S.RC_LAND_R_IN, top), (_SK_R1, _SK_Z1)]   # skirt, flat land, crisp break
    prof += [(r, sink_bowl_z(r)) for r in radii]                                     # funnel
    prof += [(_SK_R0, _SK_Z0), (_SK_R0, 0.030)]
    bm = bmesh.new()
    add_lathe(bm, prof, SINK_SEG, close=True)
    bowl = obj_from_bmesh(name, bm, mats["SteelFunnel"], parent)
    if boss:
        # the boss that carries the LED: the land itself, grown in toward the cup at the same height
        # (a teardrop: wide where it leaves the land, round around the LED)
        jx, br, (bx, by) = boss["x"], boss["r"], boss["root"]
        outline = [(bx, -by), (bx, by)]
        outline += [(jx + br * math.cos(math.radians(a)), br * math.sin(math.radians(a))) for a in range(100, 261, 10)]
        assert math.hypot(*outline[0]) < r_out - 0.002, "the root of the LED boss must stay on the land"
        bm = bmesh.new()
        add_prism(bm, outline, 0.030, top)
        boolean(bowl, cutter_from_bmesh(bm), "UNION")
        # ... with a round pocket for the LED and its countersink
        rp, d = boss["pocket_r"], boss["pocket_depth"]
        bm = bmesh.new()
        add_lathe(bm, [(0.0, top - d), (rp, top - d), (rp, top + 0.002), (0.0, top + 0.002)], 40,
                  matrix=Matrix.Translation((jx, 0.0, 0.0)))
        boolean(bowl, cutter_from_bmesh(bm))
    bevel(bowl, 0.0020, 1, 50.0)
    # the entry trough is cut through the land and the funnel wall, down to the slate bed (after the
    # edge break: where this cut runs out against the funnel its faces taper to nothing, and a bevel
    # there turns into slivers)
    bm = bmesh.new()
    add_box(bm, -0.6, sink_bed_end_x(), -S.PORT_CUT_W / 2, S.PORT_CUT_W / 2, S.SLATE_TOP_Z - 0.002, 0.3)
    boolean(bowl, cutter_from_bmesh(bm))
    finish(bowl, 20.0, weighted=False)
    bowl.location = (cx, 0.0, 0.0)
    return bowl


def trim_sink_trough(liner, slate, cx):
    """End the liner and the slate bed on the arc where the funnel takes over."""
    for ob in (liner, slate):
        bm = bmesh.new()
        add_prism(bm, circle(sink_bed_radius(), SINK_SEG, cx, 0.0), 0.0, 0.3)
        boolean(ob, cutter_from_bmesh(bm))
        if ob is liner:                                     # (two cuts: one self-overlapping cutter leaves slivers)
            bm = bmesh.new()
            add_box(bm, cx + sink_bed_end_x() - 0.0015, 0.5, -0.3, 0.3, 0.0, 0.3)
            boolean(ob, cutter_from_bmesh(bm))
        finish(ob)


def receiver_cup_profile():
    """((r, z) profile of the contact ring + dish, outside -> centre; radius inside which it is the dish)."""
    rf, zf, rd, fz = S.RC_RING_R, S.RC_RING_TOP_Z, S.RC_CUP_R, S.RC_CUP_FLOOR_Z
    prof = [(rf, S.RC_BOWL_BOTTOM_Z - 0.012), (rf, zf - 0.0110),                 # ring wall
            (rf - 0.0090, zf - 0.0012), (rf - 0.0110, zf),                       # broad chamfer
            (rd + 0.0040, zf), (rd + 0.0015, zf - 0.0025),                       # flat flange (rail seat), dish break
            (rd, zf - 0.0130)]                                                   # steep wall of the dish
    r0, z0 = rd, zf - 0.0130
    rc = (r0 * r0 + (z0 - fz) ** 2) / (2 * (z0 - fz))       # sphere through the wall foot and the floor
    zc = fz + rc
    a0 = math.degrees(math.asin((z0 - zc) / rc))
    prof += arc_profile(0.0, zc, rc, a0, -90.0, 10)[1:]
    prof[-1] = (0.0, fz)
    return prof, rd + 0.0010


def build_receiver_cup(mats, parent, cx, name="Cup"):
    """Brass contact ring standing in the funnel + the satin champagne dish the marble drops into."""
    prof, r_dish = receiver_cup_profile()
    bm = bmesh.new()
    add_lathe(bm, prof, 64)
    # brass ring, satin dish (like the producer's socket). The ring is a runtime clone of Brass: the viewer
    # draws the caustic and the contact shade of a seated orb on the ring and the dish, and on nothing else
    cup = obj_from_bmesh(name, bm, M.variant(mats, "Brass", "ReceiverRing"), parent)
    cup.data.materials.append(mats["Champagne"])
    for poly in cup.data.polygons:
        if math.hypot(poly.center.x, poly.center.y) < r_dish:
            poly.material_index = 1
    finish(cup, 22.0, weighted=False)
    cup.location = (cx, 0.0, 0.0)
    return cup
