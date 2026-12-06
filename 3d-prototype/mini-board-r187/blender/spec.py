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

# -------------------------------------------------------------- momentum bend
# Measured off momentum-bend.jpg. Ports W (in) and S (out): the Elbow Pipe's own bend (same lead through
# the wall, same centre-line radius) about the SW corner. Outside it, concentric with it, the accelerator:
# a gunmetal tube bent round the outer arc, a champagne cap on either end (they run on over the rim, as
# painted), four copper coil bands.
MB_CENTRE = (-EL_R, -EL_R)
MB_BANK = dict(deg=8.0, ramp=0.28)                          # the track banks into the turn: flat at both ports, full bank over the middle
MB_BANK_PIVOT = (-PORT_CUT_W / 2, LINER_LIP_Z)              # it tips about the inner lip of the trough (u: left of travel, z)
MB_SPINE_R = 0.084                                          # the rubber tube: radius
MB_SPINE_RC = EL_R + PORT_CUT_W / 2 + MB_SPINE_R - 0.002    # radius of its centre line about MB_CENTRE: it hugs the outer lip of the trough
MB_SPINE_Z = FLOOR_Z + MB_SPINE_R - 0.010                   # height of its axis: it lies a hair into the floor
MB_SPINE_END = 5.0                                          # degrees short of either wall: it ends on the floor, clear of the rim
MB_CAP = dict(len=0.050, proud=0.006, chamfer=0.005)        # end ferrules
MB_COIL_DEG = (72.0, 54.0, 36.0, 18.0)                      # the four clamps, in travel order (angle about MB_CENTRE from +X)
MB_CLAMP = dict(hl=0.046, t=0.014, sink=0.0015, chamfer=0.004, lip=0.003, lip_w=0.009,     # a strap over the tube, a raised lip at either end ...
                foot_w=0.026, foot_h=0.011, screw=0.024, screw_r=0.0072)                   # ... its outer foot bolted to the ceramic
MB_LED = dict(hw=0.0042, a0=48.0, a1=132.0, bezel=0.0040)   # LED slit over each clamp's crest (angles round the tube, 90 = top)
MB_RIBS = dict(n=30, hw=0.0030, reach=0.116, h=0.0022)      # radial stator slats on the bed, under the rails
MB_GAIN = 2.1                                               # exit speed / entry speed
assert MB_CENTRE[0] + MB_SPINE_RC + MB_SPINE_R + MB_CLAMP["t"] + MB_CLAMP["lip"] + MB_CLAMP["foot_w"] < TRAY_SIZE / 2 - WALL_T - 0.04, "the clamps must stand clear of the far walls"
assert (MB_SPINE_RC - MB_SPINE_R - MB_CAP["proud"]) * math.sin(math.radians(MB_SPINE_END)) > 0.035, "the tube must end clear of the rim"
assert NOTCH_Z + PORT_CUT_W * math.sin(math.radians(MB_BANK["deg"])) < FLOOR_Z - 0.010, "the banked trough must not lift out of its channel"

