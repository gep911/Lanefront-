// Lanefront "next" renderer: all that breakup.js has to know of a building before it can fall, worked out ahead of time: the pieces its model
// breaks into (cut.js), the body of each piece (phys.js hullOf), and the building as a few boxes, for when one next to it falls.
// Numbers only, no three.js. It runs in a worker of its own (cut-worker.js), so that no picture waits for it; where a page may not start one, and in
// node, it runs in between the pictures, bit by bit: it hands back control after every bit of work.
import { cutModel, hashOf } from './cut.js';
import { hullOf } from './phys.js';

export const FIT = { stone: 0.78, wood: 0.84, metal: 0.88, crystal: 0.8 }; // how large the body of a piece is beside what one sees: a building is half air, its pieces are solid. They sink into each other and the ground a little, and the heap is as low as it would be
const small = key => /^(dress|moor):/.test(key), dock = key => /^(quay|pier):/.test(key); // (what stands round a building, and what it stands on in the water)

// ---------------------------------------------------------------- a model as it is sent to the worker
// g: its geometry; used: the attributes it is drawn with. copy: its lists stay in use here, so the worker gets lists of its own (move: which to hand over)
export function pack(g, used, copy) {
  const got = new Map(), move = [], own = a => { if (!copy) return a; let b = got.get(a); if (!b) { got.set(a, b = a.slice()); move.push(b.buffer); } return b; };
  const list = a => a && (d => ({ a: own(d.array), n: a.itemSize, step: a.isInterleavedBufferAttribute ? d.stride : a.itemSize, from: a.offset || 0, unit: a.normalized, count: a.count }))(a.isInterleavedBufferAttribute ? a.data : a);
  const A = g.attributes, has = k => used.includes(k) && A[k]; return { model: { position: list(A.position), normal: has('normal') ? list(A.normal) : null, uv: has('uv') ? list(A.uv) : null, vcol: list(A.vcol), rig: A.rig ? list(A.rig) : null, index: g.index && own(g.index.array) }, move };
}
const UNIT = { Int8Array: 127, Uint8Array: 255, Uint8ClampedArray: 255, Int16Array: 32767, Uint16Array: 65535, Int32Array: 2147483647, Uint32Array: 4294967295 };
// one of its lists as plain numbers, n to a corner
export function plain(l, n) {
  if (!l) return null; if (l.a instanceof Float32Array && l.step === n && !l.from) return l.a;
  const o = new Float32Array(l.count * n), k = l.unit ? 1 / (UNIT[l.a.constructor.name] || 1) : 1; for (let i = 0; i < l.count; i++) for (let c = 0; c < n; c++) { const v = l.a[i * l.step + l.from + c] * k; o[i * n + c] = l.unit && v < -1 ? -1 : v; } return o;
}

