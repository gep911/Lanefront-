// Lanefront "next" renderer: the painted sheets everything that grows is cut from (foliage.js). Two 1024 px pictures, painted here on a
// canvas when the view starts: LEAF (sprays of leaves, needles, blossom, bare twigs, ferns, bark) and FLOOR (grass, flowers, fallen
// leaves, moss, mushrooms). On the graphics levels from 2 up, scanned leaves, twigs and bark then take the painted ones' places
// (leafScans: assets/next/leaves.json, made by tools/bake-leaves.py); the painted sheet stands in until they are there, and stays below.
//
// How a spray is painted: from the back to the front, dark and cool at the stem, warm and light at the tips, each leaf with a lit half,
// a rib and a shadow on the leaves under it. What takes a tree's own colours (broad leaves, grass, bark) is painted in pale tones that
// the model's vertex colours multiply; needles, snow and litter are painted in the colours they have.
import * as THREE from 'three/webgpu';
import { rng } from './kit.js';

export const SHEET = 1024;
// where everything lies: x, y, width, height in pixels. A spray's stem is at the bottom middle of its box, its tips at the top.
// Everything is painted in a bigger box (SIZE: 256 x 256 if it says nothing) and set into its place a little smaller
export const LEAF = {
  broad0: [0, 0, 204, 204], broad1: [205, 0, 204, 204], broad2: [410, 0, 204, 204], oak0: [615, 0, 204, 204], oak1: [820, 0, 204, 204],
  elf0: [0, 205, 204, 204], elf1: [205, 205, 204, 204], elf2: [410, 205, 204, 204], rust0: [615, 205, 204, 204], bloss: [820, 205, 204, 204],
  fir0: [0, 410, 204, 204], fir1: [205, 410, 204, 204], snow0: [410, 410, 204, 204], snow1: [615, 410, 204, 204], firS: [820, 410, 204, 204],
  will0: [0, 615, 102, 204], will1: [102, 615, 102, 204], fern0: [204, 615, 102, 204], needle: [306, 615, 102, 204], twig0: [410, 615, 204, 204], twigS: [615, 615, 204, 204], rust1: [820, 615, 204, 204],
  bark0: [0, 820, 128, 204], bark1: [128, 820, 128, 204], birch: [256, 820, 128, 204], core: [384, 820, 128, 102], coreN: [384, 922, 128, 102], moss: [512, 820, 102, 102], rings: [512, 922, 102, 102], tuft: [614, 820, 204, 102], snow: [614, 922, 102, 102], berry0: [820, 820, 204, 204]
};
export const SIZE = { will0: [128, 256], will1: [128, 256], fern0: [128, 256], needle: [128, 256], bark0: [128, 256], bark1: [128, 256], birch: [128, 256], core: [128, 128], coreN: [128, 128], moss: [128, 128], rings: [128, 128], tuft: [256, 128], snow: [128, 128] };
export const FLOOR = {
  grass0: [0, 0, 256, 256], grass1: [256, 0, 256, 256], dry0: [512, 0, 256, 256], herb: [768, 0, 256, 256],
  litter0: [0, 256, 256, 256], litter1: [256, 256, 256, 256], needles: [512, 256, 256, 256], moss: [768, 256, 256, 256],
  flowerW: [0, 512, 256, 256], flowerY: [256, 512, 256, 256], flowerV: [512, 512, 256, 256], shroom: [768, 512, 256, 256],
  snowtuft: [0, 768, 256, 256], thorn: [256, 768, 256, 256], clover: [512, 768, 256, 256], petals: [768, 768, 256, 256]
};

const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, k) => [clamp(a[0] * k, 0, 255), clamp(a[1] * k, 0, 255), clamp(a[2] * k, 0, 255)];

// the pale tones of what a model's own colours multiply: at the stem, in the middle, at the tip
const PALE = { lo: [92, 112, 112], mid: [176, 186, 150], hi: [236, 236, 176] };

// ---------------------------------------------------------------- one leaf: its outline from (0, 0) to (L, 0), W wide
const OUTLINE = {
  round(t, L, W) { t.moveTo(0, 0); t.bezierCurveTo(-L * 0.02, -W * 0.62, L * 0.5, -W * 0.74, L, 0); t.bezierCurveTo(L * 0.5, W * 0.74, -L * 0.02, W * 0.62, 0, 0); },
  lance(t, L, W) { t.moveTo(0, 0); t.bezierCurveTo(L * 0.18, -W * 0.62, L * 0.6, -W * 0.52, L, 0); t.bezierCurveTo(L * 0.62, W * 0.42, L * 0.2, W * 0.56, 0, 0); },
  oak(t, L, W) { // lobes, deeper toward the tip
    const n = 4, side = s => { for (let i = 0; i < n; i++) { const a = (i + 0.15) / n, b = (i + 0.6) / n, c = (i + 1) / n, h = W * 0.62 * Math.sin(Math.PI * Math.pow(b * 0.86 + 0.1, 0.9)); t.quadraticCurveTo(L * a, s * h * 1.12, L * b, s * h); t.quadraticCurveTo(L * (b + 0.1), s * h * 0.9, L * c * 0.97, s * h * (i === n - 1 ? 0.1 : 0.5)); } };
    t.moveTo(0, 0); side(-1); t.lineTo(L, 0); t.moveTo(0, 0); side(1); t.lineTo(L, 0);
  }
};
// c: [lo, mid, hi] tones; k: how bright this leaf is; up: which side of the leaf catches the light (worked out from the angle)
function leaf(t, x, y, a, L, W, kind, c, k, o = {}) {
  const path = () => { t.beginPath(); OUTLINE[kind](t, L, W); };
  if (o.shade !== 0) { t.save(); t.globalCompositeOperation = 'source-atop'; t.translate(x + 2.5, y + 6); t.rotate(a); path(); t.fillStyle = `rgba(16,30,38,${o.shade || 0.42})`; t.fill(); t.restore(); }
  t.save(); t.translate(x, y); t.rotate(a);
  const g = t.createLinearGradient(0, 0, L, 0); g.addColorStop(0, css(mul(mix(c[0], c[1], 0.35), k))); g.addColorStop(0.45, css(mul(c[1], k))); g.addColorStop(1, css(mul(mix(c[1], c[2], 0.85), k)));
  path(); t.fillStyle = g; t.fill(); t.save(); t.clip();
  const s = Math.cos(a) >= 0 ? -1 : 1; // (the half that looks up in the picture)
  t.fillStyle = css(mul(c[2], k), 0.36); t.beginPath(); t.moveTo(0, 0); t.quadraticCurveTo(L * 0.5, s * W * 0.06, L, 0); t.lineTo(L, s * W); t.lineTo(0, s * W); t.fill();
  t.fillStyle = css(mul(c[0], k * 0.8), 0.3); t.beginPath(); t.moveTo(0, 0); t.quadraticCurveTo(L * 0.5, s * W * 0.06, L, 0); t.lineTo(L, -s * W); t.lineTo(0, -s * W); t.fill();
  // a dab of light near the tip, as from a loaded brush
  t.fillStyle = css(mul(mix(c[2], [255, 255, 235], 0.35), k), 0.42); t.beginPath(); t.ellipse(L * 0.62, s * W * 0.2, L * 0.2, W * 0.1, 0, 0, TAU); t.fill();
  t.restore();
  t.lineCap = 'round'; t.strokeStyle = css(mul(mix(c[1], c[2], 0.8), k * 1.06), 0.75); t.lineWidth = Math.max(1, W * 0.055); t.beginPath(); t.moveTo(L * 0.04, 0); t.quadraticCurveTo(L * 0.5, s * W * 0.05, L * 0.9, 0); t.stroke();
  if (kind !== 'lance' && L > 60) { t.lineWidth = Math.max(0.8, W * 0.03); t.strokeStyle = css(mul(c[2], k), 0.4); for (const q of [0.25, 0.45, 0.64]) for (const e of [-1, 1]) { t.beginPath(); t.moveTo(L * q, 0); t.lineTo(L * (q + 0.16), e * W * 0.3 * (1.1 - q * 0.5)); t.stroke(); } }
  t.restore();
}
const twig = (t, pts, w0, w1, c) => { for (let i = 0; i + 1 < pts.length; i++) { t.strokeStyle = css(c); t.lineCap = 'round'; t.lineWidth = w0 + (w1 - w0) * i / (pts.length - 1); t.beginPath(); t.moveTo(...pts[i]); t.lineTo(...pts[i + 1]); t.stroke(); } };

