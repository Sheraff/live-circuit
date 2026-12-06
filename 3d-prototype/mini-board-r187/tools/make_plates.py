#!/usr/bin/env python3
"""Capture and compose every proof plate of the r187 look-dev pass into renders/.

    python3 tools/make_plates.py [plate ...]        (needs the viewer server: python3 tools/serve.py 8786)

    mini_board_hero.png            1024^2, the live r187 3x3 circuit
    empty_ceramic_threejs.png      1024^2, the blank tray alone on the showcase plinth
    before_after_mini_board.png    mini-board-fable (r170) | this build (r187), same frame, same t
    before_after_booster_coil.png  concept booster-coil.jpg | r170 | r187
    before_after_rail_cannon.png   concept rail-cannon.jpg  | r170 | r187
    before_after_pulse_core.png    concept pulse-core.jpg   | r170 | r187
    mini_board_strip.png           six beats of the loop: LEDs, light pools, arch boost, muzzle flash
    pipes_preview.png              straight + elbow snapped together
    ab_post.png                    the same frame with bloom / GTAO / both switched off (what each one adds)
    heavy_core_comparison.png      concept heavy-core.jpg   | r187 solo   (+ heavy_core_threejs.png, 1024^2)
    aegis_clamp_comparison.png     concept aegis-clamp.jpg  | r187 solo   (+ aegis_clamp_threejs.png, 1024^2)
    splitter_comparison.png        concept splitter.jpg     | r187 solo   (+ splitter_threejs.png, 1024^2)
    alternator_gate_comparison.png 2 x 2: concept alternator-gate.jpg | r187 Turn state, concept
                                   alternator-gate-straight.jpg | r187 Straight state
                                   (+ alternator_gate_threejs.png, alternator_gate_straight_threejs.png)
    momentum_bend_comparison.png   concept momentum-bend.jpg | r187 mid-curve | r187 launch streak
                                   (+ momentum_bend_threejs.png, momentum_bend_launch_threejs.png)
    resonator_comparison.png       concept resonator.jpg | r187 solo on the 3x3 board, all three orbs in play
                                   (+ resonator_threejs.png, 1024^2)
    shuttle_2x_comparison.png      concept shuttle-2x.jpg | r187 solo on the 3x3 board, carriage over track B
                                   (+ shuttle_2x_threejs.png, 1024^2)
    consolidation_check.png        kit v2 contact sheet: alternator_gate, heavy_core, resonator, rail_cannon,
                                   aegis_clamp, shuttle_2x, each a fresh solo capture labelled with its draw
                                   calls and material count (plate name: consolidation; it also refreshes the
                                   six <tile>_threejs.png it is made of, and pulse_core_threejs.png)
    duel_board_hero.png            1024^2, the duel: two 4x4 boards, 27 tiles of all 13 types, ten marbles rolling
    duel_board_closeup.png         1024^2, the same instant with the camera zoomed onto the engagement lane
                                   (plate name: duel)
    perf_v3_before_after.png       Renderer v2 | v3: the duel frame and its close-up side by side (the v2 halves
                                   are the kept renders/duel_v2_hero.png and duel_v2_closeup.png), crops of the
                                   marble's gleam in the rails and of the emitters, the edges at native pixels
                                   without AA / with FXAA / with 4x MSAA, and ?stress=24 (plate name: perf)

The capture script talks to port 8786 unless PORT is set (PORT=8787 python3 tools/make_plates.py heavy aegis splitter gate bend resonator shuttle).

The r170 halves are read from ../mini-board-fable/renders/ (never written). Every r187 frame is a
frozen timeline (`?t=`), rendered at 2x and downsampled (`?ss=2`), so the plates are reproducible.
"""
import os
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = lambda *p: os.path.join(ROOT, *p)                                    # noqa: E731
CONCEPT = R("..", "..", "concept-art", "isometric-3d")
BEFORE = R("..", "mini-board-fable", "renders")
TMP = R("renders", ".frames")
BG, INK, DIM = (244, 240, 232), (70, 62, 52), (128, 118, 104)

# frozen times (seconds). The circuit repeats every 3 s, so any t works; these are the chosen beats
# (the same ones as the r170 plates, so before / after show the same instant).
T_HERO = 32.11
SOLO = {"booster_coil": 1.02, "rail_cannon": 1.10, "pulse_core": 1.3, "straight_pipe": 0.60, "elbow_pipe": 0.72, "empty_ceramic": 0.0,
        "heavy_core": 1.3, "aegis_clamp": 1.6,        # three bars lit, cocked | marble clamped, barrier on
        "splitter": 0.97,                              # both halves at the ports, the ember still on the prow
        "resonator": 0.78,                             # both wing orbs under their arches, the induced one grown in the dish
        "shuttle_2x": 3.95}                            # second pair: carriage over track B, its orb just out, the other at ring A
