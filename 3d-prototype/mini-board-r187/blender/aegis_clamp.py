"""Aegis Clamp tile (concept: aegis-clamp.jpg): a receiver that grips the marble and raises a shield.

Input port W, the very port of the Rail Cannon; the funnel and the cup the marble lands in are the
cannon's too, number for number (rail_cannon.bowl_z / cup_profile). The E border of the tray is cut down
to a low sill where the foot of the front wall goes through it.

    AegisClamp
      Tray          ceramic shell, pale ice-blue floor inlay; input port W, E border cut down to a sill
                    under the wall's foot (the border stays in front of the outer half of each pillar)
      TroughLiner   brushed steel U-channel from the W port, cut through the collar into the funnel
      TroughSlate   dark slate bed; it ends on the arc where the funnel dips below it
      Rails         copper entry rails: machined cap on the port plane, welded onto the cup's flange
      Collar        anodised cobalt ring around the receiver: vertical wall, chamfer, broad flat top
                    (the two hinge pins stand on it)
      Bowl          brushed steel land + funnel
      Cup           brass contact ring + the satin dish the marble drops into
      ClampPins     two brass studs standing on the collar's rim, close to the front wall: the arms' pivots
      ClampLeft     }  the ARMS: flat curved cobalt plates lying on the rim and following its curve. The
      ClampRight    }  stud is at the very end of the arm, which is rounded about it (no tail); the other
                       end carries the two lugs of the head's hinge. Origin on the stud: they turn about
                       the vertical axis. Left / right as seen in the hero view: ClampLeft is the -Y arm
      HeadLeft      }  the HEADS: hammer heads hinged on the upper side of the arms (the hinge is the
      HeadRight     }  studs' brass), their faces dipping into the bowl beside the orb, faced with thick
                       charcoal rubber cut in horizontal sawteeth. Origin on the hinge axis (along the track): they lift about it to clear
                       the rim before the arm swings out. Arms and heads are modelled CLOSED;
                       anchors.clamps gives each pair's pivots and signed angles
      Bumper        the front wall, in the collar's blue anodised metal, in two thicknesses. Thin: two
                       pillars and a low bridge, as far as midway through the front border, ending where
                       the side borders start; the pillars' inner faces are flat all but to the top.
                       Thick: the foot (LED bar, rubber pads, kick strip), which takes the border's front
                       edge, but only as far as mid pillar. A bevel joins the two. A steel slab is let
                       into each pillar from its outer side (a blue U around it: the whole outer side is
                       steel), a low steel table lies between the pillars, and four big recessed socket
                       screws hold it: one in each thin pillar, one in each end of the thick foot
      ShieldLED     the LED bar in the front, under the table + the emitter strip the barrier stands on
                       (emissive, material ShieldLED)
      ShieldPane    the plasma barrier between the pillars, lower than them, its sides and base inside the
                       wall (alpha-blended, material ShieldGlass): glass
                       with blue light in it when it is on, not there at all when it is off (it does not
                       retract: the runtime fizzles it in and out). Origin at the middle of its base
"""
import math

import bmesh
import bpy
from mathutils import Matrix

import materials as M
import parts as P
import rail_cannon as RC
import spec as S

TILE = dict(
    name="aegis_clamp", root="AegisClamp", kind="sink", title="Aegis Clamp",
    ports=("W",),                           # one input
    ao_size=2048,
    no_ao={"ShieldLED", "ShieldPane"}, lathe_uv={"Cup"},
    movers={"ClampLeft", "ClampRight", "HeadLeft", "HeadRight", "ShieldPane"},
    # never baked into the occlusion of the other parts: the arms swing, the barrier is light
    bake_hidden={"ClampLeft", "ClampRight", "HeadLeft", "HeadRight", "ShieldPane"},
    warm_parts={"Rails", "Cup", "ClampPins"},
    uv_density={"Tray": 0.75, "TroughSlate": 1.1, "TroughLiner": 1.1, "Rails": 1.4, "Collar": 1.3, "Bowl": 1.3,
                "Cup": 1.6, "ClampPins": 1.5, "ClampLeft": 1.4, "ClampRight": 1.4, "HeadLeft": 1.5, "HeadRight": 1.5,
                "Bumper": 1.25},
    casters=["Tray", "Rails", "TroughLiner", "Collar", "Bowl", "Cup", "ClampLeft", "ClampRight", "HeadLeft", "HeadRight",
             "ClampPins", "Bumper"],
)

