"""Shuttle 2x (concept: shuttle-2x.jpg): a 1 x 2 piece, two parallel tracks and a carriage that
slides from over the one to over the other.

Two cells in a row along Y, one origin (track A's, spec.SH_CELLS), each with its own standard
tray a hairline seam apart. What makes them one piece is the gantry: two guide rods from a
stanchion on the outer floor of cell A to one on the outer floor of cell B.

    Shuttle2x
      Tray             two ceramic shells in one mesh, mint basins (CeramicFloorMint)
      TroughLiner      brushed steel U-channels, port plane to port plane
      TroughSlate      the slate beds
      Rails            two pairs of through rails
      PadLeftLED       an emerald ring flush in the slate of track A, under the docking position
      PadRightLED      the same in track B                              (materials Pad*Glow)
      Stanchions       two chamfered posts of dark gunmetal steel (GunSteel) on a bolted foot, one past each
                       track; on each, facing in, two bumper stops (gunmetal seat, brass face) round the
                       rod ends. The carriage is not symmetric, so the two pairs of bumpers differ in length
      GuideRods        two brushed steel rods, close together, stanchion to stanchion, over both tracks
      ShuttleHead      MOVER, built docked over track A. The user's schematic: an all-bevel block of
                       anodised emerald, long and narrow along the rods and slightly tear-drop, only a
                       little wider than the two bronze bearing tubes it rides on. Its pointy NOSE (-Y,
                       toward track A's stanchion) is a small upright face the two rods enter, with long
                       tapering cheeks, a steep chin and a long brow; its blunt TAIL (+Y) has short
                       steep cheeks, a heel, and a deck the two tubes leave by. An arched tunnel for
                       the orb (nearer the tail), air vents in the cheeks and flanks, an OPENING in
                       either flank over the tunnel mouth through which the bearing tube shows, and a
                       stepped hexagonal bay in the top with the two tubes and, in the saddle between
                       them, a copper coil wound along the rods (analytic turns, material ShuttleWind)
      ShuttleLED       MOVER, same origin: an emerald strip round each tunnel mouth, and one line
                       round the front: up the chin edge of one cheek, across the foot of the nose
                       face, down the other                               (material ShuttleGlow)

The carriage hangs from the rods and touches nothing else: it clears both rims and both pairs of
rails on its way across (spec.SH_HEAD z0). The runtime slides the two movers by spec.SH_TRAVEL
along +Y; they are not in the baked AO of anything else (bake_hidden).
"""
import itertools
import math

import bmesh
import numpy as np
from mathutils import Matrix, Vector

import materials as M
import parts as P
import spec as S

CELL_A, CELL_B = S.SH_CELLS
PORTS = (dict(cell=CELL_A, side="W", role="in"), dict(cell=CELL_A, side="E", role="out"),
         dict(cell=CELL_B, side="W", role="in"), dict(cell=CELL_B, side="E", role="out"))
LANES = (("Left", CELL_A, True), ("Right", CELL_B, False))  # name, cell, its stanchion is on the -Y side (built mirrored)
MOVERS = ["ShuttleHead", "ShuttleLED"]
LEDS = {"PadLeftLED", "PadRightLED", "ShuttleLED"}

TILE = dict(
    name="shuttle_2x", root="Shuttle2x", kind="shuttle", title="Shuttle 2x",
    cells=S.SH_CELLS, ports=PORTS,
    ao_size=2048,
    no_ao=set(LEDS), lathe_uv=set(), movers=set(MOVERS),
    # the carriage's occlusion travels with it: what it shades where it was built must not be baked into the track
    bake_hidden=set(MOVERS), no_cull=set(MOVERS),
    warm_parts={"Rails"},
    uv_density={"Tray": 0.62, "TroughSlate": 0.9, "TroughLiner": 0.9, "Rails": 1.1, "Stanchions": 1.2, "GuideRods": 0.7,
                "ShuttleHead": 1.5},
    casters=["Tray", "Rails", "TroughLiner", "Stanchions", "GuideRods", "ShuttleHead"],
)

