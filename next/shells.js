// Lanefront "next" renderer: the shell of a village house in people's land, made anew from its model. The kit's houses (world.js buildHouses) were
// painted boxes: plain cream walls, tiles as equal red ribs. Here every triangle is asked what it is (its colour in the kit says so: tile, plaster,
// timber, boards, stone), which way that runs (straw and tiles down the slope, grain along the beam) and is laid with the scan of it (walls.js). The
// modelled tiles give way to the slopes they lay on (slopesOf): fewer triangles, tiles of one true size, a sag between the rafters, real eaves with
// a dark gap under them, a slipped or missing tile here and there. No three.js in here: it only fills a farmkit.js Build.
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)], mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const hash = (a, b = 0, c = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
const smooth = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return lerp(lerp(hash(i, j, s), hash(i + 1, j, s), u), lerp(hash(i, j + 1, s), hash(i + 1, j + 1, s), u), v); }; // (a soft noise, 0 .. 1)

// what the kit's colours stand for (linear, before the scan). A roof tile has its flag
const kindOf = (r, g, b, f) => { if (f % 2 > 0.5) return 'tile'; const hi = Math.max(r, g, b), lo = Math.min(r, g, b), s = (hi - lo) / (hi + 1e-3); return s > 0.4 ? (r > 0.3 ? 'board' : 'beam') : hi > 0.36 ? 'plaster' : 'stone'; };
const LIME = [[0.43, 0.38, 0.3], [0.41, 0.33, 0.225], [0.43, 0.4, 0.345], [0.385, 0.335, 0.285]], OAK = [[0.135, 0.105, 0.078], [0.105, 0.08, 0.06], [0.155, 0.13, 0.105]], ROCK = [0.27, 0.25, 0.215];
// the three roofs of the land (sim: roof % 3): old straw, clay, slate; where the first is not thatched it has wooden shingles
export const ROOFS = [{ lay: 'shingle', col: [0.125, 0.104, 0.082] }, { lay: 'clay', col: [0.195, 0.09, 0.057] }, { lay: 'slate', col: [0.115, 0.121, 0.127] }, { lay: 'thatch', col: [0.21, 0.17, 0.115] }, { lay: 'moss', col: [0.18, 0.096, 0.061] }];