IN_PORT = "W"
SEG = 96
CX = S.AC_CX          # Collar, Bowl and Cup are modelled around their own axis and placed at (CX, 0, 0)
PY = S.AC_PYLON
ARM, HINGE, HEAD, PAD = S.AC_ARM, S.AC_HINGE, S.AC_HEAD, S.AC_PAD
ARM_TOP = ARM["z0"] + ARM["t"]
LUG = dict(x0=0.0455, x1=0.0645)                                      # the arm's two hinge lugs (|x| from the hinge centre)
WALL = dict(x0=S.AC_BUMPER_X0, x1=S.AC_BUMPER_X1, zb=S.AC_SILL_Z - 0.002, deck=S.AC_DECK_Z, hy=S.AC_WALL_HY, foot=S.AC_FOOT_HY, lip=0.005)
LED_BAR = dict(hy=0.200, z0=S.AC_DECK_Z - 0.033, z1=S.AC_DECK_Z - 0.017, depth=0.006)   # in the front of the foot, under the table
RECESS = dict(hy=0.205, z0=0.060, z1=0.128, depth=0.007)            # shallow panel in the foot
PADS = dict(y=0.2460, hw=0.0235, z0=0.054, z1=0.172, out=S.PORT_PLANE - 0.0005)   # rubber pads on the front
BOLT = dict(pocket_r=0.0285, depth=0.0090, head_r=0.0222, head_h=0.0072, sink=0.0034)
PIN = dict(washer_r=0.0270, dome_r=0.0205)
HINGE_PIN = dict(r=0.0095, cap_r=0.0128, cap=0.0065)                # the head's hinge: a brass pin through the lugs


def stud(sy=1):
    a = math.radians(ARM["stud_deg"])
    return (CX + ARM["stud_r"] * math.cos(a), sy * ARM["stud_r"] * math.sin(a))


def path():
    """W port -> the end of the entry rails, on the cup's flange (the marble then drops into the dish)."""
    return P.Path([P.Path.line((-S.PORT_PLANE, 0.0), (CX - S.AC_RAIL_STOP, 0.0))])


# ---------------------------------------------------------------- receiver
def build_collar(mats, parent):
    zb, top = S.FLOOR_Z - 0.020, S.AC_COLLAR_TOP_Z
    ro, ri, c = S.AC_COLLAR_R_OUT, S.AC_COLLAR_R_IN, S.AC_COLLAR_CHAMFER
    prof = [(ro, zb), (ro, top - c - 0.0014), (ro - 0.0010, top - c - 0.0002),        # vertical wall, soft break
            (ro - c + 0.0002, top - 0.0010), (ro - c - 0.0014, top),                  # pronounced chamfer
            (ri + 0.0030, top), (ri, top - 0.0030),                                   # broad flat top, inner break
            (ri, zb)]
    bm = bmesh.new()
    P.add_lathe(bm, prof, SEG, close=True)
    collar = P.obj_from_bmesh("Collar", bm, mats["AnodBlue"], parent)
    bm = bmesh.new()
    P.add_box(bm, -0.6, 0.0, -S.PORT_CUT_W / 2, S.PORT_CUT_W / 2, 0.0, 0.3)           # entry trough (the only cut)
    P.boolean(collar, P.cutter_from_bmesh(bm))
    P.finish(collar, 12.0, weighted=False)
    collar.location = (CX, 0.0, 0.0)
    return collar


