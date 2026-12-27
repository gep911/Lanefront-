// Lanefront "next" renderer: a race's own shots. What a race looses, how it flies, what it leaves behind and how it lands,
// Age by Age (GEP 2026-12-26: the elves' "projectiles must also be reworked into a more magical" look). One file a race
// (shots-elf.js) holds its table; this one draws it. A race without a table, or an Age it leaves out, keeps the common shots.
//
// A race's table: { age: look }, a look being
//   ramp, ramp2   its colours of fire (toon.js RAMP), ramp2 for the odd one in between
//   c, c2, core   its glow, its second colour and the white-hot middle of it (css)
//   bits          what flies off where it strikes: [[piece, css, css...], ...] (PIECES below)
//   spike         what bursts from the ground under a blast or a root spell (a key of the race's models), or null
//   bloom         its blast makes things grow: the ground is torn open and lifted, roots, ferns and a blossom (glass: spears of crystal) break out of it, wither within a second or two and leave
//                 a ring of moss and a scar that glows out: { tip: the colour of petals' and spears' tips, silk: of the ribbons that wind up round a shot, hot: its paler light, violet: 0 .. 1 }. Without one:
//   style         its blast, as in fx.js STY
//   leaves        how many more bits its blast throws
//   pick(kind, w) the model of a shot (a key of the race's models), or null for the common one
//   trails        a model -> what it leaves behind on its way:
//                 { glints: per 100 px flown, ribbon: how wide, helix: how far off it two threads of light wind round it (view.js), bits: per 100 px, c, c2, size, life,
//                   smoke: burning puffs per 100 px, puff: their size, tint: their two greys, line: the thin smoke line of a lobbed shell }
//   gun           it is loosed with powder and fire, not with light: 1, 2 black powder's white smoke; 3 up smokeless; how hot (shots-dwf.js)
//   wave          how strong the ring of light round a blast is (0.75); embers: how much of a blast rains down burning (0)
//   drip          its rays are molten: drops fall from them
//   own(tools)    for a race whose shots behave in a way of their own (the orcs: smoke and sparks in place of motes and waves of
//                 light): its versions of the functions createShots returns, all of them or some (shots-orc.js LOUD)
// Look only: nothing here is known to the sim.
import { Kit, F, col } from './kit.js';
import { Pool } from './rig.js';
import { LARGE } from './toon.js';
import { ELF, ELF_MODELS, face, torn } from './shots-elf.js';
import { DWF, DWF_MODELS } from './shots-dwf.js';
import { ORC, ORC_MODELS, ORC_PIECES } from './shots-orc.js';

const LOOKS = { elf: ELF, dwf: DWF, orc: ORC };
export const SHOT_MODELS = { ...ELF_MODELS, ...DWF_MODELS, ...ORC_MODELS };
const rnd = (a, b) => a + Math.random() * (b - a), TAU = Math.PI * 2, HALF = Math.PI / 2, pick = a => a[(Math.random() * a.length) | 0];
export const shotLook = (race, age) => (LOOKS[race] && LOOKS[race][Math.min(5, age || 1)]) || null;

// small pieces that tumble through the air, in the colour they are given: g how fast they fall, d how the air holds them, sway
// (a leaf's), glow (they shine and shrink away; the others lie where they fall)
const PIECES = {
  leaf: { g: 26, d: 2.2, sway: 9, life: [1.1, 2], s: [0.8, 1.35], geo: k => { k.push().sc(1, 1, 0.16).cone(0.62, 1.5, 0, 0, 0, '#ffffff', 4, F.TEAM).cone(0.62, 0.7, 0, 0, 0, '#ffffff', 4, F.TEAM, { rx: Math.PI }).pop(); } },
  // (cut glass: a bright side and a dark one, and one face that its light comes through)
  shard: { g: 62, d: 0.7, sway: 0, life: [0.5, 1], s: [0.3, 1.05], glow: true, geo: k => { const R = [[0.36, 0.1, 0], [0.05, 0, 0.3], [-0.3, 0.14, 0.04], [-0.02, 0.05, -0.26]], top = [0.05, 1.35, 0], foot = [0, -0.55, 0]; R.forEach((p, i) => { const q = R[(i + 1) % 4], g = [0.85, 0.2, 0.5, 0.3][i], v = [g, g, g]; face(k, top, q, p, v, i === 2 ? F.TEAM | F.GLOW : F.TEAM | F.METAL); face(k, foot, p, q, [g * 0.6, g * 0.6, g * 0.6], F.TEAM | F.METAL); }); } },
petal: { g: 13, d: 2.4, sway: 7, life: [1, 1.7], s: [0.8, 1.5], glow: true, geo: k => { const R = [[0, -1.25, 0], [0.5, -0.35, 0.2], [0.56, 0.4, 0.26], [0, 1.3, 0.1], [-0.56, 0.4, 0.26], [-0.5, -0.35, 0.2]], m = [0, 0.05, -0.08]; R.forEach((p, i) => { const q = R[(i + 1) % 6], g = [0.75, 0.95, 0.6, 0.4, 0.5, 0.3][i], f = i === 1 ? F.TEAM | F.GLOW : F.TEAM | F.METAL; face(k, m, p, q, [g, g, g], f); face(k, m, q, p, [g * 0.55, g * 0.55, g * 0.55], F.TEAM | F.METAL); }); } }, // (cupped, one side of it bright)
  rock: { g: 95, d: 0.5, sway: 0, life: [1, 1.9], s: [0.6, 1.5], geo: k => { k.ball(0.62, 0, 0, 0, '#ffffff', 0, F.TEAM); } },
  slag: { g: 74, d: 0.5, sway: 0, life: [0.55, 1.1], s: [0.5, 1.15], glow: true, geo: k => { k.ball(0.46, 0, 0, 0, '#ffffff', 0, F.TEAM | F.GLOW); } },
  scrap: { g: 88, d: 0.8, sway: 0, life: [1, 1.8], s: [0.6, 1.3], geo: k => torn(k, 1, 1.6, 3, F.TEAM, F.TEAM | F.METAL) },
  ...ORC_PIECES
};

