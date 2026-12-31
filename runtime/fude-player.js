/*! fude-player.js — the <fude-painting> element of fudescript-embed.
 * Replays a FudeScript painting stroke by stroke with a brush cursor.
 * Contains the plain-mark rasterizer of FudeScript 0.1.0, (c) 2026 Ko Fujimura, MIT License
 * (https://github.com/kofujimura/fudescript). The brush cursor follows the design of the
 * study after Vermeer on https://fudescript.agentsdraw.com/.
 */
(function () {
'use strict';

// FudeScript 0.1.0, (c) 2026 Ko Fujimura, MIT License. Plain strokes and fills,
// extracted from fude.js with a canvas size and dirty rectangle tracking.
function makeFudePainter(W, H) {
  const MAX_PIXELS = 1000000, CANVAS_SIDE = [100, 2000];
  const rgb = new Float32Array(W * H * 3);
  let left = W, topY = H, right = -1, lower = -1;
  var clamp = (v, min = 0, max = 1) => v < min ? min : v > max ? max : v;
  
  function flatten(points, width, curve = true) {
    const pts = points.map(([x, y, p]) => ({ x, y, p }));
    const first = pts[0];
    const last = pts[pts.length - 1];
    const closed = pts.length > 3 && first.x === last.x && first.y === last.y;
    const at2 = (i2) => closed ? pts[(i2 + pts.length - 1) % (pts.length - 1)] : pts[clamp(i2, 0, pts.length - 1)];
    const gap = (a, b) => Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y));
    const step = clamp(width * 0.1, 2, 10);
    const out = [{ ...first, s: 0 }];
    for (let i2 = 0; i2 < pts.length - 1; i2++) {
      const [p0, p1, p2, p3] = [at2(i2 - 1), pts[i2], pts[i2 + 1], at2(i2 + 2)];
      const [d1, d2, d3] = [gap(p0, p1), gap(p1, p2), gap(p2, p3)];
      if (d2 === 0) continue;
      const handle = (near, far, outer, d, axis) => d === 0 ? near[axis] : (d * d * far[axis] - d2 * d2 * outer[axis] + (2 * d * d + 3 * d * d2 + d2 * d2) * near[axis]) / (3 * d * (d + d2));
      const [ax, ay] = [handle(p1, p2, p0, d1, "x"), handle(p1, p2, p0, d1, "y")];
      const [bx, by] = [handle(p2, p1, p3, d3, "x"), handle(p2, p1, p3, d3, "y")];
      const straight = (a, b, t) => a + (b - a) * t;
      const count = Math.max(1, Math.ceil(d2 * d2 / step));
      for (let k = 1; k <= count; k++) {
        const t = k / count;
        const q = 1 - t;
        const [w0, w1, w2, w3] = [q * q * q, 3 * q * q * t, 3 * q * t * t, t * t * t];
        const x = curve ? w0 * p1.x + w1 * ax + w2 * bx + w3 * p2.x : straight(p1.x, p2.x, t);
        const y = curve ? w0 * p1.y + w1 * ay + w2 * by + w3 * p2.y : straight(p1.y, p2.y, t);
        const prev = out[out.length - 1];
        out.push({ x, y, p: p1.p + (p2.p - p1.p) * t, s: prev.s + Math.hypot(x - prev.x, y - prev.y) });
      }
    }
    return out;
  }
  
  var rgbOf = (color) => [1, 3, 5].map((i2) => parseInt(color.slice(i2, i2 + 2), 16) / 255);
  
  function pressureField(samples, x0, y0, x1, y1) {
    const flat = samples[0].p;
    if (samples.every((s) => s.p === flat)) return () => flat;
    const cell = 20;
    const columns = Math.ceil((x1 - x0) / cell) + 2;
    const rows = Math.ceil((y1 - y0) / cell) + 2;
    const total = samples[samples.length - 1].s;
    const picked = samples.filter((s, i2) => i2 === 0 || Math.floor(s.s / total * 200) !== Math.floor(samples[i2 - 1].s / total * 200));
    const grid = new Float32Array(columns * rows);
    for (let j = 0; j < rows; j++) {
      for (let i2 = 0; i2 < columns; i2++) {
        let sum = 0;
        let weight = 0;
        for (const s of picked) {
          const w = 1 / ((s.x - x0 - i2 * cell) ** 2 + (s.y - y0 - j * cell) ** 2 + 25);
          sum += w * s.p;
          weight += w;
        }
        grid[j * columns + i2] = sum / weight;
      }
    }
    return (x, y) => {
      const gx = (x - x0) / cell;
      const gy = (y - y0) / cell;
      const i2 = Math.floor(gx);
      const j = Math.floor(gy);
      const o = j * columns + i2;
      const top = grid[o] + (grid[o + 1] - grid[o]) * (gx - i2);
      const bottom = grid[o + columns] + (grid[o + columns + 1] - grid[o + columns]) * (gx - i2);
      return top + (bottom - top) * (gy - j);
    };
  }
  
  var COVER = new Float32Array(MAX_PIXELS);
  var FROM = new Int32Array(CANVAS_SIDE[1]);
  var TO = new Int32Array(CANVAS_SIDE[1]);
  function coverLine({ points, width, curve }) {
    const samples = flatten(points, width, curve);
    let [top, bottom] = [H, -1];
    const segments = [];
    for (let i2 = 0; i2 < Math.max(1, samples.length - 1); i2++) {
      const a = samples[i2];
      const b = samples[i2 + 1] ?? a;
      const most = Math.max(a.p, b.p);
      if (most <= 0) continue;
      const r = width / 2 * most + 0.5;
      const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - r));
      const x1 = Math.min(W - 1, Math.floor(Math.max(a.x, b.x) + r));
      const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - r));
      const y1 = Math.min(H - 1, Math.floor(Math.max(a.y, b.y) + r));
      if (x0 > x1 || y0 > y1) continue;
      for (; top > y0; ) [FROM[--top], TO[top]] = [W, -1];
      if (bottom < top) bottom = top - 1;
      for (; bottom < y1; ) [FROM[++bottom], TO[bottom]] = [W, -1];
      for (let y = y0; y <= y1; y++) {
        if (x0 < FROM[y]) FROM[y] = x0;
        if (x1 > TO[y]) TO[y] = x1;
      }
      segments.push([a, b, x0, x1, y0, y1]);
    }
    for (let y = top; y <= bottom; y++) if (FROM[y] <= TO[y]) COVER.fill(0, y * W + FROM[y], y * W + TO[y] + 1);
    for (const [a, b, x0, x1, y0, y1] of segments) {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const square = dx * dx + dy * dy;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0, o = y * W + x0; x <= x1; x++, o++) {
          const px = x + 0.5 - a.x;
          const py = y + 0.5 - a.y;
          const t = square ? clamp((px * dx + py * dy) / square) : 0;
          const r = width / 2 * (a.p + (b.p - a.p) * t);
          const depth = r - Math.sqrt((px - dx * t) ** 2 + (py - dy * t) ** 2);
          const cover = clamp(depth + 0.5) * Math.min(1, r * 2);
          if (cover > COVER[o]) COVER[o] = cover;
        }
      }
    }
    return [top, bottom];
  }
  function coverArea({ points, curve }) {
    const first = points[0];
    const last = points[points.length - 1];
    const samples = flatten(first[0] === last[0] && first[1] === last[1] ? points : [...points, first], 40, curve);
    const xs = samples.map((s) => s.x);
    const ys = samples.map((s) => s.y);
    const least = (v) => v.reduce((a, b) => Math.min(a, b));
    const most = (v) => v.reduce((a, b) => Math.max(a, b));
    const [x0, x1] = [Math.max(0, Math.floor(least(xs))), Math.min(W - 1, Math.floor(most(xs)))];
    const [y0, y1] = [Math.max(0, Math.floor(least(ys))), Math.min(H - 1, Math.floor(most(ys)))];
    if (x0 > x1 || y0 > y1) return [H, -1];
    const PARTS = 4;
    const rows = Array.from({ length: (y1 - y0 + 1) * PARTS }, () => []);
    for (let i2 = 1; i2 < samples.length; i2++) {
      const [a, b] = [samples[i2 - 1], samples[i2]];
      if (a.y === b.y) continue;
      const [up, down] = a.y < b.y ? [a, b] : [b, a];
      const from = Math.max(0, Math.ceil((up.y - y0) * PARTS - 0.5));
      const to = Math.min(rows.length - 1, Math.ceil((down.y - y0) * PARTS - 0.5) - 1);
      for (let row = from; row <= to; row++) {
        const t = (y0 + (row + 0.5) / PARTS - up.y) / (down.y - up.y);
        rows[row].push({ x: up.x + (down.x - up.x) * t, turn: a.y < b.y ? 1 : -1 });
      }
    }
    const pressure = pressureField(samples, x0, y0, x1, y1);
    for (let y = y0; y <= y1; y++) {
      const line = y * W;
      FROM[y] = x0;
      TO[y] = x1;
      COVER.fill(0, line + x0, line + x1 + 1);
      for (let part = 0; part < PARTS; part++) {
        const crossings = rows[(y - y0) * PARTS + part].sort((a, b) => a.x - b.x);
        let winding = 0;
        crossings.forEach(({ x, turn }, i2) => {
          winding += turn;
          if (winding === 0 || i2 + 1 === crossings.length) return;
          const left = clamp(x, x0, x1 + 1);
          const right = clamp(crossings[i2 + 1].x, x0, x1 + 1);
          if (left >= right) return;
          const [l, r] = [Math.floor(left), Math.min(x1, Math.floor(right))];
          if (l === r) COVER[line + l] += (right - left) / PARTS;
          else {
            COVER[line + l] += (l + 1 - left) / PARTS;
            for (let c = l + 1; c < r; c++) COVER[line + c] += 1 / PARTS;
            COVER[line + r] += Math.min(1, right - r) / PARTS;
          }
        });
      }
      for (let x = x0; x <= x1; x++) if (COVER[line + x] > 0) COVER[line + x] = Math.min(1, COVER[line + x]) * pressure(x, y);
    }
    return [y0, y1];
  }
  
  function drawPlain(rgb, stroke) {
    const [top, bottom] = stroke.fill === void 0 ? coverLine(stroke) : coverArea(stroke);
    const color = rgbOf(stroke.color); topY = Math.min(topY, top); lower = Math.max(lower, bottom);
    const opacity = stroke.opacity ?? 1;
    for (let y = top; y <= bottom; y++) {
      left = Math.min(left, FROM[y]); right = Math.max(right, TO[y]); for (let x = FROM[y], o = y * W + x; x <= TO[y]; x++, o++) {
        const alpha = COVER[o] * opacity;
        if (alpha > 0) for (let c = 0; c < 3; c++) rgb[o * 3 + c] += (color[c] - rgb[o * 3 + c]) * alpha;
      }
    }
  }
  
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
}

