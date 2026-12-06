"""Alternator Gate tile (concepts: alternator-gate.jpg = Turn, alternator-gate-straight.jpg = Straight).

A T-junction with a mind of its own: every marble flips it. In at W; out of S (turned 90 degrees) or
straight on out of E, alternately. N is closed and holds the gear train.

    AlternatorGate
      Tray           ceramic shell, pale ice-blue basins; the turntable pocket and one round well per
                     gear are sunk in it
      TroughLiner    brushed steel channel lining the whole T, cheeks in the three notches
      TroughSlate    dark slate bed, one slab, a round hole for the turntable
      Rails          four single copper rails: the elbow between input and side exit (W -> S), the elbow
                     between side exit and straight exit (S -> E), and the two far rails (W, E), which
                     stop either side of the turntable
      RailCaps       the dark caps on those two rail ends
      TurntableBed   dark floor of the pocket
      Turntable      MOVER, origin on its axis (spec.AG_PIVOT). A dark gunmetal deck flush with the bed,
                     rimmed with bronze-brass spur-gear teeth, carrying the thick brass cam (no
                     pin, no dot: a plain slab). The cam is the user's schematic: a straight edge through the pivot, a concave
                     guide face (a circle about the inner corner of the junction) and a convex back (a
                     circle about the pivot). At rest (Turn) it leads marbles out of S; turned 180
                     degrees (Straight) its straight edge is the far side of the lane
      GearIdler      MOVER } brass spur gears, each with its origin on its own axis, all of one module
      GearDriven     MOVER } and at one level, so they really mesh: turntable 56 teeth -> idler 24 ->
      GearPinion     MOVER } driven 32 (spoked) -> pinion 12
      Bridge         the watchmaker's bridge: a brushed-steel strap over the driven gear and the pinion
                     on two posts, the three axle pins, dark fasteners
      LEDTurn        } capsule tell-tales sunk in the bed near the two outputs (materials LEDTurnGlow /
      LEDStraight    } LEDStraightGlow: the runtime lights the one the next marble will leave by)
      LEDBezels      their dark bezels
"""
import math

import bmesh
from mathutils import Matrix

import materials as M
import parts as P
import spec as S

MOVERS = ["Turntable", "GearIdler", "GearDriven", "GearPinion"]
TILE = dict(
    name="alternator_gate", root="AlternatorGate", title="Alternator Gate", kind="gate",
    ports=("W", "E", "S"),                  # in, straight on, turned
    ao_size=2048,
    no_ao={"LEDTurn", "LEDStraight"}, lathe_uv=set(),
    movers=set(MOVERS),
    # a mover's own occlusion turns with it; what it shades at rest must not be baked into its neighbours
    bake_hidden=set(MOVERS), no_cull=set(MOVERS),
    warm_parts={"Rails", "Turntable", "GearIdler", "GearDriven", "GearPinion"},
    uv_density={"Tray": 0.75, "TroughSlate": 1.0, "TroughLiner": 1.1, "Rails": 1.4, "Turntable": 1.5, "GearIdler": 1.4,
                "GearDriven": 1.4, "GearPinion": 1.5, "Bridge": 1.5, "RailCaps": 1.3, "LEDBezels": 1.2, "TurntableBed": 0.6},
    casters=["Tray", "Rails", "TroughLiner", "Turntable", "GearIdler", "GearDriven", "GearPinion", "Bridge", "RailCaps"],
    # every brass part of this tile is a wheel on its own axle (each one a node whose origin is its axis):
    # here the kit's brass is lathe-turned, and the softbox draws a bow-tie sheen that turns with the gear
    kit={"Brass": dict(spin=0.55)},
)

G = S.RAIL_GAUGE / 2
W = S.AG_WALL
PX, PY = S.AG_PIVOT
WO, WI = S.PORT_CUT_W / 2, S.PORT_W / 2
E = S.PORT_PLANE
BED = S.SLATE_TOP_Z
GZ0, GZ1, GZ2 = S.AG_GEAR_Z
GEARS = ("idler", "driven", "pinion")


# ------------------------------------------------------------------ the track
def turn_path():
    """W -> S. The marble leaves the rails at the junction and rolls across the bed and the deck,
    swinging wide of the inner corner: it runs along the cam's concave face."""
    a = S.AG_PATH_R
    return P.Path([P.Path.line((-E, 0.0), (-a, 0.0)), P.Path.arc((-a, -a), a, 90.0, 0.0), P.Path.line((0.0, -a), (0.0, -E))])


