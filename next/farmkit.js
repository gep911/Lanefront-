// Lanefront "next" renderer: how farms, villages and ruins are put together (farmland.js lays them out). One material and one picture
// (farmatlas.js) for all of it: crops, hedges, walls, fences, sheaves, woodpiles, washing, ivy, fallen stones.
//   Build  a model in the making: triangles with smooth normals, a place in the picture, a colour and a wind code each
//   Place  many things merged into one mesh (all the farms, villages and ruins of a land), of which each can still be broken by itself: it gives
//          wreckables.js what a pool gives it (a, touch) and works the thing's own vertices over on the CPU when it is hit
// Sizes in sim pixels: people, tools and crops at 5 to the metre, y up.
import * as THREE from 'three/webgpu';
import { attribute, float, mix, normalViewGeometry, step, texture, uv, vec3 } from 'three/tsl';
import { Pool, STRIDE, rigMaterial } from './rig.js';
import { M, rng, col } from './kit.js';
import { farmAtlas, uvOf, CELLS, FA } from './farmatlas.js';
import { HEARTH } from './hearth.js';
import { LAY, SPAN, deepOf, layFlag, layerOf, leanOn, overPage, scanAt } from './walls.js';

let mat = null;
export function farmMaterial() {
  if (mat) return mat;
  const layer = layerOf(attribute('vcol', 'vec4').w).toVar(), S = scanAt(uv(), layer), page = texture(farmAtlas(), uv()); // (straw, boards, plaster and shingles are scans: walls.js; everything else lies on the farm's own page)
  mat = rigMaterial({ map: farmAtlas(), skin: at => overPage(page, at, S, layer), normals: true, leafMip: FA, land: 'tint', side: THREE.DoubleSide });
  // the panes (the pictures win0 .. win3) are dark glass by day, with the sky in it, and light up as it gets dark
  const at = uv(), [, y0, , yh] = CELLS.win0, x1 = CELLS.win3[0] + CELLS.win3[2], pane = step(at.x, x1 / FA).mul(step(y0 / FA, at.y)).mul(step(at.y, (y0 + yh) / FA)), dark = HEARTH.on.clamp(0, 1), [gx, gy, gw] = CELLS.glass, lampGlass = step(gx / FA, at.x).mul(step(at.x, (gx + gw) / FA)).mul(step(gy / FA, at.y)); // (the lamps' glass keeps its colour by day)
  const own = step(layer, 0.5); mat.colorNode = mat.colorNode.mul(mix(vec3(1, 1, 1), mix(vec3(0.15, 0.44, 3.4), vec3(1, 1, 1), dark), pane.mul(own))); mat.emissiveNode = mat.emissiveNode.mul(mix(float(1), dark, pane.add(lampGlass).mul(own)));
  const deep = deepOf(layer).mul(step(0.5, layer)).toVar(); mat.normalNode = leanOn(S.hx.mul(deep), S.hy.mul(deep), normalViewGeometry); // (a leaf is lit as part of the mass it stands in, from both sides alike)
  return mat;
}

const UV = {}; for (const k in CELLS) UV[k] = uvOf(k);
export const cellOf = k => UV[k];
export { layFlag };
const SWAY = M.SWAY, CLOTH = M.CLOTH, GLOW = 2, W1 = [1, 1, 1];
const PXU = 27; // the picture's pixels to a sim pixel on solid things
// solid things that are laid with a scan (walls.js) in place of the farm's own page, and the colour that page had them in
const SCAN = { planks: ['boards', [0.25, 0.178, 0.112]], bark: ['boards', [0.23, 0.165, 0.105]], thatch: ['thatch', [0.27, 0.215, 0.128]], shingle: ['shingle', [0.33, 0.33, 0.33]], plaster: ['plaster', [0.58, 0.58, 0.58]] };
const scanned = (cell, c, f = 0) => { const s = SCAN[cell]; return s ? [[c[0] * s[1][0], c[1] * s[1][1], c[2] * s[1][2]], f + layFlag(s[0])] : [c, f]; };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
export const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k], mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const _m = new THREE.Matrix4(), _e = new THREE.Euler();

const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z); // (Math.hypot is many times slower)
export class Build {
  constructor(seed = 1) { this.p = []; this.n = []; this.u = []; this.c = []; this.r = []; this.i = []; this.m = new THREE.Matrix4(); this.st = []; this.d = 0; this.rig = [0, 0, 0, 0]; this.R = rng(seed); this.dark = 1; this.count = 0; this.into = null; this.marks = []; }
  rnd(a, b) { return a + (b - a) * this.R(); }
  pick(l) { return l[(this.R() * l.length) | 0]; }
  push() { const s = this.st[this.d] || (this.st[this.d] = [new THREE.Matrix4(), null]); s[0].copy(this.m); s[1] = this.rig; this.d++; return this; }
  pop() { const s = this.st[--this.d]; this.m.copy(s[0]); this.rig = s[1]; return this; }
  at(x, y = 0, z = 0) { const e = this.m.elements; e[12] += e[0] * x + e[4] * y + e[8] * z; e[13] += e[1] * x + e[5] * y + e[9] * z; e[14] += e[2] * x + e[6] * y + e[10] * z; return this; }
  rot(x = 0, y = 0, z = 0) { this.m.multiply(_m.makeRotationFromEuler(_e.set(x, y, z, 'YXZ'))); return this; }
  sc(x, y = x, z = x) { this.m.multiply(_m.makeScale(x, y, z)); return this; }
  // a frame of its own: its foot at o, its axes along X, Y, Z (each 1 long)
  frame(o, X, Y, Z) { this.m.multiply(_m.fromArray([X[0], X[1], X[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, o[0], o[1], o[2], 1])); return this; }
  // what follows bends in the wind about the present frame's foot (h: so far up; more height, more bend); cloth: a banner hung there
  sway(up = 0) { const e = this.m.elements; this.rig = [e[4] * up + e[12], e[5] * up + e[13], e[6] * up + e[14], SWAY]; return this; }
  cloth(x = 0, y = 0, z = 0) { const e = this.m.elements; this.rig = [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14], CLOTH + 16]; return this; }
  still() { this.rig = [0, 0, 0, 0]; return this; }
  vert(x, y, z, nx, ny, nz, u, v, c, k = 1, f = 0) {
    const e = this.m.elements, kk = k * this.dark, X = e[0] * nx + e[4] * ny + e[8] * nz, Y = e[1] * nx + e[5] * ny + e[9] * nz, Z = e[2] * nx + e[6] * ny + e[10] * nz, l = len3(X, Y, Z) || 1, g = this.rig, i = this.count++;
    const px = e[0] * x + e[4] * y + e[8] * z + e[12], py = e[1] * x + e[5] * y + e[9] * z + e[13], pz = e[2] * x + e[6] * y + e[10] * z + e[14], t = this.into;
    if (!t) { this.p.push(px, py, pz); this.n.push(X / l, Y / l, Z / l); this.u.push(u, v); this.c.push(c[0] * kk, c[1] * kk, c[2] * kk, f); this.r.push(g[0], g[1], g[2], g[3]); return i; }
    if (i < t.count) { const a = (t.v0 + i) * 3, b = (t.v0 + i) * 4, { p, n, c: C, r } = t.src; p[a] = px; p[a + 1] = py; p[a + 2] = pz; n[a] = X / l; n[a + 1] = Y / l; n[a + 2] = Z / l; C[b] = c[0] * kk; C[b + 1] = c[1] * kk; C[b + 2] = c[2] * kk; C[b + 3] = f; r[b] = g[0]; r[b + 1] = g[1]; r[b + 2] = g[2]; r[b + 3] = g[3]; } // (a thing drawn again in its place: Place.redraw)
    return i;
  }
  // a scan (walls.js) in px of the field: where (u, v) lies on it, and the flag its corners carry
  lay(k, u, v) { const s = SPAN[LAY[k]]; return [u / s, v / s]; }
  flag(k) { return layFlag(k); }
  tri(a, b, c) { if (!this.into) this.i.push(a, b, c); }
  // what fn draws lies loose on the ground: a crater under it takes it away (Place.dig)
  piece(fn) { const a = this.count; fn(); if (this.count > a) (this.loose || (this.loose = [])).push([a, this.count]); }
  quad(a, b, c, d) { if (!this.into) this.i.push(a, b, c, a, c, d); }
  // a cut-out picture on four corners: its foot from a to b, its top from d to c; na, nt: the normals at the foot and the top;
  // cb, ct: how light there. s: the part of the picture [u0, v0, u1, v1] (0..1, v from the top), turned over by u1 < u0
  card(name, a, b, c, d, o = {}) {
    const [U0, V0, U1, V1] = UV[name], s = o.s || [0, 0, 1, 1], u0 = lerp(U0, U1, s[0]), u1 = lerp(U0, U1, s[2]), v0 = lerp(V0, V1, s[1]), v1 = lerp(V0, V1, s[3]);
    let na = o.na, nt = o.nt || o.na; if (!na) { const x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], y = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; na = nt = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]; }
    const cl = o.col || W1, kb = o.kb ?? 1, kt = o.kt ?? 1, f = o.f || 0;
    const A = this.vert(...a, ...na, u0, v1, cl, kb, f), B = this.vert(...b, ...na, u1, v1, cl, kb, f), C = this.vert(...c, ...nt, u1, v0, cl, kt, f), D = this.vert(...d, ...nt, u0, v0, cl, kt, f);
    this.quad(A, B, C, D); return [A, B, C, D];
  }
  // a stand of leaves, its foot at (x, y, z), w wide, h high, turned by yaw, leaning back by lean; bent: the share above the bend
  // leans out by `out` more (ears that nod over)
  stand(name, x, y, z, w, h, yaw, o = {}) {
    const c = Math.cos(yaw), s = Math.sin(yaw), lean = o.lean || 0, fold = o.fold || 0, out = o.out || 0, nx = s, nz = c; // (faces +z at yaw 0)
    const P = (u, t, off) => [x + c * u + nx * off, y + t, z - s * u + nz * off], up = o.up ?? 0.9, na = [nx * 0.75, up * 0.7, nz * 0.75], nt = [nx * 0.45, up, nz * 0.45];
    const hw = w / 2, tw = hw * (o.flare || 1), S = o.s || [0, 0, 1, 1];
    if (!fold) { this.card(name, P(-hw, 0, 0), P(hw, 0, 0), P(tw, h * Math.cos(lean), h * Math.sin(lean)), P(-tw, h * Math.cos(lean), h * Math.sin(lean)), { na, nt, kb: o.kb ?? 0.55, kt: o.kt ?? 1, col: o.col, s: S }); return; }
    const y1 = h * (1 - fold) * Math.cos(lean), o1 = h * (1 - fold) * Math.sin(lean), y2 = y1 + h * fold * Math.cos(lean + out), o2 = o1 + h * fold * Math.sin(lean + out), mv = lerp(S[1], S[3], fold), mw = lerp(hw, tw, 1 - fold);
    this.card(name, P(-hw, 0, 0), P(hw, 0, 0), P(mw, y1, o1), P(-mw, y1, o1), { na, nt: na, kb: o.kb ?? 0.4, kt: o.km ?? 0.8, col: o.col, s: [S[0], mv, S[2], S[3]] });
    this.card(name, P(-mw, y1, o1), P(mw, y1, o1), P(tw, y2, o2), P(-tw, y2, o2), { na, nt, kb: o.km ?? 0.8, kt: o.kt ?? 1, col: o.col, s: [S[0], S[1], S[2], mv] });
  }
  // a spray of leaves lying on a surface at (x, y, z) that faces n, s across, turned by a: four triangles, its middle standing out
  spray(name, x, y, z, n, s, a, c = W1, k = 1, puff = 0.18, edge = 0.72) {
    const l = len3(n[0], n[1], n[2]) || 1, N = [n[0] / l, n[1] / l, n[2] / l], q = Math.abs(N[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let X = [q[1] * N[2] - q[2] * N[1], q[2] * N[0] - q[0] * N[2], q[0] * N[1] - q[1] * N[0]]; const xl = len3(X[0], X[1], X[2]); X = [X[0] / xl, X[1] / xl, X[2] / xl]; const Y = [N[1] * X[2] - N[2] * X[1], N[2] * X[0] - N[0] * X[2], N[0] * X[1] - N[1] * X[0]];
    const ca = Math.cos(a), sa = Math.sin(a), h = s / 2, [U0, V0, U1, V1] = UV[name], id = [];
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const u = (i * ca - j * sa) * h, v = (i * sa + j * ca) * h; id.push(this.vert(x + X[0] * u + Y[0] * v, y + X[1] * u + Y[1] * v, z + X[2] * u + Y[2] * v, N[0] + (X[0] * u + Y[0] * v) / s * 1.1, N[1] + (X[1] * u + Y[1] * v) / s * 1.1 + 0.15, N[2] + (X[2] * u + Y[2] * v) / s * 1.1, i < 0 ? U0 : U1, j < 0 ? V1 : V0, c, k * edge)); }
    const m = this.vert(x + N[0] * s * puff, y + N[1] * s * puff, z + N[2] * s * puff, N[0], N[1] + 0.15, N[2], (U0 + U1) / 2, (V0 + V1) / 2, c, k);
    this.tri(id[0], id[1], m); this.tri(id[1], id[2], m); this.tri(id[2], id[3], m); this.tri(id[3], id[0], m);
  }
  // the part of a solid's picture that covers a x b sim pixels, somewhere in it (turn: its grain runs the other way)
  patch(name, a, b, turn = false) {
    if (SCAN[name]) { const k = SCAN[name][0], s = SPAN[LAY[k]], [p, q] = turn ? [b / s, a / s] : [a / s, b / s], u = this.R() * 4, r = this.R(), v = k === 'boards' && q < 0.2 ? (((r * 5) | 0) + 0.5) / 5 - q / 2 : r * 4; return [u, v, u + p, v + q]; } // (what is narrower than a board is cut from one)
    const [U0, V0, U1, V1] = UV[name], cw = (U1 - U0) * FA / PXU, ch = (V1 - V0) * FA / PXU, [p, q] = turn ? [b, a] : [a, b], fu = Math.min(1, p / cw), fv = Math.min(1, q / ch), u = U0 + (U1 - U0) * (1 - fu) * this.R(), v = V0 + (V1 - V0) * (1 - fv) * this.R();
    return [u, v, u + (U1 - U0) * fu, v + (V1 - V0) * fv];
  }
  // a solid with eight corners [x, y, z]: 0-3 the foot (-x-z, +x-z, +x+z, -x+z), 4-7 the top likewise. o.cell, col, round (0 flat
  // faces .. 1 lit like a ball), whole (each face shows the whole picture: stones), lo/hi: how light at the foot and the top, open:
  // faces left out, f: flags, grain: 'x' the picture's u along x (boards, beams)
  hexa(P, o = {}) {
    const cx = [0, 1, 2].map(k => P.reduce((a, p) => a + p[k], 0) / 8), cell = o.cell || 'white', [cs, fs] = scanned(cell, o.col || W1, o.f || 0), rd = o.round ?? 0.25, lo = o.lo ?? 0.7, hi = o.hi ?? 1, skip = o.open || '';
    const FC = [['t', 7, 6, 5, 4], ['s', 3, 2, 6, 7], ['n', 1, 0, 4, 5], ['e', 2, 1, 5, 6], ['w', 0, 3, 7, 4], ['b', 0, 1, 2, 3]];
    for (const [k, a, b, c, d] of FC) {
      if (skip.includes(k) || (k === 'b' && !o.under)) continue;
      const A = P[a], B = P[b], C = P[c], D = P[d], ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nl = len3(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      const L = len3(ux, uy, uz), H = len3(vx, vy, vz), side = k === 't' || k === 'b', end = (k === 'e' || k === 'w') && o.end;
      const cn = end ? o.end : cell, cl = end ? o.col || W1 : cs, fl = end ? o.f || 0 : fs, uv = (o.whole && !SCAN[cn]) || end ? UV[cn] : this.patch(cn, L, H, o.grain === 'y' ? !side : false), t = o.whole ? (this.R() * 4) | 0 : 0, U = [[uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]], [uv[0], uv[1]]];
      const turned = o.grain === 'y' && !side && !end && !o.whole, id = [A, B, C, D].map((p, i) => {
        const dx = p[0] - cx[0], dy = p[1] - cx[1], dz = p[2] - cx[2], dl = len3(dx, dy, dz) || 1, top = (side ? k === 't' : i > 1), uu = turned ? [[uv[0], uv[1]], [uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]]][i] : U[(i + t) % 4];
        return this.vert(p[0], p[1], p[2], nx + dx / dl * rd * 1.6, ny + dy / dl * rd * 1.6, nz + dz / dl * rd * 1.6, uu[0], uu[1], cl, k === 'b' ? lo * 0.6 : top ? hi : lo, fl);
      });
      this.quad(...id);
    }
    return this;
  }
  // a box standing at (x, y, z): w, h, d; o.jit: its corners pushed about by so much; o.tw, o.td: its top smaller by these shares
  box(w, h, d, x, y, z, o = {}) {
    const j = o.jit || 0, q = () => (this.R() - 0.5) * 2 * j, a = w / 2, b = d / 2, tw = o.tw ?? 1, td = o.td ?? 1, P = [];
    for (const [ty, sx, sz] of [[0, 1, 1], [h, tw, td]]) for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.push([x + i * a * sx + q(), y + ty + (ty ? q() : 0), z + k * b * sz + q()]);
    return this.hexa(P, o);
  }
  // a beam between two points, w x h thick, its boards or bark along it (o.end: the picture on its ends)
  beam(a, b, w, h = w, o = {}) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-3;
    this.push(); this.m.multiply(new THREE.Matrix4().makeBasis(...basis(dx / L, dy / L, dz / L)).setPosition(a[0], a[1], a[2])); if (o.roll) this.rot(o.roll, 0, 0);
    this.box(L, h, w, L / 2, -h / 2, 0, { cell: 'bark', end: 'logend', under: true, lo: 0.78, ...o }); return this.pop();
  }
  // a round pole between two points, r0 thick at a, r1 at b
  log(a, b, r0, r1 = r0, seg = 6, o = {}) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-3, uv = o.uv || this.patch(o.cell || 'bark', L, 2.2), [cl, fl] = o.uv ? [o.col || W1, 0] : scanned(o.cell || 'bark', o.col || W1), ka = o.ka ?? 1, kb = o.kb ?? 1, rl = this.R() * 6.28;
    this.push(); this.m.multiply(new THREE.Matrix4().makeBasis(...basis(dx / L, dy / L, dz / L)).setPosition(a[0], a[1], a[2]));
    const ids = []; for (const [t, r, k] of [[0, r0, ka], [L, r1, kb]]) { const row = []; for (let i = 0; i <= seg; i++) { const an = rl + i / seg * Math.PI * 2, c = Math.cos(an), s = Math.sin(an); row.push(this.vert(t, c * r, s * r, 0, c, s, t ? uv[2] : uv[0], lerp(uv[1], uv[3], Math.abs(i / seg * 2 - 1)), cl, k * (0.86 + 0.14 * (0.5 + 0.5 * c)), fl)); } ids.push(row); }
    for (let i = 0; i < seg; i++) this.quad(ids[0][i], ids[1][i], ids[1][i + 1], ids[0][i + 1]);
    if (o.caps !== false) for (const [t, r, k, s] of [[0, r0, ka, -1], [L, r1, kb, 1]]) { if (r < 0.12) continue; const E = UV[o.capCell || 'logend'], ce = o.capCol || o.col || W1, m = this.vert(t, 0, 0, s, 0, 0, (E[0] + E[2]) / 2, (E[1] + E[3]) / 2, ce, k), row = []; for (let i = 0; i <= seg; i++) { const an = rl + i / seg * Math.PI * 2, c = Math.cos(an), q = Math.sin(an); row.push(this.vert(t, c * r, q * r, s, 0, 0, lerp(E[0], E[2], 0.5 + 0.46 * c), lerp(E[1], E[3], 0.5 + 0.46 * q), ce, k * 0.92)); } for (let i = 0; i < seg; i++) this.tri(m, row[i], row[i + 1]); }
    return this.pop();
  }
  // a turned body about y: rings [radius, y, light] from the foot up; o.cell with `turns` pictures round it; o.wob: uneven
  lathe(prof, seg, o = {}) {
    const cell = o.cell || 'white', [cl, fl] = scanned(cell, o.col || W1, o.f || 0), rows = [], turns = o.turns || 1, wob = o.wob || 0, W = []; let uv = UV[cell]; if (SCAN[cell]) { let l = 0, r = 0; prof.forEach((p, i) => { if (i) l += Math.hypot(p[0] - prof[i - 1][0], p[1] - prof[i - 1][1]); r = Math.max(r, p[0]); }); uv = this.patch(cell, r * 5 / turns, l); } for (let i = 0; i < seg; i++) W.push(1 + (this.R() - 0.5) * 2 * wob); W.push(W[0]);
    let len = 0; const S = prof.map((p, i) => (len += i ? Math.hypot(p[0] - prof[i - 1][0], p[1] - prof[i - 1][1]) : 0));
    prof.forEach(([r, y, k = 1], j) => {
      const a = prof[Math.max(0, j - 1)], b = prof[Math.min(prof.length - 1, j + 1)], tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty) || 1, nr = ty / tl, ny = -tx / tl, row = [];
      for (let i = 0; i <= seg; i++) { const an = i / seg * Math.PI * 2, c = Math.cos(an), s = Math.sin(an), rr = r * W[i] * (o.rib ? 1 + o.rib * (i % 2 ? -1 : 1) : 1), kk = k * (o.rib && i % 2 ? 0.62 : 1), t = i / seg * turns, f = t - Math.floor(t), uu = turns > 1 ? (Math.floor(t) % 2 ? 1 - f : f) : f || (i ? 1 : 0); row.push(this.vert(c * rr, y, s * rr, c * nr, ny, s * nr, lerp(uv[0], uv[2], uu), lerp(uv[3], uv[1], o.lap ? S[j] / len * o.lap % 1 : S[j] / len), cl, kk, fl)); }
      rows.push(row);
    });
    for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < seg; i++) this.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]);
    return this;
  }
  // a blade or band bent over the points of a line, w wide at its foot, w1 at its tip
  band(name, pts, w, w1, o = {}) {
    const [U0, V0, U1, V1] = UV[name], n = pts.length, cl = o.col || W1, rows = [];
    pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], t = i / (n - 1), dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, sx = -dz / l, sz = dx / l, hw = lerp(w, w1, t) / 2, dl = Math.hypot(dx, dy, dz) || 1, nn = [-dx * dy / dl / l * 0.8, l / dl + 0.25, -dz * dy / dl / l * 0.8], k = lerp(o.kb ?? 0.6, o.kt ?? 1, Math.min(1, t * 1.6)), v = lerp(V1, V0, t); rows.push([this.vert(p[0] - sx * hw, p[1], p[2] - sz * hw, nn[0] - sx * 0.3, nn[1], nn[2] - sz * 0.3, U0, v, cl, k), this.vert(p[0] + sx * hw, p[1], p[2] + sz * hw, nn[0] + sx * 0.3, nn[1], nn[2] + sz * 0.3, U1, v, cl, k)]); });
    for (let i = 0; i + 1 < n; i++) this.quad(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]);
  }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.count; let top = 0; for (let i = 1; i < this.p.length; i += 3) if (this.p[i] > top) top = this.p[i];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.u), 2));
    g.setAttribute('vcol', new THREE.BufferAttribute(new Float32Array(this.c), 4)); g.setAttribute('rig', new THREE.BufferAttribute(new Float32Array(this.r), 4)); g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1));
    g.userData = { attrs: ['position', 'normal', 'uv', 'vcol', 'rig'], top, tris: this.i.length / 3 }; return g;
  }
}
// each bit of a model notes where it begins: what is broken loses whole stones and leaves, not halves of them (Place.bake)
for (const k of ['hexa', 'lathe', 'log', 'card', 'stand', 'spray', 'band']) { const f = Build.prototype[k]; Build.prototype[k] = function (...a) { if (this.marks[this.marks.length - 1] !== this.count) this.marks.push(this.count); return f.apply(this, a); }; }
function basis(x, y, z) { // x along the beam, y as upright as it can be
  const X = new THREE.Vector3(x, y, z), Z = Math.abs(y) > 0.95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(-z, 0, x).normalize(); // (level, square to the beam)
  if (Math.abs(y) > 0.95) Z.addScaledVector(X, -Z.dot(X)).normalize();
  return [X, new THREE.Vector3().crossVectors(Z, X).normalize(), Z];
}

