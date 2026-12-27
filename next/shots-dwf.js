// Lanefront "next" renderer: the dwarves' shots (shots.js draws them): matter, fire and smoke, where the elves' are light. They
// grow with the Ages as the dwarves' models do (GEP 2026-12-26: Ages 1 and 2 stone and fire, Ages 3 to 5 iron and fire, and plain
// technical progress on the way): fire bolts and red-hot heads; stone balls bound in iron, powder kegs with their fuse alight;
// riveted iron shells on a tail of coal smoke; drill-nosed steel wound with hot coils; molten cores in cages of black iron.
import { Kit, F } from './kit.js';
import { RAMP } from './toon.js';

const G = F.GLOW, M = F.METAL, HALF = Math.PI / 2, TAU = Math.PI * 2;
const STONE = '#b9ae9b', STONED = '#8b8171', WOOD = '#8f663b', BRONZE = '#c08442', IRON = '#6d665e', IRONL = '#9d958b', BRASS = '#d3a34a', STEEL = '#bdbab3', COPPER = '#cc7038', BLACK = '#3c3630', GOLD = '#e0ab48'; // (light: a shot is a few points wide on the screen, its dark side up)
// (what glows on a model is drawn far brighter than its colour: deep colours, or all of it turns white)
const RED = '#a52c08', HOT = '#d4500e', FLAME = '#e08018', WHITE = '#dc9a40';

// a tail of fire behind it: r thick, h long, from y down. No part of the model (a cone of one colour, from the side): exhaust.js draws it, every frame anew
const tail = (k, r, h, y) => { k.fire = { r, h, y, L: 'forge' }; };
const fins = (k, n, w, h, y, c, d = 0.14) => { for (let i = 0; i < n; i++) k.box(w, h, d, 0, y, 0, c, 0, { ry: i / n * Math.PI }); };
const band = (k, r, t, y, c, f = M, seg = 9) => k.torus(r, t, 0, y, 0, c, seg, f); // (a hoop round the shaft)
// n of something round the shaft
const round = (k, n, f, turn = 0) => { for (let i = 0; i < n; i++) { k.push().rot(0, turn + i / n * TAU, 0); f(i); k.pop(); } };
// a drill's nose: rings of steel, smaller and smaller, the hot cut showing between them
const drill = (k, r, h, y, n = 4) => { k.cone(r * 0.86, h, 0, y, 0, HOT, 7, G); for (let i = 0; i < n; i++) { const q = i / n; k.push().rot(0, i * 0.5, 0.1).cyl(r * (1 - q) * 0.92, r * (1 - q) * 1.06, h / n * 0.62, 0, y + h * q + 0.04, 0, i % 2 ? STEEL : IRONL, 7, 0).pop(); } };
const made = (seed, f) => () => { const k = new Kit(seed, { jit: 0.05 }); f(k); const g = k.geometry(); g.userData.fire = k.fire; return g; };

