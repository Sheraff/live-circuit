"""Resonator (concept: resonator.jpg): the kit's first multi-cell piece, a 1 x 3 bar.

Three cells in a row along Y, one origin (the centre cell's): spec.RS_CELLS. Each cell has its own
standard tray, a hairline seam apart; what makes them one piece is the pair of couplers that bridge
the two seams.

    Resonator
      Tray             three ceramic shells in one mesh: ivory basins under the wings, a cream one
                       under the core (CeramicFloorCream)
      TroughLiner      brushed steel U-channels: port plane to port plane in the wings; in the core,
      TroughSlate      from the lip of the bowl (which takes a round bite out of both) to the E port
      Rails            the wings' through rails + the core's exit rails, which start outside the bowl
      ArchLeft/Right   pickup arch over a wing's track: two thin steel flanges (a true half circle),
                       two steel feet on the tray floor, a terminal block on the inner foot, a dark
                       screw at each flange end
      Arch*Coil        the turns: round copper bars between the flanges         (material Arch*Wind)
      Arch*LED         amber arc on both outward flange faces                   (material Arch*Glow)
      CouplerLeft/Right  two brass rods from the terminal over both tray rims into the bezel wall,
                       each with an open copper spring in two sections          (material Coupler*Wind)
                       and, between the sections, a gunmetal clamp on a steel saddle that stands on
                       both rims, over the seam
      Coupler*LED      amber bar on top of the clamp                            (material Coupler*Glow)
      Bezel            dark gunmetal ring with a bright chamfer, cut by the exit trough
      Lugs             four steel clamp lugs on the diagonals
      CoreRingLED      the amber inner rim of the bezel + a slot on each lug    (material CoreRingGlow)
      CoreCoil         the bowl: a spiral coil (analytic windings) lining a dish (material CoreCoilWind)
                       whose lip is flush with the slate bed of the exit: no step, nothing cuts the copper
      Socket           the Pulse Core's golden dish at the bottom of the bowl: where the induced orb appears

Left is the cell at y = -1, right the one at y = +1; marbles run W -> E through both wings, and the
induced one leaves the core the same way.
"""
import math

import bmesh
import bpy
from mathutils import Matrix

import materials as M
import parts as P
import pulse_core as PC
import spec as S

LEFT, CORE, RIGHT = S.RS_CELLS
PORTS = (dict(cell=LEFT, side="W", role="in"), dict(cell=LEFT, side="E", role="out"),
         dict(cell=CORE, side="E", role="out"),
         dict(cell=RIGHT, side="W", role="in"), dict(cell=RIGHT, side="E", role="out"))
SIDES = (("Left", LEFT, False), ("Right", RIGHT, True))     # name, cell, built mirrored (its inner side is -Y)
LEDS = {"ArchLeftLED", "ArchRightLED", "CouplerLeftLED", "CouplerRightLED", "CoreRingLED"}

TILE = dict(
    name="resonator", root="Resonator", kind="resonator", title="Resonator",
    cells=S.RS_CELLS, ports=PORTS,
    ao_size=2048,
    no_ao=set(LEDS), lathe_uv={"CoreCoil", "Socket"}, movers=set(),
    warm_parts={"Rails", "ArchLeftCoil", "ArchRightCoil", "CouplerLeft", "CouplerRight", "CoreCoil", "Socket"},
    uv_density={"Tray": 0.62, "TroughSlate": 0.9, "TroughLiner": 0.9, "Rails": 1.1, "ArchLeft": 1.3, "ArchRight": 1.3,
                "ArchLeftCoil": 1.0, "ArchRightCoil": 1.0, "CouplerLeft": 1.0, "CouplerRight": 1.0,
                "Bezel": 1.4, "Lugs": 1.3, "CoreCoil": 1.3, "Socket": 1.3},
    casters=["Tray", "Rails", "TroughLiner", "ArchLeft", "ArchRight", "ArchLeftCoil", "ArchRightCoil",
             "CouplerLeft", "CouplerRight", "Bezel", "Lugs", "CoreCoil"],
)

