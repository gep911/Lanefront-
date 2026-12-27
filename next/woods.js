// Lanefront "next" renderer: which tree stands where, and what grows and lies under them (foliage.js builds the plants, world.js draws
// them). View only: the sim's trees keep their places, sizes and three kinds (pine, leaf, old); each land has its own trees for them.
//
// A wood reads as one mass with a ragged edge: kinds stand together in patches, no two trees have one green or one height, a giant or
// two stand over the rest, it is dark in its heart and bright at its rim, where the trees lean out to the light. The floor inside has
// fallen leaves, moss, ferns and dead trunks. The sim's woods are round: tongues of young trees, bushes, fallen branches and long grass
// run out of them into the meadow, with bays between (thicket). The meadow's drifts of grass and flowers are made here too.
import { rng } from './kit.js';
import { CELL, SHAPES } from './foliage.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t), TAU = Math.PI * 2;
const h01 = (a, b = 0) => { let h = Math.imul((a | 0) + 0x9E3779B9, 0x85EBCA6B) ^ Math.imul((b | 0) + 0x7F4A7C15, 0xC2B2AE35); h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
// a slow noise, 0 .. 1 and evenly spread, `size` px a patch
function patch(x, y, size, seed) { const u = x / size, v = y / size, i = Math.floor(u), j = Math.floor(v), a = sstep(u - i), b = sstep(v - j), g = (p, q) => h01(p * 7919 + seed, q * 104729 - seed); return sstep(((g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b - 0.14) / 0.72); }

// ---------------------------------------------------------------- which tree: a land's stands for each of the sim's kinds: [name, share]
const WIND = [Math.cos(0.5), Math.sin(0.5)]; // (the way the snow is blown: world.js)
export const R3 = { human: 'hum', elf: 'elf', dwarf: 'dwf', orc: 'orc' };
const STANDS = {
  human: { pine: [['fir', 3], ['pine', 2]], leaf: [['linden', 3], ['oak', 3], ['birch', 2.2], ['poplar', 0.5]], old: [['oak', 1]] },
  elf: { pine: [['spire', 2.2], ['beech', 1.2], ['moonoak', 1]], leaf: [['beech', 3], ['moonoak', 2.4], ['willow', 1.8], ['spire', 1], ['goldleaf', 0.6], ['blossom', 0.6]], old: [['ancient', 1]] },
  dwarf: { pine: [['snowfir', 3], ['spruce', 2.4], ['darkfir', 1.3]], leaf: [['snowfir', 2], ['frostbirch', 1.2], ['darkfir', 1]], old: [['spruce', 1]] },
  orc: { pine: [['deadpine', 1]], leaf: [['rustoak', 3], ['withered', 2.4], ['claw', 0.8]], old: [['claw', 1], ['rustoak', 1]] }
};
// in winter (world.js wintry: one of the map's lands lies in snow, so it is winter in all of them) the leaves are down: '!oak' is the bare crown of an oak, 'dwf:' another land's tree
const COLD = {
  human: { pine: [['dwf:darkfir', 3], ['dwf:spruce', 1.6], ['dwf:snowfir', 1]], leaf: [['!oak', 2.6], ['!linden', 1.8], ['dwf:frostbirch', 1.5], ['dwf:darkfir', 1.7]], old: [['!oak', 1]] },
  elf: { pine: [['dwf:darkfir', 2.4], ['dwf:spruce', 1.4]], leaf: [['!beech', 2], ['!moonoak', 2], ['dwf:frostbirch', 1.8], ['dwf:darkfir', 1.4]], old: [['ancient', 1]] },
  dwarf: { pine: [['snowfir', 3], ['spruce', 2.4], ['darkfir', 1.6]], leaf: [['snowfir', 1.8], ['frostbirch', 1.5], ['darkfir', 1.2], ['hum:!oak', 1.1]], old: [['spruce', 1]] },
  orc: { pine: [['deadpine', 1]], leaf: [['!rustoak', 2.2], ['withered', 2.4], ['claw', 0.8], ['dwf:darkfir', 0.7]], old: [['claw', 1], ['!rustoak', 1]] }
};
// the few that stand on mountain tops and other small places (world.js dress asks by kind and picks one by chance)
export const TREES_OF = {
  human: { pine: ['tree-fir-0', 'tree-fir-1'], leaf: ['tree-birch-0', 'tree-oak-2'], old: ['tree-oak-0'] }, elf: { pine: ['tree-spire-0'], leaf: ['tree-moonoak-0', 'tree-beech-0'], old: ['tree-willow-0'] },
  dwarf: { pine: ['tree-snowfir-0', 'tree-spruce-0'], leaf: ['tree-snowfir-1'], old: ['tree-spruce-0'] }, orc: { pine: ['tree-deadpine-0'], leaf: ['tree-withered-0', 'tree-rustoak-1'], old: ['tree-claw-0'] }
};
function speciesAt(land, kind, x, y, id, cold) {
  const L = (cold ? COLD : STANDS)[land][kind], sum = L.reduce((a, s) => a + s[1], 0), u = (patch(x, y, 190, 11 + kind.length * 31) * 0.94 + (h01(id, 3) < 0.16 ? h01(id, 9) : (h01(id, 3) - 0.5) * 0.3) + 1) % 1; let r = u * sum; // (a wood has its main kind, one that keeps it company where the next patch begins, and one tree in six is a stranger)
  for (const s of L) if ((r -= s[1]) <= 0) return s[0]; return L[L.length - 1][0];
}
// the hues of one wood: what a tree's leaves are multiplied by, [red, green, blue, share]. Neighbours are often alike (patch), never all
const LOOKS = {
  human: [[1.06, 1, 0.88, 3], [0.9, 0.96, 0.94, 3], [1.02, 0.93, 0.84, 1.2], [1.24, 0.93, 0.74, 0.16]], // (olive and moss, never lime: the army in front stands out by its colours, the wood by its light and shade)
  elf: [[1.05, 1, 0.88, 3], [0.88, 0.97, 1.02, 3], [1.02, 0.94, 0.88, 1.1], [1.34, 0.98, 0.72, 0.14]],
  dwarf: [[1, 1, 1, 2], [0.94, 0.95, 0.97, 1], [0.9, 0.92, 0.95, 1]],
  orc: [[1, 1, 1, 3], [0.88, 0.82, 0.84, 2.4], [0.92, 0.98, 0.9, 1.2]]
};
function look(land, x, y, id) { const L = LOOKS[land], sum = L.reduce((a, l) => a + l[3], 0); let r = (patch(x, y, 66, 901) * 0.7 + h01(id, 13) * 0.75) % 1 * sum; for (const l of L) if ((r -= l[3]) <= 0) return l; return L[0]; }
// where the undergrowth of a wood runs out into the meadow: 0 a bay .. 1 a tongue
const thicket = (x, y) => clamp((patch(x, y, 52, 407) * 0.8 + patch(x, y, 19, 408) * 0.3 - 0.5) / 0.3, 0, 1);
// all the lane's trees: each one's model, its snag and stump, tint, size and lean. near: how many stand round it, open: 0 in the
// heart of a wood .. 1 at its rim or alone, (ox, oy): the way out
export function plantTrees(list, landOf, cold = false) {
  const G = new Map(), C = 34, key = (i, j) => i * 4096 + j; for (const t of list) { const k = key(Math.floor(t.x / C), Math.floor(t.y / C)); let b = G.get(k); if (!b) G.set(k, b = []); b.push(t); }
  return list.map(t => {
    let n = 0, sx = 0, sy = 0; const gi = Math.floor(t.x / C), gj = Math.floor(t.y / C);
    for (let i = gi - 1; i <= gi + 1; i++) for (let j = gj - 1; j <= gj + 1; j++) for (const o of G.get(key(i, j)) || []) { if (o === t) continue; const dx = t.x - o.x, dy = t.y - o.y, d = Math.hypot(dx, dy); if (d > C) continue; n++; sx += dx / (d + 4); sy += dy / (d + 4); }
    const land = landOf(t), kind = speciesAt(land, t.kind, t.x, t.y, t.id, cold), nude = kind.includes('!'), name = kind.replace(/^.*[:!]/, ''), l = Math.hypot(sx, sy), open = clamp(1 - n / 7 + l * 0.12, 0, 1), h = h01(t.id, 1), r3 = kind.includes(':') ? kind.slice(0, 3) : R3[land], snowy = r3 === 'dwf' || nude, old = name === 'ancient';
    const K = old ? [1, 1, 1] : look(cold ? 'dwarf' : land, t.x, t.y, t.id), q4 = h01(t.id, 4), any = nude ? 0 : name === 'snowfir' ? +(q4 > 0.66) + +(q4 > 0.9) : Math.floor(q4 * SHAPES[name]) % SHAPES[name], shape = t.lone && name === 'oak' && any === 1 ? 2 : any, own = name === 'goldleaf' || name === 'blossom' ? 0.15 : shape === 1 && /spire|moonoak/.test(name) ? 0.3 : 1, w = (h01(t.id, 2) - 0.5) * (snowy ? 0.1 : 0.24), b = snowy ? 0.94 + 0.1 * h : (0.84 + 0.24 * open) * (0.88 + 0.28 * h); // (snow is white on every tree; the heart of a wood is darker than its rim)
    // most are middling, some young, one or two a wood far taller than the rest; the rim stands lower where the wood has a bay
    const giant = !t.lone && !old && h01(t.id, 21) > 0.945, low = !t.lone && open > 0.42 ? 1 - 0.2 * (1 - thicket(t.x, t.y)) : 1, size = old ? 0.94 + 0.12 * h01(t.id, 7) : giant ? (/spire|spruce/.test(name) ? 1.2 : 1.32) : (0.62 + 0.36 * h01(t.id, 7) + 0.2 * h01(t.id, 7) ** 3) * low * (t.lone ? 1.12 : 1.04);
    const lean = 0.02 + 0.06 * open + (t.lone ? 0.2 : 0.17) * h01(t.id, 5) ** 3, out = n && l > 0.3 ? Math.atan2(sy, sx) + h01(t.id, 2) - 0.5 : h01(t.id, 6) * TAU;
    return { t, land, name, key: nude ? `${r3}:snag-${name}-0` : `${r3}:tree-${name}-${shape}`, snag: `${r3}:snag-${name}-0`, stump: `${r3}:stump-0`, open, near: n, ox: Math.cos(out), oy: Math.sin(out), lean: [Math.cos(out) * lean, Math.sin(out) * lean], size,
      tall: old ? 1 : (t.lone ? 0.82 : 0.9) + 0.28 * h01(t.id, 8), // (drawn out or pressed low: no two have one height)
      tint: [b * (1 + w) * (1 + (K[0] - 1) * own), b * (1 + (K[1] - 1) * own), b * (1 - w) * (1 + (K[2] - 1) * own)], snow: cold && r3 !== 'dwf' ? 0.2 + 0.2 * h01(t.id, 17) : 0, fall: 0 };
  });
}

// a trodden way into each bigger wood, from out in the meadow to its middle, where the fewest trees stand in it: its points, or none
const ways = new WeakMap();
function waysOf(map) {
  let W = ways.get(map); if (W) return W; W = []; ways.set(map, W);
  for (const w of map.woods) {
    if (w.lone || w.r < 40) continue; const near = map.trees.filter(t => Math.hypot(t.x - w.x, t.y - w.y) < w.r * 1.5 + 60); let best = null;
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU + h01(w.x | 0, w.y | 0), turn = h01(i + (w.x | 0), 77), bend = (turn < 0.5 ? -1 : 1) * (0.36 + 0.5 * Math.abs(turn * 2 - 1)), far = w.r + 46, P = []; let cost = Math.sin(a) > 0 ? 0 : 6; // (rather on the side one looks at)
      for (let k = 0; k <= 12; k++) { const q = k / 12, d = far * (1 - q * 0.94), s = Math.sin(Math.PI * q) * bend * w.r * 0.7; P.push([w.x + Math.cos(a) * d - Math.sin(a) * s, w.y + Math.sin(a) * d + Math.cos(a) * s]); }
      for (const [x, y] of P) for (const t of near) { const dx = t.x - x, dy = t.y - y, d = dx * dx + dy * dy; if (d < 81) cost += 9 - Math.sqrt(d); } if (!best || cost < best.cost) best = { cost, P };
    }
    W.push(best.P);
  }
  return W;
}
const trod = new WeakMap(); // how far it is to the nearest way, in cells of 4 px, up to 8 px off
function onWay(map, x, y, wide) {
  let D = trod.get(map);
  if (!D) { trod.set(map, D = new Map()); for (const P of waysOf(map)) for (let i = 0; i + 1 < P.length; i++) { const [ax, ay] = P[i], [bx, by] = P[i + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 3); for (let k = 0; k < n; k++) { const px = ax + (bx - ax) * k / n, py = ay + (by - ay) * k / n, ci = Math.floor(px / 4), cj = Math.floor(py / 4); for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) { const id = (ci + q) * 8192 + cj + r, d = Math.hypot((ci + q + 0.5) * 4 - px, (cj + r + 0.5) * 4 - py); if (!(D.get(id) <= d)) D.set(id, d); } } } }
  return D.get(Math.floor(x / 4) * 8192 + Math.floor(y / 4)) < wide;
}
// the dark floor of the woods, painted on the ground (world.js paint): round every tree and out under the tongues, not in circles; and the
// trodden way in. F: field to canvas, PX: its scale; C: each land's colours [lone wood, wood, ...]
const SOIL = { human: '86,74,45', elf: '64,78,45', dwarf: '226,232,238', orc: '90,70,50' }, SPOT = { human: '150,140,92', elf: '142,152,96', orc: '150,122,86' }, TROD = { human: '122,98,64', elf: '116,104,72', dwarf: '196,204,212', orc: '104,90,68' };
export function woodFloor(t, map, landOf, C, F, PX) {
  // (drawn plain on a sheet of its own, a quarter the size, and blurred once by being drawn large)
  const Q = 0.5, cv = document.createElement('canvas'); cv.width = Math.ceil(t.canvas.width * Q); cv.height = Math.ceil(t.canvas.height * Q); const o = cv.getContext('2d');
  const blot = (x, y, r, c) => { o.fillStyle = c; o.beginPath(); o.ellipse(F.x(x) * Q, F.y(y) * Q, r * PX * Q, r * 0.86 * PX * Q, h01(x | 0, y | 0) * 3, 0, 7); o.fill(); };
  for (const tr of map.trees) { const l = landOf(tr.x, tr.y); blot(tr.x, tr.y, (tr.lone ? 11 : 15) * tr.s, C[l][tr.lone ? 0 : 1]); if (!tr.lone) blot(tr.x + (h01(tr.id, 31) - 0.5) * 10, tr.y + 2, 11 * tr.s, `rgba(${SOIL[l]},0.42)`); }
  for (const w of map.woods) { if (w.lone) continue; const l = landOf(w.x, w.y), st = 11, far = 42; for (const b of w.blob) for (let y = b.y - b.r - far; y < b.y + b.r + far; y += st) for (let x = b.x - b.r - far; x < b.x + b.r + far; x += st) {
    const d = Math.hypot(x - b.x, y - b.y) - b.r; if (d > far) continue; const T = thicket(x, y), q = d <= 0 ? 1 : 1 - d / (4 + 38 * T); if (q <= 0) continue; blot(x + (h01(x | 0, y | 0) - 0.5) * 8, y, 7 + 6 * q, `rgba(${SOIL[l]},${(d <= 0 ? 0.16 : 0.26 * q).toFixed(3)})`);
  } }
  // (where the sun comes through the leaves it lies in spots on the floor)
  for (const tr of map.trees) { const l = landOf(tr.x, tr.y); if (tr.lone || !SPOT[l]) continue; for (let i = 0; i < 4; i++) { const h = h01(tr.id, 41 + i), q = h01(tr.id, 61 + i), a = h * 44, d = 4 + 11 * q; blot(tr.x + Math.cos(a) * d, tr.y + Math.sin(a) * d, 1.4 + 3.2 * h01(tr.id, 53 + i) ** 1.5, `rgba(${SPOT[l]},${(0.2 + 0.3 * q).toFixed(3)})`); } }
  t.imageSmoothingQuality = 'high'; t.drawImage(cv, 0, 0, t.canvas.width, t.canvas.height);
  t.filter = 'none'; t.lineCap = 'butt';
  for (const P of waysOf(map)) for (let i = 0; i + 1 < P.length; i++) { const l = landOf(...P[i]), q = i / (P.length - 2), a = 0.62 * Math.min(1, (0.1 + q) * 3.2) * Math.min(1, (1.06 - q) * 3); for (const [e, m] of [[7.4, 0.3], [5.2, 0.45], [3, 0.6]]) { t.strokeStyle = `rgba(${TROD[l]},${(a * m).toFixed(3)})`; t.lineWidth = (e - 1.4 * q) * PX; t.beginPath(); t.moveTo(F.x(P[i][0]), F.y(P[i][1])); t.lineTo(F.x(P[i + 1][0]), F.y(P[i + 1][1])); t.stroke(); } } // (soft at its edges without a blur)
}

