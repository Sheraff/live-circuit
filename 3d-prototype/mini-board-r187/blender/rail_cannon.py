"""Rail Cannon tile (concept: rail-cannon.jpg): receiver bowl in, energy bolt out.

    RailCannon
      Tray          ceramic shell, pale-blush floor inlay; input port W, barrel notch E
      TroughLiner   brushed steel U-channel from the W port, cut through the bezel into the bowl
      TroughSlate   dark slate bed; it ends on the arc where the funnel dips below it
      Rails         entry rails: machined cap on the port plane, then all the way across the funnel
                    to the centre, welded onto the flange of the contact ring
      Bezel         anodised terracotta ring: vertical wall, pronounced chamfer, thin flat top; unbroken
                    except where the track enters, and the barrel grows straight out of its wall
      Bowl          brushed steel: the flat land (same height as the bezel top) all around the funnel,
                    the funnel itself, and the boss that reaches in toward the cup and carries the
                    recessed capacitor LED
      Cup           brass contact ring standing in the funnel + the dish the marble drops into
      JewelRing     polished brass countersink around the LED
      CapacitorLED  warm-yellow capacitor LED, recessed in the boss (emissive, material CapacitorLED)
      BarrelBase    flat gunmetal deck in the E notch + two rows of steel lead pins (like the legs of
                    a chip package) propping the barrel at 45 deg
      Barrel        ONE cylinder split lengthwise into two half-round terracotta shells (even wall,
                    half-round bores) by a bronze-cased LED pane; slides along X (recoil)
      BarrelGlow    the LED of that pane, along its top edge and down the muzzle face (emissive,
                    material BarrelGlow); move it together with Barrel
"""
import math

import bmesh
import bpy
from mathutils import Matrix

import materials as M
import parts as P
import spec as S

TILE = dict(
    name="rail_cannon", root="RailCannon", kind="sink", title="Rail Cannon",
    ports=("W",),                           # one input; the muzzle fires out of the E edge
    ao_size=2048,
    no_ao={"CapacitorLED", "BarrelGlow"}, lathe_uv={"Cup"}, movers={"Barrel", "BarrelGlow"},
    warm_parts={"Rails", "Cup", "JewelRing"},
    uv_density={"Tray": 0.75, "TroughSlate": 1.1, "TroughLiner": 1.1, "Rails": 1.4, "Bezel": 1.4,
                "Bowl": 1.4, "Cup": 1.6, "JewelRing": 1.6, "BarrelBase": 1.3, "Barrel": 1.5},
    casters=["Tray", "Rails", "TroughLiner", "Bezel", "Bowl", "Cup", "Barrel", "BarrelBase"],
)

IN_PORT = "W"
SEG = 96                                    # lathe resolution of bezel / bowl (the slate is trimmed on the same polygon)
PIN = dict(x0=S.RC_BARREL_X0 + 0.030, pitch=0.0160, w=0.0068, count=10, t=0.0060, pad=0.017)
CX = S.RC_CX          # Bezel, Bowl and Cup are modelled around their own axis and placed at (CX, 0, 0):
                     # the lathe-turned shading and the lathe UVs are centred on the object origin


def path():
    """W port -> the end of the entry rails, on the contact ring (the marble then drops into the dish)."""
    return P.Path([P.Path.line((-S.PORT_PLANE, 0.0), (S.RC_CX - S.RC_RAIL_STOP, 0.0))])


# ------------------------------------------------------------------ funnel
_R0, _Z0 = S.RC_BOWL_R_BOTTOM, S.RC_BOWL_BOTTOM_Z
_R1, _Z1 = S.RC_LAND_R_IN - 0.003, S.RC_TOP_Z - 0.002


def bowl_z(r):
    """Height of the funnel at radius r: a bowl, steeper at the rim."""
    t = min(max((r - _R0) / (_R1 - _R0), 0.0), 1.0)
    return _Z0 + (_Z1 - _Z0) * t ** S.RC_BOWL_POWER


