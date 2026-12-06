"""Pulse Core tile, built on the shared kit (spec.py / parts.py).

Node hierarchy (all names are stable animation handles):

    PulseCore
      Tray          ceramic shell (+ tinted floor inlay material)
      TroughLiner   brushed steel U-channel
      TroughSlate   dark slate bed
      Ring          two-zone stepped ring: dark gunmetal land + bevelled wall, lathe-brushed steel
                    collar, conical inner wall (the plunger bore is drilled into that wall, the
                    outer silhouette is never broken), cut only by the exit trough
      Coil          } the kit's producer bowl (parts.build_core_bowl): concentric copper windings on
      Socket        } a concave cone + steel skirt, round the two-tier golden dish + marble cup
      Plunger       brass kicker, origin at its base, travels along +X
      Heatsink      machined block, rounded ribs wrapping over both short ends
      LEDs          two recessed warm status dots
      Rails         copper exit rails
      Marble        amber glass orb, origin at its centre
"""
import math

import bmesh
import bpy
from mathutils import Matrix

import materials as M
import parts as P
import spec as S

TILE = dict(
    name="pulse_core", root="PulseCore", title="Pulse Core", kind="source",
    ports=("E",),                           # one exit
    ao_size=2048,
    no_ao={"Marble", "LEDs"},               # dynamic / emissive parts: no UVs, no AO
    lathe_uv={"Coil", "Socket"},            # revolved parts: top-down disc island + unrolled wall strips
    movers={"Plunger"},
    warm_parts={"Coil", "Rails", "Socket", "Plunger"},
    # relative texel density in the shared atlas: the mechanism is where the crevices are
    uv_density={"Tray": 0.80, "TroughSlate": 1.25, "TroughLiner": 1.2, "Ring": 1.6, "Coil": 1.5,
                "Socket": 1.5, "Plunger": 1.7, "Heatsink": 1.5, "Rails": 1.6},
    casters=["Tray", "Ring", "Heatsink", "Rails", "Plunger", "Marble", "TroughLiner", "Coil"],
    kit={"Gunmetal": dict(spin=0.60)},      # here the gunmetal is a lathe-turned ring round the tile axis
)

EXIT_PORT = "E"
CHANNEL_START = 0.150      # trough begins under the coil
RAIL_START = 0.168         # rail noses tuck into the coil's outer turns
PLUNGER_BASE_X = -0.252    # hidden inside the ring body
LED_POS = ((-0.378, 0.050), (-0.350, -0.055))
SCREW_POS = (-0.316, 0.058)


def build_ring(mats, parent, bore=True):
    """Lathed two-zone ring. Profile walk: up the outer wall, across the top, down the bore.

    bore=False leaves the inner wall whole (the Heavy Core's yoke rides over the ring, not through it)."""
    zb = S.FLOOR_Z - 0.004
    top, ro, c = S.PC_RING_TOP_Z, S.PC_RING_R_OUT, S.PC_RING_CHAMFER
    li, ci, wb = S.PC_RING_LAND_IN, S.PC_COLLAR_IN, S.PC_WALL_BASE_R
    cz = top - S.PC_COLLAR_DROP
    gz = S.PC_GROOVE_Z
    prof = [
        (ro, zb), (ro, top - c - 0.0020),            # bold outer wall
        (ro - 0.0012, top - c),                      # soft break
        (ro - c, top - 0.0012),                      # wide bevel
        (ro - c - 0.0020, top),                      # soft break
        (li + 0.0016, top),                          # dark flat land
        (li, top - 0.0016),                          # crisp inner edge
        (li, cz),                                    # step down to the collar
        (ci + 0.0022, cz - 0.0016),                  # pewter collar (barely dished)
        (ci, cz - 0.0036),                           # collar lip
        (wb, gz + 0.0080),                           # conical inner wall, overhanging the coil
        (wb, gz),                                    # foot
        (S.PC_COIL_R_OUT + 0.0008, gz),              # recessed shadow ring
        (S.PC_COIL_R_OUT + 0.0008, zb),
    ]
    bm = bmesh.new()
    P.add_lathe(bm, prof, 96, close=True)
    ring = P.obj_from_bmesh("Ring", bm, mats["Gunmetal"], parent)

    # exit gap: the trough runs straight through the ring
    bm = bmesh.new()
    P.add_box(bm, 0.0, 0.5, -S.PORT_CUT_W / 2, S.PORT_CUT_W / 2, 0.0, 0.3)
    P.boolean(ring, P.cutter_from_bmesh(bm))
    # blind bore for the plunger, drilled into the inner wall only (back-left = -X)
    if bore:
        bm = bmesh.new()
        r = S.PC_PLUNGER_R + 0.0018
        P.add_lathe(bm, [(0.0, 0.150), (r, 0.150), (r, 0.268), (0.0, 0.268)], 24,
                    matrix=Matrix.Translation((0, 0, S.PC_PLUNGER_Z)) @ Matrix.Rotation(math.pi, 4, "Z") @ P.LATHE_ALONG_X)
        P.boolean(ring, P.cutter_from_bmesh(bm))

    # two-zone finish: dark anodised body, lathe-brushed steel collar
    ring.data.materials.append(mats["SteelFunnel"])
    slots = list(ring.data.materials)          # (the exact boolean may leave an empty slot behind)
    pewter, bore = slots.index(mats["SteelFunnel"]), slots.index(mats["Gunmetal"])
    for poly in ring.data.polygons:
        rad = math.hypot(poly.center.x, poly.center.y)
        if ci - 0.0005 < rad < li - 0.0002 and cz - 0.0045 < poly.center.z < cz + 0.0005 and poly.normal.z > 0.5:
            poly.material_index = pewter
        elif wb - 0.0005 < rad < ci and gz + 0.004 < poly.center.z < cz - 0.003 and 0.1 < poly.normal.z < 0.8:
            poly.material_index = bore          # the cone that mirrors the copper coil: the ring's own gunmetal
    # hard profile edges: flat land + faceted bevels read as machined, not bulbous
    P.finish(ring, 12.0, weighted=False)
    return ring


