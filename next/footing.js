// Lanefront "next" renderer: how a building stands on the ground. A model set down on a flat yard ends in one straight line at its foot
// and seems to hover. So every finished building gets a footing: a low bank of damp earth heaped against its walls that runs out
// raggedly, broken stone and grit in it, weeds in the corners. What it is made of goes by race and Age (FOOT below).
//
//   outline  from the model itself, once a model: what of it, and of the props beside it, lies below LOW px is drawn on a small grid;
//            from that comes how far every spot round about is from the nearest wall, how high that wall is and how deep in a corner it lies
//   patch    from the outline, once a model, race and Age: the bank (a sheet over a grid of some 3 px; its rim breaks up into grit, so it needs no
//            blending and shadows lie on it as on everything solid) and the bits (stones, blades, leaves, scrap: plain coloured triangles)
//   meshes   all the banks of a side are one mesh and all its bits another: two draws a base. They are put together anew only when a
//            building comes, changes or goes (a few copies of arrays); when one falls its footing goes with it, under the dust and rubble
// Patches are made a few milliseconds a frame. None on water, for ditches, mines and traps, or on the two lowest graphics levels.
import * as THREE from 'three/webgpu';
import { attribute, float, mix, normalViewGeometry, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { LitMaterial } from './light.js';
import { seenAt, fogged } from './rig.js';
import { detail } from './patina.js';
import { rng } from './kit.js';

const LOW = 3, REACH = 7, PAD = 11, G = 3.4; // (px: how high up counts as its foot; how far the bank runs out; room round the grid; a square of the bank)
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (x, y, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y); let a = x - i, b = y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); return (hash(i, j, s) * (1 - a) + hash(i + 1, j, s) * a) * (1 - b) + (hash(i, j + 1, s) * (1 - a) + hash(i + 1, j + 1, s) * a) * b; };

// earth: the bank's colour (all albedo, linear); over: what lies on it in patches, and how much; high: how high it is heaped; stones: how many, of
// which colours (blocks: cut ones among them); weeds: how many, dark at the root, light at the tip; leaves, scrap: how many
const MOSS = [0.115, 0.128, 0.05], SNOW = [0.56, 0.6, 0.65];
const FOOT = {
  hum: {
    1: { earth: [0.16, 0.108, 0.066], over: [...MOSS, 0.42], high: 1, stones: 1.15, hues: [[0.34, 0.33, 0.3], [0.27, 0.265, 0.25], [0.41, 0.4, 0.36], [0.25, 0.2, 0.15]], blocks: 0.3, weeds: 1.15, blade: [[0.05, 0.085, 0.02], [0.2, 0.27, 0.07]] },
    2: { earth: [0.15, 0.108, 0.072], over: [...MOSS, 0.34], high: 0.9, stones: 1.05, hues: [[0.34, 0.33, 0.3], [0.3, 0.15, 0.095], [0.36, 0.2, 0.13], [0.27, 0.265, 0.25]], blocks: 0.35, weeds: 1, blade: [[0.05, 0.085, 0.02], [0.2, 0.27, 0.07]] },
    3: { earth: [0.125, 0.09, 0.06], over: [0.2, 0.16, 0.11, 0.36], high: 1, stones: 1, hues: [[0.36, 0.35, 0.32], [0.29, 0.28, 0.26], [0.24, 0.19, 0.14]], blocks: 0.4, weeds: 0.8, blade: [[0.06, 0.08, 0.025], [0.23, 0.25, 0.09]], scrap: 0.15 },
    4: { earth: [0.15, 0.135, 0.115], over: [0.26, 0.24, 0.205, 0.4], high: 0.7, stones: 0.9, hues: [[0.38, 0.37, 0.35], [0.3, 0.295, 0.285], [0.22, 0.215, 0.21]], blocks: 0.35, weeds: 0.7, blade: [[0.06, 0.08, 0.025], [0.23, 0.25, 0.09]], scrap: 0.12 },
    5: { earth: [0.125, 0.115, 0.1], over: [...MOSS, 0.42], high: 0.85, stones: 1.15, hues: [[0.27, 0.265, 0.26], [0.2, 0.2, 0.205], [0.34, 0.33, 0.31]], blocks: 0.35, weeds: 1.1, blade: [[0.045, 0.07, 0.02], [0.17, 0.22, 0.07]] } },
  elf: { all: { earth: [0.11, 0.09, 0.052], over: [0.1, 0.145, 0.045, 0.6], high: 0.9, stones: 0.7, hues: [[0.3, 0.31, 0.27], [0.24, 0.26, 0.21], [0.11, 0.15, 0.06]], blocks: 0.1, weeds: 1.7, blade: [[0.035, 0.085, 0.025], [0.15, 0.3, 0.08]], leaves: 1, fall: [[0.42, 0.3, 0.07], [0.3, 0.34, 0.09], [0.13, 0.27, 0.2], [0.45, 0.2, 0.06]] } },
  dwf: { all: { earth: [0.135, 0.113, 0.09], over: [...SNOW, 0.6], high: 1.2, stones: 1.5, hues: [[0.32, 0.33, 0.35], [0.25, 0.26, 0.28], [0.38, 0.385, 0.4], [0.66, 0.71, 0.76]], blocks: 0.4, weeds: 0.25, blade: [[0.14, 0.13, 0.08], [0.45, 0.45, 0.38]] } },
  orc: { all: { earth: [0.165, 0.108, 0.069], over: [0.33, 0.215, 0.125, 0.44], high: 1.05, stones: 1, hues: [[0.32, 0.22, 0.15], [0.25, 0.17, 0.12], [0.38, 0.3, 0.22]], blocks: 0.05, weeds: 0.7, blade: [[0.12, 0.085, 0.035], [0.4, 0.31, 0.13]], scrap: 1.6 } }
};
const lookOf = (race, age) => { const F = FOOT[race] || FOOT.hum; return F[age] || F.all; };
const NOT = new Set(['moat', 'motte', 'stakes', 'pits', 'fosse', 'frise', 'fougasse', 'tankditch', 'trench', 'wire', 'minefield', 'foxholes', 'claymores', 'smartmines', 'hedgehogs', 'mire', 'thorns', 'pyremines']); // (walls that are ditches, wire or traps)