def bed_radius():
    """Where the funnel dips below the slate bed: the trough ends on this arc."""
    t = ((S.SLATE_TOP_Z - _Z0) / (_Z1 - _Z0)) ** (1.0 / S.RC_BOWL_POWER)
    return _R0 + (_R1 - _R0) * t


def bed_end_x():
    """x (from the receiver axis) where that arc meets the edges of the slate: the channel through the
    funnel wall, and the cheeks of the liner, end square on this line."""
    return -math.sqrt(max(bed_radius() ** 2 - (S.PORT_W / 2) ** 2, 0.0))


def build_bezel(mats, parent):
    zb, top = S.FLOOR_Z - 0.020, S.RC_TOP_Z
    ro, ri, c = S.RC_BEZEL_R_OUT, S.RC_BEZEL_R_IN, S.RC_BEZEL_CHAMFER
    prof = [(ro, zb), (ro, top - c - 0.0014), (ro - 0.0010, top - c - 0.0002),        # vertical wall, soft break
            (ro - c + 0.0002, top - 0.0010), (ro - c - 0.0014, top),                  # pronounced chamfer
            (ri + 0.0030, top), (ri, top - 0.0030),                                   # thin flat top, inner break
            (ri, zb)]
    bm = bmesh.new()
    P.add_lathe(bm, prof, SEG, close=True)
    bezel = P.obj_from_bmesh("Bezel", bm, mats["AnodRed"], parent)
    bm = bmesh.new()
    P.add_box(bm, -0.6, 0.0, -S.PORT_CUT_W / 2, S.PORT_CUT_W / 2, 0.0, 0.3)               # entry trough (the only cut)
    P.boolean(bezel, P.cutter_from_bmesh(bm))
    P.finish(bezel, 12.0, weighted=False)
    bezel.location = (CX, 0.0, 0.0)
    return bezel


def build_bowl(mats, parent):
    top, rc = S.RC_TOP_Z, bed_radius()
    ro = S.RC_BEZEL_R_IN - 0.0015                                   # hairline groove against the bezel
    radii = sorted({round(_R0 + (_R1 - _R0) * i / 12, 6) for i in range(1, 12)} | {round(rc, 6)}, reverse=True)
    prof = [(ro, 0.030), (ro, top), (S.RC_LAND_R_IN, top), (_R1, _Z1)]            # skirt, flat land, crisp break
    prof += [(r, bowl_z(r)) for r in radii]                                       # funnel
    prof += [(_R0, _Z0), (_R0, 0.030)]
    bm = bmesh.new()
    P.add_lathe(bm, prof, SEG, close=True)
    bowl = P.obj_from_bmesh("Bowl", bm, mats["SteelFunnel"], parent)
    # the boss that carries the LED: the land itself, grown in toward the cup at the same height
    # (a teardrop: wide where it leaves the land, round around the LED)
    jx, br = S.RC_JEWEL_X - CX, S.RC_BOSS_R
    boss = [(0.222, -0.070), (0.222, 0.070)]
    boss += [(jx + br * math.cos(math.radians(a)), br * math.sin(math.radians(a))) for a in range(100, 261, 10)]
    assert math.hypot(*boss[0]) < ro - 0.002, "the root of the LED boss must stay on the land"
    bm = bmesh.new()
    P.add_prism(bm, boss, 0.030, top)
    P.boolean(bowl, P.cutter_from_bmesh(bm), "UNION")
    # ... with a round pocket for the LED and its countersink
    rp = S.RC_JEWEL_R + 0.0090
    bm = bmesh.new()
    P.add_lathe(bm, [(0.0, top - 0.013), (rp, top - 0.013), (rp, top + 0.002), (0.0, top + 0.002)], 40,
                matrix=Matrix.Translation((jx, 0.0, 0.0)))
    P.boolean(bowl, P.cutter_from_bmesh(bm))
    P.bevel(bowl, 0.0020, 1, 50.0)
    # the entry trough is cut through the land and the funnel wall, down to the slate bed (after the
    # edge break: where this cut runs out against the funnel its faces taper to nothing, and a bevel
    # there turns into slivers)
    bm = bmesh.new()
    P.add_box(bm, -0.6, bed_end_x(), -S.PORT_CUT_W / 2, S.PORT_CUT_W / 2, S.SLATE_TOP_Z - 0.002, 0.3)
    P.boolean(bowl, P.cutter_from_bmesh(bm))
    P.finish(bowl, 20.0, weighted=False)
    bowl.location = (CX, 0.0, 0.0)
    return bowl


