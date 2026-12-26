// Lanefront "next" renderer: the orcs' shots (shots.js draws them). Loud, scrap-built and oversized, and better engineered every
// Age (GEP 2026-12-26): Age 1 throws sharpened scrap; Age 2 has black powder: kegs, bombs with a burning fuse, chained balls;
// Age 3 engines: saw blades, burning oil drums, shells beaten out of pipes; Age 4 rockets, crooked ones, on green serum;
// Age 5 furnaces: molten slag in iron cages and red beams with arcs jumping along them.
// They do not shine and sparkle like a spell: they smoke, spit sparks and shed nuts, plates and cogs (LOUD, below).
import { Kit, F } from './kit.js';
import { RAMP } from './toon.js';
import { tinted } from './exhaust.js';

const G = F.GLOW, M = F.METAL, HALF = Math.PI / 2, TAU = Math.PI * 2;
const RUST = '#9c542c', IRON = '#6a6462', DARK = '#3a3636', TIN = '#b0aca4', YEL = '#d8a022', WOOD = '#8a6038', BONE = '#e0d2ae', RAG = '#8a2f22', BRASS = '#c49240', ROPE = '#ba9e6c';
// (what glows on a model is drawn far brighter than its colour: deep colours, or all of it turns white)
const FIRE = '#e07a18', HOT = '#e8b040', SERUM = '#58c81e', SERUMD = '#2f8a12', LAVA = '#e23a12', LAVAD = '#a81a08';

const made = (seed, f) => () => { const k = new Kit(seed, { jit: 0.06 }); f(k); return k.geometry(); };
// n of something round the shaft, each turned about it, set out by d and leaning back by lean
function round(k, n, y, d, lean, f, turn = 0) { for (let i = 0; i < n; i++) { k.push().rot(0, turn + i / n * TAU, 0).at(d, y, 0).rot(0, 0, lean); f(i); k.pop(); } }
const flame = (k, r, h, y, a, b) => { k.cone(r, h, 0, y, 0, a, 6, G, { rx: Math.PI }); k.cone(r * 0.55, h * 0.6, 0, y + 0.02, 0, b, 5, G, { rx: Math.PI }); }; // fire out of the tail (y: where it starts, down)
const fins = (k, n, y, d, w, h, c) => round(k, n, y, d, 0, i => k.push().rot(0, 0, 0.12 * (i % 2 ? 1 : -1)).box(w, h, 0.22, w * 0.3, 0, 0, Array.isArray(c) ? c[i % c.length] : c, M).pop()); // no two set alike
const jaw = (k, n, y, d, r, h, c = BONE) => round(k, n, y, d, -0.25, () => k.cone(r, h, 0, 0, 0, c, 4)); // teeth round a nose
function saw(k, R, t, n) { // a blade whose plane holds the way it flies, so it is seen cutting through the air
  k.push().rot(HALF, 0, 0); k.cyl(R, R, t, 0, -t / 2, 0, TIN, 18, M); k.cyl(R * 0.34, R * 0.34, t * 2.6, 0, -t * 1.3, 0, RUST, 8, M); k.cyl(R * 0.14, R * 0.14, t * 3.4, 0, -t * 1.7, 0, BRASS, 6, M); k.pop();
  for (let i = 0; i < n; i++) { const a = i / n * TAU; k.push().rot(0, 0, a).at(0, R * 0.92, 0).rot(0, 0, -0.55).box(0.75, 1.15, t, 0, 0, 0, i % 5 ? TIN : RUST, M).pop(); }
}

