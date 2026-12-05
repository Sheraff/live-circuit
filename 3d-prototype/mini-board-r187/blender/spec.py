"""Shared kit dimensions for every block-game tile (Blender units; 1.0 == one tile).

World convention (Blender, Z up):
    +X = East  (screen lower-right in the isometric hero view)
    +Y = North (screen upper-right)
    Z=0 is the top surface of the board; tiles sit on it.

Everything a future tile needs to snap onto the same board / rail network lives
here: tray shell, port cut-outs, trough, rail gauge, marble size.
Measured from concept-art/isometric-3d/pulse-core.jpg at ~508 px per tile unit.
"""
import math

# ---------------------------------------------------------------- tile / tray
TILE_SIZE = 1.0            # board pitch: tiles snap on a 1.0 grid
TILE_CLEARANCE = 0.004     # hairline seam between neighbouring trays (per side)
TRAY_SIZE = TILE_SIZE - 2 * TILE_CLEARANCE
TRAY_H = 0.135             # top of the ceramic rim
WALL_T = 0.066             # ceramic wall thickness
FLOOR_Z = 0.100            # recessed tray floor (recess depth = TRAY_H - FLOOR_Z)
CORNER_CHAMFER = 0.043     # 45 deg chamfer leg on the 4 outer vertical corners
INNER_CORNER_CHAMFER = 0.020
EDGE_BEVEL = 0.011         # machined edge break on every ceramic edge
EDGE_BEVEL_SEGMENTS = 3

# ------------------------------------------------------------ ports / trough
PORT_W = 0.262             # clear slate width == port opening
LINER_T = 0.017            # brushed-steel U-channel lining the trough / notch
PORT_CUT_W = PORT_W + 2 * LINER_T   # width of the notch cut out of the ceramic
NOTCH_Z = 0.040            # bottom of the port cut (ceramic continues below)
TROUGH_DEPTH = 0.016       # slate sits this far below the tray floor
SLATE_TOP_Z = FLOOR_Z - TROUGH_DEPTH
LINER_LIP_Z = FLOOR_Z + 0.004       # liner lip stands proud of the floor
NOTCH_CHEEK_Z = TRAY_H - 0.012      # liner cheeks inside the wall notch

# ---------------------------------------------------------------------- rails
RAIL_GAUGE = 0.162         # centre-to-centre
RAIL_R = 0.024
RAIL_Z = SLATE_TOP_Z + RAIL_R + 0.006   # rail centre height (rails hover a hair above the slate)
PORT_PLANE = TILE_SIZE / 2  # shared port boundary: rails, liner and slate of two neighbours meet exactly here
RAIL_END = PORT_PLANE      # (the ceramic trays keep their hairline seam; the track itself is continuous)
RAIL_CAP_CHAMFER = 0.0032  # machined end break: two caps meeting at a port read as one fine rail joint

# --------------------------------------------------------------------- marble
MARBLE_R = 0.072           # concept proportion (the dish, not the marble, owns the socket)
# height of the marble centre above the rail centres when riding both rails
MARBLE_RIDE_DZ = math.sqrt((MARBLE_R + RAIL_R) ** 2 - (RAIL_GAUGE / 2) ** 2)
MARBLE_RIDE_Z = RAIL_Z + MARBLE_RIDE_DZ
MARBLE_SLATE_CLEARANCE = MARBLE_RIDE_Z - MARBLE_R - SLATE_TOP_Z   # must stay > 0
assert MARBLE_SLATE_CLEARANCE > 0.006, "marble would drag on the slate: narrow the gauge or raise the rails"

# what a booster leaves behind: the orb grows ~15 % (and rides a little higher on the same rails)
MARBLE_BOOST = 1.15


def marble_ride_z(radius=MARBLE_R):
    """Centre height of a marble of `radius` riding both rails."""
    return RAIL_Z + math.sqrt((radius + RAIL_R) ** 2 - (RAIL_GAUGE / 2) ** 2)


MARBLE_BOOSTED_TOP_Z = marble_ride_z(MARBLE_R * MARBLE_BOOST) + MARBLE_R * MARBLE_BOOST

