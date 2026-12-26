// Lanefront "next" renderer: a building's own model, cut into pieces (GEP 2026-12-26: "When a building is destroyed, break it into
// 15 to 30 pieces cut from its own model"). breakup.js lets them fall. Numbers only, no three.js: it runs in node too
// (tools/rubble-check.js cuts every model of the game).
//
//   inside out   most models are hollow, their walls thinner than a brick. What faces the hollow is left out, and every piece gets
//                a back of its own: a stone wall breaks into slabs as thick as stone walls are, boards and sheet metal into panels
//   seeds        one per piece, spread evenly over the surface; a piece is what lies nearer to its seed than to any other. The
//                breaks between two pieces are not flat: they step along the courses of a wall and splinter along the grain of wood
//   caps         every break is closed with a face in the colour of the broken stuff, uneven as stone breaks, so a piece is solid
//                from every side; a panel gets a torn edge and the same paint, darker, on its other side
//   small parts  (a window, a battlement, a barrel on a kit model) are not cut: they go with the piece they stand on
// It is a generator: it hands back control after every bit of work, so a cut is spread over many frames and none of them waits.

// seeded chance: the same model always breaks the same way
export function chance(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function hashOf(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
// The faces of a break in stone are not on the model's page of paint: their uv lies off it, from here on, and says how far along the break a spot is, in
// the model's own px, the first up its courses (0 is at BREAK * 1.5, for concrete at BREAK * 2.5). rig.js brokenFace draws the stones there
export const BREAK = 1000;
const jumble = (a, b, c) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 * 2 - 1; }; // -1 .. 1

// how each stuff breaks (sizes for a model 55 units from corner to corner, as most are): thick: a piece's thickness (sheet: it is a panel,
// torn, its other side to be seen as well); rough: how far a break strays from a straight one; tall: how much longer pieces are up
// and down than across
export const BREAKS = {
  stone: { thick: 3.4, rough: 1.25, tall: 1 },
  wood: { thick: 0.6, sheet: true, rough: 2.1, tall: 1.5 },
  metal: { thick: 0.28, sheet: true, rough: 0.7, tall: 1.15 },
  crystal: { thick: 4.4, rough: 0.3, tall: 1.8 } // (long shards with clean faces)
};

// ---------------------------------------------------------------- a face over a hole
// a polygon (ring: indices into X, Y, counter-clockwise) with holes in it (clockwise), as triangles added to out
export function fillPolygon(X, Y, ring, holes, out) {
  holes = holes.slice();
  while (holes.length) { // each hole is joined to the outline by a slit between their nearest corners, the nearest hole first
    let best = 1e18, bh = 0, bi = 0, bj = 0;
    for (let h = 0; h < holes.length; h++) for (let i = 0; i < ring.length; i++) for (let j = 0, H = holes[h], x = X[ring[i]], y = Y[ring[i]]; j < H.length; j++) { const d = (X[H[j]] - x) ** 2 + (Y[H[j]] - y) ** 2; if (d < best) { best = d; bh = h; bi = i; bj = j; } }
    const H = holes.splice(bh, 1)[0]; ring = [...ring.slice(0, bi + 1), ...H.slice(bj), ...H.slice(0, bj + 1), ...ring.slice(bi)];
  }
  const n = ring.length; if (n < 3) return;
  const N = new Int32Array(n), P = new Int32Array(n); for (let i = 0; i < n; i++) { N[i] = (i + 1) % n; P[i] = (i + n - 1) % n; }
  const area = (a, b, c) => (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]);
  let left = n, i = 0, idle = 0, force = 0;
  while (left > 3) { // ears cut off one by one
    const p = P[i], q = N[i], a = ring[p], b = ring[i], c = ring[q], s = area(a, b, c); let ear = s > (force ? -1e18 : 1e-9);
    if (ear && force < 2) for (let k = N[q]; k !== p; k = N[k]) {
      const v = ring[k], x = X[v], y = Y[v]; if ((x === X[a] && y === Y[a]) || (x === X[b] && y === Y[b]) || (x === X[c] && y === Y[c])) continue;
      if (area(a, b, v) >= 0 && area(b, c, v) >= 0 && area(c, a, v) >= 0) { ear = false; break; }
    }
    if (ear || idle > left) { if (!ear) { force++; idle = 0; if (force < 3) continue; } if (Math.abs(s) > 1e-9) out.push(a, b, c); N[p] = q; P[q] = p; left--; idle = 0; force = 0; i = N[q]; }
    else { i = q; idle++; }
  }
  const a = ring[P[i]], b = ring[i], c = ring[N[i]]; if (Math.abs(area(a, b, c)) > 1e-9) out.push(a, b, c);
}

// ---------------------------------------------------------------- the working mesh
// vertices: position, normal, uv, colour (rgb and flags), and which spot of the surface each one is (w: the same for the vertices that
// meet there, however many a seam in the texture made of them)
class Verts {
  constructor(n) { this.n = 0; this._size(Math.max(1024, n)); }
  _size(cap) { const grow = (a, T, k) => { const b = new T(cap * k); if (a) b.set(a); return b; }; this.cap = cap; this.p = grow(this.p, Float32Array, 3); this.o = grow(this.o, Float32Array, 3); this.t = grow(this.t, Float32Array, 2); this.c = grow(this.c, Float32Array, 4); this.w = grow(this.w, Int32Array, 1); }
  room() { if (this.n >= this.cap) this._size(Math.ceil(this.cap * 1.6)); return this.n++; }
  // a new one between a and b
  between(a, b, f, w) {
    const v = this.room(), { p, o, t, c } = this; for (let k = 0; k < 3; k++) { p[v * 3 + k] = p[a * 3 + k] + (p[b * 3 + k] - p[a * 3 + k]) * f; o[v * 3 + k] = o[a * 3 + k] + (o[b * 3 + k] - o[a * 3 + k]) * f; c[v * 4 + k] = c[a * 4 + k] + (c[b * 4 + k] - c[a * 4 + k]) * f; }
    for (let k = 0; k < 2; k++) t[v * 2 + k] = t[a * 2 + k] + (t[b * 2 + k] - t[a * 2 + k]) * f; c[v * 4 + 3] = c[a * 4 + 3]; this.w[v] = w; return v;
  }
}
class List { constructor(n = 256) { this.a = new Int32Array(n); this.n = 0; } push3(x, y, z) { if (this.n + 3 > this.a.length) { const b = new Int32Array(Math.ceil(this.a.length * 1.7) + 3); b.set(this.a); this.a = b; } const a = this.a, n = this.n; a[n] = x; a[n + 1] = y; a[n + 2] = z; this.n = n + 3; } push(x) { if (this.n >= this.a.length) { const b = new Int32Array(Math.ceil(this.a.length * 1.7) + 1); b.set(this.a); this.a = b; } this.a[this.n++] = x; } }

const STAMP = 4194304; // (more spots than any model has: two of them make one key)

