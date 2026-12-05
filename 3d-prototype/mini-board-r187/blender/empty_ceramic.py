"""Empty Ceramic tile: the blank spacer. The kit's base tray with all four walls closed, nothing else.

    EmptyCeramic
      Tray          the very shell every other tile is cut from (parts.build_base_tray): same outer
                    footprint, rim height, corner chamfers, edge break and recessed floor inlay as the
                    Pulse Core and the pipes, with no port notch and no channel

No track, no mechanism, no ornament: a plain recessed porcelain tray, like the blank trays of
concept-art/isometric-3d/board-mockup-4x4.jpg. It carries no marble path (`path` is empty and
`kind` is "blank"), so a circuit never routes through it; the viewer places it as decor.
"""
import materials as M
import parts as P

TILE = dict(
    name="empty_ceramic", root="EmptyCeramic", kind="blank", title="Empty Ceramic",
    ports=(),                               # zero cut-outs: nothing to verify against the port spec
    ao_size=1024,
    no_ao=set(), lathe_uv=set(), movers=set(),
    warm_parts=set(),                       # no copper / brass: the warm-bounce mask stays empty
    uv_density={"Tray": 1.0},
    casters=["Tray"],
)


def build(mats=None, procedural=True, with_marble=False):
    mats = mats or M.make_materials(procedural)
    root = P.new_empty(TILE["root"])
    o = {TILE["root"]: root}
    o["Tray"] = P.build_base_tray(mats, ports=(), parent=root)
    return o


def metadata():
    return dict(path=[], anchors={})
