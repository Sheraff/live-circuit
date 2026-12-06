"""Orthographic isometric Cycles hero render of the Pulse Core tile.

    blender -b --factory-startup --python blender/render_cycles.py -- \
        [--samples 256] [--res 1024] [--out renders/pulse_core_cycles.png] [--save-blend]
"""
import argparse
import math
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(HERE)

import materials as M  # noqa: E402
import parts as P      # noqa: E402
import importlib       # noqa: E402
import spec as S       # noqa: E402
import studio          # noqa: E402

# The studio rig (key softbox, dome, specular cards) lives in assets/studio_rig.json and is
# shared 1:1 with web/main.js (Blender sun strength == Three.js DirectionalLight intensity:
# both are irradiance, reflected radiance = albedo * E * cos / pi).


def add_camera(scene, res):
    cam = bpy.data.cameras.new("IsoCam")
    cam.type = "ORTHO"
    cam.ortho_scale = S.CAM_ORTHO_SCALE
    cam.clip_start, cam.clip_end = 0.1, 100.0
    ob = bpy.data.objects.new("IsoCam", cam)
    scene.collection.objects.link(ob)
    el, az = math.radians(S.CAM_ELEVATION_DEG), math.radians(S.CAM_AZIMUTH_DEG)
    d = Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
    ob.location = Vector(S.CAM_TARGET) + d * 10.0
    ob.rotation_euler = (math.pi / 2 - el, 0.0, az)
    scene.camera = ob
    scene.render.resolution_x = scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    return ob


def add_lights(scene):
    rig = studio.load_rig()
    studio.build_world(scene, rig)
    return studio.add_key(scene, rig)


def setup_cycles(scene, samples):
    scene.render.engine = "CYCLES"
    c = scene.cycles
    c.device = "CPU"
    c.samples = samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.01
    c.use_denoising = True
    try:
        c.denoiser = "OPENIMAGEDENOISE"
    except TypeError:
        pass
    c.max_bounces = 10
    c.transmission_bounces = 10
    c.caustics_refractive = True
    c.caustics_reflective = True
    c.blur_glossy = 0.6
    scene.render.threads_mode = "AUTO"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"


def build_scene(procedural=True, tile="pulse_core"):
    scene = P.reset_scene()
    mats = M.make_materials(procedural)
    board, lines = P.build_board(mats, origin=S.SHOWCASE_BOARD_OFFSET)
    P.build_ground(mats)
    mod = importlib.import_module(tile)
    objs = mod.build(mats, procedural)
    M.apply_tile_kit(mats, mod.TILE)             # this tile's own extras on the palette materials (lathe-turned or not)
    return scene, mats, objs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--res", type=int, default=1024)
    ap.add_argument("--tile", default="pulse_core")
    ap.add_argument("--out", default=None)
    ap.add_argument("--save-blend", action="store_true")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = ap.parse_args(argv)

    a.out = a.out or os.path.join(ROOT, "renders", f"{a.tile}_cycles.png")
    scene, mats, objs = build_scene(True, a.tile)
    add_camera(scene, a.res)
    add_lights(scene)
    setup_cycles(scene, a.samples)
    tris = {n: P.tri_count(o) for n, o in objs.items() if o.type == "MESH"}
    print("TRIS", tris, "total", sum(tris.values()))
    if a.save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "pulse_core.blend"))
    scene.render.filepath = os.path.abspath(a.out)
    bpy.ops.render.render(write_still=True)
    print("WROTE", scene.render.filepath)


if __name__ == "__main__":
    main()
