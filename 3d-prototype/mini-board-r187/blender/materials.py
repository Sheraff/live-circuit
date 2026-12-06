"""Material library shared by every tile.

Each material is a single Principled BSDF with *flat* PBR parameters, so the
exact same values survive the glTF export.  With ``procedural=True`` a few
Cycles-only nodes are layered on top (micro bump, brushed streaks, absorbing
glass) for the offline hero render; they never change the base parameters.
"""
import bpy


def srgb(hex_or_rgb):
    """sRGB (hex string or 0-255 tuple) -> linear RGBA tuple."""
    if isinstance(hex_or_rgb, str):
        h = hex_or_rgb.lstrip("#")
        rgb = tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    else:
        rgb = hex_or_rgb

    def lin(c):
        c = c / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (lin(rgb[0]), lin(rgb[1]), lin(rgb[2]), 1.0)


# name -> flat PBR description (colours are sRGB hex, converted on build).
#
# Kit v2: ONE factory palette for every tile. 22 surface materials + 6 emissive presets (the board /
# ground / marble at the end are scene utilities, not tile materials). A tile never adds a material of
# its own: a part that the runtime animates on its own gets a named clone of a preset (`variant`), and
# what differs between two uses of the same metal (a lathe axis, the pitch of a winding) rides in the
# clone's own extras or in TILE["kit"] (see export_glb.apply_tile_kit), never in a new palette entry.
#
# Palette rule (unchanged since round 3): metals mirror a white-card tent whose walls sit at radiance
# ~1, so a metal's base colour is (almost) the colour it shows on a flat top. Kit v2 adds the metal
# rule: every bare metal is metallic 0.88..0.96 with a crisp roughness of 0.20..0.36, so a bevel, a
# gear tooth or a clamp edge rolls a bright softbox line instead of sitting there as flat brown paint.
#
# `kit` holds the look-dev parameters glTF core cannot carry.  They are exported as
# material `extras` and applied by web/kit.js, so every future tile gets the same
# surface treatment just by using these materials:
#   micro       which shared micro-surface texture (assets/textures/micro_<name>.png, tools/make_textures.py):
#               ceramic | board | slate | metal. Default: metal for metals, ceramic otherwise.
#   grain       micro-surface normal strength
#   microScale  multiplier on that texture's tiles per world unit (default 1)
#   grainRough  roughness modulation by the texture's satin mask
#   mottle      albedo clouds (stone / fired clay / paper formation)
#   speck       strength of the flecks baked into the texture (iron specks, fibres, mica glints)
#   coat        clearcoat: the sealed, glossy skin of a dyed anodising over the satin metal below
#   coatRough   its roughness
#   spin        radial anisotropy strength: lathe-turned / spun metal around `spinAxis` (three.js
#               coordinates, default: the origin of the node the material is drawn on)
#   under       what the part rests on (hex): tints the downward half of its reflections
#   ao          baked-AO strength;  aoOpen: upward reflections of a convex part stay unoccluded
#   env         environment (tent) gain for this material
#   area        key softbox size seen by this material (1 = full softbox, <1 = crisper streak)
#   keySpec     key-light specular gain (metals already mirror the key softbox in the tent)
_FLOOR = dict(micro="ceramic", grain=0.34, grainRough=0.24, mottle=0.035, speck=0.08)
# the one anodising recipe of the kit: satin metal (the bead blast shows in the highlight) sealed under a
# thin glossy skin (`coat`). The skin is what rolls a crisp softbox line along every bevel; the metal
# below keeps the shadow side a deep jewel tone instead of a flat matte plastic. Only the dye differs.
_ANOD = dict(grain=0.05, grainRough=0.18, keySpec=0.30, ao=0.75, coat=0.58, coatRough=0.13)
PALETTE = {
    # ---- ceramic (6)
    "Ceramic":     dict(color="#E9E3DB", metallic=0.0, roughness=0.56,
                        kit=dict(micro="ceramic", grain=0.30, grainRough=0.24, mottle=0.035, speck=0.10)),
    "CeramicFloor": dict(color="#E2D9CA", metallic=0.0, roughness=0.62,
                         kit=dict(micro="ceramic", grain=0.34, grainRough=0.24, mottle=0.04, speck=0.10)),
    "CeramicFloorMint":  dict(color="#D6E5DA", metallic=0.0, roughness=0.62, kit=dict(_FLOOR)),
    "CeramicFloorBlush": dict(color="#E6D2CA", metallic=0.0, roughness=0.62, kit=dict(_FLOOR)),
    "CeramicFloorBlue":  dict(color="#D5DEEB", metallic=0.0, roughness=0.62, kit=dict(_FLOOR)),
    "CeramicFloorCream": dict(color="#ECE1C0", metallic=0.0, roughness=0.62, kit=dict(_FLOOR)),
    # ---- core track (4)
    "Slate":       dict(color="#3F403B", metallic=0.0, roughness=0.62,
                        kit=dict(micro="slate", grain=0.45, grainRough=0.28, mottle=0.06, speck=0.14)),
    "CopperRail":  dict(color="#B28672", metallic=0.96, roughness=0.20,
                        kit=dict(area=0.30, under="#5A4638", aoOpen=1.0)),
    # brushed bright steel: liners, pins, bars, brackets, bridges, lugs, rods, blades, machined crests
    "Steel":       dict(color="#C2BDB4", metallic=0.96, roughness=0.30,
                        kit=dict(area=0.55, grain=0.05, grainRough=0.16, keySpec=0.55, ao=0.75, aoOpen=0.5)),
    "Bore":        dict(color="#231C18", metallic=0.3, roughness=0.70),
    # ---- brasses & golds (3)
    # polished / satin gold: the producer dish's outer tier, a hinge barrel
    "Gold":        dict(color="#C9A04C", metallic=0.96, roughness=0.22,
                        kit=dict(spin=0.45, aoOpen=0.5)),
    # machined satin brass: plungers, clamps, collars, pins, gears, cams. Bright enough to read as brass
    # (not as brown bronze) on a flat top, crisp enough to roll a softbox line on every chamfer
    "Brass":       dict(color="#BFA262", metallic=0.96, roughness=0.26,
                        kit=dict(area=0.40, grain=0.04, grainRough=0.12, keySpec=0.60, under="#8A5A40", ao=0.7, aoOpen=0.85)),
    # pale brushed trim: the dish and cup a marble sits in
    "Champagne":   dict(color="#A88A5C", metallic=0.96, roughness=0.32,
                        kit=dict(spin=0.45, aoOpen=0.4)),
    # ---- coppers & bronzes (2 + the rail above)
    # fine wound copper: coils, stators, springs. The windings themselves are analytic (`groove`: concentric
    # around the lathe axis, `wind`: stacked along one axis); a clone of this material carries their numbers
    "CopperCoil":  dict(color="#B06E4A", metallic=0.96, roughness=0.32,
                        kit=dict(area=0.45, grain=0.04, grainRough=0.14, keySpec=0.50, ao=0.8, aoOpen=0.4,
                                 grooveTilt=0.9, grooveLine=0.9, windTilt=0.9, windLine=0.6)),
    # the darker machined warm bronze: armour plate, cased panes, tangs
    "ArmorBronze": dict(color="#9C7C5E", metallic=0.94, roughness=0.34,
                        kit=dict(area=0.50, grain=0.08, grainRough=0.22, mottle=0.05, speck=0.06, keySpec=0.55, ao=0.8, aoOpen=0.5)),
    # ---- steels & gunmetals (3 + Steel above)
    # lathe-brushed, not buffed: `brush` = [scratch relief, tiles per unit across the scratches,
    # scratch tiles per turn, tone / roughness contrast]; see KIT_BRUSH in web/kit.js
    "SteelFunnel": dict(color="#8A847E", metallic=0.96, roughness=0.36,
                        kit=dict(spin=0.60, keySpec=0.50, env=0.95, brush=[1.2, 6.0, 1.0, 0.16])),
    # anodised dark charcoal-pewter: rings, spines, stanchions, decks. A real dark metal now (it was a
    # 65 % metal that read as dull paint): the softboxes run along its edges, its faces stay charcoal
    "Gunmetal":    dict(color="#56534F", metallic=0.90, roughness=0.36,
                        kit=dict(area=0.70, grain=0.05, grainRough=0.16, keySpec=0.70, env=1.08, ao=0.6, aoOpen=0.85)),
    # dark machined fins, rubber-dark pads and sleeves
    "Heatsink":    dict(color="#3B3A37", metallic=0.88, roughness=0.36,
                        kit=dict(area=0.60, grain=0.04, grainRough=0.14, keySpec=0.50, ao=0.7, aoOpen=0.3)),
    # ---- anodised accents (4): one recipe, four dyes
    "AnodTeal":    dict(color="#0D6763", metallic=0.88, roughness=0.32, kit=dict(_ANOD)),
    "AnodRed":     dict(color="#B2553E", metallic=0.88, roughness=0.32, kit=dict(_ANOD)),
    "AnodBlue":    dict(color="#5875A9", metallic=0.88, roughness=0.32, kit=dict(_ANOD)),
    "AnodGreen":   dict(color="#137A4C", metallic=0.88, roughness=0.32, kit=dict(_ANOD)),
    # ---- emissive presets (6). A part the runtime lights on its own draws a clone (`variant`); the
    # runtime sets the level, so one strength serves them all
    "LEDAmber":    dict(color="#FFE0A0", metallic=0.0, roughness=0.40,
                        emission="#FFB446", emission_strength=1.6),
    "LEDCyan":     dict(color="#CFF6F0", metallic=0.0, roughness=0.40,
                        emission="#70E8E0", emission_strength=1.6),
    "LEDEmerald":  dict(color="#C6FFDC", metallic=0.0, roughness=0.40,
                        emission="#38F58E", emission_strength=1.6),
    "EnergyGold":  dict(color="#FFE7B0", metallic=0.0, roughness=0.40,
                        emission="#FFC766", emission_strength=1.4),
    "SparkWarm":   dict(color="#FFF1D6", metallic=0.0, roughness=0.50,
                        emission="#FFD9A0", emission_strength=4.0, kit=dict(orbs=False)),
    # the energy pane: one alpha-blended layer. glTF carries the tint and the opacity; the Fresnel edge
    # and the glowing rims are drawn by the viewer (`shield` = [rim width, rim gain, fresnel gain])
    "ShieldGlass": dict(color="#8FE9F7", metallic=0.0, roughness=0.12, alpha=0.30,
                        emission="#4FDDF0", emission_strength=0.6,
                        kit=dict(shield=[0.014, 3.2, 1.4], orbs=False)),
    # ---- scene utilities (not part of the tile palette): board slab, ground, the reference marble
    "Board":       dict(color="#D4C6B1", metallic=0.0, roughness=0.80,
                        kit=dict(micro="board", grain=0.34, grainRough=0.16, mottle=0.018, speck=0.05)),
    "BoardLine":   dict(color="#B3A18B", metallic=0.0, roughness=0.85),
    "Ground":      dict(color="#ECE8DC", metallic=0.0, roughness=0.90,
                        kit=dict(micro="board", grain=0.16, grainRough=0.08, mottle=0.012)),
    "MarbleGlass": dict(color="#F29A1C", metallic=0.0, roughness=0.20,
                        transmission=1.0, ior=1.50),
}
UTILITY = ("Board", "BoardLine", "Ground", "MarbleGlass")
EMISSIVE = tuple(n for n, p in PALETTE.items() if "emission" in p)
# the factory palette proper: what a tile may be made of
SURFACES = tuple(n for n in PALETTE if n not in UTILITY and n not in EMISSIVE)


