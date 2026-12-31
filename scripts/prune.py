#!/usr/bin/env python3
"""Experimental: remove planner strokes that do little for the finished picture.

    python3 prune.py painting.fude.js photo.png out.fude.js --keep 5

For every stroke, the pixels where it is still on top in the finished picture are
found, and the error those pixels would have with whatever lies under the stroke
is compared with their error now (as in O&R 2024, "remove strokes whose deletion
barely changes the picture"). A stroke is removed when the error it removes is
less than --keep times its length in characters, so the knob trades bytes for
quality in the same units as plan.py --price.
"""
import argparse, json, os, re, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from plan import stroke_mask  # noqa: E402

PAT = re.compile(r"^S\('(#[0-9a-f]{6})',([\d.]+),(\d),\[([^\]]*)\]\);$")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('program'); ap.add_argument('photo'); ap.add_argument('out')
    ap.add_argument('--core', type=float, default=0.6, help='part of the stroke width taken as fully covering what lies under it')
    ap.add_argument('--protect', type=int, default=1, help='keep every stroke of the first N passages (the underpainting), so that no hole shows the ground')
    ap.add_argument('--keep', type=float, default=5, help='error removed per character a stroke must reach to stay')
    a = ap.parse_args()
    lines = open(a.program).read().split('\n')
    m = re.search(r'canvas\(\{ width: (\d+), height: (\d+)', '\n'.join(lines))
    w, h = int(m.group(1)), int(m.group(2))
    ground = re.search(r"fill\(\{ brush: 'plain', color: '(#[0-9a-f]{6})'", '\n'.join(lines)).group(1)
    src = np.asarray(Image.open(a.photo).convert('RGB').resize((w, h), Image.LANCZOS), float)
    strokes = []  # (line index, colour, bytes, y0, x0, mask, ids under it when it was laid)
    top = np.zeros((h, w), np.int32)
    passage, seen, protect = -1, False, set()
    for li, ln in enumerate(lines):
        mm = PAT.match(ln)
        if ln.startswith('// @'):
            seen = False
        if not mm:
            continue
        if not seen:
            passage, seen = passage + 1, True
        if passage < a.protect:
            protect.add(li)
        v = [float(x) for x in mm.group(4).split(',')]
        pts = [(v[i], v[i + 1]) for i in range(0, len(v), 2)]
        # the opaque core only, narrowed a little for the taper where the brush lands and lifts
        y0, x0, mk = stroke_mask(pts, float(mm.group(2)) * a.core, w, h)
        under = None
        if mk.size:
            t = top[y0:y0 + mk.shape[0], x0:x0 + mk.shape[1]]
            under = t[mk].copy()
            t[mk] = len(strokes) + 1
        strokes.append((li, mm.group(1), len(ln), y0, x0, mk, under))
    cols = np.array([list(bytes.fromhex(ground[1:]))] + [list(bytes.fromhex(c[1:])) for _, c, *_ in strokes], float)
    # From the last stroke back: a stroke's visible pixels are those no kept later stroke covers.
    covered = np.zeros((h, w), bool)
    drop, hidden = set(), 0
    for k in range(len(strokes) - 1, -1, -1):
        li, c, nb, y0, x0, mk, under = strokes[k]
        if li in protect:
            if mk.size:
                covered[y0:y0 + mk.shape[0], x0:x0 + mk.shape[1]] |= mk
            continue
        if not mk.size:
            drop.add(li); continue
        sl = (slice(y0, y0 + mk.shape[0]), slice(x0, x0 + mk.shape[1]))
        vis = mk & ~covered[sl]
        if not vis.any():
            drop.add(li); hidden += 1; continue
        sv = src[sl][vis]
        uv = under[vis[mk]]
        gain = (np.abs(sv - cols[uv]).sum(-1) - np.abs(sv - cols[k + 1]).sum(-1)).sum()
        if gain < a.keep * nb:
            drop.add(li)
        else:
            covered[sl] |= mk
    open(a.out, 'w').write('\n'.join(ln for i, ln in enumerate(lines) if i not in drop))
    print(json.dumps({'out': a.out, 'strokes': len(strokes), 'removed': len(drop),
                      'hidden': hidden}))


if __name__ == '__main__':
    main()
