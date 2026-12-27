// Lanefront "next" renderer: stone. The rock of the mountains (mountains.js) is cut here, and the colours of each land's stone are kept here
// (loose rocks: boulders.js).
// A Block is what lies behind a set of planes, so every stone has real flat faces with hard edges; each cut is one more face and costs
// two or three triangles. A Heap collects the faces of many blocks in one mesh. Along with its colour every point carries how far it is
// from its face's sharp edges (`dist`), so the shader can round and wear those edges at any zoom without a triangle for it; how much
// open sky it sees (worked out against the rock itself: shadeHeaps), how high it stands over the ground, how far it lies under a wet
// brow, and how much moss, grass or snow lies there. The chiselled skin (small facets, fractures, worn ridges) is a texture made here.
import * as THREE from 'three/webgpu';
import { texture, attribute, uniform, vec2, vec3, vec4, float, mix, min, max, dot, cross, normalize, length, clamp, smoothstep, select, floor, fract, fwidth, abs, dFdx, dFdy, positionWorld, cameraViewMatrix } from 'three/tsl';
import { seenAt, fogged } from './rig.js';
import { rng } from './kit.js';
import { GA, TILE as LAID } from './turf.js';

const lim = (v, a, b) => v < a ? a : v > b ? b : v, sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
export const toLin = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
export const mixA = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---------------------------------------------------------------- the lands
// rock: its dark and its light stone; band: another bed in it [colour, how much]; edge: a worn edge; cover: what lies on it (grass, moss,
// dust, snow), rim: how far that keeps off the edges, fuzz: how rough it lies; sand: at the foot; damp: what water does to the stone (times its colour);
// beds: how strongly it stands in beds, bands: how much every other bed is of the band's stone; soil, bare: earth and broken stone where the turf has gone; crust, rust: two kinds of lichen
export const LANDS = ['human', 'elf', 'dwarf', 'orc'];
const RAW = { // (none of it pale: the brightest thing on a field is the fight)
  human: { rock: ['#74664f', '#a99d82'], band: ['#968260', 0.5], edge: '#bdb091', cover: '#5f6940', cover2: '#878155', rim: 0.6, fuzz: 0.5, sand: '#a8956d', damp: '#6f6f62', soil: '#6a523a', beds: 1, bands: 0.42, bare: '#8c7d64', crust: '#b4b39c', rust: '#b08d3c', lie: [0.5, 1.5, 1.1], need: 0.78 },
  elf: { rock: ['#6f6c63', '#a4a192'], band: ['#8b846f', 0.4], edge: '#b8b4a4', cover: '#475838', cover2: '#737950', rim: 0.5, fuzz: 0.5, sand: '#9a9073', damp: '#66705c', soil: '#564a34', beds: 0.9, bands: 0.4, bare: '#827d6d', crust: '#a9bb92', rust: '#c4c58f', lie: [0.62, 1.7, 1.2], need: 0.7 },
  dwarf: { rock: ['#5f6a75', '#949fa9'], band: ['#788696', 0.4], edge: '#acb7c1', cover: '#d8e1e9', cover2: '#c4d5e6', rim: -0.25, fuzz: 0.12, sand: '#a0aab4', damp: '#6c7c90', soil: '#8fa9c2', beds: 0.85, bands: 0.4, bare: '#7f8b97', crust: '#93a39f', rust: '#a8743c', lie: [2.4, 0.5, 0.5], need: 1.5 },
  orc: { rock: ['#70392a', '#a86645'], band: ['#b88a5f', 0.4], edge: '#c08c67', cover: '#b0855a', cover2: '#c0a06c', rim: 0.45, fuzz: 0.4, sand: '#a37551', damp: '#7a5648', soil: '#7c5238', beds: 1, bands: 0.92, bare: '#9a6848', crust: '#c09a72', rust: '#40302a', lie: [0.8, 1.6, 0.9], need: 0.86 }
};
const DIM = { human: 0.78, elf: 0.74, dwarf: 0.88, orc: 0.95 }; // (and a fifth darker again: a white pillar outshone the fires beside it, 2026-12-26)
export const STONE = {}; for (const k of LANDS) { const l = RAW[k], dim = c => toLin(c).map(v => v * DIM[k]); STONE[k] = { rock: l.rock.map(dim), band: [dim(l.band[0]), l.band[1]], edge: dim(l.edge), cover: toLin(l.cover), cover2: toLin(l.cover2), rim: l.rim, fuzz: l.fuzz, sand: toLin(l.sand), damp: toLin(l.damp), soil: toLin(l.soil), lie: l.lie, need: l.need, beds: l.beds, bands: l.bands, other: dim(l.band[0]), bare: dim(l.bare), crust: dim(l.crust), rust: dim(l.rust) }; }

// ---------------------------------------------------------------- cutting
export const FACE = 0, TOP = 1, HIDE = 2; // (what a cut makes: a side, a ledge that things lie on, a side nobody sees)
export class Block {
  constructor(x0, y0, z0, x1, y1, z1) {
    this.V = [x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1];
    const f = (nx, ny, nz, d, v, tag) => ({ n: [nx, ny, nz], d, v, tag });
    this.F = [f(0, -1, 0, -y0, [0, 1, 2, 3], HIDE), f(0, 1, 0, y1, [7, 6, 5, 4], TOP), f(0, 0, -1, -z0, [1, 0, 4, 5], FACE), f(1, 0, 0, x1, [2, 1, 5, 6], FACE), f(0, 0, 1, z1, [3, 2, 6, 7], FACE), f(-1, 0, 0, -x0, [0, 3, 7, 4], FACE)];
  }
  // keeps what lies behind the plane n . p = d (n one long). A cut that takes nothing, or all, changes nothing
  cut(nx, ny, nz, d, tag = FACE) {
    const V = this.V, n0 = V.length / 3, D = new Float64Array(n0); for (let i = 0; i < n0; i++) D[i] = V[i * 3] * nx + V[i * 3 + 1] * ny + V[i * 3 + 2] * nz - d;
    const mid = new Map(), next = new Map(), G = [];
    for (const f of this.F) {
      const v = f.v, q = []; let u = -1, w = -1;
      for (let i = 0, m = v.length; i < m; i++) {
        const a = v[i], b = v[(i + 1) % m], ia = D[a] <= 0; if (ia) q.push(a); if (ia === D[b] <= 0) continue;
        const key = a < b ? a * 4096 + b : b * 4096 + a; let c = mid.get(key);
        if (c === undefined) { const t = D[a] / (D[a] - D[b]); c = V.length / 3; V.push(V[a * 3] + (V[b * 3] - V[a * 3]) * t, V[a * 3 + 1] + (V[b * 3 + 1] - V[a * 3 + 1]) * t, V[a * 3 + 2] + (V[b * 3 + 2] - V[a * 3 + 2]) * t); mid.set(key, c); }
        q.push(c); if (ia) u = c; else w = c;
      }
      if (u < 0) { if (q.length) G.push(f); continue; }
      next.set(w, u); if (q.length > 2) G.push({ n: f.n, d: f.d, v: q, tag: f.tag });
    }
    if (!next.size) return this;
    const s = next.keys().next().value, loop = []; let k = s; do { loop.push(k); k = next.get(k); } while (k !== undefined && k !== s && loop.length < 80);
    if (k !== s || loop.length < 3) return this;
    G.push({ n: [nx, ny, nz], d, v: loop, tag }); this.F = G; return this;
  }
  // a cut by its direction (az: round, from +x towards +z; el: up from level) through the point (x, y, z)
  chop(az, el, x, y, z, tag) { const c = Math.cos(el), nx = Math.cos(az) * c, ny = Math.sin(el), nz = Math.sin(az) * c; return this.cut(nx, ny, nz, nx * x + ny * y + nz * z, tag); }
  // how far it reaches in a direction
  reach(nx, ny, nz) { const V = this.V; let m = -Infinity; for (const f of this.F) for (const i of f.v) { const v = V[i * 3] * nx + V[i * 3 + 1] * ny + V[i * 3 + 2] * nz; if (v > m) m = v; } return m; }
  // chips an edge or a corner off: a cut in that direction, `t` deep
  chip(az, el, t, tag) { const c = Math.cos(el), nx = Math.cos(az) * c, ny = Math.sin(el), nz = Math.sin(az) * c; return this.cut(nx, ny, nz, this.reach(nx, ny, nz) - t, tag); }
  clone() { const B = Object.create(Block.prototype); B.V = this.V.slice(); B.F = this.F.map(f => ({ n: f.n, d: f.d, v: f.v, tag: f.tag })); return B; }
  move(x, y, z) { const V = this.V; for (let i = 0; i < V.length; i += 3) { V[i] += x; V[i + 1] += y; V[i + 2] += z; } for (const f of this.F) f.d += f.n[0] * x + f.n[1] * y + f.n[2] * z; return this; }
  scale(k) { const V = this.V; for (let i = 0; i < V.length; i++) V[i] *= k; for (const f of this.F) f.d *= k; return this; }
  // turned about the origin, by a 3 x 3 matrix (rows)
  turn(m) {
    const V = this.V, t = (a, i) => { const x = a[i], y = a[i + 1], z = a[i + 2]; a[i] = m[0] * x + m[1] * y + m[2] * z; a[i + 1] = m[3] * x + m[4] * y + m[5] * z; a[i + 2] = m[6] * x + m[7] * y + m[8] * z; };
    for (let i = 0; i < V.length; i += 3) t(V, i); for (const f of this.F) { f.n = f.n.slice(); t(f.n, 0); } return this;
  }
  // how far along a level way (from ox, oz at height y) the block ends, or -1 where that way misses it
  exit(ox, y, oz, dx, dz) { let a = -1e9, b = 1e9; for (const f of this.F) { const k = f.n[0] * dx + f.n[2] * dz, r = f.d - f.n[0] * ox - f.n[1] * y - f.n[2] * oz; if (Math.abs(k) < 1e-6) { if (r < 0) return -1; } else if (k > 0) b = Math.min(b, r / k); else a = Math.max(a, r / k); } return b > a && b > 0 ? b : -1; }
  // the height of its top over (x, z), or -Infinity beside it (up: how level it is there)
  over(x, z) { let hi = 1e9, lo = -1e9; for (const f of this.F) { const n = f.n, r = f.d - n[0] * x - n[2] * z; if (n[1] > 1e-4) { if (r / n[1] < hi) { hi = r / n[1]; this.up = n[1]; } } else if (n[1] < -1e-4) lo = Math.max(lo, r / n[1]); else if (r < 0) return -Infinity; } return hi > lo ? hi : -Infinity; }
  box() { const V = this.V, o = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const f of this.F) for (const i of f.v) for (let c = 0; c < 3; c++) { const v = V[i * 3 + c]; if (v < o[c]) o[c] = v; if (v > o[c + 3]) o[c + 3] = v; } return o; }
}
// marks (as HIDE) the faces of blocks that lie wholly inside another block or under the ground: nobody sees them
export function hideBuried(blocks, ground) {
  const X = blocks.map(B => B.box());
  blocks.forEach((B, i) => { const V = B.V, a = X[i], near = blocks.filter((_, j) => { const b = X[j]; return j !== i && b[0] < a[3] && b[3] > a[0] && b[1] < a[4] && b[4] > a[1] && b[2] < a[5] && b[5] > a[2]; });
    for (const f of B.F) {
      if (f.tag === HIDE) continue; const n = f.n, m = f.v.length; let x = n[0] * 0.2, y = n[1] * 0.2, z = n[2] * 0.2; for (const v of f.v) { x += V[v * 3] / m; y += V[v * 3 + 1] / m; z += V[v * 3 + 2] / m; }
      const all = in1 => f.v.every(v => in1(V[v * 3] + n[0] * 0.2, V[v * 3 + 1] + n[1] * 0.2, V[v * 3 + 2] + n[2] * 0.2)), low = (x, y, z) => y < ground(x, z) - 0.2, inC = C => (x, y, z) => { for (const g of C.F) if (g.n[0] * x + g.n[1] * y + g.n[2] * z > g.d) return false; return true; };
      if ((low(x, y, z) && all(low)) || near.some(C => { const q = inC(C); return q(x, y, z) && all(q); })) f.tag = HIDE; // (its middle first: that settles most of them)
    } });
}
export function turnBy(yaw, tilt, way) { // yaw about the upright, then leaned over by `tilt` towards `way`
  const c = Math.cos(yaw), s = Math.sin(yaw), ax = Math.sin(way), az = -Math.cos(way), k = Math.cos(tilt), n = -Math.sin(tilt), q = 1 - k; // (the axis lies level, across the way)
  const M = [k + ax * ax * q, -az * n, ax * az * q, az * n, k, -ax * n, ax * az * q, ax * n, k + az * az * q];
  return [M[0] * c - M[2] * s, M[1], M[0] * s + M[2] * c, M[3] * c - M[5] * s, M[4], M[3] * s + M[5] * c, M[6] * c - M[8] * s, M[7], M[6] * s + M[8] * c];
}
// a loose stone about 1 across, on no particular side: a box with its corners struck off
export function chunk(R, cuts = 5, flat = 1) {
  const a = 0.42 + R() * 0.16, b = (0.3 + R() * 0.2) * flat, c = 0.36 + R() * 0.2, B = new Block(-a, -b, -c, a, b, c); B.F[0].tag = FACE;
  for (let i = 0; i < cuts; i++) B.chip(R() * 6.283, (R() - 0.35) * 1.5, 0.06 + R() * 0.16);
  return B;
}

