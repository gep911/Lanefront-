// The ground as the stage of a battle. From where a battle is watched the meadow was a blurred green-brown wash (a reviewer who saw our
// fights beside Legion TD 2's, not told which was whose, GEP 2026-12-26). Here it gets:
//   - painted patterns that stay sharp at that distance: tufts of grass, earth with clods and ruts, wind-blown snow, cracked badland.
//     Four pictures in the four channels of one texture, drawn when the game starts; the one that suits the ground's own colour (land,
//     field, yard) shades it, laid twice at two sizes and angles, so no tile is seen beside itself. Lush and bare grass meet in crisp,
//     tufted edges instead of a soft fade.
//   - wear: where armies walk, the ground wears. Trails run out from the bases, and the field where they meet is churned to mud. A coarse
//     map of the lane (a cell every 4 px) that the units you see tread down; a match that is loaded half-way (a reconnect, a snapshot)
//     starts with the trails its age would have left.
// View only: the sim knows nothing of it.
import * as THREE from 'three/webgpu';
import { texture, attribute, normalWorld, cameraPosition, positionWorld, length, vec2, vec3, vec4, dFdx, dFdy, float, mix, smoothstep, step, dot, max, min, clamp, uniform, sin, abs, fract } from 'three/tsl';
import { SUN } from './sky.js';
import { rng } from './kit.js';

const N = 1024, SIZE = 150, K = N / SIZE; // the picture's pixels, the ground it covers (px of the lane), pixels a px
const CELL = 4, TREAD_T = 0.2; // the wear map's cells; seconds between two treads
const clamp1 = v => v < 0 ? 0 : v > 1 ? 1 : v;

