"""Bake the shared studio environment: a real softbox set, path-traced by Cycles into an equirect .hdr.

    blender -b --factory-startup --python blender/bake_studio_hdr.py -- [--width 1024] [--samples 512]

-> assets/studio_env.hdr  (Radiance RGBE, scene-linear, three.js equirect convention) + a small
   tone-mapped preview in renders/studio_env_preview.png, and the measured numbers in
   assets/studio_env.json (peak radiances, where each softbox landed, hemisphere irradiance).

What is in the room (assets/studio_rig.json "studio" block; Blender space, Z up, the tile at the origin):

    softboxes   emissive panels with a hot centre that falls off toward a still-bright edge, facing
                the tile. Radiance 3..8, i.e. far above white: these are what a curved anodised arch
                or a copper rail rolls a silky highlight out of, and what bloom may pick up.
    cards       dim white reflector cards: what the flat tops of the metals mirror (radiance ~1,
                so a flat metal top still reads as its base colour)
    flags       black cards. Without them every direction is bright and a metal cylinder goes flat
                (the Round 3 tent); with them a reflection that sweeps round a rail or an arch passes
                through dark - bright - mid - dark, which is what reads as metal.
    tabletop    the warm cream table + the tan board the tile really stands on, lit by the softboxes:
                everything below the horizon is its real bounce, so shadow sides stay warm.

The probe camera sits where a tile is. Its orientation is chosen so the image can be used as-is by
three.js (EquirectangularReflectionMapping) with blender (x, y, z) -> three (x, z, -y): the image
centre looks down blender +X, the right half toward blender -Y.
"""
import argparse
import json
import math
import os
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ASSETS = os.path.join(ROOT, "assets")
RIG_PATH = os.path.join(ASSETS, "studio_rig.json")

DEFAULT_STUDIO = {
    "probeZ": 0.14,
    "room": {"size": [16.0, 16.0, 9.0], "albedo": [0.66, 0.645, 0.61], "ambient": 0.05, "glow": 0.26},
    "table": {"albedo": [0.80, 0.765, 0.70], "z": -0.03},
    "board": {"albedo": [0.655, 0.565, 0.445], "half": 1.95, "z": 0.0},
    # dir: toward the panel (from the tile); size: width x height; edge: radiance at the rim relative
    # to the centre
    "softboxes": [
        {"name": "key softbox (overhead, left)", "dir": [-0.55, -0.35, 0.76], "distance": 4.2, "size": [3.3, 2.5],
         "radiance": 7.0, "color": [1.0, 0.985, 0.955], "edge": 0.55},
        {"name": "fill strip (back right)", "dir": [0.42, 0.78, 0.50], "distance": 4.6, "size": [1.25, 3.6],
         "radiance": 3.6, "color": [0.955, 0.975, 1.0], "edge": 0.6},
        {"name": "rim strip (low, back left)", "dir": [-0.80, 0.58, 0.20], "distance": 4.6, "size": [3.2, 0.75],
         "radiance": 2.6, "color": [1.0, 0.95, 0.88], "edge": 0.5},
        {"name": "top scrim", "dir": [0.05, 0.10, 1.0], "distance": 5.2, "size": [4.6, 4.6],
         "radiance": 0.95, "color": [1.0, 0.985, 0.96], "edge": 0.7},
    ],
    "cards": [
        {"name": "white card (back left, what flat tops mirror)", "dir": [-0.62, 0.62, 0.50], "distance": 5.4,
         "size": [4.4, 2.6], "radiance": 1.05, "color": [1.0, 0.975, 0.94], "edge": 0.75},
        {"name": "white card (right)", "dir": [0.95, 0.10, 0.36], "distance": 5.6, "size": [3.2, 2.4],
         "radiance": 0.62, "color": [1.0, 0.98, 0.95], "edge": 0.7},
    ],
    "flags": [
        {"name": "front flag (camera side, low)", "dir": [0.68, -0.72, 0.16], "distance": 4.0, "size": [5.2, 1.7]},
        {"name": "side flag (left of the key)", "dir": [-0.98, -0.18, 0.42], "distance": 3.9, "size": [1.3, 2.6]},
        {"name": "back flag (between the strips)", "dir": [-0.12, 0.98, 0.26], "distance": 4.4, "size": [2.2, 1.9]},
    ],
}


def _panel(name, spec, material):
    d = Vector(spec["dir"]).normalized()
    w, h = spec["size"]
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(name="UVMap")
    for i, co in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[i].uv = co
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    # panel normal (+Z local) looks back at the tile; its "up" stays as vertical as possible
    z = -d
    up = Vector((0, 0, 1)) if abs(z.z) < 0.97 else Vector((0, 1, 0))
    x = up.cross(z).normalized()
    y = z.cross(x).normalized()
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = d * spec["distance"]
    ob.matrix_world = m
    return ob