// a gun goes off: a star of flame with a dark heart (shapes.js flare), its light on the gunner and the ground, and its smoke. (dx, dy, dz): the way it points;
// big: 1 a rifle, 2.2 a tank's gun, more by what it fires; o: { powder: black powder's (more smoke, softer fire), hot, cool (linear), css: its light, smoke, ground: the
// height of the ground under it, brake: it throws fire and smoke to its sides }
export const createGunfire = ({ fx, shapes }) => (x, y, z, dx, dy, dz, big = 1, o = {}) => {
  const small = big < 1.5, L = Math.hypot(dx, dy, dz) || 1, d = [dx / L, dy / L, dz / L], q = Math.sqrt(big), hot = o.hot || [1, 0.8, 0.38], cool = o.cool || (o.powder ? [0.95, 0.33, 0.06] : [1, 0.24, 0.02]), len = (small ? 5.4 : 5.6) * big * (1 + 0.45 * LARGE.k); // (larger from where a battle is watched, as the soldiers are)
  shapes.flare.add({ x, y, z, d, s: len * rnd(0.95, 1.35), p: (o.powder ? 0.27 : 0.18) * rnd(0.85, 1.15), q: o.brake ? 0.62 : small ? 0.36 : 0.45, r: small ? 0.25 : 0.5 * big, life: small ? 0.085 : 0.11 + 0.012 * big, hot, glow: small ? 1.7 : 1.85, cool });
  fx.flash(x + d[0] * len * 0.4, y + d[1] * len * 0.4, z + d[2] * len * 0.4, o.css || '#ff9a4a', (small ? 2 : 2.4) * big, 0.07);
  if (!small) fx.light(x + d[0] * 5, y + 9, z + d[2] * 5, o.css || '#ffb060', 0.55 * big, 50 * q, 0.13);
  if (o.smoke === false) return;
  // smoke: a jet of it ahead that stops short in the air and rolls, and (a brake) one out of each side; for a breath it is still lit from inside
  const c0 = o.powder ? [0.62, 0.59, 0.55] : [0.4, 0.375, 0.34], c1 = o.powder ? [0.56, 0.55, 0.55] : [0.5, 0.49, 0.47], n = small ? (o.powder ? 2 : Math.random() < 0.35 ? 1 : 0) : (o.powder ? 5 : 3) + (o.brake ? 2 : 0);
  for (let i = 0; i < n; i++) {
    const side = !small && o.brake && i > n - 3 ? (i & 1 ? 1 : -1) : 0, u = (i + rnd(0.2, 0.8)) / n, v = (side ? 34 : 62 * (1 - 0.7 * u)) * q * (o.powder ? 1 : 0.85), vx = side ? -d[2] * side * v : d[0] * v, vz = side ? d[0] * side * v : d[2] * v, s = (o.powder ? 8 : 5.2) * (small ? 0.62 : 1) * big * rnd(0.8, 1.2);
    fx.card({ sheet: Math.random() < 0.4 ? 'smoke' : 'puff', fps: 0, x: x + d[0] * (1 + u * 2) * q, y: y + d[1] * 2, z: z + d[2] * (1 + u * 2) * q, vx: vx + rnd(-4, 4) * q, vy: (side ? 0 : d[1] * v) + rnd(1, 5), vz: vz + rnd(-4, 4) * q, drag: 4.2, grav: -2.5, wind: 1.2, life: (o.powder ? rnd(1.1, 1.9) : rnd(0.6, 1.1)) * (small ? 0.75 : 1), s0: s * 0.24, s1: s * rnd(0.85, 1.2), ease: 3,
      hold: 0.12, fade: 0.9, c0, c1, shade: 0.55, ramp: 1, heat: [0.5, -5], rot: rnd(0, TAU), spin: rnd(-0.7, 0.7), a: o.powder ? 0.85 : 0.6 }, i > 0);
  }
  if (big > 2 && o.ground != null && y - o.ground < 26) { fx.groundGlow(x + d[0] * 6, o.ground, z + d[2] * 6, 15 * big, o.css || '#ffa050', 0.12, 0.4); for (let i = 0, m = Math.min(9, 2 + 1.6 * big); i < m; i++) { const a = rnd(0, TAU), v = rnd(16, 34) * q; fx.gust(x + d[0] * 5 + Math.cos(a) * 3 * big, o.ground + 1, z + d[2] * 5 + Math.sin(a) * 3 * big, Math.cos(a) * v + d[0] * 9, Math.sin(a) * v + d[2] * 9, 2.3 * big, 0.42); } } // (the blast of it presses the dust out along the ground)
};