// ---- Data ---------------------------------------------------------------

function decodeFude(data) {
  if (data.format !== 'fude-embed/1') throw new Error('not fude-embed data');
  const marks = data.marks.map(([c, w, o, cv, f, d]) => {
    const points = [];
    for (let i = 0, x = 0, y = 0, p = 0; i < d.length; i += 3) {
      x += d[i]; y += d[i + 1]; p += d[i + 2];
      points.push([x / 100, y / 100, p / 1000]);
    }
    const m = { color: data.colors[c], width: w / 100, points };
    if (o >= 0) m.opacity = o / 1000;
    if (cv !== 2) m.curve = cv === 1;
    if (f >= 0) m.fill = f / 1000;
    return m;
  });
  const [W, H] = data.size;
  const arc = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
  const groups = data.groups.map(([first, count], index) => {
    const own = marks.slice(first, first + count);
    let path = null, best = -1, x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (const m of own) {
      const r = (m.fill === undefined ? m.width / 2 : 0) + 2;
      for (const [x, y] of m.points) { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); }
      if (m.fill === undefined) { const s = arc(m.points); if (s > best) { best = s; path = m.points; } }
    }
    if (!path) { const f = own[0].points; path = [...f, f[0]]; best = arc(path); }
    const box = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0)), Math.min(W - 1, Math.ceil(x1)), Math.min(H - 1, Math.ceil(y1))];
    return { index, first, count, path, length: best, box };
  });
  const passages = data.passages.map((p, i) => ({ ...p, end: data.passages[i + 1]?.start ?? groups.length }));
  groups.forEach(g => { g.passage = passages.findLastIndex(p => p.start <= g.index); });
  return { size: data.size, marks, groups, passages };
}

