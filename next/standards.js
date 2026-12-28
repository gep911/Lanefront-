// Empires Front 3D view: the colours that go with whoever leads (2026-12-27, critics on every battle: "no silhouette survives", "a row outshone by a barn"; Call of Duty has one hero in every picture).
// A commander and a champion carry a tall standard on their backs, over all heads; riders have a pennon behind the saddle, tanks fly a small one on an aerial.
// GEP 2026-12-28: "Check that the banner for Champions is visible and thematically, visually correct" (his picture: an elf's bare pole). So each people has a standard of its own, which grows with the Ages (`forms`), the
// cloth is cut to its outline in the mesh (no pixel of it is thrown away any more, so nothing can throw all of it away), it never turns its edge to the camera (`turned`), and a leader's hangs clear over his head.
//   humans   a flag with a torn swallow's tail and the sun; oak and a spearhead, then steel under a brass sun, then the great gilt sun of the last Age
//   elves    a long pennon, whole and clean, that ends in a point like a leaf, with the leaf; a living bough in leaf, then pale wood with a crystal bud, then a shaft of crystal that shines, and its sign with it
//   dwarves  a heavy banner that hangs from a crossbar, cut in three points, with the peaks; bronze and stone, then riveted iron, each under a hammer, the last one hot from the forge
//   orcs     a ragged hide in strips with the claw; a crooked pole under a horned skull, then scrap iron under a saw blade, the last one with lamps of serum
// It is heavy cloth: it rolls in the wind and its light comes from the slope of those very waves; it is woven, has its people's border and sign painted on, and the low sun shines through it.
//   standards.put(r, d, x, y, z, s, c, dt)   r: the view's record of the unit, d: its definition, s: how large it is drawn, c: its side's colour, dt: seconds since the last picture
//   standards.stuck(race, age)               the pool of one kind, for those left standing in the field (strewn.js)
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, cos, dot, float, max, mix, normalLocal, normalize, positionLocal, select, sign, sin, smoothstep, step, texture, time, uv, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { LitMaterial, cornerLight } from './light.js';
import { AIR, windAt } from './air.js';
import { V as VIEW } from './frame.js';
import { stuff } from './near.js';
import { ramp, rampSum } from './ramp.js';
import { SUN } from './sky.js';

const TOP = 30, N = 24, J = 14, TAU = Math.PI * 2; // px: the pole's top; the cloth's squares
const fr = x => x - Math.floor(x), jag = (i, k) => fr(Math.sin(i * 12.9898 + k * 78.233) * 43758.5453), tooth = (b, n, k) => { const x = b * n, i = Math.floor(x), f = x - i; return jag(i, k) * (1 - f) + jag(i + 1, k) * f; };
// The cloth of each people. L, H: its length and height in px; hung: from a crossbar (else it flies from the pole); at: where on it the sign stands (px from the pole's side, from its top), one: how large;
// cut(a, b): where a point of the square (a along, b down, 0 .. 1) lies on the cloth, which gives it its outline; torn: how far from the pole (in px) its border ends, for the rest of it is torn off
const CLOTH = [
  { L: 13, H: 7.6, at: [4.4, 3.8], one: 2.75, torn: 9.2, cut: (a, b) => [a * (1 - 0.27 * (1 - Math.abs(b * 2 - 1)) - 0.11 * tooth(b, 13, 1)), b] },
  { L: 16.5, H: 7, at: [4.5, 2.9], one: 2.55, torn: 99, cut: (a, b) => { const w = Math.pow(1 - a * 0.995, 0.62) * (1 - 0.16 * Math.sin(a * Math.PI)), m = 0.42 + 0.3 * a; return [a, m + (b - 0.5) * w * (a < 0.5 ? 0.84 + 0.32 * a : 1)]; } },
  { L: 9, H: 11.4, hung: true, at: [4.5, 4.4], one: 3, torn: 99, cut: (a, b) => [a, b * (0.8 + 0.2 * (1 - Math.abs(fr(a * 3) * 2 - 1)) * (Math.abs(a - 0.5) < 1 / 6 ? 1 : 0.62))] },
  { L: 12.5, H: 8.4, at: [4.6, 4.1], one: 3, torn: 0, cut: (a, b) => [a * (1 - 0.42 * tooth(b, 14, 5) - 0.1 * Math.abs(b * 2 - 1)), b + a * a * 0.12 * (tooth(b, 6, 9) - 0.5)] }
];