# ------------------------------------------------------------- alternator gate
# Measured off alternator-gate.jpg / alternator-gate-straight.jpg. In at W, straight on to E, or turned
# 90 degrees out of S; N is closed (the gear bay). The cam is the user's schematic, number for number,
# with "the channel" = the lane a marble needs (2 * AG_WALL wide, centred on the track):
#   - the "far wall" is the line y = AG_WALL; the pivot is ON it, opposite the middle of the side branch
#   - divert: one straight edge on the far wall; one concave face, a circle about the inner corner of the
#     junction with the channel width for radius (so it is tangent to the far wall upstream and leads the
#     marble round); one convex back, a circle about the pivot through the tip (which comes out at the
#     channel width as well)
#   - let through: the same cam turned 180 degrees: its straight edge is the far wall, the rest is out of the lane
AG_WALL = MARBLE_R * MARBLE_BOOST + 0.0022                  # 0.085: half the lane
AG_PIVOT = (0.0, AG_WALL)
AG_CORNER = (-AG_WALL, -AG_WALL)                            # the inner corner the turn goes round
AG_GUIDE_R = 2 * AG_WALL                                    # concave face of the cam
AG_GUIDE_SWEEP = 82.5                                       # it leads the marble this far round the 90 degrees
AG_TIP = (AG_CORNER[0] + AG_GUIDE_R * math.sin(math.radians(AG_GUIDE_SWEEP)), AG_CORNER[1] + AG_GUIDE_R * math.cos(math.radians(AG_GUIDE_SWEEP)))
AG_CAM_R = math.hypot(AG_TIP[0] - AG_PIVOT[0], AG_TIP[1] - AG_PIVOT[1])     # the convex back: about the pivot, through the tip
AG_PATH_R = 0.064                                           # the marble swings wide of the corner: it runs along the cam
AG_RAIL_BEND = 0.045                                        # centre-line radius of the two rail elbows
AG_RAIL_END = 0.178                                         # where the two far rails stop either side of the turntable
AG_CORNER_CHAMFER = 0.020                                   # the two ceramic corners inside the junction
AG_MODULE = 0.005                                           # one gear module for the whole train
AG_TEETH = dict(turntable=56, idler=24, driven=32, pinion=12)
AG_GEAR_Z = (0.064, SLATE_TOP_Z, 0.106)                     # under side of every gear, top of the turntable's (flush with the bed), top of the others
AG_POCKET_R = AG_MODULE * AG_TEETH["turntable"] / 2 + AG_MODULE + 0.005
AG_CAM = dict(z0=0.110, z1=0.190, hub_r=0.128, feather=0.004, bevel=0.0035)     # z0: it swings over the bay floor, the liner and the idler; z1: 80 % of the first cut
AG_WELL = 0.005                                             # each gear sits in a round well this much bigger than its tips


def _polar(origin, dist, deg):
    return (origin[0] + dist * math.cos(math.radians(deg)), origin[1] + dist * math.sin(math.radians(deg)))


def _mesh(a, b):
    return AG_MODULE * (AG_TEETH[a] + AG_TEETH[b]) / 2      # centre distance of two gears in mesh


_idler = _polar(AG_PIVOT, _mesh("turntable", "idler"), math.degrees(math.atan2(4, 3)))
_driven = _polar(_idler, _mesh("idler", "driven"), 9.5)
AG_GEARS = dict(idler=_idler, driven=_driven, pinion=_polar(_driven, _mesh("driven", "pinion"), 123.0))   # axes (the turntable's is AG_PIVOT)
AG_POSTS = ((0.136, 0.382), (0.369, 0.228))                 # the two steel posts of the bridge
AG_STRAP = dict(z0=0.114, z1=0.124, hw=0.0105, boss=0.0165)
AG_LED = dict(turn=(0.0, -0.345), straight=(0.345, 0.0), hl=0.027, hw=0.0095)
AG_SWITCH = 0.42                                            # seconds the cam takes to turn over


def ag_tip_r(name):
    return AG_MODULE * AG_TEETH[name] / 2 + AG_MODULE


# nothing the cam swings over is in its way: the rail elbows and the far rail ends are outside its circle
_elbow = math.hypot(RAIL_GAUGE / 2 + AG_RAIL_BEND, AG_WALL + RAIL_GAUGE / 2 + AG_RAIL_BEND) - AG_RAIL_BEND - RAIL_R
assert _elbow - AG_CAM_R > 0.005 and math.hypot(AG_RAIL_END, AG_WALL - RAIL_GAUGE / 2 - RAIL_R - 0.003) - AG_CAM_R > 0.005, "the cam must swing clear of the rails"
assert AG_GEAR_Z[2] < AG_CAM["z0"] - 0.003 and LINER_LIP_Z < AG_CAM["z0"] - 0.003, "the cam must swing clear of the idler and the liner"
_h = TRAY_SIZE / 2 - WALL_T
for _n, _c in AG_GEARS.items():                             # ceramic lands round the wells: never thinner than two edge bevels
    assert _h - _c[1] - ag_tip_r(_n) - AG_WELL > 2.5 * EDGE_BEVEL and _c[1] - ag_tip_r(_n) - AG_WELL - PORT_CUT_W / 2 > 2.4 * EDGE_BEVEL, f"{_n}: land too thin"