export const DWF_MODELS = {
  // Age 1: a stout bolt with a burning rag of pitch at its neck; the bolt engine's, its great bronze-bound head red hot; a hewn stone
  'd1-bolt': made(61, k => { k.cyl(0.24, 0.24, 5.2, 0, -2.8, 0, WOOD, 5); k.cone(0.5, 1.5, 0, 2.4, 0, IRONL, 4, 0); k.ball(0.55, 0, 1.7, 0, HOT, 0, G, null, 1.3); fins(k, 2, 1.2, 1.1, -2.7, STONED, 0.12); tail(k, 0.42, 3.6, 1.2); }),
  'd1-great': made(62, k => { k.cyl(0.42, 0.36, 8, 0, -5, 0, WOOD, 6); band(k, 0.55, 0.17, 2.6, BRONZE); band(k, 0.5, 0.14, -1.2, BRONZE); k.cone(1.15, 3.4, 0, 3, 0, RED, 4, G); k.cone(1.2, 1.1, 0, 3.02, 0, BRONZE, 4, M, { rx: Math.PI }); fins(k, 3, 2, 1.9, -4.8, IRON, 0.16); tail(k, 0.6, 5, 2.4); }),
  'd1-stone': made(63, k => { k.ball(1.7, 0, 0, 0, STONE, 1); k.push().rot(0.5, 0, 0.4); band(k, 1.62, 0.2, 0, HOT, G, 10); k.pop(); tail(k, 0.9, 4, -0.8); }),
  // Age 2: a stone ball bound in iron, fire in its seams; a bomb with a bronze neck and a lit fuse; a keg of powder; fire shot
  'd2-ball': made(64, k => { k.ball(1.95, 0, 0, 0, STONE, 1); k.push().rot(0.4, 0, 0.3); band(k, 1.95, 0.26, 0, IRON, 0, 12); k.pop(); k.push().rot(1.5, 0.5, 0.2); band(k, 1.95, 0.26, 0, IRON, 0, 12); k.pop(); k.push().rot(0.9, 1.4, 0.6); band(k, 1.9, 0.17, 0, HOT, G, 12); k.pop(); tail(k, 1.3, 6.5, -0.7); }),
  'd2-bomb': made(65, k => { k.ball(1.5, 0, 0, 0, IRON, 1, 0); band(k, 1.52, 0.22, 0, BRONZE); k.cyl(0.55, 0.45, 0.8, 0, -2.1, 0, BRONZE, 7, M); tail(k, 0.4, 2.6, -2.1, FLAME, WHITE); }),
  'd2-keg': made(66, k => { k.cyl(1.05, 1.45, 2.2, 0, -2.3, 0, WOOD, 9); k.cyl(1.45, 1.05, 2.2, 0, -0.1, 0, '#7a5733', 9); for (const [y, r] of [[-1.9, 1.16], [-0.8, 1.38], [0.7, 1.38], [1.8, 1.16]]) band(k, r, 0.15, y, IRON, 0, 10); k.cone(0.5, 0.9, 0, 2, 0, IRONL, 6, 0); k.cyl(0.13, 0.13, 0.9, 0, -3.1, 0, STONED, 4); tail(k, 0.45, 2.6, -3, FLAME, WHITE); }),
  'd2-fire': made(67, k => { k.ball(0.85, 0, 0, 0, RED, 0, G); k.push().rot(0.5, 0, 0.5); band(k, 0.85, 0.16, 0, IRON, 0, 7); k.pop(); tail(k, 0.6, 4.5, -0.3); }),
  // Age 3: riveted iron on a tail of coal smoke
  'd3-shell': made(68, k => { k.cyl(0.95, 0.95, 3.2, 0, -2, 0, IRON, 8, 0); band(k, 0.97, 0.17, -1.2, BRASS); k.cone(0.95, 2.4, 0, 1.2, 0, IRONL, 8, 0); band(k, 0.9, 0.13, 1.2, HOT, G, 8); tail(k, 0.75, 5.5, -2); }),
  'd3-spike': made(69, k => { k.cyl(0.42, 0.5, 5.4, 0, -3, 0, IRON, 6, 0); k.cone(0.62, 2.4, 0, 2.4, 0, STEEL, 6, M); band(k, 0.55, 0.15, 2.3, HOT, G, 7); fins(k, 2, 2.1, 1.7, -3, IRONL); tail(k, 0.62, 6.5, -3); }),
  'd3-mortar': made(70, k => { k.ball(1.35, 0, 0.5, 0, IRON, 1, 0, null, 1.15); k.cone(1.15, 3, 0, 0, 0, IRON, 7, 0, { rx: Math.PI }); k.cyl(0.4, 0.3, 0.8, 0, 1.8, 0, BRASS, 6, M); band(k, 1.36, 0.15, 0.4, HOT, G, 10); fins(k, 3, 2.2, 1.2, -3.2, IRONL); tail(k, 0.45, 3.4, -2.8); }),
  'd3-siege': made(71, k => { k.cyl(1.4, 1.4, 4.6, 0, -3, 0, IRON, 9, 0); for (const y of [-2.3, -1.6]) band(k, 1.43, 0.2, y, BRASS, M, 11); k.cone(1.4, 3.4, 0, 1.6, 0, IRONL, 9, 0); band(k, 1.36, 0.19, 1.6, HOT, G, 11); round(k, 6, () => k.ball(0.2, 1.42, 0.2, 0, IRONL, 0, 0)); tail(k, 1.15, 9, -3); }),
  'd3-bomb': made(72, k => { k.cyl(1.35, 1.35, 3.6, 0, -1.8, 0, IRON, 9, 0); k.cone(1.35, 1.8, 0, 1.8, 0, IRONL, 9, 0); for (const y of [-1.2, 1.4]) band(k, 1.38, 0.17, y, BRASS, M, 11); band(k, 1.37, 0.15, 0.1, HOT, G, 11); k.cone(1.35, 1.6, 0, -1.8, 0, IRON, 9, 0, { rx: Math.PI }); fins(k, 2, 3.4, 1.7, -3.6, IRONL, 0.2); }),
  // Age 4: a drill for a nose, steel, copper coils glowing in between
  'd4-bore': made(73, k => { k.cyl(1, 1, 3.6, 0, -2.6, 0, STEEL, 9, M); for (const y of [-2, -1.1, -0.2]) { band(k, 1.02, 0.17, y, COPPER, M, 10); band(k, 0.98, 0.13, y + 0.45, HOT, G, 10); } drill(k, 1.2, 3.8, 1); tail(k, 0.85, 8, -2.6, HOT, WHITE); }),
  'd4-rail': made(74, k => { k.cone(0.5, 7, 0, -0.6, 0, FLAME, 6, G); k.cone(0.5, 3, 0, -0.6, 0, HOT, 6, G, { rx: Math.PI }); round(k, 3, () => k.push().at(0.75, -1.6, 0).rot(0, 0, 0.08).tbox(0.5, 0.36, 0.14, 0.12, 4.4, 0, 0, 0, STEEL, M).pop()); band(k, 0.8, 0.16, -0.6, COPPER); tail(k, 0.6, 12, -2.4, FLAME, WHITE); }),
  'd4-rocket': made(75, k => { k.cyl(0.62, 0.62, 4.8, 0, -3, 0, IRONL, 7, 0); for (const y of [-1.9, 0.6]) band(k, 0.64, 0.14, y, COPPER, M, 8); drill(k, 0.78, 2.4, 1.8, 3); fins(k, 2, 2.6, 1.5, -3, IRON, 0.16); }), // (its fire: exhaust.js, by `motor` below)
  'd4-slug': made(76, k => { k.cyl(1.15, 1.15, 4, 0, -2.8, 0, STEEL, 9, M); for (const y of [-2.2, -1.2, -0.2]) { band(k, 1.18, 0.19, y, COPPER, M, 11); band(k, 1.12, 0.14, y + 0.5, HOT, G, 11); } k.cone(1.15, 3, 0, 1.2, 0, RED, 9, G); tail(k, 0.9, 7, -2.8, HOT, WHITE); }),
  // Age 5: molten cores held in black iron and gold
  'd5-core': made(77, k => { k.ball(1.75, 0, 0, 0, HOT, 1, G); for (const [x, z] of [[0, 0], [HALF, 0], [0, HALF]]) { k.push().rot(x + 0.3, 0.4, z + 0.2); band(k, 1.95, 0.27, 0, BLACK, 0, 8); k.pop(); } round(k, 4, () => k.box(0.5, 0.5, 0.5, 2, -0.25, 0, GOLD, M)); k.cone(0.9, 1.7, 0, 1.6, 0, GOLD, 4, M); tail(k, 1.5, 10, -0.9, HOT, WHITE); }),
  'd5-slug': made(78, k => { k.cyl(1.5, 1.15, 4.6, 0, -2.4, 0, BLACK, 8, 0); for (const y of [-1.4, 1.3]) band(k, 1.42, 0.2, y, GOLD, M, 8); round(k, 4, () => k.box(0.2, 2.2, 0.5, 1.36, -1, 0, HOT, G)); k.cone(1.15, 2, 0, 2.2, 0, WHITE, 8, G); tail(k, 1.4, 15, -2.4, HOT, WHITE); }),
  'd5-ember': made(79, k => { k.ball(0.8, 0, 0, 0, FLAME, 0, G); k.push().rot(0.7, 0, 0.5); band(k, 0.95, 0.17, 0, BLACK, 0, 8); k.pop(); tail(k, 0.62, 6.5, -0.2, HOT, WHITE); }),
  'd5-lance': made(80, k => { k.cyl(0.62, 0.62, 5, 0, -3, 0, BLACK, 8, 0); band(k, 0.66, 0.16, 1.7, GOLD, M, 8); band(k, 0.66, 0.16, -2.4, GOLD, M, 8); k.cone(0.72, 3, 0, 2, 0, FLAME, 6, G); round(k, 4, () => k.box(0.18, 3, 0.3, 0.56, -2, 0, HOT, G)); fins(k, 2, 2.8, 1.6, -3, BLACK, 0.2); tail(k, 0.75, 10, -3, HOT, WHITE); }),
  'd5-heart': made(81, k => { k.ball(2.5, 0, 0, 0, FLAME, 1, G); k.ball(1.7, 0, 1.6, 0, WHITE, 1, G); round(k, 6, () => k.push().at(2.7, -1.2, 0).rot(0, 0, 0.3).tbox(0.4, 1.7, 0.24, 0.5, 3, 0, 0, 0, BLACK, 0).pop()); k.push().rot(0.2, 0, 0.1); band(k, 2.75, 0.24, -1, GOLD, M, 12); k.pop(); tail(k, 2.2, 15, -1.2, HOT, FLAME); }),
  // what a blast heaves out of the ground (10 px high as made, root at y 0): slabs of rock with fire at their feet; rock run through with melt
  'd-slabs': made(82, k => {
    for (const [x, z, h, w, a, b] of [[0, 0, 8.2, 2.5, 0.06, 0.12], [1.9, 0.7, 5.4, 1.9, 0.38, -0.42], [-1.7, 1, 4.6, 1.8, 0.3, 0.5], [0.5, -1.7, 3.5, 1.5, -0.5, -0.1]]) { // (each broken into beds that have slipped on one another; the fire shows only in the lowest seams)
      k.push().at(x, -1.3, z).rot(a, x * 1.3, b); k.cone(w * 0.47, h * 0.4, 0, 0.4, 0, RED, 5, G);
      for (let i = 0; i < 4; i++) { const q = i / 4.2; k.push().rot(i % 2 ? 0.09 : -0.07, i * 0.7, 0.08 - i * 0.05).tbox(w * (1 - q * 0.88), w * 0.72 * (1 - q * 0.85), w * (0.84 - q * 0.8), w * 0.56 * (1 - q), h * 0.3, (i % 2 ? 0.1 : -0.08) * w, 0.7 + h * q * 0.98, 0, ['#352e27', '#453c33', '#564c40', '#675c4e'][i]).pop(); }
      k.pop();
    }
    round(k, 6, i => k.ball(0.42 + (i % 3) * 0.16, 2.9 + (i % 2) * 0.7, 0.1, 0, i % 2 ? '#3d352d' : '#5d5347', 0), 0.4);
  }),
  // (rock pushed up out of the ground, dark but for the seams near its foot that the melt still shines through)
  'd-magma': made(83, k => { for (const [x, z, h, w, a, b] of [[0, 0, 10, 2.6, 0.04, 0.08], [1.9, 0.5, 7, 2, 0.3, -0.35], [-1.7, 1, 5.6, 1.9, 0.35, 0.42], [-0.4, -1.8, 4.6, 1.7, -0.45, 0.1], [2.7, -1.5, 3, 1.5, -0.3, -0.55], [-2.6, -1, 2.6, 1.4, -0.2, 0.62]]) {
    const H = h + 1.4; k.push().at(x, -1.4, z).rot(a, x, b); k.cone(w * 0.5, H, 0, 0, 0, BLACK, 5, 0); k.cone(w * 0.34, H * 0.58, w * 0.2, 0, w * 0.12, '#3a332d', 4, 0, { rz: -0.1 });
    for (let i = 0; i < 2; i++) k.push().rot(0, 0.5 + i * 1.7 + x, 0).tbox(w * 0.1, w * 0.95, w * 0.02, w * 0.95 * 0.42, H * 0.56, 0, 0.2, 0, HOT, G).pop(); k.pop(); } })
};

