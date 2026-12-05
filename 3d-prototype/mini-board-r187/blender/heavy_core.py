"""Heavy Core tile (concept: heavy-core.jpg): the Pulse Core's armoured, three-tick sibling.

The core itself is the Pulse Core's, part for part and number for number (pulse_core.build_ring /
build_coil / build_socket, the same exit trough and rails on the same E port). What makes it heavy is
the armour that fills the basin around it.

    HeavyCore
      Tray          ceramic shell (the basin floor is all but covered by the armour)
      TroughLiner   brushed steel U-channel
      TroughSlate   dark slate bed
      Ring          the Pulse Core ring, plunger bore and all
      Coil          recessed copper windings + steel skirt
      Socket        two-tier champagne-gold cradle + marble cup
      Armor         the two bronze flanks of ONE armour body that fills the basin around the ring: wide
                    air intakes on top, four big niches across the whole of each outer face
      Bumpers       the four titanium-steel corners of that same body: same height, same chamfer, flush
                    with the bronze. The seam between the two metals is an angled line, and both the
                    back face (either side of the housing) and the front face are steel
      Screws        socket-head cap screws, one size, sunk in countersunk seats in both metals
      Housing       machined charge housing on the closed side: concave front that hugs the ring,
                    rounded ribs over both short ends, a dark recessed panel on top
      ChargeBar1    }  three amber charge bars in that panel, side by side: one per tick of the
      ChargeBar2    }  three-tick cadence. Each owns its material (ChargeBar1 / 2 / 3), so the runtime
      ChargeBar3    }  lights them one after the other (1 = the -Y end = screen left in the hero view)
      Arms          two static brass arms out of the housing, either side of the plunger: straight out,
                    a rounded 90 degree bend, down to the coil
      Plunger       the Pulse Core's brass kicker, through the ring wall. Travels along +X
      Rails         copper exit rails
      Marble        amber glass orb, origin at its centre
"""
import math

import bmesh
from mathutils import Matrix

import materials as M
import parts as P
import pulse_core as PC
import spec as S

TILE = dict(
    name="heavy_core", root="HeavyCore", title="Heavy Core", kind="source",
    ports=("E",),                           # one exit: the Pulse Core's port
    ao_size=2048,
    no_ao={"Marble", "ChargeBar1", "ChargeBar2", "ChargeBar3"},
    lathe_uv={"Coil", "Socket"},
    movers={"Plunger"},
    warm_parts={"Coil", "Rails", "Socket", "Plunger", "Arms"},
    uv_density={"Tray": 0.70, "TroughSlate": 1.2, "TroughLiner": 1.2, "Ring": 1.4, "Coil": 1.4, "Socket": 1.5,
                "Plunger": 1.6, "Arms": 1.5, "Housing": 1.4, "Rails": 1.5, "Armor": 1.15, "Bumpers": 1.15, "Screws": 1.3},
    casters=["Tray", "Ring", "Housing", "Rails", "Plunger", "Arms", "Marble", "TroughLiner", "Coil", "Armor", "Bumpers"],
)

EXIT_PORT = "E"
CHANNEL_START = PC.CHANNEL_START
RAIL_START = PC.RAIL_START

H = S.HC_FRAME_H
TOP = S.HC_PLATE_TOP_Z
FIN_LEN = 0.040                                             # rib comb on each short end of the housing
HOUSING_YC = S.HC_HOUSING["y1"] - FIN_LEN
HOUSING_ARC_R = S.HC_HOLE_R - 0.0035                        # concave front of the housing
HOUSING_RIB_X1 = -math.sqrt(HOUSING_ARC_R ** 2 - HOUSING_YC ** 2)
Z0 = S.FLOOR_Z - 0.004
BAY_X, BAY_HY = -0.255, S.HC_HOUSING["y1"] + 0.006          # the bay the housing stands in
EDGE = 0.0034                                               # edge break of both metals: the seam reads as a V groove

VENT = dict(n=6, pitch=0.0330, w=0.0215, xc=-0.012, y0=0.322, y1=0.364, depth=0.030)   # air intakes on top of both flanks
NICHE = dict(n=4, pitch=0.118, w=0.082, xc=-0.0175, depth=0.032, top=0.188)            # niches across both outer faces
SCREW = dict(pocket_r=0.0235, depth=0.0084, head_r=0.0176, head_h=0.0066, sink=0.0036)
SCREWS = [(-0.325, 0.325), (0.330, 0.315),                               # one in each steel corner
          (-0.270, 0.245), (-0.175, 0.338), (0.140, 0.338), (0.243, 0.250)]   # four in each bronze flank (+Y; mirrored)