def _principled(mat):
    mat.use_nodes = True
    nt = mat.node_tree
    for n in nt.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return nt, n
    raise RuntimeError("no principled bsdf")


def _noise_bump(nt, bsdf, scale, strength, stretch=(1, 1, 1), detail=2.0, distance=0.002):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = stretch
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = detail
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = strength
    bp.inputs["Distance"].default_value = distance
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Fac"], bp.inputs["Height"])
    nt.links.new(bp.outputs["Normal"], bsdf.inputs["Normal"])
    return nz


def _rough_var(nt, bsdf, nz, base, amount):
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.3
    mr.inputs["From Max"].default_value = 0.7
    mr.inputs["To Min"].default_value = max(0.0, base - amount)
    mr.inputs["To Max"].default_value = min(1.0, base + amount)
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])


def _mottle(nt, bsdf, color, amount, scale=7.0):
    """Low-frequency tonal variation (stoneware / travertine), multiplied onto the base colour."""
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = 3.0
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.25
    mr.inputs["From Max"].default_value = 0.75
    mr.inputs["To Min"].default_value = 1.0 - amount
    mr.inputs["To Max"].default_value = 1.0 + amount
    mx = nt.nodes.new("ShaderNodeVectorMath")
    mx.operation = "SCALE"
    mx.inputs[0].default_value = color[:3]
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], mx.inputs["Scale"])
    nt.links.new(mx.outputs["Vector"], bsdf.inputs["Base Color"])