// a small stone of few faces: an uneven base of n corners, its top smaller and shoved aside
export function pebble(R, n = 4) {
  const B = Object.create(Block.prototype), V = B.V = [], k = 0.45 + R() * 0.3, h = 0.5 + R() * 0.4, ox = (R() - 0.5) * 0.3, oz = (R() - 0.5) * 0.3, a0 = R() * 6.283, P = Array.from({ length: n }, (_, i) => { const a = a0 + (i + R() * 0.5) / n * 6.283, r = 0.42 + R() * 0.18; return [Math.cos(a) * r, Math.sin(a) * r]; });
  for (const [x, z] of P) V.push(x, -0.35, z); for (const [x, z] of P) V.push(x * k + ox, h - 0.35, z * k + oz);
  const F = B.F = [{ n: [0, -1, 0], d: 0.35, v: P.map((_, i) => i), tag: HIDE }, { n: [0, 1, 0], d: h - 0.35, v: P.map((_, i) => 2 * n - 1 - i), tag: TOP }];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, ex = P[j][0] - P[i][0], ez = P[j][1] - P[i][1], a = [ex, 0, ez], b = [V[(n + i) * 3] - V[i * 3], h, V[(n + i) * 3 + 2] - V[i * 3 + 2]], N = [b[1] * a[2] - b[2] * a[1], b[2] * a[0] - b[0] * a[2], b[0] * a[1] - b[1] * a[0]], l = Math.hypot(...N); N[0] /= l; N[1] /= l; N[2] /= l; F.push({ n: N, d: N[0] * V[i * 3] + N[1] * V[i * 3 + 1] + N[2] * V[i * 3 + 2], v: [j, i, n + i, n + j], tag: FACE }); }
  return B;
}

