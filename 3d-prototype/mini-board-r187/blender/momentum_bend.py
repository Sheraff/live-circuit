"""Momentum Bend tile (concept: momentum-bend.jpg): an elbow that throws the marble out faster than it came in.

    MomentumBend
      Tray          ceramic shell: the Elbow Pipe's, turned to W / S. The inner corner is solid ceramic,
                    as on the Elbow Pipe
      TroughLiner   brushed steel U-channel swept round the bend } the plain kit track, ends and all.
      TroughSlate   dark slate bed                               } What is special: through the bend it is
      Rails         two copper rails, to the shared port spec    } BANKED into the turn (spec.MB_BANK). It
                    tips about its inner lip, the outer side rises; both ports are dead flat, so the
                    tile meets any neighbour
      Stator        fine radial copper slats inlaid in the bed all round the bend, under the rails
      Spine         the accelerator: a fat charcoal rubber tube lying on the floor, hugging the outer
                    lip of the trough, concentric with the bend. It ends on the floor, clear of the
                    rim, in a machined champagne ferrule either end
      Coil1..4      four copper CLAMPS over the tube, in travel order: a strap over its crest, the inner
                    leg down onto the steel lip of the trough, the outer leg down to a flanged foot on
                    the ceramic. A groove across the middle
      CoilLED1..4   an amber slit in that groove, over the crest (materials CoilGlow1..4: the runtime
                    flares them one after the other as the marble passes)
      ClampScrews   two socket screws through every outer foot

Canonical: in at W, out at S (travel turns right, round the SW corner).
"""
import math

import bmesh

import elbow_pipe as EP
import materials as M
import parts as P
import spec as S

COILS = ["Coil1", "Coil2", "Coil3", "Coil4"]
TILE = dict(
    name="momentum_bend", root="MomentumBend", kind="through", title="Momentum Bend",
    ports=("W", "S"),                       # in, out
    ao_size=2048,
    no_ao={"CoilLED1", "CoilLED2", "CoilLED3", "CoilLED4"}, lathe_uv=set(), movers=set(),
    warm_parts={"Rails", "Stator", *COILS},
    uv_density={"Tray": 0.75, "TroughSlate": 1.1, "TroughLiner": 1.1, "Rails": 1.4, "Stator": 1.2,
                "Spine": 1.2, "Coil1": 1.5, "Coil2": 1.5, "Coil3": 1.5, "Coil4": 1.5, "ClampScrews": 1.2},
    casters=["Tray", "Rails", "TroughLiner", "Spine", *COILS],
)

C = S.EL_R
CX, CY = S.MB_CENTRE
RS, ZS, RC = S.MB_SPINE_R, S.MB_SPINE_Z, S.MB_SPINE_RC
ARC = C * math.pi / 2                       # length of the bend on the centre line
SEG = 32                                    # sides of the tube


def _smooth(x):
    x = min(max(x, 0.0), 1.0)
    return x * x * (3.0 - 2.0 * x)


def bank(phi):
    """Bank angle (radians) at fraction phi of the way round the bend: 0 at either end, on the straights
    through the walls and at the ports; spec.MB_BANK over the middle. The runtime has the same function."""
    q = S.MB_BANK
    return 0.0 if phi <= 0.0 or phi >= 1.0 else math.radians(q["deg"]) * _smooth(phi / q["ramp"]) * _smooth((1.0 - phi) / q["ramp"])


def banked(u, z, phi):
    """A point of the track's cross-section (u: left of travel = away from the bend centre), banked."""
    th = bank(phi)
    if not th:
        return u, z
    up, zp = S.MB_BANK_PIVOT
    du, dz = u - up, z - zp
    return up + du * math.cos(th) - dz * math.sin(th), zp + du * math.sin(th) + dz * math.cos(th)


class BankedPath(P.Path):
    """The track's path; every cross-section swept on it is tipped by bank()."""

    def point(self, s, u=0.0, z=0.0):
        u, z = banked(u, z, (s - S.EL_LEAD) / ARC)
        return super().point(s, u, z)


