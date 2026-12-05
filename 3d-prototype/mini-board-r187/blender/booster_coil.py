"""Booster Coil tile (concept: booster-coil.jpg): two arched magnetic coils over a straight track.

    BoosterCoil
      Tray           ceramic shell, pale-mint floor inlay, ports W + E
      TroughLiner    brushed steel U-channel, port plane to port plane
      TroughSlate    dark slate bed
      Rails          two bronze rails, machined cap on both port planes
      Arch1 / Arch2  anodised teal body: two thick flanges that run all the way down to the floor,
                     the core between them, and a foot under each leg
      Arch1Coil ...  copper band wound across the arch, between the flanges   (material Arch1Wind)
      Arch1LED  ...  glowing accent arcs on both outward flange faces, three quarters of the way
                     in from the crest                                         (material Arch1Glow)
      Arch1Clamps .. brass belts strapped around both legs (raised off the floor: the teal foot shows
                     below) + the bulky socket-head screws that close them

Arch1 is the one a marble meets first when it travels W -> E. Every arch part owns its material
(Arch1Wind / Arch1Glow / Arch2Wind / Arch2Glow), so the runtime can pulse one arch at a time.
"""
import math

import bmesh
from mathutils import Matrix

import materials as M
import parts as P
import spec as S

TILE = dict(
    name="booster_coil", root="BoosterCoil", kind="through", title="Booster Coil",
    ports=("W", "E"),
    ao_size=2048,
    no_ao={"Arch1LED", "Arch2LED"}, lathe_uv=set(), movers=set(),
    warm_parts={"Rails", "Arch1Coil", "Arch2Coil", "Arch1Clamps", "Arch2Clamps"},
    uv_density={"Tray": 0.75, "TroughSlate": 1.1, "TroughLiner": 1.1, "Rails": 1.4,
                "Arch1": 1.5, "Arch2": 1.5, "Arch1Coil": 1.3, "Arch2Coil": 1.3,
                "Arch1Clamps": 1.5, "Arch2Clamps": 1.5},
    casters=["Tray", "Rails", "TroughLiner", "Arch1", "Arch2", "Arch1Coil", "Arch2Coil", "Arch1Clamps", "Arch2Clamps"],
)

FOOT_Z0 = S.FLOOR_Z - 0.003               # the legs stand on (a hair inside) the tray floor
BOSS = dict(lug_r=0.0250, lug_l=0.0120, head_r=0.0190, l=0.0270, hex_r=0.0100, dx=0.0)       # dx: centred on the width of the leg
BOSS_Z = (S.BC_BELT_Z0 + S.BC_BELT_Z1) / 2


def path():
    return P.through_path()


def _spans(x0):
    """x extents of the two flanges and of the winding between them."""
    a, b, t = x0 - S.BC_ARCH_DEPTH / 2, x0 + S.BC_ARCH_DEPTH / 2, S.BC_FLANGE_T
    return (a, a + t), (b - t, b), (a + t, b - t)


def wind_groove(x0):
    """[x of the first turn, pitch, crown] of one arch's winding: drawn analytically by web/kit.js."""
    _, _, (w0, w1) = _spans(x0)
    return [w0, (w1 - w0) / S.BC_WIND_TURNS, 0.22]