// ---------------------------------------------------------------- the mesh
export const FAR = 64; // (px: farther from an edge than this is all the same)
export class Heap {
  constructor(cap = 4096, u = 1) { this.n = 0; this.t = 0; this.cap = 0; this.corners = 0; this.u = u; this.grow(cap); this.idx = new Uint32Array(cap * 3); } // (u: px one unit stands for; a model 1 px big is packed as if it were u times that)
  grow(cap) {
    const A = (k, T, w) => { const a = new T(cap * w); if (this[k]) a.set(this[k]); this[k] = a; };
    A('pos', Float32Array, 3); A('nor', Float32Array, 3); A('fn', Int8Array, 4); A('dist', Uint16Array, 4); A('col', Uint8Array, 4); A('aux', Uint8Array, 4); A('corner', Int32Array, 1); this.cap = cap;
  }
  // (corner: points at one corner of a block see the same sky, shadeHeaps works it out once for them; -1: leaves, always in the open)
  // a point: place, rounded normal, the face's own normal, w (its land and a number of its own), px from three worn edges and from a joint, colour
  // (linear), soft (0 rock, 1 turf, sand, snow, leaves), high (px over the ground), under (px under a wet brow), cover 0..1
  vert(x, y, z, nx, ny, nz, fx, fy, fz, w, d0, d1, d2, dj, c, soft, high, under, cover) {
    const i = this.n++; if (i >= this.cap) this.grow(Math.ceil(this.cap * 1.7));
    const p = i * 3, q = i * 4, e = 65535 / FAR * this.u;
    this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z; this.nor[p] = nx; this.nor[p + 1] = ny; this.nor[p + 2] = nz;
    this.fn[q] = Math.round(fx * 127); this.fn[q + 1] = Math.round(fy * 127); this.fn[q + 2] = Math.round(fz * 127); this.fn[q + 3] = w;
    this.dist[q] = lim(d0 * e, 0, 65535); this.dist[q + 1] = lim(d1 * e, 0, 65535); this.dist[q + 2] = lim(d2 * e, 0, 65535); this.dist[q + 3] = lim(dj * e, 0, 65535);
    this.col[q] = lim(Math.sqrt(c[0]) * 255, 0, 255); this.col[q + 1] = lim(Math.sqrt(c[1]) * 255, 0, 255); this.col[q + 2] = lim(Math.sqrt(c[2]) * 255, 0, 255); this.col[q + 3] = soft * 255; // (roots: eight bits are enough for the dark ones too)
    this.aux[q] = lim(high * this.u * 4, 0, 255); this.aux[q + 1] = lim(under * this.u * 5, 0, 255); this.aux[q + 2] = 255; this.aux[q + 3] = lim(cover, 0, 1) * 255; this.corner[i] = -1;
    return i;
  }
  tri(a, b, c) { let t = this.t; if (t + 3 > this.idx.length) { const o = new Uint32Array(Math.ceil(this.idx.length * 1.7) + 3); o.set(this.idx); this.idx = o; } const I = this.idx; I[t] = a; I[t + 1] = b; I[t + 2] = c; this.t = t + 3; }
  // o: land (0..3), rnd (0..1, its own number), col(x, y, z, face) -> colour, cover(face, x, y, z) -> 0..1, ground(x, z), brow (height the damp runs down from),
  // joint: it stands on another block, so its lower edge is a dark joint; thin: > 1 on a small stone, so its worn edges stay in proportion; soft: 1 for a cushion of snow or moss
  block(B, o) {
    const V = B.V, F = B.F, E = new Map(), N = new Float32Array(V.length), G = new Float32Array(V.length / 3).fill(NaN), w = landW(o.land, o.rnd), thin = o.thin || 1; // (G: the ground under each corner, asked for once)
    F.forEach((f, i) => { const v = f.v; for (let j = 0; j < v.length; j++) { E.set(v[j] * 4096 + v[(j + 1) % v.length], i); const p = v[j] * 3; N[p] += f.n[0]; N[p + 1] += f.n[1]; N[p + 2] += f.n[2]; } });
    for (const f of F) {
      if (f.tag === HIDE) continue;
      const v = f.v, m = v.length, [nx, ny, nz] = f.n, P = i => v[i] * 3;
      // its edges: [a point of it, the way into the face, how much it shows]
      const sharp = []; let joint = null, area = 0;
      for (let j = 0; j < m; j++) {
        const a = P(j), b = P((j + 1) % m), ex = V[b] - V[a], ey = V[b + 1] - V[a + 1], ez = V[b + 2] - V[a + 2], l = Math.hypot(ex, ey, ez); if (l < 1e-5) continue;
        const e = { a, x: (ny * ez - nz * ey) / l, y: (nz * ex - nx * ez) / l, z: (nx * ey - ny * ex) / l, k: 0 }, g = F[E.get(v[(j + 1) % m] * 4096 + v[j])]; if (!g) continue;
        const c = g.n[0] * nx + g.n[1] * ny + g.n[2] * nz;
        if (g.n[1] < -0.95 && g.tag === HIDE) { if (o.joint) joint = e; continue; } // (what it stands on)
        if (c < 0.955) { e.k = l * (1.05 - c); sharp.push(e); }
      }
      for (let j = 1; j < m - 1; j++) { const a = P(0), b = P(j), c = P(j + 1), ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2]; area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); }
      if (area < 1e-4) continue;
      const far = (e, p) => ((V[p] - V[e.a]) * e.x + (V[p + 1] - V[e.a + 1]) * e.y + (V[p + 2] - V[e.a + 2]) * e.z) * thin;
      const put = (p, S) => {
        const x = V[p], y = V[p + 1], z = V[p + 2], l = Math.hypot(N[p], N[p + 1], N[p + 2]) || 1, c = p / 3, id = this.corners + c; if (G[c] !== G[c]) G[c] = o.ground(x, z);
        const i = this.vert(x, y, z, N[p] / l, N[p + 1] / l, N[p + 2] / l, nx, ny, nz, w, S[0] ? far(S[0], p) : FAR, S[1] ? far(S[1], p) : FAR, S[2] ? far(S[2], p) : FAR, joint ? far(joint, p) : FAR, o.col(x, y, z, f), o.soft || 0, y - G[c], o.brow == null ? 99 : Math.max(0, o.brow - y), o.cover ? o.cover(f, x, y, z) : 0); this.corner[i] = id; return i;
      };
      if (sharp.length <= 3) { const i0 = this.n; for (let j = 0; j < m; j++) put(P(j), sharp); for (let j = 1; j < m - 1; j++) this.tri(i0, i0 + j, i0 + j + 1); continue; }
      for (let j = 1; j < m - 1; j++) { // (more edges than a point can carry: each triangle keeps the three nearest)
        const c = [P(0), P(j), P(j + 1)], S = sharp.map(e => [Math.min(far(e, c[0]), far(e, c[1]), far(e, c[2])) + 0.3 * (far(e, c[0]) + far(e, c[1]) + far(e, c[2])), e]).sort((a, b) => a[0] - b[0]).map(q => q[1]);
        this.tri(put(c[0], S), put(c[1], S), put(c[2], S));
      }
    }
    this.corners += V.length / 3;
  }
  // a soft sheet (turf, sand, snow): at(i, j) -> [x, y, z, colour, cover, under]; nu points along (closed: a ring), nv across; its upper side is the
  // one from which `along` runs to the left of `across`
  sheet(nu, nv, at, closed, o) {
    const P = []; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) P.push(at(i, j));
    const g = (i, j) => P[lim(j, 0, nv - 1) * nu + (closed ? (i + nu) % nu : lim(i, 0, nu - 1))], i0 = this.n, w = landW(o.land, o.rnd || 0), s = o.flip ? -1 : 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const p = g(i, j), a = g(i - 1, j), b = g(i + 1, j), c = g(i, j - 1), d = g(i, j + 1), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
      let nx = (uy * vz - uz * vy) * s, ny = (uz * vx - ux * vz) * s, nz = (ux * vy - uy * vx) * s; const l = Math.hypot(nx, ny, nz); if (l > 1e-9) { nx /= l; ny /= l; nz /= l; } else { nx = nz = 0; ny = 1; }
      this.vert(p[0], p[1], p[2], nx, ny, nz, nx, ny, nz, w, FAR, FAR, FAR, FAR, p[3], o.soft == null ? 1 : o.soft, o.ground ? p[1] - o.ground(p[0], p[2]) : 60, p[5] == null ? 99 : p[5], p[4] || 0); this.corner[this.n - 1] = this.corners++;
    }
    const nI = closed ? nu : nu - 1;
    for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nI; i++) {
      if (o.skip && o.skip(i, j)) continue;
      const a = i0 + j * nu + i, b = i0 + j * nu + (i + 1) % nu, c = a + nu, d = b + nu;
      if (s > 0) { this.tri(a, b, c); this.tri(b, d, c); } else { this.tri(a, c, b); this.tri(b, c, d); }
    }
  }
  // a cushion of snow or moss on top of a block, as far as that is level enough: n points round, th thick, bulging out over its edge by `over` and hanging down
  // it in rounded tongues; c: its colour and that of its underside
  mantle(B, n, th, over, c, o) {
    let cx = 0, cz = 0, m = 0; for (const f of B.F) if (f.n[1] > 0.6) for (const i of f.v) { cx += B.V[i * 3]; cz += B.V[i * 3 + 2]; m++; } if (!m) return; cx /= m; cz /= m;
    const b = B.box(), big = Math.hypot(b[3] - b[0], b[5] - b[2]), P = [], ph = cx * 9 + cz * 7 + n, F = [0, 0.5, 0.86], [f1, f2] = n > 16 ? [5, 8] : [2, 3];
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.283185, dx = Math.cos(a), dz = Math.sin(a); let r = 0, y = B.over(cx, cz); for (let v = 0; v < big; v += big / 40) { const g = B.over(cx + dx * v, cz + dz * v); if (g === -Infinity || B.up < 0.55) break; r = v; y = g; }
      const w = 0.5 + 0.27 * Math.sin(a * f1 + ph) + 0.23 * Math.sin(a * f2 - ph * 1.7), down = th * (0.35 + 1.25 * w * w); P.push({ a, dx, dz, r, y, down, ov: over * (0.7 + 0.6 * w), face: Math.max(r, B.exit(cx, y - down, cz, dx, dz)) });
    }
    this.sheet(n, 7, (i, j) => {
      const { a, dx, dz, r, y, down, ov, face } = P[i]; if (j < 3) { const q = r * F[j], h = B.over(cx + dx * q, cz + dz * q); return [cx + dx * q, (h === -Infinity ? y : h) + th * (1 - 0.35 * F[j] * F[j]) * (1 + (j ? 0.14 * Math.sin(a * 3 + ph + j) : 0)), cz + dz * q, c[0], 0]; }
      const q = [r + ov * 0.6, r + ov, face + ov * 0.6, face - ov * 0.3][j - 3]; return [cx + dx * q, y + [th * 0.55, -down * 0.3, -down * 0.92, -down][j - 3], cz + dz * q, j < 5 ? c[0] : c[1], 0];
    }, true, o);
  }
  // a thin leaf or blade (its material draws both sides): a, b its foot, c its tip; n: how the light takes it
  blade(ax, ay, az, bx, by, bz, cx, cy, cz, n, foot, tip, w, high = 8) {
    const v = (x, y, z, c) => this.vert(x, y, z, n[0], n[1], n[2], n[0], n[1], n[2], w, FAR, FAR, FAR, FAR, c, 1, high, 99, 0); this.tri(v(ax, ay, az, foot), v(bx, by, bz, foot), v(cx, cy, cz, tip));
  }
  // a tuft of n blades standing at (x, y, z), h high
  tuft(R, x, y, z, h, n, foot, tip, w, wide = 0.5, lean = 0.55) {
    for (let i = 0; i < n; i++) {
      const a = (i + R()) / n * 6.283, b = a + 1.57 + (R() - 0.5), r = R() * 0.35 * h, q = h * (0.6 + R() * 0.55), l = lean * q * (0.4 + R() * 0.8), bw = wide * (0.6 + R() * 0.6) * h * 0.3, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, k = 0.8 + R() * 0.4;
      this.blade(px - Math.cos(b) * bw, y - 0.15 * h, pz - Math.sin(b) * bw, px + Math.cos(b) * bw, y - 0.15 * h, pz + Math.sin(b) * bw, px + Math.cos(a) * l, y + q, pz + Math.sin(a) * l, [Math.cos(a) * 0.35, 0.92, Math.sin(a) * 0.35], foot, [tip[0] * k, tip[1] * k, tip[2] * k], w);
    }
  }
  tris() { return this.t / 3; }
  // the finished geometry (rig: for a Pool, rig.js). The names go into the shader as they are: none may be a word of WGSL ("fn" is)
  geometry(rig = false) {
    const n = this.n, g = new THREE.BufferGeometry(), set = (k, a, w, norm) => g.setAttribute(k, new THREE.BufferAttribute(a, w, norm));
    set('position', this.pos.slice(0, n * 3), 3); set('normal', this.nor.slice(0, n * 3), 3); set('faceN', this.fn.slice(0, n * 4), 4, true); set('dist', this.dist.slice(0, n * 4), 4, true); set('vcol', this.col.slice(0, n * 4), 4, true); set('aux', this.aux.slice(0, n * 4), 4, true);
    if (rig) { set('rig', new Uint8Array(n * 4), 4, true); let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, this.pos[i * 3 + 1]); g.userData = { attrs: ['position', 'normal', 'vcol', 'rig', 'faceN', 'dist', 'aux'], top, tris: this.t / 3 }; }
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? this.idx.slice(0, this.t) : Uint16Array.from(this.idx.subarray(0, this.t)), 1)); g.computeBoundingSphere(); return g;
  }
}
// a point's land and its block's own number in one byte (the shader takes them apart; never near the border between two)
export const landW = (land, rnd) => Math.round((land * 64 + 5 + (rnd || 0) * 53) - 128);

