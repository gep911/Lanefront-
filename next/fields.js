// Empires Front 3D view: the plan of the country. Between the lane and the skyline lay one smooth green lawn ("the upper half is a bare lawn", 2026-12-26). Land that people live on is
// parted: parcels that follow the lie of the land, each with a use of its own (pasture, mown in stripes, hay in rows, stubble, plough, long rough grass), hedges, dry stone walls, ditches and cart
// tracks between them, a brook with its willows, trees along the hedges and small copses in the corners. The dwarves' snow has walls half drifted over, a frozen brook, sledge tracks; the orcs' dust
// has burnt ground, cracked beds, dead hedges and stakes.
// It is paint for the most part: on the lane itself a breath of it (nothing that stands: units walk there), past the lane's edge all of it, on a picture of its own that the ground's shader reads
// there (world.js). What stands is two kinds of thing, a length of hedge and one of wall, and the far woods' own trees; nobody walks or shoots there, so nothing of it can be broken.
import * as THREE from 'three/webgpu';
import { leafMaterial, plantGeometry, plantModel } from './foliage.js';
import { FIRES_OF, LAMPS_OF, MODELS, createFarFires } from './landmarks.js';
import { Pool } from './rig.js';
import { Kit, rng, shade } from './kit.js';
import { AIR } from './air.js';

const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
export const FAR_OUT = 1000; // how far past the lane's edges the plan reaches (px)
const PW = 1024, HEDGE = 1, WALL = 2, DITCH = 3, TRACK = 4;

// each land's uses of a parcel: [share, name, colour, how much of it shows]; its lines, its water
const LAND = {
  human: { use: [[2.4, 'pasture', '#6c8a3f', 0.3], [2.6, 'mown', '#93a24f', 0.72], [1.6, 'hay', '#a99b57', 0.8], [1.5, 'stubble', '#ab9152', 0.85], [1.4, 'plough', '#6a5039', 0.92], [1.8, 'rough', '#4d6f30', 0.66]], line: [[4.2, HEDGE], [1.5, WALL], [1.3, DITCH], [1.5, TRACK], [1.2, 0]], hedge: '58,68,34', wall: '112,106,92', ditch: '46,54,28', rim: '142,140,78', track: '132,112,78', rut: '78,62,42', bank: '118,112,70', mud: '84,72,48', water: '44,62,68', tree: 0.24, tint: [1, 1, 1] },
  elf: { use: [[2.6, 'pasture', '#5f8f45', 0.3], [2.2, 'rough', '#3d6f34', 0.7], [1.6, 'mown', '#8bab58', 0.62], [1.5, 'bloom', '#8a8fa0', 0.5], [1, 'hay', '#a3a65a', 0.66]], line: [[4.5, HEDGE], [0.6, WALL], [1.4, DITCH], [1.2, TRACK], [2, 0]], hedge: '46,72,42', wall: '118,118,104', ditch: '40,60,36', rim: '132,150,88', track: '128,118,86', rut: '80,72,50', bank: '104,120,76', mud: '76,80,54', water: '42,72,78', tree: 0.36, tint: [0.72, 0.98, 0.9] },
  dwarf: { use: [[3, 'none', '#dde4e8', 0], [1.4, 'blown', '#8d8b7c', 0.4], [1.2, 'plough', '#7d7a72', 0.46], [1, 'mown', '#b9bdb6', 0.4]], line: [[0.8, HEDGE], [4, WALL], [1.3, DITCH], [1.8, TRACK], [1.6, 0]], hedge: '84,86,76', wall: '104,106,108', ditch: '128,142,154', rim: '206,214,220', track: '140,140,138', rut: '98,96,92', bank: '176,188,198', mud: '132,146,158', water: '78,104,122', tree: 0.3, tint: [1.15, 1.2, 1.25] },
  orc: { use: [[2.6, 'none', '#8a7b58', 0], [1.8, 'burnt', '#3d352e', 0.72], [1.5, 'plough', '#5e4231', 0.6], [1.6, 'dust', '#a8865f', 0.6], [1.2, 'rough', '#6a6440', 0.5]], line: [[2.4, HEDGE], [1, WALL], [2, DITCH], [2.4, TRACK], [2, 0]], hedge: '58,46,34', wall: '104,78,62', ditch: '62,44,34', rim: '150,116,84', track: '142,108,76', rut: '78,54,38', bank: '112,84,58', mud: '72,52,38', water: '58,56,40', tree: 0.2, tint: [1.5, 0.92, 0.6] }
};
const pick = (L, r) => { let s = L.reduce((a, e) => a + e[0], 0) * r; for (const e of L) if ((s -= e[0]) <= 0) return e; return L[L.length - 1]; };

