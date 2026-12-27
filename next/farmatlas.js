// Lanefront "next" renderer: the one picture that farms, villages and ruins are drawn with (farmland.js), painted here in code when
// a battle's map is first built: cut-out plants (wheat, corn, vines, cabbage leaves, hedge sprays, ivy, grass) and the faces of solid
// things (planks, bark, thatch, cloth, dressed stone, lit windows). 1024 x 1024, about 30 px to a sim pixel, which is twice what the
// closest camera shows. Stone, cloth and plaster are near white: the corners of a model give them their colour (each land its own).
import * as THREE from 'three/webgpu';
import { rng } from './kit.js';

import { onLeaves, LEAF, SHEET } from './leafpaint.js';
export const FA = 1024;
// where each picture lies: x, y, w, h (y downwards; a plant's root is at the bottom edge). `s`: a solid, painted to its very edge
export const CELLS = {
  wheat0: [0, 0, 160, 192], wheat1: [160, 0, 160, 192], wheat2: [320, 0, 160, 192], hedge0: [480, 0, 192, 192], hedge1: [672, 0, 192, 192], ivy: [864, 0, 160, 192],
  corn: [0, 192, 192, 256], sunflower: [192, 192, 96, 256], beans: [288, 192, 96, 256], cornleaf: [384, 192, 64, 256], hedge2: [448, 192, 192, 192], vine: [640, 192, 160, 160],
  cabbage: [800, 192, 112, 112], cabbage2: [912, 192, 112, 112], stubble: [800, 304, 224, 80], straw: [640, 352, 160, 96], verge: [448, 384, 192, 64], brush: [800, 384, 224, 64],
  grass0: [0, 448, 128, 128], grass1: [128, 448, 128, 128], flowers0: [256, 448, 128, 128], flowers1: [384, 448, 128, 128], weeds: [512, 448, 128, 128], twigs: [640, 448, 128, 128], grapes: [768, 448, 128, 128], canopy: [896, 448, 128, 128],
  planks: [0, 576, 256, 128, 's'], thatch: [256, 576, 256, 128, 's'], stone0: [512, 576, 128, 128, 's'], stone1: [640, 576, 128, 128, 's'], stone2: [768, 576, 128, 128, 's'], slab: [896, 576, 128, 128, 's'],
  bark: [0, 704, 256, 64, 's'], logend: [0, 768, 64, 64, 's'], white: [64, 768, 32, 32, 's'], iron: [96, 768, 32, 32, 's'], hide: [128, 768, 128, 64, 's'], cloth: [256, 704, 128, 128, 's'], quilt: [384, 704, 128, 128, 's'],
  plaster: [512, 704, 128, 128, 's'], rubble: [640, 704, 128, 128, 's'], shingle: [768, 704, 128, 128, 's'], rind: [896, 704, 128, 128, 's'],
  win0: [0, 832, 96, 128], win1: [96, 832, 96, 128], win2: [192, 832, 96, 96], win3: [288, 832, 96, 96], fern: [384, 832, 160, 128], fleece: [0, 960, 256, 64, 's'], glass: [256, 960, 64, 64, 's'], net: [320, 960, 128, 64], vitrail: [448, 960, 96, 64, 's'], soil: [736, 960, 128, 64, 's'], wicker: [864, 960, 96, 64, 's'], rust: [960, 960, 64, 64, 's'], bush: [544, 832, 192, 192], heather: [736, 832, 128, 128], deadleaf: [864, 832, 160, 128]
};
// a picture's place in the atlas as [u0, v0 (its top), u1, v1 (its foot)], a little inside its edge
export function uvOf(name) { const [x, y, w, h, s] = CELLS[name], e = s ? 5 : 1.5; return [(x + e) / FA, (y + e) / FA, (x + w - e) / FA, (y + h - e) / FA]; }

const hex = (r, g, b) => 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
const grey = (v, a = 1) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;