// Times in ms for every stroke. Passages with ms keep them; the rest share the time
// by stroke length. duration (ms) rescales everything; 0 or undefined keeps the natural time.
function timeline(film, duration) {
  const weight = g => 0.6 + Math.min(3, g.length / 220);
  const natural = new Float64Array(film.groups.length);
  for (const p of film.passages) {
    const gs = film.groups.slice(p.start, p.end);
    const total = gs.reduce((t, g) => t + weight(g), 0);
    gs.forEach(g => { natural[g.index] = p.ms !== undefined ? (total ? p.ms * weight(g) / total : 0) : 80 * weight(g); });
  }
  let sum = natural.reduce((a, b) => a + b, 0);
  const allTimed = film.passages.every(p => p.ms !== undefined);
  const target = duration > 0 ? duration : allTimed ? sum : Math.max(8000, Math.min(30000, sum));
  const k = sum ? target / sum : 0;
  const start = new Float64Array(film.groups.length + 1);
  for (let i = 0; i < natural.length; i++) start[i + 1] = start[i] + natural[i] * k;
  return { start, total: start[natural.length] };
}

// A mark cut at fraction u of its length (for the stroke being painted).
function partial(m, u) {
  if (u >= 1) return m;
  if (m.fill !== undefined || m.points.length < 2) return { ...m, opacity: (m.opacity ?? 1) * u };
  const pts = m.points, s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const goal = s[s.length - 1] * u;
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (s[i] <= goal) { out.push(pts[i]); continue; }
    const t = (goal - s[i - 1]) / Math.max(1e-9, s[i] - s[i - 1]);
    out.push(pts[i - 1].map((v, k) => v + (pts[i][k] - v) * t));
    break;
  }
  return out.length < 2 ? null : { ...m, points: out };
}