export const ORC_MODELS = {
  // Age 1: an iron stake lashed to a pole, a rag round it
  'o1-javelin': made(71, k => { k.cyl(0.26, 0.22, 9.4, 0, -5.2, 0, WOOD, 5); k.tbox(1.25, 0.3, 0.06, 0.06, 3.2, 0, 4, 0, IRON, M); k.tbox(1.7, 0.26, 0.5, 0.2, 0.9, 0, 3.4, 0, RUST, M); for (const y of [2.4, 2.8, 3.2]) k.torus(0.32, 0.12, 0, y, 0, ROPE, 6); k.box(0.12, 1.5, 0.9, 0.2, 0.9, 0.3, RAG); k.box(0.12, 1.2, 0.8, -0.2, 0.9, -0.3, RAG); }),
  // Age 2: black powder
  'o2-bomb': made(72, k => { k.ball(1.25, 0, 0, 0, DARK, 1, M); round(k, 6, 0, 1.05, -HALF, () => k.cone(0.3, 0.95, 0, 0, 0, TIN, 4, M)); k.cyl(0.4, 0.34, 0.5, 0, 1.05, 0, BRASS, 6, M); k.cyl(0.1, 0.1, 0.9, 0.12, 1.5, 0, ROPE, 4); k.ball(0.5, 0.2, 2.5, 0, HOT, 0, G); }),
  'o2-ball': made(73, k => { k.ball(1.7, 0, 0, 0, DARK, 1, M); k.torus(1.68, 0.26, 0, 0, 0, RUST, 12, M); round(k, 5, 0.2, 1.4, -1.1, () => k.cone(0.34, 1.4, 0, 0, 0, BONE, 5)); k.torus(0.5, 0.16, 0, -2.1, 0, IRON, 6, M); for (let i = 0; i < 4; i++) k.push().at(0.1 * (i % 2), -2.8 - i * 0.85, 0).rot(i % 2 ? HALF : 0, 0, HALF).torus(0.5, 0.15, 0, 0, 0, IRON, 6, M).pop(); }),
  'o2-keg': made(74, k => { k.push().sc(1, 1, 1); k.cyl(1.05, 1.4, 1.7, 0, -1.7, 0, WOOD, 9); k.cyl(1.4, 1.05, 1.7, 0, 0, 0, WOOD, 9); k.pop(); for (const [y, r] of [[-1.1, 1.24], [0, 1.42], [1.1, 1.24]]) k.torus(r, 0.16, 0, y, 0, IRON, 10, M); jaw(k, 5, 1.7, 0.7, 0.26, 1); k.cyl(0.1, 0.1, 0.9, 0, -2.6, 0, ROPE, 4); k.ball(0.55, 0, -2.8, 0, HOT, 0, G); flame(k, 0.45, 2.6, -2.7, FIRE, HOT); }),
  'o2-harpoon': made(75, k => { k.cyl(0.3, 0.3, 9, 0, -5, 0, WOOD, 6); k.cone(0.95, 3.4, 0, 4, 0, TIN, 4, M); round(k, 3, 4.6, 0.6, 2.6, () => k.cone(0.34, 2.2, 0, 0, 0, TIN, 4, M)); for (const y of [-3, 0, 3]) k.torus(0.4, 0.14, 0, y, 0, IRON, 7, M); for (let i = 0; i < 9; i++) k.push().at(0.14 * Math.sin(i * 1.7), -5.6 - i * 0.9, 0.14 * Math.cos(i * 1.3)).rot(i % 2 ? HALF : 0, 0, HALF).torus(0.46, 0.14, 0, 0, 0, IRON, 6, M).pop(); }),
  // Age 3: engines, oil and sheet metal
  'o3-saw': made(76, k => { saw(k, 2.5, 0.3, 14); }),
  'o3-shell': made(77, k => { k.cyl(1.05, 1.05, 4.2, 0, -2.2, 0, RUST, 8, M); k.cone(1.05, 2.4, 0, 2, 0, IRON, 8, M); for (const y of [-1.7, 0.4]) k.torus(1.08, 0.18, 0, y, 0, YEL, 10, M); jaw(k, 5, 2.1, 0.85, 0.26, 1); fins(k, 4, -3, 0.9, 1.5, 1.8, [IRON, RUST]); }),
  'o3-drum': made(78, k => { k.cyl(1.35, 1.35, 3.6, 0, -1.8, 0, YEL, 10, M); for (const y of [-1.7, -0.6, 0.6, 1.7]) k.torus(1.38, 0.15, 0, y, 0, RUST, 12, M); k.box(1.4, 1.2, 0.2, 0, -0.6, 1.3, DARK); fins(k, 4, -3, 0.9, 1.6, 1.9, [IRON, RUST, TIN]); k.cyl(0.4, 0.5, 0.7, 0, 1.8, 0, IRON, 6, M); flame(k, 0.85, 3, -1.8, FIRE, HOT); }),
  'o3-siege': made(79, k => { k.cyl(1.5, 1.5, 4.4, 0, -2.4, 0, IRON, 9, M); k.cone(1.5, 3, 0, 2, 0, RUST, 9, M); for (const y of [-2, -0.6, 0.8]) k.torus(1.54, 0.22, 0, y, 0, BRASS, 12, M); jaw(k, 7, 2, 1.25, 0.32, 1.4); fins(k, 5, -3.4, 1.2, 2, 2.4, [RUST, IRON, YEL]); }),
  'o3-bomb': made(80, k => { k.cyl(1.35, 1.35, 3.4, 0, -1.6, 0, IRON, 9, M); k.cone(1.35, 2.2, 0, 1.8, 0, YEL, 9, M); jaw(k, 6, 1.7, 1.1, 0.3, 1.1); for (const s of [1, -1]) k.ball(0.34, 0.9, 2.5, 0.55 * s, HOT, 0, G); fins(k, 4, -3, 0.9, 2, 1.9, [RUST, IRON]); }),
  // Age 4: rockets on serum; none of them flies quite straight
  'o4-rocket': made(81, k => { k.cyl(0.75, 0.75, 5, 0, -2.4, 0, TIN, 8, M); k.cone(0.75, 1.9, 0, 2.6, 0, YEL, 8, M); k.torus(0.8, 0.16, 0, 1.4, 0, RUST, 9, M); k.torus(0.8, 0.2, 0, -0.6, 0, SERUM, 9, G); fins(k, 4, -3.2, 0.6, 1.5, 1.9, [RUST, YEL]); k.cone(0.7, 0.9, 0, -3.2, 0, IRON, 8, M); }),
  'o4-big': made(82, k => { k.cyl(1.35, 1.35, 6.6, 0, -3.4, 0, TIN, 9, M); k.cone(1.35, 3, 0, 3.2, 0, RUST, 9, M); jaw(k, 7, 3.1, 1.1, 0.32, 1.3); for (const y of [2, -2.6]) k.torus(1.4, 0.22, 0, y, 0, YEL, 11, M); k.torus(1.42, 0.3, 0, -0.4, 0, SERUM, 11, G); k.box(0.7, 2.4, 0.5, 1.4, -1.4, 0, SERUMD, G); fins(k, 5, -4.6, 1, 2.4, 2.8, [RUST, YEL, IRON]); for (const s of [1, -1]) k.cyl(0.4, 0.4, 3.4, 0, -4, 1.4 * s, IRON, 6, M); k.cyl(0.95, 0.7, 1, 0, -4.2, 0, DARK, 8, M); }),
  'o4-shell': made(83, k => { k.cyl(0.95, 0.95, 4.6, 0, -2.2, 0, TIN, 8, M); k.cone(0.95, 2.9, 0, 2.4, 0, IRON, 8, M); round(k, 3, -1.2, 0.95, 0, () => k.cyl(0.24, 0.24, 3, 0, 0, 0, SERUM, 5, G)); for (const y of [-1.4, 2]) k.torus(1, 0.18, 0, y, 0, YEL, 10, M); flame(k, 0.6, 5, -2.2, SERUM, HOT); }),
  // Age 5: slag straight from the furnace
  'o5-slag': made(84, k => { k.ball(2.5, 0, 0, 0, LAVA, 1, G); for (const [a, b] of [[0, 0], [HALF, 0], [0.8, 0.9]]) k.push().rot(a, 0, b).torus(2.62, 0.32, 0, 0, 0, DARK, 12, M).pop(); round(k, 6, 0, 2.3, -HALF, () => k.cone(0.5, 1.9, 0, 0, 0, IRON, 4, M)); k.cone(0.7, 2.6, 0, 2, 0, IRON, 5, M); flame(k, 1.9, 9, -1.4, LAVA, FIRE); }),
  'o5-plasma': made(85, k => { k.ball(1.9, 0, 0, 0, FIRE, 1, G); round(k, 4, -1.8, 1.7, 0.2, () => k.cone(0.45, 4.2, 0, 0, 0, DARK, 4, M)); k.torus(2, 0.3, 0, -0.6, 0, BRASS, 11, M); flame(k, 1.6, 10, -1, LAVA, HOT); }),
  'o5-flak': made(86, k => { k.ball(0.8, 0, 0, 0, FIRE, 0, G); round(k, 4, 0, 0.6, -HALF, i => k.cone(0.3, 1.3, 0, 0, 0, i % 2 ? DARK : RUST, 4, M)); flame(k, 0.6, 5, -0.4, LAVA, HOT); })
};

