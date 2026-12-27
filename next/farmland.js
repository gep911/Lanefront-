// Lanefront "next" renderer: the farms, villages and ruins of a map as places people live in. The sim says where fields, houses, field
// walls and ruins are (terrain.js); this lays out what belongs round them and draws it (farmkit.js, farmatlas.js):
//   farms     rows of standing corn over furrowed earth, a cart lane from the gate, a corner already cut with its stooks, hedges, dry
//             stone walls and fences on the sim's field walls
//   villages  trodden ways from door to door (found over the land like water), a square, kitchen gardens, woodpiles, washing, lamps (village.js),
//             and what people have put on their houses (homes.js)
//   ruins     broken walls sunk in rubble and ivy (ruins.js)
// View only: nothing here is known to the sim. What a blast can break has its entry in wreckables.js; field walls follow the sim's
// own cells; crops are flattened by shells and by heavy vehicles.
import * as THREE from 'three/webgpu';
import { texture, attribute, positionWorld, vec2, vec3, mix, smoothstep } from 'three/tsl';
import { LitMaterial, laid } from './light.js';
import { Pool, STRIDE, seenAt, fogged } from './rig.js';
import { rng, col } from './kit.js';
import * as K from './farmkit.js';
import { KINDS } from './wreckables.js';
import { buildVillages } from './village.js';
import * as RU from './ruins.js';
import { createWarWorks } from './warworks.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const mix3 = K.mix3, mul = K.mul;
// small plants: gone at a blow, no wreckage
const PLANT = { ...KINDS.hedge, name: 'hedge', hp: 60, left: 0, deb: null };

// each land's bare earth: ridge and furrow of a ploughed field, a trodden way and its ruts, the dark ground close to a wall
const EARTH = {
  human: { top: col('#8c6f46'), low: col('#4b3822'), way: col('#968468'), rut: col('#574731'), wall: col('#5d4c32'), straw: col('#bfa976') },
  elf: { top: col('#7f6c48'), low: col('#43361f'), way: col('#988d75'), rut: col('#5b533e'), wall: col('#565139'), straw: col('#bcaa76') },
  dwarf: { top: col('#7d756a'), low: col('#474440'), way: col('#a5a29a'), rut: col('#5f5a52'), wall: col('#5b5a57'), straw: col('#b9ac88') },
  orc: { top: col('#80593a'), low: col('#452e1e'), way: col('#8b6a4b'), rut: col('#523824'), wall: col('#513521'), straw: col('#a78553') }
};
const CROP_TINT = { // how each land's crops look: [standing corn from .. to, its greener places]
  human: [[0.97, 0.98, 0.92], [0.95, 0.9, 0.74], [0.84, 0.93, 0.6]], elf: [[0.95, 0.98, 0.9], [0.94, 0.91, 0.77], [0.77, 0.96, 0.62]], dwarf: [[0.9, 0.88, 0.86], [0.8, 0.78, 0.76], [0.72, 0.78, 0.68]], orc: [[0.86, 0.66, 0.46], [0.7, 0.52, 0.38], [0.66, 0.6, 0.38]]
};

// ---------------------------------------------------------------- thin sheets of earth that lie on the ground
class Sheets {
  constructor(hT) { this.hT = hT; this.p = []; this.c = []; this.i = []; this.l = []; }
  v(x, y, lift, c, a) { this.p.push(x, this.hT(x, y) + lift, y); this.l.push(lift); this.c.push(c[0], c[1], c[2], a); return this.l.length - 1; }
  // nu x nv squares over at(u, v) -> [x, y, lift, colour, how much of it shows 0..1]
  grid(nu, nv, at) {
    const id = [], A = [], P = this.p; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const q = at(i / nu, j / nv); A.push(q[4]); id.push(this.v(...q)); }
    const rise = new Float32Array(id.length), over = (a, b) => { if (A[a] + A[b] <= 0) return; const p = id[a] * 3, q = id[b] * 3; let d = 0; for (const t of [0.25, 0.5, 0.75]) d = Math.max(d, this.hT(lerp(P[p], P[q], t), lerp(P[p + 2], P[q + 2], t)) + 0.08 - lerp(P[p + 1], P[q + 1], t)); if (d > 0) { rise[a] = Math.max(rise[a], d); rise[b] = Math.max(rise[b], d); } }; // (where the ground bulges between two corners they are raised over it)
    for (let j = 0, k = 0; j <= nv; j++) for (let i = 0; i <= nu; i++, k++) { if (i < nu) over(k, k + 1); if (j < nv) { over(k, k + nu + 1); if (i) over(k, k + nu); } } rise.forEach((d, k) => { if (d) { P[id[k] * 3 + 1] += d; this.l[id[k]] += d; } });
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; if (A[a] + A[b] + A[c] + A[d] <= 0) continue; const o = id[a] * 3, q = id[b] * 3, r = id[c] * 3, up = (P[r + 2] - P[o + 2]) * (P[q] - P[o]) - (P[r] - P[o]) * (P[q + 2] - P[o + 2]) + (P[id[d] * 3 + 2] - P[q + 2]) * (P[id[d] * 3] - P[r]) * 1e-6; if (up >= 0) this.i.push(id[a], id[c], id[b], id[b], id[c], id[d]); else this.i.push(id[a], id[b], id[c], id[b], id[d], id[c]); } // (every face looks up)
  }
  // a round patch, r across to its ragged rim; at(q, a) -> [lift, colour, show] by the share of the way out
  disc(x, y, r, at, seg = 26, rings = [0, 0.3, 0.55, 0.75, 0.9, 1.05, 1.22], wob = 0.12, seed = 1) {
    const R = rng(seed * 97 + 5), p1 = R() * TAU, p2 = R() * TAU, w = a => 1 + wob * Math.sin(a * 2 + p1) + wob * 0.8 * Math.sin(a * 3 + p2);
    this.grid(seg, rings.length - 1, (u, v) => { const q = rings[Math.round(v * (rings.length - 1))], a = u * TAU, k = r * q * w(a), [l, c, s] = at(q, a); return [x + Math.cos(a) * k, y + Math.sin(a) * k, l, c, s]; });
  }
  // a way along the points of a line, w wide; at(t, s) -> [lift, colour, show]: t along it 0..1, s across it -1..1 (its rim) and beyond
  way(pts, w, at, across = [-1.7, -1.1, -0.72, -0.4, 0, 0.4, 0.72, 1.1, 1.7]) {
    const n = pts.length; if (n < 2) return; const D = [0]; for (let i = 1; i < n; i++) D.push(D[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.grid(across.length - 1, n - 1, (u, v) => { const i = Math.round(v * (n - 1)), a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, s = across[Math.round(u * (across.length - 1))], ww = w * (pts[i][2] || 1) / 2, [lift, c, k] = at(D[i] / D[n - 1], s, D[i]); return [pts[i][0] - (b[1] - a[1]) / l * s * ww, pts[i][1] + (b[0] - a[0]) / l * s * ww, lift, c, k]; });
  }
}
// trodden earth close to, 512 x 512, seen 56 px across: R how light, G where a stone lies, B and A how steep it is along x and z. Small stones
// pressed into it, crumbs, a few cracks and straws; painted once, in code
let earthTex = null;
function earthTexture() {
  if (earthTex) return earthTex; const n = 512, R = rng(4177), H = new Float32Array(n * n), T = new Float32Array(n * n).fill(0.5), G = new Uint8Array(n * n), d = new Uint8Array(n * n * 4), at = (x, y) => ((y % n + n) % n) * n + ((x % n + n) % n);
  const wave = (k, a) => { const g = Array.from({ length: k * k }, R), q = (i, j) => g[(j % k) * k + i % k]; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n * k, v = y / n * k, i = u | 0, j = v | 0, s = sstep(u - i), t = sstep(v - j), w = lerp(lerp(q(i, j), q(i + 1, j), s), lerp(q(i, j + 1), q(i + 1, j + 1), s), t) - 0.5; H[y * n + x] += w * a; T[y * n + x] += w * a * 0.09; } };
  wave(10, 1.6); wave(26, 1.3); wave(64, 1); wave(150, 0.8);
  for (let i = 0; i < 1000; i++) { // crumbs and stones: domes, darker where they meet the ground
    const big = i < 22, r0 = big ? 5 + R() * 5 : 1.6 + R() * R() * 4.4, cx = R() * n, cy = R() * n, a = R() * 3.14, e = 0.62 + R() * 0.38, tone = (R() - 0.42) * (big ? 0.3 : 0.24), stone = big || R() < 0.2, h = r0 * (big ? 0.42 : 0.5), c = Math.cos(a), s = Math.sin(a), m = Math.ceil(r0 * 1.35);
    for (let y = -m; y <= m; y++) for (let x = -m; x <= m; x++) { const u = (x * c + y * s) / r0, v = (-x * s + y * c) / (r0 * e), q = Math.hypot(u, v) + 0.1 * Math.sin(Math.atan2(v, u) * 5 + i); if (q > 1.3) continue; const k = at(Math.round(cx) + x, Math.round(cy) + y); if (q < 1) { H[k] += h * Math.sqrt(1 - q * q) * 0.8; T[k] = 0.5 + tone + 0.12 * (1 - q); if (stone) G[k] = 255; } else T[k] -= 0.16 * (1 - (q - 1) / 0.3); }
  }
  for (let i = 0; i < 46; i++) { let x = R() * n, y = R() * n, a = R() * 6.28; const l = 12 + R() * 34, straw = i > 22; for (let k = 0; k < l; k++) { a += (R() - 0.5) * (straw ? 0.05 : 0.7); x += Math.cos(a); y += Math.sin(a); const q = at(Math.round(x), Math.round(y)); if (straw) { T[q] = 0.86; H[q] += 0.5; } else { T[q] -= 0.2; H[q] -= 1; } } }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = y * n + x, q = k * 4; d[q] = clamp(T[k], 0, 1) * 255; d[q + 1] = G[k]; d[q + 2] = clamp(0.5 + (H[at(x + 1, y)] - H[at(x - 1, y)]) * 0.16, 0, 1) * 255; d[q + 3] = clamp(0.5 + (H[at(x, y + 1)] - H[at(x, y - 1)]) * 0.16, 0, 1) * 255; }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return (earthTex = t);
}
function sheetMaterial(noise, detail) { // like the ground it lies on (world.js groundMaterial), its rim bitten where the grass grows in
  const m = laid(new LitMaterial({ roughness: 0.96, metalness: 0 })); m.drinks = 0.7; m.sheen = 0.45;
  const sc = attribute('scol', 'vec4'), wp = positionWorld, n0 = texture(noise, wp.xz.mul(1 / 160)), n1 = texture(noise, wp.xz.mul(1 / 22)), n2 = texture(detail, wp.xz.mul(1 / 14)), n4 = texture(detail, wp.zx.mul(1 / 6.1).add(0.13)), e0 = texture(earthTexture(), wp.xz.mul(1 / 56)), e1 = texture(earthTexture(), wp.zx.mul(1 / 31).add(0.37));
  const pale = smoothstep(0.06, 0.24, sc.x); // (a way is stonier than a dug bed)
  const grain = n0.r.mul(0.3).add(n1.g.mul(0.18)).add(0.76).mul(e0.r.mul(1.05).add(0.475)).mul(e1.r.mul(0.5).add(0.75));
  const hue = mix(vec3(1.05, 1.0, 0.88), vec3(0.95, 1.02, 1.05), smoothstep(0.3, 0.7, texture(noise, wp.xz.mul(1 / 410).add(0.21)).r));
  m.colorNode = fogged(mix(sc.xyz.mul(hue), vec3(0.37, 0.31, 0.225), e0.g.mul(0.6).mul(pale.mul(0.75).add(0.25))).mul(grain), seenAt(wp));
  m.relief = vec2(e0.b, e0.a).sub(0.5).mul(0.85).add(vec2(e1.a, e1.b).sub(0.5).mul(0.35)); // (so a low sun picks out every stone and crumb)
  const rag = n2.r.mul(0.42).add(n4.r.mul(0.38)).add(n1.g.mul(0.2)).sub(0.5).add(e0.r.sub(0.5).mul(0.35));
  m.opacityNode = smoothstep(0.38, 0.6, sc.w.add(rag.mul(1.5).mul(sc.w.mul(sc.w.oneMinus()).mul(4)))).mul(0.98);
  return m;
}

