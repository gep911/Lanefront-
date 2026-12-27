// Lanefront "next" renderer: the forms of the boulders, worked out finely (numbers only, nothing of three.js). A boulder is a worn block: planes
// that meet in rounded edges, swells the weather left, its beds (hard ones stand out, soft ones are worn back), faces broken along flat facets, cracks that
// run right through it, corners struck off (fresh stone), a foot worn back over the ground, and what lies on it: cushions of moss, snow, blown sand.
// It is a height over every way one can look from its middle, so all of it fits one square picture: the way (u, v) looks is wayOf(). boulders.js bakes
// that into two small pictures (how it faces, its paint) and lays them over a mesh of few triangles.
export const N = 256; // (px a side of one stone's picture)
const LOW = Math.cos(2.18); // (the lowest way it looks: 125 degrees from straight up; the rest lies in the ground)
const lim = (v, a, b) => v < a ? a : v > b ? b : v, ss = (a, b, v) => { const t = lim((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dice = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// a way from a place in the picture (u, v: -1..1): the square is pressed into a disc, the disc onto a ball, equal areas all over
export function wayOf(u, v, o) {
  let r, a; if (u * u >= v * v) { r = u; a = u ? 0.785398 * v / u : 0; } else { r = v; a = 1.570796 - 0.785398 * u / v; }
  const y = 1 - r * r * (1 - LOW), k = Math.sqrt(Math.max(0, 1 - y * y)) * (r < 0 ? -1 : 1); o[0] = Math.cos(a) * k; o[1] = y; o[2] = Math.sin(a) * k; return o;
}
// ---------------------------------------------------------------- noise
const LAT = (() => { const R = dice(7741), a = new Float32Array(4096); for (let i = 0; i < 4096; i++) a[i] = R(); return a; })();
function vn(x, y, z) { // 0..1
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let a = x - i, b = y - j, c = z - k; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c);
  const i0 = i & 15, i1 = (i + 1) & 15, j0 = (j & 15) << 4, j1 = ((j + 1) & 15) << 4, k0 = (k & 15) << 8, k1 = ((k + 1) & 15) << 8, L = LAT;
  const p = L[i0 + j0 + k0], q = L[i0 + j1 + k0], r = L[i0 + j0 + k1], s = L[i0 + j1 + k1], e = p + (L[i1 + j0 + k0] - p) * a, f = q + (L[i1 + j1 + k0] - q) * a, g = r + (L[i1 + j0 + k1] - r) * a, h = s + (L[i1 + j1 + k1] - s) * a;
  const m = e + (f - e) * b; return m + (g + (h - g) * b - m) * c;
}
const fbm = (x, y, z) => vn(x, y, z) * 0.55 + vn(x * 2.03 + 5.1, y * 2.03 + 1.7, z * 2.03 + 8.3) * 0.29 + vn(x * 4.1 + 2.9, y * 4.1 + 6.1, z * 4.1 + 3.3) * 0.16;
// the nearest of many scattered points: [how far, how far the next one is, its number 0..1, the way to it]
const C = new Float32Array(6);
function cells(x, y, z) {
  const i0 = Math.floor(x - 0.5), j0 = Math.floor(y - 0.5), k0 = Math.floor(z - 0.5); let d1 = 9, d2 = 9; // (the eight cells close by: where a ninth would be nearer the stone has one more broken edge)
  for (let k = k0; k < k0 + 2; k++) for (let j = j0; j < j0 + 2; j++) for (let i = i0; i < i0 + 2; i++) {
    const h = ((i & 15) + ((j & 15) << 4) + ((k & 15) << 8)), dx = i + 0.1 + LAT[h] * 0.8 - x, dy = j + 0.1 + LAT[(h + 1571) & 4095] * 0.8 - y, dz = k + 0.1 + LAT[(h + 2963) & 4095] * 0.8 - z, d = dx * dx + dy * dy + dz * dz;
    if (d < d1) { d2 = d1; d1 = d; C[2] = LAT[(h + 777) & 4095]; C[3] = dx; C[4] = dy; C[5] = dz; } else if (d < d2) d2 = d;
  }
  C[0] = Math.sqrt(d1); C[1] = Math.sqrt(d2); return C;
}
// ---------------------------------------------------------------- the lands' stone
// round: how worn its edges are (small: very), swell: how uneven, beds: how strongly it stands in beds, thick: how thick those are, facet: how much it breaks along flat
// faces, cracks: how many, under: how far its foot is worn back, moss: how much lies on it, deep: how thick, lichen: how many spots, holes: what the wind has bored
const LAND = [
  { round: 14, swell: 1.1, beds: 1.1, thick: [0.12, 0.36], facet: 0.62, cracks: 2, under: 0.1, moss: 0.42, deep: 0.035, lichen: 30, holes: 0 }, // Humanity: a pale layered stone
  { round: 10, swell: 1.25, beds: 0.3, thick: [0.3, 0.6], facet: 0.5, cracks: 2, under: 0.12, moss: 0.74, deep: 0.055, lichen: 22, holes: 0 }, // Elves: round granite under moss
  { round: 21, swell: 0.75, beds: 0.75, thick: [0.08, 0.32], facet: 0.72, cracks: 3, under: 0.06, moss: 1, deep: 0.12, lichen: 9, holes: 0 }, // Dwarfs: dark splintered slate under snow
  { round: 12, swell: 1.1, beds: 1.55, thick: [0.07, 0.26], facet: 0.35, cracks: 2, under: 0.24, moss: 0.17, deep: 0.015, lichen: 8, holes: 1 } // Orcs: red sandstone, cut by the wind
];
// [half its length, its height over its middle, half its depth, how high its middle lies over the ground]: 0 split in two, 1 long and low, its beds aslant, 2 tall, 3 a small stone
const FORM = [[1.0, 0.72, 0.84, 0.34], [1.16, 0.5, 0.82, 0.26], [0.76, 0.98, 0.72, 0.42], [0.96, 0.72, 0.8, 0.1]];
const made = new Map();
export function rockForm(li, v) {
  const key = li * 4 + v; if (made.has(key)) return made.get(key);
  const K = LAND[li], [a, h, c, yc] = FORM[v], R = dice(4001 + li * 97 + v * 13), rr = (p, q) => p + (q - p) * R(), small = v === 3, pl = [];
  const plane = (az, el, k, box) => { const e = Math.cos(el), x = Math.cos(az) * e, y = Math.sin(el), z = Math.sin(az) * e; pl.push([x, y, z, k * (box ? Math.pow(Math.pow(Math.abs(x) * a, 1.45) + Math.pow(Math.abs(z) * c, 1.45), 1 / 1.45) + Math.abs(y) * h * 0.55 : Math.sqrt(x * x * a * a + y * y * h * h + z * z * c * c))]); };
  const a0 = rr(-0.3, 0.3), n = small ? 5 : 5 + (R() < 0.5 ? 1 : 0); for (let i = 0; i < n; i++) plane(a0 + i / n * 6.283 + rr(-0.3, 0.3), rr(-0.06, 0.26), rr(0.86, 1.02), true);
  const a1 = R() * 6.283; for (let i = 0; i < 5; i++) plane(a1 + i * 1.257 + rr(-0.45, 0.45), rr(0.5, 1.02), rr(0.86, 1.04)); plane(R() * 6.283, rr(1.22, 1.48), rr(0.86, 0.98)); if (small) for (let i = 0; i < 4; i++) plane(R() * 6.283, rr(-1.2, -0.5), rr(0.8, 1));
  // its beds: [where one ends, how far it stands out, its tone, how much of the land's other stone]
  const tilt = v === 1 ? rr(0.34, 0.5) : rr(0.06, 0.2), way = R() * 6.283, ax = [Math.sin(tilt) * Math.cos(way), Math.cos(tilt), Math.sin(tilt) * Math.sin(way)], beds = []; { let s = -1.6, soft = false; while (s < 1.6) { s += soft ? rr(0.045, 0.09) : rr(...K.thick); beds.push([s, soft ? rr(-1.1, -0.6) : rr(-0.15, 0.7), rr(-0.5, 0.5) - (soft ? 0.25 : 0), soft ? rr(0, 0.5) : R() < 0.4 ? rr(0.5, 1) : 0]); soft = !soft && R() < 0.5; } }
  // cracks: [the plane, how wide, how deep, a step between its two sides, where they gape]
  const cracks = []; { const m = small ? 1 : K.cracks; for (let i = 0; i < m; i++) { const w = R() * 6.283, up = i === 1 ? rr(0.7, 1.2) : rr(-0.35, 0.35), e = Math.cos(up); cracks.push([Math.cos(w) * e, Math.sin(up), Math.sin(w) * e, rr(-0.42, 0.42), rr(0.028, 0.05), rr(0.09, 0.2), rr(-0.03, 0.03), R() * 9, 0.3]); } }
  if (v === 0) { const w = rr(-0.45, 0.45); cracks.unshift([Math.cos(w), rr(0.02, 0.16), Math.sin(w), rr(0.04, 0.16), 0.085, 0.6, 0.07, 3.3, 0]); }
  // corners struck off: flat planes a little inside it; how deep each goes is found from a coarse look all round
  const o = [0, 0, 0], chips = []; for (let i = 0, m = small ? 2 : 5; i < m; i++) { const w = R() * 6.283, e = rr(-0.1, 0.85), x = Math.cos(w) * Math.cos(e), y = Math.sin(e), z = Math.sin(w) * Math.cos(e); chips.push([x, y, z, 0, rr(0.05, 0.15)]); }
  const base = d => { let r = 1.7; for (const p of pl) { const q = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (q > 0.02 && p[3] / q < r) r = p[3] / q; } return r; };
  for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) { wayOf(i / 19.5 - 1, j / 19.5 - 1, o); const r = base(o); for (const q of chips) q[3] = Math.max(q[3], (q[0] * o[0] + q[1] * o[1] + q[2] * o[2]) * r); }
  const spots = []; for (let i = 0; i < K.lichen; i++) { const w = i % 3 && spots.length ? spots[spots.length - 1][3] + rr(-0.5, 0.5) : R() * 6.283, e = rr(-0.05, 1.3), r = base([Math.cos(w) * Math.cos(e), Math.sin(e), Math.sin(w) * Math.cos(e)]); spots.push([Math.cos(w) * Math.cos(e) * r, Math.sin(e) * r, w, w, Math.sin(w) * Math.cos(e) * r, 0.035 + 0.13 * R() * R(), R() < 0.6 ? 1 : -1]); }

  const M = N * N, H = new Float32Array(M), W = new Float32Array(M * 3), P = new Float32Array(M * 3), tone = new Float32Array(M), band = new Float32Array(M), fresh = new Float32Array(M), gap = new Float32Array(M), cov = new Float32Array(M), spot = new Float32Array(M), d = [0, 0, 0], up = ax;
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    wayOf((i + 0.5) / N * 2 - 1, (j + 0.5) / N * 2 - 1, d); const [dx, dy, dz] = d; W[k * 3] = dx; W[k * 3 + 1] = dy; W[k * 3 + 2] = dz;
    // the worn block
    let r0 = 1.7, sum = 0, nx = 0, ny = 0, nz = 0; const kk = K.round * (0.5 + 1.5 * vn(dx * 2 + 7, dy * 2, dz * 2 + li)); for (const p of pl) { const q = p[0] * dx + p[1] * dy + p[2] * dz; if (q > 0.02 && p[3] / q < r0) r0 = p[3] / q; }
    for (const p of pl) { const q = p[0] * dx + p[1] * dy + p[2] * dz; if (q < 0.02) continue; const e = p[3] / q - r0; if (e * kk > 7) continue; const w = Math.exp(-kk * e); sum += w; nx += p[0] * w; ny += p[1] * w; nz += p[2] * w; }
    let r = sum ? r0 - Math.log(sum) / kk : r0; { const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; }
    const x = dx * r, y = dy * r, z = dz * r, Y = y + yc; if (Y < -0.5 && !small) { H[k] = r; tone[k] = 0.5; continue; } // (deep in the ground)
    r += ((fbm(x * 1.5 + 3, y * 1.5 + v * 5, z * 1.5 + li * 3) - 0.5) * 0.24 + (fbm(x * 4.4, y * 4.4 + 9, z * 4.4) - 0.5) * 0.075) * K.swell;
    // broken along flat faces, two sizes
    let t = 0; { const q = cells(x * 2.3 + 11, y * 2.3 + v * 7, z * 2.3 + li * 5), i1 = q[2], f = (q[3] * (i1 - 0.5) * 2 + q[4] * (((i1 * 7.3) % 1) - 0.5) * 2 + q[5] * (((i1 * 13.7) % 1) - 0.5) * 2) * 0.13 + (i1 - 0.5) * 0.05; r += f * K.facet; t += (i1 - 0.5) * 0.4 * K.facet; const e = q[1] - q[0]; if (e < 0.09) gap[k] = (1 - e / 0.09) * 0.32 * ss(0.4, 0.7, vn(x * 2 + 4, y * 2, z * 2)); }
    { const q = cells(x * 6.4 + 3, y * 6.4, z * 6.4 + v), i1 = q[2], w = ss(0.35, 0.65, vn(x * 2.6, y * 2.6 + 3, z * 2.6 + 8)); r += ((i1 - 0.5) * 0.028 + (q[3] * (i1 - 0.5) + q[4] * (((i1 * 7.3) % 1) - 0.5) + q[5] * (((i1 * 13.7) % 1) - 0.5)) * 0.07) * K.facet * w; t += (i1 - 0.5) * 0.25 * w; }
    // its beds, on its sides
    const flat = Math.abs(nx * up[0] + ny * up[1] + nz * up[2]), side = ss(0.93, 0.6, flat), s = x * up[0] + y * up[1] + z * up[2] + (fbm(x * 1.2 + 6, y * 0.6, z * 1.2) - 0.5) * 0.2 + (vn(x * 5, y * 5, z * 5 + 4) - 0.5) * 0.02;
    { let b = 0; while (b < beds.length - 1 && beds[b][0] < s) b++; const B = beds[b], A = beds[Math.max(0, b - 1)], D = beds[Math.min(beds.length - 1, b + 1)], lo = s - (b ? beds[b - 1][0] : -9), hi = B[0] - s, f0 = lim(0.5 + lo / 0.036, 0, 1), f1 = lim(0.5 + hi / 0.036, 0, 1), out = lo < hi ? A[1] + (B[1] - A[1]) * f0 : D[1] + (B[1] - D[1]) * f1, near = Math.min(lo, hi), gate = ss(0.3, 0.62, vn(x * 2.2 + b * 3, b * 1.7, z * 2.2)); // (gate: a joint does not gape all round)
      const lip = Math.exp(-near / 0.028) * gate; r += K.beds * side * (out * 0.042 - lip * 0.05); t += (B[2] + (vn(x * 1.5, s * 26, z * 1.5) - 0.5) * 0.5) * 0.75 * (0.35 + 0.65 * side) * Math.min(1, K.beds + 0.25); band[k] = B[3] * (0.3 + 0.7 * side); gap[k] = Math.max(gap[k], lip * side * 0.75 * Math.min(1, K.beds)); }
    if (K.holes) { const q = cells(x * 3.1 + 5, y * 4.2, z * 3.1), w = ss(0.5, 0.72, vn(x * 1.6 + 2, y * 1.6, z * 1.6 + 5)) * side, e = ss(0.42, 0.12, q[0]) * w; r -= e * 0.1; gap[k] = Math.max(gap[k], e * 0.7); }
    // cracks right through it
    for (const q of cracks) {
      const e = x * q[0] + y * q[1] + z * q[2] - q[3] + (vn(x * 2.6 + q[7], y * 2.6, z * 2.6) - 0.5) * 0.17 + (vn(x * 8 + q[7], y * 8, z * 8) - 0.5) * 0.035, m = Math.abs(e); r += q[6] * lim(e / 0.03, -1, 1) * 0.5; if (m > q[4] * 1.6) continue;
      const w = q[4] * (q[8] ? 0.25 + 1.1 * ss(q[8], 0.75, vn(x * 1.8 + q[7], y * 1.8 + 5, z * 1.8)) : 0.7 + 0.5 * ss(-0.1, 0.9, Y)); if (m < w) { const f = 1 - m / w, g = Math.pow(f, 0.7); r -= q[5] * g * (w / q[4]); gap[k] = Math.max(gap[k], Math.min(1, f * 1.8)); }
    }
    // corners struck off
    for (const q of chips) { const e = q[0] * dx + q[1] * dy + q[2] * dz; if (e < 0.1 || (q[3] - q[4]) / e - 0.02 > r) continue; const rc = (q[3] - q[4]) / e + (vn(x * 7, y * 7, z * 7 + q[4] * 90) - 0.5) * 0.035; if (rc < r) { fresh[k] = Math.max(fresh[k], ss(0, 0.03, r - rc)); gap[k] *= 0.5; r = rc + (r - rc) * 0.08; t = t * 0.4 + 0.12; } }
    r *= 1 - K.under * ss(0.5, 0.02, Y) * ss(0.9, 0.3, Math.abs(dy)); r += (vn(x * 21, y * 21, z * 21) - 0.5) * 0.012;
    H[k] = Math.max(0.16, r); tone[k] = 0.5 + t * 0.62 + (fbm(x * 2.1 + 9, y * 2.1, z * 2.1 + 2) - 0.5) * 0.7; let sp = 0; for (const q of spots) { const e = (x - q[0]) ** 2 + (y - q[1]) ** 2 + (z - q[4]) ** 2; if (e > q[5] * q[5] * 2.6) continue; const f = Math.sqrt(e) / q[5] + (fbm(x * 17, y * 17, z * 17) - 0.5) * 1.5; if (f < 1) { const m = ss(1, 0.86, f) * (0.62 + 0.38 * ss(0.3, 0.85, f)); if (m > Math.abs(sp)) sp = m * q[6]; } } spot[k] = sp;
  }
  const blur = (S, rad) => { const T = new Float32Array(M), O = new Float32Array(M), q = 1 / (2 * rad + 1), c = i => i < 0 ? 0 : i > N - 1 ? N - 1 : i; for (let j = 0; j < N; j++) { let s = 0; const o = j * N; for (let i = -rad; i <= rad; i++) s += S[o + c(i)]; for (let i = 0; i < N; i++) { T[o + i] = s * q; s += S[o + c(i + rad + 1)] - S[o + c(i - rad)]; } } for (let i = 0; i < N; i++) { let s = 0; for (let j = -rad; j <= rad; j++) s += T[c(j) * N + i]; for (let j = 0; j < N; j++) { O[j * N + i] = s * q; s += T[c(j + rad + 1) * N + i] - T[c(j - rad) * N + i]; } } return O; };
  const nrm = new Float32Array(M * 3), face = S => { for (let k = 0; k < M; k++) { P[k * 3] = W[k * 3] * S[k]; P[k * 3 + 1] = W[k * 3 + 1] * S[k]; P[k * 3 + 2] = W[k * 3 + 2] * S[k]; } for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, l = (i ? k - 1 : k) * 3, q = (i < N - 1 ? k + 1 : k) * 3, u = (j ? k - N : k) * 3, w = (j < N - 1 ? k + N : k) * 3, ax = P[q] - P[l], ay = P[q + 1] - P[l + 1], az = P[q + 2] - P[l + 2], bx = P[w] - P[u], by = P[w + 1] - P[u + 1], bz = P[w + 2] - P[u + 2]; let x = by * az - bz * ay, y = bz * ax - bx * az, z = bx * ay - by * ax; const m = Math.hypot(x, y, z) || 1, g = x * W[k * 3] + y * W[k * 3 + 1] + z * W[k * 3 + 2] < 0 ? -1 / m : 1 / m; nrm[k * 3] = x * g; nrm[k * 3 + 1] = y * g; nrm[k * 3 + 2] = z * g; } };
  // what lies on it: on what looks up and in its hollows, in cushions with a round edge; snow fills the cracks, moss grows in them
  const wide = blur(H, 7), soft = blur(H, 3), deep = K.deep; face(soft);
  for (let k = 0; k < M; k++) {
    const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2], u = nrm[k * 3 + 1], q = fbm(x * 2.4 + 1, y * 2.4 + 4, z * 2.4 + v), f = vn(x * 11, y * 11, z * 11), hollow = lim((wide[k] - H[k]) * 5, -0.3, 0.4);
    const c = li === 2 ? ss(0.42, 0.56, u + (q - 0.5) * 0.7 + (f - 0.5) * 0.16 + hollow * 0.4) : li === 3 ? ss(0.62, 0.86, u + (q - 0.5) * 0.9 + hollow) * 0.85 : ss(0.5 + (1 - K.moss) * 0.26, 0.6 + (1 - K.moss) * 0.26, u * 0.42 + q * 0.62 + (f - 0.5) * 0.2 + hollow * 0.55 + (nrm[k * 3] * 0.6 + nrm[k * 3 + 2] * 0.8 < -0.2 ? 0.09 : 0) + ss(0.4, 0, y + yc) * 0.1);
    cov[k] = c; const fill = li === 2 ? 0.92 : 0.45; H[k] += (soft[k] - H[k]) * c * fill + c * deep * (li === 2 ? 0.75 + 0.5 * q : 0.45 + 0.9 * f * q);
  }
  face(H);
  // how far each spot stands out of what is round it: worn edges, hollows, the shade in the cracks
  const b1 = blur(H, 2), b2 = blur(H, 6), b3 = blur(H, 18), A = new Uint8Array(M * 4), B = new Uint8Array(M * 4);
  for (let k = 0; k < M; k++) {
    const x = nrm[k * 3], y = nrm[k * 3 + 1], z = nrm[k * 3 + 2], e = 1 / Math.sqrt(Math.max(1e-4, 2 * (1 + y))), out = (H[k] - b1[k]) * 7 + (H[k] - b2[k]) * 3.4, sink = Math.max(0, b1[k] - H[k]) * 6 + Math.max(0, b2[k] - H[k]) * 5 + Math.max(0, b3[k] - H[k]) * 2.2, q = k * 4;
    A[q] = lim(0.5 + x * e * 0.5, 0, 1) * 255 + 0.5; A[q + 1] = lim(0.5 + z * e * 0.5, 0, 1) * 255 + 0.5; A[q + 2] = lim(0.5 + out, 0, 1) * 255; A[q + 3] = lim(1 - sink - gap[k] * 0.55 * (1 - cov[k] * 0.8), 0.04, 1) * 255; // (the way it faces, in two numbers: Lambert's projection from straight up)
    B[q] = lim(tone[k], 0, 1) * 255; B[q + 1] = lim(band[k], 0, 1) * 255; B[q + 2] = cov[k] * 255; B[q + 3] = lim(0.5 + 0.5 * (fresh[k] > 0.05 ? fresh[k] : 0) * (1 - cov[k]) - 0.5 * Math.max(0, -spot[k]) - (spot[k] > 0 ? 0.25 * spot[k] : 0), 0, 1) * 255;
  }
  const out = { P, H, nrm, A, B, yc, cov }; made.set(key, out); return out;
}
// a spot of its skin at (u, v), 0..1: into o [x, y, z, its normal]
export function skinAt(F, u, v, o) {
  const x = lim(u * N - 0.5, 0, N - 1.001), y = lim(v * N - 0.5, 0, N - 1.001), i = x | 0, j = y | 0, a = x - i, b = y - j, k = (j * N + i) * 3, e = k + 3, f = k + N * 3, g = f + 3;
  for (let c = 0; c < 3; c++) { o[c] = (F.P[k + c] * (1 - a) + F.P[e + c] * a) * (1 - b) + (F.P[f + c] * (1 - a) + F.P[g + c] * a) * b; o[c + 3] = (F.nrm[k + c] * (1 - a) + F.nrm[e + c] * a) * (1 - b) + (F.nrm[f + c] * (1 - a) + F.nrm[g + c] * a) * b; }
  return o;
}
// ---------------------------------------------------------------- craters
// What a shell leaves, seen from above (craters.js lays it on the dug ground). A crater is a hole broken into soil (2026-12-27: "walls hang like pleated cloth, no clods, strata, roots"): a level floor, a wall
// cut through the ground, never drawn in streaks towards the middle: under the turf a dark bed of humus, now thick, now thin, with torn roots in it, below it pale earth in level beds, broken up into blocks, stones in it, and
// at its foot what has crumbled down. In three places the side has slid in; the lip has bitten-out corners and no two heaps on it are as high; it is low on one side. Clods lie on it and behind it, ever smaller further out,
// and the ground beyond stays as it was: only so a field of them reads as rings and not as a skin of lumps. Every clod is set down by itself, broken along flat faces. One unit is the crater's radius; the picture reaches OUT of them.
// S: how it slopes along x and y (0.5 level), how far it stands out of what is round it, how much of the ground it covers. T: its tone (dark and moist .. dry and pale), soot, height (0.4 the ground's), and what it is: 0 humus, 0.4 earth, 1 stone (earth in the middle: between a stone and the earth round it the picture passed through humus, and every pebble had a line drawn round it)
export const OUT = 2.1, STEEP = 1.6, PIT_N = 384, DEEP = 0.31;
// lumps: the ground breaks into them, blocks with cracks between, never in streaks. Into B: how far from its edge, a number of its own
const B = new Float32Array(2), lumps = (x, y, z) => { const i0 = Math.floor(x), j0 = Math.floor(y); let d1 = 9, d2 = 9, id = 0; for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) { const h = ((i & 15) + ((j & 15) << 4) + z * 256) & 4095, dx = i + 0.08 + LAT[h] * 0.84 - x, dy = j + 0.08 + LAT[(h + 1571) & 4095] * 0.84 - y, d = dx * dx + dy * dy; if (d < d1) { d2 = d1; d1 = d; id = LAT[(h + 777) & 4095]; } else if (d < d2) d2 = d; } B[0] = Math.sqrt(d2) - Math.sqrt(d1); B[1] = id; };
export const craterSide = v => dice(9001 + v * 57)() * 6.283; // (the way most of its earth went: world.js heaps the ground up on that side)
export function craterForm(v) { // (v 3: for the great ones, as wide as a house: the same lumps and clods are smaller in it, and more)
  const BIG = v === 3 ? 1.75 : 1, N = PIT_N, R = dice(9001 + v * 57), rr = (p, q) => p + (q - p) * R(), M = N * N, H = new Float32Array(M), cov = new Float32Array(M), tone = new Float32Array(M), soot = new Float32Array(M), stone = new Float32Array(M), bed = new Float32Array(M), px = N / (2 * OUT), o = v * 31;
  const side = R() * 6.283, ph = Array.from({ length: 8 }, () => R() * 6.283), long = a => Math.max(0.3, 1 + 0.55 * Math.cos(a - side) + 0.2 * Math.sin(2 * a + ph[3]) + 0.12 * Math.sin(5 * a + ph[4])); // (long: how much of the earth went that way)
  const way = (a, b) => { a -= b; return a - Math.round(a / 6.283185) * 6.283185; }, FL = 0.33;
  // (bites: where a piece of the lip has broken away the outline steps back)
  const bites = Array.from({ length: 6 }, () => [R() * 6.283, rr(0.12, 0.36), rr(0.04, 0.12)]), wob = a => { let w = 0.97 + 0.05 * Math.sin(2 * a + ph[6]) + 0.045 * Math.sin(3 * a + ph[0]) + 0.03 * Math.sin(5 * a + ph[1]) + 0.02 * Math.sin(9 * a + ph[2]); for (const b of bites) { const d = Math.abs(way(a, b[0])) / b[1]; if (d < 1) w += b[2] * Math.min(1, (1 - d) * 3); } return w; };
  // the slow swells, worked out on a coarse grid
  const G = 129, F = [[1.7, 0], [4.4, 4], [10.5, 8]].map(([f, z]) => { const g = new Float32Array(G * G); for (let j = 0, k = 0; j < G; j++) for (let i = 0; i < G; i++, k++) g[k] = fbm((i / (G - 1) * 2 - 1) * OUT * f + o, (j / (G - 1) * 2 - 1) * OUT * f, v + z); return g; });
  const at = (F, i, j) => { const x = i / N * (G - 1), y = j / N * (G - 1), a = x | 0, b = y | 0, p = x - a, q = y - b, k = b * G + a; return (F[k] * (1 - p) + F[k + 1] * p) * (1 - q) + (F[k + G] * (1 - p) + F[k + G + 1] * p) * q; };
  const rays = Array.from({ length: 11 }, (_, i) => { const a = side + (R() + R() - 1) * (i < 7 ? 1.9 : 3.3); return [Math.cos(a), Math.sin(a), rr(0.025, 0.07), rr(1.4, 1.62) + 0.3 * R() * long(a), rr(0.55, 0.95), a]; });
  const slides = Array.from({ length: 3 }, () => [R() * 6.283, rr(0.2, 0.42), rr(0.5, 0.72)]), gaps = Array.from({ length: 3 }, () => [side + 3.1416 + rr(-1.7, 1.7), rr(0.18, 0.42), rr(0.55, 0.9)]); // (where the side has slid in: the way, how broad, how far down; where the crest is broken through)
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    const x = ((i + 0.5) / N * 2 - 1) * OUT, y = ((j + 0.5) / N * 2 - 1) * OUT, r = Math.sqrt(x * x + y * y); if (r > OUT) continue;
    const a = Math.atan2(y, x), cx = x / (r || 1), cy = y / (r || 1), n1 = at(F[0], i, j), n2 = at(F[1], i, j), n3 = at(F[2], i, j), L = long(a), q = r / (wob(a) + (n1 - 0.5) * 0.2 + (n2 - 0.5) * 0.1 + (n3 - 0.5) * 0.05);
    let ray = 0; if (q > 0.95) for (const g of rays) { const d = cx * g[0] + cy * g[1]; if (d < 0.8) continue; const w = Math.abs(cx * g[1] - cy * g[0]) + (n2 - 0.5) * 0.08, e = Math.exp(-((w / (g[2] * (0.6 + 0.4 * q))) ** 2)) * ss(g[3], g[3] * 0.62, q) * g[4]; if (e > ray) ray = e; }
    let lip = 0.03 + 0.12 * Math.max(0, 0.35 + 0.65 * L) * ss(0.3, 0.66, n2); for (const g of gaps) { const d = way(a, g[0]) / g[1]; lip *= 1 - g[2] * Math.exp(-d * d); } // (never one even roll: heaps, and gaps between them)
    const u = lim((q - FL) / (1 - FL), 0, 1), cut = 0.27 * ss(0, 0.62, u) + 0.45 * ss(0.3, 0.92, u) + 0.28 * ss(0.84, 0.985, u); // (cut: how high up the wall this is, 0 .. 1)
    // (seen from aside a steep wall is as tall as it is wide in the picture: whatever is drawn on it is squeezed towards the middle, or it hangs down the wall in streaks. So its lumps lie in turns and in steps along the slope)
    let e1 = 0.4, id1 = 0.5, e2 = 0.4, id2 = 0.5, g2 = n2, g3 = n3; if (q > 0.38 && q < 1) { const w = a / 6.283185 + 0.5, S = Math.log(q) + 1.05 * cut; lumps(w * (BIG > 1 ? 80 : 48) + (n2 - 0.5) * 1.6, S * (BIG > 1 ? 12.7 : 7.64) + (n3 - 0.5) * 1.2 + 64, v); e1 = B[0]; id1 = B[1]; lumps(w * (BIG > 1 ? 176 : 112) + (n3 - 0.5) * 2, S * (BIG > 1 ? 28 : 17.8) + (n2 - 0.5) * 2 + 64, v + 5); e2 = B[0]; id2 = B[1]; g2 = vn(w * 32, S * 5.1 + 64, v + 2.5); g3 = vn(w * 80, S * 12.7 + 64, v + 7.5); }
    else if (q < 1.62) { lumps(x * 6.2 * BIG + (n2 - 0.5) * 2.6 + (n3 - 0.5) * 1.2 + o, y * 6.2 * BIG + (n1 - 0.5) * 2 + (n3 - 0.5) * 1.6, v); e1 = B[0]; id1 = B[1]; lumps(x * 14 * BIG + (n3 - 0.5) * 2.4 + o, y * 14 * BIG + (n2 - 0.5) * 3, v + 5); e2 = B[0]; id2 = B[1]; } const loose = ss(0.38, 0.62, n1 * 0.5 + n2 * 0.5), big = 1 - (1 - ss(0.02, 0.3, e1)) * loose, small = 1 - (1 - ss(0.02, 0.32, e2)) * (0.25 + 0.75 * ss(0.4, 0.62, n2)); // (loose: here it has crumbled, there the spade-smooth earth still holds)
    let h, t, slid = 0, hum = 0;
    if (q < 1) {
      const wall = ss(0.12, 0.45, u); let rise = cut;
      for (const g of slides) { const e = 1 - (way(a, g[0]) / g[1]) ** 2 + (n3 - 0.5) * 0.7; if (e <= 0) continue; const top = 0.99 - (0.99 - g[2]) * e + (n2 - 0.5) * 0.2; slid = Math.max(slid, ss(top + 0.07, top - 0.03, q) * ss(0.22, 0.42, q) * Math.min(1, e * 2.6)); }
      rise += (0.12 + 0.62 * u - rise) * slid * 0.7; h = -DEEP + (DEEP + lip) * rise;
      // the wall is cut through the ground: beds that lie level, the hard ones standing out, broken up into blocks; dark soil at the top, pale earth under it, damp clay at the foot
      const dep = lip - h, deep = dep + (n2 - 0.5) * 0.08 + (g3 - 0.5) * 0.03, bed = deep / 0.082 + v * 0.3, f = bed - Math.floor(bed), own = LAT[(Math.floor(bed) * 37 + v * 11) & 4095], th = 0.035 + 0.13 * ss(0.3, 0.7, n2) + (g3 - 0.5) * 0.06 + (id2 - 0.5) * 0.035; hum = ss(th + 0.02, th - 0.012, dep) * (1 - slid * 0.85) * ss(0.45, 0.7, q) * (0.72 + 0.28 * id1);
      h += wall * (1 - slid) * ((ss(0, 0.3, f) - f) * 0.03 * ss(0.3, 0.55, n1 + (g3 - 0.5) * 0.6) + (big - 0.6) * 0.02 + (id1 - 0.5) * 0.026 + (small - 0.5) * 0.007) + (1 - wall * (1 - slid)) * ((n2 - 0.5) * 0.06 + (id1 - 0.5) * 0.02 * (wall + slid) + (small - 0.5) * 0.012 * (0.2 + 0.8 * Math.max(wall, slid)));
      t = 0.62 + (own - 0.5) * 0.8 + ss(th + 0.05, th + 0.015, dep) * 0.24 - ss(0.24, 0.4, dep) * 0.24 + (id1 - 0.5) * 0.26 * wall + (id2 - 0.5) * 0.18 + (g3 - 0.5) * 0.3; t += (0.56 + (g3 - 0.5) * 0.5 + (id2 - 0.5) * 0.3 - t) * slid * 0.8; t -= (1 - big) * 0.14 * wall; if (hum > 0) t += (0.26 + (id1 - 0.5) * 0.28 + (g3 - 0.5) * 0.3 - t) * hum;
    } else {
      const heap = ss(0.42, 0.8, n2 * 0.6 + id1 * 0.4) * L; h = lip * Math.exp(-(q - 1) / (0.09 + 0.09 * L)) + 0.085 * heap * Math.exp(-(((q - 1.1) / 0.17) ** 2)) + ((big - 0.6) * 0.03 + (small - 0.5) * 0.012) * ss(1.5, 1.05, q) + (id1 - 0.5) * 0.04 * ss(1.35, 1.02, q) * ss(1, 1.03, q);
      t = 0.66 - ss(1.05, 1.5, q) * 0.16 + (n2 - 0.5) * 0.5 + (id1 - 0.5) * 0.36 + (id2 - 0.5) * 0.2 - (1 - big) * 0.12; hum = ss(0.62, 0.8, id1 * 0.6 + n3 * 0.5) * 0.9 * ss(1, 1.04, q); }
    H[k] = h; tone[k] = t; bed[k] = hum; cov[k] = Math.max(ss(1.2 + 0.22 * L, 1.02 + 0.07 * L, q + (n2 - 0.5) * 0.4 + (n3 - 0.5) * 0.2 + (id2 - 0.5) * 0.14), ss(0.2, 0.8, ray * (0.1 + n2 * 1.6)) * 0.55) * ss(OUT, OUT * 0.86, r);
    soot[k] = lim(ss(0.62, 0.15, q + (n2 - 0.5) * 0.4) * (1 - slid * 0.4) + ray * ss(1.6, 1, q) * 0.45 * (q > 1 ? 1 : 0), 0, 1);
  }
  // the clods. s: its radius, flat faces all round it (planes): a lump of earth breaks like that. They lie on what is there already, half sunk into it
  const pl = new Float32Array(24), clod = (x, y, s, deep, own, rock, flat = 1) => { // (flat: on the wall it is squeezed towards the middle, as its lumps are)
   
    s /= BIG > 1 ? 1.45 : 1; const n = 5 + (R() * 3 | 0), a0 = R() * 6.283, sq = rr(0.62, 1), tu = R() * 3.14, ct = Math.cos(tu), st = Math.sin(tu), tx = rr(-0.3, 0.3), ty = rr(-0.3, 0.3); for (let i = 0; i < n; i++) { const w = a0 + (i + rr(-0.3, 0.3)) / n * 6.283; pl[i * 3] = Math.cos(w); pl[i * 3 + 1] = Math.sin(w); pl[i * 3 + 2] = rr(0.72, 1.05); }
    const ci = (x / OUT + 1) * N / 2, cj = (y / OUT + 1) * N / 2, m = Math.ceil(s * px * 1.35) + 1, i0 = Math.max(1, Math.floor(ci - m)), i1 = Math.min(N - 2, Math.ceil(ci + m)), j0 = Math.max(1, Math.floor(cj - m)), j1 = Math.min(N - 2, Math.ceil(cj + m)); if (i0 >= i1 || j0 >= j1) return;
    const rl = Math.hypot(x, y) || 1, rx = x / rl, ry = y / rl, base = H[(Math.min(N - 1, Math.max(0, cj | 0))) * N + Math.min(N - 1, Math.max(0, ci | 0))], k0 = Math.max(1, 1.5 / (s * px)), dark = !rock && own < 0.3; // (k0: how soft its edge is, a dot or so)
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      let u = (i + 0.5 - ci) / px / s, w = (j + 0.5 - cj) / px / s; if (flat > 1) { const e = (u * rx + w * ry) * (flat - 1); u += e * rx; w += e * ry; } const a = u * ct + w * st, b = (-u * st + w * ct) / sq; let e = 9; for (let q = 0; q < n; q++) { const d = pl[q * 3 + 2] - a * pl[q * 3] - b * pl[q * 3 + 1]; if (d < e) e = d; } if (e <= 0) continue;
      const k = j * N + i, c = Math.min(1, e * 3 / k0), top = base + s * deep * Math.min(1, e * 2.6) * (0.86 + a * tx + b * ty); if (top > H[k]) H[k] += (top - H[k]) * c; tone[k] += (own - tone[k]) * c * 0.8; if (c > cov[k]) cov[k] = c; stone[k] += ((rock ? 1 : 0) - stone[k]) * c; bed[k] += ((dark && !rock ? 1 : 0) - bed[k]) * c; soot[k] *= 1 - c * 0.35;
    }
  };
  const fling = near => { let a = side, L = 1; for (let i = 0; i < 6; i++) { a = R() * 6.283; L = long(a); if (R() * 1.7 < L) break; } if (!near && R() < 0.5) { const g = rays[R() * rays.length | 0]; a = g[5] + (R() + R() - 1) * g[2] * 1.5; const q = 1 + (g[3] - 1) * 1.12 * Math.sqrt(R()); return [a, q * wob(a)]; } return [a, (0.97 - Math.log(1 - R() * 0.97) * (near ? 0.09 : 0.16) * L) * wob(a)]; }; // (thick at the crest, ever fewer further out)
  const set = (n, s0, s1, pow, near, deep) => { for (let i = 0; i < n * BIG; i++) { const [a, q] = fling(near), s = s0 + (s1 - s0) * Math.pow(R(), pow), far = ss(2, 1, q); clod(Math.cos(a) * q, Math.sin(a) * q, s * (0.55 + 0.45 * far), deep * rr(0.6, 1), R() < 0.4 ? rr(0.08, 0.32) : rr(0.5, 1), R() < 0.07); } };
  const inside = (n, q0, q1, s0, s1, pow, deep, rocks) => { for (let i = 0; i < n * BIG; i++) { const a = R() * 6.283, q = (q0 + (q1 - q0) * (R() + R()) / 2) * wob(a), s = s0 + (s1 - s0) * Math.pow(R(), pow); clod(Math.cos(a) * q, Math.sin(a) * q, s, deep * rr(0.6, 1), R() < 0.4 ? rr(0.08, 0.3) : rr(0.45, 0.95), R() < rocks, 1 + 1.25 * ss(0.4, 0.66, q)); } };
  inside(70, 0.6, 1, 0.03, 0.08, 1.4, 0.8, 0.5); inside(190, 0.1, 0.9, 0.013, 0.05, 2, 0.75, 0.1); // (stones that stick out of the wall, and what has crumbled out of it: thick at its foot)
  set(560, 0.01, 0.03, 2, false, 1); set(150, 0.024, 0.075, 2.2, true, 1.05); set(24, 0.06, 0.13, 1.4, true, 0.95); set(260, 0.009, 0.024, 2, true, 1);
  // torn roots hang out of the dark soil under the lip
  for (let n = 0; n < 30; n++) { let a = R() * 6.283, q = rr(0.94, 1.01), w = rr(-0.8, 0.8); const l = rr(0.08, 0.3), m = Math.ceil(l * px * 1.4), b = rr(0.5, 1.15), pale = n % 3 ? 0.03 : 0.95; for (let i = 0; i < m; i++) { w += (R() - 0.5) * 0.6; q -= l / m * Math.cos(w * 0.6); a += l / m * Math.sin(w) / Math.max(q, 0.3); const ci = (Math.cos(a) * q * wob(a) / OUT + 1) * N / 2, cj = (Math.sin(a) * q * wob(a) / OUT + 1) * N / 2, th = b * (1.25 - i / m); for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const e = lim(th + 0.5 - Math.hypot((ci | 0) + di + 0.5 - ci, (cj | 0) + dj + 0.5 - cj), 0, 1), k = ((cj | 0) + dj) * N + (ci | 0) + di; if (e > 0 && k >= 0 && k < M) { H[k] += 0.018 * e; tone[k] += (pale - tone[k]) * e * 0.9; stone[k] *= 1 - e; bed[k] *= 1 - e; soot[k] *= 1 - e * 0.5; } } } }
  const lap = rad => { const T = new Float32Array(M), O = new Float32Array(M), q = 1 / (2 * rad + 1), c = i => i < 0 ? 0 : i > N - 1 ? N - 1 : i; for (let j = 0; j < N; j++) { const w = j * N; let s = 0; for (let e = -rad; e <= rad; e++) s += H[w + c(e)]; for (let i = 0; i < N; i++) { T[w + i] = s * q; s += H[w + c(i + rad + 1)] - H[w + c(i - rad)]; } } for (let i = 0; i < N; i++) { let s = 0; for (let e = -rad; e <= rad; e++) s += T[c(e) * N + i]; for (let j = 0; j < N; j++) { O[j * N + i] = s * q; s += T[c(j + rad + 1) * N + i] - T[c(j - rad) * N + i]; } } return O; };
  const b1 = lap(2), b2 = lap(8), S = new Uint8Array(M * 4), T = new Uint8Array(M * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, q = k * 4, gx = (H[j * N + Math.min(N - 1, i + 1)] - H[j * N + Math.max(0, i - 1)]) * px / 2, gy = (H[Math.min(N - 1, j + 1) * N + i] - H[Math.max(0, j - 1) * N + i]) * px / 2;
    S[q] = lim(0.5 + gx / STEEP / 2, 0, 1) * 255 + 0.5; S[q + 1] = lim(0.5 + gy / STEEP / 2, 0, 1) * 255 + 0.5; S[q + 2] = lim(0.5 + (H[k] - b1[k]) * 9 + (H[k] - b2[k]) * 4, 0, 1) * 255; S[q + 3] = lim(cov[k], 0, 1) * 255;
    T[q] = lim(tone[k], 0, 1) * 255; T[q + 1] = soot[k] * 255; T[q + 2] = lim(0.4 + H[k], 0, 1) * 255; T[q + 3] = lim(0.4 + 0.6 * stone[k] - 0.4 * bed[k], 0, 1) * 255;
  }
  return { S, T, H, wob, long };
}
// What wheels and boots leave, in the same two pictures as a crater, so that both lie in one mesh: kind 0: the ruts of two tracks along x (0.42 to either side of the middle), pressed by their links, the mud pushed up beside them, water standing
// in the deepest stretches; the ground between them is as it was. kind 1: men went this way, a dozen of them, print after print, now thick, now lost
export function trailForm(kind) {
  const N = PIT_N, R = dice(6007 + kind * 91), M = N * N, H = new Float32Array(M), low = new Float32Array(M), cov = new Float32Array(M), tone = new Float32Array(M).fill(0.45), px = N / (2 * OUT);
  const ends = (x, n) => ss(OUT * 0.98, OUT * 0.42, x + (n - 0.5) * 1.5) * ss(-OUT * 0.99, -OUT * 0.9, x);
  if (!kind) for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    const x = ((i + 0.5) / N * 2 - 1) * OUT, y = ((j + 0.5) / N * 2 - 1) * OUT; if (Math.abs(Math.abs(y) - 0.42) > 0.42) continue; const n = vn(x * 2.3 + 4, y * 2.3, 1.7), n2 = fbm(x * 7 + 1, y * 7, 5.2), n3 = fbm(x * 17 + 3, y * 17, 2.2), yy = y - 0.07 * Math.sin(x * 1.5 + 0.7) - 0.03 * Math.sin(x * 3.7), side = yy > 0 ? 1 : 0, d0 = Math.abs(yy) - 0.42, d = Math.abs(d0 + (n2 - 0.5) * 0.05 + (n3 - 0.5) * 0.02), w = 0.092 + (n2 - 0.5) * 0.05;
    lumps(x * 17 + n2, y * 17 + n3, 3); const heap = ss(0.25, 0.85, B[1] * 0.75 + n2 * 0.35), crack = ss(0.02, 0.24, B[0]), e = ends(x, n);
    const deep = 0.045 + 0.085 * ss(0.34, 0.68, vn(x * 1.7 + side * 9, side * 5, 3.1)) + (n2 - 0.5) * 0.05, into = ss(w + 0.02, w - 0.022, d), links = ss(0.35, 0.65, Math.sin((x + Math.abs(d0) * 0.5) * 66) * 0.5 + 0.5) * ss(0.34, 0.6, n * 0.6 + n3 * 0.4), pool = ss(0.092, 0.118, deep + (n3 - 0.5) * 0.04) * ss(w * 1.05, w * 0.6, d + (n2 - 0.5) * 0.09), lip = Math.exp(-(((d - w - 0.045) / 0.042) ** 2)); // (links: each step of the track stands in it; lip: what it squeezed out lies beside it in lumps, now more, now less)
    H[k] = (-deep * 0.8 * into + links * 0.02 * into * (1 - pool) + lip * (0.006 + 0.075 * heap * (0.35 + n) * (0.55 + 0.45 * crack)) + (n3 - 0.5) * 0.02 * into * (1 - pool)) * e; low[k] = H[k] - pool * e * 0.24; tone[k] = 0.42 + lip * (0.1 + (B[1] - 0.5) * 0.7) - into * 0.2 + (n3 - 0.5) * 0.4 + links * into * 0.24; cov[k] = ss(w + 0.13, w + 0.03, d + (n3 - 0.5) * 0.1 - heap * 0.03) * (0.4 + 0.6 * ss(0.36, 0.55, n2 + n * 0.3)) * ss(0.25, 0.75, e + (n - 0.5) * 0.9);
  }
  else for (let m = 0; m < 13; m++) { // (a man: where he goes, how he wanders; left foot, right foot)
    let x = -OUT * (0.6 + 0.35 * R()), y = (R() + R() - 1) * 0.95, w = (R() - 0.5) * 0.24; const to = OUT * (0.3 + 0.65 * R()), big = 0.052 + R() * 0.012; for (let s = 0; x < to; s++) {
      const e = s & 1 ? 1 : -1, cx = x - Math.sin(w) * e * 0.036, cy = y + Math.cos(w) * e * 0.036, a = w + (R() - 0.5) * 0.3, cs = Math.cos(a), sn = Math.sin(a), ci = (cx / OUT + 1) * N / 2, cj = (cy / OUT + 1) * N / 2, q0 = Math.ceil(big * px * 2.2), k1 = 0.5 + 0.5 * R();
      for (let dj = -q0; dj <= q0; dj++) for (let di = -q0; di <= q0; di++) { const i = (ci | 0) + di, j = (cj | 0) + dj; if (i < 1 || j < 1 || i > N - 2 || j > N - 2) continue; const u = (di * cs + dj * sn) / px / big, v = (-di * sn + dj * cs) / px / big, q = Math.min(Math.hypot((u - 0.3) / 0.72, v / 0.44), Math.hypot((u + 0.68) / 0.36, v / 0.36)), k = j * N + i; if (q > 1.8) continue; const f = ss(1.08, 0.8, q), l = Math.exp(-(((q - 1.32) / 0.26) ** 2)); H[k] = H[k] * (1 - f) + (-0.042 * f + 0.022 * l) * k1; tone[k] = 0.45 - f * 0.34 * k1 + l * 0.2; cov[k] = Math.max(cov[k], ss(1.75, 1.2, q) * k1); low[k] = H[k] - (k1 > 0.8 ? 0.3 * ss(0.75, 0.5, q) : 0); } // (in the deepest water stands)
      x += Math.cos(w) * (0.15 + R() * 0.03); y += Math.sin(w) * 0.16; w = w * 0.94 + (R() - 0.5) * 0.13; if (R() < 0.05) x += 0.2 + R() * 0.4; }
  }
  const S = new Uint8Array(M * 4), T = new Uint8Array(M * 4), at = (i, j) => H[j * N + i];
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i, q = k * 4, gx = (at(i + 1, j) - at(i - 1, j)) * px / 2, gy = (at(i, j + 1) - at(i, j - 1)) * px / 2, m = (at(i + 2 < N ? i + 2 : i, j) + at(i > 1 ? i - 2 : i, j) + at(i, j + 2 < N ? j + 2 : j) + at(i, j > 1 ? j - 2 : j)) / 4; S[q] = lim(0.5 + gx / STEEP / 2, 0, 1) * 255 + 0.5; S[q + 1] = lim(0.5 + gy / STEEP / 2, 0, 1) * 255 + 0.5; S[q + 2] = lim(0.5 + (H[k] - m) * 9 - Math.max(0, -H[k]) * 1.2, 0, 1) * 255; S[q + 3] = lim(cov[k], 0, 1) * 255; T[q] = lim(tone[k], 0, 1) * 255; T[q + 2] = lim(0.4 + low[k], 0, 1) * 255; T[q + 3] = 102; }
  for (let i = 0; i < N; i++) for (const k of [i, (N - 1) * N + i, i * N, i * N + N - 1]) { S[k * 4] = S[k * 4 + 1] = S[k * 4 + 2] = 128; T[k * 4 + 2] = 102; }
  return { S, T, H };
}