def _spin(nt, bsdf, amount):
    """Lathe-turned finish: circular grooves around the object's Z axis -> radial streak."""
    tg = nt.nodes.new("ShaderNodeTangent")
    tg.direction_type = "RADIAL"
    tg.axis = "Z"
    nt.links.new(tg.outputs["Tangent"], bsdf.inputs["Tangent"])
    bsdf.inputs["Anisotropic"].default_value = amount
    bsdf.inputs["Anisotropic Rotation"].default_value = 0.25


def _add_procedural(name, mat, nt, bsdf, p):
    kit = p.get("kit", {})
    col = srgb(p["color"])
    if name in ("Ceramic", "CeramicFloor"):
        _noise_bump(nt, bsdf, 1100.0, 0.05, distance=0.001)
        _mottle(nt, bsdf, col, kit.get("mottle", 0.0) * 0.6)
    elif name in ("Board", "Ground"):
        nz = _noise_bump(nt, bsdf, 800.0, 0.09, detail=3.0, distance=0.001)
        _rough_var(nt, bsdf, nz, p["roughness"], 0.06)
        _mottle(nt, bsdf, col, kit.get("mottle", 0.0) * 0.55, scale=9.0)
    elif name == "Slate":
        nz = _noise_bump(nt, bsdf, 300.0, 0.12, detail=4.0, distance=0.001)
        _rough_var(nt, bsdf, nz, p["roughness"], 0.08)
    elif name == "CopperRail":
        # brushed along the rail axis (object X): long streaks
        nz = _noise_bump(nt, bsdf, 1.0, 0.10, stretch=(6.0, 900.0, 900.0), distance=0.0005)
        _rough_var(nt, bsdf, nz, p["roughness"], 0.07)
    elif name in ("Steel",):
        nz = _noise_bump(nt, bsdf, 1.0, 0.08, stretch=(8.0, 900.0, 900.0), distance=0.0005)
        _rough_var(nt, bsdf, nz, p["roughness"], 0.06)
    elif name == "Heatsink":
        nz = _noise_bump(nt, bsdf, 600.0, 0.04, distance=0.0005)
        _rough_var(nt, bsdf, nz, p["roughness"], 0.05)
    elif name == "MarbleGlass":
        # honey depth: absorb through the volume instead of tinting the surface
        bsdf.inputs["Base Color"].default_value = (1.0, 0.88, 0.60, 1.0)
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        vol = nt.nodes.new("ShaderNodeVolumeAbsorption")
        vol.inputs["Color"].default_value = (0.98, 0.80, 0.09, 1.0)
        vol.inputs["Density"].default_value = 9.0
        nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])
    if kit.get("spin"):
        _spin(nt, bsdf, kit["spin"])