A, F, TM, ROD, SPR, CL, BZ, CO, LG = S.RS_ARCH, S.RS_FOOT, S.RS_TERMINAL, S.RS_ROD, S.RS_SPRING, S.RS_CLAMP, S.RS_BEZEL, S.RS_COIL, S.RS_LUG
SOCKET_RIM_Z = S.PC_SOCKET_RIM_Z + S.RS_SOCKET_LIFT
ROD_END = math.sqrt(BZ["ro"] ** 2 - ROD["x"] ** 2)          # where a rod meets the bezel wall, from the core's centre


def wing_path(cell):
    return P.through_path(cell)


def core_path():
    """Core centre -> its E port (the orb is lifted out of the dish, over the coil, onto the rails)."""
    return P.port_path(0.0)


# ------------------------------------------------------------------ track
def build_track(mats, root):
    """Three trays, three troughs, three pairs of rails: built per cell, joined per kind."""
    trays = [P.build_base_tray(mats, ports=("E",), channel_start=S.RS_CHANNEL_START, well_radius=BZ["ro"] - 0.010, well_z=S.RS_WELL_Z,
                               floor_material="CeramicFloorCream", parent=root, name="_tray")]
    liners, slates, rails = [], [], []
    # the bowl takes a round bite out of the bed, which ends on its lip; the liner starts inside the bezel's wall,
    # where its two lips first clear the bowl
    li, spare = P.build_trough(mats, "E", S.RS_LINER_START, parent=root, name="_trough")
    bpy.data.objects.remove(spare, do_unlink=True)
    spare, sl = P.build_trough(mats, "E", S.RS_CHANNEL_START, parent=root, name="_trough")
    bpy.data.objects.remove(spare, do_unlink=True)
    bm = bmesh.new()
    P.add_prism(bm, P.circle(CO["r_out"] + 0.0005, 96), 0.0, 0.4)
    P.boolean(sl, P.cutter_from_bmesh(bm))
    P.finish(sl)
    liners.append(li), slates.append(sl)
    rails.append(P.build_exit_rails(mats, "E", S.RS_RAIL_START, parent=root, name="_rails"))
    for cell in (LEFT, RIGHT):
        trays.append(P.to_cell(P.build_base_tray(mats, ports=("E",), channel_start=-0.6, floor_material="CeramicFloorIvory",
                                                 parent=root, name="_tray"), cell))
        li, sl = P.build_trough_along(mats, wing_path(cell), (True, True), parent=root, name="_trough")
        liners.append(li), slates.append(sl)
        rails.append(P.build_rails(mats, wing_path(cell), ("cap", "cap"), parent=root, name="_rails"))
    return dict(Tray=P.join_finished(trays, "Tray"), TroughLiner=P.join_finished(liners, "TroughLiner"),
                TroughSlate=P.join_finished(slates, "TroughSlate"), Rails=P.join_finished(rails, "Rails"))


# ------------------------------------------------------------------ wings
def _arc_rings(profile, zc, a0, a1, n):
    """Sections of a part of a half ring in the YZ plane (angles from the -Y foot, degrees); profile (rho, x)."""
    out = []
    for i in range(n + 1):
        t = math.radians(a0 + (a1 - a0) * i / n)
        out.append([(x, -rho * math.cos(t), zc + rho * math.sin(t)) for rho, x in profile])
    return out


def _flange_x():
    """x extents of the two flanges (back, front) and of the bars between them."""
    h, t = A["depth"] / 2, A["flange"]
    return (-h, -h + t), (h - t, h), (-h + t, h - t)


