"""Elbow Pipe tile: one 90 deg bend between two adjacent ports (canonical: E and N).

    ElbowPipe
      Tray          ceramic shell: outer L-wall on the two closed sides (W / S) and a solid,
                    chamfered inner-corner island inside the bend
      TroughLiner   brushed steel U-channel swept around the bend
      TroughSlate   dark slate bed
      Rails         two concentric bronze rails (radii EL_R -+ RAIL_GAUGE / 2)

The track leaves both ports exactly like a straight tile (same notch, same gauge, perpendicular to
the port plane), so the elbow snaps to anything in any of its four rotations.
"""
import math

import materials as M
import parts as P
import spec as S

TILE = dict(
    name="elbow_pipe", root="ElbowPipe", kind="through", title="Elbow Pipe",
    ports=("E", "N"),
    ao_size=1024,
    no_ao=set(), lathe_uv=set(), movers=set(),
    warm_parts={"Rails"},
    uv_density={"Tray": 0.85, "TroughSlate": 1.2, "TroughLiner": 1.2, "Rails": 1.5},
    casters=["Tray", "Rails", "TroughLiner"],
)


def path():
    return P.elbow_path()


def pocket_outline():
    """Recessed floor: the chamfered inner rectangle minus the quarter disc of the island."""
    h = S.TRAY_SIZE / 2 - S.WALL_T
    c = S.INNER_CORNER_CHAMFER
    rb = S.EL_ISLAND_R + 0.02            # (ends inside the channel cut, which trims it to the island)
    cx, cy = S.EL_CENTRE
    pts = [(-h + c, -h), (h - c, -h), (h, -h + c)]
    pts += [(cx + rb * math.cos(math.radians(a)), cy + rb * math.sin(math.radians(a))) for a in range(270, 179, -3)]
    pts += [(-h + c, h), (-h, h - c), (-h, -h + c)]
    return pts


def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    channel = P.elbow_path(extend=0.1).outline(S.PORT_CUT_W / 2)
    o["Tray"] = P.build_base_tray(mats, ports=(), pocket=pocket_outline(), cuts=[(channel, S.NOTCH_Z)], parent=root)
    o["TroughLiner"], o["TroughSlate"] = P.build_trough_along(mats, path(), (True, True), parent=root)
    o["Rails"] = P.build_rails(mats, path(), ("cap", "cap"), parent=root, step_deg=4.5, segments=20)
    return o


def metadata():
    return dict(path=path().to_json(), anchors=dict(bendCentre=list(S.EL_CENTRE), bendRadius=S.EL_R))