// src: { pos, nor (or null), uv (or null), vcol, rig (or null), index (or null), count }, as the model is drawn at rest
// o: { n: how many pieces, seed, stuff: 'stone' | 'wood' | 'metal' | 'crystal', small: false for a prop's own pack (nothing is cut, each prop stays
//      whole; one: all of them together, a ship; wide: but one longer than this is broken), least, most: pieces at least and at most, core: [r, g, b] the colour of the broken stuff (linear; null: the paint next to the break);
//      stuff2, core2: the same for what lies above `split` (a share of the height: a roof on stone walls), white: the uv of the page's white square, or null: the paint next to the break;
//      cast: its stone is concrete }
// -> { pieces: [{ v0, v1, i0, i1, box: [x0, y0, z0, x1, y1, z1], area, thin, gun: [x, y, z] | null, joins: Map(piece -> { area, x, y, z }) }],
//      pos, nor, uv, vcol, index }
export function* cutModel(src, o) {
  const rnd = chance(o.seed || 1), nv = src.count, V = new Verts(Math.ceil(nv * 1.6)), H = BREAKS[o.stuff] || BREAKS.stone, uv = src.uv, whole = o.small === false;
  let slow = 0; const breath = n => (slow += n) > 8000 ? (slow = 0, true) : false; // (about how much work since the last pause)
  // ---- spots: vertices that meet are one
  const at = new Map(); let nw = 0; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < nv; i++) {
    const x = src.pos[i * 3], y = src.pos[i * 3 + 1], z = src.pos[i * 3 + 2], key = Math.round(x * 64) * 1125899906842.624 + Math.round(y * 64) * 1048576.5 + Math.round(z * 64); let w = at.get(key); if (w === undefined) at.set(key, w = nw++);
    const v = V.room(); V.p[v * 3] = x; V.p[v * 3 + 1] = y; V.p[v * 3 + 2] = z; if (src.nor) for (let k = 0; k < 3; k++) V.o[v * 3 + k] = src.nor[i * 3 + k]; if (uv) { V.t[v * 2] = uv[i * 2]; V.t[v * 2 + 1] = uv[i * 2 + 1]; } for (let k = 0; k < 4; k++) V.c[v * 4 + k] = src.vcol[i * 4 + k]; V.w[v] = w;
    if (x < lo[0]) lo[0] = x; if (x > hi[0]) hi[0] = x; if (y < lo[1]) lo[1] = y; if (y > hi[1]) hi[1] = y; if (z < lo[2]) lo[2] = z; if (z > hi[2]) hi[2] = z;
    if (breath(6)) yield;
  }
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1, U = diag / 55;
  // ---- triangles; what turns on its own (a gun, a mill's sails) is a piece of its own
  const nt = (src.index ? src.index.length : nv) / 3, tri = new List(nt * 3), par = new Int32Array(nw); for (let i = 0; i < nw; i++) par[i] = i;
  const find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; }, guns = new Map();
  for (let t = 0; t < nt; t++) {
    const a = src.index ? src.index[t * 3] : t * 3, b = src.index ? src.index[t * 3 + 1] : t * 3 + 1, c = src.index ? src.index[t * 3 + 2] : t * 3 + 2, wa = V.w[a], wb = V.w[b], wc = V.w[c]; if (wa === wb || wb === wc || wa === wc) continue;
    const ty = src.rig ? src.rig[a * 4 + 3] % 16 : 0;
    if ((ty > 3.5 && ty < 7.5) || (ty > 11.5 && ty < 12.5)) { const g = ty < 5.5 ? 'gun' : [ty, 0, 1, 2].map((k, i) => i ? src.rig[a * 4 + k].toFixed(1) : k).join(); let l = guns.get(g); if (!l) guns.set(g, l = { l: new List(), at: ty < 5.5 ? [src.rig[a * 4], src.rig[a * 4 + 1], src.rig[a * 4 + 2]] : null }); l.l.push3(a, b, c); continue; }
    tri.push3(a, b, c); par[find(wa)] = find(wb); par[find(wb)] = find(wc); if (breath(8)) yield;
  }
  const areaOf = (a, b, c, m) => { const p = V.p, ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2], vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z); if (m && l > 0) { m[0] = x / l; m[1] = y / l; m[2] = z / l; } return l / 2; };
  // ---- its parts (bodies that hang together): small ones stay whole
  const parts = new Map(), nm = [0, 0, 0];
  for (let i = 0; i < tri.n; i += 3) { const r = find(V.w[tri.a[i]]); let q = parts.get(r); if (!q) parts.set(r, q = { l: new List(48), lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], area: 0, c: [0, 0, 0], way: [0, 0, 0] }); const a = tri.a[i], b = tri.a[i + 1], c = tri.a[i + 2], s = areaOf(a, b, c, nm); q.l.push3(a, b, c); q.area += s; for (let k = 0; k < 3; k++) q.way[k] += nm[k] * s; for (const v of [a, b, c]) for (let k = 0; k < 3; k++) { const x = V.p[v * 3 + k]; if (x < q.lo[k]) q.lo[k] = x; if (x > q.hi[k]) q.hi[k] = x; q.c[k] += x * s / 3; } if (breath(20)) yield; }
  const big = [], small = [], little = Math.min(diag * 0.25, 18); // (18: among the parts of a headquarters are walls and a keep as large as a house)
  for (const q of parts.values()) { for (let k = 0; k < 3; k++) q.c[k] /= q.area || 1; q.size = Math.hypot(q.hi[0] - q.lo[0], q.hi[1] - q.lo[1], q.hi[2] - q.lo[2]); (whole || q.size < little ? small : big).push(q); }
  const { floor, loose, base } = whole ? { floor: [], loose: [], base: lo[1] } : yardOf(big, small, lo, hi, U, o.loose || 6);
  // ---- inside out: the faces round a hollow nobody sees go, and what that opens is closed by a face across (tag 9000: not part of the
  // model, only its inside). A part that is one flat sheet (an awning, a flag) is left as it is
  let body = new List(tri.n), skin = new List(tri.n / 3 + 1); const flat = new List(64);
  for (const q of big) { const l = Math.hypot(...q.way) > 0.995 * q.area ? flat : body; for (let i = 0; i < q.l.n; i += 3) l.push3(q.l.a[i], q.l.a[i + 1], q.l.a[i + 2]); }
  const core = o.core === null ? null : o.core || [0.3, 0.28, 0.25], split = lo[1] + (hi[1] - lo[1]) * (o.split || 2), gems = o.stuff === 'crystal' || o.stuff2 === 'crystal', kindAt = y => y > split && o.stuff2 ? o.stuff2 : o.stuff, dark = (v, v0, nrm, k2) => { // (hewn anew: no two corners of a break catch the light alike)
    const x = Math.round(V.p[v * 3] * 9), y = Math.round(V.p[v * 3 + 1] * 9), z = Math.round(V.p[v * 3 + 2] * 9), C = V.p[v * 3 + 1] > split ? o.core2 : core, W = C && o.white, gem = gems && kindAt(V.p[v * 3 + 1]) === 'crystal', n = [0, 1, 2].map(k => nrm[k] + jumble(x + z, y, k + 1) * (gem ? 0.1 : 0.45)), l = Math.hypot(...n) || 1; k2 *= (gem ? 1.3 : 1) + jumble(x, y - z, 7) * (W && !gem ? 0.16 : 0.34); for (let k = 0; k < 3; k++) { V.o[v * 3 + k] = n[k] / l; V.c[v * 4 + k] = C && (o.white || !uv) ? C[k] * k2 : V.c[v0 * 4 + k] * k2; } V.c[v * 4 + 3] = o.stuff === 'metal' ? 4 : 0; V.t[v * 2] = W ? W[0] : V.t[v0 * 2]; V.t[v * 2 + 1] = W ? W[1] : V.t[v0 * 2 + 1]; };
  if (body.n) { body = yield* outside(V, body, tri, lo, hi, diag, breath, areaOf); for (let i = 0; i < body.n; i += 3) skin.push(-1); yield* mend(V, body, skin, dark, breath); }
  for (let i = 0; i < flat.n; i += 3) { body.push3(flat.a[i], flat.a[i + 1], flat.a[i + 2]); skin.push(-1); }
  // (long edges are halved, or a break through a plain wall has nothing to step along)
  if (body.n) [body, skin] = yield* halved(V, body, skin, 6.5 * U, breath, () => nw++);
  // ---- seeds, spread evenly over what there is to see
  const S = [], tall = H.tall, M = [1, 1 / (tall * tall), 1]; // (M: distances up and down count for less)
  if (!whole) {
    const cum = [], L = []; let sum = 0; for (const l of [body, ...small.map(q => q.l)]) for (let i = 0; i < l.n; i += 3) { if (l === body && skin.a[i / 3] >= 0) continue; sum += areaOf(l.a[i], l.a[i + 1], l.a[i + 2]); cum.push(sum); L.push(l.a[i], l.a[i + 1], l.a[i + 2]); if (breath(4)) yield; }
    const n = Math.min(o.n, 30 - loose.length - guns.size - (floor.length ? 4 : 0)), K = Math.min(1800, 80 * n), Q = new Float32Array(K * 3); // (points on the surface)
    for (let k = 0, j = 0; k < K; k++) { const s = (k + rnd()) / K * sum; while (j < cum.length - 1 && cum[j] < s) j++; let f = rnd(), g = rnd(); if (f + g > 1) { f = 1 - f; g = 1 - g; } for (let c = 0; c < 3; c++) { const a = V.p[L[j * 3] * 3 + c], b = V.p[L[j * 3 + 1] * 3 + c], d = V.p[L[j * 3 + 2] * 3 + c]; Q[k * 3 + c] = a + (b - a) * f + (d - a) * g; } }
    const dist = (k, s) => { const x = Q[k * 3] - s[0], y = Q[k * 3 + 1] - s[1], z = Q[k * 3 + 2] - s[2]; return x * x + y * y * M[1] + z * z; };
    const D = new Float32Array(K).fill(1e9); let far = Math.floor(rnd() * K);
    for (let i = 0; i < n; i++) { const s = [Q[far * 3], Q[far * 3 + 1], Q[far * 3 + 2]]; S.push(s); let bd = -1; for (let k = 0; k < K; k++) { const d = dist(k, s); if (d < D[k]) D[k] = d; const r = D[k] * (0.5 + 0.5 * rnd()); if (r > bd) { bd = r; far = k; } } if (breath(K * 3)) yield; } // (uneven on purpose: some pieces large, some small)
    for (let it = 0; it < 2; it++) { const A = S.map(() => [0, 0, 0, 0]); for (let k = 0; k < K; k++) { let b = 0, bd = 1e9; for (let i = 0; i < n; i++) { const d = dist(k, S[i]); if (d < bd) { bd = d; b = i; } } const m = A[b]; m[0] += Q[k * 3]; m[1] += Q[k * 3 + 1]; m[2] += Q[k * 3 + 2]; m[3]++; if (breath(n * 3)) yield; } for (let i = 0; i < n; i++) if (A[i][3]) for (let c = 0; c < 3; c++) S[i][c] += (A[i][c] / A[i][3] - S[i][c]) * 0.7; }
  }
  // ---- the pieces
  const pieces = [], seed = (o.seed || 1) | 0;
  // how far the break between pieces i and j strays at a spot: along the courses of a wall, the grain of wood, or a little anyhow
  const rough = H.rough * U, stray = (x, y, z, i, j) => {
    const s = (seed ^ (i * 73 + j * 1009)) | 0; if (gems && kindAt(y) === 'crystal') return Math.sin((x + y * 0.4 - z * 0.8) / (9 * U) + s % 7) * rough * 0.3;
    if (o.stuff === 'wood') { const g = Math.floor((x + z) / (1.1 * U)), h = Math.floor((x - z) / (1.1 * U)); return jumble(g, h, s) * rough; }
    if (o.stuff === 'metal') return Math.sin((x * 1.3 + y + z * 0.7) / (3.1 * U) + s % 7) * rough;
    const r = Math.floor(y / (2.4 * U)), c = Math.floor((x + z * 0.8) / (4.2 * U) + (r & 1) * 0.5); return (jumble(c, r, s) * 0.8 + jumble(Math.floor(x / U), Math.floor((y + z) / U), s) * 0.3) * rough;
  };
  const sv = { a: new Float32Array(V.cap), m: new Int32Array(V.cap), k: 0 }; // (each vertex's side of the break at hand)
  // keeps what of the mesh T (tags G) lies on the near side of `side(x, y, z) < 0` and closes it (unless open): nrm, the way the new face looks
  function clip(T, G, side, nrm, tag, shade, open) {
    if (sv.a.length < V.cap) { sv.a = new Float32Array(V.cap); sv.m = new Int32Array(V.cap); sv.k = 0; } const k = ++sv.k; let any = false, all = true;
    for (let i = 0; i < T.n; i++) { const v = T.a[i]; if (sv.m[v] !== k) { sv.m[v] = k; sv.a[v] = side(V.p[v * 3], V.p[v * 3 + 1], V.p[v * 3 + 2]); } if (sv.a[v] < 0) any = true; else all = false; }
    if (all) return [T, G]; if (!any) return [new List(3), new List(1)];
    const R = new List(T.n), RG = new List(G.n), cutV = new Map(), cutW = new Map(), next = new Map(), rep = new Map();
    const cross = (a, b) => { // the vertex where edge a-b meets the break (a inside, b outside)
      const key = a < b ? a * STAMP + b : b * STAMP + a; let v = cutV.get(key); if (v !== undefined) return v;
      const wa = V.w[a], wb = V.w[b], kw = wa < wb ? wa * STAMP + wb : wb * STAMP + wa; let w = cutW.get(kw); if (w === undefined) cutW.set(kw, w = nw++);
      const lo2 = a < b, p = lo2 ? a : b, q = lo2 ? b : a, sp = sv.a[p], sq = sv.a[q]; v = V.between(p, q, sp / (sp - sq), w); cutV.set(key, v); if (!rep.has(w)) rep.set(w, v); return v;
    };
    for (let i = 0; i < T.n; i += 3) {
      const a = T.a[i], b = T.a[i + 1], c = T.a[i + 2], g = G.a[i / 3], ia = sv.a[a] < 0, ib = sv.a[b] < 0, ic = sv.a[c] < 0, m = (ia ? 1 : 0) + (ib ? 1 : 0) + (ic ? 1 : 0);
      if (m === 3) { R.push3(a, b, c); RG.push(g); continue; } if (!m) continue;
      let p, q; // (out of the near side at p, back in at q)
      if (m === 1) { const [x, y, z] = ia ? [a, b, c] : ib ? [b, c, a] : [c, a, b]; p = cross(x, y); q = cross(x, z); R.push3(x, p, q); RG.push(g); }
      else { const [x, y, z] = !ia ? [a, b, c] : !ib ? [b, c, a] : [c, a, b]; p = cross(z, x); q = cross(y, x); R.push3(y, z, p); RG.push(g); R.push3(y, p, q); RG.push(g); }
      const wp = V.w[p], wq = V.w[q]; if (wp !== wq) { const l = next.get(wq); if (l) l.push(wp); else next.set(wq, [wp]); }
    }
    // the outlines of the break, joined up; an open one (a kit's box has no bottom) is closed straight across
    if (next.size && !open) {
      const Ux = Math.abs(nrm[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let u = [Ux[1] * nrm[2] - Ux[2] * nrm[1], Ux[2] * nrm[0] - Ux[0] * nrm[2], Ux[0] * nrm[1] - Ux[1] * nrm[0]]; const l = Math.hypot(...u); u = u.map(x => x / l); const vv = [nrm[1] * u[2] - nrm[2] * u[1], nrm[2] * u[0] - nrm[0] * u[2], nrm[0] * u[1] - nrm[1] * u[0]];
      const into = new Map(); for (const l2 of next.values()) for (const w of l2) into.set(w, (into.get(w) || 0) + 1);
      const X = [], Y = [], W = [], rings = []; const starts = [...[...next.keys()].filter(w => !into.has(w)), ...next.keys()];
      for (const s of starts) for (;;) {
        const l2 = next.get(s); if (!l2 || !l2.length) break; const ring = []; let w = s;
        for (let g = 0; g < 20000; g++) { const v = rep.get(w), i = X.length; X.push(V.p[v * 3] * u[0] + V.p[v * 3 + 1] * u[1] + V.p[v * 3 + 2] * u[2]); Y.push(V.p[v * 3] * vv[0] + V.p[v * 3 + 1] * vv[1] + V.p[v * 3 + 2] * vv[2]); W.push(w); ring.push(i); const m = next.get(w); if (!m || !m.length) break; w = m.pop(); if (w === s) break; }
        if (ring.length < 3) continue; let A = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) A += X[ring[j]] * Y[ring[i]] - X[ring[i]] * Y[ring[j]]; if (Math.abs(A) > 0.02) rings.push({ ring, A: A / 2 });
      }
      const outer = rings.filter(r => r.A > 0), holes = rings.filter(r => r.A < 0), within = (r, i) => { let c = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) if ((Y[r[a]] > Y[i]) !== (Y[r[b]] > Y[i]) && X[i] < (X[r[b]] - X[r[a]]) * (Y[i] - Y[r[a]]) / (Y[r[b]] - Y[r[a]]) + X[r[a]]) c = !c; return c; };
      for (const r of outer) r.holes = [];
      for (const h of holes) { let b = null; for (const r of outer) if (r.A > -h.A && (!b || r.A < b.A) && within(r.ring, h.ring[0])) b = r; if (b) b.holes.push(h.ring); else if (!outer.length) { h.ring.reverse(); h.A = -h.A; h.holes = []; outer.push(h); } }
      for (const r of outer) {
        const f = []; fillPolygon(X, Y, r.ring, r.holes, f); if (!f.length) continue;
        const own = new Map(), k2 = shade * (0.86 + 0.28 * Math.abs(jumble(r.ring.length, tag, seed))), v0 = rep.get(W[r.ring[0]]);
        const vert = i => { let v = own.get(i); if (v !== undefined) return v; const s = rep.get(W[i]); v = V.room(); for (let k = 0; k < 3; k++) V.p[v * 3 + k] = V.p[s * 3 + k]; dark(v, v0, nrm, k2); V.w[v] = W[i]; own.set(i, v); return v; };
        for (let i = 0; i < f.length; i += 3) { R.push3(vert(f[i]), vert(f[i + 1]), vert(f[i + 2])); RG.push(tag); }
      }
    }
    return [R, RG];
  }
  // the piece whose seed is nearest to a spot on the edge of piece i: what it hung on there (9000: nothing)
  const beside = (x, y, z, i) => { let b = 9000, bd = 1e18; const far = q => (q[0] - x) ** 2 + (q[1] - y) ** 2 * M[1] + (q[2] - z) ** 2, me = far(S[i]); for (let j = 0; j < S.length; j++) if (j !== i) { const d = far(S[j]); if (d < bd) { bd = d; b = j; } } return b < 9000 && (bd - me) / 2 / (Math.hypot(S[b][0] - S[i][0], S[b][1] - S[i][1], S[b][2] - S[i][2]) || 1) < rough * 1.5 + U ? b : 9000; };
  // a panel: its outside, the same again on the inside a little way in, and the torn edge between the two
  function* panel(T, thick, i) {
    const N = new Map(), E = new Map(), par = new Map(), root = w => { let r = w; while (par.get(r) !== r) r = par.get(r); while (par.get(w) !== r) { const q = par.get(w); par.set(w, r); w = q; } return r; }, R = new List(T.n * 3), G = new List(T.n);
    for (let t = 0; t < T.n; t += 3) {
      const l = areaOf(T.a[t], T.a[t + 1], T.a[t + 2], m); R.push3(T.a[t], T.a[t + 1], T.a[t + 2]); G.push(-1);
      for (let k = 0; k < 3; k++) { const v = T.a[t + k], w = V.w[v]; let q = N.get(w); if (!q) { N.set(w, q = [0, 0, 0]); par.set(w, w); } q[0] += m[0] * l; q[1] += m[1] * l; q[2] += m[2] * l; }
      for (let k = 0; k < 3; k++) { const a = T.a[t + k], b = T.a[t + (k + 1) % 3], x = V.w[a], y = V.w[b], back = E.get(y * STAMP + x), key = x * STAMP + y; par.set(root(x), root(y)); if (back) { if (!--back.n) E.delete(y * STAMP + x); } else { const e = E.get(key); if (e) e.n++; else E.set(key, { n: 1, a, b }); } }
      if (breath(40)) yield;
    }
    for (const q of N.values()) { const l = Math.hypot(...q) || 1; q[0] /= l; q[1] /= l; q[2] /= l; }
    const open = new Set(); for (const e of E.values()) open.add(root(V.w[e.a])); // (what is closed all round needs no inside)
    const inner = new Map(), into = (v, at) => { const n = N.get(V.w[v]); for (let k = 0; k < 3; k++) V.p[at * 3 + k] = V.p[v * 3 + k] - n[k] * thick; }, other = v => { let u = inner.get(v); if (u !== undefined) return u; u = V.room(); into(v, u); for (let k = 0; k < 3; k++) { V.o[u * 3 + k] = -V.o[v * 3 + k]; V.c[u * 4 + k] = V.c[v * 4 + k] * 0.5; } V.c[u * 4 + 3] = V.c[v * 4 + 3]; V.t[u * 2] = V.t[v * 2]; V.t[u * 2 + 1] = V.t[v * 2 + 1]; V.w[u] = spotIn(V.w[v]); inner.set(v, u); return u; }, inW = new Map(), spotIn = w => { let q = inW.get(w); if (q === undefined) inW.set(w, q = nw++); return q; };
    for (let t = 0; t < T.n; t += 3) { if (!open.has(root(V.w[T.a[t]]))) continue; R.push3(other(T.a[t]), other(T.a[t + 2]), other(T.a[t + 1])); G.push(9000); if (breath(20)) yield; }
    const edge = new Map(), rim = (v, nrm) => { const w = V.w[v]; let q = edge.get(w); if (q) return q; const a = V.room(), b = V.room(); for (let k = 0; k < 3; k++) V.p[a * 3 + k] = V.p[v * 3 + k]; into(v, b); dark(a, v, nrm, 1.1); dark(b, v, nrm, 0.8); V.w[a] = w; V.w[b] = spotIn(w); edge.set(w, q = [a, b]); return q; };
    for (const e of E.values()) { const n = N.get(V.w[e.a]), x = V.p[e.b * 3] - V.p[e.a * 3], y = V.p[e.b * 3 + 1] - V.p[e.a * 3 + 1], z = V.p[e.b * 3 + 2] - V.p[e.a * 3 + 2], l = Math.hypot(x, y, z) || 1, nrm = [(y * n[2] - z * n[1]) / l, (z * n[0] - x * n[2]) / l, (x * n[1] - y * n[0]) / l], [a, c] = rim(e.a, nrm), [b, d] = rim(e.b, nrm), g = beside((V.p[e.a * 3] + V.p[e.b * 3]) / 2, (V.p[e.a * 3 + 1] + V.p[e.b * 3 + 1]) / 2, (V.p[e.a * 3 + 2] + V.p[e.b * 3 + 2]) / 2, i); R.push3(b, a, c); G.push(g); R.push3(b, c, d); G.push(g); if (breath(S.length * 4 + 40)) yield; }
    return [R, G];
  }
  const m = [0, 0, 0], skinOnly = [null, null], wide = 3 * U;
  for (let i = 0; i < S.length; i++) {
    const s = S[i], kind = s[1] > split && o.stuff2 ? o.stuff2 : o.stuff, B = BREAKS[kind] || BREAKS.stone, sheet = !!B.sheet; let T = body, G = skin;
    if (sheet && body.n) { if (!skinOnly[0]) { const a = skinOnly[0] = new List(body.n), b = skinOnly[1] = new List(skin.n); for (let t = 0; t < body.n; t += 3) if (skin.a[t / 3] < 0) { a.push3(body.a[t], body.a[t + 1], body.a[t + 2]); b.push(-1); } } [T, G] = skinOnly; }
    const others = S.map((q, j) => [j, (q[0] - s[0]) ** 2 + (q[1] - s[1]) ** 2 * M[1] + (q[2] - s[2]) ** 2]).filter(q => q[0] !== i).sort((a, b) => a[1] - b[1]);
    if (T.n) for (const [j] of others) {
      const q = S[j], n0 = q[0] - s[0], n1 = (q[1] - s[1]) * M[1], n2 = q[2] - s[2], l = Math.hypot(n0, n1, n2) || 1, a = n0 / l, b = n1 / l, c = n2 / l, d = (q[0] ** 2 - s[0] ** 2 + (q[1] ** 2 - s[1] ** 2) * M[1] + q[2] ** 2 - s[2] ** 2) / 2 / l, way = i < j ? 1 : -1, e = Math.min(i, j), f = Math.max(i, j);
      // (a break strays only near it: far off it does not matter)
      [T, G] = clip(T, G, (x, y, z) => { const h = x * a + y * b + z * c - d; return h > rough * 1.4 || h < -rough * 1.4 ? h : h - way * stray(x, y, z, e, f); }, [a, b, c], j, 1, sheet);
      if (breath(T.n * 3 + 400)) yield; if (!T.n) break;
    }
    if (T.n && sheet) [T, G] = yield* panel(T, B.thick * U, i);
    else if (T.n) { // on the ground: closed from below
      const y0 = lo[1] + 0.25 * U; [T, G] = clip(T, G, (x, y) => y0 - y, [0, -1, 0], 8000, 0.7);
      // its back: a slab no thicker than what it is made of. (Not where its faces look every way: the drum of a tower stays solid)
      let A = 0, x = 0, y = 0, z = 0; for (let t = 0; t < T.n; t += 3) if (G.a[t / 3] < 0) { const r = areaOf(T.a[t], T.a[t + 1], T.a[t + 2], m); A += r; x += m[0] * r; y += m[1] * r; z += m[2] * r; }
      const l = Math.hypot(x, y, z);
      if (A > 0 && l / A > 0.35) {
        x /= l; y /= l; z /= l; const deep = []; for (let t = 0; t < T.n; t += 3) if (G.a[t / 3] < 0) for (let k = 0; k < 3; k++) { const v = T.a[t + k]; deep.push(V.p[v * 3] * x + V.p[v * 3 + 1] * y + V.p[v * 3 + 2] * z); }
        deep.sort((a, b) => a - b); const d = deep[Math.floor(deep.length * 0.06)] - B.thick * U * (0.8 + 0.5 * rnd());
        [T, G] = clip(T, G, (a, b, c) => d - (a * x + b * y + c * z), [-x, -y, -z], 9000, 0.62);
      }
      if (T.n && kind !== 'crystal') [T, G] = yield* crust(V, T, G, 3.1 * Math.min(U, 1.0), 1.05 * Math.min(U, 1.0), seed + i * 977, breath, () => nw++, core && o.white ? BREAK * (o.cast ? 2.5 : 1.5) : 0);
    }
    pieces.push({ T, G, s, i, join: sheet ? wide / (B.thick * U) : 1 }); if (breath(T.n * 3 + 2000)) yield;
  }
  // ---- small parts go with the piece whose seed is nearest; of props, those that touch are one
  const add = (p, l) => { for (let i = 0; i < l.n; i += 3) { p.T.push3(l.a[i], l.a[i + 1], l.a[i + 2]); p.G.push(-1); } };
  if (whole) for (const g of o.one ? [small] : heaps(small, 0.3 * U)) { const p = { T: new List(256), G: new List(96), i: -1 }; for (const q of g) add(p, q.l); pieces.push(p); if (breath(p.T.n)) yield; }
  else for (const q of small) { let b = 0, bd = 1e18; for (let i = 0; i < pieces.length; i++) { const s = pieces[i].s, d = (q.c[0] - s[0]) ** 2 + (q.c[1] - s[1]) ** 2 * M[1] + (q.c[2] - s[2]) ** 2; if (d < bd) { bd = d; b = i; } } if (pieces[b].T === body) { pieces[b].T = new List(256); pieces[b].G = new List(96); } add(pieces[b], q.l); if (breath(q.l.n + 60)) yield; }
  // the floor under it all, in a few slabs that stay where they are; and what stood loose on it, each thing whole
  if (floor.length) {
    const T0 = new List(256), G0 = new List(96), P = []; for (const q of floor) for (let i = 0; i < q.l.n; i += 3) { T0.push3(q.l.a[i], q.l.a[i + 1], q.l.a[i + 2]); G0.push(-1); }
    const n = Math.max(2, Math.min(4, Math.round(floor.reduce((s, q) => Math.max(s, (q.hi[0] - q.lo[0]) * (q.hi[2] - q.lo[2])), 0) / (420 * U * U)))), x0 = Math.min(...floor.map(q => q.lo[0])), x1 = Math.max(...floor.map(q => q.hi[0])), z0 = Math.min(...floor.map(q => q.lo[2])), z1 = Math.max(...floor.map(q => q.hi[2])), a0 = rnd() * 6.283;
    for (let i = 0; i < n; i++) { const a = a0 + (i + (rnd() - 0.5) * 0.5) / n * 6.283, r = 0.27 + rnd() * 0.12; P.push([(x0 + x1) / 2 + Math.cos(a) * (x1 - x0) * r, (z0 + z1) / 2 + Math.sin(a) * (z1 - z0) * r]); }
    for (let i = 0; i < n; i++) {
      let T = T0, G = G0; for (let j = 0; j < n && T.n; j++) if (j !== i) { const a = P[j][0] - P[i][0], c = P[j][1] - P[i][1], l = Math.hypot(a, c) || 1, d = (P[j][0] ** 2 - P[i][0] ** 2 + P[j][1] ** 2 - P[i][1] ** 2) / 2 / l, way = i < j ? 1 : -1, e = Math.min(i, j) + 40, f = Math.max(i, j) + 40; [T, G] = clip(T, G, (x, y, z) => (x * a + z * c) / l - d - way * jumble(Math.floor((x * c - z * a) / l / (3 * U)), e, f) * rough, [a / l, 0, c / l], 5000 + j, 1); if (breath(T.n * 3 + 400)) yield; }
      pieces.push({ T, G, i: 5000 + i, floor: true });
    }
  }
  for (const g of loose) { const p = { T: new List(256), G: new List(96), i: -1, loose: true }; for (const q of g) add(p, q.l); pieces.push(p); if (breath(p.T.n)) yield; }
  for (const g of guns.values()) { const p = { T: g.l, G: new List(g.l.n / 3 + 1), i: -1, gun: g.at }; p.G.a.fill(-1); p.G.n = g.l.n / 3; pieces.push(p); }
  // ---- crumbs go; a piece in two halves that do not touch becomes two, as long as there is room for more
  let keep = []; const more = pieces.filter(p => p.T.n && (p.floor || p.loose)).length, most = Math.min(30, (o.most || 30) + more), shown = p => { let a = 0; for (let t = 0; t < p.T.n; t += 3) if (p.G.a[t / 3] < 0) a += areaOf(p.T.a[t], p.T.a[t + 1], p.T.a[t + 2]); return a; };
  for (const p of pieces) { if (!p.T.n) continue; p.area = shown(p); if (p.area < diag * diag * 0.0014 && !p.gun && !p.loose && !whole) continue; keep.push(p); if (breath(p.T.n)) yield; }
  if (!whole) for (const p of keep.slice().sort((a, b) => b.area - a.area)) { if (keep.length >= most) break; if (p.gun || p.floor || p.loose) continue; const l = halves(V, p, areaOf, small.length > 0 ? 0.8 * U : 0); for (const q of l) { if (keep.length >= most) break; if (q.area < Math.max(p.area * 0.14, diag * diag * 0.003)) continue; keep.push(q); p.T = q.rest.T; p.G = q.rest.G; p.area -= q.area; } if (breath(p.T.n * 4)) yield; }
  if (whole && keep.length > most) { keep.sort((a, b) => b.area - a.area); keep.length = most; }
  // still too few (a low wall, a row of iron crosses): the largest are broken across, until there are enough. So is a prop that reaches
  // round the building (a stockade): in one piece it could not fall
  const spanOf = p => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < p.T.n; i++) for (let k = 0; k < 3; k++) { const x = V.p[p.T.a[i] * 3 + k]; if (x < b[k]) b[k] = x; if (x > b[k + 3]) b[k + 3] = x; } return b; }, broad = p => { const b = spanOf(p); return Math.max(b[3] - b[0], b[5] - b[2]); };
  for (let t = 0, fast = new Set(); keep.length < (whole ? (o.wide ? most : 0) : (o.least || 0) + (o.least ? more : 0)) && t < 40; t++) {
    let p = null; for (const q of keep) if (!q.gun && !q.floor && !q.loose && !fast.has(q) && (!p || q.area > p.area)) p = q; if (!p) break; if (whole && broad(p) < o.wide) { fast.add(p); continue; }
    const b = spanOf(p), l = [b[3] - b[0], (b[4] - b[1]) * (whole ? 0.4 : 0.8), b[5] - b[2]], k = l.indexOf(Math.max(...l)), m0 = (b[k] + b[k + 3]) / 2 + (rnd() - 0.5) * 0.2 * l[k], id = S.length + t, n = [0, 0, 0], at = (x, y, z) => [x, y, z][k] - m0 + jumble(Math.floor((k ? x : z) / U), Math.floor((k === 1 ? z : y) / U), seed + t) * rough * 0.6; n[k] = 1;
    const [A, GA] = clip(p.T, p.G, at, n, id, 1), [B, GB] = clip(p.T, p.G, (x, y, z) => -at(x, y, z), n.map(v => -v), p.i < 0 ? 9000 : p.i, 1); yield;
    if (!A.n || !B.n) { fast.add(p); continue; } const q = { ...p, T: B, G: GB, i: id }; p.T = A; p.G = GA; p.area = shown(p); q.area = shown(q); keep.push(q);
  }
  // ---- each piece's triangles together, with only the vertices they use
  const seen = new Int32Array(V.n).fill(-1), order = new List(V.n), ix = new List(4096), R = { pieces: [], diag, lo, hi, base }, name = new Map(); keep.forEach((p, i) => { if (p.i >= 0 && !name.has(p.i)) name.set(p.i, i); });
  for (const p of keep) {
    const v0 = order.n, i0 = ix.n, joins = new Map(), box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = 0; i < p.T.n; i++) { const v = p.T.a[i]; if (seen[v] < v0) { seen[v] = order.n; order.push(v); for (let k = 0; k < 3; k++) { const x = V.p[v * 3 + k]; if (x < box[k]) box[k] = x; if (x > box[k + 3]) box[k + 3] = x; } } ix.push(seen[v]); }
    for (let t = 0; t < p.T.n; t += 3) { const j = name.get(p.G.a[t / 3]); if (j === undefined) continue; const a = areaOf(p.T.a[t], p.T.a[t + 1], p.T.a[t + 2]) * (p.join || 1); let q = joins.get(j); if (!q) joins.set(j, q = { area: 0, x: 0, y: 0, z: 0 }); q.area += a; for (let k = 0; k < 3; k++) { const v = p.T.a[t + k] * 3; q.x += V.p[v] * a / 3; q.y += V.p[v + 1] * a / 3; q.z += V.p[v + 2] * a / 3; } }
    for (const q of joins.values()) if (q.area) { q.x /= q.area; q.y /= q.area; q.z /= q.area; }
    R.pieces.push({ v0, v1: order.n, i0, i1: ix.n, box, area: p.area, gun: p.gun || null, prop: whole, floor: !!p.floor, loose: !!p.loose, joins }); if (breath(p.T.n * 2)) yield;
  }
  const tv = order.n; R.pos = new Float32Array(tv * 3); R.nor = src.nor ? new Float32Array(tv * 3) : null; R.uv = uv ? new Float32Array(tv * 2) : null; R.vcol = new Float32Array(tv * 4); R.index = tv > 65535 ? new Uint32Array(ix.n) : new Uint16Array(ix.n); R.index.set(ix.a.subarray(0, ix.n));
  for (let i = 0; i < tv; i++) { const v = order.a[i]; for (let k = 0; k < 3; k++) { R.pos[i * 3 + k] = V.p[v * 3 + k]; if (R.nor) R.nor[i * 3 + k] = V.o[v * 3 + k]; } if (uv) { R.uv[i * 2] = V.t[v * 2]; R.uv[i * 2 + 1] = V.t[v * 2 + 1]; } for (let k = 0; k < 4; k++) R.vcol[i * 4 + k] = V.c[v * 4 + k]; if (breath(4)) yield; }
  for (const p of R.pieces) { p.pts = corners(R.pos, p.v0, p.v1); yield; }
  return R;
}