def build_arch(mats, root, name, cell, mirror):
    """One pickup arch in its cell's own frame, coupler side = +Y; `mirror` builds the other wing's."""
    back, front, span = _flange_x()
    ri, ro, zc = A["ri"], A["ro"], A["cz"]
    out = {}

    # --- steel: two flanges, standing in the feet
    bm = bmesh.new()
    for xa, xb in (back, front):
        P.add_loft(bm, P.arch_rings(P.box_profile(ri, ro, xa, xb, 0.0032), zc, F["z1"] - 0.006, segments=40), cap_start=True, cap_end=True)
    frame = P.obj_from_bmesh("_frame", bm, mats["ResonSteel"])
    bm = bmesh.new()
    for sy in (-1, 1):
        ya, yb = sorted((sy * F["y0"], sy * F["y1"]))
        P.add_prism(bm, P.chamfered_rect(-F["hx"], F["hx"], ya, yb, F["chamfer"]), F["z0"], F["z1"])
    P.add_prism(bm, P.chamfered_rect(-TM["hx"], TM["hx"], TM["y0"], TM["y1"], 0.006), F["z1"] - 0.002, TM["z1"])
    feet = P.obj_from_bmesh("_feet", bm, mats["WallSteel"])
    P.bevel(feet, 0.0045, 1)
    # one dark screw through each flange end, on the outward face
    rho, a = (ri + ro) / 2, math.radians(A["screw_deg"])
    screws = P.build_socket_screws(mats, [P.face_matrix((x, sy * rho * math.cos(a), zc + rho * math.sin(a)), (nx, 0.0, 0.0))
                                          for x, nx in ((back[0], -1.0), (front[1], 1.0)) for sy in (-1, 1)],
                                   head_r=0.0085, head_h=0.0038, material="Bore", name="_screws")
    arch = P.join([frame, feet, screws], "Arch" + name)
    arch.parent = root
    P.to_cell(arch, cell, mirror)
    P.finish(arch, 32.0, weighted=False)
    out["Arch" + name] = arch

    # --- the turns: round copper bars from flange to flange
    bm = bmesh.new()
    for k in range(1, A["bars"] + 1):
        t = math.pi * k / (A["bars"] + 1)
        P.add_lathe(bm, [(A["bar_r"], span[0] - 0.003), (A["bar_r"], span[1] + 0.003)], 12,
                    matrix=Matrix.Translation((0.0, -A["bar_rho"] * math.cos(t), zc + A["bar_rho"] * math.sin(t))) @ P.LATHE_ALONG_X)
    coil = P.obj_from_bmesh(f"Arch{name}Coil", bm, M.variant(mats, "ResonCopper", f"Arch{name}Wind"), root)
    P.to_cell(coil, cell, mirror)
    P.finish(coil, 50.0, weighted=False)
    out[f"Arch{name}Coil"] = coil

    # --- amber arc on both outward faces, along the inner edge of the flange, from screw to screw
    bm = bmesh.new()
    a0 = A["screw_deg"] + 6.5
    for x_in, x_out in ((back[0] + 0.002, back[0] - 0.0010), (front[1] - 0.002, front[1] + 0.0010)):
        xa, xb = sorted((x_in, x_out))
        P.add_solid(bm, lambda tmp: P.add_loft(tmp, _arc_rings(P.box_profile(A["led"][0], A["led"][1], xa, xb), zc, a0, 180.0 - a0, 44),
                                               cap_start=True, cap_end=True))
    led = P.obj_from_bmesh(f"Arch{name}LED", bm, M.variant(mats, "ResonAmber", f"Arch{name}Glow"), root)
    P.to_cell(led, cell, mirror)
    P.finish(led, 50.0, weighted=False)
    out[f"Arch{name}LED"] = led
    return out


def _capsule(cx, cy, hl, hw, n=6):
    """CCW capsule outline, long axis along X."""
    pts = [(cx + hl - hw + hw * math.cos(math.radians(a)), cy + hw * math.sin(math.radians(a))) for a in (-90 + 180 * i / (2 * n) for i in range(2 * n + 1))]
    return pts + [(cx - hl + hw + hw * math.cos(math.radians(a)), cy + hw * math.sin(math.radians(a))) for a in (90 + 180 * i / (2 * n) for i in range(2 * n + 1))]