def build_bowl(mats, parent):
    """The cannon's funnel, without its LED boss: flat land inside the collar, then the bowl."""
    top, rc = S.AC_LAND_Z, RC.bed_radius()
    r0, z0, r1, z1 = RC._R0, RC._Z0, RC._R1, RC._Z1
    ro = S.AC_COLLAR_R_IN - 0.0015                                  # hairline groove against the collar
    radii = sorted({round(r0 + (r1 - r0) * i / 12, 6) for i in range(1, 12)} | {round(rc, 6)}, reverse=True)
    prof = [(ro, 0.030), (ro, top), (S.RC_LAND_R_IN, top), (r1, z1)]
    prof += [(r, RC.bowl_z(r)) for r in radii]
    prof += [(r0, z0), (r0, 0.030)]
    bm = bmesh.new()
    P.add_lathe(bm, prof, SEG, close=True)
    bowl = P.obj_from_bmesh("Bowl", bm, mats["SteelFunnel"], parent)
    P.bevel(bowl, 0.0020, 1, 50.0)
    bm = bmesh.new()                                                # entry trough, down to the slate bed
    P.add_box(bm, -0.6, RC.bed_end_x(), -S.PORT_CUT_W / 2, S.PORT_CUT_W / 2, S.SLATE_TOP_Z - 0.002, 0.3)
    P.boolean(bowl, P.cutter_from_bmesh(bm))
    P.finish(bowl, 20.0, weighted=False)
    bowl.location = (CX, 0.0, 0.0)
    return bowl


def trim_trough(liner, slate):
    """End the liner and the slate bed on the arc where the funnel takes over."""
    for ob in (liner, slate):
        bm = bmesh.new()
        P.add_prism(bm, P.circle(RC.bed_radius(), SEG, CX, 0.0), 0.0, 0.3)
        P.boolean(ob, P.cutter_from_bmesh(bm))
        if ob is liner:
            bm = bmesh.new()
            P.add_box(bm, CX + RC.bed_end_x() - 0.0015, 0.5, -0.3, 0.3, 0.0, 0.3)
            P.boolean(ob, P.cutter_from_bmesh(bm))
        P.finish(ob)


def build_cup(mats, parent):
    prof, r_dish = RC.cup_profile()
    bm = bmesh.new()
    P.add_lathe(bm, prof, 64)
    cup = P.obj_from_bmesh("Cup", bm, mats["Brass"], parent)
    cup.data.materials.append(mats["Champagne"])
    for poly in cup.data.polygons:
        if math.hypot(poly.center.x, poly.center.y) < r_dish:
            poly.material_index = 1
    P.finish(cup, 22.0, weighted=False)
    cup.location = (CX, 0.0, 0.0)
    return cup


# ------------------------------------------------------------------- clamp
def _mirror(obj, sy):
    """Author everything for the +Y side; the -Y side is its mirror image."""
    if sy < 0:
        obj.data.transform(Matrix.Scale(-1.0, 4, (0.0, 1.0, 0.0)))
        obj.data.flip_normals()
    return obj


def build_arm(mats, parent, name, sy):
    """The flat curved arm on the rim (+ the two lugs of the head's hinge). Origin on its stud."""
    a0, a1, ri, ro = ARM["stud_deg"], ARM["a1"], ARM["r_in"], ARM["r_out"]
    n = 30
    ang = [math.radians(a0 + (a1 - a0) * i / n) for i in range(n + 1)]
    plan = [(CX + ro * math.cos(a), ro * math.sin(a)) for a in ang] + [(CX + ri * math.cos(a), ri * math.sin(a)) for a in reversed(ang)]
    # the wall end is rounded about the stud (no tail): a half disc from the inner edge round to the outer one
    (sx, sy0), half = stud(1), (ro - ri) / 2
    plan += [(sx + half * math.cos(math.radians(a0 + 180 + 15 * i)), sy0 + half * math.sin(math.radians(a0 + 180 + 15 * i))) for i in range(1, 12)]
    bm = bmesh.new()
    P.add_prism(bm, plan, ARM["z0"], ARM_TOP)
    arm = P.obj_from_bmesh("_arm", bm, mats["AnodBlue"])
    P.bevel(arm, 0.0070, 2, 30.0)

    # hinge lugs on its upper side: a round-topped pedestal either side of the head's barrel
    y, z, r = HINGE["y"], HINGE["z"], HINGE["r"] + 0.0025
    sec = [(y - r, ARM_TOP - 0.004), (y + r, ARM_TOP - 0.004)] + \
          [(y + r * math.cos(math.radians(a)), z + r * math.sin(math.radians(a))) for a in range(0, 181, 15)]
    bm = bmesh.new()
    for sx in (-1, 1):
        xa, xb = sorted((CX + sx * LUG["x0"], CX + sx * LUG["x1"]))
        P.add_solid(bm, lambda t, xa=xa, xb=xb: P.add_prism(t, sec, xa, xb, P.PRISM_ALONG_X))
    lugs = P.obj_from_bmesh("_lugs", bm, mats["AnodBlue"])
    P.bevel(lugs, 0.0030, 1, 30.0)

    out = _mirror(P.join([arm, lugs], name), sy)
    out.parent = parent
    P.finish(out, 35.0)
    px, py = stud(sy)
    out.data.transform(Matrix.Translation((-px, -py, 0.0)))
    out.location = (px, py, 0.0)
    return out


