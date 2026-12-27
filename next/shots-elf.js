// Lanefront "next" renderer: the elves' shots (shots.js draws them). They grow with the Ages as the elves' models do (GEP
// 2026-12-26: Ages 1 and 2 trees, Age 3 trees and magical crystals, Age 4 more crystal, Age 5 all magic crystal, and plain
// technical progress on the way): living arrows with a seed of light at the tip; moon-silver ones and shards of sunlight;
// flying crystals bound in bark; rays and lances of clear light with splinters winding round them; stars.
// Two colours carry all of it: young green and pale gold; a breath of dusty violet comes in only with Ages 4 and 5. Never pink, never turquoise (2026-12-27).
import * as THREE from 'three/webgpu';
import { Kit, F, col } from './kit.js';
import { RAMP } from './toon.js';

const G = F.GLOW, HALF = Math.PI / 2, TAU = Math.PI * 2;
const BARK = '#5f422c', LEAF = '#47702f', LEAFL = '#708f3e', SILVER = '#cfdae2', SEED = '#7f9f38', GOLD = '#c8912e', GOLDL = '#e2c878', POD = '#3c5626', PODL = '#647c30';
// (what glows on a model is drawn far brighter than its colour: deep colours, or all of it turns white)
const JADE_ = '#3f6f35', JADED = '#24452a', JADEL = '#86a35c', VIO = '#6e5ba6', VIOD = '#3f3268', VIOL = '#9685c0', AMBER = '#c79a3e', PALE = '#d8d2a6';

// one cut face
export function face(k, a, b, c, tone, f) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3)); g.computeVertexNormals(); k.add(g, tone, f, null, 0.02); }
// a plate torn off something: bent along three lines, its edge ragged, its two sides not alike, one facet of it bare metal (f there). A flat one with a
// smooth edge flashed all over when the sun caught it: a sheet of white paper flying through the battle. w, h: how wide and long
export function torn(k, w, h, seed, team, bare) {
  const r = i => { const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); }, N = 4, rows = [];
  for (let i = 0; i <= N; i++) { const u = i / N - 0.5, z = (r(i) - 0.5) * 0.55 * w; rows.push([-1, 1].map((e, j) => [e * w * (0.26 + 0.34 * r(i + 9 + 31 * j)), (u + (r(i + 20 + 31 * j) - 0.5) * 0.2) * h, z + (r(i + 30 + 31 * j) - 0.5) * 0.42 * w])); }
  for (let i = 0; i < N; i++) { const [a, b] = rows[i], [c, d] = rows[i + 1]; [[a, b, c], [b, d, c]].forEach((t, j) => { const g = 0.45 + 0.5 * r(i * 2 + j + 70), f = i === 1 && j ? bare : team; face(k, t[0], t[1], t[2], [g, g, g], f); face(k, t[0], t[2], t[1], [g * 0.5, g * 0.47, g * 0.44], team); }); }
}
const shade = (c, q) => [c[0] * q, c[1] * q, c[2] * q];
// a cut crystal along +Y: r thick, h long, its thickest at `at` of its length, foot at y. No two faces are alike: most are clear dark stone that
// the day lights, a bright one and a dark one side by side; through one in three its inner light comes out, and a thin edge of it shines
function gem(k, r, h, y, a, b, seg = 5, at = 0.35) {
  const A = col(a), B = col(b), rim = i => { const q = i / seg * TAU + r * 7, e = 1 + 0.2 * Math.sin(i * 2.7 + h); return [Math.cos(q) * r * e, y + h * (at + 0.06 * Math.sin(i * 4.1 + r * 5)), Math.sin(q) * r * e]; }, top = [r * 0.15, y + h, r * 0.08], foot = [0, y, 0];
  for (let i = 0; i < seg; i++) {
    const p = rim(i), q = rim((i + 1) % seg), open = i % 3 === 1; face(k, top, q, p, shade(A, open ? 0.42 : [0.72, 0, 0.26][i % 3]), open ? G : F.METAL); face(k, foot, p, q, shade(B, [0.5, 0.2, 0.8][i % 3]), F.METAL);
    if (i % 2 === 0) { const o = v => [v[0] * 1.05, v[1], v[2] * 1.05], m = [0, 1, 2].map(j => p[j] + (q[j] - p[j]) * 0.13); face(k, top, o(m), o(p), A, G); }
  }
}
// n of something round the shaft, each turned about it, set out by d and leaning back by lean
function round(k, n, y, d, lean, f, turn = 0) { for (let i = 0; i < n; i++) { k.push().rot(0, turn + i / n * TAU, 0).at(d, y, 0).rot(0, 0, lean); f(i); k.pop(); } }
const leaf = (k, w, h, c, f = 0) => { k.push().sc(1, 1, 0.14); k.cone(w, h * 0.68, 0, h * 0.32, 0, c, 4, f); k.cone(w, h * 0.32, 0, h * 0.32, 0, c, 4, f, { rx: Math.PI }); k.pop(); }; // (standing on its stalk)
// splinters that fly along behind a shot, smaller and smaller (its streak of light is its trail's: below)
const tail = (k, r, h, y, c, r2, c2) => { if (r < 0.4) return; for (let i = 0; i < 4; i++) { const w = i * 2.4 + r * 9; k.push().at(Math.cos(w) * r, y - h * (0.12 + 0.14 * i), Math.sin(w) * r).rot(0.3 * i, i, 0.5 - 0.3 * i); gem(k, r * (0.36 - 0.06 * i), h * (0.13 - 0.02 * i), 0, c2 && i % 2 ? c2 : c, c, 4, 0.4); k.pop(); } };
const star = (k, r, h, n, a, b) => { k.ball(r * 0.6, 0, 0, 0, PALE, 1, G); for (let i = 0; i < n; i++) { k.push().rot(0, i / n * TAU, 0).rot(0, 0, -HALF); gem(k, r * 0.5, h, r * 0.4, i % 2 ? a : b, i % 2 ? b : a, 4, 0.25); k.pop(); } };
const made = (seed, f, s = 1) => () => { const k = new Kit(seed, { jit: 0.03 }); k.push().sc(s); f(k); k.pop(); return k.geometry(); };

