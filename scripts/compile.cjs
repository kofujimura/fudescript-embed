#!/usr/bin/env node
// Compile a FudeScript program into playback data for <fude-painting>.
//
//   node compile.cjs picture.fude.js --out site/public/fude --name cafe [--brush reed=reed.js]
//                    [--unit auto|draw|stroke] [--lang ja|en]
//
// Writes <name>.fude.json.gz (marks, strokes, passages), <name>.png (finished picture)
// and <name>.fude.js (the source). It checks that replaying the recorded marks with the
// player's rasterizer gives exactly the pixels of the standard FudeScript render.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { plain, traced } = require('./fude-lib.cjs');
const { encodePng } = require('./png.cjs');
const runtime = require('../runtime/fude-player.js');

function args(argv) {
  const o = { brush: [], unit: 'auto', lang: 'ja' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') o.out = argv[++i];
    else if (a === '--name') o.name = argv[++i];
    else if (a === '--brush') o.brush.push(argv[++i]);
    else if (a === '--unit') o.unit = argv[++i];
    else if (a === '--lang') o.lang = argv[++i];
    else if (!o.input) o.input = a;
    else throw new Error('unknown argument ' + a);
  }
  if (!o.input) throw new Error('usage: compile.cjs picture.fude.js --out DIR --name NAME');
  o.name ??= path.basename(o.input).replace(/(\.fude)?\.js$/, '');
  o.out ??= path.dirname(o.input);
  return o;
}

// "// @ name" or "// @ ["name", ms, "#tone", [[x, y], ...]]" lines mark passages.
function passagesOf(code) {
  const list = [];
  const replaced = code.replace(/^[ \t]*\/\/ @ (.+)$/gm, (_, text) => {
    let p;
    try {
      const v = JSON.parse(text);
      p = Array.isArray(v) ? { name: String(v[0]), ms: Number.isFinite(v[1]) ? v[1] : undefined, tone: typeof v[2] === 'string' ? v[2] : undefined } : { name: String(v) };
    } catch { p = { name: text.trim() }; }
    list.push(p);
    return 'passage();';
  });
  return { list, replaced };
}