// ---------------------------------------------------------------- the floor. A piece of cover: { x, y, k: 'tuft' | 'pad' | a plant's name, cell: its box on the floor sheet, rot, s, tint, snow, ch: burnt }
// (dark: how bright the litter lies; shed: how far from a tree it may lie; tall: the rim's tall grass; meadow: the open ground's drifts; rough: how
// much of a tongue is young trees and bushes, wide: how far out it runs)
const G3 = c => c.map(v => Math.pow(v / 255, 2.2)), mossy = { human: G3([150, 172, 88]), elf: G3([118, 176, 122]), dwarf: G3([200, 214, 196]), orc: G3([160, 136, 88]) };
const LANDS = {
  human: { litter: ['litter0', 'litter1'], dark: 0.88, carpet: ['moss', 'clover', 'moss'], fern: 'hum:fern-0', bush: ['hum:bush-0', 'hum:bush-1'], young: ['hum:sapling-0'], sprig: 'hum:sprig-0', log: 'hum:log-0', branch: 'hum:branch-0', grass: ['grass0', 'grass1', 'grass0', 'herb'], long: ['grass0', 'grass0', 'dry0'], flowers: ['flowerW', 'flowerY', 'flowerW', 'flowerV'], shroom: 1, inside: 1, shed: 14, tall: 1, meadow: 1, rough: 1, wide: 46 },
  elf: { litter: ['litter1', 'moss'], dark: 0.9, carpet: ['moss', 'moss', 'clover'], fern: 'elf:fern-0', bush: ['elf:bush-0', 'elf:bush-1'], young: ['elf:sapling-0'], sprig: null, log: 'elf:log-0', branch: 'elf:branch-0', grass: ['grass1', 'grass0', 'herb', 'grass1'], long: ['grass0', 'grass1', 'grass0'], flowers: ['flowerV', 'flowerW', 'flowerV', 'flowerY'], shroom: 1.6, inside: 1.25, shed: 14, tall: 1, meadow: 1, rough: 1, wide: 46 },
  dwarf: { litter: ['needles'], dark: 1, carpet: [], fern: null, bush: ['dwf:sprig-0'], young: ['dwf:sprig-0'], sprig: 'dwf:sprig-0', log: 'dwf:log-0', branch: null, grass: ['snowtuft', 'snowtuft', 'dry0'], long: ['snowtuft', 'snowtuft', 'dry0'], flowers: [], shroom: 0, inside: 0.6, shed: 5, tall: 0.4, meadow: 0.3, rough: 0.5, wide: 40, drift: 'dwf:drift-0' },
  orc: { litter: ['litter0', 'litter1', 'litter0'], dark: 0.94, carpet: [], fern: null, bush: ['orc:bush-0', 'orc:bush-1'], young: [], sprig: null, log: 'orc:log-0', branch: 'orc:branch-0', grass: ['dry0', 'dry0', 'thorn'], long: ['dry0', 'dry0', 'thorn'], flowers: [], shroom: 0, inside: 0.8, shed: 13, tall: 0.8, meadow: 0.55, rough: 0.7, wide: 40 }
};
// the same in winter: nothing green but the needles of the firs. Bare bushes with snow in their forks, straw, drifts in the lee
const bleak = (o, r3) => ({ litter: ['needles'], dark: 1, carpet: [], fern: null, bush: [r3 + ':brush-0', r3 + ':brush-1', r3 + ':brush-0'], young: ['dwf:sprig-0'], sprig: 'dwf:sprig-0', log: 'dwf:log-0', branch: null, grass: ['dry0'], long: ['dry0', 'dry0', 'dry0'], flowers: [], shroom: 0, inside: 0.6, shed: 7, tall: 0.6, meadow: 0.5, rough: 0.6, wide: 42, drift: 'dwf:drift-0', ...o });
const COLDS = { human: bleak({}, 'hum'), elf: bleak({}, 'hum'), dwarf: bleak({ meadow: 0.3, tall: 0.4, grass: ['dry0'] }, 'dwf'), orc: bleak({ young: [], sprig: null, log: 'orc:log-0', meadow: 0.45 }, 'hum') };
const CONIFER = new Set(['fir', 'pine', 'snowfir', 'spruce', 'darkfir', 'deadpine']);
// env: { W, H, M: how far the lane's ground reaches past the sim's field, x0, x1: between the two bases, open(x, y): 1 open ground,
// 2 woods, 0 anything else (fields, water, houses), land(x, y, r), ground(x, y): the ground's colour there, linear, meadow(x, y):
// null or { L, M, cv, edge } the meadow's patches, feet: [x, y, half its width, half its depth, turned by] of what stands in the open, dryLand(x, y): something can grow there }; k: the graphics level's share, 0 .. 1
export function undergrowth(map, trees, env, k) {
  const LAND = env.cold ? COLDS : LANDS, R = rng(map.seed * 53 + 11), out = [], r = (a, b) => a + (b - a) * R(), of = L => L[(R() * L.length) | 0];
  const C = 30, G = new Map(), key = (i, j) => i * 4096 + j; for (const tv of trees) { const c = key(Math.floor(tv.t.x / C), Math.floor(tv.t.y / C)); let b = G.get(c); if (!b) G.set(c, b = []); b.push(tv); }
  const around = (x, y, m = 1) => { let d1 = 99, n = 0, tv = null; const gi = Math.floor(x / C), gj = Math.floor(y / C); for (let i = gi - m; i <= gi + m; i++) for (let j = gj - m; j <= gj + m; j++) for (const o of G.get(key(i, j)) || []) { const d = Math.hypot(o.t.x - x, o.t.y - y); if (d < 28) n++; if (d < d1) { d1 = d; tv = o; } } return { d: d1, n, tv }; };
  const add = (x, y, kind, s, o = {}) => { if (x > env.x0 && x < env.x1 && (o.any || env.open(x, y)) && !(kind !== 'dwf:drift-0' && onWay(map, x, y, kind === 'pad' || kind === 'tuft' ? 3 : 5.4))) out.push(Object.assign({ x, y, k: kind, cell: 0, rot: r(0, TAU), s, ch: 0, tint: [1, 1, 1], snow: 0 }, o)); };
  const jit = (c, k0 = 1) => { const b = r(0.86, 1.14) * k0, w = r(-0.07, 0.07); return [c[0] * b * (1 + w), c[1] * b, c[2] * b * (1 - w)]; };
  // grass takes the colour of the ground it stands on (the painted blades are pale: about 0.45 in the middle)
  const blade = (x, y, k0 = 1) => { const g = env.ground(x, y); return jit([g[0] * 1.62 + 0.01, g[1] * 1.62 + 0.012, g[2] * 2.3 + 0.008], k0); }; // (no yellower than the turf round it)
  const NAT = ['snowtuft', 'dry0', 'thorn', 'shroom', 'flowerW', 'flowerY', 'flowerV'];
  const tuft = (x, y, box, s, k0 = 1, land = '', any = false) => add(x, y, 'tuft', s, { any, cell: CELL[box], tint: NAT.includes(box) ? jit(box.startsWith('flower') ? [1, 1, 1] : land === 'orc' ? [0.62, 0.55, 0.38] : box === 'shroom' ? [0.5, 0.47, 0.42] : box === 'dry0' ? (env.cold ? [0.66, 0.64, 0.72] : [0.32, 0.47, 0.25]) : box === 'snowtuft' ? [1.05, 1.05, 1.05] : [0.8, 0.8, 0.8], k0) : blade(x, y, k0) });
  const SPRINKLE = { flowerW: [0.5, 0.52, 0.46], flowerY: [0.52, 0.46, 0.12], flowerV: [0.36, 0.32, 0.56] }, petals = (x, y, s, c) => add(x, y, 'pad', s * 0.66, { cell: CELL.petals, flat: true, tint: jit(c) });
  const pad = (x, y, box, s, land, k0 = 1) => { const painted = box.startsWith('litter') || box === 'needles'; add(x, y, 'pad', s, { cell: CELL[box], flat: true, tint: jit(painted ? [1, 1, 1] : mossy[land], k0 * (painted ? 1 : 0.62)) }); };
  let green = 0; const leafy = (land, x, y, k0 = 1) => { const K = look(land, x, y, ++green), b = k0 * r(0.84, 1.12); return [K[0] * b, K[1] * b, K[2] * b]; }; // (a bush, a young tree: of the same greens as the wood)
  const shrub = (land, x, y, k0 = 1) => { const K = look(land, x, y, ++green), b = k0 * r(0.78, 1.02), u = R(); return u < 0.09 && land !== 'orc' ? [1.3 * b, 0.96 * b, 0.7 * b] : [(1 + (K[0] - 1) * 0.5) * b, (1 + (K[1] - 1) * 0.5) * b, (1 + (K[2] - 1) * 0.5) * b]; }; // (quieter and darker, so that no soldier is lost among them; one in seven dry and brown)
  // snow blown up: as white as the ground it lies on
  const drift = (x, y, s, rot) => { const g = [0.82, 0.85, 0.88], q = r(0.98, 1.08); add(x, y, 'dwf:drift-0', s, { rot, any: true, tint: [g[0] * q, g[1] * q, g[2] * q] }); };

  const middle = x => clamp((0.31 - Math.abs(x / env.W - 0.5)) / 0.11, 0, 1); // (where the armies meet: few bushes stand there)
  // some clumps together, the biggest in the middle, smaller ones round it
  const group = (x, y, n, wide, f) => { for (let j = 0; j < n; j++) { const a = r(0, TAU), d = Math.pow(j / n, 1.2) * wide; f(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.85, 1.14 - 0.44 * j / n); } };

  // round each tree: fallen leaves at its foot, a bush where the light is; in the snow a small dark well, half blown over, and a drift
  for (const tv of trees) {
    const { t, land, open } = tv, L = LAND[land], s = t.s * tv.size, a0 = Math.atan2(tv.oy, tv.ox);
    if (L.drift) { if (R() < 0.85 * k) pad(t.x + r(-1, 1), t.y + r(-0.4, 1.6), 'needles', r(7, 10.5) * s, land, r(0.8, 1.05)); if (R() < 0.7) drift(t.x + 2.6 * s, t.y - 1.6 * s + r(-1, 1), s * r(0.8, 1.35), r(-0.5, 0.1)); }
    else for (let i = 0, n = t.lone ? 4 : 3; i < n; i++) if (R() < k) { const a = r(0, TAU), d = r(1.5, t.lone ? 11 : 8) * s; pad(t.x + Math.cos(a) * d, t.y + Math.sin(a) * d, of(L.litter), r(12, 17) * s, land, L.dark * r(0.74, 1)); }
    if ((tv.name === 'blossom' || tv.name === 'goldleaf') && k > 0.3) for (let i = 0; i < 2; i++) petals(t.x + r(-9, 9), t.y + r(-7, 7), r(10, 15), tv.name === 'blossom' ? [0.4, 0.29, 0.5] : [0.5, 0.36, 0.12]);
    if (t.lone && L.branch && R() < 0.4) { const a = r(0, TAU), d = r(7, 12) * s; add(t.x + Math.cos(a) * d, t.y + Math.sin(a) * d, L.branch, r(0.6, 0.95), { tint: jit([0.8, 0.8, 0.8]) }); }
    if (L.carpet.length && R() < 0.55 * k) { const a = r(0, TAU), d = r(2, 5) * s; pad(t.x + Math.cos(a) * d, t.y + Math.sin(a) * d, of(L.carpet), r(7, 11), land, 0.8); }
    const rim = clamp((open - 0.3) / 0.5, 0, 1), bay = t.lone ? 0.3 : thicket(t.x + tv.ox * 14, t.y + tv.oy * 14); if (rim <= 0) continue;
    const spot = (d0, d1, wide) => { const a = a0 + r(-wide, wide), d = r(d0, d1); return [t.x + Math.cos(a) * d, t.y + Math.sin(a) * d]; }, w = t.lone ? 3 : 1.05;
    if (R() < (0.2 + 0.5 * bay) * (1 - 0.6 * middle(t.x))) { const [x, y] = spot(7, 12, w); if (around(x, y).d > 6) add(x, y, of(L.bush), r(0.7, 1.15), { tint: L.drift ? jit([1, 1, 1]) : shrub(land, x, y) }); }
    if (R() < 0.8 * L.tall) { const [x, y] = spot(4, 10, t.lone ? 3.1 : 1.6), g = of(L.long); group(x, y, 3 + (R() * 3 | 0), 6, (a, b, s) => tuft(a, b, g, s * r(4, 6.4), 0.86, land)); } // (long grass where no scythe goes)
  }
  // the rim of a wood: tongues that run out into the meadow, thick and high at the trees, low and thin at their tips; nothing in the bays
  { const st = 8.6, been = new Set();
    for (const w of map.woods) { if (w.lone) continue; const far = 50; let logs = 0; for (const b of w.blob) for (let j = Math.floor((b.y - b.r - far) / st); j * st < b.y + b.r + far; j++) for (let i = Math.floor((b.x - b.r - far) / st); i * st < b.x + b.r + far; i++) {
      const id = key(i + 900, j + 900); if (been.has(id)) continue; been.add(id); const px = i * st + r(-4, 4), py = j * st + r(-4, 4), d0 = Math.hypot(px - b.x, py - b.y); if (d0 > b.r + far || env.open(px, py) !== 1) { if (d0 > b.r + far) been.delete(id); continue; }
      const land = env.land(px, py, R()), L = LAND[land], n = around(px, py, 2), T = thicket(px, py), reach = 6 + L.wide * T, q = 1 - n.d / reach; if (q <= 0 || R() > k * (0.5 + 0.6 * q)) continue;
      const u = R(), f = L.rough * (1 - 0.62 * middle(px)), own = o => ({ tint: L.drift ? jit([1, 1, 1]) : leafy(land, px, py, o * 0.92) }), scrub = o => ({ tint: L.drift ? jit([1, 1, 1]) : shrub(land, px, py, o) }), Y = n.tv && CONIFER.has(n.tv.name) && L.sprig ? [L.sprig] : L.young, tall = m => { const g = of(L.long); group(px, py, m, 6, (x, y, e) => tuft(x, y, g, e * r(3.8, 6.2) * (0.72 + 0.4 * q), r(0.8, 1), land)); };
      // (the wood's dark floor runs out with them; bushes stand in clumps, a big one with small ones leaning on it)
      if (!L.drift && q > 0.3 && R() < 0.55) { const x = px + r(-3, 3), y = py + r(-3, 3); if (R() < 0.5 && L.carpet.length) add(x, y, 'pad', r(9, 14), { cell: CELL[of(L.carpet)], flat: true, tint: blade(x, y, 0.84) }); else pad(x, y, of(L.litter), r(9, 14), land, L.dark); }
      const clump = (s, o) => { add(px, py, of(L.bush), s, scrub(o)); for (let c = R() < 0.6 ? 1 : 2; c > 0; c--) { const a = r(0, TAU), d = s * r(3.2, 4.8); add(px + Math.cos(a) * d, py + Math.sin(a) * d * 0.8, of(L.bush), s * r(0.4, 0.72), scrub(o * 1.08)); } };
      if (q > 0.3 && u > 0.955 && L.log && logs < 3 && n.d > 6.5) { logs++; add(px, py, L.log, r(0.85, 1.25), { tint: jit([0.92, 0.92, 0.92]) }); }
      else if (q > 0.42) { if (u < 0.34 * f) { if (n.d > 6) add(px, py, Y.length ? of(Y) : of(L.bush), Y.length ? r(0.95, 1.6) : r(0.9, 1.3), Y.length ? own(1.05) : scrub(1.05)); } else if (u < 0.66 * f) clump(r(0.8, 1.25), 1.05); else if (u < 0.78 && L.fern) add(px, py, L.fern, r(0.7, 1.2), own(0.9)); else tall(L.drift ? 1 : 4); }
      else if (q > 0.18) { if (u < 0.13 * f) add(px, py, Y.length ? of(Y) : of(L.bush), r(0.6, 1), own(1.14)); else if (u < 0.3 * f) clump(r(0.6, 0.95), 1.14); else if (u < 0.36 && L.branch) add(px, py, L.branch, r(0.8, 1.15), { tint: jit([0.9, 0.9, 0.9]) }); else if (u < 0.46 && L.fern) add(px, py, L.fern, r(0.6, 1), own(1)); else tall(L.drift ? 1 : 4); }
      else if (u < 0.2 && L.flowers.length) { const g = of(L.flowers); group(px, py, 3, 6, (x, y, e) => tuft(x, y, g, e * r(2.8, 4), 0.86)); } else if (u < 0.86) tall(L.drift ? 1 : 3);
    } }
  }
  // inside the woods, every few steps: what lies there
  const step = 10.5; let logs = 0;
  for (const w of map.woods) { if (w.lone) continue; for (const b of w.blob) for (let y = b.y - b.r; y < b.y + b.r; y += step) for (let x = b.x - b.r; x < b.x + b.r; x += step) {
    const px = x + r(-5, 5), py = y + r(-5, 5); if (Math.hypot(px - b.x, py - b.y) > b.r || env.open(px, py) !== 2) continue; if (w.blob.some(o => o !== b && o.r > b.r && Math.hypot(px - o.x, py - o.y) < o.r)) continue; // (where two circles meet, once)
    const land = env.land(px, py, R()), L = LAND[land], n = around(px, py), q = R(), deep = clamp((n.n - 2) / 4, 0, 1); if (!L.drift && R() < 0.66 * k) pad(px + r(-3, 3), py + r(-3, 3), R() < 0.3 && L.carpet.length ? L.carpet[0] : of(L.litter), r(13, 19), land, L.dark * (R() < 0.24 ? r(1.2, 1.5) : r(0.72, 0.98))); if (n.d < 3.4 || R() > k * L.inside) continue;
    if (q < 0.3) { if (n.d < L.shed) pad(px, py, of(L.litter), L.drift ? r(7, 11) : r(11, 17), land, L.dark * r(0.8, 1.06)); }
    else if (q < 0.44) { if (L.carpet.length) pad(px, py, of(L.carpet), r(8, 14), land, 0.72); }
    else if (q < 0.44 + 0.24 + 0.1 * deep) { if (L.fern) add(px, py, L.fern, r(0.62, 1.1), { tint: leafy(land, px, py, 0.7) }); else if (R() < 0.5) tuft(px, py, of(L.grass), r(4, 6), 0.9, land); }
    else if (q < 0.8) { const g = of(L.grass); group(px, py, land === 'dwarf' ? 1 : 2, 5, (a, b, s) => tuft(a, b, g, s * r(3.8, 5.6), 0.84, land)); }
    else if (q < 0.9 && n.d > 7.5) { const c = L.drift ? jit([1, 1, 1]) : shrub(land, px, py, 0.95); if (L.branch && R() < 0.3) add(px, py, L.branch, r(0.8, 1.15), { tint: jit([0.7, 0.7, 0.7]) }); else if (R() < 0.8 || !L.young.length) add(px, py, of(L.bush), r(0.6, 1), { tint: c }); else add(px, py, of(L.young), r(0.7, 1.1), { tint: c }); }
    else if (q < (L.drift ? 0.97 : 0.93) && L.log && n.d > 6.5 && logs < 60) { logs++; add(px, py, L.log, r(0.75, 1.1), { tint: jit([1, 1, 1], 0.95) }); if (L.shroom) for (let i = 0; i < 2; i++) tuft(px + r(-6, 6), py + r(-2.5, 2.5), 'shroom', r(1.7, 2.6)); }
    else if (q < 0.93 + 0.03 * L.shroom) for (let i = 0; i < 2; i++) tuft(px + r(-4, 4), py + r(-4, 4), 'shroom', r(1.6, 2.5));
  } }
  // at the foot of what stands about in the open (rocks, field walls, old arms) no scythe goes and no boot treads: a fringe of long grass, thick on one side, thin or none on the
  // other, a few flowers of one kind in some
  for (const [x0, y0, hw, hd, rot] of env.feet || []) {
    const land = env.land(x0, y0, R()), L = LAND[land], n = Math.round((hw + hd) * r(0.35, 0.8) * k * (L.drift ? 0.45 : 1)), side = r(0, TAU), c = Math.cos(rot), s = Math.sin(rot), bloom = L.flowers.length && R() < 0.5 ? of(L.flowers) : null, g = of(L.long);
    // (in winter the snow is blown up behind it, down the wind: a long smooth tail behind a stone, a bank all along a wall)
    if (L.drift) { const wall = hw > hd * 3; if (!wall) drift(x0 + WIND[0] * hw * 0.95, y0 + WIND[1] * hw * 0.8, clamp(hw / 4.6, 0.7, 2.6) * r(0.9, 1.15), -0.5 + r(-0.12, 0.12)); else { const e = -Math.sin(rot) * WIND[0] + Math.cos(rot) * WIND[1] < 0 ? -1 : 1; for (let q = -hw + 4; q < hw; q += r(7, 11)) if (R() < 0.8) drift(x0 + q * c - e * (hd + 1.5) * s, y0 + q * s + e * (hd + 1.5) * c, r(0.62, 1.02), -rot + r(-0.12, 0.12)); } }
    // (and low scrub that creeps along a wall or leans on a stone, on its sheltered side)
    if (L.bush.length) for (let i = 0, m = hw > hd * 3 ? Math.round(hw / 9) : 1; i < m; i++) if (R() < 0.42 * k) { const wall = hw > hd * 3, a = side + r(-0.7, 0.7), lx = wall ? hw * r(-1, 1) : Math.cos(a) * (hw + 1.4), ly = wall ? (hd + 1.6) * (Math.sin(side) < 0 ? -1 : 1) : Math.sin(a) * (hd + 1.4), x = x0 + lx * c - ly * s, y = y0 + lx * s + ly * c; if (env.dryLand(x, y)) add(x, y, of(L.bush), r(0.42, 0.74), { any: true, tint: shrub(land, x, y) }); }
    for (let i = 0; i < n; i++) { const a = side + (r(-1, 1) + r(-1, 1)) * 1.6, u = Math.cos(a), v = Math.sin(a), q = 1 / Math.max(Math.abs(u) / hw, Math.abs(v) / hd, Math.hypot(u / hw, v / hd) * 0.86), thin = hw > hd * 3, lx = thin ? hw * r(-1, 1) : u * q + r(-0.8, 1.6) * u, ly = thin ? (hd + r(-0.4, 1.3)) * (v * Math.sin(side) < 0 ? -1 : 1) : v * q + r(-0.8, 1.6) * v, x = x0 + lx * c - ly * s, y = y0 + lx * s + ly * c; if (!env.dryLand(x, y)) continue; if (bloom && R() < 0.3) tuft(x, y, bloom, r(3.2, 4.4), 0.86, land, true); else tuft(x, y, R() < 0.8 ? g : of(L.grass), r(3.8, 6.4), r(0.8, 1), land, true); }
  }
  // the meadow: drifts of long grass, drawn out the way the wind leans, thick in the middle and running out at their ends, one kind of
  // flower standing in some of them; between them hardly anything. More in the lush swathes than on the dry ones; none on the far ground
  if (k > 0.35) {
    const share = clamp((k - 0.35) / 0.65, 0, 1), spot = () => [env.x0 + R() * (env.x1 - env.x0), -env.M + 16 + R() * (env.H + env.M * 2 - 32)];
    for (let i = 0, N = Math.round(330 * share); i < N; i++) {
      const [cx, cy] = spot(); if (env.open(cx, cy) !== 1) continue; const land = env.land(cx, cy, R()), L = LAND[land], P = env.meadow(cx, cy); if (R() > L.meadow || (P && R() > P.edge * clamp(0.85 - 0.5 * P.L, 0.35, 1))) continue;
      const a = -0.5 + r(-0.45, 0.45), c = Math.cos(a), s = Math.sin(a), long = r(16, 46), wide = r(5, 12), n = Math.round(long * wide / (L.drift ? 44 : 23)) + 3, dry = P && P.L > 0.28, g = dry ? 'dry0' : of(L.long), bloom = L.flowers.length && R() < 0.5 ? of(L.flowers) : null, bend = r(-0.3, 0.3);
      for (let j = 0; j < n; j++) { const u = (r(-1, 1) + r(-1, 1) * 0.6) / 1.6, v = r(-1, 1) * (1 - u * u) + bend * u * u * 2, x = cx + c * u * long - s * v * wide, y = cy + s * u * long + c * v * wide; if (env.open(x, y) !== 1) continue; const e = (1 - 0.42 * Math.abs(u)) * r(0.8, 1.15); if (bloom && R() < 0.36) tuft(x, y, bloom, e * r(3.4, 4.4), 0.86); else tuft(x, y, R() < 0.8 ? g : of(L.grass), e * r(4.2, 6), r(0.82, 1.02), land); }
      if (bloom && R() < 0.45) petals(cx + r(-4, 4), cy + r(-3, 3), r(9, 14), SPRINKLE[bloom]); if (L.carpet.length && R() < 0.3) { const x = cx + r(-8, 8), y = cy + r(-5, 5); add(x, y, 'pad', r(6, 9), { cell: CELL.clover, flat: true, tint: blade(x, y, 0.6) }); }
    }
    for (let i = 0, N = Math.round(620 * share); i < N; i++) { const [x, y] = spot(); if (env.open(x, y) !== 1) continue; const land = env.land(x, y, R()), L = LAND[land], P = env.meadow(x, y); if (R() > L.meadow || (P && R() > P.edge)) continue; tuft(x, y, P && P.L > 0.28 && R() < 0.5 ? 'dry0' : of(L.grass), r(2.8, 4.4), 0.94, land); }
  }
  return out;
}