def _add_spring(bm, x, z, y0, y1, seg=12, sides=6):
    """Open coil spring round a rod along Y: a round wire swept along a helix, capped at both ends."""
    R, w, pitch = SPR["mean_r"], SPR["wire_r"], SPR["pitch"]
    n = max(seg, int(round((y1 - y0 - 2 * w) / pitch * seg)))
    rings = []
    for i in range(n + 1):
        a = 2 * math.pi * i / seg
        ca, sa, yc = math.cos(a), math.sin(a), y0 + w + (y1 - y0 - 2 * w) * i / n
        rings.append([(x + (R + w * math.cos(b)) * ca, yc + w * math.sin(b), z + (R + w * math.cos(b)) * sa)
                      for b in (2 * math.pi * (j + 0.5) / sides for j in range(sides))])
    P.add_solid(bm, lambda tmp: P.add_loft(tmp, rings, cap_start=True, cap_end=True))


def build_coupler(mats, root, name, cell, mirror):
    """One coupler in its wing's own frame, running +Y from the terminal to the core's bezel."""
    y_end = S.TILE_SIZE - ROD_END + 0.012                       # a little way into the bezel wall
    parts = []
    # brass rods, a collar where each leaves the terminal and where each spring ends
    bm = bmesh.new()
    for sx in (-1, 1):
        prof = [(0.0, TM["y1"] - 0.02), (ROD["r"], TM["y1"] - 0.02)]
        for ya, yb in ((TM["y1"], SPR["a"][0] - 0.001), (SPR["a"][1] + 0.001, CL["y0"] + 0.002), (CL["y1"] - 0.002, SPR["b"][0] - 0.001),
                       (SPR["b"][1] + 0.001, SPR["b"][1] + 0.007)):
            prof += [(ROD["r"], ya), (ROD["collar_r"], ya), (ROD["collar_r"], yb - 0.0015), (ROD["collar_r"] - 0.0015, yb), (ROD["r"], yb)]
        prof += [(ROD["r"], y_end), (0.0, y_end)]
        P.add_solid(bm, lambda tmp: P.add_lathe(tmp, prof, 16, matrix=Matrix.Translation((sx * ROD["x"], 0.0, ROD["z"])) @ P.LATHE_ALONG_Y))
    parts.append(P.obj_from_bmesh("_rods", bm, mats["ResonBrass"]))
    # open copper springs, two sections per rod
    bm = bmesh.new()
    for sx in (-1, 1):
        for y0, y1 in (SPR["a"], SPR["b"]):
            _add_spring(bm, sx * ROD["x"], ROD["z"], y0, y1)
    parts.append(P.obj_from_bmesh("_springs", bm, M.variant(mats, "ResonCopper", f"Coupler{name}Wind")))
    # the clamp: a steel saddle on both rims, a gunmetal cap over the rods
    zs = CL["z0"] + CL["base"]
    bm = bmesh.new()
    P.add_prism(bm, P.chamfered_rect(-CL["hx"] - 0.007, CL["hx"] + 0.007, CL["y0"] - 0.004, CL["y1"] + 0.004, 0.008), CL["z0"], zs)
    saddle = P.obj_from_bmesh("_saddle", bm, mats["WallSteel"])
    P.bevel(saddle, 0.0035, 1)
    bm = bmesh.new()
    P.add_tapered_prism(bm, lambda i: P.chamfered_rect(-CL["hx"] + i, CL["hx"] - i, CL["y0"] + i, CL["y1"] - i, CL["chamfer"]), zs - 0.001, CL["z1"], 0.007)
    cap = P.obj_from_bmesh("_cap", bm, mats["AccelGunmetal"])
    cap.data.materials.append(mats["Bore"])
    bm = bmesh.new()                                            # shallow pocket the tell-tale sits in
    yc = (CL["y0"] + CL["y1"]) / 2
    P.add_prism(bm, _capsule(0.0, yc, CL["led_hx"] + 0.004, CL["led_hy"] + 0.004), CL["z1"] - 0.003, CL["z1"] + 0.01)
    P.boolean(cap, P.cutter_from_bmesh(bm))
    bore = list(cap.data.materials).index(mats["Bore"])
    for poly in cap.data.polygons:
        if poly.center.z < CL["z1"] - 0.0005 and abs(poly.center.x) < CL["led_hx"] + 0.005 and abs(poly.center.y - yc) < CL["led_hy"] + 0.005:
            poly.material_index = bore
    parts += [saddle, cap]
    coupler = P.join(parts, "Coupler" + name)
    coupler.parent = root
    P.to_cell(coupler, cell, mirror)
    P.finish(coupler, 40.0, weighted=False)

    bm = bmesh.new()
    P.add_prism(bm, _capsule(0.0, yc, CL["led_hx"], CL["led_hy"]), CL["z1"] - 0.0035, CL["z1"] - 0.0008)
    led = P.obj_from_bmesh(f"Coupler{name}LED", bm, M.variant(mats, "ResonAmber", f"Coupler{name}Glow"), root)
    P.to_cell(led, cell, mirror)
    P.finish(led, 50.0, weighted=False)
    return {"Coupler" + name: coupler, f"Coupler{name}LED": led}