// ---------------------------------------------------------------- a place: many things in one mesh
export class Place {
  constructor(name, seed, look) { this.name = name; this.b = new Build(seed); this.things = []; this.look = look || {}; this.a = new Float32Array(STRIDE * 32); this.n = 0; }
  // one thing, drawn by fn about its own foot, put at world (x, y, z), turned by yaw, s times its size. Returns its number
  thing(x, y, z, yaw, s, fn) {
    const b = this.b, v0 = b.count, i = this.n++; if (this.n * STRIDE > this.a.length) { const A = new Float32Array(this.a.length * 2); A.set(this.a); this.a = A; }
    b.m.identity(); b.d = 0; b.still(); b.dark = 1; fn(b); b.m.identity(); b.still();
    this.a.set([x, y, z, yaw, s, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5], i * STRIDE); this.things.push([v0, b.count]); return i;
  }
  top(i) { const [a, e] = this.things[i]; let t = 0; const p = this.src ? this.src.p : this.b.p; for (let k = a; k < e; k++) if (p[k * 3 + 1] > t) t = p[k * 3 + 1]; return t; }
  // the mesh; ox, oz: its middle in the world (the wind and the fog read it there). step by step (a millisecond or so each) where a battle is going on: *raise
  mesh(grp, ox, oy, oz) { for (const _ of this.raise(grp, ox, oy, oz)); return this.live ? this : null; }
  *raise(grp, ox, oy, oz) {
    const b = this.b, src = this.src = {}, F = k => new Float32Array(b[k]); if (!b.i.length) return;
    this.o = [ox, oy, oz]; this.loose = b.loose || []; this.marks = Uint32Array.from(b.marks); for (const k of 'pncr') { src[k] = F(k); yield; }
    let top = 0; const g = this.geo = new THREE.BufferGeometry(), at = (k, a, n) => { const t = new THREE.BufferAttribute(a, n); if (k !== 'uv') t.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, t); }; for (let i = 1; i < src.p.length; i += 3) if (src.p[i] > top) top = src.p[i];
    at('position', src.p.slice(), 3); at('normal', src.n.slice(), 3); at('uv', F('u'), 2); at('vcol', src.c.slice(), 4); at('rig', src.r.slice(), 4); yield; g.setIndex(new THREE.BufferAttribute(b.count > 65535 ? new Uint32Array(b.i) : new Uint16Array(b.i), 1)); g.userData = { attrs: ['position', 'normal', 'uv', 'vcol', 'rig'], top, tris: b.i.length / 3 }; this.b = null; yield;
    for (let i = 0, n = 0; i < this.n; i++) { this.bake(i); n += this.things[i][1] - this.things[i][0]; if (n > 6000) { n = 0; yield; } }
    g.computeBoundingSphere(); const s = g.boundingSphere.clone(); s.center.x += ox; s.center.y += oy; s.center.z += oz; s.radius += 6;
    const L = this.look, p = this.pool = new Pool(grp, g, farmMaterial(), { cap: 1 }); p.mesh.name = 'farm:' + this.name; p.begin(); p.put(ox, oy, oz, 0, 1, 0, 0, L.snow || 0, 1, 1, 1, 0, 0, 0, 0, 1e5); p.end();
    p.mesh.geometry.boundingSphere = s; p.mesh.frustumCulled = true; this.live = true;
  }
  bake(i, v0 = this.things[i][0], v1 = this.things[i][1]) {
    const a = this.a, q = i * STRIDE, { p, n, c, r } = this.src, g = this.geo.attributes, P = g.position.array, N = g.normal.array, C = g.vcol.array, G = g.rig.array;
    const x = a[q] - this.o[0], y = a[q + 1] - this.o[1], z = a[q + 2] - this.o[2], cs = Math.cos(a[q + 3]), sn = Math.sin(a[q + 3]), s = a[q + 4], ch = a[q + 14], cut = a[q + 15], k = 1 - 0.84 * ch;
    const M = this.marks, snapped = cut < 1e4; let m = 0, end = v0, low = 0, tall = false; if (snapped) { let a = 0, b = M.length; while (a < b) { const c = (a + b) >> 1; if (M[c] > v0) b = c; else a = c + 1; } m = a; } // (m: the first bit that begins after v0)
    for (let v = v0; v < v1; v++) {
      if (snapped && v === end) { end = Math.min(v1, m < M.length ? M[m] : v1); m++; let y0 = 1e9, y1 = -1e9; for (let q = v; q < end; q++) { const h = p[q * 3 + 1]; if (h < y0) y0 = h; if (h > y1) y1 = h; } low = (y0 + y1) / 2 > cut ? 1 : 0; tall = y1 - y0 > 3.4; }
      const j = v * 3, w = v * 4, gone = snapped && low, px = gone ? 0 : p[j], py = gone ? -40 : tall ? Math.min(p[j + 1], cut) : p[j + 1], pz = gone ? 0 : p[j + 2];
      P[j] = (px * cs + pz * sn) * s + x; P[j + 1] = py * s + y; P[j + 2] = (pz * cs - px * sn) * s + z; N[j] = n[j] * cs + n[j + 2] * sn; N[j + 1] = n[j + 1]; N[j + 2] = n[j + 2] * cs - n[j] * sn;
      C[w] = c[w] * k; C[w + 1] = c[w + 1] * k; C[w + 2] = c[w + 2] * k; C[w + 3] = ch > 0.3 && (c[w + 3] & GLOW) ? c[w + 3] - GLOW : c[w + 3];
      G[w] = (r[w] * cs + r[w + 2] * sn) * s + x; G[w + 1] = r[w + 1] * s + y; G[w + 2] = (r[w + 2] * cs - r[w] * sn) * s + z; G[w + 3] = cut < 1e4 ? 0 : r[w + 3]; // (what is broken off no longer sways)
    }
  }
  sent(v0, v1) { const g = this.geo.attributes; for (const [k, m] of [['position', 3], ['normal', 3], ['vcol', 4], ['rig', 4]]) { g[k].addUpdateRange(v0 * m, (v1 - v0) * m); g[k].needsUpdate = true; } }
  touch(i) { if (!this.live) return; this.bake(i); const [a, e] = this.things[i]; if (e > a) this.sent(a, e); }
  // a crater at (x, z) in the world, r wide: what lay there is gone, at its rim it moves with the ground (hAt(x, z): how high that is now; settle: before)
  dig(x, z, r, hAt) {
    if (!this.live || !this.loose.length) return; const P = this.geo.attributes.position.array, lx = x - this.o[0], lz = z - this.o[2];
    for (const q of this.loose) { const j = q[0] * 3, d = Math.hypot(P[j] - lx, P[j + 2] - lz); if (d > r * 1.7) continue; const h = hAt(P[j] + this.o[0], P[j + 2] + this.o[2]), i = this.things.findIndex(t => t[1] > q[0]), dy = d < r * 1.05 ? -80 : h - q[2]; if (!dy) continue; q[2] = h; for (let v = q[0]; v < q[1]; v++) this.src.p[v * 3 + 1] += dy / (this.a[i * STRIDE + 4] || 1); this.bake(i, q[0], q[1]); this.sent(q[0], q[1]); }
  }
  settle(hAt) { const P = this.geo.attributes.position.array; for (const q of this.loose) q[2] = hAt(P[q[0] * 3] + this.o[0], P[q[0] * 3 + 2] + this.o[2]); }
  // thing i is drawn anew by fn, with just as many corners as before (a field wall of which a stretch has been knocked down); dry: nothing about it has changed
  redraw(i, fn, seed, dry = false) {
    if (!this.live) return; const b = new Build(seed), [v0, v1] = this.things[i], count = v1 - v0; b.into = { src: this.src, v0, count }; fn(b); if (b.count !== count) console.warn('farmland: a wall changed its size', b.count, count); if (!dry) this.touch(i);
  }
  dispose() { if (this.pool) this.pool.dispose(); this.live = false; }
}

// a sheet bent over nu x nv squares: P(u, v) -> [x, y, z, how light], its picture laid over it rep times (every other time mirrored)
export function sheet(b, nu, nv, P, o = {}) {
  const [U0, V0, U1, V1] = UV[o.cell || 'cloth'], [ru, rv] = o.rep || [1, 1], fold = q => { const m = q % 2; return m <= 1 ? m : 2 - m; }, Q = [], id = [], c = o.col || [1, 1, 1];
  if (b.marks[b.marks.length - 1] !== b.count) b.marks.push(b.count); for (let j = 0; j <= nv; j++) { const r = []; for (let i = 0; i <= nu; i++) r.push(P(i / nu, j / nv)); Q.push(r); }
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = Q[j][i], a = Q[j][Math.min(nu, i + 1)], e = Q[j][Math.max(0, i - 1)], d = Q[Math.min(nv, j + 1)][i], f = Q[Math.max(0, j - 1)][i], X = [a[0] - e[0], a[1] - e[1], a[2] - e[2]], Y = [d[0] - f[0], d[1] - f[1], d[2] - f[2]];
    let n = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]]; const l = Math.hypot(...n) || 1, s = n[1] < 0 ? -1 / l : 1 / l; id.push(b.vert(p[0], p[1], p[2], n[0] * s, n[1] * s + 0.12, n[2] * s, lerp(U0, U1, fold(i / nu * ru)), lerp(V0, V1, fold(j / nv * rv)), c, p[3] ?? 1));
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { if (o.hole && o.hole(i, j)) continue; const k = j * (nu + 1) + i; b.quad(id[k], id[k + 1], id[k + nu + 2], id[k + nu + 1]); }
}