// ---------------------------------------------------------------- what stands: a length of hedge, a length of wall (12 px each, along x)
const LONG = 12; // (the hedge is one of foliage.js's plants)
function wallGeometry() { // two courses of rough blocks and a cope, one end fallen in
  const k = new Kit(4177, { jit: 0.16 }); let x = -LONG / 2;
  for (const [y, h, w] of [[0, 1.25, 2.3], [1.2, 1.05, 1.9]]) for (x = -LONG / 2 + (y ? 0.9 : 0); x < LONG / 2 - (y ? 2.6 : 0.4);) { const l = k.r(1.7, 3), c = shade('#8d877a', k.r(0.62, 1.04)); k.tbox(l, w * k.r(0.9, 1.05), l * 0.94, w * 0.86, h * k.r(0.86, 1.1), x + l / 2, y, k.r(-0.12, 0.12), c, 0, { ry: k.r(-0.05, 0.05) }); x += l + 0.06; }
  for (x = -LONG / 2 + 1.4; x < LONG / 2 - 4; x += 1.25) k.tbox(0.95, 1.7, 0.7, 1.4, 0.95, x, 2.2, k.r(-0.1, 0.1), shade('#99938a', k.r(0.66, 1.02)), 0, { rz: k.r(-0.2, 0.2) });
  k.tbox(1.6, 1.3, 1.2, 1, 0.8, LONG / 2 - 1.2, 0, 1.9, shade('#8d877a', 0.8), 0, { ry: 0.6 }); return k.geometry(1.2, 0.5);
}