H, TU, ROD, SL, BAY, CO, SLOT, LED, ST, BU, PAD, WIN = (S.SH_HEAD, S.SH_TUNNEL, S.SH_ROD, S.SH_SLEEVE, S.SH_BAY, S.SH_COIL, S.SH_SLOT,
                                                        S.SH_LED, S.SH_STANCHION, S.SH_BUMPER, S.SH_PAD, S.SH_WINDOW)
ARCH_Z = TU["top"] - TU["hw"]                               # centre of the tunnel's round crest


def lane_path(cell):
    return P.through_path(cell)


# ------------------------------------------------------------------ track
def build_track(mats, root):
    """Two trays, two troughs, two pairs of rails: built per cell, joined per kind."""
    trays, liners, slates, rails = [], [], [], []
    for _, cell, _ in LANES:
        trays.append(P.to_cell(P.build_base_tray(mats, ports=("E",), channel_start=-0.6, floor_material="CeramicFloorMint",
                                                 parent=root, name="_tray"), cell))
        li, sl = P.build_trough_along(mats, lane_path(cell), (True, True), parent=root, name="_trough")
        liners.append(li), slates.append(sl)
        rails.append(P.build_rails(mats, lane_path(cell), ("cap", "cap"), parent=root, name="_rails"))
    return dict(Tray=P.join_finished(trays, "Tray"), TroughLiner=P.join_finished(liners, "TroughLiner"),
                TroughSlate=P.join_finished(slates, "TroughSlate"), Rails=P.join_finished(rails, "Rails"))


def build_pad(mats, root, name, cell):
    """A flat ring let into the slate, a hair proud of it."""
    z0, z1 = S.SLATE_TOP_Z - 0.003, S.SLATE_TOP_Z + PAD["proud"]
    bm = bmesh.new()
    P.add_solid(bm, lambda tmp: P.add_lathe(tmp, [(PAD["r_in"], z0), (PAD["r_out"], z0), (PAD["r_out"], z1), (PAD["r_in"], z1)], 56, close=True))
    pad = P.obj_from_bmesh(f"Pad{name}LED", bm, M.variant(mats, "LEDEmerald", f"Pad{name}Glow"), root)
    P.to_cell(pad, cell)
    P.finish(pad, 50.0, weighted=False)
    return pad


# ----------------------------------------------------------------- gantry
def _along_y(bm, profile, x, z, segments=20):
    """Lathe an (r, y) profile about the line (x, *, z)."""
    P.add_solid(bm, lambda tmp: P.add_lathe(tmp, profile, segments, matrix=Matrix.Translation((x, 0.0, z)) @ P.LATHE_ALONG_Y))


def _stanchion(mats):
    """One stanchion in its cell's own frame, on the +Y floor: foot, post, two rod seats, two screws.
    Both posts are the same; the bronze is all on the carriage."""
    zf = S.FLOOR_Z + ST["foot_h"]
    bm = bmesh.new()
    P.add_tapered_prism(bm, lambda i: P.chamfered_rect(-ST["foot_hx"] + i, ST["foot_hx"] - i, ST["y0"] - 0.012 + i, ST["y1"] + 0.002 - i, 0.010),
                        S.FLOOR_Z - 0.003, zf, 0.004)
    P.add_tapered_prism(bm, lambda i: P.chamfered_rect(-ST["hx"] + i, ST["hx"] - i, ST["y0"] + i, ST["y1"] - i, 0.012),
                        zf - 0.002, ST["z1"], ST["chamfer"])
    post = P.obj_from_bmesh("_post", bm, mats["GunSteel"])
    P.bevel(post, 0.0032, 1)
    y_seat = ST["y0"] - BU["base"]
    bm = bmesh.new()
    for sx in (-1, 1):                                        # gunmetal seats round the rod ends, let into the post
        _along_y(bm, [(0.0, y_seat), (BU["base_r"] - 0.003, y_seat), (BU["base_r"], y_seat + 0.003), (BU["base_r"], ST["y0"] + 0.004), (0.0, ST["y0"] + 0.004)],
                 sx * ROD["x"], ROD["z"], 24)
    seats = P.obj_from_bmesh("_seats", bm, mats["Gunmetal"])
    xs = (ST["hx"] + ST["foot_hx"]) / 2
    screws = P.build_socket_screws(mats, [P.face_matrix((sx * xs, (ST["y0"] + ST["y1"]) / 2 - 0.005, zf), (0.0, 0.0, 1.0)) for sx in (-1, 1)],
                                   head_r=0.0125, head_h=0.0055, material="Steel", name="_screws")
    return P.join([post, seats, screws], "_stanchion")