def _segments(extend=0.0):
    e = S.PORT_PLANE + extend
    return [P.Path.line((-e, 0.0), (-C, 0.0)), P.Path.arc(S.MB_CENTRE, C, 90.0, 0.0), P.Path.line((0.0, -C), (0.0, -e))]


def path(extend=0.0):
    """W port -> S port: the Elbow Pipe's bend, the other way up (the plan: what the marble's metadata gets)."""
    return P.Path(_segments(extend))


def track():
    return BankedPath(_segments())


def spine_path():
    """Centre line of the tube, in travel order: an arc that stops short of either wall."""
    e = S.MB_SPINE_END
    return P.Path([P.Path.arc(S.MB_CENTRE, RC, 90.0 - e, e)])


def coil_s(deg):
    """Arc length along the spine of the clamp that sits at `deg` about the bend centre."""
    return RC * math.radians(90.0 - S.MB_SPINE_END - deg)


def _phi(s_spine):
    """Fraction of the bend at arc length s of the spine."""
    return (S.MB_SPINE_END + math.degrees(s_spine / RC)) / 90.0


def _tube(bm, pth, stations, cap_start=True, cap_end=True, seg=SEG):
    """Round section of varying radius along a path. stations: (s, radius), in order."""
    rings = []
    for (s0, r0), (s1, r1) in zip(stations, stations[1:]):
        ss = [s0] + ([s for s in pth.stations(s0, s1, 3.0)[1:-1]] if abs(r1 - r0) < 1e-9 and s1 - s0 > 1e-6 else []) + [s1]
        for s in ss[:-1]:
            t = 0.0 if s1 - s0 < 1e-9 else (s - s0) / (s1 - s0)
            rings.append((s, r0 + (r1 - r0) * t))
    rings.append(stations[-1])
    pts = [[pth.point(s, r * math.cos(2 * math.pi * j / seg), ZS + r * math.sin(2 * math.pi * j / seg)) for j in range(seg)] for s, r in rings]
    P.add_solid(bm, lambda t: P.add_loft(t, pts, cap_start=cap_start, cap_end=cap_end))


def pocket_outline():
    return [(-x, -y) for x, y in EP.pocket_outline()]


# --------------------------------------------------------------------- the track
def build_rails(mats, parent):
    """parts.build_rails, swept on the banked path (the same sections and the same machined caps: at the
    ports the bank is zero, and the rails are the kit's to the last decimal)."""
    pth, seg = track(), 20
    bm = bmesh.new()
    for side in (-1, 1):
        off = side * S.RAIL_GAUGE / 2
        rings = []
        for rad, s in P._rail_stations(pth, "cap", "cap", S.RAIL_R, 4.5):
            if rad < 1e-9:
                rings.append([pth.point(s, off, S.RAIL_Z)])
                continue
            rings.append([pth.point(s, off + rad * math.cos(a), S.RAIL_Z + rad * math.sin(a)) for a in (2 * math.pi * j / seg for j in range(seg))])
        P.add_loft(bm, rings)
    rails = P.obj_from_bmesh("Rails", bm, mats["CopperRail"], parent)
    P.finish(rails, 30.0, weighted=False)
    return rails


def build_stator(mats, parent):
    """Radial slats on the bed: thin copper bars square to the track, all round the bend (banked with it)."""
    q = S.MB_RIBS
    pth = track()
    z0, z1 = S.SLATE_TOP_Z - 0.001, S.SLATE_TOP_Z + q["h"]
    bm = bmesh.new()
    for i in range(q["n"]):
        s = S.EL_LEAD + ARC * (i + 0.5) / q["n"]
        P.add_solid(bm, lambda t, s=s: P.add_sweep(t, P.rect(-q["reach"], q["reach"], z0, z1), pth, s - q["hw"], s + q["hw"]))
    stator = P.obj_from_bmesh("Stator", bm, mats["StatorCopper"], parent)
    P.finish(stator, 30.0, weighted=False)
    return stator