def straight_path():
    return P.through_path()


def path():
    return turn_path()


def rail_paths():
    """Centre lines of the four rails."""
    b = S.AG_RAIL_BEND
    return [P.Path([P.Path.line((-E, G), (-S.AG_RAIL_END, G))]),
            P.Path([P.Path.line((S.AG_RAIL_END, G), (E, G))]),
            P.Path([P.Path.line((-E, -G), (-G - b, -G)), P.Path.arc((-G - b, -G - b), b, 90.0, 0.0), P.Path.line((-G, -G - b), (-G, -E))]),
            P.Path([P.Path.line((G, -E), (G, -G - b)), P.Path.arc((G + b, -G - b), b, 180.0, 90.0), P.Path.line((G + b, -G), (E, -G))])]


def t_outline(hw, end):
    """CCW outline of the T (W - E run + the S arm) at half width hw, its two inner corners chamfered.
    Same point count for any hw; the chamfers stay parallel as hw changes."""
    c = S.AG_CORNER_CHAMFER + (2.0 - math.sqrt(2.0)) * (WO - hw)
    return [(-end, -hw), (-hw - c, -hw), (-hw, -hw - c), (-hw, -end), (hw, -end), (hw, -hw - c), (hw + c, -hw), (end, -hw), (end, hw), (-end, hw)]


def _disc(bm, r, z0, z1, cx=0.0, cy=0.0, n=72):
    P.add_solid(bm, lambda t: P.add_prism(t, P.circle(r, n, cx, cy), z0, z1))


def build_trough(mats, parent):
    zb, zl = S.NOTCH_Z, S.LINER_LIP_Z
    bm = bmesh.new()
    P.add_prism(bm, t_outline(WO, E), zb, zl)
    liner = P.obj_from_bmesh("TroughLiner", bm, mats["Steel"], parent)
    bm = bmesh.new()
    P.add_prism(bm, t_outline(WI, E + 0.1), zb + S.LINER_T, zl + 0.1)
    P.boolean(liner, P.cutter_from_bmesh(bm))
    reach, z0, z1 = S.EL_LEAD, zb + 0.002, S.NOTCH_CHEEK_Z                 # tall cheeks lining the three notches
    bm = bmesh.new()
    for sgn in (-1, 1):
        u0, u1 = sorted((sgn * WI, sgn * WO))
        for sx in (-1, 1):
            x0, x1 = sorted((sx * E, sx * (E - reach)))
            P.add_box(bm, x0, x1, u0, u1, z0, z1)                           # W, E
        P.add_box(bm, u0, u1, -E, -E + reach, z0, z1)                       # S
    P.boolean(liner, P.cutter_from_bmesh(bm), "UNION")
    bm = bmesh.new()                                                        # the turntable pocket takes a bite out of the far wall
    _disc(bm, S.AG_POCKET_R, zb + S.LINER_T, zl + 0.1, PX, PY)
    P.boolean(liner, P.cutter_from_bmesh(bm))
    P.bevel(liner, 0.0022, 1, 40.0)
    P.finish(liner)

    c, zt = 0.003, BED
    bm = bmesh.new()
    P.add_tapered_prism(bm, lambda i: t_outline(WI - i, E), zb + S.LINER_T, zt, c)
    slate = P.obj_from_bmesh("TroughSlate", bm, mats["Slate"], parent)
    bm = bmesh.new()
    _disc(bm, S.AG_POCKET_R, zb, zt + 0.1, PX, PY)
    P.boolean(slate, P.cutter_from_bmesh(bm))
    P.finish(slate)
    P.flatten_large_faces(slate)

    bm = bmesh.new()
    _disc(bm, S.AG_POCKET_R - 0.0006, zb + 0.0005, GZ0 - 0.004, PX, PY)
    bed = P.obj_from_bmesh("TurntableBed", bm, mats["Bore"], parent)
    P.finish(bed, 30.0, weighted=False)
    return liner, slate, bed