# ---------------------------------------------------------------------- board
BOARD_PITCH = TILE_SIZE    # gameplay boards: one cell per tile
BOARD_T = 0.030            # slab thickness (top at z=0)
BOARD_EDGE_BEVEL = 0.008
BOARD_CORNER_R = 0.070
BOARD_MARGIN = 0.070       # slab edge -> engraved frame line
GRID_LINE_W = 0.0045
GRID_CROSS_ARM = 0.0155     # half length of a cell-centre cross arm *as seen on screen* (world units)
# The hero concept shows the tile on a 3x3 presentation plinth whose cells are
# smaller than a tile; this reproduces that framing.
SHOWCASE_CELLS = 3
SHOWCASE_CELL = 0.640
SHOWCASE_BOARD_OFFSET = (-0.040, 0.040)   # the concept plinth is not centred on the tile

# ----------------------------------------------------------------- pulse core
# Radii / heights measured off pulse-core.jpg through the camera below
# (screen px = 508 * world; +Z = 389 px up, radial depth = 326 px).
PC_RING_R_OUT = 0.292      # bold outer wall
PC_RING_TOP_Z = 0.166      # dark flat land
PC_RING_CHAMFER = 0.013    # outer bevel
PC_RING_LAND_IN = 0.2500   # inner edge of the dark land
PC_COLLAR_DROP = 0.007     # the pewter collar sits this far below the land
PC_COLLAR_IN = 0.2190      # inner lip of the pewter collar
PC_WALL_BASE_R = 0.2040    # foot of the conical inner wall (the plunger emerges from this wall)
PC_GROOVE_Z = 0.1030       # floor of the dark recessed shadow ring around the coil
PC_COIL_R_OUT = 0.1975
PC_COIL_R_IN = 0.1285
PC_COIL_OUT_Z = 0.1190     # winding crest height at the outer turn ...
PC_COIL_IN_Z = 0.0965      # ... and at the inner turn: a concave cone toward the socket
PC_COIL_TURNS = 10
PC_SOCKET_R = 0.1270       # two-tier champagne-gold dish
PC_SOCKET_RIM_Z = 0.0900
PC_SOCKET_TIER_R = 0.1075  # crisp step between the outer and the inner tier
PC_SOCKET_CUP_R = 0.0780   # rim of the cup the marble rests in
PC_SOCKET_CUP_Z = 0.0775
PC_SOCKET_FLOOR_Z = 0.0405
PC_MARBLE_REST_Z = PC_SOCKET_FLOOR_Z + 0.001 + MARBLE_R   # marble centre when seated
PC_PLUNGER_Z = 0.1270
PC_PLUNGER_R = 0.0262
PC_HEATSINK = dict(x0=-0.426, x1=-0.288, y0=-0.125, y1=0.125, z0=FLOOR_Z - 0.004, z1=0.180)

# ----------------------------------------------------------------- elbow pipe
# Canonical ports E + N. The track runs straight through the wall thickness (so the port is the very
# same notch as on every other tile), then sweeps one true 90 deg arc around the inner wall corner.
EL_LEAD = WALL_T + TILE_CLEARANCE            # straight run through the ceramic wall
EL_R = PORT_PLANE - EL_LEAD                  # centre-line radius of the bend (0.430)
EL_CENTRE = (PORT_PLANE - EL_LEAD, PORT_PLANE - EL_LEAD)
EL_ISLAND_R = EL_R - PORT_CUT_W / 2          # the inner-corner island is the quarter disc inside the bend

# --------------------------------------------------------------- booster coil
# Measured off booster-coil.jpg (508 px per unit; +Y = 359 px right / 231 px up; +Z = 389 px up).
# The arches are short along the track (7 turns of copper) and thick radially.
BC_ARCH_X = (-0.170, 0.170)   # the two arches along the rail axis
BC_FLANGE_T = 0.034           # one anodised teal flange
BC_WIND_TURNS = 7
BC_WIND_PITCH = 0.0105
BC_ARCH_DEPTH = 2 * BC_FLANGE_T + BC_WIND_TURNS * BC_WIND_PITCH   # flange + winding + flange, along the rails
BC_ARCH_RI = 0.170            # clear inner radius
BC_ARCH_RO = 0.248            # flange crest
BC_ARCH_CZ = 0.168            # arch centre height (the legs run straight down from here, to the floor)
BC_WIND_RO = BC_ARCH_RO - 0.020   # copper winding crest, recessed between the flanges
BC_WIND_RI = BC_ARCH_RI + 0.010   # ... and on the underside
BC_BELT_T = 0.009                 # brass belt strapped around each leg: how far it stands proud
BC_BELT_Z0 = FLOOR_Z + 0.022      # ... raised off the floor: the teal foot shows below it
BC_BELT_Z1 = FLOOR_Z + 0.058
BC_LED_POS = 0.75                 # accent arc on each outward flange face: 75 % of the way in from the crest
BC_LED_W = 0.008
BC_ARCH_CLEARANCE = BC_ARCH_CZ + BC_ARCH_RI - MARBLE_BOOSTED_TOP_Z
assert BC_ARCH_CLEARANCE > 0.07, "a boosted marble must roll cleanly under both arches"
assert BC_ARCH_RI - BC_BELT_T > PORT_CUT_W / 2 + 0.008, "arch feet must stand clear of the trough liner"

