// Lanefront "next" renderer: a building that is destroyed breaks into 15 to 30 pieces of its own model (GEP 2026-12-26: "Pieces nearest
// the hit go first, the parts they held up fall after, and pieces land on the ground, on each other and against nearby buildings, then
// settle and stay as rubble").
//
//   cut ahead   cut.js cuts every kind of building that stands on the field, a millisecond or two a frame, the damaged ones first: when
//               one falls, its pieces are ready
//   what goes when   plan(): the pieces round the hit are thrown out by it; whatever they carried has nothing under it and follows; a
//               crack runs on through the rest
//   the fall    phys.js: every piece is a body of its own from the moment it is let go. Nothing here moves a piece but that
//   drawing     a ruin is one mesh per material, in the building's own material. The processor moves the corners of the pieces that
//               move; ruins at rest share a few meshes
// Only the view knows of all this: the sim has long taken the building off the field.
import * as THREE from 'three/webgpu';
import { cutModel, hashOf, chance } from './cut.js';
import { hullOf } from './phys.js';

// what a building is made of: its walls and its upper works (above 55% of its height), by race for Ages 1 to 5, and by
// building. A model may say it itself, in its row of the pack (blds.js): stuff, core
const S = 'stone', W = 'wood', M = 'metal', GEM = 'crystal';
const MADE = { hum: [[S, W], [S, W], [S, M], [M, M], [S, S]], orc: [[W, W], [W, W], [W, M], [M, M], [S, M]], elf: [[S, W], [S, W], [S, W], [S, S], [S, S]], dwf: [[S, S], [S, W], [S, M], [S, M], [S, M]] };
const OWN = { barracks: [S, S], castle: [S, S], quarry: [S, S], citadel: [S, S], ravelin: [S, S], bastion: [S, S], bunker: [S, S], fortbunker: [S, S], fortbureau: [S, S], concwall: [S, S], barrier: [S, S], bastionwall: [S, S], rampart: [S, S], motte: [S, W], redoubt: [S, W],
  palisade: [W, W], stakes: [W, W], frise: [W, W], thorns: [W, W], trebuchet: [W, W], cannonbat: [W, M], siegemortar: [S, M], balloongun: [W, M], hospitaltent: [W, W], camp: [W, W], staffcollege: [W, W], warcouncil: [W, W], generalstaff: [W, W], airfield: [W, M], bomberfield: [W, M], raiderdugout: [W, W], trenchden: [W, W], crowperch: [W, W],
  wire: [M, M], hedgehogs: [M, M], atgun: [M, M], howitzer: [S, M], flak: [M, M] };
// the broken stuff inside (linear colours): a fresh break is paler than the weathered face
const CORE = { hum: [0.31, 0.26, 0.2], orc: [0.25, 0.2, 0.15], elf: [0.44, 0.4, 0.33], dwf: [0.27, 0.235, 0.19] }, DARK = [0.27, 0.24, 0.225], WOOD = [0.42, 0.25, 0.115], IRON = [0.2, 0.2, 0.21];
const CAST = new Set(['bunker', 'fortbunker', 'fortbureau', 'concwall', 'barrier']), CONCRETE = [0.25, 0.23, 0.195]; // (poured, not laid: it breaks into rough lumps, not along courses)
export const WALLS = 8; // what still stands is a kind of its own among the bodies (phys.js cat)
// ditches and pits: nothing stands up that could fall
const FLAT = new Set(['moat', 'fosse', 'tankditch', 'trench', 'foxholes', 'mire']);
const DENS = { stone: 1, wood: 0.35, metal: 0.45, crystal: 0.9 }; // (sheet metal round air, not solid iron)
const THROW = { stone: 1, wood: 1.35, metal: 1.25, crystal: 1.1 }; // how readily a push moves it
const MOST = { stone: 42, wood: 56, metal: 56, crystal: 48 }; // but never faster than this, whatever hit it
const FIT = { stone: 0.78, wood: 0.84, metal: 0.88, crystal: 0.8 }; // how large the body of a piece is beside what one sees: a building is half air, its pieces are solid. They sink into each other and the ground a little, and the heap is as low as it would be
const SPIN = { stone: 1.6, wood: 0.5, metal: 0.35, crystal: 1 }; // how soon it stops turning: a stone does not roll on
const REST = 1.5; // slower than this (20 cm a second) a piece counts as lying still
const AWAKE = 700, RUINS = 70; // pieces on the move at most before the next building has to wait its turn, and ruins that stay
const CROWD = 260; // from so many on, each moves in every other picture only, and the heaps settle sooner: a whole base coming down (2v2: with its headquarters)