T_PIPES = 1.62
# the duel: a bolt from each side over the lane, both shields up, the shuttle's carriage and the gate's cam at work
T_DUEL, ZOOM_DUEL = 41.60, 2.3
# Alternator Gate: marble k takes lane k mod 2, so the two states are one period apart
T_GATE = {"turn": 0.86, "straight": 3.90}              # rounding the cam, LEDTurn lit | past the parked cam, LEDStraight lit
T_BEND = {"curve": 0.56, "launch": 0.80}               # between clamps 2 and 3, trail building | out of the port, streak away
STRIP = [  # (label, t, crop centre in the 1024 board frame, crop half size)
    ("1  Pulse Core kicks", 31.86, (215, 480), 150),
    ("2  Light pool rounds the elbow", 30.90, (510, 305), 150),
    ("3  Arch one flares", 31.78, (656, 376), 150),
    ("4  Boosted +15 %, glowing", 32.18, (690, 410), 150),
    ("5  Cannon charges", 31.90, (480, 730), 150),
    ("6  Muzzle flash, bolt away", 32.17, (415, 775), 150),
]


def font(size):
    try:
        return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", size)
    except OSError:
        return ImageFont.load_default(size)


def shot(name, query):
    os.makedirs(TMP, exist_ok=True)
    out = os.path.join(TMP, name + ".png")
    subprocess.run(["node", R("tools", "capture.mjs"), "shot", out, query], check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
    return Image.open(out).convert("RGB")


def kb(tile):
    return os.path.getsize(R("assets", tile + ".glb")) / 1024


def row(name, panels, size=1024):
    """panels: [(image, title, subtitle)] -> one labelled row."""
    pad, head = 12, 86
    out = Image.new("RGB", (len(panels) * (size + pad) + pad, head + size + pad), BG)
    d = ImageDraw.Draw(out)
    for i, (im, title, sub) in enumerate(panels):
        x = pad + i * (size + pad)
        d.text((x + 6, 10), title, fill=INK, font=font(30))
        d.text((x + 6, 50), sub, fill=DIM, font=font(20))
        out.paste(im.resize((size, size), Image.LANCZOS) if im.size != (size, size) else im, (x, head))
    out.save(R("renders", name), optimize=True)
    print("wrote", name, out.size)


def three_way(tile, concept_file, label):
    now = shot(tile, f"view={tile}&t={SOLO[tile]}&ss=2")
    now.save(R("renders", f"{tile}_threejs.png"), optimize=True)
    concept = Image.open(os.path.join(CONCEPT, concept_file)).convert("RGB")
    before = Image.open(os.path.join(BEFORE, f"{tile}_threejs.png")).convert("RGB")
    row(f"before_after_{tile}.png", [
        (concept, "Concept art", concept_file),
        (before, "Before: Three.js r170", "mini-board-fable: white tent, 1024² JPEG AO, 128² grain"),
        (now, "After: Three.js r187", f"HDR softbox studio, GTAO, HDR bloom, {kb(tile):.0f} KB .glb"),
    ])


def two_way(tile, concept_file, beat):
    """Concept | live r187 solo, for the tiles that never existed in r170."""
    now = shot(tile, f"view={tile}&t={SOLO[tile]}&ss=2")
    now.save(R("renders", f"{tile}_threejs.png"), optimize=True)
    concept = Image.open(os.path.join(CONCEPT, concept_file)).convert("RGB")
    row(f"{tile}_comparison.png", [
        (concept, "Concept art", concept_file),
        (now, "Three.js r187, live solo view", f"{beat}, t = {SOLO[tile]} s, {kb(tile):.0f} KB .glb"),
    ])


def grid(name, rows, size=1024):
    """rows: [[(image, title, subtitle), ...], ...] -> labelled rows, one under the other."""
    pad, head = 12, 86
    out = Image.new("RGB", (len(rows[0]) * (size + pad) + pad, len(rows) * (head + size + pad)), BG)
    d = ImageDraw.Draw(out)
    for j, panels in enumerate(rows):
        y = j * (head + size + pad)
        for i, (im, title, sub) in enumerate(panels):
            x = pad + i * (size + pad)
            d.text((x + 6, y + 10), title, fill=INK, font=font(30))
            d.text((x + 6, y + 50), sub, fill=DIM, font=font(20))
            out.paste(im.resize((size, size), Image.LANCZOS) if im.size != (size, size) else im, (x, y + head))
    out.save(R("renders", name), optimize=True)
    print("wrote", name, out.size)


def gate():
    """Both states of the Alternator Gate against their own concept image."""
    tile, rows = "alternator_gate", []
    for state, concept_file, out, beat in (("turn", "alternator-gate.jpg", "alternator_gate_threejs.png", "Turn state: marble #1 rounds the cam, out of the side port; LEDTurn lit"),
                                           ("straight", "alternator-gate-straight.jpg", "alternator_gate_straight_threejs.png", "Straight state: marble #2 rolls past the parked cam; LEDStraight lit")):
        now = shot(f"{tile}_{state}", f"view={tile}&t={T_GATE[state]}&ss=2")
        now.save(R("renders", out), optimize=True)
        concept = Image.open(os.path.join(CONCEPT, concept_file)).convert("RGB")
        rows.append([(concept, f"Concept art: {state.capitalize()} state", concept_file),
                     (now, "Three.js r187, live solo view", f"{beat}, t = {T_GATE[state]} s")])
    grid(f"{tile}_comparison.png", rows)


def bend():
    tile = "momentum_bend"
    curve = shot(f"{tile}_curve", f"view={tile}&t={T_BEND['curve']}&ss=2")
    launch = shot(f"{tile}_launch", f"view={tile}&t={T_BEND['launch']}&ss=2")
    curve.save(R("renders", f"{tile}_threejs.png"), optimize=True)
    launch.save(R("renders", f"{tile}_launch_threejs.png"), optimize=True)
    concept = Image.open(os.path.join(CONCEPT, "momentum-bend.jpg")).convert("RGB")
    row(f"{tile}_comparison.png", [
        (concept, "Concept art", "momentum-bend.jpg"),
        (curve, "Three.js r187, live solo view: mid-curve", f"banked track, clamps 2 and 3 flaring, boost trail building, t = {T_BEND['curve']} s, {kb(tile):.0f} KB .glb"),
        (launch, "Three.js r187: launch", f"out of the flat exit at {2.1:.1f}x the speed, boost trail and streak, t = {T_BEND['launch']} s"),
    ])


def hero():
    im = shot("hero", f"view=board&t={T_HERO}&ss=2")
    im.save(R("renders", "mini_board_hero.png"), optimize=True)
    print("wrote mini_board_hero.png", im.size)
    return im


def duel():
    """The 27-tile duel: the whole frame, and the engagement lane up close (same instant, camera zoomed)."""
    im = shot("duel", f"view=duel&t={T_DUEL}&ss=2")
    im.save(R("renders", "duel_board_hero.png"), optimize=True)
    print("wrote duel_board_hero.png", im.size)
    close = shot("duel_closeup", f"view=duel&t={T_DUEL}&ss=2&zoom={ZOOM_DUEL}")
    close.save(R("renders", "duel_board_closeup.png"), optimize=True)
    print("wrote duel_board_closeup.png", close.size)


def empty():
    im = shot("empty_ceramic", f"view=empty_ceramic&t={SOLO['empty_ceramic']}&ss=2")
    im.save(R("renders", "empty_ceramic_threejs.png"), optimize=True)
    print("wrote empty_ceramic_threejs.png", im.size)


def before_after_board():
    now = Image.open(R("renders", "mini_board_hero.png")).convert("RGB") if os.path.exists(R("renders", "mini_board_hero.png")) else hero()
    before = Image.open(os.path.join(BEFORE, "mini_board_hero.png")).convert("RGB")
    row("before_after_mini_board.png", [
        (before, "Before: mini-board-fable, Three.js r170", f"same circuit, same frame, t = {T_HERO} s"),
        (now, "After: mini-board-r187, Three.js r187", "Cycles-baked HDR studio, GTAO, HDR bloom, analytic marble shadows + light pools"),
    ])


def pipes():
    im = shot("pipes", f"view=pipes&t={T_PIPES}&ss=2")
    im.save(R("renders", "pipes_preview.png"), optimize=True)
    print("wrote pipes_preview.png", im.size)


def strip():
    cell, pad, head = 410, 10, 46
    out = Image.new("RGB", (len(STRIP) * (cell + pad) + pad, head + cell + pad), BG)
    d = ImageDraw.Draw(out)
    for i, (label, t, (cx, cy), half) in enumerate(STRIP):
        im = shot(f"strip_{i}", f"view=board&t={t}&ss=2&size=2048")          # 2x frame: the crops stay sharp
        k = 2
        crop = im.crop((k * (cx - half), k * (cy - half), k * (cx + half), k * (cy + half))).resize((cell, cell), Image.LANCZOS)
        x = pad + i * (cell + pad)
        out.paste(crop, (x, head))
        d.text((x + 4, 9), label, fill=INK, font=font(22))
    out.save(R("renders", "mini_board_strip.png"), optimize=True)
    print("wrote mini_board_strip.png", out.size)


def ab_post():
    """What each pass adds: the cannon corner of the board at the shot, 4 variants."""
    variants = [("All on", ""), ("Bloom off  (?bloom=0)", "&bloom=0"), ("GTAO off  (?gtao=0)", "&gtao=0"),
                ("Bloom, GTAO, vignette, marble shading off", "&bloom=0&gtao=0&vig=0&orbs=0")]
    cell, pad, head = 512, 10, 46
    out = Image.new("RGB", (len(variants) * (cell + pad) + pad, head + cell + pad), BG)
    d = ImageDraw.Draw(out)
    for i, (label, q) in enumerate(variants):
        im = shot(f"ab_{i}", f"view=board&t=32.17&ss=2&size=2048{q}")
        crop = im.crop((2 * 300, 2 * 560, 2 * 300 + 760, 2 * 560 + 760)).resize((cell, cell), Image.LANCZOS)
        x = pad + i * (cell + pad)
        out.paste(crop, (x, head))
        d.text((x + 4, 9), label, fill=INK, font=font(22))
    out.save(R("renders", "ab_post.png"), optimize=True)
    print("wrote ab_post.png", out.size)


def consolidation():
    """Kit v2 contact sheet: six consolidated tiles, 3 x 2, each a fresh solo capture."""
    import json
    cells = [("alternator_gate", f"view=alternator_gate&t={T_GATE['turn']}&ss=2", "machined brass gears + cam"),
             ("heavy_core", f"view=heavy_core&t={SOLO['heavy_core']}&ss=2", "producer bowl (shared with pulse_core, resonator)"),
             ("resonator", f"view=resonator&t={SOLO['resonator']}&ss=2", "the same producer bowl, on its deeper cone"),
             ("rail_cannon", f"view=rail_cannon&t={SOLO['rail_cannon']}&ss=2", "sink receiver (shared with aegis_clamp)"),
             ("aegis_clamp", f"view=aegis_clamp&t={SOLO['aegis_clamp']}&ss=2", "the same sink receiver, in its cobalt collar"),
             ("shuttle_2x", f"view=shuttle_2x&t={SOLO['shuttle_2x']}&ss=2", "gunmetal stanchions, steel rods, emerald carriage")]
    panels = []
    for tile, query, note in cells:
        im = shot(tile, query)
        im.save(R("renders", f"{tile}_threejs.png"), optimize=True)
        m = json.load(open(R("assets", tile + ".json")))
        panels.append((im, m["title"], f"{m['drawCalls']} draw calls, {len(m['materials'])} materials, {kb(tile):.0f} KB  ·  {note}"))
    shot("pulse_core", f"view=pulse_core&t={SOLO['pulse_core']}&ss=2").save(R("renders", "pulse_core_threejs.png"), optimize=True)
    size, pad, head = 768, 12, 74
    out = Image.new("RGB", (3 * (size + pad) + pad, 2 * (head + size + pad)), BG)
    d = ImageDraw.Draw(out)
    for i, (im, title, sub) in enumerate(panels):
        x, y = pad + (i % 3) * (size + pad), (i // 3) * (head + size + pad)
        d.text((x + 6, y + 8), title, fill=INK, font=font(28))
        d.text((x + 6, y + 44), sub, fill=DIM, font=font(17))
        out.paste(im.resize((size, size), Image.LANCZOS), (x, y + head))
    out.save(R("renders", "consolidation_check.png"), optimize=True)
    print("wrote consolidation_check.png", out.size)


def perf_v3():
    """Renderer v2 against v3 on the duel: whole frame, close-up, and what the pass was asked to keep."""
    duel()
    pairs = [(Image.open(R("renders", f"duel_v2_{k}.png")).convert("RGB"), Image.open(R("renders", f"duel_board_{k}.png")).convert("RGB")) for k in ("hero", "closeup")]
    edges = {m: shot(f"duel_aa_{m}", f"view=duel&t={T_DUEL}&size=2048&ss=1&zoom={ZOOM_DUEL}&aa={m}") for m in ("none", "fxaa", "msaa")}
    stress = shot("duel_stress", f"view=duel&t={T_DUEL}&ss=2&stress=24")
    size, pad, head, small, sh = 1024, 12, 86, 506, 338
    W = 2 * (size + pad) + pad
    out = Image.new("RGB", (W, 2 * (head + size + pad) + 2 * (head + sh + pad)), BG)
    d = ImageDraw.Draw(out)

    def label(x, y, title, sub, big=True):
        d.text((x + 6, y + 10), title, fill=INK, font=font(30 if big else 22))
        d.text((x + 6, y + (50 if big else 42)), sub, fill=DIM, font=font(20 if big else 15))

    notes = [("the duel, 27 tiles, t = %.2f s" % T_DUEL, "the engagement lane, camera zoom %.1f" % ZOOM_DUEL)]
    for j, (old, new) in enumerate(pairs):
        y = j * (head + size + pad)
        label(pad, y, "Renderer v2", notes[0][j] + "  ·  16-marble loop in every shader, 5-gaussian bloom")
        label(pad + size + pad, y, "Renderer v3", notes[0][j] + "  ·  marble decals + gleam grid, pyramid bloom")
        out.paste(old, (pad, y + head)); out.paste(new, (pad + size + pad, y + head))
    # crops of the close-up pair: (box in the 1024 frame, title)
    y = 2 * (head + size + pad)
    crop = lambda im, box: im.crop(box).resize((small, sh), Image.LANCZOS)                       # noqa: E731
    cells = [(pairs[1][0], (380, 110, 620, 270), "v2: gleam in the rails", "the marble mirrored in the copper, its pool on the slate"),
             (pairs[1][1], (380, 110, 620, 270), "v3: the same gleam", "two nearest marbles from a grid texture, metals only"),
             (pairs[1][0], (760, 480, 1010, 647), "v2: emitters", "high-pass at half size + 5 gaussians"),
             (pairs[1][1], (760, 480, 1010, 647), "v3: emitters", "16 exact taps to quarter size + 8-level pyramid")]
    for i, (im, box, title, sub) in enumerate(cells):
        x = pad + i * (small + pad)
        label(x, y, title, sub, False); out.paste(crop(im, box), (x, y + head))
    # the edges at native pixels (a 2048 px frame, not downsampled), magnified 3x; and the stress view
    y += head + sh + pad
    box = (600, 1290, 600 + 169, 1290 + 113)
    cells = [(edges["none"], "no anti-aliasing", "?aa=none"), (edges["fxaa"], "v3 on a 2x display: FXAA", "?aa=fxaa, in the composite, 0 samples"),
             (edges["msaa"], "4x MSAA (1x displays, captures)", "?aa=msaa; v2 used 2x on a 2x display")]
    for i, (im, title, sub) in enumerate(cells):
        x = pad + i * (small + pad)
        label(x, y, title, sub + "  ·  native pixels x3", False)
        out.paste(im.crop(box).resize((small, sh), Image.NEAREST), (x, y + head))
    x = pad + 3 * (small + pad)
    label(x, y, "?stress=24", "24+ marbles at once: no cap, no loop", False)
    out.paste(stress.crop((262, 300, 262 + 506, 300 + 338)), (x, y + head))
    out.save(R("renders", "perf_v3_before_after.png"), optimize=True)
    print("wrote perf_v3_before_after.png", out.size)


PLATES = {
    "hero": hero, "empty": empty, "board": before_after_board,
    "booster": lambda: three_way("booster_coil", "booster-coil.jpg", "Booster Coil"),
    "cannon": lambda: three_way("rail_cannon", "rail-cannon.jpg", "Rail Cannon"),
    "pulse": lambda: three_way("pulse_core", "pulse-core.jpg", "Pulse Core"),
    "strip": strip, "pipes": pipes, "ab": ab_post,
    "heavy": lambda: two_way("heavy_core", "heavy-core.jpg", "three charge bars lit, plunger cocked"),
    "aegis": lambda: two_way("aegis_clamp", "aegis-clamp.jpg", "marble clamped, plasma barrier on"),
    "splitter": lambda: two_way("splitter", "splitter.jpg", "both halves leaving, ember on the point"),
    "gate": gate, "bend": bend,
    "shuttle": lambda: two_way("shuttle_2x", "shuttle-2x.jpg", "carriage over track B doubling its orb, the other orb at ring A"),
    "resonator": lambda: two_way("resonator", "resonator.jpg", "wing orbs under the arches, couplers and ring lit, induced orb seated"),
    "consolidation": consolidation, "duel": duel, "perf": perf_v3,
}

if __name__ == "__main__":
    for name in (sys.argv[1:] or [n for n in PLATES if n != "perf"]):       # (perf needs the kept v2 references)
        PLATES[name]()
