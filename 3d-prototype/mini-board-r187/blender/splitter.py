"""Splitter tile: a T-junction that parts one marble into two (canonical: in at W, out at N and S).

    Splitter
      Tray          ceramic shell: closed rear wall (E), three port notches, three recessed basins
                    (a quarter disc inside each bend, one long basin behind the junction)
      TroughLiner   brushed steel channel lining the whole T, cheeks in the three notches
      TroughSlate   dark slate bed, one slab
      Rails         three single bronze rails: the inner rail of each bend (an elbow's inner rail,
                    W -> N and W -> S) and one straight rail between the two outputs
      Collar        the hinge on the straight rail: three equal thirds of one section (round over the
                    rail, flat feet on the bed), titanium | gold | titanium, the titanium ends chamfered
      Blade         the head, one piece of steel held by the hinge, raised off the bed: an unchamfered
                    block against the hinge (a rail long, the two small titanium socket screws sunk
                    flush in it) and, ground out of it, the blade: a shark tooth in plan and a wedge in
                    elevation, so its sides and its top and bottom all meet in ONE point toward the input
      Tang          the tongue behind the hinge, two layers: a wide copper plate with a rounded end, and
                    on it a strip as wide as the gold third, copper first, titanium for its rounded half
      Spark         a four-point glint at the prow. A flat star in its own XZ plane (the viewer turns it
                    to the camera, scales and lights it); invisible at rest

The marble comes in on both inner rails. They spread apart at once (each follows its bend), so it
settles onto the slate and rolls up to the prow. There it parts into two halves, each 0.8 of the radius,
that leave along the two bends, rolling on the slate between an inner rail and the straight one.
"""
import math

import bmesh
from mathutils import Matrix

import materials as M
import parts as P
import spec as S

TILE = dict(
    name="splitter", root="Splitter", title="Splitter", kind="splitter",
    ports=("W", "N", "S"),                  # in, out left of travel, out right of travel
    ao_size=2048,
    no_ao={"Spark"}, lathe_uv=set(),
    movers={"Spark"}, bake_hidden={"Spark"}, no_cull={"Spark"},
    warm_parts={"Rails", "Collar", "Tang"},
    uv_density={"Tray": 0.80, "TroughSlate": 1.1, "TroughLiner": 1.2, "Rails": 1.5, "Collar": 1.7, "Blade": 1.8, "Tang": 1.6},
    casters=["Tray", "Rails", "TroughLiner", "Collar", "Blade", "Tang"],
    kit={"Gold": dict(spin=0)},             # the hinge barrel is turned about a HORIZONTAL axis: no radial sheen about the vertical
)

C = S.EL_R                  # bend centres at (-C, +-C); the bends leave the W port after the elbow's lead
G = S.RAIL_GAUGE / 2
B, K, TG = S.SP_BLADE, S.SP_COLLAR, S.SP_TANG
BED = S.SLATE_TOP_Z
SPARK_AT = (S.SP_TIP_X - 0.003, 0.0, B["z"] + 0.002)
BLADE_SCREWS = [(0.0265, 0.076), (0.0265, -0.076)]
BLADE_SCREW = dict(pocket_r=0.0092, head_r=0.0080, head_h=0.0040)


def branch(side, from_split=False, extend=0.0):
    """W port -> N (side = +1) or S (side = -1): the elbow's bend. from_split: only the part a half
    marble travels, from where it is born to the port."""
    e = S.PORT_PLANE + extend
    a0 = -90.0 + (S.SP_SPLIT_DEG if from_split else 0.0)
    segs = [] if from_split else [P.Path.line((-e, 0.0), (-C, 0.0))]
    segs += [P.Path.arc((-C, side * C), C, side * a0, 0.0), P.Path.line((0.0, side * C), (0.0, side * e))]
    return P.Path(segs)


def back_path():
    return P.Path([P.Path.line((0.0, -S.PORT_PLANE), (0.0, S.PORT_PLANE))])


def path():
    """What the incoming marble travels: W port -> where it meets the prow."""
    return P.Path([P.Path.line((-S.PORT_PLANE, 0.0), (S.SP_HIT_X, 0.0))])


