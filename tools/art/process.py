#!/usr/bin/env python3
"""Turn a raw generated PNG into the files that ship (needs Pillow; `seams` also needs numpy).

  bg     RAW OUT.webp                      backgrounds and title art: 1920 px wide, WebP q84, no alpha
  cover  RAW OUT.webp                      menu covers: 960 px wide, WebP q82, no alpha
  sheet  RAW OUTDIR NAME:SIZE ... [--bust] slice a sheet of objects laid out left to right
  seams  RAW OUTDIR NAME ... --valleys X,.. split busts that touch, along the seams that cross the least ink
  avatar BUST OUT.webp --center CX,CY --side S [--preview OUT.png --color #hex]

sheet: cleans the alpha (below 16 becomes 0, which removes the halo), finds each run of columns holding
alpha above 40 that is wider than 40 px, and checks there are exactly as many as NAME:SIZE pairs. Each
object is cropped to its box. Objects are padded to a centred square and resized to SIZE x SIZE; with
--bust they keep their aspect and are resized to SIZE px tall (busts ship at 384).
seams: VALLEYS are the x positions (in RAW) of the gaps between neighbours, one fewer than the names;
each seam is searched within +-110 px of its valley. Busts come out SIZE (default 384) px tall.
avatar: a SxS square centred on (CX, CY) of the bust as it ships, resized to 256x256. --preview draws it
the way ui.avatar does (clipped to a disc of the seat colour, inside an ink ring 7% of the radius).

sheet and seams write NAME.webp and a lossless NAME.png master into OUTDIR. WebP method 6; sheet pieces at
q86, cast busts from seams and avatars at q84. These settings rebuild the shipped files byte for byte.
bg --cwebp Q re-exports with `cwebp -q Q -m 6 -sharp_yuv` instead (needs cwebp). Use it when a busy picture
comes out much heavier than the shipped game backgrounds (142-252 KB): Orb Smash's street was 411 KB at
q84 and ships as --cwebp 76 (252 KB).

The shipped avatars were cut with these --center / --side values from the 384 px busts:
  p1 98,128 262   p2 150,158 312   p3 90,160 280   p4 162,168 330   p5 84,146 268
"""
import argparse, shutil, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw

Q_SHEET, Q_CAST, Q_AVATAR = 86, 84, 84


def webp(im, path, q): im.save(path, 'WEBP', quality=q, method=6)


def flat(src, dst, width, q, cwebp=None):
    if cwebp:
        if not shutil.which('cwebp'): sys.exit('--cwebp needs the cwebp tool (brew install webp)')
        subprocess.run(['cwebp', '-quiet', '-q', str(cwebp), '-m', '6', '-sharp_yuv', str(src), '-resize', str(width), '0', '-o', str(dst)], check=True)
        size = Image.open(dst).size
    else:
        im = Image.open(src).convert('RGB')
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        webp(im, dst, q); size = im.size
    kb = Path(dst).stat().st_size // 1024
    print(f'{dst} {size[0]}x{size[1]} {kb} KB')
    if width >= 1920 and kb > 260 and not cwebp:
        print(f'note: {kb} KB is heavier than the shipped game backgrounds (142-252 KB); for a busy picture try --cwebp 76')


def clean(im, thr=16):
    a = im.getchannel('A').point(lambda v: 0 if v < thr else v)
    im.putalpha(a); return im


def runs_of(im, min_w=40):
    a = im.getchannel('A'); w, h = im.size; px = a.load()
    cols = [any(px[x, y] > 40 for y in range(0, h, 2)) for x in range(w)]
    runs, start = [], None
    for x, c in enumerate(cols + [False]):
        if c and start is None: start = x
        if not c and start is not None:
            if x - start > min_w: runs.append((start, x))
            start = None
    return runs


def box(piece):
    return piece.crop(piece.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox())