def build_rails(mats, parent, step_deg=5.0, segments=20):
    bm = bmesh.new()
    for pth in rail_paths():
        rings = []
        for rad, s in P._rail_stations(pth, "cap", "cap", S.RAIL_R, step_deg):
            if rad < 1e-9:
                rings.append([pth.point(s, 0.0, S.RAIL_Z)])
                continue
            x, y, tx, ty = pth.at(s)
            rings.append([(x - ty * rad * math.cos(a), y + tx * rad * math.cos(a), S.RAIL_Z + rad * math.sin(a))
                          for a in (2 * math.pi * j / segments for j in range(segments))])
        P.add_loft(bm, rings)
    rails = P.obj_from_bmesh("Rails", bm, mats["CopperRail"], parent)
    P.finish(rails, 30.0, weighted=False)

    # the dark caps on the two free ends
    rc, ln = S.RAIL_R + 0.0030, 0.019
    bm = bmesh.new()
    for sx in (-1, 1):
        m = Matrix.Translation((sx * (S.AG_RAIL_END - 0.0022), G, S.RAIL_Z)) @ Matrix.Rotation(sx * math.pi / 2, 4, "Y")
        P.add_solid(bm, lambda t, m=m: P.add_lathe(t, [(0.0, 0.0018), (rc - 0.0075, 0.0018), (rc - 0.0075, 0.0), (rc - 0.003, 0.0), (rc, 0.003),
                                                       (rc, ln - 0.002), (rc - 0.002, ln), (S.RAIL_R - 0.002, ln)], 24, matrix=m))
    caps = P.obj_from_bmesh("RailCaps", bm, mats["Heatsink"], parent)
    P.finish(caps, 30.0, weighted=False)
    return rails, caps


# ------------------------------------------------------------------- the gears
def tip_r(name):
    return S.ag_tip_r(name)


def horn_cuts(chord=0.036):
    """Where two wells run into each other they leave two pointed ceramic horns, too thin at the tip to
    take the tray's edge bevel. Each is cut back to a flat `chord` wide: a triangle from that flat to
    the middle of the opening. The one horn that is the end of the land between the idler and the
    channel is cut square instead."""
    wells = [(S.AG_PIVOT, S.AG_POCKET_R)] + [(S.AG_GEARS[n], tip_r(n) + S.AG_WELL) for n in GEARS]
    out = []
    for i, ((ca, ra), (cb, rb)) in enumerate(zip(wells, wells[1:])):
        d = math.hypot(cb[0] - ca[0], cb[1] - ca[1])
        al = math.atan2(cb[1] - ca[1], cb[0] - ca[0])
        ga = math.acos((d * d + ra * ra - rb * rb) / (2 * d * ra))
        gb = math.acos((d * d + rb * rb - ra * ra) / (2 * d * rb))
        mid = (ca[0] + ra * math.cos(ga) * math.cos(al), ca[1] + ra * math.cos(ga) * math.sin(al))
        for side in (1, -1):
            if i == 0 and side == -1:
                continue
            t = 0.0
            while True:
                t += 0.0005
                a, b = al + side * (ga + t / ra), al + math.pi - side * (gb + t / rb)
                pa = (ca[0] + (ra - 0.002) * math.cos(a), ca[1] + (ra - 0.002) * math.sin(a))      # (a hair inside either well)
                pb = (cb[0] + (rb - 0.002) * math.cos(b), cb[1] + (rb - 0.002) * math.sin(b))
                if math.hypot(pa[0] - pb[0], pa[1] - pb[1]) >= chord:
                    break
            tri = [pa, pb, mid]
            area = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(tri, tri[1:] + tri[:1]))
            out.append(tri if area > 0 else tri[::-1])                      # CCW, as add_prism wants it
    out.append(P.rect(0.100, 0.150, WO - 0.008, 0.190))
    return out


def gear_polar(n, phase):
    """(r, angle) outline of a spur gear, 4 points per tooth, CCW. A tooth is centred on `phase`."""
    m = S.AG_MODULE
    ra, rr, tau = m * n / 2 + m, m * n / 2 - 1.25 * m, 2 * math.pi / n
    out = []
    for k in range(n):
        c = phase + k * tau
        out += [(rr, c - 0.32 * tau), (ra, c - 0.15 * tau), (ra, c + 0.15 * tau), (rr, c + 0.32 * tau)]
    return out


EDGE = 0.0014               # the machined edge break on the upper face of every gear: what catches the softboxes