// ---------------------------------------------------------------- the patterns (grey 128 = the ground's own colour; darker, paler)
function canvas() { const c = document.createElement('canvas'); c.width = c.height = N; const t = c.getContext('2d', { willReadFrequently: true }); t.fillStyle = '#808080'; t.fillRect(0, 0, N, N); return t; }
// draws f at x, y and again across every edge it reaches over, so the picture tiles
function wrap(t, x, y, r, f) {
  for (const ox of [0, x < r ? N : x > N - r ? -N : null]) for (const oy of [0, y < r ? N : y > N - r ? -N : null]) { if (ox === null || oy === null) continue; t.save(); t.translate(x + ox, y + oy); f(t); t.restore(); }
}
const grey = (v, a) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;
function blots(t, R, n, r0, r1, a) { // soft light and dark swathes
  for (let i = 0; i < n; i++) { const r = (r0 + R() * (r1 - r0)) * K, v = R() < 0.5 ? 0 : 255, k = a * (0.4 + 0.6 * R()); wrap(t, R() * N, R() * N, r, t => { const g = t.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, grey(v, k)); g.addColorStop(1, grey(v, 0)); t.fillStyle = g; t.fillRect(-r, -r, r * 2, r * 2); }); }
}
// --- by hand, dot by dot (a picture N x N of heights, that tiles): quicker than a canvas and every blade its own
const M1 = N - 1, sm3 = v => v * v * (3 - 2 * v);
// a slow noise that tiles, m patches across, 0..1. row(y): all of one row at once, for loops over every dot (the row is written over by the next)
function patches(R, m, m2 = m) {
  const g = Float32Array.from({ length: m * m2 }, () => R()), I = new Uint16Array(N), J = new Uint16Array(N), W = new Float32Array(N), L = new Float32Array(m), O = new Float32Array(N);
  for (let x = 0; x < N; x++) { const u = x / N * m, i = Math.floor(u); I[x] = i; J[x] = (i + 1) % m; W[x] = sm3(u - i); }
  const f = (x, y) => { const u = x / N * m, v = y / N * m2, i = Math.floor(u), j = Math.floor(v), p = sm3(u - i), q = sm3(v - j), a = ((i % m) + m) % m, b = (a + 1) % m, c = (((j % m2) + m2) % m2) * m, d = ((((j + 1) % m2) + m2) % m2) * m; return (g[c + a] * (1 - p) + g[c + b] * p) * (1 - q) + (g[d + a] * (1 - p) + g[d + b] * p) * q; };
  f.row = y => { const v = y / N * m2, j = Math.floor(v), q = sm3(v - j), c = j * m, d = ((j + 1) % m2) * m; for (let i = 0; i < m; i++) L[i] = g[c + i] * (1 - q) + g[d + i] * q; for (let x = 0; x < N; x++) { const a = L[I[x]]; O[x] = a + (L[J[x]] - a) * W[x]; } return O; };
  return f;
}
// one blade: from its root (x, y) l long towards a, bent by c, w wide at the foot; v0, v1: its grey there and at the tip
function blade(H, x, y, l, a, c, w, v0, v1, k) {
  const n = Math.ceil(l * 1.25) + 1, d = l / n; let px = x, py = y;
  for (let i = 0; i <= n; i++) {
    const t = i / n, b = a + c * t, cs = Math.cos(b), sn = Math.sin(b), h = Math.max(0.55, w * (1 - t * t)) / 2, v = v0 + (v1 - v0) * t, m = Math.ceil(h);
    for (let e = -m; e <= m; e++) { const g = Math.min(1, h + 0.5 - Math.abs(e)); if (g <= 0) continue; const q = ((Math.round(py + cs * e) & M1) * N) + (Math.round(px - sn * e) & M1); H[q] += (v + (e < 0 ? 7 : -7) * h - H[q]) * g * k; }
    px += cs * d; py += sn * d;
  }
}
// a meadow as it lies: short turf that hardly shows its blades; clumps and swathes of long grass, each leaning its own way, dark at the root where the light does not
// get in; trodden places where it lies flat; herbs with broad leaves; a few bald crumbs. No two spots alike, and calm ones between
function grass(R) {
  const H = new Float32Array(N * N), f = [patches(R, 4), patches(R, 9), patches(R, 21), patches(R, 47)], lean = patches(R, 5), lean2 = patches(R, 13), tint = patches(R, 17), tint2 = patches(R, 70), herb = patches(R, 11);
  const tall = (x, y) => clamp1(((f[0](x, y) * 0.36 + f[1](x, y) * 0.3 + f[2](x, y) * 0.24 + f[3](x, y) * 0.1) - 0.44) / 0.2);
  const T = new Float32Array(256 * 256); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) T[j * 256 + i] = tall(i * 4 + 2, j * 4 + 2);
  const at = (x, y) => T[((y >> 2) & 255) * 256 + ((x >> 2) & 255)];
  const up = (x, y) => at(x, y) - at(x + 15, y + 22); // (which side of a clump is in the light: it stands up out of the turf)
  for (let y = 0; y < N; y++) { const A = tint.row(y), B = tint2.row(y); for (let x = 0; x < N; x++) H[y * N + x] = 122 - 40 * at(x, y) + 26 * up(x, y) + (A[x] - 0.5) * 30 + (B[x] - 0.5) * 15; }
  // from the far side to the near one, so that what stands in front covers what is behind; the first rows once more at the end, for the seam
  const rows = Math.round(N / 2), per = 150, L = []; for (let j = 0; j < rows; j++) for (let i = 0; i < per; i++) L.push(R(), R(), R(), R(), R());
  const reach = 44;
  for (let j = 0; j < rows + reach; j++) for (let i = 0; i < per; i++) {
    const o = ((j % rows) * per + i) * 5, a = L[o], b = L[o + 1], c = L[o + 2], d = L[o + 3], e = L[o + 4], x = (i + a) / per * N, y = (j + b) * 2, t = at(x | 0, y | 0); if (c > 0.72 + 0.1 * t) continue;
    const long = (1.05 + 3.1 * t * (0.5 + 0.65 * d)) * K * (0.7 + 0.5 * e), way = -1.571 + (lean(x, y) - 0.5) * 2.5 + (lean2(x, y) - 0.5) * 1.9 + (d - 0.5) * (1.9 - 1.1 * t), g = 0.4 + 0.6 * t, v = 126 + 22 * up(x | 0, y | 0) + (tint(x, y) - 0.5) * 46 + (a * 7 % 1 - 0.5) * 84 * g;
    blade(H, x, y, long, way, (b - 0.5) * (0.6 + t), 1.4 + 1.3 * t, v - 66 * g, v + 60 * g, 0.62 + 0.26 * t);
  }
  // herbs: a rosette of broad leaves, in their own patches
  for (let i = 0; i < 1500; i++) { const x = R() * N, y = R() * N; if (herb(x, y) < 0.6 || at(x | 0, y | 0) > 0.6) continue; const n = 4 + (R() * 3 | 0), a0 = R() * 6.283, s = (0.45 + R() * 0.6) * K, v = 116 + R() * 26; for (let q = 0; q < n; q++) blade(H, x, y, s, a0 + q / n * 6.283 + R() * 0.4, 0.3, 3.2, v - 18, v + 18, 0.8); }
  return H;
}
// a stone, crumb or clod by hand: lit from the upper left, its shade to the lower right; s: its radius (dots), v: its grey, flat: how low it lies
function lump(H, R, x, y, s, v, dark = 46, flat = 1) {
  const m = Math.ceil(s * 1.8), p1 = R() * 6.283, p2 = R() * 6.283, sq = 0.72 + R() * 0.24, tu = R() * 3.14, ct = Math.cos(tu), st = Math.sin(tu), x0 = Math.round(x), y0 = Math.round(y), so = s * 0.42 * flat;
  const r = (dx, dy) => { const a = dx * ct + dy * st, b = (-dx * st + dy * ct) / sq, l = Math.sqrt(a * a + b * b), w = Math.atan2(b, a); return l / (s * (1 + 0.08 * Math.sin(w * 3 + p1) + 0.07 * Math.sin(w * 5 + p2) + 0.05 * Math.sin(w * 8 + p1))); };
  for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) { const q = r(i - so, j - so * 1.2), k = clamp1((1.12 - q) * Math.max(1, s) * 0.55); if (k > 0) { const o = ((y0 + j & M1) * N) + (x0 + i & M1); H[o] -= dark * flat * k; } }
  for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) { const q = r(i, j), k = clamp1((1 - q) * Math.max(1, s) * 0.9 + 0.1); if (q < 1.05 && k > 0) { const o = ((y0 + j & M1) * N) + (x0 + i & M1), l = (-i * 0.62 - j * 0.78) / s; H[o] += (v + (l * 34 - 6) * flat * (0.35 + 0.65 * q) - H[o]) * k; } }
}
// where pebbles and crumbs lie: in drifts, thick in the middle of each
const drifts = (R, n, r0, r1) => { const h = Array.from({ length: n }, () => [R() * N, R() * N, (r0 + R() * (r1 - r0)) * K, R() * 3.14]); return () => { const q = h[R() * n | 0], a = R() * 6.283, d = q[2] * R(), u = Math.cos(a) * d * 1.8, v = Math.sin(a) * d * 0.8, c = Math.cos(q[3]), s = Math.sin(q[3]); return [q[0] + u * c - v * s, q[1] + u * s + v * c]; }; };
// trodden soil: a crust pressed hard and broken into crumbs, footprints in files, the tread of wheels, straw and roots pressed in, pebbles in drifts
function earth(R) {
  const H = new Float32Array(N * N), a = patches(R, 6), b = patches(R, 19), c = patches(R, 58), d = patches(R, 150), hard = patches(R, 8);
  for (let y = 0; y < N; y++) { const A = a.row(y), B = b.row(y), C = c.row(y), D = d.row(y), E = hard.row(y); for (let x = 0; x < N; x++) { const q = C[x], r = 1 - Math.abs(q * 2 - 1), k = 1 - 0.65 * E[x]; H[y * N + x] = 128 + (A[x] - 0.5) * 40 + (B[x] - 0.5) * 34 + ((q - 0.5) * 34 + (r - 0.5) * 20 + (D[x] - 0.5) * 34) * k; } }
  for (let i = 0; i < 3400; i++) { const x = R() * N, y = R() * N; if (hard(x, y) > 0.35 + R() * 0.5) continue; lump(H, R, x, y, (0.22 + R() * R() * 0.62) * K, H[((y & M1) * N) + (x & M1)] + (R() - 0.35) * 30, 24, 0.8); } // the loose crumbs of it
  const print = (x, y, w, s) => { const cs = Math.cos(w), sn = Math.sin(w), m = Math.ceil(s * 1.6); for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) { const u = (i * cs + j * sn) / s, v = (-i * sn + j * cs) / s, q = Math.min(Math.hypot((u - 0.42) / 0.78, v / 0.44), Math.hypot((u + 0.78) / 0.38, v / 0.36)), o = ((Math.round(y) + j & M1) * N) + (Math.round(x) + i & M1); if (q < 1) H[o] += (92 - H[o]) * 0.6 * clamp1((1 - q) * 4) + (Math.abs(u * 6 % 1) < 0.4 ? 8 : 0); else if (q < 1.5) H[o] += 26 * (1.5 - q) * 2 * (j > 0 ? 1 : 0.2); } };
  for (let i = 0; i < 64; i++) { let x = R() * N, y = R() * N, w = (R() - 0.5) * 1.6 + (R() < 0.5 ? 3.14 : 0); const n = 5 + (R() * 9 | 0), s = (0.72 + R() * 0.3) * K; for (let j = 0; j < n; j++) { const e = j & 1 ? 1 : -1; print(x - Math.sin(w) * e * s * 0.8, y + Math.cos(w) * e * s * 0.8, w + (R() - 0.5) * 0.3, s); x += Math.cos(w) * s * 3; y += Math.sin(w) * s * 3; w += (R() - 0.5) * 0.24; } }
  for (let i = 0; i < 9; i++) { // two wheels abreast, pressed by their tread, the mud pushed up beside them
    let x = R() * N, y = R() * N, w = (R() - 0.5) * 0.9; const l = (18 + R() * 26) * K, f = (R() - 0.5) * 0.016; for (let q = 0; q < l; q++) { const k = Math.sin(q / l * 3.1416), cs = Math.cos(w), sn = Math.sin(w); for (const e of [-2.2 * K, 2.2 * K]) for (let u = -7; u <= 7; u++) { const o = ((Math.round(y + cs * (e + u)) & M1) * N) + (Math.round(x - sn * (e + u)) & M1), z = Math.abs(u); H[o] += k * (z < 4.5 ? (Math.floor((q + z * 0.8) / 4) & 1 ? -40 : -14) : (7 - z) * 9 * (u > 0 ? 1.3 : 0.6)) * 0.62; } x += cs; y += sn; w += f; } }
  for (let i = 0; i < 520; i++) { const v = 128 + (R() - 0.3) * 80; blade(H, R() * N, R() * N, (0.8 + R() * 2.2) * K, R() * 6.283, (R() - 0.5) * 1.6, 1.2, v, v + 16, 0.7); } // straw and roots
  const by = drifts(R, 70, 2, 9); for (let i = 0; i < 1700; i++) { const p = by(); lump(H, R, p[0], p[1], (0.14 + R() * R() * 0.6) * K, 118 + R() * 76); } for (let i = 0; i < 240; i++) { const p = i & 1 ? by() : [R() * N, R() * N]; lump(H, R, p[0], p[1], (0.5 + R() * R() * 1.3) * K, 116 + R() * 66); }
  return H;
}
// wind-blown snow: a hard, finely rippled crust in plates, loose snow run out over it in tongues, small sharp ridges. The great drifts are the shader's (lay)
function snow(R) {
  const t = canvas(); blots(t, R, 190, 5, 22, 0.13); t.lineCap = t.lineJoin = 'round'; const A = 0.5; // (A: the way of the wind)
  for (let i = 0; i < 230; i++) { // tongues of loose snow: a pale back, a soft dark lip at the lee end, their outline round and winding
    const l = (4 + R() * R() * 15) * K, w = l * (0.26 + R() * 0.26), a = A + (R() - 0.5) * 0.4, n = 20, p1 = R() * 6.283, p2 = R() * 6.283, up = q => 0.95 + 0.2 * Math.sin(q * 5 + p1) + 0.1 * Math.sin(q * 11 + p2), lo = q => 0.95 + 0.2 * Math.sin(q * 6 + p2) + 0.1 * Math.sin(q * 10 + p1);
    wrap(t, R() * N, R() * N, l * 1.2, t => { t.rotate(a); const shape = d => { t.beginPath(); for (let j = 0; j <= n; j++) { const q = j / n; t.lineTo((q - 0.5) * l * 1.2 + d, -w * Math.sin(Math.pow(q, 1.7) * 3.1416) * up(q)); } for (let j = n; j >= 0; j--) { const q = j / n; t.lineTo((q - 0.5) * l * 1.2 + d, w * Math.sin(Math.pow(q, 1.7) * 3.1416) * lo(q)); } t.closePath(); t.fill(); };
      const g = t.createLinearGradient(-l * 0.6, 0, l * 0.6, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.75, 'rgba(0,0,0,.09)'); g.addColorStop(1, 'rgba(0,0,0,.12)'); t.fillStyle = g; shape(0.9 * K); shape(0.45 * K);
      const h = t.createLinearGradient(-l * 0.6, 0, l * 0.6, 0); h.addColorStop(0, 'rgba(255,255,255,0)'); h.addColorStop(0.8, 'rgba(255,255,255,.13)'); h.addColorStop(1, 'rgba(255,255,255,.17)'); t.fillStyle = h; shape(0); shape(-0.35 * K); });
  }
  for (let i = 0; i < 74; i++) { // ripples across the wind: long, low, winding, side by side, each running out at both ends
    const n = 4 + (R() * 8 | 0), l = (7 + R() * 11) * K, gap = (1.05 + R() * 0.7) * K, a = A + (R() - 0.5) * 0.34, f = (3 + R() * 3) / l, p = R() * 6.283, m = 12, dark = 0.045 + R() * 0.055, P = Array.from({ length: n }, (_, j) => [(j - n / 2) * gap, (R() - 0.5) * l * 0.36, l * (0.4 + 0.6 * Math.sin((j + 0.5) / n * 3.1416)) * (0.7 + R() * 0.45)]);
    wrap(t, R() * N, R() * N, (n * gap + l) * 0.8, t => { t.rotate(a); for (const [c, d, w] of [[`rgba(0,0,0,${dark})`, 0.3 * K, 0.3 * K], [`rgba(255,255,255,${dark * 1.5})`, 0, 0.26 * K]]) { t.fillStyle = c; for (const [x, y, q] of P) { const at = (k, e) => { const v = y + (k / m - 0.5) * q; t.lineTo(x + d + 0.7 * K * Math.sin(v * f + p) + 0.3 * K * Math.sin(v * f * 2.7 + p * 2 + x) + e * w * Math.sin(k / m * 3.1416), v); }; t.beginPath(); for (let k = 0; k <= m; k++) at(k, 1); for (let k = m; k >= 0; k--) at(k, -1); t.closePath(); t.fill(); } } });
  }
  for (let i = 0; i < 420; i++) { const s = (0.25 + R() * 0.5) * K; wrap(t, R() * N, R() * N, s * 3, t => { t.rotate(A); t.fillStyle = 'rgba(0,0,0,.22)'; t.beginPath(); t.ellipse(s * 0.7, s * 0.1, s * 1.5, s * 0.7, 0, 0, 7); t.fill(); t.fillStyle = 'rgba(255,255,255,.4)'; t.beginPath(); t.ellipse(-s * 0.2, 0, s, s * 0.62, 0, 0, 7); t.fill(); }); } // crumbs of crust, their small shadows
  return t;
}
// dust and gravel, and in its lowest places a dried pan: mud that split as it shrank, plate by plate. Big plates and small, their rims curled up and pale, some sunk, some gone; the
// cracks wide and dark where three meet, filled with dust elsewhere, and each runs out where the pan ends
function badland(R) {
  const H = new Float32Array(N * N), a = patches(R, 7), b = patches(R, 26, 40), c = patches(R, 90), by = drifts(R, 40, 3, 13);
  for (let y = 0; y < N; y++) { const A = a.row(y), B = b.row(y), C = c.row(y); for (let x = 0; x < N; x++) H[y * N + x] = 128 + (A[x] - 0.5) * 38 + (B[x] - 0.5) * 26 + (C[x] - 0.5) * 20; }
  pans(H, R);
  for (let i = 0; i < 1500; i++) lump(H, R, R() * N, R() * N, (0.13 + R() * 0.3) * K, 112 + R() * 60, 34); // grit all over, gravel in fans, a few stones
  for (let i = 0; i < 1500; i++) { const p = by(); lump(H, R, p[0], p[1], (0.18 + R() * R() * 0.85) * K, 110 + R() * 74); } for (let i = 0; i < 46; i++) { const p = by(); lump(H, R, p[0], p[1], (0.9 + R() * 1.6) * K, 120 + R() * 60, 58); }
  return H;
}
function pans(H, R) {
  const low = patches(R, 4), low2 = patches(R, 15), wx = patches(R, 7), wy = patches(R, 7), wx2 = patches(R, 52), wy2 = patches(R, 52), fill = patches(R, 19), wide = patches(R, 10), rough = patches(R, 120);
  const G = 11, P = Array.from({ length: G * G }, (_, k) => [((k % G) + 0.5 + (R() - 0.5) * 1.15) * N / G, ((k / G | 0) + 0.5 + (R() - 0.5) * 1.15) * N / G, R(), R(), k]);
  for (let i = P.length - 1; i >= 0; i--) if (R() < 0.7) { const p = P[i], n = 1 + (R() * 4 | 0); for (let q = 0; q < n; q++) { const b = R() * 6.283, r = N / G * (0.2 + R() * 0.34); P.push([p[0] + Math.cos(b) * r, p[1] + Math.sin(b) * r, R(), R(), p[4]]); } } // (a plate splits again into small ones: those cracks are hair thin)
  const C = 32, cells = Array.from({ length: C * C }, () => []), cs = N / C, in1 = v => ((v % N) + N) % N; P.forEach((p, i) => { p[0] = in1(p[0]); p[1] = in1(p[1]); cells[(p[1] / cs | 0) * C + (p[0] / cs | 0)].push(i); });
  const near = Array.from({ length: C * C }, (_, k) => { const o = []; for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const x = (k % C) + i, y = (k / C | 0) + j; for (const q of cells[((y + C) % C) * C + (x + C) % C]) o.push([P[q][0] + (x < 0 ? -N : x >= C ? N : 0), P[q][1] + (y < 0 ? -N : y >= C ? N : 0), P[q]]); } return o; });
  const F = [low, low2, wx, wy, wx2, wy2, fill, wide, rough];
  for (let y = 0; y < N; y++) { const [Lo, Lo2, X1, Y1, X2, Y2, Fi, Wi, Ro] = F.map(f => f.row(y)); for (let x = 0; x < N; x++) {
    const m = Lo[x] + (Lo2[x] - 0.5) * 0.42; if (m < 0.5) continue; const pan = clamp1((m - 0.5) / 0.2);
    const U = in1(x + (X1[x] - 0.5) * 66 + (X2[x] - 0.5) * 7), V = in1(y + (Y1[x] - 0.5) * 66 + (Y2[x] - 0.5) * 7), L = near[(V / cs | 0) * C + (U / cs | 0)];
    let d1 = 1e9, d2 = 1e9, d3 = 1e9, p = null, s = null, dx = 0, dy = 0, fx = 0, fy = 0; for (let i = 0; i < L.length; i++) { const q = L[i], ex = U - q[0], ey = (V - q[1]) * 1.2, v = ex * ex + ey * ey; if (v < d1) { d3 = d2; d2 = d1; s = p; fx = dx; fy = dy; d1 = v; p = q[2]; dx = ex; dy = ey; } else if (v < d2) { d3 = d2; d2 = v; s = q[2]; fx = ex; fy = ey; } else if (v < d3) d3 = v; }
    const gx = fx - dx, gy = fy - dy, gl = Math.hypot(gx, gy) || 1, e = (d2 - d1) / (2 * gl) / K, e3 = (Math.sqrt(d3) - Math.sqrt(d1)) / K, kin = p[4] === s[4]; // (px to the crack itself, straight, and how near three meet)
    const w = (kin ? 0.05 + 0.08 * Wi[x] : 0.1 + 0.62 * Math.pow(Wi[x], 1.7) + 0.32 * Math.max(0, 1 - e3 / 2)) * (0.3 + 0.7 * pan), open = clamp1(pan * 1.7 - (kin ? 0.75 : 0.2) + (Fi[x] - 0.5) * 1.7), k = y * N + x, h = H[k];
    const sunk = p[2] < 0.16 ? -22 : 0, curl = kin ? 0.35 : 1, up = Math.exp(-Math.pow((e - w - 0.4) / 0.42, 2)) * curl, lit = (gx * 0.62 + gy * 0.78) / gl; // (its rim curls up: light on the side to the sun, its own shade on the other)
    let v = 126 + (h - 128) * 0.7 + (p[3] - 0.5) * (kin ? 12 : 22) + sunk + up * (12 - 26 * lit) * (0.4 + 0.6 * open) + (Ro[x] - 0.5) * 18;
    const gap = clamp1((w - e) / 0.12 + 0.5), dust = clamp1(1.25 - open * 1.4); v += (50 + 60 * dust - v) * gap * clamp1(open * 1.8); H[k] = h + (v - h) * Math.min(1, pan * 1.8);
  } }
}
export const LAB = { grass, earth, badland, N, SIZE }; // (for a look at the patterns by themselves)
let sheet = null; // (stone.js reads it too: what lies on the rocks and at their feet is the ground's own turf, gravel and snow)
export const TURF_SIZE = SIZE, turfSheet = () => sheet || (sheet = turfTexture());
const page = data => { const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
function turfTexture() {
  const out = new Uint8Array(N * N * 4), R = rng(4711);
  [[grass, 1.5], [earth, 1.5], [snow, 1], [badland, 1.25]].forEach(([f, k], c) => {
    const p = f(R), own = p instanceof Float32Array, a = own ? p : p.getImageData(0, 0, N, N).data, e = own ? 1 : 4; let m = 0; for (let i = 0; i < N * N; i++) m += a[i * e]; m /= N * N; // (its middle is the ground's own colour)
    for (let i = 0; i < N * N; i++) { const v = 128 + (a[i * e] - m) * k; out[i * 4 + c] = v < 0 ? 0 : v > 255 ? 255 : v; }
  });
  return page(out);
}
// ---------------------------------------------------------------- the scans (assets/next/ground.json, tools/bake-ground.py): photographs of real ground, brushed over, that take the place of the
// drawn patterns on the ground and in the craters as soon as they are in. Two pictures:
//   GA  how light each spot is: turf, earth (churned mud, stony soil), trodden snow, split clay
//   GB  the earth's height, how warm it is (straw and clay against ash and stone), the turf's sods (how long each spot holds out where men walk: 0 goes first), charred soil with straw
// Shown three to four times larger than life, or their detail is lost from where a battle is watched. TILE: how much ground each laying covers (1 / px): the first, the second across it, the fine grain
// The earth of each land as a shell or a spade lays it open (craters.js, soil.js): moist, dry, and the dark humus under the turf. Greyer than the land round it, never orange: a low sun and the fires bring warmth enough
export const SOIL = { human: ['#38332d', '#7f776a', '#2a231c'], elf: ['#35322b', '#777063', '#27231b'], dwarf: ['#353434', '#7c7b79', '#292625'], orc: ['#403630', '#83705f', '#33251e'] };
let ga = null, gb = null; export const TILE = { a: uniform(1 / SIZE), b: uniform(1 / 197), c: uniform(1 / 47) };
export const GA = () => ga || (ga = texture(turfSheet())), GB = () => gb || (gb = texture(standIn()));
function standIn() { // (until then, and on the lowest graphics levels: the drawn earth is its own height, sods from the drawn turf)
  const a = turfSheet().image.data, o = new Uint8Array(N * N * 4), R = rng(815), f = patches(R, 9), g = patches(R, 26);
  for (let y = 0; y < N; y++) { const A = f.row(y), B = g.row(y); for (let x = 0; x < N; x++) { const i = (y * N + x) * 4, v = 128 + ((A[x] - 0.5) * 1.5 + (B[x] - 0.5) * 0.9) * 200 + (a[i] - 128) * 0.35; o[i] = a[i + 1]; o[i + 1] = 128; o[i + 2] = v < 0 ? 0 : v > 255 ? 255 : v; o[i + 3] = a[i + 1]; } }
  return page(o);
}
const SCAN = { emboss: uniform(1), turf: uniform(1), soft: uniform(1.7) }; // (soft: how much coarser than the picture the heights of clods and sods are read; how much the patterns are embossed by their light and dark: photographs carry their own, embossed once more they were grit; how strong the turf's is)
const turn = () => new Promise(go => setTimeout(go)); // (a little at a time, so that no picture waits for it)
let asked = null; export const scans = () => asked || (asked = readScans(new URL('../assets/next/ground.json', import.meta.url).href).catch(e => { asked = null; console.warn('ground', e && e.message || e); }));
async function readScans(url) {
  const doc = await (await fetch(url)).json(), n = doc.size, out = [];
  if (n !== N) throw new Error('size ' + n);
  for (const four of [doc.a, doc.b]) {
    const o = new Uint8Array(n * n * 4);
    for (let c = 0; c < 4; c++) {
      const b = atob(four[c]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); await turn();
      const im = await createImageBitmap(new Blob([u], { type: 'image/webp' }), { colorSpaceConversion: 'none' }), k = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(n, n) : Object.assign(document.createElement('canvas'), { width: n, height: n }), x = k.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, n, n); if (im.close) im.close(); await turn();
      for (let q = 0; q < 4; q++) { const d = x.getImageData(0, q * n / 4, n, n / 4).data, at = q * n * n; for (let i = 0; i < d.length; i += 4) o[at + i + c] = d[i]; await turn(); }
    }
    out.push(page(o));
  }
  const old = GB().value; GA().value = out[0]; GB().value = out[1]; old.dispose(); TILE.a.value = 1 / 66; TILE.b.value = 1 / 91; TILE.c.value = 1 / 27; SCAN.emboss.value = 0.1; SCAN.turf.value = 1.55; return true;
}