assert math.hypot(AG_GEARS["pinion"][0] - _idler[0], AG_GEARS["pinion"][1] - _idler[1]) - ag_tip_r("pinion") - ag_tip_r("idler") - 2 * AG_WELL > 2.5 * EDGE_BEVEL

# ------------------------------------------------------------------ resonator
# Measured off resonator.jpg (a 3x3 board at 288 px per unit: +X = 204 px right / 132 px down, +Y = 204 px
# right / 132 px up, +Z = 221 px up). The first multi-cell piece: three cells in a row along Y. The two wing
# cells are straight pipes under a pickup arch; the centre cell is a ring with one exit, the same way.
RS_CELLS = ((0, -1), (0, 0), (0, 1))                        # left wing, centre core, right wing: (i, j) -> x = i, y = j
# pickup arch (wing cell, in that cell's own frame; the coupler leaves on the side that faces the centre cell)
RS_ARCH = dict(depth=0.184, flange=0.030, ri=0.214, ro=0.274, cz=0.150,       # two broad steel flanges, a true half circle off the feet
               bars=21, bar_r=0.0115, bar_rho=0.246,                           # the turns: round copper bars between the flanges
               led=(0.2190, 0.2340), screw_deg=7.5)                            # LED arc on each outward flange face; one screw per flange end
RS_FOOT = dict(hx=0.112, y0=0.194, y1=0.300, z0=FLOOR_Z - 0.003, z1=0.150, chamfer=0.008)
RS_TERMINAL = dict(hx=0.062, y0=0.256, y1=0.302, z1=0.208)                     # on the inner foot, between the flanges: the rods plug into it
# couplers: two brass rods from the terminal over both tray walls into the bezel, each carrying an open copper spring
RS_ROD = dict(x=0.054, z=0.174, r=0.0090, collar_r=0.0150)
RS_SPRING = dict(mean_r=0.0245, wire_r=0.0085, pitch=0.0240, a=(0.312, 0.452), b=(0.548, 0.634))   # two sections, either side of the clamp
RS_CLAMP = dict(hx=0.112, y0=0.455, y1=0.545, z0=TRAY_H - 0.002, z1=0.226, chamfer=0.010,            # it stands on both rims, over the seam
                base=0.022, led_hx=0.066, led_hy=0.0125)
# centre core
RS_BEZEL = dict(ro=0.330, top=0.200, chamfer=0.012, land_in=0.2640, led_in=0.2510, led_z=0.184, wall_base=0.2480)   # a broad dark land, a narrow lit rim inside it
RS_COIL = dict(r_out=0.2460, r_in=PC_COIL_R_IN, out_z=SLATE_TOP_Z, in_z=0.066, turns=14, bowl=1.7)   # a copper-lined bowl: its lip is FLUSH with the slate bed of the exit
RS_SOCKET_LIFT = -0.030                                      # the Pulse Core's dish, this much lower: at the bottom of the bowl
RS_WELL_Z = 0.006                                            # ... so the well under the core is cut deeper than the kit's
RS_LUG = dict(angles=(45.0, 135.0, 225.0, 315.0), r_in=0.2760, r_out=0.3700, hw=0.034, plate=0.024, leg=0.030,
              led_r=(0.290, 0.336), led_hw=0.0080)