def inset_outline(pts, d):
    """A CCW outline moved inward by d (mitred, the mitre capped at 2.2 d): the upper edge of a chamfer."""
    out, n = [], len(pts)
    for i, (x, y) in enumerate(pts):
        (ax, ay), (bx, by) = pts[i - 1], pts[(i + 1) % n]
        e1, e2 = (x - ax, y - ay), (bx - x, by - y)
        l1, l2 = math.hypot(*e1), math.hypot(*e2)
        n1, n2 = (-e1[1] / l1, e1[0] / l1), (-e2[1] / l2, e2[0] / l2)       # inward normals of the two edges
        mx, my = n1[0] + n2[0], n1[1] + n2[1]
        ml = math.hypot(mx, my) or 1.0
        k = d / max(ml / 2.0 * ml, ml / 2.2)                                # d / cos(half angle), capped
        out.append((x + mx * k, y + my * k))
    return out


def add_gear_ring(bm, n, phase, z0, z1, r_in, bore_edge=True):
    """The toothed rim: teeth outside, a plain bore of radius r_in inside. The upper edges are broken by a
    chamfer of EDGE (round the teeth and, with bore_edge, round the bore): seen from above the outline is
    the very same, but every tooth now turns a facet to the softboxes."""
    pol = gear_polar(n, phase)
    outer = [(r * math.cos(a), r * math.sin(a)) for r, a in pol]
    inner = [(r_in * math.cos(a), r_in * math.sin(a)) for _, a in pol]
    top = inset_outline(outer, EDGE)
    rings = [[(x, y, z0) for x, y in outer], [(x, y, z1 - EDGE) for x, y in outer], [(x, y, z1) for x, y in top]]
    if bore_edge:
        k = (r_in + EDGE) / r_in
        rings += [[(x * k, y * k, z1) for x, y in inner], [(x, y, z1 - EDGE) for x, y in inner]]
    else:
        rings += [[(x, y, z1) for x, y in inner]]
    rings += [[(x, y, z0) for x, y in inner], [(x, y, z0) for x, y in outer]]

    def make(t):
        P.add_loft(t, rings)
        bmesh.ops.remove_doubles(t, verts=t.verts[:], dist=1e-7)
    P.add_solid(bm, make)
    return inner


def mesh_phase(n_a, phase_a, n_b, direction):
    """Phase of gear b so that it meshes with gear a, b lying in `direction` (radians) from a."""
    ta, tb = 2 * math.pi / n_a, 2 * math.pi / n_b
    frac = ((direction - phase_a) / ta) % 1.0
    return direction + math.pi - tb * ((0.5 - frac) % 1.0)


def phases():
    """Rest phase of every gear: each one meshes with the one that drives it."""
    T = S.AG_TEETH
    ph = dict(turntable=0.0)
    prev, at = "turntable", S.AG_PIVOT
    for name in GEARS:
        c = S.AG_GEARS[name]
        ph[name] = mesh_phase(T[prev], ph[prev], T[name], math.atan2(c[1] - at[1], c[0] - at[0]))
        prev, at = name, c
    return ph


def build_gear(mats, parent, name, obj_name, spokes, hub_r):
    n = S.AG_TEETH[name]
    m = S.AG_MODULE
    rr = m * n / 2 - 1.25 * m
    bm = bmesh.new()
    if spokes:
        r_in = rr - 0.0080
        add_gear_ring(bm, n, phases()[name], GZ0, GZ2, r_in)
        for i in range(spokes):
            rot = Matrix.Rotation(2 * math.pi * (i + 0.5) / spokes, 4, "Z")
            P.add_solid(bm, lambda t, rot=rot: P.add_prism(t, P.rect(hub_r - 0.003, r_in + 0.003, -0.0062, 0.0062), GZ0 + 0.007, GZ2 - 0.008, rot))
    else:                                                               # the pinion: solid
        pol = gear_polar(n, phases()[name])
        out = [(r * math.cos(a), r * math.sin(a)) for r, a in pol]
        P.add_solid(bm, lambda t: P.add_loft(t, [[(x, y, GZ0) for x, y in out], [(x, y, GZ2 - EDGE) for x, y in out],
                                                 [(x, y, GZ2) for x, y in inset_outline(out, EDGE)]], cap_start=True, cap_end=True))
    c = 0.002
    P.add_solid(bm, lambda t: P.add_lathe(t, [(hub_r, GZ0), (hub_r, GZ2 + 0.002 - c), (hub_r - c, GZ2 + 0.002), (0.0, GZ2 + 0.002)], 28))
    gear = P.obj_from_bmesh(obj_name, bm, mats["Brass"], parent)
    gear.location = (S.AG_GEARS[name][0], S.AG_GEARS[name][1], 0.0)
    P.finish(gear, 30.0, weighted=False)
    return gear