function paintAtlas() {
  const c = document.createElement('canvas'); c.width = c.height = FA;
  const t = c.getContext('2d', { willReadFrequently: true }); t.lineCap = 'round'; t.lineJoin = 'round';
  const R = rng(20261), r = (a, b) => a + (b - a) * R(), pick = l => l[(R() * l.length) | 0];
  const cell = (name, f) => { const [x, y, w, h] = CELLS[name]; t.save(); t.beginPath(); t.rect(x, y, w, h); t.clip(); t.translate(x, y); f(w, h); t.restore(); };
  // a stroke that tapers: from p over q (its bend) to e, wide w0 at p and w1 at e
  const blade = (px, py, qx, qy, ex, ey, w0, w1, cs) => {
    const a0 = Math.atan2(qy - py, qx - px) + Math.PI / 2, a1 = Math.atan2(ey - qy, ex - qx) + Math.PI / 2, am = (a0 + a1) / 2, wm = (w0 * 0.62 + w1 * 0.38);
    t.beginPath(); t.moveTo(px + Math.cos(a0) * w0, py + Math.sin(a0) * w0); t.quadraticCurveTo(qx + Math.cos(am) * wm, qy + Math.sin(am) * wm, ex + Math.cos(a1) * w1, ey + Math.sin(a1) * w1);
    t.lineTo(ex - Math.cos(a1) * w1, ey - Math.sin(a1) * w1); t.quadraticCurveTo(qx - Math.cos(am) * wm, qy - Math.sin(am) * wm, px - Math.cos(a0) * w0, py - Math.sin(a0) * w0); t.closePath(); t.fillStyle = cs; t.fill();
  };
  // a leaf: root at (x, y), pointing along a, l long, w wide; its two halves in two tones, a rib
  const leaf = (x, y, a, l, w, dark, light, rib, sharp = 0.55) => {
    t.save(); t.translate(x, y); t.rotate(a);
    t.beginPath(); t.moveTo(0, 0); t.quadraticCurveTo(l * (1 - sharp), -w, l, 0); t.quadraticCurveTo(l * (1 - sharp), w, 0, 0); t.fillStyle = dark; t.fill();
    t.beginPath(); t.moveTo(0, 0); t.quadraticCurveTo(l * (1 - sharp), -w * 0.92, l * 0.97, 0); t.quadraticCurveTo(l * 0.5, -w * 0.1, 0, 0); t.fillStyle = light; t.fill();
    if (rib) { t.strokeStyle = rib; t.lineWidth = Math.max(0.8, w * 0.12); t.beginPath(); t.moveTo(0, 0); t.lineTo(l * 0.86, 0); t.stroke(); }
    t.restore();
  };
  // a leaf with lobes (ivy, vines, pumpkins): lobes [angle, length] round its root
  const lobed = (x, y, a, s, lobes, fill, light, rib) => {
    t.save(); t.translate(x, y); t.rotate(a); t.beginPath();
    lobes.forEach(([an, l], i) => { const n = lobes[(i + 1) % lobes.length], px = Math.cos(an) * l * s, py = Math.sin(an) * l * s, m = i < lobes.length - 1 ? (an + n[0]) / 2 : Math.PI, k = i < lobes.length - 1 ? 0.62 : 0.12; if (!i) t.moveTo(px, py); else t.lineTo(px, py); const nx = i < lobes.length - 1 ? Math.min(l, n[1]) : 1; t.quadraticCurveTo(Math.cos(an + (m - an) * 0.55) * l * s * 0.96, Math.sin(an + (m - an) * 0.55) * l * s * 0.96, Math.cos(m) * nx * s * k, Math.sin(m) * nx * s * k); });
    t.closePath(); t.fillStyle = fill; t.fill(); t.save(); t.clip(); t.fillStyle = light; t.beginPath(); t.ellipse(s * 0.2, -s * 0.42, s * 0.8, s * 0.42, 0.1, 0, 7); t.fill(); t.restore();
    if (rib) { t.strokeStyle = rib; t.lineWidth = Math.max(0.9, s * 0.055); for (const [an, l] of lobes) { t.beginPath(); t.moveTo(0, 0); t.lineTo(Math.cos(an) * l * s * 0.82, Math.sin(an) * l * s * 0.82); t.stroke(); } }
    t.restore();
  };

  // ---------------------------------------------------------------- wheat: three stands of stalks and ears
  // an ear: its foot at (x, y), leaning a from upright, l long: fat grains in pairs, each with a light edge, and long pale beards that fan out past
  // its tip. k: 0 in front .. 2 behind
  const ear = (x, y, a, l, w, k) => {
    const G = [['#7f6022', '#cfa850', '#e6c675', '#f6e2a6'], ['#75591f', '#a5823a', '#bd9b4e', '#d0b268'], ['#54401a', '#7d6229', '#947638', '#a88a47']][k];
    t.save(); t.translate(x, y); t.rotate(a);
    t.strokeStyle = k > 1 ? '#a3853f' : k ? '#cdb065' : '#f0d998'; t.lineWidth = 1.5; for (let i = 0; i < 9; i++) { const s = (i / 8 - 0.5) * 2, y0 = -l * (0.3 + 0.6 * R()); t.beginPath(); t.moveTo(s * w * 0.3, y0); t.quadraticCurveTo(s * w * 0.8, y0 - l * 0.34, s * w * (1.05 + 0.6 * R()), y0 - l * (0.55 + R() * 0.25)); t.stroke(); }
    t.fillStyle = G[0]; t.beginPath(); t.ellipse(0, -l * 0.5, w * 0.6, l * 0.55, 0, 0, 7); t.fill();
    const n = 6; for (let i = 0; i < n; i++) { const f = i / (n - 1), yy = -l * (0.06 + 0.82 * f), ww = w * (0.32 + 0.2 * Math.sin(Math.PI * (0.18 + 0.72 * f))); for (const s of [-1, 1]) { t.save(); t.translate(s * ww, yy); t.rotate(s * 0.5); t.fillStyle = s < 0 ? G[2] : G[1]; t.beginPath(); t.ellipse(0, 0, w * 0.28, l * 0.125, 0, 0, 7); t.fill(); t.restore(); } }
    for (let i = 0; i < n; i++) { const f = i / (n - 1), yy = -l * (0.12 + 0.8 * f); t.fillStyle = i % 2 ? G[3] : G[2]; t.beginPath(); t.ellipse((i % 2 - 0.5) * w * 0.14, yy, w * 0.25, l * 0.11, 0, 0, 7); t.fill(); }
    t.restore();
  };
  const wheat = (w, h) => {
    const rows = [[8, 2, 0.02, 0.17], [7, 1, 0.06, 0.15], [5, 0, 0.12, 0.12]], bow = R() < 0.5 ? 1 : -1; // back to front: darker and taller behind; level on top, so that stand joins stand
    for (const [n, k, up, sp] of rows) {
      const S = []; for (let i = 0; i < n; i++) { const f = (i + 0.5 + r(-0.34, 0.34)) / n; S.push([w * (0.17 + 0.66 * f), (f - 0.5) * 2]); } S.sort(() => R() - 0.5);
      for (const [bx] of S) { // blades of the straw's leaves, long and drooping
        if (R() < 0.5) { const y0 = h * r(0.55, 0.9), d = R() < 0.5 ? -1 : 1, l = w * r(0.14, 0.24); blade(bx, y0, bx + d * l * 0.45, y0 - h * r(0.1, 0.2), bx + d * l, y0 + h * r(-0.04, 0.1), 2.8, 0.5, pick(k > 1 ? ['#8a7540', '#7f7644'] : k ? ['#b39b5c', '#a19c5c'] : ['#d6bd80', '#c4b878'])); }
      }
      for (const [bx, o] of S) {
        const ty = h * (0.25 + up + 0.05 * o * o + r(0, sp)), lean = o * w * 0.05 + bow * r(2, 11), tx = Math.min(w * 0.87, Math.max(w * 0.13, bx + lean)), cs = k > 1 ? '#7d6430' : k ? '#b19350' : pick(['#dfc482', '#d6b970', '#e8d194']);
        blade(bx, h + 2, bx + lean * 0.2, h * 0.62, tx, ty, k > 1 ? 1.9 : 2.3, 1.5, cs);
        ear(tx, ty + 3, o * 0.16 + bow * r(0.02, 0.42), h * r(0.21, 0.27), w * (k ? 0.082 : 0.096), k);
      }
    }
    const g = t.createLinearGradient(0, h * 0.55, 0, h); g.addColorStop(0, 'rgba(92,70,32,0)'); g.addColorStop(1, 'rgba(84,66,32,0.5)'); t.globalCompositeOperation = 'source-atop'; t.fillStyle = g; t.fillRect(0, 0, w, h); t.globalCompositeOperation = 'source-over';
  };
  for (const n of ['wheat0', 'wheat1', 'wheat2']) cell(n, wheat);
  // the top of the corn as it is seen from above: ears that hang over one way, their beards trailing, dark gaps between them
  cell('canopy', (w, h) => { const E = []; for (let i = 0; i < 27; i++) { const b = i * 2.4, d = Math.sqrt((i + 0.5) / 27) * w * 0.35; E.push([w / 2 + Math.cos(b) * d, h / 2 + Math.sin(b) * d, i % 3 === 0 ? 1 : 0]); } E.sort((a, b) => a[2] < b[2] ? 1 : a[2] > b[2] ? -1 : a[1] - b[1]); for (const [x, y, k] of E) { blade(x + 12, y + 13, x + 5, y + 9, x, y + 8, 1.6, 1.3, k ? '#c09c52' : '#d8b56a'); ear(x, y + 10, -0.55 + r(-0.35, 0.35), w * r(0.19, 0.23), w * 0.074, k); } });
  cell('stubble', (w, h) => {
    for (let k = 0; k < 3; k++) for (let i = 0; i < 24; i++) { const x = (i + r(0.1, 0.9)) / 24 * w, tp = h * r(0.22, 0.5) + k * 7, l = r(-5, 5); blade(x, h + 1, x + l * 0.3, h * 0.7, x + l, tp, 2.3, 1.8, ['#a58a50', '#cdb274', '#ead7a2'][k]); if (k === 2 && R() < 0.6) { t.fillStyle = '#f3e6bd'; t.beginPath(); t.ellipse(x + l, tp, 2.2, 1.4, 0, 0, 7); t.fill(); } }
    for (let i = 0; i < 12; i++) { const x = r(0, w), y = h * r(0.7, 0.95), a = r(-0.5, 0.5); blade(x, y, x + 12 * Math.cos(a), y - 3, x + 26 * Math.cos(a), y + 26 * Math.sin(a) * 0.3, 1.4, 0.9, pick(['#ead28f', '#cbb06c'])); }
  });
  cell('straw', (w, h) => { for (let k = 0; k < 3; k++) for (let i = 0; i < 74; i++) { const x = r(0, w), l = r(-17, 17), len = h * Math.pow(R(), 0.55) * 0.97 * (1 - k * 0.08); blade(x, -2, x + l * 0.3, len * 0.5, x + l, len, k ? 1.35 : 2.1, 0.5, k > 1 ? pick(['#cdb98c', '#bfa97a', '#dccba2', '#a89468', '#b7a077']) : k ? pick(['#8f7a50', '#a08a5c']) : '#55452b'); } });

  // ---------------------------------------------------------------- corn, sunflowers, beans
  cell('corn', (w, h) => {
    const cx = w / 2; blade(cx, h + 2, cx + 2, h * 0.5, cx - 1, h * 0.12, 5, 2.2, '#5d7a30'); blade(cx - 1.5, h + 2, cx, h * 0.5, cx - 2, h * 0.14, 1.6, 0.9, '#91a852');
    const L = []; for (let i = 0; i < 9; i++) L.push([h * (0.86 - i * 0.078), i % 2 ? 1 : -1]);
    L.forEach(([y, s], i) => {
      const len = w * r(0.36, 0.48) * (1 - i * 0.035), up = h * r(0.1, 0.17), dr = h * r(-0.02, 0.12), dry = i < 2; // (the lowest have dried)
      const a = dry ? ['#7a6a34', '#a8924d', '#cdb878'] : [pick(['#365a1f', '#41672a']), pick(['#5b8432', '#6c9239']), '#a7bd66'];
      blade(cx, y, cx + s * len * 0.5, y - up * 1.5, cx + s * len, y - up * 0.3 + dr, 7.5, 0.8, a[0]); blade(cx, y - 2, cx + s * len * 0.5, y - up * 1.5 - 3, cx + s * len * 0.97, y - up * 0.3 + dr - 1, 4.4, 0.5, a[1]); blade(cx, y, cx + s * len * 0.5, y - up * 1.5, cx + s * len * 0.8, y - up * 0.75 + dr * 0.55, 0.9, 0.4, a[2]);
    });
    for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i / 8 - 0.5) * 1.3, l = h * r(0.09, 0.13); blade(cx - 1, h * 0.13, cx + Math.cos(a) * l * 0.5, h * 0.13 + Math.sin(a) * l * 0.6, cx + Math.cos(a) * l, h * 0.13 + Math.sin(a) * l, 1.8, 0.9, pick(['#cbb06a', '#b8954c', '#dcc689'])); }
    for (const [s, y] of [[1, 0.52], [-1, 0.62]]) { t.save(); t.translate(cx + s * 9, h * y); t.rotate(s * 0.35); t.fillStyle = '#4c6b28'; t.beginPath(); t.ellipse(0, 0, 8, 22, 0, 0, 7); t.fill(); t.fillStyle = '#e0b23c'; t.beginPath(); t.ellipse(1, -7, 5.6, 14, 0, 0, 7); t.fill(); t.fillStyle = '#f0cf6a'; for (let i = 0; i < 12; i++) { t.beginPath(); t.arc((i % 3 - 1) * 3, -16 + (i / 3 | 0) * 5, 1.5, 0, 7); t.fill(); } leaf(-6, 20, -1.75, 34, 8, '#5f8233', '#83a045', null); leaf(6, 20, -1.35, 32, 8, '#557a2e', '#7a9940', null); t.fillStyle = '#7c4d2a'; for (let i = 0; i < 5; i++) blade(0, -20, i - 2, -25, (i - 2) * 2.4, -31, 0.9, 0.5, '#8b5a30'); t.restore(); }
  });
  cell('cornleaf', (w, h) => { const cx = w / 2; blade(cx, h, cx + 5, h * 0.5, cx - 2, 4, w * 0.36, 1, '#3f6526'); blade(cx - 3, h, cx + 1, h * 0.5, cx - 3, 8, w * 0.22, 0.8, '#6d9239'); blade(cx, h, cx + 5, h * 0.5, cx - 2, 12, 2, 0.7, '#b3c873'); t.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 26; i++) { t.strokeStyle = R() < 0.5 ? 'rgba(30,56,18,0.35)' : 'rgba(190,206,120,0.3)'; t.lineWidth = 1; const x = r(4, w - 4); t.beginPath(); t.moveTo(x, h); t.quadraticCurveTo(x + 5, h * 0.5, cx + (x - cx) * 0.2, 4); t.stroke(); } const g = t.createLinearGradient(0, 0, 0, h * 0.3); g.addColorStop(0, 'rgba(190,164,92,0.9)'); g.addColorStop(1, 'rgba(190,164,92,0)'); t.fillStyle = g; t.fillRect(0, 0, w, h * 0.3); t.globalCompositeOperation = 'source-over'; });
  const HEART = [[-1.9, 0.62], [-1.15, 0.86], [-0.5, 0.96], [0, 1.08], [0.5, 0.96], [1.15, 0.86], [1.9, 0.62]];
  cell('sunflower', (w, h) => {
    const cx = w / 2; blade(cx, h + 2, cx + 3, h * 0.6, cx, h * 0.2, 3.6, 2.4, '#4f7030');
    for (let i = 0; i < 7; i++) { const y = h * (0.92 - i * 0.092), s = i % 2 ? 1 : -1; lobed(cx + s * 4, y, s > 0 ? r(-0.5, 0.1) : Math.PI + r(-0.1, 0.5), r(20, 27) * (1 - i * 0.05), HEART, pick(['#3d6426', '#48702b']), 'rgba(140,168,78,0.55)', '#8fa858'); }
    const fy = h * 0.17; for (let k = 0; k < 2; k++) for (let i = 0; i < 15; i++) { const a = i / 15 * 6.283 + k * 0.2; leaf(cx + Math.cos(a) * 11, fy + Math.sin(a) * 11, a, k ? 20 : 25, 6, k ? '#d99a24' : '#b67a18', k ? '#efc04a' : '#d0951f', null); }
    t.fillStyle = '#3a2412'; t.beginPath(); t.arc(cx, fy, 13.5, 0, 7); t.fill(); t.fillStyle = '#5f3f1f'; for (let i = 0; i < 26; i++) { const a = r(0, 6.28), d = Math.sqrt(R()) * 11; t.beginPath(); t.arc(cx + Math.cos(a) * d, fy + Math.sin(a) * d, 1.2, 0, 7); t.fill(); }
  });
  const LOBE5 = [[-2.1, 0.62], [-1.05, 0.9], [0, 1.12], [1.05, 0.9], [2.1, 0.62]];
  cell('beans', (w, h) => {
    const cx = w / 2; blade(cx - 3, h + 2, cx, h * 0.5, cx + 2, 3, 2.6, 1.8, '#7a5a38');
    for (let k = 0; k < 3; k++) for (let i = 0; i < 26; i++) { const y = h * r(0.07, 0.97), x = cx + Math.sin(y * 0.09 + k) * 9 + r(-14, 14) * (0.6 + y / h * 0.5), a = r(-2.6, 0.6) ; leaf(x, y, a, r(12, 19), r(6, 8.5), k > 1 ? pick(['#4d7a2f', '#5a8636']) : k ? '#3b6326' : '#28491b', k > 1 ? '#8aab4f' : k ? '#5d8536' : '#3a5e25', k > 1 ? '#a8c06a' : null, 0.45); }
    for (let i = 0; i < 9; i++) { const x = cx + r(-18, 18), y = h * r(0.2, 0.85), d = r(-3, 3); blade(x, y, x + d, y + 11, x + d * 1.6, y + 21, 2, 0.9, pick(['#9dbb55', '#86a646', '#b7c86a'])); }
    for (let i = 0; i < 9; i++) { t.fillStyle = pick(['#d8674c', '#e8e2d2']); t.beginPath(); t.arc(cx + r(-19, 19), h * r(0.08, 0.7), 2.2, 0, 7); t.fill(); }
  });

  // ---------------------------------------------------------------- hedge sprays, bushes, ivy
  const spray = (w, h, cols, n, size, deco, open = 0.5) => {
    const cx = w / 2, cy = h * 0.52, rr = w * 0.46;
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + r(-0.3, 0.3); blade(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6 + 14, cx + Math.cos(a) * rr * 0.5, cy + Math.sin(a) * rr * 0.45, cx + Math.cos(a) * rr * 0.93, cy + Math.sin(a) * rr * 0.9, 2.2, 0.8, '#4a3622'); }
    for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++) {
      const a = r(0, 6.283), q = Math.pow(R(), k > 1 ? 0.62 : open), wob = 0.82 + 0.18 * Math.sin(a * 5 + k) , d = q * rr * (k ? 0.92 : 0.86) * wob, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.96;
      const s = size * r(0.8, 1.25), dir = Math.atan2(Math.sin(a) * 0.8 - 0.55, Math.cos(a)) + r(-0.8, 0.8), C = cols[k];
      leaf(x, y, dir, s, s * 0.5, pick(C[0]), pick(C[1]), k > 1 ? C[2] : null, 0.5);
    }
    if (deco) deco(cx, cy, rr);
  };
  const HG = [[['#1b3114', '#223a17'], ['#29451c', '#24401a'], null], [['#2f5420', '#38602a'], ['#4b7630', '#416b2a'], null], [['#416d2a', '#4b7a30', '#547f33'], ['#7ba046', '#8aac50', '#6c943e'], '#9fbb68']];
  const H2 = [[['#1d3318', '#25391a'], ['#2c4620', '#30481f'], null], [['#3a5426', '#455c29'], ['#5d7433', '#566f31'], null], [['#5a7030', '#667a34', '#4f6a2e'], ['#93a04c', '#a4ab56', '#7f9442'], '#bdbf77']];
  cell('hedge0', (w, h) => spray(w, h, HG, 78, 17));
  cell('hedge1', (w, h) => spray(w, h, H2, 74, 18, (cx, cy, rr) => { for (let i = 0; i < 15; i++) { const a = r(0, 6.28), d = Math.sqrt(R()) * rr * 0.84, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d; for (let j = 0; j < 3; j++) { const bx = x + r(-5, 5), by = y + r(-5, 5); t.fillStyle = '#7a2c22'; t.beginPath(); t.arc(bx, by + 0.7, 3, 0, 7); t.fill(); t.fillStyle = '#b8493a'; t.beginPath(); t.arc(bx - 0.6, by, 2.2, 0, 7); t.fill(); } } })); // (rose hips)
  cell('hedge2', (w, h) => spray(w, h, HG, 72, 17, (cx, cy, rr) => { for (let i = 0; i < 26; i++) { const a = r(0, 6.28), d = Math.sqrt(R()) * rr * 0.9, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d; for (let j = 0; j < 5; j++) { const b = j / 5 * 6.28 + i; t.fillStyle = j % 2 ? '#e6dcc8' : '#d6c6b4'; t.beginPath(); t.ellipse(x + Math.cos(b) * 3.1, y + Math.sin(b) * 3.1, 2.7, 2, b, 0, 7); t.fill(); } t.fillStyle = '#c69a3c'; t.beginPath(); t.arc(x, y, 1.6, 0, 7); t.fill(); } })); // (may blossom)
  cell('bush', (w, h) => spray(w, h, [[['#20351a'], ['#2c4622'], null], [['#3a5a2c', '#33522a'], ['#527238'], null], [['#4f7336', '#5b7d3b'], ['#8aa35a', '#7b9850'], '#a5b776']], 62, 22));
  cell('ivy', (w, h) => {
    for (let i = 0; i < 9; i++) { const x = w * (i + 0.5) / 9 + r(-5, 5), l = h * r(0.5, 0.97); blade(x, -2, x + r(-10, 10), l * 0.5, x + r(-12, 12), l, 1.6, 0.8, '#4b3a24'); }
    for (let k = 0; k < 3; k++) for (let i = 0; i < 62; i++) { const col = i % 9, x = w * (col + 0.5) / 9 + r(-10, 10), lim = [0.94, 0.62, 0.78, 0.5, 0.98, 0.72, 0.56, 0.88, 0.66][col], y = h * Math.pow(R(), 0.85) * lim, s = r(10, 15) * (1 - 0.3 * y / h); lobed(x, y, Math.PI / 2 + r(-0.8, 0.8), s, LOBE5, k > 1 ? pick(['#3c6a34', '#47753a', '#34602f']) : k ? '#28491f' : '#1a3216', k > 1 ? 'rgba(138,170,92,0.7)' : 'rgba(70,104,50,0.5)', k > 1 ? '#a9bf82' : null); }
  });
  cell('vine', (w, h) => { // pumpkin leaves from above, tendrils, a flower
    for (let i = 0; i < 5; i++) { const a = r(0, 6.28); t.strokeStyle = '#5b7a34'; t.lineWidth = 2.4; t.beginPath(); t.moveTo(w / 2, h / 2); t.bezierCurveTo(w / 2 + Math.cos(a) * 30, h / 2 + Math.sin(a) * 30, w / 2 + Math.cos(a + 0.7) * 50, h / 2 + Math.sin(a + 0.7) * 50, w / 2 + Math.cos(a + 0.2) * 72, h / 2 + Math.sin(a + 0.2) * 72); t.stroke(); }
    const big = [[-2.3, 0.72], [-1.2, 0.92], [0, 1.02], [1.2, 0.92], [2.3, 0.72]];
    for (let k = 0; k < 2; k++) for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28 + k * 0.6 + r(-0.2, 0.2), d = k ? r(4, 24) : r(30, 38); lobed(w / 2 + Math.cos(a) * d, h / 2 + Math.sin(a) * d, a + r(-0.3, 0.3), r(31, 38), big, k ? pick(['#46702c', '#517c33']) : pick(['#2c4a1e', '#345524']), k ? 'rgba(134,164,74,0.65)' : 'rgba(82,116,48,0.55)', k ? '#aabf74' : '#6d8a48'); }
    for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28; leaf(w * 0.62 + Math.cos(a) * 2, h * 0.3 + Math.sin(a) * 2, a, 13, 6, '#c98a1e', '#e9b640', null); }
  });
  const cabbage = (dk, md, lt, rib) => (w, h) => {
    const cx = w / 2, edge = []; for (let i = 0; i <= 22; i++) { const a = -Math.PI * (0.04 + 0.92 * i / 22), rr = w * (0.46 + 0.035 * Math.sin(i * 2.1) + r(-0.012, 0.012)); edge.push([cx + Math.cos(a) * rr, h * 0.56 + Math.sin(a) * rr]); }
    const outline = k => { t.beginPath(); t.moveTo(cx - w * 0.09, h); edge.slice().reverse().forEach(([x, y]) => t.lineTo(cx + (x - cx) * k, h * 0.62 + (y - h * 0.62) * k)); t.lineTo(cx + w * 0.09, h); t.closePath(); };
    outline(1); t.fillStyle = lt; t.fill(); outline(0.93); t.fillStyle = md; t.fill(); t.save(); outline(0.93); t.clip(); const g = t.createLinearGradient(0, h, 0, h * 0.2); g.addColorStop(0, dk); g.addColorStop(1, 'rgba(0,0,0,0)'); t.fillStyle = g; t.fillRect(0, 0, w, h);
    t.strokeStyle = rib; for (let i = 0; i < 9; i++) { const a = -Math.PI * (0.1 + 0.8 * i / 8), y0 = h * (0.92 - 0.05 * (4 - Math.abs(i - 4))); t.lineWidth = i === 4 ? 6 : 2.4; t.beginPath(); t.moveTo(cx, y0); t.quadraticCurveTo(cx + Math.cos(a) * w * 0.16, h * 0.62 + Math.sin(a) * w * 0.12, cx + Math.cos(a) * w * 0.4, h * 0.56 + Math.sin(a) * w * 0.4); t.stroke(); } t.restore();
  };
  cell('cabbage', cabbage('#33552f', '#5f8a4c', '#93b070', '#b9cb94')); cell('cabbage2', cabbage('#2f2232', '#574054', '#86707c', '#b098a4'));

  // ---------------------------------------------------------------- grass, flowers, weeds, twigs
  const tuft = (w, h, n, cols, spread, tall) => { for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++) { const f = (i + R()) / n * 2 - 1, bx = w / 2 + f * w * 0.16, l = h * tall * r(0.62, 1) * (1 - 0.3 * f * f), ex = bx + f * w * spread + r(-8, 8), ey = h - l; blade(bx, h + 2, bx + (ex - bx) * 0.25, h - l * 0.62, ex, ey, 2.7, 0.5, pick(cols[k])); } };
  const GC = [['#2b421a', '#32491d'], ['#48662a', '#54712d'], ['#6f8f3a', '#86a146', '#7b9840']], DC = [['#4b4221', '#554a26'], ['#7d6c38', '#877644'], ['#a9955a', '#b9a566', '#9a8a4e']];
  cell('grass0', (w, h) => tuft(w, h, 11, GC, 0.34, 0.92)); cell('grass1', (w, h) => tuft(w, h, 11, DC, 0.36, 0.94));
  const bloom = (x, y, s, petal, eye, n = 6) => { for (let i = 0; i < n; i++) { const a = i / n * 6.283 + x; t.fillStyle = petal; t.beginPath(); t.ellipse(x + Math.cos(a) * s, y + Math.sin(a) * s, s * 0.85, s * 0.55, a, 0, 7); t.fill(); } t.fillStyle = eye; t.beginPath(); t.arc(x, y, s * 0.6, 0, 7); t.fill(); };
  cell('flowers0', (w, h) => { tuft(w, h, 9, GC, 0.32, 0.72); for (let i = 0; i < 9; i++) { const x = w * r(0.14, 0.86), y = h * r(0.12, 0.5); blade(w / 2 + (x - w / 2) * 0.3, h, w / 2 + (x - w / 2) * 0.6, h * 0.6, x, y, 1.4, 1, '#5c7c34'); bloom(x, y, 5.2, i % 3 ? '#e4ddcb' : '#dcb345', i % 3 ? '#cf9b2e' : '#9a6420', 7); } });
  cell('flowers1', (w, h) => { tuft(w, h, 9, GC, 0.3, 0.66); for (let i = 0; i < 8; i++) { const x = w * r(0.14, 0.86), y = h * r(0.08, 0.4); blade(w / 2 + (x - w / 2) * 0.3, h, w / 2 + (x - w / 2) * 0.7, h * 0.6, x, y, 1.4, 1, '#54743a'); for (let j = 0; j < 8; j++) { t.fillStyle = pick(['#8a6bb0', '#a688c6', '#73559a']); t.beginPath(); t.ellipse(x + (j % 2 ? 2.6 : -2.6), y + j * 3.4, 3, 2.3, 0, 0, 7); t.fill(); } } });
  cell('heather', (w, h) => { tuft(w, h, 8, [['#3a3a26'], ['#5a5636'], ['#777044', '#6a6a3e']], 0.36, 0.6); for (let i = 0; i < 60; i++) { t.fillStyle = pick(['#8c5f86', '#a77ba0', '#6f4a6e']); t.beginPath(); t.arc(w / 2 + r(-0.4, 0.4) * w, h * r(0.2, 0.62), r(1.6, 2.8), 0, 7); t.fill(); } });
  cell('weeds', (w, h) => { for (let k = 0; k < 3; k++) for (let i = 0; i < 9; i++) { const f = (i + R()) / 9 * 2 - 1, a = -Math.PI / 2 + f * 1.25, l = w * r(0.32, 0.46) * (1 - k * 0.12); leaf(w / 2 + f * 9, h - 2, a, l, l * 0.24, k > 1 ? '#587c36' : k ? '#40612a' : '#2a431d', k > 1 ? '#93ac58' : '#5f8038', k > 1 ? '#aabd74' : null, 0.42); } });
  cell('fern', (w, h) => { for (let k = 0; k < 2; k++) for (let i = 0; i < 9; i++) { const f = (i + 0.5) / 9 * 2 - 1, ex = w / 2 + f * w * 0.46, ey = h * (0.16 + 0.5 * f * f + k * 0.08), n = 13; for (let j = 1; j < n; j++) { const u = j / n, x = w / 2 + (ex - w / 2) * u, y = h - (h - ey) * Math.sin(u * 1.5) * 1.0; const l = 17 * (1 - u * 0.75); for (const s of [-1, 1]) leaf(x, y, (f > 0 ? 0 : Math.PI) + (f > 0 ? 1 : -1) * (-0.75 + u * 0.9) + s * 1.05, l, l * 0.24, k ? '#4d7a35' : '#2f5122', k ? '#8bb05a' : '#4a7030', null, 0.45); } } });
  const branch = (x, y, a, l, w0, d, cs) => { const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l; blade(x, y, (x + ex) / 2 + r(-4, 4), (y + ey) / 2 + r(-4, 4), ex, ey, w0, w0 * 0.6, cs); if (d > 0) for (let i = 0; i < 2 + (R() < 0.4 ? 1 : 0); i++) branch(ex, ey, a + r(-0.75, 0.75), l * r(0.6, 0.85), w0 * 0.6, d - 1, cs); };
  cell('twigs', (w, h) => { for (let i = 0; i < 6; i++) branch(w * r(0.35, 0.65), h, -Math.PI / 2 + (i / 5 - 0.5) * 1.7, h * 0.27, 2.6, 3, pick(['#4a3a28', '#5d4a34', '#3b2e20'])); });
  cell('brush', (w, h) => { for (let i = 0; i < 26; i++) branch(w * (i + R()) / 26, h, -Math.PI / 2 + r(-0.9, 0.9), h * 0.3, 1.9, 2, pick(['#4a3a28', '#5d4a34', '#3b2e20'])); for (let i = 0; i < 40; i++) leaf(r(0, w), h * r(0.3, 0.95), r(0, 6.28), r(6, 10), 3.4, pick(['#5b5a2c', '#6e5a2e', '#4a5526']), pick(['#8a8344', '#9a7a40', '#6d7a38']), null); });
  cell('verge', (w, h) => { for (let k = 0; k < 3; k++) for (let i = 0; i < 40; i++) { const x = (i + R()) / 40 * w, l = h * r(0.45, 0.95) * (1 - 0.12 * k), d = r(-14, 14); blade(x, h + 1, x + d * 0.25, h - l * 0.6, x + d, h - l, 2.3, 0.5, pick(GC[k])); } });
  cell('deadleaf', (w, h) => { for (let k = 0; k < 2; k++) for (let i = 0; i < 24; i++) leaf(w * r(0.1, 0.9), h * r(0.12, 0.9), r(0, 6.28), r(10, 16), 6, pick(['#5a4526', '#6e5226', '#4a3b22']), pick(['#a3803f', '#8c6a34', '#b5913f']), '#4b3820'); });
  cell('grapes', (w, h) => { for (let i = 0; i < 13; i++) lobed(w * r(0.18, 0.82), h * r(0.12, 0.6), r(0.6, 2.5), r(17, 23), LOBE5, pick(['#3d6428', '#4b752f', '#2d4c20']), 'rgba(132,162,72,0.6)', '#9db46a'); for (const [x, y] of [[0.32, 0.5], [0.66, 0.56]]) for (let j = 0; j < 17; j++) { const q = j / 17, a = j * 2.4; const gx = w * x + Math.cos(a) * 11 * (1 - q), gy = h * y + q * 40; t.fillStyle = '#38224a'; t.beginPath(); t.arc(gx, gy, 5, 0, 7); t.fill(); t.fillStyle = '#6b4a86'; t.beginPath(); t.arc(gx - 1.2, gy - 1.3, 2.8, 0, 7); t.fill(); } });

  // ---------------------------------------------------------------- solids
  const speck = (w, h, n, a, b, al, s = 2) => { for (let i = 0; i < n; i++) { t.fillStyle = grey(R() < 0.5 ? a : b, al * R()); t.beginPath(); t.ellipse(r(0, w), r(0, h), s * r(0.4, 1.6), s * r(0.3, 1), r(0, 3), 0, 7); t.fill(); } };
  cell('planks', (w, h) => { // four boards along u, worn at their edges
    const n = 4, bh = h / n; for (let i = 0; i < n; i++) {
      const v = r(-9, 9), y = i * bh; t.fillStyle = hex(150 + v, 124 + v, 96 + v); t.fillRect(0, y, w, bh);
      for (let j = 0; j < 26; j++) { const yy = y + r(2, bh - 2), d = r(-3, 3); t.strokeStyle = R() < 0.62 ? `rgba(70,50,32,${r(0.12, 0.42)})` : `rgba(214,192,160,${r(0.1, 0.35)})`; t.lineWidth = r(0.6, 1.8); t.beginPath(); t.moveTo(r(-40, w * 0.6), yy); t.bezierCurveTo(w * 0.3, yy + d, w * 0.6, yy - d, r(w * 0.4, w + 40), yy + d); t.stroke(); }
      if (R() < 0.75) { const kx = r(20, w - 20), ky = y + bh * r(0.35, 0.65); t.fillStyle = 'rgba(64,42,26,0.75)'; t.beginPath(); t.ellipse(kx, ky, 5, 3.2, 0, 0, 7); t.fill(); t.strokeStyle = 'rgba(86,62,40,0.6)'; t.lineWidth = 1.2; t.beginPath(); t.ellipse(kx, ky, 9, 5.4, 0, 0, 7); t.stroke(); }
      t.fillStyle = 'rgba(224,204,172,0.5)'; t.fillRect(0, y + 1.8, w, 1.8); t.fillStyle = 'rgba(40,27,17,0.9)'; t.fillRect(0, y + bh - 2.4, w, 3.4);
      const jx = r(40, w - 40); t.fillStyle = 'rgba(40,27,17,0.85)'; t.fillRect(jx, y, 2.4, bh); for (const o of [-7, 9]) for (const f of [0.28, 0.72]) { t.fillStyle = '#3c332c'; t.beginPath(); t.arc(jx + o, y + bh * f, 1.9, 0, 7); t.fill(); }
    }
  });
  cell('bark', (w, h) => { // split timber along u: a rail, a post, a beam
    t.fillStyle = '#8a7258'; t.fillRect(0, 0, w, h);
    for (let j = 0; j < 90; j++) { const y = r(0, h), d = r(-4, 4); t.strokeStyle = R() < 0.55 ? `rgba(56,40,26,${r(0.15, 0.6)})` : `rgba(206,184,152,${r(0.12, 0.45)})`; t.lineWidth = r(0.7, 2.6); t.beginPath(); t.moveTo(r(-60, w * 0.7), y); t.bezierCurveTo(w * 0.3, y + d, w * 0.6, y - d, r(w * 0.3, w + 60), y + d); t.stroke(); }
    for (let i = 0; i < 5; i++) { const x = r(10, w - 60), y = r(8, h - 8); t.fillStyle = 'rgba(38,26,17,0.8)'; t.beginPath(); t.ellipse(x, y, r(14, 30), 1.7, r(-0.04, 0.04), 0, 7); t.fill(); }
  });
  cell('logend', (w, h) => { t.fillStyle = '#5a4430'; t.fillRect(0, 0, w, h); t.fillStyle = '#b9986a'; t.beginPath(); t.arc(w / 2, h / 2, w * 0.42, 0, 7); t.fill(); for (let i = 1; i < 6; i++) { t.strokeStyle = i % 2 ? 'rgba(112,82,50,0.8)' : 'rgba(214,186,140,0.7)'; t.lineWidth = 2; t.beginPath(); t.arc(w / 2 + 1.5, h / 2 - 1, w * 0.42 * i / 6, 0, 7); t.stroke(); } for (let i = 0; i < 4; i++) { const a = r(0, 6.28); t.strokeStyle = 'rgba(74,50,30,0.8)'; t.lineWidth = 1.4; t.beginPath(); t.moveTo(w / 2, h / 2); t.lineTo(w / 2 + Math.cos(a) * w * 0.38, h / 2 + Math.sin(a) * w * 0.38); t.stroke(); } });
  cell('white', (w, h) => { t.fillStyle = '#e6e6e6'; t.fillRect(0, 0, w, h); });
  cell('iron', (w, h) => { t.fillStyle = '#b4b4b4'; t.fillRect(0, 0, w, h); speck(w, h, 40, 70, 230, 0.5, 2); });
  cell('thatch', (w, h) => { // two courses of straw, the lower edge of each ragged over the next
    t.fillStyle = '#8c743f'; t.fillRect(0, 0, w, h);
    for (const [y0, y1] of [[h * 0.5, h * 1.06], [-h * 0.06, h * 0.56]]) {
      const g = t.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#9c8146'); g.addColorStop(0.5, '#bd9d5c'); g.addColorStop(1, '#d0b06c'); t.fillStyle = g; t.fillRect(0, y0, w, (y1 - y0) * 0.86);
      for (let i = 0; i < 230; i++) { const x = r(-4, w + 4), a = y0 + r(-0.05, 0.55) * (y1 - y0), b = a + (y1 - y0) * r(0.3, 0.62), d = r(-5, 5); blade(x, a, x + d * 0.4, (a + b) / 2, x + d, Math.min(b, y1 + r(-9, 3)), 1.7, 0.9, pick(['#dcc07c', '#ccac68', '#b39352', '#967a42', '#e6d094', '#c2a25c'])); }
    }
    t.fillStyle = 'rgba(40,28,10,0.35)'; for (let i = 0; i < 60; i++) t.fillRect(i / 60 * w, h * 0.55 + r(-2, 5), w / 60 * r(0.4, 1), r(2, 6));
  });
  const stone = (w, h, v, crack) => {
    t.fillStyle = grey(74); t.fillRect(0, 0, w, h); const e = 5;
    t.beginPath(); t.moveTo(e + 8, e); t.lineTo(w - e - 9, e + 1); t.quadraticCurveTo(w - e, e, w - e, e + 11); t.lineTo(w - e - 1, h - e - 10); t.quadraticCurveTo(w - e, h - e, w - e - 12, h - e); t.lineTo(e + 10, h - e - 1); t.quadraticCurveTo(e, h - e, e, h - e - 12); t.lineTo(e + 1, e + 10); t.quadraticCurveTo(e, e, e + 8, e); t.closePath();
    t.fillStyle = grey(v); t.fill(); t.save(); t.clip();
    t.strokeStyle = grey(238, 0.85); t.lineWidth = 9; t.stroke(); t.strokeStyle = grey(110, 0.45); t.lineWidth = 4; t.stroke(); // (a worn, paler rim)
    for (let i = 0; i < 16; i++) { t.fillStyle = grey(R() < 0.5 ? v - 26 : v + 18, 0.3); t.beginPath(); t.ellipse(r(0, w), r(0, h), r(8, 30), r(5, 14), r(0, 3), 0, 7); t.fill(); }
    speck(w, h, 150, 96, 244, 0.5, 2.2);
    for (let i = 0; i < crack; i++) { let x = r(10, w - 10), y = r(0, 1) < 0.5 ? 0 : h, a = y ? -Math.PI / 2 : Math.PI / 2; t.strokeStyle = grey(66, 0.8); t.lineWidth = 2; t.beginPath(); t.moveTo(x, y); for (let j = 0; j < 5; j++) { a += r(-0.7, 0.7); x += Math.cos(a) * 13; y += Math.sin(a) * 13; t.lineTo(x, y); } t.stroke(); }
    for (let i = 0; i < 7; i++) { const x = r(8, w - 8), y = r(8, h - 8), s = r(4, 9); t.fillStyle = pick(['rgba(150,158,112,0.55)', 'rgba(176,158,96,0.45)', 'rgba(132,146,104,0.5)']); for (let j = 0; j < 7; j++) { t.beginPath(); t.arc(x + r(-s, s), y + r(-s, s) * 0.7, r(1, 3.4), 0, 7); t.fill(); } } // lichen
    t.restore();
  };
  cell('stone0', (w, h) => stone(w, h, 186, 1)); cell('stone1', (w, h) => stone(w, h, 172, 2)); cell('stone2', (w, h) => stone(w, h, 198, 0)); cell('slab', (w, h) => stone(w, h, 180, 3));
  cell('rubble', (w, h) => { t.fillStyle = grey(70); t.fillRect(0, 0, w, h); for (let j = 0; j < 7; j++) for (let i = -1; i < 7; i++) { const x = (i + (j % 2) * 0.5) * w / 6 + r(-3, 3), y = j * h / 7 + r(-2, 2), v = r(140, 205); t.fillStyle = grey(v); t.beginPath(); t.ellipse(x + w / 12, y + h / 14, w / 13.2 * r(0.9, 1.12), h / 16 * r(0.9, 1.1), r(-0.12, 0.12), 0, 7); t.fill(); t.fillStyle = grey(236, 0.4); t.beginPath(); t.ellipse(x + w / 12 - 1.5, y + h / 14 - 2, w / 20, h / 30, 0, 0, 7); t.fill(); } });
  cell('plaster', (w, h) => { t.fillStyle = grey(206); t.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { t.fillStyle = grey(R() < 0.5 ? 176 : 226, 0.25); t.beginPath(); t.ellipse(r(0, w), r(0, h), r(6, 24), r(3, 9), r(-0.4, 0.4), 0, 7); t.fill(); } speck(w, h, 90, 120, 240, 0.4, 1.8); });
  cell('cloth', (w, h) => { t.fillStyle = grey(214); t.fillRect(0, 0, w, h); for (let i = 0; i < 9; i++) { const x = (i + r(0.2, 0.8)) * w / 9; const g = t.createLinearGradient(x - 9, 0, x + 9, 0); g.addColorStop(0, grey(120, 0)); g.addColorStop(0.5, grey(120, 0.42)); g.addColorStop(1, grey(120, 0)); t.fillStyle = g; t.fillRect(x - 9, 0, 18, h); t.fillStyle = grey(240, 0.4); t.fillRect(x + 7, 0, 2.5, h); } t.strokeStyle = grey(130, 0.8); t.lineWidth = 2; t.setLineDash([5, 4]); t.strokeRect(5, 5, w - 10, h - 10); t.setLineDash([]); });
  cell('quilt', (w, h) => { const n = 4; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { t.fillStyle = (i + j) % 2 ? grey(218) : pick([grey(150), grey(168), grey(134)]); t.fillRect(i * w / n, j * h / n, w / n, h / n); t.strokeStyle = grey(100, 0.7); t.lineWidth = 1.4; t.setLineDash([4, 3]); t.strokeRect(i * w / n + 2.5, j * h / n + 2.5, w / n - 5, h / n - 5); } t.setLineDash([]); });
  cell('hide', (w, h) => { t.fillStyle = '#a58a66'; t.fillRect(0, 0, w, h); for (let i = 0; i < 26; i++) { t.fillStyle = pick(['rgba(92,68,44,0.35)', 'rgba(196,170,130,0.35)', 'rgba(70,50,32,0.3)']); t.beginPath(); t.ellipse(r(0, w), r(0, h), r(8, 24), r(5, 13), r(0, 3), 0, 7); t.fill(); } t.strokeStyle = 'rgba(60,40,24,0.8)'; t.lineWidth = 1.6; for (let x = 6; x < w; x += 9) { t.beginPath(); t.moveTo(x, h * 0.5 - 4); t.lineTo(x + 3, h * 0.5 + 4); t.stroke(); } });
  cell('shingle', (w, h) => { t.fillStyle = grey(70); t.fillRect(0, 0, w, h); for (let j = 4; j >= 0; j--) for (let i = -1; i < 6; i++) { const x = (i + (j % 2) * 0.5) * w / 5, y = (j - 0.25) * h / 4.4, v = r(140, 200); t.fillStyle = grey(56); t.fillRect(x, y, w / 5, h / 3.1); t.fillStyle = grey(v); t.fillRect(x + 1.5, y - 2, w / 5 - 3, h / 3.3); t.fillStyle = grey(232, 0.4); t.fillRect(x + 2, y + h / 3.3 - 6, w / 5 - 4, 3); } speck(w, h, 70, 80, 235, 0.4, 2); });
  cell('rind', (w, h) => { t.fillStyle = grey(206); t.fillRect(0, 0, w, h); for (let i = 0; i < 34; i++) { t.strokeStyle = grey(R() < 0.5 ? 170 : 232, 0.35); t.lineWidth = r(1, 4); const x = r(0, w); t.beginPath(); t.moveTo(x, 0); t.quadraticCurveTo(x + r(-6, 6), h / 2, x, h); t.stroke(); } speck(w, h, 40, 150, 244, 0.4, 1.8); });
  // lit windows (glowing: vertex flag 2): warm panes behind dark bars
  const lit = (w, h) => { const g = t.createRadialGradient(w * 0.5, h * 0.58, 4, w * 0.5, h * 0.55, h * 0.62); g.addColorStop(0, '#ffdf9a'); g.addColorStop(0.45, '#f3b45a'); g.addColorStop(1, '#b4632a'); t.fillStyle = g; t.fillRect(0, 0, w, h); };
  const bars = (w, h, f) => { t.strokeStyle = '#2a1a0e'; f(w, h); };
  cell('win0', (w, h) => { lit(w, h); bars(w, h, () => { t.lineWidth = 9; t.strokeRect(2, 2, w - 4, h - 4); t.lineWidth = 6; t.beginPath(); t.moveTo(w / 2, 0); t.lineTo(w / 2, h); t.stroke(); t.lineWidth = 4; for (const y of [0.34, 0.66]) { t.beginPath(); t.moveTo(0, h * y); t.lineTo(w, h * y); t.stroke(); } }); });
  cell('win1', (w, h) => { t.beginPath(); t.moveTo(2, h); t.lineTo(2, h * 0.5); t.quadraticCurveTo(4, h * 0.2, w / 2, 2); t.quadraticCurveTo(w - 4, h * 0.2, w - 2, h * 0.5); t.lineTo(w - 2, h); t.closePath(); t.save(); t.clip(); lit(w, h); t.strokeStyle = '#33302a'; t.lineWidth = 3; for (let i = -6; i < 8; i++) { t.beginPath(); t.moveTo(i * 22, 0); t.lineTo(i * 22 + h * 0.75, h); t.stroke(); t.beginPath(); t.moveTo(i * 22 + 20, 0); t.lineTo(i * 22 + 20 - h * 0.75, h); t.stroke(); } t.lineWidth = 6; t.beginPath(); t.moveTo(w / 2, 0); t.lineTo(w / 2, h); t.stroke(); t.restore(); t.lineWidth = 9; t.strokeStyle = '#33302a'; t.stroke(); });
  cell('win2', (w, h) => { t.beginPath(); t.arc(w / 2, h / 2, w * 0.47, 0, 7); t.save(); t.clip(); lit(w, h); t.strokeStyle = '#2a1f16'; t.lineWidth = 6; for (const a of [0, 1.571]) { t.beginPath(); t.moveTo(w / 2 - Math.cos(a) * w, h / 2 - Math.sin(a) * h); t.lineTo(w / 2 + Math.cos(a) * w, h / 2 + Math.sin(a) * h); t.stroke(); } t.restore(); t.lineWidth = 9; t.strokeStyle = '#2a1f16'; t.stroke(); });
  cell('win3', (w, h) => { lit(w, h); bars(w, h, () => { t.lineWidth = 12; t.strokeRect(2, 2, w - 4, h - 4); t.lineWidth = 7; for (const x of [0.3, 0.55, 0.76]) { t.beginPath(); t.moveTo(w * x, 0); t.lineTo(w * (x + 0.04), h); t.stroke(); } }); });
  cell('glass', (w, h) => { const G = t.createLinearGradient(0, 0, w, 0); G.addColorStop(0, 'rgb(188,136,70)'); G.addColorStop(0.5, 'rgb(244,212,146)'); G.addColorStop(1, 'rgb(188,136,70)'); t.fillStyle = G; t.fillRect(0, 0, w, h); t.strokeStyle = 'rgba(255,246,220,0.6)'; t.lineWidth = 4; t.beginPath(); t.moveTo(w * 0.24, h * 0.8); t.lineTo(w * 0.42, h * 0.2); t.stroke(); }); // (the milky amber glass of the lamps)
  cell('fleece', (w, h) => { t.fillStyle = grey(178); t.fillRect(0, 0, w, h); for (let i = 0; i < 420; i++) { const x = r(-4, w + 4), y = r(-4, h + 4), q = r(3.5, 7), a = r(0, 6.28); t.fillStyle = grey(r(176, 238), 0.92); t.beginPath(); t.arc(x, y, q, 0, 7); t.fill(); t.lineWidth = 1.5; t.strokeStyle = grey(112, 0.6); t.beginPath(); t.arc(x, y, q, a, a + 3.6); t.stroke(); t.strokeStyle = grey(250, 0.55); t.beginPath(); t.arc(x, y, q * 0.5, a + 2.8, a + 5.8); t.stroke(); } }); // (curls of wool)

  // ---------------------------------------------------------------- the works of war (warworks.js): dug earth, wicker, rusty sheet iron, a camouflage net, a church window
  cell('soil', (w, h) => { t.fillStyle = grey(168); t.fillRect(0, 0, w, h); for (let i = 0; i < 150; i++) { const x = r(0, w), y = r(0, h), s = r(2, 8), v = r(120, 214); t.fillStyle = grey(74, 0.55); t.beginPath(); t.ellipse(x + 1.2, y + 1.8, s, s * 0.72, r(0, 3), 0, 7); t.fill(); t.fillStyle = grey(v); t.beginPath(); t.ellipse(x, y, s, s * 0.7, r(0, 3), 0, 7); t.fill(); t.fillStyle = grey(240, 0.3); t.beginPath(); t.ellipse(x - s * 0.2, y - s * 0.25, s * 0.5, s * 0.28, 0, 0, 7); t.fill(); } for (let i = 0; i < 16; i++) { t.strokeStyle = pick(['rgba(214,196,150,0.7)', 'rgba(60,46,32,0.7)']); t.lineWidth = 1.4; const x = r(0, w), y = r(0, h); t.beginPath(); t.moveTo(x, y); t.lineTo(x + r(-12, 12), y + r(-6, 6)); t.stroke(); } });
  cell('wicker', (w, h) => { t.fillStyle = '#3a2a1a'; t.fillRect(0, 0, w, h); const n = 6, m = 8; for (let j = 0; j < m; j++) for (let i = -1; i <= n; i++) { const x = (i + (j % 2) * 0.5) * w / n, y = (j + 0.5) * h / m, c = r(-14, 14); t.fillStyle = hex(150 + c, 116 + c, 74 + c); t.beginPath(); t.ellipse(x + w / n / 2, y, w / n * 0.56, h / m * 0.46, 0, 0, 7); t.fill(); t.fillStyle = 'rgba(226,196,146,0.55)'; t.beginPath(); t.ellipse(x + w / n / 2, y - 1.4, w / n * 0.4, 1.3, 0, 0, 7); t.fill(); } });
  cell('rust', (w, h) => { t.fillStyle = grey(190); t.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { t.fillStyle = pick(['rgba(120,62,30,0.5)', 'rgba(70,44,30,0.45)', 'rgba(228,220,208,0.4)', 'rgba(150,84,42,0.5)']); t.beginPath(); t.ellipse(r(0, w), r(0, h), r(3, 11), r(2, 7), r(0, 3), 0, 7); t.fill(); } for (let i = 0; i < 9; i++) { const x = r(0, w), y = r(0, h * 0.5); t.fillStyle = 'rgba(96,48,24,0.4)'; t.fillRect(x, y, r(1.4, 3), r(14, 34)); } speck(w, h, 60, 60, 240, 0.5, 1.6); });
  cell('net', (w, h) => { t.strokeStyle = '#4a452e'; t.lineWidth = 2.2; for (let i = -4; i < 14; i++) { t.beginPath(); t.moveTo(i * 13, 0); t.lineTo(i * 13 + h, h); t.stroke(); t.beginPath(); t.moveTo(i * 13 + h, 0); t.lineTo(i * 13, h); t.stroke(); } for (let i = 0; i < 74; i++) { const x = r(4, w - 4), y = r(3, h - 3), a = r(0, 6.28), l = r(9, 17); leaf(x, y, a, l, l * 0.34, pick(['#4a4d2a', '#5b5a33', '#6a5f38', '#3c4426']), pick(['#6f7340', '#84804a', '#8f8252', '#5a6536']), null, 0.5); } });
  cell('vitrail', (w, h) => { t.fillStyle = '#14110f'; t.fillRect(0, 0, w, h); const n = 8, m = 5, C = ['#c98a2c', '#7a2f6a', '#2f7a58', '#d8b04a', '#8a3a2a', '#3a5f7a', '#b9c05a', '#5a3a86']; for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const x = (i + (j % 2) * 0.5) * w / n - w / n / 4, y = j * h / m, c = pick(C); t.fillStyle = c; t.beginPath(); t.moveTo(x + w / n / 2, y + 1.6); t.lineTo(x + w / n - 1.6, y + h / m / 2); t.lineTo(x + w / n / 2, y + h / m - 1.6); t.lineTo(x + 1.6, y + h / m / 2); t.closePath(); t.fill(); t.fillStyle = pick(C); t.beginPath(); t.arc(x + w / n, y + h / m, 2.6, 0, 7); t.fill(); } t.strokeStyle = '#14110f'; t.lineWidth = 3; t.strokeRect(1, 1, w - 2, h - 2); });

  // ---------------------------------------------------------------- to a texture. What a cut-out leaves open takes the colour of what
  // is painted near it, so no dark rim comes in with the smaller sizes
  const im = t.getImageData(0, 0, FA, FA), d = im.data, B = 8;
  for (const k in CELLS) {
    const [x0, y0, w, h, s] = CELLS[k]; if (s) continue;
    const bx = Math.ceil(w / B), by = Math.ceil(h / B), S = new Float32Array(bx * by * 4), T = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y0 + y) * FA + x0 + x) * 4, a = d[i + 3]; if (!a) continue; const q = (((y / B) | 0) * bx + ((x / B) | 0)) * 4; S[q] += d[i] * a; S[q + 1] += d[i + 1] * a; S[q + 2] += d[i + 2] * a; S[q + 3] += a; T[0] += d[i] * a; T[1] += d[i + 1] * a; T[2] += d[i + 2] * a; T[3] += a; }
    const N1 = new Float32Array(bx * by * 3);
    for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) { let a = 0, p = [0, 0, 0]; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= bx || Y >= by) continue; const q = (Y * bx + X) * 4; p[0] += S[q]; p[1] += S[q + 1]; p[2] += S[q + 2]; a += S[q + 3]; } const e = T[3] * 0.0005 + 1; for (let c = 0; c < 3; c++) N1[(y * bx + x) * 3 + c] = (p[c] + T[c] / T[3] * e) / (a + e); }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y0 + y) * FA + x0 + x) * 4, a = d[i + 3]; if (a > 200) continue; const q = (((y / B) | 0) * bx + ((x / B) | 0)) * 3, f = a / 255; for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * f + N1[q + c] * (1 - f); }
  }
  return new Uint8Array(d.buffer.slice(0));
}