export const ELF_MODELS = {
  // Age 1: a twig with leaves for feathers and a seed of light at its tip; a thorn
  'e1-arrow': made(31, k => { k.cyl(0.15, 0.17, 5.6, 0, -3, 0, BARK, 4); gem(k, 0.5, 2, 2, SEED, '#6aa52a', 4, 0.3); round(k, 3, -1.9, 0.12, 2.6, () => leaf(k, 0.55, 1.7, LEAF)); tail(k, 0.3, 8.5, -3, '#74b832'); }),
  'e1-thorn': made(32, k => { k.cone(0.55, 4.6, 0, -1.2, 0, '#3f5a26', 5); k.cone(0.55, 1.2, 0, -1.2, 0, BARK, 5, 0, { rx: Math.PI }); gem(k, 0.34, 1.5, 2.3, '#d8b04a', GOLD, 4); tail(k, 0.3, 6, -1.6, '#5c9e30'); }),
  // Age 2: moon-silver arrows, a ballista's bolt with a splinter of sunlight, a boulder bound in glowing roots, a lantern fruit
  'e2-arrow': made(33, k => { k.cyl(0.13, 0.15, 6, 0, -3.2, 0, SILVER, 5, F.METAL); gem(k, 0.55, 2.5, 2.1, '#b8c6e4', '#8c9ecc', 4, 0.28); round(k, 3, -2, 0.12, 2.6, i => leaf(k, 0.5, 1.8, i ? LEAFL : SILVER)); tail(k, 0.32, 10, -3.2, '#a8b8dc', 0.42, GOLD); }),
  'e2-thorn': made(34, k => { k.cone(0.6, 5, 0, -1.4, 0, '#46602c', 5); k.cone(0.6, 1.2, 0, -1.4, 0, SILVER, 5, F.METAL, { rx: Math.PI }); gem(k, 0.4, 1.8, 2.3, '#d8b04a', GOLD, 4); tail(k, 0.34, 7.5, -1.8, '#7cb038', 0.42, GOLD); }),
  'e2-sunbolt': made(35, k => { k.cyl(0.42, 0.34, 8, 0, -5, 0, BARK, 6); k.torus(0.55, 0.14, 0, 2.6, 0, SILVER, 8, F.METAL); gem(k, 1.05, 4.6, 2.6, '#e8b84c', '#cc7c18', 5, 0.3); round(k, 4, -3.2, 0.3, 2.7, i => leaf(k, 0.8, 2.6, i % 2 ? LEAF : LEAFL)); tail(k, 0.5, 11, -5, GOLD); }),
  'e2-boulder': made(36, k => { k.ball(2.5, 0, 0, 0, '#857b69', 1); k.push().rot(0.5, 0, 0.4).torus(2.45, 0.24, 0, 0, 0, SEED, 12, G).pop(); k.push().rot(-0.9, 0.6, 0.3).torus(2.5, 0.34, 0, 0, 0, BARK, 12).pop(); round(k, 5, 0.6, 2.1, -0.9, i => leaf(k, 0.7, 1.7, i % 2 ? LEAF : LEAFL)); }),
  'e2-bomb': made(37, k => { k.ball(1.02, 0, 0.35, 0, '#b8601a', 1, G, null, 1.35); for (const [n, y, d, w, h, lean, turn, c1, c2] of [[6, 0.2, 0.86, 0.62, 2.1, 0.4, 0.5, POD, '#4c6a2a'], [6, -0.75, 0.98, 0.72, 2.2, 0.12, 0, PODL, POD], [5, -1.7, 0.7, 0.7, 2.1, -0.28, 0.3, '#4c6a2a', PODL]]) round(k, n, y, d, lean, i => { leaf(k, w, h, i % 2 ? c1 : c2); k.push().at(0.07, 0, 0).sc(0.24, 0.9, 1); leaf(k, w, h, '#8f9a4c'); k.pop(); }, turn); k.cyl(0.16, 0.3, 1.5, 0, -3.1, 0, BARK, 5); round(k, 3, -2.5, 0.14, 2.3, i => leaf(k, 0.55, 1.9, i ? PODL : '#8a7a34')); }),
  // Age 3: crystals bound in bark and vine; a splinter of sun; a spiked seed of starlight
  'e3-lance': made(38, k => { gem(k, 1, 7.4, -2.4, JADEL, JADE_, 5, 0.3); round(k, 3, -2.6, 0.75, 0.3, i => gem(k, 0.42, 3, 0, i ? JADE_ : GOLDL, i ? JADED : GOLD, 4, 0.35)); k.torus(0.95, 0.24, 0, -0.6, 0, BARK, 7); k.torus(0.85, 0.2, 0, -1.4, 0, '#6a8a3a', 7); tail(k, 0.62, 9, -2.2, JADE_); }, 0.78),
  'e3-sun': made(39, k => { gem(k, 0.85, 6.4, -1.8, '#ecc05c', '#d08a20', 5, 0.3); round(k, 3, -2, 0.6, 2.75, i => leaf(k, 0.6, 2.4, LEAF)); k.torus(0.8, 0.2, 0, -0.4, 0, BARK, 7); tail(k, 0.6, 10, -1.8, '#d69c34', 0.75, JADE_); }, 0.78),
  'e3-seed': made(40, k => { k.ball(1.25, 0, 0, 0, JADEL, 1, G); round(k, 6, 0, 0.8, -HALF, i => gem(k, 0.42, 2.2, 0, i % 2 ? JADE_ : GOLDL, i % 2 ? JADED : GOLD, 4, 0.25)); gem(k, 0.6, 3.4, 0.6, JADEL, JADE_, 5, 0.25); k.push().rot(0.4, 0, 0.5).torus(1.45, 0.18, 0, 0, 0, BARK, 9).pop(); }, 0.78),
  'e3-thorn': made(41, k => { gem(k, 0.55, 5.6, -1.6, GOLDL, GOLD, 5, 0.28); k.torus(0.5, 0.18, 0, -0.4, 0, '#46602c', 6); tail(k, 0.36, 7.5, -1.4, JADE_); }, 0.78),
  'e3-bomb': made(42, k => { gem(k, 1.35, 5.2, -2.2, JADEL, JADE_, 6, 0.4); round(k, 4, -2.2, 0.7, 2.6, i => leaf(k, 0.9, 2.8, i % 2 ? LEAF : LEAFL)); k.torus(1.3, 0.26, 0, -0.2, 0, BARK, 8); }),
  // Age 4: clear lances of light in white petals, splinters flying in step round them
  'e4-lumen': made(43, k => { gem(k, 0.95, 11, -4, PALE, JADEL, 6, 0.28); round(k, 4, -1.6, 1.5, 0.12, i => gem(k, 0.34, 3.6, 0, i % 2 ? JADE_ : VIOL, i % 2 ? JADED : VIO, 4, 0.35)); round(k, 4, -3.4, 0.7, 2.75, () => leaf(k, 0.7, 3, '#eef2ee'), 0.4); tail(k, 0.75, 13, -3.4, JADEL, 0.95, JADE_); }, 0.78),
  'e4-shard': made(44, k => { gem(k, 0.8, 7.6, -2.4, PALE, JADE_, 5, 0.3); round(k, 3, -2.6, 1.1, 0.2, i => gem(k, 0.32, 2.8, 0, VIOL, VIO, 4, 0.35)); tail(k, 0.6, 12, -2.2, JADE_, 0.7, VIO); }, 0.78),
  'e4-sun': made(45, k => { gem(k, 1.7, 6.4, -3.2, PALE, JADEL, 6, 0.5); k.push().rot(0.35, 0, 0.3).torus(2.9, 0.2, 0, 0, 0, SILVER, 14, F.METAL).pop(); round(k, 6, -0.7, 2.7, 0, i => gem(k, 0.42, 1.9, 0, i % 2 ? JADE_ : VIO, i % 2 ? JADED : VIOD, 4, 0.4)); }, 0.78),
  'e4-thorn': made(46, k => { gem(k, 0.6, 7, -2, VIOL, VIO, 5, 0.28); round(k, 3, -1.4, 0.6, 0.25, () => gem(k, 0.22, 2.2, 0, JADEL, JADE_, 4)); tail(k, 0.42, 9, -1.8, VIO, 0.5, JADE_); }, 0.78),
  'e4-bomb': made(47, k => { gem(k, 1.5, 6.6, -2.8, PALE, JADE_, 6, 0.42); round(k, 5, -2.6, 0.6, -0.28, () => leaf(k, 1, 4.4, '#eef2ee')); round(k, 5, -2.4, 1.6, 0.1, i => gem(k, 0.36, 2.6, 0, VIOL, VIO, 4), 0.6); }),
  // Age 5: stars
  'e5-star': made(48, k => { k.push(); star(k, 1.5, 3.2, 6, JADE_, VIO); k.pop(); gem(k, 0.9, 5.4, 0.4, PALE, VIOL, 5, 0.2); tail(k, 1.2, 15, -0.6, VIO, 1.5, JADE_); }, 0.66),
  'e5-nova': made(49, k => { k.ball(1.3, 0, 0, 0, PALE, 1, G); round(k, 8, 0, 1.4, -HALF, i => gem(k, 0.85, 4.6, 0, i % 2 ? JADEL : VIOL, i % 2 ? JADE_ : VIO, 4, 0.25)); gem(k, 1.4, 7.4, 1, PALE, AMBER, 5, 0.2); tail(k, 2, 18, -1, VIO, 2.4, JADE_); }, 0.66),
  'e5-mote': made(50, k => { star(k, 0.6, 1.7, 4, JADEL, AMBER); tail(k, 0.45, 7, 0, VIO); }, 0.66),
  'e5-thorn': made(51, k => { gem(k, 0.7, 8, -2, PALE, AMBER, 5, 0.28); round(k, 3, -1.6, 0.9, 0.2, i => gem(k, 0.28, 2.8, 0, i ? JADE_ : VIO, i ? JADED : VIOD, 4)); tail(k, 0.5, 11, -1.8, AMBER, 0.62, VIO); }, 0.66),
  'e5-comet': made(52, k => { star(k, 1.7, 3.2, 7, JADE_, VIO); gem(k, 1.2, 5, 0.4, PALE, JADEL, 6, 0.2); round(k, 4, -7, 1.5, 0.05, i => gem(k, 0.4, 4.4, 0, i % 2 ? AMBER : JADE_, i % 2 ? VIO : JADED, 4)); tail(k, 1.4, 14, -0.8, JADEL, 1.7, VIO); }, 0.66),
  // what bursts out of the ground (10 px high as made, root at y 0)
  'e-thorns': made(53, k => { for (const [x, z, h, r, a, b] of [[0, 0, 10, 1.15, 0.05, 0.1], [1.1, 0.7, 6.6, 0.8, 0.35, -0.3], [-0.9, 0.9, 5.4, 0.7, 0.3, 0.45]]) { k.push().at(x, -1, z).rot(a, 0, b); k.cone(r, h + 1, 0, 0, 0, '#5b4a2c', 5); k.cone(r * 0.3, h * 0.3, 0, h * 0.76, 0, SEED, 4, G); k.push().at(0, h * 0.45, 0).rot(0, 0, 1).sc(0.9); leaf(k, 0.8, 2.6, LEAF); k.pop(); k.pop(); } }),
  'e-crystals': made(54, k => { for (const [x, z, h, r, a, b, c, d] of [[0, 0, 10, 1.3, 0.04, 0.08, JADEL, JADE_], [1.3, 0.6, 6.4, 0.9, 0.3, -0.35, JADE_, JADED], [-1, 0.9, 5.2, 0.8, 0.35, 0.4, VIOL, VIO]]) { k.push().at(x, -1.4, z).rot(a, 0, b); gem(k, r, h + 1.4, 0, c, d, 5, 0.72); k.pop(); } }),
  'e-prisms': made(55, k => { for (const [x, z, h, r, a, b, c, d] of [[0, 0, 10, 1.25, 0.04, 0.08, PALE, VIOL], [1.4, 0.5, 7, 0.9, 0.28, -0.35, VIOL, VIO], [-1.1, 0.9, 6, 0.85, 0.35, 0.4, JADEL, JADE_], [-0.3, -1.3, 4.6, 0.7, -0.45, 0.1, AMBER, VIO]]) { k.push().at(x, -1.4, z).rot(a, 0, b); gem(k, r, h + 1.4, 0, c, d, 5, 0.7); k.pop(); } })
};