def build_plunger(mats, parent):
    """Brass kicker: barrel, relief groove, rounded nozzle. Local +X is the stroke axis."""
    r = S.PC_PLUNGER_R
    rh = r - 0.0030                     # nozzle head
    prof = [(r, 0.0), (r, 0.1040), (r - 0.0025, 0.1065), (0.0175, 0.1075), (0.0175, 0.1135),
            (rh - 0.0025, 0.1145), (rh, 0.1170), (rh, 0.1370)]
    prof += [(rh - 0.0060 * (1 - math.cos(math.radians(a))), 0.1370 + 0.0060 * math.sin(math.radians(a)))
             for a in (22.5, 45, 67.5, 90)]
    prof.append((0.0, 0.1430))
    bm = bmesh.new()
    P.add_lathe(bm, prof, 32, matrix=P.LATHE_ALONG_X)
    pl = P.obj_from_bmesh("Plunger", bm, mats["Brass"], parent)
    P.finish(pl, 20.0, weighted=False)
    pl.location = (PLUNGER_BASE_X, 0.0, S.PC_PLUNGER_Z)
    return pl


def _rib_comb(bm, d, sy, yc, n_ribs=9, rib_w=0.0085, round_r=0.024, slot_d=0.030, c_rib=0.0017,
              c_x0=0.004, c_x1=0.0055):
    """Rounded cooling ribs on one short end (sy = +1 / -1) of the heatsink.

    Every rib is a chamfered strip swept along the end profile (top -> quarter round ->
    end face), so each one carries its own highlight over the rounded edge.
    """
    x0, x1, z0, z1 = d["x0"], d["x1"], d["z0"], d["z1"]
    ye = d["y1"]                                    # authored for the +Y end, mirrored by sy
    slot_w = (x1 - x0 - n_ribs * rib_w) / (n_ribs - 1)
    path = [((yc, z1), (0.0, 1.0)), ((ye - round_r, z1), (0.0, 1.0))]
    for i in range(1, 6):
        a = math.radians(90 - 15 * i)
        path.append(((ye - round_r + round_r * math.cos(a), z1 - round_r + round_r * math.sin(a)),
                     (math.cos(a), math.sin(a))))
    path += [((ye, z1 - round_r), (1.0, 0.0)), ((ye, z0), (1.0, 0.0))]

    def vert(x, pt, nrm, depth, floor=False):
        y, z = pt
        if floor:
            y, z = min(y, ye - slot_d), min(z, z1 - slot_d)
        else:
            y, z = y - nrm[0] * depth, z - nrm[1] * depth
        return bm.verts.new((x, sy * y, z))

    def quad(a, b, c, e):
        vs = (a, b, c, e) if sy > 0 else (e, c, b, a)
        if len({v.co.copy().freeze() for v in vs}) == 4:
            return bm.faces.new(vs)
        return None

    crest_faces = []
    prev_floor = None
    for k in range(n_ribs):
        xa = x0 + k * (rib_w + slot_w)
        xb = xa + rib_w
        cl = c_x0 if k == 0 else c_rib
        cr = c_x1 if k == n_ribs - 1 else c_rib
        rows = []
        for pt, nrm in path:
            rows.append([vert(xa, pt, nrm, 0, floor=True), vert(xa, pt, nrm, cl), vert(xa + cl, pt, nrm, 0),
                         vert(xb - cr, pt, nrm, 0), vert(xb, pt, nrm, cr), vert(xb, pt, nrm, 0, floor=True)])
        for r0, r1 in zip(rows, rows[1:]):
            for j in range(5):
                if (k == 0 and j == 0) or (k == n_ribs - 1 and j == 4):
                    continue                        # outer flanks are closed by the side caps below
                f = quad(r0[j], r0[j + 1], r1[j + 1], r1[j])
                if f is not None and 1 <= j <= 3:
                    crest_faces.append(f)
        if prev_floor is not None:                  # slot floor between this rib and the previous one
            for (a0, a1), (b0, b1) in zip(zip(prev_floor, prev_floor[1:]), zip([r[0] for r in rows], [r[0] for r in rows][1:])):
                quad(a0, b0, b1, a1)
        prev_floor = [r[5] for r in rows]
        if k in (0, n_ribs - 1):                    # full-height side cap
            j, x = (1, xa) if k == 0 else (4, xb)
            ring = [r[j] for r in rows] + [bm.verts.new((x, sy * yc, z0))]
            if (k == 0) != (sy > 0):
                ring.reverse()
            bm.faces.new(ring)
    return crest_faces