def _pad_section():
    """(y, z) outline of the rubber face: straight back, horizontal sawteeth toward the orb."""
    f, t, z0, z1 = S.AC_PAD_FACE_Y, PAD["t"], PAD["z0"], HEAD["top"] - 0.004
    pitch = (z1 - z0) / PAD["teeth"]
    sec = [(f + t, z1), (f + t, z0)]
    for i in range(PAD["teeth"]):                                    # each tooth: a crest, a flank falling back
        sec += [(f, z0 + i * pitch), (f, z0 + (i + 0.30) * pitch), (f + PAD["depth"], z0 + (i + 1) * pitch)]
    return sec


def build_head(mats, parent, name, sy):
    """The hammer head: barrel on the hinge, neck over the rim, head dipping into the bowl, rubber face."""
    y, z, r = HINGE["y"], HINGE["z"], HINGE["r"]
    top, f = HEAD["top"], S.AC_PAD_FACE_Y + PAD["t"]                  # f: where the rubber is bonded on
    nw, hw = HEAD["neck_hw"], HEAD["hw"]
    # the hinge, in the studs' brass: the barrel between the arm's lugs, a pin through them, a cap on either end
    e0, e1, pr, cr = LUG["x1"], LUG["x1"] + HINGE_PIN["cap"], HINGE_PIN["r"], HINGE_PIN["cap_r"]
    prof = [(0.0, -e1), (cr - 0.004, -e1), (cr, -e1 + 0.004), (cr, -e0), (pr, -e0), (pr, -nw), (r - 0.003, -nw), (r, -nw + 0.003),
            (r, nw - 0.003), (r - 0.003, nw), (pr, nw), (pr, e0), (cr, e0), (cr, e1 - 0.004), (cr - 0.004, e1), (0.0, e1)]
    bm = bmesh.new()
    P.add_lathe(bm, prof, 24, matrix=Matrix.Translation((CX, y, z)) @ P.LATHE_ALONG_X)
    hinge = P.obj_from_bmesh("_hinge", bm, mats["Brass"])
    bm = bmesh.new()
    # neck + head as one (y, z) section swept along the track: flat top, the head hangs down into the bowl
    neck = [(y + 0.004, HEAD["neck_z0"] + 0.004), (y + 0.004, top), (f, top), (f, HEAD["neck_z0"])]
    P.add_solid(bm, lambda t: P.add_prism(t, neck, CX - nw, CX + nw, P.PRISM_ALONG_X))
    block = [(HEAD["back"], top), (f, top), (f, HEAD["z0"]), (HEAD["back"] - 0.012, HEAD["z0"]),
             (HEAD["back"], HEAD["z0"] + 0.016)]
    P.add_solid(bm, lambda t: P.add_prism(t, block, CX - hw, CX + hw, P.PRISM_ALONG_X))
    body = P.obj_from_bmesh("_head", bm, mats["AnodBlue"])
    P.weld(body)
    P.bevel(body, 0.0048, 2, 30.0)

    bm = bmesh.new()
    P.add_solid(bm, lambda t: P.add_prism(t, _pad_section(), CX - hw, CX + hw, P.PRISM_ALONG_X))
    pad = P.obj_from_bmesh("_pad", bm, mats["RubberCharcoal"])

    out = _mirror(P.join([body, pad, hinge], name), sy)
    out.parent = parent
    P.finish(out, 35.0)
    origin = (CX, sy * y, z)
    out.data.transform(Matrix.Translation([-v for v in origin]))
    out.location = origin
    return out