def save_piece(piece, outdir, name, size, bust, q):
    piece = box(piece)
    if bust:
        out = piece.resize((round(piece.width * size / piece.height), size), Image.LANCZOS)
    else:
        side = max(piece.size); out = Image.new('RGBA', (side, side), (0, 0, 0, 0))
        out.paste(piece, ((side - piece.width) // 2, (side - piece.height) // 2))
        out = out.resize((size, size), Image.LANCZOS)
    out.save(outdir / f'{name}.png'); webp(out, outdir / f'{name}.webp', q)
    print(f'{name}: {piece.size[0]}x{piece.size[1]} -> {out.size[0]}x{out.size[1]} {(outdir / f"{name}.webp").stat().st_size // 1024} KB')


def sheet(src, outdir, specs, bust):
    im = clean(Image.open(src).convert('RGBA'))
    runs = runs_of(im)
    if len(runs) != len(specs):
        sys.exit(f'found {len(runs)} objects at columns {runs}, expected {len(specs)}. If they touch, use `seams`; '
                 'if there is stray ink, regenerate or crop it out first.')
    for (x0, x1), (name, size) in zip(runs, specs):
        save_piece(im.crop((x0, 0, x1, im.height)), outdir, name, size, bust, Q_SHEET)


def seams(src, outdir, names, valleys, size):
    import numpy as np
    if len(valleys) != len(names) - 1: sys.exit('seams: give one valley fewer than names')
    im = Image.open(src).convert('RGBA'); A = np.array(im).astype(np.float64)
    alpha = A[:, :, 3]; alpha[alpha < 16] = 0
    h, w = alpha.shape
    paths = []
    for v in valleys:
        x0, x1 = max(0, v - 110), min(w, v + 110)
        cost = alpha[:, x0:x1] + 0.2 * np.abs(np.arange(x0, x1) - v)[None, :]  # prefer staying near the valley
        acc = cost.copy(); back = np.zeros_like(acc, dtype=np.int8)
        for y in range(1, h):
            prev = acc[y - 1]
            l = np.r_[np.inf, prev[:-1]]; r = np.r_[prev[1:], np.inf]
            stack = np.vstack([l, prev, r]); k = stack.argmin(0)
            acc[y] += stack[k, np.arange(stack.shape[1])]; back[y] = k - 1
        x = int(acc[-1].argmin()); path = [0] * h
        for y in range(h - 1, -1, -1):
            path[y] = int(x) + x0; x = int(x) + (int(back[y, x]) if y > 0 else 0)
        paths.append(np.array(path))
        print(f'seam near x={v}: crosses {int(sum(alpha[y, path[y]] for y in range(h)))} alpha (0 is a clean cut)')
    bounds = [np.zeros(h, int)] + paths + [np.full(h, w)]
    cols = np.arange(w)[None, :]
    for i, name in enumerate(names):
        m = (cols >= bounds[i][:, None]) & (cols < bounds[i + 1][:, None])
        B = A.copy(); B[~m, 3] = 0
        save_piece(Image.fromarray(B.astype(np.uint8)), outdir, name, size, True, Q_CAST)


def avatar(src, dst, cx, cy, s, preview, color):
    b = Image.open(src).convert('RGBA')
    sq = Image.new('RGBA', (s, s), (0, 0, 0, 0)); sq.alpha_composite(b, (round(s / 2 - cx), round(s / 2 - cy)))
    av = sq.resize((256, 256), Image.LANCZOS); webp(av, dst, Q_AVATAR); print(f'{dst} 256x256')
    if preview:
        n = 256; disc = Image.new('RGBA', (n, n), (0, 0, 0, 0)); ImageDraw.Draw(disc).ellipse((0, 0, n - 1, n - 1), fill=color)
        disc.alpha_composite(av)
        mask = Image.new('L', (n, n), 0); ImageDraw.Draw(mask).ellipse((0, 0, n - 1, n - 1), fill=255); disc.putalpha(mask)
        ring = round(n / 2 * 0.07); ImageDraw.Draw(disc).ellipse((0, 0, n - 1, n - 1), outline=(42, 36, 32, 255), width=ring)
        page = Image.new('RGBA', (n + 24, n + 24), (239, 230, 211, 255)); page.alpha_composite(disc, (12, 12))
        page.convert('RGB').save(preview); print(f'preview {preview}')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    for k in ('bg', 'cover'):
        p = sub.add_parser(k); p.add_argument('raw'); p.add_argument('out')
        p.add_argument('--width', type=int, default=1920 if k == 'bg' else 960)
        p.add_argument('--quality', type=int, default=84 if k == 'bg' else 82)
        p.add_argument('--cwebp', type=int, metavar='Q')
    p = sub.add_parser('sheet'); p.add_argument('raw'); p.add_argument('outdir'); p.add_argument('specs', nargs='+', metavar='NAME:SIZE')
    p.add_argument('--bust', action='store_true')
    p = sub.add_parser('seams'); p.add_argument('raw'); p.add_argument('outdir'); p.add_argument('names', nargs='+')
    p.add_argument('--valleys', required=True); p.add_argument('--size', type=int, default=384)
    p = sub.add_parser('avatar'); p.add_argument('bust'); p.add_argument('out')
    p.add_argument('--center', required=True); p.add_argument('--side', type=int, required=True)
    p.add_argument('--preview'); p.add_argument('--color', default='#d2453c')
    a = ap.parse_args()

    if getattr(a, 'out', None): Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    if a.cmd in ('bg', 'cover'): flat(a.raw, a.out, a.width, a.quality, a.cwebp)
    elif a.cmd == 'sheet':
        out = Path(a.outdir); out.mkdir(parents=True, exist_ok=True)
        specs = [(s.split(':')[0], int(s.split(':')[1])) for s in a.specs]
        sheet(a.raw, out, specs, a.bust)
    elif a.cmd == 'seams':
        out = Path(a.outdir); out.mkdir(parents=True, exist_ok=True)
        seams(a.raw, out, a.names, [int(v) for v in a.valleys.split(',')], a.size)
    else:
        cx, cy = (float(v) for v in a.center.split(','))
        avatar(a.bust, a.out, cx, cy, a.side, a.preview, a.color)


if __name__ == '__main__':
    main()