export function createShots({ scene, mat, fx, RAMP, pool, share, shapes }) {
  const gunfire = createGunfire({ fx, shapes });
  const pieces = [], spikes = [], pools = {};
  for (const k in PIECES) { const kit = new Kit(3, { jit: 0.02 }); PIECES[k].geo(kit); pools[k] = new Pool(scene, kit.geometry(), mat, { cap: 64, shadow: false, receive: false }); }
  const K = () => share(); // (the graphics level's share of effects)
  const dull = a => { const l = a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11, k = Math.min(1, 0.24 / l); return k < 1 ? [a[0] * k, a[1] * k, a[2] * k] : a; }; // (stone and iron that fly past in the light of a fire: never white)
  const lin = {}, c = s => lin[s] || (lin[s] = col(s)), dim = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

  // sparks of its own light, all round or along d, and the hot heart of a hit (shapes.js). s: how far they fly, how big it is
  const sparks = (L, x, y, z, s, o = {}) => shapes.spike.add({ x, y, z, d: o.d, s, p: o.p != null ? o.p : 0.1, q: 0.03, r: o.r || 0, life: 0.36 + s * 0.012, hot: c(L.core), glow: 2.4, cool: c(L.c) }), heart = (L, x, y, z, s, life = 0.13) => shapes.spot.add({ x, y, z, s, life, hot: c(L.core), glow: 2.4, cool: c(L.c) });
  // n pieces thrown from a spot at up to `speed`
  function throwBits(L, x, y, z, n, speed, o = {}) {
    for (let i = 0, m = n * Math.max(0.35, K()); i < m; i++) {
      if (m - i < 1 && Math.random() > m - i) break;
      const [kind, ...cols] = pick(L.bits), q = PIECES[kind], a = Math.random() * TAU, e = o.flat ? rnd(0, 0.4) : rnd(0.1, 1.3), sp = rnd(0.35, 1) * speed;
      if (pieces.length > 240) pieces.shift();
      pieces.push({ kind, q, x, y, z, vx: Math.cos(a) * Math.cos(e) * sp + (o.vx || 0), vy: Math.sin(e) * sp + (o.vy || 0), vz: Math.sin(a) * Math.cos(e) * sp + (o.vz || 0), yaw: rnd(0, TAU), rot: rnd(0, 4), sy: rnd(-7, 7), sr: rnd(-6, 6), s: rnd(...q.s) * (o.size || 1), c: q.glow || kind === 'leaf' ? c(pick(cols)) : dull(c(pick(cols))), t: 0, life: rnd(...q.life) * (q.sway && o.lie ? o.lie : 1), w: rnd(0, TAU) });
    }
  }
  // spikes that shoot out of the ground round a spot, stand a moment and are gone: crystals under a blast, roots under a spell
  function grow(L, x, z, R, n, h, life = 0.9) {
    if (!L.spike) return;
    for (let i = 0, m = Math.max(2, Math.round(n * Math.max(0.5, K()))); i < m; i++) {
      if (spikes.length > 170) spikes.shift();
      const a = i / m * TAU + rnd(-0.4, 0.4), q = Math.sqrt(rnd(0.12, 1)) * R, px = x + Math.cos(a) * q, pz = z + Math.sin(a) * q;
      spikes.push({ key: L.spike, x: px, z: pz, y: fx.groundY ? fx.groundY(px, pz) : 0, yaw: Math.atan2(Math.cos(a), Math.sin(a)), tilt: 0.12 + 0.5 * q / R, s: h * rnd(0.6, 1.15) * (1.15 - 0.45 * q / R), t: -0.12 * q / R - rnd(0, 0.06), life: life * rnd(0.8, 1.2) });
    }
  }
  const glint = (x, y, z, cc, s, life, vx = 0, vy = 0, vz = 0, o) => fx.emit({ x, y, z, vx, vy, vz, life, s0: s * 0.6, s1: s * 0.2, a0: 1, a1: 0, c0: c(cc), c1: dim(c(cc), 0.6), drag: 1.5, spin: 0, ...o });
  // a streak of light between two points, w wide
  const streak = (a, b, w, cc, life, al = 0.75) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
    fx.emit({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2, vx: dx / L * 1e-3, vy: dy / L * 1e-3, vz: dz / L * 1e-3, life, s0: w, s1: w * 0.35, a0: al, a1: 0, c0: c(cc), c1: dim(c(cc), 0.5), drag: 0, str: Math.max(1.01, L * 1.5 / w), spin: 0 }, false);
  };
  // a blossom that opens at a spot, s px to the tips of its petals, facing d (up without it). kind: 0 wide open, 1 half open, 2 a bud that bursts at last (left out: by chance);
  // air: there is no ground under it. An Age of glass has spears of crystal in its place (shapes.js gem): they stand longer, break and fall
  const flower = (L, x, y, z, s, life, o = {}) => { const t = c(L.bloom.tip), glass = L.bloom.glass, by = Math.random(), kind = o.kind != null ? o.kind : by < 0.5 ? 0 : by < 0.8 ? 1 : 2; (glass ? shapes.gem : shapes.flower).add({ x, y, z, d: o.d, s, p: t[0], q: t[1], r: t[2], life: glass ? life * 1.4 : life, delay: o.delay, seed: kind + (o.air ? 4 : 0) + Math.random() * 0.98, hot: c(L.bloom.hot), glow: o.glow || 1, cool: c(o.c || L.c) }); };
  // the light of a spell on all that is near: how far it reaches, how strong it is, how long it stays (shapes.js lume)
  // (half of its colour only: pure lime light on green leaves was lime again, however dark they are)
  const mild = a => { const l = a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11; return [(a[0] + l * 1.08) / 2, (a[1] + l) / 2, (a[2] + l * 0.86) / 2]; };
  const shine = (L, x, y, z, s, k, life, hold = 0.2) => shapes.lume.add({ x, y, z, s, p: 0.01, q: hold, life, hot: mild(c(L.c)), glow: k * 0.85, cool: mild(c(L.c2)) });
  // which way the ground faces at a spot, looked at r px round it
  const faces = (x, z, r) => { const g = fx.groundY; return g ? [g(x - r, z) - g(x + r, z), 2.4 * r, g(x, z - r) - g(x, z + r)] : [0, 1, 0]; };
  // what grows on each land and the earth under it, damp and dry (linear)
  const LAND = { human: [[0.085, 0.125, 0.03], [0.1, 0.072, 0.05], [0.17, 0.13, 0.095]], elf: [[0.07, 0.13, 0.03], [0.085, 0.064, 0.045], [0.155, 0.125, 0.09]], dwarf: [[0.5, 0.54, 0.6], [0.09, 0.08, 0.075], [0.19, 0.175, 0.165]], orc: [[0.2, 0.17, 0.06], [0.16, 0.085, 0.052], [0.28, 0.175, 0.115]] }, WOOD = [0.13, 0.085, 0.05];
  // a blast that makes things grow (a look with `bloom`). A seed of light strikes; the ground under it is torn open, its slabs tilt up with the grass still on them, clods fly; roots, ferns
  // and in their midst a blossom (or spears of crystal) break out of the gap in a tenth of a second, wither within a second or two and sink back. What stays are leaves on the ground, a ring of moss
  // and a scar whose light goes out. Its light falls on soil, hulls and men; the thing itself stays darker than they are.
  // (The order: one of them leads and has all of this; where several open together the others are a burst of leaves, a few ferns and a short light: shapes.js rank)
  function bloom(L, x, y, z, k, air) {
    const B = L.bloom, [lit, big] = shapes.rank(k, x, z, 1.1), q = Math.sqrt(k), S = 28 * Math.pow(k, 0.74) * big, great = lit > 0.9 && k > 0.8, life = rnd(0.95, 1.15) * (0.95 + 0.2 * q) * (0.6 + 0.4 * lit), R = 31 * (1 - Math.exp(-S * 0.6 / 31));
    heart(L, x, y + S * 0.12, z, S * 0.035, 0.12); sparks(L, x, y + S * 0.1, z, S * (great ? 0.6 : 0.4), { r: air ? 0 : y });
    if (k >= 0.5) { shine(L, x, y + 7 + R * 0.4, z, 34 + S * 1.5, (great ? 1.45 : 1) * lit, 0.5 + 0.45 * life, 0.35); if (great) fx.light(x, y + 12 + 12 * q, z, L.c, (0.4 + Math.min(k, 6.4) * 0.35) * lit, 60 + 46 * q, 0.4 + 0.35 * life); }
    if (air) { flower(L, x, y, z, R * (B.glass ? 0.42 : 0.62), life * 0.7, { air: true, d: [rnd(-0.5, 0.5), rnd(0.3, 1), rnd(0.2, 0.8)], glow: 0.5 + 0.4 * lit, kind: 1 }); return; }
    if (fx.onBlast) fx.onBlast(x, z, S); // (it blows the low fog aside: mist.js)
    // (green: a fern's, dark; only a breath of the spell's own colour is in it: 2026-12-27, a burst of pure lime was the loudest thing in the picture)
    const d = faces(x, z, R * 0.5), [grass, wet, dry] = LAND[(fx.landAt && fx.landAt(x, z)) || 'human'] || LAND.human, v = B.violet || 0, g0 = c(L.c), green = [0.05 + g0[0] * 0.13, 0.082 + g0[1] * 0.12, 0.02 + g0[2] * 0.1], long = life * (great ? 1.75 : 1.1);
    shapes.scar.add({ x, y, z, d, s: R * (great ? 1.5 : 1.05), p: great ? 1 : 0.7, q: great ? 0.72 : 0.55, life: great ? 7.5 : 4.5, hot: c(B.hot), glow: 0.95, cool: mild(c(L.c)) });
    shapes.crown.add({ x, y: y - 0.4, z, s: R * (great ? 0.95 : 0.6), p: 0.75, q: 0.055, life: 0.7 + 0.12 * q, hot: wet, cool: dry, glow: 1 });
    if (great || k > 1.8 && lit > 0.5) shapes.turf.add({ x, y, z, d, s: R * 0.7, p: great ? 0.3 : 0.26, q: 0.5 * lit, r: v, life: long * 1.25, hot: grass, cool: dry });
    shapes.sprout.add({ x, y: y - 0.3, z, d, s: R * (great ? (B.glass ? 0.66 : 0.95) : 0.55), p: great ? 1 : 0.85, q: 0.1 * lit, life: long, delay: 0.02, hot: green, cool: mild(c(L.c2)) });
    if (great) {
      shapes.root.add({ x, y: y - 0.6, z, s: R * 0.95, p: R * 0.3, life: long * 1.1, hot: WOOD, cool: green }); flower(L, x, y - 0.4, z, R * (B.glass ? 1.02 : 0.82), long * (B.glass ? 0.85 : 0.95), { d, glow: 1, kind: 1, delay: 0.03 });
      if (k > 2.2) for (let i = 0, n = 2, a0 = rnd(0, TAU); i < n; i++) { const a = a0 + (i + rnd(-0.2, 0.2)) / n * TAU, r = S * rnd(0.5, 0.72), px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, py = fx.groundY ? fx.groundY(px, pz) : y, w = rnd(0.06, 0.2), e = faces(px, pz, 5); shapes.sprout.add({ x: px, y: py - 0.3, z: pz, d: e, s: R * rnd(0.36, 0.5), p: 1, q: 0.11, life: long * 0.8, delay: w, hot: green, cool: mild(c(L.c2)) }); if (i) flower(L, px, py - 0.3, pz, R * 0.42, long * 0.6, { d: e, delay: w, glow: 0.7, kind: 1 }); } // (how far a big one reaches: tufts that come up round it)
    } else if (B.glass && lit > 0.4) flower(L, x, y - 0.4, z, R * 0.5, long * 0.8, { d, glow: 0.7, kind: 0, delay: 0.03 });
    if (lit > 0.5) fx.sheen(x, y, z, R * 2.2, L.c, 0.7, 0.07 * lit); // (a little of its light hangs in the low mist round it for a breath)
    if (k >= 2) fx.addShake(0.25 * (Math.min(k, 6.4) - 1), x, y, z);
  }
  // two directions square to a flight, for what winds round it
  const across = (ux, uy, uz) => { const h = Math.hypot(ux, uz) || 1e-3, s = [-uz / h, 0, ux / h]; return [s, [uy * s[2] - uz * s[1], uz * s[0] - ux * s[2], ux * s[1] - uy * s[0]]]; };

  const api = {
    look: shotLook,
    model: (L, kind, w) => (L.pick && L.pick(kind, w)) || null,
    // what a shot leaves behind it between two frames (a: where it was, b: where it is), in the air for `at` px so far
    fly(L, key, a, b, at, busy) {
      const T = L.trails && L.trails[key]; if (!T) return;
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = Math.hypot(dx, dy, dz); if (d < 0.01) return;
      const ux = dx / d, uy = dy / d, uz = dz / d, sz = T.size || 1, life = T.life || 0.4, c1 = T.c || L.c, c2 = T.c2 || L.c2;
      const [S, U] = across(ux, uy, uz), put = (f, r, w, cc, s, l) => { const q = Math.cos(w) * r, v = Math.sin(w) * r; glint(a[0] + dx * f + S[0] * q + U[0] * v, a[1] + dy * f + S[1] * q + U[1] * v, a[2] + dz * f + S[2] * q + U[2] * v, cc, s, l, (S[0] * q + U[0] * v) * 0.8, (S[1] * q + U[1] * v) * 0.8 + 1.5, (S[2] * q + U[2] * v) * 0.8); };
      let n = (T.glints || 0) * (L.bloom ? 0.3 : 0.7) * d / 100 * busy; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; put(Math.random(), rnd(0.1, 0.9) * sz, rnd(0, TAU), Math.random() < 0.35 ? c2 : c1, rnd(0.5, 1.1) * sz, rnd(0.6, 1.2) * life); }
      if (T.smoke) for (let q = T.smoke * d / 100 * Math.max(0.4, busy); q > 0; q--) { if (q < 1 && Math.random() > q) break; const f = Math.random(); fx.trail(a[0] + dx * f - ux * 3, a[1] + dy * f - uy * 3, a[2] + dz * f - uz * 3, -ux * 10, -uy * 10, -uz * 10, T.puff || 1, null, L.ramp, 1, T.tint); }
      if (T.bits && Math.random() < T.bits * d / 100 * busy) throwBits(L, b[0], b[1], b[2], 1, 5, { vx: ux * 14, vy: uy * 10, vz: uz * 14, size: 0.8 });
    },
    // the light in the hand, at the string or in the mouth of a staff as a shot leaves it
    muzzle(L, x, y, z, ux, uz, big, rise, kind) {
      if (L.gun) { // powder and fire: smoke rolls out after the flash, sparks and gobbets of burning stuff fly ahead of the shot
        const n = kind === 'bullet' && big < 1.5 ? (Math.random() < 0.3 ? 1 : 0) : (1 + L.gun * 0.5) * big;
        gunfire(x, y, z, ux, rise, uz, big * (big < 1.5 ? 1 : 1.15), { powder: L.gun < 3, hot: c(L.core), cool: c(L.c), css: L.c, smoke: kind !== 'beam', brake: L.gun > 2 && kind === 'shell' });
        for (let i = 0; i < n; i++) { const v = rnd(26, 70) * Math.sqrt(big), s = rnd(-0.4, 0.4); glint(x, y, z, i % 3 ? L.c : L.c2, rnd(0.8, 1.5) * Math.sqrt(big), rnd(0.25, 0.6), (ux - uz * s) * v, (rise + rnd(-0.1, 0.5)) * v, (uz + ux * s) * v, { grav: 55, str: 1.9, drag: 1.4 }); }
        if (big >= 1.5 && L.gun > 3 && Math.random() < 0.8) throwBits(L, x, y, z, 1.5, 24, { vx: ux * 30, vz: uz * 30, size: 0.8 });
        return;
      }
      if (kind === 'bullet' && big < 1.5) { sparks(L, x, y, z, 2.6 * (1 + 0.5 * LARGE.k), { d: [ux, rise, uz], p: 0.75 }); heart(L, x, y, z, 0.4, 0.09); return; }
      heart(L, x, y, z, 0.6 * big, 0.12); sparks(L, x, y, z, 4.5 * big, { d: [ux, rise, uz], p: 0.6 }); throwBits(L, x, y, z, 0.8 * big, 20, { vx: ux * 24, vz: uz * 24, size: 0.7 }); // sparks of light and a leaf or two go with the shot as it leaves
      if (big >= 1.5) { shine(L, x + ux * 6, y + 5, z + uz * 6, 26 + 10 * big, 1.1, 0.2); shapes.silk.add({ x, y, z, d: [ux, rise, uz], s: 1.7 * big, p: 8 * big, q: 0.2 * Math.sqrt(big), life: 0.42, hot: c(L.bloom.hot), glow: 0.9, cool: c(L.bloom.silk) }); }
    },
    release(L, x, y, z) { if (Math.random() < 0.6) glint(x, y, z, L.c, 2.4, 0.16); if (Math.random() < 0.3) glint(x, y, z, L.c2, 1.2, 0.4, rnd(-4, 4), rnd(3, 8), rnd(-4, 4)); }, // (an arrow off the string: hardly anything)
    // a shot too fast to see fly: a dart of light with a glint or two shaken off it
    dart(L, x, y, z, vx, vy, vz, T, len) { fx.dart(x, y, z, vx, vy, vz, T, len, Math.random() < 0.25 ? L.ramp2 : L.ramp, c(L.c)); if (len > 9 || Math.random() < 0.25) { const f = rnd(0.2, 0.8); glint(x + vx * T * f, y + vy * T * f, z + vz * T * f, L.c2, 1.3, 0.35, 0, 3, 0, { delay: T * f }); } },
    // a ray: a coloured sheath round a white core, two threads of motes winding along it
    // (the ray itself is shapes.js's: impact.js beam. plain: without it)
    beam(L, a, b, size, big, plain) {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...d) || 1, u = d.map(v => v / len);
      if (plain) { streak(a, b, size * 2.8, L.c, 0.2, 0.9); streak(a, b, size, L.core, 0.1, 1); fx.flash(b[0], b[1], b[2], L.c, big ? 12 : 6, 0.14); }
      if (L.bloom) { // ribbons wind along it, and a flower opens where it strikes, turned back at who sent it
        if (big) { shapes.silk.add({ x: a[0], y: a[1], z: a[2], d, s: size * 1.1, p: len * 0.82, q: 0.18 + 0.07 * size, life: 0.55, hot: c(L.bloom.hot), glow: 1, cool: c(L.bloom.silk) }); throwBits(L, b[0], b[1], b[2], 3, 32); sparks(L, b[0], b[1], b[2], 9, { d: u.map(v => -v), p: 0.2 }); }
        if (!big && Math.random() < 0.4) sparks(L, b[0], b[1], b[2], 3.4, { d: u.map(v => -v), p: 0.2 }); return;
      }
      const [S, U] = across(...u), n = Math.min(big ? 30 : 8, len / (big ? 7 : 24)) * K(), r = size * (big ? 1.1 : 0.8);
      for (let i = 0; i < n; i++) { const f = (i + Math.random()) / n, w = f * len * 0.09 + (i % 2) * Math.PI, q = Math.cos(w) * r, v = Math.sin(w) * r, o = [0, 1, 2].map(j => S[j] * q + U[j] * v); glint(a[0] + d[0] * f + o[0], a[1] + d[1] * f + o[1], a[2] + d[2] * f + o[2], i % 2 ? L.c : L.c2, big ? 1.2 : 0.8, rnd(0.25, big ? 0.6 : 0.35), o[0] * 3, o[1] * 3 + 2, o[2] * 3); }
      if (big || Math.random() < 0.2) throwBits(L, b[0], b[1], b[2], big ? 4 : 1, big ? 34 : 18);
      if (L.drip) for (let i = 0, m = Math.min(big ? 12 : 2, len / 16) * K(); i < m; i++) { const f = Math.random(); glint(a[0] + d[0] * f, a[1] + d[1] * f, a[2] + d[2] * f, i % 2 ? L.c : L.c2, rnd(0.9, 1.6), rnd(0.35, 0.7), u[0] * 9, rnd(0, 6), u[2] * 9, { grav: 60, str: 1.7, drag: 0.6 }); }
    },
    // where a shot strikes home: a burst of its light and a few pieces; heavy: how heavy (0: a small one), steel: on armour
    strike(L, x, y, z, heavy, steel, deflect) {
      if (!heavy) { if (Math.random() < 0.5) { if (steel) heart(L, x, y, z, 0.5, 0.08); if (Math.random() < (L.bloom ? 0.25 : 0.6)) throwBits(L, x, y, z, 1, 20); } return; }
      if (L.bloom) { heart(L, x, y, z, 0.6 * heavy, 0.1); sparks(L, x, y, z, 7 * heavy); if (deflect) return; const [lit, big] = shapes.rank(0.5 * heavy, x, z, 0.6); if (heavy > 0.9 && lit > 0.5) flower(L, x, y, z, 4.6 * heavy * big, 0.45, { d: [rnd(-0.4, 0.4), 1, rnd(0, 0.6)], air: true, glow: 0.5, kind: 1 }); throwBits(L, x, y, z, 2.6 * heavy, 32 * Math.sqrt(heavy)); shine(L, x, y + 5, z, 24 + 10 * heavy, 1.4 * lit, 0.24, 0); return; }
      heart(L, x, y, z, (deflect ? 0.7 : 1.1) * heavy, 0.16); sparks(L, x, y, z, 9 * heavy); throwBits(L, x, y, z, deflect ? 3 : 7 * heavy, 40 * Math.sqrt(heavy));
      if (!deflect) { for (let i = 0; i < 5; i++) glint(x, y, z, i % 2 ? L.c : L.c2, 1.8 * heavy, rnd(0.35, 0.7), rnd(-16, 16), rnd(4, 24), rnd(-16, 16)); if (heavy > 1.1) fx.light(x, y + 12, z, L.c, 0.8 * heavy, 50, 0.18); }
    },
    // a blast on the ground: its own fire, a wave of light, spikes out of the ground, pieces and motes (as wide as the common one)
    blast(L, x, y, z, k, o = {}) {
      const q = Math.sqrt(k), kk = Math.min(k, 6);
      if (L.bloom) bloom(L, x, y, z, k, !!o.air); else fx.blast(x, y, z, k, { style: L.style, chunks: false, flash: L.core, air: o.air });
      if (!o.air) { if (!L.bloom) fx.ring(x, y + 0.3, z, 6 * q, 34 * Math.pow(k, 0.74), 0.3 + 0.05 * q, 0.34 * (L.wave != null ? L.wave : 0.75), L.core, true); if (!L.bloom && k > 0.75) grow(L, x, z, 13 * Math.pow(k, 0.74), 3 + 3.2 * q, 5.5 + 3.6 * q, 0.8 + 0.12 * q); }
      throwBits(L, x, y + 3 * q, z, (L.bloom ? 5 + 4 * q : 4 + 5 * q) * (L.leaves || 1), 34 + 16 * q, { size: L.bloom ? 0.85 + 0.12 * q : 0.9 + 0.25 * q, lie: 2.4 });
      if (L.embers) fx.embers(x, y + 3 * q, z, 7 * q * L.embers, 32 * q, L.c2);
      for (let i = 0, n = L.bloom ? 2 + kk : 4 + 3 * kk; i < n; i++) { const a = rnd(0, TAU), r = rnd(0.1, 1) * 11 * q; glint(x + Math.cos(a) * r, y + rnd(1, 6) * q, z + Math.sin(a) * r, i % 3 ? L.c : L.c2, rnd(0.8, 1.4) * (0.8 + 0.2 * q), rnd(0.6, 1.4), Math.cos(a) * 6, rnd(12, 26) * q, Math.sin(a) * 6, { str: 2.6, drag: 1.1, delay: rnd(0, 0.15) }); } // (motes that rise out of it)
    },
    airburst(L, x, y, z, s) {
      if (L.bloom) { heart(L, x, y, z, 0.8 * s, 0.12); sparks(L, x, y, z, 10 * s, { p: -1 }); const [lit, big] = shapes.rank(s, x, z, 0.7); flower(L, x, y, z, (L.bloom.glass ? 6 : 8.5) * s * big, 0.6, { glow: 0.5 + 0.4 * lit, d: [rnd(-0.6, 0.6), rnd(-0.2, 1), rnd(0.2, 1)], air: true, kind: 1 }); shine(L, x, y, z, 50 * s, 1.4 * lit, 0.3, 0); throwBits(L, x, y, z, 4 * s, 40, {}); return; }
      heart(L, x, y, z, 1.6 * s, 0.18); sparks(L, x, y, z, 13 * s, { p: -1 }); fx.flash(x, y, z, L.c, 8 * s, 0.12); throwBits(L, x, y, z, 4 * s, 40, {});
      for (let i = 0; i < 6 * s; i++) { const a = rnd(0, TAU), e = rnd(-1.2, 1.2); glint(x, y, z, i % 2 ? L.c : L.c2, 1.9 * s, rnd(0.3, 0.7), Math.cos(a) * Math.cos(e) * 40 * s, Math.sin(e) * 40 * s, Math.sin(a) * Math.cos(e) * 40 * s, { drag: 3, str: 2.2 }); }
    },
    // a root spell: thorns or crystals out of the ground all over it, a wave of light, motes and leaves
    root(L, x, y, z, R) {
      grow(L, x, z, R * 0.92, 9 + R / 5, 9, 1.5); fx.wave(x, y, z, R * 0.3, R * 2, 0.5, L.ramp); fx.groundGlow(x, y, z, R * 1.1, L.c, 0.4, 0.16); if (L.bloom) { const land = LAND[(fx.landAt && fx.landAt(x, z)) || 'human'] || LAND.human, d = faces(x, z, R * 0.4); shapes.scar.add({ x, y, z, d, s: R * 1.15, p: 1, q: 0.75, life: 7, hot: c(L.bloom.hot), glow: 1.3, cool: c(L.c) }); shapes.turf.add({ x, y, z, d, s: R * 0.7, p: 0.24, q: 0.4, r: L.bloom.violet || 0, life: 2.4, hot: land[0], cool: land[1] }); shapes.sprout.add({ x, y, z, d, s: R * 0.45, p: 0.9, q: 0.6, life: 2, hot: dim(c(L.c), 0.36), cool: c(L.c2) }); shine(L, x, y + 8, z, R * 1.5, 1.4, 0.9); }
      for (let i = 0; i < 9; i++) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * R, px = x + Math.cos(a) * q, pz = z + Math.sin(a) * q; glint(px, (fx.groundY ? fx.groundY(px, pz) : y) + 1, pz, i % 3 ? L.c : L.c2, rnd(1.1, 1.8), rnd(0.6, 1.2), 0, rnd(8, 18), 0, { str: 2 }); if (i % 2) throwBits(L, px, y + 3, pz, 1, 14); }
    },
    // a puff out of a pipe on its back, r px wide, go: on the move, (bx, bz): astern
    vent(L, x, y, z, r, go, bx, bz) { fx.exhaust(x, y, z, bx * 4 + rnd(-1, 1), rnd(5, 9), bz * 4 + rnd(-1, 1), rnd(1, 1.7), 1.7 * r, 7.5 * r, 0.42, L.soot || [0.09, 0.085, 0.08]); },
    step(dt) {
      for (const k in pools) pools[k].begin();
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i], q = p.q; p.t += dt; if (p.t >= p.life) { pieces.splice(i, 1); continue; }
        const g = fx.groundY ? fx.groundY(p.x, p.z) + 0.3 : 0.3, u = p.t / p.life;
        if (p.y > g || p.vy > 0) { const d = Math.max(0, 1 - q.d * dt); p.vx *= d; p.vz *= d; p.vy = p.vy * d - q.g * dt; p.x += (p.vx + (q.sway ? Math.sin(p.t * 7 + p.w) * q.sway : 0)) * dt; p.y += p.vy * dt; p.z += (p.vz + (q.sway ? Math.cos(p.t * 6 + p.w) * q.sway : 0)) * dt; p.yaw += p.sy * dt; p.rot += p.sr * dt; if (p.y < g) { p.y = g; if (q.glow) { p.vy *= -0.4; p.vx *= 0.6; p.vz *= 0.6; } else p.vx = p.vy = p.vz = 0; } }
        pools[p.kind].put(p.x, p.y, p.z, p.yaw, p.s * (q.glow ? 1 - u * u : u > 0.75 ? (1 - u) * 4 : 1), 0, 0, 0, p.c[0], p.c[1], p.c[2], 0, 0, p.rot, 0, 1e5);
      }
      for (const k in pools) pools[k].end();
      for (let i = spikes.length - 1; i >= 0; i--) {
        const s = spikes[i]; s.t += dt; if (s.t < 0) continue; if (s.t >= s.life) { spikes.splice(i, 1); continue; }
        const up = Math.min(1, s.t / 0.11), out = Math.max(0, (s.t - s.life + 0.3) / 0.3), h = up * (2 - up) * (1 - out * out); // up in a tenth of a second, a moment of standing, then down and gone
        pool(s.key).put(s.x, s.y - (1 - h) * s.s * 0.9, s.z, s.yaw, s.s * (0.45 + 0.55 * h) / 10, 0, 0, 0, 1, 1, 1, 0.35 * (1 - up) + 0.1, 0, s.tilt / HALF, 0, 1e5);
      }
    },
    clear() { pieces.length = spikes.length = 0; },
    stats: () => ({ pieces: pieces.length, spikes: spikes.length })
  };
  // a look with functions of its own (own) goes by those, the others by the ones above
  const mine = new Map(), by = L => { if (!L.own) return api; if (!mine.has(L.own)) mine.set(L.own, { ...api, ...L.own({ fx, share: K, rnd, streak, glint, throwBits, c, sparks, heart, gunfire }) }); return mine.get(L.own); }, out = { ...api };
  for (const f of ['fly', 'muzzle', 'release', 'dart', 'beam', 'strike', 'blast', 'airburst', 'root', 'vent']) out[f] = (L, ...a) => by(L)[f](L, ...a);
  return out;
}
