// Lanefront "next" renderer: the rock mountains of the rolling maps (GEP 2026-12-23, with pictures of another RTS: lone rock
// stacks and clusters of them, sheer fluted cliffs, flat green tops, sandy feet).
// The sim (terrain.js) says where they stand: every part of a steep mountain is a wobbly ellipse that nothing on the ground
// enters, with a height of its own. Here each part is a stack: a ring of rounded buttresses of different heights round a core,
// finer flutes on them, a brow and a gently domed top, always inside the sim's outline, so a unit walks along the foot of the
// rock and never through it. Colours are per vertex (light on the bulges, dark in the clefts, the land's grass, moss or snow on
// whatever faces up); the material adds the streaks down the cliffs and the grain. The same stacks, bigger, stand past the edge
// of the map (view only).
import * as THREE from 'three/webgpu';
import { texture, attribute, vec2, float, mix, positionWorld, normalWorld, smoothstep, uv } from 'three/tsl';
import { LitMaterial } from './light.js';
import { seenAt, fogged } from './rig.js';
import { rng } from './kit.js';

export const MV = 1.95; // how tall a mountain is drawn, per unit of the sim's height (it only needs to block shots there)
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const mixN = (a, b, t) => a + (b - a) * t;
const mixA = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const wob = (p, a) => 1 + 0.13 * Math.sin(3 * a + p.n1) + 0.07 * Math.sin(5 * a + p.n2);
const steep = q => 1 - 0.9 * sstep((q - 0.76) / 0.24); // (terrain.js steepProf)

// round the stack: n columns of uneven width (lo .. hi px each); at(s) (0..1 round) -> [column, -1..1 across it]
function columns(R, len, lo, hi, make) {
  const cols = []; let sum = 0; while (sum < len) { const w = lo + R() * (hi - lo); cols.push({ w, ...make(R) }); sum += w; }
  let a = 0; for (const c of cols) { c.a = a / sum; a += c.w; c.b = a / sum; }
  return s => { s -= Math.floor(s); let i = 0; while (i < cols.length - 1 && s >= cols[i].b) i++; const c = cols[i]; return [c, (s - c.a) / (c.b - c.a) * 2 - 1]; };
}
// a noise that closes on itself round the stack: s 0..1 round, y up
function ringNoise(R) {
  const w = Array.from({ length: 7 }, (_, i) => [2 + i * 1.7 | 0, R() * 6.283, (R() - 0.5) * 0.35, 1 / (1 + i * 0.5)]); let tot = 0; for (const q of w) tot += q[3];
  return (s, y) => { let v = 0; for (const [f, p, k, a] of w) v += a * Math.sin(s * 6.283 * f + p + y * k); return v / tot; };
}

// The cliffs' face, tileable (R: how light a facet of the rock is, G: the cracks between the facets, dark, B: grain): tall chiselled
// facets, each tilted a little its own way, lit from above and from the left like the painted rocks of the model packs.
function cliffTexture() {
  const n = 512, nx = 9, ny = 5, d = new Uint8Array(n * n * 4), R = rng(4711), c = [];
  for (let i = 0; i < nx * ny; i++) c.push({ x: 0.12 + R() * 0.76, y: 0.1 + R() * 0.8, t: R(), gx: (R() - 0.5) * 1.6 - 0.35, gy: 0.35 + R() * 0.5 });
  const lat = Array.from({ length: 3 }, (_, o) => { const m = 16 << o, g = Float32Array.from({ length: m * m }, () => R()); return (u, v) => { const fx = u * m, fy = v * m, i = Math.floor(fx), j = Math.floor(fy), a = sstep(fx - i), b = sstep(fy - j), at = (p, q) => g[((q % m) + m) % m * m + ((p % m) + m) % m]; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; }; });
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = i / n, v = j / n, w0 = lat[0](u, v), w1 = lat[1](u, v), w2 = lat[2](u, v), x = u * nx + (w0 - 0.5) * 0.5 + (w1 - 0.5) * 0.22, y = v * ny + (lat[0](v, u) - 0.5) * 0.3 + (w2 - 0.5) * 0.08, cx = Math.floor(x), cy = Math.floor(y);
    let d1 = 9, d2 = 9, best = null, bx = 0, by = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = c[(((cy + b) % ny) + ny) % ny * nx + (((cx + a) % nx) + nx) % nx], ex = x - cx - a - q.x, ey = y - cy - b - q.y, e = Math.max(Math.abs(ex) + Math.abs(ey) * 0.35, Math.abs(ey) * 0.95 + Math.abs(ex) * 0.2); if (e < d1) { d2 = d1; d1 = e; best = q; bx = ex; by = ey; } else if (e < d2) d2 = e; }
    const edge = d2 - d1, k = (j * n + i) * 4, facet = 0.34 + best.t * 0.34 + bx * best.gx * 0.5 + by * best.gy * 0.5 + (w1 - 0.5) * 0.2;
    const lit = Math.max(0, 1 - Math.abs(edge - 0.13) / 0.06) * (by > 0 || bx < 0 ? 0.16 : 0); // (a worn, paler edge along the upper and left side of each facet)
    d[k] = clamp(facet + lit, 0, 1) * 255; d[k + 1] = sstep((edge - 0.015 + (w2 - 0.5) * 0.05) / 0.1) * 255; d[k + 2] = w2 * 255; d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// builds the mesh data of stacks, a bin at a time
