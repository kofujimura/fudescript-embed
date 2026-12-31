#!/usr/bin/env node
// Builds runtime/fude-player.js from runtime/fude-player.src.js and the rasterizer
// extracted from the bundled FudeScript. The FudeScript license is appended.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { painterSource } = require('./fude-lib.cjs');
const dir = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(dir, 'runtime/fude-player.src.js'), 'utf8');
if (!src.includes('/*__PAINTER__*/')) throw new Error('placeholder missing');
const license = fs.readFileSync(path.join(dir, 'vendor/fudescript-0.1.0/LICENSE'), 'utf8');
const out = src.replace('/*__PAINTER__*/', () => painterSource()) + '\n/* FudeScript license:\n' + license.replaceAll('*/', '* /') + '*/\n';
fs.writeFileSync(path.join(dir, 'runtime/fude-player.js'), out);
fs.writeFileSync(path.join(dir, 'examples/fude-player.js'), out);  // copy for the examples
console.log('runtime/fude-player.js', out.length, 'bytes');