# ------------------------------------------------------------------- the spine
def build_spine(mats, parent):
    pth = spine_path()
    L, q = pth.length, S.MB_CAP
    rc, c = RS + q["proud"], q["chamfer"]
    bm = bmesh.new()
    _tube(bm, pth, [(q["len"] - 0.004, RS), (L - q["len"] + 0.004, RS)])
    body = P.obj_from_bmesh("_body", bm, mats["RubberCharcoal"])
    caps = []
    g0 = q["len"] * 0.56
    for end in (0, 1):
        f = (lambda d: d) if end == 0 else (lambda d: L - d)           # distance from this end -> arc length
        # the ferrule: its face, a groove, the collar that grips the rubber
        st = [(0.0, rc - c), (c, rc), (g0, rc), (g0, rc - 0.005), (g0 + 0.006, rc - 0.005), (g0 + 0.006, rc), (q["len"] - 0.003, rc), (q["len"], rc - 0.003)]
        st = [(f(d), r) for d, r in st]
        bm = bmesh.new()
        _tube(bm, pth, st if end == 0 else list(reversed(st)))
        caps.append(P.obj_from_bmesh("_cap", bm, mats["AccelBrass"]))
    spine = P.join([body] + caps, "Spine")
    spine.parent = parent
    P.finish(spine, 32.0, weighted=False)
    return spine


def lip_z(phi):
    """Height of the steel lip on the outer side of the trough (its lower, inner edge), at phi of the bend."""
    return banked(S.PORT_W / 2, S.LINER_LIP_Z, phi)[1]


def _clamp_ring(pth, s, r2, n=18):
    """One section of a clamp, CCW in (u = away from the bend centre, z): the outer foot on the ceramic,
    the strap over the tube, the inner leg down onto the lip of the trough, back under the strap."""
    q = S.MB_CLAMP
    r1 = RS - q["sink"]                                               # it bites a little into the rubber
    zf, ft, c = S.FLOOR_Z - 0.003, S.FLOOR_Z + q["foot_h"], 0.004
    z_in = lip_z(_phi(s)) - 0.003
    pts = [(r1, zf), (r2 + q["foot_w"], zf), (r2 + q["foot_w"], ft - c), (r2 + q["foot_w"] - c, ft), (r2 + c, ft), (r2, ft + c)]
    pts += [(r2 * math.cos(math.pi * i / n), ZS + r2 * math.sin(math.pi * i / n)) for i in range(n + 1)]
    pts += [(-r2, z_in), (-r1, z_in)]
    pts += [(-r1 * math.cos(math.pi * i / n), ZS + r1 * math.sin(math.pi * i / n)) for i in range(n + 1)]
    return [pth.point(s, u, z) for u, z in pts]


def build_coil(mats, parent, index, deg):
    """One clamp: a copper strap over the tube with a raised lip at either end and a groove across its
    middle, the LED slit in that groove over the crest."""
    q, led = S.MB_CLAMP, S.MB_LED
    pth = spine_path()
    sc = coil_s(deg)
    r, hl, c = RS + q["t"], q["hl"], q["chamfer"]
    rl, lw = r + q["lip"], q["lip_w"]
    gw, gd, e = led["hw"] + 0.0012, led["bezel"], 0.0009               # e: every step is a steep chamfer (no two sections at one station)
    half = [(-hl, rl - c), (-hl + c, rl), (-hl + lw, rl), (-hl + lw + e, r), (-(hl - lw + gw) / 2, r), (-gw - e, r), (-gw, r - gd)]
    st = [(sc + d, rr) for d, rr in half] + [(sc - d, rr) for d, rr in reversed(half)]
    bm = bmesh.new()
    P.add_solid(bm, lambda t: P.add_loft(t, [_clamp_ring(pth, s, rr) for s, rr in st], cap_start=True, cap_end=True))
    coil = P.obj_from_bmesh(f"Coil{index}", bm, mats["AccelCopper"], parent)
    P.finish(coil, 32.0, weighted=False)

    # the slit: a strip in the groove, over the crest (psi: round the tube, 0 = outward, 90 = up)
    r0, r1 = r - gd - 0.001, r - gd + 0.0022
    n = 14
    rings = []
    for i in range(n + 1):
        psi = math.radians(led["a0"] + (led["a1"] - led["a0"]) * i / n)
        ring = []
        for d, rr in ((-led["hw"], r0), (led["hw"], r0), (led["hw"], r1), (-led["hw"], r1)):
            ring.append(pth.point(sc + d, rr * math.cos(psi), ZS + rr * math.sin(psi)))
        rings.append(ring)
    bm = bmesh.new()
    P.add_solid(bm, lambda t: P.add_loft(t, rings, cap_start=True, cap_end=True))
    glow = P.obj_from_bmesh(f"CoilLED{index}", bm, M.variant(mats, "CoilAmber", f"CoilGlow{index}"), parent)
    P.finish(glow, 50.0, weighted=False)
    return {f"Coil{index}": coil, f"CoilLED{index}": glow}


