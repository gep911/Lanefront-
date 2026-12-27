// Empires Front 3D view: the drawn clumps of grass that stand on the land (meadow.js). One sheet, 1024 px square, painted here blade by blade when the view starts, so there is no file to load:
// short turf, clover, trodden grass, tips that look out of the snow, long grass that falls over at its tips, dry stalks with ears, reeds, fern, dock and nettle, heather, the orcs' dead spikes,
// flowers, a thistle. Each stands on the lower edge of its box, dark blades behind, light ones in front, each with a shadow on what is behind it.
// The sheet holds no colours, for a clump takes those of the place where it stands: red: how bright (half: as the place), green: how far it is a head (a flower, a bulrush, snow) with a colour of
// its own, blue: how far this blade is straw, alpha: where something is. Its smaller sizes keep as much of every clump as the first one has: from afar nothing gets thin and nothing flickers.
import * as THREE from 'three/webgpu';

export const SIDE = 1024;
// the boxes: eight low ones (256 x 128) in the first two rows, twelve high ones (256 x 256) under them. n: 0 .. 19 -> x, y, width, height
export const boxOf = n => n < 8 ? [n % 4 * 256, (n >> 2) * 128, 256, 128] : [(n - 8) % 4 * 256, 256 + ((n - 8) >> 2) * 256, 256, 256];
export const KIND = { turf: 0 /* .. 3 */, clover: 4, flat: 5, snow: 6, dryturf: 7, long: 8 /* .. 10 */, ears: 11 /* 12 */, reed: 13, fern: 14, dock: 15, heath: 16, spike: 17, bloom: 18, thistle: 19 };

const rng = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const X2 = 2; // (painted twice as large, then made smaller: smooth edges)
const SHAPE = [t => (0.62 + 0.38 * Math.min(1, t * 3)) * Math.pow(1 - t, 0.62) * 1.12, t => Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94)), 0.72), t => 1 - t * 0.45, t => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2))]; // (across a blade, a leaf, a stalk, a grain: how wide at 0 .. 1 of its length)

function painter(w, h) {
  const W = w * X2, H = h * X2, V = new Float32Array(W * H), O = new Float32Array(W * H), D = new Float32Array(W * H), A = new Uint8Array(W * H), S = new Int32Array(W * H); let id = 0;
  // from (x, y) l long, leaning by a (0: straight up, over to the right), bent by c more at its tip; w wide; v0, v1: how bright at its foot and at its tip
  const go = (x, y, l, a, c, f) => { const n = Math.ceil(l * X2 / 0.8), d = l / n; for (let i = 0; i <= n; i++) { const t = i / n, b = a + c * t * t; f(x, y, t, Math.sin(b), Math.cos(b)); x += Math.sin(b) * d; y += Math.cos(b) * d; } return [x, y]; };
  const end = (x, y, l, a, c) => { for (let i = 0; i < 24; i++) { const t = i / 24, b = a + c * t * t; x += Math.sin(b) * l / 24; y += Math.cos(b) * l / 24; } return [x, y]; };
  const P = {
    end,
    stroke(x, y, l, a, c, wide, v0, v1, o = {}) {
      const { dry = 0, own = 0, shape = 0, rib = 0, cast = 0.7 } = o, f = SHAPE[shape]; let L = l; for (let k = 0; k < 14; k++) { const e = end(x, y, L, a, c); if (e[0] > 5 && e[0] < w - 5 && e[1] < h - 5) break; L *= 0.92; } // (none is cut off by its box)
      id++; if (cast < 1) go(x, y, L, a, c, (px, py, t, sn, cs) => { const r = wide / 2 * f(t), m = 2.6 + wide * 0.12; for (let e = r; e < r + m; e += 0.5) for (const s of [-1, 1]) { const u = Math.round((px + cs * e * s + 1) * X2), q = Math.round((py - sn * e * s - 1.5) * X2); if (u < 0 || q < 0 || u >= W || q >= H) continue; const k = q * W + u; if (A[k] && S[k] !== id) { S[k] = id; V[k] *= cast + (1 - cast) * (e - r) / m; } } });
      return go(x, y, L, a, c, (px, py, t, sn, cs) => { const r = wide / 2 * f(t), v = v0 + (v1 - v0) * Math.pow(t, 0.8); for (let e = -r; e <= r; e += 0.42) { const u = Math.round((px + cs * e) * X2), q = Math.round((py - sn * e) * X2); if (u < 0 || q < 0 || u >= W || q >= H) continue; const k = q * W + u, s = r > 0 ? e / r : 0; V[k] = v * (1 - 0.15 * s) * (rib && Math.abs(s) < 0.16 ? 1 + rib : 1); O[k] = own; D[k] = Math.min(1, dry + 0.45 * Math.max(0, t - 0.72) / 0.28 * (own ? 0 : 1)); A[k] = 1; } });
    },
    // smaller again: into the sheet's box; what is clear takes the clump's own mean, or it gets dark rims from afar
    into(out, x0, y0) {
      let m = [0, 0, 0], n = 0; for (let k = 0; k < A.length; k++) if (A[k]) { m[0] += V[k]; m[1] += O[k]; m[2] += D[k]; n++; } m = m.map(v => v / Math.max(1, n));
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let a = 0, v = 0, o = 0, d = 0; for (let q = 0; q < X2; q++) for (let p = 0; p < X2; p++) { const k = (j * X2 + q) * W + i * X2 + p; if (A[k]) { a++; v += V[k]; o += O[k]; d += D[k]; } } const e = ((y0 + j) * SIDE + x0 + i) * 4, c = a ? [v / a, o / a, d / a] : m; for (let q = 0; q < 3; q++) out[e + q] = Math.max(0, Math.min(255, c[q] * 255)); out[e + 3] = a / (X2 * X2) * 255; }
    }
  };
  return P;
}

