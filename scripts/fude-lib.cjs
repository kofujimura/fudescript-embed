// Loads the bundled FudeScript 0.1.0 (vendor/) and, when asked, records which marks
// belong to which stroke while a program is rendered. The hooks are inserted by string
// replacement into the readable build, as in fudescript's tools/compile-portrait.cjs, so
// they depend on that version's layout. Each replacement is checked.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const LIB = path.join(__dirname, '..', 'vendor', 'fudescript-0.1.0', 'fude.js');
const source = () => fs.readFileSync(LIB, 'utf8');

function patch(js, a, b) {
  if (!js.includes(a)) throw new Error('fude.js does not have the expected layout near: ' + a.slice(0, 70));
  return js.replace(a, b);
}

// Plain library, as published.
function plain() {
  const m = { exports: {} };
  new Function('module', source())(m);
  return m.exports;
}

// Library with recording hooks.
// T.top()       : a stroke() or fill() called by the program itself (not inside a brush)
// T.draw(n)     : a draw() call starts when n marks exist
// T.passage(n)  : a passage() marker (from a "// @" comment) when n marks exist
// T.strokes(list): the final list of expanded marks, before painting
function traced(T) {
  let js = source();
  js = patch(js, 'const makeStroke = (name, v) => {', 'const makeStroke = (name, v) => { if (where === "code") __T.top();');
  js = patch(js, 'made.push(mark);', 'made.push(mark); mark.__g = __T.cur;');
  js = patch(js, 'GLOBALS["draw"] = new Builtin((args) => {',
    'GLOBALS["passage"] = new Builtin(() => { __T.passage(strokes.length); return 0; }); GLOBALS["draw"] = new Builtin((args) => { __T.draw(strokes.length);');
  js = patch(js, 'strokes.push({', 'strokes.push({ __g: (madeOf(v) || {}).__g,');
  js = patch(js, 'strokes.forEach((stroke, i2) => drawStroke(rgb, stroke, (base?.count ?? 0) + i2));',
    '__T.strokes(strokes); strokes.forEach((stroke, i2) => drawStroke(rgb, stroke, (base?.count ?? 0) + i2));');
  const m = { exports: {} };
  new Function('module', '__T', js)(m, T);
  return m.exports;
}

// The plain-mark rasterizer of the library, extracted as a standalone function for the
// browser player and for checking. Same approach as fudescript's compile-portrait.cjs,
// with a canvas size argument and dirty-rectangle tracking.
function painterSource() {
  const lib = source();
  const between = (a, b) => {
    const i = lib.indexOf(a);
    if (i < 0) throw new Error('fude.js layout changed: ' + a);
    const j = lib.indexOf(b, i);
    if (j < 0) throw new Error('fude.js layout changed: ' + b);
    return lib.slice(i, j);
  };
  let draw = between('function drawPlain(', 'function drawStroke(');
  draw = patch(draw, 'const color = rgbOf(stroke.color);', 'const color = rgbOf(stroke.color); topY = Math.min(topY, top); lower = Math.max(lower, bottom);');
  draw = patch(draw, 'for (let x = FROM[y]', 'left = Math.min(left, FROM[y]); right = Math.max(right, TO[y]); for (let x = FROM[y]');
  return `// FudeScript 0.1.0, (c) 2026 Ko Fujimura, MIT License. Plain strokes and fills,
// extracted from fude.js with a canvas size and dirty rectangle tracking.
function makeFudePainter(W, H) {
  const MAX_PIXELS = 1000000, CANVAS_SIDE = [100, 2000];
  const rgb = new Float32Array(W * H * 3);
  let left = W, topY = H, right = -1, lower = -1;
  ${between('var clamp =', 'function hash(')}
  ${between('function flatten(', 'var RADIUS =')}
  ${between('var rgbOf =', 'function along(')}
  ${between('function pressureField(', 'function traceLine(')}
  ${between('var COVER =', 'function drawPlain(')}
  ${draw}
  const dirty = (x0, y0, x1, y1) => { left = Math.min(left, x0); topY = Math.min(topY, y0); right = Math.max(right, x1); lower = Math.max(lower, y1); };
  return {
    rgb,
    reset() { rgb.fill(1); dirty(0, 0, W - 1, H - 1); },
    snapshot() { return rgb.slice(); },
    restore(saved) { rgb.set(saved); dirty(0, 0, W - 1, H - 1); },
    copyBox([x0, y0, x1, y1]) {
      const out = new Float32Array((x1 - x0 + 1) * (y1 - y0 + 1) * 3);
      for (let y = y0, k = 0; y <= y1; y++) { const a = (y * W + x0) * 3; out.set(rgb.subarray(a, a + (x1 - x0 + 1) * 3), k); k += (x1 - x0 + 1) * 3; }
      return out;
    },
    pasteBox([x0, y0, x1, y1], saved) {
      for (let y = y0, k = 0; y <= y1; y++) { const n = (x1 - x0 + 1) * 3; rgb.set(saved.subarray(k, k + n), (y * W + x0) * 3); k += n; }
      dirty(x0, y0, x1, y1);
    },
    paint(stroke) { drawPlain(rgb, stroke); },
    flush(ctx, frame) {
      if (left > right || topY > lower) return;
      const x0 = Math.max(0, left), y0 = Math.max(0, topY), x1 = Math.min(W - 1, right), y1 = Math.min(H - 1, lower);
      const out = frame.data;
      for (let y = y0; y <= y1; y++) for (let i = y * W + x0; i <= y * W + x1; i++) {
        const p = 4 * i, k = 3 * i;
        out[p] = Math.round(rgb[k] * 255); out[p + 1] = Math.round(rgb[k + 1] * 255); out[p + 2] = Math.round(rgb[k + 2] * 255); out[p + 3] = 255;
      }
      ctx.putImageData(frame, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      left = W; topY = H; right = -1; lower = -1;
    }
  };
}`;
}

module.exports = { plain, traced, painterSource, LIB };