def _emitter(name, spec):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    new, link = nt.nodes.new, nt.links.new
    out = new("ShaderNodeOutputMaterial")
    em = new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*spec["color"], 1.0)
    # hot centre -> rim: radiance * (edge + (1 - edge) * (1 - r^2)^2), r = normalised distance to the centre
    tc = new("ShaderNodeTexCoord")
    mp = new("ShaderNodeMapping")
    mp.inputs["Location"].default_value = (-1.0, -1.0, 0.0)
    mp.inputs["Scale"].default_value = (2.0, 2.0, 0.0)
    ln = new("ShaderNodeVectorMath"); ln.operation = "LENGTH"
    link(tc.outputs["UV"], mp.inputs["Vector"])
    link(mp.outputs["Vector"], ln.inputs[0])
    mr = new("ShaderNodeMapRange")
    mr.interpolation_type = "SMOOTHERSTEP"
    mr.inputs["From Min"].default_value = 0.0
    mr.inputs["From Max"].default_value = 1.25
    mr.inputs["To Min"].default_value = spec["radiance"]
    mr.inputs["To Max"].default_value = spec["radiance"] * spec.get("edge", 0.6)
    link(ln.outputs["Value"], mr.inputs["Value"])
    link(mr.outputs["Result"], em.inputs["Strength"])
    # one-sided: the back of a softbox is its black housing
    geo = new("ShaderNodeNewGeometry")
    black = new("ShaderNodeBsdfDiffuse")
    black.inputs["Color"].default_value = (0.02, 0.02, 0.02, 1.0)
    mix = new("ShaderNodeMixShader")
    link(geo.outputs["Backfacing"], mix.inputs["Fac"])
    link(em.outputs["Emission"], mix.inputs[1])
    link(black.outputs["BSDF"], mix.inputs[2])
    link(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def _diffuse(name, albedo, glow=0.0):
    """Matte surface; `glow` adds a uniform radiance (a wash-lit cyclorama wall)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bs = nt.nodes.new("ShaderNodeBsdfDiffuse")
    bs.inputs["Color"].default_value = (*albedo, 1.0)
    if glow > 0.0:
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (*[c / max(albedo) for c in albedo], 1.0)
        em.inputs["Strength"].default_value = glow
        add = nt.nodes.new("ShaderNodeAddShader")
        nt.links.new(bs.outputs["BSDF"], add.inputs[0])
        nt.links.new(em.outputs["Emission"], add.inputs[1])
        nt.links.new(add.outputs["Shader"], out.inputs["Surface"])
    else:
        nt.links.new(bs.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _quad(name, half, z, material):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-half, -half, z), (half, -half, z), (half, half, z), (-half, half, z)], [], [(0, 1, 2, 3)])
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def build(studio):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Dark")
    world.use_nodes = True
    amb = studio["room"].get("ambient", 0.0)
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (amb, amb, amb, 1.0)
    scene.world = world

    # room shell (inward-facing box): catches the softbox spill, so "no light" is a dim grey wall and not a void
    sx, sy, sz = studio["room"]["size"]
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, sz / 2 + studio["table"]["z"] - 0.5))
    room = bpy.context.active_object
    room.scale = (sx, sy, sz + 1.0)
    room.data.materials.append(_diffuse("Wall", studio["room"]["albedo"], studio["room"].get("glow", 0.0)))
    _quad("Table", 30.0, studio["table"]["z"], _diffuse("Table", studio["table"]["albedo"]))
    _quad("Board", studio["board"]["half"], studio["board"]["z"], _diffuse("Board", studio["board"]["albedo"]))

    for s in studio["softboxes"] + studio["cards"]:
        _panel(s["name"], s, _emitter(s["name"], s))
    flag = _diffuse("Flag", (0.015, 0.015, 0.015))
    for f in studio["flags"]:
        _panel(f["name"], f, flag)

    cam = bpy.data.cameras.new("Probe")
    cam.type = "PANO"
    try:
        cam.panorama_type = "EQUIRECTANGULAR"
    except AttributeError:
        cam.cycles.panorama_type = "EQUIRECTANGULAR"
    cam.clip_start = 0.01
    ob = bpy.data.objects.new("Probe", cam)
    scene.collection.objects.link(ob)
    # forward (-Z local) = +X world, up (+Y local) = +Z world  ->  right = -Y world
    ob.matrix_world = Matrix(((0, 0, -1, 0), (-1, 0, 0, 0), (0, 1, 0, studio["probeZ"]), (0, 0, 0, 1)))
    scene.camera = ob
    return scene


def render(scene, width, samples, tmp):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.sample_clamp_indirect = 20.0
    scene.render.resolution_x = width
    scene.render.resolution_y = width // 2
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[::-1, :, :3].copy()          # row 0 = top (zenith)


def write_hdr(path, rgb):
    """Radiance RGBE, flat (no RLE) scanlines, -Y +X."""
    h, w, _ = rgb.shape
    rgb = np.maximum(rgb, 0.0).astype(np.float64)
    m = rgb.max(axis=2)
    e = np.where(m > 1e-32, np.floor(np.log2(np.maximum(m, 1e-32))) + 1, 0.0)
    scale = np.where(m > 1e-32, 256.0 / np.exp2(e), 0.0)
    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[..., :3] = np.clip(np.floor(rgb * scale[..., None]), 0, 255).astype(np.uint8)
    out[..., 3] = np.where(m > 1e-32, e + 128, 0).astype(np.uint8)
    with open(path, "wb") as f:
        f.write(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n")
        f.write(f"-Y {h} +X {w}\n".encode())
        f.write(out.tobytes())
    return os.path.getsize(path)


def write_png(path, rgb8):
    import zlib
    h, w, _ = rgb8.shape
    raw = b"".join(b"\x00" + rgb8[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def directions(h, w):
    """Blender-space direction of every texel, in the three.js equirect convention of the output."""
    u = (np.arange(w) + 0.5) / w
    v = 1.0 - (np.arange(h) + 0.5) / h
    lon = (u - 0.5) * 2 * math.pi                     # three: atan2(dir.z, dir.x)
    lat = (v - 0.5) * math.pi
    lon, lat = np.meshgrid(lon, lat)
    tx, ty, tz = np.cos(lat) * np.cos(lon), np.sin(lat), np.cos(lat) * np.sin(lon)
    return np.stack([tx, -tz, ty], axis=-1), np.cos(lat)        # three (x, y, z) -> blender (x, -z, y)


def measure(rgb, studio):
    h, w, _ = rgb.shape
    d, cos_lat = directions(h, w)
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
    dw = cos_lat * (math.pi / h) * (2 * math.pi / w)             # solid angle per texel
    out = {"size": [w, h], "peak": float(lum.max()), "mean": float((lum * dw).sum() / dw.sum())}
    up = np.clip(d[..., 2], 0, None)
    out["irradianceUp"] = [float((rgb[..., c] * up * dw).sum()) for c in range(3)]
    out["upperMean"] = float((lum * dw * (d[..., 2] > 0)).sum() / (dw * (d[..., 2] > 0)).sum())
    out["lowerMean"] = [float((rgb[..., c] * dw * (d[..., 2] < 0)).sum() / (dw * (d[..., 2] < 0)).sum()) for c in range(3)]
    panels = {}
    for s in studio["softboxes"] + studio["cards"] + studio["flags"]:
        t = np.array(s["dir"], dtype=np.float64)
        t /= np.linalg.norm(t)
        i = np.unravel_index(np.argmax(d @ t), lum.shape)
        panels[s["name"]] = {"expected": s.get("radiance", 0.0), "found": float(lum[i]), "texel": [int(i[1]), int(i[0])]}
    out["panels"] = panels
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--width", type=int, default=1024)
    ap.add_argument("--samples", type=int, default=512)
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = ap.parse_args(argv)
    rig = json.load(open(RIG_PATH))
    studio = rig.get("studio") or DEFAULT_STUDIO
    scene = build(studio)
    tmp = os.path.join(bpy.app.tempdir, "studio_env.exr")
    rgb = render(scene, a.width, a.samples, tmp)
    size = write_hdr(os.path.join(ASSETS, "studio_env.hdr"), rgb)
    info = measure(rgb, studio)
    info["bytes"] = size
    with open(os.path.join(ASSETS, "studio_env.json"), "w") as f:
        json.dump(info, f, indent=1)
    # preview: Reinhard-ish, sRGB
    x = rgb / (1.0 + rgb / 4.0)
    x = np.clip(x, 0, 1) ** (1 / 2.2)
    os.makedirs(os.path.join(ROOT, "renders"), exist_ok=True)
    write_png(os.path.join(ROOT, "renders", "studio_env_preview.png"), (x * 255 + 0.5).astype(np.uint8))
    print("STUDIO HDR", json.dumps(info, indent=1))


if __name__ == "__main__":
    main()