// ---------------------------------------------------------------- the slopes a roof of modelled tiles lies on
// T: triangles [9 numbers]. -> [{ way: the axis it falls along (0 x, 2 z), s: to which side, k: how steep, d: its height at 0 on that axis, u0(v), u1(v): how far it
// reaches along the ridge at v, v0, v1: its top and foot along that axis }]
export function slopesOf(T) {
  const G = [[], [], [], []], out = []; let all = 0;
  for (const t of T) { const ux = t[3] - t[0], uy = t[4] - t[1], uz = t[5] - t[2], vx = t[6] - t[0], vy = t[7] - t[1], vz = t[8] - t[2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, A = Math.hypot(nx, ny, nz); if (ny < A * 0.25 || A < 1e-3) continue; const ax = Math.abs(nx) > Math.abs(nz) ? 0 : 2, h = ax ? nz : nx; if (Math.abs(h) < A * 0.25) continue; all += A; G[ax + (h > 0 ? 1 : 0)].push({ A, k: Math.abs(h) / ny, h: (t[ax] + t[ax + 3] + t[ax + 6]) / 3 * (h > 0 ? 1 : -1), y: (t[1] + t[4] + t[7]) / 3, t }); }
  G.forEach((g, gi) => {
    const ax = gi & 2, s = gi & 1 ? 1 : -1, sum = g.reduce((a, q) => a + q.A, 0); if (sum < all * 0.06) return; // (the flanks of the ribs are no slopes)
    const ks = g.slice().sort((a, b) => a.k - b.k); let c = 0, k = 1; for (const q of ks) { c += q.A; if (c > sum / 2) { k = q.k; break; } }
    // tiles of one slope share y + k h; another wing's lie apart
    let L = g.map(q => ({ ...q, d: q.y + k * q.h })).sort((a, b) => a.d - b.d); const P = []; for (let n = 0; n < 4 && L.length; n++) { let best = 0, i0 = 0, i1 = 0; for (let i = 0, j = 0, w = 0; j < L.length; j++) { w += L[j].A; while (L[j].d - L[i].d > 1.9) w -= L[i++].A; if (w > best) { best = w; i0 = i; i1 = j; } } if (best < all * 0.07) break; P.push(L.slice(i0, i1 + 1)); const lo = L[i0].d - 1.5, hi = L[i1].d + 1.5; L = L.filter(q => q.d < lo || q.d > hi); }
    for (const p of P) {
      const w = p.reduce((a, q) => a + q.A, 0); let mh = 0, my = 0, hh = 0, hy = 0; for (const q of p) { mh += q.h * q.A / w; my += q.y * q.A / w; } for (const q of p) { hh += (q.h - mh) ** 2 * q.A; hy += (q.h - mh) * (q.y - my) * q.A; } const kk = hh > 1e-6 ? -hy / hh : 0; if (kk < 0.3 || kk > 3.5) continue;
      const pts = []; let top = -1e9; for (const q of p) for (let i = 0; i < 9; i += 3) { const h = q.t[i + ax] * s, u = q.t[i + 2 - ax], y = q.t[i + 1]; pts.push([h, u]); top = Math.max(top, y + kk * h); }
      const d = lerp(my + kk * mh, top, 0.55), hull = hullOf(pts), v0 = Math.min(...pts.map(q => q[0])), v1 = Math.max(...pts.map(q => q[0])), at = (v, m) => { let r = m > 0 ? -1e9 : 1e9; for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length], lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]); if (v < lo - 1e-4 || v > hi + 1e-4) continue; const t = hi - lo < 1e-6 ? [a[1], b[1]] : [a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0])]; for (const u of t) r = m > 0 ? Math.max(r, u) : Math.min(r, u); } return r; };
      const in_ = v => clamp(v, v0 + 1.7, v1 - 1.7); out.push({ ax, s, k: kk, d, v0, v1, u0: v => at(in_(v), -1), u1: v => at(in_(v), 1), area: w / 2, n: p.length });
    }
  });
  // a low roof is one flat slab in the model (the farmhouse's side wing): it gets a little fall
  const F = T.map(t => [t, ...cross([t[3] - t[0], t[4] - t[1], t[5] - t[2]], [t[6] - t[0], t[7] - t[1], t[8] - t[2]])]).filter(([, x, y, z]) => { const A = Math.hypot(x, y, z); return y > A * 0.97 && A > all * 0.03; });
  if (F.length) { const ax = Math.abs(F[0][1]) > Math.abs(F[0][3]) ? 0 : 2, s = F[0][1 + ax] < 0 ? -1 : 1, col = i => F.flatMap(([t]) => [t[i], t[i + 3], t[i + 6]]), h = col(ax).map(v => v * s), u = col(2 - ax), k = 0.12, v0 = Math.min(...h), v1 = Math.max(...h), a = Math.min(...u), e = Math.max(...u); out.push({ ax, s, k, d: Math.max(...col(1)) + 1.2 + k * v0, v0, v1, u0: () => a, u1: () => e, area: (v1 - v0) * (e - a), n: F.length, deep: 2.4 }); }
  for (const S of out) for (const q of out) if (q.ax !== S.ax && q.v0 > 2) { const m = q.s * q.v0, { u0, u1 } = S; if (q.s < 0) S.u0 = v => Math.max(u0(v), m); else S.u1 = v => Math.min(u1(v), m); } // (a wing's ridge: the roof that runs into it ends there)
  return out;
}
function hullOf(P) { const p = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = l => { const h = []; for (const q of l) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop(); h.push(q); } h.pop(); return h; }; return [...half(p), ...half(p.reverse())]; }