let tex = null;
export function farmAtlas() {
  if (tex) return tex;
  tex = new THREE.DataTexture(paintAtlas(), FA, FA, THREE.RGBAFormat); tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  onLeaves(scanned); return tex;
}
// the scanned leaves and twigs (leafpaint.js), once they are in, take the place of the painted ones of hedges and bushes: their light and dark, in a hedge's own greens (GREENS: from its dark heart to its tips)
const GREENS = [[15, 26, 19], [38, 55, 36], [74, 94, 54], [138, 149, 90]], FROM = { hedge0: ['broad0', 1], hedge1: ['broad2', 0.94], hedge2: ['broad1', 1.06], bush: ['oak0', 0.9], twigs: ['twig0', 0], deadleaf: ['rust0', 0] };
async function scanned(L) {
  const d = tex.image.data;
  for (const [k, [from, tint]] of Object.entries(FROM)) {
    await new Promise(go => setTimeout(go)); // (one at a time, so that no picture waits for them)
    const [x0, y0, w, h] = CELLS[k], [u0, v0, fw, fh] = LEAF[from];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0; for (const e of [0.25, 0.75]) for (const f of [0.25, 0.75]) { const q = ((v0 + Math.min(fh - 1, Math.floor((y + e) / h * fh))) * SHEET + u0 + Math.min(fw - 1, Math.floor((x + f) / w * fw))) * 4, p = L[q + 3] + 1; r += L[q] * p; g += L[q + 1] * p; b += L[q + 2] * p; a += p; n++; }
      r /= a; g /= a; b /= a; const i = ((y0 + y) * FA + x0 + x) * 4; if (tint) { const l = Math.max(0, Math.min(2.999, ((r * 0.3 + g * 0.59 + b * 0.11) * tint / 255 - 0.26) / 0.2)), j = l | 0, t = l - j, A = GREENS[j], B = GREENS[j + 1], old = r > g * 1.12 ? 1 : 0; r = A[0] + (B[0] - A[0]) * t + old * 34; g = A[1] + (B[1] - A[1]) * t + old * 6; b = A[2] + (B[2] - A[2]) * t; }
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = Math.min(255, (a / n - 1) * 1.1);
    }
  }
  tex.needsUpdate = true;
}