// ctx: { scene, phys, fx, base(x, z): how high the ground lies there, floor(x, z): where a unit stands there, field(): [x0, z0, x1, z1] all of it, water (its surface), thud(x, z, r): the bulk of one has come down,
// standing(x, z, r, f): f(id, pool, x, z, yaw, scale, height built so far) for every building that stands within r }
export function createBreakup(ctx) {
  const { scene, phys: P, fx } = ctx, ruins = [], waiting = [], jobs = [], cutFor = new Set(), fixed = new Map(), perf = { cut: 0, made: 0 }; let age = 0, swept = 0; // (age: seconds of play)

  // ---------------------------------------------------------------- cutting ahead of time
  const plain = (a, n) => { if (a.isInterleavedBufferAttribute || a.normalized || !(a.array instanceof Float32Array)) { const o = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) o[i * n + k] = a.getComponent(i, k); return o; } return a.array; };
  const small = key => /^(dress|moor):/.test(key), dock = key => /^(quay|pier):/.test(key);
  function* make(pool, o) {
    if (!small(pool.key) && !dock(pool.key)) yield* boxing(pool);
    const g = pool.src, A = g.attributes, used = g.userData.attrs || ['position', 'vcol', 'rig'], has = k => used.includes(k) && A[k], key = pool.key, one = /^moor:|:[*~]/.test(key), seed = hashOf(key);
    const R = yield* cutModel({ pos: plain(A.position, 3), nor: has('normal') ? plain(A.normal, 3) : null, uv: has('uv') ? plain(A.uv, 2) : null, vcol: plain(A.vcol, 4), rig: A.rig ? plain(A.rig, 4) : null, index: g.index && g.index.array, count: A.position.count },
      small(key) ? { n: 0, most: 9, seed, stuff: o.prop, small: false, one, wide: one ? 0 : 18 } : { n: dock(key) ? 5 : o.n, most: dock(key) ? 6 : o.most, least: dock(key) ? 0 : 15, seed, stuff: dock(key) ? (key[0] === 'q' ? S : W) : o.made[0], core: o.core[0], stuff2: dock(key) ? null : o.made[1], core2: o.core[1], split: 0.55, white: has('uv') ? pool.mat.userData.white || null : null, cast: o.cast });
    const kit = { R, pieces: [], attrs: used, used: age }, bs = o.bs;
    // the body of each: the hull of its corners, a little smaller than it looks
    const made = p => small(key) ? o.prop : dock(key) ? (key[0] === 'q' ? S : W) : (p.box[1] + p.box[4]) / 2 > R.lo[1] + (R.hi[1] - R.lo[1]) * 0.55 ? o.made[1] : o.made[0], H = []; for (const p of R.pieces) {
      const mid = [0, 1, 2].map(k => (p.box[k] + p.box[k + 3]) / 2), stuff = made(p), k = FIT[stuff], pts = Array.from(p.pts, (v, i) => (mid[i % 3] + (v - mid[i % 3]) * k) * bs); H.push(hullAt(pts) || hullAt(thicker(pts))); yield;
    }
    yield* apart(H);
    for (const [id, p] of R.pieces.entries()) {
      if (!H[id]) continue; let V = fewer(H[id].v); if (!hullAt(V)) V = hullAt(H[id].v) ? Array.from(H[id].v) : thicker(V); const m = [0, 1, 2].map(k => { let t = 0; for (let i = k; i < V.length; i += 3) t += V[i]; return t * 3 / V.length; }), h = hullOf(V.map((v, i) => v - m[i % 3])); if (!h) continue; // (measured from its own middle: from far off the least gap in the hull would throw its centre of mass out)
      const c = h.com.map((v, k) => v + m[k]), hull = hullOf(V.map((v, i) => v - c[i % 3])); if (!hull) continue; kit.pieces.push({ ...p, id, c: [c[0] / bs, c[1] / bs, c[2] / bs], hull, stuff: made(p), lite: hullOf(fewer(hull.v, 8)) || hull, tip: !p.floor && p.box[1] < R.base + 1.6 ? tipOf(hull) : null }); for (let v = p.v0; v < p.v1; v++) for (let k = 0; k < 3; k++) R.pos[v * 3 + k] -= c[k] / bs; yield;
    }
    const n = R.pos.length / 3; kit.share = {}; for (const k of used) if (k !== 'position' && k !== 'normal') kit.share[k] = k === 'uv' || k === 'vcol' ? new THREE.BufferAttribute(k === 'uv' ? R.uv : R.vcol, A[k].itemSize) : noughts(A[k].itemSize, n);
    // the lamps are out. What is hot, and crystal that shines, goes dark once it lies still (cool)
    for (const p of kit.pieces) for (let i = p.v0 * 4 + 3; i < p.v1 * 4; i += 4) { const f = R.vcol[i], lamp = f % 4 > 1.5; if (lamp && p.stuff !== GEM) R.vcol[i] = f - 2; else if (lamp || f % 32 > 15.5) p.hot = true; }
    kit.index = new THREE.BufferAttribute(R.index, 1); perf.made++; return kit;
  }
  // how fast a piece that stands on the ground must turn to go over its own edge, in twelve directions; null: it lies as flat as it can already
  function tipOf(h) {
    const V = h.v; let lo = 1e9, hi = -1e9, w = 0; for (let i = 0; i < V.length; i += 3) { lo = Math.min(lo, V[i + 1]); hi = Math.max(hi, V[i + 1]); w = Math.max(w, Math.hypot(V[i], V[i + 2])); } if (hi - lo < 9) return null;
    const l = [], r = []; for (let d = 0; d < 12; d++) { const x = Math.cos(d * Math.PI / 6), z = Math.sin(d * Math.PI / 6); let a = 0.5; for (let i = 0; i < V.length; i += 3) if (V[i + 1] < lo + (hi - lo) * 0.2) a = Math.max(a, V[i] * x + V[i + 2] * z); r.push(a); l.push(Math.sqrt(140 * (Math.hypot(a, lo) + lo) / (((hi - lo) ** 2 + a * a * 4) / 12 + a * a + lo * lo))); } // (140: twice the gravity of phys.js)
    return { l, r, up: -lo };
  }
  // the hull of corners that lie anywhere (hullOf measures from the zero point: from far off a small gap would cost it its volume)
  function hullAt(v) { const m = [0, 0, 0], n = v.length / 3; v.forEach((x, i) => { m[i % 3] += x / n; }); const h = hullOf(Array.from(v, (x, i) => x - m[i % 3])); if (!h) return null; for (let i = 0; i < h.v.length; i++) h.v[i] += m[i % 3]; for (let f = 0; f < h.fn.length; f += 4) h.fn[f + 3] += h.fn[f] * m[0] + h.fn[f + 1] * m[1] + h.fn[f + 2] * m[2]; return h; }
  // a sheet as flat as paper has no body: a little thickness
  function thicker(v) { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; v.forEach((x, i) => { lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); }); const l = [0, 1, 2].map(k => hi[k] - lo[k]), t = l.indexOf(Math.min(...l)); return v.concat(v).map((x, i) => i % 3 === t ? x + (i < v.length ? 0.4 : -0.4) : x); }
  // at most 12 corners (its body, not what one sees; 8 in a crowd): of the two nearest each other one goes
  function fewer(v, most = 12) {
    const l = []; for (let i = 0; i < v.length; i += 3) l.push([v[i], v[i + 1], v[i + 2]]); let size = 0; for (const p of l) size = Math.max(size, Math.hypot(p[0] - l[0][0], p[1] - l[0][1], p[2] - l[0][2]));
    while (l.length > 6) { let bi = 0, bd = 1e18; for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) { const d = (l[i][0] - l[j][0]) ** 2 + (l[i][1] - l[j][1]) ** 2 + (l[i][2] - l[j][2]) ** 2; if (d < bd) { bd = d; bi = i; } } if (l.length <= most && bd > (size * 0.05) ** 2) break; l.splice(bi, 1); }
    return l.flat();
  }
  // A piece is not convex and its hull is: the hulls of neighbours reach into each other, and two bodies that start out one inside the other are
  // thrown apart. So each such pair is cut along the plane between them, the deepest first
  function* apart(H) {
    const GAP = 0.06, sat = (a, b) => { // the direction in which they overlap least: [how deep, n (from a to b), where the middle lies]
      let r = [1e9]; for (let k = 0; k < 2; k++) { const p = k ? b : a, q = k ? a : b, s = k ? -1 : 1, F = p.fn, V = q.v; for (let f = 0; f < p.nf * 4; f += 4) { const x = F[f], y = F[f + 1], z = F[f + 2]; let m = 1e9; for (let i = 0; i < V.length; i += 3) { const d = V[i] * x + V[i + 1] * y + V[i + 2] * z; if (d < m) m = d; } const d = F[f + 3] - m; if (d < r[0]) { r = [d, x * s, y * s, z * s, s * (F[f + 3] + m) / 2]; if (d < GAP * 2) return r; } } }
      return r; };
    const cut = (h, x, y, z, m) => { // what is left of a hull on the side where n . p <= m
      const V = h.v, D = i => V[i * 3] * x + V[i * 3 + 1] * y + V[i * 3 + 2] * z - m, l = []; for (let i = 0; i < h.nv; i++) if (D(i) <= 0) l.push(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]);
      for (let f = 0; f < h.nf; f++) for (let k = h.fs[f], e = h.fs[f + 1]; k < e; k++) { const a = h.loop[k], b = h.loop[k + 1 < e ? k + 1 : h.fs[f]], p = D(a), q = D(b); if (a < b && (p < 0) !== (q < 0)) { const t = p / (p - q); for (let c = 0; c < 3; c++) l.push(V[a * 3 + c] + (V[b * 3 + c] - V[a * 3 + c]) * t); } }
      return l.length > 11 ? hullAt(l) : null; };
    const n = H.length, full = H.map(h => h ? h.vol : 0), box = h => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < h.v.length; i++) { b[i % 3] = Math.min(b[i % 3], h.v[i]); b[i % 3 + 3] = Math.max(b[i % 3 + 3], h.v[i]); } return b; }, B = H.map(h => h && box(h)), list = [];
    const look = (i, j) => { const a = B[i], b = B[j]; if (!a || !b || a[0] > b[3] || b[0] > a[3] || a[1] > b[4] || b[1] > a[4] || a[2] > b[5] || b[2] > a[5]) return; const s = sat(H[i], H[j]); if (s[0] > GAP * 2) list.push({ i, j, s }); };
    for (let i = 0; i < n; i++) { for (let j = 0; j < i; j++) look(i, j); yield; }
    for (let t = 0; list.length && t < 400; t++) {
      let k = 0; for (let i = 1; i < list.length; i++) if (list[i].s[0] > list[k].s[0]) k = i; const { i, j, s } = list.splice(k, 1)[0], [, x, y, z, m] = s;
      for (const [q, g] of [[i, 1], [j, -1]]) { const h = cut(H[q], x * g, y * g, z * g, m * g - GAP); if (h && h.vol > full[q] * 0.3) { H[q] = h; B[q] = box(h); } } yield; // (never down to a sliver: rather a little overlap)
      for (const l of list) if (l.i === i || l.i === j || l.j === i || l.j === j) l.s = sat(H[l.i], H[l.j]); for (let q = list.length - 1; q >= 0; q--) if (!(list[q].s[0] > GAP * 2)) list.splice(q, 1);
    }
  }
  // (nothing in a ruin turns or shines any more: one list of noughts serves them all)
  const nil = new Map(), noughts = (size, n) => { let a = nil.get(size); if (!a || a.count < n) nil.set(size, a = new THREE.BufferAttribute(new Float32Array(Math.max(32768, n) * size), size)); return a; };
  // about a megabyte each: what has not stood or lain on the field for a minute is forgotten, and cut again if it comes back
  function forget() { const lie = new Set(ruins.flatMap(r => r.parts.map(p => p.kit))); for (const p of cutFor) if (p.kit && p.kit.R && age - p.kit.used > 60 && !lie.has(p.kit)) { p.kit = null; cutFor.delete(p); } }
  // o: { n, most, made, core, prop, bs }; rank: 1 it stands somewhere, 2 it is damaged, 3 it has just been destroyed
  function want(pool, o, rank = 1) {
    if (!pool.kit) { if (!pool.src || !pool.src.attributes.vcol) { pool.kit = { none: true }; return; } const j = { pool, o, rank, g: null }; pool.kit = { job: j }; jobs.push(j); }
    else if (pool.kit.job && pool.kit.job.rank < rank) pool.kit.job.rank = rank;
  }
  function work(ms) {
    const t0 = performance.now(); let j = null;
    while (jobs.length) {
      if (!j) { j = jobs[0]; for (const q of jobs) if (q.rank > j.rank || (q.rank === j.rank && q.g && !j.g)) j = q; if (!j.g) j.g = make(j.pool, j.o); }
      let r; try { r = j.g.next(); } catch (e) { console.warn('3D view: could not cut ' + j.pool.key, e); r = { done: true, value: { none: true } }; }
      if (r.done) { j.pool.kit = r.value; cutFor.add(j.pool); jobs.splice(jobs.indexOf(j), 1); j = null; }
      if (performance.now() - t0 > ms) break;
    }
    perf.cut += (performance.now() - t0 - perf.cut) * 0.05;
  }
  // how a building is cut: b: { race, age, key, cells, hq, wall, bs }
  const pair = x => Array.isArray(x) && typeof x[0] !== 'number' ? [x[0], x[1] || x[0]] : [x, x];
  const how = (b, pool) => {
    const own = (pool.src && pool.src.userData) || {}, made = own.stuff ? pair(own.stuff).map(k => DENS[k] ? k : S) : b.hq ? [b.race === 'orc' && b.age < 3 ? W : S, (MADE[b.race] || MADE.hum)[b.age - 1][1]] : OWN[b.key] || (MADE[b.race] || MADE.hum)[b.age - 1] || MADE.hum[0], cast = CAST.has(b.key), stone = cast ? CONCRETE : b.age === 5 && b.race !== 'elf' ? DARK : CORE[b.race] || CORE.hum, core = own.core ? pair(own.core) : made.map(m => m === S ? stone : m === W ? WOOD : m === M ? IRON : null); // (crystal is one colour through and through)
    const n = b.hq ? 27 : b.wall ? 15 : b.cells > 2 ? 24 : b.cells > 1 ? 21 : 18; return { n, most: b.hq ? 30 : n + 2, made, core, cast, prop: b.race === 'dwf' ? S : b.race === 'elf' || b.age < (b.race === 'orc' ? 4 : 3) ? W : M, bs: b.bs }; // (prop: what mostly stands round it)
  };

  // ---------------------------------------------------------------- the boxes of what still stands
  // a building as a few boxes: its heights on a grid, cut in two where that leaves the least air, again and again. Worked out along with its
  // pieces, a little a frame: twenty kinds of neighbours at the moment one of them falls would hold that picture up
  function boxesOf(pool) { if (!pool.boxes) for (const _ of boxing(pool)); return pool.boxes; }
  function* boxing(pool) {
    const P0 = pool.src && pool.src.attributes.position; if (!P0) { pool.boxes = []; return; }
    const V = plain(P0, 3), I = pool.src.index && pool.src.index.array, N = 14, H = new Float32Array(N * N), lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (let i = 0; i < V.length; i += 3) { lo[0] = Math.min(lo[0], V[i]); hi[0] = Math.max(hi[0], V[i]); lo[1] = Math.min(lo[1], V[i + 2]); hi[1] = Math.max(hi[1], V[i + 2]); }
    const dx = (hi[0] - lo[0]) / N || 1, dz = (hi[1] - lo[1]) / N || 1, put = (x, y, z) => { const i = Math.min(N - 1, Math.floor((x - lo[0]) / dx)) * N + Math.min(N - 1, Math.floor((z - lo[1]) / dz)); if (y > H[i]) H[i] = y; };
    for (let t = 0, n = I ? I.length : V.length / 3; t < n; t += 3) { const a = (I ? I[t] : t) * 3, b = (I ? I[t + 1] : t + 1) * 3, c = (I ? I[t + 2] : t + 2) * 3, e = Math.max(Math.abs(V[a] - V[b]), Math.abs(V[b] - V[c]), Math.abs(V[c] - V[a])) / dx, f = Math.max(Math.abs(V[a + 2] - V[b + 2]), Math.abs(V[b + 2] - V[c + 2]), Math.abs(V[c + 2] - V[a + 2])) / dz, m = Math.min(16, Math.ceil(Math.max(e, f) * 1.4)) || 1; for (let i = 0; i <= m; i++) for (let j = 0; i + j <= m; j++) { const u = i / m, v = j / m, w = 1 - u - v; put(V[a] * w + V[b] * u + V[c] * v, V[a + 1] * w + V[b + 1] * u + V[c + 1] * v, V[a + 2] * w + V[b + 2] * u + V[c + 2] * v); } if (t % 900 === 0) yield; }
    const top = (r) => { const l = []; for (let i = r[0]; i < r[1]; i++) for (let j = r[2]; j < r[3]; j++) l.push(H[i * N + j]); l.sort((a, b) => a - b); return l[Math.floor((l.length - 1) * 0.88)] || 0; }, air = r => { const h = top(r); let a = 0; for (let i = r[0]; i < r[1]; i++) for (let j = r[2]; j < r[3]; j++) a += Math.abs(h - H[i * N + j]); return a; };
    const L = [{ r: [0, N, 0, N] }]; L[0].a = air(L[0].r); const all = H.reduce((s, h) => s + h, 0);
    while (L.length < 7) {
      let b = null; for (const q of L) { if (q.s === undefined) { yield; q.s = null; const r = q.r; for (let k = 0; k < 2; k++) for (let c = r[k * 2] + 2; c < r[k * 2 + 1] - 1; c++) { const p = r.slice(), o = r.slice(); p[k * 2 + 1] = c; o[k * 2] = c; const a = air(p), e = air(o); if (!q.s || a + e < q.s.a) q.s = { a: a + e, l: [{ r: p, a }, { r: o, a: e }] }; } } if (q.s && (!b || q.a - q.s.a > b.a - b.s.a)) b = q; }
      if (!b || b.a - b.s.a < all * 0.03) break; L.splice(L.indexOf(b), 1, ...b.s.l);
    }
    pool.boxes = L.map(({ r }) => ({ x: lo[0] + (r[0] + r[1]) / 2 * dx, z: lo[1] + (r[2] + r[3]) / 2 * dz, hx: (r[1] - r[0]) / 2 * dx, hz: (r[3] - r[2]) / 2 * dz, h: top(r) })).filter(b => b.h > 1.5);
  }
  // makes sure that the buildings round a spot stand in the way of what falls or flies there
  function near(x, z, r) {
    ctx.standing(x, z, r + 34, (id, pool, bx, bz, yaw, bs, top) => {
      const e = fixed.get(id); if (e && e.pool === pool && top - e.top < 4) return; if (e) gone(id);
      const c = Math.cos(yaw), s = Math.sin(yaw), y0 = ctx.base(bx, bz); fixed.set(id, { pool, top, l: boxesOf(pool).map(b => { const h = Math.min(b.h * bs, top) / 2, hx = b.hx * bs * 0.97, hz = b.hz * bs * 0.97, x = bx + (b.x * c + b.z * s) * bs, z = bz + (b.z * c - b.x * s) * bs; return P.fixed({ half: [hx, h, hz], p: [x, y0 + h, z], yaw, cat: WALLS, data: { x, z, c, s, hx, hz, top: y0 + h * 2 } }); }).filter(Boolean) });
    });
  }
  // is this spot inside a building near() has put there? (units walk through houses: the walls let go of who dies in one, WALLS out of his body's mask)
  function inside(x, y, z) { for (const e of fixed.values()) for (const { data: q } of e.l) { const dx = x - q.x, dz = z - q.z; if (y < q.top && Math.abs(dx * q.c - dz * q.s) < q.hx && Math.abs(dx * q.s + dz * q.c) < q.hz) return true; } return false; }
  function gone(id) { const e = fixed.get(id); if (!e) return; fixed.delete(id); for (const b of e.l) P.remove(b); }

  // ---------------------------------------------------------------- what goes when
  // L: the pieces ({ c: middle, box, m: mass, links: [[other, how much they touch, how high]], foot: stands on the ground }); hit: { x, y, z, r: how
  // far it reaches }. When each is let go, in seconds: 0 at the hit itself
  function plan(L, hit, rnd) {
    const n = L.length, T = new Float64Array(n), gone = new Uint8Array(n), D = L.map(q => Math.hypot(Math.max(q.box[0] - hit.x, 0, hit.x - q.box[3]), Math.max(q.box[1] - hit.y, 0, hit.y - q.box[4]), Math.max(q.box[2] - hit.z, 0, hit.z - q.box[5])) * 0.7 + Math.hypot(q.c[0] - hit.x, q.c[1] - hit.y, q.c[2] - hit.z) * 0.3), far = Math.max(...D), S0 = D.slice().sort((a, b) => a - b);
    const r = Math.max(hit.r, S0[Math.min(n - 1, 1)] + 0.01), v = Math.max(45, (far - r) / 0.55), bears = (i, l) => l[2] <= L[i].c[1] + (L[i].box[4] - L[i].box[1]) * 0.12 ? l[1] : 0;
    L.forEach((q, i) => { q.hit = !q.floor && D[i] <= r; T[i] = q.hit ? D[i] / 240 : 0.1 + (D[i] - r) / v + rnd() * 0.1 + (q.foot ? 0.12 : 0) + (q.floor ? 9 : 0); }); // (the floor of its yard stays till last)
    const all = L.map((q, i) => q.links.reduce((s, l) => s + bears(i, l), 0));
    for (let k = 0; k < n; k++) {
      let i = -1; for (let j = 0; j < n; j++) if (!gone[j] && (i < 0 || T[j] < T[i])) i = j; gone[i] = 1; const t = T[i], ok = new Uint8Array(n), todo = []; L.forEach((q, j) => { if (!gone[j] && q.foot) { ok[j] = 1; todo.push(j); } });
      while (todo.length) { const a = todo.pop(); for (const l of L[a].links) { const b = l[0]; if (gone[b] || ok[b]) continue; const back = L[b].links.find(q => q[0] === a); if (back && bears(b, back)) { ok[b] = 1; todo.push(b); } } } // (who is still carried, all the way down to the ground)
      for (let j = 0; j < n; j++) if (!gone[j] && !L[j].foot) { let s = 0; for (const l of L[j].links) if (!gone[l[0]]) s += bears(j, l); if (!ok[j] || s < all[j] * 0.4) { const u = t + 0.05 + rnd() * 0.08; if (u < T[j]) T[j] = u; } }
    }
    let last = 0; L.forEach((q, i) => { if (!q.floor) last = Math.max(last, T[i]); }); L.forEach((q, i) => { if (q.floor) T[i] = last; }); return T;
  }

  // ---------------------------------------------------------------- a building comes down
  // q: { id, pool, b (for how()), x, z, y, yaw, aux (its gun's turn), bs, c: team colour, side, age, cut: height built, hit: { x, y, z, r, how: 'blast' | 'shot' | 'blade' | 'fire', dx, dz, k }, R, burn: how long, 1 = 4 to 9 seconds, char: how sooty;
  // on(): its time has come; draw(): draws it as it stood }
  let hub = null; // (a headquarters that falls with its base, 2v2: the fall rolls outward from it)
  function fall(q) {
    gone(q.id); if (q.b.hq) hub = { q, age }; if (FLAT.has(q.b.key)) return false; const l = [q.pool, ...(q.pool.also || [])]; for (const p of l) want(p, how(q.b, p), 3); q.kits = l; q.t = 0; waiting.push(q); return true;
  }
  function begin(q) {
    const rnd = chance(hashOf(q.pool.key) ^ Math.imul(q.id + 1, 2654435761)), bs = q.bs, cs = Math.cos(q.yaw), sn = Math.sin(q.yaw), at = (x, y, z) => [q.x + (x * cs + z * sn) * bs, q.y + y * bs, q.z + (z * cs - x * sn) * bs], top = q.cut / bs, ruin = { q, x: q.x, z: q.z, parts: [], L: [], t: 0, tick: P.ticks, left: 0, burn: q.burn * (4 + rnd() * 5), last: P.ticks, calm: 0, fell: 0, all: 0, thud: 0, still: false, rest: 0, laid: false, lit: 2, R: q.R };
    near(q.x, q.z, q.R * 2 + 40); const crowd = waiting.length > 5 || P.awake > 160; // (then plainer bodies do)
    for (const pool of q.kits) {
      const kit = pool.kit; if (!kit || !kit.R) continue; kit.used = age; const part = mesh(pool, kit, q), from = ruin.L.length; ruin.parts.push(part);
      for (const p of kit.pieces) {
        if (p.box[4] > top + 1.5) continue; // (not built yet)
        let yaw = q.yaw, w; if (p.gun) { const a = q.aux, c = Math.cos(a), s = Math.sin(a), g = p.gun, x = p.c[0] - g[0], z = p.c[2] - g[2]; yaw += a; w = at(g[0] + x * c + z * s, p.c[1], g[2] + z * c - x * s); } else w = at(...p.c);
        const body = P.body({ hull: crowd ? p.lite : p.hull, mat: p.stuff, mass: Math.max(0.5, p.hull.vol * DENS[p.stuff]), spin: SPIN[p.stuff], rest: REST, p: w, q: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], held: true }); if (!body) continue;
        const e = { part, p, body, stuff: p.stuff, c: w, box: null, m: P.mass(body), links: [], foot: p.box[1] < kit.R.base + 1.6, floor: p.floor, t: 0, live: true, size: p.hull.rad }; body.data = { land, e, ruin };
        const r = p.box, xs = [r[0], r[3]], zs = [r[2], r[5]], b = [1e9, q.y + r[1] * bs, 1e9, -1e9, q.y + r[4] * bs, -1e9]; for (const x of xs) for (const z of zs) { const v = at(x, 0, z); b[0] = Math.min(b[0], v[0]); b[3] = Math.max(b[3], v[0]); b[2] = Math.min(b[2], v[2]); b[5] = Math.max(b[5], v[2]); } e.box = b; ruin.L.push(e);
      }
      const mine = ruin.L.slice(from), by = new Map(mine.map((e, i) => [e.p.id, from + i]));
      for (const e of mine) for (const [j, t] of e.p.joins) { const b = by.get(j); if (b === undefined) continue; const y = q.y + t.y * bs, a = by.get(e.p.id), f = ruin.L[b]; if (!e.links.some(l => l[0] === b)) e.links.push([b, t.area, y]); if (!f.links.some(l => l[0] === a)) f.links.push([a, t.area, y]); }
    }
    const L = ruin.L; if (!L.length) { drop(ruin); return; }
    // (parts of a kit model that only touch: a tower on a hall)
    for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) { const a = L[i].box, b = L[j].box, g = 0.8, x = Math.min(a[3], b[3]) - Math.max(a[0], b[0]) + g, y = Math.min(a[4], b[4]) - Math.max(a[1], b[1]) + g, z = Math.min(a[5], b[5]) - Math.max(a[2], b[2]) + g; if (x > 0 && y > 0 && z > 0 && !L[i].links.some(l => l[0] === j)) { const s = Math.max(x * z, x * y * 0.4, y * z * 0.4) * 0.35, h = (Math.min(a[4], b[4]) + Math.max(a[1], b[1])) / 2; L[i].links.push([j, s, h]); L[j].links.push([i, s, h]); } }
    const T = plan(L, q.hit, rnd); L.forEach((e, i) => { e.at = T[i]; }); ruin.left = L.length; ruin.all = L.reduce((s, e) => s + e.m, 0); ruin.rnd = rnd; ruins.push(ruin);
    // what burns: a few of the larger pieces
    ruin.fires = L.filter(e => e.size > 3).sort(() => rnd() - 0.5).slice(0, q.b.hq ? 6 : q.b.wall ? 0 : 3);
    if (ruins.length > RUINS) drop(ruins.shift());
  }
  function mesh(pool, kit, q) {
    // (not marked as dynamic: three.js sends such a buffer to the card in every pass of every picture, changed or not. These lie still most of the time)
    const g = new THREE.InstancedBufferGeometry(), n = kit.R.pos.length, a = new Float32Array(20), buf = new THREE.InstancedInterleavedBuffer(a, 20), own = () => new THREE.BufferAttribute(new Float32Array(n), 3), pos = own(), nor = kit.R.nor ? own() : null;
    for (const k of kit.attrs) g.setAttribute(k, k === 'position' ? pos : k === 'normal' ? nor : kit.share[k]); g.setIndex(kit.index);
    for (const [k, i] of [['iA', 0], ['iB', 4], ['iC', 8], ['iD', 12], ['iE', 16]]) g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i));
    const soot = !q.char ? 0 : q.char < 0.2 ? 0.16 : q.char < 0.35 ? 0.3 : 0.45; a.set([q.x, q.y, q.z, 0, 1, 0, 0, 0, q.c[0], q.c[1], q.c[2], 0, 0, 0, soot, 1e5]); g.instanceCount = 1; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(q.x, q.y + q.top / 2, q.z), q.R * 2.2 + q.top);
    const m = new THREE.Mesh(g, pool.mat); m.castShadow = pool.mesh.castShadow; m.receiveShadow = pool.mesh.receiveShadow; m.name = 'ruin:' + pool.key; scene.add(m);
    return { m, g, kit, pos, nor, a, bs: q.bs, x: q.x, y: q.y, z: q.z, off: 0, lo: -1, hi: -1, bed: null, like: [pool.mat.uuid, kit.attrs, q.c, soot, m.castShadow, m.receiveShadow].join('|') };
  }
  function drop(r) { if (r.paved) repave(r); for (const e of r.L) if (!e.body.gone) P.remove(e.body); for (const p of r.parts) lift(p); r.parts.length = r.L.length = 0; const i = ruins.indexOf(r); if (i >= 0) ruins.splice(i, 1); }

  // ---------------------------------------------------------------- rubble at rest
  // What lies still and draws alike (material, team colour, soot) within a stretch of ground goes into one mesh, a part a picture: a field full of
  // rubble is a handful of draws. A piece that is struck there later moves on in that mesh
  const beds = [], old = [];
  function settle(r) {
    const p = r.parts.find(p => !p.bed); if (!p) { r.laid = true; r.hot = r.L.filter(e => e.p.hot); r.next = r.t; return; }
    const R = p.kit.R, n = R.pos.length / 3, t = R.index.length; let b = beds.find(b => b.like === p.like && b.v + n <= b.nv && b.t + t <= b.nt && Math.hypot(b.x - p.x, b.z - p.z) < 420); if (!b) { const size = beds.some(b => b.like === p.like) ? 100000 : 40000; beds.push(b = bed(p, Math.max(size, n), Math.max(size * 2.8, t))); } // (48 bytes a corner: the first of its kind is a small one)
    const o = b.v, i0 = b.t, dx = p.x - b.x, dy = p.y - b.y, dz = p.z - b.z, A = p.pos.array, O = b.pos.array, I = b.index.array; for (let i = 0, k = o * 3; i < n * 3; i += 3, k += 3) { O[k] = A[i] + dx; O[k + 1] = A[i + 1] + dy; O[k + 2] = A[i + 2] + dz; } for (let i = 0; i < t; i++) I[i0 + i] = R.index[i] + o;
    if (b.nor) b.nor.array.set(p.nor.array, o * 3); if (b.uv) b.uv.array.set(R.uv, o * 2); b.vcol.array.set(R.vcol, o * 4); for (const [a, from, size] of [[b.pos, o * 3, n * 3], [b.nor, o * 3, n * 3], [b.uv, o * 2, n * 2], [b.vcol, o * 4, n * 4], [b.index, i0, t]]) if (a) { a.addUpdateRange(from, size); a.needsUpdate = true; }
    b.v += n; b.t += t; b.n++; b.g.setDrawRange(0, b.t); old.push({ m: p.m, g: p.g, n: 3 }); // (its own mesh is drawn a moment longer: the card may not have the new one yet)
    Object.assign(p, { bed: b, m: b.m, g: b.g, pos: b.pos, nor: b.nor, off: o, i0, size: t, x: b.x, y: b.y, z: b.z, lo: -1, hi: -1 }); span(p, r);
  }
  function bed(p, nv, nt) {
    const g = new THREE.InstancedBufferGeometry(), own = size => new THREE.BufferAttribute(new Float32Array(nv * size), size), b = { like: p.like, g, nv, nt, v: 0, t: 0, n: 0, x: p.x, y: p.y, z: p.z, pos: own(3), nor: p.nor && own(3), uv: null, vcol: null, index: new THREE.BufferAttribute(new Uint32Array(nt), 1) };
    for (const k of p.kit.attrs) g.setAttribute(k, k === 'position' ? b.pos : k === 'normal' ? b.nor : k === 'uv' ? b.uv = own(2) : k === 'vcol' ? b.vcol = own(4) : noughts(p.kit.share[k].itemSize, nv)); g.setIndex(b.index);
    const a = p.a.slice(), buf = new THREE.InstancedInterleavedBuffer(a, 20); for (const [k, i] of [['iA', 0], ['iB', 4], ['iC', 8], ['iD', 12], ['iE', 16]]) g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i)); g.instanceCount = 1; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(b.x, b.y, b.z), 1);
    const m = b.m = new THREE.Mesh(g, p.m.material); m.castShadow = p.m.castShadow; m.receiveShadow = p.m.receiveShadow; m.name = 'ruin:bed'; scene.add(m); return b;
  }
  function lift(p) { const b = p.bed; if (!b) { scene.remove(p.m); p.g.dispose(); } else if (--b.n) { b.index.array.fill(0, p.i0, p.i0 + p.size); b.index.addUpdateRange(p.i0, p.size); b.index.needsUpdate = true; } else { scene.remove(b.m); b.g.dispose(); beds.splice(beds.indexOf(b), 1); } }
  // the glow of a piece that lies still goes out, one piece after another
  function cool(e) {
    const { part, p } = e, a = part.bed.vcol, n = p.v1 - p.v0, from = (part.off + p.v0) * 4; for (let i = from + 3; i < from + n * 4; i += 4) { let f = a.array[i]; if (f % 32 > 15.5) f -= 16; if (f % 4 > 1.5) f -= 2; a.array[i] = f; }
    a.addUpdateRange(from, n * 4); a.needsUpdate = true;
  }
  function tidy(all) { for (let i = old.length - 1; i >= 0; i--) if (all || --old[i].n <= 0) { scene.remove(old[i].m); old[i].g.dispose(); old.splice(i, 1); } }

  // ---------------------------------------------------------------- a way over the rubble
  // For the battle's rules the spot is free, so units walk right over it. The ground under them rises by the heap there (view.js: world.hU), its
  // steps worn down to slopes, so they climb over the pieces and do not wade through the inside of them. A grid over the whole field: `want` is what
  // the pieces come to, `now` follows it within half a second
  const CELL = 4, HIGH = 22, toPave = []; let way = null; // (HIGH: nobody climbs higher; what stands half as high again is a wall, and no way leads over it)
  function pave(r) {
    if (!way) { const [x0, z0, x1, z1] = ctx.field(), nx = Math.ceil((x1 - x0) / CELL) + 2, nz = Math.ceil((z1 - z0) / CELL) + 2; way = { x0, z0, nx, nz, want: new Float32Array(nx * nz), now: new Float32Array(nx * nz), live: [] }; }
    const at = (v, o, n) => Math.max(0, Math.min(n - 1, Math.round((v - o) / CELL))), w = way, far = Math.max(r.paved || 0, reach(r) + 14), i0 = at(r.x - far, w.x0, w.nx), i1 = at(r.x + far, w.x0, w.nx), j0 = at(r.z - far, w.z0, w.nz), j1 = at(r.z + far, w.z0, w.nz), G = 2, n = i1 - i0 + 1 + 2 * G, m = j1 - j0 + 1 + 2 * G; if (i1 <= i0 || j1 <= j0) return; r.paved = far; // (G: the slopes of what lies just outside reach in)
    let H = new Float32Array(n * m), T = new Float32Array(n * m); const X0 = w.x0 + (i0 - G) * CELL, Z0 = w.z0 + (j0 - G) * CELL;
    for (const q of ruins) { if (Math.abs(q.x - r.x) > far + q.R * 3 + 20 || Math.abs(q.z - r.z) > far + q.R * 3 + 20) continue; for (const e of q.L) if (!e.body.gone && !e.body.held) roof(e, H, n, m, X0, Z0); }
    const K = [1, 2, 3, 2, 1], blur = (A, B, n, m, d, e) => { for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { let s = 0; for (let k = -2; k < 3; k++) { const p = d ? i + k : j + k; if (p >= 0 && p < (d ? n : m)) s += K[k + 2] * A[d ? j * n + p : p * n + i]; } B[j * n + i] = s / e; } }; blur(H, T, n, m, 1, 9); blur(T, H, n, m, 0, 9);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) w.want[j * w.nx + i] = H[(j - j0 + G) * n + i - i0 + G]; w.live.push({ i0, i1, j0, j1, t: 1.2 });
  }
  // how high the top of a piece lies over each spot of the grid
  function roof(e, H, n, m, X0, Z0) {
    const h = e.p.hull, F = h.fn; P.pose(e.body, pose); const [px, py, pz, x, y, z, w] = pose, s = h.rad, a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - w * z), c = 2 * (x * z + w * y), d = 2 * (x * y + w * z), f = 1 - 2 * (x * x + z * z), g = 2 * (y * z - w * x), k = 2 * (x * z - w * y), l = 2 * (y * z + w * x), o = 1 - 2 * (x * x + y * y);
    for (let j = Math.max(0, Math.ceil((pz - s - Z0) / CELL)), j1 = Math.min(m - 1, Math.floor((pz + s - Z0) / CELL)); j <= j1; j++) for (let i = Math.max(0, Math.ceil((px - s - X0) / CELL)), i1 = Math.min(n - 1, Math.floor((px + s - X0) / CELL)); i <= i1; i++) {
      const u = X0 + i * CELL - px, v = Z0 + j * CELL - pz; let lo = -1e9, hi = 1e9; for (let q = 0; q < F.length && lo <= hi; q += 4) { const A = F[q], B = F[q + 1], C = F[q + 2], N = d * A + f * B + g * C, t = F[q + 3] - (a * A + b * B + c * C) * u - (k * A + l * B + o * C) * v; if (N > 1e-3) hi = Math.min(hi, t / N); else if (N < -1e-3) lo = Math.max(lo, t / N); else if (t < 0) lo = 1e9; }
      if (lo > hi) continue; const t = py + hi - ctx.floor(px + u, pz + v) + Math.min(2.6, s * 0.3); // (one sees more of a piece than its body: FIT)
      if (t > H[j * n + i] && t < HIGH * 1.5) H[j * n + i] = Math.min(t, HIGH);
    }
  }
  function rise(x, z) {
    if (!way) return 0; const u = (x - way.x0) / CELL, v = (z - way.z0) / CELL, n = way.nx; if (!(u >= 0 && v >= 0 && u < n - 1 && v < way.nz - 1)) return 0;
    const i = u | 0, j = v | 0, k = j * n + i, a = u - i, b = v - j, H = way.now; return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + n] * (1 - a) + H[k + n + 1] * a) * b;
  }
  // a hull on wheels or tracks lies on what is under its bow and its stern, its left and its right: at.climb, how far its bow points up, at.bank, how far
  // it leans over (rig.js: its right side down); l: half its length. Returns how much higher it rides than the spot under its middle
  function ride(at, x, z, yaw, l, dt) {
    if (!way) return 0; const c = Math.cos(yaw), s = Math.sin(yaw), w = l * 0.6, f = rise(x + c * l, z - s * l), b = rise(x - c * l, z + s * l), p = rise(x + s * w, z + c * w), q = rise(x - s * w, z - c * w); if (!(f + b + p + q) && !at.climb && !at.bank) return 0;
    const k = 1 - Math.exp(-dt * 8), to = (v, u) => Math.abs(v += (u - v) * k) < 1e-4 && !u ? 0 : v; at.climb = to(at.climb || 0, Math.atan2(f - b, l * 2)); at.bank = to(at.bank || 0, -Math.atan2(p - q, w * 2)); at.over = to(at.over || 0, Math.max(0, Math.max(f + b, p + q) / 2 - rise(x, z))); return at.over;
  }
  function follow(dt) { // (one heap a picture is worked out anew)
    if (toPave.length) pave(toPave.shift()); if (!way || !(dt > 0)) return; const k = 1 - Math.exp(-dt * 6);
    for (let q = way.live.length - 1; q >= 0; q--) { const l = way.live[q], all = (l.t -= dt) <= 0; for (let j = l.j0; j <= l.j1; j++) for (let p = j * way.nx + l.i0, e = j * way.nx + l.i1; p <= e; p++) way.now[p] = all ? way.want[p] : way.now[p] + (way.want[p] - way.now[p]) * k; if (all) way.live.splice(q, 1); }
  }
  const repave = r => { if (!toPave.includes(r)) toPave.push(r); };

  // ---------------------------------------------------------------- every frame
  // before the physics: the next buildings to cut, and those whose turn it is to fall
  function step(dt) {
    age += dt; if (age - swept > 10) { swept = age; forget(); } P.maxSteps = P.awake > CROWD ? 2 : 4; // (a slow machine shows a whole base coming down a little slower, not in jerks)
    work((waiting.some(q => q.kits.some(p => p.kit && p.kit.job)) ? 7 : jobs.length && jobs.some(j => j.rank > 1) ? 2.2 : 1.1) * Math.min(4, Math.max(1, dt * 60))); // (the same share of a slow machine's longer pictures)
    for (let i = 0, n = 0; i < waiting.length; i++) {
      const q = waiting[i]; q.t += dt; if (q.from == null) { const d = hub && hub.q !== q && age - hub.age < 0.5 ? Math.hypot(q.x - hub.q.x, q.z - hub.q.z) : 0; q.from = d < 700 ? d / 180 : 0; } if (q.on && q.t >= q.from) { q.on(); q.on = null; }
      if (q.t < q.from || n >= 2 || (P.awake > AWAKE && !q.b.hq) || q.kits.some(p => p.kit && p.kit.job)) { q.draw(q.t); continue; } waiting.splice(i--, 1); n++; begin(q);
    }
    if (dt > 0) for (const r of ruins) r.t += dt;
  }
  // before every fixed step of the physics (phys.js onTick): whose time has come is let go, at the very step, however fast the pictures come
  function tick(n) {
    for (const r of ruins) {
      if (r.left) { for (const e of r.L) if (e.body.held && n - r.tick >= e.at * 60) { letGo(r, e); r.last = n; } }
      // a heap settles: what still rocks or creeps two seconds after the last piece came loose loses its swing, and little by little less and
      // less of a move counts as one, until it all lies still. One that is wedged and only trembles where it is, is put to rest
      else if (!r.still && n - r.last > (P.awake > CROWD ? 70 : 130)) {
        const t = ++r.calm, k = 1 - 0.16 * Math.min(1, t / 90);
        for (const e of r.L) if (e.body.awake) {
          if (t % 30 === 0) { e.body.rest = REST + Math.min(5, t / 80); if (t >= 270) { P.at(e.body, pose); const w = e.was; if (w && Math.hypot(pose[0] - w[0], pose[1] - w[1], pose[2] - w[2]) < 0.7) { P.sleep(e.body); continue; } e.was = [pose[0], pose[1], pose[2]]; } }
          const v = P.vel(e.body, vel); if (v[0] * v[0] + v[1] * v[1] + v[2] * v[2] > 16) continue; for (let i = 0; i < 3; i++) { v3[i] = v[i] * k; w3[i] = v[i + 3] * k; } P.setVel(e.body, v3, w3);
        }
      }
    }
  }
  const v3 = [0, 0, 0], w3 = [0, 0, 0], vel = [];
  function letGo(r, e) {
    r.left--; e.live = true; if (e.body.gone) return; e.body.held = false; if (e.floor) return; const q = r.q, h = q.hit, rnd = r.rnd, f = THROW[e.stuff]; let ox = e.c[0] - q.x, oz = e.c[2] - q.z; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
    // a wall that gives way bursts outward under what stood on it, its foot the most; what comes down from above only leans out
    const low = 1 - Math.min(1, Math.max(0, (e.c[1] - q.y) / Math.max(8, q.top))), side = Math.min(1, 0.25 + ol / (q.R * 0.7)), turn = (rnd() - 0.5) * 1.1, c = Math.cos(turn), n = Math.sin(turn);
    let k = f * Math.max(1, Math.sqrt(Math.max(q.top, q.R * 1.3) / 28)) * (6 + 26 * low * low) * (0.75 + 0.5 * rnd()) * side; v3[0] = (ox * c - oz * n) * k; v3[2] = (oz * c + ox * n) * k; v3[1] = k * 0.38;
    if (e.hit) { // thrown by the hit as well: away from it, and along with the shot
      const dx = e.c[0] - h.x, dy = e.c[1] - h.y, dz = e.c[2] - h.z, d = Math.hypot(dx, dy, dz) || 1, b = h.how === 'blast' ? 1 : 0.35, t = h.k * f * (0.75 + rnd() * 0.5) * Math.min(1.25, Math.sqrt(5 / Math.max(2, e.size)));
      v3[0] += (dx / d * b + h.dx * (1 - b)) * t; v3[1] += (Math.max(0.1, dy / d) * 0.6 + 0.28) * t * (0.5 + b * 0.5); v3[2] += (dz / d * b + h.dz * (1 - b)) * t;
    }
    k = MOST[e.stuff] / Math.hypot(v3[0], v3[1], v3[2]); if (k < 1) for (let i = 0; i < 3; i++) v3[i] *= k;
    const l = Math.hypot(v3[0], v3[2]) || 1; k = Math.min(3.4, l / Math.max(3, e.size) * 0.75); w3[0] = v3[2] / l * k + (rnd() - 0.5) * 0.9; w3[1] = (rnd() - 0.5) * 0.8; w3[2] = -v3[0] / l * k + (rnd() - 0.5) * 0.9; // (it topples the way it goes)
    const tip = e.p.tip; if (tip) { // a wall or a tower that stands on the ground goes over: outward if it can, or the way it is thinnest
      const yaw = q.yaw + (e.p.gun ? q.aux : 0), cs = Math.cos(yaw), sn = Math.sin(yaw); let b = -1, best = 1e9, dx = 0, dz = 0; for (let d = 0; d < 12; d++) { const x = Math.cos(d * Math.PI / 6), z = Math.sin(d * Math.PI / 6), wx = x * cs + z * sn, wz = z * cs - x * sn, s = (tip.l[d] + 0.6) * (1.8 - 0.8 * (wx * ox + wz * oz)); if (s < best) { best = s; b = d; dx = wx; dz = wz; } }
      const s = tip.l[b] * 1.3, go = w3[0] * dz - w3[2] * dx; if (tip.l[b] < 2.4 && go < s) { v3[1] = Math.max(v3[1], s * tip.r[b]); // (over its edge: its middle rises as it turns)
        w3[0] += dz * (s - go); w3[2] -= dx * (s - go); const l = v3[0] * dx + v3[2] * dz, m = Math.max(l * 0.6, s * tip.up); v3[0] += dx * (m - l); v3[2] += dz * (m - l); }
    }
    P.setVel(e.body, v3, w3);
    if (e.foot) for (let i = e.stuff === S ? 0 : 1; i < 2; i++) fx.gust(e.c[0], q.y + 2, e.c[2], v3[0] * 0.7, v3[2] * 0.7, Math.min(7, 2 + e.size * 0.45), 0.55); else if (rnd() < 0.6) fx.dust(e.c[0], e.c[1], e.c[2], Math.min(5, 1.2 + e.size * 0.4), 0.5);
  }
  // a piece lands (phys.js onHit): dust off stone, splinters off wood, sparks off metal
  let landed = 0; const at = [0, 0, 0], CHIPS = { stone: ['#a39c8d', '#8f877a', '#6f685c'], wood: ['#7a5230', '#5d3c22', '#94683c'], metal: ['#5b5f66', '#3f4248', '#7a7f87'], crystal: ['#d6eef5', '#a9d3e6', '#8fb7d9'] };
  function land(b, other, x, y, z, speed, when) {
    { const o = other && other.data; if (o && o.ruin === this.ruin && other.held && speed > 13) o.e.at = Math.min(o.e.at, (when + 4 - o.ruin.tick) / 60); } // (what falls on a wall that still stands takes it along)
    if (!this.e.down && speed > 9 && P.at(this.e.body, at)[1] - this.ruin.q.y < (this.e.c[1] - this.ruin.q.y) * 0.7) { const r = this.ruin; this.e.down = true; r.fell += this.e.m; if (!r.thud && r.fell > r.all * 0.35) r.thud = 1; }
    if (landed > 7 || (other && other.data && other.data.ruin === this.ruin && speed < 34)) return; const e = this.e, k = Math.min(1.6, speed / 45) * Math.min(1.5, 0.5 + e.size / 9), w = ctx.water; if (k < 0.3) return; landed++;
    if (w != null && y < w - 0.5) { fx.splash(x, w, z, Math.min(1.6, k)); return; }
    if (e.stuff === 'metal') { fx.spark(x, y + 0.6, z, Math.round(2 + 4 * k), 26 + 26 * k, '#ffd48a'); fx.dust(x, y + 0.5, z, 1.5 + 2.4 * k, 0.4); }
    else { if (e.stuff === GEM) fx.spark(x, y + 0.6, z, Math.round(2 + 3 * k), 20 + 22 * k, '#cfeeff'); for (let i = 0; i < (e.stuff === 'stone' ? 2 : 1); i++) fx.dust(x + (i ? e.size * 0.5 : 0), y + 0.5, z, 2 + 4 * k, 0.55); if (k > 0.55) fx.chunks(x, y + 0.6, z, e.stuff === 'wood' ? 3 : 2, 9 + 10 * k, CHIPS[e.stuff], { size: 0.62, life: 0.8 }); }
  }
  // after the physics: the corners of whatever moved
  const pose = new Float64Array(7), sph = new THREE.Sphere(); let afire = 0, blaze = 0, odd = 0; // (how many ruins burned a moment ago, and in this picture)
  function draw(dt, frustum) {
    landed = 0; afire = blaze; blaze = 0; tidy(); follow(dt); let turn = P.awake > CROWD ? ++odd : 0, laid = false;
    for (const r of ruins) {
      if (r.lit > 0) { r.lit--; r.q.draw(0); } // (the building itself for a moment longer, till the card has its pieces)
      let moved = false; if (!r.still || r.t < 1) { r.still = !r.left; }
      sph.center.set(r.x, r.R * 0.5, r.z); sph.radius = r.R * 3; const seen = !frustum || frustum.intersectsSphere(sph);
      const my = turn && r.t > 0.1 ? turn + r.q.id : 0; for (const e of r.L) { const a = !e.body.gone && e.body.awake; if (a) { e.live = true; r.still = false; } if (!e.live || !seen || (my & 1 && a)) continue; if (put(e, !a || !(my & 2))) moved = true; if (!a) e.live = false; } // (in a crowd: every other picture, and how it catches the light every fourth)
      if (moved) for (const p of r.parts) flush(p, r); if (!r.still) r.rest = 0; else if (!r.laid) { if (++r.rest > 60 && !laid) { laid = true; settle(r); } } else if (r.hot.length && r.t > r.next) { r.next = r.t + 0.18; cool(r.hot.shift()); }
      if (r.t > 1.4 && !r.paved) repave(r); if (r.still !== r.was) { r.was = r.still; if (r.still && r.t > 1) repave(r); } // (most of it is down; it lies still)
      if (r.thud === 1) { r.thud = 2; thud(r); } if (dt > 0) burn(r, dt);
    }
  }
  // the bulk of it has come down: the dust it presses out rolls away along the ground, all round (chance of its own: r.rnd is for what moves the
  // pieces, and must not be drawn from at a moment that depends on the picture rate)
  function thud(r) {
    const R = r.R, n = Math.round(Math.min(24, 8 + R * 0.45)), v = 26 + R * 0.8, rnd = chance(r.q.id); for (let i = 0; i < n; i++) { const a = (i + rnd() * 0.8) / n * 6.283, c = Math.cos(a), s = Math.sin(a), d = R * (0.55 + 0.3 * rnd()); fx.gust(r.x + c * d, r.q.y + 1.5, r.z + s * d, c * v, s * v, 4 + R * 0.2, 0.66); }
    if (ctx.thud) ctx.thud(r.x, r.z, R);
  }
  function put(e, light) { // false: it lies where it lay
    const { part, p } = e, R = part.kit.R, P0 = R.pos, N0 = R.nor, O = part.pos.array, Q = light && part.nor && part.nor.array, s = part.bs, o = part.off * 3; if (e.body.gone) { for (let i = p.v0 * 3; i < p.v1 * 3; i++) O[o + i] = i % 3 === 1 ? -500 : 0; } else {
      P.pose(e.body, pose); const l = e.at0; if (l) { let m = 0; for (let i = 0; i < 7; i++) m = Math.max(m, Math.abs(pose[i] - l[i]) * (i < 3 ? 1 : e.size * 2)); if (m < 0.03 && !(light && e.dull)) return false; l.set(pose); } else e.at0 = Float64Array.from(pose); e.dull = !light;
      const x = pose[3], y = pose[4], z = pose[5], w = pose[6], tx = pose[0] - part.x, ty = pose[1] - part.y, tz = pose[2] - part.z;
      const a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - w * z), c = 2 * (x * z + w * y), d = 2 * (x * y + w * z), f = 1 - 2 * (x * x + z * z), g = 2 * (y * z - w * x), h = 2 * (x * z - w * y), i = 2 * (y * z + w * x), j = 1 - 2 * (x * x + y * y);
      const as = a * s, bz = b * s, cs = c * s, ds = d * s, fs = f * s, gs = g * s, hs = h * s, is = i * s, js = j * s;
      for (let v = p.v0 * 3, n = p.v1 * 3, k = o + v; v < n; v += 3, k += 3) { const X = P0[v], Y = P0[v + 1], Z = P0[v + 2]; O[k] = as * X + bz * Y + cs * Z + tx; O[k + 1] = ds * X + fs * Y + gs * Z + ty; O[k + 2] = hs * X + is * Y + js * Z + tz; if (Q) { const A = N0[v], B = N0[v + 1], C = N0[v + 2]; Q[k] = a * A + b * B + c * C; Q[k + 1] = d * A + f * B + g * C; Q[k + 2] = h * A + i * B + j * C; } }
    }
    if (part.lo < 0 || p.v0 < part.lo) part.lo = p.v0; if (p.v1 > part.hi) part.hi = p.v1; return true;
  }
  function flush(p, r) { // (only the stretch that changed goes to the card)
    if (p.lo < 0) return; for (const a of [p.pos, p.nor]) if (a) { if (a.updateRanges.length > (p.bed ? 24 : 6)) a.clearUpdateRanges(); else a.addUpdateRange((p.off + p.lo) * 3, (p.hi - p.lo) * 3); if (a.updateRanges.length === 0) a.addUpdateRange(0, a.array.length); a.needsUpdate = true; }
    p.lo = p.hi = -1; span(p, r);
  }
  // how far a part's pieces reach, for the camera (is any of it in the picture?)
  function span(p, r) { let far = 0; for (const e of r.L) if (e.part === p && !e.body.gone) { P.pose(e.body, pose); far = Math.max(far, Math.hypot(pose[0] - p.x, pose[1] - p.y, pose[2] - p.z) + e.size); } const s = p.g.boundingSphere; s.center.set(p.x, p.y, p.z); s.radius = p.bed ? Math.max(s.radius, far + 1) : far + 1; }
  // how far its pieces lie from the middle (the low fog is thinned over them: view.js)
  function reach(r) { if (r.far && r.still) return r.far; let f = r.R; for (const e of r.L) if (!e.body.gone) { P.at(e.body, pose); f = Math.max(f, Math.hypot(pose[0] - r.x, pose[2] - r.z) + e.size * 0.6); } return (r.far = Math.min(f, r.R * 3)); }
  function burn(r, dt) {
    const q = r.q, few = 1 / (1 + Math.max(0, afire - 2) * 0.35); if (r.t < 10 && Math.random() < dt * 2 * few) fx.smoke(r.x + (Math.random() - 0.5) * r.R, 3, r.z + (Math.random() - 0.5) * r.R, 1.1, 0.35, 1); // (few: where a whole base burns, each ruin smokes less)
    if (!(r.burn > 0)) return; r.burn -= dt; blaze++; const f = Math.min(1, r.burn / 3), sea = ctx.water;
    for (const e of r.fires) { if (e.body.gone) continue; P.pose(e.body, pose); if (sea != null && pose[1] < sea) continue; const y = pose[1] + e.size * 0.35; fx.flames(pose[0], y, pose[2], dt * 9 * f, 0.7 + 0.25 * f); if (Math.random() < dt * 2 * few) fx.plume(pose[0], y + 3, pose[2], q.R / 14, 0.5, 1, 6); }
  }
  // something is built there: the pieces under it are cleared away
  function clear(x, z, hx, hz) {
    for (const r of ruins) { if (Math.abs(r.x - x) > r.R * 4 + hx + 60 || Math.abs(r.z - z) > r.R * 4 + hz + 60) continue; for (const e of r.L) if (!e.body.gone && !e.body.held) { P.at(e.body, pose); if (Math.abs(pose[0] - x) < hx + e.size * 0.4 && Math.abs(pose[2] - z) < hz + e.size * 0.4) { P.remove(e.body); e.live = true; r.was = null; } } }
    for (let i = ruins.length - 1; i >= 0; i--) if (ruins[i].L.length && ruins[i].L.every(e => e.body.gone)) drop(ruins[i]);
  }
  return {
    // a building stands there (rank 2: damaged): cut its kind ahead of time
    want(pool, b, rank) { for (let i = -1, l = pool.also; i < (l ? l.length : 0); i++) { const p = i < 0 ? pool : l[i], k = p.kit; if (!k || (k.job && rank > k.job.rank)) want(p, how(b, p), rank); else k.used = age; } },
    fall, near, inside, gone, step, tick, draw, clear, reach, rise, ride, ruins, waiting, boxesOf,
    reset() { for (const r of ruins.slice()) { r.L.forEach(e => { e.body = { gone: true }; }); drop(r); } tidy(true); ruins.length = waiting.length = toPave.length = 0; way = null; fixed.clear(); },
    stats() { let pieces = 0, awake = 0; for (const r of ruins) for (const e of r.L) if (!e.body.gone) { pieces++; if (e.body.awake) awake++; } return { ruins: ruins.length, waiting: waiting.length, pieces, awake, toCut: jobs.length, cut: perf.made, cutMs: +perf.cut.toFixed(2), boxes: fixed.size, beds: beds.length }; }
  };
}