_PROCEDURAL = False        # the last make_materials() built Cycles node trees (set_own keeps them in step)


def make_materials(procedural=True):
    """Build (or rebuild) every palette material. Returns {name: Material}."""
    global _PROCEDURAL
    _PROCEDURAL = procedural
    mats = {}
    for name, p in PALETTE.items():
        old = bpy.data.materials.get(name)
        if old:
            bpy.data.materials.remove(old)
        mat = bpy.data.materials.new(name)
        nt, bsdf = _principled(mat)
        bsdf.inputs["Base Color"].default_value = srgb(p["color"])
        bsdf.inputs["Metallic"].default_value = p["metallic"]
        bsdf.inputs["Roughness"].default_value = p["roughness"]
        if "ior" in p:
            bsdf.inputs["IOR"].default_value = p["ior"]
        if "transmission" in p:
            bsdf.inputs["Transmission Weight"].default_value = p["transmission"]
        if "alpha" in p:
            bsdf.inputs["Alpha"].default_value = p["alpha"]
            mat.surface_render_method = "BLENDED"
        if "emission" in p:
            bsdf.inputs["Emission Color"].default_value = srgb(p["emission"])
            bsdf.inputs["Emission Strength"].default_value = p["emission_strength"]
        mat.diffuse_color = srgb(p["color"])
        mat.metallic = p["metallic"]
        mat.roughness = p["roughness"]
        mat.use_backface_culling = True     # exported single-sided
        for k, v in p.get("kit", {}).items():   # -> glTF material extras -> web/kit.js
            mat[k] = v
        if procedural:
            _add_procedural(name, mat, nt, bsdf, p)
        mats[name] = mat
    return mats


