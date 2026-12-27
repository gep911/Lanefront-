// Lanefront "next" renderer: what a shell throws out of the ground (2026-12-27: "craters are melted clay; add torn sod rims, stones, roots"). Real things, not a picture of them: lumps of earth and stones (the scans of the boulders, a few
// dozen triangles each: boulders.js) and sods, torn out whole, with their turf on top and their roots below. Sods hang over the lip of the crater and lie round it, some upside down; most of it all lies within
// one radius, on the side the blast went, ever smaller further out, half sunk in. They belong to their crater: as it grows over (craters.js) they sink and turn green, and are gone before it is.
// Five draws for the whole field; nothing is worked out but when a shell falls or a crater ages. View only.
import { Pool } from './rig.js';
import { Heap, LANDS, MODEL } from './stone.js';
import { poolEarth } from './boulders.js';
import { PIT_EARTH } from './craters.js';
import { rng } from './kit.js';

const CAP = 1100, SOD = 0, CLOD = 1, CHIP = 2;
// a sod, about 1 in radius: turf on top, torn round its edge, a hand's breadth of earth, roots hanging out of it
function sodGeometry() {
  const H = new Heap(300, MODEL), R = rng(5417), n = 9, rr = (a, b) => a + (b - a) * R(), one = [1, 1, 1], hay = [0, 0, 0], r = Array.from({ length: n }, () => rr(0.78, 1.14)), dir = i => { const a = (i + 0.3 * Math.sin(i * 2.7)) / n * 6.283185; return [Math.cos(a), Math.sin(a) * 0.78]; };
  const v = (x, y, z, nx, ny, nz, soft, c = one) => { const l = Math.hypot(nx, ny, nz) || 1; return H.vert(x, y, z, nx / l, ny / l, nz / l, 0, 0, 0, 0, 0, 0, 0, 0, c, soft, 0, 0, 0); };
  const mid = v(0.05, 0.27, -0.03, 0, 1, 0, 1), a = [], b = [], c = [], d = [], low = v(0, -0.55, 0, 0, -1, 0, 0.35);
  for (let i = 0; i < n; i++) { const [x, z] = dir(i), q = r[i], k = rr(0.62, 0.86); a.push(v(x * q * 0.66, 0.27 + rr(-0.1, 0.1), z * q * 0.66, x * 0.2, 1, z * 0.2, 1)); b.push(v(x * q * 1.03, 0.09 + rr(-0.07, 0.05), z * q * 1.03, x * 0.8, 1, z * 0.8, 0.8)); c.push(v(x * q * 1.02, 0.08, z * q * 1.02, x, 0.25, z, 0.35)); d.push(v(x * q * k, -0.42 + rr(-0.12, 0.1), z * q * k, x, -0.4, z, 0.35)); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; H.tri(mid, a[j], a[i]); H.tri(a[i], a[j], b[i]); H.tri(b[i], a[j], b[j]); H.tri(c[i], c[j], d[i]); H.tri(d[i], c[j], d[j]); H.tri(low, d[i], d[j]); }
  for (let i = 0; i < 24; i++) { const [x, z] = dir(rr(0, n)), rim = i < 16, q = rim ? rr(0.7, 1) : rr(0.1, 0.7), l = rim ? rr(0.08, 0.3) : rr(-0.18, 0.2), w = rr(0.03, 0.06), up = rim ? rr(-0.2, 0.22) : rr(0.36, 0.66), s = rr(-0.16, 0.16), P = (x1, y1, z1) => v(x1, y1, z1, x * 0.4, 1, z * 0.4, 0.96, hay), y0 = rim ? 0.12 : 0.18; H.tri(P(x * q - z * w, y0, z * q + x * w), P(x * q + z * w, y0, z * q - x * w), P(x * (q + l) - z * s, y0 + up, z * (q + l) + x * s)); } // (its blades, some hang over)
  for (let i = 0; i < 8; i++) { const [x, z] = dir(rr(0, n)), q = rr(0.6, 0.95), w = rr(0.026, 0.05), l = rr(0.3, 0.75), o = rr(0.05, 0.45), y = rr(-0.26, -0.02), s = rr(-0.3, 0.3), P = [[q, y], [q + o * 0.7, y - l * 0.45], [q + o, y - l]].map(([g, h], k) => [x * g - z * s * k * 0.5, h, z * g + x * s * k * 0.5]); for (let k = 0; k < 2; k++) { const p = P[k], e = P[k + 1], w1 = w * (k ? 0.7 : 1), w2 = w * (k ? 0.2 : 0.7), A = v(p[0] - z * w1, p[1], p[2] + x * w1, x, 0.3, z, 0.6), B = v(p[0] + z * w1, p[1], p[2] - x * w1, x, 0.3, z, 0.6), C = v(e[0] - z * w2, e[1], e[2] + x * w2, x, 0.3, z, 0.6), D = v(e[0] + z * w2, e[1], e[2] - x * w2, x, 0.3, z, 0.6); H.tri(A, B, C); H.tri(C, B, D); } }
  return H.geometry(true);
}
// o: grp, S, X, Z, hG(x, y): the ground's height, lift(x, z): how high a crater's lip stands over it; stones(land, v, kind): a pool of real stones (world.js); ctx: what the material needs; ground(x, y): the ground's colour there
export function createSoil(o) {
  const { X, Z, hG } = o, all = []; let pools = null, dirty = false;
  const make = () => { const m = poolEarth(o.ctx), P = (g, cap) => { const p = new Pool(o.grp, g, m, { cap }); p.begin(); return p; }; pools = { sod: P(sodGeometry(), 256), clod: [0, 1].map(v => o.stones(LANDS[0], v, 'clod', { cap: 256 }, m)), chip: {} }; };
  const chips = land => pools.chip[land] || (pools.chip[land] = o.stones(land, 0, 'chip', { cap: 160 })), shut = () => { pools.sod.end(); for (const p of pools.clod) p.end(); for (const k in pools.chip) pools.chip[k].end(); };
  const put = (kind, pit, x, y, s, yaw, lean, roll, sink, tone, land, col) => { if (all.length >= CAP) all.shift(); all.push({ kind, pit, x, y, s, yaw, lean, roll, sink, tone, li: Math.max(0, LANDS.indexOf(land)), land, col, end: 0.35 + Math.random() * 0.5, v: all.length & 1 }); dirty = true; };
  return {
    get dirty() { return dirty; }, touch() { dirty = true; }, clear() { all.length = 0; dirty = true; },
    ready(lands) { if (!pools) make(); pools.sod.begin(); for (const p of pools.clod) p.begin(); for (const l of lands) chips(l).begin(); shut(); }, // (all of it made before the battle, not at its first shell)
    // a shell has dug a crater of radius r at (x, y) (field px); pit: its entry in craters.js (its turn, its lip: pit.lip(angle) in radii, pit.long(angle): how much went that way; pit[8]: how far it has grown over)
    burst(x, y, r, k, land, pit) {
      const R = Math.random, rr = (a, b) => a + (b - a) * R(), tau = 6.283185, size = Math.min(1.25, 0.5 + r / 40), lip = pit && pit.lip || (() => 1), long = pit && pit.long || (() => 1), col = o.ground(x + r * 1.7, y), way = () => { let a = R() * tau; for (let i = 0; i < 5 && R() * 1.7 > long(a); i++) a = R() * tau; return a; };
      for (let i = all.length - 1; i >= 0; i--) { const q = all[i]; if (Math.hypot(q.x - x, q.y - y) < r * 0.98) all.splice(i, 1); } // (what lay there is thrown away or buried)
      const at = (a, d) => [x + Math.cos(a) * d, y + Math.sin(a) * d];
      // sods that still hang on the lip, half over the edge, turned down into the bowl
      const hang = Math.round((2 + r * 0.17) * (0.6 + 0.4 * k)); let a0 = R() * tau; for (let i = 0; i < hang; i++) { a0 += R() < 0.55 ? rr(0.12, 0.26) * 20 / r : rr(0.6, 2.2); const a = a0, s = rr(0.8, 2.0) * size, [px, py] = at(a, r * lip(a) * rr(0.95, 1.06)); // (two or three side by side, then none for a while)
        put(SOD, pit, px, py, s, -a, 0, rr(0.1, 0.5), -0.02, rr(0.05, 0.3), land, col); }
      // sods, lumps and stones round it: the big ones near, the small ones thrown far
      for (let i = 0, n = Math.round((1.5 + r * 0.16) * k + 1); i < n; i++) { const a = way(), d = r * (1.12 + R() * R() * 1.1 * (0.5 + 0.5 * long(a))), [px, py] = at(a, d), over = R() < 0.34; put(SOD, pit, px, py, rr(0.8, 1.7) * size * (1.25 - 0.35 * d / r), R() * tau, over ? 1.9 : rr(-0.3, 0.3), rr(-0.4, 0.4), over ? 0.1 : 0.02, rr(0, 0.3), land, col); }
      for (let i = 0, n = Math.round((6 + r * 0.8) * (0.45 + 0.55 * k)); i < n; i++) { const a = way(), q = Math.pow(R(), 1.7), d = r * lip(a) * (1.0 + q * 1.15 * (0.45 + 0.55 * long(a))), [px, py] = at(a, d), s = (0.4 + Math.pow(R(), 1.8) * 1.75) * size * (1.12 - 0.5 * q); put(CLOD, pit, px, py, s, R() * tau, rr(-0.5, 0.5), rr(-0.6, 0.6), 0.04, R() < 0.42 ? rr(0, 0.24) : rr(0.5, 1), land, col); }
      for (let i = 0, n = Math.round((2 + r * 0.2) * (0.5 + 0.5 * k)); i < n; i++) { const a = way(), q = R(), d = r * (i % 3 ? 0.98 + q * q * 1.3 : 0.5 + q * 0.42), [px, py] = at(a, d); put(CHIP, pit, px, py, (0.3 + Math.pow(R(), 2.4) * 1.25) * size, R() * tau, rr(-0.5, 0.5), rr(-0.5, 0.5), 0.12, 0, land, col); }
    },
    draw() {
      dirty = false; if (!all.length && !pools) return; if (!pools) make(); pools.sod.begin(); for (const p of pools.clod) p.begin(); for (const k in pools.chip) pools.chip[k].begin(); let n = 0; const D = 1.6;
      for (const q of all) {
        const g = q.pit ? q.pit[8] || 0 : 0; if (g >= q.end) continue; all[n++] = q; const old = g / q.end, s = q.s * (1 - 0.45 * old * old), h = hG(q.x, q.y), gx = (hG(q.x + D, q.y) - hG(q.x - D, q.y)) / (2 * D), gz = (hG(q.x, q.y + D) - hG(q.x, q.y - D)) / (2 * D), c = Math.cos(q.yaw), e = Math.sin(q.yaw), tz = Math.atan(gx * e + gz * c), tx = Math.atan(gx * c - gz * e), y = h + o.lift(X(q.x), Z(q.y)) - (q.sink + 0.75 * old * old) * s + 0.2, C = q.col;
        if (q.kind === CHIP) { const p = chips(q.land), t = PIT_EARTH[q.land]; p.put(X(q.x), y, Z(q.y), q.yaw, s, 0, 0, 0, t[0], t[1], t[2], 0, 0, (q.lean - tz) / 1.5708, 0, 1e5, q.roll + tx); continue; }
        (q.kind === SOD ? pools.sod : pools.clod[q.v]).put(X(q.x), y, Z(q.y), q.yaw, s, q.tone, q.li, old, C[0], C[1], C[2], 0, 0, (q.lean - tz) / 1.5708, 0, 1e5, q.roll + tx);
      }
      all.length = n; shut();
    },
    stats: () => ({ pieces: all.length })
  };
}