def t_outline(hw, end, n=30):
    """CCW outline of the T: a band of half width hw around the three centre lines (the two bends and
    the straight run), reaching `end` on the three port axes. Same point count for any hw."""
    r = C - hw
    arc = lambda cy, a0, a1: [(-C + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),      # noqa: E731
                               cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
    return [(-end, -hw)] + arc(-C, 90.0, 0.0) + [(-hw, -end), (hw, -end), (hw, end), (-hw, end)] + arc(C, 0.0, -90.0) + [(-end, hw)]


# ------------------------------------------------------------------ trough
def build_trough(mats, parent):
    wo, wi = S.PORT_CUT_W / 2, S.PORT_W / 2
    zb, zl, e = S.NOTCH_Z, S.LINER_LIP_Z, S.PORT_PLANE
    bm = bmesh.new()
    P.add_prism(bm, t_outline(wo, e), zb, zl)
    liner = P.obj_from_bmesh("TroughLiner", bm, mats["Steel"], parent)
    bm = bmesh.new()
    P.add_prism(bm, t_outline(wi, e + 0.1), zb + S.LINER_T, zl + 0.1)
    P.boolean(liner, P.cutter_from_bmesh(bm))
    # tall cheeks lining the three notches, as deep as the wall
    reach, z0, z1 = S.EL_LEAD, zb + 0.002, S.NOTCH_CHEEK_Z
    bm = bmesh.new()
    for sgn in (-1, 1):
        u0, u1 = sorted((sgn * wi, sgn * wo))
        P.add_box(bm, -e, -e + reach, u0, u1, z0, z1)                               # W
        for sy in (-1, 1):
            y0, y1 = sorted((sy * e, sy * (e - reach)))
            P.add_box(bm, u0, u1, y0, y1, z0, z1)                                   # N, S
    P.boolean(liner, P.cutter_from_bmesh(bm), "UNION")
    P.bevel(liner, 0.0022, 1, 40.0)
    P.finish(liner)

    c, zt = 0.003, S.SLATE_TOP_Z                    # only the edges along the liner are broken: one plane across a port
    bm = bmesh.new()
    P.add_tapered_prism(bm, lambda i: t_outline(wi - i, e), zb + S.LINER_T, zt, c)
    slate = P.obj_from_bmesh("TroughSlate", bm, mats["Slate"], parent)
    P.finish(slate)
    P.flatten_large_faces(slate)
    return liner, slate


def build_rails(mats, parent, step_deg=4.5, segments=20):
    """Three single rails, each capped flush on its two port planes."""
    bm = bmesh.new()
    for pth, off in ((branch(1), G), (branch(-1), -G), (back_path(), -G)):
        rings = []
        for rad, s in P._rail_stations(pth, "cap", "cap", S.RAIL_R, step_deg):
            if rad < 1e-9:
                rings.append([pth.point(s, off, S.RAIL_Z)])
                continue
            x, y, tx, ty = pth.at(s)
            cx, cy = x - ty * off, y + tx * off
            rings.append([(cx - ty * rad * math.cos(a), cy + tx * rad * math.cos(a), S.RAIL_Z + rad * math.sin(a))
                          for a in (2 * math.pi * j / segments for j in range(segments))])
        P.add_loft(bm, rings)
    rails = P.obj_from_bmesh("Rails", bm, mats["CopperRail"], parent)
    P.finish(rails, 30.0, weighted=False)
    return rails


# --------------------------------------------------------------- mechanism
def _arch(inset=0.0, n=14):
    """(x, z) section of the hinge: round over the rail, straight sides down to flat feet on the bed."""
    r, zb = K["r"] - inset, BED - 0.002
    pts = [(K["x"] + r, zb), (K["x"] + r, K["z"])]
    pts += [(K["x"] + r * math.cos(math.radians(180.0 * i / n)), K["z"] + r * math.sin(math.radians(180.0 * i / n))) for i in range(1, n)]
    pts += [(K["x"] - r, K["z"]), (K["x"] - r, zb)]
    return pts


def build_collar(mats, parent):
    """The hinge: three equal thirds along the rail, the same section throughout."""
    hl, c, gap = K["hl"], K["chamfer"], 0.0012
    third = 2 * hl / 3

    def block(y0, y1, cham0, cham1, material):
        rings = []
        if cham0:
            rings.append([(x, y0, z) for x, z in _arch(c)])
            rings.append([(x, y0 + c, z) for x, z in _arch()])
        else:
            rings.append([(x, y0, z) for x, z in _arch()])
        if cham1:
            rings.append([(x, y1 - c, z) for x, z in _arch()])
            rings.append([(x, y1, z) for x, z in _arch(c)])
        else:
            rings.append([(x, y1, z) for x, z in _arch()])
        bm = bmesh.new()
        P.add_solid(bm, lambda t: P.add_loft(t, rings, cap_start=True, cap_end=True))
        ob = P.obj_from_bmesh("_third", bm, mats[material])
        P.bevel(ob, 0.0016, 1, 30.0)
        return ob

    parts = [block(-hl, -third / 2 - gap, True, False, "Steel"),
             block(-third / 2 + gap, third / 2 - gap, False, False, "Gold"),
             block(third / 2 + gap, hl, False, True, "Steel")]
    out = P.join(parts, "Collar")
    out.parent = parent
    P.finish(out, 32.0)
    return out


def _tooth(u):
    """Half width of the blade at u = 0 (the point) .. 1 (the block): an isosceles shark tooth, its
    sides hollow, flaring into the block."""
    return B["hw"] * (0.80 * u + 0.20 * u ** 3.5)


def build_blade(mats, parent):
    """The head: an unchamfered block against the hinge + the blade ground out of it.

    The blade is sharp in two axes. It is ground at one angle on both faces, like a dagger: every
    section is a hexagon with its two side edges at mid height and a land of half width l at +-r.
    The grind is `facet` wide in plan, so where the tooth is wider than that a flat land is left
    (a triangle that opens out to the block), and where it is narrower the two grinds meet in a
    ridge that sinks with the width: seen from the side, top and bottom fall to mid height and meet
    in the same single point as the two sides, at a shallower angle than theirs. The grind runs out
    over `plunge` of the length in front of the block, whose own section is the last one.
    No edge break on the blade: its edges and its point are the point of it."""
    zm, h, F, plunge = B["z"], B["t"] / 2, B["facet"], B["plunge"]
    xt, (xb, xe) = S.SP_TIP_X, B["block"]
    us = [0.0, 0.02, 0.05, 0.10, 0.16, 0.23, 0.31, 0.40, 0.48, 0.54, 0.58, 0.64, 0.70, 0.76, 0.82, 0.88, 0.94, 1.0]
    rings = []
    for u in us:
        w = max(_tooth(u), 0.0004)
        k = min((1.0 - u) / plunge, 1.0)
        f = F * k * k * (3 - 2 * k)
        l = w if u >= 1.0 else max(w - f, 0.0002)
        r = max(h * min(1.0, w / max(f, 1e-9)), 0.0003)
        x = xt + (xb + 0.0032 - xt) * u
        rings.append([(x, -w, zm), (x, -l, zm - r), (x, l, zm - r), (x, w, zm), (x, l, zm + r), (x, -l, zm + r)])
    bm = bmesh.new()
    P.add_solid(bm, lambda tmp: P.add_loft(tmp, rings, cap_start=True, cap_end=True))
    blade = P.obj_from_bmesh("_blade", bm, mats["Steel"])
    blade.data.materials.append(mats["Steel"])
    for poly in blade.data.polygons:
        if abs(poly.normal.z) > 0.985 and abs(abs(poly.center.z - zm) - h) < 1e-4:
            poly.material_index = 1                                  # the land in front of the block: satin, like it

    q, top = BLADE_SCREW, zm + h
    bm = bmesh.new()
    P.add_box(bm, xb, xe, -B["hw"], B["hw"], zm - h, top)
    block = P.obj_from_bmesh("_block", bm, mats["Steel"])
    P.bevel(block, 0.0030, 1, 30.0)                                  # a slight bezel, no chamfer
    bm = bmesh.new()                                                 # seats: the screws sit flush in the block
    for x, y in BLADE_SCREWS:
        P.add_prism(bm, P.circle(q["pocket_r"], 16, x, y), top - q["head_h"] - 0.0006, top + 0.01)
    P.boolean(block, P.cutter_from_bmesh(bm))
    block.data.materials.append(mats["Bore"])
    bore = list(block.data.materials).index(mats["Bore"])
    for poly in block.data.polygons:
        if poly.center.z < top - 1e-4 and any(math.hypot(poly.center.x - x, poly.center.y - y) < q["pocket_r"] + 1e-4 for x, y in BLADE_SCREWS):
            poly.material_index = bore
    seats = [Matrix.Translation((x, y, top - q["head_h"])) for x, y in BLADE_SCREWS]
    screws = P.build_socket_screws(mats, seats, q["head_r"], q["head_h"], name="_bscrews", material="Steel", segments=14)
    out = P.join([blade, block, screws], "Blade")
    out.parent = parent
    P.finish(out, 24.0, weighted=False)
    return out


def _stadium(x0, x1, hw, n=10):
    """CCW rectangle x0..x1 with a semicircular far (+X) end."""
    return [(x0, -hw)] + [(x1 - hw + hw * math.cos(math.radians(a)), hw * math.sin(math.radians(a)))
                          for a in (-90 + 180 * i / (2 * n) for i in range(2 * n + 1))] + [(x0, hw)]


def build_tang(mats, parent):
    """The tongue: wide copper plate + the narrower strip on it (copper, then titanium to its rounded end)."""
    z0 = S.FLOOR_Z - 0.001
    z1 = S.FLOOR_Z + TG["t"]
    z2 = z1 + TG["top_t"]
    bm = bmesh.new()
    P.add_prism(bm, _stadium(TG["x0"], TG["x1"], TG["hw"], 14), z0, z1)
    P.add_prism(bm, P.rect(TG["x0"], TG["split"] - 0.0008, -TG["top_hw"], TG["top_hw"]), z1 - 0.001, z2)
    copper = P.obj_from_bmesh("_copper", bm, mats["ArmorBronze"])
    P.bevel(copper, 0.0022, 1, 30.0)
    bm = bmesh.new()
    P.add_prism(bm, _stadium(TG["split"] + 0.0008, TG["top_x1"], TG["top_hw"], 12), z1 - 0.001, z2)
    ti = P.obj_from_bmesh("_ti", bm, mats["Steel"])
    P.bevel(ti, 0.0022, 1, 30.0)
    out = P.join([copper, ti], "Tang")
    out.parent = parent
    P.finish(out, 32.0)
    return out


def build_spark(mats, parent):
    """Four long points, four short ones, in the object's XZ plane, facing -Y (after the glTF axis swap:
    its own XY plane, facing +Z, which is what a camera-facing quad wants)."""
    long, short, core, n = 0.105, 0.036, 0.0085, 16
    bm = bmesh.new()
    centre = bm.verts.new((0.0, 0.0, 0.0))
    ring = []
    for i in range(n):
        r = core if i % 2 else (long if i % 4 == 0 else short)
        a = 2 * math.pi * i / n
        ring.append(bm.verts.new((r * math.cos(a), 0.0, r * math.sin(a))))
    for i in range(n):
        bm.faces.new((centre, ring[i], ring[(i + 1) % n]))
    spark = P.obj_from_bmesh("Spark", bm, mats["SparkWarm"], parent)
    spark.location = SPARK_AT
    return spark


def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    o["Tray"] = P.build_base_tray(mats, ports=(), cuts=[(t_outline(S.PORT_CUT_W / 2, S.PORT_PLANE + 0.1), S.NOTCH_Z)],
                                  floor_material="CeramicFloor", parent=root)
    o["TroughLiner"], o["TroughSlate"] = build_trough(mats, root)
    o["Rails"] = build_rails(mats, root)
    o["Collar"] = build_collar(mats, root)
    o["Blade"] = build_blade(mats, root)
    o["Tang"] = build_tang(mats, root)
    o["Spark"] = build_spark(mats, root)
    if with_marble:                                                                 # as in the concept: both halves leaving
        r = S.MARBLE_R * S.SP_CHILD
        for side, name in ((1, "Marble"), (-1, "MarbleB")):
            x, y, _, _ = branch(side, from_split=True).at(0.40)
            m = P.build_marble(mats, (x, y, S.SLATE_TOP_Z + r), parent=root, name=name)
            m.scale = (S.SP_CHILD,) * 3
            o[name] = m
    import bpy
    bpy.context.view_layer.update()
    return o


def metadata():
    return dict(path=path().to_json(),
                # Spark is turned, scaled and lit by the runtime and has no rest pose
                posed=["Spark"],
                anchors=dict(branches=[branch(1, True).to_json(), branch(-1, True).to_json()],   # left (N), right (S)
                             childScale=S.SP_CHILD, hit=[S.SP_HIT_X, 0.0], tip=list(SPARK_AT),
                             bendCentreX=-C, bendCentreY=C, innerRailR=C - G, rollZ=S.SP_ROLL_Z))