RS_CHANNEL_START = 0.150                                     # the trough is cut from here; the bowl then cuts its own round bite out of it
RS_LINER_START = 0.212                                       # the steel liner starts here, inside the bezel wall, clear of the bowl
RS_RAIL_START = 0.240                                        # the rails start just outside the lip of the bowl: they never cross the copper
RS_EXIT_GAP = RAIL_GAUGE / 2 + RAIL_R + 0.014              # half width of the gap the exit cuts in the bezel: the rails and a little air
RS_GROW = 1.12                                               # the induced orb: the sum of the two that passed
RS_MARBLE_REST_Z = PC_SOCKET_FLOOR_Z + RS_SOCKET_LIFT + 0.001 + MARBLE_R * RS_GROW
RS_HOP_Z = marble_ride_z(MARBLE_R * RS_GROW) + 0.006         # it is lifted out of the bowl to just over its riding height ...
RS_HOP = dict(rise=0.078, down=(0.200, 0.262))               # ... and let down onto the rails as it crosses the lip
RS_ARCH_CLEARANCE = RS_ARCH["cz"] + RS_ARCH["bar_rho"] - RS_ARCH["bar_r"] - MARBLE_BOOSTED_TOP_Z
assert RS_ARCH_CLEARANCE > 0.10, "a boosted marble must roll well clear under a pickup arch"
assert RS_FOOT["y0"] > PORT_CUT_W / 2 + 0.03, "arch feet must stand clear of the trough liner"
assert RS_ROD["z"] - RS_SPRING["mean_r"] - RS_SPRING["wire_r"] > TRAY_H + 0.004, "the springs must clear both tray rims"
assert RS_ROD["z"] + RS_ROD["r"] < RS_BEZEL["top"] - RS_BEZEL["chamfer"] - 0.002, "the rods enter the bezel's vertical wall"
assert RS_CLAMP["y0"] < TILE_SIZE / 2 - TILE_CLEARANCE - 0.02 and RS_CLAMP["y1"] > TILE_SIZE / 2 + TILE_CLEARANCE + 0.02, "the clamp stands on both rims"
_lug = RS_LUG["r_in"] * math.sin(math.radians(45.0)) - RS_LUG["hw"] * math.cos(math.radians(45.0))
assert _lug > PORT_CUT_W / 2 + 0.004, "the two front lugs must stand clear of the exit trough"
assert RS_EXIT_GAP > MARBLE_R * RS_GROW + 0.03, "the induced orb must pass through the gap in the bezel"
assert RS_RAIL_START > math.sqrt(RS_COIL["r_out"] ** 2 - (RAIL_GAUGE / 2 - RAIL_R) ** 2), "the exit rails must start outside the copper"
assert PC_SOCKET_FLOOR_Z + RS_SOCKET_LIFT > RS_WELL_Z + 0.003, "the dish must fit in the well"
assert math.hypot(RS_LINER_START, PORT_W / 2) > RS_COIL["r_out"] + 0.001 and math.hypot(RS_LINER_START, PORT_CUT_W / 2) < RS_BEZEL["ro"] - 0.02 and RS_EXIT_GAP < PORT_W / 2 - 0.005, "the liner must start hidden in the bezel wall"