function Bin() { return { pos: [], uv: [], idx: [], tag: [] }; } // tag, per vertex: [height share 0..1, how deep in a cleft 0..1, tone, land index, on top 0/1]

// p: { x, y, rx, ry, rot, n1, n2 } the part, H: its drawn height, st: how strongly it is stepped in layers, hG(x, y): the ground there, ds: px between vertices
function stack(out, p, H, hG, seed, land, ds, X, Z, st) {
  const R = rng(seed), per = 6.283 * Math.sqrt((p.rx * p.rx + p.ry * p.ry) / 2), rad = Math.min(p.rx, p.ry), N = clamp(Math.round(per / ds), 22, 260);
  const big = clamp(rad / 30, 0.6, 1.6), D = clamp(rad * 0.2, 2.6, 9);
  const butt = columns(R, per, 9 * big, 21 * big, r => ({ d: 0.45 + r() * 0.55, top: r() < 0.42 ? 1.2 : 0.3 + r() * 0.62, tone: r(), tilt: (r() - 0.5) * 0.7 }));
  const fine = columns(R, per, 4.5, 9.5, r => ({ d: 0.3 + r() * 0.7, tilt: (r() - 0.5) * 1.2 }));
  const lay = 3 + Math.round(H / 22), lift = R();
  const nz = ringNoise(R), nz2 = ringNoise(R), c = Math.cos(p.rot), sn = Math.sin(p.rot);
  const gc = hG(p.x, p.y), top = gc + H, b0 = out.pos.length / 3;
  const rows = clamp(Math.round(H / (ds * 1.5)), 7, 20), at = (a, k) => { const lx = Math.cos(a) * k * p.rx, ly = Math.sin(a) * k * p.ry; return [p.x + lx * c - ly * sn, p.y + lx * sn + ly * c]; };
  const put = (x, y, h, u, v, tag) => { out.pos.push(X(x), h, Z(y)); out.uv.push(u, v); out.tag.push(tag); };
  const rim = new Float32Array(N), uRep = Math.max(1, Math.round(per / 46)); // (whole turns of the streaks' texture, so it closes)
  // the wall: one row under the ground, then up to the brow
  for (let j = 0; j <= rows; j++) for (let i = 0; i < N; i++) {
    const s = i / N, a = s * 6.283185, o = wob(p, a), t0 = j === 0 ? 0 : (j - 1) / (rows - 1);
    const jag = t0 > 0.02 && t0 < 0.98 ? nz2(s, t0 * 5) * 0.03 : 0, t = clamp(t0 + jag, 0, 1);
    const [bc, bu] = butt(s + bc0(t)), [fc, fu] = fine(s), br = Math.pow(1 - Math.pow(Math.abs(bu), 4), 0.55) * (1 - 0.35 * bc.tilt * bu), fr = Math.pow(1 - Math.pow(Math.abs(fu), 3), 0.7) * (1 - 0.4 * fc.tilt * fu); // (flat faces, sharp clefts)
    const vis = 1 - sstep((t - bc.top + 0.2 * bu * bu - nz2(s, 1.1) * 0.08) / 0.17), swell = br * bc.d * vis; // (a buttress ends in a rounded shoulder at its own height)
    const brow = t > 0.88 ? (t - 0.88) / 0.12 : 0, ty = t * lay + lift + nz2(s, 0.4) * 0.35 + bc.tone * 0.5, back = mixN(t, (Math.floor(ty) + sstep((ty - Math.floor(ty) - 0.72) / 0.28) - lift) / lay, st); // (layers: sheer, then a step back)
    let inset = D * (1 - swell) + (1 - fr) * fc.d * 1.25 + rad * 0.15 * clamp(back, 0, 1.1) + (nz(s, t * 4) + 1) * 0.5 * D * 0.35 + brow * brow * rad * 0.07 - (t < 0.14 ? (0.14 - t) * 7.1 * D * 0.6 : 0);
    inset = Math.max(0, inset);
    const el = Math.hypot(Math.cos(a) * p.rx, Math.sin(a) * p.ry) * o, k = o * Math.max(0.25, 1 - inset / el);
    if (j === rows) rim[i] = k / o;
    const [x, y] = at(a, k), g = hG(x, y), yt = top + nz(s, 1.7) * H * 0.045, h = j === 0 ? g - 4 : g + (yt - g) * t;
    const cleft = clamp((1 - br * vis) * bc.d * 0.75 + (1 - fr) * 0.4 * fc.d, 0, 1);
    put(x, y, h, s * uRep, h / 74, [t, cleft, bc.tone, land, 0]);
  }
  function bc0(t) { return Math.sin(t * 3.1 + seed) * 0.004; } // (the buttresses sway a little on their way up)
  for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) { const a = b0 + j * N + i, b = b0 + j * N + (i + 1) % N, d = a + N, e = b + N; out.idx.push(a, d, b, b, d, e); }
  // the top: rings in to the middle
  const rings = clamp(Math.round(rad / (ds * 2)), 3, 20), last = b0 + rows * N;
  const soft = new Float32Array(N), sw = Math.round(N / 14); for (let i = 0; i < N; i++) { let v = 0; for (let o = -sw; o <= sw; o++) v += rim[(i + o + N) % N]; soft[i] = v / (2 * sw + 1); } // (inside the brow the clefts are gone)
  for (let q = 1; q <= rings; q++) for (let i = 0; i < N; i++) {
    const s = i / N, a = s * 6.283185, f = 1 - q / rings, k = wob(p, a) * (q === 1 ? Math.min(rim[i], soft[i]) * 0.93 * Math.min(1, f + 1 / rings) : soft[i] * f), [x, y] = at(a, k);
    const h = top + nz(s, 1.7) * H * 0.045 * Math.pow(f, 6) + (1 - f * f) * Math.min(4.5, rad * 0.09) + (Math.sin(x * 0.13 + seed) * Math.cos(y * 0.11 - seed) + 0.5 * Math.sin(x * 0.27 - y * 0.21 + seed)) * 0.9 * (1 - f) * Math.min(1, f * 3 + 0.2);
    put(x, y, h, s * uRep, h / 74, [1, 0, 0.6, land, 1]);
  }
  for (let q = 0; q < rings; q++) { const r0 = last + q * N; for (let i = 0; i < N; i++) { const a = r0 + i, b = r0 + (i + 1) % N, d = a + N, e = b + N; out.idx.push(a, d, b, b, d, e); } }
}