// what falls off them and lies where it fell: splinters, plates, cogs and nuts; slag and serum glow until they are cold
export const ORC_PIECES = {
  splinter: { g: 70, d: 0.8, sway: 0, life: [1, 1.8], s: [0.7, 1.5], geo: k => { k.tbox(0.34, 0.22, 0.04, 0.04, 1.9, 0, -0.6, 0, '#ffffff', F.TEAM); } },
  plate: { g: 86, d: 0.5, sway: 0, life: [1.4, 2.6], s: [0.7, 1.6], geo: k => { k.push().rot(0, 0, 0.2).tbox(1.3, 0.16, 0.7, 0.16, 1.2, 0, -0.5, 0, '#ffffff', F.TEAM | M).pop(); k.ball(0.17, 0.2, 0.1, 0.1, '#d8d4cc', 0, F.TEAM | M); } },
  cog: { g: 90, d: 0.4, sway: 0, life: [1.4, 2.6], s: [0.6, 1.3], geo: k => { k.push().rot(HALF, 0, 0); k.cyl(0.62, 0.62, 0.3, 0, -0.15, 0, '#ffffff', 8, F.TEAM | M); for (let i = 0; i < 6; i++) k.push().rot(0, i / 6 * TAU, 0).box(0.34, 0.28, 0.34, 0.72, -0.14, 0, '#ffffff', F.TEAM | M).pop(); k.pop(); } },
  gob: { g: 74, d: 0.6, sway: 0, life: [0.7, 1.5], s: [0.6, 1.4], glow: true, geo: k => { k.ball(0.55, 0, 0, 0, '#ffffff', 0, F.TEAM | G, null, 1.3); } }
};