def build_pins(mats, parent):
    """Brass studs: a washer on the arm, a domed head."""
    at = ARM_TOP
    wr, dr = PIN["washer_r"], PIN["dome_r"]
    prof = [(wr, S.AC_COLLAR_TOP_Z - 0.002), (wr, at + 0.0030), (wr - 0.0025, at + 0.0052), (dr + 0.0012, at + 0.0052)]
    prof += [(dr * math.cos(math.radians(a)), at + 0.0052 + 0.0125 * math.sin(math.radians(a))) for a in range(0, 91, 15)]
    bm = bmesh.new()
    for sy in (-1, 1):
        px, py = stud(sy)
        P.add_lathe(bm, prof, 28, matrix=Matrix.Translation((px, py, 0.0)))
    pins = P.obj_from_bmesh("ClampPins", bm, mats["Brass"], parent)
    P.finish(pins, 28.0, weighted=False)
    return pins


# ------------------------------------------------------------------ wall
def _front_outline():
    """The upper wall seen from the front, as a (y, z) outline: the bridge and the two pillars. Their
    inner faces are all but flat to the top: the barrier comes out of them."""
    d, zb = WALL["deck"], WALL["zb"]
    half = [(PY["y0"], d), (PY["y0"], PY["top"] - PY["inner"]), (PY["y0"] + PY["inner"], PY["top"]),
            (PY["y1"] - PY["out"], PY["top"]), (PY["y1"], PY["top"] - PY["out"]), (PY["y1"], zb)]
    return [(-y, z) for y, z in reversed(half)] + half


def _bolts():
    """(seat point on the surface, outward normal): one through each sandwich, in the thin pillar, and
    one in the thick foot of the wall, beside each rubber pad."""
    out = []
    for sy in (-1, 1):
        out.append(((PY["x1"], sy * 0.374, 0.248), (1.0, 0.0, 0.0)))
        out.append(((WALL["x1"], sy * (WALL["foot"] - 0.038), 0.106), (1.0, 0.0, 0.0)))
    return out