# ------------------------------------------------------------------- core
def _exit_gap():
    bm = bmesh.new()
    P.add_box(bm, 0.0, 0.5, -S.RS_EXIT_GAP, S.RS_EXIT_GAP, 0.0, 0.4)
    return P.cutter_from_bmesh(bm)


def _rim_cone(inset_a, inset_b):
    """The bezel's conical inner rim as (r, z) end points, pushed `inset` along its inward normal."""
    a, b = (BZ["land_in"], BZ["top"] - 0.0015), (BZ["led_in"], BZ["led_z"])
    dr, dz = a[0] - b[0], a[1] - b[1]
    ln = math.hypot(dr, dz)
    n = (-dz / ln, dr / ln)
    return [(p[0] + n[0] * i, p[1] + n[1] * i) for p, i in ((a, inset_a), (b, inset_b))]


def build_bezel(mats, root):
    """Lathed ring: vertical wall, bright chamfer, dark land, conical inner rim; cut by the exit trough."""
    zb, top, ro, c = S.FLOOR_Z - 0.004, BZ["top"], BZ["ro"], BZ["chamfer"]
    gz = CO["out_z"] - 0.006                                   # a shadow line between its wall and the lip of the bowl
    zi = gz - 0.010                                            # inside the well it goes on down: the walls of the gap stand in the bed
    prof = [(ro, zb), (ro, top - c - 0.0015), (ro - 0.0012, top - c),      # wall, soft break
            (ro - c, top - 0.0012), (ro - c - 0.0015, top),               # bright chamfer
            (BZ["land_in"] + 0.0015, top), (BZ["land_in"], top - 0.0015),  # dark flat land, crisp inner edge
            (BZ["led_in"], BZ["led_z"]),                                   # conical rim (under the amber ring)
            (BZ["wall_base"], BZ["led_z"] - 0.006), (BZ["wall_base"], gz),
            (CO["r_out"] + 0.0008, gz), (CO["r_out"] + 0.0008, zi), (ro - 0.014, zi), (ro - 0.014, zb)]
    bm = bmesh.new()
    P.add_lathe(bm, prof, 96, close=True)
    ring = P.obj_from_bmesh("Bezel", bm, mats["Gunmetal"], root)
    P.boolean(ring, _exit_gap())
    ring.data.materials.append(mats["ResonRim"])
    rim = list(ring.data.materials).index(mats["ResonRim"])
    for poly in ring.data.polygons:
        rad = math.hypot(poly.center.x, poly.center.y)
        if ro - c - 0.002 < rad < ro and poly.center.z > top - c - 0.002 and 0.2 < poly.normal.z < 0.95:
            poly.material_index = rim
    P.finish(ring, 12.0, weighted=False)
    return ring


def build_lugs(mats, root):
    """Four L-shaped clamp lugs on the diagonals: a plate on the land, a leg down to the tray floor."""
    z0, z1, zf = BZ["top"] - 0.001, BZ["top"] + LG["plate"], S.FLOOR_Z - 0.003
    sec = [(LG["r_in"], z0), (BZ["ro"] + 0.0012, z0), (BZ["ro"] + 0.0012, zf), (LG["r_out"], zf), (LG["r_out"], z1), (LG["r_in"], z1)]
    lugs = []
    for deg in LG["angles"]:
        bm = bmesh.new()
        P.add_section_y(bm, sec, -LG["hw"], LG["hw"])
        lug = P.obj_from_bmesh("_lug", bm, mats["WallSteel"])
        P.bevel(lug, 0.0042, 1)
        P.rotate_mesh_z(lug, math.radians(deg))
        lugs.append(lug)
    out = P.join(lugs, "Lugs")
    out.parent = root
    P.finish(out, 32.0, weighted=False)
    return out