// ---------------------------------------------------------------- the outline
function* outline(geos) { // (in steps, as patch() is: end() below works through them a few milliseconds a frame)
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, step = 0; const cut = [];
  for (const g of geos) {
    const P = g.attributes.position.array, R = g.attributes.rig && g.attributes.rig.array, I = g.index ? g.index.array : null, n = I ? I.length : P.length / 3;
    for (let t = 0; t < n; t += 3) {
      if (++step % 3000 === 0) yield;
      const a0 = (I ? I[t] : t) * 3, b0 = (I ? I[t + 1] : t + 1) * 3, c0 = (I ? I[t + 2] : t + 2) * 3; if (P[a0 + 1] > LOW && P[b0 + 1] > LOW && P[c0 + 1] > LOW) continue;
      const v = I ? [I[t], I[t + 1], I[t + 2]] : [t, t + 1, t + 2];
      if (R && R.length === P.length / 3 * 4 && (R[v[0] * 4 + 3] || R[v[1] * 4 + 3])) continue; // (what turns or waves does not stand on the ground)
      const q = [];
      for (let k = 0; k < 3; k++) {
        const i = v[k] * 3, j = v[(k + 1) % 3] * 3, a = P[i + 1], b = P[j + 1]; if (a <= LOW) q.push(P[i], P[i + 2]);
        if ((a <= LOW) !== (b <= LOW)) { const f = (LOW - a) / (b - a); q.push(P[i] + (P[j] - P[i]) * f, P[i + 2] + (P[j + 2] - P[i + 2]) * f); }
      }
      for (let i = 0; i < q.length; i += 2) { if (q[i] < x0) x0 = q[i]; if (q[i] > x1) x1 = q[i]; if (q[i + 1] < z0) z0 = q[i + 1]; if (q[i + 1] > z1) z1 = q[i + 1]; }
      cut.push(q);
    }
  }
  if (!cut.length || x1 - x0 > 260 || z1 - z0 > 260) return null;
  x0 = Math.floor(x0) - PAD; z0 = Math.floor(z0) - PAD; const w = Math.ceil(x1) + PAD - x0 + 1, h = Math.ceil(z1) + PAD - z0 + 1, n = w * h, on = new Uint8Array(n);
  yield;
  for (const q of cut) {
    if (++step % 1200 === 0) yield;
    const m = q.length / 2; let area = 0, ax = 1e9, bx = -1e9, az = 1e9, bz = -1e9;
    for (let k = 0; k < m; k++) {
      const x = q[k * 2] - x0, z = q[k * 2 + 1] - z0, u = q[(k + 1) % m * 2] - x0, v = q[(k + 1) % m * 2 + 1] - z0, s = Math.ceil(Math.max(Math.abs(u - x), Math.abs(v - z)) * 1.5) + 1;
      for (let i = 0; i <= s; i++) on[Math.round(z + (v - z) * i / s) * w + Math.round(x + (u - x) * i / s)] = 1;
      area += x * v - u * z; ax = Math.min(ax, x); bx = Math.max(bx, x); az = Math.min(az, z); bz = Math.max(bz, z);
    }
    if (Math.abs(area) < 3) continue;
    const sg = Math.sign(area);
    for (let j = Math.ceil(az); j <= bz; j++) for (let i = Math.ceil(ax); i <= bx; i++) { let k = 0; for (; k < m; k++) { const x = q[k * 2] - x0, z = q[k * 2 + 1] - z0, u = q[(k + 1) % m * 2] - x0, v = q[(k + 1) % m * 2 + 1] - z0; if (((u - x) * (j - z) - (v - z) * (i - x)) * sg < 0) break; } if (k === m) on[j * w + i] = 1; }
  }
  // what cannot be reached from outside is inside
  yield; const out = new Uint8Array(n), todo = new Int32Array(n + 4); let m0 = 1; out[0] = 1; const go = q => { if (!out[q] && !on[q]) { out[q] = 1; todo[m0++] = q; } };
  while (m0) { const k = todo[--m0], i = k % w; if (i > 0) go(k - 1); if (i < w - 1) go(k + 1); if (k >= w) go(k - w); if (k < n - w) go(k + w); }
  yield;
  // how far to the nearest wall (outside it is > 0, inside < 0), in two sweeps, then rounded off a little
  const far = inside => {
    const D = new Float32Array(n); for (let k = 0; k < n; k++) D[k] = (out[k] === 1) === inside ? 0 : 99;
    const sweep = (s, e, d) => { for (let k = s; k !== e; k += d) { const i = k % w; if (i === 0 || i === w - 1 || k < w || k >= n - w) continue; D[k] = Math.min(D[k], D[k - d] + 1, D[k - d * w] + 1, D[k - d * w - d] + 1.414, D[k - d * w + d] + 1.414); } };
    sweep(0, n, 1); sweep(n - 1, -1, -1); return D;
  };
  const A = far(false), B = far(true); let D = new Float32Array(n); for (let k = 0; k < n; k++) D[k] = out[k] ? A[k] - 0.5 : 0.5 - B[k];
  const blur = (S, r) => { let T = S; for (const [d, e] of [[1, w], [w, h]]) { const O = new Float32Array(n); for (let k = 0; k < n; k++) { const at = d === 1 ? k % w : (k / w) | 0; let s = 0, c = 0; for (let q = -r; q <= r; q++) if (at + q >= 0 && at + q < e) { s += T[k + q * d]; c++; } O[k] = s / c; } T = O; } return T; };
  yield; D = blur(D, 1);
  const deep = blur(Float32Array.from(out, v => 1 - v), 4); // (about 1/4 at a corner that stands out, 1/2 along a wall, 3/4 in a corner)
  yield; let top = new Float32Array(n); // how high the model is there and close by
  for (const g of geos) { const P = g.attributes.position.array; for (let i = 0; i < P.length; i += 3) { const a = Math.round(P[i] - x0), b = Math.round(P[i + 2] - z0); if (a < 0 || b < 0 || a >= w || b >= h) continue; const k = b * w + a; if (P[i + 1] > top[k]) top[k] = P[i + 1]; } }
  for (const [d, e] of [[1, w], [w, h]]) { const O = new Float32Array(n); for (let k = 0; k < n; k++) { const at = d === 1 ? k % w : (k / w) | 0; let m = 0; for (let q = -5; q <= 5; q++) if (at + q >= 0 && at + q < e) m = Math.max(m, top[k + q * d]); O[k] = m; } top = O; }
  const read = (F, x, z) => { const u = clamp(x - x0, 0, w - 1.01), v = clamp(z - z0, 0, h - 1.01), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * w + i; return (F[k] * (1 - a) + F[k + 1] * a) * (1 - b) + (F[k + w] * (1 - a) + F[k + w + 1] * a) * b; };
  return { x0, z0, w, h, D, x1: x1, dist: (x, z) => read(D, x, z), deep: (x, z) => read(deep, x, z), top: (x, z) => read(top, x, z) };
}