// what else lies out there, a few of each: in the orcs' dust the carcass of some great beast sunk to its spine, and an engine of an older war gone over on its wheels; elsewhere a mill without its sails
function bonesGeometry() {
  const k = new Kit(611, { jit: 0.12 }), B = q => shade('#c9bd9d', k.r(0.72, 1.04) * q);
  for (let i = 0; i < 7; i++) { const x = -7 + i * 2.1, h = 1.6 + 3.9 * Math.sin((i + 1.2) / 8.4 * Math.PI); for (const s of [-1, 1]) { if (s > 0 && (i === 4 || i === 6)) continue; const n = s < 0 && i === 2 ? 2 : 4, P = [0, 1, 2, 3, 4].map(j => [x + j * 0.24 + k.r(-0.1, 0.1), -0.5 + h * Math.sin(j / 4 * 1.75), s * (0.5 + 2.7 * Math.cos(j / 4 * 1.42)) * (0.6 + h * 0.09)]); for (let j = 0; j < n; j++) k.beam(P[j], P[j + 1], 0.62 - j * 0.1, B(1 - (3 - j) * 0.1), 0, 5); } }
  for (let i = 0; i < 8; i++) k.tbox(1.2, 0.7, 0.9, 0.4, 0.7, -8.4 + i * 2.05, 0, k.r(-0.2, 0.2), B(0.9), 0, { ry: k.r(-0.2, 0.2), rz: k.r(-0.12, 0.12) });
  k.push().at(9.4, 0.2, 0.7).rot(0.1, 0.4, -0.16); k.tbox(3.4, 2.5, 2.5, 1.9, 1.9, 0, 0, 0, B(1)); k.tbox(3, 1.7, 2.6, 1, 1.05, 2.7, 0.1, 0, B(0.96)); for (const s of [-1, 1]) { k.box(0.8, 0.7, 0.3, 0.9, 0.75, s * 1.12, '#2a2018'); k.beam([-1, 1.4, s * 1], [-1.9, 2.5, s * 2.5], 0.62, B(0.9), 0, 5); k.beam([-1.9, 2.5, s * 2.5], [-0.9, 3.7, s * 3.3], 0.4, B(1), 0, 5); k.beam([3.4, 0.4, s * 0.7], [4.3, 1.4, s * 0.95], 0.3, B(1.04), 0, 4); } k.pop();
  return k.geometry(1.4, 0.5);
}
function engineGeometry() {
  const k = new Kit(733, { jit: 0.16 }), T = q => shade('#54402e', k.r(0.7, 1.08) * q), wheel = (r, n) => { for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + 1) / n * TAU; if (i === 2) continue; k.beam([Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(b) * r, 0, Math.sin(b) * r], 0.62, T(0.95)); if (i % 2) k.beam([0, 0, 0], [Math.cos(a) * r, 0, Math.sin(a) * r], 0.36, T(1)); } k.cyl(0.7, 0.7, 0.9, 0, -0.45, 0, '#3c3630', 7); };
  k.push().at(0, 0.2, 0).rot(0.16, 0, 0.2); for (const s of [-1, 1]) { k.beam([-6, 0, s * 2.3], [5.6, 1.1, s * 2.1], 0.95, T(1)); k.beam([-0.6, 0.6, s * 2.2], [0.5, 6.2, s * 1.7], 0.8, T(0.94)); k.beam([-4, 0.4, s * 2.2], [0.3, 4.9, s * 1.8], 0.5, T(0.9)); } for (const x of [-5, -1.4, 3.6]) k.beam([x, 0.6, -2.4], [x, 0.7, 2.4], 0.7, T(0.86)); k.beam([0.5, 6, -2.3], [0.5, 6, 2.3], 0.7, T(0.8)); k.beam([-4.6, 1.8, 0.2], [5.4, 8.8, -0.3], 0.8, T(1.04)); k.beam([5.2, 8.7, -0.3], [6.6, 9.1, -0.8], 0.5, T(1.2)); k.tbox(2, 1.7, 2.3, 2, 1.7, -4.9, 0.9, 0.2, '#4a4641'); k.pop();
  k.push().at(-4.6, 1.6, 3.4).rot(1.3, 0.2, 0); wheel(2.7, 9); k.pop(); k.push().at(6.8, 0.3, 4.4).rot(0.12, 0.4, 0.1); wheel(2.5, 9); k.pop(); k.push().at(3.9, 1.3, -3.2).rot(1.2, -0.3, 0); wheel(2.7, 9); k.pop();
  for (let i = 0; i < 7; i++) k.beam([k.r(-8, 9), 0.1, k.r(-6, 7)], [k.r(-8, 9), k.r(0, 0.6), k.r(-6, 7)].map((q, j) => j === 1 ? q : q * 0.8), 0.4, T(0.9)); return k.geometry(1.6, 0.5);
}
function millGeometry() { // (rough courses, the cap gone, the wall down on one side; two bare arms still up)
  const k = new Kit(907, { jit: 0.1 }), n = 12, S0 = q => shade('#9a9284', k.r(0.7, 1.04) * q), top = i => { const a = i / n * TAU, d = Math.cos(a - 0.7); return d > 0.45 ? 9 - 5 * d + (i % 2) : 17.5 + (i % 3) * 1.3 - Math.max(0, d) * 6; };
  for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * TAU, H = top(i); for (let y = 0, j = 0; y < H; y += 2.3, j++) { if ((i === 9 && j < 2) || (i === 6 && j === 4)) continue; const r = 6.4 - y * 0.105, w = TAU * r / n * 1.05; k.box(1.7, Math.min(2.3, H - y + 0.3), w * k.r(0.96, 1.03), Math.cos(a) * r, y, Math.sin(a) * r, S0(1 - (j % 2) * 0.08), 0, { ry: -a + (j % 2 ? 0.03 : -0.03) }); } }
  const T = q => shade('#5b4a38', k.r(0.76, 1.06) * q), c = [-5.8, 15.6, -2.6]; k.beam([1.5, 15.2, 0.6], [-7, 15.8, -3.2], 0.9, T(1)); for (const [a, l, f] of [[0.62, 13, 1], [2.24, 10, 0.6], [3.8, 3.4, 0], [5.4, 2.6, 0]]) { const d = [Math.cos(a) * 0.42, Math.sin(a), Math.cos(a) * -0.9], e = c.map((q, i) => q - (i ? 0.3 : 1) + d[i] * l); k.beam([c[0] - 1, c[1] - 0.3, c[2] - 0.3], e, 0.52, T(0.95)); if (f) for (let i = 2; i < 8 * f; i++) { const p = [0, 1, 2].map(j => c[j] - (j ? 0.3 : 1) + d[j] * (1.6 + i * 1.4)); k.beam(p, [p[0] - Math.sin(a) * 0.7, p[1] + Math.cos(a) * 1.9, p[2] + Math.sin(a) * 1.5], 0.24, T(1.1)); } }
  for (let i = 0; i < 16; i++) { const a = 0.7 + k.r(-0.8, 0.8), r = k.r(6.6, 12.5); k.tbox(2, 1.6, 1.5, 1.2, k.r(0.8, 1.5), Math.cos(a) * r, -0.2, Math.sin(a) * r, S0(0.94), 0, { ry: k.r(0, 3), rz: k.r(-0.3, 0.3) }); } return k.geometry(3, 0.45);
}