// ---------------------------------------------------------------- the shell
// b: a farmkit.js Build; part: 'b' the walls, 'r' the roof; raw: the model's corners and colours (blds.js decode), split: where its roof begins, sc: how
// it is stretched; o: { id, roof: ROOFS, key }
export function shellOf(b, part, raw, split, sc, o) {
  const { pos, nor, vc, idx } = raw, a0 = part === 'r' ? split : 0, a1 = part === 'r' ? idx.length : split, tiles = [], id = o.id, R = ROOFS[o.roof], lime = LIME[id % 4]; let top = 0, high = 0; for (let i = 1; i < pos.length; i += 3) high = Math.max(high, pos[i] * sc[1]);
  for (let i = a0; i < a1; i += 3) {
    const v = idx[i] * 4, kind = kindOf(vc[v], vc[v + 1], vc[v + 2], vc[v + 3]), P = [], N = []; for (let j = 0; j < 3; j++) { const q = idx[i + j] * 3; P.push([pos[q] * sc[0], pos[q + 1] * sc[1], pos[q + 2] * sc[2]]); const n = [nor[q] / sc[0], nor[q + 1] / sc[1], nor[q + 2] / sc[2]], l = Math.hypot(...n) || 1; N.push([n[0] / l, n[1] / l, n[2] / l]); top = Math.max(top, P[j][1]); }
    if ((o.roof === 3 || o.key === 'nat:barn0') && P.every(p => p[1] > high - 3.4)) for (const p of P) p[1] -= o.key === 'nat:barn0' ? 2.6 : 1.3; // (the ridge beam lies under the sunken straw)
    if (kind === 'tile') { tiles.push(P.flat()); continue; } face(b, kind, P, N, { id, lime, part, key: o.key });
  }
  if (tiles.length) { const S = slopesOf(tiles); for (const [i, s] of S.entries()) slope(b, s, R, id * 7 + i, S); }
  return b;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function face(b, kind, P, N, o) {
  const n = unit(cross(sub(P[1], P[0]), sub(P[2], P[0]))); let U, V, col, lay, cu = 0, cv = 0;
  if (kind === 'plaster' || kind === 'stone') { // upright: along the wall and up it
    const flat = Math.abs(n[1]) > 0.8; U = flat ? [1, 0, 0] : unit([n[2], 0, -n[0]]); V = flat ? [0, 0, 1] : [0, -1, 0]; lay = kind; col = kind === 'stone' ? ROCK : o.lime; cu = o.id * 3.7 + Math.round(Math.atan2(n[0], n[2]) * 2) * 5.3; cv = o.id * 1.9;
  } else { // timber: along the longer of the two edges that stand most squarely on each other
    const E = [sub(P[1], P[0]), sub(P[2], P[1]), sub(P[0], P[2])], L = E.map(e => Math.hypot(...e) || 1e-3); let best = 9, k = 0; for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, c = Math.abs(dot(E[i], E[j])) / L[i] / L[j]; if (c < best) { best = c; k = L[i] > L[j] ? i : j; } }
    U = unit(E[k]); if (U[0] + U[1] * 1.01 + U[2] * 1.02 < 0) U = mul(U, -1); V = unit(cross(n, U)); const vs = P.map(p => dot(p, V)), mid = (Math.min(...vs) + Math.max(...vs)) / 2, wide = Math.max(...vs) - Math.min(...vs), h = hash(Math.round(mid * 3), Math.round(n[0] * 3 + n[2] * 7), Math.round(U[1] * 4) + o.id);
    lay = 'boards'; col = mul(kind === 'beam' ? OAK[(h * 3) | 0] : mix3(OAK[2], [0.2, 0.165, 0.13], h), 0.86 + 0.3 * h); cu = h * 31; cv = wide < 1.9 ? -mid + 8 * ((((h * 57) | 0) % 5 + 0.5) / 5) : h * 8; // (a beam is cut from one board: no seam runs down its middle)
  }
  // large faces are cut up, so that stains can lie on them: rain and soot under the eaves, earth thrown up at the foot
  const big = kind === 'plaster' ? 6.4 : kind === 'stone' ? 9 : 99, put = (p, m) => { const y = p[1], w = smooth(p[0] * 0.23 + p[2] * 0.19 + o.id, y * 0.2, 3), foot = clamp(1 - (y - 2) / (3 + 3 * w), 0, 1), c = kind === 'plaster' ? mix3(mul(col, 0.8 + 0.36 * w), [0.2, 0.175, 0.115], foot * 0.62) : kind === 'stone' ? mix3(mul(col, 0.82 + 0.3 * w), [0.13, 0.135, 0.07], foot * 0.4 * w) : mul(col, y < 3 ? 0.8 : 1); return b.vert(p[0], p[1], p[2], m[0], m[1], m[2], ...b.lay(lay, dot(p, U) + cu, dot(p, V) + cv), c, 1, b.flag(lay)); };
  const cut = (A, B, C, a, c, d, deep) => { const l = [Math.hypot(...sub(A, B)), Math.hypot(...sub(B, C)), Math.hypot(...sub(C, A))], m = Math.max(...l); if (m <= big || deep > 5) { b.tri(put(A, a), put(B, c), put(C, d)); return; } const h = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]; if (m === l[0]) { const M = h(A, B), k = h(a, c); cut(A, M, C, a, k, d, deep + 1); cut(M, B, C, k, c, d, deep + 1); } else if (m === l[1]) { const M = h(B, C), k = h(c, d); cut(A, B, M, a, c, k, deep + 1); cut(A, M, C, a, k, d, deep + 1); } else { const M = h(C, A), k = h(d, a); cut(A, B, M, a, c, k, deep + 1); cut(M, B, C, k, c, d, deep + 1); } };
  cut(P[0], P[1], P[2], N[0], N[1], N[2], 0);
}
// one slope of a roof: rows of tiles that sag a little between the rafters, each lying on the one below it; its eave has a thickness and a dark underside
function slope(b, S, R, seed, all) {
  const { ax, s, k, d, v0, v1 } = S, up = 1 / Math.hypot(1, k), nh = k * up, len = (v1 - v0) / up, rows = Math.max(3, Math.round(len / 3.1)), W = S.u1((v0 + v1) / 2) - S.u0((v0 + v1) / 2), cols = clamp(Math.round(W / 3.4), 3, 13), thick = R.lay === 'slate' ? 0.4 : 0.7, col = R.col;
  // a spot of it: t down it (0 the ridge .. 1 the eave), u along the ridge, out: over it
  const at = (v, u, out) => { const y = d - k * v + out * up, h = (v + out * nh) * s; return ax ? [u, y, h] : [h, y, u]; }, nn = (a, c) => { const n = [c, up, nh * s + a]; return ax ? n : [n[2], n[1], n[0]]; }, flip = (ax === 2) === (s > 0); // (which way round its corners run)
  const quad = (A, B, C, D) => flip ? b.quad(A, B, C, D) : b.quad(D, C, B, A), id = []; const sag = (t, f) => -0.5 * Math.sin(Math.PI * clamp(f, 0, 1)) * Math.sin(Math.PI * clamp(t * 0.85 + 0.12, 0, 1)) - 0.34 * smooth(f * 4 + seed, t * 3, 5);
  for (let j = 0; j <= rows; j++) { const t = j / rows, over = j === rows ? 0.55 : 0, v = lerp(v0, v1, t) + over * up, a = S.u0(v), e = S.u1(v), row = []; for (let i = 0; i <= cols; i++) { const f = i / cols, u = lerp(a, e, f), w = smooth(u * 0.21 + seed * 3, t * 3.4, 1), m = smooth(u * 0.1 + seed, t * 2.2, 2), g = clamp((w - 0.62) * 2.6, 0, 1) * (0.35 + 0.65 * t), c = mix3(mul(col, 0.74 + 0.5 * m), [0.105, 0.118, 0.052], g * 0.7), o = sag(t, f) + (j === rows ? -0.1 : 0), p = at(v, u, o), n = nn(0, 0); row.push([p, n, c, u, (v - v0) / up, 0.94 - 0.24 * (1 - t) * (j ? 0.4 : 1)]); } id.push(row); }
  const put = q => b.vert(...q[0], ...q[1], ...b.lay(R.lay, q[3] + seed * 3.3, q[4]), q[2], q[5], b.flag(R.lay)), V = id.map(r => r.map(put));
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) quad(V[j + 1][i], V[j + 1][i + 1], V[j][i + 1], V[j][i]);
  // the eave: the tiles' edge, dark under it, and the ends of the rafters
  const L = id[rows], dark = [0.035, 0.028, 0.022], under = L.map(([p, , c, u]) => { const q = ax ? [p[0], p[1] - thick, p[2] - s * 0.2] : [p[0] - s * 0.2, p[1] - thick, p[2]], n = ax ? [0, -0.3, s] : [s, -0.3, 0], r = ax ? [p[0], p[1] - thick * 0.6, p[2] - s * 2.6] : [p[0] - s * 2.6, p[1] - thick * 0.6 + k * 1.4, p[2]]; return [b.vert(...p, ...n, ...b.lay(R.lay, u, 0.3), c, 0.62, b.flag(R.lay)), b.vert(...q, ...n, ...b.lay(R.lay, u, 0.9), c, 0.3, b.flag(R.lay)), b.vert(...r, 0, -1, 0, ...b.lay('boards', u, 1), dark, 1, 0)]; });
  for (let i = 0; i < cols; i++) { quad(under[i][1], under[i + 1][1], under[i + 1][0], under[i][0]); quad(under[i][2], under[i + 1][2], under[i + 1][1], under[i][1]); }
  // the cut ends at the gables
  for (const e of [0, cols]) for (let j = 0; j < rows; j++) { const A = id[j][e], B = id[j + 1][e], dn = p => [p[0], p[1] - (S.deep || 0.8), p[2]], n = ax ? [e ? 1 : -1, 0, 0] : [0, 0, e ? 1 : -1], c = R.col, q = [A[0], B[0], dn(B[0]), dn(A[0])].map((p, i) => b.vert(...p, ...n, ...b.lay(R.lay, i * 0.2, i), c, i > 1 ? 0.3 : 0.6, b.flag(R.lay))); if (flip === !!e) b.quad(q[0], q[1], q[2], q[3]); else b.quad(q[0], q[3], q[2], q[1]); }
  // tiles that have slipped, some gone: a dark gap with the batten in it, the tile lying askew below
  if (R.lay !== 'thatch') for (let i = 0; i < 5; i++) {
    const t = 0.14 + 0.72 * hash(seed, i, 1), f = 0.1 + 0.8 * hash(seed, i, 2), v = lerp(v0, v1, t), u = lerp(S.u0(v), S.u1(v), f), o = sag(t, f) + 0.12, c = mul(col, 0.85 + 0.6 * hash(seed, i, 3)); if (all.some(q => q !== S && covers(q, S, v, u))) continue;
    const box = (dv, du, w, l, out, turn, cc, k0, f0, hi) => { const cs = Math.cos(turn), sn = Math.sin(turn), Q = [[-w, -l], [w, -l], [w, l], [-w, l]].map(([p, q]) => [p * cs - q * sn, p * sn + q * cs]), E = Q.map(([p, q]) => at(v + (dv + q) * up, u + du + p, o + out + hi)), n = nn(0, 0), I = E.map((p, i) => b.vert(...p, ...n, ...b.lay(R.lay, i % 3 ? 2 : 0, i > 1 ? 2.8 : 0), cc, k0, f0)); quad(I[3], I[2], I[1], I[0]); if (hi > 0.05) { const D = [2, 3].map(i => at(v + (dv + Q[i][1]) * up, u + du + Q[i][0], o - 0.1)), J = [I[3], I[2], b.vert(...D[0], ...n, ...b.lay(R.lay, 1, 1), cc, 0.3, f0), b.vert(...D[1], ...n, ...b.lay(R.lay, 1, 1), cc, 0.3, f0)]; quad(J[3], J[2], J[1], J[0]); } };
    if (i % 2) box(0, 0, 0.95, 1.35, 0, 0, [0.02, 0.017, 0.015], 1, 0, 0.02); box(i % 2 ? 1.5 + hash(seed, i, 5) : 0.2, (hash(seed, i, 6) - 0.5) * 0.9, 0.9, 1.35, 0.05, (hash(seed, i, 7) - 0.5) * 0.7, c, 1, b.flag(R.lay), 0.2);
  }
}
// does slope q lie over the spot (v, u) of S?
function covers(q, S, v, u) { const h = v * S.s, y = S.d - S.k * v, x = S.ax ? [u, h] : [h, u], V = (q.ax ? x[1] : x[0]) * q.s, U = q.ax ? x[0] : x[1]; return V > q.v0 && V < q.v1 && U > q.u0(V) && U < q.u1(V) && q.d - q.k * V > y + 0.2; }