# ------------------------------------------------------------- shuttle 2x
# Read off shuttle-2x.jpg (a 1 x 2 piece on a 3 x 4 board at ~277 px per unit). Two cells in a row along Y, a
# straight pipe through each; a gantry of two guide rods spans both, from a stanchion on the outer floor of the
# one to a stanchion on the outer floor of the other, and a carriage slides along it from over one track to over
# the other. The carriage hangs from the rods: it touches neither tray, and clears both rims and both pairs of
# rails on its way across. All numbers in the frame of the cell the carriage is docked over (track along X).
SH_CELLS = ((0, 0), (0, 1))                                  # track A (the origin cell), track B
SH_GROW = 1.18                                               # what the carriage does to the orb under it
SH_GROWN_TOP_Z = marble_ride_z(MARBLE_R * SH_GROW) + MARBLE_R * SH_GROW
# The carriage (the user's schematic + notes): long and narrow along the rods, a slightly tear-drop, all-bevel block of
# anodised metal, only a little wider than the two bronze bearing tubes it rides on. Its POINTY end is the nose (-Y,
# toward the stanchion of track A: the face the two rods enter); its BLUNT end is the tail (+Y). The tunnel is at
# y = 0, nearer the tail. Every face is a plane (see shuttle_2x.hull_planes):
SH_HEAD = dict(hx=0.160, nose=0.316, tail=0.210, z0=0.150, z1=0.440, bevel=0.0034,
               nose_hx=0.0875, nose_z=(0.290, 0.388),         # nose: an upright face the rods enter, long tapering cheeks
               cheek_n=0.115, chin_y=0.156,                   # (this long in y), a chin at about 40 degrees down to the base,
               brow_knee=(0.292, 0.415), brow_y=0.236,        # a forehead at 48 degrees up to the knee (|y|, z), then a brow at 24 up to the top: every crease over 20 degrees,
               shoulder=(0.55, 0.45, 0.70),                   # and a facet across either top corner of the nose (its normal: out, forward, up)
               tail_hx=0.102, tail_z=(0.226, 0.300),          # tail: an upright face, short steep cheeks from y = cheek_y,
               cheek_y=0.159, heel_y=0.159, deck_y=0.100,     # ... a short heel, a sloping deck the two tubes leave by
               crown=(0.345, 0.098),                          # the flanks: upright up to z, then one long bevel in to this half width of the top (WIDER than the nose face)
               taper=dict(y=(-0.175, 0.100), hx=0.054, k=0.94))   # ... and the top is that wide only at the nose: from y[0] a second, oblique facet narrows it to `hx` at y[1] (k: its run per unit of drop)
SH_TUNNEL = dict(hw=0.118, top=0.306)                        # the arch the orb passes through: half width, crest
SH_ROD = dict(x=0.050, z=0.362, r=0.0160)                    # two guide rods, close together: they enter the nose face
SH_SLEEVE = dict(r=0.035, bush_r=0.021, nose=0.006, start=0.056, out=0.014, groove=0.003)   # two bronze bearing tubes round the rods: a thin bush proud of
                                                             # the nose face, the tube proper from `start` behind it to a stub `out` beyond the tail
SH_BAY = dict(step=0.010, rim=0.008, floor=0.366,            # a narrow stepped hexagonal recess in the top, pointing at the nose
              nose=(-0.120, 0.018), mid=(-0.065, 0.040), tail=(0.070, 0.034))   # (y, half width) of its nose edge, its widest, its tail edge
SH_COIL = dict(r=0.024, y=(-0.076, 0.046), z=0.404, turns=18, flange_r=0.0275, flange_t=0.006)  # in the saddle between the two tubes, a little above them
SH_SLOT = dict(h=0.0075, pitch=0.0185, depth=0.012,          # air vents: three in each nose cheek (the side), two in each crown bevel behind it
               cheek=(0.62, 0.032, 0.292), crown=(-0.200, -0.100, 0.020))       # (along the cheek, half length, lowest z) / (y0, y1, lowest, up the bevel)