# ---------------------------------------------------------------- rail cannon
# Measured off rail-cannon.jpg. Input port W, muzzle flush with the E edge. The receiver (bezel,
# funnel, contact ring) sits off-centre toward the port, which leaves the barrel its length; the
# receiver's own radii below are measured from RC_CX.
RC_CX = -0.060
RC_TOP_Z = 0.148              # ONE height: flat top of the terracotta bezel == flat steel land == LED boss
RC_BEZEL_R_OUT = 0.275        # anodised terracotta bezel: vertical wall, pronounced chamfer, thin flat top
RC_BEZEL_CHAMFER = 0.025
RC_BEZEL_R_IN = 0.2395
RC_BEZEL_TOP_Z = RC_TOP_Z
RC_LAND_R_IN = 0.195          # flat brushed-steel land around the funnel
RC_BOWL_R_BOTTOM = 0.112      # the funnel falls from the land to here ...
RC_BOWL_BOTTOM_Z = 0.058
RC_BOWL_POWER = 1.3           # ... as a bowl (steeper at the rim)
RC_RING_R = 0.110             # brass contact ring standing in the funnel: the rails are welded onto its flange
RC_RING_TOP_Z = RAIL_Z - RAIL_R + 0.0012
RC_CUP_R = 0.084              # dish the marble drops into
RC_CUP_RIM_Z = RC_RING_TOP_Z
RC_CUP_FLOOR_Z = 0.056
RC_MARBLE_REST_Z = RC_CUP_FLOOR_Z + 0.001 + MARBLE_R
RC_RAIL_STOP = 0.072          # entry rails run onto the ring and end this far from its centre
RC_CHANNEL_START = 0.150      # tray channels start here (hidden under the mechanism)
RC_WELL_R = 0.205             # pocket in the tray under the funnel (centred on the tile)
RC_JEWEL_X = RC_CX + 0.190    # capacitor LED, recessed in a boss of the steel land that reaches in toward the cup
RC_JEWEL_R = 0.026
RC_BOSS_R = 0.043
RC_BARREL_X0 = RC_CX + RC_BEZEL_R_OUT - 0.016   # the barrel grows straight out of the (uncut) bezel wall
RC_BARREL_X1 = PORT_PLANE     # muzzle face on the tile boundary
RC_BARREL_R = 0.074           # ONE cylinder, split lengthwise into two half-round rails ...
RC_BARREL_AXIS_Z = 0.132
RC_BARREL_WALL = 0.017        # ... each one a shell of even thickness around a bore of its own shape
RC_PANE_HW = 0.0110           # ... by a bronze-cased LED pane, a hair shy of the barrel's crest
RC_PANE_LED_HW = 0.0045
RC_PANE_SHY = 0.002
RC_DECK_Z = FLOOR_Z + 0.003   # flat gunmetal deck in the E notch; the lead pins stand on it
RC_BLADE_TOP_Z = RC_BARREL_AXIS_Z + RC_BARREL_R - RC_PANE_SHY
assert RC_WELL_R - RC_CX < RC_BEZEL_R_OUT - 0.005, "the tray pocket must stay hidden under the bezel"

