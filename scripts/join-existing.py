# Join the strokes of an existing planner program, keeping the same strokes (fixed content).
import sys, re, math, importlib.util
spec = importlib.util.spec_from_file_location('plan', __import__('os').path.join(__import__('os').path.dirname(__file__), 'plan.py')); plan = importlib.util.module_from_spec(spec); spec.loader.exec_module(plan)
src, out, dist, color = sys.argv[1], sys.argv[2], float(sys.argv[3]), int(sys.argv[4])
lines = open(src).read().split('\n')
res, buf, layer_r = [], [], None
pat = re.compile(r"^S\('(#[0-9a-f]{6})',([\d.]+),(\d),\[([^\]]*)\]\);$")
def flush():
    global buf
    if not buf: return
    widths = sorted(s['width'] for s in buf); r = widths[len(widths) // 2] / 2.0
    for s in plan.join_strokes(buf, r, dist, color, 40):
        flat = ','.join(plan.fmt(c) for p in s['pts'] for c in p)
        res.append(f"S('{s['color']}',{plan.fmt(s['width'])},{s['touch']},[{flat}]);")
    buf = []
for ln in lines:
    m = pat.match(ln)
    if m:
        v = [float(x) for x in m.group(4).split(',')]
        buf.append({'color': m.group(1), 'width': float(m.group(2)), 'touch': int(m.group(3)), 'pts': [(v[i], v[i + 1]) for i in range(0, len(v), 2)]})
    else:
        flush(); res.append(ln)
flush()
open(out, 'w').write('\n'.join(res))
print(out, sum(1 for l in res if l.startswith('S(')))
