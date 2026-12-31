// Tests of the by-eye recipe brushes and compose-portrait.mjs.
//   node test/portrait.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expand, program, checkRecipe, plannedStrokes } from '../scripts/portrait-brushes.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const recipe = JSON.parse(readFileSync(path.join(root, 'examples/spheres-eye.recipe.json'), 'utf8'));
const clone = x => JSON.parse(JSON.stringify(x));
let n = 0; const ok = m => { n++; console.log('ok', m); };

// 1. valid example, counts before and after expanding agree
assert.deepEqual(checkRecipe(recipe), []);
for (const p of recipe.passages) assert.equal(expand(clone(p)).length, plannedStrokes(p));
ok('example recipe is valid and planned counts match');

// 2. same recipe, same program
assert.equal(program(clone(recipe)).code, program(clone(recipe)).code);
ok('expansion is repeatable');

// 3. changing one passage leaves the strokes of the others as they were
const changed = clone(recipe);
changed.passages[2].ops[0][1] = '102030';
changed.passages[2].ops[0][4] = 33;
const a = program(clone(recipe)).stats, b = program(changed).stats;
a.forEach((s, i) => { if (i !== 2) assert.deepEqual(b[i].marks, s.marks, 'passage ' + s.name); });
assert.notDeepEqual(b[2].marks, a[2].marks);
ok('passages are independent');

// 4. invalid recipes are refused with the place of the problem
const bad = (edit, words) => { const r = clone(recipe); edit(r); const e = checkRecipe(r); assert.ok(e.some(x => x.includes(words)), JSON.stringify(e).slice(0, 300)); };
bad(r => { r.passages[0].ops[0][1] = '#8ea6e0'; }, 'colour');
bad(r => { r.passages[1].ops[1][5] = [1, 2, 3]; }, 'even list');
bad(r => { r.passages[1].ops[1][5] = [5, 5, 5, 5]; }, 'no length');
bad(r => { r.passages[0].ops[0][2] = [0, 0, 10, 10, 20, 20]; }, 'no size');
bad(r => { r.passages[0].name = 'a\nb'; }, 'one line');
bad(r => { r.passages[0].name = '{"x":1}'; }, 'one line');
bad(r => { r.passages[1].name = r.passages[0].name; }, 'used twice');
bad(r => { r.passages[0].strength = 0; }, 'strength');
bad(r => { r.passages[0].seed = -1; }, 'seed');
bad(r => { r.passages[0].ops.push(['spray', 'ffffff']); }, 'unknown brush');
bad(r => { r.passages[1].ops[1][4] = 0; }, 'stroke count');
bad(r => { r.passages[1].ops[1][3] = 1.5; }, 'opacity');
bad(r => { r.passages[1].ops[1][2] = NaN; }, 'width');
bad(r => { r.size = [1500, 1000]; }, 'size');
ok('invalid inputs are refused');

// 5. compose-portrait: minimum, budget, draft, and the last good program is kept
const dir = mkdtempSync(path.join(tmpdir(), 'fude-'));
const cli = path.join(root, 'scripts/compose-portrait.mjs');
const run = (...args) => { try { return { code: 0, out: execFileSync('node', [cli, ...args], { encoding: 'utf8', stdio: 'pipe' }) }; } catch (e) { return { code: e.status, out: String(e.stderr) }; } };
const good = path.join(dir, 'good.fude.js');
assert.equal(run(path.join(root, 'examples/spheres-eye.recipe.json'), '--out', good, '--min-strokes', '4000').code, 0);
const before = readFileSync(good, 'utf8');
let r = run(path.join(root, 'examples/spheres-eye.recipe.json'), '--out', good, '--min-strokes', '20000', '--budget', '30000');
assert.equal(r.code, 1); assert.match(r.out, /valid line strokes/);
assert.equal(readFileSync(good, 'utf8'), before);
r = run(path.join(root, 'examples/spheres-eye.recipe.json'), '--out', good, '--budget', '1000');
assert.equal(r.code, 1); assert.match(r.out, /over the budget/);
const stats = path.join(dir, 's.json');
r = run(path.join(root, 'examples/spheres-eye.recipe.json'), '--out', path.join(dir, 'draft.fude.js'), '--through', '2', '--min-strokes', '4000', '--stats', stats);
assert.equal(r.code, 0); assert.equal(JSON.parse(readFileSync(stats, 'utf8')).draft, true);
const broken = path.join(dir, 'broken.json'); const br = clone(recipe); br.passages[0].ops[0][1] = 'zzzzzz'; writeFileSync(broken, JSON.stringify(br));
r = run(broken, '--out', path.join(dir, 'b.fude.js'));
assert.equal(r.code, 1); assert.match(r.out, /passage 1 "空", op 1/); assert.ok(!existsSync(path.join(dir, 'b.fude.js')));
ok('compose-portrait checks minimum, budget, drafts and errors');

// 6. many repeats or dots do not count toward the minimum
const thin = { version: 1, size: [400, 400], passages: [{ name: 'dots', seed: 1, strength: 1, ops: Array.from({ length: 50 }, (_, i) => ['dab', 'ffffff', 4, 1, i * 7, 20]) }] };
const tf = path.join(dir, 'thin.json'); writeFileSync(tf, JSON.stringify(thin));
r = run(tf, '--out', path.join(dir, 'thin.fude.js'), '--min-strokes', '10');
assert.equal(r.code, 1); assert.match(r.out, /only 0 valid/);
ok('dots are not counted as line strokes');
console.log(n, 'tests passed');