export function createTurf(S, TR, noise, MARGIN) {
  const A_ = GA(), B_ = GB(), T = Object.fromEntries(Object.entries({ grass: 1.0, earth: 1.05, deep: 1.15, snow: 0.5, patch: 1, wear: 1, dark: 0.86, torn: 4.4, dry: 0.33, drift: 2.1, dug: 0.25, mute: 0.34, stand: 1 }).map(([k, v]) => [k, uniform(v)]));
  const COLD = uniform(0); // (1: it is winter on this map: world.js wintry)
  const wearTex = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat); wearTex.magFilter = wearTex.minFilter = THREE.LinearFilter; wearTex.needsUpdate = true;
  let A = new Float32Array(4), w = 2, h = 2, dirty = false, at = 0, sentAt = 0, clock = 0; const was = new Map();

  // the ground's colour with its pattern and wear. plain: its own colour; paint: what lies on it (fields, yards, craters: rgb, how much); wp: where; the vertex attribute 'gmud': the bared earth's colour
  // there and how much of a badland it is; uv: the lane's (0..1, for the wear map); inside: 1 on the lane, 0 past it; deep: how deep the snow lies (0..1)
  const WX = Math.cos(0.5), WY = Math.sin(0.5); // the way of the wind over the snow (world.js WIND)
  function lay(plain, paint, wp, uv, inside, deep) {
    const p = wp.xz, mud = attribute('gmud', 'vec4'), q = vec2(p.x.mul(0.9).sub(p.y.mul(0.436)), p.x.mul(0.436).add(p.y.mul(0.9)));
    const big = texture(noise, p.mul(1 / 540).add(0.13)).r, near = texture(noise, p.mul(1 / 118).add(0.41)), mid = near.r;
    const ua = p.mul(TILE.a), ub = q.mul(TILE.b).add(vec2(0.37, 0.11)), which = smoothstep(0.465, 0.535, mid.add(near.g.sub(0.5).mul(0.1))).toVar();
    const t = mix(A_.sample(ua), A_.sample(ub), which).toVar(), e = mix(B_.sample(ua), B_.sample(ub), which).toVar(), tuft = t.r.sub(0.5).mul(1.14).toVar(), sod = e.b.sub(0.5).toVar(), hgt = e.r.sub(0.5).toVar(); // (t: how light, e: the earth's height, its warmth, the sods, charred straw)
    // (where paint thins out it breaks up into clods and tufts: a crisp, ragged edge instead of a blur)
    const thin = paint.a.toVar(), rag = t.g.sub(0.5).mul(0.24).sub(sod.mul(0.52)).add(near.g.sub(0.5).mul(0.34)).toVar(), on = smoothstep(0.36, 0.6, thin.add(rag.mul(thin.mul(thin.oneMinus())).mul(T.torn))).toVar();
    // --- snow. It lies in drifts across the wind: a long back, a sharp crest that winds and runs out, a short blue lee; where it is thin the tufts stand out of it, one by one
    const across = p.y.mul(WX).sub(p.x.mul(WY)), along = p.x.mul(WX).add(p.y.mul(WY)).add(sin(across.div(31).add(sin(across.div(77)).mul(1.4))).mul(11)).add(sin(across.div(13.7).add(p.x.div(43))).mul(1.1)), dr = texture(noise, vec2(along.mul(1 / 320), across.mul(1 / 760)).add(vec2(0.31, 0.77))).toVar(), off = dr.r.sub(0.5).add(t.b.sub(0.5).mul(0.035)).toVar();
    const lee = smoothstep(-0.008, 0.008, off), back = smoothstep(-0.2, 0, off), fall = smoothstep(0.1, 0, off), crest = smoothstep(0.34, 0.56, dr.g).toVar(), ridge = mix(back, fall, lee).mul(crest.mul(0.6).add(0.4)).toVar(); // (how high on a drift: 1 at its crest; crest: how sharp it stands here)
    const rise = mix(smoothstep(-0.2, -0.08, off).mul(1.15), smoothstep(0.1, 0.05, off).mul(-2.3), lee).mul(crest.mul(0.85).add(0.15)), gd = dr.ba.sub(0.5), slope = vec2(gd.x.mul(WX).mul(2.4).sub(gd.y.mul(WY)), gd.x.mul(WY).mul(2.4).add(gd.y.mul(WX))).mul(rise).toVar();
    const painted = smoothstep(0.3, 0.58, dot(paint.rgb, vec3(0.299, 0.587, 0.114))).mul(smoothstep(0.22, 0.1, max(paint.r, paint.b).sub(min(paint.r, paint.g)).div(max(paint.r, paint.b).add(0.02)))).mul(smoothstep(0, 0.02, deep)).toVar(); // (the pale paint of a snowy land is snow too)
    // (grit: the turf's and the soil's grain at a third of its size: what the snow's edge breaks up on)
    const grit = A_.sample(q.mul(TILE.c).add(vec2(0.21, 0.43))).bias(1.1).toVar(); // (a size coarser: crumbs, not single pixels)
    const depth = mix(deep, mix(float(0), float(0.8), painted), on).toVar(), blown = texture(noise, vec2(p.x.mul(WX).add(p.y.mul(WY)).mul(1 / 290), across.mul(1 / 64)).add(vec2(0.53, 0.19))).r.sub(0.5).toVar(), hang = blown.mul(0.86).add(mid.sub(0.5).mul(0.2)).add(ridge.sub(0.5).mul(0.22)).add(near.g.sub(0.5).mul(0.08)).sub(sod.mul(0.13)).sub(tuft.mul(0.07)).add(t.b.sub(0.5).mul(0.1)); // (blown: it ends in long tongues along the wind; meadow.js does the same sum)
    const lying = depth.add(hang.mul(smoothstep(0.0, 0.16, depth))).toVar(), edge = lying.add(grit.g.sub(0.5).mul(0.08)).sub(grit.r.sub(0.5).mul(0.07)).toVar();
    const white = smoothstep(0.4, 0.52, edge).mul(smoothstep(0.03, 0.1, depth)).toVar(), thick = smoothstep(0.42, 0.74, lying).toVar(), flakes = smoothstep(0.2, 0.42, lying).mul(smoothstep(0.02, 0.1, depth)).mul(smoothstep(0.56, 0.64, grit.b.mul(0.5).add(grit.g.mul(0.5)).add(lying.sub(0.3).mul(0.5)))).mul(white.oneMinus()).toVar(); // (flakes: single crumbs of snow between the grass tips, well past the edge)
    const flat = mix(plain, mix(paint.rgb, plain, painted), on).toVar(), thaw = smoothstep(0.12, 0.42, lying).mul(smoothstep(0.02, 0.1, depth)).toVar(); // (thaw: what lies open among the snow is wet and brown, never orange)
    const base = mix(flat, mix(flat.mul(vec3(0.8, 0.75, 0.69)), mud.rgb.mul(vec3(0.94, 0.92, 0.88)), 0.5), thaw.mul(0.62)).toVar(); // (straw and last year's leaves)
    const clay = mud.w.mul(smoothstep(-0.07, 0.07, big.sub(0.565).mul(1.6).add(mid.sub(0.5).mul(0.7)).sub(sod.mul(0.2)).add(near.g.sub(0.5).mul(0.22)))).mul(on.oneMinus()).mul(white.oneMinus()).toVar(); // (the driest spots of a badland: no grass at all, pale mud that has split)
    const green = smoothstep(-0.004, 0.034, base.g.sub(max(base.r, base.b).mul(0.98))).mul(white.oneMinus()).mul(clay.oneMinus()).toVar(), bare = white.oneMinus().mul(green.oneMinus());
    // lush and drier grass: the edge follows the tufts
    // (tone: no two tufts of quite the same green. Three kinds of it: cool and dark in the damp, the plain green, dry and yellow on the brows, and what the snow leaves open is withered. Busy places and calm ones)
    const kind = big.sub(0.5).add(mid.sub(0.5).mul(0.5)).add(tuft.mul(0.07)).add(sod.mul(0.07)).add(near.g.sub(0.5).mul(0.12)).toVar(), dry = smoothstep(0.03, 0.19, kind), lush = smoothstep(-0.01, -0.14, kind), busy = smoothstep(0.36, 0.62, dr.r);
    const winter = smoothstep(0, 0.03, deep), tone = mix(vec3(0.86, 0.9, 0.94), vec3(1.16, 1.1, 0.98), smoothstep(0.3, 0.7, near.g.add(t.r.sub(0.5).mul(0.26)))), meadow = mix(mix(mix(vec3(0.93, 0.95, 0.88), vec3(1.2, 1.06, 0.8), dry), vec3(0.64, 0.77, 0.71), lush), mix(vec3(1.5, 1.12, 0.84), vec3(1.04, 0.84, 0.72), lush), winter), grown = base.mul(mix(vec3(1, 1, 1), meadow.mul(tone), green.mul(T.patch))), turf = mix(grown, vec3(dot(grown, vec3(0.3, 0.6, 0.1))), green.mul(T.mute)).toVar(), pale0 = mix(turf, mud.rgb.mul(vec3(1.78, 1.86, 1.84)), clay.mul(0.86)).toVar();
    // what is trodden bare, and the few bald spots on the driest brows: a middle pressed hard, dark and damp, with prints and ruts; round it loose, pale crumbs; then thin yellow grass, tuft by
    // tuft (the low turf goes first, the thick clumps hold longest), out into the meadow. Snow is trodden grey first, then to brown slush. (A shell hole or a road shows through: most of
    // them lie just where the armies walk)
    const w0 = texture(wearTex, vec2(uv.x, uv.y.oneMinus())).r.mul(inside).mul(T.wear), free = smoothstep(0.5, 0.86, thin).mul(-0.88).add(1), spot = smoothstep(0.21, 0.4, big.sub(0.5).add(mid.sub(0.5).mul(0.62)).add(near.g.sub(0.5).mul(0.12))).mul(green).mul(0.85);
    // (a slope shows its form: along its middle run the narrow ledges that sheep have trodden, level with each other; where it is steepest the turf has slid and the earth shows)
    const level = normalWorld.y, step1 = abs(fract(wp.y.mul(0.62).add(mid.sub(0.5).mul(1.5)).add(near.g.sub(0.5).mul(0.3))).sub(0.5)), ledge = smoothstep(0.2, 0.07, step1.add(rag.mul(0.12))).mul(smoothstep(0.988, 0.965, level)).mul(smoothstep(0.84, 0.9, level)).mul(smoothstep(0.42, 0.58, dr.r.mul(0.6).add(big.mul(0.4)))).mul(green).toVar(), slid = smoothstep(0.885, 0.81, level.add(rag.mul(0.07))).mul(green).mul(0.8);
    const k = max(max(w0.sub(0.06).mul(1.55).add(mid.sub(0.5).mul(0.9)).add(near.g.sub(0.5).mul(0.2)).mul(smoothstep(0.03, 0.2, w0)), max(spot, slid)), ledge.mul(0.42)).mul(free).clamp(0, 1).toVar(), hold = white.mul(0.12), crumb = t.g.sub(0.5).mul(1.14).toVar();
    const treads = smoothstep(0.02, 0.12, k).toVar(), left = sod.mul(0.88).add(0.54).add(tuft.mul(0.09)).sub(k.sub(hold).mul(1.24)).toVar(), worn = smoothstep(0.03, -0.03, left).mul(treads).toVar(); // (left: how much of the turf still stands here: it goes sod by sod, a whole one or none)
    const torn = smoothstep(0.15, 0.03, left).mul(worn.oneMinus()).mul(treads).mul(green).toVar(), lee1 = smoothstep(-0.2, -0.02, left).mul(worn).mul(white.oneMinus()).toVar(); // (torn: a sod's edge, its roots bare; lee1: the soil right under it)
    // (ruts: two wheels abreast, winding along the way the armies go, now deep, now lost, with the mud pushed up beside them)
    const lane = fract(p.y.add(sin(p.x.div(53)).mul(6)).add(sin(p.x.div(137).add(p.y.div(260))).mul(17)).add(mid.sub(0.5).mul(26)).div(64)).sub(0.5).mul(64), wheel = abs(abs(lane).sub(3)).add(rag.mul(0.9)).toVar(), deepRut = smoothstep(0.42, 0.56, near.r.mul(0.6).add(dr.r.mul(0.4))).mul(smoothstep(0.3, 0.6, k)).toVar();
    const rut = smoothstep(1.25, 0.35, wheel).mul(deepRut).toVar(), lip = smoothstep(1, 1.5, wheel).mul(smoothstep(2.5, 1.7, wheel)).mul(deepRut).toVar();
    const wet = smoothstep(0.55, 0.95, k.add(mid.sub(0.5).mul(0.4))), trod = smoothstep(0.03, 0.2, k).mul(white).toVar(), slush = max(smoothstep(0.24, 0.5, k.add(rag.mul(0.5))), rut).mul(white).toVar();
    const sere = smoothstep(0.02, 0.5, k).mul(green), land = mix(pale0, vec3(dot(turf, vec3(0.45, 0.5, 0.05))).mul(vec3(1.12, 0.98, 0.54)), sere.mul(0.5)).toVar(); // (thin grass is yellow)
    const snow = mix(mix(vec3(0.5, 0.545, 0.6), vec3(0.6, 0.625, 0.655), thick), mix(vec3(0.69, 0.69, 0.685), vec3(0.37, 0.46, 0.61), lee.mul(fall).mul(crest)), ridge.mul(0.85).add(thick.mul(0.15)).mul(thick)).toVar();
    // the earth is never one brown. Dark and wet in its hollows and ruts, brown, then pale where it has dried; clay and straw here, grey stone and ash there: at the size of a clod, of a cart and of a field
    const dryness = dr.g.sub(0.5).mul(1.7).add(mid.sub(0.5).mul(2.7)).add(near.g.sub(0.5).mul(1.1)).add(hgt.mul(0.6)).add(crumb.mul(0.15)).sub(smoothstep(0.35, 0.95, k).mul(0.12)).sub(rut.mul(0.6)).add(lip.mul(0.25)).add(0.68).toVar(), damp = smoothstep(0.36, 0.12, dryness).toVar(), warmth = smoothstep(-0.4, 0.4, e.g.sub(0.5).mul(1.1).add(big.sub(0.5).mul(2.2)).add(near.g.sub(0.5).mul(1.1)).add(dr.r.sub(0.5).mul(1.2)));
    const hues = mix(mix(vec3(0.56, 0.555, 0.56), vec3(0.95, 0.91, 0.84), smoothstep(0.14, 0.42, dryness)), vec3(1.5, 1.48, 1.42), smoothstep(0.54, 0.92, dryness)).mul(mix(vec3(0.92, 0.99, 1.05), vec3(1.1, 1.02, 0.86), warmth)).toVar(); // (calm: half the contrast of what fights on it)
    const clayey = mix(mud.rgb, vec3(dot(mud.rgb, vec3(0.3, 0.6, 0.1))), 0.4).toVar(), straw = smoothstep(0.62, 0.84, e.a).toVar(), burnt = smoothstep(0.49, 0.58, mid.mul(0.6).add(near.g.mul(0.4)).sub(hgt.mul(0.1))).mul(smoothstep(0.5, 0.85, k)).mul(worn).toVar(); // (burnt: where they fought longest the soil is soot, ash and trampled straw)
    const caked = smoothstep(0.6, 0.85, dryness).mul(worn).mul(burnt.oneMinus()).mul(white.oneMinus()).mul(0.85).toVar(); // (where it has dried for a while the mud has split into plates)
    const pebble = smoothstep(0.74, 0.9, t.g).mul(smoothstep(0.56, 0.4, e.g)).mul(0.6), soil = mix(mix(mix(clayey.mul(hues), clayey.mul(vec3(0.36, 0.37, 0.41)), burnt.mul(0.88)), vec3(0.345, 0.275, 0.16), straw.mul(burnt.mul(0.75).add(smoothstep(0.12, 0.4, k).mul(smoothstep(0.95, 0.5, k)).mul(0.5)))).mul(lee1.mul(0.42).oneMinus()), vec3(0.34, 0.33, 0.315), pebble).toVar();
    const laid = mix(mix(snow, snow.mul(vec3(0.72, 0.76, 0.83)), trod), mix(vec3(0.34, 0.33, 0.33), mud.rgb, 0.4), slush.mul(0.86)), foot = smoothstep(0.26, 0.42, lying).mul(smoothstep(0.03, 0.1, depth)).mul(white.oneMinus()); // (foot: the wet dark line where the snow ends, in its own shade)
    // (where the long grass and the beds stand, meadow.js: the ground under them is dark, brown with last year's blades)
    const bedded = smoothstep(0.03, 0.27, texture(noise, p.mul(1 / 233).add(vec2(0.17, 0.63))).r.sub(0.5).mul(1.3).add(mid.sub(0.5).mul(0.8)).add(near.g.sub(0.5).mul(0.55))).mul(green).mul(worn.oneMinus()).mul(on.oneMinus()), bald = smoothstep(-0.36, -0.46, sod.add(tuft.mul(0.2))).mul(smoothstep(0.02, 0.16, kind)).mul(green).mul(0.75);
    const floor0 = mix(land.mul(mix(vec3(1), vec3(0.76, 0.7, 0.6), bedded)), mud.rgb.mul(0.9), bald), floor = mix(mix(mix(floor0, clayey.mul(vec3(0.8, 0.8, 0.62)), smoothstep(0.2, 0.75, k).mul(green).mul(0.55)), vec3(0.36, 0.31, 0.17), smoothstep(0.7, 0.92, t.r).mul(green).mul(0.4)), clayey.mul(0.5), torn.mul(0.62)).mul(mix(vec3(1), hues, bare.mul(clay.oneMinus()).mul(on.mul(0.42).add(0.38)))), under = floor.mul(mix(vec3(1), vec3(0.62, 0.68, 0.8), foot)).toVar(), thinSnow = mix(under.mul(0.8), laid, thick.mul(0.38).add(0.62)); // (thin snow is wet and grey: the ground shows through it)
    const c = mix(mix(mix(under, vec3(0.4, 0.425, 0.455), flakes.mul(0.72)), thinSnow, white), soil, worn.mul(0.96));
    // the pattern: cool and dark in its hollows, warm and pale on its tips
    // (verge: beside the trails the grass is trodden round, never down, and stands longest)
    const print = trod.mul(slush.mul(0.4).oneMinus()), verge = smoothstep(0.004, 0.05, w0).mul(smoothstep(0.34, 0.14, w0)), far = smoothstep(420, 1150, length(cameraPosition.sub(positionWorld))), v = mix(tuft.mul(T.grass).mul(SCAN.turf).mul(far.mul(-0.45).add(1)).mul(busy.mul(0.5).add(verge.mul(0.45)).add(0.7)).mul(T.stand.mul(-0.3).add(1)).mul(green).add(mix(t.b.sub(0.5).mul(T.snow).mul(0.3), crumb.mul(print.mul(0.35).add(0.7)), max(slush, trod.mul(0.85))).mul(white)).add(mix(crumb, t.a.sub(0.5).mul(1.2), clay).mul(T.earth).mul(bare)), mix(mix(crumb, e.a.sub(0.5).mul(1.1), burnt), t.a.sub(0.5).mul(1.15), caked).mul(T.earth), worn).toVar();
    // how steep the pattern is, as if it were heights: from how it changes from pixel to pixel. (Blades are soft: they stand out less than clods. The lip of the snow stands over the grass; what was thrown up and dug out by a shell is light and dark in the paint)
    const soily = max(max(bare.mul(clay.oneMinus()).mul(on.mul(0.55).add(0.45)), worn).mul(white.mul(worn.oneMinus()).oneMinus()), trod.mul(worn.oneMinus()).mul(0.6)).toVar(); // (its clods and prints have a height of their own, and so has snow that was trodden: boots and wheels break the wind's ripples up. With the ripples pressed deeper instead a field of trodden snow was a grey sea)
    // (the scan's own heights are read three times a pixel, here and one pixel on either way, so each pixel knows its own slope: with dFdx, which works in blocks of 2 x 2, the light fell on the
    // ground in a grid of dots, and read coarse enough to hide that every clod was a blur)
    const one = step(0.5, which), us = mix(ua, ub, one).toVar(), ux = mix(dFdx(ua), dFdx(ub), one).toVar(), uy = mix(dFdy(ua), dFdy(ub), one).toVar(), form = o => B_.sample(us.add(o)).grad(ux.mul(SCAN.soft), uy.mul(SCAN.soft)).rb;
    const f0 = form(vec2(0)).toVar(), calm = smoothstep(0.62, 0.93, normalWorld.y).mul(0.6).add(0.4).mul(smoothstep(190, 420, length(cameraPosition.sub(positionWorld))).mul(-0.4).add(1)).toVar(), amp = vec2(soily.mul(max(damp, SUN.wet.mul(0.7)).mul(-0.6).add(1)).mul(T.deep), green.mul(worn.oneMinus()).mul(0.26)).mul(calm).toVar(), clods = vec2(dot(form(ux).sub(f0), amp), dot(form(uy).sub(f0), amp)), crust = A_.sample(us).grad(ux.mul(4), uy.mul(4)).b.sub(0.5);
    const high = v.mul(SCAN.emboss).mul(mix(max(green.mul(T.stand.mul(0.38).add(0.42)), bare.mul(on.oneMinus()).mul(T.stand.mul(0.5))).negate().add(1), float(0.3), soily)).add(smoothstep(-0.05, 0.06, left).mul(treads).mul(green).mul(0.5)).add(white.mul(worn.oneMinus()).mul(crust.mul(trod.mul(-0.12).add(0.16)).add(0.2))).add(dot(paint.rgb, vec3(0.6, 1.2, 0.3)).mul(on).mul(painted.oneMinus()).mul(T.dug)).add(lip.mul(0.3).sub(rut.mul(0.6)).mul(max(worn, trod))).sub(ledge.mul(0.16)).toVar();
    const a = dFdx(p), b = dFdy(p), d = a.x.mul(b.y).sub(a.y.mul(b.x)), h = vec2(dFdx(high), dFdy(high)).add(clods), s = vec2(h.x.mul(b.y).sub(h.y.mul(a.y)), h.y.mul(a.x).sub(h.x.mul(b.x))).div(max(d.abs(), 1e-6)).mul(d.sign());
    // rain: bare earth and paving drink more of it than turf and shine more, snow hardly shows it; and where the ground is level, puddles
    // stand in its hollows, in ruts and in what the armies churned up: the wetter, the more of them and the wider
    const open = max(bare, worn).mul(white.mul(worn.oneMinus()).oneMinus()), drinks = open.mul(0.55).add(0.45).mul(white.mul(0.8).oneMinus()), sheen = open.mul(0.22).add(0.08);
    // (few and rounded, they fill the lowest prints and ruts first; churned mud holds some in dry weather too. pools: on any ground, for the yards' own: yard.js)
    const low = float(0.5).sub(texture(noise, q.mul(1 / 170).add(0.7)).r).mul(1.1).add(float(0.42).sub(dryness).mul(0.22)).sub(hgt.mul(0.26)).add(worn.mul(wet).mul(0.03)).add(rut.mul(0.1)).toVar();
    const pools = smoothstep(0, 0.05, low.sub(SUN.wet.mul(-0.16).add(T.dry))).mul(smoothstep(0.975, 0.994, normalWorld.y)).mul(smoothstep(0.15, 0.4, SUN.wet)), held = max(pools.mul(open), smoothstep(0, 0.045, low.sub(0.265)).mul(worn).mul(wet).mul(0.9)).mul(burnt.mul(0.6).oneMinus()).toVar();
    // in the snow land a puddle is frozen: grey-blue ice, paler toward its rim, a breath of sky in it. (As water it mirrored the dark sky overhead and lay in the snow as a black hole)
    const ice = held.mul(COLD).toVar(), film = held.mul(COLD.mul(-0.62).add(1)).toVar(), rime = mix(vec3(0.13, 0.18, 0.215), vec3(0.44, 0.5, 0.55), clamp(smoothstep(0.35, 0.68, t.b).mul(0.55).add(held.oneMinus().mul(1.2)), 0, 1));
    const soak = damp.mul(max(worn, bare.mul(0.5))).mul(white.oneMinus()).mul(0.6); // (damp mud is dark and shines)
    return { film, pools, drinks, sheen, soak, relief: vec4(near.ba.sub(0.5).mul(green.mul(T.stand.mul(-0.22).sub(0.5)).add(1)), clamp(s.mul(1.6), vec2(-0.8, -0.8), vec2(0.8, 0.8))), drift: slope.mul(T.drift).mul(white).mul(thick).mul(slush.oneMinus()), white,
      color: mix(mix(c, clayey.mul(0.5).add(vec3(0.085, 0.09, 0.095)), film.mul(0.8)), rime, ice.mul(0.88)).mul(mix(vec3(0.57, 0.63, 0.68), vec3(1.41, 1.35, 1.2), clamp(v.mul(film.mul(0.8).oneMinus()).add(0.5), 0, 1)).mul(mix(vec3(1), vec3(0.955, 1.0, 1.065), white))).mul(T.dark), wet: worn.mul(wet) };
  }

  // the same swathes of plain, dry and lush grass for what stands on the ground (sward.js; in the vertex shader): base: the ground's own colour, p: where (x, z)
  function tone(base, p) {
    const big = texture(noise, p.mul(1 / 540).add(0.13)).level(0).r, mid = texture(noise, p.mul(1 / 118).add(0.41)).level(0).r, kind = big.sub(0.5).add(mid.sub(0.5).mul(0.5)).toVar(), green = smoothstep(-0.004, 0.034, base.g.sub(max(base.r, base.b).mul(0.98)));
    const damp = smoothstep(-0.01, -0.14, kind), grown = base.mul(mix(vec3(1), mix(mix(mix(vec3(0.93, 0.95, 0.88), vec3(1.2, 1.06, 0.8), smoothstep(0.03, 0.19, kind)), vec3(0.64, 0.77, 0.71), damp), mix(vec3(1.5, 1.12, 0.84), vec3(1.04, 0.84, 0.72), damp), COLD), green)).toVar();
    return mix(grown, vec3(dot(grown, vec3(0.3, 0.6, 0.1))), green.mul(T.mute)).mul(T.dark);
  }

  // ---------------------------------------------------------------- the wear map
  function tread(x, y, r, a) { // battlefield px
    const fx = x / CELL, fy = (y + MARGIN) / CELL, k = r / CELL, i0 = Math.max(0, Math.ceil(fx - k)), i1 = Math.min(w - 1, Math.floor(fx + k)), j0 = Math.max(0, Math.ceil(fy - k)), j1 = Math.min(h - 1, Math.floor(fy + k));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = ((i - fx) ** 2 + (j - fy) ** 2) / (k * k); if (d < 1) { const n = j * w + i; A[n] += a * (1 - d) * (1 - A[n]); } }
    dirty = true;
  }
  function heal(x, y, r, a) { // (an old crater grows over: world.js heal)
    const fx = x / CELL, fy = (y + MARGIN) / CELL, k = r / CELL, i0 = Math.max(0, Math.ceil(fx - k)), i1 = Math.min(w - 1, Math.floor(fx + k)), j0 = Math.max(0, Math.ceil(fy - k)), j1 = Math.min(h - 1, Math.floor(fy + k));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = ((i - fx) ** 2 + (j - fy) ** 2) / (k * k); if (d < 1) A[j * w + i] *= 1 - a * (1 - d * d); }
    dirty = true;
  }
  function send() { const d = wearTex.image.data; for (let i = 0; i < d.length; i++) d[i] = (A[i] *= 0.9977) * 255; wearTex.needsUpdate = true; dirty = false; } // (where nobody walks any more the grass comes back: half of it in six minutes)
  // The trails a match of this age (s) would have left: from every base's front to the one across, row by row, each a cheapest way round
  // the rocks, ponds and houses with a little wandering of its own; churned ground where they meet.
  function trails(map, age, seed) {
    const k = clamp1((age - 40) / 360); if (!(k > 0) || !map || map.empty) return;
    const G = 16, nx = Math.ceil(S.W / G), R = rng(seed * 17 + 3), LH = S.LANE_H || S.H, front = (S.FRONT_X || S.BUILD_X || 300) + 10, bad = { [TR.WATER ?? 5]: 1, 9: 1, 11: 1, 4: 1, 8: 1, 2: 1 };
    for (let b = 0; b < (S.BASES || 1); b++) { const oy = b * S.BASE_DY;
      const y0 = oy + 60, ny = Math.floor((LH - 120) / G), cost = new Float32Array(nx * ny), from = new Int8Array(nx * ny), C = new Float32Array(nx * ny);
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = (i + 0.5) * G, y = y0 + (j + 0.5) * G, t = TR.typeAt(map, x, y); C[i * ny + j] = bad[t] ? 60 : t === 1 ? 4 : 1; }
      for (let i = 1; i < nx - 1; i++) for (let j = 1; j < ny - 1; j++) if (C[i * ny + j] < 5 && (C[i * ny + j - 1] > 50 || C[i * ny + j + 1] > 50 || C[(i + 1) * ny + j] > 50 || C[(i - 1) * ny + j] > 50)) C[i * ny + j] += 2; // (not along the very edge)
      for (let n = 0; n < 9; n++) {
        const row = (n + 0.5) / 9 * ny, ph = R() * 6.283, f = 0.05 + R() * 0.05, a = ny * (0.05 + R() * 0.09), i0 = Math.floor(front / G), i1 = nx - i0;
        for (let i = i0; i < i1; i++) { const mid = 1 - Math.abs(i / nx - 0.5) * 2, want = row + (ny / 2 - row) * mid * 0.42 + Math.sin(i * f + ph) * a; for (let j = 0; j < ny; j++) {
          let b = 1e9, o = 0; if (i === i0) b = 0; else for (let d = -1; d <= 1; d++) { const q = j + d; if (q < 0 || q >= ny) continue; const v = cost[(i - 1) * ny + q] + (d ? 0.5 : 0); if (v < b) { b = v; o = d; } }
          cost[i * ny + j] = b + C[i * ny + j] + Math.abs(j - want) * 0.16; from[i * ny + j] = o; } }
        let j = 0; for (let q = 1; q < ny; q++) if (cost[(i1 - 1) * ny + q] < cost[(i1 - 1) * ny + j]) j = q;
        const P = []; for (let i = i1 - 1; i >= i0; i--) { P.push([(i + 0.5) * G, y0 + (j + 0.5) * G]); j += from[i * ny + j]; }
        const Q = P.map((p, i) => { let v = 0, m = 0; for (let d = -3; d <= 3; d++) { const q = P[Math.min(P.length - 1, Math.max(0, i + d))]; v += q[1]; m++; } return [p[0], v / m]; });
        const wide = 6 + R() * 7, deep = (0.2 + 0.2 * R()) * k;
        for (let i = 1; i < Q.length; i++) for (let s = 0; s < 4; s++) { const u = s / 4, on = Math.min(1, i / 16, (Q.length - i) / 16), x = Q[i - 1][0] + (Q[i][0] - Q[i - 1][0]) * u, y = Q[i - 1][1] + (Q[i][1] - Q[i - 1][1]) * u; tread(x + (R() - 0.5) * 5, y + (R() - 0.5) * 6, wide * (0.7 + R() * 0.7) * (0.6 + 0.4 * on), deep * on * on); } // (it begins as a few footprints)
        for (const [x, y] of Q) { const m = Math.abs(x / S.W - 0.5); if (m < 0.17 && R() < 0.8 * (1 - m / 0.17)) tread(x + (R() - 0.5) * 70, y + (R() - 0.5) * 80, 10 + R() * 26, (0.16 + R() * 0.3) * k); } // where the armies meet
      }
    }
  }
  return LAB.last = {
    T, lay, tread, heal, tone, map: wearTex, cold: COLD,
    build(s, map) {
      w = Math.ceil(S.W / CELL); h = Math.ceil((S.H + 2 * MARGIN) / CELL); A = new Float32Array(w * h); was.clear();
      wearTex.dispose(); wearTex.image = { data: new Uint8Array(w * h), width: w, height: h };
      trails(map, s.t || 0, map && map.seed || 1); send();
    },
    // the units you see tread the ground down as they go (a fight on the spot churns it too)
    walk(s, dt, seen) {
      clock += dt; if (clock - at < TREAD_T) return; const gone = clock - at; at = clock;
      if (gone < 2) for (const u of s.units) {
        if (!u.alive || u.fly || (u.def && (u.def.sea || u.def.fly)) || !seen(u.x, u.y)) { was.delete(u.id); continue; }
        const p = was.get(u.id); if (!p) { was.set(u.id, [u.x, u.y]); continue; }
        const d = Math.hypot(u.x - p[0], u.y - p[1]), r = Math.max(3.4, Math.min(9, (u.r || 5) * 0.9)); p[0] = u.x; p[1] = u.y; if (d > 40) continue;
        tread(u.x, u.y, r, (0.003 + Math.min(d, 8) * 0.0034) * (r > 6 ? 2.2 : 1)); // (ten men over the same spot bend the grass, thirty wear it through)
        const foe = u.aim, arm = u.weapons && u.weapons[0]; if (d < 2 && foe && foe.alive && arm) { if (arm.melee && Math.hypot(foe.x - u.x, foe.y - u.y) < 34) { const a = Math.random() * 6.283, q = 4 + Math.random() * 13; tread(u.x + Math.cos(a) * q, u.y + Math.sin(a) * q, r * 1.9, 0.07); } else tread(u.x, u.y, r * 1.3, 0.01); } // (a melee tramples its place to mud within seconds; who shoots treads his own spot bare)
      }
      if (dirty && clock - sentAt > 1.2) { sentAt = clock; send(); }
    },
    wear: () => ({ w, h, A })
  };
}