// up to 16 of a piece's vertices that stand out the furthest: its corners, for the physics (phys.js hullOf)
const WAYS = []; for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) if (x || y || z) { const l = Math.hypot(x, y, z); WAYS.push([x / l + 0.013 * y, y / l + 0.011 * z, z / l - 0.012 * x]); }
export function corners(P, v0, v1, most = 16) {
  const got = new Set(); for (const [x, y, z] of WAYS) { let b = v0, bd = -1e18; for (let v = v0; v < v1; v++) { const d = P[v * 3] * x + P[v * 3 + 1] * y + P[v * 3 + 2] * z; if (d > bd) { bd = d; b = v; } } got.add(b); }
  const l = [...got].map(v => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
  while (l.length > most) { let bi = 0, bd = 1e18; for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) { const d = (l[i][0] - l[j][0]) ** 2 + (l[i][1] - l[j][1]) ** 2 + (l[i][2] - l[j][2]) ** 2; if (d < bd) { bd = d; bi = i; } } l.splice(bi, 1); } // (of the two nearest each other, one goes)
  return Float32Array.from(l.flat());
}

// ---------------------------------------------------------------- the faces one can see from outside
// a coarse grid of the model, flooded from outside. An opening narrower than about three cells keeps the flood out: a hall seen
// through its gate counts as hollow, the space between the posts of a watchtower does not
function* outside(V, T, all, lo, hi, diag, breath, areaOf) {
  const h = diag / 46, pad = 5, D = [0, 1, 2].map(k => Math.ceil((hi[k] - lo[k]) / h) + pad * 2), sx = D[1] * D[2], sy = D[2], N = D[0] * sx, solid = new Uint8Array(N), at = (x, y, z) => { const i = Math.floor((x - lo[0]) / h) + pad, j = Math.floor((y - lo[1]) / h) + pad, k = Math.floor((z - lo[2]) / h) + pad; return i < 0 || j < 0 || k < 0 || i >= D[0] || j >= D[1] || k >= D[2] ? -1 : i * sx + j * sy + k; };
  for (let t = 0; t < all.n; t += 3) { // (the whole model, its small parts too)
    const a = all.a[t] * 3, b = all.a[t + 1] * 3, c = all.a[t + 2] * 3, p = V.p, e = Math.max(Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]), Math.hypot(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]), Math.hypot(p[c] - p[b], p[c + 1] - p[b + 1], p[c + 2] - p[b + 2])), n = Math.min(60, Math.ceil(e / (h * 0.6)));
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) { const f = i / n, g = j / n, q = at(p[a] + (p[b] - p[a]) * f + (p[c] - p[a]) * g, p[a + 1] + (p[b + 1] - p[a + 1]) * f + (p[c + 1] - p[a + 1]) * g, p[a + 2] + (p[b + 2] - p[a + 2]) * f + (p[c + 2] - p[a + 2]) * g); if (q >= 0) solid[q] = 1; }
    if (breath(n * n + 8)) yield;
  }
  for (let i = 0; i < D[0]; i++) for (let j = 0; j < pad; j++) solid.fill(1, i * sx + j * sy, i * sx + j * sy + D[2]); // (the ground)
  const fat = solid.slice(); for (const s of [sx, sy, 1]) { const was = fat.slice(); for (let i = s; i < N - s; i++) if (was[i - s] || was[i + s]) fat[i] = 1; if (breath(N / 2)) yield; }
  const out = new Uint8Array(N), Q = new Int32Array(N); let n = 0; const near = (i, f) => { const x = Math.floor(i / sx), r = i - x * sx, y = Math.floor(r / sy), z = r - y * sy; if (x > 0) f(i - sx); if (x < D[0] - 1) f(i + sx); if (y > 0) f(i - sy); if (y < D[1] - 1) f(i + sy); if (z > 0) f(i - 1); if (z < D[2] - 1) f(i + 1); };
  const from = (D[1] - 1) * sy; out[from] = 1; Q[n++] = from; for (let i = 0; i < n; i++) { near(Q[i], q => { if (!out[q] && !fat[q]) { out[q] = 1; Q[n++] = q; } }); if (breath(6)) yield; }
  for (let r = 0, a = 0; r < 3; r++) { const b = n; for (let i = a; i < b; i++) { near(Q[i], q => { if (!out[q] && !solid[q]) { out[q] = 1; Q[n++] = q; } }); if (breath(6)) yield; } a = b; }
  const nt = T.n / 3, see = new Uint8Array(nt), m = [0, 0, 0];
  for (let t = 0; t < T.n; t += 3) {
    const a = T.a[t], b = T.a[t + 1], c = T.a[t + 2], p = V.p; areaOf(a, b, c, m);
    for (const [f, g, e] of [[1 / 3, 1 / 3, 1 / 3], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]]) { const x = p[a * 3] * f + p[b * 3] * g + p[c * 3] * e, y = p[a * 3 + 1] * f + p[b * 3 + 1] * g + p[c * 3 + 1] * e, z = p[a * 3 + 2] * f + p[b * 3 + 2] * g + p[c * 3 + 2] * e; for (const d of [0.75 * h, 1.7 * h]) { const q = at(x + m[0] * d, y + m[1] * d, z + m[2] * d); if (q < 0 || out[q]) { see[t / 3] = 1; break; } } if (see[t / 3]) break; }
    if (breath(12)) yield;
  }
  // (a hidden face among seen ones counts as seen: the edge of what stays is to be smooth)
  const side = new Map(), by = new Int32Array(nt * 3).fill(-1); for (let t = 0; t < T.n; t += 3) for (let k = 0; k < 3; k++) { const a = V.w[T.a[t + k]], b = V.w[T.a[t + (k + 1) % 3]], q = side.get(b * STAMP + a); if (q !== undefined) { by[t + k] = q / 3 | 0; by[q] = t / 3; } else side.set(a * STAMP + b, t + k); if (breath(3)) yield; }
  for (let r = 0; r < 3; r++) for (let t = 0; t < nt; t++) if (!see[t] && (by[t * 3] < 0 || see[by[t * 3]]) + (by[t * 3 + 1] < 0 || see[by[t * 3 + 1]]) + (by[t * 3 + 2] < 0 || see[by[t * 3 + 2]]) > 1) see[t] = 1;
  const R = new List(T.n); for (let t = 0; t < nt; t++) if (see[t]) R.push3(T.a[t * 3], T.a[t * 3 + 1], T.a[t * 3 + 2]); return R;
}
// every hole in the surface T (tags G) gets a face across it, like a soap film: the smallest that fits
function* mend(V, T, G, dark, breath) {
  const open = new Map(), pt = new Map(), next = new Map(), all = T.n;
  for (let i = 0; i < all; i += 3) for (let k = 0; k < 3; k++) { const a = T.a[i + k], b = T.a[i + (k + 1) % 3], wa = V.w[a], wb = V.w[b], back = wb * STAMP + wa, n = open.get(back); if (n) { if (n === 1) open.delete(back); else open.set(back, n - 1); } else { const f = wa * STAMP + wb; open.set(f, (open.get(f) || 0) + 1); } pt.set(wa, a); pt.set(wb, b); if (breath(2)) yield; }
  for (const [k, n] of open) for (let i = 0; i < n; i++) { const wa = Math.floor(k / STAMP), wb = k % STAMP, l = next.get(wb); if (l) l.push(wa); else next.set(wb, [wa]); }
  for (const s of [...next.keys()]) for (;;) {
    const l2 = next.get(s); if (!l2 || !l2.length) break;
    // round it, and at every spot it comes by twice a loop of its own is taken off
    const path = [], on = new Map(), rings = []; let w = s; for (let g = 0; g < 20000; g++) { if (on.has(w)) { const i = on.get(w), r = path.splice(i); for (const q of r) on.delete(q); rings.push(r); } on.set(w, path.length); path.push(w); const q = next.get(w); if (!q || !q.length) break; w = q.pop(); }
    for (const r of rings) {
      const n = r.length; if (n < 3 || n > 170) continue; const P = new Float64Array(n * 3), nrm = [0, 0, 0]; r.forEach((w, i) => { const v = pt.get(w) * 3; for (let k = 0; k < 3; k++) P[i * 3 + k] = V.p[v + k]; });
      for (let i = 0, j = n - 1; i < n; j = i++) { const a = j * 3, b = i * 3; nrm[0] += (P[a + 1] - P[b + 1]) * (P[a + 2] + P[b + 2]); nrm[1] += (P[a + 2] - P[b + 2]) * (P[a] + P[b]); nrm[2] += (P[a] - P[b]) * (P[a + 1] + P[b + 1]); } const l = Math.hypot(...nrm) || 1; for (let k = 0; k < 3; k++) nrm[k] /= l;
      const f = yield* film(P, n, breath); if (!f.length) continue; const v0 = pt.get(r[0]), own = r.map((w, i) => { const v = V.room(); for (let k = 0; k < 3; k++) V.p[v * 3 + k] = P[i * 3 + k]; dark(v, v0, nrm, 0.62); V.w[v] = w; return v; });
      for (let i = 0; i < f.length; i += 3) { T.push3(own[f[i]], own[f[i + 1]], own[f[i + 2]]); G.push(9000); } if (breath(n * 8)) yield;
    }
  }
}
// the smallest surface over a ring of n points, as triangles
function* film(P, n, breath) {
  if (n === 3) return [0, 1, 2]; const C = new Float64Array(n * n), K = new Int16Array(n * n), out = [];
  const area = (a, b, c) => { const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; return Math.sqrt(x * x + y * y + z * z); };
  for (let d = 2; d < n; d++) { for (let i = 0; i + d < n; i++) { const j = i + d; let best = 1e18, bk = i + 1; for (let k = i + 1; k < j; k++) { const c = C[i * n + k] + C[k * n + j]; if (c >= best) continue; const e = c + area(i, k, j); if (e < best) { best = e; bk = k; } } C[i * n + j] = best; K[i * n + j] = bk; } if (breath(n * d * 0.7)) yield; }
  const todo = [[0, n - 1]]; while (todo.length) { const [i, j] = todo.pop(); if (j - i < 2) continue; const k = K[i * n + j]; if (area(i, k, j) > 1e-5) out.push(i, k, j); todo.push([i, k], [k, j]); }
  return out;
}
// Stone does not break flat. A break fresh from the cut is, and its triangles run from rim to rim: here it gets corners of its own, `gap` apart
// and pushed in or out up to `deep`, and the triangles between them are turned (edge by edge, to Delaunay) until they are as even as can be.
// off: where its uv begins (BREAK); 0 for a model without a page: its stones are made of corners
function* crust(V, T, G, gap, deep, seed, breath, spot, off) {
  const R = new List(T.n * 1.4), Q = new List(G.n * 1.4), by = new Map(), N = new Map();
  for (let t = 0; t < T.n; t += 3) { const g = G.a[t / 3]; if (g < 0 || g === 8000) { R.push3(T.a[t], T.a[t + 1], T.a[t + 2]); Q.push(g); if (g > 0 && off) for (let k = 0; k < 3; k++) { const v = T.a[t + k]; V.t[v * 2] = off + V.p[v * 3]; V.t[v * 2 + 1] = V.p[v * 3 + 2]; } continue; } let l = by.get(g); if (!l) by.set(g, l = []); l.push(T.a[t], T.a[t + 1], T.a[t + 2]); }
  for (const [g, A] of by) {
    const n = [0, 0, 0], P = V.p; let n3 = A.length / 3; for (let t = 0; t < n3; t++) { const a = A[t * 3] * 3, b = A[t * 3 + 1] * 3, c = A[t * 3 + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]; n[0] += uy * vz - uz * vy; n[1] += uz * vx - ux * vz; n[2] += ux * vy - uy * vx; }
    const l = Math.hypot(...n); if (!(l > gap * gap * 0.3)) { for (let t = 0; t < n3; t++) { R.push3(A[t * 3], A[t * 3 + 1], A[t * 3 + 2]); Q.push(g); } continue; } for (let k = 0; k < 3; k++) n[k] /= l;
    const u = Math.abs(n[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0], d = u[0] * n[0] + u[1] * n[1]; for (let k = 0; k < 3; k++) u[k] -= n[k] * d; const ul = Math.hypot(...u); for (let k = 0; k < 3; k++) u[k] /= ul; const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    // flat on its plane: X, Y; H: how far off it
    const at = new Map(), id = [], X = [], Y = [], H = []; for (let i = 0; i < A.length; i++) { let q = at.get(A[i]); if (q === undefined) { const v = A[i] * 3; at.set(A[i], q = id.length); id.push(A[i]); X.push(P[v] * u[0] + P[v + 1] * u[1] + P[v + 2] * u[2]); Y.push(P[v] * w[0] + P[v + 1] * w[1] + P[v + 2] * w[2]); H.push(P[v] * n[0] + P[v + 1] * n[1] + P[v + 2] * n[2]); } A[i] = q; }
    const E = new Map(), K = id.length < 3000 ? 4096 : 1 << 17, set = (t, a, b, c) => { A[t * 3] = a; A[t * 3 + 1] = b; A[t * 3 + 2] = c; E.set(a * K + b, t); E.set(b * K + c, t); E.set(c * K + a, t); }, side = (a, b, c) => (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]); for (let t = 0; t < n3; t++) set(t, A[t * 3], A[t * 3 + 1], A[t * 3 + 2]);
    // side k of triangle t, if the corner beyond it lies within the circle round t: the other way across. -> the triangle beyond, or -1
    const turn = (t, k) => {
      const a = A[t * 3 + k], b = A[t * 3 + (k + 1) % 3], p = A[t * 3 + (k + 2) % 3], s = E.get(b * K + a); if (s === undefined || s === t) return -1; const j = A[s * 3] === b ? 0 : A[s * 3 + 1] === b ? 1 : 2, d = A[s * 3 + (j + 2) % 3]; if (A[s * 3 + j] !== b || A[s * 3 + (j + 1) % 3] !== a || d === p) return -1;
      const ax = X[a] - X[d], ay = Y[a] - Y[d], bx = X[b] - X[d], by2 = Y[b] - Y[d], px = X[p] - X[d], py = Y[p] - Y[d], aa = ax * ax + ay * ay, bb = bx * bx + by2 * by2, pp = px * px + py * py;
      if (!(ax * (by2 * pp - bb * py) - ay * (bx * pp - bb * px) + aa * (bx * py - by2 * px) > 1e-7) || !(side(a, d, p) > 1e-7) || !(side(d, b, p) > 1e-7)) return -1;
      E.delete(a * K + b); E.delete(b * K + a); set(t, a, d, p); set(s, d, b, p); return s; };
    for (let r = 0, some = true; r < 4 && some; r++) { some = false; for (let t = 0; t < n3; t++) for (let k = 0; k < 3; k++) if (turn(t, k) >= 0) some = true; if (breath(n3 * 6)) yield; }
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < X.length; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); y0 = Math.min(y0, Y[i]); y1 = Math.max(y1, Y[i]); } const rim = X.length;
    for (let j = 0; j * gap * 0.87 < y1 - y0; j++) for (let i = 0; i * gap < x1 - x0; i++) {
      const x = x0 + (i + (j & 1) * 0.5 + 0.25 + jumble(i, j, seed) * 0.28) * gap, y = y0 + (j * 0.87 + 0.35 + jumble(j, i, seed + g) * 0.25) * gap; let near = false; for (let q = 0; q < rim && !near; q++) near = (X[q] - x) ** 2 + (Y[q] - y) ** 2 < gap * gap * 0.16; if (near) continue;
      const p = X.length; X.push(x); Y.push(y); let t = 0; for (; t < n3; t++) if (side(A[t * 3], A[t * 3 + 1], p) > 1e-6 && side(A[t * 3 + 1], A[t * 3 + 2], p) > 1e-6 && side(A[t * 3 + 2], A[t * 3], p) > 1e-6) break; if (breath(rim + t)) yield;
      if (t === n3) { X.pop(); Y.pop(); continue; } const a = A[t * 3], b = A[t * 3 + 1], c = A[t * 3 + 2], s = side(a, b, c), fa = side(b, c, p) / s, fb = side(c, a, p) / s, fc = 1 - fa - fb, h = jumble(i * 3 + 1, j * 5 + 2, seed + g * 7), v = V.room(), z = H[a] * fa + H[b] * fb + H[c] * fc + h * deep, k2 = 1 + (off ? 0.34 : 0.5) * h + (off ? 0.08 : 0.16) * jumble(j, i * 7, seed + 3);
      H.push(z); id.push(v); for (let k = 0; k < 3; k++) { V.p[v * 3 + k] = u[k] * x + w[k] * y + n[k] * z; V.o[v * 3 + k] = n[k]; V.c[v * 4 + k] = (V.c[id[a] * 4 + k] * fa + V.c[id[b] * 4 + k] * fb + V.c[id[c] * 4 + k] * fc) * k2; } V.c[v * 4 + 3] = V.c[id[a] * 4 + 3]; V.t[v * 2] = V.t[id[a] * 2]; V.t[v * 2 + 1] = V.t[id[a] * 2 + 1]; V.w[v] = spot();
      set(t, a, b, p); set(n3++, b, c, p); set(n3++, c, a, p); const todo = [t, n3 - 1, n3 - 2]; for (let q = 0; todo.length && q < 200; q++) { const f = todo.pop(), k = A[f * 3] === p ? 1 : A[f * 3 + 1] === p ? 2 : 0, o = turn(f, k); if (o >= 0) todo.push(f, o); }
    }
    if (off) { // (rig.js draws its stones: the corners say where on the break they are, and the light runs smoothly over its bumps)
      const D = new Float64Array(id.length * 3); for (let t = 0; t < n3; t++) { const i = A[t * 3], j = A[t * 3 + 1], k = A[t * 3 + 2], s = side(i, j, k), a = X[j] - X[i], b = Y[j] - Y[i], c = X[k] - X[i], d = Y[k] - Y[i], e = H[j] - H[i], f = H[k] - H[i], x = b * f - e * d, y = e * c - a * f; for (const q of [i, j, k]) { D[q * 3] += x; D[q * 3 + 1] += y; D[q * 3 + 2] += s; } R.push3(id[i], id[j], id[k]); Q.push(g); }
      for (let i = 0; i < id.length; i++) { const v = id[i], x = D[i * 3], y = D[i * 3 + 1], z = Math.max(1e-6, D[i * 3 + 2]), m = Math.hypot(x, y, z); for (let k = 0; k < 3; k++) V.o[v * 3 + k] = (u[k] * x + w[k] * y + n[k] * z) / m; V.t[v * 2] = off + X[i]; V.t[v * 2 + 1] = Y[i]; }
      if (breath(n3 * 8)) yield; continue;
    }
    // the stones it is built of: each triangle belongs to one, by where it lies (in courses, as a wall is laid). A stone has corners of its own, its own shade and
    // looks its own way, so the break reads as masonry and not as clay
    const own = new Map();
    for (let t = 0; t < n3; t++) {
      const i = A[t * 3], j = A[t * 3 + 1], k = A[t * 3 + 2], row = Math.floor((X[i] + X[j] + X[k]) / 3 / (gap * 0.95)), col = Math.floor((Y[i] + Y[j] + Y[k]) / 3 / (gap * 1.5) + (row & 1) * 0.5 + jumble(row, g, seed) * 0.2), st = row * 8192 + col, shade = 1 + 0.32 * jumble(row, col, seed + g * 3), tu = 0.38 * jumble(col, row, seed + 5), tw = 0.38 * jumble(row * 3, col * 5, seed + 9);
      const [a, b, c] = [i, j, k].map(q => { const key = st * K + q; let v = own.get(key); if (v !== undefined) return v; const f = id[q]; own.set(key, v = V.room()); for (let e = 0; e < 3; e++) { V.p[v * 3 + e] = V.p[f * 3 + e]; V.o[v * 3 + e] = u[e] * tu + w[e] * tw; V.c[v * 4 + e] = V.c[f * 4 + e] * shade; } V.c[v * 4 + 3] = V.c[f * 4 + 3]; V.t[v * 2] = V.t[f * 2]; V.t[v * 2 + 1] = V.t[f * 2 + 1]; V.w[v] = V.w[f]; return v; });
      const P = V.p, ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; R.push3(a, b, c); Q.push(g);
      const e = N.get(st + g * 1e8); if (e) { e[0] += x; e[1] += y; e[2] += z; e.push(a, b, c); } else N.set(st + g * 1e8, [x, y, z, a, b, c]); if (breath(20)) yield;
    }
  }
  const done = new Set(); for (const q of N.values()) { const l = Math.hypot(q[0], q[1], q[2]) || 1; for (let i = 3; i < q.length; i++) { const v = q[i]; if (done.has(v)) continue; done.add(v); const x = q[0] / l + V.o[v * 3], y = q[1] / l + V.o[v * 3 + 1], z = q[2] / l + V.o[v * 3 + 2], m = Math.hypot(x, y, z) || 1; V.o[v * 3] = x / m; V.o[v * 3 + 1] = y / m; V.o[v * 3 + 2] = z / m; } }
  return [R, Q];
}
// triangle a b c with its sides halved at x (a-b), y (b-c), z (c-a), or -1; how many there are more now
function halve(R, a, b, c, x, y, z) {
  const n = (x >= 0) + (y >= 0) + (z >= 0); if (!n) { R.push3(a, b, c); return 0; }
  if (n === 3) { R.push3(a, x, z); R.push3(x, b, y); R.push3(z, y, c); R.push3(x, y, z); return 3; }
  const [A, B, C, X, Y] = x >= 0 ? (y >= 0 || z < 0 ? [a, b, c, x, y] : [c, a, b, z, x]) : y >= 0 ? [b, c, a, y, z] : [c, a, b, z, -1]; // (X halves A-B; Y, if there is one, B-C)
  if (n === 1) { R.push3(A, X, C); R.push3(X, B, C); } else { R.push3(X, B, Y); R.push3(A, X, Y); R.push3(A, Y, C); } return n;
}
// edges longer than `most` are halved until none is, on both sides of a seam alike
function* halved(V, T, G, most, breath, spot) {
  for (let round = 0; round < 4; round++) {
    const mid = new Map(), midW = new Map(); let some = false;
    const cut = (a, b) => { if (!((V.p[a * 3] - V.p[b * 3]) ** 2 + (V.p[a * 3 + 1] - V.p[b * 3 + 1]) ** 2 + (V.p[a * 3 + 2] - V.p[b * 3 + 2]) ** 2 > most * most)) return -1; const key = a < b ? a * STAMP + b : b * STAMP + a; let v = mid.get(key); if (v !== undefined) return v; const wa = V.w[a], wb = V.w[b], kw = wa < wb ? wa * STAMP + wb : wb * STAMP + wa; let w = midW.get(kw); if (w === undefined) midW.set(kw, w = spot()); v = V.between(Math.min(a, b), Math.max(a, b), 0.5, w); mid.set(key, v); some = true; return v; };
    const R = new List(T.n), Q = new List(G.n);
    for (let t = 0; t < T.n; t += 3) {
      const a = T.a[t], b = T.a[t + 1], c = T.a[t + 2], n = halve(R, a, b, c, cut(a, b), cut(b, c), cut(c, a)); for (let i = 0; i <= n; i++) Q.push(G.a[t / 3]); if (breath(10)) yield;
    }
    T = R; G = Q; if (!some) break;
  }
  return [T, G];
}
// Some models bring their yard along: a floor under the whole of it, and barrels, crates and racks that stand about on it. The floor is no wall:
// it is taken out of `big`. What stands on it and touches nothing of the building is a thing of its own: out of `small`, at most `n` of them, the
// largest (what is left goes with whatever is nearest, as before). base: how high the floor lies
function yardOf(big, small, lo, hi, U, n) {
  const none = { floor: [], loose: [], base: lo[1] }, wide = [0, 2].map(k => hi[k] - lo[k]), sum = l => l.reduce((s, q) => s + q.area, 0);
  const floor = big.filter(q => { const h = q.hi[1] - lo[1], w = Math.min((q.hi[0] - q.lo[0]) / wide[0], (q.hi[2] - q.lo[2]) / wide[1]); return (w > 0.4 && h < Math.min(5, 2.6 * U)) || (w > 0.7 && h < Math.min(6.5, (hi[1] - lo[1]) * 0.3)); }), walls = big.filter(q => !floor.includes(q)); if (!floor.length || sum(walls) < sum(big) * 0.12 || sum(walls) + sum(small) < sum(floor) * 0.3) return none;
  const base = Math.max(...floor.map(q => q.hi[1])), touch = (a, b, g) => { for (let k = 0; k < 3; k++) if (a.lo[k] > b.hi[k] + g || b.lo[k] > a.hi[k] + g) return false; return true; };
  const loose = heaps(small, 0.3 * U).filter(g => g.some(q => q.lo[1] < base + U) && !g.some(q => walls.some(w => touch(q, w, 0.3 * U)))).map(g => [sum(g), g]).sort((a, b) => b[0] - a[0]).slice(0, n).map(q => q[1]);
  for (const q of floor) big.splice(big.indexOf(q), 1); for (const g of loose) for (const q of g) small.splice(small.indexOf(q), 1); return { floor, loose, base };
}
// props that touch (their boxes, `gap` wider) are one thing: a barrel and the lid on it
function heaps(parts, gap) {
  const par = parts.map((_, i) => i), find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let i = 0; i < parts.length; i++) for (let j = 0; j < i; j++) { const a = parts[i], b = parts[j]; let hit = true; for (let k = 0; k < 3; k++) if (a.lo[k] > b.hi[k] + gap || b.lo[k] > a.hi[k] + gap) { hit = false; break; } if (hit) par[find(i)] = find(j); }
  const g = new Map(); parts.forEach((p, i) => { const r = find(i); if (!g.has(r)) g.set(r, []); g.get(r).push(p); }); return [...g.values()];
}
// the parts of a piece that do not touch the rest of it, the largest first: [{ T, G, area, rest }] (rest: what is left without it)
function halves(V, p, areaOf, gap) {
  const id = new Map(), par = [], find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; }, spot = w => { let i = id.get(w); if (i === undefined) { id.set(w, i = par.length); par.push(i); } return i; };
  for (let t = 0; t < p.T.n; t += 3) { const a = find(spot(V.w[p.T.a[t]])), b = find(spot(V.w[p.T.a[t + 1]])); par[a] = b; const c = find(spot(V.w[p.T.a[t + 2]])); par[find(b)] = c; }
  const g = new Map(); for (let t = 0; t < p.T.n; t += 3) { const r = find(spot(V.w[p.T.a[t]])); let q = g.get(r); if (!q) g.set(r, q = { t: [], area: 0, lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }); q.t.push(t); q.area += p.G.a[t / 3] < 0 ? areaOf(p.T.a[t], p.T.a[t + 1], p.T.a[t + 2]) : 0; for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) { const x = V.p[p.T.a[t + k] * 3 + c]; if (x < q.lo[c]) q.lo[c] = x; if (x > q.hi[c]) q.hi[c] = x; } }
  let l = [...g.values()]; if (l.length < 2) return [];
  if (gap) l = heaps(l, gap).map(h => ({ t: h.flatMap(q => q.t), area: h.reduce((s, q) => s + q.area, 0) })); if (l.length < 2) return [];
  l.sort((a, b) => b.area - a.area); const out = []; let left = new Set(l.flatMap(q => q.t)); const list = ts => { const T = new List(ts.length * 3 + 3), G = new List(ts.length + 1); for (const t of ts) { T.push3(p.T.a[t], p.T.a[t + 1], p.T.a[t + 2]); G.push(p.G.a[t / 3]); } return { T, G }; };
  for (const q of l.slice(1, 4)) { for (const t of q.t) left.delete(t); out.push({ ...list(q.t), area: q.area, i: -1, rest: list([...left]) }); }
  return out;
}