function compile(code, { unit = 'auto', brushes = [] } = {}) {
  const { list: passageList, replaced } = passagesOf(code);
  let marks = null, cur = 0, n = 0;
  const draws = [], passageAt = [];
  const T = {
    get cur() { return cur; },
    top() { cur = ++n; },
    draw(k) { draws.push(k); },
    passage(k) { passageAt.push(k); },
    strokes(list) { marks = list; },
  };
  const F = traced(T);
  for (const [name, src] of brushes) F.brush(name, src);
  const result = F.render(replaced);
  if (!marks) throw new Error('nothing was drawn');

  // The standard render, without hooks, must give the same picture.
  const P = plain();
  for (const [name, src] of brushes) P.brush(name, src);
  const reference = P.render(code);
  if (!Buffer.from(reference.rgb).equals(Buffer.from(result.rgb))) throw new Error('the recording hooks changed the picture');

  // Group marks into strokes: per draw() call, or per stroke()/fill() of the program.
  const drawOf = new Int32Array(marks.length);
  for (let d = 0, i = 0; i < marks.length; i++) { while (d + 1 < draws.length && draws[d + 1] <= i) d++; drawOf[i] = d; }
  const codeOf = marks.map((m, i) => m.__g ?? (i ? marks[i - 1].__g : 0) ?? 0);
  const distinct = a => { let c = 0; for (let i = 0; i < a.length; i++) if (!i || a[i] !== a[i - 1]) c++; return c; };
  const nDraw = distinct(drawOf), nCode = distinct(codeOf);
  const chosen = unit === 'auto' ? (nDraw >= 200 || nDraw >= 0.3 * nCode ? 'draw' : 'stroke') : unit;
  const key = chosen === 'draw' ? drawOf : codeOf;

  const groups = [];
  for (let i = 0; i < marks.length; i++) if (!i || key[i] !== key[i - 1]) groups.push({ first: i, count: 0 });
  for (const g of groups) g.count = (groups[groups.indexOf(g) + 1]?.first ?? marks.length) - g.first;

  // Passages, in mark positions, mapped to the first stroke at or after them.
  const passages = [];
  passageAt.forEach((k, i) => {
    const gi = groups.findIndex(g => g.first >= k);
    if (gi < 0) return;
    passages.push({ ...passageList[i], start: gi });
  });
  if (!passages.length || passages[0].start > 0) passages.unshift({ name: '', start: 0 });
  for (let i = passages.length - 1; i > 0; i--) if (passages[i].start === passages[i - 1].start) passages.splice(i - 1, 1);

  // Encode marks compactly: integers, colors by index, points delta-coded.
  const colors = [], colorIndex = new Map();
  const enc = marks.map(m => {
    if (m.tool !== 'plain') throw new Error('unexpected mark type ' + m.tool);
    if (!colorIndex.has(m.color)) { colorIndex.set(m.color, colors.length); colors.push(m.color); }
    const pts = [];
    let px = 0, py = 0, pp = 0;
    for (const [x, y, p] of m.points) {
      const X = Math.round(x * 100), Y = Math.round(y * 100), Q = Math.round(p * 1000);
      pts.push(X - px, Y - py, Q - pp); px = X; py = Y; pp = Q;
    }
    return [colorIndex.get(m.color), Math.round(m.width * 100), m.opacity === undefined ? -1 : Math.round(m.opacity * 1000),
      m.curve === undefined ? 2 : m.curve ? 1 : 0, m.fill === undefined ? -1 : Math.round(m.fill * 1000), pts];
  });
  const data = {
    format: 'fude-embed/1',
    size: result.size,
    unit: chosen,
    colors,
    marks: enc,
    groups: groups.map(g => [g.first, g.count]),
    passages,
  };
  return { data, rgb: result.rgb, size: result.size };
}

// Replay with the player's own decoder and rasterizer, and compare.
function verify(data, rgb) {
  const film = runtime.decodeFude(data);
  const painter = runtime.makeFudePainter(...film.size);
  painter.reset();
  for (const m of film.marks) painter.paint(m);
  const out = new Uint8Array(painter.rgb.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(painter.rgb[i] * 255);
  let differ = 0;
  for (let i = 0; i < out.length; i++) if (out[i] !== rgb[i]) differ++;
  return differ;
}

function main() {
  const o = args(process.argv.slice(2));
  const code = fs.readFileSync(o.input, 'utf8');
  const brushes = o.brush.map(b => { const [name, file] = b.split('='); return [name, fs.readFileSync(file, 'utf8')]; });
  const t0 = Date.now();
  const { data, rgb, size } = compile(code, { unit: o.unit, brushes });
  const differ = verify(data, rgb);
  if (differ) throw new Error(`replay differs from the standard render in ${differ} channel values`);
  fs.mkdirSync(o.out, { recursive: true });
  const json = Buffer.from(JSON.stringify(data));
  const gz = zlib.gzipSync(json, { level: 9 });
  fs.writeFileSync(path.join(o.out, o.name + '.fude.json.gz'), gz);
  fs.writeFileSync(path.join(o.out, o.name + '.png'), encodePng(rgb, size));
  if (path.resolve(o.input) !== path.resolve(o.out, o.name + '.fude.js')) fs.copyFileSync(o.input, path.join(o.out, o.name + '.fude.js'));
  const report = {
    name: o.name, size, unit: data.unit, strokes: data.groups.length, marks: data.marks.length,
    passages: data.passages.map(p => p.name || '(start)'), bytes: gz.length, json: json.length,
    checked: 'replay matches the standard render', seconds: (Date.now() - t0) / 1000,
  };
  console.log(JSON.stringify(report, null, 1));
}

if (require.main === module) main();
module.exports = { compile, verify };