def variant(mats, base, name, **own):
    """A named clone of a palette material, for a part the runtime animates on its own (the emissive
    strip of one particular arch, a coil that heats). It is the SAME material: same numbers, same kit
    extras. `own` are the few extras that belong to this part alone (the pitch of its windings, its
    lathe axis): they are listed in the clone's `own` extra, so --materials-only keeps them when it
    re-reads the palette. A value of None / 0 switches a palette extra off for this clone."""
    old = bpy.data.materials.get(name)
    if old:
        bpy.data.materials.remove(old)
    mat = mats[base].copy()
    mat.name = name
    mat["base"] = base
    mats[name] = mat
    set_own(mat, **own)
    return mat


def set_own(mat, **own):
    """Extras of one clone (or of one tile's use of a palette material) that the palette does not hold."""
    keys = list(mat.get("own", []))
    for k, v in own.items():
        mat[k] = 0 if v is None else v
        if k not in keys:
            keys.append(k)
    if keys:
        mat["own"] = keys
    if _PROCEDURAL and "spin" in own:              # the Cycles reference follows: lathe-turned, or not
        nt, bsdf = _principled(mat)
        if own["spin"]:
            if not any(n.type == "TANGENT" for n in nt.nodes):
                _spin(nt, bsdf, own["spin"])
            bsdf.inputs["Anisotropic"].default_value = own["spin"]
        else:
            bsdf.inputs["Anisotropic"].default_value = 0.0


def apply_tile_kit(mats, tile):
    """TILE["kit"] = {material: {extra: value}}: what THIS tile's use of a palette material adds to the
    palette recipe (the lathe axis of its receiver, a metal that is not lathe-turned here). The material
    stays the palette's; only these extras are the tile's own."""
    for name, own in tile.get("kit", {}).items():
        set_own(mats[name], **own)


# ----------------------------------------------------------- glTF AO plumbing
def _gltf_output_group():
    """The node group the native glTF exporter reads the occlusion map from."""
    name = "glTF Material Output"
    grp = bpy.data.node_groups.get(name)
    if grp is None:
        grp = bpy.data.node_groups.new(name, "ShaderNodeTree")
        grp.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        grp.nodes.new("NodeGroupInput")
    return grp


def attach_bake_image(mat, image, as_occlusion=False):
    """Add `image` as the active bake target; optionally wire it as glTF AO."""
    nt = mat.node_tree
    tex = nt.nodes.get("BakeAO")
    if tex is None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.name = "BakeAO"
    tex.image = image
    nt.nodes.active = tex
    for n in nt.nodes:
        n.select = (n == tex)
    if as_occlusion:
        g = nt.nodes.get("glTFOut")
        if g is None:
            g = nt.nodes.new("ShaderNodeGroup")
            g.name = "glTFOut"
            g.node_tree = _gltf_output_group()
        nt.links.new(tex.outputs["Color"], g.inputs["Occlusion"])
    return tex