const WOODS = ['splinter', '#9c7044', '#6e4a2c', '#b98c58'], PLATES = ['plate', RUST, IRON, TIN], COGS = ['cog', RUST, BRASS, IRON], EMBER = ['gob', '#e87a1c', '#f0b03c'], DROPS = ['gob', SERUM, '#7ce03a'], SLAG = ['gob', LAVA, '#f07a20', LAVAD];
const SOOTY = [[0.075, 0.068, 0.062], [0.2, 0.19, 0.18]], WHITE = [[0.6, 0.57, 0.53], [0.74, 0.72, 0.68]];

// how the orcs' shots behave: in place of the glints and waves of light of shots.js, smoke, sparks and falling scrap.
// t: what shots.js draws with (its fx, its helpers)
export const LOUD = ({ fx, share, rnd, streak, glint, throwBits, c }) => {
  const soot = L => L.soot || SOOTY[0], drop = (x, y, z, cc, s, life, vx, vy, vz) => glint(x, y, z, cc, s, life, vx, vy, vz, { grav: 70, drag: 0.3, str: 2.6 }); // a spark that falls
  return {
    // fire, smoke and sparks per 100 px of its way
    fly(L, key, a, b, at, busy) {
      const T = L.trails && L.trails[key]; if (!T) return;
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = Math.hypot(dx, dy, dz); if (d < 0.01) return;
      const ux = dx / d, uy = dy / d, uz = dz / d, sz = T.size || 1, back = T.back == null ? 3 : T.back, wob = T.wob || 0;
      const each = (rate, f) => { let n = rate * d / 100 * busy; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; const q = Math.random(), s = (at + q * d) * 0.11, w = wob * Math.sin(s), v = wob * Math.cos(s * 0.83); f(a[0] + dx * q - ux * back - uz * w, a[1] + dy * q - uy * back + v, a[2] + dz * q - uz * back + ux * w); } };
      if (T.fire) each(T.fire, (x, y, z) => fx.trail(x, y, z, -ux * 12, -uy * 12, -uz * 12, sz, T.smoke, T.ramp == null ? L.ramp : T.ramp, T.last || 1));
      if (T.puffs) each(T.puffs, (x, y, z) => fx.exhaust(x, y, z, rnd(-2, 2), rnd(1, 5), rnd(-2, 2), rnd(0.7, 1.3), 1.6 * sz, 5.5 * sz, 0.6, T.smoke || soot(L)));
      if (T.sparks) each(T.sparks, (x, y, z) => drop(x, y, z, Math.random() < 0.4 ? L.c2 : L.c, rnd(0.7, 1.2) * sz, rnd(0.25, 0.55), rnd(-9, 9) - ux * 10, rnd(-2, 10), rnd(-9, 9) - uz * 10));
      if (T.bits && Math.random() < T.bits * d / 100 * busy) throwBits(L, b[0], b[1], b[2], 1, 7, { vx: ux * 12, vy: uy * 6, vz: uz * 12, size: 0.8 });
    },
    // a report: more fire than there need be, smoke out of every seam, sparks, now and then a piece of the gun
    muzzle(L, x, y, z, ux, uz, big, rise, kind) {
      const small = kind === 'bullet' && big < 1.5, ray = kind === 'beam';
      fx.muzzle(x, y, z, ux, uz, big * (ray ? 1 : small ? 1.25 : 1.2), !!L.powder, rise, L.ramp, !ray);
      if (small) { if (Math.random() < 0.35) drop(x, y, z, L.c2, 0.9, 0.35, ux * 24 + rnd(-10, 10), rnd(4, 14), uz * 24 + rnd(-10, 10)); return; }
      fx.spark(x, y, z, 3 * big, 34 * big, L.c); if (ray) { fx.crackle(x, y, z, 5 * big, 2, L.ramp); return; }
      for (const s of [1, -1]) fx.exhaust(x - ux * 3 * big, y, z - uz * 3 * big, -uz * 12 * s * big, rnd(2, 6), ux * 12 * s * big, rnd(0.7, 1.2), 1.6 * big, 6 * big, 0.6, soot(L)); // out of both sides of the breech
      if (Math.random() < 0.35 * big) throwBits(L, x, y, z, 1, 16, { vx: -ux * 8, vz: -uz * 8, size: 0.8 });
    },
    release() { /* a throw: nothing to see */ },
    // the engines on their backs and their beasts' (view.js smoke()): in fits and starts, a spark or a drop with it
    vent(L, x, y, z, r, go, bx, bz) {
      const n = go && Math.random() < 0.3 ? 2 : 1, s = soot(L);
      for (let i = 0; i < n; i++) fx.exhaust(x, y + i * r * 2, z, bx * 5 + rnd(-1.5, 1.5), rnd(6, 11) + i * 3, bz * 5 + rnd(-1.5, 1.5), rnd(0.9, 1.7), 1.9 * r, rnd(7, 10) * r, 0.5, s);
      if (L.cinders && Math.random() < L.cinders) glint(x, y, z, Math.random() < 0.5 ? L.c : L.c2, rnd(0.7, 1) * Math.min(1.4, 0.6 + r), rnd(0.5, 1), bx * 8 + rnd(-6, 6), rnd(12, 24), bz * 8 + rnd(-6, 6), { grav: 14, drag: 0.8, str: 2.2 });
    },
    dart(L, x, y, z, vx, vy, vz, T, len) {
      fx.dart(x, y, z, vx, vy, vz, T, len * 1.15, Math.random() < 0.3 ? L.ramp2 : L.ramp, c(L.c));
      if (Math.random() < 0.3 * share()) { const f = rnd(0.1, 0.6), s = rnd(-0.06, 0.06); fx.dart(x, y, z, vx - vz * s, vy, vz + vx * s, T * f, len * 0.6, L.ramp2, c(L.c2)); } // (whatever was in the barrel with it)
    },
    // a furnace's breath: a thick, uneven ray, an arc jumping along it, slag dripping off it all the way
    beam(L, a, b, size, big) {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...d) || 1;
      streak(a, b, size * 3.1, L.c, 0.24, 0.95); streak(a, b, size * 1.6, L.c2, 0.16, 0.9); streak(a, b, size * 0.7, L.core, 0.1, 1); fx.bolt(a, b, big ? 9 : 5, L.ramp);
      const n = Math.min(big ? 26 : 8, len / (big ? 8 : 26)) * share(); for (let i = 0; i < n; i++) { const f = (i + Math.random()) / n; drop(a[0] + d[0] * f, a[1] + d[1] * f, a[2] + d[2] * f, i % 3 ? L.c : L.c2, big ? 1.7 : 1.1, rnd(0.35, 0.8), rnd(-7, 7), rnd(-4, 9), rnd(-7, 7)); }
      fx.strike(b[0], b[1], b[2], 'metal', big ? 13 : 6, L.ramp); fx.flash(b[0], b[1], b[2], L.c, big ? 12 : 6, 0.14); fx.spark(b[0], b[1], b[2], big ? 7 : 2, big ? 48 : 30, L.c2); fx.smoke(b[0], b[1] + 1, b[2], big ? 0.8 : 0.35, 0.5, 1);
      if (big || Math.random() < 0.2) throwBits(L, b[0], b[1], b[2], big ? 4 : 1, big ? 36 : 18);
    },
    strike(L, x, y, z, heavy, steel, deflect) {
      if (!heavy) { if (Math.random() < 0.5) { fx.strike(x, y, z, 'ping', steel ? 5 : 4, L.ramp); fx.spark(x, y, z, 2, 34, L.c); if (Math.random() < 0.3) throwBits(L, x, y, z, 1, 16, { size: 0.7 }); } return; }
      fx.flash(x, y, z, L.c, (deflect ? 5 : 8) * heavy, 0.08); fx.strike(x, y, z, deflect ? 'ping' : 'metal', (deflect ? 9 : 13) * heavy, L.ramp); fx.spark(x, y, z, deflect ? 8 : 7, 60 * heavy, L.c);
      throwBits(L, x, y, z, deflect ? 2 : 5 * heavy, 42 * Math.sqrt(heavy)); if (!deflect) { fx.smoke(x, y + 1, z, 0.7 * heavy, 0.55, 1); fx.embers(x, y, z, 3 * heavy, 26); if (heavy > 1.1) fx.light(x, y + 12, z, L.c, 0.8 * heavy, 50, 0.16); }
    },
    // a blast: fire, black smoke, and half a workshop coming down round it
    blast(L, x, y, z, k, o = {}) {
      const q = Math.sqrt(k); fx.blast(x, y, z, k, { style: L.style, cols: L.cols, flash: L.core, air: o.air });
      throwBits(L, x, y + 3 * q, z, 5 + 6 * q, 38 + 18 * q, { size: 0.9 + 0.3 * q }); fx.embers(x, y + 3 * q, z, 5 * q, 30 * q, L.c);
      if (L.pool && !o.air) { fx.groundGlow(x, y, z, 15 * Math.pow(k, 0.7), L.c, 1.4, 0.4); for (let i = 0, n = 3 * q; i < n; i++) { const a = rnd(0, 6.28), r = rnd(2, 10) * q; fx.flames(x + Math.cos(a) * r, y + 1, z + Math.sin(a) * r, 3, 0.4 + 0.12 * q); } } // what it spilt burns on
      if (k > 1.4) for (let i = 0; i < 2 + q; i++) fx.plume(x + rnd(-3, 3) * q, y + 5 * q, z + rnd(-3, 3) * q, 0.6 * q, 0.6, 1, 3.4);
    },
    airburst(L, x, y, z, s) { fx.airburst(x, y, z, s * 1.1); fx.strike(x, y, z, 'metal', 14 * s, L.ramp); fx.spark(x, y, z, 7 * s, 60 * s, L.c); throwBits(L, x, y, z, 6 * s, 46); },
    // boiling blood, a curse: a red ring over the ground, steam and drops out of it
    root(L, x, y, z, R) { fx.wave(x, y, z, R * 0.3, R * 2, 0.5, L.ramp); fx.groundGlow(x, y, z, R * 1.1, L.c, 0.7, 0.35); for (let i = 0; i < 12; i++) { const a = rnd(0, 6.28), r = Math.sqrt(Math.random()) * R; fx.smoke(x + Math.cos(a) * r, y + 1, z + Math.sin(a) * r, 0.4, 0.4); drop(x + Math.cos(a) * r, y + 1, z + Math.sin(a) * r, L.c, 1.3, 0.7, 0, rnd(16, 30), 0); } }
  };
};

