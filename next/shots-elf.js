// Lanefront "next" renderer: the elves' shots (shots.js draws them). They grow with the Ages as the elves' models do (GEP
// 2026-12-26: Ages 1 and 2 trees, Age 3 trees and magical crystals, Age 4 more crystal, Age 5 all magic crystal, and plain
// technical progress on the way): living arrows with a seed of light at the tip; moon-silver ones and shards of sunlight;
// flying crystals bound in bark; rays and lances of clear light with splinters winding round them; stars.
import { Kit, F } from './kit.js';
import { RAMP } from './toon.js';

const G = F.GLOW, HALF = Math.PI / 2, TAU = Math.PI * 2;
const BARK = '#5f422c', LEAF = '#5fa03a', LEAFL = '#8fd04a', SILVER = '#cfdae2', SEED = '#9ccc3c', GOLD = '#d69c34';
// (what glows on a model is drawn far brighter than its colour: deep colours, or all of it turns white)
const TEAL = '#17a594', TEALD = '#0a6a66', TEALL = '#46cdb8', VIO = '#8450dc', VIOD = '#5a2cb0', VIOL = '#ae82ee', ROSE = '#d654b4', WHITE = '#b4dcd6';

// a crystal along +Y: r thick, h long, its thickest at `at` of its length, foot at y; two shades, so its faces show
function gem(k, r, h, y, a, b, seg = 5, at = 0.35) { k.cone(r, h * (1 - at), 0, y + h * at, 0, a, seg, G); k.cone(r, h * at, 0, y + h * at, 0, b, seg, G, { rx: Math.PI }); }
// n of something round the shaft, each turned about it, set out by d and leaning back by lean
function round(k, n, y, d, lean, f, turn = 0) { for (let i = 0; i < n; i++) { k.push().rot(0, turn + i / n * TAU, 0).at(d, y, 0).rot(0, 0, lean); f(i); k.pop(); } }
const leaf = (k, w, h, c, f = 0) => { k.push().sc(1, 1, 0.14); k.cone(w, h * 0.68, 0, h * 0.32, 0, c, 4, f); k.cone(w, h * 0.32, 0, h * 0.32, 0, c, 4, f, { rx: Math.PI }); k.pop(); }; // (standing on its stalk)
const tail = (k, r, h, y, c, r2, c2) => { k.cone(r, h, 0, y, 0, c, 5, G, { rx: Math.PI }); if (r2) k.cone(r2, h * 0.55, 0, y + 0.02, 0, c2, 5, G, { rx: Math.PI }); }; // the streak of light a small shot draws behind it
const star = (k, r, h, n, a, b) => { k.ball(r, 0, 0, 0, WHITE, 1, G); for (let i = 0; i < n; i++) { k.push().rot(0, i / n * TAU, 0).rot(0, 0, -HALF); gem(k, r * 0.5, h, r * 0.4, i % 2 ? a : b, i % 2 ? b : a, 4, 0.25); k.pop(); } };
const made = (seed, f) => () => { const k = new Kit(seed, { jit: 0.03 }); f(k); return k.geometry(); };