// ---------------------------------------------------------------- sprays (each painted in a 256 x 256 box, the stem at 128, 250)
// a spray of small leaves in clumps: twigs fork from the stem, each carries a tuft of leaves (dark ones behind, light ones in front, no
// two of one green), and between the tufts one sees through. o: n tufts, len a leaf's length, per leaves a tuft, reach how far out they
// stand, spread, lop how far the whole leans over, tuft its size
function clumpSpray(t, R, kind, c, o = {}) {
  const n = o.n || 7, sp = o.spread || 1.22, len = o.len || 50, wide = o.wide || 0.62, per = o.per || 11, reach = o.reach || 118, r0 = o.tuft || 24, T = [];
  for (let i = 0; i < n; i++) { const u = i / (n - 1) * 2 - 1, near = i % 2 ? 0.6 : 1, a = -Math.PI / 2 + u * sp + (o.lop || 0) + (R() - 0.5) * 0.22, d = reach * near * (0.84 + R() * 0.24) * (1 - 0.1 * u * u); T.push([128 + Math.cos(a) * d, 208 + Math.sin(a) * d, a, near]); }
  T.push([128 + (R() - 0.5) * 30, 196, -Math.PI / 2 + (R() - 0.5) * 0.5, 0.3]);
  for (const [x, y, a] of T) { const mx = 128 + (x - 128) * 0.42 + (R() - 0.5) * 12, my = 252 + (y - 252) * 0.56; twig(t, [[128, 254], [128 + (mx - 128) * 0.4, 252 + (my - 252) * 0.5], [mx, my], [x, y]], 5, 2.2, [84, 76, 66]); for (const e of [-1, 1]) twig(t, [[mx, my], [mx + Math.cos(a + e * 0.9) * 26, my + Math.sin(a + e * 0.9) * 26]], 2, 1.4, [92, 84, 72]); }
  T.sort((p, q) => q[3] - p[3]);
  for (const [x, y, a, near] of T) for (let j = 0; j < per; j++) {
    const q = j / per, b = a + (R() * 2 - 1) * (2.3 - q * 0.9), d = (1 - q * 0.75) * r0 * (0.35 + R() * 0.65), L = len * (0.74 + R() * 0.4) * (1 - q * 0.12), v = R() * 2 - 1, old = R() < (o.old == null ? 0.03 : o.old), h = old ? [1.1, 0.98, 0.74] : [1 + v * 0.1, 1, 1 - v * 0.14], w = c.map(e => [Math.min(255, e[0] * h[0]), e[1] * h[1], Math.min(255, e[2] * h[2])]);
    leaf(t, x + Math.cos(b) * d, y + Math.sin(b) * d, b + (R() - 0.5) * 0.5, L, L * wide * (0.86 + R() * 0.28), kind, w, (0.68 + 0.36 * q) * (1.06 - near * 0.1) * (0.93 + R() * 0.14), { shade: 0.4 });
  }
}
// a thorn bush's spray: small leaves on thin twigs one sees through, dark red berries in bunches
function berrySpray(t, R) {
  bareTwig(t, R, false, [122, 104, 88]); clumpSpray(t, R, 'round', [PALE.lo, PALE.mid, PALE.hi], { n: 10, len: 29, per: 12, tuft: 23, spread: 1.3, reach: 126, old: 0.1 });
  for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (R() * 2 - 1) * 1.2, d = 50 + R() * 84, x = 128 + Math.cos(a) * d, y = 206 + Math.sin(a) * d; for (let j = 0; j < 5; j++) { const u = x + (R() - 0.5) * 24, w = y + (R() - 0.5) * 20, r = 5 + R() * 2; t.fillStyle = 'rgb(120,24,22)'; t.beginPath(); t.arc(u, w, r, 0, TAU); t.fill(); t.fillStyle = 'rgb(255,70,48)'; t.beginPath(); t.arc(u - r * 0.2, w - r * 0.25, r * 0.7, 0, TAU); t.fill(); } }
}
// a spray of feathered twigs (elves): slender leaves in pairs along each, the twigs in a fan, dark behind, light in front
function featherSpray(t, R, c, o = {}) {
  const n = o.n || [9, 8, 7], sp = o.spread || 1.3, ll = o.leaf || 40, m = o.pairs || 6;
  twig(t, [[128, 252], [127, 200]], 6, 4, [104, 102, 98]);
  for (const [ring, k0, reach] of [[0, 0.74, 150], [1, 0.9, 118], [2, 1.05, 80]]) for (let i = 0; i < n[ring]; i++) {
    const u = i / (n[ring] - 1) * 2 - 1, a = -Math.PI / 2 + u * sp * (1 - ring * 0.05) + (R() - 0.5) * 0.18, L = reach * (0.84 + R() * 0.28) * (1 - 0.14 * u * u), bend = u * 0.34 + (R() - 0.5) * 0.4, at = q => [128 + Math.cos(a + bend * q) * L * q * 0.86, 206 + Math.sin(a + bend * q) * L * q * 1.06];
    const pts = []; for (let j = 0; j <= 6; j++) pts.push(at(j / 6)); twig(t, pts, 3, 1.6, mul([120, 118, 108], k0));
    for (let j = 0; j < m; j++) for (const e of [-1, 1]) { const q = 0.2 + 0.74 * (j + (e > 0 ? 0.45 : 0)) / m, [x, y] = at(q), l = ll * (0.84 + R() * 0.3) * (1.06 - 0.3 * q); leaf(t, x, y, a + bend * q * 1.6 + e * (0.86 - q * 0.36 + R() * 0.2), l, l * (o.wide || 0.38), 'lance', c, k0 * (0.88 + q * 0.18 + R() * 0.1), { shade: 0.32 }); }
    const [x, y] = at(0.96); leaf(t, x, y, a + bend * 1.6, ll * 0.86, ll * 0.32, 'lance', c, k0 * 1.08, { shade: 0.32 });
  }
}
// a bough of a fir seen from above: fingers of needles off a middle twig, drooping at their tips; snow: lying on it
function firBough(t, R, snow, o = {}) {
  const lo = [22, 46, 42], mid = [48, 88, 58], hi = [122, 158, 88];
  const finger = (x, y, a, L, W, k) => { // a tapering finger with a serrated edge, needles stroked over it
    t.save(); t.globalCompositeOperation = 'source-atop'; t.translate(x + 2, y + 6); t.rotate(a); t.fillStyle = 'rgba(8,18,24,0.45)'; t.beginPath(); t.ellipse(L * 0.5, 0, L * 0.52, W * 0.5, 0, 0, TAU); t.fill(); t.restore();
    t.save(); t.translate(x, y); t.rotate(a);
    const n = Math.max(5, Math.round(L / 9)), prof = q => W * 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, q * 0.82 + 0.16)), 0.75) * (1 - q * 0.35);
    const g = t.createLinearGradient(0, 0, L, 0); g.addColorStop(0, css(mul(lo, k))); g.addColorStop(0.55, css(mul(mid, k))); g.addColorStop(1, css(mul(hi, k)));
    t.fillStyle = g; t.beginPath(); t.moveTo(0, 0);
    for (const s of [-1, 1]) { for (let i = 0; i <= n; i++) { const q = s < 0 ? i / n : 1 - i / n, h = prof(q); t.lineTo(q * L - 3, s * h * 0.62); t.lineTo(Math.min(1.04, q + 0.55 / n) * L, s * h * (1.02 + R() * 0.16)); } if (s < 0) t.lineTo(L * 1.05, 0); }
    t.closePath(); t.fill();
    t.lineCap = 'round';
    for (let i = 0; i < n * 3; i++) { const q = R(), s = R() < 0.5 ? -1 : 1, h = prof(q), l = 7 + R() * 7; t.strokeStyle = css(mul(mix(mid, hi, R()), k * (0.8 + R() * 0.5)), 0.75); t.lineWidth = 1.5 + R(); t.beginPath(); t.moveTo(q * L, s * h * 0.15); t.lineTo(q * L + l, s * h * (0.75 + R() * 0.3)); t.stroke(); }
    t.strokeStyle = css(mul(lo, k * 0.9), 0.7); t.lineWidth = 2; t.beginPath(); t.moveTo(0, 0); t.lineTo(L * 0.8, 0); t.stroke();
    t.restore();
  };
  const F = []; const n = o.n || 7;
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) { if (o.gap && R() < o.gap) continue; const q = (i + (s > 0 ? 0.5 : 0)) / n, y = 236 - q * 170, L = (112 * (1 - q * 0.62)) * (o.gap ? 0.66 + R() * 0.5 : 0.88 + R() * 0.2); F.push([128, y, -Math.PI / 2 + s * (1.02 - q * 0.42 + R() * 0.12), L, 30 - q * 8, 0.72 + q * 0.3 + R() * 0.14]); }
  F.sort((a, b) => b[1] - a[1]); // (from the stem to the tip: the outer ones lie on the inner)
  twig(t, [[128, 254], [128, 60]], 7, 3, [58, 44, 36]);
  for (const f of F) finger(...f);
  finger(128, 92, -Math.PI / 2, 84, 26, 1.05);
  if (!snow) return;
  const cap = (x, y, a, L, W) => { // a soft drift along the finger, blue in its shade, the needles' tips left bare round it
    t.save(); t.globalCompositeOperation = 'source-atop'; t.translate(x, y); t.rotate(a);
    const lump = (dy, col, k) => { t.fillStyle = col; t.beginPath(); const m = 6; t.moveTo(L * 0.02, 0); for (const s of [-1, 1]) for (let i = 0; i <= m; i++) { const q = s < 0 ? i / m : 1 - i / m, h = W * k * Math.pow(Math.sin(Math.PI * Math.min(1, q * 0.8 + 0.16)), 0.7) * (0.8 + 0.25 * Math.sin(i * 2.4 + x)); t.lineTo(L * (0.04 + q * 0.86), s * h + dy); } t.closePath(); t.fill(); };
    t.lineJoin = 'round'; lump(3, 'rgba(126,154,190,0.95)', 0.46); lump(0.5, 'rgb(206,220,236)', 0.4); lump(-1.5, 'rgb(236,242,248)', 0.27);
    t.restore();
  };
  for (const [x, y, a, L, W] of F) if (R() < 0.94) cap(x, y, a, L * (0.8 + R() * 0.12), W * (0.94 + R() * 0.2));
  cap(128, 96, -Math.PI / 2, 74, 28); cap(128, 236, -Math.PI / 2, 150, 26);
}
// the snow lying on a bough, seen from above: a soft round cushion with a scalloped rim, blue where it rounds over its edge, white on its back (foliage.js pile lays it over a dome, whose corners it hides).
// k: how deep its scallops are
function snowPile(t, R, k) {
  const L = [[128, 128, 78]], ph = R() * TAU, n = 19; for (let i = 0; i < n; i++) { const a = (i + R() * 0.7) / n * TAU, r = 74 + 9 * Math.sin(a * 3 + ph) * k + R() * 6, q = 17 + R() * 10; L.push([128 + Math.cos(a) * (Math.min(r + q, 104) - q), 128 + Math.sin(a) * (Math.min(r + q, 104) - q), q]); }
  const all = (d, c) => { t.fillStyle = c; t.beginPath(); for (const [x, y, r] of L) { t.moveTo(x + Math.max(1, r - d), y); t.arc(x, y, Math.max(1, r - d), 0, TAU); } t.fill(); };
  all(0, 'rgb(112,142,184)'); all(4, 'rgb(158,183,214)'); all(9, 'rgb(202,217,235)'); all(15, 'rgb(230,238,247)');
  t.save(); t.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 46; i++) { const a = R() * TAU, r = Math.sqrt(R()) * 88; t.fillStyle = i % 2 ? 'rgba(192,210,232,0.28)' : 'rgba(255,255,255,0.42)'; t.beginPath(); t.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 5 + R() * 12, 3 + R() * 6, R() * 3, 0, TAU); t.fill(); } t.restore();
}
function plainSnow(t, R) { t.fillStyle = 'rgb(232,238,245)'; t.fillRect(0, 0, 128, 128); for (let i = 0; i < 70; i++) { t.fillStyle = i % 2 ? 'rgba(206,220,236,0.35)' : 'rgba(246,249,252,0.45)'; t.beginPath(); t.ellipse(R() * 128, R() * 128, 6 + R() * 18, 2 + R() * 5, (R() - 0.5) * 0.7, 0, TAU); t.fill(); } } // (a drift)
// a willow's strands hanging down from the top of the box (their tips at its other end), in a 128 x 256 box
function strands(t, R) {
  const c = [PALE.lo, PALE.mid, PALE.hi];
  for (let s = 0; s < 8; s++) {
    const x0 = 64 + (R() - 0.5) * 64, x1 = 10 + ((s * 3) % 8 + 0.5) / 8 * 108, y1 = 30 + R() * 74, k0 = s < 3 ? 0.62 : s < 5 ? 0.84 : 1.04, at = q => [x0 + (x1 - x0) * Math.sin(q * 1.57) + Math.sin(q * 5 + s) * 3, 252 + (y1 - 252) * q];
    const pts = []; for (let i = 0; i <= 12; i++) pts.push(at(i / 12)); twig(t, pts, 2.6, 1.4, [120, 116, 96]);
    for (let i = 0; i < 23; i++) for (const e of [-1, 1]) { if (R() < 0.12) continue; const q = (i + (e > 0 ? 0.5 : 0) + 0.4) / 23.5, [x, y] = at(q), L = (21 - q * 6) * (0.8 + R() * 0.4); leaf(t, x, y, -Math.PI / 2 + e * (0.62 - q * 0.2 + R() * 0.2), L, L * 0.34, 'lance', c, k0 * (0.9 + q * 0.16 + R() * 0.08), { shade: 0.25 }); }
  }
}
function blossom(t, R) { // round heads of small flowers with a few leaves between them
  const c = [PALE.lo, PALE.mid, PALE.hi];
  twig(t, [[128, 252], [126, 170]], 6, 3, [84, 76, 72]);
  for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i / 8 * 2 - 1) * 1.25, d = 74 + R() * 24; leaf(t, 128 + Math.cos(a) * d, 170 + Math.sin(a) * d, a + (R() - 0.5) * 0.5, 50, 26, 'lance', c, 0.66); }
  const heads = []; for (let i = 0; i < 30; i++) { const a = i * 2.4 + R() * 0.5, d = Math.sqrt((i + 0.4) / 30) * 96; heads.push([128 + Math.cos(a) * d, 116 + Math.sin(a) * d * 0.86, d]); } heads.sort((p, q) => q[2] - p[2]);
  for (const [x, y, d] of heads) {
    const k = 0.74 + 0.3 * (1 - y / 256) + (d < 40 ? 0.1 : 0), n = 9;
    t.save(); t.globalCompositeOperation = 'source-atop'; t.fillStyle = 'rgba(30,26,58,0.4)'; t.beginPath(); t.arc(x + 3, y + 7, 25, 0, TAU); t.fill(); t.restore();
    for (let j = 0; j < n; j++) { // five-petalled flowers packed in a ball
      const b = j / n * TAU + R() * 0.6, q = j < 6 ? 16 : 5, fx = x + Math.cos(b) * q, fy = y + Math.sin(b) * q, lit = k * (0.86 + 0.2 * (y + 22 - fy) / 44), r = 8.5 + R() * 2.5, tw = R() * 6;
      for (let p = 0; p < 5; p++) { const e = p / 5 * TAU + tw; t.fillStyle = css(mul(p % 2 ? [226, 216, 236] : [244, 236, 246], lit)); t.beginPath(); t.ellipse(fx + Math.cos(e) * r * 0.55, fy + Math.sin(e) * r * 0.55, r * 0.6, r * 0.44, e, 0, TAU); t.fill(); }
      t.fillStyle = css(mul([250, 226, 150], lit)); t.beginPath(); t.arc(fx, fy, r * 0.22, 0, TAU); t.fill();
    }
  }
}
// a bare branch that forks and forks again; snow: a line of it along the upper side
function bareTwig(t, R, snow, c = [116, 104, 92]) {
  const go = (x, y, a, L, w, d) => {
    const pts = [[x, y]]; let b = a; for (let i = 0; i < 4; i++) { b += (R() - 0.5) * 0.42; x += Math.cos(b) * L / 4; y += Math.sin(b) * L / 4; pts.push([x, y]); }
    twig(t, pts, w, w * 0.66, mul(c, 0.72 + d * 0.13)); t.save(); t.translate(-w * 0.18, -w * 0.18); twig(t, pts, w * 0.45, w * 0.28, mul(c, 1.16 + d * 0.1)); t.restore();
    if (snow) { t.save(); t.translate(-w * 0.1, -w * 0.4); twig(t, pts, w * 0.62 + 1.7, w * 0.4 + 1.5, [226, 231, 238]); t.restore(); }
    if (d >= (snow ? 3 : 4)) return;
    for (const [i, s] of d === 0 ? [[1, -1], [2, 1], [3, -1], [4, 1], [4, -1]] : [[2, R() < 0.5 ? -1 : 1], [3, R() < 0.5 ? -1 : 1], [4, 1], [4, -1]]) go(...pts[i], b + s * (0.42 + R() * 0.4), L * (0.6 + R() * 0.12), w * 0.66, d + 1);
  };
  go(128, 254, -Math.PI / 2, 108, snow ? 11 : 13, 0);
}
function rustSpray(t, R, n = 44) { // dry leaves, curled and torn, few enough that the twigs show
  bareTwig(t, R, false, [92, 74, 62]);
  const c = [[96, 78, 74], [186, 160, 130], [240, 214, 164]];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (R() * 2 - 1) * 1.35, d = 26 + Math.sqrt(R()) * 88, x = 128 + Math.cos(a) * d, y = 176 + Math.sin(a) * d * 0.98, L = 25 + R() * 20, k = 0.62 + 0.42 * (i / n) + R() * 0.1;
    leaf(t, x, y, a + (R() - 0.5) * 1.5, L, L * (0.5 + R() * 0.3), i % 3 ? 'oak' : 'round', c, k);
  }
}
function fernFrond(t, R) { // in a 128 x 256 box
  const c = [PALE.lo, PALE.mid, PALE.hi], n = 13;
  twig(t, [[64, 254], [62, 170], [65, 90], [64, 18]], 4.5, 1.6, [132, 134, 98]);
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const q = i / (n - 1), y = 236 - q * 216, L = 62 * Math.sin(Math.PI * Math.pow(q * 0.86 + 0.1, 0.72)) + 5, a = -Math.PI / 2 + s * (1.28 - q * 0.5), k = 0.72 + q * 0.34 + R() * 0.06, W = 15.5 - q * 6;
    t.save(); t.globalCompositeOperation = 'source-atop'; t.translate(64 + 2, y + 5); t.rotate(a); t.fillStyle = 'rgba(16,30,30,0.35)'; t.beginPath(); t.ellipse(L / 2, 0, L / 2, W * 0.45, 0, 0, TAU); t.fill(); t.restore();
    t.save(); t.translate(64, y); t.rotate(a); const m = Math.max(3, Math.round(L / 8)), g = t.createLinearGradient(0, 0, L, 0); g.addColorStop(0, css(mul(c[0], k * 1.15))); g.addColorStop(0.5, css(mul(c[1], k))); g.addColorStop(1, css(mul(c[2], k)));
    t.fillStyle = g; t.beginPath(); t.moveTo(0, 0); for (const e of [-1, 1]) for (let j = 0; j <= m; j++) { const p = e < 0 ? j / m : 1 - j / m, h = W * 0.5 * (1 - p * 0.75); t.lineTo(p * L - 1, e * h * 0.55); t.lineTo(Math.min(1, p + 0.6 / m) * L, e * h); } t.closePath(); t.fill();
    t.strokeStyle = css(mul(c[2], k), 0.6); t.lineWidth = 1.2; t.beginPath(); t.moveTo(0, 0); t.lineTo(L * 0.85, 0); t.stroke(); t.restore();
  }
}
function needleBrush(t, R) { // a pine's brush: long needles bursting from the end of a twig, in a 128 x 256 box
  twig(t, [[64, 254], [64, 150]], 6, 3, [98, 76, 58]);
  for (const [n, k, r] of [[60, 0.6, 118], [56, 0.85, 104], [46, 1.1, 84]]) for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (R() * 2 - 1) * 1.25, y0 = 150 + R() * 46, L = r * (0.75 + R() * 0.3); t.strokeStyle = css(mul(mix(PALE.lo, mix(PALE.mid, PALE.hi, R()), 0.5 + R() * 0.5), k)); t.lineWidth = 2.6 + R() * 1.4; t.lineCap = 'round'; t.beginPath(); t.moveTo(64, y0); t.quadraticCurveTo(64 + Math.cos(a) * L * 0.55, y0 + Math.sin(a) * L * 0.55, clamp(64 + Math.cos(a) * L * 0.56, 5, 123), Math.max(6, y0 + Math.sin(a) * L * 1.12 + 8)); t.stroke(); }
}
// a wide low clump of leaves seen from the side (the moss and leaves at a trunk's foot), in a 256 x 128 box
function footTuft(t, R) {
  const c = [PALE.lo, PALE.mid, PALE.hi];
  for (let i = 0; i < 46; i++) { const u = R() * 2 - 1, a = -Math.PI / 2 + u * 0.95 + (R() - 0.5) * 0.4, L = 30 + R() * 34 * (1 - Math.abs(u) * 0.6); leaf(t, 128 + u * 104, 122 - R() * 24 * (1 - Math.abs(u)), a, L, L * 0.42, 'lance', c, 0.62 + i / 46 * 0.42, { shade: 0.3 }); }
}
// ---------------------------------------------------------------- bark, solid boxes 128 x 256 that close on themselves round the trunk
function bark(t, R, kind) {
  const wrap = f => { for (const dx of [-128, 0, 128]) { t.save(); t.translate(dx, 0); f(); t.restore(); } };
  if (kind === 'birch') {
    t.fillStyle = 'rgb(216,214,204)'; t.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 40; i++) { const x = R() * 128, y = R() * 256, w = 18 + R() * 40, h = 8 + R() * 26, k = R(); wrap(() => { t.fillStyle = k < 0.5 ? 'rgba(180,184,186,0.35)' : 'rgba(240,238,226,0.5)'; t.beginPath(); t.ellipse(x, y, w / 2, h / 2, 0, 0, TAU); t.fill(); }); }
    for (let i = 0; i < 46; i++) { const x = R() * 128, y = R() * 256, w = 8 + R() * 34, h = 1.6 + R() * 3.6; wrap(() => { t.fillStyle = 'rgba(48,42,44,0.86)'; t.beginPath(); t.ellipse(x, y, w / 2, h, (x % 1 - 0.5) * 0.2, 0, TAU); t.fill(); }); }
    for (let i = 0; i < 6; i++) { const x = R() * 128, y = R() * 256; wrap(() => { t.fillStyle = 'rgba(40,34,36,0.9)'; t.beginPath(); t.moveTo(x - 13, y + 5); t.quadraticCurveTo(x, y - 16, x + 13, y + 5); t.quadraticCurveTo(x, y - 3, x - 13, y + 5); t.fill(); }); }
    return;
  }
  const smooth = kind === 'smooth'; t.fillStyle = smooth ? 'rgb(178,182,184)' : 'rgb(128,120,112)'; t.fillRect(0, 0, 128, 256);
  const n = smooth ? 15 : 11; // plates (or, on a smooth bark, the long flowing lines of the grain)
  for (let i = 0; i < n; i++) {
    const x0 = (i + 0.5) / n * 128, w = 128 / n, ph = R() * 6, am = smooth ? 5 : 3.2, at = y => x0 + Math.sin(y * 0.0245 + ph) * am + Math.sin(y * 0.0491 + ph * 2.3) * am * 0.6, k = 0.84 + R() * 0.34; // (whole waves over the box, so it closes upward too)
    if (smooth) { wrap(() => { t.strokeStyle = `rgba(${k > 1 ? '226,230,232' : '118,124,136'},0.5)`; t.lineWidth = 2 + R() * 4; t.beginPath(); for (let y = -6; y <= 262; y += 6) t.lineTo(at(y), y); t.stroke(); }); continue; }
    let y = -R() * 40; const cuts = []; while (y < 256) { const h = 26 + R() * 46; cuts.push([y, h, R(), R()]); y += h; }
    for (const [cy, h, q, e] of cuts) wrap(() => {
      const xs = [], g = mul([150, 140, 130], k * (0.84 + q * 0.3)); for (let s = 0; s <= 5; s++) xs.push(cy + h * s / 5);
      t.beginPath(); xs.forEach((v, j) => t.lineTo(at(v) - w * (0.44 - (j === 0 || j === 5 ? 0.18 : 0)) + (e - 0.5) * 2, v + 1.6)); xs.slice().reverse().forEach((v, j) => t.lineTo(at(v) + w * (0.44 - (j === 0 || j === 5 ? 0.16 : 0)), v - 1.6)); t.closePath(); t.fillStyle = css(g); t.fill();
      t.strokeStyle = css(mul(g, 1.4), 0.75); t.lineWidth = 1.7; t.beginPath(); xs.forEach((v, j) => t.lineTo(at(v) - w * (0.38 - (j === 0 || j === 5 ? 0.18 : 0)) + (e - 0.5) * 2, v + 2)); t.stroke(); // (the edge that catches the light)
      t.strokeStyle = css(mul(g, 0.62), 0.6); t.lineWidth = 1.4; t.beginPath(); t.moveTo(at(cy + h * 0.3) + w * 0.06, cy + h * 0.25); t.lineTo(at(cy + h * 0.7) + w * 0.1, cy + h * 0.72); t.stroke();
    });
  }
  if (!smooth) { t.save(); t.globalCompositeOperation = 'multiply'; for (let i = 0; i < n; i++) { const x0 = i / n * 128; wrap(() => { t.strokeStyle = 'rgba(52,44,44,0.75)'; t.lineWidth = 1.8; t.beginPath(); for (let y = 0; y <= 256; y += 8) t.lineTo(x0 + Math.sin(y * 0.0245 + i) * 3, y); t.stroke(); }); } t.restore(); }
  for (let i = 0; i < (smooth ? 4 : 2); i++) { const x = R() * 128, y = 30 + R() * 190, r = 6 + R() * 6; wrap(() => { for (const [q, c] of [[1.35, smooth ? 'rgba(140,146,156,0.8)' : 'rgba(78,68,64,0.8)'], [1, smooth ? 'rgba(206,210,212,0.8)' : 'rgba(150,138,124,0.8)'], [0.55, 'rgba(66,58,60,0.85)']]) { t.fillStyle = c; t.beginPath(); t.ellipse(x, y, r * q * 0.8, r * q * 1.25, 0, 0, TAU); t.fill(); } }); }
}
// a mass of dim leaves with no gaps: the inside of a crown (n: needles), 128 x 128
function deepLeaves(t, R, n) {
  t.fillStyle = 'rgb(104,118,104)'; t.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 150; i++) { const x = R() * 128, y = R() * 128, a = R() * TAU, k = 0.62 + 0.5 * i / 150; if (n) { t.strokeStyle = css(mul([150, 168, 140], k)); t.lineWidth = 3; t.beginPath(); t.moveTo(x, y); t.lineTo(x + Math.cos(a) * 16, y + Math.abs(Math.sin(a)) * 16); t.stroke(); } else leaf(t, x, y, a, 26, 17, 'round', [PALE.lo, PALE.mid, PALE.hi], k * 0.86, { shade: 0.3 }); }
}
function mossPad(t, R, s) { // a carpet of moss and tiny leaves, thick in the middle, torn at its edge; s: the box
  const p0 = R() * TAU, edge = a => 0.74 + 0.16 * Math.sin(a * 2 + p0) + 0.12 * Math.sin(a * 5 + p0 * 3), n = s * 5;
  for (let i = 0; i < n; i++) {
    const a = R() * TAU, d = Math.pow(R(), 0.64) * s * 0.48 * edge(a), x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d, k = 0.46 + 0.46 * i / n + R() * 0.16, L = 4 + R() * 6, b = R() * TAU;
    if (i < n * 0.3) { t.fillStyle = css(mul(mix(PALE.lo, PALE.mid, R() * 0.6), k)); t.beginPath(); t.arc(x, y, 3 + R() * 4, 0, TAU); t.fill(); continue; }
    t.fillStyle = css(mul(mix(mix(PALE.lo, PALE.mid, 0.7), PALE.hi, R() * 0.5), k)); t.beginPath(); t.ellipse(x, y, L * 0.6, L * 0.3, b, 0, TAU); t.fill();
  }
}
function woodRings(t, R) { // a cut trunk's face, 128 x 128
  t.fillStyle = 'rgb(108,84,62)'; t.fillRect(0, 0, 128, 128); t.fillStyle = 'rgb(214,178,122)'; t.beginPath(); t.arc(64, 64, 56, 0, TAU); t.fill();
  for (let r = 52; r > 3; r -= 4 + R() * 4) { t.strokeStyle = `rgba(150,108,64,${0.35 + R() * 0.4})`; t.lineWidth = 1.2 + R() * 1.6; t.beginPath(); for (let a = 0; a <= 6.4; a += 0.3) t.lineTo(64 + Math.cos(a) * r * (1 + 0.04 * Math.sin(a * 3 + r)), 64 + Math.sin(a) * r * (1 + 0.03 * Math.cos(a * 2 + r))); t.stroke(); }
  for (let i = 0; i < 5; i++) { const a = R() * TAU; t.strokeStyle = 'rgba(96,66,42,0.6)'; t.lineWidth = 1.6; t.beginPath(); t.moveTo(64 + Math.cos(a) * 10, 64 + Math.sin(a) * 10); t.lineTo(64 + Math.cos(a + 0.1) * 54, 64 + Math.sin(a + 0.1) * 54); t.stroke(); }
}