const SLAG = ['slag', RED, HOT, FLAME], ROCK = ['rock', STONE, STONED, '#4f463b'], CLOD = ['rock', '#6b5636', '#4d4036', STONED], SCRAP = ['scrap', IRON, IRONL, '#55504a'], SHARP = ['scrap', STEEL, IRONL, COPPER], CRUST = ['rock', BLACK, '#3a332d'], GILT = ['scrap', BLACK, GOLD];
const SOOT = [[0.1, 0.09, 0.082], [0.26, 0.245, 0.23]], POWDER = [[0.62, 0.59, 0.55], [0.78, 0.76, 0.72]];
const lob = (kind, w) => kind === 'shell' && w.minRange;
export const DWF = {
  1: { ramp: RAMP.fire, ramp2: RAMP.powder, c: '#ff9238', c2: '#ffcf7a', core: '#ffdca0', bits: [SLAG, ROCK, ROCK], spike: 'd-slabs', gun: 1, wave: 0.25, embers: 1,
    style: { art: ['boomA', 'boomA', 'burstB'], ramp: RAMP.fire, heat: 0, smoke: [[0.26, 0.235, 0.21], [0.44, 0.41, 0.375]], core: [1, 0.7, 0.4], glow: '#ff8a34', dirt: 1.3, fireK: 0.85, puffs: 1.1 },
    pick: (kind, w) => kind === 'bolt' || kind === 'arrow' ? (w.minRange || (w.dmg || 0) > 160 ? 'd1-great' : 'd1-bolt') : kind === 'ball' || kind === 'shell' ? 'd1-stone' : null,
    trails: { 'd1-bolt': { glints: 5, smoke: 2.2, puff: 0.42, life: 0.4 }, 'd1-great': { glints: 12, smoke: 6, puff: 0.7, size: 1.3, life: 0.5, bits: 0.5 }, 'd1-stone': { glints: 14, smoke: 7, puff: 0.95, bits: 1.5, size: 1.4, life: 0.6 } } },
  2: { ramp: RAMP.powder, ramp2: RAMP.fire, c: '#ffa04a', c2: '#ffdf9c', core: '#ffe9c0', bits: [ROCK, ROCK, SLAG, CLOD], spike: 'd-slabs', gun: 2, wave: 0.3, embers: 1,
    style: { art: ['boomA', 'boomA', 'burstB'], ramp: RAMP.powder, heat: 0.02, smoke: [[0.56, 0.52, 0.47], [0.74, 0.71, 0.66]], core: [1, 0.78, 0.5], glow: '#ff9a48', dirt: 1.4, fireK: 0.95, puffs: 1.7 },
    pick: (kind, w) => lob(kind, w) ? 'd2-bomb' : kind === 'shell' || kind === 'ball' || kind === 'rocket' ? 'd2-ball' : kind === 'flak' ? 'd2-fire' : kind === 'bomb' ? 'd2-keg' : kind === 'bolt' || kind === 'arrow' ? 'd1-great' : null,
    trails: { 'd1-great': { glints: 12, smoke: 6, puff: 0.7, size: 1.3, life: 0.5 }, 'd2-bomb': { glints: 16, size: 1.2, life: 0.6, line: 1 }, 'd2-ball': { glints: 20, smoke: 9, puff: 1.15, tint: POWDER, bits: 1.2, size: 1.5, life: 0.5 }, 'd2-keg': { glints: 18, smoke: 9, puff: 0.7, tint: POWDER, size: 1.3, life: 0.6 }, 'd2-fire': { glints: 9, smoke: 5, puff: 0.6, tint: POWDER, life: 0.4 } } },
  3: { ramp: RAMP.fire, ramp2: RAMP.steel, c: '#ff8428', c2: '#ffc864', core: '#ffe2ae', bits: [SCRAP, SCRAP, SLAG, CLOD], spike: 'd-slabs', gun: 3, wave: 0.35, embers: 1.2,
    style: { art: ['boomA', 'boomB', 'boomA'], ramp: RAMP.fire, heat: 0.02, smoke: [[0.052, 0.046, 0.041], [0.145, 0.132, 0.12]], core: [1, 0.68, 0.36], glow: '#ff7a28', dirt: 1.15, fireK: 1.1, puffs: 1.3 },
    pick: (kind, w) => lob(kind, w) ? ((w.dmg || 0) > 250 ? 'd3-siege' : 'd3-mortar') : kind === 'shell' || kind === 'ball' ? ((w.dmg || 0) > 900 ? 'd3-siege' : 'd3-shell') : kind === 'rocket' ? 'd3-spike' : kind === 'bomb' ? 'd3-bomb' : kind === 'flak' ? 'd2-fire' : null,
    trails: { 'd3-mortar': { glints: 9, size: 1.1, life: 0.5, line: 1 }, 'd3-siege': { ribbon: 3.4, glints: 20, smoke: 7, puff: 1.2, tint: SOOT, size: 1.7, life: 0.6, line: 1 }, 'd3-shell': { ribbon: 2.4, glints: 14, smoke: 7, puff: 0.95, tint: SOOT, size: 1.4, life: 0.45 }, 'd3-spike': { ribbon: 2.4, glints: 14, smoke: 7, puff: 0.75, tint: SOOT, size: 1.2, life: 0.4 }, 'd3-bomb': { glints: 10, smoke: 5, puff: 0.7, tint: SOOT, size: 1.3, life: 0.6 }, 'd2-fire': { glints: 9, smoke: 4, puff: 0.6, tint: SOOT, life: 0.4 } } },
  4: { ramp: RAMP.forge, ramp2: RAMP.fire, c: '#ff8c24', c2: '#ffe08c', core: '#fff0cc', bits: [SHARP, SHARP, SLAG], spike: 'd-magma', gun: 4, wave: 0.5, embers: 1.3,
    style: { art: ['boomA', 'boomB', 'boomC'], ramp: RAMP.forge, heat: 0.05, smoke: [[0.058, 0.051, 0.046], [0.155, 0.142, 0.13]], core: [1, 0.78, 0.45], glow: '#ff8a2c', dirt: 0.9, fireK: 1.15, puffs: 1, spark: '#ffe2a0' },
    pick: (kind, w) => lob(kind, w) ? (/rocket/i.test(w.name || '') ? 'd4-rocket' : 'd4-slug') : kind === 'shell' || kind === 'ball' ? 'd4-bore' : kind === 'rocket' ? (/rail|cannon/i.test(w.name || '') ? 'd4-rail' : 'd4-rocket') : kind === 'flak' || kind === 'arrow' || kind === 'bolt' ? 'd4-rocket' : kind === 'plasma' ? 'd4-bore' : kind === 'bomb' ? 'd3-bomb' : null,
    trails: { 'd4-bore': { ribbon: 3.4, helix: 1.7, glints: 18, smoke: 4, puff: 0.9, size: 1.4, life: 0.45, tint: SOOT }, 'd4-rail': { ribbon: 3.8, helix: 1.3, glints: 14, size: 1.2, life: 0.4 }, 'd4-rocket': { motor: { size: 1, back: 3.2 }, glints: 12, size: 1.2, life: 0.45 }, 'd4-slug': { ribbon: 3.4, glints: 22, bits: 0.8, size: 1.5, life: 0.7, line: 1 }, 'd3-bomb': { glints: 14, smoke: 5, puff: 0.7, size: 1.3, life: 0.6 } } },
  5: { ramp: RAMP.molten, ramp2: RAMP.forge, c: '#ff7418', c2: '#ffdc7c', core: '#fff4d8', bits: [SLAG, SLAG, CRUST, GILT], spike: 'd-magma', gun: 5, wave: 0.7, embers: 1.6, drip: 1,
    style: { art: ['boomB', 'boomC', 'burstA'], ramp: RAMP.molten, heat: 0.07, smoke: [[0.04, 0.029, 0.024], [0.125, 0.095, 0.08]], core: [1, 0.85, 0.55], glow: '#ff7a1c', dirt: 0.8, fireK: 1.2, puffs: 0.8, hold: 0.28, spark: '#ffe9b0' },
    pick: (kind, w) => lob(kind, w) ? (/driver/i.test(w.name || '') ? 'd5-slug' : 'd5-core') : kind === 'flak' ? 'd5-ember' : kind === 'plasma' ? 'd5-heart' : kind === 'bomb' ? 'd5-core' : kind === 'shell' || kind === 'rocket' || kind === 'arrow' || kind === 'bolt' || kind === 'ball' ? 'd5-lance' : null,
    trails: { 'd5-slug': { ribbon: 5, helix: 2.4, glints: 22, bits: 1.6, size: 1.7, life: 0.7, line: 1 }, 'd5-core': { ribbon: 4.4, glints: 26, bits: 3, smoke: 3, puff: 1.1, tint: SOOT, size: 1.7, life: 0.8, line: 1 }, 'd5-ember': { glints: 12, smoke: 2, puff: 0.6, tint: SOOT, life: 0.4 }, 'd5-lance': { ribbon: 4, glints: 18, smoke: 4, puff: 0.9, tint: SOOT, size: 1.4, life: 0.5 }, 'd5-heart': { ribbon: 8, glints: 34, bits: 5, smoke: 4, puff: 1.7, tint: SOOT, size: 2.1, life: 0.7 } } }
};