// w: { S, MARGIN, landOf(map, x, y), wet(x, y): the sea is there, forest(x, y): how wooded the far land is (0 .. 1), h(x, y): how high it lies, rock(x, y): a mountain stands there }
export function createFields(w) {
  const { S, MARGIN } = w; let M = null, tex = null, cv = null, fires = null, tall = []; const pools = {};
  const X0 = -FAR_OUT, Y0 = -MARGIN - FAR_OUT, ways = {};

  // the plan itself: a net of corners pushed about, so no two parcels are alike; every line of it winds a little
  function plan(map) {
    const R = rng(map.seed * 911 + 7), xs = [], ys = [], H = S.H; for (let x = X0 + 40; x < S.W + FAR_OUT; x += 170 + R() * 130) xs.push(x);
    for (let y = -30, st = 150; y > Y0; y -= st, st *= 1.14) ys.unshift(y); const top = ys.length; for (let y = -30 + 170; y < H - 90; y += 160 + R() * 30) ys.push(y); const bot = ys.length; for (let y = H + 30, st = 150; y < H + MARGIN + FAR_OUT; y += st, st *= 1.14) ys.push(y);
    const nx = xs.length, ny = ys.length, C = ys.map((y, j) => xs.map((x, i) => [x + (R() - 0.5) * 110 + (j % 2 ? 46 : -20), y + (R() - 0.5) * (j === top - 1 || j === bot ? 22 : j < top || j > bot ? 64 : 40) + 9 * Math.sin(x / 170 + j)]));
    const line = (a, b) => { const n = Math.max(3, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 13)), dx = b[0] - a[0], dy = b[1] - a[1], k1 = (R() - 0.5) * 0.12, k2 = (R() - 0.5) * 0.05, p = R() * 6; return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, o = Math.sin(t * Math.PI) * k1 + Math.sin(t * Math.PI) * Math.sin(t * 9 + p) * k2; return [a[0] + dx * t - dy * o, a[1] + dy * t + dx * o]; }); };
    const E = [], hor = [], ver = [], kindOf = (P, last) => { const m = P[P.length >> 1], L = LAND[w.landOf(map, clamp(m[0], 0, S.W), m[1])]; return last && R() < 0.62 ? last : pick(L.line, R())[1]; };
    for (let j = 0; j < ny; j++) { hor.push([]); let last = 0; for (let i = 0; i + 1 < nx; i++) { const P = line(C[j][i], C[j][i + 1]), k = last = kindOf(P, last), e = { P, k, stands: j < top || j >= bot }; hor[j].push(e); E.push(e); } }
    for (let i = 0; i < nx; i++) { ver.push([]); for (let j = 0; j + 1 < ny; j++) { const P = line(C[j][i], C[j + 1][i]), e = { P, k: kindOf(P, 0), stands: j < top - 1 || j >= bot }; ver[i].push(e); E.push(e); } }
    const F = []; for (let j = 0; j + 1 < ny; j++) { let was = -1; for (let i = 0; i + 1 < nx; i++) { const a = hor[j][i].P, b = ver[i + 1][j].P, c = hor[j + 1][i].P, d = ver[i][j].P, m = [(a[0][0] + c[c.length - 1][0]) / 2, (a[0][1] + c[c.length - 1][1]) / 2], L = LAND[w.landOf(map, clamp(m[0], 0, S.W), m[1])]; let u = pick(L.use, R()); if (u[1] === was) u = pick(L.use, R()); was = u[1]; F.push({ P: [...a, ...b, ...c.slice().reverse(), ...d.slice().reverse()], u, m, inLane: j >= top - 1 && j < bot, way: Math.atan2(b[b.length - 1][1] - b[0][1], b[b.length - 1][0] - b[0][0]) + (R() < 0.4 ? 1.57 : 0), seed: R() }); } }
    // a brook on each far side, winding along the lane's length
    const brooks = map.kind === 'valleys' ? [] : [-1, 1].map(s => { // (the valleys: no water anywhere)
      const p = R() * 6, P = []; for (let x = X0; x < S.W + FAR_OUT; x += 12) P.push([x, w.lie.vale(x, s) + s * (6 * Math.sin(x / 47 + p * 2))]); return P; }); // (in the first hollow: ridges.js)
    // a road along the brow of the first crest on both sides, the way the war came (what stands on it: ridges.js `carts`)
    const roads = []; for (const s of [-1, 1]) { const at = x => w.lie.brow(x, s) + 2.5 * Math.sin(x / 71 + p), p = R() * 6; let P = []; roads.push({ P, k: TRACK, stands: true }); const all = P; P = []; for (let x = X0 + 200; x < S.W + FAR_OUT - 200; x += 13) { P.push([x, at(x)]); all.push(P[P.length - 1]); if (P.length > 14) { E.push({ P, k: TRACK, stands: true, road: true }); P = [P[P.length - 1]]; } } ways[s] = at; }
    return { E, F, brooks, roads, corners: C, top, bot };
  }
  const nearBrook = (x, y, r) => M.brooks.some(P => { const i = Math.round((x - X0) / 12); for (let k = Math.max(0, i - 3); k <= Math.min(P.length - 1, i + 3); k++) if (Math.hypot(P[k][0] - x, P[k][1] - y) < r) return true; return false; });

  // draws it on a canvas (px(x), py(y): lane to canvas, k: canvas px a lane px); lane: on the lane's own picture, or the far land's
  function draw(t, px, py, k, lane) {
    const R = rng(4242), trace = P => { t.beginPath(); P.forEach(([x, y], i) => i ? t.lineTo(px(x), py(y)) : t.moveTo(px(x), py(y))); }, rgba = (c, a) => `rgba(${c},${a})`, hex = (c, a, b = 1) => { const n = parseInt(c.slice(1), 16); return `rgba(${[n >> 16, n >> 8 & 255, n & 255].map(q => clamp(q * b, 0, 255) | 0).join()},${a})`; };
    t.save(); t.lineCap = 'round'; t.lineJoin = 'round';
    for (const f of M.F) {
      if (lane && (f.m[1] < -MARGIN - 120 || f.m[1] > S.H + MARGIN + 120)) continue; const [, name, c, show] = f.u, dim = f.inLane ? 0.42 : 1; if (!show || (f.inLane && /plough|stubble|burnt/.test(name))) continue;
      t.save(); trace(f.P); t.closePath(); t.fillStyle = hex(c, show * dim * (name === 'burnt' || name === 'dust' ? 0.3 : 1), 0.94 + f.seed * 0.14); t.fill(); t.clip();
      const step = { mown: 17, hay: 11, stubble: 10, plough: 10 }[name]; t.translate(px(f.m[0]), py(f.m[1])); t.rotate(f.way);
      if (step) for (let y = -190, i = 0; y < 190; y += step, i++) { t.fillStyle = hex(c, (name === 'mown' ? 0.4 : 0.5) * dim, i & 1 ? (name === 'plough' ? 0.62 : 0.74) : 1.2); t.beginPath(); for (let x = -260; x <= 260; x += 26) t.lineTo(x * k, (y + 1.6 * Math.sin(x / 37 + i * 1.7 + f.seed * 9)) * k); for (let x = 260; x >= -260; x -= 26) t.lineTo(x * k, (y + step * 0.5 + 1.6 * Math.sin(x / 41 + i * 2.3)) * k); t.fill(); }
      else for (let i = 0; i < 26; i++) { const x = (R() - 0.5) * 400, y = (R() - 0.5) * 340, r = 8 + R() * 26, d = R() < 0.5; t.fillStyle = name === 'bloom' ? ['rgba(196,190,170,.5)', 'rgba(128,96,160,.45)', 'rgba(190,164,60,.4)'][i % 3] : hex(c, (name === 'burnt' || name === 'dust' ? 0.46 : 0.34) * dim, d ? 0.7 : 1.24); const lie = R() * 0.6; t.globalAlpha = 0.4; for (const q of [1.15, 0.86, 0.55]) { t.beginPath(); t.ellipse(x * k, y * k, r * k * 1.5 * q, r * k * 0.6 * q, lie, 0, 7); t.fill(); } t.globalAlpha = 1; } // (uneven: tussocks, wet places, soft at the rim)
      t.restore();
    }
    for (const e of [...M.E, ...M.roads]) {
      const m = e.P[e.P.length >> 1]; if (!e.k || e.road || (lane && (m[1] < -MARGIN - 140 || m[1] > S.H + MARGIN + 140))) continue; const L = LAND[w.landOf(w.map, clamp(m[0], 0, S.W), m[1])], a = e.stands ? 1 : 0.34, st = (c, wd, al) => { trace(e.P); t.strokeStyle = rgba(c, al * a); t.lineWidth = Math.max(1, wd * k); t.stroke(); };
      if (e.k === HEDGE) { st(L.hedge, 14, 0.28); st(L.hedge, 5.6, 0.66); } else if (e.k === WALL) { st(L.rim, 11, 0.4); st(L.wall, 3.6, 0.85); } else if (e.k === DITCH) { st(L.rim, 13, 0.5); st(L.ditch, 4.4, 0.95); } else { st(L.track, 13, 0.62); for (const o of [-2.6, 2.6]) { const P = e.P.map(([x, y], i) => { const q = e.P[Math.min(e.P.length - 1, i + 1)], p = e.P[Math.max(0, i - 1)], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [x - (q[1] - p[1]) / l * o, y + (q[0] - p[0]) / l * o]; }); trace(P); t.strokeStyle = rgba(L.rut, 0.7 * a); t.lineWidth = Math.max(1, 1.9 * k); t.stroke(); } }
    }
    for (const P of M.brooks) for (const [q, wd, al] of [['bank', 26, 0.42], ['bank', 17, 0.6], ['mud', 11, 0.9], ['water', 6.4, 1]]) for (let i = 0; i + 1 < P.length; i++) { const [x, y] = P[i]; if (lane && (y < -MARGIN - 30 || y > S.H + MARGIN + 30)) continue; const L = LAND[w.landOf(w.map, clamp(x, 0, S.W), y)]; t.strokeStyle = rgba(L[q], al); t.lineWidth = wd * k * (0.8 + 0.3 * Math.sin(x / 61) + 0.14 * Math.sin(x / 23)); t.lineCap = 'butt'; t.beginPath(); t.moveTo(px(x), py(y)); t.lineTo(px(P[i + 1][0] + 1), py(P[i + 1][1])); t.stroke(); }
    t.restore(); if (!lane) { // (none of it in the sea; faint under the woods)
      const W = cv.width, H = cv.height, Q = 8, gx = Math.ceil(W / Q) + 1, gy = Math.ceil(H / Q) + 1, G = new Float32Array(gx * gy), im = t.getImageData(0, 0, W, H), d = im.data; for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) { const x = X0 + i * Q / k, y = Y0 + j * Q / k; G[j * gx + i] = w.wet(x, y) ? 0 : 1 - clamp(w.forest(x, y) * 0.85, 0, 1); }
      for (let y = 0; y < H; y++) for (let x = 0, j = y / Q | 0, v = y / Q - j; x < W; x++) { const i = x / Q | 0, u = x / Q - i, o = j * gx + i; d[(y * W + x) * 4 + 3] *= (G[o] * (1 - u) + G[o + 1] * u) * (1 - v) + (G[o + gx] * (1 - u) + G[o + gx + 1] * u) * v; } t.putImageData(im, 0, 0);
    }
  }

  return {
    get tex() { return tex; }, size: () => [X0, Y0, S.W + 2 * FAR_OUT, S.H + 2 * MARGIN + 2 * FAR_OUT],
    // a match begins: the plan, and the far land's picture of it
    build(map) {
      w.map = map; M = map.empty ? null : plan(map); const W = S.W + 2 * FAR_OUT, H = S.H + 2 * MARGIN + 2 * FAR_OUT, k = PW / W, h = Math.round(H * k); if (!cv) { cv = document.createElement('canvas'); } cv.width = PW; cv.height = h; const t = cv.getContext('2d', { willReadFrequently: true }); t.clearRect(0, 0, PW, h);
      if (M) draw(t, x => (x - X0) * k, y => (y - Y0) * k, k, false); if (tex && tex._h !== h) tex.dispose(); if (!tex) { tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; } tex._h = h; tex.needsUpdate = true;
    },
    // the lane's own share, under all else that is painted there (F: lane to canvas)
    paint(t, F, k) { if (M) draw(t, F.x, F.y, k, true); },
    // what stands: o { grp, stone: the wall's material, k: the graphics level's share, X, Z, stacks: the far mountains }; tree(x, y, big, 'slim'): one of the far woods' trees
    stand(o, tree) {
      for (const p of Object.values(pools)) p.begin(); if (!M) { for (const p of Object.values(pools)) p.end(); if (fires) { fires.begin(); fires.end(); } return; }
      const R = rng(977), pool = (k, g, m) => { if (!pools[k]) { pools[k] = new Pool(o.grp, g(), m(), { cap: 256, shadow: k !== 'wall' }); pools[k].mesh.name = 'fields:' + k; pools[k].begin(); } return pools[k]; }, far = (x, y) => Math.max(-MARGIN - y, y - S.H - MARGIN, -x, x - S.W);
      const free = (x, y) => (y < -14 || y > S.H + 14) && !w.wet(x, y) && !w.rock(x, y) && w.forest(x, y) < 0.45 && !w.lie.onPad(x, y, 5);
      for (const e of M.E) {
        if (!e.stands) continue; const lk = w.landOf(w.map, clamp(e.P[0][0], 0, S.W), e.P[0][1]), L = LAND[lk]; let at = LONG / 2, len = 0; const gapA = 0.3 + R() * 0.4, own = 0.86 + R() * 0.26, h3 = i => { const v = Math.sin(i * 12.99 + own * 78.2) * 4375.5; return v - Math.floor(v); }; let seen = 0;
        for (let i = 0; i + 1 < e.P.length; i++) { const a = e.P[i], b = e.P[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), yaw = -Math.atan2(b[1] - a[1], b[0] - a[0]); for (; at < len + l; at += LONG * 0.94) {
          const t = (at - len) / l, x = lerp(a[0], b[0], t), y = lerp(a[1], b[1], t), q = (i + t) / e.P.length, d = far(x, y); if (d > 700 || !free(x, y) || nearBrook(x, y, 15)) continue;
          if (e.k === HEDGE || e.k === WALL) { if (Math.abs(q - gapA) < 0.05 || R() < (e.k === WALL ? 0.1 : 0.07) || R() > o.k * 1.2) continue; // (a gate, and gaps)
            if (e.k === HEDGE) { const b = own * (0.84 + R() * 0.3) * (lk === 'dwarf' ? 0.6 : 1), v = 0.94 + R() * 0.14; pool('hedge', () => plantGeometry(plantModel('hum:hedge-0')), leafMaterial).put(o.X(x), w.h(x, y) - 0.4, o.Z(y), yaw + (R() < 0.5 ? Math.PI : 0) + (R() - 0.5) * 0.12, 0.92 + R() * 0.34, 0, 1, lk === 'dwarf' ? 0.32 : 0, L.tint[0] * b * v, L.tint[1] * b, L.tint[2] * b / v, 0, 0, 0, 0, 1e5 * (0.62 + 0.34 * R() + 0.52 * (0.5 + 0.5 * Math.sin(at * 0.052 + own * 40)) * (0.6 + 0.4 * Math.sin(at * 0.019 + own * 90)))); }
            else { const s = own * (lk === 'dwarf' ? 1 : 0.94) * (0.9 + R() * 0.16), c = lk === 'orc' ? [s * 1.05, s * 0.82, s * 0.68] : [s, s, s]; pool('wall', wallGeometry, () => o.stone).put(o.X(x), w.h(x, y) - 0.5, o.Z(y), yaw + (R() < 0.5 ? Math.PI : 0), 1, 0, 0, 0, ...c, 0, 0, 0, 0, 1e5); } }
          if (e.k === TRACK && own > 1.02 && lk !== 'orc' && lk !== 'dwarf' && d < 400 && (y < 0 || y > S.H + 80) && (seen ^= 1) && h3(i + 9) > 0.3) tree(x - (b[1] - a[1]) / l * 8.5 + (h3(i + 3) - 0.5) * 9, y + (b[0] - a[0]) / l * 8.5, 0.74 + h3(i) * 0.6, 'slim'); // (a row of poplars along the way)
          if (d < 620 && R() < L.tree * (e.k === HEDGE ? 0.2 : e.k === TRACK || e.k === DITCH ? 0.13 : 0.05)) tree(x + (R() - 0.5) * 7, y + (R() - 0.5) * 7, 0.8 + R() * 0.4);
        } len += l; }
      }
      for (const row of M.corners) for (const [x, y] of row) if (R() < 0.22 && far(x, y) < 640) { const n = 3 + (R() * 6 | 0), a0 = R() * TAU; for (let i = 0; i < n; i++) { const a = a0 + i * 2.4, r = 5 + 9 * Math.sqrt(i), px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (free(px, py) && !nearBrook(px, py, 12)) tree(px, py, 0.7 + R() * 0.5); } } // (a copse in the corner no plough can reach)
      { const had = []; for (const f of M.F) { if (f.inLane) continue; const [x, y] = [f.m[0] + (f.seed - 0.5) * 90, f.m[1] + (R() - 0.5) * 60], d = Math.max(-y, y - S.H), lk = w.landOf(w.map, clamp(x, 0, S.W), y), ork = lk === 'orc', put = (k, g, sc, sink, c) => { had.push([x, y, k]); pool(k, g, () => o.stone).put(o.X(x), w.h(x, y) - sink, o.Z(y), R() * TAU, sc, 0, 0, lk === 'dwarf' ? 0.5 : 0, c, c, c, 0, 0, 0, 0, 1e5 * 2.4); }; // (things to look at, far apart)
        if (d < 34 || d > 460 || x < -500 || x > S.W + 500 || !free(x, y) || nearBrook(x, y, 26)) continue; const mill = !ork && !had.some(q => q[2] === 'mill' && Math.abs(q[0] - x) < 900) && d > 60 && d < 260; if (had.some(q => Math.hypot(q[0] - x, q[1] - y) < 150)) continue;
        if (mill && R() < 0.5) put('mill', millGeometry, 1.05, 0.5, 1); else if (ork && R() < 0.3) { if (R() < 0.55) put('bones', bonesGeometry, 0.9 + R() * 0.6, 0.5, 1); else put('engine', engineGeometry, 1 + R() * 0.25, 0.7, 1); } } }
      for (const P of M.brooks) for (let i = 2; i < P.length; i += 2 + (R() * 7 | 0)) { const s = R() < 0.5 ? -1 : 1, x = P[i][0] + (R() - 0.5) * 8, y = P[i][1] + s * (9 + R() * 7); if (far(x, y) < 620 && free(x, y) && R() < 0.32) tree(x, y, 0.62 + R() * 0.34); }
      // what the eye goes to behind a fight (landmarks.js), on the places ridges.js has laid out: near the lane a shelled church, a mill, a burning farm, a camp of the enemy's with its lights, a train of carts on
      // the road; on the first great crest castles, before it burning towns, behind it fires one sees only the smoke of; by day a few crows over the ruins
      fires = fires || createFarFires(o.grp); fires.begin(); tall = [];
      { const Q = rng((w.map.seed || 1) * 53 + 23), TINT = { human: [1, 1, 1], elf: [0.98, 1.08, 0.98], dwarf: [0.9, 0.97, 1.08], orc: [1.12, 0.84, 0.68] };
        const low = (x, y, a, b) => Math.min(...[[0, 0], [a, 0], [-a, 0], [0, b], [0, -b]].map(([i, j]) => w.h(x + i, y + j)));
        for (const p of w.lie.spots) {
          const { kind, x, y, side } = p, t = TINT[p.land], u = 0.94 + Q() * 0.12, face = side < 0 ? 0 : Math.PI, snow = p.land === 'dwarf' ? 0.4 : 0;
          const put = (k, px, py, h, yaw, s) => { const q = pool(k, MODELS[k], () => o.stone), i = q.put(o.X(px), h, o.Z(py), yaw, s, 0, 0, snow, t[0] * u, t[1] * u, t[2] * u, 0, 0, 0, 0, 1e5); tall.push({ q, i, x: o.X(px), z: o.Z(py), top: h + q.top * s, s, hid: false }); };
          if (kind === 'carts') { const way = ways[side], dir = Q() < 0.5 ? -1 : 1, n = 5 + (Q() * 3 | 0); for (let i = 0; i < n; i++) { const cx = x + (i - (n - 1) / 2) * 25 + (Q() - 0.5) * 7, off = i === n - 2 ? 9 : 0, cy = way(cx) + off, a = Math.atan2(way(cx + 8) - way(cx - 8), 16); put('carts', cx, cy, w.h(cx, cy) - 0.3, -a + (dir < 0 ? Math.PI : 0) + (Q() - 0.5) * 0.14 + (off ? 0.7 : 0), 0.98 + Q() * 0.14); } continue; }
          const h = kind === 'fire' ? w.h(x, y) : low(x, y, p.w * 0.7, p.d * 0.7), yaw = face + (Q() - 0.5) * (p.near ? 0.5 : 0.7), c = Math.cos(yaw), n = Math.sin(yaw), at = (a, b) => [o.X(x) + a * c + b * n, o.Z(y) - a * n + b * c]; // (at: a spot of the model's own ground, in the world)
          if (kind !== 'fire') put(kind, x, y, h + 0.4, yaw, 1);
          for (const [a, y0, b, big, tone] of FIRES_OF[kind] || []) { const [X, Z] = at(a, b); fires.fire(X, h + y0, Z, big, Q(), tone); }
          for (const [a, y0, b, k] of LAMPS_OF[kind] || []) { const [X, Z] = at(a, b); fires.lamp(X, h + y0, Z, k, Q()); }
          if (kind === 'church' || kind === 'castle') for (let i = 0, m = kind === 'castle' ? 9 : 6, r = 20 + Q() * 16, way = Q() < 0.5 ? -1 : 1; i < m; i++) fires.bird(o.X(x), h + (kind === 'castle' ? 74 : 56), o.Z(y), way * (r + Q() * 12), Q());
        }
        // the larger war, quiet: right behind each crest, some way apart, a fire one never sees: only its light on the brow and its smoke; and guns that flash there. A thread of tracer
        const along = (n, f) => { for (let i = 0; i < n; i++) f(-260 + (i + 0.2 + Q() * 0.6) * (S.W + 520) / n, i); };
        for (const s of [-1, 1]) {
          const behind = (x, c, off) => { const y = w.lie.crest(x, s, c, off); return w.wet(x, y) ? null : [o.X(x), w.h(x, y), o.Z(y)]; }, many = Math.round((S.W + 520) / 400);
          along(many, (x, i) => { const c = 1 + (i & 1), p = behind(x, c, 15 + c * 3), big = 0.8 + Q() * 0.5; if (!p) return; fires.dome(p[0], p[1] + 2, p[2], (32 + c * 11) * big, (40 + c * 9) * big, 0.42 + Q() * 0.2, Q()); if (i % 2) fires.smoke(p[0], p[1], p[2], big * (0.62 + c * 0.16), Q(), 0.7); });
          along(many + 1, (x, i) => { const p = behind(x, 2 - (i & 1), 18); if (p) fires.flash(p[0], p[1] + 2, p[2], 74 + Q() * 50, 46 + Q() * 22, 0.45 + Q() * 0.3, Q()); });
          along(5, (x, i) => { const p = behind(x, 1 + (i & 1), 30); if (p) fires.tracer(p[0], p[1] + 2, p[2], 150 + Q() * 130, 70 + Q() * 90, Q()); });
        } }
      fires.end();
      for (const p of Object.values(pools)) p.end();
    },
    // What is large never stands between the eye and what it looks at: on the side the camera is on, a tower that would reach into the way of the look is left out until it no longer does (two dozen things, asked once a frame)
    look(cam) {
      const { x, y, z, w: f } = AIR.focus.value, D = cam.dist * Math.cos(cam.pitch), up = Math.tan(cam.pitch);
      for (const p of tall) { const a = (x - p.x) * z + (y - p.z) * f, hid = a > 0 && a < D * 1.2 && p.top > a * up * 0.8; if (hid === p.hid) continue; p.hid = hid; p.q.a[p.i + 4] = hid ? 0 : p.s; p.q.touch(p.i / 20); }
    },
    stats: () => Object.fromEntries(Object.entries(pools).map(([k, p]) => [k, [p.n, p.tris]]))
  };
}