SH_WINDOW = dict(y=(-0.040, 0.095), s=(0.022, 0.092), depth=0.046)   # an OPENING in each taper facet over the arch (s: DOWN the facet from the edge of the top): the bearing tube shows in it
SH_LED = dict(arch=(0.0040, 0.0150), front=(0.003, 0.014), proud=0.0010)   # round the tunnel mouths; one line up a chin edge, across the nose, down the other
SH_STANCHION = dict(hx=0.120, y0=0.338, y1=0.426, z1=0.424, chamfer=0.014, foot_hx=0.164, foot_h=0.014)
SH_BUMPER = dict(base_r=0.037, base=0.012)                   # one on each rod, the same on both posts: a gunmetal seat, no brass
SH_PAD = dict(r_in=0.0400, r_out=0.0550, proud=0.0012)       # the ring in the slate under each docking position
SH_TRAVEL = TILE_SIZE                                        # from over track A to over track B
SH_GROW_SPAN = (-0.070, 0.110)                               # where under the carriage the orb grows (x along the track)
SH_DOCK_NOSE = SH_HEAD["nose"] + SH_SLEEVE["nose"]           # where a docked carriage's bushes end = where the bumpers of that side begin
SH_DOCK_TAIL = SH_HEAD["tail"] + SH_SLEEVE["out"]            # the tail is shorter: bare rod shows between it and its post
def ARCH_RING_TOP(y):
    """Top of the LED band round a tunnel mouth at y (0 where there is none)."""
    r = SH_TUNNEL["hw"] + SH_LED["arch"][1]
    return SH_TUNNEL["top"] - SH_TUNNEL["hw"] + math.sqrt(r * r - y * y) if abs(y) < r else 0.0


def sh_top_hx(y):
    """Half width of the flat top at y: full as far as the taper begins, then narrowing toward the tail."""
    (ya, yb), xb = SH_HEAD["taper"]["y"], SH_HEAD["taper"]["hx"]
    return SH_HEAD["crown"][1] + (xb - SH_HEAD["crown"][1]) * max(0.0, y - ya) / (yb - ya)


def sh_tube_under(y):
    """How far under the taper facet the bearing tube lies at y."""
    (ya, yb), k = SH_HEAD["taper"]["y"], SH_HEAD["taper"]["k"]
    m = (SH_HEAD["taper"]["hx"] - SH_HEAD["crown"][1]) / (yb - ya)
    xp = SH_HEAD["crown"][1] + m * (y - ya)
    return (xp - SH_ROD["x"] + k * (SH_HEAD["z1"] - SH_ROD["z"])) / math.sqrt(1 + m * m + k * k) - SH_SLEEVE["r"]


def sh_taper_foot(y):
    """Height at which the taper facet reaches the flank at y (it only shows there where this is under the crown line)."""
    return SH_HEAD["z1"] - (SH_HEAD["hx"] - sh_top_hx(y) - 0.0) / SH_HEAD["taper"]["k"]