// ---------------------------------------------------------------- the clumps. (x: 0 .. 256, y: up from the lower edge)
function blades(P, R, o) { // a tuft of blades: they fan out from its middle and fall over at their tips. n of them, l0 .. l1 long, wide, spread: how wide it stands, fall: how far they bend over, dry: the share of straw among them
  const { n, l0, l1, wide, spread, fall, dry = 0.15, lean = 0.75, v = 1 } = o, r = (a, b) => a + (b - a) * R();
  for (let i = 0; i < n; i++) { const q = i / (n - 1), u = r(-1, 1) * (1 - q * 0.12), k = (0.62 + 0.46 * q) * v, s = R() < 0.82 ? Math.sign(u || 1) : -Math.sign(u || 1), L = r(l0, l1) * (1 - 0.34 * u * u) * (1.06 - q * 0.22), d = R() < dry ? r(0.6, 1) : r(0, 0.22); P.stroke(128 + u * spread, 1 + u * u * 5 + r(0, 3), L, u * lean + r(-0.16, 0.16), s * r(0.25, 1) * fall, wide * r(0.8, 1.25), 0.19 * k, 0.66 * k, { dry: d }); }
}
const DRAW = [
  (P, R) => blades(P, R, { n: 34, l0: 62, l1: 118, wide: 11, spread: 96, fall: 0.8, lean: 0.55 }),
  (P, R) => blades(P, R, { n: 28, l0: 54, l1: 108, wide: 13, spread: 90, fall: 1.1, lean: 0.62, dry: 0.08 }),
  (P, R) => { blades(P, R, { n: 22, l0: 50, l1: 112, wide: 11, spread: 98, fall: 0.6, lean: 0.5, dry: 0.3 }); leaves(P, R, 9, 26, 92); },
  (P, R) => { blades(P, R, { n: 26, l0: 56, l1: 104, wide: 12, spread: 84, fall: 1, lean: 0.7, dry: 0.1 }); for (let i = 0; i < 5; i++) flower(P, R, 40 + i * 42 + R() * 16, 58 + R() * 34, 9); },
  // clover and other low herbs: round leaves in threes, white heads between them
  (P, R) => { leaves(P, R, 40, 74, 104); for (let i = 0; i < 6; i++) { const x = 34 + i * 36 + R() * 12, y = 62 + R() * 30; for (let j = 0; j < 9; j++) P.stroke(x + (R() - 0.5) * 9, y + (R() - 0.5) * 9, 9, (R() - 0.5) * 3, 0, 5, 0.6, 0.98, { own: 1, shape: 1, cast: 0.9 }); } },
  // trodden: it lies over, blade on blade
  (P, R) => { for (let i = 0; i < 74; i++) { const q = i / 73, s = R() < 0.58 ? 1 : -1, x = s > 0 ? 8 + R() * 176 : 248 - R() * 176; P.stroke(x, 2 + (1 - q) * 74 * R(), 44 + R() * 52, s * (0.7 + R() * 0.8), s * (R() * 0.9 - 0.2), 6.5 + R() * 3, 0.2 + q * 0.1, 0.36 + q * 0.22, { dry: 0.15 + R() * 0.7, cast: 0.6 }); } },
  // what looks out of the snow: a few dead tips
  (P, R) => { for (let i = 0; i < 22; i++) { const u = R() * 2 - 1, q = i / 21; P.stroke(128 + u * 66, 2, 54 + R() * 62 * (1 - 0.4 * u * u), u * 0.55 + (R() - 0.5) * 0.4, (R() - 0.3) * Math.sign(u) * 1.1, 6 + R() * 3, 0.26 + q * 0.1, 0.5 + q * 0.16, { dry: 0.7 + R() * 0.3 }); } },
  (P, R) => blades(P, R, { n: 30, l0: 50, l1: 116, wide: 9.5, spread: 96, fall: 0.9, lean: 0.55, dry: 0.62 }),
  // long grass: a fountain that falls over at the tips
  (P, R) => blades(P, R, { n: 32, l0: 128, l1: 246, wide: 12.5, spread: 62, fall: 1.5, lean: 0.42 }),
  (P, R) => blades(P, R, { n: 26, l0: 140, l1: 250, wide: 14, spread: 54, fall: 1.05, lean: 0.36, dry: 0.08 }),
  (P, R) => { blades(P, R, { n: 26, l0: 110, l1: 216, wide: 12, spread: 66, fall: 1.8, lean: 0.5, dry: 0.26 }); for (let i = 0; i < 4; i++) ear(P, R, 80 + i * 30 + R() * 12, 0, 196 + R() * 26, (i - 1.5) * 0.2, (i - 1.5) * 0.3, 0.45); },
  // dry stalks with ears
  (P, R) => { blades(P, R, { n: 34, l0: 70, l1: 186, wide: 8.5, spread: 66, fall: 1.5, lean: 0.55, dry: 0.7 }); for (let i = 0; i < 13; i++) { const u = (i * 5 % 13 - 6) / 6.4 + (R() - 0.5) * 0.3; ear(P, R, 128 + u * 40, 0, 128 + R() * 104, u * 0.36 + (R() - 0.5) * 0.16, u * 0.6 + (R() - 0.3) * 0.7, 0.7 + R() * 0.3); } },
  (P, R) => { blades(P, R, { n: 38, l0: 90, l1: 220, wide: 8.5, spread: 62, fall: 1.8, lean: 0.46, dry: 0.62 }); for (let i = 0; i < 8; i++) { const u = (i * 5 % 8 - 3.5) / 4 + (R() - 0.5) * 0.36; ear(P, R, 128 + u * 40, 0, 140 + R() * 92, u * 0.42 + (R() - 0.5) * 0.2, u * 0.9 + (R() - 0.5) * 0.8, 0.85); } },
  // reeds: stiff broad blades, brown bulrushes over them
  (P, R) => { blades(P, R, { n: 20, l0: 150, l1: 250, wide: 11.5, spread: 58, fall: 0.5, lean: 0.24, dry: 0.12 }); for (const [x, l, a] of [[104, 226, -0.1], [142, 240, 0.05], [166, 204, 0.16]]) { const e = P.stroke(x, 0, l, a, a * 0.5, 4.6, 0.36, 0.6, { shape: 2, dry: 0.5 }); P.stroke(e[0] - Math.sin(a) * 44, e[1] - 44, 36, a * 1.2, 0, 13, 0.34, 0.6, { own: 1, shape: 3, rib: 0.3 }); } },
  // fern: fronds that arch out from the middle, leaflets down both sides of each
  (P, R) => { for (const [a, c, l, k] of [[-0.95, -0.7, 150, 0.7], [0.9, 0.8, 154, 0.72], [-0.5, -0.8, 196, 0.82], [0.55, 0.75, 190, 0.84], [-0.12, -0.55, 216, 0.95], [0.16, 0.6, 180, 1.05]]) { const x0 = 128 + a * 14; P.stroke(x0, 0, l, a, c, 5, 0.3 * k, 0.5 * k, { shape: 2, dry: 0.3 }); for (let i = 2; i < 17; i++) for (const s of [-1, 1]) { const t = i / 17, e = P.end(x0, 0, l * t, a, c * t * t), b = a + c * t * t; P.stroke(e[0], e[1], 46 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.8)) + 5, b + s * 1.12, s * 0.35, 10.5, 0.27 * k, 0.6 * k, { shape: 1, cast: 0.66, dry: t > 0.85 ? 0.3 : 0 }); } } },
  // dock and nettle: broad leaves low down, a stalk with leaves in pairs
  (P, R) => { for (const [x, l, a, c] of [[118, 216, -0.12, -0.1], [146, 176, 0.18, 0.16]]) { P.stroke(x, 0, l, a, c, 6, 0.3, 0.5, { shape: 2 }); for (let i = 2; i < 9; i++) for (const s of [-1, 1]) { const t = i / 9, e = P.end(x, 0, l * t, a, c * t * t); P.stroke(e[0], e[1], 58 * (1.05 - t * 0.62), a + s * (1.35 - t * 0.5), s * 0.5, 22 * (1.05 - t * 0.6), 0.22 + t * 0.14, 0.46 + t * 0.18, { shape: 1, rib: 0.3, cast: 0.6 }); } } for (let i = 0; i < 13; i++) { const u = (i * 5 % 13 - 6) / 6; P.stroke(128 + u * 30, 0, 74 + R() * 50, u * 1.05 + (R() - 0.5) * 0.3, u * 0.9, 23, 0.18 + i * 0.008, 0.44 + i * 0.016, { shape: 1, rib: 0.35, cast: 0.55, dry: R() < 0.2 ? 0.7 : 0 }); } },
  // heather: a low bush of wiry twigs, in bloom at the top
  (P, R) => { for (let i = 0; i < 40; i++) { const q = i / 39, u = R() * 2 - 1, l = (120 + R() * 80) * (1 - 0.35 * u * u) * (1.05 - q * 0.3), a = u * 0.75, c = (R() - 0.5) * 0.5, x = 128 + u * 54; P.stroke(x, 0, l, a, c, 5, 0.24 + q * 0.1, 0.4 + q * 0.12, { shape: 2, dry: 0.3 }); for (let j = 4; j < 13; j++) for (const s of [-1, 1]) { const t = j / 13, e = P.end(x, 0, l * t, a, c * t * t); P.stroke(e[0], e[1], 11, a + s * 0.9, 0, 6.5, 0.34 + q * 0.12, 0.5 + q * 0.2, { shape: 1, own: t > 0.5 ? 1 : 0, cast: 0.9 }); } } },
  // the orcs' land: stiff dead spikes, some of them broken
  (P, R) => { for (let i = 0; i < 24; i++) { const q = i / 23, u = R() * 2 - 1, l = (96 + R() * 140) * (1 - 0.3 * u * u), a = u * 0.62 + (R() - 0.5) * 0.2, k = 0.7 + q * 0.4; if (i % 5 === 2) { const e = P.stroke(128 + u * 58, 0, l * 0.55, a, 0, 8, 0.24 * k, 0.5 * k, { shape: 2, dry: 0.9 }); P.stroke(e[0], e[1], l * 0.42, a + Math.sign(u || 1) * 1.7, 0.2, 8, 0.48 * k, 0.6 * k, { dry: 1 }); } else P.stroke(128 + u * 58, 0, l, a, u * 0.25, 9.5 + R() * 4, 0.24 * k, 0.6 * k, { dry: 0.5 + R() * 0.5 }); } },
  // flowers of one kind in thin grass
  (P, R) => { blades(P, R, { n: 20, l0: 80, l1: 170, wide: 11, spread: 74, fall: 1.2, lean: 0.55, dry: 0.12 }); for (let i = 0; i < 9; i++) { const u = (i * 5 % 9 - 4) / 4.4, l = 120 + R() * 96, a = u * 0.36, e = P.stroke(128 + u * 48, 0, l, a, u * 0.3, 6.5, 0.2, 0.46, { shape: 2 }); flower(P, R, e[0], e[1], 13.5); } },
  // a thistle: spiny leaves up its stem, purple heads
  (P, R) => { for (const [x, l, a, c] of [[126, 206, 0, 0.08], [150, 150, 0.36, 0.2], [104, 160, -0.34, -0.2]]) { P.stroke(x, 0, l, a, c, 7, 0.3, 0.46, { shape: 2 }); for (let i = 1; i < 9; i++) for (const s of [-1, 1]) { const t = i / 9.5, e = P.end(x, 0, l * t, a, c * t * t), L = 56 * (1.05 - t * 0.6); P.stroke(e[0], e[1], L, a + s * (1.2 - t * 0.3), -s * 0.5, 12, 0.36, 0.62, { cast: 0.8 }); for (const g of [0.4, 0.7]) P.stroke(e[0] + Math.sin(a + s * 1.15) * L * g, e[1] + Math.cos(a + s * 1.15) * L * g, 13, a + s * 0.35, 0, 6, 0.46, 0.66, { cast: 1 }); } const e = P.end(x, 0, l, a, c); P.stroke(e[0], e[1] - 8, 24, a, 0, 22, 0.3, 0.44, { shape: 3 }); for (let j = 0; j < 9; j++) P.stroke(e[0], e[1] + 8, 24, a + (j - 4) * 0.17, 0, 6, 0.5, 0.92, { own: 1, cast: 0.85 }); } }
];
function leaves(P, R, n, high, wide) { for (let i = 0; i < n; i++) { const q = i / n, x = 128 + (R() * 2 - 1) * wide, y = 8 + (1 - q * 0.8) * high * R(), s = 13 + R() * 7, b = R() * 6.28; for (let j = 0; j < 3; j++) P.stroke(x, y, s, b + j * 2.094, 0, s * 0.95, 0.36 + q * 0.12, 0.5 + q * 0.14, { shape: 1, rib: 0.2, cast: 0.8 }); } }
function flower(P, R, x, y, s) { const b = R() * 6.28; for (let j = 0; j < 6; j++) P.stroke(x, y, s, b + j * 1.047, 0, s * 0.72, 0.66, 0.96, { own: 1, shape: 1, cast: 0.85 }); P.stroke(x, y - s * 0.24, s * 0.5, 0, 0, s * 0.5, 0.62, 0.8, { shape: 3, dry: 1, cast: 0.8 }); }
function ear(P, R, x, y, l, a, c, dry) { const k = 0.9 + R() * 0.16; P.stroke(x, y, l, a, c, 5.6, 0.2, 0.46 * k, { shape: 2, dry }); for (let i = 0; i < 12; i++) { const t = 0.7 + i * 0.026, q = P.end(x, y, l * t, a, c * t * t), b = a + c * t * t, s = i % 2 ? 1 : -1; P.stroke(q[0], q[1], 16 - i * 0.6, b + s * 0.34, 0, 5.6, 0.36 * k, 0.62 * k, { shape: 1, dry: 1, cast: 0.8 }); } }