export const ELF_MODELS = {
  // Age 1: a twig with leaves for feathers and a seed of light at its tip; a thorn
  'e1-arrow': made(31, k => { k.cyl(0.15, 0.17, 5.6, 0, -3, 0, BARK, 4); gem(k, 0.5, 2, 2, SEED, '#6aa52a', 4, 0.3); round(k, 3, -1.9, 0.12, 2.6, () => leaf(k, 0.55, 1.7, LEAF)); tail(k, 0.3, 8.5, -3, '#74b832'); }),
  'e1-thorn': made(32, k => { k.cone(0.55, 4.6, 0, -1.2, 0, '#3f5a26', 5); k.cone(0.55, 1.2, 0, -1.2, 0, BARK, 5, 0, { rx: Math.PI }); gem(k, 0.34, 1.5, 2.3, '#b45ad0', VIO, 4); tail(k, 0.3, 6, -1.6, '#5c9e30'); }),
  // Age 2: moon-silver arrows, a ballista's bolt with a splinter of sunlight, a boulder bound in glowing roots, a lantern fruit
  'e2-arrow': made(33, k => { k.cyl(0.13, 0.15, 6, 0, -3.2, 0, SILVER, 5, F.METAL); gem(k, 0.55, 2.5, 2.1, '#b8c6e4', '#8c9ecc', 4, 0.28); round(k, 3, -2, 0.12, 2.6, i => leaf(k, 0.5, 1.8, i ? LEAFL : SILVER)); tail(k, 0.32, 10, -3.2, '#a8b8dc', 0.42, GOLD); }),
  'e2-thorn': made(34, k => { k.cone(0.6, 5, 0, -1.4, 0, '#46602c', 5); k.cone(0.6, 1.2, 0, -1.4, 0, SILVER, 5, F.METAL, { rx: Math.PI }); gem(k, 0.4, 1.8, 2.3, '#b870d8', VIO, 4); tail(k, 0.34, 7.5, -1.8, '#7cb038', 0.42, VIO); }),
  'e2-sunbolt': made(35, k => { k.cyl(0.42, 0.34, 8, 0, -5, 0, BARK, 6); k.torus(0.55, 0.14, 0, 2.6, 0, SILVER, 8, F.METAL); gem(k, 1.05, 4.6, 2.6, '#e8b84c', '#cc7c18', 5, 0.3); round(k, 4, -3.2, 0.3, 2.7, i => leaf(k, 0.8, 2.6, i % 2 ? LEAF : LEAFL)); tail(k, 0.5, 11, -5, GOLD); }),
  'e2-boulder': made(36, k => { k.ball(2.5, 0, 0, 0, '#857b69', 1); k.push().rot(0.5, 0, 0.4).torus(2.45, 0.24, 0, 0, 0, SEED, 12, G).pop(); k.push().rot(-0.9, 0.6, 0.3).torus(2.5, 0.34, 0, 0, 0, BARK, 12).pop(); round(k, 5, 0.6, 2.1, -0.9, i => leaf(k, 0.7, 1.7, i % 2 ? LEAF : LEAFL)); }),
  'e2-bomb': made(37, k => { k.ball(1.35, 0, 0, 0, '#dc8420', 1, G, null, 1.25); round(k, 5, -1.7, 0.5, -0.32, i => leaf(k, 0.85, 3.3, i % 2 ? LEAF : LEAFL)); k.cyl(0.14, 0.2, 1.4, 0, -3, 0, BARK, 4); round(k, 3, -2.7, 0.1, 2.2, () => leaf(k, 0.7, 2, LEAFL)); }),
  // Age 3: crystals bound in bark and vine; a splinter of sun; a spiked seed of starlight
  'e3-lance': made(38, k => { gem(k, 1, 7.4, -2.4, TEALL, TEAL, 5, 0.3); round(k, 3, -2.6, 0.75, 0.3, i => gem(k, 0.42, 3, 0, i ? TEAL : VIOL, i ? TEALD : VIO, 4, 0.35)); k.torus(0.95, 0.24, 0, -0.6, 0, BARK, 7); k.torus(0.85, 0.2, 0, -1.4, 0, '#6a8a3a', 7); tail(k, 0.62, 9, -2.2, TEAL); }),
  'e3-sun': made(39, k => { gem(k, 0.85, 6.4, -1.8, '#ecc05c', '#d08a20', 5, 0.3); round(k, 3, -2, 0.6, 2.75, i => leaf(k, 0.6, 2.4, LEAF)); k.torus(0.8, 0.2, 0, -0.4, 0, BARK, 7); tail(k, 0.6, 10, -1.8, '#d69c34', 0.75, TEAL); }),
  'e3-seed': made(40, k => { k.ball(1.25, 0, 0, 0, TEALL, 1, G); round(k, 6, 0, 0.8, -HALF, i => gem(k, 0.42, 2.2, 0, i % 2 ? TEAL : VIOL, i % 2 ? TEALD : VIO, 4, 0.25)); gem(k, 0.6, 3.4, 0.6, TEALL, TEAL, 5, 0.25); k.push().rot(0.4, 0, 0.5).torus(1.45, 0.18, 0, 0, 0, BARK, 9).pop(); }),
  'e3-thorn': made(41, k => { gem(k, 0.55, 5.6, -1.6, VIOL, VIO, 5, 0.28); k.torus(0.5, 0.18, 0, -0.4, 0, '#46602c', 6); tail(k, 0.36, 7.5, -1.4, TEAL); }),
  'e3-bomb': made(42, k => { gem(k, 1.35, 5.2, -2.2, TEALL, TEAL, 6, 0.4); round(k, 4, -2.2, 0.7, 2.6, i => leaf(k, 0.9, 2.8, i % 2 ? LEAF : LEAFL)); k.torus(1.3, 0.26, 0, -0.2, 0, BARK, 8); }),
  // Age 4: clear lances of light in white petals, splinters flying in step round them
  'e4-lumen': made(43, k => { gem(k, 0.95, 11, -4, WHITE, TEALL, 6, 0.28); round(k, 4, -1.6, 1.5, 0.12, i => gem(k, 0.34, 3.6, 0, i % 2 ? TEAL : VIOL, i % 2 ? TEALD : VIO, 4, 0.35)); round(k, 4, -3.4, 0.7, 2.75, () => leaf(k, 0.7, 3, '#eef2ee'), 0.4); tail(k, 0.75, 13, -3.4, TEALL, 0.95, TEAL); }),
  'e4-shard': made(44, k => { gem(k, 0.8, 7.6, -2.4, WHITE, TEAL, 5, 0.3); round(k, 3, -2.6, 1.1, 0.2, i => gem(k, 0.32, 2.8, 0, VIOL, VIO, 4, 0.35)); tail(k, 0.6, 12, -2.2, TEAL, 0.7, VIO); }),
  'e4-sun': made(45, k => { gem(k, 1.7, 6.4, -3.2, WHITE, TEALL, 6, 0.5); k.push().rot(0.35, 0, 0.3).torus(2.9, 0.2, 0, 0, 0, SILVER, 14, F.METAL).pop(); round(k, 6, -0.7, 2.7, 0, i => gem(k, 0.42, 1.9, 0, i % 2 ? TEAL : VIO, i % 2 ? TEALD : VIOD, 4, 0.4)); }),
  'e4-thorn': made(46, k => { gem(k, 0.6, 7, -2, VIOL, VIO, 5, 0.28); round(k, 3, -1.4, 0.6, 0.25, () => gem(k, 0.22, 2.2, 0, TEALL, TEAL, 4)); tail(k, 0.42, 9, -1.8, VIO, 0.5, TEAL); }),
  'e4-bomb': made(47, k => { gem(k, 1.5, 6.6, -2.8, WHITE, TEAL, 6, 0.42); round(k, 5, -2.6, 0.6, -0.28, () => leaf(k, 1, 4.4, '#eef2ee')); round(k, 5, -2.4, 1.6, 0.1, i => gem(k, 0.36, 2.6, 0, VIOL, VIO, 4), 0.6); }),
  // Age 5: stars
  'e5-star': made(48, k => { k.push(); star(k, 1.5, 3.2, 6, TEAL, VIO); k.pop(); gem(k, 0.9, 5.4, 0.4, WHITE, VIOL, 5, 0.2); tail(k, 1.2, 15, -0.6, VIO, 1.5, TEAL); }),
  'e5-nova': made(49, k => { k.ball(2.4, 0, 0, 0, WHITE, 1, G); round(k, 8, 0, 1.4, -HALF, i => gem(k, 0.85, 4.6, 0, i % 2 ? TEALL : VIOL, i % 2 ? TEAL : VIO, 4, 0.25)); gem(k, 1.4, 7.4, 1, WHITE, ROSE, 5, 0.2); tail(k, 2, 18, -1, VIO, 2.4, TEAL); }),
  'e5-mote': made(50, k => { star(k, 0.6, 1.7, 4, TEALL, ROSE); tail(k, 0.45, 7, 0, VIO); }),
  'e5-thorn': made(51, k => { gem(k, 0.7, 8, -2, WHITE, ROSE, 5, 0.28); round(k, 3, -1.6, 0.9, 0.2, i => gem(k, 0.28, 2.8, 0, i ? TEAL : VIO, i ? TEALD : VIOD, 4)); tail(k, 0.5, 11, -1.8, ROSE, 0.62, VIO); }),
  'e5-comet': made(52, k => { star(k, 1.7, 3.2, 7, TEAL, VIO); gem(k, 1.2, 5, 0.4, WHITE, TEALL, 6, 0.2); round(k, 4, -7, 1.5, 0.05, i => gem(k, 0.4, 4.4, 0, i % 2 ? ROSE : TEAL, i % 2 ? VIO : TEALD, 4)); tail(k, 1.4, 14, -0.8, TEALL, 1.7, VIO); }),
  // what bursts out of the ground (10 px high as made, root at y 0)
  'e-thorns': made(53, k => { for (const [x, z, h, r, a, b] of [[0, 0, 10, 1.15, 0.05, 0.1], [1.1, 0.7, 6.6, 0.8, 0.35, -0.3], [-0.9, 0.9, 5.4, 0.7, 0.3, 0.45]]) { k.push().at(x, -1, z).rot(a, 0, b); k.cone(r, h + 1, 0, 0, 0, '#5b4a2c', 5); k.cone(r * 0.3, h * 0.3, 0, h * 0.76, 0, SEED, 4, G); k.push().at(0, h * 0.45, 0).rot(0, 0, 1).sc(0.9); leaf(k, 0.8, 2.6, LEAF); k.pop(); k.pop(); } }),
  'e-crystals': made(54, k => { for (const [x, z, h, r, a, b, c, d] of [[0, 0, 10, 1.3, 0.04, 0.08, TEALL, TEAL], [1.3, 0.6, 6.4, 0.9, 0.3, -0.35, TEAL, TEALD], [-1, 0.9, 5.2, 0.8, 0.35, 0.4, VIOL, VIO]]) { k.push().at(x, -1.4, z).rot(a, 0, b); gem(k, r, h + 1.4, 0, c, d, 5, 0.72); k.pop(); } }),
  'e-prisms': made(55, k => { for (const [x, z, h, r, a, b, c, d] of [[0, 0, 10, 1.25, 0.04, 0.08, WHITE, VIOL], [1.4, 0.5, 7, 0.9, 0.28, -0.35, VIOL, VIO], [-1.1, 0.9, 6, 0.85, 0.35, 0.4, TEALL, TEAL], [-0.3, -1.3, 4.6, 0.7, -0.45, 0.1, ROSE, VIO]]) { k.push().at(x, -1.4, z).rot(a, 0, b); gem(k, r, h + 1.4, 0, c, d, 5, 0.7); k.pop(); } })
};