// ---------------------------------------------------------------- crops: one tuft or plant each, drawn many times over (their own pools).
// Built several times their size and put down as much smaller, so the wind bends them as far as it does a tree
export const CROP = { wheat: 4, stubble: 1, corn: 2, vine: 1, pumpkin: 1, cabbage: 1, cabbage2: 1 };
export function cropModel(kind) {
  const K = CROP[kind] || 1, b = new Build(300 + kind.length * 7 + (kind.charCodeAt(kind.length - 1) & 15)); b.sc(K);
  if (kind === 'wheat') { // stands of straw every way round, level on top, and sprigs of a few bearded ears that stand out over them
    b.sway(); const cells = ['wheat0', 'wheat1', 'wheat2'];
    for (let i = 0; i < 5; i++) { const a = i * 1.257 + b.rnd(-0.25, 0.25), d = i ? 0.75 : 0.1; b.stand(cells[i % 3], Math.sin(a) * d, 0, Math.cos(a) * d, b.rnd(3.2, 3.7), b.rnd(4.5, 5.2), a, { fold: 0.42, lean: 0.03, out: b.rnd(0.25, 0.6), flare: 1.05, kb: 0.4, km: 0.7, kt: b.rnd(0.94, 1.05), up: 1.05, s: i % 2 ? [1, 0, 0, 1] : null }); }
    for (let i = 0; i < 4; i++) { const a = i * 1.6 + 0.4, d = b.rnd(0.5, 1.2), u = [0.12, 0.4, 0.55, 0.28][i]; b.stand(cells[i % 3], Math.cos(a) * d, b.rnd(3, 3.6), Math.sin(a) * d, 1.35, b.rnd(2.3, 2.7), a + b.rnd(0.6, 2), { lean: b.rnd(0.15, 0.5), kb: 0.86, kt: 1.1, up: 1.2, s: [u, 0.02, u + 0.36, 0.5] }); }
  } else if (kind === 'stubble') for (let i = 0; i < 2; i++) b.stand('stubble', 0, -0.1, i ? 0.55 : -0.55, 5, b.rnd(1.5, 1.8), i ? 0.12 : Math.PI + 0.1, { lean: 0.22, kb: 0.68, kt: 1.02, up: 1.1 });
  else if (kind === 'corn') {
    b.sway(); for (let i = 0; i < 2; i++) b.stand('corn', 0, 0, 0, 6.2, 9.8, i * 1.571 + 0.3, { kb: 0.42, kt: 1.05, up: 0.8, s: i ? [1, 0, 0, 1] : null });
    for (let i = 0; i < 6; i++) { const a = i * 2.4 + b.rnd(-0.3, 0.3), y = 2 + i * 1.05, l = b.rnd(3, 4.1) * (1 - i * 0.05), h = b.rnd(1.1, 1.8), c = Math.cos(a), s = Math.sin(a); b.band('cornleaf', [[c * 0.2, y, s * 0.2], [c * l * 0.42, y + h, s * l * 0.42], [c * l, y + h * b.rnd(-0.6, 0.25), s * l]], 1.15, 0.3, { kb: 0.5, kt: 1.08, col: b.pick([[1, 1, 1], [1.05, 1, 0.8], [0.9, 1, 0.9]]) }); }
  } else if (kind === 'vine') for (let i = 0; i < 8; i++) { // pumpkin leaves, spread low over the ridge
    const a = i * 0.9 + b.rnd(-0.3, 0.3), d = i ? b.rnd(1.5, 3.3) : 0, t = b.rnd(0.25, 0.6); b.spray('vine', Math.cos(a) * d, b.rnd(0.7, 1.5) - d * 0.12, Math.sin(a) * d * 0.8, [Math.cos(a) * t, 1, Math.sin(a) * t], b.rnd(3.5, 4.6), b.rnd(0, 6.28), W1, b.rnd(0.72, 1.05), 0.1, 0.8); }
  else if (kind === 'pumpkin') { gourd(b, 1.75, 0, [0.93, 0.4, 0.075]); b.push().at(2.6, -0.3, 1.2).rot(0.3, 1, 0); gourd(b, 1.1, 1, [0.9, 0.5, 0.12]); b.pop(); for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.6; b.spray('vine', Math.cos(a) * 2.5, 0.8, Math.sin(a) * 2.3, [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5], 3.6, a, W1, 0.92, 0.1, 0.8); } }
  else { // a cabbage: a tight head in a rosette of leaves
    const c = kind, hd = kind === 'cabbage' ? [0.34, 0.5, 0.21] : [0.27, 0.11, 0.2], lc = kind === 'cabbage' ? [0.9, 1, 0.78] : [0.86, 0.78, 0.84];
    for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + r * 0.52, t = r ? 0.95 : 0.42, s = r ? 1.75 : 2.3, x = Math.cos(a), z = Math.sin(a), q = 0.3, w = s * 0.62; const o = [x * (q + s * Math.cos(t)), 0.15 + s * Math.sin(t), z * (q + s * Math.cos(t))], n0 = [-x * 0.4, 1, -z * 0.4], n1 = [x * 0.3, 1, z * 0.3]; b.card(c, [x * q + z * w * 0.55, 0.12, z * q - x * w * 0.55], [x * q - z * w * 0.55, 0.12, z * q + x * w * 0.55], [o[0] - z * w, o[1], o[2] + x * w], [o[0] + z * w, o[1], o[2] - x * w], { na: n0, nt: n1, kb: 0.42, kt: r ? 0.98 : 0.86, col: lc }); }
    b.lathe([[1.02, 0.35, 0.5], [1.12, 0.95, 0.8], [0.78, 1.6, 1.02], [0.02, 1.86, 1.1]], 7, { cell: 'rind', col: hd, wob: 0.06 });
  }
  return b.geometry();
}
export function gourd(b, r, v = 0, c = [0.93, 0.4, 0.075]) { // a ribbed pumpkin sunk a little into the earth, its stalk
  const h = r * 0.84; b.lathe([[r * 0.62, -0.15, 0.42], [r, h * 0.5, 0.8], [r * 0.96, h * 1.05, 1], [r * 0.62, h * 1.55, 1.02], [r * 0.14, h * 1.62, 0.7]], 16, { cell: 'rind', col: c, rib: 0.045 });
  b.log([0, h * 1.5, 0], [r * 0.25, h * 1.5 + r * 0.62, r * 0.12], r * 0.16, r * 0.1, 5, { col: [0.42, 0.5, 0.22] });
}

// ---------------------------------------------------------------- the looks of the lands: stone, wood, thatch, leaves (linear colours; the
// pictures of stone and cloth are near white, wood and thatch are painted brown and straw)
const C = (...l) => l.map(x => col(x));
export const LOOK = {
  human: { stone: C('#c9bb9d', '#b3a78a', '#d5c9af', '#a8a08c', '#c0ae8c'), moss: col('#8b9a4e'), wood: [[1.12, 1.2, 1.26], [0.9, 0.96, 1], [1.36, 1.42, 1.42], [0.76, 0.8, 0.82]], leaf: [[1.34, 1.3, 1.05], [1.12, 1.18, 0.82], [1.02, 1.24, 0.92], [1.36, 1.2, 0.8]], straw: C('#ffffff', '#f2e2c0'), snow: 0, dry: 0 },
  elf: { stone: C('#c3c4bd', '#b0b4ae', '#d0d0c6', '#a5aca6', '#bdc2ba'), moss: col('#5f8a48'), wood: [[1.5, 1.95, 2.7], [1.3, 1.7, 2.4], [1.75, 2.25, 3.1], [1.1, 1.5, 2.1]], leaf: [[1.14, 1.42, 1.1], [0.96, 1.3, 0.98], [1.34, 1.38, 1.18], [1.2, 1.42, 0.9]], straw: C('#fff4d0', '#f8e8b8'), snow: 0, dry: 0 },
  dwarf: { stone: C('#8d939c', '#7b828c', '#9aa0a6', '#6f7680', '#878b90'), moss: col('#5c6a58'), wood: [[0.86, 0.96, 1.12], [0.7, 0.8, 0.95], [1.02, 1.12, 1.26], [0.6, 0.68, 0.8]], leaf: C('#c8d8c0', '#b8c8b0', '#d0d0b8', '#a8b8a8'), straw: C('#e8dcc0', '#d8c8a8'), snow: 0.92, dry: 0.3 },
  orc: { stone: C('#98705a', '#805c48', '#a87e64', '#6f5244', '#8c6a50'), moss: col('#6a5a34'), wood: [[0.86, 0.8, 0.74], [0.66, 0.6, 0.56], [1.02, 0.95, 0.86], [0.52, 0.47, 0.44]], leaf: C('#c8a870', '#b89060', '#a89858', '#d0a860'), straw: C('#d8b880', '#c09c68'), snow: 0, dry: 0.8 }
};

// ---------------------------------------------------------------- hedges, walls and fences. All of them run along +x from 0 to L; gy(t): how
// the ground rises; broken(t): that stretch is knocked down (sim). A broken piece keeps its corners and only lies elsewhere, so a
// wall can be redrawn in its place
const verge = (b, t, z, y, w, side, k, c) => { b.stand('verge', t, y - 0.25, z, w, b.rnd(1.5, 2.4), side > 0 ? 0 : Math.PI, { lean: 0.32, kb: 0.62 * k, kt: k, up: 1.1, col: c, s: b.R() < 0.5 ? [1, 0, 0, 1] : null }); };
const GRASS = { human: [[1.5, 1.42, 1.1], [1.3, 1.36, 0.85], [1.55, 1.3, 0.8]], elf: [[1.2, 1.45, 1.05], [1.4, 1.4, 1.1]], dwarf: C('#d8c89c', '#b8b49c'), orc: [[1.95, 0.9, 0.42], [1.7, 0.86, 0.44], [2.2, 1.1, 0.5]] };