// ---------------------------------------------------------------- the bits: plain coloured triangles, each its own three vertices
class Bits {
  constructor(seed, earth = [0.12, 0.09, 0.06]) { this.P = []; this.N = []; this.C = []; this.R = rng(seed); this.earth = earth; }
  r(a, b) { return a + (b - a) * this.R(); }
  pick(l) { return l[Math.min(l.length - 1, (this.R() * l.length) | 0)]; }
  tri(a, b, c, ka, kb = ka, kc = ka, leaf = 0, n = null) {
    if (!n) { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const l = Math.hypot(...n) || 1; n = [n[0] / l, n[1] / l, n[2] / l]; }
    this.P.push(...a, ...b, ...c); this.N.push(...n, ...n, ...n); for (const k of [ka, kb, kc]) this.C.push(k[0], k[1], k[2], leaf);
  }
  // grit: a little pyramid
  pebble(x, y, z, r, hue) {
    const t0 = this.r(0, 6.28), k = this.r(0.8, 1.15), a = []; for (let i = 0; i < 4; i++) { const t = t0 + i * 1.571 + this.r(-0.3, 0.3), q = r * this.r(0.8, 1.25); a.push([x + Math.cos(t) * q, y - 0.1, z + Math.sin(t) * q]); }
    const m = [x + this.r(-0.3, 0.3) * r, y + r * this.r(0.6, 0.95), z + this.r(-0.3, 0.3) * r], low = hue.map(v => v * k * 0.6), top = hue.map(v => v * k); for (let i = 0; i < 4; i++) this.tri(a[i], m, a[(i + 1) % 4], low, top, low);
  }
  // a broken stone, r px: a ring of corners low down, a smaller one on top, both askew; block: a cut one (four sides), else five or six
  stone(x, y, z, r, hue, block) {
    const n = block || r < 0.9 ? 4 : 5 + (this.R() < 0.4 ? 1 : 0), t0 = this.r(0, 6.28), long = this.r(1, block ? 1.7 : 1.35), tall = r * this.r(0.55, block ? 1.05 : 1), lean = this.r(-0.3, 0.3), turn = this.r(0, 6.28), c = Math.cos(turn), s = Math.sin(turn), k = this.r(0.82, 1.16), a = [], b = [];
    const put = (u, v, w) => [x + u * c + w * s, y + v + u * lean, z + w * c - u * s];
    for (let i = 0; i < n; i++) { const t = t0 + i / n * 6.283 + this.r(-0.18, 0.18), q = this.r(0.86, 1.12) * r, i1 = this.r(0.6, 0.86) * q; a.push(put(Math.cos(t) * q * long, -0.35 * r, Math.sin(t) * q)); b.push(put(Math.cos(t + 0.1) * i1 * long, tall * this.r(0.8, 1.1), Math.sin(t + 0.1) * i1)); }
    const low = hue.map((v, i) => v * k * 0.3 + this.earth[i] * 0.5), mid = hue.map((v, i) => v * k * 0.8 + this.earth[i] * 0.15), top = hue.map(v => Math.min(0.78, v * k * 1.12)); // (earth clings to its foot; its top is washed and worn)
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.tri(a[i], b[j], a[j], low, mid, low); this.tri(a[i], b[i], b[j], low, mid, mid); }
    for (let i = 1; i < n - 1; i++) this.tri(b[0], b[i + 1], b[i], top, top, mid);
  }
  // a tuft: blades that lean out from its middle (each one triangle, seen from both sides)
  tuft(x, y, z, h, blade, n) {
    const up = [0, 1, 0];
    for (let i = 0; i < n; i++) {
      const t = i * 2.4 + this.r(-0.5, 0.5), o = this.r(0, 0.5), l = h * this.r(0.5, 1.1), out = l * this.r(0.1, 0.75), w = this.r(0.2, 0.36), turn = t + this.r(0.7, 2.4), cx = Math.cos(t), cz = Math.sin(t), wx = Math.cos(turn) * w, wz = Math.sin(turn) * w, bx = x + cx * o, bz = z + cz * o, k = this.r(0.8, 1.2), root = blade[0].map(v => v * k), tip = blade[1].map(v => v * k);
      this.tri([bx - wx, y - 0.2, bz - wz], [bx + wx, y - 0.2, bz + wz], [bx + cx * out, y + l * (1 - 0.3 * out / l), bz + cz * out], root, root, tip, 1, up);
    }
  }
  // a low weed: broad leaves flat on the ground round one root
  weed(x, y, z, r, blade) {
    const n = 5 + (this.R() * 3 | 0), t0 = this.r(0, 6.28);
    for (let i = 0; i < n; i++) {
      const t = t0 + i / n * 6.283 + this.r(-0.25, 0.25), l = r * this.r(0.7, 1.15), w = l * 0.3, c = Math.cos(t), s = Math.sin(t), k = this.r(0.75, 1.15), dark = blade[0].map(v => v * k * 1.3), lit = blade[1].map(v => v * k * 0.8), o = [x, y + 0.05, z], m1 = [x + c * l * 0.5 - s * w, y + l * 0.34, z + s * l * 0.5 + c * w], m2 = [x + c * l * 0.5 + s * w, y + l * 0.3, z + s * l * 0.5 - c * w], e = [x + c * l, y + l * 0.12, z + s * l], up = [0, 1, 0];
      this.tri(o, m1, e, dark, lit, lit, 1, up); this.tri(o, e, m2, dark, lit, dark, 1, up);
    }
  }
  leaf(x, y, z, r, hue) { const t = this.r(0, 6.28), c = Math.cos(t) * r, s = Math.sin(t) * r, a = this.r(-0.2, 0.35) * r, k = hue.map(v => v * this.r(0.8, 1.15)), up = [0, 1, 0], e = [x + c, y + a, z + s], f = [x - c, y + 0.05, z - s], g = [x - s * 0.5, y + 0.14, z + c * 0.5], h = [x + s * 0.5, y + 0.1, z - c * 0.5]; this.tri(f, g, e, k, k, k, 0.6, up); this.tri(f, e, h, k, k, k, 0.6, up); }
  // scrap: a bent plate or a bar, rusty
  scrap(x, y, z) {
    const bar = this.R() < 0.4, l = bar ? this.r(1.8, 3.4) : this.r(0.9, 1.9), w = bar ? 0.16 : l * this.r(0.45, 0.9), t = this.r(0, 6.28), c = Math.cos(t), s = Math.sin(t), tilt = this.r(0.05, 0.5) * l, k = this.pick([[0.24, 0.1, 0.045], [0.3, 0.14, 0.06], [0.17, 0.16, 0.15], [0.12, 0.11, 0.105]]), e = k.map(v => v * 1.5), h = bar ? 0.3 : 0.18;
    const p = (u, v, q) => [x + u * c - v * s, y + q + (u / l + 0.5) * tilt, z + u * s + v * c], A = p(-l / 2, -w / 2, h), B = p(l / 2, -w / 2, h), C = p(l / 2, w / 2, h * 1.6), D = p(-l / 2, w / 2, h), a = p(-l / 2, -w / 2, -0.1), b = p(l / 2, -w / 2, -0.1), d = p(-l / 2, w / 2, -0.1), f = p(l / 2, w / 2, 0);
    this.tri(A, C, B, k, e, e); this.tri(A, D, C, k, k, e); for (const [m, n, o, q] of [[a, b, A, B], [b, f, B, C], [f, d, C, D], [d, a, D, A]]) { this.tri(m, q, n, k); this.tri(m, o, q, k); }
  }
}

