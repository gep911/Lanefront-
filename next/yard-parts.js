// Lanefront "next" renderer: the small things of the yards (yard.js): kerbs round the plots, the base's edge, what lies along the
// street and the stores, tents, gardens and trees on free ground. Built here from boxes, logs, sacks and cloth, painted from one page
// (assets/next/yard-kit.json, tools/next-yard/bake-yard.py), with some of the building props (blds.js prop:...) and trees among them.
// Everything a base has on one page is melted into one mesh here on the processor, so a base costs a few draws however full it is.
import * as THREE from 'three/webgpu';
import { Pool, rigMaterial } from './rig.js';
import { atlasPages } from './atlas.js';
import { unpack } from './unpack.js';
import { BLD, propModel, bldModel, bldMaterial, decode } from './blds.js';
import { plantModel, plantGeometry, leafMaterial } from './foliage.js';
import { rng, col } from './kit.js';
import { EDGES, KERBS, WAYS, SCENES, STREET, STORES, OUTSIDE } from './yard-sets.js';
import { SQUARE, FRONTGATE, WORKS, HOUSES, ANNEX, WALLS, TOWN } from './yard-town.js';

export const fetchYard = async name => unpack(await fetch(new URL('../assets/next/yard-' + name + '.json', import.meta.url)));
const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