def _wall_body(material):
    """The whole wall in one piece (built twice, then cut into its blue and its steel): the upper wall
    (bridge + pillars) as far as midway through the front border, the thicker foot in front of it,
    and the bevel between the two."""
    x0, x1, xp, deck, zb, top, hy = WALL["x0"], WALL["x1"], PY["x1"], WALL["deck"], WALL["zb"], PY["top"], WALL["foot"]
    outline = _front_outline()
    bm = bmesh.new()
    P.add_solid(bm, lambda t: P.add_prism(t, outline, x0, xp, P.PRISM_ALONG_X))
    body = P.obj_from_bmesh("_body", bm, material)

    def cut(build, op="DIFFERENCE"):                                 # one solid per boolean, always
        bm = bmesh.new()
        P.add_solid(bm, build)                                       # (normals out, whatever the winding)
        P.boolean(body, P.cutter_from_bmesh(bm), op)

    for sy in (-1, 1):                                               # the pillars are deeper than the bridge
        side = [(y, z) for y, z in outline if sy * y >= PY["y0"] - 1e-6] + [(sy * PY["y0"], zb)]
        cut(lambda b, side=side: P.add_prism(b, side, PY["x0"], x0 + 0.004, P.PRISM_ALONG_X), "UNION")
    cut(lambda b: P.add_box(b, xp - 0.02, x1, -hy, hy, zb, deck), "UNION")           # the foot: only as far as mid pillar
    s = PY["shoulder"]
    for sy in (-1, 1):                                               # the bevel from each thin pillar down to the foot
        ya, yb = sorted((sy * PY["y0"], sy * hy))
        cut(lambda b, ya=ya, yb=yb: P.add_section_y(b, [(xp - 0.01, deck + s + 0.01), (xp + s, deck), (xp + s, deck - 0.01), (xp - 0.01, deck - 0.01)], ya, yb), "UNION")
    f, bk, c = PY["front"], PY["back"], WALL["lip"]
    for sy in (-1, 1):                                               # chamfers on the pillar tops
        ya, yb = sorted((sy * (PY["y0"] - 0.03), sy * 0.6))
        for sec in ([(xp + 0.005, top - f - 0.005), (xp + 0.005, top + 0.01), (xp - f - 0.01, top + 0.01)],          # top front
                    [(PY["x0"] - 0.005, top - bk - 0.005), (PY["x0"] - 0.005, top + 0.01), (PY["x0"] + bk + 0.01, top + 0.01)]):    # top back
            cut(lambda b, sec=sec, ya=ya, yb=yb: P.add_section_y(b, sec, ya, yb))
    cut(lambda b: P.add_section_y(b, [(x1 + 0.005, deck - c - 0.005), (x1 + 0.005, deck + 0.01), (x1 - c - 0.01, deck + 0.01)], -0.6, 0.6))   # top front of the foot
    # emitter slot the barrier stands in, and the grooves it runs into in both pillars
    cut(lambda b: P.add_box(b, S.AC_SLOT["x0"], S.AC_SLOT["x1"], -PY["y0"] + 0.002, PY["y0"] - 0.002, deck - 0.010, deck + 0.02))
    Q = S.AC_PANE
    for sy in (-1, 1):
        ya, yb = sorted((sy * (PY["y0"] - 0.004), sy * (Q["hy"] + 0.003)))
        cut(lambda b, ya=ya, yb=yb: P.add_box(b, Q["x0"] - 0.003, Q["x1"] + 0.003, ya, yb, deck - 0.010, Q["z1"] + 0.004))
    L = LED_BAR
    cut(lambda b: P.add_box(b, x1 - L["depth"], x1 + 0.02, -L["hy"], L["hy"], L["z0"], L["z1"]))                   # groove of the LED bar
    R = RECESS
    cut(lambda b: P.add_prism(b, P.chamfered_rect(-R["hy"], R["hy"], R["z0"], R["z1"], 0.010), x1 - R["depth"], x1 + 0.02, P.PRISM_ALONG_X))
    return body


def _insert_cutter():
    I = S.AC_INSERT
    bm = bmesh.new()
    for sy in (-1, 1):
        ya, yb = sorted((sy * I["y0"], sy * 0.6))
        P.add_box(bm, I["x0"], I["x1"], ya, yb, I["z0"], 0.5)
    return P.cutter_from_bmesh(bm)