// how much of the sky the points of some heaps see ([[heap, first point], ...]): the blocks' tops in a grid (cell px), and from each
// point eight looks outward over it. ground(x, z): the height of the land there; k: how far it looks
export function shadeHeaps(list, blocks, ground, cell, k = 1) {
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [H, from] of list) for (let i = from; i < H.n; i++) { const x = H.pos[i * 3], z = H.pos[i * 3 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  if (x1 < x0) return;
  x0 -= cell; z0 -= cell; const nx = Math.ceil((x1 - x0) / cell) + 2, nz = Math.ceil((z1 - z0) / cell) + 2, G = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j += 4) for (let i = 0; i < nx; i += 4) { const h = ground(x0 + (i + 2) * cell, z0 + (j + 2) * cell); for (let b = j; b < Math.min(nz, j + 4); b++) for (let a = i; a < Math.min(nx, i + 4); a++) G[b * nx + a] = h; }
  for (const B of blocks) {
    const b = B.box(), i0 = Math.max(0, Math.ceil((b[0] - x0) / cell)), i1 = Math.min(nx - 1, Math.floor((b[3] - x0) / cell)), j0 = Math.max(0, Math.ceil((b[2] - z0) / cell)), j1 = Math.min(nz - 1, Math.floor((b[5] - z0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * nx + i; if (G[k] >= b[4]) continue; const h = B.over(x0 + i * cell, z0 + j * cell); if (h > G[k]) G[k] = h; }
  }
  // eight ways round, four looks along each: [how far in cells, 1 / px]
  const DX = [], DZ = [], OX = [], OZ = [], INV = []; for (let d = 0; d < 8; d++) { DX.push(Math.cos((d + 0.5) * 0.7854)); DZ.push(Math.sin((d + 0.5) * 0.7854)); for (const r of [1.3, 3, 6, 12]) { OX.push(DX[d] * r * k / cell); OZ.push(DZ[d] * r * k / cell); INV.push(1 / (r * k)); } }
  for (const [H, from] of list) { const sky = new Float32Array(H.corners).fill(-1), { pos, nor, aux, corner } = H; for (let i = from; i < H.n; i++) {
    const id = corner[i]; if (id < 0) continue; if (sky[id] >= 0) { aux[i * 4 + 2] = sky[id]; continue; }
    const p = i * 3, nX = nor[p], nY = nor[p + 1], nZ = nor[p + 2], u = (pos[p] + nX * 0.9 * k - x0) / cell + 0.5, v = (pos[p + 2] + nZ * 0.9 * k - z0) / cell + 0.5, y = pos[p + 1] + nY * 0.9 * k, up = 0.55 * Math.max(0, nY) + 0.06; let sum = 0, tot = 0;
    for (let d = 0; d < 8; d++) {
      const f = DX[d] * nX + DZ[d] * nZ, w = (f > 0 ? f : 0) + up; tot += w; if (f < -0.35 && nY < 0.1) continue; // (straight back into its own wall)
      let m = 0; for (let e = d * 4, end = e + 4; e < end; e++) { const a = u + OX[e] | 0, b = v + OZ[e] | 0; if (a < 0 || b < 0 || a >= nx || b >= nz) break; const h = (G[b * nx + a] - y) * INV[e]; if (h > m) m = h; }
      sum += w * (1 - m / Math.sqrt(1 + m * m));
    }
    const high = aux[i * 4] / 4 / H.u, a = sum / tot * (1 - (H.col[i * 4 + 3] ? 0 : 0.3) * Math.exp(-high / (4 * k))) * (nY < 0 ? 1 + 0.45 * nY : 1); // (near the ground less light comes from below, and least of all under an overhang)
    aux[i * 4 + 2] = sky[id] = lim(0.08 + a * 0.97, 0, 1) * 255;
  } H.corners = 0; }
}

// ---------------------------------------------------------------- the skin of the rock
// Tileable: nets of flat facets in three sizes that meet in straight ridges and hollows, the smaller ones only where the stone has
// crumbled, with short steps along its bed and a few thin breaks. R, G: how it slopes along u and v (0.5 level), B: how light its paint is
// (each facet its own shade, ridges worn pale, hollows dark, brush strokes), A: the breaks and pits (dark)
const TILE = 46, SLOPE = 2.6; // (px the tile covers; the steepest slope it holds is half of this)
let skin = null;
export function chiselTexture() {
  if (skin) return skin;
  const n = 512, N = n * n, R = rng(90210), px = TILE / n, wrap = v => ((v % n) + n) % n, d = new Uint8Array(N * 4), H = new Float32Array(N), tone = new Float32Array(N), dark = new Float32Array(N);
  const lattice = (mx, my) => { const g = Float32Array.from({ length: mx * my }, () => R()); return (u, v) => { const x = u * mx, y = v * my, i = Math.floor(x), j = Math.floor(y), a = sstep(x - i), b = sstep(y - j), i0 = ((i % mx) + mx) % mx, i1 = (i0 + 1) % mx, j0 = (((j % my) + my) % my) * mx, j1 = ((((j + 1) % my) + my) % my) * mx; return (g[j0 + i0] * (1 - a) + g[j0 + i1] * a) * (1 - b) + (g[j1 + i0] * (1 - a) + g[j1 + i1] * a) * b; }; };
  // a net of nx x ny corners, each pushed about and in or out by up to amp px; shade: how much its facets differ in paint
  const net = (nx, ny, amp, shade) => {
    const P = Array.from({ length: nx * ny }, () => [(R() - 0.5) * 0.8, (R() - 0.5) * 0.8, (R() - 0.5) * 2 * amp]), h = new Float32Array(N), t = new Float32Array(N), at = (i, j) => { const q = P[(j % ny) * nx + i % nx]; return [(i + q[0]) / nx * n, (j + q[1]) / ny * n, q[2]]; };
    const tri = (a, b, c) => { const D = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]), s = (R() - 0.5) * 2 * shade; if (Math.abs(D) < 1) return; for (let y = Math.ceil(Math.min(a[1], b[1], c[1])), y1 = Math.max(a[1], b[1], c[1]); y <= y1; y++) for (let x = Math.ceil(Math.min(a[0], b[0], c[0])), x1 = Math.max(a[0], b[0], c[0]); x <= x1; x++) { const p = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / D, q = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / D; if (p < -1e-4 || q < -1e-4 || p + q > 1.0001) continue; const k = wrap(y) * n + wrap(x); h[k] = a[2] + (b[2] - a[2]) * p + (c[2] - a[2]) * q; t[k] = s; } };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), e = at(i + 1, j + 1); if (i === nx - 1) { b[0] += b[0] < a[0] ? n : 0; e[0] += e[0] < c[0] ? n : 0; } if (j === ny - 1) { c[1] += c[1] < a[1] ? n : 0; e[1] += e[1] < b[1] ? n : 0; } if (R() < 0.5) { tri(a, b, c); tri(b, e, c); } else { tri(a, b, e); tri(a, e, c); } }
    return { h, t };
  };
  const big = net(5, 4, 2.7, 0.17), mid = net(12, 9, 0.95, 0.15), fine = net(34, 26, 0.24, 0.1), w0 = lattice(24, 24), w1 = lattice(24, 24), worn = lattice(6, 5), worn2 = lattice(9, 9), grain = lattice(170, 170), brush = lattice(90, 16), brush2 = lattice(26, 70), gate = lattice(5, 7), gate2 = lattice(7, 5);
  // (the breaks are the beds' own now, bedTexture: one drawn here came back on every face)
  const strokes = Array.from({ length: 0 }, () => { let x = R() * n, y = R() * n, a = R() < 0.65 ? 1.57 + (R() - 0.5) * 0.9 : (R() - 0.5) * 0.7; const m = 4 + (R() * 5 | 0), o = []; for (let i = 0; i < m; i++) { const l = 9 + R() * 22, x1 = x + Math.cos(a) * l, y1 = y + Math.sin(a) * l; o.push([x, y, x1, y1, i / m, (i + 1) / m]); x = x1; y = y1; a += (R() - 0.5) * 1.3; } return [o, 1.3 + R() * 1.5]; });
  for (const [o, w] of strokes) for (const [x0, y0, x1, y1, t0, t1] of o) { const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy; for (let y = Math.floor(Math.min(y0, y1)) - 5; y <= Math.max(y0, y1) + 5; y++) for (let x = Math.floor(Math.min(x0, x1)) - 5; x <= Math.max(x0, x1) + 5; x++) { const t = lim(((x - x0) * dx + (y - y0) * dy) / l2, 0, 1), e = Math.hypot(x - x0 - dx * t, y - y0 - dy * t), q = t0 + (t1 - t0) * t, v = 1 - e / (w * Math.sqrt(Math.max(0.02, 4 * q * (1 - q)))); if (v <= 0) continue; const k = wrap(y) * n + wrap(x); dark[k] = Math.max(dark[k], Math.min(1, v * 1.6)); } }
  const at = (A, x, y) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, i0 = wrap(i), i1 = wrap(i + 1), j0 = wrap(j) * n, j1 = wrap(j + 1) * n; return (A[j0 + i0] * (1 - a) + A[j0 + i1] * a) * (1 - b) + (A[j1 + i0] * (1 - a) + A[j1 + i1] * a) * b; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, u = i / n, v = j / n, a = w0(u, v) - 0.5, b = w1(u, v) - 0.5, x = i + a * 9, y = j + b * 9, near = wrap(Math.round(y)) * n + wrap(Math.round(x)), c1 = sstep((worn(u, v) - 0.3) / 0.4), c2 = sstep((worn2(u, v) - 0.42) / 0.3);
    // (steps along the bed and up the joints: the stone leans out a little, then drops back)
    const y2 = v * 3 + big.t[near] * 0.5 + a * 0.05, x2 = u * 4 + big.t[near] * 0.7 + b * 0.05, s1 = (y2 - Math.floor(y2)) * sstep((gate(u, v) - 0.45) / 0.2), s2 = (x2 - Math.floor(x2)) * sstep((gate2(u, v) - 0.5) / 0.2);
    H[k] = at(big.h, x, y) + at(mid.h, x, y) * (0.25 + 0.75 * c1) + at(fine.h, x, y) * (0.2 + 0.8 * c2) - s1 * 0.75 + s2 * 0.6 - at(dark, x, y) * 0.6 + (grain(u, v) - 0.5) * 0.03;
    tone[k] = big.t[near] + mid.t[near] * (0.35 + 0.65 * c1) + fine.t[near] * (0.3 + 0.7 * c2) + (brush(u + a * 0.03, v) - 0.5) * 0.14 + (brush2(u, v + b * 0.03) - 0.5) * 0.12 + (grain(u, v) - 0.5) * 0.08;
  }
  // (worn ridges and dark hollows: how far each spot stands out of what is round it)
  const blur = (A, r) => { const T = new Float32Array(N), O = new Float32Array(N); for (let j = 0; j < n; j++) { let s = 0; for (let i = -r; i <= r; i++) s += A[j * n + wrap(i)]; for (let i = 0; i < n; i++) { T[j * n + i] = s; s += A[j * n + wrap(i + r + 1)] - A[j * n + wrap(i - r)]; } } for (let i = 0; i < n; i++) { let s = 0; for (let j = -r; j <= r; j++) s += T[wrap(j) * n + i]; for (let j = 0; j < n; j++) { O[j * n + i] = s / ((2 * r + 1) ** 2); s += T[wrap(j + r + 1) * n + i] - T[wrap(j - r) * n + i]; } } return O; };
  const near = blur(H, 4), far = blur(H, 15);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, q = k * 4, gx = (H[j * n + wrap(i + 1)] - H[j * n + wrap(i - 1)]) / (2 * px), gy = (H[wrap(j + 1) * n + i] - H[wrap(j - 1) * n + i]) / (2 * px), out = (H[k] - near[k]) * 1.5 + (H[k] - far[k]) * 0.34;
    d[q] = lim(0.5 + gx / SLOPE, 0, 1) * 255; d[q + 1] = lim(0.5 + gy / SLOPE, 0, 1) * 255; d[q + 2] = lim(0.5 + tone[k] * 1.05 + lim(out, -0.22, 0.3), 0, 1) * 255; d[q + 3] = lim(1 - at(dark, i + (w0(i / n, j / n) - 0.5) * 9, j + (w1(i / n, j / n) - 0.5) * 9) * 0.55 - Math.max(0, -out - 0.12) * 1.1, 0, 1) * 255;
  }
  const t = skin = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- the beds of the rock