def trim_trough(liner, slate):
    """End the liner and the slate bed on the arc where the funnel takes over."""
    for ob in (liner, slate):
        bm = bmesh.new()
        P.add_prism(bm, P.circle(bed_radius(), SEG, CX, 0.0), 0.0, 0.3)
        P.boolean(ob, P.cutter_from_bmesh(bm))
        if ob is liner:                                     # (two cuts: one self-overlapping cutter leaves slivers)
            bm = bmesh.new()
            P.add_box(bm, CX + bed_end_x() - 0.0015, 0.5, -0.3, 0.3, 0.0, 0.3)
            P.boolean(ob, P.cutter_from_bmesh(bm))
        P.finish(ob)


def cup_profile():
    rf, zf, rd, fz = S.RC_RING_R, S.RC_RING_TOP_Z, S.RC_CUP_R, S.RC_CUP_FLOOR_Z
    prof = [(rf, S.RC_BOWL_BOTTOM_Z - 0.012), (rf, zf - 0.0110),                 # ring wall
            (rf - 0.0090, zf - 0.0012), (rf - 0.0110, zf),                       # broad chamfer
            (rd + 0.0040, zf), (rd + 0.0015, zf - 0.0025),                       # flat flange (rail seat), dish break
            (rd, zf - 0.0130)]                                                   # steep wall of the dish
    r0, z0 = rd, zf - 0.0130
    rc = (r0 * r0 + (z0 - fz) ** 2) / (2 * (z0 - fz))       # sphere through the wall foot and the floor
    zc = fz + rc
    a0 = math.degrees(math.asin((z0 - zc) / rc))
    prof += P.arc_profile(0.0, zc, rc, a0, -90.0, 10)[1:]
    prof[-1] = (0.0, fz)
    return prof, rd + 0.0010


def build_cup(mats, parent):
    prof, r_dish = cup_profile()
    bm = bmesh.new()
    P.add_lathe(bm, prof, 64)
    cup = P.obj_from_bmesh("Cup", bm, mats["Brass"], parent)
    cup.data.materials.append(mats["Champagne"])        # brass ring, satin dish (like the Pulse Core socket)
    for poly in cup.data.polygons:
        if math.hypot(poly.center.x, poly.center.y) < r_dish:
            poly.material_index = 1
    P.finish(cup, 22.0, weighted=False)
    cup.location = (CX, 0.0, 0.0)
    return cup


def build_jewel(mats, parent):
    jx, r, top = S.RC_JEWEL_X, S.RC_JEWEL_R, S.RC_TOP_Z
    rp = r + 0.0085
    m = Matrix.Translation((jx, 0.0, 0.0))
    bm = bmesh.new()
    P.add_lathe(bm, [(rp, top - 0.0128), (rp, top + 0.0004), (rp - 0.0026, top + 0.0004),      # thin flush rim
                     (r, top - 0.0072), (r, top - 0.0128)], 40, close=True, matrix=m)          # countersink
    ring = P.obj_from_bmesh("JewelRing", bm, mats["BrassClamp"], parent)
    P.finish(ring, 25.0, weighted=False)
    bm = bmesh.new()
    P.add_lathe(bm, [(r + 0.0003, top - 0.0100), (r * 0.86, top - 0.0080), (r * 0.5, top - 0.0068), (0.0, top - 0.0063)],
                40, matrix=m)
    lens = P.obj_from_bmesh("CapacitorLED", bm, M.variant(mats, "JewelAmber", "CapacitorLED"), parent)
    P.finish(lens, 60.0, weighted=False)
    return ring, lens


