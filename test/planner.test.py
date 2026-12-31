"""Tests of the planner's pruning and joining.
    python3 test/planner.test.py
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageDraw
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
from plan import prune_strokes, prune_layers, join_strokes, join_layers, stroke_line  # noqa: E402

n = 0
def ok(m):
    global n; n += 1; print('ok', m)

def S(color, width, pts):
    s = {'color': color, 'width': width, 'touch': 0, 'pts': pts}
    s['bytes'] = len(stroke_line(s)); return s

# A grey photo with a red bar across the middle, on a 100 x 60 canvas
src = np.full((60, 100, 3), 128.0); src[25:35, 10:90] = (200, 40, 40)
ground = '#000000'
grey = S('#808080', 80, [(0, 30), (100, 30)])      # covers everything
red = S('#c82828', 12, [(15, 30), (85, 30)])        # paints the bar
hidden = S('#808080', 8, [(40, 30), (60, 30)])      # under the red bar, later covered
wrong = S('#00ff00', 8, [(10, 10), (40, 10)])       # a green stroke on grey: worse
order = [grey, hidden, red, wrong]

drop = prune_strokes(order, src, ground, keep=0, protect={0})
assert drop == {1, 3}, drop
ok('hidden and harmful strokes go, useful ones stay')

drop = prune_strokes(order, src, ground, keep=0, protect={0, 1, 3})
assert drop == set(), drop
ok('protected strokes stay')

drop = prune_strokes(order, src, ground, keep=1e9, protect={0})
assert drop == {1, 2, 3}, drop
ok('a large keep drops all but the protected')

# Dropping a stroke that covers another lets the one under it count as seen
top = S('#c82828', 12, [(15, 30), (85, 30)])
drop = prune_strokes([grey, red, top], src, ground, keep=0, protect={0})
assert drop == {1}, drop
ok('of two identical strokes the later one stays and the hidden one goes')

layers = [('a', [grey]), ('b', [hidden, red]), ('c', [wrong])]
out = prune_layers(layers, src, ground, 0)
assert [n_ for n_, _ in out] == ['a', 'b'] and out[1][1] == [red], out
ok('prune_layers keeps the underpainting and drops empty layers')

# Joining
a = S('#804020', 10, [(0, 0), (20, 0)]); b = S('#814121', 10, [(22, 0), (40, 0)])
c = S('#2040a0', 10, [(42, 0), (60, 0)])
out = join_strokes([a, b, c], 5, 1, 40, 40)
assert len(out) == 2 and out[0]['pts'] == [(0, 0), (20, 0), (22, 0), (40, 0)] and out[1]['pts'] == c['pts'], out
ok('near strokes of one colour join, another colour does not')
far = S('#814121', 10, [(40, 0), (60, 0)])
assert len(join_strokes([a, far], 5, 1, 40, 40)) == 2
ok('strokes farther apart than the reach stay apart')
out = join_layers([('x', [a, b]), ('y', [c])], 1, 40, 40)
assert [len(ss) for _, ss in out] == [1, 1]
ok('join_layers joins within a layer only')

# End to end: plan a small picture, with and without pruning, and replay it
with tempfile.TemporaryDirectory() as tmp:
    im = Image.new('RGB', (240, 160), (90, 120, 170)); d = ImageDraw.Draw(im)
    d.ellipse([60, 30, 170, 140], fill=(230, 190, 60)); d.rectangle([0, 120, 240, 160], fill=(60, 110, 50))
    photo = os.path.join(tmp, 'p.png'); im.save(photo)
    def run(name, *extra):
        out = os.path.join(tmp, name + '.fude.js')
        r = subprocess.run([sys.executable, os.path.join(ROOT, 'scripts/plan.py'), photo, out, '--style', 'oil', '--size', '240', '--title', 't', *extra], capture_output=True, text=True)
        assert r.returncode == 0, r.stderr
        return out, r.stderr, sum(1 for ln in open(out) if ln.startswith('S('))
    full, _, nf = run('full', '--no-prune')
    pruned, log, np_ = run('pruned')
    joined, _, nj = run('joined', '--join', '1')
    assert 'pruned' in log and np_ < nf and nj <= np_, (nf, np_, nj, log)
    ok(f'planner prunes by default ({nf} -> {np_} strokes) and joins on request ({nj})')
    passages = lambda p: [ln for ln in open(p) if ln.startswith('// @')]
    assert passages(full) == passages(pruned)
    ok('pruning keeps every passage')
    r = subprocess.run(['node', os.path.join(ROOT, 'scripts/compile.cjs'), joined, '--out', tmp, '--name', 'joined'], capture_output=True, text=True)
    assert r.returncode == 0 and 'replay matches' in r.stdout, r.stdout + r.stderr
    ok('the pruned and joined program replays exactly')
    out = os.path.join(tmp, 'again.fude.js')
    r = subprocess.run([sys.executable, os.path.join(ROOT, 'scripts/prune.py'), full, photo, out], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    again = sum(1 for ln in open(out) if ln.startswith('S('))
    assert abs(again - np_) <= max(3, np_ * 0.05), (again, np_)  # widths are rounded in the program
    assert passages(out) == passages(full)
    ok(f'prune.py on an old program gives about what the planner gives ({again} strokes)')
print(f'{n} tests passed')
