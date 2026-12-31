#!/usr/bin/env python3
"""Stroke planner: turn a photograph into a FudeScript painting.

    python3 plan.py photo.jpg out.fude.js --style gogh [--size 1000] [--lang ja] [--title "..."]
        [--focus x0,y0,x1,y1[:weight]] [--prune 2 | --no-prune] [--join 1]

Works like a painter with brushes of decreasing size (after Hertzmann, "Painterly
Rendering with Curved Brush Strokes of Multiple Sizes", 1998). For each brush it blurs
the photo, renders the strokes so far with FudeScript, and puts new curved strokes where
the canvas still differs most from the photo. Strokes follow the edges of the image.
The style file (styles/<name>.json) sets the brushes, stroke lengths, colours and the
brush program. Each layer becomes a passage ("// @ name") that the player shows.
Afterwards strokes that do little for the finished picture are dropped (--prune), which
makes the program and the playback data several times smaller; --join can then join
nearby strokes of nearly the same colour into longer ones.

The result is computed from the photo: say so wherever the picture is shown.
Needs Pillow and NumPy, and Node.js for scripts/render.cjs.
"""
import argparse, colorsys, json, math, os, random, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MAX_MARKS = 28500  # FudeScript draws at most 30,000 plain marks in one render

NAMES = {
    'ja': ['地塗り', '下塗り', '大きな形', '形', '細部', '仕上げ', '輪郭', '光'],
    'en': ['Ground', 'Underpainting', 'Large forms', 'Forms', 'Details', 'Finishing', 'Contours', 'Highlights'],
}


# ---- image helpers --------------------------------------------------------

def box_blur(a, r):
    if r < 1:
        return a
    r = int(r)
    out = a
    for axis in (0, 1):
        pad = [(0, 0)] * a.ndim
        pad[axis] = (r + 1, r)
        p = np.pad(out, pad, mode='edge')
        c = np.cumsum(p, axis=axis, dtype=np.float64)
        hi = np.take(c, np.arange(2 * r + 1, c.shape[axis]), axis=axis)
        lo = np.take(c, np.arange(0, c.shape[axis] - 2 * r - 1), axis=axis)
        out = (hi - lo) / (2 * r + 1)
    return out


def blur(a, sigma):
    """Gaussian approximated by three box blurs."""
    if sigma < 0.5:
        return a.astype(np.float64)
    r = max(1, int(round(math.sqrt(12 * sigma * sigma / 3 + 1) / 2)))
    out = a.astype(np.float64)
    for _ in range(3):
        out = box_blur(out, r)
    return out


def gradient(lum):
    gx = np.zeros_like(lum)
    gy = np.zeros_like(lum)
    gx[:, 1:-1] = (lum[:, 2:] - lum[:, :-2]) / 2
    gy[1:-1, :] = (lum[2:, :] - lum[:-2, :]) / 2
    return gx, gy


def luminance(rgb):
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def read_ppm(path):
    with open(path, 'rb') as f:
        data = f.read()
    parts = data.split(b'\n', 3)
    w, h = map(int, parts[1].split())
    return np.frombuffer(parts[3], dtype=np.uint8).reshape(h, w, 3).astype(np.float64)


def render(code, tmp):
    src = os.path.join(tmp, 'plan.fude.js')
    out = os.path.join(tmp, 'plan.ppm')
    with open(src, 'w') as f:
        f.write(code)
    subprocess.run(['node', os.path.join(HERE, 'render.cjs'), src, out], check=True, stdout=subprocess.DEVNULL)
    return read_ppm(out)


# ---- colour -------------------------------------------------------------

def hexc(c):
    c = np.clip(np.round(c), 0, 255).astype(int)
    return '#%02x%02x%02x' % tuple(c)