def build_stanchions(mats, root):
    posts = [P.to_cell(_stanchion(mats), cell, mirror) for _, cell, mirror in LANES]
    out = P.join(posts, "Stanchions")
    out.parent = root
    P.finish(out, 32.0, weighted=False)
    return out


def build_rods(mats, root):
    """Two rods from inside the one post to inside the other."""
    y0, y1 = -(ST["y0"] + 0.02), S.cell_origin(CELL_B)[1] + ST["y0"] + 0.02
    bm = bmesh.new()
    for sx in (-1, 1):
        _along_y(bm, [(0.0, y0), (ROD["r"], y0), (ROD["r"], y1), (0.0, y1)], sx * ROD["x"], ROD["z"], 18)
    rods = P.obj_from_bmesh("GuideRods", bm, mats["Steel"], root)
    P.finish(rods, 50.0, weighted=False)
    return rods


# --------------------------------------------------------------- carriage
def hull_planes():
    """The housing as the planes that bound it: (a point on the plane, its outward normal). Oblong along the
    rods, pointy at the nose (-Y), blunt at the tail (+Y): every face flat, every edge a crease."""
    hx, n, t, z0, z1 = H["hx"], H["nose"], H["tail"], H["z0"], H["z1"]
    (nb, nt), (tb, tt) = H["nose_z"], H["tail_z"]
    zc, xp = H["crown"]
    ky, kz = H["brow_knee"]
    sa, sb, sc = H["shoulder"]
    planes = [((0, 0, z0), (0, 0, -1)), ((0, 0, z1), (0, 0, 1)),                       # base, top plateau
              ((0, -n, 0), (0, -1, 0)), ((0, t, 0), (0, 1, 0)),                         # nose face, tail face
              ((0, -n, nb), (0, -(nb - z0), -(n - H["chin_y"]))),                      # chin: from the nose face down to the base
              ((0, -n, nt), (0, -(kz - nt), n - ky)),                                  # forehead: steep, from the nose face up to the knee
              ((0, -ky, kz), (0, -(z1 - kz), ky - H["brow_y"])),                       # brow: shallow, from the knee up to the plateau
              ((0, t, tt), (0, z1 - tt, t - H["deck_y"])),                             # deck: from the plateau down to the tail face
              ((0, t, tb), (0, tb - z0, -(t - H["heel_y"])))]                          # heel: from the tail face down to the base
    for sx in (-1, 1):
        planes += [((sx * hx, 0, 0), (sx, 0, 0)),                                      # flank
                   ((sx * H["nose_hx"], -n, 0), (sx * H["cheek_n"], -(hx - H["nose_hx"]), 0)),   # nose cheek: a long taper out to the flank
                   ((sx * H["tail_hx"], t, 0), (sx * (t - H["cheek_y"]), hx - H["tail_hx"], 0)),   # tail cheek: short and steep
                   ((sx * hx, 0, zc), (sx * (z1 - zc), 0, hx - xp)),                   # crown: one long bevel from the flank up to the top
                   ((sx * xp, TAPER_Y[0], z1), (sx, -TAPER_M, H["taper"]["k"])),       # taper: an oblique facet that narrows the top toward the tail
                   ((sx * H["nose_hx"], -n, nt), (sx * sa, -sb, sc))]                  # shoulder: a facet across the top corner of the nose
    return planes


def _polytope(planes):
    """Vertices and CCW faces of the convex solid bounded by `planes`."""
    N = np.array([p[1] for p in planes], dtype=np.float64)
    N /= np.linalg.norm(N, axis=1)[:, None]
    D = np.array([N[i] @ np.array(p[0], dtype=np.float64) for i, p in enumerate(planes)])
    verts = []
    for tri in itertools.combinations(range(len(planes)), 3):
        A = N[list(tri)]
        if abs(np.linalg.det(A)) < 1e-9:
            continue
        p = np.linalg.solve(A, D[list(tri)])
        if np.all(N @ p <= D + 1e-9) and not any(np.linalg.norm(p - q) < 1e-7 for q in verts):
            verts.append(p)
    faces = []
    for i in range(len(planes)):
        on = [k for k, p in enumerate(verts) if abs(N[i] @ p - D[i]) < 1e-7]
        if len(on) < 3:
            continue
        c = sum(verts[k] for k in on) / len(on)
        a = np.cross(N[i], (1.0, 0.0, 0.0))
        if np.linalg.norm(a) < 1e-3:
            a = np.cross(N[i], (0.0, 1.0, 0.0))
        a /= np.linalg.norm(a)
        b = np.cross(N[i], a)
        on.sort(key=lambda k: math.atan2((verts[k] - c) @ b, (verts[k] - c) @ a))
        faces.append(on)
    return [tuple(float(x) for x in p) for p in verts], faces


