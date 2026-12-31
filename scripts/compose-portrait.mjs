#!/usr/bin/env node
// Expand a by-eye recipe into a FudeScript program.
//
//   node scripts/compose-portrait.mjs work/NAME.recipe.json --out work/NAME.fude.js
//        [--stats work/NAME.stats.json] [--through N] [--min-strokes 4000] [--budget 15000]
//
// Checks the recipe, counts the strokes before and after expanding, and writes the
// program only when every check passes, so the last good program stays in place.
// --through N expands only the first N passages (a draft: no minimum is applied).
// --min-strokes sets the least number of valid line strokes (default 0; use 4000 for
// a by-eye portrait). --budget is the working limit (default 15,000; FudeScript's
// hard limit of 30,000 marks always applies).
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { checkRecipe, plannedStrokes, program } from './portrait-brushes.mjs';

const HARD = 30000;

function args(argv) {
  const o = { minStrokes: 0, budget: 15000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') o.out = argv[++i];
    else if (a === '--stats') o.stats = argv[++i];
    else if (a === '--through') o.through = parseInt(argv[++i], 10);
    else if (a === '--min-strokes') o.minStrokes = parseInt(argv[++i], 10);
    else if (a === '--budget') o.budget = parseInt(argv[++i], 10);
    else if (!o.recipe) o.recipe = a;
    else throw new Error('unknown argument ' + a);
  }
  if (!o.recipe || !o.out) throw new Error('usage: compose-portrait.mjs RECIPE.json --out NAME.fude.js [--stats S.json] [--through N] [--min-strokes N] [--budget N]');
  return o;
}

// A line counts when it has two or more different points, a control point on the canvas,
// a positive width and opacity, and is not a repeat of an earlier line.
function countLines(stats, [w, h]) {
  const seen = new Set();
  let lines = 0, dots = 0, areas = 0, valid = 0, repeated = 0, outside = 0;
  for (const s of stats) for (const [kind, ...m] of s.marks) {
    if (kind === 'F') { areas++; continue; }
    const [, width, opacity, pts] = m;
    if (pts.length < 2 || pts.every(p => p[0] === pts[0][0] && p[1] === pts[0][1])) { dots++; continue; }
    lines++;
    if (!(width > 0) || !(opacity > 0)) continue;
    if (!pts.some(([x, y]) => x >= 0 && y >= 0 && x <= w && y <= h)) { outside++; continue; }
    const key = JSON.stringify(m);
    if (seen.has(key)) { repeated++; continue; }
    seen.add(key); valid++;
  }
  return { lines, dots, areas, valid, repeated, outside };
}

function main() {
  const o = args(process.argv.slice(2));
  let recipe;
  try { recipe = JSON.parse(readFileSync(o.recipe, 'utf8')); } catch (e) { fail([`cannot read the recipe: ${e.message}`]); }
  const errors = checkRecipe(recipe);
  if (errors.length) fail(errors);
  const passages = recipe.passages.slice(0, o.through ?? recipe.passages.length);
  const planned = passages.map(p => ({ name: p.name, strokes: plannedStrokes(p) }));
  const total = planned.reduce((t, p) => t + p.strokes, 0);
  const limit = Math.min(HARD, Math.max(o.budget, 1));
  if (total > limit) fail([`the recipe makes ${total} strokes, over the budget of ${limit}. Thin out repeated background or clothing strokes first; keep the late passages (eyes, highlights).`,
    ...planned.map(p => `  ${p.name}: ${p.strokes}`)]);
  const { code, stats } = program(recipe, { through: o.through });
  const made = stats.reduce((t, s) => t + s.strokes, 0);
  if (made !== total) fail([`expanded ${made} strokes, expected ${total}`]);
  const counts = countLines(stats, recipe.size);
  const draft = o.through !== undefined && o.through < recipe.passages.length;
  const report = {
    mode: 'portrait-by-eye', draft, size: recipe.size,
    instructions: passages.reduce((t, p) => t + p.ops.length, 0),
    passages: stats.map(s => ({ name: s.name, seed: s.seed, ops: s.ops, strokes: s.strokes })),
    strokes: made, ...counts, budget: limit, minStrokes: draft ? 0 : o.minStrokes,
  };
  if (!draft && counts.valid < o.minStrokes) {
    if (o.stats) writeFileSync(o.stats, JSON.stringify({ ...report, verdict: 'too few strokes' }, null, 1));
    fail([`only ${counts.valid} valid line strokes; at least ${o.minStrokes} are needed. Add passes where the picture is still flat, not repeats.`]);
  }
  report.verdict = 'ok';
  const tmp = o.out + '.tmp';
  writeFileSync(tmp, code);
  renameSync(tmp, o.out);
  if (o.stats) writeFileSync(o.stats, JSON.stringify(report, null, 1));
  console.log(JSON.stringify({ out: o.out, strokes: made, valid: counts.valid, passages: stats.length, draft, bytes: Buffer.byteLength(code) }));
}

function fail(lines) {
  console.error(lines.join('\n'));
  process.exit(1);
}

main();