const OAK = [0.09, 0.057, 0.032], STEEL = [0.36, 0.38, 0.41], IRON = [0.13, 0.135, 0.15], BRASS = [0.58, 0.37, 0.11], BONE = [0.56, 0.49, 0.36], LASH = [0.2, 0.12, 0.06];
const GLOW = 0.7, CLOTHED = 1; // (vcol.w: 0 a solid thing, 0.7 it shines by itself, 1 the cloth)
function geometry(race, tier) {
  const P = [], Q = [], U = [], C = [], I = [], K = CLOTH[race];
  const v = (p, n, u, c) => { P.push(...p); Q.push(...n); U.push(...u); C.push(...c); return P.length / 3 - 1; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
  // a round rod from a to b, r0 and r1 thick, n sides (4: a bar), w: does it shine
  const rod = (a, b, r0, r1, c, n = 7, w = 0) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), t = unit(d), s = unit(cross(t, Math.abs(t[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1])), q = cross(t, s), at = [];
    for (let i = 0; i <= n; i++) { const f = (i + 0.5) / n * TAU, m = [0, 1, 2].map(k => s[k] * Math.cos(f) + q[k] * Math.sin(f)); at.push(v(a.map((x, k) => x + m[k] * r0), m, [i / n, 0], [...c, w]), v(b.map((x, k) => x + m[k] * r1), m, [i / n, l / 8], [...c, w])); }
    for (let i = 0; i < n; i++) { const e = i * 2; I.push(at[e], at[e + 1], at[e + 2], at[e + 2], at[e + 1], at[e + 3]); }
    for (const [o, r, s1] of [[a, r0, -1], [b, r1, 1]]) if (r > 0.12) { const m = t.map(x => x * s1), mid = v(o, m, [0, 0], [...c, w]), ring = []; for (let i = 0; i <= n; i++) { const f = (i + 0.5) / n * TAU; ring.push(v(o.map((x, k) => x + (s[k] * Math.cos(f) + q[k] * Math.sin(f)) * r), m, [0, 0], [...c, w])); } for (let i = 0; i < n; i++) I.push(mid, ring[i], ring[i + 1]); } // (its ends are closed)
  };
  const chain = (pts, rs, c, n = 6, w = 0) => { for (let i = 1; i < pts.length; i++) rod(pts[i - 1], pts[i], rs[i - 1], rs[i], c, n, w); }, shard = (a, b, r, c, w = GLOW) => { const m = a.map((x, k) => x + (b[k] - x) * 0.36); rod(a, m, r * 0.35, r, c, 5, w); rod(m, b, r, 0.02, c, 5, w); };
  // a plate of a round outline, upright, seen from the side the cloth is seen from. R(f): how far out it reaches at f (0 .. 1 round it), thick: how thick
  const plate = (x, y, R, n, thick, c, w = 0) => { for (const s of [-1, 1]) { const mid = v([x, y, s * thick], [0, 0, s], [0, 0], [...c, w]), ring = []; for (let i = 0; i <= n; i++) { const f = i / n * TAU, r = R(i / n); ring.push(v([x + Math.sin(f) * r, y + Math.cos(f) * r, s * thick * 0.25], unit([Math.sin(f) * 0.5, Math.cos(f) * 0.5, s]), [0, 0], [...c, w])); } for (let i = 0; i < n; i++) I.push(mid, ring[i], ring[i + 1]); } };
  const leaf = (at, to, wide, c) => { const d = unit([to[0] - at[0], to[1] - at[1], 0]), m = at.map((x, k) => x + (to[k] - x) * 0.45), a = v(at, [0, 0, 1], [0, 0], [...c, 0]), b = v([m[0] - d[1] * wide, m[1] + d[0] * wide, m[2] + 0.25], [0, 0, 1], [0, 0], [...c, 0]), e = v([m[0] + d[1] * wide, m[1] - d[0] * wide, m[2] - 0.25], [0, 0, 1], [0, 0], [...c.map(x => x * 0.7), 0]), f = v(to, [0, 0, 1], [0, 0], [...c, 0]); I.push(a, b, f, a, f, e); };
  const T = TOP;
  if (race === 1) { // elves
    const c = tier === 0 ? [0.12, 0.075, 0.036] : tier === 1 ? [0.36, 0.34, 0.29] : [0.05, 0.22, 0.5], w = tier === 2 ? GLOW : 0;
    chain([[0.7, 1.5, 0], [-0.25, 12, 0.3], [0.3, 18, -0.2], [-0.15, 24, 0.1], [0, T - 0.6, 0], [0.35, T + 1.4, 0]], [0.44, 0.38, 0.36, 0.32, 0.3, 0.16], c, tier === 2 ? 5 : 7, w); chain([[-0.1, T - 0.9, 0], [1.6, T - 0.5, 0], [3.6, T - 0.85, 0]], [0.24, 0.2, 0.08], c, 6, w);
    if (tier === 0) { chain([[-0.15, 24, 0], [-1.3, 26.2, 0.3], [-1.5, 28.2, 0.2]], [0.2, 0.15, 0.05], c, 5); const G = [[0.2, 0.36, 0.07], [0.3, 0.44, 0.09], [0.14, 0.28, 0.06]]; [[-1.4, 27.8, 0.2, -2.9, 29.8, 0.62], [-1.3, 26.4, 0.3, -3, 26.9, 0.55], [-1.5, 28.2, 0.2, -1.2, 30.7, 0.6], [0.3, 18, -0.2, 1.7, 19.7, 0.5], [0.3, T + 0.9, 0, -1.5, T + 2.8, 0.72], [0.3, T + 0.9, 0, 2.2, T + 2.5, 0.72]].forEach((q, i) => leaf([q[0], q[1], q[2]], [q[3], q[4], q[2]], q[5], G[i % 3])); leaf([0.35, T + 1, 0.05], [0.4, T + 5.2, 0.05], 1.15, [0.55, 0.46, 0.1]); }
    else { const B = tier === 1 ? [0.1, 0.36, 0.6] : [0.12, 0.45, 0.85]; shard([0.3, T + 0.5, 0], [0.4, T + 5.6, 0], 0.85, B); for (const [a, l] of [[-0.75, 2.9], [0.75, 2.9]]) shard([0.3, T + 0.5, 0], [0.3 + Math.sin(a) * l * 1.1, T + 0.6 + Math.cos(a) * l, 0], 0.5, B); if (tier === 1) for (const s of [-1, 1]) leaf([0.3, T, 0.1], [0.3 + s * 2.3, T + 0.9, 0.1], 0.5, [0.55, 0.46, 0.16]); else { shard([-0.1, 23, 0], [-2, 26, 0.4], 0.42, B); shard([0.2, 15, 0], [1.6, 17.6, -0.4], 0.4, B); } }
  } else if (race === 2) { // dwarves
    const c = tier === 0 ? OAK : IRON, m = tier === 0 ? BRASS : tier === 1 ? STEEL : BRASS, half = K.L / 2 + 0.7;
    rod([0, 1.5, -0.55], [0, T + 1, -0.55], 0.5, 0.42, c, 4); for (const y of [9, 14, 19, 24]) rod([0, y, -0.55], [0, y + 0.7, -0.55], 0.68, 0.68, m, 4); rod([-half, T - 0.4, 0], [half, T - 0.4, 0], 0.36, 0.36, c, 4); for (const s of [-1, 1]) { rod([s * half, T - 0.4, 0], [s * (half + 0.9), T - 0.4, 0], 0.62, 0.42, m, 6); rod([s * (half - 1.2), T - 0.4, 0], [s * (half - 0.7), T - 0.4, 0], 0.52, 0.52, m, 4); }
    const h = tier === 0 ? [0.2, 0.195, 0.185] : [0.12, 0.125, 0.14]; rod([0, T + 0.9, -0.4], [0, T + 4.6, -0.4], 0.32, 0.32, c, 4); rod([-2.3, T + 3.2, -0.4], [2.3, T + 3.2, -0.4], 1.25, 1.25, h, 4); for (const s of [-1, 1]) rod([s * 2.3, T + 3.2, -0.4], [s * 2.8, T + 3.2, -0.4], 1.25, 0.95, tier === 2 ? [1, 0.3, 0.05] : m, 4, tier === 2 ? GLOW : 0); rod([-0.45, T + 3.2, -0.4], [0.45, T + 3.2, -0.4], 1.4, 1.4, m, 4); // (the hammer)
  } else if (race === 3) { // orcs
    const c = tier === 0 ? [0.1, 0.062, 0.034] : [0.13, 0.075, 0.05], y0 = T + 1.9; chain([[-0.6, 1.5, 0], [0.35, 12, 0.2], [-0.3, 18.5, -0.2], [0.2, 25, 0], [0, T + 1, 0]], [0.5, 0.46, 0.42, 0.4, 0.36], c, tier === 0 ? 6 : 4); rod([-1.4, T - 1, 0.1], [4.2, T - 0.4, 0.1], 0.3, 0.2, tier === 0 ? BONE : [0.2, 0.12, 0.08], 5); for (const y of [T - 1.5, 21, 14]) rod([0, y, 0], [0, y + 1.1, 0], 0.62, 0.6, tier === 0 ? LASH : IRON, 6);
    if (tier > 0) plate(0, y0 + 0.9, f => fr(f * 11) < 0.08 ? 3.5 : 3.5 - fr(f * 11) * 1.05, 88, 0.34, [0.33, 0.31, 0.29]); // (a saw blade behind the skull)
    const z = tier > 0 ? 0.55 : 0, S = tier > 0 ? 0.8 : 1.12, at = (x, y, q = 0) => [x * S, y0 + y * S, z + q * S]; for (const q of tier > 0 ? [1, -1] : [1]) { const a = (x, y, k = 0) => { const p = at(x, y, k); p[2] *= q; return p; }; // (the skull: a brow, cheeks, a snout; on both sides of the blade)
      rod(a(0, 1.7), a(0, 0.6), 0.75, 1.15, BONE, 7); rod(a(0, 0.6), a(0, -0.5), 1.15, 0.62, BONE, 7); rod(a(0, -0.5), a(0, -1.5), 0.62, 0.42, BONE, 6); for (const s of [-1, 1]) { chain([a(s * 0.8, 1.1), a(s * 2.1, 1.3), a(s * 2.9, 2.3), a(s * 2.7, 3.7)], [0.46, 0.4, 0.27, 0.04], [0.42, 0.34, 0.22], 6); for (const k of tier > 0 ? [1] : [1, -1]) rod(a(s * 0.45, 0.55, k * 0.72), a(s * 0.5, 0.5, k * 1.2), 0.34, 0.3, tier === 2 ? [0.35, 0.85, 0.15] : [0.02, 0.016, 0.012], 5, tier === 2 ? GLOW : 0); } }
    for (const [x, l] of [[-1.2, 2.6], [3.9, 1.9]]) { rod([x, T - 1, 0.1], [x, T - 1 - l, 0.1], 0.07, 0.07, LASH, 4); rod([x, T - 1 - l, 0.1], [x + 0.15, T - 2.4 - l, 0.1], 0.32, 0.05, tier === 0 ? BONE : STEEL, 5); } // (teeth, or scraps, on strings)
  } else { // humans
    rod([0, 1.5, 0], [0, T, 0], 0.36, 0.29, tier === 0 ? OAK : tier === 1 ? [0.22, 0.23, 0.25] : IRON); rod([0, T - 0.3, 0], [0, T + 0.6, 0], 0.62, 0.5, BRASS); rod([-0.9, T - 0.7, 0], [3.2, T - 0.6, 0], 0.2, 0.16, tier === 0 ? OAK : STEEL, 5); for (const y of tier ? [T - 9.4, 16] : [T - 9.4]) rod([0, y, 0], [0, y + 0.5, 0], 0.5, 0.5, BRASS);
    if (tier === 0) { rod([0, T + 0.6, 0], [0, T + 1.6, 0], 0.3, 0.68, STEEL, 5); rod([0, T + 1.6, 0], [0, T + 4.6, 0], 0.68, 0.02, [0.5, 0.52, 0.55], 5); }
    else { const R = tier === 1 ? 1.75 : 2.5, y = T + 0.7 + R; plate(0, y, f => { const q = Math.abs(fr(f * 12) - 0.5) * 2; return R * (0.62 + 0.38 * q * q); }, 72, 0.4, BRASS); plate(0, y, () => R * 0.46, 20, 0.62, [0.72, 0.5, 0.18]); if (tier === 2) { rod([0, y + R * 0.9, 0], [0, y + R + 2.3, 0], 0.34, 0.02, STEEL, 5); for (const s of [-1, 1]) chain([[0, T + 0.2, 0], [s * 1.9, T + 0.5, 0], [s * 2.5, T + 1.9, 0]], [0.26, 0.22, 0.04], BRASS, 5); } }
  }
  const first = P.length / 3, x0 = K.hung ? -K.L / 2 : 0.2; for (let i = 0; i <= N; i++) for (let j = 0; j <= J; j++) { const [a, b] = K.cut(i / N, j / J); v([x0 + a * K.L, TOP - 0.9 - b * K.H, 0], [0, 0, 1], [a, b], [1, 1, 1, CLOTHED]); }
  for (let i = 0; i < N; i++) for (let j = 0; j < J; j++) { const a = first + i * (J + 1) + j, b = a + 1, c = a + J + 1, d = c + 1; I.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); for (const [k, a, w] of [['position', P, 3], ['normal', Q, 3], ['uv', U, 2], ['vcol', C, 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, w));
  g.setIndex(I); g.userData.attrs = ['position', 'normal', 'uv', 'vcol']; g.userData.tris = I.length / 3; return g;
}

const rotY = (v, a) => vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));
// the cloth at (u away from what holds it, v across, 0 .. 1; long: how long it is that way): how far it stands out to the side (px) and its slope along u and v. ph: its own beat, W: the wind
const wave = (u, v, ph, W, long, stiff) => {
  const root = max(u, 0).add(0.02).sqrt().toVar(), k = root.mul(long * 0.092 * stiff).mul(W.mul(0.4).add(0.75)).toVar(), a = u.mul(8.2).add(v.mul(1.5)).sub(time.mul(4.1)).add(ph).toVar(), b = u.mul(16.5).sub(v.mul(2.6)).sub(time.mul(7.4)).add(ph.mul(1.7)).toVar(), q = k.mul(W.mul(0.3).add(0.2)).toVar(), hung = u.oneMinus().mul(u.oneMinus()).mul(0.34).toVar();
  const rise = k.mul(0.5).div(max(u, 0).add(0.02));
  return vec4(k.mul(sin(a)).add(q.mul(sin(b))).add(hung.mul(sin(v.mul(17)))), rise.mul(sin(a)).add(k.mul(8.2).mul(cos(a))).add(q.mul(16.5).mul(cos(b))), k.mul(1.5).mul(cos(a)).sub(q.mul(2.6).mul(cos(b))).add(hung.mul(17).mul(cos(v.mul(17)))), 0);
};
// What is painted on the cloth, for each people, side by side in one picture (R: its sign: the sun of men, the leaf of the elves, the peaks of the dwarves, the claw of the orcs; B: its border, along its real outline; A: a line of
// stitches inside it; G: how near a spot lies to an edge that is torn, 1 .. 0 at 1.2 px)
const PW = 160, PH = 128, INTO = 4.4; let painted = null; // (INTO: px that one tile of the woven page covers)
function paintedPage() {
  if (painted) return painted; const D = new Uint8Array(PW * 4 * PH * 4), { abs, min, max, cos, hypot, atan2 } = Math;
  const SIGN = [
    (x, y) => { const r = hypot(x, y), ray = abs(fr(atan2(y, x) * 8 / 6.2832) - 0.5) * 2; return r < 0.44 || (r < ray * 0.52 + 0.5 && r > 0.53) ? 1 : 0; },
    (x, y) => cos(y * 1.5) * 0.56 > abs(x) && abs(y) < 0.98 && abs(x + y * 0.12) > 0.045 ? abs(fr((y - abs(x) * 0.8) * 2.2) - 0.5) > 0.07 ? 1 : 0.4 : 0,
    (x, y) => { const peak = (a, h, k) => h - abs(x - a) * k > y; return ((peak(0, 0.85, 1.7) || peak(-0.62, 0.3, 1.6) || peak(0.62, 0.3, 1.6)) && y > -0.42) || (abs(y + 0.68) < 0.09 && abs(x) < 0.95) ? 1 : 0; },
    (x, y) => abs(y) < 1 && [-0.5, 0.02, 0.54].some(k => 0.15 * (1 - y * y) > abs(x - k + y * 0.32 - y * y * 0.16)) ? 1 : 0];
  for (let k = 0; k < 4; k++) {
    const K = CLOTH[k], edge = [], M = 40; for (let i = 0; i < M * 4; i++) { const f = i % M / M, s = i / M | 0, [a, b] = K.cut(s === 0 ? f : s === 1 ? 1 : s === 2 ? 1 - f : 0, s === 0 ? 0 : s === 1 ? f : s === 2 ? 1 : 1 - f); edge.push([a * K.L, b * K.H, s === 1]); }
    for (let j = 0; j < PH; j++) for (let i = 0; i < PW; i++) {
      const X = (i + 0.5) / PW * K.L, Y = (j + 0.5) / PH * K.H, o = (j * PW * 4 + k * PW + i) * 4; let rim = 99, frayed = 99, n = 0;
      for (let e = 0; e < edge.length; e++) { const [ax, ay] = edge[e], [bx, by] = edge[(e + 1) % edge.length], dx = bx - ax, dy = by - ay, t = max(0, min(1, ((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy || 1))), w = hypot(X - ax - dx * t, Y - ay - dy * t); if (edge[e][2] && K.torn < 99) frayed = min(frayed, w); else rim = min(rim, w); }
      for (const [a, b] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) n += SIGN[k]((X + a * K.L / PW - K.at[0]) / K.one, -(Y + b * K.H / PH - K.at[1]) / K.one);
      const whole = X < K.torn ? 1 : 0, line = k === 2 ? 1.25 : 0.86; // (the dwarves' border is broad, with a second line in it)
      D[o] = n / 4 * 255; D[o + 1] = max(0, 1 - frayed / 1.2) * 255; D[o + 2] = whole * max(0, min(1, ((k === 2 ? 0.95 : k === 1 ? 0.45 : 0.62) - rim) * 9 + 0.5)) * 255; D[o + 3] = (whole || X < 0) * max(0, min(1, (0.13 - abs(rim - line)) / 0.08)) * (k === 2 || k === 1 || fr((X + Y) * 1.7) > 0.35 ? 255 : 0);
    }
  }
  const t = painted = new THREE.DataTexture(D, PW * 4, PH, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
// (its light is worked out at the corners, light.js cornerLight; there are enough of them for its waves. In the pixels only its cloth is left, and a second look at its folds towards the sun shows which side of them is lit)
const LINEN = [[0.42, 0.37, 0.265], [0.5, 0.5, 0.3], [0.5, 0.33, 0.1], [0.36, 0.28, 0.17]], WORN = [1, 0.12, 0.35, 1]; // (what border and sign are painted with; how much war each people lets its cloth show)
function flagMaterial(kind) {
  const { L, H, hung } = CLOTH[kind], m = new LitMaterial(), iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iC = attribute('iC', 'vec4'), vc = attribute('vcol', 'vec4');
  const ph = iA.x.mul(0.21).add(iA.z.mul(0.17)), cloth = step(0.95, vc.w), V = k => varyingProperty('vec4', k), pE = V('vFlagE'), pF = V('vFlagF'), pC = V('vFlagC'), pW = V('vFlagW');
  m.side = THREE.DoubleSide; // (set here, not handed to `new`: LitMaterial clears `side` as it is made. The cloth was drawn from the front alone, and whoever saw its back saw a bare pole)
  const stand = lit => Fn(() => {
    const p = positionLocal.toVar(), n = normalLocal.toVar(), W = windAt(iA.xyz).clamp(0, 2.5).toVar(), u = hung ? uv().y : uv().x, w = wave(u, hung ? uv().x : uv().y, ph, W, hung ? H : L, hung ? 0.55 : kind === 1 ? 0.6 : 1).toVar(); // (what hangs from a bar is held along all its width: it sways more than it waves; the elves' long pennon would twist)
    // (it is heavy: it hangs lower the further from the pole, less so in a gust, and what stands in waves is shorter)
    const out = hung ? vec3(p.x, p.y.add(u.mul(H * 0.04)), w.x.add(u.mul(u).mul(W).mul(1.3)).add(0.35)) : vec3(p.x.sub(u.mul(L * 0.1)), p.y.sub(u.mul(u).mul(L * 0.22).mul(W.mul(-0.35).add(1))).sub(sin(u.mul(5).sub(time.mul(2.6)).add(ph)).mul(u).mul(0.5)), w.x), sx = (hung ? w.z : w.y).div(L), sy = (hung ? w.y : w.z).div(-H);
    n.assign(select(cloth.greaterThan(0.5), normalize(vec3(sx.negate(), sy.negate(), 1)), n)); p.assign(select(cloth.greaterThan(0.5), out, p));
    p.assign(vec3(p.x.mul(cos(iB.w)).sub(p.y.mul(sin(iB.w))), p.x.mul(sin(iB.w)).add(p.y.mul(cos(iB.w))), p.z)); // (iB.w: how far it leans, rad: one that is left stuck in the ground, strewn.js)
    const place = rotY(p, iA.w).mul(iB.x).add(iA.xyz).toVar(); if (!lit) return place;
    // the light on it: on the side that is seen. What comes through it has its colour. ix, iy: which way along the cloth the sun stands
    const eye = cameraPosition.sub(place), N = rotY(n, iA.w).toVar(); N.mulAssign(select(cloth.greaterThan(0.5), sign(dot(N, eye)), float(1))); const own = iC.xyz, near = dot(N, SUN.dir).toVar();
    const light = cornerLight(place, N, cloth.mul(0.6), { rough: 0.94, drinks: 0.7, quiet: 0, tint: mix(vec3(1.5), own.div(max(own.x, max(own.y, own.z)).add(0.02)).add(0.35).mul(1.9), 0.8) }), least = light(vec3(0)).rgb.toVar(), half = light(own.mul(0.7).add(0.02)).toVar();
    const ix = dot(rotY(vec3(1, 0, sx), iA.w), SUN.dir), iy = dot(rotY(vec3(0, -1, sy.negate()), iA.w), SUN.dir), gain = half.w.mul(1.4).div(max(near, 0).mul(0.75).add(0.5)).mul(cloth);
    pE.assign(vec4(light(vec3(1)).rgb.sub(least), half.w)); pF.assign(vec4(least, gain)); pC.assign(vec4(mix(vc.xyz, own, cloth), iB.z)); pW.assign(vec4(ix, iy, cloth, step(0.6, vc.w).mul(cloth.oneMinus())));
    return place;
  })();
  m.positionNode = stand(true); m.castShadowPositionNode = stand(false);
  const st = uv(), isCloth = pW.z, page = texture(stuff()), worn = WORN[kind];
  // where on the cloth, in px. s: its weave, rag: its folds, how worn it is
  const q = vec2(st.x.mul(L), st.y.mul(H)).toVar(), s = page.sample(q.mul(1 / INTO)).toVar(), at = q.mul(1 / 11).add(vec2(0.25 + kind * 0.375, 0.667 + kind * 0.333)).toVar(), rag = page.sample(at).toVar(), lift = rag.a.sub(page.sample(at.add(pW.xy.mul(0.055))).a).mul(pF.w);
  const spot = texture(paintedPage(), vec2(st.x.clamp(0.5 / PW, 1 - 0.5 / PW).add(kind).div(4), st.y)).toVar(), sign_ = spot.r.mul(mix(float(1), rampSum(0.14, 0.3, 0, [rag.g, 0.5], [s.b, 0.25], [rag.a, 0.3]), worn)).toVar(); // (the paint has come off in places)
  const linen = vec3(...LINEN[kind]), dye = pC.xyz.mul(rag.a.mul(2.2).sub(0.6).clamp(0, 1).mul(-0.3).add(0.92)), pale = ramp(0.55, 0.15, st.y).mul(0.4 * worn).toVar();
  const c = mix(dye, linen, max(spot.b.mul(0.92), sign_)).mul(spot.a.mul(-0.65).add(1).mul(s.b.mul(0.8).add(0.6)).mul(rag.a.mul(0.9).add(0.55))).toVar();
  // sun and rain have bleached its upper half, smoke has blackened its tail, and where it is torn its edge is charred
  const burnt = rampSum(0.6, 1.12, -0.425, [hung ? st.y : st.x, 1], [rag.a, 0.6], [s.g, 0.25]).mul(0.62 * worn), look = mix(mix(c.mul(pale.mul(-0.25).add(1)).add(pale.mul(0.5).mul(dot(c, vec3(0.3, 0.59, 0.11)))), vec3(0.03, 0.026, 0.024), burnt), vec3(0.012, 0.01, 0.009), spot.g.mul(0.8)).mul(lift.add(1));
  // (the elves' sign shines from Age 4 on, as their crystals do; pC.w: how much)
  const shine = pC.xyz.mul(pW.w).mul(0.85).add(vec3(0.35, 0.75, 1).mul(sign_).mul(isCloth).mul(pC.w));
  m.colorNode = mix(pC.xyz.mul(s.r.mul(0.9).add(0.5)), look, isCloth).mul(pE.xyz).add(pF.xyz).add(shine); m.baked = pE.w; m.quiet = 0;
  return m;
}

const OWN = new Set(['orc_chieftain', 'dwf_holdmarshal']); // (whose own model carries one already)
const RACES = { elf: 1, dwf: 2, orc: 3 }, LIT = [0, 0.12, 0.5]; // (LIT: how much the elves' sign shines)
const race = new Map(), raceOf = key => { let n = race.get(key); if (n === undefined) race.set(key, n = RACES[String(key).slice(0, 3)] || 0); return n; }; // (by unit, so that nobody cuts strings in every picture)
const tierOf = age => age >= 5 ? 2 : age >= 3 ? 1 : 0, wrap = a => a - Math.round(a / TAU) * TAU, held = (a, k) => Math.max(-k, Math.min(k, a));
// Which way it hangs, so that its cloth is seen from wherever the camera stands: it goes with the wind, but no further than `most` out of the picture's plane. A marching man's went dead away from the camera, for his own pace took
// all of the wind across the picture (GEP 2026-12-28). want: which way it would like to, eye: the picture's own (its right hand). o: what is kept of it: fs: to which side it blows, fa: where it is now
export function turned(o, want, eye, hung, dt) {
  let to; const a = wrap(want - eye);
  if (hung) to = eye + held(a - Math.round(a / Math.PI) * Math.PI, 0.6); // (its back looks like its front)
  else { const c = Math.cos(a); if (!o.fs || c * o.fs < -0.25) o.fs = c < 0 ? -1 : 1; to = o.fs > 0 ? eye + held(a, 0.85) : eye + Math.PI + held(wrap(a - Math.PI), 0.85); }
  o.fa = o.fa === undefined ? to : o.fa + wrap(to - o.fa) * Math.min(1, (dt || 0) * 5); return o.fa;
}
export function createStandards(pools) {
  const mats = [], made = []; // (one material a people, one model a people and tier)
  const poolOf = (n, t) => made[n * 3 + t] || (made[n * 3 + t] = pools.still.get('standard:' + n + t, () => ({ geo: geometry(n, t), mat: mats[n] || (mats[n] = flagMaterial(n)) })));
  return pools.still.standards = { // (strewn.js finds them there)
    stuck: (n, age) => poolOf(n, tierOf(age || 1)),
    put(r, d, x, y, z, s, c, dt) {
      const lead = d.commander ? 1 : 0, ride = !lead && d.cls === 'cav'; if (lead ? OWN.has(r.o.key) : ride ? d.scout : d.cls !== 'arm') return;
      const n = raceOf(r.o.key), t = tierOf(d.age), W = AIR.dir.value, E = VIEW.right.value, hung = !!CLOTH[n].hung, tall = Math.max(10, (r.hd || y + 13 * s) - y), cs = Math.cos(r.yaw), sn = Math.sin(r.yaw);
      const way = turned(r, hung ? r.yaw - Math.PI / 2 : Math.atan2(r.wy * 0.5 - W.y * 16, W.x * 16 - r.wx * 0.5), Math.atan2(-E.z, E.x), hung, dt);
      // (a leader's stands on his back, its cloth clear over him: on his crown or his branches nobody saw it; a rider's just over his helmet; a tank's on an aerial behind its hatch: further out it stood in the air behind the short hulls)
      const car = d.cls === 'veh', k = lead ? car ? 0.72 : Math.min(2.4, Math.max(0.85, (tall + 11) / TOP)) : ride ? 0.48 * s : 0.36 * s, R = (d.r || 8), back = lead ? (d.cls === 'arm' ? R * 0.5 : R * 0.34) * s : R * (ride ? 0.42 : 0.36) * s, aside = lead ? 0 : R * (ride ? 0.2 : 0.22) * s, lift = lead ? tall + (car ? 8 : (hung ? 10.5 : 9) * k) - TOP * k : ride ? tall + 4.5 * s - TOP * k : tall * 0.8 - 9 * k;
      poolOf(n, t).put(x - cs * back + sn * aside, y + lift, z + sn * back + cs * aside, way, k, n, n === 1 ? LIT[t] : 0, 0, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, 0, 0, 0, 0, 1e5);
    }
  };
}
