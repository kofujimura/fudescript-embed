// Recipe for the three spheres, written by looking at the picture (numbers chosen by eye).
const circle = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(2 * Math.PI * i / n), cy + r * Math.sin(2 * Math.PI * i / n)]).flat().map(v => Math.round(v));
const arc = (cx, cy, r, a0, a1, n = 7) => Array.from({ length: n }, (_, i) => { const a = (a0 + (a1 - a0) * i / (n - 1)) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }).flat().map(v => Math.round(v));
const ops = {
  sky: [['mass', '8ea6e0', [0, 0, 1000, 0, 1000, 625, 0, 625], 1, false]],
  floor: [['mass', 'a5885f', [0, 620, 1000, 620, 1000, 1000, 0, 1000], 1, false]],
};
for (let y = 30; y < 620; y += 45) {
  const t = y / 620, c = t < 0.4 ? '84a0e4' : t < 0.75 ? '9fb4e0' : 'b8c6dc';
  ops.sky.push(['lay', c, 60, 0.55, 70, [-20, y, 300, y + 8, 650, y - 6, 1020, y + 4]]);
}
for (let y = 640; y < 1000; y += 40) {
  const c = y < 760 ? '9a7d55' : y < 880 ? 'a88a62' : 'b0926a';
  ops.floor.push(['lay', c, 55, 0.6, 60, [-20, y, 350, y + 6, 700, y - 5, 1020, y + 3]]);
}
const mix = (a, b, t) => [0, 2, 4].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const sphere = (cx, cy, r, dark, mid, light, rim) => {
  const o = [['mass', dark, circle(cx, cy, r)]];
  // rings from the rim inward, their centres drifting toward the light (upper left);
  // each ring in six arcs, lighter on the side that faces the light
  for (let k = 0; k < 8; k++) {
    const rr = r * (0.9 - k * 0.11), ox = cx - r * 0.045 * k, oy = cy - r * 0.04 * k;
    for (let q = 0; q < 6; q++) {
      const a0 = q * 60, mid0 = (a0 + 30) * Math.PI / 180;
      const facing = Math.max(0, Math.cos(mid0 - Math.PI * 1.25));   // 1 toward upper left
      const lit = Math.min(1, facing * (0.35 + k * 0.09));
      const c = lit < 0.5 ? mix(dark, mid, lit * 2) : mix(mid, light, (lit - 0.5) * 2);
      o.push(['pass', c, Math.max(6, r * 0.13), 0.7, Math.round(10 + r * 0.06), arc(ox, oy, rr, a0, a0 + 62, 4), 10]);
    }
  }
  o.push(['glaze', rim, r * 0.16, 0.55, arc(cx, cy, r * 0.94, -20, 120)]);
  o.push(['glaze', light, r * 0.3, 0.35, arc(cx - r * 0.33, cy - r * 0.3, r * 0.18, 0, 360, 9)]);
  return o;
};
const recipe = {
  version: 1, size: [1000, 1000],
  passages: [
    { name: '空', seed: 11, strength: 1, ops: ops.sky },
    { name: '床', seed: 12, strength: 1, ops: ops.floor },
    { name: '影', seed: 13, strength: 0.8, ops: [
      ['lay', '5b4a35', 70, 0.6, 80, [180, 760, 330, 790, 500, 780, 600, 770]],
      ['lay', '4f402e', 60, 0.6, 70, [600, 800, 700, 810, 800, 800, 860, 785]],
      ['lay', '4a3c2b', 30, 0.7, 40, [450, 880, 520, 890, 600, 885]]] },
    { name: '赤い球', seed: 21, strength: 1, ops: sphere(330, 580, 200, '3a0d08', '8c2318', 'cc3a2a', '2a0805') },
    { name: '青い球', seed: 22, strength: 1, ops: sphere(680, 660, 150, '061820', '1d5568', '2d7d96', '04121a') },
    { name: '黄色い球', seed: 23, strength: 1, ops: sphere(520, 800, 90, '2a2008', '8a6a1a', 'd9a52e', '1e1604') },
    { name: '光', seed: 31, strength: 1, ops: [
      ['dab', 'fff6ea', 34, 0.8, 272, 505], ['dab', 'ffffff', 16, 1, 272, 505],
      ['dab', 'e8fbff', 26, 0.8, 637, 603], ['dab', 'ffffff', 12, 1, 637, 603],
      ['dab', 'fff3c8', 18, 0.85, 493, 767], ['dab', 'ffffff', 8, 1, 493, 767]] },
  ],
};
process.stdout.write(JSON.stringify(recipe));