// ---------------------------------------------------------------- the patch of one model
function* patch(geos, F, seed, big1 = 1) { // big1: how much bigger than its model the building is drawn (its stones are no bigger for that)
  const fit = Math.pow(big1, -0.75);
  const o = yield* outline(geos); if (!o) return null; yield;
  const nx = Math.floor((o.w - 1) / G) + 1, nz = Math.floor((o.h - 1) / G) + 1, n = nx * nz, d = new Float32Array(n), y = new Float32Array(n), at = new Int32Array(n).fill(-1);
  // how high the bank is: highest against the wall, more in corners, less against what is low, trodden down before the door (its front: +x)
  const door = (x, z) => sstep(5, 9, Math.abs(z)) + (1 - sstep(5, 9, Math.abs(z))) * (1 - sstep(o.x1 - 14, o.x1 - 7, x));
  const pile = (x, z) => noise(x / 7.5, z / 7.5, seed) * 0.75 + noise(x / 3.4, z / 3.4, seed + 5) * 0.25; // (rubble lies in heaps, with low places between)
  const high = (x, z, dd) => {
    const n = pile(x, z), H = Math.min((0.7 + 7.2 * n * n) * F.high * fit * (0.45 + 1.1 * o.deep(x, z)), o.top(x, z) * 0.17) * (0.25 + 0.75 * door(x, z)), w = 2.2 + H * 1.05 + 1.6 * noise(x / 11 + 9, z / 11, seed);
    return dd < 0 ? H * clamp(1 + (dd + 0.5) / 3, 0, 1) : H * Math.pow(clamp(1 - dd / w, 0, 1), 1.6);
  };
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) { const x = o.x0 + i * G, z = o.z0 + j * G; d[k] = o.dist(x, z); y[k] = high(x, z, d[k]); }
  const pos = [], nor = [], col = [], cov = [], idx = [], vert = k => {
    if (at[k] >= 0) return at[k]; const i = k % nx, j = (k / nx) | 0, x = o.x0 + i * G, z = o.z0 + j * G, a = (y[i ? k - 1 : k] - y[i < nx - 1 ? k + 1 : k]) / (2 * G), b = (y[j ? k - nx : k] - y[j < nz - 1 ? k + nx : k]) / (2 * G), l = Math.hypot(a, 1, b), s = 0.86 + 0.28 * noise(x / 6, z / 6, seed + 3);
    pos.push(x, y[k] + 0.07, z); nor.push(a * 0.6 / l, 1 / l, b * 0.6 / l); /* (a little flatter than it is: it takes the light of the ground it lies on) */ for (let c = 0; c < 3; c++) col.push(Math.sqrt(F.earth[c] * s) * 255); col.push(clamp(d[k] / REACH, 0, 1) * 255);
    for (let c = 0; c < 3; c++) cov.push(Math.sqrt(F.over[c]) * 255); cov.push(clamp(F.over[3] + (o.deep(x, z) - 0.5) * 0.5, 0, 1) * 255); return (at[k] = pos.length / 3 - 1);
  };
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const k = j * nx + i, q = [k, k + 1, k + nx, k + nx + 1], v = q.map(p => d[p]); if (Math.min(...v) > REACH * 0.83 || Math.max(...v) < -1.6) continue;
    const [a, b, c, e] = q.map(vert); if ((i + j) & 1) idx.push(a, c, b, b, c, e); else idx.push(a, c, e, a, e, b);
  }
  yield;
  // the bits: thick along the wall in some places and none in others (rubble lies where it fell), never before the door
  const B = new Bits(seed * 31 + 7, F.earth);
  for (let j = 1; j < o.h - 1; j++) for (let i = 1; i < o.w - 1; i++) {
    if (i === 1 && j % 12 === 0) yield;
    const e = o.D[j * o.w + i]; if (e < -0.2 || e > 6.5) continue;
    const x = o.x0 + i + B.r(-0.5, 0.5), z = o.z0 + j + B.r(-0.5, 0.5), dr = door(x, z); if (dr < 0.5) continue;
    const big = sstep(4, 14, o.top(x, z)), deep = o.deep(x, z), heap = sstep(0.46, 0.7, pile(x, z)) * (0.5 + deep), near = Math.exp(-Math.max(0, e) / 1.15), grow = sstep(0.4, 0.7, noise(x / 10, z / 10 + 70, seed)) + 1.6 * sstep(0.56, 0.72, deep), Y = high(x, z, e), q = B.R();
    const p1 = 0.05 * F.stones * near * heap * big, p2 = p1 + 0.105 * F.stones * near * (0.06 + heap) * (0.3 + 0.7 * big), p3 = p2 + (0.14 * near + 0.01) * F.stones * (0.25 + heap), p4 = p3 + 0.075 * F.weeds * grow * Math.exp(-Math.abs(e - 0.6) / 1.1), p5 = p4 + 0.03 * F.weeds * grow * Math.exp(-Math.abs(e - 2) / 1.6), p6 = p5 + 0.03 * (F.leaves || 0) * Math.exp(-e / 3), p7 = p6 + 0.03 * (F.scrap || 0) * near * (0.3 + heap);
    if (q < p1) B.stone(x, Y - 0.2, z, B.r(1.35, 2.3) * fit, B.pick(F.hues), B.R() < F.blocks);
    else if (q < p2) B.stone(x, Y - 0.05, z, B.r(0.7, 1.3) * fit, B.pick(F.hues), B.R() < F.blocks);
    else if (q < p3) B.pebble(x, Y, z, B.r(0.28, 0.66) * fit, B.pick(F.hues));
    else if (q < p4) B.tuft(x, Y, z, B.r(2.2, 4.6) * (0.55 + 0.45 * big) * fit, F.blade, 6 + (B.R() * 5 | 0));
    else if (q < p5) B.weed(x, Y, z, B.r(1, 1.9) * fit, F.blade);
    else if (q < p6) B.leaf(x, Y + 0.08, z, B.r(0.4, 0.7), B.pick(F.fall));
    else if (q < p7) B.scrap(x, Y, z);
  }
  const code = Uint8Array.from(B.C, (v, i) => i % 4 === 3 ? v * 255 : Math.sqrt(Math.max(0, v)) * 255); // (colours as square roots: a byte is too coarse for dark ones)
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), col: Uint8Array.from(col), cov: Uint8Array.from(cov), idx: Uint32Array.from(idx), bp: Float32Array.from(B.P), bn: Float32Array.from(B.N), bc: code };
}