def build_ring_led(mats, root):
    """The amber inner rim (one conical band, cut by the exit like the bezel) + a slot on each lug."""
    front, back = _rim_cone(0.0009, 0.0009), _rim_cone(-0.004, -0.004)
    shrink = 0.0016                                            # a dark hairline of bezel shows above and below it
    f = [(front[0][0] - shrink * 0.67, front[0][1] - shrink * 0.74), (front[1][0] + shrink * 0.67, front[1][1] + shrink * 0.74)]
    bm = bmesh.new()
    P.add_solid(bm, lambda tmp: P.add_lathe(tmp, [back[1], back[0], f[0], f[1]], 96, close=True))
    led = P.obj_from_bmesh("CoreRingLED", bm, M.variant(mats, "ResonAmber", "CoreRingGlow"), root)
    P.boolean(led, _exit_gap())
    z1 = BZ["top"] + LG["plate"]
    slots = []
    for deg in LG["angles"]:
        bm = bmesh.new()
        P.add_prism(bm, _capsule(sum(LG["led_r"]) / 2, 0.0, (LG["led_r"][1] - LG["led_r"][0]) / 2, LG["led_hw"]), z1 - 0.003, z1 + 0.0010)
        s = P.obj_from_bmesh("_slot", bm, led.data.materials[0])
        P.rotate_mesh_z(s, math.radians(deg))
        slots.append(s)
    led = P.join([led] + slots, "CoreRingLED")
    led.parent = root
    P.finish(led, 50.0, weighted=False)
    return led


def coil_groove():
    """(r_in, pitch, crown) of the spiral's turns: drawn analytically by web/kit.js, like the Pulse Core's."""
    return CO["r_in"], (CO["r_out"] - CO["r_in"]) / CO["turns"], 0.22


def build_coil(mats, root):
    """The bowl: copper windings lining a dish that falls from its lip (flush with the slate bed of the
    exit) to the golden socket. Nothing crosses it: the rails start outside the lip."""
    r_in, r_out, zb = CO["r_in"], CO["r_out"], CO["in_z"] - 0.030
    n = 10
    prof = [(r_out, zb)]
    prof += [(r_out + (r_in - r_out) * i / n, CO["in_z"] + (CO["out_z"] - CO["in_z"]) * (1.0 - i / n) ** CO["bowl"]) for i in range(n + 1)]
    prof += [(r_in, SOCKET_RIM_Z - 0.0050), (S.PC_SOCKET_R - 0.0010, SOCKET_RIM_Z - 0.0050), (S.PC_SOCKET_R - 0.0010, zb)]
    bm = bmesh.new()
    P.add_lathe(bm, prof, 72, close=True)
    coil = P.obj_from_bmesh("CoreCoil", bm, M.variant(mats, "CopperCoil", "CoreCoilWind"), root)
    coil.data.materials.append(mats["Steel"])
    steel = list(coil.data.materials).index(mats["Steel"])
    for poly in coil.data.polygons:
        c = poly.center
        if abs(poly.normal.z) < 0.2 and math.hypot(c.x, c.y) > r_out - 0.002:
            poly.material_index = steel
    P.finish(coil, 50.0, weighted=False)
    mats["CoreCoilWind"]["groove"] = list(coil_groove())
    return coil


def build_socket(mats, root):
    """The Pulse Core's two-tier dish, moved by RS_SOCKET_LIFT: it is the bottom of the bowl."""
    prof = [(r, z + S.RS_SOCKET_LIFT) for r, z in PC.socket_profile()]
    prof[0] = (prof[0][0], max(prof[0][1] - 0.02, S.RS_WELL_Z + 0.002))   # (its skirt reaches down to the coil's seat)
    bm = bmesh.new()
    P.add_lathe(bm, prof, 64)
    sock = P.obj_from_bmesh("Socket", bm, mats["Gold"], root)
    sock.data.materials.append(mats["Champagne"])
    for poly in sock.data.polygons:
        if math.hypot(poly.center.x, poly.center.y) < S.PC_SOCKET_TIER_R - 0.0002:
            poly.material_index = 1
    P.finish(sock, 22.0, weighted=False)
    return sock


