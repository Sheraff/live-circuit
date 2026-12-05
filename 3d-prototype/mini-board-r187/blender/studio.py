"""Studio lighting shared with the Three.js viewer.

assets/studio_rig.json is the single source of truth: this module turns it into the
Cycles world (procedural equirect) + sun; web/kit.js turns the very same numbers into
the PMREM environment + key light, with the same formula.

Like the real-time viewer, the white-card tent is only visible to glossy rays
("Is Glossy Ray"): diffuse lighting comes from the soft dome + the key.
"""
import json
import math
import os

import bpy
import numpy as np
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RIG_PATH = os.path.join(ROOT, "assets", "studio_rig.json")


def load_rig():
    with open(RIG_PATH) as f:
        return json.load(f)


def _unit(v):
    v = np.asarray(v, dtype=np.float64)
    return v / np.linalg.norm(v)


def _smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def studio_radiance(rig, d, tent=False):
    """Radiance of the studio in directions d (..., 3), Blender space. Mirrors kit.js buildStudio.

    tent=False  the soft dome dielectrics are lit by
    tent=True   the white-card softbox tent metals mirror
    Below the horizon the real-time viewer fakes ground bounce; in Cycles the ground plane and
    the board are really there, so the lower hemisphere is never seen.
    """
    key = _unit(rig["key"]["dir"])
    g = (d @ key) * 0.5 + 0.5
    if tent:
        t = rig["tent"]
        sky = np.asarray(t["wall"], dtype=np.float64)
        lo, hi, hd, ceil = t["awayFromKey"], t["towardKey"], t["horizonDim"], t["ceiling"]
    else:
        dome = rig["dome"]
        sky = np.asarray(dome["color"]) * dome["strength"]
        lo, hi, hd, ceil = dome["awayFromKey"], dome["towardKey"], dome["horizonDim"], 1.0
    sky = sky * (lo + (hi - lo) * g)[..., None]
    sky = sky * (hd + (1 - hd) * _smoothstep(0.0, 0.55, d[..., 2]))[..., None]
    sky = sky * (1 + (ceil - 1) * _smoothstep(0.55, 1.0, d[..., 2]))[..., None]
    for c in (rig["tent"]["softboxes"] if tent else []):
        ch, f = math.cos(math.radians(c["halfAngleDeg"])), c["feather"]
        w = _smoothstep(ch - f, ch + 0.25 * f, d @ _unit(c["dir"]))
        sky = sky + np.asarray(c["color"]) * c["intensity"] * w[..., None]
    return sky


def _equirect_image(name, rig, width=1024, **kw):
    """Lat-long image with our own explicit mapping: lon = atan2(y, x), lat = asin(z)."""
    height = width // 2
    lon = ((np.arange(width) + 0.5) / width - 0.5) * 2 * math.pi
    lat = ((np.arange(height) + 0.5) / height - 0.5) * math.pi
    lon, lat = np.meshgrid(lon, lat)
    d = np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)], axis=-1)
    rgb = studio_radiance(rig, d, **kw)
    img = bpy.data.images.new(name, width, height, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"         # raw scene-linear radiance
    px = np.ones((height, width, 4), dtype=np.float32)
    px[..., :3] = rgb
    img.pixels.foreach_set(px.ravel())
    img.pack()
    return img


def build_world(scene, rig=None):
    rig = rig or load_rig()
    world = bpy.data.worlds.new("Studio")
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    new, link = nt.nodes.new, nt.links.new
    out = new("ShaderNodeOutputWorld")
    # direction -> (u, v) with the mapping used by _equirect_image
    geo = new("ShaderNodeNewGeometry")                 # Incoming == -view direction for the world
    neg = new("ShaderNodeVectorMath"); neg.operation = "SCALE"; neg.inputs["Scale"].default_value = -1.0
    link(geo.outputs["Incoming"], neg.inputs[0])
    nrm = new("ShaderNodeVectorMath"); nrm.operation = "NORMALIZE"
    link(neg.outputs["Vector"], nrm.inputs[0])
    sep = new("ShaderNodeSeparateXYZ")
    link(nrm.outputs["Vector"], sep.inputs[0])
    at = new("ShaderNodeMath"); at.operation = "ARCTAN2"
    link(sep.outputs["Y"], at.inputs[0]); link(sep.outputs["X"], at.inputs[1])
    u = new("ShaderNodeMath"); u.operation = "MULTIPLY_ADD"
    u.inputs[1].default_value = 1 / (2 * math.pi); u.inputs[2].default_value = 0.5
    link(at.outputs[0], u.inputs[0])
    asn = new("ShaderNodeMath"); asn.operation = "ARCSINE"
    link(sep.outputs["Z"], asn.inputs[0])
    v = new("ShaderNodeMath"); v.operation = "MULTIPLY_ADD"
    v.inputs[1].default_value = 1 / math.pi; v.inputs[2].default_value = 0.5
    link(asn.outputs[0], v.inputs[0])
    uv = new("ShaderNodeCombineXYZ")
    link(u.outputs[0], uv.inputs["X"]); link(v.outputs[0], uv.inputs["Y"])

    bgs = []
    for img in (_equirect_image("studio_diffuse", rig), _equirect_image("studio_glossy", rig, tent=True)):
        tex = new("ShaderNodeTexImage")
        tex.image = img
        tex.interpolation = "Linear"
        tex.extension = "EXTEND"
        link(uv.outputs[0], tex.inputs["Vector"])
        bg = new("ShaderNodeBackground")
        link(tex.outputs["Color"], bg.inputs["Color"])
        bgs.append(bg)
    lp = new("ShaderNodeLightPath")
    mix = new("ShaderNodeMixShader")
    link(lp.outputs["Is Glossy Ray"], mix.inputs["Fac"])
    link(bgs[0].outputs["Background"], mix.inputs[1])
    link(bgs[1].outputs["Background"], mix.inputs[2])
    link(mix.outputs["Shader"], out.inputs["Surface"])
    scene.world = world
    return world


def add_key(scene, rig=None):
    rig = rig or load_rig()
    k = rig["key"]
    kd = Vector(k["dir"]).normalized()
    sun = bpy.data.lights.new("Key", "SUN")
    sun.energy = k["strength"]
    sun.color = k["color"]
    sun.angle = math.radians(k["angleDeg"])
    ob = bpy.data.objects.new("Key", sun)
    scene.collection.objects.link(ob)
    ob.rotation_euler = kd.to_track_quat("Z", "Y").to_euler()
    ob.location = kd * 6.0
    return ob