// what the house stands on: a battered foot of field stone that goes down into the slope, flagstones on it
export function footOf(b, w, d, h, id) {
  const deep = 9, C = [[-1, 1], [1, 1], [1, -1], [-1, -1]], top = 0.55, y1 = -h - deep, out = 0.05 * (h + deep), F = b.flag('stone');
  C.forEach(([x0, z0], i) => { const [x1, z1] = C[(i + 1) % 4], L = x0 !== x1 ? w : d, n = Math.max(2, Math.round(L / 5)), nx = (z0 === z1 ? 0 : x0), nz = (z0 === z1 ? z0 : 0), rows = [[top, 0, 0.8], [top - 1.1, 0.06, 0.95], [-h * 0.8 - 0.6, 0.35, 0.72], [y1, 1, 0.4]].map(([y, q, k]) => { const r = []; for (let j = 0; j <= n; j++) { const t = j / n, px = lerp(x0, x1, t) * w / 2, pz = lerp(z0, z1, t) * d / 2, m = smooth(j * 0.8 + i * 9 + id, y * 0.3, 7); r.push(b.vert(px + nx * out * q + (nx ? 0 : lerp(x0, x1, t) * out * q), y, pz + nz * out * q + (nz ? 0 : lerp(z0, z1, t) * out * q), nx, 0.18, nz, ...b.lay('stone', L * t + i * 17, -y), mix3(mul(ROCK, 0.72 + 0.5 * m), [0.115, 0.125, 0.06], clamp((m - 0.45) * 1.6, 0, 0.6)), k, F)); } return r; }); for (let r = 0; r < 3; r++) for (let j = 0; j < n; j++) b.quad(rows[r + 1][j], rows[r + 1][j + 1], rows[r][j + 1], rows[r][j]); });
  const q = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, z]) => b.vert(x * w / 2, top, z * d / 2, 0, 1, 0, ...b.lay('stone', x * w / 2 + id * 5, z * d / 2), mul(ROCK, 0.8), 1, F)); b.quad(...q);
}