def build_bumper(mats, parent):
    x1, deck = WALL["x1"], WALL["deck"]
    # --- blue body: everything but the two steel slabs
    body = _wall_body(mats["AnodBlue"])
    P.boolean(body, _insert_cutter())
    P.bevel(body, 0.0048, 1, 30.0)
    for point, normal in _bolts():                                   # countersunk counterbores, cut crisp, one at a time
        seat = [p - c * BOLT["depth"] for p, c in zip(point, normal)]
        d, r, k = BOLT["depth"], BOLT["pocket_r"], BOLT["sink"]
        bm = bmesh.new()
        P.add_solid(bm, lambda t: P.add_lathe(t, [(0.0, 0.0), (r, 0.0), (r, d - k), (r + k + 0.002, d + 0.002), (0.0, d + 0.002)], 28,
                                              matrix=P.face_matrix(seat, normal)))
        P.boolean(body, P.cutter_from_bmesh(bm))
    body.data.materials.append(mats["Bore"])
    bore = list(body.data.materials).index(mats["Bore"])
    for poly in body.data.polygons:
        c = poly.center
        if S.AC_SLOT["x0"] - 1e-4 < c.x < S.AC_SLOT["x1"] + 1e-4 and deck - 0.0105 < c.z < deck - 1e-4 and abs(c.y) < PY["y0"]:
            poly.material_index = bore                               # emitter slot

    # --- steel: the two slabs let into the pillars, the table between them, the kick strip in the foot
    slabs = _wall_body(mats["WallSteel"])
    P.boolean(slabs, _insert_cutter(), "INTERSECT")
    P.bevel(slabs, 0.0048, 1, 30.0)
    T = S.AC_TABLE
    bm = bmesh.new()
    base = P.rect(T["x0"], T["x1"], -T["hy"], T["hy"])
    crown = P.rect(T["x0"] + T["cx"], T["x1"] - T["cx"], -T["hy"] + T["cy"], T["hy"] - T["cy"])
    rise = min(T["cx"], T["cy"])
    P.add_loft(bm, [[(x, y, deck - 0.002) for x, y in base], [(x, y, T["top"] - rise) for x, y in base],
                    [(x, y, T["top"]) for x, y in crown]], cap_start=True, cap_end=True)
    R = RECESS
    P.add_box(bm, x1 - R["depth"] - 0.001, x1 - 0.0012, -R["hy"] + 0.012, R["hy"] - 0.012, R["z0"] + 0.002, R["z0"] + 0.017)
    steel = P.obj_from_bmesh("_steel", bm, mats["WallSteel"])
    P.bevel(steel, 0.0022, 1, 30.0)

    # --- charcoal rubber pads on the front of the foot, either side of the LED bar: a grooved vertical bar each
    D = PADS
    bm = bmesh.new()
    for sy in (-1, 1):
        P.add_box(bm, x1 - 0.004, D["out"], sy * D["y"] - D["hw"], sy * D["y"] + D["hw"], D["z0"], D["z1"])
    pads = P.obj_from_bmesh("_pads", bm, mats["RubberCharcoal"])
    P.bevel(pads, 0.0030, 1, 30.0)
    for sy in (-1, 1):
        bm = bmesh.new()
        P.add_box(bm, D["out"] - 0.0026, D["out"] + 0.02, sy * D["y"] - 0.0070, sy * D["y"] + 0.0070, D["z0"] + 0.014, D["z1"] - 0.014)
        P.boolean(pads, P.cutter_from_bmesh(bm))

    # --- the four socket screws
    seats = [P.face_matrix([p - c * BOLT["depth"] for p, c in zip(point, normal)], normal) for point, normal in _bolts()]
    bolts = P.build_socket_screws(mats, seats, BOLT["head_r"], BOLT["head_h"], name="_bolts", segments=24)

    out = P.join([body, slabs, steel, pads, bolts], "Bumper")
    out.parent = parent
    P.finish(out, 40.0)
    P.flatten_large_faces(out, 0.0015)
    return out


def build_shield(mats, parent):
    """The LED bar in the front + the emitter strip, and the plasma barrier that stands on that strip."""
    x1, deck = WALL["x1"], WALL["deck"]
    Q, L = S.AC_PANE, LED_BAR
    bm = bmesh.new()
    P.add_box(bm, S.AC_SLOT["x0"] + 0.0015, S.AC_SLOT["x1"] - 0.0015, -PY["y0"] + 0.003, PY["y0"] - 0.003, deck - 0.0095, deck - 0.0030)
    P.add_prism(bm, P.chamfered_rect(-L["hy"] + 0.0015, L["hy"] - 0.0015, L["z0"] + 0.0015, L["z1"] - 0.0015, 0.004),
                x1 - L["depth"] - 0.001, x1 - 0.0016, P.PRISM_ALONG_X)                # the LED bar under the table
    led = P.obj_from_bmesh("ShieldLED", bm, M.variant(mats, "ShieldCyan", "ShieldLED"), parent)
    P.finish(led, 30.0, weighted=False)

    hy = Q["hy"]                                                     # a plain sheet: three of its edges are in the wall
    bm = bmesh.new()
    P.add_prism(bm, P.rect(-hy, hy, Q["z0"], Q["z1"]), Q["x0"], Q["x1"], P.PRISM_ALONG_X)
    pane = P.obj_from_bmesh("ShieldPane", bm, mats["ShieldGlass"], parent)
    P.bevel(pane, 0.0022, 1, 30.0)
    P.finish(pane, 30.0, weighted=False)
    origin = ((Q["x0"] + Q["x1"]) / 2, 0.0, Q["z0"])
    pane.data.transform(Matrix.Translation([-v for v in origin]))
    pane.location = origin
    return led, pane