export function hedge(b, L, gy, broken, land, o = {}) {
  const K = LOOK[land], W = o.w || 2.5, H = o.h || 5.6, p1 = b.rnd(0, 6.28), p2 = b.rnd(0, 6.28), ph = t => 1 + 0.17 * Math.sin(t * 0.31 + p1) + 0.12 * Math.sin(t * 0.83 + p2), pw = t => 1 + 0.16 * Math.sin(t * 0.43 + p2) + 0.1 * Math.sin(t * 1.1 + p1), side = t => 0.5 * Math.sin(t * 0.19 + p1), orc = land === 'orc';
  // thin places: the hedge has gone gappy there, its bare stems show
  const gaps = []; for (let t = b.rnd(9, 16); t < L - 6; t += b.rnd(13, 27)) gaps.push([t, b.rnd(0.9, 1.7), b.rnd(0.34, 0.6)]);
  const thin = t => { let k = 1; for (const [g, w, d] of gaps) { const q = Math.abs(t - g) / w; if (q < 1.6) k = Math.min(k, 1 - d * Math.max(0, 1 - Math.max(0, q - 0.5) / 1.1)); } return k; }, end = t => Math.min(1, 0.72 + 0.28 * Math.min(t, L - t) / 2.2);
  const hh = t => H * ph(t) * thin(t) * end(t), ww = t => W * pw(t) * (0.55 + 0.45 * thin(t)) * end(t);
  // the dark heart of it
  const n = Math.max(2, Math.round(L / 2.6)), ring = [[-0.86, 0.02, 0.2], [-0.92, 0.42, 0.3], [-0.55, 0.8, 0.4], [0.55, 0.8, 0.4], [0.92, 0.42, 0.3], [0.86, 0.02, 0.2]], uv = UV.hedge0, rows = [], fold = t => 0.3 + 0.4 * Math.abs((t % 2) - 1);
  for (let i = 0; i <= n; i++) { const t = L * i / n, g = gy(t), br = broken(clamp(t, 0.5, L - 0.5)), h = br ? 0.5 : hh(t), w = br ? 1.2 : ww(t); rows.push(ring.map(([x, y, k]) => b.vert(t, lerp(gy(t, side(t) + x * w), g, Math.min(1, y * 1.3)) - 0.5 + y * h, side(t) + x * w * 0.88, 0, y > 0.5 ? 1 : 0.2, x, lerp(uv[0], uv[2], fold(t / 3.4)), lerp(uv[1], uv[3], fold((x + 1) * 0.9 + y)), orc ? [1.5, 0.8, 0.5] : [1.2, 1.2, 0.9], k * 1.5))); }
  const off = o.off || (() => false); // (rock stands there)
  for (let i = 0; i < n; i++) if (!off(L * (i + 0.5) / n)) for (let j = 0; j < 5; j++) b.quad(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
  // its leaves: sprays all over the lump, darker low down and inside, one kind of shrub after the other along it
  const N = Math.round(L * (o.thick || 5.2)), HB = orc ? [1.15, 1.1, 1] : [1.1, 1.05, 0.96], kinds = orc ? ['twigs', 'deadleaf', 'hedge1'] : land === 'elf' ? ['hedge2', 'hedge0', 'bush'] : ['hedge0', 'hedge0', 'hedge2', 'hedge1', 'bush'], mixes = []; for (let t = 0; t < L; t += b.rnd(7, 15)) mixes.push([t, b.pick(kinds), b.pick(K.leaf)]);
  for (let i = 0; i < N; i++) {
    const t = clamp((i + b.R()) / N * L, 0.3, L - 0.3); if (off(t)) continue;
    const br = broken(t), u = b.R(), a = u < 0.4 ? b.rnd(-0.12, 0.75) : u < 0.8 ? Math.PI - b.rnd(-0.12, 0.75) : b.rnd(0.7, 2.45), c = Math.cos(a), s = Math.sin(a), h = hh(t), w = ww(t), y = h * (0.42 + 0.52 * Math.max(-0.75, s)), z = side(t) + c * w * (s > 0.3 ? 0.86 : 1), g = lerp(gy(t, z), gy(t, side(t)), clamp(y / h * 1.2, 0, 1));
    let kind = mixes[0]; for (const q of mixes) if (q[0] <= t) kind = q; const f = y / Math.max(1, h), k = (0.4 + 0.66 * clamp(f, 0, 1)) * b.rnd(0.82, 1.14), nm = b.R() < 0.72 ? kind[1] : orc ? 'twigs' : 'hedge0', sz = b.rnd(2.9, 4.4) * (o.leaf || 1), n0 = [b.rnd(-0.35, 0.35), Math.max(-0.1, s) + 0.28, c * 1.05], r = b.rnd(0, 6.28), lie = b.rnd(0.25, 0.75), cl = mix3(kind[2], K.leaf[(i * 7) % 4], 0.35).map((q, j) => q * HB[j]);
    if (br) { const q = r / 6.28, m = lie * 2, zz = (z - side(t)) * (0.1 + 2 * q); b.push().at(t, gy(t, side(t) + zz), side(t)).sway(); b.spray(nm, 0, lie * 0.7, zz, [(m - 1) * 0.6, 1, c * 0.4 * (1 - q)], sz * (0.45 + 0.35 * m), r * 5, [cl[0] * (1 - 0.3 * m), cl[1] * (0.76 - 0.26 * m), cl[2] * 0.45], 0.45 + 0.4 * q, 0.1); } else { b.push().at(t, g, side(t)).sway(); b.spray(nm, 0, y, z - side(t), n0, sz, r, cl, k, 0.2); } b.pop(); // (blown apart it lies strewn about)
  }
  // shoots that stand out over it, its bare stems, the grass at its foot
  for (let i = 0, m = Math.round(L / 3.2); i < m; i++) { const t = (i + b.R()) / m * L; if (off(t)) continue; const br = broken(clamp(t, 0.5, L - 0.5)), h = hh(t), nm = orc ? 'twigs' : b.pick(['hedge0', 'bush', 'hedge1']), w = b.rnd(2.2, 3.4), z = side(t) + b.rnd(-0.9, 0.9), yw = b.rnd(0, 3.14), tall = b.rnd(2.4, 3.8), cl = b.pick(K.leaf).map((q, j) => q * HB[j]); b.push().at(t, gy(t), z).sway(); if (br) b.stand(nm, 0, -9, 0, 0, 0, 0); else b.stand(nm, 0, h * 0.72, 0, w, tall, yw, { kb: 0.7, kt: 1.1, up: 1, s: [0.12, 0, 0.88, 0.62], col: cl }); b.pop(); }
  for (const [t] of gaps) if (!off(t)) for (const q of [-1, 1]) { const br = broken(t); b.stand('twigs', t + q * 0.7, gy(t) - 0.3, side(t) + q * 0.5, 4.2, br ? 0.8 : 4.6, b.rnd(0, 3.14), { kb: 0.7, kt: 0.95, up: 0.7 }); }
  for (let i = 0, m = Math.round(L / 3); i < m; i++) for (const q of [-1, 1]) { const t = (i + b.R()) / m * L; if (off(t)) continue; const z = side(t) + q * (ww(t) * 0.74 + b.rnd(-0.1, 0.25)); verge(b, t, z, gy(t, z), b.rnd(4.4, 6), q, broken(clamp(t, 0.5, L - 0.5)) ? 0.5 : 1.12, b.pick(GRASS[land])); }
  for (let i = 0, m = Math.round(L / 1.25); i < m; i++) { const t = clamp((i + b.R()) / m * L, 0.4, L - 0.4); if (off(t)) continue; const br = broken(t), q = b.R() < 0.5 ? -1 : 1, z0 = b.rnd(0, 0.9), h0 = b.rnd(1.5, 3), z = side(t) + q * (ww(t) * 0.8 + z0) * (br ? 0.2 + z0 * 1.7 : 1), h = br ? h0 * 0.45 : h0, yw = b.rnd(0, 3.14), c = b.R() < 0.72 ? 'grass0' : orc ? 'twigs' : 'weeds', cl = mul(b.pick(GRASS[land]), br ? 0.55 : 1); b.push().at(t, gy(t, z) - 0.2, z).sway(); for (let j = 0; j < 2; j++) b.stand(c, 0, 0, 0, h * 1.25, h, yw + j * 1.571, { kb: 0.62, kt: 1.1, up: 1.15, col: cl }); b.pop(); } // (ragged grass and weeds that lean out from under it; trampled where it is broken)
}

// dry stone: courses of fitted stones with their joints broken, coping stones set on edge, a slumped place with its stones in the grass
export function stoneWall(b, L, gy, broken, land, o = {}) {
  const K = LOOK[land], H = o.h || 4.5, D = o.d || 3.3, cells = ['stone0', 'stone1', 'stone2'], dwarf = land === 'dwarf', orc = land === 'orc', elf = land === 'elf', slump = L > 22 && !elf ? [b.rnd(L * 0.25, L * 0.75), b.rnd(2.6, 3.8)] : null, courses = dwarf ? 2 : elf ? 2 : 3, rh = H / courses;
  const low = t => slump ? Math.max(0, 1 - Math.abs(t - slump[0]) / slump[1]) : 0, sc = (y) => { const c = b.pick(K.stone), m = b.R(); return m < 0.16 ? mix3(c, K.moss, 0.42) : mul(c, b.rnd(0.86, 1.08)); };
  const lay = (t, y, l, h, d, br, k, x) => { // one stone at t, y up; knocked down: rolled off to one side, half sunk
    const c = sc(y), g = gy(t); let k1 = 1, k2 = 1; b.push(); if (br) { const tt = t + b.rnd(-1.5, 1.5), dy = b.rnd(-0.3, 0.2), zz = b.rnd(-1, 1) * (D * 0.6 + y * 0.8), q = Math.abs(zz * 3.7 + dy * 11.3) % 1; k1 = 0.42 + 0.72 * q * q + 0.2 * q; k2 = 0.5 + 0.5 * q; b.at(tt, gy(tt, zz) - 0.35 + dy, zz).rot(b.rnd(-0.5, 0.5), b.rnd(0, 3.1), b.rnd(-0.4, 0.4)); } else { b.at(t, g + y, b.rnd(-0.14, 0.14)).rot(0, b.rnd(-0.05, 0.05), 0); b.R(); b.R(); b.R(); b.R(); }
    b.box(l * k1, h * k2, d * k1, 0, 0, 0, { cell: b.pick(cells), whole: true, col: c, round: 0.3, jit: orc ? 0.34 : 0.13, tw: 0.95, td: 0.95, lo: br ? 0.62 : 0.5 + 0.34 * k, hi: 0.78 + 0.24 * k, ...x, ...(br ? { jit: 0.1 + 0.28 * k1, tw: 0.76, td: 0.68, round: 0.14 } : null) }); b.pop(); // (knocked down it is broken too: from a fist to half a block)
  };
  const off = o.off || (() => false); // (rock stands there)
  for (let r = 0; r < courses; r++) for (let t = r % 2 ? -b.rnd(0.3, 1) : 0; t < L - 0.4;) {
    const l = Math.min(b.rnd(dwarf ? 3.2 : 1.7, dwarf ? 5 : elf ? 4.4 : 3.5), L - t + 0.3), m = clamp(t + l / 2, 0.4, L - 0.4), y = r * rh - 0.35, fell = low(m) * courses > courses - r + 0.2; if (!off(m)) lay(m, y, l - 0.08, rh + 0.1, lerp(D, D * 0.76, r / Math.max(1, courses - 1)) * b.rnd(0.94, 1.05), broken(m) || fell, r / courses); t += l;
  }
  if (elf || dwarf) for (let t = 0; t < L - 0.3;) { const l = Math.min(b.rnd(4, 6), L - t), m = t + l / 2; if (!off(m)) lay(m, H - 0.35, l - 0.12, elf ? 0.9 : 1.3, D * (elf ? 1.02 : 1.08), broken(m), 1, { jit: 0.06, round: 0.5, td: elf ? 0.6 : 0.9 }); t += l; }
  else for (let t = 0.3; t < L - 0.2;) { const l = b.rnd(0.8, 1.35), m = t + l / 2, h = b.rnd(1.2, 1.9), dn = low(m) > 0.1; if (!off(m)) lay(m, H - 0.45, l, h, D * 0.72, broken(m) || dn, 1, { round: 0.45, jit: orc ? 0.4 : 0.16, td: 0.7 }); t += l + 0.05; }
  if (elf) for (const t of [0, L]) if (!off(t)) { const br = broken(clamp(t, 0.5, L - 0.5)), g = gy(t); b.push().at(t, g - 0.4, 0); b.box(2.6, br ? 1.6 : 7, 2.6, 0, 0, 0, { cell: 'stone2', whole: true, col: K.stone[2], round: 0.25, tw: 0.82, td: 0.82, lo: 0.55 }); b.lathe([[1.7, br ? 1.4 : 6.8, 0.8], [1.8, br ? 1.8 : 7.3, 1], [0.9, br ? 2.2 : 8.2, 1], [0.02, br ? 2.5 : 9.4, 1]], 8, { cell: 'plaster', col: K.stone[2] }); b.pop(); }
  // ivy and moss over it here and there, grass at its foot
  if (!orc) for (let i = 0, m = Math.round(L / (elf ? 5 : 11)); i < m; i++) { const t = (i + b.R()) / m * L; if (off(t)) continue; const br = broken(clamp(t, 0.5, L - 0.5)), q = b.R() < 0.5 ? -1 : 1, g = gy(t), w = b.rnd(3, 5), h = b.rnd(3, 4.6), y = H + 0.5; if (br) { b.card('ivy', [t, -9, 0], [t, -9, 0], [t, -9, 0], [t, -9, 0]); b.card('ivy', [t, -9, 0], [t, -9, 0], [t, -9, 0], [t, -9, 0]); } else { b.card('ivy', [t - w / 2, g + y - h, q * (D * 0.52 + 0.35)], [t + w / 2, g + y - h, q * (D * 0.52 + 0.35)], [t + w / 2, g + y, q * (D * 0.42 + 0.15)], [t - w / 2, g + y, q * (D * 0.42 + 0.15)], { na: [0, 0.4, q], nt: [0, 0.8, q * 0.7], kb: 0.72, kt: 1, col: K.leaf[i % 4] }); b.card('ivy', [t - w / 2, g + y, q * D * 0.45], [t + w / 2, g + y, q * D * 0.45], [t + w / 2, g + y + 0.12, -q * D * 0.4], [t - w / 2, g + y + 0.12, -q * D * 0.4], { na: [0, 1, 0], kb: 1, kt: 0.9, col: K.leaf[i % 4], s: [0, 0.45, 1, 0] }); } }
  for (let i = 0, m = Math.round(L / 3.6); i < m; i++) for (const q of [-1, 1]) { const t = (i + b.R()) / m * L; if (off(t)) continue; const z = q * (D * 0.5 + b.rnd(0.1, 0.7)); verge(b, t, z, gy(t, z), b.rnd(4, 5.8), q, 0.95, b.pick(GRASS[land])); }
}

// split rails between posts that stand in the ground; in the other lands: silver rails that hang in a bow, squared beams, sharpened stakes
export function fence(b, L, gy, broken, land, { off = () => false } = {}) { // (off: rock stands there)
  const K = LOOK[land], wood = () => mul(b.pick(K.wood), b.rnd(0.85, 1.08)), n = Math.max(2, Math.round(L / (land === 'orc' ? 1.5 : land === 'elf' ? 7 : 5.6)));
  const down = land === 'human' && L > 24 ? 1 + ((b.R() * (n - 2)) | 0) : -1; // (one rail of it has come loose)
  for (let i = 0; i <= n; i++) {
    const t = L * i / n; if (off(t)) continue;
    const g = gy(t), br = broken(clamp(t, 0.5, L - 0.5)), c = wood();
    if (land === 'orc') { const h = b.rnd(5.2, 8.2), a = b.rnd(-0.12, 0.12), l = b.rnd(-0.05, 0.22), q = b.rnd(-0.6, 0.6); b.push().at(t, g - 0.8, b.rnd(-0.3, 0.3)).rot(br ? 1.35 : l, br ? q : 0, a); b.log([0, 0, 0], [0, h, 0], 0.62, 0.5, 5, { col: c, ka: 0.5, caps: false }); b.log([0, h, 0], [0, h + 1.6, 0], 0.5, 0.03, 5, { col: mul(b.pick(K.wood), 1.5), caps: false }); b.pop(); }
    else if (land === 'elf') { const l = b.rnd(-0.03, 0.03); b.push().at(t, g - 0.6, 0).rot(br ? 1.3 : l, 0, b.rnd(-0.03, 0.03)); b.log([0, 0, 0], [0, 5.8, 0], 0.62, 0.42, 7, { col: c, ka: 0.55, caps: false }); b.lathe([[0.45, 5.7, 0.8], [0.8, 6.3, 1], [0.5, 7.2, 1], [0.02, 8.1, 1.05]], 7, { cell: 'plaster', col: [0.62, 0.47, 0.16] }); b.pop(); }
    else { const h = land === 'dwarf' ? 6 : b.rnd(5.7, 6.6), w = land === 'dwarf' ? 1.5 : b.rnd(0.9, 1.15); b.push().at(t, g - 1, 0).rot(br ? b.rnd(1, 1.4) : b.rnd(-0.07, 0.07), b.rnd(-0.3, 0.3), b.rnd(-0.06, 0.06)); b.box(w, h, w, 0, 0, 0, { cell: 'bark', end: null, grain: 'y', col: c, jit: 0.08, lo: 0.42, hi: 1, tw: 0.86, td: 0.86, round: 0.2 }); if (land === 'dwarf') b.box(1.9, 0.6, 1.9, 0, h, 0, { cell: 'iron', col: [0.2, 0.2, 0.22], round: 0.3 }); b.pop(); }
    if (i === n || off(L * (i + 1) / n)) continue;
    const t2 = L * (i + 1) / n, g2 = gy(t2), tm = (t + t2) / 2, bm = broken(clamp(tm, 0.5, L - 0.5)) || br;
    if (land === 'orc') { if (i % 4 === 0) { const e = Math.min(L, t + L / n * 4), ge = gy(e); for (const y of [2.2, 4.6]) { const q0 = b.rnd(-0.4, 0.4), q1 = b.rnd(-0.4, 0.4); b.log([t - 0.6, bm ? g + 0.2 : g + y + q0, 0.7], [e + 0.6, bm ? ge + 0.1 : ge + y + q1, 0.7], 0.34, 0.3, 4, { col: wood(), caps: false }); } } continue; }
    if (land === 'elf') { for (const y of [2.6, 4.6]) { const y0 = bm ? 0.2 : y, ym = bm ? 0.1 : y - 0.75; b.log([t, g + y0, 0], [tm, (g + g2) / 2 + ym, 0], 0.26, 0.24, 5, { col: wood(), caps: false }); b.log([tm, (g + g2) / 2 + ym, 0], [t2, g2 + y0, 0], 0.24, 0.26, 5, { col: wood(), caps: false }); } continue; }
    for (const [j, y] of (land === 'dwarf' ? [1.8, 4.2] : [1.3, 2.9, 4.5]).entries()) { // (the rails lap past the posts)
      const z = land === 'dwarf' ? 0 : (i % 2 ? 0.42 : -0.42) * (j % 2 ? -1 : 1), q = b.rnd(0.3, 0.8), fall = i === down && j === 2, r = [b.rnd(-1, 1), b.rnd(-1, 1), b.rnd(-1, 1), b.rnd(-1, 1)], a0 = bm ? [t + r[0], g + 0.15, r[1] * 2.6] : [t - q, g + y + r[0] * 0.2, z], a1 = bm ? [t2 + r[2], g2 + 0.2, r[3] * 2.6] : fall ? [t2 - 0.6, g2 + 0.3, 1.5] : [t2 + q, g2 + y + r[2] * 0.2, z];
      b.beam(a0, a1, land === 'dwarf' ? 0.9 : b.rnd(0.42, 0.55), land === 'dwarf' ? 1.1 : b.rnd(0.7, 0.95), { col: wood(), jit: 0.06, round: 0.2, roll: land === 'dwarf' ? 0 : b.rnd(-0.35, 0.35), lo: 0.6 });
    }
  }
  for (let i = 0, m = Math.round(L / 3); i < m; i++) { const t = (i + b.R()) / m * L; if (off(t)) continue; const q = b.R() < 0.5 ? -1 : 1, z = q * b.rnd(0.1, 0.9); b.stand(b.R() < 0.7 ? 'verge' : 'weeds', t, gy(t, z) - 0.2, z, b.rnd(3, 5.4), b.rnd(1.5, 2.9), b.rnd(-0.4, 0.4) + (q < 0 ? Math.PI : 0), { lean: 0.25, kb: 0.45, kt: 1, up: 1.1, col: b.pick(GRASS[land]) }); }
}

// a field gate: two stout posts and a five-barred gate that stands open, w wide; s: which way it swings
export function gate(b, w, land, s, gy) { // gy(x, z): the ground's rise from the middle of the gap; s: 1 it opens towards +z
  const K = LOOK[land], c = b.pick(K.wood), l = w / 2 - 0.4;
  for (const q of [-1, 1]) {
    const x = q * w / 2, a = b.rnd(1.05, 1.3), y0 = gy(x, 0), ex = x - q * Math.cos(a) * l, ez = s * Math.sin(a) * l, dy = (gy(ex, ez) - y0) / l;
    b.push().at(x, y0 - 1.2, 0).rot(b.rnd(-0.03, 0.03), 0, b.rnd(-0.03, 0.03)); b.box(1.55, 8.4, 1.55, 0, 0, 0, { cell: 'bark', grain: 'y', col: mul(c, 0.9), jit: 0.08, lo: 0.42, round: 0.2 }); b.box(1.8, 0.7, 1.8, 0, 8.4, 0, { cell: 'planks', col: c, tw: 0.4, td: 0.4, round: 0.4 }); b.pop();
    b.push().at(x, y0 + 0.5, 0).rot(0, Math.atan2(-ez, ex - x), 0).rot(0, 0, Math.atan(dy)).at(0.8, 0, 0); const m = l - 0.6;
    for (let i = 0; i < 5; i++) b.box(m, 0.56, 0.34, m / 2, 0.4 + i * 1.1, 0, { cell: 'planks', col: mul(c, b.rnd(0.9, 1.12)), jit: 0.04, under: true, lo: 0.8 });
    for (const e of [0.25, m - 0.25]) b.box(0.6, 5.6, 0.5, e, 0.1, 0, { cell: 'bark', grain: 'y', col: mul(c, 0.94), lo: 0.7 }); b.beam([0.4, 0.8, 0.28], [m * 0.94, 4.9, 0.28], 0.28, 0.5, { cell: 'planks', col: c }); b.pop();
  }
}

// ---------------------------------------------------------------- the things of a farm and a village (each drawn about its own foot)
const STRAW = [0.6, 0.55, 0.47], ROPE = [0.42, 0.31, 0.16], TAU = Math.PI * 2;
export function sheaf(b, h = 4.8) { // a bound sheaf of corn standing on its foot
  b.lathe([[0.95, -0.1, 0.5], [0.72, h * 0.22, 0.75], [0.5, h * 0.42, 0.82], [0.78, h * 0.62, 0.95], [0.95, h * 0.74, 0.8]], 7, { cell: 'thatch', wob: 0.1 }); b.lathe([[0.6, h * 0.37, 0.7], [0.68, h * 0.42, 1], [0.6, h * 0.47, 0.7]], 7, { cell: 'white', col: ROPE });
  for (let i = 0; i < 3; i++) b.stand(['wheat0', 'wheat1', 'wheat2'][i], 0, h * 0.58, 0, 2.7, h * 0.5, i * 1.05 + b.rnd(0, 0.4), { kb: 0.6, kt: 0.8, up: 1.1, col: [0.8, 0.74, 0.64], s: [0, 0, 1, 0.5], flare: 1.25 });
}
export function stook(b, n = 6) { // sheaves leaning on each other, two by two
  for (let i = 0; i < n; i++) { const s = i % 2 ? 1 : -1, x = ((i >> 1) - (n / 2 - 1) / 2) * 1.75; b.push().at(x + b.rnd(-0.15, 0.15), 0, s * 1.35).rot(-s * b.rnd(0.24, 0.32), b.rnd(0, 6), b.rnd(-0.08, 0.08)); sheaf(b, b.rnd(4.7, 5.3)); b.pop(); }
}
export function lyingSheaf(b) { b.push().at(0, 0.7, 0).rot(0, 0, Math.PI / 2 - 0.08).at(0, -2, 0); sheaf(b, 4.6); b.pop(); }
export function looseStraw(b, r = 2.4, n = 7) { for (let i = 0; i < n; i++) { const a = b.rnd(0, 6.28), d = Math.sqrt(b.R()) * r; b.spray('straw', Math.cos(a) * d, 0.25 + 0.3 * (1 - d / r), Math.sin(a) * d, [Math.cos(a) * 0.25, 1, Math.sin(a) * 0.25], b.rnd(1.8, 3), b.rnd(0, 6.28), STRAW, b.rnd(0.8, 1.02), 0.1, 0.85); } }
// a heap of hay: rings [radius, y, light] with lumps in it, damp and dark at its foot, bleached on top; layers of it hang over one another, its ends stick out. o.col, o.lean, o.shag: rows of hanging ends
const HAY = [0.29, 0.228, 0.12], ENDS = [0.6, 0.55, 0.47];
export function heap(b, prof, seg, o = {}) {
  const R = [b.rnd(0, 6), b.rnd(0, 6), b.rnd(0, 6)], h = prof[prof.length - 1][1], lump = (a, y) => 1 + (o.lump ?? 0.09) * (Math.sin(a * 2 + R[0] + y * 0.35) + 0.8 * Math.sin(a * 3 + R[1] - y * 0.6) + 0.5 * Math.sin(a * 5 + R[2] + y * 0.9)), c = o.col || HAY, lx = o.lean || 0, at = (a, r, y) => { const q = r * lump(a, y); return [Math.cos(a) * q + lx * y / h, y + 0.25 * Math.sin(a * 4 + R[1]) * (y > 0.5 ? 1 : 0), Math.sin(a) * q]; }, rows = []; let len = 0; const r0 = Math.max(...prof.map(p => p[0]));
  if (b.marks[b.marks.length - 1] !== b.count) b.marks.push(b.count);
  prof.forEach(([r, y, k], j) => { const p = prof[Math.max(0, j - 1)], q = prof[Math.min(prof.length - 1, j + 1)], tx = q[0] - p[0], ty = q[1] - p[1], tl = Math.hypot(tx, ty) || 1; if (j) len += Math.hypot(r - prof[j - 1][0], y - prof[j - 1][1]); const row = []; for (let i = 0; i <= seg; i++) { const a = i / seg * TAU + j * 0.13, P = at(a, r, y), up = clamp(y / h, 0, 1), damp = clamp(1 - up * 3.2, 0, 1), m = 0.86 + 0.2 * Math.sin(a * 3 + R[2] + j); row.push(b.vert(...P, Math.cos(a) * ty / tl, -tx / tl + 0.1, Math.sin(a) * ty / tl, ...b.lay('thatch', i / seg * r0 * 6.2 + R[0] * 9, -len + R[1] * 5), mix3(mul(c, m), [0.13, 0.108, 0.066], damp * 0.7), k, layFlag('thatch'))); } rows.push(row); });
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < seg; i++) b.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]);
  for (const [t, l, n] of o.shag || [[0.05, 1.5, 9], [0.36, 1.9, 9], [0.66, 1.7, 6]]) for (let i = 0; i < n; i++) { // its ends, row over row
    const y = h * (t + b.rnd(-0.05, 0.07)), a = (i + b.rnd(-0.3, 0.3)) / n * TAU; let j = 1; while (j < prof.length - 1 && prof[j][1] < y) j++; const A = prof[j - 1], B = prof[j], r = lerp(A[0], B[0], clamp((y - A[1]) / (B[1] - A[1] || 1), 0, 1)) * lump(a, y), w = r * TAU / n * 0.66 + 0.4, x = Math.cos(a), z = Math.sin(a), out = l * b.rnd(0.4, 0.75), dn = l * b.rnd(0.7, 1.15), ox = lx * y / h, su = b.rnd(0, 0.4), k = b.rnd(0.72, 1.05);
    b.card('straw', [ox + x * (r + out) + z * w, y - dn, z * (r + out) - x * w], [ox + x * (r + out) - z * w, y - dn, z * (r + out) + x * w], [ox + x * (r - 0.1) - z * w * 0.8, y + 0.5, z * (r - 0.1) + x * w * 0.8], [ox + x * (r - 0.1) + z * w * 0.8, y + 0.5, z * (r - 0.1) - x * w * 0.8], { na: [x, 0.25, z], nt: [x, 0.8, z], col: ENDS, kb: 0.82 * k, kt: k, s: [su, 0, su + 0.6, 1] });
  }
}
export function rick(b, r = 5, h = 10) { // hay for the winter: built round a pole, bellied, combed down so that rain runs off it, held by ropes with stones on their ends; one with half its hay taken; sheaves leaning together round a pole
  const kind = (b.R() * 4) | 0; b.push(); r *= b.rnd(0.86, 1); h *= b.rnd(0.9, 1.1);
  if (kind === 1) { // sheaves set up against each other, tied round with a rope
    const n = 9; for (let i = 0; i < n; i++) { const a = i / n * TAU + b.rnd(-0.12, 0.12), q = r * 0.62; b.push().at(Math.cos(a) * q, 0, Math.sin(a) * q).rot(0, -a, 0).rot(0, 0, b.rnd(0.3, 0.4)).sc(1.5, 1.25, 1.5); sheaf(b, b.rnd(4.7, 5.5)); b.pop(); } b.log([0, 0, 0], [0.3, h * 0.92, 0.1], 0.2, 0.14, 5, { col: LOOK.human.wood[1] }); looseStraw(b, r * 1.5, 9); b.pop(); return;
  }
  const taken = kind === 2, lean = b.rnd(-0.7, 0.7), P = taken ? [[r * 0.92, -0.4, 0.5], [r, h * 0.12, 0.72], [r * 0.95, h * 0.28, 0.95], [r * 0.72, h * 0.4, 1], [r * 0.4, h * 0.47, 1], [0.1, h * 0.52, 1]] : [[r * 0.9, -0.4, 0.45], [r * 1.02, h * 0.13, 0.7], [r * 1.02, h * 0.3, 0.86], [r * 0.86, h * 0.5, 0.95], [r * 0.6, h * 0.7, 1], [r * 0.3, h * 0.88, 1.02], [0.12, h, 1]];
  heap(b, P, 12, { lean, shag: taken ? [[0.1, 1.6, 10], [0.55, 1.6, 8]] : [[0.05, 1.7, 11], [0.27, 2, 11], [0.5, 2, 9], [0.74, 1.7, 6]], col: mul(HAY, [1, 1, 1.05, 0.84][kind]) });
  b.log([lean * 0.8, h * (taken ? 0.4 : 0.9), 0], [lean * 1.25, h * 1.2, 0.1], 0.24, 0.15, 5, { col: LOOK.human.wood[1] });
  if (!taken) for (const a of [0.5, 2.1, 3.6, 5.2]) { const c = Math.cos(a), s = Math.sin(a), pt = (q, y) => [c * r * q + lean * y / h, y, s * r * q]; b.log(pt(0.1, h * 1.02), pt(0.68, h * 0.7), 0.1, 0.1, 3, { cell: 'white', col: mul(ROPE, 0.6), caps: false }); b.log(pt(0.68, h * 0.7), pt(1.13, h * 0.36), 0.1, 0.1, 3, { cell: 'white', col: mul(ROPE, 0.6), caps: false }); b.push().at(...pt(1.16, h * 0.28)); b.box(0.95, 0.9, 0.8, 0, 0, 0, { cell: 'stone1', whole: true, col: LOOK.human.stone[3], jit: 0.12, round: 0.4 }); b.pop(); }
  looseStraw(b, r * 1.55, taken ? 16 : 9); if (kind !== 3) { b.push().at(r * 1.1 + 1.6, 0, taken ? -r * 0.4 : 1).rot(0, 0, 0.3); ladder(b, h * 0.62); b.pop(); } b.pop();
}
export function ladder(b, h = 9, c = LOOK.human.wood[0]) { for (const z of [-0.85, 0.85]) b.log([0, -0.2, z], [0, h, z * 0.86], 0.2, 0.16, 5, { col: c }); for (let y = 0.9; y < h - 0.4; y += 1.25) b.log([0, y, -0.85], [0, y, 0.85], 0.13, 0.13, 4, { col: c, caps: false }); }
export function scarecrow(b, coat = [0.36, 0.13, 0.34]) { // two poles, an old plum coat full of straw over a pale shirt, a sack for a head, a wide hat
  const w = LOOK.human.wood, shirt = [0.7, 0.66, 0.56], sash = [0.74, 0.46, 0.08]; b.log([0, -1, 0], [0.15, 11.4, 0], 0.34, 0.26, 6, { col: w[2] }); b.log([-5, 8.3, 0.1], [5, 8.8, -0.1], 0.22, 0.2, 5, { col: w[2] });
  b.push().sc(1.12, 1, 0.8); b.lathe([[2.35, 3.2, 0.62], [1.95, 4.6, 0.84], [1.36, 6.5, 0.92], [1.6, 8.1, 1], [1.36, 9, 1.02], [0.42, 9.6, 0.9]], 11, { cell: 'quilt', col: coat, wob: 0.09, turns: 2 }); b.lathe([[1.46, 6.2, 0.7], [1.58, 6.6, 1], [1.44, 7, 0.75]], 11, { cell: 'white', col: sash }); b.pop();
  b.card('cloth', [-0.62, 6.9, 1.36], [0.62, 6.9, 1.36], [0.8, 9.2, 1.18], [-0.8, 9.2, 1.18], { na: [0, 0.35, 1], col: shirt }); b.card('cloth', [0.62, 6.9, -1.36], [-0.62, 6.9, -1.36], [-0.8, 9.2, -1.18], [0.8, 9.2, -1.18], { na: [0, 0.35, -1], col: shirt }); for (const s of [-1, 1]) b.box(0.5, 1.1, 0.12, s * 1, 4.7, 1.62, { cell: 'cloth', col: s > 0 ? sash : [0.24, 0.4, 0.22], jit: 0.05 });
  for (const s of [-1, 1]) { const h = b.rnd(7.6, 8.1); b.log([s * 0.8, 8.9, 0], [s * 2.9, h + 0.75, 0], 0.66, 0.92, 8, { cell: 'cloth', col: mul(coat, 1.12), kb: 0.95, caps: false }); b.log([s * 2.7, h + 0.72, 0], [s * 4.5, h + 0.2, 0], 0.6, 0.74, 8, { cell: 'cloth', col: shirt, caps: false }); for (let i = 0; i < 3; i++) b.stand('straw', s * 4.6, h - 2, 0, 2, 2.9, i * 1.05 + 0.3, { s: [0, 1, 0.6, 0], kb: 0.95, kt: 0.85 }); }
  for (let i = 0; i < 4; i++) b.stand('straw', 0, 1.7, 0, 4.2, 2.3, i * 0.8, { s: [0, 1, 1, 0], kb: 0.95, kt: 0.7 });
  b.push().at(0, 9.4, 0).cloth(0, 0, 0); b.card('cloth', [0.3, -0.5, 0.9], [2.6, -1.3, 1.4], [2.7, -0.4, 1.3], [0.3, 0.2, 0.9], { na: [0, 0.6, 1], col: sash }); b.pop();
  b.lathe([[0.5, 9.4, 0.6], [1.12, 10.1, 0.94], [1.14, 11, 1], [0.5, 11.8, 1]], 9, { cell: 'cloth', col: [0.68, 0.55, 0.36] }); b.push().at(0.1, 11.1, 0).rot(0.1, 0, -0.13); b.lathe([[3.1, -0.3, 0.72], [2.7, 0.05, 1], [1.2, 0.42, 1], [1, 1.75, 1.02], [0.02, 2.3, 1]], 12, { cell: 'thatch', wob: 0.07, col: [1, 0.95, 0.86] }); b.lathe([[1.24, 0.38, 0.8], [1.2, 0.95, 1]], 12, { cell: 'white', col: coat }); b.pop();
}
export function woodpile(b, l = 9, h = 4.6, land = 'human') { // split logs stacked between two stakes, their cut ends to the front (+z)
  const K = LOOK[land], r = 0.62; for (const x of [-l / 2 - 0.3, l / 2 + 0.3]) b.log([x, -0.6, 0], [x * 1.02, h + 0.9, 0], 0.24, 0.2, 5, { col: K.wood[1] });
  for (let j = 0, y = r * 0.8; y < h; j++, y += r * 1.72) for (let x = -l / 2 + r + (j % 2 ? r : 0); x < l / 2 - r * 0.4; x += r * 2.02) { if (y > h - 1.4 && b.R() < 0.3) continue; const q = b.rnd(-0.28, 0.28), rr = r * b.rnd(0.82, 1.08); b.log([x, y + b.rnd(-0.05, 0.05), -1.7 + q], [x, y, 1.7 + q], rr, rr, 6, { col: mul(b.pick(K.wood), 0.86), capCol: mul(K.wood[2], b.rnd(0.86, 1.1)), ka: 0.8, kb: 0.62 + 0.38 * y / h }); }
  for (let i = 0; i < 3; i++) b.box(l * 0.36, 0.3, 4.4, -l / 2 + l * (0.17 + i * 0.33), h + 0.35 + (i % 2) * 0.16, 0, { cell: 'planks', col: b.pick(K.wood), jit: 0.1, under: true });
}
export function block(b) { b.log([0, -0.3, 0], [0, 2.1, 0], 1.5, 1.35, 9, { ka: 0.5 }); b.log([0.3, 2.1, 0.2], [-1.9, 4.6, 0.5], 0.16, 0.14, 5, { col: LOOK.human.wood[2] }); b.box(1.3, 0.8, 0.2, 0.5, 1.8, 0.2, { cell: 'iron', col: [0.36, 0.38, 0.4], round: 0.1 }); for (let i = 0; i < 5; i++) { const a = b.rnd(0, 6.28), d = b.rnd(2, 3.8); b.push().at(Math.cos(a) * d, 0.35, Math.sin(a) * d).rot(0, b.rnd(0, 3), 0); b.log([-1.4, 0, 0], [1.4, 0.05, 0], 0.5, 0.5, 4, { ka: 0.8 }); b.pop(); } }
export function washing(b, l = 15, cols = null) { // a line between two poles, linen on it that blows in the wind (no blue, no red: those are the sides' colours)
  const C1 = cols || [[0.66, 0.62, 0.54], [0.62, 0.55, 0.38], [0.36, 0.44, 0.28], [0.7, 0.67, 0.6], [0.5, 0.36, 0.2]], y0 = 8.6, sag = x => y0 - 0.9 * (1 - Math.pow(x / (l / 2), 2));
  for (const s of [-1, 1]) { b.log([s * l / 2 * 1.02, -1, 0], [s * l / 2, y0 + 0.5, 0], 0.32, 0.26, 6, { col: LOOK.human.wood[1], ka: 0.5 }); b.log([s * l / 2, 5.2, 0], [s * (l / 2 + 1.9), -0.3, 0.2], 0.16, 0.16, 4, { col: LOOK.human.wood[1] }); }
  const n = 8; for (let i = 0; i < n; i++) { const a = -l / 2 + l * i / n, c = a + l / n; b.beam([a, sag(a), 0], [c, sag(c), 0], 0.11, 0.11, { cell: 'white', col: [0.42, 0.36, 0.26], end: null }); }
  for (let x = -l / 2 + 1.1, i = 0; x < l / 2 - 1.5; i++) { const w = b.rnd(1.8, 3.4), h = b.rnd(2.8, 4.9), e = Math.min(x + w, l / 2 - 0.6), y = sag((x + e) / 2) + 0.05, cl = C1[i % C1.length], cell = i % 3 === 1 ? 'quilt' : 'cloth', U = UV[cell]; b.push().at(x, y, 0).cloth(0, 0, 0); const rows = []; for (let j = 0; j < 4; j++) { const t = j / 3; rows.push([b.vert(0, -h * t, 0, 0.1, 0.35, 1, U[0], lerp(U[1], U[3], t), cl, 1 - 0.18 * t), b.vert(e - x, -h * t, 0, -0.1, 0.35, 1, U[2], lerp(U[1], U[3], t), cl, 1 - 0.18 * t)]); } for (let j = 0; j < 3; j++) b.quad(rows[j][0], rows[j][1], rows[j + 1][1], rows[j + 1][0]); b.pop(); x = e + b.rnd(0.5, 1.2); }
}
export function bench(b, land = 'human') { const c = LOOK[land].wood[0], st = land === 'elf' || land === 'dwarf'; for (const x of [-2.4, 2.4]) b.box(0.9, 1.9, 1.7, x, -0.2, 0, { cell: st ? 'stone1' : 'bark', whole: st, grain: 'y', col: st ? LOOK[land].stone[1] : c, lo: 0.45 }); b.box(6.6, 0.55, 2.1, 0, 1.7, 0, { cell: 'planks', col: c, jit: 0.06, under: true }); }
export function lantern(b, land = 'human', h = 9.5) { // a lamp on a bracket
  const K = LOOK[land], iron = [0.1, 0.095, 0.09]; b.box(0.95, h, 0.95, 0, -0.8, 0, { cell: 'bark', grain: 'y', col: K.wood[1], lo: 0.4, tw: 0.8, td: 0.8, round: 0.2 }); b.box(1.7, 0.9, 1.7, 0, -0.4, 0, { cell: 'stone1', whole: true, col: K.stone[1], tw: 0.8, td: 0.8, lo: 0.5 });
  b.beam([0, h - 1.5, 0], [2.3, h - 1.2, 0], 0.4, 0.4, { col: K.wood[1] }); b.beam([0.2, h - 3, 0], [1.6, h - 1.3, 0], 0.3, 0.3, { col: K.wood[1] }); b.push().at(2, h - 3.6, 0); lamp(b, iron); b.pop();
}
export function lamp(b, iron = [0.1, 0.095, 0.09]) { b.box(0.95, 1.45, 0.95, 0, 0, 0, { cell: 'glass', whole: true, col: [0.64, 0.58, 0.48], f: GLOW, round: 0.2 }); b.box(1.25, 0.24, 1.25, 0, -0.2, 0, { cell: 'iron', col: iron }); b.box(1.5, 0.7, 1.5, 0, 1.4, 0, { cell: 'iron', col: iron, tw: 0.2, td: 0.2 }); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(0.16, 1.5, 0.16, x * 0.5, 0, z * 0.5, { cell: 'iron', col: iron, open: 't' }); b.log([0, 2, 0], [0, 2.4, 0], 0.07, 0.07, 4, { cell: 'iron', col: iron, caps: false }); }
export function barrel(b, r = 1.35, h = 3.9, water = false, c = LOOK.human.wood[1]) { b.lathe([[r * 0.86, 0, 0.45], [r * 1.02, h * 0.3, 0.8], [r * 1.05, h * 0.55, 0.92], [r * 0.88, h, 1], [r * 0.76, h, 0.9], [r * 0.74, h * 0.9, 0.5]], 10, { cell: 'rind', col: mul([0.36, 0.23, 0.13], 1), turns: 2 }); for (const y of [0.18, 0.78]) b.lathe([[r * (y < 0.5 ? 0.98 : 0.99), h * y, 0.8], [r * (y < 0.5 ? 1.05 : 1.03), h * y + 0.05, 1], [r * (y < 0.5 ? 1.06 : 1.01), h * y + 0.42, 1]], 10, { cell: 'iron', col: [0.16, 0.16, 0.17] }); const V1 = UV.white, m = water ? [0.05, 0.09, 0.11] : [0.3, 0.2, 0.12], ctr = b.vert(0, h * 0.9, 0, 0, 1, 0, V1[0], V1[1], m), row = []; for (let i = 0; i <= 10; i++) { const a = i / 10 * 6.283; row.push(b.vert(Math.cos(a) * r * 0.76, h * 0.9, Math.sin(a) * r * 0.76, 0, 1, 0, V1[2], V1[3], m, 0.8)); } for (let i = 0; i < 10; i++) b.tri(ctr, row[i], row[i + 1]); }
export function dungheap(b) { // the midden: a lumpy heap in a pen of old boards, straw all through it, the fork left standing in it
  const w = LOOK.human.wood, M = [[0.2, -0.4, 3, 2.9], [2, 1, 2.1, 1.9], [-1.9, 0.8, 2.3, 2.2]], hi = (x, z) => Math.max(0, ...M.map(([a, c, r, h]) => h * (1 - ((x - a) ** 2 + (z - c) ** 2) / (r * r * 1.15))));
  for (const [x, z, r, h] of M) { b.push().at(x, 0, z); b.lathe([[r * 1.15, -0.3, 0.45], [r * 0.98, h * 0.32, 0.7], [r * 0.7, h * 0.7, 0.92], [r * 0.32, h * 0.95, 1], [0.02, h, 1]], 10, { cell: 'thatch', col: [0.4, 0.27, 0.16], wob: 0.17, turns: 2 }); b.pop(); }
  for (let i = 0; i < 26; i++) { const a = b.rnd(0, 6.283), d = 3.7 * Math.sqrt(b.R()), x = Math.cos(a) * d, z = Math.sin(a) * d * 0.8 + 0.2, y = hi(x, z); b.spray('straw', x, y + 0.12, z, [x * 0.22, 1, z * 0.25], b.rnd(1.7, 2.9), b.rnd(0, 6.283), b.pick([[0.62, 0.47, 0.3], [0.8, 0.66, 0.42], W1]), b.rnd(0.72, 1), 0.12, 0.85); }
  for (const x of [-4.3, 0, 4.3]) b.log([x, -0.8, -3.2], [x + b.rnd(-0.12, 0.12), 3.3, -3.3], 0.26, 0.2, 5, { col: w[1], ka: 0.5 }); for (const x of [-4.3, 4.3]) b.log([x, -0.8, 1.9], [x * 1.02, b.rnd(2.2, 2.8), 2], 0.24, 0.2, 5, { col: w[1], ka: 0.5 });
  for (let j = 0; j < 3; j++) { const y = -0.1 + j * 0.98; b.box(9, 0.86, 0.26, 0, y, -2.95 + b.rnd(-0.06, 0.06), { cell: 'planks', col: mul(b.pick(w), 0.9), jit: 0.07, under: true, lo: j ? 0.75 : 0.5 }); if (j < 2) for (const x of [-4.02, 4.02]) b.box(0.26, 0.86, 5, x, y, -0.55, { cell: 'planks', col: mul(b.pick(w), 0.9), jit: 0.07, under: true, lo: j ? 0.75 : 0.5 }); }
  b.log([1.1, 1.7, 0.7], [2.5, 7.4, 1.7], 0.15, 0.13, 5, { col: w[2] }); b.beam([2.15, 7.3, 1.6], [2.85, 7.3, 1.8], 0.22, 0.22, { col: w[2] }); for (const o of [-0.4, 0, 0.4]) b.log([1.1, 1.75, 0.7 + o * 0.3], [0.8 + o * 0.25, 0.9, 0.5 + o], 0.08, 0.05, 4, { cell: 'iron', col: [0.2, 0.2, 0.2], caps: false });
}
export function plough(b) { const w = LOOK.human.wood; b.beam([-3.6, 2.6, 0], [4.6, 1.5, 0], 0.5, 0.6, { col: w[0] }); for (const s of [-1, 1]) b.log([-2, 1.4, s * 0.3], [-5.6, 4.6, s * 1.3], 0.2, 0.16, 5, { col: w[1] }); b.hexa([[-1.4, -0.4, -0.2], [1.8, -0.5, 0.1], [1.2, -0.3, 1], [-1.4, -0.2, 0.9], [-1.2, 1.9, -0.1], [0.6, 1.8, 0], [0.4, 1.9, 0.7], [-1.2, 2, 0.6]], { cell: 'iron', col: [0.3, 0.29, 0.28], round: 0.3 }); b.push().at(4.4, 1.35, 0).rot(Math.PI / 2, 0, 0); wheel(b, 1.4); b.pop(); }
export function wheel(b, r = 2.4, c = LOOK.human.wood[1]) { // a cartwheel lying in the frame's x-z plane
  const n = 12; for (let i = 0; i < n; i++) { const a = i / n * 6.283, d = (i + 1) / n * 6.283; b.hexa([[Math.cos(a) * r * 0.82, -0.3, Math.sin(a) * r * 0.82], [Math.cos(a) * r, -0.3, Math.sin(a) * r], [Math.cos(d) * r, -0.3, Math.sin(d) * r], [Math.cos(d) * r * 0.82, -0.3, Math.sin(d) * r * 0.82], [Math.cos(a) * r * 0.82, 0.3, Math.sin(a) * r * 0.82], [Math.cos(a) * r, 0.3, Math.sin(a) * r], [Math.cos(d) * r, 0.3, Math.sin(d) * r], [Math.cos(d) * r * 0.82, 0.3, Math.sin(d) * r * 0.82]], { cell: 'bark', col: c, open: 'ns', under: true, lo: 0.8 }); }
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; b.beam([-Math.cos(a) * r * 0.84, 0, -Math.sin(a) * r * 0.84], [Math.cos(a) * r * 0.84, 0, Math.sin(a) * r * 0.84], 0.3, 0.26, { col: c, end: null }); } b.log([0, -0.55, 0], [0, 0.55, 0], r * 0.2, r * 0.2, 7, { col: mul(c, 0.8) });
}
export function hen(b, c = [0.62, 0.55, 0.44]) { // a hen, pecking or looking up
  const up = b.R() < 0.5; b.push().at(0, 0.85, 0).sc(1.35, 1, 1); b.lathe([[0.1, -0.5, 0.5], [0.52, -0.24, 0.7], [0.6, 0.08, 0.95], [0.4, 0.42, 1.05], [0.05, 0.52, 1.05]], 8, { cell: 'white', col: c }); b.pop(); b.hexa([[-1.35, 1.1, -0.1], [-0.5, 0.7, -0.24], [-0.5, 0.7, 0.24], [-1.35, 1.1, 0.1], [-1.5, 1.95, -0.05], [-0.7, 1.25, -0.2], [-0.7, 1.25, 0.2], [-1.5, 1.95, 0.05]], { cell: 'white', col: mul(c, 0.62), round: 0.3 });
  const hx = up ? 0.95 : 1.25, hy = up ? 1.95 : 0.5; b.log([0.45, 1, 0], [hx, hy, 0], 0.34, 0.2, 6, { cell: 'white', col: c, caps: false }); b.box(0.42, 0.42, 0.34, hx + 0.04, hy - 0.16, 0, { cell: 'white', col: c, round: 0.5 }); b.box(0.3, 0.14, 0.14, hx + 0.36, hy - 0.06, 0, { cell: 'white', col: [0.62, 0.36, 0.06] }); b.box(0.34, 0.2, 0.08, hx, hy + 0.24, 0, { cell: 'white', col: [0.5, 0.06, 0.03] }); for (const z of [-0.18, 0.18]) b.box(0.08, 0.5, 0.08, 0.05, -0.05, z, { cell: 'white', col: [0.5, 0.32, 0.08] });
}
export function sack(b, c = [0.5, 0.4, 0.25], r = 1.25) { b.lathe([[r * 0.8, -0.1, 0.45], [r, r * 0.6, 0.85], [r * 0.86, r * 1.5, 1], [r * 0.3, r * 1.95, 0.8], [r * 0.5, r * 2.3, 1]], 8, { cell: 'cloth', col: c, wob: 0.08 }); }
export function beanpoles(b, n = 3, land = 'human') { for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 2.6; b.push().at(x, 0, 0).sway(); for (let j = 0; j < 3; j++) { const a = j * 2.09 + 0.4, d = 1; b.stand('beans', Math.cos(a) * d, -0.2, Math.sin(a) * d, 2.6, 8, -a + 1.57 + 0.6, { lean: -0.1, kb: 0.45, kt: 1, up: 0.8, col: LOOK[land].leaf[j] }); } b.pop(); } }
export function sunflowers(b, n = 4, w = 9) { for (let i = 0; i < n; i++) { b.push().at((i + 0.5) / n * w - w / 2 + b.rnd(-0.5, 0.5), 0, b.rnd(-0.6, 0.6)).sway(); const h = b.rnd(8.5, 11), a = b.rnd(-0.6, 0.6); b.stand('sunflower', 0, -0.2, 0, h * 0.375, h, a, { kb: 0.5, kt: 1.05, up: 0.7 }); b.stand('sunflower', 0, -0.2, 0, h * 0.375, h * 0.8, a + 1.57, { kb: 0.5, kt: 0.9, up: 0.7, s: [0, 0.36, 1, 1] }); b.pop(); } }
export function flowerbed(b, w = 6, d = 2, land = 'human', k = 1) { const cells = land === 'orc' ? ['grass1', 'twigs'] : land === 'dwarf' ? ['heather', 'grass1'] : ['flowers0', 'flowers1', 'heather', 'flowers0', 'weeds'], n = Math.round(w * d * 0.55 * k); for (let i = 0; i < n; i++) { const x = b.rnd(-w / 2, w / 2), z = b.rnd(-d / 2, d / 2), a = b.rnd(0, 3.14), h = b.rnd(2.2, 3.4), c = b.pick(cells); b.push().at(x, 0, z).sway(); for (let j = 0; j < 2; j++) b.stand(c, 0, -0.2, 0, h * 1.05, h, a + j * 1.571, { kb: 0.5, kt: 1, up: 1 }); b.pop(); } }
export function tufts(b, r, n, land, tall = 1) { const cells = land === 'orc' ? ['grass1', 'grass1', 'twigs'] : land === 'dwarf' ? ['grass1', 'heather'] : ['grass0', 'grass0', 'weeds', 'grass1']; for (let i = 0; i < n; i++) { const a = b.rnd(0, 6.28), d = Math.sqrt(b.R()) * r, y = b.rnd(0, 3.14), h = b.rnd(2, 3.4) * tall, c = b.pick(cells); b.push().at(Math.cos(a) * d, 0, Math.sin(a) * d).sway(); for (let j = 0; j < 2; j++) b.stand(c, 0, -0.25, 0, h * 1.1, h, y + j * 1.571, { kb: 0.45, kt: 1, up: 1.05, col: b.pick(GRASS[land]) }); b.pop(); } }
export function cart(b, load = 'hay', land = 'human') { // a two-wheeled farm cart, its shafts on the ground in front (+x)
  const w = LOOK[land].wood, c = () => mul(b.pick(w), b.rnd(0.95, 1.15)), pt = { human: [0.2, 0.42, 0.22], elf: [0.62, 0.56, 0.42], dwarf: [0.62, 0.42, 0.14], orc: [0.5, 0.3, 0.14] }[land], rail = [1.5, 1.45, 1.2], rim = land === 'human' ? [1.7, 1, 0.36] : mul(w[2], 1.05); // (painted: it has to stand out from the straw round it)
  b.push().at(0, 0, 0).rot(0, 0, -0.07);
  b.box(8.6, 0.5, 4.8, 0, 2.5, 0, { cell: 'planks', col: c(), under: true, lo: 0.7 }); b.beam([-4.2, 2.3, -1.4], [4.6, 2.3, -1.4], 0.5, 0.5, { col: c() }); b.beam([-4.2, 2.3, 1.4], [4.6, 2.3, 1.4], 0.5, 0.5, { col: c() });
  for (const z of [-2.35, 2.35]) { for (const y of [3.35, 4.35]) b.box(8.8, 0.8, 0.28, 0, y - 0.08, z * (1 + (y - 3) * 0.06), { cell: 'planks', col: mul(pt, b.rnd(2.3, 2.6)), under: true, jit: 0.04 }); b.box(9.2, 0.34, 0.42, 0, 5.05, z * 1.13, { cell: 'planks', col: rail, under: true }); for (const x of [-3.9, -1.3, 1.3, 3.9]) b.beam([x, 2.3, z], [x * 1.03, 5.3, z * 1.14], 0.34, 0.34, { col: c() }); b.beam([4, 2.4, z * 0.62], [10, 0.75, z * 0.5], 0.42, 0.42, { col: c() }); }
  for (const x of [-4.3, 4.3]) b.box(0.28, 1.9, 4.7, x, 2.95, 0, { cell: 'planks', col: mul(pt, 2.3), jit: 0.04 });
  for (const z of [-3.05, 3.05]) { b.push().at(-0.3, 2.25, z).rot(Math.PI / 2, 0, 0); wheel(b, 2.45, rim); b.pop(); } b.log([-0.3, 2.25, -3.3], [-0.3, 2.25, 3.3], 0.28, 0.28, 6, { col: w[1] });
  if (load === 'hay' || load === 'sheaves') {
    b.push().at(0, 2.9, 0).sc(1.62, 1, 0.98); b.lathe([[2.4, 0, 0.6], [2.75, 1.3, 0.85], [2.5, 2.5, 0.98], [1.5, 3.5, 1.02], [0.02, 3.95, 1.02]], 11, { cell: 'thatch', turns: 3, wob: 0.09 }); b.pop();
    for (let i = 0; i < 18; i++) { const a = b.rnd(0, 6.28), t = b.R(), x = Math.cos(a) * (1.6 + 2.6 * (1 - t)), z = Math.sin(a) * (1 + 1.8 * (1 - t)); b.spray('straw', x, 3.6 + t * 3, z, [Math.cos(a) * (1 - t), 0.5 + t, Math.sin(a) * (1 - t)], b.rnd(1.9, 3), b.rnd(0, 6.28), W1, b.rnd(0.82, 1.05), 0.12, 0.85); }
    if (load === 'sheaves') for (let i = 0; i < 4; i++) { b.push().at(-2.7 + i * 1.8, 6.1 + b.rnd(-0.2, 0.2), b.rnd(-0.4, 0.4)).rot(0, b.rnd(-0.4, 0.4), 0).rot(1.45, 0, 0).at(0, -2.2, 0); sheaf(b, 4.4); b.pop(); }
    b.log([-3.4, 5.4, 0.8], [-6.2, 8.8, 1.6], 0.15, 0.13, 5, { col: w[2] }); for (const o of [-0.4, 0, 0.4]) b.log([-3.4, 5.4, 0.8 + o * 0.3], [-2.4, 4.3, 0.6 + o], 0.09, 0.05, 4, { cell: 'iron', col: [0.2, 0.2, 0.2], caps: false });
  } else if (load === 'pumpkins') for (let i = 0; i < 9; i++) { b.push().at(-3 + (i % 5) * 1.5 + b.rnd(-0.2, 0.2), i < 5 ? 3 : 4, (i % 2 ? 0.95 : -0.95) + b.rnd(-0.2, 0.2)).rot(b.rnd(-0.3, 0.3), b.rnd(0, 6), b.rnd(-0.3, 0.3)); gourd(b, b.rnd(0.9, 1.25), 0, [0.9, b.rnd(0.36, 0.52), 0.09]); b.pop(); }
  else if (load === 'logs') for (let i = 0; i < 9; i++) { const j = i < 5 ? i : i - 4.5, y = i < 5 ? 3.5 : 4.7; b.log([-4.8 + b.rnd(-0.4, 0.4), y, -1.9 + j * 0.95], [4.6 + b.rnd(-0.4, 0.4), y, -1.9 + j * 0.95], 0.56, 0.5, 6, { col: mul(b.pick(w), 0.85) }); }
  b.pop();
}