// ---------------------------------------------------------------- solids with their paint: every face takes its patch of a material's square on
// the page at the page's scale (10 px a px of the battlefield), its grain along the longer side
// how much lighter each paint is drawn than it is on the page (the storm's light is dim: the bare paints of bark or leaves came out black)
const GAIN = { bark: 1.9, wood: 1.25, old: 1.75, dark: 2, field: 1.15, cut: 1, brick: 1.5, conc: 1.05, canvas: 1.2, straw: 1.05, turf: 1.35, leaf: 2.7, black: 1.35, plate: 1.6, hazard: 1.3, sack: 1.45, iron: 1.7, rust: 1.6, wicker: 2.3, brass: 1.3, end: 1.3, earth: 1.6 };
const CROP = lo => [[-1, 0, lo, -0.9, 0.4], [-0.84, 0.95, 1.05, -0.35, 1], [0.84, 1, 1.12, 0.35, 1], [1, 0, lo, 0.9, 0.4]];
export class Bits {
  constructor(page, seed = 1) { this.pg = page; this.P = []; this.N = []; this.T = []; this.C = []; this.I = []; this.m = new THREE.Matrix4(); this.stack = []; this.rand = rng(seed); this.tint = [1, 1, 1]; this.fl = 0; this.ao = 0; this.low = 0.5; this.gain = 1; this.G = []; this.mv = null; }
  r(a = 0, b = 1) { return a + (b - a) * this.rand(); }
  pick(l) { return l[Math.min(l.length - 1, (this.rand() * l.length) | 0)]; }
  at(x, y = 0, z = 0, ry = 0, rx = 0, rz = 0) { this.stack.push(this.m.clone()); this.m.multiply(_m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), ONE)); return this; }
  up() { this.m.copy(this.stack.pop()); return this; }
  paint(tint = 1, fl = 0) { this.tint = typeof tint === 'number' ? [tint, tint, tint] : typeof tint === 'string' ? col(tint) : tint; this.fl = fl; return this; }
  _vert(p, n, u, v, k = 1) {
    _a.set(p[0], p[1], p[2]).applyMatrix4(this.m); _b.set(n[0], n[1], n[2]).transformDirection(this.m);
    const s = k * this.gain * (this.ao > 0 ? this.low + (1 - this.low) * sstep(_a.y / this.ao) : 1), i = this.P.length / 3;
    this.P.push(_a.x, _a.y, _a.z); this.N.push(_b.x, _b.y, _b.z); this.T.push(u, v); this.C.push(this.tint[0] * s, this.tint[1] * s, this.tint[2] * s, this.fl);
    const m = this.mv; if (m) { while (this.G.length < i * 4) this.G.push(0, 0, 0, 0); this.G.push(m[1], m[2], m[3], m[0]); } else if (this.G.length) this.G.push(0, 0, 0, 0); return i;
  }
  // what follows moves (rig.js codes: 10 a flag along +x), about (x, y, z) here; move() ends it
  move(code = 0, x = 0, y = 0, z = 0) { if (code) { _a.set(x, y, z).applyMatrix4(this.m); this.mv = [code, _a.x, _a.y, _a.z]; } else this.mv = null; return this; }
  // a patch a x b px large on a material's square -> its corner and size in uv
  patch(mat, a, b, whole) {
    this.gain = GAIN[mat] || 1;
    const [x, y, w, h] = this.pg.spots[mat], W = this.pg.w, H = this.pg.h, g = 2; if (whole) return [(x + g) / W, (y + g) / H, (w - 2 * g) / W, (h - 2 * g) / H];
    const pw = Math.min(a * this.pg.ppu, w - 2 * g), ph = Math.min(b * this.pg.ppu, h - 2 * g); return [(x + g + this.rand() * (w - 2 * g - pw)) / W, (y + g + this.rand() * (h - 2 * g - ph)) / H, pw / W, ph / H];
  }
  // a b c d counter-clockwise from outside, the grain runs from a to b
  quad(a, b, c, d, mat, k = 1, whole = false) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1, n = [nx / l, ny / l, nz / l];
    const [u, v, w, h] = this.patch(mat, Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), whole), i = this._vert(a, n, u, v, k); this._vert(b, n, u + w, v, k); this._vert(c, n, u + w, v + h, k); this._vert(d, n, u, v + h, k); this.I.push(i, i + 1, i + 2, i, i + 2, i + 3); return this;
  }
  // a box standing on y 0. c: its upper edges bevelled; k: its top narrower [x, z]; bottom: closed below too
  box(w, h, d, mat, o = {}) {
    const { x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, c = 0, k = null, bottom = false, top = mat } = o; this.at(x, y, z, ry, rx, rz);
    const a = w / 2, b = d / 2, e = a * (k ? k[0] : 1), f = b * (k ? k[1] : 1), t = h - c, gy = h > w && h > d, B = [[-a, 0, b], [a, 0, b], [a, 0, -b], [-a, 0, -b]], M = [[-e, t, f], [e, t, f], [e, t, -f], [-e, t, -f]];
    const side = (p, q, r, s, K) => { if (gy) this.quad(q, r, s, p, mat, K); else this.quad(p, q, r, s, mat, K); };
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; side(B[i], B[j], M[j], M[i], 1); }
    let T = M; if (c) { T = [[-e + c, h, f - c], [e - c, h, f - c], [e - c, h, -f + c], [-e + c, h, -f + c]]; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(M[i], M[j], T[j], T[i], mat, 1.12); } }
    if (w >= d) this.quad(T[0], T[1], T[2], T[3], top, 1.04); else this.quad(T[1], T[2], T[3], T[0], top, 1.04);
    if (bottom) this.quad(B[3], B[2], B[1], B[0], mat, 0.7);
    return this.up();
  }
  // turned about y: prof [[radius, height, shade], ...] from below; caps where a radius is left at the ends (cap: its material)
  lathe(prof, n, mat, o = {}) {
    const { x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, cap = null, foot = false, flat = 1 } = o; this.at(x, y, z, ry, rx, rz);
    const L = prof.length, H = prof[L - 1][1] - prof[0][1] || 1, R = Math.max(...prof.map(p => p[0])), [u, v, w, h] = this.patch(mat, H, 6.283 * R * 0.6), rows = [];
    prof.forEach((p, i) => { const a = prof[Math.max(0, i - 1)], b = prof[Math.min(L - 1, i + 1)], dy = b[1] - a[1], dr = b[0] - a[0], l = Math.hypot(dy, dr) || 1, row = []; for (let k = 0; k <= n; k++) { const t = k / n * 6.2832, c = Math.cos(t), s = Math.sin(t); row.push(this._vert([c * p[0], p[1], s * p[0] * flat], [c * dy / l, -dr / l, s * dy / l], u + w * (p[1] - prof[0][1]) / H, v + h * k / n, p[2] || 1)); } rows.push(row); });
    for (let i = 0; i + 1 < L; i++) for (let k = 0; k < n; k++) { const a = rows[i][k], b = rows[i][k + 1], c = rows[i + 1][k + 1], d = rows[i + 1][k]; if (prof[i][0] > 1e-3) this.I.push(a, d, b); if (prof[i + 1][0] > 1e-3) this.I.push(b, d, c); if (prof[i][0] <= 1e-3) this.I.push(a, d, c); }
    const lid = (p, s) => { const [a, b, c, d] = this.patch(cap || mat, 2 * p[0], 2 * p[0], cap === 'end'), m = this._vert([0, p[1], 0], [0, s, 0], a + c / 2, b + d / 2, p[2] || 1), V = []; for (let k = 0; k <= n; k++) { const t = k / n * 6.2832, q = Math.cos(t), e = Math.sin(t); V.push(this._vert([q * p[0], p[1], e * p[0] * flat], [0, s, 0], a + c * (0.5 + q * 0.47), b + d * (0.5 + e * 0.47), p[2] || 1)); } for (let k = 0; k < n; k++) if (s > 0) this.I.push(m, V[k + 1], V[k]); else this.I.push(m, V[k], V[k + 1]); };
    if (prof[L - 1][0] > 1e-3 && cap !== false) lid(prof[L - 1], 1); if (foot) lid(prof[0], -1);
    return this.up();
  }
  // a pole or log from a to b
  pole(a, b, r0, r1, n, mat, o = {}) {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const L = _a.length() || 1e-3; _q.setFromUnitVectors(UP, _a.divideScalar(L)); this.stack.push(this.m.clone()); this.m.multiply(_m.compose(_v.set(a[0], a[1], a[2]), _q, ONE));
    const p = [[r0, 0], [r1, L - (o.tip || 0)]]; if (o.tip) p.push([0, L, o.tk || 1]); this.lathe(p, n, mat, { cap: o.cap === undefined ? 'end' : o.cap, foot: o.foot !== false && !o.tip }); return this.up();
  }
  // a long low kerb along x: top, both sides, the outer edge (+z) broken; its ends are hidden by the next one's
  bar(L, h, d, mat, o = {}) {
    const { x = 0, y = 0, z = 0, ry = 0, c = 0.25, top = mat } = o, a = L / 2, f = d / 2, t = h - c; this.at(x, y, z, ry);
    this.quad([-a, 0, f], [a, 0, f], [a, t, f], [-a, t, f], mat).quad([-a, t, f], [a, t, f], [a, h, f - c], [-a, h, f - c], top, 1.16).quad([-a, h, f - c], [a, h, f - c], [a, h, -f], [-a, h, -f], top, 1.05).quad([a, 0, -f], [-a, 0, -f], [-a, h, -f], [a, h, -f], mat, 0.92); return this.up();
  }
  // half a log lying along x
  halflog(L, r, mat, o = {}) {
    const { x = 0, y = 0, z = 0, ry = 0, n = 4 } = o, [u, v, w, h] = this.patch(mat, L, r * 3.2), R = []; this.at(x, y, z, ry);
    for (let i = 0; i <= n; i++) { const t = i / n * Math.PI, c = Math.cos(t), s = Math.sin(t); R.push([this._vert([-L / 2, s * r, c * r], [0, s, c], u, v + h * i / n), this._vert([L / 2, s * r, c * r], [0, s, c], u + w, v + h * i / n)]); }
    for (let i = 0; i < n; i++) { const [a, b] = R[i], [d, c] = R[i + 1]; this.I.push(a, b, c, a, c, d); }
    for (const e of [-1, 1]) { const [p, q, a, b] = this.patch('end', 2 * r, 2 * r, true), V = []; for (let i = 0; i <= n; i++) { const t = i / n * Math.PI; V.push(this._vert([e * L / 2, Math.sin(t) * r, Math.cos(t) * r], [e, 0, 0], p + a * (0.5 + Math.cos(t) * 0.45), q + b * (0.5 + Math.sin(t) * 0.45))); } for (let i = 1; i < n; i++) if (e > 0) this.I.push(V[0], V[i + 1], V[i]); else this.I.push(V[0], V[i], V[i + 1]); }
    return this.up();
  }
  // a filled sack as one sees it in a wall: a rounded bar along x, pinched at its ends
  pillow(l, w, h, mat = 'sack', o = {}) {
    const { x = 0, y = 0, z = 0, ry = 0 } = o, [u, v, pw, ph] = this.patch(mat, l, w + h * 2), V = []; this.at(x, y, z, ry);
    for (const [i, a, k, m] of [[0, -0.5, 0.7, -0.7], [1, 0, 1, 0], [2, 0.5, 0.7, 0.7]]) V.push(PIL.map(([c, t, ny, nz], j) => this._vert([a * l, h * (0.45 + (t - 0.45) * k), c * w * k], [m, ny, nz], u + pw * i / 2, v + ph * j / 5, t < 0.1 ? 0.6 : 1)));
    for (let i = 0; i < 2; i++) for (let j = 0; j < 5; j++) { const a = V[i][j], b = V[i + 1][j], c = V[i + 1][j + 1], d = V[i][j + 1]; this.I.push(a, b, c, a, c, d); }
    return this.up();
  }
  // a soft dome (a bush, hay, a crown), uneven round about; n sides
  dome(rx, h, rz, n, mat, o = {}) {
    const { x = 0, y = 0, z = 0, ry = 0, rough = 0.15, foot = 0.84 } = o, [u, v, w, q] = this.patch(mat, rx * 3.4, h * 2.2), J = Array.from({ length: n }, () => 1 + this.r(-rough, rough)), V = []; this.at(x, y, z, ry);
    [[foot, 0, 0.62, -0.1], [1, 0.36, 0.94, 0.35], [0.64, 0.82, 1.14, 1.1]].forEach(([r, t, k, up], j) => { const row = []; for (let i = 0; i <= n; i++) { const a = (i + j * 0.5) / n * 6.2832, c = Math.cos(a), s = Math.sin(a), f = r * J[(i + j * 2) % n]; row.push(this._vert([c * rx * f, t * h * (0.8 + 0.2 * J[(i + j) % n]), s * rz * f], [c, up, s], u + w * i / n, v + q * t, k)); } V.push(row); });
    const m = this._vert([0, h, 0], [0, 1, 0], u + w / 2, v + q, 1.2); for (let i = 0; i < n; i++) { for (let j = 0; j < 2; j++) { const a = V[j][i], b = V[j][i + 1], c = V[j + 1][i + 1], d = V[j + 1][i]; this.I.push(a, c, b, a, d, c); } this.I.push(V[2][i], m, V[2][i + 1]); }
    return this.up();
  }
  // a soft ridge along x (a row of crops, a turf bank), n lengths of it; crop: with upright sides and stalks, as corn stands
  ridge(L, w, h, n, mat, o = {}) {
    const { x = 0, y = 0, z = 0, ry = 0, rough = 0.18, lo = 0.62, crop = 0 } = o, [u, v, pw, ph] = crop ? this.patch(mat, w * 2, L) : this.patch(mat, L, w * 2.6), V = []; this.at(x, y, z, ry);
    for (let i = 0; i <= n; i++) { const a = (i / n - 0.5) * L, k = 1 + this.r(-rough, rough), q = 1 + this.r(-rough, rough), m = this.r(-0.12, 0.12) * w, e = i === 0 || i === n ? 0.7 : 1; V.push((crop ? CROP(lo) : [[-1, 0, lo, -0.8, 0.5], [-0.42, 0.88, 1.02, -0.45, 1], [0.42, 1, 1.12, 0.45, 1], [1, 0, lo, 0.8, 0.5]]).map(([c, t, s, nz, ny], j) => this._vert([a, t * h * k * (crop ? 1 : e), (crop ? m / 4 : m) + c * w / 2 * q], [0, ny, nz], crop ? u + pw * [0, 0.27, 0.73, 1][j] : u + pw * i / n, crop ? v + ph * i / n : v + ph * j / 3, s))); }
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const a = V[i][j], b = V[i + 1][j], c = V[i + 1][j + 1], d = V[i][j + 1]; this.I.push(a, c, b, a, d, c); }
    return this.up();
  }
  // leaves of grass: one thin triangle each, seen from both sides and lit like the ground it grows on; a frond is bent and broader
  blade(x, z, a, h, w, lean, mat = 'turf', lo = 0.62, hi = 1.3) {
    const c = Math.cos(a), s = Math.sin(a), [u, v, p, q] = this.patch(mat, 2.4, 2.4), n = [c * 0.3, 1, s * 0.3], i = this._vert([x - s * w, 0, z + c * w], n, u, v, lo); this._vert([x + s * w, 0, z - c * w], n, u + p, v, lo); this._vert([x + c * lean, h, z + s * lean], n, u + p / 2, v + q, hi); this.I.push(i, i + 1, i + 2, i, i + 2, i + 1); return this;
  }
  frond(x, z, a, l, h, w, mat = 'leaf') {
    const c = Math.cos(a), s = Math.sin(a), [u, v, p, q] = this.patch(mat, 3, 3), n = [c * 0.4, 1, s * 0.4], i = this._vert([x, 0, z], n, u, v, 0.55); this._vert([x + c * l * 0.55 - s * w, h, z + s * l * 0.55 + c * w], n, u + p, v, 1.05); this._vert([x + c * l * 0.55 + s * w, h, z + s * l * 0.55 - c * w], n, u, v + q, 1.05); this._vert([x + c * l, h * 0.55, z + s * l], n, u + p, v + q, 1.35);
    this.I.push(i, i + 1, i + 2, i, i + 2, i + 1, i + 1, i + 3, i + 2, i + 1, i + 2, i + 3); return this;
  }
  // flat on the ground: a rectangle, and a ring round the middle (paint, inlays)
  plane(x0, x1, z0, z1, mat, y = 0.12) { return this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], mat); }
  ring(r0, r1, n, mat, o = {}) { const { x = 0, z = 0, y = 0.12, from = 0, to = 6.2832 } = o, [u, v, w, h] = this.patch(mat, 6, 6), V = []; for (let i = 0; i <= n; i++) { const t = from + (to - from) * i / n, c = Math.cos(t), s = Math.sin(t); V.push([this._vert([x + c * r0, y, z + s * r0], [0, 1, 0], u, v + h * (i % 2)), this._vert([x + c * r1, y, z + s * r1], [0, 1, 0], u + w, v + h * (i % 2))]); } for (let i = 0; i < n; i++) { const [a, b] = V[i], [d, c] = V[i + 1]; this.I.push(a, c, b, a, d, c); } return this; }
  // a lump: soft (hedge, hay, earth) or a stone (its faces flat)
  lump(rx_, ry_, rz_, mat, o = {}) {
    const { x = 0, y = 0, z = 0, ry = 0, soft = false, rough = 0.16, sink = 0.25 } = o, g = LUMP || (LUMP = new THREE.IcosahedronGeometry(1, 0).attributes.position.array), J = new Map(); this.at(x, y, z, ry);
    const at = i => { const a = g[i], b = g[i + 1], c = g[i + 2], key = Math.round(a * 50) + ',' + Math.round(b * 50) + ',' + Math.round(c * 50); let k = J.get(key); if (k == null) J.set(key, k = 1 + this.r(-rough, rough)); return [a * rx_ * k, Math.max(-0.3, (b * k + 1) * ry_ * (1 - sink / 2) - ry_ * sink), c * rz_ * k]; };
    for (let t = 0; t < g.length; t += 9) {
      const p = [at(t), at(t + 3), at(t + 6)]; if (p[0][1] < 0 && p[1][1] < 0 && p[2][1] < 0) continue; const [u, v, w, h] = this.patch(mat, rx_ * 1.2, rx_ * 1.2); let n = null;
      if (!soft) { const a = p[0], b = p[1], c = p[2], e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...m) || 1; n = m.map(q => q / l); }
      const i = p.map((q, k) => this._vert(q, n || (() => { const m = [q[0] / rx_ / rx_, (q[1] - ry_ * 0.4) / ry_ / ry_, q[2] / rz_ / rz_], l = Math.hypot(...m) || 1; return m.map(e => e / l); })(), u + (k === 1 ? w : k === 2 ? w / 2 : 0), v + (k === 2 ? h : 0)))[0]; this.I.push(i, i + 1, i + 2);
    }
    return this.up();
  }
  // cloth between four corners, sagging, seen from both sides
  cloth(a, b, c, d, nx, ny, sag, mat = 'canvas', o = {}) {
    const mixp = (p, q, t) => p.map((v, k) => v + (q[k] - v) * t), pt = (i, j) => { const s = i / nx, t = j / ny, p = mixp(mixp(a, b, s), mixp(d, c, s), t); p[1] -= sag * 4 * (s * (1 - s) + t * (1 - t)) / 2; return p; }, [u, v, w, h] = this.patch(mat, o.pw || 12, o.ph || 12);
    for (const s of o.one ? [1] : [1, -1]) { const rows = []; for (let j = 0; j <= ny; j++) { const row = []; for (let i = 0; i <= nx; i++) { const p = pt(i, j), e = pt(Math.min(nx, i + 1), j), f = pt(i, Math.min(ny, j + 1)), g = pt(Math.max(0, i - 1), j), q = pt(i, Math.max(0, j - 1)), U = [e[0] - g[0], e[1] - g[1], e[2] - g[2]], W_ = [f[0] - q[0], f[1] - q[1], f[2] - q[2]], n = [U[1] * W_[2] - U[2] * W_[1], U[2] * W_[0] - U[0] * W_[2], U[0] * W_[1] - U[1] * W_[0]], l = (Math.hypot(...n) || 1) * s; row.push(this._vert(p, n.map(k => k / l), u + w * i / nx, v + h * j / ny, s < 0 ? 0.62 : 1)); } rows.push(row); }
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const p = rows[j][i], q = rows[j][i + 1], r = rows[j + 1][i + 1], e = rows[j + 1][i]; if (s > 0) this.I.push(p, q, r, p, r, e); else this.I.push(p, r, q, p, e, r); } }
    return this;
  }
  done() { const n = this.P.length / 3; return { nv: n, pos: new Float32Array(this.P), nor: new Float32Array(this.N), uvs: new Float32Array(this.T), vc: new Float32Array(this.C), idx: new Uint32Array(this.I), rg: this.G.length ? new Float32Array(this.G) : null }; }
}
let LUMP = null; const PIL = [[0.5, 0, -0.5, 0.8], [0.5, 0.55, 0.3, 0.95], [0.24, 1, 1, 0.35], [-0.24, 1, 1, -0.35], [-0.5, 0.55, 0.3, -0.95], [-0.5, 0, -0.5, -0.8]]; // (a sack's outline: across, up, its normal)