def _xs(d):
    return [d["xc"] + (i - (d["n"] - 1) / 2) * d["pitch"] for i in range(d["n"])]


def bronze_region():
    """Plan outline of the bronze: everything between the two angled seams (CCW, both flanks in one)."""
    (bx0, by0), (bx1, by1) = S.HC_SEAM_BACK
    (fx0, fy0), (fx1, fy1) = S.HC_SEAM_FRONT
    half = [(fx0, 0.6), (bx0, 0.6), (bx0, by0), (bx1, by1)]              # +Y side, from the front seam round to the back
    return half + [(x, -y) for x, y in reversed(half)] + [(fx0, -fy0), (fx1, -fy1), (fx1, fy1), (fx0, fy0)]


def _body(name, material, parent):
    """The whole armour body in one piece: chamfered slab, bored for the ring, slotted for the exit
    channel and the housing. Built twice, then cut along the seams into its two metals."""
    c, k, top = S.HC_TOP_CHAMFER, S.HC_CORNER_CHAMFER, TOP
    bm = bmesh.new()
    P.add_tapered_prism(bm, lambda i: P.box_profile(-H + i, H - i, -H + i, H - i, k - i * (2 - math.sqrt(2))), Z0, top, c)
    body = P.obj_from_bmesh(name, bm, material, parent)
    r, hc = S.HC_HOLE_R, S.HC_HOLE_CHAMFER
    bm = bmesh.new()                                                     # bore: the ring stands in it
    P.add_lathe(bm, [(0.0, 0.0), (r, 0.0), (r, top - hc), (r + hc + 0.01, top + 0.01), (0.0, top + 0.01)], 96)
    P.boolean(body, P.cutter_from_bmesh(bm))
    hw, cc = S.HC_CHANNEL_HW, 0.018                                      # exit channel, its top edges chamfered too
    bm = bmesh.new()
    P.add_solid(bm, lambda t: P.add_prism(t, [(-hw, 0.0), (hw, 0.0), (hw, top - cc), (hw + cc + 0.01, top + 0.01),
                                              (-hw - cc - 0.01, top + 0.01), (-hw, top - cc)], 0.0, 0.6, P.PRISM_ALONG_X))
    P.boolean(body, P.cutter_from_bmesh(bm))
    bm = bmesh.new()                                                     # housing bay (one cut each: overlapping
    P.add_box(bm, -0.6, BAY_X, -BAY_HY, BAY_HY, 0.0, 0.4)                #  solids in one cutter cancel out)
    P.boolean(body, P.cutter_from_bmesh(bm))
    return body


def _seam_cutter():
    bm = bmesh.new()
    P.add_prism(bm, bronze_region(), -0.1, 0.5)
    return P.cutter_from_bmesh(bm)


def _screw_seats(obj, mine):
    """Countersunk counterbores, cut after the edge break so they stay crisp."""
    q, top = SCREW, TOP
    bm = bmesh.new()
    n = 0
    for x, y in [(x, sy * y) for sy in (1, -1) for x, y in SCREWS]:
        if mine(x, y):
            P.add_lathe(bm, [(0.0, top - q["depth"]), (q["pocket_r"], top - q["depth"]), (q["pocket_r"], top - q["sink"]),
                             (q["pocket_r"] + q["sink"] + 0.002, top + 0.002), (0.0, top + 0.002)], 24,
                        matrix=Matrix.Translation((x, y, 0.0)))
            n += 1
    if n:
        P.boolean(obj, P.cutter_from_bmesh(bm))


def _in_bronze(x, y):
    (bx0, _), (bx1, _) = S.HC_SEAM_BACK
    (fx0, _), (fx1, _) = S.HC_SEAM_FRONT
    return (bx0 < x < fx0) or (abs(y) < 0.30 and bx1 < x < fx1)