// ---------------------------------------------------------------- what stands about in the villages of each land
const IRON = [0.1, 0.095, 0.09];
export function paving(b, r0, r1, land, gy, gone = 0.2) { // flat stones trodden into the ground, ring after ring, some of them missing; gy(x, z): the ground's rise
  const S = LOOK[land].stone; for (let r = r0, k = 0; r < r1; r += 2.7, k++) { const n = Math.max(5, Math.round(r * 6.283 / 3)); for (let i = 0; i < n; i++) { const a = (i + (k % 2) * 0.5) / n * 6.283 + b.rnd(-0.04, 0.04), x = Math.cos(a) * r, z = Math.sin(a) * r, w = 6.283 * r / n * b.rnd(0.8, 0.94), miss = b.R() < gone * (0.4 + r / r1), c = mul(b.pick(S), b.rnd(0.95, 1.25)); if (miss) continue; b.piece(() => { b.push().at(x, gy(x, z) - 0.46, z).rot(b.rnd(-0.03, 0.03), -a + Math.PI / 2, b.rnd(-0.03, 0.03)); b.box(w, b.rnd(0.82, 1), b.rnd(2.1, 2.5), 0, 0, 0, { cell: 'slab', whole: true, col: c, jit: 0.16, round: 0.2, lo: 0.55, hi: 0.96, tw: 0.96, td: 0.96 }); b.pop(); }); } }
}
export function signpost(b, land = 'human') { const w = LOOK[land].wood; b.box(0.95, 10.5, 0.95, 0, -1, 0, { cell: 'bark', grain: 'y', col: w[1], lo: 0.45, jit: 0.05, round: 0.2 }); for (const [y, a] of [[7.9, 0.35], [6.3, 2.6], [4.9, -1]]) { b.push().at(0, y, 0).rot(b.rnd(-0.05, 0.05), a, b.rnd(-0.06, 0.06)); const l = b.rnd(4, 5); b.box(l, 1.25, 0.34, l / 2, 0, 0.58, { cell: 'planks', col: b.pick(w), under: true, lo: 0.85, jit: 0.05 }); b.pop(); } }
export function arbour(b, w = 11, h = 11) { // two silver posts and a bow over the way, roses climbing it (the way runs along z)
  const c = LOOK.elf.wood[0], P = []; for (let i = 0; i <= 8; i++) { const a = Math.PI * i / 8; P.push([-Math.cos(a) * w / 2, h * 0.62 + Math.sin(a) * h * 0.42, 0]); }
  for (const z of [-1.2, 1.2]) { for (const s of [-1, 1]) b.log([s * w / 2, -0.8, z], [s * w / 2, h * 0.62, z], 0.36, 0.3, 6, { col: c, ka: 0.5, caps: false }); for (let i = 0; i < 8; i++) b.log([P[i][0], P[i][1], z], [P[i + 1][0], P[i + 1][1], z], 0.28, 0.28, 5, { col: c, caps: false }); }
  for (let i = 0; i <= 8; i++) b.log([P[i][0], P[i][1], -1.4], [P[i][0], P[i][1], 1.4], 0.18, 0.18, 4, { col: c, caps: false });
  for (let i = 0; i < 34; i++) { const t = b.R() * 1.5 - 0.25, a = Math.PI * clamp(t, 0, 1), low = t < 0 ? -t : t > 1 ? t - 1 : 0, x = -Math.cos(a) * w / 2, y = h * 0.62 + Math.sin(a) * h * 0.42 - low * h * 2.2, z = b.rnd(-1.5, 1.5), n0 = [-Math.cos(a) * 0.9, Math.sin(a) + 0.2, z * 0.6]; b.push().at(x, y, z).sway(-y * 0.4); b.spray(b.pick(['hedge2', 'ivy', 'hedge2']), 0, 0.2, 0, n0, b.rnd(2, 3.1), b.rnd(0, 6.28), b.pick(LOOK.elf.leaf), b.rnd(0.75, 1.08), 0.2); b.pop(); }
}
export function elfLamp(b, h = 11) { // a slender bowed post, a pale lamp hanging from its tip
  const c = LOOK.elf.wood[0], P = [[0, -0.8, 0], [0, h * 0.5, 0], [0.2, h * 0.82, 0], [1.2, h * 1.02, 0], [2.5, h * 1, 0], [3, h * 0.9, 0]]; for (let i = 0; i < P.length - 1; i++) b.log(P[i], P[i + 1], 0.42 - i * 0.05, 0.38 - i * 0.055, 7, { col: c, ka: i ? 1 : 0.5, caps: false }); b.lathe([[1.1, -0.3, 0.5], [0.95, 0.6, 0.9], [0.5, 1.1, 1]], 8, { cell: 'plaster', col: LOOK.elf.stone[2] });
  const y = h * 0.9; b.push().at(3, y - 2.5, 0); b.lathe([[0.1, 0, 1], [0.62, 0.55, 1], [0.7, 1.15, 1], [0.3, 1.8, 1]], 8, { cell: 'glass', col: [0.62, 0.66, 0.72], f: GLOW }); b.lathe([[0.75, 1.55, 0.8], [0.5, 2, 1], [0.08, 2.5, 1]], 8, { cell: 'white', col: [0.6, 0.46, 0.15] }); b.pop();
}
export function stoneLamp(b, land = 'dwarf') { const S = LOOK[land].stone; b.box(2.9, 1, 2.9, 0, -0.4, 0, { cell: 'stone1', whole: true, col: S[1], lo: 0.5, tw: 0.9, td: 0.9 }); b.box(1.7, 5.4, 1.7, 0, 0.6, 0, { cell: 'stone0', whole: true, col: S[0], tw: 0.86, td: 0.86, lo: 0.6 }); b.box(2.5, 0.6, 2.5, 0, 5.9, 0, { cell: 'slab', whole: true, col: S[2], under: true }); b.box(1.4, 1.7, 1.4, 0, 6.5, 0, { cell: 'glass', whole: true, col: [0.62, 0.54, 0.44], f: GLOW, round: 0.1 }); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(0.34, 1.8, 0.34, x * 0.78, 6.5, z * 0.78, { cell: 'iron', col: IRON }); b.box(3, 1.5, 3, 0, 8.2, 0, { cell: 'slab', whole: true, col: S[2], tw: 0.25, td: 0.25, under: true, lo: 0.7 }); }
export function snowbank(b, r = 3) { // (shovelled snow: a low uneven bank, higher at one end, its foot ragged, lumps rolled off it)
  const N = 11, L = r * b.rnd(1.35, 2.1), W = r * b.rnd(0.62, 0.92), H = r * b.rnd(0.3, 0.46), p1 = b.rnd(0, 6), p2 = b.rnd(0, 6), tip = b.rnd(-0.4, 0.4), uv = UV.plaster, rows = [], C = [0.7, 0.76, 0.84];
  const P = (k, a) => { const q = k * (1 + 0.16 * Math.sin(a * 3 + p1) + 0.1 * Math.sin(a * 5 + p2)), h = k > 0.95 ? -0.4 : H * (1 - k * k * 0.9) * (1 + 0.42 * k * Math.sin(a * 2 + p2) + tip * k * Math.cos(a)); return [Math.cos(a) * q * L, h, Math.sin(a) * q * W]; };
  b.push().rot(0, b.rnd(0, 6), 0);
  [1, 0.74, 0.42, 0.03].forEach((k, j) => { const row = []; for (let i = 0; i <= N; i++) { const an = i / N * Math.PI * 2, [x, y, z] = P(k, an), A = P(k, an + 0.1), B = P(k, an - 0.1), I = P(Math.max(0, k - 0.12), an), ax = A[0] - B[0], ay = A[1] - B[1], az = A[2] - B[2], bx = I[0] - x, by = I[1] - y, bz = I[2] - z, n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx], up = n[1] < 0 ? -1 : 1; row.push(b.vert(x, y, z, j === 3 ? 0 : n[0] * up, j === 3 ? 1 : n[1] * up, j === 3 ? 0 : n[2] * up, lerp(uv[0], uv[2], i / N), lerp(uv[3], uv[1], j / 3), C, [0.62, 0.86, 1, 1][j])); } rows.push(row); });
  for (let j = 0; j < 3; j++) for (let i = 0; i < N; i++) b.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]);
  for (let i = 0; i < 4; i++) { const an = b.rnd(0, 6.3), s = r * b.rnd(0.09, 0.2); b.push().at(Math.cos(an) * L * b.rnd(0.9, 1.25), s * 0.2, Math.sin(an) * W * b.rnd(1, 1.6)).rot(b.rnd(-0.5, 0.5), b.rnd(0, 6), b.rnd(-0.5, 0.5)); b.box(s * 2, s * 1.4, s * 1.7, 0, 0, 0, { cell: 'plaster', col: C }); b.pop(); }
  b.pop();
}
export function firepit(b, pot = true) { // a ring of stones, logs burning in it, a pot on three poles
  const S = LOOK.orc.stone; for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; b.push().at(Math.cos(a) * 2.9, -0.35, Math.sin(a) * 2.9).rot(0, b.rnd(0, 6), 0); b.box(b.rnd(1.3, 1.9), b.rnd(1, 1.6), b.rnd(1.1, 1.6), 0, 0, 0, { cell: 'stone0', whole: true, col: mul(b.pick(S), 0.8), jit: 0.2, round: 0.4, lo: 0.6 }); b.pop(); }
  b.lathe([[2.5, -0.05, 0.6], [1.6, 0.25, 1], [0.02, 0.4, 1]], 9, { cell: 'white', col: [0.035, 0.028, 0.025], wob: 0.1 }); for (let i = 0; i < 5; i++) { const a = i * 1.256 + b.rnd(-0.2, 0.2); b.log([Math.cos(a) * 2.2, 0.35, Math.sin(a) * 2.2], [Math.cos(a) * 0.2, 1.5, Math.sin(a) * 0.2], 0.36, 0.3, 5, { col: [0.2, 0.13, 0.1] }); }
  for (let i = 0; i < 3; i++) { b.push().at(b.rnd(-0.5, 0.5), 0.3, b.rnd(-0.5, 0.5)); b.lathe([[0.75 - i * 0.12, 0, 1], [0.85 - i * 0.16, 0.9, 1], [0.4 - i * 0.05, 2 + i * 0.3, 1], [0.02, 2.9 + i * 0.7, 0.9]], 6, { cell: 'white', col: [[0.52, 0.17, 0.025], [0.58, 0.32, 0.07], [0.6, 0.45, 0.17]][i], f: GLOW, wob: 0.2 }); b.pop(); }
  if (pot) { for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; b.log([Math.cos(a) * 3.6, -0.3, Math.sin(a) * 3.6], [-Math.cos(a) * 0.35, 8, -Math.sin(a) * 0.35], 0.24, 0.18, 5, { col: LOOK.orc.wood[2] }); } b.beam([0, 7.6, 0], [0, 5.3, 0], 0.1, 0.1, { cell: 'iron', col: IRON, end: null }); b.lathe([[0.5, 3.5, 0.6], [1.35, 3.9, 0.8], [1.5, 4.8, 1], [1.2, 5.4, 1], [1.05, 5.35, 0.3], [0.02, 5.1, 0.25]], 9, { cell: 'iron', col: [0.16, 0.15, 0.14] }); }
}
export function hideRack(b, w = 8) { // a hide stretched on a frame of poles to dry
  const c = LOOK.orc.wood, U = UV.hide; for (const s of [-1, 1]) b.log([s * w / 2, -0.8, 0], [s * w / 2 * 0.92, 9.2, 0.5], 0.34, 0.26, 5, { col: b.pick(c) }); for (const y of [1.3, 8.2]) b.log([-w / 2 - 0.8, y, 0.25], [w / 2 + 0.8, y + b.rnd(-0.3, 0.3), 0.35], 0.26, 0.24, 5, { col: b.pick(c) });
  const n = 5, m = 4, id = [], col = b.pick([[0.62, 0.4, 0.24], [0.5, 0.36, 0.25], [0.68, 0.5, 0.33]]); for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const u = i / n, v = j / m, px = Math.abs(u - 0.5) * 2, py = Math.abs(v - 0.5) * 2, k = 1 - 0.16 * (px * px * (1 - py * py) + py * py * (1 - px * px)) * 1.4; id.push(b.vert((u - 0.5) * (w - 1.3) * k, 4.75 + (v - 0.5) * 5.8 * k, 0.3 + 0.5 * (1 - px * px) * (1 - py * py), (u - 0.5) * 0.5, 0.15, 1, lerp(U[0], U[2], u), lerp(U[3], U[1], v), col, 0.82 + 0.18 * v)); } for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) b.quad(id[j * (n + 1) + i], id[j * (n + 1) + i + 1], id[(j + 1) * (n + 1) + i + 1], id[(j + 1) * (n + 1) + i]);
  for (let i = 0; i < 6; i++) { const s = i % 2 ? 1 : -1, y = 2.2 + (i >> 1) * 2.5; b.beam([s * (w / 2 - 1.1), y, 0.3], [s * w / 2 * 0.96, y + 0.2, 0.25], 0.12, 0.12, { cell: 'white', col: ROPE, end: null }); }
}
export function stakes(b, n = 6, w = 12) { for (let i = 0; i < n; i++) { const x = (i / (n - 1) - 0.5) * w + b.rnd(-0.4, 0.4), l = b.rnd(7, 10), c = b.pick(LOOK.orc.wood); b.push().at(x, -1, b.rnd(-0.6, 0.6)).rot(b.rnd(0.45, 0.75), 0, b.rnd(-0.25, 0.25)); b.log([0, 0, 0], [0, l, 0], 0.62, 0.48, 6, { col: c, ka: 0.5, caps: false }); b.log([0, l, 0], [0, l + 1.9, 0], 0.48, 0.03, 6, { col: mul(LOOK.orc.wood[2], 1.5), caps: false }); b.pop(); } for (const y of [1.6, 3.1]) b.log([-w / 2 - 0.8, y, y * 0.62], [w / 2 + 0.8, y + b.rnd(-0.3, 0.3), y * 0.62], 0.34, 0.3, 5, { col: LOOK.orc.wood[1] }); }
export function banner(b, col = [0.42, 0.3, 0.14], h = 14) { // a ragged hide or cloth on a crossed pole (never blue or red: those are the sides' colours)
  b.log([0, -1, 0], [0.2, h, 0], 0.4, 0.28, 6, { col: LOOK.orc.wood[1], ka: 0.5 }); b.log([-2.6, h - 1.2, 0.2], [2.8, h - 0.9, 0.2], 0.24, 0.2, 5, { col: LOOK.orc.wood[0] }); const U = UV.hide, rows = []; b.push().at(0, h - 1.1, 0.5).cloth(0, 0, 0); for (let j = 0; j < 5; j++) { const t = j / 4; rows.push([-1, 0, 1].map(s => b.vert(s * (2.1 - 0.35 * t) + (j === 4 ? (s ? 0.35 * s : 0) : 0), -6 * t - (j === 4 && !s ? 1.6 : 0), 0, s * 0.2, 0.3, 1, lerp(U[0], U[2], 0.5 + s * 0.45), lerp(U[1], U[3], t), col, 1 - 0.2 * t))); } for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) b.quad(rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]); b.pop();
}
export function anvil(b) { b.log([0, -0.4, 0], [0, 2.3, 0], 1.35, 1.25, 9, { col: LOOK.dwarf.wood[1], ka: 0.5 }); const c = [0.17, 0.18, 0.2]; b.box(1.6, 0.5, 1.1, 0, 2.3, 0, { cell: 'iron', col: c }); b.box(1, 0.7, 0.7, 0, 2.8, 0, { cell: 'iron', col: c }); b.box(2.6, 0.75, 1.1, 0, 3.5, 0, { cell: 'iron', col: mul(c, 1.3), under: true }); b.log([1.3, 3.95, 0], [2.5, 4.1, 0], 0.42, 0.06, 6, { cell: 'iron', col: mul(c, 1.3), caps: false }); b.log([-0.5, 4.4, -0.7], [0.4, 4.5, 1.5], 0.12, 0.12, 4, { col: LOOK.dwarf.wood[2] }); b.box(0.8, 0.7, 1.3, -0.6, 4.25, -0.8, { cell: 'iron', col: mul(c, 1.5) }); }
export function skeps(b) { // three straw beehives on a plank
  for (const x of [-3, 3]) b.box(0.9, 1.7, 1.5, x, -0.2, 0, { cell: 'stone1', whole: true, col: LOOK.human.stone[1], lo: 0.5 }); b.box(8.4, 0.45, 2.6, 0, 1.5, 0, { cell: 'planks', col: LOOK.human.wood[0], under: true }); for (const x of [-2.7, 0, 2.7]) { b.push().at(x, 1.95, 0); b.lathe([[1.1, 0, 0.6], [1.16, 0.7, 0.9], [0.98, 1.6, 1], [0.55, 2.2, 1], [0.02, 2.4, 1]], 9, { cell: 'thatch', wob: 0.03, turns: 2 }); b.box(0.5, 0.35, 0.2, 0, 0.1, 1.1, { cell: 'white', col: [0.03, 0.02, 0.01] }); b.pop(); }
}
export function trellis(b, w = 9, land = 'human') { // vines on a frame, grapes hanging in them
  const c = LOOK[land].wood; for (const x of [-w / 2, 0, w / 2]) b.log([x, -0.8, 0], [x, 6.8, 0], 0.26, 0.22, 5, { col: c[1], ka: 0.5 }); for (const y of [2.6, 4.6, 6.5]) b.log([-w / 2 - 0.4, y, 0.1], [w / 2 + 0.4, y, 0.1], 0.16, 0.16, 4, { col: c[0], caps: false }); for (let i = 0, n = Math.round(w * 1.7); i < n; i++) { const x = b.rnd(-w / 2, w / 2), y = b.rnd(1.8, 6.4), s = b.R() < 0.5 ? -1 : 1; b.push().at(x, y, 0.35 * s).sway(-y * 0.5); b.spray(b.R() < 0.55 ? 'grapes' : 'ivy', 0, 0, 0, [0, 0.35, s], b.rnd(2.2, 3), 0, b.pick(LOOK[land].leaf), b.rnd(0.72, 1.05), 0.16); b.pop(); }
}