def _bay(inset=0.0):
    """CCW outline of the hexagonal recess in the top (inset < 0: the wider step round it)."""
    (y0, w0), (y1, w1), (y2, w2) = BAY["nose"], BAY["mid"], BAY["tail"]
    g = -inset
    return [(-w0 - 0.6 * g, y0 - g), (w0 + 0.6 * g, y0 - g), (w1 + g, y1), (w2 + g, y2 + g), (-w2 - g, y2 + g), (-w1 - g, y1)]


def _inside(poly, x, y, e=1e-4):
    """Is (x, y) inside the convex CCW polygon (or within e of it)?"""
    return all((bx - ax) * (y - ay) - (by - ay) * (x - ax) > -e * math.hypot(bx - ax, by - ay) for (ax, ay), (bx, by) in zip(poly, poly[1:] + poly[:1]))


CHEEK_LEN = math.hypot(H["hx"] - H["nose_hx"], H["cheek_n"])


def _cheek(sx):
    """Frame of a nose cheek: local X = out of the face, Y = along it toward the flank, Z = up; origin on its nose end, z = 0."""
    dx, dy = (H["hx"] - H["nose_hx"]) / CHEEK_LEN, H["cheek_n"] / CHEEK_LEN
    return Matrix(((sx * dy, sx * dx, 0, sx * H["nose_hx"]), (-dx, dy, 0, -H["nose"]), (0, 0, 1, 0), (0, 0, 0, 1)))


CROWN_RISE, CROWN_RUN = H["z1"] - H["crown"][0], H["hx"] - H["crown"][1]
CROWN_LEN = math.hypot(CROWN_RISE, CROWN_RUN)


def _crown(sx):
    """The same for a crown bevel: local X = out of the face, Y = the piece's +Y, Z = up the bevel from its foot on the flank."""
    nx, nz = CROWN_RISE / CROWN_LEN, CROWN_RUN / CROWN_LEN
    return Matrix(((sx * nx, 0, -sx * nz, sx * H["hx"]), (0, 1, 0, 0), (nz, 0, nx, H["crown"][0]), (0, 0, 0, 1)))


TAPER_Y = H["taper"]["y"]
TAPER_M = (H["taper"]["hx"] - H["crown"][1]) / (TAPER_Y[1] - TAPER_Y[0])      # the edge of the top comes in this much per unit of y


def _taper(sx):
    """The same for a taper facet: local X = out of the face, Y = along the edge of the top toward the tail, Z = up the
    facet; origin on the edge of the top at y = 0."""
    m, k = TAPER_M, H["taper"]["k"]
    X = Vector((sx, -m, k)).normalized()
    Y = Vector((sx * m, 1.0, 0.0)).normalized()
    Z = Vector((-sx * k, k * m, 1.0 + m * m)).normalized()
    o = (sx * S.sh_top_hx(0.0), 0.0, H["z1"])
    return Matrix(((X.x, Y.x, Z.x, o[0]), (X.y, Y.y, Z.y, o[1]), (X.z, Y.z, Z.z, o[2]), (0, 0, 0, 1)))