// looks per land: rock dark .. light, the clefts, a second band of rock (strata: how strong), what grows or lies on top, the
// sand and scree at the foot; hang: how far the green (or snow) hangs down the cliffs
const LOOK = {
  human: { step: 0.35, rock: ['#5d5143', '#a08a6c'], cleft: '#2e2822', band: ['#8a7252', 0.35], top: ['#5f7f36', '#869c46'], foot: '#a8926a', hang: 0.36, ledge: 0.5 },
  elf: { step: 0.25, rock: ['#4f5548', '#93967f'], cleft: '#262c26', band: ['#6f7a64', 0.3], top: ['#437a31', '#79a850'], foot: '#8c8a6a', hang: 0.55, ledge: 0.42 },
  dwarf: { step: 0.32, rock: ['#4d545d', '#949ba3'], cleft: '#262b33', band: ['#6d757e', 0.35], top: ['#cfd9e0', '#eef2f5'], foot: '#9aa1a6', hang: 0.3, ledge: 0.4 },
  orc: { step: 0.8, rock: ['#6b3a28', '#b87350'], cleft: '#2c1a14', band: ['#d09a68', 0.7], top: ['#8f7548', '#a98c58'], foot: '#a0714c', hang: 0.12, ledge: 0.62 }
};
const LANDS = Object.keys(LOOK), toLin = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }, LIN = {};
for (const k of LANDS) { const l = LOOK[k]; LIN[k] = { rock: l.rock.map(toLin), cleft: toLin(l.cleft), band: [toLin(l.band[0]), l.band[1]], top: l.top.map(toLin), foot: toLin(l.foot), hang: l.hang, ledge: l.ledge }; }