// ---------------------------------------------------------------- many small things melted into one mesh
class Heap {
  constructor(scene, mat, name, shadow, reach) { this.reach = reach; this.scene = scene; this.mat = mat; this.name = name; this.shadow = shadow; this.pool = null; this.cv = this.ci = 0; this.begin(); }
  begin() { this.nv = this.ni = 0; }
  _room(nv, ni) {
    if (this.nv + nv <= this.cv && this.ni + ni <= this.ci) return;
    const cv = Math.max(4096, Math.ceil((this.nv + nv) * 1.35)), ci = Math.max(8192, Math.ceil((this.ni + ni) * 1.35)), grow = (a, n, k) => { const b = new Float32Array(n * k); if (a) b.set(a.subarray(0, this.nv * k)); return b; };
    this.p = grow(this.p, cv, 3); this.n = grow(this.n, cv, 3); this.t = grow(this.t, cv, 2); this.c = grow(this.c, cv, 4); this.g = grow(this.g, cv, 4); const i = new Uint32Array(ci); if (this.i) i.set(this.i.subarray(0, this.ni)); this.i = i; this.cv = cv; this.ci = ci; this.fresh = true;
  }
  // r: a decoded model; sway: its leaves move in the wind about its foot. -> where it went: [first index, count, first vertex, count]
  add(r, x, y, z, yaw, s, tint, sway = 0, sy = 1) {
    const nv = r.nv, m = r.idx.length; this._room(nv, m); const C = Math.cos(yaw), N = Math.sin(yaw), o = this.nv, { p, n, t, c, g, i } = this, P = r.pos, Q = r.nor, T = r.uvs, K = r.vc, t0 = tint ? tint[0] : 1, t1 = tint ? tint[1] : 1, t2 = tint ? tint[2] : 1, h = s * sy;
    for (let k = 0, a = o * 3, b = 0; k < nv; k++, a += 3, b += 3) { const u = P[b], w = P[b + 2], e = Q[b], f = Q[b + 2]; p[a] = x + (u * C + w * N) * s; p[a + 1] = y + P[b + 1] * h; p[a + 2] = z + (w * C - u * N) * s; n[a] = e * C + f * N; n[a + 1] = Q[b + 1]; n[a + 2] = f * C - e * N; }
    t.set(T, o * 2); for (let k = 0, a = o * 4, b = 0; k < nv; k++, a += 4, b += 4) { c[a] = K[b] * t0; c[a + 1] = K[b + 1] * t1; c[a + 2] = K[b + 2] * t2; c[a + 3] = K[b + 3]; g[a] = x; g[a + 1] = y; g[a + 2] = z; g[a + 3] = sway; }
    if (r.rg) for (let k = 0, a = o * 4, R = r.rg; k < nv * 4; k += 4, a += 4) if (R[k + 3]) { g[a] = x + (R[k] * C + R[k + 2] * N) * s; g[a + 1] = y + R[k + 1] * h; g[a + 2] = z + (R[k + 2] * C - R[k] * N) * s; g[a + 3] = R[k + 3]; }
    const f0 = this.ni, I = r.idx; for (let k = 0; k < m; k++) i[f0 + k] = I[k] + o; this.nv += nv; this.ni += m; return [f0, m, o, nv];
  }
  end(put) {
    if (!this.nv) { if (this.pool) this.pool.mesh.visible = false; return; }
    if (this.fresh || !this.pool) {
      if (this.pool) this.pool.dispose(); const q = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.t, 2], ['vcol', this.c, 4], ['rig', this.g, 4]]) q.setAttribute(k, new THREE.BufferAttribute(a, s)); q.setIndex(new THREE.BufferAttribute(this.i, 1));
      q.userData.attrs = ['position', 'normal', 'uv', 'vcol', 'rig']; q.userData.top = 20; q.boundingSphere = new THREE.Sphere(new THREE.Vector3(), this.reach); this.geo = q; this.pool = new Pool(this.scene, q, this.mat, { cap: 1, shadow: this.shadow }); this.pool.mesh.name = this.name; this.fresh = false;
    } else for (const k in this.geo.attributes) { const a = this.geo.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, this.nv * a.itemSize); a.needsUpdate = true; }
    const x = this.geo.index; x.clearUpdateRanges(); x.addUpdateRange(0, this.ni); x.needsUpdate = true;
    this.pool.tris = this.ni / 3; this.pool.begin(); put(this.pool); this.pool.end(); this.pool.mesh.geometry.setDrawRange(0, this.ni);
  }
  hide([f, m]) { if (!this.pool || !this.geo) return; this.i.fill(0, f, f + m); const x = this.geo.index; x.addUpdateRange(f, m); x.needsUpdate = true; }
  char([, , v, n], k) { if (!this.pool || !this.geo) return; for (let i = v * 4; i < (v + n) * 4; i += 4) { this.c[i] *= k; this.c[i + 1] *= k; this.c[i + 2] *= k; } const a = this.geo.attributes.vcol; a.addUpdateRange(v * 4, n * 4); a.needsUpdate = true; }
  dispose() { if (this.pool) this.pool.dispose(); this.pool = null; }
}