// A wall as it lies in its beds, 128 x 64 px of it: courses of very uneven height, some hard and standing out, some soft and worn back, each split into
// blocks of its own by joints; corners struck off, open cracks, no two alike. Up the wall it is read by the height in the world, so every bed runs on round
// the corners of a stack; along the wall every face reads it from a place of its own. R, G: how it slopes along u and v, B: how light its paint is, A: the dark in its joints.
// bandTexture: which bed is of the other stone (by the same reading)
const BU = 128, BV = 64, BW = 1024, BH = 512, BED = [ // [how thick, how far out, its tone, how much of the other stone]
  [10.4, 0.05, 0.02, 0], [1.3, -0.55, -0.16, 0.4], [6.4, 0.3, 0.05, 0.95], [2.1, 0.68, 0.14, 1], [14.2, -0.05, -0.03, 0], [3.2, 0.5, 0.1, 0.85], [7.8, -0.16, -0.06, 0.05], [1.7, 0.6, 0.12, 0.9], [11.6, 0.12, 0.03, 0.7], [1.5, -0.6, -0.16, 0], [4.6, 0.36, 0.05, 0.12]];
let bedTex = null, bandTex = null;
export function bedTexture() {
  if (bedTex) return bedTex;
  const W = BW, H = BH, N = W * H, R = rng(5150), K = W / BU, Hg = new Float32Array(N), tone = new Float32Array(N), dark = new Float32Array(N), idx = new Uint8Array(N), wx = v => v & (W - 1), wy = v => v & (H - 1);
  const row = m => { const g = Float32Array.from({ length: m }, () => R()); return u => { const x = u * m, i = Math.floor(x), t = sstep(x - i); return g[((i % m) + m) % m] * (1 - t) + g[(((i + 1) % m) + m) % m] * t; }; };
  const lattice = (mx, my) => { const g = Float32Array.from({ length: mx * my }, () => R()); return (u, v) => { const x = u * mx, y = v * my, i = Math.floor(x), j = Math.floor(y), a = sstep(x - i), b = sstep(y - j), i0 = ((i % mx) + mx) % mx, i1 = (i0 + 1) % mx, j0 = (((j % my) + my) % my) * mx, j1 = ((((j + 1) % my) + my) % my) * mx; return (g[j0 + i0] * (1 - a) + g[j0 + i1] * a) * (1 - b) + (g[j1 + i0] * (1 - a) + g[j1 + i1] * a) * b; }; };
  // angular crumbs: every spot takes the number of the nearest of many scattered points
  const QW = W / 2, QH = H / 2, on = (x, y) => (y & (QH - 1)) * QW + (x & (QW - 1)), quarter = f => { const o = new Float32Array(QW * QH); for (let y = 0; y < QH; y++) for (let x = 0; x < QW; x++) o[y * QW + x] = f(x / QW, y / QH) - 0.5; return o; }; // (the finest things are worked out on a quarter of it and laid four times)
  const crumb = (cx, cy) => { const P = Array.from({ length: cx * cy }, () => [R(), R(), R()]), sx = QW / cx, sy = QH / cy; return quarter((u, w) => { const x = u * QW, y = w * QH, i0 = x / sx | 0, j0 = y / sy | 0; let d = 1e9, v = 0; for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) { const q = P[((j + cy) % cy) * cx + (i + cx) % cx], dx = (i + q[0]) * sx - x, dy = (j + q[1]) * sy - y, e = dx * dx + dy * dy; if (e < d) { d = e; v = q[2]; } } return v; }); };
  const c1 = crumb(43, 24), c2 = crumb(115, 62), grain = quarter(lattice(250, 125)), swell = lattice(18, 11), rough = quarter(lattice(32, 20)), lam = quarter(lattice(7, 95)), lam2 = quarter(lattice(15, 165)), part = lattice(22, 26), sum = BED.reduce((n, b) => n + b[0], 0);
  const edge = BED.map(() => { const a = row(9), b = row(31), c = row(110), k = 0.7 + R() * 0.8; return u => ((a(u) - 0.5) * 1.25 + (b(u) - 0.5) * 0.55 + (c(u) - 0.5) * 0.24) * k; }), gapes = BED.map(() => { const a = row(11), b = row(43); return u => lim((a(u) * 0.7 + b(u) * 0.3 - 0.34) * 3.4, 0, 1); }), master = Array.from({ length: 10 }, () => { const a = R() * 44 - 6; return [R() * BU, (R() - 0.5) * 0.36, a, a + 12 + R() * 34, 0.7 + R() * 0.3]; }); // (master: joints that run through several beds)
  let y0 = 0; const fades = (q, f, u, v) => q ? lim(1.3 - Math.abs(q) * 1.7 * (q > 0 ? f : 1 - f) - (part(u, v) - 0.4) * 0.9, 0.02, 1) : 1; // (a joint that does not go all the way through its bed)
  BED.forEach(([t0, out, tn], b) => {
    const t = t0 / sum * BV, e0 = edge[b], e1 = edge[(b + 1) % BED.length], o0 = gapes[b], o1 = gapes[(b + 1) % BED.length], J = []; // (J: its joints: [place, lean, bends, how open])
    for (let x = R() * 3; x < BU - 1.6;) { J.push([x, (R() - 0.5) * 0.44, Array.from({ length: 12 }, () => (R() - 0.5) * Math.min(1.1, 0.25 + t * 0.09)), R() < 0.3 ? 0.95 : 0.12 + R() * 0.4, R() < 0.45 ? 0 : (R() < 0.5 ? 1 : -1) * (0.35 + R() * 0.65)]); x += t < 3 ? 9 + R() * 34 : t < 9 ? lim(t * (0.6 + 3.8 * R()), 4.5, 30) : lim(t * (0.55 + 2.2 * R()), 6, 34); }
    for (const [x, l, a, b, o] of master) { const m = y0 + t / 2; if (m > a && m < b) J.push([(x + l * (y0 - a) + BU) % BU, l, Array.from({ length: 12 }, () => (R() - 0.5) * 0.9), o, 0]); }
    J.sort((a, b) => a[0] - b[0]); for (let i = J.length - 1; i > 0; i--) if (J[i][0] - J[i - 1][0] < 2.4) J.splice(J[i][3] > J[i - 1][3] ? i - 1 : i, 1);
    const n = J.length, B = J.map(() => [0, 0, (R() - 0.5) * 0.11, (R() - 0.5) * 0.12]), Y0 = new Float32Array(W), Y1 = new Float32Array(W), Ov = new Float32Array(W), G0 = new Float32Array(W), G1 = new Float32Array(W), ov = row(12); for (let x = 0; x < W; x++) { Y0[x] = (y0 + e0(x / W)) * K; Y1[x] = (y0 + t + e1(x / W)) * K; Ov[x] = 0.25 + lim(ov(x / W) * 1.9 - 0.45, 0, 1) * 0.95; G0[x] = o0(x / W); G1[x] = o1(x / W); }
    { let s = 0, q = 0; for (let i = 0; i < n; i++) { const w = J[i][3]; s = s * (1 - 0.6 * w) + (R() - 0.5) * 1.1 * w; q = q * (1 - 0.6 * w) + (R() - 0.5) * 0.26 * w; B[i][0] = s; B[i][1] = q; } } // (a block stands out from its neighbour as far as the joint between them is open)
    const a0 = Math.floor((y0 - 1) * K), a1 = Math.ceil((y0 + t + 1) * K), jx = new Float32Array(n + 2);
    for (let y = a0; y <= a1; y++) {
      const h = y / K - y0, f0 = lim(h / t, 0, 1); for (let i = 0; i < n; i++) { const q = J[i], f = lim(h / 1.3 + 1, 0, 10.99), k = f | 0; jx[i + 1] = (q[0] + q[1] * h + q[2][k] + (q[2][k + 1] - q[2][k]) * (f - k)) * K; } jx[0] = jx[n] - W; jx[n + 1] = jx[1] + W;
      let p = 0; for (let x = 0; x < W; x++) {
        while (p < n && jx[p + 1] <= x) p++; if (y < Y0[x] || y >= Y1[x]) continue;
        const k = wy(y) * W + x, z = on(x, y), U = x / W, V = y / H, gr = grain[z], a1 = c1[z], a2 = c2[z], sw = swell(U, V), la = lam[z] * 0.26 * sw + lam2[z] * 0.05, l = (p + n - 1) % n, r = p % n, S = B[l], dl = (x - jx[p]) / K, dr = (jx[p + 1] - x) / K, db = (y - Y0[x]) / K, dt = (Y1[x] - y) / K, wl = J[l][3] * fades(J[l][4], f0, U, V), wr = J[r][3] * fades(J[r][4], f0, U, V), g0 = G0[x], g1 = G1[x];
        const bite = (a1 + 0.05) * 0.75 + a2 * 0.3, dv = Math.min(dl / (0.08 + 0.92 * wl), dr / (0.08 + 0.92 * wr)), dh = Math.min(db / (0.3 + 0.7 * g0), dt / (0.3 + 0.7 * g1)), d = Math.max(0, Math.min(dv, dh) - Math.max(0, bite) * 0.75), rad = Math.min(1.05, t * 0.3), v = d < rad ? 1 - d / rad : 0;
        const gap = Math.max(wl * (1 - dl / (0.07 + 0.13 * wl)), wr * (1 - dr / (0.07 + 0.13 * wr)), g0 * (1 - db / (0.05 + 0.17 * g0)), 0.6 * g1 * (1 - dt / 0.1), 0), mid = (jx[p] + jx[p + 1]) / 2;
         Hg[k] = la + out * Ov[x] + S[0] * Math.min(1, t / 4) + lim((x - mid) / K, -6, 6) * S[2] + (h - t / 2) * S[3] - v * v * 0.62 * rad - Math.min(1, gap) * 0.5 + (sw - 0.5) * 0.9 + rough[z] * 0.2 + a1 * 0.16 + a2 * 0.08 + gr * 0.05;
        tone[k] = la * 0.4 + tn * Ov[x] + S[1] + a1 * 0.1 + a2 * 0.07 + gr * 0.1 + (dt < 0.6 ? (0.6 - dt) * 0.3 * g1 : 0) - (db < 0.8 ? (0.8 - db) * 0.22 * g0 : 0); dark[k] = Math.min(1, gap * 1.4); idx[k] = b;
      }
    }
    y0 += t;
  });
  // corners and lips struck off along flat planes: fresh, paler stone
  for (let i = 0; i < 170; i++) {
    const x0 = R() * W, s = 0.6 + R() * R() * 2.6, gx = (R() - 0.5) * 0.9; let yy = R() * H | 0; while (idx[yy * W + (x0 | 0)] === idx[wy(yy + 1) * W + (x0 | 0)]) yy = wy(yy + 1); const top = R() < 0.72, b = idx[(top ? yy : wy(yy + 1)) * W + (x0 | 0)], gy = (top ? -1 : 1) * (0.45 + R() * 0.75), q = Math.ceil(s * 2.4 * K), h0 = Hg[(top ? wy(yy - 5) : wy(yy + 6)) * W + (x0 | 0)] - 0.12, fresh = 0.05 + R() * 0.12;
    for (let j = -q; j <= q; j++) for (let k = -q; k <= q; k++) { const x = wx(Math.round(x0) + k), y = wy(yy + j), n = y * W + x; if (idx[n] !== b) continue; const a = k / K, c = j / K + (top ? s * 0.55 : -s * 0.55), h = h0 + Math.abs(a) * 0.5 / s + a * gx * 0.5 + c * gy; if (h < Hg[n] && a * a + c * c < s * s * 4) { Hg[n] = h + c2[on(x, y)] * 0.05; tone[n] += fresh; } }
  }
  // cracks: chains of straight strokes, each its own way, open where they start
  for (let i = 0; i < 46; i++) {
    let x = R() * W, y = R() * H, a = R() < 0.7 ? -1.57 + (R() - 0.5) * 1.1 : (R() < 0.5 ? 0 : 3.14) + (R() - 0.5) * 0.9; const m = 3 + (R() * 7 | 0), w = 0.07 + R() * 0.12, a0 = a, k = 0.55 + R() * 0.45;
    const line = (x, y, a, m, w) => { for (let j = 0; j < m; j++) {
      const l = (0.8 + R() * 3) * K, x1 = x + Math.cos(a) * l, y1 = y + Math.sin(a) * l, n = Math.ceil(l * 1.5), sd = R() < 0.5 ? 1 : -1; for (let q = 0; q <= n; q++) { const t = q / n, cx = x + (x1 - x) * t, cy = y + (y1 - y) * t, ww = w * (1 - (j + t) / m * 0.8) * K, r = Math.ceil(ww + 2); for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) { const e = Math.hypot(Math.floor(cx) + u - cx, Math.floor(cy) + v - cy) / ww, c = wy(Math.floor(cy) + v) * W + wx(Math.floor(cx) + u); if (e < 1) { const g = (1 - e * e) * k; if (g > dark[c]) dark[c] = g; } } }
      if (j && R() < 0.3 && m > 3) line(x, y, a + sd * (0.7 + R() * 0.6), 2 + (R() * 2 | 0), w * 0.7); x = x1; y = y1; a = a0 + (R() - 0.5) * 1.5; } }; line(x, y, a, m, w);
  }
  for (let i = 0; i < N; i++) Hg[i] -= dark[i] * 0.22;
  const blur = r => { const T = new Float32Array(N), O = new Float32Array(N), q = 1 / (2 * r + 1); for (let j = 0; j < H; j++) { let s = 0; const o = j * W; for (let i = -r; i <= r; i++) s += Hg[o + wx(i)]; for (let i = 0; i < W; i++) { T[o + i] = s * q; s += Hg[o + wx(i + r + 1)] - Hg[o + wx(i - r)]; } } for (let i = 0; i < W; i++) { let s = 0; for (let j = -r; j <= r; j++) s += T[wy(j) * W + i]; for (let j = 0; j < H; j++) { O[j * W + i] = s * q; s += T[wy(j + r + 1) * W + i] - T[wy(j - r) * W + i]; } } return O; };
  const near = blur(5), far = blur(19), d = new Uint8Array(N * 4), g = new Uint8Array(128 * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, q = k * 4, gx = (Hg[j * W + wx(i + 1)] - Hg[j * W + wx(i - 1)]) * K / 2, gy = (Hg[wy(j + 1) * W + i] - Hg[wy(j - 1) * W + i]) * K / 2, out = (Hg[k] - near[k]) * 0.8 + (Hg[k] - far[k]) * 0.3;
    d[q] = lim(0.5 + gx / SLOPE, 0, 1) * 255; d[q + 1] = lim(0.5 + gy / SLOPE, 0, 1) * 255; d[q + 2] = lim(0.5 + tone[k] * 0.95 + lim(out * 0.7, -0.12, 0.2), 0, 1) * 255; d[q + 3] = lim(1 - dark[k] * 0.85 - Math.max(0, -out - 0.03) * 1.15, 0, 1) * 255;
    if (!(i & 7)) { const o = (j * 128 + (i >> 3)) * 4; g[o] = g[o + 1] = g[o + 2] = BED[idx[k]][3] * 255; g[o + 3] = 255; }
  }
  const make = (d, w) => { const t = new THREE.DataTexture(d, w, H, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
  bandTex = make(g, 128); return bedTex = make(d, W);
}
export const bandTexture = () => (bedTexture(), bandTex);

// ---------------------------------------------------------------- the scans (assets/next/stones.json, tools/bake-stones.py): real cliffs and boulders, brushed over, that take the place of
// what is drawn here as soon as they are in. Two cliffs in the form of the skin and the beds above (R, G how it slopes, B how light, A the dark in its cracks); eight boulders: their nets
// (four sizes each) and two pictures for all of them (boulders.js)
let chiselN = null, bedN = null; export const CH = () => chiselN || (chiselN = texture(chiselTexture())), BD = () => bedN || (bedN = texture(bedTexture()));
export const LAID2 = { bed: uniform(new THREE.Vector2(1 / BU, 1 / BV)), big: uniform(1 / TILE), small: uniform(1 / (TILE * 0.29)), scan: uniform(0) }; // (how much of the wall each laying covers, 1 / px; scan: 1 when the scans are in)
export const SCANS = { stones: null, next: null }; // (stones: [{ p: points, t: their places in the pictures, i: [four lists of triangles] }]; next: the same a little sooner, for what is made ready ahead)
const pause = () => new Promise(go => setTimeout(go)), comers = new Set(); export const whenScanned = f => { if (!SCANS.stones) comers.add(f); }; // (f(pause) makes ready, a little at a time, and returns what is done at one stroke when all are ready)
const bytes = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
let asked = null; export const stoneScans = () => asked || (asked = readStones(new URL('../assets/next/stones.json', import.meta.url).href).catch(e => { console.warn('stones', e && e.message || e); }));
async function readStones(url) {
  const doc = await (await fetch(url)).json();
  // one picture, a slice at a time, so that no frame waits for it: put(dot, r, g, b)
  const read = async (s, w, h, put) => {
    const im = await createImageBitmap(new Blob([bytes(s)], { type: 'image/webp' }), { colorSpaceConversion: 'none' }), k = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }), x = k.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, w, h); if (im.close) im.close(); await pause();
    for (let y = 0; y < h; y += 128) { const d = x.getImageData(0, y, w, Math.min(128, h - y)).data; for (let i = 0, o = y * w; i < d.length; i += 4, o++) put(o, d[i], d[i + 1], d[i + 2]); await pause(); }
  };
  const page = (d, w, h, wrap) => { const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
  const walls = []; for (const c of doc.walls) {
    const n = 1024, N = n * n, L = new Uint8Array(N), H = new Uint8Array(N), d = new Uint8Array(N * 4), up = n - 1; await read(c.light, n, n, (o, r) => { L[o] = r; }); await read(c.high, n, n, (o, r) => { H[o] = r; });
    const K = RELIEF * n / WALL / 255 / 2 / SLOPE * 255; // (a step of one in its height, as a slope in px a px, as the skin packs it)
    for (let j = 0; j < n; j++) { const y = up - j, a = y * n, b = ((y - 1) & up) * n, e = ((y + 1) & up) * n; for (let i = 0; i < n; i++) { const o = (j * n + i) * 4, l = L[a + i]; d[o] = lim(127.5 + (H[a + ((i + 1) & up)] - H[a + ((i - 1) & up)]) * K, 0, 255); d[o + 1] = lim(127.5 + (H[b + i] - H[e + i]) * K, 0, 255); d[o + 2] = l; d[o + 3] = lim((l - 34) * 3.4, 0, 255); } if ((j & 127) === 127) await pause(); } // (its rows from the foot up)
    walls.push(page(d, n, n, true));
  }
  const [w, h] = doc.size, A = new Uint8Array(w * h * 4), B = new Uint8Array(w * h * 4).fill(255); await read(doc.face, w, h, (o, r, g, b) => { o *= 4; A[o] = r; A[o + 1] = g; A[o + 2] = b; }); await read(doc.sky, w, h, (o, r) => { A[o * 4 + 3] = r; }); await read(doc.col, w, h, (o, r, g, b) => { o *= 4; B[o] = r; B[o + 1] = g; B[o + 2] = b; });
  SCANS.A = page(A, w, h); SCANS.B = page(B, w, h);
  const stones = doc.stones.map(s => ({ p: Float32Array.from(new Int16Array(bytes(s.p).buffer), v => v / 8192), t: Float32Array.from(new Uint16Array(bytes(s.t).buffer), v => v / 65535), i: s.i.map(l => new Uint16Array(bytes(l).buffer)) }));
  SCANS.next = stones; const ready = []; for (const f of comers) { await pause(); ready.push(await f(pause)); } comers.clear();
  const old = [CH().value, BD().value]; CH().value = walls[1]; BD().value = walls[0]; for (const t of old) t.dispose(); LAID2.bed.value.set(1 / WALL, 1 / WALL); LAID2.big.value = 1 / 71; LAID2.small.value = 1 / 23; LAID2.scan.value = 1; SCANS.stones = stones;
  for (const f of ready) if (f) f(); return true;
}
const WALL = 92, RELIEF = 7; // (px of wall a cliff's picture covers, some four times life size, and how deep its relief is there)