def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    h = S.TRAY_SIZE / 2
    # The E border makes way for the foot only, down to a sill. Beyond it (the outer half of each
    # pillar) the border stays: the pillars stop midway through it and stand in the ceramic.
    w = S.AC_FOOT_HY + 0.0010
    sill = (P.rect(h - S.WALL_T - 0.002, h + 0.1, -w, w), S.AC_SILL_Z)
    o["Tray"] = P.build_base_tray(mats, ports=(IN_PORT,), channel_start=S.AC_CHANNEL_START, well_radius=S.AC_WELL_R,
                                  floor_material="CeramicFloorBlue", parent=root, cuts=[sill])
    o["TroughLiner"], o["TroughSlate"] = P.build_trough(mats, IN_PORT, -(CX + RC.bed_end_x()) - 0.020, parent=root)
    trim_trough(o["TroughLiner"], o["TroughSlate"])
    o["Rails"] = P.build_rails(mats, P.port_path(S.AC_RAIL_STOP - CX), ("cap", "cap"), parent=root)
    P.rotate_mesh_z(o["Rails"], S.PORT_ANGLE[IN_PORT])
    o["Collar"] = build_collar(mats, root)
    o["Bowl"] = build_bowl(mats, root)
    o["Cup"] = build_cup(mats, root)
    o["ClampPins"] = build_pins(mats, root)
    o["ClampLeft"] = build_arm(mats, root, "ClampLeft", -1)
    o["ClampRight"] = build_arm(mats, root, "ClampRight", 1)
    o["HeadLeft"] = build_head(mats, root, "HeadLeft", -1)
    o["HeadRight"] = build_head(mats, root, "HeadRight", 1)
    o["Bumper"] = build_bumper(mats, root)
    o["ShieldLED"], o["ShieldPane"] = build_shield(mats, root)
    if with_marble:
        o["Marble"] = P.build_marble(mats, (CX, 0.0, S.AC_MARBLE_REST_Z), parent=root)
    bpy.context.view_layer.update()
    return o


def metadata():
    Q = S.AC_PANE

    def clamp(side, sy):
        px, py = stud(sy)
        # arm: about the vertical through its stud (Blender +Z == three.js +Y); head: about the hinge axis
        # (Blender +X == three.js +X), which rides on the arm. Both signed, both 0 when closed.
        return dict(name="Clamp" + side, head="Head" + side, pivot=[px, py, ARM["z0"]], hinge=[CX, sy * HINGE["y"], HINGE["z"]],
                    openDeg=-sy * S.AC_CLAMP_OPEN_DEG, liftDeg=-sy * S.AC_HEAD_LIFT_DEG)

    return dict(path=path().to_json(),
                # parts the runtime poses itself (not sliders with a rest position): the viewer bakes its
                # shadow map and GTAO with them as they stand, and re-bakes when the clamps have moved
                posed=["ClampLeft", "ClampRight", "HeadLeft", "HeadRight", "ShieldPane"],
                anchors=dict(cup=[CX, 0.0, S.AC_MARBLE_REST_Z - S.MARBLE_R], cupFloorZ=S.RC_CUP_FLOOR_Z + 0.001,
                             cupRimR=S.RC_CUP_R, cupRimZ=S.RC_CUP_RIM_Z, ringR=S.RC_RING_R,
                             bedRadius=round(RC.bed_radius(), 5),
                             clamps=[clamp("Left", -1), clamp("Right", 1)],
                             padFaceY=S.AC_PAD_FACE_Y,
                             pane=dict(origin=[(Q["x0"] + Q["x1"]) / 2, 0.0, Q["z0"]], halfWidth=Q["hy"],
                                       height=Q["z1"] - Q["z0"], thickness=Q["x1"] - Q["x0"], chamfer=Q["chamfer"]),
                             emitter=dict(slot=[(S.AC_SLOT["x0"] + S.AC_SLOT["x1"]) / 2, 0.0, S.AC_DECK_Z], halfWidth=PY["y0"],
                                          front=[S.AC_BUMPER_X1, 0.0, (LED_BAR["z0"] + LED_BAR["z1"]) / 2])))