# ------------------------------------------------------------------ whole
def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    o.update(build_track(mats, root))
    for name, cell, mirror in SIDES:
        o.update(build_arch(mats, root, name, cell, mirror))
        o.update(build_coupler(mats, root, name, cell, mirror))
    o["Bezel"] = build_bezel(mats, root)
    o["Lugs"] = build_lugs(mats, root)
    o["CoreRingLED"] = build_ring_led(mats, root)
    o["CoreCoil"] = build_coil(mats, root)
    o["Socket"] = build_socket(mats, root)
    if with_marble:                                            # the frame of the concept: one under each arch, one in the dish
        for name, cell, _ in SIDES:
            ox, oy = S.cell_origin(cell)
            o["Marble" + name] = P.build_marble(mats, (ox + 0.04, oy, S.MARBLE_RIDE_Z), parent=root, name="Marble" + name)
        o["Marble"] = P.build_marble(mats, (0.0, 0.0, S.RS_MARBLE_REST_Z), parent=root)
        o["Marble"].scale = (S.RS_GROW,) * 3
    return o


def decorate(root, mats):
    root["spinAxis"] = [0.0, 0.0]


def metadata():
    wings = []
    for name, cell, mirror in SIDES:
        ox, oy = S.cell_origin(cell)
        sy = -1.0 if mirror else 1.0
        yc = oy + sy * (CL["y0"] + CL["y1"]) / 2
        wings.append(dict(
            name=name.lower(), cell=list(cell), path=wing_path(cell).to_json(),
            arch=[ox, oy, A["cz"]], archS=S.PORT_PLANE,          # where the arch stands on that path (arc length)
            archLed=[ox + A["depth"] / 2, oy, A["cz"] + sum(A["led"]) / 2],
            couplerLed=[ox, yc, CL["z1"]],
            coupler=[[ox, oy + sy * TM["y1"], ROD["z"]], [ox, oy + sy * (S.TILE_SIZE - ROD_END), ROD["z"]]]))
    return dict(
        path=core_path().to_json(),
        anchors=dict(
            wings=wings,
            core=dict(cell=list(CORE), path=core_path().to_json(), marbleRest=[0.0, 0.0, S.RS_MARBLE_REST_Z], grow=S.RS_GROW,
                      railStart=S.RS_RAIL_START, hopZ=S.RS_HOP_Z, hopRise=S.RS_HOP["rise"], hopDown=list(S.RS_HOP["down"]),
                      coilR=CO["r_out"], coilZ=[CO["in_z"], CO["out_z"]], coilInnerR=CO["r_in"], socketR=S.PC_SOCKET_R, socketRimZ=SOCKET_RIM_Z,
                      cup=[S.PC_SOCKET_CUP_R, S.PC_SOCKET_CUP_Z + S.RS_SOCKET_LIFT], lipZ=CO["out_z"], bedZ=S.SLATE_TOP_Z,
                      railGauge=S.RAIL_GAUGE, railR=S.RAIL_R, railZ=S.RAIL_Z,
                      ring=[0.0, 0.0, (BZ["top"] + BZ["led_z"]) / 2], ringR=(BZ["land_in"] + BZ["led_in"]) / 2, bezelR=BZ["ro"], bezelTop=BZ["top"], exitGap=S.RS_EXIT_GAP,
                      lugs=[[sum(LG["led_r"]) / 2 * math.cos(math.radians(d)), sum(LG["led_r"]) / 2 * math.sin(math.radians(d)), BZ["top"] + LG["plate"]]
                            for d in LG["angles"]]),
            archInnerR=A["bar_rho"] - A["bar_r"], archOuterR=A["ro"], archDepth=A["depth"],
            clearanceOverBoostedMarble=round(S.RS_ARCH_CLEARANCE, 4)))