// ---------------------------------------------------------------- the floor sheet (256 x 256 boxes; tufts stand on the bottom edge)
function blades(t, R, o = {}) { // a tuft of grass: dark blades behind, light ones in front, their tips bent over
  const c = o.c || [PALE.lo, PALE.mid, PALE.hi], n = o.n || 34, H = o.h || 220;
  for (let i = 0; i < n; i++) {
    const q = i / n, u = (R() * 2 - 1) * (1 - q * 0.35), h = H * (0.5 + R() * 0.5) * (1 - 0.34 * Math.abs(u)), x0 = 128 + u * 46, bend = u * 70 + (R() - 0.5) * 46, w = (o.w || 11) * (0.75 + R() * 0.5), k = 0.62 + q * 0.46, xt = x0 + bend, yt = 252 - h, cx = x0 + bend * 0.18, cy = 252 - h * 0.66;
    const g = t.createLinearGradient(0, 252, 0, yt); g.addColorStop(0, css(mul(c[0], k * 0.8))); g.addColorStop(0.42, css(mul(c[1], k))); g.addColorStop(1, css(mul(c[2], k)));
    t.fillStyle = g; t.beginPath(); t.moveTo(x0 - w / 2, 254); t.quadraticCurveTo(cx - w * 0.5, cy, xt, yt); t.quadraticCurveTo(cx + w * 0.5, cy, x0 + w / 2, 254); t.closePath(); t.fill();
    t.strokeStyle = css(mul(c[2], k * 1.05), 0.55); t.lineWidth = 1.3; t.beginPath(); t.moveTo(x0 - w * 0.1, 240); t.quadraticCurveTo(cx - w * 0.2, cy, xt, yt); t.stroke();
  }
}
const GREEN = [[44, 62, 36], [84, 112, 54], [138, 158, 82]]; // (what stands under petals and mushrooms has its own colour: the box as a whole is not tinted)
function flowers(t, R, petal, eye, o = {}) { // small heads on thin stems, standing in more grass than flowers
  blades(t, R, { n: 30, h: 176, w: 7, c: GREEN });
  for (let i = 0; i < 13; i++) {
    const u = (i / 12) * 2 - 1 + (R() - 0.5) * 0.1, x0 = 128 + u * 34, x = 128 + u * 92 + (R() - 0.5) * 22, y = 44 + Math.abs(u) * 44 + R() * 92, r = (o.r || 10) * (0.75 + R() * 0.5), k = 0.78 + R() * 0.26;
    t.strokeStyle = 'rgb(92,112,66)'; t.lineWidth = 2.2; t.beginPath(); t.moveTo(x0, 250); t.quadraticCurveTo(x0 + u * 10, 170, x, y); t.stroke();
    if (o.bell) { for (let j = 0; j < 8; j++) { const yy = y + j * 8 - 8, s = 1 - Math.abs(j - 3) * 0.1; t.fillStyle = css(mul(petal, (1.04 - j * 0.07) * k)); t.beginPath(); t.ellipse(x + (j % 2 ? 4 : -4) * s, yy, 5 * s, 4.2 * s, 0.5, 0, TAU); t.fill(); } continue; }
    for (let p = 0; p < 6; p++) { const a = p / 6 * TAU + i, e = k * (0.86 + 0.16 * -Math.sin(a)); t.fillStyle = css(mul(petal, e)); t.beginPath(); t.ellipse(x + Math.cos(a) * r * 0.58, y + Math.sin(a) * r * 0.4, r * 0.55, r * 0.34, a, 0, TAU); t.fill(); }
    t.fillStyle = css(mul(eye, k)); t.beginPath(); t.ellipse(x, y, r * 0.36, r * 0.28, 0, 0, TAU); t.fill();
  }
}
// fallen leaves lying flat, thick in the middle of the box, scattered at its torn edge (small and dull: a big bright one reads as a coin)
function litter(t, R, cols, o = {}) {
  const n = o.n || 300, p0 = R() * TAU, p1 = R() * TAU, edge = a => 0.74 + 0.17 * Math.sin(a * 2 + p0) + 0.12 * Math.sin(a * 5 + p1);
  for (let i = 0; i < 70; i++) { const a = R() * TAU, d = Math.sqrt(R()) * 70 * edge(a), r = 7 + R() * 12; t.fillStyle = css(mul([62, 50, 40], 0.8 + R() * 0.5), 1); t.beginPath(); t.ellipse(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, r, r * 0.6, a, 0, TAU); t.fill(); } // (the dark earth they lie on)
  for (let i = 0; i < n; i++) {
    const a = R() * TAU, d = Math.pow(R(), 0.62) * 122 * edge(a), L = (o.len || 13) * (0.7 + R() * 0.7), x = clamp(128 + Math.cos(a) * d, 12, 244), y = clamp(128 + Math.sin(a) * d, 12, 244), c = cols[(R() * cols.length) | 0], b = R() * TAU, k = 0.52 + 0.42 * i / n + R() * 0.14;
    leaf(t, x - Math.cos(b) * L / 2, y - Math.sin(b) * L / 2, b, L, L * (o.wide || 0.56) * (0.7 + R() * 0.5), R() < 0.6 ? 'lance' : 'round', [mul(c, 0.7), c, mul(c, 1.16)], k, { shade: 0.4 });
  }
  twigs2(t, R, o.twigs == null ? 7 : o.twigs);
}
const twigs2 = (t, R, n) => { for (let i = 0; i < n; i++) { const a = R() * TAU, d = Math.sqrt(R()) * 84, b = R() * TAU, L = 16 + R() * 26, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, e = [x + Math.cos(b) * L, y + Math.sin(b) * L]; twig(t, [[x, y], [(x + e[0]) / 2 + 3, (y + e[1]) / 2 - 2], e], 2.6, 1.3, mul([104, 86, 70], 0.7 + R() * 0.4)); twig(t, [[(x + e[0]) / 2 + 3, (y + e[1]) / 2 - 2], [x + Math.cos(b + 0.7) * L * 0.9, y + Math.sin(b + 0.7) * L * 0.9]], 1.6, 1, mul([112, 94, 76], 0.75)); } };
// the ground under a snow fir: dark umber earth and shed needles, its edge broken, half of it snowed over again
function needleFloor(t, R) {
  const T = [[58, 46, 38], [74, 58, 44], [46, 40, 36], [84, 68, 50], [60, 60, 46]], p0 = R() * TAU, edge = a => 0.66 + 0.2 * Math.sin(a * 2 + p0) + 0.14 * Math.sin(a * 5 + 1);
  for (let i = 0; i < 80; i++) { const a = R() * TAU, d = Math.sqrt(R()) * 72 * edge(a), r = 9 + R() * 11; t.fillStyle = css(mul([50, 41, 36], 0.8 + R() * 0.45)); t.beginPath(); t.ellipse(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, r, r * 0.66, a, 0, TAU); t.fill(); }
  for (let i = 0; i < 1300; i++) { const a = R() * TAU, d = Math.pow(R(), 0.6) * 120 * edge(a), x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, b = R() * TAU, L = 5 + R() * 8; t.strokeStyle = css(mul(T[(R() * T.length) | 0], 0.75 + R() * 0.6)); t.lineWidth = 1.5 + R() * 0.8; t.lineCap = 'round'; t.beginPath(); t.moveTo(x, y); t.lineTo(clamp(x + Math.cos(b) * L, 6, 250), clamp(y + Math.sin(b) * L, 6, 250)); t.stroke(); }
  for (let i = 0; i < 4; i++) { const a = R() * TAU, d = R() * 60, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, b = R() * 3; for (let j = 0; j < 5; j++) { t.fillStyle = css(mul([92, 70, 52], 0.7 + j * 0.12)); t.beginPath(); t.ellipse(x + Math.cos(b) * (j - 2) * 4, y + Math.sin(b) * (j - 2) * 4, 6 - Math.abs(j - 2) * 1.2, 6 - Math.abs(j - 2), b, 0, TAU); t.fill(); } }
  t.save(); t.globalCompositeOperation = 'source-atop'; // (snow blown back over it, thick on one side, a dusting on the rest)
  for (let i = 0; i < 64; i++) { const u = Math.pow(R(), 1.7), x = 20 + u * 216, y = R() * 256, r = 5 + R() * 15 * (1 - u); t.fillStyle = 'rgb(176,192,214)'; t.beginPath(); t.ellipse(x + 1, y + 2, r, r * 0.62, R(), 0, TAU); t.fill(); t.fillStyle = 'rgb(222,230,240)'; t.beginPath(); t.ellipse(x, y, r * 0.92, r * 0.54, R(), 0, TAU); t.fill(); }
  for (let i = 0; i < 260; i++) { t.fillStyle = 'rgba(222,230,240,0.8)'; t.beginPath(); t.arc(R() * 256, R() * 256, 0.8 + R() * 1.6, 0, TAU); t.fill(); }
  t.restore();
}
function shrooms(t, R) {
  const one = (x, y, r, h) => { const g = t.createLinearGradient(x - r * 0.3, 0, x + r * 0.3, 0); g.addColorStop(0, 'rgb(238,228,204)'); g.addColorStop(1, 'rgb(170,156,138)'); t.fillStyle = g; t.beginPath(); t.moveTo(x - r * 0.24, y + h); t.quadraticCurveTo(x - r * 0.12, y + h * 0.4, x - r * 0.2, y); t.lineTo(x + r * 0.2, y); t.quadraticCurveTo(x + r * 0.14, y + h * 0.4, x + r * 0.28, y + h); t.fill();
    t.fillStyle = 'rgb(120,98,82)'; t.beginPath(); t.ellipse(x, y + 2, r * 0.94, r * 0.26, 0, 0, TAU); t.fill();
    const q = t.createLinearGradient(0, y - r * 0.85, 0, y + 4); q.addColorStop(0, 'rgb(250,240,224)'); q.addColorStop(0.45, 'rgb(214,190,164)'); q.addColorStop(1, 'rgb(142,112,96)'); t.fillStyle = q; t.beginPath(); t.moveTo(x - r, y + 3); t.bezierCurveTo(x - r * 0.95, y - r * 1.05, x + r * 0.95, y - r * 1.05, x + r, y + 3); t.quadraticCurveTo(x, y + r * 0.22, x - r, y + 3); t.fill();
    t.fillStyle = 'rgba(255,252,242,0.85)'; for (let i = 0; i < 6; i++) { const u = R() * 1.5 - 0.75, v = R() * 0.55 + 0.1; t.beginPath(); t.ellipse(x + u * r * 0.8, y - r * v * (1 - u * u * 0.8), r * 0.1, r * 0.065, 0, 0, TAU); t.fill(); } };
  one(84, 150, 44, 100); one(178, 176, 36, 74); one(130, 206, 26, 46); one(214, 218, 18, 34); one(44, 220, 18, 32);
  for (let i = 0; i < 26; i++) { const u = R() * 2 - 1; leaf(t, 128 + u * 108, 252 - R() * 8, -Math.PI / 2 + u * 0.7 + (R() - 0.5) * 0.7, 22 + R() * 16, 10, 'lance', GREEN, 0.9, { shade: 0.2 }); }
}
function herbs(t, R, c = [PALE.lo, PALE.mid, PALE.hi]) { // low herbs seen from the side: many small leaves on bent stems
  for (let i = 0; i < 20; i++) { const u = R() * 2 - 1, H = (70 + R() * 90) * (1 - Math.abs(u) * 0.45), x1 = 128 + u * 104, q = i / 20, k = 0.56 + q * 0.42, at = v => [128 + u * 30 + (x1 - 128 - u * 30) * v * v, 252 - H * v]; const pts = []; for (let j = 0; j <= 5; j++) pts.push(at(j / 5)); twig(t, pts, 2.4, 1.2, mul([96, 104, 74], k)); for (let j = 1; j < 6; j++) for (const e of [-1, 1]) { const [x, y] = at((j + (e > 0 ? 0.4 : 0)) / 6), L = 19 + R() * 13; leaf(t, x, y, -Math.PI / 2 + u * 0.7 + e * (0.9 + R() * 0.4), L, L * 0.46, 'lance', c, k * (0.9 + R() * 0.2), { shade: 0.3 }); } }
}
function cloverPad(t, R, flower) { // a low carpet from above: small three-part leaves, loose, torn at its edge
  const p0 = R() * TAU, edge = a => 0.72 + 0.18 * Math.sin(a * 2 + p0) + 0.14 * Math.sin(a * 5 + p0 * 2);
  for (let i = 0; i < 250; i++) { const a = R() * TAU, d = Math.pow(R(), 0.66) * 116 * edge(a), x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, r = 4.6 + R() * 3.4, b = R() * TAU, k = 0.5 + 0.42 * i / 250 + R() * 0.12; t.save(); t.globalCompositeOperation = 'source-atop'; t.fillStyle = 'rgba(18,30,28,0.4)'; t.beginPath(); t.arc(x + 1.4, y + 3.4, r * 1.3, 0, TAU); t.fill(); t.restore(); for (let p = 0; p < 3; p++) { const e = b + p * 2.09; t.fillStyle = css(mul(mix(PALE.mid, PALE.hi, R() * 0.3), k)); t.beginPath(); t.ellipse(x + Math.cos(e) * r * 0.62, y + Math.sin(e) * r * 0.62, r * 0.68, r * 0.55, e, 0, TAU); t.fill(); } }
  if (flower) for (let i = 0; i < 6; i++) { const a = R() * TAU, d = Math.sqrt(R()) * 80, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d; for (let j = 0; j < 9; j++) { const e = R() * TAU, q = R() * 4.6; t.fillStyle = j % 3 ? 'rgb(206,200,196)' : 'rgb(184,166,178)'; t.beginPath(); t.arc(x + Math.cos(e) * q, y + Math.sin(e) * q, 1.7, 0, TAU); t.fill(); } }
}

