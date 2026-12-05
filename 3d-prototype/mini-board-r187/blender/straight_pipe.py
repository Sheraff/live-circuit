"""Straight Pipe tile: the plainest thing the kit can build.

    StraightPipe
      Tray          ceramic shell, walls on the two closed sides (N / S)
      TroughLiner   brushed steel U-channel, port plane to port plane
      TroughSlate   dark slate bed
      Rails         two bronze rails, machined cap on both port planes
"""
import materials as M
import parts as P
import spec as S

TILE = dict(
    name="straight_pipe", root="StraightPipe", kind="through", title="Straight Pipe",
    ports=("W", "E"),                       # canonical travel: in at ports[0], out at ports[1]
    ao_size=1024,
    no_ao=set(), lathe_uv=set(), movers=set(),
    warm_parts={"Rails"},
    uv_density={"Tray": 0.85, "TroughSlate": 1.2, "TroughLiner": 1.2, "Rails": 1.5},
    casters=["Tray", "Rails", "TroughLiner"],
)


def path():
    return P.through_path()


def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    o["Tray"] = P.build_base_tray(mats, ports=("E",), channel_start=-0.6, parent=root)
    o["TroughLiner"], o["TroughSlate"] = P.build_trough_along(mats, path(), (True, True), parent=root)
    o["Rails"] = P.build_rails(mats, path(), ("cap", "cap"), parent=root)
    return o


def metadata():
    return dict(path=path().to_json(), anchors={})