// w: { grp, S, TR, X, Z, hG, hS, landOf(map, x, y), wrecks, tint (stone debris by land), noise, detail, GD, MARGIN,
//   house(h) -> its model as it stands { key, raw, split, size, sc, y } or null, prop(land, key) -> { key, w, d } of a yard prop's model or null, yardKeys(land),
//   hasRuin(land): is there a model of a ruin for it }
export function createFarmland(w) {
  const { grp, S, TR, X, Z, hG, hS, wrecks } = w, { GD, MARGIN } = w;
  let places = [], homes = new Map(), yard = [], drawn = new Set(), sheet = null, sheetMat = null, crops = [], cropsOf = null, cropPools = {}, cropDirty = false, walls = [], fields = [], bareG = null, bnx = 0, dugAt = [], scars = [], todo = [], crushT = 0;
  const BC = 3, BLOCK = 128; // the cells of the bare-ground map (px), corners of a sheet looked at together

  // the ground exactly as its mesh shows it (two triangles a square), so a thin sheet neither sinks in nor floats
  const hT = (x, y) => {
    const i = Math.floor(clamp(x, 0, S.W - 0.01) / GD), j = Math.floor((clamp(y, -MARGIN, S.H + MARGIN - 0.01) + MARGIN) / GD), tx = x / GD - i, ty = (y + MARGIN) / GD - j, at = (a, b) => hG((i + a) * GD, (j + b) * GD - MARGIN);
    if (tx + ty <= 1) { const a = at(0, 0); return a + (at(1, 0) - a) * tx + (at(0, 1) - a) * ty; } const d = at(1, 1); return d + (at(0, 1) - d) * (1 - tx) + (at(1, 0) - d) * (1 - ty);
  };
  const hAt = (a, e) => hS(a + S.W / 2, e + S.MID); // (the ground under a spot of the world)
  // the land before the battle: felled woods and dried-up ponds count as what they were (typeWas), the heights are those of the map's first
  // build (hWas). What stands where is worked out on that and never on the land as it is now, or scenery built anew in the middle of a
  // battle (a new graphics level, models that come late) would stand elsewhere. Only how high a thing stands follows hS
  const typeWas = (map, x, y) => { const t = TR.typeAt(map, x, y); return t === TR.STUMPS ? TR.WOODS : t === TR.MUD ? TR.WATER : t; };
  let H0 = null, h0of = null, hnx = 0; const hWas = (x, y) => { const u = clamp(x, 0, S.W) / GD, v = (clamp(y, -MARGIN, S.H + MARGIN) + MARGIN) / GD, i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * hnx + i; return (H0[k] * (1 - a) + H0[k + 1] * a) * (1 - b) + (H0[k + hnx] * (1 - a) + H0[k + hnx + 1] * a) * b; };
  function firstSight(map) { if (h0of === map) return; h0of = map; scars = []; hnx = Math.ceil(S.W / GD) + 2; const n = Math.ceil((S.H + 2 * MARGIN) / GD) + 2; H0 = new Float32Array(hnx * n); for (let j = 0; j < n; j++) for (let i = 0; i < hnx; i++) H0[j * hnx + i] = hS(i * GD, j * GD - MARGIN); }
  const bareMark = (x, y, r) => { if (!bareG) return; for (let j = Math.floor((y - r + MARGIN) / BC); j <= (y + r + MARGIN) / BC; j++) for (let i = Math.floor((x - r) / BC); i <= (x + r) / BC; i++) if (i >= 0 && i < bnx && j >= 0 && Math.hypot((i + 0.5) * BC - x, (j + 0.5) * BC - MARGIN - y) < r + 1) bareG[j * bnx + i] = 1; };
  const bare = (x, y) => !!bareG && !!bareG[Math.floor((y + MARGIN) / BC) * bnx + Math.floor(x / BC)];

  // a farm, a village, a ruin: things are put into it. All of them in the same land share one mesh, so one draw call (its few ten thousand
  // triangles cost less than a draw call for each); when all is there, that becomes a mesh and what can break is made known to wreckables.js
  let lands = new Map(), later = [];
  function open(name, x, y, land, seed) {
    let p = lands.get(land); if (!p) { p = new K.Place(land, seed, K.LOOK[land]); lands.set(land, p); p.at = [x, y]; p.land = land; p.sites = []; }
    p.b.R = rng(seed); p.sites.push([name, p.b.i.length]);
    // fn draws the thing about its own foot. o: kind (what it breaks like; none: it cannot), id, hw, hd (its footprint), s, dy
    p.put = (gx, gy, yaw, fn, o = {}) => { const i = p.thing(X(gx), hS(gx, gy) + (o.dy || 0), Z(gy), yaw, o.s || 1, fn), s = o.s || 1; if (o.kind) later.push([o.id || name + ':' + i, o.kind, p, i, gx, gy, yaw, (o.hw || 2) * s, (o.hd || o.hw || 2) * s, s]); return i; };
    return p;
  }
  function raise() {
    const tops = later.map(l => l[2].top(l[3])); for (const p of lands.values()) { const [x, y] = p.at; p.sites = p.sites.map(([n, i], k) => n + ' ' + ((k + 1 < p.sites.length ? p.sites[k + 1][1] : p.b.i.length) - i) / 3); if (p.mesh(grp, X(x), hS(x, y), Z(y))) { places.push(p); p.settle(hAt); } }
    later.forEach(([id, kind, p, i, gx, gy, yaw, hw, hd, s], k) => { if (p.live) wrecks.add(id, kind, p, i, gx, gy, -yaw, hw, hd, tops[k], { scale: s, tint: w.tint[p.land] }); }); lands = new Map(); later = [];
  }

  // ---------------------------------------------------------------- field walls: each one thing of its place, drawn again when it is hit
  const wallRun = (map, wl) => { const L = Math.hypot(wl.x1 - wl.x0, wl.y1 - wl.y0), ux = (wl.x1 - wl.x0) / L, uy = (wl.y1 - wl.y0) / L, y0 = hS(wl.x0, wl.y0); return { L, yaw: -Math.atan2(uy, ux), gy: (t, z = 0) => hS(wl.x0 + ux * t - uy * z, wl.y0 + uy * t + ux * z) - y0, broken: t => map.type[TR.cellOf(map, wl.x0 + ux * t, wl.y0 + uy * t)] !== TR.WALL,
    off: t => { const x = wl.x0 + ux * t, y = wl.y0 + uy * t; return map.type[TR.cellOf(map, x, y)] === TR.MOUNT || hS(x, y) - hG(x, y) > 4; } }; }; // (off: rock stands there, the wall ends at its foot)
  const wallSig = (map, wl) => wl.cells.map(c => map.type[c] === TR.WALL ? 1 : 0).join('');
  const wallDraw = (map, wl, land) => b => { const r = wallRun(map, wl); (wl.kind === 'stone' ? K.stoneWall : wl.kind === 'hedge' && land !== 'dwarf' ? K.hedge : wl.kind === 'hedge' ? K.stoneWall : K.fence)(b, r.L, r.gy, r.broken, land, { off: r.off }); };
  function putWall(map, p, wl) { const seed = (wl.id + 1) * 4241 + 3, land = w.landOf(map, wl.x0, wl.y0), fn = wallDraw(map, wl, land), r = wallRun(map, wl); p.b.R = rng(seed); const i = p.put(wl.x0, wl.y0, r.yaw, fn); walls.push({ wl, p, i, seed, fn, sig: wallSig(map, wl) }); }
  // which of them have to be drawn again: a stretch was knocked down, or the ground beside them dug up. One a frame (a long hedge takes a few ms)
  const again = q => { if (!todo.includes(q)) todo.push(q); };
  function knock(map) { for (const q of walls) { const s = wallSig(map, q.wl); if (s !== q.sig) { q.sig = s; again(q); } } }
  function mend() { const q = todo.shift(); if (!q) return; q.p.a[q.i * STRIDE + 1] = hS(q.wl.x0, q.wl.y0); q.p.redraw(q.i, q.fn, q.seed); }

  // ---------------------------------------------------------------- farms
  // a field's own frame: lx along its width, ly along its depth; its walls, gate and open side read off the sim's walls
  function fieldOf(map, f, n) {
    const c = Math.cos(f.rot), s = Math.sin(f.rot), F = { f, n, W2: f.w / 2, D2: f.d / 2, land: w.landOf(map, f.x, f.y), R: rng(((f.x * 7 + f.y * 13) | 0) + 11), walls: [], side: { n: [], s: [], w: [], e: [] } };
    F.to = (x, y) => { const dx = x - f.x, dy = y - f.y; return [dx * c + dy * s, -dx * s + dy * c]; }; F.at = (lx, ly) => [f.x + lx * c - ly * s, f.y + lx * s + ly * c];
    { const p1 = F.R() * 9, p2 = F.R() * 9, p3 = F.R() * 9; F.bend = (lx, ly) => (2.4 * Math.sin(lx * 0.048 + p1) + 1 * Math.sin(lx * 0.115 + p2)) * clamp((F.D2 - Math.abs(ly) - 2) / 14, 0, 1); F.rag = (lx, ly) => 1.3 + 1.1 * Math.sin((lx + ly) * 0.23 + p1) + 0.9 * Math.sin((lx - ly) * 0.47 + p3) + 0.6 * Math.sin(lx * 0.9 + ly * 0.7 + p2); } // (its rows go with the lie of the land; how far in its rim is eaten away)
    for (const wl of map.walls) { const a = F.to(wl.x0, wl.y0), b = F.to(wl.x1, wl.y1); if (Math.max(Math.abs(a[0]), Math.abs(b[0])) > F.W2 + 4 || Math.max(Math.abs(a[1]), Math.abs(b[1])) > F.D2 + 4) continue; F.walls.push(wl); if (Math.abs(a[1] - b[1]) < 4) F.side[a[1] < 0 ? 'n' : 's'].push([Math.min(a[0], b[0]), Math.max(a[0], b[0])]); else F.side[a[0] < 0 ? 'w' : 'e'].push([Math.min(a[1], b[1]), Math.max(a[1], b[1])]); }
    F.open = ['e', 's', 'n', 'w'].find(k => !F.side[k].length) || null; F.gate = null;
    for (const k of 'nswe') if (F.side[k].length === 2) { const [p, q] = F.side[k].sort((a, b) => a[0] - b[0]); F.gate = { side: k, m: (p[1] + q[0]) / 2, w: q[0] - p[1] }; }
    const edge = (k, m, out) => k === 'n' ? [m, -F.D2 - out] : k === 's' ? [m, F.D2 + out] : k === 'w' ? [-F.W2 - out, m] : [F.W2 + out, m], flip = { n: 's', s: 'n', e: 'w', w: 'e' };
    // the lane: in by the gate, out over the open side (no gate: right through from the open side)
    const from = F.gate ? F.gate.side : flip[F.open || 'e'], to = F.open && F.open !== from ? F.open : flip[from], m0 = F.gate ? F.gate.m : F.R() * 10 - 5, half = k => 'ns'.includes(k) ? F.W2 : F.D2, m1 = half(to) * (F.R() * 0.24 - 0.12), P0 = edge(from, m0, 11), G = edge(from, m0, -5), P2 = edge(to, m1, 11), turn = 'ns'.includes(from) !== 'ns'.includes(to), Q = turn ? ('ns'.includes(from) ? [m0, m1] : [m1, m0]) : [(G[0] + P2[0]) / 2 + ('ns'.includes(from) ? 7 : 0), (G[1] + P2[1]) / 2 + ('ns'.includes(from) ? 0 : 7)];
    F.lane = [P0, edge(from, m0, 5), edge(from, m0, 0)]; for (let i = 0; i <= 20; i++) { const t = i / 20, u = 1 - t; F.lane.push([G[0] * u * u + Q[0] * 2 * u * t + P2[0] * t * t, G[1] * u * u + Q[1] * 2 * u * t + P2[1] * t * t]); }
    F.lw = 3; // (half its width)
    // the cut corner: between the gate's side and the open one (or a strip along the open side)
    const K0 = turn ? [to === 'e' ? F.W2 : to === 'w' ? -F.W2 : from === 'e' ? F.W2 : -F.W2, from === 'n' ? -F.D2 : from === 's' ? F.D2 : to === 'n' ? -F.D2 : F.D2] : null; F.corner = K0;
    const poly = K0 ? [...F.lane.slice(2), [K0[0] * 1.3, K0[1] * 1.3]] : null;
    F.cut = (x, y) => { if (!poly) { const d = to === 'e' ? F.W2 - x : to === 'w' ? F.W2 + x : to === 's' ? F.D2 - y : F.D2 + y; return d < half(flip[to] === 'n' || flip[to] === 's' ? 'e' : 'n') * 0.5; } let q = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) q = !q; } return q; };
    F.off = (x, y) => { let d = 1e9, sg = 0; for (let i = 0; i + 1 < F.lane.length; i++) { const a = F.lane[i], b = F.lane[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], t = clamp(((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy || 1), 0, 1), q = Math.hypot(x - a[0] - vx * t, y - a[1] - vy * t); if (q < d) { d = q; sg = Math.sign(vx * (y - a[1]) - vy * (x - a[0])) || 1; } } return d * sg; }; // (how far off the lane's middle, + to its right)
    F.inset = (x, y) => Math.min(F.W2 - Math.abs(x) + (F.open && 'we'.includes(F.open) && (F.open === 'e') === (x > 0) ? 2 : 0), F.D2 - Math.abs(y) + (F.open && 'ns'.includes(F.open) && (F.open === 's') === (y > 0) ? 2 : 0)); // (how far in from the field's rim)
    return F;
  }
  const ROW = { wheat: 3.1, corn: 4.5, pumpkin: 7, cabbage: 4.4 }, RIDGE = { wheat: 0.3, corn: 0.75, pumpkin: 1.05, cabbage: 0.8 };
  function plant(F) { // the crop, row by row
    const { f, R } = F, k = f.crop, row = ROW[k], T = CROP_TINT[F.land], p1 = R() * 9, p2 = R() * 9, out = [], fade = (x, y) => Math.sin(x * 0.11 + p1) * Math.cos(y * 0.13 + p2) + 0.5 * Math.sin(x * 0.27 - y * 0.21 + p1);
    const lodge = k === 'wheat' ? [[lerp(-F.W2, F.W2, 0.2 + R() * 0.25), lerp(-F.D2, F.D2, 0.55 + R() * 0.25), 6 + R() * 4, 4 + R() * 2.5], [lerp(-F.W2, F.W2, 0.6 + R() * 0.3), lerp(-F.D2, F.D2, 0.7 + R() * 0.15), 5 + R() * 3, 3 + R() * 2]] : [], windYaw = R() * TAU;
    F.crow = (() => { for (let i = 0; i < 60; i++) { const x = (R() - 0.5) * f.w * 0.6, y = (R() - 0.5) * f.d * 0.6; if (!F.cut(x, y) && Math.abs(F.off(x, y)) > 8 && F.inset(x, y) > 9) return [x, y]; } return null; })();
    const put = (lx, ly, kind, s, yaw, tint, fall = 0) => { const [x, y] = F.at(lx, ly + F.bend(lx, ly)); out.push({ x, y, kind, rot: yaw - f.rot, s, ch: 0, fall, tint, farm: F.n, dy: 0 }); };
    let ri = 0; for (let ly = -F.D2 + 4.2 + row * 0.3; ly < F.D2 - 2; ly += row, ri++) {
      const step = k === 'wheat' ? 1.95 : k === 'corn' ? 2.5 : k === 'pumpkin' ? 3.3 : 3.5, tram = k === 'wheat' && ri % 9 === 4;
      for (let lx = -F.W2 + 3.6 + R() * step; lx < F.W2 - 1.6; lx += step * (0.86 + R() * 0.28)) {
        const x = lx, y = ly + (R() - 0.5) * (k === 'pumpkin' ? 1.4 : k === 'wheat' ? 1.1 : 0.5), ins = F.inset(x, y) - Math.max(0, F.rag(x, y)) * 0.8, off = Math.abs(F.off(x, y + F.bend(x, y))); if (ins < 3.7 || off < F.lw + (k === 'pumpkin' ? 1.7 : 0.9) || (F.crow && Math.hypot(x - F.crow[0], y - F.crow[1]) < 3.4)) continue;
        const cut = F.cut(x, y), g = fade(x, y), tn = mix3(mix3(T[0], T[1], clamp(0.5 - g * 0.5 + (R() - 0.5) * 0.7, 0, 1)), T[2], clamp(g * 0.6 - 0.2, 0, 0.62)), sh = 0.86 + R() * 0.2, tint = mul(tn, sh);
        if (k === 'wheat') {
          if (cut) { if (R() < 0.94) put(x, y, 'stubble', 0.86 + R() * 0.24, (R() - 0.5) * 0.24 + (R() < 0.5 ? Math.PI : 0), mul(T[0], 0.95 + R() * 0.1)); continue; }
          if (tram && R() < 0.94) continue; const rim = ins < 5.6 || off < 4.8 || ri % 9 === 3 || ri % 9 === 5; let fall = R() * 0.06, yaw = ((R() * 4) | 0) * Math.PI / 2 + (R() - 0.5) * 0.7; for (const [a, b, rx, ry] of lodge) { const q = Math.hypot((x - a) / rx, (y - b) / ry); if (q < 1) { fall = 0.74 * sstep((1 - q) * 2.4); yaw = windYaw + (R() - 0.5) * 0.6 + q * 1.4; } }
          put(x, y, 'wheat', (0.88 + R() * 0.2) * (0.92 + 0.13 * g) * (ins < 5 || off < 4.6 ? 0.86 : 1), yaw, rim ? mul(mix3(tint, [1, 1.02, 1.08], 0.6), 1.04) : fall > 0.3 ? mul(tint, 0.95) : tint, fall);
        } else if (k === 'corn') { if (cut) { if (R() < 0.3) put(x, y, 'cabbage', 0.8 + R() * 0.4, R() * TAU, mul(T[0], 0.95)); else if (R() < 0.8) put(x, y, 'stubble', 0.6 + R() * 0.2, R() * TAU, mul(T[0], 0.85)); continue; } put(x, y, 'corn', (0.84 + R() * 0.3) * (ins < 6 ? 0.88 : 1), R() * TAU, tint, R() * 0.05); }
        else if (k === 'pumpkin') { const q = R(); if (cut && q < 0.55) continue; put(x, y, q < 0.3 ? 'pumpkin' : 'vine', 0.8 + R() * 0.42, R() * TAU, tint); }
        else { const red = (Math.floor(ri / 2) + (cut ? 1 : 0)) % 3 === 1; if (R() < (cut ? 0.35 : 0.06)) continue; put(x, y, red ? 'cabbage2' : 'cabbage', 0.82 + R() * 0.36, R() * TAU, tint); }
      }
    }
    return out;
  }
  function fieldSheet(sh, F) { // ridge and furrow under the crop, the lane with its two ruts, a ragged rim under the hedges
    const { f } = F, E = EARTH[F.land], row = ROW[f.crop], H = RIDGE[f.crop], y0 = -F.D2 + 4.2 + row * 0.3, ov = 8, nv = Math.round((f.d + ov * 2) / (row / 4)), nu = Math.round((f.w + ov * 2) / 2.7), p1 = F.n * 2.1;
    const strawy = f.crop === 'wheat';
    sh.grid(nu, nv, (u, v) => {
      const lx = lerp(-F.W2 - ov, F.W2 + ov, u), ly = lerp(-F.D2 - ov, F.D2 + ov, v), by = ly + F.bend(lx, ly), ins = F.inset(lx, ly), off = Math.abs(F.off(lx, by)), [x, y] = F.at(lx, by);
      const till = sstep((ins - 2.4) / 1.8) * sstep((off - F.lw + 0.3) / 1.6), wave = 0.5 + 0.5 * Math.cos((ly - y0) / row * TAU), cut = F.cut(lx, ly), h = H * wave * till * (cut && strawy ? 0.75 : 1);
      let c = mix3(E.low, E.top, 0.12 + 0.88 * wave * (0.86 + 0.14 * Math.sin(lx * 0.7 + ly))); if (strawy) c = mix3(c, E.straw, cut ? 0.66 + 0.22 * wave : 0.3);
      const lane = 1 - sstep((off - F.lw + 0.5) / 1.5), rut = Math.max(0, 1 - Math.abs(off - 1.65) / 0.85) * lane, lc = mix3(E.way, E.rut, 0.75 * rut + 0.12 * Math.sin(lx * 0.31 + ly * 0.23)); c = mix3(mix3(E.top, c, till), lc, lane);
      return [x, y, 0.14 + h - 0.1 * rut, c, clamp((ins + 2.4 + 0.9 * Math.sin(lx * 0.4 + p1) + 0.7 * Math.sin(ly * 0.52 + p1)) / 4.4, 0, 1)];
    });
    for (const [lx, ly] of F.lane) bareMark(...F.at(lx, ly), F.lw);
  }
  let gone = 0; // (counts the pieces of verge there, for their names)
  // an end of its lane that no way has come to (village.js: F.met) runs out into the grass
  function laneEnds(sh, F) {
    const La = F.lane, n = La.length; [[La[0], La[3]], [La[n - 1], La[n - 5]]].forEach(([a, b], k) => { if (F.met === k) return; const dx = a[0] - b[0], dy = a[1] - b[1], l = Math.hypot(dx, dy) || 1, P = [], turn = (F.n % 2 ? 1 : -1) * 0.34, far = 62; for (let i = 0; i <= 24; i++) { const t = i / 24, u = (l + far) * t, side = turn * Math.max(0, u - l) ** 2 / far; P.push(F.at(b[0] + dx / l * u - dy / l * side, b[1] + dy / l * u + dx / l * side)); } let n = P.length; for (let i = 4; i < n; i++) if (typeWas(cropsOf, P[i][0], P[i][1]) !== TR.OPEN || !open0(P[i][0], P[i][1])) n = i; const Q = P.slice(0, Math.max(6, n)); road(sh, Q, F.lw * 2.1, F.land, 0, 0.8, true); verge(open('end' + F.n + k, ...P[0], F.land, F.n * 17 + k), Q.slice(3), F.lw * 2, F.land, true, m => 'e' + F.n + k + m + (gone++)); for (const [x, y] of Q.slice(0, 11)) bareMark(x, y, F.lw); });
  }
  // A trodden way. A cart track has two ruts, worn dark and deep, and a crown between them where the grass comes up again; its width comes and
  // goes, grass bites into its edges, and at an open end (f0, f1: the shares of it over which it goes) first the crown, then the sides and last the
  // ruts are lost in the grass. A foot track is one worn line, paler in the middle
  const roam = (d, p) => 0.5 * Math.sin(d * 0.083 + p) + 0.3 * Math.sin(d * 0.21 + p * 2.3) + 0.2 * Math.sin(d * 0.47 + p * 1.7);
  function road(sh, pts, wd, land, f0 = 0, f1 = 0, ruts = false, k = 1) {
    const E = EARTH[land], ph = (pts[0][0] * 0.37 + pts[0][1] * 0.73) % 6.28, P = [], turf = mix3(E.way, land === 'orc' ? E.wall : land === 'dwarf' ? E.rut : [0.13, 0.17, 0.05], 0.62); let d = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[i + 1], l = b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0, n = b ? Math.max(1, Math.round(l / 3.3)) : 1; for (let j = 0; j < n; j++) { const t = j / n, x = b ? lerp(a[0], b[0], t) : a[0], y = b ? lerp(a[1], b[1], t) : a[1]; P.push([x, y, 1 + 0.2 * roam((d + l * t) * 0.8, ph)]); } d += l; }
    sh.way(P, wd, (t, s, d) => {
      const e = Math.min(f0 ? sstep(t / f0) : 1, f1 ? sstep((1 - t) / f1) : 1), a = Math.abs(s), q = s < 0 ? 0 : 3.1, bite = 0.17 * roam(d * 2.6, ph + q) + 0.09 * Math.sin(d * 1.9 + q + ph), body = clamp((1.26 + bite - a) / 0.46, 0, 1);
      if (!ruts) { const m = 1 - sstep(a / 0.75), low = Math.max(0, 1 - e); return [0.13 - 0.03 * m, mix3(mix3(E.rut, E.way, 0.45 + 0.55 * m), E.wall, 0.3 * sstep((a - 0.6) / 0.6)), k * clamp(body - low * (1.15 - 0.3 * m), 0, 1)]; }
      const rc = 0.56 + 0.05 * roam(d * 1.4, ph + q + 5), r = sstep(1 - Math.abs(a - rc) / 0.27), crown = sstep(1 - a / 0.36), bald = 0.5 + 0.5 * roam(d * 1.1, ph + 9), low = 1 - e;
      const show = Math.max(body * (1 - crown * (0.72 - 0.5 * bald)), r) - low * (1.12 - 0.42 * r + 0.3 * crown);
      return [0.13 + 0.07 * crown - 0.05 * r, mix3(mix3(mix3(E.way, turf, 0.8 * crown * (1 - 0.6 * bald)), E.rut, 0.86 * r), E.wall, 0.4 * sstep((a - 0.86) / 0.4)), k * clamp(show, 0, 1)];
    }, ruts ? [-1.7, -1.32, -1.02, -0.78, -0.56, -0.36, 0, 0.36, 0.56, 0.78, 1.02, 1.32, 1.7] : [-1.75, -1.3, -0.95, -0.5, 0, 0.5, 0.95, 1.3, 1.75]);
  }
  // the grass and the stones along a way: a thing for every stretch of it, so that a shell takes only what it hits
  const open0 = (x, y) => x > S.BUILD_X && x < S.W - S.BUILD_X && y > 5 && y < S.H - 5; // (on the map, and not on the ground the players build on)
  function verge(p, q, wd, land, ruts, id, free) {
    const step = 7; for (let i = 0; i + 1 < q.length; i += step) { const Q = q.slice(i, i + step + 1); if (Q.length < 2) break; const [x0, y0] = Q[Q.length >> 1], h0 = hS(x0, y0); if ((land === 'dwarf' && i % (step * 2)) || !open0(x0, y0)) continue; p.put(x0, y0, 0, b => K.wayside(b, Q.map(a => [a[0] - x0, a[1] - y0, wd * (a[2] || 1)]), (x, z) => hS(x0 + x, y0 + z) - h0, land, ruts, (x, z) => !free || free(x0 + x, y0 + z)), { kind: PLANT, id: id('verge'), hw: 9, hd: 4 }); }
  }

  function buildFarm(map, sh, F) {
    const { f, R, land } = F, p = open('farm' + F.n, f.x, f.y, land, F.n * 131 + 7), A = (lx, ly) => F.at(lx, ly), far = land === 'orc';
    fieldSheet(sh, F);
    for (const wl of F.walls) { wl._farm = true; putWall(map, p, wl); }
    if (F.gate && F.gate.w < 26) { const g = F.gate, ns = 'ns'.includes(g.side), pos = g.side === 'n' ? [g.m, -F.D2] : g.side === 's' ? [g.m, F.D2] : g.side === 'w' ? [-F.W2, g.m] : [F.W2, g.m], [x, y] = A(...pos); const yaw = -f.rot + (ns ? 0 : Math.PI / 2), h0 = hS(x, y), cy = Math.cos(yaw), sy = Math.sin(yaw); p.put(x, y, yaw, b => K.gate(b, g.w - 0.6, land, g.side === 'n' || g.side === 'w' ? -1 : 1, (a, z) => hS(x + a * cy + z * sy, y + z * cy - a * sy) - h0), { kind: KINDS.wood, id: 'gate' + F.n, hw: g.w / 2, hd: 1.5 }); }
    // the cut corner: stooks in lines, sheaves still lying, the cart that fetches them on the lane
    const spots = (test, gap, n) => { const o = []; for (let i = 0; i < 300 && o.length < n; i++) { const x = (R() - 0.5) * (f.w - 14), y = (R() - 0.5) * (f.d - 14); if (test(x, y) && !o.some(q => Math.hypot(q[0] - x, q[1] - y) < gap)) o.push([x, y]); } return o; };
    if (f.crop === 'wheat') {
      const st = spots((x, y) => F.cut(x, y) && Math.abs(F.off(x, y)) > 7 && F.inset(x, y) > 6.5, 8.6, 8);
      st.forEach(([x, y], i) => { const q = A(x, y); p.put(...q, -f.rot + (R() - 0.5) * 0.6, b => { K.stook(b, i % 3 === 2 ? 4 : 6); K.looseStraw(b, 4, 4); }, { kind: KINDS.straw, id: 'stook' + F.n + ':' + i, hw: 3, hd: 2.4 }); });
      for (const [i, [x, y]] of spots((x, y) => F.cut(x, y) && Math.abs(F.off(x, y)) > 4.6 && F.inset(x, y) > 5 && !st.some(q => Math.hypot(q[0] - x, q[1] - y) < 6), 4.5, 7).entries()) p.put(...A(x, y), R() * TAU, b => { K.lyingSheaf(b); K.looseStraw(b, 1.8, 2); }, { kind: KINDS.straw, id: 'sheaf' + F.n + ':' + i, hw: 1.6, hd: 1.2, dy: 0.2 });
    } else if (f.crop === 'corn') spots((x, y) => F.cut(x, y) && Math.abs(F.off(x, y)) > 7 && F.inset(x, y) > 6, 11, 3).forEach(([x, y], i) => p.put(...A(x, y), R() * TAU, b => { b.push().sc(1.25); K.stook(b, 4); b.pop(); for (let j = 0; j < 4; j++) { b.push().at(3.6 * Math.cos(j * 1.6), 0, 3.6 * Math.sin(j * 1.6)); K.gourd(b, b.rnd(0.8, 1.3)); b.pop(); } }, { kind: KINDS.straw, id: 'stook' + F.n + ':' + i, hw: 3.6, hd: 3 }));
    else if (f.crop === 'pumpkin') spots((x, y) => F.cut(x, y) && Math.abs(F.off(x, y)) > 6 && F.inset(x, y) > 6, 12, 3).forEach(([x, y], i) => p.put(...A(x, y), R() * TAU, b => { for (let j = 0; j < 11; j++) { const q = j < 7 ? 1 : 0.42, a = j * (j < 7 ? 0.9 : 1.6); b.push().at(Math.cos(a) * 2.6 * q, j < 7 ? 0 : 1.9, Math.sin(a) * 2.6 * q).rot(b.rnd(-0.3, 0.3), b.rnd(0, 6), b.rnd(-0.3, 0.3)); K.gourd(b, b.rnd(1.15, 1.6), 0, [0.9, b.rnd(0.34, 0.52), 0.08]); b.pop(); } K.looseStraw(b, 4.5, 6); }, { kind: KINDS.straw, id: 'pile' + F.n + ':' + i, hw: 3.4, hd: 3.4 }));
    const La = F.lane, ci = 11 + ((R() * 4) | 0), ca = La[ci], cb = La[ci + 1], side = K0side(F), off = 4.4, nx = -(cb[1] - ca[1]), ny = cb[0] - ca[0], nl = Math.hypot(nx, ny) || 1, cx = ca[0] + nx / nl * off * side, cy = ca[1] + ny / nl * off * side, [wx, wy] = A(cx, cy);
    p.put(wx, wy, -Math.atan2(cb[1] - ca[1], cb[0] - ca[0]) - f.rot + 0.12, b => { K.cart(b, f.crop === 'wheat' ? 'sheaves' : f.crop === 'pumpkin' ? 'pumpkins' : 'hay', land); K.looseStraw(b, 6, 7); }, { kind: KINDS.cart, id: 'fcart' + F.n, hw: 6, hd: 3.2 });
    if (F.crow) p.put(...A(...F.crow), R() * TAU, b => { K.scarecrow(b, far ? [0.62, 0.42, 0.12] : [0.36, 0.13, 0.34]); }, { kind: KINDS.post, id: 'crow' + F.n, hw: 3, hd: 1 });
    // wild grass and flowers on the strip between hedge and crop, along the lane and where the open side meets the meadow
    let gi = 0; const rim = (lx, ly, r, n) => { const [x, y] = A(lx, ly); p.put(x, y, 0, b => { K.tufts(b, r, n, land); if (R() < 0.45) K.flowerbed(b, r * 1.4, r, land, 0.7); }, { kind: PLANT, id: 'rim' + F.n + ':' + gi++, hw: r, hd: r }); };
    for (let q = -F.W2 + 3; q < F.W2 - 2; q += 8 + R() * 5) for (const s of [-1, 1]) if (R() < 0.75 && Math.abs(F.off(q, s * (F.D2 - 2.6))) > 6) rim(q, s * (F.D2 - 2.6), 2.2, 4);
    for (let q = -F.D2 + 3; q < F.D2 - 2; q += 8 + R() * 5) for (const s of [-1, 1]) if (R() < 0.75 && Math.abs(F.off(s * (F.W2 - 2.6), q)) > 6) rim(s * (F.W2 - 2.4), q, 2.2, 4);
    if (F.open) for (let i = 0; i < 9; i++) { const e = (R() - 0.5) * 2, o = R() * 4; rim(...(F.open === 'e' ? [F.W2 + o, e * F.D2] : F.open === 'w' ? [-F.W2 - o, e * F.D2] : F.open === 's' ? [e * F.W2, F.D2 + o] : [e * F.W2, -F.D2 - o]), 3, 6); }
  }
  const K0side = F => { const m = F.lane[13], n = F.lane[14], a = [-(n[1] - m[1]), n[0] - m[0]], l = Math.hypot(...a) || 1; return F.cut(m[0] + a[0] / l * 5, m[1] + a[1] / l * 5) ? 1 : -1; }; // (which side of the lane is cut)

  function drawCrops() {
    cropDirty = false; for (const p of Object.values(cropPools)) p.begin();
    for (const c of crops) {
      if (c.gone) continue; const k = 1 / (K.CROP[c.kind] || 1);
      const p = cropPools[c.kind] || (cropPools[c.kind] = new Pool(grp, K.cropModel(c.kind), K.farmMaterial(), { cap: 256, shadow: false })); if (!p.n) p.mesh.name = 'crop:' + c.kind;
      p.put(X(c.x), hT(c.x, c.y) + c.dy, Z(c.y), c.rot, c.s * k, 0, 1, c.snow || 0, c.tint[0] * 0.78, c.tint[1] * 0.8, c.tint[2] * 0.9, 0, 0, c.fall || 0, c.ch, 1e5); // (duller than the armies: ripe wheat was the brightest thing in the picture)
    }
    for (const p of Object.values(cropPools)) p.end();
  }
  // a blast in the corn: what stands in the crater is gone, round it the stalks are blown flat, fire chars them
  function hitCrops(e, r) {
    const R = r * (e.burn ? 2.3 : 1.7);
    for (const c of crops) {
      if (c.gone || Math.abs(c.x - e.x) > R || Math.abs(c.y - e.y) > R) continue; const d = Math.hypot(c.x - e.x, c.y - e.y); if (d > R) continue;
      if (d < r * 1.15) c.gone = true; else { c.ch = Math.max(c.ch, e.burn ? 0.85 : 0.35 * (1 - d / R) + 0.15); if (!e.burn && d < r * 1.5) { c.fall = 0.55 + Math.random() * 0.4; c.rot = Math.atan2(c.x - e.x, c.y - e.y); c.hit = true; } } // (they lie away from it)
      cropDirty = true;
    }
  }
  // heavy vehicles roll the corn flat (a look four times a second, only while one of them is in a field)
  function crush(s, dt) {
    if ((crushT += dt) < 0.25 || !crops.length || !s.units) return; crushT = 0;
    for (const u of s.units) {
      if (!u.alive || u.fly || !(u.mob >= 2)) continue; const F = fields.find(F => { const [a, b] = F.to(u.x, u.y); return Math.abs(a) < F.W2 + 4 && Math.abs(b) < F.D2 + 4; }); if (!F) continue;
      const R = (u.r || 8) * 0.8, dir = Math.atan2(u.x - (u.px ?? u.x - 1), u.y - (u.py ?? u.y));
      for (const c of crops) if (c.farm === F.n && !c.gone && !(c.fall > 0.5) && Math.abs(c.x - u.x) < R && Math.abs(c.y - u.y) < R && c.kind !== 'stubble') { c.fall = 0.8 + Math.random() * 0.12; c.rot = dir + (Math.random() - 0.5) * 0.7; c.hit = true; cropDirty = true; }
    }
  }

  // ---------------------------------------------------------------- ruins: Humanity's whole, round the other lands' models what has fallen off them
  function buildRuin(map, sh, r, i) {
    const land = w.landOf(map, r.x, r.y), c = Math.cos(r.rot), s = Math.sin(r.rot), to = (x, z) => [r.x + x * c - z * s, r.y + x * s + z * c], h0 = hS(r.x, r.y), gy = (x, z) => hS(...to(x, z)) - h0, E = EARTH[land], whole = land === 'human' || !w.hasRuin(land), p = open('ruin' + i, r.x, r.y, land, ((r.x * 3 + r.y * 7) | 0) + 11);
    sh.grid(36, 7, (u, v) => { const q = [0, 0.28, 0.52, 0.74, 0.92, 1.06, 1.2, 1.38][Math.round(v * 7)], a = u * TAU, k = 1 + 0.07 * Math.sin(a * 3 + r.x) + 0.05 * Math.sin(a * 5 + r.y), n = Math.pow(Math.abs(Math.cos(a)) ** 4 + Math.abs(Math.sin(a)) ** 4, -0.25), [x, y] = to(Math.cos(a) * n * q * k * r.w / 2, Math.sin(a) * n * q * k * r.d / 2); return [x, y, 0.15, mix3(E.wall, mix3(E.way, E.wall, 0.45), q), clamp((1.36 - q) / 0.5, 0, 1) * 0.86]; });
    for (let j = 0; j < 40; j++) { const a = j * 2.4, d = Math.sqrt(j / 40); bareMark(...to(Math.cos(a) * d * r.w * 0.46, Math.sin(a) * d * r.d * 0.46), 4); }
    if (whole) p.put(r.x, r.y, -r.rot, b => (r.style === 'tower' ? RU.tower : RU.chapel)(b, r, gy, land), { kind: KINDS.ruin, id: 'ruin' + i, hw: r.w * 0.42, hd: r.d * 0.42 }); else p.put(r.x, r.y, -r.rot, b => RU.litter(b, r, gy, land));
    // the old way to it: from its door towards the middle of the field, as far as the ground is open or till it meets another way
    { const D = whole ? RU.door(r) : [0, r.d / 2 + 2, 0.2, 1], R = rng(((r.x * 13 + r.y * 5) | 0) + 3), free = t => t === TR.OPEN; let [x, y] = to(D[0], D[1]), a = Math.atan2(D[2] * s + D[3] * c, D[2] * c - D[3] * s); const goal = (r.y < S.MID ? 1 : -1) * Math.PI / 2 + (R() - 0.5) * 0.7, bend = R() * 6, P = [[x, y]];
      for (let k = 0; k < 24; k++) { const d = Math.atan2(Math.sin(goal - a), Math.cos(goal - a)); a += clamp(d * 0.2, -0.2, 0.2) + 0.07 * Math.sin(k * 0.6 + bend); x += Math.cos(a) * 4; y += Math.sin(a) * 4; if (x < 20 || x > S.W - 20 || y < 12 || y > S.H - 12 || !free(typeWas(map, x, y)) || (k > 4 && bare(x, y))) break; P.push([x, y]); }
      if (P.length > 6) { road(sh, P, 9.5, land, 0, 0.75, false, 0.62); p.put(r.x, r.y, 0, b => RU.oldWay(b, P.map(q => [q[0] - r.x, q[1] - r.y]), (a, e) => hS(r.x + a, r.y + e) - h0, land, (a, e) => bare(r.x + a, r.y + e))); } }
  }

  // ---------------------------------------------------------------- the sheets as one mesh, and craters in them
  function sheetMesh(sh) {
    if (sheet) { grp.remove(sheet); sheet.geometry.dispose(); sheet = null; } if (!sh.i.length) return;
    const n = sh.l.length, pos = new Float32Array(sh.p); for (let i = 0; i < n; i++) { pos[i * 3] = X(sh.p[i * 3]); pos[i * 3 + 2] = Z(sh.p[i * 3 + 2]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('scol', new THREE.BufferAttribute(new Float32Array(sh.c), 4)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(sh.i), 1)); g.computeVertexNormals(); g.computeBoundingSphere();
    const box = new Float32Array(Math.ceil(n / BLOCK) * 4); for (let k = 0; k < box.length; k += 4) { box[k] = box[k + 2] = 1e9; box[k + 1] = box[k + 3] = -1e9; for (let i = k / 4 * BLOCK, e = Math.min(n, i + BLOCK); i < e; i++) { const x = sh.p[i * 3], y = sh.p[i * 3 + 2]; box[k] = Math.min(box[k], x); box[k + 1] = Math.max(box[k + 1], x); box[k + 2] = Math.min(box[k + 2], y); box[k + 3] = Math.max(box[k + 3], y); } }
    g.userData.lift = new Float32Array(sh.l); g.userData.box = box; // (box: from where to where every block of corners reaches)
    sheet = new THREE.Mesh(g, sheetMat || (sheetMat = sheetMaterial(w.noise, w.detail))); sheet.name = 'farm:earth'; sheet.receiveShadow = true; sheet.renderOrder = 3; grp.add(sheet);
  }
  // a crater at (x, y), r wide: the sheet has a hole there (the scorched ground shows) and follows the ground as it is dug now
  function scar(x, y, r) { const q = [x, y, r]; dugAt.push(q); if (scars.length < 1500) scars.push(q); } // (scars: all of them, for when it is built again; world.js digs no more than that)
  function dug() {
    if (!dugAt.length) return; const L = dugAt; dugAt = []; for (const q of walls) { const { x0, y0, x1, y1 } = q.wl, vx = x1 - x0, vy = y1 - y0, l2 = vx * vx + vy * vy || 1; if (L.some(([x, y, r]) => { const t = clamp(((x - x0) * vx + (y - y0) * vy) / l2, 0, 1); return Math.hypot(x - x0 - vx * t, y - y0 - vy * t) < r * 1.3; })) again(q); }
    for (const p of [...places, ...works.places()]) for (const [x, y, r] of L) { const s = p.pool.mesh.geometry.boundingSphere; if (p.live && Math.hypot(s.center.x - X(x), s.center.z - Z(y)) < s.radius + r * 2) p.dig(X(x), Z(y), r / 1.35, hAt); }
    if (!sheet) return;
    const g = sheet.geometry, P = g.attributes.position, C = g.attributes.scol, N = g.attributes.normal, { lift, box } = g.userData; let a = 1e9, b = -1;
    for (let k = 0; k < box.length; k += 4) { // (block by block: a crater touches few of them)
      const near = L.filter(([x, y, r]) => x + r * 1.6 > box[k] && x - r * 1.6 < box[k + 1] && y + r * 1.6 > box[k + 2] && y - r * 1.6 < box[k + 3]); if (!near.length) continue;
      for (let i = k / 4 * BLOCK, e = Math.min(lift.length, i + BLOCK); i < e; i++) { const x = P.array[i * 3] + S.W / 2, y = P.array[i * 3 + 2] + S.MID; for (const [cx, cy, r] of near) { const dx = x - cx, dy = y - cy; if (Math.abs(dx) > r * 1.6 || Math.abs(dy) > r * 1.6) continue; const d = Math.hypot(dx, dy) / r; if (d > 1.6) continue; C.array[i * 4 + 3] *= sstep((d - 0.75) / 0.6); if (d < 1.3) lift[i] = Math.min(lift[i], 0.14); const h = hT(x, y); P.array[i * 3 + 1] = h + lift[i]; const gx = (hG(x + 2, y) - hG(x - 2, y)) / 4, gz = (hG(x, y + 2) - hG(x, y - 2)) / 4, l = Math.hypot(gx, 1, gz); N.array[i * 3] = -gx / l; N.array[i * 3 + 1] = 1 / l; N.array[i * 3 + 2] = -gz / l; a = Math.min(a, i); b = Math.max(b, i); } }
    }
    if (b >= 0) for (const [t, m] of [[P, 3], [C, 4], [N, 3]]) { t.clearUpdateRanges(); t.addUpdateRange(a * m, (b - a + 1) * m); t.needsUpdate = true; }
  }

  // ---------------------------------------------------------------- houses: what hangs on one goes with its walls and its roof
  // y: where the house stands, lift: how far its roof is raised, roof: whether it shows, ch: how charred, cut: how much of the walls stands (0: gone)
  function house(id, y, lift, roof, ch, cut) {
    const o = homes.get(id); if (!o || !o.p.live) return; const c = Math.round(ch * 20) / 20, key = [y, lift, roof, c, cut]; if (o.key && key.every((v, i) => v === o.key[i])) return; o.key = key;
    const A = o.p.a, put = (i, y0, show, cut0) => { const q = i * STRIDE, was = A[q + 4]; A[q + 1] = y0; A[q + 4] = show ? 1 : 0; A[q + 14] = c; A[q + 15] = cut0; if (show || was) o.p.touch(i); };
    put(o.b, y, cut > 0, cut); put(o.r, y + lift, cut > 0 && roof, 1e5);
  }
  const flues = id => { const o = homes.get(id); return o ? o.flues : []; };

  // ---------------------------------------------------------------- the works of war (warworks.js): where the ground is open and nobody lives or ploughs, on ground trodden to mud
  let mudOn = null, block = null; const GC = 8, bnx8 = () => Math.ceil(S.W / GC) + 1;
  const works = createWarWorks({ grp, S, X, Z, hT, hAt: (a, e) => hT(a + S.W / 2, e + S.MID), landOf: w.landOf, wrecks, tint: w.tint, fx: w.fx, clear: (x, y) => x > 0 && y > 4 && y < S.H - 4 && !block[Math.floor(y / GC) * bnx8() + Math.floor(x / GC)] && typeWas(cropsOf, x, y) === TR.OPEN && !bare(x, y) && Math.hypot(hWas(x + 5, y) - hWas(x - 5, y), hWas(x, y + 5) - hWas(x, y - 5)) < 3.6,
    mud(x, y, yaw, hw, hd, land) { const E = EARTH[land], c = Math.cos(yaw), s = Math.sin(yaw), to = (u, v) => [x + u * c + v * s, y + v * c - u * s], p1 = x * 0.7, p2 = y * 0.9; mudOn.grid(34, 6, (u, v) => { const q = [0, 0.32, 0.58, 0.8, 0.96, 1.12, 1.32][Math.round(v * 6)], a = u * TAU, k = 1 + 0.13 * Math.sin(a * 3 + p1) + 0.09 * Math.sin(a * 5 + p2) + 0.05 * Math.sin(a * 9 + p1), [px, py] = to(Math.cos(a) * q * k * (hw + 6), Math.sin(a) * q * k * (hd + 7)); return [px, py, 0.13, mix3(E.wall, E.rut, 0.3 + 0.5 * Math.abs(Math.sin(a * 2 + q * 6 + p2))), clamp((1.3 - q) / 0.55, 0, 1) * 0.94]; });
      for (let v = -1; v <= 1; v += 0.34) for (let u = -1; u <= 1; u += 0.12) if (u * u * u * u + v * v * v * v < 1.1) bareMark(...to(u * hw, v * hd), 3.6); } });
  function blocked(map) { const n = bnx8(); block = new Uint8Array(n * (Math.ceil(S.H / GC) + 1)); const mark = (x, y, r) => { for (let j = Math.max(0, Math.floor((y - r) / GC)); j <= (y + r) / GC && j * GC < S.H; j++) for (let i = Math.max(0, Math.floor((x - r) / GC)); i <= (x + r) / GC && i < n; i++) if (Math.hypot((i + 0.5) * GC - x, (j + 0.5) * GC - y) < r + 3) block[j * n + i] = 1; }; for (const q of map.trees) mark(q.x, q.y, 5); for (const q of map.props) mark(q.x, q.y, 9); for (const q of map.houses) mark(q.x, q.y, Math.hypot(q.w, q.d) / 2 + 4); for (const q of map.ruins) mark(q.x, q.y, Math.hypot(q.w, q.d) / 2 + 4); for (const q of map.rocks) mark(q.x, q.y, q.r + 4); for (const F of fields) mark(F.f.x, F.f.y, Math.hypot(F.W2, F.D2) + 2); for (const q of yard) mark(q.x, q.y, 9); }

  // ---------------------------------------------------------------- the whole map
  function build(map) {
    for (const p of places) p.dispose(); places = []; walls = []; dugAt = []; todo = []; firstSight(map); gone = 0;
    bnx = Math.ceil(S.W / BC) + 1; bareG = new Uint8Array(bnx * (Math.ceil((S.H + 2 * MARGIN) / BC) + 1));
    const sh = new Sheets(hT), at = c => c.kind + (c.x * 10 | 0) + ':' + (c.y * 10 | 0), was = cropsOf === map ? new Map(crops.filter(c => c.gone || c.ch || c.hit).map(c => [at(c), c])) : null; cropsOf = map; crops = []; // (what was burnt or flattened stays so when the scenery is built anew)
    for (const wl of map.walls) wl._farm = false;
    fields = map.farms.map((f, n) => fieldOf(map, f, n));
    for (const F of fields) { const out = plant(F); if (F.land === 'dwarf' || (w.cold && w.cold(map))) for (const c of out) { c.snow = 0.45; if (/^(corn|cabbage|vine)/.test(c.kind)) { c.kind = 'stubble'; c.s *= 0.8; c.fall = 0; } if (F.land !== 'dwarf') { const g = c.tint, l = (g[0] + g[1] + g[2]) / 3; c.tint = [l * 0.84, l * 0.7, l * 0.5]; } } crops.push(...out); buildFarm(map, sh, F); } // (winter in all lands of the map: what stands on the fields is straw under snow, and what was green has been cut)
    const V = buildVillages({ S, TR, X, Z, hS, hWas, typeWas, landOf: w.landOf, open, putWall, road, verge, open0, bareMark, bare, EARTH, CROP_TINT, PLANT, fields, crops, w }, map, sh); homes = new Map(V.homes.map(o => [o.id, o])); yard = V.yard; drawn = V.props; for (const F of fields) laneEnds(sh, F);
    map.ruins.forEach((r, i) => buildRuin(map, sh, r, i));
    if (was && was.size) for (const c of crops) { const o = was.get(at(c)); if (o) Object.assign(c, { gone: o.gone, ch: o.ch, fall: o.fall, rot: o.rot, hit: o.hit }); }
    const rest = map.walls.filter(wl => !wl._farm); if (rest.length) { const p = open('walls', S.W / 2, S.MID, 'human', 5); for (const wl of rest) putWall(map, p, wl); }
    blocked(map); mudOn = sh; works.lay(map); mudOn = null;
    raise(); sheetMesh(sh); drawCrops();
    scars = scars.filter(([x, y]) => hWas(x, y) - hS(x, y) > 0.1); if (scars.length) { dugAt = scars.slice(); dug(); todo = []; } // (craters that are still in the ground: a view that starts again has levelled them)
    for (let k = 0; k < 2; k++) for (const q of walls.slice(0, 6)) q.p.redraw(q.i, q.fn, q.seed, true); // (once now, so that the first hits of a battle cost no more than the later ones)
  }
  return {
    build, knock, hitCrops, crush, scar, dug, bare, house, flues,
    update(dt = 0, near = () => false) { mend(); if (cropDirty) drawCrops(); works.step(dt, near); }, age: n => works.age(n), works,
    get crops() { return crops; }, get yard() { return yard; }, drew: i => drawn.has(i), // (drew: a map prop that stands here already)
    stats: () => ({ places: places.map(p => p.name + ': ' + p.sites.join(', ')), sheet: sheet ? sheet.geometry.index.count / 3 : 0, crops: crops.length })
  };
}