const FUSE = { sparks: 34, puffs: 14, smoke: [0.72, 0.7, 0.66] };
const SERUMFIRE = { burn: tinted('#259a0e', '#84e01e', '#fcffcc', 0.3), smoke: [0.3, 0.32, 0.24] }; // a rocket's motor on serum (exhaust.js draws it, on the nozzle: size, back: how far behind the middle that is)
export const ORC = {
  1: { own: LOUD, ramp: RAMP.steel, ramp2: RAMP.fire, c: '#ffcf7a', c2: '#ff8a3a', core: '#fff0c8', bits: [WOODS, WOODS, PLATES], cols: ['#6b5636', '#7d6a4f', WOOD, IRON], powder: true, soot: WHITE[0],
    style: { art: ['boomA', 'boomA', 'burstB'], ramp: RAMP.powder, heat: 0, smoke: WHITE, core: [1, 0.8, 0.55], glow: '#ffa858', dirt: 1.3, fireK: 0.8, puffs: 1.4 },
    pick: kind => kind === 'arrow' || kind === 'bolt' ? 'o1-javelin' : kind === 'shell' || kind === 'ball' ? 'o2-ball' : null,
    trails: { 'o1-javelin': { bits: 0.35, puffs: 1, smoke: [0.5, 0.42, 0.32], size: 0.5, back: 5 }, 'o2-ball': { puffs: 6, smoke: WHITE[0], size: 0.7, bits: 0.4 } } },
  2: { own: LOUD, ramp: RAMP.powder, ramp2: RAMP.fire, c: '#ffc070', c2: '#ff7a2a', core: '#fff0c8', bits: [WOODS, PLATES, COGS, EMBER], cols: ['#6b5636', '#7d6a4f', WOOD, IRON], powder: true, soot: WHITE[0],
    style: { art: ['boomA', 'boomB', 'burstB'], ramp: RAMP.fire, heat: 0.02, smoke: WHITE, core: [1, 0.8, 0.5], glow: '#ffa040', dirt: 1.3, fireK: 0.95, puffs: 1.8, spark: '#ffd27a' },
    pick: (kind, w) => kind === 'arrow' || kind === 'bolt' ? 'o1-javelin' : kind === 'flak' ? 'o2-harpoon' : kind === 'shell' && w.range < 80 ? 'o2-bomb' : kind === 'shell' && w.splash ? 'o2-keg' : kind === 'shell' || kind === 'ball' ? 'o2-ball' : kind === 'bomb' ? 'o2-keg' : null,
    trails: { 'o1-javelin': { bits: 0.35, puffs: 1, size: 0.5, back: 5 }, 'o2-bomb': { ...FUSE, size: 0.7, back: 0 }, 'o2-ball': { puffs: 12, smoke: WHITE[0], sparks: 6, bits: 0.4, back: 5 }, 'o2-keg': { ...FUSE, sparks: 40, fire: 12, size: 0.8 }, 'o2-harpoon': { puffs: 5, smoke: WHITE[0], size: 0.5, back: 12 } } },
  3: { own: LOUD, ramp: RAMP.fire, ramp2: RAMP.steel, c: '#ffb050', c2: '#ffe2a0', core: '#ffe8b8', bits: [PLATES, PLATES, COGS, EMBER], cols: [RUST, IRON, '#4d4036', '#6b5636'], cinders: 0.1,
    style: { art: ['boomC', 'boomB', 'boomA'], ramp: RAMP.fire, heat: 0.02, smoke: SOOTY, core: [1, 0.66, 0.36], glow: '#ff7424', dirt: 1, fireK: 1.2, puffs: 1.5, spark: '#ffd27a' },
    pick: (kind, w) => kind === 'shell' && w.minRange ? 'o3-drum' : kind === 'shell' && w.splash ? 'o3-siege' : kind === 'shell' ? 'o3-saw' : kind === 'rocket' || kind === 'bolt' || kind === 'flak' ? 'o3-shell' : kind === 'arrow' ? 'o1-javelin' : kind === 'bomb' ? 'o3-bomb' : null,
    trails: { 'o1-javelin': { bits: 0.35, puffs: 1, size: 0.5, back: 5 }, 'o3-saw': { sparks: 46, puffs: 5, size: 0.9, back: 2 }, 'o3-drum': { fire: 16, puffs: 12, sparks: 14, bits: 0.5, size: 1, last: 0.9 }, 'o3-siege': { puffs: 16, sparks: 14, size: 1.1, bits: 0.6 }, 'o3-shell': { puffs: 14, sparks: 10, size: 0.8 }, 'o3-bomb': { puffs: 12, sparks: 14, size: 1.2, bits: 1 } } },
  4: { own: LOUD, ramp: RAMP.serum, ramp2: RAMP.fire, c: '#a8f050', c2: '#ffd06a', core: '#d8ff90', bits: [PLATES, COGS, DROPS, DROPS], cols: [YEL, IRON, '#4d4036', TIN], soot: [0.13, 0.15, 0.085], cinders: 0.1,
    style: { art: ['boomC', 'boomB', 'boomC'], ramp: RAMP.serum, heat: 0.02, smoke: [[0.09, 0.1, 0.05], [0.24, 0.27, 0.17]], core: [0.6, 1, 0.22], glow: '#8ee03a', dirt: 0.9, fireK: 1.2, puffs: 1.5, spark: '#d8ff7a' },
    pick: (kind, w) => kind === 'shell' && w.minRange ? 'o4-big' : kind === 'rocket' && w.splash ? 'o4-big' : kind === 'rocket' || kind === 'flak' || kind === 'bolt' || kind === 'arrow' ? 'o4-rocket' : kind === 'shell' ? 'o4-shell' : kind === 'bomb' ? 'o3-bomb' : null,
    trails: { 'o4-rocket': { motor: { ...SERUMFIRE, size: 1, back: 3.2 }, sparks: 16, wob: 1.1, size: 0.85, back: 6 }, 'o4-big': { motor: { ...SERUMFIRE, size: 1.75, back: 4.2 }, sparks: 24, wob: 1.8, size: 1.35, back: 9, bits: 0.5 }, 'o4-shell': { fire: 14, sparks: 18, size: 0.8 }, 'o3-bomb': { puffs: 14, sparks: 16, size: 1.2, bits: 1 } } },
  5: { own: LOUD, ramp: RAMP.blood, ramp2: RAMP.fire, c: '#ff5a2a', c2: '#ffb050', core: '#fff0d8', bits: [PLATES, SLAG, SLAG, COGS], cols: [DARK, IRON, RUST, '#4d2a20'], pool: true, soot: [0.075, 0.055, 0.052], cinders: 0.5,
    style: { art: ['boomC', 'boomB', 'boomC'], ramp: RAMP.blood, heat: 0.04, smoke: [[0.06, 0.045, 0.045], [0.18, 0.15, 0.15]], core: [1, 0.55, 0.3], glow: '#ff4a1c', dirt: 0.8, fireK: 1.35, puffs: 1.6, spark: '#ffc27a' },
    pick: (kind, w) => kind === 'plasma' ? 'o5-plasma' : kind === 'flak' ? 'o5-flak' : kind === 'shell' || kind === 'ball' || kind === 'bomb' ? 'o5-slag' : kind === 'rocket' || kind === 'bolt' || kind === 'arrow' ? 'o5-plasma' : null,
    trails: { 'o5-slag': { fire: 30, puffs: 12, sparks: 34, size: 1.5, back: 5, bits: 1.4 }, 'o5-plasma': { fire: 26, sparks: 26, size: 1.2, back: 5, bits: 0.5 }, 'o5-flak': { fire: 16, sparks: 12, size: 0.7 } } }
};
