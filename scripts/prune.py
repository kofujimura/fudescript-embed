#!/usr/bin/env python3
"""Prune or join the strokes of a program that plan.py already wrote.

    python3 prune.py painting.fude.js photo.jpg out.fude.js [--keep 2] [--join 0]

plan.py does this itself (--prune, on by default, and --join); this tool is for
paintings planned before that, or to try other settings without planning again.
--keep 0 drops only strokes that are hidden or make the picture worse.
"""
import argparse, json, os, re, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from plan import prune_layers, join_layers, stroke_line  # noqa: E402

PAT = re.compile(r"^S\('(#[0-9a-f]{6})',([\d.]+),(\d),\[([^\]]*)\]\);$")


def read(path):
    """The program as parts: lines kept as they are, and layers of strokes."""
    parts, layer = [], None
    for ln in open(path).read().split('\n'):
        m = PAT.match(ln)
        if m:
            if layer is None:
                layer = ('', [])
                parts.append(layer)
            v = [float(x) for x in m.group(4).split(',')]
            layer[1].append({'color': m.group(1), 'width': float(m.group(2)), 'touch': int(m.group(3)),
                             'pts': [(v[i], v[i + 1]) for i in range(0, len(v), 2)]})
        else:
            layer = None
            parts.append(ln)
    return parts


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('program'); ap.add_argument('photo'); ap.add_argument('out')
    ap.add_argument('--keep', type=float, default=2, help='error removed per character a stroke must reach to stay (as plan.py --prune)')
    ap.add_argument('--no-prune', action='store_true')
    ap.add_argument('--join', type=float, default=0, help='join strokes whose ends are within this many brush radii (0 = off)')
    ap.add_argument('--join-color', type=int, default=40)
    ap.add_argument('--join-max', type=int, default=40)
    a = ap.parse_args()
    parts = read(a.program)
    text = '\n'.join(p for p in parts if isinstance(p, str))
    w, h = map(int, re.search(r'canvas\(\{ width: (\d+), height: (\d+)', text).groups())
    ground = re.search(r"fill\(\{ brush: 'plain', color: '(#[0-9a-f]{6})'", text).group(1)
    src = np.asarray(Image.open(a.photo).convert('RGB').resize((w, h), Image.LANCZOS), float)
    layers = [p for p in parts if not isinstance(p, str)]
    before = sum(len(ss) for _, ss in layers)
    new = layers
    if not a.no_prune:
        new = prune_layers(new, src, ground, a.keep)
        # keep empty layers in place so that the passage lines stay where they were
        kept = {id(s_) for _, ss in new for s_ in ss}
        new = [(n, [s_ for s_ in ss if id(s_) in kept]) for n, ss in layers]
    if a.join > 0:
        new = [(n, join_layers([(n, ss)], a.join, a.join_color, a.join_max)[0][1] if ss else ss) for n, ss in new]
    it = iter(new)
    out = []
    for p in parts:
        out.extend([p] if isinstance(p, str) else [stroke_line(s_) for s_ in next(it)[1]])
    open(a.out, 'w').write('\n'.join(out))
    print(json.dumps({'out': a.out, 'strokes': before, 'kept': sum(len(ss) for _, ss in new)}))


if __name__ == '__main__':
    main()