def build_arch(mats, parent, index, x0):
    name = f"Arch{index}"
    fa, fb, wind = _spans(x0)
    ri, ro, bt = S.BC_ARCH_RI, S.BC_ARCH_RO, S.BC_BELT_T
    z0, z1 = S.BC_BELT_Z0, S.BC_BELT_Z1
    co, ci = 0.0085, 0.0040                 # crest chamfer (catches the key), inner edge break

    # --- teal body: two flanges down to the floor, the core between them, a foot under each leg
    bm = bmesh.new()
    for x_a, x_b in (fa, fb):
        prof = P.box_profile(ri, ro, x_a, x_b, (ci, co, co, ci))
        P.add_loft(bm, P.arch_rings(prof, S.BC_ARCH_CZ, FOOT_Z0), cap_start=True, cap_end=True)
    for sy in (-1, 1):
        ya, yb = sorted((sy * (ri + 0.0015), sy * (ro - 0.0015)))
        P.add_prism(bm, P.rect(fa[1] - 0.002, fb[0] + 0.002, ya, yb), FOOT_Z0, z1 + 0.004)
    frame = P.obj_from_bmesh("_frame", bm, mats["AnodTeal"])
    bm = bmesh.new()
    e = bt - 0.002
    for sy in (-1, 1):
        ya, yb = sorted((sy * (ri - e), sy * (ro + e)))
        P.add_prism(bm, P.chamfered_rect(fa[0] - e, fb[1] + e, ya, yb, 0.011), FOOT_Z0, z0 + 0.003)
    feet = P.obj_from_bmesh("_feet", bm, mats["AnodTeal"])
    P.bevel(feet, 0.0040, 1)
    arch = P.join([frame, feet], name)
    arch.parent = parent
    P.finish(arch, 32.0, weighted=False)

    # --- copper winding between the flanges (its sides are buried in the flanges and culled)
    bm = bmesh.new()
    prof = P.box_profile(S.BC_WIND_RI, S.BC_WIND_RO, wind[0] - 0.002, wind[1] + 0.002)
    P.add_loft(bm, P.arch_rings(prof, S.BC_ARCH_CZ, z1 + 0.002), cap_start=True, cap_end=True)
    coil = P.obj_from_bmesh(name + "Coil", bm, M.variant(mats, "CopperWind", name + "Wind"), parent)
    P.finish(coil, 50.0, weighted=False)

    # --- accent arcs: a thin emissive strip on each outward face, part way in from the crest
    bm = bmesh.new()
    r0 = ro - S.BC_LED_POS * (ro - ri) - S.BC_LED_W / 2
    for x_in, x_out in ((fa[0] + 0.002, fa[0] - 0.0011), (fb[1] - 0.002, fb[1] + 0.0011)):
        xa, xb = sorted((x_in, x_out))
        P.add_loft(bm, P.arch_rings(P.box_profile(r0, r0 + S.BC_LED_W, xa, xb), S.BC_ARCH_CZ, z1 + 0.001),
                   cap_start=True, cap_end=True)
    led = P.obj_from_bmesh(name + "LED", bm, M.variant(mats, "LEDCyan", name + "Glow"), parent)
    P.finish(led, 50.0, weighted=False)

    # --- brass belts around the legs + the socket-head screws that close them, on the outer sides
    bm = bmesh.new()
    for sy in (-1, 1):
        ya, yb = sorted((sy * (ri - bt), sy * (ro + bt)))
        P.add_prism(bm, P.chamfered_rect(fa[0] - bt, fb[1] + bt, ya, yb, 0.012), z0, z1)
    belts = P.obj_from_bmesh("_belts", bm, mats["BrassClamp"])
    P.bevel(belts, 0.0050, 1)
    bosses = []
    B = BOSS
    for sy in (-1, 1):
        bm = bmesh.new()
        prof = [(B["lug_r"], -0.004), (B["lug_r"], B["lug_l"]), (B["lug_r"] - 0.003, B["lug_l"] + 0.003),      # belt lug
                (B["head_r"], B["lug_l"] + 0.003), (B["head_r"], B["l"] - 0.003), (B["head_r"] - 0.003, B["l"]),   # screw head
                (0.0, B["l"])]
        P.add_lathe(bm, prof, 24)
        boss = P.obj_from_bmesh("_boss", bm, mats["BrassClamp"])
        boss.data.materials.append(mats["Bore"])
        bm = bmesh.new()
        P.add_prism(bm, P.circle(B["hex_r"], 6), B["l"] - 0.0085, B["l"] + 0.01)       # hex socket
        P.boolean(boss, P.cutter_from_bmesh(bm))
        bore = list(boss.data.materials).index(mats["Bore"])
        for poly in boss.data.polygons:
            if math.hypot(poly.center.x, poly.center.y) < B["hex_r"] + 0.0001 and poly.center.z < B["l"] - 1e-4:
                poly.material_index = bore
        # lathe axis +Z -> outward (+-Y), seated on the belt's outer face
        rot = Matrix.Rotation(-sy * math.pi / 2, 4, "X")
        boss.data.transform(Matrix.Translation((x0 + B["dx"], sy * (ro + bt), BOSS_Z)) @ rot)
        bosses.append(boss)
    clamp = P.join([belts] + bosses, name + "Clamps")
    clamp.parent = parent
    P.finish(clamp, 32.0, weighted=False)
    return {name: arch, name + "Coil": coil, name + "LED": led, name + "Clamps": clamp}


def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    o["Tray"] = P.build_base_tray(mats, ports=("E",), channel_start=-0.6,
                                  floor_material="CeramicFloorMint", parent=root)
    o["TroughLiner"], o["TroughSlate"] = P.build_trough_along(mats, path(), (True, True), parent=root)
    o["Rails"] = P.build_rails(mats, path(), ("cap", "cap"), parent=root)
    for i, x0 in enumerate(S.BC_ARCH_X, start=1):
        o.update(build_arch(mats, root, i, x0))
        mats[f"Arch{i}Wind"]["wind"] = wind_groove(x0)
    return o


def metadata():
    return dict(path=path().to_json(),
                anchors=dict(arches=[[x, 0.0, S.BC_ARCH_CZ] for x in S.BC_ARCH_X],
                             archInnerR=S.BC_ARCH_RI, archOuterR=S.BC_ARCH_RO, archDepth=S.BC_ARCH_DEPTH,
                             clearanceOverBoostedMarble=round(S.BC_ARCH_CLEARANCE, 4)))