def adjust(c, st, rng):
    """Style colour: saturation, contrast, warm lights / cool shadows, jitter."""
    r, g, b = (np.asarray(c, dtype=np.float64) / 255).tolist()
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    s = min(1, s * st.get('saturation', 1))
    l = 0.5 + (l - 0.5) * st.get('contrast', 1)
    j = st.get('jitter', {})
    h = (h + rng.uniform(-1, 1) * j.get('hue', 0)) % 1
    l = l + rng.uniform(-1, 1) * j.get('light', 0)
    s = min(1, max(0, s + rng.uniform(-1, 1) * j.get('saturation', 0)))
    l = min(1, max(0, l))
    rgb = np.array(colorsys.hls_to_rgb(h, l, s)) * 255
    shade = st.get('shadow_tint')
    if shade:
        t = shade[1] * max(0, 0.45 - l) / 0.45
        rgb = rgb * (1 - t) + np.array(list(bytes.fromhex(shade[0][1:])), dtype=float) * t
    light = st.get('light_tint')
    if light:
        t = light[1] * max(0, l - 0.6) / 0.4
        rgb = rgb * (1 - t) + np.array(list(bytes.fromhex(light[0][1:])), dtype=float) * t
    return rgb


# ---- strokes --------------------------------------------------------------

def swirl_field(w, h, rng, count, radius):
    """Directions circling a few centres, for flat areas (sky, walls)."""
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    vx = np.zeros((h, w))
    vy = np.zeros((h, w))
    for _ in range(count):
        cx, cy = rng.uniform(0, w), rng.uniform(0, h)
        turn = rng.choice([-1, 1])
        dx, dy = xs - cx, ys - cy
        d2 = dx * dx + dy * dy
        k = np.exp(-d2 / (2 * radius * radius))
        vx += turn * -dy / np.sqrt(d2 + 1) * k
        vy += turn * dx / np.sqrt(d2 + 1) * k
    # a gentle drift so that the field is never empty
    vx += 0.15
    return vx, vy


def make_stroke(x0, y0, ref, canvas, field, r, st, w, h):
    """A curved stroke from (x0, y0) along the field (Hertzmann's spline stroke)."""
    color = ref[y0, x0]
    pts = [(x0 + 0.5, y0 + 0.5)]
    x, y = x0 + 0.5, y0 + 0.5
    lastdx, lastdy = 0.0, 0.0
    step = r * st.get('step', 1.0)
    fc = st.get('curvature', 0.6)
    for i in range(1, st['max_len'] + 1):
        ix, iy = int(min(w - 1, max(0, x))), int(min(h - 1, max(0, y)))
        if i > st['min_len']:
            here = np.abs(ref[iy, ix] - canvas[iy, ix]).sum()
            mine = np.abs(ref[iy, ix] - color).sum()
            if here < mine:
                break
        if i > 1 and np.abs(ref[iy, ix] - color).sum() > st.get('max_color_change', 1e9):
            pts.pop() if len(pts) > 2 else None
            break
        dx, dy = field[0][iy, ix], field[1][iy, ix]
        n = math.hypot(dx, dy)
        if n < 1e-6:
            break
        dx, dy = dx / n, dy / n
        if lastdx * dx + lastdy * dy < 0:
            dx, dy = -dx, -dy
        if i > 1:
            dx, dy = fc * dx + (1 - fc) * lastdx, fc * dy + (1 - fc) * lastdy
            n = math.hypot(dx, dy) or 1
            dx, dy = dx / n, dy / n
        x, y = x + dx * step, y + dy * step
        if not (0 <= x < w and 0 <= y < h):
            break
        pts.append((x, y))
        lastdx, lastdy = dx, dy
    return color, pts