function petalPad(t, R) { // small fallen petals and tiny flowers, far apart, in one loose drift
  for (let i = 0; i < 90; i++) { const a = R() * TAU, d = Math.pow(R(), 0.55) * 118 * (0.7 + 0.3 * Math.sin(a * 2 + 2)), x = clamp(128 + Math.cos(a) * d, 10, 246), y = clamp(128 + Math.sin(a) * d * 0.7, 10, 246), r = 3.4 + R() * 2.8, w = R() * 3, k = 0.7 + R() * 0.3; for (let p = 0; p < 5; p++) { const e = w + p / 5 * TAU; t.fillStyle = css(mul([236, 230, 224], k * (p % 2 ? 0.86 : 1))); t.beginPath(); t.ellipse(x + Math.cos(e) * r * 0.6, y + Math.sin(e) * r * 0.5, r * 0.62, r * 0.46, e, 0, TAU); t.fill(); } }
}

// ---------------------------------------------------------------- a sheet: its boxes painted one by one, then as a texture
const fit = (k, f) => (t, R) => { t.save(); t.translate(128, 252); t.scale(k, k); t.translate(-128, -252); f(t, R); t.restore(); }; // (smaller, standing on the same spot: no leaf cut by the box)
const TONE = [PALE.lo, PALE.mid, PALE.hi], PAINT = {
  leaf: { broad0: fit(0.84, (t, R) => clumpSpray(t, R, 'round', TONE, { n: 9, len: 35, per: 16, tuft: 26, old: 0.02 })), broad1: fit(0.84, (t, R) => clumpSpray(t, R, 'round', TONE, { n: 8, lop: 0.3, len: 34, per: 17, tuft: 27, wide: 0.56, old: 0.02 })), broad2: fit(0.84, (t, R) => clumpSpray(t, R, 'round', TONE, { n: 7, spread: 0.96, reach: 128, len: 36, per: 17, tuft: 27, lop: -0.12, old: 0.04 })),
    oak0: fit(0.84, (t, R) => clumpSpray(t, R, 'oak', TONE, { n: 9, len: 39, per: 14, wide: 0.7, tuft: 27, old: 0.02 })), oak1: fit(0.84, (t, R) => clumpSpray(t, R, 'oak', TONE, { n: 8, len: 37, per: 15, wide: 0.66, lop: -0.22, spread: 1.14, old: 0.05, tuft: 28 })),
    elf0: fit(0.84, (t, R) => clumpSpray(t, R, 'lance', TONE, { n: 8, len: 45, per: 15, wide: 0.38, tuft: 20, old: 0.02 })), elf1: fit(0.86, (t, R) => featherSpray(t, R, TONE, { n: [6, 5, 5], leaf: 30, pairs: 8, wide: 0.42, spread: 1.36 })), elf2: fit(0.84, (t, R) => clumpSpray(t, R, 'lance', TONE, { n: 6, len: 49, per: 16, wide: 0.35, lop: 0.24, spread: 1.05, tuft: 22, old: 0.03 })),
    fir0: (t, R) => firBough(t, R, false), fir1: (t, R) => firBough(t, R, false, { n: 6, gap: 0.16 }), firS: (t, R) => { firBough(t, R, false); const o = document.createElement('canvas'); o.width = o.height = 256; snowPile(o.getContext('2d'), R, 0.92); t.drawImage(o, 0, 0); }, snow0: (t, R) => snowPile(t, R, 1), snow1: (t, R) => snowPile(t, R, 0.78),
    rust0: fit(0.9, (t, R) => rustSpray(t, R)), rust1: fit(0.9, (t, R) => rustSpray(t, R, 26)), will0: strands, will1: strands, bloss: fit(0.92, blossom), twig0: fit(0.88, (t, R) => bareTwig(t, R, false)), twigS: fit(0.86, (t, R) => bareTwig(t, R, true, [104, 94, 92])), fern0: fernFrond, needle: needleBrush,
    bark0: (t, R) => bark(t, R, 'rough'), bark1: (t, R) => bark(t, R, 'smooth'), birch: (t, R) => bark(t, R, 'birch'), core: (t, R) => deepLeaves(t, R, false), coreN: (t, R) => deepLeaves(t, R, true), moss: (t, R) => mossPad(t, R, 128), rings: woodRings, tuft: footTuft, snow: plainSnow, berry0: fit(0.84, berrySpray) },
  floor: { grass0: (t, R) => blades(t, R), grass1: (t, R) => blades(t, R, { n: 26, h: 170, w: 14 }), dry0: (t, R) => blades(t, R, { n: 30, h: 226, w: 7, c: [[104, 88, 72], [188, 164, 118], [240, 220, 168]] }), herb: (t, R) => herbs(t, R),
    litter0: (t, R) => litter(t, R, [[118, 90, 60], [138, 110, 70], [96, 74, 54], [112, 108, 66], [82, 68, 54]]), litter1: (t, R) => litter(t, R, [[112, 104, 64], [92, 94, 58], [128, 106, 68], [78, 72, 54]], { n: 260, len: 14 }), needles: needleFloor, moss: (t, R) => mossPad(t, R, 256),
    flowerW: (t, R) => flowers(t, R, [222, 218, 204], [206, 168, 78]), flowerY: (t, R) => flowers(t, R, [214, 178, 78], [150, 100, 44], { r: 8.5 }), flowerV: (t, R) => flowers(t, R, [156, 132, 192], [200, 180, 120], { bell: true }), shroom: shrooms,
    snowtuft: (t, R) => blades(t, R, { n: 22, h: 190, w: 8, c: [[132, 118, 96], [190, 176, 142], [240, 242, 244]] }), thorn: (t, R) => bareTwig(t, R, false, [112, 92, 76]), clover: (t, R) => cloverPad(t, R, true), petals: petalPad }
};
export function paintSheet(name) { // -> a canvas
  const box = name === 'leaf' ? LEAF : FLOOR, cv = document.createElement('canvas'); cv.width = cv.height = SHEET; const t = cv.getContext('2d', { willReadFrequently: true });
  let seed = name === 'leaf' ? 31 : 77; const one = document.createElement('canvas'), o = one.getContext('2d');
  t.imageSmoothingQuality = 'high';
  for (const [k, [x, y, w, h]] of Object.entries(box)) { const [pw, ph] = name === 'leaf' && SIZE[k] || [256, 256]; one.width = pw; one.height = ph; PAINT[name][k](o, rng((seed += 101) * 7919)); t.drawImage(one, x, y, w, h); }
  return cv;
}
// what is clear takes its box's mean colour, or the leaves get dark rims in the smaller sizes of the picture
// The smaller sizes of a sheet, one by one (a step at a time, so that no picture waits for it). Averaged alpha fades, and crowns dissolved with distance: in every size each box covers
// as much as it does at full size, and its light and dark keep their distance from each other, a little sharper from size to size (a leaf is a pixel or two from where a battle is watched)
function* sizes(d, boxes) {
  const B = Object.values(boxes), most = Object.keys(boxes).map(k => /^twig/.test(k) ? 1.5 : 8), out = [{ data: d, width: SHEET, height: SHEET }], M = []; for (const [x, y, w, h] of B) { let on = 0, r = 0, g = 0, b = 0; for (let j = y; j < y + h; j++) for (let i = (j * SHEET + x) * 4, e = i + w * 4; i < e; i += 4) if (d[i + 3] > 127) { on++; r += d[i]; g += d[i + 1]; b += d[i + 2]; } M.push([on / (w * h), r / (on || 1), g / (on || 1), b / (on || 1)]); yield; }
  for (let n = SHEET, a = d, level = 1; n > 1; n >>= 1, level++) {
    const m = n >> 1, o = new Uint8Array(m * m * 4), s = 1 << level;
    for (let y = 0; y < m; y++) { for (let x = 0; x < m; x++) {
      const p = (y * 2 * n + x * 2) * 4, q = p + n * 4, a0 = a[p + 3] + 1, a1 = a[p + 7] + 1, a2 = a[q + 3] + 1, a3 = a[q + 7] + 1, sum = a0 + a1 + a2 + a3, k = (y * m + x) * 4;
      for (let c = 0; c < 3; c++) o[k + c] = (a[p + c] * a0 + a[p + 4 + c] * a1 + a[q + c] * a2 + a[q + 4 + c] * a3) / sum + 0.5; o[k + 3] = (sum - 4) / 4 + 0.5;
    } if (y % 48 === 47) yield; }
    a = o; const v = o.slice(), gain = Math.min(1.5, 1 + 0.14 * level);
    for (let i = 0; i < B.length; i++) {
      const [x, y, w, h] = B[i];
      const x0 = Math.floor(x / s), x1 = Math.max(x0 + 1, Math.round((x + w) / s)), y0 = Math.floor(y / s), y1 = Math.max(y0 + 1, Math.round((y + h) / s)), H = new Uint32Array(257), want = M[i][0] * (x1 - x0) * (y1 - y0); let t = 255, got = 0;
      for (let j = y0; j < y1; j++) for (let e = x0; e < x1; e++) H[o[(j * m + e) * 4 + 3]]++;
      while (t > 12 && (got += H[t]) < want) t--; const up = M[i][0] > 0.98 ? 1 : Math.max(1, Math.min(most[i], 128 / t)); // (bare twigs may fade from afar: kept whole they ran together into pale blots)
      for (let j = y0; j < y1; j++) for (let e = x0; e < x1; e++) { const k = (j * m + e) * 4; v[k + 3] = Math.min(255, o[k + 3] * up); const l = e > x0 && level > 1 ? k - 4 : k, r = e < x1 - 1 && level > 1 ? k + 4 : k, u = j > y0 && level > 1 ? k - m * 4 : k, b = j < y1 - 1 && level > 1 ? k + m * 4 : k; for (let c = 0; c < 3; c++) v[k + c] = clamp(M[i][c + 1] + (o[k + c] - M[i][c + 1]) * gain + (o[k + c] - (o[l + c] + o[r + c] + o[u + c] + o[b + c]) / 4) * 0.7, 0, 255); }
      if (level < 3) yield;
    }
    out.push({ data: v, width: m, height: m }); yield;
  }
  return out;
}
const atOnce = g => { let r; while (!(r = g.next()).done); return r.value; };
export function sheetTexture(name) {
  const cv = paintSheet(name), im = cv.getContext('2d').getImageData(0, 0, SHEET, SHEET), d = im.data;
  for (const [x, y, w, h] of Object.values(name === 'leaf' ? LEAF : FLOOR)) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = y; j < y + h; j++) for (let i = (j * SHEET + x) * 4, e = i + w * 4; i < e; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    if (!n) continue; r /= n; g /= n; b /= n;
    for (let j = y; j < y + h; j++) for (let i = (j * SHEET + x) * 4, e = i + w * 4; i < e; i += 4) { const a = d[i + 3]; if (a > 200) continue; const k = a / 200; d[i] = r + (d[i] - r) * k; d[i + 1] = g + (d[i + 1] - g) * k; d[i + 2] = b + (d[i + 2] - b) * k; }
  }
  const t = new THREE.DataTexture(new Uint8Array(d.buffer), SHEET, SHEET, THREE.RGBAFormat); // (its first row is the picture's top one: v counts down, see foliage.js)
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = name === 'leaf' ? 8 : 4; t.needsUpdate = true;
  if (name === 'leaf') { painted = t; if (scanned) lay(scanned); else { t.generateMipmaps = false; t.mipmaps = atOnce(sizes(t.image.data, LEAF)); } }
  return t;
}
// ---------------------------------------------------------------- the scans (assets/next/leaves.json, tools/bake-leaves.py): sprays laid together out of photographed leaves, twigs and bark, which
// take the place of the painted ones in the same boxes as soon as the file is in (not on the lowest graphics levels)
let painted = null, scanned = null, asked = null; const later = [];
const lay = L => { painted.image = { data: L[0].data, width: SHEET, height: SHEET }; painted.generateMipmaps = false; painted.mipmaps = L; painted.needsUpdate = true; };
export const onLeaves = f => { if (scanned) f(scanned[0].data); else later.push(f); }; // (f: gets the sheet's pixels once they are there: farmatlas.js)
export const leafScans = () => asked || (asked = readLeaves(new URL('../assets/next/leaves.json', import.meta.url).href).catch(e => { asked = null; console.warn('leaves', e && e.message || e); }));
async function readLeaves(url) {
  const turn = () => new Promise(go => setTimeout(go)), doc = await (await fetch(url)).json(), n = doc.size; if (n !== SHEET) throw new Error('size ' + n);
  const P = []; for (const s of [doc.rgb, doc.a]) {
    const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); await turn();
    const im = await createImageBitmap(new Blob([u], { type: 'image/webp' }), { colorSpaceConversion: 'none' }), cv = document.createElement('canvas'); cv.width = cv.height = n; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); if (im.close) im.close(); await turn(); P.push(x);
  }
  while (!painted) await new Promise(go => setTimeout(go, 200)); const d = new Uint8Array(painted.image.data);
  for (const k of doc.boxes) { const [x, y, w, h] = LEAF[k], c = P[0].getImageData(x, y, w, h).data, a = P[1].getImageData(x, y, w, h).data; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const p = ((y + j) * n + x + i) * 4, q = (j * w + i) * 4; d[p] = c[q]; d[p + 1] = c[q + 1]; d[p + 2] = c[q + 2]; d[p + 3] = a[q]; } await turn(); }
  const g = sizes(d, LEAF); let r; while (!(r = g.next()).done) await turn(); scanned = r.value; lay(scanned); for (const f of later.splice(0)) { await turn(); f(d); } return true;
}