// a plant's model as plain numbers, as decode() gives a pack's
const PLANTS = new Map(), grown = key => { let r = PLANTS.get(key); if (!r) { const g = plantGeometry(plantModel(key)), A = k => g.attributes[k].array; PLANTS.set(key, r = { nv: g.attributes.position.count, pos: A('position'), nor: A('normal'), uvs: A('uv'), vc: A('vcol'), rg: A('rig'), idx: g.index.array }); } return r; };
const TEAM = [[0.05, 0.2, 0.72], [0.72, 0.06, 0.035]], LIGHT = { hum: ['hum:far-round-0', 'hum:far-round-1'], elf: ['elf:far-pads-0', 'elf:far-round-0', 'elf:far-pads-1'], dwf: ['dwf:far-spike-0', 'dwf:far-spike-1'], orc: ['orc:far-round-0', 'orc:far-dead-0', 'orc:far-round-0'] };
const SMALL = { hum: ['hum:yard-0', 'hum:yard-1', 'hum:yard-2'], elf: ['elf:yard-0', 'elf:yard-1'], dwf: ['dwf:sprig-0'], orc: ['orc:yard-1', 'orc:yard-0'] }; // (the trees by the doors and in tubs: foliage.js FAR.yard)
const ROOM = { all: 96000, scenes: { 3: 15000, all: 21000 }, fixed: 46000, props: 13000, trees: 7000, pages: 2 }, MARKS = new Set(['pave', 'slab', 'lane', 'shade', 'wear']); // triangles a base may have inside its border, in one kind of scenery, in the border and past it, in building props and trees; and pages of props
const RK = { human: 'hum', elf: 'elf', dwarf: 'dwf', orc: 'orc' }; // (a player's race as the packs call it)
const GONE = new WeakMap(); // the sim's map -> what a blast took away there (a view that starts again leaves it away)
export function createParts(w) {
  const { grp, S } = w; if (S.cellsOf) TOWN.cells = S.cellsOf; let page = null, stale = false, waits = new Set(), pieces = new Map();
  // (late: buildings whose models were still on their way when a base was laid)
  const st = { page: false }, pagesOf = [], late = []; let bases = [], puff = 0;
  (async () => {
    const P = await fetchYard('kit'), [m] = await atlasPages(P, { fixed: true }); page = { spots: P.spots, w: P.w, h: P.h, ppu: P.ppu, mat: rigMaterial({ map: m.map, relief: m.relief, normals: true, wear: { wall: 0, light: 6, gain: 0.94, moss: 0.8 } }) }; stale = true; st.page = true;
  })().catch(e => console.warn('next view: the yards stand without their small things', e));
  BLD.onReady.push(() => { stale = true; });
  // a thing built here: f(k, variant) once, kept
  const piece = (key, f, seed) => { let r = pieces.get(key); if (!r) { const k = new Bits(page, seed); f(k); pieces.set(key, r = k.done()); } return r; };
  // a base's meshes: 'own' (what stands), 'flat' (kerbs, boards, grass, paint: no shadow of their own, the ground's shade does for it),
  // 'green' (trees) and one for each page of the building props it uses
  const heap = (B, name, mat, shadow = true) => { const H = B.heaps || (B.heaps = {}); return H[name] || (H[name] = new Heap(grp, mat, 'yard:' + name + B.side + B.k, shadow, Math.hypot(B.nx, B.ny) + 40)); };
  const pageOf = (mat) => { let i = pagesOf.indexOf(mat); if (i < 0) i = pagesOf.push(mat) - 1; return 'props' + i; };

  // ---------------------------------------------------------------- a base's things, laid out anew (a generator: yard.js runs it in slices)
  // The border and the land past it hang on nothing that is built inside: they are laid once an Age into a mesh of their own ('edge'), and
  // a new building only makes them ask the ground for the same marks again (B.fixed.log)
  function* lay(B, plan, L, ground0) {
    if (!page) return; const age = B.age, own = heap(B, 'own', page.mat), low = heap(B, 'flat', page.mat, false), edge = heap(B, 'edge', page.mat), cx = B.x0 + B.nx - S.W / 2, cz = B.y0 + B.ny - S.MID; let n = 0;
    const key = [age, B.race, B.sea ? plan.quays.map(q => q.id) + ',' + plan.gate : plan.gate].join(), kept = B.fixed && B.fixed.key === key && B.fixed.map === w.map() ? B.fixed : null, fixed = B.fixed = kept || { key, map: w.map(), log: [[], []], things: [], fires: [], shown: false }; let log = null;
    const field = {}; for (const k in ground0) { const f = ground0[k]; field[k] = !MARKS.has(k) ? f : (...a) => { if (log) log.push([k, a]); return f(...a); }; }
    for (const h of Object.values(B.heaps)) if (h !== edge || !kept) h.begin(); B.things = []; B.fires = []; B.tally = []; B.at = [cx, cz]; let propTris = 0, treeTris = 0, from = 0; const kinds = new Set();
    const X = u => (B.side ? S.W - u : u) - S.W / 2 - cx, Z = v => v + B.oy - S.MID - cz, turn = a => B.side ? Math.PI - a : a, ground = (u, v) => w.hS(B.side ? S.W - u : u, v + B.oy), wet = (u, v) => S.LAND_X && ground(u, v) < -0.7;
    const H = (a, b, c) => { let h = Math.imul((a * 7919) | 0, 374761393) ^ Math.imul((b * 104729) | 0, 668265263) ^ Math.imul((c | 0) + B.side * 77 + B.k * 131, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const gone = GONE.get(w.map()) || new Set(), total = () => { let t = 0; for (const h of Object.values(B.heaps)) if ((h === edge) === !!log) t += h.ni; return t / 3; }; // (of the mesh that is being filled)
    // put a thing of ours at (u, v), its front turned by a (0: to the enemy; [du, dv]: its outer side looks that way), and note it if a
    // blast can take it. o: flat (it lies: no shadow), sway (grass), hp, r, kind, shade (how dark the ground round it), sy, y, wade (it may stand in the water)
    const put = (key, f, variants, u, v, a = 0, s = 1, tint = null, o = {}) => {
      if (!o.wade && wet(u, v)) return null; const id = o.hp ? [age, B.side, B.k, key, u | 0, v | 0].join() : null; if (id && gone.has(id)) return null; const k = (H(u, v, 3) * variants) | 0, r = piece(age + key + k, b => f(b, k), k * 97 + key.length * 13 + key.charCodeAt(0) * 7 + 5), h = log ? edge : o.flat ? low : own; if (B.race === 'orc' && o.kind === 'tree') { const q = 0.8 + 0.4 * H(u, v, 13); tint = [2.7 * q, 0.55, 0.42].map((c, i) => c * (tint ? tint[i] : 1)); } // (their land is in autumn, hedges and bushes too)
      const at = h.add(r, X(u), ground(u, v) + (o.y || 0), Z(v), Array.isArray(a) ? Math.atan2(B.side ? -a[0] : a[0], a[1]) : turn(a), s, tint, o.sway ? 8 : 0, o.sy || 1);
      if (o.hp) note(h, at, u, v, o.r || 5, o.hp, o.kind || 'wood', id); if (o.shade) field.shade(u, v, o.r || 5, o.shade); n++; return at;
    };
    const note = (h, at, u, v, r, hp, kind, id) => (log && h === edge ? fixed.things : B.things).push({ h, at, x: B.side ? S.W - u : u, y: v + B.oy, r, hp, max: hp, kind, id });
    // a building prop of the packs, `size` long. They are many triangles each: a base takes so many and no more
    const prop = (name, u, v, size, a = 0, o = {}) => {
      const id = [age, B.side, B.k, name, u | 0, v | 0].join(); if (gone.has(id) || wet(u, v)) return true; const m = propModel(name); if (m === undefined) { waits.add(name); return false; } if (!m) return false;
      const r = decode(m), t = r.idx.length / 3, mat = bldMaterial(m), pg = pageOf(mat); if (propTris + t > ROOM.props || (!kinds.has(pg) && kinds.size >= ROOM.pages)) return false; propTris += t; kinds.add(pg);
      const h = heap(B, pg, mat), at = h.add(r, X(u), ground(u, v) - 0.1 + (o.y || 0), Z(v), turn(a), size / 10, null); note(h, at, u, v, size * 0.4, o.hp || 130, o.kind || 'wood', id); field.shade(u, v, size * 0.46, 0.7); n++; return true;
    };
    // a tree of the land (foliage.js)
    const look = w.leafy(B), light = LIGHT[look[0].slice(0, 3)] || LIGHT.hum, small = SMALL[look[0].slice(0, 3)] || SMALL.hum, tree = (u, v, s, k = H(u, v, 8), far = false) => { // (far: the light copy, for rows of them and past the border; 'small': a yard's own)
      if (log) { log.push(['tree', [u, v, s, k, far]]); const l = log; log = null; tree(u, v, s, k, far); log = l; return; } // (they stand in the trees' own mesh, laid anew each time)
      const L = far === 'small' ? small : far ? light : look, key = L[(k * L.length) | 0], id = [B.side, B.k, key, u | 0, v | 0].join(); if (gone.has(id) || wet(u, v)) return; const r = grown(key), t = 1.12 + 0.3 * H(u, v, 9); if (far === true && r.idx.length > 800 && H(u, v, 12) < 0.45) return; if (!far) { if (treeTris + r.idx.length / 3 > ROOM.trees) return; treeTris += r.idx.length / 3; }
      const h = heap(B, 'green', leafMaterial()), at = h.add(r, X(u), ground(u, v) - 0.15, Z(v), H(u, v, 7) * 6.28, s, age === 5 ? [t * 0.72, t * 0.55, t * 0.5] : [t, t * (0.96 + 0.08 * H(u, v, 10)), t * 0.96], 8); note(h, at, u, v, 2.4, 300, 'tree', id); field.shade(u, v, 5.5 * s + 1, 0.6); n++;
    };
    const fire = (u, v, y, s = 1) => { if (log) log.push(['fire', [u, v, y, s]]); if (B.fires.length < 7) B.fires.push([(B.side ? S.W - u : u), v + B.oy, ground(u, v) + y, s]); };
    const T = { age, side: B.side, L, plan, put, prop, tree, fire, H, field, race: B.race, S, ground, sea: B.sea, shut: B.shut, v0: B.v0, v1: B.v1, model: (key, base) => { const q = [RK[B.race] || 'hum', key, base, age], m = bldModel(...q); if (!m && late.length < 40) late.push(q); return m; }, full: () => { const t = total(); return t > (log ? ROOM.fixed : ROOM.all) || t - from > (log ? ROOM.fixed : ROOM.scenes[age] || ROOM.scenes.all); } };
    for (const f of [EDGES[age], KERBS, SQUARE, FRONTGATE, WALLS, ANNEX, WORKS, HOUSES, STREET[age], WAYS[age], STORES, SCENES, OUTSIDE]) if (f) {
      const l = f === EDGES[age] ? fixed.log[0] : f === OUTSIDE ? fixed.log[1] : null; let k = 0;
      if (l && kept) { for (const [q, a] of l) { if (q === 'tree') tree(...a); else if (q === 'fire') fire(...a); else field[q](...a); if (++k % 60 === 0) yield; } yield; continue; }
      log = l; B.tally.push([f === EDGES[age] ? 'edge' : f.name || k, from = total()]); for (const _ of f(T)) if (++k % 4 === 0 || n > 40) { n = 0; yield; } B.tally[B.tally.length - 1][1] = Math.round(total() - from); log = null; yield;
    }
    B.things.push(...fixed.things);
  }
  function show(B) { if (!B.heaps) return; for (const [k, h] of Object.entries(B.heaps)) { if (k === 'edge') { if (B.fixed && B.fixed.shown) continue; if (B.fixed) B.fixed.shown = true; } const c = TEAM[B.side], green = k === 'green'; h.end(p => green ? p.put(B.at[0], 0, B.at[1], 0, 1, 0, 1, 0, 1, 1, 1, 0, 0, 0, 0, 1e5) : p.put(B.at[0], 0, B.at[1], 0, 1, 0, 0, 0, c[0], c[1], c[2], 0, 0, 0, 0, 1e5)); } }

  const BITS = { wood: ['#6b4a30', '#9a7652', '#b89466'], stone: ['#8f877a', '#a39c8d', '#6d675c'], iron: ['#4d5157', '#33363b', '#7a5a44'], tree: ['#5f8b3b', '#41702f', '#5c4231'], cloth: ['#c4ba9b', '#8b8064', '#6b4a30'], straw: ['#c8a659', '#a88a45'] };
  return {
    lay, show, bases(l) { for (const B of bases) if (B.heaps) for (const h of Object.values(B.heaps)) h.dispose(); bases = l; },
    // something came in that a base was laid out without
    stale() { if (waits.size) for (const k of waits) if (propModel(k) !== undefined) { waits.clear(); stale = true; break; } if (late.some(q => bldModel(...q))) stale = true; if (!stale || !page) return false; stale = false; late.length = 0; return true; },
    // thin smoke over the fires, wherever one can see them
    update(s, o, dt) {
      if (!(dt > 0) || (puff -= dt) > 0) return; puff = 0.11; const fx = w.fx(); if (!fx || !fx.chimney) return; let n = 0; for (const B of bases) if (B.fires) n += B.fires.length; if (!n) return;
      let k = (Math.random() * n) | 0; for (const B of bases) if (B.fires) { if (k < B.fires.length) { const [x, y, h, z] = B.fires[k]; if (w.seen(x, y)) fx.chimney(w.X(x), h, w.Z(y), 0.55 * z, 0); return; } k -= B.fires.length; }
    },
    blast(x, y, r, dmg, fire, vis) {
      if (!(dmg > 0)) return; const fx = w.fx(), map = w.map(); r = Math.max(6, r);
      for (const B of bases) { if (!B.things || x < B.x0 - r || x > B.x0 + B.nx * 2 + r || y < B.y0 - r || y > B.y0 + B.ny * 2 + r) continue;
        for (const q of B.things) {
          if (q.hp <= 0) continue; const d = Math.max(0, Math.hypot(q.x - x, q.y - y) - q.r); if (d >= r) continue; q.hp -= dmg * (1 - 0.6 * d / r); if (q.hp > 0) { q.h.char(q.at, 0.72); continue; }
          q.h.hide(q.at); if (q.id && map) { let g = GONE.get(map); if (!g) GONE.set(map, g = new Set()); g.add(q.id); }
          if (fx && vis && w.seen(q.x, q.y)) { const X = w.X(q.x), Y = w.hS(q.x, q.y), Z = w.Z(q.y); fx.chunks(X, Y + 3, Z, 5, 14, BITS[q.kind] || BITS.wood, q.kind === 'tree' ? { size: 0.48, thin: 0.3 } : { size: 0.9, life: 1.4 }); for (let i = 0; i < 3; i++) fx.dust(X + (Math.random() - 0.5) * q.r, Y + 2, Z + (Math.random() - 0.5) * q.r, 3 + q.r * 0.5, 0.5); }
        } }
    },
    stats() { let tris = 0, draws = 0, n = 0; for (const B of bases) { if (B.heaps) for (const h of Object.values(B.heaps)) if (h.ni) { tris += h.ni / 3; draws++; } n += (B.things || []).length; } return { tris, draws, things: n, ...st }; }
  };
}