def build_armor(mats, parent):
    """The two bronze flanks: the body between the seams, with the air intakes and the side niches."""
    armor = _body("Armor", mats["ArmorBronze"], parent)
    P.boolean(armor, _seam_cutter(), "INTERSECT")
    for sy in (-1, 1):                                                   # niches: the whole width of the flank
        for x in _xs(NICHE):
            bm = bmesh.new()
            ya, yb = sorted((sy * (H - NICHE["depth"]), sy * (H + 0.02)))
            P.add_box(bm, x - NICHE["w"] / 2, x + NICHE["w"] / 2, ya, yb, 0.0, NICHE["top"])
            P.boolean(armor, P.cutter_from_bmesh(bm))
    P.bevel(armor, EDGE, 1, 30.0)

    bm = bmesh.new()                                                     # air intakes: crisp, cut after the edge break
    for sy in (-1, 1):
        for x in _xs(VENT):
            ya, yb = sorted((sy * VENT["y0"], sy * VENT["y1"]))
            P.add_box(bm, x - VENT["w"] / 2, x + VENT["w"] / 2, ya, yb, TOP - VENT["depth"], TOP + 0.02)
    P.boolean(armor, P.cutter_from_bmesh(bm))
    _screw_seats(armor, _in_bronze)

    armor.data.materials.append(mats["Bore"])                            # the intakes: bronze walls, a dark floor
    dark = list(armor.data.materials).index(mats["Bore"])
    xs = _xs(VENT)
    for poly in armor.data.polygons:
        c = poly.center
        if abs(c.z - (TOP - VENT["depth"])) < 1e-4 and poly.normal.z > 0.9 and VENT["y0"] - 1e-4 < abs(c.y) < VENT["y1"] + 1e-4 \
                and xs[0] - VENT["w"] < c.x < xs[-1] + VENT["w"]:
            poly.material_index = dark
    P.finish(armor)
    P.flatten_large_faces(armor, 0.0015)
    return armor


def build_bumpers(mats, parent):
    """The four steel corners: the same body outside the seams (so: same height, same chamfer, flush)."""
    blocks = _body("Bumpers", mats["ArmorSteel"], parent)
    P.boolean(blocks, _seam_cutter())
    P.bevel(blocks, EDGE, 1, 30.0)
    _screw_seats(blocks, lambda x, y: not _in_bronze(x, y))
    P.finish(blocks)
    P.flatten_large_faces(blocks, 0.0015)
    return blocks


def build_screws(mats, parent):
    """Socket-head cap screws, all one size, sunk in the bronze and in the steel alike."""
    q = SCREW
    at = [Matrix.Translation((x, sy * y, TOP - q["depth"])) for sy in (1, -1) for x, y in SCREWS]
    return P.build_socket_screws(mats, at, q["head_r"], q["head_h"], name="Screws", parent=parent, segments=20)


def _bar_ys():
    return [(i - 1) * S.HC_BAR["pitch"] for i in range(3)]


def build_housing(mats, parent):
    """Charge housing: machined block with a concave front, rib combs on both short ends, and the
    recessed panel that carries the three charge bars."""
    d = dict(S.HC_HOUSING)
    yc = HOUSING_YC
    c0 = 0.0045
    z1 = d["z1"]
    bm = bmesh.new()
    P.add_section_y(bm, [(d["x0"], d["z0"]), (d["x0"], z1 - c0), (d["x0"] + c0, z1), (-0.262, z1), (-0.262, d["z0"])], -yc, yc)
    hs = P.obj_from_bmesh("Housing", bm, mats["Heatsink"], parent)

    B = S.HC_BAR
    pad = 0.011
    px0, px1 = B["x"] - B["len"] / 2 - pad, B["x"] + B["len"] / 2 + pad
    py = B["pitch"] + B["w"] / 2 + pad
    pocket_z = z1 - 0.0050
    bm = bmesh.new()
    P.add_prism(bm, P.circle(HOUSING_ARC_R, 96), 0.0, 0.4)                          # concave front: it hugs the ring
    P.add_prism(bm, P.chamfered_rect(px0, px1, -py, py, 0.006), pocket_z, z1 + 0.02)   # charge panel
    P.boolean(hs, P.cutter_from_bmesh(bm))
    P.bevel(hs, 0.0022, 1, 35.0)

    hs.data.materials.append(mats["Bore"])
    hs.data.materials.append(mats["HeatsinkRib"])                                  # bare machined crests on the anodised block
    slots = list(hs.data.materials)
    bore, rib = slots.index(mats["Bore"]), slots.index(mats["HeatsinkRib"])
    for poly in hs.data.polygons:
        c = poly.center
        if abs(c.z - pocket_z) < 1e-4 and poly.normal.z > 0.9:
            poly.material_index = bore                                              # panel floor
    bm = bmesh.new()
    bm.from_mesh(hs.data)
    comb = dict(d, x1=HOUSING_RIB_X1)
    for sy in (1, -1):
        for f in PC._rib_comb(bm, comb, sy, yc, n_ribs=9, c_x0=c0, c_x1=0.0045):
            f.material_index = rib
    bm.to_mesh(hs.data)
    bm.free()
    P.finish(hs, 28.0, weighted=False)

    # the three charge bars: crisp little light guides standing in the panel, a clear gap between them
    bars = []
    for i, y in enumerate(_bar_ys(), start=1):
        bm = bmesh.new()
        P.add_prism(bm, P.chamfered_rect(B["x"] - B["len"] / 2, B["x"] + B["len"] / 2, y - B["w"] / 2, y + B["w"] / 2, 0.004),
                    pocket_z - 0.001, pocket_z + B["h"])
        bar = P.obj_from_bmesh(f"ChargeBar{i}", bm, M.variant(mats, "ChargeAmber", f"ChargeBar{i}"), parent)
        P.bevel(bar, 0.0010, 1, 30.0)
        P.finish(bar, 40.0, weighted=False)
        bars.append(bar)
    return hs, bars