def _mirror(poly, sy):
    """(y, z) outline on the +Y side -> the same outline on side `sy`, still counter-clockwise."""
    return poly if sy > 0 else [(-y, z) for y, z in reversed(poly)]


def build_barrel_base(mats, parent):
    """Flat gunmetal deck in the E notch, and on it two rows of steel pins: a flat foot on the deck,
    then a 45 deg riser up into the flank of the barrel."""
    h = S.TRAY_SIZE / 2
    hw, deck = S.PORT_CUT_W / 2 - 0.002, S.RC_DECK_Z
    bm = bmesh.new()
    P.add_box(bm, S.RC_CHANNEL_START + 0.01, h - 0.0005, -hw, hw, S.NOTCH_Z, deck)
    base = P.obj_from_bmesh("_deck", bm, mats["Heatsink"])
    P.bevel(base, 0.0035, 1)

    za, t = S.RC_BARREL_AXIS_Z, PIN["t"]
    z_top = za + 0.006                                              # the riser ends inside the barrel
    y_in = S.RC_PANE_HW + S.RC_BARREL_R - 0.007
    y_out = y_in + (z_top - (deck + 0.002))                         # 45 deg
    n = t / 2 / math.sqrt(2.0)
    riser = [(y_out - n, deck + 0.002 - n), (y_out + n, deck + 0.002 + n), (y_in + n, z_top + n), (y_in - n, z_top - n)]
    pad = P.box_profile(y_out - 0.003, y_out - 0.003 + PIN["pad"], deck - 0.001, deck + 0.0046, (0, 0, 0.0018, 0))
    bm = bmesh.new()
    for i in range(PIN["count"]):
        x = PIN["x0"] + i * PIN["pitch"]
        for sy in (-1, 1):
            for sec in (riser, pad):
                sec = _mirror(sec, sy)
                P.add_loft(bm, [[(x, y, z) for y, z in sec], [(x + PIN["w"], y, z) for y, z in sec]], cap_start=True, cap_end=True)
    pins = P.obj_from_bmesh("_pins", bm, mats["Steel"])
    out = P.join([base, pins], "BarrelBase")
    out.parent = parent
    P.finish(out, 28.0, weighted=False)
    return out


def _half_section(sy, inset=0.0, n_arc=18):
    """Half-round section of one barrel shell, CCW in (y, z): flat face on the pane, round outside,
    the two corners broken. `inset` offsets the whole outline inward (chamfers, and the bore: the
    same shape, one wall thickness in)."""
    R, za, yf = S.RC_BARREL_R - inset, S.RC_BARREL_AXIS_Z, S.RC_PANE_HW + inset
    lim = math.acos(min(inset / R, 1.0))                # where the arc meets the flat face
    a0 = lim - math.radians(4.0)
    pts = [(S.RC_PANE_HW + R * math.cos(a), za + R * math.sin(a)) for a in (-a0 + 2 * a0 * i / n_arc for i in range(n_arc + 1))]
    zf = R * math.sin(lim) - 0.004
    pts += [(yf, za + zf), (yf, za - zf)]
    return _mirror(pts, sy)