// ---------------------------------------------------------------- what lives and grows round a village (village.js lands)
const FLEECE = [[0.93, 0.85, 0.69], [0.87, 0.78, 0.62], [0.93, 0.88, 0.74], [0.25, 0.19, 0.15]];
export function sheep(b, i = 0, land = 'human') { // a woolly body on dark legs, facing +x; two of three graze: their head dips and comes up (rig code 15, kind 3: it rocks about the world's z, so they stand broadside on)
  const wild = land === 'orc' || land === 'dwarf', dkw = i % 7 === 3, w = land === 'orc' ? mul([0.36, 0.23, 0.13], 0.85 + (i % 3) * 0.14) : FLEECE[dkw ? 3 : i % 3], dk = dkw ? [0.09, 0.07, 0.06] : [0.12, 0.095, 0.08], lump = (x, y, z, r, k = 1) => { b.push().at(x, y, z); b.lathe([[r * 0.86, -r * 0.45, 0.9 * k], [r * 0.9, r * 0.25, 1.01 * k], [r * 0.5, r * 0.62, 1.04 * k], [0.02, r * 0.8, 1.06 * k]], 7, { cell: 'fleece', col: w, wob: 0.07 }); b.pop(); };
  for (const [x, z] of [[-1.5, -0.7], [-1.5, 0.7], [1.4, -0.68], [1.4, 0.68]]) b.log([x, -0.3, z], [x * 0.96, 2, z * 0.9], 0.25, 0.34, 4, { cell: 'white', col: dk, caps: false });
  b.push().at(0, 2.95, 0).rot(0, 0, Math.PI / 2); b.lathe([[0.2, -2.85, 0.95], [1.05, -2.5, 0.96], [1.62, -1.7, 1], [1.84, -0.6, 1], [1.86, 0.5, 1], [1.7, 1.5, 1], [1.2, 2.35, 0.97], [0.2, 2.75, 0.95]], 10, { cell: 'fleece', col: w, wob: 0.045, turns: 2 }); b.pop();
  for (const [x, y, z, r, k] of [[-1.5, 3.75, 0.1, 1.35, 1], [1.45, 3.8, -0.05, 1.3, 1.01]]) lump(x, y, z, r, k); // (its rump and its withers)
  b.log([-2.6, 3.4, 0], [-3.1, 2.3, 0], 0.34, 0.24, 5, { cell: 'fleece', col: w });
  const graze = i % 3 !== 1, e = b.m.elements; b.push().at(2.2, 3.5, 0); if (graze) { b.rig = [e[12], e[13], e[14], 15 + 16 * 3]; b.rot(0, 0, -0.92); } else b.rot(0, b.rnd(-0.5, 0.5), 0.22); // (its neck is the pivot)
  b.log([-0.4, 0, 0], [1.2, 0.1, 0], 1, 0.78, 8, { cell: 'fleece', col: w, caps: false }); b.log([0.9, 0.12, 0], [2.75, -0.2, 0], 0.74, 0.46, 8, { cell: 'white', col: dk, capCol: mul(dk, 0.7), capCell: 'white' }); for (const s of [-1, 1]) b.hexa([[1, 0.1, s * 0.5], [1.5, 0.1, s * 0.5], [1.4, -0.1, s * 1.6], [1.05, -0.1, s * 1.6], [1, 0.42, s * 0.5], [1.5, 0.42, s * 0.5], [1.4, 0.12, s * 1.6], [1.05, 0.12, s * 1.6]], { cell: 'white', col: dk, round: 0.3, under: true }); lump(1, 0.6, 0, 0.6); if (wild) for (const s of [-1, 1]) { const c = [0.42, 0.36, 0.26], H = [[1.2, 0.5, 0.45], [0.7, 1.15, 0.95], [0.1, 0.75, 1.35], [0.35, 0.1, 1.5]]; for (let k = 0; k < 3; k++) b.log([H[k][0], H[k][1], H[k][2] * s], [H[k + 1][0], H[k + 1][1], H[k + 1][2] * s], 0.36 - k * 0.09, 0.28 - k * 0.09, 5, { cell: 'rind', col: c, caps: false }); } b.pop(); b.still(); // (rams with curled horns in the rough lands)
}
// a small old fruit tree: a short crooked stem that forks low into three or four limbs, each with its own ragged masses of leaves, sky between them (Elves': in blossom),
// fruit in it and a few pieces fallen under it
export function fruitTree(b, land, h = 1) {
  const K = LOOK[land], elf = land === 'elf', bare = land === 'dwarf', q = b.R(), kind = q < 0.36 ? 0 : q < 0.64 ? 1 : q < 0.86 ? 2 : 3; if (kind === 3) h *= 0.66; else h *= b.rnd(0.84, 1.14); // (0 open as a cup, 1 old and wide, one side of it long gone, 2 tall, 3 a young one with its stake)
  const lean = b.rnd(-1, 1) * (kind === 1 ? 1.7 : 0.8), top = [2.9, 2.6, 3.4, 4.2][kind] * h, wide = [1, 1.2, 0.72, 0.55][kind], high = [1, 0.82, 1.28, 1][kind], HUE = b.pick([[1.3, 0.98, 1.06], [1.6, 1, 0.78], [1.05, 0.9, 1], [1.45, 0.92, 0.7], [1.2, 1.04, 0.86]]), kinds = elf ? ['hedge2', 'hedge2', 'hedge2', 'bush'] : bare ? ['twigs', 'twigs', 'bush'] : ['hedge0', 'bush', 'hedge0'], wood = K.wood[1];
  b.log([0, -0.8, 0], [lean * 0.5, top * 0.6, 0.2], 1.05, 0.72, 6, { col: wood, ka: 0.5, caps: false }); b.log([lean * 0.5, top * 0.6, 0.2], [lean, top, 0], 0.74, 0.62, 6, { col: wood, caps: false });
  if (kind === 3) { b.log([1.1, -0.4, 0.5], [1.2, top * 1.05, 0.5], 0.17, 0.14, 5, { col: K.wood[2] }); b.box(1.5, 0.22, 0.2, 0.5, top * 0.8, 0.4, { cell: 'white', col: [0.42, 0.34, 0.22] }); }
  const turn = b.rnd(0, 6.28), n0 = kind === 3 ? 2 : 4, B = [], y1 = top + 5.4 * h * high; for (let i = 0; i < n0; i++) {
    const a = turn + i / n0 * 6.28 + b.rnd(-0.45, 0.45), up = b.rnd(-1.5, 1.5), d = b.rnd(3, 4.9) * h * wide, x = lean + Math.cos(a) * d, z = Math.sin(a) * d, y = top + (2.5 + up) * h * high; b.log([lean, top - 0.3, 0], [lean + (x - lean) * 0.86, y - 0.2 * h, z * 0.86], 0.46, 0.16, 3, { col: wood, caps: false }); if (kind === 1 && i === 2) continue; // (a dead limb)
    B.push([x, y, z, b.rnd(1.5, 2.2) * h, a]); if (i % 2 === 0 && kind < 2) B.push([lean + Math.cos(a + 0.8) * d * 0.62, y + b.rnd(1.4, 2.8) * h, Math.sin(a + 0.8) * d * 0.62, b.rnd(1.3, 1.8) * h, a + 0.8]);
  } B.push([lean + b.rnd(-0.8, 0.8), y1, b.rnd(-0.8, 0.8), b.rnd(2, 2.6) * h, turn]);
  b.push().sway(); for (const [x, y, z, r, way] of B) {
    if (!bare) { b.push().at(x, y, z); b.lathe([[r * 0.4, -r * 0.4, 0.42], [r * 0.6, 0, 0.6], [0.02, r * 0.42, 0.8]], 4, { cell: 'hedge0', col: elf ? [1.3, 1.25, 1.1] : [1.2 * HUE[0], 1.25 * HUE[1], 0.95 * HUE[2]], wob: 0.2 }); b.pop(); }
    const n = bare ? 5 : 6, tone0 = b.pick(K.leaf), tone = elf || bare ? tone0 : [tone0[0] * HUE[0], tone0[1] * HUE[1], tone0[2] * HUE[2]]; for (let i = 0; i < n; i++) { const a = way + i * 2.4 + b.rnd(-0.4, 0.4), s = i === 0 ? 0.95 : 0.62 - (i - 1) / n * 1.15, c = Math.sqrt(Math.max(0, 1 - s * s)), nx = Math.cos(a) * c, nz = Math.sin(a) * c, far = b.rnd(0.72, 1.12); b.spray(b.pick(kinds), x + nx * r * far, y + s * r * 0.66, z + nz * r * far, [nx * 0.75 + b.rnd(-0.25, 0.25), s * 0.6 + 0.62, nz * 0.75 + b.rnd(-0.25, 0.25)], b.rnd(3, 4.3) * h, b.rnd(0, 6.28), elf ? mix3(tone, [1.3, 1.06, 1.16], 0.7) : tone, (0.66 + 0.4 * clamp((y + s * r - top) / (y1 + 2 - top), 0, 1)) * b.rnd(0.86, 1.1) * (elf ? 1.1 : 1), 0.16); } // (they lie like shelves, their tips stand out of the crown)
  }
  if (!bare) for (let i = 0; i < 11; i++) { const [x, y, z, r, way] = B[i % B.length], a = way + b.rnd(-1.2, 1.2), q = r * b.rnd(0.3, 0.9); b.stand(b.pick(kinds), x + Math.cos(a) * q, y + r * 0.1, z + Math.sin(a) * q, b.rnd(2.2, 3.2) * h, b.rnd(2.6, 4.2) * h, 1.57 - a, { lean: b.rnd(0.35, 1.1), kb: 0.62, kt: 1.12, up: 1.1, s: [0.1, 0, 0.9, 0.7], col: elf ? mix3(b.pick(K.leaf), [1.3, 1.06, 1.16], 0.7) : mul(b.pick(K.leaf), 1).map((v, j) => v * HUE[j]) }); } // (young shoots stand out all round)
  if (!bare) for (let i = 0; i < (elf ? 0 : 5); i++) { const [x, y, z, r] = B[i % B.length], a = b.rnd(0, 6.28), s = b.rnd(-0.5, 0.3), c = Math.sqrt(1 - s * s); b.push().at(x + Math.cos(a) * c * r * 1.1, y + s * r - 0.5, z + Math.sin(a) * c * r * 1.1); b.box(0.62, 0.62, 0.62, 0, -0.3, 0, { cell: 'rind', round: 0.8, lo: 0.75, col: i % 3 ? [0.74, 0.4, 0.07] : [0.62, 0.52, 0.1] }); b.pop(); }
  b.pop(); if (!bare && !elf) for (let i = 0; i < 3; i++) { const a = b.rnd(0, 6.28), d = b.rnd(1.6, 4); b.box(0.6, 0.5, 0.6, Math.cos(a) * d, 0, Math.sin(a) * d, { cell: 'rind', round: 0.8, col: [0.62, 0.38, 0.08] }); }
}
export function haycock(b, r = 2.5) { // hay raked together in the meadow: a slack cone, or a tall one on its pole
  const tall = b.R() < 0.4, h = r * (tall ? 1.95 : 1.35), lean = b.rnd(-0.4, 0.4); r *= tall ? 0.9 : 1.08;
  heap(b, [[r * 1.08, -0.4, 0.5], [r, h * 0.2, 0.8], [r * 0.76, h * 0.5, 0.96], [r * 0.4, h * 0.8, 1.02], [0.08, h, 1]], 9, { lean, lump: 0.12, col: mul(b.pick([HAY, [0.27, 0.24, 0.13], [0.25, 0.212, 0.135]]), b.rnd(0.9, 1.05)), shag: [[0.08, 1.2, 8], [0.45, 1.3, 7]] });
  if (tall) b.log([lean * 0.9, h * 0.85, 0], [lean + 0.12, h + 1.6, 0.1], 0.13, 0.1, 5, { col: LOOK.human.wood[0] }); looseStraw(b, r * 1.6, 4);
}
export function trough(b, land) { const c = LOOK[land].wood; b.push().at(0, 0.4, 0); b.box(6, 1.5, 2, 0, 0, 0, { cell: 'planks', col: c[0], tw: 1.05, td: 1.3, lo: 0.5, open: 't' }); b.box(5.8, 0.1, 2, 0, 1.15, 0, { cell: 'white', col: [0.12, 0.2, 0.2], round: 0 }); for (const z of [-1.25, 1.25]) b.box(6.4, 0.35, 0.3, 0, 1.35, z, { cell: 'planks', col: c[2], under: true }); for (const x of [-3.15, 3.15]) b.box(0.3, 0.4, 2.7, x, 1.33, 0, { cell: 'planks', col: c[2], under: true }); for (const x of [-2, 2]) b.box(0.7, 0.7, 2.4, x, -0.7, 0, { cell: 'bark', col: c[1] }); b.pop(); }
// a shed that leans on a wall: the wall at z = -d/2, w wide, d deep, h high at the wall; firewood, a barrel, tools and hay under its roof
export function leanto(b, w, d, h, land) {
  const K = LOOK[land], y1 = h * 0.66, c = () => mul(b.pick(K.wood), b.rnd(0.82, 1.06)), slope = Math.atan2(h - y1, d), L = Math.hypot(d, h - y1) + 1.5, thatched = land === 'human' && b.R() < 0.5;
  for (const x of [-w / 2 + 0.4, 0, w / 2 - 0.4]) b.log([x, -0.9, d / 2 - 0.5], [x + b.rnd(-0.1, 0.1), y1 + 0.1, d / 2 - 0.5], 0.36, 0.3, 6, { col: c(), ka: 0.5, caps: false }); b.beam([-w / 2 - 0.4, y1, d / 2 - 0.5], [w / 2 + 0.4, y1, d / 2 - 0.5], 0.5, 0.5, { col: c() }); for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) b.beam([x, h - 0.5, -d / 2], [x, y1, d / 2], 0.4, 0.4, { col: c() });
  b.push().at(0, h + 0.1, -d / 2).rot(slope, 0, 0); const n = Math.max(5, Math.round(w / 1.5)); for (let i = 0; i < n; i++) { const x = (i + 0.5) / n * (w + 1.2) - (w + 1.2) / 2; if (thatched) { b.box((w + 1.2) / n + 0.25, b.rnd(0.8, 1), L + b.rnd(-0.2, 0.35), x, 0, L / 2, { cell: 'thatch', grain: 'y', col: [0.9, 0.84, 0.7], jit: 0.08, under: true, lo: 0.7 }); } else if (i !== 2 || b.R() < 0.5) b.box((w + 1.2) / n + 0.06, 0.26, L + b.rnd(-0.5, 0.4), x, 0.1 * (i % 2), L / 2, { cell: 'planks', grain: 'y', col: c(), jit: 0.05, under: true, lo: 0.75 }); } // (a board is missing now and then)
  if (!thatched) for (let i = 0; i < 2; i++) b.box(w * 0.92, 0.3, 0.55, 0, 0.42, L * (0.3 + i * 0.45), { cell: 'planks', col: c(), jit: 0.05 }); b.pop();
  b.push().at(-w * 0.2, 0, -d * 0.12); woodpile(b, w * 0.5, y1 * 0.62, land); b.pop(); b.push().at(w * 0.3, 0, -d * 0.1); barrel(b, 1.2, 3.3, false); b.pop(); b.push().at(w * 0.46, 0, d * 0.2).rot(-0.2, 0, 0.12); b.log([0, 0, 0], [0, y1 + 0.6, 0], 0.15, 0.13, 5, { col: K.wood[2] }); b.pop();
}
// what grows and lies along a way: grass that bites into its edges and stands on the crown between the ruts, stones by its side. P: its points
// about the thing's foot [x, z, width], gy(x, z): the ground's rise there, crown: it is a cart track
export function wayside(b, P, gy, land, crown, free) {
  const S = LOOK[land].stone, G = GRASS[land]; for (let i = 1; i < P.length; i++) {
    const [x1, z1, w] = P[i], [x0, z0] = P[i - 1], dx = x1 - x0, dz = z1 - z0, l = len3(dx, 0, dz) || 1, nx = -dz / l, nz = dx / l;
    for (const s of [-1, 1]) { if (b.R() < 0.2) continue; const t = b.R(), d = w * b.rnd(0.4, 0.66), x = x0 + dx * t + nx * s * d, z = z0 + dz * t + nz * s * d; if (!free(x, z)) continue; const h = b.rnd(1.2, 2.7) * (d > w * 0.52 ? 1.12 : 0.72), y = b.rnd(0, 3.14), c = b.pick(G); b.push().at(x, gy(x, z), z).sway(); for (let j = 0; j < 2; j++) b.stand(b.R() < 0.16 ? 'weeds' : 'grass0', 0, -0.25, 0, h * 1.35, h, y + j * 1.571, { kb: 0.5, kt: 1, up: 1.1, col: c }); b.pop(); }
    if (crown && b.R() < 0.66) { const t = b.R(), d = b.rnd(-0.1, 0.1) * w, x = x0 + dx * t + nx * d, z = z0 + dz * t + nz * d; if (free(x, z)) { const h = b.rnd(0.8, 1.6), y = b.rnd(0, 3.14), c = b.pick(G); b.push().at(x, gy(x, z), z).sway(); for (let j = 0; j < 2; j++) b.stand('grass0', 0, -0.2, 0, h * 1.6, h, y + j * 1.571, { kb: 0.55, kt: 1, up: 1.1, col: c }); b.pop(); } }
    if (b.R() < 0.17) { const s = b.R() < 0.5 ? -1 : 1, d = w * b.rnd(0.46, 0.74), x = x0 + nx * s * d, z = z0 + nz * s * d, q = 0.45 + 0.75 * b.R() * b.R() + 0.12 * b.R(); if (free(x, z)) b.piece(() => { b.push().at(x, gy(x, z) - q * 0.3, z).rot(b.rnd(-0.2, 0.2), b.rnd(0, 3), b.rnd(-0.2, 0.2)); b.box(q * 1.3, q * 0.8, q, 0, 0, 0, { cell: b.pick(['stone0', 'stone1', 'stone2']), whole: true, col: mix3(mul(b.pick(S), 0.62), [0.3, 0.24, 0.16], land === 'dwarf' ? 0 : 0.4), jit: q * 0.16, round: 0.5, lo: 0.55, tw: 0.7, td: 0.7 }); b.pop(); }); }
  }
}
