#!/usr/bin/env node
// Render a FudeScript program with the bundled FudeScript 0.1.0.
//   node render.cjs picture.fude.js out.png [--brush name=file ...]
// out may end in .png or .ppm. Prints the size and the number of marks.
'use strict';
const fs = require('node:fs');
const { plain } = require('./fude-lib.cjs');
const { encodePng } = require('./png.cjs');
const a = process.argv.slice(2);
const [input, output] = a.filter((x, i) => !x.startsWith('--') && a[i - 1] !== '--brush');
if (!input || !output) { console.error('usage: render.cjs picture.fude.js out.png [--brush name=file]'); process.exit(2); }
const F = plain();
a.forEach((x, i) => { if (x === '--brush') { const [n, f] = a[i + 1].split('='); F.brush(n, fs.readFileSync(f, 'utf8')); } });
const t = Date.now();
const p = F.render(fs.readFileSync(input, 'utf8'));
const [w, h] = p.size;
if (output.endsWith('.ppm')) fs.writeFileSync(output, Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), Buffer.from(p.rgb)]));
else fs.writeFileSync(output, encodePng(p.rgb, p.size));
console.log(JSON.stringify({ size: p.size, marks: p.count, seconds: (Date.now() - t) / 1000 }));