def build_screws(mats, parent):
    """Two socket screws through every outer foot, into the ceramic."""
    q = S.MB_CLAMP
    pth = spine_path()
    u = RS + q["t"] + q["foot_w"] / 2 + 0.001
    spots = [pth.point(coil_s(deg) + d, u, S.FLOOR_Z + q["foot_h"]) for deg in S.MB_COIL_DEG for d in (-q["screw"], q["screw"])]
    return P.build_socket_screws(mats, [P.face_matrix(p, (0.0, 0.0, 1.0)) for p in spots], head_r=q["screw_r"], head_h=0.0042,
                                 name="ClampScrews", material="Gunmetal", parent=parent, segments=12)


def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    channel = path(extend=0.1).outline(S.PORT_CUT_W / 2)
    o["Tray"] = P.build_base_tray(mats, ports=(), pocket=pocket_outline(), parent=root, cuts=[(channel, S.NOTCH_Z)])
    o["TroughLiner"], o["TroughSlate"] = P.build_trough_along(mats, track(), (True, True), parent=root)
    o["Rails"] = build_rails(mats, root)
    o["Stator"] = build_stator(mats, root)
    o["Spine"] = build_spine(mats, root)
    for i, deg in enumerate(S.MB_COIL_DEG, start=1):
        o.update(build_coil(mats, root, i, deg))
    o["ClampScrews"] = build_screws(mats, root)
    if with_marble:                                                   # as in the concept: half way round
        x, y, z = track().point(S.EL_LEAD + ARC * 4 / 9, 0.0, S.MARBLE_RIDE_Z)
        o["Marble"] = P.build_marble(mats, (x, y, z), parent=root)
    return o


def metadata():
    crest = ZS + RS + S.MB_CLAMP["t"]
    coils = []
    for deg in S.MB_COIL_DEG:
        a = math.radians(deg)
        coils.append(dict(s=S.EL_LEAD + C * math.radians(90.0 - deg),      # where the marble is level with the clamp
                          at=[CX + RC * math.cos(a), CY + RC * math.sin(a), crest]))
    return dict(path=path().to_json(),
                anchors=dict(bendCentre=list(S.MB_CENTRE), bendRadius=C, coils=coils, gain=S.MB_GAIN,
                             bendStart=S.EL_LEAD, bendEnd=S.EL_LEAD + ARC,
                             # the bank: a rotation of the track's cross-section about `pivot` (u = away from the
                             # bend centre, z), by deg * smooth(phi / ramp) * smooth((1 - phi) / ramp), phi = 0..1 round the bend
                             bank=dict(deg=S.MB_BANK["deg"], ramp=S.MB_BANK["ramp"], pivot=list(S.MB_BANK_PIVOT)),
                             railGauge=S.RAIL_GAUGE, railR=S.RAIL_R, railZ=S.RAIL_Z,
                             spine=dict(radius=RC, tubeR=RS, z=ZS, endDeg=S.MB_SPINE_END),
                             clampFootR=RC + RS + S.MB_CLAMP["t"] + S.MB_CLAMP["lip"] + S.MB_CLAMP["foot_w"]))