def build_heatsink(mats, parent):
    """Compact machined gunmetal block; rounded ribs wrap over the top edge of both short ends."""
    d = S.PC_HEATSINK
    fin_len = 0.043
    yc = d["y1"] - fin_len
    c0, c1 = 0.004, 0.0055              # long-edge chamfers (-X side / camera-facing +X side)
    bm = bmesh.new()
    sec = [(d["x0"], d["z0"]), (d["x0"], d["z1"] - c0), (d["x0"] + c0, d["z1"]),
           (d["x1"] - c1, d["z1"]), (d["x1"], d["z1"] - c1), (d["x1"], d["z0"])]
    # (x, z) section extruded along Y: prism authored as (u, v, w) -> (x=u, y=w, z=v)
    m = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    P.add_prism(bm, list(reversed(sec)), -yc, yc, m)
    hs = P.obj_from_bmesh("Heatsink", bm, mats["Heatsink"], parent)

    # recesses: two LED pockets, a service screw, one fine seam along the top
    bm = bmesh.new()
    z1 = d["z1"]
    for x, y in LED_POS:
        P.add_prism(bm, P.circle(0.0088, 20, x, y), z1 - 0.0024, z1 + 0.02)
    P.add_prism(bm, P.circle(0.0068, 16, *SCREW_POS), z1 - 0.0090, z1 + 0.02)
    P.add_box(bm, d["x0"] + 0.0215, d["x0"] + 0.0229, -yc - 0.01, yc + 0.01, z1 - 0.0016, z1 + 0.02)
    P.boolean(hs, P.cutter_from_bmesh(bm))

    bm = bmesh.new()
    bm.from_mesh(hs.data)
    hs.data.materials.append(mats["Steel"])       # bare machined crests on the anodised block
    rib = list(hs.data.materials).index(mats["Steel"])
    for sy in (1, -1):
        for f in _rib_comb(bm, d, sy, yc, c_x0=c0, c_x1=c1):
            f.material_index = rib
    bm.to_mesh(hs.data)
    bm.free()
    P.finish(hs, 28.0, weighted=False)

    bm = bmesh.new()
    for x, y in LED_POS:
        P.add_lathe(bm, [(0.0080, z1 - 0.0030), (0.0080, z1 - 0.0012), (0.0062, z1 - 0.0006), (0.0, z1 - 0.0004)],
                    20, matrix=Matrix.Translation((x, y, 0.0)))
    leds = P.obj_from_bmesh("LEDs", bm, mats["LEDAmber"], parent)
    P.finish(leds, 50.0, weighted=False)
    return hs, leds


def build(mats=None, procedural=True, with_marble=True):
    """Build the whole tile at the world origin. Returns {name: object}."""
    mats = mats or M.make_materials(procedural)
    root = P.new_empty("PulseCore")
    o = {"PulseCore": root}
    o["Tray"] = P.build_base_tray(mats, ports=(EXIT_PORT,), channel_start=CHANNEL_START,
                                  well_radius=S.PC_RING_R_OUT - 0.010, parent=root)
    o["TroughLiner"], o["TroughSlate"] = P.build_trough(mats, EXIT_PORT, CHANNEL_START, parent=root)
    o["Ring"] = build_ring(mats, root)
    o["Coil"], o["Socket"] = P.build_core_bowl(mats, root, windings=procedural)      # the shared producer bowl
    o["Plunger"] = build_plunger(mats, root)
    o["Heatsink"], o["LEDs"] = build_heatsink(mats, root)
    o["Rails"] = P.build_exit_rails(mats, EXIT_PORT, RAIL_START, parent=root)
    if with_marble:
        o["Marble"] = P.build_marble(mats, (0.0, 0.0, S.PC_MARBLE_REST_Z), parent=root)
    return o


def path():
    """Tile centre -> E port (the marble is kicked out of the cup, over the coil, onto the rails)."""
    return P.port_path(0.0)


def metadata():
    return dict(path=path().to_json(),
                anchors=dict(marbleRest=[0.0, 0.0, S.PC_MARBLE_REST_Z], railStart=RAIL_START,
                             hopZ=S.PC_COIL_OUT_Z + S.MARBLE_R + 0.008,
                             leds=[[x, y, S.PC_HEATSINK["z1"]] for x, y in LED_POS],
                             socketR=S.PC_SOCKET_R, socketRimZ=S.PC_SOCKET_RIM_Z,
                             plungerAxis=[1.0, 0.0, 0.0]))