# ----------------------------------------------------------------- heavy core
# Measured off heavy-core.jpg. The core itself (ring, coil, socket, exit track) is the Pulse Core's,
# number for number; what makes it heavy is the armour that fills the basin around it.
HC_FRAME_H = 0.408            # half extent of the armour body (a shadow gap short of the ceramic wall)
HC_TOP_CHAMFER = 0.038        # ONE pronounced chamfer around the top of the whole body, steel and bronze alike
HC_CORNER_CHAMFER = 0.056     # plan chamfer of its four corners
HC_HOLE_R = PC_RING_R_OUT + 0.010   # the body hugs the ring: a dark machined gap all around it
HC_HOLE_CHAMFER = 0.016       # ... and breaks into the bore with a chamfer
HC_PLATE_TOP_Z = 0.204        # ONE height: steel corners and bronze flanks are flush (above the ring land, 0.166)
# Steel / bronze seams, +Y side (mirrored in Y), as (x, y) polylines from the outer flank to the middle.
# Neither is a straight cut: each runs in from the flank, turns 45 degrees, then runs along the tile.
HC_SEAM_BACK = [(-0.255, 0.345), (-0.315, 0.285)]    # ... on to the housing bay: the whole back face is steel
HC_SEAM_FRONT = [(0.220, 0.325), (0.290, 0.255)]     # ... on to the exit channel: the whole front face is steel
HC_CHANNEL_HW = PORT_CUT_W / 2 + 0.004               # the exit channel through the front of the body
HC_HOUSING = dict(x0=-0.420, x1=-0.286, y0=-0.152, y1=0.152, z0=FLOOR_Z - 0.004, z1=0.226)   # charge housing
HC_BAR = dict(len=0.074, w=0.036, pitch=0.049, x=-0.354, h=0.0040)   # three charge bars, side by side along Y
# Two static brass arms out of the housing, either side of the plunger (the Pulse Core's own):
# straight out, a rounded 90 degree bend about midway along the plunger, down to the coil.
HC_ARM = dict(y0=0.028, y1=0.086, top=0.216, t=0.032, x_front=-0.154, r_out=0.040, foot=0.120)
HC_PLUNGER_STROKE = 0.030

# ---------------------------------------------------------------- aegis clamp
# Measured off aegis-clamp.jpg. Input port W; the receiver (collar, funnel, cup: the Rail Cannon's
# funnel and cup, number for number) sits a little toward the port, the shield bumper replaces the
# whole E wall of the tray.
AC_CX = -0.035
AC_COLLAR_R_OUT = 0.272       # anodised cobalt collar: vertical wall, pronounced chamfer, broad flat top
AC_COLLAR_R_IN = 0.2135
AC_COLLAR_TOP_Z = 0.156
AC_COLLAR_CHAMFER = 0.020
AC_LAND_Z = RC_TOP_Z          # brushed steel land + funnel inside the collar
AC_MARBLE_REST_Z = RC_MARBLE_REST_Z
AC_RAIL_STOP = RC_RAIL_STOP
AC_CHANNEL_START = 0.150
AC_WELL_R = 0.205
# Each clamp is two parts. The ARM: a flat curved plate lying on the collar's rim and following its
# curve, turning (horizontally) about a brass stud on that rim, toward the front wall. The HEAD: a hammer
# head hinged (vertically) on the upper side of the arm, whose rubber face dips into the bowl beside the orb;
# it lifts to clear the rim when the arm swings out. Angles are measured at the receiver's axis from +X.
# The stud is all but at the wall end of the arm, which is rounded about it: there is no tail.
AC_ARM = dict(a1=110.0, r_in=0.2145, r_out=0.2775, z0=AC_COLLAR_TOP_Z + 0.004, t=0.030,
              stud_deg=28.0, stud_r=0.2460)
AC_HINGE = dict(y=0.2560, z=0.2120, r=0.0185)     # the head's hinge: axis along the track, over the arm
AC_HEAD = dict(neck_hw=0.040, hw=0.054, top=0.2330, neck_z0=0.1985, back=0.142, z0=0.122)
AC_PAD_FACE_Y = MARBLE_R + 0.002    # grip face of a closed pad: it holds the marble at its equator
AC_PAD = dict(t=0.026, z0=0.100, teeth=9, depth=0.0062)   # thick charcoal rubber, horizontal sawtooth
AC_CLAMP_OPEN_DEG = 13.0      # the arm swings out by this much ...
AC_HEAD_LIFT_DEG = 27.0       # ... once the head has lifted by this much
# The front wall: ONE body of the collar's blue anodised metal, standing between the two side borders
# of the tray (it ends where they start). Two parts of different thickness: a thick FOOT that replaces
# the front border and overtakes its front edge (LED bar, rubber pads), and on it the thinner upper wall
# (pillars + bridge) that stops midway through that border; a bevel joins the two.
AC_BUMPER_X0 = 0.330          # inner face of the bridge
AC_BUMPER_X1 = 0.4945         # front face of the foot (the rubber pads stand out a little)
AC_SILL_Z = 0.050             # the E wall is cut down to this sill between the side borders; the wall stands on it
AC_DECK_Z = 0.176             # top of the foot and of the bridge between the pillars
AC_WALL_HY = TRAY_SIZE / 2 - WALL_T + 0.0005     # the wall ends where the side borders start (just inside them)
AC_FOOT_HY = 0.352                               # the thick foot is shorter: it ends halfway along each pillar
# pillars: inner faces all but flat to the top (a very slight bevel), so the barrier comes out of them
AC_PYLON = dict(x0=0.300, x1=TRAY_SIZE / 2 - WALL_T / 2, y0=0.270, y1=AC_WALL_HY, top=0.330, out=0.040, inner=0.010,
                front=0.030, back=0.026, shoulder=0.024)