// ---------------------------------------------------------------- the material
export const V3 = c => vec3(c[0], c[1], c[2]);
export const ofLand = (land, f) => { const v = LANDS.map(k => { const q = f(STONE[k]); return Array.isArray(q) ? V3(q) : float(q); }); return select(land.lessThan(0.5), v[0], select(land.lessThan(1.5), v[1], select(land.lessThan(2.5), v[2], v[3]))); };
// paints a node material as stone. o: noise (world.js's texture); beds: how strongly it stands in beds (1); cut: it may cut holes (the skirt of sand, the turf's hem); p: where the point is; nS, fn: its rounded normal and its face's own; dist, col, aux: the
// Heap's attributes (dist in px); w: landW; ground: the ground's colour round a copy; after(colour): what comes on top (char)
export function dressStone(m, o) {
  const { p, nS, fn, col, aux, dist } = o, w = o.w.mul(0.5).add(0.5).mul(255 / 64).add(1 / 64), land = floor(w), rnd = fract(w), soft = col.w, hard = soft.oneMinus();
  // the face's own directions: T along it, level; B up it. Every face reads the skin its own way round, so nothing is stretched or runs on over an edge.
  // Turf, sand and snow are round and have no such directions: they read it from above, or from the side where they hang down
  const lay = soft.greaterThan(0.25), T = select(lay, vec3(1, 0, 0), normalize(vec3(fn.z, 0, fn.x.negate()).add(vec3(2e-3, 0, 0)))), B = select(lay, vec3(0, 0, -1), cross(fn, T));
  const flat = select(fn.y.greaterThan(0.55), p.xz, select(fn.x.abs().greaterThan(fn.z.abs()), vec2(p.z, p.y), vec2(p.x, p.y)));
  const q = select(lay, flat, vec2(dot(p, T), dot(p, B))).add(vec2(rnd.mul(61), rnd.mul(37)));
  const big = CH().sample(q.mul(LAID2.big)), small = CH().sample(q.yx.mul(LAID2.small).add(rnd));
  const run = texture(o.noise, vec2(q.x.mul(1 / 13), q.y.mul(1 / 230))), wide = texture(o.noise, select(fn.y.greaterThan(0.5), p.xz, vec2(p.x.add(p.z.mul(0.62)), p.y.mul(1.3).add(p.z.mul(0.37)))).mul(1 / 92));
  const turf = GA().sample(flat.mul(LAID.a)).bias(0.6), turfS = GA().sample(flat.mul(LAID.a)).bias(2.2), grit = GA().sample(flat.mul(LAID.c).add(vec2(0.37, 0.11))).bias(1.4); // (S and grit: read coarser, for edges and heights: at full sharpness they broke up into a grid of single pixels)
  // (r: tufts of grass, g: earth with clods and stones, b: blown snow)
  const px = length(fwidth(p)).mul(0.62).max(0.02), near = smoothstep(0.3, 0.12, px).toVar(); // (how much one pixel covers here; near: the finest grain, for a close camera)
  // its beds: by the height in the world, a little folded, so they run on round the corners from face to face and stack to stack
  const wall = smoothstep(0.92, 0.64, fn.y).mul(hard), bk = wall.mul(ofLand(land, l => l.beds)).mul(o.beds || 1).toVar(), at = vec2(dot(p, T).add(rnd.mul(97)), p.y.add(p.x.mul(0.045)).add(p.z.mul(0.07)).add(wide.r.sub(0.5).mul(5)));
  const bed = BD().sample(at.mul(LAID2.bed)), other = texture(bandTexture(), at.mul(vec2(1 / BU, 1 / BV))).r, lip = clamp(bed.g.sub(0.5).mul(-SLOPE * 0.7), 0, 0.42).mul(bk).toVar(); // (lip: the upper edge of a bed that stands out)
  // edges: ragged, pale where the weather has worn them, and rounded in the light
  const e = min(min(dist.x, dist.y), dist.z).add(big.b.sub(0.5).mul(1.6)).add(small.b.sub(0.5).mul(1.1)).add(bed.b.sub(0.5).mul(1.7).mul(wall)), thick = float(0.6).max(px.mul(0.45)), blurK = px.mul(0.6).max(0.16);
  const worn = smoothstep(thick.sub(blurK), thick.add(blurK), e).oneMinus().mul(clamp(float(1.1).div(px), 0, 1)).mul(hard), round = smoothstep(0, float(1.5).max(px.mul(1.2)), min(min(dist.x, dist.y), dist.z));
  const joint = smoothstep(0.2, float(0.75).max(px.mul(1.2)), dist.w.add(small.b.sub(0.5).mul(0.5))).oneMinus().mul(hard);
  // what lies on it: moss, grass or snow, thick on ledges and on the lips of its beds, ragged where it ends, off the sharp edges (snow hangs over them)
  const grainy = big.b.mul(0.42).add(wide.g.mul(0.4)).add(small.b.mul(0.18)), lies = aux.w.add(lip.mul(smoothstep(0.04, 0.16, aux.w)).mul(0.8)).sub(smoothstep(0.2, 4.6, e.add(grit.g.sub(0.5).mul(5)).add(wide.g.sub(0.5).mul(9))).oneMinus().mul(ofLand(land, l => l.rim))).sub(turf.g.sub(0.5).mul(select(land.greaterThan(1.5).and(land.lessThan(2.5)), float(0.1), float(0.6))).mul(smoothstep(0.5, 0.8, fn.y)));
  const fuzz = ofLand(land, l => l.fuzz), over = smoothstep(-0.07, 0.07, lies.sub(grainy.add(small.b.sub(0.5).mul(0.22)))).mul(smoothstep(0.02, 0.12, aux.w)).mul(hard).toVar();
  // the stone: its beds first, the chisel's planes and the grain over them
  const under = aux.y.mul(51), reach = smoothstep(0.32, 0.68, wide.g).mul(33).add(5), below = smoothstep(reach.mul(0.3), reach, under).oneMinus(), thread = run.r.mul(0.55).add(run.g.mul(0.5)).toVar(), wet = smoothstep(0.52, 0.64, thread).mul(below).mul(hard).toVar(), high = aux.x.mul(255 / 4);
  let c = mix(col.xyz.mul(col.xyz), ofLand(land, l => l.other).mul(wide.g.mul(0.36).add(0.8)), other.mul(ofLand(land, l => l.bands)).mul(wall));
  c = c.mul(mix(float(1), bed.b.mul(1.5).add(0.27), bk)).mul(big.b.mul(0.6).add(0.71)).mul(small.b.sub(0.5).mul(near.mul(0.42).add(0.36)).add(1)).mul(big.a.mul(0.45).add(0.55)).mul(small.a.mul(0.3).add(0.7)).mul(run.g.mul(0.3).mul(wall).add(1).sub(wall.mul(0.15)));
  c = c.mul(mix(vec3(1.09, 1, 0.88), vec3(0.93, 1, 1.07), smoothstep(0.3, 0.7, wide.r)));
  c = c.mul(mix(vec3(1, 1, 1), mix(vec3(1.12, 0.97, 0.78), vec3(0.96, 1, 1.04), smoothstep(0.34, 0.7, big.b.mul(0.6).add(bed.b.mul(0.4)))), LAID2.scan.mul(hard))); // (iron and earth stain its darker spots)
  // water has run down it from the brow: dark threads, and pale ones of lime between them
  c = mix(c, c.mul(ofLand(land, l => l.damp)).mul(1.9), wet.mul(wall).mul(0.6));
  c = mix(c, ofLand(land, l => l.edge).mul(0.95), smoothstep(0.46, 0.38, thread).mul(below).mul(hard).mul(0.36));
  c = mix(c, ofLand(land, l => l.edge).mul(small.b.mul(0.5).add(0.72)), worn.mul(smoothstep(0.32, 0.66, wide.g).mul(0.5).add(0.14)).mul(o.worn || 1));
  c = c.mul(mix(vec3(1, 1, 1), vec3(1.17, 1.09, 0.95), smoothstep(0.35, 0.8, fn.y).mul(hard))).mul(lip.mul(0.5).add(1)); // (what looks up is bleached)
  // long cracks that run down through several beds, one lip pale; under the brows the white of the birds that sit there
  const line = texture(o.noise, vec2(q.x.mul(1 / 74).add(rnd.mul(0.7)), q.y.mul(1 / 260).add(rnd.mul(3)))).r.sub(0.5).add(big.b.sub(0.5).mul(0.024)).toVar(), torn = wall.mul(smoothstep(0.44, 0.56, wide.g)).mul(clamp(float(1.1).div(px), 0, 1)).toVar(), rift = smoothstep(0.02, 0.007, line.abs()).mul(torn).toVar();
  c = c.mul(smoothstep(0.012, 0.026, line).mul(smoothstep(0.06, 0.034, line)).mul(torn).mul(0.24).add(1)).mul(mix(vec3(1, 1, 1), vec3(0.2, 0.23, 0.31), rift.mul(0.86)));
  const perch = texture(o.noise, vec2(q.x.mul(1 / 21), q.y.mul(1 / 210).add(0.37))).g.add(small.b.sub(0.5).mul(0.12)); c = mix(c, vec3(0.47, 0.44, 0.37), smoothstep(0.63, 0.72, perch).mul(smoothstep(15, 2, under)).mul(smoothstep(12, 24, high)).mul(wall).mul(smoothstep(0.42, 0.54, wide.r)).mul(0.46));
  c = c.mul(mix(vec3(1, 1, 1), vec3(0.3, 0.25, 0.23), max(joint.mul(0.8), bed.a.oneMinus().mul(bk).mul(smoothstep(0.3, 0.64, big.b.mul(0.45).add(wide.g.mul(0.55))).mul(0.62).add(0.32))))).mul(mix(float(1), smoothstep(0, 3.4, under).mul(0.45).add(0.55), hard)); // (its joints, dark and warm, and the shade right under the brow)
  c = mix(c, ofLand(land, l => l.sand).mul(turf.g.mul(0.9).add(0.45)), smoothstep(0.1, 3.4, high.add(grainy.sub(0.5).mul(8))).oneMinus().mul(0.6).mul(hard)); // (sand blown against its foot)
  const blown = land.greaterThan(1.5).and(land.lessThan(2.5)), tuft = select(blown, turf.b, turf.r).sub(0.5), fleck = mix(vec3(0.44, 0.55, 0.55), vec3(1.56, 1.45, 1.27), clamp(tuft.mul(select(blown, float(0.6), float(1.15))).add(0.5), 0, 1)).toVar();
  const green = mix(ofLand(land, l => l.cover), ofLand(land, l => l.cover2), smoothstep(0.35, 0.75, wide.g.mul(0.6).add(small.b.mul(0.45)))).mul(small.b.sub(0.5).mul(fuzz).add(0.97)).mul(mix(select(blown, float(1), float(0.66)), float(1), smoothstep(0.35, 0.75, fn.y)));
  c = mix(c, green.mul(mix(vec3(1, 1, 1), fleck, smoothstep(0.5, 0.8, fn.y))), over);
  // turf, sand and snow: the ground's own grain. aux.w: how far the turf has gone there (the skirt: how much sand and gravel lies there; a boulder's collar: where it
  // runs out into the ground's own colour). It ends in a ragged line of its own, wherever the mesh has its corners
  const lain = col.xyz.mul(col.xyz), gone = aux.w.add(grit.g.sub(0.5).mul(0.62)).add(wide.g.sub(0.5).mul(0.46)).add(turfS.g.sub(0.5).mul(0.7)).toVar(), some = smoothstep(0.004, 0.03, aux.w);
  let s = o.ground ? mix(lain, o.ground, smoothstep(0, 0.62, aux.w)) : lain;
  s = s.mul(select(blown, vec3(1, 1, 1), mix(vec3(0.72, 0.85, 0.68), vec3(1.2, 1.06, 0.84), smoothstep(0.4, 0.6, wide.r.mul(0.62).add(grit.b.mul(0.24)).add(turf.r.mul(0.16)))))).mul(fleck);
  const upTop = smoothstep(7, 11, high), bare = o.ground ? float(0) : smoothstep(0.47, 0.53, gone).mul(some).toVar();
  if (!o.ground) {
    const earth = mix(ofLand(land, l => l.soil), ofLand(land, l => l.bare), smoothstep(0.42, 0.62, wide.g.mul(0.5).add(turf.g.mul(0.5)).add(aux.w.mul(0.14)))), clod = mix(vec3(0.4, 0.44, 0.54), vec3(1.6, 1.52, 1.38), clamp(turf.g.mul(0.45).add(grit.g.mul(0.55)).sub(0.5).mul(select(blown, float(0.7), float(1.8))).add(0.5), 0, 1));
    const chips = max(smoothstep(0.57, 0.68, grit.g), smoothstep(0.56, 0.66, turf.g)).mul(aux.w.mul(0.5).add(0.45));
    s = mix(s, mix(mix(ofLand(land, l => l.sand), ofLand(land, l => l.bare).mul(mix(float(0.78), float(1.3), wide.g)), chips), earth, upTop).mul(clod).mul(small.b.mul(0.4).add(0.8)).mul(mix(float(1), smoothstep(0.5, 0.66, gone).mul(0.34).add(0.66), upTop)), bare); // (the sod is thicker than the earth beside it: it throws a little shade)
  }
  c = mix(c, s, soft);
  c = c.mul(mix(vec3(0.2, 0.25, 0.35), vec3(1, 1, 1), smoothstep(0, 1, aux.z).mul(0.35).add(aux.z.mul(0.65))));
  { const hi = max(c.sub(0.66), 0); c = min(c, vec3(0.66, 0.66, 0.66)).add(hi.mul(0.14).div(hi.add(0.14))); } // (snow nears 0.8 and never passes it: in full sun it would glow)
  if (o.after) c = o.after(c);
  m.colorNode = fogged(c, seenAt(p));
  // what is cut away: the skirt where no sand lies any more (the real ground shows there), and the hem of the turf between its roots and blades (aux.y: px over its lower edge)
  if (o.cut) { const sandy = high.lessThan(6.5).and(aux.w.greaterThan(0.012)).and(gone.lessThan(0.5)), hem = aux.y.lessThan(0.97).and(thread.sub(0.3).mul(5.4).greaterThan(under)); m.opacityNode = select(soft.greaterThan(0.4).and(sandy.or(hem)), float(0), float(1)); m.alphaTest = 0.5; }
  if (o.ground) { m.opacityNode = select(soft.greaterThan(0.5).and(aux.w.greaterThan(0.02)).and(aux.w.add(grit.g.sub(0.5).mul(0.5)).add(turf.g.sub(0.5).mul(0.4)).add(small.b.sub(0.5).mul(0.2)).greaterThan(0.93)), float(0), float(1)); m.alphaTest = 0.5; } // (a boulder's collar of earth or snow ends in rags too)
  // the light: the face's own way, turned by the skin's facets, round at the edges
  const s0 = bed.rg.sub(0.5).mul(SLOPE * 1.15).mul(bk), s1 = big.rg.sub(0.5).mul(SLOPE * 0.55), s2 = small.rg.sub(0.5).mul(near.mul(SLOPE * 0.4).add(SLOPE * 0.34)), k = hard.mul(over.mul(fuzz.mul(-0.5).add(1)).oneMinus()), sx = s1.x.add(s2.y).add(s0.x).mul(k), sy = s1.y.add(s2.x).add(s0.y).mul(k);
  // (tufts, clods and stones as if they stood up from it: each pixel takes its own slope, from three reads of their height)
  const n = normalize(mix(nS, fn, round.mul(hard))), da = dFdx(p.xz), db = dFdy(p.xz), det = da.x.mul(db.y).sub(da.y.mul(db.x)), fa = dFdx(flat).toVar(), fb = dFdy(flat).toVar();
  const rise = k => { const t = GA().sample((k ? flat.add(k) : flat).mul(LAID.a)).grad(fa.mul(LAID.a).mul(2), fb.mul(LAID.a).mul(2)); return mix(select(blown, t.b, t.r).mul(select(blown, float(0.36), float(1))), t.g.mul(0.3), bare); }, r0 = rise().toVar(), hx = rise(fa).sub(r0), hy = rise(fb).sub(r0);
  const lean = clamp(vec2(hx.mul(db.y).sub(hy.mul(da.y)), hy.mul(da.x).sub(hx.mul(db.x))).div(max(abs(det), 1e-6)).mul(det.sign()).mul(1.2), vec2(-0.65, -0.65), vec2(0.65, 0.65)).mul(max(soft, over)).mul(smoothstep(0.5, 0.8, n.y));
  const nn = normalize(n.sub(T.mul(sx)).sub(B.mul(sy)).sub(vec3(lean.x, 0, lean.y)));
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(nn, 0)).xyz);
  m.roughnessNode = mix(float(0.93), float(0.55), wet.mul(over.oneMinus()));
  return m;
}
// the merged mountains: the attributes as they are (they stand still, in world coordinates)
export const heapNodes = () => { const f = attribute('faceN', 'vec4'); return { p: positionWorld, nS: normalize(attribute('normal', 'vec3')), fn: normalize(f.xyz), w: f.w, dist: attribute('dist', 'vec4').mul(FAR), col: attribute('vcol', 'vec4'), aux: attribute('aux', 'vec4') }; };
export const MODEL = 10; // (a boulder's model is 1 px in radius, packed as if 10: boulders.js)
// the grass round a boulder (boulders.js): [its foot, its tip, how wide, how far it leans]
export const TUFT = { human: ['#474d2c', '#8f8d58', 0.5, 0.55], elf: ['#33402a', '#707a48', 0.6, 0.95], dwarf: ['#8f8768', '#cfc6a2', 0.2, 0.7], orc: ['#6f5636', '#c0a263', 0.5, 0.6] };
// the same stone for low-poly things drawn flat (scenery.js): triangles [x, y, z ...] of some blocks
export function trianglesOf(list) { const o = []; for (const B of list) for (const f of B.F) { if (f.tag === HIDE) continue; for (let j = 1; j < f.v.length - 1; j++) for (const i of [f.v[0], f.v[j], f.v[j + 1]]) o.push(B.V[i * 3], B.V[i * 3 + 1], B.V[i * 3 + 2]); } return new Float32Array(o); }