// ---------------------------------------------------------------- the two materials
function bankMaterial() {
  const m = new LitMaterial({ roughness: 0.97, metalness: 0, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -6 }); m.drinks = 0.7; m.sheen = 0.45;
  const a = attribute('fcol', 'vec4'), b = attribute('fcov', 'vec4'), wp = positionWorld, T = detail(), n1 = texture(T, wp.xz.mul(1 / 57)), n2 = texture(T, wp.zx.mul(1 / 19).add(0.31)), u3 = wp.xz.mul(1 / 13).add(0.13), n3 = texture(T, u3);
  const e = a.w.add(n1.g.sub(0.5).mul(0.5)).add(n2.g.sub(0.5).mul(0.36)); // (how far out, its rim ragged)
  const earth = a.xyz.mul(a.xyz).mul(n3.r.mul(0.8).add(0.6)).mul(mix(float(0.62), float(1.12), smoothstep(0.02, 0.45, e))), grit = smoothstep(0.66, 0.8, n3.r.mul(0.7).add(n2.r.mul(0.3)));
  const on = smoothstep(0.5, 0.63, n2.g.mul(0.58).add(n1.g.mul(0.32)).add(n3.r.mul(0.1)).add(b.w).sub(0.5));
  const c = mix(mix(earth, vec3(0.27, 0.25, 0.22), grit.mul(0.35)), b.xyz.mul(b.xyz).mul(n3.r.mul(0.5).add(0.72)), on);
  m.colorNode = fogged(c, seenAt(wp));
  m.opacityNode = smoothstep(0.3, 0.86, e).oneMinus().add(texture(T, wp.xz.mul(1 / 15).add(0.47)).r.sub(0.5).mul(0.94));
  m.relief = vec2(texture(T, u3.add(vec2(0.008, 0))).r.sub(n3.r), texture(T, u3.add(vec2(0, 0.008))).r.sub(n3.r)).mul(1.7);
  return m;
}
function bitsMaterial() {
  const m = new LitMaterial({ roughness: 0.93, metalness: 0, side: THREE.DoubleSide }), a = attribute('fcol', 'vec4'), wp = positionWorld; m.normalNode = normalViewGeometry; // (a blade has the same light on both its sides)
  m.leaf = a.w; m.colorNode = fogged(a.xyz.mul(a.xyz).mul(texture(detail(), wp.xz.add(wp.y.mul(0.7)).mul(1 / 11)).r.mul(0.62).add(0.69)), seenAt(wp));
  return m;
}