// ---------------------------------------------------------------- the sheet and its smaller sizes
export function paintTufts() { // -> [{ data, width, height }, ...], each half as large as the one before
  const base = new Uint8Array(SIDE * SIDE * 4); DRAW.forEach((f, n) => { const [x, y, w, h] = boxOf(n), P = painter(w, h); f(P, rng(7919 * (n + 3))); P.into(base, x, y); });
  const out = [{ data: base, width: SIDE, height: SIDE }]; let last = base, raw = new Float32Array(SIDE * SIDE); for (let i = 0; i < raw.length; i++) raw[i] = base[i * 4 + 3];
  const share = DRAW.map((_, n) => { const [x, y, w, h] = boxOf(n); let c = 0; for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (raw[j * SIDE + i] > 127) c++; return c / (w * h); }), gain = DRAW.map(() => 1);
  for (let s = SIDE / 2; s >= 1; s >>= 1) {
    const d = new Uint8Array(s * s * 4), a = new Float32Array(s * s), S = s * 2;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const k = (j * S + i) * 2, e = (j * s + i) * 4; let w = 0, r = 0, g = 0, b = 0, z = 0; for (let n = 0; n < 4; n++) { const q = k + (n & 1) + (n >> 1) * S, v = raw[q] + 0.5; w += v; z += raw[q]; r += last[q * 4] * v; g += last[q * 4 + 1] * v; b += last[q * 4 + 2] * v; } d[e] = r / w; d[e + 1] = g / w; d[e + 2] = b / w; a[j * s + i] = z / 4; }
    // (averaged, thin blades fall under the half that shows: each clump's alpha is raised until as much of it shows as in the first size)
    DRAW.forEach((_, n) => { const [x, y, w, h] = boxOf(n).map(v => v * s / SIDE); if (h >= 4) { const T = new Uint32Array(256); for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) T[a[j * s + i] | 0]++; let t = 255, c = 0; while (t > 1 && (c += T[t]) < share[n] * w * h) t--; gain[n] = Math.min(6, Math.max(1, 127.5 / t)); } for (let j = Math.floor(y); j < Math.max(y + h, Math.floor(y) + 1); j++) for (let i = Math.floor(x); i < Math.max(x + w, Math.floor(x) + 1); i++) d[(j * s + i) * 4 + 3] = Math.min(255, a[j * s + i] * gain[n]); });
    out.push({ data: d, width: s, height: s }); last = d; raw = a;
  }
  return out;
}
export function tuftSheet() {
  const m = paintTufts(), t = new THREE.DataTexture(m[0].data, SIDE, SIDE, THREE.RGBAFormat); t.name = 'Tufts'; t.mipmaps = m; t.generateMipmaps = false; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