def _pockets():
    """Every pocket cut into the housing from outside: (frame, (y0, y1, z0, z1) in that frame, depth, kind)."""
    out = []
    along, hl, zc = SLOT["cheek"]
    ya, yb, zf = SLOT["crown"]
    for sx in (-1, 1):
        for k in range(3):                                    # three vents in each nose cheek
            z = zc + k * SLOT["pitch"]
            out.append((_cheek(sx), (along * CHEEK_LEN - hl, along * CHEEK_LEN + hl, z, z + SLOT["h"]), SLOT["depth"], "vent"))
        for k in range(2):                                    # two in each crown bevel, ahead of the taper
            z = zf + k * SLOT["pitch"]
            out.append((_crown(sx), (ya, yb, z, z + SLOT["h"]), SLOT["depth"], "vent"))
        out.append((_taper(sx), (*WIN["y"], -WIN["s"][1], -WIN["s"][0]), WIN["depth"], "window"))   # the opening in the taper facet over the arch: down to the tube
    return out


def chin_edge(sx):
    """The edge between the chin and a nose cheek, from the nose face down to the flank: in the cheek's own (y, z)."""
    nb = H["nose_z"][0]
    drop = (nb - H["z0"]) / (H["nose"] - H["chin_y"])          # the chin falls this much per unit of y
    return (0.0, nb), (CHEEK_LEN, nb - drop * H["cheek_n"])


