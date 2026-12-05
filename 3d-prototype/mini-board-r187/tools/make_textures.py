"""Shared, seamless micro-surface textures -> assets/textures/micro_<name>.png

    /home/flo/.local/bin/blender -b --factory-startup --python tools/make_textures.py [-- --size 512]

(numpy only; Blender is just the interpreter that ships it.)

One RGBA8 texture per surface family, all exactly tileable (the height fields are synthesised in the
Fourier domain, so every octave wraps), sampled tri-planar by web/kit.js:

    R, G   slope of the height field (d/du, d/dv)                  -> micro normal
    B      satin / pore mask: where the surface is locally rougher  -> roughness break-up
    A      albedo: 0.5 = neutral, clouds either way, flecks at the extremes
                                                                   -> mottle, mineral speck, fibres

    ceramic   matte porcelain: orange-peel glaze, a little grit, pinholes, sparse iron specks
    board     architectural board stock: pressed fibres in every direction, paper formation clouds
    slate     honed dark slate: tight velvety grain, faint cleft layers, pale mineral glints
    metal     bead-blasted / anodised metal: fine isotropic blast, a few random hairline scratches
"""
import argparse
import os
import struct
import sys
import zlib

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "textures")


def freq(n):
    f = np.fft.fftfreq(n) * n                               # cycles per tile
    fx, fy = np.meshgrid(f, f)
    return fx, fy, np.hypot(fx, fy)


def norm(a):
    a = a - a.mean()
    return a / (a.std() + 1e-12)


def spectral(n, rng, gain):
    """Tileable noise with the radial (or 2D) spectrum `gain` (array over the FFT grid)."""
    w = np.fft.fft2(rng.standard_normal((n, n)))
    return norm(np.real(np.fft.ifft2(w * gain)))


def band(k, lo, hi):
    """Smooth band-pass in cycles per tile (log-gaussian around sqrt(lo * hi))."""
    c, s = np.sqrt(lo * hi), np.log(hi / lo) / 2.355 + 1e-6
    return np.exp(-0.5 * (np.log(np.maximum(k, 1e-6) / c) / s) ** 2)


def oriented(n, rng, lo, hi, angle, spread):
    """Streaks running along `angle`: energy only where the wave vector is across the streak."""
    fx, fy, k = freq(n)
    ang = np.arctan2(fy, fx)
    d = np.angle(np.exp(1j * 2 * (ang - (angle + np.pi / 2)))) / 2          # pi-periodic angular distance
    return spectral(n, rng, band(k, lo, hi) * np.exp(-0.5 * (d / spread) ** 2))


def dots(n, rng, count, r_lo, r_hi, soft=1.0):
    """Sparse round flecks (0..1), wrapped."""
    out = np.zeros((n, n))
    yy, xx = np.mgrid[0:n, 0:n]
    for _ in range(count):
        cx, cy, r = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(r_lo, r_hi)
        dx = (xx - cx + n / 2) % n - n / 2
        dy = (yy - cy + n / 2) % n - n / 2
        out = np.maximum(out, np.clip((r - np.hypot(dx, dy)) / soft + 0.5, 0, 1) * rng.uniform(0.5, 1.0))
    return out


def scratches(n, rng, count, length, width=0.7):
    """Sparse hairlines in random directions (0..1), wrapped."""
    out = np.zeros((n, n))
    yy, xx = np.mgrid[0:n, 0:n]
    for _ in range(count):
        cx, cy, a = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(0, np.pi)
        ln = rng.uniform(0.4, 1.0) * length
        dx = (xx - cx + n / 2) % n - n / 2
        dy = (yy - cy + n / 2) % n - n / 2
        along, across = dx * np.cos(a) + dy * np.sin(a), -dx * np.sin(a) + dy * np.cos(a)
        line = np.exp(-0.5 * (across / width) ** 2) * np.clip(1.0 - (np.abs(along) / ln) ** 4, 0, 1)
        out = np.maximum(out, line * rng.uniform(0.35, 1.0))
    return out