function paint(bin, geo, nz) { // colours from the shape: needs the normals
  const n = bin.tag.length, nor = geo.attributes.normal.array, pos = bin.pos, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const [t, cleft, tone, li, onTop] = bin.tag[i], L = LIN[LANDS[li]] || LIN.human, x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], up = nor[i * 3 + 1];
    const v = nz(x * 0.045, z * 0.045 + y * 0.02), w = nz(x * 0.16 + 9, z * 0.16 + y * 0.05), b = nz(3.7, y * 0.13 + v * 0.7);
    let c = mixA(L.rock[0], L.rock[1], clamp(0.12 + tone * 0.42 + t * 0.26 + v * 0.3, 0, 1));
    c = mixA(c, L.band[0], L.band[1] * sstep((b - 0.05) / 0.35));                 // strata
    c = mixA(c, L.cleft, clamp(cleft * 1.05, 0, 0.86));                            // shade in the clefts
    c = mixA(c, L.foot, sstep((0.17 + w * 0.1 - t) / 0.16) * 0.72);                // sand and scree against the foot
    const green = mixA(L.top[0], L.top[1], clamp(0.5 + v * 0.8 + w * 0.4, 0, 1));
    const hang = sstep((t - (1 - L.hang * (0.45 + 0.9 * clamp(v + 0.4, 0, 1)))) / 0.16) * (1 - cleft * 0.4) * 0.75; // hanging over the brow
    const lie = sstep((up - L.ledge) / 0.22) * (onTop || t > 0.93 ? 1 : (t > 0.1 ? 0.95 : 0.3) * sstep((w + 0.2) / 0.45));                // on the ledges and the top
    c = mixA(c, green, clamp(Math.max(hang * (0.35 + 0.65 * sstep((w + 0.35) / 0.5)), lie), 0, 1) * (onTop ? 1 : 0.94));
    if (onTop) c = mixA(c, L.rock[1], sstep((w - 0.32) / 0.18) * 0.7);             // bare rock showing through
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  geo.setAttribute('gcol', new THREE.BufferAttribute(col, 3));
}

export function createMountains(grp, ctx) { // ctx: { noise, detail (textures), X, Z }
  let mat = null, cliff = null, meshes = [];
  function material() {
    if (mat) return mat;
    const m = mat = new LitMaterial({ roughness: 0.97, metalness: 0 }), wp = positionWorld, q = uv(), up = smoothstep(0.45, 0.8, normalWorld.y);
    // on the cliffs the chiselled face of the rock with a few long streaks down it, on what faces up the ground's own grain
    const face = texture(cliff || (cliff = cliffTexture()), q), s0 = texture(ctx.noise, vec2(q.x.mul(1.7), q.y.mul(0.22))), g0 = texture(ctx.detail, wp.xz.mul(1 / 17)), g1 = texture(ctx.noise, wp.xz.mul(1 / 34));
    const wall = face.r.mul(0.95).add(0.52).mul(face.g.mul(0.5).add(0.5)).mul(s0.g.mul(0.3).add(0.85)).mul(face.b.mul(0.16).add(0.92)), flat = g0.r.mul(0.3).add(g0.g.mul(0.14)).add(g1.g.mul(0.24)).add(0.68);
    m.colorNode = fogged(attribute('gcol', 'vec3').mul(mix(wall, flat, up)), seenAt(wp));
    return m;
  }
  function clear() { for (const m of meshes) { grp.remove(m); m.geometry.dispose(); } meshes = []; }
  // list: [{ p, H, hG, seed, land (name), ds }]; binned across the map so what is off screen is not drawn
  function build(list, nz) {
    clear(); const bins = new Map();
    for (const e of list) { const k = Math.floor(e.p.x / 460) + (e.far ? 'f' : ''); if (!bins.has(k)) bins.set(k, Bin()); stack(bins.get(k), e.p, e.H, e.hG, e.seed, Math.max(0, LANDS.indexOf(e.land)), e.ds, ctx.X, ctx.Z, (LOOK[e.land] || LOOK.human).step); }
    for (const b of bins.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(b.uv), 2));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(b.idx), 1)); g.computeVertexNormals(); g.computeBoundingSphere(); paint(b, g, nz);
      const m = new THREE.Mesh(g, material()); m.castShadow = m.receiveShadow = true; grp.add(m); meshes.push(m);
    }
  }
  return { build, clear, tris: () => meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0) };
}
// how high the drawn rock stands above y = 0 at (x, y), or -1 outside it
export function stackTop(e, q) { return q >= 1 ? -1 : e.gc + e.H * steep(q); }