def build_head(mats, root):
    """The carriage, docked over track A (the origin cell): nose toward -Y, tail toward +Y."""
    hx, z0, z1 = H["hx"], H["z0"], H["z1"]
    # --- housing: the convex block of hull_planes(), every edge broken
    verts, faces = _polytope(hull_planes())
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in verts]
    for f in faces:
        bm.faces.new([vs[k] for k in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    hull = P.obj_from_bmesh("_hull", bm, mats["AnodGreen"])
    P.bevel(hull, H["bevel"], 1, angle_deg=9.0)                 # every facet edge gets its edge break, the shallow ones too
    hull.data.materials.append(mats["Gunmetal"])
    hull.data.materials.append(mats["Bore"])
    # --- cut: the tunnel (flat sides, round crest), the stepped bay in the top, the vents, the two windows
    hw, zb = TU["hw"], z0 - 0.05
    mouth = [(-hw, zb), (hw, zb)] + [(hw * math.cos(math.radians(a)), ARCH_Z + hw * math.sin(math.radians(a))) for a in (180.0 * i / 28 for i in range(29))]
    bm = bmesh.new()
    P.add_solid(bm, lambda tmp: P.add_prism(tmp, mouth, -hx - 0.05, hx + 0.05, P.PRISM_ALONG_X))
    P.boolean(hull, P.cutter_from_bmesh(bm))
    for outline, zf in ((_bay(-BAY["rim"]), z1 - BAY["step"]), (_bay(), BAY["floor"])):       # the step, then the bay proper
        bm = bmesh.new()
        P.add_solid(bm, lambda tmp: P.add_prism(tmp, outline, zf, z1 + 0.05))
        P.boolean(hull, P.cutter_from_bmesh(bm))
    pockets = _pockets()
    bm = bmesh.new()
    for frame, (ya, yb, za, zb_), depth, _ in pockets:        # (they do not overlap: one cutter)
        P.add_solid(bm, lambda tmp: P.add_prism(tmp, P.rect(-depth, 0.03, ya, yb), za, zb_, frame))
    P.boolean(hull, P.cutter_from_bmesh(bm))
    slots_mat = list(hull.data.materials)
    dark, bore = slots_mat.index(mats["Gunmetal"]), slots_mat.index(mats["Bore"])
    e = 1e-4
    inv = [(frame.inverted(), box, depth, kind) for frame, box, depth, kind in pockets]
    bay, ledge = _bay(), _bay(-BAY["rim"])
    own = hull.data.attributes.new("uv_own", "INT", "FACE")    # pocket faces: islands of their own in the AO atlas (export_glb._own_islands)
    for poly in hull.data.polygons:
        c, n = poly.center, poly.normal
        in_bay = _inside(bay, c.x, c.y) and BAY["floor"] - e < c.z < z1 - BAY["step"] - 1e-3
        in_tunnel = abs(c.y) < hw + e and c.z < TU["top"] + e and abs(n.x) < 0.5 and not (abs(n.z) > 0.99 and c.z < z0 + e and abs(c.y) > hw - e)
        kind = None
        for m, (ya, yb, za, zb_), depth, k in inv:
            q = m @ c
            if -depth - e < q.x < -2e-4 and ya - e < q.y < yb + e and za - e < q.z < zb_ + e:
                kind = k
        if kind == "vent":
            poly.material_index = bore
        elif kind == "window" or in_bay or in_tunnel:
            poly.material_index = dark
        if kind or in_bay or (_inside(ledge, c.x, c.y) and BAY["floor"] - e < c.z < z1 - 1e-4):
            own.data[poly.index].value = 1
    parts = [hull]
    # --- the coil in the bay: a bobbin between two flanges on a steel shaft, between the two bearings
    (ca, cb), cz = CO["y"], CO["z"]
    bm = bmesh.new()
    _along_y(bm, [(0.0, ca), (CO["r"], ca), (CO["r"], cb), (0.0, cb)], 0.0, cz, 32)
    wind = M.variant(mats, "CopperWind", "ShuttleWind")
    wind["wind"] = wind_groove()
    wind["windAxis"] = [0.0, 0.0, -1.0]                        # glTF -Z = the piece's +Y: the turns stack along the rods
    parts.append(P.obj_from_bmesh("_coil", bm, wind))
    bm = bmesh.new()
    for ya, yb in ((ca - CO["flange_t"], ca), (cb, cb + CO["flange_t"])):
        _along_y(bm, [(0.0, ya), (CO["flange_r"] - 0.002, ya), (CO["flange_r"], ya + 0.002), (CO["flange_r"], yb - 0.002), (CO["flange_r"] - 0.002, yb), (0.0, yb)],
                 0.0, cz, 32)
    parts.append(P.obj_from_bmesh("_flanges", bm, mats["Gunmetal"]))
    bm = bmesh.new()
    _along_y(bm, [(0.0, BAY["nose"][0] - 0.004), (0.011, BAY["nose"][0] - 0.004), (0.011, BAY["tail"][0] + 0.004), (0.0, BAY["tail"][0] + 0.004)], 0.0, cz, 14)
    parts.append(P.obj_from_bmesh("_shaft", bm, mats["Steel"]))
    # --- bronze: the two bearing tubes the carriage rides on. A thin bush proud of the nose face; the tube proper
    #     through the bay (the two bars in it), behind both openings in the flanks, out through the deck and on
    #     beyond the tail (two tubes round the two rods, no block)
    r, rb, g = SL["r"], SL["bush_r"], SL["groove"]
    yn, ys, ye = -S.SH_DOCK_NOSE, -H["nose"] + SL["start"], S.SH_DOCK_TAIL
    prof = [(0.0, yn), (rb - 0.003, yn), (rb, yn + 0.003), (rb, ys), (r - 0.004, ys), (r, ys + 0.004)]
    prof += [(r, ye - 0.022), (r - g, ye - 0.021), (r - g, ye - 0.015), (r, ye - 0.014)]      # a machined groove near the tail end
    prof += [(r, ye - 0.004), (r - 0.004, ye), (0.0, ye)]
    bm = bmesh.new()
    for sx in (-1, 1):
        _along_y(bm, prof, sx * ROD["x"], ROD["z"], 28)
    parts.append(P.obj_from_bmesh("_bronze", bm, mats["Brass"]))
    P.finish(hull, 9.0, weighted=False)                         # ... and stays a hard crease: milled planes, nothing rounded
    for part in parts[1:]:                                      # (the shallowest, crown against taper, is 12 degrees; the turned parts stay round)
        P.finish(part, 15.0, weighted=False)
    head = P.join(parts, "ShuttleHead")
    head.parent = root

    # --- emerald strips: round both tunnel mouths; and ONE line round the front: up the chin edge of a cheek,
    #     across the foot of the nose face, down the chin edge of the other cheek
    bm = bmesh.new()
    pr, (v0, v1) = LED["proud"], LED["front"]
    for sx in (-1, 1):
        xa, xb = sorted((sx * (hx - 0.003), sx * (hx + pr)))
        ring = P.box_profile(hw + LED["arch"][0], hw + LED["arch"][1], xa, xb)
        P.add_solid(bm, lambda tmp: P.add_loft(tmp, P.arch_rings(ring, ARCH_Z, z0 + 0.007, segments=28), cap_start=True, cap_end=True))
        (ya, za), (yb, zb_) = chin_edge(sx)                    # a band on the cheek, just above the edge it shares with the chin
        quad = [(ya - 0.002, za + v0), (yb, zb_ + v0), (yb, zb_ + v1), (ya - 0.002, za + v1)]
        frame = _cheek(sx)
        P.add_solid(bm, lambda tmp: P.add_loft(tmp, [[tuple(frame @ Vector((x, y, z))) for y, z in quad] for x in (-0.003, pr)], cap_start=True, cap_end=True))
    nb, e = H["nose_z"][0], H["nose_hx"] + 0.001                # ... and the same band across the foot of the nose face
    P.add_solid(bm, lambda tmp: P.add_box(tmp, -e, e, -H["nose"] - pr, -H["nose"] + 0.003, nb + v0, nb + v1))
    led = P.obj_from_bmesh("ShuttleLED", bm, M.variant(mats, "LEDEmerald", "ShuttleGlow"), root)
    P.finish(led, 50.0, weighted=False)
    return head, led


def wind_groove():
    """[y of the first turn, pitch, crown] of the coil's winding: drawn analytically by web/kit.js."""
    return [CO["y"][0], (CO["y"][1] - CO["y"][0]) / CO["turns"], 0.22]


# ------------------------------------------------------------------ whole
def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    o.update(build_track(mats, root))
    for name, cell, _ in LANES:
        o[f"Pad{name}LED"] = build_pad(mats, root, name, cell)
    o["Stanchions"] = build_stanchions(mats, root)
    o["GuideRods"] = build_rods(mats, root)
    o["ShuttleHead"], o["ShuttleLED"] = build_head(mats, root)
    if with_marble:                                            # the frame of the concept: carriage over B, an orb on either track
        for ob in (o["ShuttleHead"], o["ShuttleLED"]):
            ob.location.y += S.SH_TRAVEL
        o["Marble"] = P.build_marble(mats, (0.07, 0.0, S.MARBLE_RIDE_Z), parent=root)
        o["MarbleB"] = P.build_marble(mats, (0.21, S.SH_TRAVEL, S.marble_ride_z(S.MARBLE_R * S.SH_GROW)), parent=root, name="MarbleB")
        o["MarbleB"].scale = (S.SH_GROW,) * 3
    return o


def metadata():
    lanes = []
    for name, cell, _ in LANES:
        ox, oy = S.cell_origin(cell)
        lanes.append(dict(name=name.lower(), cell=list(cell), path=lane_path(cell).to_json(), dockS=S.PORT_PLANE,
                          pad=[ox, oy, S.SLATE_TOP_Z + PAD["proud"]], padR=(PAD["r_in"] + PAD["r_out"]) / 2, padGlow=f"Pad{name}Glow"))
    return dict(
        path=lane_path(CELL_A).to_json(),
        posed=list(MOVERS),                                    # the runtime slides both along `travel`
        anchors=dict(
            lanes=lanes, travel=[0.0, S.SH_TRAVEL, 0.0], grow=S.SH_GROW, growSpan=list(S.SH_GROW_SPAN),
            # (the carriage reaches `nose` toward -Y and `tail` toward +Y of the track it is docked over)
            head=dict(hx=H["hx"], nose=H["nose"], tail=H["tail"], z0=H["z0"], z1=H["z1"], tunnelHw=TU["hw"], tunnelTop=TU["top"],
                      topHx=H["crown"][1], topHxTail=H["taper"]["hx"], taperY=list(TAPER_Y), noseHx=H["nose_hx"], crownZ=H["crown"][0],
                      tubeUnderBevel=[round(v, 4) for v in S.SH_TUBE_UNDER_BEVEL], bayHx=BAY["mid"][1],
                      centre=[0.0, (H["tail"] - H["nose"]) / 2, (H["z0"] + H["z1"]) / 2], dockNose=S.SH_DOCK_NOSE, dockTail=S.SH_DOCK_TAIL,
                      planes=len(hull_planes())),
            rodX=ROD["x"], rodZ=ROD["z"], rodR=ROD["r"], bearingR=SL["r"],
            grownTopZ=round(S.SH_GROWN_TOP_Z, 5), clearanceOverGrownMarble=round(TU["top"] - S.SH_GROWN_TOP_Z, 4),
            clearanceOverRims=round(H["z0"] - max(S.TRAY_H, S.RAIL_Z + S.RAIL_R), 4)))