def build_arms(mats, parent):
    """Two static brass arms either side of the plunger: straight out of the housing, a rounded
    90 degree bend about midway along the plunger, straight down to the coil."""
    A = S.HC_ARM
    top, t, xf, ro = A["top"], A["t"], A["x_front"], A["r_out"]
    ri = ro - t
    cx, cz = xf - ro, top - ro                                           # centre of the bend
    arc = [math.radians(a) for a in range(90, -1, -10)]
    sec = [(-0.312, top - t), (-0.312, top)]
    sec += [(cx + ro * math.cos(a), cz + ro * math.sin(a)) for a in arc]                 # outside of the bend
    sec += [(xf, A["foot"]), (xf - t, A["foot"])]
    sec += [(cx + ri * math.cos(a), cz + ri * math.sin(a)) for a in reversed(arc)]       # inside of the bend
    bm = bmesh.new()
    for sy in (-1, 1):
        ya, yb = sorted((sy * A["y0"], sy * A["y1"]))
        P.add_section_y(bm, sec, ya, yb)
    arms = P.obj_from_bmesh("Arms", bm, mats["Brass"], parent)
    P.bevel(arms, 0.0032, 2, 40.0)
    P.finish(arms, 30.0)
    return arms


def build(mats=None, procedural=True, with_marble=True):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    o["Tray"] = P.build_base_tray(mats, ports=(EXIT_PORT,), channel_start=CHANNEL_START,
                                  well_radius=S.PC_RING_R_OUT - 0.010, parent=root)
    o["TroughLiner"], o["TroughSlate"] = P.build_trough(mats, EXIT_PORT, CHANNEL_START, parent=root)
    o["Ring"] = PC.build_ring(mats, root)
    o["Coil"] = PC.build_coil(mats, root, windings=procedural)
    o["Socket"] = PC.build_socket(mats, root)
    o["Armor"] = build_armor(mats, root)
    o["Bumpers"] = build_bumpers(mats, root)
    o["Screws"] = build_screws(mats, root)
    o["Housing"], bars = build_housing(mats, root)
    for b in bars:
        o[b.name] = b
    o["Arms"] = build_arms(mats, root)
    o["Plunger"] = PC.build_plunger(mats, root)
    o["Rails"] = P.build_exit_rails(mats, EXIT_PORT, RAIL_START, parent=root)
    if with_marble:
        o["Marble"] = P.build_marble(mats, (0.0, 0.0, S.PC_MARBLE_REST_Z), parent=root)
    return o


def path():
    """Tile centre -> E port (the marble is kicked out of the cup, over the coil, onto the rails)."""
    return P.port_path(0.0)


def decorate(root, mats):
    """glTF extras: the analytic windings of the coil + the lathe axis of the spun / brushed metals."""
    mats["CopperCoil"]["groove"] = list(PC.coil_groove())
    root["spinAxis"] = [0.0, 0.0]


def metadata():
    B = S.HC_BAR
    return dict(path=path().to_json(),
                anchors=dict(marbleRest=[0.0, 0.0, S.PC_MARBLE_REST_Z], railStart=RAIL_START,
                             hopZ=S.PC_COIL_OUT_Z + S.MARBLE_R + 0.008,
                             socketR=S.PC_SOCKET_R, socketRimZ=S.PC_SOCKET_RIM_Z,
                             plungerAxis=[1.0, 0.0, 0.0], plungerStroke=S.HC_PLUNGER_STROKE,
                             chargeBars=[[B["x"], y, S.HC_HOUSING["z1"]] for y in _bar_ys()],
                             chargeBarSize=[B["len"], B["w"]], ticks=3))