const LEAVES = ['leaf', '#4f9a34', '#79c444', '#a6dc5a'], PETALS = ['leaf', '#ffd6ea', '#fff4f8', '#ffe9b0'], SHARDS = ['shard', TEAL, TEALL, TEALD], AMETHYST = ['shard', VIO, VIOL], STARS = ['star', WHITE, TEALL, ROSE, VIOL], PRISMS = ['shard', TEAL, VIO, ROSE, WHITE];
const isThorn = w => /thorn/i.test(w.name || '');
export const ELF = {
  1: { ramp: RAMP.leaf, ramp2: RAMP.sun, c: '#a6f060', c2: '#ffe08a', core: '#f6ffd8', bits: [LEAVES, LEAVES, PETALS], spike: 'e-thorns', swirl: 1.5, leaves: 1.7,
    bloom: { dim: [0.3, 0.6, 0.12], haze: 0.16, spark: '#e4ff9a' },
    pick: (kind, w) => isThorn(w) ? 'e1-thorn' : kind === 'arrow' || kind === 'bolt' ? 'e1-arrow' : kind === 'shell' || kind === 'ball' ? 'e2-boulder' : null,
    trails: { 'e1-arrow': { glints: 5, bits: 0.7, life: 0.4 }, 'e1-thorn': { glints: 6, bits: 0.5, c2: '#c98bff', life: 0.4 }, 'e2-boulder': { glints: 14, bits: 4, size: 1.6, life: 0.7 } } },
  2: { ramp: RAMP.moon, ramp2: RAMP.leaf, c: '#dce8ff', c2: '#ffdf8c', core: '#ffffff', bits: [LEAVES, PETALS, ['shard', '#d69c34', '#e8d8a0']], spike: 'e-thorns', swirl: 1.6, leaves: 1.6,
    bloom: { dim: [0.42, 0.5, 0.82], haze: 0.16, spark: '#fff0b8' },
    pick: (kind, w) => isThorn(w) ? 'e2-thorn' : /boulder/i.test(w.name) ? 'e2-boulder' : kind === 'arrow' || kind === 'bolt' ? 'e2-arrow' : kind === 'shell' || kind === 'rocket' ? 'e2-sunbolt' : kind === 'ball' ? 'e2-boulder' : kind === 'bomb' ? 'e2-bomb' : null,
    trails: { 'e2-arrow': { glints: 6, bits: 0.4, life: 0.45 }, 'e2-thorn': { glints: 7, bits: 0.5, c: '#b8f070', c2: '#c98bff', life: 0.4 }, 'e2-sunbolt': { ribbon: 2.6, glints: 22, bits: 1.6, c: '#ffd46a', c2: '#ffffff', size: 1.3, life: 0.45 }, 'e2-boulder': { glints: 16, bits: 5, c: '#c4f46a', size: 1.6, life: 0.7 }, 'e2-bomb': { glints: 16, bits: 6, c: '#ffbe5a', size: 1.3, life: 0.6 } } },
  3: { ramp: RAMP.crystal, ramp2: RAMP.leaf, c: '#4df0d6', c2: '#ffe08a', core: '#e8fffa', bits: [SHARDS, SHARDS, AMETHYST, LEAVES], spike: 'e-crystals',
    bloom: { dim: [0.2, 0.6, 0.54], haze: 0.17, spark: '#c8fff2' },
    pick: (kind, w) => isThorn(w) ? 'e3-thorn' : kind === 'arrow' || kind === 'bolt' ? 'e2-arrow' : kind === 'shell' && w.minRange ? 'e3-seed' : kind === 'shell' ? 'e3-lance' : kind === 'rocket' ? 'e3-sun' : kind === 'bomb' ? 'e3-bomb' : null,
    trails: { 'e2-arrow': { glints: 6, life: 0.45 }, 'e3-thorn': { glints: 8, c2: '#c98bff', life: 0.4 }, 'e3-seed': { ribbon: 2.8, glints: 26, bits: 0.8, c2: '#e2c4ff', size: 1.4, life: 0.8 }, 'e3-lance': { ribbon: 3, glints: 24, bits: 1.4, size: 1.4, life: 0.5 }, 'e3-sun': { ribbon: 2.6, glints: 26, bits: 1, c: '#ffd46a', c2: '#4df0d6', size: 1.3, life: 0.55 }, 'e3-bomb': { glints: 22, bits: 5, size: 1.5, life: 0.7 } } },
  4: { ramp: RAMP.crystal, ramp2: RAMP.star, c: '#7dfbe6', c2: '#cf9bff', core: '#ffffff', bits: [SHARDS, SHARDS, AMETHYST], spike: 'e-crystals',
    bloom: { dim: [0.16, 0.7, 0.66], haze: 0.18, spark: '#eaffff' },
    pick: (kind, w) => isThorn(w) ? 'e4-thorn' : kind === 'shell' && w.minRange ? 'e4-sun' : kind === 'shell' ? 'e4-lumen' : kind === 'rocket' || kind === 'arrow' || kind === 'bolt' || kind === 'flak' ? 'e4-shard' : kind === 'plasma' ? 'e4-lumen' : kind === 'bomb' ? 'e4-bomb' : null,
    trails: { 'e4-thorn': { glints: 9, c: '#c98bff', c2: '#7dfbe6', life: 0.4 }, 'e4-sun': { ribbon: 3.4, helix: 3, glints: 14, size: 1.3, life: 0.8 }, 'e4-lumen': { ribbon: 4, helix: 2.2, glints: 10, size: 1.3, life: 0.5 }, 'e4-shard': { ribbon: 2.8, helix: 1.5, glints: 8, size: 1.1, life: 0.5 }, 'e4-bomb': { ribbon: 3, glints: 28, bits: 3, size: 1.6, life: 0.7 } } },
  5: { ramp: RAMP.star, ramp2: RAMP.crystal, c: '#c98bff', c2: '#6ffbe6', core: '#ffffff', bits: [PRISMS, STARS, STARS], spike: 'e-prisms',
    bloom: { dim: [0.5, 0.32, 0.85], haze: 0.2, spark: '#ffe6ff' },
    pick: (kind, w) => isThorn(w) ? 'e5-thorn' : kind === 'flak' ? 'e5-mote' : kind === 'plasma' ? 'e5-nova' : kind === 'bomb' ? 'e5-comet' : kind === 'shell' || kind === 'rocket' || kind === 'arrow' || kind === 'bolt' ? 'e5-star' : null,
    trails: { 'e5-thorn': { glints: 10, c: '#ff9be0', c2: '#c98bff', life: 0.45 }, 'e5-mote': { glints: 12, life: 0.4 }, 'e5-star': { ribbon: 4.4, helix: 3, glints: 18, bits: 1.2, size: 1.5, life: 0.8 }, 'e5-nova': { ribbon: 7, helix: 4.4, glints: 26, bits: 2.5, size: 1.9, life: 0.7 }, 'e5-comet': { ribbon: 5, helix: 2.6, glints: 26, bits: 4, size: 1.7, life: 0.9 } } }
};