# --------------------------------------------------------------- the turntable
def _cc(c1, r1, c2, r2):
    """Where two circles cross: the crossing to the right of c1 -> c2."""
    dx, dy = c2[0] - c1[0], c2[1] - c1[1]
    d = math.hypot(dx, dy)
    a = (d * d + r1 * r1 - r2 * r2) / (2 * d)
    h = math.sqrt(r1 * r1 - a * a)
    return (c1[0] + (a * dx + h * dy) / d, c1[1] + (a * dy - h * dx) / d)


def cam_outline(inset=0.0, n=40):
    """CCW outline of the cam in the Turn state, in tile space (see spec, AG_*): the concave guide face
    from the feather round to the tip, the convex back from the tip up to the far wall, the straight edge
    back along the far wall, through the pivot."""
    cx, cy = S.AG_CORNER
    rg, rb, yw = S.AG_GUIDE_R + inset, S.AG_CAM_R - inset, W - inset
    tip = _cc(S.AG_CORNER, rg, S.AG_PIVOT, rb)
    b0 = math.acos((S.AG_GUIDE_R - inset - S.AG_CAM["feather"]) / rg)       # the feather: cut where it gets too thin to be metal
    b1 = math.atan2(tip[0] - cx, tip[1] - cy)
    pts = [(cx + rg * math.sin(b0 + (b1 - b0) * i / n), cy + rg * math.cos(b0 + (b1 - b0) * i / n)) for i in range(n + 1)]
    a0, a1 = math.atan2(tip[1] - PY, tip[0] - PX), math.asin((yw - PY) / rb)
    k = max(8, n // 2)
    pts += [(PX + rb * math.cos(a0 + (a1 - a0) * i / k), PY + rb * math.sin(a0 + (a1 - a0) * i / k)) for i in range(1, k + 1)]
    pts.append((pts[0][0], yw))
    return pts


def build_turntable(mats, parent):
    T = S.AG_TEETH["turntable"]
    q = S.AG_CAM
    local = lambda pts: [(x - PX, y - PY) for x, y in pts]                  # noqa: E731
    r_in = S.AG_MODULE * T / 2 - 1.25 * S.AG_MODULE - 0.0075

    bm = bmesh.new()
    inner = add_gear_ring(bm, T, phases()["turntable"], GZ0, GZ1, r_in, bore_edge=False)      # (the deck lies flush in its bore)
    ring = P.obj_from_bmesh("_ring", bm, mats["Brass"])
    bm = bmesh.new()                                                        # the deck: flush with the teeth and with the bed
    P.add_solid(bm, lambda t: P.add_prism(t, inner, GZ0, GZ1))
    deck = P.obj_from_bmesh("_deck", bm, mats["Gunmetal"])

    bm = bmesh.new()                                                        # the cam: a thick plate ...
    P.add_solid(bm, lambda t: P.add_prism(t, local(cam_outline()), q["z0"], q["z1"]))
    plate = P.obj_from_bmesh("_plate", bm, mats["Brass"])
    P.bevel(plate, q["bevel"], 1, 30.0)
    bm = bmesh.new()                                                        # ... on a foot that stays on the deck
    P.add_solid(bm, lambda t: P.add_prism(t, local(cam_outline(0.0045)), GZ1 - 0.0005, q["z0"] + 0.003))
    foot = P.obj_from_bmesh("_foot", bm, mats["Brass"])
    bm = bmesh.new()
    _disc(bm, q["hub_r"], GZ1 - 0.01, q["z0"] + 0.01)
    P.boolean(foot, P.cutter_from_bmesh(bm), "INTERSECT")

    table = P.join([ring, deck, plate, foot], "Turntable")
    table.parent = parent
    table.location = (PX, PY, 0.0)
    P.finish(table, 30.0, weighted=False)
    return table


# ------------------------------------------------------------------ the bridge
def build_bridge(mats, parent):
    q = S.AG_STRAP
    nodes = [S.AG_POSTS[0], S.AG_GEARS["pinion"], S.AG_GEARS["driven"], S.AG_POSTS[1]]
    z0, z1 = q["z0"], q["z1"]

    def link(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dy)
        nx, ny = -dy / ln * q["hw"], dx / ln * q["hw"]
        return [(a[0] - nx, a[1] - ny), (b[0] - nx, b[1] - ny), (b[0] + nx, b[1] + ny), (a[0] + nx, a[1] + ny)]

    bm = bmesh.new()
    _disc(bm, q["boss"], z0, z1, nodes[0][0], nodes[0][1], 28)
    strap = P.obj_from_bmesh("_strap", bm, mats["Steel"])
    solids = [("disc", n) for n in nodes[1:]] + [("link", (a, b)) for a, b in zip(nodes, nodes[1:])]
    for kind, arg in solids:                                                # one solid per boolean
        bm = bmesh.new()
        if kind == "disc":
            _disc(bm, q["boss"], z0, z1, arg[0], arg[1], 28)
        else:
            P.add_solid(bm, lambda t, arg=arg: P.add_prism(t, link(*arg), z0, z1))
        P.boolean(strap, P.cutter_from_bmesh(bm), "UNION")
    P.bevel(strap, 0.0022, 1, 40.0)

    bm = bmesh.new()
    for x, y in S.AG_POSTS:                                                 # the two posts, each on a foot
        m = Matrix.Translation((x, y, 0.0))
        P.add_solid(bm, lambda t, m=m: P.add_lathe(t, [(0.0165, S.FLOOR_Z - 0.002), (0.0165, S.FLOOR_Z + 0.0035), (0.0145, S.FLOOR_Z + 0.0055),
                                                       (0.0115, S.FLOOR_Z + 0.0055), (0.0115, z0 + 0.001), (0.0, z0 + 0.001)], 24, matrix=m))
    for name in ("driven", "pinion"):                                       # axle pins up into the strap
        _disc(bm, 0.0070, S.NOTCH_Z + 0.0005, z0 + 0.001, *S.AG_GEARS[name], 16)
    x, y = S.AG_GEARS["idler"]                                              # the idler turns on a capped stud of its own
    m = Matrix.Translation((x, y, 0.0))
    top = GZ2 + 0.0095
    P.add_solid(bm, lambda t: P.add_lathe(t, [(0.0070, S.NOTCH_Z + 0.0005), (0.0070, GZ2 + 0.0025), (0.0125, GZ2 + 0.0025), (0.0125, top - 0.002),
                                              (0.0105, top), (0.0, top)], 24, matrix=m))
    posts = P.obj_from_bmesh("_posts", bm, mats["Steel"])
    seats = [Matrix.Translation((nx, ny, z1)) for nx, ny in nodes] + [Matrix.Translation((x, y, top))]
    screws = P.build_socket_screws(mats, seats, 0.0082, 0.0034, name="_screws", material="Gunmetal", segments=14)
    bridge = P.join([strap, posts, screws], "Bridge")
    bridge.parent = parent
    P.finish(bridge, 32.0)
    return bridge


# -------------------------------------------------------------------- the LEDs
def build_leds(mats, parent):
    """Two pill tell-tales in the bed (the kit's parts.build_led), each in a dark bezel."""
    q = S.AG_LED
    out = {}
    bm_b = bmesh.new()
    for key, name, along_x in (("turn", "LEDTurn", False), ("straight", "LEDStraight", True)):
        cx, cy = q[key]
        P.add_solid(bm_b, lambda t: P.add_prism(t, P.capsule(cx, cy, q["hl"] + 0.0048, q["hw"] + 0.0048, along_x), BED - 0.002, BED + 0.0009))
        out[name] = P.build_led(mats, name, name + "Glow", P.capsule(cx, cy, q["hl"], q["hw"], along_x), BED - 0.002, BED + 0.0019,
                                parent=parent, solid=True)
    out["LEDBezels"] = P.obj_from_bmesh("LEDBezels", bm_b, mats["Bore"], parent)
    P.finish(out["LEDBezels"], 30.0, weighted=False)
    return out


def build(mats=None, procedural=True, with_marble=False, state="turn"):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    cuts = [(t_outline(WO, E + 0.1), S.NOTCH_Z), (P.circle(S.AG_POCKET_R, 72, PX, PY), S.NOTCH_Z)]
    cuts += [(P.circle(tip_r(n) + S.AG_WELL, 56, *S.AG_GEARS[n]), S.NOTCH_Z) for n in GEARS]
    cuts += [(poly, S.NOTCH_Z) for poly in horn_cuts()]
    tray = P.build_base_tray(mats, ports=(), cuts=cuts, floor_material="CeramicFloorBlue", parent=root)
    blue = list(tray.data.materials).index(mats["CeramicFloorBlue"])
    for poly in tray.data.polygons:                                         # the gear wells have the basin's glaze on their floors
        if poly.normal.z > 0.99 and abs(poly.center.z - S.NOTCH_Z) < 1e-4:
            vs = [tray.data.vertices[i].co for i in poly.vertices]
            if any(all(math.hypot(v.x - S.AG_GEARS[n][0], v.y - S.AG_GEARS[n][1]) < tip_r(n) + S.AG_WELL + 1e-4 for v in vs) for n in GEARS):
                poly.material_index = blue
    o["Tray"] = tray
    o["TroughLiner"], o["TroughSlate"], o["TurntableBed"] = build_trough(mats, root)
    o["Rails"], o["RailCaps"] = build_rails(mats, root)
    o["Turntable"] = build_turntable(mats, root)
    o["GearIdler"] = build_gear(mats, root, "idler", "GearIdler", 5, 0.0175)
    o["GearDriven"] = build_gear(mats, root, "driven", "GearDriven", 6, 0.0200)
    o["GearPinion"] = build_gear(mats, root, "pinion", "GearPinion", 0, 0.0125)
    o["Bridge"] = build_bridge(mats, root)
    o.update(build_leds(mats, root))
    if state == "straight":                                                 # previews only: the exported rest pose is Turn
        for ob, ratio in ((o["Turntable"], 1.0),) + tuple((o[g["name"]], g["ratio"]) for g in gear_table()[1:]):
            ob.rotation_euler = (0.0, 0.0, math.pi * ratio)
    if with_marble:
        pth = turn_path() if state == "turn" else straight_path()
        x, y, _, _ = pth.at((E - S.AG_PATH_R + S.AG_PATH_R * math.pi / 4) if state == "turn" else 0.56)
        o["Marble"] = P.build_marble(mats, (x, y, BED + S.MARBLE_R), parent=root)
    import bpy
    bpy.context.view_layer.update()
    return o


def gear_table():
    """What turns, about where, and how much per radian of the turntable (a mesh reverses the sense)."""
    T = S.AG_TEETH
    out = [dict(name="Turntable", teeth=T["turntable"], ratio=1.0, origin=list(S.AG_PIVOT))]
    sign = 1.0
    for name, obj in zip(GEARS, ("GearIdler", "GearDriven", "GearPinion")):
        sign = -sign
        out.append(dict(name=obj, teeth=T[name], ratio=sign * T["turntable"] / T[name], origin=list(S.AG_GEARS[name])))
    return out


def _clear(pth):
    """Arc lengths at which a (boosted) marble enters and leaves the circle the cam swings through."""
    reach = S.AG_CAM_R + S.MARBLE_R * S.MARBLE_BOOST + 0.010
    inside = [i * pth.length / 2000 for i in range(2001)
              if math.hypot(pth.at(i * pth.length / 2000)[0] - PX, pth.at(i * pth.length / 2000)[1] - PY) < reach]
    return [inside[0], inside[-1]]


def metadata():
    rails = [[list(pth.point(s)[:2]) for s in pth.stations(step_deg=7.5)] for pth in rail_paths()]
    return dict(path=turn_path().to_json(),
                posed=list(MOVERS),                                         # the runtime poses all of them from the gate angle
                anchors=dict(straight=straight_path().to_json(), pivot=list(S.AG_PIVOT), swingRadius=S.AG_CAM_R,
                             switchAngle=math.pi, switchSeconds=S.AG_SWITCH, gears=gear_table(),
                             swing=dict(turn=_clear(turn_path()), straight=_clear(straight_path())),
                             rails=rails, railR=S.RAIL_R, railZ=S.RAIL_Z, bedZ=BED,
                             leds=dict(turn=[S.AG_LED["turn"][0], S.AG_LED["turn"][1], BED + 0.002],
                                       straight=[S.AG_LED["straight"][0], S.AG_LED["straight"][1], BED + 0.002]),
                             guide=dict(corner=list(S.AG_CORNER), radius=S.AG_GUIDE_R, sweepDeg=S.AG_GUIDE_SWEEP),
                             # the cam as built, in the Turn state (the smoke test rolls every marble past it)
                             cam=dict(outline=[list(p) for p in cam_outline()], z0=S.AG_CAM["z0"], z1=S.AG_CAM["z1"])))