// o: { scene, S, hS(x, y): the ground's height at a spot of the field, level() }
export function createFooting({ scene, S, hS, level }) {
  const patches = new Map(), own = new Map(), sides = [null, null], due = [0, 0], wait = []; let mats = null, job = null, now = 0, last = 0, longest = 0;
  const mesh = (name, mat, order) => { const g = new THREE.InstancedBufferGeometry(), m = new THREE.Mesh(g, mat); m.name = 'footing:' + name; m.castShadow = false; m.receiveShadow = true; m.visible = false; if (order) m.renderOrder = order; scene.add(m); return m; };
  // room for nv vertices and ni corners (0: none: plain triangles)
  function room(m, kinds, nv, ni) {
    if (m.cap >= nv && (m.capI || 0) >= ni) return; const g = new THREE.InstancedBufferGeometry(), old = m.geometry; m.cap = Math.ceil(nv * 1.35) + 300; m.capI = ni ? Math.ceil(ni * 1.35) + 300 : 0;
    for (const [k, size, byte] of kinds) { const a = new THREE.BufferAttribute(byte ? new Uint8Array(m.cap * size) : new Float32Array(m.cap * size), size, !!byte); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); }
    if (m.capI) { const a = new THREE.BufferAttribute(new Uint32Array(m.capI), 1); a.setUsage(THREE.DynamicDrawUsage); g.setIndex(a); }
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); m.geometry = g; old.dispose();
  }
  const BANK = [['position', 3], ['normal', 3], ['fcol', 4, 1], ['fcov', 4, 1]], BIT = [['position', 3], ['normal', 3], ['fcol', 4, 1]];
  function side(i) {
    if (sides[i]) return sides[i]; if (!mats) mats = [bankMaterial(), bitsMaterial()];
    const s = sides[i] = { bank: mesh('bank' + i, mats[0], 3), bits: mesh('bits' + i, mats[1]) }; room(s.bank, BANK, 4000, 16000); room(s.bits, BIT, 16000, 0); return s;
  }
  // a patch where its building stands: moved, turned, scaled, on the ground
  function stand(p, q) {
    const c = Math.cos(q.yaw), n = Math.sin(q.yaw), s = q.s, move = (P, N) => {
      const a = new Float32Array(P.length), b = new Float32Array(P.length);
      for (let i = 0; i < P.length; i += 3) { const x = q.x + (P[i] * c + P[i + 2] * n) * s, z = q.z + (P[i + 2] * c - P[i] * n) * s; a[i] = x; a[i + 1] = P[i + 1] * s + hS(x + S.W / 2, z + S.MID); a[i + 2] = z; b[i] = N[i] * c + N[i + 2] * n; b[i + 1] = N[i + 1]; b[i + 2] = N[i + 2] * c - N[i] * n; }
      return [a, b];
    };
    [q.pos, q.nor] = move(p.pos, p.nor); [q.bp, q.bn] = move(p.bp, p.bn); q.p = p;
  }
  function fill(i) { // a side's two meshes anew
    const l = [...own.values()].filter(q => q.side === i && q.p); let nv = 0, ni = 0, nb = 0; for (const q of l) { nv += q.pos.length / 3; ni += q.p.idx.length; nb += q.bp.length / 3; }
    if (!l.length && !sides[i]) return; const { bank, bits } = side(i); room(bank, BANK, nv, ni); room(bits, BIT, nb, 0);
    const A = bank.geometry.attributes, B = bits.geometry.attributes, I = bank.geometry.index, box = new THREE.Box3(), v = new THREE.Vector3(); let o = 0, t = 0, b = 0;
    for (const q of l) {
      A.position.array.set(q.pos, o * 3); A.normal.array.set(q.nor, o * 3); A.fcol.array.set(q.p.col, o * 4); A.fcov.array.set(q.p.cov, o * 4); for (let k = 0; k < q.p.idx.length; k++) I.array[t + k] = q.p.idx[k] + o;
      B.position.array.set(q.bp, b * 3); B.normal.array.set(q.bn, b * 3); B.fcol.array.set(q.p.bc, b * 4); o += q.pos.length / 3; t += q.p.idx.length; b += q.bp.length / 3; box.expandByPoint(v.set(q.x - 90, 0, q.z - 90)); box.expandByPoint(v.set(q.x + 90, 12, q.z + 90));
    }
    for (const [m, n, c] of [[bank, o, t], [bits, b, b]]) {
      const g = m.geometry; for (const a of Object.values(g.attributes)) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } if (g.index) { g.index.clearUpdateRanges(); g.index.addUpdateRange(0, c); g.index.needsUpdate = true; }
      g.setDrawRange(0, c); g.instanceCount = c ? 1 : 0; m.visible = c > 0; if (c) box.getBoundingSphere(g.boundingSphere);
    }
  }
  return {
    // a finished building as it is drawn now (view.js, every frame): who, which side, its pool (its model and the props drawn with it), place, turn, size
    put(id, i, pool, x, z, yaw, s, race, age, def, key) {
      if (level() < 2 || def.sea || def.cat === 'mine' || pool.spin || NOT.has(key) || !pool.src) return;
      let q = own.get(id); const n = pool.also ? pool.also.length : 0;
      if (q && q.pool === pool && q.n === n && q.x === x && q.z === z && q.age === age && q.yaw === yaw) { q.t = now; return; }
      if (q) { q.gone = true; if (q.p) due[q.side] = 1; } const old = q && q.x === x && q.z === z ? q : null;
      q = { side: i ? 1 : 0, pool, n, x, z, yaw, s, race, age, t: now, key: pool.key + '|' + n + '|' + race + age + '|' + s }; if (old && old.p) Object.assign(q, { p: old.p, pos: old.pos, nor: old.nor, bp: old.bp, bn: old.bn }); // (the old one stays until the new one is made)
      own.set(id, q); wait.push(q);
    },
    end() { // after all buildings of a frame
      for (const [id, q] of own) if (q.t !== now) { own.delete(id); q.gone = true; if (q.p) due[q.side] = 1; }
      now++; const t0 = performance.now(), ms = clamp((t0 - last) * 0.12, 2, 60); last = t0; // (more on a slow machine: a few frames, or it would never be done)
      while (wait.length && performance.now() - t0 < ms) {
        const q = wait[0]; if (q.gone) { wait.shift(); continue; } let p = patches.get(q.key);
        if (p === undefined) { // its patch, step by step
          if (!job || job.key !== q.key) { let h = 7; for (const c of q.key) h = Math.imul(h, 31) + c.charCodeAt(0) | 0; job = { key: q.key, run: patch([q.pool.src, ...(q.pool.also || []).map(a => a.src)], lookOf(q.race, q.age), h >>> 8, q.s) }; }
          const t = performance.now(); let r; try { r = job.run.next(); } catch (e) { r = { done: true, value: null }; console.warn('next view: no footing for ' + q.key, e); } longest = Math.max(longest, performance.now() - t);
          if (!r.done) continue; patches.set(q.key, p = r.value); job = null; continue;
        }
        wait.shift(); if (p) stand(p, q); else q.p = null; due[q.side] = 1;
      }
      const i = due[0] ? 0 : 1; if (due[i] && !(wait.length > 3 && sides[i] && now % 8)) { due[i] = 0; fill(i); }
    },
    stats() { let tris = 0, bits = 0; for (const q of own.values()) if (q.p) { tris += q.p.idx.length / 3; bits += q.p.bp.length / 9; } return { buildings: own.size, waiting: wait.length, models: patches.size, bank: tris, bits, longest: +longest.toFixed(1) }; }
  };
}
