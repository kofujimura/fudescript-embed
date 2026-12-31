// Drives the <fude-painting> element's playback logic in Node with a stub DOM, and checks
// that the canvas ends exactly at the standard render after playing, seeking back and
// forth, stepping and starting partway.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), zlib = require('node:zlib'), path = require('node:path');
const stub = () => new Proxy(function () {}, {
  get: (t, k) => k === 'style' ? {} : k === 'hasAttribute' ? () => false : k === 'textContent' ? '' : stub(),
  set: () => true, apply: () => stub(),
});
let Element;
global.HTMLElement = class { getAttribute(k) { return this._attrs?.[k] ?? null; } hasAttribute(k) { return k in (this._attrs || {}); } addEventListener() {} closest() { return null; } };
global.customElements = { get: () => undefined, define: (n, c) => { Element = c; } };
global.matchMedia = () => ({ matches: false });
global.requestAnimationFrame = () => 0; global.cancelAnimationFrame = () => {};
global.document = { documentElement: { lang: 'ja' }, addEventListener() {}, querySelectorAll: () => [], readyState: 'complete' };
delete require.cache[require.resolve('../runtime/fude-player.js')];
const R = require('../runtime/fude-player.js');
const { plain } = require('../scripts/fude-lib.cjs');

function check(gz, source, startAttr) {
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(gz)));
  const film = R.decodeFude(data);
  const el = new Element();
  el._attrs = startAttr ? { start: startAttr } : {};
  Object.assign(el, { _film: film, _ctx: stub(), _frame: { data: new Uint8ClampedArray(4 * film.size[0] * film.size[1]) },
    _painter: R.makeFudePainter(...film.size), _pen: stub(), _hud: stub(), _root: stub() });
  Object.defineProperty(el, '_text', { value: { stroke: (a, b) => a + '/' + b, done: 'done' } });
  el._time = R.timeline(film, 20000);
  el._done = 0; el._pending = null; el._pos = 0;
  el._painter.reset();
  const s = el._startIndex(startAttr);
  el._startMs = el._time.start[s];
  el._show(el._startMs, true);
  el._startSnap = { ms: el._startMs, done: el._done, data: el._painter.snapshot() };
  const T = el._time.total;
  // play in uneven frames, seek back, step, then finish
  for (let ms = el._startMs; ms < T * 0.6; ms += 13 + (ms % 7)) el._show(ms);
  el._show(T * 0.2); el._show(T * 0.45); el._show(el._startMs * 0.5);
  el._step(1); el._step(1); el._step(-1);
  for (let ms = el._pos; ms <= T + 50; ms += 41) el._show(ms);
  el._show(T);
  const ref = plain().render(fs.readFileSync(source, 'utf8'));
  let differ = 0;
  for (let i = 0; i < ref.rgb.length; i++) if (Math.round(el._painter.rgb[i] * 255) !== ref.rgb[i]) differ++;
  assert.equal(differ, 0, path.basename(gz) + ': canvas differs from the standard render');
  assert.equal(el._done, film.groups.length);
  console.log('ok', path.basename(gz), 'start', startAttr || '-', 'strokes', film.groups.length, 'start index', s, 'total ms', Math.round(T));
}

const dir = process.argv[2] || path.join(__dirname, '..', 'examples');
check(dir + '/portrait.fude.json.gz', dir + '/portrait.fude.js', '40%');
check(dir + '/astro-vermeer.fude.json.gz', dir + '/astro-vermeer.fude.js', 'passage:形');
check(dir + '/scene-gogh.fude.json.gz', dir + '/scene-gogh.fude.js', '1200');