SH_TUBE_UNDER_BEVEL = (sh_tube_under(SH_WINDOW["y"][1]), sh_tube_under(SH_WINDOW["y"][0]))   # at the tail end and the nose end of the opening
assert SH_TUNNEL["top"] - SH_GROWN_TOP_Z > 0.03, "a grown orb must pass under the carriage with room to spare"
assert SH_TUNNEL["hw"] > RAIL_GAUGE / 2 + RAIL_R + 0.010 and SH_TUNNEL["hw"] > MARBLE_R * SH_GROW + 0.03, "the tunnel must clear rails and orb"
assert SH_HEAD["z0"] > max(TRAY_H, RAIL_Z + RAIL_R) + 0.010, "the sliding carriage must clear both tray rims and both pairs of rails"
assert SH_ROD["z"] - SH_SLEEVE["r"] > SH_TUNNEL["top"] + 0.02 and SH_COIL["z"] - SH_COIL["r"] > SH_TUNNEL["top"] + 0.02 and SH_BAY["floor"] > SH_TUNNEL["top"] + 0.02, "bearings, coil and bay sit above the tunnel"
assert SH_ROD["z"] - SH_SLEEVE["r"] - SH_GROWN_TOP_Z > 0.05, "a grown orb passes well under the guide rods"
assert math.hypot(SH_ROD["x"], SH_COIL["z"] - SH_ROD["z"]) > SH_SLEEVE["r"] + SH_COIL["flange_r"] + 0.002 and SH_COIL["z"] + SH_COIL["flange_r"] < SH_HEAD["z1"] - 0.004, "the coil sits in the saddle between the tubes, below the top"
assert SH_ROD["x"] + SH_SLEEVE["bush_r"] + 0.003 < SH_HEAD["nose_hx"] and SH_HEAD["nose_z"][0] + SH_LED["front"][1] + 0.002 < SH_ROD["z"] - SH_SLEEVE["bush_r"] and SH_ROD["z"] + SH_SLEEVE["bush_r"] + 0.003 < SH_HEAD["nose_z"][1], "both rods enter the nose face, over the LED line"
assert SH_HEAD["nose"] - SH_HEAD["cheek_n"] > SH_TUNNEL["hw"] + SH_LED["arch"][1] + 0.02 and SH_HEAD["cheek_y"] > SH_TUNNEL["hw"] + SH_LED["arch"][1] + 0.02 and SH_HEAD["crown"][0] > SH_TUNNEL["top"] + SH_LED["arch"][1] + 0.02, "the tunnel mouths lie in the flat of the flanks"
assert 0.012 < SH_TUBE_UNDER_BEVEL[0] < SH_TUBE_UNDER_BEVEL[1] < SH_WINDOW["depth"] - 0.006 and sh_tube_under(SH_HEAD["tail"]) > 0.005, "the tubes lie close under the taper facets: they show in the openings and nowhere break the skin"
assert all(sh_taper_foot(i / 100) > ARCH_RING_TOP(i / 100) + 0.018 for i in range(-15, 16)), "the taper facets come down the flanks clear of the tunnel mouths and their LED"
assert sh_top_hx(SH_BAY["tail"][0]) > SH_BAY["tail"][1] + SH_BAY["step"] + SH_BAY["rim"] and sh_top_hx(SH_BAY["mid"][0]) > SH_BAY["mid"][1] + SH_BAY["step"] + SH_BAY["rim"], "the bay fits in the narrowing top"
assert (SH_HEAD["nose"] + SH_HEAD["tail"]) / (2 * SH_HEAD["hx"]) > 1.6 and SH_HEAD["crown"][1] > SH_HEAD["nose_hx"] + 0.008 and SH_HEAD["nose"] > SH_HEAD["tail"] + 0.08, "oblong, and the nose is the long end"
assert PORT_CUT_W / 2 + 0.05 < SH_DOCK_TAIL < SH_DOCK_NOSE <= SH_STANCHION["y0"] - SH_BUMPER["base"] and SH_STANCHION["y1"] < TRAY_SIZE / 2 - WALL_T, "stanchions stand on the outer floor"

# --------------------------------------------------------------------- camera
CAM_ELEVATION_DEG = 40.0   # concept is slightly steeper than true isometric (35.26)
CAM_AZIMUTH_DEG = 45.0     # camera sits toward +X / -Y
CAM_ORTHO_SCALE = 2.016    # world units across the 1024 px frame
CAM_TARGET = (0.0, 0.0, 0.057)

PORT_ANGLE = {"E": 0.0, "N": math.pi / 2, "W": math.pi, "S": -math.pi / 2}


# --------------------------------------------------------- multi-cell pieces
# A polyomino is several cells that share one origin: cell (i, j) is the 1 x 1 square centred on
# (i, j) * TILE_SIZE in the piece's own frame, with its own tray (hairline seam to its neighbours) and its
# own ports. A port of a piece is (side, cell); a plain tile is the piece with the one cell (0, 0).
def cell_origin(cell=(0, 0)):
    return (cell[0] * TILE_SIZE, cell[1] * TILE_SIZE)


def footprint(cells=((0, 0),)):
    """(x0, x1, y0, y1): the port planes that bound the piece."""
    xs, ys = [c[0] for c in cells], [c[1] for c in cells]
    return ((min(xs) - 0.5) * TILE_SIZE, (max(xs) + 0.5) * TILE_SIZE, (min(ys) - 0.5) * TILE_SIZE, (max(ys) + 0.5) * TILE_SIZE)


def port_key(side, cell=(0, 0)):
    """Name of a piece's port in the metadata: "E@0,-1" (a plain tile keeps the bare side, "E")."""
    return f"{side}@{cell[0]},{cell[1]}"