def slopes(h):
    return (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5


def pack(h, rough, albedo, slope_gain, bits=(6, 6, 6, 6)):
    """h: height (unit std), rough / albedo: roughly -1..1 around neutral."""
    dx, dy = slopes(h)
    s = max(dx.std(), dy.std())
    ch = [0.5 + dx / s * slope_gain, 0.5 + dy / s * slope_gain, 0.5 + 0.36 * rough, 0.5 + 0.45 * albedo]
    out = np.empty(h.shape + (4,), dtype=np.uint8)
    for i, (c, b) in enumerate(zip(ch, bits)):
        q = 1 << (8 - b)                                    # fewer levels = a much smaller PNG, far below visibility
        out[..., i] = np.clip(np.round(np.clip(c, 0, 1) * 255 / q) * q, 0, 255).astype(np.uint8)
    return out


def write_png(path, rgba):
    h, w, c = rgba.shape
    a = rgba.astype(np.int16)
    left = np.concatenate([np.zeros((h, 1, c), np.int16), a[:, :-1]], axis=1)
    up = np.concatenate([np.zeros((1, w, c), np.int16), a[:-1]], axis=0)
    ul = np.concatenate([np.zeros((1, w, c), np.int16), left[:-1]], axis=0)
    p = left + up - ul
    pa, pb, pc = np.abs(p - left), np.abs(p - up), np.abs(p - ul)
    paeth = np.where((pa <= pb) & (pa <= pc), left, np.where(pb <= pc, up, ul))
    best = None
    for code, pred in ((0, 0), (1, left), (2, up), (3, (left + up) // 2), (4, paeth)):
        rows = ((a - pred) & 0xFF).astype(np.uint8).reshape(h, w * c)
        raw = np.concatenate([np.full((h, 1), code, np.uint8), rows], axis=1).tobytes()
        z = zlib.compress(raw, 9)
        if best is None or len(z) < len(best):
            best = z

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
                + chunk(b"IDAT", best) + chunk(b"IEND", b""))
    return os.path.getsize(path)


def ceramic(n, rng):
    _, _, k = freq(n)
    u = n / 512.0                                           # feature sizes are authored for 512 px per tile
    peel = spectral(n, rng, band(k, 26, 70))                # orange-peel of a matte glaze
    grit = spectral(n, rng, band(k, 110, 230))              # fine tooth
    swell = spectral(n, rng, band(k, 4, 12))                # slow slip-cast undulation
    pin = dots(n, rng, int(46), 1.1 * u, 2.3 * u, soft=1.2 * u)          # glaze pinholes
    h = norm(0.62 * peel + 0.46 * grit + 0.55 * swell) - 2.6 * pin
    satin = spectral(n, rng, band(k, 5, 22))                # where the glaze pooled thicker / thinner
    rough = np.clip(0.60 * satin + 0.26 * peel + 0.9 * pin, -1, 1)
    cloud = spectral(n, rng, band(k, 2, 9))
    speck = dots(n, rng, int(30), 0.7 * u, 1.9 * u, soft=0.9 * u)        # iron specks in the body
    albedo = np.clip(0.26 * cloud + 0.05 * grit - 0.5 * pin - 1.0 * speck, -1, 1)
    return pack(h, rough, albedo, 0.17)


def board(n, rng):
    _, _, k = freq(n)
    u = n / 512.0
    fibres = sum(oriented(n, rng, 60, 200, a, 0.10) * w for a, w in
                 zip(rng.uniform(0, np.pi, 7), rng.uniform(0.6, 1.0, 7)))
    tooth = spectral(n, rng, band(k, 90, 220))
    form = spectral(n, rng, band(k, 5, 26))                 # paper formation (flocculation)
    h = norm(0.75 * norm(fibres) + 0.55 * tooth + 0.40 * form)
    rough = np.clip(0.55 * form + 0.30 * norm(fibres), -1, 1)
    cloud = spectral(n, rng, band(k, 2, 8))
    pale = scratches(n, rng, int(70), 11 * u, width=0.55 * u)             # stray pale fibres
    dark = dots(n, rng, int(26), 0.6 * u, 1.3 * u, soft=0.8 * u)          # shives
    albedo = np.clip(0.24 * cloud + 0.16 * form + 0.10 * norm(fibres) + 0.55 * pale - 0.8 * dark, -1, 1)
    return pack(h, rough, albedo, 0.17)


def slate(n, rng):
    _, _, k = freq(n)
    u = n / 512.0
    grain = spectral(n, rng, band(k, 120, 240))             # tight honed grain: the velvet
    silt = spectral(n, rng, band(k, 30, 90))
    cleft = oriented(n, rng, 6, 30, rng.uniform(0, np.pi), 0.22)          # faint bedding layers
    h = norm(0.80 * grain + 0.40 * silt + 0.50 * cleft)
    rough = np.clip(0.50 * silt + 0.45 * cleft, -1, 1)
    cloud = spectral(n, rng, band(k, 2, 10))
    glint = dots(n, rng, int(90), 0.5 * u, 1.1 * u, soft=0.6 * u)         # mica / pyrite
    albedo = np.clip(0.30 * cloud + 0.22 * cleft + 0.10 * silt + 1.0 * glint, -1, 1)
    return pack(h, rough, albedo, 0.17)


def metal(n, rng):
    _, _, k = freq(n)
    u = n / 512.0
    blast = spectral(n, rng, band(k, 130, 250))             # bead blast under the anodising
    wave = spectral(n, rng, band(k, 8, 30))
    hair = scratches(n, rng, int(110), 70 * u, width=0.5 * u)             # handling hairlines
    h = norm(0.85 * blast + 0.25 * wave) - 1.6 * hair
    smudge = spectral(n, rng, band(k, 2, 9))
    rough = np.clip(0.50 * wave + 0.35 * smudge - 0.9 * hair, -1, 1)      # a scratch is a brighter, tighter line
    albedo = np.clip(0.30 * smudge + 0.6 * hair, -1, 1)
    return pack(h, rough, albedo, 0.17)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--size", type=int, default=512)
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = ap.parse_args(argv)
    os.makedirs(OUT, exist_ok=True)
    for i, (name, fn) in enumerate((("ceramic", ceramic), ("board", board), ("slate", slate), ("metal", metal))):
        tex = fn(a.size, np.random.default_rng(1337 + 17 * i))
        size = write_png(os.path.join(OUT, f"micro_{name}.png"), tex)
        print(f"micro_{name}.png  {a.size}x{a.size}  {size} bytes   mean {tex.reshape(-1, 4).mean(0).round(1)}  std {tex.reshape(-1, 4).std(0).round(1)}")


if __name__ == "__main__":
    main()