function pointAt(path, u) {
  if (path.length === 1) return path[0];
  const s = [0];
  for (let i = 1; i < path.length; i++) s.push(s[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const goal = s[s.length - 1] * Math.max(0, Math.min(1, u));
  let i = 1; while (i < path.length - 1 && s[i] < goal) i++;
  const t = (goal - s[i - 1]) / Math.max(1e-9, s[i] - s[i - 1]);
  return path[i - 1].map((v, k) => v + (path[i][k] - v) * Math.max(0, Math.min(1, t)));
}

// ---- Element ------------------------------------------------------------

const PEN = `<svg viewBox="0 0 46 396" class="pen" aria-hidden="true" hidden>
<defs>
<linearGradient id="shaft"><stop stop-color="#1c110d"/><stop offset=".14" stop-color="#713626"/><stop offset=".26" stop-color="#ab5942"/><stop offset=".37" stop-color="#7e3929"/><stop offset=".71" stop-color="#4b2119"/><stop offset="1" stop-color="#1a0f0d"/></linearGradient>
<linearGradient id="brass"><stop stop-color="#50311b"/><stop offset=".1" stop-color="#cd9650"/><stop offset=".26" stop-color="#fff1ca"/><stop offset=".46" stop-color="#c79559"/><stop offset=".75" stop-color="#784822"/><stop offset=".95" stop-color="#e0b579"/><stop offset="1" stop-color="#604422"/></linearGradient>
<linearGradient id="bristles" x2="0" y2="1"><stop stop-color="#35241a"/><stop offset=".35" stop-color="#b79566"/><stop offset=".65" class="wet" stop-color="#774323"/><stop offset="1" class="tip" stop-color="white"/></linearGradient>
</defs>
<path fill="url(#shaft)" d="M7 268 Q7 177 16 16 Q17 2 23 2 Q30 2 30 19 Q40 185 39 268Z"/>
<path fill="#141515" d="M7 255h32v25H7z"/><path stroke="#d4ae70" stroke-width="2" d="M7 259h32M7 265h32"/>
<path fill="url(#bristles)" d="M5 331Q-1 355 23 396Q43 369 41 331Z"/>
<g fill="none" stroke="#2b1b10" opacity=".38"><path d="M8 327Q6 359 21 390M13 331Q10 358 21 384M39 328Q39 359 26 382M25 327L24 373M29 330L27 364"/></g>
<path d="M6 273H40L42 335H4Z" fill="url(#brass)"/>
<path d="M6 276H40M6 285H40M6 291H40M4 329H42M4 334h38" stroke="#4a2e18" stroke-width="2" opacity=".8"/>
</svg>`;

const CSS = `
:host { display: block; position: relative; max-width: 100%; }
.stage { position: relative; overflow: hidden; line-height: 0; }
canvas, img.poster { width: 100%; height: auto; display: block; }
img.poster { position: absolute; inset: 0; }
.pen { position: absolute; left: 0; top: 0; width: var(--fude-pen-size, 4.6%); height: auto; transform-origin: 50% 100%; pointer-events: none; will-change: transform, left, top, opacity; filter: drop-shadow(2px 4px 4px rgba(0,0,0,.35)); }
.hud { position: absolute; right: 8px; bottom: 8px; font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: #fff; background: rgba(0,0,0,.45); padding: 2px 8px; border-radius: 10px; pointer-events: none; white-space: nowrap; line-height: 1.6; }
.hud[hidden] { display: none; }
.controls { display: flex; align-items: center; gap: 8px; padding: 6px 2px; font: 12px/1 system-ui, sans-serif; color: inherit; }
.controls[hidden] { display: none; }
.controls button { font: inherit; background: none; border: 1px solid currentColor; border-radius: 4px; color: inherit; padding: 3px 7px; cursor: pointer; min-width: 30px; }
.controls input { flex: 1; min-width: 60px; accent-color: currentColor; }
.time { font-variant-numeric: tabular-nums; }
`;

const TEXT = {
  ja: { stroke: (i, n) => `筆 ${i} / ${n}`, play: '再生', pause: '一時停止', replay: 'もう一度', done: '完成', seek: '描画の進行' },
  en: { stroke: (i, n) => `Stroke ${i} / ${n}`, play: 'Play', pause: 'Pause', replay: 'Replay', done: 'Done', seek: 'Painting timeline' },
};
const fmt = ms => Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
const nf = n => n.toLocaleString('en-US');

async function fetchFilm(src) {
  const res = await fetch(src);
  if (!res.ok) throw new Error(res.status + ' ' + src);
  const buf = new Uint8Array(await res.arrayBuffer());
  let text;
  if (buf[0] === 0x1f && buf[1] === 0x8b) text = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  else text = new TextDecoder().decode(buf);
  return decodeFude(JSON.parse(text));
}

if (typeof HTMLElement !== 'undefined' && typeof customElements !== 'undefined' && !customElements.get('fude-painting')) {
  class FudePainting extends HTMLElement {
    connectedCallback() {
      if (this._root) return;
      const root = this._root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${CSS}</style><div class="stage"><canvas></canvas>${PEN}<div class="hud" hidden aria-hidden="true"></div></div>
<div class="controls" hidden><button class="play" type="button"></button><span class="time now">0:00</span><input class="seek" type="range" min="0" max="1000" value="0" step="1"><span class="time total">0:00</span><button class="speed" type="button">1×</button></div>`;
      const poster = this.getAttribute('poster');
      if (poster) {
        const img = document.createElement('img'); img.className = 'poster'; img.src = poster; img.alt = '';
        root.querySelector('.stage').append(img); this._poster = img;
      }
      this._load().catch(e => {
        const note = document.createElement('pre'); note.textContent = 'fude-painting: ' + e.message; note.style.cssText = 'font:12px monospace;color:#a00;white-space:pre-wrap';
        root.append(note);
      });
    }
    disconnectedCallback() { this._setPlaying(false); this._io?.disconnect(); }

    get _text() {
      const lang = (this.getAttribute('lang') || this.closest('[lang]')?.getAttribute('lang') || document.documentElement.lang || navigator.language || 'en').slice(0, 2);
      return TEXT[lang] || TEXT.en;
    }

    async _load() {
      const film = this._film = await fetchFilm(this.getAttribute('src'));
      const root = this._root, [W, H] = film.size;
      const canvas = this._canvas = root.querySelector('canvas');
      canvas.width = W; canvas.height = H;
      const alt = this.getAttribute('alt'); if (alt) { canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', alt); }
      this._ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      this._frame = this._ctx.createImageData(W, H);
      this._painter = makeFudePainter(W, H);
      this._pen = root.querySelector('.pen');
      this._hud = root.querySelector('.hud');
      const dur = this.getAttribute('duration');
      const ms = dur ? (/ms$/.test(dur) ? parseFloat(dur) : parseFloat(dur) * 1000) : 0;
      this._time = timeline(film, ms);
      this._speeds = [1, 2, 4, 0.5];
      this._rate = 0;
      this._done = 0; this._pending = null; this._pos = 0; this._smooth = null;
      this._painter.reset();
      this._origin = null;
      // Where to start drawing
      const s = this._startIndex(this.getAttribute('start'));
      this._startMs = this._time.start[s];
      this._show(this._startMs, true);
      this._startSnap = { ms: this._startMs, done: this._done, data: this._painter.snapshot() };
      this._poster?.remove();
      this._setupHud();
      this._setupControls();
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce) { this._show(this._time.total, true); return; }
      if (this.getAttribute('autoplay') === 'false') return;
      this._io = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting) && !this._started) { this._started = true; this._begin(); }
      }, { threshold: 0.3 });
      this._io.observe(this);
      document.addEventListener('visibilitychange', () => { if (document.hidden && this._playing) this._setPlaying(false); });
    }

    _startIndex(v) {
      const n = this._film.groups.length;
      if (!v) return 0;
      v = v.trim();
      if (v.startsWith('passage:')) {
        const name = v.slice(8).trim();
        const p = this._film.passages.find(p => p.name === name);
        return p ? p.start : 0;
      }
      if (v.endsWith('%')) return Math.max(0, Math.min(n - 1, Math.floor(n * parseFloat(v) / 100)));
      const k = parseInt(v, 10);
      return Number.isFinite(k) ? Math.max(0, Math.min(n - 1, k - 1)) : 0;
    }

    _begin() {
      if (this.getAttribute('start-mode') === 'fast' && this._startMs > 0) {
        this._restoreOrigin();
        this._fast = { from: 0, to: this._startMs, ms: 1500 };
      }
      this._setPlaying(true);
    }

    _restoreOrigin() {
      this._painter.reset(); this._done = 0; this._pending = null; this._pos = 0;
    }

    // Paint the picture as it stands at time ms.
    _show(ms, quiet) {
      const film = this._film, T = this._time.start, P = this._painter;
      ms = Math.max(0, Math.min(this._time.total, ms));
      if (this._pending) { P.pasteBox(this._pending.box, this._pending.data); this._pending = null; }
      if (ms < this._pos) {
        if (this._startSnap && ms >= this._startSnap.ms) { P.restore(this._startSnap.data); this._done = this._startSnap.done; }
        else this._restoreOrigin();
      }
      // Strokes finished by now
      let g = this._done;
      while (g < film.groups.length && T[g + 1] <= ms) {
        const gr = film.groups[g];
        for (let i = gr.first; i < gr.first + gr.count; i++) P.paint(film.marks[i]);
        g++;
      }
      this._done = g;
      // The stroke in progress
      let active = null, u = 0;
      if (g < film.groups.length && ms > T[g]) {
        active = film.groups[g];
        u = (ms - T[g]) / Math.max(1e-6, T[g + 1] - T[g]);
        this._pending = { box: active.box, data: P.copyBox(active.box) };
        const e = Math.min(1, u / 0.85);
        for (let i = active.first; i < active.first + active.count; i++) { const m = partial(film.marks[i], e); if (m) P.paint(m); }
      }
      P.flush(this._ctx, this._frame);
      this._pos = ms;
      this._cursor(active ?? film.groups[Math.min(g, film.groups.length - 1)], u, ms, quiet || !active);
      this._updateHud(g, ms);
      this._updateControls(ms);
    }

    _cursor(gr, u, ms, hide) {
      const pen = this._pen, film = this._film;
      if (hide || this.getAttribute('cursor') === 'none' || ms >= this._time.total) { pen.setAttribute('hidden', ''); this._smooth = null; return; }
      const T = this._time.start, span = T[gr.index + 1] - T[gr.index];
      const e = Math.min(1, u / 0.85);
      let [x, y, p = 1] = pointAt(gr.path, e);
      // Slow strokes are followed exactly; fast ones are followed with some lag.
      if (span < 70 || this._fast) {
        if (!this._smooth) this._smooth = [x, y];
        const k = 0.3; this._smooth = [this._smooth[0] + (x - this._smooth[0]) * k, this._smooth[1] + (y - this._smooth[1]) * k];
        [x, y] = this._smooth; p = 0.8;
      } else this._smooth = [x, y];
      const lift = span >= 70 && u > 0.85 ? (u - 0.85) / 0.15 : 0;
      const [W, H] = film.size;
      pen.removeAttribute('hidden');
      pen.querySelector('.tip').setAttribute('stop-color', film.marks[gr.first].color);
      pen.querySelector('.wet').setAttribute('stop-color', film.marks[gr.first].color);
      pen.style.left = (x / W * 100) + '%';
      pen.style.top = ((y - lift * 6) / H * 100) + '%';
      const angle = 38 + 6 * Math.sin(ms / 600) + 6 * (1 - p) - 5 * lift;
      pen.style.transform = `translate(-50%, -100%) rotate(${angle}deg) scale(${0.92 + 0.08 * p})`;
      pen.style.opacity = String(1 - 0.6 * lift);
    }

    _setupHud() {
      const v = this.getAttribute('hud');
      if (v === null || v === 'false' || v === 'none') return;
      this._hudParts = (v === '' || v === 'true' ? 'stroke passage percent' : v).split(/[\s,]+/);
      this._hud.removeAttribute('hidden');
      this._updateHud(this._done, this._pos);
    }

    _updateHud(g, ms) {
      if (!this._hudParts || this._hud.hasAttribute('hidden')) return;
      const film = this._film, n = film.groups.length, t = this._text;
      const end = ms >= this._time.total;
      const shown = Math.min(n, end ? n : g + 1);
      const parts = [];
      for (const k of this._hudParts) {
        if (k === 'stroke') parts.push(t.stroke(nf(shown), nf(n)));
        if (k === 'passage') { const p = film.passages[film.groups[Math.min(g, n - 1)].passage]; if (end) parts.push(t.done); else if (p?.name) parts.push(p.name); }
        if (k === 'percent') parts.push(Math.floor(100 * (end ? 1 : ms / this._time.total)) + '%');
      }
      this._hud.textContent = parts.join(' · ');
    }

    _setupControls() {
      const c = this._root.querySelector('.controls'), t = this._text;
      this._seek = c.querySelector('.seek');
      this._seek.setAttribute('aria-label', t.seek);
      c.querySelector('.total').textContent = fmt(this._time.total);
      if (!this.hasAttribute('controls')) return;
      c.removeAttribute('hidden');
      this._playBtn = c.querySelector('.play');
      this._playBtn.onclick = () => this._setPlaying(!this._playing);
      this._canvas.onclick = () => this._setPlaying(!this._playing);
      c.querySelector('.speed').onclick = e => { this._rate = (this._rate + 1) % this._speeds.length; e.currentTarget.textContent = this._speeds[this._rate] + '×'; };
      this._seek.oninput = () => { this._setPlaying(false); this._fast = null; this._show(this._seek.value / 1000 * this._time.total, true); };
      this.tabIndex = this.tabIndex < 0 ? 0 : this.tabIndex;
      this.addEventListener('keydown', e => {
        if (e.key === ' ') { e.preventDefault(); this._setPlaying(!this._playing); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); this._step(e.key === 'ArrowRight' ? 1 : -1); }
      });
      this._updateControls(this._pos);
    }

    _step(dir) {
      this._setPlaying(false); this._fast = null;
      const T = this._time.start, n = this._film.groups.length;
      let g = this._done + (dir > 0 ? 1 : -1);
      g = Math.max(0, Math.min(n, g));
      this._show(T[g], true);
    }

    _updateControls(ms) {
      if (!this._seek) return;
      this._seek.value = Math.round(ms / this._time.total * 1000) || 0;
      const now = this._root.querySelector('.now'); if (now) now.textContent = fmt(ms);
      if (this._playBtn) this._playBtn.textContent = this._playing ? '❚❚' : ms >= this._time.total ? '↺' : '▶';
      if (this._playBtn) this._playBtn.setAttribute('aria-label', this._playing ? this._text.pause : ms >= this._time.total ? this._text.replay : this._text.play);
    }

    _setPlaying(on) {
      cancelAnimationFrame(this._raf);
      this._playing = on; this._last = 0;
      if (on && this._pos >= this._time.total) { this._show(0, true); }
      if (on) this._raf = requestAnimationFrame(now => this._tick(now));
      else if (this._film) this._updateControls(this._pos);
    }

    _tick(now) {
      if (!this._playing) return;
      const dt = this._last ? Math.min(100, now - this._last) : 0; this._last = now;
      if (this._fast) {
        const f = this._fast; f.t = (f.t || 0) + dt;
        const ms = f.from + (f.to - f.from) * Math.min(1, f.t / f.ms);
        if (f.t >= f.ms) this._fast = null;
        this._show(ms);
      } else this._show(this._pos + dt * this._speeds[this._rate]);
      if (this._pos >= this._time.total) {
        this._setPlaying(false);
        if (this.hasAttribute('loop')) setTimeout(() => { if (this.isConnected) { this._show(0, true); this._setPlaying(true); } }, 2500);
      } else this._raf = requestAnimationFrame(n => this._tick(n));
    }
  }
  customElements.define('fude-painting', FudePainting);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { makeFudePainter, decodeFude, timeline, partial, fetchFilm };
})();

/* FudeScript license:
MIT License

Copyright (c) 2026 Ko Fujimura

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