AC_INSERT = dict(x0=0.335, x1=0.428, y0=0.378, z0=0.150)   # steel let into each pillar from its outer side: a blue U around it
AC_TABLE = dict(x0=0.380, x1=0.470, hy=0.225, top=0.210, cx=0.022, cy=0.046)
AC_SLOT = dict(x0=0.343, x1=0.373)  # emitter slot along the bridge: the barrier stands in it
# the barrier: bottom edge in the slot, both ends in the pillars, top edge (the only free one) below their tops
AC_PANE = dict(x0=0.3525, x1=0.3635, hy=AC_PYLON["y0"] + 0.007, z0=AC_DECK_Z - 0.004, z1=0.294, chamfer=0.0)
assert AC_WELL_R - AC_CX < AC_COLLAR_R_OUT - 0.005, "the tray pocket must stay hidden under the collar"
assert AC_CX + AC_COLLAR_R_OUT < AC_PYLON["x0"] - 0.02, "the collar must stand clear of the bumper"

# ------------------------------------------------------------------- splitter
# Canonical ports: in at W, out at N (left of travel) and S (right). Each branch is the elbow's own
# bend (same lead through the wall, same centre-line radius), so each inner rail is an elbow's inner
# rail; the elbows' outer rails are replaced by one straight rail between the two outputs.
SP_CHILD = 0.80                                # a split marble: two halves, each 0.8 of the radius
# the halves are born side by side, touching, each on its branch centre line: that is this far round the bend
SP_SPLIT_DEG = math.degrees(math.acos(1 - MARBLE_R * SP_CHILD / EL_R))
SP_HIT_X = -EL_R + EL_R * math.sin(math.radians(SP_SPLIT_DEG))   # where the incoming marble's centre stops
SP_ROLL_Z = SLATE_TOP_Z + MARBLE_R             # between the spread rails the marble rolls on the slate
# The head: ONE piece of steel held by the hinge, raised off the bed. A block against the hinge, about a
# rail long, full width and full thickness, unchamfered (the two screws are in it). In front of it the
# blade: an isosceles shark tooth in plan (left and right meet at the point) AND a wedge in elevation
# (top and bottom meet at the point, at a sharper angle), so it ends in ONE point, a little under the
# equator of the incoming marble.
SP_BLADE = dict(z=0.130, t=2 * RAIL_R, hw=0.112, block=(0.012, 0.052), facet=0.055, plunge=0.20)
# ... and that point is where the marble's surface is when its centre stops at SP_HIT_X
SP_TIP_X = SP_HIT_X + math.sqrt(MARBLE_R ** 2 - (SP_ROLL_Z - SP_BLADE["z"]) ** 2)
# The hinge on the straight rail: three equal thirds of the same section, titanium | gold | titanium.
SP_COLLAR = dict(x=RAIL_GAUGE / 2, z=RAIL_Z, r=0.054, hl=0.125, chamfer=0.011)
# The tongue behind the hinge, two layers. Top: as wide as the gold third, copper then (the rounded half)
# titanium. Bottom: all copper, 2/3 of the hinge wide, reaching a bit further back.
SP_TANG = dict(x0=0.120, x1=0.414, hw=SP_COLLAR["hl"] * 2 / 3, t=0.011,
               top_x1=0.388, top_hw=SP_COLLAR["hl"] / 3, top_t=0.010, split=0.262)
assert SP_TIP_X < -0.1 and SP_BLADE["z"] - SP_BLADE["t"] / 2 > SLATE_TOP_Z, "a long tooth, point toward the input, clear of the bed"
assert SP_COLLAR["x"] + SP_COLLAR["r"] < PORT_CUT_W / 2, "the collar must not reach the rear basin"

# --------------------------------------------------------------------- camera
CAM_ELEVATION_DEG = 40.0   # concept is slightly steeper than true isometric (35.26)
CAM_AZIMUTH_DEG = 45.0     # camera sits toward +X / -Y
CAM_ORTHO_SCALE = 2.016    # world units across the 1024 px frame
CAM_TARGET = (0.0, 0.0, 0.057)

PORT_ANGLE = {"E": 0.0, "N": math.pi / 2, "W": math.pi, "S": -math.pi / 2}