def order_strokes(strokes, w, h, tile, rng):
    """Paint region by region in a serpentine order, shuffled inside each region,
    so that the brush moves about the canvas like a hand."""
    cols = max(1, int(math.ceil(w / tile)))
    def key(s):
        x, y = s['pts'][0]
        row, col = int(y // tile), int(x // tile)
        if row % 2:
            col = cols - 1 - col
        return (row, col, rng.random())
    return sorted(strokes, key=key)


def join_strokes(strokes, r, dist, color_limit, max_pts):
    """Join strokes into longer paths: where one stroke ends near the start (or end) of
    another of nearly the same colour and width, continue the brush into it. Fewer,
    longer strokes make the program shorter; the brush also paints the short gap."""
    if dist <= 0 or len(strokes) < 2:
        return strokes
    reach = dist * r
    rgb = [tuple(int(s_['color'][i:i + 2], 16) for i in (1, 3, 5)) for s_ in strokes]
    grid = {}
    cell = lambda p: (int(p[0] // reach), int(p[1] // reach))
    for i, s_ in enumerate(strokes):
        for end, p in ((0, s_['pts'][0]), (1, s_['pts'][-1])):
            grid.setdefault(cell(p), []).append((i, end))
    used = [False] * len(strokes)
    out = []
    for i, s_ in enumerate(strokes):
        if used[i]:
            continue
        used[i] = True
        pts, members = list(s_['pts']), [i]
        while len(pts) < max_pts:
            tx, ty = pts[-1]
            cx, cy = cell((tx, ty))
            best, bd = None, reach
            for gx in (cx - 1, cx, cx + 1):
                for gy in (cy - 1, cy, cy + 1):
                    for j, end in grid.get((gx, gy), ()):
                        if used[j]:
                            continue
                        q = strokes[j]['pts'][0 if end == 0 else -1]
                        d = math.hypot(q[0] - tx, q[1] - ty)
                        if d >= bd:
                            continue
                        if sum(abs(a - b) for a, b in zip(rgb[i], rgb[j])) > color_limit:
                            continue
                        if not 0.8 <= strokes[j]['width'] / s_['width'] <= 1.25:
                            continue
                        if len(pts) + len(strokes[j]['pts']) > max_pts:
                            continue
                        best, bd = (j, end), d
            if not best:
                break
            j, end = best
            used[j] = True
            members.append(j)
            nxt = strokes[j]['pts'] if end == 0 else strokes[j]['pts'][::-1]
            pts.extend(nxt)
        out.append({**s_, 'pts': pts, 'width': sum(strokes[m]['width'] for m in members) / len(members), 'joined': len(members)})
    return out


def prune_strokes(strokes, src, ground, keep, core=0.6, protect=()):
    """Which strokes to drop because they do little for the finished picture.

    strokes: dicts with 'color', 'width', 'pts' and 'bytes', in drawing order. Going back
    from the last stroke, a stroke's visible pixels are the ones that no kept later stroke
    covers (its opaque core, core x width, stands for what it covers). Dropping it would
    show what lay under it when it was painted. If that costs less error against the photo
    (RGB, summed over those pixels) than keep x its length in characters, it goes. Strokes
    that nothing shows of always go; the indices in protect are always kept.
    After O'Donovan & Ruiz (2024) and Paint by Relaxation (Hertzmann 2001)."""
    h, w = src.shape[:2]
    top = np.zeros((h, w), np.int32)
    laid = []
    for k, s_ in enumerate(strokes):
        y0, x0, mk = stroke_mask(s_['pts'], s_['width'] * core, w, h)
        under = None
        if mk.size:
            t = top[y0:y0 + mk.shape[0], x0:x0 + mk.shape[1]]
            under = t[mk].copy()
            t[mk] = k + 1
        laid.append((y0, x0, mk, under))
    cols = np.array([list(bytes.fromhex(ground[1:]))] + [list(bytes.fromhex(s_['color'][1:])) for s_ in strokes], float)
    covered = np.zeros((h, w), bool)
    drop = set()
    for k in range(len(strokes) - 1, -1, -1):
        y0, x0, mk, under = laid[k]
        sl = (slice(y0, y0 + mk.shape[0]), slice(x0, x0 + mk.shape[1])) if mk.size else None
        if k in protect:
            if sl:
                covered[sl] |= mk
            continue
        if sl is None:
            drop.add(k); continue
        vis = mk & ~covered[sl]
        if not vis.any():
            drop.add(k); continue
        sv = src[sl][vis]
        gain = (np.abs(sv - cols[under[vis[mk]]]).sum(-1) - np.abs(sv - cols[k + 1]).sum(-1)).sum()
        if gain < keep * strokes[k]['bytes']:
            drop.add(k)
        else:
            covered[sl] |= mk
    return drop


def prune_layers(layers, src, ground, keep):
    """prune_strokes over the planned layers; the first layer (the underpainting) stays
    whole, so that no hole shows the ground."""
    flat = [s_ for _, ss in layers for s_ in ss]
    for s_ in flat:
        s_['bytes'] = len(stroke_line(s_))
    first = len(layers[0][1]) if layers else 0
    drop = prune_strokes(flat, src, ground, keep, protect=set(range(first)))
    out, k = [], 0
    for name, ss in layers:
        kept = [s_ for i, s_ in enumerate(ss, k) if i not in drop]
        k += len(ss)
        if kept:
            out.append((name, kept))
    return out


def join_layers(layers, dist, color_limit, max_pts):
    """join_strokes within each layer, the reach measured in that layer's brush radius."""
    out = []
    for name, ss in layers:
        widths = sorted(s_['width'] for s_ in ss)
        out.append((name, join_strokes(ss, widths[len(widths) // 2] / 2, dist, color_limit, max_pts)))
    return out


# ---- program ----------------------------------------------------------------

def stroke_mask(pts, width, w, h):
    """Pixels a stroke covers, approximated as a round-capped polyline: (y0, x0, bool mask)."""
    pad = width / 2 + 2
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    x0, y0 = max(0, int(min(xs) - pad)), max(0, int(min(ys) - pad))
    x1, y1 = min(w, int(max(xs) + pad) + 1), min(h, int(max(ys) + pad) + 1)
    if x1 <= x0 or y1 <= y0:
        return y0, x0, np.zeros((0, 0), bool)
    im = Image.new('L', (x1 - x0, y1 - y0), 0)
    d = ImageDraw.Draw(im)
    q = [(x - x0, y - y0) for x, y in pts]
    lw = max(1, int(round(width)))
    if len(q) > 1:
        d.line(q, fill=255, width=lw, joint='curve')
    for x, y in (q[0], q[-1]):
        d.ellipse([x - width / 2, y - width / 2, x + width / 2, y + width / 2], fill=255)
    return y0, x0, np.asarray(im) > 127


def stroke_line(s):
    flat = ','.join(fmt(c) for p in s['pts'] for c in p)
    return f"S('{s['color']}',{fmt(s['width'])},{s['touch']},[{flat}]);"


def fmt(v):
    v = round(v * 2) / 2
    return str(int(v)) if v == int(v) else str(v)


def program(st, w, h, ground, layers, title, lang):
    head = [
        f'// {title}',
        f'// Painted by the fudescript-embed stroke planner, style "{st["name"]}".',
        '// The colours, widths and paths of the strokes were computed from a photograph.',
        f'canvas({{ width: {w}, height: {h} }});',
        f'const SINGLE = {st.get("single_below", 0)};  // strokes narrower than this are one mark',
        '',
        st['brush'].strip(),
        '',
        f'// @ {NAMES[lang][0]}',
        f"draw(fill({{ brush: 'plain', color: '{ground}', points: [[0, 0, 1], [{w}, 0, 1], [{w}, {h}, 1], [0, {h}, 1]] }}));",
    ]
    body = []
    for name, strokes in layers:
        body.append('')
        body.append(f'// @ {name}')
        for s in strokes:
            flat = ','.join(fmt(c) for p in s['pts'] for c in p)
            body.append(f"S('{s['color']}',{fmt(s['width'])},{s['touch']},[{flat}]);")
    return '\n'.join(head + body) + '\n'


def focus_map(w, h, focus):
    """Weights > 1 inside the regions the painter cares most about (faces, the subject)."""
    m = np.ones((h, w))
    for spec in focus or []:
        box, _, weight = spec.partition(':')
        x0, y0, x1, y1 = [float(v) for v in box.split(',')]
        if max(x0, y0, x1, y1) <= 1:
            x0, x1, y0, y1 = x0 * w, x1 * w, y0 * h, y1 * h
        k = np.zeros((h, w))
        k[int(y0):int(y1), int(x0):int(x1)] = 1
        k = blur(k, 0.04 * max(w, h))
        m += k * (float(weight or 3) - 1)
    return m


def marks_of(width, st):
    small = st.get('single_below', 0)
    return 1 if width < small else st.get('marks_per_stroke', 3)


def plan(photo, style, size, lang, title, seed, log, focus=None, join=None, prune=2.0):
    join = join or {}
    st = json.load(open(style))
    rng = random.Random(seed)
    nrng = np.random.default_rng(seed)
    img = Image.open(photo).convert('RGB')
    scale = min(size / max(img.size), math.sqrt(1e6 / (img.size[0] * img.size[1])))
    w, h = max(100, int(img.size[0] * scale)), max(100, int(img.size[1] * scale))
    while w * h > 1e6:
        w, h = w - 1, int((w - 1) * img.size[1] / img.size[0])
    src = np.asarray(img.resize((w, h), Image.LANCZOS), dtype=np.float64)

    mean = src.reshape(-1, 3).mean(0)
    ground = hexc(mean * st.get('ground_shade', 0.45))
    layers = []
    marks = 1
    weights = focus_map(w, h, focus)
    if not focus:
        log('note: no --focus given; faces and small subjects get no extra strokes')
    names = NAMES[lang]
    radii = st['radii']
    with tempfile.TemporaryDirectory() as tmp:
        rounds = st.get('rounds', [1] * len(radii))
        for li, r in enumerate(radii):
          for rd in range(rounds[li]):
              ref = blur(src, st.get('blur', 0.5) * r)
              canvas = render(program(st, w, h, ground, layers, title, lang), tmp)
              diff = np.sqrt(((canvas - ref) ** 2).sum(-1)) * weights
              lum = luminance(blur(src, max(1.0, st.get('field_blur', 1.0) * r)))
              gx, gy = gradient(lum)
              mag = np.hypot(gx, gy)
              fx, fy = -gy, gx  # along the edges
              if st.get('swirl'):
                  sw = st['swirl']
                  vx, vy = swirl_field(w, h, nrng, sw['count'], sw['radius'] * max(w, h))
                  g0 = sw['flat'] * (mag.max() or 1)
                  k = np.clip(mag / g0, 0, 1)
                  n = np.hypot(fx, fy) + 1e-9
                  fx, fy = fx / n * k + vx * (1 - k), fy / n * k + vy * (1 - k)
              grid = max(2, int(st.get('grid', 1.0) * r))
              cands = []
              for y in range(0, h, grid):
                  for x in range(0, w, grid):
                      cell = diff[y:y + grid, x:x + grid]
                      e = cell.mean()
                      if li == 0 or e > st['threshold']:
                          iy, ix = np.unravel_index(np.argmax(cell), cell.shape)
                          cands.append((e, x + ix, y + iy))
              share = st.get('share', [0.3] * len(radii))
              budget = (MAX_MARKS - marks) * share[li] / max(1e-9, sum(share[li:])) / (rounds[li] - rd)
              per = marks_of(r * st.get('width', 2.0), st)
              cands.sort(reverse=True)
              cands = cands[:int(budget // per)]
              strokes = []
              for e, x, y in cands:
                  color, pts = make_stroke(x, y, ref, canvas, (fx, fy), r, st, w, h)
                  if len(pts) < 2:
                      pts.append((pts[0][0] + 0.5, pts[0][1] + 0.5))
                  strokes.append({
                      'color': hexc(adjust(color, st, rng)),
                      'width': r * st.get('width', 2.0) * rng.uniform(0.85, 1.1),
                      'touch': rng.randrange(5),
                      'pts': pts,
                  })
              strokes = order_strokes(strokes, w, h, st.get('tile', 0.25) * max(w, h), rng)
              marks += sum(marks_of(s_['width'], st) for s_ in strokes)
              seq = names[1:6]
              name = seq[round(li * (len(seq) - 1) / max(1, len(radii) - 1))]
              if rd == 0 and any(n_ == name for n_, _ in layers):
                  name = f'{name} {sum(1 for n_, _ in layers if n_.startswith(name)) + 1}'
              elif rd and layers:
                  name = layers[-1][0]
              if rd and layers and layers[-1][0] == name:
                  layers[-1] = (name, layers[-1][1] + strokes)
              else:
                  layers.append((name, strokes))
              log(f'layer {li + 1}/{len(radii)} round {rd + 1} radius {r}: {len(strokes)} strokes, mean error {diff.mean():.1f}')
        planned = sum(len(s_) for _, s_ in layers)
        if prune is not None:
            layers = prune_layers(layers, src, ground, prune)
            log(f'pruned {planned - sum(len(s_) for _, s_ in layers)} of {planned} strokes (--prune {prune:g})')
        if join.get('dist', 0) > 0:
            before = sum(len(s_) for _, s_ in layers)
            layers = join_layers(layers, join['dist'], join.get('color', 40), join.get('max', 40))
            log(f'joined {before} strokes into {sum(len(s_) for _, s_ in layers)} (--join {join["dist"]:g})')
        marks = 1 + sum(marks_of(s_['width'], st) for _, ss in layers for s_ in ss)
        final = render(program(st, w, h, ground, layers, title, lang), tmp)
        err = np.sqrt(((final - src) ** 2).sum(-1)).mean()
        log(f'final mean error {err:.1f} (RGB distance, 0-441), strokes {sum(len(s) for _, s in layers)}, marks {marks}')
    return program(st, w, h, ground, layers, title, lang)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('photo')
    ap.add_argument('out')
    ap.add_argument('--style', default='oil', help='name in styles/ or a path to a style JSON')
    ap.add_argument('--size', type=int, default=1000, help='long side of the canvas in pixels (at most 1,000,000 pixels in all)')
    ap.add_argument('--lang', default='ja', choices=['ja', 'en'])
    ap.add_argument('--title', default='')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--prune', type=float, default=2, help='after planning, drop strokes that remove less error than this many times their length in characters; hidden strokes always go (default 2; larger = smaller files)')
    ap.add_argument('--no-prune', action='store_true', help='keep every planned stroke')
    ap.add_argument('--join', type=float, default=0, help='after pruning, join strokes whose ends are within this many brush radii into longer ones (0 = off; 1 is a good start). Smaller playback data, slightly softer picture')
    ap.add_argument('--join-color', type=int, default=40, help='largest colour difference (RGB, summed) of strokes that may be joined')
    ap.add_argument('--join-max', type=int, default=40, help='most points in a joined stroke')
    ap.add_argument('--focus', action='append', help='x0,y0,x1,y1[:weight] region to paint with more care (fractions 0-1 or pixels), e.g. a face. Repeatable.')
    a = ap.parse_args()
    style = a.style if os.path.exists(a.style) else os.path.join(ROOT, 'styles', a.style + '.json')
    title = a.title or os.path.splitext(os.path.basename(a.photo))[0]
    code = plan(a.photo, style, a.size, a.lang, title, a.seed, lambda m: print(m, file=sys.stderr), a.focus, {'dist': a.join, 'color': a.join_color, 'max': a.join_max}, None if a.no_prune else a.prune)
    with open(a.out, 'w') as f:
        f.write(code)
    print(json.dumps({'out': a.out, 'bytes': len(code.encode())}))


if __name__ == '__main__':
    main()