// ---------------------------------------------------------------- the trees past the map's edge: light copies, by land. near: those within BRINK of the lane's edge, seen as large as the
// lane's own; far: all behind them, with a fifth of the leaves; also: another kind that stands among them, [name, share]
const FAR = { human: { near: 'hum:far-field-0', far: 'hum:far-round-0' }, elf: { near: 'elf:far-field-0', far: 'elf:far-round-0', also: ['elf:far-pads-0', 0.3] }, dwarf: { near: 'dwf:far-spike-0', far: 'dwf:far-spike-1' }, orc: { near: 'orc:far-field-0', far: 'orc:far-round-0', also: ['orc:far-dead-0', 0.5] } }, BRINK = 260, FAR_COLD = { near: 'dwf:far-spike-0', far: 'dwf:far-spike-1', also: ['orc:far-dead-0', 0.36] };
// pine: the map's share of firs; d: how far past the lane's edge it stands; alone: along a hedge or a way, or in a field ('slim': a poplar in a row). tall: how far it is drawn out upward: old trees of the open field are
// wider than high, a few are slim as a poplar, those of a wood stand between
export function farTree(land, x, y, i, pine, d = 999, alone = false, cold = false) {
  const L = cold ? FAR_COLD : FAR[land], h = h01(i, 9), w = h01(i, 10) - 0.5, b = 0.84 + 0.3 * h, g = h01(i, 14), slim = land !== 'dwarf' && (alone === 'slim' || g > (alone ? 0.82 : 0.88)); let k = d < BRINK ? L.near : L.far;
  if (!cold && land === 'human' && patch(x, y, 260, 5) * 0.7 + h01(i, 8) * 0.3 < pine) k = 'hum:far-spike-0'; else if (L.also && !alone && (patch(x, y, 240, 7) + h01(i, 8) * 0.5) % 1 < L.also[1]) k = L.also[0];
  const K = look(cold ? 'dwarf' : land, x, y, i), fir = /spike|dead/.test(k), tall = fir ? 0.86 + 0.34 * g : slim ? 1.3 + 0.34 * h : alone ? 0.76 + 0.3 * g : 0.86 + 0.36 * g; // (the greens of the near woods, a little quieter)
  return { key: k, tint: [b * (1 + w * 0.2) * (0.35 + 0.65 * K[0]), b * (0.35 + 0.65 * K[1]), b * (1 - w * 0.24) * (0.35 + 0.65 * K[2])], s: (slim ? 0.7 + 0.2 * h01(i, 12) : (alone ? 0.74 : 0.78) + 0.5 * h01(i, 12)) * (fir ? 1 : 0.96), tall };
}
// the thicket at the rim of a far wood, or round the foot of a tree in the open: brown and olive, darker than the trees; in the snow young firs and bare thorn
export function farScrub(land, x, y, i, cold = false) {
  const h = h01(i, 31), b = 0.72 + 0.3 * h, w = h01(i, 32) - 0.5, K = look(cold ? 'dwarf' : land, x, y, i), snow = cold || land === 'dwarf';
  return { key: snow ? (h01(i, 33) < 0.6 ? 'dwf:sprig-0' : 'hum:brush-' + (h < 0.5 ? 0 : 1)) : `${R3[land]}:far-scrub-${h01(i, 33) < 0.5 ? 0 : 1}`, tint: snow ? [b + 0.2, b + 0.2, b + 0.2] : [b * (1 + w * 0.24) * (0.4 + 0.6 * K[0]), b * (0.4 + 0.6 * K[1]), b * (1 - w * 0.2) * (0.4 + 0.6 * K[2])], s: (snow ? 1.05 : 0.8) * (0.75 + 0.6 * h01(i, 34)), tall: 0.8 + 0.5 * h01(i, 35) };
}