// ---------------------------------------------------------------- the pieces, each with its body
// job: { key (of its pool), model (pack), o (breakup.js how()), white: its page's white square, boxes: are they wanted }
// -> { R: { pos, nor, uv, vcol, rig: which piece a corner belongs to (pieces.js), index, base }, pieces: [{ v0, v1, box, joins ... as cut.js has them, id, c: its middle, hull, lite: a plainer one, stuff, tip, hot, of: its number }], lumps, boxes }
export function* kitOf({ key, model: m, o, white, boxes }) {
  const pos = plain(m.position, 3), B = boxes ? yield* boxing(pos, m.index) : null, sm = small(key), dk = dock(key), one = /^moor:|:[*~]/.test(key), seed = hashOf(key), ground = key[0] === 'q' ? 'stone' : 'wood';
  const R = yield* cutModel({ pos, nor: plain(m.normal, 3), uv: plain(m.uv, 2), vcol: plain(m.vcol, 4), rig: plain(m.rig, 4), index: m.index, count: m.position.count },
    sm ? { n: 0, most: 9, seed, stuff: o.prop, small: false, one, wide: one ? 0 : 18 } : { n: dk ? 5 : o.n, most: dk ? 6 : o.most, least: dk ? 0 : 15, seed, stuff: dk ? ground : o.made[0], core: o.core[0], stuff2: dk ? null : o.made[1], core2: o.core[1], split: 0.55, white: m.uv ? white || null : null, cast: o.cast });
  // the body of each: the hull of its corners, a little smaller than it looks
  const bs = o.bs, pieces = [], H = [], made = p => sm ? o.prop : dk ? ground : (p.box[1] + p.box[4]) / 2 > R.lo[1] + (R.hi[1] - R.lo[1]) * 0.55 ? o.made[1] : o.made[0];
  for (const p of R.pieces) { const mid = [0, 1, 2].map(k => (p.box[k] + p.box[k + 3]) / 2), k = FIT[made(p)], pts = Array.from(p.pts, (v, i) => (mid[i % 3] + (v - mid[i % 3]) * k) * bs); H.push(hullAt(pts) || hullAt(thicker(pts))); yield; }
  yield* apart(H);
  for (const [id, { pts, ...p }] of R.pieces.entries()) {
    const b = H[id] && body(H[id]); if (!b) continue; const { c, hull } = b, stuff = made(p); pieces.push({ ...p, id, c: [c[0] / bs, c[1] / bs, c[2] / bs], hull, stuff, lite: hullOf(fewer(hull.v, 8)) || hull, tip: !p.floor && p.box[1] < R.base + 1.6 ? tipOf(hull) : null, of: [pieces.length] }); yield;
  }
  const rig = new Float32Array(R.pos.length / 3 * 4), used = new Uint8Array(R.pos.length / 3); pieces.forEach((p, i) => { for (let v = p.v0; v < p.v1; v++) { rig[v * 4 + 3] = -16 * (i + 1); used[v] = 1; } }); used.forEach((u, v) => { if (!u) R.pos.fill(0, v * 3, v * 3 + 3); }); // (a splinter with no body is not drawn)
  // the lamps are out. What is hot, and crystal that shines, goes dark once it lies still (breakup.js cool)
  for (const p of pieces) for (let i = p.v0 * 4 + 3; i < p.v1 * 4; i += 4) { const f = R.vcol[i], lamp = f % 4 > 1.5; if (lamp && p.stuff !== 'crystal') R.vcol[i] = f - 2; else if (lamp || f % 32 > 15.5) p.hot = true; }
  return { R: { pos: R.pos, nor: R.nor, uv: R.uv, vcol: R.vcol, rig, index: R.index, base: R.base }, pieces, lumps: sm || dk ? null : yield* lumpsOf(pieces, bs, R.base), boxes: B };
}
// a hull that lies anywhere as a body round its own middle: { c: where that is, hull }
function body(H) {
  let V = fewer(H.v); if (!hullAt(V)) V = hullAt(H.v) ? Array.from(H.v) : thicker(V); const m = [0, 1, 2].map(k => { let t = 0; for (let i = k; i < V.length; i += 3) t += V[i]; return t * 3 / V.length; }), h = hullOf(V.map((v, i) => v - m[i % 3])); if (!h) return null; // (measured from its own middle: from far off the least gap in the hull would throw its centre of mass out)
  const c = h.com.map((v, k) => v + m[k]), hull = hullOf(V.map((v, i) => v - c[i % 3])); return hull && { c, hull };
}
// The same building in fewer bodies, for when a whole base comes down at once: two or three neighbours hold together. One sees the same pieces, with
// the same breaks. As the pieces, but for of: the numbers of all the pieces it is made of
function* lumpsOf(pieces, bs, base) {
  const tag = p => p.floor ? 'floor' : p.gun ? 'gun' + p.gun : '', G = pieces.map(p => ({ l: [p], tag: tag(p), vol: p.hull.vol, to: new Map() })), of = new Map(pieces.map((p, i) => [p.id, G[i]])), most = Math.max(6, Math.round(pieces.length * 0.4));
  const tie = (a, b, area, y) => { const t = a.to.get(b) || { area: 0, y: 0 }; t.y = (t.y * t.area + y * area) / (t.area + area || 1); t.area += area; a.to.set(b, t); };
  for (const p of pieces) for (const [j, t] of p.joins) { const a = of.get(p.id), b = of.get(j); if (b && a !== b) { tie(a, b, t.area, t.y); tie(b, a, t.area, t.y); } }
  while (G.length > most) { // the smallest goes to the neighbour it is joined to best
    G.sort((a, b) => a.vol - b.vol); let a = null, b = null; for (const g of G) { let best = 0; for (const [o, t] of g.to) if (o.tag === g.tag && o.l.length + g.l.length < 4 && t.area > best) { best = t.area; b = o; } if (best) { a = g; break; } } if (!a) break;
    G.splice(G.indexOf(a), 1); b.l.push(...a.l); b.vol += a.vol; b.to.delete(a); for (const [o, t] of a.to) { o.to.delete(a); if (o !== b) { tie(b, o, t.area, t.y); tie(o, b, t.area, t.y); } }
  }
  const H = []; for (const g of G) { H.push(g.l.length < 2 ? null : hullAt(fewer(g.l.flatMap(p => Array.from(p.hull.v, (v, i) => v + p.c[i % 3] * bs)), 14))); yield; } G.forEach((g, i) => { if (!H[i]) { const p = g.l[0], v = Array.from(p.hull.v, (v, i) => v + p.c[i % 3] * bs); H[i] = hullAt(v) || hullAt(thicker(v)); } }); yield* apart(H);
  const out = []; for (const [i, g] of G.entries()) {
    const b = H[i] && body(H[i]); yield; if (!b) return null; g.id = i; const p = g.l.reduce((a, q) => q.hull.vol > a.hull.vol ? q : a), c = b.c.map(v => v / bs), box = [0, 1, 2, 3, 4, 5].map(k => (k < 3 ? Math.min : Math.max)(...g.l.map(q => q.box[k])));
    out.push({ id: i, box, gun: p.gun, floor: p.floor, c, hull: b.hull, stuff: p.stuff, lite: hullOf(fewer(b.hull.v, 8)) || b.hull, tip: !p.floor && box[1] < base + 1.6 ? tipOf(b.hull) : null, hot: g.l.some(q => q.hot), of: g.l.flatMap(q => q.of) });
  }
  G.forEach((g, i) => { out[i].joins = [...g.to].filter(([o]) => o.id > i).map(([o, t]) => [o.id, t]); }); return out;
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

// ---------------------------------------------------------------- a building as a few boxes
// its heights on a grid, cut in two where that leaves the least air, again and again -> [{ x, z: its middle, hx, hz: half of it, h: how high }]
export function* boxing(V, I) {
  const N = 14, H = new Float32Array(N * N), lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (let i = 0; i < V.length; i += 3) { lo[0] = Math.min(lo[0], V[i]); hi[0] = Math.max(hi[0], V[i]); lo[1] = Math.min(lo[1], V[i + 2]); hi[1] = Math.max(hi[1], V[i + 2]); }
  const dx = (hi[0] - lo[0]) / N || 1, dz = (hi[1] - lo[1]) / N || 1, put = (x, y, z) => { const i = Math.min(N - 1, Math.floor((x - lo[0]) / dx)) * N + Math.min(N - 1, Math.floor((z - lo[1]) / dz)); if (y > H[i]) H[i] = y; };
  for (let t = 0, n = I ? I.length : V.length / 3; t < n; t += 3) { const a = (I ? I[t] : t) * 3, b = (I ? I[t + 1] : t + 1) * 3, c = (I ? I[t + 2] : t + 2) * 3, e = Math.max(Math.abs(V[a] - V[b]), Math.abs(V[b] - V[c]), Math.abs(V[c] - V[a])) / dx, f = Math.max(Math.abs(V[a + 2] - V[b + 2]), Math.abs(V[b + 2] - V[c + 2]), Math.abs(V[c + 2] - V[a + 2])) / dz, m = Math.min(16, Math.ceil(Math.max(e, f) * 1.4)) || 1; for (let i = 0; i <= m; i++) for (let j = 0; i + j <= m; j++) { const u = i / m, v = j / m, w = 1 - u - v; put(V[a] * w + V[b] * u + V[c] * v, V[a + 1] * w + V[b + 1] * u + V[c + 1] * v, V[a + 2] * w + V[b + 2] * u + V[c + 2] * v); } if (t % 900 === 0) yield; }
  const top = (r) => { const l = []; for (let i = r[0]; i < r[1]; i++) for (let j = r[2]; j < r[3]; j++) l.push(H[i * N + j]); l.sort((a, b) => a - b); return l[Math.floor((l.length - 1) * 0.88)] || 0; }, air = r => { const h = top(r); let a = 0; for (let i = r[0]; i < r[1]; i++) for (let j = r[2]; j < r[3]; j++) a += Math.abs(h - H[i * N + j]); return a; };
  const L = [{ r: [0, N, 0, N] }]; L[0].a = air(L[0].r); const all = H.reduce((s, h) => s + h, 0);
  while (L.length < 7) {
    let b = null; for (const q of L) { if (q.s === undefined) { yield; q.s = null; const r = q.r; for (let k = 0; k < 2; k++) for (let c = r[k * 2] + 2; c < r[k * 2 + 1] - 1; c++) { const p = r.slice(), o = r.slice(); p[k * 2 + 1] = c; o[k * 2] = c; const a = air(p), e = air(o); if (!q.s || a + e < q.s.a) q.s = { a: a + e, l: [{ r: p, a }, { r: o, a: e }] }; } } if (q.s && (!b || q.a - q.s.a > b.a - b.s.a)) b = q; }
    if (!b || b.a - b.s.a < all * 0.03) break; L.splice(L.indexOf(b), 1, ...b.s.l);
  }
  return L.map(({ r }) => ({ x: lo[0] + (r[0] + r[1]) / 2 * dx, z: lo[1] + (r[2] + r[3]) / 2 * dz, hx: (r[1] - r[0]) / 2 * dx, hz: (r[3] - r[2]) / 2 * dz, h: top(r) })).filter(b => b.h > 1.5);
}
