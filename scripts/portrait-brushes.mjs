// Recipe brushes for paintings made by eye (portrait-by-eye mode).
//
// A recipe is data the painter writes after looking at the photo: passages, each with a
// seed, a strength and ordered brush instructions. expand() turns one passage into many
// FudeScript marks (broken-colour filbert strokes, glazes, silky lines). The expansion is
// pure: no image or file access, so it cannot read the photo. Based on the reference
// expansion in the fudescript-embed update spec written with Codex (Dec 2026), with
// validation added. Colours are 6-digit hex without '#'; paths are [x0, y0, x1, y1, ...].
'use strict';

export const BRUSHES = {
  //       name: [argument kinds, strokes made]
  mass: { args: ['color', 'path3', '?opacity', '?bool'], count: () => 1 },
  glaze: { args: ['color', 'width', 'opacity', 'path'], count: () => 10 },
  pass: { args: ['color', 'width', 'opacity', 'count', 'path', '?variation'], count: a => a[3] },
  lay: { args: ['color', 'width', 'opacity', 'count', 'path', '?variation'], count: a => a[3] + 10 },
  silk: { args: ['color', 'width', 'opacity', 'count', 'path', '?variation'], count: a => a[3] },
  accent: { args: ['color', 'width', 'opacity', 'rest'], count: () => 1 },
  dab: { args: ['color', 'width', 'opacity', 'number', 'number'], count: () => 1 },
};

const finite = v => typeof v === 'number' && Number.isFinite(v);