def build_barrel(mats, parent):
    x0, x1, za, R, t = S.RC_BARREL_X0, S.RC_BARREL_X1, S.RC_BARREL_AXIS_Z, S.RC_BARREL_R, S.RC_BARREL_WALL
    bm = bmesh.new()
    bore_faces = []
    for sy in (-1, 1):
        def sec(x, inset):
            return [(x, y, z) for y, z in _half_section(sy, inset)]

        rings = [sec(x0, 0.006), sec(x0 + 0.006, 0.0),                              # breech chamfer (inside the bezel)
                 sec(x1 - 0.0560, 0.0), sec(x1 - 0.0555, 0.004),                    # machined relief groove
                 sec(x1 - 0.0495, 0.004), sec(x1 - 0.0490, 0.0),
                 sec(x1 - 0.0055, 0.0), sec(x1, 0.005),                             # muzzle chamfer
                 sec(x1, t - 0.003), sec(x1 - 0.003, t), sec(x1 - 0.045, t)]        # muzzle face, crown, bore
        n = len(rings[0])
        _, faces = P.add_loft(bm, rings, cap_start=True, cap_end=True)
        bore_faces += faces[(len(rings) - 3) * n:(len(rings) - 1) * n] + [faces[-1]]
    for f in bore_faces:
        f.material_index = 1
    barrel = P.obj_from_bmesh("_rails", bm, mats["AnodRed"])
    barrel.data.materials.append(mats["Bore"])

    # the pane between the two shells: an LED strip cased in tarnished bronze, a hair shy of the crest
    top = S.RC_BLADE_TOP_Z
    bm = bmesh.new()
    P.add_box(bm, x0 + 0.004, x1 - 0.0030, -S.RC_PANE_HW + 0.0004, S.RC_PANE_HW - 0.0004, za - R, top)
    pane = P.obj_from_bmesh("_pane", bm, mats["BronzeTarnish"])
    P.bevel(pane, 0.0015, 1)
    out = P.join([barrel, pane], "Barrel")
    out.parent = parent
    P.finish(out, 30.0, weighted=False)

    # its LED: along the top edge and down the muzzle face (flush with the bronze)
    bm = bmesh.new()
    lw = S.RC_PANE_LED_HW
    P.add_box(bm, x0 + 0.020, x1 - 0.0030, -lw, lw, top - 0.002, top + 0.0005)
    P.add_box(bm, x1 - 0.0050, x1 - 0.0025, -lw, lw, za - R + 0.012, top + 0.0005)
    glow = P.obj_from_bmesh("BarrelGlow", bm, M.variant(mats, "EnergyGold", "BarrelGlow"), parent)
    P.finish(glow, 30.0, weighted=False)
    return out, glow


def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    o["Tray"] = P.build_base_tray(mats, ports=("W", "E"), channel_start=S.RC_CHANNEL_START,
                                  well_radius=S.RC_WELL_R, floor_material="CeramicFloorBlush", parent=root)
    o["TroughLiner"], o["TroughSlate"] = P.build_trough(mats, IN_PORT, -(CX + bed_end_x()) - 0.020, parent=root)   # runs past the arc, then trimmed
    trim_trough(o["TroughLiner"], o["TroughSlate"])
    o["Rails"] = P.build_rails(mats, P.port_path(S.RC_RAIL_STOP - S.RC_CX), ("cap", "cap"), parent=root)
    P.rotate_mesh_z(o["Rails"], S.PORT_ANGLE[IN_PORT])
    o["Bezel"] = build_bezel(mats, root)
    o["Bowl"] = build_bowl(mats, root)
    o["Cup"] = build_cup(mats, root)
    o["JewelRing"], o["CapacitorLED"] = build_jewel(mats, root)
    o["BarrelBase"] = build_barrel_base(mats, root)
    o["Barrel"], o["BarrelGlow"] = build_barrel(mats, root)
    bpy.context.view_layer.update()
    return o


def metadata():
    return dict(path=path().to_json(),
                anchors=dict(cup=[S.RC_CX, 0.0, S.RC_MARBLE_REST_Z - S.MARBLE_R], cupFloorZ=S.RC_CUP_FLOOR_Z + 0.001,
                             cupRimR=S.RC_CUP_R, cupRimZ=S.RC_CUP_RIM_Z, ringR=S.RC_RING_R,
                             jewel=[S.RC_JEWEL_X, 0.0, S.RC_TOP_Z], jewelR=S.RC_JEWEL_R,
                             muzzle=[S.RC_BARREL_X1, 0.0, S.RC_BARREL_AXIS_Z], muzzleDir=[1.0, 0.0, 0.0],
                             barrelStart=S.RC_BARREL_X0, barrelR=S.RC_BARREL_R, barrelWall=S.RC_BARREL_WALL,
                             bladeTopZ=S.RC_BLADE_TOP_Z, bedRadius=round(bed_radius(), 5)))