const LEAVES = ['leaf', '#4f9a34', '#79c444', '#a6dc5a'], PETALS = ['leaf', '#d9c074', '#e6d9a4', '#c9cc7e'], SHARDS = ['shard', JADE_, JADEL, JADED], SUNNY = ['shard', GOLD, GOLDL], MOONPETAL = ['leaf', '#e2d8a8', '#cfc98c', '#a8b86a'], JADE = ['leaf', '#7c9a44', '#b8bc6a', '#5c7c38'], PRISMS = ['shard', JADE_, JADEL, PALE, VIO];
const isThorn = w => /thorn/i.test(w.name || '');
export const ELF = {
  1: { ramp: RAMP.leaf, ramp2: RAMP.sun, c: '#a6f060', c2: '#ffe08a', core: '#f6ffd8', bits: [LEAVES, LEAVES, PETALS], spike: 'e-thorns', leaves: 1.5,
    bloom: { tip: '#d8b64a', silk: '#7fb84a', hot: '#eee49a' },
    pick: (kind, w) => isThorn(w) ? 'e1-thorn' : kind === 'arrow' || kind === 'bolt' ? 'e1-arrow' : kind === 'shell' || kind === 'ball' ? 'e2-boulder' : null,
    trails: { 'e1-arrow': { glints: 5, bits: 0.7, life: 0.4 }, 'e1-thorn': { glints: 6, bits: 0.5, c2: '#e2c676', life: 0.4 }, 'e2-boulder': { glints: 14, bits: 4, size: 1.6, life: 0.7 } } },
  2: { ramp: RAMP.leaf, ramp2: RAMP.sun, c: '#bcd870', c2: '#ecc874', core: '#f6f2cc', bits: [LEAVES, MOONPETAL, SUNNY], spike: 'e-thorns', leaves: 1.4,
    bloom: { tip: '#d0b871', silk: '#a8c466', hot: '#e8cf7c' },
    pick: (kind, w) => isThorn(w) ? 'e2-thorn' : /boulder/i.test(w.name) ? 'e2-boulder' : kind === 'arrow' || kind === 'bolt' ? 'e2-arrow' : kind === 'shell' || kind === 'rocket' ? 'e2-sunbolt' : kind === 'ball' ? 'e2-boulder' : kind === 'bomb' ? 'e2-bomb' : null,
    trails: { 'e2-arrow': { glints: 6, bits: 0.4, life: 0.45 }, 'e2-thorn': { glints: 7, bits: 0.5, c: '#b8f070', c2: '#e2c676', life: 0.4 }, 'e2-sunbolt': { ribbon: 2.6, glints: 22, bits: 1.6, c: '#ffd46a', c2: '#ffffff', size: 1.3, life: 0.45 }, 'e2-boulder': { glints: 16, bits: 5, c: '#c4f46a', size: 1.6, life: 0.7 }, 'e2-bomb': { glints: 16, bits: 6, c: '#ffbe5a', size: 1.3, life: 0.6 } } },
  3: { ramp: RAMP.leaf, ramp2: RAMP.sun, c: '#9cd858', c2: '#ecd07c', core: '#f2f4cc', bits: [SHARDS, SUNNY, LEAVES, LEAVES], spike: 'e-crystals',
    bloom: { glass: true, tip: '#d8bc5e', silk: '#9ccc58', hot: '#eeeeb4' },
    pick: (kind, w) => isThorn(w) ? 'e3-thorn' : kind === 'arrow' || kind === 'bolt' ? 'e2-arrow' : kind === 'shell' && w.minRange ? 'e3-seed' : kind === 'shell' ? 'e3-lance' : kind === 'rocket' ? 'e3-sun' : kind === 'bomb' ? 'e3-bomb' : null,
    trails: { 'e2-arrow': { glints: 6, life: 0.45 }, 'e3-thorn': { glints: 8, c2: '#e2c676', life: 0.4 }, 'e3-seed': { ribbon: 2.8, glints: 26, bits: 0.8, c2: '#ecdca0', size: 1.4, life: 0.8 }, 'e3-lance': { ribbon: 3, glints: 24, bits: 1.4, size: 1.4, life: 0.5 }, 'e3-sun': { ribbon: 2.6, glints: 26, bits: 1, c: '#ffd46a', c2: '#a4dc68', size: 1.3, life: 0.55 }, 'e3-bomb': { glints: 22, bits: 5, size: 1.5, life: 0.7 } } },
  4: { ramp: RAMP.leaf, ramp2: RAMP.sun, c: '#a8d862', c2: '#e6cc80', core: '#f4f2d2', bits: [SHARDS, SUNNY, LEAVES, PRISMS], spike: 'e-crystals',
    bloom: { glass: true, violet: 0.6, tip: '#9a88ae', silk: '#a8cc68', hot: '#f0ecbe' },
    pick: (kind, w) => isThorn(w) ? 'e4-thorn' : kind === 'shell' && w.minRange ? 'e4-sun' : kind === 'shell' ? 'e4-lumen' : kind === 'rocket' || kind === 'arrow' || kind === 'bolt' || kind === 'flak' ? 'e4-shard' : kind === 'plasma' ? 'e4-lumen' : kind === 'bomb' ? 'e4-bomb' : null,
    trails: { 'e4-thorn': { glints: 9, c: '#e2c676', c2: '#bfdc84', life: 0.4 }, 'e4-sun': { ribbon: 3.4, helix: 3, glints: 14, size: 1.3, life: 0.8 }, 'e4-lumen': { ribbon: 4, helix: 2.2, glints: 10, size: 1.3, life: 0.5 }, 'e4-shard': { ribbon: 2.8, helix: 1.5, glints: 8, size: 1.1, life: 0.5 }, 'e4-bomb': { ribbon: 3, glints: 28, bits: 3, size: 1.6, life: 0.7 } } },
  5: { ramp: RAMP.leaf, ramp2: RAMP.star, c: '#b4d468', c2: '#dcc27c', core: '#f6f0d4', bits: [PRISMS, SUNNY, JADE], spike: 'e-prisms',
    bloom: { glass: true, violet: 1, tip: '#8a76a6', silk: '#c4b87a', hot: '#f2e8c0' },
    pick: (kind, w) => isThorn(w) ? 'e5-thorn' : kind === 'flak' ? 'e5-mote' : kind === 'plasma' ? 'e5-nova' : kind === 'bomb' ? 'e5-comet' : kind === 'shell' || kind === 'rocket' || kind === 'arrow' || kind === 'bolt' ? 'e5-star' : null,
    trails: { 'e5-thorn': { glints: 10, c: '#e2c676', c2: '#e2c676', life: 0.45 }, 'e5-mote': { glints: 12, life: 0.4 }, 'e5-star': { ribbon: 4.4, helix: 3, glints: 18, bits: 1.2, size: 1.5, life: 0.8 }, 'e5-nova': { ribbon: 7, helix: 4.4, glints: 26, bits: 2.5, size: 1.9, life: 0.7 }, 'e5-comet': { ribbon: 5, helix: 2.6, glints: 26, bits: 4, size: 1.7, life: 0.9 } } }
};