// Check one passage; returns a list of problems (empty when valid).
export function checkPassage(p, index) {
  const where = `passage ${index + 1}${typeof p?.name === 'string' ? ` "${p.name}"` : ''}`;
  const errors = [];
  if (!p || typeof p !== 'object') return [`${where}: not an object`];
  if (typeof p.name !== 'string' || !p.name.trim() || /[\u0000-\u001f\u007f\u2028\u2029]/.test(p.name) || /^\s*[[{"]/.test(p.name) || p.name.length > 80)
    errors.push(`${where}: name must be one line of text (no control characters, not JSON), at most 80 characters`);
  if (!Number.isInteger(p.seed) || p.seed < 0 || p.seed > 4294967295) errors.push(`${where}: seed must be an integer 0-4294967295`);
  if (!finite(p.strength) || p.strength <= 0 || p.strength > 1) errors.push(`${where}: strength must be > 0 and <= 1`);
  if (!Array.isArray(p.ops) || !p.ops.length) { errors.push(`${where}: ops must be a non-empty list`); return errors; }
  p.ops.forEach((op, k) => {
    const at = `${where}, op ${k + 1}`;
    if (!Array.isArray(op) || !Object.hasOwn(BRUSHES, op[0])) { errors.push(`${at}: unknown brush ${JSON.stringify(op?.[0])}`); return; }
    const spec = BRUSHES[op[0]].args, args = op.slice(1);
    const fixed = spec.filter(s => s !== 'rest');
    const need = fixed.filter(s => !s.startsWith('?')).length;
    if (args.length < need || (!spec.includes('rest') && args.length > fixed.length)) { errors.push(`${at} (${op[0]}): ${args.length} arguments, expected ${need}${fixed.length > need ? '-' + fixed.length : ''}${spec.includes('rest') ? '+' : ''}`); return; }
    spec.forEach((kind, i) => {
      const v = args[i], opt = kind.startsWith('?'), k2 = kind.replace('?', '');
      if (opt && v === undefined) return;
      const bad = m => errors.push(`${at} (${op[0]}) argument ${i + 1}: ${m}`);
      if (k2 === 'color') { if (typeof v !== 'string' || !/^[0-9a-fA-F]{6}$/.test(v)) bad('colour must be 6 hex digits without #'); }
      else if (k2 === 'width') { if (!finite(v) || Math.round(v * 100) <= 0 || v > 2000) bad('width must be > 0 and <= 2000'); }
      else if (k2 === 'opacity') { if (!finite(v) || v <= 0 || v > 1) bad('opacity must be > 0 and <= 1'); }
      else if (k2 === 'count') { if (!Number.isInteger(v) || v <= 0 || v > 5000) bad('stroke count must be a positive integer'); }
      else if (k2 === 'variation') { if (!finite(v) || v < 0 || v > 255) bad('colour variation must be 0-255'); }
      else if (k2 === 'bool') { if (typeof v !== 'boolean') bad('must be true or false'); }
      else if (k2 === 'number') { if (!finite(v)) bad('must be a number'); }
      else if (k2 === 'path' || k2 === 'path3') {
        const min = k2 === 'path3' ? 6 : 4;
        if (!Array.isArray(v) || v.length < min || v.length % 2 || !v.every(finite)) { bad(`path must be an even list of at least ${min / 2} points [x0,y0,x1,y1,...]`); return; }
        if (k2 === 'path') { let len = 0; for (let j = 2; j < v.length; j += 2) len += Math.hypot(v[j] - v[j - 2], v[j + 1] - v[j - 1]); if (!(len > 0)) bad('path has no length'); }
        else { let area = 0; for (let j = 0; j < v.length; j += 2) { const m = (j + 2) % v.length; area += v[j] * v[m + 1] - v[m] * v[j + 1]; } if (!(Math.abs(area) > 0)) bad('area has no size'); }
      } else if (k2 === 'rest') {
        const rest = args.slice(i);
        if (rest.length < 4 || rest.length % 2 || !rest.every(finite)) bad('accent needs at least 2 points x0,y0,x1,y1,...');
      }
    });
  });
  return errors;
}

export function checkRecipe(r) {
  const errors = [];
  if (!r || typeof r !== 'object') return ['recipe must be an object'];
  if (r.version !== 1) errors.push('version must be 1');
  const [w, h] = Array.isArray(r.size) ? r.size : [];
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 100 || h < 100 || w > 2000 || h > 2000 || w * h > 1e6)
    errors.push('size must be [width, height], whole numbers 100-2000, at most 1,000,000 pixels');
  if (!Array.isArray(r.passages) || !r.passages.length) errors.push('passages must be a non-empty list');
  else {
    const seen = new Set();
    r.passages.forEach((p, i) => {
      errors.push(...checkPassage(p, i));
      if (seen.has(p?.name)) errors.push(`passage ${i + 1}: name "${p.name}" is used twice`);
      seen.add(p?.name);
    });
  }
  return errors;
}

// Strokes an instruction list will make, before expanding.
export function plannedStrokes(passage) {
  return passage.ops.reduce((t, op) => t + BRUSHES[op[0]].count(op.slice(1)), 0);
}

// Input is one validated passage. No image or file access.
export function expand({ seed, strength, ops }) {
  const marks = [];
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const round = x => Math.round(x * 100) / 100;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const signed = () => 2 * random() - 1;
  const bell = () => (signed() + signed() + signed()) / 3;

  function pigment(hex, amount) {
    const light = bell() * amount;
    const red = signed() * amount * 0.23;
    const yellow = signed() * amount * 0.21;
    const shifts = [light + red, light + yellow * 0.3, light - red - yellow];
    return '#' + shifts.map((shift, i) => {
      const channel = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
      return clamp(Math.round(channel + shift), 0, 255).toString(16).padStart(2, '0');
    }).join('');
  }

  function pathAt(a, t) {
    const n = a.length / 2 - 1;
    const u = clamp(t, 0, 1) * n;
    const i = Math.min(n - 1, Math.floor(u));
    const s = u - i;
    return [0, 1].map(k => {
      const value = j => a[clamp(j, 0, n) * 2 + k];
      const [p, q, r, b] = [i - 1, i, i + 1, i + 2].map(value);
      return q + 0.5 * s * (r - p + s * (2 * p - 5 * q + 4 * r - b + s * (3 * q - p - 3 * r + b)));
    });
  }

  function put(color, width, opacity, points) {
    const path = points.map(([x, y, p]) => [round(x), round(y), round(clamp(p, 0.03, 1))]);
    const alpha = Math.round(1000 * clamp(opacity, 0.012, 1)) / 1000;
    marks.push(['S', color, round(width), alpha, path]);
  }

  function pass(hex, span, alpha, n, a, variation = 16, grain = 0.28) {
    const fine = grain === 0.1;
    let length = 0;
    for (let i = 2; i < a.length; i += 2) length += Math.hypot(a[i] - a[i - 2], a[i + 1] - a[i - 1]);
    const reach = clamp(0.98 * Math.sqrt(span / (length * n)), fine ? 0.107 : 0.06, 0.31);
    const base = clamp(1.13 * span / (n * reach), 0.54, span * (fine ? 0.39 : 0.56));
    for (let i = 0; i < n; i++) {
      const t = (i % 3 + random()) / 3;
      const half = reach * (0.68 + 0.78 * random());
      const offset = bell() * span * 0.81;
      const slant = bell() * span * grain;
      const width = base * (1.53 - i / n) * (0.68 + random() * 0.7);
      const points = [];
      for (let j = 0; j <= 4; j++) {
        const sign = (j - 2) / 2;
        const u = clamp(t + sign * half, 0.001, 0.999);
        const [x, y] = pathAt(a, u);
        const [ax, ay] = pathAt(a, u - 0.02);
        const [bx, by] = pathAt(a, u + 0.02);
        const norm = Math.hypot(bx - ax, by - ay) || 1;
        const drift = offset + sign * slant + bell() * width * 0.14;
        const h = drift * (0.54 + 0.46 * Math.sin(Math.PI * u));
        let pressure;
        if (j === 0) pressure = 0.15 + random() * 0.39;
        else if (j === 4) pressure = 0.07 + random() * 0.30;
        else pressure = 0.78 + random() * 0.22;
        points.push([x - (by - ay) * h / norm, y + (bx - ax) * h / norm, pressure]);
      }
      put(pigment(hex, variation), width, alpha * strength * (0.64 + random() * 0.61), points);
    }
  }

  function glaze(hex, width, opacity, a) {
    for (let k = 0; k < 10; k++) {
      const points = [];
      for (let i = 0; i < a.length; i += 2) {
        const pressure = i === 0 || i === a.length - 2 ? 0.5 : 1;
        points.push([a[i] + bell() * width * 0.026, a[i + 1] + bell() * width * 0.026, pressure]);
      }
      put(pigment(hex, 5), width * (1 - k * 0.09), opacity * (0.052 + k * 0.029), points);
    }
  }

  const brushes = {
    mass(hex, a, opacity = 1, curve = true) {
      const points = [];
      for (let i = 0; i < a.length; i += 2) points.push([round(a[i]), round(a[i + 1]), 1]);
      marks.push(['F', '#' + hex, opacity, curve, [...points, points[0]]]);
    },
    accent(hex, w, o, ...a) {
      const points = [];
      for (let i = 0; i < a.length; i += 2) {
        const pressure = i === 0 ? 0.42 : i === a.length - 2 ? 0.22 : 1;
        points.push([a[i], a[i + 1], pressure]);
      }
      put('#' + hex, w, o, points);
    },
    dab(hex, w, o, x, y) { put('#' + hex, w, o, [[x, y, 1]]); },
    pass, glaze,
    silk(hex, w, o, n, a, v = 13) { pass(hex, w, o, n, a, v, 0.1); },
    lay(hex, w, o, n, a, v = 16) {
      glaze(hex, w * 1.16, o * 1.06, a);
      pass(hex, w, o * 0.49, n, a, v);
    },
  };
  for (const [name, ...args] of ops) {
    if (!Object.hasOwn(brushes, name)) throw Error('Unknown brush ' + name);
    brushes[name](...args);
  }
  return marks;
}

// Serialize validated passages as a FudeScript program: one draw() per stroke, one
// "// @" line per passage. Values are written with JSON.stringify; no recipe text is
// ever used as code.
export function program(recipe, { through } = {}) {
  const [width, height] = recipe.size;
  const lines = [
    '// Painted from observation, with broken-colour filbert strokes (fudescript-embed, portrait-by-eye).',
    '// The painter chose the shapes, colours, light and stroke paths by looking at the photo.',
    'canvas({width:' + width + ',height:' + height + '});',
    'const S=(color,width,opacity,a)=>draw(stroke({brush:"plain",curve:true,color,width,opacity,points:a}));',
    'const F=(color,opacity,curve,a)=>draw(fill({brush:"plain",color,curve,opacity,points:a}));',
  ];
  const stats = [];
  recipe.passages.slice(0, through ?? recipe.passages.length).forEach(passage => {
    lines.push('', '// @ ' + passage.name);
    const marks = expand({ ...passage });
    stats.push({ name: passage.name, seed: passage.seed, ops: passage.ops.length, strokes: marks.length, marks });
    for (const [symbol, ...args] of marks) lines.push(symbol + '(' + JSON.stringify(args).slice(1, -1) + ');');
  });
  return { code: lines.join('\n') + '\n', stats };
}
