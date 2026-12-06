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
# Round 3 palette rule: metals mirror a white-card tent whose walls sit at radiance ~1, so a
# metal's base colour is (almost) the colour it shows on a flat top. The values below were
# closed against regions sampled from pulse-core.jpg (tools/sample_regions.py), not picked from
# "physical" copper / gold tables, which read as cheap orange and canary yellow under a tent.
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
#   spin        radial anisotropy strength: lathe-turned / spun metal around the tile axis
#   under       what the part rests on (hex): tints the downward half of its reflections
#   ao          baked-AO strength;  aoOpen: upward reflections of a convex part stay unoccluded
#   env         environment (tent) gain for this material
#   area        key softbox size seen by this material (1 = full softbox, <1 = crisper streak)
#   keySpec     key-light specular gain (metals already mirror the key softbox in the tent)
# Anodised parts (Gunmetal, Heatsink) are a dyed oxide skin over metal, hence metallic 0.65: the
# diffuse share is what keeps their shadow side a lifted, velvety charcoal instead of a black
# mirror of the floor.
PALETTE = {
    "Ceramic":     dict(color="#E9E3DB", metallic=0.0, roughness=0.56,
                        kit=dict(micro="ceramic", grain=0.30, grainRough=0.24, mottle=0.035, speck=0.10)),
    "CeramicFloor": dict(color="#E2D9CA", metallic=0.0, roughness=0.62,
                         kit=dict(micro="ceramic", grain=0.34, grainRough=0.24, mottle=0.04, speck=0.10)),
    "Board":       dict(color="#D4C6B1", metallic=0.0, roughness=0.80,
                        kit=dict(micro="board", grain=0.34, grainRough=0.16, mottle=0.018, speck=0.05)),
    "BoardLine":   dict(color="#B3A18B", metallic=0.0, roughness=0.85),
    "Ground":      dict(color="#ECE8DC", metallic=0.0, roughness=0.90,
                        kit=dict(micro="board", grain=0.16, grainRough=0.08, mottle=0.012)),
    "Slate":       dict(color="#3F403B", metallic=0.0, roughness=0.62,
                        kit=dict(micro="slate", grain=0.45, grainRough=0.28, mottle=0.06, speck=0.14)),
    "Steel":       dict(color="#BDB6AB", metallic=1.0, roughness=0.38,
                        kit=dict(grain=0.05, grainRough=0.18)),
    "Gunmetal":    dict(color="#3F3B36", metallic=0.65, roughness=0.44,
                        kit=dict(spin=0.60, keySpec=0.55, under="#B0A594", ao=0.4)),
    "Pewter":      dict(color="#6F665D", metallic=1.0, roughness=0.36,
                        kit=dict(spin=0.60, keySpec=0.8)),
    "RingBore":    dict(color="#554B43", metallic=1.0, roughness=0.36,
                        kit=dict(spin=0.40, under="#7A4630")),
    "HeatsinkRib": dict(color="#8A847B", metallic=1.0, roughness=0.42,
                        kit=dict(area=0.40, ao=0.35)),
    "Heatsink":    dict(color="#3A3935", metallic=0.65, roughness=0.50,
                        kit=dict(grain=0.03, grainRough=0.12, ao=0.7)),
    "CopperRail":  dict(color="#B28672", metallic=1.0, roughness=0.20,
                        kit=dict(area=0.30, under="#5A4638", aoOpen=1.0)),
    "CopperCoil":  dict(color="#9A5C40", metallic=1.0, roughness=0.38,
                        kit=dict(spin=0.50, grooveTilt=0.9, grooveLine=0.9)),
    "Gold":        dict(color="#C9A04C", metallic=1.0, roughness=0.22,
                        kit=dict(spin=0.45)),
    "Champagne":   dict(color="#A08258", metallic=1.0, roughness=0.36,
                        kit=dict(spin=0.45)),
    "Brass":       dict(color="#A88C58", metallic=1.0, roughness=0.34,
                        kit=dict(area=0.35, under="#8A5A40", aoOpen=0.8)),
    "LED":         dict(color="#FFDDA0", metallic=0.0, roughness=0.40,
                        emission="#FFC878", emission_strength=3.0),
    # ---- mini-board palette (booster coil, rail cannon). Same rule as above: sampled from the
    # concept sheets, then closed in the viewer. The two colour anodisings follow Gunmetal: a dyed
    # oxide skin over metal (metallic < 1), satin, a restrained key highlight. That is what keeps
    # them from reading as glossy plastic or as a neon mirror.
    "CeramicFloorMint":  dict(color="#D6E5DA", metallic=0.0, roughness=0.62,
                              kit=dict(micro="ceramic", grain=0.34, grainRough=0.24, mottle=0.035, speck=0.08)),
    "CeramicFloorBlush": dict(color="#E6D2CA", metallic=0.0, roughness=0.62,
                              kit=dict(micro="ceramic", grain=0.34, grainRough=0.24, mottle=0.035, speck=0.08)),
    # r187 look: under a real HDR softbox studio the two anodisings are what they are in the concepts,
    # satin metal (the bead blast shows in the highlight) sealed under a thin glossy skin (`coat`).
    # The skin is what rolls a crisp softbox line along every bevel; the metal below keeps the
    # shadow side a deep jewel tone instead of a flat matte plastic.
    "AnodTeal":    dict(color="#0D6763", metallic=0.86, roughness=0.34,
                        kit=dict(grain=0.05, grainRough=0.18, keySpec=0.25, ao=0.75, coat=0.55, coatRough=0.14)),
    "AnodRed":     dict(color="#B2553E", metallic=0.82, roughness=0.36,
                        kit=dict(grain=0.05, grainRough=0.18, keySpec=0.25, ao=0.75, coat=0.50, coatRough=0.16)),
    # lathe-brushed, not buffed: `brush` = [scratch relief, tiles per unit across the scratches,
    # scratch tiles per turn, tone / roughness contrast]; see KIT_BRUSH in web/kit.js
    "SteelFunnel": dict(color="#857F79", metallic=1.0, roughness=0.46,
                        kit=dict(spin=0.60, keySpec=0.45, env=0.95, brush=[1.2, 6.0, 1.0, 0.16])),
    "BrassClamp":  dict(color="#BDA96E", metallic=1.0, roughness=0.26,
                        kit=dict(area=0.45, grain=0.04, grainRough=0.14, ao=0.6)),
    # copper wound across an arch: the turns stack along the rail axis, so the shader draws them as
    # a band-limited linear groove (`wind` = [pitch, crown]); see blender/booster_coil.py
    "CopperWind":  dict(color="#B5826A", metallic=1.0, roughness=0.34,
                        kit=dict(windTilt=0.9, windLine=0.6, area=0.5)),
    "LEDCyan":     dict(color="#CFF6EC", metallic=0.0, roughness=0.40,
                        emission="#7FE8D6", emission_strength=1.6),
    "EnergyGold":  dict(color="#FFE7B0", metallic=0.0, roughness=0.40,
                        emission="#FFC766", emission_strength=1.4),
    "JewelAmber":  dict(color="#FFE9B8", metallic=0.0, roughness=0.25,
                        emission="#FFD27A", emission_strength=1.8),
    "Bore":        dict(color="#231C18", metallic=0.3, roughness=0.70),
    # the cased LED pane that splits the cannon barrel: bronze gone dull and brown with heat
    "BronzeTarnish": dict(color="#7C6244", metallic=1.0, roughness=0.50,
                          kit=dict(grain=0.05, grainRough=0.16, area=0.35, ao=0.6)),
    # ---- Arc 1 mechanisms (heavy core, aegis clamp). Same rule again: sampled from the concept sheets.
    # Armour plate: a warm bronze / taupe, brushed around the core it wraps (the same lathe brush as the
    # cannon's funnel, much quieter), satin, not buffed.
    "ArmorBronze": dict(color="#A28B77", metallic=1.0, roughness=0.50,
                        kit=dict(grain=0.11, grainRough=0.30, mottle=0.10, speck=0.10, keySpec=0.45, env=0.90, ao=0.85)),
    "ArmorSteel": dict(color="#6E7072", metallic=0.92, roughness=0.52,
                       kit=dict(grain=0.11, grainRough=0.30, mottle=0.11, speck=0.12, keySpec=0.45, env=0.90, ao=0.85)),
    "ChargeAmber": dict(color="#FFD77A", metallic=0.0, roughness=0.40,
                        emission="#FFB52E", emission_strength=1.6),
    "CeramicFloorBlue": dict(color="#D5DEEB", metallic=0.0, roughness=0.62,
                             kit=dict(micro="ceramic", grain=0.34, grainRough=0.24, mottle=0.035, speck=0.08)),
    # the third anodising of the kit: the very lacquer of AnodTeal / AnodRed (satin metal under a thin
    # glossy skin, same grain, same restrained key glint), dyed cobalt
    "AnodBlue":    dict(color="#5875A9", metallic=0.84, roughness=0.35,
                        kit=dict(grain=0.05, grainRough=0.18, keySpec=0.25, ao=0.75, coat=0.52, coatRough=0.15)),
    # charcoal rubber (clamp faces, wall pads): a matt dielectric, a little dusty
    "RubberCharcoal": dict(color="#47484B", metallic=0.0, roughness=0.82,
                           kit=dict(micro="slate", grain=0.22, grainRough=0.18, mottle=0.03, ao=0.9)),
    # the steel of the Aegis wall (pillar slabs, table): the kit's brushed Steel, a cooler silver next to the cobalt
    "WallSteel":   dict(color="#B3B5B7", metallic=1.0, roughness=0.36,
                        kit=dict(grain=0.06, grainRough=0.18, keySpec=0.5, ao=0.75)),
    "ShieldCyan":  dict(color="#D4FBFF", metallic=0.0, roughness=0.40,
                        emission="#5FE6F5", emission_strength=1.6),
    # the energy pane: one alpha-blended layer. glTF carries the tint and the opacity; the Fresnel edge
    # and the glowing rims are drawn by the viewer (`shield` = [rim width, rim gain, fresnel gain])
    "ShieldGlass": dict(color="#8FE9F7", metallic=0.0, roughness=0.12, alpha=0.30,
                        emission="#4FDDF0", emission_strength=0.6,
                        kit=dict(shield=[0.014, 3.2, 1.4], orbs=False)),
    # ---- splitter (splitter.jpg): a paler, slightly cool floor; a polished wedge; plain machined metals
    # (the collar is turned about a horizontal axis: no `spin`, which is anisotropy about a vertical one)
    "CeramicFloorPale": dict(color="#DEDFDC", metallic=0.0, roughness=0.62,
                             kit=dict(micro="ceramic", grain=0.34, grainRough=0.24, mottle=0.035, speck=0.08)),
    "BladeSteel":  dict(color="#DEDDDA", metallic=1.0, roughness=0.27,
                        kit=dict(area=0.85, grain=0.03, grainRough=0.10, env=1.15, ao=0.6)),
    "CollarSteel": dict(color="#85827E", metallic=0.95, roughness=0.40,
                        kit=dict(area=0.50, grain=0.05, grainRough=0.18, keySpec=0.5, ao=0.65)),
    "CopperPlate": dict(color="#B4805F", metallic=1.0, roughness=0.32,
                        kit=dict(area=0.40, grain=0.05, grainRough=0.16, ao=0.7)),
    # the flat land of the splitter's head: the same steel as its ground bevels (BladeSteel), left satin
    "BladeSatin":  dict(color="#CBC7BE", metallic=1.0, roughness=0.30,
                        kit=dict(area=0.55, grain=0.05, grainRough=0.16, ao=0.7)),
    # the gold third of the splitter's hinge: satin, turned about a horizontal axis (so: no spin)
    "HingeGold":   dict(color="#C6A565", metallic=1.0, roughness=0.30,
                        kit=dict(area=0.40, grain=0.05, grainRough=0.16, ao=0.7)),
    "SparkWarm":   dict(color="#FFF1D6", metallic=0.0, roughness=0.50,
                        emission="#FFD9A0", emission_strength=4.0, kit=dict(orbs=False)),
    # ---- momentum bend (momentum-bend.jpg). The spine and its fittings are bent / turned about horizontal
    # axes: plain satin metals, no `spin`
    "AccelGunmetal": dict(color="#5A5753", metallic=0.90, roughness=0.42,
                          kit=dict(area=0.55, grain=0.05, grainRough=0.18, keySpec=0.5, ao=0.7)),
    "AccelBrass":  dict(color="#B7A47E", metallic=1.0, roughness=0.32,
                        kit=dict(area=0.45, grain=0.05, grainRough=0.16, ao=0.7)),
    "AccelCopper": dict(color="#B56E45", metallic=1.0, roughness=0.34,
                        kit=dict(area=0.45, grain=0.06, grainRough=0.18, ao=0.7)),
    "StatorCopper": dict(color="#A87552", metallic=1.0, roughness=0.36,
                         kit=dict(area=0.40, ao=0.8)),
    "CoilAmber":   dict(color="#FFD58A", metallic=0.0, roughness=0.40,
                        emission="#FFAE38", emission_strength=1.6),
    # ---- alternator gate (alternator-gate.jpg): bronze-brass (not gold), a dark brushed deck, amber tell-tales
    "GearBrass":   dict(color="#96744E", metallic=1.0, roughness=0.34,
                        kit=dict(area=0.40, grain=0.04, grainRough=0.14, ao=0.75)),
    "CamBrass":    dict(color="#A07C56", metallic=1.0, roughness=0.32,
                        kit=dict(area=0.50, grain=0.05, grainRough=0.14, ao=0.7)),
    "GateDeck":    dict(color="#4B4844", metallic=0.80, roughness=0.44,
                        kit=dict(grain=0.08, grainRough=0.22, keySpec=0.5, ao=0.8)),
    "GateAmber":   dict(color="#FFE2A8", metallic=0.0, roughness=0.40,
                        emission="#FFB040", emission_strength=1.6),
    # ---- resonator (resonator.jpg): a cream basin under the core, blue-grey steel flanges, bright copper
    # turns and springs on yellow brass rods, amber tell-tales
    "CeramicFloorIvory": dict(color="#E7E1D6", metallic=0.0, roughness=0.62,
                              kit=dict(micro="ceramic", grain=0.34, grainRough=0.24, mottle=0.035, speck=0.08)),
    "CeramicFloorCream": dict(color="#ECE1C0", metallic=0.0, roughness=0.62,
                              kit=dict(micro="ceramic", grain=0.34, grainRough=0.24, mottle=0.035, speck=0.08)),
    "ResonSteel":  dict(color="#878C94", metallic=1.0, roughness=0.30,
                        kit=dict(area=0.55, grain=0.05, grainRough=0.16, keySpec=0.5, ao=0.7)),
    # ---- shuttle 2x stanchions: a dark blue-grey gunmetal steel (darker than ResonSteel, a steel and not a brown-black)
    "GunSteel":    dict(color="#5C6067", metallic=1.0, roughness=0.34,
                        kit=dict(area=0.55, grain=0.05, grainRough=0.16, keySpec=0.5, ao=0.7)),
    "ResonRim":    dict(color="#B8B5AE", metallic=1.0, roughness=0.32,
                        kit=dict(spin=0.55, keySpec=0.7)),
    "ResonCopper": dict(color="#B9683C", metallic=1.0, roughness=0.30,
                        kit=dict(area=0.45, grain=0.04, grainRough=0.14, ao=0.75)),
    "ResonBrass":  dict(color="#C8A44E", metallic=1.0, roughness=0.26,
                        kit=dict(area=0.45, ao=0.7)),
    "ResonAmber":  dict(color="#FFE0A0", metallic=0.0, roughness=0.40,
                        emission="#FFB040", emission_strength=1.6),
    # Shuttle 2x: the fourth anodising of the kit (the lacquer of AnodTeal / AnodRed / AnodBlue, dyed emerald)
    # and its emerald-mint tell-tale; everything else on the piece is the shared palette
    "AnodGreen":   dict(color="#137A4C", metallic=0.85, roughness=0.34,
                        kit=dict(grain=0.05, grainRough=0.18, keySpec=0.25, ao=0.75, coat=0.54, coatRough=0.14)),
    "LEDEmerald":  dict(color="#C6FFDC", metallic=0.0, roughness=0.40,
                        emission="#38F58E", emission_strength=1.6),
    "MarbleGlass": dict(color="#F29A1C", metallic=0.0, roughness=0.20,
                        transmission=1.0, ior=1.50),
}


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


def make_materials(procedural=True):
    """Build (or rebuild) every palette material. Returns {name: Material}."""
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


def variant(mats, base, name):
    """A named copy of a palette material, for parts the runtime animates on their own
    (e.g. the emissive strip of one particular arch)."""
    old = bpy.data.materials.get(name)
    if old:
        bpy.data.materials.remove(old)
    mat = mats[base].copy()
    mat.name = name
    mat["base"] = base
    mats[name] = mat
    return mat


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
